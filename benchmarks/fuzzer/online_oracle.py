#!/usr/bin/env python3
"""
Stage 3: Tiered Online Chemical Oracle (L1 Authoritative DBs -> L2 RAG Web -> L3 LLM-as-a-Judge).

Levels:
  L1: ORD/curated ground-truth formula & SMILES match + NOAA CAMEO reactivity group matrix
      + PubChem PUG-REST / PUG-View SDS Section 10 (Stability & Reactivity)
  L2: Wikipedia REST + PubChem compound description RAG lookup
  L3: OpenAI-compatible reasoning judge (env: CARBENE_JUDGE_BASE_URL, CARBENE_JUDGE_API_KEY, CARBENE_JUDGE_MODEL)
      Emits strict verdict: PASS | FALSE_POSITIVE | FALSE_NEGATIVE | WRONG_PRODUCT | ENGINEERING_BUG | NO_LITERATURE
"""

from __future__ import annotations

import argparse
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

CACHE_PATH = Path(__file__).resolve().parent / ".oracle_cache.json"

# Subset of NOAA CAMEO Chemicals reactive group rules for L1 deterministic reagent safety checks
CAMEO_INCOMPATIBILITIES: list[tuple[str, str, str, str]] = [
    ("hydride", "acid", "REACT_GAS_EXOTHERM", "Strong hydride + Brønsted acid violently evolves H₂ gas"),
    ("hydride", "water_or_alcohol", "REACT_GAS_EXOTHERM", "Strong hydride + water/alcohol evolves H₂ gas"),
    ("strong_oxidant", "hydride", "REACT_EXPLOSIVE_REDOX", "Strong oxidant + strong hydride undergoes violent redox ignition"),
    ("strong_oxidant", "ether_solvent", "REACT_PEROXIDE_HAZARD", "Strong oxidant oxidizes ethers; dangerous peroxide/ring-opening risk"),
    ("water_sensitive_halide", "water_or_alcohol", "REACT_HYDROLYSIS_GAS", "PCl₃/SOCl₂/acyl halide hydrolyzes rapidly with HX evolution"),
    ("azide", "chlorinated_solvent", "REACT_EXPLOSIVE_DIAZIDOMETHANE", "Azides in DCM/CHCl₃ can form shock-sensitive diazidomethane"),
    ("halogen", "azide", "REACT_EXPLOSIVE_HALOAZIDE", "X₂ + N₃⁻ rapidly forms explosive XN₃ and metal halide"),
]


def _load_cache() -> dict[str, Any]:
    if CACHE_PATH.exists():
        try:
            return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def _save_cache(cache: dict[str, Any]) -> None:
    try:
        CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass


def _http_get_json(url: str, timeout: float = 8.0) -> Any | None:
    req = urllib.request.Request(url, headers={"User-Agent": "CarbeneChemistryFuzzer/0.6 (+https://github.com/Moscenk/Carbene)"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None


def _cameo_roles(reactants: list[str], solvent: str) -> set[str]:
    roles: set[str] = set()
    joined = " ".join(reactants)
    sol = solvent.lower()
    if any(k in joined for k in ("[AlH4-]", "[H-]", "[AlH]")):
        roles.add("hydride")
    if any(k in joined for k in ("OS(=O)(=O)O", "C(F)(F)F", "Cl(=O)(=O)=O", "CC(=O)O")) or joined.strip() == "Cl" or " Cl " in f" {joined} ":
        roles.add("acid")
    if "[O-][Mn](=O)(=O)=O" in joined or "C(OO)" in joined or "OO" in reactants:
        roles.add("strong_oxidant")
    if any(s in reactants for s in ("BrBr", "ClCl", "II")):
        roles.add("halogen")
    if "[N-]=[N+]=[N-]" in joined:
        roles.add("azide")
    if "ClP(Cl)Cl" in joined or "C(=O)Cl" in joined:
        roles.add("water_sensitive_halide")
    if sol in ("water", "protic_alcohol") or any(s in reactants for s in ("O", "CCO", "CO", "Oc1ccccc1")):
        roles.add("water_or_alcohol")
    if sol in ("anhydrous_thf", "thf") or any(s in reactants for s in ("C1CCOC1", "C1COCCO1")):
        roles.add("ether_solvent")
    if sol in ("dcm", "ccl4") or any(s in reactants for s in ("ClCCl", "ClC(Cl)Cl")):
        roles.add("chlorinated_solvent")
    return roles


def fetch_pubchem_sds_section10(smiles: str, cache: dict[str, Any]) -> list[str]:
    key = f"pubchem:{smiles}"
    if key in cache:
        return cache[key]
    q = urllib.parse.quote(smiles, safe="")
    cid_data = _http_get_json(f"https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/{q}/cids/JSON")
    notes: list[str] = []
    try:
        cid = cid_data["IdentifierList"]["CID"][0]
        view = _http_get_json(f"https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/{cid}/JSON?heading=Stability%20and%20Reactivity")
        raw_str = json.dumps(view, ensure_ascii=False)
        for kw in ("Incompatible", "Explosive", "Violent", "Hydrolyzes", "Oxidizer", "Reducing agent", "Exothermic"):
            if kw.lower() in raw_str.lower():
                notes.append(f"PubChem CID {cid} SDS Section 10 mentions '{kw}'")
    except Exception:
        pass
    cache[key] = notes[:4]
    time.sleep(0.22)
    return cache[key]


def fetch_wikipedia_rag(name: str, cache: dict[str, Any]) -> str | None:
    if not name or len(name) < 2:
        return None
    key = f"wiki:{name}"
    if key in cache:
        return cache[key]
    slug = urllib.parse.quote(name.replace(" ", "_"))
    data = _http_get_json(f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug}")
    extract = str(data.get("extract") or "")[:360] if isinstance(data, dict) else ""
    cache[key] = extract or None
    time.sleep(0.12)
    return cache[key]


def judge_with_llm(row: dict[str, Any], evidence: list[str]) -> dict[str, Any] | None:
    api_key = os.environ.get("CARBENE_JUDGE_API_KEY", "").strip()
    base_url = os.environ.get("CARBENE_JUDGE_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    model = os.environ.get("CARBENE_JUDGE_MODEL", "gpt-4o-mini")
    if not api_key:
        return None

    prompt = (
        "You are an expert organic/inorganic chemist auditing a deterministic chemistry reaction engine.\n"
        "Respond ONLY with a valid JSON object matching:\n"
        '{"status":"PASS|FALSE_POSITIVE|FALSE_NEGATIVE|WRONG_PRODUCT|ENGINEERING_BUG|NO_LITERATURE",'
        '"expected_behavior":"...",'
        '"suspected_module":"Stage0_Perception|Stage1_Gate|Stage2_Rule|Stage3_ML_Filter|Inorganic_GEM|L4_Naming|xTB_Energy",'
        '"root_cause_tag":"short_snake_case_tag"}\n'
        "Rule: If evidence & chemistry give NO clear literature certainty, output status=NO_LITERATURE.\n\n"
        f"Case inputs: {json.dumps(row.get('inputs'), ensure_ascii=False)}\n"
        f"Carbene output: {json.dumps(row.get('carbene_output') or row.get('rust_output'), ensure_ascii=False)}\n"
        f"Retrieved evidence: {json.dumps(evidence, ensure_ascii=False)}\n"
    )
    body = json.dumps(
        {
            "model": model,
            "temperature": 0.0,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "user", "content": prompt}],
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{base_url}/chat/completions",
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25.0) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        content = payload["choices"][0]["message"]["content"]
        return json.loads(content)
    except Exception:
        return None


def adjudicate_row(row: dict[str, Any], offline: bool, cache: dict[str, Any]) -> dict[str, Any]:
    co = row.get("carbene_output") or {}
    ro = row.get("rust_output") or {}
    reacted = bool(co.get("reacted", ro.get("stage1_hit", False)))
    inp = row.get("inputs") or {}
    reactants = [str(s) for s in (inp.get("reactants") or [])]
    titles = [str(s) for s in (inp.get("reactant_titles") or [])]
    solvent = str(inp.get("solvent") or "neat")

    sources: list[str] = []

    # L1a: Ground-truth known positive / perturbation evaluation
    if row.get("expected_reacts") is True:
        sources.append("ORD/Golden benchmark reference")
        exp_fmls = set(row.get("expected_product_formulas") or [])
        got_fmls = set(co.get("product_formulas") or [])
        if not reacted:
            return {
                "status": "FALSE_NEGATIVE",
                "sources": sources,
                "expected_behavior": f"Should react ({row.get('expected_class', 'known positive')})",
                "suspected_module": "Stage2_Rule",
                "root_cause_tag": f"missed_{row.get('expected_class') or 'known_positive'}",
            }
        if exp_fmls and not exp_fmls.issubset(got_fmls):
            return {
                "status": "WRONG_PRODUCT",
                "sources": sources,
                "expected_behavior": f"Expected product formulas {sorted(exp_fmls)}, got {sorted(got_fmls)}",
                "suspected_module": "Stage2_Rule",
                "root_cause_tag": f"wrong_products_{row.get('bucket', 'positive')}",
            }
        return {
            "status": "PASS",
            "sources": sources,
            "expected_behavior": "Matches ORD/golden ground truth",
            "suspected_module": "Stage2_Rule",
            "root_cause_tag": "ok",
        }

    # L1b: CAMEO Chemical Reactivity Matrix check
    roles = _cameo_roles(reactants, solvent)
    cameo_hits = [
        (tag, desc)
        for r1, r2, tag, desc in CAMEO_INCOMPATIBILITIES
        if (r1 in roles and r2 in roles)
    ]
    if cameo_hits:
        sources.extend([f"NOAA CAMEO Matrix: {desc}" for _, desc in cameo_hits])
        if not reacted:
            return {
                "status": "FALSE_NEGATIVE",
                "sources": sources,
                "expected_behavior": cameo_hits[0][1],
                "suspected_module": "Stage2_Rule",
                "root_cause_tag": f"cameo_miss_{cameo_hits[0][0].lower()}",
            }
        return {
            "status": "PASS",
            "sources": sources,
            "expected_behavior": cameo_hits[0][1],
            "suspected_module": "Stage2_Rule",
            "root_cause_tag": "ok",
        }

    # L1c/L2: PubChem PUG-View SDS Section 10 + Wikipedia RAG (online mode)
    if not offline:
        for smi in reactants[:2]:
            sources.extend(fetch_pubchem_sds_section10(smi, cache))
        for title in titles[:2]:
            if title.isascii():
                ext = fetch_wikipedia_rag(title, cache)
                if ext:
                    sources.append(f"Wikipedia ({title}): {ext}")

    # L3: Optional LLM-as-a-Judge
    if not offline and os.environ.get("CARBENE_JUDGE_API_KEY"):
        verdict = judge_with_llm(row, sources)
        if verdict and "status" in verdict:
            verdict.setdefault("sources", sources or ["LLM-as-a-Judge"])
            return verdict

    # No reliable external contradiction/confirmation -> strictly mark NO_LITERATURE so we never invent rules from noise
    return {
        "status": "NO_LITERATURE",
        "sources": sources or ["insufficient_l1_l2_evidence"],
        "expected_behavior": "No authoritative reaction record; skipped without guessing",
        "suspected_module": "Stage2_Rule",
        "root_cause_tag": "no_literature",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Carbene Stage 3 Tiered Online Oracle")
    parser.add_argument("--in", dest="in_path", required=True, help="Clean results JSONL")
    parser.add_argument("--out", required=True, help="Adjudicated JSONL output")
    parser.add_argument("--offline", action="store_true", help="Skip external PubChem/Wikipedia/LLM network requests")
    args = parser.parse_args()

    cache = _load_cache()
    out_rows: list[str] = []
    stats: dict[str, int] = {}

    for line in Path(args.in_path).read_text(encoding="utf-8").splitlines():
        t = line.strip()
        if not t:
            continue
        row = json.loads(t)
        verdict = adjudicate_row(row, offline=args.offline, cache=cache)
        row["oracle_verdict"] = verdict
        st = verdict["status"]
        stats[st] = stats.get(st, 0) + 1
        out_rows.append(json.dumps(row, ensure_ascii=False))

    if not args.offline:
        _save_cache(cache)

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(out_rows) + ("\n" if out_rows else ""), encoding="utf-8")
    print(f"online_oracle: adjudicated={len(out_rows)} stats={stats}")


if __name__ == "__main__":
    main()
