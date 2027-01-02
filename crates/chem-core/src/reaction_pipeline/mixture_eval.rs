//! Pure-Rust Layer 0–2 mixture reactivity funnel (`mixture_eval.rs`).
//!
//! Single source of truth for `evaluateMixtureReactivityLocal` in
//! `src/kernel/propertyReactivityEngine.ts`. Executes profiling, Stage 1 gating,
//! all 12+ conserved reaction channels, kinetics, solvent recommendation, and
//! curved-arrow suggestions in a single Rust pass (zero JS↔WASM round-trips).
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::graph::{BondStereo, ChemGraph};
use crate::inorganic_ops::{evaluate_nernst_acid_redox_core, NernstAcidRedoxRequest};
use crate::reaction_pipeline::kinetics_bep::{
    build_kinetic_from_barrier_core, estimate_kinetic_barrier_bep_core, KineticAssessmentCore,
};
use crate::reaction_pipeline::product_rewriter::{
    build_enhanced_proton_transfer_products, build_full_ion_pair_graph,
    build_ionic_precipitation_products, build_standard_small_graph, has_isocyanate_group,
    insoluble_pair_title_pub, mk_atom_pub, mk_bond_pub, mk_prod, mk_raw_pub,
    PathwayProductSpecCore,
};
use crate::reaction_pipeline::product_rewriter_ops::{
    build_acyl_substitution_products, build_alkene_addition_products,
    build_alkene_epoxidation_products, build_aromatic_halogenation_products,
    build_aromatic_sulfonation_products, build_carbonyl_addition_products,
    build_carbonyl_reduction_products, build_complex_hydride_reduction_products,
    build_diels_alder_products, build_grignard_addition_products, build_halogen_azide_products,
    build_hydride_quench_products, build_inorganic_halide_hydrolysis_products,
    build_inorganic_redox_products, build_isocyanate_addition_products,
    build_michael_addition_products, build_selective_alcohol_oxidation_products,
    build_sn2_products, build_thermal_decarboxylation_products,
    build_vilsmeier_amide_activation_products,
};
use crate::reaction_pipeline::solvent_advisor::{
    recommend_optimal_solvent_core, SolventRecCore, SolventRecRequest,
};
use crate::reaction_pipeline::species_profiler::{
    profile_species_batch_core, propose_curved_arrows_core, CurvedArrowSuggestionCore,
    ProfilerNodeInput, SpeciesReactivityProfileCore,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MixtureEvalRequest {
    pub nodes: Vec<ProfilerNodeInput>,
    pub solvent: String,
    #[serde(default = "default_temp_k")]
    pub temp_k: f64,
    #[serde(default)]
    pub catalyst: String,
    #[serde(default)]
    pub equiv: Option<f64>,
    #[serde(default)]
    pub pressure_bar: Option<f64>,
    #[serde(default)]
    pub light_mode: Option<String>,
    #[serde(default)]
    pub wavelength_nm: Option<f64>,
    #[serde(default)]
    pub voltage_v: Option<f64>,
}

fn default_temp_k() -> f64 {
    298.15
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrecatalystStepCore {
    pub title: String,
    pub step_label: String,
    pub reagents_text: String,
    pub reactant_node_ids: Vec<String>,
    pub reactant_coeffs: Vec<i32>,
    pub product: PathwayProductSpecCore,
    pub product_coeff: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PropertyPathwayCore {
    pub title: String,
    pub reaction_class: String,
    pub severity: String,
    pub confidence_tier: String,
    pub summary: String,
    pub delta_g_kj_mol: Option<f64>,
    pub kinetics: Option<KineticAssessmentCore>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub products: Option<Vec<PathwayProductSpecCore>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reactant_coeffs: Option<Vec<i32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub balanced_equation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub participating_node_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub catalyst_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub precatalyst_step: Option<PrecatalystStepCore>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub implicit_solvent_graphs: Option<Vec<ChemGraph>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stage1GateVerdictCore {
    pub kind: String,
    pub title: String,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_g_kj_mol: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_g_dagger_kj_mol: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub half_life_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MixtureReactivityReportCore {
    pub confidence_tier: String,
    pub profiles: Vec<SpeciesReactivityProfileCore>,
    pub pathways: Vec<PropertyPathwayCore>,
    pub curved_arrow_suggestions: Vec<CurvedArrowSuggestionCore>,
    pub warnings: Vec<String>,
    pub recommended_solvent: SolventRecCore,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage1_verdict: Option<Stage1GateVerdictCore>,
}

fn contains_any(text: &str, keys: &[&str]) -> bool {
    let tl = text.to_lowercase();
    keys.iter().any(|k| tl.contains(k))
}

fn is_peroxyacid_graph(g: &ChemGraph) -> bool {
    for o1 in &g.atoms {
        if o1.atomic_num != 8 || o1.formal_charge != 0 {
            continue;
        }
        let nbs: Vec<_> = g
            .bonds
            .iter()
            .filter(|b| b.from == o1.id || b.to == o1.id)
            .filter_map(|b| {
                let to = if b.from == o1.id { b.to } else { b.from };
                g.atoms.iter().find(|a| a.id == to).map(|a| (a, b.order))
            })
            .collect();
        let has_h = o1.implicit_h > 0 || nbs.iter().any(|(a, _)| a.atomic_num == 1);
        let heavy: Vec<_> = nbs.into_iter().filter(|(a, _)| a.atomic_num != 1).collect();
        if !has_h || heavy.len() != 1 || heavy[0].1 != 1 || heavy[0].0.atomic_num != 8 {
            continue;
        }
        let o2_id = heavy[0].0.id;
        for b in &g.bonds {
            let cid = if b.from == o2_id && b.to != o1.id {
                Some(b.to)
            } else if b.to == o2_id && b.from != o1.id {
                Some(b.from)
            } else {
                None
            };
            let Some(cid) = cid else { continue; };
            if g.atoms.iter().any(|a| a.id == cid && a.atomic_num == 6) {
                let has_cblo = g.bonds.iter().any(|cb| {
                    cb.order == 2
                        && (cb.from == cid || cb.to == cid)
                        && g.atoms.iter().any(|oa| (oa.id == cb.from || oa.id == cb.to) && oa.atomic_num == 8)
                });
                if has_cblo {
                    return true;
                }
            }
        }
    }
    false
}

fn is_low_valent_reductant(p: &SpeciesReactivityProfileCore) -> bool {
    matches!(
        p.formula.as_str(),
        "FeH2O2" | "FeO" | "FeS" | "FeCl2" | "Cl2Fe" | "FeO4S" | "FeSO4"
            | "Cu2O" | "CuCl" | "ClCu" | "SnCl2" | "Cl2Sn" | "SnO"
            | "MnO" | "MnH2O2" | "CrCl2" | "Na2O3S" | "Na2SO3" | "Na2O3S2"
            | "H2S" | "Na2S" | "K2S" | "IK" | "INa" | "KI" | "NaI"
    ) || contains_any(&p.title, &["亚铁", "fe(ii)", "亚锡", "亚铜", "亚硫", "硫代硫酸", "硫化"])
        || p.anions.iter().any(|an| matches!(an.as_str(), "I-" | "S2-" | "S^2-" | "SO3 2-" | "S2O3 2-"))
        || p.cations.iter().any(|ca| matches!(ca.as_str(), "Fe2+" | "Cu+" | "Sn2+"))
}

fn is_poly_metal_hydroxide(formula: &str) -> bool {
    matches!(
        formula,
        "FeH2O2" | "FeH3O3" | "AlH3O3" | "CuH2O2" | "H2O2Zn" | "H2MgO2" | "CaH2O2" | "BaH2O2" | "BeH2O2"
    )
}

fn is_conc_acid_title(title: &str) -> bool {
    contains_any(title, &["浓", "conc", "发烟"])
}

fn is_dmf_profile(p: &SpeciesReactivityProfileCore) -> bool {
    p.formula == "C3H7NO" && contains_any(&p.title, &["二甲基甲酰胺", "dmf", "dimethylformamide"])
}

fn is_vilsmeier_elec_formula(f: &str) -> bool {
    matches!(f, "C2F6O5S2" | "Cl3OP" | "Cl2OS" | "C2Cl2O2")
}

fn has_conc_h2so4_or_carboxyl_only(profiles: &[SpeciesReactivityProfileCore], solvent_is_protic: bool) -> bool {
    let has_water = profiles.iter().any(|p| p.is_water);
    if has_water || solvent_is_protic {
        return false;
    }
    let protics: Vec<_> = profiles.iter().filter(|p| p.contains_protic_or_water).collect();
    if protics.is_empty() {
        return false;
    }
    protics.iter().all(|p| {
        !p.is_water
            && !p.anions.iter().any(|a| a == "OH-")
            && p.pka_acid.map(|pk| pk <= 6.0).unwrap_or(false)
            && p.carbon_count >= 1
            && p.formula.contains('O')
    })
}

fn build_precat_graph(metal_z: u8, hal_z: u8, valence: u8, id: &str) -> ChemGraph {
    let mut g = if valence == 2 {
        mk_raw_pub(
            id.to_string(),
            vec![
                mk_atom_pub(1, metal_z, 0, 0, 0.0, 0.0),
                mk_atom_pub(2, hal_z, 0, 0, -56.0, 0.0),
                mk_atom_pub(3, hal_z, 0, 0, 56.0, 0.0),
            ],
            vec![
                mk_bond_pub(1, 1, 2, 1, BondStereo::None),
                mk_bond_pub(2, 1, 3, 1, BondStereo::None),
            ],
        )
    } else {
        mk_raw_pub(
            id.to_string(),
            vec![
                mk_atom_pub(1, metal_z, 0, 0, 0.0, 0.0),
                mk_atom_pub(2, hal_z, 0, 0, 0.0, 52.0),
                mk_atom_pub(3, hal_z, 0, 0, -45.0, -26.0),
                mk_atom_pub(4, hal_z, 0, 0, 45.0, -26.0),
            ],
            vec![
                mk_bond_pub(1, 1, 2, 1, BondStereo::None),
                mk_bond_pub(2, 1, 3, 1, BondStereo::None),
                mk_bond_pub(3, 1, 4, 1, BondStereo::None),
            ],
        )
    };
    refresh_l1_overlays(&mut g);
    g
}

fn norm_elec_species(s: &str) -> String {
    s.trim()
        .replace([' ', '^', '[', ']'], "")
        .replace('⁻', "-")
        .replace('⁺', "+")
        .replace('₂', "2")
        .replace('₃', "3")
        .replace('₄', "4")
        .replace('₆', "6")
        .replace('₇', "7")
        .replace('₈', "8")
}

fn graph_species_key(g: &ChemGraph) -> String {
    let summary = compute_summary(g);
    let net_q: i32 = g.atoms.iter().map(|a| i32::from(a.formal_charge)).sum();
    let base = summary.formula;
    if net_q == 0 {
        base
    } else if net_q == 1 {
        format!("{base}+")
    } else if net_q == -1 {
        format!("{base}-")
    } else if net_q > 1 {
        format!("{base}{net_q}+")
    } else {
        format!("{base}{}-", -net_q)
    }
}

fn species_to_smiles_elec(species: &str) -> Option<String> {
    let norm = norm_elec_species(species);
    let mapped: Option<&str> = match norm.as_str() {
        "H2" => Some("[H][H]"),
        "O2" => Some("O=O"),
        "O3" => Some("[O-]=[O+]=O"),
        "H2O" => Some("O"),
        "H2O2" => Some("OO"),
        "H+" => Some("[H+]"),
        "OH-" => Some("[OH-]"),
        "HO2-" => Some("[O-]O"),
        "F2" => Some("FF"),
        "Cl2" => Some("ClCl"),
        "Br2" => Some("BrBr"),
        "I2" => Some("II"),
        "I3-" => Some("I[I-]I"),
        "F-" => Some("[F-]"),
        "Cl-" => Some("[Cl-]"),
        "Br-" => Some("[Br-]"),
        "I-" => Some("[I-]"),
        "ClO-" => Some("[O-]Cl"),
        "HClO" => Some("OCl"),
        "ClO3-" => Some("[O-]Cl(=O)=O"),
        "ClO4-" => Some("[O-]Cl(=O)(=O)=O"),
        "BrO3-" => Some("[O-]Br(=O)=O"),
        "IO3-" => Some("[O-]I(=O)=O"),
        "MnO4-" => Some("[O-][Mn](=O)(=O)=O"),
        "MnO42-" => Some("[O-][Mn](=O)(=O)[O-]"),
        "MnO2" => Some("O=[Mn]=O"),
        "Cr2O72-" => Some("[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]"),
        "CrO42-" => Some("[O-][Cr](=O)(=O)[O-]"),
        "Cr(OH)3" => Some("O[Cr](O)O"),
        "NO3-" => Some("[O-][N+](=O)[O-]"),
        "NO2" => Some("[O-][N+]=O"),
        "NO" => Some("[N]=O"),
        "HNO2" => Some("ON=O"),
        "SO42-" => Some("[O-]S(=O)(=O)[O-]"),
        "SO2" => Some("O=S=O"),
        "S2O82-" => Some("[O-]S(=O)(=O)OOS(=O)(=O)[O-]"),
        "S4O62-" => Some("[O-]S(=O)(=O)SSS(=O)(=O)[O-]"),
        "S2O32-" => Some("[O-]S(=O)(=S)[O-]"),
        "S" => Some("[S]"),
        "H2S" => Some("S"),
        "CO2" => Some("O=C=O"),
        "H2C2O4" => Some("OC(=O)C(=O)O"),
        "HCOOH" => Some("OC=O"),
        "H3AsO4" => Some("O=[As](O)(O)O"),
        "H3AsO3" => Some("O[As](O)O"),
        "PbO2" => Some("O=[Pb]=O"),
        "PbSO4" => Some("[Pb+2].[O-]S(=O)(=O)[O-]"),
        "AgCl" => Some("[Ag+].[Cl-]"),
        "Mg(OH)2" => Some("[Mg+2].[OH-].[OH-]"),
        "Al(OH)4-" => Some("O[Al-](O)(O)O"),
        "Zn(OH)42-" => Some("O[Zn-2](O)(O)O"),
        "Fe(CN)63-" => Some("N#C[Fe-3](C#N)(C#N)(C#N)(C#N)C#N"),
        "Fe(CN)64-" => Some("N#C[Fe-4](C#N)(C#N)(C#N)(C#N)C#N"),
        "PtCl42-" => Some("Cl[Pt-2](Cl)(Cl)Cl"),
        "AuCl4-" => Some("Cl[Au-](Cl)(Cl)Cl"),
        "Hg22+" => Some("[Hg+][Hg+]"),
        _ => None,
    };
    if let Some(s) = mapped {
        return Some(s.to_string());
    }
    // Generic monatomic metal / ion parser (e.g. "Fe3+", "Cu2+", "Cu", "Zn2+", "Ag+", "Ce4+")
    let bytes = norm.as_bytes();
    if bytes.is_empty() || !bytes[0].is_ascii_uppercase() {
        return None;
    }
    let elem_len = if bytes.len() >= 2 && bytes[1].is_ascii_lowercase() { 2 } else { 1 };
    let elem = &norm[..elem_len];
    let rest = &norm[elem_len..];
    if rest.is_empty() {
        return Some(format!("[{elem}]"));
    }
    if rest == "+" {
        return Some(format!("[{elem}+]"));
    }
    if rest == "-" {
        return Some(format!("[{elem}-]"));
    }
    if let Some(mag) = rest.strip_suffix('+') {
        if mag.chars().all(|c| c.is_ascii_digit()) && !mag.is_empty() {
            return Some(format!("[{elem}+{mag}]"));
        }
    }
    if let Some(mag) = rest.strip_suffix('-') {
        if mag.chars().all(|c| c.is_ascii_digit()) && !mag.is_empty() {
            return Some(format!("[{elem}-{mag}]"));
        }
    }
    None
}

fn evaluate_electrochemical_pathway(
    nodes: &[ProfilerNodeInput],
    solvent: &str,
    temp_k: f64,
    v_app: f64,
) -> Option<PropertyPathwayCore> {
    if nodes.is_empty() {
        return None;
    }
    let node_keys: Vec<String> = nodes.iter().map(|n| norm_elec_species(&graph_species_key(&n.graph))).collect();
    let has_acid = node_keys.iter().any(|k| matches!(k.as_str(), "H+" | "H3O+" | "HCl" | "H2SO4" | "HNO3"));
    let has_base = node_keys.iter().any(|k| matches!(k.as_str(), "OH-" | "NaOH" | "KOH"));
    let ph = if has_acid { 1.0 } else if has_base { 13.0 } else { 7.0 };
    let is_water_only = nodes.len() == 1 && node_keys[0] == "H2O";

    // 1. Pure water electrolysis at |V| >= 1.23 V
    if is_water_only && v_app.abs() >= 1.229 {
        let h2 = crate::smiles::parse_smiles("[H][H]", "elec_h2").ok()?;
        let o2 = crate::smiles::parse_smiles("O=O", "elec_o2").ok()?;
        let dg = -4.0 * 96.485_332 * (v_app.abs() - 1.229);
        let dg_r = (dg * 10.0).round() / 10.0;
        return Some(PropertyPathwayCore {
            title: format!("水的电解（外加电压 {:+.2} V）", v_app),
            reaction_class: "electrolysis".into(),
            severity: "info".into(),
            confidence_tier: "high".into(),
            summary: format!(
                "外加电压 {:+.2} V 超过水的理论分解电压（E° = 1.229 V），阴极析氢（2 H₂O + 2 e⁻ → H₂↑ + 2 OH⁻）、阳极析氧（2 H₂O → O₂↑ + 4 H⁺ + 4 e⁻），总反应 2 H₂O → 2 H₂↑ + O₂↑。",
                v_app
            ),
            delta_g_kj_mol: Some(dg_r),
            kinetics: Some(build_kinetic_from_barrier_core("electrolysis", dg_r, 45.0, temp_k)),
            products: Some(vec![
                mk_prod(h2, "H₂".into(), 2, Some(false), Some("阴极析氢产物".into()), None),
                mk_prod(o2, "O₂".into(), 1, Some(false), Some("阳极析氧产物".into()), None),
            ]),
            reactant_coeffs: Some(vec![2]),
            balanced_equation: Some("2 H2O --通电--> 2 H2 + O2".into()),
            participating_node_ids: Some(nodes.iter().map(|n| n.id.clone()).collect()),
            catalyst_ids: None,
            precatalyst_step: None,
            implicit_solvent_graphs: None,
        });
    }

    // 2. General Nernst / standard electrode potential half-reaction matching
    let all_potentials = crate::reference_db::all_standard_potentials();
    let is_cathodic = v_app < 0.0;
    let mut best: Option<(f64, crate::reference_db::StandardPotentialEntry, bool)> = None;
    let slope_factor = (0.008_314_462_618 * temp_k.clamp(150.0, 1200.0) * std::f64::consts::LN_10) / 96.485_332;

    for entry in all_potentials {
        let ox_k = norm_elec_species(&entry.ox_species);
        let red_k = norm_elec_species(&entry.red_species);
        let n = f64::from(entry.electrons.max(1));
        let ph_term = if entry.h_plus_coeff != 0 {
            -(slope_factor / n) * f64::from(entry.h_plus_coeff) * ph
        } else if entry.oh_minus_coeff != 0 {
            (slope_factor / n) * f64::from(entry.oh_minus_coeff) * (14.0 - ph)
        } else {
            0.0
        };
        let e_nernst = entry.e0_volt + ph_term;

        // Medium bonus so acidic/basic/neutral matches context
        let med_bonus = if (has_acid && entry.medium == "acidic")
            || (has_base && entry.medium == "basic")
            || (!has_acid && !has_base && entry.medium == "neutral")
        {
            0.25
        } else {
            0.0
        };

        if is_cathodic && node_keys.iter().any(|k| k == &ox_k) {
            let overpot = e_nernst - v_app;
            if overpot > 0.02 {
                let score = overpot + med_bonus;
                if best.as_ref().map(|(s, _, _)| score > *s).unwrap_or(true) {
                    best = Some((score, entry, true));
                }
            }
        } else if !is_cathodic && node_keys.iter().any(|k| k == &red_k) {
            let overpot = v_app - e_nernst;
            if overpot > 0.02 {
                let score = overpot + med_bonus;
                if best.as_ref().map(|(s, _, _)| score > *s).unwrap_or(true) {
                    best = Some((score, entry, false));
                }
            }
        }
    }

    let (_, entry, is_reduction) = best?;
    let target_species = if is_reduction { &entry.red_species } else { &entry.ox_species };
    let target_smiles = species_to_smiles_elec(target_species)?;
    let prod_graph = crate::smiles::parse_smiles(&target_smiles, "elec_prod").ok()?;
    let n = f64::from(entry.electrons.max(1));
    let overpot = if is_reduction { entry.e0_volt - v_app } else { v_app - entry.e0_volt };
    let dg = -n * 96.485_332 * overpot.max(0.05);
    let mode_zh = if is_reduction { "阴极还原半反应" } else { "阳极氧化半反应" };
    let eq_display = if is_reduction {
        entry.half_equation.clone()
    } else {
        format!("{} -> {} + {}e-", entry.red_species, entry.ox_species, entry.electrons)
    };
    let _ = solvent;
    let dg_r = (dg * 10.0).round() / 10.0;
    Some(PropertyPathwayCore {
        title: format!("电化学{}（{}，{:+.2} V）", mode_zh, entry.ox_species, v_app),
        reaction_class: "electrochemistry".into(),
        severity: "info".into(),
        confidence_tier: "high".into(),
        summary: format!(
            "外加电位 {:+.2} V vs SHE 驱动{}：{}（E° = {:+.3} V，n = {}e⁻，{}）。",
            v_app, mode_zh, eq_display, entry.e0_volt, entry.electrons, entry.note_zh
        ),
        delta_g_kj_mol: Some(dg_r),
        kinetics: Some(build_kinetic_from_barrier_core("electrochemistry", dg_r, 40.0, temp_k)),
        products: Some(vec![mk_prod(
            prod_graph,
            target_species.clone(),
            1,
            Some(false),
            Some(format!("电化学{}主产物（E° = {:+.3} V）", mode_zh, entry.e0_volt)),
            None,
        )]),
        reactant_coeffs: Some(vec![1; nodes.len()]),
        balanced_equation: Some(eq_display),
        participating_node_ids: Some(nodes.iter().map(|n| n.id.clone()).collect()),
        catalyst_ids: None,
        precatalyst_step: None,
        implicit_solvent_graphs: None,
    })
}

/// 基于光子能量 Eγ = 119626.57 / λ (kJ/mol) 与键解离能（BDE）的通用单组分光化学光解评估：
/// 覆盖臭氧（Hartley/Chappuis 带）、过氧化物（O–O 均裂）、双原子卤素（Cl₂/Br₂/I₂）、NO₂ 与有机叠氮化物光解。
fn evaluate_single_photolysis_pathway(
    nodes: &[ProfilerNodeInput],
    temp_k: f64,
    raw_wave_nm: Option<f64>,
    light_mode: &str,
) -> Option<PropertyPathwayCore> {
    if nodes.len() != 1 || light_mode == "dark" || light_mode == "ir" {
        return None;
    }
    let node = &nodes[0];
    let g = &node.graph;
    let lambda_nm = raw_wave_nm.unwrap_or(match light_mode {
        "uvc" => 254.0,
        "uvb" => 302.0,
        "uva" => 365.0,
        _ => 450.0,
    });
    if !lambda_nm.is_finite() || lambda_nm <= 0.0 || lambda_nm > 700.0 {
        return None;
    }
    let e_photon_kj = 119_626.57 / lambda_nm;
    let e_photon_ev = 1239.84 / lambda_nm;
    let heavy_atoms: Vec<&crate::graph::AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    let total_h: u32 = g.atoms.iter().map(|a| {
        if a.atomic_num == 1 { 1 } else { u32::from(a.implicit_h) }
    }).sum();

    // 1) 臭氧 O₃（3 个氧原子、无氢/碳）：BDE(O–O₂) ≈ 107 kJ/mol，Hartley 带 (200–310 nm) 与 Chappuis 带 (450–700 nm) 光解
    //    O₃ + hν → O₂ + O(¹D)，继发 O + O₃ → 2 O₂，净反应 2 O₃ —hν→ 3 O₂
    if heavy_atoms.len() == 3 && total_h == 0 && heavy_atoms.iter().all(|a| a.atomic_num == 8) && e_photon_kj >= 170.0 {
        let o2_graph = crate::smiles::parse_smiles("O=O", "photo_o2").ok()?;
        let band_desc = if lambda_nm <= 315.0 { "Hartley 强紫外吸收带" } else if lambda_nm <= 400.0 { "Huggins 近紫外吸收带" } else { "Chappuis 可见光吸收带" };
        let dg_r = -326.4;
        let ea = if lambda_nm <= 315.0 { 18.0 } else { 42.0 };
        return Some(PropertyPathwayCore {
            title: format!("紫外/光化学光解（{}，{:.0} nm）", band_desc, lambda_nm),
            reaction_class: "photolysis".into(),
            severity: "info".into(),
            confidence_tier: "high".into(),
            summary: format!(
                "λ = {:.0} nm 光子能量 Eγ = {:.1} kJ/mol（{:.2} eV）远超 O₃ 的 O–O₂ 键解离能（BDE ≈ 107 kJ/mol），触发{}光解：O₃ + hν → O₂ + O(¹D)，继发 O + O₃ → 2 O₂，净反应 2 O₃ → 3 O₂。",
                lambda_nm, e_photon_kj, e_photon_ev, band_desc
            ),
            delta_g_kj_mol: Some(dg_r),
            kinetics: Some(build_kinetic_from_barrier_core("photolysis", dg_r, ea, temp_k)),
            products: Some(vec![mk_prod(
                o2_graph,
                "氧气".into(),
                3,
                Some(false),
                Some("O₃ 光解净产物（2 O₃ —hν→ 3 O₂）".into()),
                None,
            )]),
            reactant_coeffs: Some(vec![2]),
            balanced_equation: Some("2 O3 -> 3 O2".into()),
            participating_node_ids: Some(vec![node.id.clone()]),
            catalyst_ids: None,
            precatalyst_step: None,
            implicit_solvent_graphs: None,
        });
    }

    // 2) 过氧化氢 H₂O₂（2 个氧原子、2 个氢原子，O–O 单键 BDE ≈ 213 kJ/mol，λ ≤ 520 nm）
    //    H₂O₂ + hν → 2 ·OH，链式歧化净反应 2 H₂O₂ —hν→ 2 H₂O + O₂
    let has_oo_single = g.bonds.iter().any(|b| {
        if b.order != 1 { return false; }
        let a1 = g.atoms.iter().find(|a| a.id == b.from);
        let a2 = g.atoms.iter().find(|a| a.id == b.to);
        matches!((a1, a2), (Some(u), Some(v)) if u.atomic_num == 8 && v.atomic_num == 8)
    });
    if heavy_atoms.len() == 2 && total_h == 2 && has_oo_single && e_photon_kj >= 230.0 {
        let h2o_graph = crate::smiles::parse_smiles("O", "photo_h2o").ok()?;
        let o2_graph = crate::smiles::parse_smiles("O=O", "photo_o2").ok()?;
        let dg_r = -233.6;
        return Some(PropertyPathwayCore {
            title: format!("过氧化物光解（O–O 均裂，{:.0} nm）", lambda_nm),
            reaction_class: "photolysis".into(),
            severity: "info".into(),
            confidence_tier: "high".into(),
            summary: format!(
                "λ = {:.0} nm 光子能量 Eγ = {:.1} kJ/mol（{:.2} eV）超过 H₂O₂ 的 O–O 键解离能（BDE ≈ 213 kJ/mol），引发均裂生成羟基自由基（H₂O₂ + hν → 2 ·OH）并歧化分解为 2 H₂O + O₂。",
                lambda_nm, e_photon_kj, e_photon_ev
            ),
            delta_g_kj_mol: Some(dg_r),
            kinetics: Some(build_kinetic_from_barrier_core("photolysis", dg_r, 32.0, temp_k)),
            products: Some(vec![
                mk_prod(h2o_graph, "水".into(), 2, Some(false), Some("过氧化氢光解产物".into()), None),
                mk_prod(o2_graph, "氧气".into(), 1, Some(false), Some("过氧化氢光解产物".into()), None),
            ]),
            reactant_coeffs: Some(vec![2]),
            balanced_equation: Some("2 H2O2 -> 2 H2O + O2".into()),
            participating_node_ids: Some(vec![node.id.clone()]),
            catalyst_ids: None,
            precatalyst_step: None,
            implicit_solvent_graphs: None,
        });
    }

    // 3) 双原子卤素单质光解均裂（Cl₂/Br₂/I₂，BDE = 243 / 193 / 151 kJ/mol）
    if heavy_atoms.len() == 2 && total_h == 0 && heavy_atoms[0].atomic_num == heavy_atoms[1].atomic_num {
        let z = heavy_atoms[0].atomic_num;
        let hal_spec: Option<(f64, &str, &str, &str)> = match z {
            17 => Some((243.0, "[Cl]", "氯自由基", "Cl2 -> 2 Cl·")),
            35 => Some((193.0, "[Br]", "溴自由基", "Br2 -> 2 Br·")),
            53 => Some((151.0, "[I]", "碘自由基", "I2 -> 2 I·")),
            _ => None,
        };
        if let Some((bde, rad_smi, rad_name, eq_str)) = hal_spec {
            if e_photon_kj >= bde {
                let mut rad_graph = crate::smiles::parse_smiles(rad_smi, "photo_hal_rad").ok()?;
                if let Some(a0) = rad_graph.atoms.first_mut() {
                    a0.radical_electrons = 1;
                    a0.lone_pairs = 3;
                }
                let dg_r = ((bde - e_photon_kj).max(-120.0) * 10.0).round() / 10.0;
                return Some(PropertyPathwayCore {
                    title: format!("卤素单质光化学均裂（{:.0} nm）", lambda_nm),
                    reaction_class: "photolysis".into(),
                    severity: "info".into(),
                    confidence_tier: "high".into(),
                    summary: format!(
                        "λ = {:.0} nm 光子能量 Eγ = {:.1} kJ/mol（{:.2} eV）超过卤素单键解离能（BDE ≈ {:.0} kJ/mol），发生均裂产生 2 当量{}（自由基引发步）。",
                        lambda_nm, e_photon_kj, e_photon_ev, bde, rad_name
                    ),
                    delta_g_kj_mol: Some(dg_r),
                    kinetics: Some(build_kinetic_from_barrier_core("photolysis", dg_r, 15.0, temp_k)),
                    products: Some(vec![mk_prod(
                        rad_graph,
                        rad_name.into(),
                        2,
                        Some(false),
                        Some("光化学均裂自由基产物".into()),
                        None,
                    )]),
                    reactant_coeffs: Some(vec![1]),
                    balanced_equation: Some(eq_str.into()),
                    participating_node_ids: Some(vec![node.id.clone()]),
                    catalyst_ids: None,
                    precatalyst_step: None,
                    implicit_solvent_graphs: None,
                });
            }
        }
    }

    // 4) 二氧化氮 NO₂ 光解（1 N + 2 O，无氢/碳，BDE(O–NO) ≈ 306 kJ/mol，λ ≤ 405 nm）
    let n_cnt = heavy_atoms.iter().filter(|a| a.atomic_num == 7).count();
    let o_cnt = heavy_atoms.iter().filter(|a| a.atomic_num == 8).count();
    if heavy_atoms.len() == 3 && total_h == 0 && n_cnt == 1 && o_cnt == 2 && e_photon_kj >= 295.0 {
        let no_graph = crate::smiles::parse_smiles("[N]=O", "photo_no").ok()?;
        let o2_graph = crate::smiles::parse_smiles("O=O", "photo_o2").ok()?;
        let dg_r = -45.0;
        return Some(PropertyPathwayCore {
            title: format!("NO₂ 近紫外光解（{:.0} nm）", lambda_nm),
            reaction_class: "photolysis".into(),
            severity: "info".into(),
            confidence_tier: "high".into(),
            summary: format!(
                "λ = {:.0} nm 光子能量 Eγ = {:.1} kJ/mol（{:.2} eV）达到 NO₂ 光解阈值（BDE ≈ 306 kJ/mol，λ ≤ 405 nm），发生光解：NO₂ + hν → NO + O(³P)，净反应 2 NO₂ → 2 NO + O₂。",
                lambda_nm, e_photon_kj, e_photon_ev
            ),
            delta_g_kj_mol: Some(dg_r),
            kinetics: Some(build_kinetic_from_barrier_core("photolysis", dg_r, 25.0, temp_k)),
            products: Some(vec![
                mk_prod(no_graph, "一氧化氮".into(), 2, Some(false), Some("NO₂ 光解产物".into()), None),
                mk_prod(o2_graph, "氧气".into(), 1, Some(false), Some("NO₂ 光解产物".into()), None),
            ]),
            reactant_coeffs: Some(vec![2]),
            balanced_equation: Some("2 NO2 -> 2 NO + O2".into()),
            participating_node_ids: Some(vec![node.id.clone()]),
            catalyst_ids: None,
            precatalyst_step: None,
            implicit_solvent_graphs: None,
        });
    }

    None
}

pub fn evaluate_mixture_reactivity_core(req: &MixtureEvalRequest) -> MixtureReactivityReportCore {
    let nodes = &req.nodes;
    let solvent = req.solvent.as_str();
    let temp_k = if req.temp_k.is_finite() { req.temp_k } else { 298.15 };
    let catalyst = req.catalyst.as_str();
    let equiv = req.equiv.unwrap_or(1.0);

    let profiles = profile_species_batch_core(nodes);
    let mut pathways: Vec<PropertyPathwayCore> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    let recommended_solvent = recommend_optimal_solvent_core(&SolventRecRequest {
        titles: nodes.iter().map(|n| n.title.clone()).collect(),
        graphs: nodes.iter().map(|n| n.graph.clone()).collect(),
        temp_k,
        pressure_bar: req.pressure_bar.unwrap_or(1.0),
        wavelength_nm: req.wavelength_nm,
        light_mode: req.light_mode.clone(),
        ids: nodes.iter().map(|n| n.id.clone()).collect(),
        medium_hints: nodes.iter().map(|n| n.medium_hint.clone()).collect(),
    });

    let raw_wave_nm = req.wavelength_nm.filter(|w| w.is_finite() && *w > 0.0);
    let raw_lm = req.light_mode.as_deref().unwrap_or("dark");
    let light_mode = if let Some(w) = raw_wave_nm {
        if w < 280.0 { "uvc" }
        else if w < 315.0 { "uvb" }
        else if w < 400.0 { "uva" }
        else if w <= 700.0 { "vis" }
        else { "ir" }
    } else if raw_lm == "uv" {
        "uva"
    } else {
        raw_lm
    };
    let is_illuminated = light_mode != "dark" && light_mode != "ir";
    let applied_v = req.voltage_v.filter(|v| v.is_finite() && v.abs() >= 1e-3);
    let has_cat = !catalyst.trim().is_empty();

    if let Some(v_app) = applied_v {
        if let Some(elec_pw) = evaluate_electrochemical_pathway(nodes, solvent, temp_k, v_app) {
            pathways.push(elec_pw);
        }
    }
    if is_illuminated && nodes.len() == 1 {
        if let Some(photo_pw) = evaluate_single_photolysis_pathway(nodes, temp_k, raw_wave_nm, light_mode) {
            pathways.push(photo_pw);
        }
    }

    // --- Stage 1: negative & reversible-adduct gating ---
    if profiles.len() >= 2 && !has_cat && temp_k <= 350.0 && !is_illuminated && applied_v.is_none() {
        let has_reactive = profiles.iter().any(|p| {
            p.is_strong_hydride
                || p.is_hydride_donor
                || p.is_grignard_reagent
                || p.is_acyl_halide
                || p.is_anhydride
                || p.water_sensitive_halide
                || p.is_strong_oxidant
                || p.is_peroxyacid
                || p.is_alkene_electrophile
                || p.pka_acid.map(|pk| pk <= 2.5).unwrap_or(false)
                || p.pka_conj_acid.map(|pk| pk >= 13.5).unwrap_or(false)
                || p.is_ionic_salt
        });

        if profiles.iter().all(|p| p.is_standard_solvent) && !has_reactive {
            let names: Vec<_> = profiles.iter().map(|p| p.title.as_str()).collect();
            return MixtureReactivityReportCore {
                confidence_tier: "high".into(),
                stage1_verdict: Some(Stage1GateVerdictCore {
                    kind: "inert_solvent_mix".into(),
                    title: "物理混合溶剂（298 K 下无化学反应）".into(),
                    summary: format!("所选组分（{}）全部属于常规标准溶剂且不含活化试剂，在 {} K 下仅发生物理混溶，无自发共价反应。", names.join(" + "), temp_k.round() as i64),
                    delta_g_kj_mol: None,
                    delta_g_dagger_kj_mol: None,
                    half_life_label: None,
                }),
                profiles,
                pathways: vec![],
                curved_arrow_suggestions: vec![],
                warnings: vec![],
                recommended_solvent,
            };
        }

        let has_inert_solv = profiles.iter().any(|p| p.is_inert_solvent);
        let has_protic_or_nu = profiles.iter().any(|p| {
            p.contains_protic_or_water
                || p.is_acyl_nucleophile
                || p.is_sn2_nucleophile
                || p.is_carbonyl_nucleophile
                || p.is_hydride_donor
                || p.is_grignard_reagent
                || p.is_ionic_salt
                || p.has_conjugated_diene
                || p.pka_conj_acid.map(|pk| pk >= 4.0).unwrap_or(false)
        });
        let all_inert_or_el = profiles.iter().all(|p| {
            p.is_inert_solvent || p.water_sensitive_halide || p.is_acyl_halide || p.is_anhydride || p.is_strong_oxidant || p.is_alkene_electrophile
        });
        let has_vils_pair = profiles.iter().any(is_dmf_profile)
            && profiles.iter().any(|p| is_vilsmeier_elec_formula(&p.formula) || contains_any(&p.title, &["三氟甲磺酸酐", "三氯氧磷", "氯化亚砜", "草酰氯", "tf2o", "pocl3", "socl2"]));
        if has_inert_solv && all_inert_or_el && !has_protic_or_nu && !has_vils_pair && !matches!(solvent, "water" | "protic_alcohol") {
            let names: Vec<_> = profiles.iter().map(|p| p.title.as_str()).collect();
            return MixtureReactivityReportCore {
                confidence_tier: "high".into(),
                stage1_verdict: Some(Stage1GateVerdictCore {
                    kind: "inert_solvent_mix".into(),
                    title: "惰性溶剂 + 亲电试剂（无自发反应）".into(),
                    summary: format!("体系由惰性溶剂与亲电试剂组成（{}），缺少质子给体、亲核试剂或强碱活化，在 {} K 下保持稳定不反应。", names.join(" + "), temp_k.round() as i64),
                    delta_g_kj_mol: None,
                    delta_g_dagger_kj_mol: None,
                    half_life_label: None,
                }),
                profiles,
                pathways: vec![],
                curved_arrow_suggestions: vec![],
                warnings: vec![],
                recommended_solvent,
            };
        }

        let all_el_or_ox = profiles.iter().all(|p| p.water_sensitive_halide || p.is_acyl_halide || p.is_anhydride || p.is_strong_oxidant || p.is_alkene_electrophile);
        if all_el_or_ox && !has_protic_or_nu && !matches!(solvent, "water" | "protic_alcohol") {
            let names: Vec<_> = profiles.iter().map(|p| p.title.as_str()).collect();
            return MixtureReactivityReportCore {
                confidence_tier: "high".into(),
                stage1_verdict: Some(Stage1GateVerdictCore {
                    kind: "polarity_mismatch".into(),
                    title: "双亲电/氧化体系极性互斥（E + E，无自发反应）".into(),
                    summary: format!("{} 均为缺电子亲电试剂/氧化剂（已排除交叉共轭醌环伪反芳香干扰），电子极性互斥且缺少亲核给体或还原剂，在 {} K 下无自发反应。", names.join(" + "), temp_k.round() as i64),
                    delta_g_kj_mol: None,
                    delta_g_dagger_kj_mol: None,
                    half_life_label: None,
                }),
                profiles,
                pathways: vec![],
                curved_arrow_suggestions: vec![],
                warnings: vec![],
                recommended_solvent,
            };
        }

        let has_hb = profiles.iter().any(|p| p.is_sterically_hindered_base);
        let has_cdi = profiles.iter().any(|p| p.is_carbodiimide);
        let has_acid_act = profiles.iter().any(|p| p.pka_acid.map(|pk| pk < 12.0).unwrap_or(false));
        if has_hb && has_cdi && !has_acid_act && solvent != "water" {
            let hbs: Vec<_> = profiles.iter().filter(|p| p.is_sterically_hindered_base).map(|p| p.title.as_str()).collect();
            let cdis: Vec<_> = profiles.iter().filter(|p| p.is_carbodiimide).map(|p| p.title.as_str()).collect();
            return MixtureReactivityReportCore {
                confidence_tier: "high".into(),
                stage1_verdict: Some(Stage1GateVerdictCore {
                    kind: "sterically_blocked".into(),
                    title: "空间位阻屏蔽且缺少质子活化（无自发反应）".into(),
                    summary: format!("检测到高空间位阻非亲核碱（{}）与需质子酸活化的碳二亚胺（{}），在缺少质子酸（pKa < 12）时无法形成 O-酰基异脲活性中间体，常温下不发生反应。", hbs.join("、"), cdis.join("、")),
                    delta_g_kj_mol: None,
                    delta_g_dagger_kj_mol: None,
                    half_life_label: None,
                }),
                profiles,
                pathways: vec![],
                curved_arrow_suggestions: vec![],
                warnings: vec![],
                recommended_solvent,
            };
        }

        let lbs: Vec<_> = profiles.iter().filter(|p| p.is_lewis_base && !p.is_lewis_acid && !p.is_strong_hydride && !p.is_radical && !p.is_strong_oxidant).collect();
        let las: Vec<_> = profiles.iter().filter(|p| p.is_lewis_acid && !p.is_radical && !p.is_strong_oxidant).collect();
        let has_pair = lbs.iter().any(|b| las.iter().any(|a| a.id != b.id));
        let has_red_or_protic = profiles.iter().any(|p| {
            p.contains_protic_or_water || p.has_aldehyde_or_ketone || p.has_non_aromatic_alkene
                || p.is_acyl_halide || p.is_anhydride || p.is_strong_oxidant || p.is_radical
                || p.is_peroxyacid || p.has_sn2_alkyl_halide || p.is_carbodiimide
        }) || profiles.iter().any(|ox| {
            ox.oxidant_e0_v.map(|eo| {
                profiles.iter().any(|red| red.id != ox.id && red.reductant_e0_v.map(|er| eo - er >= 0.4).unwrap_or(false))
            }).unwrap_or(false)
        });
        if has_pair && !has_red_or_protic && !matches!(solvent, "water" | "protic_alcohol") {
            let b_names: Vec<_> = lbs.iter().map(|p| p.title.as_str()).collect();
            let a_names: Vec<_> = las.iter().map(|p| p.title.as_str()).collect();
            return MixtureReactivityReportCore {
                confidence_tier: "high".into(),
                stage1_verdict: Some(Stage1GateVerdictCore {
                    kind: "reversible_lewis_adduct".into(),
                    title: "可逆路易斯酸碱配位缔合（无不可逆共价反应）".into(),
                    summary: format!("{} 的孤对电子与 {} 的空轨道仅发生可逆路易斯酸碱配位缔合，因体系不含活泼质子、强氧化还原对、自由基或可还原不饱和键，在 {} K 下无不可逆共价成键反应。", b_names.join("、"), a_names.join("、"), temp_k.round() as i64),
                    delta_g_kj_mol: None,
                    delta_g_dagger_kj_mol: None,
                    half_life_label: None,
                }),
                profiles,
                pathways: vec![],
                curved_arrow_suggestions: vec![],
                warnings: vec![],
                recommended_solvent,
            };
        }
    }

    let solv_is_protic = matches!(solvent, "water" | "protic_alcohol");
    let solv_is_ether = solvent == "anhydrous_thf";
    let protics: Vec<_> = profiles.iter().filter(|p| p.contains_protic_or_water).collect();
    let find_node = |id: &str| nodes.iter().find(|n| n.id == id);

    // 1) Inorganic halide hydrolysis / acyl halide hydrolysis
    let inorg_halides: Vec<_> = profiles.iter().filter(|p| p.water_sensitive_halide && !p.is_acyl_halide).collect();
    let acyl_halides: Vec<_> = profiles.iter().filter(|p| p.is_acyl_halide).collect();
    let has_water_r = profiles.iter().any(|p| p.is_water);
    let has_org_oh_or_cooh = profiles.iter().any(|p| p.has_alcohol_oh || (p.is_organic_substrate && p.contains_protic_or_water));
    let all_socl2_dry = !inorg_halides.is_empty()
        && inorg_halides.iter().all(|p| matches!(p.formula.as_str(), "Cl2OS" | "SOCl2"))
        && !has_water_r
        && solvent != "water"
        && has_org_oh_or_cooh;
    let carboxyl_only = has_conc_h2so4_or_carboxyl_only(&profiles, solv_is_protic);

    if !inorg_halides.is_empty() && !all_socl2_dry && ((!protics.is_empty() && !carboxyl_only) || solv_is_protic) {
        let has_sb = profiles.iter().any(|p| p.anions.iter().any(|a| a == "OH-") || p.pka_conj_acid.unwrap_or(0.0) >= 14.0);
        let has_ib = profiles.iter().any(|p| p.is_ionic_salt && (p.anions.iter().any(|a| a == "OH-") || p.pka_conj_acid.unwrap_or(0.0) >= 14.0));
        let is_hetero = has_ib && matches!(solvent, "dcm" | "toluene" | "ccl4");
        let is_pocl3 = inorg_halides.iter().all(|p| matches!(p.formula.as_str(), "Cl3OP" | "POCl3"));
        let dg = -210.0;
        let mut kin = estimate_kinetic_barrier_bep_core("hydrolysis_halide", dg, temp_k);
        if is_hetero {
            kin.delta_g_dagger_kj_mol = 78.0;
            kin.half_life_label = "非均相传质受限（固-液界面缓慢反应）".into();
            kin.kinetic_verdict = "room_temp_feasible".into();
        } else if is_pocl3 {
            kin.delta_g_dagger_kj_mol = 52.0;
            kin.half_life_label = "分钟级（初期分层较慢，放热后自催化加速）".into();
            kin.kinetic_verdict = "room_temp_feasible".into();
        }
        let base_node = if has_sb {
            nodes.iter().zip(profiles.iter()).find(|(_, p)| p.anions.iter().any(|a| a == "OH-") || p.pka_conj_acid.unwrap_or(0.0) >= 14.0).map(|(n, _)| n)
        } else { None };
        let alk_sym = base_node.and_then(|bn| bn.graph.atoms.iter().find(|a| matches!(a.atomic_num, 3 | 11 | 19))).map(|a| match a.atomic_num { 3 => "Li", 11 => "Na", _ => "K" });
        let hyd_prods = build_inorganic_halide_hydrolysis_products(&inorg_halides[0].formula, alk_sym);
        let solv_g = if protics.is_empty() && solv_is_protic { build_standard_small_graph("H2O", "hal-hyd-h2o").map(|g| vec![g]) } else { None };
        let part_ids = if hyd_prods.is_some() {
            let mut ids = vec![inorg_halides[0].id.clone()];
            if let Some(bn) = base_node { ids.push(bn.id.clone()); } else if let Some(p0) = protics.first() { ids.push(p0.id.clone()); }
            Some(ids)
        } else { None };
        let f_list: Vec<_> = inorg_halides.iter().map(|p| p.formula.as_str()).collect();
        let desc = if is_hetero {
            format!("离子型强碱在非极性非质子溶剂（{}）中几乎不溶，与水敏卤化物仅在固-液界面发生较慢的非均相碱性水解（传质受限，非瞬时均相反应）；产物为含氧酸盐与金属卤化物（如 Li₃PO₄ + LiCl + H₂O），足量强碱中和下不逸出 HCl 酸雾。", solvent.to_uppercase())
        } else if has_sb {
            format!("水敏无机卤化物遇强碱/氢氧化物发生碱性水解（ΔG‡ ≈ {} kJ/mol，{}），放热生成含氧酸盐与金属卤化物（如 LiCl/NaCl），足量碱中和下不逸出 HCl 酸雾。", kin.delta_g_dagger_kj_mol, kin.half_life_label)
        } else {
            format!("水敏无机卤化物遇含水/质子体系发生水解（ΔG‡ ≈ {} kJ/mol，{}），放热并析出 HCl/HBr 酸雾。", kin.delta_g_dagger_kj_mol, kin.half_life_label)
        };
        pathways.push(PropertyPathwayCore {
            title: if is_hetero { format!("水敏卤化物非均相碱性水解（{}）", f_list.join(" / ")) } else { format!("水敏卤化物{}{}（{}）", if is_pocl3 { "" } else { "剧烈" }, if has_sb { "碱性水解" } else { "水解/醇解" }, f_list.join(" / ")) },
            reaction_class: "hydrolysis_halide".into(),
            severity: if is_hetero { "warning" } else { "danger" }.into(),
            confidence_tier: "high".into(),
            summary: desc,
            delta_g_kj_mol: Some(dg),
            kinetics: Some(kin),
            products: hyd_prods,
            reactant_coeffs: None,
            balanced_equation: None,
            participating_node_ids: part_ids,
            catalyst_ids: None,
            precatalyst_step: None,
            implicit_solvent_graphs: solv_g,
        });
    } else if !acyl_halides.is_empty() && (has_water_r || solvent == "water") {
        let dg = -115.0;
        let kin = estimate_kinetic_barrier_bep_core("hydrolysis_halide", dg, temp_k);
        let acyl_n = find_node(&acyl_halides[0].id);
        let water_n = nodes.iter().zip(profiles.iter()).find(|(_, p)| p.is_water).map(|(n, _)| n);
        let water_g = water_n.map(|n| n.graph.clone()).or_else(|| build_standard_small_graph("H2O", "acyl-hyd-h2o"));
        let prods = match (acyl_n, water_g.as_ref()) {
            (Some(an), Some(wg)) => build_acyl_substitution_products(&an.graph, wg, &acyl_halides[0].title, water_n.map(|n| n.title.as_str()).unwrap_or("水")),
            _ => None,
        };
        let t_list: Vec<_> = acyl_halides.iter().map(|p| p.title.as_str()).collect();
        pathways.push(PropertyPathwayCore {
            title: format!("酰卤水解（{} + H₂O）", t_list.join(" / ")),
            reaction_class: "hydrolysis_halide".into(),
            severity: "warning".into(),
            confidence_tier: "high".into(),
            summary: format!("酰卤遇水迅速发生水解生成羧酸与 HX（ΔG‡ ≈ {} kJ/mol，{}）。", kin.delta_g_dagger_kj_mol, kin.half_life_label),
            delta_g_kj_mol: Some(dg),
            kinetics: Some(kin),
            products: prods,
            reactant_coeffs: None,
            balanced_equation: None,
            participating_node_ids: acyl_n.map(|an| if let Some(wn) = water_n { vec![an.id.clone(), wn.id.clone()] } else { vec![an.id.clone()] }),
            catalyst_ids: None,
            precatalyst_step: None,
            implicit_solvent_graphs: if water_n.is_none() { water_g.map(|g| vec![g]) } else { None },
        });
    }

    // 2) Strong hydride protic quench (skip hijacking when NaH acts as base promoter for multi-substrate organic synthesis with aqueous/acid workup)
    let strong_hyds: Vec<_> = profiles.iter().filter(|p| p.is_strong_hydride).collect();
    let has_peroxy_protic = protics.iter().any(|p| find_node(&p.id).map(|n| is_peroxyacid_graph(&n.graph)).unwrap_or(false));
    let is_non_acidic_org = |n: &ProfilerNodeInput| -> bool {
        let heavy = n.graph.atoms.iter().filter(|a| a.atomic_num > 1).count();
        let has_c = n.graph.atoms.iter().any(|a| a.atomic_num == 6);
        let not_protic_acid = profiles
            .iter()
            .find(|p| p.id == n.id)
            .and_then(|p| p.pka_acid)
            .map(|pka| pka > 12.0)
            .unwrap_or(true);
        heavy >= 4 && has_c && not_protic_acid
    };
    let organic_large_count = nodes.iter().filter(|n| is_non_acidic_org(n)).count();
    let has_al_or_b = nodes.iter().any(|n| n.graph.atoms.iter().any(|a| matches!(a.atomic_num, 5 | 13)));
    let has_org_reducible_or_halide = nodes.iter().any(|n| {
        if !is_non_acidic_org(n) { return false; }
        let has_x = n.graph.atoms.iter().any(|a| matches!(a.atomic_num, 17 | 35 | 53));
        let o_cnt = n.graph.atoms.iter().filter(|a| a.atomic_num == 8).count();
        let n_cnt = n.graph.atoms.iter().filter(|a| a.atomic_num == 7).count();
        let has_triple = n.graph.bonds.iter().any(|b| b.order == 3);
        let has_double_co_cn = n.graph.bonds.iter().any(|b| b.order == 2 && {
            let a1 = n.graph.atoms.iter().find(|a| a.id == b.from).map(|a| a.atomic_num).unwrap_or(0);
            let a2 = n.graph.atoms.iter().find(|a| a.id == b.to).map(|a| a.atomic_num).unwrap_or(0);
            (a1 == 6 && matches!(a2, 7 | 8)) || (a2 == 6 && matches!(a1, 7 | 8))
        });
        has_x || o_cnt >= 3 || has_double_co_cn || has_triple || (has_al_or_b && (o_cnt >= 1 || n_cnt >= 1))
    });
    let has_alkali_counterion = nodes.iter().any(|n| n.graph.atoms.len() == 1 && matches!(n.graph.atoms[0].atomic_num, 3 | 11 | 19));
    let hyd_is_na_or_al_b = strong_hyds.iter().all(|p| {
        p.is_ionic_salt
            || p.formula == "H"
            || p.formula == "H-"
            || p.formula == "H⁻"
            || p.formula.starts_with('H') && p.formula.len() <= 4
            || p.formula.contains("Al")
            || p.formula.contains('B')
    }) || has_al_or_b;
    let nah_is_synth_base = !has_peroxy_protic && hyd_is_na_or_al_b && organic_large_count >= 1 && (has_org_reducible_or_halide || has_alkali_counterion);
    if !strong_hyds.is_empty() && !nah_is_synth_base && (!protics.is_empty() || solv_is_protic) {
        let hyd_n = find_node(&strong_hyds[0].id);
        let prot_n = protics.first().and_then(|p| find_node(&p.id));
        let prot_g = prot_n.map(|n| n.graph.clone()).or_else(|| {
            build_standard_small_graph(if solvent == "protic_alcohol" { "EtOH" } else { "H2O" }, "quench-solv")
        });
        let prot_lbl = prot_n.map(|n| n.title.as_str()).unwrap_or(if solvent == "protic_alcohol" { "乙醇" } else { "水" });
        let q_prods = match (hyd_n, prot_g.as_ref()) {
            (Some(hn), Some(pg)) => build_hydride_quench_products(&hn.graph, pg, prot_lbl),
            _ => None,
        };
        let is_perox = prot_g.as_ref().map(is_peroxyacid_graph).unwrap_or(false);
        let prot_pka = protics.first().and_then(|p| p.pka_acid).unwrap_or(if solvent == "water" { 15.7 } else { 15.5 });
        let is_mild = !strong_hyds[0].is_ionic_salt;
        let dg = if is_perox { -185.0 } else if prot_pka <= 0.0 { -205.0 } else if prot_pka <= 2.5 { -185.0 } else if prot_pka <= 7.0 { -165.0 } else if prot_pka <= 12.0 { -145.0 } else { -150.0 };
        let barrier = if prot_pka <= 0.0 { 8.0 } else if prot_pka <= 2.5 { 12.0 } else if prot_pka <= 7.0 { if is_mild { 62.0 } else { 18.0 } } else if prot_pka <= 12.0 { if is_mild { 78.0 } else { 28.0 } } else if is_mild { 68.0 } else { 10.0 };
        let kin = if is_perox { estimate_kinetic_barrier_bep_core("hydride_quench", dg, temp_k) } else { build_kinetic_from_barrier_core("hydride_quench", dg, barrier, temp_k) };
        let h_titles: Vec<_> = strong_hyds.iter().map(|p| p.title.as_str()).collect();
        let summary = if is_perox {
            format!("串联剧烈反应警告（存在放热失控/爆炸风险）：① 瞬时质子淬灭：过氧酸（pKa ≈ 7.6）的 O–O–H 质子立即被强氢负离子夺取并剧烈析出 H₂↑，按 4:1 计量比生成过氧羧酸锂/铝盐（ΔG ≈ {dg} kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）；② O–O 过氧键后续还原断裂：过氧酸根保留极弱 O–O 键，若还原剂足量/过量，剩余 Al–H 将继续切断 O–O 键生成羧酸盐并深度还原羰基。", kin.delta_g_dagger_kj_mol, kin.half_life_label)
        } else if kin.delta_g_dagger_kj_mol >= 45.0 {
            format!("弱/中等质子源（pKa ≈ {prot_pka:.1}）与有机金属氢化物发生放热质子淬灭并持续析出 H₂ 气体，反应处于秒至分钟量级（ΔG ≈ {dg} kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", kin.delta_g_dagger_kj_mol, kin.half_life_label)
        } else {
            format!("强氢负离子遇{}立即发生剧烈质子淬灭并大量析出 H₂ 气体（ΔG ≈ {dg} kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", if prot_pka <= 2.5 { "强酸" } else { "水/质子溶剂" }, kin.delta_g_dagger_kj_mol, kin.half_life_label)
        };
        pathways.push(PropertyPathwayCore {
            title: format!("强氢负离子剧烈淬灭析氢（{}）", h_titles.join(" / ")),
            reaction_class: "hydride_quench".into(),
            severity: if !is_perox && kin.delta_g_dagger_kj_mol >= 55.0 { "warning" } else { "danger" }.into(),
            confidence_tier: "high".into(),
            summary,
            delta_g_kj_mol: Some(dg),
            kinetics: Some(kin),
            products: q_prods,
            reactant_coeffs: None,
            balanced_equation: None,
            participating_node_ids: hyd_n.map(|hn| if let Some(pn) = prot_n { vec![hn.id.clone(), pn.id.clone()] } else { vec![hn.id.clone()] }),
            catalyst_ids: None,
            precatalyst_step: None,
            implicit_solvent_graphs: if prot_n.is_none() { prot_g.map(|g| vec![g]) } else { None },
        });
    }

    // 3) Kinetically blocked uncatalyzed gas/hydrocarbon
    let has_h2 = profiles.iter().any(|p| p.is_dihydrogen);
    let has_n2 = profiles.iter().any(|p| p.is_dinitrogen);
    let has_alkene = profiles.iter().any(|p| p.has_non_aromatic_alkene);
    if has_n2 && has_h2 {
        let kin = estimate_kinetic_barrier_bep_core("kinetically_blocked_gas", -33.0, temp_k);
        pathways.push(PropertyPathwayCore {
            title: "热力学有利但常温动力学阻滞（N₂ + H₂ 合成氨）".into(),
            reaction_class: "kinetically_blocked_gas".into(),
            severity: "info".into(),
            confidence_tier: "high".into(),
            summary: format!("N≡N 三键键能高达 945 kJ/mol，常温无铁催化剂时活化能垒极高（ΔG‡ ≈ {} kJ/mol，{}），不会自发反应。", kin.delta_g_dagger_kj_mol, kin.half_life_label),
            delta_g_kj_mol: Some(-33.0),
            kinetics: Some(kin),
            products: None, reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
        });
    }
    if has_alkene && has_h2 {
        let kin = estimate_kinetic_barrier_bep_core("kinetically_blocked_gas", -101.0, temp_k);
        pathways.push(PropertyPathwayCore {
            title: "热力学有利但常温动力学阻滞（烯烃 + H₂ 无催化氢化）".into(),
            reaction_class: "kinetically_blocked_gas".into(),
            severity: "info".into(),
            confidence_tier: "high".into(),
            summary: format!("烯烃与 H₂ 协同加成受轨道对称性禁阻，无 Pd/Pt/Ni 等过渡金属催化剂时能垒极高（ΔG‡ ≈ {} kJ/mol，{}），常温不自发反应。", kin.delta_g_dagger_kj_mol, kin.half_life_label),
            delta_g_kj_mol: Some(-101.0),
            kinetics: Some(kin),
            products: None, reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
        });
    }

    // 4) Redox (ΔE° > 0.15 V)
    for ox in &profiles {
        let Some(eo) = ox.oxidant_e0_v else { continue; };
        for red in &profiles {
            if ox.id == red.id { continue; }
            let Some(er) = red.reductant_e0_v else { continue; };
            if red.is_flammable_hydrocarbon && !ox.is_dioxygen { continue; }
            let de = eo - er;
            if de <= 0.15 { continue; }
            if ox.is_dioxygen && (red.is_flammable_hydrocarbon || red.is_dihydrogen) && temp_k < 750.0 {
                let dg = if red.is_dihydrogen { -237.0 } else { -818.0 };
                let kin = estimate_kinetic_barrier_bep_core("combustion_alkane", dg, temp_k);
                pathways.push(PropertyPathwayCore {
                    title: format!("热力学有利但常温动力学阻滞（{} + {}）", red.title, ox.title),
                    reaction_class: "combustion_alkane".into(),
                    severity: "info".into(),
                    confidence_tier: "high".into(),
                    summary: format!("虽然氧化燃烧热力学极有利（ΔG ≈ {dg} kJ/mol），但常温无火花/催化剂时活化能垒极高（ΔG‡ ≈ {} kJ/mol，{}），不会自发反应。", kin.delta_g_dagger_kj_mol, kin.half_life_label),
                    delta_g_kj_mol: Some(dg),
                    kinetics: Some(kin),
                    products: None, reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
            } else if red.is_dihydrogen {
                let dg = (-2.0 * 96.485 * de * 10.0).round() / 10.0;
                let has_h_cat = contains_any(catalyst, &["pt", "pd", "ni", "rh", "ru", "ir", "raney", "铂", "钯", "镍", "铑", "钌", "兰尼"]);
                let is_cl2_uv = is_illuminated && ox.formula == "Cl2";
                let is_dihalogen = matches!(ox.formula.as_str(), "F2" | "Cl2" | "Br2" | "I2");
                if !has_h_cat && temp_k < 523.0 && !is_cl2_uv && !is_dihalogen {
                    let kin_b = estimate_kinetic_barrier_bep_core("kinetically_blocked_gas", dg, temp_k);
                    pathways.push(PropertyPathwayCore {
                        title: format!("热力学有利但动力学受阻（{} + {}，无催化活化）", red.title, ox.title),
                        reaction_class: "kinetically_blocked_gas".into(),
                        severity: "info".into(),
                        confidence_tier: "high".into(),
                        summary: format!("标准电势差 ΔE° ≈ +{de:.2} V（ΔG ≈ {dg} kJ/mol），但 H₂ 的 H–H 共价键能高达 436 kJ/mol，在 {} K、无 Pt/Pd/Ni 等加氢催化剂（或高温）时活化能垒极高（ΔG‡ ≈ {} kJ/mol，{}），动力学受阻、不会自发反应。", temp_k.round() as i64, kin_b.delta_g_dagger_kj_mol, kin_b.half_life_label),
                        delta_g_kj_mol: Some(dg),
                        kinetics: Some(kin_b),
                        products: None, reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                    });
                    continue;
                }
                let kin = estimate_kinetic_barrier_bep_core("inorganic_redox_fast", dg, temp_k);
                pathways.push(PropertyPathwayCore {
                    title: format!("催化/高温还原氧化还原（{} 氧化 {}，ΔE° ≈ +{de:.2} V）", ox.title, red.title),
                    reaction_class: "inorganic_redox_fast".into(),
                    severity: "warning".into(),
                    confidence_tier: "high".into(),
                    summary: format!("在催化或高温活化下，标准电势差 ΔE° = +{de:.2} V（ΔG ≈ {dg} kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）驱动 H₂ 还原反应发生。", kin.delta_g_dagger_kj_mol, kin.half_life_label),
                    delta_g_kj_mol: Some(dg),
                    kinetics: Some(kin),
                    products: None, reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
            } else {
                let dg = (-2.0 * 96.485 * de * 10.0).round() / 10.0;
                let ox_n = find_node(&ox.id);
                let red_n = find_node(&red.id);
                let is_aprotic = !matches!(solvent, "water" | "protic_alcohol");
                let has_protic_acid = profiles.iter().any(|p| matches!(p.formula.as_str(), "HCl" | "ClH" | "HBr" | "BrH" | "HI" | "IH" | "H2SO4" | "H2O4S" | "HNO3" | "HO3N"));
                let is_hal_metal = matches!(ox.formula.as_str(), "Cl2" | "Br2") && red_n.map(|n| n.graph.atoms.len() == 1 && n.graph.atoms[0].formal_charge == 0).unwrap_or(false);
                if is_aprotic && !red.is_strong_hydride && !has_protic_acid && !is_hal_metal && temp_k < 473.0 {
                    let kin_d = estimate_kinetic_barrier_bep_core("kinetically_blocked_gas", dg, temp_k);
                    pathways.push(PropertyPathwayCore {
                        title: format!("无水相介质动力学受阻（{} + {}）", ox.title, red.title),
                        reaction_class: "kinetically_blocked_gas".into(),
                        severity: "info".into(),
                        confidence_tier: "high".into(),
                        summary: format!("水相标态电势差 ΔE° ≈ +{de:.2} V（ΔG ≈ {dg} kJ/mol），但当前为无水/无溶剂体系（{solvent}，{} K），缺少离子化介质与水合驱动力，固-固/固-气电子转移动力学受阻（ΔG‡ ≈ {} kJ/mol，{}）。", temp_k.round() as i64, kin_d.delta_g_dagger_kj_mol, kin_d.half_life_label),
                        delta_g_kj_mol: Some(dg),
                        kinetics: Some(kin_d),
                        products: None, reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                    });
                    continue;
                }
                let kin = estimate_kinetic_barrier_bep_core("inorganic_redox_fast", dg, temp_k);
                let has_h2so4 = profiles.iter().any(|p| p.formula == "H2O4S");
                let r_prods = match (ox_n, red_n) {
                    (Some(on), Some(rn)) => build_inorganic_redox_products(&on.graph, &rn.graph, Some(solvent), has_h2so4, if has_h2so4 { Some("H2O4S") } else { None }),
                    _ => None,
                };
                let ox_state_lbl = ox_n.map(|on| {
                    if on.graph.atoms.iter().any(|a| a.atomic_num == 24) {
                        "Cr(VI) 强氧化剂与还原剂发生剧烈氧化还原，"
                    } else if on.graph.atoms.iter().any(|a| a.atomic_num == 25) {
                        "Mn(VII) 强氧化剂与还原剂发生剧烈氧化还原，"
                    } else {
                        ""
                    }
                }).unwrap_or("");
                pathways.push(PropertyPathwayCore {
                    title: format!("自发氧化还原（{} 氧化 {}，ΔE° ≈ +{de:.2} V）", ox.title, red.title),
                    reaction_class: "inorganic_redox_fast".into(),
                    severity: "danger".into(),
                    confidence_tier: "high".into(),
                    summary: format!("{ox_state_lbl}标准电势差 ΔE° = +{de:.2} V（ΔG ≈ {dg} kJ/mol，ΔG‡ ≈ {} kJ/mol，{}），氧化还原将优先发生。", kin.delta_g_dagger_kj_mol, kin.half_life_label),
                    delta_g_kj_mol: Some(dg),
                    kinetics: Some(kin),
                    products: r_prods,
                    reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
            }
        }
    }

    // 4b) Hassner halogen + azide
    for hal in &profiles {
        if !hal.is_polarizable_halogen_electrophile { continue; }
        for nu in &profiles {
            if hal.id == nu.id || !nu.is_pseudohalide_nucleophile || !nu.is_azide { continue; }
            let (Some(hn), Some(nn)) = (find_node(&hal.id), find_node(&nu.id)) else { continue; };
            let h_prods = build_halogen_azide_products(&hn.graph, &nn.graph, &hal.title, &nu.title);
            let hal_z = hn.graph.atoms.iter().map(|a| a.atomic_num).max().unwrap_or(35);
            let (xn3, x_name, x2, mx, dg_d) = match hal_z {
                17 => ("ClN₃", "氯化叠氮", "Cl₂", if nu.cations.iter().any(|c| c == "K+") { "KCl" } else { "NaCl" }, -955.5),
                53 => ("IN₃", "碘化叠氮", "I₂", if nu.cations.iter().any(|c| c == "K+") { "KI" } else { "NaI" }, -760.0),
                _ => ("BrN₃", "溴化叠氮", "Br₂", if nu.cations.iter().any(|c| c == "K+") { "KBr" } else { "NaBr" }, -885.0),
            };
            warnings.push(format!("⚠ 极高危爆炸警告：{} 与 {} 反应原位生成{x_name}（{xn3}），纯品或高浓度下对震动、摩擦和升温极度敏感，易发生剧烈爆炸分解（2 {xn3} → {x2} + 3 N₂↑）；严禁浓缩或分离纯品，仅限低温稀释溶液原位使用！", hal.title, nu.title));
            let kf = build_kinetic_from_barrier_core("halogen_pseudohalide_substitution", -95.0, 42.0, temp_k);
            pathways.push(PropertyPathwayCore {
                title: format!("亲核卤代原位制备{x_name}（{} + {} → {xn3} + {mx}，Hassner 反应）", hal.title, nu.title),
                reaction_class: "halogen_pseudohalide_substitution".into(),
                severity: "danger".into(),
                confidence_tier: "high".into(),
                summary: format!("叠氮负离子（N₃⁻）亲核进攻 {x2} σ* 反键轨道生成高张力、极易爆的{x_name}（{xn3}）并析出 {mx} 沉淀（ΔG ≈ -95 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", kf.delta_g_dagger_kj_mol, kf.half_life_label),
                delta_g_kj_mol: Some(-95.0),
                kinetics: Some(kf),
                products: h_prods,
                reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
            let kd = build_kinetic_from_barrier_core("inorganic_redox_fast", dg_d, 62.0, temp_k);
            pathways.push(PropertyPathwayCore {
                title: format!("热力学爆炸分解终点（{x2} + 2 {} → 2 {mx} + 3 N₂）", nu.title),
                reaction_class: "inorganic_redox_fast".into(),
                severity: "danger".into(),
                confidence_tier: "competing".into(),
                summary: format!("若无烯烃等捕获底物或升温浓缩，{xn3} 将自发剧烈分解（2 {xn3} → {x2} + 3 N₂↑，ΔrG° ≈ {dg_d} kJ/mol，{}）。", kd.half_life_label),
                delta_g_kj_mol: Some(dg_d),
                kinetics: Some(kd),
                products: None, reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
        }
    }

    // 5) Inorganic ionic precipitation
    if matches!(solvent, "water" | "neat") {
        let mut seen: HashSet<(usize, usize, String, String)> = HashSet::new();
        let is_above_bp = solvent == "water" && temp_k > 373.15;
        for i in 0..profiles.len() {
            for j in 0..profiles.len() {
                if i == j { continue; }
                for cat in &profiles[i].cations {
                    for an in &profiles[j].anions {
                        let Some(ppt) = insoluble_pair_title_pub(cat, an) else { continue; };
                        if !seen.insert((i, j, cat.clone(), an.clone())) { continue; }
                        let kin = estimate_kinetic_barrier_bep_core("ionic_precipitation", -48.0, temp_k);
                        let ppt_prods = build_ionic_precipitation_products(&nodes[i].graph, &nodes[j].graph, cat, an, ppt);
                        let ppt_clean = ppt.split('↓').next().unwrap_or(ppt);
                        let mut high_notes = Vec::new();
                        if solvent == "water" && temp_k >= 647.1 {
                            high_notes.push(format!("设定温度 {} K 已超过水的临界温度（647.1 K）", temp_k.round() as i64));
                        } else if is_above_bp {
                            high_notes.push(format!("设定温度 {} K 已高于常压水沸点（373.15 K）", temp_k.round() as i64));
                        }
                        if ppt.contains("AgCl") && temp_k >= 728.0 {
                            high_notes.push("AgCl 在当前温度下呈熔融液态 AgCl(l)".into());
                        }
                        if !high_notes.is_empty() {
                            warnings.push(format!("超物理边界/高温相变预警：{}。", high_notes.join("；")));
                        }
                        let is_hi = !high_notes.is_empty();
                        pathways.push(PropertyPathwayCore {
                            title: if is_above_bp { format!("高温复分解反应（{cat} + {an} → {ppt_clean}）") } else { format!("离子复分解沉淀（{cat} + {an} → {ppt}）") },
                            reaction_class: "ionic_precipitation".into(),
                            severity: if is_hi { "warning" } else { "info" }.into(),
                            confidence_tier: if is_hi { "competing" } else { "high" }.into(),
                            summary: format!("{} 提供 {cat} 与 {} 提供的 {an} 结合生成难溶物 {ppt}（ΔG‡ ≈ {} kJ/mol，{}）。", profiles[i].title, profiles[j].title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                            delta_g_kj_mol: Some(-48.0),
                            kinetics: Some(kin),
                            products: ppt_prods,
                            reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                        });
                    }
                }
            }
        }
    }

    // 6) Nucleophilic acyl substitution
    let has_acyl_cat = contains_any(catalyst, &["dmap", "pyrid", "吡啶", "h2so4", "硫酸", "tsoh", "hcl", "alcl3", "bf3", "酸催化", "碱催化", "et3n", "三乙胺"])
        || profiles.iter().any(|p| p.is_acylation_catalyst);
    for elec in &profiles {
        if !elec.is_acyl_halide && !elec.is_anhydride { continue; }
        for nu in &profiles {
            if elec.id == nu.id || !nu.is_acyl_nucleophile { continue; }
            let st = nu.acyl_nucleophile_strength.as_deref().unwrap_or("alcohol");
            let dg = if elec.is_acyl_halide { if st == "strong" { -82.0 } else { -64.0 } }
                else if st == "strong" { -56.0 } else if st == "phenol_aniline" { -38.0 } else { -44.0 };
            let base_b = if elec.is_acyl_halide { if st == "strong" { 30.0 } else if st == "alcohol" { 52.0 } else { 72.0 } }
                else if st == "strong" { 38.0 } else if st == "alcohol" { 92.0 } else { 102.0 };
            let barrier: f64 = if has_acyl_cat { (base_b - 38.0_f64).max(28.0) } else { base_b };
            let kin = build_kinetic_from_barrier_core("acyl_substitution", dg, barrier, temp_k);
            let prods = match (find_node(&elec.id), find_node(&nu.id)) {
                (Some(en), Some(nn)) => build_acyl_substitution_products(&en.graph, &nn.graph, &elec.title, &nu.title),
                _ => None,
            };
            pathways.push(PropertyPathwayCore {
                title: format!("亲核酰基取代（{} + {}）", elec.title, nu.title),
                reaction_class: "acyl_substitution".into(),
                severity: "info".into(),
                confidence_tier: "high".into(),
                summary: format!("{} 进攻 {} 的高极化酰基碳，经四面体中间体消除离去基团生成酯/酰胺/硫酯（ΔG ≈ {dg} kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", nu.title, elec.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                delta_g_kj_mol: Some(dg),
                kinetics: Some(kin),
                products: prods,
                reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
        }
    }

    // 7) Alkene electrophilic addition & Prilezhaev epoxidation
    for alk in &profiles {
        if !alk.has_non_aromatic_alkene { continue; }
        for elec in &profiles {
            if alk.id == elec.id { continue; }
            let (Some(an), Some(en)) = (find_node(&alk.id), find_node(&elec.id)) else { continue; };
            if elec.is_peroxyacid {
                let kin = estimate_kinetic_barrier_bep_core("alkene_electrophilic_addition", -165.0, temp_k);
                let prods = build_alkene_epoxidation_products(&an.graph, &en.graph, &alk.title, &elec.title);
                pathways.push(PropertyPathwayCore {
                    title: format!("Prilezhaev 烯烃环氧化（{} + {}）", alk.title, elec.title),
                    reaction_class: "alkene_electrophilic_addition".into(),
                    severity: "info".into(),
                    confidence_tier: "high".into(),
                    summary: format!("过氧酸 {} 向 {} 的 C=C 双键传递亲电氧生成环氧化物与羧酸（ΔG ≈ -165 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", elec.title, alk.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                    delta_g_kj_mol: Some(-165.0),
                    kinetics: Some(kin),
                    products: prods,
                    reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
                continue;
            }
            if !elec.is_alkene_electrophile { continue; }
            let kin = estimate_kinetic_barrier_bep_core("alkene_electrophilic_addition", -95.0, temp_k);
            let prods = build_alkene_addition_products(&an.graph, &en.graph, &alk.title, &elec.title);
            pathways.push(PropertyPathwayCore {
                title: format!("烯烃亲电加成（{} + {}）", alk.title, elec.title),
                reaction_class: "alkene_electrophilic_addition".into(),
                severity: "info".into(),
                confidence_tier: "high".into(),
                summary: format!("{} 的 π 键进攻亲电试剂 {} 生成卤代烷（ΔG ≈ -95 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", alk.title, elec.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                delta_g_kj_mol: Some(-95.0),
                kinetics: Some(kin),
                products: prods,
                reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
        }
    }

    // 8) Carbonyl reduction / Grignard / addition
    for carb in &profiles {
        if !carb.has_aldehyde_or_ketone { continue; }
        let Some(cn) = find_node(&carb.id) else { continue; };
        for nu in &profiles {
            if carb.id == nu.id { continue; }
            let nn = find_node(&nu.id);
            if nu.is_hydride_donor {
                let kin = estimate_kinetic_barrier_bep_core("carbonyl_reduction", -110.0, temp_k);
                let is_complex_or_bare_hydride = nn
                    .map(|n| {
                        (n.graph.atoms.len() == 1 && n.graph.atoms[0].atomic_num == 1 && n.graph.atoms[0].formal_charge == -1)
                            || n.graph.atoms.iter().any(|a| matches!(a.atomic_num, 5 | 13) && a.formal_charge == -1)
                    })
                    .unwrap_or(false);
                let prods = nn
                    .and_then(|n| build_complex_hydride_reduction_products(&cn.graph, &n.graph, &carb.title, &nu.title))
                    .or_else(|| if is_complex_or_bare_hydride { None } else { build_carbonyl_reduction_products(&cn.graph, &carb.title) });
                if prods.is_none() && is_complex_or_bare_hydride {
                    continue;
                }
                pathways.push(PropertyPathwayCore {
                    title: format!("羰基氢负离子还原（{} + {}）", carb.title, nu.title),
                    reaction_class: "carbonyl_reduction".into(),
                    severity: "info".into(),
                    confidence_tier: "high".into(),
                    summary: format!("{} 向 {} 羰基碳转移氢负离子生成醇/烷氧金属氢化物（ΔG ≈ -110 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", nu.title, carb.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                    delta_g_kj_mol: Some(-110.0),
                    kinetics: Some(kin),
                    products: prods,
                    reactant_coeffs: None, balanced_equation: None, participating_node_ids: Some(vec![carb.id.clone(), nu.id.clone()]), catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
            } else if nu.is_grignard_reagent {
                let kin = estimate_kinetic_barrier_bep_core("carbonyl_addition", -135.0, temp_k);
                let prods = nn.and_then(|n| build_grignard_addition_products(&cn.graph, &n.graph, &carb.title, &nu.title));
                pathways.push(PropertyPathwayCore {
                    title: format!("格氏试剂 1,2-亲核加成（{} + {}）", carb.title, nu.title),
                    reaction_class: "carbonyl_addition".into(),
                    severity: "info".into(),
                    confidence_tier: "high".into(),
                    summary: format!("格氏试剂 {} 对 {} 羰基碳 1,2-加成生成烷氧卤化镁（ΔG ≈ -135 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", nu.title, carb.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                    delta_g_kj_mol: Some(-135.0),
                    kinetics: Some(kin),
                    products: prods,
                    reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
            } else if nu.is_carbonyl_nucleophile {
                let kin = estimate_kinetic_barrier_bep_core("carbonyl_addition", -35.0, temp_k);
                let prods = nn.and_then(|n| build_carbonyl_addition_products(&cn.graph, &n.graph, &carb.title, &nu.title));
                pathways.push(PropertyPathwayCore {
                    title: format!("羰基亲核加成/缩合（{} + {}）", carb.title, nu.title),
                    reaction_class: "carbonyl_addition".into(),
                    severity: "info".into(),
                    confidence_tier: "high".into(),
                    summary: format!("{} 亲核进攻 {} 羰基碳生成氰醇或亚胺（ΔG ≈ -35 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", nu.title, carb.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                    delta_g_kj_mol: Some(-35.0),
                    kinetics: Some(kin),
                    products: prods,
                    reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
            }
        }
    }

    // 8b) Selective MnO2 alcohol oxidation
    for ox in &profiles {
        if !matches!(ox.formula.as_str(), "MnO2" | "O2Mn") { continue; }
        for alc in &profiles {
            if alc.id == ox.id || !alc.has_alcohol_oh { continue; }
            let Some(an) = find_node(&alc.id) else { continue; };
            let Some((prods, is_ald, sk)) = build_selective_alcohol_oxidation_products(&an.graph, &alc.title, &ox.title, true, "mno2") else { continue; };
            let kin = estimate_kinetic_barrier_bep_core("redox_inorganic", -115.0, temp_k);
            let s_zh = if sk == "benzylic" { "苄位" } else { "烯丙位" };
            let t_zh = if is_ald { "醛" } else { "酮" };
            pathways.push(PropertyPathwayCore {
                title: format!("活性 MnO₂ 选择性氧化{s_zh}醇为{t_zh}（{} + {}）", alc.title, ox.title),
                reaction_class: "redox_inorganic".into(),
                severity: "info".into(),
                confidence_tier: "high".into(),
                summary: format!("活性 {} 专一性氧化 {} 的{s_zh}羟基生成{t_zh}（ΔG ≈ -115 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", ox.title, alc.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                delta_g_kj_mol: Some(-115.0),
                kinetics: Some(kin),
                products: Some(prods),
                reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
        }
    }

    // 8c) H2O2 catalytic / thermal disproportionation
    for h2o2 in &profiles {
        if h2o2.formula != "H2O2" { continue; }
        let cat = profiles.iter().find(|p| {
            p.id != h2o2.id && (matches!(p.formula.as_str(), "MnO2" | "O2Mn" | "KI" | "IK" | "NaI" | "INa" | "Pt" | "Pd" | "Ag" | "Fe" | "FeCl3" | "Cl3Fe" | "Fe2O3" | "CuO" | "CuSO4" | "CuO4S") || (temp_k >= 353.0 && p.cations.iter().any(|c| c == "Ag+")))
        });
        let is_therm = cat.is_none() && temp_k >= 400.0;
        let has_acid_i = profiles.iter().any(|p| matches!(p.formula.as_str(), "H2O4S" | "ClH" | "HNO3") || p.pka_acid.map(|pk| pk <= 0.0).unwrap_or(false))
            && profiles.iter().any(|p| p.anions.iter().any(|a| a == "I-") || matches!(p.formula.as_str(), "IK" | "INa" | "HI"));
        if (cat.is_none() && !is_therm) || has_acid_i { continue; }
        if let (Some(h2o), Some(o2)) = (build_standard_small_graph("H2O", "h2o2-h2o"), build_standard_small_graph("O2", "h2o2-o2")) {
            let kin = estimate_kinetic_barrier_bep_core("redox_inorganic", -233.6, temp_k);
            let title = if let Some(c) = cat {
                format!("过氧化氢催化歧化分解（2 {} —[{}]→ 2 H₂O + O₂↑）", h2o2.title, c.title)
            } else {
                format!("过氧化氢高温热分解（2 {} —[Δ]→ 2 H₂O + O₂↑）", h2o2.title)
            };
            pathways.push(PropertyPathwayCore {
                title,
                reaction_class: "redox_inorganic".into(),
                severity: "warning".into(),
                confidence_tier: "high".into(),
                summary: format!("2 H₂O₂ → 2 H₂O + O₂↑（ΔrG° ≈ -233.6 kJ/mol，{}）。", kin.half_life_label),
                delta_g_kj_mol: Some(-233.6),
                kinetics: Some(kin),
                products: Some(vec![
                    mk_prod(h2o, "水".into(), 2, None, Some("过氧化氢歧化分解生成的水".into()), None),
                    mk_prod(o2, "氧气".into(), 1, None, Some("过氧化氢歧化剧烈放气逸出的 O₂".into()), None),
                ]),
                reactant_coeffs: Some(vec![2]),
                balanced_equation: None,
                participating_node_ids: Some(vec![h2o2.id.clone()]),
                catalyst_ids: cat.map(|c| vec![c.id.clone()]),
                precatalyst_step: None,
                implicit_solvent_graphs: None,
            });
        }
    }

    // 8c-2) Cl2/Br2 + H2O2
    for h2o2 in &profiles {
        if h2o2.formula != "H2O2" { continue; }
        for hal in &profiles {
            if hal.id == h2o2.id || !matches!(hal.formula.as_str(), "Cl2" | "Br2") { continue; }
            let is_cl = hal.formula == "Cl2";
            let hx_k = if is_cl { "HCl" } else { "HBr" };
            let (Some(hx), Some(o2)) = (build_standard_small_graph(hx_k, "h2o2-hx"), build_standard_small_graph("O2", "h2o2-hal-o2")) else { continue; };
            let dg = if is_cl { -128.0 } else { -72.0 };
            let kin = estimate_kinetic_barrier_bep_core("redox_inorganic", dg, temp_k);
            pathways.push(PropertyPathwayCore {
                title: format!("卤素氧化过氧化氢（{} + {} → 2 {hx_k} + O₂）", hal.title, h2o2.title),
                reaction_class: "redox_inorganic".into(),
                severity: "warning".into(),
                confidence_tier: "high".into(),
                summary: format!("{} 将 H₂O₂ 氧化为 O₂↑ 并还原为 {hx_k}（ΔrG° ≈ {dg} kJ/mol，{}）。", hal.title, kin.half_life_label),
                delta_g_kj_mol: Some(dg),
                kinetics: Some(kin),
                products: Some(vec![
                    mk_prod(hx, if is_cl { "氯化氢" } else { "溴化氢" }.into(), 2, None, Some(format!("{} 还原产物", hal.title)), None),
                    mk_prod(o2, "氧气".into(), 1, None, Some("H₂O₂ 氧化释放 O₂↑".into()), None),
                ]),
                reactant_coeffs: Some(vec![1, 1]),
                balanced_equation: None,
                participating_node_ids: Some(vec![hal.id.clone(), h2o2.id.clone()]),
                catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
        }
    }

    // 8c-3) Scheele MnO2 + 4 HCl(conc)
    if temp_k >= 333.0 && matches!(solvent, "water" | "neat") {
        if let (Some(mno2), Some(hcl)) = (
            profiles.iter().find(|p| matches!(p.formula.as_str(), "MnO2" | "O2Mn")),
            profiles.iter().find(|p| matches!(p.formula.as_str(), "ClH" | "HCl")),
        ) {
            let molarity = if is_conc_acid_title(&hcl.title) || solvent == "neat" { 12.0 } else { 1.0 };
            let nernst = evaluate_nernst_acid_redox_core(&NernstAcidRedoxRequest {
                system: "mno2_hcl".into(),
                temp_k,
                molarity: Some(molarity),
                phase: if molarity >= 8.0 { "neat".into() } else { "aqueous".into() },
                water_activity: if molarity >= 8.0 { 0.25 } else { 0.95 },
            });
            if nernst.spontaneous {
                if let (Some(mncl2), Some(cl2), Some(h2o)) = (
                    build_full_ion_pair_graph("Mn2+", "Cl-", "scheele-mncl2"),
                    build_standard_small_graph("Cl2", "scheele-cl2"),
                    build_standard_small_graph("H2O", "scheele-h2o"),
                ) {
                    let dg = (-2.0 * 96.485 * nernst.delta_e_v * 10.0).round() / 10.0;
                    let kin = estimate_kinetic_barrier_bep_core("redox_inorganic", dg, temp_k);
                    pathways.push(PropertyPathwayCore {
                        title: format!("二氧化锰氧化浓盐酸制氯气（{} + 4 {} —[Δ]→ MnCl₂ + Cl₂ + 2 H₂O）", mno2.title, hcl.title),
                        reaction_class: "redox_inorganic".into(),
                        severity: "warning".into(),
                        confidence_tier: "high".into(),
                        summary: format!("{}。加热条件（{} K ≥ 333 K）下放出 Cl₂↑（{}）。", nernst.detail, temp_k.round() as i64, kin.half_life_label),
                        delta_g_kj_mol: Some(dg),
                        kinetics: Some(kin),
                        products: Some(vec![
                            mk_prod(mncl2, "氯化锰".into(), 1, None, Some("二价锰盐".into()), None),
                            mk_prod(cl2, "氯气".into(), 1, None, Some("剧毒黄绿色气体 Cl₂↑".into()), None),
                            mk_prod(h2o, "水".into(), 2, Some(true), Some("副产物水".into()), None),
                        ]),
                        reactant_coeffs: Some(vec![1, 4]),
                        balanced_equation: None,
                        participating_node_ids: Some(vec![mno2.id.clone(), hcl.id.clone()]),
                        catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                    });
                }
            }
        }
    }

    // 8c-4) Thermal decarboxylation
    if temp_k >= 333.0 {
        for ap in &profiles {
            let Some(an) = find_node(&ap.id) else { continue; };
            let Some((prods, kind)) = build_thermal_decarboxylation_products(&an.graph, &ap.title) else { continue; };
            let thr = if kind == "malonic" { 403.0 } else { 333.0 };
            if temp_k < thr { continue; }
            let kin = estimate_kinetic_barrier_bep_core("elimination_decarboxylation", -45.0, temp_k);
            let k_zh = if kind == "malonic" { "β-二羧酸（丙二酸型）" } else { "β-酮酸" };
            pathways.push(PropertyPathwayCore {
                title: format!("{k_zh}热脱羧（{} —[Δ]→ {} + CO₂）", ap.title, prods[0].title),
                reaction_class: "thermal_decarboxylation".into(),
                severity: "info".into(),
                confidence_tier: "high".into(),
                summary: format!("{} 在 {} K 下发生不可逆热脱羧释放 CO₂↑（ΔrG° ≈ -45.0 kJ/mol，{}）。", ap.title, temp_k.round() as i64, kin.half_life_label),
                delta_g_kj_mol: Some(-45.0),
                kinetics: Some(kin),
                products: Some(prods),
                reactant_coeffs: Some(vec![1]),
                balanced_equation: None,
                participating_node_ids: Some(vec![ap.id.clone()]),
                catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
        }
    }

    // 8d) KClO3 / NaClO3 solid-state thermal decomposition
    let has_exp_water = profiles.iter().any(|p| matches!(p.formula.as_str(), "H2O" | "OH2"));
    let is_dry_halate = solvent == "neat" || (temp_k >= 430.0 && !has_exp_water);
    for hal in &profiles {
        let is_k = matches!(hal.formula.as_str(), "ClKO3" | "KClO3");
        let is_na = matches!(hal.formula.as_str(), "ClNaO3" | "NaClO3");
        if !is_k && !is_na { continue; }
        let cat = profiles.iter().find(|p| p.id != hal.id && matches!(p.formula.as_str(), "MnO2" | "O2Mn" | "Fe2O3" | "O3Fe2" | "CuO" | "OCu"));
        let thr = if cat.is_some() { 430.0 } else { 650.0 };
        if !is_dry_halate || temp_k < thr {
            warnings.push(if let Some(c) = cat {
                format!("{} + {} 为固相催化热分解反应，当前条件（{} K）未达分解阈值，请切换「无溶剂」并加热至 ≥ 430 K", hal.title, c.title, temp_k.round() as i64)
            } else {
                format!("{} 无催化固相热分解需使用「无溶剂」并加热至 ≥ 650 K，或加入 MnO₂ 催化剂后在 ≥ 430 K 分解", hal.title)
            });
            continue;
        }
        let (sk, st) = if is_k { ("KCl", "氯化钾") } else { ("NaCl", "氯化钠") };
        if let (Some(sg), Some(o2)) = (build_standard_small_graph(sk, "halate-salt"), build_standard_small_graph("O2", "halate-o2")) {
            let kin = estimate_kinetic_barrier_bep_core("redox_inorganic", -224.0, temp_k);
            let title = if let Some(c) = cat {
                format!("氯酸盐催化固相热分解（2 {} —[{}, Δ]→ 2 {sk} + 3 O₂）", hal.title, c.title)
            } else {
                format!("氯酸盐高温热分解（2 {} —[Δ]→ 2 {sk} + 3 O₂）", hal.title)
            };
            pathways.push(PropertyPathwayCore {
                title,
                reaction_class: "redox_inorganic".into(),
                severity: "warning".into(),
                confidence_tier: "high".into(),
                summary: format!("2 {} → 2 {sk} + 3 O₂（ΔrG° ≈ -224 kJ/mol，{}）。", hal.title, kin.half_life_label),
                delta_g_kj_mol: Some(-224.0),
                kinetics: Some(kin),
                products: Some(vec![
                    mk_prod(sg, st.into(), 2, None, Some("卤化盐".into()), None),
                    mk_prod(o2, "氧气".into(), 3, None, Some("O₂(g)".into()), None),
                ]),
                reactant_coeffs: Some(vec![2]),
                balanced_equation: None,
                participating_node_ids: Some(vec![hal.id.clone()]),
                catalyst_ids: cat.map(|c| vec![c.id.clone()]),
                precatalyst_step: None,
                implicit_solvent_graphs: None,
            });
        }
    }

    // 9) SN2 nucleophilic substitution
    for sub in &profiles {
        if !sub.has_sn2_alkyl_halide { continue; }
        for nu in &profiles {
            if sub.id == nu.id || !nu.is_sn2_nucleophile { continue; }
            if let (Some(nz), Some(lz)) = (nu.sn2_nu_halogen_z, sub.sn2_leaving_halogen_z) {
                if nz <= lz { continue; }
            }
            let kin = estimate_kinetic_barrier_bep_core("sn2_nucleophilic", -55.0, temp_k);
            let prods = match (find_node(&sub.id), find_node(&nu.id)) {
                (Some(sn), Some(nn)) => build_sn2_products(&sn.graph, &nn.graph, &sub.title, &nu.title),
                _ => None,
            };
            pathways.push(PropertyPathwayCore {
                title: format!("SN2 双分子亲核取代（{} + {}）", sub.title, nu.title),
                reaction_class: "sn2_nucleophilic".into(),
                severity: "info".into(),
                confidence_tier: "high".into(),
                summary: format!("{} 背面进攻 {} 的 sp³ 卤代碳并协同离去卤素离子（ΔG ≈ -55 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", nu.title, sub.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                delta_g_kj_mol: Some(-55.0),
                kinetics: Some(kin),
                products: prods,
                reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
        }
    }

    // 10) Brønsted acid-base proton transfer
    if !pathways.iter().any(|p| p.reaction_class == "hydride_quench") {
        for acid in &profiles {
            let Some(pka_a) = acid.pka_acid else { continue; };
            for base in &profiles {
                if acid.id == base.id { continue; }
                let Some(pka_b) = base.pka_conj_acid else { continue; };
                let is_ox_acid = matches!(acid.formula.as_str(), "HNO3" | "ClHO" | "ClHO3" | "ClHO4")
                    || (acid.formula == "H2O4S" && (is_conc_acid_title(&acid.title) || solvent == "neat"));
                if is_ox_acid && is_low_valent_reductant(base) { continue; }
                if is_poly_metal_hydroxide(&base.formula) && pka_a <= 0.0 { continue; }
                if base.anions.iter().any(|a| matches!(a.as_str(), "CO3^2-" | "CO3 2-" | "HCO3-")) && pka_a <= 5.0 { continue; }
                if matches!(base.formula.as_str(), "ClKO3" | "ClNaO3" | "Na2O3Si") && pka_a <= 0.0 { continue; }
                if pka_b < -1.0 && !(base.formula == "C2H6OS" && acid.formula == "H2O4S") { continue; }
                let dpka = pka_b - pka_a;
                let is_vol = base.is_azide || (6.0..=6.5).contains(&pka_b) || base.anions.iter().any(|a| a == "F-") || (base.anions.iter().any(|a| a == "SCN-") && pka_a <= 0.6);
                let min_dpka = if pka_a <= -2.0 { 0.5 } else if base.is_azide { -1.2 } else if is_vol { 0.4 } else { 2.0 };
                if dpka <= min_dpka { continue; }
                let dg = (-5.708 * dpka * (temp_k / 298.15) * 10.0).round() / 10.0;
                let mut kin = estimate_kinetic_barrier_bep_core("acid_base", dg, temp_k);
                let is_dmso_h2so4 = base.formula == "C2H6OS" && acid.formula == "H2O4S";
                let is_azide_acid = base.is_azide && pka_a <= 5.5;
                let is_cn_acid = (pka_b - 9.21).abs() < 0.05 && pka_a <= 2.0;
                let is_scn_acid = base.anions.iter().any(|a| a == "SCN-") && pka_a <= 0.6;
                let is_conc_h2so4 = acid.formula == "H2O4S";
                if solvent == "neat" && ((is_scn_acid && is_conc_h2so4) || !base.anions.is_empty() || !base.cations.is_empty()) {
                    kin.half_life_label = "本征瞬时；表观受溶解/传质控制".into();
                }
                let acid_ps = acid.acceptor_sites.iter().filter(|s| s.role == "acidic_proton").max_by(|a, b| a.score.partial_cmp(&b.score).unwrap_or(std::cmp::Ordering::Equal));
                let base_ds = base.donor_sites.iter().max_by(|a, b| a.score.partial_cmp(&b.score).unwrap_or(std::cmp::Ordering::Equal));
                let pt_prods = match (acid_ps, base_ds, find_node(&acid.id), find_node(&base.id)) {
                    (Some(ap), Some(bd), Some(an), Some(bn)) => build_enhanced_proton_transfer_products(&an.graph, ap.atom_id, &acid.title, &bn.graph, bd.atom_id, &base.title),
                    _ => None,
                };
                let dpka_lbl = format!("{}{dpka:.1}", if dpka >= 0.0 { "+" } else { "" });
                let extra = if is_dmso_h2so4 { "；DMSO 亚砜氧被浓硫酸快速质子化生成 [Me₂S⁺–OH] HSO₄⁻（强烈放热）" }
                    else if is_azide_acid { "；⚠ 剧毒易爆气体高危警示：释放挥发性叠氮酸 HN₃↑" }
                    else if is_cn_acid { "；⚠ 剧毒气体高危警示：瞬间放出剧毒易挥发氰化氢 HCN↑" }
                    else if is_scn_acid && is_conc_h2so4 { "；主导互变异构体为异硫氰酸 HNCS（无溶剂浓硫酸剧烈放热，存在 COS/HCN/SO₂ 风险）" }
                    else { "" };
                pathways.push(PropertyPathwayCore {
                    title: if is_cn_acid { format!("剧烈酸碱质子转移（{} + {} → 逸出剧毒 HCN↑，ΔpKa ≈ {dpka_lbl}）", acid.title, base.title) } else { format!("酸碱质子转移成盐（{} + {}，ΔpKa ≈ {dpka_lbl}）", acid.title, base.title) },
                    reaction_class: "acid_base".into(),
                    severity: if is_cn_acid || (is_scn_acid && is_conc_h2so4) { "danger" } else if is_dmso_h2so4 && temp_k >= 330.0 { "warning" } else { "info" }.into(),
                    confidence_tier: if is_scn_acid && is_conc_h2so4 { "competing" } else { "high" }.into(),
                    summary: format!("ΔpKa ≈ {dpka_lbl}（水相参考尺度估算），{}（ΔG ≈ {dg} kJ/mol，本征 ΔG‡ ≈ {} kJ/mol）{extra}。", if dpka > 0.0 { "本征质子转移热力学自发" } else { "ΔpKa 接近平衡（受挥发或过量驱动）" }, kin.delta_g_dagger_kj_mol),
                    delta_g_kj_mol: Some(dg),
                    kinetics: Some(kin),
                    products: pt_prods,
                    reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
                if is_dmso_h2so4 && temp_k >= 330.0 {
                    let pk = build_kinetic_from_barrier_core("pummerer_decomposition", -85.0, 88.0, temp_k);
                    pathways.push(PropertyPathwayCore {
                        title: "受热副反应预警：Pummerer 重排与浓硫酸氧化分解".into(),
                        reaction_class: "pummerer_decomposition".into(),
                        severity: "danger".into(),
                        confidence_tier: "competing".into(),
                        summary: format!("在 {} K 加热条件下，质子化 DMSO 易脱水发生 Pummerer 重排并氧化分解放出 SO₂、Me₂S。", temp_k.round() as i64),
                        delta_g_kj_mol: Some(-85.0),
                        kinetics: Some(pk),
                        products: None, reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                    });
                }
            }
        }
    }

    // 10b) Antiaromatic instability
    for sp in &profiles {
        if !sp.has_antiaromatic_ring { continue; }
        let kin = estimate_kinetic_barrier_bep_core("antiaromatic_instability", -135.0, temp_k);
        let lbl = sp.huckel_rings.iter().find(|r| r.classification == "antiaromatic").map(|r| r.rule_label.as_str()).unwrap_or("4nπ");
        pathways.push(PropertyPathwayCore {
            title: format!("反休克尔 4n 反芳香高危不稳定（{}，{lbl}）", sp.title),
            reaction_class: "antiaromatic_instability".into(),
            severity: "danger".into(),
            confidence_tier: "competing".into(),
            summary: format!("{} 含 {lbl}，电子高度去稳定化，常温易自二聚或开环（ΔG‡ ≈ {} kJ/mol）。", sp.title, kin.delta_g_dagger_kj_mol),
            delta_g_kj_mol: Some(-135.0),
            kinetics: Some(kin),
            products: None, reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
        });
    }

    // 10c) Diels–Alder [4+2]
    for diene in &profiles {
        if !diene.has_conjugated_diene { continue; }
        for dp in &profiles {
            if diene.id == dp.id { continue; }
            let is_act = dp.has_enone_dienophile;
            let is_unact = !is_act && dp.has_non_aromatic_alkene && !dp.has_conjugated_diene;
            if !is_act && !is_unact { continue; }
            let (Some(dn), Some(dpn)) = (find_node(&diene.id), find_node(&dp.id)) else { continue; };
            if is_act {
                let kin = estimate_kinetic_barrier_bep_core("diels_alder_cycloaddition", -92.0, temp_k);
                let prods = build_diels_alder_products(&dn.graph, &dpn.graph, &diene.title, &dp.title);
                pathways.push(PropertyPathwayCore {
                    title: format!("Diels–Alder [4+2] 环加成（{} + {}）", diene.title, dp.title),
                    reaction_class: "diels_alder_cycloaddition".into(),
                    severity: "info".into(),
                    confidence_tier: "high".into(),
                    summary: format!("共轭二烯 {} 与缺电子亲双烯体 {} 一步协同 [4+2] 环加成（ΔG ≈ -92 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", diene.title, dp.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                    delta_g_kj_mol: Some(-92.0),
                    kinetics: Some(kin),
                    products: prods,
                    reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
            } else {
                let dg_u = ((-166.0 + temp_k * 0.187) * 10.0).round() / 10.0;
                let bar_u = ((115.0 + temp_k * 0.14) * 10.0).round() / 10.0;
                if temp_k < 453.0 {
                    return MixtureReactivityReportCore {
                        confidence_tier: "high".into(),
                        stage1_verdict: Some(Stage1GateVerdictCore {
                            kind: "sterically_blocked".into(),
                            title: format!("未活化 Diels–Alder [4+2]（动力学受阻：{} + {}）", diene.title, dp.title),
                            summary: format!("{} + {} 在 {} K 下热力学强放能（ΔrG° ≈ {dg_u} kJ/mol），但未活化亲双烯体 LUMO 过高（ΔG‡ ≈ {bar_u} kJ/mol），需升温至 ≥ 473 K 并加压推进。", diene.title, dp.title, temp_k.round() as i64),
                            delta_g_kj_mol: Some(dg_u),
                            delta_g_dagger_kj_mol: Some(bar_u),
                            half_life_label: Some("常温几乎停滞（需 ≥473 K 加压）".into()),
                        }),
                        profiles,
                        pathways: vec![],
                        curved_arrow_suggestions: vec![],
                        warnings: vec![],
                        recommended_solvent,
                    };
                }
                let prods = build_diels_alder_products(&dn.graph, &dpn.graph, &diene.title, &dp.title);
                pathways.push(PropertyPathwayCore {
                    title: format!("高温未活化 Diels–Alder [4+2]（{} + {}）", diene.title, dp.title),
                    reaction_class: "diels_alder_cycloaddition".into(),
                    severity: "info".into(),
                    confidence_tier: "high".into(),
                    summary: format!("{} 与未活化亲双烯体 {} 在高温（{} K）下跨越协同 [4+2] 环加成能垒生成环己烯骨架（ΔrG ≈ {dg_u} kJ/mol，ΔG‡ ≈ {bar_u} kJ/mol；注意：高温下 {} 自身 [4+2] 二聚生成 4-乙烯基环己烯的能垒更低，通常需过量 {} 与加压以抑制自二聚）。", diene.title, dp.title, temp_k.round() as i64, diene.title, dp.title),
                    delta_g_kj_mol: Some(dg_u),
                    kinetics: Some(KineticAssessmentCore {
                        reaction_class: "diels_alder_cycloaddition".into(),
                        delta_g_kj_mol: dg_u,
                        delta_g_dagger_kj_mol: bar_u,
                        half_life_seconds: None,
                        temp_k,
                        half_life_label: if temp_k >= 500.0 { "小时级（高压加速）" } else { "数小时至数天（需加压）" }.into(),
                        kinetic_verdict: "needs_heating_or_catalyst".into(),
                    }),
                    products: prods,
                    reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                });
            }
        }
    }

    // 10d) Michael 1,4-conjugate addition
    for en in &profiles {
        if !en.has_enone_dienophile { continue; }
        for nu in &profiles {
            if en.id == nu.id || !nu.is_soft_conjugate_nucleophile { continue; }
            let kin = estimate_kinetic_barrier_bep_core("michael_conjugate_addition", -64.0, temp_k);
            let prods = match (find_node(&en.id), find_node(&nu.id)) {
                (Some(enn), Some(nn)) => build_michael_addition_products(&enn.graph, &nn.graph, &en.title, &nu.title),
                _ => None,
            };
            pathways.push(PropertyPathwayCore {
                title: format!("Michael 1,4-共轭加成（{} + {}）", en.title, nu.title),
                reaction_class: "michael_conjugate_addition".into(),
                severity: "info".into(),
                confidence_tier: "high".into(),
                summary: format!("软亲核试剂 {} 优先进攻 {} 的 β-碳（ΔG ≈ -64 kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", nu.title, en.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                delta_g_kj_mol: Some(-64.0),
                kinetics: Some(kin),
                products: prods,
                reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
        }
    }

    // 10e) Isocyanate addition
    for iso in &profiles {
        let Some(in_node) = find_node(&iso.id) else { continue; };
        if !has_isocyanate_group(&in_node.graph) { continue; }
        let mut cands = Vec::new();
        for nu in &profiles {
            if nu.id == iso.id { continue; }
            let Some(nn) = find_node(&nu.id) else { continue; };
            if let Some((prods, kind)) = build_isocyanate_addition_products(&in_node.graph, &nn.graph, &iso.title, &nu.title) {
                cands.push((nu, prods, kind));
            }
        }
        cands.sort_by(|a, b| {
            let pa = if a.2 == "urea" { 0 } else { 1 };
            let pb = if b.2 == "urea" { 0 } else { 1 };
            pa.cmp(&pb).then_with(|| format!("{}|{}", a.0.formula, a.0.title).cmp(&format!("{}|{}", b.0.formula, b.0.title)))
        });
        if let Some((nu, prods, kind)) = cands.into_iter().next() {
            let is_urea = kind == "urea";
            let dg = if is_urea { -82.0 } else { -68.0 };
            let kin = estimate_kinetic_barrier_bep_core("isocyanate_addition", dg, temp_k);
            pathways.push(PropertyPathwayCore {
                title: if is_urea { format!("异氰酸酯亲核加成成脲（{} + {}）", iso.title, nu.title) } else { format!("异氰酸酯亲核加成成氨基甲酸酯（{} + {}）", iso.title, nu.title) },
                reaction_class: "isocyanate_addition".into(),
                severity: "info".into(),
                confidence_tier: "high".into(),
                summary: format!("{} 进攻异氰酸酯 {} 的 sp 羰基碳生成{}（ΔG ≈ {dg} kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", nu.title, iso.title, if is_urea { "取代脲" } else { "氨基甲酸酯" }, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                delta_g_kj_mol: Some(dg),
                kinetics: Some(kin),
                products: Some(prods),
                reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
            });
        }
    }

    // 10f) Vilsmeier amide activation
    if pathways.is_empty() {
        if let Some(dmf) = profiles.iter().find(|p| is_dmf_profile(p)) {
            if let Some(elec) = profiles.iter().find(|p| p.id != dmf.id && is_vilsmeier_elec_formula(&p.formula)) {
                if let Some(v) = build_vilsmeier_amide_activation_products(&elec.formula) {
                    let dg = v.delta_g_kj_mol.unwrap_or(-82.0);
                    let kin = estimate_kinetic_barrier_bep_core("acyl_substitution", dg, temp_k);
                    pathways.push(PropertyPathwayCore {
                        title: v.title.unwrap_or_else(|| "Vilsmeier 活化".into()),
                        reaction_class: "acyl_substitution".into(),
                        severity: "warning".into(),
                        confidence_tier: "high".into(),
                        summary: format!("{}（ΔG‡ ≈ {} kJ/mol，{}）", v.summary.unwrap_or_default(), kin.delta_g_dagger_kj_mol, kin.half_life_label),
                        delta_g_kj_mol: Some(dg),
                        kinetics: Some(kin),
                        products: Some(v.products),
                        reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                    });
                    if let Some(sw) = v.safety_warning { warnings.push(sw); }
                }
            }
        }
    }

    // 10.5) SEAr aromatic sulfonation
    if pathways.is_empty() {
        if let Some(h2so4) = profiles.iter().find(|p| matches!(p.formula.as_str(), "H2O4S" | "H2SO4")) {
            for ar in &profiles {
                if ar.id == h2so4.id || !ar.has_aromatic_ring { continue; }
                if ar.formula == "C6H6" && temp_k < 353.0 { continue; }
                let (Some(an), Some(acn)) = (find_node(&ar.id), find_node(&h2so4.id)) else { continue; };
                if let Some(prods) = build_aromatic_sulfonation_products(&an.graph, &ar.title, &acn.graph) {
                    let kin = estimate_kinetic_barrier_bep_core("aromatic_sulfonation", -18.0, temp_k);
                    pathways.push(PropertyPathwayCore {
                        title: format!("芳环亲电磺化 SEAr（{} + {}）", ar.title, h2so4.title),
                        reaction_class: "aromatic_sulfonation".into(),
                        severity: "info".into(),
                        confidence_tier: "high".into(),
                        summary: format!("{} 与浓硫酸发生 SEAr 磺化（ΔG‡ ≈ {} kJ/mol，{}）。", ar.title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                        delta_g_kj_mol: Some(-18.0),
                        kinetics: Some(kin),
                        products: Some(prods),
                        reactant_coeffs: None, balanced_equation: None, participating_node_ids: None, catalyst_ids: None, precatalyst_step: None, implicit_solvent_graphs: None,
                    });
                    break;
                }
            }
        }
    }

    // 10.6) SEAr aromatic halogenation (incl. in-situ metal precatalyst Fe/Al/Zn/Cu)
    let has_insitu = profiles.iter().any(|p| p.has_aromatic_ring)
        && profiles.iter().any(|p| matches!(p.formula.as_str(), "Br2" | "Cl2"))
        && profiles.iter().any(|p| matches!(p.formula.as_str(), "Fe" | "Al" | "Zn" | "Cu"));
    if pathways.is_empty() || has_insitu {
        if let Some(hal) = profiles.iter().find(|p| matches!(p.formula.as_str(), "Br2" | "Cl2")) {
            let lewis_cat = profiles.iter().find(|p| {
                p.id != hal.id && matches!(p.formula.as_str(), "Br3Fe" | "FeBr3" | "Cl3Fe" | "FeCl3" | "AlCl3" | "Cl3Al" | "AlBr3" | "Br3Al" | "Fe" | "Al" | "Zn" | "Cu" | "Cl2Zn" | "ZnCl2" | "Br2Zn" | "ZnBr2" | "Cl2Cu" | "CuCl2" | "Br2Cu" | "CuBr2" | "I2")
            });
            let has_ext_cat = contains_any(catalyst, &["fe_cat", "febr3", "fecl3", "alcl3", "albr3", "zncl2", "znbr2", "cubr2", "cucl2", "lewis", "铁", "三溴化铁", "三氯化铁", "三氯化铝", "氯化锌", "溴化铜"]);
            let has_la = lewis_cat.is_some() || has_ext_cat;
            for ar in &profiles {
                if ar.id == hal.id || lewis_cat.map(|c| c.id == ar.id).unwrap_or(false) || !ar.has_aromatic_ring { continue; }
                let strongly_act = ar.acyl_nucleophile_strength.as_deref() == Some("phenol_aniline");
                if !has_la && !strongly_act { continue; }
                let (Some(an), Some(hn)) = (find_node(&ar.id), find_node(&hal.id)) else { continue; };
                let is_cl = hal.formula == "Cl2";
                let (hsym, hz) = if is_cl { ("Cl", 17u8) } else { ("Br", 35u8) };
                let is_el_precat = lewis_cat.map(|c| matches!(c.formula.as_str(), "Fe" | "Al" | "Zn" | "Cu")).unwrap_or(false);
                let (msym, mz, mval, precat_zh) = match lewis_cat.map(|c| c.formula.as_str()) {
                    Some("Al") => ("Al", 13u8, 3u8, if is_cl { "三氯化铝" } else { "三溴化铝" }),
                    Some("Zn") => ("Zn", 30u8, 2u8, if is_cl { "氯化锌" } else { "溴化锌" }),
                    Some("Cu") => ("Cu", 29u8, 2u8, if is_cl { "氯化铜" } else { "溴化铜" }),
                    _ => ("Fe", 26u8, 3u8, if is_cl { "三氯化铁" } else { "三溴化铁" }),
                };
                let precat_f = format!("{msym}{hsym}{}", if mval == 2 { "₂" } else { "₃" });
                let cat_title = if is_el_precat { Some(precat_f.clone()) } else { lewis_cat.map(|c| c.title.clone()).or_else(|| if has_ext_cat { Some(catalyst.to_string()) } else { None }) };
                if let Some(prods) = build_aromatic_halogenation_products(&an.graph, &ar.title, &hn.graph, cat_title.as_deref()) {
                    let dg = if is_cl { -115.0 } else { -44.0 };
                    let kin = estimate_kinetic_barrier_bep_core("aromatic_halogenation", dg, temp_k);
                    let precat_step = if is_el_precat {
                        lewis_cat.map(|lc| PrecatalystStepCore {
                            title: "金属卤化".into(),
                            step_label: "步骤 1：金属卤化".into(),
                            reagents_text: if mval == 2 { format!("{msym} + {hsym}₂ → {precat_f}") } else { format!("2 {msym} + 3 {hsym}₂ → 2 {precat_f}") },
                            reactant_node_ids: vec![lc.id.clone(), hal.id.clone()],
                            reactant_coeffs: if mval == 2 { vec![1, 1] } else { vec![2, 3] },
                            product: mk_prod(build_precat_graph(mz, hz, mval, &format!("precat-{msym}{hsym}{mval}")), precat_zh.into(), if mval == 2 { 1 } else { 2 }, Some(false), Some(format!("原位生成的路易斯酸催化剂 {precat_f}")), None),
                            product_coeff: if mval == 2 { 1 } else { 2 },
                        })
                    } else { None };
                    let title = if is_el_precat {
                        format!("芳环亲电{}代 SEAr（{} + {} —[{precat_f} 原位催化]→）", if is_cl { "氯" } else { "溴" }, ar.title, hal.title)
                    } else if let Some(ct) = &cat_title {
                        format!("芳环亲电{}代 SEAr（{} + {} —[{ct}]→）", if is_cl { "氯" } else { "溴" }, ar.title, hal.title)
                    } else {
                        format!("活化芳环亲电{}代 SEAr（{} + {}）", if is_cl { "氯" } else { "溴" }, ar.title, hal.title)
                    };
                    pathways.push(PropertyPathwayCore {
                        title,
                        reaction_class: "aromatic_halogenation".into(),
                        severity: "info".into(),
                        confidence_tier: "high".into(),
                        summary: format!("{} 发生 SEAr 亲电芳香{}代生成{}（ΔG° ≈ {dg} kJ/mol，ΔG‡ ≈ {} kJ/mol，{}）。", ar.title, if is_cl { "氯" } else { "溴" }, prods[0].title, kin.delta_g_dagger_kj_mol, kin.half_life_label),
                        delta_g_kj_mol: Some(dg),
                        kinetics: Some(kin),
                        products: Some(prods),
                        reactant_coeffs: None,
                        balanced_equation: None,
                        participating_node_ids: Some(vec![ar.id.clone(), hal.id.clone()]),
                        catalyst_ids: if !is_el_precat { lewis_cat.map(|c| vec![c.id.clone()]) } else { None },
                        precatalyst_step: precat_step,
                        implicit_solvent_graphs: None,
                    });
                    break;
                }
            }
        }
    }

    // 11) Warnings & context notes
    if profiles.iter().any(|p| p.oxidant_e0_v.unwrap_or(0.0) >= 0.9 && !p.is_dioxygen) && (solv_is_ether || profiles.iter().any(|p| p.is_ether_solvent)) {
        warnings.push("高危溶剂冲突：强氧化剂与醚类溶剂（THF/乙醚）共存存在剧烈氧化开环与过氧化失控风险。".into());
    }
    if !strong_hyds.is_empty() && (!protics.is_empty() || solv_is_protic) {
        warnings.push("高危淬灭冲突：强氢负离子还原剂（LiAlH₄/NaH）与水/质子试剂剧烈放热析出 H₂。".into());
    }
    if !pathways.is_empty() {
        if equiv >= 2.0 {
            for pw in &mut pathways {
                if matches!(pw.reaction_class.as_str(), "carbonyl_reduction" | "carbonyl_addition" | "acyl_substitution") {
                    pw.summary.push_str(&format!("（当前设定过量当量 {equiv:.1} equiv，有利于多步完全取代/深度还原并推动平衡右移）"));
                }
            }
        }
        if temp_k >= 373.0 {
            for pw in &mut pathways {
                if matches!(pw.reaction_class.as_str(), "sn2_nucleophilic" | "carbonyl_addition" | "acyl_substitution") {
                    pw.summary.push_str(&format!("（高温 {} K 条件下热力学消除/脱水缩聚副路径占比上升）", temp_k.round() as i64));
                }
            }
        }
        match light_mode {
            "ir" => warnings.push("已设定红外光照 IR：主要贡献振动加热/光热效应。".into()),
            "vis" => warnings.push("已开启可见光 Vis：适合光氧化还原催化与 Cl₂/Br₂ 均裂引发。".into()),
            "uva" => warnings.push("已开启近紫外 UVA：可驱动羰基 n→π* 激发与自由基卤代。".into()),
            "uvb" => warnings.push("已开启中紫外 UVB：可驱动共轭芳烃/烯酮 π→π* 激发。".into()),
            "uvc" => warnings.push("已开启深紫外 UVC：可驱动孤立烯烃 [2+2] 环加成与光解。".into()),
            _ => {}
        }
        if let Some(v_app) = applied_v {
            warnings.push(format!("已施加外加电位 {:+.2} V：电化学电子转移通路已激活（催化剂栏自动挂载 e⁻ 卡片）。", v_app));
        }
    }

    let mut arrows = propose_curved_arrows_core(nodes, 3);
    if pathways.first().map(|p| p.reaction_class.as_str()) == Some("hydride_quench") {
        if let (Some(hn), Some(pn)) = (strong_hyds.first().and_then(|h| find_node(&h.id)), protics.first().and_then(|p| find_node(&p.id))) {
            let h_id = hn.graph.atoms.iter().find(|a| matches!(a.atomic_num, 5 | 13)).or_else(|| hn.graph.atoms.first()).map(|a| a.id).unwrap_or(1);
            let p_id = pn.graph.atoms.iter().find(|a| matches!(a.atomic_num, 8 | 16) && a.formal_charge == 0 && a.implicit_h > 0).or_else(|| pn.graph.atoms.first()).map(|a| a.id).unwrap_or(1);
            let qa = CurvedArrowSuggestionCore {
                from_title: hn.title.clone(),
                from_atom_id: h_id,
                to_title: pn.title.clone(),
                to_atom_id: p_id,
                arrow_kind: "proton_transfer".into(),
                score: 0.98,
                atom_conserved: true,
                rationale: format!("{} H⁻ (强氢负离子亲核质子受体) → {} H (活泼酸性质子，瞬时夺质子析出 H₂↑)", hn.title, pn.title),
            };
            arrows.retain(|a| a.arrow_kind != "proton_transfer");
            arrows.insert(0, qa);
            arrows.truncate(3);
        }
    }

    let confidence_tier = if pathways.len() == 1 && warnings.is_empty() {
        "high"
    } else if !pathways.is_empty() {
        "competing"
    } else {
        "out_of_domain"
    };

    // Suppress unused helper warning cleanly
    let _ = compute_summary;

    MixtureReactivityReportCore {
        confidence_tier: confidence_tier.into(),
        profiles,
        pathways,
        curved_arrow_suggestions: arrows,
        warnings,
        recommended_solvent,
        stage1_verdict: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn ethanol_plus_acid_chloride_gives_acyl_sub() {
        let ac = parse_smiles("CC(=O)Cl", "ac").expect("ac");
        let etoh = parse_smiles("CCO", "etoh").expect("etoh");
        let rep = evaluate_mixture_reactivity_core(&MixtureEvalRequest {
            nodes: vec![
                ProfilerNodeInput { id: "ac".into(), title: "乙酰氯".into(), graph: ac, medium_hint: None },
                ProfilerNodeInput { id: "etoh".into(), title: "乙醇".into(), graph: etoh, medium_hint: None },
            ],
            solvent: "dcm".into(),
            temp_k: 298.15,
            catalyst: String::new(),
            equiv: Some(1.0),
            pressure_bar: Some(1.0),
            light_mode: None,
            wavelength_nm: None,
            voltage_v: None,
        });
        assert!(rep.pathways.iter().any(|p| p.reaction_class == "acyl_substitution"));
    }

    #[test]
    fn azulene_cyclopropenylium_never_triggers_diels_alder() {
        let az = parse_smiles("c1ccc2cccc2cc1", "az").expect("az");
        let cp = parse_smiles("C1=C[CH+]1", "cp").expect("cp");
        let rep = evaluate_mixture_reactivity_core(&MixtureEvalRequest {
            nodes: vec![
                ProfilerNodeInput { id: "az".into(), title: "薁".into(), graph: az, medium_hint: None },
                ProfilerNodeInput { id: "cp".into(), title: "环丙-2-烯-1-基阳离子".into(), graph: cp, medium_hint: None },
            ],
            solvent: "dcm".into(),
            temp_k: 298.15,
            catalyst: String::new(),
            equiv: Some(1.0),
            pressure_bar: Some(1.0),
            light_mode: None,
            wavelength_nm: None,
            voltage_v: None,
        });
        assert!(
            !rep.pathways.iter().any(|p| p.reaction_class == "diels_alder_cycloaddition"),
            "Azulene + C3H3+ MUST NOT trigger Diels-Alder!"
        );
        assert_ne!(rep.recommended_solvent.solvent, "toluene");
    }

    #[test]
    fn applied_voltage_drives_electrochemical_half_reactions_and_water_electrolysis() {
        let fe3 = parse_smiles("[Fe+3]", "fe3").expect("fe3");
        let rep_cat = evaluate_mixture_reactivity_core(&MixtureEvalRequest {
            nodes: vec![ProfilerNodeInput { id: "fe3".into(), title: "Fe3+".into(), graph: fe3.clone(), medium_hint: None }],
            solvent: "water".into(),
            temp_k: 298.15,
            catalyst: String::new(),
            equiv: Some(1.0),
            pressure_bar: Some(1.0),
            light_mode: None,
            wavelength_nm: None,
            voltage_v: Some(-0.5),
        });
        assert!(rep_cat.pathways.iter().any(|p| p.reaction_class == "electrochemistry"));
        let rep_off = evaluate_mixture_reactivity_core(&MixtureEvalRequest {
            nodes: vec![ProfilerNodeInput { id: "fe3".into(), title: "Fe3+".into(), graph: fe3, medium_hint: None }],
            solvent: "water".into(),
            temp_k: 298.15,
            catalyst: String::new(),
            equiv: Some(1.0),
            pressure_bar: Some(1.0),
            light_mode: None,
            wavelength_nm: None,
            voltage_v: None,
        });
        assert!(!rep_off.pathways.iter().any(|p| p.reaction_class == "electrochemistry"));

        let h2o = parse_smiles("O", "h2o").expect("h2o");
        let rep_elec = evaluate_mixture_reactivity_core(&MixtureEvalRequest {
            nodes: vec![ProfilerNodeInput { id: "h2o".into(), title: "水".into(), graph: h2o, medium_hint: None }],
            solvent: "water".into(),
            temp_k: 298.15,
            catalyst: String::new(),
            equiv: Some(1.0),
            pressure_bar: Some(1.0),
            light_mode: None,
            wavelength_nm: None,
            voltage_v: Some(2.0),
        });
        assert!(rep_elec.pathways.iter().any(|p| p.reaction_class == "electrolysis"));
    }
}
