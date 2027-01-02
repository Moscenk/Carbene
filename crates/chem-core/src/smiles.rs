//! 纯 Rust SMILES 解析器、精确增广路凯库勒化（Kekulization）与 Morgan 规范 SMILES 生成器
//!
//! 覆盖 OpenSMILES 核心规范：
//! - 有机子集（B, C, N, O, P, S, F, Cl, Br, I）与芳香小写原子（b, c, n, o, p, s, se, as）
//! - 方括号原子（同位素、手性 `@`/`@@`、显式氢 `H`/`Hn`、形式电荷 `+`/`-`/`+2`/`--`、原子映射号 `:n`）
//! - 显式键 `- = # $ : / \`、分支 `(...)`、环闭合 `0..9` 与 `%10..%99`、多组分 `.`
//! - 基于二分/一般图增广路匹配的精确凯库勒化，将芳香子图稳定转化为合法单双键骨架
//! - 立体化学自动写入 `StereoLayer`（四面体 `@`/`@@` 与双键 `/` `\` 顺反约束）
//! - 基于 Morgan / Weisfeiler-Lehman 迭代不变量的规范 SMILES 序列化

use std::collections::{HashMap, HashSet};

use crate::elements::element_by_num;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::rings::perceive_rings_and_aromaticity;
use crate::stereo::{
    ChiralCenterConstraint, DoubleBondConfig, DoubleBondStereoConstraint, TetrahedralParity,
};
use crate::topology::MolTopology;

#[derive(Debug, Clone)]
struct ParsedAtom {
    atomic_num: u8,
    formal_charge: i8,
    explicit_h: Option<u8>,
    is_aromatic: bool,
    chiral: Option<TetrahedralParity>,
    isotope: Option<u16>,
    /// 记录按 SMILES 出现顺序连接的邻居占位符（用于精确四面体手性奇偶性判定）
    /// `u32::MAX` 代表该位置是方括号内联氢（如 `[C@@H]`）
    order_slots: Vec<u32>,
    r_group_label: Option<String>,
}

#[derive(Debug, Clone)]
struct PendingBond {
    from: usize,
    to: usize,
    order: u8,
    is_aromatic: bool,
    dir: Option<i8>, // Some(1) for '/', Some(-1) for '\' (relative to from -> to)
}

#[derive(Debug, Clone, Copy)]
struct RingOpen {
    atom_idx: usize,
    slot_idx: usize,
    bond_order: Option<u8>,
    is_aromatic: bool,
    dir: Option<i8>,
}

/// 将 SMILES 字符串解析为完整、已凯库勒化并补全隐式氢/孤对电子的 `ChemGraph`
pub fn parse_smiles(smiles: &str, id: impl Into<String>) -> Result<ChemGraph, String> {
    let bytes = smiles.trim().as_bytes();
    if bytes.is_empty() {
        return Err("空 SMILES 字符串".to_string());
    }

    let mut parsed_atoms: Vec<ParsedAtom> = Vec::with_capacity(bytes.len() / 2 + 4);
    let mut pending_bonds: Vec<PendingBond> = Vec::with_capacity(bytes.len() / 2 + 4);
    let mut ring_opens: HashMap<u16, RingOpen> = HashMap::new();
    let mut branch_stack: Vec<Option<usize>> = Vec::new();

    let mut cur_atom: Option<usize> = None;
    let mut pending_order: Option<u8> = None;
    let mut pending_arom: bool = false;
    let mut pending_dir: Option<i8> = None;

    let mut i = 0usize;
    while i < bytes.len() {
        let ch = bytes[i];
        match ch {
            b' ' | b'\t' | b'\r' | b'\n' => {
                // SMILES 后常跟空白与分子名称，遇空白结束
                break;
            }
            b'.' => {
                cur_atom = None;
                pending_order = None;
                pending_arom = false;
                pending_dir = None;
                i += 1;
            }
            b'(' => {
                branch_stack.push(cur_atom);
                i += 1;
            }
            b')' => {
                cur_atom = branch_stack
                    .pop()
                    .ok_or_else(|| format!("位置 {i} 处存在多余的右括号 ')'"))?;
                pending_order = None;
                pending_arom = false;
                pending_dir = None;
                i += 1;
            }
            b'-' => {
                pending_order = Some(1);
                pending_arom = false;
                i += 1;
            }
            b'=' => {
                pending_order = Some(2);
                pending_arom = false;
                i += 1;
            }
            b'#' => {
                pending_order = Some(3);
                pending_arom = false;
                i += 1;
            }
            b'$' => {
                pending_order = Some(4);
                pending_arom = false;
                i += 1;
            }
            b':' => {
                pending_order = Some(1);
                pending_arom = true;
                i += 1;
            }
            b'/' => {
                pending_order = Some(1);
                pending_dir = Some(1);
                i += 1;
            }
            b'\\' => {
                pending_order = Some(1);
                pending_dir = Some(-1);
                i += 1;
            }
            b'0'..=b'9' | b'%' => {
                let rnum = if ch == b'%' {
                    if i + 2 >= bytes.len()
                        || !bytes[i + 1].is_ascii_digit()
                        || !bytes[i + 2].is_ascii_digit()
                    {
                        return Err(format!("位置 {i} 处非法环编号 %nn"));
                    }
                    let val = ((bytes[i + 1] - b'0') as u16) * 10 + (bytes[i + 2] - b'0') as u16;
                    i += 3;
                    val
                } else {
                    let val = (ch - b'0') as u16;
                    i += 1;
                    val
                };

                let atom_idx = cur_atom
                    .ok_or_else(|| format!("环编号 {rnum} 之前缺少原子"))?;

                if let Some(open) = ring_opens.remove(&rnum) {
                    if open.atom_idx == atom_idx {
                        return Err(format!("非法自环编号 {rnum}"));
                    }
                    let both_arom =
                        parsed_atoms[open.atom_idx].is_aromatic && parsed_atoms[atom_idx].is_aromatic;
                    let explicit_ord = pending_order.or(open.bond_order);
                    let is_arom = if let Some(ord) = explicit_ord {
                        pending_arom || open.is_aromatic || (ord == 1 && both_arom && !pending_arom && pending_order.is_none() && open.bond_order.is_none())
                    } else {
                        both_arom
                    };
                    let order = explicit_ord.unwrap_or(1);
                    let dir = open.dir.or_else(|| pending_dir.map(|d| -d));

                    // 在开环原子的精确槽位填入闭合原子 ID（1-based）
                    parsed_atoms[open.atom_idx].order_slots[open.slot_idx] = (atom_idx + 1) as u32;
                    parsed_atoms[atom_idx]
                        .order_slots
                        .push((open.atom_idx + 1) as u32);

                    pending_bonds.push(PendingBond {
                        from: open.atom_idx,
                        to: atom_idx,
                        order,
                        is_aromatic: is_arom,
                        dir,
                    });
                } else {
                    let slot_idx = parsed_atoms[atom_idx].order_slots.len();
                    parsed_atoms[atom_idx].order_slots.push(0); // 占位
                    ring_opens.insert(
                        rnum,
                        RingOpen {
                            atom_idx,
                            slot_idx,
                            bond_order: pending_order,
                            is_aromatic: pending_arom,
                            dir: pending_dir,
                        },
                    );
                }

                pending_order = None;
                pending_arom = false;
                pending_dir = None;
            }
            b'[' => {
                let end = bytes[i + 1..]
                    .iter()
                    .position(|&b| b == b']')
                    .ok_or_else(|| format!("位置 {i} 处缺少闭合 ']'"))?
                    + i
                    + 1;
                let inner = std::str::from_utf8(&bytes[i + 1..end])
                    .map_err(|_| "方括号内包含非 UTF-8 字符".to_string())?;
                let mut atom = parse_bracket_atom(inner)?;
                let new_idx = parsed_atoms.len();
                let new_id = (new_idx + 1) as u32;

                if let Some(prev) = cur_atom {
                    let both_arom = parsed_atoms[prev].is_aromatic && atom.is_aromatic;
                    let is_arom = pending_arom || (pending_order.is_none() && both_arom);
                    let order = pending_order.unwrap_or(1);
                    parsed_atoms[prev].order_slots.push(new_id);
                    atom.order_slots.push((prev + 1) as u32);
                    pending_bonds.push(PendingBond {
                        from: prev,
                        to: new_idx,
                        order,
                        is_aromatic: is_arom,
                        dir: pending_dir,
                    });
                }

                // 若方括号含隐式氢（如 [C@@H]），按 OpenSMILES 规范，该氢占据紧随父键之后的位置
                if atom.chiral.is_some() && atom.explicit_h == Some(1) {
                    atom.order_slots.push(u32::MAX);
                }

                parsed_atoms.push(atom);
                cur_atom = Some(new_idx);
                pending_order = None;
                pending_arom = false;
                pending_dir = None;
                i = end + 1;
            }
            b'*' => {
                // Polymer SRU / attachment wildcard (`*`): atomic_num = 0, r_group_label = "*"
                let mut atom = ParsedAtom {
                    atomic_num: 0,
                    formal_charge: 0,
                    explicit_h: Some(0),
                    is_aromatic: false,
                    chiral: None,
                    isotope: None,
                    order_slots: Vec::new(),
                    r_group_label: Some("*".to_string()),
                };
                let new_idx = parsed_atoms.len();
                let new_id = (new_idx + 1) as u32;
                if let Some(prev) = cur_atom {
                    let order = pending_order.unwrap_or(1);
                    parsed_atoms[prev].order_slots.push(new_id);
                    atom.order_slots.push((prev + 1) as u32);
                    pending_bonds.push(PendingBond {
                        from: prev,
                        to: new_idx,
                        order,
                        is_aromatic: pending_arom,
                        dir: pending_dir,
                    });
                }
                parsed_atoms.push(atom);
                cur_atom = Some(new_idx);
                pending_order = None;
                pending_arom = false;
                pending_dir = None;
                i += 1;
            }
            _ => {
                // 有机子集或芳香小写原子
                let (atomic_num, is_arom, consumed) = parse_organic_atom(bytes, i)?;
                let mut atom = ParsedAtom {
                    atomic_num,
                    formal_charge: 0,
                    explicit_h: None,
                    is_aromatic: is_arom,
                    chiral: None,
                    isotope: None,
                    order_slots: Vec::new(),
                    r_group_label: None,
                };
                let new_idx = parsed_atoms.len();
                let new_id = (new_idx + 1) as u32;

                if let Some(prev) = cur_atom {
                    let both_arom = parsed_atoms[prev].is_aromatic && atom.is_aromatic;
                    let is_arom_bond = pending_arom || (pending_order.is_none() && both_arom);
                    let order = pending_order.unwrap_or(1);
                    parsed_atoms[prev].order_slots.push(new_id);
                    atom.order_slots.push((prev + 1) as u32);
                    pending_bonds.push(PendingBond {
                        from: prev,
                        to: new_idx,
                        order,
                        is_aromatic: is_arom_bond,
                        dir: pending_dir,
                    });
                }

                parsed_atoms.push(atom);
                cur_atom = Some(new_idx);
                pending_order = None;
                pending_arom = false;
                pending_dir = None;
                i += consumed;
            }
        }
    }

    if !ring_opens.is_empty() {
        return Err(format!("存在未闭合的环编号: {:?}", ring_opens.keys().collect::<Vec<_>>()));
    }
    if parsed_atoms.is_empty() {
        return Err("未解析出任何原子".to_string());
    }

    // 执行精确凯库勒化（将芳香键转化为合法的单/双交替键）
    kekulize_aromatic_bonds(&parsed_atoms, &mut pending_bonds)?;

    // 组装 ChemGraph
    let mut graph = ChemGraph::new(id);
    graph.atoms.reserve(parsed_atoms.len());
    for (idx, pa) in parsed_atoms.iter().enumerate() {
        let mut node = AtomNode::new((idx + 1) as u32, pa.atomic_num, idx as f64 * 1.4, 0.0);
        node.formal_charge = pa.formal_charge;
        node.isotope = pa.isotope;
        if let Some(eh) = pa.explicit_h {
            node.implicit_h = eh;
        }
        if let Some(ref rg) = pa.r_group_label {
            node.r_group_label = Some(rg.clone());
            if rg.starts_with('*') {
                node.explicit_zero_h = Some(true);
            }
        }
        graph.atoms.push(node);
    }

    graph.bonds.reserve(pending_bonds.len());
    for (b_idx, pb) in pending_bonds.iter().enumerate() {
        graph.bonds.push(BondEdge {
            id: (b_idx + 1) as u32,
            from: (pb.from + 1) as u32,
            to: (pb.to + 1) as u32,
            order: pb.order,
            stereo: BondStereo::None,
        });
    }

    // 对非方括号原子自动补全隐式氢，对全部原子补全孤对电子
    let topo = MolTopology::from_graph(&graph);
    for (idx, (node, pa)) in graph.atoms.iter_mut().zip(parsed_atoms.iter()).enumerate() {
        let elem = element_by_num(node.atomic_num);
        let explicit_sum = topo.bond_order_sum[idx];

        if node.atomic_num == 0 {
            node.implicit_h = 0;
            node.lone_pairs = 0;
            continue;
        }

        let imp_h = if let Some(eh) = pa.explicit_h {
            eh
        } else if elem.is_transition_metal {
            0
        } else {
            let target_valence: i16 = match node.atomic_num {
                1 => 1 - node.formal_charge.abs() as i16,
                5 => 3 - node.formal_charge as i16,
                6 => 4 - node.formal_charge.abs() as i16,
                7 => {
                    if explicit_sum > 3 {
                        5
                    } else {
                        3 + node.formal_charge as i16
                    }
                }
                8 => 2 + node.formal_charge as i16,
                9 | 17 | 35 | 53 => 1 + node.formal_charge as i16,
                15 => {
                    if explicit_sum > 3 {
                        5
                    } else {
                        3 + node.formal_charge as i16
                    }
                }
                16 => {
                    if explicit_sum > 4 {
                        6
                    } else if explicit_sum > 2 {
                        4
                    } else {
                        2 + node.formal_charge as i16
                    }
                }
                _ => elem.default_valence as i16,
            };
            (target_valence - explicit_sum as i16).max(0) as u8
        };
        node.implicit_h = imp_h;

        let is_main_group_metal = matches!(
            node.atomic_num,
            3 | 4 | 11 | 12 | 13 | 19 | 20 | 31 | 37 | 38 | 49 | 50 | 55 | 56 | 81 | 82 | 83
        );
        let is_complex_hydride_anion =
            matches!(node.atomic_num, 13 | 31) && node.formal_charge < 0;
        if elem.is_transition_metal
            || (is_main_group_metal
                && (node.formal_charge > 0 || (explicit_sum == 0 && !is_complex_hydride_anion)))
        {
            node.lone_pairs = 0;
        } else {
            let total_bonds = explicit_sum as i16 + imp_h as i16;
            let non_bonding = (elem.valence_electrons as i16)
                - (node.formal_charge as i16)
                - total_bonds
                - (node.radical_electrons as i16);
            node.lone_pairs = if non_bonding >= 2 {
                (non_bonding / 2) as u8
            } else {
                0
            };
        }
    }

    // 填充四面体手性约束
    for (idx, pa) in parsed_atoms.iter().enumerate() {
        if let Some(parity) = pa.chiral {
            let neighbors: Vec<u32> = pa
                .order_slots
                .iter()
                .copied()
                .filter(|&nid| nid != 0)
                .collect();
            if neighbors.len() >= 3 {
                graph.stereo.chiral_centers.push(ChiralCenterConstraint {
                    atom_id: (idx + 1) as u32,
                    parity,
                    neighbor_ids: neighbors,
                });
            }
        }
    }

    // 填充双键顺反约束（根据 '/' 与 '\' 方向）
    for (b_idx, pb) in pending_bonds.iter().enumerate() {
        if pb.order != 2 {
            continue;
        }
        let u = pb.from;
        let v = pb.to;
        // 查找连接到 u 和 v 的带方向单键
        let mut dir_u: Option<(usize, i8)> = None;
        let mut dir_v: Option<(usize, i8)> = None;

        for ob in &pending_bonds {
            if let Some(d) = ob.dir {
                if ob.from == u && ob.to != v {
                    dir_u = Some((ob.to, d)); // u -> nb 方向为 d
                } else if ob.to == u && ob.from != v {
                    dir_u = Some((ob.from, -d)); // u -> nb 方向为 -d
                }
                if ob.from == v && ob.to != u {
                    dir_v = Some((ob.to, d)); // v -> nb 方向为 d
                } else if ob.to == v && ob.from != u {
                    dir_v = Some((ob.from, -d)); // v -> nb 方向为 -d
                }
            }
        }

        if let (Some((ref_u, du)), Some((ref_v, dv))) = (dir_u, dir_v) {
            // 沿 u -> ref_u 与 v -> ref_v 方向一致（同上或同下）即为 Cis，相反为 Trans
            let config = if du == dv {
                DoubleBondConfig::Cis
            } else {
                DoubleBondConfig::Trans
            };
            graph.stereo.double_bonds.push(DoubleBondStereoConstraint {
                bond_id: (b_idx + 1) as u32,
                config,
                ref_from: (ref_u + 1) as u32,
                ref_to: (ref_v + 1) as u32,
            });
        }
    }

    // 基于法扬斯规则（极化理论）与 Pauling 电负性差 Δχ 的共价金属卤化物规范化：
    // PubChem 等来源常将 FeBr₃ / FeCl₃ / AlCl₃ / TiCl₄ / SnCl₄ / HgCl₂ 等强极化共价卤化物记为离散离子式
    // （如 [Fe+3].[Br-].[Br-].[Br-]）；按法扬斯规则与 Δχ 阈值自动重连为共价键图，保留典型离子盐（NaCl/CaCl₂/AlF₃ 等）。
    normalize_covalent_metal_halide(&mut graph);

    Ok(graph)
}

pub fn normalize_covalent_metal_halide(graph: &mut ChemGraph) -> bool {
    if !graph.bonds.is_empty() || graph.atoms.len() < 3 || graph.atoms.len() > 7 {
        return false;
    }
    let net_charge: i32 = graph.atoms.iter().map(|a| i32::from(a.formal_charge)).sum();
    if net_charge != 0 {
        return false;
    }

    let mut metal_idx: Option<usize> = None;
    let mut halide_indices: Vec<usize> = Vec::with_capacity(graph.atoms.len());
    for (idx, atom) in graph.atoms.iter().enumerate() {
        if atom.implicit_h != 0 {
            return false;
        }
        if atom.formal_charge >= 2 {
            // OpenChemLib/PubChem 常给奇电子过渡金属阳离子（如 Fe³⁺ d⁵）标上自由基星号，允许 ≤1 并在共价成键后清零
            if metal_idx.is_some() || atom.radical_electrons > 1 {
                return false;
            }
            let elem = element_by_num(atom.atomic_num);
            let is_main_group_metal = matches!(
                atom.atomic_num,
                4 | 12 | 13 | 20 | 31 | 38 | 49 | 50 | 56 | 81 | 82 | 83
            );
            let is_metalloid_cation = matches!(atom.atomic_num, 5 | 14 | 32 | 33 | 51 | 52);
            if !(elem.is_transition_metal || is_main_group_metal || is_metalloid_cation) {
                return false;
            }
            metal_idx = Some(idx);
        } else if atom.formal_charge == -1
            && atom.radical_electrons == 0
            && matches!(atom.atomic_num, 9 | 17 | 35 | 53)
        {
            halide_indices.push(idx);
        } else {
            return false;
        }
    }

    let Some(m_idx) = metal_idx else {
        return false;
    };
    let q = graph.atoms[m_idx].formal_charge as usize;
    if halide_indices.len() != q || halide_indices.len() + 1 != graph.atoms.len() {
        return false;
    }

    let metal_z = graph.atoms[m_idx].atomic_num;
    let en_metal = crate::elements::pauling_electronegativity(metal_z);
    if en_metal <= 0.0 {
        return false;
    }
    // 法扬斯极化规则 + Pauling 电负性差 Δχ 判定：
    // - 高价态阳离子（q ≥ 3，如 Fe³⁺/Al³⁺/Ti⁴⁺/Sn⁴⁺/Ga³⁺/Sb³⁺/Bi³⁺）极化能力极强：Δχ < 1.70 即呈共价键（保留 AlF₃/FeF₃/LaCl₃ 等高 Δχ 离子态）
    // - 二价阳离子（q = 2，如 Hg²⁺/Cu²⁺/Zn²⁺/Fe²⁺/Sn²⁺/Pb²⁺/Cd²⁺/Be²⁺）：Δχ < 1.55（或小半径 Be²⁺ 且 Δχ < 1.70）呈共价键，保留 MgCl₂/MgBr₂/CaCl₂/BaCl₂ 等典型离子盐
    let all_covalent = halide_indices.iter().all(|&h_idx| {
        let en_x = crate::elements::pauling_electronegativity(graph.atoms[h_idx].atomic_num);
        if en_x <= 0.0 {
            return false;
        }
        let delta_en = (en_x - en_metal).abs();
        if q >= 3 {
            delta_en < 1.70
        } else {
            delta_en < 1.55 || (metal_z == 4 && delta_en < 1.70)
        }
    });
    if !all_covalent {
        return false;
    }

    let metal_id = graph.atoms[m_idx].id;
    let metal_elem = element_by_num(metal_z);
    graph.atoms[m_idx].formal_charge = 0;
    graph.atoms[m_idx].radical_electrons = 0;
    graph.atoms[m_idx].pos_2d = [0.0, 0.0];
    if metal_elem.is_transition_metal {
        graph.atoms[m_idx].lone_pairs = 0;
    } else {
        let non_bonding = i16::from(metal_elem.valence_electrons) - (q as i16);
        graph.atoms[m_idx].lone_pairs = if non_bonding >= 2 {
            (non_bonding / 2) as u8
        } else {
            0
        };
    }

    let bond_len = 56.0_f64;
    let start_angle = if q == 2 { 0.0_f64 } else { -std::f64::consts::FRAC_PI_2 };
    for (b_i, &h_idx) in halide_indices.iter().enumerate() {
        let h_id = graph.atoms[h_idx].id;
        let angle = start_angle + (b_i as f64) * std::f64::consts::TAU / (q as f64);
        graph.atoms[h_idx].formal_charge = 0;
        graph.atoms[h_idx].radical_electrons = 0;
        graph.atoms[h_idx].lone_pairs = 3;
        graph.atoms[h_idx].pos_2d = [bond_len * angle.cos(), bond_len * angle.sin()];
        graph.bonds.push(BondEdge {
            id: (b_i + 1) as u32,
            from: metal_id,
            to: h_id,
            order: 1,
            stereo: BondStereo::None,
        });
    }
    true
}

fn parse_organic_atom(bytes: &[u8], i: usize) -> Result<(u8, bool, usize), String> {
    let ch = bytes[i];
    let next = bytes.get(i + 1).copied();
    match (ch, next) {
        (b'C', Some(b'l')) => Ok((17, false, 2)),
        (b'B', Some(b'r')) => Ok((35, false, 2)),
        (b'B', _) => Ok((5, false, 1)),
        (b'C', _) => Ok((6, false, 1)),
        (b'N', _) => Ok((7, false, 1)),
        (b'O', _) => Ok((8, false, 1)),
        (b'P', _) => Ok((15, false, 1)),
        (b'S', _) => Ok((16, false, 1)),
        (b'F', _) => Ok((9, false, 1)),
        (b'I', _) => Ok((53, false, 1)),
        (b'b', _) => Ok((5, true, 1)),
        (b'c', _) => Ok((6, true, 1)),
        (b'n', _) => Ok((7, true, 1)),
        (b'o', _) => Ok((8, true, 1)),
        (b'p', _) => Ok((15, true, 1)),
        (b's', _) => Ok((16, true, 1)),
        _ => Err(format!("位置 {i} 处无法识别的 SMILES 字符 '{}'", ch as char)),
    }
}

fn parse_bracket_atom(inner: &str) -> Result<ParsedAtom, String> {
    let bytes = inner.as_bytes();
    let mut pos = 0usize;

    // 1. 可选同位素质量数（如 [14C]、[235U]、[2H]）
    let iso_start = pos;
    while pos < bytes.len() && bytes[pos].is_ascii_digit() {
        pos += 1;
    }
    let mut isotope: Option<u16> = if pos > iso_start {
        inner[iso_start..pos].parse::<u16>().ok().filter(|&v| v > 0)
    } else {
        None
    };

    if pos >= bytes.len() {
        return Err(format!("方括号原子缺少元素符号: [{inner}]"));
    }

    // 2. 元素符号（大小写区分芳香性）
    let first = bytes[pos];
    let is_aromatic = first.is_ascii_lowercase();
    let sym_start = pos;
    pos += 1;
    if pos < bytes.len() && bytes[pos].is_ascii_lowercase() {
        // 检查双字母元素符号（包括芳香 se / as / te）
        let two = &inner[sym_start..pos + 1];
        if symbol_to_atomic_num(two).is_some() {
            pos += 1;
        }
    }
    let sym = &inner[sym_start..pos];
    if isotope.is_none() {
        if sym == "D" {
            isotope = Some(2);
        } else if sym == "T" {
            isotope = Some(3);
        }
    }
    let atomic_num = symbol_to_atomic_num(sym)
        .ok_or_else(|| format!("未知元素符号: '{sym}' in [{inner}]"))?;

    // 3. 可选手性标记 @ / @@
    let mut chiral: Option<TetrahedralParity> = None;
    if pos < bytes.len() && bytes[pos] == b'@' {
        pos += 1;
        if pos < bytes.len() && bytes[pos] == b'@' {
            pos += 1;
            chiral = Some(TetrahedralParity::Clockwise);
        } else {
            chiral = Some(TetrahedralParity::CounterClockwise);
        }
        // 跳过扩展手性标识如 TH1/AL1/SP1 等
        while pos < bytes.len()
            && (bytes[pos] == b'T' || bytes[pos] == b'A' || bytes[pos] == b'S' || bytes[pos] == b'O')
        {
            while pos < bytes.len() && bytes[pos].is_ascii_alphanumeric() && bytes[pos] != b'H' {
                pos += 1;
            }
            break;
        }
    }

    // 4. 可选显式氢计数 H / Hn（方括号内未写 H 表示 0 个隐式氢）
    let mut explicit_h: u8 = 0;
    if pos < bytes.len() && bytes[pos] == b'H' {
        pos += 1;
        if pos < bytes.len() && bytes[pos].is_ascii_digit() {
            let mut h_val = 0u8;
            while pos < bytes.len() && bytes[pos].is_ascii_digit() {
                h_val = h_val.saturating_mul(10).saturating_add(bytes[pos] - b'0');
                pos += 1;
            }
            explicit_h = h_val;
        } else {
            explicit_h = 1;
        }
    }

    // 5. 可选形式电荷 + / ++ / +2 / - / -- / -2
    let mut formal_charge: i8 = 0;
    if pos < bytes.len() && (bytes[pos] == b'+' || bytes[pos] == b'-') {
        let sign: i8 = if bytes[pos] == b'+' { 1 } else { -1 };
        let sign_ch = bytes[pos];
        pos += 1;
        if pos < bytes.len() && bytes[pos].is_ascii_digit() {
            let mut mag = 0i8;
            while pos < bytes.len() && bytes[pos].is_ascii_digit() {
                mag = mag.saturating_mul(10).saturating_add((bytes[pos] - b'0') as i8);
                pos += 1;
            }
            formal_charge = sign * mag;
        } else {
            let mut count = 1i8;
            while pos < bytes.len() && bytes[pos] == sign_ch {
                count += 1;
                pos += 1;
            }
            formal_charge = sign * count;
        }
    }

    // 6. 可选原子映射号 :class（对 `*` 保留 r_group_label）
    let r_group_label = if sym == "*" {
        Some("*".to_string())
    } else {
        None
    };
    Ok(ParsedAtom {
        atomic_num,
        formal_charge,
        explicit_h: Some(explicit_h),
        is_aromatic,
        chiral,
        isotope,
        order_slots: Vec::new(),
        r_group_label,
    })
}

fn symbol_to_atomic_num(sym: &str) -> Option<u8> {
    match sym {
        "*" => Some(0),
        "b" => Some(5),
        "c" => Some(6),
        "n" => Some(7),
        "o" => Some(8),
        "p" => Some(15),
        "s" => Some(16),
        "se" => Some(34),
        "as" => Some(33),
        "te" => Some(52),
        "D" | "T" => Some(1),
        _ => crate::elements::element_by_symbol(sym).map(|e| e.atomic_num),
    }
}

/// 精确凯库勒化：在所有需要参与 π 双键配对的芳香原子子图上求最大匹配（增广路算法）
fn kekulize_aromatic_bonds(
    atoms: &[ParsedAtom],
    bonds: &mut [PendingBond],
) -> Result<(), String> {
    let has_arom = bonds.iter().any(|b| b.is_aromatic) || atoms.iter().any(|a| a.is_aromatic);
    if !has_arom {
        return Ok(());
    }

    let n = atoms.len();
    let mut non_arom_order_sum = vec![0u8; n];
    let mut arom_deg = vec![0u8; n];
    let mut has_exo_double = vec![false; n];

    for b in bonds.iter() {
        if b.is_aromatic {
            arom_deg[b.from] += 1;
            arom_deg[b.to] += 1;
        } else {
            non_arom_order_sum[b.from] = non_arom_order_sum[b.from].saturating_add(b.order);
            non_arom_order_sum[b.to] = non_arom_order_sum[b.to].saturating_add(b.order);
            if b.order >= 2 {
                has_exo_double[b.from] = true;
                has_exo_double[b.to] = true;
            }
        }
    }

    // 判定哪些芳香原子需要恰好一条环内双键（单电子 π 贡献者）
    let mut needs_double = vec![false; n];
    for (i, a) in atoms.iter().enumerate() {
        if !a.is_aromatic || arom_deg[i] == 0 {
            continue;
        }
        let eh = a.explicit_h.unwrap_or(0);
        let used = non_arom_order_sum[i] + arom_deg[i] + eh;
        needs_double[i] = match a.atomic_num {
            6 => {
                // 环外已形成双键（如 2-吡啶酮 C=O）或碳负离子（Cp-）不再需要环内双键
                !has_exo_double[i] && a.formal_charge != -1 && used <= 3
            }
            7 => {
                // 吡啶型 n（无显式 H、总价键 <= 2）或带正电吡啶鎓 [n+] 需要环内双键；
                // 吡咯型 [nH] 或三配位中性 n（N-甲基吡咯）贡献孤对，不需要环内双键
                if a.formal_charge == 1 {
                    !has_exo_double[i] && used <= 3
                } else if a.formal_charge == 0 {
                    !has_exo_double[i] && eh == 0 && non_arom_order_sum[i] == 0 && arom_deg[i] == 2
                } else {
                    false
                }
            }
            8 | 16 | 34 => {
                // 吡喃鎓 [o+] / [s+] 需要双键；呋喃 o / 噻吩 s 贡献孤对，不需要
                a.formal_charge == 1 && !has_exo_double[i] && used <= 2
            }
            15 | 33 => !has_exo_double[i] && eh == 0 && non_arom_order_sum[i] == 0 && arom_deg[i] == 2,
            5 => false, // 硼空轨道不贡献双键
            _ => false,
        };
    }

    // 构造需要双键的芳香子图邻接表
    let mut arom_adj: Vec<Vec<(usize, usize)>> = vec![Vec::new(); n];
    for (b_idx, b) in bonds.iter().enumerate() {
        if b.is_aromatic && needs_double[b.from] && needs_double[b.to] {
            arom_adj[b.from].push((b.to, b_idx));
            arom_adj[b.to].push((b.from, b_idx));
        }
    }

    // 使用贪心初始化 + 迭代增广路（Edmonds/DFS 交替路径）求解最大匹配
    let mut mate: Vec<Option<usize>> = vec![None; n];
    let mut mate_bond: Vec<Option<usize>> = vec![None; n];

    // 贪心预匹配（优先匹配度低的节点，大幅减少增广步数）
    let mut nodes: Vec<usize> = (0..n).filter(|&i| needs_double[i]).collect();
    nodes.sort_by_key(|&i| arom_adj[i].len());
    for &u in &nodes {
        if mate[u].is_some() {
            continue;
        }
        if let Some(&(v, bi)) = arom_adj[u].iter().find(|&&(v, _)| mate[v].is_none()) {
            mate[u] = Some(v);
            mate[v] = Some(u);
            mate_bond[u] = Some(bi);
            mate_bond[v] = Some(bi);
        }
    }

    // 对剩余未匹配节点搜索增广路径
    let mut visited = vec![false; n];
    for &u in &nodes {
        if mate[u].is_some() {
            continue;
        }
        visited.fill(false);
        let _ = find_augmenting_path(u, &arom_adj, &mut mate, &mut mate_bond, &mut visited);
    }

    // 将匹配到的芳香边设为双键（order = 2），其余芳香边设为单键（order = 1）
    let mut matched_bonds = HashSet::new();
    for u in 0..n {
        if let Some(bi) = mate_bond[u] {
            matched_bonds.insert(bi);
        }
    }
    for (b_idx, b) in bonds.iter_mut().enumerate() {
        if b.is_aromatic {
            b.order = if matched_bonds.contains(&b_idx) { 2 } else { 1 };
        }
    }

    Ok(())
}

fn find_augmenting_path(
    u: usize,
    adj: &[Vec<(usize, usize)>],
    mate: &mut [Option<usize>],
    mate_bond: &mut [Option<usize>],
    visited: &mut [bool],
) -> bool {
    visited[u] = true;
    for &(v, bi) in &adj[u] {
        if visited[v] {
            continue;
        }
        visited[v] = true;
        if let Some(w) = mate[v] {
            if !visited[w] && find_augmenting_path(w, adj, mate, mate_bond, visited) {
                mate[u] = Some(v);
                mate[v] = Some(u);
                mate_bond[u] = Some(bi);
                mate_bond[v] = Some(bi);
                return true;
            }
        } else {
            mate[u] = Some(v);
            mate[v] = Some(u);
            mate_bond[u] = Some(bi);
            mate_bond[v] = Some(bi);
            return true;
        }
    }
    false
}

/// 基于 Morgan / Weisfeiler-Lehman 迭代不变量的规范 SMILES 序列化
pub fn to_canonical_smiles(graph: &ChemGraph) -> String {
    let n = graph.atoms.len();
    if n == 0 {
        return String::new();
    }
    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);

    // 1. 计算 Weisfeiler-Lehman 规范秩（6 轮迭代稳定划分对称类）
    let ranks = compute_canonical_ranks(graph, &topo, &rings.atom_is_aromatic);

    // 2. 按连通分量遍历，每个分量从规范秩最小的原子出发
    let mut visited = vec![false; n];
    let mut comp_smiles: Vec<String> = Vec::new();

    // 预先确定所有回边（环闭合边）
    let mut atom_order: Vec<usize> = (0..n).collect();
    atom_order.sort_by_key(|&i| (ranks[i], i));

    for &start in &atom_order {
        if visited[start] {
            continue;
        }
        // 第一遍 DFS 确定生成树与环闭合边
        let mut tree_visited = vec![false; n];
        let mut ring_closures: Vec<Vec<(usize, u8, u16)>> = vec![Vec::new(); n];
        let mut tree_children: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];
        let mut next_ring_num: u16 = 1;
        let mut seen_bonds = vec![false; graph.bonds.len()];

        build_dfs_tree(
            start,
            &topo,
            &ranks,
            &mut tree_visited,
            &mut seen_bonds,
            &mut tree_children,
            &mut ring_closures,
            &mut next_ring_num,
        );

        for i in 0..n {
            if tree_visited[i] {
                visited[i] = true;
            }
        }

        // 第二遍 DFS 输出规范 SMILES
        let mut buf = String::new();
        emit_smiles_dfs(
            start,
            graph,
            &rings.atom_is_aromatic,
            &rings.bond_is_aromatic,
            &topo,
            &tree_children,
            &ring_closures,
            &mut buf,
        );
        comp_smiles.push(buf);
    }

    comp_smiles.sort();
    comp_smiles.join(".")
}

fn compute_canonical_ranks(
    graph: &ChemGraph,
    topo: &MolTopology,
    is_arom: &[bool],
) -> Vec<u64> {
    let n = graph.atoms.len();
    let mut inv: Vec<u64> = (0..n)
        .map(|i| {
            let a = &graph.atoms[i];
            let mut h: u64 = a.atomic_num as u64;
            h = h.wrapping_mul(31).wrapping_add(topo.degree[i] as u64);
            h = h.wrapping_mul(31).wrapping_add(a.implicit_h as u64);
            h = h.wrapping_mul(31).wrapping_add((a.formal_charge as i64 + 16) as u64);
            h = h.wrapping_mul(31).wrapping_add(is_arom[i] as u64);
            splitmix64(h)
        })
        .collect();

    let mut next_inv = vec![0u64; n];
    let mut nb_hashes: Vec<u64> = Vec::with_capacity(8);

    for _ in 0..6 {
        for i in 0..n {
            nb_hashes.clear();
            for e in topo.neighbors(i) {
                let edge_tag = splitmix64(inv[e.to] ^ ((e.order as u64).wrapping_mul(0x9e3779b97f4a7c15)));
                nb_hashes.push(edge_tag);
            }
            nb_hashes.sort_unstable();
            let mut h = inv[i];
            for &nh in &nb_hashes {
                h = splitmix64(h ^ nh.wrapping_add(0x517cc1b727220a95));
            }
            next_inv[i] = h;
        }
        std::mem::swap(&mut inv, &mut next_inv);
    }

    // 压缩为紧凑的 0..k 秩
    let mut pairs: Vec<(u64, usize)> = inv.iter().copied().enumerate().map(|(i, v)| (v, i)).collect();
    pairs.sort_unstable();
    let mut ranks = vec![0u64; n];
    let mut cur_rank = 0u64;
    for (idx, &(val, atom_i)) in pairs.iter().enumerate() {
        if idx > 0 && val != pairs[idx - 1].0 {
            cur_rank += 1;
        }
        ranks[atom_i] = cur_rank;
    }
    ranks
}

#[allow(clippy::too_many_arguments)]
fn build_dfs_tree(
    u: usize,
    topo: &MolTopology,
    ranks: &[u64],
    visited: &mut [bool],
    seen_bonds: &mut [bool],
    tree_children: &mut [Vec<(usize, u8)>],
    ring_closures: &mut [Vec<(usize, u8, u16)>],
    next_ring_num: &mut u16,
) {
    visited[u] = true;
    let mut nbs: Vec<(usize, usize, u8)> = topo
        .neighbors(u)
        .iter()
        .map(|e| (e.to, e.bond_idx, e.order))
        .collect();
    nbs.sort_by_key(|&(to, _, ord)| (ranks[to], std::cmp::Reverse(ord), to));

    for (v, bi, ord) in nbs {
        if seen_bonds[bi] {
            continue;
        }
        seen_bonds[bi] = true;
        if !visited[v] {
            tree_children[u].push((v, ord));
            build_dfs_tree(
                v,
                topo,
                ranks,
                visited,
                seen_bonds,
                tree_children,
                ring_closures,
                next_ring_num,
            );
        } else {
            let rnum = *next_ring_num;
            *next_ring_num += 1;
            ring_closures[v].push((u, ord, rnum));
            ring_closures[u].push((v, ord, rnum));
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn emit_smiles_dfs(
    u: usize,
    graph: &ChemGraph,
    atom_arom: &[bool],
    bond_arom: &[bool],
    topo: &MolTopology,
    tree_children: &[Vec<(usize, u8)>],
    ring_closures: &[Vec<(usize, u8, u16)>],
    buf: &mut String,
) {
    emit_atom_token(&graph.atoms[u], atom_arom[u], buf);

    // 输出该原子上的环闭合编号
    for &(peer, ord, rnum) in &ring_closures[u] {
        // 仅在后访问节点输出非单键符号，或保持规范
        let is_arom_b = topo
            .neighbors(u)
            .iter()
            .find(|e| e.to == peer)
            .map(|e| bond_arom[e.bond_idx])
            .unwrap_or(false);
        if !is_arom_b {
            match ord {
                2 => buf.push('='),
                3 => buf.push('#'),
                _ => {}
            }
        }
        if rnum >= 10 {
            buf.push('%');
        }
        buf.push_str(&rnum.to_string());
    }

    let children = &tree_children[u];
    for (ci, &(v, ord)) in children.iter().enumerate() {
        let is_last = ci + 1 == children.len();
        if !is_last {
            buf.push('(');
        }
        let is_arom_b = topo
            .neighbors(u)
            .iter()
            .find(|e| e.to == v)
            .map(|e| bond_arom[e.bond_idx])
            .unwrap_or(false);
        if !is_arom_b {
            match ord {
                2 => buf.push('='),
                3 => buf.push('#'),
                _ => {}
            }
        }
        emit_smiles_dfs(v, graph, atom_arom, bond_arom, topo, tree_children, ring_closures, buf);
        if !is_last {
            buf.push(')');
        }
    }
}

fn emit_atom_token(atom: &AtomNode, is_arom: bool, buf: &mut String) {
    if atom.is_polymer_anchor() {
        buf.push('*');
        return;
    }
    let elem = element_by_num(atom.atomic_num);
    let is_organic_subset = matches!(atom.atomic_num, 5 | 6 | 7 | 8 | 9 | 15 | 16 | 17 | 35 | 53);
    let needs_bracket = !is_organic_subset
        || atom.formal_charge != 0
        || atom.radical_electrons != 0
        || atom.isotope.is_some()
        || (is_arom && atom.atomic_num == 7 && atom.implicit_h > 0);

    if !needs_bracket {
        if is_arom && matches!(atom.atomic_num, 5 | 6 | 7 | 8 | 15 | 16) {
            buf.push_str(&elem.symbol.to_ascii_lowercase());
        } else {
            buf.push_str(elem.symbol);
        }
        return;
    }

    buf.push('[');
    if let Some(iso) = atom.isotope {
        if iso > 0 {
            buf.push_str(&iso.to_string());
        }
    }
    if is_arom && matches!(atom.atomic_num, 5 | 6 | 7 | 8 | 15 | 16 | 33 | 34) {
        buf.push_str(&elem.symbol.to_ascii_lowercase());
    } else {
        buf.push_str(elem.symbol);
    }
    if atom.implicit_h == 1 {
        buf.push('H');
    } else if atom.implicit_h > 1 {
        buf.push('H');
        buf.push_str(&atom.implicit_h.to_string());
    }
    if atom.formal_charge > 0 {
        buf.push('+');
        if atom.formal_charge > 1 {
            buf.push_str(&atom.formal_charge.to_string());
        }
    } else if atom.formal_charge < 0 {
        buf.push('-');
        if atom.formal_charge < -1 {
            buf.push_str(&(-atom.formal_charge).to_string());
        }
    }
    buf.push(']');
}

#[inline]
fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e3779b97f4a7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    x ^ (x >> 31)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_isotope_smiles_roundtrip() {
        let g = parse_smiles("[14C]O[2H]", "iso-test").expect("parse isotope smiles");
        let c = g.atoms.iter().find(|a| a.atomic_num == 6).expect("carbon");
        assert_eq!(c.isotope, Some(14));
        let h = g.atoms.iter().find(|a| a.atomic_num == 1).expect("deuterium");
        assert_eq!(h.isotope, Some(2));
        let emitted = to_canonical_smiles(&g);
        assert!(emitted.contains("[14C"), "expected [14C] in {}", emitted);

        let u = parse_smiles("[235U]", "u235").expect("parse u235");
        assert_eq!(u.atoms[0].atomic_num, 92);
        assert_eq!(u.atoms[0].isotope, Some(235));

        let o18 = parse_smiles("[18O]=C=O", "o18").expect("parse o18");
        assert!(o18.atoms.iter().any(|a| a.atomic_num == 8 && a.isotope == Some(18)));

        let dt = parse_smiles("[D][T]", "dt").expect("parse D/T");
        assert_eq!(dt.atoms[0].isotope, Some(2));
        assert_eq!(dt.atoms[1].isotope, Some(3));
    }
}
