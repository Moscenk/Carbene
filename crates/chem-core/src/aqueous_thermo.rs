//! Pure-Rust aqueous thermodynamics dynamic derivation engine (`aqueous_thermo`).
//!
//! Single source of truth for `src/kernel/aqueousThermoEngine.ts`:
//! - Ion/species formula normalization (`SO₄²⁻` -> `SO4-2`, `Fe3+` -> `Fe+3`)
//! - Formula + charge parser and Hill key converter
//! - Automatic H2O / H+ / e- half-reaction balancer & E° / Nernst E(pH, T) calculator
//! - Solubility product Ksp / pKsp derivation
//!
//! Zero `.unwrap()` in production paths.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

const FARADAY_KJ_V_MOL: f64 = 96.485332;
const R_KJ_MOL_K: f64 = 8.314462618e-3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedFormulaCharge {
    pub elems: BTreeMap<String, i32>,
    pub charge: i32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeriveHalfRequest {
    pub ox_canonical: String,
    pub ox_dg298_kj: f64,
    pub ox_charge: i32,
    pub ox_elems: BTreeMap<String, i32>,
    pub red_canonical: String,
    pub red_dg298_kj: f64,
    pub red_charge: i32,
    pub red_elems: BTreeMap<String, i32>,
    pub h2o_dg298_kj: f64,
    pub ph: f64,
    pub temp_k: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedHalfReactionE0Core {
    pub ox_formula: String,
    pub red_formula: String,
    pub electrons: i32,
    pub h_plus_coeff: i32,
    pub h2o_coeff: i32,
    pub delta_g298_kj: f64,
    pub e0_volt: f64,
    pub e_at_ph_volt: f64,
    pub p_h: f64,
    pub temp_k: f64,
    pub equation_text: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedKspCore {
    pub delta_diss_g_kj: f64,
    pub p_ksp: f64,
    pub ksp: f64,
    pub solubility_class: String,
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

fn gcd_i32(a: i32, b: i32) -> i32 {
    let (mut x, mut y) = (a.abs(), b.abs());
    while y != 0 {
        let t = y;
        y = x % y;
        x = t;
    }
    x.max(1)
}

pub fn normalize_ion_lookup_key_core(raw: &str) -> String {
    let mut s = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if ch.is_whitespace() {
            continue;
        }
        let c = match ch {
            '₀' => '0', '₁' => '1', '₂' => '2', '₃' => '3', '₄' => '4',
            '₅' => '5', '₆' => '6', '₇' => '7', '₈' => '8', '₉' => '9',
            other => other,
        };
        s.push(c);
    }

    // Convert unicode superscript digits followed by superscript sign (e.g. ²⁻ -> -2)
    let chars: Vec<char> = s.chars().collect();
    let mut with_sup = String::with_capacity(s.len());
    let mut i = 0usize;
    let sup_digit = |c: char| -> Option<char> {
        match c {
            '⁰' => Some('0'), '¹' => Some('1'), '²' => Some('2'), '³' => Some('3'), '⁴' => Some('4'),
            '⁵' => Some('5'), '⁶' => Some('6'), '⁷' => Some('7'), '⁸' => Some('8'), '⁹' => Some('9'),
            _ => None,
        }
    };
    while i < chars.len() {
        if sup_digit(chars[i]).is_some() {
            let mut digits = String::new();
            let mut j = i;
            while j < chars.len() {
                if let Some(d) = sup_digit(chars[j]) {
                    digits.push(d);
                    j += 1;
                } else {
                    break;
                }
            }
            if j < chars.len() && (chars[j] == '⁺' || chars[j] == '⁻' || chars[j] == '−') {
                let sg = if chars[j] == '⁺' { '+' } else { '-' };
                with_sup.push(sg);
                if digits != "1" {
                    with_sup.push_str(&digits);
                }
                i = j + 1;
                continue;
            }
        }
        match chars[i] {
            '⁺' => with_sup.push('+'),
            '⁻' | '−' => with_sup.push('-'),
            other => with_sup.push(other),
        }
        i += 1;
    }

    // Handle caret charge notation (e.g. SO4^2- -> SO4-2)
    let caret = if let Some(pos) = with_sup.rfind('^') {
        let tail = &with_sup[pos + 1..];
        if let Some(last) = tail.chars().last() {
            if last == '+' || last == '-' {
                let digits = &tail[..tail.len() - last.len_utf8()];
                if digits.chars().all(|c| c.is_ascii_digit()) {
                    let mag = if digits.is_empty() || digits == "1" { "" } else { digits };
                    format!("{}{last}{mag}", &with_sup[..pos])
                } else {
                    with_sup
                }
            } else {
                with_sup
            }
        } else {
            with_sup
        }
    } else {
        with_sup
    };

    // Flip trailing digits+sign ONLY for monoatomic ions (Fe3+ -> Fe+3, S2- -> S-2)
    let cb = caret.as_bytes();
    if cb.len() >= 3 && (cb[cb.len() - 1] == b'+' || cb[cb.len() - 1] == b'-') {
        let sign = cb[cb.len() - 1] as char;
        let mut d_start = cb.len() - 1;
        while d_start > 0 && cb[d_start - 1].is_ascii_digit() {
            d_start -= 1;
        }
        if d_start < cb.len() - 1 {
            let elem = &caret[..d_start];
            let eb = elem.as_bytes();
            let is_mono = (eb.len() == 1 && eb[0].is_ascii_uppercase())
                || (eb.len() == 2 && eb[0].is_ascii_uppercase() && eb[1].is_ascii_lowercase());
            if is_mono {
                let digits = &caret[d_start..cb.len() - 1];
                let mag = if digits == "1" { "" } else { digits };
                return format!("{elem}{sign}{mag}");
            }
        }
    }

    if let Some(stripped) = caret.strip_suffix("+1") {
        return format!("{stripped}+");
    }
    if let Some(stripped) = caret.strip_suffix("-1") {
        return format!("{stripped}-");
    }
    caret
}

pub fn parse_formula_and_charge_core(raw: &str) -> Option<ParsedFormulaCharge> {
    let norm = normalize_ion_lookup_key_core(raw);
    if norm.is_empty() {
        return None;
    }
    let mut charge = 0i32;
    let mut body = norm.as_str();
    if let Some(sign_pos) = norm.rfind(['+', '-']) {
        let tail = &norm[sign_pos + 1..];
        if sign_pos > 0 && tail.chars().all(|c| c.is_ascii_digit()) {
            let sign = if norm.as_bytes()[sign_pos] == b'+' { 1 } else { -1 };
            let mag = if tail.is_empty() { 1 } else { tail.parse::<i32>().ok()? };
            charge = sign * mag;
            body = &norm[..sign_pos];
        }
    }

    let bytes = body.as_bytes();
    let mut stack: Vec<BTreeMap<String, i32>> = vec![BTreeMap::new()];
    let mut i = 0usize;
    while i < bytes.len() {
        let ch = bytes[i];
        if ch == b'(' {
            stack.push(BTreeMap::new());
            i += 1;
        } else if ch == b')' {
            i += 1;
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            let mult = if i > start { body[start..i].parse::<i32>().ok()? } else { 1 };
            if stack.len() < 2 {
                return None;
            }
            let top = stack.pop()?;
            let parent = stack.last_mut()?;
            for (el, cnt) in top {
                *parent.entry(el).or_insert(0) += cnt * mult;
            }
        } else if ch.is_ascii_uppercase() {
            let el_start = i;
            i += 1;
            if i < bytes.len() && bytes[i].is_ascii_lowercase() {
                i += 1;
            }
            let el = body[el_start..i].to_string();
            let d_start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            let cnt = if i > d_start { body[d_start..i].parse::<i32>().ok()? } else { 1 };
            let top = stack.last_mut()?;
            *top.entry(el).or_insert(0) += cnt;
        } else {
            return None;
        }
    }
    if stack.len() != 1 {
        return None;
    }
    Some(ParsedFormulaCharge {
        elems: stack.pop()?,
        charge,
    })
}

pub fn derive_half_reaction_e0_core(req: &DeriveHalfRequest) -> Option<DerivedHalfReactionE0Core> {
    let mut non_ho: BTreeSet<&String> = BTreeSet::new();
    for k in req.ox_elems.keys().chain(req.red_elems.keys()) {
        if k != "H" && k != "O" {
            non_ho.insert(k);
        }
    }
    let (mut a, mut b) = (1i32, 1i32);
    if !non_ho.is_empty() {
        let el0 = non_ho.iter().next()?;
        let c_ox0 = req.ox_elems.get(*el0).copied().unwrap_or(0);
        let c_red0 = req.red_elems.get(*el0).copied().unwrap_or(0);
        if c_ox0 <= 0 || c_red0 <= 0 {
            return None;
        }
        let g = gcd_i32(c_ox0, c_red0);
        a = c_red0 / g;
        b = c_ox0 / g;
        for el in &non_ho {
            let co = req.ox_elems.get(*el).copied().unwrap_or(0);
            let cr = req.red_elems.get(*el).copied().unwrap_or(0);
            if co * a != cr * b {
                return None;
            }
        }
    }
    let w = a * req.ox_elems.get("O").copied().unwrap_or(0)
        - b * req.red_elems.get("O").copied().unwrap_or(0);
    let h = b * req.red_elems.get("H").copied().unwrap_or(0) + 2 * w
        - a * req.ox_elems.get("H").copied().unwrap_or(0);
    let n = a * req.ox_charge + h - b * req.red_charge;
    if n <= 0 {
        return None;
    }
    let delta_g = (b as f64) * req.red_dg298_kj + (w as f64) * req.h2o_dg298_kj
        - (a as f64) * req.ox_dg298_kj;
    let e0 = -delta_g / ((n as f64) * FARADAY_KJ_V_MOL);
    let e_at_ph = e0
        - ((R_KJ_MOL_K * req.temp_k * std::f64::consts::LN_10) / ((n as f64) * FARADAY_KJ_V_MOL))
            * (h as f64)
            * req.ph;
    let fmt = |c: i32, s: &str| if c == 1 { s.to_string() } else { format!("{c} {s}") };
    let mut lhs = vec![fmt(a, &req.ox_canonical)];
    if h > 0 { lhs.push(fmt(h, "H⁺")); }
    if w < 0 { lhs.push(fmt(-w, "H₂O")); }
    lhs.push(fmt(n, "e⁻"));
    let mut rhs = vec![fmt(b, &req.red_canonical)];
    if w > 0 { rhs.push(fmt(w, "H₂O")); }
    if h < 0 { rhs.push(fmt(-h, "H⁺")); }

    Some(DerivedHalfReactionE0Core {
        ox_formula: req.ox_canonical.clone(),
        red_formula: req.red_canonical.clone(),
        electrons: n,
        h_plus_coeff: h,
        h2o_coeff: w,
        delta_g298_kj: round2(delta_g),
        e0_volt: round3(e0),
        e_at_ph_volt: round3(e_at_ph),
        p_h: req.ph,
        temp_k: req.temp_k,
        equation_text: format!("{} ⇌ {}", lhs.join(" + "), rhs.join(" + ")),
        source: "OBIGT-Dynamic".into(),
    })
}

pub fn derive_solubility_ksp_core(solid_dg_kj: f64, ions_dg_kj: f64, temp_k: f64) -> DerivedKspCore {
    let delta_diss_g = ions_dg_kj - solid_dg_kj;
    let p_ksp = delta_diss_g / (std::f64::consts::LN_10 * R_KJ_MOL_K * temp_k);
    let ksp = 10.0f64.powf(-p_ksp);
    let cls = if p_ksp >= 6.0 {
        "insoluble"
    } else if p_ksp >= 2.0 {
        "sparingly_soluble"
    } else {
        "soluble"
    };
    DerivedKspCore {
        delta_diss_g_kj: round2(delta_diss_g),
        p_ksp: round2(p_ksp),
        ksp,
        solubility_class: cls.into(),
    }
}
