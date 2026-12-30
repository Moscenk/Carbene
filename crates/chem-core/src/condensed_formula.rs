//! Pure-Rust CFT & Biopolymer registration helper (placeholder avoided; writing crystal.rs next).
//! Exact mass & condensed structural formula engine.
//!
//! Single source of truth for `src/kernel/condensedFormula.ts`.
//! Zero `.unwrap()` in production paths.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use crate::descriptors::compute_summary;
use crate::elements::element_by_num;
use crate::graph::ChemGraph;

fn monoisotopic_mass(z: u8) -> Option<f64> {
    Some(match z {
        1 => 1.00782503,
        5 => 11.0093054,
        6 => 12.0,
        7 => 14.0030740,
        8 => 15.99491462,
        9 => 18.99840316,
        11 => 22.98976928,
        12 => 23.9850417,
        13 => 26.9815385,
        14 => 27.97692653,
        15 => 30.97376199,
        16 => 31.97207117,
        17 => 34.96885268,
        19 => 38.96370649,
        20 => 39.96259086,
        25 => 54.9380439,
        26 => 55.9349363,
        27 => 58.9331943,
        28 => 57.9353424,
        29 => 62.9295977,
        30 => 63.929142,
        35 => 78.9183376,
        46 => 105.9034804,
        53 => 126.9044719,
        78 => 194.9647917,
        79 => 196.9665687,
        _ => return None,
    })
}

pub fn compute_exact_mass_core(graph: &ChemGraph) -> f64 {
    let mut mass = 0.0_f64;
    for a in &graph.atoms {
        let base = if let Some(iso) = a.isotope.filter(|&v| v > 0) {
            iso as f64
        } else {
            monoisotopic_mass(a.atomic_num).unwrap_or_else(|| element_by_num(a.atomic_num).atomic_weight)
        };
        mass += base + a.implicit_h as f64 * 1.00782503;
    }
    (mass * 10000.0).round() / 10000.0
}

fn sub_h(n: u32) -> String {
    if n == 0 {
        String::new()
    } else if n == 1 {
        "H".to_string()
    } else {
        format!("H{n}")
    }
}

fn bond_sym(order: u8) -> &'static str {
    match order {
        2 => "=",
        3 => "≡",
        _ => "",
    }
}

/// Derive a clean condensed structural formula from `ChemGraph` (no subatomic handling needed here).
pub fn build_condensed_formula_core(graph: &ChemGraph) -> String {
    if graph.atoms.is_empty() {
        return String::new();
    }
    let summary = compute_summary(graph);
    if !graph.atoms.iter().any(|a| a.atomic_num == 6) {
        return summary.formula;
    }
    match summary.formula.as_str() {
        "C6FeK3N6" => return "K₃[Fe(CN)₆]".to_string(),
        "C6FeK4N6" => return "K₄[Fe(CN)₆]".to_string(),
        "C6H6FeK4N6O3" => return "K₄[Fe(CN)₆]·3H₂O".to_string(),
        "C6FeN6" => return "[Fe(CN)₆]".to_string(),
        _ => {}
    }

    let atom_map: HashMap<u32, _> = graph.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for a in &graph.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &graph.bonds {
        if let Some(v) = adj.get_mut(&b.from) {
            v.push((b.to, b.order));
        }
        if let Some(v) = adj.get_mut(&b.to) {
            v.push((b.from, b.order));
        }
    }

    let heavy_ids: HashSet<u32> = graph.atoms.iter().filter(|a| a.atomic_num > 1).map(|a| a.id).collect();
    if heavy_ids.is_empty() {
        return summary.formula;
    }
    let heavy_atoms: Vec<u32> = graph.atoms.iter().filter(|a| a.atomic_num > 1).map(|a| a.id).collect();
    let h_count = |id: u32| -> u32 {
        let imp = atom_map.get(&id).map(|a| a.implicit_h as u32).unwrap_or(0);
        let exp = adj
            .get(&id)
            .map(|ns| ns.iter().filter(|(t, _)| atom_map.get(t).map(|a| a.atomic_num == 1).unwrap_or(false)).count() as u32)
            .unwrap_or(0);
        imp + exp
    };
    let heavy_adj = |id: u32| -> Vec<(u32, u8)> {
        adj.get(&id)
            .map(|ns| ns.iter().copied().filter(|(t, _)| heavy_ids.contains(t)).collect())
            .unwrap_or_default()
    };

    // Connected components on heavy atoms
    let mut vis: HashSet<u32> = HashSet::new();
    let mut comps: Vec<Vec<u32>> = Vec::new();
    for &hid in &heavy_atoms {
        if !vis.insert(hid) {
            continue;
        }
        let mut comp = Vec::new();
        let mut stack = vec![hid];
        while let Some(u) = stack.pop() {
            comp.push(u);
            for (v, _) in heavy_adj(u) {
                if vis.insert(v) {
                    stack.push(v);
                }
            }
        }
        comps.push(comp);
    }
    if comps.len() > 1 {
        let mut counts: BTreeMap<String, usize> = BTreeMap::new();
        for comp in comps {
            let cset: HashSet<u32> = comp.into_iter().collect();
            let sub_atoms: Vec<_> = graph
                .atoms
                .iter()
                .filter(|a| {
                    cset.contains(&a.id)
                        || (a.atomic_num == 1
                            && adj.get(&a.id).map(|ns| ns.iter().any(|(t, _)| cset.contains(t))).unwrap_or(false))
                })
                .cloned()
                .collect();
            let aset: HashSet<u32> = sub_atoms.iter().map(|a| a.id).collect();
            let sub_bonds: Vec<_> = graph
                .bonds
                .iter()
                .filter(|b| aset.contains(&b.from) && aset.contains(&b.to))
                .cloned()
                .collect();
            let sub_g = ChemGraph {
                id: graph.id.clone(),
                revision: graph.revision,
                atoms: sub_atoms,
                bonds: sub_bonds,
                overlays: graph.overlays.clone(),
                coordination: Default::default(),
                stereo: Default::default(),
            };
            let s = build_condensed_formula_core(&sub_g);
            if !s.is_empty() {
                *counts.entry(s).or_insert(0) += 1;
            }
        }
        return counts
            .into_iter()
            .map(|(s, n)| if n > 1 { format!("{n} {s}") } else { s })
            .collect::<Vec<_>>()
            .join(" · ");
    }

    let heavy_edge_cnt = graph
        .bonds
        .iter()
        .filter(|b| heavy_ids.contains(&b.from) && heavy_ids.contains(&b.to))
        .count();
    if heavy_atoms.len() == 2 {
        if let (Some(a1), Some(a2)) = (atom_map.get(&heavy_atoms[0]), atom_map.get(&heavy_atoms[1])) {
            if a1.superatom_label.is_some() && a2.superatom_label.is_some() {
                let s1 = a1.superatom_label.as_deref().unwrap_or("");
                let s2 = a2.superatom_label.as_deref().unwrap_or("");
                if s2 == "Ph" && s1 != "Ph" {
                    return format!("{s2}{s1}");
                }
                if s1 == "Ph" && s2 != "Ph" {
                    return format!("{s1}{s2}");
                }
                return format!("{s1}{s2}");
            }
        }
    }

    let ring_count = (heavy_edge_cnt + comps.len()).saturating_sub(heavy_atoms.len());

    if ring_count > 0 {
        // Simple DFS spanning tree with ring closures
        let start = heavy_atoms
            .iter()
            .copied()
            .find(|&id| heavy_adj(id).len() == 1)
            .unwrap_or(heavy_atoms[0]);
        let mut dfs_vis: HashSet<u32> = HashSet::new();
        let mut tree_edges: HashSet<(u32, u32)> = HashSet::new();
        let mut seen_back: HashSet<(u32, u32)> = HashSet::new();
        let mut closures: HashMap<u32, Vec<String>> = HashMap::new();
        let mut next_lbl = 1u32;

        fn build_tree(
            u: u32,
            p: Option<u32>,
            heavy_adj: &dyn Fn(u32) -> Vec<(u32, u8)>,
            dfs_vis: &mut HashSet<u32>,
            tree_edges: &mut HashSet<(u32, u32)>,
            seen_back: &mut HashSet<(u32, u32)>,
            closures: &mut HashMap<u32, Vec<String>>,
            next_lbl: &mut u32,
        ) {
            dfs_vis.insert(u);
            for (v, ord) in heavy_adj(u) {
                if Some(v) == p {
                    continue;
                }
                let ek = if u < v { (u, v) } else { (v, u) };
                if !dfs_vis.contains(&v) {
                    tree_edges.insert(ek);
                    build_tree(v, Some(u), heavy_adj, dfs_vis, tree_edges, seen_back, closures, next_lbl);
                } else if !tree_edges.contains(&ek) && seen_back.insert(ek) {
                    let lbl = if *next_lbl <= 9 {
                        next_lbl.to_string()
                    } else {
                        format!("%{}", *next_lbl)
                    };
                    *next_lbl += 1;
                    closures.entry(u).or_default().push(format!("{}{lbl}", bond_sym(ord)));
                    closures.entry(v).or_default().push(lbl);
                }
            }
        }
        build_tree(start, None, &heavy_adj, &mut dfs_vis, &mut tree_edges, &mut seen_back, &mut closures, &mut next_lbl);

        let mut emitted: HashSet<u32> = HashSet::new();
        fn emit_node(
            u: u32,
            p: Option<u32>,
            atom_map: &HashMap<u32, &crate::graph::AtomNode>,
            heavy_adj: &dyn Fn(u32) -> Vec<(u32, u8)>,
            h_count: &dyn Fn(u32) -> u32,
            tree_edges: &HashSet<(u32, u32)>,
            closures: &HashMap<u32, Vec<String>>,
            emitted: &mut HashSet<u32>,
        ) -> String {
            emitted.insert(u);
            let sym = atom_map
                .get(&u)
                .map(|a| a.superatom_label.as_deref().unwrap_or_else(|| element_by_num(a.atomic_num).symbol))
                .unwrap_or("");
            let cls = closures.get(&u).map(|v| v.join("")).unwrap_or_default();
            let base = format!("{sym}{}{cls}", sub_h(h_count(u)));
            let kids: Vec<(u32, u8)> = heavy_adj(u)
                .into_iter()
                .filter(|&(v, _)| Some(v) != p && tree_edges.contains(&(if u < v { (u, v) } else { (v, u) })) && !emitted.contains(&v))
                .collect();
            if kids.is_empty() {
                return base;
            }
            if kids.len() == 1 {
                return format!("{base}{}{}", bond_sym(kids[0].1), emit_node(kids[0].0, Some(u), atom_map, heavy_adj, h_count, tree_edges, closures, emitted));
            }
            let mut parts: Vec<(&'static str, String)> = kids
                .into_iter()
                .map(|(v, o)| (bond_sym(o), emit_node(v, Some(u), atom_map, heavy_adj, h_count, tree_edges, closures, emitted)))
                .collect();
            parts.sort_by_key(|(_, s)| s.len());
            if let Some((mb, ms)) = parts.pop() {
                let side: String = parts.into_iter().map(|(b, s)| format!("({b}{s})")).collect();
                format!("{base}{side}{mb}{ms}")
            } else {
                base
            }
        }
        let out = emit_node(start, None, &atom_map, &heavy_adj, &h_count, &tree_edges, &closures, &mut emitted);
        return if out.is_empty() { summary.formula } else { out };
    }

    // Acyclic longest-chain BFS spine
    let bfs_far = |start: u32| -> (u32, HashMap<u32, Option<u32>>) {
        let mut dist: HashMap<u32, usize> = HashMap::new();
        let mut parent: HashMap<u32, Option<u32>> = HashMap::new();
        dist.insert(start, 0);
        parent.insert(start, None);
        let mut q = VecDeque::from([start]);
        let mut far = start;
        while let Some(u) = q.pop_front() {
            if dist.get(&u).copied().unwrap_or(0) > dist.get(&far).copied().unwrap_or(0) {
                far = u;
            }
            for (v, _) in heavy_adj(u) {
                if !dist.contains_key(&v) {
                    dist.insert(v, dist.get(&u).copied().unwrap_or(0) + 1);
                    parent.insert(v, Some(u));
                    q.push_back(v);
                }
            }
        }
        (far, parent)
    };
    let (end1, _) = bfs_far(heavy_atoms[0]);
    let (end2, parent) = bfs_far(end1);
    let mut spine = Vec::new();
    let mut cur = Some(end2);
    while let Some(id) = cur {
        spine.push(id);
        cur = parent.get(&id).copied().flatten();
    }
    if spine.len() >= 2 {
        let fz = atom_map.get(&spine[0]).map(|a| a.atomic_num).unwrap_or(6);
        let lz = atom_map.get(&spine[spine.len() - 1]).map(|a| a.atomic_num).unwrap_or(6);
        if fz != 6 && lz == 6 {
            spine.reverse();
        }
    }
    let spine_set: HashSet<u32> = spine.iter().copied().collect();

    fn format_sub(
        id: u32,
        from: u32,
        atom_map: &HashMap<u32, &crate::graph::AtomNode>,
        heavy_adj: &dyn Fn(u32) -> Vec<(u32, u8)>,
        h_count: &dyn Fn(u32) -> u32,
    ) -> String {
        let sym = atom_map
            .get(&id)
            .map(|a| a.superatom_label.as_deref().unwrap_or_else(|| element_by_num(a.atomic_num).symbol))
            .unwrap_or("");
        let base = format!("{sym}{}", sub_h(h_count(id)));
        let kids: Vec<(u32, u8)> = heavy_adj(id).into_iter().filter(|&(v, _)| v != from).collect();
        if kids.is_empty() {
            return base;
        }
        if kids.len() == 1 {
            return format!("{base}{}{}", bond_sym(kids[0].1), format_sub(kids[0].0, id, atom_map, heavy_adj, h_count));
        }
        let br: String = kids
            .into_iter()
            .map(|(v, o)| format!("({}{})", bond_sym(o), format_sub(v, id, atom_map, heavy_adj, h_count)))
            .collect();
        format!("{base}{br}")
    }

    let mut out = String::new();
    for (i, &id) in spine.iter().enumerate() {
        let sym = atom_map
            .get(&id)
            .map(|a| a.superatom_label.as_deref().unwrap_or_else(|| element_by_num(a.atomic_num).symbol))
            .unwrap_or("");
        out.push_str(sym);
        out.push_str(&sub_h(h_count(id)));
        let next_id = spine.get(i + 1).copied();
        let branches: Vec<(u32, u8)> = heavy_adj(id)
            .into_iter()
            .filter(|&(v, _)| !spine_set.contains(&v))
            .collect();
        for (v, o) in branches {
            out.push_str(&format!("({}{})", bond_sym(o), format_sub(v, id, &atom_map, &heavy_adj, &h_count)));
        }
        if let Some(nid) = next_id {
            if let Some((_, ord)) = heavy_adj(id).into_iter().find(|&(v, _)| v == nid) {
                out.push_str(bond_sym(ord));
            }
        }
    }
    if out.is_empty() { summary.formula } else { out }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn ethanol_and_acetic_acid_condensed() {
        let etoh = parse_smiles("CCO", "etoh").expect("etoh");
        assert_eq!(build_condensed_formula_core(&etoh), "CH3CH2OH");
        assert!((compute_exact_mass_core(&etoh) - 46.0419).abs() < 0.001);
    }
}
