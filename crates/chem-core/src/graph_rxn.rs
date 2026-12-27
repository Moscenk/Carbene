//! Pure-Rust generic graph reaction candidate generator (`graph_rxn.rs`).
//!
//! Operates directly on `ChemGraph` electronic/topological descriptors without
//! formula lookup tables:
//! 1. **Proton transfer (`proton_transfer`)**: implicit or explicit H-donor ->
//!    lone-pair basic acceptor sites, gated by ΔpKa and strict element/charge conservation.
//! 2. **Lewis acid-base coordination (`lewis_adduct`)**: lone-pair donor (N/O/P/S) ->
//!    electron-deficient B/Al/Be, carbocation, or hypervalent p-block Lewis acid (e.g. AsF5/PF5).
//! 3. **Nucleophilic π-addition (`nucleophilic_addition`)**: lone-pair donor -> polarized
//!    C=O / C=N / C≡N electrophilic carbon, with automatic prototropic neutralization when
//!    the nucleophile carries a transferable proton.
//!
//! Shared identically by Desktop (native Tauri command) and Web/Node (`chem-core-wasm`).

use std::collections::{BTreeMap, HashMap, HashSet};
use serde::{Deserialize, Serialize};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::fukui_enum::split_connected_components;
use crate::graph::{BondEdge, BondStereo, ChemGraph};
use crate::reactivity::{estimate_kinetic_barrier_bep, profile_species};
use crate::smiles::to_canonical_smiles;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphRxnRequest {
    pub reactants: Vec<ChemGraph>,
    #[serde(default = "default_temp_k")]
    pub temp_k: f64,
    #[serde(default = "default_solvent")]
    pub solvent: String,
    #[serde(default = "default_max_candidates")]
    pub max_candidates: usize,
}

fn default_temp_k() -> f64 {
    298.15
}
fn default_solvent() -> String {
    "water".to_string()
}
fn default_max_candidates() -> usize {
    8
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphRxnCandidate {
    /// `"proton_transfer"` | `"lewis_adduct"` | `"nucleophilic_addition"`
    pub kind: String,
    pub label: String,
    pub reactant_indices: [usize; 2],
    pub product_graph: ChemGraph,
    pub product_graphs: Vec<ChemGraph>,
    pub product_formulas: Vec<String>,
    pub product_smiles: Vec<String>,
    pub delta_g_kj_mol: Option<f64>,
    pub delta_g_dagger_kj_mol: Option<f64>,
    /// `"instantaneous"` | `"room_temp_feasible"` | `"needs_heating_or_catalyst"` | `"kinetically_blocked"`
    pub kinetic: Option<String>,
}

fn merge_pair_with_maps(g0: &ChemGraph, g1: &ChemGraph) -> (ChemGraph, HashMap<u32, u32>, HashMap<u32, u32>) {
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

fn check_element_and_charge_conservation(reactants: &[&ChemGraph], products: &[ChemGraph]) -> bool {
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

fn typical_bde_kj(z1: u8, z2: u8, order: u8) -> f64 {
    let (a, b) = if z1 <= z2 { (z1, z2) } else { (z2, z1) };
    match (a, b, order) {
        (1, 6, 1) => 413.0,
        (1, 7, 1) => 391.0,
        (1, 8, 1) => 463.0,
        (1, 9, 1) => 565.0,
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
        (6, 16, 1) => 272.0,
        (6, 16, 2) => 535.0,
        (5, 7, 1) => 389.0,
        (5, 8, 1) => 515.0,
        (7, 13, 1) => 340.0,
        (8, 13, 1) => 420.0,
        (8, 33, 1) => 330.0,
        (7, 33, 1) => 290.0,
        _ => match order {
            1 => 310.0,
            2 => 580.0,
            _ => 800.0,
        },
    }
}

fn total_bond_energy_kj(g: &ChemGraph) -> f64 {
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

fn has_alkali_or_alkaline_earth(g: &ChemGraph) -> bool {
    g.atoms
        .iter()
        .any(|a| matches!(a.atomic_num, 3 | 11 | 12 | 19 | 20 | 37 | 38 | 55 | 56))
}

fn has_metal_atom(g: &ChemGraph) -> bool {
    g.atoms.iter().any(|a| {
        matches!(
            a.atomic_num,
            3 | 4 | 11..=13 | 19..=31 | 37..=50 | 55..=84 | 87..=118
        )
    })
}

fn bond_degree(g: &ChemGraph, atom_id: u32) -> usize {
    g.bonds
        .iter()
        .filter(|b| b.from == atom_id || b.to == atom_id)
        .count()
}

fn bond_order_sum(g: &ChemGraph, atom_id: u32) -> u8 {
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

/// Generate conservation-verified, thermodynamically and kinetically ranked generic
/// graph reaction candidates directly in pure Rust.
pub fn generate_generic_graph_reactions(req: &GraphRxnRequest) -> Vec<GraphRxnCandidate> {
    let reactants = &req.reactants;
    if reactants.len() < 2 {
        return Vec::new();
    }
    let temp_k = req.temp_k.clamp(100.0, 2000.0);
    let max_out = req.max_candidates.clamp(1, 24);
    let solvent_lower = req.solvent.trim().to_ascii_lowercase();
    let is_nonpolar = matches!(solvent_lower.as_str(), "toluene" | "ccl4" | "dcm" | "hexane");

    let profiles: Vec<_> = reactants.iter().map(profile_species).collect();

    let mut out: Vec<GraphRxnCandidate> = Vec::new();
    let mut seen_keys: HashSet<String> = HashSet::new();

    for i in 0..reactants.len() {
        for j in 0..reactants.len() {
            if i == j {
                continue;
            }
            let donor_g = &reactants[i];
            let acceptor_g = &reactants[j];
            let donor_prof = &profiles[i];
            let acc_prof = &profiles[j];

            // --- Channel A: Brønsted proton transfer ---
            // 严格要求双边 pKa 均已识别且 ΔpKa = pKa(BH+) - pKa(HA) >= 1.5，避免对弱碱/芳香氮/酯氧产生假阳性质子化
            if !is_nonpolar && !has_metal_atom(donor_g) && !has_metal_atom(acceptor_g) {
                let pka_allows = match (donor_prof.pka_acid, acc_prof.pka_conj_acid) {
                    (Some(pka_ha), Some(pka_bh)) => (pka_bh - pka_ha) >= 1.5,
                    _ => false,
                };
                if pka_allows {
                    let basic_sites: Vec<_> = acc_prof
                        .donor_sites
                        .iter()
                        .filter(|s| matches!(s.atomic_num, 7 | 8 | 15 | 16))
                        .collect();

                    for acc_site in &basic_sites {
                        for donor_atom in &donor_g.atoms {
                            if !matches!(donor_atom.atomic_num, 7 | 8 | 15 | 16 | 17 | 35 | 53) {
                                continue;
                            }
                            let explicit_h_bond = donor_g.bonds.iter().find(|b| {
                                if b.order != 1 {
                                    return false;
                                }
                                let other_id = if b.from == donor_atom.id {
                                    b.to
                                } else if b.to == donor_atom.id {
                                    b.from
                                } else {
                                    return false;
                                };
                                donor_g
                                    .atoms
                                    .iter()
                                    .any(|a| a.id == other_id && a.atomic_num == 1)
                            });
                            let has_implicit_h = donor_atom.implicit_h > 0;
                            if !has_implicit_h && explicit_h_bond.is_none() {
                                continue;
                            }

                            let has_acidic_hint =
                                donor_prof.pka_acid.map(|p| p <= 12.0).unwrap_or(false);
                            let is_halide_acid = matches!(donor_atom.atomic_num, 17 | 35 | 53);
                            let bonded_to_ewg = donor_g.bonds.iter().any(|b| {
                                let other_id = if b.from == donor_atom.id {
                                    b.to
                                } else if b.to == donor_atom.id {
                                    b.from
                                } else {
                                    return false;
                                };
                                donor_g.atoms.iter().any(|a| {
                                    a.id == other_id
                                        && matches!(a.atomic_num, 8 | 9 | 17 | 35 | 53)
                                })
                            });
                            if !has_acidic_hint && !is_halide_acid && !bonded_to_ewg {
                                continue;
                            }

                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&d_id), Some(&acc_id)) =
                                (map0.get(&donor_atom.id), map1.get(&acc_site.atom_id))
                            else {
                                continue;
                            };

                            if has_implicit_h {
                                if let Some(da) = product.atoms.iter_mut().find(|a| a.id == d_id) {
                                    da.implicit_h = da.implicit_h.saturating_sub(1);
                                    da.formal_charge = da.formal_charge.saturating_sub(1);
                                }
                                if let Some(aa) = product.atoms.iter_mut().find(|a| a.id == acc_id) {
                                    aa.implicit_h = aa.implicit_h.saturating_add(1);
                                    aa.formal_charge = aa.formal_charge.saturating_add(1);
                                }
                            } else if let Some(ehb) = explicit_h_bond {
                                let h_orig = if ehb.from == donor_atom.id {
                                    ehb.to
                                } else {
                                    ehb.from
                                };
                                let Some(&h_new) = map0.get(&h_orig) else {
                                    continue;
                                };
                                let Some(tb) = product.bonds.iter_mut().find(|b| {
                                    (b.from == d_id && b.to == h_new)
                                        || (b.to == d_id && b.from == h_new)
                                }) else {
                                    continue;
                                };
                                tb.from = acc_id;
                                tb.to = h_new;
                                if let Some(da) = product.atoms.iter_mut().find(|a| a.id == d_id) {
                                    da.formal_charge = da.formal_charge.saturating_sub(1);
                                }
                                if let Some(aa) = product.atoms.iter_mut().find(|a| a.id == acc_id) {
                                    aa.formal_charge = aa.formal_charge.saturating_add(1);
                                }
                            }

                            refresh_l1_overlays(&mut product);
                            let mut components = split_connected_components(&product);
                            for c in &mut components {
                                refresh_l1_overlays(c);
                            }
                            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                                continue;
                            }

                            let mut smiles_list: Vec<String> =
                                components.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("pt:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }

                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            let delta_g = match (donor_prof.pka_acid, acc_prof.pka_conj_acid) {
                                (Some(pka_ha), Some(pka_bh)) => {
                                    let dg_raw = -5.708 * (pka_bh - pka_ha) * (temp_k / 298.15);
                                    Some((dg_raw * 10.0).round() / 10.0)
                                }
                                _ => {
                                    let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                                    let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                                    let solv_stab = if solvent_lower == "water" || solvent_lower == "protic_alcohol" {
                                        -32.0
                                    } else {
                                        0.0
                                    };
                                    Some((((e_r - e_p) + solv_stab) * 10.0).round() / 10.0)
                                }
                            };
                            let kin = delta_g
                                .map(|dg| estimate_kinetic_barrier_bep("acid_base", dg, temp_k));

                            out.push(GraphRxnCandidate {
                                kind: "proton_transfer".to_string(),
                                label: format!(
                                    "质子转移（{} → {}）",
                                    donor_g.id, acceptor_g.id
                                ),
                                reactant_indices: [i, j],
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: delta_g,
                                delta_g_dagger_kj_mol: kin.as_ref().map(|k| k.delta_g_dagger_kj_mol),
                                kinetic: kin.map(|k| k.kinetic_verdict),
                            });
                        }
                    }
                }
            }

            // --- Channel B: Lewis acid-base coordination adduct ---
            if !has_alkali_or_alkaline_earth(donor_g) && !has_alkali_or_alkaline_earth(acceptor_g) {
                let lewis_acceptors: Vec<u32> = acceptor_g
                    .atoms
                    .iter()
                    .filter(|a| {
                        let bos = bond_order_sum(acceptor_g, a.id);
                        let deg = bond_degree(acceptor_g, a.id);
                        (matches!(a.atomic_num, 4 | 5 | 13) && bos == 3 && a.formal_charge == 0)
                            || (a.atomic_num == 6 && bos == 3 && a.formal_charge == 1)
                            || (matches!(a.atomic_num, 15 | 33 | 51)
                                && bos == 5
                                && deg == 5
                                && a.formal_charge == 0)
                    })
                    .map(|a| a.id)
                    .collect();

                if !lewis_acceptors.is_empty() {
                    let donor_sites: Vec<_> = donor_prof
                        .donor_sites
                        .iter()
                        .filter(|s| matches!(s.atomic_num, 7 | 8 | 15 | 16))
                        .collect();

                    for d_site in &donor_sites {
                        for &la_id in &lewis_acceptors {
                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&d_id), Some(&a_id)) =
                                (map0.get(&d_site.atom_id), map1.get(&la_id))
                            else {
                                continue;
                            };
                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: d_id,
                                to: a_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            if let Some(da) = product.atoms.iter_mut().find(|a| a.id == d_id) {
                                da.formal_charge = da.formal_charge.saturating_add(1);
                            }
                            if let Some(aa) = product.atoms.iter_mut().find(|a| a.id == a_id) {
                                aa.formal_charge = aa.formal_charge.saturating_sub(1);
                            }

                            refresh_l1_overlays(&mut product);
                            let mut components = split_connected_components(&product);
                            for c in &mut components {
                                refresh_l1_overlays(c);
                            }
                            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                                continue;
                            }

                            let mut smiles_list: Vec<String> =
                                components.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("la:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }
                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            // Dative bond formation ΔG ≈ -45 to -75 kJ/mol + entropy penalty TΔS (~+42 kJ/mol @ 298K)
                            let d_z = d_site.atomic_num;
                            let a_z = acceptor_g
                                .atoms
                                .iter()
                                .find(|a| a.id == la_id)
                                .map(|a| a.atomic_num)
                                .unwrap_or(5);
                            let dative_dh = -(typical_bde_kj(d_z, a_z, 1) * 0.28).clamp(55.0, 120.0);
                            let t_ds = 0.14 * temp_k;
                            let delta_g = ((dative_dh + t_ds) * 10.0).round() / 10.0;
                            let kin = estimate_kinetic_barrier_bep("addition", delta_g, temp_k);

                            out.push(GraphRxnCandidate {
                                kind: "lewis_adduct".to_string(),
                                label: format!(
                                    "路易斯酸碱配位加合（{} → {}）",
                                    donor_g.id, acceptor_g.id
                                ),
                                reactant_indices: [i, j],
                                product_graph: product,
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

            // --- Channel C: Nucleophilic addition to polarized C=O / C=N / C≡N ---
            if !has_alkali_or_alkaline_earth(donor_g) && !has_alkali_or_alkaline_earth(acceptor_g) {
                let polar_pi_bonds: Vec<(u32, u32, u8)> = acceptor_g
                    .bonds
                    .iter()
                    .filter(|b| b.order >= 2)
                    .filter_map(|b| {
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        if a1.atomic_num == 6 && matches!(a2.atomic_num, 7 | 8 | 16) {
                            Some((a1.id, a2.id, b.order))
                        } else if a2.atomic_num == 6 && matches!(a1.atomic_num, 7 | 8 | 16) {
                            Some((a2.id, a1.id, b.order))
                        } else {
                            None
                        }
                    })
                    .collect();

                if !polar_pi_bonds.is_empty() {
                    let nuc_sites: Vec<_> = donor_prof
                        .donor_sites
                        .iter()
                        .filter(|s| matches!(s.atomic_num, 7 | 8 | 15 | 16))
                        .collect();

                    for n_site in &nuc_sites {
                        for &(c_orig, het_orig, _ord) in &polar_pi_bonds {
                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&nu_id), Some(&c_id), Some(&het_id)) = (
                                map0.get(&n_site.atom_id),
                                map1.get(&c_orig),
                                map1.get(&het_orig),
                            ) else {
                                continue;
                            };

                            // Reduce π bond order by 1
                            if let Some(pi_b) = product.bonds.iter_mut().find(|b| {
                                (b.from == c_id && b.to == het_id)
                                    || (b.from == het_id && b.to == c_id)
                            }) {
                                if pi_b.order < 2 {
                                    continue;
                                }
                                pi_b.order -= 1;
                            } else {
                                continue;
                            }

                            // Form Nu-C σ bond
                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: nu_id,
                                to: c_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });

                            // Prototropic neutralization if Nu has an implicit H
                            let nu_has_imp_h = product
                                .atoms
                                .iter()
                                .find(|a| a.id == nu_id)
                                .map(|a| a.implicit_h > 0)
                                .unwrap_or(false);
                            if nu_has_imp_h {
                                if let Some(na) = product.atoms.iter_mut().find(|a| a.id == nu_id) {
                                    na.implicit_h = na.implicit_h.saturating_sub(1);
                                }
                                if let Some(ha) = product.atoms.iter_mut().find(|a| a.id == het_id) {
                                    ha.implicit_h = ha.implicit_h.saturating_add(1);
                                }
                            } else {
                                if let Some(na) = product.atoms.iter_mut().find(|a| a.id == nu_id) {
                                    na.formal_charge = na.formal_charge.saturating_add(1);
                                }
                                if let Some(ha) = product.atoms.iter_mut().find(|a| a.id == het_id) {
                                    ha.formal_charge = ha.formal_charge.saturating_sub(1);
                                }
                            }

                            refresh_l1_overlays(&mut product);
                            let mut components = split_connected_components(&product);
                            for c in &mut components {
                                refresh_l1_overlays(c);
                            }
                            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                                continue;
                            }

                            let mut smiles_list: Vec<String> =
                                components.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("na:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }
                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                            let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                            let charge_pen = if nu_has_imp_h { 0.0 } else { 38.0 };
                            let t_ds = 0.13 * temp_k;
                            let delta_g = (((e_r - e_p) + charge_pen + t_ds) * 10.0).round() / 10.0;
                            let kin = estimate_kinetic_barrier_bep("addition", delta_g, temp_k);

                            out.push(GraphRxnCandidate {
                                kind: "nucleophilic_addition".to_string(),
                                label: format!(
                                    "亲核加成（{} → {}）",
                                    donor_g.id, acceptor_g.id
                                ),
                                reactant_indices: [i, j],
                                product_graph: product,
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
        }
    }

    out.sort_by(|a, b| {
        let ga = a.delta_g_kj_mol.unwrap_or(1e9);
        let gb = b.delta_g_kj_mol.unwrap_or(1e9);
        ga.partial_cmp(&gb).unwrap_or(std::cmp::Ordering::Equal)
    });
    out.truncate(max_out);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    fn mk(id: &str, smi: &str) -> ChemGraph {
        let mut g = parse_smiles(smi, id).expect("valid smiles");
        g.perceive_implicit_h_and_lone_pairs();
        refresh_l1_overlays(&mut g);
        g
    }

    #[test]
    fn test_proton_transfer_hcl_nh3() {
        let req = GraphRxnRequest {
            reactants: vec![mk("hcl", "Cl"), mk("nh3", "N")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(!cands.is_empty(), "HCl + NH3 should yield proton transfer candidate");
        let c = &cands[0];
        assert_eq!(c.kind, "proton_transfer");
        assert_eq!(c.product_graphs.len(), 2);
        assert!(c.delta_g_kj_mol.unwrap_or(0.0) < 0.0);
    }

    #[test]
    fn test_lewis_adduct_bf3_nh3() {
        let req = GraphRxnRequest {
            reactants: vec![mk("bf3", "FB(F)F"), mk("nh3", "N")],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "lewis_adduct" && c.product_graphs.len() == 1),
            "BF3 + NH3 should form a single Lewis adduct"
        );
    }

    #[test]
    fn test_nucleophilic_addition_ch2o_nh3() {
        let req = GraphRxnRequest {
            reactants: vec![mk("hcho", "C=O"), mk("nh3", "N")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands
                .iter()
                .any(|c| c.kind == "nucleophilic_addition" && c.product_graphs.len() == 1),
            "HCHO + NH3 should form hemiaminal addition adduct"
        );
    }
}
