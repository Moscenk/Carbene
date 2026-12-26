//! Morgan ECFP4 2048-bit 圆形分子指纹、Popcount 分桶极速检索索引与 VF2 剪枝子结构匹配引擎

use serde::{Deserialize, Serialize};

use crate::graph::ChemGraph;
use crate::rings::{perceive_rings_and_aromaticity, RingInfo};
use crate::topology::MolTopology;

/// 2048-bit（32 × u64）Morgan ECFP4 圆形分子指纹，支持纳秒级硬件 POPCNT Tanimoto 相似度
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MorganFingerprint {
    pub bits: [u64; 32],
    pub radius: u8,
}

impl MorganFingerprint {
    pub fn empty(radius: u8) -> Self {
        Self {
            bits: [0u64; 32],
            radius,
        }
    }

    #[inline]
    pub fn set_bit(&mut self, bit_idx: usize) {
        let idx = bit_idx & 2047;
        self.bits[idx >> 6] |= 1u64 << (idx & 63);
    }

    #[inline]
    pub fn on_bits(&self) -> u32 {
        self.bits.iter().map(|w| w.count_ones()).sum()
    }

    /// 紧凑 256 字节小端序列化（供 SQLite BLOB 存储 56.7 万条指纹索引）
    pub fn to_bytes(&self) -> [u8; 256] {
        let mut out = [0u8; 256];
        for (i, &w) in self.bits.iter().enumerate() {
            out[i * 8..(i + 1) * 8].copy_from_slice(&w.to_le_bytes());
        }
        out
    }

    pub fn from_bytes(bytes: &[u8], radius: u8) -> Option<Self> {
        if bytes.len() != 256 {
            return None;
        }
        let mut bits = [0u64; 32];
        for i in 0..32 {
            let chunk: [u8; 8] = bytes[i * 8..(i + 1) * 8].try_into().ok()?;
            bits[i] = u64::from_le_bytes(chunk);
        }
        Some(Self { bits, radius })
    }

    /// 硬件 POPCNT 加速 Tanimoto 相似度（[0.0, 1.0]）
    #[inline]
    pub fn tanimoto(&self, other: &Self) -> f64 {
        let mut inter = 0u32;
        let mut union = 0u32;
        for i in 0..32 {
            inter += (self.bits[i] & other.bits[i]).count_ones();
            union += (self.bits[i] | other.bits[i]).count_ones();
        }
        if union == 0 {
            1.0
        } else {
            inter as f64 / union as f64
        }
    }

    /// 子结构位图必要条件预筛（若 query 的置位全在 target 内，则可能包含子结构）
    #[inline]
    pub fn is_superset_of(&self, query: &Self) -> bool {
        for i in 0..32 {
            if (self.bits[i] & query.bits[i]) != query.bits[i] {
                return false;
            }
        }
        true
    }
}

/// 按 Popcount 分桶的极速内存相似度检索索引（利用 Tanimoto 上界剪枝跳过 80%+ 候选）
#[derive(Debug, Clone)]
pub struct FingerprintIndex {
    buckets: Vec<Vec<(String, [u64; 32], u32)>>,
}

impl FingerprintIndex {
    pub fn new() -> Self {
        Self {
            buckets: vec![Vec::new(); 2049],
        }
    }

    pub fn insert(&mut self, id: String, fp: &MorganFingerprint) {
        let pop = fp.on_bits() as usize;
        self.buckets[pop.min(2048)].push((id, fp.bits, pop as u32));
    }

    pub fn len(&self) -> usize {
        self.buckets.iter().map(|b| b.len()).sum()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// 在阈值 `min_tanimoto` 以上返回 Top-K 最相似分子 `(id, tanimoto)`
    /// 数学剪枝：若 query 置位数为 q，候选置位数为 c，则 Tanimoto 上界为 min(q,c)/max(q,c)，
    /// 只需扫描 `c in [ceil(q * tau), floor(q / tau)]` 范围内的桶。
    pub fn search_top_k(
        &self,
        query: &MorganFingerprint,
        min_tanimoto: f64,
        top_k: usize,
    ) -> Vec<(String, f64)> {
        if top_k == 0 {
            return Vec::new();
        }
        let q_pop = query.on_bits();
        if q_pop == 0 {
            return Vec::new();
        }
        let tau = min_tanimoto.clamp(0.001, 1.0);
        let lo = ((q_pop as f64 * tau).floor() as usize).min(2048);
        let hi = ((q_pop as f64 / tau).ceil() as usize).min(2048);

        let mut hits: Vec<(String, f64)> = Vec::new();
        let q_bits = &query.bits;

        for c_pop in lo..=hi {
            for (id, c_bits, c_cnt) in &self.buckets[c_pop] {
                let mut inter = 0u32;
                for w in 0..32 {
                    inter += (q_bits[w] & c_bits[w]).count_ones();
                }
                let union = q_pop + *c_cnt - inter;
                if union == 0 {
                    continue;
                }
                let sim = inter as f64 / union as f64;
                if sim >= min_tanimoto {
                    hits.push((id.clone(), sim));
                }
            }
        }

        hits.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        hits.truncate(top_k);
        hits
    }

    /// 将 Popcount 分桶索引序列化为紧凑二进制格式（Magic "CBFP" + version 1 + count + 逐条 [pop:u16, id_len:u16, id, bits:256B]）
    pub fn to_binary(&self) -> Vec<u8> {
        let total = self.len();
        let mut buf = Vec::with_capacity(12 + total * 276);
        buf.extend_from_slice(b"CBFP");
        buf.extend_from_slice(&1u32.to_le_bytes());
        buf.extend_from_slice(&(total as u32).to_le_bytes());
        for bucket in &self.buckets {
            for (id, bits, pop) in bucket {
                let id_b = id.as_bytes();
                let id_len = id_b.len().min(u16::MAX as usize) as u16;
                buf.extend_from_slice(&(*pop as u16).to_le_bytes());
                buf.extend_from_slice(&id_len.to_le_bytes());
                buf.extend_from_slice(&id_b[..id_len as usize]);
                for &w in bits {
                    buf.extend_from_slice(&w.to_le_bytes());
                }
            }
        }
        buf
    }

    /// 从紧凑二进制格式极速加载 Popcount 分桶索引（零额外依赖）
    pub fn from_binary(data: &[u8]) -> Result<Self, String> {
        if data.len() < 12 || &data[0..4] != b"CBFP" {
            return Err("非法 CBFP 指纹索引文件头".to_string());
        }
        let version = u32::from_le_bytes(
            data[4..8].try_into().map_err(|_| "CBFP 版本字段损坏".to_string())?,
        );
        if version != 1 {
            return Err(format!("不支持的 CBFP 版本: {version}"));
        }
        let count = u32::from_le_bytes(
            data[8..12].try_into().map_err(|_| "CBFP 计数字段损坏".to_string())?,
        ) as usize;
        let mut idx = Self::new();
        let mut pos = 12usize;
        for _ in 0..count {
            if pos + 4 > data.len() {
                return Err("CBFP 文件截断".to_string());
            }
            let pop = u16::from_le_bytes(
                data[pos..pos + 2].try_into().map_err(|_| "CBFP pop 字段损坏".to_string())?,
            ) as usize;
            let id_len = u16::from_le_bytes(
                data[pos + 2..pos + 4].try_into().map_err(|_| "CBFP id_len 字段损坏".to_string())?,
            ) as usize;
            pos += 4;
            if pos + id_len + 256 > data.len() {
                return Err("CBFP 记录体截断".to_string());
            }
            let id = String::from_utf8_lossy(&data[pos..pos + id_len]).into_owned();
            pos += id_len;
            let mut bits = [0u64; 32];
            for w in 0..32 {
                let slice = &data[pos + w * 8..pos + (w + 1) * 8];
                bits[w] = u64::from_le_bytes(
                    slice.try_into().map_err(|_| "CBFP 指纹位段损坏".to_string())?,
                );
            }
            pos += 256;
            idx.buckets[pop.min(2048)].push((id, bits, pop as u32));
        }
        Ok(idx)
    }
}

impl Default for FingerprintIndex {
    fn default() -> Self {
        Self::new()
    }
}

/// 计算 Morgan 圆形指纹（默认 radius = 2 即 ECFP4，radius = 3 即 ECFP6）
pub fn compute_morgan_fingerprint(
    graph: &ChemGraph,
    topo: &MolTopology,
    rings: &RingInfo,
    radius: u8,
) -> MorganFingerprint {
    let mut fp = MorganFingerprint::empty(radius);
    let n = topo.n_atoms;
    if n == 0 {
        return fp;
    }

    let mut cur_inv: Vec<u64> = Vec::with_capacity(n);
    for i in 0..n {
        let a = &graph.atoms[i];
        let mut h = 0xcbf29ce484222325u64;
        h = fnv_mix(h, a.atomic_num as u64);
        h = fnv_mix(h, topo.degree[i] as u64);
        h = fnv_mix(h, a.implicit_h as u64);
        h = fnv_mix(h, (a.formal_charge as i64 + 16) as u64);
        h = fnv_mix(h, rings.atom_in_ring[i] as u64);
        h = fnv_mix(h, rings.atom_is_aromatic[i] as u64);
        let hashed = splitmix64(h);
        cur_inv.push(hashed);
        fp.set_bit(hashed as usize);
    }

    let mut next_inv = vec![0u64; n];
    let mut nb_pairs: Vec<(u8, u64)> = Vec::with_capacity(8);

    for r in 1..=radius {
        for i in 0..n {
            nb_pairs.clear();
            for e in topo.neighbors(i) {
                let btype = if rings.bond_is_aromatic[e.bond_idx] {
                    12u8
                } else {
                    e.order
                };
                nb_pairs.push((btype, cur_inv[e.to]));
            }
            nb_pairs.sort_unstable();

            let mut h = splitmix64(cur_inv[i] ^ ((r as u64).wrapping_mul(0x9e3779b97f4a7c15)));
            for &(btype, nh) in &nb_pairs {
                h = fnv_mix(h, btype as u64);
                h = fnv_mix(h, nh);
            }
            let hashed = splitmix64(h);
            next_inv[i] = hashed;
            fp.set_bit(hashed as usize);
        }
        std::mem::swap(&mut cur_inv, &mut next_inv);
    }

    fp
}

pub fn compute_morgan_ecfp4(
    graph: &ChemGraph,
    topo: &MolTopology,
    rings: &RingInfo,
) -> MorganFingerprint {
    compute_morgan_fingerprint(graph, topo, rings, 2)
}

pub fn has_substruct_match(target: &ChemGraph, query: &ChemGraph) -> bool {
    !find_substruct_matches(target, query, 1).is_empty()
}

pub fn find_substruct_matches(
    target: &ChemGraph,
    query: &ChemGraph,
    max_matches: usize,
) -> Vec<Vec<usize>> {
    let qn = query.atoms.len();
    let tn = target.atoms.len();
    if qn == 0 || qn > tn || max_matches == 0 {
        return Vec::new();
    }

    let q_topo = MolTopology::from_graph(query);
    let t_topo = MolTopology::from_graph(target);
    let q_rings = perceive_rings_and_aromaticity(query, &q_topo);
    let t_rings = perceive_rings_and_aromaticity(target, &t_topo);

    let mut candidates: Vec<Vec<usize>> = Vec::with_capacity(qn);
    for qi in 0..qn {
        let qa = &query.atoms[qi];
        let mut cands = Vec::new();
        for ti in 0..tn {
            let ta = &target.atoms[ti];
            if ta.atomic_num != qa.atomic_num {
                continue;
            }
            if qa.formal_charge != 0 && ta.formal_charge != qa.formal_charge {
                continue;
            }
            if t_topo.degree[ti] < q_topo.degree[qi] {
                continue;
            }
            if q_rings.atom_in_ring[qi] && !t_rings.atom_in_ring[ti] {
                continue;
            }
            if q_rings.atom_is_aromatic[qi] && !t_rings.atom_is_aromatic[ti] {
                continue;
            }
            cands.push(ti);
        }
        if cands.is_empty() {
            return Vec::new();
        }
        candidates.push(cands);
    }

    let mut order: Vec<usize> = Vec::with_capacity(qn);
    let mut in_order = vec![false; qn];
    while order.len() < qn {
        let mut best: Option<usize> = None;
        for qi in 0..qn {
            if in_order[qi] {
                continue;
            }
            let connected_to_ordered = q_topo.neighbors(qi).iter().any(|e| in_order[e.to]);
            let score = (
                if order.is_empty() || connected_to_ordered { 0usize } else { 1usize },
                candidates[qi].len(),
                std::cmp::Reverse(q_topo.degree[qi]),
            );
            if let Some(b) = best {
                let b_conn = q_topo.neighbors(b).iter().any(|e| in_order[e.to]);
                let b_score = (
                    if order.is_empty() || b_conn { 0usize } else { 1usize },
                    candidates[b].len(),
                    std::cmp::Reverse(q_topo.degree[b]),
                );
                if score < b_score {
                    best = Some(qi);
                }
            } else {
                best = Some(qi);
            }
        }
        let Some(next) = best else {
            break;
        };
        in_order[next] = true;
        order.push(next);
    }

    let mut back_edges: Vec<Vec<(usize, u8, bool)>> = vec![Vec::new(); qn];
    let mut pos_in_order = vec![0usize; qn];
    for (step, &qi) in order.iter().enumerate() {
        pos_in_order[qi] = step;
    }
    for (step, &qi) in order.iter().enumerate() {
        for e in q_topo.neighbors(qi) {
            if pos_in_order[e.to] < step {
                back_edges[step].push((e.to, e.order, q_rings.bond_is_aromatic[e.bond_idx]));
            }
        }
    }

    let mut q_to_t = vec![usize::MAX; qn];
    let mut t_used = vec![false; tn];
    let mut matches: Vec<Vec<usize>> = Vec::new();

    vf2_backtrack(
        0,
        &order,
        &candidates,
        &back_edges,
        &t_topo,
        &t_rings,
        &mut q_to_t,
        &mut t_used,
        max_matches,
        &mut matches,
    );

    matches
}

#[allow(clippy::too_many_arguments)]
fn vf2_backtrack(
    step: usize,
    order: &[usize],
    candidates: &[Vec<usize>],
    back_edges: &[Vec<(usize, u8, bool)>],
    t_topo: &MolTopology,
    t_rings: &RingInfo,
    q_to_t: &mut [usize],
    t_used: &mut [bool],
    max_matches: usize,
    matches: &mut Vec<Vec<usize>>,
) {
    if matches.len() >= max_matches {
        return;
    }
    if step == order.len() {
        matches.push(q_to_t.to_vec());
        return;
    }

    let qi = order[step];
    let edges_to_check = &back_edges[step];

    if let Some(&(anchor_q, anchor_ord, anchor_arom)) = edges_to_check.first() {
        let anchor_t = q_to_t[anchor_q];
        for te in t_topo.neighbors(anchor_t) {
            let ti = te.to;
            if t_used[ti] {
                continue;
            }
            if !bond_matches(te.order, t_rings.bond_is_aromatic[te.bond_idx], anchor_ord, anchor_arom) {
                continue;
            }
            if candidates[qi].binary_search(&ti).is_err() {
                continue;
            }
            if !check_remaining_edges(ti, &edges_to_check[1..], q_to_t, t_topo, t_rings) {
                continue;
            }
            q_to_t[qi] = ti;
            t_used[ti] = true;
            vf2_backtrack(step + 1, order, candidates, back_edges, t_topo, t_rings, q_to_t, t_used, max_matches, matches);
            t_used[ti] = false;
            q_to_t[qi] = usize::MAX;
            if matches.len() >= max_matches {
                return;
            }
        }
    } else {
        for &ti in &candidates[qi] {
            if t_used[ti] {
                continue;
            }
            q_to_t[qi] = ti;
            t_used[ti] = true;
            vf2_backtrack(step + 1, order, candidates, back_edges, t_topo, t_rings, q_to_t, t_used, max_matches, matches);
            t_used[ti] = false;
            q_to_t[qi] = usize::MAX;
            if matches.len() >= max_matches {
                return;
            }
        }
    }
}

#[inline]
fn bond_matches(t_order: u8, t_arom: bool, q_order: u8, q_arom: bool) -> bool {
    if q_arom {
        t_arom
    } else if t_arom {
        q_order == 1 || q_order == 2
    } else {
        t_order == q_order
    }
}

fn check_remaining_edges(
    ti: usize,
    edges: &[(usize, u8, bool)],
    q_to_t: &[usize],
    t_topo: &MolTopology,
    t_rings: &RingInfo,
) -> bool {
    for &(prev_q, q_ord, q_arom) in edges {
        let prev_t = q_to_t[prev_q];
        let found = t_topo.neighbors(ti).iter().any(|te| {
            te.to == prev_t && bond_matches(te.order, t_rings.bond_is_aromatic[te.bond_idx], q_ord, q_arom)
        });
        if !found {
            return false;
        }
    }
    true
}

#[inline]
fn fnv_mix(h: u64, v: u64) -> u64 {
    (h ^ v).wrapping_mul(0x100000001b3)
}

#[inline]
fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e3779b97f4a7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    x ^ (x >> 31)
}
