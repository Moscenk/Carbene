//! QM/MM-Style Local Active-Zone Subgraph Engine for MW 1000+ Macromolecules (`macromol.rs`).
//!
//! Enables fast, strictly conserved reaction simulation on large peptides, macrocycles,
//! dendrimers, cages, and polymer chain ends (`atoms.len() > MACROMOL_ATOM_THRESHOLD`)
//! without hitting O(N^3) orbital diagonalization or 36/48-atom operator ceilings:
//! 1. O(N) linear scan identifies distinct reactive functional centers & deduplicates repeats.
//! 2. Radius-2/3 BFS extracts a compact active subgraph (<= 26 heavy atoms) with explicit
//!    H-atom link caps preserving boundary valence & hybridization.
//! 3. Full `ReactionEnginePipeline` runs on `(active_subgraph, partner_reactants)`.
//! 4. Steric burial (`steric_burial`) adjusts ΔG‡ (0..+18 kJ/mol).
//! 5. Differential graft-back removes link caps, restores boundary bonds, collects byproducts,
//!    and verifies exact element & charge conservation on the full MW 1000+ parent graph.

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::engine::{EngineReactionReport, EngineReactionRequest};
use crate::fukui_enum::split_connected_components;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::graph_rxn::{check_element_and_charge_conservation, GraphRxnCandidate};
use crate::smiles::to_canonical_smiles;
use std::collections::{HashMap, HashSet, VecDeque};

pub const MACROMOL_ATOM_THRESHOLD: usize = 48;
pub const MAX_SUBGRAPH_HEAVY_ATOMS: usize = 26;
pub const MAX_DISTINCT_SITES: usize = 6;
const LINK_CAP_BASE_ID: u32 = 900_000;

pub fn is_macromolecule(graph: &ChemGraph) -> bool {
    graph.atoms.len() > MACROMOL_ATOM_THRESHOLD
}

#[derive(Debug, Clone)]
pub struct ReactiveSite {
    pub center_atoms: Vec<u32>,
    pub site_kind: String,
    pub priority: f64,
    /// Normalized steric burial index in `[0.0, 1.0]` estimated from surrounding parent atoms.
    pub steric_burial: f64,
    pub motif_sig: String,
}

#[derive(Debug, Clone)]
pub struct LinkCap {
    pub cap_atom_id: u32,
    pub inside_atom_id: u32,
    pub outside_parent_id: u32,
    pub bond_order: u8,
    pub bond_stereo: BondStereo,
}

#[derive(Debug, Clone)]
pub struct ExtractedSubgraph {
    pub subgraph: ChemGraph,
    pub inside_ids: HashSet<u32>,
    pub link_caps: Vec<LinkCap>,
    pub site: ReactiveSite,
}

fn build_adj(g: &ChemGraph) -> HashMap<u32, Vec<(u32, u8, BondStereo)>> {
    let mut adj: HashMap<u32, Vec<(u32, u8, BondStereo)>> = HashMap::with_capacity(g.atoms.len());
    for a in &g.atoms {
        adj.entry(a.id).or_default();
    }
    for b in &g.bonds {
        adj.entry(b.from).or_default().push((b.to, b.order, b.stereo));
        adj.entry(b.to).or_default().push((b.from, b.order, b.stereo));
    }
    adj
}

fn atom_by_id<'a>(g: &'a ChemGraph, id: u32) -> Option<&'a AtomNode> {
    g.atoms.iter().find(|a| a.id == id)
}

fn compute_steric_burial(
    g: &ChemGraph,
    adj: &HashMap<u32, Vec<(u32, u8, BondStereo)>>,
    center_atoms: &[u32],
) -> f64 {
    let center_set: HashSet<u32> = center_atoms.iter().copied().collect();
    let mut dist: HashMap<u32, usize> = HashMap::new();
    let mut q: VecDeque<u32> = VecDeque::new();
    for &cid in center_atoms {
        dist.insert(cid, 0);
        q.push_back(cid);
    }
    let mut shell_heavy = 0usize;
    while let Some(u) = q.pop_front() {
        let d = *dist.get(&u).unwrap_or(&0);
        if d >= 5 {
            continue;
        }
        if let Some(nbs) = adj.get(&u) {
            for &(v, _, _) in nbs {
                if dist.contains_key(&v) {
                    continue;
                }
                let nd = d + 1;
                dist.insert(v, nd);
                if nd >= 3 && nd <= 5 {
                    if let Some(va) = atom_by_id(g, v) {
                        if va.atomic_num > 1 && !center_set.contains(&v) {
                            shell_heavy += 1;
                        }
                    }
                }
                q.push_back(v);
            }
        }
    }
    // Optional 3D proximity boost if coordinates exist
    let mut prox_3d = 0usize;
    let center_3d: Vec<[f64; 3]> = center_atoms
        .iter()
        .filter_map(|&cid| atom_by_id(g, cid).and_then(|a| a.pos_3d))
        .collect();
    if !center_3d.is_empty() {
        for a in &g.atoms {
            if a.atomic_num <= 1 || center_set.contains(&a.id) {
                continue;
            }
            if let Some(p) = a.pos_3d {
                let d_hop = dist.get(&a.id).copied().unwrap_or(99);
                if d_hop >= 3 {
                    let near = center_3d.iter().any(|c| {
                        let dx = p[0] - c[0];
                        let dy = p[1] - c[1];
                        let dz = p[2] - c[2];
                        dx * dx + dy * dy + dz * dz <= 4.5 * 4.5
                    });
                    if near {
                        prox_3d += 1;
                    }
                }
            }
        }
    }
    ((shell_heavy as f64 / 24.0) + (prox_3d as f64 / 12.0)).clamp(0.0, 1.0)
}

fn motif_signature(
    g: &ChemGraph,
    adj: &HashMap<u32, Vec<(u32, u8, BondStereo)>>,
    kind: &str,
    center: &[u32],
) -> String {
    let mut z1: Vec<u8> = center
        .iter()
        .filter_map(|&id| atom_by_id(g, id).map(|a| a.atomic_num))
        .collect();
    z1.sort();
    let mut z2: Vec<u8> = Vec::new();
    let cset: HashSet<u32> = center.iter().copied().collect();
    for &id in center {
        if let Some(nbs) = adj.get(&id) {
            for &(v, bo, _) in nbs {
                if cset.contains(&v) {
                    continue;
                }
                if let Some(va) = atom_by_id(g, v) {
                    if va.atomic_num > 1 {
                        z2.push(va.atomic_num.saturating_mul(4).saturating_add(bo));
                    }
                }
            }
        }
    }
    z2.sort();
    format!("{kind}:{z1:?}:{z2:?}")
}

/// O(N) scan of distinct reactive functional centers across a macromolecule.
pub fn scan_reactive_sites(graph: &ChemGraph, max_sites: usize) -> Vec<ReactiveSite> {
    let adj = build_adj(graph);
    let mut candidates: Vec<ReactiveSite> = Vec::new();
    let mut seen_center_sets: HashSet<Vec<u32>> = HashSet::new();

    let mut push_site = |mut center: Vec<u32>, kind: &str, priority: f64| {
        center.sort();
        center.dedup();
        if center.is_empty() || !seen_center_sets.insert(center.clone()) {
            return;
        }
        let sig = motif_signature(graph, &adj, kind, &center);
        let burial = compute_steric_burial(graph, &adj, &center);
        candidates.push(ReactiveSite {
            center_atoms: center,
            site_kind: kind.to_string(),
            priority: priority - burial * 0.8,
            steric_burial: burial,
            motif_sig: sig,
        });
    };

    for atom in &graph.atoms {
        let id = atom.id;
        let z = atom.atomic_num;
        let nbs = match adj.get(&id) {
            Some(v) => v,
            None => continue,
        };
        let heavy_nbs: Vec<(u32, u8)> = nbs
            .iter()
            .filter_map(|&(v, bo, _)| atom_by_id(graph, v).filter(|a| a.atomic_num > 1).map(|_| (v, bo)))
            .collect();

        // Carboxylic acid / ester / amide / aldehyde / ketone
        if z == 6 {
            let dbl_o = heavy_nbs.iter().find(|&&(v, bo)| {
                bo == 2 && atom_by_id(graph, v).map(|a| a.atomic_num == 8).unwrap_or(false)
            });
            if let Some(&(o_id, _)) = dbl_o {
                let sgl_oh = heavy_nbs.iter().find(|&&(v, bo)| {
                    bo == 1
                        && atom_by_id(graph, v)
                            .map(|a| a.atomic_num == 8 && a.implicit_h >= 1)
                            .unwrap_or(false)
                });
                let sgl_o_ester = heavy_nbs.iter().find(|&&(v, bo)| {
                    bo == 1
                        && v != o_id
                        && atom_by_id(graph, v)
                            .map(|a| a.atomic_num == 8 && a.implicit_h == 0)
                            .unwrap_or(false)
                });
                let sgl_n_amide = heavy_nbs.iter().find(|&&(v, bo)| {
                    bo == 1 && atom_by_id(graph, v).map(|a| a.atomic_num == 7).unwrap_or(false)
                });
                if let Some(&(oh_id, _)) = sgl_oh {
                    push_site(vec![id, o_id, oh_id], "羧基 -COOH", 10.0);
                } else if let Some(&(oe_id, _)) = sgl_o_ester {
                    push_site(vec![id, o_id, oe_id], "酯基 -COO-", 8.2);
                } else if let Some(&(na_id, _)) = sgl_n_amide {
                    push_site(vec![id, o_id, na_id], "酰胺键 -CONH-", 6.5);
                } else if atom.implicit_h >= 1 {
                    push_site(vec![id, o_id], "醛基 -CHO", 9.6);
                } else {
                    push_site(vec![id, o_id], "酮羰基 C=O", 8.8);
                }
            }
            // Alkyl / aryl halides
            for &(v, bo) in &heavy_nbs {
                if bo == 1 {
                    if let Some(ha) = atom_by_id(graph, v) {
                        if matches!(ha.atomic_num, 17 | 35 | 53) {
                            push_site(vec![id, v], "卤代位点 C–X", 9.0);
                        }
                    }
                }
            }
        }

        // Primary / secondary amine
        if z == 7 && atom.formal_charge == 0 && atom.implicit_h >= 1 {
            let bonded_carbonyl = heavy_nbs.iter().any(|&(v, bo)| {
                bo == 1
                    && atom_by_id(graph, v).map(|a| a.atomic_num == 6).unwrap_or(false)
                    && adj
                        .get(&v)
                        .map(|cn| {
                            cn.iter().any(|&(ov, obo, _)| {
                                obo == 2 && atom_by_id(graph, ov).map(|oa| oa.atomic_num == 8).unwrap_or(false)
                            })
                        })
                        .unwrap_or(false)
            });
            if !bonded_carbonyl {
                push_site(vec![id], "氨基 -NH₂/-NH-", 9.4);
            }
        }

        // Alcohol / phenol / thiol
        if z == 8 && atom.formal_charge == 0 && atom.implicit_h >= 1 {
            let on_carbonyl = heavy_nbs.iter().any(|&(v, _)| {
                atom_by_id(graph, v).map(|a| a.atomic_num == 6).unwrap_or(false)
                    && adj
                        .get(&v)
                        .map(|cn| {
                            cn.iter().any(|&(ov, obo, _)| {
                                obo == 2 && atom_by_id(graph, ov).map(|oa| oa.atomic_num == 8).unwrap_or(false)
                            })
                        })
                        .unwrap_or(false)
            });
            if !on_carbonyl {
                push_site(vec![id], "羟基 -OH", 8.0);
            }
        }
        if z == 16 && atom.formal_charge == 0 && atom.implicit_h >= 1 {
            push_site(vec![id], "巯基 -SH", 8.5);
        }

        // Epoxide / aziridine 3-ring
        if matches!(z, 7 | 8) && heavy_nbs.len() >= 2 {
            let c_nbs: Vec<u32> = heavy_nbs
                .iter()
                .filter_map(|&(v, bo)| {
                    if bo == 1 && atom_by_id(graph, v).map(|a| a.atomic_num == 6).unwrap_or(false) {
                        Some(v)
                    } else {
                        None
                    }
                })
                .collect();
            for i in 0..c_nbs.len() {
                for j in (i + 1)..c_nbs.len() {
                    let c1 = c_nbs[i];
                    let c2 = c_nbs[j];
                    let linked = adj
                        .get(&c1)
                        .map(|l| l.iter().any(|&(u, _, _)| u == c2))
                        .unwrap_or(false);
                    if linked {
                        let lbl = if z == 8 { "环氧三元环" } else { "氮丙啶三元环" };
                        push_site(vec![id, c1, c2], lbl, 9.8);
                    }
                }
            }
        }
    }

    // Alkene / alkyne C=C / C≡C
    for b in &graph.bonds {
        if b.order >= 2 {
            if let (Some(a1), Some(a2)) = (atom_by_id(graph, b.from), atom_by_id(graph, b.to)) {
                if a1.atomic_num == 6 && a2.atomic_num == 6 {
                    let kind = if b.order == 3 { "炔键 C≡C" } else { "烯键 C=C" };
                    push_site(vec![a1.id, a2.id], kind, 8.6);
                }
            }
        }
    }

    candidates.sort_by(|a, b| b.priority.total_cmp(&a.priority));

    // Deduplicate identical repeating motifs so polymers/peptides stay fast
    let mut picked: Vec<ReactiveSite> = Vec::new();
    let mut seen_sigs: HashSet<String> = HashSet::new();
    for c in candidates {
        if seen_sigs.insert(c.motif_sig.clone()) {
            picked.push(c);
            if picked.len() >= max_sites {
                break;
            }
        }
    }
    picked
}

/// Extract a radius-2/3 active-zone subgraph capped at `max_heavy`, attaching explicit H link caps.
pub fn extract_active_subgraph(
    parent: &ChemGraph,
    site: &ReactiveSite,
    max_heavy: usize,
) -> ExtractedSubgraph {
    let adj = build_adj(parent);
    let mut inside_ids: HashSet<u32> = HashSet::new();
    let mut q: VecDeque<(u32, usize)> = VecDeque::new();
    let mut heavy_count = 0usize;

    for &cid in &site.center_atoms {
        if inside_ids.insert(cid) {
            if atom_by_id(parent, cid).map(|a| a.atomic_num > 1).unwrap_or(false) {
                heavy_count += 1;
            }
            q.push_back((cid, 0));
        }
    }

    while let Some((u, d)) = q.pop_front() {
        if let Some(nbs) = adj.get(&u) {
            for &(v, bo, _) in nbs {
                if inside_ids.contains(&v) {
                    continue;
                }
                let is_heavy = atom_by_id(parent, v).map(|a| a.atomic_num > 1).unwrap_or(false);
                // Expand radius-2 generally, or radius-3 along conjugated/double bonds
                let allow_depth = if bo >= 2 { 3 } else { 2 };
                if d + 1 > allow_depth {
                    continue;
                }
                if is_heavy && heavy_count >= max_heavy {
                    continue;
                }
                inside_ids.insert(v);
                if is_heavy {
                    heavy_count += 1;
                }
                q.push_back((v, d + 1));
            }
        }
    }

    let mut sub_atoms: Vec<AtomNode> = parent
        .atoms
        .iter()
        .filter(|a| inside_ids.contains(&a.id))
        .cloned()
        .map(|mut a| {
            a.r_group_label = Some(format!("__MM_IN_{}__", a.id));
            a
        })
        .collect();
    let mut sub_bonds: Vec<BondEdge> = parent
        .bonds
        .iter()
        .filter(|b| inside_ids.contains(&b.from) && inside_ids.contains(&b.to))
        .cloned()
        .collect();

    let mut link_caps: Vec<LinkCap> = Vec::new();
    let mut next_cap_id = LINK_CAP_BASE_ID;
    let mut next_bid = parent.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1000;

    for b in &parent.bonds {
        let f_in = inside_ids.contains(&b.from);
        let t_in = inside_ids.contains(&b.to);
        if f_in == t_in {
            continue;
        }
        let (in_id, out_id) = if f_in { (b.from, b.to) } else { (b.to, b.from) };
        let cap_id = next_cap_id;
        let cap_idx = link_caps.len();
        next_cap_id += 1;
        if b.order == 1 {
            let cap_pos = atom_by_id(parent, out_id)
                .map(|a| a.pos_2d)
                .unwrap_or([0.0, 0.0]);
            let mut cap_atom = AtomNode::new(cap_id, 1, cap_pos[0], cap_pos[1]);
            cap_atom.r_group_label = Some(format!("__MM_CAP_{}__", cap_idx));
            sub_atoms.push(cap_atom);
            sub_bonds.push(BondEdge {
                id: next_bid,
                from: in_id,
                to: cap_id,
                order: 1,
                stereo: b.stereo,
            });
            next_bid += 1;
        } else if let Some(in_atom) = sub_atoms.iter_mut().find(|a| a.id == in_id) {
            in_atom.implicit_h = in_atom.implicit_h.saturating_add(b.order);
        }
        link_caps.push(LinkCap {
            cap_atom_id: cap_id,
            inside_atom_id: in_id,
            outside_parent_id: out_id,
            bond_order: b.order,
            bond_stereo: b.stereo,
        });
    }

    let mut subgraph = ChemGraph {
        id: format!("sub_{}", parent.id),
        atoms: sub_atoms,
        bonds: sub_bonds,
        overlays: Default::default(),
        stereo: Default::default(),
        coordination: Default::default(),
        revision: 0,
    };
    refresh_l1_overlays(&mut subgraph);

    ExtractedSubgraph {
        subgraph,
        inside_ids,
        link_caps,
        site: site.clone(),
    }
}

/// Graft transformed active-subgraph product components back onto the full MW 1000+ parent graph.
/// Uses temporary `__MM_IN_<id>__` / `__MM_CAP_<idx>__` markers so atom renumbering inside
/// `merge_pair_with_maps` and `split_connected_components` is handled deterministically.
/// Strictly verifies element & charge conservation against `[parent, partners...]`.
pub fn graft_product_onto_parent(
    parent: &ChemGraph,
    extracted: &ExtractedSubgraph,
    sub_product_graphs: &[ChemGraph],
    partner_graphs: &[&ChemGraph],
) -> Option<Vec<ChemGraph>> {
    let mut merged_atoms: Vec<AtomNode> = parent
        .atoms
        .iter()
        .filter(|a| !extracted.inside_ids.contains(&a.id))
        .cloned()
        .collect();
    let mut merged_bonds: Vec<BondEdge> = parent
        .bonds
        .iter()
        .filter(|b| !extracted.inside_ids.contains(&b.from) && !extracted.inside_ids.contains(&b.to))
        .cloned()
        .collect();

    let mut used_ids: HashSet<u32> = merged_atoms.iter().map(|a| a.id).collect();
    let mut next_aid = parent
        .atoms
        .iter()
        .map(|a| a.id)
        .max()
        .unwrap_or(0)
        .max(1000)
        + 10;
    let mut next_bid = parent.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 2000;

    let mut mapped_inside_ids: HashMap<u32, u32> = HashMap::new();
    let mut cap_attached: HashSet<usize> = HashSet::new();

    for comp in sub_product_graphs {
        let mut local_map: HashMap<u32, u32> = HashMap::new();
        let mut local_cap_idx: HashMap<u32, usize> = HashMap::new();
        for a in &comp.atoms {
            if let Some(tag) = a.r_group_label.as_deref() {
                if let Some(rest) = tag.strip_prefix("__MM_CAP_").and_then(|s| s.strip_suffix("__")) {
                    if let Ok(cidx) = rest.parse::<usize>() {
                        local_cap_idx.insert(a.id, cidx);
                        continue;
                    }
                }
            }
            let orig_inside_id = a.r_group_label.as_deref().and_then(|tag| {
                tag.strip_prefix("__MM_IN_")
                    .and_then(|s| s.strip_suffix("__"))
                    .and_then(|n| n.parse::<u32>().ok())
            });
            let target_id = if let Some(oid) = orig_inside_id {
                if !used_ids.contains(&oid) {
                    oid
                } else {
                    while used_ids.contains(&next_aid) {
                        next_aid += 1;
                    }
                    let id = next_aid;
                    next_aid += 1;
                    id
                }
            } else {
                while used_ids.contains(&next_aid) {
                    next_aid += 1;
                }
                let id = next_aid;
                next_aid += 1;
                id
            };
            used_ids.insert(target_id);
            local_map.insert(a.id, target_id);
            if let Some(oid) = orig_inside_id {
                mapped_inside_ids.insert(oid, target_id);
            }
            let mut cloned = a.clone();
            cloned.id = target_id;
            if orig_inside_id.is_some() {
                cloned.r_group_label = None;
            }
            merged_atoms.push(cloned);
        }
        for b in &comp.bonds {
            let f_cap = local_cap_idx.get(&b.from).copied();
            let t_cap = local_cap_idx.get(&b.to).copied();
            if f_cap.is_some() || t_cap.is_some() {
                if let Some(cidx) = f_cap.or(t_cap) {
                    let other = if f_cap.is_some() { b.to } else { b.from };
                    if let Some(lc) = extracted.link_caps.get(cidx) {
                        if let Some(&new_other) = local_map.get(&other) {
                            if mapped_inside_ids.get(&lc.inside_atom_id).copied() == Some(new_other) {
                                cap_attached.insert(cidx);
                            }
                        }
                    }
                }
                continue;
            }
            if let (Some(&f), Some(&t)) = (local_map.get(&b.from), local_map.get(&b.to)) {
                merged_bonds.push(BondEdge {
                    id: next_bid,
                    from: f,
                    to: t,
                    order: b.order,
                    stereo: b.stereo,
                });
                next_bid += 1;
            }
        }
    }

    // Reconnect every boundary link bond between inside and untouched outside parent atoms
    for (cidx, lc) in extracted.link_caps.iter().enumerate() {
        let in_new = mapped_inside_ids.get(&lc.inside_atom_id).copied()?;
        if !used_ids.contains(&lc.outside_parent_id) {
            return None;
        }
        if !cap_attached.contains(&cidx) {
            // Explicit H cap was folded back into implicit_h (or bond_order > 1 used implicit H cap).
            // Require enough implicit_h remaining on the boundary atom so reactions consuming it are rejected.
            let in_atom = merged_atoms.iter_mut().find(|a| a.id == in_new)?;
            if in_atom.implicit_h < lc.bond_order {
                return None;
            }
            in_atom.implicit_h -= lc.bond_order;
        }
        merged_bonds.push(BondEdge {
            id: next_bid,
            from: in_new,
            to: lc.outside_parent_id,
            order: lc.bond_order,
            stereo: lc.bond_stereo,
        });
        next_bid += 1;
    }

    let mut grafted = ChemGraph {
        id: format!("macro_prod_{}", parent.id),
        atoms: merged_atoms,
        bonds: merged_bonds,
        overlays: Default::default(),
        stereo: Default::default(),
        coordination: Default::default(),
        revision: 0,
    };
    refresh_l1_overlays(&mut grafted);
    let mut comps = split_connected_components(&grafted);
    for c in &mut comps {
        refresh_l1_overlays(c);
    }

    let mut lhs: Vec<&ChemGraph> = Vec::with_capacity(1 + partner_graphs.len());
    lhs.push(parent);
    lhs.extend(partner_graphs.iter().copied());
    if !check_element_and_charge_conservation(&lhs, &comps) {
        return None;
    }
    Some(comps)
}

/// Run macromolecule local active-zone subgraph reactions and graft winning products back.
pub fn run_macromol_subgraph_reactions(
    req: &EngineReactionRequest,
    run_sub_pipeline: impl Fn(&EngineReactionRequest) -> EngineReactionReport,
) -> Vec<GraphRxnCandidate> {
    if req.reactants.len() < 2 {
        return Vec::new();
    }
    let Some(macro_idx) = req.reactants.iter().position(is_macromolecule) else {
        return Vec::new();
    };
    let parent = &req.reactants[macro_idx];
    let sites = scan_reactive_sites(parent, MAX_DISTINCT_SITES);
    if sites.is_empty() {
        return Vec::new();
    }

    let partner_indices: Vec<usize> = (0..req.reactants.len())
        .filter(|&k| k != macro_idx && req.reactants[k].atoms.len() <= MACROMOL_ATOM_THRESHOLD)
        .collect();
    if partner_indices.is_empty() {
        return Vec::new();
    }
    let partner_refs: Vec<&ChemGraph> = partner_indices.iter().map(|&k| &req.reactants[k]).collect();

    let mut out: Vec<GraphRxnCandidate> = Vec::new();
    let mut seen_sigs: HashSet<String> = HashSet::new();

    for site in &sites {
        let extracted = extract_active_subgraph(parent, site, MAX_SUBGRAPH_HEAVY_ATOMS);
        let mut sub_reactants = vec![extracted.subgraph.clone()];
        for &pk in &partner_indices {
            sub_reactants.push(req.reactants[pk].clone());
        }
        let sub_req = EngineReactionRequest {
            reactants: sub_reactants,
            temp_k: req.temp_k,
            solvent: req.solvent.clone(),
            max_candidates: 3,
            observation_window_s: req.observation_window_s,
            enable_cascade: false,
        };
        let sub_rep = run_sub_pipeline(&sub_req);
        for ranked in sub_rep.candidates.into_iter().take(2) {
            let sub_cand = ranked.candidate;
            // Only graft candidates involving the macromolecule subgraph (index 0)
            if sub_cand.reactant_indices[0] != 0 && sub_cand.reactant_indices[1] != 0 {
                continue;
            }
            let Some(grafted_comps) = graft_product_onto_parent(
                parent,
                &extracted,
                &sub_cand.product_graphs,
                &partner_refs,
            ) else {
                continue;
            };
            let mut smi_list: Vec<String> = grafted_comps.iter().map(to_canonical_smiles).collect();
            smi_list.sort();
            let sig = smi_list.join("+");
            if !seen_sigs.insert(sig) {
                continue;
            }
            let formulas: Vec<String> = grafted_comps.iter().map(|c| compute_summary(c).formula).collect();
            let primary = grafted_comps
                .iter()
                .max_by_key(|c| c.atoms.len())
                .cloned()
                .unwrap_or_else(|| grafted_comps[0].clone());
            let steric_penalty = (site.steric_burial * 18.0 * 10.0).round() / 10.0;
            let adj_barrier = sub_cand.delta_g_dagger_kj_mol.map(|b| b + steric_penalty);
            out.push(GraphRxnCandidate {
                kind: sub_cand.kind,
                label: format!(
                    "{}（大分子局部活性区子图抽取 · {} · 位阻修正 +{:.1} kJ/mol）",
                    sub_cand.label, site.site_kind, steric_penalty
                ),
                reactant_indices: [macro_idx, partner_indices[0]],
                catalyst_indices: sub_cand.catalyst_indices,
                hazard_warning: sub_cand.hazard_warning,
                product_graph: primary,
                product_graphs: grafted_comps,
                product_formulas: formulas,
                product_smiles: smi_list,
                delta_g_kj_mol: sub_cand.delta_g_kj_mol,
                delta_g_dagger_kj_mol: adj_barrier,
                kinetic: sub_cand.kinetic,
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::ReactionEnginePipeline;
    use crate::smiles::parse_smiles;

    #[test]
    fn macromol_mw_over_1000_alkene_hbr_conserved_fast() {
        // Build a linear polyether/hydrocarbon chain with > 80 heavy atoms (MW > 1,100 Da) + terminal alkene
        let smi = format!("{}C=C", "CC".repeat(42));
        let macro_g = parse_smiles(&smi, "macro").expect("valid macromol smiles");
        let hbr = parse_smiles("Br", "hbr").expect("valid hbr smiles");
        let mw = compute_summary(&macro_g).mol_weight;
        assert!(mw > 1000.0, "expected MW > 1000, got {}", mw);
        assert!(is_macromolecule(&macro_g));

        let sites = scan_reactive_sites(&macro_g, 6);
        assert!(sites.iter().any(|s| s.site_kind.contains("烯键")), "expected alkene site in {:?}", sites);

        let t0 = std::time::Instant::now();
        let req = EngineReactionRequest {
            reactants: vec![macro_g.clone(), hbr.clone()],
            temp_k: 298.15,
            solvent: "dcm".to_string(),
            max_candidates: 4,
            observation_window_s: 3600.0,
            enable_cascade: false,
        };
        let pipeline = ReactionEnginePipeline::default();
        let rep = pipeline.run(&req);
        let elapsed_ms = t0.elapsed().as_millis();
        assert!(!rep.candidates.is_empty(), "expected macromolecule reaction candidate");
        let top = &rep.candidates[0].candidate;
        assert!(
            check_element_and_charge_conservation(&[&macro_g, &hbr], &top.product_graphs),
            "macromolecule grafted product failed conservation"
        );
        assert!(
            top.label.contains("大分子局部活性区子图抽取"),
            "expected macromol subgraph annotation, got {}",
            top.label
        );
        assert!(elapsed_ms < 2000, "macromol reaction took too long: {} ms", elapsed_ms);
    }

    #[test]
    fn macromol_mw_over_1000_multisite_acid_conserved_fast() {
        // Long chain (>1,100 Da) with repeating ester motifs + terminal carboxylic acid
        let smi = format!("{}C(=O)O", "CC(=O)OCC".repeat(16));
        let macro_g = parse_smiles(&smi, "macro_acid").expect("valid macromol acid smiles");
        let naoh = parse_smiles("[Na+].[OH-]", "naoh").expect("valid naoh smiles");
        let mw = compute_summary(&macro_g).mol_weight;
        assert!(mw > 1000.0, "expected MW > 1000, got {}", mw);
        assert!(is_macromolecule(&macro_g));

        let sites = scan_reactive_sites(&macro_g, MAX_DISTINCT_SITES);
        assert!(
            sites.iter().any(|s| s.site_kind.contains("羧基")),
            "expected carboxylic acid site in {:?}",
            sites
        );
        assert!(
            sites.len() <= MAX_DISTINCT_SITES,
            "repeating motifs must be deduplicated, got {}",
            sites.len()
        );

        let t0 = std::time::Instant::now();
        let req = EngineReactionRequest {
            reactants: vec![macro_g.clone(), naoh.clone()],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 4,
            observation_window_s: 3600.0,
            enable_cascade: false,
        };
        let pipeline = ReactionEnginePipeline::default();
        let rep = pipeline.run(&req);
        let elapsed_ms = t0.elapsed().as_millis();
        for ranked in &rep.candidates {
            assert!(
                check_element_and_charge_conservation(&[&macro_g, &naoh], &ranked.candidate.product_graphs),
                "multisite macromol candidate failed conservation: {}",
                ranked.candidate.label
            );
        }
        assert!(elapsed_ms < 2000, "multisite macromol reaction took too long: {} ms", elapsed_ms);
    }
}
