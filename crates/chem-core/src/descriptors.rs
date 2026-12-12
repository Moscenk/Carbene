use std::collections::BTreeMap;
use serde::{Deserialize, Serialize};
use crate::elements::{element_by_num, gasteiger_params};
use crate::graph::{ChemGraph, ComputeSource};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GraphSummary {
    pub formula: String,
    pub exact_mass: f64,
    pub mol_weight: f64,
    pub hbd_count: usize,
    pub hba_count: usize,
    pub heavy_atoms: usize,
    pub net_charge: i32,
}

/// 计算 Hill 顺序分子式（有碳时 C 在前、H 次之，其余按字母序）、精确质量与平均分子量
pub fn compute_summary(graph: &ChemGraph) -> GraphSummary {
    let mut counts: BTreeMap<&'static str, usize> = BTreeMap::new();
    let mut exact_mass = 0.0;
    let mut mol_weight = 0.0;
    let mut heavy_atoms = 0usize;
    let mut net_charge = 0i32;

    let h_info = element_by_num(1);

    for atom in &graph.atoms {
        let info = element_by_num(atom.atomic_num);
        *counts.entry(info.symbol).or_insert(0) += 1;
        exact_mass += info.exact_mass;
        mol_weight += info.atomic_weight;
        if atom.atomic_num != 1 {
            heavy_atoms += 1;
        }
        net_charge += atom.formal_charge as i32;

        if atom.implicit_h > 0 {
            let nh = atom.implicit_h as usize;
            *counts.entry("H").or_insert(0) += nh;
            exact_mass += h_info.exact_mass * nh as f64;
            mol_weight += h_info.atomic_weight * nh as f64;
        }
    }

    let mut formula = String::new();
    let push_sym = |buf: &mut String, sym: &str, count: usize| {
        buf.push_str(sym);
        if count > 1 {
            buf.push_str(&count.to_string());
        }
    };

    if let Some(&c_cnt) = counts.get("C") {
        push_sym(&mut formula, "C", c_cnt);
        if let Some(&h_cnt) = counts.get("H") {
            push_sym(&mut formula, "H", h_cnt);
        }
        for (sym, &cnt) in &counts {
            if *sym != "C" && *sym != "H" {
                push_sym(&mut formula, sym, cnt);
            }
        }
    } else {
        for (sym, &cnt) in &counts {
            push_sym(&mut formula, sym, cnt);
        }
    }

    let (hbd_atoms, hba_atoms) = graph.detect_hbd_hba();

    GraphSummary {
        formula,
        exact_mass: (exact_mass * 10000.0).round() / 10000.0,
        mol_weight: (mol_weight * 100.0).round() / 100.0,
        hbd_count: hbd_atoms.len(),
        hba_count: hba_atoms.len(),
        heavy_atoms,
        net_charge,
    }
}

/// 经典 Gasteiger-Marsili 迭代部分电荷计算（6 轮阻尼迭代，纯 Rust 毫秒级）
/// 同时计入显式原子与隐式氢的极化贡献，最终返回每个显式原子的净部分电荷（含其隐式氢或独立原子电荷）。
pub fn compute_gasteiger_charges(graph: &ChemGraph) -> Vec<f64> {
    let n_explicit = graph.atoms.len();
    if n_explicit == 0 {
        return Vec::new();
    }

    // 为显式原子 + 虚拟隐式氢构建完整节点列表
    let mut atomic_nums: Vec<u8> = Vec::with_capacity(n_explicit * 2);
    let mut max_orders: Vec<u8> = Vec::with_capacity(n_explicit * 2);
    let mut charges: Vec<f64> = Vec::with_capacity(n_explicit * 2);
    let mut adj: Vec<Vec<usize>> = Vec::with_capacity(n_explicit * 2);

    let mut id_to_idx = BTreeMap::new();
    for (idx, atom) in graph.atoms.iter().enumerate() {
        id_to_idx.insert(atom.id, idx);
        let max_ord = graph
            .neighbors(atom.id)
            .into_iter()
            .map(|(_, o)| o)
            .max()
            .unwrap_or(1);
        atomic_nums.push(atom.atomic_num);
        max_orders.push(max_ord);
        charges.push(atom.formal_charge as f64);
        adj.push(Vec::new());
    }

    for bond in &graph.bonds {
        if let (Some(&u), Some(&v)) = (id_to_idx.get(&bond.from), id_to_idx.get(&bond.to)) {
            adj[u].push(v);
            adj[v].push(u);
        }
    }

    // 挂载隐式氢虚拟节点，确保 -OH / -NH2 / C-H 极化准确
    for (idx, atom) in graph.atoms.iter().enumerate() {
        for _ in 0..atom.implicit_h {
            let h_idx = atomic_nums.len();
            atomic_nums.push(1);
            max_orders.push(1);
            charges.push(0.0);
            adj.push(vec![idx]);
            adj[idx].push(h_idx);
        }
    }

    let n_total = atomic_nums.len();
    let params: Vec<(f64, f64, f64)> = (0..n_total)
        .map(|i| gasteiger_params(atomic_nums[i], max_orders[i]))
        .collect();

    let mut damp = 1.0_f64;
    for _iter in 0..6 {
        damp *= 0.5;
        let chi: Vec<f64> = (0..n_total)
            .map(|i| {
                let (a, b, c) = params[i];
                let q = charges[i];
                a + b * q + c * q * q
            })
            .collect();

        let mut delta = vec![0.0_f64; n_total];
        for i in 0..n_total {
            for &j in &adj[i] {
                if j <= i {
                    continue;
                }
                let diff = chi[j] - chi[i];
                let denom = if diff > 0.0 {
                    // 电子从 i 流向电负性更高的 j，用 i 的阳离子电负性做分母
                    let (a, b, c) = params[i];
                    if atomic_nums[i] == 1 {
                        20.02
                    } else {
                        (a + b + c).max(1.0)
                    }
                } else {
                    let (a, b, c) = params[j];
                    if atomic_nums[j] == 1 {
                        20.02
                    } else {
                        (a + b + c).max(1.0)
                    }
                };
                let dq = (diff / denom) * damp;
                delta[i] += dq;
                delta[j] -= dq;
            }
        }

        for i in 0..n_total {
            charges[i] += delta[i];
        }
    }

    charges
        .into_iter()
        .take(n_explicit)
        .map(|q| (q * 1000.0).round() / 1000.0)
        .collect()
}

/// 刷新 ChemGraph 的 L1 原子视觉叠加缓存（Gasteiger 电荷 + HBD/HBA + 分级诊断）
pub fn refresh_l1_overlays(graph: &mut ChemGraph) -> GraphSummary {
    let partial_charges = compute_gasteiger_charges(graph);
    let (hbd_atoms, hba_atoms) = graph.detect_hbd_hba();
    let diagnostics = graph.run_valence_diagnostics();

    graph.overlays.partial_charges = partial_charges;
    graph.overlays.charge_source = ComputeSource::GasteigerL1;
    graph.overlays.hbd_atoms = hbd_atoms;
    graph.overlays.hba_atoms = hba_atoms;
    graph.overlays.diagnostics = diagnostics;

    compute_summary(graph)
}
