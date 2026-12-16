use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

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
    let is_safe_fmt = |s: &str| -> bool {
        !s.is_empty() && s.len() <= 12 && s.bytes().all(|b| b.is_ascii_alphanumeric())
    };
    if !is_safe_fmt(from_ext) || !is_safe_fmt(to_ext) {
        return Err(format!("非法化学格式标识符：from={from_ext}, to={to_ext}"));
    }

    let bin = resolve_obabel_binary(app, custom_path)
        .ok_or_else(|| "未检测到 obabel CLI，无法转换该专有科研格式".to_string())?;

    let mut envs = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        let plugin_dir = res_dir.join("obabel_plugins");
        if plugin_dir.exists() {
            let p_str = plugin_dir.to_string_lossy().to_string();
            envs.push(("BABEL_LIBDIR".to_string(), p_str.clone()));
            envs.push(("BABEL_DATADIR".to_string(), p_str));
        }
    }

    let out = crate::job_runner::run_external_job(
        crate::job_runner::ExternalJobSpec {
            job_name: "obabel".to_string(),
            program: bin,
            args: vec![format!("-i{from_ext}"), format!("-o{to_ext}")],
            envs,
            cwd: None,
            stdin_bytes: Some(input_bytes.to_vec()),
            timeout: std::time::Duration::from_secs(20),
            stream_event: None,
        },
        Some(app),
        None,
    )
    .await?;

    if !out.success {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("obabel 格式转换失败: {err}"));
    }

    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}
