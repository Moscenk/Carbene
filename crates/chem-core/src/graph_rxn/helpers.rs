//! Shared graph predicates, conservation checks, BDE estimators, and condensation helpers for `graph_rxn`.
#![allow(unused_imports, dead_code)]
use std::collections::{BTreeMap, HashMap, HashSet};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::fukui_enum::split_connected_components;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::reactivity::{
    compute_atom_oxidation_states, estimate_kinetic_barrier_bep, is_open_shell_radical,
    profile_species, SpeciesReactivityProfile,
};
use crate::rings::perceive_rings_and_aromaticity;
use crate::smiles::to_canonical_smiles;
use crate::topology::MolTopology;

use super::GraphRxnCandidate;

pub(crate) fn merge_pair_with_maps(g0: &ChemGraph, g1: &ChemGraph) -> (ChemGraph, HashMap<u32, u32>, HashMap<u32, u32>) {
    let mut merged = g0.clone();
    let mut map0 = HashMap::with_capacity(g0.atoms.len());
    for a in &merged.atoms {
        map0.insert(a.id, a.id);
    }
    let mut next_atom_id = merged.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
    let mut next_bond_id = merged.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    let mut map1 = HashMap::with_capacity(g1.atoms.len());
    for a in &g1.atoms {
        let nid = next_atom_id;
        next_atom_id += 1;
        map1.insert(a.id, nid);
        let mut na = a.clone();
        na.id = nid;
        na.pos_2d = [a.pos_2d[0] + 120.0, a.pos_2d[1]];
        merged.atoms.push(na);
    }
    for b in &g1.bonds {
        if let (Some(&u), Some(&v)) = (map1.get(&b.from), map1.get(&b.to)) {
            let mut nb = b.clone();
            nb.id = next_bond_id;
            next_bond_id += 1;
            nb.from = u;
            nb.to = v;
            merged.bonds.push(nb);
        }
    }
    (merged, map0, map1)
}

pub(crate) fn check_element_and_charge_conservation(reactants: &[&ChemGraph], products: &[ChemGraph]) -> bool {
    let mut r_counts: BTreeMap<u8, i32> = BTreeMap::new();
    let mut p_counts: BTreeMap<u8, i32> = BTreeMap::new();
    let mut r_q: i32 = 0;
    let mut p_q: i32 = 0;

    for g in reactants {
        for a in &g.atoms {
            *r_counts.entry(a.atomic_num).or_insert(0) += 1;
            if a.implicit_h > 0 {
                *r_counts.entry(1).or_insert(0) += a.implicit_h as i32;
            }
            r_q += a.formal_charge as i32;
        }
    }
    for g in products {
        for a in &g.atoms {
            *p_counts.entry(a.atomic_num).or_insert(0) += 1;
            if a.implicit_h > 0 {
                *p_counts.entry(1).or_insert(0) += a.implicit_h as i32;
            }
            p_q += a.formal_charge as i32;
        }
    }
    r_q == p_q && r_counts == p_counts
}

pub(crate) fn typical_bde_kj(z1: u8, z2: u8, order: u8) -> f64 {
    let (a, b) = if z1 <= z2 { (z1, z2) } else { (z2, z1) };
    match (a, b, order) {
        (1, 5, 1) => 389.0,
        (1, 6, 1) => 413.0,
        (1, 7, 1) => 391.0,
        (1, 8, 1) => 463.0,
        (1, 9, 1) => 565.0,
        (1, 13, 1) => 285.0,
        (1, 15, 1) => 322.0,
        (1, 16, 1) => 347.0,
        (1, 17, 1) => 431.0,
        (1, 35, 1) => 366.0,
        (1, 53, 1) => 299.0,
        (6, 6, 1) => 348.0,
        (6, 6, 2) => 614.0,
        (6, 6, 3) => 839.0,
        (6, 7, 1) => 305.0,
        (6, 7, 2) => 615.0,
        (6, 7, 3) => 891.0,
        (6, 8, 1) => 358.0,
        (6, 8, 2) => 745.0,
        (6, 9, 1) => 485.0,
        (6, 16, 1) => 272.0,
        (6, 16, 2) => 535.0,
        (6, 17, 1) => 339.0,
        (6, 35, 1) => 276.0,
        (6, 53, 1) => 240.0,
        (7, 8, 1) => 201.0,
        (7, 8, 2) => 607.0,
        (8, 8, 1) => 146.0,
        (8, 8, 2) => 498.0,
        (17, 17, 1) => 243.0,
        (35, 35, 1) => 193.0,
        (53, 53, 1) => 151.0,
        (5, 7, 1) => 389.0,
        (5, 8, 1) => 515.0,
        (7, 13, 1) => 340.0,
        (8, 13, 1) => 511.0,
        (8, 33, 1) => 330.0,
        (7, 33, 1) => 290.0,
        _ => match order {
            1 => 310.0,
            2 => 580.0,
            _ => 800.0,
        },
    }
}

pub(crate) fn total_bond_energy_kj(g: &ChemGraph) -> f64 {
    let z_map: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let mut sum = 0.0;
    for b in &g.bonds {
        let z1 = z_map.get(&b.from).copied().unwrap_or(6);
        let z2 = z_map.get(&b.to).copied().unwrap_or(6);
        sum += typical_bde_kj(z1, z2, b.order);
    }
    for a in &g.atoms {
        if a.implicit_h > 0 {
            sum += (a.implicit_h as f64) * typical_bde_kj(1, a.atomic_num, 1);
        }
    }
    sum
}

pub(crate) fn is_water_graph(g: &ChemGraph) -> bool {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 1 || non_h[0].atomic_num != 8 || non_h[0].formal_charge != 0 {
        return false;
    }
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    total_h == 2
}

pub(crate) fn is_hydrogen_halide_graph(g: &ChemGraph) -> Option<u8> {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 1 || non_h[0].formal_charge != 0 || !matches!(non_h[0].atomic_num, 17 | 35 | 53) {
        return None;
    }
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    if total_h == 1 {
        Some(non_h[0].atomic_num)
    } else {
        None
    }
}

pub(crate) fn is_nitric_acid_graph(g: &ChemGraph) -> bool {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 4 {
        return false;
    }
    let n_cnt = non_h.iter().filter(|a| a.atomic_num == 7).count();
    let o_cnt = non_h.iter().filter(|a| a.atomic_num == 8).count();
    let net_q: i32 = g.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    n_cnt == 1 && o_cnt == 3 && net_q == 0 && total_h == 1
}

pub(crate) fn is_hydrogen_peroxide_graph(g: &ChemGraph) -> bool {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 2 || !non_h.iter().all(|a| a.atomic_num == 8 && a.formal_charge == 0) {
        return false;
    }
    let has_oo = g.bonds.iter().any(|b| b.order == 1 && ((b.from == non_h[0].id && b.to == non_h[1].id) || (b.to == non_h[0].id && b.from == non_h[1].id)));
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    has_oo && total_h == 2
}

pub(crate) fn is_sulfur_dioxide_graph(g: &ChemGraph) -> bool {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 3 {
        return false;
    }
    let s_cnt = non_h.iter().filter(|a| a.atomic_num == 16).count();
    let o_cnt = non_h.iter().filter(|a| a.atomic_num == 8).count();
    let net_q: i32 = g.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    s_cnt == 1 && o_cnt == 2 && net_q == 0 && total_h == 0
}

pub(crate) fn has_alkali_or_alkaline_earth(g: &ChemGraph) -> bool {
    g.atoms
        .iter()
        .any(|a| matches!(a.atomic_num, 3 | 11 | 12 | 19 | 20 | 37 | 38 | 55 | 56))
}

/// True if the graph contains a non-spectator metal (transition metal, post-transition metal, or covalently bonded metal),
/// while allowing dissociated Group-1/2 spectator cations ([Li+], [Na+], [K+]) so ionic reagents like NaOH / KOH / NaCN / NaI
/// participate seamlessly in proton transfer, SN2, and E2 channels.
pub(crate) fn has_non_spectator_metal(g: &ChemGraph) -> bool {
    g.atoms.iter().any(|a| {
        if matches!(a.atomic_num, 3 | 11 | 19 | 37 | 55)
            && a.formal_charge > 0
            && bond_degree(g, a.id) == 0
        {
            return false;
        }
        matches!(
            a.atomic_num,
            3 | 4 | 11..=13 | 19..=31 | 37..=50 | 55..=84 | 87..=118
        )
    })
}

pub(crate) fn has_metal_atom(g: &ChemGraph) -> bool {
    g.atoms.iter().any(|a| {
        matches!(
            a.atomic_num,
            3 | 4 | 11..=13 | 19..=31 | 37..=50 | 55..=84 | 87..=118
        )
    })
}

pub(crate) fn bond_degree(g: &ChemGraph, atom_id: u32) -> usize {
    g.bonds
        .iter()
        .filter(|b| b.from == atom_id || b.to == atom_id)
        .count()
}

pub(crate) fn bond_order_sum(g: &ChemGraph, atom_id: u32) -> u8 {
    let explicit: u8 = g
        .bonds
        .iter()
        .filter(|b| b.from == atom_id || b.to == atom_id)
        .map(|b| b.order)
        .sum();
    let imp = g
        .atoms
        .iter()
        .find(|a| a.id == atom_id)
        .map(|a| a.implicit_h)
        .unwrap_or(0);
    explicit.saturating_add(imp)
}

pub(crate) fn aromatic_atom_id_set(g: &ChemGraph) -> HashSet<u32> {
    let topo = MolTopology::from_graph(g);
    let ri = perceive_rings_and_aromaticity(g, &topo);
    let mut set = HashSet::new();
    for (idx, &is_ar) in ri.atom_is_aromatic.iter().enumerate() {
        if is_ar {
            if let Some(a) = g.atoms.get(idx) {
                set.insert(a.id);
            }
        }
    }
    set.extend(crate::delocalized_pi::aromatic_system_atom_ids(g));
    set
}

pub(crate) fn canonical_pair_signature(g0: &ChemGraph, g1: &ChemGraph) -> String {
    let mut v = vec![to_canonical_smiles(g0), to_canonical_smiles(g1)];
    v.sort();
    v.join("+")
}

pub(crate) fn heavy_carbon_neighbors(g: &ChemGraph, atom_id: u32) -> usize {
    g.bonds
        .iter()
        .filter_map(|b| {
            let other = if b.from == atom_id {
                b.to
            } else if b.to == atom_id {
                b.from
            } else {
                return None;
            };
            g.atoms
                .iter()
                .find(|a| a.id == other && a.atomic_num == 6)
                .map(|_| other)
        })
        .count()
}

pub(crate) fn is_leaving_group_halide(z: u8) -> bool {
    matches!(z, 17 | 35 | 53)
}

pub(crate) fn halide_solvation_bonus_kj(z: u8) -> f64 {
    match z {
        53 => -42.0, // I-
        35 => -34.0, // Br-
        17 => -24.0, // Cl-
        _ => 0.0,
    }
}

/// L3 Step-2 Intramolecular Elimination on a tetrahedral `nucleophilic_addition` adduct:
/// - Emerges **acyl substitution** (esterification, amidation, acyl chloride + amine/alcohol -> amide/ester + HCl/H2O)
/// - Emerges **imine / hydrazone condensation** (R2C=O + R'NH2 -> R2C=NR' + H2O)
pub(crate) fn expand_condensation_step2(
    adduct: &ChemGraph,
    c_id: u32,
    het_id: u32,
    nu_id: u32,
    donor_g: &ChemGraph,
    acceptor_g: &ChemGraph,
    reactant_indices: [usize; 2],
    temp_k: f64,
    seen_keys: &mut HashSet<String>,
    out: &mut Vec<GraphRxnCandidate>,
) {
    let Some(het_atom) = adduct.atoms.iter().find(|a| a.id == het_id) else {
        return;
    };
    let Some(nu_atom) = adduct.atoms.iter().find(|a| a.id == nu_id) else {
        return;
    };

    // Case 1: Acyl substitution — C also bears a leaving group:
    //   (1a) Halide (Cl/Br/I) in acyl halides, OR
    //   (1b) Acyloxy group (-O-C(=O)R') in acid anhydrides
    let lg_bonds: Vec<(u32, u8)> = adduct
        .bonds
        .iter()
        .filter(|b| b.order == 1 && (b.from == c_id || b.to == c_id))
        .filter_map(|b| {
            let other = if b.from == c_id { b.to } else { b.from };
            if other == het_id || other == nu_id {
                return None;
            }
            let oa = adduct.atoms.iter().find(|a| a.id == other)?;
            if is_leaving_group_halide(oa.atomic_num) && bond_degree(adduct, other) == 1 {
                Some((other, oa.atomic_num))
            } else if oa.atomic_num == 8 {
                // Check if this O is an anhydride bridge bonded to another C=O carbon
                let bonded_to_other_carbonyl = adduct.bonds.iter().any(|ob| {
                    if ob.order != 1 || (ob.from != other && ob.to != other) {
                        return false;
                    }
                    let c2 = if ob.from == other { ob.to } else { ob.from };
                    c2 != c_id
                        && adduct.atoms.iter().any(|a| a.id == c2 && a.atomic_num == 6)
                        && adduct.bonds.iter().any(|cb| {
                            cb.order == 2 && (cb.from == c2 || cb.to == c2) && {
                                let o2 = if cb.from == c2 { cb.to } else { cb.from };
                                adduct.atoms.iter().any(|a| a.id == o2 && a.atomic_num == 8)
                            }
                        })
                });
                if bonded_to_other_carbonyl {
                    Some((other, 8))
                } else {
                    None
                }
            } else {
                None
            }
        })
        .collect();

    if het_atom.atomic_num == 8 && het_atom.implicit_h >= 1 {
        for (lg_id, lg_z) in lg_bonds {
            let mut prod = adduct.clone();
            prod.bonds.retain(|b| {
                !((b.from == c_id && b.to == lg_id) || (b.to == c_id && b.from == lg_id))
            });
            if let Some(co_b) = prod.bonds.iter_mut().find(|b| {
                (b.from == c_id && b.to == het_id) || (b.to == c_id && b.from == het_id)
            }) {
                co_b.order = 2;
            }
            if let Some(ha) = prod.atoms.iter_mut().find(|a| a.id == het_id) {
                ha.implicit_h = ha.implicit_h.saturating_sub(1);
            }
            if let Some(la) = prod.atoms.iter_mut().find(|a| a.id == lg_id) {
                la.implicit_h = la.implicit_h.saturating_add(1);
            }
            refresh_l1_overlays(&mut prod);
            let mut components = split_connected_components(&prod);
            for c in &mut components {
                refresh_l1_overlays(c);
            }
            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                continue;
            }
            let mut smiles_list: Vec<String> =
                components.iter().map(to_canonical_smiles).collect();
            smiles_list.sort();
            let dedup_key = format!("cond:{}", smiles_list.join("+"));
            if !seen_keys.insert(dedup_key) {
                continue;
            }
            let formulas: Vec<String> =
                components.iter().map(|c| compute_summary(c).formula).collect();
            let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
            let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
            let bonus = if lg_z == 8 { -32.0 } else { halide_solvation_bonus_kj(lg_z) * 0.5 };
            // Resonance stabilization of newly formed carboxylic acid / ester / amide C(=O)-O / C(=O)-N
            let reson_stab = if matches!(nu_atom.atomic_num, 7 | 8) { -35.0 } else { 0.0 };
            let delta_g = (((e_r - e_p) + bonus + reson_stab) * 10.0).round() / 10.0;
            let kin = estimate_kinetic_barrier_bep("substitution", delta_g, temp_k);
            out.push(GraphRxnCandidate {
                kind: "condensation_elimination".to_string(),
                label: format!("酰基亲核取代（{} + {}，加成→消除）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                reactant_indices,
                catalyst_indices: Vec::new(),
                hazard_warning: None,
                product_graph: prod,
                product_graphs: components,
                product_formulas: formulas,
                product_smiles: smiles_list,
                delta_g_kj_mol: Some(delta_g),
                delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                kinetic: Some(kin.kinetic_verdict),
            });
        }
    }

    // Case 2: Imine / Schiff-base condensation — het_id is -OH (degree 1, H >= 1) and nu_id is -NH- (N, H >= 1)
    if het_atom.atomic_num == 8
        && het_atom.implicit_h >= 1
        && bond_degree(adduct, het_id) == 1
        && nu_atom.atomic_num == 7
        && nu_atom.implicit_h >= 1
        && nu_atom.formal_charge == 0
    {
        let mut prod = adduct.clone();
        prod.bonds.retain(|b| {
            !((b.from == c_id && b.to == het_id) || (b.to == c_id && b.from == het_id))
        });
        if let Some(cn_b) = prod.bonds.iter_mut().find(|b| {
            (b.from == c_id && b.to == nu_id) || (b.to == c_id && b.from == nu_id)
        }) {
            if cn_b.order == 1 {
                cn_b.order = 2;
            } else {
                return;
            }
        }
        if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nu_id) {
            na.implicit_h = na.implicit_h.saturating_sub(1);
        }
        if let Some(ha) = prod.atoms.iter_mut().find(|a| a.id == het_id) {
            ha.implicit_h = ha.implicit_h.saturating_add(1);
        }
        refresh_l1_overlays(&mut prod);
        let mut components = split_connected_components(&prod);
        for c in &mut components {
            refresh_l1_overlays(c);
        }
        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
            let mut smiles_list: Vec<String> =
                components.iter().map(to_canonical_smiles).collect();
            smiles_list.sort();
            let dedup_key = format!("cond:{}", smiles_list.join("+"));
            if seen_keys.insert(dedup_key) {
                let formulas: Vec<String> =
                    components.iter().map(|c| compute_summary(c).formula).collect();
                let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                let delta_g = ((e_r - e_p) * 10.0).round() / 10.0;
                let kin = estimate_kinetic_barrier_bep("condensation", delta_g, temp_k);
                out.push(GraphRxnCandidate {
                    kind: "condensation_elimination".to_string(),
                    label: format!("缩合脱水成亚胺（{} + {}，加成→脱水）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                    reactant_indices,
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: prod,
                    product_graphs: components,
                    product_formulas: formulas,
                    product_smiles: smiles_list,
                    delta_g_kj_mol: Some(delta_g),
                    delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                    kinetic: Some(kin.kinetic_verdict),
                });
            }
        }
    }
}

pub(crate) fn mk_simple_graph(
    id: &str,
    atoms: &[(u32, u8, i8, u8, u8, f64, f64)], // (id, z, fc, imp_h, rad, x, y)
    bonds: &[(u32, u32, u8)],
) -> ChemGraph {
    let mut g = ChemGraph {
        id: id.to_string(),
        revision: 1,
        atoms: atoms
            .iter()
            .map(|&(aid, z, fc, ih, rad, x, y)| AtomNode {
                id: aid,
                atomic_num: z,
                formal_charge: fc,
                lone_pairs: 0,
                radical_electrons: rad,
                implicit_h: ih,
                isotope: None,
                explicit_zero_h: None,
                r_group_label: None,
                superatom_label: None,
                pos_2d: [x, y],
                pos_3d: None,
            })
            .collect(),
        bonds: bonds
            .iter()
            .enumerate()
            .map(|(idx, &(u, v, ord))| BondEdge {
                id: (idx + 1) as u32,
                from: u,
                to: v,
                order: ord,
                stereo: BondStereo::None,
            })
            .collect(),
        coordination: Default::default(),
        stereo: Default::default(),
        overlays: Default::default(),
    };
    refresh_l1_overlays(&mut g);
    g
}

pub(crate) fn is_transition_metal_z(z: u8) -> bool {
    matches!(z, 21..=30 | 39..=48 | 72..=80)
}

pub(crate) fn is_cyano_complex(g: &ChemGraph) -> Option<(u32, u8, i32)> {
    // Returns (metal_atom_id, metal_z, formal_oxidation_state_est) if a TM is bonded to >= 4 C#N ligands
    let tm = g.atoms.iter().find(|a| is_transition_metal_z(a.atomic_num))?;
    let mut cn_count = 0usize;
    for b in &g.bonds {
        let other = if b.from == tm.id {
            b.to
        } else if b.to == tm.id {
            b.from
        } else {
            continue;
        };
        let Some(c_atom) = g.atoms.iter().find(|a| a.id == other && a.atomic_num == 6) else {
            continue;
        };
        let has_triple_n = g.bonds.iter().any(|nb| {
            nb.order == 3
                && (nb.from == c_atom.id || nb.to == c_atom.id)
                && g.atoms.iter().any(|na| {
                    na.id == (if nb.from == c_atom.id { nb.to } else { nb.from })
                        && na.atomic_num == 7
                })
        });
        if has_triple_n {
            cn_count += 1;
        }
    }
    if cn_count >= 4 {
        // Formal OS of metal in [M(CN)_n]^q: each CN is -1, so OS(M) = q_complex + n
        // Count alkali counterions (charge +1 each) to find q_complex = -(counterion_charge) + total_net_charge
        let net_q: i32 = g.atoms.iter().map(|a| a.formal_charge as i32).sum();
        let counter_q: i32 = g
            .atoms
            .iter()
            .filter(|a| matches!(a.atomic_num, 3 | 11 | 19 | 37 | 55) && a.formal_charge > 0)
            .map(|a| a.formal_charge as i32)
            .sum();
        let complex_q = net_q - counter_q;
        let os_m = complex_q + (cn_count as i32);
        Some((tm.id, tm.atomic_num, os_m))
    } else {
        None
    }
}

pub(crate) fn is_high_os_oxo_metallate(g: &ChemGraph, ox_map: &HashMap<u32, i32>) -> Option<(u32, u8, i32)> {
    let tm = g.atoms.iter().find(|a| is_transition_metal_z(a.atomic_num))?;
    let os_m = ox_map.get(&tm.id).copied().unwrap_or(0);
    let oxo_count = g
        .bonds
        .iter()
        .filter(|b| {
            let other = if b.from == tm.id {
                b.to
            } else if b.to == tm.id {
                b.from
            } else {
                return false;
            };
            g.atoms
                .iter()
                .any(|a| a.id == other && a.atomic_num == 8 && a.implicit_h == 0)
        })
        .count();
    if os_m >= 6 && oxo_count >= 3 {
        Some((tm.id, tm.atomic_num, os_m))
    } else {
        None
    }
}

pub(crate) fn is_strong_dehydrating_oxyacid(g: &ChemGraph, prof: &crate::reactivity::SpeciesReactivityProfile) -> bool {
    if prof.pka_acid.map(|p| p > -1.5).unwrap_or(true) {
        return false;
    }
    let oh_count = g
        .atoms
        .iter()
        .filter(|a| {
            a.atomic_num == 8
                && (a.implicit_h >= 1
                    || g.bonds.iter().any(|b| {
                        let other = if b.from == a.id {
                            b.to
                        } else if b.to == a.id {
                            b.from
                        } else {
                            return false;
                        };
                        g.atoms.iter().any(|h| h.id == other && h.atomic_num == 1)
                    }))
        })
        .count();
    let oxo_count = g
        .bonds
        .iter()
        .filter(|b| b.order >= 2)
        .filter(|b| {
            g.atoms.iter().any(|a| (a.id == b.from || a.id == b.to) && a.atomic_num == 8)
        })
        .count();
    oh_count >= 2 && oxo_count >= 2
}

/// Verify element-set closure (every element in products exists in reactants) and per-product charge neutrality
/// for multi-stoichiometric redox/dehydration reactions where reactant coefficients are > 1.
pub(crate) fn check_element_set_and_neutrality(reactants: &[&ChemGraph], products: &[ChemGraph]) -> bool {
    let mut r_elems: HashSet<u8> = HashSet::new();
    for g in reactants {
        for a in &g.atoms {
            if a.atomic_num > 0 {
                r_elems.insert(a.atomic_num);
            }
            if a.implicit_h > 0 {
                r_elems.insert(1);
            }
        }
    }
    let mut r_total_q: i32 = 0;
    for g in reactants {
        r_total_q += g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>();
    }
    for g in products {
        for a in &g.atoms {
            if a.atomic_num > 0 && !r_elems.contains(&a.atomic_num) {
                return false;
            }
            if a.implicit_h > 0 && !r_elems.contains(&1) {
                return false;
            }
        }
        if r_total_q == 0 {
            let pq: i32 = g.atoms.iter().map(|a| a.formal_charge as i32).sum();
            if pq != 0 {
                return false;
            }
        }
    }
    true
}
