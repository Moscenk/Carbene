//! Remaining conserved elementary-reaction product graph rewriters (20 ops).
//! Paired with `product_rewriter.rs` as the single source of truth for
//! `src/kernel/productGraphRewriter.ts`. Zero `.unwrap()` in production paths.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use crate::descriptors::compute_summary;
use crate::elements::element_by_num;
use crate::graph::{AtomNode, BondStereo, ChemGraph};
use crate::reaction_pipeline::product_rewriter::{
    alkali_z_zh_pub, alkali_zh_pub, aromatic_id_set_pub, build_adj, build_full_ion_pair_graph,
    build_standard_small_graph, combine_as_salt_pub, finalize_and_validate_graph, from_smi_pub,
    has_h_on_atom_pub, is_alkali_z_pub, merge_and_bond_pub, mk_atom_pub, mk_bond_pub, mk_prod,
    mk_raw_pub, split_components_pub, split_salt_spectators_pub, strip_one_h_pub,
    PathwayProductSpecCore, ProductRewriteEnvelope,
};

fn count_z_map(g: &ChemGraph) -> BTreeMap<u8, i32> {
    let mut m = BTreeMap::new();
    for a in &g.atoms {
        *m.entry(a.atomic_num).or_insert(0) += 1;
        if a.implicit_h > 0 {
            *m.entry(1).or_insert(0) += a.implicit_h as i32;
        }
    }
    m
}

pub fn build_acyl_substitution_products(
    elec_graph: &ChemGraph,
    nu_graph: &ChemGraph,
    elec_title: &str,
    nu_title: &str,
) -> Option<Vec<PathwayProductSpecCore>> {
    let mut elec = elec_graph.clone();
    let e_adj = build_adj(&elec);
    let e_map: HashMap<u32, &AtomNode> = elec.atoms.iter().map(|a| (a.id, a)).collect();

    let mut acyl_c_id = None;
    let mut lg_id = None;
    for a in &elec.atoms {
        if a.atomic_num != 6 { continue; }
        let nbs = e_adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
        if !nbs.iter().any(|(to, ord)| *ord == 2 && e_map.get(to).map(|x| x.atomic_num == 8).unwrap_or(false)) {
            continue;
        }
        if let Some(&(to, _)) = nbs.iter().find(|(to, ord)| *ord == 1 && e_map.get(to).map(|x| matches!(x.atomic_num, 17 | 35)).unwrap_or(false)) {
            acyl_c_id = Some(a.id);
            lg_id = Some(to);
            break;
        }
        if let Some(&(to, _)) = nbs.iter().find(|(to, ord)| {
            *ord == 1
                && e_map.get(to).map(|x| x.atomic_num == 8).unwrap_or(false)
                && e_adj.get(to).map(|oe| oe.iter().any(|(oto, _)| {
                    *oto != a.id
                        && e_map.get(oto).map(|x| x.atomic_num == 6).unwrap_or(false)
                        && e_adj.get(oto).map(|ce| ce.iter().any(|(cto, cord)| *cord == 2 && e_map.get(cto).map(|x| x.atomic_num == 8).unwrap_or(false))).unwrap_or(false)
                })).unwrap_or(false)
        }) {
            acyl_c_id = Some(a.id);
            lg_id = Some(to);
            break;
        }
    }
    let (cid, lid) = (acyl_c_id?, lg_id?);
    elec.bonds.retain(|b| !((b.from == cid && b.to == lid) || (b.from == lid && b.to == cid)));
    let comps = split_components_pub(&elec);
    let acyl_frag = comps.iter().find(|c| c.atoms.iter().any(|a| a.id == cid))?.clone();
    let lg_frag_idx = comps.iter().position(|c| c.atoms.iter().any(|a| a.id == lid))?;
    let is_cyclic = comps.iter().position(|c| c.atoms.iter().any(|a| a.id == cid)) == Some(lg_frag_idx);
    let mut lg_frag = comps[lg_frag_idx].clone();

    let (nu_cats, nu_ans, nu_neuts) = split_salt_spectators_pub(nu_graph);
    let mut nu_work = nu_ans.into_iter().next().or_else(|| nu_neuts.into_iter().next())?;
    let n_adj = build_adj(&nu_work);
    let nu_atom_id = nu_work.atoms.iter().find(|a| a.formal_charge < 0 && matches!(a.atomic_num, 7 | 8 | 16)).map(|a| a.id);
    let is_anionic = nu_atom_id.is_some();
    let (nu_id, nu_z) = if let Some(id) = nu_atom_id {
        let z = nu_work.atoms.iter().find(|a| a.id == id)?.atomic_num;
        (id, z)
    } else {
        let pick = nu_work.atoms.iter().find(|a| a.atomic_num == 7 && a.formal_charge == 0 && has_h_on_atom_pub(&nu_work, &n_adj, a.id))
            .or_else(|| nu_work.atoms.iter().find(|a| a.atomic_num == 16 && a.formal_charge == 0 && has_h_on_atom_pub(&nu_work, &n_adj, a.id)))
            .or_else(|| nu_work.atoms.iter().find(|a| a.atomic_num == 8 && a.formal_charge == 0 && has_h_on_atom_pub(&nu_work, &n_adj, a.id)))?;
        (pick.id, pick.atomic_num)
    };
    let kind_lbl = if nu_z == 7 { "酰胺" } else if nu_z == 16 { "硫酯" } else { "酯" };

    if is_cyclic {
        let mut af = acyl_frag;
        if is_anionic {
            if let Some(na) = nu_work.atoms.iter_mut().find(|a| a.id == nu_id) { na.formal_charge = 0; }
            if let Some(la) = af.atoms.iter_mut().find(|a| a.id == lid) { la.formal_charge = la.formal_charge.saturating_sub(1); }
        } else {
            if !strip_one_h_pub(&mut nu_work, nu_id) { return None; }
            if let Some(la) = af.atoms.iter_mut().find(|a| a.id == lid) { la.implicit_h = la.implicit_h.saturating_add(1); }
        }
        let mut opened = merge_and_bond_pub(&af, cid, &nu_work, nu_id, 1, "cyclic-anh-open")?;
        if is_anionic && !nu_cats.is_empty() {
            opened = combine_as_salt_pub(&[nu_cats[0].clone(), opened], "cyclic-anh-salt")?;
        }
        return Some(vec![mk_prod(
            opened,
            format!("环状酸酐开环{kind_lbl}酸"),
            1,
            None,
            Some(format!("{nu_title} 亲核开环 {elec_title} 生成的单{kind_lbl}单羧酸（100% 原子经济）")),
            None,
        )]);
    }

    let bp_g = if is_anionic {
        if let Some(na) = nu_work.atoms.iter_mut().find(|a| a.id == nu_id) { na.formal_charge = 0; }
        if let Some(la) = lg_frag.atoms.iter_mut().find(|a| a.id == lid) { la.formal_charge = la.formal_charge.saturating_sub(1); }
        if !nu_cats.is_empty() { combine_as_salt_pub(&[nu_cats[0].clone(), lg_frag], "acyl-lg-salt")? }
        else { finalize_and_validate_graph(&lg_frag, "acyl-lg-an")? }
    } else {
        if !strip_one_h_pub(&mut nu_work, nu_id) { return None; }
        if let Some(la) = lg_frag.atoms.iter_mut().find(|a| a.id == lid) { la.implicit_h = la.implicit_h.saturating_add(1); }
        finalize_and_validate_graph(&lg_frag, "acyl-lg")?
    };
    let main_p = merge_and_bond_pub(&acyl_frag, cid, &nu_work, nu_id, 1, "acyl-main")?;
    Some(vec![
        mk_prod(main_p, format!("酰基取代{kind_lbl}产物"), 1, None, Some(format!("{nu_title} 进攻 {elec_title} 酰基碳生成的{kind_lbl}")), None),
        mk_prod(bp_g, "离去基团副产物".into(), 1, Some(true), Some("亲核酰基取代消除的离去基团".into()), None),
    ])
}

pub fn build_sn2_products(sub_graph: &ChemGraph, nu_graph: &ChemGraph, sub_title: &str, nu_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut sub = sub_graph.clone();
    let s_adj = build_adj(&sub);
    let s_map: HashMap<u32, &AtomNode> = sub.atoms.iter().map(|a| (a.id, a)).collect();
    let arom = aromatic_id_set_pub(&sub);
    let mut rxn_c = None;
    let mut hal_id = None;
    for a in &sub.atoms {
        if a.atomic_num != 6 || arom.contains(&a.id) { continue; }
        let nbs = s_adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
        if !nbs.iter().all(|(_, o)| *o == 1) { continue; }
        if let Some(&(to, _)) = nbs.iter().find(|(to, _)| s_map.get(to).map(|x| matches!(x.atomic_num, 17 | 35 | 53)).unwrap_or(false)) {
            rxn_c = Some(a.id);
            hal_id = Some(to);
            break;
        }
    }
    let (cid, hid) = (rxn_c?, hal_id?);
    sub.bonds.retain(|b| !((b.from == cid && b.to == hid) || (b.from == hid && b.to == cid)));
    let comps = split_components_pub(&sub);
    let sub_frag = comps.iter().find(|c| c.atoms.iter().any(|a| a.id == cid))?.clone();
    let mut hal_frag = comps.iter().find(|c| c.atoms.iter().any(|a| a.id == hid))?.clone();

    let (nu_cats, nu_ans, nu_neuts) = split_salt_spectators_pub(nu_graph);
    let mut nu_work = nu_ans.into_iter().next().or_else(|| nu_neuts.into_iter().next())?;
    let n_adj = build_adj(&nu_work);
    let an_id = nu_work.atoms.iter().find(|a| a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 16 | 35 | 53)).map(|a| a.id);
    let is_anionic = an_id.is_some();
    let nu_id = if let Some(id) = an_id {
        id
    } else {
        nu_work.atoms.iter().find(|a| a.atomic_num == 7 && a.formal_charge == 0 && has_h_on_atom_pub(&nu_work, &n_adj, a.id))?.id
    };
    let bp_g = if is_anionic {
        if let Some(na) = nu_work.atoms.iter_mut().find(|a| a.id == nu_id) { na.formal_charge = na.formal_charge.saturating_add(1); }
        if let Some(ha) = hal_frag.atoms.iter_mut().find(|a| a.id == hid) { ha.formal_charge = -1; }
        if !nu_cats.is_empty() { combine_as_salt_pub(&[nu_cats[0].clone(), hal_frag], "sn2-hal-salt")? }
        else { finalize_and_validate_graph(&hal_frag, "sn2-hal")? }
    } else {
        if !strip_one_h_pub(&mut nu_work, nu_id) { return None; }
        if let Some(ha) = hal_frag.atoms.iter_mut().find(|a| a.id == hid) { ha.implicit_h = ha.implicit_h.saturating_add(1); }
        finalize_and_validate_graph(&hal_frag, "sn2-hx")?
    };
    let main_p = merge_and_bond_pub(&sub_frag, cid, &nu_work, nu_id, 1, "sn2-main")?;
    Some(vec![
        mk_prod(main_p, "SN2 取代产物".into(), 1, None, Some(format!("{nu_title} 背面进攻 {sub_title} 生成的构型翻转取代产物")), None),
        mk_prod(bp_g, "离去卤化物副产物".into(), 1, Some(true), Some("SN2 反应离去的卤素盐/卤化氢".into()), None),
    ])
}

pub fn build_alkene_addition_products(alk_graph: &ChemGraph, elec_graph: &ChemGraph, alk_title: &str, elec_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut alk = alk_graph.clone();
    let arom = aromatic_id_set_pub(&alk);
    let adj = build_adj(&alk);
    let amap_z: HashMap<u32, u8> = alk.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let bi = alk.bonds.iter().position(|b| {
        b.order == 2
            && amap_z.get(&b.from) == Some(&6)
            && amap_z.get(&b.to) == Some(&6)
            && !arom.contains(&b.from)
            && !arom.contains(&b.to)
    })?;
    let c1_id = alk.bonds[bi].from;
    let c2_id = alk.bonds[bi].to;
    alk.bonds[bi].order = 1;
    let c1_pos = alk.atoms.iter().find(|a| a.id == c1_id)?.pos_2d;
    let c2_pos = alk.atoms.iter().find(|a| a.id == c2_id)?.pos_2d;
    let mut max_id = alk.atoms.iter().map(|a| a.id).max().unwrap_or(0);
    let ef = compute_summary(elec_graph).formula;
    match ef.as_str() {
        "Br2" | "Cl2" => {
            let hz = if ef == "Br2" { 35 } else { 17 };
            max_id += 1;
            let h1 = max_id;
            max_id += 1;
            let h2 = max_id;
            alk.atoms.push(mk_atom_pub(h1, hz, 0, 0, c1_pos[0] + 40.0, c1_pos[1] - 45.0));
            alk.atoms.push(mk_atom_pub(h2, hz, 0, 0, c2_pos[0] + 40.0, c2_pos[1] + 45.0));
            let nb = alk.bonds.len() as u32;
            alk.bonds.push(mk_bond_pub(nb + 1, c1_id, h1, 1, BondStereo::None));
            alk.bonds.push(mk_bond_pub(nb + 2, c2_id, h2, 1, BondStereo::None));
        }
        "ClH" | "HCl" | "BrH" | "HBr" | "HI" | "IH" => {
            let hz = if ef.contains("Br") { 35 } else if ef.contains('I') { 53 } else { 17 };
            let stab = |cid: u32| -> f64 {
                let nbs: Vec<_> = adj.get(&cid).map(Vec::as_slice).unwrap_or(&[]).iter().filter(|(to, _)| amap_z.get(to) != Some(&1)).copied().collect();
                let has_ar = nbs.iter().any(|(to, _)| arom.contains(to));
                nbs.len() as f64 + if has_ar { 1.5 } else { 0.0 }
            };
            let (more_id, less_id) = if stab(c1_id) >= stab(c2_id) { (c1_id, c2_id) } else { (c2_id, c1_id) };
            let more_pos = if more_id == c1_id { c1_pos } else { c2_pos };
            if let Some(la) = alk.atoms.iter_mut().find(|a| a.id == less_id) {
                la.implicit_h = la.implicit_h.saturating_add(1);
            }
            max_id += 1;
            alk.atoms.push(mk_atom_pub(max_id, hz, 0, 0, more_pos[0] + 40.0, more_pos[1] - 45.0));
            let nb = alk.bonds.len() as u32;
            alk.bonds.push(mk_bond_pub(nb + 1, more_id, max_id, 1, BondStereo::None));
        }
        _ => return None,
    }
    let final_p = finalize_and_validate_graph(&alk, "alkene-add")?;
    Some(vec![mk_prod(final_p, "烯烃加成产物".into(), 1, None, Some(format!("{alk_title} 与 {elec_title} 发生亲电加成生成的卤代烷")), None)])
}

pub fn build_carbonyl_reduction_products(carb_graph: &ChemGraph, carb_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut g = carb_graph.clone();
    let adj = build_adj(&g);
    let amap_z: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let mut pick = None;
    for (bi, b) in g.bonds.iter().enumerate() {
        if b.order != 2 { continue; }
        let (c_id, o_id) = match (amap_z.get(&b.from), amap_z.get(&b.to)) {
            (Some(6), Some(8)) => (b.from, b.to),
            (Some(8), Some(6)) => (b.to, b.from),
            _ => continue,
        };
        let only_ch = adj.get(&c_id).map(|xs| xs.iter().filter(|(to, _)| *to != o_id && amap_z.get(to) != Some(&1)).all(|(to, _)| amap_z.get(to) == Some(&6))).unwrap_or(false);
        if only_ch {
            pick = Some((bi, c_id, o_id));
            break;
        }
    }
    let (bi, cid, oid) = pick?;
    g.bonds[bi].order = 1;
    if let Some(c) = g.atoms.iter_mut().find(|a| a.id == cid) { c.implicit_h = c.implicit_h.saturating_add(1); }
    if let Some(o) = g.atoms.iter_mut().find(|a| a.id == oid) { o.implicit_h = o.implicit_h.saturating_add(1); }
    let prod = finalize_and_validate_graph(&g, "carb-red")?;
    Some(vec![mk_prod(prod, "还原醇产物".into(), 1, None, Some(format!("{carb_title} 经氢负离子还原及质子化后处理得到的醇")), None)])
}

pub fn build_selective_alcohol_oxidation_products(
    alc_graph: &ChemGraph,
    alc_title: &str,
    ox_title: &str,
    require_activated: bool,
    ox_kind: &str,
) -> Option<(Vec<PathwayProductSpecCore>, bool, String)> {
    let mut g = alc_graph.clone();
    let adj = build_adj(&g);
    let amap_z: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let amap_q: HashMap<u32, i8> = g.atoms.iter().map(|a| (a.id, a.formal_charge)).collect();
    let amap_ih: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.implicit_h)).collect();
    let arom = aromatic_id_set_pub(&g);
    let is_arom_c = |cid: u32| -> bool {
        if amap_z.get(&cid) != Some(&6) { return false; }
        if arom.contains(&cid) { return true; }
        let nbs = adj.get(&cid).map(Vec::as_slice).unwrap_or(&[]);
        nbs.iter().any(|(to, ord)| *ord == 2 && amap_z.get(to) == Some(&6))
            && nbs.iter().filter(|(to, _)| amap_z.get(to) == Some(&6)).count() >= 2
    };

    let mut best: Option<(usize, u32, u32, Option<u32>, Option<u32>, bool, &'static str, i32)> = None;
    for (bi, b) in g.bonds.iter().enumerate() {
        if b.order != 1 { continue; }
        let (cid, oid) = match (amap_z.get(&b.from), amap_z.get(&b.to)) {
            (Some(6), Some(8)) => (b.from, b.to),
            (Some(8), Some(6)) => (b.to, b.from),
            _ => continue,
        };
        if amap_q.get(&cid).copied().unwrap_or(0) != 0 || amap_q.get(&oid).copied().unwrap_or(0) != 0 { continue; }
        let o_nbs = adj.get(&oid).map(Vec::as_slice).unwrap_or(&[]);
        if o_nbs.iter().filter(|(to, _)| amap_z.get(to) != Some(&1)).count() != 1 { continue; }
        let exp_ho = o_nbs.iter().find(|(to, _)| amap_z.get(to) == Some(&1)).map(|(to, _)| *to);
        if amap_ih.get(&oid).copied().unwrap_or(0) < 1 && exp_ho.is_none() { continue; }

        let c_nbs = adj.get(&cid).map(Vec::as_slice).unwrap_or(&[]);
        if arom.contains(&cid) || c_nbs.iter().any(|(_, o)| *o >= 2) { continue; }
        let exp_hc = c_nbs.iter().find(|(to, _)| amap_z.get(to) == Some(&1)).map(|(to, _)| *to);
        let total_ch = amap_ih.get(&cid).copied().unwrap_or(0) as usize + c_nbs.iter().filter(|(to, _)| amap_z.get(to) == Some(&1)).count();
        if total_ch < 1 { continue; }
        let c_other: Vec<u32> = c_nbs.iter().filter(|(to, _)| *to != oid && amap_z.get(to) != Some(&1)).map(|(to, _)| *to).collect();
        if c_other.iter().any(|to| amap_z.get(to) != Some(&6)) { continue; }

        let is_benz = c_other.iter().any(|&to| is_arom_c(to));
        let is_allyl = !is_benz && c_other.iter().any(|to| adj.get(to).map(|ns| ns.iter().any(|(nto, nord)| *nord >= 2 && amap_z.get(nto) == Some(&6))).unwrap_or(false));
        let (sk, prio) = if is_benz { ("benzylic", 3) } else if is_allyl { ("allylic", 2) } else { ("aliphatic", 1) };
        if require_activated && sk == "aliphatic" { continue; }
        if best.map(|x| prio > x.7).unwrap_or(true) {
            best = Some((bi, cid, oid, exp_hc, exp_ho, total_ch >= 2, sk, prio));
        }
    }
    let (bi, cid, oid, exp_hc, exp_ho, is_ald, sk, _) = best?;
    g.bonds[bi].order = 2;
    if let Some(c) = g.atoms.iter_mut().find(|a| a.id == cid) {
        if c.implicit_h > 0 { c.implicit_h -= 1; }
        else if let Some(h) = exp_hc { g.bonds.retain(|b| b.from != h && b.to != h); g.atoms.retain(|a| a.id != h); }
    }
    if let Some(o) = g.atoms.iter_mut().find(|a| a.id == oid) {
        if o.implicit_h > 0 { o.implicit_h -= 1; }
        else if let Some(h) = exp_ho { g.bonds.retain(|b| b.from != h && b.to != h); g.atoms.retain(|a| a.id != h); }
    }
    let prod = finalize_and_validate_graph(&g, "alc-ox")?;
    let c_zh = if is_ald { "醛" } else { "酮" };
    let s_zh = if sk == "benzylic" { "苄位" } else if sk == "allylic" { "烯丙位" } else { "脂肪" };
    let mut products = vec![mk_prod(prod, format!("氧化{c_zh}产物"), 1, None, Some(format!("{alc_title} 的{s_zh}羟基经 {ox_title} 温和选择性氧化生成的{c_zh}（不发生过氧化）")), None)];
    if ox_kind == "mno2" {
        if let Some(mno) = finalize_and_validate_graph(&mk_raw_pub("byprod-mno".into(), vec![mk_atom_pub(1, 25, 0, 0, 0.0, 0.0), mk_atom_pub(2, 8, 0, 0, 56.0, 0.0)], vec![mk_bond_pub(1, 1, 2, 2, BondStereo::None)]), "byprod-mno") {
            products.push(mk_prod(mno, "氧化锰(II)".into(), 1, None, Some("活性 MnO₂ 作为化学计量氧化剂被还原生成的固相 MnO 副产物".into()), None));
        }
        if let Some(h2o) = build_standard_small_graph("H2O", "ox-h2o") {
            products.push(mk_prod(h2o, "水".into(), 1, None, Some("醇脱氢氧化生成的副产物水".into()), None));
        }
    }
    Some((products, is_ald, sk.to_string()))
}

pub fn build_carbonyl_addition_products(carb_graph: &ChemGraph, nu_graph: &ChemGraph, carb_title: &str, nu_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut g = carb_graph.clone();
    let adj = build_adj(&g);
    let amap_z: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let mut pick = None;
    for (bi, b) in g.bonds.iter().enumerate() {
        if b.order != 2 { continue; }
        let (cid, oid) = match (amap_z.get(&b.from), amap_z.get(&b.to)) {
            (Some(6), Some(8)) => (b.from, b.to),
            (Some(8), Some(6)) => (b.to, b.from),
            _ => continue,
        };
        if adj.get(&cid).map(|xs| xs.iter().filter(|(to, _)| *to != oid && amap_z.get(to) != Some(&1)).all(|(to, _)| amap_z.get(to) == Some(&6))).unwrap_or(false) {
            pick = Some((bi, cid, oid));
            break;
        }
    }
    let (bi, cid, oid) = pick?;
    let (_, nu_ans, nu_neuts) = split_salt_spectators_pub(nu_graph);
    let mut nu_work = nu_ans.into_iter().next().or_else(|| nu_neuts.into_iter().next())?;
    let n_adj = build_adj(&nu_work);
    let n_map_z: HashMap<u32, u8> = nu_work.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    if let Some(cn_id) = nu_work.atoms.iter().find(|a| a.atomic_num == 6 && n_adj.get(&a.id).map(|xs| xs.iter().any(|(to, ord)| *ord == 3 && n_map_z.get(to) == Some(&7))).unwrap_or(false)).map(|a| a.id) {
        g.bonds[bi].order = 1;
        let is_bare_anion = nu_work.atoms.iter().find(|a| a.id == cn_id).map(|a| a.formal_charge < 0 && a.implicit_h == 0).unwrap_or(false);
        if is_bare_anion {
            if let Some(o) = g.atoms.iter_mut().find(|a| a.id == oid) { o.formal_charge = o.formal_charge.saturating_sub(1); }
            if let Some(c) = nu_work.atoms.iter_mut().find(|a| a.id == cn_id) { c.formal_charge = 0; }
        } else {
            if let Some(o) = g.atoms.iter_mut().find(|a| a.id == oid) { o.implicit_h = o.implicit_h.saturating_add(1); }
            if let Some(c) = nu_work.atoms.iter_mut().find(|a| a.id == cn_id) { c.implicit_h = c.implicit_h.saturating_sub(1); c.formal_charge = 0; }
        }
        let prod = merge_and_bond_pub(&g, cid, &nu_work, cn_id, 1, "cyanohydrin")?;
        let desc = if is_bare_anion { format!("{carb_title} 与 {nu_title} 生成的守恒氰醇负离子中间体") } else { format!("{carb_title} 与 {nu_title} 生成的 α-羟基腈（氰醇）") };
        return Some(vec![mk_prod(prod, if is_bare_anion { "氰醇负离子中间体".into() } else { "氰醇加成产物".into() }, 1, None, Some(desc), None)]);
    }
    if let Some(pn_id) = nu_work.atoms.iter().find(|a| a.atomic_num == 7 && a.formal_charge == 0 && a.implicit_h >= 2).map(|a| a.id) {
        g.bonds.retain(|b| b.from != oid && b.to != oid);
        g.atoms.retain(|a| a.id != oid);
        if let Some(n) = nu_work.atoms.iter_mut().find(|a| a.id == pn_id) { n.implicit_h = n.implicit_h.saturating_sub(2); }
        let imine = merge_and_bond_pub(&g, cid, &nu_work, pn_id, 2, "imine")?;
        let h2o = build_standard_small_graph("H2O", "imine-h2o")?;
        return Some(vec![
            mk_prod(imine, "亚胺缩合产物".into(), 1, None, Some(format!("{carb_title} 与伯胺 {nu_title} 缩合生成的希夫碱/亚胺")), None),
            mk_prod(h2o, "水".into(), 1, Some(true), Some("亚胺缩合脱去的水分子".into()), None),
        ]);
    }
    None
}

pub fn build_diels_alder_products(diene_g: &ChemGraph, dp_g: &ChemGraph, diene_title: &str, dp_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut d = diene_g.clone();
    let mut dp = dp_g.clone();
    let d_adj = build_adj(&d);
    let d_z: HashMap<u32, u8> = d.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let d_arom = aromatic_id_set_pub(&d);
    let mut chain = None;
    for b in &d.bonds {
        if b.order != 1 || d_arom.contains(&b.from) || d_arom.contains(&b.to) { continue; }
        if d_z.get(&b.from) != Some(&6) || d_z.get(&b.to) != Some(&6) { continue; }
        let c1e = d_adj.get(&b.from).and_then(|xs| xs.iter().find(|(to, ord)| *ord == 2 && *to != b.to && d_z.get(to) == Some(&6) && !d_arom.contains(to)));
        let c4e = d_adj.get(&b.to).and_then(|xs| xs.iter().find(|(to, ord)| *ord == 2 && *to != b.from && d_z.get(to) == Some(&6) && !d_arom.contains(to)));
        if let (Some(&(c1, _)), Some(&(c4, _))) = (c1e, c4e) {
            if c1 != c4 {
                chain = Some((c1, b.from, b.to, c4));
                break;
            }
        }
    }
    let (c1, c2, c3, c4) = chain?;
    let dp_z: HashMap<u32, u8> = dp.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let dp_arom = aromatic_id_set_pub(&dp);
    let dp_bi = dp.bonds.iter().position(|b| b.order == 2 && dp_z.get(&b.from) == Some(&6) && dp_z.get(&b.to) == Some(&6) && !dp_arom.contains(&b.from) && !dp_arom.contains(&b.to))?;
    let dp_adj = build_adj(&dp);
    let edg_score = |g: &ChemGraph, adj_m: &HashMap<u32, Vec<(u32, u8)>>, cid: u32, ex1: u32, ex2: u32| -> f64 {
        let mut s = 0.0_f64;
        for &(nb, ord) in adj_m.get(&cid).map(|v| v.as_slice()).unwrap_or(&[]) {
            if nb == ex1 || nb == ex2 || ord != 1 { continue; }
            let Some(na) = g.atoms.iter().find(|a| a.id == nb) else { continue };
            let n_nbs = adj_m.get(&nb).map(|v| v.as_slice()).unwrap_or(&[]);
            if matches!(na.atomic_num, 7 | 8) && !n_nbs.iter().any(|&(o, _)| g.atoms.iter().any(|x| x.id == o && x.atomic_num == 8)) { s += 2.0; }
            else if na.atomic_num == 6 && n_nbs.iter().any(|&(o, o2)| o2 >= 2 && g.atoms.iter().any(|x| x.id == o && matches!(x.atomic_num, 7 | 8))) { s -= 2.2; }
            else if na.atomic_num == 7 && n_nbs.iter().filter(|&&(o, _)| g.atoms.iter().any(|x| x.id == o && x.atomic_num == 8)).count() >= 2 { s -= 2.8; }
            else if na.atomic_num == 6 { s += 0.8; }
        }
        s
    };
    let diene_pol = (edg_score(&d, &d_adj, c2, c1, c3) - edg_score(&d, &d_adj, c3, c2, c4))
        + 1.3 * (edg_score(&d, &d_adj, c4, c3, c3) - edg_score(&d, &d_adj, c1, c2, c2));
    let (raw5, raw6) = (dp.bonds[dp_bi].from, dp.bonds[dp_bi].to);
    let dp_pol = edg_score(&dp, &dp_adj, raw5, raw6, raw6) - edg_score(&dp, &dp_adj, raw6, raw5, raw5);
    let (c5_orig, c6_orig) = if diene_pol * dp_pol < -0.1 { (raw6, raw5) } else { (raw5, raw6) };

    let set_bo = |g: &mut ChemGraph, u: u32, v: u32, ord: u8| {
        if let Some(b) = g.bonds.iter_mut().find(|x| (x.from == u && x.to == v) || (x.from == v && x.to == u)) { b.order = ord; }
    };
    set_bo(&mut d, c1, c2, 1);
    set_bo(&mut d, c2, c3, 2);
    set_bo(&mut d, c3, c4, 1);
    dp.bonds[dp_bi].order = 1;

    let max_id_d = d.atoms.iter().map(|a| a.id).max().unwrap_or(0);
    let max_x_d = d.atoms.iter().map(|a| a.pos_2d[0]).fold(0.0_f64, f64::max);
    let min_x_dp = dp.atoms.iter().map(|a| a.pos_2d[0]).fold(0.0_f64, f64::min);
    let shift_x = max_x_d - min_x_dp + 95.0;

    let mut atoms = d.atoms.clone();
    let mut bonds = d.bonds.clone();
    for a in &dp.atoms {
        let mut c = a.clone();
        c.id += max_id_d;
        c.pos_2d = [c.pos_2d[0] + shift_x, c.pos_2d[1]];
        atoms.push(c);
    }
    for b in &dp.bonds {
        bonds.push(mk_bond_pub((bonds.len() + 1) as u32, b.from + max_id_d, b.to + max_id_d, b.order, b.stereo));
    }
    let c5 = c5_orig + max_id_d;
    let c6 = c6_orig + max_id_d;
    let c1_nbs: HashSet<u32> = d_adj.get(&c1).map(|xs| xs.iter().map(|(to, _)| *to).collect()).unwrap_or_default();
    let bridge_id = d_adj.get(&c4).and_then(|xs| xs.iter().find(|(to, _)| *to != c2 && *to != c3 && c1_nbs.contains(to)).map(|(to, _)| *to));
    let dp_heavy = dp.atoms.iter().filter(|a| a.atomic_num > 1).count();
    let d_heavy = d.atoms.iter().filter(|a| a.atomic_num > 1).count();
    let is_cyc_dp = dp.bonds.len() >= dp_heavy && dp_heavy >= 5;
    let stereo_new = if bridge_id.is_some() && is_cyc_dp { BondStereo::Dash } else { BondStereo::None };
    let nb = bonds.len() as u32;
    bonds.push(mk_bond_pub(nb + 1, c1, c5, 1, stereo_new));
    bonds.push(mk_bond_pub(nb + 2, c4, c6, 1, stereo_new));
    if let Some(bid) = bridge_id {
        if is_cyc_dp {
            for b in &mut bonds {
                if (b.from == c1 && b.to == bid) || (b.from == c4 && b.to == bid) { b.stereo = BondStereo::Wedge; }
                else if (b.to == c1 && b.from == bid) || (b.to == c4 && b.from == bid) { std::mem::swap(&mut b.from, &mut b.to); b.stereo = BondStereo::Wedge; }
            }
        }
    }
    let merged = finalize_and_validate_graph(&mk_raw_pub("da-adduct".into(), atoms, bonds), "diels-alder")?;
    let is_nadic = bridge_id.is_some() && d_heavy == 5 && dp_heavy == 7 && dp.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3;
    let is_cyclohexene = bridge_id.is_none() && d_heavy == 4 && dp_heavy == 2 && d.atoms.iter().all(|a| matches!(a.atomic_num, 1 | 6)) && dp.atoms.iter().all(|a| matches!(a.atomic_num, 1 | 6));
    let title = if is_nadic { "纳迪克酸酐（顺式-5-降冰片烯-2,3-二甲酸酐）".into() }
        else if is_cyclohexene { "环己烯".into() }
        else { let f = compute_summary(&merged).formula; if f.is_empty() { "环加成产物".into() } else { f } };
    let notes = if is_nadic { format!("{diene_title} 与 {dp_title} 一步协同 [4+2] 环加成，高选择性生成 endo-纳迪克酸酐") }
        else if is_cyclohexene { format!("{diene_title} 与 {dp_title} 经高温加压协同 [4+2] 环加成生成环己烯") }
        else { format!("{diene_title} 与 {dp_title} 协同 [4+2] 环加成生成的六元环己烯骨架") };
    Some(vec![mk_prod(merged, title, 1, None, Some(notes), None)])
}

pub fn build_michael_addition_products(enone_g: &ChemGraph, nu_g: &ChemGraph, enone_title: &str, nu_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut en = enone_g.clone();
    let e_adj = build_adj(&en);
    let e_z: HashMap<u32, u8> = en.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let e_arom = aromatic_id_set_pub(&en);
    let is_ewg = |cid: u32| e_adj.get(&cid).map(|xs| xs.iter().any(|(to, ord)| (*ord == 2 && e_z.get(to) == Some(&8)) || (*ord == 3 && e_z.get(to) == Some(&7)))).unwrap_or(false);
    let mut pair = None;
    for (bi, b) in en.bonds.iter().enumerate() {
        if b.order != 2 || e_arom.contains(&b.from) || e_arom.contains(&b.to) { continue; }
        if e_z.get(&b.from) != Some(&6) || e_z.get(&b.to) != Some(&6) { continue; }
        let a1 = e_adj.get(&b.from).map(|xs| xs.iter().any(|(to, ord)| *to != b.to && *ord == 1 && is_ewg(*to))).unwrap_or(false);
        let a2 = e_adj.get(&b.to).map(|xs| xs.iter().any(|(to, ord)| *to != b.from && *ord == 1 && is_ewg(*to))).unwrap_or(false);
        if a1 && !a2 { pair = Some((bi, b.from, b.to)); break; }
        if a2 && !a1 { pair = Some((bi, b.to, b.from)); break; }
    }
    let (bi, ca, cb) = pair?;
    en.bonds[bi].order = 1;
    let (_, nu_ans, nu_neuts) = split_salt_spectators_pub(nu_g);
    let mut nu_work = nu_ans.into_iter().next().or_else(|| nu_neuts.into_iter().next())?;
    let n_adj = build_adj(&nu_work);
    let nu_id = if let Some(id) = nu_work.atoms.iter().find(|a| a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 16)).map(|a| a.id) {
        if let Some(na) = nu_work.atoms.iter_mut().find(|a| a.id == id) { na.formal_charge = 0; }
        id
    } else {
        let id = nu_work.atoms.iter().find(|a| matches!(a.atomic_num, 7 | 16) && a.formal_charge == 0 && has_h_on_atom_pub(&nu_work, &n_adj, a.id))?.id;
        if !strip_one_h_pub(&mut nu_work, id) { return None; }
        id
    };
    if let Some(a) = en.atoms.iter_mut().find(|a| a.id == ca) { a.implicit_h = a.implicit_h.saturating_add(1); }
    let prod = merge_and_bond_pub(&en, cb, &nu_work, nu_id, 1, "michael-14")?;
    Some(vec![mk_prod(prod, "Michael 1,4-共轭加成产物".into(), 1, None, Some(format!("{nu_title} 进攻 {enone_title} β-碳生成的 1,4-加合物")), None)])
}

pub fn build_vilsmeier_amide_activation_products(elec_formula: &str) -> Option<ProductRewriteEnvelope> {
    match elec_formula {
        "C2F6O5S2" => {
            let cat = from_smi_pub("C[N+](C)=COS(=O)(=O)C(F)(F)F", "vilsmeier-otf")?;
            let an = from_smi_pub("[O-]S(=O)(=O)C(F)(F)F", "vilsmeier-tfo")?;
            Some(ProductRewriteEnvelope {
                products: vec![
                    mk_prod(cat, "Vilsmeier 亚胺鎓三氟甲磺酸阳离子".into(), 1, Some(false), Some("[Me₂N=CH–OTf]⁺（酰胺氧亲核进攻 Tf₂O 形成的共振稳定亚胺鎓活性阳离子）".into()), None),
                    mk_prod(an, "三氟甲磺酸根阴离子".into(), 1, Some(true), Some("TfO⁻（极佳离去基，与 [Me₂N=CH–OTf]⁺ 形成紧密离子对）".into()), None),
                ],
                title: Some("Vilsmeier 型亚胺鎓盐活化（DMF + Tf₂O）".into()),
                summary: Some("DMF 酰胺氮孤对电子向羰基离域，由亲核酰胺氧原子进攻三氟甲磺酸酐（Tf₂O）磺酰硫中心并离去 TfO⁻，直接生成共振稳定的 Vilsmeier 型亚胺鎓三氟甲磺酸盐 [Me₂N=CH–OTf]⁺ [TfO]⁻（ΔG ≈ -95 kJ/mol，强放热、遇水剧烈水解）。".into()),
                delta_g_kj_mol: Some(-95.0),
                safety_warning: Some("强放热且产物对湿气极敏感（遇微量水即水解生成超强酸 TfOH），常规实验建议在 0 °C 以下于无水 DCM 中滴加控温。".into()),
                kind: None, is_aldehyde: None, site_kind: None,
            })
        }
        "Cl3OP" => {
            let cat = from_smi_pub("C[N+](C)=CCl", "vilsmeier-climin")?;
            let an = from_smi_pub("[O-]P(=O)(Cl)Cl", "vilsmeier-opocl2")?;
            Some(ProductRewriteEnvelope {
                products: vec![
                    mk_prod(cat, "氯亚胺鎓阳离子（Vilsmeier 试剂）".into(), 1, Some(false), Some("[Me₂N=CH–Cl]⁺（经典 Vilsmeier–Haack 甲酰化亲电活性物种）".into()), None),
                    mk_prod(an, "二氯磷酸根阴离子".into(), 1, Some(true), Some("[OPOCl₂]⁻ 对阴离子".into()), None),
                ],
                title: Some("Vilsmeier 试剂生成（DMF + POCl₃）".into()),
                summary: Some("DMF 酰胺氧进攻 POCl₃ 生成二氯磷酸氧亚胺鎓中间体，经氯离子取代重排形成经典 Vilsmeier 氯亚胺鎓盐 [Me₂N=CH–Cl]⁺ [OPOCl₂]⁻（ΔG ≈ -82 kJ/mol）。".into()),
                delta_g_kj_mol: Some(-82.0),
                safety_warning: Some("放热反应且对湿气敏感，常规操作需冰浴（0–5 °C）缓慢滴加 POCl₃。".into()),
                kind: None, is_aldehyde: None, site_kind: None,
            })
        }
        "Cl2OS" => {
            let cat = from_smi_pub("C[N+](C)=CCl", "vilsmeier-climin-s")?;
            let cl = finalize_and_validate_graph(&mk_raw_pub("vilsmeier-cl".into(), vec![mk_atom_pub(1, 17, -1, 0, 0.0, 0.0)], vec![]), "vilsmeier-cl")?;
            let so2 = build_standard_small_graph("SO2", "vilsmeier-so2")?;
            Some(ProductRewriteEnvelope {
                products: vec![
                    mk_prod(cat, "氯亚胺鎓阳离子（Vilsmeier 试剂）".into(), 1, Some(false), Some("[Me₂N=CH–Cl]⁺".into()), None),
                    mk_prod(cl, "氯离子".into(), 1, Some(true), Some("Cl⁻ 对阴离子".into()), None),
                    mk_prod(so2, "二氧化硫".into(), 1, Some(true), Some("副产物 SO₂ 气体".into()), None),
                ],
                title: Some("Vilsmeier 氯亚胺鎓盐生成（DMF + SOCl₂）".into()),
                summary: Some("DMF 酰胺氧进攻氯化亚砜（SOCl₂）并释放 SO₂，生成 Vilsmeier 氯亚胺鎓氯化物 [Me₂N=CH–Cl]⁺ Cl⁻ 与二氧化硫（ΔG ≈ -76 kJ/mol）。".into()),
                delta_g_kj_mol: Some(-76.0),
                safety_warning: Some("反应放热并逸出刺激性 SO₂ 气体，需在通风橱内低温控温操作。".into()),
                kind: None, is_aldehyde: None, site_kind: None,
            })
        }
        "C2Cl2O2" => {
            let cat = from_smi_pub("C[N+](C)=CCl", "vilsmeier-climin-ox")?;
            let cl = finalize_and_validate_graph(&mk_raw_pub("vilsmeier-ox-cl".into(), vec![mk_atom_pub(1, 17, -1, 0, 0.0, 0.0)], vec![]), "vilsmeier-ox-cl")?;
            let co = from_smi_pub("[C-]#[O+]", "vilsmeier-co")?;
            let co2 = build_standard_small_graph("CO2", "vilsmeier-co2")?;
            Some(ProductRewriteEnvelope {
                products: vec![
                    mk_prod(cat, "氯亚胺鎓阳离子（Vilsmeier 试剂）".into(), 1, Some(false), Some("[Me₂N=CH–Cl]⁺".into()), None),
                    mk_prod(cl, "氯离子".into(), 1, Some(true), Some("Cl⁻ 对阴离子".into()), None),
                    mk_prod(co, "一氧化碳".into(), 1, Some(true), Some("副产物 CO 气体（剧毒）".into()), None),
                    mk_prod(co2, "二氧化碳".into(), 1, Some(true), Some("副产物 CO₂ 气体".into()), None),
                ],
                title: Some("Vilsmeier 氯亚胺鎓盐生成（DMF + 草酰氯）".into()),
                summary: Some("DMF 酰胺氧进攻草酰氯（(COCl)₂）并迅速脱除 CO 与 CO₂，定量生成 Vilsmeier 氯亚胺鎓氯化物 [Me₂N=CH–Cl]⁺ Cl⁻（ΔG ≈ -118 kJ/mol）。".into()),
                delta_g_kj_mol: Some(-118.0),
                safety_warning: Some("反应迅速放热并大量逸出剧毒 CO 与 CO₂ 气体，严禁密闭容器操作，须在通风橱 0 °C 滴加。".into()),
                kind: None, is_aldehyde: None, site_kind: None,
            })
        }
        _ => None,
    }
}

pub fn build_isocyanate_addition_products(iso_g: &ChemGraph, nu_g: &ChemGraph, iso_title: &str, nu_title: &str) -> Option<(Vec<PathwayProductSpecCore>, String)> {
    let mut iso = iso_g.clone();
    let i_adj = build_adj(&iso);
    let i_z: HashMap<u32, u8> = iso.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let i_q: HashMap<u32, i8> = iso.atoms.iter().map(|a| (a.id, a.formal_charge)).collect();
    let i_arom = aromatic_id_set_pub(&iso);
    let mut found = None;
    for c in &iso.atoms {
        if c.atomic_num != 6 || c.formal_charge != 0 { continue; }
        let nbs = i_adj.get(&c.id).map(Vec::as_slice).unwrap_or(&[]);
        if nbs.len() != 2 { continue; }
        let o_ok = nbs.iter().any(|(to, ord)| *ord == 2 && !i_arom.contains(to) && i_z.get(to) == Some(&8) && i_q.get(to) == Some(&0) && i_adj.get(to).map(Vec::len).unwrap_or(0) == 1);
        let n_id = nbs.iter().find(|(to, ord)| *ord == 2 && !i_arom.contains(to) && i_z.get(to) == Some(&7) && i_q.get(to) == Some(&0)).map(|(to, _)| *to);
        if o_ok { if let Some(nid) = n_id { found = Some((c.id, nid)); break; } }
    }
    let (cid, nid) = found?;
    let (_, nu_ans, nu_neuts) = split_salt_spectators_pub(nu_g);
    let mut nu_work = nu_ans.into_iter().next().or_else(|| nu_neuts.into_iter().next())?;
    let n_adj = build_adj(&nu_work);
    let n_z: HashMap<u32, u8> = nu_work.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let n_arom = aromatic_id_set_pub(&nu_work);
    let is_ewg = |aid: u32| -> bool {
        let Some(&z) = n_z.get(&aid) else { return false; };
        n_adj.get(&aid).map(|xs| xs.iter().any(|(to, ord)| {
            let tz = n_z.get(to).copied().unwrap_or(0);
            match z {
                6 => *ord == 2 && !n_arom.contains(to) && matches!(tz, 8 | 16),
                15 | 16 => *ord == 2 && tz == 8,
                7 => *ord >= 2 && tz == 8,
                _ => false,
            }
        })).unwrap_or(false)
    };
    let mut best: Option<(u32, &'static str, i32)> = None;
    for a in &nu_work.atoms {
        if a.atomic_num == 7 && a.formal_charge == 0 && has_h_on_atom_pub(&nu_work, &n_adj, a.id) {
            let nbs = n_adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
            let heavy: Vec<_> = nbs.iter().filter(|(to, _)| n_z.get(to) != Some(&1)).copied().collect();
            if heavy.len() <= 2 && !n_arom.contains(&a.id) && nbs.iter().all(|(_, o)| *o == 1) && !heavy.iter().any(|(to, _)| is_ewg(*to) || n_z.get(to) == Some(&8)) {
                let att_ar = heavy.iter().any(|(to, _)| n_arom.contains(to));
                let s = (if att_ar { 20 } else { 40 }) + if heavy.len() <= 1 { 5 } else { 0 };
                if best.map(|x| s > x.2).unwrap_or(true) { best = Some((a.id, "urea", s)); }
            }
        }
    }
    if best.is_none() {
        for a in &nu_work.atoms {
            if a.atomic_num == 8 && a.formal_charge == 0 && has_h_on_atom_pub(&nu_work, &n_adj, a.id) {
                let heavy: Vec<_> = n_adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]).iter().filter(|(to, _)| n_z.get(to) != Some(&1)).copied().collect();
                if heavy.len() == 1 && heavy[0].1 == 1 && n_z.get(&heavy[0].0) == Some(&6) && !is_ewg(heavy[0].0) {
                    let s = if n_arom.contains(&heavy[0].0) { 10 } else { 15 };
                    if best.map(|x| s > x.2).unwrap_or(true) { best = Some((a.id, "carbamate", s)); }
                }
            }
        }
    }
    let (nu_id, kind, _score) = best?;
    if !strip_one_h_pub(&mut nu_work, nu_id) { return None; }
    if let Some(b) = iso.bonds.iter_mut().find(|b| (b.from == cid && b.to == nid) || (b.from == nid && b.to == cid)) { b.order = 1; }
    if let Some(n) = iso.atoms.iter_mut().find(|a| a.id == nid) { n.implicit_h = n.implicit_h.saturating_add(1); }
    let prod = merge_and_bond_pub(&iso, cid, &nu_work, nu_id, 1, "isocyanate-add")?;
    let (title, note) = if kind == "urea" {
        ("取代脲", format!("{nu_title} 亲核进攻异氰酸酯 {iso_title} 的 sp 羰基碳生成的取代脲（100% 原子经济性）"))
    } else {
        ("氨基甲酸酯", format!("{nu_title} 亲核进攻异氰酸酯 {iso_title} 的 sp 羰基碳生成的氨基甲酸酯（100% 原子经济性）"))
    };
    Some((vec![mk_prod(prod, title.into(), 1, None, Some(note), None)], kind.to_string()))
}

pub fn build_inorganic_halide_hydrolysis_products(halide_formula: &str, base_alkali_sym: Option<&str>) -> Option<Vec<PathwayProductSpecCore>> {
    match (halide_formula, base_alkali_sym) {
        ("Cl3P" | "PCl3", Some(m)) => {
            let zh = alkali_zh_pub(m);
            Some(vec![
                mk_prod(build_full_ion_pair_graph(&format!("{m}+"), "HPO3^2-", &format!("hyd-{m}2hpo3"))?, format!("亚磷酸{zh}"), 1, None, Some("PCl₃ 在足量强碱下中和生成的亚磷酸盐".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m}+"), "Cl-", &format!("hyd-{m}cl"))?, format!("氯化{zh}"), 3, Some(true), Some("氯离子被强碱中和为盐".into()), None),
                mk_prod(build_standard_small_graph("H2O", "hyd-h2o-p3")?, "水".into(), 2, Some(true), Some("中和副产物水".into()), None),
            ])
        }
        ("Cl3P" | "PCl3", None) => Some(vec![
            mk_prod(build_standard_small_graph("H3PO3", "hyd-h3po3")?, "亚磷酸".into(), 1, None, Some("PCl₃ 水解主产物".into()), None),
            mk_prod(build_standard_small_graph("HCl", "hyd-hcl")?, "氯化氢".into(), 3, Some(true), Some("水解释放的 HCl 酸雾".into()), None),
        ]),
        ("Cl3OP" | "POCl3", Some(m)) => {
            let zh = alkali_zh_pub(m);
            Some(vec![
                mk_prod(build_full_ion_pair_graph(&format!("{m}+"), "PO4^3-", &format!("hyd-{m}3po4"))?, format!("磷酸{zh}"), 1, None, Some("POCl₃ 在足量强碱下中和生成的磷酸盐".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m}+"), "Cl-", &format!("hyd-{m}cl"))?, format!("氯化{zh}"), 3, Some(true), Some("氯离子被强碱中和为盐".into()), None),
                mk_prod(build_standard_small_graph("H2O", "hyd-h2o")?, "水".into(), 3, Some(true), Some("中和副产物水".into()), None),
            ])
        }
        ("Cl3OP" | "POCl3", None) => Some(vec![
            mk_prod(build_standard_small_graph("H3PO4", "hyd-h3po4")?, "磷酸".into(), 1, None, Some("POCl₃ 水解主产物".into()), None),
            mk_prod(build_standard_small_graph("HCl", "hyd-hcl")?, "氯化氢".into(), 3, Some(true), Some("水解副产物 HCl".into()), None),
        ]),
        ("Cl2OS" | "SOCl2", Some(m)) => {
            let zh = alkali_zh_pub(m);
            Some(vec![
                mk_prod(build_full_ion_pair_graph(&format!("{m}+"), "SO3^2-", &format!("hyd-{m}2so3"))?, format!("亚硫酸{zh}"), 1, None, Some("SOCl₂ 在足量强碱下中和生成的亚硫酸盐".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m}+"), "Cl-", &format!("hyd-{m}cl-s"))?, format!("氯化{zh}"), 2, Some(true), Some("氯离子被强碱中和为盐".into()), None),
                mk_prod(build_standard_small_graph("H2O", "hyd-h2o-s")?, "水".into(), 2, Some(true), Some("中和副产物水".into()), None),
            ])
        }
        ("Cl2OS" | "SOCl2", None) => Some(vec![
            mk_prod(build_standard_small_graph("SO2", "hyd-so2")?, "二氧化硫".into(), 1, None, Some("SOCl₂ 水解释放 SO₂ 气体".into()), None),
            mk_prod(build_standard_small_graph("HCl", "hyd-hcl")?, "氯化氢".into(), 2, Some(true), Some("水解释放 HCl 酸雾".into()), None),
        ]),
        _ => None,
    }
}

fn classify_oxyanion_salt_name(g: &ChemGraph, oid: u32, protic_title: &str, metal_zh: &str) -> String {
    let adj = build_adj(g);
    let az: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let clean = protic_title.split(['（', '(']).next().unwrap_or(protic_title).trim();
    let is_acid = clean.ends_with('酸') && !clean.bytes().any(|b| b.is_ascii_alphanumeric());
    let is_co = |cid: u32| az.get(&cid) == Some(&6) && adj.get(&cid).map(|xs| xs.iter().any(|(to, o)| *o == 2 && az.get(to) == Some(&8))).unwrap_or(false);
    let onbs: Vec<_> = adj.get(&oid).map(Vec::as_slice).unwrap_or(&[]).iter().filter(|(to, _)| az.get(to) != Some(&1)).copied().collect();
    for (to, ord) in &onbs {
        if *ord == 1 && az.get(to) == Some(&8) {
            if adj.get(to).map(|xs| xs.iter().any(|(xto, _)| *xto != oid && is_co(*xto))).unwrap_or(false) {
                return if is_acid { format!("{clean}{metal_zh}") } else { format!("过氧羧酸{metal_zh}盐") };
            }
        }
    }
    if onbs.iter().any(|(to, _)| is_co(*to)) {
        return if is_acid { format!("{clean}{metal_zh}") } else { format!("羧酸{metal_zh}盐") };
    }
    for (to, _) in &onbs {
        if az.get(to) == Some(&6) && adj.get(to).map(|xs| xs.iter().any(|(xto, xo)| *xo >= 2 && az.get(xto) == Some(&6))).unwrap_or(false) {
            return format!("{metal_zh}酚盐");
        }
    }
    format!("{metal_zh}醇盐")
}

pub fn build_hydride_quench_products(hyd_g: &ChemGraph, protic_g: &ChemGraph, protic_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut p_copy = protic_g.clone();
    let p_adj = build_adj(&p_copy);
    let oh_id = p_copy.atoms.iter().find(|a| matches!(a.atomic_num, 8 | 9 | 16 | 17 | 35 | 53) && a.formal_charge == 0 && has_h_on_atom_pub(&p_copy, &p_adj, a.id))?.id;
    let oh_z = p_copy.atoms.iter().find(|a| a.id == oh_id)?.atomic_num;
    if !strip_one_h_pub(&mut p_copy, oh_id) { return None; }
    if let Some(o) = p_copy.atoms.iter_mut().find(|a| a.id == oh_id) { o.formal_charge = -1; }
    let h2 = build_standard_small_graph("H2", "quench-h2")?;

    let alkali = hyd_g.atoms.iter().find(|a| is_alkali_z_pub(a.atomic_num)).map(|a| a.atomic_num);
    let has_al = hyd_g.atoms.iter().any(|a| a.atomic_num == 13);
    let has_b = hyd_g.atoms.iter().any(|a| a.atomic_num == 5);

    if alkali.is_none() && (has_al || has_b) {
        let mut hyd_copy = hyd_g.clone();
        let (center_id, center_z) = hyd_copy.atoms.iter().find(|a| matches!(a.atomic_num, 5 | 13) && a.formal_charge == 0).map(|a| (a.id, a.atomic_num))?;
        if strip_one_h_pub(&mut hyd_copy, center_id) {
            let pf = compute_summary(protic_g).formula;
            let is_inorg = !protic_g.atoms.iter().any(|a| a.atomic_num == 6);
            let strong_acid_salt = match pf.as_str() {
                "HNO3" => Some("硝酸铝"), "ClHO4" | "HClO4" => Some("高氯酸铝"),
                "ClH" | "HCl" => Some("氯化铝"), "BrH" | "HBr" => Some("溴化铝"), "HI" => Some("碘化铝"),
                _ => None,
            };
            if center_z == 13 && is_inorg {
                if let Some(salt_name) = strong_acid_salt {
                    let h_adj = build_adj(&hyd_copy);
                    let h_z: HashMap<u32, u8> = hyd_copy.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
                    let roots: Vec<u32> = h_adj.get(&center_id).map(|xs| xs.iter().filter(|(to, _)| h_z.get(to) == Some(&6)).map(|(to, _)| *to).collect()).unwrap_or_default();
                    if roots.len() == 2 {
                        let al_cat = mk_raw_pub("q-al-min".into(), vec![mk_atom_pub(1, 13, 3, 0, 0.0, 0.0)], vec![]);
                        let extract = |root: u32, suf: &str| -> Option<ChemGraph> {
                            let mut vis = HashSet::new();
                            let mut q = VecDeque::new();
                            vis.insert(root);
                            q.push_back(root);
                            while let Some(cur) = q.pop_front() {
                                if let Some(ns) = h_adj.get(&cur) {
                                    for &(to, _) in ns {
                                        if to != center_id && vis.insert(to) { q.push_back(to); }
                                    }
                                }
                            }
                            let mut idm = HashMap::new();
                            let mut atoms = Vec::new();
                            for a in &hyd_copy.atoms {
                                if !vis.contains(&a.id) { continue; }
                                let nid = (atoms.len() + 1) as u32;
                                idm.insert(a.id, nid);
                                let mut c = a.clone();
                                c.id = nid;
                                if a.id == root { c.implicit_h = c.implicit_h.saturating_add(1); }
                                atoms.push(c);
                            }
                            let bonds = hyd_copy.bonds.iter().filter(|b| vis.contains(&b.from) && vis.contains(&b.to)).enumerate().filter_map(|(idx, b)| {
                                Some(mk_bond_pub((idx + 1) as u32, *idm.get(&b.from)?, *idm.get(&b.to)?, b.order, b.stereo))
                            }).collect();
                            if atoms.is_empty() { None } else { Some(mk_raw_pub(format!("quench-alkane-{suf}"), atoms, bonds)) }
                        };
                        if let (Some(al_salt), Some(alk1), Some(alk2)) = (
                            combine_as_salt_pub(&[al_cat, p_copy.clone(), p_copy.clone(), p_copy.clone()], "quench-al-mineral-salt"),
                            extract(roots[0], "1"),
                            extract(roots[1], "2"),
                        ) {
                            let f1 = compute_summary(&alk1).formula;
                            let f2 = compute_summary(&alk2).formula;
                            let alk_name = |f: &str| match f { "C4H10" => "异丁烷".into(), "C2H6" => "乙烷".into(), "CH4" => "甲烷".into(), _ => format!("烷烃 ({f})") };
                            let mut out = vec![mk_prod(al_salt, salt_name.into(), 1, None, Some(format!("强无机酸彻底断裂 Al–H 与两条 Al–C 键生成无机铝盐 {salt_name}")), None)];
                            if f1 == f2 {
                                out.push(mk_prod(alk1, alk_name(&f1), 2, Some(true), Some("两条 Al–C 烷基键质子解断裂释放的烷烃气体".into()), None));
                            } else {
                                out.push(mk_prod(alk1, alk_name(&f1), 1, Some(true), Some("Al–C 键质子解断裂产物".into()), None));
                                out.push(mk_prod(alk2, alk_name(&f2), 1, Some(true), Some("Al–C 键质子解断裂产物".into()), None));
                            }
                            out.push(mk_prod(h2, "氢气".into(), 1, Some(true), Some("Al–H 键质子解剧烈放热析出易燃氢气".into()), None));
                            return Some(out);
                        }
                    }
                }
            }
            if let Some(o) = p_copy.atoms.iter_mut().find(|a| a.id == oh_id) { o.formal_charge = 0; }
            let p_arom = aromatic_id_set_pub(&p_copy);
            let p_adj_local = build_adj(&p_copy);
            let is_phenolic_oh = oh_z == 8
                && p_adj_local.get(&oh_id).map(|xs| {
                    xs.iter().any(|(to, _)| p_arom.contains(to) && p_copy.atoms.iter().any(|a| a.id == *to && a.atomic_num == 6))
                }).unwrap_or(false);
            if let Some(al_salt) = merge_and_bond_pub(&hyd_copy, center_id, &p_copy, oh_id, 1, "quench-orgal-salt") {
                let clean = protic_title.split(['(', '（']).next().unwrap_or(protic_title).trim();
                let c_cnt = hyd_g.atoms.iter().filter(|a| a.atomic_num == 6).count();
                let (p_lbl, notes, spin) = if is_phenolic_oh && center_z == 13 {
                    let lbl = match c_cnt {
                        8 => if clean == "苯酚" { "二异丁基苯氧基铝".to_string() } else { format!("二异丁基{clean}氧基铝") },
                        4 => if clean == "苯酚" { "二乙基苯氧基铝".to_string() } else { format!("二乙基{clean}氧基铝") },
                        2 => if clean == "苯酚" { "二甲基苯氧基铝".to_string() } else { format!("二甲基{clean}氧基铝") },
                        _ => format!("{clean}芳氧基铝"),
                    };
                    let n = format!("切断 Al–H 与芳酚 O–H 生成的 1:1 芳氧基铝 Lewis 酸物种 {lbl}（可作大位阻温和路易斯酸催化剂）");
                    (lbl, n, Some("LewisAcid".to_string()))
                } else {
                    let lbl = if center_z == 13 {
                        match c_cnt { 8 => format!("{clean}二异丁基铝"), 4 => format!("{clean}二乙基铝"), 2 => format!("{clean}二甲基铝"), _ => format!("{clean}淬灭有机铝盐/醇盐") }
                    } else { format!("{clean}淬灭有机硼盐/酯") };
                    let n = format!("切断金属–氢键与 {clean} 质子键生成的 1:1 守恒产物 {lbl}（高危剧烈放热淬灭）");
                    (lbl, n, None)
                };
                return Some(vec![
                    mk_prod(al_salt, p_lbl, 1, None, Some(notes), spin),
                    mk_prod(h2, "氢气".into(), 1, Some(true), Some("剧烈放热析出易燃氢气（NFPA 易燃 4 / 反应性 3）".into()), None),
                ]);
            }
        }
    }

    if let Some(az) = alkali {
        let m_zh = alkali_z_zh_pub(az);
        if !has_al {
            let cat = mk_raw_pub("q-cat".into(), vec![mk_atom_pub(1, az, 1, 0, 0.0, 0.0)], vec![]);
            let salt = combine_as_salt_pub(&[cat, p_copy.clone()], "quench-salt")?;
            let lbl = if oh_z == 8 { classify_oxyanion_salt_name(&p_copy, oh_id, protic_title, m_zh) } else { format!("去质子化{m_zh}盐") };
            return Some(vec![
                mk_prod(salt, lbl, 1, None, Some(format!("{protic_title} 被强氢负离子脱质子生成的盐")), None),
                mk_prod(h2, "氢气".into(), 1, Some(true), Some("剧烈放热析出易燃氢气".into()), None),
            ]);
        }
        if compute_summary(protic_g).formula == "H2O" {
            let lioh = build_full_ion_pair_graph("Li+", "OH-", "quench-lioh")?;
            let aloh3 = build_standard_small_graph("Al(OH)3", "quench-aloh3")?;
            return Some(vec![
                mk_prod(lioh, "氢氧化锂".into(), 1, None, Some("LiAlH₄ 水解产物".into()), None),
                mk_prod(aloh3, "氢氧化铝".into(), 1, None, Some("LiAlH₄ 水解沉淀产物".into()), None),
                mk_prod(h2, "氢气".into(), 4, Some(true), Some("剧烈放热析出 4 equiv 氢气".into()), None),
            ]);
        }
        let li_cat = mk_raw_pub("q-li".into(), vec![mk_atom_pub(1, az, 1, 0, 0.0, 0.0)], vec![]);
        let al_cat = mk_raw_pub("q-al".into(), vec![mk_atom_pub(1, 13, 3, 0, 0.0, 0.0)], vec![]);
        if let (Some(li_s), Some(al_s)) = (
            combine_as_salt_pub(&[li_cat, p_copy.clone()], "quench-lior"),
            combine_as_salt_pub(&[al_cat, p_copy.clone(), p_copy.clone(), p_copy.clone()], "quench-alor3"),
        ) {
            let l_n = if oh_z == 8 { classify_oxyanion_salt_name(&p_copy, oh_id, protic_title, m_zh) } else { format!("{m_zh}盐") };
            let a_n = if oh_z == 8 { classify_oxyanion_salt_name(&p_copy, oh_id, protic_title, "铝") } else { "铝盐".into() };
            return Some(vec![
                mk_prod(li_s, l_n, 1, None, Some("LiAlH₄ 与质子试剂淬灭生成的锂盐".into()), None),
                mk_prod(al_s, a_n, 1, None, Some("LiAlH₄ 与质子试剂淬灭生成的铝盐".into()), None),
                mk_prod(h2, "氢气".into(), 4, Some(true), Some("剧烈放热析出 4 equiv 氢气".into()), None),
            ]);
        }
    }
    let deprot = finalize_and_validate_graph(&p_copy, "quench-deprot")?;
    Some(vec![
        mk_prod(deprot, format!("{protic_title}去质子化产物"), 1, None, Some("强氢负离子淬灭产物".into()), None),
        mk_prod(h2, "氢气".into(), 1, Some(true), Some("剧烈放热析出氢气".into()), None),
    ])
}

pub fn build_inorganic_redox_products(
    ox_g: &ChemGraph,
    red_g: &ChemGraph,
    solvent: Option<&str>,
    has_strong_acid: bool,
    acid_formula: Option<&str>,
) -> Option<Vec<PathwayProductSpecCore>> {
    let ox_f = compute_summary(ox_g).formula;
    let red_f = compute_summary(red_g).formula;
    let red_alk = red_g.atoms.iter().find(|a| is_alkali_z_pub(a.atomic_num)).map(|a| a.atomic_num);
    let m_sym = red_alk.map(|z| element_by_num(z).symbol).unwrap_or("Na");
    let ox_z = count_z_map(ox_g);
    let red_z = count_z_map(red_g);
    let ox_alk = ox_g.atoms.iter().find(|a| is_alkali_z_pub(a.atomic_num)).map(|a| a.atomic_num);
    let ox_m_sym = ox_alk.map(|z| element_by_num(z).symbol);

    let is_perm = ox_z.get(&25) == Some(&1) && ox_z.get(&8) == Some(&4) && ox_g.atoms.len() <= 6;
    let is_cro3 = ox_z.get(&24) == Some(&1) && ox_z.get(&8) == Some(&3) && ox_g.atoms.len() == 4;
    let is_dichrom = ox_z.get(&24) == Some(&2) && ox_z.get(&8) == Some(&7) && ox_m_sym.is_some();
    let py_comp = if ox_z.get(&24) == Some(&1) && ox_z.get(&8) == Some(&3) && ox_z.get(&17) == Some(&1) {
        split_components_pub(ox_g).into_iter().find(|c| !c.atoms.iter().any(|a| a.atomic_num == 24) && c.atoms.iter().any(|a| a.atomic_num == 7))
    } else { None };
    let build_pyhcl = |suf: &str| -> Option<ChemGraph> {
        let py = py_comp.as_ref()?.clone();
        let cl = mk_raw_pub(format!("pcc-cl-{suf}"), vec![mk_atom_pub(1, 17, -1, 0, 0.0, 0.0)], vec![]);
        combine_as_salt_pub(&[py, cl], &format!("py-hcl-{suf}"))
    };
    let is_dibal = red_z.get(&13) == Some(&1) && red_z.get(&6) == Some(&8) && red_z.get(&1) == Some(&19) && red_alk.is_none();
    let is_lah = red_z.get(&13) == Some(&1) && red_z.get(&3) == Some(&1) && red_z.get(&1) == Some(&4);
    let is_bh4 = red_z.get(&5) == Some(&1) && red_z.get(&1) == Some(&4) && red_alk.is_some();
    let is_mh = red_g.atoms.len() == 2 && red_alk.is_some() && red_z.get(&1) == Some(&1);
    let is_perox = red_z.get(&1) == Some(&2) && red_z.get(&8) == Some(&2) && red_g.atoms.len() <= 4;
    let is_so3_salt = red_z.get(&16) == Some(&1) && red_z.get(&8) == Some(&3) && red_alk.is_some();
    let is_aprotic = !matches!(solvent, Some("water" | "protic_alcohol"));

    if py_comp.is_some() && is_aprotic {
        if is_dibal {
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "pcc-dibal-cr")?, "三氧化二铬".into(), 1, None, Some("Cr(VI) 被 DIBAL-H 强还原生成 Cr₂O₃".into()), None),
                mk_prod(build_standard_small_graph("Al2O3", "pcc-dibal-al")?, "氧化铝".into(), 1, Some(true), Some("无水 Al₂O₃".into()), None),
                mk_prod(build_pyhcl("dibal")?, "吡啶盐酸盐".into(), 2, Some(true), Some("Py·HCl 副产物".into()), None),
                mk_prod(build_standard_small_graph("i-C4H10", "pcc-dibal-c410")?, "异丁烷".into(), 3, Some(true), Some("异丁烷气体".into()), None),
                mk_prod(build_standard_small_graph("i-C4H8", "pcc-dibal-c48")?, "异丁烯".into(), 1, Some(true), Some("异丁烯气体".into()), None),
            ]);
        }
        if is_lah {
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "pcc-lah-cr")?, "三氧化二铬".into(), 2, None, Some("Cr(VI) 还原为 Cr₂O₃".into()), None),
                mk_prod(build_full_ion_pair_graph("Li+", "AlO2-", "pcc-lah-lialo2")?, "偏铝酸锂".into(), 3, Some(true), Some("偏铝酸锂".into()), None),
                mk_prod(build_pyhcl("lah")?, "吡啶盐酸盐".into(), 4, Some(true), Some("Py·HCl".into()), None),
                mk_prod(build_standard_small_graph("H2", "pcc-lah-h2")?, "氢气".into(), 6, Some(true), Some("剧烈放热析氢".into()), None),
            ]);
        }
        if is_bh4 {
            let zh = alkali_zh_pub(m_sym);
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "pcc-bh4-cr")?, "三氧化二铬".into(), 2, None, Some("Cr(VI) 还原为 Cr₂O₃".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "BO2-", "pcc-bh4-mbo2")?, format!("偏硼酸{zh}"), 3, Some(true), Some("偏硼酸盐".into()), None),
                mk_prod(build_pyhcl("bh4")?, "吡啶盐酸盐".into(), 4, Some(true), Some("Py·HCl".into()), None),
                mk_prod(build_standard_small_graph("H2", "pcc-bh4-h2")?, "氢气".into(), 6, Some(true), Some("剧烈析氢".into()), None),
            ]);
        }
        if is_mh {
            let zh = alkali_zh_pub(m_sym);
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "pcc-mh-cr")?, "三氧化二铬".into(), 1, None, Some("Cr(VI) 还原为 Cr₂O₃".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "O^2-", "pcc-mh-m2o")?, format!("氧化{zh}"), 3, Some(true), Some("碱金属氧化物".into()), None),
                mk_prod(build_pyhcl("mh")?, "吡啶盐酸盐".into(), 2, Some(true), Some("Py·HCl".into()), None),
                mk_prod(build_standard_small_graph("H2", "pcc-mh-h2")?, "氢气".into(), 3, Some(true), Some("析氢".into()), None),
            ]);
        }
    }
    if is_cro3 && is_aprotic {
        if is_dibal {
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "cro3-dibal-cr")?, "三氧化二铬".into(), 1, None, Some("Cr₂O₃".into()), None),
                mk_prod(build_standard_small_graph("Al2O3", "cro3-dibal-al")?, "氧化铝".into(), 1, Some(true), Some("Al₂O₃".into()), None),
                mk_prod(build_standard_small_graph("i-C4H10", "cro3-dibal-c410")?, "异丁烷".into(), 3, Some(true), Some("异丁烷".into()), None),
                mk_prod(build_standard_small_graph("i-C4H8", "cro3-dibal-c48")?, "异丁烯".into(), 1, Some(true), Some("异丁烯".into()), None),
            ]);
        }
        if is_lah {
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "cro3-lah-cr")?, "三氧化二铬".into(), 2, None, Some("Cr₂O₃".into()), None),
                mk_prod(build_full_ion_pair_graph("Li+", "AlO2-", "cro3-lah-lialo2")?, "偏铝酸锂".into(), 3, Some(true), Some("偏铝酸锂".into()), None),
                mk_prod(build_standard_small_graph("H2", "cro3-lah-h2")?, "氢气".into(), 6, Some(true), Some("析氢".into()), None),
            ]);
        }
        if is_bh4 {
            let zh = alkali_zh_pub(m_sym);
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "cro3-bh4-cr")?, "三氧化二铬".into(), 2, None, Some("Cr₂O₃".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "BO2-", "cro3-bh4-mbo2")?, format!("偏硼酸{zh}"), 3, Some(true), Some("偏硼酸盐".into()), None),
                mk_prod(build_standard_small_graph("H2", "cro3-bh4-h2")?, "氢气".into(), 6, Some(true), Some("析氢".into()), None),
            ]);
        }
        if is_mh {
            let zh = alkali_zh_pub(m_sym);
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "cro3-mh-cr")?, "三氧化二铬".into(), 1, None, Some("Cr₂O₃".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "O^2-", "cro3-mh-m2o")?, format!("氧化{zh}"), 3, Some(true), Some("氧化物".into()), None),
                mk_prod(build_standard_small_graph("H2", "cro3-mh-h2")?, "氢气".into(), 3, Some(true), Some("析氢".into()), None),
            ]);
        }
    }
    if let (true, Some(om), true) = (is_dichrom, ox_m_sym, is_aprotic) {
        let oz = alkali_zh_pub(om);
        if is_dibal {
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "cr2o7-dibal-cr")?, "三氧化二铬".into(), 1, None, Some("Cr₂O₃".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{om}+"), "AlO2-", "cr2o7-dibal-alo2")?, format!("偏铝酸{oz}"), 2, Some(true), Some("偏铝酸盐".into()), None),
                mk_prod(build_standard_small_graph("i-C4H10", "cr2o7-dibal-c410")?, "异丁烷".into(), 3, Some(true), Some("异丁烷".into()), None),
                mk_prod(build_standard_small_graph("i-C4H8", "cr2o7-dibal-c48")?, "异丁烯".into(), 1, Some(true), Some("异丁烯".into()), None),
            ]);
        }
        if is_lah {
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "cr2o7-lah-cr")?, "三氧化二铬".into(), 2, None, Some("Cr₂O₃".into()), None),
                mk_prod(build_full_ion_pair_graph("Li+", "AlO2-", "cr2o7-lah-lialo2")?, "偏铝酸锂".into(), 3, Some(true), Some("偏铝酸锂".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{om}+"), "O^2-", "cr2o7-lah-m2o")?, format!("氧化{oz}"), 2, Some(true), Some("氧化物".into()), None),
                mk_prod(build_standard_small_graph("H2", "cr2o7-lah-h2")?, "氢气".into(), 6, Some(true), Some("析氢".into()), None),
            ]);
        }
        if is_bh4 {
            let rz = alkali_zh_pub(m_sym);
            return Some(vec![
                mk_prod(build_standard_small_graph("Cr2O3", "cr2o7-bh4-cr")?, "三氧化二铬".into(), 2, None, Some("Cr₂O₃".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "BO2-", "cr2o7-bh4-bo2")?, format!("偏硼酸{rz}"), 3, Some(true), Some("偏硼酸盐".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{om}+"), "O^2-", "cr2o7-bh4-m2o")?, format!("氧化{oz}"), 2, Some(true), Some("氧化物".into()), None),
                mk_prod(build_standard_small_graph("H2", "cr2o7-bh4-h2")?, "氢气".into(), 6, Some(true), Some("析氢".into()), None),
            ]);
        }
    }
    if let (true, Some(om)) = (is_perm, ox_m_sym) {
        let oz = alkali_zh_pub(om);
        if is_bh4 && is_aprotic {
            let rz = alkali_zh_pub(m_sym);
            return Some(vec![
                mk_prod(build_standard_small_graph("MnO2", "kmno4-bh4-mno2")?, "二氧化锰".into(), 4, None, Some("MnO₂".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "BO2-", "kmno4-bh4-bo2")?, format!("偏硼酸{rz}"), 3, Some(true), Some("偏硼酸盐".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{om}+"), "O^2-", "kmno4-bh4-m2o")?, format!("氧化{oz}"), 2, Some(true), Some("氧化物".into()), None),
                mk_prod(build_standard_small_graph("H2", "kmno4-bh4-h2")?, "氢气".into(), 6, Some(true), Some("析氢".into()), None),
            ]);
        }
        if is_dibal && is_aprotic {
            return Some(vec![
                mk_prod(build_standard_small_graph("MnO2", "kmno4-dibal-mno2")?, "二氧化锰".into(), 2, None, Some("MnO₂".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{om}+"), "AlO2-", "kmno4-dibal-alo2")?, format!("偏铝酸{oz}"), 2, Some(true), Some("偏铝酸盐".into()), None),
                mk_prod(build_standard_small_graph("i-C4H10", "kmno4-dibal-c410")?, "异丁烷".into(), 3, Some(true), Some("异丁烷".into()), None),
                mk_prod(build_standard_small_graph("i-C4H8", "kmno4-dibal-c48")?, "异丁烯".into(), 1, Some(true), Some("异丁烯".into()), None),
            ]);
        }
        if is_lah && is_aprotic {
            return Some(vec![
                mk_prod(build_standard_small_graph("MnO2", "kmno4-lah-mno2")?, "二氧化锰".into(), 4, None, Some("MnO₂".into()), None),
                mk_prod(build_full_ion_pair_graph("Li+", "AlO2-", "kmno4-lah-lialo2")?, "偏铝酸锂".into(), 3, Some(true), Some("偏铝酸锂".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{om}+"), "O^2-", "kmno4-lah-m2o")?, format!("氧化{oz}"), 2, Some(true), Some("氧化物".into()), None),
                mk_prod(build_standard_small_graph("H2", "kmno4-lah-h2")?, "氢气".into(), 6, Some(true), Some("析氢".into()), None),
            ]);
        }
        if is_so3_salt {
            let rz = alkali_zh_pub(m_sym);
            return Some(vec![
                mk_prod(build_standard_small_graph("MnO2", "kmno4-so3-mno2")?, "二氧化锰".into(), 2, None, Some("MnO₂ 沉淀".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "SO4^2-", "kmno4-so3-so4")?, format!("硫酸{rz}"), 3, Some(true), Some("亚硫酸盐氧化为硫酸盐".into()), None),
                mk_prod(build_full_ion_pair_graph(&format!("{om}+"), "O^2-", "kmno4-so3-m2o")?, format!("氧化{oz}"), 1, Some(true), Some("氧与电荷守恒".into()), None),
            ]);
        }
    }
    if ox_f == "Cl2" && matches!(red_f.as_str(), "BrNa" | "NaBr" | "BrK" | "KBr") {
        let zh = alkali_zh_pub(m_sym);
        return Some(vec![
            mk_prod(build_standard_small_graph("Br2", "redox-br2")?, "单质溴".into(), 1, None, Some("氯气氧化溴离子析出液溴".into()), None),
            mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "Cl-", "redox-mcl")?, format!("氯化{zh}"), 2, Some(true), Some("氯化物盐".into()), None),
        ]);
    }
    if matches!(ox_f.as_str(), "Cl2" | "Br2") && matches!(red_f.as_str(), "IK" | "KI" | "INa" | "NaI") {
        let zh = alkali_zh_pub(m_sym);
        let (an, prefix) = if ox_f == "Cl2" { ("Cl-", "氯化") } else { ("Br-", "溴化") };
        return Some(vec![
            mk_prod(build_standard_small_graph("I2", "redox-i2")?, "单质碘".into(), 1, None, Some("卤素氧化碘离子析出单质碘".into()), None),
            mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), an, "redox-mhal")?, format!("{prefix}{zh}"), 2, Some(true), Some("卤化盐".into()), None),
        ]);
    }
    if matches!(ox_f.as_str(), "I2" | "Br2") && matches!(red_f.as_str(), "O3S2" | "S2O3") {
        let (an, an_zh) = if ox_f == "I2" { ("I-", "碘离子") } else { ("Br-", "溴离子") };
        return Some(vec![
            mk_prod(build_standard_small_graph("S4O6^2-", "redox-s4o6-ion")?, "连四硫酸根".into(), 1, None, Some("硫代硫酸根氧化耦联产物".into()), None),
            mk_prod(build_standard_small_graph(an, "redox-thal-ion")?, an_zh.into(), 2, Some(true), Some("卤素还原副产物".into()), None),
        ]);
    }
    if matches!(ox_f.as_str(), "I2" | "Br2") && matches!(red_f.as_str(), "Na2O3S2" | "K2O3S2") {
        let zh = alkali_zh_pub(m_sym);
        let (an, prefix) = if ox_f == "I2" { ("I-", "碘化") } else { ("Br-", "溴化") };
        return Some(vec![
            mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "S4O6^2-", "redox-s4o6")?, format!("连四硫酸{zh}"), 1, None, Some("硫代硫酸盐氧化耦联产物".into()), None),
            mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), an, "redox-thal")?, format!("{prefix}{zh}"), 2, Some(true), Some("卤素还原副产物".into()), None),
        ]);
    }
    if ox_f == "KMnO4" && matches!(red_f.as_str(), "IK" | "KI" | "INa" | "NaI") {
        let zh = alkali_zh_pub(m_sym);
        return Some(vec![
            mk_prod(build_standard_small_graph("I2", "redox-kmno4-i2")?, "单质碘".into(), 3, None, Some("高锰酸钾氧化碘离子生成单质碘".into()), None),
            mk_prod(build_standard_small_graph("MnO2", "redox-kmno4-mno2")?, "二氧化锰".into(), 2, Some(true), Some("MnO₂".into()), None),
            mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "OH-", "redox-kmno4-moh")?, format!("氢氧化{zh}"), 8, Some(true), Some("水相碱化副产物".into()), None),
        ]);
    }
    if ox_f == "KMnO4" && matches!(red_f.as_str(), "Na2O3S2" | "K2O3S2") {
        let zh = alkali_zh_pub(m_sym);
        return Some(vec![
            mk_prod(build_full_ion_pair_graph(&format!("{m_sym}+"), "SO4^2-", "redox-kmno4-so4")?, format!("硫酸{zh}"), 1, None, Some("硫代硫酸盐氧化至硫酸盐".into()), None),
            mk_prod(build_standard_small_graph("MnO2", "redox-kmno4-mno2-2")?, "二氧化锰".into(), 2, Some(true), Some("MnO₂".into()), None),
        ]);
    }
    if (is_perm || ox_f == "MnO4") && is_perox {
        let o2 = build_standard_small_graph("O2", "redox-h2o2-o2")?;
        let h2o = build_standard_small_graph("H2O", "redox-h2o2-h2o")?;
        if has_strong_acid && acid_formula == Some("H2O4S") {
            if let Some(om) = ox_m_sym {
                let oz = alkali_zh_pub(om);
                return Some(vec![
                    mk_prod(build_full_ion_pair_graph("Mn2+", "SO4^2-", "redox-h2o2-mnso4")?, "硫酸锰".into(), 2, None, Some("强酸性条件下 MnO₄⁻ 完全还原褪色为 Mn²⁺".into()), None),
                    mk_prod(o2, "氧气".into(), 5, Some(true), Some("H₂O₂ 被定量氧化析出氧气".into()), None),
                    mk_prod(build_full_ion_pair_graph(&format!("{om}+"), "SO4^2-", "redox-h2o2-m2so4")?, format!("硫酸{oz}"), 1, Some(true), Some("旁观阳离子与硫酸根盐".into()), None),
                    mk_prod(h2o, "水".into(), 8, Some(true), Some("酸性氧化还原生成水".into()), None),
                ]);
            }
        }
        let mno2 = build_standard_small_graph("MnO2", "redox-h2o2-mno2")?;
        let base_p = if ox_f == "KMnO4" { build_full_ion_pair_graph("K+", "OH-", "redox-h2o2-koh")? } else { build_standard_small_graph("OH-", "redox-h2o2-oh")? };
        return Some(vec![
            mk_prod(o2, "氧气".into(), 3, None, Some("H₂O₂ 被高锰酸根氧化剧烈放出氧气".into()), None),
            mk_prod(mno2, "二氧化锰".into(), 2, Some(true), Some("Mn(VII) 还原产物".into()), None),
            mk_prod(base_p, if ox_f == "KMnO4" { "氢氧化钾" } else { "氢氧根" }.into(), 2, Some(true), Some("水相电荷守恒平衡产物".into()), None),
            mk_prod(h2o, "水".into(), 2, Some(true), Some("氧化还原伴生水分子".into()), None),
        ]);
    }
    None
}

pub fn build_alkene_epoxidation_products(alk_g: &ChemGraph, per_g: &ChemGraph, alk_title: &str, per_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut alk = alk_g.clone();
    let mut per = per_g.clone();
    let a_arom = aromatic_id_set_pub(&alk);
    let a_z: HashMap<u32, u8> = alk.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let bi = alk.bonds.iter().position(|b| b.order == 2 && a_z.get(&b.from) == Some(&6) && a_z.get(&b.to) == Some(&6) && !a_arom.contains(&b.from) && !a_arom.contains(&b.to))?;
    let u_id = alk.bonds[bi].from;
    let v_id = alk.bonds[bi].to;

    let p_adj = build_adj(&per);
    let p_z: HashMap<u32, u8> = per.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let is_acyl_o = |oid: u32| p_adj.get(&oid).map(|xs| xs.iter().any(|(to, _)| p_z.get(to) == Some(&6) && p_adj.get(to).map(|cs| cs.iter().any(|(cto, cord)| *cord == 2 && p_z.get(cto) == Some(&8))).unwrap_or(false))).unwrap_or(false);
    let mut pair = None;
    for b in &per.bonds {
        if b.order != 1 || p_z.get(&b.from) != Some(&8) || p_z.get(&b.to) != Some(&8) { continue; }
        let (a1, a2) = (is_acyl_o(b.from), is_acyl_o(b.to));
        if a1 && !a2 { pair = Some((b.from, b.to)); break; }
        if a2 && !a1 { pair = Some((b.to, b.from)); break; }
    }
    let (inner_o, outer_o) = pair?;
    let h_moved = strip_one_h_pub(&mut per, outer_o);
    let outer_ih = per.atoms.iter().find(|a| a.id == outer_o).map(|a| a.implicit_h).unwrap_or(0);
    if !h_moved && outer_ih == 0 { return None; }
    per.bonds.retain(|b| b.from != outer_o && b.to != outer_o);
    per.atoms.retain(|a| a.id != outer_o);
    if let Some(io) = per.atoms.iter_mut().find(|a| a.id == inner_o) { io.implicit_h = io.implicit_h.saturating_add(1); }
    let acid_bp = finalize_and_validate_graph(&per, "epox-acid")?;

    alk.bonds[bi].order = 1;
    let u_pos = alk.atoms.iter().find(|a| a.id == u_id)?.pos_2d;
    let v_pos = alk.atoms.iter().find(|a| a.id == v_id)?.pos_2d;
    let ox_id = alk.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
    alk.atoms.push(mk_atom_pub(ox_id, 8, 0, 0, (u_pos[0] + v_pos[0]) / 2.0, (u_pos[1] + v_pos[1]) / 2.0 - 36.0));
    let nb = alk.bonds.len() as u32;
    alk.bonds.push(mk_bond_pub(nb + 1, u_id, ox_id, 1, BondStereo::None));
    alk.bonds.push(mk_bond_pub(nb + 2, v_id, ox_id, 1, BondStereo::None));
    let epoxide = finalize_and_validate_graph(&alk, "epoxide")?;
    Some(vec![
        mk_prod(epoxide, "环氧化合物".into(), 1, None, Some(format!("{alk_title} 经 {per_title} 协同蝶形过渡态环氧化生成")), None),
        mk_prod(acid_bp, "羧酸副产物".into(), 1, Some(true), Some(format!("{per_title} 转移活性氧后还原生成的羧酸")), None),
    ])
}

pub fn build_grignard_addition_products(carb_g: &ChemGraph, grig_g: &ChemGraph, carb_title: &str, grig_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut carb = carb_g.clone();
    let mut grig = grig_g.clone();
    let c_adj = build_adj(&carb);
    let c_z: HashMap<u32, u8> = carb.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let c_arom = aromatic_id_set_pub(&carb);
    let mut pick = None;
    for (bi, b) in carb.bonds.iter().enumerate() {
        if b.order != 2 || c_arom.contains(&b.from) || c_arom.contains(&b.to) { continue; }
        let (cid, oid) = match (c_z.get(&b.from), c_z.get(&b.to)) { (Some(6), Some(8)) => (b.from, b.to), (Some(8), Some(6)) => (b.to, b.from), _ => continue };
        let bad = c_adj.get(&cid).map(|xs| xs.iter().any(|(to, _)| *to != oid && matches!(c_z.get(to).copied().unwrap_or(0), 7 | 8 | 17 | 35 | 53))).unwrap_or(false);
        if !bad { pick = Some((bi, cid, oid)); break; }
    }
    let (bi, cid, oid) = pick?;
    let g_z: HashMap<u32, u8> = grig.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let gi = grig.bonds.iter().position(|b| matches!((g_z.get(&b.from), g_z.get(&b.to)), (Some(6), Some(12)) | (Some(12), Some(6))))?;
    let (r_cid, mg_id) = if g_z.get(&grig.bonds[gi].from) == Some(&6) { (grig.bonds[gi].from, grig.bonds[gi].to) } else { (grig.bonds[gi].to, grig.bonds[gi].from) };
    grig.bonds.remove(gi);
    let comps = split_components_pub(&grig);
    let ri = comps.iter().position(|c| c.atoms.iter().any(|a| a.id == r_cid))?;
    let mi = comps.iter().position(|c| c.atoms.iter().any(|a| a.id == mg_id))?;
    if ri == mi { return None; }
    carb.bonds[bi].order = 1;
    let step1 = merge_and_bond_pub(&carb, cid, &comps[ri], r_cid, 1, "grig-step1")?;
    let new_o_id = (carb.atoms.iter().position(|a| a.id == oid)? + 1) as u32;
    let adduct = merge_and_bond_pub(&step1, new_o_id, &comps[mi], mg_id, 1, "grig-adduct")?;
    Some(vec![mk_prod(adduct, "格氏 1,2-加成醇镁盐中间体".into(), 1, None, Some(format!("{grig_title} 对 {carb_title} 羰基碳 1,2-亲核加成生成的醇镁盐（酸水淬灭得相应醇）")), None)])
}

pub fn build_complex_hydride_reduction_products(carb_g: &ChemGraph, hyd_g: &ChemGraph, carb_title: &str, hyd_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let mut carb = carb_g.clone();
    let c_adj = build_adj(&carb);
    let c_z: HashMap<u32, u8> = carb.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let c_arom = aromatic_id_set_pub(&carb);
    let mut pick = None;
    for (bi, b) in carb.bonds.iter().enumerate() {
        if b.order != 2 || c_arom.contains(&b.from) || c_arom.contains(&b.to) { continue; }
        let (cid, oid) = match (c_z.get(&b.from), c_z.get(&b.to)) { (Some(6), Some(8)) => (b.from, b.to), (Some(8), Some(6)) => (b.to, b.from), _ => continue };
        let bad = c_adj.get(&cid).map(|xs| xs.iter().any(|(to, _)| *to != oid && matches!(c_z.get(to).copied().unwrap_or(0), 7 | 8 | 17 | 35 | 53))).unwrap_or(false);
        if !bad { pick = Some((bi, cid, oid)); break; }
    }
    let (bi, cid, oid) = pick?;
    let (cats, ans, neuts) = split_salt_spectators_pub(hyd_g);
    // Bare hydride ion [H-] -> strictly conserved alkoxide R-CH(H)-[O-] (no phantom H+)
    if ans.iter().any(|an| an.atoms.len() == 1 && an.atoms[0].atomic_num == 1 && an.atoms[0].formal_charge == -1)
        || (hyd_g.atoms.len() == 1 && hyd_g.atoms[0].atomic_num == 1 && hyd_g.atoms[0].formal_charge == -1)
    {
        carb.bonds[bi].order = 1;
        if let Some(c) = carb.atoms.iter_mut().find(|a| a.id == cid) { c.implicit_h = c.implicit_h.saturating_add(1); }
        if let Some(o) = carb.atoms.iter_mut().find(|a| a.id == oid) { o.formal_charge = o.formal_charge.saturating_sub(1); }
        let alkoxide = finalize_and_validate_graph(&carb, "hyd-red-alkoxide")?;
        let final_g = if !cats.is_empty() { combine_as_salt_pub(&[cats[0].clone(), alkoxide], "hyd-red-alkoxide-salt")? } else { alkoxide };
        return Some(vec![mk_prod(final_g, "氢负离子 1,2-还原烷氧负离子中间体".into(), 1, None, Some(format!("{hyd_title} 向 {carb_title} 羰基碳转移 H⁻ 生成的守恒烷氧负离子（质子化后得对应醇）")), None)]);
    }
    let mut frag = ans.into_iter().find(|an| an.atoms.iter().any(|a| matches!(a.atomic_num, 5 | 13) && a.formal_charge == -1))
        .or_else(|| neuts.into_iter().find(|nu| nu.atoms.iter().any(|a| matches!(a.atomic_num, 5 | 13) && a.formal_charge == 0)))?;
    let (center_id, center_z) = frag.atoms.iter().find(|a| matches!(a.atomic_num, 5 | 13)).map(|a| (a.id, a.atomic_num))?;
    if !strip_one_h_pub(&mut frag, center_id) { return None; }
    carb.bonds[bi].order = 1;
    if let Some(c) = carb.atoms.iter_mut().find(|a| a.id == cid) { c.implicit_h = c.implicit_h.saturating_add(1); }
    let merged = merge_and_bond_pub(&carb, oid, &frag, center_id, 1, "hyd-red-an")?;
    let final_g = if !cats.is_empty() { combine_as_salt_pub(&[cats[0].clone(), merged], "hyd-red-salt")? } else { merged };
    let lbl = if center_z == 13 { "烷氧铝氢盐" } else { "烷氧硼氢盐" };
    Some(vec![mk_prod(final_g, format!("氢负离子 1,2-还原{lbl}中间体"), 1, None, Some(format!("{hyd_title} 向 {carb_title} 羰基碳转移 H⁻ 生成的守恒{lbl}（水相淬灭即得对应醇）")), None)])
}

fn find_benzene_ring6(g: &ChemGraph, adj: &HashMap<u32, Vec<(u32, u8)>>) -> Option<Vec<u32>> {
    let az: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let c_ids: Vec<u32> = g.atoms.iter().filter(|a| a.atomic_num == 6).map(|a| a.id).collect();
    fn dfs(start: u32, cur: u32, path: &mut Vec<u32>, adj: &HashMap<u32, Vec<(u32, u8)>>, az: &HashMap<u32, u8>) -> Option<Vec<u32>> {
        let nbs = adj.get(&cur)?;
        for &(to, _) in nbs {
            if to == start && path.len() == 6 {
                let mut dbl = 0;
                for i in 0..6 {
                    let (u, v) = (path[i], path[(i + 1) % 6]);
                    if adj.get(&u).and_then(|xs| xs.iter().find(|(x, _)| *x == v)).map(|(_, o)| *o == 2).unwrap_or(false) { dbl += 1; }
                }
                if dbl == 3 { return Some(path.clone()); }
            }
            if path.len() < 6 && !path.contains(&to) && az.get(&to) == Some(&6) {
                path.push(to);
                if let Some(found) = dfs(start, to, path, adj, az) { return Some(found); }
                path.pop();
            }
        }
        None
    }
    for s in c_ids {
        let mut path = vec![s];
        if let Some(r) = dfs(s, s, &mut path, adj, &az) { return Some(r); }
    }
    None
}

fn select_sear_target(g: &ChemGraph, adj: &HashMap<u32, Vec<(u32, u8)>>, ring6: &[u32], allow_meta: bool) -> Option<(u32, &'static str, bool)> {
    let amap: HashMap<u32, &AtomNode> = g.atoms.iter().map(|a| (a.id, a)).collect();
    let rset: HashSet<u32> = ring6.iter().copied().collect();
    let mut edg = Vec::new();
    let mut ewg = Vec::new();
    for (i, &cid) in ring6.iter().enumerate() {
        for &(to, _) in adj.get(&cid).map(Vec::as_slice).unwrap_or(&[]) {
            if rset.contains(&to) { continue; }
            let Some(nb) = amap.get(&to) else { continue; };
            if nb.atomic_num == 1 { continue; }
            let nb_e = adj.get(&nb.id).map(Vec::as_slice).unwrap_or(&[]);
            let dbl_het = nb_e.iter().any(|(xto, xord)| *xto != cid && *xord >= 2 && matches!(amap.get(xto).map(|x| x.atomic_num).unwrap_or(0), 7 | 8));
            if (nb.atomic_num == 6 && !dbl_het && !nb_e.iter().any(|(_, o)| *o == 3)) || (matches!(nb.atomic_num, 7 | 8) && !dbl_het && nb.formal_charge <= 0) {
                edg.push(i);
            } else if dbl_het || nb.atomic_num == 16 || (nb.atomic_num == 7 && nb.formal_charge > 0) {
                ewg.push(i);
            }
        }
    }
    if !allow_meta && !ewg.is_empty() && edg.is_empty() { return None; }
    let mut best: Option<(u32, i32, &'static str)> = None;
    for (i, &cid) in ring6.iter().enumerate() {
        if !has_h_on_atom_pub(g, adj, cid) { continue; }
        let mut score = 0i32;
        let mut lbl = "芳环";
        for &e in &edg {
            let d = ((i + 6 - e) % 6).min((e + 6 - i) % 6);
            if d == 3 { score += 30; lbl = "对位"; }
            else if d == 1 { score += 20; if lbl == "芳环" { lbl = "邻位"; } }
            else if d == 2 { score -= 10; }
        }
        if allow_meta {
            for &e in &ewg {
                let d = ((i + 6 - e) % 6).min((e + 6 - i) % 6);
                if d == 2 { score += 15; if lbl == "芳环" { lbl = "间位"; } }
                else { score -= 10; }
            }
        }
        if best.map(|b| score > b.1).unwrap_or(true) { best = Some((cid, score, lbl)); }
    }
    best.map(|(cid, _, lbl)| (cid, lbl, !ewg.is_empty() && edg.is_empty()))
}

pub fn build_aromatic_sulfonation_products(arene_g: &ChemGraph, arene_title: &str, acid_g: &ChemGraph) -> Option<Vec<PathwayProductSpecCore>> {
    let mut arene = arene_g.clone();
    let adj = build_adj(&arene);
    let ring6 = find_benzene_ring6(&arene, &adj)?;
    let (target_id, pos_lbl, _) = select_sear_target(&arene, &adj, &ring6, false)?;
    let acid = acid_g.clone();
    let a_adj = build_adj(&acid);
    let a_z: HashMap<u32, u8> = acid.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let s_id = acid.atoms.iter().find(|a| a.atomic_num == 16)?.id;
    let oh_id = a_adj.get(&s_id)?.iter().find(|(to, ord)| *ord == 1 && a_z.get(to) == Some(&8) && has_h_on_atom_pub(&acid, &a_adj, *to)).map(|(to, _)| *to)?;
    if !strip_one_h_pub(&mut arene, target_id) { return None; }
    let mut rem: HashSet<u32> = HashSet::new();
    rem.insert(oh_id);
    if let Some(ns) = a_adj.get(&oh_id) {
        for &(to, _) in ns { if a_z.get(&to) == Some(&1) { rem.insert(to); } }
    }
    let so3h = mk_raw_pub(acid.id.clone(), acid.atoms.into_iter().filter(|a| !rem.contains(&a.id)).collect(), acid.bonds.into_iter().filter(|b| !rem.contains(&b.from) && !rem.contains(&b.to)).collect());
    let sulf = merge_and_bond_pub(&arene, target_id, &so3h, s_id, 1, "sear-sulfonation")?;
    let h2o = build_standard_small_graph("H2O", "sear-h2o")?;
    let main_t = if compute_summary(arene_g).formula == "C7H8" {
        if pos_lbl == "对位" { "对甲苯磺酸".into() } else { "邻甲苯磺酸".into() }
    } else { format!("{arene_title}{pos_lbl}磺化产物") };
    Some(vec![
        mk_prod(sulf, main_t, 1, None, Some(format!("SEAr 亲电芳香磺化主产物（{pos_lbl}优先）")), None),
        mk_prod(h2o, "水".into(), 1, Some(true), Some("磺化缩合脱出的副产物水".into()), None),
    ])
}

pub fn build_aromatic_halogenation_products(arene_g: &ChemGraph, arene_title: &str, hal_g: &ChemGraph, cat_title: Option<&str>) -> Option<Vec<PathwayProductSpecCore>> {
    if hal_g.atoms.len() != 2 { return None; }
    let hz = hal_g.atoms[0].atomic_num;
    if !matches!(hz, 17 | 35) || hal_g.atoms[1].atomic_num != hz { return None; }
    let (hsym, hzh) = if hz == 17 { ("Cl", "氯") } else { ("Br", "溴") };
    let mut arene = arene_g.clone();
    let adj = build_adj(&arene);
    let ring6 = find_benzene_ring6(&arene, &adj)?;
    let (target_id, pos_lbl, _) = select_sear_target(&arene, &adj, &ring6, true)?;
    if !strip_one_h_pub(&mut arene, target_id) { return None; }
    let hfrag = mk_raw_pub(format!("sear-hal-{hsym}"), vec![mk_atom_pub(1, hz, 0, 0, 0.0, 0.0)], vec![]);
    let prod = merge_and_bond_pub(&arene, target_id, &hfrag, 1, 1, &format!("sear-hal-{hsym}"))?;
    let hx_key = if hz == 17 { "HCl" } else { "HBr" };
    let hx = build_standard_small_graph(hx_key, &format!("sear-{hx_key}"))?;
    let main_t = if compute_summary(arene_g).formula == "C6H6" { format!("{hzh}苯") } else { format!("{arene_title}{pos_lbl}{hzh}代产物") };
    let cat_note = cat_title.map(|c| format!("（{c} 路易斯酸极化 {hsym}₂）")).unwrap_or_else(|| "（强给电子基活化芳环）".into());
    Some(vec![
        mk_prod(prod, main_t, 1, None, Some(format!("SEAr 亲电芳香{hzh}代主产物{cat_note}")), None),
        mk_prod(hx, if hz == 17 { "氯化氢 (HCl)" } else { "溴化氢 (HBr)" }.into(), 1, Some(true), Some(format!("SEAr 副产物 {hx_key}")), None),
    ])
}

pub fn build_halogen_azide_products(hal_g: &ChemGraph, az_g: &ChemGraph, hal_title: &str, az_title: &str) -> Option<Vec<PathwayProductSpecCore>> {
    let hal_atoms: Vec<&AtomNode> = hal_g.atoms.iter().filter(|a| matches!(a.atomic_num, 17 | 35 | 53)).collect();
    if hal_atoms.len() != 2 || hal_g.atoms.len() != 2 { return None; }
    let (transfer, leaving) = if hal_atoms[0].atomic_num >= hal_atoms[1].atomic_num { (hal_atoms[0], hal_atoms[1]) } else { (hal_atoms[1], hal_atoms[0]) };
    let (cats, ans, neuts) = split_salt_spectators_pub(az_g);
    let mut az_f = ans.into_iter().next().or_else(|| neuts.into_iter().next())?;
    let az_adj = build_adj(&az_f);
    let n_ids: Vec<u32> = az_f.atoms.iter().filter(|a| a.atomic_num == 7).map(|a| a.id).collect();
    if n_ids.len() != 3 { return None; }
    let term_ns: Vec<u32> = n_ids.iter().copied().filter(|id| az_adj.get(id).map(Vec::len).unwrap_or(0) == 1).collect();
    let attack_id = term_ns.iter().copied().find(|id| az_f.atoms.iter().any(|a| a.id == *id && a.formal_charge < 0)).or_else(|| term_ns.first().copied())?;
    let central_id = n_ids.iter().copied().find(|id| *id != attack_id && az_adj.get(id).map(Vec::len).unwrap_or(0) == 2)?;
    let distal_id = n_ids.iter().copied().find(|id| *id != attack_id && *id != central_id)?;
    for a in &mut az_f.atoms {
        if a.id == attack_id { a.formal_charge = 0; a.lone_pairs = 1; a.implicit_h = 0; }
        else if a.id == central_id { a.formal_charge = 1; a.lone_pairs = 0; a.implicit_h = 0; }
        else if a.id == distal_id { a.formal_charge = -1; a.lone_pairs = 2; a.implicit_h = 0; }
    }
    for b in &mut az_f.bonds {
        if b.from == attack_id || b.to == attack_id || b.from == distal_id || b.to == distal_id { b.order = 2; }
    }
    let t_frag = mk_raw_pub("t-hal".into(), vec![mk_atom_pub(1, transfer.atomic_num, 0, 0, 0.0, 0.0)], vec![]);
    let xn3 = merge_and_bond_pub(&az_f, attack_id, &t_frag, 1, 1, "hassner-xn3")?;
    let l_frag = mk_raw_pub("l-hal".into(), vec![mk_atom_pub(1, leaving.atomic_num, -1, 0, 0.0, 0.0)], vec![]);
    let salt = if !cats.is_empty() { combine_as_salt_pub(&[cats[0].clone(), l_frag], "hassner-mx")? } else { finalize_and_validate_graph(&l_frag, "hassner-x")? };
    let h_name = match transfer.atomic_num { 17 => "氯化叠氮", 53 => "碘化叠氮", _ => "溴化叠氮" };
    let cat_zh = match cats.first().and_then(|c| c.atoms.first()).map(|a| a.atomic_num).unwrap_or(0) { 19 => "钾", 3 => "锂", _ => "钠" };
    let lv_zh = match leaving.atomic_num { 17 => "氯化", 53 => "碘化", _ => "溴化" };
    let salt_t = if !cats.is_empty() { format!("{lv_zh}{cat_zh}") } else { "卤化氢/卤离子".into() };
    Some(vec![
        mk_prod(xn3, h_name.into(), 1, None, Some(format!("{hal_title} 与 {az_title} 原位亲核卤代生成的高张力{h_name}（严禁分离浓缩）")), Some("极易爆 · 仅限原位".into())),
        mk_prod(salt, salt_t.clone(), 1, Some(true), Some(format!("伴生 {salt_t} 沉淀推动平衡右移")), None),
    ])
}

pub fn build_thermal_decarboxylation_products(acid_g: &ChemGraph, acid_title: &str) -> Option<(Vec<PathwayProductSpecCore>, String)> {
    let mut work = acid_g.clone();
    let adj = build_adj(&work);
    let az: HashMap<u32, u8> = work.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let aq: HashMap<u32, i8> = work.atoms.iter().map(|a| (a.id, a.formal_charge)).collect();
    let find_cooh = |cid: u32| -> Option<(u32, u32, u32)> {
        if az.get(&cid) != Some(&6) { return None; }
        let nbs = adj.get(&cid)?;
        let dbl_o = nbs.iter().find(|(to, o)| *o == 2 && az.get(to) == Some(&8)).map(|(to, _)| *to)?;
        let oh_o = nbs.iter().find(|(to, o)| {
            *o == 1 && *to != dbl_o && az.get(to) == Some(&8) && aq.get(to) == Some(&0)
                && adj.get(to).map(|oe| oe.iter().filter(|(x, _)| az.get(x) != Some(&1)).count() == 1).unwrap_or(false)
                && has_h_on_atom_pub(&work, &adj, *to)
        }).map(|(to, _)| *to)?;
        Some((cid, dbl_o, oh_o))
    };
    let is_co = |cid: u32| az.get(&cid) == Some(&6) && adj.get(&cid).map(|ns| ns.iter().any(|(to, o)| *o == 2 && az.get(to) == Some(&8))).unwrap_or(false);
    let mut picked = None;
    for a in &work.atoms {
        if a.atomic_num != 6 || a.formal_charge != 0 { continue; }
        let nbs = adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
        if nbs.iter().any(|(_, o)| *o != 1) { continue; }
        let mut coohs = Vec::new();
        let mut other_co = 0usize;
        for &(to, _) in nbs {
            if let Some(info) = find_cooh(to) { coohs.push(info); }
            else if is_co(to) { other_co += 1; }
        }
        if coohs.len() >= 2 { picked = Some((a.id, coohs[coohs.len() - 1], "malonic")); break; }
        if !coohs.is_empty() && other_co >= 1 { picked = Some((a.id, coohs[0], "beta_keto")); break; }
    }
    let (alpha_id, (lc, ldo, loho), kind) = picked?;
    let mut rem: HashSet<u32> = [lc, ldo, loho].into_iter().collect();
    if let Some(ns) = adj.get(&loho) { for &(to, _) in ns { if az.get(&to) == Some(&1) { rem.insert(to); } } }
    if let Some(a) = work.atoms.iter_mut().find(|a| a.id == alpha_id) { a.implicit_h = a.implicit_h.saturating_add(1); }
    work.atoms.retain(|a| !rem.contains(&a.id));
    work.bonds.retain(|b| !rem.contains(&b.from) && !rem.contains(&b.to));
    let main_g = finalize_and_validate_graph(&work, "decarb-main")?;
    let co2 = build_standard_small_graph("CO2", "decarb-co2")?;
    let f = compute_summary(&main_g).formula;
    let main_t = match f.as_str() { "C2H4O2" => "乙酸".into(), "C3H6O" => "丙酮".into(), _ => format!("{acid_title}脱羧产物") };
    Some((vec![
        mk_prod(main_g, main_t, 1, None, Some(format!("{acid_title} 经六元环协同过渡态热脱羧生成的主产物")), None),
        mk_prod(co2, "二氧化碳".into(), 1, Some(true), Some("热脱羧定量逸出的 CO₂(g)（熵增驱动反应不可逆右移）".into()), None),
    ], kind.to_string()))
}
