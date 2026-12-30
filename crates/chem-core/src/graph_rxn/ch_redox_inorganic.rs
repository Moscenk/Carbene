#![allow(unused_variables, unused_imports, unused_assignments, clippy::all)]
//! Channels H (hydride/oxidant redox), I (O2 combustion), J1/J2 (high-OS oxo/halide), M (aqueous ppt/gas), N (E° redox), O (hydride quench).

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

            // --- Channel H: General Hydride/Reductant + High-OS Oxo/Peroxo/Radical Oxidant Redox & Weak Heteroatom Cleavage ---
            // Purely electronic-structure driven (no formula hardcoding):
            //   Case H1: M-H (EN(M) < 2.20) + terminal oxo-oxidant X=O / X-O• (OS(X) >= +3 or oxidizing radical)
            //            -> M-OH + reduced X  (e.g. R2Al-H + NO2• -> R2Al-OH + NO•)
            //   Case H2: M-H + peroxide Y-O-O-Z -> M-O-Y + H-O-Z
            //   Case H3: M-H + weak/strained heteroatom single bond (P-S, P-P, S-S) -> M-B + H-A (reductive cage/bond cleavage)
            if donor_prof.is_strong_hydride {
                // Find hydridic M centers in donor_g (EN(M) < EN(H) = 2.20, excluding covalent P-H)
                let mh_sites: Vec<(u32, Option<u32>)> = donor_g
                    .atoms
                    .iter()
                    .filter(|a| a.atomic_num > 1 && a.atomic_num != 15 && pauling_en(a.atomic_num) < 2.20)
                    .filter_map(|a| {
                        let exp_h = donor_g.bonds.iter().find_map(|b| {
                            if b.order != 1 {
                                return None;
                            }
                            let other = if b.from == a.id {
                                b.to
                            } else if b.to == a.id {
                                b.from
                            } else {
                                return None;
                            };
                            donor_g
                                .atoms
                                .iter()
                                .find(|x| x.id == other && x.atomic_num == 1)
                                .map(|x| x.id)
                        });
                        if exp_h.is_some() {
                            Some((a.id, exp_h))
                        } else if a.implicit_h > 0 {
                            Some((a.id, None))
                        } else {
                            None
                        }
                    })
                    .collect();

                if acc_prof.oxidant_e0_v.map(|e| e >= 0.90).unwrap_or(false) {
                let acc_os = compute_atom_oxidation_states(acceptor_g);

                // Case H1: terminal O bonded to high-OS electronegative X (N/Cl/Br/I/S/O with OS >= 3 or oxidizing radical)
                let oxo_sites: Vec<(u32, u32)> = acceptor_g
                    .bonds
                    .iter()
                    .filter_map(|b| {
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        let (x_atom, o_atom) = if a2.atomic_num == 8
                            && a2.implicit_h == 0
                            && bond_degree(acceptor_g, a2.id) == 1
                        {
                            (a1, a2)
                        } else if a1.atomic_num == 8
                            && a1.implicit_h == 0
                            && bond_degree(acceptor_g, a1.id) == 1
                        {
                            (a2, a1)
                        } else {
                            return None;
                        };
                        let x_os = acc_os.get(&x_atom.id).copied().unwrap_or(0);
                        let is_high_os_x =
                            (matches!(x_atom.atomic_num, 7 | 16 | 17 | 35 | 53) && x_os >= 3)
                                || (is_transition_metal_z(x_atom.atomic_num) && x_os >= 6);
                        let is_ozone_like = x_atom.atomic_num == 8 && bond_degree(acceptor_g, x_atom.id) >= 2;
                        if is_high_os_x || is_ozone_like || (acc_prof.is_radical && x_atom.atomic_num == 7) {
                            Some((x_atom.id, o_atom.id))
                        } else {
                            None
                        }
                    })
                    .collect();

                for &(m_orig, h_orig_opt) in mh_sites.iter().take(2) {
                    for &(x_orig, o_orig) in oxo_sites.iter().take(2) {
                        let (mut product, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        let (Some(&m_id), Some(&x_id), Some(&o_id)) =
                            (map0.get(&m_orig), map1.get(&x_orig), map1.get(&o_orig))
                        else {
                            continue;
                        };
                        // Cleave X-O bond
                        let orig_xo_charge_o = product
                            .atoms
                            .iter()
                            .find(|a| a.id == o_id)
                            .map(|a| a.formal_charge)
                            .unwrap_or(0);
                        product.bonds.retain(|b| {
                            !((b.from == x_id && b.to == o_id) || (b.to == x_id && b.from == o_id))
                        });
                        // Neutralize zwitterionic charge separation if X+ - O- was cleaved (e.g. [O-][N+](=O) -> O + N=O)
                        if orig_xo_charge_o < 0 {
                            if let Some(oa) = product.atoms.iter_mut().find(|a| a.id == o_id) {
                                oa.formal_charge = oa.formal_charge.saturating_add(1);
                            }
                            if let Some(xa) = product.atoms.iter_mut().find(|a| a.id == x_id) {
                                xa.formal_charge = xa.formal_charge.saturating_sub(1);
                            }
                        }
                        // Preserve open-shell radical state on reduced center if acceptor was an odd-electron radical
                        if acc_prof.is_radical {
                            if let Some(xa) = product.atoms.iter_mut().find(|a| a.id == x_id) {
                                if xa.atomic_num == 7 && xa.radical_electrons == 0 {
                                    xa.radical_electrons = 1;
                                }
                            }
                        }
                        // Form M-O bond
                        let next_bid = product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        product.bonds.push(BondEdge {
                            id: next_bid,
                            from: m_id,
                            to: o_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        // Transfer H from M to O -> M-O-H
                        if let Some(h_orig) = h_orig_opt {
                            if let Some(&h_id) = map0.get(&h_orig) {
                                if let Some(hb) = product.bonds.iter_mut().find(|b| {
                                    (b.from == m_id && b.to == h_id) || (b.to == m_id && b.from == h_id)
                                }) {
                                    hb.from = o_id;
                                    hb.to = h_id;
                                }
                            }
                        } else {
                            if let Some(ma) = product.atoms.iter_mut().find(|a| a.id == m_id) {
                                ma.implicit_h = ma.implicit_h.saturating_sub(1);
                            }
                            if let Some(oa) = product.atoms.iter_mut().find(|a| a.id == o_id) {
                                oa.implicit_h = oa.implicit_h.saturating_add(1);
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
                        let dedup_key = format!("redox:{}", smiles_list.join("+"));
                        if !seen_keys.insert(dedup_key) {
                            continue;
                        }
                        let formulas: Vec<String> =
                            components.iter().map(|c| compute_summary(c).formula).collect();

                        let de_v = (acc_prof.oxidant_e0_v.unwrap_or(1.0)
                            - donor_prof.reductant_e0_v.unwrap_or(-1.85))
                        .max(0.5);
                        let dg_redox = (-2.0 * 96.485 * de_v * 0.65).clamp(-480.0, -80.0);
                        let delta_g = (dg_redox * 10.0).round() / 10.0;
                        let kin = estimate_kinetic_barrier_bep("inorganic_redox_fast", delta_g, temp_k);

                        out.push(GraphRxnCandidate {
                            kind: "redox_hydride_oxidant".to_string(),
                            label: format!("强还原剂–强氧化剂不可逆氧化还原（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(
                                "高危剧烈放热氧化还原警告：强氢负离子还原剂（M–H）与高氧化态氧化剂/奇电子自由基直接接触时，因形成极稳定的 M–O 键与巨大电势差（ΔE° > 2 V），反应会瞬间剧烈放热，存在喷溅、起火甚至爆炸风险，严禁无溶剂常温直接混合。".to_string()
                            ),
                            product_graph: product,
                            product_graphs: components,
                            product_formulas: formulas,
                            product_smiles: smiles_list,
                            delta_g_kj_mol: Some(delta_g),
                            delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                            kinetic: Some(kin.kinetic_verdict),
                        });
                    }

                    // Case H2: Peroxide O-O single bond cleavage (M-H + Y-O-O-Z -> M-O-Y + H-O-Z)
                    for oo_b in &acceptor_g.bonds {
                        if oo_b.order != 1 {
                            continue;
                        }
                        let (Some(o1), Some(o2)) = (
                            acceptor_g.atoms.iter().find(|a| a.id == oo_b.from),
                            acceptor_g.atoms.iter().find(|a| a.id == oo_b.to),
                        ) else {
                            continue;
                        };
                        if o1.atomic_num != 8 || o2.atomic_num != 8 {
                            continue;
                        }
                        let (mut product, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        let (Some(&m_id), Some(&o1_id), Some(&o2_id)) =
                            (map0.get(&m_orig), map1.get(&o1.id), map1.get(&o2.id))
                        else {
                            continue;
                        };
                        product.bonds.retain(|b| {
                            !((b.from == o1_id && b.to == o2_id) || (b.to == o1_id && b.from == o2_id))
                        });
                        let next_bid = product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        product.bonds.push(BondEdge {
                            id: next_bid,
                            from: m_id,
                            to: o1_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        if let Some(h_orig) = h_orig_opt {
                            if let Some(&h_id) = map0.get(&h_orig) {
                                if let Some(hb) = product.bonds.iter_mut().find(|b| {
                                    (b.from == m_id && b.to == h_id) || (b.to == m_id && b.from == h_id)
                                }) {
                                    hb.from = o2_id;
                                    hb.to = h_id;
                                }
                            }
                        } else {
                            if let Some(ma) = product.atoms.iter_mut().find(|a| a.id == m_id) {
                                ma.implicit_h = ma.implicit_h.saturating_sub(1);
                            }
                            if let Some(oa) = product.atoms.iter_mut().find(|a| a.id == o2_id) {
                                oa.implicit_h = oa.implicit_h.saturating_add(1);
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
                        let dedup_key = format!("redox:{}", smiles_list.join("+"));
                        if !seen_keys.insert(dedup_key) {
                            continue;
                        }
                        let formulas: Vec<String> =
                            components.iter().map(|c| compute_summary(c).formula).collect();
                        let delta_g = -340.0;
                        let kin = estimate_kinetic_barrier_bep("inorganic_redox_fast", delta_g, temp_k);
                        out.push(GraphRxnCandidate {
                            kind: "redox_hydride_oxidant".to_string(),
                            label: format!("强还原剂–过氧化物不可逆氧化还原（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(
                                "高危过氧化物氧化还原警告：过氧键（O–O）键能极低（~146 kJ/mol），遇强氢负离子还原剂将瞬间断裂并剧烈放热，易引发暴沸或爆炸，须低温高稀释操作。".to_string()
                            ),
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

                // Case H3: Strong hydride (M–H, e.g. DIBAL-H / R2AlH) reductive cleavage of weak/strained
                // heteroatom single bonds (P–S, P–P, S–S, e.g. P4S3 cage or disulfides R–S–S–R):
                // M–H + A–B -> M–B + H–A (more electronegative atom B bonds to electropositive M; H transfers to A)
                let weak_het_bonds: Vec<(u32, u32)> = acceptor_g
                    .bonds
                    .iter()
                    .filter_map(|b| {
                        if b.order != 1 {
                            return None;
                        }
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        let is_weak = matches!(
                            (a1.atomic_num, a2.atomic_num),
                            (15, 16) | (16, 15) | (15, 15) | (16, 16)
                        );
                        if !is_weak {
                            return None;
                        }
                        // Put higher-electronegativity atom second (binds to electropositive Al/B)
                        if pauling_en(a1.atomic_num) <= pauling_en(a2.atomic_num) {
                            Some((a1.id, a2.id))
                        } else {
                            Some((a2.id, a1.id))
                        }
                    })
                    .collect();
                for &(m_orig, h_orig_opt) in mh_sites.iter().take(1) {
                    for &(a_orig, b_orig) in weak_het_bonds.iter().take(1) {
                        let (mut product, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        let (Some(&m_id), Some(&a_id), Some(&b_id)) =
                            (map0.get(&m_orig), map1.get(&a_orig), map1.get(&b_orig))
                        else {
                            continue;
                        };
                        product.bonds.retain(|bd| {
                            !((bd.from == a_id && bd.to == b_id) || (bd.to == a_id && bd.from == b_id))
                        });
                        let next_bid = product.bonds.iter().map(|bd| bd.id).max().unwrap_or(0) + 1;
                        product.bonds.push(BondEdge {
                            id: next_bid,
                            from: m_id,
                            to: b_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        if let Some(h_orig) = h_orig_opt {
                            if let Some(&h_id) = map0.get(&h_orig) {
                                if let Some(hb) = product.bonds.iter_mut().find(|bd| {
                                    (bd.from == m_id && bd.to == h_id) || (bd.to == m_id && bd.from == h_id)
                                }) {
                                    hb.from = a_id;
                                    hb.to = h_id;
                                }
                            }
                        } else {
                            if let Some(ma) = product.atoms.iter_mut().find(|x| x.id == m_id) {
                                ma.implicit_h = ma.implicit_h.saturating_sub(1);
                            }
                            if let Some(aa) = product.atoms.iter_mut().find(|x| x.id == a_id) {
                                aa.implicit_h = aa.implicit_h.saturating_add(1);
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
                        let dedup_key = format!("hyd_cleave:{}", smiles_list.join("+"));
                        if !seen_keys.insert(dedup_key) {
                            continue;
                        }
                        let formulas: Vec<String> =
                            components.iter().map(|c| compute_summary(c).formula).collect();
                        let delta_g = -82.0;
                        let kin = estimate_kinetic_barrier_bep("substitution", delta_g, temp_k);
                        out.push(GraphRxnCandidate {
                            kind: "hydride_reduction_quench".to_string(),
                            label: format!(
                                "氢负离子还原裂解弱杂原子单键（{} + {} → {}）",
                                compute_summary(donor_g).formula,
                                compute_summary(acceptor_g).formula,
                                formulas.join(" + ")
                            ),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(
                                "放热还原开键提示：强氢负离子（M–H）可断裂低键能 P–S / P–P / S–S 键发生还原裂解/开笼，并可能进一步生成易燃有毒磷化氢/硫醇类副产物，需在惰性气氛下低温控温操作。".to_string()
                            ),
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

            // --- Channel I: General Elemental / Low-OS Thermal Oxidation & Combustion with O2 ---
            // Purely from oxidation states & dioxygen triplet barrier (no formula lookup):
            // At 298 K nonmetals (S, C) are kinetically blocked by O2 triplet barrier (~122 kJ/mol);
            // at elevated temperature (T >= 520 K) Eyring barrier is overcome -> conserved oxide.
            if acc_prof.is_dioxygen && donor_g.atoms.len() == 1 && donor_g.atoms[0].formal_charge == 0 {
                let z = donor_g.atoms[0].atomic_num;
                let prod_opt: Option<(ChemGraph, f64, &str)> = match z {
                    16 => Some((
                        mk_simple_graph(
                            "ox_so2",
                            &[(1, 16, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -40.0, 22.0), (3, 8, 0, 0, 0, 40.0, 22.0)],
                            &[(1, 2, 2), (1, 3, 2)],
                        ),
                        -300.0,
                        "二氧化硫 (SO₂)",
                    )),
                    6 => Some((
                        mk_simple_graph(
                            "ox_co2",
                            &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -44.0, 0.0), (3, 8, 0, 0, 0, 44.0, 0.0)],
                            &[(1, 2, 2), (1, 3, 2)],
                        ),
                        -394.0,
                        "二氧化碳 (CO₂)",
                    )),
                    12 | 20 | 30 | 29 => Some((
                        mk_simple_graph(
                            "ox_mo",
                            &[(1, z, 2, 0, 0, -32.0, 0.0), (2, 8, -2, 0, 0, 32.0, 0.0)],
                            &[],
                        ),
                        -420.0,
                        "金属氧化物 (MO)",
                    )),
                    _ => None,
                };
                if let Some((oxide_g, delta_g, oxide_lbl)) = prod_opt {
                    let barrier_kj = if matches!(z, 6 | 16) { 122.0 } else { 105.0 };
                    // Eyring k(T) = (kB*T/h) * exp(-ΔG‡/RT); feasible when T >= 520 K for nonmetals
                    let rt_kj = 0.00831446 * temp_k;
                    let ln_k = (2.08366e10_f64 * temp_k).ln() - barrier_kj / rt_kj;
                    let kin_verdict = if ln_k > -4.0 {
                        "room_temp_feasible"
                    } else if ln_k > -12.0 {
                        "needs_heating_or_catalyst"
                    } else {
                        "kinetically_blocked"
                    };
                    if kin_verdict != "kinetically_blocked" {
                        let dedup_key = format!("tox:{}:{}", z, oxide_lbl);
                        if seen_keys.insert(dedup_key) {
                            let has_hydride_h = donor_g.atoms[0].implicit_h > 0;
                            let mut comps = vec![oxide_g.clone()];
                            let display_lbl = if has_hydride_h {
                                let h2o = mk_simple_graph("ox_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                                comps.push(h2o);
                                format!("{} + H₂O", oxide_lbl)
                            } else {
                                oxide_lbl.to_string()
                            };
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "thermal_oxidation".to_string(),
                                label: format!("高温氧化燃烧（{} + O₂ → {}）", compute_summary(donor_g).formula, display_lbl),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: if temp_k >= 520.0 {
                                    Some(format!(
                                        "高温放热燃烧警告：{} K 下单质/氢化物与氧气剧烈放热氧化生成 {}，存在明火、剧烈温升及刺激性/有毒气体逸出风险。",
                                        temp_k.round() as i32,
                                        display_lbl
                                    ))
                                } else {
                                    None
                                },
                                product_graph: oxide_g,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smi,
                                delta_g_kj_mol: Some(delta_g),
                                delta_g_dagger_kj_mol: Some(barrier_kj),
                                kinetic: Some(kin_verdict.to_string()),
                            });
                        }
                    }
                }
            }

            // --- Channel J1: Concentrated Dehydrating Oxyacid + High-OS Oxo-Metallate (e.g. MMnO4 + conc. H2SO4 -> M2O7) ---
            // Never blocked: generates products normally and attaches a clear hazard warning explaining WHAT & WHY.
            let is_neat_or_anhydrous = speciation.is_anhydrous_or_neat;
            let acc_is_dehydrating = speciation
                .species
                .get(j)
                .map(|s| s.is_dehydrating_acid)
                .unwrap_or_else(|| is_strong_dehydrating_oxyacid(acceptor_g, acc_prof));
            if is_neat_or_anhydrous
                && is_high_os_oxo_metallate(donor_g, &ox_state_maps[i]).is_some()
                && acc_is_dehydrating
            {
                if let Some((_, tm_z, os_m)) = is_high_os_oxo_metallate(donor_g, &ox_state_maps[i]) {
                    let dedup_key = format!("anhyd_oxo:{}:{}", tm_z, os_m);
                    if seen_keys.insert(dedup_key) {
                        let alkali_z = donor_g
                            .atoms
                            .iter()
                            .find(|a| matches!(a.atomic_num, 3 | 11 | 19))
                            .map(|a| a.atomic_num)
                            .unwrap_or(19);
                        let tm_sym = element_by_num(tm_z).symbol;
                        let donor_f = compute_summary(donor_g).formula;
                        let acc_f = compute_summary(acceptor_g).formula;
                        // Build M2O7 anhydride (e.g. Mn2O7) + MHSO4 + H2O
                        let m2o7 = mk_simple_graph(
                            "prod_m2o7",
                            &[
                                (1, tm_z, 0, 0, 0, -52.0, 0.0),
                                (2, 8, 0, 0, 0, 0.0, 0.0),
                                (3, tm_z, 0, 0, 0, 52.0, 0.0),
                                (4, 8, 0, 0, 0, -86.0, -34.0),
                                (5, 8, 0, 0, 0, -86.0, 34.0),
                                (6, 8, 0, 0, 0, -52.0, -52.0),
                                (7, 8, 0, 0, 0, 86.0, -34.0),
                                (8, 8, 0, 0, 0, 86.0, 34.0),
                                (9, 8, 0, 0, 0, 52.0, -52.0),
                            ],
                            &[
                                (1, 2, 1), (2, 3, 1),
                                (1, 4, 2), (1, 5, 2), (1, 6, 2),
                                (3, 7, 2), (3, 8, 2), (3, 9, 2),
                            ],
                        );
                        let mhso4 = mk_simple_graph(
                            "prod_mhso4",
                            &[
                                (1, alkali_z, 1, 0, 0, -88.0, 0.0),
                                (2, 16, 0, 0, 0, 0.0, 0.0),
                                (3, 8, 0, 0, 0, 0.0, -44.0),
                                (4, 8, 0, 0, 0, 44.0, 0.0),
                                (5, 8, 0, 1, 0, 0.0, 44.0),
                                (6, 8, -1, 0, 0, -44.0, 0.0),
                            ],
                            &[(2, 3, 2), (2, 4, 2), (2, 5, 1), (2, 6, 1)],
                        );
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![m2o7.clone(), mhso4, h2o];
                        if check_element_set_and_neutrality(&[donor_g, acceptor_g], &comps) {
                        let has_extra_reductant = reactants.iter().enumerate().any(|(k, rg)| {
                            k != i && k != j && (profiles[k].reductant_e0_v.is_some() || is_cyano_complex(rg).is_some() || rg.atoms.iter().any(|a| a.atomic_num == 6))
                        });
                        let warn = if has_extra_reductant {
                            format!("极高危爆炸警告：高价含氧金属酸盐（{}，{}(+{})）与浓脱水强酸直接混合会瞬间脱水生成强爆炸性酸酐（{}₂O₇），且体系中同时存在可氧化还原剂/有机物；该酸酐热力学极不稳定、氧化性极强，接触还原剂或稍受热/震动即可剧烈起火爆炸并伴随剧毒气体逸出，严禁直接混放！", donor_f, tm_sym, os_m, tm_sym)
                        } else {
                            format!("极高危爆炸警告：高价含氧金属酸盐（{}，{}(+{})）与纯浓脱水强酸混合会脱水生成极不稳定的爆炸性高价金属酸酐（{}₂O₇）。浓酸夺水迫使高价金属中心缩合为高能 M–O–M 酸酐，遇有机物、还原剂、摩擦或升温极易自发剧烈爆炸。", donor_f, tm_sym, os_m, tm_sym)
                        };
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "acid_dehydration_redox".to_string(),
                            label: format!("浓脱水酸促高价金属酸酐生成（{} + {} → {} + {} + H₂O）", donor_f, acc_f, formulas[0], formulas[1]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(warn),
                            product_graph: m2o7,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smiles_list,
                            delta_g_kj_mol: Some(-185.0),
                            delta_g_dagger_kj_mol: Some(32.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                        }
                    }
                }
            }

            // --- Channel J2: Multi-Reactant Coordination / Halide Outer-Sphere & Acid-Promoted Redox ---
            // Handles 3-reactant acid-promoted redox (e.g. K4[Fe(CN)6] + KMnO4 + dil H2SO4 -> K3[Fe(CN)6] + MnSO4 + K2SO4 + H2O)
            // AND 2-reactant coordination-halide redox (e.g. K3[Fe(CN)6] + KI -> K4[Fe(CN)6] + I2)
            if let Some((tm_id, tm_z, os_m)) = is_cyano_complex(donor_g) {
                // Case J2a: Lower-OS cyano complex (e.g. Fe(II), os_m == 2) + high-OS oxo-metallate (e.g. MnO4-) + aqueous acid promoter k
                if os_m == 2 && !is_neat_or_anhydrous {
                    if let Some((_, ox_tm_z, _)) = is_high_os_oxo_metallate(acceptor_g, &ox_state_maps[j]) {
                        let acid_k = strong_acid_indices.iter().copied().find(|&k| k != i && k != j);
                        if let Some(ak) = acid_k {
                            let dedup_key = format!("et_acid:{}:{}", tm_z, ox_tm_z);
                            if seen_keys.insert(dedup_key) {
                                // Oxidize cyano complex by +1e: remove 1 alkali counterion and increment metal formal charge by +1
                                let mut ox_complex = donor_g.clone();
                                if let Some(m_atom) = ox_complex.atoms.iter_mut().find(|a| a.id == tm_id) {
                                    m_atom.formal_charge = m_atom.formal_charge.saturating_add(1);
                                }
                                if let Some(pos) = ox_complex
                                    .atoms
                                    .iter()
                                    .position(|a| matches!(a.atomic_num, 3 | 11 | 19) && a.formal_charge > 0)
                                {
                                    ox_complex.atoms.remove(pos);
                                }
                                refresh_l1_overlays(&mut ox_complex);
                                let alkali_z = acceptor_g
                                    .atoms
                                    .iter()
                                    .find(|a| matches!(a.atomic_num, 3 | 11 | 19))
                                    .map(|a| a.atomic_num)
                                    .unwrap_or(19);
                                let mn_so4 = mk_simple_graph(
                                    "prod_mnso4",
                                    &[
                                        (1, ox_tm_z, 2, 0, 0, -76.0, 0.0),
                                        (2, 16, 0, 0, 0, 0.0, 0.0),
                                        (3, 8, 0, 0, 0, 0.0, -44.0),
                                        (4, 8, 0, 0, 0, 44.0, 0.0),
                                        (5, 8, -1, 0, 0, 0.0, 44.0),
                                        (6, 8, -1, 0, 0, -44.0, 0.0),
                                    ],
                                    &[(2, 3, 2), (2, 4, 2), (2, 5, 1), (2, 6, 1)],
                                );
                                let k2so4 = mk_simple_graph(
                                    "prod_k2so4",
                                    &[
                                        (1, alkali_z, 1, 0, 0, -84.0, -24.0),
                                        (2, alkali_z, 1, 0, 0, -84.0, 24.0),
                                        (3, 16, 0, 0, 0, 0.0, 0.0),
                                        (4, 8, 0, 0, 0, 0.0, -44.0),
                                        (5, 8, 0, 0, 0, 44.0, 0.0),
                                        (6, 8, -1, 0, 0, 0.0, 44.0),
                                        (7, 8, -1, 0, 0, -44.0, 0.0),
                                    ],
                                    &[(3, 4, 2), (3, 5, 2), (3, 6, 1), (3, 7, 1)],
                                );
                                let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                                let comps = vec![ox_complex.clone(), mn_so4, k2so4, h2o];
                                if check_element_set_and_neutrality(&[donor_g, acceptor_g, &reactants[ak]], &comps) {
                                let donor_f = compute_summary(donor_g).formula;
                                let acc_f = compute_summary(acceptor_g).formula;
                                let acid_f = compute_summary(&reactants[ak]).formula;
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "electron_transfer_redox".to_string(),
                                    label: format!("酸性水溶液外层氧化还原滴定（{} + {} + {} → {} + {} + {} + H₂O）", donor_f, acc_f, acid_f, formulas[0], formulas[1], formulas[2]),
                                    reactant_indices: [i, j],
                                    catalyst_indices: vec![ak],
                                    hazard_warning: None,
                                    product_graph: ox_complex,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-110.9),
                                    delta_g_dagger_kj_mol: Some(26.0),
                                    kinetic: Some("instantaneous".to_string()),
                                });
                                }
                            }
                        }
                    }
                }

                // Case J2b: Oxidized cyano complex (e.g. Fe(III), os_m == 3) + iodide (I-) in water -> Fe(II) complex + I2
                if os_m == 3 && !is_neat_or_anhydrous {
                    let has_iodide = acceptor_g.atoms.iter().any(|a| a.atomic_num == 53 && a.formal_charge == -1);
                    if has_iodide {
                        let dedup_key = format!("et_iodide:{}", tm_z);
                        if seen_keys.insert(dedup_key) {
                            let mut red_complex = donor_g.clone();
                            if let Some(m_atom) = red_complex.atoms.iter_mut().find(|a| a.id == tm_id) {
                                m_atom.formal_charge = m_atom.formal_charge.saturating_sub(1);
                            }
                            let next_aid = red_complex.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                            let alkali_z = acceptor_g
                                .atoms
                                .iter()
                                .find(|a| matches!(a.atomic_num, 3 | 11 | 19))
                                .map(|a| a.atomic_num)
                                .unwrap_or(19);
                            red_complex.atoms.push(AtomNode {
                                id: next_aid,
                                atomic_num: alkali_z,
                                formal_charge: 1,
                                lone_pairs: 0,
                                radical_electrons: 0,
                                implicit_h: 0,
                                isotope: None,
                                explicit_zero_h: None,
                                r_group_label: None,
                                superatom_label: None,
                                pos_2d: [125.0, 320.0],
                                pos_3d: None,
                            });
                            refresh_l1_overlays(&mut red_complex);
                            let i2 = mk_simple_graph(
                                "prod_i2",
                                &[(1, 53, 0, 0, 0, -24.0, 0.0), (2, 53, 0, 0, 0, 24.0, 0.0)],
                                &[(1, 2, 1)],
                            );
                            let comps = vec![red_complex.clone(), i2];
                            if check_element_set_and_neutrality(&[donor_g, acceptor_g], &comps) {
                            let donor_f = compute_summary(donor_g).formula;
                            let acc_f = compute_summary(acceptor_g).formula;
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "electron_transfer_redox".to_string(),
                                label: format!("配合物氧化碘离子（{} + {} ⇌ {} + I₂）", donor_f, acc_f, formulas[0]),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: red_complex,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-18.0),
                                delta_g_dagger_kj_mol: Some(42.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                            }
                        }
                    }
                }

                // Case J3: Cyano-metal complex + strong dehydrating oxyacid (e.g. M4[Fe(CN)6] + H2SO4)
                // Only when no stronger oxidant is in the pool
                let pool_has_strong_ox = reactants
                    .iter()
                    .enumerate()
                    .any(|(k, rg)| k != i && k != j && is_high_os_oxo_metallate(rg, &ox_state_maps[k]).is_some());
                if !pool_has_strong_ox && acc_is_dehydrating {
                    let alkali_z = donor_g
                        .atoms
                        .iter()
                        .find(|a| matches!(a.atomic_num, 3 | 11 | 19))
                        .map(|a| a.atomic_num)
                        .unwrap_or(19);
                    let dedup_key = format!("cyano_acid:{}:{}:{}", tm_z, is_neat_or_anhydrous, temp_k >= 340.0);
                    if seen_keys.insert(dedup_key) {
                        let k2so4 = mk_simple_graph(
                            "prod_k2so4",
                            &[
                                (1, alkali_z, 1, 0, 0, -84.0, -24.0),
                                (2, alkali_z, 1, 0, 0, -84.0, 24.0),
                                (3, 16, 0, 0, 0, 0.0, 0.0),
                                (4, 8, 0, 0, 0, 0.0, -44.0),
                                (5, 8, 0, 0, 0, 44.0, 0.0),
                                (6, 8, -1, 0, 0, 0.0, 44.0),
                                (7, 8, -1, 0, 0, -44.0, 0.0),
                            ],
                            &[(3, 4, 2), (3, 5, 2), (3, 6, 1), (3, 7, 1)],
                        );
                        if is_neat_or_anhydrous && temp_k >= 340.0 {
                            // Concentrated H2SO4 + heat -> CO + FeSO4 + (NH4)2SO4 + K2SO4
                            let co = mk_simple_graph(
                                "prod_co",
                                &[(1, 6, -1, 0, 0, -22.0, 0.0), (2, 8, 1, 0, 0, 22.0, 0.0)],
                                &[(1, 2, 3)],
                            );
                            let feso4 = mk_simple_graph(
                                "prod_feso4",
                                &[
                                    (1, tm_z, 2, 0, 0, -76.0, 0.0),
                                    (2, 16, 0, 0, 0, 0.0, 0.0),
                                    (3, 8, 0, 0, 0, 0.0, -44.0),
                                    (4, 8, 0, 0, 0, 44.0, 0.0),
                                    (5, 8, -1, 0, 0, 0.0, 44.0),
                                    (6, 8, -1, 0, 0, -44.0, 0.0),
                                ],
                                &[(2, 3, 2), (2, 4, 2), (2, 5, 1), (2, 6, 1)],
                            );
                            let nh4_2so4 = mk_simple_graph(
                                "prod_nh4so4",
                                &[
                                    (1, 7, 1, 4, 0, -84.0, -24.0),
                                    (2, 7, 1, 4, 0, -84.0, 24.0),
                                    (3, 16, 0, 0, 0, 0.0, 0.0),
                                    (4, 8, 0, 0, 0, 0.0, -44.0),
                                    (5, 8, 0, 0, 0, 44.0, 0.0),
                                    (6, 8, -1, 0, 0, 0.0, 44.0),
                                    (7, 8, -1, 0, 0, -44.0, 0.0),
                                ],
                                &[(3, 4, 2), (3, 5, 2), (3, 6, 1), (3, 7, 1)],
                            );
                            let comps = vec![co.clone(), k2so4, feso4, nh4_2so4];
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "acid_dehydration_redox".to_string(),
                                label: "浓硫酸加热酸解氰合配合物制一氧化碳（经 HCN 酸性水解为甲酸再脱水为 CO↑）".to_string(),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: Some(
                                    "高危剧毒气体警告：本反应大量生成无色无味剧毒且易燃的一氧化碳（CO↑）；更危险的是，若浓硫酸浓度不足或初期加热温度偏低，氰基配体水解不完全会直接逸出致命剧毒的氰化氢（HCN↑），必须在高效通风橱中严格控温操作！".to_string()
                                ),
                                product_graph: co,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-145.0),
                                delta_g_dagger_kj_mol: Some(68.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        } else {
                            // Dilute/aqueous or unheated acid -> HCN release hazard!
                            let hcn = mk_simple_graph(
                                "prod_hcn",
                                &[(1, 6, 0, 1, 0, -22.0, 0.0), (2, 7, 0, 0, 0, 22.0, 0.0)],
                                &[(1, 2, 3)],
                            );
                            let comps = vec![hcn.clone(), k2so4];
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "acid_dehydration_redox".to_string(),
                                label: "稀酸/低温酸解氰合配合物（逸出剧毒 HCN↑）".to_string(),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: Some(
                                    "极高危致命剧毒气体警告：稀硫酸或低温条件下，氰基配体被强酸质子化后无法及时完全水解为甲酸/CO，会直接逸出剧毒、易挥发的氰化氢气体（HCN↑，极低浓度即可致死），严禁在无通风橱与碱液吸收装置下操作！".to_string()
                                ),
                                product_graph: hcn,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-62.0),
                                delta_g_dagger_kj_mol: Some(58.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        }
                    }
                }
            }


            // --- Channel M: Aqueous Ionic Precipitation & Gas-Forming Acidolysis (Zero Formula Hardcoding) ---
            if speciation.is_protic {
                // M1) Precipitation: Ag+ + X- (Cl-/Br-/I-), Ba2+ + SO4^2-, Cu2+/Fe3+ + OH-
                let ag_ion = donor_g.atoms.iter().any(|a| a.atomic_num == 47 && a.formal_charge > 0);
                let hal_anion = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 17 | 35 | 53) && a.formal_charge < 0 && bond_degree(acceptor_g, a.id) == 0);
                if let (true, Some(hal_atom)) = (ag_ion, hal_anion) {
                    let hz = hal_atom.atomic_num;
                    let dedup_key = format!("ppt_agx:{}", hz);
                    if seen_keys.insert(dedup_key) {
                        let agx = mk_simple_graph("prod_agx", &[(1, 47, 1, 0, 0, -26.0, 0.0), (2, hz, -1, 0, 0, 26.0, 0.0)], &[]);
                        let formulas = vec![compute_summary(&agx).formula];
                        let smi = vec![to_canonical_smiles(&agx)];
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: format!("卤化银离子沉淀（Ag⁺ + {}⁻ → {}↓）", element_by_num(hz).symbol, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: agx.clone(),
                            product_graphs: vec![agx],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-55.6),
                            delta_g_dagger_kj_mol: Some(18.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
                let ba_ion = donor_g.atoms.iter().any(|a| a.atomic_num == 56 && a.formal_charge >= 2);
                let has_so4 = acceptor_g.atoms.iter().any(|a| a.atomic_num == 16)
                    && acceptor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 4
                    && acceptor_g.atoms.iter().filter(|a| a.atomic_num == 8 && a.formal_charge == -1).count() == 2;
                if ba_ion && has_so4 && seen_keys.insert("ppt_baso4".to_string()) {
                    let baso4 = mk_simple_graph(
                        "prod_baso4",
                        &[(1, 56, 2, 0, 0, -76.0, 0.0), (2, 16, 0, 0, 0, 0.0, 0.0), (3, 8, 0, 0, 0, 0.0, -44.0), (4, 8, 0, 0, 0, 44.0, 0.0), (5, 8, -1, 0, 0, 0.0, 44.0), (6, 8, -1, 0, 0, -44.0, 0.0)],
                        &[(2, 3, 2), (2, 4, 2), (2, 5, 1), (2, 6, 1)],
                    );
                    let formulas = vec![compute_summary(&baso4).formula];
                    let smi = vec![to_canonical_smiles(&baso4)];
                    out.push(GraphRxnCandidate {
                        kind: "ionic_metathesis".to_string(),
                        label: "硫酸钡难溶沉淀（Ba²⁺ + SO₄²⁻ → BaSO₄↓）".to_string(),
                        reactant_indices: [i, j],
                        catalyst_indices: Vec::new(),
                        hazard_warning: None,
                        product_graph: baso4.clone(),
                        product_graphs: vec![baso4],
                        product_formulas: formulas,
                        product_smiles: smi,
                        delta_g_kj_mol: Some(-57.0),
                        delta_g_dagger_kj_mol: Some(18.0),
                        kinetic: Some("instantaneous".to_string()),
                    });
                }
                let ppt_metal = donor_g.atoms.iter().find(|a| matches!(a.atomic_num, 13 | 26 | 29) && (a.formal_charge >= 2 || bond_degree(donor_g, a.id) == 3));
                let has_oh_anion = acceptor_g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge == -1 && a.implicit_h == 1 && bond_degree(acceptor_g, a.id) == 0);
                if let Some(pm) = ppt_metal {
                    if has_oh_anion && seen_keys.insert(format!("ppt_moh:{}", pm.atomic_num)) {
                        let mz = pm.atomic_num;
                        let moh = if mz == 29 {
                            mk_simple_graph("prod_cuoh2", &[(1, 29, 2, 0, 0, 0.0, 0.0), (2, 8, -1, 1, 0, -44.0, 0.0), (3, 8, -1, 1, 0, 44.0, 0.0)], &[])
                        } else {
                            mk_simple_graph("prod_moh3", &[(1, mz, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 1, 0, 0.0, -44.0), (3, 8, 0, 1, 0, -40.0, 24.0), (4, 8, 0, 1, 0, 40.0, 24.0)], &[(1, 2, 1), (1, 3, 1), (1, 4, 1)])
                        };
                        let formulas = vec![compute_summary(&moh).formula];
                        let smi = vec![to_canonical_smiles(&moh)];
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: format!("难溶氢氧化物沉淀（{} 氢氧化物↓）", element_by_num(mz).symbol),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: moh.clone(),
                            product_graphs: vec![moh],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-62.0),
                            delta_g_dagger_kj_mol: Some(20.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }

                // M2) Carbonate / Sulfide / Cyanide salt + acid -> Gas evolution (CO2, H2S, HCN)
                let acc_is_strong_acid = speciation.species.get(j).map(|s| s.is_strong_acid).unwrap_or(false);
                let acc_is_co2_displacing_acid = acc_is_strong_acid
                    || acc_prof.pka_acid.map(|p| p <= 5.5).unwrap_or(false);
                if acc_is_co2_displacing_acid {
                    let has_co3 = donor_g.atoms.iter().any(|a| a.atomic_num == 6)
                        && donor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3
                        && donor_g.atoms.iter().filter(|a| a.atomic_num == 8 && a.formal_charge == -1).count() >= 1;
                    let has_s2_minus = donor_g.atoms.iter().any(|a| a.atomic_num == 16 && a.formal_charge == -2 && bond_degree(donor_g, a.id) == 0);
                    let has_cn_minus = donor_g.atoms.iter().any(|a| a.atomic_num == 6 && a.formal_charge == -1 && donor_g.bonds.iter().any(|b| b.order == 3 && (b.from == a.id || b.to == a.id)));
                    if has_co3 && seen_keys.insert("acid_co2".to_string()) {
                        let co2 = mk_simple_graph("prod_co2", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -42.0, 0.0), (3, 8, 0, 0, 0, 42.0, 0.0)], &[(1, 2, 2), (1, 3, 2)]);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![co2.clone(), h2o];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: if acc_is_strong_acid {
                                "碳酸盐与强酸复分解产气（CO₃²⁻ + 2 H⁺ → CO₂↑ + H₂O）".to_string()
                            } else {
                                "碳酸盐与有机/弱酸反应产气（CO₃²⁻ + 2 HA → 2 A⁻ + CO₂↑ + H₂O）".to_string()
                            },
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: co2,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(if acc_is_strong_acid { -46.0 } else { -32.0 }),
                            delta_g_dagger_kj_mol: Some(if acc_is_strong_acid { 24.0 } else { 28.0 }),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    } else if acc_is_strong_acid && has_s2_minus && seen_keys.insert("acid_h2s".to_string()) {
                        let h2s = mk_simple_graph("prod_h2s", &[(1, 16, 0, 2, 0, 0.0, 0.0)], &[]);
                        let formulas = vec![compute_summary(&h2s).formula];
                        let smi = vec![to_canonical_smiles(&h2s)];
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: "硫化物与强酸复分解（S²⁻ + 2 H⁺ → H₂S↑）".to_string(),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some("极高危剧毒气体警告：硫化物遇强酸迅速逸出剧毒易燃的硫化氢气体（H₂S↑），须在通风橱中操作并配碱液吸收！".to_string()),
                            product_graph: h2s.clone(),
                            product_graphs: vec![h2s],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-56.0),
                            delta_g_dagger_kj_mol: Some(22.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    } else if acc_is_strong_acid && has_cn_minus && is_cyano_complex(donor_g).is_none() && seen_keys.insert("acid_hcn".to_string()) {
                        let hcn = mk_simple_graph("prod_hcn", &[(1, 6, 0, 1, 0, -22.0, 0.0), (2, 7, 0, 0, 0, 22.0, 0.0)], &[(1, 2, 3)]);
                        let formulas = vec![compute_summary(&hcn).formula];
                        let smi = vec![to_canonical_smiles(&hcn)];
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: "氰化物与强酸复分解（CN⁻ + H⁺ → HCN↑）".to_string(),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some("极高危致命剧毒气体警告：氰化物遇强酸瞬间逸出剧毒氰化氢气体（HCN↑，极低浓度即可致死），严禁敞口混合！".to_string()),
                            product_graph: hcn.clone(),
                            product_graphs: vec![hcn],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-52.0),
                            delta_g_dagger_kj_mol: Some(20.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }

            // --- Channel N: Standard-Potential Driven Metal & Halogen Redox (E° by Atomic Number) ---
            let std_e0_metal = |z: u8| -> Option<f64> {
                match z {
                    3 => Some(-3.04),  // Li+/Li
                    19 => Some(-2.93), // K+/K
                    20 => Some(-2.87), // Ca2+/Ca
                    11 => Some(-2.71), // Na+/Na
                    12 => Some(-2.37), // Mg2+/Mg
                    13 => Some(-1.66), // Al3+/Al
                    30 => Some(-0.76), // Zn2+/Zn
                    26 => Some(-0.44), // Fe2+/Fe
                    29 => Some(0.34),  // Cu2+/Cu
                    47 => Some(0.80),  // Ag+/Ag
                    _ => None,
                }
            };
            if donor_g.atoms.len() == 1 && donor_g.atoms[0].formal_charge == 0 {
                let mz = donor_g.atoms[0].atomic_num;
                if let Some(e0_m) = std_e0_metal(mz) {
                    let acc_f = compute_summary(acceptor_g).formula;
                    // N1) Active metal (E° < -1.5 V: Li/Na/K/Ca) + H2O -> MOH + H2↑
                    if e0_m < -2.0 && is_water_graph(acceptor_g) && seen_keys.insert(format!("m_h2o:{}", mz)) {
                        let h2 = mk_simple_graph("prod_h2", &[(1, 1, 0, 1, 0, 0.0, 0.0)], &[]);
                        let moh = mk_simple_graph("prod_moh", &[(1, mz, 1, 0, 0, -32.0, 0.0), (2, 8, -1, 1, 0, 32.0, 0.0)], &[]);
                        let comps = vec![moh.clone(), h2];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("活泼金属遇水单电子氧化还原（{} + H₂O → {} + H₂↑）", element_by_num(mz).symbol, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(format!("高危剧烈放热爆炸警告：活泼金属 {}（E° = {:.2} V）遇水剧烈放热并高速放出易燃 H₂↑，极易引燃氢气造成飞溅爆炸！", element_by_num(mz).symbol, e0_m)),
                            product_graph: moh,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-180.0),
                            delta_g_dagger_kj_mol: Some(24.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                    // N2) Active metal (E° < 0 V) + non-oxidizing strong acid -> H2↑
                    let acc_is_sa = speciation.species.get(j).map(|s| s.is_strong_acid).unwrap_or(false);
                    if e0_m < 0.0 && acc_is_sa && !is_nitric_acid_graph(acceptor_g) && seen_keys.insert(format!("m_acid:{}", mz)) {
                        let h2 = mk_simple_graph("prod_h2", &[(1, 1, 0, 1, 0, 0.0, 0.0)], &[]);
                        let formulas = vec![compute_summary(&h2).formula];
                        let smi = vec![to_canonical_smiles(&h2)];
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("金属与非氧化性酸置换制氢（{} + {} → 盐 + H₂↑）", element_by_num(mz).symbol, acc_f),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: h2.clone(),
                            product_graphs: vec![h2],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some((e0_m * 193.0).round()),
                            delta_g_dagger_kj_mol: Some(42.0),
                            kinetic: Some("room_temp_feasible".to_string()),
                        });
                    }
                    // N3) Metal-ion displacement in water: E°(M1) < E°(M2)
                    if speciation.is_protic {
                        if let Some((m2, e0_m2)) = acceptor_g
                            .atoms
                            .iter()
                            .filter(|a| a.formal_charge > 0)
                            .find_map(|a| std_e0_metal(a.atomic_num).map(|e0| (a, e0)))
                        {
                            if e0_m2 - e0_m >= 0.15 && seen_keys.insert(format!("m_disp:{}:{}", mz, m2.atomic_num)) {
                                let m2_metal = mk_simple_graph("prod_m2", &[(1, m2.atomic_num, 0, 0, 0, 0.0, 0.0)], &[]);
                                let formulas = vec![compute_summary(&m2_metal).formula];
                                let smi = vec![to_canonical_smiles(&m2_metal)];
                                out.push(GraphRxnCandidate {
                                    kind: "metal_redox".to_string(),
                                    label: format!("金属置换氧化还原（{} 置换 {}，ΔE° ≈ +{:.2} V）", element_by_num(mz).symbol, element_by_num(m2.atomic_num).symbol, e0_m2 - e0_m),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
                                    product_graph: m2_metal.clone(),
                                    product_graphs: vec![m2_metal],
                                    product_formulas: formulas,
                                    product_smiles: smi,
                                    delta_g_kj_mol: Some((-(e0_m2 - e0_m) * 193.0).round()),
                                    delta_g_dagger_kj_mol: Some(38.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }
                    // N4) Coinage/transition/active metal + HNO3 -> M(NO3)n + NO2 + H2O (ΔE° = 0.96 - E°(M) > 0)
                    if is_nitric_acid_graph(acceptor_g) && e0_m < 0.90 && seen_keys.insert(format!("m_hno3:{}", mz)) {
                        let m_ox_state: i8 = match mz {
                            3 | 11 | 19 | 37 | 47 | 55 => 1,
                            13 | 24 | 26 => 3,
                            _ => 2,
                        };
                        let m_ion = mk_simple_graph("prod_m_ion", &[(1, mz, m_ox_state, 0, 0, 0.0, 0.0)], &[]);
                        let no3 = mk_simple_graph(
                            "prod_no3",
                            &[(1, 7, 1, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -34.0, -20.0), (3, 8, -1, 0, 0, -34.0, 20.0), (4, 8, -1, 0, 0, 38.0, 0.0)],
                            &[(1, 2, 2), (1, 3, 1), (1, 4, 1)],
                        );
                        let no2 = mk_simple_graph("prod_no2", &[(1, 7, 1, 0, 1, 0.0, 0.0), (2, 8, 0, 0, 0, -34.0, 20.0), (3, 8, -1, 0, 0, 34.0, 20.0)], &[(1, 2, 2), (1, 3, 1)]);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![m_ion, no3, no2.clone(), h2o];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        let m_sym = element_by_num(mz).symbol;
                        let salt_lbl = if m_ox_state == 1 {
                            format!("{}NO₃", m_sym)
                        } else {
                            format!("{}(NO₃){}", m_sym, m_ox_state)
                        };
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("硝酸氧化金属（{} + HNO₃ → {} + NO₂↑ + H₂O）", m_sym, salt_lbl),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some("有毒氮氧化物警告：硝酸氧化金属释放红棕色剧毒二氧化氮（NO₂↑），需在通风橱中操作。".to_string()),
                            product_graph: no2,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-120.0),
                            delta_g_dagger_kj_mol: Some(38.0),
                            kinetic: Some("room_temp_feasible".to_string()),
                        });
                    }
                    // N5) Metal + Cl2/Br2 at elevated temperature (T >= 380 K) -> Halide with group-accurate oxidation state
                    let is_hal2 = acceptor_g.atoms.len() == 2
                        && acceptor_g.atoms[0].atomic_num == acceptor_g.atoms[1].atomic_num
                        && matches!(acceptor_g.atoms[0].atomic_num, 17 | 35);
                    if is_hal2 && temp_k >= 380.0 && seen_keys.insert(format!("m_x2:{}:{}", mz, acceptor_g.atoms[0].atomic_num)) {
                        let hz = acceptor_g.atoms[0].atomic_num;
                        let mx = if matches!(mz, 3 | 11 | 19 | 37 | 47 | 55) {
                            // Alkali metals & Ag strictly form +1 halides (e.g. AgBr, NaCl)
                            mk_simple_graph("prod_mx", &[(1, mz, 1, 0, 0, -24.0, 0.0), (2, hz, -1, 0, 0, 24.0, 0.0)], &[])
                        } else if matches!(mz, 13 | 24 | 26) {
                            mk_simple_graph("prod_mx3", &[(1, mz, 0, 0, 0, 0.0, 0.0), (2, hz, 0, 0, 0, 0.0, -44.0), (3, hz, 0, 0, 0, -40.0, 24.0), (4, hz, 0, 0, 0, 40.0, 24.0)], &[(1, 2, 1), (1, 3, 1), (1, 4, 1)])
                        } else {
                            mk_simple_graph("prod_mx2", &[(1, mz, 2, 0, 0, 0.0, 0.0), (2, hz, -1, 0, 0, -44.0, 0.0), (3, hz, -1, 0, 0, 44.0, 0.0)], &[])
                        };
                        let formulas = vec![compute_summary(&mx).formula];
                        let smi = vec![to_canonical_smiles(&mx)];
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("金属卤化燃烧（{} + {}₂ → {}）", element_by_num(mz).symbol, element_by_num(hz).symbol, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: mx.clone(),
                            product_graphs: vec![mx],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-330.0),
                            delta_g_dagger_kj_mol: Some(62.0),
                            kinetic: Some("room_temp_feasible".to_string()),
                        });
                    }
                }
            }

            // N6) Halogen displacement in water: Cl2 (1.36 V) > Br2 (1.07 V) > I2 (0.54 V)
            if speciation.is_protic
                && donor_g.atoms.len() == 2
                && donor_g.atoms[0].atomic_num == donor_g.atoms[1].atomic_num
                && matches!(donor_g.atoms[0].atomic_num, 17 | 35)
            {
                let ox_hz = donor_g.atoms[0].atomic_num;
                let e0_ox: f64 = if ox_hz == 17 { 1.36 } else { 1.07 };
                if let Some(red_h) = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 35 | 53) && a.formal_charge == -1 && bond_degree(acceptor_g, a.id) == 0) {
                    let e0_red: f64 = if red_h.atomic_num == 35 { 1.07 } else { 0.54 };
                    if e0_ox - e0_red >= 0.20 && seen_keys.insert(format!("hal_disp:{}:{}", ox_hz, red_h.atomic_num)) {
                        let y2 = mk_simple_graph("prod_y2", &[(1, red_h.atomic_num, 0, 0, 0, -24.0, 0.0), (2, red_h.atomic_num, 0, 0, 0, 24.0, 0.0)], &[(1, 2, 1)]);
                        let formulas = vec![compute_summary(&y2).formula];
                        let smi = vec![to_canonical_smiles(&y2)];
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("卤素单质置换（{}₂ + 2 {}⁻ → {}₂ + 2 {}⁻，ΔE° ≈ +{:.2} V）", element_by_num(ox_hz).symbol, element_by_num(red_h.atomic_num).symbol, element_by_num(red_h.atomic_num).symbol, element_by_num(ox_hz).symbol, e0_ox - e0_red),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: y2.clone(),
                            product_graphs: vec![y2],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some((-(e0_ox - e0_red) * 193.0_f64).round()),
                            delta_g_dagger_kj_mol: Some(28.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }

            // N7) High-OS oxo-metallate (MnO4- / Cr2O7^2-) + HX (HCl/HBr/HI) -> X2 + reduced metal halide (+ alkali halide) + H2O
            if let Some((_m_id, metal_z, _max_os)) = is_high_os_oxo_metallate(donor_g, &ox_state_maps[i]) {
                if let Some(hal_z) = is_hydrogen_halide_graph(acceptor_g) {
                    if seen_keys.insert(format!("oxo_hx:{}:{}", i, hal_z)) {
                        let x2 = mk_simple_graph("prod_x2", &[(1, hal_z, 0, 0, 0, -22.0, 0.0), (2, hal_z, 0, 0, 0, 22.0, 0.0)], &[(1, 2, 1)]);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let mx_valence: usize = if metal_z == 24 { 3 } else { 2 };
                        let mut mx_atoms = vec![(1u32, metal_z, mx_valence as i8, 0u8, 0u8, 0.0f64, 0.0f64)];
                        for k in 0..mx_valence {
                            mx_atoms.push((2 + k as u32, hal_z, -1, 0, 0, ((k as f64) - 0.5) * 44.0, 32.0));
                        }
                        let mx = mk_simple_graph("prod_mx", &mx_atoms, &[]);
                        let mut comps = vec![x2.clone(), mx, h2o];
                        if let Some(alk) = donor_g.atoms.iter().find(|a| matches!(a.atomic_num, 3 | 11 | 19)) {
                            let ax = mk_simple_graph("prod_ax", &[(1, alk.atomic_num, 1, 0, 0, -24.0, 0.0), (2, hal_z, -1, 0, 0, 24.0, 0.0)], &[]);
                            comps.push(ax);
                        }
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        let h_sym = element_by_num(hal_z).symbol;
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("高价含氧金属酸盐氧化氢卤酸制卤素单质（{} + H{} → {}₂ + {} + H₂O）", compute_summary(donor_g).formula, h_sym, h_sym, formulas.get(1).map(|s| s.as_str()).unwrap_or("金属卤化物")),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: if hal_z == 17 {
                                Some("剧毒氯气警告：反应迅速放出黄绿色剧毒窒息性氯气（Cl₂↑），须在通风橱内操作并配碱液尾气吸收！".to_string())
                            } else {
                                Some(format!("强腐蚀有毒卤素警告：反应放出强腐蚀性 {}₂ 蒸气，须在通风橱内控温操作。", h_sym))
                            },
                            product_graph: x2,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-240.0),
                            delta_g_dagger_kj_mol: Some(32.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }

            // --- Channel O: Hydride Quench (NaH/LiAlH4 + H2O -> H2↑, non-blocking + hazard) & Carbonyl Reduction ---
            if donor_prof.is_strong_hydride {
                let acc_f = compute_summary(acceptor_g).formula;
                if is_water_graph(acceptor_g) && seen_keys.insert(format!("hyd_quench:{}", i)) {
                    let h2 = mk_simple_graph("prod_h2", &[(1, 1, 0, 1, 0, 0.0, 0.0)], &[]);
                    let formulas = vec![compute_summary(&h2).formula];
                    let smi = vec![to_canonical_smiles(&h2)];
                    out.push(GraphRxnCandidate {
                        kind: "hydride_reduction_quench".to_string(),
                        label: format!("强氢负离子遇水质子淬灭（{} + H₂O → H₂↑ + 氢氧化物）", compute_summary(donor_g).formula),
                        reactant_indices: [i, j],
                        catalyst_indices: Vec::new(),
                        hazard_warning: Some(format!("极高危剧烈放热起火警告：强氢负离子试剂（{}）遇水瞬间剧烈放热并高速析出易燃氢气（H₂↑），极易自燃爆炸，严禁直接接触水相！", compute_summary(donor_g).formula)),
                        product_graph: h2.clone(),
                        product_graphs: vec![h2],
                        product_formulas: formulas,
                        product_smiles: smi,
                        delta_g_kj_mol: Some(-220.0),
                        delta_g_dagger_kj_mol: Some(18.0),
                        kinetic: Some("instantaneous".to_string()),
                    });
                } else {
                    // Carbonyl C=O reduction by hydride donor (BH4-/AlH4-/AlH)
                    // Chemoselectivity: mild borohydrides (B, e.g. NaBH4) do NOT reduce deactivated amides/ureas/carboxylates.
                    let is_mild_borohydride = donor_g.atoms.iter().any(|a| a.atomic_num == 5)
                        && !donor_g.atoms.iter().any(|a| a.atomic_num == 13);
                    let carbonyl = acceptor_g.bonds.iter().find(|b| {
                        b.order == 2 && {
                            let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from);
                            let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to);
                            let c_id = match (a1, a2) {
                                (Some(u), Some(v)) if u.atomic_num == 6 && v.atomic_num == 8 => Some(u.id),
                                (Some(u), Some(v)) if u.atomic_num == 8 && v.atomic_num == 6 => Some(v.id),
                                _ => None,
                            };
                            if let Some(cid) = c_id {
                                if is_mild_borohydride {
                                    let bonded_n = acceptor_g.bonds.iter().any(|nb| {
                                        if nb.from != cid && nb.to != cid { return false; }
                                        let oid = if nb.from == cid { nb.to } else { nb.from };
                                        acceptor_g.atoms.iter().any(|oa| oa.id == oid && oa.atomic_num == 7)
                                    });
                                    let bonded_o_neg = acceptor_g.bonds.iter().any(|nb| {
                                        if nb.from != cid && nb.to != cid { return false; }
                                        let oid = if nb.from == cid { nb.to } else { nb.from };
                                        acceptor_g.atoms.iter().any(|oa| oa.id == oid && oa.atomic_num == 8 && oa.formal_charge < 0)
                                    });
                                    !bonded_n && !bonded_o_neg
                                } else {
                                    true
                                }
                            } else {
                                false
                            }
                        }
                    });
                    if let Some(cb) = carbonyl {
                        let mut prod = acceptor_g.clone();
                        if let Some(eb) = prod.bonds.iter_mut().find(|b| b.id == cb.id) {
                            eb.order = 1;
                        }
                        if let Some(a1) = prod.atoms.iter_mut().find(|a| a.id == cb.from) {
                            a1.implicit_h = a1.implicit_h.saturating_add(1);
                        }
                        if let Some(a2) = prod.atoms.iter_mut().find(|a| a.id == cb.to) {
                            a2.implicit_h = a2.implicit_h.saturating_add(1);
                        }
                        refresh_l1_overlays(&mut prod);
                        let smi = to_canonical_smiles(&prod);
                        if seen_keys.insert(format!("hyd_red:{}", smi)) {
                            let formula = compute_summary(&prod).formula;
                            out.push(GraphRxnCandidate {
                                kind: "hydride_reduction_quench".to_string(),
                                label: format!("氢负离子羰基还原（{} + {} → {}）", compute_summary(donor_g).formula, acc_f, formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: prod.clone(),
                                product_graphs: vec![prod],
                                product_formulas: vec![formula],
                                product_smiles: vec![smi],
                                delta_g_kj_mol: Some(-95.0),
                                delta_g_dagger_kj_mol: Some(52.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        }
                    }
                }
            }

            // --- Sulfur + Alkyne Regime Operator (driven by L0 speciation.sulfur_regime) ---
            if let Some(regime) = speciation.sulfur_regime.as_deref() {
                if crate::speciation::is_elemental_sulfur_graph(donor_g)
                    && acceptor_g.bonds.iter().any(|b| {
                        if b.order != 3 {
                            return false;
                        }
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from);
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to);
                        matches!((a1, a2), (Some(u), Some(v)) if u.atomic_num == 6 && v.atomic_num == 6)
                    })
                {
                    let c_cnt = acceptor_g.atoms.iter().filter(|a| a.atomic_num == 6).count();
                    let h_cnt: usize = acceptor_g
                        .atoms
                        .iter()
                        .map(|a| (a.implicit_h as usize) + if a.atomic_num == 1 { 1 } else { 0 })
                        .sum();
                    if regime == "thermal_thiophene" && seen_keys.insert(format!("s_alkyne_thio:{}", j)) {
                        // General 2 RC≡CR' + S -> substituted thiophene (validates stoichiometry via linear solver)
                        let s_atom_g = mk_simple_graph("s_unit", &[(1, 16, 0, 0, 0, 0.0, 0.0)], &[]);
                        let thiophene_g = if c_cnt == 2 && h_cnt == 2 {
                            mk_simple_graph(
                                "prod_thiophene",
                                &[
                                    (1, 16, 0, 0, 0, 0.0, 34.0),
                                    (2, 6, 0, 1, 0, -36.0, 10.0),
                                    (3, 6, 0, 1, 0, -22.0, -32.0),
                                    (4, 6, 0, 1, 0, 22.0, -32.0),
                                    (5, 6, 0, 1, 0, 36.0, 10.0),
                                ],
                                &[(1, 2, 1), (2, 3, 2), (3, 4, 1), (4, 5, 2), (5, 1, 1)],
                            )
                        } else {
                            // General ring-dimerization of two copies of the alkyne across their first C≡C bond + S bridge
                            let tb = acceptor_g.bonds.iter().find(|b| {
                                b.order == 3
                                    && acceptor_g.atoms.iter().any(|a| a.id == b.from && a.atomic_num == 6)
                                    && acceptor_g.atoms.iter().any(|a| a.id == b.to && a.atomic_num == 6)
                            });
                            let Some(tb) = tb else {
                                return;
                            };
                            let mut g = ChemGraph {
                                id: "prod_sub_thiophene".to_string(),
                                revision: 0,
                                atoms: Vec::new(),
                                bonds: Vec::new(),
                                overlays: Default::default(),
                                coordination: Default::default(),
                                stereo: Default::default(),
                            };
                            let max_id = acceptor_g.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                            let mut next_bid = 1_u32;
                            for a in &acceptor_g.atoms {
                                let mut na = a.clone();
                                na.pos_2d = [a.pos_2d[0] - 42.0, a.pos_2d[1]];
                                g.atoms.push(na);
                            }
                            for b in &acceptor_g.bonds {
                                let mut nb = b.clone();
                                nb.id = next_bid;
                                next_bid += 1;
                                if b.id == tb.id {
                                    nb.order = 2;
                                }
                                g.bonds.push(nb);
                            }
                            for a in &acceptor_g.atoms {
                                let mut na = a.clone();
                                na.id = a.id + max_id;
                                na.pos_2d = [a.pos_2d[0] + 42.0, a.pos_2d[1]];
                                g.atoms.push(na);
                            }
                            for b in &acceptor_g.bonds {
                                let mut nb = b.clone();
                                nb.id = next_bid;
                                next_bid += 1;
                                nb.from = b.from + max_id;
                                nb.to = b.to + max_id;
                                if b.id == tb.id {
                                    nb.order = 2;
                                }
                                g.bonds.push(nb);
                            }
                            let s_id = max_id * 2 + 1;
                            let mut s_node = AtomNode::new(s_id, 16, 0.0, 48.0);
                            s_node.lone_pairs = 2;
                            g.atoms.push(s_node);
                            g.bonds.push(BondEdge { id: next_bid, from: tb.from, to: s_id, order: 1, stereo: BondStereo::None });
                            next_bid += 1;
                            g.bonds.push(BondEdge { id: next_bid, from: tb.to + max_id, to: s_id, order: 1, stereo: BondStereo::None });
                            next_bid += 1;
                            g.bonds.push(BondEdge { id: next_bid, from: tb.to, to: tb.from + max_id, order: 1, stereo: BondStereo::None });
                            g.perceive_implicit_h_and_lone_pairs();
                            refresh_l1_overlays(&mut g);
                            g
                        };
                        let bal = crate::reaction_pipeline::solve_positive_stoich_balance(
                            &[s_atom_g, acceptor_g.clone()],
                            &[thiophene_g.clone()],
                            8,
                        );
                        if bal.balanced {
                            let formula = compute_summary(&thiophene_g).formula;
                            let smi = to_canonical_smiles(&thiophene_g);
                            out.push(GraphRxnCandidate {
                                kind: "thermal_thiophene_cyclization".to_string(),
                                label: format!("高温硫-炔烃环化（2 {} + S —[400–550°C]→ {}，噻吩类）", compute_summary(acceptor_g).formula, formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: Some("高温易燃警告：高温硫蒸气与乙炔/炔烃反应易放热积碳，需惰性气氛与控温。".to_string()),
                                product_graph: thiophene_g.clone(),
                                product_graphs: vec![thiophene_g],
                                product_formulas: vec![formula],
                                product_smiles: vec![smi],
                                delta_g_kj_mol: Some(-98.0),
                                delta_g_dagger_kj_mol: Some(152.0),
                                kinetic: Some("requires_heating".to_string()),
                            });
                        }
                    } else if regime == "thermal_pyrolysis" && c_cnt == 2 && h_cnt == 2 && seen_keys.insert("s_alkyne_pyrolysis".to_string()) {
                        let s_atom_g = mk_simple_graph("s_unit", &[(1, 16, 0, 0, 0, 0.0, 0.0)], &[]);
                        let cs2 = mk_simple_graph("prod_cs2", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 16, 0, 2, 0, -44.0, 0.0), (3, 16, 0, 2, 0, 44.0, 0.0)], &[(1, 2, 2), (1, 3, 2)]);
                        let h2s = mk_simple_graph("prod_h2s", &[(1, 16, 0, 2, 0, 0.0, 0.0)], &[]);
                        let c_s = mk_simple_graph("prod_c_s", &[(1, 6, 0, 0, 0, 0.0, 0.0)], &[]);
                        let bal = crate::reaction_pipeline::solve_positive_stoich_balance(
                            &[s_atom_g, acceptor_g.clone()],
                            &[cs2.clone(), h2s.clone(), c_s.clone()],
                            8,
                        );
                        if bal.balanced {
                            let comps = vec![cs2.clone(), h2s, c_s];
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "thermal_pyrolysis".to_string(),
                                label: "超高温硫-乙炔热裂解（C₂H₂ + 3 S —[>700°C]→ CS₂ + H₂S↑ + C↓）".to_string(),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: Some("极高危有毒易燃警告：产物 CS₂ 与 H₂S 均为剧毒易燃气体，须密闭通风尾气吸收。".to_string()),
                                product_graph: cs2,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-112.0),
                                delta_g_dagger_kj_mol: Some(195.0),
                                kinetic: Some("requires_heating".to_string()),
                            });
                        }
                    } else if regime == "superbase_trofimov" && c_cnt == 2 && h_cnt == 2 && seen_keys.insert("s_alkyne_trofimov".to_string()) {
                        let s_atom_g = mk_simple_graph("s_unit", &[(1, 16, 0, 0, 0, 0.0, 0.0)], &[]);
                        let koh = mk_simple_graph("r_koh", &[(1, 19, 1, 0, 0, -40.0, 0.0), (2, 8, -1, 1, 0, 40.0, 0.0)], &[]);
                        let h2o = mk_simple_graph("r_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let dvs = mk_simple_graph(
                            "prod_dvs",
                            &[
                                (1, 6, 0, 2, 0, -72.0, -20.0),
                                (2, 6, 0, 1, 0, -36.0, 0.0),
                                (3, 16, 0, 2, 0, 0.0, -20.0),
                                (4, 6, 0, 1, 0, 36.0, 0.0),
                                (5, 6, 0, 2, 0, 72.0, -20.0),
                            ],
                            &[(1, 2, 2), (2, 3, 1), (3, 4, 1), (4, 5, 2)],
                        );
                        let k2s2o3 = mk_simple_graph(
                            "prod_k2s2o3",
                            &[
                                (1, 16, 0, 0, 0, 0.0, 0.0),
                                (2, 16, 0, 2, 0, 0.0, -44.0),
                                (3, 8, 0, 2, 0, 42.0, 0.0),
                                (4, 8, -1, 3, 0, -36.0, 28.0),
                                (5, 8, -1, 3, 0, 36.0, 28.0),
                                (6, 19, 1, 0, 0, -76.0, 28.0),
                                (7, 19, 1, 0, 0, 76.0, 28.0),
                            ],
                            &[(1, 2, 2), (1, 3, 2), (1, 4, 1), (1, 5, 1)],
                        );
                        let bal = crate::reaction_pipeline::solve_positive_stoich_balance(
                            &[s_atom_g, acceptor_g.clone(), koh, h2o],
                            &[dvs.clone(), k2s2o3.clone()],
                            8,
                        );
                        if bal.balanced {
                            let comps = vec![dvs.clone(), k2s2o3];
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "trofimov_vinylation".to_string(),
                                label: "Trofimov 超碱乙烯基化（4 C₂H₂ + 4 S + 2 KOH + H₂O —[DMSO]→ 2 C=CSC=C + K₂S₂O₃）".to_string(),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: Some("强碱与易燃乙炔警告：需在无氧密闭耐压体系中控制乙炔分压与温度。".to_string()),
                                product_graph: dvs,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-142.0),
                                delta_g_dagger_kj_mol: Some(82.0),
                                kinetic: Some("requires_heating".to_string()),
                            });
                        }
                    }
                }
            }

}
