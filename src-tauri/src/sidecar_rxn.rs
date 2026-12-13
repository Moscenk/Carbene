use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::process::Command;

use crate::storage::resolve_data_root;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub const DEFAULT_MODEL_ID: &str = "sagawa/ReactionT5v2-forward";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionModelStatus {
    pub installed: bool,
    pub model_id: String,
    pub model_dir: String,
    pub python_available: bool,
    pub python_path: Option<String>,
    pub script_found: bool,
    pub script_path: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionCandidate {
    pub smiles: String,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionPredictionResult {
    pub model_id: String,
    pub reactant_smiles: String,
    pub reagent_smiles: String,
    pub candidates: Vec<ReactionCandidate>,
    pub elapsed_ms: u64,
}

fn resolve_model_dir(app: &AppHandle, custom_dir: Option<&str>) -> Result<PathBuf, String> {
    let (data_root, _) = resolve_data_root(app)?;
    if let Some(c) = custom_dir {
        let trimmed = c.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if p.is_absolute() {
                return Ok(p);
            }
            return Ok(data_root.join(p));
        }
    }
    Ok(data_root.join("models").join("ReactionT5v2-forward"))
}

fn find_python(custom_python: Option<&str>) -> Option<String> {
    if let Some(c) = custom_python {
        let trimmed = c.trim();
        if !trimmed.is_empty() && Path::new(trimmed).exists() {
            return Some(trimmed.to_string());
        }
    }
    #[cfg(target_os = "windows")]
    let candidates = ["python.exe", "python3.exe", "py.exe"];
    #[cfg(not(target_os = "windows"))]
    let candidates = ["python3", "python"];

    for bin in candidates {
        if let Ok(out) = std::process::Command::new(bin)
            .arg("--version")
            .output()
        {
            if out.status.success() {
                return Some(bin.to_string());
            }
        }
    }
    None
}

fn find_sidecar_script(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("scripts").join("rxn_sidecar.py"));
            candidates.push(dir.join("resources").join("rxn_sidecar.py"));
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("scripts").join("rxn_sidecar.py"));
        candidates.push(res_dir.join("rxn_sidecar.py"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("scripts").join("rxn_sidecar.py"));
        candidates.push(cwd.join("..").join("scripts").join("rxn_sidecar.py"));
    }
    candidates.into_iter().find(|p| p.exists())
}

fn has_model_weights(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    let has_cfg = dir.join("config.json").exists();
    let has_weights = dir.join("model.safetensors").exists()
        || dir.join("pytorch_model.bin").exists()
        || dir.join("encoder_model.onnx").exists();
    has_cfg && has_weights
}

pub fn get_reaction_model_status(
    app: &AppHandle,
    custom_model_dir: Option<&str>,
    custom_python: Option<&str>,
) -> Result<ReactionModelStatus, String> {
    let model_dir = resolve_model_dir(app, custom_model_dir)?;
    let installed = has_model_weights(&model_dir);
    let python_path = find_python(custom_python);
    let script_path = find_sidecar_script(app);

    let message = if !python_path.is_some() {
        "未检测到本地 Python 运行时（需 Python 3.9+ 及 transformers / torch）".to_string()
    } else if script_path.is_none() {
        "未找到离线推理脚本 scripts/rxn_sidecar.py".to_string()
    } else if !installed {
        "模型尚未下载（默认不预装，可按需一键下载到本地目录后纯离线使用）".to_string()
    } else {
        "离线开源模型 ReactionT5v2-forward 已就绪（纯本地断网推理）".to_string()
    };

    Ok(ReactionModelStatus {
        installed,
        model_id: DEFAULT_MODEL_ID.to_string(),
        model_dir: model_dir.to_string_lossy().to_string(),
        python_available: python_path.is_some(),
        python_path,
        script_found: script_path.is_some(),
        script_path: script_path.map(|p| p.to_string_lossy().to_string()),
        message,
    })
}

pub async fn download_reaction_model(
    app: &AppHandle,
    custom_model_dir: Option<&str>,
    custom_python: Option<&str>,
    hf_endpoint: Option<&str>,
) -> Result<ReactionModelStatus, String> {
    let status = get_reaction_model_status(app, custom_model_dir, custom_python)?;
    let python = status
        .python_path
        .ok_or_else(|| "未检测到 Python 环境，请先安装 Python 3.9+ 与 transformers/torch".to_string())?;
    let script = status
        .script_path
        .ok_or_else(|| "未找到 scripts/rxn_sidecar.py".to_string())?;

    let model_dir = PathBuf::from(&status.model_dir);
    std::fs::create_dir_all(&model_dir)
        .map_err(|e| format!("创建模型目录失败: {e}"))?;

    let mut cmd = Command::new(&python);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.arg(&script)
        .arg("--download")
        .arg("--model-id")
        .arg(DEFAULT_MODEL_ID)
        .arg("--model-dir")
        .arg(&model_dir);

    if let Some(ep) = hf_endpoint {
        let trimmed = ep.trim();
        if !trimmed.is_empty() {
            cmd.env("HF_ENDPOINT", trimmed);
        }
    }

    let out = cmd
        .output()
        .await
        .map_err(|e| format!("启动模型下载进程失败: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let stdout = String::from_utf8_lossy(&out.stdout);
        return Err(format!(
            "下载 ReactionT5v2-forward 失败：{} {}",
            stderr.trim(),
            stdout.trim()
        ));
    }

    get_reaction_model_status(app, custom_model_dir, custom_python)
}

pub async fn predict_reaction_offline(
    app: &AppHandle,
    reactant_smiles: &str,
    reagent_smiles: &str,
    top_k: usize,
    custom_model_dir: Option<&str>,
    custom_python: Option<&str>,
) -> Result<ReactionPredictionResult, String> {
    let status = get_reaction_model_status(app, custom_model_dir, custom_python)?;
    if !status.installed {
        return Err("离线反应预测模型尚未下载，请先在模型管理中按需下载 ReactionT5v2-forward".to_string());
    }
    let python = status
        .python_path
        .ok_or_else(|| "未检测到 Python 环境".to_string())?;
    let script = status
        .script_path
        .ok_or_else(|| "未找到 scripts/rxn_sidecar.py".to_string())?;

    let start = std::time::Instant::now();
    let mut cmd = Command::new(&python);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd
        .arg(&script)
        .arg("--predict")
        .arg("--model-dir")
        .arg(&status.model_dir)
        .arg("--reactant")
        .arg(reactant_smiles)
        .arg("--reagent")
        .arg(reagent_smiles)
        .arg("--top-k")
        .arg(top_k.clamp(1, 10).to_string())
        // 严格离线：禁止推理阶段发起任何网络请求
        .env("HF_HUB_OFFLINE", "1")
        .env("TRANSFORMERS_OFFLINE", "1")
        .output()
        .await
        .map_err(|e| format!("启动离线反应预测进程失败: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("离线推理执行失败: {}", stderr.trim()));
    }

    let stdout = String::from_utf8_lossy(&out.stdout);
    #[derive(Deserialize)]
    struct RawResp {
        predictions: Vec<ReactionCandidate>,
    }
    let parsed: RawResp = serde_json::from_str(stdout.trim())
        .map_err(|e| format!("解析推理结果 JSON 失败 ({e}): {}", stdout.trim()))?;

    Ok(ReactionPredictionResult {
        model_id: DEFAULT_MODEL_ID.to_string(),
        reactant_smiles: reactant_smiles.to_string(),
        reagent_smiles: reagent_smiles.to_string(),
        candidates: parsed.predictions,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}
