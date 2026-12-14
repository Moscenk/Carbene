//! WebAssembly (`wasm-bindgen`) bridge exposing `chem-core` to the browser Web Demo and Vite frontend.

use chem_core::{
    apply_curved_arrows, assign_cip_labels, canonicalize_tautomer, compute_extended_descriptors,
    compute_morgan_ecfp4, detect_functional_groups, evaluate_18e_rule, export_acs_svg,
    export_cdxml, export_latex_chemfig, generate_2d_coords, generate_3d_conformer, parse_cdxml,
    parse_multi_sdf, parse_smiles, parse_v2000_molfile, parse_v3000_molfile,
    perceive_rings_and_aromaticity, predict_spectroscopy, recompute_stoich_dag,
    refresh_l1_overlays, smarts_match, to_canonical_smiles, CanvasDocument, ChemGraph,
    Conformer3DReport, CurvedArrowOp, GraphSummary, MolTopology,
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
