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

fn find_obabel_in_dir(dir: &std::path::Path, bin_name: &str) -> Option<PathBuf> {
    if dir.is_file() {
        return Some(dir.to_path_buf());
    }
    if !dir.is_dir() {
        return None;
    }
    for rel in [dir.join(bin_name), dir.join("bin").join(bin_name)] {
        if rel.is_file() {
            return Some(rel);
        }
    }
    None
}

pub fn resolve_obabel_binary(app: &AppHandle, custom_path: Option<&str>) -> Option<PathBuf> {
    let bin_name = if cfg!(target_os = "windows") {
        "obabel.exe"
    } else {
        "obabel"
    };

    if let Some(p) = custom_path.filter(|s| !s.trim().is_empty()) {
        if let Some(found) = find_obabel_in_dir(&PathBuf::from(p.trim()), bin_name) {
            return Some(found);
        }
    }

    if let Ok(res_dir) = app.path().resource_dir() {
        for cand in [
            res_dir.join("binaries"),
            res_dir.join("binaries").join("obabel"),
        ] {
            if let Some(found) = find_obabel_in_dir(&cand, bin_name) {
                return Some(found);
            }
        }
    }

    if let Ok((data_root, _)) = crate::storage::resolve_data_root(app) {
        for cand in [
            data_root.join("sidecar").join("obabel"),
            data_root.join("binaries"),
            data_root.join("binaries").join("obabel"),
        ] {
            if let Some(found) = find_obabel_in_dir(&cand, bin_name) {
                return Some(found);
            }
        }
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            if let Some(found) =
                find_obabel_in_dir(&exe_dir.join("sidecar").join("obabel"), bin_name)
            {
                return Some(found);
            }
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            if let Some(found) = find_obabel_in_dir(&dir, bin_name) {
                return Some(found);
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
                        if let Some(found) = find_obabel_in_dir(&entry.path(), bin_name) {
                            return Some(found);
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
        use std::os::windows::process::CommandExt;

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const ERROR_ELEVATION_REQUIRED: i32 = 740;

        // 过滤仅适用于 HuggingFace 的镜像前缀，避免拼出无效 GitHub Release 地址
        let gh_prefix = mirror_prefix
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.to_ascii_lowercase().contains("hf-mirror.com"));
        let url = match gh_prefix {
            Some(prefix) => format!("{}/{}", prefix.trim_end_matches('/'), OBABEL_WIN_INSTALLER_URL),
            None => OBABEL_WIN_INSTALLER_URL.to_string(),
        };

        let bytes = crate::sidecar_rxn::download_with_progress(app, &url, "obabel").await?;
        let installer_path = std::env::temp_dir().join("OpenBabel-3.1.1-x64.exe");
        std::fs::write(&installer_path, &bytes)
            .map_err(|e| format!("写入 OpenBabel 安装包失败: {e}"))?;

        let (data_root, _) = crate::storage::resolve_data_root(app)?;
        let install_dir = data_root.join("sidecar").join("obabel");
        if let Some(parent) = install_dir.parent() {
            let _ = std::fs::create_dir_all(parent);
        }

        crate::sidecar_rxn::DownloadProgress {
            component: "obabel".into(),
            downloaded: bytes.len() as u64,
            total: bytes.len() as u64,
            phase: "extracting".into(),
            error: None,
        }
        .emit(app);

        // NSIS 要求 /D= 必须是最后一个且不带引号的参数，因此使用 raw_arg 原样透传
        let mut std_cmd = std::process::Command::new(&installer_path);
        std_cmd.arg("/S");
        std_cmd.raw_arg(format!("/D={}", install_dir.display()));
        std_cmd.creation_flags(CREATE_NO_WINDOW);

        let direct_res = tokio::process::Command::from(std_cmd).status().await;
        let install_result: Result<(), String> = match direct_res {
            Ok(status) if status.success() => Ok(()),
            Ok(status) => Err(format!(
                "OpenBabel 安装未完成（退出码 {:?}），请检查磁盘权限或手动安装后指定 obabel.exe 路径",
                status.code()
            )),
            Err(e) if e.raw_os_error() == Some(ERROR_ELEVATION_REQUIRED) => {
                // 若安装包清单触发 UAC（error 740），自动通过 PowerShell RunAs 提权静默安装
                let ps_installer = installer_path.to_string_lossy().replace('\'', "''");
                let ps_dir = install_dir.to_string_lossy().replace('\'', "''");
                let ps_script = format!(
                    "$ErrorActionPreference='Stop'; $p = Start-Process -FilePath '{ps_installer}' -ArgumentList '/S /D={ps_dir}' -Verb RunAs -Wait -PassThru; exit $p.ExitCode"
                );
                let mut ps_cmd = tokio::process::Command::new("powershell");
                ps_cmd.args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    &ps_script,
                ]);
                ps_cmd.creation_flags(CREATE_NO_WINDOW);
                match ps_cmd.output().await {
                    Ok(out) if out.status.success() => Ok(()),
                    Ok(out) => {
                        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                        let lower = stderr.to_ascii_lowercase();
                        if lower.contains("1223")
                            || lower.contains("canceled by the user")
                            || lower.contains("cancelled")
                            || stderr.contains("用户取消")
                        {
                            Err("已取消管理员权限授权，OpenBabel 安装未执行".to_string())
                        } else if !stderr.is_empty() {
                            Err(format!(
                                "OpenBabel 提权安装未完成（退出码 {:?}）：{stderr}",
                                out.status.code()
                            ))
                        } else {
                            Err(format!(
                                "OpenBabel 提权安装未完成（退出码 {:?}），请手动安装后指定 obabel.exe 路径",
                                out.status.code()
                            ))
                        }
                    }
                    Err(pe) => Err(format!("启动提权安装失败: {pe}")),
                }
            }
            Err(e) => Err(format!("启动 OpenBabel 安装程序失败: {e}")),
        };

        let _ = std::fs::remove_file(&installer_path);
        install_result?;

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
    let mut injected_plugins = false;
    if let Ok(res_dir) = app.path().resource_dir() {
        let plugin_dir = res_dir.join("obabel_plugins");
        if plugin_dir.exists() {
            let p_str = plugin_dir.to_string_lossy().to_string();
            envs.push(("BABEL_LIBDIR".to_string(), p_str.clone()));
            envs.push(("BABEL_DATADIR".to_string(), p_str));
            injected_plugins = true;
        }
    }
    if !injected_plugins {
        if let Some(bin_dir) = bin.parent() {
            let data_dir = bin_dir.join("data");
            envs.push(("BABEL_LIBDIR".to_string(), bin_dir.to_string_lossy().to_string()));
            envs.push((
                "BABEL_DATADIR".to_string(),
                if data_dir.is_dir() {
                    data_dir.to_string_lossy().to_string()
                } else {
                    bin_dir.to_string_lossy().to_string()
                },
            ));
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
