//! Carbene v0.9.2 多档本地 ONNX 模型套件（纯 Rust `ort` 原生推理，零 Python 依赖）
//!
//! 统一管理与推理 3 个新增轻量化图神经网络模型（与 `GraphEdit-BE` 共享 16 维原子特征与键级矩阵契约）：
//! - **RetroEdit-BE** (`Standard` 档): 逆合成断键位点与 12 类模板预测
//! - **Physchem-GNN** (`Standard` 档): 多任务理化与热力学性质 (`LogP / LogS / pKa_acid / pKa_base / Bp / ΔHf / Mp`)
//! - **Spectra-GNN**  (`Extended` 档): 逐原子 13C/1H NMR 化学位移 + 12 维诊断红外吸收带

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock, RwLock};
use std::time::Instant;

use chem_core::{parse_smiles, ChemGraph};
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

pub const SOLVENT_CLASS_LABELS: [&str; 6] = [
    "水相 (Water)",
    "质子醇 (EtOH / MeOH)",
    "极性非质子 (DMF / DMSO / MeCN)",
    "醚类 (THF / Et2O)",
    "卤代烃 (DCM / CHCl3)",
    "无溶剂 / 气相 (Neat / Gas)",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnnxSuiteModelInfo {
    pub key: String,
    pub name: String,
    pub tier: String,
    pub category: String,
    pub web_supported: bool,
    pub installed: bool,
    pub onnx_ready: bool,
    pub model_path: Option<String>,
    pub size_bytes: u64,
    pub task: String,
    pub download_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpecializedPredictionResult {
    pub model_key: String,
    pub model_id: String,
    pub values: Vec<f64>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Copy)]
struct SpecializedModelSpec {
    key: &'static str,
    folder: &'static str,
    filename: &'static str,
    name: &'static str,
    tier: &'static str,
    category: &'static str,
    web_supported: bool,
    task: &'static str,
}

const RELEASE_ASSET_BASE: &str = "https://github.com/Moscenk/Carbene/releases/download/v0.9.7";
/// 次选发布基址（当未来新版本上传模型资产时自动兼容）
const FALLBACK_RELEASE_ASSET_BASE: &str = "https://github.com/Moscenk/Carbene/releases/latest/download";
const DEFAULT_DOWNLOAD_MIRRORS: &[&str] = &[
    "https://gh-proxy.com/",
    "https://gh.llkk.cc/",
    "https://ghfast.top/",
    "https://mirror.ghproxy.com/",
];

/// 25 个专精轻量化化学 GNN 注册表（与 6 个核心 ONNX 模型 + ReactionT5v2 组成 16 / 24 / 32 矩阵）
const SPECIALIZED_MODELS: &[SpecializedModelSpec] = &[
    // --- Lite 档新增 10 个（与 GraphEdit/RetroEdit/Physchem/Reactivity/Barrier/Spectra 合计 16 个） ---
    SpecializedModelSpec { key: "condition", folder: "Condition-GNN", filename: "condition_gnn.onnx", name: "Condition-GNN", tier: "lite", category: "反应与选择性", web_supported: true, task: "反应温度/pH/光照/催化需求与触发条件预测" },
    SpecializedModelSpec { key: "thermo", folder: "Thermo-GNN", filename: "thermo_gnn.onnx", name: "Thermo-GNN", tier: "lite", category: "热力学与动力学", web_supported: true, task: "标准生成焓 ΔHf°、吉布斯自由能 ΔGf° 与熵变 S°" },
    SpecializedModelSpec { key: "selectivity", folder: "Selectivity-Ranker-GNN", filename: "selectivity_ranker_gnn.onnx", name: "Selectivity-Ranker-GNN", tier: "lite", category: "反应与选择性", web_supported: true, task: "主副产物产率、区域选择性与 E/Z 立体精排" },
    SpecializedModelSpec { key: "pka_acidbase", folder: "pKa-AcidBase-GNN", filename: "pka_acidbase_gnn.onnx", name: "pKa-AcidBase-GNN", tier: "lite", category: "溶液与电化学", web_supported: true, task: "多官能团微/宏观 pKa/pKb 与两性离子优势形态" },
    SpecializedModelSpec { key: "redox", folder: "Redox-Potential-GNN", filename: "redox_potential_gnn.onnx", name: "Redox-Potential-GNN", tier: "lite", category: "溶液与电化学", web_supported: true, task: "标准氧化还原电势 E° 与半反应氧化还原强度" },
    SpecializedModelSpec { key: "solubility", folder: "Solubility-Phase-GNN", filename: "solubility_phase_gnn.onnx", name: "Solubility-Phase-GNN", tier: "lite", category: "溶液与电化学", web_supported: true, task: "水/醇/DCM/己烷多溶剂溶解度、沉淀与气体相态" },
    SpecializedModelSpec { key: "partial_charge", folder: "PartialCharge-Dipole-GNN", filename: "partial_charge_dipole_gnn.onnx", name: "PartialCharge-Dipole-GNN", tier: "lite", category: "电子结构与表征", web_supported: true, task: "分子偶极矩、原子偏电荷极值与极化率" },
    SpecializedModelSpec { key: "color_optical", folder: "Color-Optical-GNN", filename: "color_optical_gnn.onnx", name: "Color-Optical-GNN", tier: "lite", category: "电子结构与表征", web_supported: true, task: "可见光吸收峰 λmax、溶液/固体颜色与荧光倾向" },
    SpecializedModelSpec { key: "hazard", folder: "Hazard-GNN", filename: "hazard_gnn.onnx", name: "Hazard-GNN", tier: "lite", category: "安全与配平", web_supported: true, task: "GHS 易燃/剧毒/腐蚀/爆炸/强氧化/剧烈放热预警" },
    SpecializedModelSpec { key: "balancing", folder: "Balancing-Stoich-GNN", filename: "balancing_stoich_gnn.onnx", name: "Balancing-Stoich-GNN", tier: "lite", category: "安全与配平", web_supported: true, task: "复杂氧化还原电子转移数与水/气/盐副产物补全" },
    // --- Standard 档新增 8 个（16 + 8 = 24 个） ---
    SpecializedModelSpec { key: "frontier_orbital", folder: "FrontierOrbital-GNN", filename: "frontier_orbital_gnn.onnx", name: "FrontierOrbital-GNN", tier: "standard", category: "电子结构与表征", web_supported: false, task: "HOMO/LUMO 前线轨道能级、带隙与化学硬度" },
    SpecializedModelSpec { key: "conformer_strain", folder: "Conformer-Strain-GNN", filename: "conformer_strain_gnn.onnx", name: "Conformer-Strain-GNN", tier: "standard", category: "电子结构与表征", web_supported: false, task: "环张力能、空间位阻指数与构象异构能差" },
    SpecializedModelSpec { key: "mechanism_step", folder: "Mechanism-Step-GNN", filename: "mechanism_step_gnn.onnx", name: "Mechanism-Step-GNN", tier: "standard", category: "反应与选择性", web_supported: false, task: "SN2/SN1/E2/E1/AdE/AdN/SEAr/自由基 8 类基元机理" },
    SpecializedModelSpec { key: "coordination", folder: "Coordination-Ligand-GNN", filename: "coordination_ligand_gnn.onnx", name: "Coordination-Ligand-GNN", tier: "standard", category: "前沿与材料", web_supported: false, task: "过渡金属配位数、稳定常数 logK 与螯合效应" },
    SpecializedModelSpec { key: "catalyst_solvent", folder: "Catalyst-Solvent-GNN", filename: "catalyst_solvent_gnn.onnx", name: "Catalyst-Solvent-GNN", tier: "standard", category: "反应与选择性", web_supported: false, task: "酸碱/金属/路易斯酸催化剂与质子/非质子溶剂推荐" },
    SpecializedModelSpec { key: "named_reaction", folder: "NamedReaction-Classifier", filename: "named_reaction_classifier.onnx", name: "NamedReaction-Classifier", tier: "standard", category: "反应与选择性", web_supported: false, task: "12 大经典有机命名反应家族自动识别" },
    SpecializedModelSpec { key: "forward_ranker", folder: "Forward-Ranker-Mini", filename: "forward_ranker_mini.onnx", name: "Forward-Ranker-Mini", tier: "standard", category: "反应与选择性", web_supported: false, task: "轻量化正向多步与重排候选产物精排" },
    SpecializedModelSpec { key: "retro_planner", folder: "Retro-Planner-Mini", filename: "retro_planner_mini.onnx", name: "Retro-Planner-Mini", tier: "standard", category: "反应与选择性", web_supported: false, task: "轻量化逆合成多步路线可行性与成本评分" },
    // --- Extended 档新增 7 个（24 + ReactionT5v2 + 7 = 32 个） ---
    SpecializedModelSpec { key: "transition_state", folder: "TransitionState-3D-GNN", filename: "transition_state_gnn.onnx", name: "TransitionState-3D-GNN", tier: "extended", category: "热力学与动力学", web_supported: false, task: "过渡态键长偏移与鞍点初猜（辅助 GFN2-xTB 收敛）" },
    SpecializedModelSpec { key: "kinetics_arrhenius", folder: "Kinetics-Arrhenius-GNN", filename: "kinetics_arrhenius_gnn.onnx", name: "Kinetics-Arrhenius-GNN", tier: "extended", category: "热力学与动力学", web_supported: false, task: "阿伦尼乌斯指前因子 A、速率常数 k(T) 与半衰期" },
    SpecializedModelSpec { key: "photochem", folder: "Photochem-Excited-GNN", filename: "photochem_excited_gnn.onnx", name: "Photochem-Excited-GNN", tier: "extended", category: "电子结构与表征", web_supported: false, task: "激发态 S1/T1 能级、系间窜越与光化学量子产率" },
    SpecializedModelSpec { key: "catalyst_turnover", folder: "Catalyst-Turnover-GNN", filename: "catalyst_turnover_gnn.onnx", name: "Catalyst-Turnover-GNN", tier: "extended", category: "前沿与材料", web_supported: false, task: "催化循环 TOF/TON 与硫/卤素中毒失活风险" },
    SpecializedModelSpec { key: "polymer_network", folder: "Polymer-Network-GNN", filename: "polymer_network_gnn.onnx", name: "Polymer-Network-GNN", tier: "extended", category: "前沿与材料", web_supported: false, task: "自由基/缩聚/开环聚合倾向与玻璃化转变温度 Tg" },
    SpecializedModelSpec { key: "solid_state", folder: "SolidState-Crystal-GNN", filename: "solid_state_crystal_gnn.onnx", name: "SolidState-Crystal-GNN", tier: "extended", category: "前沿与材料", web_supported: false, task: "无机晶格能、热分解温度与高温固相反应倾向" },
    SpecializedModelSpec { key: "ensemble_verifier", folder: "Ensemble-Verifier-GNN", filename: "ensemble_verifier_gnn.onnx", name: "Ensemble-Verifier-GNN", tier: "extended", category: "安全与配平", web_supported: false, task: "多模型共识仲裁评分与 GFN2-xTB 复核触发决策" },
];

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
    pub mp_c: Option<f64>,
    pub bp_sigma: Option<f64>,
    pub mp_sigma: Option<f64>,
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

pub(crate) fn clear_suite_sessions_cache() {
    if let Some(m) = SUITE_SESSIONS.get() {
        if let Ok(mut map) = m.lock() {
            map.clear();
        }
    }
}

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
        let (session, _used_gpu) =
            crate::sidecar_rxn::build_onnx_session_with_accel(env, onnx_path, 2, true)?;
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

    let rx_path = resolve_suite_model_path(app, "Reactivity-GNN", "reactivity_gnn.onnx");
    let rx_size = rx_path
        .as_ref()
        .and_then(|p| std::fs::metadata(p).ok())
        .map(|m| m.len())
        .unwrap_or(0);

    let br_path = resolve_suite_model_path(app, "Barrier-GNN", "barrier_gnn.onnx");
    let br_size = br_path
        .as_ref()
        .and_then(|p| std::fs::metadata(p).ok())
        .map(|m| m.len())
        .unwrap_or(0);

    let mut models = vec![
        OnnxSuiteModelInfo {
            key: "graphedit".to_string(),
            name: "GraphEdit-BE ONNX".to_string(),
            tier: "lite".to_string(),
            category: "反应与选择性".to_string(),
            web_supported: true,
            installed: ge.onnx_ready,
            onnx_ready: ge.onnx_ready,
            model_path: ge.model_path,
            size_bytes: ge_size,
            task: "正向反应 BE 矩阵图编辑（100% 原子守恒）".to_string(),
            download_url: format!("{RELEASE_ASSET_BASE}/graphedit_be.onnx"),
        },
        OnnxSuiteModelInfo {
            key: "retroedit".to_string(),
            name: "RetroEdit-BE ONNX".to_string(),
            tier: "lite".to_string(),
            category: "反应与选择性".to_string(),
            web_supported: true,
            installed: retro_path.is_some(),
            onnx_ready: retro_path.is_some(),
            model_path: retro_path.map(|p| p.to_string_lossy().to_string()),
            size_bytes: retro_size,
            task: "逆合成策略断键位点与 12 类反应模板预测".to_string(),
            download_url: format!("{RELEASE_ASSET_BASE}/retroedit_be.onnx"),
        },
        OnnxSuiteModelInfo {
            key: "physchem".to_string(),
            name: "Physchem-GNN ONNX".to_string(),
            tier: "lite".to_string(),
            category: "热力学与动力学".to_string(),
            web_supported: true,
            installed: pc_path.is_some(),
            onnx_ready: pc_path.is_some(),
            model_path: pc_path.map(|p| p.to_string_lossy().to_string()),
            size_bytes: pc_size,
            task: "多任务理化与热力学性质（LogP/LogS/pKa/Mp/Bp/ΔHf）".to_string(),
            download_url: format!("{RELEASE_ASSET_BASE}/physchem_gnn.onnx"),
        },
        OnnxSuiteModelInfo {
            key: "reactivity".to_string(),
            name: "Reactivity-GNN ONNX".to_string(),
            tier: "lite".to_string(),
            category: "电子结构与表征".to_string(),
            web_supported: true,
            installed: rx_path.is_some(),
            onnx_ready: rx_path.is_some(),
            model_path: rx_path.map(|p| p.to_string_lossy().to_string()),
            size_bytes: rx_size,
            task: "逐原子 Fukui (f-/f+/f0) 区域选择性与前线轨道".to_string(),
            download_url: format!("{RELEASE_ASSET_BASE}/reactivity_gnn.onnx"),
        },
        OnnxSuiteModelInfo {
            key: "barrier".to_string(),
            name: "Barrier-GNN ONNX".to_string(),
            tier: "lite".to_string(),
            category: "热力学与动力学".to_string(),
            web_supported: true,
            installed: br_path.is_some(),
            onnx_ready: br_path.is_some(),
            model_path: br_path.map(|p| p.to_string_lossy().to_string()),
            size_bytes: br_size,
            task: "表观活化能垒 ΔG‡、适宜温度 T_opt 与溶剂推荐".to_string(),
            download_url: format!("{RELEASE_ASSET_BASE}/barrier_gnn.onnx"),
        },
        OnnxSuiteModelInfo {
            key: "spectra".to_string(),
            name: "Spectra-GNN ONNX".to_string(),
            tier: "lite".to_string(),
            category: "电子结构与表征".to_string(),
            web_supported: true,
            installed: sp_path.is_some(),
            onnx_ready: sp_path.is_some(),
            model_path: sp_path.map(|p| p.to_string_lossy().to_string()),
            size_bytes: sp_size,
            task: "逐原子 13C/1H NMR 化学位移与诊断红外吸收带预测".to_string(),
            download_url: format!("{RELEASE_ASSET_BASE}/spectra_gnn.onnx"),
        },
        OnnxSuiteModelInfo {
            key: "reaction_t5".to_string(),
            name: "ReactionT5v2-forward INT8".to_string(),
            tier: "extended".to_string(),
            category: "反应与选择性".to_string(),
            web_supported: false,
            installed: t5_ready,
            onnx_ready: t5_ready,
            model_path: if t5_ready { t5_dir } else { None },
            size_bytes: if t5_ready { 201_000_000 } else { 0 },
            task: "全尺寸预训练 Seq2Seq 有机反应大模型（多轨共识主引擎）".to_string(),
            download_url: "https://github.com/Moscenk/Carbene/releases/download/model-t5-int8-v1/ReactionT5v2-Optimized-INT8.zip".to_string(),
        },
    ];

    for spec in SPECIALIZED_MODELS {
        let p = resolve_suite_model_path(app, spec.folder, spec.filename);
        let sz = p
            .as_ref()
            .and_then(|fp| std::fs::metadata(fp).ok())
            .map(|m| m.len())
            .unwrap_or(0);
        models.push(OnnxSuiteModelInfo {
            key: spec.key.to_string(),
            name: spec.name.to_string(),
            tier: spec.tier.to_string(),
            category: spec.category.to_string(),
            web_supported: spec.web_supported,
            installed: p.is_some(),
            onnx_ready: p.is_some(),
            model_path: p.map(|fp| fp.to_string_lossy().to_string()),
            size_bytes: sz,
            task: spec.task.to_string(),
            download_url: format!("{RELEASE_ASSET_BASE}/{}", spec.filename),
        });
    }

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
    let has_mp = props.len() >= 7;
    let has_sigma = props.len() >= 9;
    let mp_c = if has_mp && props[6].is_finite() {
        let v = f64::from(props[6]);
        if v > -272.0 {
            Some((v * 10.0).round() / 10.0)
        } else {
            None
        }
    } else {
        None
    };
    let bp_sigma = if has_sigma && props[7].is_finite() && props[7] > 0.0 {
        Some(f64::from(props[7]))
    } else {
        None
    };
    let mp_sigma = if has_sigma && props[8].is_finite() && props[8] > 0.0 {
        Some(f64::from(props[8]))
    } else {
        None
    };
    let bp_raw = f64::from(props[4]);
    let bp_c = if bp_raw.is_finite() && bp_raw > -272.0 {
        bp_raw
    } else {
        f64::NAN
    };
    Ok(PhyschemPredictionResult {
        model_id: if has_sigma {
            "Carbene-Physchem-GNN-v3".to_string()
        } else if has_mp {
            "Carbene-Physchem-GNN-v2".to_string()
        } else {
            "Carbene-Physchem-GNN-v1".to_string()
        },
        log_p: f64::from(props[0]),
        log_s: f64::from(props[1]),
        pka_acid: f64::from(props[2]),
        pka_base: f64::from(props[3]),
        bp_c,
        delta_hf_kj: f64::from(props[5]),
        mp_c,
        bp_sigma,
        mp_sigma,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AtomFukuiPrediction {
    pub atom_index: usize,
    pub atomic_num: u8,
    pub f_minus: f64,
    pub f_plus: f64,
    pub f_zero: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactivityPredictionResult {
    pub model_id: String,
    pub atoms: Vec<AtomFukuiPrediction>,
    pub homo_ev: f64,
    pub lumo_ev: f64,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolventRecommendation {
    pub label: String,
    pub probability: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BarrierPredictionResult {
    pub model_id: String,
    pub barrier_kj_mol: f64,
    pub optimal_temp_c: f64,
    pub solvents: Vec<SolventRecommendation>,
    pub elapsed_ms: u64,
}

pub fn predict_reactivity_from_path(
    onnx_path: &Path,
    g: &ChemGraph,
) -> Result<ReactivityPredictionResult, String> {
    let t0 = Instant::now();
    let n = g.atoms.len();
    if n == 0 || n > 128 {
        return Err("分子原子数超出 Reactivity-GNN 支持范围 (1..128)".to_string());
    }
    let (x_flat, b_flat) = encode_graph_tensors(g);
    let (fk_flat, fmo_flat): (Vec<f32>, Vec<f32>) = with_cached_session(onnx_path, |session| {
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
            .map_err(|e| format!("Reactivity-GNN 推理失败: {e}"))?;
        let (_, fk_data) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 fukui_scores 失败: {e}"))?;
        let (_, fmo_data) = outputs[1]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 frontier_orbitals 失败: {e}"))?;
        Ok((fk_data.to_vec(), fmo_data.to_vec()))
    })?;

    let mut atoms = Vec::with_capacity(n);
    for (i, a) in g.atoms.iter().enumerate() {
        atoms.push(AtomFukuiPrediction {
            atom_index: i,
            atomic_num: a.atomic_num,
            f_minus: f64::from(fk_flat.get(i * 3).copied().unwrap_or(0.0)),
            f_plus: f64::from(fk_flat.get(i * 3 + 1).copied().unwrap_or(0.0)),
            f_zero: f64::from(fk_flat.get(i * 3 + 2).copied().unwrap_or(0.0)),
        });
    }
    Ok(ReactivityPredictionResult {
        model_id: "Carbene-Reactivity-GNN-v1".to_string(),
        atoms,
        homo_ev: f64::from(fmo_flat.first().copied().unwrap_or(-7.5)),
        lumo_ev: f64::from(fmo_flat.get(1).copied().unwrap_or(0.5)),
        elapsed_ms: t0.elapsed().as_millis() as u64,
    })
}

pub fn predict_barrier_from_path(
    onnx_path: &Path,
    g: &ChemGraph,
) -> Result<BarrierPredictionResult, String> {
    let t0 = Instant::now();
    let n = g.atoms.len();
    if n == 0 || n > 128 {
        return Err("分子原子数超出 Barrier-GNN 支持范围 (1..128)".to_string());
    }
    let (x_flat, b_flat) = encode_graph_tensors(g);
    let (kin_flat, solv_logits): (Vec<f32>, Vec<f32>) = with_cached_session(onnx_path, |session| {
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
            .map_err(|e| format!("Barrier-GNN 推理失败: {e}"))?;
        let (_, kin_data) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 kinetics 失败: {e}"))?;
        let (_, solv_data) = outputs[1]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取 solvent_logits 失败: {e}"))?;
        Ok((kin_data.to_vec(), solv_data.to_vec()))
    })?;

    let probs = softmax(&solv_logits);
    let mut solvents: Vec<SolventRecommendation> = SOLVENT_CLASS_LABELS
        .iter()
        .enumerate()
        .map(|(i, &label)| SolventRecommendation {
            label: label.to_string(),
            probability: probs.get(i).copied().unwrap_or(0.0),
        })
        .collect();
    solvents.sort_by(|a, b| b.probability.total_cmp(&a.probability));

    Ok(BarrierPredictionResult {
        model_id: "Carbene-Barrier-GNN-v1".to_string(),
        barrier_kj_mol: f64::from(kin_flat.first().copied().unwrap_or(75.0)),
        optimal_temp_c: f64::from(kin_flat.get(1).copied().unwrap_or(50.0)),
        solvents,
        elapsed_ms: t0.elapsed().as_millis() as u64,
    })
}

pub fn predict_reactivity_offline_impl(
    app: &AppHandle,
    smiles: &str,
) -> Result<ReactivityPredictionResult, String> {
    let path = resolve_suite_model_path(app, "Reactivity-GNN", "reactivity_gnn.onnx")
        .ok_or_else(|| "未检测到本地 Reactivity-GNN ONNX 模型（Full 档内置）".to_string())?;
    let g = parse_smiles(smiles, "reactivity").map_err(|e| format!("解析 SMILES 失败: {e}"))?;
    predict_reactivity_from_path(&path, &g)
}

pub fn resolve_barrier_model_path(app: &AppHandle) -> Option<PathBuf> {
    resolve_suite_model_path(app, "Barrier-GNN", "barrier_gnn.onnx")
}

/// L4b Native Desktop ONNX Barrier-GNN Adapter implementing `chem_core::EnergyScorer`.
/// Keeps `chem-core` 100% pure Rust (zero `ort` dependency) while injecting neural barrier
/// refinement into covalent organic reaction pathways when `barrier_gnn.onnx` is installed.
pub struct OnnxBarrierScorer {
    model_path: PathBuf,
}

impl OnnxBarrierScorer {
    pub fn new(model_path: PathBuf) -> Self {
        Self { model_path }
    }
}

impl chem_core::EnergyScorer for OnnxBarrierScorer {
    fn name(&self) -> &'static str {
        "onnx-barrier-gnn-l4b-calibrated"
    }

    fn score_candidate(
        &self,
        cand: &mut chem_core::GraphRxnCandidate,
        _speciation: &chem_core::SpeciationReport,
    ) {
        let is_organic_covalent = matches!(
            cand.kind.as_str(),
            "sn2_substitution"
                | "e2_elimination"
                | "nucleophilic_addition"
                | "electrophilic_addition"
                | "diels_alder"
                | "condensation_elimination"
        );
        if !is_organic_covalent || cand.product_graphs.is_empty() {
            return;
        }
        // Applicability Domain (AD) gate: organic covalent C/H/N/O/F/Cl/Br/I/S/P only, 2..=64 atoms
        let in_ad_elements = |g: &ChemGraph| -> bool {
            g.atoms
                .iter()
                .all(|a| matches!(a.atomic_num, 1 | 6 | 7 | 8 | 9 | 15 | 16 | 17 | 35 | 53))
        };
        let target = cand
            .product_graphs
            .iter()
            .filter(|g| {
                g.atoms.len() >= 2
                    && g.atoms.len() <= 64
                    && g.atoms.iter().any(|a| a.atomic_num == 6)
                    && in_ad_elements(g)
            })
            .max_by_key(|g| g.atoms.len());
        let Some(prod_g) = target else {
            return;
        };
        if let Ok(pred) = predict_barrier_from_path(&self.model_path, prod_g) {
            let gnn_b = pred.barrier_kj_mol;
            let phys_b = cand.delta_g_dagger_kj_mol.unwrap_or(75.0);
            // Outlier guard: if GNN diverges > 55 kJ/mol from physics baseline, treat as out-of-domain
            if gnn_b.is_finite() && (15.0..=220.0).contains(&gnn_b) && (gnn_b - phys_b).abs() <= 55.0 {
                // Inverse-variance calibrated fusion (replaces fixed 55/45 heuristic):
                // σ_phys = 12 kJ/mol, σ_gnn scales smoothly with disagreement from 14 -> 28 kJ/mol
                let sigma_phys = 12.0_f64;
                let sigma_gnn = 14.0_f64 + ((gnn_b - phys_b).abs() / 55.0) * 14.0;
                let w_phys = 1.0 / (sigma_phys * sigma_phys);
                let w_gnn = 1.0 / (sigma_gnn * sigma_gnn);
                let fused = ((phys_b * w_phys + gnn_b * w_gnn) / (w_phys + w_gnn) * 10.0).round() / 10.0;
                cand.delta_g_dagger_kj_mol = Some(fused);
            }
        }
    }
}

pub fn predict_barrier_offline_impl(
    app: &AppHandle,
    smiles: &str,
) -> Result<BarrierPredictionResult, String> {
    let path = resolve_suite_model_path(app, "Barrier-GNN", "barrier_gnn.onnx")
        .ok_or_else(|| "未检测到本地 Barrier-GNN ONNX 模型（Full 档内置）".to_string())?;
    let g = parse_smiles(smiles, "barrier").map_err(|e| format!("解析 SMILES 失败: {e}"))?;
    predict_barrier_from_path(&path, &g)
}

pub fn predict_spectra_offline_impl(
    app: &AppHandle,
    smiles: &str,
) -> Result<SpectraPredictionResult, String> {
    let path = resolve_suite_model_path(app, "Spectra-GNN", "spectra_gnn.onnx")
        .ok_or_else(|| "未检测到本地 Spectra-GNN ONNX 模型".to_string())?;
    let g = parse_smiles(smiles, "spectra").map_err(|e| format!("解析 SMILES 失败: {e}"))?;
    predict_spectra_from_path(&path, &g)
}

pub fn predict_specialized_from_path(
    onnx_path: &Path,
    g: &ChemGraph,
) -> Result<Vec<f64>, String> {
    let n = g.atoms.len();
    if n == 0 || n > 96 {
        return Err("分子原子数超出 ONNX 套件支持范围 (1..96)".to_string());
    }
    let (x_flat, b_flat) = encode_graph_tensors(g);
    let raw: Vec<f32> = with_cached_session(onnx_path, |session| {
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
            .map_err(|e| format!("专精 ONNX 推理失败: {e}"))?;
        let (_, slice) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("提取专精 ONNX 输出失败: {e}"))?;
        Ok(slice.to_vec())
    })?;
    Ok(raw.into_iter().map(f64::from).collect())
}

pub fn predict_suite_model_offline_impl(
    app: &AppHandle,
    model_key: &str,
    smiles: &str,
) -> Result<SpecializedPredictionResult, String> {
    let spec = SPECIALIZED_MODELS
        .iter()
        .find(|s| s.key == model_key)
        .ok_or_else(|| format!("未知的 ONNX 模型键: {model_key}"))?;
    let path = resolve_suite_model_path(app, spec.folder, spec.filename)
        .ok_or_else(|| format!("未检测到本地 {} 模型，请在本地引擎面板一键下载", spec.name))?;
    let t0 = Instant::now();
    let g = parse_smiles(smiles, model_key).map_err(|e| format!("解析 SMILES 失败: {e}"))?;
    let values = predict_specialized_from_path(&path, &g)?;
    Ok(SpecializedPredictionResult {
        model_key: spec.key.to_string(),
        model_id: format!("Carbene-{}-v1", spec.folder),
        values,
        elapsed_ms: t0.elapsed().as_millis() as u64,
    })
}

fn resolve_writable_models_root(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let cand = dir.join("sidecar").join("models");
            if std::fs::create_dir_all(&cand).is_ok() {
                return Ok(cand);
            }
        }
    }
    let (data_root, _) = resolve_data_root(app)?;
    let cand = data_root.join("sidecar").join("models");
    std::fs::create_dir_all(&cand).map_err(|e| format!("创建模型目录失败: {e}"))?;
    Ok(cand)
}

fn lookup_downloadable_onnx(model_key: &str) -> Option<(&'static str, &'static str)> {
    match model_key {
        "graphedit" => Some(("GraphEdit-BE", "graphedit_be.onnx")),
        "retroedit" => Some(("RetroEdit-BE", "retroedit_be.onnx")),
        "physchem" => Some(("Physchem-GNN", "physchem_gnn.onnx")),
        "spectra" => Some(("Spectra-GNN", "spectra_gnn.onnx")),
        "reactivity" => Some(("Reactivity-GNN", "reactivity_gnn.onnx")),
        "barrier" => Some(("Barrier-GNN", "barrier_gnn.onnx")),
        other => SPECIALIZED_MODELS
            .iter()
            .find(|s| s.key == other)
            .map(|s| (s.folder, s.filename)),
    }
}

fn normalize_proxy_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // 处理 Windows `http=127.0.0.1:7890;https=127.0.0.1:7890` 格式
    let picked = if trimmed.contains('=') {
        let mut https_val = None;
        let mut http_val = None;
        for part in trimmed.split(';') {
            let mut kv = part.splitn(2, '=');
            if let (Some(k), Some(v)) = (kv.next(), kv.next()) {
                let kl = k.trim().to_ascii_lowercase();
                let vt = v.trim();
                if kl == "https" && !vt.is_empty() {
                    https_val = Some(vt);
                } else if kl == "http" && !vt.is_empty() {
                    http_val = Some(vt);
                }
            }
        }
        https_val.or(http_val)?
    } else {
        trimmed
    };
    if picked.contains("://") {
        Some(picked.to_string())
    } else {
        Some(format!("http://{picked}"))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkProxyStatus {
    pub mode: String,
    pub url: String,
    pub effective_proxy: Option<String>,
    pub system_proxy: Option<String>,
}

#[derive(Debug, Clone)]
struct NetworkProxyState {
    mode: String,
    url: String,
}

fn network_proxy_store() -> &'static RwLock<NetworkProxyState> {
    static STORE: OnceLock<RwLock<NetworkProxyState>> = OnceLock::new();
    STORE.get_or_init(|| {
        RwLock::new(NetworkProxyState {
            mode: "system".to_string(),
            url: String::new(),
        })
    })
}

pub fn set_network_proxy_config(mode: &str, url: &str) -> NetworkProxyStatus {
    let norm_mode = match mode.trim().to_ascii_lowercase().as_str() {
        "none" | "off" | "direct" => "none",
        "manual" | "custom" => "manual",
        _ => "system",
    }
    .to_string();
    let norm_url = url.trim().to_string();
    if let Ok(mut guard) = network_proxy_store().write() {
        guard.mode = norm_mode;
        guard.url = norm_url;
    }
    get_network_proxy_status()
}

pub fn get_network_proxy_status() -> NetworkProxyStatus {
    let (mode, url) = network_proxy_store()
        .read()
        .map(|g| (g.mode.clone(), g.url.clone()))
        .unwrap_or_else(|_| ("system".to_string(), String::new()));
    let system_proxy = detect_system_proxy();
    let effective_proxy = match mode.as_str() {
        "none" => None,
        "manual" => normalize_proxy_url(&url),
        _ => system_proxy.clone(),
    };
    NetworkProxyStatus {
        mode,
        url,
        effective_proxy,
        system_proxy,
    }
}

pub fn resolve_effective_proxy() -> Option<String> {
    let (mode, url) = network_proxy_store()
        .read()
        .map(|g| (g.mode.clone(), g.url.clone()))
        .unwrap_or_else(|_| ("system".to_string(), String::new()));
    match mode.as_str() {
        "none" => None,
        "manual" => normalize_proxy_url(&url),
        _ => detect_system_proxy(),
    }
}

fn is_loopback_target(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    let rest = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
        .unwrap_or(&lower);
    let host_port = rest.split('/').next().unwrap_or("");
    let host = if host_port.starts_with('[') {
        host_port.split(']').next().unwrap_or("").trim_start_matches('[')
    } else {
        host_port.split(':').next().unwrap_or("")
    };
    matches!(host, "localhost" | "127.0.0.1" | "::1" | "0.0.0.0")
}

pub fn apply_network_proxy(builder: reqwest::ClientBuilder) -> reqwest::ClientBuilder {
    if let Some(proxy_url) = resolve_effective_proxy() {
        if let Ok(p) = reqwest::Proxy::all(&proxy_url) {
            return builder.proxy(p);
        }
    }
    builder.no_proxy()
}

pub fn apply_network_proxy_for_url(
    builder: reqwest::ClientBuilder,
    target_url: &str,
) -> reqwest::ClientBuilder {
    if is_loopback_target(target_url) {
        return builder.no_proxy();
    }
    apply_network_proxy(builder)
}

fn detect_system_proxy() -> Option<String> {
    for key in ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"] {
        if let Ok(val) = std::env::var(key) {
            if let Some(u) = normalize_proxy_url(&val) {
                return Some(u);
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        if let Ok(out) = std::process::Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if out.status.success() {
                let txt = String::from_utf8_lossy(&out.stdout);
                let mut enabled = false;
                let mut server: Option<String> = None;
                for line in txt.lines() {
                    let t = line.trim();
                    if t.starts_with("ProxyEnable") && (t.ends_with("0x1") || t.ends_with(" 1")) {
                        enabled = true;
                    } else if t.starts_with("ProxyServer") {
                        let parts: Vec<&str> = t.split_whitespace().collect();
                        if parts.len() >= 3 {
                            server = Some(parts[2..].join(" "));
                        }
                    }
                }
                if enabled {
                    if let Some(s) = server {
                        return normalize_proxy_url(&s);
                    }
                }
            }
        }
    }
    None
}

fn format_reqwest_error(e: &reqwest::Error) -> String {
    let mut parts = vec![e.to_string()];
    let mut src: Option<&dyn std::error::Error> = std::error::Error::source(e);
    while let Some(s) = src {
        let msg = s.to_string();
        if !parts.iter().any(|p| p.contains(&msg)) {
            parts.push(msg);
        }
        src = s.source();
    }
    parts.join(" -> ")
}

fn normalize_mirror_prefix(raw: &str) -> Option<String> {
    let t = raw.trim();
    if t.is_empty() {
        return None;
    }
    let with_scheme = if t.starts_with("http://") || t.starts_with("https://") {
        t.to_string()
    } else {
        format!("https://{t}")
    };
    if with_scheme.ends_with('/') {
        Some(with_scheme)
    } else {
        Some(format!("{with_scheme}/"))
    }
}

pub async fn download_onnx_suite_model_impl(
    app: &AppHandle,
    model_key: &str,
    mirror_mode: Option<&str>,
    mirror_urls: Option<&[String]>,
) -> Result<OnnxSuiteStatus, String> {
    let (folder, filename) = lookup_downloadable_onnx(model_key)
        .ok_or_else(|| format!("模型 {model_key} 不支持单文件 ONNX 直链下载"))?;
    let root = resolve_writable_models_root(app)?;
    let dest_dir = root.join(folder);
    std::fs::create_dir_all(&dest_dir).map_err(|e| format!("创建目录失败: {e}"))?;
    let dest_path = dest_dir.join(filename);
    let primary_url = format!("{RELEASE_ASSET_BASE}/{filename}");
    let fallback_url = format!("{FALLBACK_RELEASE_ASSET_BASE}/{filename}");

    let mode = mirror_mode.unwrap_or("auto").trim().to_ascii_lowercase();
    let configured_mirrors: Vec<String> = mirror_urls
        .unwrap_or(&[])
        .iter()
        .filter_map(|u| normalize_mirror_prefix(u))
        .collect();
    let effective_mirrors: Vec<String> = if configured_mirrors.is_empty() && mode == "auto" {
        DEFAULT_DOWNLOAD_MIRRORS.iter().map(|s| s.to_string()).collect()
    } else {
        configured_mirrors
    };

    if mode == "manual" && effective_mirrors.is_empty() {
        return Err("已开启手动镜像模式，但镜像网址列表为空，请在「设置 → 模型下载与镜像加速」中添加或重置默认镜像".to_string());
    }

    let sys_proxy = resolve_effective_proxy();
    let direct_client = reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(45))
        .user_agent(concat!("Carbene-Desktop/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("创建直连客户端失败: {e}"))?;
    let proxy_client = if let Some(ref p) = sys_proxy {
        reqwest::Proxy::all(p)
            .ok()
            .and_then(|pr| {
                reqwest::Client::builder()
                    .proxy(pr)
                    .timeout(std::time::Duration::from_secs(45))
                    .user_agent(concat!("Carbene-Desktop/", env!("CARGO_PKG_VERSION")))
                    .build()
                    .ok()
            })
    } else {
        None
    };

    // (完整 URL, 是否优先使用系统代理客户端, 来源标签)
    let mut attempts: Vec<(String, bool, String)> = Vec::new();
    match mode.as_str() {
        "off" => {
            if proxy_client.is_some() {
                attempts.push((primary_url.clone(), true, "系统代理直连".into()));
                attempts.push((fallback_url.clone(), true, "系统代理兜底".into()));
            }
            attempts.push((primary_url.clone(), false, "GitHub 直连".into()));
            attempts.push((fallback_url.clone(), false, "GitHub 兜底".into()));
        }
        "manual" => {
            for m in &effective_mirrors {
                attempts.push((format!("{m}{primary_url}"), false, format!("镜像 {m}")));
            }
            if proxy_client.is_some() {
                for m in &effective_mirrors {
                    attempts.push((format!("{m}{primary_url}"), true, format!("代理+镜像 {m}")));
                }
            }
        }
        _ => {
            // 智能模式：若检测到系统代理，先尝试代理直连 GitHub；同时遍历镜像直连与无代理兜底
            if proxy_client.is_some() {
                attempts.push((primary_url.clone(), true, "系统代理直连".into()));
            }
            for m in &effective_mirrors {
                attempts.push((format!("{m}{primary_url}"), false, format!("镜像 {m}")));
            }
            attempts.push((primary_url.clone(), false, "GitHub 直连".into()));
            if proxy_client.is_some() {
                attempts.push((fallback_url.clone(), true, "系统代理兜底".into()));
            }
            attempts.push((fallback_url.clone(), false, "GitHub 兜底".into()));
        }
    }

    let mut errors: Vec<String> = Vec::new();
    let mut downloaded_bytes: Option<Vec<u8>> = None;

    for (url, use_proxy, tag) in attempts {
        let client = if use_proxy {
            proxy_client.as_ref().unwrap_or(&direct_client)
        } else {
            &direct_client
        };
        match client.get(&url).send().await {
            Ok(resp) => {
                if !resp.status().is_success() {
                    errors.push(format!("[{tag}] HTTP {}", resp.status()));
                    continue;
                }
                match resp.bytes().await {
                    Ok(bytes) if bytes.len() >= 4096 => {
                        downloaded_bytes = Some(bytes.to_vec());
                        break;
                    }
                    Ok(bytes) => {
                        errors.push(format!("[{tag}] 文件体积异常 ({} B)", bytes.len()));
                    }
                    Err(e) => {
                        errors.push(format!("[{tag}] 读取数据失败: {}", format_reqwest_error(&e)));
                    }
                }
            }
            Err(e) => {
                errors.push(format!("[{tag}] {}", format_reqwest_error(&e)));
            }
        }
    }

    let bytes = downloaded_bytes.ok_or_else(|| {
        let preview = errors.iter().take(3).cloned().collect::<Vec<_>>().join("；");
        format!("下载 {filename} 失败（已尝试所有可用线路）：{preview}")
    })?;

    let tmp_path = dest_path.with_extension("onnx.tmp");
    std::fs::write(&tmp_path, &bytes).map_err(|e| format!("写入临时文件失败: {e}"))?;
    std::fs::rename(&tmp_path, &dest_path).map_err(|e| format!("替换模型文件失败: {e}"))?;
    Ok(get_onnx_suite_status(app))
}

pub async fn download_onnx_suite_tier_impl(
    app: &AppHandle,
    tier: &str,
    mirror_mode: Option<&str>,
    mirror_urls: Option<&[String]>,
) -> Result<OnnxSuiteStatus, String> {
    let status = get_onnx_suite_status(app);
    let targets: Vec<String> = status
        .models
        .into_iter()
        .filter(|m| {
            !m.installed
                && m.key != "reaction_t5"
                && match tier {
                    "lite" => m.tier == "lite",
                    "standard" => m.tier == "lite" || m.tier == "standard",
                    _ => true,
                }
        })
        .map(|m| m.key)
        .collect();
    for key in targets {
        download_onnx_suite_model_impl(app, &key, mirror_mode, mirror_urls).await?;
    }
    Ok(get_onnx_suite_status(app))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub current_sha: String,
    pub latest_sha: Option<String>,
    /// `"newer_version"` | `"newer_build"` | `"up_to_date"`
    pub update_reason: String,
    pub asset_updated_at: Option<String>,
    pub asset_size: Option<u64>,
    pub release_notes: String,
    pub release_url: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
}

fn parse_rfc3339_epoch(raw: &str) -> Option<i64> {
    // Expect YYYY-MM-DDTHH:MM:SSZ (Howard Hinnant civil-from-days inverse, zero deps)
    let b = raw.trim().as_bytes();
    if b.len() < 19 || b[4] != b'-' || b[7] != b'-' || (b[10] != b'T' && b[10] != b' ') {
        return None;
    }
    let s = raw.trim();
    let y: i64 = s.get(0..4)?.parse().ok()?;
    let m: i64 = s.get(5..7)?.parse().ok()?;
    let d: i64 = s.get(8..10)?.parse().ok()?;
    let hh: i64 = s.get(11..13)?.parse().ok()?;
    let mm: i64 = s.get(14..16)?.parse().ok()?;
    let ss: i64 = s.get(17..19)?.parse().ok()?;
    let y_adj = y - if m <= 2 { 1 } else { 0 };
    let era = y_adj.div_euclid(400);
    let yoe = y_adj - era * 400;
    let m_adj = m + if m > 2 { -3 } else { 9 };
    let doy = (153 * m_adj + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(days * 86400 + hh * 3600 + mm * 60 + ss)
}

fn compare_semver(a: &str, b: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let parse = |raw: &str| -> ((u64, u64, u64), Vec<String>) {
        let cleaned = raw.trim().trim_start_matches(['v', 'V']);
        let without_build = cleaned.split('+').next().unwrap_or(cleaned);
        let (core, pre_str) = match without_build.split_once('-') {
            Some((c, p)) => (c, Some(p)),
            None => (without_build, None),
        };
        let mut parts = core.split('.');
        let major = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        let minor = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        let patch = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        let pre = pre_str
            .map(|p| p.split('.').filter(|s| !s.is_empty()).map(|s| s.to_string()).collect())
            .unwrap_or_default();
        ((major, minor, patch), pre)
    };
    let (ca, pa) = parse(a);
    let (cb, pb) = parse(b);
    match ca.cmp(&cb) {
        Ordering::Equal => {}
        ord => return ord,
    }
    match (pa.is_empty(), pb.is_empty()) {
        (true, true) => Ordering::Equal,
        (true, false) => Ordering::Greater,
        (false, true) => Ordering::Less,
        (false, false) => {
            for (ia, ib) in pa.iter().zip(pb.iter()) {
                let ord = match (ia.parse::<u64>(), ib.parse::<u64>()) {
                    (Ok(na), Ok(nb)) => na.cmp(&nb),
                    (Ok(_), Err(_)) => Ordering::Less,
                    (Err(_), Ok(_)) => Ordering::Greater,
                    (Err(_), Err(_)) => ia.cmp(ib),
                };
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            pa.len().cmp(&pb.len())
        }
    }
}

fn build_updater_client(timeout_secs: u64, use_proxy: bool) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .user_agent("Carbene-Updater/1.0");
    if use_proxy {
        if let Some(proxy_url) = resolve_effective_proxy() {
            if let Ok(p) = reqwest::Proxy::all(&proxy_url) {
                builder = builder.proxy(p);
            } else {
                builder = builder.no_proxy();
            }
        } else {
            builder = builder.no_proxy();
        }
    } else {
        builder = builder.no_proxy();
    }
    builder.build().map_err(|e| format!("初始化网络客户端失败: {e}"))
}

pub async fn check_app_update_impl() -> Result<AppUpdateInfo, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let api_url = "https://api.github.com/repos/Moscenk/Carbene/releases/latest";

    let mut last_err = String::new();
    let mut payload: Option<serde_json::Value> = None;
    for use_proxy in [true, false] {
        let client = match build_updater_client(20, use_proxy) {
            Ok(c) => c,
            Err(e) => {
                last_err = e;
                continue;
            }
        };
        match client
            .get(api_url)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                match resp.json::<serde_json::Value>().await {
                    Ok(v) => {
                        payload = Some(v);
                        break;
                    }
                    Err(e) => last_err = format!("解析更新信息失败: {e}"),
                }
            }
            Ok(resp) => {
                last_err = format!("GitHub API 返回 HTTP {}", resp.status().as_u16());
            }
            Err(e) => {
                last_err = format_reqwest_error(&e);
            }
        }
    }

    let json = payload.ok_or_else(|| format!("检查更新失败：{last_err}"))?;
    let tag_name = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(&current);
    let latest = tag_name.trim().trim_start_matches(['v', 'V']).to_string();
    let release_url = json
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or("https://github.com/Moscenk/Carbene/releases/latest")
        .to_string();
    let release_notes = json
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    let mut download_url: Option<String> = None;
    let mut asset_name: Option<String> = None;
    let mut asset_updated_at: Option<String> = None;
    let mut asset_size: Option<u64> = None;
    if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
        // 优先匹配独立可执行文件 Carbene.exe（无损替换保留全部配置/模型/数据）
        for prefer_exact in [true, false] {
            for asset in assets {
                let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let url = asset
                    .get("browser_download_url")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let lower = name.to_ascii_lowercase();
                let is_match = if prefer_exact {
                    lower == "carbene.exe" || (lower.contains("portable") && lower.ends_with(".exe"))
                } else {
                    lower.ends_with(".exe") && !lower.contains("setup")
                };
                if is_match && !url.is_empty() {
                    download_url = Some(url.to_string());
                    asset_name = Some(name.to_string());
                    asset_updated_at = asset
                        .get("updated_at")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    asset_size = asset.get("size").and_then(|v| v.as_u64());
                    break;
                }
            }
            if download_url.is_some() {
                break;
            }
        }
    }

    // Fetch exact tag commit SHA (handles force-updated same-version releases)
    let current_sha = option_env!("CARBENE_BUILD_SHA").unwrap_or("dev").to_string();
    let build_epoch: i64 = option_env!("CARBENE_BUILD_EPOCH")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let mut latest_sha: Option<String> = None;
    let ref_url = format!(
        "https://api.github.com/repos/Moscenk/Carbene/git/ref/tags/{}",
        tag_name.trim()
    );
    if let Ok(client) = build_updater_client(12, true) {
        if let Ok(resp) = client
            .get(&ref_url)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(rj) = resp.json::<serde_json::Value>().await {
                    let obj_type = rj.pointer("/object/type").and_then(|v| v.as_str()).unwrap_or("");
                    let obj_sha = rj.pointer("/object/sha").and_then(|v| v.as_str()).unwrap_or("");
                    if obj_type == "tag" {
                        if let Some(tag_obj_url) = rj.pointer("/object/url").and_then(|v| v.as_str()) {
                            if let Ok(tr) = client
                                .get(tag_obj_url)
                                .header("Accept", "application/vnd.github+json")
                                .send()
                                .await
                            {
                                if let Ok(tj) = tr.json::<serde_json::Value>().await {
                                    if let Some(cs) = tj.pointer("/object/sha").and_then(|v| v.as_str()) {
                                        latest_sha = Some(cs.chars().take(12).collect());
                                    }
                                }
                            }
                        }
                    } else if !obj_sha.is_empty() {
                        latest_sha = Some(obj_sha.chars().take(12).collect());
                    }
                }
            }
        }
    }

    let asset_epoch = asset_updated_at
        .as_deref()
        .and_then(parse_rfc3339_epoch)
        .unwrap_or(0);
    let cmp = compare_semver(&latest, &current);
    let update_reason = if cmp == std::cmp::Ordering::Greater {
        "newer_version".to_string()
    } else if cmp == std::cmp::Ordering::Equal {
        let sha_diff = match latest_sha.as_deref() {
            Some(ls) if current_sha != "dev" && !current_sha.is_empty() => {
                let lc = current_sha.to_ascii_lowercase();
                let lr = ls.to_ascii_lowercase();
                !lr.starts_with(&lc) && !lc.starts_with(&lr)
            }
            _ => false,
        };
        let ts_newer = build_epoch > 0 && asset_epoch > build_epoch + 180;
        if sha_diff || ts_newer {
            "newer_build".to_string()
        } else {
            "up_to_date".to_string()
        }
    } else {
        "up_to_date".to_string()
    };
    let has_update = update_reason != "up_to_date";

    Ok(AppUpdateInfo {
        current_version: current,
        latest_version: latest,
        has_update,
        current_sha,
        latest_sha,
        update_reason,
        asset_updated_at,
        asset_size,
        release_notes,
        release_url,
        download_url,
        asset_name,
    })
}

pub async fn download_and_apply_update_impl(
    app: Option<&tauri::AppHandle>,
    download_url: &str,
    mirror_mode: Option<&str>,
    mirror_urls: Option<&[String]>,
) -> Result<String, String> {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, download_url, mirror_mode, mirror_urls);
        return Err("一键原地热更新当前仅支持 Windows 桌面端，请前往发布页手动下载安装包。".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let current_exe =
            std::env::current_exe().map_err(|e| format!("无法定位当前程序路径: {e}"))?;
        let exe_dir = current_exe
            .parent()
            .ok_or_else(|| "无法解析当前程序所在目录".to_string())?;
        let staged_exe = exe_dir.join("Carbene.update.new.exe");

        let mode = mirror_mode.unwrap_or("auto").trim().to_ascii_lowercase();
        let configured_mirrors: Vec<String> = mirror_urls
            .unwrap_or(&[])
            .iter()
            .filter_map(|u| normalize_mirror_prefix(u))
            .collect();
        let active_mirrors: Vec<String> = if configured_mirrors.is_empty() {
            DEFAULT_DOWNLOAD_MIRRORS
                .iter()
                .map(|m| m.to_string())
                .collect()
        } else {
            configured_mirrors
        };

        let mut candidates: Vec<(String, bool, String)> = Vec::new();
        if mode == "manual" {
            for m in &active_mirrors {
                candidates.push((format!("{m}{download_url}"), false, format!("镜像 {m}")));
            }
            candidates.push((download_url.to_string(), true, "直连/代理".to_string()));
        } else if mode == "off" {
            candidates.push((download_url.to_string(), true, "直连/代理".to_string()));
            candidates.push((download_url.to_string(), false, "纯直连".to_string()));
        } else {
            candidates.push((download_url.to_string(), true, "直连/代理".to_string()));
            for m in &active_mirrors {
                candidates.push((format!("{m}{download_url}"), false, format!("镜像 {m}")));
            }
        }

        let mut downloaded: Option<Vec<u8>> = None;
        let mut errors: Vec<String> = Vec::new();
        for (url, use_proxy, tag) in candidates {
            let client = match build_updater_client(300, use_proxy) {
                Ok(c) => c,
                Err(e) => {
                    errors.push(format!("[{tag}] {e}"));
                    continue;
                }
            };
            match client.get(&url).send().await {
                Ok(resp) if resp.status().is_success() => {
                    use futures_util::StreamExt;
                    use tauri::Emitter;
                    let total = resp.content_length().unwrap_or(0);
                    let mut buf: Vec<u8> = Vec::with_capacity(total.min(64 * 1024 * 1024) as usize);
                    let mut stream = resp.bytes_stream();
                    let mut last_pct: u64 = 0;
                    let mut read_err: Option<String> = None;
                    while let Some(chunk) = stream.next().await {
                        match chunk {
                            Ok(c) => {
                                buf.extend_from_slice(&c);
                                if total > 0 {
                                    let pct = ((buf.len() as u64) * 100 / total).min(100);
                                    if pct >= last_pct + 2 || pct == 100 {
                                        last_pct = pct;
                                        if let Some(a) = app {
                                            let _ = a.emit(
                                                "carbene://update-progress",
                                                serde_json::json!({
                                                    "downloaded": buf.len(),
                                                    "total": total,
                                                    "percent": pct,
                                                }),
                                            );
                                        }
                                    }
                                }
                            }
                            Err(e) => {
                                read_err = Some(format_reqwest_error(&e));
                                break;
                            }
                        }
                    }
                    if let Some(re) = read_err {
                        errors.push(format!("[{tag}] 读取失败: {re}"));
                    } else if buf.len() > 1_000_000 && &buf[0..2] == b"MZ" {
                        downloaded = Some(buf);
                        break;
                    } else {
                        errors.push(format!("[{tag}] 下载文件校验失败 ({} B)", buf.len()));
                    }
                }
                Ok(resp) => errors.push(format!("[{tag}] HTTP {}", resp.status().as_u16())),
                Err(e) => errors.push(format!("[{tag}] {}", format_reqwest_error(&e))),
            }
        }

        let bytes = downloaded.ok_or_else(|| {
            format!(
                "下载更新程序失败：{}",
                errors.iter().take(3).cloned().collect::<Vec<_>>().join("；")
            )
        })?;
        std::fs::write(&staged_exe, &bytes)
            .map_err(|e| format!("写入更新临时文件失败（请确认程序目录可写）: {e}"))?;

        let pid = std::process::id();
        let script_path = std::env::temp_dir().join(format!("carbene_update_{pid}.cmd"));
        let target_str = current_exe.to_string_lossy();
        let staged_str = staged_exe.to_string_lossy();
        let script = format!(
            "@echo off\r\n\
            setlocal\r\n\
            for /L %%i in (1,1,25) do (\r\n\
              tasklist /FI \"PID eq {pid}\" 2>nul | find /I \"{pid}\" >nul\r\n\
              if errorlevel 1 goto :swap\r\n\
              timeout /t 1 /nobreak >nul\r\n\
            )\r\n\
            :swap\r\n\
            for /L %%j in (1,1,15) do (\r\n\
              move /Y \"{staged_str}\" \"{target_str}\" >nul 2>&1\r\n\
              if not errorlevel 1 goto :launch\r\n\
              timeout /t 1 /nobreak >nul\r\n\
            )\r\n\
            :launch\r\n\
            start \"\" \"{target_str}\"\r\n\
            del /F /Q \"%~f0\" >nul 2>&1\r\n"
        );
        std::fs::write(&script_path, script)
            .map_err(|e| format!("生成更新脚本失败: {e}"))?;

        std::process::Command::new("cmd")
            .args(["/C", &script_path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("启动更新器失败: {e}"))?;

        Ok("新版程序已下载并校验通过，即将无损替换并自动重启（保留所有配置、模型与数据文件）".to_string())
    }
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
            if let Some(mp) = res.mp_c {
                assert!(mp.is_finite() && mp > -200.0 && mp < 0.0, "unexpected ethanol mp_c={mp}");
            } else {
                panic!("expected Physchem-GNN v2 mp_c output for ethanol");
            }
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

        // 5. Reactivity-GNN (Extended +4)
        let rx_path = root.join("Reactivity-GNN").join("reactivity_gnn.onnx");
        if rx_path.is_file() {
            let etoh = parse_smiles("CCO", "etoh3").expect("parse ethanol");
            let res = predict_reactivity_from_path(&rx_path, &etoh)
                .expect("Reactivity-GNN ort inference failed");
            assert_eq!(res.atoms.len(), 3);
            assert!(res.homo_ev.is_finite() && res.lumo_ev.is_finite());
        }

        // 6. Barrier-GNN (Lite)
        let br_path = root.join("Barrier-GNN").join("barrier_gnn.onnx");
        if br_path.is_file() {
            let etoh = parse_smiles("CC(=O)OCC", "etoac").expect("parse etoac");
            let res = predict_barrier_from_path(&br_path, &etoh)
                .expect("Barrier-GNN ort inference failed");
            assert!(res.barrier_kj_mol.is_finite() && res.barrier_kj_mol > 10.0 && res.barrier_kj_mol < 200.0);
            assert!(!res.solvents.is_empty());
        }

        // 7..31. All 25 specialized GNN ONNX models (Lite 16 / Standard 24 / Extended 32)
        let probe = parse_smiles("CC(=O)OCC", "probe_etoac").expect("parse etoac");
        let mut verified_specialized = 0usize;
        for spec in SPECIALIZED_MODELS {
            let p = root.join(spec.folder).join(spec.filename);
            if p.is_file() {
                let vals = predict_specialized_from_path(&p, &probe)
                    .unwrap_or_else(|e| panic!("{} ort inference failed: {e}", spec.name));
                assert!(!vals.is_empty(), "{} emitted empty output", spec.name);
                assert!(
                    vals.iter().all(|v| v.is_finite()),
                    "{} emitted non-finite values",
                    spec.name
                );
                verified_specialized += 1;
            }
        }
        assert!(
            verified_specialized == 0 || verified_specialized == SPECIALIZED_MODELS.len(),
            "Expected all {} specialized models or none, got {}",
            SPECIALIZED_MODELS.len(),
            verified_specialized
        );
    }
}
