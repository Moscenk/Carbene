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

    // 2. 计算 2-core 的理论环数（circuit rank = E_core - V_core + C_core），用于精确早停
    let mut core_v = 0usize;
    let mut core_e = 0usize;
    for i in 0..n {
        if !pruned[i] {
            core_v += 1;
            for e in topo.neighbors(i) {
                if !pruned[e.to] && i < e.to {
                    core_e += 1;
                }
            }
        }
    }
    if core_v < 3 || core_e < 3 {
        return info;
    }
    let mut comp_visited = vec![false; n];
    let mut core_c = 0usize;
    let mut bfs_q = VecDeque::with_capacity(core_v.min(n));
    for i in 0..n {
        if !pruned[i] && !comp_visited[i] {
            core_c += 1;
            comp_visited[i] = true;
            bfs_q.push_back(i);
            while let Some(cur) = bfs_q.pop_front() {
                for e in topo.neighbors(cur) {
                    if !pruned[e.to] && !comp_visited[e.to] {
                        comp_visited[e.to] = true;
                        bfs_q.push_back(e.to);
                    }
                }
            }
        }
    }
    let circuit_rank = (core_e + core_c).saturating_sub(core_v);

    // 3. Horton 最短路径树法：对每个 2-core 顶点 s 建 BFS 最短路径树，
    //    收集所有跨子树非树边 (x, y) 构成的简单环（数学上保证包含严格最小环基 MCB，
    //    彻底解决 C60 等高度对称多面体单边 BFS 漏面问题，且 BFS 次数从 |E| 降至 |V|）
    let mut seen_ring_keys: HashSet<Vec<usize>> = HashSet::new();
    let mut dist = vec![u32::MAX; n];
    let mut parent = vec![usize::MAX; n];
    let mut branch = vec![usize::MAX; n];
    let mut touched: Vec<usize> = Vec::with_capacity(core_v.min(64));

    let mut candidates: Vec<(Vec<usize>, Vec<usize>)> = Vec::new();

    for s in 0..n {
        if pruned[s] {
            continue;
        }

        for &idx in &touched {
            dist[idx] = u32::MAX;
            parent[idx] = usize::MAX;
            branch[idx] = usize::MAX;
        }
        touched.clear();
        bfs_q.clear();

        dist[s] = 0;
        touched.push(s);
        bfs_q.push_back(s);

        while let Some(cur) = bfs_q.pop_front() {
            let next_d = dist[cur] + 1;
            if next_d > 10 {
                continue;
            }
            for e in topo.neighbors(cur) {
                let nb = e.to;
                if pruned[nb] {
                    continue;
                }
                if dist[nb] == u32::MAX {
                    dist[nb] = next_d;
                    parent[nb] = cur;
                    branch[nb] = if cur == s { nb } else { branch[cur] };
                    touched.push(nb);
                    bfs_q.push_back(nb);
                }
            }
        }

        // 检查所有已访问节点间的非树边 (x, y)：若位于 s 的不同分支（branch[x] != branch[y]），
        // 则 tree_path(s..x) + (x, y) + tree_path(y..s) 必为经过 s 的简单环
        for &x in &touched {
            if x == s {
                continue;
            }
            let dx = dist[x];
            let bx = branch[x];
            for e in topo.neighbors(x) {
                let y = e.to;
                if y <= x || y == s || pruned[y] || dist[y] == u32::MAX {
                    continue;
                }
                if parent[x] == y || parent[y] == x {
                    continue;
                }
                if bx == branch[y] {
                    continue;
                }
                if dx + dist[y] + 1 > 18 {
                    continue;
                }

                // 还原简单环序列：s -> ... -> x -> y -> ... -> (child of s)
                let mut path_x = Vec::with_capacity(dx as usize + 1);
                let mut cur = x;
                while cur != usize::MAX {
                    path_x.push(cur);
                    if cur == s {
                        break;
                    }
                    cur = parent[cur];
                }
                path_x.reverse();

                let mut cur_y = y;
                while cur_y != usize::MAX && cur_y != s {
                    path_x.push(cur_y);
                    cur_y = parent[cur_y];
                }

                let mut key = path_x.clone();
                key.sort_unstable();
                if seen_ring_keys.insert(key.clone()) {
                    candidates.push((path_x, key));
                }
            }
        }
    }

    // 3b. Pass 3: 2-core non-small-ring shortest-cycle macrocycle discovery (11..=26: annulenes, porphyrins, chlorins, corroles, phthalocyanines)
    let mut small_ring_bond = vec![false; m];
    for (cand, _) in &candidates {
        if cand.len() <= 8 {
            for k in 0..cand.len() {
                if let Some(edge) = topo.neighbors(cand[k]).iter().find(|e| e.to == cand[(k + 1) % cand.len()]) {
                    small_ring_bond[edge.bond_idx] = true;
                }
            }
        }
    }
    let mut macro_candidates: Vec<(Vec<usize>, Vec<usize>)> = Vec::new();
    for (bi, bond) in graph.bonds.iter().enumerate() {
        if small_ring_bond[bi] {
            continue;
        }
        let (Some(u), Some(v)) = (topo.atom_index(bond.from), topo.atom_index(bond.to)) else {
            continue;
        };
        if pruned[u] || pruned[v] || graph.atoms[u].atomic_num > 18 || graph.atoms[v].atomic_num > 18 {
            continue;
        }
        let mut mdist = vec![u32::MAX; n];
        let mut mprev = vec![usize::MAX; n];
        let mut mq = VecDeque::from([u]);
        mdist[u] = 0;
        let mut found = false;
        while let Some(cur) = mq.pop_front() {
            if mdist[cur] >= 25 {
                continue;
            }
            for e in topo.neighbors(cur) {
                if e.bond_idx == bi || pruned[e.to] || graph.atoms[e.to].atomic_num > 18 || mdist[e.to] != u32::MAX {
                    continue;
                }
                mdist[e.to] = mdist[cur] + 1;
                mprev[e.to] = cur;
                if e.to == v {
                    found = true;
                    break;
                }
                mq.push_back(e.to);
            }
            if found {
                break;
            }
        }
        if found {
            let mut cyc = Vec::new();
            let mut cur = v;
            while cur != usize::MAX {
                cyc.push(cur);
                cur = mprev[cur];
            }
            if (11..=26).contains(&cyc.len()) {
                let mut key = cyc.clone();
                key.sort_unstable();
                if seen_ring_keys.insert(key.clone()) {
                    macro_candidates.push((cyc, key));
                }
            }
        }
    }
    candidates.extend(macro_candidates);

    // 4. 按环大小稳定排序，利用按主元位索引的精确 GF(2) XOR 线性基筛出严格最小环基（SSSR，大小 = circuit_rank）
    candidates.sort_by(|(ra, ka), (rb, kb)| ra.len().cmp(&rb.len()).then_with(|| ka.cmp(kb)));
    let n_words = m.div_ceil(64);
    let mut basis_by_pivot: Vec<Option<Vec<u64>>> = vec![None; m];
    let mut ring_bond_indices: Vec<Vec<usize>> = Vec::with_capacity(circuit_rank);

    for (ring, _key) in candidates {
        if info.rings.len() >= circuit_rank {
            break;
        }
        let mut b_indices = Vec::with_capacity(ring.len());
        let mut reduced = vec![0u64; n_words];
        let rlen = ring.len();
        let mut ok = true;
        for k in 0..rlen {
            let a = ring[k];
            let b = ring[(k + 1) % rlen];
            if let Some(edge) = topo.neighbors(a).iter().find(|e| e.to == b) {
                b_indices.push(edge.bond_idx);
                reduced[edge.bond_idx / 64] |= 1u64 << (edge.bond_idx % 64);
            } else {
                ok = false;
                break;
            }
        }
        if !ok {
            continue;
        }

        // 严格按最高位主元自高向低消元，绝不会遗漏低位主元导致放入线性相关环
        let mut independent_pivot: Option<usize> = None;
        while let Some(msb) = highest_bit(&reduced) {
            if let Some(ref basis) = basis_by_pivot[msb] {
                for w in 0..n_words {
                    reduced[w] ^= basis[w];
                }
            } else {
                independent_pivot = Some(msb);
                break;
            }
        }

        if let Some(pivot) = independent_pivot {
            basis_by_pivot[pivot] = Some(reduced);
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

    // 5. Hückel 4n+2 芳香性判定（覆盖 5/6/7 元单环、稠环与 11..=26 元共轭大环如轮烯/卟啉/酞菁）
    info.ring_is_aromatic = vec![false; info.rings.len()];
    for (r_idx, ring) in info.rings.iter().enumerate() {
        let rlen = ring.len();
        if !((5..=7).contains(&rlen) || (11..=26).contains(&rlen)) {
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
