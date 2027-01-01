//! Pure-Rust deterministic Stage 2 verification & scoring engine (`stage2_scorer.rs`).
//!
//! Single source of truth for deterministic validation, atom/charge checks, Ksp ΔG
//! parsing, solvent mapping, SMILES hard screening, confidence calibration, canonical
//! multiset deduplication, proton-transfer rewrite detection, GEM equation formatting,
//! and unchanged-reactant auditing in `src/kernel/stage2Verification.ts`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};

use crate::descriptors::compute_summary;
use crate::elements::element_by_num;
use crate::graph::ChemGraph;
use crate::smiles::{parse_smiles, to_canonical_smiles};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AtomBalanceCheckCore {
    pub balanced: bool,
    pub diff_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CandidateExcessAtomsCore {
    pub has_excess: bool,
    pub excess_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KspDeltaGResultCore {
    pub is_precipitation: bool,
    pub delta_g_kj_mol: Option<f64>,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmilesHardCheckCore {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalibrateConfidenceRequest {
    pub raw_score: f64,
    pub atom_conserved: bool,
    pub suspicious_byproduct: bool,
    pub delta_g_kj_mol: Option<f64>,
    pub is_rule_match: bool,
    pub mode: String, // "verify" | "fallback_predict"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CondensedDrivingRequest {
    pub reactants: Vec<ChemGraph>,
    pub products: Vec<ChemGraph>,
    pub solvent: String,
    #[serde(default)]
    pub extra_product_formulas: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CondensedDrivingResultCore {
    pub delta_g_medium_kj_mol: f64,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnchangedReactantAuditRequest {
    pub reactant_ids: Vec<String>,
    pub reactant_titles: Vec<String>,
    pub reactant_smiles: Vec<String>,
    /// Optional catalyst display label for each reactant (resolved from data registry).
    pub catalyst_labels: Vec<Option<String>>,
    pub candidate_smiles: String,
    pub delta_g_kj_mol: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnchangedReactantAuditCore {
    pub accepted: bool,
    pub unchanged_node_ids: Vec<String>,
    pub catalyst_node_ids: Vec<String>,
    pub changed_node_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub net_product_smiles: Option<String>,
    pub reason: String,
}

fn count_elements_f64(graphs: &[ChemGraph], coeffs: Option<&[f64]>) -> BTreeMap<u8, f64> {
    let mut counts: BTreeMap<u8, f64> = BTreeMap::new();
    for (idx, g) in graphs.iter().enumerate() {
        let c = coeffs.and_then(|v| v.get(idx)).copied().unwrap_or(1.0);
        for a in &g.atoms {
            *counts.entry(a.atomic_num).or_insert(0.0) += c;
            if a.implicit_h > 0 {
                *counts.entry(1).or_insert(0.0) += a.implicit_h as f64 * c;
            }
        }
    }
    counts
}

fn fmt_num(v: f64) -> String {
    if (v - v.round()).abs() < 1e-6 {
        format!("{}", v.round() as i64)
    } else {
        format!("{v}")
    }
}

pub fn check_reaction_atom_balance_core(
    reactants: &[ChemGraph],
    products: &[ChemGraph],
    r_coeffs: Option<&[f64]>,
    p_coeffs: Option<&[f64]>,
) -> AtomBalanceCheckCore {
    let rc = count_elements_f64(reactants, r_coeffs);
    let pc = count_elements_f64(products, p_coeffs);
    let all_z: BTreeSet<u8> = rc.keys().chain(pc.keys()).copied().collect();
    let mut diffs: Vec<String> = Vec::new();
    for z in all_z {
        let r = rc.get(&z).copied().unwrap_or(0.0);
        let p = pc.get(&z).copied().unwrap_or(0.0);
        if (r - p).abs() > 1e-9 {
            let sym = element_by_num(z).symbol;
            diffs.push(format!("{sym}: 左{}/右{}", fmt_num(r), fmt_num(p)));
        }
    }
    let r_charge: f64 = reactants
        .iter()
        .enumerate()
        .map(|(i, g)| {
            let c = r_coeffs.and_then(|v| v.get(i)).copied().unwrap_or(1.0);
            g.atoms.iter().map(|a| a.formal_charge as f64).sum::<f64>() * c
        })
        .sum();
    let p_charge: f64 = products
        .iter()
        .enumerate()
        .map(|(i, g)| {
            let c = p_coeffs.and_then(|v| v.get(i)).copied().unwrap_or(1.0);
            g.atoms.iter().map(|a| a.formal_charge as f64).sum::<f64>() * c
        })
        .sum();
    if (r_charge - p_charge).abs() > 1e-6 {
        diffs.push(format!("电荷: 左{}/右{}", fmt_num(r_charge), fmt_num(p_charge)));
    }
    AtomBalanceCheckCore {
        balanced: diffs.is_empty(),
        diff_text: diffs.join(", "),
    }
}

pub fn check_candidate_excess_atoms_core(
    reactants: &[ChemGraph],
    candidate: &ChemGraph,
    r_coeffs: Option<&[f64]>,
    assume_all_excess: bool,
) -> CandidateExcessAtomsCore {
    let rc = count_elements_f64(reactants, r_coeffs);
    let pc = count_elements_f64(std::slice::from_ref(candidate), Some(&[1.0]));
    let mut excesses: Vec<String> = Vec::new();
    let r_c = rc.get(&6).copied().unwrap_or(0.0);
    let p_c = pc.get(&6).copied().unwrap_or(0.0);
    let carbon_bearing_reactants = reactants
        .iter()
        .filter(|g| g.atoms.iter().any(|a| a.atomic_num == 6))
        .count();
    for (&z, &p_val) in &pc {
        let r_val = rc.get(&z).copied().unwrap_or(0.0);
        let sym = element_by_num(z).symbol;
        if r_val == 0.0 && p_val > 0.0 {
            excesses.push(format!("{sym}: 反应物无/产物{}", fmt_num(p_val)));
        } else if !assume_all_excess && p_val > r_val {
            excesses.push(format!("{sym}: 反应物{}/产物{}", fmt_num(r_val), fmt_num(p_val)));
        } else if assume_all_excess && z != 1 && p_val > r_val {
            if p_val > r_val * 2.0
                || (z != 6 && p_c <= r_c)
                || (carbon_bearing_reactants == 1 && r_c > 0.0 && p_c > r_c && p_c < r_c * 2.0)
            {
                excesses.push(format!(
                    "{sym}: 反应物{}/产物{}（骨架未增长或非整倍增碳，疑为 AI 幻觉）",
                    fmt_num(r_val),
                    fmt_num(p_val)
                ));
            }
        }
    }
    if !excesses.is_empty() {
        for (&z, &r_val) in &rc {
            if z == 1 || z == 6 {
                continue;
            }
            let p_val = pc.get(&z).copied().unwrap_or(0.0);
            if r_val > 0.0 && p_val == 0.0 {
                excesses.push(format!(
                    "{}: 反应物{}/产物0",
                    element_by_num(z).symbol,
                    fmt_num(r_val)
                ));
            }
        }
    }
    CandidateExcessAtomsCore {
        has_excess: !excesses.is_empty(),
        excess_text: excesses.join(", "),
    }
}

pub fn parse_ksp_precipitation_delta_g_core(text: &str, temp_k: f64) -> KspDeltaGResultCore {
    let is_ppt = text.contains("沉淀") || text.contains("Ksp");
    if !is_ppt {
        return KspDeltaGResultCore {
            is_precipitation: false,
            delta_g_kj_mol: None,
            label: String::new(),
        };
    }
    let norm: String = text
        .chars()
        .map(|ch| match ch {
            '⁰' => '0',
            '¹' => '1',
            '²' => '2',
            '³' => '3',
            '⁴' => '4',
            '⁵' => '5',
            '⁶' => '6',
            '⁷' => '7',
            '⁸' => '8',
            '⁹' => '9',
            '⁻' => '-',
            _ => ch,
        })
        .collect();
    let lower = norm.to_ascii_lowercase();
    if let Some(pos) = lower.find("ksp") {
        let slice = lower[pos + 3..].trim_start_matches([' ', '=']);
        let bytes = slice.as_bytes();
        let mut i = 0usize;
        while i < bytes.len() && (bytes[i].is_ascii_digit() || bytes[i] == b'.') {
            i += 1;
        }
        if i > 0 {
            if let Ok(mantissa) = slice[..i].parse::<f64>() {
                let tail = slice[i..].trim_start();
                let exp_str: Option<String> = if let Some(rest) = tail.strip_prefix('e') {
                    Some(rest.trim_start().to_string())
                } else if let Some(rest) = tail.strip_prefix('×').or_else(|| tail.strip_prefix('x')).or_else(|| tail.strip_prefix('*')) {
                    rest.trim_start().strip_prefix("10").map(|s| s.trim_start_matches('^').to_string())
                } else {
                    None
                };
                if let Some(es) = exp_str.as_deref() {
                    let mut j = 0usize;
                    let eb = es.as_bytes();
                    if j < eb.len() && eb[j] == b'-' {
                        j += 1;
                    }
                    let dstart = j;
                    while j < eb.len() && eb[j].is_ascii_digit() {
                        j += 1;
                    }
                    if j > dstart {
                        if let Ok(exp) = es[..j].parse::<i32>() {
                            let ksp = mantissa * 10.0_f64.powi(exp);
                            if ksp > 0.0 && ksp.is_finite() {
                                let dg = ((8.31446 * temp_k * ksp.ln() / 1000.0) * 10.0).round() / 10.0;
                                return KspDeltaGResultCore {
                                    is_precipitation: true,
                                    delta_g_kj_mol: Some(dg),
                                    label: format!("{mantissa}×10^{exp}"),
                                };
                            }
                        }
                    }
                }
            }
        }
    }
    KspDeltaGResultCore {
        is_precipitation: true,
        delta_g_kj_mol: None,
        label: String::new(),
    }
}

pub fn map_sandbox_solvent_to_alpb_core(solvent: &str) -> Option<String> {
    let s = solvent.trim().to_ascii_lowercase();
    let out = match s.as_str() {
        "water" | "aqueous" => "water",
        "anhydrous_thf" | "thf" => "thf",
        "protic_alcohol" | "ethanol" | "etoh" => "ethanol",
        "methanol" | "meoh" => "methanol",
        "dmso" => "dmso",
        "dmf" => "dmf",
        "acetonitrile" | "mecn" => "acetonitrile",
        "dcm" | "ch2cl2" => "ch2cl2",
        "toluene" => "toluene",
        "acetone" => "acetone",
        _ => return None,
    };
    Some(out.to_string())
}

pub fn solvent_to_reagent_smiles_core(solvent: &str) -> String {
    match solvent {
        "water" => "O",
        "protic_alcohol" => "CCO",
        "liquid_nh3" => "N",
        "ccl4" => "ClC(Cl)(Cl)Cl",
        "dcm" => "ClCCl",
        "toluene" => "Cc1ccccc1",
        "acetonitrile" => "CC#N",
        "dmso" => "CS(=O)C",
        "dmf" => "CN(C)C=O",
        "anhydrous_thf" => "C1CCOC1",
        _ => "",
    }
    .to_string()
}

pub fn clamp_confidence_score_core(score: f64) -> f64 {
    if !score.is_finite() {
        return 0.0;
    }
    (score.clamp(0.0, 0.999) * 1000.0).round() / 1000.0
}

pub fn has_invalid_bare_metal_fragment_core(graphs: &[ChemGraph]) -> bool {
    for g in graphs {
        for a in &g.atoms {
            if a.formal_charge != 0 {
                continue;
            }
            let min_val: u32 = match a.atomic_num {
                5 | 13 => 3,
                12 | 30 => 2,
                _ => 0,
            };
            if min_val == 0 {
                continue;
            }
            let bond_sum: u32 = g
                .bonds
                .iter()
                .filter(|b| b.from == a.id || b.to == a.id)
                .map(|b| (b.order.max(1)) as u32)
                .sum();
            if bond_sum + (a.implicit_h as u32) < min_val {
                return true;
            }
        }
    }
    false
}

pub fn is_multi_salt_metal_coordination_system_core(
    reactants: &[ChemGraph],
    products: &[ChemGraph],
    funnel_stage: &str,
    stage1_reaction_class: &str,
) -> bool {
    if stage1_reaction_class == "hydride_quench" {
        return true;
    }
    if funnel_stage != "Stage 2A" || stage1_reaction_class == "acid_base" {
        return false;
    }
    let metal_species = reactants
        .iter()
        .filter(|g| {
            g.atoms
                .iter()
                .any(|a| matches!(a.atomic_num, 3 | 11 | 12 | 13 | 19 | 20 | 26 | 29 | 30))
        })
        .count();
    let has_metal_salt = reactants
        .iter()
        .chain(products.iter())
        .any(|g| g.atoms.iter().any(|a| matches!(a.atomic_num, 3 | 11 | 13 | 19)));
    let has_h2 = products.iter().any(|g| compute_summary(g).formula == "H2");
    (has_metal_salt && has_h2) || (products.len() >= 2 && metal_species >= 2)
}

fn contains_illegal_metal_multiple_bond(s: &str) -> bool {
    let sl = s.to_ascii_lowercase();
    if sl.contains("b=o") || sl.contains("o=b") {
        return true;
    }
    let metals = ["al", "mg", "li", "na", "k", "ca", "ba", "zn"];
    let bytes = sl.as_bytes();
    for m in metals {
        let mb = m.as_bytes();
        let mut idx = 0usize;
        while let Some(pos) = sl[idx..].find(m) {
            let start = idx + pos;
            let end = start + mb.len();
            // Ensure not part of a longer element symbol (e.g. 'k' inside nothing, 'na' ok, 'al' ok)
            let prev_ok = start == 0 || !bytes[start - 1].is_ascii_alphabetic();
            let after_end_ws = sl[end..].trim_start();
            let next_ch = after_end_ws.as_bytes().first().copied();
            if prev_ok && matches!(next_ch, Some(b'=') | Some(b'#')) {
                return true;
            }
            if start > 0 && matches!(bytes[start - 1], b'=' | b'#') {
                let next_ok = end == bytes.len() || !bytes[end].is_ascii_alphabetic();
                if next_ok {
                    return true;
                }
            }
            // Bracket form like [AlH]=O or =[Al]
            if prev_ok && start > 0 && bytes[start - 1] == b'[' {
                if let Some(close) = sl[end..].find(']') {
                    let after_br = sl[end + close + 1..].as_bytes().first().copied();
                    if matches!(after_br, Some(b'=') | Some(b'#')) {
                        return true;
                    }
                }
                if start >= 2 && matches!(bytes[start - 2], b'=' | b'#') {
                    return true;
                }
            }
            idx = end;
        }
    }
    false
}

fn contains_strained_all_hetero_3ring(s: &str) -> bool {
    for part in s.split('.') {
        let mut tokens: Vec<char> = Vec::new();
        let chars: Vec<char> = part.chars().collect();
        let mut i = 0usize;
        let mut has_ring1 = false;
        while i < chars.len() {
            if chars[i] == '[' {
                let start = i + 1;
                while i < chars.len() && chars[i] != ']' {
                    i += 1;
                }
                let inner: String = chars[start..i].iter().collect();
                let first_alpha = inner.chars().find(|c| c.is_ascii_alphabetic());
                if let Some(ch) = first_alpha {
                    tokens.push(ch.to_ascii_uppercase());
                }
                if i < chars.len() {
                    i += 1;
                }
                continue;
            }
            if chars[i] == '1' {
                has_ring1 = true;
            } else if chars[i].is_ascii_alphabetic() {
                tokens.push(chars[i].to_ascii_uppercase());
            }
            i += 1;
        }
        if has_ring1
            && tokens.len() == 3
            && tokens.iter().all(|c| matches!(c, 'N' | 'O' | 'S'))
            && part.matches('1').count() == 2
        {
            return true;
        }
    }
    false
}

pub fn validate_ml_candidate_smiles_hard_core(smiles: &str) -> SmilesHardCheckCore {
    let s = smiles.trim();
    if s.is_empty() {
        return SmilesHardCheckCore {
            ok: false,
            reason: Some("空 SMILES 字符串".into()),
        };
    }
    let mut paren = 0i32;
    let mut bracket = 0i32;
    for ch in s.chars() {
        match ch {
            '(' => paren += 1,
            ')' => {
                paren -= 1;
                if paren < 0 {
                    return SmilesHardCheckCore {
                        ok: false,
                        reason: Some("括号未正确配对（截断串）".into()),
                    };
                }
            }
            '[' => bracket += 1,
            ']' => {
                bracket -= 1;
                if bracket < 0 {
                    return SmilesHardCheckCore {
                        ok: false,
                        reason: Some("方括号未正确配对".into()),
                    };
                }
            }
            _ => {}
        }
    }
    if paren != 0 || bracket != 0 {
        return SmilesHardCheckCore {
            ok: false,
            reason: Some("括号未闭合（典型 T5 截断幻觉）".into()),
        };
    }
    if contains_illegal_metal_multiple_bond(s) {
        return SmilesHardCheckCore {
            ok: false,
            reason: Some("含非法金属/硼双键或三键（如 Al=O / Mg=O / B=O）".into()),
        };
    }
    if s.contains("([Al])")
        || s.contains("([B])")
        || s.contains("[Al]=")
        || s.contains("[Al](")
        || s.contains("[B]=")
        || s.contains("[B](")
    {
        return SmilesHardCheckCore {
            ok: false,
            reason: Some("含未配位裸原子单价金属/硼碎片（如 C([Al])=O）".into()),
        };
    }
    if s.contains("=[OH+]") || s.contains("[O-])(=[OH+]") || s.contains("[OH+]=") {
        return SmilesHardCheckCore {
            ok: false,
            reason: Some("含羧基伪两性离子质子共振结构（C([O-])=[OH+]）".into()),
        };
    }
    if contains_strained_all_hetero_3ring(s) {
        return SmilesHardCheckCore {
            ok: false,
            reason: Some("含全杂原子高张力三元环（如 N1=N[N-]1 / O1OO1 幻觉结构）".into()),
        };
    }
    SmilesHardCheckCore { ok: true, reason: None }
}

pub fn calibrate_candidate_confidence_core(req: &CalibrateConfidenceRequest) -> f64 {
    let t = std::f64::consts::E;
    let raw = if req.raw_score.is_finite() { req.raw_score } else { 0.5 };
    let clamped = raw.clamp(0.01, 0.999);
    let logit = (clamped / (1.0 - clamped)).ln();
    let ml_prior = 1.0 / (1.0 + (-logit / t).exp());

    let conservation_score = if !req.atom_conserved {
        0.12
    } else if req.suspicious_byproduct {
        0.45
    } else {
        1.0
    };
    let thermo_score = match req.delta_g_kj_mol {
        None => 0.60,
        Some(dg) if dg <= -20.0 => 1.0,
        Some(dg) if dg <= 15.0 => 0.78,
        Some(dg) if dg <= 60.0 => 0.45,
        Some(_) => 0.15,
    };
    let rule_score = if req.is_rule_match {
        1.0
    } else if req.mode == "fallback_predict" {
        0.55
    } else {
        0.30
    };
    let combined =
        0.40 * ml_prior + 0.25 * conservation_score + 0.20 * thermo_score + 0.15 * rule_score;
    (combined.clamp(0.05, 0.96) * 1000.0).round() / 1000.0
}

fn canonicalize_smiles_component(smi: &str) -> String {
    let s = smi.trim();
    if s.is_empty() {
        return String::new();
    }
    match parse_smiles(s, "canon") {
        Ok(g) => {
            let c = to_canonical_smiles(&g);
            if c.is_empty() { s.to_string() } else { c }
        }
        Err(_) => s.to_string(),
    }
}

pub fn matches_rule_product_canonical_core(
    rule_main_smiles: &str,
    cand_smiles: &str,
    all_rule_product_smiles: &[String],
) -> bool {
    let split_canon = |s: &str| -> Vec<String> {
        let mut parts: Vec<String> = s
            .split('.')
            .map(canonicalize_smiles_component)
            .filter(|p| !p.is_empty())
            .collect();
        parts.sort();
        parts
    };
    let c_parts = split_canon(cand_smiles);
    if c_parts.is_empty() {
        return false;
    }
    let r_main = split_canon(rule_main_smiles);
    if r_main.is_empty() {
        return false;
    }
    if c_parts == r_main {
        return true;
    }
    if !all_rule_product_smiles.is_empty() {
        let mut r_all: Vec<String> = all_rule_product_smiles
            .iter()
            .flat_map(|s| s.split('.'))
            .map(canonicalize_smiles_component)
            .filter(|p| !p.is_empty())
            .collect();
        r_all.sort();
        if c_parts == r_all {
            return true;
        }
        let r_set: BTreeSet<&str> = r_all.iter().map(String::as_str).collect();
        if r_main.len() == 1
            && c_parts.contains(&r_main[0])
            && c_parts.iter().all(|p| r_set.contains(p.as_str()))
        {
            return true;
        }
    }
    false
}

pub fn compute_condensed_phase_driving_correction_core(
    req: &CondensedDrivingRequest,
) -> Option<CondensedDrivingResultCore> {
    if req.solvent == "water" {
        return None;
    }
    let r_forms: BTreeSet<String> = req
        .reactants
        .iter()
        .map(|g| compute_summary(g).formula)
        .collect();
    let mut p_forms: BTreeSet<String> = req
        .products
        .iter()
        .map(|g| compute_summary(g).formula)
        .collect();
    for f in &req.extra_product_formulas {
        p_forms.insert(f.clone());
    }
    if !p_forms.contains("H2O") && !p_forms.contains("OH2") {
        return None;
    }
    if r_forms.contains("H2O4S") || r_forms.contains("H2SO4") {
        return Some(CondensedDrivingResultCore {
            delta_g_medium_kj_mol: -72.0,
            reason: "浓硫酸介质质子化脱水耦合（H₂O + H₂SO₄ → H₃O⁺ + HSO₄⁻）与极性溶剂化效应".into(),
        });
    }
    if r_forms.contains("O3S")
        || r_forms.contains("H2O7S2")
        || r_forms.contains("Cl3OP")
        || r_forms.contains("O5P2")
        || r_forms.contains("O10P4")
    {
        return Some(CondensedDrivingResultCore {
            delta_g_medium_kj_mol: -65.0,
            reason: "强脱水试剂介质溶剂化与水合驱动耦合".into(),
        });
    }
    None
}

pub fn build_canonical_multiset_key_core(
    main_smiles: &str,
    byproduct_smiles: &[(String, i32)],
) -> String {
    let mut parts: Vec<String> = Vec::new();
    for seg in main_smiles.split('.') {
        let c = canonicalize_smiles_component(seg);
        if !c.is_empty() {
            parts.push(c);
        }
    }
    for (smi, coeff) in byproduct_smiles {
        let cnt = (*coeff).max(1) as usize;
        let c = canonicalize_smiles_component(smi);
        if !c.is_empty() {
            for _ in 0..cnt {
                parts.push(c.clone());
            }
        }
    }
    parts.sort();
    parts.join("||")
}

pub fn is_organic_carbon_graph_core(g: &ChemGraph) -> bool {
    let carbons: Vec<_> = g.atoms.iter().filter(|a| a.atomic_num == 6).collect();
    if carbons.is_empty() {
        return false;
    }
    if carbons.len() >= 2 {
        return true;
    }
    let c_atom = carbons[0];
    let amap: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let nbs: Vec<(u8, u8)> = g
        .bonds
        .iter()
        .filter(|b| b.from == c_atom.id || b.to == c_atom.id)
        .filter_map(|b| {
            let other = if b.from == c_atom.id { b.to } else { b.from };
            amap.get(&other).map(|&z| (b.order, z))
        })
        .collect();
    if nbs.iter().any(|&(ord, z)| ord >= 3 && z == 7) {
        return false;
    }
    let only_o_or_s = !nbs.is_empty() && nbs.iter().all(|&(_, z)| z == 8 || z == 16);
    let has_h = c_atom.implicit_h > 0 || nbs.iter().any(|&(_, z)| z == 1);
    if only_o_or_s && !has_h {
        return false;
    }
    true
}

pub fn classify_simple_role_core(g: &ChemGraph) -> &'static str {
    let az: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let has_active_polar = g.atoms.iter().any(|a| {
        a.formal_charge != 0
            || a.radical_electrons > 0
            || (matches!(a.atomic_num, 7 | 8 | 16) && a.implicit_h > 0)
            || !matches!(a.atomic_num, 1 | 6 | 8 | 9 | 17 | 35 | 53)
    });
    let heavy_cnt = g.atoms.iter().filter(|a| a.atomic_num > 1).count();
    let has_any_hal = g.atoms.iter().any(|a| matches!(a.atomic_num, 17 | 35 | 53));
    let has_unhindered_mono_hal = has_any_hal
        && g.atoms.iter().any(|a| {
            a.atomic_num == 6
                && g.bonds
                    .iter()
                    .filter(|b| {
                        b.order == 1
                            && ((b.from == a.id
                                && az.get(&b.to).copied().map(|z| matches!(z, 17 | 35 | 53)).unwrap_or(false))
                                || (b.to == a.id
                                    && az.get(&b.from).copied().map(|z| matches!(z, 17 | 35 | 53)).unwrap_or(false)))
                    })
                    .count()
                    == 1
        });
    let has_3ring = g.bonds.iter().any(|b| {
        g.atoms.iter().any(|w| {
            w.id != b.from
                && w.id != b.to
                && g.bonds.iter().any(|e| (e.from == b.from && e.to == w.id) || (e.to == b.from && e.from == w.id))
                && g.bonds.iter().any(|e| (e.from == b.to && e.to == w.id) || (e.to == b.to && e.from == w.id))
        })
    });
    let has_non_arom_dbl = g.bonds.iter().any(|b| b.order >= 2)
        && !crate::graph_rxn::helpers::aromatic_atom_id_set(g).len().ge(&6);
    if !has_active_polar && !has_non_arom_dbl && !has_unhindered_mono_hal && !has_3ring && heavy_cnt >= 3 && heavy_cnt <= 10 {
        return "inert_solvent";
    }
    if g.atoms.iter().any(|a| {
        a.formal_charge < 0 || matches!(a.atomic_num, 3 | 5 | 11 | 13 | 19)
    }) {
        return "active_nucleophile_or_reductant";
    }
    if g.atoms
        .iter()
        .any(|a| matches!(a.atomic_num, 7 | 8 | 16) && a.implicit_h > 0)
    {
        return "active_nucleophile_or_reductant";
    }
    let has_so_cl = g.atoms.iter().any(|a| matches!(a.atomic_num, 15 | 16))
        && g.atoms.iter().any(|a| matches!(a.atomic_num, 17 | 35));
    let exo_co_cnt = g
        .bonds
        .iter()
        .filter(|b| {
            b.order >= 2
                && matches!(
                    (az.get(&b.from), az.get(&b.to)),
                    (Some(6), Some(8)) | (Some(8), Some(6))
                )
        })
        .count();
    let has_ewg = g.atoms.iter().any(|a| matches!(a.atomic_num, 7 | 9 | 17));
    if has_so_cl || (exo_co_cnt >= 2 && has_ewg) {
        return "electrophile_oxidant";
    }
    "general"
}

fn heavy_skeleton_and_h(g: &ChemGraph) -> (String, i32) {
    let mut counts: BTreeMap<u8, i32> = BTreeMap::new();
    let mut h_count = 0i32;
    for a in &g.atoms {
        if a.atomic_num == 1 {
            h_count += 1;
            continue;
        }
        h_count += a.implicit_h as i32;
        if matches!(a.atomic_num, 3 | 11 | 19 | 37 | 55) {
            continue;
        }
        *counts.entry(a.atomic_num).or_insert(0) += 1;
    }
    let skel = counts
        .into_iter()
        .map(|(z, c)| format!("{z}:{c}"))
        .collect::<Vec<_>>()
        .join(",");
    (skel, h_count)
}

pub fn is_proton_transfer_graph_rewrite_core(
    reactants: &[ChemGraph],
    products: &[ChemGraph],
) -> bool {
    if reactants.len() < 2 || products.len() < 2 {
        return false;
    }
    let mut r_map: HashMap<String, Vec<i32>> = HashMap::new();
    let mut p_map: HashMap<String, Vec<i32>> = HashMap::new();
    for g in reactants {
        let (skel, h) = heavy_skeleton_and_h(g);
        if !skel.is_empty() {
            r_map.entry(skel).or_default().push(h);
        }
    }
    for g in products {
        let (skel, h) = heavy_skeleton_and_h(g);
        if !skel.is_empty() {
            p_map.entry(skel).or_default().push(h);
        }
    }
    if r_map.is_empty() || r_map.len() != p_map.len() {
        return false;
    }
    let mut total_delta_h = 0i32;
    let mut has_loss = false;
    let mut has_gain = false;
    for (skel, mut r_hs) in r_map {
        let Some(mut p_hs) = p_map.remove(&skel) else {
            return false;
        };
        if p_hs.len() != r_hs.len() {
            return false;
        }
        r_hs.sort();
        p_hs.sort();
        for i in 0..r_hs.len() {
            let d = p_hs[i] - r_hs[i];
            total_delta_h += d;
            if d < 0 {
                has_loss = true;
            }
            if d > 0 {
                has_gain = true;
            }
        }
    }
    total_delta_h == 0 && has_loss && has_gain
}

fn gcd_i64(mut a: i64, mut b: i64) -> i64 {
    a = a.abs();
    b = b.abs();
    while b != 0 {
        let t = a % b;
        a = b;
        b = t;
    }
    a.max(1)
}

fn to_subscript(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '0' => '₀',
            '1' => '₁',
            '2' => '₂',
            '3' => '₃',
            '4' => '₄',
            '5' => '₅',
            '6' => '₆',
            '7' => '₇',
            '8' => '₈',
            '9' => '₉',
            _ => c,
        })
        .collect()
}

pub fn format_gem_equation_integer_core(raw_eq: &str) -> String {
    if !raw_eq.contains("->") {
        return raw_eq.to_string();
    }
    let mut sides = raw_eq.split("->");
    let (Some(lhs_raw), Some(rhs_raw)) = (sides.next(), sides.next()) else {
        return raw_eq.to_string();
    };
    let lhs_raw = lhs_raw.trim();
    let rhs_raw = rhs_raw.trim();
    if lhs_raw.is_empty() || rhs_raw.is_empty() {
        return raw_eq.to_string();
    }
    let parse_side = |side: &str| -> Vec<(f64, String)> {
        side.split(" + ")
            .map(|tok| {
                let t = tok.trim();
                let mut sp = t.splitn(2, ' ');
                let first = sp.next().unwrap_or("");
                let rest = sp.next();
                let (coeff, body) = match (first.parse::<f64>(), rest) {
                    (Ok(c), Some(b)) if c.is_finite() && c > 0.0 => (c, b.trim()),
                    _ => (1.0, t),
                };
                let (raw_f, phase_tag) = if body.ends_with(')') {
                    if let Some(op) = body.rfind('(') {
                        let p = &body[op..];
                        if p.chars().skip(1).take(p.len().saturating_sub(2)).all(|c| matches!(c, 's' | 'g' | 'l' | 'a' | 'q' | 'S' | 'G' | 'L' | 'A' | 'Q')) {
                            (&body[..op], p)
                        } else {
                            (body, "")
                        }
                    } else {
                        (body, "")
                    }
                } else {
                    (body, "")
                };
                let nice_f = if raw_f == "Fe2O12S3" {
                    "Fe₂(SO₄)₃".to_string()
                } else {
                    let mut out = String::new();
                    let mut prev_letter = false;
                    for ch in raw_f.chars() {
                        if ch.is_ascii_digit() && prev_letter {
                            out.push_str(&to_subscript(&ch.to_string()));
                        } else {
                            out.push(ch);
                            prev_letter = ch.is_ascii_alphabetic() || ch == ')' || ch == ']';
                        }
                    }
                    out
                };
                (coeff, format!("{nice_f}{phase_tag}"))
            })
            .collect()
    };
    let lhs = parse_side(lhs_raw);
    let rhs = parse_side(rhs_raw);
    let all_coeffs: Vec<f64> = lhs.iter().chain(rhs.iter()).map(|x| x.0).collect();
    let mut mult = 1i64;
    for k in 1..=24 {
        let kf = k as f64;
        if all_coeffs.iter().all(|&c| (c * kf - (c * kf).round()).abs() < 0.03) {
            mult = k;
            break;
        }
    }
    let scaled: Vec<i64> = all_coeffs.iter().map(|&c| ((c * mult as f64).round() as i64).max(1)).collect();
    let mut g = scaled.first().copied().unwrap_or(1);
    for &v in &scaled[1..] {
        g = gcd_i64(g, v);
    }
    let fmt_term = |(c, f): &(f64, String)| -> String {
        let n = ((c * mult as f64).round() as i64 / g).max(1);
        if n > 1 { format!("{n} {f}") } else { f.clone() }
    };
    format!(
        "{} → {}",
        lhs.iter().map(fmt_term).collect::<Vec<_>>().join(" + "),
        rhs.iter().map(fmt_term).collect::<Vec<_>>().join(" + ")
    )
}

fn is_spectator_counterion_smiles(s: &str) -> bool {
    matches!(
        s,
        "[Na+]" | "[K+]" | "[Li+]" | "[Cs+]" | "[Rb+]" | "[Mg+2]" | "[Mg++]" | "[Ca+2]" | "[Ca++]" | "[Ba+2]" | "[Ba++]" | "[NH4+]"
    )
}

fn split_non_spectator_fragments(smiles: &str) -> Vec<String> {
    smiles
        .split('.')
        .map(canonicalize_smiles_component)
        .filter(|p| !p.is_empty() && !is_spectator_counterion_smiles(p))
        .collect()
}

pub fn audit_unchanged_reactants_for_candidate_core(
    req: &UnchangedReactantAuditRequest,
) -> UnchangedReactantAuditCore {
    let n = req.reactant_ids.len();
    if n < 2 {
        return UnchangedReactantAuditCore {
            accepted: true,
            unchanged_node_ids: Vec::new(),
            catalyst_node_ids: Vec::new(),
            changed_node_ids: req.reactant_ids.clone(),
            net_product_smiles: None,
            reason: "单组分输入，跳过多组分未变化拦截".into(),
        };
    }
    let cand_frags = split_non_spectator_fragments(&req.candidate_smiles);
    let mut cand_counts: HashMap<String, usize> = HashMap::new();
    for f in &cand_frags {
        *cand_counts.entry(f.clone()).or_insert(0) += 1;
    }

    let mut unchanged: Vec<(usize, Vec<String>, Option<String>)> = Vec::new();
    let mut changed_ids: Vec<String> = Vec::new();
    for i in 0..n {
        let smi = req.reactant_smiles.get(i).map(String::as_str).unwrap_or("");
        let active_frags = split_non_spectator_fragments(smi);
        if active_frags.is_empty() {
            changed_ids.push(req.reactant_ids[i].clone());
            continue;
        }
        let is_unchanged = active_frags
            .iter()
            .all(|f| cand_counts.get(f).copied().unwrap_or(0) > 0);
        if is_unchanged {
            let cat = req.catalyst_labels.get(i).cloned().unwrap_or(None);
            unchanged.push((i, active_frags, cat));
        } else {
            changed_ids.push(req.reactant_ids[i].clone());
        }
    }

    if unchanged.is_empty() {
        return UnchangedReactantAuditCore {
            accepted: true,
            unchanged_node_ids: Vec::new(),
            catalyst_node_ids: Vec::new(),
            changed_node_ids: changed_ids,
            net_product_smiles: None,
            reason: "全部反应物均参与化学变化".into(),
        };
    }
    if changed_ids.is_empty() {
        return UnchangedReactantAuditCore {
            accepted: false,
            unchanged_node_ids: unchanged.iter().map(|(i, _, _)| req.reactant_ids[*i].clone()).collect(),
            catalyst_node_ids: Vec::new(),
            changed_node_ids: Vec::new(),
            net_product_smiles: None,
            reason: "全部反应物均维持原状，判定为不反应".into(),
        };
    }
    let non_cat: Vec<String> = unchanged
        .iter()
        .filter(|(_, _, c)| c.is_none())
        .map(|(i, _, _)| req.reactant_titles.get(*i).cloned().unwrap_or_default())
        .collect();
    if !non_cat.is_empty() {
        return UnchangedReactantAuditCore {
            accepted: false,
            unchanged_node_ids: unchanged.iter().map(|(i, _, _)| req.reactant_ids[*i].clone()).collect(),
            catalyst_node_ids: Vec::new(),
            changed_node_ids: changed_ids,
            net_product_smiles: None,
            reason: format!("反应物「{}」维持原状且不属于催化剂，直接判定模型结论为不反应", non_cat.join("、")),
        };
    }
    let dg_ok = req.delta_g_kj_mol.map(|d| d < -5.0).unwrap_or(false);
    if !dg_ok {
        let cat_names = unchanged
            .iter()
            .map(|(i, _, _)| req.reactant_titles.get(*i).cloned().unwrap_or_default())
            .collect::<Vec<_>>()
            .join("、");
        let dg_desc = match req.delta_g_kj_mol {
            None => "缺少有效 ΔG".to_string(),
            Some(d) => format!("ΔG = {}{d} kJ/mol 未下降", if d > 0.0 { "+" } else { "" }),
        };
        return UnchangedReactantAuditCore {
            accepted: false,
            unchanged_node_ids: unchanged.iter().map(|(i, _, _)| req.reactant_ids[*i].clone()).collect(),
            catalyst_node_ids: Vec::new(),
            changed_node_ids: changed_ids,
            net_product_smiles: None,
            reason: format!("虽识别到催化剂「{cat_names}」，但反应后产物总自由能未下降（{dg_desc}），判定不反应"),
        };
    }
    let mut rem = cand_frags;
    for (_, frags, _) in &unchanged {
        for f in frags {
            if let Some(pos) = rem.iter().position(|x| x == f) {
                rem.remove(pos);
            }
        }
    }
    let cat_names = unchanged
        .iter()
        .map(|(i, _, c)| {
            c.clone()
                .unwrap_or_else(|| req.reactant_titles.get(*i).cloned().unwrap_or_default())
        })
        .collect::<Vec<_>>()
        .join("、");
    UnchangedReactantAuditCore {
        accepted: true,
        unchanged_node_ids: unchanged.iter().map(|(i, _, _)| req.reactant_ids[*i].clone()).collect(),
        catalyst_node_ids: unchanged.iter().map(|(i, _, _)| req.reactant_ids[*i].clone()).collect(),
        changed_node_ids: changed_ids,
        net_product_smiles: if rem.is_empty() { None } else { Some(rem.join(".")) },
        reason: format!("识别为催化反应（催化剂：{cat_names}；总自由能下降 ΔG ≈ {:?} kJ/mol < 0）", req.delta_g_kj_mol.unwrap_or(0.0)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hard_smiles_rejects_metal_double_and_bare_al() {
        assert!(!validate_ml_candidate_smiles_hard_core("CC(C)C[Al]=O").ok);
        assert!(!validate_ml_candidate_smiles_hard_core("[Li+].[O-]O.c1c(cccc1Cl)C([Al])=O").ok);
        assert!(!validate_ml_candidate_smiles_hard_core("C1=CC2C3C=CC(C3").ok);
        assert!(validate_ml_candidate_smiles_hard_core("CCO").ok);
    }

    #[test]
    fn test_calibrate_confidence_bounds() {
        let hi = calibrate_candidate_confidence_core(&CalibrateConfidenceRequest {
            raw_score: 0.99, atom_conserved: true, suspicious_byproduct: false,
            delta_g_kj_mol: Some(-45.0), is_rule_match: true, mode: "verify".into(),
        });
        let lo = calibrate_candidate_confidence_core(&CalibrateConfidenceRequest {
            raw_score: 0.95, atom_conserved: false, suspicious_byproduct: true,
            delta_g_kj_mol: Some(120.0), is_rule_match: false, mode: "verify".into(),
        });
        assert!(hi <= 0.96 && hi > 0.75);
        assert!(lo < hi && lo >= 0.05);
    }

    #[test]
    fn test_multiset_key_merges_dot_and_byproduct() {
        let k1 = build_canonical_multiset_key_core("Cc1ccc(S(=O)(=O)O)cc1.O", &[]);
        let k2 = build_canonical_multiset_key_core("Cc1ccc(S(=O)(=O)O)cc1", &[("O".into(), 1)]);
        assert_eq!(k1, k2);
    }

    #[test]
    fn test_ksp_parser() {
        let r = parse_ksp_precipitation_delta_g_core("AgCl↓ (白色沉淀) Ksp 1.8×10⁻¹⁰", 298.15);
        assert!(r.is_precipitation);
        assert!(r.delta_g_kj_mol.unwrap() < -50.0);
    }

    #[test]
    fn test_proton_transfer_rewrite() {
        let ha = parse_smiles("CC(=O)O", "ha").unwrap();
        let b = parse_smiles("CCN", "b").unwrap();
        let am = parse_smiles("CC(=O)[O-]", "am").unwrap();
        let bh = parse_smiles("CC[NH3+]", "bh").unwrap();
        assert!(is_proton_transfer_graph_rewrite_core(&[ha, b], &[am, bh]));
    }
}
