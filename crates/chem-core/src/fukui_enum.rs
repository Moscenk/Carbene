//! Fukui-guided BE-matrix reaction candidate enumeration & aligned bimolecular complex builder.
//!
//! Zero-Python pure-Rust pipeline:
//! 1. Expand implicit hydrogens & merge reactants into an atom-mapped supergraph.
//! 2. Rank nucleophilic (`f-`) and electrophilic (`f+`) atom pairs across molecules.
//! 3. Construct chemically valid 2-electron `CurvedArrowOp` sequences and execute them
//!    through `be_matrix::apply_curved_arrows` (guaranteeing electron, atom, charge, and octet conservation).
//! 4. Split product supergraph into disconnected fragments for separated-species ALPB ΔE_rxn,
//!    while retaining the atom-mapped reactant/product supergraphs for `xtb --path`.
//! 5. Assemble aligned bimolecular complex `.xyz` with 3.0–3.5 Å target Nu–El spacing and gentle UFF pre-relaxation.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use serde::{Deserialize, Serialize};

use crate::be_matrix::{apply_curved_arrows, CurvedArrowOp, ElectronSource, ElectronTarget};
use crate::conformer_3d::generate_3d_conformer;
use crate::descriptors::refresh_l1_overlays;
use crate::formats::export_xyz;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::rings::perceive_rings_and_aromaticity;
use crate::smiles::to_canonical_smiles;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FukuiReactionCandidate {
    pub label: String,
    pub reaction_type: String,
    pub fukui_score: f64,
    pub nu_atom_id: u32,
    pub el_atom_id: u32,
    pub reactant_supergraph: ChemGraph,
    pub product_supergraph: ChemGraph,
    pub product_fragments: Vec<ChemGraph>,
    pub product_smiles: String,
    pub arrows: Vec<CurvedArrowOp>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlignedComplexXyz {
    pub reactant_xyz: String,
    pub product_xyz: String,
    pub net_charge: i32,
    pub unpaired: u32,
    pub nu_el_distance_angstrom: f64,
}

fn vec3_add(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

fn vec3_sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn vec3_scale(a: [f64; 3], s: f64) -> [f64; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

fn vec3_dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn vec3_cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn vec3_norm(a: [f64; 3]) -> f64 {
    vec3_dot(a, a).sqrt()
}

fn vec3_unit(a: [f64; 3], fallback: [f64; 3]) -> [f64; 3] {
    let n = vec3_norm(a);
    if n > 1e-6 {
        vec3_scale(a, 1.0 / n)
    } else {
        fallback
    }
}

fn vec3_dist(a: [f64; 3], b: [f64; 3]) -> f64 {
    vec3_norm(vec3_sub(a, b))
}

/// Rotate vector `v` around unit axis `k` by angle `theta` (Rodrigues' formula).
fn rotate_rodrigues(v: [f64; 3], k: [f64; 3], theta: f64) -> [f64; 3] {
    let cos_t = theta.cos();
    let sin_t = theta.sin();
    let k_cross_v = vec3_cross(k, v);
    let k_dot_v = vec3_dot(k, v);
    [
        v[0] * cos_t + k_cross_v[0] * sin_t + k[0] * k_dot_v * (1.0 - cos_t),
        v[1] * cos_t + k_cross_v[1] * sin_t + k[1] * k_dot_v * (1.0 - cos_t),
        v[2] * cos_t + k_cross_v[2] * sin_t + k[2] * k_dot_v * (1.0 - cos_t),
    ]
}

/// Expand all implicit hydrogens into explicit H atoms while preserving original heavy atom order & IDs.
pub fn expand_explicit_hydrogens(graph: &ChemGraph) -> ChemGraph {
    let mut g = graph.clone();
    // Ensure 3D coordinates exist on heavy atoms before placing explicit H
    let all_have_3d = g.atoms.iter().all(|a| a.pos_3d.is_some());
    if !all_have_3d && !g.atoms.is_empty() {
        generate_3d_conformer(&mut g, 80);
    }

    let mut next_atom_id = g.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
    let mut next_bond_id = g.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;

    let heavy_pos: HashMap<u32, [f64; 3]> = g
        .atoms
        .iter()
        .map(|a| {
            let p = a.pos_3d.unwrap_or([
                (a.pos_2d[0] - 300.0) / 42.0,
                -(a.pos_2d[1] - 240.0) / 42.0,
                0.0,
            ]);
            (a.id, p)
        })
        .collect();

    let h_offsets: [[f64; 3]; 4] = [
        [0.0, 0.0, 1.08],
        [0.0, 0.0, -1.08],
        [0.94, 0.54, 0.36],
        [-0.94, -0.54, -0.36],
    ];

    let original_len = g.atoms.len();
    let bonds_snapshot = g.bonds.clone();
    let mut new_atoms = Vec::new();
    let mut new_bonds = Vec::new();

    for idx in 0..original_len {
        let imp_h = g.atoms[idx].implicit_h;
        if imp_h == 0 {
            continue;
        }
        let parent_id = g.atoms[idx].id;
        let parent_2d = g.atoms[idx].pos_2d;
        let base = heavy_pos[&parent_id];
        g.atoms[idx].implicit_h = 0;

        let mut avg = [0.0f64; 3];
        let mut n_nb = 0.0;
        for b in &bonds_snapshot {
            let other = if b.from == parent_id {
                Some(b.to)
            } else if b.to == parent_id {
                Some(b.from)
            } else {
                None
            };
            if let Some(oid) = other {
                if let Some(&op) = heavy_pos.get(&oid) {
                    avg = vec3_add(avg, vec3_sub(op, base));
                    n_nb += 1.0;
                }
            }
        }
        let out = if n_nb > 0.0 {
            vec3_unit(vec3_scale(avg, -1.0 / n_nb), [0.0, 0.0, 1.0])
        } else {
            [1.0, 0.0, 0.0]
        };

        for k in 0..(imp_h as usize) {
            let off = h_offsets[k % 4];
            let dir = vec3_unit(
                [
                    out[0] * 0.72 + off[0] * 0.65,
                    out[1] * 0.72 + off[1] * 0.65,
                    out[2] * 0.72 + off[2] * 0.65,
                ],
                [0.0, 0.0, 1.0],
            );
            let h_pos = vec3_add(base, vec3_scale(dir, 1.09));
            let hid = next_atom_id;
            next_atom_id += 1;
            let mut h_atom = AtomNode::new(
                hid,
                1,
                parent_2d[0] + dir[0] * 24.0,
                parent_2d[1] - dir[1] * 24.0,
            );
            h_atom.pos_3d = Some(h_pos);
            new_atoms.push(h_atom);
            new_bonds.push(BondEdge {
                id: next_bond_id,
                from: parent_id,
                to: hid,
                order: 1,
                stereo: BondStereo::None,
            });
            next_bond_id += 1;
        }
    }

    g.atoms.extend(new_atoms);
    g.bonds.extend(new_bonds);
    g
}

/// Collapse explicit H bonded to heavy atoms back into `implicit_h` for clean canonical SMILES & separated fragments.
fn collapse_explicit_hydrogens(graph: &ChemGraph) -> ChemGraph {
    let atom_map: HashMap<u32, &AtomNode> = graph.atoms.iter().map(|a| (a.id, a)).collect();
    let mut h_to_remove: HashSet<u32> = HashSet::new();
    let mut heavy_imp_h: HashMap<u32, u8> = HashMap::new();

    for a in &graph.atoms {
        if a.atomic_num != 1 || a.formal_charge != 0 || a.radical_electrons != 0 {
            continue;
        }
        let nbs: Vec<(u32, u8)> = graph.neighbors(a.id);
        if nbs.len() == 1 && nbs[0].1 == 1 {
            let parent_id = nbs[0].0;
            if let Some(parent) = atom_map.get(&parent_id) {
                if parent.atomic_num != 1 {
                    h_to_remove.insert(a.id);
                    *heavy_imp_h.entry(parent_id).or_insert(0) += 1;
                }
            }
        }
    }

    let mut out = ChemGraph::new(graph.id.clone());
    for a in &graph.atoms {
        if h_to_remove.contains(&a.id) {
            continue;
        }
        let mut na = a.clone();
        na.pos_3d = None;
        na.implicit_h = na.implicit_h.saturating_add(*heavy_imp_h.get(&a.id).unwrap_or(&0));
        out.atoms.push(na);
    }
    for b in &graph.bonds {
        if h_to_remove.contains(&b.from) || h_to_remove.contains(&b.to) {
            continue;
        }
        out.bonds.push(b.clone());
    }
    refresh_l1_overlays(&mut out);
    out
}

/// Split a (possibly disconnected) ChemGraph into separate connected-component ChemGraphs.
pub fn split_connected_components(graph: &ChemGraph) -> Vec<ChemGraph> {
    let mut visited: HashSet<u32> = HashSet::new();
    let mut components: Vec<ChemGraph> = Vec::new();
    let atom_map: HashMap<u32, &AtomNode> = graph.atoms.iter().map(|a| (a.id, a)).collect();

    for atom in &graph.atoms {
        if visited.contains(&atom.id) {
            continue;
        }
        let mut queue = VecDeque::new();
        let mut comp_ids: Vec<u32> = Vec::new();
        queue.push_back(atom.id);
        visited.insert(atom.id);
        while let Some(curr) = queue.pop_front() {
            comp_ids.push(curr);
            for (nb, _) in graph.neighbors(curr) {
                if visited.insert(nb) {
                    queue.push_back(nb);
                }
            }
        }
        let id_set: HashSet<u32> = comp_ids.iter().copied().collect();
        let mut sub = ChemGraph::new(format!("{}_frag_{}", graph.id, components.len() + 1));
        let mut id_remap: HashMap<u32, u32> = HashMap::new();
        for (new_idx, old_id) in comp_ids.iter().enumerate() {
            let new_id = (new_idx + 1) as u32;
            id_remap.insert(*old_id, new_id);
            if let Some(a) = atom_map.get(old_id) {
                let mut na = (*a).clone();
                na.id = new_id;
                sub.atoms.push(na);
            }
        }
        let mut bid = 1u32;
        for b in &graph.bonds {
            if id_set.contains(&b.from) && id_set.contains(&b.to) {
                sub.bonds.push(BondEdge {
                    id: bid,
                    from: id_remap[&b.from],
                    to: id_remap[&b.to],
                    order: b.order,
                    stereo: b.stereo,
                });
                bid += 1;
            }
        }
        components.push(collapse_explicit_hydrogens(&sub));
    }

    components
}

struct SupergraphInfo {
    supergraph: ChemGraph,
    /// Map supergraph atom_id -> (reactant_index, original_atom_index_in_reactant)
    atom_origin: HashMap<u32, (usize, Option<usize>)>,
}

fn merge_reactants_supergraph(reactants: &[ChemGraph]) -> SupergraphInfo {
    let mut merged = ChemGraph::new("rxn_supergraph");
    let mut atom_origin = HashMap::new();
    let mut next_aid = 1u32;
    let mut next_bid = 1u32;

    for (mol_idx, r) in reactants.iter().enumerate() {
        let orig_heavy_count = r.atoms.len();
        let expanded = expand_explicit_hydrogens(r);
        let mut local_to_global: HashMap<u32, u32> = HashMap::new();

        for (local_idx, a) in expanded.atoms.iter().enumerate() {
            let gid = next_aid;
            next_aid += 1;
            local_to_global.insert(a.id, gid);
            let mut na = a.clone();
            na.id = gid;
            // Offset 2D coords slightly per molecule so they don't overlap
            na.pos_2d[0] += (mol_idx as f64) * 240.0;
            merged.atoms.push(na);
            let orig_idx = if local_idx < orig_heavy_count {
                Some(local_idx)
            } else {
                None
            };
            atom_origin.insert(gid, (mol_idx, orig_idx));
        }

        for b in &expanded.bonds {
            if let (Some(&u), Some(&v)) = (local_to_global.get(&b.from), local_to_global.get(&b.to)) {
                merged.bonds.push(BondEdge {
                    id: next_bid,
                    from: u,
                    to: v,
                    order: b.order,
                    stereo: b.stereo,
                });
                next_bid += 1;
            }
        }
    }

    refresh_l1_overlays(&mut merged);
    SupergraphInfo {
        supergraph: merged,
        atom_origin,
    }
}

fn find_bond_id(graph: &ChemGraph, u: u32, v: u32) -> Option<u32> {
    graph
        .bonds
        .iter()
        .find(|b| (b.from == u && b.to == v) || (b.from == v && b.to == u))
        .map(|b| b.id)
}

fn find_attached_h(graph: &ChemGraph, atom_id: u32) -> Option<(u32, u32)> {
    let atom_map: HashMap<u32, &AtomNode> = graph.atoms.iter().map(|a| (a.id, a)).collect();
    for b in &graph.bonds {
        let other = if b.from == atom_id {
            Some(b.to)
        } else if b.to == atom_id {
            Some(b.from)
        } else {
            None
        };
        if let Some(oid) = other {
            if atom_map.get(&oid).map(|a| a.atomic_num) == Some(1) {
                return Some((oid, b.id));
            }
        }
    }
    None
}

fn canonical_product_key(frags: &[ChemGraph]) -> String {
    let mut smis: Vec<String> = frags.iter().map(to_canonical_smiles).collect();
    smis.sort();
    smis.join(".")
}

/// Enumerate chemically valid, strictly atom/charge/octet-conserved reaction candidates driven by xTB Fukui indices.
pub fn enumerate_fukui_candidates(
    reactants: &[ChemGraph],
    fukui_minus: &[Vec<f64>],
    fukui_plus: &[Vec<f64>],
    max_candidates: usize,
) -> Vec<FukuiReactionCandidate> {
    if reactants.len() < 2 || max_candidates == 0 {
        return Vec::new();
    }

    let info = merge_reactants_supergraph(reactants);
    let sg = &info.supergraph;
    let topo = MolTopology::from_graph(sg);
    let rings = perceive_rings_and_aromaticity(sg, &topo);

    let reactant_key = {
        let mut smis: Vec<String> = reactants.iter().map(to_canonical_smiles).collect();
        smis.sort();
        smis.join(".")
    };

    let mut atom_f_minus: HashMap<u32, f64> = HashMap::new();
    let mut atom_f_plus: HashMap<u32, f64> = HashMap::new();
    for (idx, a) in sg.atoms.iter().enumerate() {
        let (mol_idx, orig_idx) = info.atom_origin[&a.id];
        let gasteiger = sg.overlays.partial_charges.get(idx).copied().unwrap_or(0.0);
        let fm = orig_idx
            .and_then(|oi| fukui_minus.get(mol_idx).and_then(|v| v.get(oi)).copied())
            .unwrap_or_else(|| {
                let lp_bonus = if a.lone_pairs > 0 { 0.15 } else { 0.0 };
                let chg_bonus = if a.formal_charge < 0 { 0.35 } else { 0.0 };
                (lp_bonus + chg_bonus - gasteiger * 0.4).max(0.0)
            });
        let fp = orig_idx
            .and_then(|oi| fukui_plus.get(mol_idx).and_then(|v| v.get(oi)).copied())
            .unwrap_or_else(|| {
                let chg_bonus = if a.formal_charge > 0 { 0.35 } else { 0.0 };
                (chg_bonus + gasteiger * 0.5).max(0.0)
            });
        atom_f_minus.insert(a.id, fm);
        atom_f_plus.insert(a.id, fp);
    }

    let atom_map: HashMap<u32, &AtomNode> = sg.atoms.iter().map(|a| (a.id, a)).collect();

    // Identify nucleophilic sites (atoms with lone pairs, prioritizing N, S, O, C-, halides)
    let mut nu_sites: Vec<(u32, usize, f64)> = Vec::new();
    for a in &sg.atoms {
        if a.atomic_num == 1 || a.lone_pairs == 0 {
            continue;
        }
        // Skip carbonyl oxygens and anhydride bridge oxygens as primary nucleophiles unless anionic
        if a.atomic_num == 8 && a.formal_charge == 0 {
            let nbs = sg.neighbors(a.id);
            let is_carbonyl_o = nbs.iter().any(|&(_, ord)| ord == 2);
            let is_anhydride_or_ester_o = nbs.iter().filter(|&&(nid, ord)| {
                ord == 1
                    && atom_map.get(&nid).map(|na| na.atomic_num) == Some(6)
                    && sg.neighbors(nid).iter().any(|&(nn, no)| {
                        no == 2 && atom_map.get(&nn).map(|x| x.atomic_num) == Some(8)
                    })
            }).count() >= 1;
            if is_carbonyl_o || is_anhydride_or_ester_o {
                continue;
            }
        }
        let (mol_idx, _) = info.atom_origin[&a.id];
        let mut score = atom_f_minus[&a.id];
        // Slight chemical nucleophilicity prior: primary OH/NH > secondary OH > tertiary OH
        if a.atomic_num == 7 {
            score += 0.08;
        } else if a.atomic_num == 16 {
            score += 0.07;
        } else if a.atomic_num == 8 && a.formal_charge == 0 {
            // Count non-H neighbors on attached carbon for steric accessibility
            if let Some((cid, _)) = sg.neighbors(a.id).into_iter().find(|&(nid, _)| atom_map[&nid].atomic_num == 6) {
                let c_heavy_nbs = sg.neighbors(cid).iter().filter(|&&(nn, _)| atom_map[&nn].atomic_num != 1).count();
                if c_heavy_nbs <= 2 {
                    score += 0.05; // primary alcohol
                } else if c_heavy_nbs == 3 {
                    score += 0.02; // secondary alcohol
                }
            }
        }
        if a.formal_charge < 0 {
            score += 0.25;
        }
        nu_sites.push((a.id, mol_idx, score));
    }
    nu_sites.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    nu_sites.truncate(8);

    // Identify electrophilic sites (carbonyl/acyl C, leaving-group C-X, Michael C=C)
    #[derive(Clone)]
    enum ElKind {
        /// Acyl C(=O)-L with leaving/ring-opening group L (anhydride O, Cl, Br, I, ester O)
        AcylSubstitution { lg_id: u32, lg_bond_id: u32, is_cyclic_anhydride: bool },
        /// Aldehyde/ketone/imine C=O or C=N
        CarbonylAddition { pi_atom_id: u32, pi_bond_id: u32 },
        /// sp3 C-X leaving group (Cl, Br, I)
        Sn2Carbon { lg_id: u32, lg_bond_id: u32 },
        /// Conjugate C_beta=C_alpha-C(=O)
        MichaelBeta { alpha_id: u32, pi_bond_id: u32 },
    }

    let mut el_sites: Vec<(u32, usize, f64, ElKind)> = Vec::new();
    for (idx, a) in sg.atoms.iter().enumerate() {
        if a.atomic_num != 6 {
            continue;
        }
        let (mol_idx, _) = info.atom_origin[&a.id];
        let base_fp = atom_f_plus[&a.id];
        let nbs = sg.neighbors(a.id);

        let double_o = nbs.iter().find(|&&(nid, ord)| {
            ord == 2 && matches!(atom_map[&nid].atomic_num, 8 | 7)
        });

        if let Some(&(o_id, _)) = double_o {
            // Check for acyl leaving groups (Cl, Br, I, or O-C(=O) anhydride, or OR ester)
            let mut found_acyl_lg = false;
            for &(nid, ord) in &nbs {
                if ord != 1 || nid == o_id {
                    continue;
                }
                let nz = atom_map[&nid].atomic_num;
                if matches!(nz, 17 | 35 | 53) {
                    if let Some(bid) = find_bond_id(sg, a.id, nid) {
                        el_sites.push((
                            a.id,
                            mol_idx,
                            base_fp + 0.35,
                            ElKind::AcylSubstitution {
                                lg_id: nid,
                                lg_bond_id: bid,
                                is_cyclic_anhydride: false,
                            },
                        ));
                        found_acyl_lg = true;
                    }
                } else if nz == 8 {
                    // Check if anhydride bridge O (bonded to another C=O)
                    let is_anhydride_o = sg.neighbors(nid).iter().any(|&(other_c, o2)| {
                        other_c != a.id
                            && o2 == 1
                            && atom_map[&other_c].atomic_num == 6
                            && sg.neighbors(other_c).iter().any(|&(oo, o3)| {
                                o3 == 2 && atom_map[&oo].atomic_num == 8
                            })
                    });
                    let in_ring = rings.atom_smallest_ring[idx] >= 3;
                    if let Some(bid) = find_bond_id(sg, a.id, nid) {
                        let bonus = if is_anhydride_o && in_ring {
                            0.38
                        } else if is_anhydride_o {
                            0.30
                        } else {
                            0.10
                        };
                        el_sites.push((
                            a.id,
                            mol_idx,
                            base_fp + bonus,
                            ElKind::AcylSubstitution {
                                lg_id: nid,
                                lg_bond_id: bid,
                                is_cyclic_anhydride: is_anhydride_o && in_ring,
                            },
                        ));
                        found_acyl_lg = true;
                    }
                }
            }
            if !found_acyl_lg {
                if let Some(pi_bid) = find_bond_id(sg, a.id, o_id) {
                    el_sites.push((
                        a.id,
                        mol_idx,
                        base_fp + 0.20,
                        ElKind::CarbonylAddition {
                            pi_atom_id: o_id,
                            pi_bond_id: pi_bid,
                        },
                    ));
                }
            }
        } else if topo.max_bond_order[idx] == 1 {
            // sp3 carbon: check C-X leaving group
            for &(nid, ord) in &nbs {
                if ord == 1 && matches!(atom_map[&nid].atomic_num, 17 | 35 | 53) {
                    if let Some(bid) = find_bond_id(sg, a.id, nid) {
                        el_sites.push((
                            a.id,
                            mol_idx,
                            base_fp + 0.22,
                            ElKind::Sn2Carbon {
                                lg_id: nid,
                                lg_bond_id: bid,
                            },
                        ));
                    }
                }
            }
        } else if topo.max_bond_order[idx] == 2 && !rings.atom_is_aromatic[idx] {
            // Check Michael beta-carbon: C_beta = C_alpha - C(=O)
            for &(alpha_id, ord) in &nbs {
                if ord == 2 && atom_map[&alpha_id].atomic_num == 6 {
                    let alpha_has_ewg = sg.neighbors(alpha_id).iter().any(|&(ewg_c, o2)| {
                        ewg_c != a.id
                            && o2 == 1
                            && atom_map[&ewg_c].atomic_num == 6
                            && sg.neighbors(ewg_c).iter().any(|&(oo, o3)| {
                                (o3 == 2 && atom_map[&oo].atomic_num == 8)
                                    || (o3 == 3 && atom_map[&oo].atomic_num == 7)
                            })
                    });
                    if alpha_has_ewg {
                        if let Some(pi_bid) = find_bond_id(sg, a.id, alpha_id) {
                            el_sites.push((
                                a.id,
                                mol_idx,
                                base_fp + 0.14,
                                ElKind::MichaelBeta {
                                    alpha_id,
                                    pi_bond_id: pi_bid,
                                },
                            ));
                        }
                    }
                }
            }
        }
    }
    el_sites.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    el_sites.truncate(8);

    let mut raw_candidates: Vec<FukuiReactionCandidate> = Vec::new();
    let mut seen_keys: BTreeSet<String> = BTreeSet::new();

    for &(nu_id, nu_mol, nu_score) in &nu_sites {
        let nu_h = find_attached_h(sg, nu_id);
        let nu_charge = atom_map[&nu_id].formal_charge;

        for (el_id, el_mol, el_score, el_kind) in &el_sites {
            if nu_mol == *el_mol {
                continue;
            }
            let (label, rxn_type, arrows) = match el_kind {
                ElKind::AcylSubstitution {
                    lg_id,
                    lg_bond_id,
                    is_cyclic_anhydride,
                } => {
                    if let Some((h_id, nu_h_bond_id)) = nu_h {
                        let lbl = if *is_cyclic_anhydride {
                            "环状酸酐开环酰化 (BE-Matrix)"
                        } else {
                            "亲核酰基取代 (BE-Matrix)"
                        };
                        (
                            lbl.to_string(),
                            if *is_cyclic_anhydride {
                                "anhydride_ring_opening"
                            } else {
                                "acyl_substitution"
                            }
                            .to_string(),
                            vec![
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::LonePair(nu_id),
                                    target: ElectronTarget::NewBond(nu_id, *el_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(*lg_bond_id),
                                    target: ElectronTarget::NewBond(*lg_id, h_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(nu_h_bond_id),
                                    target: ElectronTarget::Atom(nu_id),
                                },
                            ],
                        )
                    } else if nu_charge < 0 {
                        (
                            "阴离子亲核酰基取代 (BE-Matrix)".to_string(),
                            "anionic_acyl_substitution".to_string(),
                            vec![
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::LonePair(nu_id),
                                    target: ElectronTarget::NewBond(nu_id, *el_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(*lg_bond_id),
                                    target: ElectronTarget::Atom(*lg_id),
                                },
                            ],
                        )
                    } else {
                        continue;
                    }
                }
                ElKind::CarbonylAddition {
                    pi_atom_id,
                    pi_bond_id,
                } => {
                    if let Some((h_id, nu_h_bond_id)) = nu_h {
                        (
                            "羰基/亚胺亲核加成 (BE-Matrix)".to_string(),
                            "carbonyl_addition".to_string(),
                            vec![
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::LonePair(nu_id),
                                    target: ElectronTarget::NewBond(nu_id, *el_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(*pi_bond_id),
                                    target: ElectronTarget::NewBond(*pi_atom_id, h_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(nu_h_bond_id),
                                    target: ElectronTarget::Atom(nu_id),
                                },
                            ],
                        )
                    } else if nu_charge < 0 {
                        (
                            "阴离子羰基亲核加成 (BE-Matrix)".to_string(),
                            "anionic_carbonyl_addition".to_string(),
                            vec![
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::LonePair(nu_id),
                                    target: ElectronTarget::NewBond(nu_id, *el_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(*pi_bond_id),
                                    target: ElectronTarget::Atom(*pi_atom_id),
                                },
                            ],
                        )
                    } else {
                        continue;
                    }
                }
                ElKind::Sn2Carbon { lg_id, lg_bond_id } => {
                    if let Some((h_id, nu_h_bond_id)) = nu_h {
                        (
                            "SN2 亲核取代 (中性脱质子, BE-Matrix)".to_string(),
                            "sn2_substitution".to_string(),
                            vec![
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::LonePair(nu_id),
                                    target: ElectronTarget::NewBond(nu_id, *el_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(*lg_bond_id),
                                    target: ElectronTarget::NewBond(*lg_id, h_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(nu_h_bond_id),
                                    target: ElectronTarget::Atom(nu_id),
                                },
                            ],
                        )
                    } else {
                        (
                            "SN2 亲核取代 (BE-Matrix)".to_string(),
                            "sn2_substitution".to_string(),
                            vec![
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::LonePair(nu_id),
                                    target: ElectronTarget::NewBond(nu_id, *el_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(*lg_bond_id),
                                    target: ElectronTarget::Atom(*lg_id),
                                },
                            ],
                        )
                    }
                }
                ElKind::MichaelBeta {
                    alpha_id,
                    pi_bond_id,
                } => {
                    if let Some((h_id, nu_h_bond_id)) = nu_h {
                        (
                            "共轭 1,4-迈克尔加成 (BE-Matrix)".to_string(),
                            "michael_14_addition".to_string(),
                            vec![
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::LonePair(nu_id),
                                    target: ElectronTarget::NewBond(nu_id, *el_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(*pi_bond_id),
                                    target: ElectronTarget::NewBond(*alpha_id, h_id),
                                },
                                CurvedArrowOp {
                                    electrons: 2,
                                    source: ElectronSource::Bond(nu_h_bond_id),
                                    target: ElectronTarget::Atom(nu_id),
                                },
                            ],
                        )
                    } else {
                        continue;
                    }
                }
            };

            if let Ok(mech) = apply_curved_arrows(sg, &arrows) {
                let frags = split_connected_components(&mech.product);
                if has_invalid_bare_metal_fragment(&frags) {
                    continue;
                }
                let prod_key = canonical_product_key(&frags);
                if prod_key.is_empty() || prod_key == reactant_key {
                    continue;
                }
                if !seen_keys.insert(prod_key.clone()) {
                    continue;
                }
                raw_candidates.push(FukuiReactionCandidate {
                    label,
                    reaction_type: rxn_type,
                    fukui_score: (((nu_score + el_score) * 0.5).clamp(0.0, 0.999) * 1000.0).round() / 1000.0,
                    nu_atom_id: nu_id,
                    el_atom_id: *el_id,
                    reactant_supergraph: sg.clone(),
                    product_supergraph: mech.product,
                    product_fragments: frags,
                    product_smiles: prod_key,
                    arrows,
                });
            }
        }
    }

    raw_candidates.sort_by(|a, b| {
        b.fukui_score
            .partial_cmp(&a.fukui_score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    raw_candidates.truncate(max_candidates);
    raw_candidates
}

fn has_invalid_bare_metal_fragment(frags: &[ChemGraph]) -> bool {
    for g in frags {
        for a in &g.atoms {
            if a.formal_charge != 0 {
                continue;
            }
            let min_val = match a.atomic_num {
                5 | 13 => 3u32,  // B / Al neutral must have >= 3 total valence
                12 | 30 => 2u32, // Mg / Zn neutral must have >= 2 total valence
                _ => continue,
            };
            let bond_sum: u32 = g
                .bonds
                .iter()
                .filter(|b| b.from == a.id || b.to == a.id)
                .map(|b| b.order as u32)
                .sum();
            if bond_sum + (a.implicit_h as u32) < min_val {
                return true;
            }
        }
    }
    false
}

fn find_component_indices(graph: &ChemGraph, start_atom_id: u32) -> HashSet<usize> {
    let id_to_idx: HashMap<u32, usize> = graph
        .atoms
        .iter()
        .enumerate()
        .map(|(i, a)| (a.id, i))
        .collect();
    let mut visited = HashSet::new();
    let mut queue = VecDeque::new();
    if let Some(&start_idx) = id_to_idx.get(&start_atom_id) {
        visited.insert(start_idx);
        queue.push_back(start_atom_id);
        while let Some(curr) = queue.pop_front() {
            for (nb, _) in graph.neighbors(curr) {
                if let Some(&ni) = id_to_idx.get(&nb) {
                    if visited.insert(ni) {
                        queue.push_back(nb);
                    }
                }
            }
        }
    }
    visited
}

fn outward_direction(graph: &ChemGraph, atom_idx: usize, comp_indices: &HashSet<usize>) -> [f64; 3] {
    let target_id = graph.atoms[atom_idx].id;
    let p_target = graph.atoms[atom_idx].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
    let id_to_idx: HashMap<u32, usize> = graph
        .atoms
        .iter()
        .enumerate()
        .map(|(i, a)| (a.id, i))
        .collect();

    let mut nb_sum = [0.0f64; 3];
    let mut nb_cnt = 0.0;
    for (nb_id, _) in graph.neighbors(target_id) {
        if let Some(&ni) = id_to_idx.get(&nb_id) {
            let p_nb = graph.atoms[ni].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
            nb_sum = vec3_add(nb_sum, vec3_sub(p_target, p_nb));
            nb_cnt += 1.0;
        }
    }
    if nb_cnt > 0.0 && vec3_norm(nb_sum) > 1e-4 {
        return vec3_unit(nb_sum, [1.0, 0.0, 0.0]);
    }
    // Fallback: vector from component centroid to target atom
    let mut centroid = [0.0f64; 3];
    for &i in comp_indices {
        let p = graph.atoms[i].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
        centroid = vec3_add(centroid, p);
    }
    if !comp_indices.is_empty() {
        centroid = vec3_scale(centroid, 1.0 / comp_indices.len() as f64);
    }
    vec3_unit(vec3_sub(p_target, centroid), [1.0, 0.0, 0.0])
}

/// Build aligned bimolecular complex `.xyz` pair for `xtb --path`:
/// - Aligns target nucleophilic (`nu_atom_id`) and electrophilic (`el_atom_id`) atoms at 3.2 Å (within 3.0–3.5 Å)
///   facing each other without steric overlap.
/// - Runs gentle UFF pre-relaxation (`max_iters = 40`) on the reactant complex.
/// - Relaxes the atom-mapped product supergraph from the aligned reactant coordinates so atom ordering
///   and 3D frame match cleanly for `xtb --path`.
pub fn build_aligned_reaction_complex_xyz(
    reactant_supergraph: &ChemGraph,
    product_supergraph: &ChemGraph,
    nu_atom_id: u32,
    el_atom_id: u32,
) -> Result<AlignedComplexXyz, String> {
    if reactant_supergraph.atoms.len() != product_supergraph.atoms.len() {
        return Err(format!(
            "反应物与产物超图原子数不一致（{} vs {}），无法构建 --path 复合物",
            reactant_supergraph.atoms.len(),
            product_supergraph.atoms.len()
        ));
    }
    if reactant_supergraph.atoms.is_empty() {
        return Err("超图为空，无法构建 --path 复合物".to_string());
    }

    let mut r_complex = reactant_supergraph.clone();
    if r_complex.atoms.iter().any(|a| a.pos_3d.is_none()) {
        generate_3d_conformer(&mut r_complex, 80);
    }

    let id_to_idx: BTreeMap<u32, usize> = r_complex
        .atoms
        .iter()
        .enumerate()
        .map(|(i, a)| (a.id, i))
        .collect();
    let nu_idx = *id_to_idx
        .get(&nu_atom_id)
        .ok_or_else(|| format!("找不到亲核原子 ID {nu_atom_id}"))?;
    let el_idx = *id_to_idx
        .get(&el_atom_id)
        .ok_or_else(|| format!("找不到亲电原子 ID {el_atom_id}"))?;

    let comp_a = find_component_indices(&r_complex, nu_atom_id);
    let comp_b = find_component_indices(&r_complex, el_atom_id);

    const TARGET_SPACING: f64 = 3.2; // strictly within 3.0–3.5 Å

    if !comp_a.contains(&el_idx) && !comp_b.is_empty() {
        // 1. Orient component B so el_atom's outward direction faces -dir_a
        let dir_a = outward_direction(&r_complex, nu_idx, &comp_a);
        let dir_b = outward_direction(&r_complex, el_idx, &comp_b);
        let desired_b = vec3_scale(dir_a, -1.0);

        let p_el_orig = r_complex.atoms[el_idx].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
        let cos_angle = vec3_dot(dir_b, desired_b).clamp(-1.0, 1.0);
        let angle = cos_angle.acos();
        if angle > 1e-4 {
            let axis = if (angle - std::f64::consts::PI).abs() < 1e-3 {
                // 180° flip: pick any perpendicular axis
                let perp = if dir_b[0].abs() < 0.8 {
                    vec3_cross(dir_b, [1.0, 0.0, 0.0])
                } else {
                    vec3_cross(dir_b, [0.0, 1.0, 0.0])
                };
                vec3_unit(perp, [0.0, 0.0, 1.0])
            } else {
                vec3_unit(vec3_cross(dir_b, desired_b), [0.0, 0.0, 1.0])
            };
            for &bi in &comp_b {
                let p = r_complex.atoms[bi].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
                let rel = vec3_sub(p, p_el_orig);
                let rot = rotate_rodrigues(rel, axis, angle);
                r_complex.atoms[bi].pos_3d = Some(vec3_add(p_el_orig, rot));
            }
        }

        // 2. Translate component B so distance(nu, el) == TARGET_SPACING (3.2 Å)
        let p_nu = r_complex.atoms[nu_idx].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
        let p_el_now = r_complex.atoms[el_idx].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
        let target_el = vec3_add(p_nu, vec3_scale(dir_a, TARGET_SPACING));
        let shift = vec3_sub(target_el, p_el_now);
        for &bi in &comp_b {
            let p = r_complex.atoms[bi].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
            r_complex.atoms[bi].pos_3d = Some(vec3_add(p, shift));
        }

        // 3. Spin component B around dir_a in 30° increments to maximize minimum inter-component distance (avoid steric clash)
        let p_el_aligned = r_complex.atoms[el_idx].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
        let orig_b_coords: Vec<(usize, [f64; 3])> = comp_b
            .iter()
            .map(|&bi| (bi, r_complex.atoms[bi].pos_3d.unwrap_or([0.0, 0.0, 0.0])))
            .collect();
        let mut best_angle = 0.0f64;
        let mut best_min_dist = -1.0f64;
        for step in 0..12 {
            let phi = (step as f64) * (std::f64::consts::PI / 6.0);
            let mut min_d = f64::INFINITY;
            for &ai in &comp_a {
                let pa = r_complex.atoms[ai].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
                for &(_, pb_orig) in &orig_b_coords {
                    let rel = vec3_sub(pb_orig, p_el_aligned);
                    let pb = vec3_add(p_el_aligned, rotate_rodrigues(rel, dir_a, phi));
                    let d = vec3_dist(pa, pb);
                    if d < min_d {
                        min_d = d;
                    }
                }
            }
            if min_d > best_min_dist {
                best_min_dist = min_d;
                best_angle = phi;
            }
        }
        if best_angle.abs() > 1e-4 {
            for &(bi, pb_orig) in &orig_b_coords {
                let rel = vec3_sub(pb_orig, p_el_aligned);
                r_complex.atoms[bi].pos_3d =
                    Some(vec3_add(p_el_aligned, rotate_rodrigues(rel, dir_a, best_angle)));
            }
        }

        // 4. Gentle UFF pre-relaxation (40 iterations) to smooth internal strain & soft van der Waals contacts
        generate_3d_conformer(&mut r_complex, 40);

        // 5. Ensure nu-el distance remains clamped inside [3.0, 3.5] Å after gentle UFF
        let p_nu_post = r_complex.atoms[nu_idx].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
        let p_el_post = r_complex.atoms[el_idx].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
        let curr_d = vec3_dist(p_nu_post, p_el_post);
        if curr_d < 3.0 || curr_d > 3.5 {
            let axis = vec3_unit(vec3_sub(p_el_post, p_nu_post), dir_a);
            let clamped_d = curr_d.clamp(3.05, 3.45);
            let delta = vec3_scale(axis, clamped_d - curr_d);
            for &bi in &comp_b {
                let p = r_complex.atoms[bi].pos_3d.unwrap_or([0.0, 0.0, 0.0]);
                r_complex.atoms[bi].pos_3d = Some(vec3_add(p, delta));
            }
        }
    } else {
        generate_3d_conformer(&mut r_complex, 40);
    }

    let final_nu_el_dist = vec3_dist(
        r_complex.atoms[nu_idx].pos_3d.unwrap_or([0.0, 0.0, 0.0]),
        r_complex.atoms[el_idx].pos_3d.unwrap_or([0.0, 0.0, 0.0]),
    );

    // 6. Initialize product supergraph 3D coordinates from aligned reactant complex & relax via UFF
    let mut p_complex = product_supergraph.clone();
    for (i, a) in p_complex.atoms.iter_mut().enumerate() {
        a.pos_3d = r_complex.atoms[i].pos_3d;
    }
    generate_3d_conformer(&mut p_complex, 120);

    let net_charge: i32 = r_complex.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let unpaired: u32 = r_complex.atoms.iter().map(|a| a.radical_electrons as u32).sum();

    Ok(AlignedComplexXyz {
        reactant_xyz: export_xyz(&r_complex, "aligned_reactant_complex"),
        product_xyz: export_xyz(&p_complex, "aligned_product_complex"),
        net_charge,
        unpaired,
        nu_el_distance_angstrom: (final_nu_el_dist * 1000.0).round() / 1000.0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn maleic_anhydride_plus_glycerol_ring_opening_conserved_and_aligned() {
        let ma = parse_smiles("O=C1OC(=O)C=C1", "ma").expect("parse maleic anhydride");
        let gly = parse_smiles("OCC(O)CO", "gly").expect("parse glycerol");

        let cands = enumerate_fukui_candidates(&[ma, gly], &[], &[], 6);
        assert!(
            !cands.is_empty(),
            "should enumerate at least one ring-opening candidate for maleic anhydride + glycerol"
        );
        let top = &cands[0];
        assert_eq!(top.reaction_type, "anhydride_ring_opening");
        assert_eq!(top.product_fragments.len(), 1, "ring-opening produces 1 monoester adduct");
        assert_eq!(
            top.reactant_supergraph.atoms.len(),
            top.product_supergraph.atoms.len(),
            "exact 1-to-1 atom mapping preserved"
        );

        let complex = build_aligned_reaction_complex_xyz(
            &top.reactant_supergraph,
            &top.product_supergraph,
            top.nu_atom_id,
            top.el_atom_id,
        )
        .expect("build aligned complex xyz");
        assert!(
            (3.0..=3.5).contains(&complex.nu_el_distance_angstrom),
            "Nu-El spacing must be in [3.0, 3.5] Å, got {}",
            complex.nu_el_distance_angstrom
        );
        assert_eq!(complex.net_charge, 0);
        assert_eq!(complex.unpaired, 0);
        assert!(complex.reactant_xyz.lines().count() > 10);
        assert!(complex.product_xyz.lines().count() > 10);
    }

    #[test]
    fn acetyl_chloride_plus_ethanol_esterification_conserved() {
        let ac = parse_smiles("CC(=O)Cl", "ac").expect("parse acetyl chloride");
        let etoh = parse_smiles("CCO", "etoh").expect("parse ethanol");
        let cands = enumerate_fukui_candidates(&[ac, etoh], &[], &[], 5);
        assert!(!cands.is_empty(), "should enumerate acyl substitution candidate");
        let top = &cands[0];
        assert_eq!(top.reaction_type, "acyl_substitution");
        assert_eq!(top.product_fragments.len(), 2, "ethyl acetate + HCl");
    }
}
