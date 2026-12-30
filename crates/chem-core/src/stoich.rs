//! Pure-Rust stoichiometry & weighing plan workbench engine.
//!
//! Single source of truth for `src/kernel/stoichWorkbench.ts`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use crate::descriptors::compute_summary;
use crate::green_chem::evaluate_route_green_metrics;
use crate::stoich_dag::{CanvasDocument, StoichEntry};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeighingOverride {
    pub purity_pct: Option<f64>,
    pub density_g_ml: Option<f64>,
    pub molarity_m: Option<f64>,
    pub equiv: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeighingPlanOptions {
    pub scale_mode: String, // "product_mass_g" | "limiting_mmol"
    pub target_value: f64,
    #[serde(default)]
    pub overrides: HashMap<String, WeighingOverride>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeighingRow {
    pub key: String,
    pub node_id: String,
    pub role: String, // "reactant" | "product"
    pub title: String,
    pub formula: String,
    pub mw: f64,
    pub coeff: f64,
    pub equiv: f64,
    pub is_limiting: bool,
    pub mmol: f64,
    pub purity_pct: f64,
    pub density_g_ml: Option<f64>,
    pub molarity_m: Option<f64>,
    pub pure_mass_g: f64,
    pub gross_mass_g: f64,
    pub gross_mass_mg: f64,
    pub volume_ml: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeighingStepPlan {
    pub step_number: usize,
    pub edge_id: String,
    pub conditions: String,
    pub yield_pct: f64,
    pub limiting_node_id: String,
    pub limiting_mmol: f64,
    pub reactants: Vec<WeighingRow>,
    pub products: Vec<WeighingRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteWeighingPlan {
    pub scale_mode: String,
    pub target_value: f64,
    pub overall_yield_pct: f64,
    pub atom_economy_pct: f64,
    pub steps: Vec<WeighingStepPlan>,
}

pub fn guess_density_g_ml(title: &str, formula: &str) -> Option<f64> {
    let t = title.to_lowercase();
    let f = formula.to_lowercase();
    let has = |keys: &[&str]| keys.iter().any(|k| t.contains(k) || f.contains(k));
    if title.trim() == "水" || formula.trim().eq_ignore_ascii_case("H2O") || formula.trim() == "H₂O" {
        return Some(1.0);
    }
    if has(&["乙醇", "ethanol", "etoh"]) { return Some(0.789); }
    if has(&["甲醇", "methanol", "meoh"]) { return Some(0.792); }
    if has(&["四氢呋喃", "thf"]) { return Some(0.889); }
    if has(&["二氯甲烷", "dcm", "ch2cl2"]) { return Some(1.325); }
    if has(&["氯仿", "chcl3"]) { return Some(1.489); }
    if has(&["甲苯", "toluene"]) { return Some(0.867); }
    if has(&["benzene"]) || (t.contains('苯') && !t.contains("苯甲") && !t.contains("苯磺") && !t.contains("苯乙") && !t.contains("苯胺")) {
        return Some(0.876);
    }
    if has(&["浓硫酸", "硫酸", "h2so4", "h₂so₄"]) { return Some(1.84); }
    if has(&["浓硝酸", "硝酸", "hno3"]) { return Some(1.41); }
    if has(&["乙酸乙酯", "etoac"]) { return Some(0.902); }
    if has(&["乙酸", "醋酸", "acoh", "ch3cooh"]) { return Some(1.049); }
    if has(&["三乙胺", "et3n", "tea"]) { return Some(0.726); }
    if has(&["dmf", "二甲基甲酰胺"]) { return Some(0.944); }
    if has(&["dmso", "二甲基亚砜"]) { return Some(1.10); }
    if has(&["丙酮", "acetone"]) { return Some(0.784); }
    if has(&["液溴", "溴素", "br2"]) { return Some(3.12); }
    if has(&["吡啶", "pyridine"]) { return Some(0.982); }
    if has(&["乙腈", "mecn", "acetonitrile"]) { return Some(0.786); }
    if has(&["正己烷", "hexane"]) { return Some(0.659); }
    if has(&["苯胺", "aniline"]) { return Some(1.022); }
    if has(&["1-溴丁烷", "溴丁烷"]) { return Some(1.276); }
    None
}

fn r1(v: f64) -> f64 { (v * 10.0).round() / 10.0 }
fn r2(v: f64) -> f64 { (v * 100.0).round() / 100.0 }
fn r3(v: f64) -> f64 { (v * 1000.0).round() / 1000.0 }
fn r4(v: f64) -> f64 { (v * 10000.0).round() / 10000.0 }

pub fn build_route_weighing_plan(doc: &CanvasDocument, options: &WeighingPlanOptions) -> RouteWeighingPlan {
    let green = evaluate_route_green_metrics(doc, None);
    let overall_yield_pct = green.as_ref().map(|g| g.overall_yield_pct).unwrap_or(100.0);
    let atom_economy_pct = green.as_ref().map(|g| g.atom_economy_pct).unwrap_or(100.0);
    let target_val = if options.target_value.is_finite() {
        options.target_value.max(1e-4)
    } else {
        10.0
    };
    if doc.edges.is_empty() {
        return RouteWeighingPlan {
            scale_mode: options.scale_mode.clone(),
            target_value: target_val,
            overall_yield_pct,
            atom_economy_pct,
            steps: Vec::new(),
        };
    }

    let node_map: HashMap<&str, _> = doc.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    let mut step1_lim_mmol = target_val;
    if options.scale_mode == "product_mass_g" {
        if let Some(last) = doc.edges.last() {
            let prod_mw = last
                .products
                .first()
                .and_then(|p| node_map.get(p.node_id.as_str()))
                .map(|n| compute_summary(&n.graph).exact_mass.max(1.0))
                .unwrap_or(100.0);
            let mut needed = (target_val * 1000.0) / prod_mw;
            for e in doc.edges.iter().rev() {
                let y = (e.yield_percent / 100.0).max(0.05);
                let lim_r = e.reactants.iter().find(|r| r.is_limiting).or_else(|| e.reactants.first());
                let r_c = lim_r.map(|r| r.coeff).unwrap_or(1.0).max(1e-3);
                let p_c = e.products.first().map(|p| p.coeff).unwrap_or(1.0).max(1e-3);
                needed = (needed / y) * (r_c / p_c);
            }
            step1_lim_mmol = needed;
        }
    }

    let mut steps = Vec::with_capacity(doc.edges.len());
    let mut carried: HashMap<String, f64> = HashMap::new();

    for (idx, edge) in doc.edges.iter().enumerate() {
        let yield_pct = edge.yield_percent.clamp(1.0, 100.0);
        let lim_entry = edge.reactants.iter().find(|r| r.is_limiting).or_else(|| edge.reactants.first());
        let lim_id = lim_entry.map(|r| r.node_id.clone()).unwrap_or_default();
        let lim_coeff = lim_entry.map(|r| r.coeff).unwrap_or(1.0).max(1e-3);
        let mut lim_mmol = if idx == 0 {
            step1_lim_mmol
        } else {
            carried.get(&lim_id).copied().unwrap_or(step1_lim_mmol)
        };
        if lim_mmol <= 0.0 {
            lim_mmol = step1_lim_mmol;
        }

        let build_row = |entry: &StoichEntry, role: &str| -> WeighingRow {
            let node = node_map.get(entry.node_id.as_str()).copied();
            let sum = node.map(|n| compute_summary(&n.graph));
            let mw = sum.as_ref().map(|s| s.exact_mass).unwrap_or(100.0).max(1.0);
            let formula = sum.as_ref().map(|s| s.formula.clone()).unwrap_or_else(|| "—".to_string());
            let title = node.map(|n| n.title.clone()).unwrap_or_else(|| entry.node_id.clone());
            let key = format!("{}:{}", edge.id, entry.node_id);
            let ov = options.overrides.get(&key);
            let coeff = entry.coeff.max(1e-3);
            let is_lim = role == "reactant" && entry.node_id == lim_id;
            let default_equiv = if entry.equiv > 0.0 { entry.equiv } else { coeff / lim_coeff };
            let equiv = if role == "reactant" {
                ov.and_then(|o| o.equiv).unwrap_or(default_equiv).max(0.01)
            } else {
                coeff / lim_coeff
            };
            let mmol = if role == "reactant" {
                if is_lim { lim_mmol } else { lim_mmol * equiv }
            } else {
                lim_mmol * (coeff / lim_coeff) * (yield_pct / 100.0)
            };
            let purity_pct = ov.and_then(|o| o.purity_pct).unwrap_or(100.0).clamp(1.0, 100.0);
            let pure_mass_g = (mmol * mw) / 1000.0;
            let gross_mass_g = pure_mass_g / (purity_pct / 100.0);
            let gross_mass_mg = gross_mass_g * 1000.0;
            let density = ov.and_then(|o| o.density_g_ml).or_else(|| guess_density_g_ml(&title, &formula));
            let molarity = ov.and_then(|o| o.molarity_m).filter(|&m| m > 0.0);
            let volume_ml = if let Some(m) = molarity {
                Some(mmol / m)
            } else {
                density.filter(|&d| d > 0.0).map(|d| gross_mass_g / d)
            };
            WeighingRow {
                key,
                node_id: entry.node_id.clone(),
                role: role.to_string(),
                title,
                formula,
                mw: r2(mw),
                coeff,
                equiv: r3(equiv),
                is_limiting: is_lim,
                mmol: r3(mmol),
                purity_pct,
                density_g_ml: density,
                molarity_m: molarity,
                pure_mass_g: r4(pure_mass_g),
                gross_mass_g: r4(gross_mass_g),
                gross_mass_mg: r1(gross_mass_mg),
                volume_ml: volume_ml.map(r3),
            }
        };

        let reactants: Vec<WeighingRow> = edge.reactants.iter().map(|r| build_row(r, "reactant")).collect();
        let products: Vec<WeighingRow> = edge.products.iter().map(|p| build_row(p, "product")).collect();
        let mut next_carried = HashMap::new();
        for p in &products {
            next_carried.insert(p.node_id.clone(), p.mmol);
        }
        carried = next_carried;

        steps.push(WeighingStepPlan {
            step_number: idx + 1,
            edge_id: edge.id.clone(),
            conditions: if edge.reagents_text.is_empty() { "常规条件".to_string() } else { edge.reagents_text.clone() },
            yield_pct,
            limiting_node_id: lim_id,
            limiting_mmol: r3(lim_mmol),
            reactants,
            products,
        });
    }

    RouteWeighingPlan {
        scale_mode: options.scale_mode.clone(),
        target_value: target_val,
        overall_yield_pct,
        atom_economy_pct,
        steps,
    }
}
