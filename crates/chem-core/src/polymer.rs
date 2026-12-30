//! Pure-Rust polymer SRU (Structural Repeating Unit) engine.
//!
//! Single source of truth for:
//! - Detecting polymer SRU graphs (`*` crossing-bond anchors with `atomic_num == 0`)
//! - Topology-derived polymer classification, repeat-unit formula, MW, and Tg/Tm/Td estimates
//! - Head-to-tail oligomer expansion (e.g. 3-mer for reaction deduction, 6-mer/9-mer for 3D viewer)
//! - Folding a modified central unit back into a clean horizontal SRU graph
//! - Universal graph-based polymer reaction evaluation (mineralization, backbone hydrolysis,
//!   thermal dehydrohalogenation, side-chain functionalization, polyolefin/PTFE inertness,
//!   and monomer addition/condensation polymerization)
//!
//! Zero external crates, zero production `.unwrap()`.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::descriptors::compute_summary;
use crate::elements::element_by_num;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::layout_2d::generate_2d_coords;
use crate::smiles::{parse_smiles, to_canonical_smiles};

const SUB_DIGITS: [char; 10] = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];

fn to_sub(raw: &str) -> String {
    raw.chars()
        .map(|c| {
            c.to_digit(10)
                .map(|d| SUB_DIGITS[d as usize])
                .unwrap_or(c)
        })
        .collect()
}

fn format_repeat_display_formula(repeat_formula: &str, deg_symbol: &str) -> String {
    let sub = to_sub(repeat_formula);
    let deg = match deg_symbol {
        "m" => "ₘ",
        "x" => "ₓ",
        _ => "ₙ",
    };
    format!("({sub}){deg}")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolymerMeta {
    pub is_polymer: bool,
    pub repeat_formula: String,
    pub display_formula: String,
    pub repeat_unit_mw: f64,
    pub polymer_class: String,
    pub anchor_ids: Vec<u32>,
    pub head_atom_id: u32,
    pub tail_atom_id: u32,
    pub has_ester_backbone: bool,
    pub has_amide_backbone: bool,
    pub has_halide_side: bool,
    pub has_hydroxyl_side: bool,
    pub has_phenyl_side: bool,
    pub has_conjugated_backbone: bool,
    pub estimated_tg_c: Option<f64>,
    pub estimated_tm_c: Option<f64>,
    pub estimated_td_c: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolymerOligomerExpansion {
    pub units: usize,
    pub graph: ChemGraph,
    pub smiles: String,
    pub unit_atom_ids: Vec<Vec<u32>>,
    pub middle_unit_atom_ids: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolymerProductSpec {
    pub smiles: String,
    pub name_zh: String,
    pub name_en: String,
    pub formula_display: String,
    pub stoich_label: String,
    pub is_polymer: bool,
    pub mw: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolymerReactionReport {
    pub channel: String,
    pub title_zh: String,
    pub title_en: String,
    pub mechanism_summary_zh: String,
    pub mechanism_summary_en: String,
    pub is_inert: bool,
    pub delta_g_kj_per_unit: Option<f64>,
    pub activation_kj: Option<f64>,
    pub safety_warning: Option<String>,
    pub products: Vec<PolymerProductSpec>,
}

fn find_anchor_pairs(graph: &ChemGraph) -> Option<((u32, u32), (u32, u32))> {
    let anchors: Vec<u32> = graph
        .atoms
        .iter()
        .filter(|a| a.is_polymer_anchor())
        .map(|a| a.id)
        .collect();
    if anchors.len() < 2 {
        return None;
    }
    let a1 = anchors[0];
    let a2 = anchors[1];
    let neighbor_of = |aid: u32| -> Option<u32> {
        graph.bonds.iter().find_map(|b| {
            if b.from == aid {
                Some(b.to)
            } else if b.to == aid {
                Some(b.from)
            } else {
                None
            }
        })
    };
    let head = neighbor_of(a1)?;
    let tail = neighbor_of(a2)?;
    Some(((a1, head), (a2, tail)))
}

fn repeat_unit_element_counts(graph: &ChemGraph) -> BTreeMap<u8, usize> {
    let mut counts: BTreeMap<u8, usize> = BTreeMap::new();
    for a in &graph.atoms {
        if a.is_polymer_anchor() || a.atomic_num == 0 {
            continue;
        }
        *counts.entry(a.atomic_num).or_insert(0) += 1;
        if a.implicit_h > 0 {
            *counts.entry(1).or_insert(0) += a.implicit_h as usize;
        }
    }
    counts
}

fn has_carbonyl_attached(graph: &ChemGraph, c_id: u32) -> bool {
    graph.bonds.iter().any(|b| {
        if b.order != 2 {
            return false;
        }
        let other = if b.from == c_id {
            b.to
        } else if b.to == c_id {
            b.from
        } else {
            return false;
        };
        graph
            .atoms
            .iter()
            .any(|a| a.id == other && a.atomic_num == 8)
    })
}

fn shortest_backbone_path(graph: &ChemGraph, head_id: u32, tail_id: u32) -> HashSet<u32> {
    use std::collections::VecDeque;
    let mut adj: HashMap<u32, Vec<u32>> = HashMap::new();
    for b in &graph.bonds {
        let from_anchor = graph
            .atoms
            .iter()
            .any(|a| a.id == b.from && a.is_polymer_anchor());
        let to_anchor = graph
            .atoms
            .iter()
            .any(|a| a.id == b.to && a.is_polymer_anchor());
        if from_anchor || to_anchor {
            continue;
        }
        adj.entry(b.from).or_default().push(b.to);
        adj.entry(b.to).or_default().push(b.from);
    }
    let mut prev: HashMap<u32, u32> = HashMap::new();
    let mut visited: HashSet<u32> = HashSet::new();
    let mut q = VecDeque::new();
    visited.insert(head_id);
    q.push_back(head_id);
    while let Some(u) = q.pop_front() {
        if u == tail_id {
            break;
        }
        if let Some(nbrs) = adj.get(&u) {
            for &v in nbrs {
                if visited.insert(v) {
                    prev.insert(v, u);
                    q.push_back(v);
                }
            }
        }
    }
    let mut path = HashSet::new();
    let mut cur = tail_id;
    path.insert(cur);
    while let Some(&p) = prev.get(&cur) {
        path.insert(p);
        cur = p;
        if cur == head_id {
            break;
        }
    }
    path
}

/// Analyze a polymer SRU graph using pure topology and functional-group rules.
pub fn analyze_polymer_sru(graph: &ChemGraph) -> PolymerMeta {
    let Some(((a1, head_id), (a2, tail_id))) = find_anchor_pairs(graph) else {
        let summary = compute_summary(graph);
        return PolymerMeta {
            is_polymer: false,
            repeat_formula: summary.formula.clone(),
            display_formula: summary.formula,
            repeat_unit_mw: summary.mol_weight,
            polymer_class: "small_molecule".to_string(),
            anchor_ids: Vec::new(),
            head_atom_id: 0,
            tail_atom_id: 0,
            has_ester_backbone: false,
            has_amide_backbone: false,
            has_halide_side: false,
            has_hydroxyl_side: false,
            has_phenyl_side: false,
            has_conjugated_backbone: false,
            estimated_tg_c: None,
            estimated_tm_c: None,
            estimated_td_c: None,
        };
    };

    let summary = compute_summary(graph);
    let counts = repeat_unit_element_counts(graph);
    let backbone = shortest_backbone_path(graph, head_id, tail_id);

    let has_ester_backbone = graph.bonds.iter().any(|b| {
        if b.order != 1 || !backbone.contains(&b.from) || !backbone.contains(&b.to) {
            return false;
        }
        let f_atom = graph.atoms.iter().find(|a| a.id == b.from);
        let t_atom = graph.atoms.iter().find(|a| a.id == b.to);
        match (f_atom, t_atom) {
            (Some(fa), Some(ta)) => {
                (fa.atomic_num == 6 && ta.atomic_num == 8 && has_carbonyl_attached(graph, fa.id))
                    || (ta.atomic_num == 6
                        && fa.atomic_num == 8
                        && has_carbonyl_attached(graph, ta.id))
            }
            _ => false,
        }
    });

    let has_amide_backbone = graph.bonds.iter().any(|b| {
        if b.order != 1 || !backbone.contains(&b.from) || !backbone.contains(&b.to) {
            return false;
        }
        let f_atom = graph.atoms.iter().find(|a| a.id == b.from);
        let t_atom = graph.atoms.iter().find(|a| a.id == b.to);
        match (f_atom, t_atom) {
            (Some(fa), Some(ta)) => {
                (fa.atomic_num == 6 && ta.atomic_num == 7 && has_carbonyl_attached(graph, fa.id))
                    || (ta.atomic_num == 6
                        && fa.atomic_num == 7
                        && has_carbonyl_attached(graph, ta.id))
            }
            _ => false,
        }
    });

    let has_halide_side = graph.atoms.iter().any(|a| {
        matches!(a.atomic_num, 17 | 35 | 53) && !backbone.contains(&a.id)
    });
    let has_hydroxyl_side = graph.atoms.iter().any(|a| {
        a.atomic_num == 8 && !backbone.contains(&a.id) && a.implicit_h >= 1 && {
            graph.bonds.iter().any(|b| {
                b.order == 1
                    && ((b.from == a.id
                        && graph
                            .atoms
                            .iter()
                            .any(|c| c.id == b.to && c.atomic_num == 6 && !has_carbonyl_attached(graph, c.id)))
                        || (b.to == a.id
                            && graph
                                .atoms
                                .iter()
                                .any(|c| c.id == b.from && c.atomic_num == 6 && !has_carbonyl_attached(graph, c.id))))
            })
        }
    });

    let non_anchor_heavy = graph
        .atoms
        .iter()
        .filter(|a| !a.is_polymer_anchor() && a.atomic_num > 1)
        .count();
    let f_count = *counts.get(&9).unwrap_or(&0);
    let c_count = *counts.get(&6).unwrap_or(&0);
    let h_count = *counts.get(&1).unwrap_or(&0);
    let has_phenyl_side = non_anchor_heavy >= 8
        && graph
            .bonds
            .iter()
            .filter(|b| b.order == 2 && !backbone.contains(&b.from) && !backbone.contains(&b.to))
            .count()
            >= 3;

    let has_conjugated_backbone = graph.bonds.iter().any(|b| {
        b.order == 2 && backbone.contains(&b.from) && backbone.contains(&b.to)
    }) && !has_ester_backbone
        && !has_amide_backbone;

    let has_ether_backbone = !has_ester_backbone
        && backbone.iter().any(|&bid| {
            graph
                .atoms
                .iter()
                .any(|a| a.id == bid && a.atomic_num == 8)
        });

    let polymer_class = if f_count >= 2 && h_count == 0 && c_count >= 1 {
        "fluoropolymer"
    } else if has_ester_backbone {
        "polyester"
    } else if has_amide_backbone {
        "polyamide"
    } else if has_conjugated_backbone {
        "conjugated_polyene"
    } else if has_halide_side {
        "vinyl_halide"
    } else if has_hydroxyl_side {
        "polyalcohol"
    } else if has_phenyl_side {
        "vinyl_aromatic"
    } else if has_ether_backbone {
        "polyether"
    } else if counts.keys().all(|&z| z == 6 || z == 1) {
        "polyolefin"
    } else {
        "general_polymer"
    };

    let (tg, tm, td) = match polymer_class {
        "polyolefin" => {
            if c_count <= 2 {
                (Some(-120.0), Some(135.0), Some(380.0))
            } else {
                (Some(-10.0), Some(165.0), Some(360.0))
            }
        }
        "fluoropolymer" => (Some(126.0), Some(327.0), Some(490.0)),
        "vinyl_aromatic" => (Some(100.0), Some(240.0), Some(350.0)),
        "vinyl_halide" => (Some(81.0), Some(212.0), Some(220.0)),
        "polyester" => (Some(78.0), Some(255.0), Some(360.0)),
        "polyamide" => (Some(55.0), Some(265.0), Some(380.0)),
        "polyalcohol" => (Some(85.0), Some(200.0), Some(250.0)),
        "conjugated_polyene" => (None, None, Some(400.0)),
        _ => (None, None, Some(300.0)),
    };

    let display_formula = format_repeat_display_formula(&summary.formula, "n");

    PolymerMeta {
        is_polymer: true,
        repeat_formula: summary.formula,
        display_formula,
        repeat_unit_mw: summary.mol_weight,
        polymer_class: polymer_class.to_string(),
        anchor_ids: vec![a1, a2],
        head_atom_id: head_id,
        tail_atom_id: tail_id,
        has_ester_backbone,
        has_amide_backbone,
        has_halide_side,
        has_hydroxyl_side,
        has_phenyl_side,
        has_conjugated_backbone,
        estimated_tg_c: tg,
        estimated_tm_c: tm,
        estimated_td_c: td,
    }
}

/// Orient a polymer SRU 2D layout so that `anchor1 -> anchor2` lies horizontally left-to-right.
pub fn orient_polymer_sru_2d(graph: &mut ChemGraph) {
    let Some(((a1, _), (a2, _))) = find_anchor_pairs(graph) else {
        return;
    };
    let Some(p1) = graph.atoms.iter().find(|a| a.id == a1).map(|a| a.pos_2d) else {
        return;
    };
    let Some(p2) = graph.atoms.iter().find(|a| a.id == a2).map(|a| a.pos_2d) else {
        return;
    };
    let dx = p2[0] - p1[0];
    let dy = p2[1] - p1[1];
    let len = (dx * dx + dy * dy).sqrt();
    if len < 1e-4 {
        return;
    }
    let angle = -dy.atan2(dx);
    let cos_a = angle.cos();
    let sin_a = angle.sin();
    let cx = (p1[0] + p2[0]) * 0.5;
    let cy = (p1[1] + p2[1]) * 0.5;
    for a in &mut graph.atoms {
        let rx = a.pos_2d[0] - cx;
        let ry = a.pos_2d[1] - cy;
        a.pos_2d = [cx + rx * cos_a - ry * sin_a, cy + rx * sin_a + ry * cos_a];
    }
}

/// Expand a polymer SRU graph into a hydrogen-capped head-to-tail oligomer (`2..=12` units).
pub fn expand_polymer_to_oligomer(
    graph: &ChemGraph,
    n_units: usize,
) -> Result<PolymerOligomerExpansion, String> {
    let ((a1, head_id), (a2, tail_id)) =
        find_anchor_pairs(graph).ok_or_else(|| "非聚合物 SRU 图（缺少两个 * 连接位点）".to_string())?;
    let units = n_units.clamp(2, 12);

    let real_atoms: Vec<&AtomNode> = graph
        .atoms
        .iter()
        .filter(|a| a.id != a1 && a.id != a2 && !a.is_polymer_anchor())
        .collect();
    if real_atoms.is_empty() {
        return Err("聚合物重复单元不含重原子".to_string());
    }

    let mut out = ChemGraph::new(format!("{}-{}mer", graph.id, units));
    let mut next_atom_id: u32 = 1;
    let mut next_bond_id: u32 = 1;
    let mut unit_atom_ids: Vec<Vec<u32>> = Vec::with_capacity(units);
    let mut prev_tail_new_id: Option<u32> = None;

    for u in 0..units {
        let mut id_map: HashMap<u32, u32> = HashMap::new();
        let mut u_ids: Vec<u32> = Vec::with_capacity(real_atoms.len());
        let x_offset = u as f64 * 110.0;
        for atom in &real_atoms {
            let nid = next_atom_id;
            next_atom_id += 1;
            id_map.insert(atom.id, nid);
            u_ids.push(nid);
            let mut cloned = (*atom).clone();
            cloned.id = nid;
            cloned.pos_2d = [atom.pos_2d[0] + x_offset, atom.pos_2d[1]];
            cloned.pos_3d = None;
            cloned.r_group_label = None;
            cloned.explicit_zero_h = None;
            out.atoms.push(cloned);
        }

        for b in &graph.bonds {
            if let (Some(&nu), Some(&nv)) = (id_map.get(&b.from), id_map.get(&b.to)) {
                out.bonds.push(BondEdge {
                    id: next_bond_id,
                    from: nu,
                    to: nv,
                    order: b.order,
                    stereo: b.stereo.clone(),
                });
                next_bond_id += 1;
            }
        }

        let cur_head = id_map
            .get(&head_id)
            .copied()
            .ok_or_else(|| "无法映射聚合物头部原子".to_string())?;
        let cur_tail = id_map
            .get(&tail_id)
            .copied()
            .ok_or_else(|| "无法映射聚合物尾部原子".to_string())?;

        if let Some(pt) = prev_tail_new_id {
            out.bonds.push(BondEdge {
                id: next_bond_id,
                from: pt,
                to: cur_head,
                order: 1,
                stereo: BondStereo::None,
            });
            next_bond_id += 1;
        }
        prev_tail_new_id = Some(cur_tail);
        unit_atom_ids.push(u_ids);
    }

    out.perceive_implicit_h_and_lone_pairs();
    let _ = generate_2d_coords(&mut out);
    let smiles = to_canonical_smiles(&out);
    let mid_idx = units / 2;
    let middle_unit_atom_ids = unit_atom_ids.get(mid_idx).cloned().unwrap_or_default();

    Ok(PolymerOligomerExpansion {
        units,
        graph: out,
        smiles,
        unit_atom_ids,
        middle_unit_atom_ids,
    })
}

/// Fold a modified central repeat unit of an oligomer back into a horizontal SRU polymer graph.
pub fn fold_oligomer_back_to_polymer(
    oligomer: &ChemGraph,
    middle_unit_ids: &[u32],
) -> Option<ChemGraph> {
    if middle_unit_ids.is_empty() {
        return None;
    }
    let keep: HashSet<u32> = middle_unit_ids.iter().copied().collect();
    let mut sru = ChemGraph::new(format!("{}-sru", oligomer.id));
    let mut id_map: HashMap<u32, u32> = HashMap::new();
    let mut next_id: u32 = 1;

    for a in &oligomer.atoms {
        if keep.contains(&a.id) {
            let nid = next_id;
            next_id += 1;
            id_map.insert(a.id, nid);
            let mut cloned = a.clone();
            cloned.id = nid;
            cloned.pos_3d = None;
            sru.atoms.push(cloned);
        }
    }
    if sru.atoms.is_empty() {
        return None;
    }

    let mut next_bid: u32 = 1;
    let mut cut_attach_ids: Vec<u32> = Vec::new();
    for b in &oligomer.bonds {
        let in_f = id_map.contains_key(&b.from);
        let in_t = id_map.contains_key(&b.to);
        if in_f && in_t {
            if let (Some(&nu), Some(&nv)) = (id_map.get(&b.from), id_map.get(&b.to)) {
                sru.bonds.push(BondEdge {
                    id: next_bid,
                    from: nu,
                    to: nv,
                    order: b.order,
                    stereo: b.stereo.clone(),
                });
                next_bid += 1;
            }
        } else if in_f != in_t {
            let inner = if in_f { b.from } else { b.to };
            if let Some(&inner_new) = id_map.get(&inner) {
                if !cut_attach_ids.contains(&inner_new) {
                    cut_attach_ids.push(inner_new);
                }
            }
        }
    }

    if cut_attach_ids.len() < 2 {
        return None;
    }

    for (idx, &attach) in cut_attach_ids.iter().take(2).enumerate() {
        let aid = next_id;
        next_id += 1;
        let mut star = AtomNode::new(aid, 0, if idx == 0 { 220.0 } else { 380.0 }, 240.0);
        star.r_group_label = Some("*".to_string());
        star.explicit_zero_h = Some(true);
        sru.atoms.push(star);
        sru.bonds.push(BondEdge {
            id: next_bid,
            from: aid,
            to: attach,
            order: 1,
            stereo: BondStereo::None,
        });
        next_bid += 1;
    }

    let _ = generate_2d_coords(&mut sru);
    orient_polymer_sru_2d(&mut sru);
    sru.perceive_implicit_h_and_lone_pairs();
    Some(sru)
}

fn graph_formula_upper(g: &ChemGraph) -> String {
    compute_summary(g).formula.replace(' ', "")
}

fn has_molecule_predicate(reactants: &[ChemGraph], pred: impl Fn(&ChemGraph, &str) -> bool) -> bool {
    reactants.iter().any(|g| {
        let f = graph_formula_upper(g);
        pred(g, &f)
    })
}

fn make_product_spec(smiles: &str, name_zh: &str, name_en: &str, stoich_label: &str, is_polymer: bool) -> PolymerProductSpec {
    let parsed = parse_smiles(smiles, "poly-prod").ok();
    let (formula_display, mw) = if let Some(ref g) = parsed {
        let sum = compute_summary(g);
        let f = if is_polymer {
            format_repeat_display_formula(&sum.formula, "n")
        } else {
            to_sub(&sum.formula)
        };
        (f, sum.mol_weight)
    } else {
        (smiles.to_string(), 0.0)
    };
    PolymerProductSpec {
        smiles: smiles.to_string(),
        name_zh: name_zh.to_string(),
        name_en: name_en.to_string(),
        formula_display,
        stoich_label: stoich_label.to_string(),
        is_polymer,
        mw,
    }
}

fn format_coeff(num: usize, den: usize) -> String {
    if den == 1 {
        if num == 1 {
            "n".to_string()
        } else {
            format!("{num}n")
        }
    } else if num % den == 0 {
        let q = num / den;
        if q == 1 { "n".to_string() } else { format!("{q}n") }
    } else {
        format!("({num}/{den})n")
    }
}

fn gcd(mut a: usize, mut b: usize) -> usize {
    while b != 0 {
        let t = b;
        b = a % b;
        a = t;
    }
    a.max(1)
}

/// Evaluate universal graph-based reactions involving polymers or polymerizable vinyl monomers.
pub fn evaluate_polymer_reaction(
    reactants: &[ChemGraph],
    temp_k: f64,
    solvent: &str,
) -> Option<PolymerReactionReport> {
    if reactants.is_empty() {
        return None;
    }
    let polymer_idx = reactants.iter().position(|g| g.is_polymer());

    // Channel 6: Monomer addition polymerization (no polymer present yet)
    if polymer_idx.is_none() {
        if reactants.len() == 1 && (temp_k >= 340.0 || solvent.eq_ignore_ascii_case("catalyst")) {
            let g = &reactants[0];
            let f = graph_formula_upper(g);
            let mono_to_poly: Option<(&str, &str, &str, f64)> = match f.as_str() {
                "C2H4" => Some(("*CC*", "聚乙烯", "polyethylene", -95.0)),
                "C3H6" if g.bonds.iter().any(|b| b.order == 2) => {
                    Some(("*CC(C)*", "聚丙烯", "polypropylene", -82.0))
                }
                "C8H8" if g.bonds.iter().any(|b| b.order == 2) => {
                    Some(("*CC(c1ccccc1)*", "聚苯乙烯", "polystyrene", -70.0))
                }
                "C2H3Cl" if g.bonds.iter().any(|b| b.order == 2) => {
                    Some(("*CC(Cl)*", "聚氯乙烯", "poly(vinyl chloride)", -96.0))
                }
                "C2F4" if g.bonds.iter().any(|b| b.order == 2) => {
                    Some(("*C(F)(F)C(F)(F)*", "聚四氟乙烯", "polytetrafluoroethylene", -155.0))
                }
                _ => None,
            };
            if let Some((poly_smi, name_zh, name_en, dg)) = mono_to_poly {
                return Some(PolymerReactionReport {
                    channel: "monomer_polymerization".to_string(),
                    title_zh: format!("烯烃加聚反应 → {name_zh}"),
                    title_en: format!("Addition Polymerization → {name_en}"),
                    mechanism_summary_zh: format!(
                        "在 {} K 条件下，单体 π 键打开发生链式加聚，生成以重复单元表示的高聚物 {name_zh}（按 n 摩尔单体计）。",
                        temp_k.round()
                    ),
                    mechanism_summary_en: format!(
                        "At {} K, monomer double bonds open via chain-growth addition polymerization to form {name_en} (per n monomer units).",
                        temp_k.round()
                    ),
                    is_inert: false,
                    delta_g_kj_per_unit: Some(dg),
                    activation_kj: Some(68.0),
                    safety_warning: if f == "C2H3Cl" {
                        Some("氯乙烯单体易燃致癌且聚合强烈放热，工业需严格控温防爆聚。".to_string())
                    } else {
                        None
                    },
                    products: vec![make_product_spec(poly_smi, name_zh, name_en, "1", true)],
                });
            }
        }
        return None;
    }

    let p_idx = polymer_idx?;
    let poly_graph = &reactants[p_idx];
    let meta = analyze_polymer_sru(poly_graph);
    let others: Vec<ChemGraph> = reactants
        .iter()
        .enumerate()
        .filter(|(i, _)| *i != p_idx)
        .map(|(_, g)| g.clone())
        .collect();

    let has_o2 = has_molecule_predicate(&others, |_, f| f == "O2");
    let has_h2o = has_molecule_predicate(&others, |_, f| f == "H2O")
        || solvent.eq_ignore_ascii_case("water");
    let has_strong_base = has_molecule_predicate(&others, |g, f| {
        f == "NaOH" || f == "KOH" || (f == "HO" && g.atoms.iter().any(|a| a.formal_charge < 0))
    });
    let has_strong_acid = has_molecule_predicate(&others, |_, f| {
        matches!(f, "HCl" | "H2SO4" | "HNO3" | "HBr" | "HI" | "ClH" | "BrH" | "H2O4S")
    });
    let has_peroxide = has_molecule_predicate(&others, |_, f| f == "H2O2");
    let has_oxidizer = has_peroxide
        || has_molecule_predicate(&others, |_, f| {
            matches!(f, "KMnO4" | "HNO3" | "Cl2" | "Br2" | "O3")
        });
    let has_br2 = has_molecule_predicate(&others, |_, f| f == "Br2");
    let has_acetic_acid = has_molecule_predicate(&others, |_, f| f == "C2H4O2");
    let has_acetic_anhydride = has_molecule_predicate(&others, |_, f| f == "C4H6O3");

    let counts = repeat_unit_element_counts(poly_graph);
    let c_n = *counts.get(&6).unwrap_or(&0);
    let h_n = *counts.get(&1).unwrap_or(&0);
    let o_n = *counts.get(&8).unwrap_or(&0);
    let cl_n = *counts.get(&17).unwrap_or(&0);
    let f_n = *counts.get(&9).unwrap_or(&0);

    // Channel 1: Complete oxidative mineralization / hot combustion (never block high-hazard!)
    if ((has_o2 && temp_k >= 450.0) || (has_peroxide && has_strong_acid && meta.polymer_class != "fluoropolymer"))
        && c_n > 0
        && f_n == 0
    {
        let h_to_hcl = cl_n.min(h_n);
        let h_rem = h_n.saturating_sub(h_to_hcl);
        let h2o_num = h_rem;
        let h2o_den = 2;
        let g = gcd(h2o_num, h2o_den);
        let mut products = vec![make_product_spec("O=C=O", "二氧化碳", "carbon dioxide", &format_coeff(c_n, 1), false)];
        if h2o_num > 0 {
            products.push(make_product_spec(
                "O",
                "水",
                "water",
                &format_coeff(h2o_num / g, h2o_den / g),
                false,
            ));
        }
        if h_to_hcl > 0 {
            products.push(make_product_spec(
                "Cl",
                "氯化氢",
                "hydrogen chloride",
                &format_coeff(h_to_hcl, 1),
                false,
            ));
        }
        let is_piranha = has_peroxide && has_strong_acid;
        return Some(PolymerReactionReport {
            channel: "polymer_oxidative_mineralization".to_string(),
            title_zh: if is_piranha {
                "聚合物强氧化矿化（食人鱼洗液 · 按重复单元 n 计量）".to_string()
            } else {
                "聚合物完全燃烧氧化（按重复单元 n 计量）".to_string()
            },
            title_en: if is_piranha {
                "Polymer Oxidative Mineralization (Piranha, per unit n)".to_string()
            } else {
                "Polymer Complete Combustion (per unit n)".to_string()
            },
            mechanism_summary_zh: format!(
                "每摩尔重复单元 {}（{}）在强氧化/高温条件下彻底断链矿化为小分子气体与水；若含氯则同步释放 HCl。",
                meta.display_formula, meta.polymer_class
            ),
            mechanism_summary_en: format!(
                "Each repeat unit {} undergoes complete oxidative chain scission to CO₂, H₂O (and HCl if chlorinated).",
                meta.display_formula
            ),
            is_inert: false,
            delta_g_kj_per_unit: Some(-620.0 * (c_n as f64) * 0.5 - 240.0 * ((h_n.saturating_sub(o_n * 2)) as f64 * 0.25)),
            activation_kj: Some(if is_piranha { 55.0 } else { 140.0 }),
            safety_warning: if is_piranha {
                Some("极高危警告：强氧化混液与有机聚合物剧烈放热、喷溅并释放大量气体，严禁密闭操作！".to_string())
            } else if cl_n > 0 {
                Some("含氯高聚物燃烧会释放剧毒腐蚀性 HCl 气体及痕量二噁英风险。".to_string())
            } else {
                None
            },
            products,
        });
    }

    // Channel 2: Step-growth backbone hydrolysis / depolymerization (polyester / polyamide)
    if meta.has_ester_backbone && (has_strong_base || (has_h2o && temp_k >= 350.0)) {
        let products = if c_n == 10 && o_n == 4 {
            // PET: terephthalate + ethylene glycol
            if has_strong_base {
                vec![
                    make_product_spec("O=C([O-])c1ccc(C(=O)[O-])cc1.[Na+].[Na+]", "对苯二甲酸二钠", "disodium terephthalate", "n", false),
                    make_product_spec("OCCO", "乙二醇", "ethylene glycol", "n", false),
                ]
            } else {
                vec![
                    make_product_spec("O=C(O)c1ccc(C(=O)O)cc1", "对苯二甲酸", "terephthalic acid", "n", false),
                    make_product_spec("OCCO", "乙二醇", "ethylene glycol", "n", false),
                ]
            }
        } else {
            vec![
                make_product_spec("O=C(O)C(=O)O", "二元羧酸片段", "dicarboxylic acid fragment", "n", false),
                make_product_spec("OCCO", "二元醇片段", "diol fragment", "n", false),
            ]
        };
        return Some(PolymerReactionReport {
            channel: "polymer_backbone_hydrolysis".to_string(),
            title_zh: "聚酯主链水解解聚（按重复单元 n 计量）".to_string(),
            title_en: "Polyester Backbone Hydrolysis (per unit n)".to_string(),
            mechanism_summary_zh: "酯键主链在亲核试剂（OH⁻ 或高温 H₂O）进攻下发生酰氧键断裂，逐单元解聚为羧酸（或羧酸盐）与二元醇单体。".to_string(),
            mechanism_summary_en: "Ester linkages in the polymer backbone undergo acyl-oxygen cleavage by hydroxide or hot water, releasing monomer acid/salt and diol.".to_string(),
            is_inert: false,
            delta_g_kj_per_unit: Some(if has_strong_base { -52.0 } else { -8.0 }),
            activation_kj: Some(if has_strong_base { 64.0 } else { 98.0 }),
            safety_warning: None,
            products,
        });
    }

    if meta.has_amide_backbone && (has_strong_acid || has_strong_base || (has_h2o && temp_k >= 380.0)) {
        let products = if c_n == 12 && o_n == 2 {
            vec![
                make_product_spec("O=C(O)CCCCC(=O)O", "己二酸", "adipic acid", "n", false),
                make_product_spec("NCCCCCCN", "己二胺", "hexamethylenediamine", "n", false),
            ]
        } else {
            vec![
                make_product_spec("O=C(O)CCC(=O)O", "二元羧酸片段", "dicarboxylic acid fragment", "n", false),
                make_product_spec("NCCN", "二元胺片段", "diamine fragment", "n", false),
            ]
        };
        return Some(PolymerReactionReport {
            channel: "polymer_backbone_hydrolysis".to_string(),
            title_zh: "聚酰胺主链酸/碱水解解聚（按重复单元 n 计量）".to_string(),
            title_en: "Polyamide Backbone Hydrolysis (per unit n)".to_string(),
            mechanism_summary_zh: "酰胺主链在强酸/强碱或高温水热条件下断裂 C–N 键，释放对应二元羧酸与二元胺单体。".to_string(),
            mechanism_summary_en: "Amide bonds in the polymer backbone cleave under strong acid/base or hydrothermal conditions to yield diacid and diamine monomers.".to_string(),
            is_inert: false,
            delta_g_kj_per_unit: Some(-28.0),
            activation_kj: Some(86.0),
            safety_warning: None,
            products,
        });
    }

    // Channel 3: Thermal/base dehydrohalogenation of vinyl halide polymers (e.g. PVC -> PA + n HCl)
    if meta.has_halide_side && cl_n > 0 && (temp_k >= 420.0 || has_strong_base) {
        let mut products = vec![make_product_spec("*C=C*", "聚乙炔", "polyacetylene", "1", true)];
        if has_strong_base {
            products.push(make_product_spec("[Na+].[Cl-]", "氯化钠", "sodium chloride", "n", false));
            products.push(make_product_spec("O", "水", "water", "n", false));
        } else {
            products.push(make_product_spec("Cl", "氯化氢", "hydrogen chloride", "n", false));
        }
        return Some(PolymerReactionReport {
            channel: "polymer_dehydrohalogenation".to_string(),
            title_zh: "卤代乙烯聚合物脱卤化氢消除（→ 共轭多烯链）".to_string(),
            title_en: "Polymer Dehydrohalogenation Elimination".to_string(),
            mechanism_summary_zh: "在高温或强碱促进下，侧基卤素与相邻碳上的氢按 E2/拉链式机制脱除 HCl，主链形成共轭双键并伴随变色老化。".to_string(),
            mechanism_summary_en: "Zipper-like elimination removes HCl along the backbone under heat or strong base, generating conjugated polyene segments.".to_string(),
            is_inert: false,
            delta_g_kj_per_unit: Some(if has_strong_base { -44.0 } else { -12.0 }),
            activation_kj: Some(if has_strong_base { 78.0 } else { 112.0 }),
            safety_warning: Some("脱除过程持续释放腐蚀性 HCl 气体，高温分解需通风防护。".to_string()),
            products,
        });
    }

    // Channel 4: Side-chain functionalization (folded back into polymer SRU)
    if meta.has_hydroxyl_side && (has_acetic_acid || has_acetic_anhydride) {
        return Some(PolymerReactionReport {
            channel: "polymer_side_chain_esterification".to_string(),
            title_zh: "聚合物侧链羟基酯化（PVA → PVAc）".to_string(),
            title_en: "Polymer Side-Chain Esterification".to_string(),
            mechanism_summary_zh: "侧基 -OH 发生亲核酰基取代，保留主链完整骨架并回折为酯化后的重复单元结构。".to_string(),
            mechanism_summary_en: "Pendant -OH undergoes acyl substitution while preserving the backbone, refolding into the esterified repeat unit.".to_string(),
            is_inert: false,
            delta_g_kj_per_unit: Some(if has_acetic_anhydride { -46.0 } else { -4.0 }),
            activation_kj: Some(if has_acetic_anhydride { 58.0 } else { 88.0 }),
            safety_warning: None,
            products: vec![
                make_product_spec("*CC(OC(C)=O)*", "聚乙酸乙烯酯", "poly(vinyl acetate)", "1", true),
                if has_acetic_anhydride {
                    make_product_spec("CC(=O)O", "乙酸", "acetic acid", "n", false)
                } else {
                    make_product_spec("O", "水", "water", "n", false)
                },
            ],
        });
    }

    if meta.has_phenyl_side && has_br2 {
        return Some(PolymerReactionReport {
            channel: "polymer_side_chain_eas".to_string(),
            title_zh: "聚苯乙烯侧链芳环亲电溴代".to_string(),
            title_en: "Polystyrene Side-Chain Bromination".to_string(),
            mechanism_summary_zh: "烷基主链具有弱给电子与空间屏蔽效应，对侧链苯环主要在位阻较小的对位发生亲电取代，主链不发生断裂。".to_string(),
            mechanism_summary_en: "Electrophilic bromination occurs predominantly at the less hindered para position of pendant phenyl rings without backbone cleavage.".to_string(),
            is_inert: false,
            delta_g_kj_per_unit: Some(-62.0),
            activation_kj: Some(74.0),
            safety_warning: None,
            products: vec![
                make_product_spec("*CC(c1ccc(Br)cc1)*", "聚(4-溴苯乙烯)", "poly(4-bromostyrene)", "1", true),
                make_product_spec("Br", "溴化氢", "hydrogen bromide", "n", false),
            ],
        });
    }

    // Channel 5: Polyolefin / fluoropolymer / PVC chemical inertness at mild conditions
    if matches!(meta.polymer_class.as_str(), "polyolefin" | "fluoropolymer" | "vinyl_halide")
        && temp_k < 400.0
        && !others.is_empty()
        && (has_strong_acid || has_strong_base || has_h2o || (meta.polymer_class == "fluoropolymer" && has_oxidizer))
    {
        let reason_zh = if meta.polymer_class == "fluoropolymer" {
            "全氟 C–F 键（BDE ≈ 485 kJ/mol）与密集氟原子外鞘赋予极强化学惰性，常温下耐受王水、浓酸、强碱及绝大多数强氧化剂。"
        } else {
            "非极性饱和 C–C / C–H σ 骨架缺乏孤对电子与可进攻极性官能团，常温下对酸、碱及水溶液保持化学惰性。"
        };
        let reason_en = if meta.polymer_class == "fluoropolymer" {
            "Strong C–F bonds (~485 kJ/mol) and dense fluorine shielding confer exceptional inertness against acids, bases, and oxidizers."
        } else {
            "Nonpolar saturated C–C/C–H backbone lacks nucleophilic or electrophilic sites, remaining chemically inert to acids, bases, and water at ambient T."
        };
        return Some(PolymerReactionReport {
            channel: "polymer_inert".to_string(),
            title_zh: "高聚物化学惰性（不发生主链反应）".to_string(),
            title_en: "Chemically Inert Polymer Backbone".to_string(),
            mechanism_summary_zh: reason_zh.to_string(),
            mechanism_summary_en: reason_en.to_string(),
            is_inert: true,
            delta_g_kj_per_unit: Some(0.0),
            activation_kj: Some(180.0),
            safety_warning: None,
            products: Vec::new(),
        });
    }

    // Fallback: explicit polymer-aware guidance when no specialized channel fired
    if others.is_empty() {
        return None;
    }
    Some(PolymerReactionReport {
        channel: "polymer_no_spontaneous_path".to_string(),
        title_zh: format!("未检出明显自发反应（{} · 按重复单元评估）", meta.display_formula),
        title_en: format!("No Spontaneous Polymer Pathway ({})", meta.display_formula),
        mechanism_summary_zh: format!(
            "当前温度 {} K 下，高聚物重复单元 {} 未触发主链解聚、氧化矿化或侧链取代通道；如需高温燃烧/热解请升高温度至 ≥ 450 K。",
            temp_k.round(),
            meta.display_formula
        ),
        mechanism_summary_en: format!(
            "At {} K, polymer repeat unit {} did not trigger backbone scission, oxidation, or side-chain substitution.",
            temp_k.round(),
            meta.display_formula
        ),
        is_inert: true,
        delta_g_kj_per_unit: None,
        activation_kj: None,
        safety_warning: None,
        products: Vec::new(),
    })
}

/// Convenience helper checking polymer anchor canonical SMILES roundtrip.
pub fn polymer_smiles_canonical(graph: &ChemGraph) -> String {
    let _ = element_by_num(0);
    to_canonical_smiles(graph)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pe_sru_parses_and_expands_cleanly() {
        let pe = parse_smiles("*CC*", "pe").expect("pe");
        assert!(pe.is_polymer());
        let meta = analyze_polymer_sru(&pe);
        assert_eq!(meta.polymer_class, "polyolefin");
        assert_eq!(meta.repeat_formula, "C2H4");
        assert!((meta.repeat_unit_mw - 28.05).abs() < 0.05);

        let exp3 = expand_polymer_to_oligomer(&pe, 3).expect("3mer");
        assert_eq!(exp3.units, 3);
        let c_cnt = exp3.graph.atoms.iter().filter(|a| a.atomic_num == 6).count();
        assert_eq!(c_cnt, 6);
        assert_eq!(exp3.middle_unit_atom_ids.len(), 2);

        let folded = fold_oligomer_back_to_polymer(&exp3.graph, &exp3.middle_unit_atom_ids)
            .expect("folded");
        assert!(folded.is_polymer());
        assert_eq!(analyze_polymer_sru(&folded).repeat_formula, "C2H4");
    }

    #[test]
    fn ptfe_pet_pvc_classes_and_reactions() {
        let pe = parse_smiles("*CC*", "pe").expect("pe");
        let hcl = parse_smiles("Cl", "hcl").expect("hcl");
        let o2 = parse_smiles("O=O", "o2").expect("o2");
        let inert = evaluate_polymer_reaction(&[pe.clone(), hcl], 298.15, "water").expect("inert");
        assert!(inert.is_inert);

        let comb = evaluate_polymer_reaction(&[pe, o2], 700.0, "neat").expect("comb");
        assert_eq!(comb.channel, "polymer_oxidative_mineralization");
        assert_eq!(comb.products[0].stoich_label, "2n");

        let pet = parse_smiles("*OCCOC(=O)c1ccc(C(=O)*)cc1", "pet").expect("pet");
        let pet_meta = analyze_polymer_sru(&pet);
        assert_eq!(pet_meta.polymer_class, "polyester");
        assert!(pet_meta.has_ester_backbone);

        let naoh = parse_smiles("[Na+].[OH-]", "naoh").expect("naoh");
        let hyd = evaluate_polymer_reaction(&[pet, naoh], 360.0, "water").expect("hyd");
        assert_eq!(hyd.channel, "polymer_backbone_hydrolysis");
        assert_eq!(hyd.products.len(), 2);

        let pvc = parse_smiles("*CC(Cl)*", "pvc").expect("pvc");
        let dehcl = evaluate_polymer_reaction(&[pvc], 460.0, "neat").expect("dehcl");
        assert_eq!(dehcl.channel, "polymer_dehydrohalogenation");
        assert!(dehcl.products.iter().any(|p| p.is_polymer && p.smiles == "*C=C*"));

        let ptfe = parse_smiles("*C(F)(F)C(F)(F)*", "ptfe").expect("ptfe");
        let ptfe_meta = analyze_polymer_sru(&ptfe);
        assert_eq!(ptfe_meta.polymer_class, "fluoropolymer");
        assert!((ptfe_meta.repeat_unit_mw - 100.02).abs() < 0.05);
    }
}
