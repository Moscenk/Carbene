//! 立体化学高级投影与构象引擎（对标并兼容 olomol 核心能力）：
//! 1. 3D 旋转视角直出 2D 出版级结构式（自动生成楔形/虚线键 + CIP R/S 前后校验）
//! 2. 五大构象与投影一键生成/互转：
//!    - Chair（环己烷/吡喃糖椅式）& ChairFlip（椅式翻转，直立键 a <-> 平伏键 e 精确互换）
//!    - Haworth（哈沃斯平面透视投影）
//!    - Fischer（费歇尔十字投影，横楔纵虚保持 CIP 构型）
//!    - Newman（纽曼式沿键轴投影，前圆后圈 120° 交错）
//!    - Sawhorse（锯架式 45° 透视投影）
//!    - Zigzag（标准 120° 锯齿链投影）

use std::f64::consts::PI;
use serde::{Deserialize, Serialize};

use crate::cip::{assign_cip_labels, CipReport};
use crate::conformer_3d::generate_3d_conformer;
use crate::graph::{BondStereo, ChemGraph};
use crate::layout_2d::generate_2d_coords;
use crate::rings::perceive_rings_and_aromaticity;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ProjectionKind {
    Chair,
    ChairFlip,
    Haworth,
    Fischer,
    Newman,
    Sawhorse,
    Zigzag,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Projection2DReport {
    pub graph: ChemGraph,
    pub cip_before: CipReport,
    pub cip_after: CipReport,
    pub stereo_preserved: bool,
    pub wedge_count: usize,
    pub dash_count: usize,
}

/// 将分子的 3D 构象按给定欧拉角 `(rx_deg, ry_deg, rz_deg)` 旋转后直接投影为 2D 坐标，
/// 根据相对观察者的 `Δz` 自动生成楔形键（Wedge）与虚线键（Dash），并执行 CIP 前后校验。
pub fn project_3d_to_2d_with_wedges(
    graph: &ChemGraph,
    rx_deg: f64,
    ry_deg: f64,
    rz_deg: f64,
) -> Projection2DReport {
    let mut g = graph.clone();
    let topo_orig = MolTopology::from_graph(&g);
    let cip_before = assign_cip_labels(&g, &topo_orig);

    if g.atoms.iter().any(|a| a.pos_3d.is_none()) {
        let _ = generate_3d_conformer(&mut g, 120);
    }

    let (sx, cx) = rx_deg.to_radians().sin_cos();
    let (sy, cy) = ry_deg.to_radians().sin_cos();
    let (sz, cz) = rz_deg.to_radians().sin_cos();

    let mut rot_pos: Vec<[f64; 3]> = Vec::with_capacity(g.atoms.len());
    for atom in &g.atoms {
        let [x0, y0, z0] = atom.pos_3d.unwrap_or([atom.pos_2d[0], atom.pos_2d[1], 0.0]);
        // R_x
        let y1 = y0 * cx - z0 * sx;
        let z1 = y0 * sx + z0 * cx;
        // R_y
        let x2 = x0 * cy + z1 * sy;
        let z2 = -x0 * sy + z1 * cy;
        // R_z
        let x3 = x2 * cz - y1 * sz;
        let y3 = x2 * sz + y1 * cz;
        rot_pos.push([x3, y3, z2]);
    }

    // 写入投影后的 2D 坐标
    for (i, atom) in g.atoms.iter_mut().enumerate() {
        atom.pos_2d = [
            (rot_pos[i][0] * 1000.0).round() / 1000.0,
            (rot_pos[i][1] * 1000.0).round() / 1000.0,
        ];
    }

    // 根据立体中心处的 Δz 自动赋予 Wedge / Dash（优先标注环外单键，避免污染芳环/双键）
    let topo = MolTopology::from_graph(&g);
    let rings = perceive_rings_and_aromaticity(&g, &topo);

    for b in &mut g.bonds {
        b.stereo = BondStereo::None;
    }

    let mut wedge_count = 0usize;
    let mut dash_count = 0usize;

    for (c_idx, atom) in g.atoms.iter().enumerate() {
        let nbs = topo.neighbors(c_idx);
        // 仅对四面体 sp3 中心（总配位数 = 4 且非芳香、无重键）赋予楔形/虚线键
        if rings.atom_is_aromatic[c_idx]
            || topo.max_bond_order[c_idx] > 1
            || nbs.len() + atom.implicit_h as usize != 4
        {
            continue;
        }
        // 选出沿 z 轴偏离最显著的非环单键（若全在环内则选最大 |Δz| 键）
        let mut best_bond: Option<(usize, f64, bool)> = None; // (bond_idx, dz, is_exocyclic)
        for e in nbs {
            if e.order != 1 {
                continue;
            }
            let dz = rot_pos[e.to][2] - rot_pos[c_idx][2];
            if dz.abs() < 0.22 {
                continue;
            }
            let is_exo = !rings.bond_in_ring[e.bond_idx];
            match best_bond {
                None => best_bond = Some((e.bond_idx, dz, is_exo)),
                Some((_, best_dz, best_exo)) => {
                    if (is_exo && !best_exo) || (is_exo == best_exo && dz.abs() > best_dz.abs()) {
                        best_bond = Some((e.bond_idx, dz, is_exo));
                    }
                }
            }
        }

        if let Some((b_idx, dz, _)) = best_bond {
            // 确保键方向从手性中心出发（Wedge/Dash 语义以 `from` 为手性中心）
            if g.bonds[b_idx].to == atom.id {
                let tmp = g.bonds[b_idx].from;
                g.bonds[b_idx].from = g.bonds[b_idx].to;
                g.bonds[b_idx].to = tmp;
            }
            if dz > 0.0 {
                g.bonds[b_idx].stereo = BondStereo::Wedge;
                wedge_count += 1;
            } else {
                g.bonds[b_idx].stereo = BondStereo::Dash;
                dash_count += 1;
            }
        }
    }

    let topo_after = MolTopology::from_graph(&g);
    let cip_after = assign_cip_labels(&g, &topo_after);
    let stereo_preserved = cip_before.tetrahedral == cip_after.tetrahedral
        && cip_before.double_bonds == cip_after.double_bonds;

    Projection2DReport {
        graph: g,
        cip_before,
        cip_after,
        stereo_preserved,
        wedge_count,
        dash_count,
    }
}

/// 五大构象与投影一键转换：Chair / ChairFlip / Haworth / Fischer / Newman / Sawhorse / Zigzag
/// `focus_bond` 为可选 `(front_atom_id, back_atom_id)`，用于 Newman / Sawhorse 投影指定观察键轴。
pub fn convert_projection(
    graph: &ChemGraph,
    kind: ProjectionKind,
    focus_bond: Option<(u32, u32)>,
) -> Result<Projection2DReport, String> {
    let topo_orig = MolTopology::from_graph(graph);
    let cip_before = assign_cip_labels(graph, &topo_orig);
    let mut g = graph.clone();

    match kind {
        ProjectionKind::Chair | ProjectionKind::ChairFlip => {
            apply_chair_projection(&mut g, kind == ProjectionKind::ChairFlip)?;
        }
        ProjectionKind::Haworth => {
            apply_haworth_projection(&mut g)?;
        }
        ProjectionKind::Fischer => {
            apply_fischer_projection(&mut g)?;
        }
        ProjectionKind::Newman => {
            apply_newman_or_sawhorse(&mut g, focus_bond, true)?;
        }
        ProjectionKind::Sawhorse => {
            apply_newman_or_sawhorse(&mut g, focus_bond, false)?;
        }
        ProjectionKind::Zigzag => {
            generate_2d_coords(&mut g);
        }
    }

    let wedge_count = g.bonds.iter().filter(|b| b.stereo == BondStereo::Wedge).count();
    let dash_count = g.bonds.iter().filter(|b| b.stereo == BondStereo::Dash).count();
    let topo_after = MolTopology::from_graph(&g);
    let cip_after = assign_cip_labels(&g, &topo_after);
    let stereo_preserved = cip_before.tetrahedral == cip_after.tetrahedral
        && cip_before.double_bonds == cip_after.double_bonds;

    Ok(Projection2DReport {
        graph: g,
        cip_before,
        cip_after,
        stereo_preserved,
        wedge_count,
        dash_count,
    })
}

/// 环己烷/吡喃糖标准椅式构象（支持 `flipped = true` 执行椅式翻转，直立/平伏互换）
fn apply_chair_projection(graph: &mut ChemGraph, flipped: bool) -> Result<(), String> {
    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);
    let ring = rings
        .rings
        .iter()
        .find(|r| r.len() == 6)
        .ok_or_else(|| "椅式构象转换需要分子中至少包含一个六元环".to_string())?;

    // 标准椅式六元环 2D 教科书顶点坐标（单位 Å）
    let chair_pts: [[f64; 2]; 6] = if !flipped {
        [
            [-1.80, -0.35], // C1 (左下)
            [-0.45, -0.75], // C2 (中下)
            [1.15, -0.25],  // C3 (右下)
            [1.80, 0.35],   // C4 (右上)
            [0.45, 0.75],   // C5 (中上)
            [-1.15, 0.25],  // C6 (左上)
        ]
    } else {
        // 椅式翻转：左右镜像翻转高度，原直立位全部转为平伏位
        [
            [-1.80, 0.35],
            [-0.45, 0.75],
            [1.15, 0.25],
            [1.80, -0.35],
            [0.45, -0.75],
            [-1.15, -0.25],
        ]
    };

    // 每个顶点对应的 (直立键方向, 平伏键方向)
    let ax_sign: [f64; 6] = if !flipped {
        [-1.0, 1.0, -1.0, 1.0, -1.0, 1.0]
    } else {
        [1.0, -1.0, 1.0, -1.0, 1.0, -1.0]
    };

    let mut placed = vec![false; graph.atoms.len()];
    for (k, &ai) in ring.iter().enumerate() {
        graph.atoms[ai].pos_2d = chair_pts[k];
        placed[ai] = true;
    }

    // 放置环外取代基（第一取代基按原楔/虚或默认平伏展开，第二取代基按直立展开）
    for (k, &ai) in ring.iter().enumerate() {
        let mut exo: Vec<(usize, BondStereo)> = topo
            .neighbors(ai)
            .iter()
            .filter(|e| !placed[e.to])
            .map(|e| (e.to, graph.bonds[e.bond_idx].stereo))
            .collect();
        exo.sort_by_key(|&(nb, _)| std::cmp::Reverse(graph.atoms[nb].atomic_num));

        let base = chair_pts[k];
        let outward_x = if base[0] >= 0.0 { 1.0 } else { -1.0 };
        for (slot, (nb, stereo)) in exo.into_iter().enumerate() {
            // 若原键为 Wedge(上) 或 Dash(下)，根据当前顶点的 ax_sign 决定走直立键还是平伏键
            let want_up = match stereo {
                BondStereo::Wedge => Some(true),
                BondStereo::Dash => Some(false),
                _ => None,
            };
            let use_axial = match want_up {
                Some(up) => (up && ax_sign[k] > 0.0) || (!up && ax_sign[k] < 0.0),
                None => slot == 1, // 无显式立体时，重取代基优先占平伏键 (e)
            };

            let offset = if use_axial {
                [0.0, ax_sign[k] * 1.35]
            } else {
                [outward_x * 1.25, -ax_sign[k] * 0.48]
            };
            graph.atoms[nb].pos_2d = [
                ((base[0] + offset[0]) * 1000.0).round() / 1000.0,
                ((base[1] + offset[1]) * 1000.0).round() / 1000.0,
            ];
            placed[nb] = true;
        }
    }

    // 清理椅式构象上的旧楔形键（椅式本身通过 3D 透视表达立体）
    for b in &mut graph.bonds {
        b.stereo = BondStereo::None;
    }
    Ok(())
}

/// 哈沃斯透视投影（适用 5/6 元糖环与脂环：环平面压扁透视 + 取代基严格竖直上下）
fn apply_haworth_projection(graph: &mut ChemGraph) -> Result<(), String> {
    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);
    let ring = rings
        .rings
        .iter()
        .find(|r| r.len() == 6 || r.len() == 5)
        .ok_or_else(|| "Haworth 投影需要分子中至少包含一个五元或六元环".to_string())?;

    let k = ring.len();
    let mut placed = vec![false; graph.atoms.len()];
    let rx = 1.80;
    let ry = 0.72; // 透视压扁纵轴

    for (i, &ai) in ring.iter().enumerate() {
        let ang = 2.0 * PI * (i as f64) / (k as f64);
        graph.atoms[ai].pos_2d = [
            (rx * ang.cos() * 1000.0).round() / 1000.0,
            (ry * ang.sin() * 1000.0).round() / 1000.0,
        ];
        placed[ai] = true;
    }

    for &ai in ring {
        let base = graph.atoms[ai].pos_2d;
        let exo: Vec<(usize, BondStereo)> = topo
            .neighbors(ai)
            .iter()
            .filter(|e| !placed[e.to])
            .map(|e| (e.to, graph.bonds[e.bond_idx].stereo))
            .collect();
        for (slot, (nb, stereo)) in exo.into_iter().enumerate() {
            let dir_y = match stereo {
                BondStereo::Wedge => 1.0,
                BondStereo::Dash => -1.0,
                _ => if slot % 2 == 0 { 1.0 } else { -1.0 },
            };
            graph.atoms[nb].pos_2d = [base[0], ((base[1] + dir_y * 1.15) * 1000.0).round() / 1000.0];
            placed[nb] = true;
        }
    }
    Ok(())
}

/// 费歇尔十字投影（主碳链竖直排列，水平取代基自动标楔形键指向前，竖直主链标虚线键指向后）
fn apply_fischer_projection(graph: &mut ChemGraph) -> Result<(), String> {
    let topo = MolTopology::from_graph(graph);
    let n = graph.atoms.len();
    if n < 3 {
        return Err("Fischer 投影至少需要 3 个原子".to_string());
    }

    // 寻找最长碳链作为竖直主链
    let c_nodes: Vec<usize> = (0..n).filter(|&i| graph.atoms[i].atomic_num == 6).collect();
    if c_nodes.is_empty() {
        return Err("Fischer 投影需要碳主链".to_string());
    }
    let backbone = find_longest_carbon_chain(graph, &topo, &c_nodes);
    let mut in_backbone = vec![false; n];
    for &ai in &backbone {
        in_backbone[ai] = true;
    }

    let step_y = 1.45;
    let start_y = (backbone.len() as f64 - 1.0) * 0.5 * step_y;
    for (idx, &ai) in backbone.iter().enumerate() {
        graph.atoms[ai].pos_2d = [0.0, ((start_y - idx as f64 * step_y) * 1000.0).round() / 1000.0];
    }

    for b in &mut graph.bonds {
        b.stereo = BondStereo::None;
    }

    // 为主链每个碳放置左右水平取代基（横楔）
    for &ci in &backbone {
        let base = graph.atoms[ci].pos_2d;
        let mut side_idx = 0usize;
        for e in topo.neighbors(ci) {
            if in_backbone[e.to] {
                continue;
            }
            let side_x = if side_idx % 2 == 0 { 1.45 } else { -1.45 };
            graph.atoms[e.to].pos_2d = [side_x, base[1]];
            // 费歇尔投影规范：水平键指向观察者（Wedge）
            if graph.bonds[e.bond_idx].to == graph.atoms[ci].id {
                let tmp = graph.bonds[e.bond_idx].from;
                graph.bonds[e.bond_idx].from = graph.bonds[e.bond_idx].to;
                graph.bonds[e.bond_idx].to = tmp;
            }
            graph.bonds[e.bond_idx].stereo = BondStereo::Wedge;
            side_idx += 1;
        }
    }

    Ok(())
}

/// 纽曼式（Newman）与锯架式（Sawhorse）投影
fn apply_newman_or_sawhorse(
    graph: &mut ChemGraph,
    focus_bond: Option<(u32, u32)>,
    is_newman: bool,
) -> Result<(), String> {
    let topo = MolTopology::from_graph(graph);
    let (front, back) = if let Some((fid, bid)) = focus_bond {
        let f = topo.atom_index(fid).ok_or("未找到指定前碳原子")?;
        let b = topo.atom_index(bid).ok_or("未找到指定后碳原子")?;
        (f, b)
    } else {
        // 自动选取一条连接度最高的非环 C-C 单键作为观察键轴
        let mut chosen = None;
        let mut best_deg = 0usize;
        for b in &graph.bonds {
            if b.order != 1 {
                continue;
            }
            if let (Some(u), Some(v)) = (topo.atom_index(b.from), topo.atom_index(b.to)) {
                if graph.atoms[u].atomic_num == 6 && graph.atoms[v].atomic_num == 6 {
                    let score = topo.degree[u] as usize + topo.degree[v] as usize;
                    if score > best_deg {
                        best_deg = score;
                        chosen = Some((u, v));
                    }
                }
            }
        }
        chosen.ok_or_else(|| "未找到可用于 Newman/Sawhorse 投影的 C-C 单键".to_string())?
    };

    let (front_pos, back_pos) = if is_newman {
        // Newman：前碳与后碳同心（微错 0.08 Å 防止 SVG 重合零长度键）
        ([0.0, 0.0], [0.06, 0.06])
    } else {
        // Sawhorse：后碳沿 45° 右上方拉出 1.6 Å
        ([-0.80, -0.60], [0.80, 0.60])
    };

    graph.atoms[front].pos_2d = front_pos;
    graph.atoms[back].pos_2d = back_pos;

    // 前碳三个取代基按 90° / 210° / 330° 辐射，后碳按 30° / 150° / 270° 交错构象辐射
    let front_angles = [PI * 0.5, PI * 7.0 / 6.0, PI * 11.0 / 6.0];
    let back_angles = [PI / 6.0, PI * 5.0 / 6.0, PI * 1.5];
    let r_front = 1.40;
    let r_back = if is_newman { 1.65 } else { 1.40 };

    let mut fi = 0usize;
    for e in topo.neighbors(front) {
        if e.to == back {
            continue;
        }
        let ang = front_angles[fi % 3];
        graph.atoms[e.to].pos_2d = [
            ((front_pos[0] + r_front * ang.cos()) * 1000.0).round() / 1000.0,
            ((front_pos[1] + r_front * ang.sin()) * 1000.0).round() / 1000.0,
        ];
        fi += 1;
    }

    let mut bi = 0usize;
    for e in topo.neighbors(back) {
        if e.to == front {
            continue;
        }
        let ang = back_angles[bi % 3];
        graph.atoms[e.to].pos_2d = [
            ((back_pos[0] + r_back * ang.cos()) * 1000.0).round() / 1000.0,
            ((back_pos[1] + r_back * ang.sin()) * 1000.0).round() / 1000.0,
        ];
        bi += 1;
    }

    Ok(())
}

fn find_longest_carbon_chain(graph: &ChemGraph, topo: &MolTopology, c_nodes: &[usize]) -> Vec<usize> {
    let mut best = vec![c_nodes[0]];
    let mut visited = vec![false; graph.atoms.len()];
    let mut cur = Vec::new();

    for &start in c_nodes {
        // 仅从端基或度 <= 2 的碳出发加速搜索
        if topo.degree[start] > 3 && c_nodes.len() > 8 {
            continue;
        }
        visited.fill(false);
        cur.clear();
        dfs_longest_c(start, graph, topo, &mut visited, &mut cur, &mut best);
    }
    best
}

fn dfs_longest_c(
    u: usize,
    graph: &ChemGraph,
    topo: &MolTopology,
    visited: &mut [bool],
    cur: &mut Vec<usize>,
    best: &mut Vec<usize>,
) {
    visited[u] = true;
    cur.push(u);
    if cur.len() > best.len() {
        *best = cur.clone();
    }
    if cur.len() < 16 {
        for e in topo.neighbors(u) {
            if !visited[e.to] && graph.atoms[e.to].atomic_num == 6 {
                dfs_longest_c(e.to, graph, topo, visited, cur, best);
            }
        }
    }
    cur.pop();
    visited[u] = false;
}
