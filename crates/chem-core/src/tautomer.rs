//! 分子标准化（盐剥离、官能团规范化）与互变异构规范化引擎（Tautomer Canonicalizer）
//!
//! 覆盖高频 1,3-质子迁移互变异构：
//! - 酮 ↔ 烯醇 (`CH-C=O <-> C=C-OH`)
//! - 酰胺/内酰胺 ↔ 亚胺醇/内亚胺醇 (`NH-C=O <-> N=C-OH`)
//! - 亚胺 ↔ 烯胺 (`CH-C=N <-> C=C-NH`)
//! - 芳香氮杂环 1,3-H 迁移（咪唑/吡唑/嘌呤）
//! 按 RDKit/IUPAC 稳定性启发式打分（芳环 > 羰基/酰胺 C=O > 亚胺 > 烯醇）输出唯一规范互变异构体。

use std::collections::{HashMap, HashSet, VecDeque};
use serde::{Deserialize, Serialize};

use crate::graph::{AtomNode, BondEdge, ChemGraph};
use crate::rings::perceive_rings_and_aromaticity;
use crate::smiles::to_canonical_smiles;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TautomerResult {
    pub canonical_smiles: String,
    pub score: i32,
    pub enumerated_count: usize,
    pub graph: ChemGraph,
}

/// 盐/抗衡离子剥离：提取分子中重原子数最多的主体片段（如盐酸盐/钠盐去 Cl-/Na+）
pub fn strip_salts(graph: &ChemGraph) -> ChemGraph {
    let n = graph.atoms.len();
    if n <= 1 {
        return graph.clone();
    }
    let topo = MolTopology::from_graph(graph);
    let mut visited = vec![false; n];
    let mut best_comp: Vec<usize> = Vec::new();
    let mut best_score = (0usize, 0usize); // (含碳数, 重原子数)

    for start in 0..n {
        if visited[start] {
            continue;
        }
        let mut comp = Vec::new();
        let mut q = VecDeque::new();
        visited[start] = true;
        q.push_back(start);
        while let Some(u) = q.pop_front() {
            comp.push(u);
            for e in topo.neighbors(u) {
                if !visited[e.to] {
                    visited[e.to] = true;
                    q.push_back(e.to);
                }
            }
        }
        let c_cnt = comp.iter().filter(|&&i| graph.atoms[i].atomic_num == 6).count();
        let heavy_cnt = comp.iter().filter(|&&i| graph.atoms[i].atomic_num != 1).count();
        let score = (if c_cnt > 0 { 1 } else { 0 }, heavy_cnt);
        if score > best_score {
            best_score = score;
            best_comp = comp;
        }
    }

    if best_comp.len() == n {
        return graph.clone();
    }

    let keep: HashSet<usize> = best_comp.iter().copied().collect();
    let mut id_map: HashMap<u32, u32> = HashMap::new();
    let mut out = ChemGraph::new(graph.id.clone());

    for (new_idx, &old_idx) in best_comp.iter().enumerate() {
        let mut a: AtomNode = graph.atoms[old_idx].clone();
        let new_id = (new_idx + 1) as u32;
        id_map.insert(a.id, new_id);
        a.id = new_id;
        out.atoms.push(a);
    }
    for (b_i, b) in graph.bonds.iter().enumerate() {
        if let (Some(u), Some(v)) = (topo.atom_index(b.from), topo.atom_index(b.to)) {
            if keep.contains(&u) && keep.contains(&v) {
                let mut nb: BondEdge = b.clone();
                nb.id = (b_i + 1) as u32;
                nb.from = id_map[&b.from];
                nb.to = id_map[&b.to];
                out.bonds.push(nb);
            }
        }
    }
    out
}

/// 标准化常见官能团价态表示（将五价硝基 -N(=O)=O 规范为符合八隅体的 -[N+](=O)[O-]）
pub fn normalize_functional_groups(graph: &mut ChemGraph) {
    let topo = MolTopology::from_graph(graph);
    let mut updates: Vec<(usize, usize, usize)> = Vec::new(); // (n_idx, o_idx, bond_idx)

    for (idx, atom) in graph.atoms.iter().enumerate() {
        if atom.atomic_num == 7 && atom.formal_charge == 0 && topo.bond_order_sum[idx] == 5 {
            let double_os: Vec<(usize, usize)> = topo
                .neighbors(idx)
                .iter()
                .filter(|e| e.order == 2 && graph.atoms[e.to].atomic_num == 8 && topo.degree[e.to] == 1)
                .map(|e| (e.to, e.bond_idx))
                .collect();
            if double_os.len() == 2 {
                updates.push((idx, double_os[0].0, double_os[0].1));
            }
        }
    }

    for (n_idx, o_idx, b_idx) in updates {
        graph.atoms[n_idx].formal_charge = 1;
        graph.atoms[o_idx].formal_charge = -1;
        graph.bonds[b_idx].order = 1;
    }
    if !graph.atoms.is_empty() {
        graph.perceive_implicit_h_and_lone_pairs();
    }
}

/// 枚举并选出最稳定的规范互变异构体（支持最多 `max_tautomers` 个状态 BFS 搜索）
pub fn canonicalize_tautomer(graph: &ChemGraph, max_tautomers: usize) -> TautomerResult {
    let mut start = strip_salts(graph);
    normalize_functional_groups(&mut start);

    let max_states = max_tautomers.clamp(1, 128);
    let mut visited: HashSet<String> = HashSet::new();
    let mut queue: VecDeque<ChemGraph> = VecDeque::new();

    let start_smi = to_canonical_smiles(&start);
    let start_score = score_tautomer(&start);
    visited.insert(start_smi.clone());
    queue.push_back(start.clone());

    let mut best_graph = start;
    let mut best_smi = start_smi;
    let mut best_score = start_score;

    while let Some(cur) = queue.pop_front() {
        if visited.len() >= max_states {
            break;
        }
        for next in generate_13_prototropic_neighbors(&cur) {
            let smi = to_canonical_smiles(&next);
            if visited.insert(smi.clone()) {
                let sc = score_tautomer(&next);
                if sc > best_score || (sc == best_score && smi < best_smi) {
                    best_score = sc;
                    best_smi = smi;
                    best_graph = next.clone();
                }
                if visited.len() < max_states {
                    queue.push_back(next);
                }
            }
        }
    }

    TautomerResult {
        canonical_smiles: best_smi,
        score: best_score,
        enumerated_count: visited.len(),
        graph: best_graph,
    }
}

/// 生成单步 1,3-质子迁移邻接互变异构体：`[X-H]-Y=Z  <->  X=Y-[Z-H]`
fn generate_13_prototropic_neighbors(graph: &ChemGraph) -> Vec<ChemGraph> {
    let topo = MolTopology::from_graph(graph);
    let n = graph.atoms.len();
    let mut out = Vec::new();

    for y in 0..n {
        // 中间枢纽原子 Y 通常为 C / N / S / P
        if !matches!(graph.atoms[y].atomic_num, 6 | 7 | 15 | 16) {
            continue;
        }
        let nbs = topo.neighbors(y);
        for ex in nbs {
            if ex.order != 1 {
                continue;
            }
            let x = ex.to;
            let ax = &graph.atoms[x];
            // 供氢端 X 须为 C/N/O/S 且至少含 1 个可迁移隐式氢，且电荷为 0
            if ax.formal_charge != 0 || ax.implicit_h == 0 || !matches!(ax.atomic_num, 6 | 7 | 8 | 16) {
                continue;
            }
            for ez in nbs {
                if ez.order != 2 || ez.to == x {
                    continue;
                }
                let z = ez.to;
                let az = &graph.atoms[z];
                // 受氢端 Z 须为 C/N/O/S 且电荷为 0，且至少一端为杂原子（避免纯烯烃 1,3 迁移）
                if az.formal_charge != 0 || !matches!(az.atomic_num, 6 | 7 | 8 | 16) {
                    continue;
                }
                if ax.atomic_num == 6 && az.atomic_num == 6 {
                    continue;
                }

                let mut candidate = graph.clone();
                candidate.bonds[ex.bond_idx].order = 2;
                candidate.bonds[ez.bond_idx].order = 1;
                candidate.atoms[x].implicit_h -= 1;
                candidate.atoms[z].implicit_h += 1;
                candidate.perceive_implicit_h_and_lone_pairs();

                // 校验无八隅体报错
                let has_err = candidate
                    .run_valence_diagnostics()
                    .iter()
                    .any(|d| d.severity == crate::graph::DiagSeverity::Error);
                if !has_err {
                    out.push(candidate);
                }
            }
        }
    }

    out
}

/// RDKit/IUPAC 启发式互变异构稳定性评分（分数越高越稳定）
fn score_tautomer(graph: &ChemGraph) -> i32 {
    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);
    let mut score: i32 = 0;

    // 1. 芳环极大加分（保持苯环/吡啶/嘧啶芳香性优先）
    score += (rings.aromatic_ring_count() as i32) * 250;

    for (idx, atom) in graph.atoms.iter().enumerate() {
        for e in topo.neighbors(idx) {
            if idx >= e.to {
                continue;
            }
            let z1 = atom.atomic_num;
            let z2 = graph.atoms[e.to].atomic_num;
            match (z1.min(z2), z1.max(z2), e.order) {
                // 羰基 C=O 高度稳定（酮 > 烯醇，酰胺 > 亚胺醇）
                (6, 8, 2) => score += 30,
                // 亚胺 C=N 中等稳定
                (6, 7, 2) => score += 10,
                // C=S 硫羰基
                (6, 16, 2) => score += 8,
                _ => {}
            }
        }
        // 甲基 CH3 微弱稳定性加分（饱和端基）
        if atom.atomic_num == 6 && atom.implicit_h == 3 {
            score += 2;
        }
        // 烯醇 C=C-OH 轻微惩罚
        if atom.atomic_num == 8 && atom.implicit_h == 1 {
            let on_alkene = topo.neighbors(idx).iter().any(|e| {
                graph.atoms[e.to].atomic_num == 6
                    && !rings.atom_is_aromatic[e.to]
                    && topo.max_bond_order[e.to] == 2
            });
            if on_alkene {
                score -= 12;
            }
        }
    }

    score
}
