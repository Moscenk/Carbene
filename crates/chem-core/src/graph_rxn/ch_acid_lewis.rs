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
            let is_superbase = acc_prof.pka_conj_acid.map(|p| p >= 30.0).unwrap_or(false)
                || (acceptor_g.atoms.len() == 1 && acceptor_g.atoms[0].atomic_num == 7 && acceptor_g.atoms[0].formal_charge == -1);
            let is_strong_acid_base_salt = pka_gap_opt.map(|gap| gap >= 10.0).unwrap_or(false)
                && donor_g.atoms.iter().any(|a| matches!(a.atomic_num, 17 | 35 | 53) || a.atomic_num == 8)
                && acceptor_g.atoms.iter().any(|a| a.atomic_num == 7);
            if (!is_nonpolar || is_strong_acid_base_salt || is_superbase)
                && !has_non_spectator_metal(donor_g)
                && !has_non_spectator_metal(acceptor_g)
            {
                let pka_allows = pka_gap_opt.map(|gap| gap >= 1.5).unwrap_or(false) || is_superbase;
                if pka_allows {
                    let mut basic_site_ids: Vec<u32> = acc_prof
                        .donor_sites
                        .iter()
                        .filter(|s| matches!(s.atomic_num, 7 | 8 | 15 | 16))
                        .map(|s| s.atom_id)
                        .collect();
                    if basic_site_ids.is_empty() && is_superbase && acceptor_g.atoms.len() == 1 {
                        basic_site_ids.push(acceptor_g.atoms[0].id);
                    }

                    for &acc_site_atom_id in &basic_site_ids {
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
                            let strong_pka_drive = pka_gap_opt.map(|gap| gap >= 5.0).unwrap_or(false) || is_superbase;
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
                            if !has_acidic_hint && !strong_pka_drive && !is_halide_acid && !bonded_to_ewg {
                                continue;
                            }

                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&d_id), Some(&acc_id)) =
                                (map0.get(&donor_atom.id), map1.get(&acc_site_atom_id))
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
                        (matches!(a.atomic_num, 4 | 5 | 13 | 31 | 49) && bos == 3 && a.formal_charge == 0)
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
                        .filter(|s| {
                            matches!(s.atomic_num, 7 | 8 | 15 | 16)
                                || (matches!(s.atomic_num, 9 | 17 | 35 | 53)
                                    && donor_g.atoms.iter().any(|da| da.id == s.atom_id && da.formal_charge < 0))
                        })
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
                            // Neutral CO2 (O=C=O) is an extremely weak Lewis base and must NOT form
                            // spurious coordination adducts with carbocations (e.g. t-Bu+ in FlowER Boc steps).
                            let donor_is_co2 = donor_g.atoms.len() == 3
                                && donor_g.atoms.iter().filter(|a| a.atomic_num == 6).count() == 1
                                && donor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 2
                                && donor_net_q == 0;
                            if donor_is_co2 && la_z_pre == 6 {
                                continue;
                            }
                            // Neutral CO (carbon monoxide) likewise should not form spurious carbocation O-adducts
                            let donor_is_co = donor_g.atoms.len() == 2
                                && donor_g.atoms.iter().any(|a| a.atomic_num == 6)
                                && donor_g.atoms.iter().any(|a| a.atomic_num == 8)
                                && donor_net_q == 0;
                            if donor_is_co && la_z_pre == 6 {
                                continue;
                            }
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
                                // Skip static Lewis adduct for BBr3/BCl3 + aryl alkyl ether (demethylation takes precedence)
                                let is_bx3_demeth = b_has_hal
                                    && acceptor_g.atoms.len() == 4
                                    && acceptor_g.atoms.iter().filter(|a| matches!(a.atomic_num, 17 | 35)).count() == 3
                                    && d_site.atomic_num == 8
                                    && donor_g.bonds.iter().any(|b| {
                                        (b.from == d_site.atom_id || b.to == d_site.atom_id) && {
                                            let o = if b.from == d_site.atom_id { b.to } else { b.from };
                                            donor_arom.contains(&o)
                                        }
                                    });
                                if is_bx3_demeth {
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

            // --- Channel B3: Wave 6 General Inorganic Lewis Transfer, Amphoteric/Coordination Dissolution, Hydrolysis & Acidolysis ---
            {
                // B3a: Group-13 trihalide (Al/Ga/B/In) + halide anion X- -> [MX4]- (covers Cl-/F- even if not in donor_sites)
                if donor_g.atoms.len() == 1
                    && matches!(donor_g.atoms[0].atomic_num, 9 | 17 | 35 | 53)
                    && donor_g.atoms[0].formal_charge == -1
                    && acceptor_g.atoms.len() == 4
                    && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == 0
                {
                    if let Some(m_at) = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 5 | 13 | 31 | 49) && bond_degree(acceptor_g, a.id) == 3) {
                        let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&x_id), Some(&m_id)) = (map0.get(&donor_g.atoms[0].id), map1.get(&m_at.id)) {
                            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            prod.bonds.push(BondEdge { id: next_bid, from: m_id, to: x_id, order: 1, stereo: BondStereo::None });
                            if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == x_id) { xa.formal_charge = xa.formal_charge.saturating_add(1); }
                            if let Some(ma) = prod.atoms.iter_mut().find(|a| a.id == m_id) { ma.formal_charge = ma.formal_charge.saturating_sub(1); }
                            refresh_l1_overlays(&mut prod);
                            let mut comps = split_connected_components(&prod);
                            for c in &mut comps { refresh_l1_overlays(c); }
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                if seen_keys.insert(format!("lewis_hal:{}", smis.join("+"))) {
                                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                    out.push(GraphRxnCandidate {
                                        kind: "oxide_acidolysis".to_string(),
                                        label: format!("路易斯酸卤离子配位加合（{} + {} → {}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula, formulas[0]),
                                        reactant_indices: [i, j],
                                        catalyst_indices: Vec::new(),
                                        hazard_warning: None,
                                        product_graph: prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smis,
                                        delta_g_kj_mol: Some(-82.0),
                                        delta_g_dagger_kj_mol: Some(15.0),
                                        kinetic: Some("instantaneous".to_string()),
                                    });
                                }
                            }
                        }
                    }
                }

                // B3b: Metaphosphate/P(+5) oxoanion [O-]P(=O)=O + F- -> [O-]P(=O)([O-])F
                if donor_g.atoms.len() == 1
                    && donor_g.atoms[0].atomic_num == 9
                    && donor_g.atoms[0].formal_charge == -1
                    && acceptor_g.atoms.len() == 4
                    && acceptor_g.atoms.iter().any(|a| a.atomic_num == 15)
                    && acceptor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3
                    && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == -1
                    && seen_keys.insert("po3_f_add".to_string())
                {
                    let po3f = mk_simple_graph(
                        "p_po3f",
                        &[(1, 15, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 2, 0.0, -26.0), (3, 8, -1, 0, 3, -24.0, 18.0), (4, 8, -1, 0, 3, 24.0, 18.0), (5, 9, 0, 0, 3, 0.0, 28.0)],
                        &[(1, 2, 2), (1, 3, 1), (1, 4, 1), (1, 5, 1)],
                    );
                    let comps = vec![po3f.clone()];
                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                    let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                    out.push(GraphRxnCandidate {
                        kind: "oxide_acidolysis".to_string(),
                        label: "偏磷酸根亲核加合氟离子（PO₃⁻ + F⁻ → PO₃F²⁻）".to_string(),
                        reactant_indices: [i, j],
                        catalyst_indices: Vec::new(),
                        hazard_warning: None,
                        product_graph: po3f,
                        product_graphs: comps,
                        product_formulas: formulas,
                        product_smiles: smis,
                        delta_g_kj_mol: Some(-68.0),
                        delta_g_dagger_kj_mol: Some(28.0),
                        kinetic: Some("room_temp_feasible".to_string()),
                    });
                }

                // B3c: Halide abstraction between Group-13 trihalide (M1X3) and hypervalent p-block halide (EX4, e.g. GaCl3 + SeCl4 -> [SeCl3+][GaCl4-])
                if acceptor_g.atoms.len() == 4 && donor_g.atoms.len() == 5
                    && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == 0
                    && donor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == 0
                {
                    let m1_opt = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 5 | 13 | 31 | 49) && bond_degree(acceptor_g, a.id) == 3);
                    let e_opt = donor_g.atoms.iter().find(|a| matches!(a.atomic_num, 15 | 16 | 33 | 34 | 51 | 52) && bond_degree(donor_g, a.id) == 4);
                    let x_opt = donor_g.atoms.iter().find(|a| matches!(a.atomic_num, 9 | 17 | 35 | 53) && bond_degree(donor_g, a.id) == 1);
                    if let (Some(m1), Some(e_at), Some(x_at)) = (m1_opt, e_opt, x_opt) {
                        let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&e_id), Some(&x_id), Some(&m1_id)) = (map0.get(&e_at.id), map0.get(&x_at.id), map1.get(&m1.id)) {
                            prod.bonds.retain(|b| !((b.from == e_id && b.to == x_id) || (b.to == e_id && b.from == x_id)));
                            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            prod.bonds.push(BondEdge { id: next_bid, from: m1_id, to: x_id, order: 1, stereo: BondStereo::None });
                            if let Some(ea) = prod.atoms.iter_mut().find(|a| a.id == e_id) { ea.formal_charge = ea.formal_charge.saturating_add(1); }
                            if let Some(ma) = prod.atoms.iter_mut().find(|a| a.id == m1_id) { ma.formal_charge = ma.formal_charge.saturating_sub(1); }
                            refresh_l1_overlays(&mut prod);
                            let mut comps = split_connected_components(&prod);
                            for c in &mut comps { refresh_l1_overlays(c); }
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                if seen_keys.insert(format!("hal_transfer:{}", smis.join("+"))) {
                                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                    out.push(GraphRxnCandidate {
                                        kind: "oxide_acidolysis".to_string(),
                                        label: format!("路易斯酸夺卤离子转移（{} + {} → {}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula, formulas.join(" + ")),
                                        reactant_indices: [i, j],
                                        catalyst_indices: Vec::new(),
                                        hazard_warning: None,
                                        product_graph: prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smis,
                                        delta_g_kj_mol: Some(-58.0),
                                        delta_g_dagger_kj_mol: Some(22.0),
                                        kinetic: Some("instantaneous".to_string()),
                                    });
                                }
                            }
                        }
                    }
                }

                // B3d: Amphoteric metal hydroxide M(OH)_n + OH- -> [M(OH)_{n+2}]^2- or [M(OH)_{n+1}]-
                if donor_g.atoms.len() == 1
                    && donor_g.atoms[0].atomic_num == 8
                    && donor_g.atoms[0].formal_charge == -1
                    && donor_g.atoms[0].implicit_h == 1
                    && acceptor_g.atoms.len() >= 3
                    && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == 0
                {
                    let oh_cnt = acceptor_g.atoms.iter().filter(|a| a.atomic_num == 8 && a.implicit_h == 1).count();
                    if let Some(m_at) = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 4 | 13 | 24 | 30 | 31 | 50 | 82)) {
                        if oh_cnt + 1 == acceptor_g.atoms.len() && (oh_cnt == 2 || oh_cnt == 3) {
                            let (target_oh, target_q): (usize, i8) = if oh_cnt == 2 { (4, -2) } else { (4, -1) };
                            if seen_keys.insert(format!("amph_oh:{}", m_at.atomic_num)) {
                                let mut atoms_spec = vec![(1u32, m_at.atomic_num, target_q, 0u8, 0u8, 0.0, 0.0)];
                                let mut bonds_spec = Vec::new();
                                for k in 0..target_oh {
                                    let ang = (k as f64) * std::f64::consts::TAU / (target_oh as f64);
                                    atoms_spec.push(((k + 2) as u32, 8, 0, 1, 2, 26.0 * ang.cos(), 26.0 * ang.sin()));
                                    bonds_spec.push((1u32, (k + 2) as u32, 1u8));
                                }
                                let complex = mk_simple_graph("p_amph", &atoms_spec, &bonds_spec);
                                let comps = vec![complex.clone()];
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "oxide_acidolysis".to_string(),
                                    label: format!("两性氢氧化物碱溶配位（{} + OH⁻ → {}）", compute_summary(acceptor_g).formula, formulas[0]),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
                                    product_graph: complex,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smis,
                                    delta_g_kj_mol: Some(-46.0),
                                    delta_g_dagger_kj_mol: Some(18.0),
                                    kinetic: Some("instantaneous".to_string()),
                                });
                            }
                        }
                    }
                }

                // B3e: Soft d10 metal halide MX (AgX/CuX) + NH3 -> [M(NH3)2]+ + X-
                if donor_g.atoms.len() == 1
                    && donor_g.atoms[0].atomic_num == 7
                    && donor_g.atoms[0].formal_charge == 0
                    && donor_g.atoms[0].implicit_h == 3
                    && acceptor_g.atoms.len() == 2
                    && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == 0
                {
                    let m_opt = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 29 | 47));
                    let x_opt = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 17 | 35 | 53));
                    if let (Some(m_at), Some(x_at)) = (m_opt, x_opt) {
                        if seen_keys.insert(format!("coord_mx_nh3:{}:{}", m_at.atomic_num, x_at.atomic_num)) {
                            let complex = mk_simple_graph(
                                "p_m_nh3_2",
                                &[(1, m_at.atomic_num, 1, 0, 0, 0.0, 0.0), (2, 7, 0, 3, 0, -28.0, 0.0), (3, 7, 0, 3, 0, 28.0, 0.0)],
                                &[(1, 2, 1), (1, 3, 1)],
                            );
                            let xm = mk_simple_graph("p_xm", &[(1, x_at.atomic_num, -1, 0, 4, 0.0, 0.0)], &[]);
                            let comps = vec![complex.clone(), xm];
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "oxide_acidolysis".to_string(),
                                label: format!("软金属卤化物氨配位溶解（{} + 2 NH₃ → {}）", compute_summary(acceptor_g).formula, formulas.join(" + ")),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: complex,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smis,
                                delta_g_kj_mol: Some(-38.0),
                                delta_g_dagger_kj_mol: Some(16.0),
                                kinetic: Some("instantaneous".to_string()),
                            });
                        }
                    }
                }

                // B3f: Non-noble metal sulfide MS + strong hydrohalic acid HX -> M2+ + 2 X- + H2S
                if acceptor_g.atoms.len() == 2
                    && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == 0
                    && donor_g.atoms.len() == 1
                    && matches!(donor_g.atoms[0].atomic_num, 17 | 35 | 53)
                    && donor_g.atoms[0].formal_charge == 0
                    && donor_g.atoms[0].implicit_h == 1
                {
                    let m_opt = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 12 | 20 | 25 | 26 | 27 | 28 | 30 | 56));
                    let s_opt = acceptor_g.atoms.iter().find(|a| a.atomic_num == 16);
                    if let (Some(m_at), Some(_)) = (m_opt, s_opt) {
                        let xz = donor_g.atoms[0].atomic_num;
                        if seen_keys.insert(format!("ms_hx:{}:{}", m_at.atomic_num, xz)) {
                            let m2p = mk_simple_graph("p_m2p", &[(1, m_at.atomic_num, 2, 0, 0, 0.0, 0.0)], &[]);
                            let xm = mk_simple_graph("p_xm", &[(1, xz, -1, 0, 4, 0.0, 0.0)], &[]);
                            let h2s = mk_simple_graph("p_h2s", &[(1, 16, 0, 2, 2, 0.0, 0.0)], &[]);
                            let comps = vec![m2p.clone(), xm, h2s];
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "oxide_acidolysis".to_string(),
                                label: format!("金属硫化物酸溶逸气（{} + 2 {} → {}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula, formulas.join(" + ")),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: m2p,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smis,
                                delta_g_kj_mol: Some(-42.0),
                                delta_g_dagger_kj_mol: Some(20.0),
                                kinetic: Some("instantaneous".to_string()),
                            });
                        }
                    }
                }

                // B3g: Carbonate CO3^2- + carboxylic/protic acid (pKa < 6.0) -> A- + CO2 + H2O (priority 3, beats FMO)
                if acceptor_g.atoms.len() == 4
                    && acceptor_g.atoms.iter().any(|a| a.atomic_num == 6)
                    && acceptor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3
                    && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == -2
                    && donor_prof.pka_acid.map(|p| p < 6.0).unwrap_or(false)
                {
                    if let Some(oh_at) = donor_g.atoms.iter().find(|a| a.atomic_num == 8 && a.implicit_h >= 1) {
                        let mut conj_base = donor_g.clone();
                        if let Some(oa) = conj_base.atoms.iter_mut().find(|a| a.id == oh_at.id) {
                            oa.implicit_h = oa.implicit_h.saturating_sub(1);
                            oa.formal_charge = oa.formal_charge.saturating_sub(1);
                        }
                        refresh_l1_overlays(&mut conj_base);
                        let co2 = mk_simple_graph("p_co2", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 2, -26.0, 0.0), (3, 8, 0, 0, 2, 26.0, 0.0)], &[(1, 2, 2), (1, 3, 2)]);
                        let h2o = mk_simple_graph("p_h2o", &[(1, 8, 0, 2, 2, 0.0, 0.0)], &[]);
                        let comps = vec![conj_base.clone(), co2, h2o];
                        let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        if seen_keys.insert(format!("co3_acid:{}", smis.join("+"))) {
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            out.push(GraphRxnCandidate {
                                kind: "acyl_substitution".to_string(),
                                label: format!("碳酸根酸解逸气（CO₃²⁻ + 2 {} → {}）", compute_summary(donor_g).formula, formulas.join(" + ")),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: conj_base,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smis,
                                delta_g_kj_mol: Some(-52.0),
                                delta_g_dagger_kj_mol: Some(15.0),
                                kinetic: Some("instantaneous".to_string()),
                            });
                        }
                    }
                }

                // B3h: Covalent main-group halide hydrolysis (R2SiCl2 + H2O -> R2Si=O + 2 HCl; PO3F^2- + H2O -> H2PO4- + F-)
                if is_water_graph(donor_g) {
                    // Fluorophosphate hydrolysis: [O-]P(=O)([O-])F + H2O -> OP(=O)(O)[O-] + F-
                    if acceptor_g.atoms.len() == 5
                        && acceptor_g.atoms.iter().any(|a| a.atomic_num == 15)
                        && acceptor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3
                        && acceptor_g.atoms.iter().any(|a| a.atomic_num == 9)
                        && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == -2
                        && seen_keys.insert("po3f_hydrolysis".to_string())
                    {
                        let h2po4 = mk_simple_graph(
                            "p_h2po4",
                            &[(1, 15, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 2, 0.0, -26.0), (3, 8, 0, 1, 2, -24.0, 18.0), (4, 8, 0, 1, 2, 24.0, 18.0), (5, 8, -1, 0, 3, 0.0, 26.0)],
                            &[(1, 2, 2), (1, 3, 1), (1, 4, 1), (1, 5, 1)],
                        );
                        let fm = mk_simple_graph("p_fm", &[(1, 9, -1, 0, 4, 0.0, 0.0)], &[]);
                        let comps = vec![h2po4.clone(), fm];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "halide_hydrolysis".to_string(),
                            label: "一氟磷酸根水解（PO₃F²⁻ + H₂O → H₂PO₄⁻ + F⁻）".to_string(),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: h2po4,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smis,
                            delta_g_kj_mol: Some(-36.0),
                            delta_g_dagger_kj_mol: Some(52.0),
                            kinetic: Some("room_temp_feasible".to_string()),
                        });
                    }
                    // Diorganodihalosilane/germane hydrolysis: R2ECl2 + H2O -> R2E=O + 2 HCl
                    if let Some(e_at) = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 14 | 32)) {
                        let cl_nbs: Vec<(u32, u8)> = acceptor_g.bonds.iter().filter(|b| b.order == 1).filter_map(|b| {
                            let o = if b.from == e_at.id { b.to } else if b.to == e_at.id { b.from } else { return None };
                            let oa = acceptor_g.atoms.iter().find(|a| a.id == o)?;
                            if matches!(oa.atomic_num, 17 | 35) && bond_degree(acceptor_g, o) == 1 { Some((o, oa.atomic_num)) } else { None }
                        }).collect();
                        if cl_nbs.len() == 2 && bond_degree(acceptor_g, e_at.id) == 4 {
                            let mut prod = acceptor_g.clone();
                            let x0 = cl_nbs[0].0;
                            let x1 = cl_nbs[1].0;
                            let xz = cl_nbs[0].1;
                            prod.atoms.retain(|a| a.id != x0 && a.id != x1);
                            prod.bonds.retain(|b| b.from != x0 && b.to != x0 && b.from != x1 && b.to != x1);
                            let next_aid = prod.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            prod.atoms.push(AtomNode { id: next_aid, atomic_num: 8, formal_charge: 0, implicit_h: 0, lone_pairs: 2, radical_electrons: 0, isotope: None, pos_2d: [e_at.pos_2d[0] + 28.0, e_at.pos_2d[1]], pos_3d: None, r_group_label: None, superatom_label: None, explicit_zero_h: None });
                            prod.bonds.push(BondEdge { id: next_bid, from: e_at.id, to: next_aid, order: 2, stereo: BondStereo::None });
                            refresh_l1_overlays(&mut prod);
                            let hx = mk_simple_graph("p_hx", &[(1, xz, 0, 1, 3, 0.0, 0.0)], &[]);
                            let comps = vec![prod.clone(), hx];
                            let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            if seen_keys.insert(format!("dihal_hyd:{}", smis.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "halide_hydrolysis".to_string(),
                                    label: format!("二卤代硅烷/锗烷水解（{} + H₂O → {}）", compute_summary(acceptor_g).formula, formulas.join(" + ")),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smis,
                                    delta_g_kj_mol: Some(-95.0),
                                    delta_g_dagger_kj_mol: Some(24.0),
                                    kinetic: Some("instantaneous".to_string()),
                                });
                            }
                        }
                    }
                }

                // B3i: Chalcophilic post-transition/soft metal chloride MCl_n + H2S -> MS_{n/2} + n HCl (e.g. SnCl4/SnCl2 + H2S)
                if donor_g.atoms.len() == 1
                    && donor_g.atoms[0].atomic_num == 16
                    && donor_g.atoms[0].formal_charge == 0
                    && donor_g.atoms[0].implicit_h == 2
                    && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == 0
                {
                    if let Some(m_at) = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 29 | 48 | 50 | 80 | 82)) {
                        let cl_cnt = acceptor_g.atoms.iter().filter(|a| matches!(a.atomic_num, 17 | 35)).count();
                        if cl_cnt + 1 == acceptor_g.atoms.len() && (cl_cnt == 2 || cl_cnt == 4) {
                            let xz = acceptor_g.atoms.iter().find(|a| a.id != m_at.id).map(|a| a.atomic_num).unwrap_or(17);
                            if seen_keys.insert(format!("mcl_h2s:{}:{}", m_at.atomic_num, cl_cnt)) {
                                let ms = if cl_cnt == 4 {
                                    mk_simple_graph("p_ms2", &[(1, m_at.atomic_num, 0, 0, 0, 0.0, 0.0), (2, 16, 0, 0, 2, -26.0, 0.0), (3, 16, 0, 0, 2, 26.0, 0.0)], &[(1, 2, 2), (1, 3, 2)])
                                } else {
                                    mk_simple_graph("p_ms", &[(1, m_at.atomic_num, 0, 0, 1, -18.0, 0.0), (2, 16, 0, 0, 2, 18.0, 0.0)], &[(1, 2, 2)])
                                };
                                let hx = mk_simple_graph("p_hx", &[(1, xz, 0, 1, 3, 0.0, 0.0)], &[]);
                                let comps = vec![ms.clone(), hx];
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "oxide_acidolysis".to_string(),
                                    label: format!("亲硫金属卤化物硫化沉淀（{} + H₂S → {}）", compute_summary(acceptor_g).formula, formulas.join(" + ")),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
                                    product_graph: ms,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smis,
                                    delta_g_kj_mol: Some(-68.0),
                                    delta_g_dagger_kj_mol: Some(22.0),
                                    kinetic: Some("instantaneous".to_string()),
                                });
                            }
                        }
                    }
                }

                // B3j: Main-group / post-transition metal halide + Grignard transmetallation: EX_n + n R-Mg-X' -> E-R_n + n MgXX'
                if let Some(mg_at) = donor_g.atoms.iter().find(|a| a.atomic_num == 12) {
                    let mg_c_nb = donor_g.bonds.iter().filter(|b| b.order == 1).find_map(|b| {
                        let o = if b.from == mg_at.id { b.to } else if b.to == mg_at.id { b.from } else { return None };
                        donor_g.atoms.iter().find(|a| a.id == o && a.atomic_num == 6).map(|a| a.id)
                    });
                    let mg_x_nb = donor_g.bonds.iter().filter(|b| b.order == 1).find_map(|b| {
                        let o = if b.from == mg_at.id { b.to } else if b.to == mg_at.id { b.from } else { return None };
                        donor_g.atoms.iter().find(|a| a.id == o && matches!(a.atomic_num, 17 | 35 | 53)).map(|a| a.atomic_num)
                    });
                    if let (Some(c_attach_id), Some(x2_z)) = (mg_c_nb, mg_x_nb) {
                        if let Some(e_at) = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 5 | 13 | 14 | 15 | 31 | 32 | 33 | 49 | 50 | 51 | 82 | 83)) {
                            let hal_atoms: Vec<u8> = acceptor_g.atoms.iter().filter(|a| a.id != e_at.id && matches!(a.atomic_num, 17 | 35 | 53)).map(|a| a.atomic_num).collect();
                            if hal_atoms.len() + 1 == acceptor_g.atoms.len() && (2..=4).contains(&hal_atoms.len()) {
                                let x1_z = hal_atoms[0];
                                let n_lig = hal_atoms.len();
                                let mg_hal_id = donor_g.bonds.iter().filter(|b| b.order == 1).find_map(|b| {
                                    let o = if b.from == mg_at.id { b.to } else if b.to == mg_at.id { b.from } else { return None };
                                    donor_g.atoms.iter().find(|a| a.id == o && matches!(a.atomic_num, 17 | 35 | 53)).map(|a| a.id)
                                });
                                let r_atoms: Vec<&AtomNode> = donor_g.atoms.iter().filter(|a| a.id != mg_at.id && Some(a.id) != mg_hal_id).collect();
                                if !r_atoms.is_empty() && r_atoms.len() <= 16 {
                                    let mut er_g = ChemGraph {
                                        id: "p_ern".to_string(),
                                        atoms: vec![AtomNode { id: 1, atomic_num: e_at.atomic_num, formal_charge: 0, implicit_h: 0, lone_pairs: 0, radical_electrons: 0, isotope: None, pos_2d: [0.0, 0.0], pos_3d: None, r_group_label: None, superatom_label: None, explicit_zero_h: None }],
                                        bonds: Vec::new(),
                                        ..Default::default()
                                    };
                                    let mut next_aid: u32 = 2;
                                    let mut next_bid: u32 = 1;
                                    for k in 0..n_lig {
                                        let ang = (k as f64) * std::f64::consts::TAU / (n_lig as f64);
                                        let dx = 45.0 * ang.cos();
                                        let dy = 45.0 * ang.sin();
                                        let mut id_map: HashMap<u32, u32> = HashMap::new();
                                        for &ra in &r_atoms {
                                            let nid = next_aid;
                                            next_aid += 1;
                                            id_map.insert(ra.id, nid);
                                            let mut na = ra.clone();
                                            na.id = nid;
                                            na.pos_2d = [ra.pos_2d[0] + dx, ra.pos_2d[1] + dy];
                                            er_g.atoms.push(na);
                                        }
                                        for b in &donor_g.bonds {
                                            if let (Some(&nf), Some(&nt)) = (id_map.get(&b.from), id_map.get(&b.to)) {
                                                er_g.bonds.push(BondEdge { id: next_bid, from: nf, to: nt, order: b.order, stereo: b.stereo });
                                                next_bid += 1;
                                            }
                                        }
                                        if let Some(&nc) = id_map.get(&c_attach_id) {
                                            er_g.bonds.push(BondEdge { id: next_bid, from: 1, to: nc, order: 1, stereo: BondStereo::None });
                                            next_bid += 1;
                                        }
                                    }
                                    refresh_l1_overlays(&mut er_g);
                                    let mgxx = mk_simple_graph("p_mgxx", &[(1, 12, 0, 0, 0, 0.0, 0.0), (2, x1_z, 0, 0, 3, -24.0, 0.0), (3, x2_z, 0, 0, 3, 24.0, 0.0)], &[(1, 2, 1), (1, 3, 1)]);
                                    let comps = vec![er_g.clone(), mgxx];
                                    let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                    if seen_keys.insert(format!("grig_transmet:{}", smis.join("+"))) {
                                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                        out.push(GraphRxnCandidate {
                                            kind: "acyl_substitution".to_string(),
                                            label: format!("主族金属卤化物格氏金属转移（{} + {} → {}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula, formulas.join(" + ")),
                                            reactant_indices: [i, j],
                                            catalyst_indices: Vec::new(),
                                            hazard_warning: None,
                                            product_graph: er_g,
                                            product_graphs: comps,
                                            product_formulas: formulas,
                                            product_smiles: smis,
                                            delta_g_kj_mol: Some(-165.0),
                                            delta_g_dagger_kj_mol: Some(28.0),
                                            kinetic: Some("instantaneous".to_string()),
                                        });
                                    }
                                }
                            }
                        }
                    }
                }

                // B3k: Dihaloamine self-dehydrohalogenation dimerization: 2 HNX2 -> XN=NX + 2 HX (e.g. 2 HNF2 -> N2F2 + 2 HF)
                if donor_g.atoms.len() == 3
                    && acceptor_g.atoms.len() == 3
                    && donor_g.atoms.iter().any(|a| a.atomic_num == 7 && a.implicit_h == 1 && a.formal_charge == 0)
                    && acceptor_g.atoms.iter().any(|a| a.atomic_num == 7 && a.implicit_h == 1 && a.formal_charge == 0)
                {
                    let x1: Vec<u8> = donor_g.atoms.iter().filter(|a| matches!(a.atomic_num, 9 | 17)).map(|a| a.atomic_num).collect();
                    let x2: Vec<u8> = acceptor_g.atoms.iter().filter(|a| matches!(a.atomic_num, 9 | 17)).map(|a| a.atomic_num).collect();
                    if x1.len() == 2 && x2.len() == 2 && x1[0] == x1[1] && x1[0] == x2[0] && x2[0] == x2[1] {
                        let xz = x1[0];
                        if seen_keys.insert(format!("hnx2_dimer:{}", xz)) {
                            let n2x2 = mk_simple_graph("p_n2x2", &[(1, xz, 0, 0, 3, -36.0, 14.0), (2, 7, 0, 0, 1, -14.0, 0.0), (3, 7, 0, 0, 1, 14.0, 0.0), (4, xz, 0, 0, 3, 36.0, -14.0)], &[(1, 2, 1), (2, 3, 2), (3, 4, 1)]);
                            let hx = mk_simple_graph("p_hx", &[(1, xz, 0, 1, 3, 0.0, 0.0)], &[]);
                            let comps = vec![n2x2.clone(), hx];
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "acyl_substitution".to_string(),
                                label: format!("二卤代胺脱卤化氢偶联（2 {} → {}）", compute_summary(donor_g).formula, formulas.join(" + ")),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: n2x2,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smis,
                                delta_g_kj_mol: Some(-58.0),
                                delta_g_dagger_kj_mol: Some(38.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        }
                    }
                }
            }

}
