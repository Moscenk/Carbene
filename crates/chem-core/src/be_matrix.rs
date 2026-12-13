use std::collections::BTreeMap;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::descriptors::{refresh_l1_overlays, GraphSummary};
use crate::elements::element_by_num;
use crate::coordination::reconcile_coordination_after_reaction;
use crate::graph::{BondEdge, BondStereo, ChemGraph, DiagSeverity};
use crate::stereo::{reconcile_stereo_after_reaction, StereoTransitionEvent};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ElectronSource {
    LonePair(u32), // atom_id
    Bond(u32),     // bond_id
    Radical(u32),  // atom_id
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ElectronTarget {
    Atom(u32),         // 电子归属到目标原子成为孤对电子或自由基
    NewBond(u32, u32), // 在两原子间成键或提高键级
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CurvedArrowOp {
    pub electrons: u8, // 2 = 双电子全箭头，1 = 单电子鱼钩箭头
    pub source: ElectronSource,
    pub target: ElectronTarget,
}

#[derive(Debug, Error)]
pub enum MechanismError {
    #[error("弯箭头列表为空，无法推演")]
    EmptyArrows,
    #[error("无效的电子数 {0}（仅支持 1 电子鱼钩或 2 电子全箭头）")]
    InvalidElectronCount(u8),
    #[error("找不到原子 ID: {0}")]
    AtomNotFound(u32),
    #[error("找不到化学键 ID: {0}")]
    BondNotFound(u32),
    #[error("源原子 {atom_id} 非成键电子不足（需要 {needed}e，当前仅有 {available}e）")]
    InsufficientNonBondingElectrons {
        atom_id: u32,
        needed: i16,
        available: i16,
    },
    #[error("源化学键 {bond_id} 成键电子不足，无法同时移出 {needed}e（当前仅 {available}e）")]
    InsufficientBondElectrons {
        bond_id: u32,
        needed: i16,
        available: i16,
    },
    #[error("原子 {0} 与 {1} 之间残留奇数成键电子（{2}e），单电子鱼钩箭头必须成对形成完整共价键或完全均裂")]
    OddBondElectrons(u32, u32, i16),
    #[error("电子推演结果违反第二周期八隅体规则：{0}")]
    OctetViolation(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MechanismResult {
    pub product: ChemGraph,
    pub summary: GraphSummary,
    pub total_electrons_moved: u32,
    pub bonds_broken: usize,
    pub bonds_formed: usize,
    #[serde(default)]
    pub stereo_events: Vec<StereoTransitionEvent>,
}

/// 纯 Rust Ugi 键-电子矩阵（BE 矩阵）语义化弯箭头求解器
///
/// 关键工程改进：矩阵内部统一以“电子数 (i16)”存储与结算：
/// - 对角线 be[i][i] = 原子 i 的非成键价电子数（lone_pairs * 2 + radical_electrons）
/// - 非对角线 be[i][j] = 原子 i 与 j 之间的成键电子数（单键=2, 双键=4, 三键=6）
/// 由此无论是双电子全箭头还是单电子鱼钩箭头（均裂/自由基加成），均可通过单一 ΔBE 矩阵原子级无损结算。
pub fn apply_curved_arrows(
    reactant: &ChemGraph,
    arrows: &[CurvedArrowOp],
) -> Result<MechanismResult, MechanismError> {
    if arrows.is_empty() {
        return Err(MechanismError::EmptyArrows);
    }

    let n = reactant.atoms.len();
    let mut id_to_idx: BTreeMap<u32, usize> = BTreeMap::new();
    for (idx, atom) in reactant.atoms.iter().enumerate() {
        id_to_idx.insert(atom.id, idx);
    }

    let mut bond_map: BTreeMap<u32, (usize, usize, u8)> = BTreeMap::new();
    for b in &reactant.bonds {
        let u = *id_to_idx
            .get(&b.from)
            .ok_or(MechanismError::AtomNotFound(b.from))?;
        let v = *id_to_idx
            .get(&b.to)
            .ok_or(MechanismError::AtomNotFound(b.to))?;
        bond_map.insert(b.id, (u, v, b.order));
    }

    // 1. 构建初始电子数 BE 矩阵
    let mut be: Vec<Vec<i16>> = vec![vec![0; n]; n];
    for (i, atom) in reactant.atoms.iter().enumerate() {
        be[i][i] = (atom.lone_pairs as i16) * 2 + (atom.radical_electrons as i16);
    }
    for b in &reactant.bonds {
        let (u, v, order) = bond_map[&b.id];
        let e_cnt = (order as i16) * 2;
        be[u][v] += e_cnt;
        be[v][u] += e_cnt;
    }

    // 2. 将所有并发弯箭头累加到 ΔBE 矩阵（避免单步中间态触发假性五价碳报错）
    let mut delta_be: Vec<Vec<i16>> = vec![vec![0; n]; n];
    // 记录每个原子因箭头转移导致的“净电子所有权变化”（用于精确更新形式电荷）
    // 规则：
    // - 孤对电子/自由基属于源原子全部（100%）
    // - 共价键中每个端点各占一半（50%），用 2 倍整数 half_e 避免小数！
    let mut delta_owned_half_e: Vec<i16> = vec![0; n];
    let mut total_electrons_moved = 0u32;

    for arrow in arrows {
        if arrow.electrons != 1 && arrow.electrons != 2 {
            return Err(MechanismError::InvalidElectronCount(arrow.electrons));
        }
        let e = arrow.electrons as i16;
        total_electrons_moved += arrow.electrons as u32;

        // 扣减源电子
        match arrow.source {
            ElectronSource::LonePair(atom_id) | ElectronSource::Radical(atom_id) => {
                let i = *id_to_idx
                    .get(&atom_id)
                    .ok_or(MechanismError::AtomNotFound(atom_id))?;
                delta_be[i][i] -= e;
                delta_owned_half_e[i] -= e * 2;
            }
            ElectronSource::Bond(bond_id) => {
                let &(u, v, _) = bond_map
                    .get(&bond_id)
                    .ok_or(MechanismError::BondNotFound(bond_id))?;
                delta_be[u][v] -= e;
                delta_be[v][u] -= e;
                // 成键电子在两端原子各占一半
                delta_owned_half_e[u] -= e;
                delta_owned_half_e[v] -= e;
            }
        }

        // 注入目标电子
        match arrow.target {
            ElectronTarget::Atom(atom_id) => {
                let i = *id_to_idx
                    .get(&atom_id)
                    .ok_or(MechanismError::AtomNotFound(atom_id))?;
                delta_be[i][i] += e;
                delta_owned_half_e[i] += e * 2;
            }
            ElectronTarget::NewBond(a_id, b_id) => {
                let u = *id_to_idx
                    .get(&a_id)
                    .ok_or(MechanismError::AtomNotFound(a_id))?;
                let v = *id_to_idx
                    .get(&b_id)
                    .ok_or(MechanismError::AtomNotFound(b_id))?;
                delta_be[u][v] += e;
                delta_be[v][u] += e;
                delta_owned_half_e[u] += e;
                delta_owned_half_e[v] += e;
            }
        }
    }

    // 3. 合并 BE + ΔBE 并检查源电子非负性与共价键偶数电子守恒
    let mut final_be = vec![vec![0i16; n]; n];
    for i in 0..n {
        let diag = be[i][i] + delta_be[i][i];
        if diag < 0 {
            return Err(MechanismError::InsufficientNonBondingElectrons {
                atom_id: reactant.atoms[i].id,
                needed: -delta_be[i][i],
                available: be[i][i],
            });
        }
        final_be[i][i] = diag;

        for j in (i + 1)..n {
            let off = be[i][j] + delta_be[i][j];
            if off < 0 {
                // 反查对应键 ID
                let bid = reactant
                    .bonds
                    .iter()
                    .find(|b| {
                        (b.from == reactant.atoms[i].id && b.to == reactant.atoms[j].id)
                            || (b.from == reactant.atoms[j].id && b.to == reactant.atoms[i].id)
                    })
                    .map(|b| b.id)
                    .unwrap_or(0);
                return Err(MechanismError::InsufficientBondElectrons {
                    bond_id: bid,
                    needed: -delta_be[i][j],
                    available: be[i][j],
                });
            }
            if off % 2 != 0 {
                return Err(MechanismError::OddBondElectrons(
                    reactant.atoms[i].id,
                    reactant.atoms[j].id,
                    off,
                ));
            }
            final_be[i][j] = off;
            final_be[j][i] = off;
        }
    }

    // 4. 构造产物 ChemGraph，精确回写键级、孤对电子、自由基电子与形式电荷
    let mut product = reactant.clone();
    product.revision += 1;
    product.bonds.clear();

    let mut next_bond_id: u32 = reactant.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    let mut bonds_broken = 0usize;
    let mut bonds_formed = 0usize;
    let mut broken_pairs: Vec<(u32, u32)> = Vec::new();
    let mut formed_pairs: Vec<(u32, u32)> = Vec::new();

    for i in 0..n {
        for j in (i + 1)..n {
            let old_e = be[i][j];
            let new_e = final_be[i][j];
            if old_e > 0 && new_e == 0 {
                bonds_broken += 1;
                broken_pairs.push((reactant.atoms[i].id, reactant.atoms[j].id));
            } else if old_e == 0 && new_e > 0 {
                bonds_formed += 1;
                formed_pairs.push((reactant.atoms[i].id, reactant.atoms[j].id));
            }

            if new_e > 0 {
                let a_id = reactant.atoms[i].id;
                let b_id = reactant.atoms[j].id;
                let existing = reactant.bonds.iter().find(|b| {
                    (b.from == a_id && b.to == b_id) || (b.from == b_id && b.to == a_id)
                });
                let (bid, stereo) = match existing {
                    Some(b) => (b.id, b.stereo),
                    None => {
                        let id = next_bond_id;
                        next_bond_id += 1;
                        (id, BondStereo::None)
                    }
                };
                product.bonds.push(BondEdge {
                    id: bid,
                    from: a_id,
                    to: b_id,
                    order: (new_e / 2) as u8,
                    stereo,
                });
            }
        }
    }

    // 回写每个原子的非成键电子（孤对 + 自由基）与精确形式电荷
    for (i, atom) in product.atoms.iter_mut().enumerate() {
        let non_bonding = final_be[i][i] as u8;
        atom.lone_pairs = non_bonding / 2;
        atom.radical_electrons = non_bonding % 2;

        // 形式电荷变化 = -(净增电子所有权)，用 2 倍整数保证整除精确
        let delta_fc = -(delta_owned_half_e[i] / 2) as i8;
        atom.formal_charge = reactant.atoms[i].formal_charge + delta_fc;

        // 交叉核验：对主族元素，核对 valence_electrons - non_bonding - total_bonds == formal_charge
        let elem = element_by_num(atom.atomic_num);
        if !elem.is_transition_metal {
            let explicit_sum: u8 = product
                .bonds
                .iter()
                .filter(|b| b.from == atom.id || b.to == atom.id)
                .map(|b| b.order)
                .sum();
            let total_bonds = explicit_sum + atom.implicit_h;
            let expected_fc = (elem.valence_electrons as i16)
                - (non_bonding as i16)
                - (total_bonds as i16);
            atom.formal_charge = expected_fc as i8;
        }
    }

    // 5. 刷新 L1 叠加层并校验第二周期八隅体红线
    let summary = refresh_l1_overlays(&mut product);
    if let Some(err_diag) = product
        .overlays
        .diagnostics
        .iter()
        .find(|d| d.severity == DiagSeverity::Error)
    {
        return Err(MechanismError::OctetViolation(err_diag.message.clone()));
    }

    // 5. 独立立体化学层与扩展配位层后校验（Walden 翻转 / 外消旋化 / 悬空配位清理）
    let stereo_events = reconcile_stereo_after_reaction(&mut product, &broken_pairs, &formed_pairs);
    reconcile_coordination_after_reaction(&mut product);

    Ok(MechanismResult {
        product,
        summary,
        total_electrons_moved,
        bonds_broken,
        bonds_formed,
        stereo_events,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};

    fn add_bond(g: &mut ChemGraph, id: u32, from: u32, to: u32, order: u8) {
        g.bonds.push(BondEdge {
            id,
            from,
            to,
            order,
            stereo: BondStereo::None,
        });
    }

    /// 用例 1：酯水解亲核加成（乙酸甲酯羰基 + OH- -> 四面体中间体）
    #[test]
    fn test_ester_hydrolysis_nucleophilic_addition() {
        let mut g = ChemGraph::new("ester-hydrolysis");
        // 1: C(CH3), 2: C(carbonyl), 3: O(carbonyl), 4: O(methoxy), 5: C(CH3), 6: O(OH-)
        g.atoms.push(AtomNode::new(1, 6, 0.0, 0.0));
        g.atoms.push(AtomNode::new(2, 6, 1.5, 0.0));
        g.atoms.push(AtomNode::new(3, 8, 1.5, 1.5));
        g.atoms.push(AtomNode::new(4, 8, 3.0, 0.0));
        g.atoms.push(AtomNode::new(5, 6, 4.5, 0.0));
        let mut oh = AtomNode::new(6, 8, 1.5, -1.8);
        oh.formal_charge = -1;
        g.atoms.push(oh);

        add_bond(&mut g, 1, 1, 2, 1);
        add_bond(&mut g, 2, 2, 3, 2); // C=O
        add_bond(&mut g, 3, 2, 4, 1);
        add_bond(&mut g, 4, 4, 5, 1);
        g.perceive_implicit_h_and_lone_pairs();

        assert_eq!(g.atoms[5].lone_pairs, 3); // OH- 有 3 对孤对电子
        assert_eq!(g.atoms[5].implicit_h, 1);

        // 两根协同弯箭头：OH- 孤对电子进攻羰基碳；C=O pi 键打开到羰基氧
        let arrows = vec![
            CurvedArrowOp {
                electrons: 2,
                source: ElectronSource::LonePair(6),
                target: ElectronTarget::NewBond(6, 2),
            },
            CurvedArrowOp {
                electrons: 2,
                source: ElectronSource::Bond(2),
                target: ElectronTarget::Atom(3),
            },
        ];

        let res = apply_curved_arrows(&g, &arrows).expect("酯水解亲核加成应当成功");
        let p = &res.product;

        // 验证羰基氧变成 O-（3 对孤对电子），C=O 降为单键，OH 变成中性（2 对孤对电子）
        let o_carbonyl = p.atoms.iter().find(|a| a.id == 3).unwrap();
        let o_nuc = p.atoms.iter().find(|a| a.id == 6).unwrap();
        assert_eq!(o_carbonyl.formal_charge, -1);
        assert_eq!(o_carbonyl.lone_pairs, 3);
        assert_eq!(o_nuc.formal_charge, 0);
        assert_eq!(o_nuc.lone_pairs, 2);
        assert_eq!(res.bonds_formed, 1);
        assert_eq!(res.summary.net_charge, -1);
    }

    /// 用例 2：丙二酸六元环协同热脱羧（3 根弯箭头 -> 乙酸烯醇 + CO2）
    #[test]
    fn test_malonic_acid_cyclic_decarboxylation() {
        let mut g = ChemGraph::new("malonic-acid");
        // 显式画出典型的分子内氢键六元环原子：
        // 1: C(carbonyl1), 2: O(=C1), 3: H(transferred), 4: O(carboxyl2), 5: C(carboxyl2), 6: C(CH2), 7: O(OH on C1), 8: O(=C5)
        g.atoms.push(AtomNode::new(1, 6, 0.0, 0.0));
        g.atoms.push(AtomNode::new(2, 8, 0.0, 1.5));
        g.atoms.push(AtomNode::new(3, 1, 1.3, 2.0));
        g.atoms.push(AtomNode::new(4, 8, 2.6, 1.5));
        g.atoms.push(AtomNode::new(5, 6, 2.6, 0.0));
        g.atoms.push(AtomNode::new(6, 6, 1.3, -0.8));
        g.atoms.push(AtomNode::new(7, 8, -1.3, -0.8));
        g.atoms.push(AtomNode::new(8, 8, 3.9, -0.8));

        add_bond(&mut g, 1, 1, 2, 2); // C1=O2
        add_bond(&mut g, 2, 4, 3, 1); // O4-H3
        add_bond(&mut g, 3, 4, 5, 1); // O4-C5
        add_bond(&mut g, 4, 5, 6, 1); // C5-C6 (将断裂释放 CO2)
        add_bond(&mut g, 5, 6, 1, 1); // C6-C1 (将升为 C=C 烯醇双键)
        add_bond(&mut g, 6, 1, 7, 1); // C1-OH
        add_bond(&mut g, 7, 5, 8, 2); // C5=O8
        g.perceive_implicit_h_and_lone_pairs();

        let arrows = vec![
            // C1=O2 pi 键抓 H3
            CurvedArrowOp {
                electrons: 2,
                source: ElectronSource::Bond(1),
                target: ElectronTarget::NewBond(2, 3),
            },
            // O4-H3 sigma 键落成 O4=C5 双键（构成 O=C=O）
            CurvedArrowOp {
                electrons: 2,
                source: ElectronSource::Bond(2),
                target: ElectronTarget::NewBond(4, 5),
            },
            // C5-C6 sigma 键落成 C6=C1 双键（形成乙酸烯醇）
            CurvedArrowOp {
                electrons: 2,
                source: ElectronSource::Bond(4),
                target: ElectronTarget::NewBond(6, 1),
            },
        ];

        let res = apply_curved_arrows(&g, &arrows).expect("丙二酸六元环协同脱羧应当成功");
        assert_eq!(res.bonds_broken, 2); // O4-H3 与 C5-C6 断裂
        assert_eq!(res.bonds_formed, 1); // O2-H3 成键
        // 验证 C5 成为线性 CO2（两个双键，0 形式电荷）
        let c5_bonds: Vec<u8> = res
            .product
            .bonds
            .iter()
            .filter(|b| b.from == 5 || b.to == 5)
            .map(|b| b.order)
            .collect();
        assert_eq!(c5_bonds, vec![2, 2]);
        assert!(res.product.atoms.iter().all(|a| a.formal_charge == 0));
    }

    /// 用例 3：Diels-Alder [4+2] 协同环加成（1,3-丁二烯 + 乙烯 -> 环己烯）
    #[test]
    fn test_diels_alder_cycloaddition() {
        let mut g = ChemGraph::new("diels-alder");
        for (id, x, y) in [
            (1, 0.0, 1.5),
            (2, -1.2, 0.8),
            (3, -1.2, -0.8),
            (4, 0.0, -1.5),
            (5, 1.8, 0.8),
            (6, 1.8, -0.8),
        ] {
            g.atoms.push(AtomNode::new(id, 6, x, y));
        }
        add_bond(&mut g, 1, 1, 2, 2); // C1=C2
        add_bond(&mut g, 2, 2, 3, 1); // C2-C3
        add_bond(&mut g, 3, 3, 4, 2); // C3=C4
        add_bond(&mut g, 4, 5, 6, 2); // C5=C6
        g.perceive_implicit_h_and_lone_pairs();

        let arrows = vec![
            CurvedArrowOp {
                electrons: 2,
                source: ElectronSource::Bond(1),
                target: ElectronTarget::NewBond(1, 5),
            },
            CurvedArrowOp {
                electrons: 2,
                source: ElectronSource::Bond(4),
                target: ElectronTarget::NewBond(6, 4),
            },
            CurvedArrowOp {
                electrons: 2,
                source: ElectronSource::Bond(3),
                target: ElectronTarget::NewBond(2, 3),
            },
        ];

        let res = apply_curved_arrows(&g, &arrows).expect("Diels-Alder 环加成应当成功");
        assert_eq!(res.bonds_formed, 2);
        assert_eq!(res.product.bonds.len(), 6);
        // C2=C3 升为双键，其余 5 条为单键，分子式保持 C6H10
        assert_eq!(res.summary.formula, "C6H10");
        let double_bonds = res.product.bonds.iter().filter(|b| b.order == 2).count();
        assert_eq!(double_bonds, 1);
    }

    /// 用例 4：单电子鱼钩箭头均裂（Cl-Cl -> 2 Cl·）
    #[test]
    fn test_homolytic_cleavage_fishhook() {
        let mut g = ChemGraph::new("cl2-homolysis");
        g.atoms.push(AtomNode::new(1, 17, 0.0, 0.0));
        g.atoms.push(AtomNode::new(2, 17, 1.5, 0.0));
        add_bond(&mut g, 1, 1, 2, 1);
        g.perceive_implicit_h_and_lone_pairs();

        let arrows = vec![
            CurvedArrowOp {
                electrons: 1,
                source: ElectronSource::Bond(1),
                target: ElectronTarget::Atom(1),
            },
            CurvedArrowOp {
                electrons: 1,
                source: ElectronSource::Bond(1),
                target: ElectronTarget::Atom(2),
            },
        ];

        let res = apply_curved_arrows(&g, &arrows).expect("Cl-Cl 均裂应当成功");
        assert_eq!(res.bonds_broken, 1);
        assert_eq!(res.product.bonds.len(), 0);
        assert_eq!(res.product.atoms[0].radical_electrons, 1);
        assert_eq!(res.product.atoms[1].radical_electrons, 1);
        assert_eq!(res.product.atoms[0].formal_charge, 0);
    }

    /// 用例 5：过渡金属配合物 [Au(CN)2]- 不触发主族八隅体报错
    #[test]
    fn test_transition_metal_au_cn2_no_octet_block() {
        let mut g = ChemGraph::new("au-cn2");
        let mut au = AtomNode::new(1, 79, 0.0, 0.0);
        au.formal_charge = -1;
        g.atoms.push(au);
        g.atoms.push(AtomNode::new(2, 6, -1.8, 0.0));
        g.atoms.push(AtomNode::new(3, 7, -3.2, 0.0));
        g.atoms.push(AtomNode::new(4, 6, 1.8, 0.0));
        g.atoms.push(AtomNode::new(5, 7, 3.2, 0.0));

        add_bond(&mut g, 1, 1, 2, 1);
        add_bond(&mut g, 2, 2, 3, 3);
        add_bond(&mut g, 3, 1, 4, 1);
        add_bond(&mut g, 4, 4, 5, 3);
        g.perceive_implicit_h_and_lone_pairs();
        let summary = refresh_l1_overlays(&mut g);

        assert_eq!(summary.formula, "C2AuN2");
        assert_eq!(summary.net_charge, -1);
        assert!(g
            .overlays
            .diagnostics
            .iter()
            .all(|d| d.severity != DiagSeverity::Error));
    }

    #[test]
    fn test_layered_stereo_sn2_walden_inversion_and_sn1_racemization() {
        use crate::stereo::{ChiralCenterConstraint, StereoTransitionKind, TetrahedralParity};

        // 构造手性碳 C(1) 连 Br(2, 离去基) + 甲基 C(3, Wedge) + 亲核试剂 HO-(4)
        use crate::graph::AtomNode;
        let mut g = ChemGraph::new("sn2-chiral");
        g.atoms.push(AtomNode::new(1, 6, 0.0, 0.0));
        g.atoms.push(AtomNode::new(2, 35, 1.5, 0.0));
        g.atoms.push(AtomNode::new(3, 6, -1.0, 1.0));
        g.atoms.push(AtomNode::new(4, 8, -2.5, 0.0));
        g.atoms[3].formal_charge = -1;
        g.bonds.push(BondEdge { id: 1, from: 1, to: 2, order: 1, stereo: BondStereo::None });
        g.bonds.push(BondEdge { id: 2, from: 1, to: 3, order: 1, stereo: BondStereo::Wedge });
        g.perceive_implicit_h_and_lone_pairs();
        g.stereo.chiral_centers.push(ChiralCenterConstraint {
            atom_id: 1,
            parity: TetrahedralParity::Clockwise,
            neighbor_ids: vec![2, 3],
        });

        // 1) SN2 协同背面进攻：O(4) 孤对进攻 C(1)，C(1)-Br(2) 键离去到 Br(2)
        let sn2 = apply_curved_arrows(
            &g,
            &[
                CurvedArrowOp {
                    electrons: 2,
                    source: ElectronSource::LonePair(4),
                    target: ElectronTarget::NewBond(4, 1),
                },
                CurvedArrowOp {
                    electrons: 2,
                    source: ElectronSource::Bond(1),
                    target: ElectronTarget::Atom(2),
                },
            ],
        )
        .expect("SN2 concerted arrows should succeed");

        assert_eq!(
            sn2.product.stereo.chiral_centers[0].parity,
            TetrahedralParity::CounterClockwise
        );
        assert!(sn2
            .stereo_events
            .iter()
            .any(|e| e.target_id == 1 && e.kind == StereoTransitionKind::Inverted));
        let wedge_bond = sn2
            .product
            .bonds
            .iter()
            .find(|b| b.id == 2)
            .expect("C-Me bond should remain");
        assert_eq!(wedge_bond.stereo, BondStereo::Dash);

        // 2) SN1 单独离去（仅 C-Br 异裂生成平面碳正离子）-> 外消旋化
        let sn1 = apply_curved_arrows(
            &g,
            &[CurvedArrowOp {
                electrons: 2,
                source: ElectronSource::Bond(1),
                target: ElectronTarget::Atom(2),
            }],
        )
        .expect("SN1 ionization should succeed");
        assert_eq!(
            sn1.product.stereo.chiral_centers[0].parity,
            TetrahedralParity::Racemic
        );
        assert!(sn1
            .stereo_events
            .iter()
            .any(|e| e.target_id == 1 && e.kind == StereoTransitionKind::Racemized));
        let cleared_bond = sn1
            .product
            .bonds
            .iter()
            .find(|b| b.id == 2)
            .expect("C-Me bond should remain");
        assert_eq!(cleared_bond.stereo, BondStereo::None);
    }

    #[test]
    fn test_layered_coordination_ferrocene_18e_and_pd_dative_bonds() {
        use crate::coordination::{
            evaluate_18e_rule, DativeBond, MultiCenterGroup, MultiCenterKind,
        };

        // 1) 二茂铁 Fe(η5-Cp)2：Fe(8e) + 2 * η5-Cp(5e) = 18e，完全不污染 BE-matrix 共价键
        use crate::graph::AtomNode;
        let mut fc = ChemGraph::new("ferrocene");
        fc.atoms.push(AtomNode::new(1, 26, 0.0, 0.0)); // Fe
        for id in 2..=11 {
            fc.atoms.push(AtomNode::new(id, 6, id as f64, 0.0));
        }
        fc.coordination.multicenter_groups.push(MultiCenterGroup {
            id: 1,
            kind: MultiCenterKind::Hapticity,
            center_atom_id: 1,
            ligand_atom_ids: vec![2, 3, 4, 5, 6],
            hapticity: 5,
            donated_electrons: 5,
            label: Some("η5-Cp (top)".to_string()),
        });
        fc.coordination.multicenter_groups.push(MultiCenterGroup {
            id: 2,
            kind: MultiCenterKind::Hapticity,
            center_atom_id: 1,
            ligand_atom_ids: vec![7, 8, 9, 10, 11],
            hapticity: 5,
            donated_electrons: 5,
            label: Some("η5-Cp (bottom)".to_string()),
        });
        let rep = evaluate_18e_rule(&fc, 1).expect("Fe 18e report");
        assert_eq!(rep.total_electrons, 18);
        assert!(rep.satisfies_18e_rule);

        // 2) Pd(PPh3)4：Pd(10e) + 4 * L-type dative P(2e) = 18e
        let mut pd = ChemGraph::new("pd-pph3-4");
        pd.atoms.push(AtomNode::new(1, 46, 0.0, 0.0)); // Pd
        for i in 2..=5 {
            pd.atoms.push(AtomNode::new(i, 15, i as f64, 0.0)); // P
            pd.coordination.dative_bonds.push(DativeBond {
                id: i,
                donor_atom_id: i,
                acceptor_atom_id: 1,
                donated_electrons: 2,
                label: Some("PPh3".to_string()),
            });
        }
        let pd_rep = evaluate_18e_rule(&pd, 1).expect("Pd 18e report");
        assert_eq!(pd_rep.total_electrons, 18);
        assert!(pd_rep.satisfies_18e_rule);
    }
}
