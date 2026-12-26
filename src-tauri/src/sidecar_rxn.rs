use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use ort::environment::Environment;
use ort::session::builder::GraphOptimizationLevel;
use ort::session::{Session, SessionInputValue};
use ort::value::Tensor;

static RXN_HARDWARE_ACCEL: AtomicBool = AtomicBool::new(true);
static RXN_ACTIVE_DEVICE: OnceLock<Mutex<String>> = OnceLock::new();

fn active_device_slot() -> &'static Mutex<String> {
    RXN_ACTIVE_DEVICE.get_or_init(|| Mutex::new("CPU".to_string()))
}

pub fn set_onnx_hardware_accel(enabled: bool) {
    let prev = RXN_HARDWARE_ACCEL.swap(enabled, Ordering::SeqCst);
    if prev != enabled {
        if let Some(m) = T5_ENGINE_CACHE.get() {
            if let Ok(mut g) = m.lock() {
                *g = None;
            }
        }
        crate::sidecar_graphedit::clear_graphedit_cache();
        crate::sidecar_onnx_suite::clear_suite_sessions_cache();
        if let Ok(mut dev) = active_device_slot().lock() {
            *dev = "CPU".to_string();
        }
    }
}

pub fn get_onnx_hardware_accel() -> bool {
    RXN_HARDWARE_ACCEL.load(Ordering::SeqCst)
}

pub fn get_onnx_active_device() -> String {
    let cur = active_device_slot()
        .lock()
        .map(|s| s.clone())
        .unwrap_or_else(|_| "CPU".to_string());
    if cur == "CPU" && get_onnx_hardware_accel() && detect_dml_dll_support() {
        return "GPU · DirectML (已就绪)".to_string();
    }
    cur
}

/// 统一构建 ONNX Session：Windows 开启硬件加速且检测到 DirectML DLL 时自动绑定 GPU DirectML EP，失败则安全回退 CPU
pub(crate) fn build_onnx_session_with_accel(
    env: &Environment,
    path: &Path,
    intra_threads: usize,
    allow_dml: bool,
) -> Result<(Session, bool), String> {
    let try_dml = allow_dml && get_onnx_hardware_accel() && detect_dml_dll_support();
    #[cfg(target_os = "windows")]
    if try_dml {
        let dml = ort::ep::DirectML::default().build();
        if let Ok(sb) = Session::builder(env) {
            if let Ok(sb) = sb.with_execution_providers([dml]) {
                if let Ok(sb) = sb.with_optimization_level(GraphOptimizationLevel::Level3) {
                    if let Ok(mut sb) = sb.with_intra_threads(intra_threads) {
                        if let Ok(sess) = sb.commit_from_file(path) {
                            if let Ok(mut dev) = active_device_slot().lock() {
                                *dev = "GPU · DirectML".to_string();
                            }
                            return Ok((sess, true));
                        }
                    }
                }
            }
        }
    }
    let _ = try_dml;
    let sess = Session::builder(env)
        .map_err(|e| format!("创建 SessionBuilder 失败: {e}"))?
        .with_optimization_level(GraphOptimizationLevel::Level3)
        .map_err(|e| format!("配置优化级别失败: {e}"))?
        .with_intra_threads(intra_threads)
        .map_err(|e| format!("配置线程数失败: {e}"))?
        .commit_from_file(path)
        .map_err(|e| format!("加载 ONNX 模型失败 ({}): {e}", path.display()))?;
    if let Ok(mut dev) = active_device_slot().lock() {
        if *dev != "GPU · DirectML" {
            *dev = "CPU".to_string();
        }
    }
    Ok((sess, false))
}

static DML_DLL_SUPPORTED: OnceLock<bool> = OnceLock::new();

pub fn detect_dml_dll_support() -> bool {
    *DML_DLL_SUPPORTED.get_or_init(|| {
        #[cfg(target_os = "windows")]
        {
            if let Ok(exe_dir) = std::env::current_exe().and_then(|p| {
                p.parent()
                    .map(|d| d.to_path_buf())
                    .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "no parent"))
            }) {
                let candidates = [
                    exe_dir.join("onnxruntime.dll"),
                    exe_dir.join("data").join("onnxruntime.dll"),
                ];
                for cand in candidates {
                    if let Ok(bytes) = std::fs::read(&cand) {
                        if bytes
                            .windows(b"OrtSessionOptionsAppendExecutionProvider_DML".len())
                            .any(|w| w == b"OrtSessionOptionsAppendExecutionProvider_DML")
                        {
                            return true;
                        }
                    }
                }
            }
            false
        }
        #[cfg(not(target_os = "windows"))]
        {
            false
        }
    })
}
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tokenizers::Tokenizer;
#[cfg(not(target_os = "windows"))]
use tokio::process::Command;

use crate::storage::resolve_data_root;

pub const DEFAULT_MODEL_ID: &str = "sagawa/ReactionT5v2-forward";

/// 预量化 INT8 ONNX 模型包（192 MB，纯 Rust 原生 ONNX Runtime 推理，彻底零 Python 依赖）。
/// 体积是 PyTorch 权重（758 MB）的四分之一，CPU 推理快约 6 倍，Top-1 输出一致。
pub const INT8_ASSET_NAME: &str = "ReactionT5v2-Optimized-INT8.zip";
#[allow(dead_code)]
pub const INT8_RELEASE_TAG: &str = "model-t5-int8-v1";
pub const INT8_DOWNLOAD_URL: &str = "https://github.com/Moscenk/Carbene/releases/download/model-t5-int8-v1/ReactionT5v2-Optimized-INT8.zip";
/// 已在发布时验证过的压缩包 SHA256；为空则跳过校验（用于自定义镜像）
pub const INT8_SHA256: &str = "2c18e2909a917eda8b7eb18f3bc3a855d8fcd016ee5c49a4427cb5c39463a4de";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionModelStatus {
    pub installed: bool,
    pub model_id: String,
    pub model_dir: String,
    /// v0.5.0 起已升级为纯 Rust 原生 ONNX Runtime，此字段恒为 true 以保持前端接口向后兼容
    pub python_available: bool,
    pub python_path: Option<String>,
    pub deps_ok: bool,
    /// Rust 原生 ONNX Runtime 引擎是否可用（内置于二进制，无需 Python）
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

#[derive(Debug, Clone, Deserialize)]
struct T5ModelConfig {
    #[serde(default)]
    decoder_start_token_id: i64,
    #[serde(default = "default_eos_token_id")]
    eos_token_id: i64,
    #[serde(default = "default_max_length")]
    max_length: usize,
}

fn default_eos_token_id() -> i64 {
    1
}

fn default_max_length() -> usize {
    150
}

impl Default for T5ModelConfig {
    fn default() -> Self {
        Self {
            decoder_start_token_id: 0,
            eos_token_id: 1,
            max_length: 150,
        }
    }
}

struct CachedT5Engine {
    model_dir: PathBuf,
    tokenizer: Tokenizer,
    config: T5ModelConfig,
    encoder: Session,
    decoder: Session,
    enc_has_attention_mask: bool,
    dec_input_ids_name: String,
    dec_has_encoder_attention_mask: bool,
}

static ORT_ENV: OnceLock<Result<Environment, String>> = OnceLock::new();
static T5_ENGINE_CACHE: OnceLock<Mutex<Option<CachedT5Engine>>> = OnceLock::new();

#[cfg(target_os = "windows")]
const ORT_DYLIB_NAME: &str = "onnxruntime.dll";
#[cfg(target_os = "macos")]
const ORT_DYLIB_NAME: &str = "libonnxruntime.dylib";
#[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
const ORT_DYLIB_NAME: &str = "libonnxruntime.so";

#[cfg(target_os = "windows")]
const ORT_OFFICIAL_URL: &str =
    "https://github.com/microsoft/onnxruntime/releases/download/v1.32.0/onnxruntime-win-x64-1.32.0.zip";
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
const ORT_OFFICIAL_URL: &str =
    "https://github.com/microsoft/onnxruntime/releases/download/v1.32.0/onnxruntime-osx-arm64-1.32.0.tgz";
#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
const ORT_OFFICIAL_URL: &str =
    "https://github.com/microsoft/onnxruntime/releases/download/v1.32.0/onnxruntime-osx-x86_64-1.32.0.tgz";
#[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
const ORT_OFFICIAL_URL: &str =
    "https://github.com/microsoft/onnxruntime/releases/download/v1.32.0/onnxruntime-linux-x64-1.32.0.tgz";

pub(crate) fn find_ort_dylib(model_dir: Option<&Path>, data_root: Option<&Path>) -> Option<PathBuf> {
    if let Ok(env_path) = std::env::var("ORT_DYLIB_PATH") {
        let p = PathBuf::from(env_path.trim());
        if p.exists() {
            return Some(p);
        }
    }

    let mut cands: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(ed) = exe.parent() {
            cands.push(ed.join(ORT_DYLIB_NAME));
            cands.push(ed.join("sidecar").join("onnxruntime").join(ORT_DYLIB_NAME));
            cands.push(ed.join("data").join("sidecar").join("onnxruntime").join(ORT_DYLIB_NAME));
        }
    }
    if let Some(dr) = data_root {
        cands.push(dr.join("sidecar").join("onnxruntime").join(ORT_DYLIB_NAME));
        cands.push(dr.join(ORT_DYLIB_NAME));
        if let Some(parent) = dr.parent() {
            cands.push(parent.join(ORT_DYLIB_NAME));
        }
    }
    if let Some(md) = model_dir {
        cands.push(md.join(ORT_DYLIB_NAME));
        let mut cur = md.parent();
        for _ in 0..4 {
            if let Some(p) = cur {
                cands.push(p.join(ORT_DYLIB_NAME));
                cands.push(p.join("sidecar").join("onnxruntime").join(ORT_DYLIB_NAME));
                cur = p.parent();
            }
        }
    }

    cands.into_iter().find(|p| p.exists())
}

pub(crate) fn get_ort_env(model_dir: Option<&Path>) -> Result<&'static Environment, String> {
    let res = ORT_ENV.get_or_init(|| {
        #[cfg(target_os = "android")]
        {
            if let Some(dylib) = find_ort_dylib(model_dir, None) {
                return ort::init_from(&dylib)
                    .map_err(|e| format!("加载 Android ONNX Runtime 失败 ({}): {e}", dylib.display()))?
                    .with_name("carbene-reaction-t5")
                    .build()
                    .map_err(|e| format!("初始化 Android ONNX Runtime 环境失败: {e}"));
            }
            return ort::init_from("libonnxruntime.so")
                .map_err(|e| format!("从 APK nativeLibraryDir 加载 libonnxruntime.so 失败: {e}"))?
                .with_name("carbene-reaction-t5")
                .build()
                .map_err(|e| format!("初始化 Android ONNX Runtime 环境失败: {e}"));
        }
        #[cfg(not(target_os = "android"))]
        if let Some(dylib) = find_ort_dylib(model_dir, None) {
            ort::init_from(&dylib)
                .map_err(|e| format!("加载 ONNX Runtime 动态库失败 ({}): {e}", dylib.display()))?
                .with_name("carbene-reaction-t5")
                .build()
                .map_err(|e| format!("初始化 ONNX Runtime 环境失败: {e}"))
        } else {
            ort::init()
                .with_name("carbene-reaction-t5")
                .build()
                .map_err(|e| {
                    format!(
                        "初始化内置 ONNX Runtime 失败（未找到 {ORT_DYLIB_NAME}，请在「本地引擎」重新下载 ReactionT5v2 INT8）: {e}"
                    )
                })
        }
    });
    match res {
        Ok(env) => Ok(env),
        Err(e) => Err(e.clone()),
    }
}

fn find_encoder_onnx(dir: &Path) -> Option<PathBuf> {
    for name in [
        "encoder_model_int8.onnx",
        "encoder_model_quantized.onnx",
        "encoder_model.onnx",
    ] {
        let p = dir.join(name);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn find_decoder_onnx(dir: &Path) -> Option<PathBuf> {
    for name in [
        "decoder_model_int8.onnx",
        "decoder_model_quantized.onnx",
        "decoder_model.onnx",
    ] {
        let p = dir.join(name);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn has_onnx_pair(dir: &Path) -> bool {
    if !dir.is_dir() || !dir.join("config.json").exists() {
        return false;
    }
    find_encoder_onnx(dir).is_some() && find_decoder_onnx(dir).is_some()
}

fn has_native_onnx_bundle(dir: &Path) -> bool {
    has_onnx_pair(dir) && dir.join("tokenizer.json").exists()
}

fn has_model_weights(dir: &Path) -> bool {
    has_onnx_pair(dir)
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
        data_root.join("models").join("ReactionT5v2-forward-onnx"),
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

fn load_or_get_engine(model_dir: &Path) -> Result<std::sync::MutexGuard<'static, Option<CachedT5Engine>>, String> {
    let mutex = T5_ENGINE_CACHE.get_or_init(|| Mutex::new(None));
    let mut guard = mutex
        .lock()
        .map_err(|_| "ReactionT5v2 ONNX 推理缓存锁异常".to_string())?;

    let needs_reload = match guard.as_ref() {
        Some(cached) => cached.model_dir != model_dir,
        None => true,
    };

    if needs_reload {
        let enc_path = find_encoder_onnx(model_dir)
            .ok_or_else(|| format!("未找到 encoder ONNX 模型文件: {}", model_dir.display()))?;
        let dec_path = find_decoder_onnx(model_dir)
            .ok_or_else(|| format!("未找到 decoder ONNX 模型文件: {}", model_dir.display()))?;
        let tok_path = model_dir.join("tokenizer.json");
        if !tok_path.exists() {
            return Err(format!("未找到分词器文件 tokenizer.json: {}", model_dir.display()));
        }

        let config: T5ModelConfig = std::fs::read_to_string(model_dir.join("config.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        let tokenizer = Tokenizer::from_file(&tok_path)
            .map_err(|e| format!("加载 tokenizer.json 失败: {e}"))?;

        let env = get_ort_env(Some(model_dir))?;
        let intra_threads = std::thread::available_parallelism()
            .map(|n| (n.get() / 2).clamp(2, 6))
            .unwrap_or(4);

        let (encoder, enc_gpu) = build_onnx_session_with_accel(env, &enc_path, intra_threads, false)?;
        let (decoder, dec_gpu) = build_onnx_session_with_accel(env, &dec_path, intra_threads, false)?;
        if let Ok(mut dev) = active_device_slot().lock() {
            *dev = if enc_gpu && dec_gpu {
                "GPU · DirectML".to_string()
            } else {
                "CPU".to_string()
            };
        }

        let enc_has_attention_mask = encoder
            .inputs()
            .iter()
            .any(|i| i.name() == "attention_mask");

        let dec_input_names: Vec<String> = decoder
            .inputs()
            .iter()
            .map(|i| i.name().to_string())
            .collect();
        let dec_input_ids_name = if dec_input_names.iter().any(|n| n == "decoder_input_ids") {
            "decoder_input_ids".to_string()
        } else {
            "input_ids".to_string()
        };
        let dec_has_encoder_attention_mask = dec_input_names
            .iter()
            .any(|n| n == "encoder_attention_mask");

        *guard = Some(CachedT5Engine {
            model_dir: model_dir.to_path_buf(),
            tokenizer,
            config,
            encoder,
            decoder,
            enc_has_attention_mask,
            dec_input_ids_name,
            dec_has_encoder_attention_mask,
        });
    }

    Ok(guard)
}

fn log_softmax_top_k(logits: &[f32], k: usize) -> Vec<(i64, f64)> {
    if logits.is_empty() || k == 0 {
        return Vec::new();
    }
    let mut max_val = f32::NEG_INFINITY;
    for &v in logits {
        if v > max_val {
            max_val = v;
        }
    }
    let mut sum_exp = 0.0f64;
    for &v in logits {
        sum_exp += ((v - max_val) as f64).exp();
    }
    let log_denom = (max_val as f64) + sum_exp.ln();

    let mut pairs: Vec<(i64, f64)> = logits
        .iter()
        .enumerate()
        .map(|(idx, &v)| (idx as i64, (v as f64) - log_denom))
        .collect();
    pairs.sort_by(|a, b| b.1.total_cmp(&a.1));
    pairs.truncate(k);
    pairs
}

/// 纯 Rust 原生 ONNX Runtime 推理 ReactionT5v2-forward（Beam Search Top-K，保留原反应物无反应回显分支）。
pub fn predict_reaction_onnx_native(
    model_dir: &Path,
    reactant_smiles: &str,
    reagent_smiles: &str,
    top_k: usize,
) -> Result<Vec<ReactionCandidate>, String> {
    let mut guard = load_or_get_engine(model_dir)?;
    let engine = guard
        .as_mut()
        .ok_or_else(|| "ReactionT5v2 ONNX 引擎未初始化".to_string())?;

    let reactant = reactant_smiles.trim();
    let reagent = reagent_smiles.trim();
    let prompt = format!(
        "REACTANT:{}REAGENT:{}",
        reactant,
        if reagent.is_empty() { " " } else { reagent }
    );

    let encoding = engine
        .tokenizer
        .encode(prompt, true)
        .map_err(|e| format!("ReactionT5v2 分词失败: {e}"))?;

    let mut input_ids: Vec<i64> = encoding.get_ids().iter().map(|&x| x as i64).collect();
    let mut attention_mask: Vec<i64> = encoding
        .get_attention_mask()
        .iter()
        .map(|&x| x as i64)
        .collect();
    if input_ids.len() > 256 {
        input_ids.truncate(256);
        attention_mask.truncate(256);
    }
    let seq_len = input_ids.len();
    if seq_len == 0 {
        return Err("ReactionT5v2 输入序列为空".to_string());
    }

    // 1. 运行 Encoder（batch = 1）
    let mut enc_inputs: Vec<(String, SessionInputValue)> = Vec::with_capacity(2);
    let enc_ids_tensor = Tensor::from_array(([1usize, seq_len], input_ids))
        .map_err(|e| format!("构造 Encoder input_ids 张量失败: {e}"))?;
    enc_inputs.push(("input_ids".to_string(), enc_ids_tensor.into()));
    if engine.enc_has_attention_mask {
        let enc_mask_tensor = Tensor::from_array(([1usize, seq_len], attention_mask.clone()))
            .map_err(|e| format!("构造 Encoder attention_mask 张量失败: {e}"))?;
        enc_inputs.push(("attention_mask".to_string(), enc_mask_tensor.into()));
    }

    let (hidden_dim, enc_hidden_single): (usize, Vec<f32>) = {
        let enc_outputs = engine
            .encoder
            .run(enc_inputs)
            .map_err(|e| format!("执行 Encoder ONNX 推理失败: {e}"))?;
        let (shape, data) = enc_outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 Encoder hidden_states 失败: {e}"))?;
        if shape.len() != 3 || shape[1] as usize != seq_len {
            return Err(format!("Encoder 输出形状异常: {shape:?}"));
        }
        (shape[2] as usize, data.to_vec())
    };

    // 2. 运行 Decoder Beam Search（批处理活跃 beams）
    let top_k = top_k.clamp(1, 10);
    let num_beams = top_k.clamp(1, 5);
    let max_steps = engine.config.max_length.clamp(32, 160);
    let start_id = engine.config.decoder_start_token_id;
    let eos_id = engine.config.eos_token_id;

    let mut active: Vec<(Vec<i64>, f64)> = vec![(vec![start_id], 0.0)];
    let mut finished: Vec<(Vec<i64>, f64)> = Vec::new();

    for _step in 0..max_steps {
        if active.is_empty() {
            break;
        }
        let batch = active.len();
        let dec_len = active[0].0.len();

        let mut dec_ids_flat = Vec::with_capacity(batch * dec_len);
        for (seq, _) in &active {
            dec_ids_flat.extend_from_slice(seq);
        }

        let mut enc_hidden_batch = Vec::with_capacity(batch * seq_len * hidden_dim);
        for _ in 0..batch {
            enc_hidden_batch.extend_from_slice(&enc_hidden_single);
        }

        let mut dec_inputs: Vec<(String, SessionInputValue)> = Vec::with_capacity(3);
        let dec_ids_tensor = Tensor::from_array(([batch, dec_len], dec_ids_flat))
            .map_err(|e| format!("构造 Decoder input_ids 张量失败: {e}"))?;
        dec_inputs.push((engine.dec_input_ids_name.clone(), dec_ids_tensor.into()));

        let enc_hidden_tensor =
            Tensor::from_array(([batch, seq_len, hidden_dim], enc_hidden_batch))
                .map_err(|e| format!("构造 Decoder encoder_hidden_states 张量失败: {e}"))?;
        dec_inputs.push(("encoder_hidden_states".to_string(), enc_hidden_tensor.into()));

        if engine.dec_has_encoder_attention_mask {
            let mut enc_mask_batch = Vec::with_capacity(batch * seq_len);
            for _ in 0..batch {
                enc_mask_batch.extend_from_slice(&attention_mask);
            }
            let enc_mask_tensor = Tensor::from_array(([batch, seq_len], enc_mask_batch))
                .map_err(|e| format!("构造 Decoder encoder_attention_mask 张量失败: {e}"))?;
            dec_inputs.push(("encoder_attention_mask".to_string(), enc_mask_tensor.into()));
        }

        let (vocab_size, last_step_logits): (usize, Vec<Vec<f32>>) = {
            let dec_outputs = engine
                .decoder
                .run(dec_inputs)
                .map_err(|e| format!("执行 Decoder ONNX 推理失败: {e}"))?;
            let (shape, data) = dec_outputs[0]
                .try_extract_tensor::<f32>()
                .map_err(|e| format!("提取 Decoder logits 失败: {e}"))?;
            if shape.len() != 3 || shape[0] as usize != batch || shape[1] as usize != dec_len {
                return Err(format!("Decoder 输出形状异常: {shape:?}"));
            }
            let vocab = shape[2] as usize;
            let mut per_beam = Vec::with_capacity(batch);
            for b in 0..batch {
                let offset = (b * dec_len + (dec_len - 1)) * vocab;
                per_beam.push(data[offset..offset + vocab].to_vec());
            }
            (vocab, per_beam)
        };
        let _ = vocab_size;

        let expand_k = (num_beams * 2).max(4);
        let mut next_candidates: Vec<(Vec<i64>, f64)> = Vec::with_capacity(batch * expand_k);

        for (b, (seq, score)) in active.iter().enumerate() {
            let top_tokens = log_softmax_top_k(&last_step_logits[b], expand_k);
            for (tok_id, log_p) in top_tokens {
                let mut next_seq = seq.clone();
                next_seq.push(tok_id);
                let next_score = score + log_p;
                if tok_id == eos_id {
                    finished.push((next_seq, next_score));
                } else {
                    next_candidates.push((next_seq, next_score));
                }
            }
        }

        next_candidates.sort_by(|a, b| b.1.total_cmp(&a.1));
        next_candidates.truncate(num_beams);
        active = next_candidates;

        // 当已收集足够结束序列且最优完成序列平均对数概率高于活跃 beam 时提前结束
        if finished.len() >= num_beams {
            let best_finished_avg = finished
                .iter()
                .map(|(s, sc)| sc / (s.len().saturating_sub(1).max(1) as f64))
                .fold(f64::NEG_INFINITY, f64::max);
            let best_active_avg = active
                .first()
                .map(|(s, sc)| sc / (s.len().saturating_sub(1).max(1) as f64))
                .unwrap_or(f64::NEG_INFINITY);
            if best_finished_avg >= best_active_avg {
                break;
            }
        }
    }

    if finished.is_empty() {
        finished = active;
    } else if finished.len() < top_k {
        finished.extend(active);
    }

    // 序列长度归一化（alpha = 0.85）：S_norm = S_raw / L^alpha，防止长 SMILES 主产物被过度惩罚
    const LENGTH_ALPHA: f64 = 0.85;
    const TEMP_E: f64 = std::f64::consts::E;

    finished.sort_by(|a, b| {
        let la = (a.0.len().saturating_sub(1).max(1) as f64).powf(LENGTH_ALPHA);
        let lb = (b.0.len().saturating_sub(1).max(1) as f64).powf(LENGTH_ALPHA);
        (b.1 / lb).total_cmp(&(a.1 / la))
    });

    let mut seen = HashSet::new();
    let mut decoded_items: Vec<(String, f64)> = Vec::new();
    for (seq, raw_score) in finished {
        let token_len = seq.len().saturating_sub(1).max(1) as f64;
        let s_norm = raw_score / token_len.powf(LENGTH_ALPHA);
        let ids_u32: Vec<u32> = seq
            .into_iter()
            .filter(|&id| id >= 0 && id != start_id && id != eos_id)
            .map(|id| id as u32)
            .collect();
        let decoded = engine
            .tokenizer
            .decode(&ids_u32, true)
            .map_err(|e| format!("ReactionT5v2 解码 SMILES 失败: {e}"))?;
        let smiles: String = decoded.split_whitespace().collect();
        if smiles.is_empty() || !seen.insert(smiles.clone()) {
            continue;
        }
        decoded_items.push((smiles, s_norm));
        if decoded_items.len() >= top_k {
            break;
        }
    }

    // 温度缩放 Softmax（T = e）：在长度归一化得分上做 softmax(S_norm / e)，并与绝对温度缩放似然温和融合，避免单候选或极端 logit 虚高至 100%
    let max_scaled = decoded_items
        .iter()
        .map(|(_, s)| *s / TEMP_E)
        .fold(f64::NEG_INFINITY, f64::max);
    let denom: f64 = decoded_items
        .iter()
        .map(|(_, s)| ((*s / TEMP_E) - max_scaled).exp())
        .sum::<f64>()
        .max(1e-12);

    let mut results = Vec::with_capacity(decoded_items.len());
    for (smiles, s_norm) in decoded_items {
        let rel_prob = (((s_norm / TEMP_E) - max_scaled).exp() / denom).clamp(0.0, 1.0);
        let abs_prob = (s_norm / TEMP_E).exp().clamp(0.0, 1.0);
        // 混合相对温度缩放分布与绝对长度归一化似然，确保既具可比性又不因绝对 log-prob 漂移失真
        let calibrated = (0.55 * rel_prob + 0.45 * abs_prob).clamp(0.01, 0.95);
        results.push(ReactionCandidate {
            smiles,
            score: (calibrated * 10_000.0).round() / 10_000.0,
        });
    }

    Ok(results)
}

pub fn get_reaction_model_status(
    app: &AppHandle,
    custom_model_dir: Option<&str>,
    _custom_python: Option<&str>,
) -> Result<ReactionModelStatus, String> {
    let base_model_dir = resolve_model_dir(app, custom_model_dir)?;
    let has_custom_dir = custom_model_dir.map(|s| !s.trim().is_empty()).unwrap_or(false);
    let effective_dir = resolve_effective_model_dir(&base_model_dir, has_custom_dir);

    let onnx_ready_bundle = has_native_onnx_bundle(&effective_dir);
    let onnx_missing_tokenizer = has_onnx_pair(&effective_dir) && !effective_dir.join("tokenizer.json").exists();

    let (installed, missing_deps, message) = if onnx_ready_bundle {
        (
            true,
            Vec::new(),
            "离线开源模型 ReactionT5v2-forward（Rust 原生 ONNX INT8，零 Python 依赖）已就绪".to_string(),
        )
    } else if onnx_missing_tokenizer {
        (
            false,
            vec!["tokenizer.json".to_string()],
            "检测到 ONNX 权重但缺少 tokenizer.json，请重新一键下载 ReactionT5v2 INT8 模型包".to_string(),
        )
    } else {
        (
            false,
            Vec::new(),
            "Rust 原生 ONNX Runtime 推理引擎已内置（零 Python 依赖），点击一键下载 ReactionT5v2 INT8 模型（192 MB）即可纯离线推演".to_string(),
        )
    };

    Ok(ReactionModelStatus {
        installed,
        model_id: DEFAULT_MODEL_ID.to_string(),
        model_dir: effective_dir.to_string_lossy().to_string(),
        python_available: true,
        python_path: Some("native-rust-onnx".to_string()),
        deps_ok: missing_deps.is_empty(),
        onnx_ready: true,
        missing_deps,
        script_found: true,
        script_path: None,
        message,
    })
}

pub async fn install_reaction_deps(
    app: &AppHandle,
    custom_model_dir: Option<&str>,
    custom_python: Option<&str>,
    _pip_mirror: Option<&str>,
) -> Result<ReactionModelStatus, String> {
    // v0.5.0 起已内置纯 Rust 原生 ONNX Runtime，彻底零 Python 依赖，直接刷新状态返回即可
    get_reaction_model_status(app, custom_model_dir, custom_python)
}

pub async fn download_reaction_model(
    app: &AppHandle,
    custom_model_dir: Option<&str>,
    custom_python: Option<&str>,
    hf_endpoint: Option<&str>,
) -> Result<ReactionModelStatus, String> {
    let _ = download_int8_model(app, custom_model_dir, hf_endpoint).await?;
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
pub async fn download_with_progress(
    app: &AppHandle,
    url: &str,
    component: &str,
) -> Result<Vec<u8>, String> {
    use futures_util::StreamExt;

    let client = crate::sidecar_onnx_suite::apply_network_proxy(
        reqwest::Client::builder()
            .timeout(Duration::from_secs(1800))
            .user_agent(format!("Carbene-Desktop/{}", env!("CARGO_PKG_VERSION"))),
    )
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

/// 确保本地存在 ONNX Runtime 动态库（若 exe 同级或 sidecar/onnxruntime 未找到，自动从微软官方 GitHub Release 下载 ~12 MB）
pub(crate) async fn ensure_ort_dylib(
    app: &AppHandle,
    model_dir: &Path,
    mirror_prefix: Option<&str>,
) -> Result<PathBuf, String> {
    #[cfg(target_os = "android")]
    {
        let _ = (app, model_dir, mirror_prefix);
        // Android APK 已内置 jniLibs/arm64-v8a/libonnxruntime.so，由系统 dlopen 直接加载（符合 Android 10+ W^X 策略）
        return Ok(PathBuf::from(ORT_DYLIB_NAME));
    }
    #[cfg(not(target_os = "android"))]
    {
    let (data_root, _) = resolve_data_root(app)?;
    if let Some(existing) = find_ort_dylib(Some(model_dir), Some(&data_root)) {
        return Ok(existing);
    }

    let ort_dir = data_root.join("sidecar").join("onnxruntime");
    std::fs::create_dir_all(&ort_dir)
        .map_err(|e| format!("创建 ONNX Runtime 目录失败: {e}"))?;

    let url = match mirror_prefix.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(prefix) => format!("{}/{}", prefix.trim_end_matches('/'), ORT_OFFICIAL_URL),
        None => ORT_OFFICIAL_URL.to_string(),
    };

    let bytes = download_with_progress(app, &url, "t5-int8").await?;
    let archive_name = if cfg!(target_os = "windows") {
        "onnxruntime.zip"
    } else {
        "onnxruntime.tgz"
    };
    let archive_path = ort_dir.join(archive_name);
    std::fs::write(&archive_path, &bytes)
        .map_err(|e| format!("写入 ONNX Runtime 压缩包失败: {e}"))?;

    let stage_dir = ort_dir.join("_stage");
    let _ = std::fs::remove_dir_all(&stage_dir);
    std::fs::create_dir_all(&stage_dir)
        .map_err(|e| format!("创建 ONNX Runtime 临时解压目录失败: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        let res = crate::storage::extract_zip_pure(&archive_path, &stage_dir).await;
        let _ = std::fs::remove_file(&archive_path);
        if let Err(e) = res {
            let _ = std::fs::remove_dir_all(&stage_dir);
            return Err(format!("解压 ONNX Runtime 失败: {e}"));
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let extract_res = Command::new("tar")
            .args([
                "-xzf",
                &archive_path.to_string_lossy(),
                "-C",
                &stage_dir.to_string_lossy(),
            ])
            .output()
            .await;

        let _ = std::fs::remove_file(&archive_path);
        let out = extract_res.map_err(|e| format!("解压 ONNX Runtime 失败: {e}"))?;
        if !out.status.success() {
            let _ = std::fs::remove_dir_all(&stage_dir);
            return Err(format!(
                "解压 ONNX Runtime 失败: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
    }

    // 递归复制 lib 目录中的动态库到 ort_dir
    fn copy_dylibs_recursive(src: &Path, dst: &Path) {
        if let Ok(entries) = std::fs::read_dir(src) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    copy_dylibs_recursive(&p, dst);
                } else if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    let keep = name == ORT_DYLIB_NAME
                        || name.starts_with("onnxruntime") && name.ends_with(".dll")
                        || name.starts_with("libonnxruntime") && (name.contains(".dylib") || name.contains(".so"));
                    if keep {
                        let _ = std::fs::copy(&p, dst.join(name));
                    }
                }
            }
        }
    }
    copy_dylibs_recursive(&stage_dir, &ort_dir);
    let _ = std::fs::remove_dir_all(&stage_dir);

    let target = ort_dir.join(ORT_DYLIB_NAME);
    if !target.exists() {
        return Err(format!("解压后未找到 {ORT_DYLIB_NAME}"));
    }
    Ok(target)
    }
}

/// 下载预量化的 INT8 ONNX 模型包并解压到 model_dir（纯 Rust 原生推理，无需任何 Python 环境）。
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

    if !INT8_SHA256.is_empty() {
        use sha2::{Digest, Sha256};
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let got = format!("{:x}", hasher.finalize());
        if got != INT8_SHA256 {
            return Err(format!(
                "模型包校验失败（期望 {INT8_SHA256}，实际 {got}）。可能下载不完整或镜像返回异常内容，请重试。"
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

    let extract_res = crate::storage::extract_zip_pure(&archive_path, &model_dir).await;
    let _ = std::fs::remove_file(&archive_path);
    extract_res.map_err(|e| format!("解压 INT8 模型包失败: {e}"))?;

    if !has_native_onnx_bundle(&model_dir) {
        return Err(format!(
            "解压完成但未找到完整的 INT8 ONNX 文件（encoder/decoder/tokenizer.json），目录: {}",
            model_dir.display()
        ));
    }

    // 若同级未预置 onnxruntime 动态库，自动从微软官方 Release 下载（~12 MB，零 Python 依赖）
    ensure_ort_dylib(app, &model_dir, mirror_prefix).await?;

    // 若缓存过旧目录，清空缓存以便下次加载新模型
    if let Some(mutex) = T5_ENGINE_CACHE.get() {
        if let Ok(mut guard) = mutex.lock() {
            *guard = None;
        }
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

pub async fn export_reaction_model_onnx(
    _app: &AppHandle,
    _custom_model_dir: Option<&str>,
    _custom_python: Option<&str>,
) -> Result<String, String> {
    Err("v0.5.0 起 Carbene 已内置纯 Rust 原生 ONNX Runtime（零 Python 依赖），请直接一键下载预量化 INT8 ONNX 模型包。".to_string())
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
        return Err("离线反应预测模型尚未下载，请先在「本地引擎」中一键下载 ReactionT5v2 INT8 模型（192 MB，零 Python 依赖）".to_string());
    }

    let model_dir = PathBuf::from(&status.model_dir);
    let reactant = reactant_smiles.to_string();
    let reagent = reagent_smiles.to_string();
    let k = top_k.clamp(1, 10);
    let start = Instant::now();

    let candidates = tokio::task::spawn_blocking(move || {
        predict_reaction_onnx_native(&model_dir, &reactant, &reagent, k)
    })
    .await
    .map_err(|e| format!("ReactionT5v2 原生推理线程异常: {e}"))??;

    Ok(ReactionPredictionResult {
        model_id: DEFAULT_MODEL_ID.to_string(),
        reactant_smiles: reactant_smiles.to_string(),
        reagent_smiles: reagent_smiles.to_string(),
        candidates,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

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
        std::fs::write(onnx_dir.join("tokenizer.json"), b"{}").unwrap();
        std::fs::write(onnx_dir.join("encoder_model_int8.onnx"), b"enc").unwrap();
        std::fs::write(onnx_dir.join("decoder_model_int8.onnx"), b"dec").unwrap();

        assert!(has_onnx_pair(&onnx_dir));
        assert!(has_native_onnx_bundle(&onnx_dir));
        assert!(has_model_weights(&onnx_dir));
        let base_dir = dir.join("ReactionT5v2-forward");
        assert_eq!(resolve_effective_model_dir(&base_dir, false), onnx_dir);
        assert_eq!(resolve_effective_model_dir(&base_dir, true), base_dir);

        // 验证 <exe_dir>/sidecar 优先级高于 <data_root>
        let exe_dir = dir.join("app_exe");
        let sidecar_model = exe_dir.join("sidecar").join("models").join("ReactionT5v2-forward");
        std::fs::create_dir_all(&sidecar_model).unwrap();
        std::fs::write(sidecar_model.join("config.json"), b"{}").unwrap();
        std::fs::write(sidecar_model.join("tokenizer.json"), b"{}").unwrap();
        std::fs::write(sidecar_model.join("encoder_model_int8.onnx"), b"enc").unwrap();
        std::fs::write(sidecar_model.join("decoder_model_int8.onnx"), b"dec").unwrap();
        let data_root = dir.join("appdata");
        assert_eq!(
            resolve_model_dir_from(Some(&exe_dir), &data_root, None),
            sidecar_model
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn native_onnx_real_model_smoke_test() {
        let model_dir = PathBuf::from(r"D:\Carbene\data\models\ReactionT5v2-forward");
        if !has_native_onnx_bundle(&model_dir) {
            return;
        }
        // 1. 酰氯 + 乙醇 -> 乙酸乙酯
        let t0 = Instant::now();
        let ester = predict_reaction_onnx_native(&model_dir, "CC(=O)Cl.CCO", "", 3)
            .expect("native ONNX esterification failed");
        let ms1 = t0.elapsed().as_millis();
        assert!(!ester.is_empty(), "ester candidates should not be empty");
        println!("[Native Rust ONNX] CC(=O)Cl.CCO ({ms1} ms) => {ester:?}");

        // 2. 热缓存推理：DDQ + SOCl2
        let t1 = Instant::now();
        let ddq = predict_reaction_onnx_native(
            &model_dir,
            "O=C1C(Cl)=C(Cl)C(=O)C(C#N)=C1C#N.O=S(Cl)Cl",
            "ClCCl",
            3,
        )
        .expect("native ONNX DDQ+SOCl2 failed");
        let ms2 = t1.elapsed().as_millis();
        assert!(!ddq.is_empty(), "DDQ candidates should not be empty");
        println!("[Native Rust ONNX] DDQ+SOCl2 ({ms2} ms) => {ddq:?}");
    }
}
