//! Pure-Rust general organic graph rewriters for `inorganic_general.rs`
//! (Sections 2, 2b, and 3 of legacy `src/kernel/inorganicGeneralRules.ts`):
//! - Catalytic hydrogenation (`C≡C` / `C=C` / `C=O` / arene + `H2` over `Pd/Pt/Ni`)
//! - Phenol tribromination, alkyne addition, alkene hydration, arene mixed-acid nitration
//! - Haloalkane alcoholic-base E2 elimination, alcohol acid dehydration
//! - Cu/Ag alcohol catalytic oxidation, aldehyde oxidation
//! - Ester acid hydrolysis, alkane radical halogenation, general organic combustion
//! - Ester base-catalyzed saponification
//!
//! Zero `.unwrap()` in production paths.

use std::collections::{HashMap, HashSet, VecDeque};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::reaction_pipeline::inorganic_general::{
    build_balanced_rule_result, g_co2, g_h2o, g_hx, g_metal_halide, g_n2, g_so2, g_x2, mk_graph,
    AtomInit, BondInit, RuleBuildParams, RuleConditionsInput, RuleDeductionOutputCore,
    RuleNodeInput, RuleProductCore,
};
use crate::reaction_pipeline::kinetics_bep::estimate_kinetic_barrier_bep_core;
use crate::thermo_group::{estimate_reaction_delta_g_local, WeightedGraphInput};

fn aromatic_bond_id_set(g: &ChemGraph) -> HashSet<u32> {
    let topo = crate::topology::MolTopology::from_graph(g);
    let arom = crate::rings::perceive_rings_and_aromaticity(g, &topo);
    let mut set = HashSet::new();
    for (bi, b) in g.bonds.iter().enumerate() {
        if b.order == 4 || arom.bond_is_aromatic.get(bi).copied().unwrap_or(false) {
            set.insert(b.id);
        }
    }
    set
}

fn find_aromatic_ring_bonds(g: &ChemGraph) -> Vec<BondEdge> {
    let amap: HashMap<u32, &AtomNode> = g.atoms.iter().map(|a| (a.id, a)).collect();
    let arom_ids = aromatic_bond_id_set(g);
    let flagged: Vec<BondEdge> = g
        .bonds
        .iter()
        .filter(|b| {
            (arom_ids.contains(&b.id) || b.order == 4)
                && amap.get(&b.from).map(|a| a.atomic_num == 6).unwrap_or(false)
                && amap.get(&b.to).map(|a| a.atomic_num == 6).unwrap_or(false)
        })
        .cloned()
        .collect();
    if flagged.len() >= 6 {
        return flagged;
    }
    let c_bonds: Vec<BondEdge> = g
        .bonds
        .iter()
        .filter(|b| {
            amap.get(&b.from).map(|a| a.atomic_num == 6).unwrap_or(false)
                && amap.get(&b.to).map(|a| a.atomic_num == 6).unwrap_or(false)
        })
        .cloned()
        .collect();
    let dbl_c = c_bonds.iter().filter(|b| b.order == 2).count();
    let c_cnt = g.atoms.iter().filter(|a| a.atomic_num == 6).count();
    if c_bonds.len() >= 6 && dbl_c == 3 && c_cnt >= 6 {
        let mut deg: HashMap<u32, usize> = HashMap::new();
        for b in &c_bonds {
            *deg.entry(b.from).or_insert(0) += 1;
            *deg.entry(b.to).or_insert(0) += 1;
        }
        let ring_c: HashSet<u32> = deg
            .into_iter()
            .filter(|&(_, d)| d >= 2)
            .map(|(id, _)| id)
            .collect();
        let ring_bonds: Vec<BondEdge> = c_bonds
            .into_iter()
            .filter(|b| ring_c.contains(&b.from) && ring_c.contains(&b.to))
            .collect();
        if ring_c.len() >= 6 && ring_bonds.iter().filter(|b| b.order == 2).count() == 3 {
            return ring_bonds;
        }
    }
    Vec::new()
}

fn finalize_modified_graph(mut g: ChemGraph) -> ChemGraph {
    for a in &mut g.atoms {
        a.pos_3d = None;
    }
    refresh_l1_overlays(&mut g);
    g
}

fn max_atom_id(g: &ChemGraph) -> u32 {
    g.atoms.iter().map(|a| a.id).max().unwrap_or(10).max(10)
}

fn max_bond_id(g: &ChemGraph) -> u32 {
    g.bonds.iter().map(|b| b.id).max().unwrap_or(10).max(10)
}

fn push_atom(g: &mut ChemGraph, id: u32, z: u8, fc: i8, lp: u8, ih: u8, x: f64, y: f64) {
    g.atoms.push(AtomNode {
        id,
        atomic_num: z,
        formal_charge: fc,
        lone_pairs: lp,
        radical_electrons: 0,
        implicit_h: ih,
        pos_2d: [x, y],
        pos_3d: None,
        isotope: None,
        r_group_label: None,
        superatom_label: None,
        explicit_zero_h: None,
    });
}

fn push_bond(g: &mut ChemGraph, id: u32, from: u32, to: u32, order: u8) {
    g.bonds.push(BondEdge {
        id,
        from,
        to,
        order,
        stereo: BondStereo::None,
    });
}

fn adj_of(g: &ChemGraph) -> HashMap<u32, Vec<(u32, u8, u32, bool)>> {
    let arom_ids = aromatic_bond_id_set(g);
    let mut adj: HashMap<u32, Vec<(u32, u8, u32, bool)>> = HashMap::new();
    for a in &g.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &g.bonds {
        let is_a = arom_ids.contains(&b.id) || b.order == 4;
        adj.entry(b.from).or_default().push((b.to, b.order, b.id, is_a));
        adj.entry(b.to).or_default().push((b.from, b.order, b.id, is_a));
    }
    adj
}

fn atom_pos(g: &ChemGraph, id: u32) -> [f64; 2] {
    g.atoms
        .iter()
        .find(|a| a.id == id)
        .map(|a| a.pos_2d)
        .unwrap_or([0.0, 0.0])
}

fn prod_item(title: String, graph: ChemGraph, spin: Option<&str>) -> RuleProductCore {
    RuleProductCore {
        title,
        graph,
        notes: None,
        spin_label: spin.map(str::to_string),
    }
}

pub(crate) fn deduce_organic_general_rules_core<'a>(
    nodes: &'a [RuleNodeInput],
    cond: &RuleConditionsInput,
    by_formula: &HashMap<String, &'a RuleNodeInput>,
    formula_of: impl Fn(&RuleNodeInput) -> String,
) -> Option<RuleDeductionOutputCore> {
    let get = |fs: &[&str]| -> Option<&'a RuleNodeInput> {
        fs.iter().find_map(|f| by_formula.get(*f).copied())
    };
    let h2o = get(&["H2O"]);
    let h2so4 = get(&["H2O4S"]).or_else(|| {
        nodes.iter().find(|n| {
            (n.graph.atoms.len() == 1 && n.graph.atoms[0].atomic_num == 1 && n.graph.atoms[0].formal_charge == 1)
                || (n.graph.atoms.len() == 1 && n.graph.atoms[0].atomic_num == 8 && n.graph.atoms[0].formal_charge == 1 && n.graph.atoms[0].implicit_h >= 3)
        })
    });
    let hno3 = get(&["HNO3"]);
    let naoh = get(&["HNaO"]);
    let koh = get(&["HKO"]);
    let h2_node = get(&["H2"]);
    let o2_node = get(&["O2"]);

    // === 2. Catalytic hydrogenation: alkene/alkyne/carbonyl/arene + H2 (Pd/Pt/Ni) ===
    let cat_metal = nodes.iter().find(|n| {
        let f = formula_of(n);
        matches!(f.as_str(), "Pd" | "Pt" | "Ni")
    });
    if let (Some(h2n), Some(catm)) = (h2_node, cat_metal) {
        if nodes.len() == 3 {
            if let Some(sub) = nodes.iter().find(|n| n.id != h2n.id && n.id != catm.id) {
                if sub.graph.atoms.iter().any(|a| a.atomic_num == 6) {
                    let mut g = sub.graph.clone();
                    let amap_z: HashMap<u32, u8> =
                        g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
                    let arom_bonds = find_aromatic_ring_bonds(&g);
                    let arom_bond_ids: HashSet<u32> = arom_bonds.iter().map(|b| b.id).collect();
                    let target_idx = g
                        .bonds
                        .iter()
                        .position(|b| {
                            !arom_bond_ids.contains(&b.id)
                                && b.order == 3
                                && amap_z.get(&b.from) == Some(&6)
                                && amap_z.get(&b.to) == Some(&6)
                        })
                        .or_else(|| {
                            g.bonds.iter().position(|b| {
                                !arom_bond_ids.contains(&b.id)
                                    && b.order == 2
                                    && amap_z.get(&b.from) == Some(&6)
                                    && amap_z.get(&b.to) == Some(&6)
                            })
                        })
                        .or_else(|| {
                            g.bonds.iter().position(|b| {
                                !arom_bond_ids.contains(&b.id)
                                    && b.order == 2
                                    && matches!(
                                        (amap_z.get(&b.from), amap_z.get(&b.to)),
                                        (Some(6), Some(8)) | (Some(8), Some(6))
                                    )
                            })
                        });
                    if let Some(ti) = target_idx {
                        let orig_order = g.bonds[ti].order;
                        let drop_order: u8 = if orig_order == 3 { 2 } else { 1 };
                        let (bfrom, bto) = (g.bonds[ti].from, g.bonds[ti].to);
                        g.bonds[ti].order = 1;
                        for a in &mut g.atoms {
                            if a.id == bfrom || a.id == bto {
                                a.implicit_h = a.implicit_h.saturating_add(drop_order);
                            }
                        }
                        let prod_g = finalize_modified_graph(g);
                        let pf = compute_summary(&prod_g).formula;
                        return build_balanced_rule_result(RuleBuildParams {
                            reactant_nodes: vec![sub, h2n],
                            catalyst_nodes: vec![catm],
                            products: vec![prod_item(format!("催化加氢产物 ({pf})"), prod_g, None)],
                            explicit_coeffs: None,
                            title: format!(
                                "多相催化加氢（{} + H₂ —[{}]→ {pf}）",
                                sub.title, catm.title
                            ),
                            summary: format!(
                                "在 {} 金属表面 H₂ 解离吸附，向不饱和键发生顺式催化加氢还原。",
                                catm.title
                            ),
                            step_label: format!("{} 催化加氢", catm.title),
                            reagents_text: format!("H₂ / {}", catm.title),
                            reaction_class: "catalytic_hydrogenation".into(),
                            delta_g_kj_mol: Some(-120.0),
                            delta_g_dagger_kj_mol: None,
                            half_life_label: None,
                            half_life_seconds: None,
                            kinetics_summary: None,
                            barrier_source: None,
                            confidence_tier: "high".into(),
                            safety_warning: None,
                        });
                    }
                    if arom_bonds.len() >= 6 && cond.temp_k >= 400.0 {
                        let mut arom_c_ids = HashSet::new();
                        for b in &mut g.bonds {
                            if arom_bond_ids.contains(&b.id) {
                                b.order = 1;
                                arom_c_ids.insert(b.from);
                                arom_c_ids.insert(b.to);
                            }
                        }
                        for a in &mut g.atoms {
                            if arom_c_ids.contains(&a.id) {
                                a.implicit_h = a.implicit_h.saturating_add(1);
                            }
                        }
                        let prod_g = finalize_modified_graph(g);
                        let pf = compute_summary(&prod_g).formula;
                        return build_balanced_rule_result(RuleBuildParams {
                            reactant_nodes: vec![sub, h2n],
                            catalyst_nodes: vec![catm],
                            products: vec![prod_item(
                                format!("芳环完全加氢产物 ({pf})"),
                                prod_g,
                                None,
                            )],
                            explicit_coeffs: None,
                            title: format!(
                                "芳环催化加氢（{} + 3 H₂ —[{}, Δ]→ {pf}）",
                                sub.title, catm.title
                            ),
                            summary: format!(
                                "在 {} 催化与加热条件下，芳环发生完全催化加氢生成饱和环烷烃。",
                                catm.title
                            ),
                            step_label: format!("{} 芳环加氢", catm.title),
                            reagents_text: format!("H₂ / {} · 加热", catm.title),
                            reaction_class: "catalytic_hydrogenation".into(),
                            delta_g_kj_mol: Some(-206.0),
                            delta_g_dagger_kj_mol: None,
                            half_life_label: None,
                            half_life_seconds: None,
                            kinetics_summary: None,
                            barrier_source: None,
                            confidence_tier: "high".into(),
                            safety_warning: None,
                        });
                    }
                }
            }
        }
    }

    // === 2b. General organic graph rewriters ===
    let org_excluded = [
        "C", "CO2", "CO", "CH2O3", "CNa2O3", "CHNaO3", "CCaO3", "CK2O3", "CH5NO3",
    ];
    if let Some(org_node) = nodes.iter().find(|n| {
        n.graph.atoms.iter().any(|a| a.atomic_num == 6)
            && !org_excluded.contains(&formula_of(n).as_str())
    }) {
        let org_f = formula_of(org_node);
        // (a0) Phenol + Br2 water -> 2,4,6-tribromophenol + 3 HBr
        if org_f == "C6H6O"
            && nodes.len() == 2
            && (cond.solvent.is_empty() || cond.solvent == "water" || cond.solvent == "neat")
        {
            if let Some(br2_n) = get(&["Br2"]) {
                let g_tri_br = mk_graph(
                    "gr-tribromophenol",
                    &[
                        AtomInit::new(1, 6, 0.0, -44.0),
                        AtomInit::new(2, 6, 38.0, -22.0),
                        AtomInit::new(3, 6, 38.0, 22.0).ih(1),
                        AtomInit::new(4, 6, 0.0, 44.0),
                        AtomInit::new(5, 6, -38.0, 22.0).ih(1),
                        AtomInit::new(6, 6, -38.0, -22.0),
                        AtomInit::new(7, 8, 0.0, -88.0).ih(1).lp(2),
                        AtomInit::new(8, 35, 76.0, -44.0).lp(3),
                        AtomInit::new(9, 35, 0.0, 88.0).lp(3),
                        AtomInit::new(10, 35, -76.0, -44.0).lp(3),
                    ],
                    &[
                        BondInit::new(1, 2, 4),
                        BondInit::new(2, 3, 4),
                        BondInit::new(3, 4, 4),
                        BondInit::new(4, 5, 4),
                        BondInit::new(5, 6, 4),
                        BondInit::new(6, 1, 4),
                        BondInit::new(1, 7, 1),
                        BondInit::new(2, 8, 1),
                        BondInit::new(4, 9, 1),
                        BondInit::new(6, 10, 1),
                    ],
                );
                return build_balanced_rule_result(RuleBuildParams {
                    reactant_nodes: vec![org_node, br2_n],
                    catalyst_nodes: vec![],
                    products: vec![
                        prod_item("2,4,6-三溴苯酚 (白色沉淀)".into(), g_tri_br, None),
                        prod_item("溴化氢 (HBr)".into(), g_hx(35), Some("副产物")),
                    ],
                    explicit_coeffs: None,
                    title: "苯酚与浓溴水取代（C₆H₅OH + 3 Br₂ → 2,4,6-三溴苯酚↓ + 3 HBr）".into(),
                    summary: "酚羟基强烈活化苯环邻、对位，无需催化剂即可与溴水迅速生成白色 2,4,6-三溴苯酚沉淀。".into(),
                    step_label: "芳环三溴代".into(),
                    reagents_text: "浓溴水".into(),
                    reaction_class: "organic_sear".into(),
                    delta_g_kj_mol: Some(-145.0),
                    delta_g_dagger_kj_mol: None,
                    half_life_label: None,
                    half_life_seconds: None,
                    kinetics_summary: None,
                    barrier_source: None,
                    confidence_tier: "high".into(),
                    safety_warning: None,
                });
            }
        }

        let org_g = &org_node.graph;
        let org_z: HashMap<u32, u8> = org_g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
        let org_ih: HashMap<u32, u8> = org_g.atoms.iter().map(|a| (a.id, a.implicit_h)).collect();
        let org_adj = adj_of(org_g);

        // (a) Alkyne electrophilic addition
        if nodes.len() == 2 {
            if let Some(tb) = org_g.bonds.iter().find(|b| {
                b.order == 3
                    && org_z.get(&b.from) == Some(&6)
                    && org_z.get(&b.to) == Some(&6)
            }) {
                if let Some(hal_mol) = get(&["Br2"]).or_else(|| get(&["Cl2"])) {
                    let hal_z: u8 = if formula_of(hal_mol) == "Br2" { 35 } else { 17 };
                    let mut g = org_g.clone();
                    let (a1_id, a2_id) = (tb.from, tb.to);
                    if let Some(b) = g.bonds.iter_mut().find(|x| x.id == tb.id) {
                        b.order = 2;
                    }
                    let base_id = max_atom_id(&g) + 1;
                    let nb = max_bond_id(&g) + 1;
                    let p1 = atom_pos(&g, a1_id);
                    let p2 = atom_pos(&g, a2_id);
                    push_atom(&mut g, base_id, hal_z, 0, 3, 0, p1[0], p1[1] - 42.0);
                    push_atom(&mut g, base_id + 1, hal_z, 0, 3, 0, p2[0], p2[1] + 42.0);
                    push_bond(&mut g, nb, a1_id, base_id, 1);
                    push_bond(&mut g, nb + 1, a2_id, base_id + 1, 1);
                    let prod_g = finalize_modified_graph(g);
                    let pf = compute_summary(&prod_g).formula;
                    return build_balanced_rule_result(RuleBuildParams {
                        reactant_nodes: vec![org_node, hal_mol],
                        catalyst_nodes: vec![],
                        products: vec![prod_item(format!("炔烃加成产物 ({pf})"), prod_g, None)],
                        explicit_coeffs: None,
                        title: format!(
                            "炔烃亲电卤化加成（{} + {} → {pf}）",
                            org_node.title, hal_mol.title
                        ),
                        summary: "三键与卤素发生反式亲电加成生成 1,2-二卤代烯烃（卤素过量可继续加成至四卤代烷）。".into(),
                        step_label: "炔烃亲电加成".into(),
                        reagents_text: format!("{} · 亲电加成", hal_mol.title),
                        reaction_class: "electrophilic_addition".into(),
                        delta_g_kj_mol: Some(-115.0),
                        delta_g_dagger_kj_mol: None,
                        half_life_label: None,
                        half_life_seconds: None,
                        kinetics_summary: None,
                        barrier_source: None,
                        confidence_tier: "high".into(),
                        safety_warning: None,
                    });
                }
                if let Some(hx_mol) = get(&["ClH"]).or_else(|| get(&["BrH"])) {
                    let hal_z: u8 = if formula_of(hx_mol) == "ClH" { 17 } else { 35 };
                    let mut g = org_g.clone();
                    let (a1_id, a2_id) = (tb.from, tb.to);
                    if let Some(b) = g.bonds.iter_mut().find(|x| x.id == tb.id) {
                        b.order = 2;
                    }
                    let h1 = org_ih.get(&a1_id).copied().unwrap_or(0);
                    let h2 = org_ih.get(&a2_id).copied().unwrap_or(0);
                    let (h_target, x_target) = if h1 >= h2 { (a1_id, a2_id) } else { (a2_id, a1_id) };
                    if let Some(a) = g.atoms.iter_mut().find(|x| x.id == h_target) {
                        a.implicit_h = a.implicit_h.saturating_add(1);
                    }
                    let x_id = max_atom_id(&g) + 1;
                    let nb = max_bond_id(&g) + 1;
                    let px = atom_pos(&g, x_target);
                    push_atom(&mut g, x_id, hal_z, 0, 3, 0, px[0], px[1] - 42.0);
                    push_bond(&mut g, nb, x_target, x_id, 1);
                    let prod_g = finalize_modified_graph(g);
                    let pf = compute_summary(&prod_g).formula;
                    return build_balanced_rule_result(RuleBuildParams {
                        reactant_nodes: vec![org_node, hx_mol],
                        catalyst_nodes: vec![],
                        products: vec![prod_item(format!("卤代烯烃 ({pf})"), prod_g, None)],
                        explicit_coeffs: None,
                        title: format!(
                            "炔烃氢卤化加成（{} + {} → {pf}）",
                            org_node.title, hx_mol.title
                        ),
                        summary: "三键与卤化氢遵循马氏规则发生亲电加成生成卤代烯烃。".into(),
                        step_label: "炔烃氢卤化".into(),
                        reagents_text: format!("{} · 亲电加成", hx_mol.title),
                        reaction_class: "electrophilic_addition".into(),
                        delta_g_kj_mol: Some(-92.0),
                        delta_g_dagger_kj_mol: None,
                        half_life_label: None,
                        half_life_seconds: None,
                        kinetics_summary: None,
                        barrier_source: None,
                        confidence_tier: "high".into(),
                        safety_warning: None,
                    });
                }
            }
        }

        // (b) Alkene acid-catalyzed hydration
        if let (Some(w), Some(acid)) = (h2o, h2so4) {
            if nodes.len() == 3 {
                let org_arom_ids = aromatic_bond_id_set(org_g);
                if let Some(ab) = org_g.bonds.iter().find(|b| {
                    !org_arom_ids.contains(&b.id)
                        && b.order == 2
                        && org_z.get(&b.from) == Some(&6)
                        && org_z.get(&b.to) == Some(&6)
                }) {
                    let mut g = org_g.clone();
                    let (a1_id, a2_id) = (ab.from, ab.to);
                    if let Some(b) = g.bonds.iter_mut().find(|x| x.id == ab.id) {
                        b.order = 1;
                    }
                    let h1 = org_ih.get(&a1_id).copied().unwrap_or(0);
                    let h2 = org_ih.get(&a2_id).copied().unwrap_or(0);
                    let (h_target, oh_target) = if h1 >= h2 { (a1_id, a2_id) } else { (a2_id, a1_id) };
                    if let Some(a) = g.atoms.iter_mut().find(|x| x.id == h_target) {
                        a.implicit_h = a.implicit_h.saturating_add(1);
                    }
                    let o_id = max_atom_id(&g) + 1;
                    let nb = max_bond_id(&g) + 1;
                    let po = atom_pos(&g, oh_target);
                    push_atom(&mut g, o_id, 8, 0, 2, 1, po[0], po[1] - 42.0);
                    push_bond(&mut g, nb, oh_target, o_id, 1);
                    let prod_g = finalize_modified_graph(g);
                    let pf = compute_summary(&prod_g).formula;
                    return build_balanced_rule_result(RuleBuildParams {
                        reactant_nodes: vec![org_node, w],
                        catalyst_nodes: vec![acid],
                        products: vec![prod_item(format!("水合醇产物 ({pf})"), prod_g, None)],
                        explicit_coeffs: None,
                        title: format!("烯烃酸催化水合（{} + H₂O —[H⁺]→ {pf}）", org_node.title),
                        summary: "烯烃在酸催化下与水发生马氏亲电水合生成醇。".into(),
                        step_label: "酸催化水合".into(),
                        reagents_text: "H₂O / H₂SO₄".into(),
                        reaction_class: "electrophilic_addition".into(),
                        delta_g_kj_mol: Some(-46.0),
                        delta_g_dagger_kj_mol: None,
                        half_life_label: None,
                        half_life_seconds: None,
                        kinetics_summary: None,
                        barrier_source: None,
                        confidence_tier: "high".into(),
                        safety_warning: None,
                    });
                }
            }
        }

        // (c) Arene mixed-acid nitration
        if let (Some(hn), Some(hs)) = (hno3, h2so4) {
            if nodes.len() == 3 {
                let c_bonds_cnt = org_g
                    .bonds
                    .iter()
                    .filter(|b| org_z.get(&b.from) == Some(&6) && org_z.get(&b.to) == Some(&6))
                    .count();
                let c_dbl_cnt = org_g
                    .bonds
                    .iter()
                    .filter(|b| {
                        b.order == 2
                            && org_z.get(&b.from) == Some(&6)
                            && org_z.get(&b.to) == Some(&6)
                    })
                    .count();
                let is_kekule = c_bonds_cnt >= 6 && c_dbl_cnt >= 3;
                if let Some(arom_c) = org_g.atoms.iter().find(|a| {
                    if a.atomic_num != 6 || a.implicit_h < 1 {
                        return false;
                    }
                    let nbs = org_adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
                    nbs.iter().any(|e| e.3)
                        || (is_kekule
                            && nbs
                                .iter()
                                .any(|e| e.1 == 2 && org_z.get(&e.0) == Some(&6)))
                }) {
                    let mut g = org_g.clone();
                    let cid = arom_c.id;
                    let cp = arom_c.pos_2d;
                    if let Some(a) = g.atoms.iter_mut().find(|x| x.id == cid) {
                        a.implicit_h = a.implicit_h.saturating_sub(1);
                    }
                    let n_id = max_atom_id(&g) + 1;
                    let nb = max_bond_id(&g) + 1;
                    push_atom(&mut g, n_id, 7, 1, 0, 0, cp[0] + 42.0, cp[1]);
                    push_atom(&mut g, n_id + 1, 8, 0, 2, 0, cp[0] + 76.0, cp[1] - 24.0);
                    push_atom(&mut g, n_id + 2, 8, -1, 3, 0, cp[0] + 76.0, cp[1] + 24.0);
                    push_bond(&mut g, nb, cid, n_id, 1);
                    push_bond(&mut g, nb + 1, n_id, n_id + 1, 2);
                    push_bond(&mut g, nb + 2, n_id, n_id + 2, 1);
                    let prod_g = finalize_modified_graph(g);
                    let pf = compute_summary(&prod_g).formula;
                    return build_balanced_rule_result(RuleBuildParams {
                        reactant_nodes: vec![org_node, hn],
                        catalyst_nodes: vec![hs],
                        products: vec![
                            prod_item(format!("硝基芳烃 ({pf})"), prod_g, None),
                            prod_item("水 (H₂O)".into(), g_h2o(), Some("副产物")),
                        ],
                        explicit_coeffs: None,
                        title: format!(
                            "芳烃混酸硝化（{} + HNO₃ —[浓 H₂SO₄]→ {pf} + H₂O）",
                            org_node.title
                        ),
                        summary: "浓硫酸质子化硝酸产生强亲电试剂硝酰阳离子（NO₂⁺），进攻芳环完成亲电取代（SₑAr）。".into(),
                        step_label: "SₑAr 混酸硝化".into(),
                        reagents_text: "HNO₃ / 浓 H₂SO₄".into(),
                        reaction_class: "aromatic_nitration".into(),
                        delta_g_kj_mol: Some(-118.0),
                        delta_g_dagger_kj_mol: None,
                        half_life_label: None,
                        half_life_seconds: None,
                        kinetics_summary: None,
                        barrier_source: None,
                        confidence_tier: "high".into(),
                        safety_warning: None,
                    });
                }
            }
        }

        // (d) Haloalkane alcoholic-base E2 elimination
        if let Some(alk) = naoh.or(koh) {
            if nodes.len() == 2 && cond.solvent == "protic_alcohol" {
                let metal_z: u8 = if naoh.is_some() { 11 } else { 19 };
                if let Some(hal) = org_g
                    .atoms
                    .iter()
                    .find(|a| matches!(a.atomic_num, 17 | 35 | 53))
                {
                    if let Some(&(alpha_id, _, _, _)) = org_adj
                        .get(&hal.id)
                        .and_then(|xs| xs.iter().find(|e| e.1 == 1 && org_z.get(&e.0) == Some(&6)))
                    {
                        if let Some(&(beta_id, _, beta_bid, _)) = org_adj.get(&alpha_id).and_then(|xs| {
                            xs.iter().find(|e| {
                                !e.3
                                    && e.1 == 1
                                    && e.0 != hal.id
                                    && org_z.get(&e.0) == Some(&6)
                                    && org_ih.get(&e.0).copied().unwrap_or(0) >= 1
                            })
                        }) {
                            let mut g = org_g.clone();
                            let hid = hal.id;
                            let hz = hal.atomic_num;
                            g.atoms.retain(|a| a.id != hid);
                            g.bonds.retain(|b| b.from != hid && b.to != hid);
                            if let Some(b) = g.bonds.iter_mut().find(|b| b.id == beta_bid) {
                                b.order = 2;
                            }
                            if let Some(a) = g.atoms.iter_mut().find(|a| a.id == beta_id) {
                                a.implicit_h = a.implicit_h.saturating_sub(1);
                            }
                            let prod_g = finalize_modified_graph(g);
                            let pf = compute_summary(&prod_g).formula;
                            let hsym = match hz {
                                17 => "Cl",
                                35 => "Br",
                                _ => "I",
                            };
                            let msym = if metal_z == 11 { "Na" } else { "K" };
                            return build_balanced_rule_result(RuleBuildParams {
                                reactant_nodes: vec![org_node, alk],
                                catalyst_nodes: vec![],
                                products: vec![
                                    prod_item(format!("消去烯烃 ({pf})"), prod_g, None),
                                    prod_item(format!("{msym}{hsym}"), g_metal_halide(metal_z, 1, hz), None),
                                    prod_item("水 (H₂O)".into(), g_h2o(), Some("副产物")),
                                ],
                                explicit_coeffs: None,
                                title: format!(
                                    "卤代烃醇碱消去（{} + {} —[醇, Δ]→ {pf} + {msym}{hsym} + H₂O）",
                                    org_node.title, alk.title
                                ),
                                summary: "强碱在醇溶剂加热条件下夺取 β-H 与离去卤素协同发生 E2 消去生成烯烃。".into(),
                                step_label: "E2 碱促消去".into(),
                                reagents_text: format!("{} / 醇 · 加热", alk.title),
                                reaction_class: "elimination_e2".into(),
                                delta_g_kj_mol: Some(-54.0),
                                delta_g_dagger_kj_mol: None,
                                half_life_label: None,
                                half_life_seconds: None,
                                kinetics_summary: None,
                                barrier_source: None,
                                confidence_tier: "high".into(),
                                safety_warning: None,
                            });
                        }
                    }
                }
            }
        }

        // (e) Alcohol acid-catalyzed intramolecular dehydration
        if let Some(hs) = h2so4 {
            if nodes.len() == 2 && cond.temp_k >= 420.0 {
                if let Some(oh) = org_g.atoms.iter().find(|a| {
                    a.atomic_num == 8
                        && a.implicit_h == 1
                        && org_adj.get(&a.id).map(Vec::len).unwrap_or(0) == 1
                }) {
                    if let Some(&(alpha_id, _, _, _)) = org_adj.get(&oh.id).and_then(|xs| xs.first()) {
                        if org_z.get(&alpha_id) == Some(&6) {
                            if let Some(&(beta_id, _, beta_bid, _)) =
                                org_adj.get(&alpha_id).and_then(|xs| {
                                    xs.iter().find(|e| {
                                        !e.3
                                            && e.1 == 1
                                            && e.0 != oh.id
                                            && org_z.get(&e.0) == Some(&6)
                                            && org_ih.get(&e.0).copied().unwrap_or(0) >= 1
                                    })
                                })
                            {
                                let mut g = org_g.clone();
                                let oid = oh.id;
                                g.atoms.retain(|a| a.id != oid);
                                g.bonds.retain(|b| b.from != oid && b.to != oid);
                                if let Some(b) = g.bonds.iter_mut().find(|b| b.id == beta_bid) {
                                    b.order = 2;
                                }
                                if let Some(a) = g.atoms.iter_mut().find(|a| a.id == beta_id) {
                                    a.implicit_h = a.implicit_h.saturating_sub(1);
                                }
                                let prod_g = finalize_modified_graph(g);
                                let pf = compute_summary(&prod_g).formula;
                                return build_balanced_rule_result(RuleBuildParams {
                                    reactant_nodes: vec![org_node],
                                    catalyst_nodes: vec![hs],
                                    products: vec![
                                        prod_item(format!("脱水烯烃 ({pf})"), prod_g, None),
                                        prod_item("水 (H₂O)".into(), g_h2o(), Some("副产物")),
                                    ],
                                    explicit_coeffs: None,
                                    title: format!(
                                        "醇酸催化分子内脱水（{} —[浓 H₂SO₄, 170°C]→ {pf} + H₂O）",
                                        org_node.title
                                    ),
                                    summary: "浓硫酸在高温下催化醇羟基质子化离去并脱去 β-H 生成烯烃与水。".into(),
                                    step_label: "醇分子内脱水".into(),
                                    reagents_text: "浓 H₂SO₄ · 170°C".into(),
                                    reaction_class: "elimination_e1".into(),
                                    delta_g_kj_mol: Some(-28.0),
                                    delta_g_dagger_kj_mol: None,
                                    half_life_label: None,
                                    half_life_seconds: None,
                                    kinetics_summary: None,
                                    barrier_source: None,
                                    confidence_tier: "high".into(),
                                    safety_warning: None,
                                });
                            }
                        }
                    }
                }
            }
        }

        // (f) Alcohol Cu/Ag catalytic oxidation & aldehyde oxidation
        let cu_ag_cat = nodes.iter().find(|n| {
            let f = formula_of(n);
            matches!(f.as_str(), "Cu" | "Ag")
        });
        if let (Some(o2n), Some(cat)) = (o2_node, cu_ag_cat) {
            if nodes.len() == 3 {
                if let Some(oh) = org_g.atoms.iter().find(|a| {
                    a.atomic_num == 8
                        && a.implicit_h == 1
                        && org_adj.get(&a.id).map(Vec::len).unwrap_or(0) == 1
                }) {
                    if let Some(&(alpha_id, _, co_bid, _)) =
                        org_adj.get(&oh.id).and_then(|xs| xs.first())
                    {
                        if org_z.get(&alpha_id) == Some(&6)
                            && org_ih.get(&alpha_id).copied().unwrap_or(0) >= 1
                        {
                            let mut g = org_g.clone();
                            let oid = oh.id;
                            if let Some(ca) = g.atoms.iter_mut().find(|a| a.id == alpha_id) {
                                ca.implicit_h = ca.implicit_h.saturating_sub(1);
                            }
                            if let Some(oa) = g.atoms.iter_mut().find(|a| a.id == oid) {
                                oa.implicit_h = 0;
                            }
                            if let Some(b) = g.bonds.iter_mut().find(|b| b.id == co_bid) {
                                b.order = 2;
                            }
                            let prod_g = finalize_modified_graph(g);
                            let pf = compute_summary(&prod_g).formula;
                            return build_balanced_rule_result(RuleBuildParams {
                                reactant_nodes: vec![org_node, o2n],
                                catalyst_nodes: vec![cat],
                                products: vec![
                                    prod_item(format!("氧化羰基产物 ({pf})"), prod_g, None),
                                    prod_item("水 (H₂O)".into(), g_h2o(), Some("副产物")),
                                ],
                                explicit_coeffs: None,
                                title: format!(
                                    "醇催化氧化（2 {} + O₂ —[{}, Δ]→ 2 {pf} + 2 H₂O）",
                                    org_node.title, cat.title
                                ),
                                summary: format!(
                                    "在 {} 催化加热下，醇的羟基氢与 α-C–H 脱氢氧化生成醛/酮与水。",
                                    cat.title
                                ),
                                step_label: format!("{} 催化氧化", cat.title),
                                reagents_text: format!("O₂ / {} · 加热", cat.title),
                                reaction_class: "catalytic_oxidation".into(),
                                delta_g_kj_mol: Some(-185.0),
                                delta_g_dagger_kj_mol: None,
                                half_life_label: None,
                                half_life_seconds: None,
                                kinetics_summary: None,
                                barrier_source: None,
                                confidence_tier: "high".into(),
                                safety_warning: None,
                            });
                        }
                    }
                }
            }
        }
        if let Some(o2n) = o2_node {
            if nodes.len() == 2 && cond.temp_k < 600.0 {
                if let Some(ald_c) = org_g.atoms.iter().find(|a| {
                    if a.atomic_num != 6 || a.implicit_h < 1 {
                        return false;
                    }
                    let nbs = org_adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
                    nbs.iter().any(|e| e.1 == 2 && org_z.get(&e.0) == Some(&8))
                        && !nbs.iter().any(|e| e.1 == 1 && org_z.get(&e.0) == Some(&8))
                }) {
                    let mut g = org_g.clone();
                    let cid = ald_c.id;
                    let cp = ald_c.pos_2d;
                    if let Some(ca) = g.atoms.iter_mut().find(|a| a.id == cid) {
                        ca.implicit_h = ca.implicit_h.saturating_sub(1);
                    }
                    let o_id = max_atom_id(&g) + 1;
                    let nb = max_bond_id(&g) + 1;
                    push_atom(&mut g, o_id, 8, 0, 2, 1, cp[0] + 42.0, cp[1] + 24.0);
                    push_bond(&mut g, nb, cid, o_id, 1);
                    let prod_g = finalize_modified_graph(g);
                    let pf = compute_summary(&prod_g).formula;
                    return build_balanced_rule_result(RuleBuildParams {
                        reactant_nodes: vec![org_node, o2n],
                        catalyst_nodes: vec![],
                        products: vec![prod_item(format!("羧酸产物 ({pf})"), prod_g, None)],
                        explicit_coeffs: None,
                        title: format!("醛催化氧化成羧酸（2 {} + O₂ → 2 {pf}）", org_node.title),
                        summary: "醛基 C–H 键易被氧气氧化插入氧原子转化为对应羧酸。".into(),
                        step_label: "醛氧化成酸".into(),
                        reagents_text: "O₂ · 催化氧化".into(),
                        reaction_class: "catalytic_oxidation".into(),
                        delta_g_kj_mol: Some(-260.0),
                        delta_g_dagger_kj_mol: None,
                        half_life_label: None,
                        half_life_seconds: None,
                        kinetics_summary: None,
                        barrier_source: None,
                        confidence_tier: "high".into(),
                        safety_warning: None,
                    });
                }
            }
        }

        // (g) Ester acid-catalyzed hydrolysis
        if let (Some(w), Some(hs)) = (h2o, h2so4) {
            if nodes.len() == 3 {
                if let Some((cleave_bid, acyl_c_id, alk_o_id)) = find_ester_bond(org_g, &org_z, &org_ih, &org_adj) {
                    let rem_bonds: Vec<BondEdge> =
                        org_g.bonds.iter().filter(|b| b.id != cleave_bid).cloned().collect();
                    let acyl_set = collect_comp(org_g, &rem_bonds, acyl_c_id);
                    let alk_set = collect_comp(org_g, &rem_bonds, alk_o_id);
                    if !acyl_set.contains(&alk_o_id) {
                        let o_new_id = max_atom_id(org_g) + 1;
                        let nb = max_bond_id(org_g) + 1;
                        let acp = atom_pos(org_g, acyl_c_id);
                        let mut acid_atoms: Vec<AtomNode> = org_g
                            .atoms
                            .iter()
                            .filter(|a| acyl_set.contains(&a.id))
                            .cloned()
                            .collect();
                        let mut acid_bonds: Vec<BondEdge> = rem_bonds
                            .iter()
                            .filter(|b| acyl_set.contains(&b.from) && acyl_set.contains(&b.to))
                            .cloned()
                            .collect();
                        acid_atoms.push(AtomNode {
                            id: o_new_id,
                            atomic_num: 8,
                            formal_charge: 0,
                            lone_pairs: 2,
                            radical_electrons: 0,
                            implicit_h: 1,
                            pos_2d: [acp[0] + 42.0, acp[1] + 20.0],
                            pos_3d: None,
                            isotope: None,
                            r_group_label: None,
                            superatom_label: None,
                            explicit_zero_h: None,
                        });
                        acid_bonds.push(BondEdge {
                            id: nb,
                            from: acyl_c_id,
                            to: o_new_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        let acid_g = finalize_modified_graph(ChemGraph {
                            id: "gr-acid-hyd".into(),
                            revision: 1,
                            atoms: acid_atoms,
                            bonds: acid_bonds,
                            ..ChemGraph::default()
                        });
                        let mut alc_atoms: Vec<AtomNode> = org_g
                            .atoms
                            .iter()
                            .filter(|a| alk_set.contains(&a.id))
                            .cloned()
                            .collect();
                        for a in &mut alc_atoms {
                            if a.id == alk_o_id {
                                a.implicit_h = a.implicit_h.saturating_add(1);
                            }
                        }
                        let alc_bonds: Vec<BondEdge> = rem_bonds
                            .iter()
                            .filter(|b| alk_set.contains(&b.from) && alk_set.contains(&b.to))
                            .cloned()
                            .collect();
                        let alc_g = finalize_modified_graph(ChemGraph {
                            id: "gr-alc-hyd".into(),
                            revision: 1,
                            atoms: alc_atoms,
                            bonds: alc_bonds,
                            ..ChemGraph::default()
                        });
                        let af = compute_summary(&acid_g).formula;
                        let lf = compute_summary(&alc_g).formula;
                        return build_balanced_rule_result(RuleBuildParams {
                            reactant_nodes: vec![org_node, w],
                            catalyst_nodes: vec![hs],
                            products: vec![
                                prod_item(format!("羧酸 ({af})"), acid_g, None),
                                prod_item(format!("醇 ({lf})"), alc_g, None),
                            ],
                            explicit_coeffs: None,
                            title: format!("酯酸催化水解（{} + H₂O ⇌ 羧酸 + 醇）", org_node.title),
                            summary: "在稀硫酸催化加热下，酯与水发生可逆水解生成对应羧酸和醇。".into(),
                            step_label: "酯酸催化水解".into(),
                            reagents_text: "H₂O / H₂SO₄ · Δ".into(),
                            reaction_class: "ester_hydrolysis".into(),
                            delta_g_kj_mol: Some(-6.0),
                            delta_g_dagger_kj_mol: None,
                            half_life_label: None,
                            half_life_seconds: None,
                            kinetics_summary: None,
                            barrier_source: None,
                            confidence_tier: "high".into(),
                            safety_warning: None,
                        });
                    }
                }
            }
        }

        // (h) Alkane free-radical halogenation
        if nodes.len() == 2 {
            if let Some(hal_gas) = get(&["Cl2"]).or_else(|| get(&["Br2"])) {
                let org_arom_ids = aromatic_bond_id_set(org_g);
                if org_g.atoms.iter().all(|a| matches!(a.atomic_num, 1 | 6))
                    && org_g.bonds.iter().all(|b| !org_arom_ids.contains(&b.id) && b.order == 1)
                {
                    if let Some(c_target) =
                        org_g.atoms.iter().find(|a| a.atomic_num == 6 && a.implicit_h >= 1)
                    {
                        let hal_z: u8 = if formula_of(hal_gas) == "Cl2" { 17 } else { 35 };
                        let mut g = org_g.clone();
                        let cid = c_target.id;
                        let cp = c_target.pos_2d;
                        if let Some(ca) = g.atoms.iter_mut().find(|a| a.id == cid) {
                            ca.implicit_h = ca.implicit_h.saturating_sub(1);
                        }
                        let x_id = max_atom_id(&g) + 1;
                        let nb = max_bond_id(&g) + 1;
                        push_atom(&mut g, x_id, hal_z, 0, 3, 0, cp[0] + 42.0, cp[1]);
                        push_bond(&mut g, nb, cid, x_id, 1);
                        let prod_g = finalize_modified_graph(g);
                        let pf = compute_summary(&prod_g).formula;
                        let hx_sym = if hal_z == 17 { "HCl" } else { "HBr" };
                        return build_balanced_rule_result(RuleBuildParams {
                            reactant_nodes: vec![org_node, hal_gas],
                            catalyst_nodes: vec![],
                            products: vec![
                                prod_item(format!("一卤代烷 ({pf})"), prod_g, None),
                                prod_item(hx_sym.into(), g_hx(hal_z), None),
                            ],
                            explicit_coeffs: None,
                            title: format!(
                                "烷烃自由基卤代（{} + {} → {pf} + {hx_sym}）",
                                org_node.title, hal_gas.title
                            ),
                            summary: "光照或加热下卤素均裂引发自由基链式取代反应，生成卤代烷与卤化氢。".into(),
                            step_label: "自由基取代".into(),
                            reagents_text: format!("{} · hν / Δ", hal_gas.title),
                            reaction_class: "radical_substitution".into(),
                            delta_g_kj_mol: Some(-102.0),
                            delta_g_dagger_kj_mol: None,
                            half_life_label: None,
                            half_life_seconds: None,
                            kinetics_summary: None,
                            barrier_source: None,
                            confidence_tier: "high".into(),
                            safety_warning: None,
                        });
                    }
                }
            }
        }

        // (i) General organic combustion / complete oxidation
        if let Some(o2n) = o2_node {
            let ox_zs: HashSet<u8> = org_g.atoms.iter().map(|a| a.atomic_num).collect();
            let is_ox_org = ox_zs.contains(&6)
                && ox_zs
                    .iter()
                    .all(|z| matches!(z, 1 | 6 | 7 | 8 | 9 | 16 | 17 | 35 | 53));
            if nodes.len() == 2 && is_ox_org && cond.catalyst.is_empty() {
                let mut ox_prods = vec![prod_item("二氧化碳".into(), g_co2(), None)];
                let h_cnt: u32 = org_g
                    .atoms
                    .iter()
                    .map(|a| {
                        if a.atomic_num == 1 {
                            1u32
                        } else {
                            a.implicit_h as u32
                        }
                    })
                    .sum();
                if h_cnt > 0 {
                    ox_prods.push(prod_item("水 (H₂O)".into(), g_h2o(), Some("产物")));
                }
                if ox_zs.contains(&7) {
                    ox_prods.push(prod_item("氮气 (N₂)".into(), g_n2(), Some("产物")));
                }
                if ox_zs.contains(&16) {
                    ox_prods.push(prod_item("二氧化硫 (SO₂)".into(), g_so2(), Some("产物")));
                }
                for hz in [9u8, 17, 35, 53] {
                    if !ox_zs.contains(&hz) {
                        continue;
                    }
                    let (sym, zh) = match hz {
                        9 => ("F", "氟化氢"),
                        17 => ("Cl", "氯化氢"),
                        35 => ("Br", "溴化氢"),
                        _ => ("I", "碘化氢"),
                    };
                    if h_cnt > 0 {
                        ox_prods.push(prod_item(format!("{zh} (H{sym})"), g_hx(hz), Some("产物")));
                    } else {
                        ox_prods.push(prod_item(format!("{sym}₂"), g_x2(hz), Some("产物")));
                    }
                }
                let p_graphs: Vec<ChemGraph> = ox_prods.iter().map(|p| p.graph.clone()).collect();
                let mut est_dg: Option<f64> = None;
                let mut kin_opt = None;
                if let Some((rc, pc)) =
                    crate::reaction_pipeline::inorganic_general::balance_reaction_exact_i32(
                        &[org_node.graph.clone(), o2n.graph.clone()],
                        &p_graphs,
                    )
                {
                    let r_in = vec![
                        WeightedGraphInput {
                            graph: org_node.graph.clone(),
                            coeff: Some(rc[0] as f64),
                        },
                        WeightedGraphInput {
                            graph: o2n.graph.clone(),
                            coeff: Some(rc[1] as f64),
                        },
                    ];
                    let p_in: Vec<WeightedGraphInput> = ox_prods
                        .iter()
                        .enumerate()
                        .map(|(i, p)| WeightedGraphInput {
                            graph: p.graph.clone(),
                            coeff: Some(pc[i] as f64),
                        })
                        .collect();
                    let dg_res = estimate_reaction_delta_g_local(
                        &r_in,
                        &p_in,
                        cond.temp_k,
                        cond.pressure_bar,
                    );
                    est_dg = dg_res
                        .reliable_delta_g_kj_mol
                        .filter(|d| d.is_finite() && d.abs() <= 2500.0)
                        .or_else(|| Some(((-418.0 * (rc[1] as f64)).clamp(-2400.0, -150.0) * 10.0).round() / 10.0));
                    if let Some(dg) = est_dg {
                        kin_opt = Some(estimate_kinetic_barrier_bep_core(
                            "combustion_alkane",
                            dg,
                            cond.temp_k,
                        ));
                    }
                }
                let p_names: String = ox_prods
                    .iter()
                    .map(|p| {
                        p.title
                            .split(['(', '（'])
                            .next()
                            .unwrap_or(&p.title)
                            .trim()
                            .to_string()
                    })
                    .collect::<Vec<_>>()
                    .join(" + ");
                let conf = match &kin_opt {
                    Some(k) if k.kinetic_verdict != "kinetically_blocked" => "high",
                    _ => "out_of_domain",
                };
                let kin_summary = match &kin_opt {
                    Some(k) => {
                        let v_zh = match k.kinetic_verdict.as_str() {
                            "kinetically_blocked" => "动力学受阻",
                            "needs_heating_or_catalyst" => "需加热/催化剂或点火",
                            "room_temp_feasible" => "室温时间尺度可行",
                            _ => "快速",
                        };
                        format!(
                            "{v_zh}（BEP/Eyring 模型估算：ΔG‡ ≈ {} kJ/mol，半衰期 {}，T={} K）",
                            k.delta_g_dagger_kj_mol, k.half_life_label, cond.temp_k
                        )
                    }
                    None => "ΔG/ΔG‡ 未能估算（热力学/动力学数据缺失），不能判定当前温度下的反应速率".into(),
                };
                let dg_str = est_dg
                    .map(|d| format!("ΔG ≈ {d} kJ/mol；"))
                    .unwrap_or_else(|| "ΔG 未知；".into());
                let kin_tail = match &kin_opt {
                    Some(k) if k.kinetic_verdict == "kinetically_blocked" => format!(
                        "按 BEP/Eyring 模型估算（ΔG‡ ≈ {} kJ/mol，半衰期 {}）：热力学上有利但当前温度下动力学受阻，需要点火、高温或催化。",
                        k.delta_g_dagger_kj_mol, k.half_life_label
                    ),
                    Some(k) => format!(
                        "按 BEP/Eyring 模型估算：ΔG‡ ≈ {} kJ/mol，半衰期 {}（模型估算，非实验实测）。",
                        k.delta_g_dagger_kj_mol, k.half_life_label
                    ),
                    None => "由于缺少可用的热力学/能垒估算，无法判断当前温度下的动力学可行性（应显示 ΔG‡ 未计算）。".into(),
                };
                let summary = format!(
                    "在 {} K、{} bar、{} 条件下，有机底物的 C/H/O/N/S/卤素按完全氧化去向（C→CO₂、H→H₂O、N→N₂、S→SO₂、卤素→HX 或 X₂）被 O₂ 氧化的守恒路径。{dg_str}{kin_tail}",
                    cond.temp_k, cond.pressure_bar, cond.solvent
                );
                return build_balanced_rule_result(RuleBuildParams {
                    reactant_nodes: vec![org_node, o2n],
                    catalyst_nodes: vec![],
                    products: ox_prods,
                    explicit_coeffs: None,
                    title: format!("有机物氧化/燃烧路径（{} + O₂ → {p_names}）", org_node.title),
                    summary,
                    step_label: "氧化 / 燃烧".into(),
                    reagents_text: "点燃".into(),
                    reaction_class: "combustion".into(),
                    delta_g_kj_mol: est_dg,
                    delta_g_dagger_kj_mol: kin_opt.as_ref().map(|k| k.delta_g_dagger_kj_mol),
                    half_life_label: kin_opt.as_ref().map(|k| k.half_life_label.clone()),
                    half_life_seconds: kin_opt.as_ref().and_then(|k| k.half_life_seconds),
                    kinetics_summary: Some(kin_summary),
                    barrier_source: kin_opt.as_ref().map(|_| "BEP-Eyring".to_string()),
                    confidence_tier: conf.into(),
                    safety_warning: None,
                });
            }
        }
    }

    // === 3. Ester base-catalyzed saponification ===
    if let Some(alk) = naoh.or(koh) {
        if nodes.len() == 2 {
            let metal_z: u8 = if naoh.is_some() { 11 } else { 19 };
            if let Some(ester_node) = nodes.iter().find(|n| n.id != alk.id) {
                let eg = &ester_node.graph;
                let e_z: HashMap<u32, u8> = eg.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
                let e_ih: HashMap<u32, u8> = eg.atoms.iter().map(|a| (a.id, a.implicit_h)).collect();
                let e_adj = adj_of(eg);
                if let Some((cleave_bid, acyl_c_id, alk_o_id)) = find_ester_bond(eg, &e_z, &e_ih, &e_adj) {
                    let rem_bonds: Vec<BondEdge> =
                        eg.bonds.iter().filter(|b| b.id != cleave_bid).cloned().collect();
                    let acyl_set = collect_comp(eg, &rem_bonds, acyl_c_id);
                    let alk_set = collect_comp(eg, &rem_bonds, alk_o_id);
                    if !acyl_set.contains(&alk_o_id) {
                        let max_id = max_atom_id(eg);
                        let acp = atom_pos(eg, acyl_c_id);
                        let mut salt_atoms: Vec<AtomNode> = eg
                            .atoms
                            .iter()
                            .filter(|a| acyl_set.contains(&a.id))
                            .cloned()
                            .collect();
                        let o_neg_id = max_id + 1;
                        let m_pos_id = max_id + 2;
                        salt_atoms.push(AtomNode {
                            id: o_neg_id,
                            atomic_num: 8,
                            formal_charge: -1,
                            lone_pairs: 3,
                            radical_electrons: 0,
                            implicit_h: 0,
                            pos_2d: [acp[0] + 44.0, acp[1] + 24.0],
                            pos_3d: None,
                            isotope: None,
                            r_group_label: None,
                            superatom_label: None,
                            explicit_zero_h: None,
                        });
                        salt_atoms.push(AtomNode {
                            id: m_pos_id,
                            atomic_num: metal_z,
                            formal_charge: 1,
                            lone_pairs: 0,
                            radical_electrons: 0,
                            implicit_h: 0,
                            pos_2d: [acp[0] + 92.0, acp[1] + 24.0],
                            pos_3d: None,
                            isotope: None,
                            r_group_label: None,
                            superatom_label: None,
                            explicit_zero_h: None,
                        });
                        let mut salt_bonds: Vec<BondEdge> = rem_bonds
                            .iter()
                            .filter(|b| acyl_set.contains(&b.from) && acyl_set.contains(&b.to))
                            .cloned()
                            .collect();
                        let new_bid = salt_bonds.len() as u32 + 100;
                        salt_bonds.push(BondEdge {
                            id: new_bid,
                            from: acyl_c_id,
                            to: o_neg_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        let salt_g = finalize_modified_graph(ChemGraph {
                            id: "gr-sapon-salt".into(),
                            revision: 1,
                            atoms: salt_atoms,
                            bonds: salt_bonds,
                            ..ChemGraph::default()
                        });
                        let mut alc_atoms: Vec<AtomNode> = eg
                            .atoms
                            .iter()
                            .filter(|a| alk_set.contains(&a.id))
                            .cloned()
                            .collect();
                        for a in &mut alc_atoms {
                            if a.id == alk_o_id {
                                a.implicit_h = a.implicit_h.saturating_add(1);
                            }
                        }
                        let alc_bonds: Vec<BondEdge> = rem_bonds
                            .iter()
                            .filter(|b| alk_set.contains(&b.from) && alk_set.contains(&b.to))
                            .cloned()
                            .collect();
                        let alc_g = finalize_modified_graph(ChemGraph {
                            id: "gr-sapon-alc".into(),
                            revision: 1,
                            atoms: alc_atoms,
                            bonds: alc_bonds,
                            ..ChemGraph::default()
                        });
                        let sf = compute_summary(&salt_g).formula;
                        let lf = compute_summary(&alc_g).formula;
                        return build_balanced_rule_result(RuleBuildParams {
                            reactant_nodes: vec![ester_node, alk],
                            catalyst_nodes: vec![],
                            products: vec![
                                prod_item(format!("羧酸盐 ({sf})"), salt_g, None),
                                prod_item(format!("醇 ({lf})"), alc_g, None),
                            ],
                            explicit_coeffs: None,
                            title: format!(
                                "酯碱催化皂化水解（{} + {} → 羧酸盐 + 醇）",
                                ester_node.title, alk.title
                            ),
                            summary: "HO⁻ 亲核进攻酯羰基经四面体中间体脱去烷氧负离子，随后不可逆酸碱中和生成羧酸盐与醇。".into(),
                            step_label: "酯皂化水解".into(),
                            reagents_text: format!("{} / Δ", alk.title),
                            reaction_class: "acyl_substitution".into(),
                            delta_g_kj_mol: Some(-45.0),
                            delta_g_dagger_kj_mol: None,
                            half_life_label: None,
                            half_life_seconds: None,
                            kinetics_summary: None,
                            barrier_source: None,
                            confidence_tier: "high".into(),
                            safety_warning: None,
                        });
                    }
                }
            }
        }
    }

    None
}

fn find_ester_bond(
    g: &ChemGraph,
    az: &HashMap<u32, u8>,
    aih: &HashMap<u32, u8>,
    adj: &HashMap<u32, Vec<(u32, u8, u32, bool)>>,
) -> Option<(u32, u32, u32)> {
    for a in &g.atoms {
        if a.atomic_num != 6 {
            continue;
        }
        let nbs = adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
        if !nbs.iter().any(|e| e.1 == 2 && az.get(&e.0) == Some(&8)) {
            continue;
        }
        for e in nbs {
            if e.1 != 1 {
                continue;
            }
            if az.get(&e.0) != Some(&8) || aih.get(&e.0).copied().unwrap_or(0) > 0 {
                continue;
            }
            if adj
                .get(&e.0)
                .map(|os| os.iter().any(|oe| oe.0 != a.id && az.get(&oe.0) == Some(&6)))
                .unwrap_or(false)
            {
                return Some((e.2, a.id, e.0));
            }
        }
    }
    None
}

fn collect_comp(g: &ChemGraph, bonds: &[BondEdge], start: u32) -> HashSet<u32> {
    let mut adj: HashMap<u32, Vec<u32>> = HashMap::new();
    for a in &g.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in bonds {
        adj.entry(b.from).or_default().push(b.to);
        adj.entry(b.to).or_default().push(b.from);
    }
    let mut seen = HashSet::new();
    let mut q = VecDeque::new();
    seen.insert(start);
    q.push_back(start);
    while let Some(u) = q.pop_front() {
        if let Some(xs) = adj.get(&u) {
            for &v in xs {
                if seen.insert(v) {
                    q.push_back(v);
                }
            }
        }
    }
    seen
}
