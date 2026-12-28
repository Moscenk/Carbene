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
    pub file_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableInfo {
    pub is_portable: bool,
    pub data_dir: String,
    pub db_path: String,
    pub config_path: String,
    pub models_dir: String,
}

fn is_readonly_system_dir(dir: &std::path::Path) -> bool {
    let lower = dir.to_string_lossy().to_ascii_lowercase();
    lower.contains("\\program files\\")
        || lower.contains("\\program files (x86)\\")
        || lower.contains("\\windows\\")
}

/// 默认采用传统绿色便携模式：优先把全部运行数据（SQLite、配置、模型、WebView2 缓存）留在程序同级 `data/` 目录。
/// 仅当同级存在 `system-data.flag`、或程序位于只读系统安装目录（如 `Program Files`）且无写入权限时，才回退到系统 `app_data_dir()`。
pub fn detect_portable_dir() -> Option<PathBuf> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        return None;
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
    let exe = std::env::current_exe().ok()?;
    let exe_dir = exe.parent()?;
    if exe_dir.join("system-data.flag").exists() {
        return None;
    }
    let data_dir = exe_dir.join("data");
    let explicit_portable = exe_dir.join("portable.flag").exists() || data_dir.is_dir();
    if !explicit_portable && is_readonly_system_dir(exe_dir) {
        return None;
    }
    if std::fs::create_dir_all(&data_dir).is_err() {
        return None;
    }
    // 校验目录确实可写（避免只读介质或受保护目录静默失败）
    let probe = data_dir.join(".write_probe");
    if std::fs::write(&probe, b"ok").is_ok() {
        let _ = std::fs::remove_file(&probe);
        Some(data_dir)
    } else {
        None
    }
    }
}

/// 跨平台纯 Rust ZIP 解压（支持 Windows/macOS/Linux/Android/iOS，零外部 CLI 依赖，防 Zip-Slip）
pub async fn extract_zip_pure(
    archive_path: &std::path::Path,
    dest_dir: &std::path::Path,
) -> Result<(), String> {
    let archive = archive_path.to_path_buf();
    let dest = dest_dir.to_path_buf();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        std::fs::create_dir_all(&dest)
            .map_err(|e| format!("创建解压目标目录失败: {e}"))?;
        let file = std::fs::File::open(&archive)
            .map_err(|e| format!("打开压缩包失败: {e}"))?;
        let mut zip = zip::ZipArchive::new(file)
            .map_err(|e| format!("解析 ZIP 压缩包失败: {e}"))?;
        for i in 0..zip.len() {
            let mut entry = zip
                .by_index(i)
                .map_err(|e| format!("读取 ZIP 条目 #{i} 失败: {e}"))?;
            let Some(rel_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
                continue;
            };
            let out_path = dest.join(rel_path);
            if entry.is_dir() {
                std::fs::create_dir_all(&out_path)
                    .map_err(|e| format!("创建目录失败: {e}"))?;
            } else {
                if let Some(parent) = out_path.parent() {
                    std::fs::create_dir_all(parent)
                        .map_err(|e| format!("创建父目录失败: {e}"))?;
                }
                let mut out_file = std::fs::File::create(&out_path)
                    .map_err(|e| format!("写入解压文件失败: {e}"))?;
                std::io::copy(&mut entry, &mut out_file)
                    .map_err(|e| format!("解压文件内容失败: {e}"))?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("解压任务异常中止: {e}"))?
}

/// 必须在 Tauri Builder 初始化 WebView2 之前调用：便携模式下将 WebView2 用户数据目录重定向到同级 data/webview2，
/// 保证插入移动硬盘换机器运行时不污染宿主 C 盘，且避免全局锁文件冲突。
pub fn configure_portable_webview_env() {
    if let Some(data_dir) = detect_portable_dir() {
        let wv_dir = data_dir.join("webview2");
        let _ = std::fs::create_dir_all(&wv_dir);
        if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
            // SAFETY: 在 main/run 最早期、任何子线程启动前设置环境变量
            unsafe {
                std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &wv_dir);
            }
        }
    }
}

/// 解析应用数据根目录：便携模式优先返回 `<exe_dir>/data`，否则返回系统 `app_data_dir()`。
pub fn resolve_data_root(app: &AppHandle) -> Result<(PathBuf, bool), String> {
    if let Some(portable_dir) = detect_portable_dir() {
        std::fs::create_dir_all(&portable_dir)
            .map_err(|e| format!("创建便携数据目录失败: {e}"))?;
        return Ok((portable_dir, true));
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
    Ok((dir, false))
}

pub fn get_portable_info(app: &AppHandle) -> Result<PortableInfo, String> {
    let (root, is_portable) = resolve_data_root(app)?;
    let models_dir = root.join("models");
    Ok(PortableInfo {
        is_portable,
        data_dir: root.to_string_lossy().to_string(),
        db_path: root.join("carbene.sqlite").to_string_lossy().to_string(),
        config_path: root.join("config.json").to_string_lossy().to_string(),
        models_dir: models_dir.to_string_lossy().to_string(),
    })
}

/// 在可执行文件同级目录创建 `portable.flag` 与 `data/` 目录，将当前配置与数据库迁移过去。
pub fn enable_portable_mode(app: &AppHandle) -> Result<PortableInfo, String> {
    let exe = std::env::current_exe().map_err(|e| format!("无法获取程序路径: {e}"))?;
    let exe_dir = exe
        .parent()
        .ok_or_else(|| "无法解析程序所在目录".to_string())?;
    let flag_path = exe_dir.join("portable.flag");
    let portable_data = exe_dir.join("data");
    std::fs::create_dir_all(&portable_data)
        .map_err(|e| format!("无法创建便携 data 目录（可能缺少写权限）: {e}"))?;
    std::fs::write(&flag_path, "Carbene Portable Mode Enabled\n")
        .map_err(|e| format!("无法创建 portable.flag: {e}"))?;

    // 若原系统数据目录已有数据库或配置，复制到便携目录方便无缝迁移
    if let Ok(sys_dir) = app.path().app_data_dir() {
        for fname in ["carbene.sqlite", "config.json"] {
            let src = sys_dir.join(fname);
            let dst = portable_data.join(fname);
            if src.exists() && !dst.exists() {
                let _ = std::fs::copy(&src, &dst);
            }
        }
    }

    get_portable_info(app)
}

pub fn load_app_config_json(app: &AppHandle) -> Result<Option<String>, String> {
    let (root, _) = resolve_data_root(app)?;
    let cfg_path = root.join("config.json");
    if !cfg_path.exists() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(&cfg_path)
        .map_err(|e| format!("读取配置文件失败: {e}"))?;
    Ok(Some(text))
}

pub fn save_app_config_json(app: &AppHandle, config_json: &str) -> Result<String, String> {
    let (root, _) = resolve_data_root(app)?;
    let cfg_path = root.join("config.json");
    let tmp_path = root.join("config.json.tmp");
    std::fs::write(&tmp_path, config_json)
        .map_err(|e| format!("写入配置文件失败: {e}"))?;
    if std::fs::rename(&tmp_path, &cfg_path).is_err() {
        std::fs::write(&cfg_path, config_json)
            .map_err(|e| format!("写入配置文件失败: {e}"))?;
        let _ = std::fs::remove_file(&tmp_path);
    }
    Ok(cfg_path.to_string_lossy().to_string())
}

pub fn load_favorites_backup_json(app: &AppHandle) -> Result<Option<String>, String> {
    let (root, _) = resolve_data_root(app)?;
    let fav_path = root.join("favorites.json");
    if !fav_path.exists() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(&fav_path)
        .map_err(|e| format!("读取收藏夹备份失败: {e}"))?;
    Ok(Some(text))
}

pub fn save_favorites_backup_json(app: &AppHandle, favorites_json: &str) -> Result<String, String> {
    let (root, _) = resolve_data_root(app)?;
    let fav_path = root.join("favorites.json");
    let tmp_path = root.join("favorites.json.tmp");
    std::fs::write(&tmp_path, favorites_json)
        .map_err(|e| format!("写入收藏夹备份失败: {e}"))?;
    if std::fs::rename(&tmp_path, &fav_path).is_err() {
        std::fs::write(&fav_path, favorites_json)
            .map_err(|e| format!("写入收藏夹备份失败: {e}"))?;
        let _ = std::fs::remove_file(&tmp_path);
    }
    Ok(fav_path.to_string_lossy().to_string())
}

pub async fn import_config_dialog(app: &AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("Carbene 配置文件", &["json"])
        .pick_file(move |path| {
            let _ = tx.send(path);
        });

    let chosen = rx.await.map_err(|_| "导入配置对话框取消".to_string())?;
    let Some(fp) = chosen else {
        return Ok(None);
    };
    let path_buf = fp
        .into_path()
        .map_err(|e| format!("无法解析配置文件路径: {e}"))?;
    let text = std::fs::read_to_string(&path_buf)
        .map_err(|e| format!("读取配置文件失败: {e}"))?;
    Ok(Some(text))
}

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let (dir, _) = resolve_data_root(app)?;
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
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let mut cb = arboard::Clipboard::new().map_err(|e| format!("访问系统剪贴板失败: {e}"))?;
        cb.set_image(arboard::ImageData {
            width: w as usize,
            height: h as usize,
            bytes: std::borrow::Cow::Owned(img.into_raw()),
        })
        .map_err(|e| format!("写入图像剪贴板失败: {e}"))?;
        Ok(())
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (w, h, img);
        Err("移动端请使用系统分享或保存图片功能导出 PNG".to_string())
    }
}

pub fn copy_text_to_os_clipboard(text: &str) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let mut cb = arboard::Clipboard::new().map_err(|e| format!("访问系统剪贴板失败: {e}"))?;
        cb.set_text(text.to_string())
            .map_err(|e| format!("写入文本剪贴板失败: {e}"))
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = text;
        Err("移动端请使用 WebView Clipboard API 复制文本".to_string())
    }
}

#[cfg(desktop)]
fn main_window_for_dialog(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    app.get_webview_window("main")
        .or_else(|| app.webview_windows().values().next().cloned())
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
    let mut dialog = app
        .dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter(&filter_name, &ext_refs);
    #[cfg(desktop)]
    if let Some(win) = main_window_for_dialog(app) {
        dialog = dialog.set_parent(&win);
    }
    dialog.save_file(move |path| {
        let _ = tx.send(path);
    });

    let Ok(chosen) = rx.await else {
        return Ok(None);
    };
    let Some(fp) = chosen else {
        return Ok(None);
    };
    let mut path_buf = fp
        .into_path()
        .map_err(|e| format!("无法解析保存路径: {e}"))?;
    if path_buf.extension().is_none() {
        if let Some(first_ext) = extensions.first().map(|s| s.trim().trim_start_matches('.')).filter(|s| !s.is_empty()) {
            path_buf.set_extension(first_ext);
        }
    }
    if let Some(parent) = path_buf.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&path_buf, content).map_err(|e| format!("写入文件失败: {e}"))?;
    Ok(Some(path_buf.to_string_lossy().to_string()))
}

#[cfg(desktop)]
pub async fn pick_folder_dialog(app: &AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut dialog = app.dialog().file();
    if let Some(win) = main_window_for_dialog(app) {
        dialog = dialog.set_parent(&win);
    }
    dialog.pick_folder(move |path| {
        let _ = tx.send(path);
    });
    let Ok(chosen) = rx.await else {
        return Ok(None);
    };
    let Some(fp) = chosen else {
        return Ok(None);
    };
    let path_buf = fp
        .into_path()
        .map_err(|e| format!("无法解析目录路径: {e}"))?;
    Ok(Some(path_buf.to_string_lossy().to_string()))
}

#[cfg(not(desktop))]
pub async fn pick_folder_dialog(_app: &AppHandle) -> Result<Option<String>, String> {
    Err("移动端暂不支持批量选择文件夹，请逐个保存工程文件。".to_string())
}

pub fn write_text_file_to_path(path: &str, content: &str) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("保存路径不能为空".to_string());
    }
    let path_buf = PathBuf::from(trimmed);
    if path_buf
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("拒绝写入包含上级目录跳转（..）的路径".to_string());
    }
    let ext = path_buf
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if ext != "r2c" && ext != "chemdoc" {
        return Err(format!("原路径静默保存仅允许 .r2c / .chemdoc 工程文件，拒绝扩展名: .{ext}"));
    }
    if let Some(parent) = path_buf.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let tmp_path = path_buf.with_extension(format!("{ext}.tmp"));
    std::fs::write(&tmp_path, content).map_err(|e| format!("写入临时工程文件失败: {e}"))?;
    if std::fs::rename(&tmp_path, &path_buf).is_err() {
        std::fs::write(&path_buf, content).map_err(|e| format!("写入文件失败: {e}"))?;
        let _ = std::fs::remove_file(&tmp_path);
    }
    Ok(path_buf.to_string_lossy().to_string())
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
    let mut dialog = app
        .dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter("Carbene Smart-PNG", &["png"]);
    #[cfg(desktop)]
    if let Some(win) = main_window_for_dialog(app) {
        dialog = dialog.set_parent(&win);
    }
    dialog.save_file(move |path| {
        let _ = tx.send(path);
    });

    let Ok(chosen) = rx.await else {
        return Ok(None);
    };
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
    let mut dialog = app.dialog().file().add_filter(
        "Carbene 工程与化学文件",
        &["r2c", "chemdoc", "cdxml", "mol", "sdf", "sd", "xyz", "png", "svg", "cdx", "cif", "mol2"],
    );
    #[cfg(desktop)]
    if let Some(win) = main_window_for_dialog(app) {
        dialog = dialog.set_parent(&win);
    }
    dialog.pick_file(move |path| {
        let _ = tx.send(path);
    });

    let Ok(chosen) = rx.await else {
        return Ok(None);
    };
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

    let file_path = Some(path_buf.to_string_lossy().to_string());
    let bytes = std::fs::read(&path_buf).map_err(|e| format!("读取文件失败: {e}"))?;
    if extension == "png" {
        let smart = extract_smart_png_metadata(&bytes);
        return Ok(Some(OpenedFilePayload {
            file_name,
            extension,
            text_content: None,
            smart_graph_json: smart,
            file_path,
        }));
    }

    let text = String::from_utf8_lossy(&bytes).to_string();
    Ok(Some(OpenedFilePayload {
        file_name,
        extension,
        text_content: Some(text),
        smart_graph_json: None,
        file_path,
    }))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataJsonFile {
    pub file_name: String,
    pub content: String,
}

/// 读取便携数据目录 <data_root>/<subdir>/ 下的所有 .json 文件（仅允许白名单子目录 "kb" 与 "nmr"）
pub fn list_data_subdir_json(app: &AppHandle, subdir: &str) -> Result<Vec<DataJsonFile>, String> {
    if subdir != "kb" && subdir != "nmr" {
        return Err(format!("不支持的数据子目录: {subdir}"));
    }
    let (root, _) = resolve_data_root(app)?;
    let target_dir = root.join(subdir);
    if !target_dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    let entries = std::fs::read_dir(&target_dir)
        .map_err(|e| format!("读取 data/{subdir} 目录失败: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        let is_json = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|ext| ext.eq_ignore_ascii_case("json"))
            .unwrap_or(false);
        if is_json {
            if let Ok(content) = std::fs::read_to_string(&path) {
                let file_name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| "data.json".to_string());
                out.push(DataJsonFile { file_name, content });
            }
        }
    }
    out.sort_by(|a, b| a.file_name.cmp(&b.file_name));
    Ok(out)
}

/// 将未保存的工作区快照自动保存到 <data_root>/autosave/session_recovery.json（用于意外崩溃恢复）
/// 当 max_count > 1 时，同时滚动保留最多 max_count 份带时间戳的历史快照，自动清理超出上限的最旧文件
pub fn save_crash_autosave_json(
    app: &AppHandle,
    snapshot_json: &str,
    max_count: Option<usize>,
) -> Result<String, String> {
    let (root, _) = resolve_data_root(app)?;
    let dir = root.join("autosave");
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建 autosave 目录失败: {e}"))?;
    let tmp_path = dir.join("session_recovery.json.tmp");
    let final_path = dir.join("session_recovery.json");
    std::fs::write(&tmp_path, snapshot_json).map_err(|e| format!("写入自动保存临时文件失败: {e}"))?;
    let _ = std::fs::remove_file(&final_path);
    std::fs::rename(&tmp_path, &final_path).map_err(|e| format!("提交自动保存快照失败: {e}"))?;

    let keep_max = max_count.unwrap_or(5).clamp(1, 50);
    if keep_max > 1 {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let hist_path = dir.join(format!("session_recovery_{ts}.json"));
        let _ = std::fs::write(&hist_path, snapshot_json);
    }
    // 清理超过上限的旧快照（session_recovery.json 计为最新 1 份，历史文件最多保留 keep_max - 1 份）
    let max_history = keep_max.saturating_sub(1);
    if let Ok(entries) = std::fs::read_dir(&dir) {
        let mut hist_files: Vec<std::path::PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.starts_with("session_recovery_") && n.ends_with(".json"))
                    .unwrap_or(false)
            })
            .collect();
        hist_files.sort();
        if hist_files.len() > max_history {
            let remove_count = hist_files.len() - max_history;
            for old in hist_files.into_iter().take(remove_count) {
                let _ = std::fs::remove_file(old);
            }
        }
    }
    Ok(final_path.to_string_lossy().to_string())
}

pub fn load_crash_autosave_json(app: &AppHandle) -> Result<Option<String>, String> {
    let (root, _) = resolve_data_root(app)?;
    let path = root.join("autosave").join("session_recovery.json");
    if !path.exists() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(&path).map_err(|e| format!("读取自动保存快照失败: {e}"))?;
    Ok(Some(text))
}

pub fn clear_crash_autosave_file(app: &AppHandle) -> Result<(), String> {
    let (root, _) = resolve_data_root(app)?;
    let dir = root.join("autosave");
    let path = dir.join("session_recovery.json");
    if path.exists() {
        let _ = std::fs::remove_file(&path);
    }
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            let is_hist = p
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.starts_with("session_recovery_") && n.ends_with(".json"))
                .unwrap_or(false);
            if is_hist {
                let _ = std::fs::remove_file(p);
            }
        }
    }
    Ok(())
}

/// 在系统文件管理器中打开数据目录（或其中的 autosave 子目录）
pub fn open_data_dir_in_os(app: &AppHandle, subdir: Option<&str>) -> Result<String, String> {
    let (root, _) = resolve_data_root(app)?;
    let target = match subdir {
        Some("autosave") => root.join("autosave"),
        _ => root,
    };
    std::fs::create_dir_all(&target).map_err(|e| format!("创建目录失败: {e}"))?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("打开资源管理器失败: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("打开访达失败: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("打开文件管理器失败: {e}"))?;
    }
    Ok(target.to_string_lossy().to_string())
}
