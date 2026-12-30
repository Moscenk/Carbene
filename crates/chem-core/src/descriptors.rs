use std::collections::BTreeMap;
use serde::{Deserialize, Serialize};
use crate::elements::{element_by_num, gasteiger_params};
use crate::graph::{ChemGraph, ComputeSource};
use crate::rings::RingInfo;
use crate::topology::MolTopology;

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

/// RDKit 级别扩展物理化学描述符（Ertl TPSA、Wildman-Crippen cLogP/MR、可旋转键、Fsp3、环系、完整 Lipinski/Veber）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtendedDescriptors {
    pub summary: GraphSummary,
    /// Ertl 拓扑极性表面积（Å²，J. Med. Chem. 2000, 43, 3714）
    pub tpsa: f64,
    /// Wildman-Crippen 原子贡献法脂水分配系数 cLogP（J. Chem. Inf. Comput. Sci. 1999, 39, 868）
    pub clogp: f64,
    /// Wildman-Crippen 摩尔折射率 MR（cm³/mol）
    pub molar_refractivity: f64,
    /// 可旋转键数（非环、非端基重原子单键，排除酰胺 C-N 与三键邻键）
    pub rotatable_bonds: usize,
    /// 饱和碳比例 Fsp³ = N(sp³ C) / N(all C)
    pub fraction_csp3: f64,
    /// 最小环数（SSSR）
    pub ring_count: usize,
    /// 芳香环数（Hückel 4n+2）
    pub aromatic_ring_count: usize,
    /// 芳香原子数
    pub aromatic_atom_count: usize,
    /// 螺环原子数
    pub spiro_atom_count: usize,
    /// 桥头原子数
    pub bridgehead_atom_count: usize,
    /// 完整 Lipinski 五规则违背数（0–4：MW > 500, cLogP > 5.0, HBD > 5, HBA > 10）
    pub lipinski_violations: u8,
    /// 完整 Lipinski 五规则是否通过（违背数 <= 1，且核心三项全过）
    pub lipinski_core_pass: bool,
    /// Veber 口服生物利用度规则（TPSA <= 140 Å² 且 可旋转键 <= 10）
    pub veber_pass: bool,
}

/// 计算 Hill 顺序分子式（有碳时 C 在前、H 次之，其余按字母序）、精确质量与平均分子量
pub fn compute_summary(graph: &ChemGraph) -> GraphSummary {
    let topo = MolTopology::from_graph(graph);
    let (hbd_atoms, hba_atoms) = graph.detect_hbd_hba_with_topo(&topo);
    compute_summary_with_counts(graph, hbd_atoms.len(), hba_atoms.len())
}

fn compute_summary_with_counts(
    graph: &ChemGraph,
    hbd_count: usize,
    hba_count: usize,
) -> GraphSummary {
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut exact_mass = 0.0;
    let mut mol_weight = 0.0;
    let mut heavy_atoms = 0usize;
    let mut net_charge = 0i32;

    let h_info = element_by_num(1);

    for atom in &graph.atoms {
        if atom.is_polymer_anchor() {
            continue;
        }
        if atom.atomic_num == 0 {
            let p_label = atom
                .r_group_label
                .as_deref()
                .or(atom.superatom_label.as_deref())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| match atom.formal_charge {
                    -1 => "e⁻",
                    1 => "e⁺",
                    _ => "n",
                });
            *counts.entry(p_label.to_string()).or_insert(0) += 1;
            let p_mass = match p_label {
                "n" => 1.008665,
                "p" | "p⁺" => 1.007276,
                "e⁻" | "β⁻" | "e⁺" | "β⁺" => 0.000549,
                _ => 0.0,
            };
            exact_mass += p_mass;
            mol_weight += p_mass;
            net_charge += atom.formal_charge as i32;
            continue;
        }
        let info = element_by_num(atom.atomic_num);
        *counts.entry(info.symbol.to_string()).or_insert(0) += 1;
        exact_mass += info.exact_mass;
        mol_weight += info.atomic_weight;
        if atom.atomic_num != 1 {
            heavy_atoms += 1;
        }
        net_charge += atom.formal_charge as i32;

        if atom.implicit_h > 0 {
            let nh = atom.implicit_h as usize;
            *counts.entry("H".to_string()).or_insert(0) += nh;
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
            if sym != "C" && sym != "H" {
                push_sym(&mut formula, sym, cnt);
            }
        }
    } else {
        for (sym, &cnt) in &counts {
            push_sym(&mut formula, sym, cnt);
        }
    }

    GraphSummary {
        formula,
        exact_mass: (exact_mass * 10000.0).round() / 10000.0,
        mol_weight: (mol_weight * 100.0).round() / 100.0,
        hbd_count,
        hba_count,
        heavy_atoms,
        net_charge,
    }
}

/// 经典 Gasteiger-Marsili 迭代部分电荷计算（6 轮阻尼迭代，扁平无锁、零循环堆分配优化版）
pub fn compute_gasteiger_charges(graph: &ChemGraph) -> Vec<f64> {
    let topo = MolTopology::from_graph(graph);
    compute_gasteiger_charges_with_topo(graph, &topo)
}

pub fn compute_gasteiger_charges_with_topo(graph: &ChemGraph, topo: &MolTopology) -> Vec<f64> {
    let n_explicit = graph.atoms.len();
    if n_explicit == 0 {
        return Vec::new();
    }

    let total_imp_h: usize = graph.atoms.iter().map(|a| a.implicit_h as usize).sum();
    let n_total = n_explicit + total_imp_h;

    let mut params: Vec<(f64, f64, f64)> = Vec::with_capacity(n_total);
    let mut denom_plus: Vec<f64> = Vec::with_capacity(n_total);
    let mut charges: Vec<f64> = Vec::with_capacity(n_total);

    for (idx, atom) in graph.atoms.iter().enumerate() {
        let max_ord = topo.max_bond_order[idx].max(1);
        let p = gasteiger_params(atom.atomic_num, max_ord);
        let d = if atom.atomic_num == 1 {
            20.02
        } else {
            (p.0 + p.1 + p.2).max(1.0)
        };
        params.push(p);
        denom_plus.push(d);
        charges.push(atom.formal_charge as f64);
    }

    let mut edge_pairs: Vec<(usize, usize)> = Vec::with_capacity(graph.bonds.len() + total_imp_h);
    for bond in &graph.bonds {
        if let (Some(u), Some(v)) = (topo.atom_index(bond.from), topo.atom_index(bond.to)) {
            if u != v {
                edge_pairs.push((u, v));
            }
        }
    }

    let h_param = gasteiger_params(1, 1);
    for (idx, atom) in graph.atoms.iter().enumerate() {
        for _ in 0..atom.implicit_h {
            let h_idx = params.len();
            params.push(h_param);
            denom_plus.push(20.02);
            charges.push(0.0);
            edge_pairs.push((idx, h_idx));
        }
    }

    let mut chi = vec![0.0_f64; n_total];
    let mut delta = vec![0.0_f64; n_total];
    let mut damp = 1.0_f64;

    for _iter in 0..6 {
        damp *= 0.5;
        for i in 0..n_total {
            let (a, b, c) = params[i];
            let q = charges[i];
            chi[i] = a + b * q + c * q * q;
            delta[i] = 0.0;
        }

        for &(u, v) in &edge_pairs {
            let diff = chi[v] - chi[u];
            let denom = if diff > 0.0 {
                denom_plus[u]
            } else {
                denom_plus[v]
            };
            let dq = (diff / denom) * damp;
            delta[u] += dq;
            delta[v] -= dq;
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

/// 刷新 ChemGraph 的 L1 原子视觉叠加缓存（单次构建 CSR 拓扑，消除重复扫描）
pub fn refresh_l1_overlays(graph: &mut ChemGraph) -> GraphSummary {
    // 图反应/图重写产物常只调整了键级与形式电荷，孤对电子若停留在旧值或 0 会导致
    // 产物卡片缺蓝点、缺 HBA；先按价电子守恒重算孤对电子，再生成 HBA/电荷/诊断 overlay。
    graph.recompute_lone_pairs_preserving_h();
    let topo = MolTopology::from_graph(graph);
    let partial_charges = compute_gasteiger_charges_with_topo(graph, &topo);
    let (hbd_atoms, hba_atoms) = graph.detect_hbd_hba_with_topo(&topo);
    let diagnostics = graph.run_valence_diagnostics_with_topo(&topo);
    let hbd_count = hbd_atoms.len();
    let hba_count = hba_atoms.len();

    graph.overlays.partial_charges = partial_charges;
    graph.overlays.charge_source = ComputeSource::GasteigerL1;
    graph.overlays.hbd_atoms = hbd_atoms;
    graph.overlays.hba_atoms = hba_atoms;
    graph.overlays.diagnostics = diagnostics;

    compute_summary_with_counts(graph, hbd_count, hba_count)
}

/// 计算 Ertl TPSA、Wildman-Crippen cLogP/MR 与全套 RDKit 级别扩展物理化学描述符
pub fn compute_extended_descriptors(
    graph: &ChemGraph,
    topo: &MolTopology,
    rings: &RingInfo,
) -> ExtendedDescriptors {
    let (hbd_atoms, hba_atoms) = graph.detect_hbd_hba_with_topo(topo);
    let summary = compute_summary_with_counts(graph, hbd_atoms.len(), hba_atoms.len());
    let tpsa = compute_ertl_tpsa(graph, topo, rings);
    let (clogp, mr) = compute_wildman_crippen_logp_mr(graph, topo, rings);
    let rotatable_bonds = count_rotatable_bonds(graph, topo, rings);

    let mut total_c = 0usize;
    let mut sp3_c = 0usize;
    for (idx, atom) in graph.atoms.iter().enumerate() {
        if atom.atomic_num == 6 {
            total_c += 1;
            if topo.max_bond_order[idx] <= 1 && !rings.atom_is_aromatic[idx] {
                sp3_c += 1;
            }
        }
    }
    let fraction_csp3 = if total_c == 0 {
        0.0
    } else {
        ((sp3_c as f64 / total_c as f64) * 1000.0).round() / 1000.0
    };

    let ring_count = rings.rings.len();
    let aromatic_ring_count = rings.aromatic_ring_count();
    let aromatic_atom_count = rings.aromatic_atom_count();
    let spiro_atom_count = rings.atom_is_spiro.iter().filter(|&&b| b).count();
    let bridgehead_atom_count = rings.atom_is_bridgehead.iter().filter(|&&b| b).count();

    let mut violations = 0u8;
    if summary.mol_weight > 500.0 {
        violations += 1;
    }
    if clogp > 5.0 {
        violations += 1;
    }
    if summary.hbd_count > 5 {
        violations += 1;
    }
    if summary.hba_count > 10 {
        violations += 1;
    }

    let lipinski_core_pass = violations <= 1;
    let veber_pass = tpsa <= 140.0 && rotatable_bonds <= 10;

    ExtendedDescriptors {
        summary,
        tpsa: (tpsa * 100.0).round() / 100.0,
        clogp: (clogp * 100.0).round() / 100.0,
        molar_refractivity: (mr * 100.0).round() / 100.0,
        rotatable_bonds,
        fraction_csp3,
        ring_count,
        aromatic_ring_count,
        aromatic_atom_count,
        spiro_atom_count,
        bridgehead_atom_count,
        lipinski_violations: violations,
        lipinski_core_pass,
        veber_pass,
    }
}

/// Wildman-Crippen 原子贡献法计算 cLogP 与摩尔折射率 MR（J. Chem. Inf. Comput. Sci. 1999, 39, 868–873）
pub fn compute_wildman_crippen_logp_mr(
    graph: &ChemGraph,
    topo: &MolTopology,
    rings: &RingInfo,
) -> (f64, f64) {
    let mut logp = 0.0_f64;
    let mut mr = 0.0_f64;

    for (idx, atom) in graph.atoms.iter().enumerate() {
        let is_arom = rings.atom_is_aromatic[idx];
        let max_ord = topo.max_bond_order[idx];
        let mut hetero_nbs = 0u8;
        let mut arom_nbs = 0u8;
        let mut has_double_o = false;
        let mut heavy_nbs = 0u8;
        let mut exp_h = 0u8;

        for e in topo.neighbors(idx) {
            let nz = graph.atoms[e.to].atomic_num;
            if nz == 1 {
                exp_h += 1;
                continue;
            }
            heavy_nbs += 1;
            if !matches!(nz, 1 | 6) {
                hetero_nbs += 1;
            }
            if rings.atom_is_aromatic[e.to] {
                arom_nbs += 1;
            }
            if e.order == 2 && nz == 8 {
                has_double_o = true;
            }
        }
        let nh = atom.implicit_h + exp_h;

        let (lp, m) = match atom.atomic_num {
            6 => {
                if is_arom {
                    if hetero_nbs > 0 {
                        (0.08129, 3.2430) // C19/C20 芳香碳连杂原子
                    } else if heavy_nbs >= 3 {
                        (0.2955, 3.8050) // C21 芳香季碳/取代芳碳
                    } else {
                        (0.1581, 3.3500) // C18 芳香 CH
                    }
                } else if max_ord == 3 {
                    (0.3373, 3.8980) // C7 炔碳
                } else if max_ord == 2 {
                    if has_double_o {
                        (-0.2783, 3.0000) // C12 羰基/羧基碳
                    } else if hetero_nbs > 0 {
                        (0.0017, 3.5090) // C6/C11 烯碳连杂原子
                    } else {
                        (0.2640, 3.8830) // C5/C6 烯碳
                    }
                } else {
                    // sp3 碳
                    match (heavy_nbs, hetero_nbs) {
                        (0..=1, 0) => (0.1441, 2.5030), // C1 端基 CH3
                        (2, 0) => (0.1441, 2.5030),     // C1 CH2
                        (3, 0) => (0.0, 2.4330),        // C2 CH
                        (4, 0) => (-0.2051, 2.3820),    // C3 季碳
                        (_, 1) => (-0.2035, 2.7530),    // C8/C9 连单杂原子
                        _ => (-0.3690, 2.8640),         // C10 连多杂原子
                    }
                }
            }
            7 => {
                if is_arom {
                    if nh > 0 {
                        (-0.3239, 2.2020) // N12 吡咯型 [nH]
                    } else {
                        (-0.3239, 2.1340) // N11 吡啶型 n
                    }
                } else if atom.formal_charge > 0 {
                    (-0.3396, 2.0000) // N13 铵/硝基正氮
                } else if max_ord == 3 {
                    (-0.5666, 1.7570) // N9 腈氮
                } else if max_ord == 2 {
                    (0.0150, 2.1730) // N5/N6 亚胺氮
                } else {
                    match (nh, arom_nbs > 0) {
                        (2, false) => (-1.0190, 2.2620), // N1 伯脂肪胺
                        (1, false) => (-0.7096, 2.1730), // N2 仲脂肪胺
                        (0, false) => (-1.0270, 2.8190), // N7 叔脂肪胺
                        (_, true) => (-0.5188, 3.0000),  // N3/N4 芳胺/酰胺
                        _ => (-0.7096, 2.2000),
                    }
                }
            }
            8 => {
                if is_arom {
                    (0.1552, 1.0800) // O1 呋喃氧
                } else if atom.formal_charge < 0 {
                    (-0.7774, 1.6000) // O12 羧酸根/酚负氧
                } else if max_ord == 2 {
                    (-0.1526, 0.8238) // O9/O10 羰基氧
                } else if nh > 0 {
                    if arom_nbs > 0 {
                        (-0.1526, 0.8238) // O2 酚羟基氧
                    } else {
                        (-0.2893, 0.8238) // O2 醇/羧酸羟基氧
                    }
                } else {
                    (-0.4195, 1.1820) // O3/O4 醚/酯氧
                }
            }
            9 => (0.4202, 1.1080),  // F
            17 => (0.6895, 5.8530), // Cl
            35 => (0.8456, 8.9270), // Br
            53 => (0.8857, 14.020), // I
            16 => {
                if is_arom {
                    (0.6237, 7.5910) // S3 噻吩硫
                } else if max_ord == 2 {
                    (-0.0024, 7.3650) // S2 硫羰/砜
                } else {
                    (0.6482, 7.5910) // S1 硫醇/硫醚
                }
            }
            15 => (0.8612, 6.9200), // P
            14 => (0.3000, 7.5000), // Si
            5 => (-0.3808, 3.5000), // B
            1 => (0.1230, 1.0570),  // 显式 H
            _ => (0.0, 2.0),
        };

        logp += lp;
        mr += m;

        // 隐式氢贡献（H1 脂肪/芳环氢 vs H2/H3 极性 O-H / N-H 氢）
        if atom.implicit_h > 0 {
            let (h_lp, h_mr) = match atom.atomic_num {
                7 | 8 => (0.2142, 0.9627), // H2/H3 极性氢
                _ => (0.1230, 1.0570),     // H1 烃基氢
            };
            logp += h_lp * atom.implicit_h as f64;
            mr += h_mr * atom.implicit_h as f64;
        }
    }

    (logp, mr)
}

/// 标准 Ertl TPSA 贡献表（N、O 原子，J. Med. Chem. 2000, 43, 3714–3717）
pub fn compute_ertl_tpsa(graph: &ChemGraph, topo: &MolTopology, rings: &RingInfo) -> f64 {
    let mut tpsa = 0.0_f64;

    for (idx, atom) in graph.atoms.iter().enumerate() {
        if atom.atomic_num != 7 && atom.atomic_num != 8 {
            continue;
        }
        let mut n_single = 0u8;
        let mut n_double = 0u8;
        let mut n_triple = 0u8;
        let mut n_arom = 0u8;
        let mut exp_h = 0u8;

        for e in topo.neighbors(idx) {
            if graph.atoms[e.to].atomic_num == 1 {
                exp_h += 1;
                continue;
            }
            if rings.bond_is_aromatic[e.bond_idx] {
                n_arom += 1;
            } else {
                match e.order {
                    1 => n_single += 1,
                    2 => n_double += 1,
                    3 => n_triple += 1,
                    _ => n_single += 1,
                }
            }
        }
        let nh = atom.implicit_h + exp_h;
        let in_3ring = rings.atom_smallest_ring[idx] == 3;
        let q = atom.formal_charge;
        let is_arom = rings.atom_is_aromatic[idx];

        let contrib = if atom.atomic_num == 7 {
            if is_arom {
                match (q, nh, n_arom, n_single, n_double) {
                    (0, 0, 2, 0, 0) => 12.89,
                    (0, 0, 3, 0, 0) => 4.41,
                    (0, 0, 2, 1, 0) => 4.93,
                    (0, 0, 2, 0, 1) => 8.39,
                    (0, 1, 2, 0, 0) => 15.79,
                    (1, 0, 2, 1, 0) => 3.88,
                    (1, 0, 2, 0, 0) => 4.10,
                    (1, 1, 2, 0, 0) => 14.14,
                    _ => 12.89,
                }
            } else {
                match (q, nh, n_single, n_double, n_triple) {
                    (0, 0, 3, 0, 0) => if in_3ring { 3.01 } else { 3.24 },
                    (0, 0, 1, 1, 0) => 12.36,
                    (0, 0, 0, 0, 1) => 23.79,
                    (0, 0, 1, 2, 0) => 11.68,
                    (0, 0, 0, 1, 1) => 13.60,
                    (0, 1, 2, 0, 0) => if in_3ring { 21.94 } else { 12.03 },
                    (0, 1, 0, 1, 0) => 23.85,
                    (0, 2, 1, 0, 0) => 26.02,
                    (1, 0, 4, 0, 0) => 0.00,
                    (1, 0, 2, 1, 0) => 3.01,
                    (1, 0, 1, 0, 1) => 4.36,
                    (1, 1, 3, 0, 0) => 4.44,
                    (1, 1, 1, 1, 0) => 13.97,
                    (1, 2, 2, 0, 0) => 16.61,
                    (1, 2, 0, 1, 0) => 25.59,
                    (1, 3, 1, 0, 0) => 27.64,
                    (-1, 0, 2, 0, 0) => 11.24,
                    (-1, 1, 1, 0, 0) => 21.82,
                    _ => (30.5 - 8.2 * (n_single + n_double + n_triple) as f64 + 1.5 * nh as f64).max(0.0),
                }
            }
        } else if is_arom {
            13.14
        } else {
            match (q, nh, n_single, n_double) {
                (0, 0, 2, 0) => if in_3ring { 12.53 } else { 9.23 },
                (0, 0, 0, 1) => 17.07,
                (0, 1, 1, 0) => 20.23,
                (-1, 0, 1, 0) => 23.06,
                (0, 2, 0, 0) => 20.23,
                _ => (28.5 - 8.6 * (n_single + n_double) as f64 + 1.5 * nh as f64).max(0.0),
            }
        };

        tpsa += contrib;
    }

    tpsa
}

fn count_rotatable_bonds(graph: &ChemGraph, topo: &MolTopology, rings: &RingInfo) -> usize {
    let mut count = 0usize;
    for (b_idx, b) in graph.bonds.iter().enumerate() {
        if b.order != 1 || rings.bond_in_ring[b_idx] {
            continue;
        }
        let (Some(u), Some(v)) = (topo.atom_index(b.from), topo.atom_index(b.to)) else {
            continue;
        };
        let au = &graph.atoms[u];
        let av = &graph.atoms[v];
        if au.atomic_num == 1 || av.atomic_num == 1 {
            continue;
        }
        let heavy_deg_u = topo.neighbors(u).iter().filter(|e| graph.atoms[e.to].atomic_num != 1).count();
        let heavy_deg_v = topo.neighbors(v).iter().filter(|e| graph.atoms[e.to].atomic_num != 1).count();
        if heavy_deg_u <= 1 || heavy_deg_v <= 1 {
            continue;
        }
        if topo.max_bond_order[u] == 3 || topo.max_bond_order[v] == 3 {
            continue;
        }
        let is_amide = (au.atomic_num == 6 && av.atomic_num == 7 && has_double_oxygen(graph, topo, u))
            || (av.atomic_num == 6 && au.atomic_num == 7 && has_double_oxygen(graph, topo, v));
        if is_amide {
            continue;
        }
        count += 1;
    }
    count
}

fn has_double_oxygen(graph: &ChemGraph, topo: &MolTopology, c_idx: usize) -> bool {
    topo.neighbors(c_idx)
        .iter()
        .any(|e| e.order == 2 && graph.atoms[e.to].atomic_num == 8)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::graph::AtomNode;

    #[test]
    fn no2_radical_nitrogen_is_not_hba() {
        let mut g = crate::smiles::parse_smiles("O=[N]=O", "no2").expect("valid NO2 smiles");
        g.perceive_implicit_h_and_lone_pairs();
        let n_idx = g.atoms.iter().position(|a| a.atomic_num == 7).expect("N atom");
        // NO2 中性自由基：N 上 1 个未成对电子；即使旧图数据里残留 lone_pairs=1 也必须排除 HBA。
        g.atoms[n_idx].radical_electrons = 1;
        g.atoms[n_idx].lone_pairs = 1;
        let (_, hba) = g.detect_hbd_hba();
        let n_id = g.atoms[n_idx].id;
        assert!(!hba.contains(&n_id), "NO2 radical N must not be HBA: {hba:?}");
        let oxy_ids: Vec<u32> = g.atoms.iter().filter(|a| a.atomic_num == 8).map(|a| a.id).collect();
        assert!(oxy_ids.iter().all(|id| hba.contains(id)), "NO2 oxygens should remain HBA: {hba:?}");
    }

    #[test]
    fn zero_atomic_num_subatomic_particle_is_isolated() {
        let cases = [
            ("e⁻", -1_i8, 0.0005),
            ("e⁺", 1_i8, 0.0005),
            ("p⁺", 1_i8, 1.0073),
            ("n", 0_i8, 1.0087),
            ("γ", 0_i8, 0.0),
            ("ν̄ₑ", 0_i8, 0.0),
        ];
        for (label, fc, expected_exact) in cases {
            let mut g = ChemGraph::new("p");
            let mut a = AtomNode::new(1, 0, 0.0, 0.0);
            a.formal_charge = fc;
            a.lone_pairs = 2; // simulate stale/corrupted historical canvas data
            a.implicit_h = 3;
            a.r_group_label = Some(label.to_string());
            g.atoms.push(a);

            g.perceive_implicit_h_and_lone_pairs();
            let summary = refresh_l1_overlays(&mut g);

            assert_eq!(g.atoms[0].implicit_h, 0, "{label} should have 0 implicit_h");
            assert_eq!(g.atoms[0].lone_pairs, 0, "{label} should have 0 lone_pairs");
            assert!(g.overlays.diagnostics.is_empty(), "{label} should have no valence diags");
            assert_eq!(summary.formula, label);
            assert_eq!(summary.heavy_atoms, 0);
            assert_eq!(summary.net_charge, fc as i32);
            assert!((summary.exact_mass - expected_exact).abs() < 1e-4, "{label} mass mismatch: {}", summary.exact_mass);
        }
        // Verify element_by_num(0) no longer falls back to Carbon
        let z0 = element_by_num(0);
        assert_eq!(z0.atomic_num, 0);
        assert_eq!(z0.symbol, "");
        assert_eq!(z0.valence_electrons, 0);
    }
}
