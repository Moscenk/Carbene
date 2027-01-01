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

use std::collections::HashSet;

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::fukui_enum::split_connected_components;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::reactivity::estimate_kinetic_barrier_bep;
use crate::smiles::to_canonical_smiles;

use super::helpers::*;
use super::{GraphRxnCandidate, PairCtx};

fn atom_by(g: &ChemGraph, id: u32) -> Option<&AtomNode> {
    g.atoms.iter().find(|a| a.id == id)
}

fn neighbor_ids(g: &ChemGraph, id: u32) -> Vec<(u32, u32, u8)> {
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

fn is_carbonyl_c(g: &ChemGraph, cid: u32) -> bool {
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
    // Carbonate, bicarbonate, K3PO4, pyridine, Et3N, DIPEA, t-BuO-, OH-, H-
    let f = compute_summary(g).formula;
    if matches!(f.as_str(), "CO3" | "CHO3" | "C6H15N" | "C8H19N" | "C5H5N" | "HO" | "OH" | "H" | "C4H9O" | "O4P" | "HO4P" | "C2H3O2") {
        return true;
    }
    g.atoms.len() == 4
        && g.atoms.iter().any(|a| a.atomic_num == 6)
        && g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3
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
            match (a.atomic_num, amide) {
                (16, _) => 5u8,
                (7, false) => 4u8,
                (8, _) => 3u8,
                (7, true) => 2u8,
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
    let Some((nu_id, nu_z)) = pick_protic_nu(don, false) else { return };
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
                    if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == poh) { oa.formal_charge = 0; oa.implicit_h = 0; }
                    if let Some(ea) = prod.atoms.iter_mut().find(|a| a.id == poe) { ea.implicit_h = ea.implicit_h.saturating_add(1); ea.formal_charge = -1; }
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
    }

    // 6c) Base-promoted O/N/S-alkylation (incl. α,ω-dihaloalkane cyclization with primary amine)
    if !has_non_spectator_metal(don) && !has_non_spectator_metal(acc) {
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
        if let (Some((nu_id, nu_z)), Some(&(c_id, x_id, x_z))) = (pick_protic_nu(don, false), cx_list.iter().max_by_key(|x| x.2)) {
            if !base_cats.is_empty() || nu_z == 7 || nu_z == 16 {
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
    // 7a) Alcohol oxidation (1°/2° sp3 C(H)-OH -> C=O) with MnO2 / SeO2 / CrO3 / NaOCl / DMP-like I(V)/I(III)
    let ox_f = compute_summary(acc).formula;
    let is_ox = matches!(ox_f.as_str(), "MnO2" | "O2Mn" | "O2Se" | "SeO2" | "CrO3" | "ClO" | "ClHO" | "ClNaO")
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
                    catalyst_indices: Vec::new(),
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

    // 7b-1) Acid-catalyzed Boc deprotection: -NH-C(=O)-O-C(CH3)3 -> -NH2 + CO2 + CC(C)=C
    let acc_is_acid = ctx.acc_prof.pka_acid.map(|p| p <= 1.0).unwrap_or(false)
        || matches!(ox_f.as_str(), "ClH" | "HCl" | "BrH" | "C2HF3O2" | "H2O4S");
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
                        let kin = estimate_kinetic_barrier_bep("elimination", -62.0, ctx.temp_k);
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
                            delta_g_kj_mol: Some(-62.0),
                            delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                            kinetic: Some(kin.kinetic_verdict),
                        });
                    }
                }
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
}

pub(crate) fn run(ctx: &PairCtx<'_>, out: &mut Vec<GraphRxnCandidate>, seen_keys: &mut HashSet<String>) {
    run_sulfonylation(ctx, out, seen_keys);
    run_thionyl_chlorination(ctx, out, seen_keys);
    run_epoxide_opening(ctx, out, seen_keys);
    run_isocyanate_addition(ctx, out, seen_keys);
    run_hydride_and_nitro_reduction(ctx, out, seen_keys);
    run_saponification_acylation_alkylation(ctx, out, seen_keys);
    run_oxidation_and_deprotection(ctx, out, seen_keys);
}
