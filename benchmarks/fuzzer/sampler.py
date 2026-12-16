#!/usr/bin/env python3
"""
Stage 1: Stratified Intelligent Sampler (40% / 35% / 25%) for 2-5 component Carbene fuzzing.

Avoids uniform random sampling over 567k obscure compounds by sampling:
  - 40% Stratified Tier-0 Reagents across chemical role buckets
  - 35% Literature Known-Positive Reactions (ORD / USPTO / textbook reactions)
  - 25% Multi-Reactant Perturbations (known pair + 1..3 inert solvents, spectator salts, or competing reagents)
"""

from __future__ import annotations

import argparse
import json
import os
import random
import sqlite3
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
TIER0_JSON = REPO_ROOT / "public" / "data" / "kb" / "substances_extended.json"
GOLDEN_JSONL = REPO_ROOT / "benchmarks" / "golden_suite.jsonl"

DEFAULT_SQLITE_CANDIDATES = [
    REPO_ROOT / "carbene_core.sqlite",
    Path(r"D:\Carbene\data\kb\carbene_core.sqlite"),
    Path(os.path.expandvars(r"%APPDATA%\com.carbene.desktop\kb\carbene_core.sqlite")),
]

SOLVENT_IDS = [
    "neat",
    "water",
    "dcm",
    "anhydrous_thf",
    "toluene",
    "acetonitrile",
    "dmf",
    "dmso",
    "protic_alcohol",
]

ROLE_SEEDS: dict[str, list[dict[str, str]]] = {
    "inert_solvent": [
        {"title": "四氢呋喃", "smiles": "C1CCOC1", "cas": "109-99-9"},
        {"title": "二氯甲烷", "smiles": "ClCCl", "cas": "75-09-2"},
        {"title": "甲苯", "smiles": "Cc1ccccc1", "cas": "108-88-3"},
        {"title": "1,4-二氧六环", "smiles": "C1COCCO1", "cas": "123-91-1"},
        {"title": "乙腈", "smiles": "CC#N", "cas": "75-05-8"},
        {"title": "氯仿", "smiles": "ClC(Cl)Cl", "cas": "67-66-3"},
        {"title": "正己烷", "smiles": "CCCCCC", "cas": "110-54-3"},
    ],
    "strong_acid": [
        {"title": "浓硫酸", "smiles": "OS(=O)(=O)O", "cas": "7664-93-9"},
        {"title": "三氟乙酸", "smiles": "O=C(O)C(F)(F)F", "cas": "76-05-1"},
        {"title": "氯化氢", "smiles": "Cl", "cas": "7647-01-0"},
        {"title": "高氯酸", "smiles": "OCl(=O)(=O)=O", "cas": "7601-90-3"},
        {"title": "乙酸", "smiles": "CC(=O)O", "cas": "64-19-7"},
        {"title": "苯酚", "smiles": "Oc1ccccc1", "cas": "108-95-2"},
    ],
    "strong_base": [
        {"title": "氢氧化钠", "smiles": "[Na+].[OH-]", "cas": "1310-73-2"},
        {"title": "三乙胺", "smiles": "CCN(CC)CC", "cas": "121-44-8"},
        {"title": "DIPEA", "smiles": "CC(C)N(CC(C)C)CC", "cas": "7087-68-5"},
        {"title": "碳酸钠", "smiles": "[Na+].[Na+].[O-]C(=O)[O-]", "cas": "497-19-8"},
        {"title": "乙醇钠", "smiles": "[Na+].CC[O-]", "cas": "141-52-6"},
    ],
    "metal_hydride": [
        {"title": "氢化铝锂", "smiles": "[Li+].[AlH4-]", "cas": "16853-85-3"},
        {"title": "二异丁基氢化铝", "smiles": "CC(C)C[AlH]CC(C)C", "cas": "1191-15-7"},
        {"title": "硼氢化钠", "smiles": "[Na+].[BH4-]", "cas": "16940-66-2"},
        {"title": "氢化钠", "smiles": "[Na+].[H-]", "cas": "7646-69-7"},
    ],
    "strong_oxidant": [
        {"title": "高锰酸钾", "smiles": "[K+].[O-][Mn](=O)(=O)=O", "cas": "7722-64-7"},
        {"title": "间氯过氧苯甲酸", "smiles": "O=C(OO)c1cccc(Cl)c1", "cas": "937-14-4"},
        {"title": "液溴", "smiles": "BrBr", "cas": "7726-95-6"},
        {"title": "过氧化氢", "smiles": "OO", "cas": "7722-84-1"},
    ],
    "nucleophile_electrophile": [
        {"title": "叠氮化钠", "smiles": "[Na+].[N-]=[N+]=[N-]", "cas": "26628-22-8"},
        {"title": "1-溴丁烷", "smiles": "CCCCBr", "cas": "109-65-9"},
        {"title": "乙酰氯", "smiles": "CC(=O)Cl", "cas": "75-36-5"},
        {"title": "马来酸酐", "smiles": "O=C1C=CC(=O)O1", "cas": "108-31-6"},
        {"title": "苯甲醛", "smiles": "O=Cc1ccccc1", "cas": "100-52-7"},
        {"title": "三氯化磷", "smiles": "ClP(Cl)Cl", "cas": "7719-12-2"},
    ],
    "inorganic_salt": [
        {"title": "硫氰酸钾", "smiles": "[K+].[S-]C#N", "cas": "333-20-0"},
        {"title": "氯化钠", "smiles": "[Na+].[Cl-]", "cas": "7647-14-5"},
        {"title": "硝酸银", "smiles": "[Ag+].[O-][N+](=O)[O-]", "cas": "7761-88-8"},
        {"title": "硫酸铜", "smiles": "[Cu+2].[O-]S(=O)(=O)[O-]", "cas": "7758-98-7"},
        {"title": "氯化钡", "smiles": "[Ba+2].[Cl-].[Cl-]", "cas": "10361-37-2"},
        {"title": "硫酸钠", "smiles": "[Na+].[Na+].[O-]S(=O)(=O)[O-]", "cas": "7757-82-6"},
    ],
}

SPECTATOR_PERTURBATIONS = [
    {"title": "氯化钠", "smiles": "[Na+].[Cl-]", "cas": "7647-14-5"},
    {"title": "硝酸钾", "smiles": "[K+].[O-][N+](=O)[O-]", "cas": "7757-79-1"},
    {"title": "无水硫酸钠", "smiles": "[Na+].[Na+].[O-]S(=O)(=O)[O-]", "cas": "7757-82-6"},
    {"title": "甲苯", "smiles": "Cc1ccccc1", "cas": "108-88-3"},
    {"title": "乙腈", "smiles": "CC#N", "cas": "75-05-8"},
    {"title": "水", "smiles": "O", "cas": "7732-18-5"},
]


def _classify_tier0_entry(entry: dict[str, Any]) -> str | None:
    smi = str(entry.get("smiles") or "").strip()
    if not smi or len(smi) > 65 or "." in smi and "Na" not in smi and "K" not in smi and "Li" not in smi:
        return None
    cat = str(entry.get("category") or "")
    name = f"{entry.get('nameZh', '')} {entry.get('nameEn', '')}".lower()
    if "溶剂" in cat:
        return "inert_solvent"
    if any(k in name for k in ("hydride", "氢化", "borohydride", "dibal", "lialh4", "nabh4")):
        return "metal_hydride"
    if any(k in name for k in ("permanganate", "peroxide", "mcpba", "chromium", "bromine", "高锰酸", "过氧", "重铬酸")):
        return "strong_oxidant"
    if any(k in name for k in ("sulfuric acid", "hydrochloric", "trifluoroacetic", "perchloric", "硫酸", "盐酸", "三氟乙酸", "磷酸")):
        return "strong_acid"
    if any(k in name for k in ("hydroxide", "triethylamine", "dipea", "carbonate", "吡啶", "氢氧化", "三乙胺")):
        return "strong_base"
    if any(k in name for k in ("azide", "thiocyanate", "cyanide", "chloride", "bromide", "anhydride", "叠氮", "硫氰", "酰氯", "酸酐")):
        return "nucleophile_electrophile"
    if "无机" in cat:
        return "inorganic_salt"
    return None


def load_tier0_buckets(sqlite_path: Path | None) -> dict[str, list[dict[str, str]]]:
    buckets: dict[str, list[dict[str, str]]] = {k: list(v) for k, v in ROLE_SEEDS.items()}
    seen_smiles = {item["smiles"] for lst in buckets.values() for item in lst}

    loaded_entries: list[dict[str, Any]] = []
    if sqlite_path and sqlite_path.exists():
        try:
            conn = sqlite3.connect(f"file:{sqlite_path}?mode=ro", uri=True)
            cur = conn.cursor()
            cur.execute(
                "SELECT name_zh, name_en, cas, category, smiles FROM substances "
                "WHERE tier = 0 AND smiles IS NOT NULL AND smiles != '' LIMIT 3000"
            )
            for row in cur.fetchall():
                loaded_entries.append(
                    {"nameZh": row[0], "nameEn": row[1], "cas": row[2], "category": row[3], "smiles": row[4]}
                )
            conn.close()
        except Exception:
            loaded_entries = []

    if not loaded_entries and TIER0_JSON.exists():
        data = json.loads(TIER0_JSON.read_text(encoding="utf-8"))
        loaded_entries = data.get("entries", [])[:3500]

    for entry in loaded_entries:
        smi = str(entry.get("smiles") or "").strip()
        if not smi or smi in seen_smiles:
            continue
        role = _classify_tier0_entry(entry)
        if role:
            buckets[role].append(
                {
                    "title": str(entry.get("nameZh") or entry.get("nameEn") or smi),
                    "smiles": smi,
                    "cas": str(entry.get("cas") or ""),
                }
            )
            seen_smiles.add(smi)

    return buckets


def load_known_positives() -> list[dict[str, Any]]:
    positives: list[dict[str, Any]] = []
    if GOLDEN_JSONL.exists():
        for line in GOLDEN_JSONL.read_text(encoding="utf-8").splitlines():
            t = line.strip()
            if not t or t.startswith("#"):
                continue
            row = json.loads(t)
            if row.get("expected_reacts") is True:
                positives.append(row)
    return positives


def generate_batch(count: int, seed: int, sqlite_path: Path | None) -> list[dict[str, Any]]:
    rng = random.Random(seed)
    buckets = load_tier0_buckets(sqlite_path)
    bucket_keys = list(buckets.keys())
    positives = load_known_positives()
    if not positives:
        raise RuntimeError(f"No known positives found in {GOLDEN_JSONL}")

    n_strat = round(count * 0.40)
    n_pos = round(count * 0.35)
    n_pert = max(0, count - n_strat - n_pos)

    cases: list[dict[str, Any]] = []
    idx = 1

    # 1. Stratified Tier-0 Reagents (40%)
    for _ in range(n_strat):
        k = rng.randint(2, 5)
        chosen_roles = [rng.choice(bucket_keys) for _ in range(k)]
        reactants: list[str] = []
        titles: list[str] = []
        cas_list: list[str] = []
        used = set()
        for role in chosen_roles:
            pool = buckets[role]
            cand = rng.choice(pool)
            for _attempt in range(5):
                if cand["smiles"] not in used:
                    break
                cand = rng.choice(pool)
            if cand["smiles"] in used:
                continue
            used.add(cand["smiles"])
            reactants.append(cand["smiles"])
            titles.append(cand["title"])
            cas_list.append(cand.get("cas", ""))
        if len(reactants) < 2:
            fallback = rng.choice(buckets["inorganic_salt"])
            reactants.append(fallback["smiles"])
            titles.append(fallback["title"])
            cas_list.append(fallback.get("cas", ""))

        cases.append(
            {
                "case_id": f"fuzz_strat_{idx:04d}",
                "bucket": "stratified_reagent",
                "inputs": {
                    "reactants": reactants,
                    "reactant_titles": titles,
                    "reactant_cas": cas_list,
                    "solvent": rng.choice(SOLVENT_IDS),
                    "temp_k": rng.choice([273.15, 298.15, 333.15, 373.15]),
                    "stoich": [rng.choice(["1", "2", "excess"]) for _ in reactants],
                },
            }
        )
        idx += 1

    # 2. Known Positives (ORD / USPTO / curated benchmark subset, 35%)
    for _ in range(n_pos):
        base = rng.choice(positives)
        cases.append(
            {
                "case_id": f"fuzz_pos_{idx:04d}",
                "bucket": "known_positive",
                "expected_reacts": True,
                "expected_class": base.get("expected_class"),
                "expected_product_formulas": base.get("expected_product_formulas"),
                "source_case_id": base["case_id"],
                "inputs": json.loads(json.dumps(base["inputs"])),
            }
        )
        idx += 1

    # 3. Multi-Reactant Perturbations N=3..5 (25%)
    for _ in range(n_pert):
        base = rng.choice(positives)
        inp = json.loads(json.dumps(base["inputs"]))
        n_inject = rng.randint(1, 3)
        existing = set(inp["reactants"])
        titles = list(inp.get("reactant_titles") or inp["reactants"])
        stoich = list(inp.get("stoich") or ["1"] * len(inp["reactants"]))
        injected_titles: list[str] = []
        for _j in range(n_inject):
            spec = rng.choice(SPECTATOR_PERTURBATIONS)
            if spec["smiles"] in existing:
                continue
            existing.add(spec["smiles"])
            inp["reactants"].append(spec["smiles"])
            titles.append(spec["title"])
            stoich.append("excess")
            injected_titles.append(spec["title"])
        inp["reactant_titles"] = titles
        inp["stoich"] = stoich
        cases.append(
            {
                "case_id": f"fuzz_pert_{idx:04d}",
                "bucket": "multi_perturbation",
                "expected_reacts": True,
                "expected_class": base.get("expected_class"),
                "expected_product_formulas": base.get("expected_product_formulas"),
                "source_case_id": base["case_id"],
                "perturbed_with": injected_titles,
                "inputs": inp,
            }
        )
        idx += 1

    rng.shuffle(cases)
    return cases


def main() -> None:
    parser = argparse.ArgumentParser(description="Stratified 40/35/25 Carbene 2-5 component sampler")
    parser.add_argument("--count", type=int, default=120, help="Number of cases to sample (default: 120)")
    parser.add_argument("--seed", type=int, default=42, help="PRNG seed")
    parser.add_argument("--sqlite", type=str, default="", help="Optional path to carbene_core.sqlite")
    parser.add_argument("--out", type=str, required=True, help="Output JSONL path")
    args = parser.parse_args()

    sqlite_path: Path | None = Path(args.sqlite) if args.sqlite else None
    if sqlite_path is None:
        for cand in DEFAULT_SQLITE_CANDIDATES:
            if cand.exists():
                sqlite_path = cand
                break

    cases = generate_batch(args.count, args.seed, sqlite_path)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("".join(json.dumps(c, ensure_ascii=False) + "\n" for c in cases), encoding="utf-8")

    counts: dict[str, int] = {}
    for c in cases:
        counts[c["bucket"]] = counts.get(c["bucket"], 0) + 1
    print(f"Sampled {len(cases)} cases -> {out_path} | breakdown={counts}")


if __name__ == "__main__":
    main()
