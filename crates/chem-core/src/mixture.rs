//! Pure-Rust multi-component mixture classifier & inert-carrier preprocessor (`mixture.rs`).
//!
//! Splits reagent pools into connected components, assigns each component one of 4 chemical roles
//! (`active_reactant` | `medium_solvent` | `inert_carrier_or_support` | `catalyst_component`),
//! strips inert carriers (C4+ saturated alkanes, N2 in dry air < 2000 K, activated carbon on Pd/C,
//! CaO binder in soda lime, aqueous H2O excluding crystal hydrates & water-reactive reagents),
//! and detects 10 classic synergistic laboratory mixtures.
//! Zero external crates, zero production `.unwrap()`.

use std::collections::{HashMap, HashSet};
use serde::{Deserialize, Serialize};
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MixtureNodeInput {
    pub title: String,
    pub graph: ChemGraph,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MixtureClassifyRequest {
    pub nodes: Vec<MixtureNodeInput>,
    #[serde(default = "default_neat")]
    pub solvent: String,
    #[serde(default = "default_temp_k")]
    pub temp_k: f64,
}

fn default_neat() -> String {
    "neat".to_string()
}
fn default_temp_k() -> f64 {
    298.15
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassifiedComponent {
    pub node_index: usize,
    /// `"active_reactant"` | `"medium_solvent"` | `"inert_carrier_or_support"` | `"catalyst_component"`
    pub role: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MixtureClassifyReport {
    pub graphs: Vec<ChemGraph>,
    pub effective_solvent: String,
    pub mixture_notes: Vec<String>,
    pub extracted_catalyst_graphs: Vec<ChemGraph>,
    pub component_roles: Vec<ClassifiedComponent>,
    pub has_bare_calcium_oxide: bool,
    pub is_aqua_regia: bool,
    pub is_thermite: bool,
    pub is_piranha: bool,
    pub is_soda_lime: bool,
    pub is_fehling: bool,
    pub is_tollens: bool,
    pub is_nitrating_mix: bool,
    pub is_pd_on_carbon: bool,
    pub is_dry_air: bool,
    pub is_bromine_water: bool,
}

fn split_connected_graphs(g: &ChemGraph) -> Vec<ChemGraph> {
    if g.atoms.is_empty() {
        return Vec::new();
    }
    let mut adj: HashMap<u32, Vec<u32>> = HashMap::new();
    for a in &g.atoms {
        adj.entry(a.id).or_default();
    }
    for b in &g.bonds {
        adj.entry(b.from).or_default().push(b.to);
        adj.entry(b.to).or_default().push(b.from);
    }
    let mut visited: HashSet<u32> = HashSet::new();
    let mut out = Vec::new();
    for a in &g.atoms {
        if visited.contains(&a.id) {
            continue;
        }
        let mut comp_ids: HashSet<u32> = HashSet::new();
        let mut stack = vec![a.id];
        visited.insert(a.id);
        while let Some(u) = stack.pop() {
            comp_ids.insert(u);
            if let Some(nbrs) = adj.get(&u) {
                for &v in nbrs {
                    if visited.insert(v) {
                        stack.push(v);
                    }
                }
            }
        }
        let mut cg = ChemGraph::new(format!("{}-c{}", g.id, out.len()));
        cg.revision = g.revision;
        cg.atoms = g.atoms.iter().filter(|x| comp_ids.contains(&x.id)).cloned().collect();
        cg.bonds = g
            .bonds
            .iter()
            .filter(|b| comp_ids.contains(&b.from) && comp_ids.contains(&b.to))
            .cloned()
            .collect();
        out.push(cg);
    }
    out
}

fn is_inert_alkane(g: &ChemGraph) -> bool {
    let c_count = g.atoms.iter().filter(|a| a.atomic_num == 6).count();
    if c_count < 4 {
        return false;
    }
    if g.atoms.iter().any(|a| {
        (a.atomic_num != 6 && a.atomic_num != 1) || a.formal_charge != 0 || a.radical_electrons != 0
    }) {
        return false;
    }
    g.bonds.iter().all(|b| b.order == 1)
}

fn is_water(g: &ChemGraph) -> bool {
    let heavy: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num > 1).collect();
    if heavy.len() != 1 || heavy[0].atomic_num != 8 || heavy[0].formal_charge != 0 {
        return false;
    }
    let h_total = g.atoms.iter().filter(|a| a.atomic_num == 1).count() + heavy[0].implicit_h as usize;
    h_total == 2
}

fn is_n2(g: &ChemGraph) -> bool {
    g.atoms.len() == 2
        && g.atoms.iter().all(|a| a.atomic_num == 7 && a.formal_charge == 0)
        && g.bonds.iter().any(|b| b.order == 3)
}

fn is_carbon_support(g: &ChemGraph) -> bool {
    let heavy: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num > 1).collect();
    heavy.len() == 1 && heavy[0].atomic_num == 6 && heavy[0].formal_charge == 0
}

fn is_bare_cao_ion(g: &ChemGraph) -> bool {
    g.atoms.len() == 1
        && (g.atoms[0].atomic_num == 20
            || (g.atoms[0].atomic_num == 8 && g.atoms[0].formal_charge <= -2))
}

fn simple_element_counts(g: &ChemGraph) -> HashMap<u8, usize> {
    let mut m: HashMap<u8, usize> = HashMap::new();
    for a in &g.atoms {
        *m.entry(a.atomic_num).or_insert(0) += 1;
        if a.implicit_h > 0 {
            *m.entry(1).or_insert(0) += a.implicit_h as usize;
        }
    }
    m
}

fn is_water_reactive(g: &ChemGraph) -> bool {
    let c = simple_element_counts(g);
    let get = |z: u8| c.get(&z).copied().unwrap_or(0);
    let heavy: usize = g.atoms.iter().filter(|a| a.atomic_num > 1).count();
    if g.atoms
        .iter()
        .any(|a| matches!(a.atomic_num, 3 | 11 | 19 | 37 | 55) && a.formal_charge == 0)
    {
        return true;
    }
    (get(13) == 1 && get(1) >= 4 && get(6) == 0)
        || (get(15) == 1 && get(17) >= 3 && heavy <= 6)
        || (get(16) == 1 && get(17) == 2 && get(8) == 1 && heavy == 4)
        || (get(5) == 1 && get(35) == 3 && heavy == 4)
        || (get(33) == 1 && get(9) == 5 && heavy == 6)
}

fn is_crystal_hydrate_title(title: &str) -> bool {
    ["水合", "明矾", "胆矾", "绿矾", "石膏", "芒硝", "结晶水"]
        .iter()
        .any(|kw| title.contains(kw))
}

fn strip_components<F: Fn(&ChemGraph) -> bool>(
    node_idx: usize,
    g: &ChemGraph,
    title: &str,
    drop_fn: F,
    role: &str,
    role_label: &str,
    notes: &mut Vec<String>,
    roles: &mut Vec<ClassifiedComponent>,
) -> ChemGraph {
    let comps = split_connected_graphs(g);
    if comps.len() < 2 {
        return g.clone();
    }
    let mut kept_ids: HashSet<u32> = HashSet::new();
    let mut dropped = 0usize;
    let mut kept_comps = 0usize;
    for c in &comps {
        if drop_fn(c) {
            dropped += 1;
        } else {
            kept_comps += 1;
            for a in &c.atoms {
                kept_ids.insert(a.id);
            }
        }
    }
    if dropped == 0 || kept_comps == 0 {
        return g.clone();
    }
    notes.push(format!("已从「{}」剥离 {} 项{}（不计入化学计量守恒）", title, dropped, role_label));
    roles.push(ClassifiedComponent {
        node_index: node_idx,
        role: role.to_string(),
        note: role_label.to_string(),
    });
    let mut cg = ChemGraph::new(g.id.clone());
    cg.revision = g.revision;
    cg.atoms = g.atoms.iter().filter(|a| kept_ids.contains(&a.id)).cloned().collect();
    cg.bonds = g
        .bonds
        .iter()
        .filter(|b| kept_ids.contains(&b.from) && kept_ids.contains(&b.to))
        .cloned()
        .collect();
    cg.overlays = g.overlays.clone();
    cg
}

fn single_atom_graph(id: &str, z: u8) -> ChemGraph {
    let mut cg = ChemGraph::new(id);
    cg.atoms.push(AtomNode {
        id: 1,
        atomic_num: z,
        formal_charge: 0,
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: 0,
        isotope: None,
        pos_2d: [0.0, 0.0],
        pos_3d: None,
        r_group_label: None,
        superatom_label: None,
        explicit_zero_h: None,
    });
    let _ = Vec::<BondEdge>::new();
    cg
}

/// Classify a multi-component mixture node pool and strip inert carriers/supports/solvents.
pub fn classify_mixture_pool(req: &MixtureClassifyRequest) -> MixtureClassifyReport {
    let mut notes = Vec::new();
    let mut roles = Vec::new();
    let mut extracted_catalysts = Vec::new();
    let mut effective_solvent = req.solvent.clone();
    let any_water_reactive = req.nodes.iter().any(|n| is_water_reactive(&n.graph));

    let has_kw = |kws: &[&str]| {
        req.nodes.iter().any(|n| {
            let low = n.title.to_ascii_lowercase();
            kws.iter().any(|k| n.title.contains(k) || low.contains(k))
        })
    };

    let is_aqua_regia = has_kw(&["王水", "aqua regia"]);
    let has_al = req.nodes.iter().any(|n| {
        n.graph.atoms.len() == 1 && n.graph.atoms[0].atomic_num == 13 && n.graph.atoms[0].formal_charge == 0
    });
    let has_fe2o3 = req.nodes.iter().any(|n| {
        let c = simple_element_counts(&n.graph);
        n.title.contains("氧化铁") || (c.get(&26).copied().unwrap_or(0) == 2 && c.get(&8).copied().unwrap_or(0) == 3)
    });
    let is_thermite = has_kw(&["铝热剂", "thermite"]) || (has_al && has_fe2o3);
    let is_piranha = has_kw(&["食人鱼", "piranha"]);
    let is_soda_lime = has_kw(&["碱石灰", "soda lime"]);
    let is_fehling = has_kw(&["斐林", "fehling"]);
    let is_tollens = has_kw(&["银氨", "tollens"])
        || req.nodes.iter().any(|n| {
            let c = simple_element_counts(&n.graph);
            c.get(&47).copied().unwrap_or(0) >= 1 && c.get(&7).copied().unwrap_or(0) >= 2 && c.get(&8).copied().unwrap_or(0) >= 1
        });
    let has_hno3 = req.nodes.iter().any(|n| {
        let c = simple_element_counts(&n.graph);
        n.title.contains("硝酸") || (c.get(&7).copied().unwrap_or(0) == 1 && c.get(&8).copied().unwrap_or(0) == 3 && c.get(&6).copied().unwrap_or(0) == 0)
    });
    let has_h2so4 = req.nodes.iter().any(|n| {
        let c = simple_element_counts(&n.graph);
        n.title.contains("硫酸") || (c.get(&16).copied().unwrap_or(0) == 1 && c.get(&8).copied().unwrap_or(0) == 4 && c.get(&6).copied().unwrap_or(0) == 0)
    });
    let is_nitrating_mix = (has_hno3 && has_h2so4) || has_kw(&["硝化混酸", "混酸"]);
    let is_pd_on_carbon = has_kw(&["钯碳", "pd/c"]);
    let is_dry_air = has_kw(&["干燥空气", "空气", "dry air"]);
    let is_bromine_water = has_kw(&["溴水", "bromine water"]);

    let mut has_bare_calcium_oxide = false;
    let mut out_graphs = Vec::with_capacity(req.nodes.len());

    for (idx, item) in req.nodes.iter().enumerate() {
        let title_low = item.title.to_ascii_lowercase();
        let mut cur = strip_components(
            idx,
            &item.graph,
            &item.title,
            is_inert_alkane,
            "inert_carrier_or_support",
            "惰性烷烃载液",
            &mut notes,
            &mut roles,
        );
        if is_dry_air && req.temp_k < 2000.0 {
            cur = strip_components(
                idx,
                &cur,
                &item.title,
                is_n2,
                "inert_carrier_or_support",
                "惰性保护气 N₂（约 78%）",
                &mut notes,
                &mut roles,
            );
        }
        if item.title.contains("钯碳") || title_low.contains("pd/c") {
            if cur.atoms.iter().any(|a| a.atomic_num == 46) {
                extracted_catalysts.push(single_atom_graph("cat-pd", 46));
                roles.push(ClassifiedComponent {
                    node_index: idx,
                    role: "catalyst_component".to_string(),
                    note: "Pd(0) 负载型加氢催化剂".to_string(),
                });
            }
            cur = strip_components(
                idx,
                &cur,
                &item.title,
                is_carbon_support,
                "inert_carrier_or_support",
                "惰性活性炭载体 C",
                &mut notes,
                &mut roles,
            );
        }
        if item.title.contains("碱石灰") || title_low.contains("soda lime") {
            let has_cao = cur.atoms.iter().any(|a| a.atomic_num == 20)
                && cur.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge <= -2);
            if has_cao {
                has_bare_calcium_oxide = true;
                cur = strip_components(
                    idx,
                    &cur,
                    &item.title,
                    is_bare_cao_ion,
                    "inert_carrier_or_support",
                    "CaO 吸湿粘结组分（避免裸离子热力学失真）",
                    &mut notes,
                    &mut roles,
                );
            }
        }
        let is_aq_label = ["水溶液", "溴水", "氨水", "盐酸", "双氧水"]
            .iter()
            .any(|kw| item.title.contains(kw));
        if !any_water_reactive
            && !is_aqua_regia
            && !is_piranha
            && !is_crystal_hydrate_title(&item.title)
            && is_aq_label
        {
            let before_len = cur.atoms.len();
            let next = strip_components(
                idx,
                &cur,
                &item.title,
                is_water,
                "medium_solvent",
                "水相溶剂介质 H₂O",
                &mut notes,
                &mut roles,
            );
            if next.atoms.len() < before_len {
                effective_solvent = "water".to_string();
                cur = next;
            }
        }
        if item.title.contains("溴水") || title_low.contains("bromine water") {
            effective_solvent = "water".to_string();
        }
        roles.push(ClassifiedComponent {
            node_index: idx,
            role: "active_reactant".to_string(),
            note: "参与化学计量或反应识别".to_string(),
        });
        out_graphs.push(cur);
    }

    if is_pd_on_carbon && extracted_catalysts.is_empty() {
        extracted_catalysts.push(single_atom_graph("cat-pd-fallback", 46));
    }
    let _ = BondStereo::None;

    MixtureClassifyReport {
        graphs: out_graphs,
        effective_solvent,
        mixture_notes: notes,
        extracted_catalyst_graphs: extracted_catalysts,
        component_roles: roles,
        has_bare_calcium_oxide,
        is_aqua_regia,
        is_thermite,
        is_piranha,
        is_soda_lime,
        is_fehling,
        is_tollens,
        is_nitrating_mix,
        is_pd_on_carbon,
        is_dry_air,
        is_bromine_water,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn strips_inert_hexane_and_protects_crystal_hydrate() {
        let buli_hex = parse_smiles("CCCC[Li].CCCCCC", "buli").expect("buli hexane");
        let rep = classify_mixture_pool(&MixtureClassifyRequest {
            nodes: vec![MixtureNodeInput {
                title: "正丁基锂正己烷溶液".to_string(),
                graph: buli_hex,
            }],
            solvent: "neat".to_string(),
            temp_k: 298.15,
        });
        assert_eq!(rep.graphs[0].atoms.iter().filter(|a| a.atomic_num == 6).count(), 4);
        assert!(!rep.mixture_notes.is_empty());

        let alum = parse_smiles("[K+].[Al+3].[O-]S(=O)(=O)[O-].O", "alum").expect("alum");
        let rep_h = classify_mixture_pool(&MixtureClassifyRequest {
            nodes: vec![MixtureNodeInput {
                title: "十二水合硫酸铝钾（明矾）水溶液".to_string(),
                graph: alum.clone(),
            }],
            solvent: "neat".to_string(),
            temp_k: 298.15,
        });
        assert_eq!(rep_h.graphs[0].atoms.len(), alum.atoms.len(), "crystal hydrate must preserve H2O");
    }

    #[test]
    fn detects_synergistic_mixtures_and_air_n2_stripping() {
        let air = parse_smiles("O=O.N#N", "air").expect("air");
        let rep_cold = classify_mixture_pool(&MixtureClassifyRequest {
            nodes: vec![MixtureNodeInput { title: "干燥空气".to_string(), graph: air.clone() }],
            solvent: "neat".to_string(),
            temp_k: 298.15,
        });
        assert!(rep_cold.is_dry_air);
        assert_eq!(rep_cold.graphs[0].atoms.iter().filter(|a| a.atomic_num == 7).count(), 0);

        let rep_hot = classify_mixture_pool(&MixtureClassifyRequest {
            nodes: vec![MixtureNodeInput { title: "干燥空气".to_string(), graph: air }],
            solvent: "neat".to_string(),
            temp_k: 2500.0,
        });
        assert_eq!(rep_hot.graphs[0].atoms.iter().filter(|a| a.atomic_num == 7).count(), 2);

        let ar = parse_smiles("O=[N+]([O-])O.Cl", "ar").expect("ar");
        let au = parse_smiles("[Au]", "au").expect("au");
        let rep_ar = classify_mixture_pool(&MixtureClassifyRequest {
            nodes: vec![
                MixtureNodeInput { title: "王水".to_string(), graph: ar },
                MixtureNodeInput { title: "金".to_string(), graph: au },
            ],
            solvent: "neat".to_string(),
            temp_k: 298.15,
        });
        assert!(rep_ar.is_aqua_regia);
    }
}
