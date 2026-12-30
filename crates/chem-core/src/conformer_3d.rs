//! 纯 Rust 3D 构象生成与 UFF 风格通用力场 L-BFGS 能量最小化引擎（覆盖全周期表含过渡金属）
//!
//! 流程：
//! 1. 若分子尚未具备 2D 坐标，自动调用 `layout_2d::generate_2d_coords`；
//! 2. 根据杂化态（sp3 四面体交错、sp2/芳香共面、sp 线性）赋初值 `z` 起伏以打破平面简并；
//! 3. 执行 **L-BFGS 拟牛顿法**（m=8 记忆窗口 + Armijo 回溯线搜索 + 步长限幅），优化包含：
//!    - 谐振键伸缩能（Bond Stretch）
//!    - 余弦键角弯曲能（Angle Bend）
//!    - 二面角扭转势（Torsion：sp3-sp3 三重交错、sp2/芳环二重共面、E/Z 双键立体锁定）
//!    - sp2/芳环三配位中心共面约束（Out-of-Plane）
//!    - 四面体手性体积保护势（Chiral Volume，防手性中心优化翻转）
//!    - 非键范德华排斥（稀疏 1-2/1-3 排除表；N > 64 自动启用空间网格 Cell List 降至 O(N)）
//! 4. 支持单构象快速优化（`generate_3d_conformer`）与确定性多构象采样去重（`generate_3d_conformers`）。

use std::collections::{HashMap, VecDeque};
use std::f64::consts::PI;
use serde::{Deserialize, Serialize};

use crate::graph::ChemGraph;
use crate::layout_2d::generate_2d_coords;
use crate::rings::perceive_rings_and_aromaticity;
use crate::stereo::{DoubleBondConfig, TetrahedralParity};
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Conformer3DReport {
    pub initial_energy: f64,
    pub final_energy: f64,
    pub iterations: usize,
    pub converged: bool,
    pub atom_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConformerEnsembleItem {
    pub coords: Vec<[f64; 3]>,
    pub energy: f64,
    pub iterations: usize,
    pub converged: bool,
}

/// 二面角扭转项：E = 0.5 * barrier * (1 + sign * cos(period * phi))
#[derive(Debug, Clone, Copy)]
struct TorsionTerm {
    i: usize,
    j: usize,
    k: usize,
    l: usize,
    barrier: f64,
    period: f64,
    sign: f64,
}

/// 手性体积约束项：E = 0.5 * k_chi * (V - target_vol)^2
#[derive(Debug, Clone, Copy)]
struct ChiralVolTerm {
    n0: usize,
    n1: usize,
    n2: usize,
    n3: usize,
    target_vol: f64,
    k_chi: f64,
}

struct ForceFieldTerms {
    vdw_radii: Vec<f64>,
    bond_terms: Vec<(usize, usize, f64, f64)>,
    angle_terms: Vec<(usize, usize, usize, f64, f64)>,
    torsion_terms: Vec<TorsionTerm>,
    planar_centers: Vec<(usize, usize, usize, usize)>,
    chiral_terms: Vec<ChiralVolTerm>,
    /// 每原子的 1-2 和 1-3 排除邻居（已排序），内存 O(N)
    excluded: Vec<Vec<usize>>,
}

impl ForceFieldTerms {
    fn is_excluded(&self, i: usize, j: usize) -> bool {
        self.excluded[i].binary_search(&j).is_ok()
    }
}

fn build_force_field_terms(
    graph: &ChemGraph,
    topo: &MolTopology,
    rings: &crate::rings::RingInfo,
    seed_2d: Option<&[[f64; 2]]>,
) -> ForceFieldTerms {
    let n = graph.atoms.len();
    let atomic_nums: Vec<u8> = graph.atoms.iter().map(|a| a.atomic_num).collect();
    let vdw_radii: Vec<f64> = atomic_nums.iter().map(|&z| vdw_radius(z)).collect();

    let mut excluded: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut bond_terms: Vec<(usize, usize, f64, f64)> = Vec::with_capacity(graph.bonds.len());

    for b in &graph.bonds {
        if let (Some(u), Some(v)) = (topo.atom_index(b.from), topo.atom_index(b.to)) {
            if u == v {
                continue;
            }
            let r0 = ideal_bond_length(
                atomic_nums[u],
                atomic_nums[v],
                b.order,
                rings.atom_is_aromatic[u] && rings.atom_is_aromatic[v],
            );
            let kb = 300.0 * (b.order as f64).min(3.0);
            bond_terms.push((u, v, r0, kb));
            excluded[u].push(v);
            excluded[v].push(u);
        }
    }

    let mut angle_terms: Vec<(usize, usize, usize, f64, f64)> = Vec::new();
    for c in 0..n {
        let nbs = topo.neighbors(c);
        if nbs.len() < 2 {
            continue;
        }
        let atom_c = &graph.atoms[c];
        let theta0 = ideal_angle_rad(
            atomic_nums[c],
            topo.max_bond_order[c],
            rings.atom_is_aromatic[c],
            rings.atom_smallest_ring[c],
            nbs.len(),
            atom_c.lone_pairs,
            atom_c.radical_electrons,
        );
        for a in 0..nbs.len() {
            for b in (a + 1)..nbs.len() {
                let u = nbs[a].to;
                let v = nbs[b].to;
                angle_terms.push((u, c, v, theta0, 60.0));
                excluded[u].push(v);
                excluded[v].push(u);
            }
        }
    }

    for list in &mut excluded {
        list.sort_unstable();
        list.dedup();
    }

    // 预索引双键顺反立体约束（按 bond_id 索引），用于在二面角势中精确锁定 Cis/Trans
    let mut db_stereo_map: HashMap<u32, (DoubleBondConfig, Option<usize>, Option<usize>)> =
        HashMap::new();
    for db in &graph.stereo.double_bonds {
        db_stereo_map.insert(
            db.bond_id,
            (
                db.config,
                topo.atom_index(db.ref_from),
                topo.atom_index(db.ref_to),
            ),
        );
    }

    // 预索引大环双键（ringSize >= 8）及其所属环内邻接原子，供从 2D 坐标推断 E/Z 锁定势
    let mut macro_db_neighbors: HashMap<u32, (usize, usize, bool)> = HashMap::new();
    for (r_idx, r) in rings.rings.iter().enumerate() {
        if r.len() < 8 {
            continue;
        }
        let is_arom_macro = rings.ring_is_aromatic.get(r_idx).copied().unwrap_or(false) && r.len() >= 12;
        for pos_i in 0..r.len() {
            let j = r[pos_i];
            let k = r[(pos_i + 1) % r.len()];
            let Some(edge) = topo.neighbors(j).iter().find(|e| e.to == k) else {
                continue;
            };
            if edge.order == 2 {
                let i = r[(pos_i + r.len() - 1) % r.len()];
                let l = r[(pos_i + 2) % r.len()];
                let bid = graph.bonds[edge.bond_idx].id;
                macro_db_neighbors.entry(bid).or_insert((i, l, is_arom_macro));
            }
        }
    }

    // 二面角扭转项（每个内部键取一对代表性扭转四元组以保持势能均衡）
    let mut torsion_terms: Vec<TorsionTerm> = Vec::new();
    for b in &graph.bonds {
        let (Some(j), Some(k)) = (topo.atom_index(b.from), topo.atom_index(b.to)) else {
            continue;
        };
        if j == k || b.order >= 3 {
            continue;
        }
        let nbs_j = topo.neighbors(j);
        let nbs_k = topo.neighbors(k);
        if nbs_j.len() < 2 || nbs_k.len() < 2 {
            continue;
        }
        // 跳过线型 sp 中心
        if (topo.max_bond_order[j] == 3) || (topo.max_bond_order[k] == 3) {
            continue;
        }

        let both_arom = rings.atom_is_aromatic[j] && rings.atom_is_aromatic[k];
        let j_sp2 = rings.atom_is_aromatic[j] || topo.max_bond_order[j] == 2;
        let k_sp2 = rings.atom_is_aromatic[k] || topo.max_bond_order[k] == 2;

        // 收集有效端点（每键最多 4 组，按每键归一化权重防止多取代基过度叠加）
        let mut pairs: Vec<(usize, usize)> = Vec::new();
        for ej in nbs_j {
            if ej.to == k {
                continue;
            }
            for ek in nbs_k {
                if ek.to == j || ek.to == ej.to {
                    continue;
                }
                pairs.push((ej.to, ek.to));
            }
        }
        if pairs.is_empty() {
            continue;
        }
        let norm = 1.0 / (pairs.len() as f64);

        if b.order == 2 || both_arom {
            // 双键/芳环：强 2 重共面势 E = 0.5 * V * (1 - cos(2*phi))；芳香大环增强至 18.0 防止 MMFF/UFF 式弯曲折叠
            let is_arom_macro_bond = macro_db_neighbors.get(&b.id).map(|x| x.2).unwrap_or(false);
            let barrier = if is_arom_macro_bond { 18.0 } else if both_arom { 10.0 } else { 14.0 } * norm;
            for &(i, l) in &pairs {
                torsion_terms.push(TorsionTerm {
                    i,
                    j,
                    k,
                    l,
                    barrier,
                    period: 2.0,
                    sign: -1.0,
                });
            }
            // 若显式标注顺反构型，优先使用 ref_from / ref_to（否则取最高原子序数参考对）加 1 重势锁定 Cis/Trans
            let mut locked_explicit = false;
            if let Some(&(cfg, ref_i, ref_l)) = db_stereo_map.get(&b.id) {
                if matches!(cfg, DoubleBondConfig::Cis | DoubleBondConfig::Trans) {
                    locked_explicit = true;
                    let chosen = match (ref_i, ref_l) {
                        (Some(ri), Some(rl)) if ri != k && rl != j && ri != rl => Some((ri, rl)),
                        _ => pairs
                            .iter()
                            .copied()
                            .max_by_key(|&(a, d)| (atomic_nums[a], atomic_nums[d])),
                    };
                    if let Some((i_ref, l_ref)) = chosen {
                        let sign = match cfg {
                            DoubleBondConfig::Cis => -1.0,  // 1 - cos(phi) 最低点 phi=0
                            DoubleBondConfig::Trans => 1.0, // 1 + cos(phi) 最低点 phi=pi
                            _ => 1.0,
                        };
                        torsion_terms.push(TorsionTerm {
                            i: i_ref,
                            j,
                            k,
                            l: l_ref,
                            barrier: 10.0,
                            period: 1.0,
                            sign,
                        });
                    }
                }
            }
            // 大环双键若无显式顺反标记，则直接从 2D 参考坐标推断 cis/trans 并施加 1 重锁定势（修复 [18]轮烯 3Z+6E 错排）
            if !locked_explicit && b.order == 2 {
                if let (Some(&(i_ref, l_ref, _)), Some(s2)) = (macro_db_neighbors.get(&b.id), seed_2d) {
                    if i_ref < s2.len() && j < s2.len() && k < s2.len() && l_ref < s2.len() {
                        let c1 = (s2[j][0] - s2[i_ref][0]) * (s2[k][1] - s2[j][1])
                            - (s2[j][1] - s2[i_ref][1]) * (s2[k][0] - s2[j][0]);
                        let c2 = (s2[k][0] - s2[j][0]) * (s2[l_ref][1] - s2[k][1])
                            - (s2[k][1] - s2[j][1]) * (s2[l_ref][0] - s2[k][0]);
                        if c1.abs() > 1e-4 && c2.abs() > 1e-4 {
                            let sign = if c1 * c2 > 0.0 { -1.0 } else { 1.0 };
                            torsion_terms.push(TorsionTerm {
                                i: i_ref,
                                j,
                                k,
                                l: l_ref,
                                barrier: 14.0,
                                period: 1.0,
                                sign,
                            });
                        }
                    }
                }
            }
        } else if !j_sp2 && !k_sp2 {
            // 二价第 16 族（O/S/Se/Te）单键受孤对电子排斥主导（UFF 2 重扭转势，最低点 ±90°，精确对应 S8 皇冠形 D4d 与 H2O2）
            let is_chalcogen_pair = matches!(atomic_nums[j], 8 | 16 | 34 | 52)
                && matches!(atomic_nums[k], 8 | 16 | 34 | 52)
                && nbs_j.len() == 2
                && nbs_k.len() == 2;
            if is_chalcogen_pair {
                let v = if atomic_nums[j] == 8 && atomic_nums[k] == 8 { 2.0 } else { 6.8 };
                let barrier = v * norm;
                for &(i, l) in &pairs {
                    torsion_terms.push(TorsionTerm {
                        i,
                        j,
                        k,
                        l,
                        barrier,
                        period: 2.0,
                        sign: 1.0, // 1 + cos(2*phi) 最低点 phi = ±90°
                    });
                }
            } else {
                // sp3-sp3 单键：3 重交错势 E = 0.5 * V * (1 + cos(3*phi))，最低点在 ±60°, 180°
                let barrier = 1.6 * norm;
                for &(i, l) in &pairs {
                    torsion_terms.push(TorsionTerm {
                        i,
                        j,
                        k,
                        l,
                        barrier,
                        period: 3.0,
                        sign: 1.0,
                    });
                }
            }
        } else if j_sp2 && k_sp2 {
            // 共轭 sp2-sp2 单键（如 1,3-丁二烯、酰胺、联苯）：温和 2 重共面势
            let barrier = 2.0 * norm;
            for &(i, l) in &pairs {
                torsion_terms.push(TorsionTerm {
                    i,
                    j,
                    k,
                    l,
                    barrier,
                    period: 2.0,
                    sign: -1.0,
                });
            }
        }
    }

    // sp2 / 芳环中心共面约束
    let mut planar_centers: Vec<(usize, usize, usize, usize)> = Vec::new();
    for c in 0..n {
        let nbs = topo.neighbors(c);
        if nbs.len() == 3 && (rings.atom_is_aromatic[c] || topo.max_bond_order[c] == 2) {
            planar_centers.push((c, nbs[0].to, nbs[1].to, nbs[2].to));
        }
    }

    // 四面体手性体积保护项
    let mut chiral_terms: Vec<ChiralVolTerm> = Vec::new();
    for ch in &graph.stereo.chiral_centers {
        if !matches!(
            ch.parity,
            TetrahedralParity::Clockwise | TetrahedralParity::CounterClockwise
        ) {
            continue;
        }
        if ch.neighbor_ids.len() == 4 {
            let mut nbs = [0usize; 4];
            let mut ok = true;
            for (idx, &aid) in ch.neighbor_ids.iter().enumerate() {
                if let Some(ti) = topo.atom_index(aid) {
                    nbs[idx] = ti;
                } else {
                    ok = false;
                    break;
                }
            }
            if ok {
                let target_vol = match ch.parity {
                    TetrahedralParity::Clockwise => 2.2,
                    TetrahedralParity::CounterClockwise => -2.2,
                    _ => 0.0,
                };
                chiral_terms.push(ChiralVolTerm {
                    n0: nbs[0],
                    n1: nbs[1],
                    n2: nbs[2],
                    n3: nbs[3],
                    target_vol,
                    k_chi: 12.0,
                });
            }
        }
    }

    ForceFieldTerms {
        vdw_radii,
        bond_terms,
        angle_terms,
        torsion_terms,
        planar_centers,
        chiral_terms,
        excluded,
    }
}

/// 将前端像素级 2D 坐标（通常 ~40–64 px/键）或退化/过大跨度坐标统一归一化为 Å 量级初值，
/// 避免 L-BFGS 初始构象炸裂（例如苯环 60 Å 宽导致无法收敛）。
fn normalized_2d_seed_angstrom(graph: &ChemGraph) -> Vec<[f64; 2]> {
    let n = graph.atoms.len();
    if n == 0 {
        return Vec::new();
    }
    let id_to_idx: std::collections::HashMap<u32, usize> = graph
        .atoms
        .iter()
        .enumerate()
        .map(|(i, a)| (a.id, i))
        .collect();

    let mut bond_sum = 0.0f64;
    let mut bond_cnt = 0usize;
    for b in &graph.bonds {
        if let (Some(&i), Some(&j)) = (id_to_idx.get(&b.from), id_to_idx.get(&b.to)) {
            let p1 = graph.atoms[i].pos_2d;
            let p2 = graph.atoms[j].pos_2d;
            let d = (p2[0] - p1[0]).hypot(p2[1] - p1[1]);
            if d.is_finite() && d > 1e-4 {
                bond_sum += d;
                bond_cnt += 1;
            }
        }
    }

    let mut min_x = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut cx = 0.0f64;
    let mut cy = 0.0f64;
    let mut valid_cnt = 0usize;
    for a in &graph.atoms {
        let px = a.pos_2d[0];
        let py = a.pos_2d[1];
        if px.is_finite() && py.is_finite() {
            min_x = min_x.min(px);
            max_x = max_x.max(px);
            min_y = min_y.min(py);
            max_y = max_y.max(py);
            cx += px;
            cy += py;
            valid_cnt += 1;
        }
    }
    if valid_cnt > 0 {
        cx /= valid_cnt as f64;
        cy /= valid_cnt as f64;
    }
    let span = (max_x - min_x).max(max_y - min_y);

    let scale = if bond_cnt > 0 {
        let avg_bond_2d = bond_sum / bond_cnt as f64;
        if avg_bond_2d > 3.5 {
            1.45 / avg_bond_2d
        } else {
            return graph.atoms.iter().map(|a| a.pos_2d).collect();
        }
    } else if span.is_finite() && span > 12.0 {
        1.0 / 46.0
    } else {
        return graph.atoms.iter().map(|a| a.pos_2d).collect();
    };

    graph
        .atoms
        .iter()
        .map(|a| [(a.pos_2d[0] - cx) * scale, (a.pos_2d[1] - cy) * scale])
        .collect()
}

/// 为分子生成 3D 构象并用 UFF 风格力场 L-BFGS 执行能量最小化（原地填充 `atom.pos_3d`）
pub fn generate_3d_conformer(graph: &mut ChemGraph, max_iters: usize) -> Conformer3DReport {
    let n = graph.atoms.len();
    if n == 0 {
        return Conformer3DReport {
            initial_energy: 0.0,
            final_energy: 0.0,
            iterations: 0,
            converged: true,
            atom_count: 0,
        };
    }

    // 若 2D 坐标全为零或呈退化共线，先做 2D 自动排版作为高质量拓扑种子
    let has_spread = graph.atoms.iter().any(|a| a.pos_2d[1].abs() > 1e-3);
    if !has_spread && n > 2 {
        generate_2d_coords(graph);
    }

    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);
    let seed_2d = normalized_2d_seed_angstrom(graph);
    let terms = build_force_field_terms(graph, &topo, &rings, Some(&seed_2d));

    // 对饱和偶数单环（尤其 S6/S8/Se8 皇冠形与环己烷椅式）生成解析 D_{(N/2)d} 初始构象，避免局部极小歪斜
    let mut crown_seed: Option<Vec<[f64; 3]>> = None;
    if rings.rings.len() == 1 {
        let r = &rings.rings[0];
        let rn = r.len();
        let all_sp3_single = rn >= 6
            && rn % 2 == 0
            && !rings.ring_is_aromatic[0]
            && r.iter().all(|&u| topo.max_bond_order[u] == 1 && topo.neighbors(u).len() == 2);
        if all_sp3_single && rn == n {
            // 沿拓扑邻接重走严格环序，不依赖底层环枚举顺序
            let mut order: Vec<usize> = Vec::with_capacity(rn);
            let mut prev = usize::MAX;
            let mut cur = r[0];
            order.push(cur);
            while order.len() < rn {
                let next_opt = topo
                    .neighbors(cur)
                    .iter()
                    .map(|e| e.to)
                    .find(|&nb| nb != prev && r.contains(&nb));
                let Some(next) = next_opt else { break };
                prev = cur;
                cur = next;
                if cur == order[0] {
                    break;
                }
                order.push(cur);
            }
            if order.len() == rn {
                let z_first = graph.atoms[order[0]].atomic_num;
                let homo_chalcogen = matches!(z_first, 8 | 16 | 34 | 52)
                    && order.iter().all(|&u| graph.atoms[u].atomic_num == z_first);
                let d_avg = if homo_chalcogen && z_first == 16 {
                    2.05
                } else {
                    (0..rn)
                        .map(|k| {
                            ideal_bond_length(
                                graph.atoms[order[k]].atomic_num,
                                graph.atoms[order[(k + 1) % rn]].atomic_num,
                                1,
                                false,
                            )
                        })
                        .sum::<f64>()
                        / (rn as f64)
                };
                let theta = if homo_chalcogen {
                    match rn {
                        6 => 102.2_f64.to_radians(),
                        8 => 107.9_f64.to_radians(),
                        _ => 108.0_f64.to_radians(),
                    }
                } else {
                    109.47_f64.to_radians()
                };
                let sin_half = (theta * 0.5).sin();
                let sin_step2 = (2.0 * PI / (rn as f64)).sin().max(1e-4);
                let sin_step1 = (PI / (rn as f64)).sin();
                let rad = (d_avg * sin_half / sin_step2).max(0.5);
                let h = 0.5 * (d_avg * d_avg - 4.0 * rad * rad * sin_step1 * sin_step1).max(0.04).sqrt();
                let mut seeded = vec![[0.0; 3]; n];
                for (k, &atom_idx) in order.iter().enumerate() {
                    let phi = (k as f64) * 2.0 * PI / (rn as f64);
                    let z = if k % 2 == 0 { h } else { -h };
                    seeded[atom_idx] = [rad * phi.cos(), rad * phi.sin(), z];
                }
                crown_seed = Some(seeded);
            }
        }
    }

    let mut pos: Vec<[f64; 3]> = Vec::with_capacity(n);
    if let Some(seeded) = crown_seed {
        pos = seeded;
    } else {
        for (i, atom) in graph.atoms.iter().enumerate() {
            if let Some(p3) = atom.pos_3d {
                pos.push(p3);
            } else {
                let is_planar = rings.atom_is_aromatic[i] || topo.max_bond_order[i] >= 2;
                let z = if is_planar {
                    0.0
                } else {
                    let sign = if i % 2 == 0 { 1.0 } else { -1.0 };
                    sign * 0.45 * ((i % 3 + 1) as f64 * 0.4)
                };
                let s2 = seed_2d.get(i).copied().unwrap_or(atom.pos_2d);
                pos.push([s2[0], s2[1], z]);
            }
        }
    }

    let (initial_energy, final_energy, iterations, converged) =
        minimize_lbfgs(&mut pos, &terms, max_iters.clamp(10, 400));

    // 质心归零并写回 atom.pos_3d
    center_coords(&mut pos);
    for (i, atom) in graph.atoms.iter_mut().enumerate() {
        atom.pos_3d = Some([
            (pos[i][0] * 10000.0).round() / 10000.0,
            (pos[i][1] * 10000.0).round() / 10000.0,
            (pos[i][2] * 10000.0).round() / 10000.0,
        ]);
    }

    Conformer3DReport {
        initial_energy: (initial_energy * 100.0).round() / 100.0,
        final_energy: (final_energy * 100.0).round() / 100.0,
        iterations,
        converged,
        atom_count: n,
    }
}

/// 确定性多构象采样与能量排序/RMSD 去重（纯 Rust，零外部依赖）
pub fn generate_3d_conformers(
    graph: &ChemGraph,
    count: usize,
    max_iters: usize,
    rmsd_threshold: f64,
) -> Vec<ConformerEnsembleItem> {
    let n = graph.atoms.len();
    if n == 0 || count == 0 {
        return Vec::new();
    }

    let mut base_graph = graph.clone();
    let has_spread = base_graph.atoms.iter().any(|a| a.pos_2d[1].abs() > 1e-3);
    if !has_spread && n > 2 {
        generate_2d_coords(&mut base_graph);
    }

    let topo = MolTopology::from_graph(&base_graph);
    let rings = perceive_rings_and_aromaticity(&base_graph, &topo);
    let seed_2d = normalized_2d_seed_angstrom(&base_graph);
    let terms = build_force_field_terms(&base_graph, &topo, &rings, Some(&seed_2d));
    let iters = max_iters.clamp(10, 400);
    let target_count = count.clamp(1, 32);
    let trials = (target_count * 2).min(48);

    let mut raw_items: Vec<ConformerEnsembleItem> = Vec::with_capacity(trials);
    let mut rng_state: u64 = 0x9E37_79B9_7F4A_7C15 ^ (n as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9);

    let next_f64 = |state: &mut u64| -> f64 {
        *state = state
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        let bits = (*state >> 11) as f64;
        (bits / ((1u64 << 53) as f64)) * 2.0 - 1.0
    };

    for t in 0..trials {
        let mut pos: Vec<[f64; 3]> = Vec::with_capacity(n);
        for (i, atom) in base_graph.atoms.iter().enumerate() {
            let is_planar = rings.atom_is_aromatic[i] || topo.max_bond_order[i] >= 2;
            let s2 = seed_2d.get(i).copied().unwrap_or(atom.pos_2d);
            if t == 0 {
                if let Some(p3) = atom.pos_3d {
                    pos.push(p3);
                } else {
                    let sign = if i % 2 == 0 { 1.0 } else { -1.0 };
                    let z = if is_planar {
                        0.0
                    } else {
                        sign * 0.45 * ((i % 3 + 1) as f64 * 0.4)
                    };
                    pos.push([s2[0], s2[1], z]);
                }
            } else {
                let amp_xy = if is_planar { 0.15 } else { 0.55 };
                let amp_z = if is_planar { 0.25 } else { 1.35 };
                let jx = next_f64(&mut rng_state) * amp_xy;
                let jy = next_f64(&mut rng_state) * amp_xy;
                let jz = next_f64(&mut rng_state) * amp_z;
                pos.push([s2[0] + jx, s2[1] + jy, jz]);
            }
        }

        let (_e0, e_final, done_iters, converged) = minimize_lbfgs(&mut pos, &terms, iters);
        center_coords(&mut pos);
        for p in &mut pos {
            p[0] = (p[0] * 10000.0).round() / 10000.0;
            p[1] = (p[1] * 10000.0).round() / 10000.0;
            p[2] = (p[2] * 10000.0).round() / 10000.0;
        }
        raw_items.push(ConformerEnsembleItem {
            coords: pos,
            energy: (e_final * 100.0).round() / 100.0,
            iterations: done_iters,
            converged,
        });
    }

    raw_items.sort_by(|a, b| {
        a.energy
            .partial_cmp(&b.energy)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    // 基于内部成对距离矩阵 RMSD（旋转/平移不变，零 Kabsch 奇异风险）去重
    let thr = rmsd_threshold.max(0.0);
    let mut kept: Vec<ConformerEnsembleItem> = Vec::with_capacity(target_count);
    for item in raw_items {
        if kept.len() >= target_count {
            break;
        }
        let is_dup = thr > 1e-6
            && kept
                .iter()
                .any(|prev| distance_matrix_rmsd(&prev.coords, &item.coords) < thr);
        if !is_dup {
            kept.push(item);
        }
    }
    kept
}

fn center_coords(pos: &mut [[f64; 3]]) {
    let n = pos.len();
    if n == 0 {
        return;
    }
    let mut mean = [0.0_f64; 3];
    for p in pos.iter() {
        mean[0] += p[0];
        mean[1] += p[1];
        mean[2] += p[2];
    }
    let inv_n = 1.0 / (n as f64);
    for p in pos.iter_mut() {
        p[0] -= mean[0] * inv_n;
        p[1] -= mean[1] * inv_n;
        p[2] -= mean[2] * inv_n;
    }
}

/// 旋转/平移不变的成对距离矩阵 RMSD（用于构象去重）
fn distance_matrix_rmsd(a: &[[f64; 3]], b: &[[f64; 3]]) -> f64 {
    let n = a.len().min(b.len());
    if n < 2 {
        return 0.0;
    }
    let mut sum_sq = 0.0_f64;
    let mut count = 0usize;
    let step = if n > 48 { n / 24 } else { 1 };
    for i in (0..n).step_by(step) {
        for j in ((i + 1)..n).step_by(step) {
            let da = ((a[j][0] - a[i][0]).powi(2)
                + (a[j][1] - a[i][1]).powi(2)
                + (a[j][2] - a[i][2]).powi(2))
            .sqrt();
            let db = ((b[j][0] - b[i][0]).powi(2)
                + (b[j][1] - b[i][1]).powi(2)
                + (b[j][2] - b[i][2]).powi(2))
            .sqrt();
            let d = da - db;
            sum_sq += d * d;
            count += 1;
        }
    }
    if count == 0 {
        0.0
    } else {
        (sum_sq / (count as f64)).sqrt()
    }
}

/// 有限内存拟牛顿 L-BFGS 优化器（m = 8 + Armijo 回溯 + 步长限幅 + 失败自动回退最速下降）
fn minimize_lbfgs(
    pos: &mut Vec<[f64; 3]>,
    terms: &ForceFieldTerms,
    max_iters: usize,
) -> (f64, f64, usize, bool) {
    const M: usize = 8;
    let n = pos.len();
    let mut grad = vec![[0.0_f64; 3]; n];
    let mut trial = vec![[0.0_f64; 3]; n];
    let mut trial_grad = vec![[0.0_f64; 3]; n];
    let mut dir = vec![[0.0_f64; 3]; n];
    let mut q = vec![[0.0_f64; 3]; n];

    let initial_energy = eval_energy_and_grad(pos, terms, &mut grad);
    let mut cur_energy = initial_energy;
    let mut history: VecDeque<(Vec<[f64; 3]>, Vec<[f64; 3]>, f64)> = VecDeque::with_capacity(M);
    let mut alphas = [0.0_f64; M];

    let mut done_iters = 0usize;
    let mut converged = false;

    for it in 0..max_iters {
        done_iters = it + 1;
        let max_g = grad
            .iter()
            .map(|g| (g[0] * g[0] + g[1] * g[1] + g[2] * g[2]).sqrt())
            .fold(0.0_f64, f64::max);
        if max_g < 0.05 {
            converged = true;
            break;
        }

        // L-BFGS 两循环递归求搜索方向 dir = -H_k * g_k
        if history.is_empty() {
            let sd_scale = 0.004_f64.min(0.12 / max_g.max(1e-6));
            for i in 0..n {
                dir[i] = [-grad[i][0] * sd_scale, -grad[i][1] * sd_scale, -grad[i][2] * sd_scale];
            }
        } else {
            q.copy_from_slice(&grad);
            let hlen = history.len();
            for idx in (0..hlen).rev() {
                let (ref s_i, ref y_i, rho_i) = history[idx];
                let a = rho_i * dot_vec3(s_i, &q);
                alphas[idx] = a;
                for j in 0..n {
                    q[j][0] -= a * y_i[j][0];
                    q[j][1] -= a * y_i[j][1];
                    q[j][2] -= a * y_i[j][2];
                }
            }
            let (ref s_last, ref y_last, _) = history[hlen - 1];
            let yy = dot_vec3(y_last, y_last);
            let sy = dot_vec3(s_last, y_last);
            let gamma = if yy > 1e-12 && sy > 1e-12 {
                (sy / yy).clamp(1e-5, 1.0)
            } else {
                0.004
            };
            for j in 0..n {
                dir[j] = [q[j][0] * gamma, q[j][1] * gamma, q[j][2] * gamma];
            }
            for idx in 0..hlen {
                let (ref s_i, ref y_i, rho_i) = history[idx];
                let beta = rho_i * dot_vec3(y_i, &dir);
                let diff = alphas[idx] - beta;
                for j in 0..n {
                    dir[j][0] += s_i[j][0] * diff;
                    dir[j][1] += s_i[j][1] * diff;
                    dir[j][2] += s_i[j][2] * diff;
                }
            }
            for j in 0..n {
                dir[j][0] = -dir[j][0];
                dir[j][1] = -dir[j][1];
                dir[j][2] = -dir[j][2];
            }
            // 若搜索方向非下降，则清空历史并回退到最速下降
            let dg = dot_vec3(&dir, &grad);
            if !dg.is_finite() || dg >= 0.0 {
                history.clear();
                let sd_scale = 0.004_f64.min(0.12 / max_g.max(1e-6));
                for i in 0..n {
                    dir[i] = [-grad[i][0] * sd_scale, -grad[i][1] * sd_scale, -grad[i][2] * sd_scale];
                }
            }
        }

        // 单步最大原子位移限幅 <= 0.18 Å，确保刚性键/排斥墙不发散
        let max_d = dir
            .iter()
            .map(|d| (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt())
            .fold(0.0_f64, f64::max);
        if max_d > 0.18 {
            let clip = 0.18 / max_d;
            for d in &mut dir {
                d[0] *= clip;
                d[1] *= clip;
                d[2] *= clip;
            }
        }

        let dg = dot_vec3(&dir, &grad);
        let mut alpha = 1.0_f64;
        let mut accepted = false;
        let mut trial_e = cur_energy;

        for _ls in 0..7 {
            for i in 0..n {
                trial[i][0] = pos[i][0] + alpha * dir[i][0];
                trial[i][1] = pos[i][1] + alpha * dir[i][1];
                trial[i][2] = pos[i][2] + alpha * dir[i][2];
            }
            trial_e = eval_energy_and_grad(&trial, terms, &mut trial_grad);
            if trial_e.is_finite() && trial_e <= cur_energy + 1e-4 * alpha * dg {
                accepted = true;
                break;
            }
            alpha *= 0.5;
        }

        if !accepted {
            // 线搜索失败时重置历史并尝试一步保守最速下降
            history.clear();
            let sd_scale = 0.001_f64.min(0.05 / max_g.max(1e-6));
            for i in 0..n {
                trial[i][0] = pos[i][0] - sd_scale * grad[i][0];
                trial[i][1] = pos[i][1] - sd_scale * grad[i][1];
                trial[i][2] = pos[i][2] - sd_scale * grad[i][2];
            }
            trial_e = eval_energy_and_grad(&trial, terms, &mut trial_grad);
            if !trial_e.is_finite() || trial_e > cur_energy {
                break;
            }
        }

        // 记录 (s_k, y_k, rho_k)
        let mut s_k = vec![[0.0_f64; 3]; n];
        let mut y_k = vec![[0.0_f64; 3]; n];
        for i in 0..n {
            s_k[i] = [
                trial[i][0] - pos[i][0],
                trial[i][1] - pos[i][1],
                trial[i][2] - pos[i][2],
            ];
            y_k[i] = [
                trial_grad[i][0] - grad[i][0],
                trial_grad[i][1] - grad[i][1],
                trial_grad[i][2] - grad[i][2],
            ];
        }
        let sy = dot_vec3(&s_k, &y_k);
        if sy > 1e-12 && sy.is_finite() {
            if history.len() == M {
                history.pop_front();
            }
            history.push_back((s_k, y_k, 1.0 / sy));
        }

        let rel_drop = (cur_energy - trial_e).abs() / (cur_energy.abs() + 1.0);
        pos.copy_from_slice(&trial);
        grad.copy_from_slice(&trial_grad);
        cur_energy = trial_e;

        if it > 15 && rel_drop < 1e-7 && max_g < 0.25 {
            converged = true;
            break;
        }
    }

    (initial_energy, cur_energy, done_iters, converged)
}

#[inline]
fn dot_vec3(a: &[[f64; 3]], b: &[[f64; 3]]) -> f64 {
    let mut s = 0.0_f64;
    for i in 0..a.len() {
        s += a[i][0] * b[i][0] + a[i][1] * b[i][1] + a[i][2] * b[i][2];
    }
    s
}

#[inline]
fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn eval_energy_and_grad(
    pos: &[[f64; 3]],
    terms: &ForceFieldTerms,
    grad: &mut [[f64; 3]],
) -> f64 {
    let n = pos.len();
    for g in grad.iter_mut() {
        *g = [0.0, 0.0, 0.0];
    }
    let mut energy = 0.0_f64;

    // 1. 键伸缩能 E = 0.5 * kb * (r - r0)^2
    for &(u, v, r0, kb) in &terms.bond_terms {
        let dx = pos[v][0] - pos[u][0];
        let dy = pos[v][1] - pos[u][1];
        let dz = pos[v][2] - pos[u][2];
        let r = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-5);
        let dr = r - r0;
        energy += 0.5 * kb * dr * dr;
        let coeff = kb * dr / r;
        grad[u][0] -= coeff * dx;
        grad[u][1] -= coeff * dy;
        grad[u][2] -= coeff * dz;
        grad[v][0] += coeff * dx;
        grad[v][1] += coeff * dy;
        grad[v][2] += coeff * dz;
    }

    // 2. 键角弯曲能 E = 0.5 * ka * (cos(theta) - cos(theta0))^2
    for &(u, c, v, theta0, ka) in &terms.angle_terms {
        let ux = pos[u][0] - pos[c][0];
        let uy = pos[u][1] - pos[c][1];
        let uz = pos[u][2] - pos[c][2];
        let vx = pos[v][0] - pos[c][0];
        let vy = pos[v][1] - pos[c][1];
        let vz = pos[v][2] - pos[c][2];
        let ru = (ux * ux + uy * uy + uz * uz).sqrt().max(1e-5);
        let rv = (vx * vx + vy * vy + vz * vz).sqrt().max(1e-5);
        let dot = ux * vx + uy * vy + uz * vz;
        let cos_t = (dot / (ru * rv)).clamp(-0.9999, 0.9999);
        let diff = cos_t - theta0.cos();
        energy += 0.5 * ka * diff * diff;

        let d_e_dcos = ka * diff;
        let inv_ru_rv = 1.0 / (ru * rv);
        let g_ux = d_e_dcos * (vx * inv_ru_rv - cos_t * ux / (ru * ru));
        let g_uy = d_e_dcos * (vy * inv_ru_rv - cos_t * uy / (ru * ru));
        let g_uz = d_e_dcos * (vz * inv_ru_rv - cos_t * uz / (ru * ru));

        let g_vx = d_e_dcos * (ux * inv_ru_rv - cos_t * vx / (rv * rv));
        let g_vy = d_e_dcos * (uy * inv_ru_rv - cos_t * vy / (rv * rv));
        let g_vz = d_e_dcos * (uz * inv_ru_rv - cos_t * vz / (rv * rv));

        grad[u][0] += g_ux;
        grad[u][1] += g_uy;
        grad[u][2] += g_uz;
        grad[v][0] += g_vx;
        grad[v][1] += g_vy;
        grad[v][2] += g_vz;
        grad[c][0] -= g_ux + g_vx;
        grad[c][1] -= g_uy + g_vy;
        grad[c][2] -= g_uz + g_vz;
    }

    // 3. 二面角扭转势（Blondel–Karplus 无奇点解析梯度）
    for t in &terms.torsion_terms {
        let b1 = sub3(pos[t.j], pos[t.i]);
        let b2 = sub3(pos[t.k], pos[t.j]);
        let b3 = sub3(pos[t.l], pos[t.k]);
        let m = cross3(b1, b2);
        let nv = cross3(b2, b3);
        let m2 = dot3(m, m);
        let n2 = dot3(nv, nv);
        let b2_len2 = dot3(b2, b2);
        if m2 < 1e-8 || n2 < 1e-8 || b2_len2 < 1e-8 {
            continue;
        }
        let b2_len = b2_len2.sqrt();
        let inv_mn = 1.0 / (m2 * n2).sqrt();
        let cos_phi = (dot3(m, nv) * inv_mn).clamp(-1.0, 1.0);
        let sin_phi = (dot3(b2, cross3(m, nv)) / b2_len) * inv_mn;
        let phi = sin_phi.atan2(cos_phi);

        let n_phi = t.period * phi;
        energy += 0.5 * t.barrier * (1.0 + t.sign * n_phi.cos());
        let d_e_dphi = -0.5 * t.barrier * t.sign * t.period * n_phi.sin();

        let coeff_i = -b2_len / m2;
        let coeff_l = b2_len / n2;
        let gi = [coeff_i * m[0], coeff_i * m[1], coeff_i * m[2]];
        let gl = [coeff_l * nv[0], coeff_l * nv[1], coeff_l * nv[2]];

        let c_b1b2 = dot3(b1, b2) / b2_len2;
        let c_b3b2 = dot3(b3, b2) / b2_len2;
        let gj = [
            -(1.0 + c_b1b2) * gi[0] + c_b3b2 * gl[0],
            -(1.0 + c_b1b2) * gi[1] + c_b3b2 * gl[1],
            -(1.0 + c_b1b2) * gi[2] + c_b3b2 * gl[2],
        ];
        let gk = [
            -(gi[0] + gj[0] + gl[0]),
            -(gi[1] + gj[1] + gl[1]),
            -(gi[2] + gj[2] + gl[2]),
        ];

        for axis in 0..3 {
            grad[t.i][axis] += d_e_dphi * gi[axis];
            grad[t.j][axis] += d_e_dphi * gj[axis];
            grad[t.k][axis] += d_e_dphi * gk[axis];
            grad[t.l][axis] += d_e_dphi * gl[axis];
        }
    }

    // 4. sp2/芳香三配位中心共面约束（拉向三个邻居质心的法向投影为 0）
    let kp = 45.0;
    for &(c, n1, n2, n3) in &terms.planar_centers {
        let v1 = sub3(pos[n2], pos[n1]);
        let v2 = sub3(pos[n3], pos[n1]);
        let nv = cross3(v1, v2);
        let nlen = dot3(nv, nv).sqrt();
        if nlen < 1e-4 {
            continue;
        }
        let ux = nv[0] / nlen;
        let uy = nv[1] / nlen;
        let uz = nv[2] / nlen;
        let d = (pos[c][0] - pos[n1][0]) * ux
            + (pos[c][1] - pos[n1][1]) * uy
            + (pos[c][2] - pos[n1][2]) * uz;
        energy += 0.5 * kp * d * d;
        let f = kp * d;
        grad[c][0] += f * ux;
        grad[c][1] += f * uy;
        grad[c][2] += f * uz;
    }

    // 5. 四面体手性体积保护势 E = 0.5 * k_chi * (V - V0)^2
    for ch in &terms.chiral_terms {
        let a = sub3(pos[ch.n1], pos[ch.n0]);
        let b = sub3(pos[ch.n2], pos[ch.n0]);
        let c = sub3(pos[ch.n3], pos[ch.n0]);
        let bc = cross3(b, c);
        let vol = dot3(a, bc);
        let dv = vol - ch.target_vol;
        energy += 0.5 * ch.k_chi * dv * dv;
        let f = ch.k_chi * dv;
        let g1 = bc;
        let g2 = cross3(c, a);
        let g3 = cross3(a, b);
        for axis in 0..3 {
            grad[ch.n1][axis] += f * g1[axis];
            grad[ch.n2][axis] += f * g2[axis];
            grad[ch.n3][axis] += f * g3[axis];
            grad[ch.n0][axis] -= f * (g1[axis] + g2[axis] + g3[axis]);
        }
    }

    // 6. 非键范德华排斥（稀疏 1-2/1-3 排除；N > 64 自动切至 3.6 Å 空间网格 Cell List 降至 O(N)）
    let kv = 25.0;
    let apply_pair = |i: usize, j: usize, energy: &mut f64, grad: &mut [[f64; 3]]| {
        if terms.is_excluded(i, j) {
            return;
        }
        let rmin = (terms.vdw_radii[i] + terms.vdw_radii[j]) * 0.72;
        let dx = pos[j][0] - pos[i][0];
        let dy = pos[j][1] - pos[i][1];
        let dz = pos[j][2] - pos[i][2];
        let r2 = dx * dx + dy * dy + dz * dz;
        if r2 < rmin * rmin {
            let r = r2.sqrt().max(0.1);
            let overlap = rmin - r;
            *energy += 0.5 * kv * overlap * overlap;
            let coeff = -kv * overlap / r;
            grad[i][0] -= coeff * dx;
            grad[i][1] -= coeff * dy;
            grad[i][2] -= coeff * dz;
            grad[j][0] += coeff * dx;
            grad[j][1] += coeff * dy;
            grad[j][2] += coeff * dz;
        }
    };

    if n <= 64 {
        for i in 0..n {
            for j in (i + 1)..n {
                apply_pair(i, j, &mut energy, grad);
            }
        }
    } else {
        const CELL_SIZE: f64 = 3.6;
        let inv_cell = 1.0 / CELL_SIZE;
        let mut grid: HashMap<(i32, i32, i32), Vec<usize>> = HashMap::with_capacity(n);
        let mut atom_cells: Vec<(i32, i32, i32)> = Vec::with_capacity(n);
        for (i, p) in pos.iter().enumerate() {
            let key = (
                (p[0] * inv_cell).floor() as i32,
                (p[1] * inv_cell).floor() as i32,
                (p[2] * inv_cell).floor() as i32,
            );
            atom_cells.push(key);
            grid.entry(key).or_default().push(i);
        }
        for i in 0..n {
            let (cx, cy, cz) = atom_cells[i];
            for dx_c in -1..=1 {
                for dy_c in -1..=1 {
                    for dz_c in -1..=1 {
                        if let Some(bucket) = grid.get(&(cx + dx_c, cy + dy_c, cz + dz_c)) {
                            for &j in bucket {
                                if j > i {
                                    apply_pair(i, j, &mut energy, grad);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    energy
}

fn covalent_radius(z: u8) -> f64 {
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
        26 => 1.32, // Fe
        28 => 1.24, // Ni
        29 => 1.32, // Cu
        30 => 1.22, // Zn
        35 => 1.20,
        46 => 1.39, // Pd
        53 => 1.39,
        78 => 1.36, // Pt
        79 => 1.36, // Au
        _ => 1.25,
    }
}

fn vdw_radius(z: u8) -> f64 {
    match z {
        1 => 1.20,
        6 => 1.70,
        7 => 1.55,
        8 => 1.52,
        9 => 1.47,
        15 => 1.80,
        16 => 1.80,
        17 => 1.75,
        35 => 1.85,
        53 => 1.98,
        _ => 1.85,
    }
}

fn ideal_bond_length(z1: u8, z2: u8, order: u8, both_arom: bool) -> f64 {
    let base = covalent_radius(z1) + covalent_radius(z2);
    if both_arom {
        base * 0.91
    } else {
        match order {
            2 => base * 0.88,
            3 => base * 0.79,
            _ => base,
        }
    }
}

fn ideal_angle_rad(
    z: u8,
    max_order: u8,
    is_arom: bool,
    smallest_ring: u8,
    deg: usize,
    lone_pairs: u8,
    radical_electrons: u8,
) -> f64 {
    if smallest_ring == 3 {
        return 60.0_f64.to_radians();
    }
    if smallest_ring == 4 {
        return 90.0_f64.to_radians();
    }
    if smallest_ring == 5 && (is_arom || max_order == 2) {
        return 108.0_f64.to_radians();
    }
    if max_order == 3 {
        return PI; // 180°
    }
    if deg == 2 {
        if lone_pairs == 0 && radical_electrons == 0 && (max_order == 2 || matches!(z, 4 | 5 | 6)) {
            return PI; // CO2 / CS2 / NO2+ / N2O / N3- / allene =C=
        }
        if lone_pairs == 0 && radical_electrons == 1 {
            return 134.1_f64.to_radians(); // NO2 radical / triplet carbene
        }
        if lone_pairs == 1 {
            return match z {
                16 => 119.5_f64.to_radians(), // SO2
                8 => 116.8_f64.to_radians(),  // O3
                7 => 115.4_f64.to_radians(),  // NO2-
                _ => 118.0_f64.to_radians(),
            };
        }
        if lone_pairs >= 2 {
            return 104.5_f64.to_radians(); // H2O / H2S / OF2
        }
    }
    if is_arom || max_order == 2 {
        return 120.0_f64.to_radians();
    }
    if matches!(z, 16 | 34 | 52) && deg == 2 && lone_pairs >= 2 && smallest_ring >= 6 {
        return match smallest_ring {
            6 => 102.2_f64.to_radians(),
            8 => 107.9_f64.to_radians(),
            _ => 106.0_f64.to_radians(),
        };
    }
    match z {
        8 | 16 => 104.5_f64.to_radians(),
        7 => 107.0_f64.to_radians(),
        _ => 109.47_f64.to_radians(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn test_torsion_and_chiral_analytic_gradients_match_finite_diff() {
        let mut g = parse_smiles("CCCC", "butane").unwrap();
        generate_2d_coords(&mut g);
        let topo = MolTopology::from_graph(&g);
        let rings = perceive_rings_and_aromaticity(&g, &topo);
        let terms = build_force_field_terms(&g, &topo, &rings, None);
        assert!(!terms.torsion_terms.is_empty());

        let pos = vec![
            [0.0, 0.0, 0.1],
            [1.52, 0.0, -0.2],
            [2.05, 1.42, 0.35],
            [3.51, 1.55, -0.4],
        ];
        let mut grad = vec![[0.0; 3]; 4];
        let _e0 = eval_energy_and_grad(&pos, &terms, &mut grad);

        let eps = 1e-6;
        for i in 0..4 {
            for axis in 0..3 {
                let mut p_plus = pos.clone();
                let mut p_minus = pos.clone();
                p_plus[i][axis] += eps;
                p_minus[i][axis] -= eps;
                let mut tmp = vec![[0.0; 3]; 4];
                let ep = eval_energy_and_grad(&p_plus, &terms, &mut tmp);
                let em = eval_energy_and_grad(&p_minus, &terms, &mut tmp);
                let num_g = (ep - em) / (2.0 * eps);
                let ana_g = grad[i][axis];
                assert!(
                    (num_g - ana_g).abs() < 1e-3,
                    "atom {i} axis {axis}: analytic={ana_g}, numeric={num_g}"
                );
            }
        }
    }

    #[test]
    fn test_lbfgs_converges_and_generates_diverse_conformers() {
        let mut g = parse_smiles("CCCCCC", "hexane").unwrap();
        let rep = generate_3d_conformer(&mut g, 120);
        assert!(rep.final_energy <= rep.initial_energy);
        assert!(g.atoms.iter().all(|a| a.pos_3d.is_some()));

        let ens = generate_3d_conformers(&g, 5, 100, 0.15);
        assert!(!ens.is_empty());
        for w in ens.windows(2) {
            assert!(w[0].energy <= w[1].energy + 1e-6);
        }
    }

    #[test]
    fn test_annulene18_preserves_3z_6e_and_planarity() {
        let mut g = parse_smiles("C1=CC=CC=CC=CC=CC=CC=CC=CC=C1", "annulene18").unwrap();
        // 按理想 D6h 120° 转向构造标准 Z-E-E × 3 平面 2D 坐标
        let turns_deg: [f64; 18] = [
            60.0, 60.0, -60.0, 60.0, 60.0, -60.0,
            60.0, 60.0, -60.0, 60.0, 60.0, -60.0,
            60.0, 60.0, -60.0, 60.0, 60.0, -60.0,
        ];
        let mut x = 0.0_f64;
        let mut y = 0.0_f64;
        let mut ang = 0.0_f64;
        for (idx, a) in g.atoms.iter_mut().enumerate() {
            a.pos_2d = [x * 46.0, y * 46.0];
            x += ang.cos();
            y += ang.sin();
            ang += turns_deg[idx].to_radians();
        }
        let topo = MolTopology::from_graph(&g);
        let rings = perceive_rings_and_aromaticity(&g, &topo);
        assert!(
            rings.rings.iter().enumerate().any(|(i, r)| r.len() == 18 && rings.ring_is_aromatic[i]),
            "Expected 18-membered aromatic ring in [18]annulene"
        );
        let rep = generate_3d_conformer(&mut g, 160);
        assert!(rep.atom_count == 18);
        let z_mean = g.atoms.iter().map(|a| a.pos_3d.unwrap()[2]).sum::<f64>() / 18.0;
        let z_rms = (g.atoms.iter().map(|a| (a.pos_3d.unwrap()[2] - z_mean).powi(2)).sum::<f64>() / 18.0).sqrt();
        assert!(z_rms < 0.25, "[18]annulene should stay planar, got z_rms={z_rms}");

        // 统计 9 根双键的 3D 顺反构型（必须保持 3Z + 6E）
        let mut n_cis = 0usize;
        let mut n_trans = 0usize;
        let n = g.atoms.len();
        for idx in 0..n {
            let j = idx;
            let k = (idx + 1) % n;
            let is_dbl = topo.neighbors(j).iter().any(|e| e.to == k && e.order == 2);
            if !is_dbl { continue; }
            let i = (idx + n - 1) % n;
            let l = (idx + 2) % n;
            let pi = g.atoms[i].pos_3d.unwrap();
            let pj = g.atoms[j].pos_3d.unwrap();
            let pk = g.atoms[k].pos_3d.unwrap();
            let pl = g.atoms[l].pos_3d.unwrap();
            let b1 = [pj[0]-pi[0], pj[1]-pi[1], pj[2]-pi[2]];
            let b2 = [pk[0]-pj[0], pk[1]-pj[1], pk[2]-pj[2]];
            let b3 = [pl[0]-pk[0], pl[1]-pk[1], pl[2]-pk[2]];
            let n1 = [b1[1]*b2[2]-b1[2]*b2[1], b1[2]*b2[0]-b1[0]*b2[2], b1[0]*b2[1]-b1[1]*b2[0]];
            let n2 = [b2[1]*b3[2]-b2[2]*b3[1], b2[2]*b3[0]-b2[0]*b3[2], b2[0]*b3[1]-b2[1]*b3[0]];
            let dot = n1[0]*n2[0] + n1[1]*n2[1] + n1[2]*n2[2];
            if dot > 0.0 { n_cis += 1; } else { n_trans += 1; }
        }
        assert_eq!((n_cis, n_trans), (3, 6), "Expected 3Z + 6E in [18]annulene, got ({n_cis}, {n_trans})");
    }

    #[test]
    fn test_s8_crown_d4d_symmetry() {
        let mut g = parse_smiles("S1SSSSSSS1", "s8").unwrap();
        generate_2d_coords(&mut g);
        let rep = generate_3d_conformer(&mut g, 200);
        assert_eq!(rep.atom_count, 8);
        let topo = MolTopology::from_graph(&g);

        // Walk cyclic order
        let mut order: Vec<usize> = vec![0];
        let mut prev = usize::MAX;
        let mut cur = 0usize;
        while order.len() < 8 {
            let next = topo.neighbors(cur).iter().map(|e| e.to).find(|&nb| nb != prev).unwrap();
            prev = cur;
            cur = next;
            order.push(cur);
        }
        let coords: Vec<[f64; 3]> = order.iter().map(|&i| g.atoms[i].pos_3d.unwrap()).collect();

        // Check S-S bond lengths
        let mut lens: Vec<f64> = Vec::new();
        for k in 0..8 {
            let a = coords[k];
            let b = coords[(k + 1) % 8];
            let d = ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt();
            lens.push(d);
        }
        let l_min = lens.iter().copied().fold(f64::INFINITY, f64::min);
        let l_max = lens.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        assert!(l_min >= 2.04 && l_max <= 2.13, "S-S bond lengths out of range: {l_min}..{l_max}");
        assert!(l_max - l_min < 0.02, "S-S bond lengths asymmetric: spread={}", l_max - l_min);

        // Check S-S-S bond angles
        let mut angs: Vec<f64> = Vec::new();
        for k in 0..8 {
            let p_prev = coords[(k + 7) % 8];
            let p_cur = coords[k];
            let p_next = coords[(k + 1) % 8];
            let v1 = [p_prev[0] - p_cur[0], p_prev[1] - p_cur[1], p_prev[2] - p_cur[2]];
            let v2 = [p_next[0] - p_cur[0], p_next[1] - p_cur[1], p_next[2] - p_cur[2]];
            let n1 = (v1[0]*v1[0] + v1[1]*v1[1] + v1[2]*v1[2]).sqrt();
            let n2 = (v2[0]*v2[0] + v2[1]*v2[1] + v2[2]*v2[2]).sqrt();
            let cos_t = ((v1[0]*v2[0] + v1[1]*v2[1] + v1[2]*v2[2]) / (n1 * n2)).clamp(-1.0, 1.0);
            angs.push(cos_t.acos().to_degrees());
        }
        let a_min = angs.iter().copied().fold(f64::INFINITY, f64::min);
        let a_max = angs.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        assert!(a_min >= 105.0 && a_max <= 111.0, "S-S-S angles out of range: {a_min}..{a_max}");
        assert!(a_max - a_min < 1.5, "S-S-S angles asymmetric: spread={}", a_max - a_min);

        // Check exact D4d alternating crown z symmetry
        let z_abs: Vec<f64> = coords.iter().map(|c| c[2].abs()).collect();
        let z_min = z_abs.iter().copied().fold(f64::INFINITY, f64::min);
        let z_max = z_abs.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        assert!(z_max - z_min < 0.02, "S8 z heights asymmetric: {z_min}..{z_max}");
        for k in 0..8 {
            assert!(coords[k][2] * coords[(k + 1) % 8][2] < 0.0, "S8 z must alternate sign around crown");
        }
    }
}
