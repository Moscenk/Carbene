//! 离线多层级化学物质与参考数据 SQLite + FTS5 检索引擎
//!
//! 查找优先级与性能设计：
//! - 支持统一核心库 v2.0.0 `<data_dir>/kb/carbene_core.sqlite`（Tier 0 精选 10,000 + Tier 1 PubChemLite 2026-05-29 557,468 = 567,468 条物质 + 12 张参考表）
//!   以及安装包内置 `resources/kb/carbene_core.sqlite`、旧版 `<data_dir>/kb/substances.sqlite`。
//! - 缓存只读连接并开启 256 MB mmap，消除 56 万行数据库反复打开开销。
//! - 所有查询路径严格 **Tier 0（1 万条）优先** 并按 `id + cas` 去重，确保 Tier 0 始终置顶且不与 Tier 1 重复。

use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, UNIX_EPOCH};

use futures_util::StreamExt;
use rusqlite::types::ValueRef;
use rusqlite::{params, params_from_iter, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::{Map as JsonMap, Number as JsonNumber, Value as JsonValue};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use crate::storage::resolve_data_root;

pub const TIER1_CORE_ASSET_NAME: &str = "carbene-tier1-core-v2.0.0.zip";
pub const TIER1_CORE_DOWNLOAD_URL: &str =
    "https://github.com/Moscenk/Carbene/releases/download/kb-tier1-core-v2.0.0/carbene-tier1-core-v2.0.0.zip";
pub const TIER1_CORE_SHA256: &str =
    "5768548cb612f60c7005f54ca9760a2ffaa08632f7f1cd877b5c8d98ba5e833f";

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
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ghs_codes: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub xlogp: Option<f64>,
    pub safety_tips: String,
    pub typical_uses: String,
    #[serde(default = "default_source")]
    pub data_source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tier: Option<i32>,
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
    pub tier0_count: i64,
    pub tier1_count: i64,
    pub size_bytes: u64,
    pub db_kind: String,
    pub sources: Vec<String>,
    pub extra_tables: Vec<String>,
}

struct SchemaFlags {
    has_tier: bool,
    has_inchikey: bool,
    has_ghs_codes: bool,
    has_xlogp: bool,
    extra_tables: Vec<String>,
}

struct CachedReadDb {
    path: PathBuf,
    file_len: u64,
    modified_secs: u64,
    conn: Connection,
    flags: SchemaFlags,
}

static KB_READ_CACHE: OnceLock<Mutex<Option<CachedReadDb>>> = OnceLock::new();

fn read_cache_mutex() -> &'static Mutex<Option<CachedReadDb>> {
    KB_READ_CACHE.get_or_init(|| Mutex::new(None))
}

fn invalidate_read_cache() {
    if let Ok(mut guard) = read_cache_mutex().lock() {
        *guard = None;
    }
}

fn file_signature(path: &Path) -> Result<(u64, u64), String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("读取数据库文件信息失败: {e}"))?;
    let modified_secs = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    Ok((meta.len(), modified_secs))
}

fn inspect_db_schema(conn: &Connection) -> SchemaFlags {
    let mut has_tier = false;
    let mut has_inchikey = false;
    let mut has_ghs_codes = false;
    let mut has_xlogp = false;

    if let Ok(mut stmt) = conn.prepare("PRAGMA table_info(substances)") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(1)) {
            for col in rows.flatten() {
                match col.as_str() {
                    "tier" => has_tier = true,
                    "inchikey" => has_inchikey = true,
                    "ghs_codes_json" => has_ghs_codes = true,
                    "xlogp" => has_xlogp = true,
                    _ => {}
                }
            }
        }
    }

    let mut extra_tables = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT name FROM sqlite_master
         WHERE type='table' AND name != 'substances'
           AND name NOT LIKE 'substances_fts%'
           AND name NOT LIKE 'sqlite_%'
         ORDER BY name",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for t in rows.flatten() {
                extra_tables.push(t);
            }
        }
    }

    SchemaFlags {
        has_tier,
        has_inchikey,
        has_ghs_codes,
        has_xlogp,
        extra_tables,
    }
}

fn with_read_db<T>(
    db_path: &Path,
    f: impl FnOnce(&CachedReadDb) -> Result<T, String>,
) -> Result<T, String> {
    let (file_len, modified_secs) = file_signature(db_path)?;
    let mut guard = read_cache_mutex()
        .lock()
        .map_err(|_| "离线数据库缓存锁异常".to_string())?;

    let needs_open = match guard.as_ref() {
        Some(cached) => {
            cached.path != db_path
                || cached.file_len != file_len
                || cached.modified_secs != modified_secs
        }
        None => true,
    };

    if needs_open {
        let conn = Connection::open_with_flags(db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("打开离线物质库失败: {e}"))?;
        let _ = conn.execute_batch(
            "PRAGMA mmap_size = 268435456;
             PRAGMA cache_size = -16384;
             PRAGMA temp_store = MEMORY;
             PRAGMA query_only = ON;",
        );
        let flags = inspect_db_schema(&conn);
        *guard = Some(CachedReadDb {
            path: db_path.to_path_buf(),
            file_len,
            modified_secs,
            conn,
            flags,
        });
    }

    let db = guard.as_ref().expect("cached read db must exist");
    f(db)
}

pub fn with_db_at_path_readonly<T>(
    db_path: &Path,
    f: impl FnOnce(&Connection) -> Result<T, String>,
) -> Result<T, String> {
    if !db_path.exists() {
        return Err(format!("离线核心数据库不存在: {}", db_path.display()));
    }
    with_read_db(db_path, |db| f(&db.conn))
}

pub fn with_core_db_readonly<T>(
    app: &AppHandle,
    f: impl FnOnce(&Connection) -> Result<T, String>,
) -> Result<T, String> {
    let path = resolve_substances_db_path(app)?;
    with_db_at_path_readonly(&path, f)
}

pub fn resolve_tier1_install_path(app: &AppHandle) -> Result<PathBuf, String> {
    let (root, _) = resolve_data_root(app)?;
    Ok(root.join("kb").join("carbene_core.sqlite"))
}

pub fn resolve_writable_substances_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let (root, _) = resolve_data_root(app)?;
    Ok(root.join("kb").join("substances.sqlite"))
}

fn resolve_substances_db_path_from(
    exe_dir: Option<&Path>,
    data_root: &Path,
    res_dir: Option<&Path>,
) -> PathBuf {
    // 1. 优先查找程序同级 <exe_dir>/data（绿色便携 / Standard / Extended 发行版零配置即用）
    if let Some(ed) = exe_dir {
        for cand in [
            ed.join("data").join("kb").join("carbene_core.sqlite"),
            ed.join("data").join("kb.sqlite"),
            ed.join("data").join("carbene_core.sqlite"),
            ed.join("data").join("kb").join("substances.sqlite"),
        ] {
            if cand.exists() {
                return cand;
            }
        }
    }

    // 2. 回退到 resolve_data_root（便携 data/ 或系统 %APPDATA%）
    let kb_dir = data_root.join("kb");
    for cand in [
        kb_dir.join("carbene_core.sqlite"),
        data_root.join("kb.sqlite"),
        data_root.join("carbene_core.sqlite"),
    ] {
        if cand.exists() {
            return cand;
        }
    }

    // 3. 检查安装包内置 resources 目录
    if let Some(rd) = res_dir {
        for cand in [
            rd.join("kb").join("carbene_core.sqlite"),
            rd.join("carbene_core.sqlite"),
            rd.join("kb.sqlite"),
        ] {
            if cand.exists() {
                return cand;
            }
        }
    }

    if let Some(ed) = exe_dir {
        for cand in [
            ed.join("resources").join("kb").join("carbene_core.sqlite"),
            ed.join("resources").join("carbene_core.sqlite"),
            ed.join("resources").join("kb.sqlite"),
        ] {
            if cand.exists() {
                return cand;
            }
        }
    }

    // 4. Lite 版无完整库时返回默认路径，由上层 !db_path.exists() 优雅降级
    kb_dir.join("substances.sqlite")
}

pub fn resolve_substances_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let (root, _) = resolve_data_root(app)?;
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let res_dir = app.path().resource_dir().ok();
    Ok(resolve_substances_db_path_from(
        exe_dir.as_deref(),
        &root,
        res_dir.as_deref(),
    ))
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
            data_source TEXT NOT NULL DEFAULT 'open-kb',
            tier INTEGER NOT NULL DEFAULT 0,
            ghs_codes_json TEXT NOT NULL DEFAULT '[]',
            xlogp REAL
        );
        ",
    )
    .map_err(|e| format!("初始化 SQLite 化学物质库表结构失败: {e}"))?;

    let flags = inspect_db_schema(conn);
    if !flags.has_tier {
        let _ = conn.execute(
            "ALTER TABLE substances ADD COLUMN tier INTEGER NOT NULL DEFAULT 0",
            [],
        );
    }
    if !flags.has_ghs_codes {
        let _ = conn.execute(
            "ALTER TABLE substances ADD COLUMN ghs_codes_json TEXT NOT NULL DEFAULT '[]'",
            [],
        );
    }
    if !flags.has_xlogp {
        let _ = conn.execute("ALTER TABLE substances ADD COLUMN xlogp REAL", []);
    }

    conn.execute_batch(
        "
        CREATE INDEX IF NOT EXISTS idx_sub_cas ON substances(cas);
        CREATE INDEX IF NOT EXISTS idx_sub_name_en ON substances(name_en);
        CREATE INDEX IF NOT EXISTS idx_sub_name_zh ON substances(name_zh);
        CREATE INDEX IF NOT EXISTS idx_sub_cat ON substances(category);
        CREATE INDEX IF NOT EXISTS idx_sub_tier ON substances(tier);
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
    .map_err(|e| format!("初始化 SQLite 化学物质库索引与 FTS5 失败: {e}"))?;
    Ok(())
}

fn map_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SqliteSubstanceRow> {
    let aliases_json: String = row.get(3)?;
    let ghs_json: String = row.get(14)?;
    let pka_raw: String = row.get(12)?;
    let tier: Option<i32> = row.get(18).ok().flatten();
    let ghs_codes_json: String = row.get::<_, Option<String>>(19).ok().flatten().unwrap_or_default();
    let xlogp: Option<f64> = row.get(20).ok().flatten();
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
        pka: if pka_raw.trim().is_empty() {
            None
        } else {
            Some(pka_raw)
        },
        solubility: row.get(13)?,
        ghs_hazards: serde_json::from_str(&ghs_json).unwrap_or_default(),
        ghs_codes: serde_json::from_str(&ghs_codes_json).unwrap_or_default(),
        xlogp,
        safety_tips: row.get(15)?,
        typical_uses: row.get(16)?,
        data_source: row.get(17)?,
        tier,
    })
}

fn select_cols(flags: &SchemaFlags) -> String {
    let tier_col = if flags.has_tier { "s.tier" } else { "NULL AS tier" };
    let codes_col = if flags.has_ghs_codes {
        "s.ghs_codes_json"
    } else {
        "'[]' AS ghs_codes_json"
    };
    let xlogp_col = if flags.has_xlogp {
        "s.xlogp"
    } else {
        "NULL AS xlogp"
    };
    format!(
        "s.id, s.name_zh, s.name_en, s.aliases_json, s.cas, s.category, s.formula, s.mw,
         s.smiles, s.mp_c, s.bp_c, s.density, s.pka, s.solubility, s.ghs_json,
         s.safety_tips, s.typical_uses, s.data_source, {tier_col}, {codes_col}, {xlogp_col}"
    )
}

pub fn stats_at_path(db_path: &Path) -> Result<KbSqliteStats, String> {
    let path_str = db_path.to_string_lossy().to_string();
    if !db_path.exists() {
        return Ok(KbSqliteStats {
            exists: false,
            path: path_str,
            total_count: 0,
            tier0_count: 0,
            tier1_count: 0,
            size_bytes: 0,
            db_kind: "none".to_string(),
            sources: Vec::new(),
            extra_tables: Vec::new(),
        });
    }

    with_read_db(db_path, |db| {
        let total_count: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM substances", [], |r| r.get(0))
            .unwrap_or(0);

        let (tier0_count, tier1_count) = if db.flags.has_tier {
            let t0: i64 = db
                .conn
                .query_row("SELECT COUNT(*) FROM substances WHERE tier = 0", [], |r| {
                    r.get(0)
                })
                .unwrap_or(0);
            let t1: i64 = db
                .conn
                .query_row("SELECT COUNT(*) FROM substances WHERE tier > 0", [], |r| {
                    r.get(0)
                })
                .unwrap_or((total_count - t0).max(0));
            (t0, t1)
        } else {
            (total_count, 0)
        };

        let mut sources = Vec::new();
        if let Ok(mut stmt) = db
            .conn
            .prepare("SELECT DISTINCT data_source FROM substances LIMIT 10")
        {
            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                for s in rows.flatten() {
                    if !s.trim().is_empty() {
                        sources.push(s);
                    }
                }
            }
        }

        let db_kind = if db_path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case("carbene_core.sqlite"))
            || !db.flags.extra_tables.is_empty()
        {
            "carbene-core".to_string()
        } else {
            "substances".to_string()
        };

        Ok(KbSqliteStats {
            exists: true,
            path: path_str.clone(),
            total_count,
            tier0_count,
            tier1_count,
            size_bytes: db.file_len,
            db_kind,
            sources,
            extra_tables: db.flags.extra_tables.clone(),
        })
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

fn titlecase_ascii(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_uppercase().collect::<String>() + &chars.as_str().to_lowercase(),
    }
}

fn looks_like_inchikey(q: &str) -> bool {
    q.len() >= 14
        && q.bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'-')
        && q.contains('-')
}

fn append_unique_rows<P: rusqlite::Params>(
    conn: &Connection,
    sql: &str,
    p: P,
    seen_ids: &mut HashSet<String>,
    seen_cas: &mut HashSet<String>,
    out: &mut Vec<SqliteSubstanceRow>,
) {
    if let Ok(mut stmt) = conn.prepare(sql) {
        if let Ok(rows) = stmt.query_map(p, map_row) {
            for r in rows.flatten() {
                let cas_key = r.cas.trim().to_ascii_lowercase();
                if !cas_key.is_empty() && seen_cas.contains(&cas_key) {
                    continue;
                }
                if seen_ids.insert(r.id.clone()) {
                    if !cas_key.is_empty() {
                        seen_cas.insert(cas_key);
                    }
                    out.push(r);
                }
            }
        }
    }
}

fn build_tier_filter(has_tier: bool, tier_mode: Option<&str>) -> &'static str {
    if !has_tier {
        return "";
    }
    match tier_mode {
        Some("tier0_only") => " AND s.tier = 0",
        Some("tier1_only") => " AND s.tier > 0",
        _ => "",
    }
}

pub fn search_at_path(
    db_path: &Path,
    query: &str,
    category: Option<&str>,
    limit: u32,
) -> Result<Vec<SqliteSubstanceRow>, String> {
    search_at_path_with_tier(db_path, query, category, limit, None)
}

pub fn search_at_path_with_tier(
    db_path: &Path,
    query: &str,
    category: Option<&str>,
    limit: u32,
    tier_mode: Option<&str>,
) -> Result<Vec<SqliteSubstanceRow>, String> {
    if !db_path.exists() {
        return Ok(Vec::new());
    }

    with_read_db(db_path, |db| {
        let conn = &db.conn;
        let cols = select_cols(&db.flags);
        let has_tier = db.flags.has_tier;
        let has_inchikey = db.flags.has_inchikey;
        let q = query.trim();
        let lim = limit.clamp(1, 200) as i64;
        let cat_filter = category
            .map(|c| c.trim())
            .filter(|c| !c.is_empty() && *c != "all");
        let tier_clause = build_tier_filter(has_tier, tier_mode);

        let mut out: Vec<SqliteSubstanceRow> = Vec::new();
        let mut seen_ids = HashSet::<String>::new();
        let mut seen_cas = HashSet::<String>::new();

        // 空查询：默认仅浏览 Tier 0（若指定 tier1_only 则浏览 Tier 1），毫秒级 LIMIT 返回
        if q.is_empty() {
            let empty_tier = if !has_tier {
                ""
            } else if tier_mode == Some("tier1_only") {
                "s.tier > 0"
            } else {
                "s.tier = 0"
            };
            let mut conds: Vec<&str> = Vec::new();
            if !empty_tier.is_empty() {
                conds.push(empty_tier);
            }
            if cat_filter.is_some() {
                conds.push("s.category = ?1");
            }
            let where_sql = if conds.is_empty() {
                String::new()
            } else {
                format!(" WHERE {}", conds.join(" AND "))
            };
            if let Some(cat) = cat_filter {
                let sql = format!("SELECT {cols} FROM substances s{where_sql} LIMIT ?2");
                append_unique_rows(
                    conn,
                    &sql,
                    params![cat, lim],
                    &mut seen_ids,
                    &mut seen_cas,
                    &mut out,
                );
            } else {
                let sql = format!("SELECT {cols} FROM substances s{where_sql} LIMIT ?1");
                append_unique_rows(
                    conn,
                    &sql,
                    params![lim],
                    &mut seen_ids,
                    &mut seen_cas,
                    &mut out,
                );
            }
            return Ok(out);
        }

        // 1. 精确索引命中（CAS / 中文名 / 英文名大小写变体 / InChIKey），严格走 B-Tree 索引且按 tier ASC 置顶
        {
            let order_tier = if has_tier { " ORDER BY s.tier ASC" } else { "" };
            let en_lower = q.to_lowercase();
            let en_upper = q.to_uppercase();
            let en_title = titlecase_ascii(q);

            let run_exact_one = |cond: &str,
                                 ids: &mut HashSet<String>,
                                 cas_set: &mut HashSet<String>,
                                 dst: &mut Vec<SqliteSubstanceRow>| {
                if (dst.len() as i64) >= lim {
                    return;
                }
                let remain = lim - (dst.len() as i64);
                if let Some(cat) = cat_filter {
                    let sql = format!(
                        "SELECT {cols} FROM substances s
                         WHERE s.category = ?2 AND ({cond}){tier_clause}{order_tier}
                         LIMIT ?3"
                    );
                    append_unique_rows(conn, &sql, params![q, cat, remain], ids, cas_set, dst);
                } else {
                    let sql = format!(
                        "SELECT {cols} FROM substances s
                         WHERE ({cond}){tier_clause}{order_tier}
                         LIMIT ?2"
                    );
                    append_unique_rows(conn, &sql, params![q, remain], ids, cas_set, dst);
                }
            };

            run_exact_one("s.cas = ?1", &mut seen_ids, &mut seen_cas, &mut out);
            run_exact_one("s.name_zh = ?1", &mut seen_ids, &mut seen_cas, &mut out);

            if (out.len() as i64) < lim && q.is_ascii() {
                let remain = lim - (out.len() as i64);
                if let Some(cat) = cat_filter {
                    let sql = format!(
                        "SELECT {cols} FROM substances s
                         WHERE s.category = ?5
                           AND s.name_en IN (?1, ?2, ?3, ?4){tier_clause}{order_tier}
                         LIMIT ?6"
                    );
                    append_unique_rows(
                        conn,
                        &sql,
                        params![q, &en_lower, &en_title, &en_upper, cat, remain],
                        &mut seen_ids,
                        &mut seen_cas,
                        &mut out,
                    );
                } else {
                    let sql = format!(
                        "SELECT {cols} FROM substances s
                         WHERE s.name_en IN (?1, ?2, ?3, ?4){tier_clause}{order_tier}
                         LIMIT ?5"
                    );
                    append_unique_rows(
                        conn,
                        &sql,
                        params![q, &en_lower, &en_title, &en_upper, remain],
                        &mut seen_ids,
                        &mut seen_cas,
                        &mut out,
                    );
                }
            }

            if has_inchikey && looks_like_inchikey(q) {
                run_exact_one("s.inchikey = ?1", &mut seen_ids, &mut seen_cas, &mut out);
            }
        }

        // 2. FTS5 倒排检索：先查 Tier 0（1 万条），不够且允许 Tier 1 时再查 Tier 1
        if (out.len() as i64) < lim {
            if let Some(fts_q) = sanitize_fts_query(q) {
                let run_fts = |extra_tier: &str,
                               ids: &mut HashSet<String>,
                               cas_set: &mut HashSet<String>,
                               dst: &mut Vec<SqliteSubstanceRow>| {
                    let remain = lim - (dst.len() as i64);
                    if remain <= 0 {
                        return;
                    }
                    if let Some(cat) = cat_filter {
                        let sql = format!(
                            "SELECT {cols} FROM substances_fts f
                             JOIN substances s ON s.rowid = f.rowid
                             WHERE substances_fts MATCH ?1 AND s.category = ?2{extra_tier}
                             ORDER BY bm25(substances_fts)
                             LIMIT ?3"
                        );
                        append_unique_rows(conn, &sql, params![&fts_q, cat, remain], ids, cas_set, dst);
                    } else {
                        let sql = format!(
                            "SELECT {cols} FROM substances_fts f
                             JOIN substances s ON s.rowid = f.rowid
                             WHERE substances_fts MATCH ?1{extra_tier}
                             ORDER BY bm25(substances_fts)
                             LIMIT ?2"
                        );
                        append_unique_rows(conn, &sql, params![&fts_q, remain], ids, cas_set, dst);
                    }
                };

                if has_tier {
                    if tier_mode != Some("tier1_only") {
                        run_fts(" AND s.tier = 0", &mut seen_ids, &mut seen_cas, &mut out);
                    }
                    if tier_mode != Some("tier0_only") && (out.len() as i64) < lim {
                        run_fts(" AND s.tier > 0", &mut seen_ids, &mut seen_cas, &mut out);
                    }
                } else {
                    run_fts("", &mut seen_ids, &mut seen_cas, &mut out);
                }
            }
        }

        // 3. 中文子串 / 分子式 LIKE 兜底：严格先扫 Tier 0（仅 1 万行），未命中或显式 tier1_only 才查 Tier 1
        if (out.len() as i64) < lim {
            let like_pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
            let run_like = |extra_tier: &str,
                            cols_expr: &str,
                            ids: &mut HashSet<String>,
                            cas_set: &mut HashSet<String>,
                            dst: &mut Vec<SqliteSubstanceRow>| {
                let remain = lim - (dst.len() as i64);
                if remain <= 0 {
                    return;
                }
                if let Some(cat) = cat_filter {
                    let sql = format!(
                        "SELECT {cols} FROM substances s
                         WHERE s.category = ?2{extra_tier} AND ({cols_expr})
                         LIMIT ?3"
                    );
                    append_unique_rows(conn, &sql, params![&like_pat, cat, remain], ids, cas_set, dst);
                } else {
                    let sql = format!(
                        "SELECT {cols} FROM substances s
                         WHERE ({cols_expr}){extra_tier}
                         LIMIT ?2"
                    );
                    append_unique_rows(conn, &sql, params![&like_pat, remain], ids, cas_set, dst);
                }
            };

            let tier0_like_cols = "s.name_zh LIKE ?1 ESCAPE '\\' OR s.name_en LIKE ?1 ESCAPE '\\' OR s.aliases_text LIKE ?1 ESCAPE '\\' OR s.cas LIKE ?1 ESCAPE '\\' OR s.formula LIKE ?1 ESCAPE '\\'";
            let tier1_like_cols = "s.name_zh LIKE ?1 ESCAPE '\\' OR s.name_en LIKE ?1 ESCAPE '\\' OR s.formula LIKE ?1 ESCAPE '\\'";

            if has_tier {
                if tier_mode != Some("tier1_only") {
                    run_like(
                        " AND s.tier = 0",
                        tier0_like_cols,
                        &mut seen_ids,
                        &mut seen_cas,
                        &mut out,
                    );
                }
                if tier_mode != Some("tier0_only")
                    && (out.is_empty() || tier_mode == Some("tier1_only"))
                    && (out.len() as i64) < lim
                {
                    run_like(
                        " AND s.tier > 0",
                        tier1_like_cols,
                        &mut seen_ids,
                        &mut seen_cas,
                        &mut out,
                    );
                }
            } else {
                run_like("", tier0_like_cols, &mut seen_ids, &mut seen_cas, &mut out);
            }
        }

        Ok(out)
    })
}

fn value_ref_to_json(val: ValueRef<'_>) -> JsonValue {
    match val {
        ValueRef::Null => JsonValue::Null,
        ValueRef::Integer(i) => JsonValue::Number(i.into()),
        ValueRef::Real(f) => JsonNumber::from_f64(f).map_or(JsonValue::Null, JsonValue::Number),
        ValueRef::Text(bytes) => JsonValue::String(String::from_utf8_lossy(bytes).into_owned()),
        ValueRef::Blob(bytes) => JsonValue::String(format!("<blob {}B>", bytes.len())),
    }
}

fn query_table_as_json(
    db_path: &Path,
    table_name: &str,
    sql: &str,
    bind: &[String],
) -> Result<Vec<JsonValue>, String> {
    if !db_path.exists() {
        return Ok(Vec::new());
    }
    with_read_db(db_path, |db| {
        if !db.flags.extra_tables.iter().any(|t| t == table_name) {
            return Ok(Vec::new());
        }
        let mut stmt = db
            .conn
            .prepare(sql)
            .map_err(|e| format!("查询参考表 {table_name} 失败: {e}"))?;
        let col_names: Vec<String> = stmt
            .column_names()
            .into_iter()
            .map(|s| s.to_string())
            .collect();
        let rows = stmt
            .query_map(params_from_iter(bind.iter()), |row| {
                let mut obj = JsonMap::with_capacity(col_names.len());
                for (i, name) in col_names.iter().enumerate() {
                    let v = value_ref_to_json(row.get_ref(i)?);
                    obj.insert(name.clone(), v);
                }
                Ok(JsonValue::Object(obj))
            })
            .map_err(|e| format!("读取参考表 {table_name} 行失败: {e}"))?;

        let mut out = Vec::new();
        for r in rows.flatten() {
            out.push(r);
        }
        Ok(out)
    })
}

fn query_table_as_json_opt(
    app: &AppHandle,
    table_name: &str,
    sql: &str,
    bind: &[String],
) -> Result<Vec<JsonValue>, String> {
    let path = resolve_substances_db_path(app)?;
    query_table_as_json(&path, table_name, sql, bind)
}

pub fn kb_core_meta_at_path(db_path: &Path) -> Result<Vec<JsonValue>, String> {
    query_table_as_json(db_path, "kb_meta", "SELECT * FROM kb_meta ORDER BY table_name", &[])
}

pub fn kb_core_meta(app: &AppHandle) -> Result<Vec<JsonValue>, String> {
    query_table_as_json_opt(app, "kb_meta", "SELECT * FROM kb_meta ORDER BY table_name", &[])
}

pub fn kb_core_thermo_search_at_path(
    db_path: &Path,
    query: &str,
    limit: u32,
) -> Result<Vec<JsonValue>, String> {
    let q = query.trim();
    let lim = limit.clamp(1, 200).to_string();
    if q.is_empty() {
        return query_table_as_json(
            db_path,
            "thermo_inorganic",
            "SELECT * FROM thermo_inorganic LIMIT ?1",
            &[lim],
        );
    }
    let pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
    query_table_as_json(
        db_path,
        "thermo_inorganic",
        "SELECT * FROM thermo_inorganic
         WHERE formula_ascii = ?1 OR cea_name = ?1
            OR formula_ascii LIKE ?2 ESCAPE '\\' OR cea_name LIKE ?2 ESCAPE '\\' OR formula LIKE ?2 ESCAPE '\\'
         ORDER BY CASE WHEN formula_ascii = ?1 THEN 0 ELSE 1 END, cea_name ASC
         LIMIT ?3",
        &[q.to_string(), pat, lim],
    )
}

pub fn kb_core_thermo_search(
    app: &AppHandle,
    query: &str,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    let path = resolve_substances_db_path(app)?;
    kb_core_thermo_search_at_path(&path, query, limit.unwrap_or(50))
}

pub fn kb_core_elements(app: &AppHandle) -> Result<Vec<JsonValue>, String> {
    query_table_as_json_opt(
        app,
        "elements_periodic",
        "SELECT * FROM elements_periodic ORDER BY atomic_num ASC",
        &[],
    )
}

pub fn kb_core_electrochemistry(
    app: &AppHandle,
    query: &str,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    let q = query.trim();
    let lim = limit.unwrap_or(100).clamp(1, 200).to_string();
    if q.is_empty() {
        return query_table_as_json_opt(
            app,
            "electrochemistry_e0",
            "SELECT * FROM electrochemistry_e0 ORDER BY e0_v DESC LIMIT ?1",
            &[lim],
        );
    }
    let pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
    query_table_as_json_opt(
        app,
        "electrochemistry_e0",
        "SELECT * FROM electrochemistry_e0
         WHERE couple_label LIKE ?1 ESCAPE '\\' OR half_reaction LIKE ?1 ESCAPE '\\'
            OR oxidant LIKE ?1 ESCAPE '\\' OR reductant LIKE ?1 ESCAPE '\\'
         ORDER BY e0_v DESC LIMIT ?2",
        &[pat, lim],
    )
}

pub fn kb_core_ksp(
    app: &AppHandle,
    query: &str,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    let q = query.trim();
    let lim = limit.unwrap_or(100).clamp(1, 200).to_string();
    if q.is_empty() {
        return query_table_as_json_opt(
            app,
            "solubility_ksp",
            "SELECT * FROM solubility_ksp ORDER BY pksp DESC LIMIT ?1",
            &[lim],
        );
    }
    let pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
    query_table_as_json_opt(
        app,
        "solubility_ksp",
        "SELECT * FROM solubility_ksp
         WHERE formula_ascii = ?1 OR name_zh LIKE ?2 ESCAPE '\\' OR name_en LIKE ?2 ESCAPE '\\' OR formula_ascii LIKE ?2 ESCAPE '\\'
         ORDER BY pksp DESC LIMIT ?3",
        &[q.to_string(), pat, lim],
    )
}

pub fn kb_core_pka(
    app: &AppHandle,
    query: &str,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    let q = query.trim();
    let lim = limit.unwrap_or(100).clamp(1, 200).to_string();
    if q.is_empty() {
        return query_table_as_json_opt(
            app,
            "pka_reference",
            "SELECT * FROM pka_reference ORDER BY pka_water ASC LIMIT ?1",
            &[lim],
        );
    }
    let pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
    query_table_as_json_opt(
        app,
        "pka_reference",
        "SELECT * FROM pka_reference
         WHERE name_zh LIKE ?1 ESCAPE '\\' OR name_en LIKE ?1 ESCAPE '\\'
            OR formula_ascii LIKE ?1 ESCAPE '\\' OR acid_site LIKE ?1 ESCAPE '\\'
         ORDER BY pka_water ASC LIMIT ?2",
        &[pat, lim],
    )
}

pub fn kb_core_reaction_rules(
    app: &AppHandle,
    category: Option<&str>,
    query: &str,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    let q = query.trim();
    let cat = category.map(str::trim).filter(|c| !c.is_empty() && *c != "all");
    let lim = limit.unwrap_or(200).clamp(1, 300).to_string();
    let pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
    match (cat, q.is_empty()) {
        (None, true) => query_table_as_json_opt(app, "reaction_rules", "SELECT * FROM reaction_rules LIMIT ?1", &[lim]),
        (Some(c), true) => query_table_as_json_opt(
            app,
            "reaction_rules",
            "SELECT * FROM reaction_rules WHERE category = ?1 LIMIT ?2",
            &[c.to_string(), lim],
        ),
        (None, false) => query_table_as_json_opt(
            app,
            "reaction_rules",
            "SELECT * FROM reaction_rules
             WHERE name_zh LIKE ?1 ESCAPE '\\' OR name_en LIKE ?1 ESCAPE '\\'
                OR typical_reagents_json LIKE ?1 ESCAPE '\\' OR fmo_summary LIKE ?1 ESCAPE '\\'
             LIMIT ?2",
            &[pat, lim],
        ),
        (Some(c), false) => query_table_as_json_opt(
            app,
            "reaction_rules",
            "SELECT * FROM reaction_rules
             WHERE category = ?1 AND (name_zh LIKE ?2 ESCAPE '\\' OR name_en LIKE ?2 ESCAPE '\\' OR typical_reagents_json LIKE ?2 ESCAPE '\\')
             LIMIT ?3",
            &[c.to_string(), pat, lim],
        ),
    }
}

pub fn kb_core_mechanisms(app: &AppHandle, query: &str) -> Result<Vec<JsonValue>, String> {
    let q = query.trim();
    if q.is_empty() {
        return query_table_as_json_opt(app, "mechanisms_detailed", "SELECT * FROM mechanisms_detailed", &[]);
    }
    let pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
    query_table_as_json_opt(
        app,
        "mechanisms_detailed",
        "SELECT * FROM mechanisms_detailed
         WHERE name_zh LIKE ?1 ESCAPE '\\' OR name_en LIKE ?1 ESCAPE '\\' OR category LIKE ?1 ESCAPE '\\'",
        &[pat],
    )
}

pub fn kb_core_templates(
    app: &AppHandle,
    category: Option<&str>,
    query: &str,
    limit: Option<u32>,
) -> Result<Vec<JsonValue>, String> {
    let q = query.trim();
    let cat = category.map(str::trim).filter(|c| !c.is_empty() && *c != "all");
    let lim = limit.unwrap_or(200).clamp(1, 300).to_string();
    let pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
    match (cat, q.is_empty()) {
        (None, true) => query_table_as_json_opt(app, "structure_templates", "SELECT * FROM structure_templates LIMIT ?1", &[lim]),
        (Some(c), true) => query_table_as_json_opt(
            app,
            "structure_templates",
            "SELECT * FROM structure_templates WHERE category = ?1 LIMIT ?2",
            &[c.to_string(), lim],
        ),
        (None, false) => query_table_as_json_opt(
            app,
            "structure_templates",
            "SELECT * FROM structure_templates
             WHERE name_zh LIKE ?1 ESCAPE '\\' OR name_en LIKE ?1 ESCAPE '\\' OR smiles LIKE ?1 ESCAPE '\\'
             LIMIT ?2",
            &[pat, lim],
        ),
        (Some(c), false) => query_table_as_json_opt(
            app,
            "structure_templates",
            "SELECT * FROM structure_templates
             WHERE category = ?1 AND (name_zh LIKE ?2 ESCAPE '\\' OR name_en LIKE ?2 ESCAPE '\\' OR smiles LIKE ?2 ESCAPE '\\')
             LIMIT ?3",
            &[c.to_string(), pat, lim],
        ),
    }
}

pub fn kb_core_solvents(app: &AppHandle, query: &str) -> Result<Vec<JsonValue>, String> {
    let q = query.trim();
    if q.is_empty() {
        return query_table_as_json_opt(app, "solvents_properties", "SELECT * FROM solvents_properties ORDER BY bp_c ASC", &[]);
    }
    let pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
    query_table_as_json_opt(
        app,
        "solvents_properties",
        "SELECT * FROM solvents_properties
         WHERE abbr LIKE ?1 ESCAPE '\\' OR name_zh LIKE ?1 ESCAPE '\\' OR name_en LIKE ?1 ESCAPE '\\'
            OR cas LIKE ?1 ESCAPE '\\' OR formula_ascii LIKE ?1 ESCAPE '\\'",
        &[pat],
    )
}

pub fn kb_core_spectroscopy(
    app: &AppHandle,
    technique: Option<&str>,
    query: &str,
) -> Result<Vec<JsonValue>, String> {
    let q = query.trim();
    let tech = technique.map(str::trim).filter(|t| !t.is_empty() && *t != "all");
    let pat = format!("%{}%", q.replace('%', "\\%").replace('_', "\\_"));
    match (tech, q.is_empty()) {
        (None, true) => query_table_as_json_opt(app, "spectroscopy_ref", "SELECT * FROM spectroscopy_ref ORDER BY technique, range_min", &[]),
        (Some(t), true) => query_table_as_json_opt(
            app,
            "spectroscopy_ref",
            "SELECT * FROM spectroscopy_ref WHERE technique = ?1 ORDER BY range_min",
            &[t.to_string()],
        ),
        (None, false) => query_table_as_json_opt(
            app,
            "spectroscopy_ref",
            "SELECT * FROM spectroscopy_ref
             WHERE functional_group_zh LIKE ?1 ESCAPE '\\' OR functional_group_en LIKE ?1 ESCAPE '\\' OR notes LIKE ?1 ESCAPE '\\'
             ORDER BY technique, range_min",
            &[pat],
        ),
        (Some(t), false) => query_table_as_json_opt(
            app,
            "spectroscopy_ref",
            "SELECT * FROM spectroscopy_ref
             WHERE technique = ?1 AND (functional_group_zh LIKE ?2 ESCAPE '\\' OR functional_group_en LIKE ?2 ESCAPE '\\' OR notes LIKE ?2 ESCAPE '\\')
             ORDER BY range_min",
            &[t.to_string(), pat],
        ),
    }
}

pub fn kb_core_cft(app: &AppHandle, kind: Option<&str>) -> Result<Vec<JsonValue>, String> {
    let k = kind.map(str::trim).filter(|s| !s.is_empty() && *s != "all");
    match k {
        Some(kind_val) => query_table_as_json_opt(
            app,
            "inorganic_cft",
            "SELECT * FROM inorganic_cft WHERE kind = ?1",
            &[kind_val.to_string()],
        ),
        None => query_table_as_json_opt(app, "inorganic_cft", "SELECT * FROM inorganic_cft", &[]),
    }
}

pub fn import_rows_at_path(db_path: &Path, rows: &[SqliteSubstanceRow]) -> Result<usize, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建 kb 目录失败: {e}"))?;
    }
    invalidate_read_cache();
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
                    ghs_json, safety_tips, typical_uses, data_source, tier, ghs_codes_json, xlogp
                ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22)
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
                    data_source=excluded.data_source,
                    tier=excluded.tier,
                    ghs_codes_json=excluded.ghs_codes_json,
                    xlogp=excluded.xlogp",
            )
            .map_err(|e| e.to_string())?;

        for r in rows {
            if r.id.trim().is_empty() || r.smiles.trim().is_empty() {
                continue;
            }
            let aliases_json = serde_json::to_string(&r.aliases).unwrap_or_else(|_| "[]".into());
            let aliases_text = r.aliases.join(" ");
            let ghs_json = serde_json::to_string(&r.ghs_hazards).unwrap_or_else(|_| "[]".into());
            let ghs_codes_json =
                serde_json::to_string(&r.ghs_codes).unwrap_or_else(|_| "[]".into());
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
                r.tier.unwrap_or(0),
                ghs_codes_json,
                r.xlogp,
            ])
            .map_err(|e| format!("写入物质 {} 失败: {e}", r.id))?;
            count += 1;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    invalidate_read_cache();
    Ok(count)
}

fn validate_core_sqlite_file(path: &Path) -> Result<(), String> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| format!("无效的 SQLite 离线库文件: {e}"))?;
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM substances", [], |r| r.get(0))
        .map_err(|e| format!("离线库缺少 substances 数据表: {e}"))?;
    if count <= 0 {
        return Err("离线库 substances 表为空，拒绝安装".to_string());
    }
    Ok(())
}

async fn extract_zip_archive(archive_path: &Path, dest_dir: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let out = {
        let mut cmd = tokio::process::Command::new("powershell");
        cmd.creation_flags(0x0800_0000);
        cmd.args([
            "-NoProfile",
            "-Command",
            &format!(
                "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
                archive_path.to_string_lossy().replace('\'', "''"),
                dest_dir.to_string_lossy().replace('\'', "''")
            ),
        ])
        .output()
        .await
        .map_err(|e| format!("启动 PowerShell 解压失败: {e}"))?
    };

    #[cfg(not(target_os = "windows"))]
    let out = tokio::process::Command::new("unzip")
        .args(["-o", "-q"])
        .arg(archive_path)
        .arg("-d")
        .arg(dest_dir)
        .output()
        .await
        .map_err(|e| format!("启动 unzip 解压失败: {e}"))?;

    if !out.status.success() {
        return Err(format!(
            "解压 Tier 1 离线库压缩包失败：{}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(())
}

fn find_extracted_sqlite(dir: &Path) -> Option<PathBuf> {
    let direct = dir.join("carbene_core.sqlite");
    if direct.exists() {
        return Some(direct);
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("sqlite"))
            {
                return Some(p);
            }
        }
    }
    None
}

/// 从本地 `.zip`/`.sqlite` 文件或 GitHub Release 安装 Tier 1 统一离线库到 `<data_root>/kb/carbene_core.sqlite`
pub async fn install_tier1_core_kb(
    app: &AppHandle,
    local_path: Option<String>,
    mirror_prefix: Option<String>,
) -> Result<KbSqliteStats, String> {
    let target_db = resolve_tier1_install_path(app)?;
    let kb_dir = target_db
        .parent()
        .ok_or_else(|| "无法解析 kb 目标目录".to_string())?
        .to_path_buf();
    std::fs::create_dir_all(&kb_dir).map_err(|e| format!("创建 kb 目录失败: {e}"))?;

    let tmp_dir = kb_dir.join(".tier1_install_tmp");
    let _ = std::fs::remove_dir_all(&tmp_dir);
    std::fs::create_dir_all(&tmp_dir).map_err(|e| format!("创建临时安装目录失败: {e}"))?;

    let install_res: Result<(), String> = async {
        if let Some(src_raw) = local_path.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            let src = PathBuf::from(&src_raw);
            if !src.exists() {
                return Err(format!("所选离线库文件不存在: {src_raw}"));
            }
            let is_zip = src
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("zip"));
            if is_zip {
                extract_zip_archive(&src, &tmp_dir).await?;
                let extracted_db = find_extracted_sqlite(&tmp_dir)
                    .ok_or_else(|| "压缩包内未找到 carbene_core.sqlite".to_string())?;
                validate_core_sqlite_file(&extracted_db)?;
                invalidate_read_cache();
                let staging_db = kb_dir.join(".carbene_core.sqlite.new");
                std::fs::copy(&extracted_db, &staging_db)
                    .map_err(|e| format!("写入 carbene_core.sqlite 失败: {e}"))?;
                let _ = std::fs::remove_file(&target_db);
                std::fs::rename(&staging_db, &target_db)
                    .map_err(|e| format!("替换 carbene_core.sqlite 失败: {e}"))?;
                let notice = tmp_dir.join("NOTICE.txt");
                if notice.exists() {
                    let _ = std::fs::copy(&notice, kb_dir.join("NOTICE.txt"));
                }
            } else {
                validate_core_sqlite_file(&src)?;
                invalidate_read_cache();
                let staging_db = kb_dir.join(".carbene_core.sqlite.new");
                std::fs::copy(&src, &staging_db)
                    .map_err(|e| format!("复制离线库文件失败: {e}"))?;
                let _ = std::fs::remove_file(&target_db);
                std::fs::rename(&staging_db, &target_db)
                    .map_err(|e| format!("替换 carbene_core.sqlite 失败: {e}"))?;
            }
        } else {
            let download_url = match mirror_prefix.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(prefix) => format!("{}/{}", prefix.trim_end_matches('/'), TIER1_CORE_DOWNLOAD_URL),
                None => TIER1_CORE_DOWNLOAD_URL.to_string(),
            };
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(1800))
                .user_agent("Carbene-Desktop")
                .build()
                .map_err(|e| format!("初始化下载客户端失败: {e}"))?;

            let resp = client
                .get(&download_url)
                .send()
                .await
                .map_err(|e| format!("请求 Tier 1 离线库失败 ({download_url}): {e}"))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "下载 Tier 1 离线库失败，HTTP {}（可导入本地 carbene-tier1-core-v2.0.0.zip）",
                    resp.status()
                ));
            }

            let archive_path = tmp_dir.join(TIER1_CORE_ASSET_NAME);
            let mut file = std::fs::File::create(&archive_path)
                .map_err(|e| format!("创建临时压缩包失败: {e}"))?;
            let mut hasher = Sha256::new();
            let mut stream = resp.bytes_stream();
            while let Some(chunk_res) = stream.next().await {
                let chunk = chunk_res.map_err(|e| format!("下载数据包中断: {e}"))?;
                hasher.update(&chunk);
                file.write_all(&chunk)
                    .map_err(|e| format!("写入压缩包失败: {e}"))?;
            }
            file.flush().map_err(|e| format!("刷新磁盘缓存失败: {e}"))?;
            drop(file);

            if mirror_prefix.as_deref().map(str::trim).filter(|s| !s.is_empty()).is_none()
                && !TIER1_CORE_SHA256.is_empty()
            {
                let got = format!("{:x}", hasher.finalize());
                if got != TIER1_CORE_SHA256 {
                    return Err(format!(
                        "Tier 1 离线库校验失败（期望 {TIER1_CORE_SHA256}，实际 {got}）"
                    ));
                }
            }

            extract_zip_archive(&archive_path, &tmp_dir).await?;
            let extracted_db = find_extracted_sqlite(&tmp_dir)
                .ok_or_else(|| "压缩包内未找到 carbene_core.sqlite".to_string())?;
            validate_core_sqlite_file(&extracted_db)?;
            invalidate_read_cache();
            let staging_db = kb_dir.join(".carbene_core.sqlite.new");
            std::fs::rename(&extracted_db, &staging_db)
                .or_else(|_| std::fs::copy(&extracted_db, &staging_db).map(|_| ()))
                .map_err(|e| format!("保存 carbene_core.sqlite 失败: {e}"))?;
            let _ = std::fs::remove_file(&target_db);
            std::fs::rename(&staging_db, &target_db)
                .map_err(|e| format!("替换 carbene_core.sqlite 失败: {e}"))?;
            let notice = tmp_dir.join("NOTICE.txt");
            if notice.exists() {
                let _ = std::fs::copy(&notice, kb_dir.join("NOTICE.txt"));
            }
        }
        Ok(())
    }
    .await;

    let _ = std::fs::remove_dir_all(&tmp_dir);
    install_res?;
    stats_at_path(&target_db)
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
    tier_mode: Option<String>,
) -> Result<Vec<SqliteSubstanceRow>, String> {
    let path = resolve_substances_db_path(app)?;
    search_at_path_with_tier(
        &path,
        query,
        category.as_deref(),
        limit.unwrap_or(50),
        tier_mode.as_deref(),
    )
}

pub fn kb_sqlite_import_pack(app: &AppHandle, entries_json: &str) -> Result<usize, String> {
    let path = resolve_writable_substances_db_path(app)?;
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
                ghs_codes: vec!["H302".into(), "H319".into()],
                xlogp: Some(4.1),
                safety_tips: "SSRI 处方药".into(),
                typical_uses: "选择性 5-羟色胺再摄取抑制剂".into(),
                data_source: "Wikidata-CC0".into(),
                tier: Some(0),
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
                ghs_codes: vec!["H300".into(), "H350".into()],
                xlogp: None,
                safety_tips: "细胞毒化疗药，严格防护".into(),
                typical_uses: "平面四方铂配合物抗癌药".into(),
                data_source: "Wikidata-CC0".into(),
                tier: Some(0),
            },
            // 同 CAS 的 Tier 1 条目应被 id+cas 去重机制屏蔽，优先返回上面的 Tier 0 精编条目
            SqliteSubstanceRow {
                id: "pcl-dup-cas".into(),
                name_zh: "Fluoxetine-duplicate".into(),
                name_en: "Fluoxetine Duplicate".into(),
                aliases: vec![],
                cas: "54910-89-3".into(),
                category: "药物与天然产物".into(),
                formula: "C17H18F3NO".into(),
                mw: 309.33,
                smiles: "CNCCC(Oc1ccc(C(F)(F)F)cc1)c2ccccc2".into(),
                mp_c: "—".into(),
                bp_c: "—".into(),
                density: "—".into(),
                pka: None,
                solubility: "—".into(),
                ghs_hazards: vec![],
                ghs_codes: vec![],
                xlogp: Some(4.1),
                safety_tips: "".into(),
                typical_uses: "".into(),
                data_source: "PubChemLite".into(),
                tier: Some(1),
            },
            SqliteSubstanceRow {
                id: "pcl-ext-1".into(),
                name_zh: "Fluoxetine-d5".into(),
                name_en: "Fluoxetine-d5".into(),
                aliases: vec!["C17H13D5F3NO".into()],
                cas: "1173020-43-3".into(),
                category: "药物与天然产物".into(),
                formula: "C17H18F3NO".into(),
                mw: 314.36,
                smiles: "CNCCC(Oc1ccc(C(F)(F)F)cc1)c2ccccc2".into(),
                mp_c: "—".into(),
                bp_c: "—".into(),
                density: "—".into(),
                pka: None,
                solubility: "—".into(),
                ghs_hazards: vec![],
                ghs_codes: vec![],
                xlogp: Some(4.0),
                safety_tips: "同位素内标".into(),
                typical_uses: "PubChemLite Tier 1 扩展同位素内标".into(),
                data_source: "PubChemLite".into(),
                tier: Some(1),
            },
        ];

        let inserted = import_rows_at_path(&tmp, &sample).expect("import failed");
        assert_eq!(inserted, 4);

        // 附加一张扩展表，验证 12 表动态 JSON 查询通路
        {
            let conn = Connection::open(&tmp).unwrap();
            conn.execute_batch(
                "CREATE TABLE kb_meta (module_name TEXT PRIMARY KEY, table_name TEXT NOT NULL, version TEXT NOT NULL, record_count INTEGER NOT NULL);
                 INSERT INTO kb_meta VALUES ('core', 'substances', '2.0.0', 4);",
            )
            .unwrap();
        }
        invalidate_read_cache();

        let st = stats_at_path(&tmp).expect("stats failed");
        assert!(st.exists);
        assert_eq!(st.total_count, 4);
        assert_eq!(st.tier0_count, 2);
        assert_eq!(st.tier1_count, 2);
        assert_eq!(st.extra_tables, vec!["kb_meta".to_string()]);

        // 1. Exact CAS: Tier 0 置顶且与同 CAS 的 Tier 1 去重只返回 1 条，并含 ghs_codes/xlogp
        let by_cas = search_at_path(&tmp, "54910-89-3", None, 10).unwrap();
        assert_eq!(by_cas.len(), 1);
        assert_eq!(by_cas[0].id, "wd-q1");
        assert_eq!(by_cas[0].tier, Some(0));
        assert_eq!(by_cas[0].ghs_codes, vec!["H302", "H319"]);
        assert_eq!(by_cas[0].xlogp, Some(4.1));

        // 2. English FTS5 prefix: Tier 0 must come before Tier 1, duplicate CAS suppressed
        let by_en = search_at_path(&tmp, "fluox", None, 10).unwrap();
        assert_eq!(by_en.len(), 2);
        assert_eq!(by_en[0].id, "wd-q1");
        assert_eq!(by_en[1].id, "pcl-ext-1");

        // 3. Strict tier0_only & tier1_only filtering
        let t0_only = search_at_path_with_tier(&tmp, "fluox", None, 10, Some("tier0_only")).unwrap();
        assert_eq!(t0_only.len(), 1);
        assert_eq!(t0_only[0].id, "wd-q1");

        let t1_only = search_at_path_with_tier(&tmp, "fluox", None, 10, Some("tier1_only")).unwrap();
        assert_eq!(t1_only.len(), 2);

        // 4. Case-insensitive exact match hits idx_sub_name_en
        let by_lower = search_at_path(&tmp, "fluoxetine", None, 10).unwrap();
        assert_eq!(by_lower[0].id, "wd-q1");

        // 5. Chinese substring
        let by_zh = search_at_path(&tmp, "顺铂", None, 10).unwrap();
        assert_eq!(by_zh.len(), 1);
        assert_eq!(by_zh[0].cas, "15663-27-1");

        // 6. Dynamic JSON query on extra table
        let meta_rows = kb_core_meta_at_path(&tmp).unwrap();
        assert_eq!(meta_rows.len(), 1);
        assert_eq!(meta_rows[0]["version"], "2.0.0");

        invalidate_read_cache();
        let _ = std::fs::remove_file(&tmp);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserOverrideRow {
    pub key: String,
    pub custom_name_zh: String,
    pub custom_name_en: Option<String>,
    pub updated_at: i64,
}

fn open_user_overrides_conn(app: &AppHandle) -> Result<Connection, String> {
    let (root, _) = resolve_data_root(app)?;
    std::fs::create_dir_all(&root).map_err(|e| format!("创建数据目录失败: {e}"))?;
    let db_path = root.join("user_overrides.sqlite");
    let conn = Connection::open(&db_path).map_err(|e| format!("打开 user_overrides.sqlite 失败: {e}"))?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS user_name_overrides (
            key TEXT PRIMARY KEY,
            custom_name_zh TEXT NOT NULL,
            custom_name_en TEXT,
            updated_at INTEGER NOT NULL
        );",
    )
    .map_err(|e| format!("初始化 user_overrides 表失败: {e}"))?;
    Ok(conn)
}

pub fn save_user_override_db(
    app: &AppHandle,
    key: &str,
    custom_name_zh: &str,
    custom_name_en: Option<&str>,
) -> Result<(), String> {
    let conn = open_user_overrides_conn(app)?;
    let now_ms = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    conn.execute(
        "INSERT INTO user_name_overrides (key, custom_name_zh, custom_name_en, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(key) DO UPDATE SET
           custom_name_zh = excluded.custom_name_zh,
           custom_name_en = excluded.custom_name_en,
           updated_at = excluded.updated_at",
        params![key.trim(), custom_name_zh.trim(), custom_name_en, now_ms],
    )
    .map_err(|e| format!("写入用户俗名记忆失败: {e}"))?;
    Ok(())
}

pub fn load_user_overrides_db(app: &AppHandle) -> Result<Vec<UserOverrideRow>, String> {
    let conn = open_user_overrides_conn(app)?;
    let mut stmt = conn
        .prepare("SELECT key, custom_name_zh, custom_name_en, updated_at FROM user_name_overrides ORDER BY updated_at DESC")
        .map_err(|e| format!("查询用户俗名记忆失败: {e}"))?;
    let rows = stmt
        .query_map([], |row| {
            Ok(UserOverrideRow {
                key: row.get(0)?,
                custom_name_zh: row.get(1)?,
                custom_name_en: row.get(2)?,
                updated_at: row.get(3)?,
            })
        })
        .map_err(|e| format!("读取用户俗名记忆失败: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        if let Ok(item) = r {
            out.push(item);
        }
    }
    Ok(out)
}

pub fn delete_user_override_db(app: &AppHandle, key: &str) -> Result<(), String> {
    let conn = open_user_overrides_conn(app)?;
    conn.execute("DELETE FROM user_name_overrides WHERE key = ?1", params![key.trim()])
        .map_err(|e| format!("删除用户俗名记忆失败: {e}"))?;
    Ok(())
}
