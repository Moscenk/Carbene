use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObabelStatus {
    pub available: bool,
    pub binary_path: Option<String>,
    pub message: String,
}

pub fn resolve_obabel_binary(app: &AppHandle, custom_path: Option<&str>) -> Option<PathBuf> {
    if let Some(p) = custom_path.filter(|s| !s.trim().is_empty()) {
        let pb = PathBuf::from(p.trim());
        if pb.exists() {
            return Some(pb);
        }
    }

    let bin_name = if cfg!(target_os = "windows") {
        "obabel.exe"
    } else {
        "obabel"
    };

    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("binaries").join(bin_name);
        if candidate.exists() {
            return Some(candidate);
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin_name);
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }

    None
}

pub fn check_obabel_status(app: &AppHandle, custom_path: Option<&str>) -> ObabelStatus {
    match resolve_obabel_binary(app, custom_path) {
        Some(p) => ObabelStatus {
            available: true,
            binary_path: Some(p.to_string_lossy().to_string()),
            message: "OpenBabel CLI 已就绪（支持 .cdx / .cif / .mol2 / .gjf 互转）".to_string(),
        },
        None => ObabelStatus {
            available: false,
            binary_path: None,
            message: "未检测到 obabel（常规 .mol/.sdf/.xyz 已由纯 Rust 内核原生支持）".to_string(),
        },
    }
}

/// 纯 stdin/stdout 管道调用 obabel CLI，并自动从 Tauri resource_dir 注入 BABEL_LIBDIR 与 BABEL_DATADIR
pub async fn convert_with_obabel(
    app: &AppHandle,
    input_bytes: &[u8],
    from_ext: &str,
    to_ext: &str,
    custom_path: Option<&str>,
) -> Result<String, String> {
    let bin = resolve_obabel_binary(app, custom_path)
        .ok_or_else(|| "未检测到 obabel CLI，无法转换该专有科研格式".to_string())?;

    let mut cmd = Command::new(&bin);
    cmd.arg(format!("-i{from_ext}"))
        .arg(format!("-o{to_ext}"))
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    if let Ok(res_dir) = app.path().resource_dir() {
        let plugin_dir = res_dir.join("obabel_plugins");
        if plugin_dir.exists() {
            cmd.env("BABEL_LIBDIR", &plugin_dir);
            cmd.env("BABEL_DATADIR", &plugin_dir);
        }
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 obabel 失败: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(input_bytes)
            .await
            .map_err(|e| format!("写入 obabel stdin 失败: {e}"))?;
    }

    let out = child
        .wait_with_output()
        .await
        .map_err(|e| format!("等待 obabel 失败: {e}"))?;

    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("obabel 格式转换失败: {err}"));
    }

    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}
