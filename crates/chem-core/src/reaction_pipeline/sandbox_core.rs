//! Pure-Rust deterministic core for `src/kernel/universalReactionSandbox.ts` (`sandbox_core.rs`).
//!
//! Single source of truth for:
//! - Condition / light-mode normalization & ideal-gas pressure correction
//! - Element/charge conservation checks & multi-pair priority scoring
//! - Surface passivation kinetic gate (Si + HF, Al/Fe + cold conc. oxidizing acid)
//! - Thiosulfinate alkaline cleavage & disproportionation (`3 R-S(=O)-S-R + 2 MOH -> 2 R-S-S-R + 2 R-SO2M + H2O`)
//! - General Lewis acid-base coordination adduct construction (donor × acceptor)
//! - Alkali metal (Na/K/Li) reactions with water, acidic -OH substrates, and aryl halides
//! - Haber-Bosch catalytic ammonia synthesis & classic carbene / octahedral / inorganic redox channels
//!
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::reaction_pipeline::inorganic_general::{mk_graph, AtomInit, BondInit};
use crate::reaction_pipeline::species_profiler::{profile_species_full_core, ProfilerNodeInput};

pub const SANDBOX_TEMP_K_MIN: f64 = 0.0;
pub const SANDBOX_TEMP_K_MAX: f64 = 9999.0;
pub const SANDBOX_PRESSURE_BAR_MIN: f64 = 1e-4;
pub const SANDBOX_PRESSURE_BAR_MAX: f64 = 1e4;

// ---------------------------------------------------------------------------
// Shared DTOs (camelCase to match TypeScript `universalReactionSandbox.ts`)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxCondCore {
    #[serde(default = "default_equiv")]
    pub equiv: f64,
    #[serde(default = "default_solvent")]
    pub solvent: String,
    #[serde(default = "default_temp_k")]
    pub temp_k: f64,
    #[serde(default = "default_pressure_bar")]
    pub pressure_bar: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub catalyst: Option<String>,
    #[serde(default = "default_light_mode")]
    pub light_mode: String,
    #[serde(default)]
    pub wavelength_nm: Option<f64>,
    #[serde(default)]
    pub voltage_v: Option<f64>,
    #[serde(default = "default_true")]
    pub enable_stage2_verify: bool,
}

fn default_equiv() -> f64 { 1.0 }
fn default_solvent() -> String { "neat".into() }
fn default_temp_k() -> f64 { 298.15 }
fn default_pressure_bar() -> f64 { 1.0 }
fn default_light_mode() -> String { "dark".into() }
fn default_true() -> bool { true }

impl Default for SandboxCondCore {
    fn default() -> Self {
        Self {
            equiv: 1.0,
            solvent: "neat".into(),
            temp_k: 298.15,
            pressure_bar: 1.0,
            catalyst: None,
            light_mode: "dark".into(),
            wavelength_nm: None,
            voltage_v: None,
            enable_stage2_verify: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxNodeInputCore {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub spin_label: Option<String>,
    #[serde(default)]
    pub medium_hint: Option<String>,
    pub graph: ChemGraph,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxNodeBpCore {
    pub temp_key: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spin_label: Option<String>,
    pub notes: String,
    pub graph: ChemGraph,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxEdgeBpCore {
    pub reactant_refs: Vec<String>,
    pub product_refs: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub catalyst_refs: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reactant_coeffs: Option<Vec<i32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reactant_equivs: Option<Vec<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub product_coeffs: Option<Vec<i32>>,
    pub reagents_text: String,
    pub step_label: String,
    pub yield_percent: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arrow_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub atlas_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompetingPathwayCore {
    pub label: String,
    pub severity: String,
    pub estimated_share: String,
    pub mechanism: String,
    pub side_products: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MechanismStageCore {
    pub kind: String,
    pub short_label: String,
    pub label: String,
    pub xi: f64,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxChannelResultCore {
    pub matched: bool,
    pub title: String,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub atlas_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub safety_warning: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layer0_products_complete: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub funnel_stage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage2_resolved: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_g_kj_mol: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_g_dagger_kj_mol: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub half_life_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kinetics_summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reaction_class: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence_tier: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mechanism_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mechanism_stages: Option<Vec<MechanismStageCore>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub catalyst_node_ids: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub competing_pathways: Vec<CompetingPathwayCore>,
    pub new_nodes: Vec<SandboxNodeBpCore>,
    pub new_edges: Vec<SandboxEdgeBpCore>,
    /// Extra metadata used by thin TS bridge for Dative bond styling / atlas lookup.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dative_bond_hint: Option<DativeBondHintCore>,
    /// Optional flag indicating the channel wants extra TS context (e.g. `has_benzene` or `conflicts`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel_tag: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DativeBondHintCore {
    pub donor_node_id: String,
    pub acceptor_node_id: String,
    pub donor_atom_id: u32,
    pub acceptor_atom_id: u32,
    pub dative_bond_id: u32,
    pub donor_implicit_h: u8,
    pub acceptor_implicit_h: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConservationCheckCore {
    pub ok: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SideSumCore {
    pub counts: BTreeMap<u8, i64>,
    pub net_charge: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxChannelRequest {
    pub nodes: Vec<SandboxNodeInputCore>,
    pub cond: SandboxCondCore,
    #[serde(default)]
    pub inferred_catalyst: Option<String>,
    #[serde(default)]
    pub conflict_banner: Option<String>,
}

// ---------------------------------------------------------------------------
// 1. Condition / light-mode normalization & pure helpers
// ---------------------------------------------------------------------------

pub fn wavelength_to_light_mode_core(nm: Option<f64>) -> &'static str {
    let Some(v) = nm else { return "dark" };
    if !v.is_finite() || v <= 0.0 { return "dark"; }
    if v < 280.0 { return "uvc"; }
    if v < 315.0 { return "uvb"; }
    if v < 400.0 { return "uva"; }
    if v <= 700.0 { return "vis"; }
    "ir"
}

pub fn light_mode_to_default_wavelength_core(mode: Option<&str>) -> Option<f64> {
    match mode.unwrap_or("dark") {
        "uvc" => Some(254.0),
        "uvb" => Some(302.0),
        "uva" | "uv" => Some(365.0),
        "vis" => Some(450.0),
        "ir" => Some(808.0),
        _ => None,
    }
}

pub fn normalize_light_mode_core(raw: Option<&str>) -> &'static str {
    match raw.unwrap_or("dark") {
        "ir" => "ir",
        "vis" => "vis",
        "uva" | "uv" => "uva",
        "uvb" => "uvb",
        "uvc" => "uvc",
        _ => "dark",
    }
}

pub fn normalize_sandbox_conditions_core(raw: &SandboxCondCore) -> SandboxCondCore {
    let clean_wave = raw
        .wavelength_nm
        .filter(|v| v.is_finite() && *v > 0.0)
        .map(|v| (v.clamp(10.0, 100_000.0) * 10.0).round() / 10.0);
    let has_explicit_wave = raw.wavelength_nm.is_some();
    let light_mode = if has_explicit_wave {
        wavelength_to_light_mode_core(clean_wave)
    } else {
        normalize_light_mode_core(Some(&raw.light_mode))
    };
    let wavelength_nm = if has_explicit_wave {
        clean_wave
    } else {
        light_mode_to_default_wavelength_core(Some(light_mode))
    };
    let equiv = if raw.equiv.is_finite() && raw.equiv > 0.0 {
        raw.equiv.max(0.1)
    } else {
        1.0
    };
    let temp_k = if raw.temp_k.is_finite() {
        (raw.temp_k.clamp(SANDBOX_TEMP_K_MIN, SANDBOX_TEMP_K_MAX) * 100.0).round() / 100.0
    } else {
        298.15
    };
    let pressure_bar = if raw.pressure_bar.is_finite() {
        (raw.pressure_bar.clamp(SANDBOX_PRESSURE_BAR_MIN, SANDBOX_PRESSURE_BAR_MAX) * 10_000.0).round() / 10_000.0
    } else {
        1.0
    };
    let voltage_v = raw
        .voltage_v
        .filter(|v| v.is_finite() && v.abs() >= 1e-4)
        .map(|v| (v.clamp(-10.0, 10.0) * 1000.0).round() / 1000.0);
    SandboxCondCore {
        equiv,
        solvent: if raw.solvent.is_empty() { "neat".into() } else { raw.solvent.clone() },
        temp_k,
        pressure_bar,
        catalyst: raw.catalyst.clone(),
        light_mode: light_mode.to_string(),
        wavelength_nm,
        voltage_v,
        enable_stage2_verify: raw.enable_stage2_verify,
    }
}

pub fn sum_side_elements_and_charge_core(graphs: &[ChemGraph], coeffs: &[i32]) -> SideSumCore {
    let mut counts: BTreeMap<u8, i64> = BTreeMap::new();
    let mut net_charge: i64 = 0;
    for (idx, g) in graphs.iter().enumerate() {
        let c = i64::from(*coeffs.get(idx).unwrap_or(&1));
        for a in &g.atoms {
            *counts.entry(a.atomic_num).or_insert(0) += c;
            if a.implicit_h > 0 {
                *counts.entry(1).or_insert(0) += i64::from(a.implicit_h) * c;
            }
            net_charge += i64::from(a.formal_charge) * c;
        }
    }
    SideSumCore { counts, net_charge }
}

pub fn check_edge_conservation_core(
    r_graphs: &[ChemGraph],
    p_graphs: &[ChemGraph],
    r_coeffs: &[i32],
    p_coeffs: &[i32],
) -> ConservationCheckCore {
    let left = sum_side_elements_and_charge_core(r_graphs, r_coeffs);
    let right = sum_side_elements_and_charge_core(p_graphs, p_coeffs);
    let mut all_z: Vec<u8> = left.counts.keys().chain(right.counts.keys()).copied().collect();
    all_z.sort_unstable();
    all_z.dedup();
    let mut diffs = Vec::new();
    for z in all_z {
        let l = *left.counts.get(&z).unwrap_or(&0);
        let r = *right.counts.get(&z).unwrap_or(&0);
        if l != r {
            diffs.push(format!("{}: 左{l}/右{r}", element_by_num(z).symbol));
        }
    }
    if left.net_charge != right.net_charge {
        diffs.push(format!("电荷: 左{}/右{}", left.net_charge, right.net_charge));
    }
    ConservationCheckCore {
        ok: diffs.is_empty(),
        reason: diffs.join(", "),
    }
}

pub fn score_multi_pair_label_core(text: &str) -> i32 {
    if contains_any(text, &["活泼金属", "醇钠", "醇钾", "醇锂", "剧烈"])
        || (text.contains("金属") && text.contains("遇") && text.contains("水"))
    {
        return 100;
    }
    if contains_any(text, &["Buchwald", "Suzuki", "交叉偶联", "催化加氢", "硝基还原"]) {
        return 97;
    }
    if contains_any(text, &["强酸强碱中和", "酸碱中和产气", "CO₂", "CO2"])
        || (text.contains("碳酸") && text.contains("分解"))
    {
        return 95;
    }
    if contains_any(text, &["酰氯", "磺酰", "环状酸酐", "氯甲酸", "氯代", "环氧化", "开环", "异氰酸酯", "离子复分解沉淀", "氧化还原自发置换", "自发氧化还原", "脱保护", "醇氧化", "皂化"]) {
        return 91;
    }
    if contains_any(text, &["硼氢化钠", "氢化铝锂", "氢负离子", "硼氢化物", "铝氢化物"]) {
        return 87;
    }
    if contains_any(text, &["双卤代", "马氏亲电加成", "亚胺", "席夫碱", "Sₙ2", "SN2", "烷基化", "亲核取代", "酰基", "缩合"]) {
        return 83;
    }
    if contains_any(text, &["Fischer", "酯化"]) {
        return 80;
    }
    // Reversible spectator proton transfer / Lewis adducts rank below covalent bond formation
    if contains_any(text, &["Brønsted", "质子转移", "酸碱", "路易斯酸碱配位加合"]) {
        return 62;
    }
    50
}

pub fn compute_pressure_dg_correction_core(
    r_formulas: &[String],
    p_formulas: &[String],
    temp_k: f64,
    pressure_bar: f64,
) -> f64 {
    if (pressure_bar - 1.0).abs() <= 1e-6 || p_formulas.is_empty() {
        return 0.0;
    }
    let is_gas = |f: &str| {
        matches!(
            f,
            "H2" | "N2" | "O2" | "F2" | "Cl2" | "CO" | "CO2" | "CH4" | "NH3" | "HCl" | "ClH"
                | "HBr" | "BrH" | "H2S" | "O2S" | "SO2" | "NO" | "NO2" | "HN3" | "N3H"
                | "C2H2" | "C2H4"
        )
    };
    let gas_in = r_formulas.iter().filter(|f| is_gas(f.as_str())).count() as i32;
    let gas_out = p_formulas.iter().filter(|f| is_gas(f.as_str())).count() as i32;
    let delta_nu = gas_out - gas_in;
    if delta_nu == 0 {
        return 0.0;
    }
    0.008_314_462_6 * temp_k.max(0.0) * f64::from(delta_nu) * pressure_bar.max(SANDBOX_PRESSURE_BAR_MIN).ln()
}

/// Detects hyper-reactive main-group halides, C-Li/C-Mg organometallics, and N-X halogenimides
/// that must never be silently dismissed as inert spectator species in mixtures.
pub fn has_hyper_reactive_group_core(g: &ChemGraph) -> bool {
    let amap: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    for b in &g.bonds {
        let Some(&z1) = amap.get(&b.from) else { continue };
        let Some(&z2) = amap.get(&b.to) else { continue };
        let organomet = (z1 == 6 && matches!(z2, 3 | 12)) || (z2 == 6 && matches!(z1, 3 | 12));
        let mg_halide = (matches!(z1, 5 | 13 | 15 | 33) && matches!(z2, 9 | 17 | 35 | 53))
            || (matches!(z2, 5 | 13 | 15 | 33) && matches!(z1, 9 | 17 | 35 | 53));
        let n_x = (z1 == 7 && matches!(z2, 17 | 35)) || (z2 == 7 && matches!(z1, 17 | 35));
        if organomet || mg_halide || n_x {
            return true;
        }
    }
    false
}

fn contains_any(text: &str, kws: &[&str]) -> bool {
    kws.iter().any(|k| text.contains(k))
}

fn node_formula(n: &SandboxNodeInputCore) -> String {
    compute_summary(&n.graph).formula
}

fn node_sig(n: &SandboxNodeInputCore) -> String {
    let f = node_formula(n);
    format!("{} {} {}", n.title, f, n.spin_label.as_deref().unwrap_or("")).to_lowercase()
}

fn solvent_label_zh(solvent: &str) -> &'static str {
    match solvent {
        "neat" => "无溶剂",
        "water" => "水相 (H₂O)",
        "ccl4" => "四氯化碳 (CCl₄)",
        "dcm" => "二氯甲烷 (DCM)",
        "anhydrous_thf" => "无水 THF / 乙醚",
        "toluene" => "甲苯 (Toluene)",
        "acetonitrile" => "乙腈 (MeCN)",
        "dmso" => "DMSO",
        "dmf" => "DMF",
        "protic_alcohol" => "醇相 (MeOH/EtOH)",
        "liquid_nh3" => "液氨 (NH₃(l))",
        _ => "无溶剂",
    }
}

fn finalize_graph(mut g: ChemGraph, _perceive_h: bool) -> ChemGraph {
    refresh_l1_overlays(&mut g);
    g
}

fn has_cc_double_bond(g: &ChemGraph) -> bool {
    let amap: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    g.bonds
        .iter()
        .any(|b| b.order == 2 && amap.get(&b.from) == Some(&6) && amap.get(&b.to) == Some(&6))
}

// ---------------------------------------------------------------------------
// 2. Surface passivation gate (Si + HF; Al/Fe + cold conc. oxidizing acid)
// ---------------------------------------------------------------------------

pub fn check_surface_passivation_core(
    nodes: &[SandboxNodeInputCore],
    cond: &SandboxCondCore,
) -> Option<SandboxChannelResultCore> {
    if nodes.len() != 2 {
        return None;
    }
    let f0 = node_formula(&nodes[0]);
    let f1 = node_formula(&nodes[1]);
    let t0 = nodes[0].title.as_str();
    let t1 = nodes[1].title.as_str();
    let is_si = f0 == "Si"
        || f1 == "Si"
        || (f0 == "H4Si" && t0.trim() == "硅")
        || (f1 == "H4Si" && t1.trim() == "硅");
    let is_hf_f = |f: &str| matches!(f, "FH" | "HF" | "FH3O" | "H3OF");
    let is_hf = is_hf_f(&f0) || is_hf_f(&f1) || t0.contains("氢氟酸") || t1.contains("氢氟酸");
    if is_si && is_hf && cond.temp_k < 350.0 {
        let dmso_warn = if cond.solvent == "dmso" {
            "；⚠ 一级安全警告：HF + DMSO 透皮剧毒叠加！DMSO 极强促渗作用会成倍放大 HF 致低钙血症与深层组织坏死风险，必须双层丁基橡胶手套+通风橱+葡萄糖酸钙凝胶急救。"
        } else {
            ""
        };
        let safety = if !dmso_warn.is_empty() {
            dmso_warn.trim_start_matches("；⚠ ").to_string()
        } else {
            "氢氟酸剧毒强腐蚀，严禁使用玻璃器皿，须备 2.5% 葡萄糖酸钙急救凝胶。".to_string()
        };
        return Some(SandboxChannelResultCore {
            matched: false,
            title: "Si–H 表面钝化受阻（无强氧化剂下纯 HF 几乎不腐蚀单质硅）".into(),
            summary: format!(
                "常温（{:.1} K）下纯 HF 仅能脱除硅表面天然 SiO₂ 氧化膜（SiO₂ + 6 HF → H₂SiF₆ + 2 H₂O）；裸露硅随即形成稳定疏水 Si–H 钝化层导致反应停滞（需外加 HNO₃/H₂O₂ 或阳极偏压才能持续刻蚀）{dmso_warn}",
                cond.temp_k
            ),
            atlas_id: None,
            safety_warning: Some(safety),
            layer0_products_complete: None,
            funnel_stage: None,
            stage2_resolved: None,
            delta_g_kj_mol: None,
            delta_g_dagger_kj_mol: None,
            half_life_label: None,
            kinetics_summary: None,
            reaction_class: Some("passivation_blocked".into()),
            confidence_tier: None,
            mechanism_name: None,
            mechanism_stages: None,
            catalyst_node_ids: None,
            competing_pathways: Vec::new(),
            new_nodes: Vec::new(),
            new_edges: Vec::new(),
            dative_bond_hint: None,
            channel_tag: Some("passivation".into()),
        });
    }
    let has_passiv_metal = f0 == "Al" || f0 == "Fe" || f1 == "Al" || f1 == "Fe";
    let has_cold_conc_ox_acid = cond.temp_k < 320.0
        && nodes.iter().any(|n| {
            let nf = node_formula(n);
            let tl = n.title.to_lowercase();
            (nf == "HNO3" || nf == "H2O4S")
                && (n.title.contains('浓') || tl.contains("conc") || n.title.contains("发烟"))
        });
    if has_passiv_metal && has_cold_conc_ox_acid {
        return Some(SandboxChannelResultCore {
            matched: false,
            title: "致密氧化膜钝化（冷浓氧化性酸）".into(),
            summary: format!(
                "常温（{:.1} K）下块状 Al / Fe 遇冷浓 HNO₃ 或冷浓 H₂SO₄ 迅速形成致密氧化钝化膜，反应停止（加热或稀释后方可剧烈溶解并放出 NO₂ / NO / SO₂）。",
                cond.temp_k
            ),
            atlas_id: None,
            safety_warning: None,
            layer0_products_complete: None,
            funnel_stage: None,
            stage2_resolved: None,
            delta_g_kj_mol: None,
            delta_g_dagger_kj_mol: None,
            half_life_label: None,
            kinetics_summary: None,
            reaction_class: Some("passivation_blocked".into()),
            confidence_tier: None,
            mechanism_name: None,
            mechanism_stages: None,
            catalyst_node_ids: None,
            competing_pathways: Vec::new(),
            new_nodes: Vec::new(),
            new_edges: Vec::new(),
            dative_bond_hint: None,
            channel_tag: Some("passivation".into()),
        });
    }
    None
}

// ---------------------------------------------------------------------------
// 3. General Lewis acid-base coordination adduct (donor × acceptor)
// ---------------------------------------------------------------------------

pub fn try_lewis_adduct_core(
    nodes: &[SandboxNodeInputCore],
    _cond: &SandboxCondCore,
) -> Option<SandboxChannelResultCore> {
    if nodes.len() != 2 {
        return None;
    }
    let profiles: Vec<_> = nodes
        .iter()
        .map(|n| {
            profile_species_full_core(&ProfilerNodeInput {
                id: n.id.clone(),
                title: n.title.clone(),
                graph: n.graph.clone(),
                medium_hint: n.medium_hint.clone(),
            })
        })
        .collect();

    struct Choice {
        donor_idx: usize,
        acceptor_idx: usize,
        donor_atom_id: u32,
        acceptor_atom_id: u32,
        donor_rationale: String,
        acceptor_rationale: String,
        score: f64,
    }

    let mut best: Option<Choice> = None;
    for i in 0..2 {
        for j in 0..2 {
            if i == j { continue; }
            let dp = &profiles[i];
            let ap = &profiles[j];
            if dp.donor_sites.is_empty() { continue; }
            if dp.is_ionic_salt
                || dp.is_cyanide_or_sulfide
                || dp.is_azide
                || dp.is_strong_acid
                || ap.is_ionic_salt
                || ap.is_strong_acid
                || ap.contains_protic_or_water
                || ap.is_organic_substrate
                || ap.water_sensitive_halide
                || ap.is_acyl_halide
                || ap.is_anhydride
            {
                continue;
            }
            let d_charge: i32 = nodes[i].graph.atoms.iter().map(|a| i32::from(a.formal_charge)).sum();
            let a_charge: i32 = nodes[j].graph.atoms.iter().map(|a| i32::from(a.formal_charge)).sum();
            if d_charge != 0 || a_charge != 0 { continue; }
            if nodes[j].graph.atoms.iter().any(|a| a.atomic_num == 1 || a.implicit_h > 0) {
                continue;
            }
            for ds in &dp.donor_sites {
                if ds.score < 0.75 { continue; }
                let d_atom_fc = nodes[i].graph.atoms.iter().find(|a| a.id == ds.atom_id).map(|a| a.formal_charge).unwrap_or(0);
                if d_atom_fc != 0 { continue; }
                for ac in &ap.acceptor_sites {
                    if ac.role != "lewis_acid_center" || ac.score < 0.80 { continue; }
                    let score = ds.score * ac.score;
                    if best.as_ref().map(|b| score > b.score).unwrap_or(true) {
                        best = Some(Choice {
                            donor_idx: i,
                            acceptor_idx: j,
                            donor_atom_id: ds.atom_id,
                            acceptor_atom_id: ac.atom_id,
                            donor_rationale: ds.rationale.clone(),
                            acceptor_rationale: ac.rationale.clone(),
                            score,
                        });
                    }
                }
            }
        }
    }

    let c = best?;
    let donor_node = &nodes[c.donor_idx];
    let acceptor_node = &nodes[c.acceptor_idx];
    let mut acc_graph = acceptor_node.graph.clone();
    let donor_graph = &donor_node.graph;
    let acc_atom_pos = acc_graph.atoms.iter().find(|a| a.id == c.acceptor_atom_id)?.pos_2d;
    let acc_implicit_h = acc_graph.atoms.iter().find(|a| a.id == c.acceptor_atom_id)?.implicit_h;
    let acc_fc_zero = acc_graph.atoms.iter().find(|a| a.id == c.acceptor_atom_id)?.formal_charge == 0;
    let don_src = donor_graph.atoms.iter().find(|a| a.id == c.donor_atom_id)?;
    let don_implicit_h = don_src.implicit_h;
    let don_fc_zero = don_src.formal_charge == 0;

    let mut next_id = acc_graph
        .atoms
        .iter()
        .map(|a| a.id)
        .chain(acc_graph.bonds.iter().map(|b| b.id))
        .max()
        .unwrap_or(0)
        + 1;
    let dist = 72.0;
    let dx = acc_atom_pos[0] + dist - don_src.pos_2d[0];
    let dy = acc_atom_pos[1] - don_src.pos_2d[1];
    let mut id_map: HashMap<u32, u32> = HashMap::new();
    for a in &donor_graph.atoms {
        let nid = next_id;
        next_id += 1;
        id_map.insert(a.id, nid);
        let mut cloned = a.clone();
        cloned.id = nid;
        cloned.pos_2d = [a.pos_2d[0] + dx, a.pos_2d[1] + dy];
        cloned.pos_3d = None;
        acc_graph.atoms.push(cloned);
    }
    for b in &donor_graph.bonds {
        let (Some(&f), Some(&t)) = (id_map.get(&b.from), id_map.get(&b.to)) else { continue };
        let mut cloned = b.clone();
        cloned.id = next_id;
        next_id += 1;
        cloned.from = f;
        cloned.to = t;
        acc_graph.bonds.push(cloned);
    }
    let new_donor_id = *id_map.get(&c.donor_atom_id)?;
    if don_fc_zero && acc_fc_zero {
        if let Some(da) = acc_graph.atoms.iter_mut().find(|a| a.id == new_donor_id) {
            da.formal_charge = 1;
        }
        if let Some(aa) = acc_graph.atoms.iter_mut().find(|a| a.id == c.acceptor_atom_id) {
            aa.formal_charge = -1;
        }
    }
    let dative_bond_id = next_id;
    acc_graph.bonds.push(BondEdge {
        id: dative_bond_id,
        from: new_donor_id,
        to: c.acceptor_atom_id,
        order: 1,
        stereo: BondStereo::None,
    });
    let mut analyzed = finalize_graph(acc_graph, true);
    if let Some(aa) = analyzed.atoms.iter_mut().find(|a| a.id == c.acceptor_atom_id) {
        aa.implicit_h = acc_implicit_h;
        if acc_implicit_h == 0 {
            aa.explicit_zero_h = Some(true);
        }
    }
    if let Some(da) = analyzed.atoms.iter_mut().find(|a| a.id == new_donor_id) {
        da.implicit_h = don_implicit_h;
        if don_implicit_h == 0 {
            da.explicit_zero_h = Some(true);
        }
    }
    analyzed.id = format!("sb-lewis-adduct-{}", dative_bond_id);
    let formula = compute_summary(&analyzed).formula;
    let d_title = donor_node.title.as_str();
    let a_title = acceptor_node.title.as_str();
    Some(SandboxChannelResultCore {
        matched: true,
        title: format!("路易斯酸碱配位加合（{d_title} + {a_title}）"),
        summary: format!(
            "{d_title} 的给体位点（{}）向 {a_title} 的缺电子中心（{}）提供孤对电子，形成 O/N/S→E Dative 配位键加合物；按电子与原子守恒生成 1:1 加合产物。",
            c.donor_rationale, c.acceptor_rationale
        ),
        atlas_id: None,
        safety_warning: None,
        layer0_products_complete: None,
        funnel_stage: None,
        stage2_resolved: None,
        delta_g_kj_mol: Some(-42.0),
        delta_g_dagger_kj_mol: Some(18.0),
        half_life_label: None,
        kinetics_summary: None,
        reaction_class: Some("lewis_adduct".into()),
        confidence_tier: Some("high".into()),
        mechanism_name: None,
        mechanism_stages: None,
        catalyst_node_ids: None,
        competing_pathways: Vec::new(),
        new_nodes: vec![SandboxNodeBpCore {
            temp_key: "prod_adduct".into(),
            title: formula,
            kind: None,
            spin_label: Some("路易斯酸碱配位加合物".into()),
            notes: format!(
                "由通用给体-受体配位引擎生成：给体 {d_title} / 受体 {a_title}；{}；{}",
                c.donor_rationale, c.acceptor_rationale
            ),
            graph: analyzed,
        }],
        new_edges: vec![SandboxEdgeBpCore {
            reactant_refs: vec![format!("existing:{}", donor_node.id), format!("existing:{}", acceptor_node.id)],
            product_refs: vec!["new:prod_adduct".into()],
            catalyst_refs: None,
            reactant_coeffs: Some(vec![1, 1]),
            reactant_equivs: None,
            product_coeffs: Some(vec![1]),
            reagents_text: "路易斯酸碱配位（孤对电子 → 空轨道/缺电子中心）".into(),
            step_label: "路易斯酸碱配位加合".into(),
            yield_percent: 96,
            arrow_kind: Some("forward".into()),
            atlas_id: None,
        }],
        dative_bond_hint: Some(DativeBondHintCore {
            donor_node_id: donor_node.id.clone(),
            acceptor_node_id: acceptor_node.id.clone(),
            donor_atom_id: new_donor_id,
            acceptor_atom_id: c.acceptor_atom_id,
            dative_bond_id,
            donor_implicit_h: don_implicit_h,
            acceptor_implicit_h: acc_implicit_h,
        }),
        channel_tag: Some("lewis_adduct".into()),
    })
}

// ---------------------------------------------------------------------------
// 4. Thiosulfinate + strong hydroxide alkaline cleavage & disproportionation
// ---------------------------------------------------------------------------

pub fn try_thiosulfinate_alkaline_cleavage_core(
    nodes: &[SandboxNodeInputCore],
    cond: &SandboxCondCore,
) -> Option<SandboxChannelResultCore> {
    if nodes.len() < 2 {
        return None;
    }
    let mut ts_match: Option<(usize, u32, u32, u32, u32)> = None;
    'outer: for (idx, n) in nodes.iter().enumerate() {
        let g = &n.graph;
        let amap: HashMap<u32, &AtomNode> = g.atoms.iter().map(|a| (a.id, a)).collect();
        for a in &g.atoms {
            if a.atomic_num != 16 { continue; }
            let mut o_ox_id: Option<u32> = None;
            let mut s_thio: Option<(u32, u32)> = None;
            for b in &g.bonds {
                let other_id = if b.from == a.id { b.to } else if b.to == a.id { b.from } else { continue };
                let Some(nb) = amap.get(&other_id) else { continue };
                if nb.atomic_num == 8 && (b.order == 2 || nb.formal_charge < 0) {
                    o_ox_id = Some(nb.id);
                } else if nb.atomic_num == 16 && b.order == 1 {
                    s_thio = Some((nb.id, b.id));
                }
            }
            if let (Some(ox), Some((st, ssb))) = (o_ox_id, s_thio) {
                ts_match = Some((idx, a.id, ox, st, ssb));
                break 'outer;
            }
        }
    }
    let (ts_idx, s_ox_id, o_ox_id, s_thio_id, ss_bond_id) = ts_match?;
    let ts_node = &nodes[ts_idx];
    let oh_idx = nodes.iter().enumerate().find(|(idx, n)| {
        if *idx == ts_idx { return false; }
        let f = node_formula(n);
        matches!(f.as_str(), "HLiO" | "HNaO" | "HKO" | "HRbO" | "HCsO" | "HO-")
            || contains_any(&n.title, &["氢氧化锂", "氢氧化钠", "氢氧化钾", "氢氧化铷", "氢氧化铯"])
            || {
                let tl = n.title.to_lowercase();
                contains_any(&tl, &["lioh", "naoh", "koh", "rboh", "csoh"])
            }
    })?.0;
    let oh_node = &nodes[oh_idx];
    let g_ts = &ts_node.graph;

    let collect_side = |start: u32| -> HashSet<u32> {
        let mut vis = HashSet::new();
        vis.insert(start);
        let mut q = VecDeque::new();
        q.push_back(start);
        while let Some(cur) = q.pop_front() {
            for b in &g_ts.bonds {
                if b.id == ss_bond_id { continue; }
                let nxt = if b.from == cur { b.to } else if b.to == cur { b.from } else { continue };
                if vis.insert(nxt) {
                    q.push_back(nxt);
                }
            }
        }
        vis
    };
    let side1 = collect_side(s_ox_id);
    if side1.contains(&s_thio_id) {
        return None;
    }
    let side2 = collect_side(s_thio_id);

    let clone_sub = |keep: &HashSet<u32>, offset: u32, dx: f64, dy: f64, mirror_x: bool| -> (Vec<AtomNode>, Vec<BondEdge>, HashMap<u32, u32>) {
        let mut id_map = HashMap::new();
        let mut next_a = offset;
        let px = g_ts.atoms.iter().find(|a| keep.contains(&a.id)).map(|a| a.pos_2d[0]).unwrap_or(0.0);
        let mut atoms = Vec::new();
        for a in &g_ts.atoms {
            if !keep.contains(&a.id) { continue; }
            let nid = next_a;
            next_a += 1;
            id_map.insert(a.id, nid);
            let mut c = a.clone();
            c.id = nid;
            let x = if mirror_x { px - (a.pos_2d[0] - px) + dx } else { a.pos_2d[0] + dx };
            c.pos_2d = [x, a.pos_2d[1] + dy];
            c.pos_3d = None;
            atoms.push(c);
        }
        let mut next_b = offset.saturating_mul(10);
        let mut bonds = Vec::new();
        for b in &g_ts.bonds {
            if !keep.contains(&b.from) || !keep.contains(&b.to) { continue; }
            let (Some(&f), Some(&t)) = (id_map.get(&b.from), id_map.get(&b.to)) else { continue };
            let mut c = b.clone();
            c.id = next_b;
            next_b += 1;
            c.from = f;
            c.to = t;
            bonds.push(c);
        }
        (atoms, bonds, id_map)
    };

    let metal_z = oh_node
        .graph
        .atoms
        .iter()
        .find(|a| matches!(a.atomic_num, 3 | 11 | 19 | 37 | 55))
        .map(|a| a.atomic_num);
    let metal_sym = metal_z.map(|z| element_by_num(z).symbol).unwrap_or("");
    let metal_zh = match metal_z {
        Some(3) => "锂",
        Some(11) => "钠",
        Some(19) => "钾",
        Some(37) => "铷",
        Some(55) => "铯",
        _ => metal_sym,
    };

    let make_disulfide = |id: &str, left_ids: &HashSet<u32>, left_s: u32, right_ids: &HashSet<u32>, right_s: u32| -> Option<ChemGraph> {
        let (mut a1, mut b1, m1) = clone_sub(left_ids, 1, 0.0, 0.0, false);
        let s1_new = *m1.get(&left_s)?;
        let s1_pos = a1.iter().find(|a| a.id == s1_new)?.pos_2d;
        let rs_orig = g_ts.atoms.iter().find(|a| a.id == right_s)?.pos_2d;
        let (a2, b2, m2) = clone_sub(right_ids, 100, s1_pos[0] + 1.55 - rs_orig[0], s1_pos[1] - rs_orig[1], true);
        let s2_new = *m2.get(&right_s)?;
        a1.extend(a2);
        b1.extend(b2);
        b1.push(BondEdge { id: 9999, from: s1_new, to: s2_new, order: 1, stereo: BondStereo::None });
        let mut g = ChemGraph::new(id);
        g.atoms = a1;
        g.bonds = b1;
        Some(finalize_graph(g, false))
    };

    let make_sulfinate = |id: &str| -> Option<ChemGraph> {
        let (mut atoms, mut bonds, map) = clone_sub(&side1, 1, 0.0, 0.0, false);
        let s_new = *map.get(&s_ox_id)?;
        let s_pos = atoms.iter().find(|a| a.id == s_new)?.pos_2d;
        let mut o_new = AtomNode::new(200, 8, s_pos[0] + 1.4, s_pos[1] - 0.6);
        o_new.formal_charge = -1;
        o_new.lone_pairs = 3;
        atoms.push(o_new);
        if let Some(mz) = metal_z {
            let mut ma = AtomNode::new(201, mz, s_pos[0] + 2.8, s_pos[1] - 0.6);
            ma.formal_charge = 1;
            atoms.push(ma);
        }
        bonds.push(BondEdge { id: 9998, from: s_new, to: 200, order: 1, stereo: BondStereo::None });
        let mut g = ChemGraph::new(id);
        g.atoms = atoms;
        g.bonds = bonds;
        Some(finalize_graph(g, false))
    };

    let mut side1_no_o = side1.clone();
    side1_no_o.remove(&o_ox_id);
    let tmp1 = {
        let (a, b, _) = clone_sub(&side1_no_o, 1, 0.0, 0.0, false);
        let mut g = ChemGraph::new("tmp1");
        g.atoms = a;
        g.bonds = b;
        finalize_graph(g, false)
    };
    let tmp2 = {
        let (a, b, _) = clone_sub(&side2, 1, 0.0, 0.0, false);
        let mut g = ChemGraph::new("tmp2");
        g.atoms = a;
        g.bonds = b;
        finalize_graph(g, false)
    };
    let is_sym = compute_summary(&tmp1).formula == compute_summary(&tmp2).formula;
    let disulfide_main = make_disulfide("ts_disulfide_22", &side2, s_thio_id, &side2, s_thio_id)?;
    let sulfinate = make_sulfinate("ts_sulfinate")?;
    let water = mk_graph("ts_h2o", &[AtomInit::new(1, 8, 0.0, 0.0).ih(2).lp(2)], &[]);

    let mut new_nodes = Vec::new();
    let mut product_refs = Vec::new();
    let mut product_coeffs = Vec::new();
    if is_sym {
        new_nodes.push(SandboxNodeBpCore {
            temp_key: "ts_disulfide".into(),
            title: "二硫化物产物".into(),
            kind: None,
            spin_label: None,
            notes: "由硫代亚磺酸酯碱促歧化生成的对称二硫醚（R–S–S–R）".into(),
            graph: disulfide_main,
        });
        product_refs.push("new:ts_disulfide".into());
        product_coeffs.push(2);
    } else {
        let cross = make_disulfide("ts_disulfide_12", &side1_no_o, s_ox_id, &side2, s_thio_id)?;
        new_nodes.push(SandboxNodeBpCore {
            temp_key: "ts_disulfide_sym".into(),
            title: "对称二硫化物产物".into(),
            kind: None,
            spin_label: None,
            notes: "由 R²–S⁻ 歧化偶联生成的对称二硫醚（R²–S–S–R²）".into(),
            graph: disulfide_main,
        });
        new_nodes.push(SandboxNodeBpCore {
            temp_key: "ts_disulfide_cross".into(),
            title: "不对称二硫化物产物".into(),
            kind: None,
            spin_label: None,
            notes: "由 R¹–S 与 R²–S 交叉偶联生成的二硫醚（R¹–S–S–R²）".into(),
            graph: cross,
        });
        product_refs.push("new:ts_disulfide_sym".into());
        product_refs.push("new:ts_disulfide_cross".into());
        product_coeffs.push(1);
        product_coeffs.push(1);
    }
    new_nodes.push(SandboxNodeBpCore {
        temp_key: "ts_sulfinate".into(),
        title: if !metal_zh.is_empty() { format!("亚磺酸{metal_zh}") } else { "亚磺酸根阴离子".into() },
        kind: None,
        spin_label: None,
        notes: format!(
            "由 OH⁻ 进攻亚磺酰硫（S=O）裂解并氧化生成的亚磺酸盐（R¹–SO₂⁻{}）",
            if !metal_sym.is_empty() { format!(" {metal_sym}⁺") } else { String::new() }
        ),
        graph: sulfinate,
    });
    new_nodes.push(SandboxNodeBpCore {
        temp_key: "ts_water".into(),
        title: "水".into(),
        kind: None,
        spin_label: None,
        notes: "碱促歧化质子转移副产物 H₂O".into(),
        graph: water,
    });
    product_refs.push("new:ts_sulfinate".into());
    product_refs.push("new:ts_water".into());
    product_coeffs.push(2);
    product_coeffs.push(1);

    let oh_formula = node_formula(oh_node);
    let is_lioh_aprotic = (oh_formula == "HLiO" || oh_node.title.contains("氢氧化锂") || oh_node.title.to_lowercase().contains("lioh"))
        && matches!(cond.solvent.as_str(), "dmf" | "dmso" | "acetonitrile" | "anhydrous_thf" | "dcm");
    let hetero_note = if is_lioh_aprotic {
        format!(
            "注意：无水 LiOH 在极性非质子溶剂（{}）中溶解度极低，通常以悬浮固体形式存在，表观反应速率受固–液界面传质与痕量水分显著影响（若含微量水或加热，OH⁻ 还将缓慢碱解溶剂）。",
            cond.solvent.to_uppercase()
        )
    } else {
        String::new()
    };

    let mut competing = vec![
        CompetingPathwayCore {
            label: "碱促亲核裂解与歧化（主路径，已生成配平产物）".into(),
            severity: "info".into(),
            estimated_share: "主产物家族".into(),
            mechanism: "OH⁻ 进攻亚磺酰硫（S=O）发生亲核裂解并伴随质子转移与歧化，氧原子固定在亚磺酸盐（R–SO₂⁻）而非游离氧逸出。".into(),
            side_products: format!("二硫化物 + 亚磺酸{} + H₂O", if !metal_zh.is_empty() { metal_zh } else { "盐" }),
        },
        CompetingPathwayCore {
            label: "α-去质子 β-消除与烯丙基双键异构化".into(),
            severity: "warning".into(),
            estimated_share: "竞争副路径".into(),
            mechanism: "若 α-C 上存在活化氢（如烯丙基），强碱还可诱发 β-消除生成硫代羰基中间体并二聚或双键异构化。".into(),
            side_products: "乙烯基二噻英类、双键异构体".into(),
        },
    ];
    if is_lioh_aprotic {
        competing.push(CompetingPathwayCore {
            label: "非均相溶解度受限与溶剂碱解风险".into(),
            severity: "warning".into(),
            estimated_share: "相态/传质限制".into(),
            mechanism: "无水 LiOH 在非质子溶剂中主要呈悬浮固体，反应高度依赖痕量水分或升温；湿 DMF 中 OH⁻ 还可缓慢碱解 DMF 生成甲酸锂与二甲胺。".into(),
            side_products: "HCOOLi + Me₂NH（含水/加热时）".into(),
        });
    }

    Some(SandboxChannelResultCore {
        matched: true,
        title: "硫代亚磺酸酯碱促裂解与歧化".into(),
        summary: format!(
            "硫代亚磺酸酯（{}，R–S(=O)–S–R）与强碱（{}）在 {} K 下按 3:2 发生碱促亲核裂解与歧化：OH⁻ 进攻亚磺酰硫（S=O）断裂 S–S 键，氧原子固定为亚磺酸盐（R–SO₂⁻），另一侧生成二硫化物（R–S–S–R）与水（3 R–S(=O)–S–R + 2 MOH → 2 R–S–S–R + 2 R–SO₂M + H₂O，严格原子与电荷守恒）。{hetero_note}",
            ts_node.title, oh_node.title, cond.temp_k
        ),
        atlas_id: None,
        safety_warning: None,
        layer0_products_complete: None,
        funnel_stage: None,
        stage2_resolved: Some(true),
        delta_g_kj_mol: None,
        delta_g_dagger_kj_mol: None,
        half_life_label: None,
        kinetics_summary: None,
        reaction_class: Some("thiosulfinate_alkaline_cleavage".into()),
        confidence_tier: Some("competing".into()),
        mechanism_name: None,
        mechanism_stages: None,
        catalyst_node_ids: None,
        competing_pathways: competing,
        new_nodes,
        new_edges: vec![SandboxEdgeBpCore {
            reactant_refs: vec![format!("existing:{}", ts_node.id), format!("existing:{}", oh_node.id)],
            product_refs,
            catalyst_refs: None,
            reactant_coeffs: Some(vec![3, 2]),
            reactant_equivs: None,
            product_coeffs: Some(product_coeffs),
            reagents_text: format!("{} K · {}", cond.temp_k, cond.solvent),
            step_label: "硫代亚磺酸酯碱促裂解与歧化".into(),
            yield_percent: 78,
            arrow_kind: Some("forward".into()),
            atlas_id: None,
        }],
        dative_bond_hint: None,
        channel_tag: Some("thiosulfinate".into()),
    })
}

// ---------------------------------------------------------------------------
// 5. Alkali metal (Na/K/Li) + water / acidic -OH / aryl halide
// ---------------------------------------------------------------------------

struct AcidicOhSite { atom_id: u32, kind: &'static str, rank: u8 }
struct ArylHalideSite { c_id: u32, x_id: u32, x_z: u8, bond_id: u32, sym: &'static str }

fn find_all_acidic_oh_sites(g: &ChemGraph) -> Vec<AcidicOhSite> {
    let amap: HashMap<u32, &AtomNode> = g.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for b in &g.bonds {
        adj.entry(b.from).or_default().push((b.to, b.order));
        adj.entry(b.to).or_default().push((b.from, b.order));
    }
    let mut sites = Vec::new();
    for a in &g.atoms {
        if a.atomic_num != 8 || a.formal_charge != 0 { continue; }
        let nbs = adj.get(&a.id).map(|v| v.as_slice()).unwrap_or(&[]);
        let has_exp_h = nbs.iter().any(|(to, _)| amap.get(to).map(|x| x.atomic_num) == Some(1));
        if a.implicit_h == 0 && !has_exp_h { continue; }
        let Some(&(c_to, _)) = nbs.iter().find(|(to, ord)| *ord == 1 && amap.get(to).map(|x| x.atomic_num) == Some(6)) else {
            continue;
        };
        let c_nbs = adj.get(&c_to).map(|v| v.as_slice()).unwrap_or(&[]);
        let is_carb = c_nbs.iter().any(|(to, ord)| *ord == 2 && amap.get(to).map(|x| x.atomic_num) == Some(8));
        let is_phen = !is_carb && c_nbs.iter().any(|(to, ord)| *ord == 2 && amap.get(to).map(|x| x.atomic_num) == Some(6));
        let (kind, rank) = if is_carb { ("carboxylic", 3) } else if is_phen { ("phenolic", 2) } else { ("alcohol", 1) };
        sites.push(AcidicOhSite { atom_id: a.id, kind, rank });
    }
    sites.sort_by(|x, y| y.rank.cmp(&x.rank));
    sites
}

fn find_aryl_halide_sites(g: &ChemGraph) -> Vec<ArylHalideSite> {
    let amap: HashMap<u32, &AtomNode> = g.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for b in &g.bonds {
        adj.entry(b.from).or_default().push((b.to, b.order));
        adj.entry(b.to).or_default().push((b.from, b.order));
    }
    let mut out = Vec::new();
    for b in &g.bonds {
        if b.order != 1 { continue; }
        let (Some(a1), Some(a2)) = (amap.get(&b.from), amap.get(&b.to)) else { continue };
        let pair = if a1.atomic_num == 6 && matches!(a2.atomic_num, 17 | 35 | 53) {
            Some((*a1, *a2))
        } else if a2.atomic_num == 6 && matches!(a1.atomic_num, 17 | 35 | 53) {
            Some((*a2, *a1))
        } else {
            None
        };
        let Some((c_a, x_a)) = pair else { continue };
        let c_nbs = adj.get(&c_a.id).map(|v| v.as_slice()).unwrap_or(&[]);
        if !c_nbs.iter().any(|(to, ord)| *ord >= 2 && amap.get(to).map(|x| x.atomic_num) == Some(6)) {
            continue;
        }
        let sym = match x_a.atomic_num { 17 => "Cl", 35 => "Br", _ => "I" };
        out.push(ArylHalideSite { c_id: c_a.id, x_id: x_a.id, x_z: x_a.atomic_num, bond_id: b.id, sym });
    }
    out
}

fn deprotonate_oh_sites(base: &ChemGraph, target_ids: &[u32], metal_z: u8, suffix: &str) -> ChemGraph {
    let mut g = base.clone();
    g.id = format!("sb-salt-{suffix}");
    g.revision += 1;
    let mut next_id = g.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
    for (idx, &tid) in target_ids.iter().enumerate() {
        let pos = if let Some(o) = g.atoms.iter_mut().find(|a| a.id == tid) {
            if o.implicit_h > 0 {
                o.implicit_h -= 1;
            } else {
                // Remove one explicit H bonded to O
                let h_bond_pos = g.bonds.iter().position(|b| {
                    let other = if b.from == tid { b.to } else if b.to == tid { b.from } else { return false };
                    g.atoms.iter().any(|a| a.id == other && a.atomic_num == 1)
                });
                if let Some(hb_idx) = h_bond_pos {
                    let hb = g.bonds.remove(hb_idx);
                    let h_id = if hb.from == tid { hb.to } else { hb.from };
                    g.atoms.retain(|a| a.id != h_id);
                }
            }
            if let Some(o2) = g.atoms.iter_mut().find(|a| a.id == tid) {
                o2.formal_charge = -1;
                o2.lone_pairs = 3;
                o2.pos_2d
            } else {
                continue;
            }
        } else {
            continue;
        };
        let dx = if idx % 2 == 0 { -48.0 } else { 48.0 };
        let dy = if idx % 2 == 0 { 0.0 } else { -24.0 };
        let mut ma = AtomNode::new(next_id, metal_z, pos[0] + dx, pos[1] + dy);
        next_id += 1;
        ma.formal_charge = 1;
        g.atoms.push(ma);
    }
    finalize_graph(g, false)
}

fn dehalogenate_first_site(base: &ChemGraph, site: &ArylHalideSite) -> ChemGraph {
    let mut g = base.clone();
    g.id = "sb-dehalo".into();
    g.revision += 1;
    g.bonds.retain(|b| b.id != site.bond_id);
    g.atoms.retain(|a| a.id != site.x_id);
    if let Some(ca) = g.atoms.iter_mut().find(|a| a.id == site.c_id) {
        ca.implicit_h = ca.implicit_h.saturating_add(1);
    }
    finalize_graph(g, false)
}

fn g_h2() -> ChemGraph {
    mk_graph("sb-h2", &[AtomInit::new(1, 1, 224.0, 190.0), AtomInit::new(2, 1, 296.0, 190.0)], &[BondInit::new(1, 2, 1)])
}

fn g_ion_pair(id: &str, z1: u8, fc1: i8, lp1: u8, z2: u8, fc2: i8, lp2: u8, ih2: u8) -> ChemGraph {
    mk_graph(
        id,
        &[AtomInit::new(1, z1, 215.0, 190.0).fc(fc1).lp(lp1), AtomInit::new(2, z2, 295.0, 190.0).fc(fc2).lp(lp2).ih(ih2)],
        &[],
    )
}

fn try_alkali_metal_channel(nodes: &[SandboxNodeInputCore], cond: &SandboxCondCore) -> Option<SandboxChannelResultCore> {
    let alkali = nodes.iter().find(|n| {
        matches!(node_formula(n).as_str(), "Na" | "K" | "Li")
            && n.graph.atoms.len() == 1
            && n.graph.bonds.is_empty()
            && n.graph.atoms[0].formal_charge == 0
            && n.graph.atoms[0].implicit_h == 0
    })?;
    let metal_z = alkali.graph.atoms.first().map(|a| a.atomic_num).unwrap_or(11);
    let (metal_sym, metal_zh) = match metal_z {
        19 => ("K", "钾"),
        3 => ("Li", "锂"),
        _ => ("Na", "钠"),
    };
    if let Some(h2o) = nodes.iter().find(|n| node_formula(n) == "H2O") {
        let moh = g_ion_pair(&format!("sb-{}oh", metal_sym.to_lowercase()), metal_z, 1, 0, 8, -1, 3, 1);
        let alkali_dg = match metal_z { 19 => -393.0, 3 => -405.0, _ => -367.0 };
        return Some(SandboxChannelResultCore {
            matched: true,
            title: format!("金属{metal_zh}遇水剧烈单电子氧化还原（2 {metal_sym} + 2 H₂O → 2 {metal_sym}OH + H₂）"),
            summary: format!("{metal_sym} 的外层单电子迅速还原水分子中的 H⁺，生成 {metal_sym}⁺ OH⁻ 强碱离子对并剧烈释放易燃 H₂ 气体！"),
            atlas_id: Some("inorg_redox_set".into()),
            safety_warning: Some(format!("高危剧烈放热反应：金属{metal_zh}遇水可能引燃释放出的氢气并发生飞溅爆炸！")),
            layer0_products_complete: None,
            funnel_stage: None,
            stage2_resolved: None,
            delta_g_kj_mol: Some(alkali_dg),
            delta_g_dagger_kj_mol: Some(18.0),
            half_life_label: None,
            kinetics_summary: None,
            reaction_class: Some("alkali_water".into()),
            confidence_tier: None,
            mechanism_name: None,
            mechanism_stages: None,
            catalyst_node_ids: None,
            competing_pathways: Vec::new(),
            new_nodes: vec![
                SandboxNodeBpCore {
                    temp_key: "prod_moh".into(),
                    title: format!("氢氧化{metal_zh} ({metal_sym}OH)"),
                    kind: None,
                    spin_label: None,
                    notes: format!("{metal_sym}⁺ / OH⁻ 强碱离子对"),
                    graph: moh,
                },
                SandboxNodeBpCore {
                    temp_key: "prod_h2".into(),
                    title: "氢气".into(),
                    kind: None,
                    spin_label: Some("易燃气体".into()),
                    notes: "单电子还原产氢".into(),
                    graph: g_h2(),
                },
            ],
            new_edges: vec![SandboxEdgeBpCore {
                reactant_refs: vec![format!("existing:{}", alkali.id), format!("existing:{}", h2o.id)],
                product_refs: vec!["new:prod_moh".into(), "new:prod_h2".into()],
                catalyst_refs: None,
                reactant_coeffs: None,
                reactant_equivs: None,
                product_coeffs: None,
                reagents_text: "剧烈放热 SET".into(),
                step_label: "金属置换".into(),
                yield_percent: 99,
                arrow_kind: Some("forward".into()),
                atlas_id: Some("inorg_redox_set".into()),
            }],
            dative_bond_hint: None,
            channel_tag: Some("alkali_water".into()),
        });
    }

    let org = nodes.iter().filter(|n| n.id != alkali.id && node_formula(n) != "H2O").find_map(|n| {
        let oh_sites = find_all_acidic_oh_sites(&n.graph);
        let halo_sites = find_aryl_halide_sites(&n.graph);
        if oh_sites.is_empty() && halo_sites.is_empty() {
            return None;
        }
        let heavy = n.graph.atoms.iter().filter(|a| a.atomic_num > 1).count();
        Some((n, oh_sites, halo_sites, heavy))
    })?;
    let (org_node, oh_sites, halo_sites, heavy_count) = org;
    let s_label = solvent_label_zh(&cond.solvent);
    let temp_c = (cond.temp_k - 273.15).round() as i32;
    let mut competing = Vec::new();

    if !oh_sites.is_empty() {
        let p_site = &oh_sites[0];
        let s_site = oh_sites.get(1);
        let kind_label = |k: &str| match k {
            "carboxylic" => "羧基 (-COOH)",
            "phenolic" => "酚羟基 (Ar-OH)",
            _ => "醇羟基 (R-OH)",
        };
        let is_neat_passiv = cond.solvent == "neat" && heavy_count >= 8 && cond.temp_k < 450.0;
        let do_di = s_site.is_some() && cond.equiv >= 1.9 && !is_neat_passiv;
        let targets: Vec<u32> = if do_di {
            if let Some(ss) = s_site { vec![p_site.atom_id, ss.atom_id] } else { vec![p_site.atom_id] }
        } else {
            vec![p_site.atom_id]
        };
        let salt_graph = deprotonate_oh_sites(&org_node.graph, &targets, metal_z, if do_di { "di" } else { "mono" });
        let has_halo = !halo_sites.is_empty();
        let strong_dehalo = has_halo
            && (cond.solvent == "liquid_nh3"
                || (cond.equiv >= 2.5 && cond.temp_k >= 373.0)
                || (cond.solvent == "neat" && cond.temp_k >= 450.0)
                || (cond.solvent == "protic_alcohol" && cond.equiv >= 2.2));
        let mild_dehalo = has_halo && !strong_dehalo && (cond.temp_k >= 333.0 || cond.equiv >= 2.0);
        let salt_label = if do_di {
            format!("{}二{metal_zh}盐 (2 {metal_sym}⁺)", org_node.title)
        } else if is_neat_passiv {
            format!("{}表层一{metal_zh}盐（钝化受阻）", org_node.title)
        } else {
            format!("{}一{metal_zh}盐 ({metal_sym}⁺)", org_node.title)
        };
        let mut new_nodes = vec![
            SandboxNodeBpCore {
                temp_key: "prod_org_salt".into(),
                title: salt_label,
                kind: None,
                spin_label: None,
                notes: if let (true, Some(ss)) = (do_di, s_site) {
                    format!("{} + {} 双去质子化二{metal_zh}盐（{} equiv {metal_sym}, {s_label}, {} K）", kind_label(p_site.kind), kind_label(ss.kind), cond.equiv, cond.temp_k)
                } else {
                    format!("{} 优先去质子化一{metal_zh}盐（{} equiv {metal_sym}, {s_label}, {} K）", kind_label(p_site.kind), cond.equiv, cond.temp_k)
                },
                graph: salt_graph.clone(),
            },
            SandboxNodeBpCore {
                temp_key: "prod_h2_org".into(),
                title: "氢气".into(),
                kind: None,
                spin_label: Some("易燃气体".into()),
                notes: "活泼质子被金属单电子还原释放 H₂".into(),
                graph: g_h2(),
            },
        ];
        let (mc, sc, saltc) = if do_di { (2, 1, 1) } else { (2, 2, 2) };
        let main_yield = if is_neat_passiv { 15 } else if strong_dehalo { if cond.solvent == "liquid_nh3" { 42 } else { 58 } } else if do_di { 88 } else { 94 };
        let mut new_edges = vec![SandboxEdgeBpCore {
            reactant_refs: vec![format!("existing:{}", alkali.id), format!("existing:{}", org_node.id)],
            product_refs: vec!["new:prod_org_salt".into(), "new:prod_h2_org".into()],
            catalyst_refs: None,
            reactant_coeffs: Some(vec![mc, sc]),
            reactant_equivs: Some(vec![cond.equiv, 1.0]),
            product_coeffs: Some(vec![saltc, 1]),
            reagents_text: format!("{} equiv {metal_sym} · {s_label} · {} K ({temp_c} °C)", cond.equiv, cond.temp_k),
            step_label: if is_neat_passiv {
                "固相表层钝化受阻".into()
            } else if do_di {
                format!("双去质子化二{metal_zh}盐")
            } else {
                format!("优先{}成盐", kind_label(p_site.kind))
            },
            yield_percent: main_yield,
            arrow_kind: Some("forward".into()),
            atlas_id: None,
        }];
        if let (Some(ss), false) = (s_site, do_di) {
            competing.push(CompetingPathwayCore {
                label: format!("二去质子化竞争（{}）", kind_label(ss.kind)),
                severity: "info".into(),
                estimated_share: if cond.equiv >= 1.4 { "15–35%".into() } else { "< 5%".into() },
                mechanism: format!("当 {metal_sym} 投料提升至 ≥ 2.0 equiv 并适当加热时，次酸性位点 {} 也会被继续去质子化", kind_label(ss.kind)),
                side_products: format!("{}二{metal_zh}盐 + H₂↑", org_node.title),
            });
        }
        let mut safety = format!("放热产氢反应：金属{metal_zh}与酸性羟基反应放出易燃 H₂ 气体，需严格控温并在通风橱中操作。");
        if is_neat_passiv {
            competing.push(CompetingPathwayCore {
                label: "固-固界面包覆钝化（反应停滞）".into(),
                severity: "warning".into(),
                estimated_share: "主控瓶颈 (~85% 原料未转化)".into(),
                mechanism: format!("高熔点固态底物与金属{metal_zh}在无溶剂低温（{} K）下仅在接触面微弱反应，生成的不溶{metal_zh}盐壳迅速阻断传质", cond.temp_k),
                side_products: "未反应固体原料 + 局部过热热点".into(),
            });
            safety = format!("固相干混钝化与失控风险：{} K 下无溶剂混合极易表层钝化（转化率低），若强行加热至熔融（≥ 450 K）将瞬间剧烈放热并诱发脱氯/焦化。", cond.temp_k);
        }
        if cond.solvent == "water" {
            competing.push(CompetingPathwayCore {
                label: format!("水相主导竞争：2 {metal_sym} + 2 H₂O → 2 {metal_sym}OH + H₂↑"),
                severity: "danger".into(),
                estimated_share: "动力学绝对主导 (> 95% 初期消耗)".into(),
                mechanism: format!("过量水溶剂与金属{metal_zh}瞬间发生剧烈单电子放氢生成 {metal_sym}OH，随后由 {metal_sym}OH 在水相中与底物发生酸碱中和成盐"),
                side_products: format!("{metal_sym}OH 强碱溶液 + 大量易燃 H₂↑（飞溅/燃爆风险）"),
            });
            safety = format!("高危遇水爆炸风险：当前溶剂为水相，金属{metal_zh}将先与水剧烈反应放热并引燃 H₂↑，严禁直接向水溶液中投入大块金属{metal_zh}！");
        }
        if strong_dehalo {
            let fh = &halo_sites[0];
            let dehalo_g = dehalogenate_first_site(&salt_graph, fh);
            let mx_g = g_ion_pair(&format!("sb-{}{}", metal_sym.to_lowercase(), fh.sym.to_lowercase()), metal_z, 1, 0, fh.x_z, -1, 4, 0);
            let dehalo_f = compute_summary(&dehalo_g).formula;
            new_nodes.push(SandboxNodeBpCore {
                temp_key: "prod_dehalo".into(),
                title: format!("还原脱{}副产物 ({dehalo_f})", fh.sym),
                kind: None,
                spin_label: None,
                notes: format!("SET 单电子进攻芳环 C–{} σ* 轨道发生还原脱卤的竞争副产物", fh.sym),
                graph: dehalo_g,
            });
            new_nodes.push(SandboxNodeBpCore {
                temp_key: "prod_mx".into(),
                title: format!("{metal_sym}{}（脱卤副产盐）", fh.sym),
                kind: None,
                spin_label: None,
                notes: format!("芳环还原脱{}释放的卤化{metal_zh}离子对", fh.sym),
                graph: mx_g,
            });
            new_edges.push(if do_di {
                SandboxEdgeBpCore {
                    reactant_refs: vec![format!("existing:{}", alkali.id), format!("existing:{}", org_node.id)],
                    product_refs: vec!["new:prod_dehalo".into(), "new:prod_mx".into(), "new:prod_h2_org".into()],
                    catalyst_refs: None,
                    reactant_coeffs: Some(vec![6, 2]),
                    reactant_equivs: Some(vec![cond.equiv, 1.0]),
                    product_coeffs: Some(vec![2, 2, 1]),
                    reagents_text: format!("竞争副路径：SET 还原脱{} ({s_label}, {} K)", fh.sym, cond.temp_k),
                    step_label: format!("竞争：芳环还原脱{}", fh.sym),
                    yield_percent: if cond.solvent == "liquid_nh3" { 52 } else { 34 },
                    arrow_kind: Some("forward".into()),
                    atlas_id: None,
                }
            } else {
                SandboxEdgeBpCore {
                    reactant_refs: vec![format!("existing:{}", alkali.id), format!("existing:{}", org_node.id)],
                    product_refs: vec!["new:prod_dehalo".into(), "new:prod_mx".into()],
                    catalyst_refs: None,
                    reactant_coeffs: Some(vec![2, 1]),
                    reactant_equivs: Some(vec![cond.equiv, 1.0]),
                    product_coeffs: Some(vec![1, 1]),
                    reagents_text: format!("竞争副路径：SET 还原脱{} ({s_label}, {} K)", fh.sym, cond.temp_k),
                    step_label: format!("竞争：芳环还原脱{}", fh.sym),
                    yield_percent: if cond.solvent == "liquid_nh3" { 52 } else { 34 },
                    arrow_kind: Some("forward".into()),
                    atlas_id: None,
                }
            });
            competing.push(CompetingPathwayCore {
                label: format!("芳环单电子还原脱{}（强竞争副路径）", fh.sym),
                severity: "danger".into(),
                estimated_share: if cond.solvent == "liquid_nh3" { "45–70%".into() } else { "25–45%".into() },
                mechanism: format!("在 {s_label} / {} K / {} equiv 过量 {metal_sym} 下，溶剂化电子或金属表面单电子注入芳环 C–{} 反键轨道，裂解为芳基自由基并进一步还原质子化", cond.temp_k, cond.equiv, fh.sym),
                side_products: format!("单脱{}盐 + {metal_sym}{}（过量时可进一步全脱卤）", fh.sym, fh.sym),
            });
            safety = format!("⚠️ 强还原脱卤竞争警告：当前条件（{} equiv {metal_sym}, {s_label}, {} K）下不仅会去质子化成盐，还会触发芳环 C–{} 还原脱卤副反应，生成 {metal_sym}{} 与脱卤混合物！", cond.equiv, cond.temp_k, fh.sym, fh.sym);
        } else if mild_dehalo {
            let fh = &halo_sites[0];
            competing.push(CompetingPathwayCore {
                label: format!("潜在芳环还原脱{}风险", fh.sym),
                severity: "warning".into(),
                estimated_share: "5–15%".into(),
                mechanism: format!("底物含有 {} 个芳基卤代位点 (Ar–{})，继续升温（≥ 373 K）或加大 {metal_sym} 过量（≥ 2.5 equiv）将显著诱发 SET 还原脱卤", halo_sites.len(), fh.sym),
                side_products: format!("脱{}副产物 + {metal_sym}{}", fh.sym, fh.sym),
            });
        }
        let title = if is_neat_passiv {
            format!("金属{metal_zh}与{}（无溶剂固相钝化受阻）", org_node.title)
        } else if strong_dehalo {
            format!("金属{metal_zh}与{}：成盐放氢 ⇄ 芳环还原脱卤竞争", org_node.title)
        } else if do_di {
            format!("金属{metal_zh}与{}的双去质子化二{metal_zh}盐反应", org_node.title)
        } else {
            format!("金属{metal_zh}与{}的{}置换放氢反应", org_node.title, kind_label(p_site.kind))
        };
        let summary = if is_neat_passiv {
            format!("无溶剂 {} K 条件下高熔点固体底物与金属 {metal_sym} 仅发生表层微弱反应并被不溶盐壳钝化（预估转化率 ~15%）；建议改用无水 THF 溶剂或控制熔融风险。", cond.temp_k)
        } else if strong_dehalo {
            let fh = &halo_sites[0];
            format!("在 {} equiv {metal_sym} / {s_label} / {} K 条件下，除去质子化生成{} {metal_zh}盐与 H₂↑ 外，还显式触发了芳环 C–{} 单电子还原脱卤竞争路径（生成 {metal_sym}{} 与脱卤产物）。", cond.equiv, cond.temp_k, if do_di { "二" } else { "一" }, fh.sym, fh.sym)
        } else if let (true, Some(ss)) = (do_di, s_site) {
            format!("在 {} equiv 过量 {metal_sym}（{s_label}, {} K）下，{} 与 {} 依次去质子化，生成对应二{metal_zh}盐并释放 H₂↑。", cond.equiv, cond.temp_k, kind_label(p_site.kind), kind_label(ss.kind))
        } else {
            format!("在 {} equiv {metal_sym}（{s_label}, {} K）下，优先还原酸性最强的 {} 生成一{metal_zh}盐并放出 H₂↑。", cond.equiv, cond.temp_k, kind_label(p_site.kind))
        };
        return Some(SandboxChannelResultCore {
            matched: true,
            title,
            summary,
            atlas_id: None,
            safety_warning: Some(safety),
            layer0_products_complete: None,
            funnel_stage: None,
            stage2_resolved: None,
            delta_g_kj_mol: Some(if is_neat_passiv { -25.0 } else if do_di { -260.0 } else { -145.0 }),
            delta_g_dagger_kj_mol: Some(if is_neat_passiv { 78.0 } else { 28.0 }),
            half_life_label: None,
            kinetics_summary: None,
            reaction_class: Some("alkali_organic_salt".into()),
            confidence_tier: None,
            mechanism_name: None,
            mechanism_stages: None,
            catalyst_node_ids: None,
            competing_pathways: competing,
            new_nodes,
            new_edges,
            dative_bond_hint: None,
            channel_tag: Some("alkali_org".into()),
        });
    }

    // Case 9b-II: aryl halide only (no acidic -OH)
    let fh = halo_sites.first()?;
    let dehalo_g = dehalogenate_first_site(&org_node.graph, fh);
    let dehalo_f = compute_summary(&dehalo_g).formula;
    let mx_g = g_ion_pair(&format!("sb-{}{}", metal_sym.to_lowercase(), fh.sym.to_lowercase()), metal_z, 1, 0, fh.x_z, -1, 4, 0);
    Some(SandboxChannelResultCore {
        matched: true,
        title: format!("金属{metal_zh}介导芳基卤化物还原脱{}（含偶联竞争）", fh.sym),
        summary: format!("在 {} equiv {metal_sym} / {s_label} / {} K 条件下，金属 {metal_sym} 通过单电子转移裂解 Ar–{} 键生成脱卤产物与 {metal_sym}{}。", cond.equiv, cond.temp_k, fh.sym, fh.sym),
        atlas_id: None,
        safety_warning: Some("强还原脱卤反应：注意控制放热与自由基自偶联副产物。".into()),
        layer0_products_complete: None,
        funnel_stage: None,
        stage2_resolved: None,
        delta_g_kj_mol: Some(-185.0),
        delta_g_dagger_kj_mol: Some(68.0),
        half_life_label: None,
        kinetics_summary: None,
        reaction_class: Some("alkali_dehalogenation".into()),
        confidence_tier: None,
        mechanism_name: None,
        mechanism_stages: None,
        catalyst_node_ids: None,
        competing_pathways: vec![CompetingPathwayCore {
            label: "Wurtz–Fittig 芳基自由基偶联竞争".into(),
            severity: "warning".into(),
            estimated_share: if cond.solvent == "anhydrous_thf" { "30–50%".into() } else { "10–25%".into() },
            mechanism: "无质子源时芳基钠/芳基自由基易发生自偶联生成联芳基副产物".into(),
            side_products: format!("联芳基二聚体 + {metal_sym}{}", fh.sym),
        }],
        new_nodes: vec![
            SandboxNodeBpCore {
                temp_key: "prod_dehalo_only".into(),
                title: format!("还原脱{}产物 ({dehalo_f})", fh.sym),
                kind: None,
                spin_label: None,
                notes: format!("Ar–{} 还原脱卤主产物", fh.sym),
                graph: dehalo_g,
            },
            SandboxNodeBpCore {
                temp_key: "prod_mx_only".into(),
                title: format!("{metal_sym}{}", fh.sym),
                kind: None,
                spin_label: None,
                notes: format!("脱卤生成的卤化{metal_zh}"),
                graph: mx_g,
            },
        ],
        new_edges: vec![SandboxEdgeBpCore {
            reactant_refs: vec![format!("existing:{}", alkali.id), format!("existing:{}", org_node.id)],
            product_refs: vec!["new:prod_dehalo_only".into(), "new:prod_mx_only".into()],
            catalyst_refs: None,
            reactant_coeffs: Some(vec![2, 1]),
            reactant_equivs: Some(vec![cond.equiv, 1.0]),
            product_coeffs: Some(vec![1, 1]),
            reagents_text: format!("{} equiv {metal_sym} · {s_label} · {} K", cond.equiv, cond.temp_k),
            step_label: format!("SET 还原脱{}", fh.sym),
            yield_percent: if cond.temp_k >= 350.0 { 72 } else { 45 },
            arrow_kind: Some("forward".into()),
            atlas_id: None,
        }],
        dative_bond_hint: None,
        channel_tag: Some("alkali_dehalo".into()),
    })
}

// ---------------------------------------------------------------------------
// 6. Haber-Bosch catalytic ammonia synthesis (multi-reactant)
// ---------------------------------------------------------------------------

pub fn try_haber_bosch_core(
    nodes: &[SandboxNodeInputCore],
    cond: &SandboxCondCore,
    inferred_catalyst: Option<&str>,
) -> Option<SandboxChannelResultCore> {
    if cond.temp_k < 473.0 {
        return None;
    }
    let n2 = nodes.iter().find(|n| node_formula(n) == "N2")?;
    let h2 = nodes.iter().find(|n| node_formula(n) == "H2")?;
    let cat_metals: Vec<&SandboxNodeInputCore> = nodes
        .iter()
        .filter(|n| matches!(node_formula(n).as_str(), "Fe" | "Ru" | "Os"))
        .collect();
    let cat_str = cond.catalyst.as_deref().or(inferred_catalyst).unwrap_or("").to_lowercase();
    let has_haber_cat = !cat_metals.is_empty()
        || contains_any(&cat_str, &["fe", "铁", "ru", "钌", "os", "haber", "哈伯"]);
    if !has_haber_cat {
        return None;
    }
    let promoters: Vec<&SandboxNodeInputCore> = nodes
        .iter()
        .filter(|n| matches!(node_formula(n).as_str(), "Al2O3" | "K2O" | "CaO" | "MgO"))
        .collect();
    let has_k2o = promoters.iter().any(|n| node_formula(n) == "K2O");
    let has_al2o3 = promoters.iter().any(|n| node_formula(n) == "Al2O3");
    let mut cat_ids: Vec<String> = cat_metals.iter().chain(promoters.iter()).map(|n| n.id.clone()).collect();
    cat_ids.sort();
    cat_ids.dedup();
    let p_atm = cond.pressure_bar.max(0.01);
    let dg_std = -92.4 + 0.1988 * cond.temp_k;
    let dg_press = -2.0 * 0.008314 * cond.temp_k * p_atm.ln();
    let dg_total = ((dg_std + dg_press) * 10.0).round() / 10.0;
    let dg_barrier = if has_k2o { 72.0 } else { 84.0 };
    let nh3 = mk_graph("haber-nh3", &[AtomInit::new(1, 7, 260.0, 190.0).ih(3).lp(1)], &[]);
    let has_lialh4 = nodes.iter().any(|n| {
        let f = node_formula(n);
        f == "AlH4Li" || (f == "AlLi" && contains_any(&n.title, &["氢化铝锂", "LiAlH4", "LAH"]))
    });
    let prom_desc = if !promoters.is_empty() {
        let names = promoters.iter().map(|n| n.title.as_str()).collect::<Vec<_>>().join(" + ");
        format!(
            "（含助催化剂 {names}：{}{}）",
            if has_al2o3 { "Al₂O₃ 防烧结结构助剂" } else { "" },
            if has_k2o { format!("{}K₂O 供电子降低 N≡N 解离能垒", if has_al2o3 { "，" } else { "" }) } else { String::new() }
        )
    } else {
        String::new()
    };
    let sign = if dg_total > 0.0 { "+" } else { "" };
    Some(SandboxChannelResultCore {
        matched: true,
        title: "哈伯-博施催化合成氨（N₂ + 3 H₂ ⇌ 2 NH₃）".into(),
        summary: format!(
            "在 {} K、{p_atm} bar 与铁基催化剂{prom_desc}表面上，N₂ 发生解离化学吸附（决速步 ΔG‡ ≈ {dg_barrier} kJ/mol），随后与吸附态 *H 逐步加氢生成 NH₃（N₂ + 3 H₂ ⇌ 2 NH₃，ΔG ≈ {sign}{dg_total} kJ/mol）。加压（Δn = -2）显著推动平衡向合成氨方向移动。",
            cond.temp_k
        ),
        atlas_id: None,
        safety_warning: if has_lialh4 {
            Some("⚠ 检测到同锅含氢化铝锂（LiAlH₄）：LiAlH₄ 在 > 423 K（150 °C）即发生剧烈热分解（放 H₂），不可与高温高压哈伯法合成氨体系同锅共存，已将其标记为非催化旁观/失活组分。".into())
        } else {
            None
        },
        layer0_products_complete: Some(true),
        funnel_stage: Some("Stage 2B".into()),
        stage2_resolved: Some(true),
        delta_g_kj_mol: Some(dg_total),
        delta_g_dagger_kj_mol: Some(dg_barrier),
        half_life_label: Some(if cond.temp_k >= 573.0 { "秒级（表面催化）".into() } else { "分钟级（表面催化）".into() }),
        kinetics_summary: Some(format!("ΔG({} K, {p_atm} bar) ≈ {sign}{dg_total} kJ/mol · ΔG‡ ≈ {dg_barrier} kJ/mol（多相铁基催化）", cond.temp_k)),
        reaction_class: Some("catalytic_hydrogenation".into()),
        confidence_tier: Some("high".into()),
        mechanism_name: Some("Haber–Bosch 多相表面解离加氢机理".into()),
        mechanism_stages: Some(vec![
            MechanismStageCore {
                kind: "ts".into(),
                short_label: "TS₁ (N≡N 解离)".into(),
                label: "TS₁：N₂ 在 Fe/K₂O 表面解离化学吸附（决速步）".into(),
                xi: 0.35,
                description: format!("K₂O 电子助剂向 Fe d 带供电子，反键 π* 反馈削弱 N≡N 三键，活化能垒降至 ΔG‡ ≈ {dg_barrier} kJ/mol。"),
            },
            MechanismStageCore {
                kind: "intermediate".into(),
                short_label: "Int (*NH / *NH₂)".into(),
                label: "表面吸附中间体：*N + *H → *NH → *NH₂".into(),
                xi: 0.65,
                description: "H₂ 在 Fe 表面无垒解离为 *H，逐步迁移加氢形成表面 *NH 与 *NH₂ 中间体。".into(),
            },
            MechanismStageCore {
                kind: "ts".into(),
                short_label: "TS₂ (NH₃ 脱附)".into(),
                label: "TS₂：*NH₃ 表面脱附释放气相氨".into(),
                xi: 0.88,
                description: "最终加氢生成 *NH₃ 并从铁表面脱附，催化剂活性位点再生进入下一循环。".into(),
            },
        ]),
        catalyst_node_ids: Some(cat_ids),
        competing_pathways: Vec::new(),
        new_nodes: vec![SandboxNodeBpCore {
            temp_key: "haber_nh3".into(),
            title: "氨 (NH₃)".into(),
            kind: None,
            spin_label: Some("主产物".into()),
            notes: format!("哈伯-博施法主产物（{} K, {p_atm} bar, ΔG ≈ {sign}{dg_total} kJ/mol）", cond.temp_k),
            graph: nh3,
        }],
        new_edges: vec![SandboxEdgeBpCore {
            reactant_refs: vec![format!("existing:{}", n2.id), format!("existing:{}", h2.id)],
            product_refs: vec!["new:haber_nh3".into()],
            catalyst_refs: None,
            reactant_coeffs: Some(vec![1, 3]),
            reactant_equivs: None,
            product_coeffs: Some(vec![2]),
            reagents_text: format!("Fe{}{} · {} K · {p_atm} bar", if has_al2o3 { "/Al₂O₃" } else { "" }, if has_k2o { "/K₂O" } else { "" }, cond.temp_k),
            step_label: "Haber-Bosch 合成氨".into(),
            yield_percent: if p_atm >= 30.0 { 32 } else { 12 },
            arrow_kind: Some("equilibrium".into()),
            atlas_id: None,
        }],
        dative_bond_hint: None,
        channel_tag: Some("haber_bosch".into()),
    })
}

// ---------------------------------------------------------------------------
// 7. Classic carbene / Reimer-Tiemann / octahedral / PCl3+HNO3 / Fe2++Fe(CN)6
// ---------------------------------------------------------------------------

fn g_h2o_260() -> ChemGraph {
    mk_graph(
        "sb-h2o",
        &[AtomInit::new(1, 8, 260.0, 190.0).lp(2), AtomInit::new(2, 1, 215.0, 225.0), AtomInit::new(3, 1, 305.0, 225.0)],
        &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1)],
    )
}

fn g_cl_ion(id: &str) -> ChemGraph {
    mk_graph(id, &[AtomInit::new(1, 17, 260.0, 190.0).fc(-1).lp(4)], &[])
}

pub fn try_classic_sandbox_channel_core(
    nodes: &[SandboxNodeInputCore],
    cond: &SandboxCondCore,
    conflict_banner: Option<&str>,
) -> Option<SandboxChannelResultCore> {
    let find_f = |fs: &[&str]| nodes.iter().find(|n| fs.contains(&node_formula(n).as_str()));

    // Reimer-Tiemann: phenol + CHCl3 (+ strong base)
    if let (Some(phenol), Some(chcl3)) = (find_f(&["C6H6O"]), find_f(&["CHCl3"])) {
        let strong_base = find_f(&["HO", "HNaO", "HKO", "HLiO", "NaOH", "KOH"]).or_else(|| {
            nodes.iter().find(|n| {
                let s = node_sig(n);
                contains_any(&s, &["naoh", "koh", "氢氧化钠", "氢氧化钾"])
            })
        });
        if strong_base.is_none() {
            if nodes.len() == 2 {
                return Some(SandboxChannelResultCore {
                    matched: false,
                    title: "无自发反应：苯酚与氯仿仅互溶（缺少强碱）".into(),
                    summary: "苯酚与氯仿（CHCl₃）直接混合不发生 Sₙ2 取代（CHCl₃ 多氯位阻大且不走 Sₙ2），氯仿仅作有机溶剂溶解苯酚。若需触发经典的 Reimer–Tiemann 反应生成水杨醛，请加入强碱（如 HO⁻ / NaOH / KOH）并在水相加热至 65–70 °C，先使 CHCl₃ 经 α-消除生成二氯卡宾 (:CCl₂)。".into(),
                    atlas_id: None,
                    safety_warning: None,
                    layer0_products_complete: None,
                    funnel_stage: None,
                    stage2_resolved: None,
                    delta_g_kj_mol: None,
                    delta_g_dagger_kj_mol: None,
                    half_life_label: None,
                    kinetics_summary: None,
                    reaction_class: Some("no_reaction".into()),
                    confidence_tier: None,
                    mechanism_name: None,
                    mechanism_stages: None,
                    catalyst_node_ids: None,
                    competing_pathways: Vec::new(),
                    new_nodes: Vec::new(),
                    new_edges: Vec::new(),
                    dative_bond_hint: None,
                    channel_tag: Some("reimer_tiemann_no_base".into()),
                });
            }
        } else if let Some(sb) = strong_base {
            let sal = mk_graph(
                "sb-salicylaldehyde",
                &[
                    AtomInit::new(1, 6, 260.0, 140.0), AtomInit::new(2, 6, 300.0, 163.0),
                    AtomInit::new(3, 6, 300.0, 209.0).ih(1), AtomInit::new(4, 6, 260.0, 232.0).ih(1),
                    AtomInit::new(5, 6, 220.0, 209.0).ih(1), AtomInit::new(6, 6, 220.0, 163.0).ih(1),
                    AtomInit::new(7, 8, 260.0, 94.0).ih(1).lp(2), AtomInit::new(8, 6, 340.0, 140.0).ih(1),
                    AtomInit::new(9, 8, 340.0, 94.0).lp(2),
                ],
                &[
                    BondInit::new(1, 2, 2), BondInit::new(2, 3, 1), BondInit::new(3, 4, 2),
                    BondInit::new(4, 5, 1), BondInit::new(5, 6, 2), BondInit::new(6, 1, 1),
                    BondInit::new(1, 7, 1), BondInit::new(2, 8, 1), BondInit::new(8, 9, 2),
                ],
            );
            return Some(SandboxChannelResultCore {
                matched: true,
                title: "Reimer–Tiemann 邻位甲酰化反应（苯酚 + CHCl₃ + 强碱 → 水杨醛）".into(),
                summary: "强碱先使 CHCl₃ 经 α-消除生成亲电单线态二氯卡宾 (:CCl₂)，随后进攻酚氧负离子的邻位并经水相水解、酸化得主产物水杨醛（2-羟基苯甲醛）。".into(),
                atlas_id: None,
                safety_warning: None,
                layer0_products_complete: None,
                funnel_stage: None,
                stage2_resolved: None,
                delta_g_kj_mol: None,
                delta_g_dagger_kj_mol: None,
                half_life_label: None,
                kinetics_summary: None,
                reaction_class: Some("reimer_tiemann".into()),
                confidence_tier: None,
                mechanism_name: None,
                mechanism_stages: None,
                catalyst_node_ids: None,
                competing_pathways: vec![CompetingPathwayCore {
                    label: "对位甲酰化副产物（对羟基苯甲醛）".into(),
                    severity: "info".into(),
                    estimated_share: "10–15%".into(),
                    mechanism: "二氯卡宾 (:CCl₂) 进攻酚氧负离子对位碳".into(),
                    side_products: "4-羟基苯甲醛 (C₇H₆O₂)".into(),
                }],
                new_nodes: vec![
                    SandboxNodeBpCore { temp_key: "prod_salicylaldehyde".into(), title: "水杨醛 (2-羟基苯甲醛, C7H6O2)".into(), kind: None, spin_label: None, notes: "Reimer–Tiemann 主产物（分子内氢键稳定邻位）".into(), graph: sal },
                    SandboxNodeBpCore { temp_key: "prod_rt_cl".into(), title: "氯离子 (Cl⁻ / NaCl)".into(), kind: None, spin_label: None, notes: "三当量 Cl⁻ 离去副产物".into(), graph: g_cl_ion("sb-rt-cl") },
                    SandboxNodeBpCore { temp_key: "prod_rt_h2o".into(), title: "水 (H₂O)".into(), kind: None, spin_label: None, notes: "酸碱中和及水解副产物".into(), graph: g_h2o_260() },
                ],
                new_edges: vec![SandboxEdgeBpCore {
                    reactant_refs: vec![format!("existing:{}", phenol.id), format!("existing:{}", chcl3.id), format!("existing:{}", sb.id)],
                    product_refs: vec!["new:prod_salicylaldehyde".into(), "new:prod_rt_cl".into(), "new:prod_rt_h2o".into()],
                    catalyst_refs: None,
                    reactant_coeffs: None,
                    reactant_equivs: None,
                    product_coeffs: None,
                    reagents_text: "1) 强碱水溶液, 65–70 °C (:CCl₂); 2) H₃O⁺".into(),
                    step_label: "Reimer–Tiemann 反应".into(),
                    yield_percent: 62,
                    arrow_kind: Some("forward".into()),
                    atlas_id: None,
                }],
                dative_bond_hint: None,
                channel_tag: Some("reimer_tiemann".into()),
            });
        }
    }

    if nodes.len() >= 3 {
        return None;
    }

    // CHCl3 + HO- -> [Cl3C-] -> :CCl2 + Cl- + H2O
    if let (Some(chcl3), Some(oh)) = (find_f(&["CHCl3"]), find_f(&["HO", "HNaO", "HKO", "HLiO"])) {
        let cl3c = mk_graph(
            "sb-cl3c",
            &[
                AtomInit::new(1, 6, 260.0, 190.0).fc(-1).lp(1),
                AtomInit::new(2, 17, 260.0, 122.0).lp(3),
                AtomInit::new(3, 17, 202.0, 224.0).lp(3),
                AtomInit::new(4, 17, 318.0, 224.0).lp(3),
            ],
            &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1)],
        );
        let ccl2 = mk_graph(
            "sb-ccl2",
            &[
                AtomInit::new(1, 6, 260.0, 180.0).lp(1),
                AtomInit::new(2, 17, 205.0, 212.0).lp(3),
                AtomInit::new(3, 17, 315.0, 212.0).lp(3),
            ],
            &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1)],
        );
        return Some(SandboxChannelResultCore {
            matched: true,
            title: "氯仿 α-消除生成单线态二氯卡宾 (:CCl₂)".into(),
            summary: "CHCl₃ + HO⁻ 先经质子转移生成 [Cl₃C⁻] 碳负离子中间体并释放 H₂O，随后发生 α-消除离去 Cl⁻ 得到单线态二氯卡宾 :CCl₂。".into(),
            atlas_id: Some("carbene_ccl2_generation".into()),
            safety_warning: None,
            layer0_products_complete: None,
            funnel_stage: None,
            stage2_resolved: None,
            delta_g_kj_mol: None,
            delta_g_dagger_kj_mol: None,
            half_life_label: None,
            kinetics_summary: None,
            reaction_class: Some("carbene_generation".into()),
            confidence_tier: None,
            mechanism_name: None,
            mechanism_stages: None,
            catalyst_node_ids: None,
            competing_pathways: Vec::new(),
            new_nodes: vec![
                SandboxNodeBpCore { temp_key: "inter_cl3c".into(), title: "[三氯甲基负离子 Cl₃C⁻]".into(), kind: Some("intermediate".into()), spin_label: Some("碳负离子中间体".into()), notes: "HO⁻ 夺取 CHCl₃ 酸性 α-H 生成的活性中间体".into(), graph: cl3c },
                SandboxNodeBpCore { temp_key: "prod_h2o".into(), title: "水 (H₂O)".into(), kind: None, spin_label: None, notes: "质子转移伴生副产物".into(), graph: g_h2o_260() },
                SandboxNodeBpCore { temp_key: "prod_ccl2".into(), title: "单线态二氯卡宾 (:CCl₂)".into(), kind: None, spin_label: Some("单线态 ↑↓".into()), notes: "α-消除产物：可继续与烯烃发生协同环丙烷化".into(), graph: ccl2 },
                SandboxNodeBpCore { temp_key: "prod_cl".into(), title: "氯离子 (Cl⁻)".into(), kind: None, spin_label: None, notes: "α-消除离去基副产物".into(), graph: g_cl_ion("sb-ccl2-cl") },
            ],
            new_edges: vec![
                SandboxEdgeBpCore { reactant_refs: vec![format!("existing:{}", chcl3.id), format!("existing:{}", oh.id)], product_refs: vec!["new:inter_cl3c".into(), "new:prod_h2o".into()], catalyst_refs: None, reactant_coeffs: Some(vec![1, 1]), reactant_equivs: None, product_coeffs: Some(vec![1, 1]), reagents_text: "质子转移 (H₂O 离去)".into(), step_label: "质子转移".into(), yield_percent: 95, arrow_kind: Some("equilibrium".into()), atlas_id: Some("carbene_ccl2_generation".into()) },
                SandboxEdgeBpCore { reactant_refs: vec!["new:inter_cl3c".into()], product_refs: vec!["new:prod_ccl2".into(), "new:prod_cl".into()], catalyst_refs: None, reactant_coeffs: Some(vec![1]), reactant_equivs: None, product_coeffs: Some(vec![1, 1]), reagents_text: "α-消除 (−Cl⁻)".into(), step_label: "α-消除生成卡宾".into(), yield_percent: 90, arrow_kind: Some("forward".into()), atlas_id: Some("carbene_ccl2_generation".into()) },
            ],
            dative_bond_hint: None,
            channel_tag: Some("carbene_ccl2_gen".into()),
        });
    }

    // :CCl2 + alkene -> cis cyclopropanation
    let alkene = nodes.iter().find(|n| {
        let f = node_formula(n);
        let s = node_sig(n);
        f != "CCl2" && f != "CH2" && has_cc_double_bond(&n.graph)
            && (contains_any(&s, &["丁烯", "butene", "烯", "c4h8", "c6h10"]) || n.graph.atoms.len() <= 10)
    });
    if let (Some(ccl2), Some(alk)) = (find_f(&["CCl2"]), alkene) {
        let mut prod = mk_graph(
            "sb-cis-ccl2-cyc",
            &[
                AtomInit::new(1, 6, 260.0, 138.0), AtomInit::new(2, 6, 222.0, 204.0), AtomInit::new(3, 6, 298.0, 204.0),
                AtomInit::new(4, 17, 214.0, 86.0), AtomInit::new(5, 17, 306.0, 86.0),
                AtomInit::new(6, 6, 158.0, 232.0), AtomInit::new(7, 6, 362.0, 232.0),
            ],
            &[
                BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(2, 3, 1),
                BondInit::new(1, 4, 1), BondInit::new(1, 5, 1), BondInit::new(2, 6, 1), BondInit::new(3, 7, 1),
            ],
        );
        for b in &mut prod.bonds {
            if b.id == 6 || b.id == 7 { b.stereo = BondStereo::Wedge; }
        }
        return Some(SandboxChannelResultCore {
            matched: true,
            title: "单线态 :CCl₂ 协同环丙烷化（顺式立体保持）".into(),
            summary: "烯烃 π 键向卡宾空 2p 轨道给电子、卡宾孤对反馈给 π*，一步协同生成顺式二氯环丙烷。".into(),
            atlas_id: Some("carbene_singlet_cyclopropanation".into()),
            safety_warning: None,
            layer0_products_complete: None,
            funnel_stage: None,
            stage2_resolved: None,
            delta_g_kj_mol: None,
            delta_g_dagger_kj_mol: None,
            half_life_label: None,
            kinetics_summary: None,
            reaction_class: Some("cyclopropanation".into()),
            confidence_tier: None,
            mechanism_name: None,
            mechanism_stages: None,
            catalyst_node_ids: None,
            competing_pathways: Vec::new(),
            new_nodes: vec![SandboxNodeBpCore { temp_key: "prod_cis_ccl2".into(), title: "顺-1,1-二氯-2,3-二甲基环丙烷".into(), kind: None, spin_label: Some("100% 顺式保持".into()), notes: "单线态卡宾协同环加成产物，原始烯烃顺式构型完全锁定".into(), graph: prod }],
            new_edges: vec![SandboxEdgeBpCore { reactant_refs: vec![format!("existing:{}", ccl2.id), format!("existing:{}", alk.id)], product_refs: vec!["new:prod_cis_ccl2".into()], catalyst_refs: None, reactant_coeffs: None, reactant_equivs: None, product_coeffs: None, reagents_text: "2e 协同环加成".into(), step_label: "单线态协同环丙烷化".into(), yield_percent: 92, arrow_kind: Some("forward".into()), atlas_id: Some("carbene_singlet_cyclopropanation".into()) }],
            dative_bond_hint: None,
            channel_tag: Some("singlet_carbene".into()),
        });
    }

    // :CH2 + alkene -> Skell triplet cyclopropanation
    if let (Some(ch2), Some(alk)) = (find_f(&["CH2"]), alkene) {
        let mut dirad = mk_graph(
            "sb-dirad",
            &[
                AtomInit::new(1, 6, 224.0, 122.0).ih(2).rad(1), AtomInit::new(2, 6, 224.0, 194.0).ih(1),
                AtomInit::new(3, 6, 296.0, 194.0).ih(1).rad(1), AtomInit::new(4, 6, 160.0, 224.0).ih(3),
                AtomInit::new(5, 6, 360.0, 166.0).ih(3),
            ],
            &[BondInit::new(1, 2, 1), BondInit::new(2, 3, 1), BondInit::new(2, 4, 1), BondInit::new(3, 5, 1)],
        );
        if let Some(b) = dirad.bonds.iter_mut().find(|x| x.id == 3) { b.stereo = BondStereo::Wedge; }
        if let Some(b) = dirad.bonds.iter_mut().find(|x| x.id == 4) { b.stereo = BondStereo::Dash; }
        let mut cis = mk_graph(
            "sb-cis-cyc",
            &[AtomInit::new(1, 6, 260.0, 136.0), AtomInit::new(2, 6, 222.0, 202.0), AtomInit::new(3, 6, 298.0, 202.0), AtomInit::new(4, 6, 158.0, 230.0), AtomInit::new(5, 6, 362.0, 230.0)],
            &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(2, 3, 1), BondInit::new(2, 4, 1), BondInit::new(3, 5, 1)],
        );
        for b in &mut cis.bonds { if b.id == 4 || b.id == 5 { b.stereo = BondStereo::Wedge; } }
        let mut trans = cis.clone();
        trans.id = "sb-trans-cyc".into();
        if let Some(b) = trans.bonds.iter_mut().find(|x| x.id == 5) { b.stereo = BondStereo::Dash; }
        return Some(SandboxChannelResultCore {
            matched: true,
            title: "三线态 :CH₂ 自由基分步环丙烷化（Skell 假说）".into(),
            summary: "三线态卡宾经 1e 单电子鱼钩先形成 [1,3-双自由基] 中间体，C–C 单键自由旋转并自旋翻转（ISC）后关环，生成顺式 + 反式混合物。".into(),
            atlas_id: Some("carbene_triplet_skell".into()),
            safety_warning: None,
            layer0_products_complete: None,
            funnel_stage: None,
            stage2_resolved: None,
            delta_g_kj_mol: None,
            delta_g_dagger_kj_mol: None,
            half_life_label: None,
            kinetics_summary: None,
            reaction_class: Some("cyclopropanation".into()),
            confidence_tier: None,
            mechanism_name: None,
            mechanism_stages: None,
            catalyst_node_ids: None,
            competing_pathways: Vec::new(),
            new_nodes: vec![
                SandboxNodeBpCore { temp_key: "inter_dirad".into(), title: "[1,3-双自由基中间体]".into(), kind: Some("intermediate".into()), spin_label: Some("双自由基 ↑↑".into()), notes: "C2–C3 单键自由旋转速度大于自旋翻转速率，导致立体构型混杂".into(), graph: dirad },
                SandboxNodeBpCore { temp_key: "prod_cis".into(), title: "顺-1,2-二甲基环丙烷".into(), kind: None, spin_label: Some("顺式异构体".into()), notes: "Skell 自由基路线产物之一".into(), graph: cis },
                SandboxNodeBpCore { temp_key: "prod_trans".into(), title: "反-1,2-二甲基环丙烷".into(), kind: None, spin_label: Some("反式异构体（键旋转产物）".into()), notes: "证明三线态卡宾经过分步双自由基中间体！".into(), graph: trans },
            ],
            new_edges: vec![
                SandboxEdgeBpCore { reactant_refs: vec![format!("existing:{}", ch2.id), format!("existing:{}", alk.id)], product_refs: vec!["new:inter_dirad".into()], catalyst_refs: None, reactant_coeffs: None, reactant_equivs: None, product_coeffs: None, reagents_text: "1e 鱼钩自由基加合".into(), step_label: "生成 1,3-双自由基".into(), yield_percent: 95, arrow_kind: Some("forward".into()), atlas_id: Some("carbene_triplet_skell".into()) },
                SandboxEdgeBpCore { reactant_refs: vec!["new:inter_dirad".into()], product_refs: vec!["new:prod_cis".into()], catalyst_refs: None, reactant_coeffs: Some(vec![1]), reactant_equivs: None, product_coeffs: Some(vec![1]), reagents_text: "自旋翻转 (ISC) 关环（顺式）".into(), step_label: "关环生成顺式环丙烷".into(), yield_percent: 45, arrow_kind: Some("forward".into()), atlas_id: Some("carbene_triplet_skell".into()) },
                SandboxEdgeBpCore { reactant_refs: vec!["new:inter_dirad".into()], product_refs: vec!["new:prod_trans".into()], catalyst_refs: None, reactant_coeffs: Some(vec![1]), reactant_equivs: None, product_coeffs: Some(vec![1]), reagents_text: "C–C 键旋转 + ISC 关环（反式）".into(), step_label: "旋转关环生成反式环丙烷".into(), yield_percent: 45, arrow_kind: Some("forward".into()), atlas_id: Some("carbene_triplet_skell".into()) },
            ],
            dative_bond_hint: None,
            channel_tag: Some("triplet_carbene".into()),
        });
    }

    // [Co(NH3)5Cl]2+ + H2O -> D mechanism
    let co_cl = nodes.iter().find(|n| {
        let s = node_sig(n);
        contains_any(&s, &["co(nh3)5cl", "氯五氨合钴"])
    });
    if let (Some(co), Some(h2o)) = (co_cl, find_f(&["H2O"])) {
        let mut inter5 = mk_graph(
            "sb-co5",
            &[
                AtomInit::new(1, 27, 260.0, 190.0).fc(3), AtomInit::new(2, 7, 260.0, 120.0).ih(3),
                AtomInit::new(3, 7, 260.0, 260.0).ih(3), AtomInit::new(4, 7, 190.0, 190.0).ih(3),
                AtomInit::new(5, 7, 214.0, 148.0).ih(3), AtomInit::new(6, 7, 214.0, 232.0).ih(3),
            ],
            &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1), BondInit::new(1, 5, 1), BondInit::new(1, 6, 1)],
        );
        if let Some(b) = inter5.bonds.iter_mut().find(|x| x.id == 4) { b.stereo = BondStereo::Dash; }
        if let Some(b) = inter5.bonds.iter_mut().find(|x| x.id == 5) { b.stereo = BondStereo::Wedge; }
        let mut prod_co = inter5.clone();
        prod_co.id = "sb-co-h2o".into();
        prod_co.atoms.push(AtomNode { id: 7, atomic_num: 8, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 2, pos_2d: [334.0, 190.0], pos_3d: None, isotope: None, r_group_label: None, superatom_label: None, explicit_zero_h: None });
        prod_co.bonds.push(BondEdge { id: 6, from: 1, to: 7, order: 1, stereo: BondStereo::None });
        return Some(SandboxChannelResultCore {
            matched: true,
            title: "八面体配合物解离取代（D 机理）".into(),
            summary: "[Co(NH₃)₅Cl]²⁺ 先解离脱 Cl⁻ 形成五配位四方锥中间体 [Co(NH₃)₅]³⁺，随后被 H₂O 快速捕获生成水合配离子。".into(),
            atlas_id: Some("inorg_octahedral_d_sub".into()),
            safety_warning: None,
            layer0_products_complete: None,
            funnel_stage: None,
            stage2_resolved: None,
            delta_g_kj_mol: None,
            delta_g_dagger_kj_mol: None,
            half_life_label: None,
            kinetics_summary: None,
            reaction_class: Some("ligand_substitution".into()),
            confidence_tier: None,
            mechanism_name: None,
            mechanism_stages: None,
            catalyst_node_ids: None,
            competing_pathways: Vec::new(),
            new_nodes: vec![
                SandboxNodeBpCore { temp_key: "inter_co5".into(), title: "[Co(NH₃)₅]³⁺（五配位中间体）".into(), kind: Some("intermediate".into()), spin_label: Some("五配位四方锥".into()), notes: "决速步 Co–Cl 解离产生的缺配位活性中间体".into(), graph: inter5 },
                SandboxNodeBpCore { temp_key: "prod_co_h2o".into(), title: "[Co(NH₃)₅(H₂O)]³⁺".into(), kind: None, spin_label: Some("八面体水合产物".into()), notes: "H₂O 孤对电子捕获五配位空位形成".into(), graph: prod_co },
                SandboxNodeBpCore { temp_key: "prod_cl".into(), title: "氯离子 (Cl⁻)".into(), kind: None, spin_label: None, notes: "离去配体".into(), graph: g_cl_ion("sb-cl") },
            ],
            new_edges: vec![
                SandboxEdgeBpCore { reactant_refs: vec![format!("existing:{}", co.id)], product_refs: vec!["new:inter_co5".into(), "new:prod_cl".into()], catalyst_refs: None, reactant_coeffs: None, reactant_equivs: None, product_coeffs: None, reagents_text: "慢步 Co–Cl 异裂解离".into(), step_label: "解离决速步".into(), yield_percent: 95, arrow_kind: Some("forward".into()), atlas_id: Some("inorg_octahedral_d_sub".into()) },
                SandboxEdgeBpCore { reactant_refs: vec!["new:inter_co5".into(), format!("existing:{}", h2o.id)], product_refs: vec!["new:prod_co_h2o".into()], catalyst_refs: None, reactant_coeffs: None, reactant_equivs: None, product_coeffs: None, reagents_text: "快步 H₂O 配位捕获".into(), step_label: "配体结合".into(), yield_percent: 96, arrow_kind: Some("forward".into()), atlas_id: Some("inorg_octahedral_d_sub".into()) },
            ],
            dative_bond_hint: None,
            channel_tag: Some("co_d_sub".into()),
        });
    }

    // PCl3 + 2 HNO3 -> POCl3 + 2 NO2 + H2O
    let hno3 = find_f(&["HNO3", "NO3H"]).or_else(|| nodes.iter().find(|n| contains_any(&node_sig(n), &["硝酸", "hno3"])));
    let pcl3 = find_f(&["Cl3P", "PCl3"]).or_else(|| nodes.iter().find(|n| contains_any(&node_sig(n), &["三氯化磷", "pcl3"])));
    if let (Some(hn), Some(pc)) = (hno3, pcl3) {
        if hn.id != pc.id {
            let pocl3 = mk_graph("sb-pocl3", &[AtomInit::new(1, 15, 260.0, 190.0), AtomInit::new(2, 8, 260.0, 120.0).lp(2), AtomInit::new(3, 17, 200.0, 225.0).lp(3), AtomInit::new(4, 17, 320.0, 225.0).lp(3), AtomInit::new(5, 17, 260.0, 260.0).lp(3)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1), BondInit::new(1, 5, 1)]);
            let no2 = mk_graph("sb-no2", &[AtomInit::new(1, 7, 260.0, 190.0).rad(1), AtomInit::new(2, 8, 200.0, 155.0).lp(2), AtomInit::new(3, 8, 320.0, 155.0).lp(2)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 2)]);
            let mut competing = vec![CompetingPathwayCore {
                label: "浓硝酸含水相引发的剧烈水解与进一步氧化".into(),
                severity: "danger".into(),
                estimated_share: "主竞争路径".into(),
                mechanism: "浓硝酸中约 30–35% 水分会使 PCl₃ / POCl₃ 剧烈水解并放热，放出大量刺激性 HCl 酸雾".into(),
                side_products: "H₃PO₃ / H₃PO₄ + 3 HCl↑".into(),
            }];
            let thf_warn = if cond.solvent == "anhydrous_thf" {
                competing.push(CompetingPathwayCore {
                    label: "浓 HNO₃ + THF 溶剂氧化开环（高危）".into(),
                    severity: "danger".into(),
                    estimated_share: "安全红牌".into(),
                    mechanism: "强氧化性硝酸进攻 THF α-C-H 引发放热氧化开环与过氧化风险".into(),
                    side_products: "丁二酸/氧化降解碎片 + NOₓ↑".into(),
                });
                " 当前溶剂为无水 THF：浓硝酸与醚类混合存在剧烈氧化开环与失控放热风险，请勿在实验中使用。"
            } else {
                ""
            };
            return Some(SandboxChannelResultCore {
                matched: true,
                title: "高危无机氧化还原：PCl₃ + 2 HNO₃ → POCl₃ + 2 NO₂ + H₂O".into(),
                summary: format!("P(III) 强还原剂三氯化磷与强氧化剂浓硝酸优先发生剧烈放热氧化还原（P⁺³ → P⁺⁵，N⁺⁵ → N⁺⁴），生成三氯氧磷并放出有毒红棕色 NO₂ 气体。{thf_warn}"),
                atlas_id: None,
                safety_warning: Some(conflict_banner.filter(|s| !s.is_empty()).unwrap_or("高危放热氧化还原：PCl₃ 与浓 HNO₃ 混合会剧烈放热并释放有毒 NO₂ 与 HCl 气体，严禁在 THF 等醚类溶剂中操作。").to_string()),
                layer0_products_complete: None,
                funnel_stage: None,
                stage2_resolved: None,
                delta_g_kj_mol: None,
                delta_g_dagger_kj_mol: None,
                half_life_label: None,
                kinetics_summary: None,
                reaction_class: Some("inorganic_redox".into()),
                confidence_tier: None,
                mechanism_name: None,
                mechanism_stages: None,
                catalyst_node_ids: None,
                competing_pathways: competing,
                new_nodes: vec![
                    SandboxNodeBpCore { temp_key: "prod_pocl3".into(), title: "三氯氧磷 (POCl₃)".into(), kind: None, spin_label: None, notes: "P(III) 被浓硝酸氧化至 P(V) 的主无机产物；遇水继续剧烈水解为 H₃PO₄ + 3 HCl↑".into(), graph: pocl3 },
                    SandboxNodeBpCore { temp_key: "prod_no2".into(), title: "二氧化氮".into(), kind: None, spin_label: Some("红棕色有毒自由基气体".into()), notes: "浓硝酸还原产物（2 equiv）".into(), graph: no2 },
                    SandboxNodeBpCore { temp_key: "prod_h2o".into(), title: "水 (H₂O)".into(), kind: None, spin_label: None, notes: "氧化还原伴随产物，并会进一步触发 PCl₃/POCl₃ 水解".into(), graph: g_h2o_260() },
                ],
                new_edges: vec![SandboxEdgeBpCore {
                    reactant_refs: vec![format!("existing:{}", pc.id), format!("existing:{}", hn.id)],
                    product_refs: vec!["new:prod_pocl3".into(), "new:prod_no2".into(), "new:prod_h2o".into()],
                    catalyst_refs: None,
                    reactant_coeffs: Some(vec![1, 2]),
                    reactant_equivs: None,
                    product_coeffs: Some(vec![1, 2, 1]),
                    reagents_text: "剧烈放热氧化还原（安全红牌）".into(),
                    step_label: "氧化还原".into(),
                    yield_percent: 85,
                    arrow_kind: Some("forward".into()),
                    atlas_id: None,
                }],
                dative_bond_hint: None,
                channel_tag: Some("pcl3_hno3".into()),
            });
        }
    }

    // Alkali metal + water / organic acidic -OH / aryl halide
    if let Some(alk_res) = try_alkali_metal_channel(nodes, cond) {
        return Some(alk_res);
    }

    // [Fe(H2O)6]2+ + [Fe(CN)6]3- outer-sphere SET
    if nodes.len() == 2 {
        let is_aqua_fe2 = |n: &SandboxNodeInputCore| {
            n.graph.atoms.iter().any(|a| a.atomic_num == 26)
                && n.graph.atoms.iter().any(|a| a.atomic_num == 8)
                && !n.graph.atoms.iter().any(|a| matches!(a.atomic_num, 6 | 7))
        };
        let is_ferricyanide = |n: &SandboxNodeInputCore| {
            n.graph.atoms.iter().any(|a| a.atomic_num == 26)
                && n.graph.atoms.iter().filter(|a| a.atomic_num == 6).count() >= 4
                && n.graph.atoms.iter().filter(|a| a.atomic_num == 7).count() >= 4
                && !n.title.contains("亚铁")
        };
        if let (Some(fe2), Some(fe3)) = (nodes.iter().find(|n| is_aqua_fe2(n)), nodes.iter().find(|n| is_ferricyanide(n))) {
            if fe2.id != fe3.id {
                let mut fe3w = fe2.graph.clone();
                fe3w.id = "sb-fe3w".into();
                if let Some(fe) = fe3w.atoms.iter_mut().find(|a| a.atomic_num == 26) { fe.formal_charge = 3; }
                let mut fe2cn = fe3.graph.clone();
                fe2cn.id = "sb-fe2cn".into();
                if let Some(fe) = fe2cn.atoms.iter_mut().find(|a| a.atomic_num == 26) { fe.formal_charge = -4; }
                return Some(SandboxChannelResultCore {
                    matched: true,
                    title: "外层单电子氧化还原（Fe²⁺ + [Fe(CN)₆]³⁻）".into(),
                    summary: "Marcus 外层单电子隧穿：Fe(II) 失去 1e 变为 Fe(III)，[Fe(CN)₆]³⁻ 得 1e 变为亚铁氰根 [Fe(CN)₆]⁴⁻。".into(),
                    atlas_id: Some("inorg_redox_set".into()),
                    safety_warning: None,
                    layer0_products_complete: None,
                    funnel_stage: None,
                    stage2_resolved: None,
                    delta_g_kj_mol: None,
                    delta_g_dagger_kj_mol: None,
                    half_life_label: None,
                    kinetics_summary: None,
                    reaction_class: Some("inorganic_redox".into()),
                    confidence_tier: None,
                    mechanism_name: None,
                    mechanism_stages: None,
                    catalyst_node_ids: None,
                    competing_pathways: Vec::new(),
                    new_nodes: vec![
                        SandboxNodeBpCore { temp_key: "prod_fe3".into(), title: "[Fe(H₂O)₆]³⁺".into(), kind: None, spin_label: Some("Fe(III) · d⁵".into()), notes: "被氧化产物".into(), graph: finalize_graph(fe3w, false) },
                        SandboxNodeBpCore { temp_key: "prod_fe2cn".into(), title: "[Fe(CN)₆]⁴⁻".into(), kind: None, spin_label: Some("Fe(II) · 低自旋 d⁶".into()), notes: "被还原产物".into(), graph: finalize_graph(fe2cn, false) },
                    ],
                    new_edges: vec![SandboxEdgeBpCore {
                        reactant_refs: vec![format!("existing:{}", fe2.id), format!("existing:{}", fe3.id)],
                        product_refs: vec!["new:prod_fe3".into(), "new:prod_fe2cn".into()],
                        catalyst_refs: None,
                        reactant_coeffs: None,
                        reactant_equivs: None,
                        product_coeffs: None,
                        reagents_text: "1e 外层电子转移".into(),
                        step_label: "氧化还原".into(),
                        yield_percent: 95,
                        arrow_kind: Some("forward".into()),
                        atlas_id: Some("inorg_redox_set".into()),
                    }],
                    dative_bond_hint: None,
                    channel_tag: Some("fe_set".into()),
                });
            }
        }
    }

    None
}

// ---------------------------------------------------------------------------
// 8. Unit tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_node(id: &str, title: &str, g: ChemGraph) -> SandboxNodeInputCore {
        SandboxNodeInputCore { id: id.into(), title: title.into(), spin_label: None, medium_hint: None, graph: g }
    }

    #[test]
    fn condition_normalization_clamps_and_maps_wavelength() {
        assert_eq!(wavelength_to_light_mode_core(Some(254.0)), "uvc");
        assert_eq!(wavelength_to_light_mode_core(Some(450.0)), "vis");
        assert_eq!(wavelength_to_light_mode_core(None), "dark");
        let n = normalize_sandbox_conditions_core(&SandboxCondCore {
            equiv: 0.0,
            solvent: "water".into(),
            temp_k: 99_999.0,
            pressure_bar: 0.0,
            catalyst: None,
            light_mode: "dark".into(),
            wavelength_nm: Some(365.0),
            voltage_v: Some(15.0),
            enable_stage2_verify: true,
        });
        assert_eq!(n.light_mode, "uva");
        assert_eq!(n.temp_k, 9999.0);
        assert_eq!(n.pressure_bar, SANDBOX_PRESSURE_BAR_MIN);
        assert_eq!(n.voltage_v, Some(10.0));
        assert_eq!(n.equiv, 1.0);
        let n0 = normalize_sandbox_conditions_core(&SandboxCondCore {
            voltage_v: Some(0.0),
            ..SandboxCondCore::default()
        });
        assert_eq!(n0.voltage_v, None);
    }

    #[test]
    fn conservation_and_pressure_correction() {
        let h2 = g_h2();
        let o2 = mk_graph("o2", &[AtomInit::new(1, 8, 0.0, 0.0).lp(2), AtomInit::new(2, 8, 30.0, 0.0).lp(2)], &[BondInit::new(1, 2, 2)]);
        let h2o = g_h2o_260();
        let ok = check_edge_conservation_core(&[h2, o2], &[h2o], &[2, 1], &[2]);
        assert!(ok.ok, "expected balanced 2H2+O2->2H2O, got {}", ok.reason);
        let p_corr = compute_pressure_dg_correction_core(&["N2".into(), "H2".into()], &["NH3".into()], 298.15, 10.0);
        assert!(p_corr < -5.0, "expected negative pressure ΔG shift for gas compression, got {p_corr}");
    }

    #[test]
    fn surface_passivation_blocks_si_hf_and_warns_dmso() {
        let si = mk_node("1", "硅", mk_graph("si", &[AtomInit::new(1, 14, 0.0, 0.0)], &[]));
        let hf = mk_node("2", "氢氟酸", mk_graph("hf", &[AtomInit::new(1, 9, 0.0, 0.0).ih(1).lp(3)], &[]));
        let cond = SandboxCondCore { solvent: "dmso".into(), temp_k: 298.15, ..Default::default() };
        let res = check_surface_passivation_core(&[si, hf], &cond).unwrap();
        assert!(!res.matched);
        assert!(res.safety_warning.unwrap_or_default().contains("DMSO"));
    }

    #[test]
    fn haber_bosch_produces_balanced_nh3_with_promoters() {
        let n2 = mk_node("n1", "氮气", mk_graph("n2", &[AtomInit::new(1, 7, 0.0, 0.0).lp(1), AtomInit::new(2, 7, 30.0, 0.0).lp(1)], &[BondInit::new(1, 2, 3)]));
        let h2 = mk_node("n2", "氢气", g_h2());
        let fe = mk_node("n3", "铁", mk_graph("fe", &[AtomInit::new(1, 26, 0.0, 0.0)], &[]));
        let cond = SandboxCondCore { temp_k: 723.15, pressure_bar: 150.0, ..Default::default() };
        let res = try_haber_bosch_core(&[n2, h2, fe], &cond, None).unwrap();
        assert!(res.matched);
        assert_eq!(res.new_edges[0].reactant_coeffs, Some(vec![1, 3]));
        assert_eq!(res.new_edges[0].product_coeffs, Some(vec![2]));
    }

    #[test]
    fn k_plus_ion_does_not_explode_with_water() {
        let kp = crate::smiles::parse_smiles("[K+]", "kp").expect("kp");
        let h2o = crate::smiles::parse_smiles("O", "h2o").expect("h2o");
        let cond = SandboxCondCore::default();
        let res_ion = try_alkali_metal_channel(
            &[
                SandboxNodeInputCore { id: "k".into(), title: "K+".into(), graph: kp, spin_label: None, medium_hint: None },
                SandboxNodeInputCore { id: "w".into(), title: "H2O".into(), graph: h2o.clone(), spin_label: None, medium_hint: None },
            ],
            &cond,
        );
        assert!(res_ion.is_none(), "[K+] ion MUST NOT trigger metallic potassium explosion with water!");

        let k0 = crate::smiles::parse_smiles("[K]", "k0").expect("k0");
        let res_metal = try_alkali_metal_channel(
            &[
                SandboxNodeInputCore { id: "k".into(), title: "K".into(), graph: k0, spin_label: None, medium_hint: None },
                SandboxNodeInputCore { id: "w".into(), title: "H2O".into(), graph: h2o, spin_label: None, medium_hint: None },
            ],
            &cond,
        );
        let rm = res_metal.expect("elemental [K] + H2O should match");
        assert!(rm.delta_g_kj_mol.is_some());
    }

    #[test]
    fn thiosulfinate_cleavage_disproportionates_3_to_2() {
        // CH3-S(=O)-S-CH3 + NaOH
        let ts = mk_node(
            "ts",
            "二甲基硫代亚磺酸酯",
            mk_graph(
                "tsg",
                &[
                    AtomInit::new(1, 6, 0.0, 0.0).ih(3),
                    AtomInit::new(2, 16, 40.0, 0.0),
                    AtomInit::new(3, 8, 40.0, -40.0).lp(2),
                    AtomInit::new(4, 16, 80.0, 0.0).lp(2),
                    AtomInit::new(5, 6, 120.0, 0.0).ih(3),
                ],
                &[BondInit::new(1, 2, 1), BondInit::new(2, 3, 2), BondInit::new(2, 4, 1), BondInit::new(4, 5, 1)],
            ),
        );
        let naoh = mk_node("oh", "氢氧化钠", g_ion_pair("naoh", 11, 1, 0, 8, -1, 3, 1));
        let cond = SandboxCondCore { temp_k: 298.15, solvent: "water".into(), ..Default::default() };
        let res = try_thiosulfinate_alkaline_cleavage_core(&[ts, naoh], &cond).unwrap();
        assert!(res.matched);
        assert_eq!(res.new_edges[0].reactant_coeffs, Some(vec![3, 2]));
    }

    #[test]
    fn lewis_adduct_and_classic_channels_work() {
        let bf3 = mk_node(
            "bf3",
            "三氟化硼",
            mk_graph(
                "bf3",
                &[AtomInit::new(1, 5, 0.0, 0.0), AtomInit::new(2, 9, 40.0, 0.0).lp(3), AtomInit::new(3, 9, -20.0, 35.0).lp(3), AtomInit::new(4, 9, -20.0, -35.0).lp(3)],
                &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1)],
            ),
        );
        let nh3 = mk_node("nh3", "氨", mk_graph("nh3", &[AtomInit::new(1, 7, 0.0, 0.0).ih(3).lp(1)], &[]));
        let cond = SandboxCondCore::default();
        let res = try_lewis_adduct_core(&[bf3, nh3], &cond);
        assert!(res.is_some());
        assert!(res.unwrap().dative_bond_hint.is_some());

        let na = mk_node("na", "钠", mk_graph("na", &[AtomInit::new(1, 11, 0.0, 0.0)], &[]));
        let h2o = mk_node("h2o", "水", g_h2o_260());
        let alk = try_classic_sandbox_channel_core(&[na, h2o], &cond, None).unwrap();
        assert!(alk.matched);
        assert!(alk.title.contains("钠"));
    }
}
