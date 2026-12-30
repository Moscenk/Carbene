//! Pure-Rust macroscopic reaction process simulation engine (`macro_lab`).
//!
//! Computes Eyring kinetics, lumped heat-balance ODE, ideal gas evolution V(t),
//! solution RGB interpolation, precipitate growth, pH trajectory, apparatus selection,
//! event logs, hazard warnings, workup SOP, and ELN Markdown.
//! Zero `.unwrap()` in production paths.

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroSpeciesInput {
    pub id: String,
    pub title: String,
    pub formula: String,
    pub coeff: f64,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroSolventConflictInput {
    pub severity: String,
    pub title: String,
    pub short_reason: String,
    pub recommended_solvent: String,
    pub recommended_solvent_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroSimRequest {
    pub react_items: Vec<MacroSpeciesInput>,
    pub prod_items: Vec<MacroSpeciesInput>,
    pub cat_items: Vec<MacroSpeciesInput>,
    pub solvent_key: String,
    pub solvent_name: String,
    pub solvent_bp_c: f64,
    pub is_aqueous_solvent: bool,
    pub is_dry_solvent: bool,
    pub target_temp_k: f64,
    pub pressure_bar: f64,
    pub scale_mmol: f64,
    pub apparatus_override: Option<String>,
    pub addition_order: String,
    pub time_scale: String,
    pub light_mode: String,
    pub wavelength_nm: Option<f64>,
    pub step_label: String,
    pub deduction_title: Option<String>,
    pub deduction_summary: Option<String>,
    pub deduction_safety_warning: Option<String>,
    pub deduction_matched: Option<bool>,
    pub deduction_stage1_blocked: Option<bool>,
    pub deduction_delta_g: Option<f64>,
    pub deduction_delta_g_dagger: Option<f64>,
    pub fallback_delta_g: Option<f64>,
    pub reactant_phases: Vec<String>,
    pub product_phases: Vec<String>,
    pub solvent_conflict: Option<MacroSolventConflictInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroPhotonInfo {
    pub wavelength_nm: i32,
    pub band_label: String,
    pub beam_hex: String,
    pub photon_energy_ev: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroSolventConflictBanner {
    pub severity: String,
    pub title: String,
    pub short_reason: String,
    pub recommended_solvent: String,
    pub recommended_solvent_label: String,
    pub exothermic_spike_c: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroApparatusSpec {
    pub id: String,
    pub name: String,
    pub subtitle: String,
    pub recommended: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroColorSpec {
    pub hex: String,
    pub label: String,
    pub opacity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroGasSpec {
    pub formula: String,
    pub name: String,
    pub hazard: String,
    pub color_hex: String,
    pub vapor_tint: Option<String>,
    pub stoich_per_limiting: f64,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroPrecipitateSpec {
    pub formula: String,
    pub name: String,
    pub color_hex: String,
    pub texture: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroSpeciesTrack {
    pub id: String,
    pub name: String,
    pub formula: String,
    pub role: String,
    pub coeff: f64,
    pub initial_mmol: f64,
    pub color_hex: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroTimePoint {
    pub progress: f64,
    pub time_sec: f64,
    pub time_label: String,
    pub conversion_pct: f64,
    pub yield_pct: f64,
    pub temp_c: f64,
    pub gas_volume_ml: f64,
    pub gas_rate_ml_per_sec: f64,
    pub precipitate_load: f64,
    pub solution_hex: String,
    pub solution_label: String,
    pub ph: Option<f64>,
    pub species_mmol: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroEventLogItem {
    pub time_sec: f64,
    pub time_label: String,
    pub kind: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroWorkupStep {
    pub step: usize,
    pub title: String,
    pub detail: String,
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroProcessSnapshot {
    pub reaction_title: String,
    pub equation_text: String,
    pub is_solid_state: bool,
    pub is_aqueous: bool,
    pub below_threshold_warning: Option<String>,
    pub solvent_conflict_warning: Option<MacroSolventConflictBanner>,
    pub heterogeneous_note: Option<String>,
    pub photon_info: Option<MacroPhotonInfo>,
    pub recommended_apparatus: String,
    pub apparatus_options: Vec<MacroApparatusSpec>,
    pub active_apparatus: String,
    pub addition_order: String,
    pub solvent_name: String,
    pub solvent_bp_c: f64,
    pub target_temp_c: f64,
    pub pressure_bar: f64,
    pub scale_mmol: f64,
    pub delta_g_kj_mol: Option<f64>,
    pub delta_g_dagger_kj_mol: f64,
    pub half_life_sec: f64,
    pub half_life_label: String,
    pub total_duration_sec: f64,
    pub time_unit: String,
    pub eq_conversion_pct: f64,
    pub initial_color: MacroColorSpec,
    pub final_color: MacroColorSpec,
    pub gas_evolution: Option<MacroGasSpec>,
    pub precipitate: Option<MacroPrecipitateSpec>,
    pub species: Vec<MacroSpeciesTrack>,
    pub timeline: Vec<MacroTimePoint>,
    pub event_log: Vec<MacroEventLogItem>,
    pub phenomena_bullets: Vec<String>,
    pub hazard_warnings: Vec<String>,
    pub workup_steps: Vec<MacroWorkupStep>,
    pub eln_markdown: String,
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

pub fn format_macro_time(sec: f64) -> String {
    if !sec.is_finite() || sec <= 0.0 {
        return "0 s".to_string();
    }
    if sec < 1.0 {
        return format!("{} ms", (sec * 1000.0).round() as i64);
    }
    if sec < 60.0 {
        return if sec < 10.0 {
            format!("{sec:.1} s")
        } else {
            format!("{} s", sec.round() as i64)
        };
    }
    if sec < 3600.0 {
        let m = sec / 60.0;
        return if m < 10.0 {
            format!("{m:.1} min")
        } else {
            format!("{} min", m.round() as i64)
        };
    }
    let h = sec / 3600.0;
    if h < 10.0 {
        format!("{h:.1} h")
    } else {
        format!("{} h", h.round() as i64)
    }
}

fn parse_hex_rgb(hex: &str) -> (u8, u8, u8) {
    let h = hex.trim_start_matches('#');
    let full = if h.len() == 3 {
        let mut s = String::with_capacity(6);
        for c in h.chars() {
            s.push(c);
            s.push(c);
        }
        s
    } else {
        h.to_string()
    };
    let val = u32::from_str_radix(&full, 16).unwrap_or(0xdbeafe);
    (((val >> 16) & 255) as u8, ((val >> 8) & 255) as u8, (val & 255) as u8)
}

fn interpolate_hex(a: &str, b: &str, t: f64) -> String {
    let f = t.clamp(0.0, 1.0);
    let (r1, g1, b1) = parse_hex_rgb(a);
    let (r2, g2, b2) = parse_hex_rgb(b);
    let r = (r1 as f64 + (r2 as f64 - r1 as f64) * f).round().clamp(0.0, 255.0) as u8;
    let g = (g1 as f64 + (g2 as f64 - g1 as f64) * f).round().clamp(0.0, 255.0) as u8;
    let bl = (b1 as f64 + (b2 as f64 - b1 as f64) * f).round().clamp(0.0, 255.0) as u8;
    format!("#{r:02x}{g:02x}{bl:02x}")
}

fn contains_any(text: &str, keys: &[&str]) -> bool {
    keys.iter().any(|k| text.contains(k))
}

fn contains_word_ci(text: &str, word: &str) -> bool {
    for (idx, _) in text.match_indices(word) {
        let before_ok = idx == 0
            || !text[..idx]
                .chars()
                .next_back()
                .is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
        let end = idx + word.len();
        let after_ok = end >= text.len()
            || !text[end..]
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
        if before_ok && after_ok {
            return true;
        }
    }
    false
}

fn infer_state_color(texts: &[String], is_solid: bool) -> MacroColorSpec {
    let joined = texts.join(" ").to_lowercase();
    let mc = |hex: &str, label: &str, opacity: f64| MacroColorSpec {
        hex: hex.to_string(),
        label: label.to_string(),
        opacity,
    };
    if contains_any(&joined, &["kmno4", "mno4", "高锰酸"]) {
        return mc("#a21caf", "深紫红色 (MnO₄⁻)", 0.9);
    }
    if contains_word_ci(&joined, "br2") || contains_any(&joined, &["brbr", "液溴", "溴水", "溴单质"]) {
        return mc("#b45309", "红棕色 (Br₂)", 0.88);
    }
    if contains_any(&joined, &["k2cr2o7", "cr2o7", "重铬酸"]) {
        return mc("#ea580c", "橙红色 (Cr₂O₇²⁻)", 0.86);
    }
    if contains_any(&joined, &["cr3+", "crcl3", "铬(iii)"]) {
        return mc("#15803d", "蓝绿色 (Cr³⁺)", 0.82);
    }
    if contains_any(&joined, &["cu2+", "cuso4", "cucl2", "硫酸铜", "氯化铜", "铜离子"]) {
        return mc("#0284c7", "天蓝色 (Cu²⁺)", 0.82);
    }
    if contains_any(&joined, &["fe3+", "fecl3", "febr3", "氯化铁", "溴化铁", "硝酸铁"]) {
        return mc("#d97706", "棕黄色 (Fe³⁺)", 0.82);
    }
    if contains_any(&joined, &["fe2+", "feso4", "fecl2", "硫酸亚铁", "氯化亚铁"]) {
        return mc("#65a30d", "浅绿色 (Fe²⁺)", 0.72);
    }
    if contains_word_ci(&joined, "i2") || contains_any(&joined, &["碘单质", "碘水", "碘蒸气"]) {
        return mc("#92400e", "棕褐色 (I₂)", 0.86);
    }
    if is_solid && contains_any(&joined, &["mno2", "二氧化锰"]) {
        return mc("#334155", "灰黑混合粉末 (含 MnO₂)", 0.95);
    }
    if contains_any(&joined, &["p4s3", "三硫化四磷"]) {
        return mc("#ca8a04", "淡黄色晶粉 / 氧化体系", 0.86);
    }
    if contains_any(&joined, &["no2", "硝基苯", "nitro"]) {
        return mc("#eab308", "淡黄色油状液", 0.78);
    }
    if is_solid {
        mc("#e2e8f0", "白色结晶固体", 0.94)
    } else {
        mc("#dbeafe", "无色澄清溶液", 0.52)
    }
}

fn detect_gas_evolution(prod_items: &[MacroSpeciesInput]) -> Option<MacroGasSpec> {
    for p in prod_items {
        let t = format!("{} {}", p.title, p.formula).to_lowercase();
        let f = p.formula.trim();
        let c = p.coeff;
        let mg = |formula: &str, name: &str, hazard: &str, color: &str, vapor: Option<&str>, note: &str| {
            Some(MacroGasSpec {
                formula: formula.to_string(),
                name: name.to_string(),
                hazard: hazard.to_string(),
                color_hex: color.to_string(),
                vapor_tint: vapor.map(|v| v.to_string()),
                stoich_per_limiting: c,
                note: note.to_string(),
            })
        };
        if f == "O2" || contains_word_ci(&t, "o2") || t.contains("氧气") {
            return mg("O₂", "氧气", "oxidizer", "#38bdf8", None, "无色助燃气体，可使带火星木条复燃，建议排水法或向上排空气法收集");
        }
        if f == "NO2" || contains_word_ci(&t, "no2") || t.contains("二氧化氮") {
            return mg("NO₂", "二氧化氮", "toxic", "#b45309", Some("rgba(180, 83, 9, 0.36)"), "红棕色刺激性有毒气体，必须在通风橱操作并用 NaOH 碱液吸收尾气");
        }
        if f == "Cl2" || contains_word_ci(&t, "cl2") || t.contains("氯气") {
            return mg("Cl₂", "氯气", "toxic", "#a3e635", Some("rgba(163, 230, 53, 0.32)"), "黄绿色剧毒氧化性气体，需碱液吸收尾气");
        }
        if f == "H2" || contains_word_ci(&t, "h2") || t.contains("氢气") {
            return mg("H₂", "氢气", "flammable", "#7dd3fc", None, "无色易燃气体，严禁明火与静电，通风橱排放");
        }
        if f == "CO2" || contains_word_ci(&t, "co2") || t.contains("二氧化碳") {
            return mg("CO₂", "二氧化碳", "inert", "#cbd5e1", None, "无色较重气体，可使澄清石灰水变浑浊");
        }
        if f == "HBr" || f == "BrH" || contains_word_ci(&t, "hbr") || t.contains("溴化氢") {
            return mg("HBr", "溴化氢", "corrosive", "#f59e0b", Some("rgba(226, 232, 240, 0.35)"), "遇空气水汽生成白雾，强腐蚀性，需倒置漏斗碱液防倒吸吸收");
        }
        if f == "HCl" || f == "ClH" || contains_word_ci(&t, "hcl") || t.contains("氯化氢") {
            return mg("HCl", "氯化氢", "corrosive", "#f59e0b", Some("rgba(226, 232, 240, 0.35)"), "遇空气生成酸雾，需倒置漏斗水/碱液防倒吸吸收");
        }
        if f == "NH3" || f == "H3N" || contains_word_ci(&t, "nh3") || t.contains("氨气") {
            return mg("NH₃", "氨气", "corrosive", "#67e8f9", None, "刺激性碱性气体，可用稀硫酸或水吸收（防倒吸）");
        }
        if f == "SO2" || contains_word_ci(&t, "so2") || t.contains("二氧化硫") {
            return mg("SO₂", "二氧化硫", "toxic", "#fde047", Some("rgba(253, 224, 71, 0.22)"), "刺激性有毒酸性气体，需 NaOH 溶液吸收");
        }
        if f == "H2S" || contains_word_ci(&t, "h2s") || t.contains("硫化氢") {
            return mg("H₂S", "硫化氢", "toxic", "#facc15", None, "臭鸡蛋味剧毒易燃气体，需 CuSO₄ 或碱液吸收");
        }
        if f == "N2" || contains_word_ci(&t, "n2") || t.contains("氮气") {
            return mg("N₂", "氮气", "inert", "#94a3b8", None, "无色惰性气体，注意控制释放速率防冲料");
        }
    }
    None
}

fn detect_precipitate(prod_items: &[MacroSpeciesInput], is_solid: bool) -> Option<MacroPrecipitateSpec> {
    if is_solid {
        return None;
    }
    let joined = prod_items
        .iter()
        .map(|p| format!("{} {}", p.title, p.formula))
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    let f_set: HashSet<&str> = prod_items.iter().map(|p| p.formula.as_str()).collect();
    let mp = |f: &str, name: &str, color: &str, tex: &str, note: &str| {
        Some(MacroPrecipitateSpec {
            formula: f.to_string(),
            name: name.to_string(),
            color_hex: color.to_string(),
            texture: tex.to_string(),
            note: note.to_string(),
        })
    };
    if f_set.contains("BaSO4") || f_set.contains("BaO4S") || contains_any(&joined, &["baso4", "硫酸钡"]) {
        return mp("BaSO₄", "硫酸钡白色沉淀", "#f8fafc", "crystalline", "致密白色细晶沉淀（不溶于稀酸）");
    }
    if f_set.contains("AlH3O3") || contains_any(&joined, &["al(oh)3", "氢氧化铝"]) {
        return mp("Al(OH)₃", "氢氧化铝白色胶状沉淀", "#f1f5f9", "flocculent", "白色半透明絮状/胶状沉淀（两性，过量强碱可溶）");
    }
    if f_set.contains("FeH3O3") || contains_any(&joined, &["fe(oh)3", "氢氧化铁"]) {
        return mp("Fe(OH)₃", "氢氧化铁红褐色沉淀", "#9a3412", "flocculent", "典型红褐色絮状沉淀");
    }
    if f_set.contains("CuH2O2") || contains_any(&joined, &["cu(oh)2", "氢氧化铜"]) {
        return mp("Cu(OH)₂", "氢氧化铜蓝色絮状沉淀", "#0284c7", "flocculent", "天蓝色絮状沉淀（加热分解为黑色 CuO）");
    }
    if f_set.contains("AgCl") || contains_any(&joined, &["agcl", "氯化银"]) {
        return mp("AgCl", "氯化银白色凝乳状沉淀", "#f8fafc", "flocculent", "白色凝乳状沉淀，见光缓慢变灰");
    }
    if f_set.contains("AgBr") || contains_any(&joined, &["agbr", "溴化银"]) {
        return mp("AgBr", "溴化银淡黄色沉淀", "#fef08a", "powder", "淡黄色感光沉淀");
    }
    if f_set.contains("AgI") || f_set.contains("PbI2") || contains_any(&joined, &["agi", "pbi2", "碘化银", "碘化铅"]) {
        let is_pb = f_set.contains("PbI2");
        return mp(
            if is_pb { "PbI₂" } else { "AgI" },
            if is_pb { "碘化铅金黄色沉淀" } else { "碘化银黄色沉淀" },
            "#facc15",
            "crystalline",
            "亮黄色结晶沉淀",
        );
    }
    if f_set.contains("CaCO3") || f_set.contains("CCaO3") || contains_any(&joined, &["caco3", "碳酸钙"]) {
        return mp("CaCO₃", "碳酸钙白色沉淀", "#f8fafc", "powder", "白色细粉末沉淀");
    }
    if f_set.contains("MnO2") || f_set.contains("O2Mn") || joined.contains("二氧化锰沉淀") {
        return mp("MnO₂", "二氧化锰棕黑色沉淀", "#3f3f46", "powder", "棕黑色微细沉淀");
    }
    if contains_any(&joined, &["沉淀", "ksp"]) {
        return mp("沉淀", "不溶性沉淀析出", "#e2e8f0", "powder", "反应析出不溶性固相沉淀");
    }
    None
}

fn estimate_ph_range(r_formulas: &[String], p_formulas: &[String], is_aq: bool) -> Option<(f64, f64)> {
    if !is_aq {
        return None;
    }
    let is_sa = |f: &str| matches!(f, "HCl" | "ClH" | "HBr" | "BrH" | "HNO3" | "H2SO4" | "H2O4S");
    let is_sb = |f: &str| matches!(f, "NaOH" | "HNaO" | "KOH" | "HKO" | "BaH2O2" | "CaO2H2");
    let is_wa = |f: &str| matches!(f, "C2H4O2" | "H3PO4" | "H3O4P" | "H2CO3" | "AlKO8S2");
    let has_sa = r_formulas.iter().any(|f| is_sa(f));
    let has_sb = r_formulas.iter().any(|f| is_sb(f));
    let has_wa = r_formulas.iter().any(|f| is_wa(f));
    let prod_sa = p_formulas.iter().any(|f| is_sa(f));
    let prod_sb = p_formulas.iter().any(|f| is_sb(f));
    Some(if has_sa && has_sb {
        (1.5, 7.0)
    } else if has_sa {
        (1.2, if prod_sa { 1.8 } else { 4.5 })
    } else if has_sb && has_wa {
        (12.2, 7.8)
    } else if has_sb {
        (12.8, if prod_sb { 11.8 } else { 8.2 })
    } else if has_wa {
        (3.4, 5.8)
    } else {
        (7.0, if prod_sa { 2.2 } else if prod_sb { 11.5 } else { 7.0 })
    })
}

fn is_low_sol_inorganic(formula: &str, title: &str) -> bool {
    matches!(
        formula,
        "HLiO" | "LiOH" | "HNaO" | "NaOH" | "HKO" | "KOH" | "CK2O3" | "K2CO3" | "CCs2O3"
            | "Cs2CO3" | "CHNaO3" | "NaHCO3" | "HNa" | "NaH" | "MnO2" | "O2Mn" | "AlCl3"
            | "FeBr3" | "FeCl3" | "CuI" | "AgNO3" | "ClNa" | "NaCl" | "BH4Na" | "NaBH4"
            | "AlH4Li" | "LiAlH4" | "CaCO3" | "CCaO3"
    ) || contains_any(title, &["氢氧化锂", "氢氧化钠", "氢氧化钾", "碳酸钾", "碳酸铯", "氢化钠", "二氧化锰", "无水碳酸钠"])
}

fn wavelength_to_band(nm: i32) -> (&'static str, &'static str) {
    let label = if nm < 280 {
        "UV-C 深紫外"
    } else if nm < 315 {
        "UV-B 中紫外"
    } else if nm < 400 {
        "UV-A 近紫外"
    } else if nm < 700 {
        "可见光"
    } else {
        "近红外"
    };
    let hex = if nm < 280 {
        "#7c3aed"
    } else if nm < 315 {
        "#6d28d9"
    } else if nm < 400 {
        "#8b5cf6"
    } else if nm < 490 {
        "#3b82f6"
    } else if nm < 570 {
        "#10b981"
    } else if nm < 620 {
        "#f59e0b"
    } else if nm <= 700 {
        "#ef4444"
    } else {
        "#b91c1c"
    };
    (label, hex)
}

fn default_wavelength_for_light(mode: &str) -> Option<f64> {
    match mode {
        "uvc" => Some(254.0),
        "uvb" => Some(302.0),
        "uva" | "uv" => Some(365.0),
        "vis" | "visible" => Some(450.0),
        "ir" => Some(808.0),
        _ => None,
    }
}

pub fn simulate_macro_process_core(req: &MacroSimRequest) -> MacroProcessSnapshot {
    let target_temp_k = req.target_temp_k.clamp(195.0, 1800.0);
    let target_temp_c = round1(target_temp_k - 273.15);
    let pressure_bar = req.pressure_bar.max(0.01);
    let scale_mmol = req.scale_mmol.max(0.01);

    let react_formulas: Vec<String> = req.react_items.iter().map(|r| r.formula.clone()).collect();
    let prod_formulas: Vec<String> = req.prod_items.iter().map(|p| p.formula.clone()).collect();
    let react_texts: Vec<String> = req.react_items.iter().map(|r| format!("{} {}", r.title, r.formula)).collect();
    let prod_texts: Vec<String> = req.prod_items.iter().map(|p| format!("{} {}", p.title, p.formula)).collect();
    let cat_texts: Vec<String> = req.cat_items.iter().map(|c| format!("{} {}", c.title, c.formula)).collect();

    let has_halate_or_carbonate = react_formulas.iter().any(|f| {
        matches!(f.as_str(), "ClKO3" | "KClO3" | "ClNaO3" | "NaClO3" | "CaCO3" | "CCaO3" | "NaHCO3" | "CHNaO3")
    });
    let has_non_solid_r = req.reactant_phases.iter().any(|p| matches!(p.as_str(), "l" | "g" | "aq"));
    let has_gas_r = req.reactant_phases.iter().any(|p| p == "g");
    let all_solid_r = !req.reactant_phases.is_empty() && req.reactant_phases.iter().all(|p| p == "s");
    let is_solid_state = (has_halate_or_carbonate && !req.is_aqueous_solvent && !has_non_solid_r)
        || (req.is_dry_solvent && all_solid_r);
    let is_aqueous = req.is_aqueous_solvent || (req.solvent_key == "neat" && react_formulas.iter().any(|f| f == "H2O"));
    let has_liquid_p = req.product_phases.iter().any(|p| p == "l");

    let has_photon_card = req.cat_items.iter().any(|c| {
        let l = c.title.to_lowercase();
        l.contains("hν") || l.contains("光子") || l.contains("光波") || l.contains("photon")
    }) || req.react_items.iter().any(|r| {
        let l = r.title.to_lowercase();
        l.contains("hν") || l.contains("光子") || l.contains("光波") || l.contains("photon")
    }) || {
        let meta = format!("{} {}", req.step_label, req.deduction_title.as_deref().unwrap_or(""));
        contains_any(&meta, &["光催化", "光化学", "光卤代", "光环加成", "hν"])
    };

    let raw_wl = req
        .wavelength_nm
        .filter(|w| *w > 0.0)
        .or_else(|| default_wavelength_for_light(&req.light_mode))
        .or(if has_photon_card { Some(365.0) } else { None });
    let photon_info = raw_wl.map(|w| {
        let nm = w.round().max(1.0) as i32;
        let (band_label, beam_hex) = wavelength_to_band(nm);
        MacroPhotonInfo {
            wavelength_nm: nm,
            band_label: band_label.to_string(),
            beam_hex: beam_hex.to_string(),
            photon_energy_ev: round2(1239.84 / nm as f64),
        }
    });

    let solvent_conflict_warning = req.solvent_conflict.as_ref().map(|c| MacroSolventConflictBanner {
        severity: c.severity.clone(),
        title: c.title.clone(),
        short_reason: c.short_reason.clone(),
        recommended_solvent: c.recommended_solvent.clone(),
        recommended_solvent_label: c.recommended_solvent_label.clone(),
        exothermic_spike_c: if c.severity == "fatal" { 42.0 } else { 18.0 },
    });

    let low_sol_names: Vec<String> = req
        .react_items
        .iter()
        .chain(req.cat_items.iter())
        .filter(|sp| is_low_sol_inorganic(&sp.formula, &sp.title))
        .map(|sp| sp.title.clone())
        .collect();
    let is_org_aprotic = !is_solid_state
        && !req.is_aqueous_solvent
        && matches!(
            req.solvent_key.as_str(),
            "dmf" | "dmso" | "dcm" | "anhydrous_thf" | "toluene" | "acetonitrile" | "ccl4"
        );
    let heterogeneous_note = if is_org_aprotic && !low_sol_names.is_empty() {
        Some(format!(
            "非均相固-液悬浮体系：{} 在{}中溶解度极低，体系呈悬浮液且受固-液界面传质限制（需高速搅拌）",
            low_sol_names.join("、"),
            req.solvent_name
        ))
    } else {
        None
    };

    let mut below_threshold_warning: Option<String> = None;
    let mut is_temp_block = false;
    if react_formulas.iter().any(|f| matches!(f.as_str(), "ClKO3" | "KClO3" | "ClNaO3" | "NaClO3")) {
        let has_cat = !req.cat_items.is_empty()
            || react_formulas.iter().any(|f| matches!(f.as_str(), "MnO2" | "O2Mn" | "Fe2O3" | "CuO"));
        let thresh_k = if has_cat { 430.0 } else { 650.0 };
        if target_temp_k < thresh_k {
            is_temp_block = true;
            below_threshold_warning = Some(if has_cat {
                format!("当前浴温 {target_temp_c} °C ({:.0} K) 低于 MnO₂ 催化氯酸盐分解阈值（≥ 157 °C / 430 K），请调高温度后观察产氧", target_temp_k.round())
            } else {
                format!("当前浴温 {target_temp_c} °C ({:.0} K) 低于氯酸盐无催化热分解阈值（≥ 377 °C / 650 K），请升温或加入 MnO₂ 催化剂", target_temp_k.round())
            });
        }
    } else if req.deduction_matched.is_some()
        && (!req.deduction_matched.unwrap_or(true) || req.deduction_stage1_blocked.unwrap_or(false))
        && req.prod_items.is_empty()
    {
        below_threshold_warning = req
            .deduction_safety_warning
            .clone()
            .filter(|s| !s.is_empty())
            .or_else(|| req.deduction_summary.clone().filter(|s| !s.is_empty()))
            .or_else(|| Some("当前反应物在该温度/溶剂条件下未检出可行的化学反应路径（如需催化或升温请先调整条件或添加催化剂）。".to_string()));
    }

    let delta_g_kj_mol = req
        .deduction_delta_g
        .or(req.fallback_delta_g)
        .unwrap_or(if has_halate_or_carbonate { -224.0 } else { -45.0 });

    let mut init_texts = react_texts.clone();
    init_texts.extend(cat_texts.iter().cloned());
    let mut final_texts = prod_texts.clone();
    final_texts.extend(cat_texts.iter().cloned());

    let initial_color = infer_state_color(&init_texts, is_solid_state);
    let final_color = infer_state_color(&final_texts, is_solid_state);
    let gas_evolution = detect_gas_evolution(&req.prod_items);
    let precipitate = detect_precipitate(&req.prod_items, is_solid_state);
    let ph_range = estimate_ph_range(&react_formulas, &prod_formulas, is_aqueous);

    let base_barrier_kj = req.deduction_delta_g_dagger.unwrap_or(if has_halate_or_carbonate {
        if !req.cat_items.is_empty() { 112.0 } else { 158.0 }
    } else if precipitate.is_some() && is_aqueous {
        18.0
    } else if delta_g_kj_mol.abs() > 120.0 {
        42.0
    } else if delta_g_kj_mol < -30.0 {
        76.0
    } else {
        88.0
    });

    const KB: f64 = 1.380649e-23;
    const H_PLANCK: f64 = 6.62607015e-34;
    const R_GAS: f64 = 8.314462618;
    let prefactor = (KB * target_temp_k) / H_PLANCK;
    let k_rate = (prefactor * (-(base_barrier_kj * 1000.0) / (R_GAS * target_temp_k)).exp()).clamp(1e-8, 1e4);
    let raw_hl = std::f64::consts::LN_2 / k_rate;
    let half_life_sec = if below_threshold_warning.is_some() {
        1e7
    } else {
        raw_hl.clamp(0.15, 3600.0 * 12.0)
    };
    let half_life_label = if below_threshold_warning.is_some() {
        if is_temp_block { "极慢（未达温度阈值）".to_string() } else { "不反应（当前条件无可行路径）".to_string() }
    } else {
        format_macro_time(half_life_sec)
    };

    let total_duration_sec = if below_threshold_warning.is_some() {
        600.0
    } else {
        (half_life_sec * 5.2).clamp(5.0, 3600.0 * 12.0)
    };
    let time_unit = if total_duration_sec < 2.0 {
        "ms"
    } else if total_duration_sec < 120.0 {
        "s"
    } else if total_duration_sec < 7200.0 {
        "min"
    } else {
        "h"
    }
    .to_string();

    let raw_exp = -(delta_g_kj_mol * 1000.0) / (R_GAS * target_temp_k);
    let frac_eq = if raw_exp >= 40.0 {
        1.0
    } else if raw_exp <= -40.0 {
        0.0
    } else {
        1.0 / (1.0 + (-raw_exp).exp())
    };
    let eq_conversion_pct = if below_threshold_warning.is_some() {
        0.0
    } else {
        round1((frac_eq * 100.0).clamp(0.0, 99.5))
    };

    let recommended_apparatus = if pressure_bar >= 3.0 {
        "autoclave"
    } else if is_solid_state {
        "test_tube_dry"
    } else if photon_info.is_some() {
        "photoreactor"
    } else if gas_evolution.is_some() {
        "gas_collector"
    } else if target_temp_c >= req.solvent_bp_c - 5.0 {
        "reflux_condenser"
    } else if req.solvent_key == "anhydrous_thf" {
        "schlenk_line"
    } else {
        "round_bottom"
    }
    .to_string();
    let active_apparatus = req
        .apparatus_override
        .clone()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| recommended_apparatus.clone());

    let apparatus_options = vec![
        MacroApparatusSpec { id: "round_bottom".into(), name: "圆底烧瓶 + 磁力搅拌".into(), subtitle: "常规液相控温反应".into(), recommended: recommended_apparatus == "round_bottom", reason: "适用于常压液相均相/沉淀反应，配温度计与浴槽控温".into() },
        MacroApparatusSpec { id: "photoreactor".into(), name: "光化学反应釜（LED / 汞灯）".into(), subtitle: "波长精准辐照控温".into(), recommended: recommended_apparatus == "photoreactor", reason: photon_info.as_ref().map(|p| format!("体系启用 {} nm ({}) 辐照，需石英套管与波长匹配光源", p.wavelength_nm, p.band_label)).unwrap_or_else(|| "适用于光催化与自由基光化学反应，配备石英套管与冷阱".into()) },
        MacroApparatusSpec { id: "test_tube_dry".into(), name: "倾斜硬质试管 + 加热炉".into(), subtitle: "固相干法热分解".into(), recommended: recommended_apparatus == "test_tube_dry", reason: "试管口略向下倾斜防冷凝水倒流炸裂，适合氯酸钾/碳酸盐干烧".into() },
        MacroApparatusSpec { id: "gas_collector".into(), name: "烧瓶 + 导气量筒集气".into(), subtitle: "气体逸出定量监测".into(), recommended: recommended_apparatus == "gas_collector", reason: "实时导气并计量产气体积 V(t)，便于尾气吸收与安全泄压".into() },
        MacroApparatusSpec { id: "reflux_condenser".into(), name: "圆底烧瓶 + 球形回流冷凝管".into(), subtitle: "近沸点加热回流".into(), recommended: recommended_apparatus == "reflux_condenser", reason: format!("目标温度接近溶剂沸点（{:.0} °C），需冷凝回流防挥发", req.solvent_bp_c) },
        MacroApparatusSpec { id: "schlenk_line".into(), name: "Schlenk 无水无氧装置".into(), subtitle: "N₂ / Ar 惰性保护".into(), recommended: recommended_apparatus == "schlenk_line", reason: "隔绝水氧，适用于对湿气或空气敏感试剂".into() },
        MacroApparatusSpec { id: "autoclave".into(), name: "不锈钢高压反应釜".into(), subtitle: "高压/超沸点体系".into(), recommended: recommended_apparatus == "autoclave", reason: format!("体系压力 {pressure_bar} bar，需耐压密封釜与爆破片保护") },
    ];

    let palette = ["#38bdf8", "#f59e0b", "#a855f7", "#10b981", "#ec4899", "#ef4444"];
    let base_coeff = req.react_items.first().map(|r| r.coeff.max(0.1)).unwrap_or(1.0);
    let mut species = Vec::new();
    for (i, r) in req.react_items.iter().enumerate() {
        species.push(MacroSpeciesTrack {
            id: r.id.clone(),
            name: r.title.clone(),
            formula: r.formula.clone(),
            role: "reactant".into(),
            coeff: r.coeff,
            initial_mmol: round2((scale_mmol * r.coeff) / base_coeff),
            color_hex: palette[i % palette.len()].to_string(),
        });
    }
    for (i, p) in req.prod_items.iter().enumerate() {
        species.push(MacroSpeciesTrack {
            id: p.id.clone(),
            name: p.title.clone(),
            formula: p.formula.clone(),
            role: "product".into(),
            coeff: p.coeff,
            initial_mmol: 0.0,
            color_hex: palette[(req.react_items.len() + i) % palette.len()].to_string(),
        });
    }
    for c in &req.cat_items {
        species.push(MacroSpeciesTrack {
            id: c.id.clone(),
            name: c.title.clone(),
            formula: c.formula.clone(),
            role: "catalyst".into(),
            coeff: 0.1,
            initial_mmol: round2(scale_mmol * 0.1),
            color_hex: "#94a3b8".into(),
        });
    }

    let n_pts = 60usize;
    let mut timeline: Vec<MacroTimePoint> = Vec::with_capacity(n_pts + 1);
    let k_eff = std::f64::consts::LN_2 / half_life_sec;
    let add_factor = match req.addition_order.as_str() {
        "dropwise_b_to_a" | "dropwise_a_to_b" => 0.55,
        "ice_bath_quench" => 0.35,
        _ => 1.0,
    };
    let bath_temp_c = if req.addition_order == "ice_bath_quench" {
        target_temp_c.min(0.0)
    } else {
        target_temp_c
    };
    let heat_cap_jk = (if is_solid_state { 35.0 } else { 120.0 }) * (scale_mmol / 10.0).max(0.5);
    let cooling_rate = 1.8 / (total_duration_sec * 0.18).max(15.0);

    let mut cur_temp_c = bath_temp_c;
    let mut prev_time_sec = 0.0;
    let mut prev_conv = 0.0;
    let mut prev_gas_ml = 0.0;

    for i in 0..=n_pts {
        let progress = i as f64 / n_pts as f64;
        let time_sec = if req.time_scale == "log" && progress > 0.0 {
            total_duration_sec * progress.powf(2.2)
        } else {
            total_duration_sec * progress
        };
        let dt = (time_sec - prev_time_sec).max(0.0);
        let frac = if below_threshold_warning.is_some() {
            0.0
        } else {
            1.0 - (-k_eff * add_factor * time_sec).exp()
        };
        let conversion_pct = round1(eq_conversion_pct * frac);
        let d_conv = ((conversion_pct - prev_conv) / 100.0).max(0.0);

        let reacted_delta = (scale_mmol / base_coeff) * d_conv;
        let mut heat_j = -delta_g_kj_mol * reacted_delta;
        if let Some(ref sc) = solvent_conflict_warning {
            if dt > 0.0 && progress <= 0.35 {
                let spike = (-((progress - 0.1) / 0.08).powi(2)).exp();
                heat_j += sc.exothermic_spike_c * heat_cap_jk * spike * 0.28;
            }
        }
        if dt > 0.0 {
            let dt_heat = heat_j / heat_cap_jk;
            let dt_cool = -cooling_rate * (cur_temp_c - bath_temp_c) * dt;
            cur_temp_c = (cur_temp_c + dt_heat + dt_cool).clamp(bath_temp_c - 25.0, bath_temp_c + 140.0);
            if !is_solid_state && cur_temp_c > req.solvent_bp_c + 2.0 {
                cur_temp_c = req.solvent_bp_c + 2.0;
            }
        }

        let reacted_ext = (scale_mmol / base_coeff) * (conversion_pct / 100.0);
        let gas_ml = if let Some(ref g) = gas_evolution {
            let gas_mmol = reacted_ext * g.stoich_per_limiting;
            round1(((gas_mmol * 1e-3 * 0.082057 * (cur_temp_c + 273.15)) / pressure_bar) * 1000.0)
        } else {
            0.0
        };
        let gas_rate = if dt > 0.0 {
            round2(((gas_ml - prev_gas_ml) / dt).max(0.0))
        } else {
            0.0
        };

        let ratio = conversion_pct / 100.0;
        let sol_hex = interpolate_hex(&initial_color.hex, &final_color.hex, ratio);
        let sol_label = if ratio < 0.15 {
            initial_color.label.clone()
        } else if ratio > 0.82 {
            final_color.label.clone()
        } else {
            format!("{} → {} 过渡中", initial_color.label, final_color.label)
        };
        let precip_load = if precipitate.is_some() {
            round3((ratio * 1.05).min(1.0))
        } else {
            0.0
        };
        let ph = ph_range.map(|(p0, p1)| round2(p0 + (p1 - p0) * ratio));

        let mut species_mmol = BTreeMap::new();
        for sp in &species {
            let val = match sp.role.as_str() {
                "reactant" => round2((sp.initial_mmol - reacted_ext * sp.coeff).max(0.0)),
                "product" => round2(reacted_ext * sp.coeff),
                _ => sp.initial_mmol,
            };
            species_mmol.insert(sp.id.clone(), val);
        }

        timeline.push(MacroTimePoint {
            progress,
            time_sec,
            time_label: format_macro_time(time_sec),
            conversion_pct,
            yield_pct: round1(conversion_pct * 0.94),
            temp_c: round1(cur_temp_c),
            gas_volume_ml: gas_ml,
            gas_rate_ml_per_sec: gas_rate,
            precipitate_load: precip_load,
            solution_hex: sol_hex,
            solution_label: sol_label,
            ph,
            species_mmol,
        });

        prev_time_sec = time_sec;
        prev_conv = conversion_pct;
        prev_gas_ml = gas_ml;
    }

    let final_gas_ml = timeline.last().map(|p| p.gas_volume_ml).unwrap_or(0.0);
    let mut event_log = vec![MacroEventLogItem {
        time_sec: 0.0,
        time_label: "0 s".into(),
        kind: "start".into(),
        text: format!("按 {scale_mmol} mmol 规模投料（{}，目标 {target_temp_c} °C，{pressure_bar} bar）", req.solvent_name),
    }];
    if let Some(ref sc) = solvent_conflict_warning {
        let t_sc = (total_duration_sec * 0.08).round();
        event_log.push(MacroEventLogItem {
            time_sec: t_sc,
            time_label: format_macro_time(t_sc),
            kind: "warning".into(),
            text: format!("溶剂冲突失控警报：{}（{}），建议切换至 {}", sc.title, sc.short_reason, sc.recommended_solvent_label),
        });
    }
    if let Some(ref w) = below_threshold_warning {
        event_log.push(MacroEventLogItem { time_sec: 0.0, time_label: "0 s".into(), kind: "warning".into(), text: w.clone() });
    } else {
        if let (Some(g), Some(pt10)) = (&gas_evolution, timeline.iter().find(|p| p.conversion_pct >= 10.0)) {
            event_log.push(MacroEventLogItem { time_sec: pt10.time_sec, time_label: pt10.time_label.clone(), kind: "gas".into(), text: format!("开始连续逸出 {} ({}↑)，累计产气 {} mL", g.name, g.formula, pt10.gas_volume_ml) });
        }
        if let (Some(pr), Some(pt10)) = (&precipitate, timeline.iter().find(|p| p.conversion_pct >= 10.0)) {
            event_log.push(MacroEventLogItem { time_sec: pt10.time_sec, time_label: pt10.time_label.clone(), kind: "precipitate".into(), text: format!("体系变浑浊，开始析出 {}", pr.name) });
        }
        if let Some(peak) = timeline.iter().max_by(|a, b| a.temp_c.partial_cmp(&b.temp_c).unwrap_or(std::cmp::Ordering::Equal)) {
            if peak.temp_c - bath_temp_c >= 4.0 {
                event_log.push(MacroEventLogItem { time_sec: peak.time_sec, time_label: peak.time_label.clone(), kind: "thermal".into(), text: format!("放热达到峰值 {} °C（温升 +{:.1} °C）", peak.temp_c, peak.temp_c - bath_temp_c) });
            }
        }
        if initial_color.hex != final_color.hex {
            if let Some(pt50) = timeline.iter().find(|p| p.conversion_pct >= 50.0) {
                event_log.push(MacroEventLogItem { time_sec: pt50.time_sec, time_label: pt50.time_label.clone(), kind: "color".into(), text: format!("体系颜色明显转变：{} → {}", initial_color.label, final_color.label) });
            }
        }
        let target90 = 90.0f64.min(eq_conversion_pct * 0.92);
        if let Some(pt90) = timeline.iter().find(|p| p.conversion_pct >= target90) {
            let tail = if gas_evolution.is_some() { format!("（总产气 {final_gas_ml} mL）") } else { String::new() };
            event_log.push(MacroEventLogItem { time_sec: pt90.time_sec, time_label: pt90.time_label.clone(), kind: "complete".into(), text: format!("转化率达 {}%，反应趋于终点{tail}", pt90.conversion_pct) });
        }
    }

    let mut hazard_warnings = Vec::new();
    if let Some(ref sc) = solvent_conflict_warning {
        hazard_warnings.push(format!("溶剂不兼容警报（{}）：{} — {}。建议改用 {}", if sc.severity == "fatal" { "严重" } else { "警告" }, sc.title, sc.short_reason, sc.recommended_solvent_label));
    }
    let max_t = timeline.iter().map(|p| p.temp_c).fold(bath_temp_c, f64::max);
    if max_t - bath_temp_c >= 20.0 {
        hazard_warnings.push(format!("剧烈放热风险：理论绝热温升可达 +{:.1} °C，建议分批/滴加投料并配冰浴控温", max_t - bath_temp_c));
    }
    if let Some(ref g) = gas_evolution {
        if g.hazard == "toxic" || g.hazard == "corrosive" {
            hazard_warnings.push(format!("{} ({}) 为有毒/强腐蚀气体，必须全程通风橱并接入碱液防倒吸吸收装置", g.name, g.formula));
        } else if g.hazard == "flammable" {
            hazard_warnings.push(format!("易燃气体 {} 释放，远离明火与电火花", g.formula));
        }
    }
    if is_solid_state && target_temp_c >= 200.0 {
        hazard_warnings.push("高温固相加热：试管口须略向下倾斜，反应结束后先撤导管再熄火以防倒吸炸裂".into());
    }

    let workup_steps = if is_solid_state {
        let cat_detail = if !req.cat_items.is_empty() {
            format!("向冷却固体残渣加入适量去离子水充分溶解可溶盐产物，抽滤回收不溶性催化剂（{}）。", req.cat_items.iter().map(|c| c.title.as_str()).collect::<Vec<_>>().join("、"))
        } else {
            "冷却后直接称量或按溶解度重结晶纯化固体产物。".to_string()
        };
        vec![
            MacroWorkupStep { step: 1, title: "先撤导管后停加热".into(), detail: "反应产气停止后先移出水槽导管再关闭热源，自然冷却至室温，防止倒吸炸裂试管。".into(), category: "gas".into() },
            MacroWorkupStep { step: 2, title: "溶解与不溶催化剂分离".into(), detail: cat_detail, category: "filtration".into() },
            MacroWorkupStep { step: 3, title: "蒸发结晶与干燥".into(), detail: "滤液低温蒸发浓缩、冷却结晶并烘干，称重核算实际收率。".into(), category: "dry".into() },
        ]
    } else if let Some(ref pr) = precipitate {
        vec![
            MacroWorkupStep { step: 1, title: "静置陈化".into(), detail: format!("反应完成后静置 10–15 min 使 {} 颗粒长大，便于过滤。", pr.name), category: "filtration".into() },
            MacroWorkupStep { step: 2, title: "抽滤与去离子水洗涤".into(), detail: "布氏漏斗减压抽滤，用少量冷去离子水洗涤滤饼 2–3 次以去除可溶性副产物离子。".into(), category: "wash".into() },
            MacroWorkupStep { step: 3, title: "烘干称重".into(), detail: "滤饼于 80–105 °C 烘箱干燥至恒重（或真空干燥器干燥），称重计算收率。".into(), category: "dry".into() },
        ]
    } else {
        let quench = if let Some(ref g) = gas_evolution {
            format!("确认 {} 尾气吸收完全后，冰浴下缓慢淬灭反应体系。", g.formula)
        } else {
            "冷却至室温，视体系酸碱性用饱和 NaHCO₃ 或稀酸调至中性。".to_string()
        };
        vec![
            MacroWorkupStep { step: 1, title: "淬灭与调 pH".into(), detail: quench, category: "quench".into() },
            MacroWorkupStep { step: 2, title: "有机相萃取分液".into(), detail: "用适量乙酸乙酯或二氯甲烷萃取 3 次，合并有机相并用饱和食盐水洗涤。".into(), category: "extraction".into() },
            MacroWorkupStep { step: 3, title: "干燥与旋蒸纯化".into(), detail: "无水 Na₂SO₄ 干燥滤除干燥剂，减压旋蒸浓缩，必要时硅胶柱层析或重结晶纯化。".into(), category: "purify".into() },
        ]
    };

    let lhs = req.react_items.iter().map(|r| if r.coeff > 1.0 { format!("{} {}", r.coeff, r.title) } else { r.title.clone() }).collect::<Vec<_>>().join(" + ");
    let rhs = req.prod_items.iter().map(|p| if p.coeff > 1.0 { format!("{} {}", p.coeff, p.title) } else { p.title.clone() }).collect::<Vec<_>>().join(" + ");
    let cat_str = if !req.cat_items.is_empty() {
        format!(" —[{}]→ ", req.cat_items.iter().map(|c| c.title.as_str()).collect::<Vec<_>>().join(", "))
    } else {
        " → ".to_string()
    };
    let equation_text = if !rhs.is_empty() { format!("{lhs}{cat_str}{rhs}") } else { lhs };
    let reaction_title = req
        .deduction_title
        .clone()
        .filter(|s| !s.is_empty())
        .or_else(|| if !req.step_label.is_empty() { Some(req.step_label.clone()) } else { None })
        .unwrap_or_else(|| equation_text.clone());

    let mut phenomena_bullets = vec![
        format!("颜色演化：{}{}", initial_color.label, if initial_color.hex != final_color.hex { format!(" → {}", final_color.label) } else { "（无显著变色）".into() }),
        if let Some(ref g) = gas_evolution {
            format!("气体逸出：{} ({}↑)，终点累计约 {final_gas_ml} mL", g.name, g.formula)
        } else {
            "气体逸出：无明显气体生成".into()
        },
        if let Some(ref pr) = precipitate {
            format!("沉淀生成：{}（{}）", pr.name, pr.note)
        } else {
            "沉淀生成：无明显沉淀析出".into()
        },
    ];
    if let Some(ref p) = photon_info {
        phenomena_bullets.push(format!("光化学辐照：{} nm ({}，E = {} eV)", p.wavelength_nm, p.band_label, p.photon_energy_ev));
    }
    if let Some(ref hn) = heterogeneous_note {
        phenomena_bullets.push(hn.clone());
    }
    phenomena_bullets.push(format!("动力学半衰期：t½ ≈ {half_life_label}（总模拟窗口 {}）", format_macro_time(total_duration_sec)));

    let mut eln_lines = vec![
        "# 宏观实验记录单（Carbene）".to_string(),
        format!("- **反应**：{reaction_title}"),
        format!("- **方程式**：{equation_text}"),
        format!("- **条件**：{} · {target_temp_c} °C · {pressure_bar} bar · 规模 {scale_mmol} mmol", req.solvent_name),
        format!("- **热力学/动力学**：ΔG ≈ {delta_g_kj_mol} kJ/mol · ΔG‡ ≈ {:.0} kJ/mol · t½ ≈ {half_life_label}", base_barrier_kj.round()),
        String::new(),
        "## 宏观现象预测".to_string(),
    ];
    for b in &phenomena_bullets {
        eln_lines.push(format!("- {b}"));
    }
    eln_lines.push(String::new());
    eln_lines.push("## 后处理步骤".to_string());
    for w in &workup_steps {
        eln_lines.push(format!("{}. **{}**：{}", w.step, w.title, w.detail));
    }

    let final_solvent_name = if req.solvent_key == "neat" {
        if is_solid_state {
            "无溶剂（固相/干法）"
        } else if has_gas_r {
            if has_liquid_p { "无溶剂（气相/本体液化）" } else { "无溶剂（气相/鼓泡）" }
        } else {
            "无溶剂（液相本体）"
        }
        .to_string()
    } else {
        req.solvent_name.clone()
    };

    MacroProcessSnapshot {
        reaction_title,
        equation_text,
        is_solid_state,
        is_aqueous,
        below_threshold_warning,
        solvent_conflict_warning,
        heterogeneous_note,
        photon_info,
        recommended_apparatus,
        apparatus_options,
        active_apparatus,
        addition_order: req.addition_order.clone(),
        solvent_name: final_solvent_name,
        solvent_bp_c: req.solvent_bp_c,
        target_temp_c,
        pressure_bar,
        scale_mmol,
        delta_g_kj_mol: Some(delta_g_kj_mol),
        delta_g_dagger_kj_mol: round1(base_barrier_kj),
        half_life_sec,
        half_life_label,
        total_duration_sec,
        time_unit,
        eq_conversion_pct,
        initial_color,
        final_color,
        gas_evolution,
        precipitate,
        species,
        timeline,
        event_log,
        phenomena_bullets,
        hazard_warnings,
        workup_steps,
        eln_markdown: eln_lines.join("\n"),
    }
}
