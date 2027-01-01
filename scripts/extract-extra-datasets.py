import argparse
import io
import json
import random
import zipfile
from pathlib import Path
import pyarrow.parquet as pq


def is_valid_smi(v) -> bool:
    if not isinstance(v, str):
        return False
    s = v.strip()
    return bool(s) and s not in ("<missing>", "None", "nan", "NaN")


def sample_flower(flower_dir: Path, rng: random.Random, n_min: int, n_full: int) -> list[dict]:
    out: list[dict] = []
    pf_path = flower_dir / "val-00000-of-00001.parquet"
    if not pf_path.exists():
        return out
    tbl = pq.read_table(
        pf_path,
        columns=["rxn_idx", "elem_reac_min", "elem_prod_min", "elem_reac_equ", "rxn_prod_equ"],
    )
    rows = tbl.to_pylist()
    idxs = list(range(len(rows)))
    rng.shuffle(idxs)

    min_added = 0
    full_added = 0
    for i in idxs:
        r = rows[i]
        if min_added < n_min and is_valid_smi(r["elem_reac_min"]) and is_valid_smi(r["elem_prod_min"]):
            reac = r["elem_reac_min"].strip()
            prod = r["elem_prod_min"].strip()
            if len(reac) <= 180 and len(prod) <= 180:
                out.append({
                    "source": "FlowER_min",
                    "lineNo": int(r["rxn_idx"]),
                    "rxnSmiles": f"{reac}>>{prod}",
                })
                min_added += 1
        elif full_added < n_full and is_valid_smi(r["elem_reac_equ"]) and is_valid_smi(r["rxn_prod_equ"]):
            reac = r["elem_reac_equ"].strip()
            prod = r["rxn_prod_equ"].strip()
            if len(reac) <= 220 and len(prod) <= 220:
                out.append({
                    "source": "FlowER_full",
                    "lineNo": int(r["rxn_idx"]),
                    "rxnSmiles": f"{reac}>>{prod}",
                })
                full_added += 1
        if min_added >= n_min and full_added >= n_full:
            break
    return out


def sample_orderly(orderly_zip: Path, rng: random.Random, n_each: int) -> list[dict]:
    out: list[dict] = []
    if not orderly_zip.exists():
        return out
    targets = [
        ("ORDerly_AZ_ELN", "ORDerly-main/orderly/data/test_data/extracted_ord_test_data_dont_trust_labelling/extracted_ords/750_astrazeneca_eln_dataset.parquet"),
        ("ORDerly_USPTO1976", "ORDerly-main/orderly/data/test_data/extracted_ord_test_data_dont_trust_labelling/extracted_ords/uspto-grants-1976_01.parquet"),
    ]
    with zipfile.ZipFile(orderly_zip) as zf:
        for label, inner_name in targets:
            if inner_name not in zf.namelist():
                continue
            tbl = pq.read_table(io.BytesIO(zf.read(inner_name)))
            cols = tbl.column_names
            r_cols = sorted([c for c in cols if c.startswith("reactant_")])
            a_cols = sorted([c for c in cols if c.startswith("agent_")])
            p_cols = sorted([c for c in cols if c.startswith("product_")])
            rows = tbl.to_pylist()
            idxs = list(range(len(rows)))
            rng.shuffle(idxs)
            added = 0
            for i in idxs:
                r = rows[i]
                reacs = [r[c].strip() for c in r_cols if is_valid_smi(r.get(c))]
                agents = [r[c].strip() for c in a_cols if is_valid_smi(r.get(c))]
                prods = [r[c].strip() for c in p_cols if is_valid_smi(r.get(c))]
                if not reacs or not prods:
                    continue
                if len(reacs) + len(agents) > 8:
                    agents = agents[: max(0, 8 - len(reacs))]
                rxn = f"{'.'.join(reacs)}>{'.'.join(agents)}>{'.'.join(prods)}"
                if len(rxn) > 360:
                    continue
                out.append({
                    "source": label,
                    "lineNo": i + 1,
                    "rxnSmiles": rxn,
                })
                added += 1
                if added >= n_each:
                    break
    return out


def sample_uspto_csv(uspto_dir: Path, rng: random.Random, per_file: int) -> list[dict]:
    import re
    pat = re.compile(r"([A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]*>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+)")
    out: list[dict] = []
    for fname in ["USPTO_50K.csv", "USPTO_MIT.csv", "USPTO_STEREO.csv", "USPTO_FULL.csv"]:
        fpath = uspto_dir / fname
        if not fpath.exists():
            continue
        max_scan = 80000 if "FULL" in fname else 60000 if "STEREO" in fname else 100000
        res: list[dict] = []
        seen = 0
        with fpath.open("r", encoding="utf-8", errors="ignore") as f:
            for ln, line in enumerate(f, 1):
                if ln > max_scan:
                    break
                if ln == 1 and ">" not in line:
                    continue
                m = pat.search(line)
                if not m:
                    continue
                rxn = m.group(1)
                if len(rxn) > 360:
                    continue
                seen += 1
                item = {"source": fname, "lineNo": ln, "rxnSmiles": rxn}
                if len(res) < per_file:
                    res.append(item)
                else:
                    j = rng.randrange(seen)
                    if j < per_file:
                        res[j] = item
        out.extend(res)
    return out


def sample_rxn_insight(path: Path, rng: random.Random, n_samples: int) -> list[dict]:
    if not path.exists() or n_samples <= 0:
        return []
    pf = pq.ParquetFile(path)
    cols = ["REACTION", "CLASS", "NAME", "SOLVENT", "REAGENT", "CATALYST"]
    by_class: dict[str, list[dict]] = {}
    seen = 0
    for batch in pf.iter_batches(batch_size=1024, columns=cols):
        rows = batch.to_pylist()
        for r in rows:
            rxn = r.get("REACTION")
            if not is_valid_smi(rxn) or len(rxn) > 360:
                continue
            rxn_s = rxn.strip()
            parts = rxn_s.split(">")
            if len(parts) == 3:
                extras: list[str] = []
                for col in ("REAGENT", "CATALYST"):
                    val = r.get(col)
                    if is_valid_smi(val):
                        for tok in str(val).strip().split("."):
                            t = tok.strip()
                            if t and t not in extras and t not in parts[0].split("."):
                                extras.append(t)
                mid_existing = [x.strip() for x in parts[1].split(".") if x.strip()]
                merged_mid = list(dict.fromkeys(mid_existing + extras))[:5]
                rxn_s = f"{parts[0]}>{'.'.join(merged_mid)}>{parts[2]}"
            if len(rxn_s) > 420:
                continue
            seen += 1
            cls = str(r.get("CLASS") or "unknown").strip()
            bucket = by_class.setdefault(cls, [])
            if len(bucket) < 80:
                bucket.append({
                    "source": "RxnINSIGHT",
                    "lineNo": seen,
                    "rxnSmiles": rxn_s,
                    "rxnClass": cls,
                    "rxnName": str(r.get("NAME") or "").strip(),
                    "refSolvent": str(r.get("SOLVENT") or "").strip(),
                })
        if seen >= 60000:
            break
    out: list[dict] = []
    cls_keys = sorted(by_class.keys())
    for c in cls_keys:
        rng.shuffle(by_class[c])
    while len(out) < n_samples:
        added = 0
        for c in cls_keys:
            if by_class[c] and len(out) < n_samples:
                out.append(by_class[c].pop())
                added += 1
        if added == 0:
            break
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=20270101)
    ap.add_argument("--wave2", action="store_true", help="Extract stratified 1,000-rxn Wave-2 suite across all 5 datasets")
    ap.add_argument("--wave3", action="store_true", help="Extract stratified 1,000-rxn Wave-3 suite across all 5 datasets (with RxnINSIGHT reagents/catalysts)")
    ap.add_argument("--flower-min", type=int, default=80)
    ap.add_argument("--flower-full", type=int, default=40)
    ap.add_argument("--orderly-each", type=int, default=40)
    ap.add_argument("--rxn-insight", type=int, default=0)
    ap.add_argument("--uspto-each", type=int, default=0)
    ap.add_argument("--out", default=".tmp-extra-datasets.jsonl")
    args = ap.parse_args()

    rng = random.Random(args.seed)
    if args.wave2 or args.wave3:
        args.uspto_each = 100
        args.rxn_insight = 300
        args.flower_min = 120
        args.flower_full = 80
        args.orderly_each = 50
    items = []
    if args.uspto_each > 0:
        items.extend(sample_uspto_csv(Path(r"D:\Carbene\datasets\uspto"), rng, args.uspto_each))
    if args.flower_min > 0 or args.flower_full > 0:
        items.extend(sample_flower(Path(r"D:\Carbene\datasets\flower"), rng, args.flower_min, args.flower_full))
    if args.orderly_each > 0:
        items.extend(sample_orderly(Path(r"D:\Carbene\datasets\orderly\ORDerly-main.zip"), rng, args.orderly_each))
    if args.rxn_insight > 0:
        items.extend(sample_rxn_insight(Path(r"D:\Carbene\datasets\rxn_insight_zenodo\uspto_rxn_insight.gzip"), rng, args.rxn_insight))

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps(it, ensure_ascii=False) + "\n")

    counts = {}
    for it in items:
        counts[it["source"]] = counts.get(it["source"], 0) + 1
    print(f"Extracted {len(items)} reactions -> {out_path} ({counts})")


if __name__ == "__main__":
    main()
