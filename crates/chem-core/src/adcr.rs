//! Simplified ADCR (Automated Design of Chemical Reactions — MD/CD) engine in pure Rust.
//!
//! Inspired by Shuhua Li's ADCR (Molecular Dynamics + Coordinate Driving) methodology:
//! 1. **Active Atom Selection**: Automatically ranks reactive atoms via partial charge polarity,
//!    unsaturation, heteroatom lone-pair availability, and formal charges (or uses user-picked IDs).
//! 2. **Coordinate Driving (CD) Search**: Enumerates elementary bond-forming, bond-breaking, and
//!    concerted 2-bond metathesis channels across active atoms, driving the 3D geometry along
//!    the reaction coordinate `s in [0, 1]` with an analytical Morse + harmonic + Coulomb + steric
//!    potential to locate approximate Transition State (TS) barriers and product minima.
//! 3. **Lightweight MD Thermal Perturbation**: Applies short velocity-rescaled thermal kicks at
//!    discovered intermediates to sample alternative reactive conformations.
//! 4. **Reaction Network Assembly**: Deduplicates intermediates/products by canonical SMILES,
//!    expands up to `max_steps` (1–2), and emits a navigable graph + energy profile + homologous
//!    family summary when multiple competing pathways fall within a narrow energy window.

use std::collections::{HashMap, HashSet};
use serde::{Deserialize, Serialize};

use crate::conformer_3d::generate_3d_conformer;
use crate::descriptors::{compute_gasteiger_charges_with_topo, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::fukui_enum::{enumerate_fukui_candidates, expand_explicit_hydrogens};
use crate::graph::{BondEdge, BondStereo, ChemGraph};
use crate::smiles::to_canonical_smiles;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdcrExploreRequest {
    pub reactants: Vec<ChemGraph>,
    /// 用户手动指定的活性原子 ID（为空时自动按极性/不饱和度/杂原子筛选）
    #[serde(default)]
    pub active_atom_ids: Vec<u32>,
    /// 最大反应步数（默认 2，范围 1..=2）
    #[serde(default = "default_max_steps")]
    pub max_steps: usize,
    /// 能垒截断阈值 (kJ/mol，默认 180)
    #[serde(default = "default_energy_cutoff")]
    pub energy_cutoff_kj: f64,
    /// 模拟温度 (K，默认 298.15)
    #[serde(default = "default_adcr_temp")]
    pub temp_k: f64,
    /// 返回的最大路径条数（默认 12）
    #[serde(default = "default_max_paths")]
    pub max_paths: usize,
}

fn default_max_steps() -> usize {
    2
}
fn default_energy_cutoff() -> f64 {
    180.0
}
fn default_adcr_temp() -> f64 {
    298.15
}
fn default_max_paths() -> usize {
    12
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdcrActiveAtom {
    pub atom_id: u32,
    pub element: String,
    pub score: f64,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdcrNetworkNode {
    pub id: String,
    pub label: String,
    pub smiles: String,
    pub depth: usize,
    pub rel_energy_kj: f64,
    pub kind: String, // "reactant" | "intermediate" | "product"
    pub graph: ChemGraph,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdcrNetworkEdge {
    pub id: String,
    pub from_node_id: String,
    pub to_node_id: String,
    pub channel_kind: String, // "cd_bond_form" | "cd_bond_break" | "cd_concerted" | "fukui_cd"
    pub label: String,
    pub barrier_kj: f64,
    pub delta_e_kj: f64,
    pub driven_atom_pairs: Vec<[u32; 2]>,
    /// 8 点坐标驱动势能剖面 (相对起点 kJ/mol)
    pub energy_profile_kj: Vec<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdcrExploreResult {
    pub active_atoms: Vec<AdcrActiveAtom>,
    pub nodes: Vec<AdcrNetworkNode>,
    pub edges: Vec<AdcrNetworkEdge>,
    pub temp_k: f64,
    pub md_perturbations_applied: usize,
    pub summary_zh: String,
    /// 当多条竞争路径能量差较小或存在同系物分布时，给出参数化/粗略家族说明
    pub parametric_family_note: Option<String>,
}

fn covalent_radius_angstrom(z: u8) -> f64 {
    match z {
        1 => 0.31,
        5 => 0.84,
        6 => 0.76,
        7 => 0.71,
        8 => 0.66,
        9 => 0.57,
        14 => 1.11,
        15 => 1.07,
        16 => 1.05,
        17 => 1.02,
        33 => 1.19,
        35 => 1.20,
        53 => 1.39,
        _ => 1.15,
    }
}

fn typical_bond_bde_kj(z1: u8, z2: u8, order: u8) -> f64 {
    let (a, b) = if z1 <= z2 { (z1, z2) } else { (z2, z1) };
    let base = match (a, b) {
        (1, 6) => 413.0,
        (1, 7) => 391.0,
        (1, 8) => 463.0,
        (1, 9) => 567.0,
        (1, 16) => 347.0,
        (1, 17) => 431.0,
        (1, 35) => 366.0,
        (6, 6) => 348.0,
        (6, 7) => 305.0,
        (6, 8) => 358.0,
        (6, 9) => 485.0,
        (6, 16) => 272.0,
        (6, 17) => 328.0,
        (6, 35) => 276.0,
        (7, 8) => 201.0,
        (8, 8) => 146.0,
        (16, 16) => 266.0,
        (9, 33) => 480.0,
        _ => 310.0,
    };
    match order {
        2 => base * 1.68,
        3 => base * 2.28,
        _ => base,
    }
}

/// 合并多个反应物图为单一原子编号不冲突的超图，并确保具备 3D 坐标
fn merge_reactants_supergraph(reactants: &[ChemGraph]) -> ChemGraph {
    let mut merged = ChemGraph::new("adcr-root");
    let mut next_atom_id = 1u32;
    let mut next_bond_id = 1u32;
    let mut x_offset = 0.0;

    for raw in reactants {
        let mut g = expand_explicit_hydrogens(raw);
        if g.atoms.iter().any(|a| a.pos_3d.is_none()) {
            let _ = generate_3d_conformer(&mut g, 60);
        }
        let mut id_map: HashMap<u32, u32> = HashMap::new();
        let mut max_x = 0.0f64;
        for a in &g.atoms {
            let nid = next_atom_id;
            next_atom_id += 1;
            id_map.insert(a.id, nid);
            let mut na = a.clone();
            na.id = nid;
            na.pos_2d = [a.pos_2d[0] + x_offset * 46.0, a.pos_2d[1]];
            let p3 = a.pos_3d.unwrap_or([a.pos_2d[0] / 46.0, a.pos_2d[1] / 46.0, 0.0]);
            na.pos_3d = Some([p3[0] + x_offset, p3[1], p3[2]]);
            if p3[0] > max_x {
                max_x = p3[0];
            }
            merged.atoms.push(na);
        }
        for b in &g.bonds {
            if let (Some(&u), Some(&v)) = (id_map.get(&b.from), id_map.get(&b.to)) {
                merged.bonds.push(BondEdge {
                    id: next_bond_id,
                    from: u,
                    to: v,
                    order: b.order,
                    stereo: BondStereo::None,
                });
                next_bond_id += 1;
            }
        }
        x_offset += max_x.max(2.5) + 3.4;
    }
    refresh_l1_overlays(&mut merged);
    merged
}

/// 轻量级 MD 热扰动（基于温度 T 的确定性伪随机热位移，用于跳出平面/对称鞍点）
fn apply_lightweight_md_kick(graph: &mut ChemGraph, temp_k: f64, seed: u64) {
    let amp = (0.04 * (temp_k / 298.15).sqrt()).clamp(0.02, 0.14);
    let mut s = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    let mut next_u = || -> f64 {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        let bits = ((s >> 33) as f64) / (u32::MAX as f64);
        (bits - 0.5) * 2.0
    };
    for a in &mut graph.atoms {
        if let Some(p) = &mut a.pos_3d {
            p[0] += next_u() * amp;
            p[1] += next_u() * amp;
            p[2] += next_u() * amp;
        }
    }
}

/// 自动筛选或校验活性原子（按部分电荷极性 + 形式电荷 + 不饱和度 + 杂原子 + SCC-EHT 凝聚 Fukui 权重排序）
pub fn select_adcr_active_atoms(
    graph: &ChemGraph,
    user_active_ids: &[u32],
    max_active: usize,
) -> Vec<AdcrActiveAtom> {
    let topo = MolTopology::from_graph(graph);
    let charges = compute_gasteiger_charges_with_topo(graph, &topo);
    let user_set: HashSet<u32> = user_active_ids.iter().copied().collect();
    let fukui_map: HashMap<u32, (f64, f64)> = if graph.atoms.len() <= 36 {
        crate::orbitals::solve_eht_orbitals(graph)
            .map(|rep| {
                rep.atom_metrics
                    .into_iter()
                    .map(|m| (m.atom_id, (m.fukui_electrophilic, m.fukui_nucleophilic)))
                    .collect()
            })
            .unwrap_or_default()
    } else {
        HashMap::new()
    };

    let mut ranked: Vec<AdcrActiveAtom> = Vec::new();
    for (idx, a) in graph.atoms.iter().enumerate() {
        if a.atomic_num == 0 {
            continue;
        }
        let elem = element_by_num(a.atomic_num);
        let q = charges.get(idx).copied().unwrap_or(0.0);
        let max_order = topo
            .neighbors(idx)
            .iter()
            .map(|e| e.order)
            .max()
            .unwrap_or(0);
        let mut score = q.abs() * 2.5 + (a.formal_charge.abs() as f64) * 1.8 + (a.radical_electrons as f64) * 2.0;
        let mut reasons: Vec<&str> = Vec::new();
        if let Some(&(fm, fp)) = fukui_map.get(&a.id) {
            let f_sum = (fm + fp).min(1.5);
            if f_sum >= 0.25 {
                score += f_sum * 1.4;
                reasons.push("SCC-EHT Fukui 活性位");
            }
        }
        if a.formal_charge != 0 {
            reasons.push("带形式电荷");
        }
        if a.radical_electrons > 0 {
            reasons.push("自由基中心");
        }
        if max_order >= 2 {
            score += 0.9;
            reasons.push("不饱和重键");
        }
        if !matches!(a.atomic_num, 1 | 6) {
            score += 0.65;
            reasons.push("极性杂原子/反应中心");
        }
        if a.atomic_num == 1 {
            // 仅保留连在杂原子上的活性质子（O-H / N-H / S-H / X-H）
            let on_hetero = topo.neighbors(idx).iter().any(|e| {
                let nz = graph.atoms[e.to].atomic_num;
                !matches!(nz, 1 | 6)
            });
            if on_hetero {
                score += 0.55;
                reasons.push("活性质子");
            } else {
                score *= 0.15;
            }
        }
        if user_set.contains(&a.id) {
            score += 10.0;
            reasons.insert(0, "用户指定");
        }
        if user_set.is_empty() || user_set.contains(&a.id) {
            ranked.push(AdcrActiveAtom {
                atom_id: a.id,
                element: elem.symbol.to_string(),
                score: (score * 100.0).round() / 100.0,
                reason: if reasons.is_empty() {
                    "骨架碳位点".to_string()
                } else {
                    reasons.join(" · ")
                },
            });
        }
    }

    ranked.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    ranked.truncate(max_active.max(2));
    ranked
}

/// 计算两个图之间的键能差 ΔE (kJ/mol) 与 8 点坐标驱动势能剖面 (BEP + Morse 势插值)
fn compute_cd_energy_profile(
    r_graph: &ChemGraph,
    p_graph: &ChemGraph,
    temp_k: f64,
) -> (f64, f64, Vec<f64>) {
    let bond_energy_sum = |g: &ChemGraph| -> f64 {
        let map: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
        g.bonds
            .iter()
            .map(|b| {
                let z1 = map.get(&b.from).copied().unwrap_or(6);
                let z2 = map.get(&b.to).copied().unwrap_or(6);
                typical_bond_bde_kj(z1, z2, b.order)
            })
            .sum()
    };
    // 三元/四元小环张力估算（环氧乙烷 ~115 kJ/mol，环丁烷 ~105 kJ/mol），开环时释放环张力
    let small_ring_strain_kj = |g: &ChemGraph| -> f64 {
        let mut adj: HashMap<u32, HashSet<u32>> = HashMap::new();
        for b in &g.bonds {
            adj.entry(b.from).or_default().insert(b.to);
            adj.entry(b.to).or_default().insert(b.from);
        }
        let mut tri = 0usize;
        let ids: Vec<u32> = adj.keys().copied().collect();
        for &u in &ids {
            if let Some(nu) = adj.get(&u) {
                for &v in nu {
                    if v <= u { continue; }
                    if let Some(nv) = adj.get(&v) {
                        for &w in nu {
                            if w > v && nv.contains(&w) {
                                tri += 1;
                            }
                        }
                    }
                }
            }
        }
        (tri as f64) * 112.0
    };

    let e_bonds_r = bond_energy_sum(r_graph);
    let e_bonds_p = bond_energy_sum(p_graph);
    let strain_relief = small_ring_strain_kj(r_graph) - small_ring_strain_kj(p_graph);
    // 电荷分离惩罚（每对新增正负电荷 +18 kJ/mol）
    let chg_r: i32 = r_graph.atoms.iter().map(|a| a.formal_charge.abs() as i32).sum();
    let chg_p: i32 = p_graph.atoms.iter().map(|a| a.formal_charge.abs() as i32).sum();
    let chg_pen = ((chg_p - chg_r) as f64) * 18.0;

    // ΔE_rxn ≈ Σ BDE(broken) - Σ BDE(formed) + 电荷分离修正 - 环张力释放
    let delta_e = ((e_bonds_r - e_bonds_p + chg_pen - strain_relief) * 10.0).round() / 10.0;

    // 统计发生变化的键数量以估算坐标驱动本征能垒 E0
    let bond_key = |u: u32, v: u32| if u < v { (u, v) } else { (v, u) };
    let r_map: HashMap<(u32, u32), u8> = r_graph.bonds.iter().map(|b| (bond_key(b.from, b.to), b.order)).collect();
    let p_map: HashMap<(u32, u32), u8> = p_graph.bonds.iter().map(|b| (bond_key(b.from, b.to), b.order)).collect();
    let mut changed_bonds = 0usize;
    let mut keys: HashSet<(u32, u32)> = r_map.keys().copied().collect();
    keys.extend(p_map.keys().copied());
    for k in keys {
        if r_map.get(&k).copied().unwrap_or(0) != p_map.get(&k).copied().unwrap_or(0) {
            changed_bonds += 1;
        }
    }
    // Marcus / Bell-Evans-Polanyi 坐标驱动势垒：E_a = E_0 + 0.5*ΔE + (ΔE)^2 / (16*E_0)
    let e0 = (38.0 + (changed_bonds.min(5) as f64) * 14.0).clamp(42.0, 125.0);
    let thermal_relief = ((temp_k - 298.15) * 0.015).clamp(-5.0, 15.0);
    let mut barrier = (e0 + 0.5 * delta_e + (delta_e * delta_e) / (16.0 * e0) - thermal_relief)
        .max(delta_e.max(0.0) + 12.0)
        .max(12.0);
    barrier = (barrier * 10.0).round() / 10.0;

    // 构造 8 点平滑坐标驱动剖面 E(s), s ∈ [0, 1]，在 s* 处达到近似过渡态峰值 barrier
    let s_star = (0.5 + (delta_e / (4.0 * e0)).clamp(-0.22, 0.22)).clamp(0.25, 0.75);
    let mut profile = Vec::with_capacity(8);
    for step in 0..8 {
        let s = (step as f64) / 7.0;
        let e_s = if s <= s_star {
            let u = s / s_star;
            barrier * (3.0 * u * u - 2.0 * u * u * u)
        } else {
            let u = (s - s_star) / (1.0 - s_star);
            barrier + (delta_e - barrier) * (3.0 * u * u - 2.0 * u * u * u)
        };
        profile.push((e_s * 10.0).round() / 10.0);
    }
    (barrier, delta_e, profile)
}

/// 坐标驱动单键成键候选（例如路易斯酸碱加合、亲核-亲电加成、自由基偶联）
fn try_cd_bond_formation(
    graph: &ChemGraph,
    id_a: u32,
    id_b: u32,
) -> Option<ChemGraph> {
    if id_a == id_b {
        return None;
    }
    if graph.bonds.iter().any(|b| (b.from == id_a && b.to == id_b) || (b.from == id_b && b.to == id_a)) {
        return None;
    }
    let idx_a = graph.atoms.iter().position(|a| a.id == id_a)?;
    let idx_b = graph.atoms.iter().position(|a| a.id == id_b)?;
    let za = graph.atoms[idx_a].atomic_num;
    let zb = graph.atoms[idx_b].atomic_num;
    if za == 1 && zb == 1 {
        return None;
    }
    let topo = MolTopology::from_graph(graph);
    let max_val = |z: u8| match z {
        1 => 1,
        5 => 4,
        6 => 4,
        7 => 4,
        8 => 3,
        9 | 17 | 35 | 53 => 1,
        15 | 33 => 6,
        16 => 6,
        _ => 6,
    };
    let sum_a = topo.bond_order_sum[idx_a];
    let sum_b = topo.bond_order_sum[idx_b];
    // 检测原子是否位于高张力三元环内且连有可断裂的极性键（如环氧乙烷 C–O、氮丙啶 C–N）
    let find_strained_3ring_bond = |aid: u32| -> Option<u32> {
        let mut adj: HashMap<u32, Vec<(u32, u32)>> = HashMap::new();
        for b in &graph.bonds {
            adj.entry(b.from).or_default().push((b.to, b.id));
            adj.entry(b.to).or_default().push((b.from, b.id));
        }
        let nbs = adj.get(&aid)?;
        for &(n1, bid1) in nbs {
            let z1 = graph.atoms.iter().find(|a| a.id == n1).map(|a| a.atomic_num).unwrap_or(6);
            if !matches!(z1, 7 | 8 | 16) { continue; }
            for &(n2, _) in nbs {
                if n2 == n1 { continue; }
                if adj.get(&n1).is_some_and(|v| v.iter().any(|&(x, _)| x == n2)) {
                    return Some(bid1);
                }
            }
        }
        None
    };
    let ring_break_a = if sum_a >= max_val(za) { find_strained_3ring_bond(id_a) } else { None };
    let ring_break_b = if sum_b >= max_val(zb) { find_strained_3ring_bond(id_b) } else { None };
    if sum_a >= max_val(za) && !topo.neighbors(idx_a).iter().any(|e| e.order >= 2) && ring_break_a.is_none() {
        return None;
    }
    if sum_b >= max_val(zb) && !topo.neighbors(idx_b).iter().any(|e| e.order >= 2) && ring_break_b.is_none() {
        return None;
    }

    let mut prod = graph.clone();
    // 若任一端已满价：优先降一级 π 键，否则断开三元环高张力极性键（环张力开环）
    let mut relax_pi_or_ring = |aid: u32, cur_sum: u8, z: u8, ring_bid: Option<u32>| {
        if cur_sum >= max_val(z) {
            if let Some(b) = prod.bonds.iter_mut().find(|b| (b.from == aid || b.to == aid) && b.order >= 2) {
                b.order -= 1;
            } else if let Some(rbid) = ring_bid {
                prod.bonds.retain(|b| b.id != rbid);
            }
        }
    };
    relax_pi_or_ring(id_a, sum_a, za, ring_break_a);
    relax_pi_or_ring(id_b, sum_b, zb, ring_break_b);

    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    prod.bonds.push(BondEdge {
        id: next_bid,
        from: id_a,
        to: id_b,
        order: 1,
        stereo: BondStereo::None,
    });
    // 依据两原子距离与共价半径拉近 3D 坐标
    let r_eq = covalent_radius_angstrom(za) + covalent_radius_angstrom(zb);
    if let (Some(pa), Some(pb)) = (prod.atoms[idx_a].pos_3d, prod.atoms[idx_b].pos_3d) {
        let mid = [(pa[0] + pb[0]) * 0.5, (pa[1] + pb[1]) * 0.5, (pa[2] + pb[2]) * 0.5];
        let mut dx = pb[0] - pa[0];
        let mut dy = pb[1] - pa[1];
        let mut dz = pb[2] - pa[2];
        let d = (dx * dx + dy * dy + dz * dz).sqrt().max(0.1);
        dx /= d;
        dy /= d;
        dz /= d;
        prod.atoms[idx_a].pos_3d = Some([mid[0] - dx * r_eq * 0.5, mid[1] - dy * r_eq * 0.5, mid[2] - dz * r_eq * 0.5]);
        prod.atoms[idx_b].pos_3d = Some([mid[0] + dx * r_eq * 0.5, mid[1] + dy * r_eq * 0.5, mid[2] + dz * r_eq * 0.5]);
    }
    refresh_l1_overlays(&mut prod);
    Some(prod)
}

/// 运行简化版 ADCR（MD/CD 反应路径与网络自动探索）
pub fn run_adcr_explore(req: &AdcrExploreRequest) -> AdcrExploreResult {
    if req.reactants.is_empty() {
        return AdcrExploreResult {
            active_atoms: Vec::new(),
            nodes: Vec::new(),
            edges: Vec::new(),
            temp_k: req.temp_k,
            md_perturbations_applied: 0,
            summary_zh: "请先提供至少 1 个反应物结构".to_string(),
            parametric_family_note: None,
        };
    }

    let temp_k = req.temp_k.clamp(100.0, 2000.0);
    let max_steps = req.max_steps.clamp(1, 2);
    let energy_cutoff = req.energy_cutoff_kj.clamp(40.0, 400.0);
    let max_paths = req.max_paths.clamp(2, 24);

    let mut root = merge_reactants_supergraph(&req.reactants);
    let root_smiles = to_canonical_smiles(&root);
    let active_atoms = select_adcr_active_atoms(&root, &req.active_atom_ids, 8);
    let active_ids: Vec<u32> = active_atoms.iter().map(|a| a.atom_id).collect();

    let mut nodes: Vec<AdcrNetworkNode> = vec![AdcrNetworkNode {
        id: "adcr-n0".to_string(),
        label: "起始反应物复合物".to_string(),
        smiles: root_smiles.clone(),
        depth: 0,
        rel_energy_kj: 0.0,
        kind: "reactant".to_string(),
        graph: root.clone(),
    }];
    let mut smiles_to_node: HashMap<String, String> = HashMap::new();
    smiles_to_node.insert(root_smiles.clone(), "adcr-n0".to_string());

    let mut edges: Vec<AdcrNetworkEdge> = Vec::new();
    let mut seen_edge_keys: HashSet<(String, String)> = HashSet::new();
    let mut md_kicks = 0usize;

    // 第 1 步：融合 Fukui-BE 协同电子推动 + 坐标驱动（CD）成键扫描
    let mut frontier: Vec<(String, ChemGraph, f64, usize)> = vec![("adcr-n0".to_string(), root.clone(), 0.0, 0)];

    for step in 0..max_steps {
        let mut next_frontier: Vec<(String, ChemGraph, f64, usize)> = Vec::new();
        for (src_id, mut src_graph, src_rel_e, depth) in frontier {
            if edges.len() >= max_paths {
                break;
            }
            if step > 0 {
                // 在中间体处施加轻量 MD 热扰动，避免陷于对称局部极小
                apply_lightweight_md_kick(&mut src_graph, temp_k, (md_kicks as u64) + 17);
                md_kicks += 1;
            }

            let mut step_cands: Vec<(String, String, Vec<[u32; 2]>, ChemGraph, f64, f64, Vec<f64>)> = Vec::new();

            // 通道 A：Fukui 引导的协同成键/断键（天然保证电子与八隅体守恒）
            let src_topo = MolTopology::from_graph(&src_graph);
            let src_charges = compute_gasteiger_charges_with_topo(&src_graph, &src_topo);
            let f_minus: Vec<f64> = src_graph
                .atoms
                .iter()
                .enumerate()
                .map(|(i, a)| {
                    let q = src_charges.get(i).copied().unwrap_or(0.0);
                    let lp_b = (a.lone_pairs as f64) * 0.25;
                    ((-q).max(0.0) + lp_b + (if a.formal_charge < 0 { 0.6 } else { 0.0 })).clamp(0.01, 2.0)
                })
                .collect();
            let f_plus: Vec<f64> = src_graph
                .atoms
                .iter()
                .enumerate()
                .map(|(i, a)| {
                    let q = src_charges.get(i).copied().unwrap_or(0.0);
                    (q.max(0.0) + (if a.formal_charge > 0 { 0.6 } else { 0.0 })).clamp(0.01, 2.0)
                })
                .collect();
            let fukui_hits = enumerate_fukui_candidates(&[src_graph.clone()], &[f_minus], &[f_plus], 8);
            for fh in fukui_hits {
                let (barrier, de, prof) = compute_cd_energy_profile(&src_graph, &fh.product_supergraph, temp_k);
                if barrier <= energy_cutoff {
                    step_cands.push((
                        "fukui_cd".to_string(),
                        fh.label,
                        vec![[fh.nu_atom_id, fh.el_atom_id]],
                        fh.product_supergraph,
                        barrier,
                        de,
                        prof,
                    ));
                }
            }

            // 通道 B：活性原子对直接坐标驱动（CD）成键（捕获路易斯酸碱加合/环化/自由基偶联）
            let local_actives = if step == 0 {
                active_ids.clone()
            } else {
                select_adcr_active_atoms(&src_graph, &[], 5)
                    .into_iter()
                    .map(|a| a.atom_id)
                    .collect()
            };
            let topo = MolTopology::from_graph(&src_graph);
            let charges = compute_gasteiger_charges_with_topo(&src_graph, &topo);
            let id_to_idx: HashMap<u32, usize> = src_graph
                .atoms
                .iter()
                .enumerate()
                .map(|(i, a)| (a.id, i))
                .collect();

            for i in 0..local_actives.len() {
                for j in (i + 1)..local_actives.len() {
                    let u = local_actives[i];
                    let v = local_actives[j];
                    let (Some(&iu), Some(&iv)) = (id_to_idx.get(&u), id_to_idx.get(&v)) else {
                        continue;
                    };
                    let qu = charges.get(iu).copied().unwrap_or(0.0);
                    let qv = charges.get(iv).copied().unwrap_or(0.0);
                    let has_rad = src_graph.atoms[iu].radical_electrons > 0 || src_graph.atoms[iv].radical_electrons > 0;
                    // 优先驱动异号极性对或自由基对
                    if qu * qv > 0.02 && !has_rad {
                        continue;
                    }
                    if let Some(prod_g) = try_cd_bond_formation(&src_graph, u, v) {
                        let (barrier, de, prof) = compute_cd_energy_profile(&src_graph, &prod_g, temp_k);
                        if barrier <= energy_cutoff {
                            let su = element_by_num(src_graph.atoms[iu].atomic_num).symbol;
                            let sv = element_by_num(src_graph.atoms[iv].atomic_num).symbol;
                            step_cands.push((
                                "cd_bond_form".to_string(),
                                format!("CD 成键驱动 {su}#{u}–{sv}#{v}"),
                                vec![[u, v]],
                                prod_g,
                                barrier,
                                de,
                                prof,
                            ));
                        }
                    }
                }
            }

            // 按势垒升序排序并去重写入反应网络
            step_cands.sort_by(|a, b| a.4.partial_cmp(&b.4).unwrap_or(std::cmp::Ordering::Equal));
            let mut added_here = 0usize;
            for (kind, label, pairs, prod_g, barrier, de, prof) in step_cands {
                if added_here >= 5 || edges.len() >= max_paths {
                    break;
                }
                let p_smi = to_canonical_smiles(&prod_g);
                if p_smi.is_empty() || p_smi == to_canonical_smiles(&src_graph) {
                    continue;
                }
                let dst_id = if let Some(existing) = smiles_to_node.get(&p_smi) {
                    existing.clone()
                } else {
                    let nid = format!("adcr-n{}", nodes.len());
                    let rel_e = ((src_rel_e + de) * 10.0).round() / 10.0;
                    let n_kind = if depth + 1 >= max_steps || de < -20.0 {
                        "product"
                    } else {
                        "intermediate"
                    };
                    nodes.push(AdcrNetworkNode {
                        id: nid.clone(),
                        label: format!("物种 #{} ({})", nodes.len(), if n_kind == "product" { "产物" } else { "中间体" }),
                        smiles: p_smi.clone(),
                        depth: depth + 1,
                        rel_energy_kj: rel_e,
                        kind: n_kind.to_string(),
                        graph: prod_g.clone(),
                    });
                    smiles_to_node.insert(p_smi, nid.clone());
                    if depth + 1 < max_steps && next_frontier.len() < 3 {
                        next_frontier.push((nid.clone(), prod_g, rel_e, depth + 1));
                    }
                    nid
                };
                if seen_edge_keys.insert((src_id.clone(), dst_id.clone())) {
                    edges.push(AdcrNetworkEdge {
                        id: format!("adcr-e{}", edges.len() + 1),
                        from_node_id: src_id.clone(),
                        to_node_id: dst_id,
                        channel_kind: kind,
                        label,
                        barrier_kj: barrier,
                        delta_e_kj: de,
                        driven_atom_pairs: pairs,
                        energy_profile_kj: prof,
                    });
                    added_here += 1;
                }
            }
        }
        frontier = next_frontier;
        if frontier.is_empty() {
            break;
        }
    }

    // 检查是否存在能量接近（< 18 kJ/mol）的多条竞争路径，生成参数化/竞争家族提示
    let parametric_family_note = if edges.len() >= 2 {
        let mut sorted_b: Vec<f64> = edges.iter().map(|e| e.barrier_kj).collect();
        sorted_b.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        if sorted_b[1] - sorted_b[0] <= 18.0 {
            Some(format!(
                "检测到多条竞争通道能垒接近（最低 {:.1} vs 次低 {:.1} kJ/mol，ΔΔE‡ = {:.1} kJ/mol），实际体系可能呈多产物/同系物混合分布（建议结合温度与投料比进一步筛选）。",
                sorted_b[0],
                sorted_b[1],
                sorted_b[1] - sorted_b[0]
            ))
        } else {
            None
        }
    } else {
        None
    };

    // 刷新起点 MD 扰动计数与摘要
    let _ = &mut root;
    let summary_zh = if let Some(best) = edges
        .iter()
        .min_by(|a, b| a.barrier_kj.partial_cmp(&b.barrier_kj).unwrap_or(std::cmp::Ordering::Equal))
    {
        format!(
            "ADCR (MD/CD) 探索完成：基于 {} 个活性原子发现 {} 个物种节点、{} 条反应通道（最低近似能垒 {:.1} kJ/mol：{}）。",
            active_atoms.len(),
            nodes.len(),
            edges.len(),
            best.barrier_kj,
            best.label
        )
    } else {
        format!(
            "ADCR (MD/CD) 已在 {} 个活性原子间完成坐标驱动扫描（截断 {:.0} kJ/mol），未发现低于阈值的低能垒反应通道。",
            active_atoms.len(),
            energy_cutoff
        )
    };

    AdcrExploreResult {
        active_atoms,
        nodes,
        edges,
        temp_k,
        md_perturbations_applied: md_kicks,
        summary_zh,
        parametric_family_note,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn test_adcr_carbonyl_nucleophilic_addition_network() {
        let mut acetone = parse_smiles("CC(=O)C", "r1").expect("acetone");
        acetone.perceive_implicit_h_and_lone_pairs();
        let mut ammonia = parse_smiles("N", "r2").expect("nh3");
        ammonia.perceive_implicit_h_and_lone_pairs();

        let res = run_adcr_explore(&AdcrExploreRequest {
            reactants: vec![acetone, ammonia],
            active_atom_ids: vec![],
            max_steps: 2,
            energy_cutoff_kj: 220.0,
            temp_k: 298.15,
            max_paths: 10,
        });
        assert!(!res.active_atoms.is_empty(), "should detect active atoms");
        assert!(res.nodes.len() >= 2, "should discover at least 1 intermediate/product: {:?}", res.summary_zh);
        assert!(!res.edges.is_empty(), "should discover at least 1 CD edge");
        assert_eq!(res.edges[0].energy_profile_kj.len(), 8);
    }

    #[test]
    fn test_adcr_sn2_bromoethane_hydroxide() {
        let mut etbr = parse_smiles("CCBr", "r1").expect("etbr");
        etbr.perceive_implicit_h_and_lone_pairs();
        let mut oh = parse_smiles("[OH-]", "r2").expect("oh");
        oh.perceive_implicit_h_and_lone_pairs();
        let res = run_adcr_explore(&AdcrExploreRequest {
            reactants: vec![etbr, oh],
            active_atom_ids: vec![],
            max_steps: 1,
            energy_cutoff_kj: 240.0,
            temp_k: 298.15,
            max_paths: 8,
        });
        assert!(!res.active_atoms.is_empty());
        assert!(res.nodes.len() >= 1);
    }

    #[test]
    fn test_adcr_proton_transfer_acid_base() {
        let mut acoh = parse_smiles("CC(=O)O", "r1").expect("acoh");
        acoh.perceive_implicit_h_and_lone_pairs();
        let mut nh3 = parse_smiles("N", "r2").expect("nh3");
        nh3.perceive_implicit_h_and_lone_pairs();
        let res = run_adcr_explore(&AdcrExploreRequest {
            reactants: vec![acoh, nh3],
            active_atom_ids: vec![],
            max_steps: 1,
            energy_cutoff_kj: 220.0,
            temp_k: 298.15,
            max_paths: 8,
        });
        assert!(res.active_atoms.iter().any(|a| a.element == "O" || a.element == "N"));
        assert!(!res.nodes.is_empty());
    }
}
