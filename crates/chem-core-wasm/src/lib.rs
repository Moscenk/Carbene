//! WebAssembly (`wasm-bindgen`) bridge exposing `chem-core` to the browser Web Demo and Vite frontend.

use chem_core::{
    apply_curved_arrows, apply_smirks_str, assign_cip_labels, batch_smarts_match,
    canonicalize_tautomer, compute_extended_descriptors, compute_morgan_ecfp4,
    detect_functional_groups, detect_functional_groups_with_ctx, evaluate_18e_rule,
    export_acs_svg, export_cdxml, export_latex_chemfig, find_smarts_matches_with_screen,
    generate_2d_coords, generate_3d_conformer, generate_3d_conformers, parse_cdxml,
    parse_multi_sdf, parse_smarts, parse_smiles, parse_v2000_molfile, parse_v3000_molfile,
    perceive_rings_and_aromaticity, predict_spectroscopy, recompute_stoich_dag,
    refresh_l1_overlays, run_adcr_explore, smarts_match, solve_inorganic_gem, to_canonical_smiles,
    AdcrExploreRequest, CanvasDocument, ChemGraph, Conformer3DReport, CurvedArrowOp,
    EvidencePatch, GemSolveRequest, GraphRxnRequest, GraphSummary, MolScreeningProfile,
    MolTopology, ReactionSession, RingInfo, VbtSaltRequest, estimate_physchem,
    estimate_vbt_salt_thermo, generate_generic_graph_reactions, generate_iupac_name,
    run_reaction_engine_v2, step_reaction_session, EngineReactionRequest,
    analyze_bimolecular_fmo, analyze_delocalized_pi_core, compute_condition_selectivity_map,
    compute_eht_mo_grid, format_mo_grid_as_cube, pack_mo_grid_f32, solve_eht_orbitals,
    solve_reaction_kinetics_ode, ConditionMapRequest, KineticsOdeRequest,
    all_ghs_profiles, classify_mixture_pool, evaluate_ghs_hazards, predict_redox_cell,
    query_ksp_table, query_pka_anchors, query_standard_potentials, synthesize_inorganic_smiles,
    MixtureClassifyRequest,
    analyze_polymer_sru, evaluate_polymer_reaction, expand_polymer_to_oligomer,
    enumerate_constitutional_isomers_batch,
    predict_pka_and_microspecies, recommend_reaction_conditions,
    evaluate_route_green_metrics, build_reaction_sop_card,
    build_route_weighing_plan, WeighingPlanOptions,
    lookup_inorganic_formula_en, translate_iupac_en_to_zh,
    ensure_ion_name_en, ensure_ion_title_zh, has_untranslated_english_residue,
    reaction_pipeline::{
        audit_reaction_conservation, audit_unchanged_reactants_for_candidate_core,
        auto_complete_small_byproducts_core, build_canonical_multiset_key_core,
        calibrate_candidate_confidence_core, check_candidate_excess_atoms_core,
        check_reaction_atom_balance_core, clamp_confidence_score_core, classify_simple_role_core,
        compute_condensed_phase_driving_correction_core,
        deduce_general_inorganic_and_organic_rules_core,
        deduce_single_reactant_thermal_decomp_core, format_gem_equation_integer_core,
        has_invalid_bare_metal_fragment_core, is_multi_salt_metal_coordination_system_core,
        is_organic_carbon_graph_core, is_proton_transfer_graph_rewrite_core,
        map_sandbox_solvent_to_alpb_core, matches_rule_product_canonical_core,
        parse_ksp_precipitation_delta_g_core, solvent_to_reagent_smiles_core,
        validate_ml_candidate_smiles_hard_core, CalibrateConfidenceRequest,
        CondensedDrivingRequest, UnchangedReactantAuditRequest,
        check_edge_conservation_core, check_surface_passivation_core,
        compute_pressure_dg_correction_core, has_hyper_reactive_group_core,
        light_mode_to_default_wavelength_core, normalize_light_mode_core,
        normalize_sandbox_conditions_core, score_multi_pair_label_core,
        try_classic_sandbox_channel_core,
        try_haber_bosch_core, try_lewis_adduct_core,
        try_thiosulfinate_alkaline_cleavage_core, wavelength_to_light_mode_core,
        SandboxChannelRequest, SandboxCondCore,
        build_acyl_substitution_products, build_alkene_addition_products,
        build_alkene_epoxidation_products, build_aromatic_halogenation_products,
        build_aromatic_sulfonation_products, build_carbonyl_addition_products,
        build_carbonyl_reduction_products, build_complex_hydride_reduction_products,
        build_diels_alder_products, build_enhanced_proton_transfer_products,
        build_full_ion_pair_graph, build_grignard_addition_products,
        build_halogen_azide_products, build_hydride_quench_products,
        build_inorganic_halide_hydrolysis_products, build_inorganic_redox_products,
        build_ionic_precipitation_products, build_isocyanate_addition_products,
        build_kinetic_from_barrier_core, build_michael_addition_products,
        build_proton_transfer_products_core, build_selective_alcohol_oxidation_products,
        build_sn2_products, build_standard_small_graph, build_thermal_decarboxylation_products,
        build_vilsmeier_amide_activation_products, check_rearrangement_plausibility_core,
        decompose_residual_byproducts_core, estimate_kinetic_barrier_bep_core,
        evaluate_mixture_reactivity_core, finalize_and_validate_graph,
        has_isocyanate_group, has_transition_metal_coordination_complex,
        inspect_solvent_reagent_conflicts_core, is_inert_unstrained_alkane_graph,
        profile_species_full_core, propose_curved_arrows_core,
        recommend_optimal_solvent_core, solve_positive_stoich_balance,
        try_auto_repair_mild_hallucination_core, validate_closed_shell_graph_valence,
        AutoCompleteByproductsRequest, MixtureEvalRequest, ProfilerNodeInput,
        ProtonTransferRequest, RearrangementPlausibilityRequest, RuleConditionsInput,
        RuleDeductionRequest, RuleNodeInput, SolventConflictRequest,
        SolventRecRequest,
    },
    build_nucleic_from_sequence, build_peptide_from_sequence,
    compute_cft_analysis, CftRequest,
    build_condensed_formula_core, compute_exact_mass_core,
};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct AnalyzeResponse {
    graph: ChemGraph,
    summary: GraphSummary,
}

#[derive(Serialize)]
struct ConformerResponse {
    graph: ChemGraph,
    report: Conformer3DReport,
}

fn to_js_err(msg: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&msg.to_string())
}

#[wasm_bindgen]
pub fn chem_core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[wasm_bindgen]
pub fn analyze_graph_json(graph_json: &str, perceive_h: bool) -> Result<String, JsValue> {
    let mut graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    chem_core::smiles::normalize_covalent_metal_halide(&mut graph);
    if perceive_h {
        graph.perceive_implicit_h_and_lone_pairs();
    }
    let summary = refresh_l1_overlays(&mut graph);
    serde_json::to_string(&AnalyzeResponse { graph, summary }).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn run_curved_arrows_json(reactant_json: &str, arrows_json: &str) -> Result<String, JsValue> {
    let reactant: ChemGraph = serde_json::from_str(reactant_json).map_err(to_js_err)?;
    let arrows: Vec<CurvedArrowOp> = serde_json::from_str(arrows_json).map_err(to_js_err)?;
    let result = apply_curved_arrows(&reactant, &arrows).map_err(to_js_err)?;
    serde_json::to_string(&result).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn recompute_stoich_dag_json(doc_json: &str) -> Result<String, JsValue> {
    let mut doc: CanvasDocument = serde_json::from_str(doc_json).map_err(to_js_err)?;
    recompute_stoich_dag(&mut doc);
    serde_json::to_string(&doc).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn export_acs_svg_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(export_acs_svg(&graph))
}

#[wasm_bindgen]
pub fn export_latex_chemfig_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(export_latex_chemfig(&graph))
}

#[wasm_bindgen]
pub fn parse_molfile_v2000_json(content: &str, id: &str) -> Result<String, JsValue> {
    let (title, graph) = parse_v2000_molfile(content, id).map_err(to_js_err)?;
    serde_json::to_string(&(title, graph)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn parse_sdf_batch_json(content: &str) -> Result<String, JsValue> {
    let rows = parse_multi_sdf(content);
    serde_json::to_string(&rows).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn evaluate_18e_rule_json(graph_json: &str, metal_atom_id: u32) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let report = evaluate_18e_rule(&graph, metal_atom_id);
    serde_json::to_string(&report).map_err(to_js_err)
}

// === 以下为新增 RDKit 级纯 Rust WASM 导出接口（完全向后兼容 v0.4.0）===

#[wasm_bindgen]
pub fn parse_smiles_json(smiles: &str, id: &str, auto_layout_2d: bool) -> Result<String, JsValue> {
    let mut graph = parse_smiles(smiles, id).map_err(to_js_err)?;
    if auto_layout_2d {
        generate_2d_coords(&mut graph);
    }
    let summary = refresh_l1_overlays(&mut graph);
    serde_json::to_string(&AnalyzeResponse { graph, summary }).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn to_canonical_smiles_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(to_canonical_smiles(&graph))
}

#[wasm_bindgen]
pub fn compute_extended_descriptors_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let topo = MolTopology::from_graph(&graph);
    let rings = perceive_rings_and_aromaticity(&graph, &topo);
    let desc = compute_extended_descriptors(&graph, &topo, &rings);
    serde_json::to_string(&desc).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn assign_cip_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let topo = MolTopology::from_graph(&graph);
    let report = assign_cip_labels(&graph, &topo);
    serde_json::to_string(&report).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn compute_ecfp4_tanimoto_json(smiles_a: &str, smiles_b: &str) -> Result<f64, JsValue> {
    let ga = parse_smiles(smiles_a, "a").map_err(to_js_err)?;
    let gb = parse_smiles(smiles_b, "b").map_err(to_js_err)?;
    let ta = MolTopology::from_graph(&ga);
    let tb = MolTopology::from_graph(&gb);
    let ra = perceive_rings_and_aromaticity(&ga, &ta);
    let rb = perceive_rings_and_aromaticity(&gb, &tb);
    let fpa = compute_morgan_ecfp4(&ga, &ta, &ra);
    let fpb = compute_morgan_ecfp4(&gb, &tb, &rb);
    Ok(fpa.tanimoto(&fpb))
}

#[wasm_bindgen]
pub fn smarts_match_json(graph_json: &str, smarts: &str) -> Result<bool, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    smarts_match(&graph, smarts).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn detect_functional_groups_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let hits = detect_functional_groups(&graph);
    serde_json::to_string(&hits).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn canonicalize_tautomer_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let res = canonicalize_tautomer(&graph, 32);
    serde_json::to_string(&res).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn generate_3d_conformer_json(graph_json: &str, max_iters: usize) -> Result<String, JsValue> {
    let mut graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let report = generate_3d_conformer(&mut graph, max_iters);
    serde_json::to_string(&ConformerResponse { graph, report }).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn predict_spectroscopy_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let pred = predict_spectroscopy(&graph);
    serde_json::to_string(&pred).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn parse_cdxml_json(cdxml: &str, id: &str) -> Result<String, JsValue> {
    let graph = parse_cdxml(cdxml, id).map_err(to_js_err)?;
    serde_json::to_string(&graph).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn export_cdxml_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(export_cdxml(&graph))
}

#[wasm_bindgen]
pub fn parse_molfile_v3000_json(content: &str, id: &str) -> Result<String, JsValue> {
    let graph = parse_v3000_molfile(content, id).map_err(to_js_err)?;
    serde_json::to_string(&graph).map_err(to_js_err)
}

// === 3D->2D 楔形键投影、五大构象互转、论文排版与一站式工作站 WASM 导出 ===

#[wasm_bindgen]
pub fn project_3d_to_2d_json(
    graph_json: &str,
    rx_deg: f64,
    ry_deg: f64,
    rz_deg: f64,
) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let rep = chem_core::project_3d_to_2d_with_wedges(&graph, rx_deg, ry_deg, rz_deg);
    serde_json::to_string(&rep).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn convert_projection_json(
    graph_json: &str,
    kind_json: &str,
    front_atom_id: Option<u32>,
    back_atom_id: Option<u32>,
) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let kind: chem_core::ProjectionKind = serde_json::from_str(kind_json).map_err(to_js_err)?;
    let focus = match (front_atom_id, back_atom_id) {
        (Some(f), Some(b)) => Some((f, b)),
        _ => None,
    };
    let rep = chem_core::convert_projection(&graph, kind, focus).map_err(to_js_err)?;
    serde_json::to_string(&rep).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn expand_superatom_json(abbr: &str) -> Result<String, JsValue> {
    let g = chem_core::expand_superatom(abbr).map_err(to_js_err)?;
    serde_json::to_string(&g).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn detect_contractible_groups_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let hits = chem_core::detect_contractible_groups(&graph);
    serde_json::to_string(&hits).map_err(to_js_err)
}

/// IUPAC 2008 GR-2.3 超原子缩写检测 v2（支持 smart/aggressive、元素撞车抑制与反应位点保护）。
#[wasm_bindgen]
pub fn detect_contractible_groups_v2_json(
    graph_json: &str,
    opts_json: &str,
) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let opts: chem_core::SuperatomContractOptions =
        serde_json::from_str(opts_json).map_err(to_js_err)?;
    let rep = chem_core::detect_contractible_groups_v2(&graph, &opts);
    serde_json::to_string(&rep).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn export_latex_chemnum_json(
    figure_pdf_path: &str,
    compound_keys_json: &str,
    caption: &str,
    label: &str,
) -> Result<String, JsValue> {
    let keys: Vec<(String, f64, f64)> =
        serde_json::from_str(compound_keys_json).map_err(to_js_err)?;
    Ok(chem_core::export_latex_chemnum(
        figure_pdf_path,
        &keys,
        caption,
        label,
    ))
}

#[wasm_bindgen]
pub fn export_clipboard_svg_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    chem_core::export_clipboard_svg_bundle(&graph).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn parse_clipboard_svg_json(svg: &str) -> Result<String, JsValue> {
    let g = chem_core::parse_clipboard_svg_bundle(svg).map_err(to_js_err)?;
    serde_json::to_string(&g).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn analyze_workstation_json(graph_json: &str) -> Result<String, JsValue> {
    let mut graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let analysis = chem_core::analyze_molecule_workstation(&mut graph);
    serde_json::to_string(&analysis).map_err(to_js_err)
}


/// Layer 0-2 O(N) mixture reactivity funnel (E°, pKa, hydrolysis, BEP/Eyring ΔG‡, Top-K curved arrows).
#[wasm_bindgen]
pub fn evaluate_mixture_reactivity_json(graphs_json: &str, solvent: &str, temp_k: f64) -> Result<String, JsValue> {
    let graphs: Vec<ChemGraph> = serde_json::from_str(graphs_json)
        .map_err(|e| JsValue::from_str(&format!("Invalid graphs JSON: {e}")))?;
    let refs: Vec<&ChemGraph> = graphs.iter().collect();
    let report = chem_core::evaluate_mixture_reactivity(&refs, solvent, temp_k);
    serde_json::to_string(&report)
        .map_err(|e| JsValue::from_str(&format!("Serialize failed: {e}")))
}

/// Layer 1 conservation-guaranteed Top-K curved-arrow proposer.
#[wasm_bindgen]
pub fn propose_curved_arrows_json(graphs_json: &str, top_k: usize) -> Result<String, JsValue> {
    let graphs: Vec<ChemGraph> = serde_json::from_str(graphs_json)
        .map_err(|e| JsValue::from_str(&format!("Invalid graphs JSON: {e}")))?;
    let refs: Vec<&ChemGraph> = graphs.iter().collect();
    let arrows = chem_core::propose_curved_arrows(&refs, top_k);
    serde_json::to_string(&arrows)
        .map_err(|e| JsValue::from_str(&format!("Serialize failed: {e}")))
}

// === v1.0.1 高性能批处理、多构象采样、SMIRKS 引擎与长生命周期 WasmMolContext ===

/// 生成多构象 3D 系综（按 L-BFGS 能量排序并执行距离矩阵 RMSD 去重）
#[wasm_bindgen]
pub fn generate_3d_conformers_json(
    graph_json: &str,
    count: usize,
    max_iters: usize,
    rmsd_threshold: f64,
) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let items = generate_3d_conformers(&graph, count, max_iters, rmsd_threshold);
    serde_json::to_string(&items).map_err(to_js_err)
}

/// 纯 Rust SMIRKS 反应变换（支持单/多组分输入，返回按规范 SMILES 去重后的产物集合）
#[wasm_bindgen]
pub fn apply_smirks_json(
    reactants_json: &str,
    smirks: &str,
    max_products: usize,
) -> Result<String, JsValue> {
    let graphs: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let refs: Vec<&ChemGraph> = graphs.iter().collect();
    let products = apply_smirks_str(&refs, smirks, max_products).map_err(to_js_err)?;
    serde_json::to_string(&products).map_err(to_js_err)
}

/// 批量 SMARTS 匹配（单次编译 + 位掩码预筛选）
#[wasm_bindgen]
pub fn batch_smarts_match_json(graphs_json: &str, smarts: &str) -> Result<String, JsValue> {
    let graphs: Vec<ChemGraph> = serde_json::from_str(graphs_json).map_err(to_js_err)?;
    let refs: Vec<&ChemGraph> = graphs.iter().collect();
    let flags = batch_smarts_match(&refs, smarts).map_err(to_js_err)?;
    serde_json::to_string(&flags).map_err(to_js_err)
}

/// 长生命周期 WASM 分子上下文句柄：单次反序列化并预计算 CSR 拓扑、SSSR 环集与位掩码，
/// 避免多次跨边界 JSON 拷贝与重复环感知。
#[wasm_bindgen]
pub struct WasmMolContext {
    graph: ChemGraph,
    topo: MolTopology,
    rings: RingInfo,
    screen: MolScreeningProfile,
}

#[wasm_bindgen]
impl WasmMolContext {
    #[wasm_bindgen(constructor)]
    pub fn from_graph_json(graph_json: &str) -> Result<WasmMolContext, JsValue> {
        let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
        let topo = MolTopology::from_graph(&graph);
        let rings = perceive_rings_and_aromaticity(&graph, &topo);
        let screen = MolScreeningProfile::from_ctx(&graph, &rings);
        Ok(WasmMolContext {
            graph,
            topo,
            rings,
            screen,
        })
    }

    pub fn from_smiles(smiles: &str, id: &str) -> Result<WasmMolContext, JsValue> {
        let mut graph = parse_smiles(smiles, id).map_err(to_js_err)?;
        generate_2d_coords(&mut graph);
        refresh_l1_overlays(&mut graph);
        let topo = MolTopology::from_graph(&graph);
        let rings = perceive_rings_and_aromaticity(&graph, &topo);
        let screen = MolScreeningProfile::from_ctx(&graph, &rings);
        Ok(WasmMolContext {
            graph,
            topo,
            rings,
            screen,
        })
    }

    pub fn atom_count(&self) -> usize {
        self.graph.atoms.len()
    }

    pub fn ring_count(&self) -> usize {
        self.rings.rings.len()
    }

    pub fn canonical_smiles(&self) -> String {
        to_canonical_smiles(&self.graph)
    }

    pub fn descriptors_json(&self) -> Result<String, JsValue> {
        let desc = compute_extended_descriptors(&self.graph, &self.topo, &self.rings);
        serde_json::to_string(&desc).map_err(to_js_err)
    }

    pub fn cip_json(&self) -> Result<String, JsValue> {
        let rep = assign_cip_labels(&self.graph, &self.topo);
        serde_json::to_string(&rep).map_err(to_js_err)
    }

    pub fn smarts_match(&self, smarts: &str) -> Result<bool, JsValue> {
        let pat = parse_smarts(smarts).map_err(to_js_err)?;
        Ok(!find_smarts_matches_with_screen(
            &self.graph,
            &self.topo,
            &self.rings,
            &self.screen,
            &pat,
            1,
        )
        .is_empty())
    }

    pub fn functional_groups_json(&self) -> Result<String, JsValue> {
        let hits =
            detect_functional_groups_with_ctx(&self.graph, &self.topo, &self.rings, &self.screen);
        serde_json::to_string(&hits).map_err(to_js_err)
    }

    pub fn apply_smirks_json(&self, smirks: &str, max_products: usize) -> Result<String, JsValue> {
        let res = apply_smirks_str(&[&self.graph], smirks, max_products).map_err(to_js_err)?;
        serde_json::to_string(&res).map_err(to_js_err)
    }
}

/// 纯 Rust 无机吉布斯自由能最小化（GEM）WASM 导出，与桌面端同源两阶段单纯形求解。
#[wasm_bindgen]
pub fn solve_inorganic_gem_json(req_json: &str) -> Result<String, JsValue> {
    let req: GemSolveRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let res = solve_inorganic_gem(&req);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// 纯 Rust 无机水相离子平衡/氧化还原/Ksp/NASA9 联合求解 WASM 导出（与桌面端 `inorganic_gem` 100% 同源）。
#[wasm_bindgen]
pub fn solve_inorganic_equilibrium_v2_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::gem::InorganicEquilibriumRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    let res = chem_core::gem::solve_equilibrium_with_provider(
        &chem_core::gem::BuiltinInorganicProvider,
        &req,
    )
    .map_err(to_js_err)?;
    serde_json::to_string(&res).map_err(to_js_err)
}

/// 纯 Rust 无机连续温度/压力平衡扫描 WASM 导出（与桌面端 `sweep_inorganic_equilibrium` 100% 同源）。
#[wasm_bindgen]
pub fn sweep_inorganic_equilibrium_v2_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::gem::InorganicSweepRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    let res = chem_core::gem::sweep_inorganic_equilibrium_with_provider(
        &chem_core::gem::BuiltinInorganicProvider,
        &req,
    )
    .map_err(to_js_err)?;
    serde_json::to_string(&res).map_err(to_js_err)
}

/// Jenkins–Glasser 体积热力学（VBT）晶格势能与固态标准熵 WASM 导出，用于库外新型离子盐自由能动态估算。
#[wasm_bindgen]
pub fn estimate_vbt_salt_thermo_json(req_json: &str) -> Result<String, JsValue> {
    let req: VbtSaltRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let res = estimate_vbt_salt_thermo(&req);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// 简化版 ADCR (MD/CD 反应路径与网络自动探索) WASM 导出，与桌面端同源。
#[wasm_bindgen]
pub fn run_adcr_explore_json(req_json: &str) -> Result<String, JsValue> {
    let req: AdcrExploreRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let res = run_adcr_explore(&req);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// 纯 Rust 通用图反应候选生成器（质子转移 / 路易斯酸碱配位 / 极性 π 键亲核加成），与桌面端同源。
#[wasm_bindgen]
pub fn generate_graph_reactions_json(req_json: &str) -> Result<String, JsValue> {
    let req: GraphRxnRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let res = generate_generic_graph_reactions(&req);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// 纯 Rust 确定性 IUPAC 2013 命名器（含 Von Baeyer 桥环与杂环替换命名），与桌面端同源。
#[wasm_bindgen]
pub fn generate_iupac_name_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let res = generate_iupac_name(&graph);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// 纯 Rust v1.2.4 多保真度六边形反应引擎（L0 物种分布 + L2/L3 图算子 + L4 打分 + L5 微动力学选择性 + L6 非拦截安全评估）。
#[wasm_bindgen]
pub fn run_reaction_engine_v2_json(req_json: &str) -> Result<String, JsValue> {
    let req: EngineReactionRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let rep = run_reaction_engine_v2(&req);
    serde_json::to_string(&rep).map_err(to_js_err)
}

/// 纯 Rust 第一性原理熔沸点/相态估算器（含 3-round WL 缓存键与严格 GNN AD 判定）。
#[wasm_bindgen]
pub fn estimate_physchem_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let res = estimate_physchem(&graph);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// Layer 0 通用环状半缩醛（还原糖吡喃/呋喃糖）开链变旋平衡：返回开链醛式 ChemGraph JSON，非半缩醛返回 "null"。
#[wasm_bindgen]
pub fn open_cyclic_hemiacetal_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let res = chem_core::speciation::open_cyclic_hemiacetal(&graph);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// P3 Sans-I/O `ReactionSession` 创建导出（返回序列化后的会话状态 JSON）。
#[wasm_bindgen]
pub fn create_reaction_session_json(req_json: &str) -> Result<String, JsValue> {
    let req: EngineReactionRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let session = ReactionSession::new(req);
    serde_json::to_string(&session).map_err(to_js_err)
}

/// P3 Sans-I/O `ReactionSession` 单步推进导出（输入会话状态 + 可选证据补丁，返回新状态与下一步指令）。
#[wasm_bindgen]
pub fn step_reaction_session_json(session_json: &str, patches_json: &str) -> Result<String, JsValue> {
    let session: ReactionSession = serde_json::from_str(session_json).map_err(to_js_err)?;
    let patches: Vec<EvidencePatch> = serde_json::from_str(patches_json).map_err(to_js_err)?;
    let res = step_reaction_session(session, &patches);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// 纯 Rust 全价层 EHT 分子轨道求解器（能量本征值 + 原子贡献 + HOMO/LUMO）。
#[wasm_bindgen]
pub fn solve_eht_orbitals_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let rep = solve_eht_orbitals(&graph).map_err(to_js_err)?;
    serde_json::to_string(&rep).map_err(to_js_err)
}

/// 零拷贝 Float32Array 3D 分子轨道体素网格（前 10 float 为元数据头，其后为 nx*ny*nz 体素值）。
#[wasm_bindgen]
pub fn compute_eht_mo_grid_f32(
    graph_json: &str,
    orbital_index: usize,
    grid_n: usize,
) -> Result<Vec<f32>, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let grid = compute_eht_mo_grid(&graph, orbital_index, grid_n).map_err(to_js_err)?;
    Ok(pack_mo_grid_f32(&grid))
}

/// 纯 Rust EHT 分子轨道 Gaussian .cube 文本输出（供 3Dmol.js addVolumetricData 直接渲染）。
#[wasm_bindgen]
pub fn compute_eht_mo_cube_json(
    graph_json: &str,
    orbital_index: usize,
    grid_n: usize,
) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let grid = compute_eht_mo_grid(&graph, orbital_index, grid_n).map_err(to_js_err)?;
    Ok(format_mo_grid_as_cube(&grid))
}

/// 纯 Rust 刚性反应动力学 ODE（可逆平行反应网络 A ⇌ P_i，质量严格守恒、无条件正定）。
#[wasm_bindgen]
pub fn solve_reaction_kinetics_ode_json(req_json: &str) -> Result<String, JsValue> {
    let req: KineticsOdeRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let res = solve_reaction_kinetics_ode(&req);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// 纯 Rust 温度 × 时间 二维条件选择性热力图。
#[wasm_bindgen]
pub fn compute_condition_selectivity_map_json(req_json: &str) -> Result<String, JsValue> {
    let req: ConditionMapRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let res = compute_condition_selectivity_map(&req);
    serde_json::to_string(&res).map_err(to_js_err)
}

/// 纯 Rust 广义大 Clar 与离域 π 体系核心分析器（与桌面端同源单一事实来源）。
#[wasm_bindgen]
pub fn analyze_delocalized_pi_core_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let rep = analyze_delocalized_pi_core(&graph);
    serde_json::to_string(&rep).map_err(to_js_err)
}

/// 纯 Rust Klopman–Salem 双分子前线轨道 (FMO) 相互作用分析器。
#[wasm_bindgen]
pub fn analyze_bimolecular_fmo_json(
    graph_a_json: &str,
    graph_b_json: &str,
) -> Result<String, JsValue> {
    let ga: ChemGraph = serde_json::from_str(graph_a_json).map_err(to_js_err)?;
    let gb: ChemGraph = serde_json::from_str(graph_b_json).map_err(to_js_err)?;
    let rep = analyze_bimolecular_fmo(&ga, &gb).map_err(to_js_err)?;
    serde_json::to_string(&rep).map_err(to_js_err)
}

/// 纯 Rust 多组分混合物四角色分类与惰性载体剥离。
#[wasm_bindgen]
pub fn classify_mixture_json(req_json: &str) -> Result<String, JsValue> {
    let req: MixtureClassifyRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let rep = classify_mixture_pool(&req);
    serde_json::to_string(&rep).map_err(to_js_err)
}

/// 纯 Rust 聚合物重复单元 (SRU) 拓扑分析。
#[wasm_bindgen]
pub fn analyze_polymer_sru_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let rep = analyze_polymer_sru(&graph);
    serde_json::to_string(&rep).map_err(to_js_err)
}

/// 纯 Rust 聚合物头尾寡聚展开（用于 3D 展示与反应推演代理）。
#[wasm_bindgen]
pub fn expand_polymer_to_oligomer_json(graph_json: &str, n_units: usize) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    let rep = expand_polymer_to_oligomer(&graph, n_units).map_err(to_js_err)?;
    serde_json::to_string(&rep).map_err(to_js_err)
}

/// 纯 Rust 聚合物通用反应通道评估。
#[wasm_bindgen]
pub fn evaluate_polymer_reaction_json(
    reactants_json: &str,
    temp_k: f64,
    solvent: &str,
) -> Result<String, JsValue> {
    let reactants: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let rep = evaluate_polymer_reaction(&reactants, temp_k, solvent);
    serde_json::to_string(&rep).map_err(to_js_err)
}

/// 纯 Rust 分批可续算构造异构体枚举器（支持 50/100/200 分批与 WL 同构去重）。
#[wasm_bindgen]
pub fn enumerate_constitutional_isomers_batch_json(
    formula: &str,
    skip_count: usize,
    limit: usize,
) -> Result<String, JsValue> {
    let rep = enumerate_constitutional_isomers_batch(formula, skip_count, limit);
    serde_json::to_string(&rep).map_err(to_js_err)
}

/// 纯 Rust 标准电极电势表查询 (E°, 298.15 K vs SHE)。
#[wasm_bindgen]
pub fn query_standard_potentials_json(query: &str) -> Result<String, JsValue> {
    let list = query_standard_potentials(query);
    serde_json::to_string(&list).map_err(to_js_err)
}

/// 纯 Rust 原电池/氧化还原电对电动势与 Nernst pH/T 修正计算。
#[wasm_bindgen]
pub fn predict_redox_cell_json(
    ox_query: &str,
    red_query: &str,
    ph: f64,
    temp_k: f64,
) -> Result<String, JsValue> {
    let pred = predict_redox_cell(ox_query, red_query, ph, temp_k);
    serde_json::to_string(&pred).map_err(to_js_err)
}

/// 纯 Rust UN GHS 危险性档案总表。
#[wasm_bindgen]
pub fn all_ghs_profiles_json() -> Result<String, JsValue> {
    serde_json::to_string(&all_ghs_profiles()).map_err(to_js_err)
}

/// 纯 Rust UN GHS 反应混合物不相容与危险性评估。
#[wasm_bindgen]
pub fn evaluate_ghs_hazards_json(reactants_json: &str, solvent: &str) -> Result<String, JsValue> {
    let reactants: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let hits = evaluate_ghs_hazards(&reactants, solvent);
    serde_json::to_string(&hits).map_err(to_js_err)
}

/// 纯 Rust 难溶盐溶度积常数 (Ksp, 298.15 K) 表查询。
#[wasm_bindgen]
pub fn query_ksp_table_json(query: &str) -> Result<String, JsValue> {
    serde_json::to_string(&query_ksp_table(query)).map_err(to_js_err)
}

/// 纯 Rust IUPAC 高精度 pKa 参考锚点表查询。
#[wasm_bindgen]
pub fn query_pka_anchors_json(query: &str) -> Result<String, JsValue> {
    serde_json::to_string(&query_pka_anchors(query)).map_err(to_js_err)
}

/// 纯 Rust 通用无机物价态与 Lewis 拓扑 SMILES 合成器（绝不输出裸自由基原子堆）。
#[wasm_bindgen]
pub fn synthesize_inorganic_smiles_str(formula: &str) -> String {
    synthesize_inorganic_smiles(formula).unwrap_or_default()
}

/// 纯 Rust Hammett/Taft pKa 与 Henderson–Hasselbalch 微物种分布预测。
#[wasm_bindgen]
pub fn predict_pka_microspecies_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&predict_pka_and_microspecies(&graph)).map_err(to_js_err)
}

/// 纯 Rust pKa 驱动的反应条件推荐。
#[wasm_bindgen]
pub fn recommend_reaction_conditions_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&recommend_reaction_conditions(&graph)).map_err(to_js_err)
}

/// 纯 Rust 绿色化学路线评估（AE / RME / PMI / E-因子 / EHS 扣分）。
#[wasm_bindgen]
pub fn evaluate_route_green_metrics_json(
    doc_json: &str,
    focus_edge_id: &str,
) -> Result<String, JsValue> {
    let doc: CanvasDocument = serde_json::from_str(doc_json).map_err(to_js_err)?;
    let fid = if focus_edge_id.trim().is_empty() { None } else { Some(focus_edge_id.trim()) };
    serde_json::to_string(&evaluate_route_green_metrics(&doc, fid)).map_err(to_js_err)
}

/// 纯 Rust 实验室工艺 SOP 卡片生成。
#[wasm_bindgen]
pub fn build_reaction_sop_card_json(
    doc_json: &str,
    focus_edge_id: &str,
    temp_k: f64,
    pressure_bar: f64,
    solvent: &str,
) -> Result<String, JsValue> {
    let doc: CanvasDocument = serde_json::from_str(doc_json).map_err(to_js_err)?;
    let fid = if focus_edge_id.trim().is_empty() { None } else { Some(focus_edge_id.trim()) };
    serde_json::to_string(&build_reaction_sop_card(&doc, fid, temp_k, pressure_bar, solvent))
        .map_err(to_js_err)
}

/// 纯 Rust 称量配料工作台计划计算。
#[wasm_bindgen]
pub fn build_route_weighing_plan_json(
    doc_json: &str,
    options_json: &str,
) -> Result<String, JsValue> {
    let doc: CanvasDocument = serde_json::from_str(doc_json).map_err(to_js_err)?;
    let options: WeighingPlanOptions = serde_json::from_str(options_json).map_err(to_js_err)?;
    serde_json::to_string(&build_route_weighing_plan(&doc, &options)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn lookup_inorganic_formula_en_str(formula: &str) -> String {
    lookup_inorganic_formula_en(formula).unwrap_or("").to_string()
}

#[wasm_bindgen]
pub fn translate_iupac_en_to_zh_str(en_name: &str) -> String {
    translate_iupac_en_to_zh(en_name)
}

#[wasm_bindgen]
pub fn ensure_ion_name_en_str(name_en: &str, net_charge: i32) -> String {
    ensure_ion_name_en(name_en, net_charge)
}

#[wasm_bindgen]
pub fn ensure_ion_title_zh_str(title_zh: &str, net_charge: i32) -> String {
    ensure_ion_title_zh(title_zh, net_charge)
}

#[wasm_bindgen]
pub fn has_untranslated_english_residue_bool(zh: &str) -> bool {
    has_untranslated_english_residue(zh)
}

#[wasm_bindgen]
pub fn validate_closed_shell_valence_json(
    graph_json: &str,
    allow_radicals: bool,
) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&validate_closed_shell_graph_valence(&graph, allow_radicals))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn audit_reaction_conservation_json(
    reactants_json: &str,
    r_coeffs_json: &str,
    products_json: &str,
    p_coeffs_json: &str,
) -> Result<String, JsValue> {
    let reactants: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let r_coeffs: Vec<f64> = serde_json::from_str(r_coeffs_json).map_err(to_js_err)?;
    let products: Vec<ChemGraph> = serde_json::from_str(products_json).map_err(to_js_err)?;
    let p_coeffs: Vec<f64> = serde_json::from_str(p_coeffs_json).map_err(to_js_err)?;
    serde_json::to_string(&audit_reaction_conservation(&reactants, &r_coeffs, &products, &p_coeffs))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn solve_positive_stoich_balance_json(
    reactants_json: &str,
    products_json: &str,
    max_coeff: u32,
) -> Result<String, JsValue> {
    let reactants: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let products: Vec<ChemGraph> = serde_json::from_str(products_json).map_err(to_js_err)?;
    serde_json::to_string(&solve_positive_stoich_balance(&reactants, &products, max_coeff))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn recommend_optimal_solvent_json(req_json: &str) -> Result<String, JsValue> {
    let req: SolventRecRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&recommend_optimal_solvent_core(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn evaluate_sulfur_kinetic_gate_json(
    reactants_json: &str,
    solvent: &str,
    temp_k: f64,
) -> Result<String, JsValue> {
    let reactants: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::speciation::evaluate_sulfur_kinetic_gate(
        &reactants, solvent, temp_k,
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn compute_cft_analysis_json(req_json: &str) -> Result<String, JsValue> {
    let req: CftRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&compute_cft_analysis(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn build_peptide_from_sequence_json(seq: &str, n_cap: &str, c_cap: &str) -> Result<String, JsValue> {
    let res = build_peptide_from_sequence(seq, n_cap, c_cap).map_err(to_js_err)?;
    serde_json::to_string(&res).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn build_nucleic_from_sequence_json(seq: &str, kind: &str) -> Result<String, JsValue> {
    let res = build_nucleic_from_sequence(seq, kind).map_err(to_js_err)?;
    serde_json::to_string(&res).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn compute_semf_binding_energy_mev_num(z: i32, a: i32) -> f64 {
    chem_core::nuclear::compute_semf_binding_energy_mev(z, a)
}

#[wasm_bindgen]
pub fn get_nuclide_mass_u_semf_num(z: i32, a: i32) -> f64 {
    chem_core::nuclear::get_nuclide_mass_u_semf(z, a)
}

#[wasm_bindgen]
pub fn evaluate_nuclear_reaction_json(lhs_json: &str, rhs_json: &str) -> Result<String, JsValue> {
    let lhs: Vec<chem_core::nuclear::NuclearTermInput> =
        serde_json::from_str(lhs_json).map_err(to_js_err)?;
    let rhs: Vec<chem_core::nuclear::NuclearTermInput> =
        serde_json::from_str(rhs_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::nuclear::evaluate_nuclear_reaction_core(&lhs, &rhs))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn solve_bateman_chain_json(chain_json: &str, n_points: usize) -> Result<String, JsValue> {
    let chain: Vec<chem_core::nuclear::BatemanNuclideInput> =
        serde_json::from_str(chain_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::nuclear::solve_bateman_chain_core(&chain, n_points))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn solve_huckel_mo_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::huckel::solve_huckel_mo_core(&graph)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn jacobi_eigen_json(matrix_json: &str) -> Result<String, JsValue> {
    let matrix: Vec<Vec<f64>> = serde_json::from_str(matrix_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::huckel::jacobi_eigen_solver(&matrix, 200, 1e-11))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn eval_hydrogen_psi_num(n: i32, l: i32, m: i32, x: f64, y: f64, z: f64, z_nuc: f64) -> f64 {
    chem_core::huckel::eval_hydrogen_psi_core(n, l, m, x, y, z, z_nuc)
}

#[wasm_bindgen]
pub fn eval_radial_r_num(n: i32, l: i32, r: f64, z_nuc: f64) -> f64 {
    chem_core::huckel::eval_radial_r_core(n, l, r, z_nuc)
}

#[wasm_bindgen]
pub fn solve_thermo_sweep_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::phase_diagram::SweepRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::phase_diagram::solve_thermo_sweep_core(&req))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn compute_pourbaix_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::phase_diagram::PourbaixRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::phase_diagram::compute_pourbaix_core(&req))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn parse_cif_text_json(cif_text: &str, fallback_name: &str) -> Result<String, JsValue> {
    serde_json::to_string(&chem_core::crystal::parse_cif_text_core(cif_text, fallback_name))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn build_crystal_supercell_json(crystal_json: &str, na: usize, nb: usize, nc: usize) -> Result<String, JsValue> {
    let crystal: chem_core::crystal::ParsedCrystalCore =
        serde_json::from_str(crystal_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::crystal::build_crystal_supercell_core(&crystal, na, nb, nc))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn simulate_powder_xrd_json(
    crystal_json: &str,
    wavelength_a: f64,
    source_label: &str,
    tt_min: f64,
    tt_max: f64,
    fwhm_deg: f64,
) -> Result<String, JsValue> {
    let crystal: chem_core::crystal::ParsedCrystalCore =
        serde_json::from_str(crystal_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::crystal::simulate_powder_xrd_core(
        &crystal, wavelength_a, source_label, tt_min, tt_max, fwhm_deg,
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn parse_exp_spectrum_json(content: &str, file_name: &str) -> Result<String, JsValue> {
    serde_json::to_string(&chem_core::exp_spec::parse_experimental_spectrum_core(content, file_name))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn compare_spectra_json(
    pred_json: &str,
    exp_points_json: &str,
    mode: &str,
) -> Result<String, JsValue> {
    let pred: Vec<chem_core::exp_spec::PredPeakInput> =
        serde_json::from_str(pred_json).map_err(to_js_err)?;
    let exp_pts: Vec<chem_core::exp_spec::SpecPointCore> =
        serde_json::from_str(exp_points_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::exp_spec::compare_spectra_core(&pred, &exp_pts, mode))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn compute_hrms_isotope_json(counts_json: &str, adduct_id: &str) -> Result<String, JsValue> {
    let counts: std::collections::HashMap<String, i32> =
        serde_json::from_str(counts_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::exp_spec::compute_hrms_isotope_pattern_core(&counts, adduct_id))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn find_formula_by_exact_mass_json(
    target_mz: f64,
    adduct_id: &str,
    ppm_tol: f64,
    max_n: i32,
    max_o: i32,
    max_s: i32,
    max_f: i32,
    max_cl: i32,
    max_br: i32,
) -> Result<String, JsValue> {
    serde_json::to_string(&chem_core::exp_spec::find_formula_by_exact_mass_core(
        target_mz, adduct_id, ppm_tol, max_n, max_o, max_s, max_f, max_cl, max_br,
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn build_condensed_formula_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(build_condensed_formula_core(&graph))
}

#[wasm_bindgen]
pub fn compute_exact_mass_num(graph_json: &str) -> Result<f64, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(compute_exact_mass_core(&graph))
}

#[wasm_bindgen]
pub fn estimate_organic_thermo_benson_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::thermo_group::estimate_organic_thermo_benson(&graph))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn estimate_reaction_delta_g_benson_json(
    reactants_json: &str,
    products_json: &str,
) -> Result<String, JsValue> {
    let reactants: Vec<chem_core::thermo_group::WeightedGraphInput> =
        serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let products: Vec<chem_core::thermo_group::WeightedGraphInput> =
        serde_json::from_str(products_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::thermo_group::estimate_reaction_delta_g_benson(
        &reactants, &products,
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn lookup_bond_energy_kj_num(z1: u8, z2: u8, order: u8) -> f64 {
    chem_core::thermo_group::lookup_bond_energy_kj(z1, z2, order)
}

#[wasm_bindgen]
pub fn estimate_graph_stabilization_kj_json(
    graph_json: &str,
    temp_k: f64,
) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::thermo_group::estimate_graph_stabilization_kj(
        &graph, temp_k,
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn estimate_reaction_delta_g_local_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::thermo_group::ReactionDeltaGRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::thermo_group::estimate_reaction_delta_g_local(
        &req.reactants,
        &req.products,
        req.temp_k.unwrap_or(298.0),
        req.pressure_bar.unwrap_or(1.0),
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn simulate_macro_process_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::macro_lab::MacroSimRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::macro_lab::simulate_macro_process_core(&req))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn format_macro_time_str(sec: f64) -> String {
    chem_core::macro_lab::format_macro_time(sec)
}

#[wasm_bindgen]
pub fn evaluate_nernst_acid_redox_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::inorganic_ops::NernstAcidRedoxRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::inorganic_ops::evaluate_nernst_acid_redox_core(&req))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn match_half_species_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::inorganic_ops::match_half_species_core(&graph))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn balance_redox_pair_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::inorganic_ops::RedoxBalanceRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::inorganic_ops::balance_redox_pair_core(&req))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn canonical_topology_hash_str(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(chem_core::isomer_lab::canonical_topology_hash_core(&graph))
}

#[wasm_bindgen]
pub fn enumerate_stereoisomers_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::isomer_lab::enumerate_stereoisomers_core(&graph))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn enumerate_tautomers_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::isomer_lab::enumerate_tautomers_core(&graph))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn enumerate_resonance_structures_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::isomer_lab::enumerate_resonance_structures_core(&graph))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn plan_retrosynthesis_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::retrosynthesis::plan_retrosynthesis_core(&graph))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn search_multi_step_retrosynthesis_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::retrosynthesis::MultiStepRetroRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::retrosynthesis::search_multi_step_retrosynthesis_core(&req))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn classify_substance_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::taxonomy::TaxonomyInput =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::taxonomy::classify_substance_core(&req))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn extract_unique_elements_json(formula: &str) -> Result<String, JsValue> {
    serde_json::to_string(&chem_core::taxonomy::extract_unique_elements(formula))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn is_strict_elemental_bool(name_zh: &str, name_en: &str, formula: &str) -> bool {
    chem_core::taxonomy::is_strict_elemental_core(name_zh, name_en, formula)
}

#[wasm_bindgen]
pub fn normalize_ascii_formula_str(formula: &str) -> String {
    chem_core::taxonomy::normalize_ascii_formula(formula)
}

#[wasm_bindgen]
pub fn normalize_ion_lookup_key_str(raw: &str) -> String {
    chem_core::aqueous_thermo::normalize_ion_lookup_key_core(raw)
}

#[wasm_bindgen]
pub fn parse_formula_and_charge_json(raw: &str) -> Result<String, JsValue> {
    serde_json::to_string(&chem_core::aqueous_thermo::parse_formula_and_charge_core(raw))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn derive_half_reaction_e0_json(req_json: &str) -> Result<String, JsValue> {
    let req: chem_core::aqueous_thermo::DeriveHalfRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::aqueous_thermo::derive_half_reaction_e0_core(&req))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn derive_solubility_ksp_json(
    solid_dg_kj: f64,
    ions_dg_kj: f64,
    temp_k: f64,
) -> Result<String, JsValue> {
    serde_json::to_string(&chem_core::aqueous_thermo::derive_solubility_ksp_core(
        solid_dg_kj,
        ions_dg_kj,
        temp_k,
    ))
    .map_err(to_js_err)
}

// === v1.6.3 Pure-Rust Reaction Pipeline & Huckel Rings/FMO Exports ===

#[wasm_bindgen]
pub fn analyze_huckel_rings_and_fmo_json(graph_json: &str) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&chem_core::huckel::analyze_huckel_rings_and_fmo_core(&graph))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn estimate_kinetic_barrier_bep_json(
    reaction_class: &str,
    delta_g_kj_mol: f64,
    temp_k: f64,
) -> Result<String, JsValue> {
    serde_json::to_string(&estimate_kinetic_barrier_bep_core(
        reaction_class,
        delta_g_kj_mol,
        temp_k,
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn build_kinetic_from_barrier_json(
    reaction_class: &str,
    delta_g_kj_mol: f64,
    delta_g_dagger_kj_mol: f64,
    temp_k: f64,
) -> Result<String, JsValue> {
    serde_json::to_string(&build_kinetic_from_barrier_core(
        reaction_class,
        delta_g_kj_mol,
        delta_g_dagger_kj_mol,
        temp_k,
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn profile_species_full_json(req_json: &str) -> Result<String, JsValue> {
    let req: ProfilerNodeInput = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&profile_species_full_core(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn build_proton_transfer_products_json(req_json: &str) -> Result<String, JsValue> {
    let req: ProtonTransferRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&build_proton_transfer_products_core(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn propose_curved_arrows_full_json(nodes_json: &str, top_k: usize) -> Result<String, JsValue> {
    let nodes: Vec<ProfilerNodeInput> = serde_json::from_str(nodes_json).map_err(to_js_err)?;
    serde_json::to_string(&propose_curved_arrows_core(&nodes, top_k)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn evaluate_mixture_reactivity_full_json(req_json: &str) -> Result<String, JsValue> {
    let req: MixtureEvalRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&evaluate_mixture_reactivity_core(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn inspect_solvent_reagent_conflicts_json(req_json: &str) -> Result<String, JsValue> {
    let req: SolventConflictRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&inspect_solvent_reagent_conflicts_core(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn auto_complete_small_byproducts_json(req_json: &str) -> Result<String, JsValue> {
    let req: AutoCompleteByproductsRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&auto_complete_small_byproducts_core(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn decompose_residual_byproducts_json(
    reactants_json: &str,
    candidate_json: &str,
    reactant_coeffs_json: &str,
    solvent: &str,
) -> Result<String, JsValue> {
    let reactants: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let candidate: ChemGraph = serde_json::from_str(candidate_json).map_err(to_js_err)?;
    let coeffs: Option<Vec<f64>> = serde_json::from_str(reactant_coeffs_json).map_err(to_js_err)?;
    let solv_opt = if solvent.is_empty() { None } else { Some(solvent) };
    serde_json::to_string(&decompose_residual_byproducts_core(
        &reactants,
        &candidate,
        coeffs.as_deref(),
        solv_opt,
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn try_auto_repair_mild_hallucination_json(
    reactants_json: &str,
    candidate_json: &str,
    reactant_coeffs_json: &str,
) -> Result<String, JsValue> {
    let reactants: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let candidate: ChemGraph = serde_json::from_str(candidate_json).map_err(to_js_err)?;
    let coeffs: Option<Vec<f64>> = serde_json::from_str(reactant_coeffs_json).map_err(to_js_err)?;
    serde_json::to_string(&try_auto_repair_mild_hallucination_core(
        &reactants,
        &candidate,
        coeffs.as_deref(),
    ))
    .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn is_inert_unstrained_alkane_bool(graph_json: &str) -> Result<bool, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(is_inert_unstrained_alkane_graph(&graph))
}

#[wasm_bindgen]
pub fn check_rearrangement_plausibility_json(req_json: &str) -> Result<String, JsValue> {
    let req: RearrangementPlausibilityRequest =
        serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&check_rearrangement_plausibility_core(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn has_transition_metal_coordination_complex_bool(
    graphs_json: &str,
) -> Result<bool, JsValue> {
    let graphs: Vec<ChemGraph> = serde_json::from_str(graphs_json).map_err(to_js_err)?;
    Ok(has_transition_metal_coordination_complex(&graphs))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SingleThermalDecompRequest {
    node: RuleNodeInput,
    cond: RuleConditionsInput,
}

#[wasm_bindgen]
pub fn deduce_single_reactant_thermal_decomp_json(req_json: &str) -> Result<String, JsValue> {
    let req: SingleThermalDecompRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&deduce_single_reactant_thermal_decomp_core(&req.node, &req.cond))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn deduce_general_inorganic_and_organic_rules_json(req_json: &str) -> Result<String, JsValue> {
    let req: RuleDeductionRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&deduce_general_inorganic_and_organic_rules_core(&req))
        .map_err(to_js_err)
}

// === v1.6.3 Stage 2 Verification Deterministic Scorers ===

#[wasm_bindgen]
pub fn stage2_check_atom_balance_json(
    reactants_json: &str,
    products_json: &str,
    r_coeffs_json: &str,
    p_coeffs_json: &str,
) -> Result<String, JsValue> {
    let r: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let p: Vec<ChemGraph> = serde_json::from_str(products_json).map_err(to_js_err)?;
    let rc: Option<Vec<f64>> = serde_json::from_str(r_coeffs_json).map_err(to_js_err)?;
    let pc: Option<Vec<f64>> = serde_json::from_str(p_coeffs_json).map_err(to_js_err)?;
    serde_json::to_string(&check_reaction_atom_balance_core(&r, &p, rc.as_deref(), pc.as_deref()))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn stage2_check_excess_atoms_json(
    reactants_json: &str,
    candidate_json: &str,
    r_coeffs_json: &str,
    assume_all_excess: bool,
) -> Result<String, JsValue> {
    let r: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let c: ChemGraph = serde_json::from_str(candidate_json).map_err(to_js_err)?;
    let rc: Option<Vec<f64>> = serde_json::from_str(r_coeffs_json).map_err(to_js_err)?;
    serde_json::to_string(&check_candidate_excess_atoms_core(&r, &c, rc.as_deref(), assume_all_excess))
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn stage2_parse_ksp_delta_g_json(text: &str, temp_k: f64) -> Result<String, JsValue> {
    serde_json::to_string(&parse_ksp_precipitation_delta_g_core(text, temp_k)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn stage2_map_solvent_alpb_str(solvent: &str) -> String {
    map_sandbox_solvent_to_alpb_core(solvent).unwrap_or_default()
}

#[wasm_bindgen]
pub fn stage2_solvent_reagent_smiles_str(solvent: &str) -> String {
    solvent_to_reagent_smiles_core(solvent)
}

#[wasm_bindgen]
pub fn stage2_clamp_confidence_num(score: f64) -> f64 {
    clamp_confidence_score_core(score)
}

#[wasm_bindgen]
pub fn stage2_has_invalid_bare_metal_bool(graphs_json: &str) -> Result<bool, JsValue> {
    let gs: Vec<ChemGraph> = serde_json::from_str(graphs_json).map_err(to_js_err)?;
    Ok(has_invalid_bare_metal_fragment_core(&gs))
}

#[wasm_bindgen]
pub fn stage2_is_multi_salt_coord_bool(
    reactants_json: &str,
    products_json: &str,
    funnel_stage: &str,
    stage1_reaction_class: &str,
) -> Result<bool, JsValue> {
    let r: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let p: Vec<ChemGraph> = serde_json::from_str(products_json).map_err(to_js_err)?;
    Ok(is_multi_salt_metal_coordination_system_core(&r, &p, funnel_stage, stage1_reaction_class))
}

#[wasm_bindgen]
pub fn stage2_validate_ml_smiles_hard_json(smiles: &str) -> Result<String, JsValue> {
    serde_json::to_string(&validate_ml_candidate_smiles_hard_core(smiles)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn stage2_calibrate_confidence_num(req_json: &str) -> Result<f64, JsValue> {
    let req: CalibrateConfidenceRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    Ok(calibrate_candidate_confidence_core(&req))
}

#[wasm_bindgen]
pub fn stage2_matches_rule_canonical_bool(
    rule_main_smiles: &str,
    cand_smiles: &str,
    all_rule_smiles_json: &str,
) -> Result<bool, JsValue> {
    let all_r: Vec<String> = serde_json::from_str(all_rule_smiles_json).map_err(to_js_err)?;
    Ok(matches_rule_product_canonical_core(rule_main_smiles, cand_smiles, &all_r))
}

#[wasm_bindgen]
pub fn stage2_condensed_driving_json(req_json: &str) -> Result<String, JsValue> {
    let req: CondensedDrivingRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&compute_condensed_phase_driving_correction_core(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn stage2_canonical_multiset_key_str(
    main_smiles: &str,
    byproducts_json: &str,
) -> Result<String, JsValue> {
    let bps: Vec<(String, i32)> = serde_json::from_str(byproducts_json).map_err(to_js_err)?;
    Ok(build_canonical_multiset_key_core(main_smiles, &bps))
}

#[wasm_bindgen]
pub fn stage2_is_organic_carbon_bool(graph_json: &str) -> Result<bool, JsValue> {
    let g: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(is_organic_carbon_graph_core(&g))
}

#[wasm_bindgen]
pub fn stage2_classify_simple_role_str(graph_json: &str) -> Result<String, JsValue> {
    let g: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(classify_simple_role_core(&g).to_string())
}

#[wasm_bindgen]
pub fn stage2_is_proton_transfer_rewrite_bool(
    reactants_json: &str,
    products_json: &str,
) -> Result<bool, JsValue> {
    let r: Vec<ChemGraph> = serde_json::from_str(reactants_json).map_err(to_js_err)?;
    let p: Vec<ChemGraph> = serde_json::from_str(products_json).map_err(to_js_err)?;
    Ok(is_proton_transfer_graph_rewrite_core(&r, &p))
}

#[wasm_bindgen]
pub fn stage2_format_gem_eq_str(raw_eq: &str) -> String {
    format_gem_equation_integer_core(raw_eq)
}

#[wasm_bindgen]
pub fn stage2_audit_unchanged_reactants_json(req_json: &str) -> Result<String, JsValue> {
    let req: UnchangedReactantAuditRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&audit_unchanged_reactants_for_candidate_core(&req)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn finalize_and_validate_graph_json(
    graph_json: &str,
    id_suffix: &str,
) -> Result<String, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&finalize_and_validate_graph(&graph, id_suffix)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn build_standard_small_graph_json(key: &str, suffix: &str) -> Result<String, JsValue> {
    serde_json::to_string(&build_standard_small_graph(key, suffix)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn build_full_ion_pair_graph_json(
    cation: &str,
    anion: &str,
    suffix: &str,
) -> Result<String, JsValue> {
    serde_json::to_string(&build_full_ion_pair_graph(cation, anion, suffix)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn has_isocyanate_group_bool(graph_json: &str) -> Result<bool, JsValue> {
    let graph: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(has_isocyanate_group(&graph))
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum ProductRewriterOpRequest {
    IonicPrecipitation {
        g1: ChemGraph,
        g2: ChemGraph,
        #[serde(rename = "catLabel")]
        cat_label: String,
        #[serde(rename = "anLabel")]
        an_label: String,
        #[serde(rename = "pptTitle")]
        ppt_title: String,
    },
    EnhancedProtonTransfer {
        #[serde(rename = "acidGraph")]
        acid_graph: ChemGraph,
        #[serde(rename = "acidProtonAtomId")]
        acid_proton_atom_id: u32,
        #[serde(rename = "acidTitle")]
        acid_title: String,
        #[serde(rename = "baseGraph")]
        base_graph: ChemGraph,
        #[serde(rename = "baseAcceptorAtomId")]
        base_acceptor_atom_id: u32,
        #[serde(rename = "baseTitle")]
        base_title: String,
    },
    AcylSubstitution {
        #[serde(rename = "elecGraph")]
        elec_graph: ChemGraph,
        #[serde(rename = "nuGraph")]
        nu_graph: ChemGraph,
        #[serde(rename = "elecTitle")]
        elec_title: String,
        #[serde(rename = "nuTitle")]
        nu_title: String,
    },
    Sn2 {
        #[serde(rename = "subGraph")]
        sub_graph: ChemGraph,
        #[serde(rename = "nuGraph")]
        nu_graph: ChemGraph,
        #[serde(rename = "subTitle")]
        sub_title: String,
        #[serde(rename = "nuTitle")]
        nu_title: String,
    },
    AlkeneAddition {
        #[serde(rename = "alkGraph")]
        alk_graph: ChemGraph,
        #[serde(rename = "elecGraph")]
        elec_graph: ChemGraph,
        #[serde(rename = "alkTitle")]
        alk_title: String,
        #[serde(rename = "elecTitle")]
        elec_title: String,
    },
    CarbonylReduction {
        #[serde(rename = "carbGraph")]
        carb_graph: ChemGraph,
        #[serde(rename = "carbTitle")]
        carb_title: String,
    },
    SelectiveAlcoholOxidation {
        #[serde(rename = "alcGraph")]
        alc_graph: ChemGraph,
        #[serde(rename = "alcTitle")]
        alc_title: String,
        #[serde(rename = "oxTitle")]
        ox_title: String,
        #[serde(default, rename = "requireActivated")]
        require_activated: bool,
        #[serde(default, rename = "oxKind")]
        ox_kind: String,
    },
    CarbonylAddition {
        #[serde(rename = "carbGraph")]
        carb_graph: ChemGraph,
        #[serde(rename = "nuGraph")]
        nu_graph: ChemGraph,
        #[serde(rename = "carbTitle")]
        carb_title: String,
        #[serde(rename = "nuTitle")]
        nu_title: String,
    },
    DielsAlder {
        #[serde(rename = "dieneGraph")]
        diene_graph: ChemGraph,
        #[serde(rename = "dienophileGraph")]
        dienophile_graph: ChemGraph,
        #[serde(rename = "dieneTitle")]
        diene_title: String,
        #[serde(rename = "dienophileTitle")]
        dienophile_title: String,
    },
    MichaelAddition {
        #[serde(rename = "enoneGraph")]
        enone_graph: ChemGraph,
        #[serde(rename = "nuGraph")]
        nu_graph: ChemGraph,
        #[serde(rename = "enoneTitle")]
        enone_title: String,
        #[serde(rename = "nuTitle")]
        nu_title: String,
    },
    VilsmeierAmideActivation {
        #[serde(rename = "electrophileFormula")]
        electrophile_formula: String,
    },
    IsocyanateAddition {
        #[serde(rename = "isoGraph")]
        iso_graph: ChemGraph,
        #[serde(rename = "nuGraph")]
        nu_graph: ChemGraph,
        #[serde(rename = "isoTitle")]
        iso_title: String,
        #[serde(rename = "nuTitle")]
        nu_title: String,
    },
    InorganicHalideHydrolysis {
        #[serde(rename = "halideFormula")]
        halide_formula: String,
        #[serde(default, rename = "baseAlkaliSymbol")]
        base_alkali_symbol: Option<String>,
    },
    HydrideQuench {
        #[serde(rename = "hydrideGraph")]
        hydride_graph: ChemGraph,
        #[serde(rename = "proticGraph")]
        protic_graph: ChemGraph,
        #[serde(rename = "proticTitle")]
        protic_title: String,
    },
    InorganicRedox {
        #[serde(rename = "oxGraph")]
        ox_graph: ChemGraph,
        #[serde(rename = "redGraph")]
        red_graph: ChemGraph,
        #[serde(default)]
        solvent: Option<String>,
        #[serde(default, rename = "hasStrongAcid")]
        has_strong_acid: bool,
        #[serde(default, rename = "acidFormula")]
        acid_formula: Option<String>,
    },
    AlkeneEpoxidation {
        #[serde(rename = "alkeneGraph")]
        alkene_graph: ChemGraph,
        #[serde(rename = "peroxyacidGraph")]
        peroxyacid_graph: ChemGraph,
        #[serde(rename = "alkeneTitle")]
        alkene_title: String,
        #[serde(rename = "peroxyacidTitle")]
        peroxyacid_title: String,
    },
    GrignardAddition {
        #[serde(rename = "carbGraph")]
        carb_graph: ChemGraph,
        #[serde(rename = "grignardGraph")]
        grignard_graph: ChemGraph,
        #[serde(rename = "carbTitle")]
        carb_title: String,
        #[serde(rename = "grignardTitle")]
        grignard_title: String,
    },
    ComplexHydrideReduction {
        #[serde(rename = "carbGraph")]
        carb_graph: ChemGraph,
        #[serde(rename = "hydrideGraph")]
        hydride_graph: ChemGraph,
        #[serde(rename = "carbTitle")]
        carb_title: String,
        #[serde(rename = "hydrideTitle")]
        hydride_title: String,
    },
    AromaticSulfonation {
        #[serde(rename = "areneGraph")]
        arene_graph: ChemGraph,
        #[serde(rename = "areneTitle")]
        arene_title: String,
        #[serde(rename = "acidGraph")]
        acid_graph: ChemGraph,
    },
    AromaticHalogenation {
        #[serde(rename = "areneGraph")]
        arene_graph: ChemGraph,
        #[serde(rename = "areneTitle")]
        arene_title: String,
        #[serde(rename = "halogenGraph")]
        halogen_graph: ChemGraph,
        #[serde(default, rename = "catalystTitle")]
        catalyst_title: Option<String>,
    },
    HalogenAzide {
        #[serde(rename = "halogenGraph")]
        halogen_graph: ChemGraph,
        #[serde(rename = "azideGraph")]
        azide_graph: ChemGraph,
        #[serde(rename = "halogenTitle")]
        halogen_title: String,
        #[serde(rename = "azideTitle")]
        azide_title: String,
    },
    ThermalDecarboxylation {
        #[serde(rename = "acidGraph")]
        acid_graph: ChemGraph,
        #[serde(rename = "acidTitle")]
        acid_title: String,
    },
}

#[wasm_bindgen]
pub fn run_product_rewriter_op_json(req_json: &str) -> Result<String, JsValue> {
    let req: ProductRewriterOpRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    let out = match req {
        ProductRewriterOpRequest::IonicPrecipitation { g1, g2, cat_label, an_label, ppt_title } => {
            serde_json::to_string(&build_ionic_precipitation_products(&g1, &g2, &cat_label, &an_label, &ppt_title))
        }
        ProductRewriterOpRequest::EnhancedProtonTransfer {
            acid_graph, acid_proton_atom_id, acid_title, base_graph, base_acceptor_atom_id, base_title,
        } => serde_json::to_string(&build_enhanced_proton_transfer_products(
            &acid_graph, acid_proton_atom_id, &acid_title, &base_graph, base_acceptor_atom_id, &base_title,
        )),
        ProductRewriterOpRequest::AcylSubstitution { elec_graph, nu_graph, elec_title, nu_title } => {
            serde_json::to_string(&build_acyl_substitution_products(&elec_graph, &nu_graph, &elec_title, &nu_title))
        }
        ProductRewriterOpRequest::Sn2 { sub_graph, nu_graph, sub_title, nu_title } => {
            serde_json::to_string(&build_sn2_products(&sub_graph, &nu_graph, &sub_title, &nu_title))
        }
        ProductRewriterOpRequest::AlkeneAddition { alk_graph, elec_graph, alk_title, elec_title } => {
            serde_json::to_string(&build_alkene_addition_products(&alk_graph, &elec_graph, &alk_title, &elec_title))
        }
        ProductRewriterOpRequest::CarbonylReduction { carb_graph, carb_title } => {
            serde_json::to_string(&build_carbonyl_reduction_products(&carb_graph, &carb_title))
        }
        ProductRewriterOpRequest::SelectiveAlcoholOxidation {
            alc_graph, alc_title, ox_title, require_activated, ox_kind,
        } => {
            let kind_str = if ox_kind.is_empty() { "generic" } else { ox_kind.as_str() };
            let res = build_selective_alcohol_oxidation_products(
                &alc_graph, &alc_title, &ox_title, require_activated, kind_str,
            )
            .map(|(products, is_aldehyde, site_kind)| {
                serde_json::json!({
                    "products": products,
                    "isAldehyde": is_aldehyde,
                    "siteKind": site_kind,
                })
            });
            serde_json::to_string(&res)
        }
        ProductRewriterOpRequest::CarbonylAddition { carb_graph, nu_graph, carb_title, nu_title } => {
            serde_json::to_string(&build_carbonyl_addition_products(&carb_graph, &nu_graph, &carb_title, &nu_title))
        }
        ProductRewriterOpRequest::DielsAlder { diene_graph, dienophile_graph, diene_title, dienophile_title } => {
            serde_json::to_string(&build_diels_alder_products(&diene_graph, &dienophile_graph, &diene_title, &dienophile_title))
        }
        ProductRewriterOpRequest::MichaelAddition { enone_graph, nu_graph, enone_title, nu_title } => {
            serde_json::to_string(&build_michael_addition_products(&enone_graph, &nu_graph, &enone_title, &nu_title))
        }
        ProductRewriterOpRequest::VilsmeierAmideActivation { electrophile_formula } => {
            serde_json::to_string(&build_vilsmeier_amide_activation_products(&electrophile_formula))
        }
        ProductRewriterOpRequest::IsocyanateAddition { iso_graph, nu_graph, iso_title, nu_title } => {
            let res = build_isocyanate_addition_products(&iso_graph, &nu_graph, &iso_title, &nu_title)
                .map(|(products, kind)| serde_json::json!({ "products": products, "kind": kind }));
            serde_json::to_string(&res)
        }
        ProductRewriterOpRequest::InorganicHalideHydrolysis { halide_formula, base_alkali_symbol } => {
            let res = build_inorganic_halide_hydrolysis_products(&halide_formula, base_alkali_symbol.as_deref())
                .map(|products| serde_json::json!({ "products": products }));
            serde_json::to_string(&res)
        }
        ProductRewriterOpRequest::HydrideQuench { hydride_graph, protic_graph, protic_title } => {
            serde_json::to_string(&build_hydride_quench_products(&hydride_graph, &protic_graph, &protic_title))
        }
        ProductRewriterOpRequest::InorganicRedox { ox_graph, red_graph, solvent, has_strong_acid, acid_formula } => {
            serde_json::to_string(&build_inorganic_redox_products(
                &ox_graph, &red_graph, solvent.as_deref(), has_strong_acid, acid_formula.as_deref(),
            ))
        }
        ProductRewriterOpRequest::AlkeneEpoxidation { alkene_graph, peroxyacid_graph, alkene_title, peroxyacid_title } => {
            serde_json::to_string(&build_alkene_epoxidation_products(&alkene_graph, &peroxyacid_graph, &alkene_title, &peroxyacid_title))
        }
        ProductRewriterOpRequest::GrignardAddition { carb_graph, grignard_graph, carb_title, grignard_title } => {
            serde_json::to_string(&build_grignard_addition_products(&carb_graph, &grignard_graph, &carb_title, &grignard_title))
        }
        ProductRewriterOpRequest::ComplexHydrideReduction { carb_graph, hydride_graph, carb_title, hydride_title } => {
            serde_json::to_string(&build_complex_hydride_reduction_products(&carb_graph, &hydride_graph, &carb_title, &hydride_title))
        }
        ProductRewriterOpRequest::AromaticSulfonation { arene_graph, arene_title, acid_graph } => {
            serde_json::to_string(&build_aromatic_sulfonation_products(&arene_graph, &arene_title, &acid_graph))
        }
        ProductRewriterOpRequest::AromaticHalogenation { arene_graph, arene_title, halogen_graph, catalyst_title } => {
            serde_json::to_string(&build_aromatic_halogenation_products(
                &arene_graph, &arene_title, &halogen_graph, catalyst_title.as_deref(),
            ))
        }
        ProductRewriterOpRequest::HalogenAzide { halogen_graph, azide_graph, halogen_title, azide_title } => {
            serde_json::to_string(&build_halogen_azide_products(&halogen_graph, &azide_graph, &halogen_title, &azide_title))
        }
        ProductRewriterOpRequest::ThermalDecarboxylation { acid_graph, acid_title } => {
            let res = build_thermal_decarboxylation_products(&acid_graph, &acid_title)
                .map(|(products, kind)| serde_json::json!({ "products": products, "kind": kind }));
            serde_json::to_string(&res)
        }
    };
    out.map_err(to_js_err)
}

#[wasm_bindgen]
pub fn sandbox_wavelength_to_light_mode_str(nm: f64) -> String {
    let opt = if nm.is_finite() && nm > 0.0 { Some(nm) } else { None };
    wavelength_to_light_mode_core(opt).to_string()
}

#[wasm_bindgen]
pub fn sandbox_light_mode_to_wavelength_num(mode: &str) -> f64 {
    light_mode_to_default_wavelength_core(Some(mode)).unwrap_or(0.0)
}

#[wasm_bindgen]
pub fn sandbox_normalize_light_mode_str(raw: &str) -> String {
    normalize_light_mode_core(Some(raw)).to_string()
}

#[wasm_bindgen]
pub fn sandbox_normalize_conditions_json(raw_json: &str) -> Result<String, JsValue> {
    let cond: SandboxCondCore = serde_json::from_str(raw_json).map_err(to_js_err)?;
    serde_json::to_string(&normalize_sandbox_conditions_core(&cond)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn sandbox_check_edge_conservation_json(
    r_graphs_json: &str,
    p_graphs_json: &str,
    r_coeffs_json: &str,
    p_coeffs_json: &str,
) -> Result<String, JsValue> {
    let r: Vec<ChemGraph> = serde_json::from_str(r_graphs_json).map_err(to_js_err)?;
    let p: Vec<ChemGraph> = serde_json::from_str(p_graphs_json).map_err(to_js_err)?;
    let rc: Vec<i32> = serde_json::from_str(r_coeffs_json).map_err(to_js_err)?;
    let pc: Vec<i32> = serde_json::from_str(p_coeffs_json).map_err(to_js_err)?;
    serde_json::to_string(&check_edge_conservation_core(&r, &p, &rc, &pc)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn sandbox_score_multi_pair_i32(text: &str) -> i32 {
    score_multi_pair_label_core(text)
}

#[wasm_bindgen]
pub fn sandbox_pressure_dg_corr_num(
    r_formulas_json: &str,
    p_formulas_json: &str,
    temp_k: f64,
    pressure_bar: f64,
) -> Result<f64, JsValue> {
    let rf: Vec<String> = serde_json::from_str(r_formulas_json).map_err(to_js_err)?;
    let pf: Vec<String> = serde_json::from_str(p_formulas_json).map_err(to_js_err)?;
    Ok(compute_pressure_dg_correction_core(&rf, &pf, temp_k, pressure_bar))
}

#[wasm_bindgen]
pub fn sandbox_has_hyper_reactive_bool(graph_json: &str) -> Result<bool, JsValue> {
    let g: ChemGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
    Ok(has_hyper_reactive_group_core(&g))
}

#[wasm_bindgen]
pub fn sandbox_check_surface_passivation_json(req_json: &str) -> Result<String, JsValue> {
    let req: SandboxChannelRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&check_surface_passivation_core(&req.nodes, &req.cond)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn sandbox_try_lewis_adduct_json(req_json: &str) -> Result<String, JsValue> {
    let req: SandboxChannelRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&try_lewis_adduct_core(&req.nodes, &req.cond)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn sandbox_try_thiosulfinate_json(req_json: &str) -> Result<String, JsValue> {
    let req: SandboxChannelRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&try_thiosulfinate_alkaline_cleavage_core(&req.nodes, &req.cond)).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn sandbox_try_haber_bosch_json(req_json: &str) -> Result<String, JsValue> {
    let req: SandboxChannelRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&try_haber_bosch_core(&req.nodes, &req.cond, req.inferred_catalyst.as_deref())).map_err(to_js_err)
}

#[wasm_bindgen]
pub fn sandbox_try_classic_channel_json(req_json: &str) -> Result<String, JsValue> {
    let req: SandboxChannelRequest = serde_json::from_str(req_json).map_err(to_js_err)?;
    serde_json::to_string(&try_classic_sandbox_channel_core(&req.nodes, &req.cond, req.conflict_banner.as_deref())).map_err(to_js_err)
}
