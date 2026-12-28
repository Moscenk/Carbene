//! 轻量化图编辑模型引擎（Built-in BE-Matrix 核心 + 可选 GraphEdit-BE ONNX 扩展）：
//! - 核心内置：纯 Rust `chem-core` BE 矩阵极性键变推演，100% 严格原子守恒与价态合法性校验，零外部权重。
//! - 可选 ONNX 扩展：加载 `GraphEdit-BE/graphedit_be.onnx`（~1-5 MB 级纯稠密 Transformer），
//!   预测每对原子的对称键级变化矩阵 `ΔB[i,j] ∈ {-2,-1,0,+1,+2}` 与电荷迁移 `Δq[i]`，
//!   在严格原子守恒门控下输出 Top-K 守恒候选与 `ReactionT5v2` 构成“图 + 序列”异构交叉比对。

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

use chem_core::{
    to_canonical_smiles, AtomNode, BondEdge, BondStereo, ChemGraph,
};
use ort::session::{Session, SessionInputValue};
use ort::value::Tensor;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::sidecar_rxn::{ensure_ort_dylib, get_ort_env};
use crate::storage::resolve_data_root;

pub const GRAPHEDIT_MODEL_ID: &str = "Carbene-GraphEdit-BE-v1";
pub const GRAPHEDIT_ONNX_URL: &str =
    "https://github.com/Moscenk/Carbene/releases/latest/download/graphedit_be.onnx";

const FEATURE_DIM: usize = 16;
const DELTA_B_CLASSES: [i32; 5] = [-2, -1, 0, 1, 2];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEditModelStatus {
    pub installed: bool,
    pub onnx_ready: bool,
    pub builtin_core_ready: bool,
    pub model_dir: String,
    pub model_path: Option<String>,
    pub model_id: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEditCandidate {
    pub smiles: String,
    pub score: f64,
    pub engine: String,
    pub edit_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEditPredictionResult {
    pub engine: String,
    pub model_id: String,
    pub candidates: Vec<GraphEditCandidate>,
    pub elapsed_ms: u64,
}

struct CachedGraphEditEngine {
    model_path: PathBuf,
    session: Session,
}

static GRAPHEDIT_CACHE: OnceLock<Mutex<Option<CachedGraphEditEngine>>> = OnceLock::new();

pub(crate) fn clear_graphedit_cache() {
    if let Some(m) = GRAPHEDIT_CACHE.get() {
        if let Ok(mut g) = m.lock() {
            *g = None;
        }
    }
}

fn resolve_graphedit_dir_from(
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
    if let Some(ed) = exe_dir {
        for cand in [
            ed.join("sidecar").join("models").join("GraphEdit-BE"),
            ed.join("data").join("models").join("GraphEdit-BE"),
        ] {
            if find_graphedit_onnx_in_dir(&cand).is_some() {
                return cand;
            }
        }
    }
    for cand in [
        data_root.join("sidecar").join("models").join("GraphEdit-BE"),
        data_root.join("models").join("GraphEdit-BE"),
    ] {
        if find_graphedit_onnx_in_dir(&cand).is_some() {
            return cand;
        }
    }
    data_root.join("models").join("GraphEdit-BE")
}

pub fn resolve_graphedit_model_dir(
    app: &AppHandle,
    custom_dir: Option<&str>,
) -> Result<PathBuf, String> {
    let (data_root, _) = resolve_data_root(app)?;
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    Ok(resolve_graphedit_dir_from(
        exe_dir.as_deref(),
        &data_root,
        custom_dir,
    ))
}

pub fn find_graphedit_onnx_in_dir(dir: &Path) -> Option<PathBuf> {
    for name in ["graphedit_be.onnx", "graphedit_be_int8.onnx", "model.onnx"] {
        let p = dir.join(name);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

pub fn get_graphedit_model_status(
    app: &AppHandle,
    custom_dir: Option<&str>,
) -> GraphEditModelStatus {
    let model_dir = resolve_graphedit_model_dir(app, custom_dir)
        .unwrap_or_else(|_| PathBuf::from("data/models/GraphEdit-BE"));
    let onnx_file = find_graphedit_onnx_in_dir(&model_dir);
    let installed = onnx_file.is_some();
    GraphEditModelStatus {
        installed,
        onnx_ready: installed,
        builtin_core_ready: true,
        model_dir: model_dir.to_string_lossy().to_string(),
        model_path: onnx_file.as_ref().map(|p| p.to_string_lossy().to_string()),
        model_id: GRAPHEDIT_MODEL_ID.to_string(),
        message: if installed {
            "GraphEdit-BE ONNX 扩展与内置 BE 矩阵核均已就绪（零 Python 严格守恒图编辑）".to_string()
        } else {
            "内置 BE 矩阵图编辑核已就绪；可选挂载 GraphEdit-BE ONNX 扩展以增强双模型交叉比对".to_string()
        },
    }
}

fn load_or_get_graphedit_session(
    onnx_path: &Path,
) -> Result<std::sync::MutexGuard<'static, Option<CachedGraphEditEngine>>, String> {
    let mutex = GRAPHEDIT_CACHE.get_or_init(|| Mutex::new(None));
    let mut guard = mutex
        .lock()
        .map_err(|_| "GraphEdit ONNX 推理缓存锁异常".to_string())?;
    let needs_reload = match guard.as_ref() {
        Some(cached) => cached.model_path != onnx_path,
        None => true,
    };
    if needs_reload {
        let model_dir = onnx_path.parent();
        let env = get_ort_env(model_dir)?;
        let (session, _used_gpu) =
            crate::sidecar_rxn::build_onnx_session_with_accel(env, onnx_path, 2, true)?;
        *guard = Some(CachedGraphEditEngine {
            model_path: onnx_path.to_path_buf(),
            session,
        });
    }
    Ok(guard)
}

fn pauling_en(z: u8) -> f32 {
    match z {
        1 => 2.20,
        3 => 0.98,
        5 => 2.04,
        6 => 2.55,
        7 => 3.04,
        8 => 3.44,
        9 => 3.98,
        11 => 0.93,
        12 => 1.31,
        13 => 1.61,
        14 => 1.90,
        15 => 2.19,
        16 => 2.58,
        17 => 3.16,
        19 => 0.82,
        35 => 2.96,
        53 => 2.66,
        _ => 2.20,
    }
}

/// 合并多份反应物分子图为单个组合图（重新编号 atom.id = 1..=N 便于张量索引）
fn merge_reactant_graphs(reactants: &[ChemGraph]) -> ChemGraph {
    let mut atoms: Vec<AtomNode> = Vec::new();
    let mut bonds: Vec<BondEdge> = Vec::new();
    let mut next_atom_id = 1u32;
    let mut next_bond_id = 1u32;

    for (r_idx, g) in reactants.iter().enumerate() {
        let mut id_map: HashMap<u32, u32> = HashMap::new();
        for a in &g.atoms {
            let new_id = next_atom_id;
            next_atom_id += 1;
            id_map.insert(a.id, new_id);
            let mut cloned = a.clone();
            cloned.id = new_id;
            cloned.pos_2d = [a.pos_2d[0] + (r_idx as f64) * 180.0, a.pos_2d[1]];
            atoms.push(cloned);
        }
        for b in &g.bonds {
            if let (Some(&u), Some(&v)) = (id_map.get(&b.from), id_map.get(&b.to)) {
                let mut cloned_b = b.clone();
                cloned_b.id = next_bond_id;
                next_bond_id += 1;
                cloned_b.from = u;
                cloned_b.to = v;
                bonds.push(cloned_b);
            }
        }
    }

    ChemGraph {
        id: "graphedit-super".to_string(),
        revision: 1,
        atoms,
        bonds,
        overlays: Default::default(),
        stereo: Default::default(),
        coordination: Default::default(),
    }
}

/// 生成与 `scripts/export_graphedit_onnx.py` 100% 对齐的 `atom_features[N*16]` 与 `bond_matrix[N*N]`
pub fn encode_graph_tensors(g: &ChemGraph) -> (Vec<f32>, Vec<f32>) {
    let n = g.atoms.len();
    let mut b_mat = vec![0.0f32; n * n];
    let mut deg = vec![0.0f32; n];
    let mut has_pi = vec![0.0f32; n];
    let mut has_dbl_o = vec![false; n];
    let mut has_hal = vec![false; n];

    let mut idx_by_id = HashMap::with_capacity(n);
    for (idx, a) in g.atoms.iter().enumerate() {
        idx_by_id.insert(a.id, idx);
    }

    for b in &g.bonds {
        let (Some(&u), Some(&v)) = (idx_by_id.get(&b.from), idx_by_id.get(&b.to)) else {
            continue;
        };
        let ord = b.order as f32;
        b_mat[u * n + v] = ord;
        b_mat[v * n + u] = ord;
        deg[u] += 1.0;
        deg[v] += 1.0;
        if ord >= 1.5 {
            has_pi[u] = 1.0;
            has_pi[v] = 1.0;
        }
        if ord >= 2.0 {
            if g.atoms[v].atomic_num == 8 {
                has_dbl_o[u] = true;
            }
            if g.atoms[u].atomic_num == 8 {
                has_dbl_o[v] = true;
            }
        }
        if matches!(g.atoms[v].atomic_num, 17 | 35 | 53) {
            has_hal[u] = true;
        }
        if matches!(g.atoms[u].atomic_num, 17 | 35 | 53) {
            has_hal[v] = true;
        }
    }

    let mut x = vec![0.0f32; n * FEATURE_DIM];
    for (i, a) in g.atoms.iter().enumerate() {
        let z = a.atomic_num;
        let chg = a.formal_charge;
        let ih = a.implicit_h;
        let en = pauling_en(z);
        let is_hal = matches!(z, 9 | 17 | 35 | 53);
        let is_metal = matches!(z, 3 | 11 | 12 | 13 | 19 | 20 | 29 | 30 | 47);
        let is_oh_nh = matches!(z, 7 | 8 | 16) && ih > 0;
        let is_nu = chg < 0 || (matches!(z, 7 | 8 | 16) && !has_dbl_o[i] && chg == 0);
        let is_el = (z == 6 && (has_dbl_o[i] || has_hal[i]))
            || (chg > 0 && !matches!(z, 3 | 11 | 19));
        let is_lg = is_hal && (deg[i] - 1.0).abs() < 0.25;

        let row = &mut x[i * FEATURE_DIM..(i + 1) * FEATURE_DIM];
        row[0] = (z as f32) / 53.0;
        row[1] = (chg as f32) / 2.0;
        row[2] = if a.radical_electrons > 0 { 1.0 } else { 0.0 };
        row[3] = deg[i].min(4.0) / 4.0;
        row[4] = if z == 6 { 1.0 } else { 0.0 };
        row[5] = if z == 7 { 1.0 } else { 0.0 };
        row[6] = if z == 8 { 1.0 } else { 0.0 };
        row[7] = if is_hal { 1.0 } else { 0.0 };
        row[8] = if z == 1 { 1.0 } else { 0.0 };
        row[9] = if is_metal { 1.0 } else { 0.0 };
        row[10] = has_pi[i];
        row[11] = if is_lg { 1.0 } else { 0.0 };
        row[12] = if is_nu { 1.0 } else { 0.0 };
        row[13] = if is_el { 1.0 } else { 0.0 };
        row[14] = if is_oh_nh { 1.0 } else { 0.0 };
        row[15] = en / 4.0;
    }
    (x, b_mat)
}

fn max_allowed_valence(z: u8, charge: i8) -> f64 {
    match (z, charge) {
        (1, _) => 1.0,
        (3 | 11 | 19, _) => 1.0,
        (5, -1) => 4.0,
        (5, _) => 3.0,
        (6, q) if q < 0 => 3.0,
        (6, _) => 4.0,
        (7, q) if q > 0 => 4.0,
        (7, q) if q < 0 => 2.0,
        (7, _) => 3.0,
        (8, q) if q > 0 => 3.0,
        (8, q) if q < 0 => 1.0,
        (8, _) => 2.0,
        (9, _) => 1.0,
        (15, _) => 5.0,
        (16, _) => 6.0,
        (17 | 35 | 53, _) => 1.0,
        _ => 4.0,
    }
}

fn is_valid_closed_shell_valence(z: u8, charge: i8, total_val: f64) -> bool {
    let v = total_val.round() as i32;
    if (total_val - f64::from(v)).abs() > 0.15 {
        return false;
    }
    match (z, charge) {
        (1, 0) => v == 1,
        (1, _) => v == 0,
        (5, -1) => v == 4,
        (5, 0) => v == 3,
        (6, 0) => v == 4,
        (6, -1 | 1) => v == 3,
        (7, 0) => v == 3,
        (7, 1) => v == 4,
        (7, -1) => v == 2,
        (8, 0) => v == 2,
        (8, 1) => v == 3,
        (8, -1) => v == 1,
        (9, 0) => v == 1,
        (9, -1) => v == 0,
        (14, 0) => v == 4,
        (15, 0) => matches!(v, 3 | 5),
        (15, 1) => v == 4,
        (15, -1) => matches!(v, 2 | 4),
        (16, 0) => matches!(v, 2 | 4 | 6),
        (16, 1) => matches!(v, 3 | 5),
        (16, -1) => matches!(v, 1 | 3 | 5),
        (17 | 35 | 53, 0) => matches!(v, 1 | 3 | 5 | 7),
        (17 | 35 | 53, -1) => v == 0,
        _ => total_val <= max_allowed_valence(z, charge) + 0.05,
    }
}

fn has_transition_metal_complex(reactants: &[ChemGraph]) -> bool {
    let is_tm = |z: u8| (21..=30).contains(&z) || (39..=48).contains(&z) || (72..=80).contains(&z);
    for g in reactants {
        if !g.atoms.iter().any(|a| is_tm(a.atomic_num)) {
            continue;
        }
        if !g.coordination.dative_bonds.is_empty() || !g.coordination.multicenter_groups.is_empty() {
            return true;
        }
        let neg_cn = g
            .atoms
            .iter()
            .filter(|a| matches!(a.atomic_num, 6 | 7) && a.formal_charge < 0)
            .count();
        if neg_cn >= 2 || g.atoms.len() >= 6 {
            return true;
        }
    }
    false
}

fn element_signature(g: &ChemGraph) -> BTreeMap<u8, usize> {
    let mut m = BTreeMap::new();
    for a in &g.atoms {
        *m.entry(a.atomic_num).or_insert(0) += 1;
        if a.implicit_h > 0 {
            *m.entry(1).or_insert(0) += a.implicit_h as usize;
        }
    }
    m
}

/// 将稀疏键级矩阵变化应用到组合图，严格校验证价态合法性与总原子守恒并返回 Canonical SMILES
fn materialize_be_edit_candidate(
    super_g: &ChemGraph,
    edits: &[(usize, usize, i32)], // (idx_u, idx_v, delta_order)
    charge_deltas: &[(usize, i8)],
) -> Option<(ChemGraph, String)> {
    let n = super_g.atoms.len();
    let mut b_mat = vec![vec![0.0f64; n]; n];
    let mut idx_by_id = HashMap::with_capacity(n);
    for (idx, a) in super_g.atoms.iter().enumerate() {
        idx_by_id.insert(a.id, idx);
    }
    for b in &super_g.bonds {
        if let (Some(&u), Some(&v)) = (idx_by_id.get(&b.from), idx_by_id.get(&b.to)) {
            b_mat[u][v] = f64::from(b.order);
            b_mat[v][u] = f64::from(b.order);
        }
    }

    for &(u, v, delta) in edits {
        if u >= n || v >= n || u == v {
            return None;
        }
        // 拦截多氟甲基（-CF₃/-CF₂-，BDE > 480 kJ/mol）的室温自发 C–F 断键释放 [F-] 幻觉（如 Tf₂O 乱拆 F⁻）
        if delta < 0 {
            let zu = super_g.atoms[u].atomic_num;
            let zv = super_g.atoms[v].atomic_num;
            if (zu == 6 && zv == 9) || (zu == 9 && zv == 6) {
                let c_idx = if zu == 6 { u } else { v };
                let f_count = (0..n)
                    .filter(|&k| b_mat[c_idx][k] > 0.5 && super_g.atoms[k].atomic_num == 9)
                    .count();
                if f_count >= 2 {
                    return None;
                }
            }
            // 拦截非活化 sp3 C–C 单键无端断裂（如酮/烷烃/芳烃侧链常温断成卡宾/自由基）
            if zu == 6 && zv == 6 && (b_mat[u][v] - 1.0).abs() < 0.25 {
                let is_carbonyl = |idx: usize| -> bool {
                    (0..n).any(|k| b_mat[idx][k] >= 1.5 && matches!(super_g.atoms[k].atomic_num, 7 | 8 | 16))
                };
                let has_hetero_nbr = |idx: usize| -> bool {
                    (0..n).any(|k| k != u && k != v && b_mat[idx][k] >= 0.5 && !matches!(super_g.atoms[k].atomic_num, 1 | 6))
                };
                let is_sp3_c = |idx: usize| -> bool {
                    !(0..n).any(|k| b_mat[idx][k] >= 1.5)
                };
                if is_sp3_c(u) && is_sp3_c(v) && !is_carbonyl(u) && !is_carbonyl(v) && !has_hetero_nbr(u) && !has_hetero_nbr(v) {
                    return None;
                }
            }
        }
        let next = b_mat[u][v] + (delta as f64);
        if !(-1e-6..=3.0 + 1e-6).contains(&next) {
            return None;
        }
        b_mat[u][v] = next.max(0.0);
        b_mat[v][u] = next.max(0.0);
    }

    let mut new_atoms = super_g.atoms.clone();
    for &(idx, dq) in charge_deltas {
        if idx < n {
            new_atoms[idx].formal_charge = new_atoms[idx].formal_charge.saturating_add(dq);
        }
    }

    // 校验每个原子的显式键级总和 + implicit_h 是否满足离散闭壳层价态（拦截 3 价中性 O、5 价中性 S、4 价中性 N、4 价 [C-]）
    let input_has_radical = super_g.atoms.iter().any(|a| a.radical_electrons > 0);
    for (i, a) in new_atoms.iter().enumerate() {
        if matches!(a.atomic_num, 3 | 11 | 19) {
            continue;
        }
        let explicit_sum: f64 = b_mat[i].iter().sum();
        let total_val = explicit_sum + (a.implicit_h as f64);
        let max_val = max_allowed_valence(a.atomic_num, a.formal_charge);
        if total_val > max_val + 0.05 {
            return None;
        }
        if !input_has_radical && !is_valid_closed_shell_valence(a.atomic_num, a.formal_charge, total_val) {
            return None;
        }
        if a.atomic_num == 16 && a.formal_charge == 0 && explicit_sum >= 3.5 && a.implicit_h > 0 {
            return None;
        }
    }

    let mut new_bonds: Vec<BondEdge> = Vec::new();
    let mut next_bid = 1u32;
    for i in 0..n {
        for j in (i + 1)..n {
            let ord = b_mat[i][j];
            if ord >= 0.5 {
                new_bonds.push(BondEdge {
                    id: next_bid,
                    from: new_atoms[i].id,
                    to: new_atoms[j].id,
                    order: ord.round().clamp(1.0, 3.0) as u8,
                    stereo: BondStereo::None,
                });
                next_bid += 1;
            }
        }
    }

    let out_graph = ChemGraph {
        id: "graphedit-prod".to_string(),
        revision: 1,
        atoms: new_atoms,
        bonds: new_bonds,
        overlays: Default::default(),
        stereo: Default::default(),
        coordination: Default::default(),
    };

    if element_signature(&out_graph) != element_signature(super_g) {
        return None;
    }

    if is_spurious_zwitterionic_carboxyl(&out_graph)
        || has_all_heteroatom_three_ring(&out_graph)
        || has_adjacent_same_sign_charge(&out_graph)
        || has_spurious_carbanion_oxonium_zwitterion(&out_graph)
    {
        return None;
    }

    let smi = to_canonical_smiles(&out_graph);
    if smi.trim().is_empty() {
        return None;
    }
    Some((out_graph, smi))
}

/// 拦截虚假 [CH-]-[O+] 两性离子幻觉（如羰基/烯醇误成负碳正氧单键）
fn has_spurious_carbanion_oxonium_zwitterion(g: &ChemGraph) -> bool {
    let idx_by_id: HashMap<u32, usize> = g.atoms.iter().enumerate().map(|(i, a)| (a.id, i)).collect();
    for b in &g.bonds {
        if let (Some(&u), Some(&v)) = (idx_by_id.get(&b.from), idx_by_id.get(&b.to)) {
            let au = &g.atoms[u];
            let av = &g.atoms[v];
            if (au.atomic_num == 6 && au.formal_charge < 0 && av.atomic_num == 8 && av.formal_charge > 0)
                || (av.atomic_num == 6 && av.formal_charge < 0 && au.atomic_num == 8 && au.formal_charge > 0)
            {
                return true;
            }
        }
    }
    false
}

/// 拦截相邻同号非零形式电荷（Pauling 相邻电荷规则：如 [O+]=[N+]、[OH+]-[N+] 存在强库仑排斥）
fn has_adjacent_same_sign_charge(g: &ChemGraph) -> bool {
    let idx_by_id: HashMap<u32, usize> = g.atoms.iter().enumerate().map(|(i, a)| (a.id, i)).collect();
    for b in &g.bonds {
        if let (Some(&u), Some(&v)) = (idx_by_id.get(&b.from), idx_by_id.get(&b.to)) {
            let qu = g.atoms[u].formal_charge;
            let qv = g.atoms[v].formal_charge;
            if (qu > 0 && qv > 0) || (qu < 0 && qv < 0) {
                return true;
            }
        }
    }
    false
}

/// 拦截全杂原子高张力三元环（如 N1=N[N-]1、O1OO1 等典型图编辑幻觉闭环）
fn has_all_heteroatom_three_ring(g: &ChemGraph) -> bool {
    let idx_by_id: HashMap<u32, usize> = g.atoms.iter().enumerate().map(|(i, a)| (a.id, i)).collect();
    let n = g.atoms.len();
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    for b in &g.bonds {
        if let (Some(&u), Some(&v)) = (idx_by_id.get(&b.from), idx_by_id.get(&b.to)) {
            adj[u].push(v);
            adj[v].push(u);
        }
    }
    for u in 0..n {
        if !matches!(g.atoms[u].atomic_num, 7 | 8 | 16) {
            continue;
        }
        for &v in &adj[u] {
            if v <= u || !matches!(g.atoms[v].atomic_num, 7 | 8 | 16) {
                continue;
            }
            for &w in &adj[v] {
                if w <= v || !matches!(g.atoms[w].atomic_num, 7 | 8 | 16) {
                    continue;
                }
                if adj[u].contains(&w) {
                    return true;
                }
            }
        }
    }
    false
}

fn is_spurious_zwitterionic_carboxyl(g: &ChemGraph) -> bool {
    let idx_by_id: HashMap<u32, usize> = g.atoms.iter().enumerate().map(|(i, a)| (a.id, i)).collect();
    let mut nbrs: Vec<Vec<(usize, u8)>> = vec![Vec::new(); g.atoms.len()];
    for b in &g.bonds {
        if let (Some(&u), Some(&v)) = (idx_by_id.get(&b.from), idx_by_id.get(&b.to)) {
            nbrs[u].push((v, b.order));
            nbrs[v].push((u, b.order));
        }
    }
    for (i, a) in g.atoms.iter().enumerate() {
        if a.atomic_num != 6 {
            continue;
        }
        let has_neg_o = nbrs[i].iter().any(|&(nb, ord)| {
            ord == 1 && g.atoms[nb].atomic_num == 8 && g.atoms[nb].formal_charge < 0
        });
        let has_pos_oh = nbrs[i].iter().any(|&(nb, ord)| {
            ord >= 2
                && g.atoms[nb].atomic_num == 8
                && g.atoms[nb].formal_charge > 0
                && g.atoms[nb].implicit_h >= 1
        });
        if has_neg_o && has_pos_oh {
            return true;
        }
    }
    false
}

fn compute_connected_components(n: usize, adj: &[Vec<(usize, f64)>]) -> Vec<usize> {
    let mut comp = vec![usize::MAX; n];
    let mut cid = 0usize;
    for start in 0..n {
        if comp[start] != usize::MAX {
            continue;
        }
        let mut stack = vec![start];
        comp[start] = cid;
        while let Some(cur) = stack.pop() {
            for &(nb, _) in &adj[cur] {
                if comp[nb] == usize::MAX {
                    comp[nb] = cid;
                    stack.push(nb);
                }
            }
        }
        cid += 1;
    }
    comp
}

/// 核心内置确定性 BE 矩阵图编辑推演（零外部权重，100% 原子守恒）
pub fn predict_builtin_be_edits(reactants: &[ChemGraph], top_k: usize) -> Vec<GraphEditCandidate> {
    if reactants.is_empty() {
        return Vec::new();
    }
    let super_g = merge_reactant_graphs(reactants);
    let n = super_g.atoms.len();
    if n == 0 || n > 64 {
        return Vec::new();
    }

    // 标出每个原子归属反应物连通块与相邻键信息
    let mut deg = vec![0usize; n];
    let mut has_dbl_o = vec![false; n];
    let mut adj: Vec<Vec<(usize, f64)>> = vec![Vec::new(); n];
    let idx_by_id: HashMap<u32, usize> = super_g
        .atoms
        .iter()
        .enumerate()
        .map(|(i, a)| (a.id, i))
        .collect();
    let mut has_mult_bond = vec![false; n];
    for b in &super_g.bonds {
        if let (Some(&u), Some(&v)) = (idx_by_id.get(&b.from), idx_by_id.get(&b.to)) {
            deg[u] += 1;
            deg[v] += 1;
            adj[u].push((v, f64::from(b.order)));
            adj[v].push((u, f64::from(b.order)));
            if b.order >= 2 {
                has_mult_bond[u] = true;
                has_mult_bond[v] = true;
                if super_g.atoms[v].atomic_num == 8 {
                    has_dbl_o[u] = true;
                }
                if super_g.atoms[u].atomic_num == 8 {
                    has_dbl_o[v] = true;
                }
            }
        }
    }

    let comp_id = compute_connected_components(n, &adj);
    let num_comps = comp_id.iter().copied().max().map_or(0, |m| m + 1);
    let mut comp_net_charge = vec![0i32; num_comps];
    for (i, a) in super_g.atoms.iter().enumerate() {
        comp_net_charge[comp_id[i]] += i32::from(a.formal_charge);
    }
    let is_bonded_to_pos_hetero = |idx: usize| -> bool {
        adj[idx].iter().any(|&(nb, _)| {
            let na = &super_g.atoms[nb];
            na.formal_charge > 0 && matches!(na.atomic_num, 7 | 15 | 16 | 17)
        })
    };
    let input_smi = to_canonical_smiles(&super_g);
    let mut seen: HashSet<String> = HashSet::new();
    seen.insert(input_smi);
    let mut out: Vec<GraphEditCandidate> = Vec::new();

    // 规则枚举 1：SN2 / 酰氯取代（断 C-Hal，成 C-Nu；严格限制为分子间不同连通组分）
    let mut lg_bonds: Vec<(usize, usize, f64)> = Vec::new();
    let mut nu_sites: Vec<(usize, f64)> = Vec::new();
    for (i, a) in super_g.atoms.iter().enumerate() {
        if a.atomic_num == 6 {
            for &(nb, ord) in &adj[i] {
                let nb_z = super_g.atoms[nb].atomic_num;
                if (ord - 1.0).abs() < 0.25 && matches!(nb_z, 17 | 35 | 53) {
                    let s = if nb_z == 53 { 0.92 } else if nb_z == 35 { 0.88 } else { 0.80 };
                    lg_bonds.push((i, nb, if has_dbl_o[i] { s + 0.05 } else { s }));
                }
            }
        }
        // 物理电子排布过滤：
        // 1) 中性分子中连接正电杂原子（N+/S+/P+/Cl+）的氧/杂原子属于含氧酸/硝基共振偶极（如 HNO3/H2SO4），非有效碳亲核位点；
        //    而净电荷为负的真实阴离子（如 N3-，comp_net_charge < 0）仍保留亲核性。
        // 2) 中性重键杂原子（=O / =N / =S，has_mult_bond）非 sp3 孤对亲核中心。
        let is_neutral_oxo_dipole = comp_net_charge[comp_id[i]] == 0 && is_bonded_to_pos_hetero(i);
        if (a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 16) && !is_neutral_oxo_dipole)
            || (a.formal_charge == 0
                && matches!(a.atomic_num, 7 | 8 | 16)
                && !has_dbl_o[i]
                && !has_mult_bond[i]
                && !is_neutral_oxo_dipole
                && deg[i] <= 2)
        {
            nu_sites.push((i, if a.formal_charge < 0 { 0.92 } else { 0.74 }));
        }
    }

    for &(c_idx, hal_idx, s_lg) in &lg_bonds {
        for &(nu_idx, s_nu) in &nu_sites {
            if c_idx == nu_idx || hal_idx == nu_idx || comp_id[c_idx] == comp_id[nu_idx] {
                continue;
            }
            let c_charge_delta = if super_g.atoms[nu_idx].formal_charge < 0 {
                vec![(nu_idx, 1), (hal_idx, -1)]
            } else {
                vec![(hal_idx, -1)]
            };
            if let Some((_, smi)) = materialize_be_edit_candidate(
                &super_g,
                &[(c_idx, hal_idx, -1), (c_idx, nu_idx, 1)],
                &c_charge_delta,
            ) {
                if seen.insert(smi.clone()) {
                    out.push(GraphEditCandidate {
                        smiles: smi,
                        score: (0.5 * (s_lg + s_nu)).clamp(0.1, 0.96),
                        engine: "builtin_be".to_string(),
                        edit_summary: format!(
                            "BE 矩阵取代：断开 C#{}-X#{}，新建 C#{}-Nu#{}",
                            c_idx + 1,
                            hal_idx + 1,
                            c_idx + 1,
                            nu_idx + 1
                        ),
                    });
                }
            }
        }
    }

    // 规则枚举 2：羰基 C=O 亲核加成（要求不同组分、且不对自由羧酸碳用弱卤素/SCN⁻阴离子强行加合）
    for (c_idx, a) in super_g.atoms.iter().enumerate() {
        if a.atomic_num != 6 || !has_dbl_o[c_idx] {
            continue;
        }
        let Some(&(o_idx, _)) = adj[c_idx]
            .iter()
            .find(|&&(nb, ord)| ord >= 2.0 && super_g.atoms[nb].atomic_num == 8)
        else {
            continue;
        };
        let is_free_carboxylic_carbon = adj[c_idx].iter().any(|&(nb, ord)| {
            ord < 1.5
                && super_g.atoms[nb].atomic_num == 8
                && super_g.atoms[nb].formal_charge == 0
                && super_g.atoms[nb].implicit_h >= 1
        });
        let is_amide_or_imide_carbon = adj[c_idx].iter().any(|&(nb, ord)| {
            ord < 1.5 && super_g.atoms[nb].atomic_num == 7
        });
        for &(nu_idx, s_nu) in &nu_sites {
            if nu_idx == c_idx || nu_idx == o_idx || comp_id[nu_idx] == comp_id[c_idx] {
                continue;
            }
            if is_free_carboxylic_carbon
                && matches!(super_g.atoms[nu_idx].atomic_num, 16 | 17 | 35 | 53)
            {
                continue;
            }
            // 共振钝化的酰胺/酰亚胺/氨基甲酸酯羰基（如 NBS）在室温下不被中性 O/N/S 亲核体加成形成四面体两性离子
            if is_amide_or_imide_carbon
                && super_g.atoms[nu_idx].formal_charge == 0
                && matches!(super_g.atoms[nu_idx].atomic_num, 7 | 8 | 16)
            {
                continue;
            }
            let dq = vec![(o_idx, -1), (nu_idx, 1)];
            if let Some((_, smi)) = materialize_be_edit_candidate(
                &super_g,
                &[(c_idx, o_idx, -1), (c_idx, nu_idx, 1)],
                &dq,
            ) {
                if seen.insert(smi.clone()) {
                    out.push(GraphEditCandidate {
                        smiles: smi,
                        score: (s_nu * 0.88).clamp(0.1, 0.93),
                        engine: "builtin_be".to_string(),
                        edit_summary: format!("BE 矩阵羰基加成：C#{}=O#{} 降级并成键 Nu#{}", c_idx + 1, o_idx + 1, nu_idx + 1),
                    });
                }
            }
        }
    }

    // 规则枚举 3：酸碱质子转移（酸性 O-H / S-H 转移 H⁺ 至另一组分的阴离子或强碱共轭中心）
    let acidic_oh_sites: Vec<usize> = super_g
        .atoms
        .iter()
        .enumerate()
        .filter(|&(i, a)| {
            matches!(a.atomic_num, 8 | 16)
                && a.formal_charge == 0
                && a.implicit_h >= 1
                && adj[i].iter().any(|&(nb, _)| {
                    matches!(super_g.atoms[nb].atomic_num, 6 | 15 | 16 | 17)
                })
        })
        .map(|(i, _)| i)
        .collect();
    let proton_acceptors: Vec<usize> = super_g
        .atoms
        .iter()
        .enumerate()
        .filter(|&(_, a)| a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 16))
        .map(|(i, _)| i)
        .collect();

    for &acid_idx in &acidic_oh_sites {
        for &base_idx in &proton_acceptors {
            if comp_id[acid_idx] == comp_id[base_idx] {
                continue;
            }
            let mut pt_graph = super_g.clone();
            pt_graph.atoms[acid_idx].implicit_h = pt_graph.atoms[acid_idx].implicit_h.saturating_sub(1);
            pt_graph.atoms[acid_idx].formal_charge = pt_graph.atoms[acid_idx].formal_charge.saturating_sub(1);
            pt_graph.atoms[base_idx].implicit_h = pt_graph.atoms[base_idx].implicit_h.saturating_add(1);
            pt_graph.atoms[base_idx].formal_charge = pt_graph.atoms[base_idx].formal_charge.saturating_add(1);
            if element_signature(&pt_graph) == element_signature(&super_g) {
                let smi = to_canonical_smiles(&pt_graph);
                if !smi.trim().is_empty() && seen.insert(smi.clone()) {
                    out.push(GraphEditCandidate {
                        smiles: smi,
                        score: 0.90,
                        engine: "builtin_be".to_string(),
                        edit_summary: format!(
                            "BE 矩阵质子转移：酸中心 O#{} → 共轭碱 #{}",
                            acid_idx + 1,
                            base_idx + 1
                        ),
                    });
                }
            }
        }
    }

    out.sort_by(|a, b| b.score.total_cmp(&a.score));
    out.truncate(top_k.max(1));
    out
}

fn softmax_slice(logits: &[f32]) -> Vec<f64> {
    let max_v = logits.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let exps: Vec<f64> = logits.iter().map(|&v| f64::from(v - max_v).exp()).collect();
    let sum: f64 = exps.iter().sum::<f64>().max(1e-12);
    exps.into_iter().map(|e| e / sum).collect()
}

/// 可选扩展模式：使用 `graphedit_be.onnx` 推理预测对称键变 ΔB，并在严格原子守恒与价态约束下物化产物
pub fn predict_onnx_be_edits(
    onnx_path: &Path,
    reactants: &[ChemGraph],
    top_k: usize,
) -> Result<Vec<GraphEditCandidate>, String> {
    if has_transition_metal_complex(reactants) {
        return Ok(Vec::new());
    }
    let super_g = merge_reactant_graphs(reactants);
    let n = super_g.atoms.len();
    if n == 0 || n > 64 {
        return Ok(Vec::new());
    }

    let (x_flat, b_flat) = encode_graph_tensors(&super_g);
    let mut guard = load_or_get_graphedit_session(onnx_path)?;
    let engine = guard
        .as_mut()
        .ok_or_else(|| "GraphEdit ONNX 会话未加载".to_string())?;

    let x_tensor = Tensor::from_array(([1usize, n, FEATURE_DIM], x_flat))
        .map_err(|e| format!("构造 atom_features 张量失败: {e}"))?;
    let b_tensor = Tensor::from_array(([1usize, n, n], b_flat))
        .map_err(|e| format!("构造 bond_matrix 张量失败: {e}"))?;

    let inputs: Vec<(String, SessionInputValue)> = vec![
        ("atom_features".to_string(), x_tensor.into()),
        ("bond_matrix".to_string(), b_tensor.into()),
    ];

    let (db_logits, _dq_logits): (Vec<f32>, Vec<f32>) = {
        let outputs = engine
            .session
            .run(inputs)
            .map_err(|e| format!("GraphEdit ONNX 执行推理失败: {e}"))?;
        let (_, db_data) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("读取 delta_b_logits 失败: {e}"))?;
        let (_, dq_data) = outputs[1]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("读取 delta_q_logits 失败: {e}"))?;
        (db_data.to_vec(), dq_data.to_vec())
    };

    // 收集高概率的非零键变 (i < j, delta in {-2,-1,+1,+2})
    let mut break_cands: Vec<(usize, usize, i32, f64)> = Vec::new();
    let mut form_cands: Vec<(usize, usize, i32, f64)> = Vec::new();
    for i in 0..n {
        for j in (i + 1)..n {
            let offset = (i * n + j) * 5;
            if offset + 5 > db_logits.len() {
                continue;
            }
            let probs = softmax_slice(&db_logits[offset..offset + 5]);
            for (c_idx, &delta) in DELTA_B_CLASSES.iter().enumerate() {
                if delta == 0 {
                    continue;
                }
                let p = probs[c_idx];
                if p >= 0.12 {
                    if delta < 0 {
                        break_cands.push((i, j, delta, p));
                    } else {
                        form_cands.push((i, j, delta, p));
                    }
                }
            }
        }
    }
    break_cands.sort_by(|a, b| b.3.total_cmp(&a.3));
    form_cands.sort_by(|a, b| b.3.total_cmp(&a.3));

    let input_smi = to_canonical_smiles(&super_g);
    let mut seen: HashSet<String> = HashSet::new();
    seen.insert(input_smi);
    let mut candidates: Vec<GraphEditCandidate> = Vec::new();

    // 1. 协同断键+成键（取 Top-6 × Top-6 组合并严格验证价态与原子守恒）
    for &(bu, bv, bd, bp) in break_cands.iter().take(6) {
        for &(fu, fv, fd, fp) in form_cands.iter().take(6) {
            if (bu == fu && bv == fv) || (bu == fv && bv == fu) {
                continue;
            }
            let mut charge_fixes: Vec<(usize, i8)> = Vec::new();
            if let Some((_, smi)) =
                materialize_be_edit_candidate(&super_g, &[(bu, bv, bd), (fu, fv, fd)], &[])
            {
                if seen.insert(smi.clone()) {
                    candidates.push(GraphEditCandidate {
                        smiles: smi,
                        score: (0.55 * (bp * fp).sqrt() + 0.35).clamp(0.15, 0.97),
                        engine: "onnx".to_string(),
                        edit_summary: format!(
                            "GraphEdit ONNX 协同键变：({}-{}) Δ{}，({}-{}) Δ+{}",
                            bu + 1,
                            bv + 1,
                            bd,
                            fu + 1,
                            fv + 1,
                            fd
                        ),
                    });
                }
            }
            // 带离子电荷转移的尝试（例如 Nu⁻ 进攻伴随离去基变 X⁻）
            for &neg_atom in &[bu, bv] {
                for &nu_atom in &[fu, fv] {
                    if super_g.atoms[nu_atom].formal_charge < 0 && neg_atom != nu_atom {
                        charge_fixes.clear();
                        charge_fixes.push((nu_atom, 1));
                        charge_fixes.push((neg_atom, -1));
                        if let Some((_, smi)) = materialize_be_edit_candidate(
                            &super_g,
                            &[(bu, bv, bd), (fu, fv, fd)],
                            &charge_fixes,
                        ) {
                            if seen.insert(smi.clone()) {
                                candidates.push(GraphEditCandidate {
                                    smiles: smi,
                                    score: (0.60 * (bp * fp).sqrt() + 0.36).clamp(0.15, 0.97),
                                    engine: "onnx".to_string(),
                                    edit_summary: format!(
                                        "GraphEdit ONNX 极性键变：({}-{}) Δ{}，({}-{}) Δ+{}",
                                        bu + 1,
                                        bv + 1,
                                        bd,
                                        fu + 1,
                                        fv + 1,
                                        fd
                                    ),
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. 单步纯成键/纯断键候选兜底
    for &(fu, fv, fd, fp) in form_cands.iter().take(4) {
        if let Some((_, smi)) = materialize_be_edit_candidate(&super_g, &[(fu, fv, fd)], &[]) {
            if seen.insert(smi.clone()) {
                candidates.push(GraphEditCandidate {
                    smiles: smi,
                    score: (0.75 * fp).clamp(0.12, 0.92),
                    engine: "onnx".to_string(),
                    edit_summary: format!("GraphEdit ONNX 单步成键：({}-{}) Δ+{}", fu + 1, fv + 1, fd),
                });
            }
        }
    }

    candidates.sort_by(|a, b| b.score.total_cmp(&a.score));
    candidates.truncate(top_k.max(1));
    Ok(candidates)
}

pub fn predict_graphedit_offline_impl(
    app: &AppHandle,
    reactants: &[ChemGraph],
    top_k: usize,
    custom_dir: Option<&str>,
) -> Result<GraphEditPredictionResult, String> {
    let t0 = Instant::now();
    if has_transition_metal_complex(reactants) {
        return Ok(GraphEditPredictionResult {
            engine: "builtin_be".to_string(),
            model_id: "Carbene-BE-Core-v1".to_string(),
            candidates: Vec::new(),
            elapsed_ms: t0.elapsed().as_millis() as u64,
        });
    }
    let top_k = top_k.clamp(1, 8);
    let status = get_graphedit_model_status(app, custom_dir);

    let mut merged: Vec<GraphEditCandidate> = Vec::new();
    let mut used_onnx = false;

    if let Some(ref mp) = status.model_path {
        let p = Path::new(mp);
        if p.exists() {
            if let Ok(onnx_cands) = predict_onnx_be_edits(p, reactants, top_k) {
                if !onnx_cands.is_empty() {
                    used_onnx = true;
                    merged.extend(onnx_cands);
                }
            }
        }
    }

    // 用内置确定性 BE 矩阵核心补充不重复的高质量守恒候选
    let builtin_cands = predict_builtin_be_edits(reactants, top_k);
    let mut seen: HashSet<String> = merged.iter().map(|c| c.smiles.clone()).collect();
    for bc in builtin_cands {
        if seen.insert(bc.smiles.clone()) && merged.len() < top_k {
            merged.push(bc);
        }
    }

    Ok(GraphEditPredictionResult {
        engine: if used_onnx {
            "onnx".to_string()
        } else {
            "builtin_be".to_string()
        },
        model_id: if used_onnx {
            GRAPHEDIT_MODEL_ID.to_string()
        } else {
            "Carbene-BE-Core-v1".to_string()
        },
        candidates: merged,
        elapsed_ms: t0.elapsed().as_millis() as u64,
    })
}

/// 下载或本地导入 GraphEdit-BE ONNX 扩展权重至 `<data_dir>/models/GraphEdit-BE/`
pub async fn download_graphedit_model_impl(
    app: &AppHandle,
    custom_dir: Option<&str>,
    mirror_prefix: Option<&str>,
    local_path: Option<&str>,
) -> Result<GraphEditModelStatus, String> {
    let model_dir = resolve_graphedit_model_dir(app, custom_dir)?;
    std::fs::create_dir_all(&model_dir)
        .map_err(|e| format!("创建 GraphEdit-BE 目录失败: {e}"))?;

    if let Some(lp) = local_path.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let src = PathBuf::from(lp);
        if !src.exists() {
            return Err(format!("本地模型文件不存在: {}", src.display()));
        }
        let target = model_dir.join("graphedit_be.onnx");
        std::fs::copy(&src, &target)
            .map_err(|e| format!("导入本地 .onnx 权重失败: {e}"))?;
        let _ = ensure_ort_dylib(app, &model_dir, mirror_prefix).await;
        return Ok(get_graphedit_model_status(app, custom_dir));
    }

    if find_graphedit_onnx_in_dir(&model_dir).is_some() {
        return Ok(get_graphedit_model_status(app, custom_dir));
    }

    let url = match mirror_prefix.map(str::trim).filter(|s| !s.is_empty()) {
        Some(prefix) => format!("{}/{}", prefix.trim_end_matches('/'), GRAPHEDIT_ONNX_URL),
        None => GRAPHEDIT_ONNX_URL.to_string(),
    };
    let bytes = crate::sidecar_rxn::download_with_progress(app, &url, "graphedit-onnx").await?;
    if bytes.len() < 32 * 1024 {
        return Err(format!(
            "下载的 GraphEdit-BE ONNX 文件异常过小（{} B），请检查网络或镜像前缀",
            bytes.len()
        ));
    }
    let tmp = model_dir.join("graphedit_be.onnx.tmp");
    let target = model_dir.join("graphedit_be.onnx");
    std::fs::write(&tmp, &bytes).map_err(|e| format!("写入 GraphEdit-BE 模型失败: {e}"))?;
    std::fs::rename(&tmp, &target).map_err(|e| format!("保存 GraphEdit-BE 模型失败: {e}"))?;
    let _ = ensure_ort_dylib(app, &model_dir, mirror_prefix).await;
    crate::sidecar_rxn::DownloadProgress {
        component: "graphedit-onnx".into(),
        downloaded: bytes.len() as u64,
        total: bytes.len() as u64,
        phase: "done".into(),
        error: None,
    }
    .emit(app);
    Ok(get_graphedit_model_status(app, custom_dir))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chem_core::parse_smiles;

    #[test]
    fn encodes_16d_features_and_predicts_builtin_sn2() {
        let r1 = parse_smiles("CCBr", "r1").unwrap();
        let r2 = parse_smiles("[N-]=[N+]=[N-]", "r2").unwrap();
        let (x, b) = encode_graph_tensors(&merge_reactant_graphs(&[r1.clone(), r2.clone()]));
        assert_eq!(x.len(), (r1.atoms.len() + r2.atoms.len()) * FEATURE_DIM);
        assert_eq!(b.len(), (r1.atoms.len() + r2.atoms.len()).pow(2));

        let cands = predict_builtin_be_edits(&[r1, r2], 3);
        assert!(!cands.is_empty());
        assert!(
            cands.iter().any(|c| c.smiles.contains("NCC") && c.smiles.contains("[Br-]")),
            "unexpected SN2 builtin candidates: {:?}",
            cands
        );
    }

    #[test]
    fn onnx_inference_runs_when_model_present() {
        let onnx_path = PathBuf::from(r"D:\Carbene\data\models\GraphEdit-BE\graphedit_be.onnx");
        if !onnx_path.exists() {
            return;
        }
        // 检查环境是否具备 onnxruntime 动态库
        if crate::sidecar_rxn::find_ort_dylib(Some(onnx_path.parent().unwrap()), None).is_none() {
            return;
        }
        let r1 = parse_smiles("CCBr", "r1").unwrap();
        let r2 = parse_smiles("[OH-]", "r2").unwrap();
        let cands = predict_onnx_be_edits(&onnx_path, &[r1, r2], 4).expect("ONNX session should run");
        assert!(!cands.is_empty(), "ONNX GraphEdit-BE should emit conserved SN2 edit");
    }

    #[test]
    fn tfa_plus_kscn_blocks_zwitterion_and_produces_proton_transfer() {
        let tfa = parse_smiles("OC(=O)C(F)(F)F", "tfa").unwrap();
        let kscn = parse_smiles("[K+].[S-]C#N", "kscn").unwrap();
        let cands = predict_builtin_be_edits(&[tfa, kscn], 5);
        assert!(
            !cands.iter().any(|c| c.smiles.contains("[OH+]")),
            "Must never generate fake zwitterionic [OH+] carboxyl resonance: {:?}",
            cands
        );
        assert!(
            cands.iter().any(|c| c.smiles.contains("C#N") && !c.smiles.contains("[S-]")),
            "Expected proton transfer yielding neutral HSCN + trifluoroacetate salt: {:?}",
            cands
        );
    }
}
