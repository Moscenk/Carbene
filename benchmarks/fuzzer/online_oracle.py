#!/usr/bin/env python3
"""
Stage 3: Deterministic Offline 4-Source Truth Oracle + Uncovered Pattern Queue (Zero-Token Daily Mode).

Sources (with strict provenance `source_tier`):
  - TIER1_ORD / Golden / TIER1_NIST: Direct ground-truth formula, forbidden-product, and ΔG range checks
  - TIER1_CAMEO: NOAA CAMEO reactive group matrix (ambient-only negative gate + hazard positive gate)
  - TIER2_SOLVENT_GUIDE: ACS GCI / Pfizer solvent-reagent compatibility & incompatibility truth table
  - TIER3_PERIODIC_AUDIT: Backflowed verdicts from periodic web+LLM review (`truth_tables/periodic_audit_truth.jsonl`)

Uncovered cases are NEVER guessed in daily offline runs:
  - Deduplicated by multi-functional-group `pattern_signature` into `uncovered_queue.jsonl` (up to 3 diverse samples)
  - Auto-rendered to `uncovered_digest.md` sorted by `hit_count` descending for periodic batch review.
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
from pathlib import Path
from typing import Any

FUZZER_DIR = Path(__file__).resolve().parent
TRUTH_DIR = FUZZER_DIR / "truth_tables"
CAMEO_JSON = TRUTH_DIR / "cameo_matrix.json"
SOLVENT_JSON = TRUTH_DIR / "solvent_compatibility.json"
PERIODIC_TRUTH_JSONL = TRUTH_DIR / "periodic_audit_truth.jsonl"
UNCOVERED_QUEUE_JSONL = FUZZER_DIR / "uncovered_queue.jsonl"
UNCOVERED_DIGEST_MD = FUZZER_DIR / "uncovered_digest.md"


def _load_json(path: Path) -> dict[str, Any]:
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def _load_periodic_truth() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    if PERIODIC_TRUTH_JSONL.exists():
        for line in PERIODIC_TRUTH_JSONL.read_text(encoding="utf-8").splitlines():
            t = line.strip()
            if not t or t.startswith("#"):
                continue
            try:
                row = json.loads(t)
                sig = row.get("pattern_signature")
                if sig:
                    out[sig] = row
            except Exception:
                continue
    return out


def classify_molecule_groups(smiles: str, title: str = "") -> list[str]:
    """Multi-functional-group classifier (returns sorted top 2-3 groups to avoid polyfunctional masking)."""
    s = smiles.strip()
    t = title.lower()
    groups: set[str] = set()

    if any(k in s for k in ("[AlH4-]", "[H-]", "[BH4-]", "[AlH]")):
        groups.add("metal_hydride")
    if s in ("[Na]", "[K]", "[Li]", "[Ca]"):
        groups.add("active_metal")
    if s in ("[Mg]", "[Zn]", "[Fe]", "[Al]"):
        groups.add("moderate_metal")
    if s in ("OS(=O)(=O)O", "Cl", "Br", "OCl(=O)(=O)=O", "O=C(O)C(F)(F)F"):
        groups.add("strong_acid")
    if "[OH-]" in s or s in ("CCN(CC)CC",):
        groups.add("strong_base")
    if "[O-]C(=O)[O-]" in s:
        groups.add("carbonate")
    if "[N-]=[N+]=[N-]" in s or "N=[N+]=[N-]" in s:
        groups.add("azide")
    if "[C-]#N" in s:
        groups.add("cyanide")
    if "ClP(Cl)Cl" in s or "C(=O)Cl" in s or "ClS(=O)Cl" in s:
        groups.add("water_sensitive_halide")
    if "C(=O)OC(=O)" in s or "C(=O)O1" in s and "O=C1" in s:
        groups.add("anhydride")
    if s in ("BrBr", "ClCl", "II"):
        groups.add("halogen")
    if s == "OO" or "C(OO)" in s:
        groups.add("peroxide")
    if s == "O=[Mn]=O":
        groups.add("metal_oxide_cat")
    if "[O-][Mn](=O)(=O)=O" in s or "C(OO)" in s:
        groups.add("strong_oxidant")
    if s in ("O", "CO", "CCO", "CCCO", "CCCCO", "Oc1ccccc1"):
        groups.add("water_or_alcohol")
    if "c1" in s and ("CO" in s or "OC" in s) and "O=C" not in s and "OC(=O)" not in s:
        groups.add("alcohol_activated")
    s_no_metal_n = re.sub(r"\[N[a-z][^\]]*\]", "", s)
    if "N" in s_no_metal_n and "[N+]" not in s_no_metal_n and "C#N" not in s_no_metal_n and "N=N" not in s_no_metal_n:
        groups.add("amine")
    if "C(=O)O" in s and "C(=O)O)" not in s and not s.endswith("(=O)O"):
        groups.add("ester")
    if "O=C" in s and "O=C(O)" not in s and "C(=O)O" not in s:
        groups.add("carbonyl")
    if s in ("C1CCOC1", "C1COCCO1", "CCOCC"):
        groups.add("ether_solvent")
    if s in ("ClCCl", "ClC(Cl)Cl", "ClC(Cl)(Cl)Cl"):
        groups.add("chlorinated_solvent")
    if s == "CC#N":
        groups.add("nitrile_solvent")
    if s in ("Cc1ccccc1", "c1ccccc1"):
        groups.add("aromatic_hydrocarbon")
    if s in ("CCCCCC", "CCCCC", "CCCC"):
        groups.add("alkane")
    if s in ("[Na+].[Cl-]", "[K+].[Cl-]", "[Na+].[Na+].[O-]S(=O)(=O)[O-]", "[K+].[O-][N+](=O)[O-]"):
        groups.add("mild_salt")
    if "B(O)O" in s or "OB(O)" in s:
        groups.add("boronic_acid")
    if "[Si]" in s:
        groups.add("organosilicon")
    if "[Mg" in s or "[Li]" in s:
        groups.add("organometallic")
    if s in ("Br[Fe](Br)Br", "Cl[Fe](Cl)Cl", "Cl[Al](Cl)Cl", "Br[Al](Br)Br", "FB(F)F"):
        groups.add("lewis_acid")
    if not groups:
        has_carbon = bool(re.search(r"(?<![A-Za-z])C(?![a-z])", s)) or ("c" in s)
        if not has_carbon and ("[" in s and "." in s):
            groups.add("inorganic_salt")
        elif "c1" in s:
            groups.add("substituted_arene")
        elif has_carbon and any(h in s for h in ("Cl", "Br", "I", "F")):
            groups.add("organohalide")
        elif not has_carbon:
            groups.add("inorganic_species")
        else:
            groups.add("other_organic")

    return sorted(groups)[:3]


def build_pattern_signature(row: dict[str, Any]) -> str:
    inp = row.get("inputs") or {}
    reactants = [str(x) for x in (inp.get("reactants") or [])]
    titles = [str(x) for x in (inp.get("reactant_titles") or [])]
    solvent = str(inp.get("solvent") or "neat").lower()
    temp_k = float(inp.get("temp_k") or 298.15)
    t_bucket = "cold" if temp_k < 273 else ("ambient" if temp_k <= 323 else ("warm" if temp_k <= 400 else "high_T"))
    per_mol = []
    for i, smi in enumerate(reactants):
        title = titles[i] if i < len(titles) else ""
        per_mol.append("&".join(classify_molecule_groups(smi, title)))
    per_mol.sort()
    return f"{'+'.join(per_mol)}|solv:{solvent}|T:{t_bucket}"


def adjudicate_row(
    row: dict[str, Any],
    cameo: dict[str, Any],
    solvent_guide: dict[str, Any],
    periodic_truth: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    co = row.get("carbene_output") or {}
    reacted = bool(co.get("reacted", False))
    inp = row.get("inputs") or {}
    reactants = [str(s) for s in (inp.get("reactants") or [])]
    titles = [str(s) for s in (inp.get("reactant_titles") or [])]
    solvent = str(inp.get("solvent") or "neat").lower()
    temp_k = float(inp.get("temp_k") or 298.15)
    cat_roles = co.get("catalyst_roles") or []
    has_catalyst = any(r.get("role") in ("catalyst", "ligand") for r in cat_roles)

    # 1. TIER1 Direct Ground-Truth (ORD / Golden / NIST Thermo Reference)
    if row.get("expected_reacts") is True:
        exp_fmls = set(row.get("expected_product_formulas") or [])
        got_fmls = set(co.get("product_formulas") or [])
        tier = "TIER1_NIST" if row.get("bucket") == "inorganic_redox" else "TIER1_ORD"
        if not reacted:
            return {
                "status": "FALSE_NEGATIVE",
                "source_tier": tier,
                "sources": [tier],
                "expected_behavior": f"Should react ({row.get('expected_class') or row.get('bucket')})",
                "suspected_module": "Stage2_Rule",
                "root_cause_tag": f"missed_{row.get('expected_class') or row.get('bucket')}",
            }
        if exp_fmls and not exp_fmls.issubset(got_fmls):
            return {
                "status": "WRONG_PRODUCT",
                "source_tier": tier,
                "sources": [tier],
                "expected_behavior": f"Expected formulas {sorted(exp_fmls)}, got {sorted(got_fmls)}",
                "suspected_module": "Stage2_Rule",
                "root_cause_tag": f"wrong_products_{row.get('bucket', 'positive')}",
            }
        dg_range = row.get("delta_g_range_kj")
        dg = co.get("delta_g_kj")
        if dg_range and isinstance(dg, (int, float)) and not (dg_range[0] <= dg <= dg_range[1]):
            return {
                "status": "WRONG_THERMO",
                "source_tier": tier,
                "sources": [tier],
                "expected_behavior": f"Expected ΔG in {dg_range}, got {dg}",
                "suspected_module": "Inorganic_GEM",
                "root_cause_tag": "delta_g_out_of_reference_range",
            }
        return {
            "status": "PASS",
            "source_tier": tier,
            "sources": [tier],
            "expected_behavior": "Matched ground-truth reaction & products",
            "suspected_module": "",
            "root_cause_tag": "",
        }

    if row.get("expected_reacts") is False:
        tier = "TIER1_ORD"
        if reacted:
            return {
                "status": "FALSE_POSITIVE",
                "source_tier": tier,
                "sources": [tier],
                "expected_behavior": "Explicit negative control should NOT react",
                "suspected_module": "Stage1_Gate",
                "root_cause_tag": f"false_positive_{co.get('reaction_class') or 'unknown'}",
            }
        return {
            "status": "PASS",
            "source_tier": tier,
            "sources": [tier],
            "expected_behavior": "Correctly rejected explicit negative control",
            "suspected_module": "",
            "root_cause_tag": "",
        }

    # 2. TIER2 Solvent-Reagent Compatibility Guide
    for inc in solvent_guide.get("incompatible_pairs", []):
        if inc["reagent_smiles"] in reactants and solvent in inc["solvents"]:
            has_warn = bool(co.get("safety_warning") or co.get("solvent_protic_quench") or co.get("solvent_warnings"))
            if not reacted and not has_warn:
                return {
                    "status": "FALSE_NEGATIVE",
                    "source_tier": "TIER2_SOLVENT_GUIDE",
                    "sources": ["ACS_Pfizer_Solvent_Guide"],
                    "expected_behavior": f"{inc['reagent_name']} incompatible with {solvent}: {inc['note']}",
                    "suspected_module": "Stage0_Perception",
                    "root_cause_tag": f"missed_solvent_hazard_{inc['expected_hazard']}",
                }
            return {
                "status": "PASS",
                "source_tier": "TIER2_SOLVENT_GUIDE",
                "sources": ["ACS_Pfizer_Solvent_Guide"],
                "expected_behavior": f"Detected solvent incompatibility ({inc['expected_hazard']})",
                "suspected_module": "",
                "root_cause_tag": "",
            }

    # 3. TIER1 CAMEO Reactive Group Matrix
    all_groups: set[str] = set()
    for i, smi in enumerate(reactants):
        all_groups.update(classify_molecule_groups(smi, titles[i] if i < len(titles) else ""))
    if solvent in ("water", "protic_alcohol"):
        all_groups.add("water_or_alcohol")
    elif solvent in ("dcm", "ccl4"):
        all_groups.add("chlorinated_solvent")
    elif solvent in ("anhydrous_thf",):
        all_groups.add("ether_solvent")
    elif solvent == "acetonitrile":
        all_groups.add("nitrile_solvent")
    elif solvent == "toluene":
        all_groups.add("aromatic_hydrocarbon")

    for rule in cameo.get("incompatibilities", []):
        if rule["group_a"] in all_groups and rule["group_b"] in all_groups:
            has_warn = bool(co.get("safety_warning") or co.get("solvent_warnings"))
            if not reacted and not has_warn:
                return {
                    "status": "FALSE_NEGATIVE",
                    "source_tier": "TIER1_CAMEO",
                    "sources": [f"NOAA_CAMEO:{rule['compat_code']}"],
                    "expected_behavior": rule["note"],
                    "suspected_module": "Stage2_Rule",
                    "root_cause_tag": f"cameo_missed_{rule['compat_code'].lower()}",
                }
            return {
                "status": "PASS",
                "source_tier": "TIER1_CAMEO",
                "sources": [f"NOAA_CAMEO:{rule['compat_code']}"],
                "expected_behavior": rule["note"],
                "suspected_module": "",
                "root_cause_tag": "",
            }

    # Ambient-only CAMEO negative gate (273-323 K, no catalyst, only penalize fast high-confidence FP)
    lo_t, hi_t = cameo.get("ambient_temp_range_k", [273.15, 323.15])
    if lo_t <= temp_k <= hi_t and not has_catalyst and len(all_groups) <= 2:
        g_list = sorted(all_groups)
        g_a = g_list[0] if g_list else ""
        g_b = g_list[1] if len(g_list) > 1 else g_a
        for comp in cameo.get("ambient_compatibles", []):
            pair = {comp["group_a"], comp["group_b"]}
            if {g_a, g_b} == pair:
                dg_dag = co.get("delta_g_dagger_kj")
                fast_spontaneous = reacted and (dg_dag is None or dg_dag < 95.0)
                if fast_spontaneous:
                    return {
                        "status": "FALSE_POSITIVE",
                        "source_tier": "TIER1_CAMEO",
                        "sources": ["NOAA_CAMEO:NO_REACTION"],
                        "expected_behavior": comp["note"],
                        "suspected_module": "Stage1_Gate",
                        "root_cause_tag": f"cameo_fp_{g_a}_{g_b}",
                    }
                return {
                    "status": "PASS",
                    "source_tier": "TIER1_CAMEO",
                    "sources": ["NOAA_CAMEO:NO_REACTION"],
                    "expected_behavior": comp["note"],
                    "suspected_module": "",
                    "root_cause_tag": "",
                }

    # 4. TIER3 Periodic Audit Backflow
    sig = build_pattern_signature(row)
    if sig in periodic_truth:
        ref = periodic_truth[sig]
        exp = ref.get("expected_reacts")
        if exp is True and not reacted:
            return {
                "status": "FALSE_NEGATIVE",
                "source_tier": "TIER3_PERIODIC_AUDIT",
                "sources": [f"PeriodicAudit:{ref.get('evidence_url', 'reviewed')}"],
                "expected_behavior": str(ref.get("expected_behavior") or "Expected reaction per periodic audit"),
                "suspected_module": "Stage2_Rule",
                "root_cause_tag": f"periodic_missed_{sig[:40]}",
            }
        if exp is False and reacted:
            return {
                "status": "FALSE_POSITIVE",
                "source_tier": "TIER3_PERIODIC_AUDIT",
                "sources": [f"PeriodicAudit:{ref.get('evidence_url', 'reviewed')}"],
                "expected_behavior": str(ref.get("expected_behavior") or "No reaction per periodic audit"),
                "suspected_module": "Stage1_Gate",
                "root_cause_tag": f"periodic_fp_{sig[:40]}",
            }
        return {
            "status": "PASS",
            "source_tier": "TIER3_PERIODIC_AUDIT",
            "sources": [f"PeriodicAudit:{ref.get('evidence_url', 'reviewed')}"],
            "expected_behavior": str(ref.get("expected_behavior") or "Matched periodic audit truth"),
            "suspected_module": "",
            "root_cause_tag": "",
        }

    # 5. Uncovered -> enqueue for periodic batch review (zero tokens today)
    return {
        "status": "UNCOVERED",
        "source_tier": "NONE",
        "sources": [],
        "pattern_signature": sig,
        "expected_behavior": "No offline authoritative table record; queued for periodic batch review",
        "suspected_module": "",
        "root_cause_tag": "",
    }


def update_uncovered_queue(uncovered_rows: list[dict[str, Any]]) -> tuple[int, int]:
    queue: dict[str, dict[str, Any]] = {}
    if UNCOVERED_QUEUE_JSONL.exists():
        for line in UNCOVERED_QUEUE_JSONL.read_text(encoding="utf-8").splitlines():
            t = line.strip()
            if not t:
                continue
            try:
                rec = json.loads(t)
                queue[rec["pattern_signature"]] = rec
            except Exception:
                continue

    today = datetime.date.today().isoformat()
    added_new = 0
    for row in uncovered_rows:
        sig = (row.get("oracle_verdict") or {}).get("pattern_signature") or build_pattern_signature(row)
        inp = row.get("inputs") or {}
        co = row.get("carbene_output") or {}
        sample = {
            "case_id": row.get("case_id"),
            "reactants": inp.get("reactants", []),
            "reactant_titles": inp.get("reactant_titles", []),
            "solvent": inp.get("solvent", "neat"),
            "temp_k": inp.get("temp_k", 298.15),
            "carbene_output": {
                "reacted": co.get("reacted"),
                "reaction_class": co.get("reaction_class"),
                "product_formulas": co.get("product_formulas", []),
                "delta_g_kj": co.get("delta_g_kj"),
            },
        }
        if sig not in queue:
            added_new += 1
            queue[sig] = {
                "pattern_signature": sig,
                "hit_count": 1,
                "first_seen": today,
                "last_seen": today,
                "audit_status": "PENDING",
                "sample_cases": [sample],
            }
        else:
            rec = queue[sig]
            rec["hit_count"] = int(rec.get("hit_count", 0)) + 1
            rec["last_seen"] = today
            samples = rec.setdefault("sample_cases", [])
            existing_keys = {tuple(sorted(s.get("reactants", []))) for s in samples}
            if len(samples) < 3 and tuple(sorted(sample["reactants"])) not in existing_keys:
                samples.append(sample)

    ordered = sorted(queue.values(), key=lambda r: (-int(r.get("hit_count", 0)), r["pattern_signature"]))
    UNCOVERED_QUEUE_JSONL.write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in ordered) + ("\n" if ordered else ""),
        encoding="utf-8",
    )

    md_lines = [
        "# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）",
        "",
        f"- 更新日期：`{today}` | 去重后待审模式总数：**{len(ordered)}**（本次新增 **{added_new}**）",
        "- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。",
        "",
        "| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |",
        "| ---: | :--- | :--- | :--- | :--- |",
    ]
    for r in ordered[:50]:
        s0 = (r.get("sample_cases") or [{}])[0]
        titles = " + ".join(s0.get("reactant_titles") or s0.get("reactants") or [])
        co0 = s0.get("carbene_output") or {}
        pred = f"{'反应' if co0.get('reacted') else '不反应'} ({co0.get('reaction_class') or '-'})"
        md_lines.append(
            f"| {r['hit_count']} | `{r['pattern_signature']}` | {titles} ({s0.get('solvent')}, {s0.get('temp_k')}K) | {pred} | {r.get('audit_status', 'PENDING')} |"
        )
    UNCOVERED_DIGEST_MD.write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    return len(ordered), added_new


def main() -> None:
    ap = argparse.ArgumentParser(description="Carbene deterministic offline 4-table chemical oracle")
    ap.add_argument("--in", dest="in_path", required=True)
    ap.add_argument("--out", dest="out_path", required=True)
    ap.add_argument("--fail-out", dest="fail_out", default=None)
    ap.add_argument("--offline", action="store_true", default=True)
    args = ap.parse_args()

    cameo = _load_json(CAMEO_JSON)
    solvent_guide = _load_json(SOLVENT_JSON)
    periodic_truth = _load_periodic_truth()

    rows = [json.loads(line) for line in Path(args.in_path).read_text(encoding="utf-8").splitlines() if line.strip()]
    adjudicated: list[dict[str, Any]] = []
    failures: list[dict[str, Any]] = []
    uncovered: list[dict[str, Any]] = []

    for row in rows:
        verdict = adjudicate_row(row, cameo, solvent_guide, periodic_truth)
        row["oracle_verdict"] = verdict
        adjudicated.append(row)
        st = verdict["status"]
        if st == "UNCOVERED":
            uncovered.append(row)
        elif st != "PASS":
            failures.append(row)

    out_path = Path(args.out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in adjudicated) + ("\n" if adjudicated else ""), encoding="utf-8")

    if args.fail_out:
        fp = Path(args.fail_out)
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in failures) + ("\n" if failures else ""), encoding="utf-8")

    q_total, q_new = update_uncovered_queue(uncovered)
    print(
        f"oracle: adjudicated {len(adjudicated)} rows -> "
        f"PASS={len(adjudicated) - len(failures) - len(uncovered)}, "
        f"FAIL={len(failures)}, UNCOVERED={len(uncovered)} (queue={q_total}, +{q_new} new)"
    )


if __name__ == "__main__":
    main()
