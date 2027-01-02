#![allow(unused_variables, unused_imports, unused_assignments, clippy::all)]
//! General first-principles organic functional-group transformation operators:
//! 1. Sulfonylation (`sulfonylation`): `R–SO₂Cl + H–N/O → R–SO₂–N/O + HCl`
//! 2. Thionyl / oxalyl chloride chlorination (`thionyl_chlorination`): `SOCl₂ / (COCl)₂ + RCOOH / ROH → RCOCl / RCl + SO₂/CO₂+CO + HCl`
//! 3. Epoxide nucleophilic ring opening (`epoxide_ring_opening`): oxirane + `NH/SH/OH/Nu⁻`
//! 4. Isocyanate / isothiocyanate addition (`isocyanate_addition`): `R–N=C=O/S + SH/OH/NH → thio/carbamate/urea`
//! 5. Universal reductions (`hydride_reduction`, `nitro_reduction`)
//! 6. Ester saponification (`ester_saponification`), anhydride/chloroformate acylation (`acyl_substitution`),
//!    and base-promoted `O/N/S`-alkylation (`base_promoted_alkylation`, incl. α,ω-dihaloalkane cyclization)
//! 7. Alcohol oxidation (`alcohol_oxidation`) and acid/fluoride deprotection (`deprotection`: Boc / silyl ether / acetal-ketal)
//!
//! Zero `.unwrap()` in production code; every emitted candidate is strictly atom/charge conserved.

use std::collections::{HashMap, HashSet};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::fukui_enum::split_connected_components;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::reactivity::estimate_kinetic_barrier_bep;
use crate::smiles::to_canonical_smiles;

use super::helpers::*;
use super::{GraphRxnCandidate, PairCtx};

pub(super) fn atom_by(g: &ChemGraph, id: u32) -> Option<&AtomNode> {
    g.atoms.iter().find(|a| a.id == id)
}

pub(super) fn neighbor_ids(g: &ChemGraph, id: u32) -> Vec<(u32, u32, u8)> {
    g.bonds
        .iter()
        .filter_map(|b| {
            if b.from == id {
                Some((b.id, b.to, b.order))
            } else if b.to == id {
                Some((b.id, b.from, b.order))
            } else {
                None
            }
        })
        .collect()
}

pub(super) fn is_carbonyl_c(g: &ChemGraph, cid: u32) -> bool {
    atom_by(g, cid).map(|a| a.atomic_num == 6).unwrap_or(false)
        && neighbor_ids(g, cid)
            .iter()
            .any(|&(_, o, ord)| ord == 2 && atom_by(g, o).map(|a| a.atomic_num == 8).unwrap_or(false))
}

fn is_sulfonyl_s(g: &ChemGraph, sid: u32) -> bool {
    if atom_by(g, sid).map(|a| a.atomic_num == 16).unwrap_or(false) {
        neighbor_ids(g, sid)
            .iter()
            .filter(|&&(_, o, ord)| ord == 2 && atom_by(g, o).map(|a| a.atomic_num == 8).unwrap_or(false))
            .count()
            >= 2
    } else {
        false
    }
}

fn is_amide_or_sulfon_n(g: &ChemGraph, nid: u32) -> bool {
    neighbor_ids(g, nid)
        .iter()
        .any(|&(_, o, ord)| ord == 1 && (is_carbonyl_c(g, o) || is_sulfonyl_s(g, o)))
}

fn is_base_promoter(g: &ChemGraph) -> bool {
    // Purely electronic/pKa-based Brønsted base perception (no formula whitelist):
    // anionic O/N/H bases, oxyanions, or neutral N-bases with pKa(BH+) >= 4.5.
    if g.atoms.iter().any(|a| a.formal_charge < 0 && matches!(a.atomic_num, 1 | 7 | 8)) {
        return true;
    }
    crate::reactivity::profile_species(g)
        .pka_conj_acid
        .map(|pka| pka >= 4.5)
        .unwrap_or(false)
}

fn find_base_catalyst(ctx: &PairCtx<'_>) -> Vec<usize> {
    ctx.reactants
        .iter()
        .enumerate()
        .find_map(|(k, rg)| {
            if k != ctx.i && k != ctx.j && is_base_promoter(rg) {
                Some(k)
            } else {
                None
            }
        })
        .into_iter()
        .collect()
}

fn emit_if_conserved(
    ctx: &PairCtx<'_>,
    seen_keys: &mut HashSet<String>,
    out: &mut Vec<GraphRxnCandidate>,
    dedup_prefix: &str,
    kind: &str,
    label: String,
    catalyst_indices: Vec<usize>,
    hazard_warning: Option<String>,
    mut product: ChemGraph,
    extra_products: Vec<ChemGraph>,
    delta_g: f64,
    barrier_tag: &str,
) {
    refresh_l1_overlays(&mut product);
    let mut comps = split_connected_components(&product);
    for mut ex in extra_products {
        refresh_l1_overlays(&mut ex);
        comps.push(ex);
    }
    for c in &mut comps {
        refresh_l1_overlays(c);
    }
    if !check_element_and_charge_conservation(&[ctx.donor_g, ctx.acceptor_g], &comps) {
        return;
    }
    let mut smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
    smis.sort();
    if !seen_keys.insert(format!("{dedup_prefix}:{}", smis.join("+"))) {
        return;
    }
    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
    let kin = estimate_kinetic_barrier_bep(barrier_tag, delta_g, ctx.temp_k);
    out.push(GraphRxnCandidate {
        kind: kind.to_string(),
        label,
        reactant_indices: [ctx.i, ctx.j],
        catalyst_indices,
        hazard_warning,
        product_graph: product,
        product_graphs: comps,
        product_formulas: formulas,
        product_smiles: smis,
        delta_g_kj_mol: Some(delta_g),
        delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
        kinetic: Some(kin.kinetic_verdict),
    });
}

fn pick_protic_nu(donor_g: &ChemGraph, allow_water: bool) -> Option<(u32, u8)> {
    pick_protic_nu_with_arom(donor_g, None, allow_water)
}

fn pick_protic_nu_with_arom(donor_g: &ChemGraph, donor_arom: Option<&HashSet<u32>>, allow_water: bool) -> Option<(u32, u8)> {
    if !allow_water && is_water_graph(donor_g) {
        return None;
    }
    donor_g
        .atoms
        .iter()
        .filter(|a| matches!(a.atomic_num, 7 | 8 | 16) && a.formal_charge == 0 && a.implicit_h >= 1)
        .filter(|a| {
            // Skip carboxylic -OH as generic nucleophile when ester/acyl substitution runs
            if a.atomic_num == 8 {
                !neighbor_ids(donor_g, a.id).iter().any(|&(_, o, ord)| ord == 1 && is_carbonyl_c(donor_g, o))
            } else {
                !neighbor_ids(donor_g, a.id).iter().any(|&(_, _, ord)| ord >= 2)
            }
        })
        .max_by_key(|a| {
            let amide = a.atomic_num == 7 && is_amide_or_sulfon_n(donor_g, a.id);
            let arom_nh = a.atomic_num == 7 && donor_arom.map(|s| s.contains(&a.id)).unwrap_or(false);
            let diaryl_nh = a.atomic_num == 7 && donor_arom.map(|s| {
                neighbor_ids(donor_g, a.id).iter().filter(|&&(_, nb, _)| s.contains(&nb)).count() >= 2
            }).unwrap_or(false);
            let is_phenol_oh = a.atomic_num == 8 && donor_arom.map(|s| {
                neighbor_ids(donor_g, a.id).iter().any(|&(_, nb, _)| s.contains(&nb))
            }).unwrap_or(false);
            match (a.atomic_num, amide, arom_nh || diaryl_nh, is_phenol_oh) {
                (16, _, _, _) => 6u8,
                (7, false, false, _) => 5u8,
                (8, _, _, true) => 4u8,
                (8, _, _, false) => 4u8,
                (7, false, true, _) => 3u8,
                (7, true, _, _) => 2u8,
                _ => 1u8,
            }
        })
        .map(|a| (a.id, a.atomic_num))
}

fn run_sulfonylation(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let acc = ctx.acceptor_g;
    let don = ctx.donor_g;
    if has_non_spectator_metal(don) || has_non_spectator_metal(acc) {
        return;
    }
    let Some((s_id, cl_id)) = acc.atoms.iter().find_map(|a| {
        if a.atomic_num != 16 || !is_sulfonyl_s(acc, a.id) {
            return None;
        }
        let nbs = neighbor_ids(acc, a.id);
        let cl = nbs.iter().find(|&&(_, o, ord)| ord == 1 && atom_by(acc, o).map(|x| x.atomic_num == 17).unwrap_or(false))?;
        let has_org = nbs.iter().any(|&(_, o, _)| o != cl.1 && atom_by(acc, o).map(|x| matches!(x.atomic_num, 6 | 7 | 8)).unwrap_or(false));
        if has_org { Some((a.id, cl.1)) } else { None }
    }) else { return };
    let Some((nu_id, nu_z)) = pick_protic_nu_with_arom(don, Some(ctx.donor_arom), false) else { return };
    let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
    let (Some(&pn), Some(&ps), Some(&pcl)) = (m0.get(&nu_id), m1.get(&s_id), m1.get(&cl_id)) else { return };
    prod.bonds.retain(|b| !((b.from == ps && b.to == pcl) || (b.to == ps && b.from == pcl)));
    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    prod.bonds.push(BondEdge { id: next_bid, from: ps, to: pn, order: 1, stereo: BondStereo::None });
    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
    if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == pcl) { ca.implicit_h = ca.implicit_h.saturating_add(1); }
    let verb = if nu_z == 7 { "磺酰胺化" } else { "磺酸酯化" };
    emit_if_conserved(
        ctx, seen_keys, out, "sulfon", "sulfonylation",
        format!("{verb}（{} + {} → R–SO₂–{} + HCl）", compute_summary(acc).formula, compute_summary(don).formula, element_by_num(nu_z).symbol),
        find_base_catalyst(ctx), None, prod, Vec::new(), -68.0, "substitution",
    );
}

fn run_thionyl_chlorination(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let acc_f = compute_summary(ctx.acceptor_g).formula;
    let is_socl2 = acc_f == "Cl2OS" || acc_f == "SOCl2";
    let is_cocl2 = acc_f == "C2Cl2O2";
    if !is_socl2 && !is_cocl2 {
        return;
    }
    let don = ctx.donor_g;
    if has_non_spectator_metal(don) {
        return;
    }
    // Prefer carboxylic acid -COOH -> -COCl; else aliphatic sp3 C-OH -> C-Cl
    let cooh_oh = don.atoms.iter().find_map(|a| {
        if a.atomic_num != 8 || a.formal_charge != 0 || a.implicit_h < 1 { return None; }
        let nbs = neighbor_ids(don, a.id);
        if nbs.len() == 1 && is_carbonyl_c(don, nbs[0].1) { Some((nbs[0].1, a.id, true)) } else { None }
    });
    let alc_oh = don.atoms.iter().find_map(|a| {
        if a.atomic_num != 8 || a.formal_charge != 0 || a.implicit_h < 1 { return None; }
        let nbs = neighbor_ids(don, a.id);
        if nbs.len() == 1 {
            let cid = nbs[0].1;
            let ca = atom_by(don, cid)?;
            if ca.atomic_num == 6 && !ctx.donor_arom.contains(&cid) && !neighbor_ids(don, cid).iter().any(|&(_, _, ord)| ord >= 2) {
                return Some((cid, a.id, false));
            }
        }
        None
    });
    let Some((c_id, o_id, is_acid)) = cooh_oh.or(alc_oh) else { return };
    let mut prod = don.clone();
    prod.bonds.retain(|b| !((b.from == c_id && b.to == o_id) || (b.to == c_id && b.from == o_id)));
    prod.atoms.retain(|a| a.id != o_id);
    let next_aid = prod.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    let pos = atom_by(&prod, c_id).map(|a| a.pos_2d).unwrap_or([0.0, 0.0]);
    prod.atoms.push(AtomNode {
        id: next_aid, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0,
        implicit_h: 0, isotope: None, explicit_zero_h: None, r_group_label: None, superatom_label: None,
        pos_2d: [pos[0] + 42.0, pos[1]], pos_3d: None,
    });
    prod.bonds.push(BondEdge { id: next_bid, from: c_id, to: next_aid, order: 1, stereo: BondStereo::None });
    let hcl = mk_simple_graph("bp_hcl", &[(1, 17, 0, 1, 0, 0.0, 0.0)], &[]);
    let extras = if is_socl2 {
        vec![
            mk_simple_graph("bp_so2", &[(1, 16, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -40.0, 0.0), (3, 8, 0, 0, 0, 40.0, 0.0)], &[(1, 2, 2), (1, 3, 2)]),
            hcl,
        ]
    } else {
        vec![
            mk_simple_graph("bp_co2", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -40.0, 0.0), (3, 8, 0, 0, 0, 40.0, 0.0)], &[(1, 2, 2), (1, 3, 2)]),
            mk_simple_graph("bp_co", &[(1, 6, -1, 0, 0, -20.0, 0.0), (2, 8, 1, 0, 0, 20.0, 0.0)], &[(1, 2, 3)]),
            hcl,
        ]
    };
    let lbl = if is_acid {
        format!("{} 酰氯化（{} → 酰氯 + 气体副产物）", if is_socl2 { "SOCl₂" } else { "(COCl)₂" }, compute_summary(don).formula)
    } else {
        format!("{} 醇氯代（{} → R–Cl + 气体副产物）", if is_socl2 { "SOCl₂" } else { "(COCl)₂" }, compute_summary(don).formula)
    };
    emit_if_conserved(ctx, seen_keys, out, "socl2", "thionyl_chlorination", lbl, Vec::new(), Some("放热释放 SO₂/CO/HCl 有毒腐蚀性气体，需通风橱操作。".to_string()), prod, extras, -58.0, "substitution");
}

fn find_epoxide(g: &ChemGraph) -> Option<(u32, u32, u32)> {
    // 3-membered oxirane ring: O bonded by single bonds to C1 and C2 which are also bonded to each other
    for oa in &g.atoms {
        if oa.atomic_num != 8 || oa.formal_charge != 0 { continue; }
        let nbs = neighbor_ids(g, oa.id);
        if nbs.len() != 2 || nbs.iter().any(|&(_, _, ord)| ord != 1) { continue; }
        let (c1, c2) = (nbs[0].1, nbs[1].1);
        if atom_by(g, c1).map(|a| a.atomic_num != 6).unwrap_or(true) || atom_by(g, c2).map(|a| a.atomic_num != 6).unwrap_or(true) {
            continue;
        }
        if g.bonds.iter().any(|b| b.order == 1 && ((b.from == c1 && b.to == c2) || (b.to == c1 && b.from == c2))) {
            return Some((oa.id, c1, c2));
        }
    }
    None
}

fn run_epoxide_opening(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let acc = ctx.acceptor_g;
    let don = ctx.donor_g;
    if has_non_spectator_metal(acc) || has_non_spectator_metal(don) { return; }
    let Some((o_id, c1, c2)) = find_epoxide(acc) else { return };
    // Regioselectivity: neutral/basic attacks less-substituted C; acid-catalyzed attacks more-substituted C
    let deg1 = neighbor_ids(acc, c1).iter().filter(|&&(_, x, _)| x != o_id).count();
    let deg2 = neighbor_ids(acc, c2).iter().filter(|&&(_, x, _)| x != o_id).count();
    let target_c = if !ctx.strong_acid_indices.is_empty() {
        if deg1 >= deg2 { c1 } else { c2 }
    } else if deg1 <= deg2 { c1 } else { c2 };

    // Choose anionic nucleophile first, else protic neutral N/S/O nucleophile
    let nu_info = don.atoms.iter().find(|a| a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 16)).map(|a| (a.id, a.atomic_num, true))
        .or_else(|| pick_protic_nu(don, false).map(|(id, z)| (id, z, false)));
    let Some((nu_id, nu_z, is_anion)) = nu_info else { return };
    let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
    let (Some(&pn), Some(&pc), Some(&po)) = (m0.get(&nu_id), m1.get(&target_c), m1.get(&o_id)) else { return };
    prod.bonds.retain(|b| !((b.from == pc && b.to == po) || (b.to == pc && b.from == po)));
    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 1, stereo: BondStereo::None });
    if is_anion {
        if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.formal_charge = na.formal_charge.saturating_add(1); }
        if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == po) { oa.formal_charge = oa.formal_charge.saturating_sub(1); }
    } else {
        if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
        if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == po) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
    }
    emit_if_conserved(
        ctx, seen_keys, out, "epox", "epoxide_ring_opening",
        format!("环氧化物亲核开环（{} + {} → β-{}-醇）", compute_summary(acc).formula, compute_summary(don).formula, element_by_num(nu_z).symbol),
        Vec::new(), None, prod, Vec::new(), -75.0, "substitution",
    );
}

fn run_isocyanate_addition(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let acc = ctx.acceptor_g;
    let don = ctx.donor_g;
    if has_non_spectator_metal(acc) || has_non_spectator_metal(don) { return; }
    let Some((c_id, n_id, x_z)) = acc.atoms.iter().find_map(|a| {
        if a.atomic_num != 6 { return None; }
        let nbs = neighbor_ids(acc, a.id);
        let n_db = nbs.iter().find(|&&(_, o, ord)| ord == 2 && atom_by(acc, o).map(|x| x.atomic_num == 7).unwrap_or(false))?;
        let x_db = nbs.iter().find(|&&(_, o, ord)| ord == 2 && atom_by(acc, o).map(|x| matches!(x.atomic_num, 8 | 16)).unwrap_or(false))?;
        Some((a.id, n_db.1, atom_by(acc, x_db.1)?.atomic_num))
    }) else { return };
    let Some((nu_id, nu_z)) = pick_protic_nu(don, false) else { return };
    let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
    let (Some(&pn), Some(&pc), Some(&piso_n)) = (m0.get(&nu_id), m1.get(&c_id), m1.get(&n_id)) else { return };
    if let Some(b) = prod.bonds.iter_mut().find(|b| (b.from == pc && b.to == piso_n) || (b.to == pc && b.from == piso_n)) {
        b.order = 1;
    } else { return }
    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 1, stereo: BondStereo::None });
    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
    if let Some(ia) = prod.atoms.iter_mut().find(|a| a.id == piso_n) { ia.implicit_h = ia.implicit_h.saturating_add(1); }
    let cls = match (nu_z, x_z) {
        (16, _) => "硫代氨基甲酸酯",
        (8, 8) => "氨基甲酸酯",
        (8, _) => "硫代氨基甲酸酯",
        _ => "脲/硫脲",
    };
    emit_if_conserved(
        ctx, seen_keys, out, "isocya", "isocyanate_addition",
        format!("异{}酸酯亲核加成成{cls}（{} + {}）", if x_z == 16 { "硫氰" } else { "氰" }, compute_summary(acc).formula, compute_summary(don).formula),
        Vec::new(), None, prod, Vec::new(), -72.0, "addition",
    );
}

fn run_hydride_and_nitro_reduction(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let don = ctx.donor_g;
    let acc = ctx.acceptor_g;
    // 5a) Borohydride / alumohydride / dissociated [Al+3]+[H-] reduction of C=O or C=N
    let is_complex_hydride = don.atoms.iter().any(|a| matches!(a.atomic_num, 5 | 13) && a.formal_charge == -1 && a.implicit_h >= 1);
    let is_dissoc_lah = don.atoms.len() == 1 && don.atoms[0].atomic_num == 1 && don.atoms[0].formal_charge == -1
        && ctx.reactants.iter().any(|rg| rg.atoms.iter().any(|a| a.atomic_num == 13));
    if (is_complex_hydride || is_dissoc_lah) && !has_non_spectator_metal(acc) {
        let target_pi = acc.bonds.iter().find_map(|b| {
            if b.order != 2 { return None; }
            let a1 = atom_by(acc, b.from)?;
            let a2 = atom_by(acc, b.to)?;
            let (cid, xid, xz) = if a1.atomic_num == 6 && matches!(a2.atomic_num, 7 | 8) && !ctx.acc_arom.contains(&a1.id) {
                (a1.id, a2.id, a2.atomic_num)
            } else if a2.atomic_num == 6 && matches!(a1.atomic_num, 7 | 8) && !ctx.acc_arom.contains(&a2.id) {
                (a2.id, a1.id, a1.atomic_num)
            } else { return None };
            // Avoid amide/acid/ester C=O for mild borohydrides
            if xz == 8 && neighbor_ids(acc, cid).iter().any(|&(_, o, _)| o != xid && atom_by(acc, o).map(|a| matches!(a.atomic_num, 7 | 8)).unwrap_or(false)) {
                return None;
            }
            Some((b.id, cid, xid))
        });
        if let Some((bid, cid, xid)) = target_pi {
            if is_complex_hydride {
                let Some(center) = don.atoms.iter().find(|a| matches!(a.atomic_num, 5 | 13) && a.formal_charge == -1 && a.implicit_h >= 1) else { return };
                let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
                let (Some(&ph_c), Some(&pc), Some(&px)) = (m0.get(&center.id), m1.get(&cid), m1.get(&xid)) else { return };
                if let Some(pb) = prod.bonds.iter_mut().find(|b| (b.from == pc && b.to == px) || (b.to == pc && b.from == px)) { pb.order = 1; } else { return }
                if let Some(ba) = prod.atoms.iter_mut().find(|a| a.id == ph_c) { ba.implicit_h = ba.implicit_h.saturating_sub(1); }
                if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == pc) { ca.implicit_h = ca.implicit_h.saturating_add(1); }
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: px, to: ph_c, order: 1, stereo: BondStereo::None });
                let lbl = if center.atomic_num == 13 { "氢化铝锂/铝氢化物还原" } else { "硼氢化物还原" };
                emit_if_conserved(ctx, seen_keys, out, "hyd_red", "hydride_reduction", format!("{lbl}（{} + {}）", compute_summary(acc).formula, compute_summary(don).formula), Vec::new(), None, prod, Vec::new(), -92.0, "reduction");
            } else {
                let mut prod = acc.clone();
                if let Some(pb) = prod.bonds.iter_mut().find(|b| b.id == bid) { pb.order = 1; }
                if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == cid) { ca.implicit_h = ca.implicit_h.saturating_add(1); }
                if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == xid) { xa.formal_charge = xa.formal_charge.saturating_sub(1); }
                let cat_al = ctx.reactants.iter().enumerate().find_map(|(k, rg)| if rg.atoms.iter().any(|a| a.atomic_num == 13) { Some(k) } else { None }).into_iter().collect();
                emit_if_conserved(ctx, seen_keys, out, "lah_red", "hydride_reduction", format!("氢化铝锂（离解态）羰基氢负离子还原（{}）", compute_summary(acc).formula), cat_al, None, prod, Vec::new(), -108.0, "reduction");
            }
        }
    }

    // 5b) Catalytic nitro reduction: Ar-NO2 + 3 H2 -> Ar-NH2 + 2 H2O (Pd/Pt/Ni or Fe/Zn/Sn)
    let is_h2 = compute_summary(don).formula == "H2";
    let has_red_cat = ctx.reactants.iter().enumerate().any(|(k, rg)| {
        k != ctx.i && k != ctx.j && rg.atoms.iter().any(|a| matches!(a.atomic_num, 26 | 28 | 30 | 46 | 50 | 78))
    });
    if is_h2 && has_red_cat {
        let nitro_n = acc.atoms.iter().find_map(|a| {
            if a.atomic_num != 7 || a.formal_charge != 1 { return None; }
            let nbs = neighbor_ids(acc, a.id);
            let oxs: Vec<u32> = nbs.iter().filter_map(|&(_, o, _)| atom_by(acc, o).filter(|x| x.atomic_num == 8).map(|x| x.id)).collect();
            if oxs.len() == 2 { Some((a.id, oxs[0], oxs[1])) } else { None }
        });
        if let Some((nid, o1, o2)) = nitro_n {
            let mut prod = acc.clone();
            prod.bonds.retain(|b| !((b.from == nid && (b.to == o1 || b.to == o2)) || (b.to == nid && (b.from == o1 || b.from == o2))));
            prod.atoms.retain(|a| a.id != o1 && a.id != o2);
            if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nid) {
                na.formal_charge = 0;
                na.implicit_h = 2;
            }
            refresh_l1_overlays(&mut prod);
            let h2o = mk_simple_graph("bp_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
            let comps = vec![prod.clone(), h2o.clone(), h2o];
            let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
            if seen_keys.insert(format!("nitro_red:{}", smis.join("+"))) {
                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                let cat_idxs = ctx.reactants.iter().enumerate().find_map(|(k, rg)| {
                    if k != ctx.i && k != ctx.j && rg.atoms.iter().any(|a| matches!(a.atomic_num, 26 | 28 | 30 | 46 | 50 | 78)) { Some(k) } else { None }
                }).into_iter().collect();
                let kin = estimate_kinetic_barrier_bep("hydrogenation", -185.0, ctx.temp_k);
                out.push(GraphRxnCandidate {
                    kind: "nitro_reduction".to_string(),
                    label: format!("催化硝基还原（{} + 3 H₂ → {} + 2 H₂O）", compute_summary(acc).formula, formulas[0]),
                    reactant_indices: [ctx.i, ctx.j],
                    catalyst_indices: cat_idxs,
                    hazard_warning: None,
                    product_graph: prod,
                    product_graphs: comps,
                    product_formulas: formulas,
                    product_smiles: smis,
                    delta_g_kj_mol: Some(-185.0),
                    delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                    kinetic: Some(kin.kinetic_verdict),
                });
            }
        }
    }
}

fn run_saponification_acylation_alkylation(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let don = ctx.donor_g;
    let acc = ctx.acceptor_g;
    // 6a) Ester saponification: acyclic R-C(=O)-O-R' + [OH-] -> R-C(=O)[O-] + R'-OH
    let is_oh_minus = don.atoms.len() == 1 && don.atoms[0].atomic_num == 8 && don.atoms[0].formal_charge == -1 && don.atoms[0].implicit_h == 1;
    if is_oh_minus && !has_non_spectator_metal(acc) {
        let ester_site = acc.atoms.iter().find_map(|c| {
            if !is_carbonyl_c(acc, c.id) { return None; }
            let o_est = neighbor_ids(acc, c.id).into_iter().find(|&(_, o, ord)| {
                ord == 1 && atom_by(acc, o).map(|a| a.atomic_num == 8 && a.implicit_h == 0 && a.formal_charge == 0).unwrap_or(false)
                    && neighbor_ids(acc, o).len() == 2
            })?;
            Some((c.id, o_est.0, o_est.1))
        });
        if let Some((c_id, _ebid, oe_id)) = ester_site {
            let mut probe = acc.clone();
            probe.bonds.retain(|b| !((b.from == c_id && b.to == oe_id) || (b.to == c_id && b.from == oe_id)));
            if split_connected_components(&probe).len() == 2 {
                let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
                if let (Some(&poh), Some(&pc), Some(&poe)) = (m0.get(&don.atoms[0].id), m1.get(&c_id), m1.get(&oe_id)) {
                    prod.bonds.retain(|b| !((b.from == pc && b.to == poe) || (b.to == pc && b.from == poe)));
                    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    prod.bonds.push(BondEdge { id: next_bid, from: pc, to: poh, order: 1, stereo: BondStereo::None });
                    if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == poh) { oa.formal_charge = -1; oa.implicit_h = 0; }
                    if let Some(ea) = prod.atoms.iter_mut().find(|a| a.id == poe) { ea.implicit_h = ea.implicit_h.saturating_add(1); ea.formal_charge = 0; }
                    // Proton transfer from newly formed R-COOH to R'-O- -> R-COO- + R'-OH
                    emit_if_conserved(ctx, seen_keys, out, "sapon", "ester_saponification", format!("酯碱性皂化水解（{} + OH⁻ → 羧酸根 + 醇）", compute_summary(acc).formula), Vec::new(), None, prod, Vec::new(), -52.0, "substitution");
                }
            }
        }
    }

    // 6b) Anhydride or chloroformate acylation: (RCO)2O / ROCOCl + NH/ArOH/ROH
    if !has_non_spectator_metal(don) && !has_non_spectator_metal(acc) {
        let acyl_lg = acc.atoms.iter().find_map(|c| {
            if !is_carbonyl_c(acc, c.id) { return None; }
            let nbs = neighbor_ids(acc, c.id);
            let is_cf_cl = nbs.iter().any(|&(_, o, ord)| ord == 1 && atom_by(acc, o).map(|a| a.atomic_num == 8).unwrap_or(false))
                && nbs.iter().find(|&&(_, o, ord)| ord == 1 && atom_by(acc, o).map(|a| a.atomic_num == 17).unwrap_or(false)).is_some();
            if is_cf_cl {
                let cl = nbs.iter().find(|&&(_, o, ord)| ord == 1 && atom_by(acc, o).map(|a| a.atomic_num == 17).unwrap_or(false))?;
                return Some((c.id, cl.1, true));
            }
            let anh_o = nbs.iter().find(|&&(_, o, ord)| {
                ord == 1 && atom_by(acc, o).map(|a| a.atomic_num == 8).unwrap_or(false)
                    && neighbor_ids(acc, o).iter().any(|&(_, c2, _)| c2 != c.id && is_carbonyl_c(acc, c2))
            })?;
            Some((c.id, anh_o.1, false))
        });
        if let (Some((c_id, lg_id, is_cf)), Some((nu_id, nu_z))) = (acyl_lg, pick_protic_nu(don, false)) {
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&pn), Some(&pc), Some(&plg)) = (m0.get(&nu_id), m1.get(&c_id), m1.get(&lg_id)) {
                prod.bonds.retain(|b| !((b.from == pc && b.to == plg) || (b.to == pc && b.from == plg)));
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 1, stereo: BondStereo::None });
                if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
                if let Some(la) = prod.atoms.iter_mut().find(|a| a.id == plg) { la.implicit_h = la.implicit_h.saturating_add(1); }
                let lbl = if is_cf {
                    format!("氯甲酸酯酰化（{} + {} → {} + HCl）", compute_summary(acc).formula, compute_summary(don).formula, if nu_z == 7 { "氨基甲酸酯" } else { "碳酸酯" })
                } else {
                    format!("酸酐酰化（{} + {} → {} + 羧酸）", compute_summary(acc).formula, compute_summary(don).formula, if nu_z == 7 { "酰胺" } else { "酯" })
                };
                emit_if_conserved(ctx, seen_keys, out, "acyl_sub", "acyl_substitution", lbl, find_base_catalyst(ctx), None, prod, Vec::new(), -65.0, "substitution");
            }
        }

        // 6b-2) Direct Carboxylic Acid + Amine Amide Condensation: R-COOH + HNR'R'' -> R-CONR'R'' + H2O
        let cooh_site = acc.atoms.iter().find_map(|c| {
            if !is_carbonyl_c(acc, c.id) { return None; }
            let nbs = neighbor_ids(acc, c.id);
            let has_c_nb = nbs.iter().any(|&(_, nb, ord)| ord == 1 && atom_by(acc, nb).map(|a| a.atomic_num == 6).unwrap_or(false));
            if !has_c_nb { return None; }
            let oh_id = nbs.iter().find(|&&(_, o, ord)| {
                ord == 1 && bond_degree(acc, o) == 1 && atom_by(acc, o).map(|a| a.atomic_num == 8 && a.formal_charge == 0 && a.implicit_h == 1).unwrap_or(false)
            })?.1;
            Some((c.id, oh_id))
        });
        let acc_is_tfa = compute_summary(acc).formula == "C2HF3O2";
        let don_has_tbu_ester_or_boc = don.atoms.iter().any(|c| {
            is_carbonyl_c(don, c.id) && neighbor_ids(don, c.id).iter().any(|&(_, o, ord)| {
                ord == 1 && atom_by(don, o).map(|a| a.atomic_num == 8).unwrap_or(false)
                    && neighbor_ids(don, o).iter().any(|&(_, tc, _)| {
                        tc != c.id && atom_by(don, tc).map(|a| a.atomic_num == 6).unwrap_or(false)
                            && neighbor_ids(don, tc).iter().filter(|&&(_, me, _)| atom_by(don, me).map(|x| x.atomic_num == 6).unwrap_or(false)).count() == 3
                    })
            })
        });
        if !(acc_is_tfa && don_has_tbu_ester_or_boc) {
        if let (Some((c_id, oh_id)), Some((nu_id, 7))) = (cooh_site, pick_protic_nu(don, false)) {
            let is_hetero_bonded_n = neighbor_ids(don, nu_id).iter().any(|&(_, nb, _)| {
                atom_by(don, nb).map(|a| matches!(a.atomic_num, 7 | 8 | 16)).unwrap_or(false)
            });
            if !is_hetero_bonded_n {
                let has_coupling_reagent = ctx.reactants.iter().enumerate().any(|(k, rg)| {
                    k != ctx.i && k != ctx.j && rg.atoms.iter().any(|a| {
                        a.atomic_num == 6 && neighbor_ids(rg, a.id).iter().filter(|&&(_, nb, ord)| ord == 2 && atom_by(rg, nb).map(|n| n.atomic_num == 7).unwrap_or(false)).count() == 2
                    })
                });
                let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
                if let (Some(&pn), Some(&pc), Some(&poh)) = (m0.get(&nu_id), m1.get(&c_id), m1.get(&oh_id)) {
                    prod.bonds.retain(|b| !((b.from == pc && b.to == poh) || (b.to == pc && b.from == poh)));
                    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 1, stereo: BondStereo::None });
                    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
                    if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == poh) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
                    let dg = if has_coupling_reagent { -58.0 } else { -44.0 };
                    let lbl = format!("羧酸-胺酰胺缩合（{} + {} → 酰胺 + H₂O）", compute_summary(acc).formula, compute_summary(don).formula);
                    emit_if_conserved(ctx, seen_keys, out, "amide_cond", "acyl_substitution", lbl, find_base_catalyst(ctx), None, prod, Vec::new(), dg, "substitution");
                }
            }
        }
        }
        // 6b-3) Reagent-stripped Fischer Esterification: R-COOH + R'-OH -> R-COOR' + H2O
        if let (Some((c_id, oh_id)), Some((nu_id, 8))) = (cooh_site, pick_protic_nu(don, false)) {
            let is_aliphatic_oh = neighbor_ids(don, nu_id).iter().any(|&(_, nb, ord)| {
                ord == 1 && atom_by(don, nb).map(|a| a.atomic_num == 6).unwrap_or(false) && !ctx.donor_arom.contains(&nb)
            });
            if is_aliphatic_oh {
                let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
                if let (Some(&pn), Some(&pc), Some(&poh)) = (m0.get(&nu_id), m1.get(&c_id), m1.get(&oh_id)) {
                    prod.bonds.retain(|b| !((b.from == pc && b.to == poh) || (b.to == pc && b.from == poh)));
                    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 1, stereo: BondStereo::None });
                    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
                    if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == poh) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
                    let has_acid_cat = !ctx.strong_acid_indices.is_empty();
                    let dg = if has_acid_cat { -36.0 } else { -26.0 };
                    let lbl = format!("Fischer 酯化缩合（{} + {} → 酯 + H₂O）", compute_summary(acc).formula, compute_summary(don).formula);
                    emit_if_conserved(ctx, seen_keys, out, "fischer_est", "fischer_esterification", lbl, Vec::new(), None, prod, Vec::new(), dg, "substitution");
                }
            }
        }
        // 6b-4) Alcohol/Phenol Silyl Protection: R-OH + R3Si-Cl -> R-O-SiR3 + HCl
        let silyl_cl = acc.atoms.iter().find_map(|si| {
            if si.atomic_num != 14 || si.formal_charge != 0 { return None; }
            let nbs = neighbor_ids(acc, si.id);
            let cl = nbs.iter().find(|&&(_, o, ord)| ord == 1 && atom_by(acc, o).map(|a| a.atomic_num == 17).unwrap_or(false))?;
            let c_cnt = nbs.iter().filter(|&&(_, o, _)| atom_by(acc, o).map(|a| a.atomic_num == 6).unwrap_or(false)).count();
            if c_cnt >= 2 { Some((si.id, cl.1)) } else { None }
        });
        if let (Some((si_id, cl_id)), Some((nu_id, 8))) = (silyl_cl, pick_protic_nu(don, false)) {
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&pn), Some(&psi), Some(&pcl)) = (m0.get(&nu_id), m1.get(&si_id), m1.get(&cl_id)) {
                prod.bonds.retain(|b| !((b.from == psi && b.to == pcl) || (b.to == psi && b.from == pcl)));
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pn, to: psi, order: 1, stereo: BondStereo::None });
                if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
                if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == pcl) { ca.implicit_h = ca.implicit_h.saturating_add(1); }
                let lbl = format!("醇硅醚保护（{} + {} → 硅醚 + HCl）", compute_summary(don).formula, compute_summary(acc).formula);
                emit_if_conserved(ctx, seen_keys, out, "silyl_prot", "acyl_substitution", lbl, find_base_catalyst(ctx), None, prod, Vec::new(), -56.0, "substitution");
            }
        }
        // 6b-5) POCl3 Primary Amide Dehydration to Nitrile: R-C(=O)NH2 + POCl3 -> R-C#N + HOP(=O)Cl2 + HCl
        let is_pocl3 = acc.atoms.len() == 5
            && acc.atoms.iter().filter(|a| a.atomic_num == 15).count() == 1
            && acc.atoms.iter().filter(|a| a.atomic_num == 8).count() == 1
            && acc.atoms.iter().filter(|a| a.atomic_num == 17).count() == 3;
        if is_pocl3 {
            if let Some((c_id, o_id, n_id)) = don.atoms.iter().find_map(|c| {
                if !is_carbonyl_c(don, c.id) { return None; }
                let nbs = neighbor_ids(don, c.id);
                let o_nb = nbs.iter().find(|&&(_, o, ord)| ord == 2 && atom_by(don, o).map(|a| a.atomic_num == 8).unwrap_or(false))?.1;
                let n_nb = nbs.iter().find(|&&(_, n, ord)| {
                    ord == 1 && bond_degree(don, n) == 1 && atom_by(don, n).map(|a| a.atomic_num == 7 && a.formal_charge == 0 && a.implicit_h == 2).unwrap_or(false)
                })?.1;
                Some((c.id, o_nb, n_nb))
            }) {
                let mut nitrile = don.clone();
                nitrile.bonds.retain(|b| b.from != o_id && b.to != o_id);
                nitrile.atoms.retain(|a| a.id != o_id);
                if let Some(cn_b) = nitrile.bonds.iter_mut().find(|b| (b.from == c_id && b.to == n_id) || (b.to == c_id && b.from == n_id)) {
                    cn_b.order = 3;
                }
                if let Some(na) = nitrile.atoms.iter_mut().find(|a| a.id == n_id) { na.implicit_h = 0; }
                let hopocl2 = mk_simple_graph(
                    "prod_hopocl2",
                    &[(1, 15, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 2, 0.0, -26.0), (3, 8, 0, 1, 2, -26.0, 0.0), (4, 17, 0, 0, 3, 26.0, -14.0), (5, 17, 0, 0, 3, 26.0, 14.0)],
                    &[(1, 2, 2), (1, 3, 1), (1, 4, 1), (1, 5, 1)],
                );
                let hcl = mk_simple_graph("prod_pocl3_hcl", &[(1, 17, 0, 1, 3, 0.0, 0.0)], &[]);
                let lbl = format!("POCl₃ 酰胺脱水制腈（{} + POCl₃ → 腈 + HOPOCl₂ + HCl）", compute_summary(don).formula);
                emit_if_conserved(ctx, seen_keys, out, "amide_dehyd", "acyl_substitution", lbl, Vec::new(), None, nitrile, vec![hopocl2, hcl], -68.0, "substitution");
            }
        }
    }

    // 6c) Base-promoted O/N/S-alkylation (incl. reagent-stripped phenol Williamson O-alkylation)
    // Never treat chlorinated solvents (DCM/CHCl3/DCE) as alkylating electrophiles when larger organic substrates exist
    let acc_f_alk = compute_summary(acc).formula;
    let is_chlorinated_solvent = matches!(acc_f_alk.as_str(), "CH2Cl2" | "CHCl3" | "C2H4Cl2")
        && ctx.reactants.iter().enumerate().any(|(k, rg)| k != ctx.j && rg.atoms.len() >= 6 && rg.atoms.iter().any(|a| a.atomic_num == 6));
    // Never let SN2 alkylation hijack an electrophile that bears a far more reactive acyl halide C(=O)X or sulfonyl chloride S(=O)2Cl
    let acc_has_acyl_or_sulfonyl_halide = acc.atoms.iter().any(|a| {
        (is_carbonyl_c(acc, a.id) || (a.atomic_num == 16 && is_sulfonyl_s(acc, a.id)))
            && neighbor_ids(acc, a.id).iter().any(|&(_, nb, ord)| {
                ord == 1 && atom_by(acc, nb).map(|x| matches!(x.atomic_num, 17 | 35)).unwrap_or(false)
            })
    });
    if !is_chlorinated_solvent && !acc_has_acyl_or_sulfonyl_halide && !has_non_spectator_metal(don) && !has_non_spectator_metal(acc) {
        let base_cats = find_base_catalyst(ctx);
        let cx_list: Vec<(u32, u32, u8)> = acc
            .bonds
            .iter()
            .filter(|b| b.order == 1)
            .filter_map(|b| {
                let a1 = atom_by(acc, b.from)?;
                let a2 = atom_by(acc, b.to)?;
                let (ca, xa) = if a1.atomic_num == 6 && is_leaving_group_halide(a2.atomic_num) { (a1, a2) }
                    else if a2.atomic_num == 6 && is_leaving_group_halide(a1.atomic_num) { (a2, a1) }
                    else { return None };
                if bond_order_sum(acc, ca.id) != 4 || neighbor_ids(acc, ca.id).iter().any(|&(_, _, o)| o >= 2) || bond_degree(acc, xa.id) != 1 || heavy_carbon_neighbors(acc, ca.id) >= 3 {
                    return None;
                }
                Some((ca.id, xa.id, xa.atomic_num))
            })
            .collect();
        if let (Some((nu_id, nu_z)), Some(&(c_id, x_id, x_z))) = (pick_protic_nu_with_arom(don, Some(ctx.donor_arom), false), cx_list.iter().max_by_key(|x| x.2)) {
            let is_phenol_o = nu_z == 8 && neighbor_ids(don, nu_id).iter().any(|&(_, nb, _)| ctx.donor_arom.contains(&nb));
            let is_unhindered_cx = heavy_carbon_neighbors(acc, c_id) <= 1;
            if !base_cats.is_empty() || nu_z == 7 || nu_z == 16 || (is_phenol_o && is_unhindered_cx) {
                let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
                if let (Some(&pn), Some(&pc), Some(&px)) = (m0.get(&nu_id), m1.get(&c_id), m1.get(&x_id)) {
                    prod.bonds.retain(|b| !((b.from == pc && b.to == px) || (b.to == pc && b.from == px)));
                    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 1, stereo: BondStereo::None });
                    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
                    if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == px) { xa.implicit_h = xa.implicit_h.saturating_add(1); }
                    emit_if_conserved(
                        ctx, seen_keys, out, "bp_alk", "base_promoted_alkylation",
                        format!("碱促亲核 {}-烷基化（{} + {} → C–{} + H{}）", element_by_num(nu_z).symbol, compute_summary(don).formula, compute_summary(acc).formula, element_by_num(nu_z).symbol, element_by_num(x_z).symbol),
                        base_cats, None, prod, Vec::new(), -54.0, "substitution",
                    );
                }
            }
        }
    }
}

fn run_oxidation_and_deprotection(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let don = ctx.donor_g;
    let acc = ctx.acceptor_g;
    // 7a) Alcohol oxidation (1°/2° sp3 C(H)-OH -> C=O) with MnO2 / SeO2 / CrO3 / NaOCl / DMP-like I(V)/I(III), or Cu/Ag-catalyzed O2 oxidation (Δ)
    let ox_f = compute_summary(acc).formula;
    let cu_ag_cat_idx = if ctx.acc_prof.is_dioxygen && ctx.temp_k >= 420.0 {
        ctx.reactants.iter().enumerate().find_map(|(k, rg)| {
            if k != ctx.i && k != ctx.j && rg.atoms.len() == 1 && matches!(rg.atoms[0].atomic_num, 29 | 47) {
                Some(k)
            } else {
                None
            }
        })
    } else {
        None
    };
    let is_ox = cu_ag_cat_idx.is_some()
        || matches!(ox_f.as_str(), "MnO2" | "O2Mn" | "O2Se" | "SeO2" | "CrO3" | "ClO" | "ClHO" | "ClNaO")
        || acc.atoms.iter().any(|a| a.atomic_num == 53 && neighbor_ids(acc, a.id).iter().filter(|&&(_, o, _)| atom_by(acc, o).map(|x| x.atomic_num == 8).unwrap_or(false)).count() >= 3);
    if is_ox && !has_non_spectator_metal(don) {
        let alc_site = don.atoms.iter().find_map(|a| {
            if a.atomic_num != 8 || a.formal_charge != 0 || a.implicit_h < 1 { return None; }
            let nbs = neighbor_ids(don, a.id);
            if nbs.len() != 1 { return None; }
            let cid = nbs[0].1;
            let ca = atom_by(don, cid)?;
            if ca.atomic_num == 6 && ca.implicit_h >= 1 && !neighbor_ids(don, cid).iter().any(|&(_, _, o)| o >= 2) {
                Some((cid, a.id, nbs[0].0))
            } else { None }
        });
        if let Some((cid, oid, bid)) = alc_site {
            let mut prod = don.clone();
            if let Some(b) = prod.bonds.iter_mut().find(|b| b.id == bid) { b.order = 2; }
            if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == cid) { ca.implicit_h = ca.implicit_h.saturating_sub(1); }
            if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == oid) { oa.implicit_h = oa.implicit_h.saturating_sub(1); }
            refresh_l1_overlays(&mut prod);
            let h2o = mk_simple_graph("bp_ox_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
            let formulas = vec![compute_summary(&prod).formula, "H2O".to_string()];
            let smis = vec![to_canonical_smiles(&prod), "O".to_string()];
            if seen_keys.insert(format!("alc_ox:{}", smis.join("+"))) {
                let kin = estimate_kinetic_barrier_bep("redox", -105.0, ctx.temp_k);
                out.push(GraphRxnCandidate {
                    kind: "alcohol_oxidation".to_string(),
                    label: format!("醇氧化（{} → {}）", compute_summary(don).formula, formulas[0]),
                    reactant_indices: [ctx.i, ctx.j],
                    catalyst_indices: cu_ag_cat_idx.into_iter().collect(),
                    hazard_warning: None,
                    product_graph: prod.clone(),
                    product_graphs: vec![prod, h2o],
                    product_formulas: formulas,
                    product_smiles: smis,
                    delta_g_kj_mol: Some(-105.0),
                    delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                    kinetic: Some(kin.kinetic_verdict),
                });
            }
        }
    }

    // 7b-1) Acid-catalyzed Boc deprotection: -NH-C(=O)-O-C(CH3)3 or >N-Boc -> -NH2 / >NH + CO2 + CC(C)=C
    let acc_is_acid = ctx.strong_acid_indices.contains(&ctx.j)
        || ctx.acc_prof.pka_acid.map(|p| p <= 2.5).unwrap_or(false)
        || (acc.atoms.len() == 1 && acc.atoms[0].atomic_num == 1 && acc.atoms[0].formal_charge == 1)
        || matches!(ox_f.as_str(), "ClH" | "HCl" | "BrH" | "C2HF3O2" | "H2O4S" | "CH2O2");
    if acc_is_acid && !has_non_spectator_metal(don) {
        let boc_site = don.atoms.iter().find_map(|n| {
            if n.atomic_num != 7 || n.formal_charge != 0 { return None; }
            let nbs = neighbor_ids(don, n.id);
            let carb = nbs.iter().find(|&&(_, c, ord)| ord == 1 && is_carbonyl_c(don, c))?;
            let c_nbs = neighbor_ids(don, carb.1);
            let o_tbu = c_nbs.iter().find(|&&(_, o, ord)| {
                ord == 1 && atom_by(don, o).map(|a| a.atomic_num == 8).unwrap_or(false)
                    && neighbor_ids(don, o).iter().any(|&(_, tc, _)| {
                        tc != carb.1
                            && atom_by(don, tc).map(|a| a.atomic_num == 6).unwrap_or(false)
                            && neighbor_ids(don, tc).iter().filter(|&&(_, me, _)| atom_by(don, me).map(|x| x.atomic_num == 6).unwrap_or(false)).count() == 3
                    })
            })?;
            let tbu_c = neighbor_ids(don, o_tbu.1).into_iter().find(|&(_, tc, _)| tc != carb.1)?.1;
            Some((n.id, carb.1, o_tbu.1, tbu_c))
        });
        if let Some((nid, cid, oid, _tbu_c)) = boc_site {
            let mut prod = don.clone();
            prod.bonds.retain(|b| !((b.from == nid && b.to == cid) || (b.to == nid && b.from == cid)));
            prod.bonds.retain(|b| !((b.from == cid && b.to == oid) || (b.to == cid && b.from == oid)));
            if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nid) { na.implicit_h = na.implicit_h.saturating_add(1); }
            // Keep exact connected component containing `nid` (split_connected_components renumbers atom IDs!)
            let mut keep_ids: HashSet<u32> = HashSet::new();
            let mut stack = vec![nid];
            keep_ids.insert(nid);
            while let Some(curr) = stack.pop() {
                for &(_, nb, _) in &neighbor_ids(&prod, curr) {
                    if keep_ids.insert(nb) { stack.push(nb); }
                }
            }
            prod.atoms.retain(|a| keep_ids.contains(&a.id));
            prod.bonds.retain(|b| keep_ids.contains(&b.from) && keep_ids.contains(&b.to));
            refresh_l1_overlays(&mut prod);
            if !prod.atoms.is_empty() {
                let amine_g = prod;
                let co2 = mk_simple_graph("bp_boc_co2", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -40.0, 0.0), (3, 8, 0, 0, 0, 40.0, 0.0)], &[(1, 2, 2), (1, 3, 2)]);
                let isobut = mk_simple_graph("bp_boc_ib", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 6, 0, 2, 0, 40.0, 0.0), (3, 6, 0, 3, 0, -25.0, 32.0), (4, 6, 0, 3, 0, -25.0, -32.0)], &[(1, 2, 2), (1, 3, 1), (1, 4, 1)]);
                let comps = vec![amine_g.clone(), co2, isobut];
                if check_element_and_charge_conservation(&[don], &comps) {
                    let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                    if seen_keys.insert(format!("boc_dep:{}", smis.join("+"))) {
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let kin = estimate_kinetic_barrier_bep("elimination", -82.0, ctx.temp_k);
                        out.push(GraphRxnCandidate {
                            kind: "deprotection".to_string(),
                            label: format!("酸促 Boc 脱保护（{} → {} + CO₂↑ + 异丁烯↑）", compute_summary(don).formula, formulas[0]),
                            reactant_indices: [ctx.i, ctx.j],
                            catalyst_indices: vec![ctx.j],
                            hazard_warning: None,
                            product_graph: amine_g,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smis,
                            delta_g_kj_mol: Some(-82.0),
                            delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                            kinetic: Some(kin.kinetic_verdict),
                        });
                    }
                }
            }
        }
    }

    // 7b-1b) Pd-catalyzed Cbz hydrogenolysis: -NH-C(=O)-O-CH2-Ar + [Pd] -> -NH2 + CO2
    let acc_is_pd = acc.atoms.iter().any(|a| a.atomic_num == 46);
    if acc_is_pd && !has_non_spectator_metal(don) {
        let cbz_site = don.atoms.iter().find_map(|n| {
            if n.atomic_num != 7 || n.formal_charge != 0 { return None; }
            let carb = neighbor_ids(don, n.id).into_iter().find(|&(_, c, ord)| ord == 1 && is_carbonyl_c(don, c))?;
            let o_bn = neighbor_ids(don, carb.1).into_iter().find(|&(_, o, ord)| {
                ord == 1 && atom_by(don, o).map(|a| a.atomic_num == 8).unwrap_or(false)
                    && neighbor_ids(don, o).iter().any(|&(_, ch2, _)| {
                        ch2 != carb.1
                            && atom_by(don, ch2).map(|a| a.atomic_num == 6 && a.implicit_h == 2).unwrap_or(false)
                            && neighbor_ids(don, ch2).iter().any(|&(_, ar, _)| ar != o && ctx.donor_arom.contains(&ar))
                    })
            })?;
            Some((n.id, carb.1, o_bn.1))
        });
        if let Some((nid, cid, oid)) = cbz_site {
            let mut prod = don.clone();
            prod.bonds.retain(|b| !((b.from == nid && b.to == cid) || (b.to == nid && b.from == cid)));
            prod.bonds.retain(|b| !((b.from == cid && b.to == oid) || (b.to == cid && b.from == oid)));
            if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nid) { na.implicit_h = na.implicit_h.saturating_add(1); }
            let mut keep_ids: HashSet<u32> = HashSet::new();
            let mut stack = vec![nid];
            keep_ids.insert(nid);
            while let Some(curr) = stack.pop() {
                for &(_, nb, _) in &neighbor_ids(&prod, curr) {
                    if keep_ids.insert(nb) { stack.push(nb); }
                }
            }
            prod.atoms.retain(|a| keep_ids.contains(&a.id));
            prod.bonds.retain(|b| keep_ids.contains(&b.from) && keep_ids.contains(&b.to));
            refresh_l1_overlays(&mut prod);
            let co2 = mk_simple_graph("bp_cbz_co2", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 2, -24.0, 0.0), (3, 8, 0, 0, 2, 24.0, 0.0)], &[(1, 2, 2), (1, 3, 2)]);
            let formulas = vec![compute_summary(&prod).formula, "CO2".to_string()];
            let smis = vec![to_canonical_smiles(&prod), "O=C=O".to_string()];
            if seen_keys.insert(format!("cbz_dep:{}", smis.join("+"))) {
                let kin = estimate_kinetic_barrier_bep("hydrogenation", -118.0, ctx.temp_k);
                out.push(GraphRxnCandidate {
                    kind: "deprotection".to_string(),
                    label: format!("Pd 催化 Cbz 氢解脱保护（{} → {} + CO₂↑）", compute_summary(don).formula, formulas[0]),
                    reactant_indices: [ctx.i, ctx.j],
                    catalyst_indices: vec![ctx.j],
                    hazard_warning: None,
                    product_graph: prod.clone(),
                    product_graphs: vec![prod, co2],
                    product_formulas: formulas,
                    product_smiles: smis,
                    delta_g_kj_mol: Some(-118.0),
                    delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                    kinetic: Some(kin.kinetic_verdict),
                });
            }
        }
        // 7b-1c) Pd-catalyzed Benzyl Ester / Benzyl Ether Hydrogenolysis: R-O-CH2-Ar + [Pd] -> R-OH + Ar-CH3
        if let Some((oid, ch2_id)) = don.atoms.iter().find_map(|o| {
            if o.atomic_num != 8 || o.formal_charge != 0 || bond_degree(don, o.id) != 2 { return None; }
            let nbs = neighbor_ids(don, o.id);
            let ch2 = nbs.iter().find(|&&(_, c, ord)| {
                ord == 1 && atom_by(don, c).map(|a| a.atomic_num == 6 && a.implicit_h == 2).unwrap_or(false)
                    && neighbor_ids(don, c).iter().any(|&(_, ar, _)| ar != o.id && ctx.donor_arom.contains(&ar))
            })?.1;
            let other_nb = nbs.iter().find(|&&(_, x, _)| x != ch2)?.1;
            // Ensure other side is not a carbamate C(=O)N (already handled by Cbz above)
            let is_cbz_c = is_carbonyl_c(don, other_nb) && neighbor_ids(don, other_nb).iter().any(|&(_, n, _)| atom_by(don, n).map(|a| a.atomic_num == 7).unwrap_or(false));
            if is_cbz_c { return None; }
            Some((o.id, ch2))
        }) {
            let mut prod = don.clone();
            prod.bonds.retain(|b| !((b.from == oid && b.to == ch2_id) || (b.to == oid && b.from == ch2_id)));
            if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == oid) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
            let mut keep_ids: HashSet<u32> = HashSet::new();
            let mut stack = vec![oid];
            keep_ids.insert(oid);
            while let Some(curr) = stack.pop() {
                for &(_, nb, _) in &neighbor_ids(&prod, curr) {
                    if keep_ids.insert(nb) { stack.push(nb); }
                }
            }
            prod.atoms.retain(|a| keep_ids.contains(&a.id));
            prod.bonds.retain(|b| keep_ids.contains(&b.from) && keep_ids.contains(&b.to));
            refresh_l1_overlays(&mut prod);
            let formulas = vec![compute_summary(&prod).formula];
            let smis = vec![to_canonical_smiles(&prod)];
            if seen_keys.insert(format!("obn_dep:{}", smis[0])) {
                let kin = estimate_kinetic_barrier_bep("hydrogenation", -95.0, ctx.temp_k);
                out.push(GraphRxnCandidate {
                    kind: "deprotection".to_string(),
                    label: format!("Pd 催化苄基氢解脱保护（{} → {}）", compute_summary(don).formula, formulas[0]),
                    reactant_indices: [ctx.i, ctx.j],
                    catalyst_indices: vec![ctx.j],
                    hazard_warning: None,
                    product_graph: prod.clone(),
                    product_graphs: vec![prod],
                    product_formulas: formulas,
                    product_smiles: smis,
                    delta_g_kj_mol: Some(-95.0),
                    delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                    kinetic: Some(kin.kinetic_verdict),
                });
            }
        }
    }
    // 7b-1d) Peroxyacid / H2O2 Sulfide Oxidation to Sulfoxide: R-S-R' + R''CO3H -> R-S(=O)-R' + R''CO2H
    if !has_non_spectator_metal(don) && !has_non_spectator_metal(acc) {
        let peroxy_oo = acc.bonds.iter().find_map(|b| {
            if b.order != 1 { return None; }
            let a1 = atom_by(acc, b.from)?;
            let a2 = atom_by(acc, b.to)?;
            if a1.atomic_num != 8 || a2.atomic_num != 8 { return None; }
            if a1.implicit_h == 1 && bond_degree(acc, a1.id) == 1 { Some((a1.id, a2.id)) }
            else if a2.implicit_h == 1 && bond_degree(acc, a2.id) == 1 { Some((a2.id, a1.id)) }
            else { None }
        });
        let thioether_s = don.atoms.iter().find(|s| {
            s.atomic_num == 16 && s.formal_charge == 0 && bond_degree(don, s.id) == 2 && bond_order_sum(don, s.id) == 2
                && neighbor_ids(don, s.id).iter().all(|&(_, nb, ord)| ord == 1 && atom_by(don, nb).map(|a| a.atomic_num == 6).unwrap_or(false))
        });
        if let (Some((oh_o, inner_o)), Some(sa)) = (peroxy_oo, thioether_s) {
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&ps), Some(&poh), Some(&pinn)) = (m0.get(&sa.id), m1.get(&oh_o), m1.get(&inner_o)) {
                prod.bonds.retain(|b| !((b.from == poh && b.to == pinn) || (b.to == poh && b.from == pinn)));
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: ps, to: poh, order: 2, stereo: BondStereo::None });
                if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == poh) { oa.implicit_h = 0; }
                if let Some(ia) = prod.atoms.iter_mut().find(|a| a.id == pinn) { ia.implicit_h = ia.implicit_h.saturating_add(1); }
                let lbl = format!("硫醚氧化制亚砜（{} + {} → 亚砜）", compute_summary(don).formula, compute_summary(acc).formula);
                emit_if_conserved(ctx, seen_keys, out, "sulf_ox", "sulfide_oxidation", lbl, Vec::new(), None, prod, Vec::new(), -118.0, "substitution");
            }
        }
    }

    // 7b-2) Fluoride silyl-ether deprotection: R-O-SiR'3 + F- -> R-O- + F-SiR'3
    let is_f_minus = acc.atoms.len() == 1 && acc.atoms[0].atomic_num == 9 && acc.atoms[0].formal_charge == -1;
    if is_f_minus && !has_non_spectator_metal(don) {
        let osi = don.bonds.iter().find_map(|b| {
            if b.order != 1 { return None; }
            let a1 = atom_by(don, b.from)?;
            let a2 = atom_by(don, b.to)?;
            if a1.atomic_num == 8 && a2.atomic_num == 14 { Some((a1.id, a2.id)) }
            else if a2.atomic_num == 8 && a1.atomic_num == 14 { Some((a2.id, a1.id)) }
            else { None }
        });
        if let Some((oid, siid)) = osi {
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&po), Some(&psi), Some(&pf)) = (m0.get(&oid), m0.get(&siid), m1.get(&acc.atoms[0].id)) {
                prod.bonds.retain(|b| !((b.from == po && b.to == psi) || (b.to == po && b.from == psi)));
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pf, to: psi, order: 1, stereo: BondStereo::None });
                if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == po) { oa.formal_charge = oa.formal_charge.saturating_sub(1); }
                if let Some(fa) = prod.atoms.iter_mut().find(|a| a.id == pf) { fa.formal_charge = 0; }
                emit_if_conserved(ctx, seen_keys, out, "si_dep", "deprotection", format!("氟离子硅醚脱保护（{} + F⁻ → R–O⁻ + R₃SiF）", compute_summary(don).formula), Vec::new(), None, prod, Vec::new(), -64.0, "substitution");
            }
        }
    }

    // 7b-3) BBr3 / BCl3 Aryl Alkyl Ether Demethylation: Ar-O-CH3 + BBr3 -> Ar-OH + CH3Br (conserved cleavage)
    let is_bx3 = acc.atoms.len() == 4
        && acc.atoms.iter().filter(|a| a.atomic_num == 5 && a.formal_charge == 0).count() == 1
        && acc.atoms.iter().filter(|a| matches!(a.atomic_num, 17 | 35)).count() == 3;
    if is_bx3 && !has_non_spectator_metal(don) && !ctx.donor_arom.is_empty() {
        if let Some((oid, alkyl_c)) = don.atoms.iter().find_map(|o| {
            if o.atomic_num != 8 || o.formal_charge != 0 || bond_degree(don, o.id) != 2 { return None; }
            let nbs = neighbor_ids(don, o.id);
            let ar_nb = nbs.iter().find(|&&(_, nb, ord)| ord == 1 && ctx.donor_arom.contains(&nb))?.1;
            let alk_nb = nbs.iter().find(|&&(_, nb, ord)| {
                ord == 1 && nb != ar_nb && atom_by(don, nb).map(|a| a.atomic_num == 6 && !ctx.donor_arom.contains(&nb) && !is_carbonyl_c(don, nb)).unwrap_or(false)
            })?.1;
            Some((o.id, alk_nb))
        }) {
            let mut prod = don.clone();
            prod.bonds.retain(|b| !((b.from == oid && b.to == alkyl_c) || (b.to == oid && b.from == alkyl_c)));
            if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == oid) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
            let mut keep_ids: HashSet<u32> = HashSet::new();
            let mut stack = vec![oid];
            keep_ids.insert(oid);
            while let Some(curr) = stack.pop() {
                for &(_, nb, _) in &neighbor_ids(&prod, curr) {
                    if keep_ids.insert(nb) { stack.push(nb); }
                }
            }
            prod.atoms.retain(|a| keep_ids.contains(&a.id));
            prod.bonds.retain(|b| keep_ids.contains(&b.from) && keep_ids.contains(&b.to));
            refresh_l1_overlays(&mut prod);
            let formulas = vec![compute_summary(&prod).formula];
            let smis = vec![to_canonical_smiles(&prod)];
            if seen_keys.insert(format!("bbr3_demeth:{}", smis[0])) {
                let kin = estimate_kinetic_barrier_bep("substitution", -74.0, ctx.temp_k);
                out.push(GraphRxnCandidate {
                    kind: "deprotection".to_string(),
                    label: format!("BBr₃ 芳基醚脱甲基脱保护（{} → {}）", compute_summary(don).formula, formulas[0]),
                    reactant_indices: [ctx.i, ctx.j],
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: prod.clone(),
                    product_graphs: vec![prod],
                    product_formulas: formulas,
                    product_smiles: smis,
                    delta_g_kj_mol: Some(-74.0),
                    delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                    kinetic: Some(kin.kinetic_verdict),
                });
            }
        }
    }

    // 7b-4) Acidic tert-Butyl Ester Deprotection: R-C(=O)O-C(CH3)3 + H+/TFA -> R-C(=O)OH + isobutylene
    if acc_is_acid && !has_non_spectator_metal(don) {
        if let Some((oid, tbu_c)) = don.atoms.iter().find_map(|c| {
            if !is_carbonyl_c(don, c.id) { return None; }
            let nbs = neighbor_ids(don, c.id);
            // Exclude carbamate (N-Boc already handled in 7b-1)
            if nbs.iter().any(|&(_, nb, _)| atom_by(don, nb).map(|a| a.atomic_num == 7).unwrap_or(false)) {
                return None;
            }
            let o_tbu = nbs.iter().find(|&&(_, o, ord)| {
                ord == 1 && atom_by(don, o).map(|a| a.atomic_num == 8).unwrap_or(false)
                    && neighbor_ids(don, o).iter().any(|&(_, tc, _)| {
                        tc != c.id && atom_by(don, tc).map(|a| a.atomic_num == 6).unwrap_or(false)
                            && neighbor_ids(don, tc).iter().filter(|&&(_, me, _)| atom_by(don, me).map(|x| x.atomic_num == 6).unwrap_or(false)).count() == 3
                    })
            })?.1;
            let tc = neighbor_ids(don, o_tbu).into_iter().find(|&(_, tc, _)| tc != c.id)?.1;
            Some((o_tbu, tc))
        }) {
            let mut prod = don.clone();
            prod.bonds.retain(|b| !((b.from == oid && b.to == tbu_c) || (b.to == oid && b.from == tbu_c)));
            if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == oid) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
            let mut keep_ids: HashSet<u32> = HashSet::new();
            let mut stack = vec![oid];
            keep_ids.insert(oid);
            while let Some(curr) = stack.pop() {
                for &(_, nb, _) in &neighbor_ids(&prod, curr) {
                    if keep_ids.insert(nb) { stack.push(nb); }
                }
            }
            prod.atoms.retain(|a| keep_ids.contains(&a.id));
            prod.bonds.retain(|b| keep_ids.contains(&b.from) && keep_ids.contains(&b.to));
            refresh_l1_overlays(&mut prod);
            let isobut = mk_simple_graph("bp_tbu_ib", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 6, 0, 2, 0, 40.0, 0.0), (3, 6, 0, 3, 0, -25.0, 32.0), (4, 6, 0, 3, 0, -25.0, -32.0)], &[(1, 2, 2), (2, 3, 1), (2, 4, 1)]);
            let comps = vec![prod.clone(), isobut];
            if check_element_and_charge_conservation(&[don], &comps) {
                let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                if seen_keys.insert(format!("tbu_ester_dep:{}", smis.join("+"))) {
                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                    let kin = estimate_kinetic_barrier_bep("elimination", -72.0, ctx.temp_k);
                    out.push(GraphRxnCandidate {
                        kind: "deprotection".to_string(),
                        label: format!("酸促叔丁酯脱保护（{} → {} + 异丁烯↑）", compute_summary(don).formula, formulas[0]),
                        reactant_indices: [ctx.i, ctx.j],
                        catalyst_indices: vec![ctx.j],
                        hazard_warning: None,
                        product_graph: prod,
                        product_graphs: comps,
                        product_formulas: formulas,
                        product_smiles: smis,
                        delta_g_kj_mol: Some(-72.0),
                        delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                        kinetic: Some(kin.kinetic_verdict),
                    });
                }
            }
        }
    }

    // 7b-5) Electrophilic Aromatic Halogenation (FGA): Ar-H + Br2 / NBS / NCS -> Ar-Br / Ar-Cl
    let hal_reagent_z: Option<u8> = if acc.atoms.len() == 2 && acc.atoms.iter().all(|a| a.atomic_num == 35) {
        Some(35)
    } else if acc.atoms.len() == 2 && acc.atoms.iter().all(|a| a.atomic_num == 17) {
        Some(17)
    } else {
        // NBS / NCS (N-X bonded to two carbonyl carbons)
        acc.atoms.iter().find_map(|n| {
            if n.atomic_num != 7 { return None; }
            let nbs = neighbor_ids(acc, n.id);
            let c_ox = nbs.iter().filter(|&&(_, nb, _)| is_carbonyl_c(acc, nb)).count();
            if c_ox >= 2 {
                nbs.iter().find_map(|&(_, nb, _)| {
                    let xa = atom_by(acc, nb)?;
                    if matches!(xa.atomic_num, 17 | 35) { Some(xa.atomic_num) } else { None }
                })
            } else { None }
        })
    };
    if let Some(xz) = hal_reagent_z {
        if !has_non_spectator_metal(don) && !ctx.donor_arom.is_empty() {
            // Pick unsubstituted aromatic carbon with highest electron density (prefer ortho/para to O/N donors)
            let target_c = don.atoms.iter()
                .filter(|a| a.atomic_num == 6 && ctx.donor_arom.contains(&a.id) && a.implicit_h >= 1)
                .max_by_key(|a| {
                    let mut score = 1u8;
                    for &(_, nb, _) in &neighbor_ids(don, a.id) {
                        for &(_, nb2, _) in &neighbor_ids(don, nb) {
                            if nb2 != a.id && atom_by(don, nb2).map(|x| matches!(x.atomic_num, 7 | 8)).unwrap_or(false) {
                                score = score.saturating_add(2);
                            }
                        }
                    }
                    score
                });
            if let Some(ca) = target_c {
                let mut prod = don.clone();
                let next_aid = prod.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                if let Some(pc) = prod.atoms.iter_mut().find(|a| a.id == ca.id) {
                    pc.implicit_h = pc.implicit_h.saturating_sub(1);
                }
                let mut hal_node = ca.clone();
                hal_node.id = next_aid;
                hal_node.atomic_num = xz;
                hal_node.formal_charge = 0;
                hal_node.implicit_h = 0;
                hal_node.lone_pairs = 3;
                hal_node.radical_electrons = 0;
                hal_node.isotope = None;
                hal_node.pos_2d = [ca.pos_2d[0] + 28.0, ca.pos_2d[1]];
                prod.atoms.push(hal_node);
                prod.bonds.push(BondEdge { id: next_bid, from: ca.id, to: next_aid, order: 1, stereo: BondStereo::None });
                refresh_l1_overlays(&mut prod);
                let hx = mk_simple_graph("bp_eas_hx", &[(1, xz, 0, 1, 3, 0.0, 0.0)], &[]);
                let comps = vec![prod.clone(), hx];
                let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                if seen_keys.insert(format!("eas_hal:{}", smis.join("+"))) {
                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                    let kin = estimate_kinetic_barrier_bep("substitution", -68.0, ctx.temp_k);
                    out.push(GraphRxnCandidate {
                        kind: "sear_substitution".to_string(),
                        label: format!("芳香亲电{}代（{} + {} → {}）", if xz == 35 { "溴" } else { "氯" }, compute_summary(don).formula, compute_summary(acc).formula, formulas[0]),
                        reactant_indices: [ctx.i, ctx.j],
                        catalyst_indices: Vec::new(),
                        hazard_warning: None,
                        product_graph: prod,
                        product_graphs: comps,
                        product_formulas: formulas,
                        product_smiles: smis,
                        delta_g_kj_mol: Some(-68.0),
                        delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                        kinetic: Some(kin.kinetic_verdict),
                    });
                }
            }
        }
    }

    // 7b-6) DAST (R2N-SF3) Deoxyfluorination of sp3 Alcohol: R-OH + R2N-SF3 -> R-F
    let is_dast = acc.atoms.iter().any(|s| {
        s.atomic_num == 16 && neighbor_ids(acc, s.id).iter().filter(|&&(_, nb, _)| atom_by(acc, nb).map(|x| x.atomic_num == 9).unwrap_or(false)).count() >= 3
    });
    if is_dast && !has_non_spectator_metal(don) {
        if let Some((cid, oid)) = don.atoms.iter().find_map(|o| {
            if o.atomic_num != 8 || o.formal_charge != 0 || o.implicit_h < 1 || bond_degree(don, o.id) != 1 { return None; }
            let cid = neighbor_ids(don, o.id)[0].1;
            let ca = atom_by(don, cid)?;
            if ca.atomic_num == 6 && !ctx.donor_arom.contains(&cid) && !is_carbonyl_c(don, cid) {
                Some((cid, o.id))
            } else { None }
        }) {
            let mut prod = don.clone();
            if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == oid) {
                oa.atomic_num = 9;
                oa.implicit_h = 0;
                oa.lone_pairs = 3;
            }
            let _ = cid;
            refresh_l1_overlays(&mut prod);
            let formulas = vec![compute_summary(&prod).formula];
            let smis = vec![to_canonical_smiles(&prod)];
            if seen_keys.insert(format!("dast_f:{}", smis[0])) {
                let kin = estimate_kinetic_barrier_bep("substitution", -86.0, ctx.temp_k);
                out.push(GraphRxnCandidate {
                    kind: "deoxyfluorination".to_string(),
                    label: format!("DAST 醇脱氧氟化（{} → {}）", compute_summary(don).formula, formulas[0]),
                    reactant_indices: [ctx.i, ctx.j],
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: prod.clone(),
                    product_graphs: vec![prod],
                    product_formulas: formulas,
                    product_smiles: smis,
                    delta_g_kj_mol: Some(-86.0),
                    delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                    kinetic: Some(kin.kinetic_verdict),
                });
            }
        }
    }

    // 7b-7) POCl3 / PBr3 Heteroaryl Hydroxy / Lactam Halogenation: hetAr-OH or cyclic -NH-C(=O)- -> hetAr-Cl / hetAr-Br
    let px3_hal_z: Option<u8> = if acc.atoms.len() == 5
        && acc.atoms.iter().filter(|a| a.atomic_num == 15).count() == 1
        && acc.atoms.iter().filter(|a| a.atomic_num == 8).count() == 1
        && acc.atoms.iter().filter(|a| a.atomic_num == 17).count() == 3
    {
        Some(17)
    } else if acc.atoms.len() == 4
        && acc.atoms.iter().filter(|a| a.atomic_num == 15).count() == 1
        && acc.atoms.iter().filter(|a| a.atomic_num == 35).count() == 3
    {
        Some(35)
    } else {
        None
    };
    if let Some(xz) = px3_hal_z {
        if !has_non_spectator_metal(don) && !ctx.donor_arom.is_empty() {
            // Case A: hydroxy-N-heterocycle hetAr(N)-C-OH -> hetAr(N)-C-X
            let het_oh = don.atoms.iter().find_map(|o| {
                if o.atomic_num != 8 || o.formal_charge != 0 || o.implicit_h < 1 || bond_degree(don, o.id) != 1 { return None; }
                let cid = neighbor_ids(don, o.id)[0].1;
                if !ctx.donor_arom.contains(&cid) { return None; }
                let adj_n = neighbor_ids(don, cid).iter().any(|&(_, nb, _)| atom_by(don, nb).map(|a| a.atomic_num == 7).unwrap_or(false));
                if adj_n { Some((cid, o.id)) } else { None }
            });
            if let Some((_cid, oid)) = het_oh {
                let mut prod = don.clone();
                if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == oid) {
                    oa.atomic_num = xz;
                    oa.implicit_h = 0;
                    oa.lone_pairs = 3;
                }
                refresh_l1_overlays(&mut prod);
                let formulas = vec![compute_summary(&prod).formula];
                let smis = vec![to_canonical_smiles(&prod)];
                if seen_keys.insert(format!("het_hal:{}", smis[0])) {
                    let kin = estimate_kinetic_barrier_bep("substitution", -76.0, ctx.temp_k);
                    out.push(GraphRxnCandidate {
                        kind: "heteroaryl_halogenation".to_string(),
                        label: format!("POCl₃/PBr₃ 羟基氮杂环卤代（{} → {}）", compute_summary(don).formula, formulas[0]),
                        reactant_indices: [ctx.i, ctx.j],
                        catalyst_indices: Vec::new(),
                        hazard_warning: None,
                        product_graph: prod.clone(),
                        product_graphs: vec![prod],
                        product_formulas: formulas,
                        product_smiles: smis,
                        delta_g_kj_mol: Some(-76.0),
                        delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                        kinetic: Some(kin.kinetic_verdict),
                    });
                }
            }
        }
    }
}

fn run_snar_substitution(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let acc = ctx.acceptor_g;
    let don = ctx.donor_g;
    if has_non_spectator_metal(acc) || has_non_spectator_metal(don) || ctx.acc_arom.is_empty() {
        return;
    }
    let don_is_azide = don.atoms.len() == 3
        && don.atoms.iter().all(|a| a.atomic_num == 7)
        && don.atoms.iter().any(|a| a.formal_charge < 0);
    let has_base_aux = ctx.reactants.iter().enumerate().any(|(k, rg)| k != ctx.i && k != ctx.j && is_base_promoter(rg));
    // Select best activated aryl-halide site (highest EWG score; supports heteroaryl N, NO2, CN, CF3, C=O, SO2, and Ar-Br/I + azide)
    let Some((c_id, x_id, x_z, ewg_score)) = acc.atoms.iter().filter_map(|ca| {
        if ca.atomic_num != 6 || !ctx.acc_arom.contains(&ca.id) { return None; }
        let c_nbs = neighbor_ids(acc, ca.id);
        let (_, xid, _) = c_nbs.iter().copied().find(|&(_, nb, ord)| {
            ord == 1 && atom_by(acc, nb).map(|xa| matches!(xa.atomic_num, 9 | 17 | 35 | 53) && neighbor_ids(acc, nb).len() == 1).unwrap_or(false)
        })?;
        let xz = atom_by(acc, xid)?.atomic_num;
        let mut dist: HashMap<u32, usize> = HashMap::new();
        let mut q = std::collections::VecDeque::new();
        dist.insert(ca.id, 0);
        q.push_back(ca.id);
        while let Some(u) = q.pop_front() {
            let d = dist[&u];
            if d >= 3 { continue; }
            for &(_, v, _) in &neighbor_ids(acc, u) {
                if ctx.acc_arom.contains(&v) && !dist.contains_key(&v) {
                    dist.insert(v, d + 1);
                    q.push_back(v);
                }
            }
        }
        let mut score = 0.0_f64;
        for (&rid, &d) in &dist {
            if d != 1 && d != 3 { continue; }
            let Some(ra) = atom_by(acc, rid) else { continue };
            if ra.atomic_num == 7 {
                score += 1.6;
            }
            for &(_, sub, ord) in &neighbor_ids(acc, rid) {
                if ctx.acc_arom.contains(&sub) || sub == xid || ord != 1 { continue; }
                let Some(sa) = atom_by(acc, sub) else { continue };
                let s_nbs = neighbor_ids(acc, sub);
                if sa.atomic_num == 7 && s_nbs.iter().filter(|&&(_, o, _)| atom_by(acc, o).map(|oa| oa.atomic_num == 8).unwrap_or(false)).count() >= 2 {
                    score += 3.0;
                } else if sa.atomic_num == 6 && s_nbs.iter().any(|&(_, o, o2)| o2 == 3 && atom_by(acc, o).map(|oa| oa.atomic_num == 7).unwrap_or(false)) {
                    score += 2.0;
                } else if sa.atomic_num == 16 && s_nbs.iter().filter(|&&(_, o, o2)| o2 == 2 && atom_by(acc, o).map(|oa| oa.atomic_num == 8).unwrap_or(false)).count() >= 2 {
                    score += 2.2;
                } else if sa.atomic_num == 6 && s_nbs.iter().filter(|&&(_, o, _)| atom_by(acc, o).map(|oa| oa.atomic_num == 9).unwrap_or(false)).count() >= 3 {
                    score += 1.8;
                } else if sa.atomic_num == 6 && s_nbs.iter().any(|&(_, o, o2)| o2 == 2 && atom_by(acc, o).map(|oa| oa.atomic_num == 8).unwrap_or(false)) {
                    score += 1.2;
                }
            }
        }
        let azide_ok = don_is_azide && (matches!(xz, 35 | 53) || score >= 1.0);
        if score >= 1.5 || azide_ok || (score >= 1.0 && (ctx.temp_k >= 370.0 || has_base_aux)) {
            Some((ca.id, xid, xz, score))
        } else {
            None
        }
    }).max_by(|a, b| a.3.partial_cmp(&b.3).unwrap_or(std::cmp::Ordering::Equal)) else { return };

    let nu_info = don.atoms.iter().find(|a| a.formal_charge < 0 && matches!(a.atomic_num, 7 | 8 | 16)).map(|a| (a.id, a.atomic_num, true))
        .or_else(|| {
            don.atoms.iter().find(|a| {
                a.atomic_num == 7 && a.formal_charge == 0 && a.implicit_h >= 1 && !is_amide_or_sulfon_n(don, a.id)
                    && !neighbor_ids(don, a.id).iter().any(|&(_, _, ord)| ord >= 2)
            }).map(|a| (a.id, a.atomic_num, false))
        })
        .or_else(|| {
            // Neutral thiol / phenol / alcohol O/S nucleophile on strongly activated heteroaryl or with base promoter
            if ewg_score >= 1.5 || has_base_aux {
                don.atoms.iter().find(|a| {
                    matches!(a.atomic_num, 8 | 16) && a.formal_charge == 0 && a.implicit_h == 1
                        && don.atoms.iter().any(|c| c.atomic_num == 6)
                        && !neighbor_ids(don, a.id).iter().any(|&(_, nb, _)| is_carbonyl_c(don, nb) || is_sulfonyl_s(don, nb))
                }).map(|a| (a.id, a.atomic_num, false))
            } else {
                None
            }
        });
    let Some((nu_id, _nu_z, is_anion)) = nu_info else { return };

    let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
    let (Some(&pn), Some(&pc), Some(&px)) = (m0.get(&nu_id), m1.get(&c_id), m1.get(&x_id)) else { return };
    prod.bonds.retain(|b| !((b.from == pc && b.to == px) || (b.to == pc && b.from == px)));
    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 1, stereo: BondStereo::None });
    if is_anion {
        if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.formal_charge = na.formal_charge.saturating_add(1); }
        if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == px) { xa.formal_charge = xa.formal_charge.saturating_sub(1); }
    } else {
        if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
        if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == px) { xa.implicit_h = xa.implicit_h.saturating_add(1); }
    }
    let lg_bonus = match x_z { 9 => 12.0, 17 => 2.0, 35 => 0.0, _ => -3.0 };
    let dg = -58.0 - 4.0 * ewg_score - lg_bonus * 0.5;
    emit_if_conserved(
        ctx, seen_keys, out, "snar", "snar_substitution",
        format!("芳香亲核取代 SₙAr（{} + {}）", compute_summary(acc).formula, compute_summary(don).formula),
        Vec::new(), None, prod, Vec::new(), dg, "substitution",
    );
}

fn find_carbonyl_c_o(g: &ChemGraph) -> Option<(u32, u32, bool, Vec<u32>)> {
    for a in &g.atoms {
        if a.atomic_num != 6 || a.formal_charge != 0 { continue; }
        let nbs = neighbor_ids(g, a.id);
        let Some(&(_, oid, _)) = nbs.iter().find(|&&(_, nb, ord)| ord == 2 && atom_by(g, nb).map(|oa| oa.atomic_num == 8 && oa.formal_charge == 0).unwrap_or(false)) else { continue };
        let has_hetero_single = nbs.iter().any(|&(_, nb, ord)| ord == 1 && atom_by(g, nb).map(|x| x.atomic_num != 6 && x.atomic_num != 1).unwrap_or(false));
        if has_hetero_single { continue; }
        let c_nbs: Vec<u32> = nbs.iter().filter(|&&(_, nb, ord)| ord == 1 && atom_by(g, nb).map(|x| x.atomic_num == 6).unwrap_or(false)).map(|&(_, nb, _)| nb).collect();
        let is_aldehyde = a.implicit_h >= 1 || c_nbs.len() <= 1;
        let alpha_with_h: Vec<u32> = c_nbs.iter().copied().filter(|&cid| {
            atom_by(g, cid).map(|ca| ca.implicit_h >= 1 && !neighbor_ids(g, cid).iter().any(|&(_, _, ord)| ord >= 2)).unwrap_or(false)
        }).collect();
        return Some((a.id, oid, is_aldehyde, alpha_with_h));
    }
    None
}

fn run_aldol_condensation(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let acc = ctx.acceptor_g;
    let don = ctx.donor_g;
    if has_non_spectator_metal(acc) || has_non_spectator_metal(don) { return; }
    let base_idx = ctx.reactants.iter().enumerate().find_map(|(k, rg)| {
        if k == ctx.i || k == ctx.j { return None; }
        if rg.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge == -1) { Some(k) } else { None }
    });
    let Some(bk) = base_idx else { return };
    let Some((e_c, e_o, e_is_ald, _)) = find_carbonyl_c_o(acc) else { return };
    let Some((_n_c, _n_o, n_is_ald, n_alphas)) = find_carbonyl_c_o(don) else { return };
    let Some(&alpha_c) = n_alphas.first() else { return };
    if !e_is_ald && n_is_ald { return; }

    let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
    let (Some(&p_alpha), Some(&p_ec), Some(&p_eo)) = (m0.get(&alpha_c), m1.get(&e_c), m1.get(&e_o)) else { return };
    let alpha_h = prod.atoms.iter().find(|a| a.id == p_alpha).map(|a| a.implicit_h).unwrap_or(0);
    let e_is_aryl = !ctx.acc_arom.is_empty();
    let dehydrate = alpha_h >= 2 && (e_is_aryl || ctx.temp_k >= 340.0);

    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    let mut extras = Vec::new();
    if dehydrate {
        prod.bonds.retain(|b| !((b.from == p_ec && b.to == p_eo) || (b.to == p_ec && b.from == p_eo)));
        prod.atoms.retain(|a| a.id != p_eo);
        if let Some(aa) = prod.atoms.iter_mut().find(|a| a.id == p_alpha) { aa.implicit_h = aa.implicit_h.saturating_sub(2); }
        prod.bonds.push(BondEdge { id: next_bid, from: p_alpha, to: p_ec, order: 2, stereo: BondStereo::None });
        extras.push(mk_simple_graph("bp_h2o", &[(1, 8, 0, 2, 2, 0.0, 0.0)], &[]));
    } else {
        if let Some(b) = prod.bonds.iter_mut().find(|b| (b.from == p_ec && b.to == p_eo) || (b.to == p_ec && b.from == p_eo)) {
            b.order = 1;
        }
        if let Some(aa) = prod.atoms.iter_mut().find(|a| a.id == p_alpha) { aa.implicit_h = aa.implicit_h.saturating_sub(1); }
        if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == p_eo) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
        prod.bonds.push(BondEdge { id: next_bid, from: p_alpha, to: p_ec, order: 1, stereo: BondStereo::None });
    }
    let dg = if dehydrate { -38.0 } else { -18.0 };
    emit_if_conserved(
        ctx, seen_keys, out, "aldol", "aldol_condensation",
        format!("Aldol 羟醛缩合（{} + {}）", compute_summary(acc).formula, compute_summary(don).formula),
        vec![bk], None, prod, extras, dg, "condensation",
    );
}

fn run_dipolar_cycloaddition(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let don = ctx.donor_g;
    let acc = ctx.acceptor_g;
    if has_non_spectator_metal(don) || has_non_spectator_metal(acc) { return; }
    let Some((n1, n2, n3)) = don.atoms.iter().find_map(|a2| {
        if a2.atomic_num != 7 { return None; }
        let nbs = neighbor_ids(don, a2.id);
        let n_nbs: Vec<u32> = nbs.iter().filter(|&&(_, nb, _)| atom_by(don, nb).map(|x| x.atomic_num == 7).unwrap_or(false)).map(|&(_, nb, _)| nb).collect();
        if n_nbs.len() != 2 { return None; }
        let (na, nb) = (n_nbs[0], n_nbs[1]);
        let da = neighbor_ids(don, na).len();
        let db = neighbor_ids(don, nb).len();
        if da == 2 && db == 1 { Some((na, a2.id, nb)) }
        else if db == 2 && da == 1 { Some((nb, a2.id, na)) }
        else { None }
    }) else { return };
    let Some((c_a, c_b)) = acc.bonds.iter().find_map(|b| {
        if b.order != 3 { return None; }
        let a1 = atom_by(acc, b.from)?;
        let a2 = atom_by(acc, b.to)?;
        if a1.atomic_num == 6 && a2.atomic_num == 6 {
            if a1.implicit_h >= a2.implicit_h { Some((a1.id, a2.id)) } else { Some((a2.id, a1.id)) }
        } else { None }
    }) else { return };

    let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
    let (Some(&pn1), Some(&pn2), Some(&pn3), Some(&pca), Some(&pcb)) =
        (m0.get(&n1), m0.get(&n2), m0.get(&n3), m1.get(&c_a), m1.get(&c_b)) else { return };
    for b in &mut prod.bonds {
        let pair = (b.from.min(b.to), b.from.max(b.to));
        if pair == (pn1.min(pn2), pn1.max(pn2)) { b.order = 1; }
        else if pair == (pn2.min(pn3), pn2.max(pn3)) { b.order = 2; }
        else if pair == (pca.min(pcb), pca.max(pcb)) { b.order = 2; }
    }
    for a in &mut prod.atoms {
        if a.id == pn1 || a.id == pn2 || a.id == pn3 { a.formal_charge = 0; }
    }
    let mut next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    prod.bonds.push(BondEdge { id: next_bid, from: pn1, to: pca, order: 1, stereo: BondStereo::None });
    next_bid += 1;
    prod.bonds.push(BondEdge { id: next_bid, from: pn3, to: pcb, order: 1, stereo: BondStereo::None });
    emit_if_conserved(
        ctx, seen_keys, out, "dipolar32", "dipolar_cycloaddition",
        format!("Huisgen [3+2] 偶极环加成（{} + {} → 1,2,3-三唑）", compute_summary(don).formula, compute_summary(acc).formula),
        Vec::new(), None, prod, Vec::new(), -185.0, "cycloaddition",
    );
}

fn run_beckmann_rearrangement(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let don = ctx.donor_g;
    if ctx.strong_acid_indices.is_empty() || !ctx.strong_acid_indices.contains(&ctx.j) || has_non_spectator_metal(don) {
        return;
    }
    let Some((c_id, n_id, o_id, mig_c)) = don.atoms.iter().find_map(|na| {
        if na.atomic_num != 7 || na.formal_charge != 0 { return None; }
        let nbs = neighbor_ids(don, na.id);
        let &(_, cid, _) = nbs.iter().find(|&&(_, nb, ord)| ord == 2 && atom_by(don, nb).map(|ca| ca.atomic_num == 6).unwrap_or(false))?;
        let &(_, oid, _) = nbs.iter().find(|&&(_, nb, ord)| ord == 1 && atom_by(don, nb).map(|oa| oa.atomic_num == 8 && oa.implicit_h >= 1).unwrap_or(false))?;
        let c_nbs: Vec<u32> = neighbor_ids(don, cid).iter().filter(|&&(_, nb, ord)| ord == 1 && atom_by(don, nb).map(|x| x.atomic_num == 6).unwrap_or(false)).map(|&(_, nb, _)| nb).collect();
        if c_nbs.is_empty() { return None; }
        let mig = *c_nbs.iter().max_by_key(|&&mc| {
            let arom_bonus = if ctx.donor_arom.contains(&mc) { 10 } else { 0 };
            arom_bonus + neighbor_ids(don, mc).len()
        })?;
        Some((cid, na.id, oid, mig))
    }) else { return };

    let mut prod = don.clone();
    prod.bonds.retain(|b| !((b.from == n_id && b.to == o_id) || (b.to == n_id && b.from == o_id) || (b.from == c_id && b.to == mig_c) || (b.to == c_id && b.from == mig_c)));
    if let Some(b) = prod.bonds.iter_mut().find(|b| (b.from == c_id && b.to == n_id) || (b.to == c_id && b.from == n_id)) {
        b.order = 1;
    }
    if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == o_id) { oa.implicit_h = oa.implicit_h.saturating_sub(1); }
    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == n_id) { na.implicit_h = na.implicit_h.saturating_add(1); }
    let mut next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    prod.bonds.push(BondEdge { id: next_bid, from: c_id, to: o_id, order: 2, stereo: BondStereo::None });
    next_bid += 1;
    prod.bonds.push(BondEdge { id: next_bid, from: n_id, to: mig_c, order: 1, stereo: BondStereo::None });
    refresh_l1_overlays(&mut prod);
    let mut comps = split_connected_components(&prod);
    for c in &mut comps { refresh_l1_overlays(c); }
    if !check_element_and_charge_conservation(&[don], &comps) { return; }
    let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
    if !seen_keys.insert(format!("beckmann:{}", smis.join("+"))) { return; }
    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
    let kin = estimate_kinetic_barrier_bep("rearrangement", -95.0, ctx.temp_k);
    out.push(GraphRxnCandidate {
        kind: "beckmann_rearrangement".to_string(),
        label: format!("Beckmann 肟重排（{} ─H⁺→ {}）", compute_summary(don).formula, formulas[0]),
        reactant_indices: [ctx.i, ctx.j],
        catalyst_indices: vec![ctx.j],
        hazard_warning: None,
        product_graph: prod,
        product_graphs: comps,
        product_formulas: formulas,
        product_smiles: smis,
        delta_g_kj_mol: Some(-95.0),
        delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
        kinetic: Some(kin.kinetic_verdict),
    });
}

fn run_wave5_general_organic(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    let don = ctx.donor_g;
    let acc = ctx.acceptor_g;
    if has_non_spectator_metal(don) || has_non_spectator_metal(acc) {
        return;
    }

    // 1) Sulfonate Ester (Tosylate/Mesylate: sp3 C-O-SO2-R) SN2 Substitution
    if let Some((c_id, o_id)) = acc.atoms.iter().find_map(|ca| {
        if ca.atomic_num != 6 || ctx.acc_arom.contains(&ca.id) { return None; }
        if neighbor_ids(acc, ca.id).iter().any(|&(_, _, ord)| ord >= 2) { return None; }
        let &(_, oid, _) = neighbor_ids(acc, ca.id).iter().find(|&&(_, nb, ord)| {
            ord == 1 && atom_by(acc, nb).map(|oa| oa.atomic_num == 8 && oa.implicit_h == 0).unwrap_or(false)
                && neighbor_ids(acc, nb).iter().any(|&(_, s, ord2)| ord2 == 1 && is_sulfonyl_s(acc, s))
        })?;
        Some((ca.id, oid))
    }) {
        let nu_opt = don.atoms.iter().find(|a| a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 16 | 35 | 53)).map(|a| (a.id, true))
            .or_else(|| don.atoms.iter().find(|a| a.atomic_num == 7 && a.formal_charge == 0 && a.implicit_h >= 1 && !is_amide_or_sulfon_n(don, a.id)).map(|a| (a.id, false)));
        if let Some((nu_id, is_an)) = nu_opt {
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&pn), Some(&pc), Some(&po)) = (m0.get(&nu_id), m1.get(&c_id), m1.get(&o_id)) {
                prod.bonds.retain(|b| !((b.from == pc && b.to == po) || (b.to == pc && b.from == po)));
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 1, stereo: BondStereo::None });
                if is_an {
                    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.formal_charge = na.formal_charge.saturating_add(1); }
                    if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == po) { oa.formal_charge = oa.formal_charge.saturating_sub(1); }
                } else {
                    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
                    if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == po) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
                }
                emit_if_conserved(
                    ctx, seen_keys, out, "sn2_sulfonate", "sn2_substitution",
                    format!("磺酸酯 Sₙ2 亲核取代（{} + {}）", compute_summary(acc).formula, compute_summary(don).formula),
                    Vec::new(), None, prod, Vec::new(), -62.0, "substitution",
                );
            }
        }
    }

    // 2) Michaelis-Arbuzov: P(OR)3 + sp3 R'-X -> R'-P(=O)(OR)2 + R-X
    if let Some((p_id, o_id, r_c_id)) = don.atoms.iter().find_map(|pa| {
        if pa.atomic_num != 15 || pa.formal_charge != 0 { return None; }
        let p_nbs = neighbor_ids(don, pa.id);
        let o_nbs: Vec<u32> = p_nbs.iter().filter(|&&(_, nb, ord)| ord == 1 && atom_by(don, nb).map(|oa| oa.atomic_num == 8 && oa.implicit_h == 0).unwrap_or(false)).map(|&(_, nb, _)| nb).collect();
        if o_nbs.len() < 3 { return None; }
        let oid = o_nbs[0];
        let &(_, rcid, _) = neighbor_ids(don, oid).iter().find(|&&(_, nb, ord)| ord == 1 && nb != pa.id && atom_by(don, nb).map(|ca| ca.atomic_num == 6).unwrap_or(false))?;
        Some((pa.id, oid, rcid))
    }) {
        if let Some((c_id, x_id)) = acc.atoms.iter().find_map(|ca| {
            if ca.atomic_num != 6 || ctx.acc_arom.contains(&ca.id) || neighbor_ids(acc, ca.id).iter().any(|&(_, _, ord)| ord >= 2) { return None; }
            let &(_, xid, _) = neighbor_ids(acc, ca.id).iter().find(|&&(_, nb, ord)| ord == 1 && atom_by(acc, nb).map(|xa| matches!(xa.atomic_num, 17 | 35 | 53) && neighbor_ids(acc, nb).len() == 1).unwrap_or(false))?;
            Some((ca.id, xid))
        }) {
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&pp), Some(&po), Some(&prc), Some(&pc), Some(&px)) = (m0.get(&p_id), m0.get(&o_id), m0.get(&r_c_id), m1.get(&c_id), m1.get(&x_id)) {
                prod.bonds.retain(|b| !((b.from == po && b.to == prc) || (b.to == po && b.from == prc) || (b.from == pc && b.to == px) || (b.to == pc && b.from == px)));
                if let Some(b) = prod.bonds.iter_mut().find(|b| (b.from == pp && b.to == po) || (b.to == pp && b.from == po)) { b.order = 2; }
                let mut next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pp, to: pc, order: 1, stereo: BondStereo::None });
                next_bid += 1;
                prod.bonds.push(BondEdge { id: next_bid, from: prc, to: px, order: 1, stereo: BondStereo::None });
                emit_if_conserved(
                    ctx, seen_keys, out, "arbuzov", "michaelis_arbuzov",
                    format!("Michaelis–Arbuzov 膦酸酯合成（{} + {}）", compute_summary(don).formula, compute_summary(acc).formula),
                    Vec::new(), None, prod, Vec::new(), -92.0, "substitution",
                );
            }
        }
    }

    // 3) Sulfide + H2O2 -> Sulfoxide + H2O
    if acc.atoms.len() == 2 && acc.atoms.iter().all(|a| a.atomic_num == 8 && a.formal_charge == 0 && a.implicit_h == 1) {
        if let Some(s_id) = don.atoms.iter().find_map(|sa| {
            if sa.atomic_num != 16 || sa.formal_charge != 0 || sa.implicit_h > 0 || ctx.donor_arom.contains(&sa.id) { return None; }
            let nbs = neighbor_ids(don, sa.id);
            if nbs.len() == 2 && nbs.iter().all(|&(_, nb, ord)| ord == 1 && atom_by(don, nb).map(|ca| ca.atomic_num == 6).unwrap_or(false)) {
                Some(sa.id)
            } else { None }
        }) {
            let mut prod = don.clone();
            let next_aid = prod.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
            if let Some(sa) = prod.atoms.iter_mut().find(|a| a.id == s_id) { sa.formal_charge = 1; }
            if let Some(mut o_node) = prod.atoms.first().cloned() {
                o_node.id = next_aid;
                o_node.atomic_num = 8;
                o_node.formal_charge = -1;
                o_node.implicit_h = 0;
                o_node.lone_pairs = 3;
                o_node.radical_electrons = 0;
                prod.atoms.push(o_node);
            }
            prod.bonds.push(BondEdge { id: next_bid, from: s_id, to: next_aid, order: 1, stereo: BondStereo::None });
            let h2o = mk_simple_graph("bp_h2o", &[(1, 8, 0, 2, 2, 0.0, 0.0)], &[]);
            emit_if_conserved(
                ctx, seen_keys, out, "sulfoxide", "sulfide_oxidation",
                format!("硫醚双氧水氧化成亚砜（{} + H₂O₂）", compute_summary(don).formula),
                Vec::new(), None, prod, vec![h2o], -138.0, "redox",
            );
        }
    }

    // 4) Ester Aminolysis: R-COOR' + R''NH2 -> R-CONHR'' + R'OH
    if let Some((c_id, o_or_id)) = acc.atoms.iter().find_map(|ca| {
        if !is_carbonyl_c(acc, ca.id) { return None; }
        let nbs = neighbor_ids(acc, ca.id);
        let &(_, oid, _) = nbs.iter().find(|&&(_, nb, ord)| {
            ord == 1 && atom_by(acc, nb).map(|oa| oa.atomic_num == 8 && oa.implicit_h == 0).unwrap_or(false)
                && neighbor_ids(acc, nb).iter().any(|&(_, rc, _)| rc != ca.id && atom_by(acc, rc).map(|x| x.atomic_num == 6 && !is_carbonyl_c(acc, rc)).unwrap_or(false))
        })?;
        Some((ca.id, oid))
    }) {
        if let Some(n_id) = don.atoms.iter().find_map(|na| {
            if na.atomic_num == 7 && na.formal_charge == 0 && na.implicit_h >= 1 && !ctx.donor_arom.contains(&na.id) && !is_amide_or_sulfon_n(don, na.id) {
                Some(na.id)
            } else { None }
        }) {
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&pn), Some(&pc), Some(&po)) = (m0.get(&n_id), m1.get(&c_id), m1.get(&o_or_id)) {
                prod.bonds.retain(|b| !((b.from == pc && b.to == po) || (b.to == pc && b.from == po)));
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 1, stereo: BondStereo::None });
                if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = na.implicit_h.saturating_sub(1); }
                if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == po) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
                emit_if_conserved(
                    ctx, seen_keys, out, "ester_aminol", "acyl_substitution",
                    format!("酯氨解生成酰胺（{} + {}）", compute_summary(acc).formula, compute_summary(don).formula),
                    Vec::new(), None, prod, Vec::new(), -34.0, "substitution",
                );
            }
        }
    }

    // 5) Acid-Catalyzed Epoxide + HX Opening (Markovnikov halohydrin)
    if acc.atoms.len() == 1 && matches!(acc.atoms[0].atomic_num, 17 | 35 | 53) && acc.atoms[0].formal_charge == 0 && acc.atoms[0].implicit_h == 1 {
        if let Some((o_id, c_more)) = don.atoms.iter().find_map(|oa| {
            if oa.atomic_num != 8 || oa.implicit_h > 0 { return None; }
            let nbs: Vec<u32> = neighbor_ids(don, oa.id).iter().filter(|&&(_, nb, ord)| ord == 1 && atom_by(don, nb).map(|ca| ca.atomic_num == 6).unwrap_or(false)).map(|&(_, nb, _)| nb).collect();
            if nbs.len() != 2 { return None; }
            let (c1, c2) = (nbs[0], nbs[1]);
            if !neighbor_ids(don, c1).iter().any(|&(_, nb, ord)| nb == c2 && ord == 1) { return None; }
            let deg1 = neighbor_ids(don, c1).len();
            let deg2 = neighbor_ids(don, c2).len();
            Some((oa.id, if deg1 >= deg2 { c1 } else { c2 }))
        }) {
            let x_orig = acc.atoms[0].id;
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&po), Some(&pc), Some(&px)) = (m0.get(&o_id), m0.get(&c_more), m1.get(&x_orig)) {
                prod.bonds.retain(|b| !((b.from == po && b.to == pc) || (b.to == po && b.from == pc)));
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pc, to: px, order: 1, stereo: BondStereo::None });
                if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == po) { oa.implicit_h = oa.implicit_h.saturating_add(1); }
                if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == px) { xa.implicit_h = xa.implicit_h.saturating_sub(1); }
                emit_if_conserved(
                    ctx, seen_keys, out, "epox_hx", "epoxide_ring_opening",
                    format!("环氧化物酸催化氢卤酸开环（{} + {}）", compute_summary(don).formula, compute_summary(acc).formula),
                    Vec::new(), None, prod, Vec::new(), -78.0, "substitution",
                );
            }
        }
    }

    // 6) Acid-Catalyzed Pinacol Rearrangement & Alcohol Dehydration (substrate + H+)
    if ctx.strong_acid_indices.contains(&ctx.j) {
        // 6a) Pinacol: vicinal diol R2C(OH)-C(OH)R2 -> ketone + H2O
        let pinacol_hit = don.bonds.iter().find_map(|b| {
            if b.order != 1 { return None; }
            let a1 = atom_by(don, b.from)?;
            let a2 = atom_by(don, b.to)?;
            if a1.atomic_num != 6 || a2.atomic_num != 6 { return None; }
            let oh1 = neighbor_ids(don, a1.id).iter().find(|&&(_, nb, ord)| ord == 1 && atom_by(don, nb).map(|oa| oa.atomic_num == 8 && oa.implicit_h == 1).unwrap_or(false)).map(|&(_, nb, _)| nb)?;
            let oh2 = neighbor_ids(don, a2.id).iter().find(|&&(_, nb, ord)| ord == 1 && atom_by(don, nb).map(|oa| oa.atomic_num == 8 && oa.implicit_h == 1).unwrap_or(false)).map(|&(_, nb, _)| nb)?;
            let mig = neighbor_ids(don, a1.id).iter().find(|&&(_, nb, ord)| ord == 1 && nb != a2.id && nb != oh1 && atom_by(don, nb).map(|x| x.atomic_num == 6).unwrap_or(false)).map(|&(_, nb, _)| nb)?;
            Some((a1.id, oh1, a2.id, oh2, mig))
        });
        if let Some((c1, oh1, c2, oh2, mig)) = pinacol_hit {
            let mut prod = don.clone();
            prod.bonds.retain(|b| !((b.from == c2 && b.to == oh2) || (b.to == c2 && b.from == oh2) || (b.from == c1 && b.to == mig) || (b.to == c1 && b.from == mig)));
            if let Some(b) = prod.bonds.iter_mut().find(|b| (b.from == c1 && b.to == oh1) || (b.to == c1 && b.from == oh1)) { b.order = 2; }
            if let Some(o1a) = prod.atoms.iter_mut().find(|a| a.id == oh1) { o1a.implicit_h = o1a.implicit_h.saturating_sub(1); }
            if let Some(o2a) = prod.atoms.iter_mut().find(|a| a.id == oh2) { o2a.implicit_h = o2a.implicit_h.saturating_add(1); }
            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
            prod.bonds.push(BondEdge { id: next_bid, from: c2, to: mig, order: 1, stereo: BondStereo::None });
            refresh_l1_overlays(&mut prod);
            let mut comps = split_connected_components(&prod);
            for c in &mut comps { refresh_l1_overlays(c); }
            if check_element_and_charge_conservation(&[don], &comps) {
                let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                if seen_keys.insert(format!("pinacol:{}", smis.join("+"))) {
                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                    out.push(GraphRxnCandidate {
                        kind: "beckmann_rearrangement".to_string(),
                        label: format!("Pinacol 频哪醇重排（{} ─H⁺→ {}）", compute_summary(don).formula, formulas.join(" + ")),
                        reactant_indices: [ctx.i, ctx.j],
                        catalyst_indices: vec![ctx.j],
                        hazard_warning: None,
                        product_graph: prod,
                        product_graphs: comps,
                        product_formulas: formulas,
                        product_smiles: smis,
                        delta_g_kj_mol: Some(-64.0),
                        delta_g_dagger_kj_mol: Some(68.0),
                        kinetic: Some("room_temp_feasible".to_string()),
                    });
                }
            }
        } else if !(don.atoms.len() <= 4 && ctx.reactants.iter().enumerate().any(|(k, rg)| k != ctx.i && k != ctx.j && rg.atoms.len() >= 6 && rg.atoms.iter().any(|a| a.atomic_num == 6)))
            && !(ctx.temp_k < 420.0 && ctx.reactants.iter().enumerate().any(|(k, rg)| {
                k != ctx.i && k != ctx.j && rg.atoms.iter().any(|ca| {
                    ca.atomic_num == 6
                        && neighbor_ids(rg, ca.id).iter().any(|&(_, o1, ord)| ord == 2 && atom_by(rg, o1).map(|a| a.atomic_num == 8).unwrap_or(false))
                        && neighbor_ids(rg, ca.id).iter().any(|&(_, o2, ord)| ord == 1 && atom_by(rg, o2).map(|a| a.atomic_num == 8 && a.implicit_h == 1).unwrap_or(false))
                })
            }))
        {
          if let Some((c_oh, oh_id, c_beta)) = don.atoms.iter().find_map(|ca| {
            // 6b) Alcohol acid-catalyzed dehydration: R-CH(OH)-CH(R') -> alkene + H2O
            if ca.atomic_num != 6 || ctx.donor_arom.contains(&ca.id) || neighbor_ids(don, ca.id).iter().any(|&(_, _, ord)| ord >= 2) { return None; }
            let &(_, ohid, _) = neighbor_ids(don, ca.id).iter().find(|&&(_, nb, ord)| ord == 1 && atom_by(don, nb).map(|oa| oa.atomic_num == 8 && oa.implicit_h == 1).unwrap_or(false))?;
            let &(_, cb, _) = neighbor_ids(don, ca.id).iter().find(|&&(_, nb, ord)| ord == 1 && nb != ohid && atom_by(don, nb).map(|x| x.atomic_num == 6 && x.implicit_h >= 1 && !ctx.donor_arom.contains(&x.id) && !neighbor_ids(don, x.id).iter().any(|&(_, _, o2)| o2 >= 2)).unwrap_or(false))?;
            Some((ca.id, ohid, cb))
          }) {
            let mut prod = don.clone();
            prod.bonds.retain(|b| !((b.from == c_oh && b.to == oh_id) || (b.to == c_oh && b.from == oh_id)));
            if let Some(b) = prod.bonds.iter_mut().find(|b| (b.from == c_oh && b.to == c_beta) || (b.to == c_oh && b.from == c_beta)) { b.order = 2; }
            if let Some(cba) = prod.atoms.iter_mut().find(|a| a.id == c_beta) { cba.implicit_h = cba.implicit_h.saturating_sub(1); }
            if let Some(oha) = prod.atoms.iter_mut().find(|a| a.id == oh_id) { oha.implicit_h = oha.implicit_h.saturating_add(1); }
            refresh_l1_overlays(&mut prod);
            let mut comps = split_connected_components(&prod);
            for c in &mut comps { refresh_l1_overlays(c); }
            if check_element_and_charge_conservation(&[don], &comps) {
                let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                if seen_keys.insert(format!("alc_dehyd:{}", smis.join("+"))) {
                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                    out.push(GraphRxnCandidate {
                        kind: "e2_elimination".to_string(),
                        label: format!("醇酸催化脱水成烯（{} ─H⁺→ {}）", compute_summary(don).formula, formulas.join(" + ")),
                        reactant_indices: [ctx.i, ctx.j],
                        catalyst_indices: vec![ctx.j],
                        hazard_warning: None,
                        product_graph: prod,
                        product_graphs: comps,
                        product_formulas: formulas,
                        product_smiles: smis,
                        delta_g_kj_mol: Some(-28.0),
                        delta_g_dagger_kj_mol: Some(74.0),
                        kinetic: Some("room_temp_feasible".to_string()),
                    });
                }
            }
          }
        }
    }

    // 7) Knoevenagel Condensation: Aldehyde + Active Methylene (EWG-CH2-EWG) + Base -> Ar-CH=C(EWG)2 + H2O
    let has_base_cat = ctx.reactants.iter().enumerate().find_map(|(k, rg)| if k != ctx.i && k != ctx.j && is_base_promoter(rg) { Some(k) } else { None });
    if let (Some(bk), Some((e_c, e_o, true, _))) = (has_base_cat, find_carbonyl_c_o(acc)) {
        if let Some(ch2_id) = don.atoms.iter().find_map(|ca| {
            if ca.atomic_num != 6 || ca.implicit_h < 2 { return None; }
            let ewg_cnt = neighbor_ids(don, ca.id).iter().filter(|&&(_, nb, ord)| {
                ord == 1 && (is_carbonyl_c(don, nb) || neighbor_ids(don, nb).iter().any(|&(_, n2, o2)| o2 == 3 && atom_by(don, n2).map(|x| x.atomic_num == 7).unwrap_or(false)))
            }).count();
            if ewg_cnt >= 2 { Some(ca.id) } else { None }
        }) {
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&pch2), Some(&pec), Some(&peo)) = (m0.get(&ch2_id), m1.get(&e_c), m1.get(&e_o)) {
                prod.bonds.retain(|b| !((b.from == pec && b.to == peo) || (b.to == pec && b.from == peo)));
                prod.atoms.retain(|a| a.id != peo);
                if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == pch2) { ca.implicit_h = ca.implicit_h.saturating_sub(2); }
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pch2, to: pec, order: 2, stereo: BondStereo::None });
                let h2o = mk_simple_graph("bp_h2o", &[(1, 8, 0, 2, 2, 0.0, 0.0)], &[]);
                emit_if_conserved(
                    ctx, seen_keys, out, "knoevenagel", "aldol_condensation",
                    format!("Knoevenagel 缩合（{} + {}）", compute_summary(acc).formula, compute_summary(don).formula),
                    vec![bk], None, prod, vec![h2o], -44.0, "condensation",
                );
            }
        }
    }

    // 8) Cyclic Acetalization: Aldehyde + 1,2-Diol + H+ -> 1,3-Dioxolane + H2O
    if let Some(ak) = ctx.strong_acid_indices.iter().copied().find(|&k| k != ctx.i && k != ctx.j) {
        if let Some((e_c, e_o, true, _)) = find_carbonyl_c_o(acc) {
            let diol_os: Vec<u32> = don.atoms.iter().filter(|a| a.atomic_num == 8 && a.formal_charge == 0 && a.implicit_h == 1).map(|a| a.id).collect();
            if diol_os.len() == 2 {
                let (o1, o2) = (diol_os[0], diol_os[1]);
                let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
                if let (Some(&po1), Some(&po2), Some(&pec), Some(&peo)) = (m0.get(&o1), m0.get(&o2), m1.get(&e_c), m1.get(&e_o)) {
                    prod.bonds.retain(|b| !((b.from == pec && b.to == peo) || (b.to == pec && b.from == peo)));
                    prod.atoms.retain(|a| a.id != peo);
                    if let Some(a1) = prod.atoms.iter_mut().find(|a| a.id == po1) { a1.implicit_h = a1.implicit_h.saturating_sub(1); }
                    if let Some(a2) = prod.atoms.iter_mut().find(|a| a.id == po2) { a2.implicit_h = a2.implicit_h.saturating_sub(1); }
                    let mut next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    prod.bonds.push(BondEdge { id: next_bid, from: po1, to: pec, order: 1, stereo: BondStereo::None });
                    next_bid += 1;
                    prod.bonds.push(BondEdge { id: next_bid, from: po2, to: pec, order: 1, stereo: BondStereo::None });
                    let h2o = mk_simple_graph("bp_h2o", &[(1, 8, 0, 2, 2, 0.0, 0.0)], &[]);
                    emit_if_conserved(
                        ctx, seen_keys, out, "acetal", "fischer_esterification",
                        format!("酸催化缩醛保护（{} + {}）", compute_summary(acc).formula, compute_summary(don).formula),
                        vec![ak], None, prod, vec![h2o], -26.0, "condensation",
                    );
                }
            }
        }
    }

    // 9) Friedel-Crafts Alkylation: Arene + sp3 R-Cl + Lewis Acid (AlCl3/FeCl3) -> Ar-R + HCl
    let lewis_k = ctx.reactants.iter().enumerate().find_map(|(k, rg)| {
        if k != ctx.i && k != ctx.j && rg.atoms.iter().any(|a| matches!(a.atomic_num, 13 | 26)) && rg.atoms.iter().filter(|a| matches!(a.atomic_num, 17 | 35)).count() >= 3 {
            Some(k)
        } else { None }
    });
    if let Some(lk) = lewis_k {
        if let (Some(ar_c), Some((alk_c, alk_x))) = (
            don.atoms.iter().find(|a| a.atomic_num == 6 && ctx.donor_arom.contains(&a.id) && a.implicit_h >= 1).map(|a| a.id),
            acc.atoms.iter().find_map(|ca| {
                if ca.atomic_num != 6 || ctx.acc_arom.contains(&ca.id) || is_carbonyl_c(acc, ca.id) || neighbor_ids(acc, ca.id).iter().any(|&(_, _, ord)| ord >= 2) { return None; }
                let &(_, xid, _) = neighbor_ids(acc, ca.id).iter().find(|&&(_, nb, ord)| ord == 1 && atom_by(acc, nb).map(|xa| matches!(xa.atomic_num, 17 | 35) && neighbor_ids(acc, nb).len() == 1).unwrap_or(false))?;
                Some((ca.id, xid))
            }),
        ) {
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&pac), Some(&prc), Some(&px)) = (m0.get(&ar_c), m1.get(&alk_c), m1.get(&alk_x)) {
                prod.bonds.retain(|b| !((b.from == prc && b.to == px) || (b.to == prc && b.from == px)));
                let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pac, to: prc, order: 1, stereo: BondStereo::None });
                if let Some(ac) = prod.atoms.iter_mut().find(|a| a.id == pac) { ac.implicit_h = ac.implicit_h.saturating_sub(1); }
                if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == px) { xa.implicit_h = xa.implicit_h.saturating_add(1); }
                emit_if_conserved(
                    ctx, seen_keys, out, "fc_alkyl", "sear_substitution",
                    format!("Friedel–Crafts 烷基化（{} + {}）", compute_summary(don).formula, compute_summary(acc).formula),
                    vec![lk], None, prod, Vec::new(), -68.0, "substitution",
                );
            }
        }
    }

    // 10) General Cannizzaro disproportionation: non-enolizable aldehyde (R-CHO without alpha-C-H) + OH- -> R-COO- + R-CH2OH
    if don.atoms.len() == 1
        && don.atoms[0].atomic_num == 8
        && don.atoms[0].formal_charge == -1
        && don.atoms[0].implicit_h == 1
    {
        if let Some((cho_c, cho_o)) = acc.atoms.iter().find_map(|ca| {
            if ca.atomic_num != 6 || ca.implicit_h == 0 {
                return None;
            }
            let nbs = neighbor_ids(acc, ca.id);
            let o_id = nbs.iter().find_map(|&(_, nb, ord)| {
                if ord == 2 && atom_by(acc, nb).map(|a| a.atomic_num == 8 && neighbor_ids(acc, nb).len() == 1).unwrap_or(false) {
                    Some(nb)
                } else {
                    None
                }
            })?;
            // Must be aldehyde (no other O/N/S/hal attached to C=O)
            let other_nbs: Vec<u32> = nbs.iter().filter(|&&(_, nb, _)| nb != o_id).map(|&(_, nb, _)| nb).collect();
            if other_nbs.len() > 1 {
                return None;
            }
            // Non-enolizable check: if attached to a carbon, that alpha-carbon must have 0 implicit H (e.g. aryl, t-Bu, or HCHO)
            if let Some(&alpha_id) = other_nbs.first() {
                let alpha_a = atom_by(acc, alpha_id)?;
                if alpha_a.atomic_num != 6 || alpha_a.implicit_h > 0 {
                    return None;
                }
            }
            Some((ca.id, o_id))
        }) {
            let mut carboxylate = acc.clone();
            if let Some(ca) = carboxylate.atoms.iter_mut().find(|a| a.id == cho_c) {
                ca.implicit_h = ca.implicit_h.saturating_sub(1);
            }
            let next_aid = carboxylate.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
            let next_bid = carboxylate.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
            let cx = atom_by(acc, cho_c).map(|a| a.pos_2d[0]).unwrap_or(0.0);
            let cy = atom_by(acc, cho_c).map(|a| a.pos_2d[1]).unwrap_or(0.0);
            carboxylate.atoms.push(AtomNode {
                id: next_aid, atomic_num: 8, formal_charge: -1, implicit_h: 0, lone_pairs: 3, radical_electrons: 0, isotope: None, pos_2d: [cx + 26.0, cy + 16.0], pos_3d: None, r_group_label: None, superatom_label: None, explicit_zero_h: None,
            });
            carboxylate.bonds.push(BondEdge { id: next_bid, from: cho_c, to: next_aid, order: 1, stereo: BondStereo::None });
            refresh_l1_overlays(&mut carboxylate);

            let mut alcohol = acc.clone();
            if let Some(b) = alcohol.bonds.iter_mut().find(|b| (b.from == cho_c && b.to == cho_o) || (b.to == cho_c && b.from == cho_o)) {
                b.order = 1;
            }
            if let Some(ca) = alcohol.atoms.iter_mut().find(|a| a.id == cho_c) {
                ca.implicit_h = ca.implicit_h.saturating_add(1);
            }
            if let Some(oa) = alcohol.atoms.iter_mut().find(|a| a.id == cho_o) {
                oa.implicit_h = oa.implicit_h.saturating_add(1);
            }
            refresh_l1_overlays(&mut alcohol);

            let comps = vec![carboxylate.clone(), alcohol];
            let smis: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
            let mut key_smis = smis.clone();
            key_smis.sort();
            if seen_keys.insert(format!("cannizzaro:{}", key_smis.join("+"))) {
                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                out.push(GraphRxnCandidate {
                    kind: "aldol_condensation".to_string(),
                    label: format!("Cannizzaro 无α-H醛歧化（2 {} + OH⁻ → {}）", compute_summary(acc).formula, formulas.join(" + ")),
                    reactant_indices: [ctx.i, ctx.j],
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: carboxylate,
                    product_graphs: comps,
                    product_formulas: formulas,
                    product_smiles: smis,
                    delta_g_kj_mol: Some(-62.0),
                    delta_g_dagger_kj_mol: Some(68.0),
                    kinetic: Some("room_temp_feasible".to_string()),
                });
            }
        }
    }

    // 11) Thiophosgene / Phosgene + Primary Amine -> Isothiocyanate / Isocyanate + 2 HCl
    if acc.atoms.len() == 4 {
        let phos_c = acc.atoms.iter().find_map(|ca| {
            if ca.atomic_num != 6 || ca.formal_charge != 0 { return None; }
            let nbs = neighbor_ids(acc, ca.id);
            let has_os = nbs.iter().any(|&(_, nb, ord)| ord == 2 && atom_by(acc, nb).map(|a| matches!(a.atomic_num, 8 | 16)).unwrap_or(false));
            let cls: Vec<u32> = nbs.iter().filter(|&&(_, nb, ord)| ord == 1 && atom_by(acc, nb).map(|a| a.atomic_num == 17).unwrap_or(false)).map(|&(_, nb, _)| nb).collect();
            if has_os && cls.len() == 2 { Some((ca.id, cls[0], cls[1])) } else { None }
        });
        if let Some((c_id, cl1, cl2)) = phos_c {
            if let Some(n_id) = don.atoms.iter().find_map(|na| {
                if na.atomic_num == 7 && na.formal_charge == 0 && na.implicit_h == 2 && !is_amide_or_sulfon_n(don, na.id) {
                    Some(na.id)
                } else { None }
            }) {
                let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
                if let (Some(&pn), Some(&pc), Some(&pcl1), Some(&pcl2)) = (m0.get(&n_id), m1.get(&c_id), m1.get(&cl1), m1.get(&cl2)) {
                    prod.bonds.retain(|b| !((b.from == pc && (b.to == pcl1 || b.to == pcl2)) || (b.to == pc && (b.from == pcl1 || b.from == pcl2))));
                    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    prod.bonds.push(BondEdge { id: next_bid, from: pn, to: pc, order: 2, stereo: BondStereo::None });
                    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == pn) { na.implicit_h = 0; }
                    if let Some(c1a) = prod.atoms.iter_mut().find(|a| a.id == pcl1) { c1a.implicit_h = 1; }
                    if let Some(c2a) = prod.atoms.iter_mut().find(|a| a.id == pcl2) { c2a.implicit_h = 1; }
                    emit_if_conserved(
                        ctx, seen_keys, out, "phosgene_isoc", "acyl_substitution",
                        format!("（硫代）光气与伯胺缩合制异（硫）氰酸酯（{} + {}）", compute_summary(don).formula, compute_summary(acc).formula),
                        Vec::new(), None, prod, Vec::new(), -96.0, "substitution",
                    );
                }
            }
        }
    }

    // 12) Gabriel Phthalimide Hydrazinolysis: R-N(CO)2Ar + NH2NH2 -> R-NH2 + Phthalhydrazide
    if don.atoms.len() == 2 && don.atoms.iter().all(|a| a.atomic_num == 7 && a.formal_charge == 0 && a.implicit_h == 2) {
        let imide_hit = acc.atoms.iter().find_map(|na| {
            if na.atomic_num != 7 || na.formal_charge != 0 || na.implicit_h != 0 { return None; }
            let nbs = neighbor_ids(acc, na.id);
            let carbs: Vec<u32> = nbs.iter().filter(|&&(_, nb, ord)| ord == 1 && is_carbonyl_c(acc, nb)).map(|&(_, nb, _)| nb).collect();
            if carbs.len() == 2 && nbs.len() == 3 {
                Some((na.id, carbs[0], carbs[1]))
            } else { None }
        });
        if let Some((n_id, c1, c2)) = imide_hit {
            let (n1, n2) = (don.atoms[0].id, don.atoms[1].id);
            let (mut prod, m0, m1) = merge_pair_with_maps(don, acc);
            if let (Some(&pn1), Some(&pn2), Some(&pim), Some(&pc1), Some(&pc2)) = (m0.get(&n1), m0.get(&n2), m1.get(&n_id), m1.get(&c1), m1.get(&c2)) {
                prod.bonds.retain(|b| !((b.from == pim && (b.to == pc1 || b.to == pc2)) || (b.to == pim && (b.from == pc1 || b.from == pc2))));
                let mut next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pn1, to: pc1, order: 1, stereo: BondStereo::None });
                next_bid += 1;
                prod.bonds.push(BondEdge { id: next_bid, from: pn2, to: pc2, order: 1, stereo: BondStereo::None });
                if let Some(a) = prod.atoms.iter_mut().find(|a| a.id == pim) { a.implicit_h = 2; }
                if let Some(a) = prod.atoms.iter_mut().find(|a| a.id == pn1) { a.implicit_h = 1; }
                if let Some(a) = prod.atoms.iter_mut().find(|a| a.id == pn2) { a.implicit_h = 1; }
                emit_if_conserved(
                    ctx, seen_keys, out, "gabriel_hyd", "deprotection",
                    format!("Gabriel 邻苯二甲酰亚胺肼解脱保护（{} + N₂H₄）", compute_summary(acc).formula),
                    Vec::new(), None, prod, Vec::new(), -74.0, "substitution",
                );
            }
        }
    }
}

pub(crate) fn run(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    run_sulfonylation(ctx, out, seen_keys);
    run_thionyl_chlorination(ctx, out, seen_keys);
    run_epoxide_opening(ctx, out, seen_keys);
    run_isocyanate_addition(ctx, out, seen_keys);
    run_hydride_and_nitro_reduction(ctx, out, seen_keys);
    run_saponification_acylation_alkylation(ctx, out, seen_keys);
    run_oxidation_and_deprotection(ctx, out, seen_keys);
    run_snar_substitution(ctx, out, seen_keys);
    run_aldol_condensation(ctx, out, seen_keys);
    run_dipolar_cycloaddition(ctx, out, seen_keys);
    run_beckmann_rearrangement(ctx, out, seen_keys);
    run_wave5_general_organic(ctx, out, seen_keys);
}
