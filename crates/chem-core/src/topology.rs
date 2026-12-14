//! 扁平 CSR（Compressed Sparse Row）分子拓扑视图
//! 单次 O(V + E) 扫描构建，消除 graph.rs / descriptors.rs 中的 O(V·E) 嵌套遍历与逐原子堆分配。

use std::collections::HashMap;
use crate::graph::ChemGraph;

#[derive(Debug, Clone, Copy)]
pub struct AdjEdge {
    pub to: usize,
    pub bond_idx: usize,
    pub order: u8,
}

#[derive(Debug, Clone)]
pub struct MolTopology {
    pub n_atoms: usize,
    pub offsets: Vec<usize>,
    pub edges: Vec<AdjEdge>,
    pub bond_order_sum: Vec<u8>,
    pub max_bond_order: Vec<u8>,
    pub degree: Vec<u8>,
    /// 快速 ID -> 索引映射：若原子 ID 稠密且最大值较小则直接数组 O(1) 查表，否则退化为 HashMap
    dense_id_to_idx: Option<Vec<u32>>,
    sparse_id_to_idx: HashMap<u32, usize>,
}

const MISSING: u32 = u32::MAX;

impl MolTopology {
    pub fn from_graph(graph: &ChemGraph) -> Self {
        let n = graph.atoms.len();
        let m = graph.bonds.len();

        let max_id = graph.atoms.iter().map(|a| a.id).max().unwrap_or(0) as usize;
        let (dense_id_to_idx, sparse_id_to_idx) = if n > 0 && max_id <= (n * 4).max(256) && max_id <= 65_536 {
            let mut tbl = vec![MISSING; max_id + 1];
            for (idx, a) in graph.atoms.iter().enumerate() {
                tbl[a.id as usize] = idx as u32;
            }
            (Some(tbl), HashMap::new())
        } else {
            let mut map = HashMap::with_capacity(n);
            for (idx, a) in graph.atoms.iter().enumerate() {
                map.insert(a.id, idx);
            }
            (None, map)
        };

        let lookup = |id: u32| -> Option<usize> {
            if let Some(ref tbl) = dense_id_to_idx {
                let idx = *tbl.get(id as usize)?;
                if idx == MISSING {
                    None
                } else {
                    Some(idx as usize)
                }
            } else {
                sparse_id_to_idx.get(&id).copied()
            }
        };

        let mut degree = vec![0u8; n];
        let mut bond_order_sum = vec![0u8; n];
        let mut max_bond_order = vec![0u8; n];

        let mut resolved_bonds: Vec<(usize, usize, usize, u8)> = Vec::with_capacity(m);
        for (b_idx, b) in graph.bonds.iter().enumerate() {
            if let (Some(u), Some(v)) = (lookup(b.from), lookup(b.to)) {
                if u == v {
                    continue;
                }
                degree[u] = degree[u].saturating_add(1);
                degree[v] = degree[v].saturating_add(1);
                bond_order_sum[u] = bond_order_sum[u].saturating_add(b.order);
                bond_order_sum[v] = bond_order_sum[v].saturating_add(b.order);
                if b.order > max_bond_order[u] {
                    max_bond_order[u] = b.order;
                }
                if b.order > max_bond_order[v] {
                    max_bond_order[v] = b.order;
                }
                resolved_bonds.push((u, v, b_idx, b.order));
            }
        }

        let mut offsets = vec![0usize; n + 1];
        for i in 0..n {
            offsets[i + 1] = offsets[i] + degree[i] as usize;
        }
        let total_half_edges = offsets[n];
        let mut edges = vec![
            AdjEdge {
                to: 0,
                bond_idx: 0,
                order: 0,
            };
            total_half_edges
        ];
        let mut cursor = offsets[..n].to_vec();

        for (u, v, b_idx, order) in resolved_bonds {
            let pu = cursor[u];
            edges[pu] = AdjEdge {
                to: v,
                bond_idx: b_idx,
                order,
            };
            cursor[u] += 1;

            let pv = cursor[v];
            edges[pv] = AdjEdge {
                to: u,
                bond_idx: b_idx,
                order,
            };
            cursor[v] += 1;
        }

        Self {
            n_atoms: n,
            offsets,
            edges,
            bond_order_sum,
            max_bond_order,
            degree,
            dense_id_to_idx,
            sparse_id_to_idx,
        }
    }

    #[inline]
    pub fn atom_index(&self, atom_id: u32) -> Option<usize> {
        if let Some(ref tbl) = self.dense_id_to_idx {
            let idx = *tbl.get(atom_id as usize)?;
            if idx == MISSING {
                None
            } else {
                Some(idx as usize)
            }
        } else {
            self.sparse_id_to_idx.get(&atom_id).copied()
        }
    }

    #[inline]
    pub fn neighbors(&self, idx: usize) -> &[AdjEdge] {
        &self.edges[self.offsets[idx]..self.offsets[idx + 1]]
    }
}
