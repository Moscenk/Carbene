use std::path::{Path, PathBuf};
use std::time::Duration;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::process::Command;

use crate::storage::resolve_data_root;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const EMBEDDED_RXN_SIDECAR: &str = include_str!("../../scripts/rxn_sidecar.py");

pub const DEFAULT_MODEL_ID: &str = "sagawa/ReactionT5v2-forward";

/// 预量化 INT8 ONNX 模型包（192 MB，无需 PyTorch/CUDA，仅需 onnxruntime）。
/// 体积是 PyTorch 权重（758 MB）的四分之一，推理快约 6 倍，Top-1 输出一致。
pub const INT8_ASSET_NAME: &str = "ReactionT5v2-Optimized-INT8.zip";
pub const INT8_RELEASE_TAG: &str = "model-t5-int8-v1";
pub const INT8_DOWNLOAD_URL: &str = "https://github.com/Moscenk/Carbene/releases/download/model-t5-int8-v1/ReactionT5v2-Optimized-INT8.zip";
/// 已在发布时验证过的压缩包 SHA256；为空则跳过校验（用于自定义镜像）
pub const INT8_SHA256: &str = "2c18e2909a917eda8b7eb18f3bc3a855d8fcd016ee5c49a4427cb5c39463a4de";

/// Windows 独立内嵌 Python 3.11.9（用于零系统依赖运行 ReactionT5v2 INT8 ONNX）
#[cfg(target_os = "windows")]
pub const EMBEDDED_PYTHON_WIN_URL: &str =
    "https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip";
#[cfg(target_os = "windows")]
pub const GET_PIP_URL: &str = "https://bootstrap.pypa.io/get-pip.py";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionModelStatus {
    pub installed: bool,
    pub model_id: String,
    pub model_dir: String,
    pub python_available: bool,
    pub python_path: Option<String>,
    pub deps_ok: bool,
    /// ONNX INT8 路径是否可用（仅需 onnxruntime，不需要 torch）
    pub onnx_ready: bool,
    pub missing_deps: Vec<String>,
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

fn resolve_model_dir_from(
    exe_dir: Option<&Path>,
    data_root: &Path,
    custom_dir: Option<&str>,
) -> PathBuf {
    if let Some(c) = custom_dir {
        let trimmed = c.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if p.is_absolute() {
                return p;
            }
            return data_root.join(p);
        }
    }

    // 1. 优先探测程序同级 <exe_dir>/sidecar/models 与 <exe_dir>/data/models（Extended 发行版开箱即用）
    if let Some(ed) = exe_dir {
        for cand in [
            ed.join("sidecar").join("models").join("ReactionT5v2-forward"),
            ed.join("sidecar").join("models").join("ReactionT5v2-forward-onnx"),
            ed.join("data").join("models").join("ReactionT5v2-forward"),
            ed.join("data").join("models").join("ReactionT5v2-forward-onnx"),
        ] {
            if has_model_weights(&cand) {
                return cand;
            }
        }
    }

    // 2. 回退到 data_root（便携 data/ 或 %APPDATA%）
    for cand in [
        data_root.join("sidecar").join("models").join("ReactionT5v2-forward"),
        data_root.join("models").join("ReactionT5v2-forward"),
    ] {
        if has_model_weights(&cand) {
            return cand;
        }
    }

    data_root.join("models").join("ReactionT5v2-forward")
}

fn resolve_model_dir(app: &AppHandle, custom_dir: Option<&str>) -> Result<PathBuf, String> {
    let (data_root, _) = resolve_data_root(app)?;
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    Ok(resolve_model_dir_from(exe_dir.as_deref(), &data_root, custom_dir))
}

fn embedded_python_candidates(exe_dir: Option<&Path>, data_root: Option<&Path>) -> Vec<PathBuf> {
    let mut out = Vec::new();
    #[cfg(target_os = "windows")]
    let rels = [
        PathBuf::from("sidecar").join("python").join("python.exe"),
        PathBuf::from("data").join("sidecar").join("python").join("python.exe"),
    ];
    #[cfg(not(target_os = "windows"))]
    let rels = [
        PathBuf::from("sidecar").join("python").join("bin").join("python3"),
        PathBuf::from("sidecar").join("python").join("bin").join("python"),
        PathBuf::from("data").join("sidecar").join("python").join("bin").join("python3"),
    ];

    if let Some(ed) = exe_dir {
        for r in &rels {
            out.push(ed.join(r));
        }
    }
    if let Some(dr) = data_root {
        #[cfg(target_os = "windows")]
        out.push(dr.join("sidecar").join("python").join("python.exe"));
        #[cfg(not(target_os = "windows"))]
        {
            out.push(dr.join("sidecar").join("python").join("bin").join("python3"));
            out.push(dr.join("sidecar").join("python").join("bin").join("python"));
        }
    }
    out
}

fn find_python(app: &AppHandle, custom_python: Option<&str>) -> Option<String> {
    if let Some(c) = custom_python {
        let trimmed = c.trim();
        if !trimmed.is_empty() && Path::new(trimmed).exists() {
            return Some(trimmed.to_string());
        }
    }

    // 1. 优先使用程序同级 <exe_dir>/sidecar/python 或 <data_root>/sidecar/python 中的独立内嵌 Python
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let data_root = resolve_data_root(app).ok().map(|(r, _)| r);
    for cand in embedded_python_candidates(exe_dir.as_deref(), data_root.as_deref()) {
        if cand.exists() {
            return Some(cand.to_string_lossy().to_string());
        }
    }

    // 2. 回退探测系统 PATH 中的 Python
    #[cfg(target_os = "windows")]
    let candidates = ["python.exe", "python3.exe", "py.exe"];
    #[cfg(not(target_os = "windows"))]
    let candidates = ["python3", "python"];

    for bin in candidates {
        let mut cmd = std::process::Command::new(bin);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        if let Ok(out) = cmd.arg("--version").output() {
            if out.status.success() {
                return Some(bin.to_string());
            }
        }
    }
    None
}

fn ensure_sidecar_script(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("scripts").join("rxn_sidecar.py"));
            candidates.push(dir.join("resources").join("rxn_sidecar.py"));
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("scripts").join("rxn_sidecar.py"));
        candidates.push(res_dir.join("_up_").join("scripts").join("rxn_sidecar.py"));
        candidates.push(res_dir.join("rxn_sidecar.py"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("scripts").join("rxn_sidecar.py"));
        candidates.push(cwd.join("..").join("scripts").join("rxn_sidecar.py"));
    }
    if let Some(existing) = candidates.into_iter().find(|p| p.exists()) {
        return Some(existing);
    }

    // 单文件绿色便携包兜底：将编译期内嵌脚本自动释放到 <data_root>/scripts/rxn_sidecar.py
    let (data_root, _) = resolve_data_root(app).ok()?;
    let scripts_dir = data_root.join("scripts");
    std::fs::create_dir_all(&scripts_dir).ok()?;
    let target = scripts_dir.join("rxn_sidecar.py");
    let needs_write = match std::fs::read_to_string(&target) {
        Ok(existing) => existing != EMBEDDED_RXN_SIDECAR,
        Err(_) => true,
    };
    if needs_write {
        std::fs::write(&target, EMBEDDED_RXN_SIDECAR).ok()?;
    }
    Some(target)
}

fn has_onnx_pair(dir: &Path) -> bool {
    if !dir.is_dir() || !dir.join("config.json").exists() {
        return false;
    }
    let has_enc = [
        "encoder_model_int8.onnx",
        "encoder_model_quantized.onnx",
        "encoder_model.onnx",
    ]
    .iter()
    .any(|n| dir.join(n).exists());
    let has_dec = [
        "decoder_model_int8.onnx",
        "decoder_model_quantized.onnx",
        "decoder_model.onnx",
    ]
    .iter()
    .any(|n| dir.join(n).exists());
    has_enc && has_dec
}

fn has_model_weights(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    let has_cfg = dir.join("config.json").exists();
    let has_weights = dir.join("model.safetensors").exists()
        || dir.join("pytorch_model.bin").exists()
        || dir.join("encoder_model_int8.onnx").exists()
        || dir.join("encoder_model_quantized.onnx").exists()
        || dir.join("encoder_model.onnx").exists();
    has_cfg && has_weights
}

fn resolve_effective_model_dir(model_dir: &Path, has_custom_dir: bool) -> PathBuf {
    if !has_custom_dir && !has_onnx_pair(model_dir) {
        if let Some(name) = model_dir.file_name().and_then(|s| s.to_str()) {
            let sibling = model_dir.with_file_name(format!("{name}-onnx"));
            if has_onnx_pair(&sibling) {
                return sibling;
            }
        }
    }
    model_dir.to_path_buf()
}

fn probe_python_deps(python: &str, script: &Path, model_dir: Option<&Path>) -> (bool, Vec<String>, bool) {
    let mut cmd = std::process::Command::new(python);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.arg(script).arg("--check-deps");
    if let Some(mdir) = model_dir {
        cmd.arg("--model-dir").arg(mdir);
    }
    if let Ok(out) = cmd.output() {
        let stdout = String::from_utf8_lossy(&out.stdout);
        #[derive(Deserialize)]
        struct DepResp {
            ok: bool,
            #[serde(default)]
            missing: Vec<String>,
            #[serde(default, rename = "onnxReady")]
            onnx_ready: bool,
        }
        if let Ok(parsed) = serde_json::from_str::<DepResp>(stdout.trim()) {
            return (parsed.ok, parsed.missing, parsed.onnx_ready);
        }
    }
    (
        false,
        vec!["torch".to_string(), "transformers".to_string(), "sentencepiece".to_string()],
        false,
    )
}

pub fn get_reaction_model_status(
    app: &AppHandle,
    custom_model_dir: Option<&str>,
    custom_python: Option<&str>,
) -> Result<ReactionModelStatus, String> {
    let base_model_dir = resolve_model_dir(app, custom_model_dir)?;
    let has_custom_dir = custom_model_dir.map(|s| !s.trim().is_empty()).unwrap_or(false);
    let effective_dir = resolve_effective_model_dir(&base_model_dir, has_custom_dir);
    let installed = has_model_weights(&effective_dir) || has_model_weights(&base_model_dir);
    let python_path = find_python(app, custom_python);
    let script_path = ensure_sidecar_script(app);
    let (deps_ok, missing_deps, onnx_ready) = match (&python_path, &script_path) {
        (Some(py), Some(sc)) => probe_python_deps(py, sc, Some(&effective_dir)),
        _ => (
            false,
            vec!["torch".to_string(), "transformers".to_string(), "sentencepiece".to_string()],
            false,
        ),
    };

    // ONNX INT8 路径只需要 onnxruntime：不再要求 torch/transformers，
    // 也不因为缺少 torch 而把「已下载的模型」显示成环境未就绪。
    let onnx_model = has_onnx_pair(&effective_dir);

    let message = if onnx_model && onnx_ready && python_path.is_some() {
        "离线开源模型 ReactionT5v2-forward（INT8 ONNX 加速）已就绪（纯本地断网推理）".to_string()
    } else if python_path.is_none() {
        if installed {
            "模型权重已就绪，但未检测到 Python 运行时（点击「一键补齐独立 Python + ONNX 依赖」自动安装）".to_string()
        } else {
            "未检测到本地 Python 运行时（一键下载 ReactionT5 INT8 时将自动安装独立内嵌 Python）".to_string()
        }
    } else if script_path.is_none() {
        "无法初始化离线推理脚本 rxn_sidecar.py（请检查数据目录写入权限）".to_string()
    } else if installed && !deps_ok && !onnx_ready {
        format!(
            "模型权重已就绪，缺少 ONNX 推理依赖：{}（点击一键补齐即可离线推演）",
            missing_deps.join(", ")
        )
    } else if !deps_ok && !onnx_ready {
        format!("缺少 Python 依赖：{}（可一键安装独立 ONNX 推理环境）", missing_deps.join(", "))
    } else if !installed {
        "Python 推理环境已就绪，模型权重尚未下载（按需一键下载后可纯离线使用）".to_string()
    } else if onnx_model {
        "离线开源模型 ReactionT5v2-forward（INT8 ONNX 加速）已就绪（纯本地断网推理）".to_string()
    } else {
        "离线开源模型 ReactionT5v2-forward 已就绪（纯本地断网推理）".to_string()
    };

    Ok(ReactionModelStatus {
        installed,
        model_id: DEFAULT_MODEL_ID.to_string(),
        model_dir: effective_dir.to_string_lossy().to_string(),
        python_available: python_path.is_some(),
        python_path,
        deps_ok,
        onnx_ready,
        missing_deps,
        script_found: script_path.is_some(),
        script_path: script_path.map(|p| p.to_string_lossy().to_string()),
        message,
    })
}

/// 自动部署独立的 Embeddable Python（Windows）或独立 venv（macOS/Linux），并安装 `onnxruntime` + `tokenizers` + `numpy`。
/// 优先复用已就绪的 `<exe_dir>/sidecar/python` 或 `<data_root>/sidecar/python`。
pub async fn ensure_embedded_python_with_onnx(
    app: &AppHandle,
    pip_mirror: Option<&str>,
) -> Result<PathBuf, String> {
    let (data_root, _) = resolve_data_root(app)?;
    let py_dir = data_root.join("sidecar").join("python");

    #[cfg(target_os = "windows")]
    let py_exe = py_dir.join("python.exe");
    #[cfg(not(target_os = "windows"))]
    let py_exe = py_dir.join("bin").join("python3");

    // 若已部署且 onnxruntime + tokenizers + numpy 全部可导入，直接返回
    if py_exe.exists() {
        let mut chk = Command::new(&py_exe);
        #[cfg(target_os = "windows")]
        chk.creation_flags(CREATE_NO_WINDOW);
        if let Ok(out) = chk
            .args(["-c", "import onnxruntime, tokenizers, numpy"])
            .output()
            .await
        {
            if out.status.success() {
                return Ok(py_exe);
            }
        }
    }

    std::fs::create_dir_all(&py_dir)
        .map_err(|e| format!("创建独立 Python 目录失败: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        if !py_exe.exists() {
            let zip_bytes = download_with_progress(app, EMBEDDED_PYTHON_WIN_URL, "t5-int8").await?;
            let zip_path = py_dir.join("python-embed.zip");
            std::fs::write(&zip_path, &zip_bytes)
                .map_err(|e| format!("写入 Embeddable Python 压缩包失败: {e}"))?;

            let mut unzip_cmd = Command::new("powershell");
            unzip_cmd.creation_flags(CREATE_NO_WINDOW);
            let out = unzip_cmd
                .args([
                    "-NoProfile",
                    "-Command",
                    &format!(
                        "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
                        zip_path.to_string_lossy().replace('\u{27}', "\u{27}\u{27}"),
                        py_dir.to_string_lossy().replace('\u{27}', "\u{27}\u{27}")
                    ),
                ])
                .output()
                .await
                .map_err(|e| format!("解压 Embeddable Python 失败: {e}"))?;
            let _ = std::fs::remove_file(&zip_path);
            if !out.status.success() {
                return Err(format!(
                    "解压 Embeddable Python 失败: {}",
                    String::from_utf8_lossy(&out.stderr).trim()
                ));
            }
        }

        // 启用 ._pth 文件中的 import site，允许加载 Lib\site-packages
        if let Ok(entries) = std::fs::read_dir(&py_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.extension().and_then(|s| s.to_str()) == Some("_pth") {
                    if let Ok(content) = std::fs::read_to_string(&p) {
                        let mut updated = content.replace("#import site", "import site");
                        if !updated.contains("Lib\\site-packages") {
                            updated.push_str("\r\nLib\\site-packages\r\n");
                        }
                        if !updated.contains("import site") {
                            updated.push_str("import site\r\n");
                        }
                        let _ = std::fs::write(&p, updated);
                    }
                }
            }
        }

        // 确保 pip 可用
        let mut pip_chk = Command::new(&py_exe);
        pip_chk.creation_flags(CREATE_NO_WINDOW);
        let has_pip = pip_chk
            .args(["-m", "pip", "--version"])
            .output()
            .await
            .map(|o| o.status.success())
            .unwrap_or(false);

        if !has_pip {
            let get_pip_bytes = download_with_progress(app, GET_PIP_URL, "t5-int8").await?;
            let get_pip_path = py_dir.join("get-pip.py");
            std::fs::write(&get_pip_path, &get_pip_bytes)
                .map_err(|e| format!("写入 get-pip.py 失败: {e}"))?;
            let mut gp_cmd = Command::new(&py_exe);
            gp_cmd.creation_flags(CREATE_NO_WINDOW);
            gp_cmd.arg(&get_pip_path).arg("--no-warn-script-location");
            if let Some(m) = pip_mirror.map(|s| s.trim()).filter(|s| !s.is_empty()) {
                gp_cmd.arg("-i").arg(m);
            }
            let out = gp_cmd
                .output()
                .await
                .map_err(|e| format!("执行 get-pip.py 失败: {e}"))?;
            let _ = std::fs::remove_file(&get_pip_path);
            if !out.status.success() {
                return Err(format!(
                    "初始化独立 Python pip 失败: {}",
                    String::from_utf8_lossy(&out.stderr).trim()
                ));
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        if !py_exe.exists() {
            let sys_py = find_python(app, None)
                .ok_or_else(|| "未检测到系统 python3，请先安装 Python 3.9+".to_string())?;
            let out = Command::new(&sys_py)
                .args(["-m", "venv"])
                .arg(&py_dir)
                .output()
                .await
                .map_err(|e| format!("创建独立 Python 虚拟环境失败: {e}"))?;
            if !out.status.success() {
                return Err(format!(
                    "创建独立 Python 虚拟环境失败: {}",
                    String::from_utf8_lossy(&out.stderr).trim()
                ));
            }
        }
    }

    // 安装 ONNX INT8 离线推理最小依赖集：onnxruntime + tokenizers + numpy
    let mut pip_cmd = Command::new(&py_exe);
    #[cfg(target_os = "windows")]
    pip_cmd.creation_flags(CREATE_NO_WINDOW);
    pip_cmd.args([
        "-m",
        "pip",
        "install",
        "--no-cache-dir",
        "--no-warn-script-location",
        "onnxruntime",
        "tokenizers",
        "numpy",
    ]);
    if let Some(m) = pip_mirror.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        pip_cmd.arg("-i").arg(m);
    }
    let out = pip_cmd
        .output()
        .await
        .map_err(|e| format!("安装 onnxruntime + tokenizers 失败: {e}"))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let stdout = String::from_utf8_lossy(&out.stdout);
        return Err(format!(
            "安装独立 Python ONNX 依赖失败：{} {}",
            stderr.trim(),
            stdout.trim()
        ));
    }

    Ok(py_exe)
}

pub async fn install_reaction_deps(
    app: &AppHandle,
    custom_model_dir: Option<&str>,
    custom_python: Option<&str>,
    pip_mirror: Option<&str>,
) -> Result<ReactionModelStatus, String> {
    // 若用户显式指定了自定义 Python，则在该解释器安装 ONNX 推理依赖；
    // 否则优先自动部署独立的 sidecar/python (Embeddable Python + onnxruntime + tokenizers + numpy)。
    if let Some(py) = custom_python.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let mut cmd = Command::new(py);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.args([
            "-m",
            "pip",
            "install",
            "--no-cache-dir",
            "onnxruntime",
            "tokenizers",
            "numpy",
        ]);
        if let Some(m) = pip_mirror.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            cmd.arg("-i").arg(m);
        }
        let out = cmd
            .output()
            .await
            .map_err(|e| format!("启动 pip 安装进程失败: {e}"))?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            let stdout = String::from_utf8_lossy(&out.stdout);
            return Err(format!("安装 Python 依赖失败：{} {}", stderr.trim(), stdout.trim()));
        }
    } else {
        ensure_embedded_python_with_onnx(app, pip_mirror).await?;
    }
    get_reaction_model_status(app, custom_model_dir, custom_python)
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

/// 下载进度事件名（前端监听此事件以显示进度条）
pub const PROGRESS_EVENT: &str = "download-progress";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    /// 组件标识："xtb" / "t5-int8"
    pub component: String,
    /// 已下载字节
    pub downloaded: u64,
    /// 总字节（服务端未提供时为 0）
    pub total: u64,
    /// 阶段："downloading" | "extracting" | "done" | "error"
    pub phase: String,
    /// 可选的错误消息
    pub error: Option<String>,
}

impl DownloadProgress {
    pub fn emit(&self, app: &AppHandle) {
        use tauri::Emitter;
        let _ = app.emit(PROGRESS_EVENT, self.clone());
    }
}

/// 带进度事件的流式下载。返回完整字节。
///
/// 相比 resp.bytes()（一次性读完全部内容、无任何反馈），这里逐块读取并
/// 通过 download-progress 事件上报，前端据此渲染进度条。192 MB 的模型
/// 下载期间用户不会再面对一个「像卡死」的按钮。
pub async fn download_with_progress(
    app: &AppHandle,
    url: &str,
    component: &str,
) -> Result<Vec<u8>, String> {
    use futures_util::StreamExt;

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(1800))
        .user_agent(format!("Carbene-Desktop/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("初始化下载客户端失败: {e}"))?;

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| {
            let msg = format!("请求下载失败 ({url}): {e}");
            DownloadProgress {
                component: component.to_string(),
                downloaded: 0,
                total: 0,
                phase: "error".into(),
                error: Some(msg.clone()),
            }
            .emit(app);
            msg
        })?;

    if !resp.status().is_success() {
        let msg = format!("下载失败，HTTP {}（可尝试填写镜像前缀）", resp.status());
        DownloadProgress {
            component: component.to_string(),
            downloaded: 0,
            total: 0,
            phase: "error".into(),
            error: Some(msg.clone()),
        }
        .emit(app);
        return Err(msg);
    }

    let total = resp.content_length().unwrap_or(0);
    let mut downloaded: u64 = 0;
    let mut buf: Vec<u8> = Vec::with_capacity(total as usize);
    let mut last_reported = 0u64;

    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("读取下载数据失败: {e}"))?;
        buf.extend_from_slice(&chunk);
        downloaded += chunk.len() as u64;

        // 每 256 KB 或完成时上报一次，避免事件风暴
        if downloaded - last_reported >= 256 * 1024 || downloaded == total {
            last_reported = downloaded;
            DownloadProgress {
                component: component.to_string(),
                downloaded,
                total,
                phase: "downloading".into(),
                error: None,
            }
            .emit(app);
        }
    }

    Ok(buf)
}

/// 下载预量化的 INT8 ONNX 模型包并解压到 model_dir。
///
/// 相比下载 PyTorch 权重（758 MB）再本地导出（需 torch/transformers 约 1.7 GB 依赖，
/// 导出约 60 秒），这里只需 192 MB 且仅依赖 onnxruntime（约 45 MB），
/// 解压即用，无需 Python 环境参与推理。
///
/// mirror_prefix 可填 GitHub 加速前缀（如 https://ghfast.top），留空用官方地址。
pub async fn download_int8_model(
    app: &AppHandle,
    custom_model_dir: Option<&str>,
    mirror_prefix: Option<&str>,
) -> Result<String, String> {
    let model_dir = resolve_model_dir(app, custom_model_dir)?;
    std::fs::create_dir_all(&model_dir).map_err(|e| format!("创建模型目录失败: {e}"))?;

    let download_url = match mirror_prefix.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(prefix) => format!(
            "{}/{}",
            prefix.trim_end_matches('/'),
            INT8_DOWNLOAD_URL
        ),
        None => INT8_DOWNLOAD_URL.to_string(),
    };

    let bytes = download_with_progress(app, &download_url, "t5-int8").await?;

    // 完整性校验：只对官方地址启用（镜像可能改写包内容）
    if mirror_prefix.is_none() && !INT8_SHA256.is_empty() {
        use sha2::{Digest, Sha256};
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let got = format!("{:x}", hasher.finalize());
        if got != INT8_SHA256 {
            return Err(format!(
                "模型包校验失败（期望 {INT8_SHA256}，实际 {got}）。可能下载不完整，请重试。"
            ));
        }
    }

    DownloadProgress {
        component: "t5-int8".into(),
        downloaded: bytes.len() as u64,
        total: bytes.len() as u64,
        phase: "extracting".into(),
        error: None,
    }
    .emit(app);

    let archive_path = model_dir.join(INT8_ASSET_NAME);
    std::fs::write(&archive_path, &bytes).map_err(|e| format!("写入模型包失败: {e}"))?;

    // 解压到 model_dir（zip 内是平铺的 7 个文件，无顶层目录）
    #[cfg(target_os = "windows")]
    let extract_res = {
        let mut cmd = Command::new("powershell");
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.args([
            "-NoProfile",
            "-Command",
            &format!(
                "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
                archive_path.to_string_lossy().replace('\u{27}', "\u{27}\u{27}"),
                model_dir.to_string_lossy().replace('\u{27}', "\u{27}\u{27}")
            ),
        ])
        .output()
        .await
    };

    #[cfg(not(target_os = "windows"))]
    let extract_res = Command::new("unzip")
        .args([
            "-o",
            &archive_path.to_string_lossy(),
            "-d",
            &model_dir.to_string_lossy(),
        ])
        .output()
        .await;

    let _ = std::fs::remove_file(&archive_path);

    let out = extract_res.map_err(|e| format!("解压模型包失败: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "解压 INT8 模型包失败: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    // 解压后确认关键文件到位
    let enc = model_dir.join("encoder_model_int8.onnx");
    let dec = model_dir.join("decoder_model_int8.onnx");
    if !enc.exists() || !dec.exists() {
        return Err(format!(
            "解压完成但未找到 INT8 权重（encoder/decoder），目录: {}",
            model_dir.display()
        ));
    }

    // 检查是否已具备可用的 Python + onnxruntime + tokenizers；若缺失则自动部署独立 Embeddable Python
    let needs_embedded_py = match (find_python(app, None), ensure_sidecar_script(app)) {
        (Some(py), Some(sc)) => {
            let (_, _, onnx_ready) = probe_python_deps(&py, &sc, Some(&model_dir));
            !onnx_ready
        }
        _ => true,
    };
    if needs_embedded_py {
        DownloadProgress {
            component: "t5-int8".into(),
            downloaded: bytes.len() as u64,
            total: bytes.len() as u64,
            phase: "installing-python".into(),
            error: None,
        }
        .emit(app);
        ensure_embedded_python_with_onnx(app, None).await?;
    }

    DownloadProgress {
        component: "t5-int8".into(),
        downloaded: bytes.len() as u64,
        total: bytes.len() as u64,
        phase: "done".into(),
        error: None,
    }
    .emit(app);

    Ok(model_dir.to_string_lossy().to_string())
}

/// 把本地 PyTorch 模型导出为 ONNX INT8 量化格式，用于 CPU 快速推理。
///
/// 实测收益：体积 758 MB → 192 MB，单次推理 1.91 s → 0.33 s，Top-1 输出一致。
pub async fn export_reaction_model_onnx(
    app: &AppHandle,
    custom_model_dir: Option<&str>,
    custom_python: Option<&str>,
) -> Result<String, String> {
    let status = get_reaction_model_status(app, custom_model_dir, custom_python)?;
    let python = status.python_path.ok_or_else(|| {
        "未检测到 Python 环境，请先安装 Python 3.9+ 与 transformers/torch".to_string()
    })?;
    let script = status
        .script_path
        .ok_or_else(|| "未找到 scripts/rxn_sidecar.py".to_string())?;

    if !has_model_weights(&resolve_model_dir(app, custom_model_dir)?) && !status.installed {
        return Err("请先下载 ReactionT5 模型权重，再导出 ONNX".to_string());
    }

    let model_dir = resolve_model_dir(app, custom_model_dir)?;
    let onnx_dir = model_dir.with_file_name(format!(
        "{}-onnx",
        model_dir
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "reactiont5".to_string())
    ));
    std::fs::create_dir_all(&onnx_dir).map_err(|e| format!("创建 ONNX 目录失败: {e}"))?;

    let mut cmd = Command::new(&python);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.arg(&script)
        .arg("--export-onnx")
        .arg("--model-dir")
        .arg(&onnx_dir)
        .env("CARBENE_SOURCE_MODEL_DIR", &model_dir);

    let out = cmd
        .output()
        .await
        .map_err(|e| format!("启动 ONNX 导出进程失败: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let stdout = String::from_utf8_lossy(&out.stdout);
        return Err(format!(
            "ONNX INT8 导出失败：{} {}",
            stderr.trim(),
            stdout.trim()
        ));
    }

    Ok(onnx_dir.to_string_lossy().to_string())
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

    let reagent_arg = if reagent_smiles.trim().is_empty() {
        " "
    } else {
        reagent_smiles
    };

    let start = std::time::Instant::now();
    let mut cmd = Command::new(&python);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd
        .arg(&script)
        .arg("--predict")
        .arg("--model-dir")
        .arg(&status.model_dir)
        .arg(format!("--reactant={reactant_smiles}"))
        .arg(format!("--reagent={reagent_arg}"))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_rxn_sidecar_is_present() {
        assert!(!EMBEDDED_RXN_SIDECAR.trim().is_empty());
        assert!(EMBEDDED_RXN_SIDECAR.contains("def check_deps"));
        assert!(EMBEDDED_RXN_SIDECAR.contains("def do_predict"));
    }

    #[test]
    fn int8_onnx_weights_and_pair_are_recognized() {
        let unique = format!(
            "carbene-rxn-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(unique);
        let onnx_dir = dir.join("ReactionT5v2-forward-onnx");
        std::fs::create_dir_all(&onnx_dir).unwrap();
        std::fs::write(onnx_dir.join("config.json"), b"{}").unwrap();
        std::fs::write(onnx_dir.join("encoder_model_int8.onnx"), b"enc").unwrap();
        std::fs::write(onnx_dir.join("decoder_model_int8.onnx"), b"dec").unwrap();

        assert!(has_onnx_pair(&onnx_dir));
        assert!(has_model_weights(&onnx_dir));
        let base_dir = dir.join("ReactionT5v2-forward");
        assert_eq!(resolve_effective_model_dir(&base_dir, false), onnx_dir);
        assert_eq!(resolve_effective_model_dir(&base_dir, true), base_dir);

        // 验证 <exe_dir>/sidecar 优先级高于 <data_root>
        let exe_dir = dir.join("app_exe");
        let sidecar_model = exe_dir.join("sidecar").join("models").join("ReactionT5v2-forward");
        std::fs::create_dir_all(&sidecar_model).unwrap();
        std::fs::write(sidecar_model.join("config.json"), b"{}").unwrap();
        std::fs::write(sidecar_model.join("encoder_model_int8.onnx"), b"enc").unwrap();
        std::fs::write(sidecar_model.join("decoder_model_int8.onnx"), b"dec").unwrap();
        let data_root = dir.join("appdata");
        assert_eq!(
            resolve_model_dir_from(Some(&exe_dir), &data_root, None),
            sidecar_model
        );

        let py_cands = embedded_python_candidates(Some(&exe_dir), Some(&data_root));
        assert!(py_cands[0].starts_with(&exe_dir));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
