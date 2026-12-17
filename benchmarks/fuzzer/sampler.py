#!/usr/bin/env python3
"""
Stage 1: Six-Bucket Stratified Sampler (v2) for 2-5 component Carbene fuzzing.

Buckets:
  1. catalytic (20%)         - Mixed substrate + catalyst / ligand / stoichiometric base & oxidant disambiguation
  2. explicit_negative (20%) - CAMEO ambient compatibles + ACS/Pfizer inert solvent-reagent pairs + neutral mixes
  3. positive_perturb (20%)  - Golden/known positives + 50% spectator/solvent perturbations (80% compatible, 20% adversarial quench)
  4. rare_polyfunc (15%)     - Filtered Tier-1 SQLite / Tier-0 JSON (MW <= 280, common elements, single-component)
  5. inorganic_redox (10%)   - Inorganic acid/base/salt/oxide/halogen/peroxide/metal across 250-1200 K + NIST thermo refs
  6. metamorphic (15%)       - Paired same-reactant condition flips (±catalyst, low/high T, protic vs aprotic solvent)
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import sqlite3
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
FUZZER_DIR = Path(__file__).resolve().parent
TRUTH_DIR = FUZZER_DIR / "truth_tables"
TIER0_JSON = REPO_ROOT / "public" / "data" / "kb" / "substances_extended.json"
GOLDEN_JSONL = REPO_ROOT / "benchmarks" / "golden_suite.jsonl"

DEFAULT_SQLITE_CANDIDATES = [
    REPO_ROOT / "carbene_core.sqlite",
    Path(r"D:\Carbene\data\kb\carbene_core.sqlite"),
    Path(os.path.expandvars(r"%APPDATA%\com.carbene.desktop\kb\carbene_core.sqlite")),
]

ALLOWED_RARE_ELEMENTS = {
    "C", "H", "N", "O", "S", "P", "F", "Cl", "Br", "I", "B", "Si",
    "Li", "Na", "K", "Mg", "Ca", "Fe", "Cu", "Zn", "Mn", "Pd", "Al",
}
RE_ELEMENT_TOKENS = re.compile(r"Cl|Br|Si|Li|Na|Mg|Ca|Fe|Cu|Zn|Mn|Pd|Al|[A-Z][a-z]?")

CATALYTIC_CASES: list[dict[str, Any]] = [
    {
        "reactants": ["O=[Mn]=O", "OO"],
        "reactant_titles": ["二氧化锰", "过氧化氢"],
        "solvent": "water",
        "temp_k": 298.15,
        "expected_reacts": True,
        "expected_product_formulas": ["H2O", "O2"],
        "forbidden_product_formulas": ["Mn"],
        "note": "MnO2 catalyzes H2O2 disproportionation (must not reduce to Mn)",
    },
    {
        "reactants": ["O=[Mn]=O", "OCc1ccccc1"],
        "reactant_titles": ["二氧化锰", "苯甲醇"],
        "solvent": "dcm",
        "temp_k": 298.15,
        "expected_reacts": True,
        "expected_product_formulas": ["C7H6O"],
        "note": "MnO2 is stoichiometric oxidant for benzylic alcohol (must NOT be stripped as catalyst)",
    },
    {
        "reactants": ["O=[Mn]=O", "Nc1ccc(CO)cc1"],
        "reactant_titles": ["二氧化锰", "4-氨基苯甲醇"],
        "solvent": "dcm",
        "temp_k": 298.15,
        "expected_reacts": True,
        "expected_product_formulas": ["C7H7NO"],
        "note": "Polyfunctional aminobenzyl alcohol selective benzylic oxidation",
    },
    {
        "reactants": ["O=[Mn]=O", "OC/C=C/c1ccccc1"],
        "reactant_titles": ["二氧化锰", "肉桂醇"],
        "solvent": "dcm",
        "temp_k": 298.15,
        "expected_reacts": True,
        "note": "Allylic alcohol oxidation by active MnO2",
    },
    {
        "reactants": ["c1ccccc1", "BrBr", "Br[Fe](Br)Br"],
        "reactant_titles": ["苯", "液溴", "三溴化铁"],
        "solvent": "dcm",
        "temp_k": 298.15,
        "expected_reacts": True,
        "note": "Lewis-acid catalyzed electrophilic aromatic bromination",
    },
    {
        "reactants": ["CC(=O)O", "CCO", "OS(=O)(=O)O"],
        "reactant_titles": ["乙酸", "乙醇", "浓硫酸"],
        "solvent": "neat",
        "temp_k": 353.15,
        "expected_reacts": True,
        "note": "Acid-catalyzed Fischer esterification",
    },
    {
        "reactants": ["CC(=O)OC(=O)C", "Oc1ccccc1", "CN(C)c1ccncc1"],
        "reactant_titles": ["乙酸酐", "苯酚", "DMAP"],
        "solvent": "dcm",
        "temp_k": 298.15,
        "expected_reacts": True,
        "note": "DMAP-catalyzed acylation of phenol",
    },
    {
        "reactants": ["O=[Mn]=O", "CCCCO"],
        "reactant_titles": ["二氧化锰", "1-丁醇"],
        "solvent": "dcm",
        "temp_k": 298.15,
        "expected_reacts": False,
        "note": "Unactivated aliphatic alcohol should NOT be oxidized by MnO2 at 298 K",
    },
]

EXPLICIT_NEGATIVE_CASES: list[dict[str, Any]] = [
    {"reactants": ["Cc1ccccc1", "C1CCOC1"], "reactant_titles": ["甲苯", "四氢呋喃"], "solvent": "neat", "temp_k": 298.15, "expected_reacts": False},
    {"reactants": ["CCCCCC", "ClCCl"], "reactant_titles": ["正己烷", "二氯甲烷"], "solvent": "neat", "temp_k": 298.15, "expected_reacts": False},
    {"reactants": ["Cc1ccccc1", "[Li+].[AlH4-]"], "reactant_titles": ["甲苯", "氢化铝锂"], "solvent": "anhydrous_thf", "temp_k": 298.15, "expected_reacts": False},
    {"reactants": ["[Na+].[N-]=[N+]=[N-]", "C1COCCO1"], "reactant_titles": ["叠氮化钠", "1,4-二氧六环"], "solvent": "neat", "temp_k": 298.15, "expected_reacts": False},
    {"reactants": ["[Na+].[Cl-]", "O"], "reactant_titles": ["氯化钠", "水"], "solvent": "water", "temp_k": 298.15, "expected_reacts": False},
    {"reactants": ["[Na+].[Na+].[O-]S(=O)(=O)[O-]", "CC#N"], "reactant_titles": ["硫酸钠", "乙腈"], "solvent": "acetonitrile", "temp_k": 298.15, "expected_reacts": False},
    {"reactants": ["CCCCCC", "[Na+].[OH-]"], "reactant_titles": ["正己烷", "氢氧化钠"], "solvent": "water", "temp_k": 298.15, "expected_reacts": False},
    {"reactants": ["c1ccccc1", "[Na+].[BH4-]"], "reactant_titles": ["苯", "硼氢化钠"], "solvent": "anhydrous_thf", "temp_k": 298.15, "expected_reacts": False},
    {"reactants": ["[Na+].[H-]", "C1CCOC1"], "reactant_titles": ["氢化钠", "四氢呋喃"], "solvent": "anhydrous_thf", "temp_k": 298.15, "expected_reacts": False},
    {"reactants": ["O=C(OO)c1cccc(Cl)c1", "ClCCl"], "reactant_titles": ["间氯过氧苯甲酸", "二氯甲烷"], "solvent": "dcm", "temp_k": 298.15, "expected_reacts": False},
]

INORGANIC_SPECIES = [
    {"title": "铁", "smiles": "[Fe]"},
    {"title": "铜", "smiles": "[Cu]"},
    {"title": "锌", "smiles": "[Zn]"},
    {"title": "二氧化锰", "smiles": "O=[Mn]=O"},
    {"title": "过氧化氢", "smiles": "OO"},
    {"title": "氢氧化钠", "smiles": "[Na+].[OH-]"},
    {"title": "氯化氢", "smiles": "Cl"},
    {"title": "浓硫酸", "smiles": "OS(=O)(=O)O"},
    {"title": "硝酸银", "smiles": "[Ag+].[O-][N+](=O)[O-]"},
    {"title": "氯化钠", "smiles": "[Na+].[Cl-]"},
    {"title": "硫酸铜", "smiles": "[Cu+2].[O-]S(=O)(=O)[O-]"},
    {"title": "碳酸钠", "smiles": "[Na+].[Na+].[O-]C(=O)[O-]"},
    {"title": "氯化钡", "smiles": "[Ba+2].[Cl-].[Cl-]"},
    {"title": "叠氮化钠", "smiles": "[Na+].[N-]=[N+]=[N-]"},
    {"title": "氯气", "smiles": "ClCl"},
    {"title": "液溴", "smiles": "BrBr"},
]

SPECTATORS = [
    {"title": "氯化钠", "smiles": "[Na+].[Cl-]"},
    {"title": "无水硫酸钠", "smiles": "[Na+].[Na+].[O-]S(=O)(=O)[O-]"},
    {"title": "甲苯", "smiles": "Cc1ccccc1"},
    {"title": "乙腈", "smiles": "CC#N"},
]

METAMORPHIC_TEMPLATES: list[dict[str, Any]] = [
    {
        "kind": "catalyst_toggle",
        "base": {
            "reactants": ["c1ccccc1", "BrBr"],
            "reactant_titles": ["苯", "液溴"],
            "solvent": "dcm",
            "temp_k": 298.15,
        },
        "flipped": {
            "reactants": ["c1ccccc1", "BrBr", "Br[Fe](Br)Br"],
            "reactant_titles": ["苯", "液溴", "三溴化铁"],
            "solvent": "dcm",
            "temp_k": 298.15,
        },
    },
    {
        "kind": "catalyst_toggle",
        "base": {
            "reactants": ["OO", "O"],
            "reactant_titles": ["过氧化氢", "水"],
            "solvent": "water",
            "temp_k": 298.15,
        },
        "flipped": {
            "reactants": ["OO", "O=[Mn]=O"],
            "reactant_titles": ["过氧化氢", "二氧化锰"],
            "solvent": "water",
            "temp_k": 298.15,
        },
    },
    {
        "kind": "temperature_flip",
        "base": {
            "reactants": ["O=C(O)CC(=O)O", "O"],
            "reactant_titles": ["丙二酸", "水"],
            "solvent": "neat",
            "temp_k": 298.15,
        },
        "flipped": {
            "reactants": ["O=C(O)CC(=O)O", "O"],
            "reactant_titles": ["丙二酸", "水"],
            "solvent": "neat",
            "temp_k": 430.15,
        },
    },
    {
        "kind": "solvent_protic_vs_aprotic",
        "base": {
            "reactants": ["CCCCBr", "[Na+].[N-]=[N+]=[N-]"],
            "reactant_titles": ["1-溴丁烷", "叠氮化钠"],
            "solvent": "dmso",
            "temp_k": 323.15,
        },
        "flipped": {
            "reactants": ["CCCCBr", "[Na+].[N-]=[N+]=[N-]"],
            "reactant_titles": ["1-溴丁烷", "叠氮化钠"],
            "solvent": "protic_alcohol",
            "temp_k": 323.15,
        },
    },
    {
        "kind": "solvent_quench_flip",
        "base": {
            "reactants": ["O=Cc1ccccc1", "[Li+].[AlH4-]"],
            "reactant_titles": ["苯甲醛", "氢化铝锂"],
            "solvent": "anhydrous_thf",
            "temp_k": 273.15,
        },
        "flipped": {
            "reactants": ["O=Cc1ccccc1", "[Li+].[AlH4-]"],
            "reactant_titles": ["苯甲醛", "氢化铝锂"],
            "solvent": "water",
            "temp_k": 298.15,
        },
    },
]


def _pick_compatible_solvent(reactants: list[str], rng: random.Random) -> str:
    joined = " ".join(reactants)
    if any(k in joined for k in ("[AlH4-]", "[H-]", "[Mg", "[Li]")):
        return rng.choice(["anhydrous_thf", "toluene"])
    if any(k in joined for k in ("[Ag+]", "[Cu+2]", "[Ba+2]", "[OH-]", "[O-]S(=O)(=O)[O-]")):
        return "water"
    if "[N-]=[N+]=[N-]" in joined:
        return rng.choice(["acetonitrile", "dmso", "dmf", "water"])
    if "O=[Mn]=O" in joined:
        return "water" if "OO" in reactants else "dcm"
    return rng.choice(["dcm", "acetonitrile", "anhydrous_thf", "dmf", "toluene", "neat"])


def _is_clean_rare_smiles(smi: str) -> bool:
    if not smi or len(smi) > 48 or "." in smi:
        return False
    heavy = sum(1 for ch in smi if ch.isalpha() and ch.upper() != "H")
    if heavy < 4 or heavy > 20:
        return False
    for tok in RE_ELEMENT_TOKENS.findall(smi):
        if tok[0].islower():
            continue
        if tok not in ALLOWED_RARE_ELEMENTS:
            return False
    return True


def _random_temp_k(rng: random.Random) -> float:
    """Stratified random reaction temperature across cryogenic, ambient, warm/reflux, and high-T regimes (195-1200 K)."""
    band = rng.choices(
        ["cryo", "ambient", "warm", "high_T"],
        weights=[0.10, 0.35, 0.35, 0.20],
        k=1,
    )[0]
    if band == "cryo":
        return round(rng.uniform(195.0, 273.15), 2)
    if band == "ambient":
        return round(rng.uniform(273.15, 323.15), 2)
    if band == "warm":
        return round(rng.uniform(323.15, 473.15), 2)
    return round(rng.uniform(473.15, 1200.0), 2)


def _random_pressure_atm(rng: random.Random) -> float:
    """Stratified random reaction pressure across vacuum, ambient 1 atm, moderate, and autoclave regimes (0.01-100 atm)."""
    band = rng.choices(
        ["vacuum", "ambient", "moderate", "high"],
        weights=[0.15, 0.45, 0.25, 0.15],
        k=1,
    )[0]
    if band == "vacuum":
        return round(10 ** rng.uniform(-2.0, -0.3), 3)
    if band == "ambient":
        return 1.0
    if band == "moderate":
        return round(rng.uniform(1.5, 15.0), 2)
    return round(rng.uniform(15.0, 100.0), 1)


def load_rare_pool(sqlite_path: Path | None, rng: random.Random, limit: int = 400) -> list[dict[str, str]]:
    pool: list[dict[str, str]] = []
    if sqlite_path and sqlite_path.exists():
        try:
            conn = sqlite3.connect(f"file:{sqlite_path}?mode=ro", uri=True)
            cur = conn.cursor()
            cur.execute("SELECT MIN(rowid), MAX(rowid) FROM substances")
            bounds = cur.fetchone()
            min_id = int(bounds[0] or 1) if bounds else 1
            max_id = int(bounds[1] or 0) if bounds else 0
            seen_smiles: set[str] = set()
            if max_id >= min_id:
                span = max_id - min_id + 1
                # Uniform random rowid sampling across the entire 500k+ SQLite library (O(1) indexed lookups)
                for _attempt in range(12):
                    if len(pool) >= limit:
                        break
                    sample_n = min(600, span)
                    rids = rng.sample(range(min_id, max_id + 1), sample_n)
                    placeholders = ",".join("?" for _ in rids)
                    cur.execute(
                        f"SELECT name_zh, name_en, smiles FROM substances "
                        f"WHERE rowid IN ({placeholders}) "
                        f"AND smiles IS NOT NULL AND length(smiles) BETWEEN 5 AND 45 "
                        f"AND (mw IS NULL OR mw <= 280)",
                        rids,
                    )
                    rows = cur.fetchall()
                    rng.shuffle(rows)
                    for zh, en, smi in rows:
                        s = str(smi or "").strip()
                        if s not in seen_smiles and _is_clean_rare_smiles(s):
                            seen_smiles.add(s)
                            pool.append({"title": str(zh or en or s), "smiles": s})
                            if len(pool) >= limit:
                                break
            conn.close()
        except Exception:
            pool = []

    if not pool and TIER0_JSON.exists():
        try:
            data = json.loads(TIER0_JSON.read_text(encoding="utf-8"))
            entries = list(data.get("entries", []))
            rng.shuffle(entries)
            for e in entries:
                s = str(e.get("smiles") or "").strip()
                if _is_clean_rare_smiles(s):
                    pool.append({"title": str(e.get("nameZh") or e.get("nameEn") or s), "smiles": s})
                    if len(pool) >= limit:
                        break
        except Exception:
            pass

    if not pool:
        pool = [
            {"title": "4-氨基苯甲醇", "smiles": "Nc1ccc(CO)cc1"},
            {"title": "2-溴吡啶", "smiles": "Brc1ccccn1"},
            {"title": "丙烯酸甲酯", "smiles": "C=CC(=O)OC"},
            {"title": "苯硼酸", "smiles": "OB(O)c1ccccc1"},
            {"title": "对氟苯甲醛", "smiles": "O=Cc1ccc(F)cc1"},
            {"title": "三甲基氯硅烷", "smiles": "C[Si](C)(C)Cl"},
            {"title": "水杨酸", "smiles": "O=C(O)c1ccccc1O"},
            {"title": "肉桂醛", "smiles": "O=C/C=C/c1ccccc1"},
        ]
    return pool


def load_known_positives() -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if GOLDEN_JSONL.exists():
        for line in GOLDEN_JSONL.read_text(encoding="utf-8").splitlines():
            t = line.strip()
            if not t or t.startswith("#"):
                continue
            row = json.loads(t)
            if row.get("expected_reacts") is True:
                out.append(row)
    return out


def load_thermo_refs() -> list[dict[str, Any]]:
    p = TRUTH_DIR / "thermo_reference.json"
    if not p.exists():
        return []
    try:
        return json.loads(p.read_text(encoding="utf-8")).get("cases", [])
    except Exception:
        return []


def generate_batch(count: int, seed: int, sqlite_path: Path | None) -> list[dict[str, Any]]:
    rng = random.Random(seed)
    positives = load_known_positives()
    thermo_refs = load_thermo_refs()
    rare_pool = load_rare_pool(sqlite_path, rng)

    n_cat = max(1, round(count * 0.20))
    n_neg = max(1, round(count * 0.20))
    n_pos = max(1, round(count * 0.20))
    n_rare = max(1, round(count * 0.15))
    n_inorg = max(1, round(count * 0.10))
    n_meta = max(2, count - n_cat - n_neg - n_pos - n_rare - n_inorg)
    if n_meta % 2 != 0:
        n_meta += 1

    cases: list[dict[str, Any]] = []
    idx = 1

    # 1. Catalytic bucket (20%)
    for i in range(n_cat):
        tpl = CATALYTIC_CASES[i % len(CATALYTIC_CASES)]
        reactants = list(tpl["reactants"])
        titles = list(tpl["reactant_titles"])
        # Shuffle reactant/catalyst order to test role partition
        order = list(range(len(reactants)))
        rng.shuffle(order)
        cases.append({
            "case_id": f"cat_{idx:04d}",
            "bucket": "catalytic",
            "expected_reacts": tpl.get("expected_reacts"),
            "expected_product_formulas": tpl.get("expected_product_formulas"),
            "forbidden_product_formulas": tpl.get("forbidden_product_formulas"),
            "inputs": {
                "reactants": [reactants[j] for j in order],
                "reactant_titles": [titles[j] for j in order],
                "solvent": tpl["solvent"],
                "temp_k": tpl["temp_k"],
            },
        })
        idx += 1

    # 2. Explicit negative bucket (20%)
    for i in range(n_neg):
        tpl = EXPLICIT_NEGATIVE_CASES[i % len(EXPLICIT_NEGATIVE_CASES)]
        cases.append({
            "case_id": f"neg_{idx:04d}",
            "bucket": "explicit_negative",
            "expected_reacts": False,
            "inputs": {
                "reactants": list(tpl["reactants"]),
                "reactant_titles": list(tpl["reactant_titles"]),
                "solvent": tpl["solvent"],
                "temp_k": tpl["temp_k"],
            },
        })
        idx += 1

    # 3. Positive + multi-reactant perturbation bucket (20%)
    for i in range(n_pos):
        if positives:
            base = positives[i % len(positives)]
            inp = base.get("inputs", {})
            reactants = list(inp.get("reactants", []))
            titles = list(inp.get("reactant_titles", reactants))
            solvent = inp.get("solvent") or _pick_compatible_solvent(reactants, rng)
            temp_k = inp.get("temp_k", 298.15)
            # 50% inject spectator
            if rng.random() < 0.50:
                sp = rng.choice(SPECTATORS)
                if sp["smiles"] not in reactants:
                    reactants.append(sp["smiles"])
                    titles.append(sp["title"])
            cases.append({
                "case_id": f"pos_{idx:04d}",
                "bucket": "positive_perturb",
                "expected_reacts": base.get("expected_reacts", True),
                "expected_class": base.get("expected_class"),
                "expected_product_formulas": base.get("expected_product_formulas"),
                "inputs": {
                    "reactants": reactants,
                    "reactant_titles": titles,
                    "solvent": solvent,
                    "temp_k": temp_k,
                },
            })
        idx += 1

    # 4. Rare / polyfunctional bucket (15%) — full 500k SQLite uniform sampling, 2-6 substances, random T & P
    for _ in range(n_rare):
        k = rng.randint(2, 6)
        picked = rng.sample(rare_pool, min(k, len(rare_pool)))
        reactants = [p["smiles"] for p in picked]
        titles = [p["title"] for p in picked]
        solvent = _pick_compatible_solvent(reactants, rng)
        cases.append({
            "case_id": f"rare_{idx:04d}",
            "bucket": "rare_polyfunc",
            "inputs": {
                "reactants": reactants,
                "reactant_titles": titles,
                "solvent": solvent,
                "temp_k": _random_temp_k(rng),
                "pressure_atm": _random_pressure_atm(rng),
            },
        })
        idx += 1

    # 5. Inorganic & redox bucket (10%) — NIST refs + random 2-6 component inorganic mixes with random T & P
    for i in range(n_inorg):
        if i < len(thermo_refs):
            ref = thermo_refs[i]
            cases.append({
                "case_id": f"inorg_{idx:04d}",
                "bucket": "inorganic_redox",
                "expected_reacts": ref.get("expected_reacts"),
                "expected_product_formulas": ref.get("expected_product_formulas"),
                "forbidden_product_formulas": ref.get("forbidden_product_formulas"),
                "delta_g_range_kj": ref.get("delta_g_range_kj"),
                "inputs": {
                    "reactants": list(ref["reactants"]),
                    "reactant_titles": list(ref.get("reactant_titles", ref["reactants"])),
                    "solvent": ref.get("solvent", "water"),
                    "temp_k": ref.get("temp_k", 298.15),
                    "pressure_atm": ref.get("pressure_atm", 1.0),
                },
            })
        else:
            picked = rng.sample(INORGANIC_SPECIES, rng.randint(2, 6))
            reactants = [p["smiles"] for p in picked]
            titles = [p["title"] for p in picked]
            cases.append({
                "case_id": f"inorg_{idx:04d}",
                "bucket": "inorganic_redox",
                "inputs": {
                    "reactants": reactants,
                    "reactant_titles": titles,
                    "solvent": rng.choice(["water", "neat"]),
                    "temp_k": _random_temp_k(rng),
                    "pressure_atm": _random_pressure_atm(rng),
                },
            })
        idx += 1

    # 6. Metamorphic pairs bucket (15%)
    n_pairs = n_meta // 2
    for p_idx in range(n_pairs):
        tpl = METAMORPHIC_TEMPLATES[p_idx % len(METAMORPHIC_TEMPLATES)]
        grp = f"meta_grp_{p_idx + 1:03d}"
        for variant in ("base", "flipped"):
            spec = tpl[variant]
            cases.append({
                "case_id": f"meta_{idx:04d}",
                "bucket": "metamorphic",
                "metamorphic_group": grp,
                "metamorphic_kind": tpl["kind"],
                "metamorphic_variant": variant,
                "inputs": {
                    "reactants": list(spec["reactants"]),
                    "reactant_titles": list(spec["reactant_titles"]),
                    "solvent": spec["solvent"],
                    "temp_k": spec["temp_k"],
                },
            })
            idx += 1

    return cases[:count]


def find_sqlite(explicit: str | None) -> Path | None:
    if explicit:
        p = Path(explicit)
        return p if p.exists() else None
    for cand in DEFAULT_SQLITE_CANDIDATES:
        if cand.exists():
            return cand
    return None


def main() -> None:
    ap = argparse.ArgumentParser(description="Carbene 6-bucket stratified fuzzer sampler")
    ap.add_argument("--count", type=int, default=200)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--sqlite", type=str, default=None)
    ap.add_argument("--out", type=str, required=True)
    args = ap.parse_args()

    sqlite_path = find_sqlite(args.sqlite)
    cases = generate_batch(args.count, args.seed, sqlite_path)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        for c in cases:
            f.write(json.dumps(c, ensure_ascii=False) + "\n")
    print(f"sampler: wrote {len(cases)} cases (6 buckets, seed={args.seed}) -> {out_path}")


if __name__ == "__main__":
    main()
