#![allow(unused_variables, unused_imports, unused_assignments, clippy::all)]
//! Channels K (metal hydrogenation), P (general organic/inorganic/Ag epoxidation), Q (SN2@E), R (hypervalent F SET), S (FMO fallback).

use std::collections::{BTreeMap, HashMap, HashSet};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::fukui_enum::split_connected_components;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::reactivity::{
    compute_atom_oxidation_states, estimate_kinetic_barrier_bep, is_open_shell_radical,
    pauling_en, profile_species, SpeciesReactivityProfile,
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

            // --- Channel K: L0b Metal-Catalyzed Hydrogenation (C=C / C≡C / C=O + H2 + Pd/Pt/Ni/Rh/Ru) ---
            let hydro_cat_idx = speciation
                .l0b_catalysts
                .iter()
                .find(|ev| ev.mechanism_class == "hydrogenation_metal")
                .and_then(|ev| ev.catalyst_indices.first().copied());
            let is_h2_mol = donor_g.atoms.len() == 2
                && donor_g.atoms.iter().all(|a| a.atomic_num == 1 && a.formal_charge == 0)
                || (donor_g.atoms.len() == 1 && donor_g.atoms[0].atomic_num == 1 && donor_g.atoms[0].implicit_h == 1);
            if let Some(cat_i) = hydro_cat_idx {
                if is_h2_mol && cat_i != i && cat_i != j {
                    let target_pi = acceptor_g.bonds.iter().find(|b| {
                        b.order >= 2 && {
                            let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from);
                            let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to);
                            match (a1, a2) {
                                (Some(u), Some(v)) => {
                                    let c_pi = (u.atomic_num == 6 && matches!(v.atomic_num, 6 | 7 | 8))
                                        || (v.atomic_num == 6 && matches!(u.atomic_num, 7 | 8));
                                    c_pi && !(acc_arom.contains(&u.id) && acc_arom.contains(&v.id))
                                }
                                _ => false,
                            }
                        }
                    });
                    if let Some(pb) = target_pi {
                        let mut prod = acceptor_g.clone();
                        let h_add: u8 = if pb.order >= 3 { 2 } else { 1 };
                        if let Some(eb) = prod.bonds.iter_mut().find(|b| b.id == pb.id) {
                            eb.order = 1;
                        }
                        if let Some(a1) = prod.atoms.iter_mut().find(|a| a.id == pb.from) {
                            a1.implicit_h = a1.implicit_h.saturating_add(h_add);
                        }
                        if let Some(a2) = prod.atoms.iter_mut().find(|a| a.id == pb.to) {
                            a2.implicit_h = a2.implicit_h.saturating_add(h_add);
                        }
                        refresh_l1_overlays(&mut prod);
                        let comps = vec![prod.clone()];
                        let conserved_ok = h_add == 2 || check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps);
                        if conserved_ok {
                            let smi = to_canonical_smiles(&prod);
                            let dedup_key = format!("hydro:{}", smi);
                            if seen_keys.insert(dedup_key) {
                                let formula = compute_summary(&prod).formula;
                                let cat_f = compute_summary(&reactants[cat_i]).formula;
                                out.push(GraphRxnCandidate {
                                    kind: "catalytic_hydrogenation".to_string(),
                                    label: format!("金属催化加氢（{} + {} H₂ ─{}→ {}）", compute_summary(acceptor_g).formula, h_add, cat_f, formula),
                                    reactant_indices: [i, j],
                                    catalyst_indices: vec![cat_i],
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: vec![formula],
                                    product_smiles: vec![smi],
                                    delta_g_kj_mol: Some(if h_add == 2 { -185.0 } else { -101.0 }),
                                    delta_g_dagger_kj_mol: Some(46.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // --- Channel K2: Pd-Catalyzed Heck (Ar-X + R-CH=CH2) & Sonogashira (Ar-X + R-C#CH) Cross-Coupling ---
            let pd_cat_idx = reactants.iter().enumerate().find_map(|(k, rg)| {
                if k != i && k != j && rg.atoms.iter().any(|a| a.atomic_num == 46) { Some(k) } else { None }
            });
            let base_cat_idx = reactants.iter().enumerate().find_map(|(k, rg)| {
                if k != i && k != j && Some(k) != pd_cat_idx {
                    let p = profile_species(rg);
                    if p.pka_conj_acid.map(|v| v >= 4.5).unwrap_or(false) || rg.atoms.iter().any(|a| a.formal_charge < 0 && matches!(a.atomic_num, 7 | 8)) {
                        Some(k)
                    } else { None }
                } else { None }
            });
            if let (Some(pd_k), Some(base_k)) = (pd_cat_idx, base_cat_idx) {
                let ar_x = acceptor_g.atoms.iter().find_map(|ca| {
                    if ca.atomic_num != 6 || !acc_arom.contains(&ca.id) { return None; }
                    acceptor_g.bonds.iter().find_map(|b| {
                        if b.order != 1 || (b.from != ca.id && b.to != ca.id) { return None; }
                        let xb = if b.from == ca.id { b.to } else { b.from };
                        let xa = acceptor_g.atoms.iter().find(|a| a.id == xb)?;
                        if matches!(xa.atomic_num, 35 | 53) { Some((ca.id, xa.id)) } else { None }
                    })
                });
                if let Some((ar_c, ar_xid)) = ar_x {
                    let term_unsat = donor_g.bonds.iter().find_map(|b| {
                        if b.order != 2 && b.order != 3 { return None; }
                        let a1 = donor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = donor_g.atoms.iter().find(|a| a.id == b.to)?;
                        if a1.atomic_num != 6 || a2.atomic_num != 6 || donor_arom.contains(&a1.id) || donor_arom.contains(&a2.id) { return None; }
                        if b.order == 2 {
                            if a1.implicit_h == 2 { Some((a1.id, false)) }
                            else if a2.implicit_h == 2 { Some((a2.id, false)) }
                            else { None }
                        } else if a1.implicit_h == 1 { Some((a1.id, true)) }
                        else if a2.implicit_h == 1 { Some((a2.id, true)) }
                        else { None }
                    });
                    if let Some((term_c, is_alkyne)) = term_unsat {
                        let (mut prod, m0, m1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&ptc), Some(&pac), Some(&pax)) = (m0.get(&term_c), m1.get(&ar_c), m1.get(&ar_xid)) {
                            prod.bonds.retain(|b| !((b.from == pac && b.to == pax) || (b.to == pac && b.from == pax)));
                            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            prod.bonds.push(BondEdge { id: next_bid, from: pac, to: ptc, order: 1, stereo: BondStereo::None });
                            if let Some(tc) = prod.atoms.iter_mut().find(|a| a.id == ptc) { tc.implicit_h = tc.implicit_h.saturating_sub(1); }
                            if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == pax) { xa.implicit_h = xa.implicit_h.saturating_add(1); }
                            refresh_l1_overlays(&mut prod);
                            let mut comps = split_connected_components(&prod);
                            for c in &mut comps { refresh_l1_overlays(c); }
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                let tag = if is_alkyne { "sonogashira" } else { "heck" };
                                if seen_keys.insert(format!("{}:{}", tag, smis.join("+"))) {
                                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                    let mut cats = vec![pd_k, base_k];
                                    if let Some(cu_k) = reactants.iter().enumerate().find_map(|(k, rg)| {
                                        if k != i && k != j && k != pd_k && k != base_k && rg.atoms.iter().any(|a| a.atomic_num == 29) { Some(k) } else { None }
                                    }) { cats.push(cu_k); }
                                    out.push(GraphRxnCandidate {
                                        kind: "pd_cross_coupling".to_string(),
                                        label: format!(
                                            "{} 钯催化偶联（{} + {} ─Pd→ {}）",
                                            if is_alkyne { "Sonogashira" } else { "Heck" },
                                            compute_summary(acceptor_g).formula,
                                            compute_summary(donor_g).formula,
                                            formulas[0],
                                        ),
                                        reactant_indices: [i, j],
                                        catalyst_indices: cats,
                                        hazard_warning: None,
                                        product_graph: prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smis,
                                        delta_g_kj_mol: Some(-115.0),
                                        delta_g_dagger_kj_mol: Some(68.0),
                                        kinetic: Some("room_temp_feasible".to_string()),
                                    });
                                }
                            }
                        }
                    }
                }
            }


            // --- Channel P: General First-Principles Organic/Inorganic Operators ---
            // P1) Acid-catalyzed Fischer esterification: R-COOH + R'-OH + L0b strong acid promoter (T >= 330 K) -> R-COOR' + H2O
            if temp_k >= 330.0 {
                let acid_prom = strong_acid_indices.iter().copied().find(|&k| k != i && k != j);
                let donor_cooh = donor_g.atoms.iter().find_map(|c_atom| {
                    if c_atom.atomic_num != 6 {
                        return None;
                    }
                    let has_dbl_o = donor_g.bonds.iter().any(|b| {
                        b.order == 2 && (b.from == c_atom.id || b.to == c_atom.id) && {
                            let o = if b.from == c_atom.id { b.to } else { b.from };
                            donor_g.atoms.iter().any(|a| a.id == o && a.atomic_num == 8 && a.implicit_h == 0)
                        }
                    });
                    let oh_id = donor_g.bonds.iter().find_map(|b| {
                        if b.order != 1 || (b.from != c_atom.id && b.to != c_atom.id) {
                            return None;
                        }
                        let o = if b.from == c_atom.id { b.to } else { b.from };
                        donor_g
                            .atoms
                            .iter()
                            .find(|a| a.id == o && a.atomic_num == 8 && a.implicit_h >= 1 && bond_degree(donor_g, o) == 1)
                            .map(|a| a.id)
                    });
                    if has_dbl_o {
                        oh_id.map(|oid| (c_atom.id, oid))
                    } else {
                        None
                    }
                });
                let acc_alc_o = acceptor_g.atoms.iter().find_map(|o_atom| {
                    if o_atom.atomic_num != 8 || o_atom.implicit_h < 1 || bond_degree(acceptor_g, o_atom.id) != 1 {
                        return None;
                    }
                    let c_nb = acceptor_g.bonds.iter().find_map(|b| {
                        if b.order != 1 || (b.from != o_atom.id && b.to != o_atom.id) {
                            return None;
                        }
                        let c = if b.from == o_atom.id { b.to } else { b.from };
                        acceptor_g.atoms.iter().find(|a| a.id == c && a.atomic_num == 6).map(|a| a.id)
                    })?;
                    let c_is_carbonyl = acceptor_g.bonds.iter().any(|b| b.order >= 2 && (b.from == c_nb || b.to == c_nb));
                    if !c_is_carbonyl {
                        Some(o_atom.id)
                    } else {
                        None
                    }
                });
                if let (Some(ap), Some((c_orig, oh_orig)), Some(alc_o_orig)) = (acid_prom, donor_cooh, acc_alc_o) {
                    let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                    if let (Some(&c_id), Some(&oh_id), Some(&alc_id)) = (map0.get(&c_orig), map0.get(&oh_orig), map1.get(&alc_o_orig)) {
                        prod.bonds.retain(|b| !((b.from == c_id && b.to == oh_id) || (b.to == c_id && b.from == oh_id)));
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        prod.bonds.push(BondEdge { id: next_bid, from: c_id, to: alc_id, order: 1, stereo: BondStereo::None });
                        if let Some(ao) = prod.atoms.iter_mut().find(|a| a.id == alc_id) {
                            ao.implicit_h = ao.implicit_h.saturating_sub(1);
                        }
                        if let Some(ho) = prod.atoms.iter_mut().find(|a| a.id == oh_id) {
                            ho.implicit_h = ho.implicit_h.saturating_add(1);
                        }
                        refresh_l1_overlays(&mut prod);
                        let mut comps = split_connected_components(&prod);
                        for c in &mut comps {
                            refresh_l1_overlays(c);
                        }
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            if seen_keys.insert(format!("fischer:{}", smiles_list.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "esterification".to_string(),
                                    label: format!("酸催化 Fischer 酯化（{} + {} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula, formulas.join(" + ")),
                                    reactant_indices: [i, j],
                                    catalyst_indices: vec![ap],
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-14.0),
                                    delta_g_dagger_kj_mol: Some(68.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // P2) Prilezhaev epoxidation: non-aromatic alkene C=C + peroxyacid (C(=O)-O-OH) -> epoxide + R-COOH
            let peroxy_oo = acceptor_g.bonds.iter().find_map(|b| {
                if b.order != 1 {
                    return None;
                }
                let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                if a1.atomic_num != 8 || a2.atomic_num != 8 {
                    return None;
                }
                let (o_acyl, o_term) = if a2.implicit_h >= 1 && bond_degree(acceptor_g, a2.id) == 1 {
                    (a1.id, a2.id)
                } else if a1.implicit_h >= 1 && bond_degree(acceptor_g, a1.id) == 1 {
                    (a2.id, a1.id)
                } else {
                    return None;
                };
                let is_peracid = acceptor_g.bonds.iter().any(|ob| {
                    ob.order == 1 && (ob.from == o_acyl || ob.to == o_acyl) && {
                        let c = if ob.from == o_acyl { ob.to } else { ob.from };
                        acceptor_g.atoms.iter().any(|a| a.id == c && a.atomic_num == 6)
                            && acceptor_g.bonds.iter().any(|cb| cb.order == 2 && (cb.from == c || cb.to == c))
                    }
                });
                if is_peracid {
                    Some((o_acyl, o_term))
                } else {
                    None
                }
            });
            let alkene_cc = donor_g.bonds.iter().find_map(|b| {
                if b.order != 2 {
                    return None;
                }
                let a1 = donor_g.atoms.iter().find(|a| a.id == b.from)?;
                let a2 = donor_g.atoms.iter().find(|a| a.id == b.to)?;
                if a1.atomic_num == 6 && a2.atomic_num == 6 && !(donor_arom.contains(&a1.id) && donor_arom.contains(&a2.id)) {
                    Some((a1.id, a2.id))
                } else {
                    None
                }
            });
            if let (Some((c1_orig, c2_orig)), Some((oa_orig, ot_orig))) = (alkene_cc, peroxy_oo) {
                let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                if let (Some(&c1), Some(&c2), Some(&oa), Some(&ot)) = (map0.get(&c1_orig), map0.get(&c2_orig), map1.get(&oa_orig), map1.get(&ot_orig)) {
                    // Cleave O-O, transfer terminal O (stripped of H -> H moves to oa) onto C=C to form epoxide
                    prod.bonds.retain(|b| !((b.from == oa && b.to == ot) || (b.to == oa && b.from == ot)));
                    if let Some(cb) = prod.bonds.iter_mut().find(|b| (b.from == c1 && b.to == c2) || (b.to == c1 && b.from == c2)) {
                        cb.order = 1;
                    }
                    if let Some(ota) = prod.atoms.iter_mut().find(|a| a.id == ot) {
                        ota.implicit_h = ota.implicit_h.saturating_sub(1);
                    }
                    if let Some(oaa) = prod.atoms.iter_mut().find(|a| a.id == oa) {
                        oaa.implicit_h = oaa.implicit_h.saturating_add(1);
                    }
                    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    prod.bonds.push(BondEdge { id: next_bid, from: c1, to: ot, order: 1, stereo: BondStereo::None });
                    prod.bonds.push(BondEdge { id: next_bid + 1, from: c2, to: ot, order: 1, stereo: BondStereo::None });
                    refresh_l1_overlays(&mut prod);
                    let mut comps = split_connected_components(&prod);
                    for c in &mut comps {
                        refresh_l1_overlays(c);
                    }
                    if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                        let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        smiles_list.sort();
                        if seen_keys.insert(format!("epox:{}", smiles_list.join("+"))) {
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            out.push(GraphRxnCandidate {
                                kind: "epoxidation".to_string(),
                                label: format!("过氧酸环氧化（{} + {} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula, formulas.join(" + ")),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: prod,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-185.0),
                                delta_g_dagger_kj_mol: Some(54.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        }
                    }
                }
            }

            // P2b) Ag-catalyzed 2:1 dioxygen epoxidation: 2 Alkene + O2 ->[Ag] 2 Epoxide
            if let (Some((c1_orig, c2_orig)), true) = (alkene_cc, acc_prof.is_dioxygen) {
                if let Some(ag_cat) = speciation
                    .l0b_catalysts
                    .iter()
                    .find(|c| c.mechanism_class == "silver_epoxidation")
                {
                    let mut epox = donor_g.clone();
                    epox.id = format!("prod_epox_{}", donor_g.id);
                    if let Some(cb) = epox
                        .bonds
                        .iter_mut()
                        .find(|b| (b.from == c1_orig && b.to == c2_orig) || (b.to == c1_orig && b.from == c2_orig))
                    {
                        cb.order = 1;
                    }
                    let next_aid = epox.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                    let next_bid = epox.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    let (p1, p2) = (
                        epox.atoms.iter().find(|a| a.id == c1_orig).map(|a| a.pos_2d).unwrap_or([0.0, 0.0]),
                        epox.atoms.iter().find(|a| a.id == c2_orig).map(|a| a.pos_2d).unwrap_or([46.0, 0.0]),
                    );
                    let dx = p2[0] - p1[0];
                    let dy = p2[1] - p1[1];
                    let len = (dx * dx + dy * dy).sqrt().max(1.0);
                    let ox = (p1[0] + p2[0]) * 0.5 - (dy / len) * 34.0;
                    let oy = (p1[1] + p2[1]) * 0.5 + (dx / len) * 34.0;
                    let mut o_atom = AtomNode::new(next_aid, 8, ox, oy);
                    o_atom.lone_pairs = 2;
                    epox.atoms.push(o_atom);
                    epox.bonds.push(BondEdge { id: next_bid, from: c1_orig, to: next_aid, order: 1, stereo: BondStereo::None });
                    epox.bonds.push(BondEdge { id: next_bid + 1, from: c2_orig, to: next_aid, order: 1, stereo: BondStereo::None });
                    refresh_l1_overlays(&mut epox);
                    if check_element_and_charge_conservation(&[donor_g, donor_g, acceptor_g], &[epox.clone(), epox.clone()]) {
                        let epox_smi = to_canonical_smiles(&epox);
                        let epox_f = compute_summary(&epox).formula;
                        let donor_f = compute_summary(donor_g).formula;
                        let has_allylic_h = donor_g.bonds.iter().any(|b| {
                            if b.order != 1 {
                                return false;
                            }
                            let nbr_id = if b.from == c1_orig || b.from == c2_orig {
                                b.to
                            } else if b.to == c1_orig || b.to == c2_orig {
                                b.from
                            } else {
                                return false;
                            };
                            nbr_id != c1_orig
                                && nbr_id != c2_orig
                                && donor_g.atoms.iter().any(|a| a.id == nbr_id && a.atomic_num == 6 && a.implicit_h > 0)
                        });
                        let has_ewg_carbonyl_conj = donor_g.bonds.iter().any(|b| {
                            if b.order != 1 {
                                return false;
                            }
                            let nbr_id = if b.from == c1_orig || b.from == c2_orig {
                                b.to
                            } else if b.to == c1_orig || b.to == c2_orig {
                                b.from
                            } else {
                                return false;
                            };
                            nbr_id != c1_orig
                                && nbr_id != c2_orig
                                && donor_g.atoms.iter().any(|a| a.id == nbr_id && a.atomic_num == 6)
                                && donor_g.bonds.iter().any(|cb| {
                                    cb.order == 2
                                        && (cb.from == nbr_id || cb.to == nbr_id)
                                        && {
                                            let o_id = if cb.from == nbr_id { cb.to } else { cb.from };
                                            donor_g.atoms.iter().any(|oa| oa.id == o_id && matches!(oa.atomic_num, 7 | 8))
                                        }
                                })
                        });
                        if !has_ewg_carbonyl_conj && seen_keys.insert(format!("ag_epox:{}", epox_smi)) {
                            let hazard = if has_allylic_h {
                                Some("选择性提示：底物含烯丙位 C–H，银催化 O₂ 氧化存在烯丙位过度氧化/燃烧竞争，实际产率低于乙烯环氧化。".to_string())
                            } else {
                                Some(format!(
                                    "燃爆安全提示：{}/O₂ 混合气在 Ag 催化 220–280 °C 下具有爆炸极限风险，工业需严格控制氧浓度与移热。",
                                    donor_f
                                ))
                            };
                            out.push(GraphRxnCandidate {
                                kind: "catalytic_epoxidation".to_string(),
                                label: format!("银催化烯烃环氧化（2 {} + O₂ →[Ag] 2 {}）", donor_f, epox_f),
                                reactant_indices: [i, j],
                                catalyst_indices: ag_cat.catalyst_indices.clone(),
                                hazard_warning: hazard,
                                product_graph: epox.clone(),
                                product_graphs: vec![epox],
                                product_formulas: vec![epox_f],
                                product_smiles: vec![epox_smi],
                                delta_g_kj_mol: Some(-105.0),
                                delta_g_dagger_kj_mol: Some(if has_allylic_h { 100.0 } else { 76.0 }),
                                kinetic: Some("heating_required".to_string()),
                            });
                        }
                    }
                }
            }

            // P3) Water-sensitive nonmetal/oxo-halide hydrolysis (PCl3, SOCl2, POCl3 + H2O -> oxoacid/oxide + HCl)
            if donor_prof.water_sensitive_halide && is_water_graph(acceptor_g) {
                let central_z = donor_g
                    .atoms
                    .iter()
                    .find(|a| matches!(a.atomic_num, 15 | 16))
                    .map(|a| a.atomic_num);
                if let Some(cz) = central_z {
                    if seen_keys.insert(format!("hal_hyd:{}:{}", cz, i)) {
                        let hcl_g = mk_simple_graph("prod_hcl", &[(1, 17, 0, 1, 0, 0.0, 0.0)], &[]);
                        let main_g = if cz == 16 {
                            mk_simple_graph("prod_so2", &[(1, 16, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -38.0, 22.0), (3, 8, 0, 0, 0, 38.0, 22.0)], &[(1, 2, 2), (1, 3, 2)])
                        } else {
                            mk_simple_graph("prod_h3po3", &[(1, 15, 0, 1, 0, 0.0, 0.0), (2, 8, 0, 0, 0, 0.0, -42.0), (3, 8, 0, 1, 0, -38.0, 24.0), (4, 8, 0, 1, 0, 38.0, 24.0)], &[(1, 2, 2), (1, 3, 1), (1, 4, 1)])
                        };
                        let comps = vec![main_g.clone(), hcl_g];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "halide_hydrolysis".to_string(),
                            label: format!("非金属卤化物剧烈水解（{} + H₂O → {} + HCl↑）", compute_summary(donor_g).formula, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some("强放热水解警告：反应剧烈放热并迅速放出腐蚀性氯化氢（HCl↑）及刺激性气体，须在通风橱内冰浴控温！".to_string()),
                            product_graph: main_g,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-165.0),
                            delta_g_dagger_kj_mol: Some(26.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }

            // P4) Transition-metal oxide acid dissolution (e.g. Fe3O4 / CuO + strong acid -> metal salt + H2O)
            let is_ionic_metal_oxide = donor_g.atoms.iter().any(|a| is_transition_metal_z(a.atomic_num) && a.formal_charge > 0)
                && donor_g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge == -2 && bond_degree(donor_g, a.id) == 0);
            let acc_is_sa_p4 = speciation.species.get(j).map(|s| s.is_strong_acid).unwrap_or(false);
            if is_ionic_metal_oxide && acc_is_sa_p4 {
                if let Some(tm) = donor_g.atoms.iter().find(|a| is_transition_metal_z(a.atomic_num)) {
                    if seen_keys.insert(format!("ox_acid:{}:{}", tm.atomic_num, j)) {
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let hal_z = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 17 | 35)).map(|a| a.atomic_num).unwrap_or(17);
                        let salt = mk_simple_graph("prod_mcl3", &[(1, tm.atomic_num, 0, 0, 0, 0.0, 0.0), (2, hal_z, 0, 0, 0, 0.0, -42.0), (3, hal_z, 0, 0, 0, -38.0, 24.0), (4, hal_z, 0, 0, 0, 38.0, 24.0)], &[(1, 2, 1), (1, 3, 1), (1, 4, 1)]);
                        let comps = vec![salt.clone(), h2o];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "oxide_acidolysis".to_string(),
                            label: format!("金属氧化物酸溶（{} + {} → {} + H₂O）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: salt,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-88.0),
                            delta_g_dagger_kj_mol: Some(42.0),
                            kinetic: Some("room_temp_feasible".to_string()),
                        });
                    }
                }
            }

            // P5) Multi-reactant redox: (a) high-OS oxo-metallate + H2O2 + acid -> O2↑ + H2O; (b) Cl2 + SO2 + H2O -> H2SO4 + HCl; (c) Amphoteric Al/Zn + OH- + H2O -> H2↑
            if is_high_os_oxo_metallate(donor_g, &ox_state_maps[i]).is_some()
                && is_hydrogen_peroxide_graph(acceptor_g)
            {
                if let Some(ak) = strong_acid_indices.iter().copied().find(|&k| k != i && k != j) {
                    if seen_keys.insert("ox_h2o2_acid".to_string()) {
                        let o2 = mk_simple_graph("prod_o2", &[(1, 8, 0, 0, 0, -22.0, 0.0), (2, 8, 0, 0, 0, 22.0, 0.0)], &[(1, 2, 2)]);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![o2.clone(), h2o];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "electron_transfer_redox".to_string(),
                            label: format!("酸性高价含氧金属酸盐氧化过氧化氢（{} + H₂O₂ + {} → O₂↑ + H₂O）", compute_summary(donor_g).formula, compute_summary(&reactants[ak]).formula),
                            reactant_indices: [i, j],
                            catalyst_indices: vec![ak],
                            hazard_warning: None,
                            product_graph: o2,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-320.0),
                            delta_g_dagger_kj_mol: Some(28.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }
            if donor_g.atoms.len() == 2
                && donor_g.atoms[0].atomic_num == 17
                && donor_g.atoms[1].atomic_num == 17
                && is_sulfur_dioxide_graph(acceptor_g)
                && (speciation.is_protic || reactants.iter().any(is_water_graph))
                && seen_keys.insert("cl2_so2_h2o".to_string())
            {
                let h2so4 = mk_simple_graph("prod_h2so4", &[(1, 16, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -32.0, -32.0), (3, 8, 0, 0, 0, 32.0, -32.0), (4, 8, 0, 1, 0, -32.0, 32.0), (5, 8, 0, 1, 0, 32.0, 32.0)], &[(1, 2, 2), (1, 3, 2), (1, 4, 1), (1, 5, 1)]);
                let hcl = mk_simple_graph("prod_hcl", &[(1, 17, 0, 1, 0, 0.0, 0.0)], &[]);
                let comps = vec![h2so4.clone(), hcl];
                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                out.push(GraphRxnCandidate {
                    kind: "electron_transfer_redox".to_string(),
                    label: "卤素水相氧化二氧化硫（Cl₂ + SO₂ + 2 H₂O → H₂SO₄ + 2 HCl）".to_string(),
                    reactant_indices: [i, j],
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: h2so4,
                    product_graphs: comps,
                    product_formulas: formulas,
                    product_smiles: smi,
                    delta_g_kj_mol: Some(-230.0),
                    delta_g_dagger_kj_mol: Some(32.0),
                    kinetic: Some("instantaneous".to_string()),
                });
            }
            if donor_g.atoms.len() == 1
                && donor_g.atoms[0].formal_charge == 0
                && matches!(donor_g.atoms[0].atomic_num, 13 | 30)
                && acceptor_g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge == -1 && a.implicit_h == 1)
                && (speciation.is_protic || reactants.iter().any(is_water_graph))
                && seen_keys.insert(format!("amph_base:{}", donor_g.atoms[0].atomic_num))
            {
                let mz = donor_g.atoms[0].atomic_num;
                let m_charge: i8 = if mz == 13 { -1 } else { -2 };
                let hydroxo = mk_simple_graph(
                    "prod_hydroxometallate",
                    &[
                        (1, mz, m_charge, 0, 0, 0.0, 0.0),
                        (2, 8, 0, 1, 2, -32.0, -32.0),
                        (3, 8, 0, 1, 2, 32.0, -32.0),
                        (4, 8, 0, 1, 2, -32.0, 32.0),
                        (5, 8, 0, 1, 2, 32.0, 32.0),
                    ],
                    &[(1, 2, 1), (1, 3, 1), (1, 4, 1), (1, 5, 1)],
                );
                let h2 = mk_simple_graph("prod_h2", &[(1, 1, 0, 1, 0, 0.0, 0.0)], &[]);
                let comps = vec![hydroxo.clone(), h2];
                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                out.push(GraphRxnCandidate {
                    kind: "amphoteric_redox".to_string(),
                    label: format!("两性金属碱溶制氢（{} + OH⁻ + H₂O → [M(OH)₄]⁻ + H₂↑）", element_by_num(mz).symbol),
                    reactant_indices: [i, j],
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: hydroxo,
                    product_graphs: comps,
                    product_formulas: formulas,
                    product_smiles: smi,
                    delta_g_kj_mol: Some(-210.0),
                    delta_g_dagger_kj_mol: Some(46.0),
                    kinetic: Some("room_temp_feasible".to_string()),
                });
            }

            // --- Channel Q: Main-Group Electrophile Nucleophilic Substitution (S_N2@E) ---
            let mg_electrophile_halide = acceptor_g.bonds.iter().find_map(|b| {
                if b.order != 1 {
                    return None;
                }
                let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                if matches!(a1.atomic_num, 5 | 13 | 14 | 15 | 16 | 33)
                    && matches!(a2.atomic_num, 17 | 35 | 53)
                {
                    Some((a1.id, a1.atomic_num, a2.id, a2.atomic_num))
                } else if matches!(a2.atomic_num, 5 | 13 | 14 | 15 | 16 | 33)
                    && matches!(a1.atomic_num, 17 | 35 | 53)
                {
                    Some((a2.id, a2.atomic_num, a1.id, a1.atomic_num))
                } else {
                    None
                }
            });
            if let Some((e_orig_id, e_z, x_orig_id, x_z)) = mg_electrophile_halide {
                let organomet_pair = donor_g.bonds.iter().find_map(|b| {
                    if b.order != 1 {
                        return None;
                    }
                    let a1 = donor_g.atoms.iter().find(|a| a.id == b.from)?;
                    let a2 = donor_g.atoms.iter().find(|a| a.id == b.to)?;
                    if a1.atomic_num == 6 && matches!(a2.atomic_num, 3 | 11 | 12 | 19) {
                        Some((a1.id, Some(a2.id)))
                    } else if a2.atomic_num == 6 && matches!(a1.atomic_num, 3 | 11 | 12 | 19) {
                        Some((a2.id, Some(a1.id)))
                    } else {
                        None
                    }
                });
                let anionic_nu = donor_g.atoms.iter().find(|a| {
                    a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 16)
                });
                let nu_spec: Option<(u32, Option<u32>, bool)> = if let Some((c_id, m_opt)) = organomet_pair {
                    Some((c_id, m_opt, true))
                } else if let Some(na) = anionic_nu {
                    let metal_ion = donor_g
                        .atoms
                        .iter()
                        .find(|a| matches!(a.atomic_num, 3 | 11 | 19) && a.formal_charge > 0)
                        .map(|a| a.id);
                    Some((na.id, metal_ion, false))
                } else {
                    None
                };

                if let Some((nu_orig_id, metal_opt, is_organomet)) = nu_spec {
                    let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                    if let (Some(&nu_id), Some(&e_id), Some(&x_id)) = (
                        map0.get(&nu_orig_id),
                        map1.get(&e_orig_id),
                        map1.get(&x_orig_id),
                    ) {
                        prod.bonds.retain(|b| !((b.from == e_id && b.to == x_id) || (b.to == e_id && b.from == x_id)));
                        if let Some(m_orig_id) = metal_opt {
                            if let Some(&m_id) = map0.get(&m_orig_id) {
                                prod.bonds.retain(|b| !((b.from == nu_id && b.to == m_id) || (b.to == nu_id && b.from == m_id)));
                                if is_organomet {
                                    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                                    prod.bonds.push(BondEdge {
                                        id: next_bid,
                                        from: m_id,
                                        to: x_id,
                                        order: 1,
                                        stereo: BondStereo::None,
                                    });
                                } else {
                                    if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == x_id) {
                                        xa.formal_charge = xa.formal_charge.saturating_sub(1);
                                    }
                                    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nu_id) {
                                        na.formal_charge = na.formal_charge.saturating_add(1);
                                    }
                                }
                            }
                        } else {
                            if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == x_id) {
                                xa.formal_charge = xa.formal_charge.saturating_sub(1);
                            }
                            if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nu_id) {
                                na.formal_charge = na.formal_charge.saturating_add(1);
                            }
                        }
                        let next_bid2 = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        prod.bonds.push(BondEdge {
                            id: next_bid2,
                            from: e_id,
                            to: nu_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        refresh_l1_overlays(&mut prod);
                        let mut comps = split_connected_components(&prod);
                        for c in &mut comps {
                            refresh_l1_overlays(c);
                        }
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            if seen_keys.insert(format!("sn2e:{}", smiles_list.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                let is_azide_sub = donor_g.atoms.iter().filter(|a| a.atomic_num == 7).count() >= 3
                                    && donor_g.atoms.iter().any(|a| a.atomic_num == 7 && a.formal_charge < 0);
                                let hazard = if is_azide_sub && e_z == 15 {
                                    Some("含能磷酰叠氮化物（OP(N₃)₃ 体系）对热、摩擦和撞击极度敏感，严禁浓缩至干或无溶剂加热！请在稀溶液中亚毫摩尔级操作。".to_string())
                                } else if is_organomet && e_z == 5 {
                                    Some("强放热转金属化反应！若有机锂足量，会继续连续取代至 B(R)₃（易自燃）及 Li[B(R)₄]。".to_string())
                                } else {
                                    None
                                };
                                let (dg, barrier, kin_lbl) = if is_organomet {
                                    (-145.0, 22.0, "room_temp_feasible")
                                } else {
                                    (-68.0, 52.0, "room_temp_feasible")
                                };
                                out.push(GraphRxnCandidate {
                                    kind: "main_group_substitution".to_string(),
                                    label: format!(
                                        "主族亲核取代 S_N2@{}（{} + {} → 取代产物 + {}⁻ 盐）",
                                        element_by_num(e_z).symbol,
                                        compute_summary(donor_g).formula,
                                        compute_summary(acceptor_g).formula,
                                        element_by_num(x_z).symbol
                                    ),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: hazard,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(dg),
                                    delta_g_dagger_kj_mol: Some(barrier),
                                    kinetic: Some(kin_lbl.to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // --- Channel R: Hypervalent Main-Group Fluoride SET Oxidation & Open-Shell Radical Addition ---
            let is_hypervalent_fluoride = acceptor_g.atoms.iter().any(|a| {
                if !matches!(a.atomic_num, 33 | 51 | 53 | 54) {
                    return false;
                }
                let f_cnt = acceptor_g.bonds.iter().filter(|b| {
                    let o = if b.from == a.id { b.to } else if b.to == a.id { b.from } else { return false };
                    acceptor_g.atoms.iter().any(|x| x.id == o && x.atomic_num == 9)
                }).count();
                (matches!(a.atomic_num, 33 | 51 | 53) && f_cnt >= 4) || (a.atomic_num == 54 && f_cnt >= 2)
            });
            if is_hypervalent_fluoride && !donor_arom.is_empty() {
                let donor_homo = ctx
                    .cached_eht(i)
                    .and_then(|r| r.homo_energy_ev)
                    .unwrap_or(-99.0);
                if donor_homo > -11.5 && seen_keys.insert(format!("set_ox:{}:{}", i, j)) {
                    let mut rad_cat = donor_g.clone();
                    if let Some(target) = rad_cat.atoms.iter_mut().find(|a| donor_arom.contains(&a.id)) {
                        target.formal_charge = target.formal_charge.saturating_add(1);
                        target.radical_electrons = target.radical_electrons.saturating_add(1);
                    }
                    refresh_l1_overlays(&mut rad_cat);
                    let f_info = compute_summary(acceptor_g).formula;
                    let d_info = compute_summary(donor_g).formula;
                    out.push(GraphRxnCandidate {
                        kind: "set_oxidative_coupling".to_string(),
                        label: format!("单电子转移氧化与聚合倾向（{} + {} → [ArH]⁺· + 还原氟化物）", d_info, f_info),
                        reactant_indices: [i, j],
                        catalyst_indices: Vec::new(),
                        hazard_warning: Some(format!(
                            "强单电子氧化体系！{} 可将富电子芳烃（HOMO≈{:.2} eV）氧化为自由基阳离子并诱发氧化偶联/导电聚合（如 2 ArH + 3 AsF₅ → 2 [ArH]⁺·[AsF₆]⁻ + AsF₃），同时释放腐蚀性 HF。",
                            f_info, donor_homo
                        )),
                        product_graph: rad_cat.clone(),
                        product_graphs: vec![rad_cat],
                        product_formulas: vec![format!("{}⁺·", d_info)],
                        product_smiles: vec![to_canonical_smiles(donor_g)],
                        delta_g_kj_mol: Some(-95.0),
                        delta_g_dagger_kj_mol: Some(34.0),
                        kinetic: Some("room_temp_feasible".to_string()),
                    });
                }
            }

            let is_no2_radical = donor_g.atoms.len() == 3
                && donor_g.atoms.iter().filter(|a| a.atomic_num == 7).count() == 1
                && donor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 2
                && donor_g.atoms.iter().any(|a| a.radical_electrons >= 1);
            if is_no2_radical {
                if let (Some(n_atom), Some(alkene_b)) = (
                    donor_g.atoms.iter().find(|a| a.atomic_num == 7),
                    acceptor_g.bonds.iter().find(|b| {
                        b.order == 2
                            && acceptor_g.atoms.iter().any(|a| a.id == b.from && a.atomic_num == 6 && !acc_arom.contains(&a.id))
                            && acceptor_g.atoms.iter().any(|a| a.id == b.to && a.atomic_num == 6 && !acc_arom.contains(&a.id))
                    }),
                ) {
                    let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                    if let (Some(&n_id), Some(&c1), Some(&c2)) = (
                        map0.get(&n_atom.id),
                        map1.get(&alkene_b.from),
                        map1.get(&alkene_b.to),
                    ) {
                        if let Some(bd) = prod.bonds.iter_mut().find(|b| (b.from == c1 && b.to == c2) || (b.to == c1 && b.from == c2)) {
                            bd.order = 1;
                        }
                        if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == n_id) {
                            na.radical_electrons = na.radical_electrons.saturating_sub(1);
                        }
                        if let Some(c2a) = prod.atoms.iter_mut().find(|a| a.id == c2) {
                            c2a.radical_electrons = c2a.radical_electrons.saturating_add(1);
                        }
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        prod.bonds.push(BondEdge {
                            id: next_bid,
                            from: c1,
                            to: n_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        refresh_l1_overlays(&mut prod);
                        let comps = split_connected_components(&prod);
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            if seen_keys.insert(format!("rad_no2:{}", smiles_list.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "radical_addition_nitration".to_string(),
                                    label: format!("自由基硝化加成（·NO₂ + {} C=C → 硝基烷基自由基中间体）", compute_summary(acceptor_g).formula),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: Some("室温下 2·NO₂ ⇌ N₂O₄ 平衡并存：若含羟基可竞争生成亚硝酸酯 (R-ONO)，双键加成后进一步氧化/消去生成硝基烯烃与烯丙位酮/醇副产物。".to_string()),
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-42.0),
                                    delta_g_dagger_kj_mol: Some(58.0),
                                    kinetic: Some("moderate".to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // --- Channel S: Universal FMO Polar Bond Formation (Fallback when no higher-specificity operator matched) ---
            let pair_has_candidate = out
                .iter()
                .any(|c| c.reactant_indices == [i, j] || c.reactant_indices == [j, i]);
            let acc_is_strong_acid_s = speciation.species.get(j).map(|s| s.is_strong_acid).unwrap_or(false);
            let don_is_strong_acid_s = speciation.species.get(i).map(|s| s.is_strong_acid).unwrap_or(false);
            let donor_has_halide_ion = donor_g.atoms.iter().any(|a| {
                matches!(a.atomic_num, 9 | 17 | 35 | 53) && a.formal_charge < 0
            });
            let donor_is_dihalogen = donor_g.atoms.len() == 2
                && donor_g.atoms[0].atomic_num == donor_g.atoms[1].atomic_num
                && matches!(donor_g.atoms[0].atomic_num, 9 | 17 | 35 | 53);
            let donor_is_borohydride = donor_g.atoms.iter().any(|a| {
                a.atomic_num == 5 && a.formal_charge < 0 && (a.implicit_h > 0 || donor_g.atoms.iter().any(|h| h.atomic_num == 1))
            });
            if !pair_has_candidate
                && !acc_is_strong_acid_s
                && !don_is_strong_acid_s
                && !has_metal_atom(donor_g)
                && !has_metal_atom(acceptor_g)
                && !donor_has_halide_ion
                && !donor_is_dihalogen
                && !donor_is_borohydride
                && donor_g.atoms.len() <= 36
                && acceptor_g.atoms.len() <= 36
            {
                if let Some(fmo_rep) = ctx.cached_fmo() {
                let min_gap = fmo_rep.dominant_gap_ev.unwrap_or(99.0);
                let donor_has_anion = donor_g.atoms.iter().any(|a| a.formal_charge < 0);
                let acceptor_is_lewis_ba = acceptor_g.atoms.iter().any(|a| {
                    matches!(a.atomic_num, 5 | 13)
                        && acceptor_g.bonds.iter().filter(|b| b.from == a.id || b.to == a.id).count() <= 3
                });
                // Prevent unphysical neutral-neutral zwitterions on weak/deactivated acceptors:
                // require strong FMO control (ΔE ≤ 4.5 eV) when both species are neutral,
                // or a genuinely charged donor / electron-deficient B/Al acceptor.
                let orbital_trigger = (min_gap <= 4.5) || (min_gap <= 6.5 && (donor_has_anion || acceptor_is_lewis_ba));
                if orbital_trigger && fmo_rep.dominant_direction == "A_to_B" {
                    let donor_site = fmo_rep.donor_top_sites.iter().find(|s| {
                        donor_g.atoms.iter().any(|a| {
                            a.id == s.atom_id
                                && (a.lone_pairs >= 1 || a.formal_charge < 0)
                                && !donor_arom.contains(&a.id)
                                && !matches!(a.atomic_num, 9 | 17 | 35 | 53)
                                && a.atomic_num > 1
                        })
                    });
                    let donor_is_neutral = donor_site
                        .and_then(|s| donor_g.atoms.iter().find(|a| a.id == s.atom_id))
                        .map(|a| a.formal_charge >= 0)
                        .unwrap_or(true);
                    let acceptor_site = fmo_rep.acceptor_top_sites.iter().find(|s| {
                        acceptor_g.atoms.iter().any(|a| {
                            if a.id != s.atom_id || a.atomic_num <= 1 {
                                return false;
                            }
                            let deg = acceptor_g
                                .bonds
                                .iter()
                                .filter(|b| b.from == a.id || b.to == a.id)
                                .count();
                            let is_lewis_def = matches!(a.atomic_num, 5 | 13) && deg <= 3;
                            if is_lewis_def {
                                return true;
                            }
                            // Neutral donors must not form charge-separated zwitterions on carboxylic/amide/ester C=O,
                            // unactivated alkenes/dienes, CO, or small inorganic oxides (SO₂/CO₂).
                            if donor_is_neutral {
                                if a.atomic_num == 16 || a.atomic_num == 7 {
                                    return false;
                                }
                                if a.atomic_num == 6 {
                                    let bonded_hetero = acceptor_g.bonds.iter().filter(|b| {
                                        if b.from != a.id && b.to != a.id { return false; }
                                        let other = if b.from == a.id { b.to } else { b.from };
                                        acceptor_g.atoms.iter().any(|oa| oa.id == other && matches!(oa.atomic_num, 7 | 8))
                                    }).count();
                                    if bonded_hetero >= 2 {
                                        return false;
                                    }
                                    // Unactivated alkene/diene carbon (no adjacent EWG C=O/NO2/CN) must not capture neutral O/N to form [O+/N+][C-] zwitterions
                                    let has_polar_co = acceptor_g.bonds.iter().any(|b| {
                                        b.order >= 2 && (b.from == a.id || b.to == a.id) && {
                                            let other = if b.from == a.id { b.to } else { b.from };
                                            acceptor_g.atoms.iter().any(|oa| oa.id == other && pauling_en(oa.atomic_num) > pauling_en(a.atomic_num) + 0.35)
                                        }
                                    });
                                    if !has_polar_co {
                                        return false;
                                    }
                                }
                            }
                            let has_polar_pi = acceptor_g.bonds.iter().any(|b| {
                                if b.order < 2 || (b.from != a.id && b.to != a.id) {
                                    return false;
                                }
                                let other = if b.from == a.id { b.to } else { b.from };
                                acceptor_g.atoms.iter().any(|oa| {
                                    oa.id == other
                                        && (pauling_en(oa.atomic_num) > pauling_en(a.atomic_num) + 0.35
                                            || (a.atomic_num == 6 && oa.atomic_num == 6 && !acc_arom.contains(&a.id)))
                                })
                            });
                            has_polar_pi
                        })
                    });
                    if let (Some(ds), Some(asite)) = (donor_site, acceptor_site) {
                        let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&d_id), Some(&a_id)) =
                            (map0.get(&ds.atom_id), map1.get(&asite.atom_id))
                        {
                            // Open a π bond on the acceptor if present, shifting formal charge onto the more electronegative terminal
                            let pi_partner = prod
                                .bonds
                                .iter()
                                .position(|b| b.order >= 2 && (b.from == a_id || b.to == a_id))
                                .map(|bidx| {
                                    let b = &mut prod.bonds[bidx];
                                    b.order = b.order.saturating_sub(1).max(1);
                                    if b.from == a_id { b.to } else { b.from }
                                });
                            if let Some(p_id) = pi_partner {
                                if let Some(da) = prod.atoms.iter_mut().find(|a| a.id == d_id) {
                                    da.formal_charge = da.formal_charge.saturating_add(1);
                                }
                                if let Some(pa) = prod.atoms.iter_mut().find(|a| a.id == p_id) {
                                    pa.formal_charge = pa.formal_charge.saturating_sub(1);
                                }
                            } else {
                                if let Some(da) = prod.atoms.iter_mut().find(|a| a.id == d_id) {
                                    da.formal_charge = da.formal_charge.saturating_add(1);
                                }
                                if let Some(aa) = prod.atoms.iter_mut().find(|a| a.id == a_id) {
                                    aa.formal_charge = aa.formal_charge.saturating_sub(1);
                                }
                            }
                            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            prod.bonds.push(BondEdge {
                                id: next_bid,
                                from: d_id,
                                to: a_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            refresh_l1_overlays(&mut prod);
                            let comps = split_connected_components(&prod);
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let mut smiles_list: Vec<String> =
                                    comps.iter().map(to_canonical_smiles).collect();
                                smiles_list.sort();
                                if seen_keys.insert(format!("fmo_polar:{}", smiles_list.join("+"))) {
                                    let formulas: Vec<String> =
                                        comps.iter().map(|c| compute_summary(c).formula).collect();
                                    let dg_est = (((min_gap - 7.5) * 14.0).clamp(-65.0, -8.0) * 10.0)
                                        .round()
                                        / 10.0;
                                    let kin = estimate_kinetic_barrier_bep(
                                        "nucleophilic_addition",
                                        dg_est,
                                        temp_k,
                                    );
                                    out.push(GraphRxnCandidate {
                                        kind: "fmo_polar_bond_formation".to_string(),
                                        label: format!(
                                            "前线轨道极性成键（{} HOMO #{} → {} LUMO #{}，ΔE = {:.2} eV）",
                                            compute_summary(donor_g).formula,
                                            ds.atom_id,
                                            compute_summary(acceptor_g).formula,
                                            asite.atom_id,
                                            min_gap
                                        ),
                                        reactant_indices: [i, j],
                                        catalyst_indices: Vec::new(),
                                        hazard_warning: None,
                                        product_graph: prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smiles_list,
                                        delta_g_kj_mol: Some(dg_est),
                                        delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                                        kinetic: Some(kin.kinetic_verdict),
                                    });
                                }
                            }
                        }
                    }
                }
                }
            }

            // --- Channel T: Pd/Ni-Catalyzed Cross-Coupling (Buchwald–Hartwig C–N & Suzuki–Miyaura C–C) ---
            let pd_ni_cat_idx = reactants.iter().enumerate().find_map(|(k, rg)| {
                if k == i || k == j {
                    return None;
                }
                if rg.atoms.iter().any(|a| matches!(a.atomic_num, 28 | 46)) {
                    Some(k)
                } else {
                    None
                }
            });
            if let Some(cat_idx) = pd_ni_cat_idx {
                let ar_x_bond = acceptor_g
                    .bonds
                    .iter()
                    .filter_map(|b| {
                        if b.order != 1 {
                            return None;
                        }
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        if a1.atomic_num == 6 && acc_arom.contains(&a1.id) && matches!(a2.atomic_num, 17 | 35 | 53) {
                            Some((b.id, a1.id, a2.id, a2.atomic_num))
                        } else if a2.atomic_num == 6 && acc_arom.contains(&a2.id) && matches!(a1.atomic_num, 17 | 35 | 53) {
                            Some((b.id, a2.id, a1.id, a1.atomic_num))
                        } else {
                            None
                        }
                    })
                    .max_by_key(|&(_, _, _, z)| z);
                if let Some((cx_bid, c_ar_id, x_id, x_z)) = ar_x_bond {
                    let cat_sym = reactants[cat_idx].atoms.iter().find(|a| matches!(a.atomic_num, 28 | 46)).map(|a| element_by_num(a.atomic_num).symbol).unwrap_or("Pd");
                    // T1) Buchwald–Hartwig C–N coupling: neutral nucleophilic N–H + Ar–X -> Ar–N + HX
                    // Prefer free amine N–H (no adjacent C=O / S=O) over resonance-deactivated amide/sulfonamide N–H.
                    let donor_nh_opt = donor_g
                        .atoms
                        .iter()
                        .filter(|a| {
                            a.atomic_num == 7
                                && a.formal_charge == 0
                                && a.implicit_h >= 1
                                && !donor_g.bonds.iter().any(|b| b.order >= 2 && (b.from == a.id || b.to == a.id))
                        })
                        .max_by_key(|a| {
                            let is_amide_or_sulfon = donor_g.bonds.iter().any(|b| {
                                if b.from != a.id && b.to != a.id {
                                    return false;
                                }
                                let other = if b.from == a.id { b.to } else { b.from };
                                let Some(oa) = donor_g.atoms.iter().find(|x| x.id == other) else {
                                    return false;
                                };
                                matches!(oa.atomic_num, 6 | 16)
                                    && donor_g.bonds.iter().any(|ob| {
                                        ob.order == 2
                                            && (ob.from == other || ob.to == other)
                                            && {
                                                let ox = if ob.from == other { ob.to } else { ob.from };
                                                donor_g.atoms.iter().any(|x| x.id == ox && x.atomic_num == 8)
                                            }
                                    })
                            });
                            if is_amide_or_sulfon { 1u8 } else { 2u8 }
                        });
                    if let Some(n_at) = donor_nh_opt {
                        let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&n_id), Some(&c_id), Some(&mx_id)) = (map0.get(&n_at.id), map1.get(&c_ar_id), map1.get(&x_id)) {
                            prod.bonds.retain(|b| !((b.from == c_id && b.to == mx_id) || (b.to == c_id && b.from == mx_id)));
                            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            prod.bonds.push(BondEdge { id: next_bid, from: c_id, to: n_id, order: 1, stereo: BondStereo::None });
                            if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == n_id) {
                                na.implicit_h = na.implicit_h.saturating_sub(1);
                            }
                            if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == mx_id) {
                                xa.implicit_h = xa.implicit_h.saturating_add(1);
                            }
                            let _ = cx_bid;
                            refresh_l1_overlays(&mut prod);
                            let mut comps = split_connected_components(&prod);
                            for c in &mut comps {
                                refresh_l1_overlays(c);
                            }
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let mut smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                smis.sort();
                                if seen_keys.insert(format!("bh:{}", smis.join("+"))) {
                                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                    out.push(GraphRxnCandidate {
                                        kind: "pd_cross_coupling".to_string(),
                                        label: format!("{cat_sym} 催化 Buchwald–Hartwig C–N 偶联（{} + {} → C–N + H{}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula, element_by_num(x_z).symbol),
                                        reactant_indices: [i, j],
                                        catalyst_indices: vec![cat_idx],
                                        hazard_warning: None,
                                        product_graph: prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smis,
                                        delta_g_kj_mol: Some(-65.0),
                                        delta_g_dagger_kj_mol: Some(62.0),
                                        kinetic: Some("room_temp_feasible".to_string()),
                                    });
                                }
                            }
                        }
                    }
                    // T2) Suzuki–Miyaura C–C coupling: Ar'–B(OR)2 / B(OH)2 + Ar–X -> Ar–Ar' + X–B(OR)2
                    let cb_bond = donor_g.bonds.iter().find_map(|b| {
                        if b.order != 1 {
                            return None;
                        }
                        let a1 = donor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = donor_g.atoms.iter().find(|a| a.id == b.to)?;
                        let (cid, bid) = if a1.atomic_num == 6 && a2.atomic_num == 5 {
                            (a1.id, a2.id)
                        } else if a2.atomic_num == 6 && a1.atomic_num == 5 {
                            (a2.id, a1.id)
                        } else {
                            return None;
                        };
                        let o_cnt = donor_g.bonds.iter().filter(|ob| ob.from == bid || ob.to == bid).filter(|ob| {
                            let o = if ob.from == bid { ob.to } else { ob.from };
                            donor_g.atoms.iter().any(|a| a.id == o && a.atomic_num == 8)
                        }).count();
                        if o_cnt >= 2 { Some((cid, bid)) } else { None }
                    });
                    if let Some((c_bor_id, b_atom_id)) = cb_bond {
                        let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&c2_id), Some(&b_id), Some(&c1_id), Some(&mx_id)) =
                            (map0.get(&c_bor_id), map0.get(&b_atom_id), map1.get(&c_ar_id), map1.get(&x_id))
                        {
                            prod.bonds.retain(|b| {
                                !((b.from == c1_id && b.to == mx_id) || (b.to == c1_id && b.from == mx_id))
                                    && !((b.from == c2_id && b.to == b_id) || (b.to == c2_id && b.from == b_id))
                            });
                            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            prod.bonds.push(BondEdge { id: next_bid, from: c1_id, to: c2_id, order: 1, stereo: BondStereo::None });
                            prod.bonds.push(BondEdge { id: next_bid + 1, from: b_id, to: mx_id, order: 1, stereo: BondStereo::None });
                            refresh_l1_overlays(&mut prod);
                            let mut comps = split_connected_components(&prod);
                            for c in &mut comps {
                                refresh_l1_overlays(c);
                            }
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let mut smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                smis.sort();
                                if seen_keys.insert(format!("suz:{}", smis.join("+"))) {
                                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                    out.push(GraphRxnCandidate {
                                        kind: "pd_cross_coupling".to_string(),
                                        label: format!("{cat_sym} 催化 Suzuki–Miyaura C–C 偶联（{} + {}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula),
                                        reactant_indices: [i, j],
                                        catalyst_indices: vec![cat_idx],
                                        hazard_warning: None,
                                        product_graph: prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smis,
                                        delta_g_kj_mol: Some(-78.0),
                                        delta_g_dagger_kj_mol: Some(65.0),
                                        kinetic: Some("room_temp_feasible".to_string()),
                                    });
                                }
                            }
                        }
                    }
                }
            } else {
                // T1b) Reagent-stripped Buchwald–Hartwig / Ullmann C–N cross-coupling (Ar–Br/I or hetAr–Cl + H–NR1R2 -> Ar–NR1R2 + HX)
                // Only runs at low priority (`reagent_stripped_cross_coupling`) so uncatalyzed spontaneous reactions always win.
                let acc_has_ring_n = acc_arom.iter().any(|&aid| acceptor_g.atoms.iter().any(|a| a.id == aid && a.atomic_num == 7));
                let ar_x_cn = acceptor_g
                    .bonds
                    .iter()
                    .filter_map(|b| {
                        if b.order != 1 { return None; }
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        let (c_id, x_id, x_z) = if a1.atomic_num == 6 && acc_arom.contains(&a1.id) && matches!(a2.atomic_num, 17 | 35 | 53) {
                            (a1.id, a2.id, a2.atomic_num)
                        } else if a2.atomic_num == 6 && acc_arom.contains(&a2.id) && matches!(a1.atomic_num, 17 | 35 | 53) {
                            (a2.id, a1.id, a1.atomic_num)
                        } else {
                            return None;
                        };
                        if x_z == 17 && !acc_has_ring_n && acceptor_g.atoms.len() < 7 {
                            return None;
                        }
                        Some((c_id, x_id, x_z))
                    })
                    .max_by_key(|&(_, _, z)| z);
                if let Some((c_ar_id, x_id, x_z)) = ar_x_cn {
                    let donor_nh_opt = donor_g
                        .atoms
                        .iter()
                        .filter(|a| {
                            a.atomic_num == 7
                                && a.formal_charge == 0
                                && a.implicit_h >= 1
                                && !donor_g.bonds.iter().any(|b| b.order >= 2 && (b.from == a.id || b.to == a.id))
                        })
                        .max_by_key(|a| {
                            let is_arom_n = ctx.donor_arom.contains(&a.id);
                            let is_amide_or_sulfon = donor_g.bonds.iter().any(|b| {
                                if b.from != a.id && b.to != a.id { return false; }
                                let other = if b.from == a.id { b.to } else { b.from };
                                let Some(oa) = donor_g.atoms.iter().find(|x| x.id == other) else { return false };
                                matches!(oa.atomic_num, 6 | 16)
                                    && donor_g.bonds.iter().any(|ob| {
                                        ob.order == 2 && (ob.from == other || ob.to == other) && {
                                            let ox = if ob.from == other { ob.to } else { ob.from };
                                            donor_g.atoms.iter().any(|x| x.id == ox && x.atomic_num == 8)
                                        }
                                    })
                            });
                            if !is_arom_n && !is_amide_or_sulfon { 3u8 } else if is_arom_n { 2u8 } else { 1u8 }
                        });
                    if let Some(n_at) = donor_nh_opt {
                        let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&n_id), Some(&c_id), Some(&mx_id)) = (map0.get(&n_at.id), map1.get(&c_ar_id), map1.get(&x_id)) {
                            prod.bonds.retain(|b| !((b.from == c_id && b.to == mx_id) || (b.to == c_id && b.from == mx_id)));
                            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            prod.bonds.push(BondEdge { id: next_bid, from: c_id, to: n_id, order: 1, stereo: BondStereo::None });
                            if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == n_id) {
                                na.implicit_h = na.implicit_h.saturating_sub(1);
                            }
                            if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == mx_id) {
                                xa.implicit_h = xa.implicit_h.saturating_add(1);
                            }
                            refresh_l1_overlays(&mut prod);
                            let mut comps = split_connected_components(&prod);
                            for c in &mut comps { refresh_l1_overlays(c); }
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let mut smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                smis.sort();
                                if seen_keys.insert(format!("bh_rs:{}", smis.join("+"))) {
                                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                    out.push(GraphRxnCandidate {
                                        kind: "reagent_stripped_cross_coupling".to_string(),
                                        label: format!("Buchwald–Hartwig C–N 交叉偶联（{} + {} → C–N + H{}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula, element_by_num(x_z).symbol),
                                        reactant_indices: [i, j],
                                        catalyst_indices: Vec::new(),
                                        hazard_warning: None,
                                        product_graph: prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smis,
                                        delta_g_kj_mol: Some(-58.0),
                                        delta_g_dagger_kj_mol: Some(68.0),
                                        kinetic: Some("room_temp_feasible".to_string()),
                                    });
                                }
                            }
                        }
                    }
                }
                // T2b) Reagent-stripped Suzuki–Miyaura C–C coupling (Ar-B(OR)2 / B(OH)2 + Ar'-Br/I -> Ar-Ar' + X-B(OR)2)
                let ar_x_bond = acceptor_g
                    .bonds
                    .iter()
                    .filter_map(|b| {
                        if b.order != 1 { return None; }
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        if a1.atomic_num == 6 && acc_arom.contains(&a1.id) && matches!(a2.atomic_num, 35 | 53) {
                            Some((a1.id, a2.id, a2.atomic_num))
                        } else if a2.atomic_num == 6 && acc_arom.contains(&a2.id) && matches!(a1.atomic_num, 35 | 53) {
                            Some((a2.id, a1.id, a1.atomic_num))
                        } else {
                            None
                        }
                    })
                    .max_by_key(|&(_, _, z)| z);
                let cb_bond = donor_g.bonds.iter().find_map(|b| {
                    if b.order != 1 { return None; }
                    let a1 = donor_g.atoms.iter().find(|a| a.id == b.from)?;
                    let a2 = donor_g.atoms.iter().find(|a| a.id == b.to)?;
                    let (cid, bid) = if a1.atomic_num == 6 && a2.atomic_num == 5 { (a1.id, a2.id) }
                        else if a2.atomic_num == 6 && a1.atomic_num == 5 { (a2.id, a1.id) }
                        else { return None; };
                    let o_cnt = donor_g.bonds.iter().filter(|ob| ob.from == bid || ob.to == bid).filter(|ob| {
                        let o = if ob.from == bid { ob.to } else { ob.from };
                        donor_g.atoms.iter().any(|a| a.id == o && a.atomic_num == 8)
                    }).count();
                    if o_cnt >= 2 { Some((cid, bid)) } else { None }
                });
                if let (Some((c_ar_id, x_id, _)), Some((c_bor_id, b_atom_id))) = (ar_x_bond, cb_bond) {
                    let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                    if let (Some(&c2_id), Some(&b_id), Some(&c1_id), Some(&mx_id)) =
                        (map0.get(&c_bor_id), map0.get(&b_atom_id), map1.get(&c_ar_id), map1.get(&x_id))
                    {
                        prod.bonds.retain(|b| {
                            !((b.from == c1_id && b.to == mx_id) || (b.to == c1_id && b.from == mx_id))
                                && !((b.from == c2_id && b.to == b_id) || (b.to == c2_id && b.from == b_id))
                        });
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        prod.bonds.push(BondEdge { id: next_bid, from: c1_id, to: c2_id, order: 1, stereo: BondStereo::None });
                        prod.bonds.push(BondEdge { id: next_bid + 1, from: b_id, to: mx_id, order: 1, stereo: BondStereo::None });
                        refresh_l1_overlays(&mut prod);
                        let mut comps = split_connected_components(&prod);
                        for c in &mut comps { refresh_l1_overlays(c); }
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smis.sort();
                            if seen_keys.insert(format!("suz_np:{}", smis.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "pd_cross_coupling".to_string(),
                                    label: format!("Suzuki–Miyaura C–C 偶联（{} + {}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smis,
                                    delta_g_kj_mol: Some(-62.0),
                                    delta_g_dagger_kj_mol: Some(65.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }
                }
            }
}
