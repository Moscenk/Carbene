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
};
use serde::Serialize;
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
