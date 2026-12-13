use std::path::PathBuf;
use std::time::Duration;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

use crate::storage::resolve_data_root;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IupacSidecarStatus {
    pub opsin_available: bool,
    pub stout_available: bool,
    pub opsin_path: Option<String>,
    pub stout_model_dir: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IupacSidecarResult {
    pub ok: bool,
    pub output: Option<String>,
    pub engine: String,
    pub error: Option<String>,
}

fn find_in_path(bin_names: &[&str]) -> Option<PathBuf> {
    let path_var = std::env::var("PATH").ok()?;
    for dir in std::env::split_paths(&path_var) {
        for name in bin_names {
            let candidate = dir.join(name);
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    None
}

fn resolve_opsin_jar(app: &AppHandle) -> Option<PathBuf> {
    if let Ok((data_root, _)) = resolve_data_root(app) {
        let models_dir = data_root.join("models");
        if let Ok(entries) = std::fs::read_dir(&models_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if let Some(name) = p.file_name().and_then(|s| s.to_str()) {
                    let lower = name.to_ascii_lowercase();
                    if lower.starts_with("opsin") && lower.ends_with(".jar") {
                        return Some(p);
                    }
                }
            }
        }
    }
    None
}

fn resolve_stout_dir(app: &AppHandle) -> Option<PathBuf> {
    if let Ok((data_root, _)) = resolve_data_root(app) {
        let stout_dir = data_root.join("models").join("stout");
        if stout_dir.is_dir() {
            return Some(stout_dir);
        }
    }
    None
}

fn resolve_stout_script(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("scripts").join("stout_sidecar.py");
        if candidate.exists() {
            return Some(candidate);
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        let candidate = cwd.join("scripts").join("stout_sidecar.py");
        if candidate.exists() {
            return Some(candidate);
        }
    }
    None
}

pub fn check_iupac_sidecar_status(app: &AppHandle) -> IupacSidecarStatus {
    let opsin_jar = resolve_opsin_jar(app);
    let java_bin = find_in_path(&["java.exe", "java"]);
    let opsin_cli = find_in_path(&["opsin.exe", "opsin"]);
    let opsin_available = (opsin_jar.is_some() && java_bin.is_some()) || opsin_cli.is_some();
    let opsin_path = opsin_jar
        .or(opsin_cli)
        .map(|p| p.to_string_lossy().to_string());

    let stout_dir = resolve_stout_dir(app);
    let python_bin = find_in_path(&["python3", "python.exe", "python"]);
    let stout_script = resolve_stout_script(app);
    let stout_available = stout_dir.is_some() && python_bin.is_some() && stout_script.is_some();

    let message = match (opsin_available, stout_available) {
        (true, true) => "离线 OPSIN + STOUT 命名引擎均已就绪".to_string(),
        (true, false) => "离线 OPSIN (IUPAC→SMILES) 已就绪；可放入 data/models/stout/ 启用离线反向命名".to_string(),
        (false, true) => "离线 STOUT 命名模型已就绪".to_string(),
        (false, false) => "未检测到 data/models/ 下的 OPSIN JAR 或 STOUT 模型（当前使用内置离线规则引擎）".to_string(),
    };

    IupacSidecarStatus {
        opsin_available,
        stout_available,
        opsin_path,
        stout_model_dir: stout_dir.map(|p| p.to_string_lossy().to_string()),
        message,
    }
}

async fn run_opsin_name_to_smiles(app: &AppHandle, name: &str) -> Result<String, String> {
    let mut cmd = if let Some(jar) = resolve_opsin_jar(app) {
        let java = find_in_path(&["java.exe", "java"])
            .ok_or_else(|| "已找到 opsin.jar 但未检测到 Java 运行时".to_string())?;
        let mut c = Command::new(java);
        c.arg("-jar").arg(jar).arg("-osmi");
        c
    } else if let Some(cli) = find_in_path(&["opsin.exe", "opsin"]) {
        let mut c = Command::new(cli);
        c.arg("-osmi");
        c
    } else {
        return Err("未检测到本地 OPSIN JAR 或命令行工具".to_string());
    };

    cmd.stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| format!("启动 OPSIN 失败: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(format!("{name}\n").as_bytes()).await;
    }

    let output = tokio::time::timeout(Duration::from_secs(12), child.wait_with_output())
        .await
        .map_err(|_| "OPSIN 离线解析超时 (12s)".to_string())?
        .map_err(|e| format!("OPSIN 执行异常: {e}"))?;

    if !output.status.success() {
        return Err("OPSIN 无法解析该系统命名".to_string());
    }
    let smiles = String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()
        .unwrap_or("")
        .trim()
        .to_string();
    if smiles.is_empty() {
        Err("OPSIN 返回空 SMILES".to_string())
    } else {
        Ok(smiles)
    }
}

async fn run_stout_sidecar(app: &AppHandle, mode: &str, input: &str) -> Result<IupacSidecarResult, String> {
    let python = find_in_path(&["python3", "python.exe", "python"])
        .ok_or_else(|| "未检测到 Python 运行时".to_string())?;
    let script = resolve_stout_script(app)
        .ok_or_else(|| "未找到 scripts/stout_sidecar.py".to_string())?;
    let model_dir = resolve_stout_dir(app)
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    let mut cmd = Command::new(python);
    cmd.arg(script)
        .arg("--mode")
        .arg(mode)
        .arg("--input")
        .arg(input);
    if !model_dir.is_empty() {
        cmd.arg("--model-dir").arg(model_dir);
    }
    cmd.stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    let output = tokio::time::timeout(Duration::from_secs(20), cmd.output())
        .await
        .map_err(|_| "STOUT 离线推理超时 (20s)".to_string())?
        .map_err(|e| format!("STOUT 子进程异常: {e}"))?;

    let stdout_str = String::from_utf8_lossy(&output.stdout);
    let parsed: serde_json::Value = serde_json::from_str(stdout_str.trim())
        .map_err(|_| "STOUT 输出格式无效".to_string())?;
    let ok = parsed.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    if ok {
        Ok(IupacSidecarResult {
            ok: true,
            output: parsed.get("output").and_then(|v| v.as_str()).map(|s| s.to_string()),
            engine: parsed
                .get("engine")
                .and_then(|v| v.as_str())
                .unwrap_or("stout")
                .to_string(),
            error: None,
        })
    } else {
        Err(parsed
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("STOUT 离线推理失败")
            .to_string())
    }
}

/// 统一离线 IUPAC 互转入口（mode = "name2smiles" | "smiles2name"）
pub async fn offline_iupac_convert(
    app: &AppHandle,
    mode: &str,
    input: &str,
) -> Result<IupacSidecarResult, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("输入为空".to_string());
    }
    if mode == "name2smiles" {
        if let Ok(smiles) = run_opsin_name_to_smiles(app, trimmed).await {
            return Ok(IupacSidecarResult {
                ok: true,
                output: Some(smiles),
                engine: "opsin-offline".to_string(),
                error: None,
            });
        }
        return run_stout_sidecar(app, "name2smiles", trimmed).await;
    }
    if mode == "smiles2name" {
        return run_stout_sidecar(app, "smiles2name", trimmed).await;
    }
    Err(format!("不支持的离线 IUPAC 模式: {mode}"))
}
