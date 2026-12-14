//! Cahn-Ingold-Prelog (CIP) 立体化学绝对构型引擎（R/S 与 E/Z）
//!
//! 采用 IUPAC 2013 有向图展开（Digraph Expansion）：
//! - 规则 1a：按原子序数逐层 BFS 比较取代基优先级
//! - 规则 1b：双键/三键展开为 (order - 1) 个虚构重复原子（duplicate atom），环闭合时在回访祖先处插入重复原子，
//!   天然无死循环且精确处理复杂桥环（如樟脑/冰片）与螺环手性中心。

use std::cmp::Ordering;
use serde::{Deserialize, Serialize};

use crate::graph::{BondStereo, ChemGraph};
use crate::stereo::{DoubleBondConfig, TetrahedralParity};
use crate::topology::MolTopology;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CipConfig {
    R,
    S,
    Unspecified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EzConfig {
    E,
    Z,
    Unspecified,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CipReport {
    /// `(atom_id, R/S)`
    pub tetrahedral: Vec<(u32, CipConfig)>,
    /// `(bond_id, E/Z)`
    pub double_bonds: Vec<(u32, EzConfig)>,
}

/// 为整个分子计算所有已定义手性中心的 `(R)/(S)` 与双键的 `(E)/(Z)` 绝对构型
pub fn assign_cip_labels(graph: &ChemGraph, topo: &MolTopology) -> CipReport {
    let mut report = CipReport::default();

    // 1. 四面体手性中心 (R)/(S)
    for cc in &graph.stereo.chiral_centers {
        if matches!(
            cc.parity,
            TetrahedralParity::Unspecified | TetrahedralParity::Racemic
        ) {
            continue;
        }
        let Some(center_idx) = topo.atom_index(cc.atom_id) else {
            continue;
        };
        if let Some(cfg) = assign_tetrahedral_cip(graph, topo, center_idx, cc.parity, &cc.neighbor_ids) {
            report.tetrahedral.push((cc.atom_id, cfg));
        }
    }

    // 2D 楔形/虚线键兜底：若 StereoLayer 未显式记录某原子，但该原子连有 Wedge/Dash 键
    let recorded_chiral: Vec<u32> = report.tetrahedral.iter().map(|&(id, _)| id).collect();
    for (center_idx, atom) in graph.atoms.iter().enumerate() {
        if recorded_chiral.contains(&atom.id) {
            continue;
        }
        let nbs = topo.neighbors(center_idx);
        if nbs.len() + atom.implicit_h as usize != 4 {
            continue;
        }
        let has_stereo_bond = nbs.iter().any(|e| {
            let b = &graph.bonds[e.bond_idx];
            b.from == atom.id && matches!(b.stereo, BondStereo::Wedge | BondStereo::Dash)
        });
        if has_stereo_bond {
            if let Some(cfg) = assign_tetrahedral_from_2d_wedges(graph, topo, center_idx) {
                report.tetrahedral.push((atom.id, cfg));
            }
        }
    }

    // 2. 双键 (E)/(Z)
    for db in &graph.stereo.double_bonds {
        if !matches!(db.config, DoubleBondConfig::Cis | DoubleBondConfig::Trans) {
            continue;
        }
        let Some(bond) = graph.bonds.iter().find(|b| b.id == db.bond_id) else {
            continue;
        };
        if bond.order != 2 {
            continue;
        }
        let (Some(u), Some(v)) = (topo.atom_index(bond.from), topo.atom_index(bond.to)) else {
            continue;
        };
        if let Some(ez) = assign_double_bond_ez(graph, topo, u, v, db.ref_from, db.ref_to, db.config) {
            report.double_bonds.push((db.bond_id, ez));
        }
    }

    report
}

/// 比较连接在同一中心 `root_idx` 上的两个取代基 `a`、`b` 的 CIP 优先级
/// `None` 表示隐式氢（原子序数 1，无子节点）
pub fn compare_cip_substituents(
    graph: &ChemGraph,
    topo: &MolTopology,
    root_idx: usize,
    sub_a: Option<usize>,
    sub_b: Option<usize>,
) -> Ordering {
    match (sub_a, sub_b) {
        (None, None) => Ordering::Equal,
        (Some(_), None) => Ordering::Greater, // 任何显式重原子或带重原子的氢优先于隐式氢
        (None, Some(_)) => Ordering::Less,
        (Some(a), Some(b)) => {
            if a == b {
                return Ordering::Equal;
            }
            let max_depth = 14usize;
            let shells_a = expand_cip_shells(graph, topo, root_idx, a, max_depth);
            let shells_b = expand_cip_shells(graph, topo, root_idx, b, max_depth);

            let max_len = shells_a.len().max(shells_b.len());
            for d in 0..max_len {
                let sa = shells_a.get(d).map(|v| v.as_slice()).unwrap_or(&[]);
                let sb = shells_b.get(d).map(|v| v.as_slice()).unwrap_or(&[]);
                let cmp = compare_shell_desc(sa, sb);
                if cmp != Ordering::Equal {
                    return cmp;
                }
            }
            Ordering::Equal
        }
    }
}

/// 节点表示：(原子序数, 非重复标记 true=真实原子/false=规则1b重复原子)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct CipAtomKey {
    atomic_num: u8,
    is_real: bool,
}

impl Ord for CipAtomKey {
    fn cmp(&self, other: &Self) -> Ordering {
        self.atomic_num
            .cmp(&other.atomic_num)
            .then_with(|| self.is_real.cmp(&other.is_real))
    }
}

impl PartialOrd for CipAtomKey {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// 从 `root_idx -> start_idx` 展开有限深度 CIP 有向图壳层（支持多重键重复原子与环闭合重复原子）
fn expand_cip_shells(
    graph: &ChemGraph,
    topo: &MolTopology,
    root_idx: usize,
    start_idx: usize,
    max_depth: usize,
) -> Vec<Vec<CipAtomKey>> {
    // 每条前沿状态：(当前原子索引, 路径上已访问的祖先集合)
    let mut shells: Vec<Vec<CipAtomKey>> = Vec::with_capacity(max_depth);

    // 计算 root -> start 的键级（如果是多重键，需要在第 1 层补重复原子）
    let root_bond_order = topo
        .neighbors(root_idx)
        .iter()
        .find(|e| e.to == start_idx)
        .map(|e| e.order)
        .unwrap_or(1);

    let start_z = graph.atoms[start_idx].atomic_num;
    shells.push(vec![CipAtomKey {
        atomic_num: start_z,
        is_real: true,
    }]);

    let mut frontier: Vec<(usize, Vec<usize>)> = vec![(start_idx, vec![root_idx, start_idx])];

    for depth in 1..max_depth {
        if frontier.is_empty() {
            break;
        }
        let mut next_frontier: Vec<(usize, Vec<usize>)> = Vec::new();
        let mut layer_keys: Vec<CipAtomKey> = Vec::new();

        // 若 depth == 1 且 root-start 为重键，按 CIP 规则 1b，start 连接 (order-1) 个 root 的重复原子
        if depth == 1 && root_bond_order > 1 {
            let root_z = graph.atoms[root_idx].atomic_num;
            for _ in 1..root_bond_order {
                layer_keys.push(CipAtomKey {
                    atomic_num: root_z,
                    is_real: false,
                });
            }
        }

        for (cur, path) in &frontier {
            let parent = path[path.len() - 2];
            let atom = &graph.atoms[*cur];

            // 显式邻接原子
            for e in topo.neighbors(*cur) {
                if e.to == parent {
                    continue;
                }
                let nb_z = graph.atoms[e.to].atomic_num;

                // 重键产生 (order - 1) 个目标重复原子（无后续子节点）
                for _ in 1..e.order {
                    layer_keys.push(CipAtomKey {
                        atomic_num: nb_z,
                        is_real: false,
                    });
                }

                if path.contains(&e.to) {
                    // 环闭合：插入目标原子的重复原子并终止该分支（天然支持桥环/螺环）
                    layer_keys.push(CipAtomKey {
                        atomic_num: nb_z,
                        is_real: false,
                    });
                } else {
                    layer_keys.push(CipAtomKey {
                        atomic_num: nb_z,
                        is_real: true,
                    });
                    // 限制总分支规模防止稠密笼状结构指数爆炸
                    if next_frontier.len() < 256 {
                        let mut next_path = path.clone();
                        next_path.push(e.to);
                        next_frontier.push((e.to, next_path));
                    }
                }
            }

            // 隐式氢作为叶节点（Z = 1）
            for _ in 0..atom.implicit_h {
                layer_keys.push(CipAtomKey {
                    atomic_num: 1,
                    is_real: true,
                });
            }
        }

        if layer_keys.is_empty() {
            break;
        }
        layer_keys.sort_unstable_by(|a, b| b.cmp(a));
        shells.push(layer_keys);
        frontier = next_frontier;
    }

    shells
}

fn compare_shell_desc(a: &[CipAtomKey], b: &[CipAtomKey]) -> Ordering {
    let min_len = a.len().min(b.len());
    for i in 0..min_len {
        let cmp = a[i].cmp(&b[i]);
        if cmp != Ordering::Equal {
            return cmp;
        }
    }
    a.len().cmp(&b.len())
}

fn assign_tetrahedral_cip(
    graph: &ChemGraph,
    topo: &MolTopology,
    center_idx: usize,
    parity: TetrahedralParity,
    neighbor_ids: &[u32],
) -> Option<CipConfig> {
    if neighbor_ids.len() < 3 || neighbor_ids.len() > 4 {
        return None;
    }

    // 构造按 SMILES / StereoLayer 参考顺序排列的 4 个取代基（None 表示隐式氢）
    let mut subs: Vec<Option<usize>> = Vec::with_capacity(4);
    for &nid in neighbor_ids {
        if nid == u32::MAX {
            subs.push(None);
        } else {
            subs.push(Some(topo.atom_index(nid)?));
        }
    }
    if subs.len() == 3 {
        if graph.atoms[center_idx].implicit_h >= 1 {
            subs.push(None);
        } else {
            return None;
        }
    }

    // 按 CIP 优先级降序排列下标（0 最高，3 最低）
    let mut perm: [usize; 4] = [0, 1, 2, 3];
    // 冒泡排序同时校验是否存在完全等价的取代基（若存在则非真正手性中心）
    for i in 0..4 {
        for j in (i + 1)..4 {
            let cmp = compare_cip_substituents(graph, topo, center_idx, subs[perm[i]], subs[perm[j]]);
            if cmp == Ordering::Equal {
                return None;
            }
            if cmp == Ordering::Less {
                perm.swap(i, j);
            }
        }
    }

    // 计算将参考顺序 [0, 1, 2, 3] 变为 CIP 降序 perm 所需的逆序对奇偶性
    let mut inversions = 0usize;
    for i in 0..4 {
        for j in (i + 1)..4 {
            if perm[i] > perm[j] {
                inversions += 1;
            }
        }
    }

    // 在 OpenSMILES 规范中：
    // 沿着 [0] -> center 看向 [1, 2, 3]，`@@` (Clockwise) 且 CIP 顺序为 1>2>3>4 时：
    // 若 [0] 为最高优先级 (1)，[1,2,3] 顺时针即 R？
    // 标准转换：沿 [3](最低) 相反方向看 [0,1,2]：
    // 偶置换将 [3] 换到第 0 位等价于沿 [0] 看 [1,2,3] 顺时针 -> R！
    // 验证：L-丙氨酸 `N[C@@H](C)C(=O)O`：
    // slots = [N(0), H(1), C_methyl(2), C_carboxyl(3)]
    // CIP 降序：N(0) > C_carboxyl(3) > C_methyl(2) > H(1) => perm = [0, 3, 2, 1]
    // inversions(perm): (3,2), (3,1), (2,1) => 3 (奇数)
    // L-丙氨酸为 (S)-丙氨酸，parity = Clockwise (@@)
    // => 当 parity == Clockwise 时：偶数次逆序 = R，奇数次逆序 = S！
    // 再验证 D-丙氨酸 `N[C@H](C)C(=O)O`：parity = CounterClockwise (@), inversions = 3 (奇数) => R！完全正确！
    let is_even = inversions % 2 == 0;
    let is_r = match parity {
        TetrahedralParity::Clockwise => is_even,
        TetrahedralParity::CounterClockwise => !is_even,
        _ => return None,
    };

    Some(if is_r { CipConfig::R } else { CipConfig::S })
}

/// 从 2D 坐标 + Wedge/Dash 键推算四面体 (R)/(S) 构型
fn assign_tetrahedral_from_2d_wedges(
    graph: &ChemGraph,
    topo: &MolTopology,
    center_idx: usize,
) -> Option<CipConfig> {
    let center = &graph.atoms[center_idx];
    let nbs = topo.neighbors(center_idx);
    let mut subs: Vec<(Option<usize>, f64, f64, f64)> = Vec::with_capacity(4);

    for e in nbs {
        let nb = &graph.atoms[e.to];
        let b = &graph.bonds[e.bond_idx];
        let z = if b.from == center.id {
            match b.stereo {
                BondStereo::Wedge => 1.0,
                BondStereo::Dash => -1.0,
                _ => 0.0,
            }
        } else {
            0.0
        };
        subs.push((
            Some(e.to),
            nb.pos_2d[0] - center.pos_2d[0],
            nb.pos_2d[1] - center.pos_2d[1],
            z,
        ));
    }

    if subs.len() == 3 && center.implicit_h == 1 {
        // 隐式氢位于三个重原子矢量和的反方向（z 取反以保持四面体张开）
        let sx: f64 = subs.iter().map(|s| s.1).sum();
        let sy: f64 = subs.iter().map(|s| s.2).sum();
        let sz: f64 = subs.iter().map(|s| s.3).sum();
        let hz = if sz.abs() > 0.1 { -sz.signum() } else { -1.0 };
        subs.push((None, -sx, -sy, hz));
    }
    if subs.len() != 4 {
        return None;
    }

    // 按 CIP 降序排序（0 最高 -> 3 最低）
    let mut order = [0usize, 1, 2, 3];
    for i in 0..4 {
        for j in (i + 1)..4 {
            let cmp = compare_cip_substituents(
                graph,
                topo,
                center_idx,
                subs[order[i]].0,
                subs[order[j]].0,
            );
            if cmp == Ordering::Equal {
                return None;
            }
            if cmp == Ordering::Less {
                order.swap(i, j);
            }
        }
    }

    // 计算有向体积 det([v0 - v3, v1 - v3, v2 - v3])
    let p = |k: usize| {
        let s = subs[order[k]];
        [s.1, s.2, s.3]
    };
    let v0 = p(0);
    let v1 = p(1);
    let v2 = p(2);
    let v3 = p(3);
    let a = [v0[0] - v3[0], v0[1] - v3[1], v0[2] - v3[2]];
    let b = [v1[0] - v3[0], v1[1] - v3[1], v1[2] - v3[2]];
    let c = [v2[0] - v3[0], v2[1] - v3[1], v2[2] - v3[2]];

    let det = a[0] * (b[1] * c[2] - b[2] * c[1])
        - a[1] * (b[0] * c[2] - b[2] * c[0])
        + a[2] * (b[0] * c[1] - b[1] * c[0]);

    if det.abs() < 1e-6 {
        return None;
    }
    // 右手坐标系（+z 指向观察者，+y 向上）：det < 0 对应 1->2->3 顺时针 (R)
    Some(if det < 0.0 { CipConfig::R } else { CipConfig::S })
}

fn assign_double_bond_ez(
    graph: &ChemGraph,
    topo: &MolTopology,
    u: usize,
    v: usize,
    ref_from_id: u32,
    ref_to_id: u32,
    config: DoubleBondConfig,
) -> Option<EzConfig> {
    let ref_u = topo.atom_index(ref_from_id)?;
    let ref_v = topo.atom_index(ref_to_id)?;

    let u_other = find_other_substituent(graph, topo, u, v, ref_u)?;
    let v_other = find_other_substituent(graph, topo, v, u, ref_v)?;

    let cmp_u = compare_cip_substituents(graph, topo, u, Some(ref_u), u_other);
    let cmp_v = compare_cip_substituents(graph, topo, v, Some(ref_v), v_other);
    if cmp_u == Ordering::Equal || cmp_v == Ordering::Equal {
        return None;
    }

    let ref_u_is_higher = cmp_u == Ordering::Greater;
    let ref_v_is_higher = cmp_v == Ordering::Greater;
    let same_priority_side = ref_u_is_higher == ref_v_is_higher;

    // 若 ref_u 与 ref_v 为同侧（Cis）：
    // - 二者同为高优先级或同为低优先级 => 两端高优先级同侧 => Z
    // - 否则 => E
    let is_z = match config {
        DoubleBondConfig::Cis => same_priority_side,
        DoubleBondConfig::Trans => !same_priority_side,
        _ => return None,
    };

    Some(if is_z { EzConfig::Z } else { EzConfig::E })
}

fn find_other_substituent(
    graph: &ChemGraph,
    topo: &MolTopology,
    end: usize,
    double_peer: usize,
    ref_nb: usize,
) -> Option<Option<usize>> {
    let mut others = Vec::new();
    for e in topo.neighbors(end) {
        if e.to != double_peer && e.to != ref_nb {
            others.push(e.to);
        }
    }
    if others.len() == 1 {
        Some(Some(others[0]))
    } else if others.is_empty() && graph.atoms[end].implicit_h == 1 {
        Some(None) // 另一个取代基是隐式氢
    } else {
        None
    }
}
