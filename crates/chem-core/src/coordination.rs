use std::collections::HashSet;
use serde::{Deserialize, Serialize};

use crate::elements::element_by_num;
use crate::graph::ChemGraph;

/// 零级配位键（L-type dative bond，如 PPh3→Pd、CO→Cr、H2O→Cu）：
/// 不计入 BE-matrix 共价键级，避免污染主族电子守恒与八隅体校验。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DativeBond {
    pub id: u32,
    pub donor_atom_id: u32,
    pub acceptor_atom_id: u32,
    /// 配体提供的电子数（中性配体法通常为 2）
    #[serde(default = "default_two")]
    pub donated_electrons: u8,
    #[serde(default)]
    pub label: Option<String>,
}

fn default_two() -> u8 {
    2
}

/// 非经典多中心键类型
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MultiCenterKind {
    /// 金属有机 η^n 哈普托配位（如二茂铁 η5-Cp、蔡斯盐 η2-C2H4）
    Hapticity,
    /// 缺电子三中心二电子键（如乙硼烷 B-H-B 3c-2e 桥键）
    ThreeCenterTwoElectron,
    /// 抓氢键（M···H-C agostic interaction）
    Agostic,
}

/// 虚拟多中心配位/桥键节点
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MultiCenterGroup {
    pub id: u32,
    pub kind: MultiCenterKind,
    /// 中心金属原子 ID（或 3c-2e 中的桥联原子 ID）
    pub center_atom_id: u32,
    /// 参与多中心成键的配体原子 ID 列表
    #[serde(default)]
    pub ligand_atom_ids: Vec<u32>,
    /// 哈普托数 η^n（例如 Cp 为 5，烯烃为 2）
    #[serde(default)]
    pub hapticity: u8,
    /// 中性配体法下该多中心基团向中心提供的电子数（例如 η5-Cp 为 5e，η2-C2H4 为 2e）
    #[serde(default = "default_two")]
    pub donated_electrons: u8,
    #[serde(default)]
    pub label: Option<String>,
}

/// 扩展配位与非经典多中心键层（完全独立于 BE-matrix）
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoordinationLayer {
    #[serde(default)]
    pub dative_bonds: Vec<DativeBond>,
    #[serde(default)]
    pub multicenter_groups: Vec<MultiCenterGroup>,
}

impl CoordinationLayer {
    pub fn is_empty(&self) -> bool {
        self.dative_bonds.is_empty() && self.multicenter_groups.is_empty()
    }
}

/// 有机金属 18 电子规则核算报告（中性配体法 / CBC）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ElectronCountReport {
    pub metal_atom_id: u32,
    pub symbol: String,
    pub metal_valence_electrons: i16,
    pub covalent_x_electrons: i16,
    pub dative_l_electrons: i16,
    pub multicenter_electrons: i16,
    pub formal_charge_adjustment: i16,
    pub total_electrons: i16,
    pub satisfies_18e_rule: bool,
    pub summary: String,
}

/// 按中性配体法（Green CBC）核算指定中心原子的总价电子数，兼顾共价 X 配体、零级 L 配位键与 η^n 多中心配体
pub fn evaluate_18e_rule(graph: &ChemGraph, metal_atom_id: u32) -> Option<ElectronCountReport> {
    let atom = graph.atoms.iter().find(|a| a.id == metal_atom_id)?;
    let elem = element_by_num(atom.atomic_num);
    let metal_ve = elem.valence_electrons as i16;
    let charge_adj = -(atom.formal_charge as i16);

    // 共价键（X-type 单键供 1e，双键卡宾/氧供 2e，三键供 3e）
    let covalent_x: i16 = graph
        .bonds
        .iter()
        .filter(|b| b.from == metal_atom_id || b.to == metal_atom_id)
        .map(|b| b.order as i16)
        .sum();

    // 零级配位键（L-type，通常每条供 2e）
    let dative_l: i16 = graph
        .coordination
        .dative_bonds
        .iter()
        .filter(|d| d.acceptor_atom_id == metal_atom_id)
        .map(|d| d.donated_electrons as i16)
        .sum();

    // 多中心配体（如 η5-Cp 中性供 5e，η2-烯烃供 2e）
    let multicenter_e: i16 = graph
        .coordination
        .multicenter_groups
        .iter()
        .filter(|m| m.center_atom_id == metal_atom_id)
        .map(|m| m.donated_electrons as i16)
        .sum();

    let total = metal_ve + charge_adj + covalent_x + dative_l + multicenter_e;
    let satisfies = total == 18;
    let summary = format!(
        "{}(#{}): 金属价电子 {}e + 共价 {}e + 配位 {}e + 多中心 {}e + 电荷修正 {:+}e = {}e ({})",
        elem.symbol,
        metal_atom_id,
        metal_ve,
        covalent_x,
        dative_l,
        multicenter_e,
        charge_adj,
        total,
        if satisfies {
            "满足 18 电子稳定规则"
        } else {
            "非 18 电子配合物"
        }
    );

    Some(ElectronCountReport {
        metal_atom_id,
        symbol: elem.symbol.to_string(),
        metal_valence_electrons: metal_ve,
        covalent_x_electrons: covalent_x,
        dative_l_electrons: dative_l,
        multicenter_electrons: multicenter_e,
        formal_charge_adjustment: charge_adj,
        total_electrons: total,
        satisfies_18e_rule: satisfies,
        summary,
    })
}

/// 反应后清理指向已删除原子的悬空配位引用，保持合法配位层与多中心键零污染
pub fn reconcile_coordination_after_reaction(product: &mut ChemGraph) {
    let valid_atoms: HashSet<u32> = product.atoms.iter().map(|a| a.id).collect();
    product
        .coordination
        .dative_bonds
        .retain(|d| valid_atoms.contains(&d.donor_atom_id) && valid_atoms.contains(&d.acceptor_atom_id));
    for mc in &mut product.coordination.multicenter_groups {
        mc.ligand_atom_ids.retain(|id| valid_atoms.contains(id));
    }
    product
        .coordination
        .multicenter_groups
        .retain(|mc| valid_atoms.contains(&mc.center_atom_id) && !mc.ligand_atom_ids.is_empty());
}
