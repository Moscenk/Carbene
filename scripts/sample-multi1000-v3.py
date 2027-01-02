#!/usr/bin/env python3
"""
Multi-1000 v3 Balanced 5-Dataset Stratified Sampler (5 x 200 = 1,000, 0 duplicates).
Sources (20% each):
  1. FlowER             (200) - D:/Carbene/datasets/flower
  2. ORDerly            (200) - D:/Carbene/datasets/orderly/ORDerly-main.zip (prioritizes non-USPTO / rich condition rows)
  3. RxnINSIGHT_Zenodo  (200) - D:/Carbene/datasets/rxn_insight_zenodo/uspto_rxn_insight.gzip (stratified across 10+1 classes)
  4. USPTO              (200) - D:/Carbene/datasets/uspto (50 each from 50K, MIT, STEREO, FULL)
  5. I/CChO             (200) - benchmarks/real_ccho_icho_exams.jsonl (100 CChO + 100 IChO official exams)

Iron rules:
  - Strictly excludes Curated-Olympiad-20y (synthetic) and legacy rxn_insight folder.
  - Strictly rejects any seed already recorded in docs/audits/used_seeds.json.
  - Cross-dataset deduplication by normalized canonical_reactants >> canonical_products.
"""

import argparse
import io
import json
import random
import re
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import pyarrow.parquet as pq

ATOM_MAP_RE = re.compile(r":(\d+)\]")
RXN_SMILES_RE = re.compile(
    r"([A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]*>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+)"
)


def is_valid_smi(v) -> bool:
    if not isinstance(v, str):
        return False
    s = v.strip()
    return bool(s) and s not in ("<missing>", "None", "nan", "NaN", "NULL", "null")


def strip_atom_maps(smi: str) -> str:
    return ATOM_MAP_RE.sub("]", smi).strip()


def canonical_rxn_key(rxn_smiles: str) -> str:
    cleaned = strip_atom_maps(rxn_smiles)
    parts = cleaned.split(">")
    if len(parts) != 3:
        return cleaned
    lhs_tokens = sorted(
        {tok.strip() for tok in (parts[0].split(".") + parts[1].split(".")) if tok.strip()}
    )
    rhs_tokens = sorted({tok.strip() for tok in parts[2].split(".") if tok.strip()})
    return f"{'.'.join(lhs_tokens)}>>{'.'.join(rhs_tokens)}"


def normalize_rxn(rxn_smiles: str) -> str | None:
    cleaned = strip_atom_maps(rxn_smiles)
    parts = cleaned.split(">")
    if len(parts) != 3:
        return None
    lhs = ".".join(t.strip() for t in parts[0].split(".") if t.strip())
    mid = ".".join(t.strip() for t in parts[1].split(".") if t.strip())
    rhs = ".".join(t.strip() for t in parts[2].split(".") if t.strip())
    if not lhs or not rhs:
        return None
    out = f"{lhs}>{mid}>{rhs}"
    if len(out) > 320:
        return None
    return out


def take_unique(candidates: list[dict], target: int, seen_keys: set[str]) -> list[dict]:
    chosen: list[dict] = []
    for item in candidates:
        if len(chosen) >= target:
            break
        key = canonical_rxn_key(item["rxnSmiles"])
        if key in seen_keys:
            continue
        seen_keys.add(key)
        chosen.append(item)
    return chosen


def sample_iccho(real_path: Path, rng: random.Random, target: int, seen_keys: set[str]) -> list[dict]:
    rows = [json.loads(l) for l in real_path.read_text(encoding="utf-8").splitlines() if l.strip()]
    ccho = [r for r in rows if "CChO" in str(r.get("source", ""))]
    icho = [r for r in rows if "IChO" in str(r.get("source", ""))]
    rng.shuffle(ccho)
    rng.shuffle(icho)

    half = target // 2
    out: list[dict] = []
    for pool, quota in ((ccho, half), (icho, target - half)):
        sub: list[dict] = []
        for r in pool:
            if len(sub) >= quota:
                break
            rxn = normalize_rxn(str(r.get("rxnSmiles", "")))
            if not rxn:
                continue
            key = canonical_rxn_key(rxn)
            if key in seen_keys:
                continue
            seen_keys.add(key)
            sub.append({
                "source": "I/CChO",
                "subSource": str(r.get("source", "I/CChO")),
                "lineNo": int(r.get("lineNo") or 0),
                "rxnClass": str(r.get("rxnClass") or r.get("source") or "I/CChO"),
                "rxnName": str(r.get("rxnName") or r.get("officialEquation") or ""),
                "rxnSmiles": rxn,
            })
        out.extend(sub)
    return out


def sample_flower(flower_dir: Path, rng: random.Random, target: int, seen_keys: set[str]) -> list[dict]:
    candidates: list[dict] = []
    for fname in ("val-00000-of-00001.parquet", "test-00000-of-00001.parquet"):
        pf_path = flower_dir / fname
        if not pf_path.exists():
            continue
        tbl = pq.read_table(
            pf_path,
            columns=["rxn_idx", "elem_reac_min", "elem_prod_min", "elem_reac_equ", "rxn_prod_equ"],
        )
        rows = tbl.to_pylist()
        idxs = list(range(len(rows)))
        rng.shuffle(idxs)
        for i in idxs[:4000]:
            r = rows[i]
            if is_valid_smi(r.get("elem_reac_min")) and is_valid_smi(r.get("elem_prod_min")):
                rxn = normalize_rxn(f"{r['elem_reac_min'].strip()}>>{r['elem_prod_min'].strip()}")
                if rxn:
                    candidates.append({
                        "source": "FlowER",
                        "subSource": f"{fname}:min",
                        "lineNo": int(r.get("rxn_idx") or i),
                        "rxnClass": "FlowER_elementary",
                        "rxnName": f"FlowER:{r.get('rxn_idx', i)}",
                        "rxnSmiles": rxn,
                    })
            if is_valid_smi(r.get("elem_reac_equ")) and is_valid_smi(r.get("rxn_prod_equ")):
                rxn = normalize_rxn(f"{r['elem_reac_equ'].strip()}>>{r['rxn_prod_equ'].strip()}")
                if rxn:
                    candidates.append({
                        "source": "FlowER",
                        "subSource": f"{fname}:equ",
                        "lineNo": int(r.get("rxn_idx") or i),
                        "rxnClass": "FlowER_equilibrated",
                        "rxnName": f"FlowER_equ:{r.get('rxn_idx', i)}",
                        "rxnSmiles": rxn,
                    })
    rng.shuffle(candidates)
    return take_unique(candidates, target, seen_keys)


def sample_orderly(orderly_zip: Path, rng: random.Random, target: int, seen_keys: set[str]) -> list[dict]:
    non_uspto_candidates: list[dict] = []
    uspto_rich_candidates: list[dict] = []
    with zipfile.ZipFile(orderly_zip) as zf:
        parquets = [
            n
            for n in zf.namelist()
            if "extracted_ord_test_data_trust_labelling/extracted_ords/" in n and n.endswith(".parquet")
        ]
        # Fallback to dont_trust_labelling if needed
        if not parquets:
            parquets = [n for n in zf.namelist() if "extracted_ords/" in n and n.endswith(".parquet")]

        for inner in sorted(parquets):
            base = Path(inner).stem
            is_uspto = base.lower().startswith("uspto")
            tbl = pq.read_table(io.BytesIO(zf.read(inner)))
            cols = tbl.column_names
            r_cols = sorted([c for c in cols if c.startswith("reactant_")])
            a_cols = sorted([c for c in cols if c.startswith("agent_")])
            s_cols = sorted([c for c in cols if c.startswith("solvent_")])
            p_cols = sorted([c for c in cols if c.startswith("product_")])
            has_temp_col = "temperature" in cols
            rows = tbl.to_pylist()
            idxs = list(range(len(rows)))
            rng.shuffle(idxs)
            for i in idxs:
                r = rows[i]
                reacs = [r[c].strip() for c in r_cols if is_valid_smi(r.get(c))]
                agents = [r[c].strip() for c in a_cols if is_valid_smi(r.get(c))]
                solvs = [r[c].strip() for c in s_cols if is_valid_smi(r.get(c))]
                prods = [r[c].strip() for c in p_cols if is_valid_smi(r.get(c))]
                if not reacs or not prods:
                    continue
                if len(reacs) + len(agents) > 7:
                    agents = agents[: max(0, 7 - len(reacs))]
                rxn = normalize_rxn(f"{'.'.join(reacs)}>{'.'.join(agents)}>{'.'.join(prods)}")
                if not rxn:
                    continue
                temp_val = r.get("temperature") if has_temp_col else None
                has_cond = bool(agents or solvs or (temp_val is not None and str(temp_val) not in ("nan", "None", "")))
                item = {
                    "source": "ORDerly",
                    "subSource": base,
                    "lineNo": i + 1,
                    "rxnClass": "ORDerly_nonUSPTO" if not is_uspto else "ORDerly_conditioned",
                    "rxnName": f"ORDerly:{base}:{i + 1}",
                    "refSolvent": ".".join(solvs[:2]),
                    "rxnSmiles": rxn,
                }
                if not is_uspto:
                    non_uspto_candidates.append(item)
                elif has_cond:
                    uspto_rich_candidates.append(item)

    rng.shuffle(non_uspto_candidates)
    rng.shuffle(uspto_rich_candidates)
    # Prioritize non-USPTO ELN/ORD subsets first, then conditioned ORDerly subsets
    chosen = take_unique(non_uspto_candidates, target, seen_keys)
    if len(chosen) < target:
        chosen.extend(take_unique(uspto_rich_candidates, target - len(chosen), seen_keys))
    return chosen


def sample_rxn_insight_zenodo(
    parquet_path: Path, rng: random.Random, target: int, seen_keys: set[str]
) -> list[dict]:
    pf = pq.ParquetFile(parquet_path)
    cols = ["REACTION", "CLASS", "NAME", "SOLVENT", "REAGENT", "CATALYST"]
    by_class: dict[str, list[dict]] = {}
    seen_rows = 0
    # Offset starting row group pseudo-randomly using seed so each wave sees fresh slices of the 1.5GB file
    num_rg = pf.num_row_groups
    rg_order = list(range(num_rg))
    rng.shuffle(rg_order)

    for rg_idx in rg_order:
        tbl = pf.read_row_group(rg_idx, columns=cols)
        rows = tbl.to_pylist()
        idxs = list(range(len(rows)))
        rng.shuffle(idxs)
        for i in idxs:
            r = rows[i]
            raw_rxn = r.get("REACTION")
            if not is_valid_smi(raw_rxn):
                continue
            rxn_s = strip_atom_maps(str(raw_rxn))
            parts = rxn_s.split(">")
            if len(parts) != 3:
                continue
            extras: list[str] = []
            lhs_set = {t.strip() for t in parts[0].split(".") if t.strip()}
            for col in ("REAGENT", "CATALYST"):
                val = r.get(col)
                if is_valid_smi(val):
                    for tok in str(val).strip().split("."):
                        t = strip_atom_maps(tok)
                        if t and t not in extras and t not in lhs_set:
                            extras.append(t)
            mid_existing = [x.strip() for x in parts[1].split(".") if x.strip()]
            merged_mid = list(dict.fromkeys(mid_existing + extras))[:4]
            norm = normalize_rxn(f"{parts[0]}>{'.'.join(merged_mid)}>{parts[2]}")
            if not norm:
                continue
            seen_rows += 1
            cls = str(r.get("CLASS") or "Miscellaneous").strip()
            bucket = by_class.setdefault(cls, [])
            if len(bucket) < 120:
                bucket.append({
                    "source": "RxnINSIGHT_Zenodo",
                    "subSource": cls,
                    "lineNo": rg_idx * 100000 + i + 1,
                    "rxnClass": cls,
                    "rxnName": str(r.get("NAME") or "").strip(),
                    "refSolvent": str(r.get("SOLVENT") or "").strip(),
                    "rxnSmiles": norm,
                })
        # Stop once we have >= 11 classes with plenty of candidates
        if len(by_class) >= 10 and all(len(v) >= 40 for v in by_class.values()) and seen_rows >= 40000:
            break

    cls_keys = sorted(by_class.keys())
    for c in cls_keys:
        rng.shuffle(by_class[c])

    chosen: list[dict] = []
    while len(chosen) < target:
        added_round = 0
        for c in cls_keys:
            while by_class[c] and len(chosen) < target:
                cand = by_class[c].pop()
                key = canonical_rxn_key(cand["rxnSmiles"])
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                chosen.append(cand)
                added_round += 1
                break
        if added_round == 0:
            break
    return chosen


def sample_uspto(uspto_dir: Path, rng: random.Random, target: int, seen_keys: set[str]) -> list[dict]:
    files = ["USPTO_50K.csv", "USPTO_MIT.csv", "USPTO_STEREO.csv", "USPTO_FULL.csv"]
    per_file = target // len(files)
    chosen: list[dict] = []

    for idx_f, fname in enumerate(files):
        fpath = uspto_dir / fname
        if not fpath.exists():
            continue
        quota = per_file if idx_f < len(files) - 1 else target - len(chosen)
        pool_size = quota * 4
        max_scan = 60000 if "50K" in fname else 180000
        reservoir: list[dict] = []
        seen_local = 0
        with fpath.open("r", encoding="utf-8", errors="ignore") as f:
            for ln, line in enumerate(f, 1):
                if ln == 1 and ">" not in line:
                    continue
                if ln > max_scan:
                    break
                m = RXN_SMILES_RE.search(line)
                if not m:
                    continue
                norm = normalize_rxn(m.group(1))
                if not norm:
                    continue
                seen_local += 1
                item = {
                    "source": "USPTO",
                    "subSource": fname.replace(".csv", ""),
                    "lineNo": ln,
                    "rxnClass": fname.replace(".csv", ""),
                    "rxnName": f"{fname.replace('.csv', '')}:{ln}",
                    "rxnSmiles": norm,
                }
                if len(reservoir) < pool_size:
                    reservoir.append(item)
                else:
                    j = rng.randrange(seen_local)
                    if j < pool_size:
                        reservoir[j] = item
        rng.shuffle(reservoir)
        chosen.extend(take_unique(reservoir, quota, seen_keys))
    return chosen


def main():
    ap = argparse.ArgumentParser(description="Multi-1000 v3 Balanced 5-Dataset Stratified Sampler")
    ap.add_argument("--seed", type=int, required=True, help="Brand-new positive integer seed")
    ap.add_argument("--datasets", default=r"D:\Carbene\datasets", help="External datasets directory")
    ap.add_argument("--out", default="", help="Output JSONL path")
    args = ap.parse_args()

    if args.seed <= 0:
        print("ERROR: --seed must be a positive integer.", file=sys.stderr)
        sys.exit(1)

    root = Path.cwd()
    used_seeds_path = root / "docs" / "audits" / "used_seeds.json"
    used_seeds = {"seeds": []}
    if used_seeds_path.exists():
        used_seeds = json.loads(used_seeds_path.read_text(encoding="utf-8"))
    if any(entry.get("seed") == args.seed for entry in used_seeds.get("seeds", [])):
        print(
            f"ERROR: Seed {args.seed} was ALREADY USED in docs/audits/used_seeds.json! Pick a brand-new seed.",
            file=sys.stderr,
        )
        sys.exit(1)

    rng = random.Random(args.seed)
    datasets_root = Path(args.datasets)
    seen_keys: set[str] = set()

    # Sample in order of smallest/strictest pools first so cross-source dedup never starves any pool
    s_iccho = sample_iccho(root / "benchmarks" / "real_ccho_icho_exams.jsonl", rng, 200, seen_keys)
    s_orderly = sample_orderly(datasets_root / "orderly" / "ORDerly-main.zip", rng, 200, seen_keys)
    s_flower = sample_flower(datasets_root / "flower", rng, 200, seen_keys)
    s_rxni = sample_rxn_insight_zenodo(
        datasets_root / "rxn_insight_zenodo" / "uspto_rxn_insight.gzip", rng, 200, seen_keys
    )
    s_uspto = sample_uspto(datasets_root / "uspto", rng, 200, seen_keys)

    combined = s_iccho + s_orderly + s_flower + s_rxni + s_uspto
    rng.shuffle(combined)
    for idx, r in enumerate(combined, 1):
        r["lineNo"] = idx

    out_path = Path(args.out) if args.out else root / "benchmarks" / f"multi_1000_v3_seed_{args.seed}.jsonl"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        for r in combined:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    counts: dict[str, int] = {}
    rxni_classes: dict[str, int] = {}
    for r in combined:
        counts[r["source"]] = counts.get(r["source"], 0) + 1
        if r["source"] == "RxnINSIGHT_Zenodo":
            rxni_classes[r["rxnClass"]] = rxni_classes.get(r["rxnClass"], 0) + 1

    # Verify strict 1,000 total and 0 duplicates
    unique_check = len({canonical_rxn_key(r["rxnSmiles"]) for r in combined})
    assert len(combined) == 1000, f"Expected 1000 reactions, got {len(combined)} ({counts})"
    assert unique_check == 1000, f"Duplicate detected: {unique_check}/1000 unique"

    used_seeds["seeds"].append({
        "seed": args.seed,
        "schema": "multi1000_v3",
        "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "total": len(combined),
        "unique": unique_check,
        "outPath": str(out_path),
        "counts": counts,
    })
    used_seeds_path.parent.mkdir(parents=True, exist_ok=True)
    used_seeds_path.write_text(json.dumps(used_seeds, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"=== Multi-1000 v3 Sampled (seed={args.seed}, total={len(combined)}, unique={unique_check}) ===")
    print("Source breakdown:", json.dumps(counts, ensure_ascii=False))
    print("RxnINSIGHT_Zenodo class breakdown:", json.dumps(rxni_classes, ensure_ascii=False))
    print(f"Saved to: {out_path}")


if __name__ == "__main__":
    main()
