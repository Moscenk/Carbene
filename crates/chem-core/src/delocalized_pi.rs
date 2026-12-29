//! Pure-Rust Grand Clar & delocalized π-system core analyzer.
//!
//! Single source of truth for:
//! - Glidewell–Lloyd generalized Clar units across all ring sizes (3/5/6/7+ & fused)
//! - EzReson Rules 1–3 lexicographic tie-breaking
//! - Non-Kekulé frustrated PAH open-shell Clar detection (Kuhn bipartite matching)
//! - Clar migration arrows for degenerate sextet solutions (naphthalene, anthracene, etc.)
//! - Symmetric linear cumulene detection (e.g. azide `N₃⁻` → `2Π₃⁴`)
//! - Unified `kΠₘⁿ` formula summary matching `src/kernel/delocalizedPi.ts`.
//!
//! Zero external crates, zero production `.unwrap()`.

use std::collections::{HashMap, HashSet, VecDeque};
use serde::{Deserialize, Serialize};
use crate::graph::ChemGraph;
use crate::rings::perceive_rings_and_aromaticity;
use crate::topology::MolTopology;

const SUB_DIGITS: [char; 10] = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];
const SUP_DIGITS: [char; 10] = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];

fn to_sub(n: usize) -> String {
    n.to_string()
        .chars()
        .map(|c| c.to_digit(10).map(|d| SUB_DIGITS[d as usize]).unwrap_or(c))
        .collect()
}

fn to_sup(n: usize) -> String {
    n.to_string()
        .chars()
        .map(|c| c.to_digit(10).map(|d| SUP_DIGITS[d as usize]).unwrap_or(c))
        .collect()
}

pub fn format_pi_notation(centers: usize, pi_electrons: usize) -> String {
    format!("Π{}{}", to_sub(centers), to_sup(pi_electrons))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PiFormulaTermCore {
    pub count: usize,
    pub centers: usize,
    pub pi_electrons: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AromaticRingCore {
    pub atom_ids: Vec<u32>,
    pub bond_ids: Vec<u32>,
    pub size: usize,
    pub pi_electrons: usize,
    pub formula: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinearCumuleneCore {
    pub center_atom_id: u32,
    pub atom_ids: Vec<u32>,
    pub bond_ids: Vec<u32>,
    pub orthogonal_pi_count: usize,
    pub centers: usize,
    pub pi_electrons: usize,
    pub formula: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenShellClarCore {
    pub radical_atom_ids: Vec<u32>,
    pub unpaired_electrons: usize,
    pub clar_sextets: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DelocalizedPiCoreReport {
    pub aromatic_rings: Vec<AromaticRingCore>,
    pub migration_arrow_count: usize,
    pub linear_cumulenes: Vec<LinearCumuleneCore>,
    pub open_shell_clar: Option<OpenShellClarCore>,
    pub formula: String,
    pub terms: Vec<PiFormulaTermCore>,
    pub placement: String,
}

fn ring_stab_score(graph: &ChemGraph, ring: &[usize]) -> i32 {
    if ring.len() >= 12 {
        return 120;
    }
    if ring.len() == 6 {
        if ring.iter().all(|&i| graph.atoms[i].atomic_num == 6) {
            return 100;
        }
        let has_b = ring.iter().any(|&i| graph.atoms[i].atomic_num == 5);
        let has_n = ring.iter().any(|&i| graph.atoms[i].atomic_num == 7);
        if has_b && has_n {
            return 75;
        }
        return 90;
    }
    if ring.len() == 5 {
        if ring.iter().all(|&i| graph.atoms[i].atomic_num == 6) {
            return 65;
        }
        if ring.iter().any(|&i| graph.atoms[i].atomic_num == 7) {
            return 65;
        }
        if ring.iter().any(|&i| graph.atoms[i].atomic_num == 16 || graph.atoms[i].atomic_num == 34) {
            return 55;
        }
        if ring.iter().any(|&i| graph.atoms[i].atomic_num == 8) {
            return 45;
        }
        return 50;
    }
    if (ring.len() == 3 || ring.len() == 7) && ring.iter().all(|&i| graph.atoms[i].atomic_num == 6) {
        return 50;
    }
    30
}

fn ring_pi_electrons(graph: &ChemGraph, topo: &MolTopology, ring: &[usize]) -> usize {
    let mut total = 0usize;
    for &i in ring {
        let a = &graph.atoms[i];
        let heavy_deg = topo
            .neighbors(i)
            .iter()
            .filter(|e| graph.atoms[e.to].atomic_num > 1)
            .count();
        let explicit_h = topo
            .neighbors(i)
            .iter()
            .filter(|e| graph.atoms[e.to].atomic_num == 1)
            .count();
        let tot_h = (a.implicit_h as usize) + explicit_h;
        total += match a.atomic_num {
            6 => {
                if a.formal_charge < 0 {
                    2
                } else if a.formal_charge > 0 {
                    0
                } else {
                    1
                }
            }
            7 => {
                if a.formal_charge == 0 && (heavy_deg == 3 || tot_h > 0) {
                    2
                } else if a.formal_charge < 0 {
                    2
                } else {
                    1
                }
            }
            8 | 16 | 34 => {
                if a.formal_charge > 0 { 1 } else { 2 }
            }
            5 => 0,
            _ => 1,
        };
    }
    total
}

fn contributes_one_pi(graph: &ChemGraph, topo: &MolTopology, i: usize) -> bool {
    let a = &graph.atoms[i];
    let heavy_deg = topo
        .neighbors(i)
        .iter()
        .filter(|e| graph.atoms[e.to].atomic_num > 1)
        .count();
    let explicit_h = topo
        .neighbors(i)
        .iter()
        .filter(|e| graph.atoms[e.to].atomic_num == 1)
        .count();
    let tot_h = (a.implicit_h as usize) + explicit_h;
    match a.atomic_num {
        6 => a.formal_charge == 0 && (a.radical_electrons == 0 || (a.radical_electrons == 1 && heavy_deg + tot_h == 3)),
        7 => (a.formal_charge == 0 && heavy_deg == 2 && tot_h == 0) || (a.formal_charge == 1 && heavy_deg + tot_h == 3),
        15 => a.formal_charge == 0 && heavy_deg == 2 && tot_h == 0,
        _ => false,
    }
}

fn ring_has_exocyclic_double_hetero(
    graph: &ChemGraph,
    topo: &MolTopology,
    ring: &[usize],
) -> bool {
    let r_set: HashSet<usize> = ring.iter().copied().collect();
    ring.iter().any(|&i| {
        if graph.atoms[i].atomic_num != 6 {
            return false;
        }
        topo.neighbors(i).iter().any(|e| {
            !r_set.contains(&e.to)
                && graph.bonds[e.bond_idx].order >= 2
                && matches!(graph.atoms[e.to].atomic_num, 7 | 8 | 16)
        })
    })
}

fn find_perfect_matching(
    verts: &[usize],
    edges: &[(usize, usize, usize)],
) -> Option<Vec<usize>> {
    if verts.is_empty() {
        return Some(Vec::new());
    }
    if verts.len() % 2 != 0 {
        return None;
    }
    let v_set: HashSet<usize> = verts.iter().copied().collect();
    let mut adj: HashMap<usize, Vec<(usize, usize)>> = HashMap::new();
    for &v in verts {
        adj.insert(v, Vec::new());
    }
    for &(u, v, bi) in edges {
        if v_set.contains(&u) && v_set.contains(&v) {
            if let Some(lu) = adj.get_mut(&u) {
                lu.push((v, bi));
            }
            if let Some(lv) = adj.get_mut(&v) {
                lv.push((u, bi));
            }
        }
    }

    fn solve(
        verts: &[usize],
        adj: &HashMap<usize, Vec<(usize, usize)>>,
        matched: &mut HashSet<usize>,
        chosen: &mut Vec<usize>,
        budget: &mut usize,
    ) -> bool {
        if *budget == 0 {
            return false;
        }
        *budget -= 1;

        let mut forced: Vec<(usize, usize)> = Vec::new();
        let mut changed = true;
        while changed {
            changed = false;
            for &v in verts {
                if matched.contains(&v) {
                    continue;
                }
                let nbs = match adj.get(&v) {
                    Some(l) => l,
                    None => continue,
                };
                let avail: Vec<(usize, usize)> = nbs
                    .iter()
                    .copied()
                    .filter(|(to, _)| !matched.contains(to))
                    .collect();
                if avail.is_empty() {
                    for (a, b) in forced {
                        matched.remove(&a);
                        matched.remove(&b);
                        chosen.pop();
                    }
                    return false;
                }
                if avail.len() == 1 {
                    let (u, bi) = avail[0];
                    matched.insert(v);
                    matched.insert(u);
                    chosen.push(bi);
                    forced.push((v, u));
                    changed = true;
                }
            }
        }

        let next_v = verts.iter().copied().find(|v| !matched.contains(v));
        let Some(v) = next_v else {
            return true;
        };
        if let Some(nbs) = adj.get(&v) {
            for &(u, bi) in nbs {
                if matched.contains(&u) {
                    continue;
                }
                matched.insert(v);
                matched.insert(u);
                chosen.push(bi);
                if solve(verts, adj, matched, chosen, budget) {
                    return true;
                }
                chosen.pop();
                matched.remove(&v);
                matched.remove(&u);
            }
        }
        for (a, b) in forced {
            matched.remove(&a);
            matched.remove(&b);
            chosen.pop();
        }
        false
    }

    let mut matched = HashSet::new();
    let mut chosen = Vec::new();
    let mut budget = 4096usize;
    if solve(verts, &adj, &mut matched, &mut chosen, &mut budget) {
        Some(chosen)
    } else {
        None
    }
}

fn find_bipartite_max_matching(
    verts: &[usize],
    edges: &[(usize, usize, usize)],
) -> Option<(Vec<usize>, Vec<usize>)> {
    let v_set: HashSet<usize> = verts.iter().copied().collect();
    let mut adj: HashMap<usize, Vec<(usize, usize)>> = HashMap::new();
    for &v in verts {
        adj.insert(v, Vec::new());
    }
    for &(u, v, bi) in edges {
        if v_set.contains(&u) && v_set.contains(&v) {
            if let Some(lu) = adj.get_mut(&u) {
                lu.push((v, bi));
            }
            if let Some(lv) = adj.get_mut(&v) {
                lv.push((u, bi));
            }
        }
    }

    let mut color: HashMap<usize, u8> = HashMap::new();
    for &s in verts {
        if color.contains_key(&s) {
            continue;
        }
        color.insert(s, 0);
        let mut q = VecDeque::from([s]);
        while let Some(u) = q.pop_front() {
            let c = color.get(&u).copied().unwrap_or(0);
            if let Some(nbs) = adj.get(&u) {
                for &(v, _) in nbs {
                    if let Some(&prev) = color.get(&v) {
                        if prev == c {
                            return None;
                        }
                    } else {
                        color.insert(v, 1 - c);
                        q.push_back(v);
                    }
                }
            }
        }
    }

    let left: Vec<usize> = verts.iter().copied().filter(|v| color.get(v) == Some(&0)).collect();
    let mut match_r: HashMap<usize, (usize, usize)> = HashMap::new();
    let mut match_l: HashMap<usize, (usize, usize)> = HashMap::new();

    fn aug(
        u: usize,
        adj: &HashMap<usize, Vec<(usize, usize)>>,
        seen: &mut HashSet<usize>,
        match_r: &mut HashMap<usize, (usize, usize)>,
        match_l: &mut HashMap<usize, (usize, usize)>,
    ) -> bool {
        if let Some(nbs) = adj.get(&u) {
            for &(v, bi) in nbs {
                if !seen.insert(v) {
                    continue;
                }
                let can_rematch = match match_r.get(&v).copied() {
                    None => true,
                    Some((prev_u, _)) => aug(prev_u, adj, seen, match_r, match_l),
                };
                if can_rematch {
                    match_r.insert(v, (u, bi));
                    match_l.insert(u, (v, bi));
                    return true;
                }
            }
        }
        false
    }

    for u in left {
        let mut seen = HashSet::new();
        let _ = aug(u, &adj, &mut seen, &mut match_r, &mut match_l);
    }

    let matched_bonds: Vec<usize> = match_r.values().map(|&(_, bi)| bi).collect();
    let unmatched: Vec<usize> = verts
        .iter()
        .copied()
        .filter(|v| !match_l.contains_key(v) && !match_r.contains_key(v))
        .collect();
    Some((matched_bonds, unmatched))
}

fn ring_bond_indices(topo: &MolTopology, ring: &[usize]) -> Vec<usize> {
    let mut out = Vec::with_capacity(ring.len());
    for i in 0..ring.len() {
        let u = ring[i];
        let v = ring[(i + 1) % ring.len()];
        if let Some(e) = topo.neighbors(u).iter().find(|e| e.to == v) {
            out.push(e.bond_idx);
        }
    }
    out
}

fn format_terms(terms: &[PiFormulaTermCore]) -> String {
    terms
        .iter()
        .map(|t| {
            let prefix = if t.count > 1 { t.count.to_string() } else { String::new() };
            format!("{}{}", prefix, format_pi_notation(t.centers, t.pi_electrons))
        })
        .collect::<Vec<_>>()
        .join(" + ")
}

/// Pure-Rust Grand Clar & delocalized π-system analysis.
pub fn analyze_delocalized_pi_core(graph: &ChemGraph) -> DelocalizedPiCoreReport {
    let topo = MolTopology::from_graph(graph);
    let ri = perceive_rings_and_aromaticity(graph, &topo);

    let is_sp2_p_center = |i: usize| -> bool {
        let a = &graph.atoms[i];
        let max_bo = topo
            .neighbors(i)
            .iter()
            .map(|e| graph.bonds[e.bond_idx].order)
            .max()
            .unwrap_or(0);
        let heavy_deg = topo
            .neighbors(i)
            .iter()
            .filter(|e| graph.atoms[e.to].atomic_num > 1)
            .count();
        let explicit_h = topo
            .neighbors(i)
            .iter()
            .filter(|e| graph.atoms[e.to].atomic_num == 1)
            .count();
        let tot_h = (a.implicit_h as usize) + explicit_h;
        match a.atomic_num {
            6 => max_bo >= 2 || a.formal_charge != 0 || a.radical_electrons > 0,
            7 | 8 | 16 | 34 => heavy_deg + tot_h <= 3,
            5 => heavy_deg + tot_h <= 3,
            _ => false,
        }
    };

    let mut raw_rings: Vec<Vec<usize>> = Vec::new();
    for (idx, r) in ri.rings.iter().enumerate() {
        let is_arom = ri.ring_is_aromatic.get(idx).copied().unwrap_or(false);
        let is_rad_six = r.len() == 6
            && r.iter().all(|&i| graph.atoms[i].atomic_num == 6 && graph.atoms[i].formal_charge == 0)
            && r.iter().any(|&i| graph.atoms[i].radical_electrons == 1);
        let is_charged_or_small_huckel = (3..=7).contains(&r.len())
            && !ring_has_exocyclic_double_hetero(graph, &topo, r)
            && r.iter().all(|&i| is_sp2_p_center(i))
            && {
                let pi_e = ring_pi_electrons(graph, &topo, r);
                pi_e >= 2 && (pi_e - 2) % 4 == 0
            };
        if is_arom || is_rad_six || is_charged_or_small_huckel {
            raw_rings.push(r.clone());
        }
    }
    raw_rings.sort_by_key(|r| r.len());

    // Group fused candidate rings into connected components (shared >= 2 atoms)
    let nr = raw_rings.len();
    let r_sets: Vec<HashSet<usize>> = raw_rings.iter().map(|r| r.iter().copied().collect()).collect();
    let mut visited = vec![false; nr];
    let mut selected_rings: Vec<AromaticRingCore> = Vec::new();
    let mut covered_atoms: HashSet<usize> = HashSet::new();
    let mut migration_arrow_count = 0usize;
    let mut open_shell_clar: Option<OpenShellClarCore> = None;
    let mut comp_terms: Vec<PiFormulaTermCore> = Vec::new();

    for seed in 0..nr {
        if visited[seed] {
            continue;
        }
        visited[seed] = true;
        let mut comp_idx = vec![seed];
        let mut q = VecDeque::from([seed]);
        while let Some(u) = q.pop_front() {
            for v in 0..nr {
                if visited[v] {
                    continue;
                }
                let shared = r_sets[u].intersection(&r_sets[v]).count();
                if shared >= 2 {
                    visited[v] = true;
                    q.push_back(v);
                    comp_idx.push(v);
                }
            }
        }

        if comp_idx.len() == 1 {
            let r = &raw_rings[comp_idx[0]];
            let pi_e = ring_pi_electrons(graph, &topo, r);
            let b_ids = ring_bond_indices(&topo, r)
                .into_iter()
                .map(|bi| graph.bonds[bi].id)
                .collect();
            let a_ids = r.iter().map(|&i| graph.atoms[i].id).collect();
            covered_atoms.extend(r.iter().copied());
            selected_rings.push(AromaticRingCore {
                atom_ids: a_ids,
                bond_ids: b_ids,
                size: r.len(),
                pi_electrons: pi_e,
                formula: format_pi_notation(r.len(), pi_e),
            });
            comp_terms.push(PiFormulaTermCore { count: 1, centers: r.len(), pi_electrons: pi_e });
            continue;
        }

        let mut comp_atoms_set: HashSet<usize> = HashSet::new();
        let mut atom_ring_freq: HashMap<usize, usize> = HashMap::new();
        for &ci in &comp_idx {
            for &a in &raw_rings[ci] {
                comp_atoms_set.insert(a);
                *atom_ring_freq.entry(a).or_insert(0) += 1;
            }
        }
        covered_atoms.extend(comp_atoms_set.iter().copied());
        let comp_edges: Vec<(usize, usize, usize)> = graph
            .bonds
            .iter()
            .enumerate()
            .filter_map(|(bi, b)| {
                let u = topo.atom_index(b.from)?;
                let v = topo.atom_index(b.to)?;
                if comp_atoms_set.contains(&u) && comp_atoms_set.contains(&v) {
                    Some((u, v, bi))
                } else {
                    None
                }
            })
            .collect();
        let one_pi_verts: Vec<usize> = comp_atoms_set
            .iter()
            .copied()
            .filter(|&i| contributes_one_pi(graph, &topo, i))
            .collect();

        // Sort candidates by stabilization tier then outer-atom count
        let mut cands: Vec<(usize, i32, usize)> = comp_idx
            .iter()
            .map(|&ri_idx| {
                let r = &raw_rings[ri_idx];
                let stab = ring_stab_score(graph, r);
                let outer = r.iter().filter(|&&a| atom_ring_freq.get(&a) == Some(&1)).count();
                (ri_idx, stab, outer)
            })
            .collect();
        cands.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| b.2.cmp(&a.2)));
        let macro_atoms: HashSet<usize> = cands
            .iter()
            .filter(|&&(ri, _, _)| raw_rings[ri].len() >= 12)
            .flat_map(|&(ri, _, _)| raw_rings[ri].iter().copied())
            .collect();
        if !macro_atoms.is_empty() {
            cands.retain(|&(ri, _, _)| {
                raw_rings[ri].len() >= 12 || raw_rings[ri].iter().all(|a| !macro_atoms.contains(a))
            });
        }

        let mut max_cnt = 0usize;
        let mut best_stab = -1i32;
        let mut sols: Vec<Vec<usize>> = Vec::new();
        let mut budget = 4096usize;
        let mut used: HashSet<usize> = HashSet::new();
        let mut cur: Vec<usize> = Vec::new();

        #[allow(clippy::too_many_arguments)]
        fn dfs(
            idx: usize,
            cur_stab: i32,
            cands: &[(usize, i32, usize)],
            r_sets: &[HashSet<usize>],
            one_pi: &[usize],
            edges: &[(usize, usize, usize)],
            used: &mut HashSet<usize>,
            cur: &mut Vec<usize>,
            max_cnt: &mut usize,
            best_stab: &mut i32,
            sols: &mut Vec<Vec<usize>>,
            budget: &mut usize,
        ) {
            if *budget == 0 {
                return;
            }
            *budget -= 1;
            if cur.len() + (cands.len() - idx) < *max_cnt {
                return;
            }
            if idx == cands.len() {
                if cur.is_empty() || cur.len() < *max_cnt {
                    return;
                }
                let rem: Vec<usize> = one_pi.iter().copied().filter(|a| !used.contains(a)).collect();
                if find_perfect_matching(&rem, edges).is_none() {
                    return;
                }
                if cur.len() > *max_cnt || (cur.len() == *max_cnt && cur_stab > *best_stab) {
                    *max_cnt = cur.len();
                    *best_stab = cur_stab;
                    sols.clear();
                    sols.push(cur.clone());
                } else if cur.len() == *max_cnt && cur_stab == *best_stab && sols.len() < 32 {
                    sols.push(cur.clone());
                }
                return;
            }
            let (ri_idx, stab, _) = cands[idx];
            if r_sets[ri_idx].iter().all(|a| !used.contains(a)) {
                for &a in &r_sets[ri_idx] {
                    used.insert(a);
                }
                cur.push(ri_idx);
                dfs(idx + 1, cur_stab + stab, cands, r_sets, one_pi, edges, used, cur, max_cnt, best_stab, sols, budget);
                cur.pop();
                for &a in &r_sets[ri_idx] {
                    used.remove(&a);
                }
            }
            dfs(idx + 1, cur_stab, cands, r_sets, one_pi, edges, used, cur, max_cnt, best_stab, sols, budget);
        }

        dfs(0, 0, &cands, &r_sets, &one_pi_verts, &comp_edges, &mut used, &mut cur, &mut max_cnt, &mut best_stab, &mut sols, &mut budget);

        let chosen_ring_indices: Vec<usize> = if let Some(first) = sols.first() {
            if sols.len() > 1 {
                migration_arrow_count += 1;
            }
            first.clone()
        } else {
            // Non-Kekulé frustrated PAH open-shell Clar fallback
            let mut best_unmatched = usize::MAX;
            let mut best_cnt = 0usize;
            let mut best_rads: Vec<usize> = Vec::new();
            let mut best_sel: Vec<usize> = Vec::new();
            for &(ri_idx, _, _) in &cands {
                let rem: Vec<usize> = one_pi_verts
                    .iter()
                    .copied()
                    .filter(|a| !r_sets[ri_idx].contains(a))
                    .collect();
                if let Some((_, unm)) = find_bipartite_max_matching(&rem, &comp_edges) {
                    if unm.len() < best_unmatched || (unm.len() == best_unmatched && 1 > best_cnt) {
                        best_unmatched = unm.len();
                        best_cnt = 1;
                        best_rads = unm;
                        best_sel = vec![ri_idx];
                    }
                }
            }
            if !best_rads.is_empty() && best_rads.len() >= 2 {
                open_shell_clar = Some(OpenShellClarCore {
                    radical_atom_ids: best_rads.iter().map(|&i| graph.atoms[i].id).collect(),
                    unpaired_electrons: best_rads.len(),
                    clar_sextets: best_sel.len(),
                });
            }
            if best_sel.is_empty() {
                vec![cands[0].0]
            } else {
                best_sel
            }
        };

        for &ri_idx in &chosen_ring_indices {
            let r = &raw_rings[ri_idx];
            let pi_e = ring_pi_electrons(graph, &topo, r);
            let b_ids = ring_bond_indices(&topo, r)
                .into_iter()
                .map(|bi| graph.bonds[bi].id)
                .collect();
            let a_ids = r.iter().map(|&i| graph.atoms[i].id).collect();
            covered_atoms.extend(r.iter().copied());
            selected_rings.push(AromaticRingCore {
                atom_ids: a_ids,
                bond_ids: b_ids,
                size: r.len(),
                pi_electrons: pi_e,
                formula: format_pi_notation(r.len(), pi_e),
            });
        }

        // Biphenylene-style separated aromatic rings (no shared bond/path matching between them -> separate terms)
        let total_pi_comp: usize = comp_atoms_set
            .iter()
            .map(|&i| {
                let a = &graph.atoms[i];
                let heavy_deg = topo
                    .neighbors(i)
                    .iter()
                    .filter(|e| graph.atoms[e.to].atomic_num > 1)
                    .count();
                let explicit_h = topo
                    .neighbors(i)
                    .iter()
                    .filter(|e| graph.atoms[e.to].atomic_num == 1)
                    .count();
                let tot_h = (a.implicit_h as usize) + explicit_h;
                match a.atomic_num {
                    6 => 1,
                    7 => if a.formal_charge == 0 && (heavy_deg == 3 || tot_h > 0) { 2 } else { 1 },
                    8 | 16 | 34 => 2,
                    _ => 1,
                }
            })
            .sum();

        let has_4_ring_bridge = comp_idx.len() == 2
            && ri.rings.iter().any(|r| {
                r.len() == 4 && r.iter().all(|a| comp_atoms_set.contains(a))
            });
        if has_4_ring_bridge {
            for &ri_idx in &chosen_ring_indices {
                let r = &raw_rings[ri_idx];
                comp_terms.push(PiFormulaTermCore {
                    count: 1,
                    centers: r.len(),
                    pi_electrons: ring_pi_electrons(graph, &topo, r),
                });
            }
        } else {
            comp_terms.push(PiFormulaTermCore {
                count: 1,
                centers: comp_atoms_set.len(),
                pi_electrons: total_pi_comp,
            });
        }
    }

    // Ensure selected ring atoms are included in covered_atoms before fused perimeters / open-chain pass
    for sr in &selected_rings {
        for &aid in &sr.atom_ids {
            if let Some(i) = topo.atom_index(aid) {
                covered_atoms.insert(i);
            }
        }
    }

    // Non-benzenoid fused 4n+2 perimeters (e.g. Azulene 5+7 -> Π₁₀¹⁰)
    let rem_rings: Vec<Vec<usize>> = ri
        .rings
        .iter()
        .filter(|r| {
            (3..=8).contains(&r.len())
                && r.iter().any(|i| !covered_atoms.contains(i))
                && r.iter().all(|&i| is_sp2_p_center(i))
        })
        .cloned()
        .collect();
    if !rem_rings.is_empty() {
        let rem_sets: Vec<HashSet<usize>> = rem_rings.iter().map(|r| r.iter().copied().collect()).collect();
        let mut r_vis = vec![false; rem_rings.len()];
        for seed in 0..rem_rings.len() {
            if r_vis[seed] {
                continue;
            }
            r_vis[seed] = true;
            let mut comp_r = vec![seed];
            let mut q = VecDeque::from([seed]);
            while let Some(u) = q.pop_front() {
                for v in 0..rem_rings.len() {
                    if r_vis[v] {
                        continue;
                    }
                    if rem_sets[u].intersection(&rem_sets[v]).count() >= 2 {
                        r_vis[v] = true;
                        q.push_back(v);
                        comp_r.push(v);
                    }
                }
            }
            if comp_r.len() < 2 {
                continue;
            }
            let mut comp_atoms: HashSet<usize> = HashSet::new();
            for &ri_idx in &comp_r {
                comp_atoms.extend(&rem_rings[ri_idx]);
            }
            if comp_atoms.iter().any(|i| covered_atoms.contains(i)) {
                continue;
            }
            let has_multi_bond = graph.bonds.iter().any(|b| {
                let (Some(u), Some(v)) = (topo.atom_index(b.from), topo.atom_index(b.to)) else {
                    return false;
                };
                b.order >= 2 && comp_atoms.contains(&u) && comp_atoms.contains(&v)
            });
            if !has_multi_bond {
                continue;
            }
            let mut atom_list: Vec<usize> = comp_atoms.iter().copied().collect();
            atom_list.sort_unstable();
            let pi_e = ring_pi_electrons(graph, &topo, &atom_list);
            if pi_e >= 6 && (pi_e - 2) % 4 == 0 {
                covered_atoms.extend(&atom_list);
                comp_terms.push(PiFormulaTermCore {
                    count: 1,
                    centers: atom_list.len(),
                    pi_electrons: pi_e,
                });
            }
        }
    }

    // Symmetric linear cumulene detection (e.g. N3- -> 2Π₃⁴)
    let mut linear_cumulenes = Vec::new();
    for (ci, c_atom) in graph.atoms.iter().enumerate() {
        if c_atom.atomic_num <= 1 {
            continue;
        }
        let h_nbs: Vec<_> = topo
            .neighbors(ci)
            .iter()
            .filter(|e| graph.atoms[e.to].atomic_num > 1)
            .collect();
        if h_nbs.len() != 2 {
            continue;
        }
        let o0 = graph.bonds[h_nbs[0].bond_idx].order;
        let o1 = graph.bonds[h_nbs[1].bond_idx].order;
        if !((o0 == 2 && o1 == 2) || (o0 == 3 && o1 == 1) || (o0 == 1 && o1 == 3)) {
            continue;
        }
        let t1 = &graph.atoms[h_nbs[0].to];
        let t2 = &graph.atoms[h_nbs[1].to];
        let d1 = topo.neighbors(h_nbs[0].to).iter().filter(|e| graph.atoms[e.to].atomic_num > 1).count();
        let d2 = topo.neighbors(h_nbs[1].to).iter().filter(|e| graph.atoms[e.to].atomic_num > 1).count();
        if d1 != 1 || d2 != 1 || t1.atomic_num != t2.atomic_num || t1.implicit_h != t2.implicit_h {
            continue;
        }
        if c_atom.formal_charge == 0 && t1.formal_charge == 0 && t2.formal_charge == 0 {
            continue;
        }
        covered_atoms.insert(ci);
        covered_atoms.insert(h_nbs[0].to);
        covered_atoms.insert(h_nbs[1].to);
        let formula = format_terms(&[PiFormulaTermCore { count: 2, centers: 3, pi_electrons: 4 }]);
        linear_cumulenes.push(LinearCumuleneCore {
            center_atom_id: c_atom.id,
            atom_ids: vec![t1.id, c_atom.id, t2.id],
            bond_ids: vec![graph.bonds[h_nbs[0].bond_idx].id, graph.bonds[h_nbs[1].bond_idx].id],
            orthogonal_pi_count: 2,
            centers: 3,
            pi_electrons: 4,
            formula,
        });
        comp_terms.push(PiFormulaTermCore { count: 2, centers: 3, pi_electrons: 4 });
    }

    // Open-chain conjugated π systems (e.g. Allyl anion Π₃⁴, carboxylate Π₃⁴, carbonate Π₄⁶, acac-)
    let mut has_dbl_open = vec![false; graph.atoms.len()];
    for b in &graph.bonds {
        if b.order == 2 {
            if let (Some(u), Some(v)) = (topo.atom_index(b.from), topo.atom_index(b.to)) {
                if !covered_atoms.contains(&u)
                    && !covered_atoms.contains(&v)
                    && matches!(graph.atoms[u].atomic_num, 5 | 6 | 7 | 8 | 15 | 16 | 34)
                    && matches!(graph.atoms[v].atomic_num, 5 | 6 | 7 | 8 | 15 | 16 | 34)
                {
                    has_dbl_open[u] = true;
                    has_dbl_open[v] = true;
                }
            }
        }
    }
    let is_open_donor_or_acc = |i: usize| -> bool {
        let a = &graph.atoms[i];
        if !matches!(a.atomic_num, 5 | 6 | 7 | 8 | 15 | 16 | 34) {
            return false;
        }
        if a.atomic_num == 6 {
            a.formal_charge != 0 || a.radical_electrons > 0
        } else if a.atomic_num == 5 {
            true
        } else {
            a.formal_charge < 0
        }
    };
    let mut open_adj: HashMap<usize, Vec<usize>> = HashMap::new();
    let mut open_nodes: HashSet<usize> = HashSet::new();
    for b in &graph.bonds {
        let (Some(u), Some(v)) = (topo.atom_index(b.from), topo.atom_index(b.to)) else {
            continue;
        };
        if covered_atoms.contains(&u) || covered_atoms.contains(&v) {
            continue;
        }
        let ok_edge = if b.order == 2 {
            has_dbl_open[u] && has_dbl_open[v]
        } else if b.order == 1 {
            (has_dbl_open[u] && (has_dbl_open[v] || is_open_donor_or_acc(v)))
                || (has_dbl_open[v] && (has_dbl_open[u] || is_open_donor_or_acc(u)))
        } else {
            false
        };
        if ok_edge {
            open_adj.entry(u).or_default().push(v);
            open_adj.entry(v).or_default().push(u);
            open_nodes.insert(u);
            open_nodes.insert(v);
        }
    }
    let mut open_vis: HashSet<usize> = HashSet::new();
    let mut open_keys: Vec<usize> = open_nodes.into_iter().collect();
    open_keys.sort_unstable();
    for s in open_keys {
        if !open_vis.insert(s) {
            continue;
        }
        let mut comp = vec![s];
        let mut q = VecDeque::from([s]);
        while let Some(u) = q.pop_front() {
            if let Some(nbs) = open_adj.get(&u) {
                for &v in nbs {
                    if open_vis.insert(v) {
                        q.push_back(v);
                        comp.push(v);
                    }
                }
            }
        }
        if comp.len() < 3 {
            continue;
        }
        let has_pi_bond = comp.iter().any(|&i| has_dbl_open[i]);
        if !has_pi_bond {
            continue;
        }
        let pi_e: usize = comp
            .iter()
            .map(|&i| {
                let a = &graph.atoms[i];
                if has_dbl_open[i] {
                    1
                } else if a.atomic_num == 6 {
                    if a.formal_charge < 0 { 2 } else if a.formal_charge > 0 { 0 } else { 1 }
                } else if a.atomic_num == 5 {
                    0
                } else {
                    2
                }
            })
            .sum();
        if pi_e >= 2 {
            comp_terms.push(PiFormulaTermCore {
                count: 1,
                centers: comp.len(),
                pi_electrons: pi_e,
            });
        }
    }

    // Merge identical terms and sort (centers DESC, pi_electrons DESC)
    let mut merged: HashMap<(usize, usize), usize> = HashMap::new();
    for t in comp_terms {
        *merged.entry((t.centers, t.pi_electrons)).or_insert(0) += t.count;
    }
    let mut terms: Vec<PiFormulaTermCore> = merged
        .into_iter()
        .map(|((centers, pi_electrons), count)| PiFormulaTermCore { count, centers, pi_electrons })
        .collect();
    terms.sort_by(|a, b| b.centers.cmp(&a.centers).then_with(|| b.pi_electrons.cmp(&a.pi_electrons)));

    let heavy_count = graph.atoms.iter().filter(|a| a.atomic_num > 1).count();
    let cov_bonds = graph
        .bonds
        .iter()
        .filter(|b| {
            let u = topo.atom_index(b.from);
            let v = topo.atom_index(b.to);
            match (u, v) {
                (Some(iu), Some(iv)) => graph.atoms[iu].atomic_num > 1 && graph.atoms[iv].atomic_num > 1,
                _ => false,
            }
        })
        .count();
    let mol_ring_count = cov_bonds.saturating_add(1).saturating_sub(heavy_count);
    let placement = if mol_ring_count == 1
        && terms.len() == 1
        && terms[0].count == 1
        && selected_rings.len() == 1
        && linear_cumulenes.is_empty()
    {
        "inside-ring"
    } else {
        "below-system"
    };

    let formula = format_terms(&terms);
    DelocalizedPiCoreReport {
        aromatic_rings: selected_rings,
        migration_arrow_count,
        linear_cumulenes,
        open_shell_clar,
        formula,
        terms,
        placement: placement.to_string(),
    }
}

/// Return all atom IDs belonging to any Hückel aromatic ring (incl. charged 3/5/7-rings)
/// or non-benzenoid fused `4n+2` conjugated perimeter (e.g. Azulene 10π).
pub fn aromatic_system_atom_ids(graph: &ChemGraph) -> HashSet<u32> {
    let mut ids = HashSet::new();
    let rep = analyze_delocalized_pi_core(graph);
    for r in &rep.aromatic_rings {
        ids.extend(r.atom_ids.iter().copied());
    }
    let topo = MolTopology::from_graph(graph);
    let ri = perceive_rings_and_aromaticity(graph, &topo);
    let is_sp2_p_center = |i: usize| -> bool {
        let a = &graph.atoms[i];
        let max_bo = topo
            .neighbors(i)
            .iter()
            .map(|e| graph.bonds[e.bond_idx].order)
            .max()
            .unwrap_or(0);
        let heavy_deg = topo
            .neighbors(i)
            .iter()
            .filter(|e| graph.atoms[e.to].atomic_num > 1)
            .count();
        let explicit_h = topo
            .neighbors(i)
            .iter()
            .filter(|e| graph.atoms[e.to].atomic_num == 1)
            .count();
        let tot_h = (a.implicit_h as usize) + explicit_h;
        match a.atomic_num {
            6 => max_bo >= 2 || a.formal_charge != 0 || a.radical_electrons > 0,
            7 | 8 | 16 | 34 | 5 => heavy_deg + tot_h <= 3,
            _ => false,
        }
    };
    let rem_rings: Vec<Vec<usize>> = ri
        .rings
        .iter()
        .filter(|r| {
            (3..=8).contains(&r.len())
                && !ring_has_exocyclic_double_hetero(graph, &topo, r)
                && r.iter().all(|&i| is_sp2_p_center(i))
        })
        .cloned()
        .collect();
    if !rem_rings.is_empty() {
        let rem_sets: Vec<HashSet<usize>> = rem_rings.iter().map(|r| r.iter().copied().collect()).collect();
        let mut vis = vec![false; rem_rings.len()];
        for seed in 0..rem_rings.len() {
            if vis[seed] {
                continue;
            }
            vis[seed] = true;
            let mut comp_r = vec![seed];
            let mut q = VecDeque::from([seed]);
            while let Some(u) = q.pop_front() {
                for v in 0..rem_rings.len() {
                    if !vis[v] && rem_sets[u].intersection(&rem_sets[v]).count() >= 2 {
                        vis[v] = true;
                        q.push_back(v);
                        comp_r.push(v);
                    }
                }
            }
            if comp_r.len() < 2 {
                continue;
            }
            let mut comp_atoms: HashSet<usize> = HashSet::new();
            for &ri_idx in &comp_r {
                comp_atoms.extend(&rem_rings[ri_idx]);
            }
            let mut atom_list: Vec<usize> = comp_atoms.iter().copied().collect();
            atom_list.sort_unstable();
            let pi_e = ring_pi_electrons(graph, &topo, &atom_list);
            if pi_e >= 6 && (pi_e - 2) % 4 == 0 {
                for i in atom_list {
                    ids.insert(graph.atoms[i].id);
                }
            }
        }
    }
    ids
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn benzene_single_ring_inside() {
        let g = parse_smiles("c1ccccc1", "bz").expect("bz");
        let rep = analyze_delocalized_pi_core(&g);
        assert_eq!(rep.formula, "Π₆⁶");
        assert_eq!(rep.placement, "inside-ring");
        assert_eq!(rep.aromatic_rings.len(), 1);
    }

    #[test]
    fn naphthalene_has_migration_arrow_and_below_system() {
        let g = parse_smiles("c1ccc2ccccc2c1", "naph").expect("naph");
        let rep = analyze_delocalized_pi_core(&g);
        assert_eq!(rep.formula, "Π₁₀¹⁰");
        assert_eq!(rep.placement, "below-system");
        assert!(rep.migration_arrow_count >= 1);
    }

    #[test]
    fn biphenylene_avoids_four_ring() {
        let g = parse_smiles("c1ccc2c(c1)c3ccccc32", "bph").expect("bph");
        let rep = analyze_delocalized_pi_core(&g);
        assert_eq!(rep.aromatic_rings.len(), 2);
        assert!(rep.aromatic_rings.iter().all(|r| r.size == 6));
        assert_eq!(rep.formula, "2Π₆⁶");
    }

    #[test]
    fn thienothiophene_and_azide() {
        let tt = analyze_delocalized_pi_core(&parse_smiles("c1csc2ccsc12", "tt").expect("tt"));
        assert_eq!(tt.formula, "Π₈¹⁰");
        assert!(tt.aromatic_rings.len() >= 1);

        let n3 = analyze_delocalized_pi_core(&parse_smiles("[N-]=[N+]=[N-]", "n3").expect("n3"));
        assert_eq!(n3.formula, "2Π₃⁴");
        assert_eq!(n3.linear_cumulenes.len(), 1);
    }

    #[test]
    fn cyclopropenyl_azulene_allyl_and_acetone_negative() {
        let cp = analyze_delocalized_pi_core(&parse_smiles("C1=C[CH+]1", "cp").expect("cp"));
        assert_eq!(cp.formula, "Π₃²");
        assert_eq!(cp.placement, "inside-ring");

        let az = analyze_delocalized_pi_core(&parse_smiles("c1ccc2cccc2cc1", "az").expect("az"));
        assert_eq!(az.formula, "Π₁₀¹⁰");
        assert_eq!(az.placement, "below-system");

        let allyl = analyze_delocalized_pi_core(&parse_smiles("C=C[CH2-]", "allyl").expect("allyl"));
        assert_eq!(allyl.formula, "Π₃⁴");
        assert_eq!(allyl.placement, "below-system");

        let acetone = analyze_delocalized_pi_core(&parse_smiles("CC(=O)C", "acetone").expect("acetone"));
        assert_eq!(acetone.formula, "");
    }

    #[test]
    fn maleic_anhydride_is_not_aromatic() {
        let ma = parse_smiles("O=C1C=CC(=O)O1", "ma").expect("ma");
        assert!(aromatic_system_atom_ids(&ma).is_empty(), "maleic anhydride must not be aromatic");
        assert!(!aromatic_system_atom_ids(&parse_smiles("C1=C[CH+]1", "cp").expect("cp")).is_empty());
        assert!(!aromatic_system_atom_ids(&parse_smiles("c1ccc2cccc2cc1", "az").expect("az")).is_empty());
    }
}
