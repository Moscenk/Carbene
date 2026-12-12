use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use base64::Engine as _;
use chem_core::{embed_smart_png_metadata, extract_smart_png_metadata};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedProjectSummary {
    pub id: String,
    pub title: String,
    pub updated_at: i64,
    pub node_count: i64,
    pub edge_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedFilePayload {
    pub file_name: String,
    pub extension: String,
    pub text_content: Option<String>,
    pub smart_graph_json: Option<String>,
}

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
    Ok(dir.join("carbene.sqlite"))
}

fn open_db(app: &AppHandle) -> Result<Connection, String> {
    let conn = Connection::open(db_path(app)?).map_err(|e| format!("打开 SQLite 失败: {e}"))?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            doc_json TEXT NOT NULL,
            node_count INTEGER NOT NULL,
            edge_count INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );",
    )
    .map_err(|e| format!("初始化表结构失败: {e}"))?;
    Ok(conn)
}

pub fn save_project_to_db(
    app: &AppHandle,
    id: &str,
    title: &str,
    doc_json: &str,
    node_count: i64,
    edge_count: i64,
) -> Result<(), String> {
    let conn = open_db(app)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    conn.execute(
        "INSERT INTO projects (id, title, doc_json, node_count, edge_count, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           doc_json = excluded.doc_json,
           node_count = excluded.node_count,
           edge_count = excluded.edge_count,
           updated_at = excluded.updated_at",
        params![id, title, doc_json, node_count, edge_count, now],
    )
    .map_err(|e| format!("保存项目失败: {e}"))?;
    Ok(())
}

pub fn list_projects_from_db(app: &AppHandle) -> Result<Vec<SavedProjectSummary>, String> {
    let conn = open_db(app)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, title, updated_at, node_count, edge_count
             FROM projects ORDER BY updated_at DESC LIMIT 50",
        )
        .map_err(|e| format!("查询项目失败: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            Ok(SavedProjectSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                updated_at: row.get(2)?,
                node_count: row.get(3)?,
                edge_count: row.get(4)?,
            })
        })
        .map_err(|e| format!("读取项目行失败: {e}"))?;

    let mut out = Vec::new();
    for r in rows {
        if let Ok(item) = r {
            out.push(item);
        }
    }
    Ok(out)
}

pub fn load_project_from_db(app: &AppHandle, id: &str) -> Result<String, String> {
    let conn = open_db(app)?;
    conn.query_row(
        "SELECT doc_json FROM projects WHERE id = ?1",
        params![id],
        |row| row.get::<_, String>(0),
    )
    .map_err(|e| format!("读取项目失败: {e}"))
}

pub fn copy_png_bytes_to_clipboard(png_base64: &str) -> Result<(), String> {
    let cleaned = png_base64
        .split_once("base64,")
        .map(|(_, b)| b)
        .unwrap_or(png_base64);
    let raw = base64::engine::general_purpose::STANDARD
        .decode(cleaned.trim())
        .map_err(|e| format!("Base64 解码失败: {e}"))?;
    let img = image::load_from_memory(&raw)
        .map_err(|e| format!("解析 PNG 图像失败: {e}"))?
        .to_rgba8();
    let (w, h) = img.dimensions();
    let mut cb = arboard::Clipboard::new().map_err(|e| format!("访问系统剪贴板失败: {e}"))?;
    cb.set_image(arboard::ImageData {
        width: w as usize,
        height: h as usize,
        bytes: std::borrow::Cow::Owned(img.into_raw()),
    })
    .map_err(|e| format!("写入图像剪贴板失败: {e}"))?;
    Ok(())
}

pub fn copy_text_to_os_clipboard(text: &str) -> Result<(), String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| format!("访问系统剪贴板失败: {e}"))?;
    cb.set_text(text.to_string())
        .map_err(|e| format!("写入文本剪贴板失败: {e}"))
}

pub async fn save_text_dialog(
    app: &AppHandle,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
    content: String,
) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let ext_refs: Vec<&str> = extensions.iter().map(|s| s.as_str()).collect();
    app.dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter(&filter_name, &ext_refs)
        .save_file(move |path| {
            let _ = tx.send(path);
        });

    let chosen = rx.await.map_err(|_| "保存对话框取消".to_string())?;
    let Some(fp) = chosen else {
        return Ok(None);
    };
    let path_buf = fp
        .into_path()
        .map_err(|e| format!("无法解析保存路径: {e}"))?;
    std::fs::write(&path_buf, content).map_err(|e| format!("写入文件失败: {e}"))?;
    Ok(Some(path_buf.to_string_lossy().to_string()))
}

pub async fn save_smart_png_dialog(
    app: &AppHandle,
    default_name: String,
    png_base64: String,
    graph_json: String,
) -> Result<Option<String>, String> {
    let cleaned = png_base64
        .split_once("base64,")
        .map(|(_, b)| b)
        .unwrap_or(&png_base64);
    let raw = base64::engine::general_purpose::STANDARD
        .decode(cleaned.trim())
        .map_err(|e| format!("PNG Base64 解码失败: {e}"))?;
    let smart_bytes = embed_smart_png_metadata(&raw, &graph_json)?;

    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter("Carbene Smart-PNG", &["png"])
        .save_file(move |path| {
            let _ = tx.send(path);
        });

    let chosen = rx.await.map_err(|_| "保存对话框取消".to_string())?;
    let Some(fp) = chosen else {
        return Ok(None);
    };
    let path_buf = fp
        .into_path()
        .map_err(|e| format!("无法解析保存路径: {e}"))?;
    std::fs::write(&path_buf, smart_bytes).map_err(|e| format!("写入 Smart-PNG 失败: {e}"))?;
    Ok(Some(path_buf.to_string_lossy().to_string()))
}

pub async fn open_chem_file_dialog(app: &AppHandle) -> Result<Option<OpenedFilePayload>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter(
            "化学文件与 Smart 图片",
            &["chemdoc", "mol", "sdf", "sd", "xyz", "png", "svg", "cdx", "cif", "mol2"],
        )
        .pick_file(move |path| {
            let _ = tx.send(path);
        });

    let chosen = rx.await.map_err(|_| "打开对话框取消".to_string())?;
    let Some(fp) = chosen else {
        return Ok(None);
    };
    let path_buf = fp
        .into_path()
        .map_err(|e| format!("无法解析文件路径: {e}"))?;
    let file_name = path_buf
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();
    let extension = path_buf
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    let bytes = std::fs::read(&path_buf).map_err(|e| format!("读取文件失败: {e}"))?;
    if extension == "png" {
        let smart = extract_smart_png_metadata(&bytes);
        return Ok(Some(OpenedFilePayload {
            file_name,
            extension,
            text_content: None,
            smart_graph_json: smart,
        }));
    }

    let text = String::from_utf8_lossy(&bytes).to_string();
    Ok(Some(OpenedFilePayload {
        file_name,
        extension,
        text_content: Some(text),
        smart_graph_json: None,
    }))
}
