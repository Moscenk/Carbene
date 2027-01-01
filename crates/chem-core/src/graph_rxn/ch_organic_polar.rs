#![allow(unused_variables, unused_imports, unused_assignments, clippy::all)]
//! Channels C (Nu addition/condensation), D (SN2), E (E2), F (EA/hydration), G (Diels–Alder), L (SEAr).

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

            // --- Channel C: Nucleophilic addition to polarized C=O / C=N / C≡N (+ L3 Step-2 Condensation) ---
            if !has_alkali_or_alkaline_earth(donor_g)
                && !has_alkali_or_alkaline_earth(acceptor_g)
                && !donor_prof.is_dioxygen
                && !acc_prof.is_dioxygen
                && !donor_prof.is_radical
                && !acc_prof.is_radical
            {
                let polar_pi_bonds: Vec<(u32, u32, u8)> = acceptor_g
                    .bonds
                    .iter()
                    .filter(|b| b.order >= 2)
                    .filter_map(|b| {
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        let (c_id, het_id) = if a1.atomic_num == 6 && matches!(a2.atomic_num, 7 | 8 | 16) {
                            (a1.id, a2.id)
                        } else if a2.atomic_num == 6 && matches!(a1.atomic_num, 7 | 8 | 16) {
                            (a2.id, a1.id)
                        } else {
                            return None;
                        };
                        // Resonance-deactivated carbonyls (carboxylic acids -COOH, esters -COOR, amides -CONR2,
                        // carbonates) do NOT undergo uncatalyzed nucleophilic addition with neutral nucleophiles;
                        // aldehydes/ketones, acyl halides (C(=O)X), and acid anhydrides (C(=O)-O-C(=O)) ARE active electrophiles.
                        let has_reson_donor_on_c = acceptor_g.bonds.iter().any(|ob| {
                            ob.order == 1 && (ob.from == c_id || ob.to == c_id) && {
                                let other = if ob.from == c_id { ob.to } else { ob.from };
                                if other == het_id {
                                    return false;
                                }
                                let Some(oa) = acceptor_g.atoms.iter().find(|a| a.id == other) else {
                                    return false;
                                };
                                if !matches!(oa.atomic_num, 7 | 8) {
                                    return false;
                                }
                                // Acid anhydride O is cross-conjugated to a second C=O -> activated electrophile!
                                if oa.atomic_num == 8 {
                                    let is_anhydride_o = acceptor_g.bonds.iter().any(|ob2| {
                                        if ob2.order != 1 || (ob2.from != other && ob2.to != other) {
                                            return false;
                                        }
                                        let c2 = if ob2.from == other { ob2.to } else { ob2.from };
                                        c2 != c_id
                                            && acceptor_g.atoms.iter().any(|a| a.id == c2 && a.atomic_num == 6)
                                            && acceptor_g.bonds.iter().any(|cb| {
                                                cb.order == 2 && (cb.from == c2 || cb.to == c2) && {
                                                    let o2 = if cb.from == c2 { cb.to } else { cb.from };
                                                    acceptor_g.atoms.iter().any(|a| a.id == o2 && a.atomic_num == 8)
                                                }
                                            })
                                    });
                                    if is_anhydride_o {
                                        return false;
                                    }
                                }
                                true
                            }
                        });
                        if has_reson_donor_on_c {
                            return None;
                        }
                        Some((c_id, het_id, b.order))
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

                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: nu_id,
                                to: c_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });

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

                            if components.len() == 1 {
                                expand_condensation_step2(
                                    &product,
                                    c_id,
                                    het_id,
                                    nu_id,
                                    donor_g,
                                    acceptor_g,
                                    [i, j],
                                    temp_k,
                                    seen_keys,
                                    out,
                                );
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
                                label: format!("亲核加成（{} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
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

            // --- Channel C2: Fischer Esterification (carboxylic acid -COOH + alcohol R-OH -> ester + H2O at T >= 330 K or acid-catalyzed) ---
            if (temp_k >= 330.0 || !strong_acid_indices.is_empty())
                && !has_non_spectator_metal(donor_g)
                && !has_non_spectator_metal(acceptor_g)
            {
                let acid_cooh: Vec<(u32, u32)> = acceptor_g
                    .atoms
                    .iter()
                    .filter(|a| a.atomic_num == 6 && a.formal_charge == 0)
                    .filter_map(|c_atom| {
                        let has_carbonyl = acceptor_g.bonds.iter().any(|b| {
                            b.order == 2
                                && (b.from == c_atom.id || b.to == c_atom.id)
                                && {
                                    let other = if b.from == c_atom.id { b.to } else { b.from };
                                    acceptor_g.atoms.iter().any(|a| a.id == other && a.atomic_num == 8)
                                }
                        });
                        if !has_carbonyl {
                            return None;
                        }
                        let oh_id = acceptor_g.bonds.iter().find_map(|b| {
                            if b.order != 1 || (b.from != c_atom.id && b.to != c_atom.id) {
                                return None;
                            }
                            let other = if b.from == c_atom.id { b.to } else { b.from };
                            let oa = acceptor_g.atoms.iter().find(|a| a.id == other)?;
                            if oa.atomic_num == 8 && oa.formal_charge == 0 && oa.implicit_h >= 1 {
                                Some(oa.id)
                            } else {
                                None
                            }
                        })?;
                        Some((c_atom.id, oh_id))
                    })
                    .collect();
                let alcohol_oh: Vec<u32> = donor_g
                    .atoms
                    .iter()
                    .filter(|a| {
                        a.atomic_num == 8
                            && a.formal_charge == 0
                            && a.implicit_h >= 1
                            && donor_g.bonds.iter().any(|b| {
                                b.order == 1
                                    && (b.from == a.id || b.to == a.id)
                                    && {
                                        let c_id = if b.from == a.id { b.to } else { b.from };
                                        let c_is_sp3 = donor_g.atoms.iter().any(|c| c.id == c_id && c.atomic_num == 6)
                                            && !donor_g.bonds.iter().any(|cb| {
                                                (cb.from == c_id || cb.to == c_id) && cb.order >= 2
                                            });
                                        c_is_sp3
                                    }
                            })
                    })
                    .map(|a| a.id)
                    .collect();
                if !acid_cooh.is_empty() && !alcohol_oh.is_empty() {
                    for &(c_orig, oh_acid_orig) in &acid_cooh {
                        for &o_alc_orig in &alcohol_oh {
                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&o_alc_id), Some(&c_id), Some(&oh_acid_id)) = (
                                map0.get(&o_alc_orig),
                                map1.get(&c_orig),
                                map1.get(&oh_acid_orig),
                            ) else {
                                continue;
                            };
                            product.bonds.retain(|b| {
                                !((b.from == c_id && b.to == oh_acid_id)
                                    || (b.to == c_id && b.from == oh_acid_id))
                            });
                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: c_id,
                                to: o_alc_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            if let Some(oa) = product.atoms.iter_mut().find(|a| a.id == o_alc_id) {
                                oa.implicit_h = oa.implicit_h.saturating_sub(1);
                            }
                            if let Some(wa) = product.atoms.iter_mut().find(|a| a.id == oh_acid_id) {
                                wa.implicit_h = wa.implicit_h.saturating_add(1);
                            }
                            refresh_l1_overlays(&mut product);
                            let mut components = split_connected_components(&product);
                            for c in &mut components {
                                refresh_l1_overlays(c);
                            }
                            if !check_element_and_charge_conservation(
                                &[donor_g, acceptor_g],
                                &components,
                            ) {
                                continue;
                            }
                            let mut smiles_list: Vec<String> =
                                components.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("fischer:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }
                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();
                            let delta_g = -4.2;
                            let kin = estimate_kinetic_barrier_bep("condensation", delta_g, temp_k);
                            out.push(GraphRxnCandidate {
                                kind: "fischer_esterification".to_string(),
                                label: format!(
                                    "Fischer 酯化缩合（{} + {} → 酯 + H₂O）",
                                    compute_summary(acceptor_g).formula,
                                    compute_summary(donor_g).formula
                                ),
                                reactant_indices: [i, j],
                                catalyst_indices: strong_acid_indices.to_vec(),
                                hazard_warning: None,
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(delta_g),
                                delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol.min(78.0)),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        }
                    }
                }
            }

            // --- Channel D: SN2 Nucleophilic Substitution (sp3 C-X, non-tertiary; supports alkali salt nucleophiles NaCN/NaI/NaOH) ---
            let donor_is_carbonate = donor_g.atoms.len() == 4
                && donor_g.atoms.iter().any(|a| a.atomic_num == 6)
                && donor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3;
            let pool_has_protic_org_nu = donor_is_carbonate
                && reactants.iter().enumerate().any(|(k, rg)| {
                    k != i && k != j
                        && rg.atoms.iter().any(|a| a.atomic_num == 6)
                        && rg.atoms.iter().any(|a| matches!(a.atomic_num, 7 | 8 | 16) && a.formal_charge == 0 && a.implicit_h >= 1)
                });
            let acc_f_sn2 = compute_summary(acceptor_g).formula;
            let acc_is_chlorinated_solv = matches!(acc_f_sn2.as_str(), "CH2Cl2" | "CHCl3" | "C2H4Cl2")
                && reactants.iter().enumerate().any(|(k, rg)| k != j && rg.atoms.len() >= 6 && rg.atoms.iter().any(|a| a.atomic_num == 6));
            if !acc_is_chlorinated_solv && !pool_has_protic_org_nu && !has_non_spectator_metal(donor_g) && !has_non_spectator_metal(acceptor_g) {
                let sn2_nuc_atoms: Vec<u32> = donor_g
                    .atoms
                    .iter()
                    .filter(|a| {
                        (a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 15 | 16 | 17 | 35 | 53))
                            || (a.formal_charge == 0
                                && matches!(a.atomic_num, 7 | 15 | 16)
                                && donor_prof.pka_conj_acid.map(|p| p >= 8.0).unwrap_or(false))
                    })
                    .map(|a| a.id)
                    .collect();

                if !sn2_nuc_atoms.is_empty() {
                    let cx_pairs: Vec<(u32, u32, u8, usize, f64)> = acceptor_g
                        .bonds
                        .iter()
                        .filter(|b| b.order == 1)
                        .filter_map(|b| {
                            let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                            let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                            let (c_atom, lg_atom) = if a1.atomic_num == 6 && is_leaving_group_halide(a2.atomic_num) {
                                (a1, a2)
                            } else if a2.atomic_num == 6 && is_leaving_group_halide(a1.atomic_num) {
                                (a2, a1)
                            } else {
                                return None;
                            };
                            if bond_order_sum(acceptor_g, c_atom.id) != 4
                                || acceptor_g.bonds.iter().any(|ob| {
                                    (ob.from == c_atom.id || ob.to == c_atom.id) && ob.order >= 2
                                })
                                || bond_degree(acceptor_g, lg_atom.id) != 1
                            {
                                return None;
                            }
                            let c_nbs = heavy_carbon_neighbors(acceptor_g, c_atom.id);
                            if c_nbs >= 3 {
                                return None;
                            }
                            // 通用连续背面立体拥挤度 + 孤对电子静电排斥势（仅基于元素周期/共价半径、β-支化度、孤对电子数与 Gasteiger 电负性，零官能团/分子类别特判）
                            let mut backside_barrier_pen = 0.0_f64;
                            for ob in &acceptor_g.bonds {
                                let other_id = if ob.from == c_atom.id {
                                    ob.to
                                } else if ob.to == c_atom.id {
                                    ob.from
                                } else {
                                    continue;
                                };
                                if other_id == lg_atom.id {
                                    continue;
                                }
                                let Some(nb) = acceptor_g.atoms.iter().find(|a| a.id == other_id) else {
                                    continue;
                                };
                                if nb.atomic_num <= 1 {
                                    continue;
                                }
                                let el = crate::elements::element_by_num(nb.atomic_num);
                                let period_excess = (el.period.saturating_sub(2)) as f64;
                                let beta_heavy = acceptor_g
                                    .bonds
                                    .iter()
                                    .filter(|b2| b2.from == nb.id || b2.to == nb.id)
                                    .filter_map(|b2| {
                                        let b_other = if b2.from == nb.id { b2.to } else { b2.from };
                                        if b_other == c_atom.id {
                                            return None;
                                        }
                                        acceptor_g.atoms.iter().find(|a| a.id == b_other && a.atomic_num > 1)
                                    })
                                    .count();
                                // 连续位阻项：重原子半径增量 + β-支化（自动覆盖新戊基/大体积邻基）
                                backside_barrier_pen += 6.0 * period_excess + if beta_heavy >= 3 { 28.0 } else { 0.0 };
                                // 连续孤对电子-亲核体静电/Pauli 排斥项（自动覆盖 α-多孤对电负性取代基）
                                if nb.lone_pairs > 0 && el.gasteiger_a > 8.5 {
                                    backside_barrier_pen +=
                                        (nb.lone_pairs as f64) * ((el.gasteiger_a - 7.98).max(0.0) / 3.0) * 8.5;
                                }
                            }
                            Some((c_atom.id, lg_atom.id, lg_atom.atomic_num, c_nbs, backside_barrier_pen))
                        })
                        .collect();

                    for &nu_orig in &sn2_nuc_atoms {
                        let nu_z = donor_g
                            .atoms
                            .iter()
                            .find(|a| a.id == nu_orig)
                            .map(|a| a.atomic_num)
                            .unwrap_or(0);
                        let nu_q = donor_g
                            .atoms
                            .iter()
                            .find(|a| a.id == nu_orig)
                            .map(|a| a.formal_charge)
                            .unwrap_or(0);

                        for &(c_orig, lg_orig, lg_z, c_nbs, backside_barrier_pen) in &cx_pairs {
                            if nu_z == lg_z && nu_q < 0 {
                                continue;
                            }
                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&nu_id), Some(&c_id), Some(&lg_id)) = (
                                map0.get(&nu_orig),
                                map1.get(&c_orig),
                                map1.get(&lg_orig),
                            ) else {
                                continue;
                            };

                            product.bonds.retain(|b| {
                                !((b.from == c_id && b.to == lg_id) || (b.to == c_id && b.from == lg_id))
                            });
                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: nu_id,
                                to: c_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            if let Some(na) = product.atoms.iter_mut().find(|a| a.id == nu_id) {
                                na.formal_charge = na.formal_charge.saturating_add(1);
                            }
                            if let Some(la) = product.atoms.iter_mut().find(|a| a.id == lg_id) {
                                la.formal_charge = la.formal_charge.saturating_sub(1);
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
                            let dedup_key = format!("sn2:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }
                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                            let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                            let steric_pen = if c_nbs == 2 { 18.0 } else { 0.0 };
                            let charge_sep_pen = if nu_q == 0 { 28.0 } else { 0.0 };
                            let solv_bonus = halide_solvation_bonus_kj(lg_z);
                            // Finkelstein halogen exchange driving force in polar aprotic media (e.g. NaCl/NaBr lattice ppt in acetone/DMSO/DMF)
                            let finkelstein_bonus = if nu_z == 53
                                && nu_q < 0
                                && !speciation.is_protic
                                && speciation.dielectric_eps >= 15.0
                            {
                                match lg_z {
                                    17 => -82.0,
                                    35 => -48.0,
                                    _ => 0.0,
                                }
                            } else {
                                0.0
                            };
                            let delta_g =
                                (((e_r - e_p) + solv_bonus + steric_pen + charge_sep_pen + finkelstein_bonus) * 10.0).round() / 10.0;
                            let mut kin = estimate_kinetic_barrier_bep("substitution", delta_g, temp_k);
                            if backside_barrier_pen > 0.0 {
                                kin.delta_g_dagger_kj_mol =
                                    ((kin.delta_g_dagger_kj_mol + backside_barrier_pen) * 10.0).round() / 10.0;
                                if kin.delta_g_dagger_kj_mol > 115.0 && temp_k < 360.0 {
                                    kin.kinetic_verdict = "kinetically_sluggish".to_string();
                                } else if kin.delta_g_dagger_kj_mol > 85.0 && temp_k < 330.0 {
                                    kin.kinetic_verdict = "heating_required".to_string();
                                }
                            }
                            if kin.delta_g_dagger_kj_mol > 125.0 && temp_k < 350.0 {
                                continue;
                            }

                            out.push(GraphRxnCandidate {
                                kind: "sn2_substitution".to_string(),
                                label: format!("SN2 亲核取代（{} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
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

            // --- Channel E: E2 β-Elimination (strong anionic base + β-H + C-X; supports KOH/NaOH/ROK salts) ---
            if !has_non_spectator_metal(donor_g) && !has_non_spectator_metal(acceptor_g) {
                let is_strong_anionic_base_atom = |a: &crate::graph::AtomNode| -> bool {
                    if a.formal_charge >= 0 || !matches!(a.atomic_num, 6 | 7 | 8) {
                        return false;
                    }
                    // Exclude resonance-stabilized weak bases (e.g. carboxylate RCOO-, phenoxide, enolate, CN-)
                    let stabilized = donor_g.bonds.iter().any(|b| {
                        let other = if b.from == a.id {
                            b.to
                        } else if b.to == a.id {
                            b.from
                        } else {
                            return false;
                        };
                        if b.order >= 2 {
                            return true;
                        }
                        donor_arom.contains(&other)
                            || donor_g.bonds.iter().any(|ob| {
                                ob.id != b.id
                                    && ob.order >= 2
                                    && (ob.from == other || ob.to == other)
                            })
                    });
                    !stabilized
                };
                let strong_bases: Vec<u32> = donor_g
                    .atoms
                    .iter()
                    .filter(|a| {
                        is_strong_anionic_base_atom(a)
                            || (a.formal_charge < 0
                                && matches!(a.atomic_num, 6 | 7 | 8)
                                && donor_prof.pka_conj_acid.map(|p| p >= 14.0).unwrap_or(false))
                    })
                    .map(|a| a.id)
                    .collect();

                if !strong_bases.is_empty() {
                    for &base_orig in &strong_bases {
                        for b_lg in &acceptor_g.bonds {
                            if b_lg.order != 1 {
                                continue;
                            }
                            let (Some(a1), Some(a2)) = (
                                acceptor_g.atoms.iter().find(|a| a.id == b_lg.from),
                                acceptor_g.atoms.iter().find(|a| a.id == b_lg.to),
                            ) else {
                                continue;
                            };
                            let (c_alpha, lg_atom) =
                                if a1.atomic_num == 6 && is_leaving_group_halide(a2.atomic_num) {
                                    (a1, a2)
                                } else if a2.atomic_num == 6 && is_leaving_group_halide(a1.atomic_num) {
                                    (a2, a1)
                                } else {
                                    continue;
                                };
                            if bond_degree(acceptor_g, lg_atom.id) != 1
                                || acc_arom.contains(&c_alpha.id)
                            {
                                continue;
                            }

                            for b_ab in &acceptor_g.bonds {
                                if b_ab.order != 1 {
                                    continue;
                                }
                                let beta_orig = if b_ab.from == c_alpha.id {
                                    b_ab.to
                                } else if b_ab.to == c_alpha.id {
                                    b_ab.from
                                } else {
                                    continue;
                                };
                                let Some(c_beta) = acceptor_g
                                    .atoms
                                    .iter()
                                    .find(|a| a.id == beta_orig && a.atomic_num == 6 && a.implicit_h >= 1)
                                else {
                                    continue;
                                };
                                if acc_arom.contains(&c_beta.id) {
                                    continue;
                                }

                                let (mut product, map0, map1) =
                                    merge_pair_with_maps(donor_g, acceptor_g);
                                let (Some(&b_id), Some(&ca_id), Some(&cb_id), Some(&lg_id)) = (
                                    map0.get(&base_orig),
                                    map1.get(&c_alpha.id),
                                    map1.get(&c_beta.id),
                                    map1.get(&lg_atom.id),
                                ) else {
                                    continue;
                                };

                                product.bonds.retain(|b| {
                                    !((b.from == ca_id && b.to == lg_id)
                                        || (b.to == ca_id && b.from == lg_id))
                                });
                                if let Some(ab_b) = product.bonds.iter_mut().find(|b| {
                                    (b.from == ca_id && b.to == cb_id)
                                        || (b.to == ca_id && b.from == cb_id)
                                }) {
                                    ab_b.order = ab_b.order.saturating_add(1);
                                }
                                if let Some(cb_a) = product.atoms.iter_mut().find(|a| a.id == cb_id) {
                                    cb_a.implicit_h = cb_a.implicit_h.saturating_sub(1);
                                }
                                if let Some(ba) = product.atoms.iter_mut().find(|a| a.id == b_id) {
                                    ba.implicit_h = ba.implicit_h.saturating_add(1);
                                    ba.formal_charge = ba.formal_charge.saturating_add(1);
                                }
                                if let Some(la) = product.atoms.iter_mut().find(|a| a.id == lg_id) {
                                    la.formal_charge = la.formal_charge.saturating_sub(1);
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
                                let dedup_key = format!("e2:{}", smiles_list.join("+"));
                                if !seen_keys.insert(dedup_key) {
                                    continue;
                                }
                                let formulas: Vec<String> =
                                    components.iter().map(|c| compute_summary(c).formula).collect();

                                let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                                let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                                let zaitsev_deg = heavy_carbon_neighbors(acceptor_g, c_alpha.id)
                                    + heavy_carbon_neighbors(acceptor_g, c_beta.id);
                                let zaitsev_bonus = -6.0 * (zaitsev_deg.saturating_sub(2) as f64);
                                let entropic_gain = -0.13 * temp_k;
                                let solv_bonus = halide_solvation_bonus_kj(lg_atom.atomic_num);
                                let delta_g = (((e_r - e_p) + solv_bonus + zaitsev_bonus + entropic_gain) * 10.0)
                                    .round()
                                    / 10.0;
                                let kin = estimate_kinetic_barrier_bep("elimination", delta_g, temp_k);

                                out.push(GraphRxnCandidate {
                                    kind: "e2_elimination".to_string(),
                                    label: format!("E2 β-消除（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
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

            // --- Channel F: Electrophilic Addition to Non-Aromatic C=C / C≡C (H-X Markovnikov & X2) ---
            if !has_metal_atom(donor_g) && !has_metal_atom(acceptor_g) {
                let is_hx = donor_g.atoms.len() == 1
                    && is_leaving_group_halide(donor_g.atoms[0].atomic_num)
                    && donor_g.atoms[0].implicit_h == 1
                    && donor_g.atoms[0].formal_charge == 0;
                let is_x2 = donor_g.atoms.len() == 2
                    && donor_g.bonds.len() == 1
                    && donor_g.bonds[0].order == 1
                    && matches!(donor_g.atoms[0].atomic_num, 17 | 35)
                    && donor_g.atoms[0].atomic_num == donor_g.atoms[1].atomic_num
                    && donor_g.atoms[0].formal_charge == 0
                    && donor_g.atoms[1].formal_charge == 0;

                let has_bronsted_acid_promoter = speciation
                    .l0b_catalysts
                    .iter()
                    .any(|c| c.mechanism_class == "bronsted_acid_promoter")
                    || speciation.estimated_ph.map(|p| p <= 2.5).unwrap_or(false);
                let is_h2o_hydration = is_water_graph(donor_g)
                    && (temp_k >= 420.0 || has_bronsted_acid_promoter);

                if is_hx || is_x2 || is_h2o_hydration {
                    for cc_b in &acceptor_g.bonds {
                        if cc_b.order < 2 {
                            continue;
                        }
                        let (Some(c1), Some(c2)) = (
                            acceptor_g.atoms.iter().find(|a| a.id == cc_b.from),
                            acceptor_g.atoms.iter().find(|a| a.id == cc_b.to),
                        ) else {
                            continue;
                        };
                        if c1.atomic_num != 6
                            || c2.atomic_num != 6
                            || acc_arom.contains(&c1.id)
                            || acc_arom.contains(&c2.id)
                        {
                            continue;
                        }
                        if is_h2o_hydration && cc_b.order != 2 {
                            continue;
                        }

                        let (mut product, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        let (Some(&c1_id), Some(&c2_id)) = (map1.get(&c1.id), map1.get(&c2.id)) else {
                            continue;
                        };
                        if let Some(pb) = product.bonds.iter_mut().find(|b| {
                            (b.from == c1_id && b.to == c2_id) || (b.to == c1_id && b.from == c2_id)
                        }) {
                            pb.order -= 1;
                        }

                        if is_hx || is_h2o_hydration {
                            let Some(&x_id) = map0.get(&donor_g.atoms[0].id) else {
                                continue;
                            };
                            let (h_target, x_target) = if c1.implicit_h >= c2.implicit_h {
                                (c1_id, c2_id)
                            } else {
                                (c2_id, c1_id)
                            };
                            if let Some(xa) = product.atoms.iter_mut().find(|a| a.id == x_id) {
                                xa.implicit_h = xa.implicit_h.saturating_sub(1);
                            }
                            if let Some(ha) = product.atoms.iter_mut().find(|a| a.id == h_target) {
                                ha.implicit_h = ha.implicit_h.saturating_add(1);
                            }
                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: x_target,
                                to: x_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                        } else {
                            let (Some(&x1_id), Some(&x2_id)) = (
                                map0.get(&donor_g.atoms[0].id),
                                map0.get(&donor_g.atoms[1].id),
                            ) else {
                                continue;
                            };
                            product.bonds.retain(|b| {
                                !((b.from == x1_id && b.to == x2_id)
                                    || (b.to == x1_id && b.from == x2_id))
                            });
                            let mut next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: c1_id,
                                to: x1_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            next_bid += 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: c2_id,
                                to: x2_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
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
                        let dedup_key = format!("{}:{}", if is_h2o_hydration { "hyd" } else { "ea" }, smiles_list.join("+"));
                        if !seen_keys.insert(dedup_key) {
                            continue;
                        }
                        let formulas: Vec<String> =
                            components.iter().map(|c| compute_summary(c).formula).collect();

                        if is_h2o_hydration {
                            out.push(GraphRxnCandidate {
                                kind: "alkene_hydration".to_string(),
                                label: format!(
                                    "烯烃水合加成（{} + H₂O → {}）",
                                    compute_summary(acceptor_g).formula,
                                    formulas.join(" + ")
                                ),
                                reactant_indices: [i, j],
                                catalyst_indices: speciation
                                    .l0b_catalysts
                                    .iter()
                                    .filter(|c| c.mechanism_class == "bronsted_acid_promoter")
                                    .flat_map(|c| c.catalyst_indices.iter().copied())
                                    .collect(),
                                hazard_warning: None,
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-45.0),
                                delta_g_dagger_kj_mol: Some(if has_bronsted_acid_promoter { 62.0 } else { 78.0 }),
                                kinetic: Some(if has_bronsted_acid_promoter { "room_temp_feasible".to_string() } else { "heating_required".to_string() }),
                            });
                            continue;
                        }

                        let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                        let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                        let t_ds = 0.13 * temp_k;
                        let delta_g = (((e_r - e_p) + t_ds) * 10.0).round() / 10.0;
                        let kin = estimate_kinetic_barrier_bep("addition", delta_g, temp_k);

                        out.push(GraphRxnCandidate {
                            kind: "electrophilic_addition".to_string(),
                            label: format!("亲电加成（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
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

            // --- Channel G: Diels–Alder [4+2] Cycloaddition (continuous aromaticity-loss barrier + electronic regioselectivity) ---
            if !has_metal_atom(donor_g) && !has_metal_atom(acceptor_g) {
                // Each candidate diene: ([c1, c2, c3, c4], arom_loss_kj)
                let mut dienes: Vec<([u32; 4], f64)> = Vec::new();
                for b_mid in &donor_g.bonds {
                    if b_mid.order != 1 {
                        continue;
                    }
                    let (Some(c2), Some(c3)) = (
                        donor_g.atoms.iter().find(|a| a.id == b_mid.from),
                        donor_g.atoms.iter().find(|a| a.id == b_mid.to),
                    ) else {
                        continue;
                    };
                    if c2.atomic_num != 6 || c3.atomic_num != 6 {
                        continue;
                    }
                    let c1_cands: Vec<u32> = donor_g
                        .bonds
                        .iter()
                        .filter(|b| b.order == 2 && (b.from == c2.id || b.to == c2.id))
                        .filter_map(|b| {
                            let o = if b.from == c2.id { b.to } else { b.from };
                            if o != c3.id && donor_g.atoms.iter().any(|a| a.id == o && a.atomic_num == 6) {
                                Some(o)
                            } else {
                                None
                            }
                        })
                        .collect();
                    let c4_cands: Vec<u32> = donor_g
                        .bonds
                        .iter()
                        .filter(|b| b.order == 2 && (b.from == c3.id || b.to == c3.id))
                        .filter_map(|b| {
                            let o = if b.from == c3.id { b.to } else { b.from };
                            if o != c2.id && donor_g.atoms.iter().any(|a| a.id == o && a.atomic_num == 6) {
                                Some(o)
                            } else {
                                None
                            }
                        })
                        .collect();
                    for &c1 in &c1_cands {
                        for &c4 in &c4_cands {
                            if c1 == c4 { continue; }
                            let any_arom = donor_arom.contains(&c1)
                                || donor_arom.contains(&c2.id)
                                || donor_arom.contains(&c3.id)
                                || donor_arom.contains(&c4);
                            let arom_loss_kj = if !any_arom {
                                0.0
                            } else {
                                // Check 5-membered heteroaromatic ring: c1 and c4 share a common heteroatom neighbor X
                                let shared_het = donor_g.atoms.iter().find(|x| {
                                    matches!(x.atomic_num, 7 | 8 | 16)
                                        && donor_g.bonds.iter().any(|b| (b.from == c1 && b.to == x.id) || (b.to == c1 && b.from == x.id))
                                        && donor_g.bonds.iter().any(|b| (b.from == c4 && b.to == x.id) || (b.to == c4 && b.from == x.id))
                                });
                                if let Some(hx) = shared_het {
                                    match hx.atomic_num {
                                        8 => 65.0,
                                        7 => 90.0,
                                        _ => 120.0,
                                    }
                                } else {
                                    let arom_deg = |uid: u32| -> usize {
                                        donor_g.bonds.iter().filter(|b| {
                                            (b.from == uid && donor_arom.contains(&b.to))
                                                || (b.to == uid && donor_arom.contains(&b.from))
                                        }).count()
                                    };
                                    if arom_deg(c2.id) >= 3 && arom_deg(c3.id) >= 3 && arom_deg(c1) == 2 && arom_deg(c4) == 2 {
                                        35.0
                                    } else {
                                        150.0
                                    }
                                }
                            };
                            if arom_loss_kj <= 75.0 || (arom_loss_kj <= 100.0 && temp_k >= 380.0) {
                                dienes.push(([c1, c2.id, c3.id, c4], arom_loss_kj));
                            }
                        }
                    }
                }
                // Kekulé-invariant fallback for fused central acene ring (e.g. anthracene 9,10-diene)
                if dienes.is_empty() && donor_arom.len() >= 14 {
                    let arom_nbs = |uid: u32| -> Vec<u32> {
                        donor_g.bonds.iter().filter_map(|b| {
                            if b.from == uid && donor_arom.contains(&b.to) { Some(b.to) }
                            else if b.to == uid && donor_arom.contains(&b.from) { Some(b.from) }
                            else { None }
                        }).collect()
                    };
                    let unfused_meso: Vec<u32> = donor_arom.iter().copied().filter(|&uid| {
                        let nbs = arom_nbs(uid);
                        nbs.len() == 2 && nbs.iter().all(|&nb| arom_nbs(nb).len() >= 3)
                    }).collect();
                    'acene: for &c1 in &unfused_meso {
                        for &c4 in &unfused_meso {
                            if c1 >= c4 { continue; }
                            let n1 = arom_nbs(c1);
                            let n4 = arom_nbs(c4);
                            for &c2 in &n1 {
                                for &c3 in &n4 {
                                    if c2 != c3 && donor_g.bonds.iter().any(|b| (b.from == c2 && b.to == c3) || (b.to == c2 && b.from == c3)) {
                                        dienes.push(([c1, c2, c3, c4], 35.0));
                                        break 'acene;
                                    }
                                }
                            }
                        }
                    }
                }

        let is_cyclopropenylium = acceptor_g.atoms.iter().filter(|a| a.atomic_num > 1).count() == 3
            && acceptor_g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() > 0;
        if !dienes.is_empty() && !is_cyclopropenylium {
                    let dienophiles: Vec<(u32, u32)> = acceptor_g
                        .bonds
                        .iter()
                        .filter(|b| b.order >= 2)
                        .filter_map(|b| {
                            let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                            let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                            if a1.atomic_num == 6
                                && a2.atomic_num == 6
                                && !acc_arom.contains(&a1.id)
                                && !acc_arom.contains(&a2.id)
                            {
                                Some((a1.id, a2.id))
                            } else {
                                None
                            }
                        })
                        .collect();
                    let da_fmo_gap: Option<f64> = if !dienophiles.is_empty()
                        && donor_g.atoms.len() <= 48
                        && acceptor_g.atoms.len() <= 48
                    {
                        ctx.cached_fmo()
                            .and_then(|rep| rep.dominant_gap_ev)
                    } else {
                        None
                    };

                    let subst_edg_score = |g: &ChemGraph, cid: u32, excl1: u32, excl2: u32| -> f64 {
                        let mut score = 0.0;
                        for b in &g.bonds {
                            let nb = if b.from == cid { b.to } else if b.to == cid { b.from } else { continue };
                            if nb == excl1 || nb == excl2 { continue; }
                            let Some(na) = g.atoms.iter().find(|a| a.id == nb) else { continue };
                            match na.atomic_num {
                                8 | 7 => {
                                    let has_ox = g.bonds.iter().any(|ob| ob.order >= 2 && (ob.from == nb || ob.to == nb));
                                    score += if has_ox { -2.5 } else { 2.0 };
                                }
                                6 => {
                                    let is_ewg = g.bonds.iter().any(|ob| {
                                        let o2 = if ob.from == nb { ob.to } else if ob.to == nb { ob.from } else { return false };
                                        if o2 == cid { return false; }
                                        ob.order >= 2 && g.atoms.iter().any(|x| x.id == o2 && matches!(x.atomic_num, 7 | 8))
                                    });
                                    score += if is_ewg { -2.2 } else { 1.0 };
                                }
                                _ => {}
                            }
                        }
                        score
                    };

                    for &([d1, d2, d3, d4], arom_loss_kj) in dienes.iter().take(2) {
                        let diene_pol = (subst_edg_score(donor_g, d2, d1, d3) - subst_edg_score(donor_g, d3, d2, d4))
                            + 1.3 * (subst_edg_score(donor_g, d4, d3, d3) - subst_edg_score(donor_g, d1, d2, d2));
                        for &(p1, p2) in dienophiles.iter().take(2) {
                            let dp_pol = subst_edg_score(acceptor_g, p1, p2, p2) - subst_edg_score(acceptor_g, p2, p1, p1);
                            let (ep1, ep2) = if diene_pol * dp_pol < -0.1 { (p2, p1) } else { (p1, p2) };

                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (
                                Some(&c1),
                                Some(&c2),
                                Some(&c3),
                                Some(&c4),
                                Some(&c5),
                                Some(&c6),
                            ) = (
                                map0.get(&d1),
                                map0.get(&d2),
                                map0.get(&d3),
                                map0.get(&d4),
                                map1.get(&ep1),
                                map1.get(&ep2),
                            ) else {
                                continue;
                            };

                            if arom_loss_kj == 35.0 {
                                for b in &mut product.bonds {
                                    let pair = (b.from.min(b.to), b.from.max(b.to));
                                    if pair == (c5.min(c6), c5.max(c6)) {
                                        b.order = b.order.saturating_sub(1).max(1);
                                    } else if b.from == c1 || b.to == c1 || b.from == c4 || b.to == c4 {
                                        b.order = 1;
                                    } else if pair == (c2.min(c3), c2.max(c3)) {
                                        b.order = 2;
                                    }
                                }
                            } else {
                                for b in &mut product.bonds {
                                    let pair = (b.from.min(b.to), b.from.max(b.to));
                                    if pair == (c1.min(c2), c1.max(c2))
                                        || pair == (c3.min(c4), c3.max(c4))
                                        || pair == (c5.min(c6), c5.max(c6))
                                    {
                                        b.order = b.order.saturating_sub(1).max(1);
                                    } else if pair == (c2.min(c3), c2.max(c3)) {
                                        b.order = 2;
                                    }
                                }
                            }
                            let mut next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: c1,
                                to: c5,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            next_bid += 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: c4,
                                to: c6,
                                order: 1,
                                stereo: BondStereo::None,
                            });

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
                            let dedup_key = format!("da:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }
                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                            let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                            let t_ds = 0.17 * temp_k;
                            let delta_g = (((e_r - e_p) + t_ds + arom_loss_kj * 0.65) * 10.0).round() / 10.0;
                            let mut kin = estimate_kinetic_barrier_bep("cycloaddition", delta_g, temp_k);
                            kin.delta_g_dagger_kj_mol = ((kin.delta_g_dagger_kj_mol + arom_loss_kj * 0.25) * 10.0).round() / 10.0;
                            if let Some(gap) = da_fmo_gap {
                                let adj = if gap <= 6.0 {
                                    -((6.0 - gap) * 2.0).clamp(0.0, 6.0)
                                } else if gap >= 11.0 {
                                    ((gap - 11.0) * 2.5).clamp(0.0, 18.0)
                                } else {
                                    0.0
                                };
                                if adj.abs() > 0.1 {
                                    kin.delta_g_dagger_kj_mol =
                                        (((kin.delta_g_dagger_kj_mol + adj).max(20.0)) * 10.0).round() / 10.0;
                                }
                            }

                            out.push(GraphRxnCandidate {
                                kind: "diels_alder".to_string(),
                                label: format!("Diels–Alder [4+2] 环加成（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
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


            // --- Channel L: Electrophilic Aromatic Substitution (SEAr: Halogenation + FMO-guided Carbocation Attack) ---
            if !acc_arom.is_empty() {
                let c_pos_opt = donor_g.atoms.iter().find(|a| a.atomic_num == 6 && a.formal_charge == 1);
                let is_x2 = donor_g.atoms.len() == 2
                    && donor_g.atoms[0].atomic_num == donor_g.atoms[1].atomic_num
                    && matches!(donor_g.atoms[0].atomic_num, 17 | 35);
                let is_hno3 = is_nitric_acid_graph(donor_g);
                if c_pos_opt.is_some() || is_x2 || is_hno3 {
                let eht_homo_weights: HashMap<u32, f64> = ctx
                    .cached_eht(j)
                    .and_then(|rep| rep.homo_index.and_then(|hi| rep.levels.get(hi).cloned()))
                    .map(|lv| lv.atom_contribs.into_iter().map(|c| (c.atom_id, c.weight)).collect())
                    .unwrap_or_default();
                let arom_ch_id = acceptor_g
                    .atoms
                    .iter()
                    .filter(|a| a.atomic_num == 6 && acc_arom.contains(&a.id) && a.implicit_h >= 1)
                    .max_by(|a, b| {
                        let wa = eht_homo_weights.get(&a.id).copied().unwrap_or(0.0);
                        let wb = eht_homo_weights.get(&b.id).copied().unwrap_or(0.0);
                        wa.partial_cmp(&wb).unwrap_or(std::cmp::Ordering::Equal)
                    })
                    .map(|a| a.id);
                if let Some(ch_id) = arom_ch_id {
                    if let Some(c_pos) = c_pos_opt {
                        let (mut sub_prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&e_id), Some(&ar_id)) = (map0.get(&c_pos.id), map1.get(&ch_id)) {
                            let next_bid = sub_prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            if let Some(ea) = sub_prod.atoms.iter_mut().find(|a| a.id == e_id) {
                                ea.formal_charge = ea.formal_charge.saturating_sub(1);
                            }
                            if let Some(aa) = sub_prod.atoms.iter_mut().find(|a| a.id == ar_id) {
                                aa.formal_charge = aa.formal_charge.saturating_add(1);
                            }
                            sub_prod.bonds.push(BondEdge {
                                id: next_bid,
                                from: ar_id,
                                to: e_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            refresh_l1_overlays(&mut sub_prod);
                            let comps = split_connected_components(&sub_prod);
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                smiles_list.sort();
                                if seen_keys.insert(format!("fmo_sear_cat:{}", smiles_list.join("+"))) {
                                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                    out.push(GraphRxnCandidate {
                                        kind: "electrophilic_aromatic_substitution".to_string(),
                                        label: format!(
                                            "前线轨道导向亲电芳香进攻（{} + {}，富电子最高 HOMO 位点 C#{}）",
                                            compute_summary(acceptor_g).formula,
                                            compute_summary(donor_g).formula,
                                            ch_id
                                        ),
                                        reactant_indices: [i, j],
                                        catalyst_indices: Vec::new(),
                                        hazard_warning: Some(
                                            "生成的 σ-络合物（Wheland 中间体）在无碱捕获时可逆平衡；若存在亲核碱/溶剂可进一步脱质子芳构化。".to_string(),
                                        ),
                                        product_graph: sub_prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smiles_list,
                                        delta_g_kj_mol: Some(-38.0),
                                        delta_g_dagger_kj_mol: Some(64.0),
                                        kinetic: Some("moderate".to_string()),
                                    });
                                }
                            }
                        }
                    }
                    // L1) Halogenation: Ar-H + X2 (Br2/Cl2) catalyzed by FeX3/AlX3 OR activated by phenolic -OH
                    let lewis_cat_idx = speciation
                        .l0b_catalysts
                        .iter()
                        .find(|ev| ev.mechanism_class == "lewis_acid_sear")
                        .and_then(|ev| ev.catalyst_indices.first().copied());
                    let is_activated_phenol = acceptor_g.atoms.iter().any(|a| {
                        a.atomic_num == 8
                            && a.implicit_h >= 1
                            && acceptor_g.bonds.iter().any(|b| {
                                let other = if b.from == a.id { b.to } else if b.to == a.id { b.from } else { return false };
                                acc_arom.contains(&other)
                            })
                    });
                    if is_x2 && (lewis_cat_idx.is_some() || is_activated_phenol) {
                        let hal_z = donor_g.atoms[0].atomic_num;
                        let mut prod = acceptor_g.clone();
                        let next_aid = prod.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == ch_id) {
                            ca.implicit_h = ca.implicit_h.saturating_sub(1);
                            let [cx, cy] = ca.pos_2d;
                            prod.atoms.push(AtomNode {
                                id: next_aid,
                                atomic_num: hal_z,
                                formal_charge: 0,
                                lone_pairs: 3,
                                radical_electrons: 0,
                                implicit_h: 0,
                                isotope: None,
                                explicit_zero_h: None,
                                r_group_label: None,
                                superatom_label: None,
                                pos_2d: [cx + 42.0, cy - 24.0],
                                pos_3d: None,
                            });
                            prod.bonds.push(BondEdge {
                                id: next_bid,
                                from: ch_id,
                                to: next_aid,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                        }
                        refresh_l1_overlays(&mut prod);
                        let hx = mk_simple_graph("prod_hx", &[(1, hal_z, 0, 1, 0, 0.0, 0.0)], &[]);
                        let comps = vec![prod.clone(), hx];
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("sear_x:{}", smiles_list.join("+"));
                            if seen_keys.insert(dedup_key) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "sear_substitution".to_string(),
                                    label: format!("芳香亲电卤代（{} + {} → {} + {}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula, formulas[0], formulas[1]),
                                    reactant_indices: [i, j],
                                    catalyst_indices: lewis_cat_idx.into_iter().collect(),
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-52.0),
                                    delta_g_dagger_kj_mol: Some(58.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }

                    // L2) Mixed-Acid Nitration: Ar-H + HNO3 + strong acid promoter (H2SO4) -> Ar-NO2 + H2O
                    let acid_prom = strong_acid_indices.iter().copied().find(|&k| k != i && k != j);
                    if is_hno3 && acid_prom.is_some() {
                        let mut prod = acceptor_g.clone();
                        let next_aid = prod.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == ch_id) {
                            ca.implicit_h = ca.implicit_h.saturating_sub(1);
                            let [cx, cy] = ca.pos_2d;
                            prod.atoms.push(AtomNode { id: next_aid, atomic_num: 7, formal_charge: 1, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, isotope: None, explicit_zero_h: None, r_group_label: None, superatom_label: None, pos_2d: [cx + 42.0, cy], pos_3d: None });
                            prod.atoms.push(AtomNode { id: next_aid + 1, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, isotope: None, explicit_zero_h: None, r_group_label: None, superatom_label: None, pos_2d: [cx + 72.0, cy - 24.0], pos_3d: None });
                            prod.atoms.push(AtomNode { id: next_aid + 2, atomic_num: 8, formal_charge: -1, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, isotope: None, explicit_zero_h: None, r_group_label: None, superatom_label: None, pos_2d: [cx + 72.0, cy + 24.0], pos_3d: None });
                            prod.bonds.push(BondEdge { id: next_bid, from: ch_id, to: next_aid, order: 1, stereo: BondStereo::None });
                            prod.bonds.push(BondEdge { id: next_bid + 1, from: next_aid, to: next_aid + 1, order: 2, stereo: BondStereo::None });
                            prod.bonds.push(BondEdge { id: next_bid + 2, from: next_aid, to: next_aid + 2, order: 1, stereo: BondStereo::None });
                        }
                        refresh_l1_overlays(&mut prod);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![prod.clone(), h2o];
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("sear_no2:{}", smiles_list.join("+"));
                            if seen_keys.insert(dedup_key) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "sear_substitution".to_string(),
                                    label: format!("芳香混酸硝化（{} + HNO₃ → {} + H₂O）", compute_summary(acceptor_g).formula, formulas[0]),
                                    reactant_indices: [i, j],
                                    catalyst_indices: acid_prom.into_iter().collect(),
                                    hazard_warning: Some("强放热混酸硝化警告：浓硝酸与浓硫酸混酸放热显著，需严格控温防止多硝化或热失控。".to_string()),
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-115.0),
                                    delta_g_dagger_kj_mol: Some(64.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }
                }
                }
            }

}
