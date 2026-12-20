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

const RELEASE_ASSET_BASE: &str = "https://github.com/Moscenk/Carbene/releases/latest/download";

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
            task: "多任务理化与热力学性质（LogP/LogS/pKa/Bp/ΔHf）".to_string(),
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
        .ok_or_else(|| "未检测到本地 Reactivity-GNN ONNX 模型（Extended 档内置）".to_string())?;
    let g = parse_smiles(smiles, "reactivity").map_err(|e| format!("解析 SMILES 失败: {e}"))?;
    predict_reactivity_from_path(&path, &g)
}

pub fn predict_barrier_offline_impl(
    app: &AppHandle,
    smiles: &str,
) -> Result<BarrierPredictionResult, String> {
    let path = resolve_suite_model_path(app, "Barrier-GNN", "barrier_gnn.onnx")
        .ok_or_else(|| "未检测到本地 Barrier-GNN ONNX 模型（Extended 档内置）".to_string())?;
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

pub async fn download_onnx_suite_model_impl(
    app: &AppHandle,
    model_key: &str,
) -> Result<OnnxSuiteStatus, String> {
    let (folder, filename) = lookup_downloadable_onnx(model_key)
        .ok_or_else(|| format!("模型 {model_key} 不支持单文件 ONNX 直链下载"))?;
    let root = resolve_writable_models_root(app)?;
    let dest_dir = root.join(folder);
    std::fs::create_dir_all(&dest_dir).map_err(|e| format!("创建目录失败: {e}"))?;
    let dest_path = dest_dir.join(filename);
    let url = format!("{RELEASE_ASSET_BASE}/{filename}");

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(90))
        .user_agent("Carbene-Desktop/0.9.2")
        .build()
        .map_err(|e| format!("创建下载客户端失败: {e}"))?;

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("下载 {filename} 失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("下载 {filename} 返回 HTTP {}", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("读取 {filename} 数据失败: {e}"))?;
    if bytes.len() < 4096 {
        return Err(format!("下载文件 {filename} 体积异常 ({} B)", bytes.len()));
    }
    let tmp_path = dest_path.with_extension("onnx.tmp");
    std::fs::write(&tmp_path, &bytes).map_err(|e| format!("写入临时文件失败: {e}"))?;
    std::fs::rename(&tmp_path, &dest_path).map_err(|e| format!("替换模型文件失败: {e}"))?;
    Ok(get_onnx_suite_status(app))
}

pub async fn download_onnx_suite_tier_impl(
    app: &AppHandle,
    tier: &str,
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
        download_onnx_suite_model_impl(app, &key).await?;
    }
    Ok(get_onnx_suite_status(app))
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
