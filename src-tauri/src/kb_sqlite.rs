//! 离线大规模化学物质 SQLite + FTS5 全文检索引擎（`<data_dir>/kb/substances.sqlite`）
//!
//! 设计目标：
//! - 支撑数万至十万级开源化学物质（Wikidata / PubChemLite / ChEMBL 等）离线毫秒级检索；
//! - 保持绿色软件设计：数据包存放在程序同级 `data/kb/substances.sqlite`，不膨胀主程序体积；
//! - 支持精准 CAS / 精确中英文名优先排序 + FTS5 全文检索 + 中文子串匹配。

use std::path::{Path, PathBuf};
use rusqlite::{params, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::storage::resolve_data_root;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SqliteSubstanceRow {
    pub id: String,
    pub name_zh: String,
    pub name_en: String,
    pub aliases: Vec<String>,
    pub cas: String,
    pub category: String,
    pub formula: String,
    pub mw: f64,
    pub smiles: String,
    pub mp_c: String,
    pub bp_c: String,
    pub density: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pka: Option<String>,
    pub solubility: String,
    pub ghs_hazards: Vec<String>,
    pub safety_tips: String,
    pub typical_uses: String,
    #[serde(default = "default_source")]
    pub data_source: String,
}

fn default_source() -> String {
    "sqlite-kb".to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KbSqliteStats {
    pub exists: bool,
    pub path: String,
    pub total_count: i64,
    pub size_bytes: u64,
    pub sources: Vec<String>,
}

pub fn resolve_substances_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let (root, _) = resolve_data_root(app)?;
    Ok(root.join("kb").join("substances.sqlite"))
}

pub fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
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
        ",
    )
    .map_err(|e| format!("初始化 SQLite 化学物质库表结构失败: {e}"))?;
    Ok(())
}

fn map_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SqliteSubstanceRow> {
    let aliases_json: String = row.get(3)?;
    let ghs_json: String = row.get(14)?;
    let pka_raw: String = row.get(12)?;
    Ok(SqliteSubstanceRow {
        id: row.get(0)?,
        name_zh: row.get(1)?,
        name_en: row.get(2)?,
        aliases: serde_json::from_str(&aliases_json).unwrap_or_default(),
        cas: row.get(4)?,
        category: row.get(5)?,
        formula: row.get(6)?,
        mw: row.get(7)?,
        smiles: row.get(8)?,
        mp_c: row.get(9)?,
        bp_c: row.get(10)?,
        density: row.get(11)?,
        pka: if pka_raw.trim().is_empty() { None } else { Some(pka_raw) },
        solubility: row.get(13)?,
        ghs_hazards: serde_json::from_str(&ghs_json).unwrap_or_default(),
        safety_tips: row.get(15)?,
        typical_uses: row.get(16)?,
        data_source: row.get(17)?,
    })
}

const SELECT_COLS: &str = "
    s.id, s.name_zh, s.name_en, s.aliases_json, s.cas, s.category, s.formula, s.mw,
    s.smiles, s.mp_c, s.bp_c, s.density, s.pka, s.solubility, s.ghs_json,
    s.safety_tips, s.typical_uses, s.data_source
";

pub fn stats_at_path(db_path: &Path) -> Result<KbSqliteStats, String> {
    let path_str = db_path.to_string_lossy().to_string();
    if !db_path.exists() {
        return Ok(KbSqliteStats {
            exists: false,
            path: path_str,
            total_count: 0,
            size_bytes: 0,
            sources: Vec::new(),
        });
    }
    let size_bytes = std::fs::metadata(db_path).map(|m| m.len()).unwrap_or(0);
    let conn = Connection::open_with_flags(db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| format!("打开离线物质库失败: {e}"))?;
    let total_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM substances", [], |r| r.get(0))
        .unwrap_or(0);
    let mut sources = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT DISTINCT data_source FROM substances LIMIT 10") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for s in rows.flatten() {
                if !s.trim().is_empty() {
                    sources.push(s);
                }
            }
        }
    }
    Ok(KbSqliteStats {
        exists: true,
        path: path_str,
        total_count,
        size_bytes,
        sources,
    })
}

fn sanitize_fts_query(q: &str) -> Option<String> {
    let tokens: Vec<String> = q
        .split(|c: char| !c.is_alphanumeric() && c != '-')
        .map(|s| s.trim())
        .filter(|s| s.len() >= 2 && s.is_ascii())
        .map(|s| format!("\"{}\"*", s.replace('"', "")))
        .collect();
    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" AND "))
    }
}

pub fn search_at_path(
    db_path: &Path,
    query: &str,
    category: Option<&str>,
    limit: u32,
) -> Result<Vec<SqliteSubstanceRow>, String> {
    if !db_path.exists() {
        return Ok(Vec::new());
    }
    let conn = Connection::open_with_flags(db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| format!("打开离线物质库失败: {e}"))?;

    let q = query.trim();
    let lim = limit.clamp(1, 200) as i64;
    let cat_filter = category
        .map(|c| c.trim())
        .filter(|c| !c.is_empty() && *c != "all");

    let mut out: Vec<SqliteSubstanceRow> = Vec::new();
    let mut seen_ids = std::collections::HashSet::<String>::new();

    if q.is_empty() {
        let sql = if cat_filter.is_some() {
            format!("SELECT {SELECT_COLS} FROM substances s WHERE s.category = ?1 LIMIT ?2")
        } else {
            format!("SELECT {SELECT_COLS} FROM substances s LIMIT ?1")
        };
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let rows = if let Some(cat) = cat_filter {
            stmt.query_map(params![cat, lim], map_row)
        } else {
            stmt.query_map(params![lim], map_row)
        }
        .map_err(|e| e.to_string())?;
        for r in rows.flatten() {
            out.push(r);
        }
        return Ok(out);
    }

    // 1. 精确命中（CAS / 中英文全名）优先置顶
    {
        let sql = if cat_filter.is_some() {
            format!(
                "SELECT {SELECT_COLS} FROM substances s
                 WHERE s.category = ?2 AND (s.cas = ?1 OR s.name_zh = ?1 OR lower(s.name_en) = lower(?1))
                 LIMIT ?3"
            )
        } else {
            format!(
                "SELECT {SELECT_COLS} FROM substances s
                 WHERE s.cas = ?1 OR s.name_zh = ?1 OR lower(s.name_en) = lower(?1)
                 LIMIT ?2"
            )
        };
        if let Ok(mut stmt) = conn.prepare(&sql) {
            let iter = if let Some(cat) = cat_filter {
                stmt.query_map(params![q, cat, lim], map_row)
            } else {
                stmt.query_map(params![q, lim], map_row)
            };
            if let Ok(rows) = iter {
                for r in rows.flatten() {
                    if seen_ids.insert(r.id.clone()) {
                        out.push(r);
                    }
                }
            }
        }
    }

    // 2. 英文/ASCII 词条优先走 FTS5 倒排索引（十万级 < 2 ms）
    if (out.len() as i64) < lim {
        if let Some(fts_q) = sanitize_fts_query(q) {
            let remain = lim - (out.len() as i64);
            let sql = if cat_filter.is_some() {
                format!(
                    "SELECT {SELECT_COLS} FROM substances_fts f
                     JOIN substances s ON s.rowid = f.rowid
                     WHERE substances_fts MATCH ?1 AND s.category = ?2
                     ORDER BY bm25(substances_fts)
                     LIMIT ?3"
                )
            } else {
                format!(
                    "SELECT {SELECT_COLS} FROM substances_fts f
                     JOIN substances s ON s.rowid = f.rowid
                     WHERE substances_fts MATCH ?1
                     ORDER BY bm25(substances_fts)
                     LIMIT ?2"
                )
            };
            if let Ok(mut stmt) = conn.prepare(&sql) {
                let iter = if let Some(cat) = cat_filter {
                    stmt.query_map(params![fts_q, cat, remain], map_row)
                } else {
                    stmt.query_map(params![fts_q, remain], map_row)
                };
                if let Ok(rows) = iter {
                    for r in rows.flatten() {
                        if seen_ids.insert(r.id.clone()) {
                            out.push(r);
                        }
                    }
                }
            }
        }
    }

    // 3. 中文子串 / 分子式 / 模糊兜底查询（解决 unicode61 不按单汉字切词的问题）
    if (out.len() as i64) < lim {
        let remain = lim - (out.len() as i64);
        let like_pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
        let sql = if cat_filter.is_some() {
            format!(
                "SELECT {SELECT_COLS} FROM substances s
                 WHERE s.category = ?2
                   AND (s.name_zh LIKE ?1 ESCAPE '\\'
                     OR s.name_en LIKE ?1 ESCAPE '\\'
                     OR s.aliases_text LIKE ?1 ESCAPE '\\'
                     OR s.cas LIKE ?1 ESCAPE '\\'
                     OR s.formula LIKE ?1 ESCAPE '\\')
                 LIMIT ?3"
            )
        } else {
            format!(
                "SELECT {SELECT_COLS} FROM substances s
                 WHERE s.name_zh LIKE ?1 ESCAPE '\\'
                    OR s.name_en LIKE ?1 ESCAPE '\\'
                    OR s.aliases_text LIKE ?1 ESCAPE '\\'
                    OR s.cas LIKE ?1 ESCAPE '\\'
                    OR s.formula LIKE ?1 ESCAPE '\\'
                 LIMIT ?2"
            )
        };
        if let Ok(mut stmt) = conn.prepare(&sql) {
            let iter = if let Some(cat) = cat_filter {
                stmt.query_map(params![like_pat, cat, remain], map_row)
            } else {
                stmt.query_map(params![like_pat, remain], map_row)
            };
            if let Ok(rows) = iter {
                for r in rows.flatten() {
                    if seen_ids.insert(r.id.clone()) {
                        out.push(r);
                    }
                }
            }
        }
    }

    Ok(out)
}

pub fn import_rows_at_path(db_path: &Path, rows: &[SqliteSubstanceRow]) -> Result<usize, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建 kb 目录失败: {e}"))?;
    }
    let mut conn = Connection::open(db_path).map_err(|e| format!("打开物质库失败: {e}"))?;
    init_schema(&conn)?;

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut count = 0usize;
    {
        let mut stmt = tx
            .prepare(
                "INSERT INTO substances (
                    id, name_zh, name_en, aliases_json, aliases_text, cas, category,
                    formula, mw, smiles, mp_c, bp_c, density, pka, solubility,
                    ghs_json, safety_tips, typical_uses, data_source
                ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)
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
                    data_source=excluded.data_source",
            )
            .map_err(|e| e.to_string())?;

        for r in rows {
            if r.id.trim().is_empty() || r.smiles.trim().is_empty() {
                continue;
            }
            let aliases_json = serde_json::to_string(&r.aliases).unwrap_or_else(|_| "[]".into());
            let aliases_text = r.aliases.join(" ");
            let ghs_json = serde_json::to_string(&r.ghs_hazards).unwrap_or_else(|_| "[]".into());
            stmt.execute(params![
                r.id,
                r.name_zh,
                r.name_en,
                aliases_json,
                aliases_text,
                r.cas,
                r.category,
                r.formula,
                r.mw,
                r.smiles,
                r.mp_c,
                r.bp_c,
                r.density,
                r.pka.as_deref().unwrap_or(""),
                r.solubility,
                ghs_json,
                r.safety_tips,
                r.typical_uses,
                r.data_source,
            ])
            .map_err(|e| format!("写入物质 {} 失败: {e}", r.id))?;
            count += 1;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(count)
}

pub fn kb_sqlite_stats(app: &AppHandle) -> Result<KbSqliteStats, String> {
    let path = resolve_substances_db_path(app)?;
    stats_at_path(&path)
}

pub fn kb_sqlite_search(
    app: &AppHandle,
    query: &str,
    category: Option<String>,
    limit: Option<u32>,
) -> Result<Vec<SqliteSubstanceRow>, String> {
    let path = resolve_substances_db_path(app)?;
    search_at_path(&path, query, category.as_deref(), limit.unwrap_or(50))
}

pub fn kb_sqlite_import_pack(app: &AppHandle, entries_json: &str) -> Result<usize, String> {
    let path = resolve_substances_db_path(app)?;
    let rows: Vec<SqliteSubstanceRow> = if let Ok(vec) = serde_json::from_str(entries_json) {
        vec
    } else {
        #[derive(Deserialize)]
        struct Wrapper {
            entries: Vec<SqliteSubstanceRow>,
        }
        let w: Wrapper = serde_json::from_str(entries_json)
            .map_err(|e| format!("解析物质导入包 JSON 失败: {e}"))?;
        w.entries
    };
    import_rows_at_path(&path, &rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_kb_sqlite_fts5_import_and_search() {
        let tmp = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("carbene_kb_test_{}.sqlite", std::process::id()));
        let _ = std::fs::remove_file(&tmp);

        let sample = vec![
            SqliteSubstanceRow {
                id: "wd-q1".into(),
                name_zh: "氟西汀".into(),
                name_en: "Fluoxetine".into(),
                aliases: vec!["Prozac".into(), "百忧解".into()],
                cas: "54910-89-3".into(),
                category: "药物与天然产物".into(),
                formula: "C17H18F3NO".into(),
                mw: 309.33,
                smiles: "CNCCC(Oc1ccc(C(F)(F)F)cc1)c2ccccc2".into(),
                mp_c: "158 °C".into(),
                bp_c: "—".into(),
                density: "—".into(),
                pka: Some("9.8".into()),
                solubility: "微溶于水".into(),
                ghs_hazards: vec!["急性毒性".into()],
                safety_tips: "SSRI 处方药".into(),
                typical_uses: "选择性 5-羟色胺再摄取抑制剂".into(),
                data_source: "Wikidata-CC0".into(),
            },
            SqliteSubstanceRow {
                id: "wd-q2".into(),
                name_zh: "顺铂".into(),
                name_en: "Cisplatin".into(),
                aliases: vec!["DDP".into()],
                cas: "15663-27-1".into(),
                category: "药物与天然产物".into(),
                formula: "Cl2H6N2Pt".into(),
                mw: 300.05,
                smiles: "N.N.Cl[Pt]Cl".into(),
                mp_c: "270 °C".into(),
                bp_c: "—".into(),
                density: "3.7 g/cm³".into(),
                pka: None,
                solubility: "微溶于水".into(),
                ghs_hazards: vec!["剧毒".into(), "致癌物".into()],
                safety_tips: "细胞毒化疗药，严格防护".into(),
                typical_uses: "平面四方铂配合物抗癌药".into(),
                data_source: "Wikidata-CC0".into(),
            },
        ];

        let inserted = import_rows_at_path(&tmp, &sample).expect("import failed");
        assert_eq!(inserted, 2);

        let st = stats_at_path(&tmp).expect("stats failed");
        assert!(st.exists);
        assert_eq!(st.total_count, 2);

        // 1. Exact CAS
        let by_cas = search_at_path(&tmp, "54910-89-3", None, 10).unwrap();
        assert_eq!(by_cas.len(), 1);
        assert_eq!(by_cas[0].name_zh, "氟西汀");

        // 2. English FTS5 prefix
        let by_en = search_at_path(&tmp, "fluox", None, 10).unwrap();
        assert_eq!(by_en.len(), 1);
        assert_eq!(by_en[0].id, "wd-q1");

        // 3. Chinese substring
        let by_zh = search_at_path(&tmp, "顺铂", None, 10).unwrap();
        assert_eq!(by_zh.len(), 1);
        assert_eq!(by_zh[0].cas, "15663-27-1");

        let _ = std::fs::remove_file(&tmp);
    }
}
