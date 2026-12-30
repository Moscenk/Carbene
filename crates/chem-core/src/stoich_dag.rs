use std::collections::{BTreeMap, VecDeque};
use serde::{Deserialize, Serialize};

use crate::be_matrix::CurvedArrowOp;
use crate::descriptors::compute_summary;
use crate::graph::ChemGraph;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CanvasNodeKind {
    Molecule,
    Intermediate,
    TransitionState,
    Reagent,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReactionArrowKind {
    Forward,
    Equilibrium,
    Resonance,
    Retrosynthesis,
    Nuclear,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CanvasNode {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    pub graph: ChemGraph,
    #[serde(default)]
    pub notes: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<CanvasNodeKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spin_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stoich_ratio: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stoich_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub iupac_en: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub common_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inchikey: Option<String>,
}

fn default_one_f64() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoichEntry {
    pub node_id: String,
    #[serde(default = "default_one_f64")]
    pub coeff: f64,
    #[serde(default = "default_one_f64")]
    pub equiv: f64,
    #[serde(default)]
    pub mass_g: Option<f64>,
    #[serde(default)]
    pub moles_mmol: f64,
    #[serde(default)]
    pub is_limiting: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReactionEdge {
    pub id: String,
    pub reactants: Vec<StoichEntry>,
    pub products: Vec<StoichEntry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub catalysts: Vec<StoichEntry>,
    pub yield_percent: f64, // 0.0..=100.0
    #[serde(default)]
    pub reagents_text: String,
    #[serde(default)]
    pub mechanism_arrows: Vec<CurvedArrowOp>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub arrow_kind: Option<ReactionArrowKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mechanism_atlas_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stoich_dirty: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allocation_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_share: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CanvasDocument {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub nodes: Vec<CanvasNode>,
    #[serde(default)]
    pub edges: Vec<ReactionEdge>,
}

/// 响应式多步合成路线 DAG 投料当量与理论产量级联计算引擎
///
/// 拓扑序遍历所有反应边：
/// 1. 起始原料若用户设置了 mass_g，则按 moles_mmol = (mass_g / MW) * 1000 计算；
/// 2. 若某节点同时是上游反应的产物，则自动承接上游产物的实际产出摩尔数与质量；
/// 3. 确定本步限量反应物（is_limiting = true，或第一顺位反应物），其余反应物按 equiv 级联算出所需摩尔数与克数；
/// 4. 下游产物按 `limiting_mmol * (prod.coeff / lim.coeff) * (yield_percent / 100.0)` 级联更新理论产量。
pub fn recompute_stoich_dag(doc: &mut CanvasDocument) {
    let mut mw_map: BTreeMap<String, f64> = BTreeMap::new();
    for node in &doc.nodes {
        let s = compute_summary(&node.graph);
        mw_map.insert(node.id.clone(), s.mol_weight.max(1.0));
    }

    // 构建节点->出边与入度，进行 Kahn 拓扑排序
    let mut in_degree: BTreeMap<String, usize> = BTreeMap::new();
    let mut edge_in_degree: Vec<usize> = vec![0; doc.edges.len()];
    let mut producer_edge: BTreeMap<String, usize> = BTreeMap::new();

    for (e_idx, edge) in doc.edges.iter().enumerate() {
        for p in &edge.products {
            producer_edge.insert(p.node_id.clone(), e_idx);
            *in_degree.entry(p.node_id.clone()).or_insert(0) += 1;
        }
    }

    let mut adj_edges: Vec<Vec<usize>> = vec![Vec::new(); doc.edges.len()];
    for (e_idx, edge) in doc.edges.iter().enumerate() {
        for r in &edge.reactants {
            if let Some(&prev_e) = producer_edge.get(&r.node_id) {
                if prev_e != e_idx {
                    adj_edges[prev_e].push(e_idx);
                    edge_in_degree[e_idx] += 1;
                }
            }
        }
    }

    let mut queue = VecDeque::new();
    for (e_idx, &deg) in edge_in_degree.iter().enumerate() {
        if deg == 0 {
            queue.push_back(e_idx);
        }
    }

    let mut order = Vec::with_capacity(doc.edges.len());
    while let Some(u) = queue.pop_front() {
        order.push(u);
        for &v in &adj_edges[u] {
            edge_in_degree[v] -= 1;
            if edge_in_degree[v] == 0 {
                queue.push_back(v);
            }
        }
    }
    // 兜底：若存在环路则按原顺序补齐
    if order.len() < doc.edges.len() {
        for i in 0..doc.edges.len() {
            if !order.contains(&i) {
                order.push(i);
            }
        }
    }

    // 统计复合反应中每个节点作为反应物被多少条出边共享（用于竞争分流 / 优先级余量分配）
    let mut node_stoich_mode: BTreeMap<String, String> = BTreeMap::new();
    for node in &doc.nodes {
        if let Some(mode) = &node.stoich_mode {
            node_stoich_mode.insert(node.id.clone(), mode.clone());
        }
    }

    let mut split_groups: BTreeMap<String, Vec<(usize, f64)>> = BTreeMap::new();
    for &e_idx in &order {
        let edge = &doc.edges[e_idx];
        let alloc_mode = edge.allocation_mode.as_deref().unwrap_or("split_ratio");
        if alloc_mode != "split_ratio" {
            continue;
        }
        let share = edge.branch_share.filter(|v| v.is_finite() && *v > 0.0).unwrap_or(1.0);
        for r in &edge.reactants {
            if node_stoich_mode.get(&r.node_id).map(|s| s.as_str()) == Some("excess") {
                continue;
            }
            split_groups.entry(r.node_id.clone()).or_default().push((e_idx, share));
        }
    }
    let mut split_share_map: BTreeMap<(String, usize), f64> = BTreeMap::new();
    for (nid, entries) in &split_groups {
        if entries.len() >= 2 {
            let total_w: f64 = entries.iter().map(|(_, w)| *w).sum();
            let denom = if total_w > 1e-9 { total_w } else { entries.len() as f64 };
            for (e_idx, w) in entries {
                split_share_map.insert((nid.clone(), *e_idx), *w / denom);
            }
        }
    }

    // 记录由上游产出的节点可用摩尔数 (mmol) 与优先级模式剩余池
    let mut upstream_mmol: BTreeMap<String, f64> = BTreeMap::new();
    let mut remaining_pool_mmol: BTreeMap<String, f64> = BTreeMap::new();

    for e_idx in order {
        let edge = &mut doc.edges[e_idx];
        if edge.reactants.is_empty() {
            continue;
        }
        let alloc_mode = edge.allocation_mode.as_deref().unwrap_or("split_ratio").to_string();

        // 计算某节点对当前边可用的上游/共享池摩尔数
        let avail_for_edge = |nid: &str,
                              up: &BTreeMap<String, f64>,
                              rem: &BTreeMap<String, f64>|
         -> Option<f64> {
            let base = if alloc_mode == "priority_cascade" {
                rem.get(nid).copied().or_else(|| up.get(nid).copied())
            } else {
                up.get(nid).copied()
            }?;
            if alloc_mode == "split_ratio" {
                if let Some(&frac) = split_share_map.get(&(nid.to_string(), e_idx)) {
                    return Some((base * frac).max(0.0));
                }
            }
            Some(base.max(0.0))
        };

        // 1. 汇聚型多步 DAG：在所有上游反应物中取 (avail_mmol / coeff) 最小者作为真实限量试剂
        let mut lim_idx: Option<usize> = None;
        let mut best_extent = f64::INFINITY;
        for (idx, r) in edge.reactants.iter().enumerate() {
            if let Some(avail) = avail_for_edge(&r.node_id, &upstream_mmol, &remaining_pool_mmol) {
                let ext = avail / r.coeff.max(1e-6);
                if ext < best_extent {
                    best_extent = ext;
                    lim_idx = Some(idx);
                }
            }
        }
        let lim_idx = lim_idx
            .or_else(|| edge.reactants.iter().position(|r| r.is_limiting))
            .unwrap_or(0);

        for (idx, r) in edge.reactants.iter_mut().enumerate() {
            r.is_limiting = idx == lim_idx;
        }

        let lim_node_id = edge.reactants[lim_idx].node_id.clone();
        let lim_mw = *mw_map.get(&lim_node_id).unwrap_or(&100.0);
        let lim_coeff = edge.reactants[lim_idx].coeff.max(1e-6);

        let lim_mmol = if let Some(inherited) =
            avail_for_edge(&lim_node_id, &upstream_mmol, &remaining_pool_mmol)
        {
            edge.reactants[lim_idx].moles_mmol = round4(inherited);
            edge.reactants[lim_idx].mass_g = Some(round4((inherited / 1000.0) * lim_mw));
            inherited
        } else {
            let raw_mmol = if let Some(mass_g) = edge.reactants[lim_idx].mass_g {
                (mass_g / lim_mw) * 1000.0
            } else {
                edge.reactants[lim_idx].moles_mmol.max(1.0)
            };
            // 若该起始限量底物同时参与多条 split_ratio 出边，按分流权重切分可用物料池（防止重复消费）
            let eff_mmol = if alloc_mode == "split_ratio" {
                if let Some(&frac) = split_share_map.get(&(lim_node_id.clone(), e_idx)) {
                    raw_mmol * frac
                } else {
                    raw_mmol
                }
            } else if alloc_mode == "priority_cascade" {
                *remaining_pool_mmol.entry(lim_node_id.clone()).or_insert(raw_mmol)
            } else {
                raw_mmol
            };
            edge.reactants[lim_idx].moles_mmol = round4(eff_mmol);
            edge.reactants[lim_idx].mass_g = Some(round4((eff_mmol / 1000.0) * lim_mw));
            eff_mmol
        };

        let reaction_extent_mmol = lim_mmol / lim_coeff;

        // 2. 更新同一步的其余协同试剂/反应物：严禁默认 equiv=1.0 覆盖配平后的化学计量比 coeff/lim_coeff
        for (idx, r) in edge.reactants.iter_mut().enumerate() {
            if idx == lim_idx {
                r.equiv = 1.0;
                continue;
            }
            let mw = *mw_map.get(&r.node_id).unwrap_or(&100.0);
            if let Some(u_mmol) = avail_for_edge(&r.node_id, &upstream_mmol, &remaining_pool_mmol) {
                r.moles_mmol = round4(u_mmol);
                r.mass_g = Some(round4((u_mmol / 1000.0) * mw));
                r.equiv = if lim_mmol > 1e-9 {
                    round4(u_mmol / lim_mmol)
                } else {
                    1.0
                };
                continue;
            }
            let stoich_ratio = r.coeff.max(1e-6) / lim_coeff;
            let is_default_unit_equiv = (r.equiv - 1.0).abs() < 1e-6 && (stoich_ratio - 1.0).abs() > 1e-6;
            let eq = if !(r.equiv.is_finite() && r.equiv > 0.0) || is_default_unit_equiv {
                r.equiv = round4(stoich_ratio);
                stoich_ratio
            } else {
                r.equiv.max(0.001)
            };
            let mmol = lim_mmol * eq;
            r.moles_mmol = round4(mmol);
            r.mass_g = Some(round4((mmol / 1000.0) * mw));
        }

        if alloc_mode == "priority_cascade" {
            for r in &edge.reactants {
                let consumed = reaction_extent_mmol * r.coeff.max(1e-6);
                let cur = remaining_pool_mmol
                    .get(&r.node_id)
                    .copied()
                    .or_else(|| upstream_mmol.get(&r.node_id).copied())
                    .unwrap_or(r.moles_mmol);
                remaining_pool_mmol.insert(r.node_id.clone(), (cur - consumed).max(0.0));
            }
        }

        // 3. 按单步收率级联更新本步全部产物，并注入 upstream_mmol 供下一步承接
        let yield_factor = (edge.yield_percent.clamp(0.0, 100.0)) / 100.0;
        for p in &mut edge.products {
            let mw = *mw_map.get(&p.node_id).unwrap_or(&100.0);
            let prod_mmol = reaction_extent_mmol * p.coeff.max(1e-6) * yield_factor;
            p.moles_mmol = round4(prod_mmol);
            p.mass_g = Some(round4((prod_mmol / 1000.0) * mw));
            *upstream_mmol.entry(p.node_id.clone()).or_insert(0.0) += prod_mmol;
        }
    }
}

fn round4(v: f64) -> f64 {
    (v * 10000.0).round() / 10000.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::graph::{AtomNode, BondEdge, BondStereo};

    fn make_node(id: &str, c_count: u8) -> CanvasNode {
        let mut g = ChemGraph::new(id);
        for i in 1..=c_count {
            g.atoms.push(AtomNode::new(i as u32, 6, i as f64 * 40.0, 0.0));
            if i > 1 {
                g.bonds.push(BondEdge {
                    id: (i - 1) as u32,
                    from: (i - 1) as u32,
                    to: i as u32,
                    order: 1,
                    stereo: BondStereo::None,
                });
            }
        }
        g.perceive_implicit_h_and_lone_pairs();
        CanvasNode {
            id: id.to_string(),
            title: id.to_string(),
            x: 0.0,
            y: 0.0,
            graph: g,
            notes: String::new(),
            kind: None,
            spin_label: None,
            stoich_ratio: None,
            stoich_mode: None,
            iupac_en: None,
            common_name: None,
            inchikey: None,
        }
    }

    /// 里程碑 2 验收用例：3 步串联合成路线，修改第 1 步投料克数与第 2 步收率，第 3 步产量精确级联更新
    #[test]
    fn test_three_step_synthesis_dag_cascade() {
        let mut doc = CanvasDocument {
            id: "route-3step".into(),
            title: "3 步串联路线".into(),
            nodes: vec![
                make_node("n1", 4), // C4H10 MW ~58.12
                make_node("n2", 5), // C5H12 MW ~72.15
                make_node("n3", 6), // C6H14 MW ~86.18
                make_node("n4", 7), // C7H16 MW ~100.20
            ],
            edges: vec![
                ReactionEdge {
                    id: "e1".into(),
                    reactants: vec![StoichEntry {
                        node_id: "n1".into(),
                        coeff: 1.0,
                        equiv: 1.0,
                        mass_g: Some(5.812), // ~100 mmol
                        moles_mmol: 0.0,
                        is_limiting: true,
                    }],
                    products: vec![StoichEntry {
                        node_id: "n2".into(),
                        coeff: 1.0,
                        equiv: 1.0,
                        mass_g: None,
                        moles_mmol: 0.0,
                        is_limiting: false,
                    }],
                    catalysts: vec![],
                    yield_percent: 80.0, // -> 80 mmol
                    reagents_text: "Step 1".into(),
                    mechanism_arrows: vec![],
                    arrow_kind: None,
                    mechanism_atlas_id: None,
                    step_label: None,
                    stoich_dirty: None,
                    allocation_mode: None,
                    branch_share: None,
                },
                ReactionEdge {
                    id: "e2".into(),
                    reactants: vec![StoichEntry {
                        node_id: "n2".into(),
                        coeff: 1.0,
                        equiv: 1.0,
                        mass_g: None,
                        moles_mmol: 0.0,
                        is_limiting: true,
                    }],
                    products: vec![StoichEntry {
                        node_id: "n3".into(),
                        coeff: 1.0,
                        equiv: 1.0,
                        mass_g: None,
                        moles_mmol: 0.0,
                        is_limiting: false,
                    }],
                    catalysts: vec![],
                    yield_percent: 50.0, // -> 40 mmol
                    reagents_text: "Step 2".into(),
                    mechanism_arrows: vec![],
                    arrow_kind: None,
                    mechanism_atlas_id: None,
                    step_label: None,
                    stoich_dirty: None,
                    allocation_mode: None,
                    branch_share: None,
                },
                ReactionEdge {
                    id: "e3".into(),
                    reactants: vec![StoichEntry {
                        node_id: "n3".into(),
                        coeff: 1.0,
                        equiv: 1.0,
                        mass_g: None,
                        moles_mmol: 0.0,
                        is_limiting: true,
                    }],
                    products: vec![StoichEntry {
                        node_id: "n4".into(),
                        coeff: 1.0,
                        equiv: 1.0,
                        mass_g: None,
                        moles_mmol: 0.0,
                        is_limiting: false,
                    }],
                    catalysts: vec![],
                    yield_percent: 90.0, // -> 36 mmol
                    reagents_text: "Step 3".into(),
                    mechanism_arrows: vec![],
                    arrow_kind: None,
                    mechanism_atlas_id: None,
                    step_label: None,
                    stoich_dirty: None,
                    allocation_mode: None,
                    branch_share: None,
                },
            ],
        };

        recompute_stoich_dag(&mut doc);
        let final_mmol = doc.edges[2].products[0].moles_mmol;
        assert!((final_mmol - 36.0).abs() < 0.2, "got {final_mmol}");

        // 修改第 2 步收率从 50% -> 100%，第 3 步产量应立刻翻倍到 ~72 mmol
        doc.edges[1].yield_percent = 100.0;
        recompute_stoich_dag(&mut doc);
        let updated_mmol = doc.edges[2].products[0].moles_mmol;
        assert!((updated_mmol - 72.0).abs() < 0.3, "got {updated_mmol}");
    }

    #[test]
    fn test_b3_coeff_and_compound_split_conservation() {
        let mut doc = CanvasDocument {
            id: "b3-split".into(),
            title: "B3 + Split".into(),
            nodes: vec![
                make_node("a", 1),
                make_node("b", 2),
                make_node("p1", 3),
                make_node("p2", 4),
            ],
            edges: vec![
                ReactionEdge {
                    id: "e1".into(),
                    reactants: vec![
                        StoichEntry { node_id: "a".into(), coeff: 1.0, equiv: 1.0, mass_g: None, moles_mmol: 10.0, is_limiting: true },
                        StoichEntry { node_id: "b".into(), coeff: 3.0, equiv: 1.0, mass_g: None, moles_mmol: 0.0, is_limiting: false },
                    ],
                    products: vec![StoichEntry { node_id: "p1".into(), coeff: 1.0, equiv: 1.0, mass_g: None, moles_mmol: 0.0, is_limiting: false }],
                    catalysts: vec![],
                    yield_percent: 100.0,
                    reagents_text: "branch1".into(),
                    mechanism_arrows: vec![],
                    arrow_kind: None,
                    mechanism_atlas_id: None,
                    step_label: None,
                    stoich_dirty: None,
                    allocation_mode: Some("split_ratio".into()),
                    branch_share: Some(0.7),
                },
                ReactionEdge {
                    id: "e2".into(),
                    reactants: vec![StoichEntry { node_id: "a".into(), coeff: 1.0, equiv: 1.0, mass_g: None, moles_mmol: 10.0, is_limiting: true }],
                    products: vec![StoichEntry { node_id: "p2".into(), coeff: 1.0, equiv: 1.0, mass_g: None, moles_mmol: 0.0, is_limiting: false }],
                    catalysts: vec![],
                    yield_percent: 100.0,
                    reagents_text: "branch2".into(),
                    mechanism_arrows: vec![],
                    arrow_kind: None,
                    mechanism_atlas_id: None,
                    step_label: None,
                    stoich_dirty: None,
                    allocation_mode: Some("split_ratio".into()),
                    branch_share: Some(0.3),
                },
            ],
        };
        recompute_stoich_dag(&mut doc);
        assert!((doc.edges[0].products[0].moles_mmol - 7.0).abs() < 1e-3);
        assert!((doc.edges[1].products[0].moles_mmol - 3.0).abs() < 1e-3);
        assert!((doc.edges[0].reactants[1].equiv - 3.0).abs() < 1e-3);
        assert!((doc.edges[0].reactants[1].moles_mmol - 21.0).abs() < 1e-3);
    }

    #[test]
    fn test_catalysts_and_optional_notes_preserved() {
        let json = r#"{
            "id": "cat-doc",
            "title": "Catalyst Preservation",
            "nodes": [
                {"id": "n1", "title": "KClO3", "x": 0, "y": 0, "graph": {"id": "n1", "revision": 1, "atoms": [], "bonds": []}},
                {"id": "cat1", "title": "MnO2", "x": 100, "y": 0, "graph": {"id": "cat1", "revision": 1, "atoms": [], "bonds": []}},
                {"id": "p1", "title": "KCl", "x": 200, "y": 0, "graph": {"id": "p1", "revision": 1, "atoms": [], "bonds": []}}
            ],
            "edges": [
                {
                    "id": "e1",
                    "reactants": [{"node_id": "n1", "coeff": 2, "equiv": 1, "mass_g": 1.0, "moles_mmol": 0, "is_limiting": true}],
                    "products": [{"node_id": "p1", "coeff": 2, "equiv": 1, "mass_g": null, "moles_mmol": 0, "is_limiting": false}],
                    "catalysts": [{"node_id": "cat1", "coeff": 1, "equiv": 0.1, "mass_g": null, "moles_mmol": 0, "is_limiting": false}],
                    "yield_percent": 98.0
                }
            ]
        }"#;
        let mut doc: CanvasDocument = serde_json::from_str(json).expect("should parse without notes");
        recompute_stoich_dag(&mut doc);
        assert_eq!(doc.edges[0].catalysts.len(), 1);
        assert_eq!(doc.edges[0].catalysts[0].node_id, "cat1");
    }

    #[test]
    fn test_nuclear_arrow_kind_serde_roundtrip() {
        let json = r#"{
            "id": "nuc-doc",
            "title": "Nuclear Arrow Test",
            "nodes": [
                {"id": "u1", "title": "235U", "x": 0, "y": 0, "graph": {"id": "u1", "revision": 1, "atoms": [{"id": 1, "atomic_num": 92, "formal_charge": 0, "lone_pairs": 0, "radical_electrons": 0, "implicit_h": 0, "pos_2d": [0.0, 0.0], "pos_3d": null, "isotope": 235}], "bonds": []}},
                {"id": "p1", "title": "141Ba", "x": 200, "y": 0, "graph": {"id": "p1", "revision": 1, "atoms": [{"id": 1, "atomic_num": 56, "formal_charge": 0, "lone_pairs": 0, "radical_electrons": 0, "implicit_h": 0, "pos_2d": [0.0, 0.0], "pos_3d": null, "isotope": 141}], "bonds": []}}
            ],
            "edges": [
                {
                    "id": "e-nuc",
                    "reactants": [{"node_id": "u1", "coeff": 1, "equiv": 1, "mass_g": null, "moles_mmol": 1, "is_limiting": true}],
                    "products": [{"node_id": "p1", "coeff": 1, "equiv": 1, "mass_g": null, "moles_mmol": 1, "is_limiting": false}],
                    "yield_percent": 100.0,
                    "arrow_kind": "nuclear"
                }
            ]
        }"#;
        let doc: CanvasDocument = serde_json::from_str(json).expect("parse nuclear arrow doc");
        assert_eq!(doc.edges[0].arrow_kind, Some(ReactionArrowKind::Nuclear));
        assert_eq!(doc.nodes[0].graph.atoms[0].isotope, Some(235));
        let out = serde_json::to_string(&doc).expect("serialize nuclear arrow doc");
        assert!(out.contains("\"nuclear\""), "expected nuclear arrow kind in {}", out);
    }
}
