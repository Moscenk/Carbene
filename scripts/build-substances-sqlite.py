#!/usr/bin/env python3
"""
Build Carbene's portable offline SQLite + FTS5 chemical substance database:
  <output_path> (default: D:\\Carbene\\data\\kb\\substances.sqlite)

Data sources (100% open-licensed):
  1. Carbene Curated KB (src/kernel/substanceEncyclopedia.ts + public/data/kb/substances_extended.json)
  2. Wikidata CC0 Public Domain chemical compounds with CAS (P231) + Canonical SMILES (P233)
     + Chinese label (zh / zh-hans / zh-cn) + English label (en) + Formula (P274) + MW (P2067)
     + optional Melting Point (P2101) / Boiling Point (P2102) / Description.

Usage:
  python scripts/build-substances-sqlite.py --output D:\\Carbene\\data\\kb\\substances.sqlite
"""

import argparse
import json
import os
import re
import sqlite3
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

SUBSCRIPT_MAP = str.maketrans("₀₁₂₃₄₅₆₇₈₉", "0123456789")

SPARQL_ENDPOINT = "https://query.wikidata.org/sparql"
USER_AGENT = "CarbeneChemKB/0.4 (https://github.com/Moscenk/Carbene)"

SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS substances (
    id TEXT PRIMARY KEY,
    name_zh TEXT NOT NULL,
    name_en TEXT NOT NULL,
    aliases_json TEXT NOT NULL DEFAULT '[]',
    aliases_text TEXT NOT NULL DEFAULT '',
    cas TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '有机基础原料与中间体',
    formula TEXT NOT NULL DEFAULT '',
    mw REAL NOT NULL DEFAULT 0,
    smiles TEXT NOT NULL DEFAULT '',
    mp_c TEXT NOT NULL DEFAULT '—',
    bp_c TEXT NOT NULL DEFAULT '—',
    density TEXT NOT NULL DEFAULT '—',
    pka TEXT NOT NULL DEFAULT '',
    solubility TEXT NOT NULL DEFAULT '—',
    ghs_json TEXT NOT NULL DEFAULT '[]',
    safety_tips TEXT NOT NULL DEFAULT '',
    typical_uses TEXT NOT NULL DEFAULT '',
    data_source TEXT NOT NULL DEFAULT 'open-kb'
);
CREATE INDEX IF NOT EXISTS idx_sub_cas ON substances(cas);
CREATE INDEX IF NOT EXISTS idx_sub_name_en ON substances(name_en COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_sub_name_zh ON substances(name_zh);
CREATE INDEX IF NOT EXISTS idx_sub_cat ON substances(category);
CREATE VIRTUAL TABLE IF NOT EXISTS substances_fts USING fts5(
    name_zh,
    name_en,
    aliases_text,
    cas,
    formula,
    typical_uses,
    content='substances',
    content_rowid='rowid',
    tokenize='unicode61'
);
CREATE TRIGGER IF NOT EXISTS substances_ai AFTER INSERT ON substances BEGIN
    INSERT INTO substances_fts(rowid, name_zh, name_en, aliases_text, cas, formula, typical_uses)
    VALUES (new.rowid, new.name_zh, new.name_en, new.aliases_text, new.cas, new.formula, new.typical_uses);
END;
CREATE TRIGGER IF NOT EXISTS substances_ad AFTER DELETE ON substances BEGIN
    INSERT INTO substances_fts(substances_fts, rowid, name_zh, name_en, aliases_text, cas, formula, typical_uses)
    VALUES ('delete', old.rowid, old.name_zh, old.name_en, old.aliases_text, old.cas, old.formula, old.typical_uses);
END;
CREATE TRIGGER IF NOT EXISTS substances_au AFTER UPDATE ON substances BEGIN
    INSERT INTO substances_fts(substances_fts, rowid, name_zh, name_en, aliases_text, cas, formula, typical_uses)
    VALUES ('delete', old.rowid, old.name_zh, old.name_en, old.aliases_text, old.cas, old.formula, old.typical_uses);
    INSERT INTO substances_fts(rowid, name_zh, name_en, aliases_text, cas, formula, typical_uses)
    VALUES (new.rowid, new.name_zh, new.name_en, new.aliases_text, new.cas, new.formula, new.typical_uses);
END;
"""


def norm_formula(raw: str) -> str:
    if not raw:
        return ""
    return raw.translate(SUBSCRIPT_MAP).replace(" ", "").strip()


def classify_category(name_zh: str, name_en: str, formula: str, desc: str) -> str:
    text = f"{name_zh} {name_en} {desc}".lower()
    if any(k in text for k in [
        "drug", "medication", "pharmaceutical", "antibiotic", "alkaloid",
        "vitamin", "hormone", "steroid", "analgesic", "antidepressant",
        "antiviral", "anticancer", "herbicide", "insecticide", "pesticide",
        "毒素", "药物", "抗菌", "抗病毒", "抗癌", "抗生素", "生物碱", "维生素",
        "激素", "甾", "霉素", "西汀", "沙坦", "普利", "洛尔", "他汀", "唑仑",
        "金刚烷胺", "布洛芬", "阿司匹林", "青蒿素", "紫杉醇", "顺铂"
    ]):
        return "药物与天然产物"
    if any(k in text for k in [
        "catalyst", "ligand", "phosphine", "palladium", "platinum", "rhodium",
        "ruthenium", "iridium", "organolithium", "grignard", "催化", "配体", "膦",
        "锂试剂", "格氏"
    ]):
        return "催化与金属试剂"
    if any(k in text for k in ["solvent", "溶剂"]):
        return "常用溶剂"
    if any(k in text for k in [
        "peroxide", "permanganate", "dichromate", "borohydride", "hydride",
        "oxidiz", "reduc", "过氧", "高锰酸", "重铬酸", "硼氢化", "氢化铝", "氧化剂", "还原剂"
    ]):
        return "氧化与还原剂"
    if formula and not re.search(r"C(?![a-z])", formula):
        if any(k in text for k in ["acid", "hydroxide", "ammonia", "硫酸", "盐酸", "硝酸", "磷酸", "氢氟酸", "氢溴酸", "氢氧化", "氨水", "碱"]):
            return "无机酸碱"
        return "无机盐与氧化物"
    if any(k in text for k in ["inorganic", "无机", "氢氧化物", "硫酸", "盐酸", "硝酸"]):
        if any(k in text for k in ["acid", "hydroxide", "ammonia", "硫酸", "盐酸", "硝酸", "氢氧化", "氨水"]):
            return "无机酸碱"
        return "无机盐与氧化物"
    return "有机原料与试剂"


def sparql_query(query: str, retries: int = 3) -> list[dict]:
    url = f"{SPARQL_ENDPOINT}?format=json&query={urllib.parse.quote(query)}"
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": USER_AGENT,
                    "Accept": "application/sparql-results+json",
                },
            )
            with urllib.request.urlopen(req, timeout=55) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return data["results"]["bindings"]
        except Exception as exc:
            if attempt == retries:
                raise
            wait = attempt * 3
            print(f"  [retry {attempt}/{retries}] SPARQL error: {exc}; sleeping {wait}s...", flush=True)
            time.sleep(wait)
    return []


def fetch_wikidata_zh_compounds() -> dict[str, dict]:
    """
    Partition Wikidata CC0 compounds with CAS (P231) + SMILES (P233) + Chinese label
    by CAS first digit (1..9) so each SPARQL call finishes cleanly in ~2-6 seconds.
    """
    records: dict[str, dict] = {}
    # Partition digits: '1' has the most CAS numbers (100-.. to 1999999-..), split 10..19
    prefixes = [
        "10", "11", "12", "13", "14", "15", "16", "17", "18", "19",
        "2", "3", "4", "5", "6", "7", "8", "9",
    ]
    for pfx in prefixes:
        t0 = time.time()
        q = f"""
        SELECT ?item ?cas ?smiles ?formula ?mw ?zhLabel ?enLabel ?zhDesc ?enDesc WHERE {{
          ?item wdt:P231 ?cas ;
                wdt:P233 ?smiles ;
                rdfs:label ?zhLabel .
          FILTER(STRSTARTS(?cas, "{pfx}"))
          FILTER(LANG(?zhLabel) = "zh")
          OPTIONAL {{ ?item rdfs:label ?enLabel . FILTER(LANG(?enLabel) = "en") }}
          OPTIONAL {{ ?item wdt:P274 ?formula . }}
          OPTIONAL {{ ?item wdt:P2067 ?mw . }}
          OPTIONAL {{ ?item schema:description ?zhDesc . FILTER(LANG(?zhDesc) = "zh") }}
          OPTIONAL {{ ?item schema:description ?enDesc . FILTER(LANG(?enDesc) = "en") }}
        }}
        """
        rows = sparql_query(q)
        added = 0
        for b in rows:
            qid = b["item"]["value"].rsplit("/", 1)[-1]
            cas = b["cas"]["value"].strip()
            smiles = b["smiles"]["value"].strip()
            zh = b["zhLabel"]["value"].strip()
            if not smiles or not zh:
                continue
            en = b.get("enLabel", {}).get("value", "").strip() or zh
            formula = norm_formula(b.get("formula", {}).get("value", ""))
            mw_raw = b.get("mw", {}).get("value", "")
            try:
                mw = round(float(mw_raw), 2)
            except Exception:
                mw = 0.0
            zh_desc = b.get("zhDesc", {}).get("value", "").strip()
            en_desc = b.get("enDesc", {}).get("value", "").strip()
            desc = zh_desc or en_desc

            rec_id = f"wd-{qid.lower()}"
            prev = records.get(rec_id)
            if prev is None:
                added += 1
                records[rec_id] = {
                    "id": rec_id,
                    "nameZh": zh,
                    "nameEn": en,
                    "aliases": [qid] + ([en] if en != zh else []),
                    "cas": cas,
                    "category": classify_category(zh, en, formula, desc),
                    "formula": formula,
                    "mw": mw,
                    "smiles": smiles,
                    "mpC": "—",
                    "bpC": "—",
                    "density": "—",
                    "pka": "",
                    "solubility": "—",
                    "ghsHazards": [],
                    "safetyTips": "Wikidata CC0 开源化学库离线词条（操作前请核对官方化学品 SDS）。",
                    "typicalUses": desc if desc else f"Wikidata CC0 收录化学物质（{qid}）。",
                    "dataSource": "Wikidata-CC0",
                }
            else:
                if not prev["formula"] and formula:
                    prev["formula"] = formula
                if prev["mw"] == 0 and mw > 0:
                    prev["mw"] = mw
                if len(prev["typicalUses"]) < len(desc):
                    prev["typicalUses"] = desc
        print(
            f"  CAS prefix '{pfx}': {len(rows):5d} bindings -> +{added:4d} unique (total {len(records):5d}) in {time.time() - t0:.1f}s",
            flush=True,
        )
        time.sleep(0.35)
    return records


def load_curated_entries(repo_root: Path) -> list[dict]:
    out: list[dict] = []
    ext_path = repo_root / "public" / "data" / "kb" / "substances_extended.json"
    if ext_path.exists():
        data = json.loads(ext_path.read_text(encoding="utf-8"))
        entries = data["entries"] if isinstance(data, dict) else data
        for item in entries:
            item = dict(item)
            item["dataSource"] = "Carbene-Curated"
            out.append(item)
    return out


def insert_entries(conn: sqlite3.Connection, entries: list[dict]) -> int:
    sql = """
    INSERT INTO substances (
        id, name_zh, name_en, aliases_json, aliases_text, cas, category,
        formula, mw, smiles, mp_c, bp_c, density, pka, solubility,
        ghs_json, safety_tips, typical_uses, data_source
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET
        name_zh=excluded.name_zh,
        name_en=excluded.name_en,
        aliases_json=excluded.aliases_json,
        aliases_text=excluded.aliases_text,
        cas=excluded.cas,
        category=excluded.category,
        formula=excluded.formula,
        mw=excluded.mw,
        smiles=excluded.smiles,
        mp_c=excluded.mp_c,
        bp_c=excluded.bp_c,
        density=excluded.density,
        pka=excluded.pka,
        solubility=excluded.solubility,
        ghs_json=excluded.ghs_json,
        safety_tips=excluded.safety_tips,
        typical_uses=excluded.typical_uses,
        data_source=excluded.data_source
    """
    cur = conn.cursor()
    count = 0
    for r in entries:
        rid = str(r.get("id", "")).strip()
        smiles = str(r.get("smiles", "")).strip()
        if not rid or not smiles:
            continue
        aliases = r.get("aliases") or []
        if not isinstance(aliases, list):
            aliases = []
        ghs = r.get("ghsHazards") or []
        if not isinstance(ghs, list):
            ghs = []
        cur.execute(
            sql,
            (
                rid,
                str(r.get("nameZh") or r.get("nameEn") or rid),
                str(r.get("nameEn") or r.get("nameZh") or rid),
                json.dumps(aliases, ensure_ascii=False),
                " ".join(str(a) for a in aliases),
                str(r.get("cas") or ""),
                str(r.get("category") or "有机基础原料与中间体"),
                str(r.get("formula") or ""),
                float(r.get("mw") or 0),
                smiles,
                str(r.get("mpC") or "—"),
                str(r.get("bpC") or "—"),
                str(r.get("density") or "—"),
                str(r.get("pka") or ""),
                str(r.get("solubility") or "—"),
                json.dumps(ghs, ensure_ascii=False),
                str(r.get("safetyTips") or ""),
                str(r.get("typicalUses") or ""),
                str(r.get("dataSource") or "open-kb"),
            ),
        )
        count += 1
    conn.commit()
    return count


def run_benchmarks(conn: sqlite3.Connection) -> None:
    print("\n=== Benchmark Queries ===", flush=True)
    tests = [
        ("Exact CAS (amantadine)", "SELECT name_zh, name_en, cas, formula, smiles FROM substances WHERE cas = ?", ("768-94-5",)),
        ("Chinese substring (金刚烷胺)", "SELECT name_zh, name_en, cas, formula, smiles FROM substances WHERE name_zh LIKE ? LIMIT 5", ("%金刚烷胺%",)),
        ("Chinese substring (立方烷)", "SELECT name_zh, name_en, cas, formula, smiles FROM substances WHERE name_zh LIKE ? LIMIT 5", ("%立方烷%",)),
        ("Chinese substring (青蒿素)", "SELECT name_zh, name_en, cas, formula, smiles FROM substances WHERE name_zh LIKE ? LIMIT 5", ("%青蒿素%",)),
        ("English FTS5 (paclitaxel)", "SELECT s.name_zh, s.name_en, s.cas, s.formula, s.smiles FROM substances_fts f JOIN substances s ON s.rowid=f.rowid WHERE substances_fts MATCH ? LIMIT 5", ('"paclitaxel"*',)),
        ("English FTS5 (fluoxetine)", "SELECT s.name_zh, s.name_en, s.cas, s.formula, s.smiles FROM substances_fts f JOIN substances s ON s.rowid=f.rowid WHERE substances_fts MATCH ? LIMIT 5", ('"fluoxetine"*',)),
    ]
    for label, sql, params in tests:
        t0 = time.perf_counter()
        rows = conn.execute(sql, params).fetchall()
        ms = (time.perf_counter() - t0) * 1000
        preview = rows[0] if rows else "NO HIT"
        print(f"  [{ms:5.2f} ms] {label}: {len(rows)} hit(s) -> {preview}", flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Build Carbene SQLite FTS5 offline chemical substance DB")
    parser.add_argument(
        "--output",
        default=r"D:\Carbene\data\kb\substances.sqlite",
        help="Target SQLite path",
    )
    parser.add_argument(
        "--skip-wikidata",
        action="store_true",
        help="Only seed curated Carbene entries (offline mode)",
    )
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    tmp_path = out_path.with_suffix(".sqlite.building")
    if tmp_path.exists():
        tmp_path.unlink()

    conn = sqlite3.connect(str(tmp_path))
    conn.executescript(SCHEMA_SQL)

    curated = load_curated_entries(repo_root)
    curated_cas = {str(x.get("cas", "")).strip().lower() for x in curated if x.get("cas")}
    print(f"Loaded {len(curated)} Carbene curated entries.", flush=True)

    wd_list: list[dict] = []
    if not args.skip_wikidata:
        print("Downloading Wikidata CC0 Chinese-named chemical compounds (CAS + SMILES)...", flush=True)
        wd_map = fetch_wikidata_zh_compounds()
        # Deduplicate against curated CAS so curated safety/pKa/GHS entries stay authoritative
        seen_cas = set(curated_cas)
        for rec in wd_map.values():
            cas_key = rec["cas"].strip().lower()
            if cas_key and cas_key in seen_cas:
                continue
            if cas_key:
                seen_cas.add(cas_key)
            wd_list.append(rec)
        print(f"Prepared {len(wd_list)} deduplicated Wikidata CC0 compounds.", flush=True)

    n1 = insert_entries(conn, curated)
    n2 = insert_entries(conn, wd_list)

    # Optimize FTS5 & compact DB
    conn.execute("INSERT INTO substances_fts(substances_fts) VALUES('optimize')")
    conn.execute("ANALYZE")
    conn.commit()
    conn.isolation_level = None
    conn.execute("PRAGMA journal_mode = DELETE")
    conn.execute("VACUUM")
    total = conn.execute("SELECT COUNT(*) FROM substances").fetchone()[0]
    run_benchmarks(conn)
    conn.close()

    if out_path.exists():
        out_path.unlink()
    tmp_path.replace(out_path)
    size_mb = out_path.stat().st_size / (1024 * 1024)
    print(
        f"\nSUCCESS: Wrote {total} substances (curated={n1}, wikidata={n2}) to {out_path} ({size_mb:.2f} MB)",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
