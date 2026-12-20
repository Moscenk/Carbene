import os
import sqlite3
import subprocess
import sys
import time

SRC_DB = os.environ.get("CARBENE_KB_SQLITE", "./carbene_core.sqlite")
OUT_DIR = os.environ.get("CARBENE_D1_CHUNKS_DIR", "./tmp_d1_chunks")
WRANGLER = os.environ.get("WRANGLER_BIN", "wrangler")
CF_DIR = os.environ.get("CARBENE_CF_DIR", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CHUNK_ROWS = 20000
ROWS_PER_INSERT = 15


def sql_str(val) -> str:
    if val is None:
        return "''"
    s = str(val)
    return "'" + s.replace("'", "''") + "'"


def sql_opt_real(val) -> str:
    if val is None:
        return "NULL"
    try:
        return str(float(val))
    except Exception:
        return "NULL"


def clean_dash(val) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    return "" if s in ("—", "-", "N/A") else s


def export_chunks():
    os.makedirs(OUT_DIR, exist_ok=True)
    con = sqlite3.connect(SRC_DB)
    cur = con.cursor()
    cur.execute(
        """
        SELECT id, name_zh, name_en, aliases_json, cas, category, formula, mw, smiles,
               mp_c, bp_c, density, pka, solubility, ghs_json, ghs_codes_json, xlogp,
               safety_tips, typical_uses, data_source, tier
        FROM substances
        ORDER BY tier ASC, rowid ASC
        """
    )

    chunk_idx = 0
    total_exported = 0
    while True:
        rows = cur.fetchmany(CHUNK_ROWS)
        if not rows:
            break
        chunk_idx += 1
        out_path = os.path.join(OUT_DIR, f"chunk_{chunk_idx:03d}.sql")
        if os.path.exists(out_path) and os.path.getsize(out_path) > 1024:
            total_exported += len(rows)
            continue
        with open(out_path, "w", encoding="utf-8", newline="\n") as f:
            for start in range(0, len(rows), ROWS_PER_INSERT):
                batch = rows[start : start + ROWS_PER_INSERT]
                vals = []
                for r in batch:
                    (
                        rid, name_zh, name_en, aliases_json, cas, category, formula, mw, smiles,
                        mp_c, bp_c, density, pka, solubility, ghs_json, ghs_codes_json, xlogp,
                        safety_tips, typical_uses, data_source, tier,
                    ) = r
                    # Deduplicate name_zh when identical to name_en on Tier 1
                    nz = "" if (tier == 1 and name_zh == name_en) else (name_zh or "")
                    # Omit default data_source to save ~20 MB
                    ds = "" if (tier == 1 and (data_source or "").startswith("PubChemLite")) else (data_source or "")
                    aj = "" if aliases_json in (None, "", "[]") else aliases_json
                    gj = "" if ghs_json in (None, "", "[]") else ghs_json
                    gcj = "" if ghs_codes_json in (None, "", "[]") else ghs_codes_json
                    vals.append(
                        "("
                        + ",".join(
                            [
                                sql_str(rid),
                                sql_str(nz),
                                sql_str(name_en or ""),
                                sql_str(aj),
                                sql_str(cas or ""),
                                sql_str(category or ""),
                                sql_str(formula or ""),
                                str(float(mw or 0.0)),
                                sql_str(smiles or ""),
                                sql_str(clean_dash(mp_c)),
                                sql_str(clean_dash(bp_c)),
                                sql_str(clean_dash(density)),
                                sql_str(clean_dash(pka)),
                                sql_str(clean_dash(solubility)),
                                sql_str(gj),
                                sql_str(gcj),
                                sql_opt_real(xlogp),
                                sql_str(safety_tips or ""),
                                sql_str(typical_uses or ""),
                                sql_str(ds),
                                str(int(tier if tier is not None else 1)),
                            ]
                        )
                        + ")"
                    )
                f.write(
                    "INSERT OR IGNORE INTO substances "
                    "(id,name_zh,name_en,aliases_json,cas,category,formula,mw,smiles,"
                    "mp_c,bp_c,density,pka,solubility,ghs_json,ghs_codes_json,xlogp,"
                    "safety_tips,typical_uses,data_source,tier) VALUES\n"
                    + ",\n".join(vals)
                    + ";\n"
                )
        total_exported += len(rows)
        print(f"Exported chunk {chunk_idx:03d} ({len(rows)} rows, total {total_exported})", flush=True)
    con.close()
    print(f"Done exporting {chunk_idx} chunks ({total_exported} rows).", flush=True)
    return chunk_idx


def import_chunks(start_from: int = 1, max_chunks: int = 999):
    files = sorted(f for f in os.listdir(OUT_DIR) if f.startswith("chunk_") and f.endswith(".sql"))
    done_marker_dir = os.path.join(OUT_DIR, "done")
    os.makedirs(done_marker_dir, exist_ok=True)
    count = 0
    for fn in files:
        idx = int(fn.split("_")[1].split(".")[0])
        if idx < start_from:
            continue
        if count >= max_chunks:
            break
        marker = os.path.join(done_marker_dir, fn + ".ok")
        if os.path.exists(marker):
            print(f"[SKIP] {fn} already uploaded", flush=True)
            continue
        full = os.path.join(OUT_DIR, fn)
        t0 = time.time()
        print(f"[UPLOAD] {fn} ({os.path.getsize(full)/1024/1024:.2f} MB)...", flush=True)
        for attempt in range(1, 4):
            res = subprocess.run(
                [WRANGLER, "d1", "execute", "carbene-kb", "--remote", "--yes", f"--file={full}"],
                cwd=CF_DIR,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            if res.returncode == 0:
                with open(marker, "w", encoding="utf-8") as mf:
                    mf.write("ok\n")
                print(f"[OK] {fn} uploaded in {time.time()-t0:.1f}s", flush=True)
                count += 1
                break
            else:
                print(f"[RETRY {attempt}] {fn} failed: {res.stderr[-400:] or res.stdout[-400:]}", flush=True)
                time.sleep(3 * attempt)
        else:
            print(f"[FAIL] Giving up on {fn}", flush=True)
            sys.exit(1)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    if mode in ("export", "all"):
        export_chunks()
    if mode in ("import", "all"):
        start = int(sys.argv[2]) if len(sys.argv) > 2 else 1
        limit = int(sys.argv[3]) if len(sys.argv) > 3 else 999
        import_chunks(start, limit)
