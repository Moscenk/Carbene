//! 最小环集（SSSR）感知、桥环/螺环识别与 Hückel 4n+2 芳香性引擎

use std::collections::{HashSet, VecDeque};
use serde::{Deserialize, Serialize};
use crate::graph::ChemGraph;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RingInfo {
    /// 每个最小环的原子索引序列（按环序排列）
    pub rings: Vec<Vec<usize>>,
    /// 每个环是否满足 Hückel 4n+2 芳香性
    pub ring_is_aromatic: Vec<bool>,
    /// 原子是否在环中
    pub atom_in_ring: Vec<bool>,
    /// 原子所在的最小环大小（0 表示非环原子）
    pub atom_smallest_ring: Vec<u8>,
    /// 原子是否为芳香原子
    pub atom_is_aromatic: Vec<bool>,
    /// 原子是否为螺环原子（属于 ≥2 个环且仅共享该单原子）
    pub atom_is_spiro: Vec<bool>,
    /// 原子是否为桥头原子（属于 ≥2 个环且有 ≥3 条环键）
    pub atom_is_bridgehead: Vec<bool>,
    /// 键是否在环中
    pub bond_in_ring: Vec<bool>,
    /// 键是否为芳香键
    pub bond_is_aromatic: Vec<bool>,
}

impl RingInfo {
    pub fn aromatic_ring_count(&self) -> usize {
        self.ring_is_aromatic.iter().filter(|&&b| b).count()
    }
    pub fn aromatic_atom_count(&self) -> usize {
        self.atom_is_aromatic.iter().filter(|&&b| b).count()
    }
}

/// 计算图的最小环集（SSSR）与 Hückel 4n+2 芳香性
pub fn perceive_rings_and_aromaticity(graph: &ChemGraph, topo: &MolTopology) -> RingInfo {
    let n = topo.n_atoms;
    let m = graph.bonds.len();
    let mut info = RingInfo {
        rings: Vec::new(),
        ring_is_aromatic: Vec::new(),
        atom_in_ring: vec![false; n],
        atom_smallest_ring: vec![0; n],
        atom_is_aromatic: vec![false; n],
        atom_is_spiro: vec![false; n],
        atom_is_bridgehead: vec![false; n],
        bond_in_ring: vec![false; m],
        bond_is_aromatic: vec![false; m],
    };
    if n < 3 || m < 3 {
        return info;
    }

    // 1. 迭代剥离度 <= 1 的非环叶节点，定位环核（2-core）
    let mut active_deg: Vec<u8> = topo.degree.clone();
    let mut pruned = vec![false; n];
    let mut q = VecDeque::new();
    for i in 0..n {
        if active_deg[i] <= 1 {
            pruned[i] = true;
            q.push_back(i);
        }
    }
    while let Some(u) = q.pop_front() {
        for e in topo.neighbors(u) {
            if !pruned[e.to] {
                active_deg[e.to] = active_deg[e.to].saturating_sub(1);
                if active_deg[e.to] <= 1 {
                    pruned[e.to] = true;
                    q.push_back(e.to);
                }
            }
        }
    }

    // 2. 对每条 2-core 边 (u, v)，屏蔽该边后跑最短路径 BFS 求包含该边的最小环
    let mut seen_ring_keys: HashSet<Vec<usize>> = HashSet::new();
    let mut dist = vec![u32::MAX; n];
    let mut parent = vec![usize::MAX; n];
    let mut bfs_q = VecDeque::with_capacity(n);

    let mut candidates: Vec<(Vec<usize>, Vec<usize>)> = Vec::new();

    for (b_idx, b) in graph.bonds.iter().enumerate() {
        let (Some(u), Some(v)) = (topo.atom_index(b.from), topo.atom_index(b.to)) else {
            continue;
        };
        if pruned[u] || pruned[v] {
            continue;
        }

        dist.fill(u32::MAX);
        parent.fill(usize::MAX);
        bfs_q.clear();
        dist[u] = 0;
        bfs_q.push_back(u);

        let mut found = false;
        while let Some(cur) = bfs_q.pop_front() {
            if cur == v {
                found = true;
                break;
            }
            let next_d = dist[cur] + 1;
            if next_d > 18 {
                continue;
            }
            for e in topo.neighbors(cur) {
                if e.bond_idx == b_idx || pruned[e.to] {
                    continue;
                }
                if dist[e.to] == u32::MAX {
                    dist[e.to] = next_d;
                    parent[e.to] = cur;
                    bfs_q.push_back(e.to);
                }
            }
        }

        if found {
            let mut ring = Vec::new();
            let mut cur = v;
            while cur != usize::MAX {
                ring.push(cur);
                if cur == u {
                    break;
                }
                cur = parent[cur];
            }
            let mut key = ring.clone();
            key.sort_unstable();
            if seen_ring_keys.insert(key.clone()) {
                candidates.push((ring, key));
            }
        }
    }

    // 3. 按环大小排序，利用 GF(2) 边集高斯消元筛出精确最小环基（SSSR，大小 = E - V + C）
    candidates.sort_by_key(|(r, _)| r.len());
    let mut basis_bond_sets: Vec<Vec<u64>> = Vec::new();
    let n_words = (m + 63) / 64;
    let mut ring_bond_indices: Vec<Vec<usize>> = Vec::new();

    for (ring, _key) in candidates {
        let mut b_indices = Vec::with_capacity(ring.len());
        let mut bitvec = vec![0u64; n_words];
        let rlen = ring.len();
        let mut ok = true;
        for k in 0..rlen {
            let a = ring[k];
            let b = ring[(k + 1) % rlen];
            if let Some(edge) = topo.neighbors(a).iter().find(|e| e.to == b) {
                b_indices.push(edge.bond_idx);
                bitvec[edge.bond_idx / 64] |= 1u64 << (edge.bond_idx % 64);
            } else {
                ok = false;
                break;
            }
        }
        if !ok {
            continue;
        }

        let mut reduced = bitvec.clone();
        for basis in &basis_bond_sets {
            if let Some(msb) = highest_bit(basis) {
                if (reduced[msb / 64] >> (msb % 64)) & 1 == 1 {
                    for w in 0..n_words {
                        reduced[w] ^= basis[w];
                    }
                }
            }
        }

        if reduced.iter().any(|&w| w != 0) {
            basis_bond_sets.push(reduced);
            info.rings.push(ring);
            ring_bond_indices.push(b_indices);
        }
    }

    // 4. 填充原子/键的环属性与螺环/桥头原子标记
    let mut atom_ring_count = vec![0u8; n];
    for (r_idx, ring) in info.rings.iter().enumerate() {
        let rlen = ring.len() as u8;
        for &ai in ring {
            info.atom_in_ring[ai] = true;
            atom_ring_count[ai] = atom_ring_count[ai].saturating_add(1);
            if info.atom_smallest_ring[ai] == 0 || rlen < info.atom_smallest_ring[ai] {
                info.atom_smallest_ring[ai] = rlen;
            }
        }
        for &bi in &ring_bond_indices[r_idx] {
            info.bond_in_ring[bi] = true;
        }
    }

    for i in 0..n {
        if atom_ring_count[i] >= 2 {
            let ring_bonds_on_i = topo
                .neighbors(i)
                .iter()
                .filter(|e| info.bond_in_ring[e.bond_idx])
                .count();
            if ring_bonds_on_i >= 4 {
                info.atom_is_spiro[i] = true;
            } else if ring_bonds_on_i >= 3 {
                info.atom_is_bridgehead[i] = true;
            }
        }
    }

    // 5. Hückel 4n+2 芳香性判定（覆盖 5/6/7 元单环与稠环，兼容稠环共享双键）
    info.ring_is_aromatic = vec![false; info.rings.len()];
    for (r_idx, ring) in info.rings.iter().enumerate() {
        let rlen = ring.len();
        if !(5..=7).contains(&rlen) {
            continue;
        }
        let mut pi_electrons = 0u32;
        let mut planar_ok = true;

        for &ai in ring {
            let atom = &graph.atoms[ai];
            // 统计该原子是否在环系内含双键（包括稠环共享边上的双键），以及环外是否连双键（如羰基 C=O）
            let mut has_ring_double = false;
            let mut has_exo_double_hetero = false;
            for e in topo.neighbors(ai) {
                if e.order == 2 {
                    if info.bond_in_ring[e.bond_idx] {
                        has_ring_double = true;
                    } else if matches!(graph.atoms[e.to].atomic_num, 7 | 8 | 16) {
                        has_exo_double_hetero = true;
                    }
                } else if e.order == 3 {
                    planar_ok = false;
                }
            }
            if !planar_ok {
                break;
            }

            let contrib: Option<u32> = match atom.atomic_num {
                6 => {
                    if has_ring_double {
                        Some(1)
                    } else if atom.formal_charge == -1 && atom.lone_pairs >= 1 {
                        Some(2) // 环戊二烯阴离子 Cp-
                    } else if atom.formal_charge == 1 {
                        Some(0) // 䓬阳离子 C7H7+
                    } else if has_exo_double_hetero {
                        Some(0) // 吡啶酮 / 香豆素 C=O 极化贡献 0 π 电子
                    } else {
                        None
                    }
                }
                7 => {
                    if has_ring_double {
                        Some(1) // 吡啶型 =N-
                    } else if atom.formal_charge == 0 && (atom.implicit_h > 0 || topo.degree[ai] == 3) {
                        Some(2) // 吡咯/吲哚型 -NH- / -NR-
                    } else {
                        None
                    }
                }
                8 | 16 | 34 => {
                    if !has_ring_double && atom.formal_charge == 0 {
                        Some(2) // 呋喃/噻吩/硒吩
                    } else if has_ring_double && atom.formal_charge == 1 {
                        Some(1) // 吡喃鎓阳离子 [O+]
                    } else {
                        None
                    }
                }
                5 => {
                    if !has_ring_double && atom.formal_charge == 0 {
                        Some(0) // 空 p 轨道硼杂芳环
                    } else {
                        None
                    }
                }
                15 => {
                    if has_ring_double {
                        Some(1)
                    } else if atom.formal_charge == 0 {
                        Some(2)
                    } else {
                        None
                    }
                }
                _ => None,
            };

            match contrib {
                Some(p) => pi_electrons += p,
                None => {
                    planar_ok = false;
                    break;
                }
            }
        }

        if planar_ok && pi_electrons >= 2 && (pi_electrons - 2) % 4 == 0 {
            info.ring_is_aromatic[r_idx] = true;
            for &ai in ring {
                info.atom_is_aromatic[ai] = true;
            }
            for &bi in &ring_bond_indices[r_idx] {
                info.bond_is_aromatic[bi] = true;
            }
        }
    }

    info
}

fn highest_bit(words: &[u64]) -> Option<usize> {
    for (wi, &w) in words.iter().enumerate().rev() {
        if w != 0 {
            let bit = 63 - w.leading_zeros() as usize;
            return Some(wi * 64 + bit);
        }
    }
    None
}
