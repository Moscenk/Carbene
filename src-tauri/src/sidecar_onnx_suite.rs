//! Carbene v0.9.2 多档本地 ONNX 模型套件（纯 Rust `ort` 原生推理，零 Python 依赖）
//!
//! 统一管理与推理 3 个新增轻量化图神经网络模型（与 `GraphEdit-BE` 共享 16 维原子特征与键级矩阵契约）：
//! - **RetroEdit-BE** (`Standard` 档): 逆合成断键位点与 12 类模板预测
//! - **Physchem-GNN** (`Standard` 档): 多任务理化与热力学性质 (`LogP / LogS / pKa_acid / pKa_base / Bp / ΔHf`)
//! - **Spectra-GNN**  (`Extended` 档): 逐原子 13C/1H NMR 化学位移 + 12 维诊断红外吸收带

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

use chem_core::{parse_smiles, ChemGraph};
use ort::session::builder::GraphOptimizationLevel;
use ort::session::{Session, SessionInputValue};
use ort::value::Tensor;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::sidecar_graphedit::{encode_graph_tensors, get_graphedit_model_status};
use crate::sidecar_rxn::{get_ort_env, get_reaction_model_status};
use crate::storage::resolve_data_root;

const FEATURE_DIM: usize = 16;

pub const RETRO_TEMPLATES: [&str; 12] = [
    "酰胺缩合 (Amide Coupling)",
    "酯化/酯交换 (Esterification)",
    "SN2 烷化/Williamson 成醚",
    "交叉偶联 (Suzuki / Heck)",
    "羰基亲核加成 (Grignard)",
    "还原胺化 (Reductive Amination)",
    "Aldol / Claisen 缩合",
    "Diels-Alder 环加成",
    "Friedel-Crafts / SEAr 芳环取代",
    "环氧化 / 烯烃氧化",
    "官能团氧化还原 (FGI)",
    "消除构建不饱和键 (E2)",
];

pub const IR_BAND_LABELS: [&str; 12] = [
    "O-H 伸缩 (3200-3600 cm-1)",
    "N-H 伸缩 (3300-3500 cm-1)",
    "sp C-H 伸缩 (~3300 cm-1)",
    "sp2/芳环 C-H (3000-3100 cm-1)",
    "sp3 C-H 伸缩 (2850-2960 cm-1)",
    "C≡N / C≡C (2100-2260 cm-1)",
    "酮/醛 C=O (1705-1740 cm-1)",
    "羧酸/酯 C=O (1710-1750 cm-1)",
    "酰胺 C=O (1630-1690 cm-1)",
    "C=C / 芳环骨架 (1450-1650 cm-1)",
    "C-O 伸缩 (1050-1300 cm-1)",
    "C-X 卤素伸缩 (500-850 cm-1)",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnnxSuiteModelInfo {
    pub key: String,
    pub name: String,
    pub tier: String,
    pub web_supported: bool,
    pub installed: bool,
    pub onnx_ready: bool,
    pub model_path: Option<String>,
    pub size_bytes: u64,
    pub task: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnnxSuiteStatus {
    pub installed_count: usize,
    pub total_count: usize,
    pub models: Vec<OnnxSuiteModelInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetroDisconnection {
    pub atom_u: usize,
    pub atom_v: usize,
    pub bond_order: u8,
    pub probability: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetroTemplateScore {
    pub name: String,
    pub probability: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetroEditPredictionResult {
    pub model_id: String,
    pub disconnections: Vec<RetroDisconnection>,
    pub templates: Vec<RetroTemplateScore>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhyschemPredictionResult {
    pub model_id: String,
    pub log_p: f64,
    pub log_s: f64,
    pub pka_acid: f64,
    pub pka_base: f64,
    pub bp_c: f64,
    pub delta_hf_kj: f64,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AtomNmrShift {
    pub atom_index: usize,
    pub atomic_num: u8,
    pub c13_ppm: Option<f64>,
    pub h1_ppm: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IrBandPrediction {
    pub label: String,
    pub probability: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpectraPredictionResult {
    pub model_id: String,
    pub nmr_shifts: Vec<AtomNmrShift>,
    pub ir_bands: Vec<IrBandPrediction>,
    pub elapsed_ms: u64,
}

static SUITE_SESSIONS: OnceLock<Mutex<HashMap<PathBuf, Session>>> = OnceLock::new();

fn find_model_file(
    exe_dir: Option<&Path>,
    data_root: Option<&Path>,
    subdir: &str,
    filename: &str,
) -> Option<PathBuf> {
    let mut cands: Vec<PathBuf> = Vec::new();
    if let Some(ed) = exe_dir {
        cands.push(ed.join("sidecar").join("models").join(subdir).join(filename));
        cands.push(ed.join("data").join("models").join(subdir).join(filename));
        cands.push(ed.join("models").join(subdir).join(filename));
    }
    if let Some(dr) = data_root {
        cands.push(dr.join("sidecar").join("models").join(subdir).join(filename));
        cands.push(dr.join("models").join(subdir).join(filename));
        if let Some(parent) = dr.parent() {
            cands.push(parent.join("sidecar").join("models").join(subdir).join(filename));
        }
    }
    cands.into_iter().find(|p| p.is_file())
}

fn resolve_suite_model_path(app: &AppHandle, subdir: &str, filename: &str) -> Option<PathBuf> {
    let data_root = resolve_data_root(app).ok().map(|(p, _)| p);
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    find_model_file(exe_dir.as_deref(), data_root.as_deref(), subdir, filename)
}

fn with_cached_session<F, R>(onnx_path: &Path, f: F) -> Result<R, String>
where
    F: FnOnce(&mut Session) -> Result<R, String>,
{
    let map = SUITE_SESSIONS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = map
        .lock()
        .map_err(|_| "ONNX Suite 推理缓存锁异常".to_string())?;
    if !guard.contains_key(onnx_path) {
        let env = get_ort_env(onnx_path.parent())?;
        let session = Session::builder(env)
            .map_err(|e| format!("创建 ONNX SessionBuilder 失败: {e}"))?
            .with_optimization_level(GraphOptimizationLevel::Level3)
            .map_err(|e| format!("配置 ONNX 优化级别失败: {e}"))?
            .with_intra_threads(2)
            .map_err(|e| format!("配置 ONNX 线程数失败: {e}"))?
            .commit_from_file(onnx_path)
            .map_err(|e| format!("加载 ONNX 模型失败 ({}): {e}", onnx_path.display()))?;
        guard.insert(onnx_path.to_path_buf(), session);
    }
    let session = guard
        .get_mut(onnx_path)
        .ok_or_else(|| "ONNX 会话未找到".to_string())?;
    f(session)
}

fn sigmoid(x: f32) -> f64 {
    1.0 / (1.0 + f64::from(-x).exp())
}

fn softmax(logits: &[f32]) -> Vec<f64> {
    let max_v = logits.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let exps: Vec<f64> = logits.iter().map(|&v| f64::from(v - max_v).exp()).collect();
    let sum: f64 = exps.iter().sum::<f64>().max(1e-12);
    exps.into_iter().map(|e| e / sum).collect()
}

pub fn get_onnx_suite_status(app: &AppHandle) -> OnnxSuiteStatus {
    let ge = get_graphedit_model_status(app, None);
    let ge_path = ge.model_path.as_ref().map(PathBuf::from);
    let ge_size = ge_path
        .as_ref()
        .and_then(|p| std::fs::metadata(p).ok())
        .map(|m| m.len())
        .unwrap_or(0);

    let retro_path = resolve_suite_model_path(app, "RetroEdit-BE", "retroedit_be.onnx");
    let retro_size = retro_path
        .as_ref()
        .and_then(|p| std::fs::metadata(p).ok())
        .map(|m| m.len())
        .unwrap_or(0);

    let pc_path = resolve_suite_model_path(app, "Physchem-GNN", "physchem_gnn.onnx");
    let pc_size = pc_path
        .as_ref()
        .and_then(|p| std::fs::metadata(p).ok())
        .map(|m| m.len())
        .unwrap_or(0);

    let t5 = get_reaction_model_status(app, None, None).ok();
    let t5_ready = t5
        .as_ref()
        .is_some_and(|s| s.installed && (s.onnx_ready || s.deps_ok));
    let t5_dir = t5.map(|s| s.model_dir);

    let sp_path = resolve_suite_model_path(app, "Spectra-GNN", "spectra_gnn.onnx");
    let sp_size = sp_path
        .as_ref()
        .and_then(|p| std::fs::metadata(p).ok())
        .map(|m| m.len())
        .unwrap_or(0);

    let models = vec![
        OnnxSuiteModelInfo {
            key: "graphedit".to_string(),
            name: "GraphEdit-BE ONNX".to_string(),
            tier: "lite".to_string(),
            web_supported: true,
            installed: ge.onnx_ready,
            onnx_ready: ge.onnx_ready,
            model_path: ge.model_path,
            size_bytes: ge_size,
            task: "正向反应 BE 矩阵图编辑（100% 原子守恒）".to_string(),
        },
        OnnxSuiteModelInfo {
            key: "retroedit".to_string(),
            name: "RetroEdit-BE ONNX".to_string(),
            tier: "standard".to_string(),
            web_supported: false,
            installed: retro_path.is_some(),
            onnx_ready: retro_path.is_some(),
            model_path: retro_path.map(|p| p.to_string_lossy().to_string()),
            size_bytes: retro_size,
            task: "逆合成策略断键位点与 12 类反应模板预测".to_string(),
        },
        OnnxSuiteModelInfo {
            key: "physchem".to_string(),
            name: "Physchem-GNN ONNX".to_string(),
            tier: "standard".to_string(),
            web_supported: false,
            installed: pc_path.is_some(),
            onnx_ready: pc_path.is_some(),
            model_path: pc_path.map(|p| p.to_string_lossy().to_string()),
            size_bytes: pc_size,
            task: "多任务理化与热力学性质（LogP/LogS/pKa/Bp/ΔHf）".to_string(),
        },
        OnnxSuiteModelInfo {
            key: "reaction_t5".to_string(),
            name: "ReactionT5v2-forward INT8".to_string(),
            tier: "extended".to_string(),
            web_supported: false,
            installed: t5_ready,
            onnx_ready: t5_ready,
            model_path: if t5_ready { t5_dir } else { None },
            size_bytes: if t5_ready { 201_000_000 } else { 0 },
            task: "预训练 Seq2Seq 有机反应大模型（与图模型双引擎交叉验证）".to_string(),
        },
        OnnxSuiteModelInfo {
            key: "spectra".to_string(),
            name: "Spectra-GNN ONNX".to_string(),
            tier: "extended".to_string(),
            web_supported: false,
            installed: sp_path.is_some(),
            onnx_ready: sp_path.is_some(),
            model_path: sp_path.map(|p| p.to_string_lossy().to_string()),
            size_bytes: sp_size,
            task: "逐原子 13C/1H NMR 化学位移与诊断红外吸收带预测".to_string(),
        },
    ];

    let installed_count = models.iter().filter(|m| m.installed).count();
    let total_count = models.len();
    OnnxSuiteStatus {
        installed_count,
        total_count,
        models,
    }
}

pub fn predict_retroedit_from_path(
    onnx_path: &Path,
    g: &ChemGraph,
    top_k: usize,
) -> Result<RetroEditPredictionResult, String> {
    let t0 = Instant::now();
    let n = g.atoms.len();
    if n == 0 || n > 96 {
        return Err("分子原子数超出 RetroEdit-BE 支持范围 (1..96)".to_string());
    }
    let (x_flat, b_flat) = encode_graph_tensors(g);
    let (d_logits, t_logits): (Vec<f32>, Vec<f32>) = with_cached_session(onnx_path, |session| {
        let x_tensor = Tensor::from_array(([1usize, n, FEATURE_DIM], x_flat.clone()))
            .map_err(|e| format!("构造 atom_features 失败: {e}"))?;
        let b_tensor = Tensor::from_array(([1usize, n, n], b_flat.clone()))
            .map_err(|e| format!("构造 bond_matrix 失败: {e}"))?;
        let inputs: Vec<(String, SessionInputValue)> = vec![
            ("atom_features".to_string(), x_tensor.into()),
            ("bond_matrix".to_string(), b_tensor.into()),
        ];
        let outputs = session
            .run(inputs)
            .map_err(|e| format!("RetroEdit-BE 推理失败: {e}"))?;
        let (_, d_data) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 disconnect_logits 失败: {e}"))?;
        let (_, t_data) = outputs[1]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 template_logits 失败: {e}"))?;
        Ok((d_data.to_vec(), t_data.to_vec()))
    })?;

    let idx_by_id: HashMap<u32, usize> = g
        .atoms
        .iter()
        .enumerate()
        .map(|(i, a)| (a.id, i))
        .collect();
    let mut disconnections = Vec::new();
    for b in &g.bonds {
        if let (Some(&u), Some(&v)) = (idx_by_id.get(&b.from), idx_by_id.get(&b.to)) {
            let p = sigmoid(d_logits[u * n + v]);
            disconnections.push(RetroDisconnection {
                atom_u: u,
                atom_v: v,
                bond_order: b.order,
                probability: p,
            });
        }
    }
    disconnections.sort_by(|a, b| b.probability.total_cmp(&a.probability));
    disconnections.truncate(top_k.clamp(1, 10));

    let probs = softmax(&t_logits);
    let mut templates: Vec<RetroTemplateScore> = RETRO_TEMPLATES
        .iter()
        .enumerate()
        .map(|(i, &name)| RetroTemplateScore {
            name: name.to_string(),
            probability: probs.get(i).copied().unwrap_or(0.0),
        })
        .collect();
    templates.sort_by(|a, b| b.probability.total_cmp(&a.probability));
    templates.truncate(4);

    Ok(RetroEditPredictionResult {
        model_id: "Carbene-RetroEdit-BE-v1".to_string(),
        disconnections,
        templates,
        elapsed_ms: t0.elapsed().as_millis() as u64,
    })
}

pub fn predict_physchem_from_path(
    onnx_path: &Path,
    g: &ChemGraph,
) -> Result<PhyschemPredictionResult, String> {
    let t0 = Instant::now();
    let n = g.atoms.len();
    if n == 0 || n > 128 {
        return Err("分子原子数超出 Physchem-GNN 支持范围 (1..128)".to_string());
    }
    let (x_flat, b_flat) = encode_graph_tensors(g);
    let props: Vec<f32> = with_cached_session(onnx_path, |session| {
        let x_tensor = Tensor::from_array(([1usize, n, FEATURE_DIM], x_flat.clone()))
            .map_err(|e| format!("构造 atom_features 失败: {e}"))?;
        let b_tensor = Tensor::from_array(([1usize, n, n], b_flat.clone()))
            .map_err(|e| format!("构造 bond_matrix 失败: {e}"))?;
        let inputs: Vec<(String, SessionInputValue)> = vec![
            ("atom_features".to_string(), x_tensor.into()),
            ("bond_matrix".to_string(), b_tensor.into()),
        ];
        let outputs = session
            .run(inputs)
            .map_err(|e| format!("Physchem-GNN 推理失败: {e}"))?;
        let (_, p_data) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 props 失败: {e}"))?;
        Ok(p_data.to_vec())
    })?;

    if props.len() < 6 {
        return Err(format!("Physchem-GNN 输出维度不足: {}", props.len()));
    }
    Ok(PhyschemPredictionResult {
        model_id: "Carbene-Physchem-GNN-v1".to_string(),
        log_p: f64::from(props[0]),
        log_s: f64::from(props[1]),
        pka_acid: f64::from(props[2]),
        pka_base: f64::from(props[3]),
        bp_c: f64::from(props[4]),
        delta_hf_kj: f64::from(props[5]),
        elapsed_ms: t0.elapsed().as_millis() as u64,
    })
}

pub fn predict_spectra_from_path(
    onnx_path: &Path,
    g: &ChemGraph,
) -> Result<SpectraPredictionResult, String> {
    let t0 = Instant::now();
    let n = g.atoms.len();
    if n == 0 || n > 128 {
        return Err("分子原子数超出 Spectra-GNN 支持范围 (1..128)".to_string());
    }
    let (x_flat, b_flat) = encode_graph_tensors(g);
    let (nmr_flat, ir_logits): (Vec<f32>, Vec<f32>) = with_cached_session(onnx_path, |session| {
        let x_tensor = Tensor::from_array(([1usize, n, FEATURE_DIM], x_flat.clone()))
            .map_err(|e| format!("构造 atom_features 失败: {e}"))?;
        let b_tensor = Tensor::from_array(([1usize, n, n], b_flat.clone()))
            .map_err(|e| format!("构造 bond_matrix 失败: {e}"))?;
        let inputs: Vec<(String, SessionInputValue)> = vec![
            ("atom_features".to_string(), x_tensor.into()),
            ("bond_matrix".to_string(), b_tensor.into()),
        ];
        let outputs = session
            .run(inputs)
            .map_err(|e| format!("Spectra-GNN 推理失败: {e}"))?;
        let (_, nmr_data) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 nmr_shifts 失败: {e}"))?;
        let (_, ir_data) = outputs[1]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 ir_bands 失败: {e}"))?;
        Ok((nmr_data.to_vec(), ir_data.to_vec()))
    })?;

    let mut nmr_shifts = Vec::with_capacity(n);
    for (i, a) in g.atoms.iter().enumerate() {
        let c13 = nmr_flat.get(i * 2).copied().map(f64::from);
        let h1 = nmr_flat.get(i * 2 + 1).copied().map(f64::from);
        nmr_shifts.push(AtomNmrShift {
            atom_index: i,
            atomic_num: a.atomic_num,
            c13_ppm: if a.atomic_num == 6 { c13 } else { None },
            h1_ppm: if a.implicit_h > 0 || a.atomic_num == 1 {
                h1.filter(|&v| v > 0.2)
            } else {
                None
            },
        });
    }

    let mut ir_bands: Vec<IrBandPrediction> = IR_BAND_LABELS
        .iter()
        .enumerate()
        .map(|(i, &label)| IrBandPrediction {
            label: label.to_string(),
            probability: ir_logits.get(i).copied().map(sigmoid).unwrap_or(0.0),
        })
        .filter(|b| b.probability >= 0.35)
        .collect();
    ir_bands.sort_by(|a, b| b.probability.total_cmp(&a.probability));

    Ok(SpectraPredictionResult {
        model_id: "Carbene-Spectra-GNN-v1".to_string(),
        nmr_shifts,
        ir_bands,
        elapsed_ms: t0.elapsed().as_millis() as u64,
    })
}

pub fn predict_retroedit_offline_impl(
    app: &AppHandle,
    smiles: &str,
    top_k: usize,
) -> Result<RetroEditPredictionResult, String> {
    let path = resolve_suite_model_path(app, "RetroEdit-BE", "retroedit_be.onnx")
        .ok_or_else(|| "未检测到本地 RetroEdit-BE ONNX 模型（Standard 档起内置）".to_string())?;
    let g = parse_smiles(smiles, "retro").map_err(|e| format!("解析 SMILES 失败: {e}"))?;
    predict_retroedit_from_path(&path, &g, top_k)
}

pub fn predict_physchem_offline_impl(
    app: &AppHandle,
    smiles: &str,
) -> Result<PhyschemPredictionResult, String> {
    let path = resolve_suite_model_path(app, "Physchem-GNN", "physchem_gnn.onnx")
        .ok_or_else(|| "未检测到本地 Physchem-GNN ONNX 模型（Standard 档起内置）".to_string())?;
    let g = parse_smiles(smiles, "physchem").map_err(|e| format!("解析 SMILES 失败: {e}"))?;
    predict_physchem_from_path(&path, &g)
}

pub fn predict_spectra_offline_impl(
    app: &AppHandle,
    smiles: &str,
) -> Result<SpectraPredictionResult, String> {
    let path = resolve_suite_model_path(app, "Spectra-GNN", "spectra_gnn.onnx")
        .ok_or_else(|| "未检测到本地 Spectra-GNN ONNX 模型（Extended 档内置）".to_string())?;
    let g = parse_smiles(smiles, "spectra").map_err(|e| format!("解析 SMILES 失败: {e}"))?;
    predict_spectra_from_path(&path, &g)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sidecar_graphedit::predict_onnx_be_edits;

    fn local_models_root() -> Option<PathBuf> {
        let p = PathBuf::from("D:/Carbene/sidecar/models");
        if p.exists() {
            return Some(p);
        }
        None
    }

    #[test]
    fn test_all_local_gnn_onnx_models_compatibility() {
        let Some(root) = local_models_root() else {
            // CI runners before model export step skip local disk test gracefully
            return;
        };

        // 1. GraphEdit-BE (Lite + Web)
        let ge_path = root.join("GraphEdit-BE").join("graphedit_be.onnx");
        if ge_path.is_file() {
            let r1 = parse_smiles("CCBr", "r1").expect("parse CCBr");
            let r2 = parse_smiles("[OH-]", "r2").expect("parse OH-");
            let cands = predict_onnx_be_edits(&ge_path, &[r1, r2], 5)
                .expect("GraphEdit-BE ort inference failed");
            assert!(
                !cands.is_empty(),
                "GraphEdit-BE should emit at least 1 conserved candidate"
            );
        }

        // 2. RetroEdit-BE (Standard)
        let retro_path = root.join("RetroEdit-BE").join("retroedit_be.onnx");
        if retro_path.is_file() {
            let amide = parse_smiles("CC(=O)NCC", "amide").expect("parse amide");
            let res = predict_retroedit_from_path(&retro_path, &amide, 5)
                .expect("RetroEdit-BE ort inference failed");
            assert!(!res.disconnections.is_empty());
            assert!(!res.templates.is_empty());
            assert!(res.disconnections[0].probability.is_finite());
        }

        // 3. Physchem-GNN (Standard)
        let pc_path = root.join("Physchem-GNN").join("physchem_gnn.onnx");
        if pc_path.is_file() {
            let etoh = parse_smiles("CCO", "etoh").expect("parse ethanol");
            let res = predict_physchem_from_path(&pc_path, &etoh)
                .expect("Physchem-GNN ort inference failed");
            assert!(res.log_p.is_finite() && res.log_p > -3.0 && res.log_p < 3.0);
            assert!(res.bp_c.is_finite() && res.bp_c > 20.0 && res.bp_c < 160.0);
            assert!(res.delta_hf_kj.is_finite() && res.delta_hf_kj < 0.0);
        }

        // 4. Spectra-GNN (Extended)
        let sp_path = root.join("Spectra-GNN").join("spectra_gnn.onnx");
        if sp_path.is_file() {
            let etoh = parse_smiles("CCO", "etoh2").expect("parse ethanol");
            let res = predict_spectra_from_path(&sp_path, &etoh)
                .expect("Spectra-GNN ort inference failed");
            assert_eq!(res.nmr_shifts.len(), 3);
            let c13_vals: Vec<f64> = res
                .nmr_shifts
                .iter()
                .filter_map(|s| s.c13_ppm)
                .collect();
            assert_eq!(c13_vals.len(), 2);
            assert!(c13_vals.iter().all(|v| v.is_finite() && *v > -10.0 && *v < 240.0));
        }
    }
}
