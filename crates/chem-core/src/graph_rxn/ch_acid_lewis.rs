#![allow(unused_variables, unused_imports, unused_assignments, clippy::all)]
//! Channels A (Brønsted proton transfer) & B (Lewis acid-base coordination).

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
use crate::speciation::SpeciationReport;

use super::helpers::*;
use super::{GraphRxnCandidate, PairCtx};


pub(crate) fn run(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let reactants = ctx.reactants;
    let speciation = ctx.speciation;
    let temp_k = ctx.temp_k;
    let is_nonpolar = ctx.is_nonpolar;
    let profiles = ctx.profiles;
    let aromatic_sets = ctx.aromatic_sets;
    let ox_state_maps = ctx.ox_state_maps;
    let strong_acid_indices = ctx.strong_acid_indices;
    let i = ctx.i;
    let j = ctx.j;
    let donor_g = ctx.donor_g;
    let acceptor_g = ctx.acceptor_g;
    let donor_prof = ctx.donor_prof;
    let acc_prof = ctx.acc_prof;
    let acc_arom = ctx.acc_arom;
    let donor_arom = ctx.donor_arom;
    let orig_pair_sig = ctx.orig_pair_sig;

            // --- Channel A: Brønsted proton transfer (supports alkali spectator salts + strong acid/amine ion-pair salts in DCM/aprotic media) ---
            let pka_gap_opt = match (donor_prof.pka_acid, acc_prof.pka_conj_acid) {
                (Some(pka_ha), Some(pka_bh)) => Some(pka_bh - pka_ha),
                _ => None,
            };
            let is_strong_acid_base_salt = pka_gap_opt.map(|gap| gap >= 10.0).unwrap_or(false)
                && donor_g.atoms.iter().any(|a| matches!(a.atomic_num, 17 | 35 | 53) || a.atomic_num == 8)
                && acceptor_g.atoms.iter().any(|a| a.atomic_num == 7);
            if (!is_nonpolar || is_strong_acid_base_salt)
                && !has_non_spectator_metal(donor_g)
                && !has_non_spectator_metal(acceptor_g)
            {
                let pka_allows = pka_gap_opt.map(|gap| gap >= 1.5).unwrap_or(false);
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
                            if smiles_list.join("+") == orig_pair_sig {
                                continue;
                            }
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
                                _ => None,
                            };
                            let kin = delta_g
                                .map(|dg| estimate_kinetic_barrier_bep("acid_base", dg, temp_k));

                            out.push(GraphRxnCandidate {
                                kind: "proton_transfer".to_string(),
                                label: format!("质子转移（{} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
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
            if !has_alkali_or_alkaline_earth(donor_g)
                && !has_alkali_or_alkaline_earth(acceptor_g)
                && !donor_prof.is_dioxygen
                && !acc_prof.is_dioxygen
                && !donor_prof.is_radical
                && !acc_prof.is_radical
            {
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
                            // Channel B-Solvolysis: 含质子给体 (O-H / N-H / S-H) + 可水解主族卤化物 (Cl/Br/I, 非 BF3)
                            let donor_atom_opt = donor_g.atoms.iter().find(|a| a.id == d_site.atom_id);
                            let d_has_protic_h = donor_atom_opt
                                .map(|da| {
                                    matches!(da.atomic_num, 7 | 8 | 16)
                                        && (da.implicit_h > 0
                                            || donor_g.bonds.iter().any(|b| {
                                                let o = if b.from == da.id { b.to } else if b.to == da.id { b.from } else { return false };
                                                donor_g.atoms.iter().any(|x| x.id == o && x.atomic_num == 1)
                                            }))
                                })
                                .unwrap_or(false);
                            let acceptor_a_z = acceptor_g
                                .atoms
                                .iter()
                                .find(|a| a.id == la_id)
                                .map(|a| a.atomic_num)
                                .unwrap_or(0);
                            let hydrolysable_hal_bond = if d_has_protic_h
                                && temp_k >= 220.0
                                && matches!(acceptor_a_z, 5 | 13 | 14 | 15 | 16 | 22)
                                // AlCl3 forms stable Lewis adducts with NH3/amines/phenols at mild T;
                                // restrict Al halide solvolysis to water or high-T oxygen donors.
                                && (acceptor_a_z != 13 || (d_site.atomic_num == 8 && (is_water_graph(donor_g) || temp_k >= 500.0)))
                            {
                                acceptor_g.bonds.iter().find_map(|b| {
                                    if b.order != 1 {
                                        return None;
                                    }
                                    let other = if b.from == la_id { b.to } else if b.to == la_id { b.from } else { return None };
                                    let oa = acceptor_g.atoms.iter().find(|x| x.id == other)?;
                                    if matches!(oa.atomic_num, 17 | 35 | 53) {
                                        Some((oa.id, oa.atomic_num))
                                    } else {
                                        None
                                    }
                                })
                            } else {
                                None
                            };

                            if let Some((hal_orig_id, hal_z)) = hydrolysable_hal_bond {
                                let (mut solv_prod, map0, map1) =
                                    merge_pair_with_maps(donor_g, acceptor_g);
                                if let (Some(&d_id), Some(&a_id), Some(&h_id)) = (
                                    map0.get(&d_site.atom_id),
                                    map1.get(&la_id),
                                    map1.get(&hal_orig_id),
                                ) {
                                    solv_prod.bonds.retain(|b| {
                                        !((b.from == a_id && b.to == h_id)
                                            || (b.to == a_id && b.from == h_id))
                                    });
                                    let mut transferred_explicit_h = false;
                                    if let Some(da) = solv_prod.atoms.iter_mut().find(|a| a.id == d_id) {
                                        if da.implicit_h > 0 {
                                            da.implicit_h = da.implicit_h.saturating_sub(1);
                                        } else if let Some(ehb) = solv_prod.bonds.iter_mut().find(|b| {
                                            let o = if b.from == d_id { b.to } else if b.to == d_id { b.from } else { return false };
                                            solv_prod.atoms.iter().any(|x| x.id == o && x.atomic_num == 1)
                                        }) {
                                            let h_atom_id = if ehb.from == d_id { ehb.to } else { ehb.from };
                                            ehb.from = h_id;
                                            ehb.to = h_atom_id;
                                            transferred_explicit_h = true;
                                        }
                                    }
                                    if !transferred_explicit_h {
                                        if let Some(ha) = solv_prod.atoms.iter_mut().find(|a| a.id == h_id) {
                                            ha.implicit_h = ha.implicit_h.saturating_add(1);
                                        }
                                    }
                                    let next_bid =
                                        solv_prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                                    solv_prod.bonds.push(BondEdge {
                                        id: next_bid,
                                        from: d_id,
                                        to: a_id,
                                        order: 1,
                                        stereo: BondStereo::None,
                                    });
                                    refresh_l1_overlays(&mut solv_prod);
                                    let mut comps = split_connected_components(&solv_prod);
                                    for c in &mut comps {
                                        refresh_l1_overlays(c);
                                    }
                                    if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                        let mut smiles_list: Vec<String> =
                                            comps.iter().map(to_canonical_smiles).collect();
                                        smiles_list.sort();
                                        let dedup_key = format!("solv:{}", smiles_list.join("+"));
                                        if seen_keys.insert(dedup_key) {
                                            let formulas: Vec<String> =
                                                comps.iter().map(|c| compute_summary(c).formula).collect();
                                            let hx_sym = element_by_num(hal_z).symbol;
                                            let e_sym = element_by_num(acceptor_a_z).symbol;
                                            let rxn_verb = if acceptor_a_z == 13 {
                                                "铝卤化物水解/醇解脱卤化氢"
                                            } else if acceptor_a_z == 6 {
                                                "酰卤酯化/酰胺化"
                                            } else {
                                                "质子醇解/氨解并脱卤化氢"
                                            };
                                            out.push(GraphRxnCandidate {
                                                kind: "solvolysis_halide_elimination".to_string(),
                                                label: format!(
                                                    "{}（{} + {} → {} + H{}↑）",
                                                    rxn_verb,
                                                    compute_summary(donor_g).formula,
                                                    compute_summary(acceptor_g).formula,
                                                    if acceptor_a_z == 6 { "酯/酰胺" } else { "E–X 取代产物" },
                                                    hx_sym
                                                ),
                                                reactant_indices: [i, j],
                                                catalyst_indices: Vec::new(),
                                                hazard_warning: Some(format!(
                                                    "放热释放强腐蚀性 H{}↑ 气体；若 {} 过量且底物为仲/叔醇或烯丙醇，会继续发生 C–O 裂解脱氧卤代或脱水消除。",
                                                    hx_sym, e_sym
                                                )),
                                                product_graph: solv_prod,
                                                product_graphs: comps,
                                                product_formulas: formulas,
                                                product_smiles: smiles_list,
                                                delta_g_kj_mol: Some(-72.0),
                                                delta_g_dagger_kj_mol: Some(26.0),
                                                kinetic: Some("room_temp_feasible".to_string()),
                                            });
                                        }
                                    }
                                    continue;
                                }
                            }

                            // π-stabilized boronic acids RB(OH)2 / boronate esters RB(OR)2 / Bpin (B bonded to >=2 O/N donors)
                            // do NOT spontaneously form irreversible Lewis adducts with neutral organic substrates.
                            let la_z_pre = acceptor_g
                                .atoms
                                .iter()
                                .find(|a| a.id == la_id)
                                .map(|a| a.atomic_num)
                                .unwrap_or(0);
                            let donor_net_q: i32 = donor_g
                                .atoms
                                .iter()
                                .map(|a| a.formal_charge as i32)
                                .sum();
                            if la_z_pre == 5 {
                                let b_has_hal = acceptor_g.bonds.iter().any(|b| {
                                    (b.from == la_id || b.to == la_id) && {
                                        let o = if b.from == la_id { b.to } else { b.from };
                                        acceptor_g.atoms.iter().any(|a| a.id == o && matches!(a.atomic_num, 9 | 17 | 35 | 53))
                                    }
                                });
                                if !b_has_hal && acceptor_g.atoms.len() > 6 {
                                    continue;
                                }
                                if donor_net_q >= 0 {
                                    let b_pi_donors = acceptor_g
                                        .bonds
                                        .iter()
                                        .filter(|b| b.order == 1 && (b.from == la_id || b.to == la_id))
                                        .filter(|b| {
                                            let o = if b.from == la_id { b.to } else { b.from };
                                            acceptor_g.atoms.iter().any(|a| a.id == o && matches!(a.atomic_num, 7 | 8))
                                        })
                                        .count();
                                    if b_pi_donors >= 2 {
                                        continue;
                                    }
                                }
                            }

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

                            let d_z = d_site.atomic_num;
                            let a_z = acceptor_g
                                .atoms
                                .iter()
                                .find(|a| a.id == la_id)
                                .map(|a| a.atomic_num)
                                .unwrap_or(5);
                            // Steric hindrance penalty for frustrated/bulky Lewis pairs (e.g. DIPEA + DIBAL-H):
                            // bulky tertiary amine (>=2 branched alkyl neighbors on N) + dialkylalane/borane (>=2 C on Al/B)
                            let donor_c_nbs: Vec<u32> = donor_g
                                .bonds
                                .iter()
                                .filter_map(|b| {
                                    let other = if b.from == d_site.atom_id {
                                        b.to
                                    } else if b.to == d_site.atom_id {
                                        b.from
                                    } else {
                                        return None;
                                    };
                                    donor_g
                                        .atoms
                                        .iter()
                                        .find(|a| a.id == other && a.atomic_num == 6)
                                        .map(|a| a.id)
                                })
                                .collect();
                            let bulky_donor = d_z == 7
                                && donor_c_nbs.len() >= 3
                                && donor_c_nbs.iter().filter(|&&cid| bond_degree(donor_g, cid) >= 3).count() >= 2;
                            let bulky_acceptor = matches!(a_z, 5 | 13)
                                && acceptor_g
                                    .bonds
                                    .iter()
                                    .filter(|b| b.from == la_id || b.to == la_id)
                                    .filter(|b| {
                                        let other = if b.from == la_id { b.to } else { b.from };
                                        acceptor_g.atoms.iter().any(|a| a.id == other && a.atomic_num == 6)
                                    })
                                    .count()
                                    >= 2;
                            let steric_penalty = if bulky_donor && bulky_acceptor { 56.0 } else { 0.0 };
                            // Non-coordinating nonpolar solvent dimer dissociation penalty for R2AlH / AlH3 (exists as μ-H bridged dimer in toluene/hexane/neat)
                            let acceptor_is_alane_hydride = a_z == 13
                                && acceptor_g.atoms.iter().any(|a| {
                                    a.id == la_id
                                        && (a.implicit_h > 0
                                            || acceptor_g.bonds.iter().any(|b| {
                                                let other = if b.from == la_id { b.to } else if b.to == la_id { b.from } else { return false };
                                                acceptor_g.atoms.iter().any(|h| h.id == other && h.atomic_num == 1)
                                            }))
                                });
                            let dimer_dissoc_penalty = if acceptor_is_alane_hydride && speciation.dielectric_eps < 6.0 {
                                34.0
                            } else {
                                0.0
                            };
                            // Weak inorganic cage/heteroatom-substituted phosphorus/sulfur donor (e.g. P4S3):
                            // P bonded to >=2 P/S atoms has strongly reduced Lewis basicity vs trialkylphosphines
                            let donor_het_nbs = donor_g
                                .bonds
                                .iter()
                                .filter(|b| b.from == d_site.atom_id || b.to == d_site.atom_id)
                                .filter(|b| {
                                    let other = if b.from == d_site.atom_id { b.to } else { b.from };
                                    donor_g.atoms.iter().any(|a| a.id == other && matches!(a.atomic_num, 8 | 15 | 16 | 17 | 35))
                                })
                                .count();
                            let weak_donor_scale = if matches!(d_z, 15 | 16) && donor_het_nbs >= 2 { 0.62 } else { 1.0 };
                            let dative_dh = -(typical_bde_kj(d_z, a_z, 1) * 0.28 * weak_donor_scale).clamp(32.0, 120.0);
                            let t_ds = 0.14 * temp_k;
                            let delta_g = ((dative_dh + t_ds + steric_penalty + dimer_dissoc_penalty) * 10.0).round() / 10.0;
                            // Pure bond-forming Lewis coordination has no covalent bond cleavage: diffusion/dimer-dissociation controlled barrier
                            let coord_barrier = if dimer_dissoc_penalty > 0.0 {
                                42.0
                            } else {
                                22.0
                            };
                            let kin_verdict = if delta_g > 5.0 {
                                "kinetically_blocked"
                            } else if coord_barrier <= 35.0 {
                                "instantaneous"
                            } else {
                                "room_temp_feasible"
                            };

                            out.push(GraphRxnCandidate {
                                kind: "lewis_adduct".to_string(),
                                label: format!("路易斯酸碱配位加合（{} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(delta_g),
                                delta_g_dagger_kj_mol: Some(coord_barrier),
                                kinetic: Some(kin_verdict.to_string()),
                            });
                        }
                    }
                }
            }

            // --- Channel A2: Charged Cationic Acid (N+/O+/S+ bearing H) -> Base Proton Transfer ---
            if donor_g.atoms.iter().any(|a| matches!(a.atomic_num, 7 | 8 | 16) && a.formal_charge > 0)
                && acceptor_g.atoms.iter().any(|a| {
                    matches!(a.atomic_num, 7 | 8 | 16)
                        && (a.formal_charge < 0 || (a.atomic_num == 7 && a.formal_charge == 0 && !acc_arom.contains(&a.id)))
                })
            {
                let acid_h_atom = donor_g.atoms.iter().find(|a| {
                    matches!(a.atomic_num, 7 | 8 | 16)
                        && a.formal_charge > 0
                        && a.implicit_h >= 1
                });
                let base_atom = acceptor_g.atoms.iter().find(|a| {
                    matches!(a.atomic_num, 7 | 8 | 16) && a.formal_charge < 0
                }).or_else(|| {
                    acceptor_g.atoms.iter().find(|a| {
                        a.atomic_num == 7 && a.formal_charge == 0 && !acc_arom.contains(&a.id) && bond_degree(acceptor_g, a.id) <= 3
                    })
                });
                if let (Some(aa), Some(ba)) = (acid_h_atom, base_atom) {
                    let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                    if let (Some(&da_id), Some(&ba_id)) = (map0.get(&aa.id), map1.get(&ba.id)) {
                        if let Some(da_mut) = prod.atoms.iter_mut().find(|a| a.id == da_id) {
                            da_mut.implicit_h = da_mut.implicit_h.saturating_sub(1);
                            da_mut.formal_charge = da_mut.formal_charge.saturating_sub(1);
                        }
                        if let Some(ba_mut) = prod.atoms.iter_mut().find(|a| a.id == ba_id) {
                            ba_mut.implicit_h = ba_mut.implicit_h.saturating_add(1);
                            ba_mut.formal_charge = ba_mut.formal_charge.saturating_add(1);
                        }
                        refresh_l1_overlays(&mut prod);
                        let mut comps = split_connected_components(&prod);
                        for c in &mut comps {
                            refresh_l1_overlays(c);
                        }
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smis.sort();
                            if seen_keys.insert(format!("pt2:{}", smis.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "proton_transfer".to_string(),
                                    label: format!("阳离子酸碱质子转移（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smis,
                                    delta_g_kj_mol: Some(-45.0),
                                    delta_g_dagger_kj_mol: Some(12.0),
                                    kinetic: Some("instantaneous".to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // --- Channel B2: Non-aromatic Carbocation + Anionic Nucleophile Capture ---
            let donor_net_q_b2: i32 = donor_g.atoms.iter().map(|a| a.formal_charge as i32).sum();
            let acc_net_q_b2: i32 = acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum();
            if donor_net_q_b2 < 0 && acc_net_q_b2 > 0 {
                let carbocat_opt = acceptor_g.atoms.iter().find(|a| {
                    a.atomic_num == 6
                        && a.formal_charge == 1
                        && !acc_arom.contains(&a.id)
                        && bond_degree(acceptor_g, a.id) <= 3
                        && acceptor_g.bonds.iter().filter(|b| b.from == a.id || b.to == a.id).map(|b| b.order).sum::<u8>() <= 3
                });
                let nu_opt = donor_g.atoms.iter().find(|a| {
                    a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 9 | 16 | 17 | 35 | 53)
                });
                if let (Some(c_at), Some(nu_at)) = (carbocat_opt, nu_opt) {
                    let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                    if let (Some(&nu_id), Some(&c_id)) = (map0.get(&nu_at.id), map1.get(&c_at.id)) {
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        prod.bonds.push(BondEdge { id: next_bid, from: c_id, to: nu_id, order: 1, stereo: BondStereo::None });
                        if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == c_id) {
                            ca.formal_charge = ca.formal_charge.saturating_sub(1);
                        }
                        if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nu_id) {
                            na.formal_charge = na.formal_charge.saturating_add(1);
                        }
                        refresh_l1_overlays(&mut prod);
                        let mut comps = split_connected_components(&prod);
                        for c in &mut comps {
                            refresh_l1_overlays(c);
                        }
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smis.sort();
                            if seen_keys.insert(format!("ccap:{}", smis.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "carbocation_capture".to_string(),
                                    label: format!("碳正离子亲核捕获（{} + {}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smis,
                                    delta_g_kj_mol: Some(-85.0),
                                    delta_g_dagger_kj_mol: Some(18.0),
                                    kinetic: Some("instantaneous".to_string()),
                                });
                            }
                        }
                    }
                }
            }

}
