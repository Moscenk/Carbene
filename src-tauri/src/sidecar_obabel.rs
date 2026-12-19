use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

pub const OBABEL_WIN_INSTALLER_URL: &str =
    "https://github.com/openbabel/openbabel/releases/download/openbabel-3-1-1/OpenBabel-3.1.1-x64.exe";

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

    if let Ok((data_root, _)) = crate::storage::resolve_data_root(app) {
        let candidate = data_root.join("sidecar").join("obabel").join(bin_name);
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

    #[cfg(target_os = "windows")]
    {
        let mut roots: Vec<PathBuf> = vec![
            PathBuf::from(r"C:\Program Files"),
            PathBuf::from(r"C:\Program Files (x86)"),
        ];
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            roots.push(PathBuf::from(local_app).join("Programs"));
        }
        for root in roots {
            if let Ok(entries) = std::fs::read_dir(&root) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_lowercase();
                    if name.starts_with("openbabel") {
                        let cand = entry.path().join(bin_name);
                        if cand.exists() {
                            return Some(cand);
                        }
                    }
                }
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
            message: "OpenBabel CLI 已就绪，支持 .cdx / .cif / .mol2 / .gjf 互转".to_string(),
        },
        None => ObabelStatus {
            available: false,
            binary_path: None,
            message: "未检测到 obabel；常规 .mol / .sdf / .xyz 已由内置内核原生支持".to_string(),
        },
    }
}

pub async fn install_obabel_engine_impl(
    app: &AppHandle,
    custom_path: Option<&str>,
    mirror_prefix: Option<&str>,
) -> Result<ObabelStatus, String> {
    if resolve_obabel_binary(app, custom_path).is_some() {
        return Ok(check_obabel_status(app, custom_path));
    }

    crate::sidecar_rxn::DownloadProgress {
        component: "obabel".into(),
        downloaded: 0,
        total: 0,
        phase: "downloading".into(),
        error: None,
    }
    .emit(app);

    #[cfg(target_os = "windows")]
    {
        // 优先通过 winget 静默安装 OpenBabel
        let mut cmd = tokio::process::Command::new("winget");
        cmd.args([
            "install",
            "--id",
            "OpenBabel.OpenBabel",
            "-e",
            "--silent",
            "--accept-source-agreements",
            "--accept-package-agreements",
        ]);
        #[allow(unused_imports)]
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        if let Ok(output) = cmd.output().await {
            if output.status.success() && resolve_obabel_binary(app, custom_path).is_some() {
                crate::sidecar_rxn::DownloadProgress {
                    component: "obabel".into(),
                    downloaded: 1,
                    total: 1,
                    phase: "done".into(),
                    error: None,
                }
                .emit(app);
                return Ok(check_obabel_status(app, custom_path));
            }
        }

        // 回退：下载官方 OpenBabel-3.1.1-x64.exe 并静默安装
        let url = match mirror_prefix.map(str::trim).filter(|s| !s.is_empty()) {
            Some(prefix) => format!("{}/{}", prefix.trim_end_matches('/'), OBABEL_WIN_INSTALLER_URL),
            None => OBABEL_WIN_INSTALLER_URL.to_string(),
        };
        let bytes = crate::sidecar_rxn::download_with_progress(app, &url, "obabel").await?;
        let installer_path = std::env::temp_dir().join("OpenBabel-3.1.1-x64.exe");
        std::fs::write(&installer_path, &bytes)
            .map_err(|e| format!("写入 OpenBabel 安装包失败: {e}"))?;

        crate::sidecar_rxn::DownloadProgress {
            component: "obabel".into(),
            downloaded: bytes.len() as u64,
            total: bytes.len() as u64,
            phase: "extracting".into(),
            error: None,
        }
        .emit(app);

        let status = tokio::process::Command::new(&installer_path)
            .arg("/S")
            .status()
            .await
            .map_err(|e| format!("启动 OpenBabel 安装程序失败: {e}"))?;
        let _ = std::fs::remove_file(&installer_path);

        if !status.success() {
            return Err("OpenBabel 安装未完成，请确认管理员权限或手动安装后指定 obabel.exe 路径".to_string());
        }

        let st = check_obabel_status(app, custom_path);
        if !st.available {
            return Err("OpenBabel 安装已结束但暂未自动定位到 obabel.exe，请重启应用或手动填写路径".to_string());
        }
        crate::sidecar_rxn::DownloadProgress {
            component: "obabel".into(),
            downloaded: bytes.len() as u64,
            total: bytes.len() as u64,
            phase: "done".into(),
            error: None,
        }
        .emit(app);
        return Ok(st);
    }

    #[cfg(target_os = "macos")]
    {
        let _ = mirror_prefix;
        let out = tokio::process::Command::new("brew")
            .args(["install", "open-babel"])
            .output()
            .await
            .map_err(|e| format!("调用 Homebrew 安装 OpenBabel 失败: {e}"))?;
        if !out.status.success() {
            return Err(format!(
                "brew install open-babel 失败: {}",
                String::from_utf8_lossy(&out.stderr)
            ));
        }
        crate::sidecar_rxn::DownloadProgress {
            component: "obabel".into(),
            downloaded: 1,
            total: 1,
            phase: "done".into(),
            error: None,
        }
        .emit(app);
        return Ok(check_obabel_status(app, custom_path));
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = mirror_prefix;
        Err("Linux 请通过系统包管理器安装：sudo apt install openbabel".to_string())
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
