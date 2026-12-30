//! Pure-Rust deterministic retrosynthesis disconnection & multi-step beam search engine.
//!
//! Single source of truth for `src/kernel/retrosynthesisEngine.ts`.
//! Zero `.unwrap()` in production paths.

use std::collections::{HashMap, HashSet, VecDeque};

use serde::{Deserialize, Serialize};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetroPrecursorBlueprint {
    pub title: String,
    pub role: String, // "starting_material" | "reagent"
    pub graph: ChemGraph,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetrosynthesisDisconnection {
    pub id: String,
    pub name_zh: String,
    pub name_en: String,
    pub category: String,
    pub disconnection_bond_ids: Vec<u32>,
    pub reagents: String,
    pub conditions: String,
    pub estimated_yield: u32,
    pub atom_economy_pct: f64,
    pub strategic_score: i32,
    pub rationale: String,
    pub precursors: Vec<RetroPrecursorBlueprint>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildingBlockInput {
    pub formula: String,
    pub name_zh: String,
    pub price_usd_per_g: f64,
    pub supplier: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildingBlockCheck {
    pub purchasable: bool,
    pub price_usd_per_g: Option<f64>,
    pub catalog_name: Option<String>,
    pub supplier: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiStepRetroNode {
    pub id: String,
    pub title: String,
    pub formula: String,
    pub depth: usize,
    pub graph: ChemGraph,
    pub availability: BuildingBlockCheck,
    pub chosen_step: Option<RetrosynthesisDisconnection>,
    pub children: Vec<MultiStepRetroNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiStepRetroRoute {
    pub id: String,
    pub root: MultiStepRetroNode,
    pub total_steps: usize,
    pub all_leaves_purchasable: bool,
    pub purchasable_leaf_ratio: f64,
    pub overall_yield_pct: f64,
    pub avg_atom_economy_pct: f64,
    pub route_score: i32,
    pub leaf_count: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiStepRetroRequest {
    pub target_graph: ChemGraph,
    pub target_title: String,
    pub building_blocks: Vec<BuildingBlockInput>,
    pub max_depth: Option<usize>,
    pub beam_width: Option<usize>,
    pub max_price_usd_per_g: Option<f64>,
}

type Adj = HashMap<u32, Vec<(u32, usize)>>; // atom_id -> [(neighbor_id, bond_idx)]

fn build_adj(g: &ChemGraph) -> (HashMap<u32, usize>, Adj) {
    let mut atom_idx = HashMap::new();
    let mut adj: Adj = HashMap::new();
    for (i, a) in g.atoms.iter().enumerate() {
        atom_idx.insert(a.id, i);
        adj.insert(a.id, Vec::new());
    }
    for (bi, b) in g.bonds.iter().enumerate() {
        if let Some(v) = adj.get_mut(&b.from) {
            v.push((b.to, bi));
        }
        if let Some(v) = adj.get_mut(&b.to) {
            v.push((b.from, bi));
        }
    }
    (atom_idx, adj)
}

fn is_bond_in_ring(g: &ChemGraph, adj: &Adj, bond: &BondEdge) -> bool {
    let mut visited = HashSet::new();
    visited.insert(bond.from);
    let mut q = VecDeque::new();
    q.push_back(bond.from);
    while let Some(u) = q.pop_front() {
        if let Some(nbs) = adj.get(&u) {
            for &(to, bi) in nbs {
                if g.bonds.get(bi).is_some_and(|eb| eb.id == bond.id) {
                    continue;
                }
                if to == bond.to {
                    return true;
                }
                if visited.insert(to) {
                    q.push_back(to);
                }
            }
        }
    }
    false
}

fn find_ring_atom_ids(g: &ChemGraph, adj: &Adj) -> HashSet<u32> {
    let mut out = HashSet::new();
    for b in &g.bonds {
        if is_bond_in_ring(g, adj, b) {
            out.insert(b.from);
            out.insert(b.to);
        }
    }
    out
}

fn split_graph_by_bond(g: &ChemGraph, bond_id: u32) -> Option<(ChemGraph, ChemGraph, u32, u32)> {
    let target = g.bonds.iter().find(|b| b.id == bond_id)?;
    let mut rem_adj: HashMap<u32, Vec<u32>> = HashMap::new();
    for a in &g.atoms {
        rem_adj.insert(a.id, Vec::new());
    }
    for b in &g.bonds {
        if b.id == bond_id {
            continue;
        }
        rem_adj.entry(b.from).or_default().push(b.to);
        rem_adj.entry(b.to).or_default().push(b.from);
    }
    let mut comp_a = HashSet::new();
    comp_a.insert(target.from);
    let mut q = VecDeque::new();
    q.push_back(target.from);
    while let Some(u) = q.pop_front() {
        if let Some(nbs) = rem_adj.get(&u) {
            for &v in nbs {
                if comp_a.insert(v) {
                    q.push_back(v);
                }
            }
        }
    }
    if comp_a.contains(&target.to) {
        return None;
    }
    let build_sub = |ids: &HashSet<u32>, suffix: &str| -> ChemGraph {
        let mut sub = ChemGraph::new(&format!("{}-retro-{suffix}", g.id));
        sub.atoms = g.atoms.iter().filter(|a| ids.contains(&a.id)).cloned().collect();
        sub.bonds = g
            .bonds
            .iter()
            .filter(|b| b.id != bond_id && ids.contains(&b.from) && ids.contains(&b.to))
            .cloned()
            .collect();
        sub.perceive_implicit_h_and_lone_pairs();
        refresh_l1_overlays(&mut sub);
        sub
    };
    let comp_b: HashSet<u32> = g.atoms.iter().map(|a| a.id).filter(|id| !comp_a.contains(id)).collect();
    Some((build_sub(&comp_a, "a"), build_sub(&comp_b, "b"), target.from, target.to))
}

fn append_atom(g: &ChemGraph, anchor_id: u32, atomic_num: u8, order: u8, dx: f64, dy: f64) -> ChemGraph {
    let mut out = g.clone();
    let Some((ax, ay)) = out.atoms.iter().find(|a| a.id == anchor_id).map(|a| (a.pos_2d[0], a.pos_2d[1])) else {
        return out;
    };
    let next_aid = out.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
    let next_bid = out.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    out.atoms.push(AtomNode::new(next_aid, atomic_num, ax + dx, ay + dy));
    out.bonds.push(BondEdge {
        id: next_bid,
        from: anchor_id,
        to: next_aid,
        order,
        stereo: BondStereo::None,
    });
    out.perceive_implicit_h_and_lone_pairs();
    refresh_l1_overlays(&mut out);
    out
}

fn make_simple_reagent(id: &str, atoms: &[(u32, u8, f64, f64)], bonds: &[(u32, u32, u8)]) -> ChemGraph {
    let mut g = ChemGraph::new(id);
    for &(aid, z, x, y) in atoms {
        g.atoms.push(AtomNode::new(aid, z, x, y));
    }
    for (idx, &(u, v, ord)) in bonds.iter().enumerate() {
        g.bonds.push(BondEdge {
            id: (idx + 1) as u32,
            from: u,
            to: v,
            order: ord,
            stereo: BondStereo::None,
        });
    }
    g.perceive_implicit_h_and_lone_pairs();
    refresh_l1_overlays(&mut g);
    g
}

fn atom_economy(target: &ChemGraph, precursors: &[&ChemGraph]) -> f64 {
    let t_mw = compute_summary(target).mol_weight;
    let p_mw: f64 = precursors.iter().map(|g| compute_summary(g).mol_weight).sum();
    if p_mw <= 0.0 {
        return 100.0;
    }
    ((t_mw / p_mw) * 1000.0).round().min(1000.0) / 10.0
}

fn has_carbonyl_o(g: &ChemGraph, atom: &AtomNode, adj: &Adj, atom_idx: &HashMap<u32, usize>) -> bool {
    atom.atomic_num == 6
        && adj.get(&atom.id).is_some_and(|list| {
            list.iter().any(|&(to, bi)| {
                g.bonds.get(bi).is_some_and(|b| b.order == 2)
                    && atom_idx.get(&to).is_some_and(|&i| g.atoms[i].atomic_num == 8)
            })
        })
}

fn is_sulfonyl_s(g: &ChemGraph, atom: &AtomNode, adj: &Adj, atom_idx: &HashMap<u32, usize>) -> bool {
    atom.atomic_num == 16
        && adj
            .get(&atom.id)
            .map(|list| {
                list.iter()
                    .filter(|&&(to, bi)| {
                        g.bonds.get(bi).is_some_and(|b| b.order == 2)
                            && atom_idx.get(&to).is_some_and(|&i| g.atoms[i].atomic_num == 8)
                    })
                    .count()
            })
            .unwrap_or(0)
            >= 2
}

fn find_rings_of_size(g: &ChemGraph, adj: &Adj, size: usize) -> Vec<Vec<u32>> {
    let mut rings = Vec::new();
    let mut seen: HashSet<Vec<u32>> = HashSet::new();
    fn dfs(
        start: u32,
        cur: u32,
        size: usize,
        path: &mut Vec<u32>,
        adj: &Adj,
        seen: &mut HashSet<Vec<u32>>,
        rings: &mut Vec<Vec<u32>>,
    ) {
        if path.len() == size {
            if adj.get(&cur).is_some_and(|list| list.iter().any(|&(to, _)| to == start)) {
                let mut key = path.clone();
                key.sort_unstable();
                if seen.insert(key) {
                    rings.push(path.clone());
                }
            }
            return;
        }
        let Some(nbs) = adj.get(&cur) else { return };
        for &(to, _) in nbs {
            if to < start || path.contains(&to) {
                continue;
            }
            path.push(to);
            dfs(start, to, size, path, adj, seen, rings);
            path.pop();
        }
    }
    for a in &g.atoms {
        let mut path = vec![a.id];
        dfs(a.id, a.id, size, &mut path, adj, &mut seen, &mut rings);
    }
    rings
}

fn formula_of(g: &ChemGraph) -> String {
    compute_summary(g).formula
}

pub fn plan_retrosynthesis_core(target: &ChemGraph) -> Vec<RetrosynthesisDisconnection> {
    if target.atoms.len() < 2 {
        return Vec::new();
    }
    let (atom_idx, adj) = build_adj(target);
    let ring_atoms = find_ring_atom_ids(target, &adj);
    let mut results: Vec<RetrosynthesisDisconnection> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    for bond in &target.bonds {
        let (Some(&iu), Some(&iv)) = (atom_idx.get(&bond.from), atom_idx.get(&bond.to)) else {
            continue;
        };
        let u = &target.atoms[iu];
        let v = &target.atoms[iv];
        let in_ring = is_bond_in_ring(target, &adj, bond);
        let u_carb = has_carbonyl_o(target, u, &adj, &atom_idx);
        let v_carb = has_carbonyl_o(target, v, &adj, &atom_idx);

        if !in_ring && bond.order == 1 {
            // 0a. Boc / Cbz
            if (u_carb && v.atomic_num == 7) || (v_carb && u.atomic_num == 7) {
                let carb = if u_carb { u } else { v };
                let ester_o = adj.get(&carb.id).and_then(|list| {
                    list.iter().find(|&&(to, bi)| {
                        target.bonds.get(bi).is_some_and(|b| b.order == 1)
                            && atom_idx.get(&to).is_some_and(|&i| target.atoms[i].atomic_num == 8)
                    }).map(|&(to, _)| to)
                });
                if let Some(eo_id) = ester_o {
                    let o_nbs: Vec<u32> = adj.get(&eo_id).map(|l| l.iter().map(|&(to, _)| to).filter(|&to| to != carb.id).collect()).unwrap_or_default();
                    if o_nbs.len() == 1 {
                        if let Some(&ai) = atom_idx.get(&o_nbs[0]) {
                            let alkyl = &target.atoms[ai];
                            if alkyl.atomic_num == 6 {
                                let ak_nbs: Vec<u32> = adj.get(&alkyl.id).map(|l| l.iter().map(|&(to, _)| to).filter(|&to| to != eo_id).collect()).unwrap_or_default();
                                let is_tbu = ak_nbs.len() == 3 && ak_nbs.iter().all(|id| atom_idx.get(id).is_some_and(|&i| target.atoms[i].atomic_num == 6));
                                let is_bn = ak_nbs.len() == 1 && ring_atoms.contains(&ak_nbs[0]);
                                if is_tbu || is_bn {
                                    if let Some((g1, g2, id1, _)) = split_graph_by_bond(target, bond.id) {
                                        let amine = if (u_carb && id1 == u.id) || (v_carb && id1 == v.id) { g2 } else { g1 };
                                        let pg = if is_tbu { "Boc" } else { "Cbz" };
                                        let key = format!("pg-{}-{}", pg.to_lowercase(), bond.id);
                                        if seen.insert(key.clone()) {
                                            let ae = atom_economy(target, &[&amine]);
                                            results.push(RetrosynthesisDisconnection {
                                                id: key,
                                                name_zh: format!("{pg} 氨基保护基引入/脱除 (FGI)"),
                                                name_en: format!("{pg} Amine Protection / Deprotection"),
                                                category: "FGI".into(),
                                                disconnection_bond_ids: vec![bond.id],
                                                reagents: if is_tbu { "Boc₂O, Et₃N, CH₂Cl₂ (脱除: TFA/DCM)" } else { "CbzCl, NaHCO₃, THF/H₂O (脱除: H₂, Pd/C)" }.into(),
                                                conditions: "0 °C → r.t., 2–6 h".into(),
                                                estimated_yield: 95,
                                                atom_economy_pct: ae,
                                                strategic_score: 96,
                                                rationale: format!("识别到氨基甲酸酯 {pg} 保护基，优先回溯为游离胺前体以简化骨架组装并兼容后续偶联/氧化条件。"),
                                                precursors: vec![RetroPrecursorBlueprint { title: format!("游离胺前体 ({})", formula_of(&amine)), role: "starting_material".into(), graph: amine }],
                                            });
                                        }
                                        continue;
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // 0b. Sulfonamide
            let u_sulf = is_sulfonyl_s(target, u, &adj, &atom_idx);
            let v_sulf = is_sulfonyl_s(target, v, &adj, &atom_idx);
            if (u_sulf && v.atomic_num == 7) || (v_sulf && u.atomic_num == 7) {
                if let Some((g1, g2, id1, id2)) = split_graph_by_bond(target, bond.id) {
                    let s1 = (u_sulf && id1 == u.id) || (v_sulf && id1 == v.id);
                    let (core, anchor, amine) = if s1 { (g1, id1, g2) } else { (g2, id2, g1) };
                    let sulf_cl = append_atom(&core, anchor, 17, 1, 42.0, 0.0);
                    let key = format!("sulfonamide-{}", bond.id);
                    if seen.insert(key.clone()) {
                        let ae = atom_economy(target, &[&sulf_cl, &amine]);
                        results.push(RetrosynthesisDisconnection {
                            id: key,
                            name_zh: "磺酰胺 S–N 磺酰化断键".into(),
                            name_en: "Sulfonamide S–N Coupling Disconnection".into(),
                            category: "S-N".into(),
                            disconnection_bond_ids: vec![bond.id],
                            reagents: "Et₃N (或 Pyridine), CH₂Cl₂".into(),
                            conditions: "0 °C → r.t., 2 h".into(),
                            estimated_yield: 91,
                            atom_economy_pct: ae,
                            strategic_score: 94,
                            rationale: "切断磺酰胺 S(=O)₂–N 键，拆分为商品化磺酰氯与胺，是药物化学构建磺酰胺药效团的黄金一步法。".into(),
                            precursors: vec![
                                RetroPrecursorBlueprint { title: format!("磺酰氯前体 ({})", formula_of(&sulf_cl)), role: "starting_material".into(), graph: sulf_cl },
                                RetroPrecursorBlueprint { title: format!("胺前体 ({})", formula_of(&amine)), role: "reagent".into(), graph: amine },
                            ],
                        });
                    }
                    continue;
                }
            }

            // 1. Amide
            if (u_carb && v.atomic_num == 7) || (v_carb && u.atomic_num == 7) {
                if let Some((g1, g2, id1, id2)) = split_graph_by_bond(target, bond.id) {
                    let c1 = u_carb && id1 == u.id;
                    let (core, anchor, amine) = if c1 { (g1, id1, g2) } else { (g2, id2, g1) };
                    let acid = append_atom(&core, anchor, 8, 1, 42.0, 18.0);
                    let key = format!("amide-{}", bond.id);
                    if seen.insert(key.clone()) {
                        let ae = atom_economy(target, &[&acid, &amine]);
                        results.push(RetrosynthesisDisconnection {
                            id: key,
                            name_zh: "酰胺 C–N 缩合断键".into(),
                            name_en: "Amide Coupling Disconnection".into(),
                            category: "C-N".into(),
                            disconnection_bond_ids: vec![bond.id],
                            reagents: "HATU / DIPEA, DMF".into(),
                            conditions: "r.t., 4–12 h".into(),
                            estimated_yield: 90,
                            atom_economy_pct: ae,
                            strategic_score: 95,
                            rationale: "切断酰胺 C(=O)–N 键可高效还原为羧酸与胺，官能团耐受性极佳，是药物化学最稳健的一步收敛组装。".into(),
                            precursors: vec![
                                RetroPrecursorBlueprint { title: format!("羧酸前体 ({})", formula_of(&acid)), role: "starting_material".into(), graph: acid },
                                RetroPrecursorBlueprint { title: format!("胺前体 ({})", formula_of(&amine)), role: "reagent".into(), graph: amine },
                            ],
                        });
                    }
                    continue;
                }
            }

            // 2. Ester
            if (u_carb && v.atomic_num == 8) || (v_carb && u.atomic_num == 8) {
                let o_id = if u.atomic_num == 8 { u.id } else { v.id };
                if adj.get(&o_id).map(|l| l.len()).unwrap_or(0) >= 2 {
                    if let Some((g1, g2, id1, id2)) = split_graph_by_bond(target, bond.id) {
                        let c1 = u_carb && id1 == u.id;
                        let (core, anchor, alc) = if c1 { (g1, id1, g2) } else { (g2, id2, g1) };
                        let acid = append_atom(&core, anchor, 8, 1, 42.0, 18.0);
                        let key = format!("ester-{}", bond.id);
                        if seen.insert(key.clone()) {
                            let ae = atom_economy(target, &[&acid, &alc]);
                            results.push(RetrosynthesisDisconnection {
                                id: key,
                                name_zh: "酯键 C–O 酯化断键".into(),
                                name_en: "Esterification Disconnection".into(),
                                category: "C-O".into(),
                                disconnection_bond_ids: vec![bond.id],
                                reagents: "EDCI / DMAP, CH₂Cl₂ (或 H₂SO₄ cat.)".into(),
                                conditions: "0 °C → r.t.".into(),
                                estimated_yield: 88,
                                atom_economy_pct: ae,
                                strategic_score: 92,
                                rationale: "切断酯基酰氧键得到羧酸与醇，Steglich 条件温和无强酸脱水副反应。".into(),
                                precursors: vec![
                                    RetroPrecursorBlueprint { title: format!("羧酸前体 ({})", formula_of(&acid)), role: "starting_material".into(), graph: acid },
                                    RetroPrecursorBlueprint { title: format!("醇/酚前体 ({})", formula_of(&alc)), role: "reagent".into(), graph: alc },
                                ],
                            });
                        }
                        continue;
                    }
                }
            }

            // 3. Williamson ether
            if (u.atomic_num == 8 && v.atomic_num == 6 && !v_carb) || (v.atomic_num == 8 && u.atomic_num == 6 && !u_carb) {
                let (o_at, c_at) = if u.atomic_num == 8 { (u, v) } else { (v, u) };
                if adj.get(&o_at.id).map(|l| l.len()).unwrap_or(0) == 2 && !ring_atoms.contains(&c_at.id) {
                    if let Some((g1, g2, id1, id2)) = split_graph_by_bond(target, bond.id) {
                        let c1 = id1 == c_at.id;
                        let (alc, core, anchor) = if c1 { (g2, g1, id1) } else { (g1, g2, id2) };
                        let hal = append_atom(&core, anchor, 35, 1, 42.0, 0.0);
                        let key = format!("ether-{}", bond.id);
                        if seen.insert(key.clone()) {
                            let ae = atom_economy(target, &[&alc, &hal]);
                            results.push(RetrosynthesisDisconnection {
                                id: key,
                                name_zh: "Williamson 醚合成断键".into(),
                                name_en: "Williamson Ether Disconnection".into(),
                                category: "C-O".into(),
                                disconnection_bond_ids: vec![bond.id],
                                reagents: "K₂CO₃ (或 NaH), DMF".into(),
                                conditions: "r.t. – 60 °C".into(),
                                estimated_yield: 85,
                                atom_economy_pct: ae,
                                strategic_score: 84,
                                rationale: "优先切断非芳环侧 C–O 键，以醇/酚亲核体进攻伯/仲卤代烃（SN2），避免芳卤难以直接取代。".into(),
                                precursors: vec![
                                    RetroPrecursorBlueprint { title: format!("酚/醇前体 ({})", formula_of(&alc)), role: "starting_material".into(), graph: alc },
                                    RetroPrecursorBlueprint { title: format!("溴代烃前体 ({})", formula_of(&hal)), role: "reagent".into(), graph: hal },
                                ],
                            });
                        }
                        continue;
                    }
                }
            }

            // 4. Suzuki biaryl
            if u.atomic_num == 6 && v.atomic_num == 6 && ring_atoms.contains(&u.id) && ring_atoms.contains(&v.id) {
                if let Some((g1, g2, id1, id2)) = split_graph_by_bond(target, bond.id) {
                    let ar_br = append_atom(&g1, id1, 35, 1, 42.0, 0.0);
                    let ar_b = append_atom(&g2, id2, 5, 1, -42.0, 0.0);
                    let key = format!("suzuki-{}", bond.id);
                    if seen.insert(key.clone()) {
                        let ae = atom_economy(target, &[&ar_br, &ar_b]);
                        results.push(RetrosynthesisDisconnection {
                            id: key,
                            name_zh: "联芳基 Suzuki–Miyaura 偶联断键".into(),
                            name_en: "Suzuki–Miyaura Biaryl Coupling".into(),
                            category: "C-C".into(),
                            disconnection_bond_ids: vec![bond.id],
                            reagents: "Pd(PPh₃)₄ (5 mol%), K₂CO₃, THF/H₂O".into(),
                            conditions: "80 °C, N₂".into(),
                            estimated_yield: 86,
                            atom_economy_pct: ae,
                            strategic_score: 93,
                            rationale: "在两个芳环连接键处高收敛切断，拆分为芳基溴与芳基硼酸衍生物，条件温和且区域专一。".into(),
                            precursors: vec![
                                RetroPrecursorBlueprint { title: format!("芳基溴前体 ({})", formula_of(&ar_br)), role: "starting_material".into(), graph: ar_br },
                                RetroPrecursorBlueprint { title: format!("芳基硼前体 ({})", formula_of(&ar_b)), role: "reagent".into(), graph: ar_b },
                            ],
                        });
                    }
                    continue;
                }
            }

            // 5. Friedel-Crafts acylation
            if u.atomic_num == 6 && v.atomic_num == 6 {
                let u_ar_v_c = ring_atoms.contains(&u.id) && !ring_atoms.contains(&v.id) && v_carb;
                let v_ar_u_c = ring_atoms.contains(&v.id) && !ring_atoms.contains(&u.id) && u_carb;
                if u_ar_v_c || v_ar_u_c {
                    if let Some((g1, g2, id1, id2)) = split_graph_by_bond(target, bond.id) {
                        let ar1 = (u_ar_v_c && id1 == u.id) || (v_ar_u_c && id1 == v.id);
                        let (arene, acyl_core, anchor) = if ar1 { (g1, g2, id2) } else { (g2, g1, id1) };
                        let acyl_cl = append_atom(&acyl_core, anchor, 17, 1, -42.0, 0.0);
                        let key = format!("fc-acyl-{}", bond.id);
                        if seen.insert(key.clone()) {
                            let ae = atom_economy(target, &[&arene, &acyl_cl]);
                            results.push(RetrosynthesisDisconnection {
                                id: key,
                                name_zh: "Friedel–Crafts 酰基化断键".into(),
                                name_en: "Friedel–Crafts Acylation".into(),
                                category: "C-C".into(),
                                disconnection_bond_ids: vec![bond.id],
                                reagents: "AlCl₃ (1.2 eq), CH₂Cl₂".into(),
                                conditions: "0 °C → r.t.".into(),
                                estimated_yield: 82,
                                atom_economy_pct: ae,
                                strategic_score: 85,
                                rationale: "芳基酮可一步逆推为芳烃与酰氯，无碳正离子重排且不会发生多取代。".into(),
                                precursors: vec![
                                    RetroPrecursorBlueprint { title: format!("芳烃前体 ({})", formula_of(&arene)), role: "starting_material".into(), graph: arene },
                                    RetroPrecursorBlueprint { title: format!("酰氯前体 ({})", formula_of(&acyl_cl)), role: "reagent".into(), graph: acyl_cl },
                                ],
                            });
                        }
                        continue;
                    }
                }

                // 6. Grignard alcohol disconnection
                let has_oh = |c: &AtomNode| -> bool {
                    adj.get(&c.id).is_some_and(|l| {
                        l.iter().any(|&(to, bi)| {
                            target.bonds.get(bi).is_some_and(|b| b.order == 1)
                                && atom_idx.get(&to).is_some_and(|&i| target.atoms[i].atomic_num == 8)
                                && adj.get(&to).map(|ol| ol.len()).unwrap_or(0) == 1
                        })
                    })
                };
                let (u_oh, v_oh) = (has_oh(u), has_oh(v));
                if u_oh != v_oh {
                    if let Some((g1, g2, id1, id2)) = split_graph_by_bond(target, bond.id) {
                        let a1 = (u_oh && id1 == u.id) || (v_oh && id1 == v.id);
                        let (mut carb, anchor, r_core, r_anchor) = if a1 { (g1, id1, g2, id2) } else { (g2, id2, g1, id1) };
                        let oh_bid = carb.bonds.iter().find(|b| {
                            let oid = if b.from == anchor { b.to } else if b.to == anchor { b.from } else { return false };
                            b.order == 1 && carb.atoms.iter().any(|a| a.id == oid && a.atomic_num == 8)
                        }).map(|b| b.id);
                        if let Some(bid) = oh_bid {
                            if let Some(ob) = carb.bonds.iter_mut().find(|b| b.id == bid) { ob.order = 2; }
                        }
                        carb.perceive_implicit_h_and_lone_pairs();
                        refresh_l1_overlays(&mut carb);
                        let grig = append_atom(&r_core, r_anchor, 12, 1, 42.0, 0.0);
                        let key = format!("grignard-{}", bond.id);
                        if seen.insert(key.clone()) {
                            let ae = atom_economy(target, &[&carb, &grig]);
                            results.push(RetrosynthesisDisconnection {
                                id: key,
                                name_zh: "格氏试剂亲核加成断键 (1,1-C–C)".into(),
                                name_en: "Grignard Addition Disconnection".into(),
                                category: "C-C".into(),
                                disconnection_bond_ids: vec![bond.id],
                                reagents: "1) RMgBr, 无水 THF, 0 °C; 2) NH₄Cl(aq)".into(),
                                conditions: "无水惰性气氛".into(),
                                estimated_yield: 84,
                                atom_economy_pct: ae,
                                strategic_score: 81,
                                rationale: "切断醇 α-碳碳键，拆分为醛/酮与有机镁试剂，经典构建碳骨架。".into(),
                                precursors: vec![
                                    RetroPrecursorBlueprint { title: format!("醛/酮前体 ({})", formula_of(&carb)), role: "starting_material".into(), graph: carb },
                                    RetroPrecursorBlueprint { title: format!("格氏试剂 ({})", formula_of(&grig)), role: "reagent".into(), graph: grig },
                                ],
                            });
                        }
                    }
                }
            }
        }

        // 7. Wittig C=C
        if !in_ring && bond.order == 2 && u.atomic_num == 6 && v.atomic_num == 6 {
            if let Some((g1, g2, id1, id2)) = split_graph_by_bond(target, bond.id) {
                let ald = append_atom(&g1, id1, 8, 2, 40.0, -14.0);
                let br = append_atom(&g2, id2, 35, 1, -40.0, 0.0);
                let key = format!("wittig-{}", bond.id);
                if seen.insert(key.clone()) {
                    let ae = atom_economy(target, &[&ald, &br]);
                    results.push(RetrosynthesisDisconnection {
                        id: key,
                        name_zh: "Wittig 烯烃 C=C 断键".into(),
                        name_en: "Wittig Olefination Disconnection".into(),
                        category: "C=C".into(),
                        disconnection_bond_ids: vec![bond.id],
                        reagents: "PPh₃, n-BuLi (或 KOtBu), THF".into(),
                        conditions: "-78 °C → r.t.".into(),
                        estimated_yield: 83,
                        atom_economy_pct: ae,
                        strategic_score: 86,
                        rationale: "精准定位 C=C 双键位置，避免消除反应的 Zaitsev/Hofmann 区域异构混合物。".into(),
                        precursors: vec![
                            RetroPrecursorBlueprint { title: format!("羰基前体 ({})", formula_of(&ald)), role: "starting_material".into(), graph: ald },
                            RetroPrecursorBlueprint { title: format!("磷叶立德卤代烃前体 ({})", formula_of(&br)), role: "reagent".into(), graph: br },
                        ],
                    });
                }
            }
        }

        // 8. Imine C=N
        if !in_ring && bond.order == 2 && ((u.atomic_num == 6 && v.atomic_num == 7) || (u.atomic_num == 7 && v.atomic_num == 6)) {
            if let Some((g1, g2, id1, id2)) = split_graph_by_bond(target, bond.id) {
                let c1 = if u.atomic_num == 6 { id1 == u.id } else { id1 == v.id };
                let (c_core, c_anc, amine) = if c1 { (g1, id1, g2) } else { (g2, id2, g1) };
                let carb = append_atom(&c_core, c_anc, 8, 2, 40.0, -14.0);
                let key = format!("imine-{}", bond.id);
                if seen.insert(key.clone()) {
                    let ae = atom_economy(target, &[&carb, &amine]);
                    results.push(RetrosynthesisDisconnection {
                        id: key,
                        name_zh: "亚胺 / 席夫碱 C=N 缩合断键".into(),
                        name_en: "Imine Condensation Disconnection".into(),
                        category: "C=N".into(),
                        disconnection_bond_ids: vec![bond.id],
                        reagents: "AcOH (cat.), 4 Å 分子筛, EtOH".into(),
                        conditions: "回流或室温".into(),
                        estimated_yield: 92,
                        atom_economy_pct: ae,
                        strategic_score: 90,
                        rationale: "C=N 双键可一步逆推为醛/酮与伯胺缩合，唯一副产物为水，原子经济性高。".into(),
                        precursors: vec![
                            RetroPrecursorBlueprint { title: format!("醛/酮前体 ({})", formula_of(&carb)), role: "starting_material".into(), graph: carb },
                            RetroPrecursorBlueprint { title: format!("伯胺前体 ({})", formula_of(&amine)), role: "reagent".into(), graph: amine },
                        ],
                    });
                }
            }
        }
    }

    // 8b. Heterocycle disconnections
    let rings5 = find_rings_of_size(target, &adj, 5);
    let rings6 = find_rings_of_size(target, &adj, 6);
    for r5 in &rings5 {
        let n_in_5: Vec<u32> = r5.iter().copied().filter(|id| atom_idx.get(id).is_some_and(|&i| target.atoms[i].atomic_num == 7)).collect();
        if n_in_5.len() == 1 {
            let fused = rings6.iter().any(|r6| {
                r5.iter().filter(|id| r6.contains(id)).count() == 2
                    && r6.iter().all(|id| atom_idx.get(id).is_some_and(|&i| target.atoms[i].atomic_num == 6))
            });
            if fused && seen.insert("hetero-indole".into()) {
                let phnh = make_simple_reagent("retro-phnhnh2", &[(1,6,0.0,0.0),(2,6,40.0,-23.0),(3,6,80.0,0.0),(4,6,80.0,46.0),(5,6,40.0,69.0),(6,6,0.0,46.0),(7,7,120.0,0.0),(8,7,160.0,-23.0)], &[(1,2,2),(2,3,1),(3,4,2),(4,5,1),(5,6,2),(6,1,1),(3,7,1),(7,8,1)]);
                let ket = make_simple_reagent("retro-ketone", &[(1,6,0.0,0.0),(2,6,44.0,0.0),(3,6,88.0,0.0),(4,8,44.0,-44.0)], &[(1,2,1),(2,3,1),(2,4,2)]);
                let ae = atom_economy(target, &[&phnh, &ket]);
                results.push(RetrosynthesisDisconnection {
                    id: "hetero-indole".into(), name_zh: "吲哚骨架 Fischer 杂环关环断键".into(), name_en: "Fischer Indole Synthesis Disconnection".into(),
                    category: "Heterocycle".into(), disconnection_bond_ids: vec![], reagents: "AcOH / H₂SO₄ (cat.) 或 ZnCl₂, EtOH".into(), conditions: "80 °C 回流, 4 h".into(),
                    estimated_yield: 80, atom_economy_pct: ae, strategic_score: 87,
                    rationale: "识别到吲哚稠合杂环骨架，可通过经典 Fischer 吲哚合成由芳基肼与醛/酮经 [3,3]-σ 重排一步关环构筑。".into(),
                    precursors: vec![
                        RetroPrecursorBlueprint { title: format!("芳基肼前体 ({})", formula_of(&phnh)), role: "starting_material".into(), graph: phnh },
                        RetroPrecursorBlueprint { title: format!("酮/醛前体 ({})", formula_of(&ket)), role: "reagent".into(), graph: ket },
                    ],
                });
            }
        } else if n_in_5.len() == 2 {
            let i0 = r5.iter().position(|&x| x == n_in_5[0]).unwrap_or(0);
            let i1 = r5.iter().position(|&x| x == n_in_5[1]).unwrap_or(0);
            let diff = i0.abs_diff(i1);
            if (diff == 1 || diff == 4) && seen.insert("hetero-pyrazole".into()) {
                let dione = make_simple_reagent("retro-13dione", &[(1,6,0.0,0.0),(2,6,44.0,0.0),(3,8,44.0,-44.0),(4,6,88.0,0.0),(5,6,132.0,0.0),(6,8,132.0,-44.0),(7,6,176.0,0.0)], &[(1,2,1),(2,3,2),(2,4,1),(4,5,1),(5,6,2),(5,7,1)]);
                let hyd = make_simple_reagent("retro-n2h4", &[(1,7,0.0,0.0),(2,7,44.0,0.0)], &[(1,2,1)]);
                let ae = atom_economy(target, &[&dione, &hyd]);
                results.push(RetrosynthesisDisconnection {
                    id: "hetero-pyrazole".into(), name_zh: "吡唑环 Knorr 缩合关环断键".into(), name_en: "Knorr Pyrazole Condensation".into(),
                    category: "Heterocycle".into(), disconnection_bond_ids: vec![], reagents: "AcOH (cat.), EtOH".into(), conditions: "回流, 3 h".into(),
                    estimated_yield: 88, atom_economy_pct: ae, strategic_score: 89,
                    rationale: "识别到 1,2-二唑（吡唑）杂芳环，逆推为 1,3-二羰基化合物与肼的双缩合关环，副产物仅两分子水。".into(),
                    precursors: vec![
                        RetroPrecursorBlueprint { title: format!("1,3-二羰基前体 ({})", formula_of(&dione)), role: "starting_material".into(), graph: dione },
                        RetroPrecursorBlueprint { title: format!("肼/取代肼 ({})", formula_of(&hyd)), role: "reagent".into(), graph: hyd },
                    ],
                });
            }
        }
    }
    for r6 in &rings6 {
        let n_in_6: Vec<u32> = r6.iter().copied().filter(|id| atom_idx.get(id).is_some_and(|&i| target.atoms[i].atomic_num == 7)).collect();
        if n_in_6.len() == 2 {
            let i0 = r6.iter().position(|&x| x == n_in_6[0]).unwrap_or(0);
            let i1 = r6.iter().position(|&x| x == n_in_6[1]).unwrap_or(0);
            let diff = i0.abs_diff(i1);
            if (diff == 2 || diff == 4) && seen.insert("hetero-pyrimidine".into()) {
                let amid = make_simple_reagent("retro-amidine", &[(1,6,0.0,0.0),(2,6,44.0,0.0),(3,7,88.0,-24.0),(4,7,88.0,24.0)], &[(1,2,1),(2,3,2),(2,4,1)]);
                let dione = make_simple_reagent("retro-13dione-pyr", &[(1,6,0.0,0.0),(2,6,44.0,0.0),(3,8,44.0,-44.0),(4,6,88.0,0.0),(5,6,132.0,0.0),(6,8,132.0,-44.0),(7,6,176.0,0.0)], &[(1,2,1),(2,3,2),(2,4,1),(4,5,1),(5,6,2),(5,7,1)]);
                let ae = atom_economy(target, &[&amid, &dione]);
                results.push(RetrosynthesisDisconnection {
                    id: "hetero-pyrimidine".into(), name_zh: "嘧啶环 Pinner 缩合关环断键".into(), name_en: "Pinner Pyrimidine Synthesis".into(),
                    category: "Heterocycle".into(), disconnection_bond_ids: vec![], reagents: "NaOEt (或 K₂CO₃), EtOH".into(), conditions: "80 °C 回流, 6 h".into(),
                    estimated_yield: 84, atom_economy_pct: ae, strategic_score: 88,
                    rationale: "识别到 1,3-二嗪（嘧啶）药物化学核心杂环，逆推为脒与 1,3-二羰基化合物的 Pinner 缩合关环。".into(),
                    precursors: vec![
                        RetroPrecursorBlueprint { title: format!("脒前体 ({})", formula_of(&amid)), role: "starting_material".into(), graph: amid },
                        RetroPrecursorBlueprint { title: format!("1,3-二羰基前体 ({})", formula_of(&dione)), role: "reagent".into(), graph: dione },
                    ],
                });
            }
        }
    }

    // 8.5 Reductive amination
    for bond in &target.bonds {
        if bond.order != 1 || is_bond_in_ring(target, &adj, bond) { continue; }
        let (Some(&iu), Some(&iv)) = (atom_idx.get(&bond.from), atom_idx.get(&bond.to)) else { continue };
        let (u, v) = (&target.atoms[iu], &target.atoms[iv]);
        let (c_at, n_at) = if u.atomic_num == 6 && v.atomic_num == 7 { (u, v) }
            else if u.atomic_num == 7 && v.atomic_num == 6 { (v, u) } else { continue };
        if has_carbonyl_o(target, c_at, &adj, &atom_idx) || ring_atoms.contains(&c_at.id) { continue; }
        if adj.get(&c_at.id).is_some_and(|l| l.iter().any(|&(_, bi)| target.bonds.get(bi).is_some_and(|b| b.order >= 2))) { continue; }
        if adj.get(&n_at.id).is_some_and(|l| l.iter().any(|&(to, _)| atom_idx.get(&to).is_some_and(|&i| has_carbonyl_o(target, &target.atoms[i], &adj, &atom_idx)))) { continue; }
        if let Some((g1, g2, id1, _)) = split_graph_by_bond(target, bond.id) {
            let (c_frag, n_frag) = if id1 == c_at.id { (g1, g2) } else { (g2, g1) };
            let carb = append_atom(&c_frag, c_at.id, 8, 2, 0.0, -42.0);
            let key = format!("reductive-amination-{}", bond.id);
            if seen.insert(key.clone()) {
                let ae = atom_economy(target, &[&carb, &n_frag]);
                results.push(RetrosynthesisDisconnection {
                    id: key, name_zh: "还原胺化 C–N 战略断键".into(), name_en: "Reductive Amination Disconnection".into(),
                    category: "C-N".into(), disconnection_bond_ids: vec![bond.id], reagents: "NaBH(OAc)₃ 或 NaBH₃CN, AcOH, DCE".into(),
                    conditions: "r.t., 4–12 h".into(), estimated_yield: 87, atom_economy_pct: ae, strategic_score: 86,
                    rationale: "切断 sp³ C–N 单键并回溯为醛/酮与胺的还原胺化缩合，条件温和且避免卤代烃过烷基化副反应。".into(),
                    precursors: vec![
                        RetroPrecursorBlueprint { title: format!("醛/酮前体 ({})", formula_of(&carb)), role: "starting_material".into(), graph: carb },
                        RetroPrecursorBlueprint { title: format!("胺前体 ({})", formula_of(&n_frag)), role: "reagent".into(), graph: n_frag },
                    ],
                });
            }
            break;
        }
    }

    // 8.6 Silyl ether
    for bond in &target.bonds {
        if bond.order != 1 || is_bond_in_ring(target, &adj, bond) { continue; }
        let (Some(&iu), Some(&iv)) = (atom_idx.get(&bond.from), atom_idx.get(&bond.to)) else { continue };
        let (u, v) = (&target.atoms[iu], &target.atoms[iv]);
        let si_id = if u.atomic_num == 8 && v.atomic_num == 14 { v.id }
            else if u.atomic_num == 14 && v.atomic_num == 8 { u.id } else { continue };
        if let Some((g1, g2, id1, _)) = split_graph_by_bond(target, bond.id) {
            let (si_frag, alc_frag) = if id1 == si_id { (g1, g2) } else { (g2, g1) };
            let silyl_cl = append_atom(&si_frag, si_id, 17, 1, 44.0, 0.0);
            let key = format!("pg-silyl-{}", bond.id);
            if seen.insert(key.clone()) {
                let ae = atom_economy(target, &[&alc_frag, &silyl_cl]);
                results.push(RetrosynthesisDisconnection {
                    id: key, name_zh: "硅醚保护基安装/脱除断键".into(), name_en: "Silyl Ether Protection Disconnection".into(),
                    category: "C-O".into(), disconnection_bond_ids: vec![bond.id], reagents: "R₃SiCl, Imidazole, DMF（脱保护：TBAF, THF）".into(),
                    conditions: "0 °C → r.t., 2 h".into(), estimated_yield: 94, atom_economy_pct: ae, strategic_score: 84,
                    rationale: "识别到 O–Si 硅醚保护基团，可高收率逆推为游离羟基前体与氯硅烷保护试剂。".into(),
                    precursors: vec![
                        RetroPrecursorBlueprint { title: format!("游离醇前体 ({})", formula_of(&alc_frag)), role: "starting_material".into(), graph: alc_frag },
                        RetroPrecursorBlueprint { title: format!("氯硅烷试剂 ({})", formula_of(&silyl_cl)), role: "reagent".into(), graph: silyl_cl },
                    ],
                });
            }
            break;
        }
    }

    // 8.7 Acetal / Ketal
    for bond in &target.bonds {
        if bond.order != 1 || is_bond_in_ring(target, &adj, bond) { continue; }
        let (Some(&iu), Some(&iv)) = (atom_idx.get(&bond.from), atom_idx.get(&bond.to)) else { continue };
        let (u, v) = (&target.atoms[iu], &target.atoms[iv]);
        let (c_at, o_at) = if u.atomic_num == 6 && v.atomic_num == 8 { (u, v) }
            else if u.atomic_num == 8 && v.atomic_num == 6 { (v, u) } else { continue };
        if has_carbonyl_o(target, c_at, &adj, &atom_idx) { continue; }
        let single_o = adj.get(&c_at.id).map(|l| l.iter().filter(|&&(to, bi)| target.bonds.get(bi).is_some_and(|b| b.order == 1) && atom_idx.get(&to).is_some_and(|&i| target.atoms[i].atomic_num == 8)).count()).unwrap_or(0);
        if single_o < 2 || adj.get(&o_at.id).map(|l| l.len()).unwrap_or(0) < 2 { continue; }
        if let Some((g1, g2, id1, _)) = split_graph_by_bond(target, bond.id) {
            let (c_frag, alc_frag) = if id1 == c_at.id { (g1, g2) } else { (g2, g1) };
            let key = format!("acetal-{}", bond.id);
            if seen.insert(key.clone()) {
                let ae = atom_economy(target, &[&c_frag, &alc_frag]);
                results.push(RetrosynthesisDisconnection {
                    id: key, name_zh: "缩酮 / 缩醛 C–O 水解断键".into(), name_en: "Acetal / Ketal Hydrolysis Disconnection".into(),
                    category: "C-O".into(), disconnection_bond_ids: vec![bond.id], reagents: "PPTS 或 CSA (cat.), 分子筛 4Å, CH₂Cl₂".into(),
                    conditions: "r.t., 2–6 h".into(), estimated_yield: 89, atom_economy_pct: ae, strategic_score: 88,
                    rationale: "识别到缩醛/缩酮中心（单碳连双氧），逆推为醇与半缩酮/羰基砌块，是聚醚与糖苷天然产物的经典收敛断键。".into(),
                    precursors: vec![
                        RetroPrecursorBlueprint { title: format!("缩酮/羰基砌块 ({})", formula_of(&c_frag)), role: "starting_material".into(), graph: c_frag },
                        RetroPrecursorBlueprint { title: format!("醇砌块 ({})", formula_of(&alc_frag)), role: "reagent".into(), graph: alc_frag },
                    ],
                });
            }
        }
    }

    // 8.8 Aldol / 1,3-dioxygenated
    for bond in &target.bonds {
        if bond.order != 1 || is_bond_in_ring(target, &adj, bond) { continue; }
        let (Some(&iu), Some(&iv)) = (atom_idx.get(&bond.from), atom_idx.get(&bond.to)) else { continue };
        let (u, v) = (&target.atoms[iu], &target.atoms[iv]);
        if u.atomic_num != 6 || v.atomic_num != 6 { continue; }
        let has_so = |cid: u32| adj.get(&cid).is_some_and(|l| l.iter().any(|&(to, bi)| target.bonds.get(bi).is_some_and(|b| b.order == 1) && atom_idx.get(&to).is_some_and(|&i| target.atoms[i].atomic_num == 8)));
        let is_alpha = |cid: u32, ex: u32| adj.get(&cid).is_some_and(|l| l.iter().any(|&(to, bi)| to != ex && target.bonds.get(bi).is_some_and(|b| b.order == 1) && atom_idx.get(&to).is_some_and(|&i| { let nb = &target.atoms[i]; nb.atomic_num == 6 && (has_carbonyl_o(target, nb, &adj, &atom_idx) || has_so(nb.id)) })));
        let u_beta = has_so(u.id) && is_alpha(v.id, u.id);
        let v_beta = has_so(v.id) && is_alpha(u.id, v.id);
        if u_beta == v_beta { continue; }
        if let Some((g1, g2, id1, _)) = split_graph_by_bond(target, bond.id) {
            let beta_id = if u_beta { u.id } else { v.id };
            let (mut beta, enol) = if id1 == beta_id { (g1, g2) } else { (g2, g1) };
            let oh_bid = beta.bonds.iter().find(|b| {
                let oid = if b.from == beta_id { b.to } else if b.to == beta_id { b.from } else { return false };
                let deg = beta.bonds.iter().filter(|x| x.from == oid || x.to == oid).count();
                b.order == 1 && deg == 1 && beta.atoms.iter().any(|a| a.id == oid && a.atomic_num == 8)
            }).map(|b| b.id);
            if let Some(bid) = oh_bid {
                if let Some(ob) = beta.bonds.iter_mut().find(|b| b.id == bid) { ob.order = 2; }
            }
            beta.perceive_implicit_h_and_lone_pairs();
            refresh_l1_overlays(&mut beta);
            let key = format!("aldol-13-{}", bond.id);
            if seen.insert(key.clone()) {
                let ae = atom_economy(target, &[&beta, &enol]);
                results.push(RetrosynthesisDisconnection {
                    id: key, name_zh: "Aldol / 1,3-二氧聚酮收敛 C–C 断键".into(), name_en: "Aldol / Polyketide 1,3-Dioxygenated Disconnection".into(),
                    category: "C-C".into(), disconnection_bond_ids: vec![bond.id], reagents: "LDA 或 Bu₂BOTf / i-Pr₂NEt, THF/CH₂Cl₂".into(),
                    conditions: "-78 °C → 0 °C".into(), estimated_yield: 85, atom_economy_pct: ae, strategic_score: 87,
                    rationale: "识别到 1,3-二氧/β-羟基骨架，通过立体可控 Aldol 缩合将长链聚酮/多羟基骨架一分为二。".into(),
                    precursors: vec![
                        RetroPrecursorBlueprint { title: format!("醛/酮片段 ({})", formula_of(&beta)), role: "starting_material".into(), graph: beta },
                        RetroPrecursorBlueprint { title: format!("烯醇/α-碳片段 ({})", formula_of(&enol)), role: "reagent".into(), graph: enol },
                    ],
                });
            }
        }
    }

    // 9. FGI fallback
    if results.len() < 2 {
        for bond in &target.bonds {
            let (Some(&iu), Some(&iv)) = (atom_idx.get(&bond.from), atom_idx.get(&bond.to)) else { continue };
            let (u, v) = (&target.atoms[iu], &target.atoms[iv]);
            if bond.order == 1 && ((u.atomic_num == 6 && v.atomic_num == 8) || (u.atomic_num == 8 && v.atomic_num == 6)) {
                let o_id = if u.atomic_num == 8 { u.id } else { v.id };
                if adj.get(&o_id).map(|l| l.len()).unwrap_or(0) == 1 {
                    let mut ket = target.clone();
                    if let Some(b) = ket.bonds.iter_mut().find(|x| x.id == bond.id) { b.order = 2; }
                    ket.perceive_implicit_h_and_lone_pairs();
                    refresh_l1_overlays(&mut ket);
                    let key = format!("fgi-red-{}", bond.id);
                    if seen.insert(key.clone()) {
                        let ae = atom_economy(target, &[&ket]);
                        results.push(RetrosynthesisDisconnection {
                            id: key, name_zh: "FGI：羰基还原制醇".into(), name_en: "FGI: Carbonyl Reduction".into(),
                            category: "FGI".into(), disconnection_bond_ids: vec![bond.id], reagents: "NaBH₄, MeOH".into(),
                            conditions: "0 °C → r.t., 1 h".into(), estimated_yield: 95, atom_economy_pct: ae, strategic_score: 76,
                            rationale: "将羟基通过官能团互变回溯为对应醛/酮，便于进一步进行酰基化或醇醛断键。".into(),
                            precursors: vec![RetroPrecursorBlueprint { title: format!("醛/酮前体 ({})", formula_of(&ket)), role: "starting_material".into(), graph: ket }],
                        });
                    }
                    break;
                }
            }
        }
    }

    let target_heavy = target.atoms.iter().filter(|a| a.atomic_num > 1).count();
    for r in &mut results {
        let mut score = r.strategic_score;
        if target_heavy >= 16 && r.precursors.len() == 2 {
            let h1 = r.precursors[0].graph.atoms.iter().filter(|a| a.atomic_num > 1).count() as f64;
            let h2 = r.precursors[1].graph.atoms.iter().filter(|a| a.atomic_num > 1).count() as f64;
            let min_h = h1.min(h2);
            let ratio = min_h / (h1 + h2).max(1.0);
            if min_h <= 2.0 || ratio < 0.06 { score -= 22; }
            else if ratio < 0.14 { score -= 10; }
            else if ratio >= 0.25 { score += (10.0 + (ratio - 0.25) * 32.0).round() as i32; }
            else { score += ((ratio - 0.14) * 60.0).round() as i32; }
        }
        r.strategic_score = score.clamp(10, 99);
    }
    results.sort_by(|a, b| {
        b.strategic_score
            .cmp(&a.strategic_score)
            .then_with(|| b.atom_economy_pct.partial_cmp(&a.atom_economy_pct).unwrap_or(std::cmp::Ordering::Equal))
    });

    let mut diversified = Vec::new();
    let mut name_cnt: HashMap<String, usize> = HashMap::new();
    for r in results {
        let c = name_cnt.entry(r.name_zh.clone()).or_insert(0);
        if *c >= 2 { continue; }
        *c += 1;
        diversified.push(r);
        if diversified.len() >= 8 { break; }
    }
    diversified
}

pub fn check_commercial_availability_core(
    g: &ChemGraph,
    blocks: &[BuildingBlockInput],
    max_price: f64,
) -> BuildingBlockCheck {
    let formula = formula_of(g);
    if let Some(hit) = blocks.iter().find(|b| b.formula == formula && b.price_usd_per_g <= max_price) {
        return BuildingBlockCheck {
            purchasable: true,
            price_usd_per_g: Some(hit.price_usd_per_g),
            catalog_name: Some(hit.name_zh.clone()),
            supplier: Some(hit.supplier.clone()),
        };
    }
    let heavy = g.atoms.iter().filter(|a| a.atomic_num > 1).count();
    if heavy <= 5 {
        return BuildingBlockCheck {
            purchasable: true,
            price_usd_per_g: Some(0.15),
            catalog_name: Some(format!("基础小分子砌块 ({formula})")),
            supplier: Some("Generic Commodity".into()),
        };
    }
    BuildingBlockCheck { purchasable: false, price_usd_per_g: None, catalog_name: None, supplier: None }
}

pub fn search_multi_step_retrosynthesis_core(req: &MultiStepRetroRequest) -> Vec<MultiStepRetroRoute> {
    let max_depth = req.max_depth.unwrap_or(3).clamp(1, 10);
    let beam_width = req.beam_width.unwrap_or(3).clamp(1, 5);
    let max_price = req.max_price_usd_per_g.unwrap_or(1.0);
    let max_nodes = 48usize;

    let mut uid = 1usize;

    struct Expander<'a> {
        blocks: &'a [BuildingBlockInput],
        max_depth: usize,
        max_price: f64,
        max_nodes: usize,
        uid: usize,
        cnt: usize,
    }
    impl<'a> Expander<'a> {
        fn run(&mut self, g: &ChemGraph, title: &str, depth: usize, visited: &HashSet<String>) -> MultiStepRetroNode {
            self.cnt += 1;
            let formula = formula_of(g);
            let avail = check_commercial_availability_core(g, self.blocks, self.max_price);
            let id = format!("rt-{}", self.uid);
            self.uid += 1;
            if depth >= self.max_depth || self.cnt >= self.max_nodes || (depth > 0 && avail.purchasable) {
                return MultiStepRetroNode {
                    id,
                    title: avail.catalog_name.clone().map(|c| format!("{c} ({formula})")).unwrap_or_else(|| title.to_string()),
                    formula,
                    depth,
                    graph: g.clone(),
                    availability: avail,
                    chosen_step: None,
                    children: vec![],
                };
            }
            let best = plan_retrosynthesis_core(g).into_iter().next();
            let Some(best_step) = best else {
                return MultiStepRetroNode { id, title: title.to_string(), formula, depth, graph: g.clone(), availability: avail, chosen_step: None, children: vec![] };
            };
            let mut next_v = visited.clone();
            next_v.insert(formula.clone());
            let mut children = Vec::new();
            for p in &best_step.precursors {
                let pf = formula_of(&p.graph);
                if next_v.contains(&pf) {
                    let cid = format!("rt-{}", self.uid);
                    self.uid += 1;
                    children.push(MultiStepRetroNode {
                        id: cid, title: p.title.clone(), formula: pf, depth: depth + 1, graph: p.graph.clone(),
                        availability: check_commercial_availability_core(&p.graph, self.blocks, self.max_price),
                        chosen_step: None, children: vec![],
                    });
                } else {
                    children.push(self.run(&p.graph, &p.title, depth + 1, &next_v));
                }
            }
            MultiStepRetroNode { id, title: title.to_string(), formula, depth, graph: g.clone(), availability: avail, chosen_step: Some(best_step), children }
        }
    }

    let root_steps: Vec<RetrosynthesisDisconnection> = plan_retrosynthesis_core(&req.target_graph).into_iter().take(beam_width).collect();
    let root_formula = formula_of(&req.target_graph);
    let mut routes = Vec::new();
    for (i, first) in root_steps.into_iter().enumerate() {
        let mut exp = Expander { blocks: &req.building_blocks, max_depth, max_price, max_nodes, uid, cnt: 1 };
        let mut visited = HashSet::new();
        visited.insert(root_formula.clone());
        let mut children = Vec::new();
        for p in &first.precursors {
            children.push(exp.run(&p.graph, &p.title, 1, &visited));
        }
        uid = exp.uid;
        let root = MultiStepRetroNode {
            id: format!("rt-root-{}", i + 1),
            title: req.target_title.clone(),
            formula: root_formula.clone(),
            depth: 0,
            graph: req.target_graph.clone(),
            availability: check_commercial_availability_core(&req.target_graph, &req.building_blocks, max_price),
            chosen_step: Some(first),
            children,
        };
        fn walk(n: &MultiStepRetroNode, steps: &mut usize, yf: &mut f64, ae_sum: &mut f64, leaves: &mut usize, buy_leaves: &mut usize) {
            if let Some(ref st) = n.chosen_step {
                if !n.children.is_empty() {
                    *steps += 1;
                    *yf *= ((st.estimated_yield as f64) / 100.0).clamp(0.1, 1.0);
                    *ae_sum += st.atom_economy_pct;
                    for c in &n.children { walk(c, steps, yf, ae_sum, leaves, buy_leaves); }
                    return;
                }
            }
            *leaves += 1;
            if n.availability.purchasable { *buy_leaves += 1; }
        }
        let (mut steps, mut yf, mut ae_sum, mut leaves, mut buy_leaves) = (0usize, 1.0f64, 0.0f64, 0usize, 0usize);
        walk(&root, &mut steps, &mut yf, &mut ae_sum, &mut leaves, &mut buy_leaves);
        let ratio = if leaves > 0 { ((buy_leaves as f64 / leaves as f64) * 1000.0).round() / 10.0 } else { 0.0 };
        let ov_y = (yf * 1000.0).round() / 10.0;
        let avg_ae = if steps > 0 { ((ae_sum / steps as f64) * 10.0).round() / 10.0 } else { 0.0 };
        let step_pen = 100.0 - ((steps.saturating_sub(1)) as f64) * 18.0;
        let score = (ratio * 0.45 + avg_ae * 0.25 + ov_y * 0.2 + step_pen.max(0.0) * 0.1).round() as i32;
        routes.push(MultiStepRetroRoute {
            id: format!("multi-route-{}", i + 1),
            root,
            total_steps: steps,
            all_leaves_purchasable: leaves > 0 && buy_leaves == leaves,
            purchasable_leaf_ratio: ratio,
            overall_yield_pct: ov_y,
            avg_atom_economy_pct: avg_ae,
            route_score: score,
            leaf_count: leaves,
        });
    }
    routes.sort_by(|a, b| b.route_score.cmp(&a.route_score));
    routes
}
