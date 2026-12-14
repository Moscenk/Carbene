//! WebAssembly (`wasm-bindgen`) bridge exposing `chem-core` to the browser Web Demo and Vite frontend.

use chem_core::{
    apply_curved_arrows, evaluate_18e_rule, export_acs_svg, export_latex_chemfig, parse_multi_sdf,
    parse_v2000_molfile, recompute_stoich_dag, refresh_l1_overlays, CanvasDocument, ChemGraph,
    CurvedArrowOp, GraphSummary,
};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct AnalyzeResponse {
    graph: ChemGraph,
    summary: GraphSummary,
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
