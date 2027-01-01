//! Pure-Rust Gibbs Energy Minimization (GEM) engine shared by Desktop (native) & Web (WASM).
//!
//! Solves `min sum_j n_j * G_j(T, P)` subject to elemental conservation `A * n = b, n >= 0`
//! using two-phase Simplex LP with Bland's anti-cycling rule.
//! Supports third-law thermodynamic parameters `(hf_298_kj, s_298_j, cp_298_j)` and optional
//! out-of-table ML/ONNX candidate species injection.

use std::collections::{BTreeMap, HashMap, HashSet};
use serde::{Deserialize, Serialize};

const R_KJ_MOL_K: f64 = 8.314462618e-3;
const T_REF_K: f64 = 298.15;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GemThermoSpecies {
    pub formula_ascii: String,
    /// "gas" / "g" or "condensed" / "c"
    pub phase: String,
    pub hf_298_kj: f64,
    pub s_298_j: f64,
    #[serde(default = "default_cp")]
    pub cp_298_j: f64,
    #[serde(default = "default_tmin")]
    pub t_min_k: f64,
    #[serde(default = "default_tmax")]
    pub t_max_k: f64,
}

fn default_cp() -> f64 {
    50.0
}
fn default_tmin() -> f64 {
    200.0
}
fn default_tmax() -> f64 {
    3000.0
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GemReactantInput {
    pub formula: String,
    #[serde(default = "default_one")]
    pub moles: f64,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub is_excess: bool,
}

fn default_one() -> f64 {
    1.0
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GemSolveRequest {
    pub reactants: Vec<GemReactantInput>,
    #[serde(default = "default_temp")]
    pub temp_k: f64,
    #[serde(default = "default_pressure")]
    pub pressure_bar: f64,
    #[serde(default)]
    pub solvent: String,
    /// Candidate thermodynamic species pool (from thermo_gem.json + optional ONNX out-of-table predictions)
    pub species_pool: Vec<GemThermoSpecies>,
}

fn default_temp() -> f64 {
    298.15
}
fn default_pressure() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GemProductEntry {
    pub formula: String,
    pub phase: String,
    pub moles: f64,
    pub delta_gf_kj: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GemSolveResult {
    pub mode: String,
    pub reacted: bool,
    pub delta_g_kj: f64,
    pub delta_h_kj: f64,
    pub temp_k: f64,
    pub summary_zh: String,
    pub equation_text: String,
    pub products: Vec<GemProductEntry>,
    pub spectator_formulas: Vec<String>,
    pub missing_elements: Vec<String>,
    pub diagnostics: Vec<String>,
}

/// Parse an ASCII or subscripted chemical formula (supporting parentheses) into element counts.
pub fn parse_formula_elements(formula: &str) -> Option<BTreeMap<String, f64>> {
    let cleaned: String = formula
        .trim()
        .chars()
        .map(|c| match c {
            '₀' => '0', '₁' => '1', '₂' => '2', '₃' => '3', '₄' => '4',
            '₅' => '5', '₆' => '6', '₇' => '7', '₈' => '8', '₉' => '9',
            _ => c,
        })
        .filter(|c| !c.is_whitespace())
        .collect();
    if cleaned.is_empty() || cleaned.contains('+') || cleaned.contains('-') {
        return None;
    }

    let bytes = cleaned.as_bytes();
    let mut stack: Vec<BTreeMap<String, f64>> = vec![BTreeMap::new()];
    let mut i = 0usize;
    while i < bytes.len() {
        let ch = bytes[i] as char;
        if ch == '(' {
            stack.push(BTreeMap::new());
            i += 1;
        } else if ch == ')' {
            i += 1;
            let start = i;
            while i < bytes.len() && (bytes[i] as char).is_ascii_digit() {
                i += 1;
            }
            let mult: f64 = if i > start {
                cleaned[start..i].parse().ok()?
            } else {
                1.0
            };
            if stack.len() < 2 {
                return None;
            }
            let Some(top) = stack.pop() else {
                return None;
            };
            let Some(parent) = stack.last_mut() else {
                return None;
            };
            for (el, cnt) in top {
                *parent.entry(el).or_insert(0.0) += cnt * mult;
            }
        } else if ch.is_ascii_uppercase() {
            let el_start = i;
            i += 1;
            if i < bytes.len() && (bytes[i] as char).is_ascii_lowercase() {
                i += 1;
            }
            let el = cleaned[el_start..i].to_string();
            let num_start = i;
            while i < bytes.len() && (bytes[i] as char).is_ascii_digit() {
                i += 1;
            }
            let cnt: f64 = if i > num_start {
                cleaned[num_start..i].parse().ok()?
            } else {
                1.0
            };
            let Some(cur) = stack.last_mut() else {
                return None;
            };
            *cur.entry(el).or_insert(0.0) += cnt;
        } else {
            return None;
        }
    }
    if stack.len() != 1 || stack[0].is_empty() {
        return None;
    }
    stack.pop()
}

pub fn hill_formula_from_elements(elems: &BTreeMap<String, f64>) -> String {
    let mut keys: Vec<&String> = Vec::with_capacity(elems.len());
    if let Some(c) = elems.keys().find(|k| k.as_str() == "C") {
        keys.push(c);
        if let Some(h) = elems.keys().find(|k| k.as_str() == "H") {
            keys.push(h);
        }
    }
    for k in elems.keys() {
        if !keys.contains(&k) {
            keys.push(k);
        }
    }
    let mut out = String::new();
    for k in keys {
        out.push_str(k);
        let cnt = elems[k].round() as i64;
        if cnt > 1 {
            out.push_str(&cnt.to_string());
        }
    }
    out
}

/// Kirchhoff third-law evaluation of H(T) and G(T) = H(T) - T * S(T) in kJ/mol.
pub fn eval_third_law_kj(hf_298_kj: f64, s_298_j: f64, cp_298_j: f64, temp_k: f64) -> (f64, f64) {
    let t = temp_k.clamp(100.0, 6000.0);
    let dt = t - T_REF_K;
    let h_t = hf_298_kj + (cp_298_j * dt) / 1000.0;
    let s_t = s_298_j + cp_298_j * (t / T_REF_K).ln();
    let g_t = h_t - t * (s_t / 1000.0);
    (h_t, g_t)
}

fn reduce_linear_rows(a_in: &[Vec<f64>], b_in: &[f64]) -> (Vec<Vec<f64>>, Vec<f64>) {
    let m = a_in.len();
    if m == 0 {
        return (Vec::new(), Vec::new());
    }
    let k = a_in[0].len();
    let mut mat: Vec<Vec<f64>> = a_in
        .iter()
        .enumerate()
        .map(|(i, row)| {
            let mut r = row.clone();
            r.push(b_in[i]);
            r
        })
        .collect();

    let mut pivot_rows = 0usize;
    for col in 0..k {
        if pivot_rows >= m {
            break;
        }
        let mut best_r = None;
        let mut best_v = 1e-9;
        for (r, row) in mat.iter().enumerate().skip(pivot_rows) {
            let v = row[col].abs();
            if v > best_v {
                best_v = v;
                best_r = Some(r);
            }
        }
        let Some(br) = best_r else {
            continue;
        };
        mat.swap(pivot_rows, br);
        let piv = mat[pivot_rows][col];
        for j in col..=k {
            mat[pivot_rows][j] /= piv;
        }
        let piv_row = mat[pivot_rows].clone();
        for (r, row) in mat.iter_mut().enumerate() {
            if r != pivot_rows {
                let factor = row[col];
                if factor.abs() > 1e-12 {
                    for j in col..=k {
                        row[j] -= factor * piv_row[j];
                    }
                }
            }
        }
        pivot_rows += 1;
    }

    let mut a_out = Vec::with_capacity(pivot_rows);
    let mut b_out = Vec::with_capacity(pivot_rows);
    for row in mat.into_iter().take(pivot_rows) {
        let rhs = row[k];
        if rhs < -1e-12 {
            a_out.push(row[..k].iter().map(|v| -v).collect());
            b_out.push(-rhs);
        } else {
            a_out.push(row[..k].to_vec());
            b_out.push(rhs.max(0.0));
        }
    }
    (a_out, b_out)
}

fn pivot_tableau(tab: &mut [Vec<f64>], pr: usize, pc: usize) {
    let cols = tab[0].len();
    let piv = tab[pr][pc];
    for j in 0..cols {
        tab[pr][j] /= piv;
    }
    let piv_row = tab[pr].clone();
    for (r, row) in tab.iter_mut().enumerate() {
        if r != pr {
            let f = row[pc];
            if f.abs() > 1e-13 {
                for j in 0..cols {
                    row[j] -= f * piv_row[j];
                }
            }
        }
    }
}

fn run_simplex_loop(tab: &mut [Vec<f64>], basis: &mut [usize], active_cols: usize) -> Option<()> {
    let m = basis.len();
    let rhs = tab[0].len() - 1;
    for _iter in 0..600 {
        let mut enter = None;
        for j in 0..active_cols {
            if tab[m][j] < -1e-8 {
                enter = Some(j);
                break;
            }
        }
        let Some(pc) = enter else {
            return Some(());
        };
        let mut leave = None;
        let mut best_ratio = f64::INFINITY;
        for r in 0..m {
            let a_rc = tab[r][pc];
            if a_rc > 1e-9 {
                let ratio = tab[r][rhs].max(0.0) / a_rc;
                if ratio < best_ratio - 1e-11
                    || ((ratio - best_ratio).abs() <= 1e-11
                        && basis[r] < basis[leave.unwrap_or(r)])
                {
                    best_ratio = ratio;
                    leave = Some(r);
                }
            }
        }
        let pr = leave?;
        pivot_tableau(tab, pr, pc);
        basis[pr] = pc;
    }
    None
}

/// Two-phase Simplex LP: minimize `c^T x` subject to `A x = b, x >= 0`.
pub fn solve_gem_lp_simplex(a_raw: &[Vec<f64>], b_raw: &[f64], c: &[f64]) -> Option<Vec<f64>> {
    let n = c.len();
    if n == 0 || a_raw.is_empty() {
        return None;
    }
    let (a, b) = reduce_linear_rows(a_raw, b_raw);
    let m = a.len();
    if m == 0 {
        return None;
    }

    let total_vars = n + m;
    let mut tab = vec![vec![0.0; total_vars + 1]; m + 1];
    for r in 0..m {
        for j in 0..n {
            tab[r][j] = a[r][j];
        }
        tab[r][n + r] = 1.0;
        tab[r][total_vars] = b[r];
    }
    let mut basis: Vec<usize> = (n..total_vars).collect();

    for j in 0..total_vars {
        let mut sum = if j >= n { 1.0 } else { 0.0 };
        for r in 0..m {
            sum -= tab[r][j];
        }
        tab[m][j] = sum;
    }
    tab[m][total_vars] = -b.iter().sum::<f64>();

    run_simplex_loop(&mut tab, &mut basis, total_vars)?;
    if tab[m][total_vars].abs() > 1e-6 && -tab[m][total_vars] > 1e-6 {
        return None;
    }

    for r in 0..m {
        if basis[r] >= n {
            if let Some(col) = (0..n).find(|&j| tab[r][j].abs() > 1e-8) {
                pivot_tableau(&mut tab, r, col);
                basis[r] = col;
            }
        }
    }

    let mut tab2 = vec![vec![0.0; total_vars + 1]; m + 1];
    for r in 0..m {
        tab2[r] = tab[r].clone();
    }
    let mut full_c = vec![1.0e8; total_vars];
    for j in 0..n {
        full_c[j] = c[j];
    }
    for j in 0..total_vars {
        let mut rc = full_c[j];
        for r in 0..m {
            rc -= full_c[basis[r]] * tab2[r][j];
        }
        tab2[m][j] = rc;
    }
    let mut obj_val = 0.0;
    for r in 0..m {
        obj_val += full_c[basis[r]] * tab2[r][total_vars];
    }
    tab2[m][total_vars] = -obj_val;

    run_simplex_loop(&mut tab2, &mut basis, n)?;

    let mut x = vec![0.0; n];
    for r in 0..m {
        let bcol = basis[r];
        if bcol < n {
            let val = tab2[r][total_vars];
            x[bcol] = if val.abs() < 1e-9 { 0.0 } else { val.max(0.0) };
        }
    }
    Some(x)
}

#[derive(Debug, Clone)]
struct CandidateSp {
    formula_ascii: String,
    phase: String,
    elements: BTreeMap<String, f64>,
    h_kj: f64,
    g_kj: f64,
}

fn fmt_coeff(m: f64) -> String {
    let r = (m * 100.0).round() / 100.0;
    if (r - 1.0).abs() < 1e-3 {
        String::new()
    } else if (r - r.round()).abs() < 1e-3 {
        format!("{} ", r.round() as i64)
    } else {
        format!("{r:.2} ")
    }
}

/// Water-unstable solid/anhydride Hill formulas that cannot persist as products in aqueous solution.
pub fn is_water_unstable_product(hill: &str) -> bool {
    matches!(
        hill,
        "HNa" | "HK" | "HLi" | "CaH2" | "H2Mg" | "BaH2" | "H2Sr" | "CsH"
            | "Na2O" | "K2O" | "Li2O" | "CaO" | "BaO" | "Cs2O" | "O2Na2" | "Na2O2"
            | "K2O2" | "KO2" | "CsO2" | "Cs2O2" | "BaO2"
            | "Cl3P" | "Cl5P" | "Cl4Si" | "Cl2OS" | "Cl3OP" | "Br3P" | "Cl4Ti" | "Cl4Sn"
            | "O10P4" | "P4O10" | "O5P2" | "P2O5" | "O6P4" | "O3S" | "N2O5"
            | "C2Ca" | "C3Al4" | "Mg3N2" | "AlN" | "Be2C" | "Be3N2"
    )
}

/// General periodic-table valence & oxidation-state inorganic Lewis SMILES synthesizer.
/// Accepts BOTH standard formulas (`Na2SiO3`, `Fe(NO3)3`, `Al2(SO4)3`, `H2SiF6`) and Hill order
/// (`Na2O3Si`, `FeN3O9`, `Al2O12S3`, `F6H2Si`). Never emits bare radical atom soup like `[Na].[Na].[O].[O].[O].[Si]`.
pub fn synthesize_inorganic_smiles(formula: &str) -> Option<String> {
    let cleaned: String = formula
        .trim()
        .replace("(s)", "")
        .replace("(l)", "")
        .replace("(g)", "")
        .replace("(aq)", "")
        .replace("(c)", "")
        .chars()
        .map(|c| match c {
            '₀' => '0', '₁' => '1', '₂' => '2', '₃' => '3', '₄' => '4',
            '₅' => '5', '₆' => '6', '₇' => '7', '₈' => '8', '₉' => '9',
            _ => c,
        })
        .filter(|c| !c.is_whitespace())
        .collect();
    if cleaned.is_empty() {
        return None;
    }
    let elems = parse_formula_elements(&cleaned)?;
    let hill = hill_formula_from_elements(&elems);

    // 1. Homoatomic elemental species
    if elems.len() == 1 {
        let (el, &cntf) = elems.iter().next()?;
        let cnt = cntf.round() as i64;
        return match (el.as_str(), cnt) {
            ("H", 2) => Some("[H][H]".to_string()),
            ("O", 2) => Some("O=O".to_string()),
            ("O", 3) => Some("[O-]=[O+][O-]".to_string()),
            ("N", 2) => Some("N#N".to_string()),
            ("F", 2) => Some("FF".to_string()),
            ("Cl", 2) => Some("ClCl".to_string()),
            ("Br", 2) => Some("BrBr".to_string()),
            ("I", 2) => Some("II".to_string()),
            ("P", 4) => Some("P12P3P1P23".to_string()),
            ("S", 8) => Some("S1SSSSSSS1".to_string()),
            (s, 1) => Some(format!("[{s}]")),
            _ => None,
        };
    }

    // 2. Canonical small covalent molecules & polyatomic chalcogen salts (Hill-order independent)
    let covalent = match hill.as_str() {
        "H2O" => Some("O"),
        "H2O2" => Some("OO"),
        "FH" => Some("F"),
        "ClH" => Some("Cl"),
        "BrH" => Some("Br"),
        "HI" => Some("I"),
        "H2S" => Some("S"),
        "H2Se" => Some("[SeH2]"),
        "H3N" => Some("N"),
        "H3P" => Some("P"),
        "AsH3" => Some("[AsH3]"),
        "CH4" => Some("C"),
        "H4Si" => Some("[SiH4]"),
        "CO" => Some("[C-]#[O+]"),
        "CO2" => Some("O=C=O"),
        "CS2" => Some("S=C=S"),
        "COS" => Some("O=C=S"),
        "CHN" => Some("C#N"),
        "CHNS" => Some("S=C=N"),
        "HN3" => Some("N=[N+]=[N-]"),
        "NO" => Some("[N]=O"),
        "NO2" => Some("O=[N+]([O-])"),
        "N2O" => Some("[N-]=[N+]=O"),
        "N2O3" => Some("O=N[N+](=O)[O-]"),
        "N2O4" => Some("O=[N+]([O-])[N+](=O)[O-]"),
        "N2O5" => Some("O=[N+]([O-])O[N+](=O)[O-]"),
        "O2S" => Some("O=S=O"),
        "O3S" => Some("O=S(=O)=O"),
        "O2Si" => Some("O=[Si]=O"),
        "F4Si" => Some("F[Si](F)(F)F"),
        "Cl4Si" => Some("Cl[Si](Cl)(Cl)Cl"),
        "Cl3P" => Some("ClP(Cl)Cl"),
        "Cl5P" => Some("ClP(Cl)(Cl)(Cl)Cl"),
        "Cl3OP" => Some("O=P(Cl)(Cl)Cl"),
        "Cl2OS" => Some("O=S(Cl)Cl"),
        "F3P" => Some("FP(F)F"),
        "F5P" => Some("FP(F)(F)(F)F"),
        "F4S" => Some("FS(F)(F)F"),
        "F6S" => Some("FS(F)(F)(F)(F)F"),
        "AsF3" => Some("F[As](F)F"),
        "AsF5" => Some("F[As](F)(F)(F)F"),
        "F3Sb" => Some("F[Sb](F)F"),
        "F5Sb" => Some("F[Sb](F)(F)(F)F"),
        "F2Xe" => Some("F[Xe]F"),
        "F4Xe" => Some("F[Xe](F)(F)F"),
        "F7H2Sb" => Some("[FH2+].F[Sb-](F)(F)(F)(F)F"),
        "B2O3" => Some("O=BOB=O"),
        "O10P4" => Some("O=P12OP3(=O)OP(=O)(O1)OP(=O)(O2)O3"),
        "O5P2" => Some("O=P(=O)OP(=O)=O"),
        "O6P4" => Some("P12OP3OP(O1)OP(O2)O3"),
        "Cl4Ti" => Some("Cl[Ti](Cl)(Cl)Cl"),
        "AuCl3" => Some("Cl[Au](Cl)Cl"),
        "MnO2" => Some("O=[Mn]=O"),
        "O2Pb" => Some("O=[Pb]=O"),
        "ClN3" => Some("ClN=[N+]=[N-]"),
        "BrN3" => Some("BrN=[N+]=[N-]"),
        "IN3" => Some("IN=[N+]=[N-]"),
        // Oxoacids & fluorocomplex acids
        "HNO3" => Some("O[N+](=O)[O-]"),
        "HNO2" => Some("ON=O"),
        "H2O4S" => Some("OS(=O)(=O)O"),
        "H2O3S" => Some("OS(=O)O"),
        "H2O3S2" => Some("OS(=O)(=S)O"),
        "H3O4P" => Some("O=P(O)(O)O"),
        "H3O3P" => Some("O=P(O)O"),
        "HO3P" => Some("O=P(=O)O"),
        "AsH3O4" => Some("O=[As](O)(O)O"),
        "CH2O3" => Some("OC(=O)O"),
        "H2O3Si" => Some("O=[Si](O)O"),
        "H4O4Si" => Some("O[Si](O)(O)O"),
        "BH3O3" => Some("OB(O)O"),
        "BHO2" => Some("O=BO"),
        "ClHO" => Some("OCl"),
        "ClHO2" => Some("O=ClO"),
        "ClHO3" => Some("O=Cl(=O)O"),
        "ClHO4" => Some("O=Cl(=O)(=O)O"),
        "BrHO" => Some("OBr"),
        "BrHO3" => Some("O=Br(=O)O"),
        "HIO" => Some("OI"),
        "HIO3" => Some("O=I(=O)O"),
        "F6H2Si" => Some("[H+].[H+].F[Si-2](F)(F)(F)(F)F"),
        "BF4H" => Some("[H+].F[B-](F)(F)F"),
        "F6HP" => Some("[H+].F[P-](F)(F)(F)(F)F"),
        "As2F12S19" => Some("S1SSSSSS[S+]1SSSSS[S+]2SSSSSS2.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F"),
        "As2F12S8" => Some("S1SS[S+]2SSS[S+]1SS2.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F"),
        "As2F12S4" => Some("[S+]1=[S+]SS1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F"),
        "As2F12Se4" => Some("[Se+]1=[Se+][Se][Se]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F"),
        "As2F12Te4" => Some("[Te+]1=[Te+][Te][Te]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F"),
        // Mixed-valence & special inorganic solids
        "Fe3O4" => Some("[Fe+2].[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[O-2]"),
        "Mn3O4" => Some("[Mn+2].[Mn+3].[Mn+3].[O-2].[O-2].[O-2].[O-2]"),
        "Co3O4" => Some("[Co+2].[Co+3].[Co+3].[O-2].[O-2].[O-2].[O-2]"),
        "FeS2" => Some("[Fe+2].[S-][S-]"),
        "C2Ca" => Some("[Ca+2].[C-]#[C-]"),
        "B4Na2O7" => Some("[Na+].[Na+].[O-]B1OB2OB([O-])OB(O1)O2"),
        "AlF6Na3" => Some("[Na+].[Na+].[Na+].F[Al-3](F)(F)(F)(F)F"),
        "AlH3O3" => Some("O[Al](O)O"),
        "FeH3O3" => Some("O[Fe](O)O"),
        "FeH2O2" => Some("O[Fe]O"),
        "H2O2Zn" => Some("O[Zn]O"),
        "BeH2O2" => Some("O[Be]O"),
        "CuH2O2" => Some("O[Cu]O"),
        "H2MgO2" => Some("[Mg+2].[OH-].[OH-]"),
        "CaH2O2" => Some("[Ca+2].[OH-].[OH-]"),
        "BaH2O2" => Some("[Ba+2].[OH-].[OH-]"),
        "KO2" => Some("[K+].[O-][O]"),
        "Na2O2" => Some("[Na+].[Na+].[O-][O-]"),
        "K2O2" => Some("[K+].[K+].[O-][O-]"),
        "BaO2" => Some("[Ba+2].[O-][O-]"),
        "C3N3Fe" | "C3FeN3S3" => Some("N#CS[Fe](SC#N)SC#N"),
        _ => None,
    };
    if let Some(s) = covalent {
        return Some(s.to_string());
    }

    // 3. General Salt / Oxosalt / Acid-Salt / Hydroxide / Halometallate Synthesizer
    // Matches any combination of known cation multiset + polyatomic anion multiset with charge balance!
    let get_int = |sym: &str| -> i32 { elems.get(sym).copied().unwrap_or(0.0).round() as i32 };
    let total_atoms = elems.values().map(|v| v.round() as i32).sum::<i32>();

    // Cation catalog: (element, charge, smi, preferred_charges)
    let cation_defs: &[(&str, &[i32])] = &[
        ("Li", &[1]), ("Na", &[1]), ("K", &[1]), ("Rb", &[1]), ("Cs", &[1]), ("Ag", &[1]),
        ("Mg", &[2]), ("Ca", &[2]), ("Sr", &[2]), ("Ba", &[2]), ("Zn", &[2]), ("Cd", &[2]),
        ("Be", &[2]), ("Hg", &[2, 1]), ("Pb", &[2, 4]), ("Sn", &[2, 4]),
        ("Al", &[3]), ("Fe", &[3, 2]), ("Cr", &[3, 2]), ("Cu", &[2, 1]), ("Mn", &[2, 4, 3]),
        ("Co", &[2, 3]), ("Ni", &[2]), ("Bi", &[3]), ("Ti", &[4, 3]), ("Sb", &[3, 5]),
    ];

    // Canonical polyatomic anions: (hill-elements slice, charge, smiles)
    struct AnionPat {
        counts: &'static [(&'static str, i32)],
        charge: i32,
        smi: &'static str,
    }
    const ANIONS: &[AnionPat] = &[
        AnionPat { counts: &[("O", 1), ("H", 1)], charge: -1, smi: "[OH-]" },
        AnionPat { counts: &[("N", 1), ("O", 3)], charge: -1, smi: "[O-][N+](=O)[O-]" },
        AnionPat { counts: &[("N", 1), ("O", 2)], charge: -1, smi: "[O-]N=O" },
        AnionPat { counts: &[("C", 1), ("O", 3)], charge: -2, smi: "[O-]C(=O)[O-]" },
        AnionPat { counts: &[("C", 1), ("H", 1), ("O", 3)], charge: -1, smi: "OC(=O)[O-]" },
        AnionPat { counts: &[("S", 1), ("O", 4)], charge: -2, smi: "[O-]S(=O)(=O)[O-]" },
        AnionPat { counts: &[("H", 1), ("S", 1), ("O", 4)], charge: -1, smi: "OS(=O)(=O)[O-]" },
        AnionPat { counts: &[("S", 1), ("O", 3)], charge: -2, smi: "[O-]S(=O)[O-]" },
        AnionPat { counts: &[("H", 1), ("S", 1), ("O", 3)], charge: -1, smi: "OS(=O)[O-]" },
        AnionPat { counts: &[("S", 2), ("O", 3)], charge: -2, smi: "[O-]S(=O)(=S)[O-]" },
        AnionPat { counts: &[("P", 1), ("O", 4)], charge: -3, smi: "[O-]P(=O)([O-])[O-]" },
        AnionPat { counts: &[("H", 1), ("P", 1), ("O", 4)], charge: -2, smi: "OP(=O)([O-])[O-]" },
        AnionPat { counts: &[("H", 2), ("P", 1), ("O", 4)], charge: -1, smi: "OP(=O)(O)[O-]" },
        AnionPat { counts: &[("P", 1), ("O", 3)], charge: -1, smi: "[O-]P(=O)=O" },
        AnionPat { counts: &[("Si", 1), ("O", 3)], charge: -2, smi: "[O-][Si](=O)[O-]" },
        AnionPat { counts: &[("Si", 1), ("O", 4)], charge: -4, smi: "[O-][Si]([O-])([O-])[O-]" },
        AnionPat { counts: &[("Al", 1), ("O", 2)], charge: -1, smi: "[O-][Al]=O" },
        AnionPat { counts: &[("Zn", 1), ("O", 2)], charge: -2, smi: "[O-][Zn][O-]" },
        AnionPat { counts: &[("Be", 1), ("O", 2)], charge: -2, smi: "[O-][Be][O-]" },
        AnionPat { counts: &[("B", 1), ("O", 2)], charge: -1, smi: "[O-]B=O" },
        AnionPat { counts: &[("Cl", 1), ("O", 4)], charge: -1, smi: "[O-]Cl(=O)(=O)=O" },
        AnionPat { counts: &[("Cl", 1), ("O", 3)], charge: -1, smi: "[O-]Cl(=O)=O" },
        AnionPat { counts: &[("Cl", 1), ("O", 2)], charge: -1, smi: "[O-]Cl=O" },
        AnionPat { counts: &[("Cl", 1), ("O", 1)], charge: -1, smi: "[O-]Cl" },
        AnionPat { counts: &[("Br", 1), ("O", 3)], charge: -1, smi: "[O-]Br(=O)=O" },
        AnionPat { counts: &[("Br", 1), ("O", 1)], charge: -1, smi: "[O-]Br" },
        AnionPat { counts: &[("I", 1), ("O", 3)], charge: -1, smi: "[O-]I(=O)=O" },
        AnionPat { counts: &[("I", 1), ("O", 1)], charge: -1, smi: "[O-]I" },
        AnionPat { counts: &[("Mn", 1), ("O", 4)], charge: -1, smi: "[O-][Mn](=O)(=O)=O" },
        AnionPat { counts: &[("Mn", 1), ("O", 4)], charge: -2, smi: "[O-][Mn](=O)(=O)[O-]" },
        AnionPat { counts: &[("Cr", 1), ("O", 4)], charge: -2, smi: "[O-][Cr](=O)(=O)[O-]" },
        AnionPat { counts: &[("Cr", 2), ("O", 7)], charge: -2, smi: "[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]" },
        AnionPat { counts: &[("Fe", 1), ("O", 4)], charge: -2, smi: "[O-][Fe](=O)(=O)[O-]" },
        AnionPat { counts: &[("S", 1), ("C", 1), ("N", 1)], charge: -1, smi: "[S-]C#N" },
        AnionPat { counts: &[("C", 1), ("N", 1)], charge: -1, smi: "[C-]#N" },
        AnionPat { counts: &[("N", 3)], charge: -1, smi: "[N-]=[N+]=[N-]" },
        AnionPat { counts: &[("C", 2), ("O", 4)], charge: -2, smi: "[O-]C(=O)C(=O)[O-]" },
        AnionPat { counts: &[("Si", 1), ("F", 6)], charge: -2, smi: "F[Si-2](F)(F)(F)(F)F" },
        AnionPat { counts: &[("B", 1), ("F", 4)], charge: -1, smi: "F[B-](F)(F)F" },
        AnionPat { counts: &[("P", 1), ("F", 6)], charge: -1, smi: "F[P-](F)(F)(F)(F)F" },
        AnionPat { counts: &[("As", 1), ("F", 6)], charge: -1, smi: "F[As-](F)(F)(F)(F)F" },
        AnionPat { counts: &[("Sb", 1), ("F", 6)], charge: -1, smi: "F[Sb-](F)(F)(F)(F)F" },
        AnionPat { counts: &[("H", 1), ("S", 1)], charge: -1, smi: "[SH-]" },
        AnionPat { counts: &[("F", 1)], charge: -1, smi: "[F-]" },
        AnionPat { counts: &[("Cl", 1)], charge: -1, smi: "[Cl-]" },
        AnionPat { counts: &[("Br", 1)], charge: -1, smi: "[Br-]" },
        AnionPat { counts: &[("I", 1)], charge: -1, smi: "[I-]" },
        AnionPat { counts: &[("S", 1)], charge: -2, smi: "[S-2]" },
        AnionPat { counts: &[("O", 1)], charge: -2, smi: "[O-2]" },
        AnionPat { counts: &[("N", 1)], charge: -3, smi: "[N-3]" },
        AnionPat { counts: &[("C", 1)], charge: -4, smi: "[C-4]" },
        AnionPat { counts: &[("H", 1)], charge: -1, smi: "[H-]" },
    ];

    // Try ammonium salts NH4+ + single anion
    if get_int("N") >= 1 && get_int("H") >= 4 {
        for mult_nh4 in 1..=3 {
            let mut rem: BTreeMap<String, i32> = elems
                .iter()
                .map(|(k, &v)| (k.clone(), v.round() as i32))
                .collect();
            let n_rem = rem.get("N").copied().unwrap_or(0) - mult_nh4;
            let h_rem = rem.get("H").copied().unwrap_or(0) - 4 * mult_nh4;
            if n_rem < 0 || h_rem < 0 {
                continue;
            }
            if n_rem == 0 { rem.remove("N"); } else { rem.insert("N".into(), n_rem); }
            if h_rem == 0 { rem.remove("H"); } else { rem.insert("H".into(), h_rem); }
            if rem.is_empty() {
                continue;
            }
            for an in ANIONS {
                if rem.len() != an.counts.len() {
                    continue;
                }
                let first_c = rem.get(an.counts[0].0).copied().unwrap_or(0);
                if first_c <= 0 || first_c % an.counts[0].1 != 0 {
                    continue;
                }
                let mult_an = first_c / an.counts[0].1;
                if mult_an <= 0 || mult_an * an.charge + mult_nh4 != 0 {
                    continue;
                }
                if an.counts.iter().all(|&(el, c)| rem.get(el).copied().unwrap_or(0) == c * mult_an) {
                    let mut parts: Vec<String> = Vec::with_capacity((mult_nh4 + mult_an) as usize);
                    for _ in 0..mult_nh4 { parts.push("[NH4+]".to_string()); }
                    for _ in 0..mult_an { parts.push(an.smi.to_string()); }
                    return Some(parts.join("."));
                }
            }
        }
    }

    // Try single-cation salts (M_a (anion)_b) with exact charge neutrality
    if total_atoms <= 32 {
        for &(cat_el, charges) in cation_defs {
            let cat_n = get_int(cat_el);
            if cat_n <= 0 {
                continue;
            }
            let rem: BTreeMap<String, i32> = elems
                .iter()
                .filter(|(k, _)| k.as_str() != cat_el)
                .map(|(k, &v)| (k.clone(), v.round() as i32))
                .collect();
            if rem.is_empty() {
                continue;
            }
            for &cz in charges {
                let pos_charge = cat_n * cz;
                for an in ANIONS {
                    // Don't match anion containing same element as cation if that leaves ambiguity (e.g. FeO42- with Fe2+)
                    if rem.len() != an.counts.len() {
                        continue;
                    }
                    let first_c = rem.get(an.counts[0].0).copied().unwrap_or(0);
                    if first_c <= 0 || first_c % an.counts[0].1 != 0 {
                        continue;
                    }
                    let mult_an = first_c / an.counts[0].1;
                    if mult_an <= 0 || mult_an * an.charge + pos_charge != 0 {
                        continue;
                    }
                    if an.counts.iter().all(|&(el, c)| rem.get(el).copied().unwrap_or(0) == c * mult_an) {
                        let cat_tok = if cz == 1 {
                            format!("[{cat_el}+]")
                        } else {
                            format!("[{cat_el}+{cz}]")
                        };
                        let mut parts: Vec<String> = Vec::with_capacity((cat_n + mult_an) as usize);
                        for _ in 0..cat_n { parts.push(cat_tok.clone()); }
                        for _ in 0..mult_an { parts.push(an.smi.to_string()); }
                        return Some(parts.join("."));
                    }
                }
            }
        }
    }

    // Try double salts like KAl(SO4)2 -> [K+].[Al+3].2[SO4-2]
    if total_atoms <= 24 {
        for &(c1_el, c1_qs) in cation_defs {
            let n1 = get_int(c1_el);
            if n1 <= 0 { continue; }
            for &(c2_el, c2_qs) in cation_defs {
                if c2_el <= c1_el { continue; }
                let n2 = get_int(c2_el);
                if n2 <= 0 { continue; }
                let rem: BTreeMap<String, i32> = elems
                    .iter()
                    .filter(|(k, _)| k.as_str() != c1_el && k.as_str() != c2_el)
                    .map(|(k, &v)| (k.clone(), v.round() as i32))
                    .collect();
                if rem.is_empty() { continue; }
                for &q1 in c1_qs {
                    for &q2 in c2_qs {
                        let pos = n1 * q1 + n2 * q2;
                        for an in ANIONS {
                            if rem.len() != an.counts.len() { continue; }
                            let fc = rem.get(an.counts[0].0).copied().unwrap_or(0);
                            if fc <= 0 || fc % an.counts[0].1 != 0 { continue; }
                            let ma = fc / an.counts[0].1;
                            if ma <= 0 || ma * an.charge + pos != 0 { continue; }
                            if an.counts.iter().all(|&(el, c)| rem.get(el).copied().unwrap_or(0) == c * ma) {
                                let t1 = if q1 == 1 { format!("[{c1_el}+]") } else { format!("[{c1_el}+{q1}]") };
                                let t2 = if q2 == 1 { format!("[{c2_el}+]") } else { format!("[{c2_el}+{q2}]") };
                                let mut parts = Vec::new();
                                for _ in 0..n1 { parts.push(t1.clone()); }
                                for _ in 0..n2 { parts.push(t2.clone()); }
                                for _ in 0..ma { parts.push(an.smi.to_string()); }
                                return Some(parts.join("."));
                            }
                        }
                    }
                }
            }
        }
    }

    None
}

fn run_single_gem_pass(
    reactant_elems: &[(String, BTreeMap<String, f64>, f64)],
    pool: &[GemThermoSpecies],
    temp_k: f64,
    pressure_bar: f64,
    is_aqueous: bool,
    hno3_is_conc: bool,
    hno3_is_dilute: bool,
    allow_water_reservoir: bool,
) -> Option<GemSolveResult> {
    let gas_p_corr = if (pressure_bar - 1.0).abs() > 1e-6 {
        R_KJ_MOL_K * temp_k * pressure_bar.ln()
    } else {
        0.0
    };
    let mut total_elements: BTreeMap<String, f64> = BTreeMap::new();
    let mut max_r_moles = 1.0_f64;
    for (_h, elems, moles) in reactant_elems {
        max_r_moles = max_r_moles.max(*moles);
        for (el, cnt) in elems {
            *total_elements.entry(el.clone()).or_insert(0.0) += cnt * moles;
        }
    }
    let water_res_moles = if allow_water_reservoir {
        (6.0 * max_r_moles).clamp(6.0, 24.0)
    } else {
        0.0
    };
    if allow_water_reservoir {
        *total_elements.entry("H".to_string()).or_insert(0.0) += 2.0 * water_res_moles;
        *total_elements.entry("O".to_string()).or_insert(0.0) += 1.0 * water_res_moles;
    }

    let elem_keys: Vec<String> = total_elements.keys().cloned().collect();
    let elem_set: HashSet<String> = elem_keys.iter().cloned().collect();

    let mut best_by_key: HashMap<(String, String), CandidateSp> = HashMap::new();
    for sp in pool {
        if temp_k < sp.t_min_k - 100.0 || temp_k > sp.t_max_k + 200.0 {
            continue;
        }
        let Some(elems) = parse_formula_elements(&sp.formula_ascii) else {
            continue;
        };
        if !elems.keys().all(|k| elem_set.contains(k)) {
            continue;
        }
        let hill = hill_formula_from_elements(&elems);
        let (h_kj, raw_g_kj) = eval_third_law_kj(sp.hf_298_kj, sp.s_298_j, sp.cp_298_j, temp_k);
        let is_gas = sp.phase.eq_ignore_ascii_case("gas") || sp.phase.eq_ignore_ascii_case("g");
        let phase_norm = if is_gas { "gas" } else { "condensed" }.to_string();
        let g_kj = if is_gas { raw_g_kj + gas_p_corr } else { raw_g_kj };
        let key = (hill.clone(), phase_norm.clone());
        let cand = CandidateSp { formula_ascii: hill, phase: phase_norm, elements: elems, h_kj, g_kj };
        match best_by_key.get(&key) {
            None => { best_by_key.insert(key, cand); }
            Some(prev) if cand.g_kj < prev.g_kj => { best_by_key.insert(key, cand); }
            _ => {}
        }
    }

    let reactant_hills: HashSet<&str> = reactant_elems.iter().map(|(h, _, _)| h.as_str()).collect();
    let mut candidates: Vec<CandidateSp> = best_by_key.into_values().collect();

    // Aqueous hydrolysis exclusion: water-unstable solids/anhydrides cannot appear as products in water.
    if is_aqueous {
        candidates.retain(|sp| {
            !is_water_unstable_product(&sp.formula_ascii) || (reactant_hills.contains(sp.formula_ascii.as_str()) && !allow_water_reservoir)
        });
    }

    // Low-T kinetic product filters (mirrors src-tauri/src/inorganic_gem.rs — single general physics!)
    if temp_k < 450.0 {
        let has_hno3 = reactant_hills.contains("HNO3");
        let has_h2so4 = reactant_hills.contains("H2O4S");
        let has_h3po4 = candidates.iter().any(|sp| sp.formula_ascii == "H3O4P");
        let has_reduced_n = reactant_elems.iter().any(|(h, elems, _)| {
            h != "HNO3" && elems.contains_key("N") && (elems.contains_key("H") || !elems.contains_key("O"))
        });
        let has_nh3 = reactant_hills.contains("H3N") || reactant_hills.contains("NH3");
        let has_nox = reactant_hills.contains("NO") || reactant_hills.contains("NO2") || reactant_hills.contains("N2O5");
        let has_scn = reactant_hills.contains("CKNS") || reactant_hills.contains("CNNaS");
        let has_strong_hal_ox = ["Cl2", "Br2", "F2", "O2"].iter().any(|x| reactant_hills.contains(x));
        if has_nh3 && !has_strong_hal_ox {
            candidates.retain(|sp| !matches!(sp.formula_ascii.as_str(), "N2" | "N2O" | "HN3" | "NO" | "NO2" | "N2O3" | "N2O4" | "H2N2O2"));
        } else if has_nox && !has_nh3 {
            candidates.retain(|sp| !matches!(sp.formula_ascii.as_str(), "N2" | "N2O" | "N2O4"));
        }
        if has_scn && !has_strong_hal_ox {
            candidates.retain(|sp| !matches!(sp.formula_ascii.as_str(), "N2" | "C" | "S" | "CH4" | "CO2" | "H2S" | "FeS2" | "ClH4N" | "H4N2O3"));
        }
        if has_hno3 || has_h2so4 {
            candidates.retain(|sp| {
                let f = sp.formula_ascii.as_str();
                if has_h3po4 && matches!(f, "O10P4" | "P4O10" | "O5P2" | "P2O5" | "O6P4" | "P4O6") {
                    return false;
                }
                if has_h2so4 && f == "H2S" {
                    return false;
                }
                if has_hno3 && !has_reduced_n {
                    if matches!(f, "N2" | "N2O" | "N2O4" | "H3N" | "NH3" | "H4N2O3" | "H2N2O2" | "CH4" | "CH5NO3" | "HN3" | "H8N2O4S" | "CHNO") {
                        return false;
                    }
                    if hno3_is_conc && !hno3_is_dilute && f == "NO" {
                        return false;
                    }
                    if hno3_is_dilute && !hno3_is_conc && f == "NO2" {
                        return false;
                    }
                }
                true
            });
        }
        // When permanganate / chlorate oxidizes HCl at low T, don't generate perchlorate/chlorate/O2 artifacts
        if (reactant_hills.contains("KMnO4") || reactant_hills.contains("ClKO3")) && reactant_hills.contains("ClH") {
            let is_kmno4 = reactant_hills.contains("KMnO4");
            candidates.retain(|sp| {
                let f = sp.formula_ascii.as_str();
                !matches!(f, "ClKO4" | "ClNaO4" | "ClHO4" | "O2" | "O3") && !(is_kmno4 && matches!(f, "ClKO3" | "ClNaO3"))
            });
        }
    }
    // Prevent organic alkenes/alkynes from cracking into graphite + CH4 without O2 at sub-pyrolysis T
    if temp_k < 800.0 && (reactant_hills.contains("C2H4") || reactant_hills.contains("C2H2")) && !reactant_hills.contains("O2") {
        candidates.retain(|sp| !matches!(sp.formula_ascii.as_str(), "C" | "CH4"));
    }
    if temp_k < 600.0 {
        let has_strong_reductant = reactant_elems.iter().any(|(h, elems, _)| {
            matches!(h.as_str(), "H2" | "CO" | "C" | "Al" | "Li" | "Na" | "K" | "Mg" | "Zn" | "AlH4Li" | "BH4Na" | "HNa" | "HLi")
                || (elems.len() == 1 && matches!(elems.keys().next().map(|s| s.as_str()), Some("Al" | "Li" | "Na" | "K" | "Mg" | "Zn" | "C")))
        });
        if !has_strong_reductant {
            let active_metals = ["Mn", "Fe", "Cr", "Al", "Ti", "V", "Zn", "Mg"];
            candidates.retain(|sp| {
                if sp.elements.len() == 1 {
                    if let Some((el, &cnt)) = sp.elements.iter().next() {
                        if (cnt - 1.0).abs() < 1e-6 && active_metals.contains(&el.as_str()) && !reactant_hills.contains(el.as_str()) {
                            return false;
                        }
                    }
                }
                true
            });
        }
    }

    candidates.sort_by(|a, b| a.formula_ascii.cmp(&b.formula_ascii).then(a.phase.cmp(&b.phase)));

    let missing_elements: Vec<String> = elem_keys
        .iter()
        .filter(|el| !candidates.iter().any(|sp| sp.elements.get(*el).copied().unwrap_or(0.0) > 1e-9))
        .cloned()
        .collect();
    if !missing_elements.is_empty() {
        return Some(GemSolveResult {
            mode: "wasm_gem".to_string(),
            reacted: false,
            delta_g_kj: 0.0,
            delta_h_kj: 0.0,
            temp_k,
            summary_zh: format!("热力学库暂缺元素 {} 的标准物种数据，已跳过无机 GEM 求解", missing_elements.join(" / ")),
            equation_text: String::new(),
            products: Vec::new(),
            spectator_formulas: Vec::new(),
            missing_elements,
            diagnostics: vec!["请补充对应元素热力学基线或启用端侧自由能预测模型".to_string()],
        });
    }

    let m = elem_keys.len();
    let n = candidates.len();
    let mut a_mat = vec![vec![0.0; n]; m];
    for (j, sp) in candidates.iter().enumerate() {
        for (i, el) in elem_keys.iter().enumerate() {
            a_mat[i][j] = sp.elements.get(el).copied().unwrap_or(0.0);
        }
    }
    let b_vec: Vec<f64> = elem_keys.iter().map(|el| total_elements[el]).collect();
    let c_vec: Vec<f64> = candidates.iter().map(|s| s.g_kj).collect();
    let opt_n = solve_gem_lp_simplex(&a_mat, &b_vec, &c_vec)?;
    for (i, &b_i) in b_vec.iter().enumerate() {
        let lhs: f64 = (0..n).map(|j| a_mat[i][j] * opt_n[j]).sum();
        if (lhs - b_i).abs() > 1e-4 {
            return None;
        }
    }

    let water_sp = candidates
        .iter()
        .filter(|c| c.formula_ascii == "H2O")
        .min_by(|a, b| a.g_kj.partial_cmp(&b.g_kj).unwrap_or(std::cmp::Ordering::Equal));
    let mut r_total_g = if allow_water_reservoir { water_sp.map(|w| w.g_kj * water_res_moles).unwrap_or(0.0) } else { 0.0 };
    let mut r_total_h = if allow_water_reservoir { water_sp.map(|w| w.h_kj * water_res_moles).unwrap_or(0.0) } else { 0.0 };
    let mut all_r_found = !allow_water_reservoir || water_sp.is_some();
    for (r_hill, _, moles) in reactant_elems {
        if let Some(sp) = pool
            .iter()
            .filter_map(|s| {
                let els = parse_formula_elements(&s.formula_ascii)?;
                if hill_formula_from_elements(&els) != *r_hill { return None; }
                let (h, g) = eval_third_law_kj(s.hf_298_kj, s.s_298_j, s.cp_298_j, temp_k);
                let is_gas = s.phase.eq_ignore_ascii_case("gas") || s.phase.eq_ignore_ascii_case("g");
                Some((h, if is_gas { g + gas_p_corr } else { g }))
            })
            .min_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
        {
            r_total_g += sp.1 * moles;
            r_total_h += sp.0 * moles;
        } else {
            all_r_found = false;
        }
    }
    let p_total_g: f64 = opt_n.iter().enumerate().map(|(j, &mj)| mj * candidates[j].g_kj).sum();
    let p_total_h: f64 = opt_n.iter().enumerate().map(|(j, &mj)| mj * candidates[j].h_kj).sum();
    let delta_g_kj = if all_r_found { ((p_total_g - r_total_g) * 10.0).round() / 10.0 } else { 0.0 };
    let delta_h_kj = if all_r_found { ((p_total_h - r_total_h) * 10.0).round() / 10.0 } else { 0.0 };

    let mut r_map: BTreeMap<String, f64> = BTreeMap::new();
    for (h, _, mr) in reactant_elems {
        *r_map.entry(h.clone()).or_insert(0.0) += mr;
    }
    if allow_water_reservoir && water_res_moles > 1e-4 {
        *r_map.entry("H2O".to_string()).or_insert(0.0) += water_res_moles;
    }

    let mut net_r_map = r_map.clone();
    let mut net_products: Vec<GemProductEntry> = Vec::new();
    let mut spectators: Vec<String> = Vec::new();
    for (j, &mj) in opt_n.iter().enumerate() {
        if mj <= 1e-4 { continue; }
        let sp = &candidates[j];
        let mut net_m = mj;
        if let Some(rm) = net_r_map.get_mut(&sp.formula_ascii) {
            let cancel = (*rm).min(net_m);
            *rm -= cancel;
            net_m -= cancel;
            if cancel > 1e-4 && net_m <= 1e-4 && *rm <= 1e-4 {
                spectators.push(sp.formula_ascii.clone());
            }
        }
        if net_m > 1e-4 {
            net_products.push(GemProductEntry {
                formula: sp.formula_ascii.clone(),
                phase: sp.phase.clone(),
                moles: (net_m * 1000.0).round() / 1000.0,
                delta_gf_kj: (sp.g_kj * 10.0).round() / 10.0,
            });
        }
    }

    let reacted = !net_products.is_empty() && (!all_r_found || delta_g_kj < -0.5);
    if !reacted {
        return Some(GemSolveResult {
            mode: "wasm_gem".to_string(),
            reacted: false,
            delta_g_kj,
            delta_h_kj,
            temp_k,
            summary_zh: format!("在 {:.0} K 下初始反应物已是热力学最稳相（ΔrG ≈ {delta_g_kj:+.1} kJ/mol）", temp_k),
            equation_text: String::new(),
            products: Vec::new(),
            spectator_formulas: spectators,
            missing_elements: Vec::new(),
            diagnostics: Vec::new(),
        });
    }

    let lhs_str = net_r_map.iter().filter(|(_, v)| **v > 1e-4).map(|(f, &v)| format!("{}{}", fmt_coeff(v), f)).collect::<Vec<_>>().join(" + ");
    let rhs_str = net_products.iter().map(|p| format!("{}{}", fmt_coeff(p.moles), p.formula)).collect::<Vec<_>>().join(" + ");
    let eq = format!("{lhs_str} -> {rhs_str}");
    let water_tag = if allow_water_reservoir && net_r_map.get("H2O").copied().unwrap_or(0.0) > 1e-4 {
        "（已自动偶联水相溶剂 H₂O）"
    } else {
        ""
    };
    Some(GemSolveResult {
        mode: "wasm_gem".to_string(),
        reacted: true,
        delta_g_kj,
        delta_h_kj,
        temp_k,
        summary_zh: format!("离线 GEM 自由能最小化{water_tag}（{temp_k:.0} K）：ΔrG ≈ {delta_g_kj:+.1} kJ/mol，ΔrH ≈ {delta_h_kj:+.1} kJ/mol"),
        equation_text: eq,
        products: net_products,
        spectator_formulas: spectators,
        missing_elements: Vec::new(),
        diagnostics: vec![format!("WASM/Rust GEM 同源线性规划求解（候选 {} 种{}）", n, if allow_water_reservoir { "，含水相溶剂池" } else { "" })],
    })
}

/// Solve an inorganic thermodynamic equilibrium problem using pure third-law GEM.
pub fn solve_inorganic_gem(req: &GemSolveRequest) -> GemSolveResult {
    let temp_k = req.temp_k.clamp(100.0, 6000.0);
    let pressure_bar = req.pressure_bar.clamp(1e-4, 1e4);
    let mut is_aqueous = matches!(req.solvent.trim().to_ascii_lowercase().as_str(), "water" | "aqueous" | "aq" | "h2o");
    let mut hno3_is_conc = false;
    let mut hno3_is_dilute = false;

    let mut reactant_elems: Vec<(String, BTreeMap<String, f64>, f64)> = Vec::new();
    let mut excess_flags: Vec<bool> = Vec::new();
    for r in &req.reactants {
        let t_low = r.title.to_lowercase();
        if (r.formula == "HNO3" || t_low.contains("硝酸")) && (t_low.contains("浓") || t_low.contains("conc") || t_low.contains("发烟")) {
            hno3_is_conc = true;
        }
        if (r.formula == "HNO3" || t_low.contains("硝酸")) && (t_low.contains("稀") || t_low.contains("dilute")) {
            hno3_is_dilute = true;
        }
        let Some(elems) = parse_formula_elements(&r.formula) else {
            continue;
        };
        let hill = hill_formula_from_elements(&elems);
        let moles = if r.moles > 1e-6 { r.moles } else { 1.0 };
        // Normalize hydrated HF(aq) (F.O / FH3O / H3OF) into HF + aqueous solvent flag
        if hill == "FH3O" || hill == "H3OF" || (t_low.contains("氢氟酸") && elems.contains_key("O")) {
            is_aqueous = true;
            if let Some(hf_elems) = parse_formula_elements("HF") {
                reactant_elems.push(("FH".to_string(), hf_elems, moles));
                excess_flags.push(r.is_excess);
            }
            if let Some(w_elems) = parse_formula_elements("H2O") {
                reactant_elems.push(("H2O".to_string(), w_elems, moles));
                excess_flags.push(false);
            }
            continue;
        }
        if t_low.contains("水溶液") || t_low.contains("氢氟酸") || t_low.contains("盐酸") {
            is_aqueous = true;
        }
        reactant_elems.push((hill, elems, moles));
        excess_flags.push(r.is_excess);
    }

    if reactant_elems.is_empty() {
        return GemSolveResult {
            mode: "wasm_gem".to_string(),
            reacted: false,
            delta_g_kj: 0.0,
            delta_h_kj: 0.0,
            temp_k,
            summary_zh: "未解析到有效无机反应物分子式".to_string(),
            equation_text: String::new(),
            products: Vec::new(),
            spectator_formulas: Vec::new(),
            missing_elements: Vec::new(),
            diagnostics: Vec::new(),
        };
    }

    // Scale excess-marked reactants (e.g. HF(足量), HNO3(足量), NaOH(足量)) so complexation isn't starved
    for (i, is_ex) in excess_flags.iter().enumerate() {
        if *is_ex {
            let f = reactant_elems[i].0.as_str();
            let min_cap = match f {
                "FH" | "HNO3" | "ClH" | "H2O4S" | "HNaO" | "HKO" => 6.0,
                _ => 4.0,
            };
            if reactant_elems[i].2 < min_cap {
                reactant_elems[i].2 = min_cap;
            }
        }
    }

    let has_water_reactant = reactant_elems.iter().any(|(h, _, _)| h == "H2O");
    let dry_res = run_single_gem_pass(
        &reactant_elems, &req.species_pool, temp_k, pressure_bar, is_aqueous, hno3_is_conc, hno3_is_dilute, false,
    );

    // Coupled aqueous solvent-reservoir GEM pass when solvent is water and H2O isn't already explicitly added
    if is_aqueous && !has_water_reactant {
        let dry_has_unstable = dry_res
            .as_ref()
            .map(|r| r.products.iter().any(|p| is_water_unstable_product(&p.formula)))
            .unwrap_or(false);
        if let Some(aq_res) = run_single_gem_pass(
            &reactant_elems, &req.species_pool, temp_k, pressure_bar, true, hno3_is_conc, hno3_is_dilute, true,
        ) {
            let aq_ok = aq_res.reacted && aq_res.missing_elements.is_empty();
            let dry_dg = dry_res.as_ref().filter(|r| r.reacted).map(|r| r.delta_g_kj).unwrap_or(0.0);
            if aq_ok && (dry_has_unstable || dry_res.as_ref().map(|r| !r.reacted).unwrap_or(true) || aq_res.delta_g_kj < dry_dg - 1.0) {
                return aq_res;
            }
        }
    }

    dry_res.unwrap_or_else(|| GemSolveResult {
        mode: "wasm_gem".to_string(),
        reacted: false,
        delta_g_kj: 0.0,
        delta_h_kj: 0.0,
        temp_k,
        summary_zh: "元素约束无可行的热力学相组合".to_string(),
        equation_text: String::new(),
        products: Vec::new(),
        spectator_formulas: Vec::new(),
        missing_elements: Vec::new(),
        diagnostics: Vec::new(),
    })
}

/// Jenkins–Glasser Volume-Based Thermodynamics (VBT) 离子描述：
/// 只需给定化学式、电荷 z、计量数 nu（以及可选实验体积 nm³ 与气相生成焓 kJ/mol），
/// 即可对库外任意新型多聚阳离子盐 / 弱配位阴离子盐（如 S₁₉(AsF₆)₂、[S₂₀][B₁₂Cl₁₂]）
/// 实时估算晶格势能 U_POT、固态标准熵 S°(298 K) 与固态生成自由能，并输出为 GEM 候选物种。
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VbtIonSpec {
    pub formula: String,
    pub charge: i32,
    pub count: u32,
    /// 可选实测/DFT 分子体积 (nm³)；为空时按 Bondi 范德华原子体积自动估算
    #[serde(default)]
    pub volume_nm3: Option<f64>,
    /// 可选气相离子标准生成焓 ΔfH°(g, 298 K) (kJ/mol)
    #[serde(default)]
    pub gas_hf_kj: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VbtSaltRequest {
    pub salt_formula: String,
    pub ions: Vec<VbtIonSpec>,
    /// 可选温度 (K)，默认 298.15
    #[serde(default = "default_temp")]
    pub temp_k: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VbtSaltEstimate {
    pub formula_ascii: String,
    pub formula_unit_volume_nm3: f64,
    pub ionic_strength_factor: f64,
    pub u_pot_kj: f64,
    pub lattice_enthalpy_kj: f64,
    pub s_298_j: f64,
    pub cp_298_j: f64,
    pub hf_298_kj: Option<f64>,
    pub gf_298_kj: Option<f64>,
    pub gem_species: Option<GemThermoSpecies>,
}

fn bondi_vdw_volume_nm3(el: &str) -> f64 {
    // 经验固态有效原子体积增量 (nm³ / atom，参考 Hofmann 2002 / Jenkins & Glasser VBT)
    match el {
        "H" => 0.0051,
        "B" => 0.0132,
        "C" => 0.0139,
        "N" => 0.0118,
        "O" => 0.0114,
        "F" => 0.0112,
        "Na" => 0.0120,
        "K" => 0.0220,
        "Al" => 0.0200,
        "Si" => 0.0245,
        "P" => 0.0235,
        "S" => 0.0252,
        "Cl" => 0.0258,
        "As" => 0.0290,
        "Se" => 0.0303,
        "Br" => 0.0327,
        "Sb" => 0.0365,
        "Te" => 0.0385,
        "I" => 0.0423,
        "Xe" => 0.0440,
        "Au" | "Pt" | "Pd" | "Ir" | "Os" => 0.0240,
        _ => 0.0220,
    }
}

/// 根据元素组成估算单个离子的固态有效体积 (nm³)
pub fn estimate_ion_volume_nm3(formula: &str) -> f64 {
    let cleaned = formula
        .trim()
        .trim_end_matches(|c: char| c == '+' || c == '-' || c.is_ascii_digit() && formula.ends_with(['+', '-']));
    // 去掉尾部电荷标记如 2+, 2-, +, -
    let stripped = cleaned
        .trim_end_matches(['+', '-'])
        .trim_end_matches(|c: char| c.is_ascii_digit() && (formula.ends_with('+') || formula.ends_with('-')));
    let Some(elems) = parse_formula_elements(stripped) else {
        return 0.05;
    };
    let v: f64 = elems
        .iter()
        .map(|(el, &cnt)| bondi_vdw_volume_nm3(el) * cnt)
        .sum();
    v.max(0.01)
}

/// Jenkins–Glasser 通用体积热力学（VBT）求解：
/// - 晶格势能 U_POT (kJ/mol):
///   * 1:1 盐: U_POT = 2 * (117.3 / V_m^(1/3) + 51.9)
///   * 1:2 / 2:1 盐: U_POT = 6 * (133.5 / V_m^(1/3) + 60.9) / 3  => |z+ z-| * nu * (alpha/V^(1/3) + beta)
///   * 通用多离子盐 (Jenkins-Glasser 2000, Inorg. Chem. 39, 3689):
///     U_POT = 2 * I * (alpha_g / V_m^(1/3) + beta_g), 其中 I = 0.5 * Σ nu_i * z_i^2
/// - 固态标准熵 S°_298 (J·mol⁻¹·K⁻¹): S°_298 = 1360 * V_m + 15
/// - 固态热容估算 Cp_298 (J·mol⁻¹·K⁻¹): 约 25 * 总原子数（Dulong–Petit / Neumann–Kopp 近似）
pub fn estimate_vbt_salt_thermo(req: &VbtSaltRequest) -> VbtSaltEstimate {
    let mut v_m = 0.0;
    let mut ionic_strength = 0.0;
    let mut sum_gas_hf = 0.0;
    let mut all_gas_hf = !req.ions.is_empty();
    let mut total_ions = 0u32;

    for ion in &req.ions {
        let vol = ion
            .volume_nm3
            .filter(|v| v.is_finite() && *v > 0.0)
            .unwrap_or_else(|| estimate_ion_volume_nm3(&ion.formula));
        v_m += vol * (ion.count as f64);
        ionic_strength += 0.5 * (ion.count as f64) * ((ion.charge * ion.charge) as f64);
        total_ions += ion.count;
        if let Some(hf) = ion.gas_hf_kj {
            sum_gas_hf += hf * (ion.count as f64);
        } else {
            all_gas_hf = false;
        }
    }
    v_m = v_m.max(0.02);
    let v_cbrt = v_m.cbrt();

    // 针对常见 MX / MX2 / M2X / MX(2:2) 采用 Jenkins (1999) 精确回归系数；更复杂多盐回退通用系数
    let u_pot_kj = if req.ions.len() == 2 {
        let z1 = req.ions[0].charge.abs();
        let z2 = req.ions[1].charge.abs();
        let nu = (req.ions[0].count + req.ions[1].count) as f64;
        let (alpha, beta) = match (z1.min(z2), z1.max(z2)) {
            (1, 1) => (117.3, 51.9),
            (1, 2) => (133.5, 60.9),
            (2, 2) => (101.6, 91.5),
            _ => (117.3, 51.9),
        };
        ((z1 * z2) as f64) * nu * (alpha / v_cbrt + beta)
    } else {
        // Glasser–Jenkins 通用多离子盐公式 (alpha' = 138.7, beta' = 27.6)
        2.0 * ionic_strength.max(1.0) * (138.7 / v_cbrt + 27.6)
    };

    // 晶格焓 ΔH_L = U_POT + [Σ n_i (s_i/2 - 2)] * RT (非单原子多原子离子通常取 ~ +2*RT 每离子)
    let rt = R_KJ_MOL_K * req.temp_k.clamp(100.0, 2000.0);
    let lattice_enthalpy_kj = u_pot_kj + (total_ions as f64) * 2.0 * rt;

    // Jenkins–Glasser 固态标准熵 S°_298 = 1360 * V_m + 15 (J/(mol·K))
    let s_298_j = (1360.0 * v_m + 15.0).max(30.0);

    let elems_opt = parse_formula_elements(&req.salt_formula);
    let formula_ascii = elems_opt
        .as_ref()
        .map(hill_formula_from_elements)
        .unwrap_or_else(|| req.salt_formula.clone());
    let total_atoms: f64 = elems_opt
        .as_ref()
        .map(|m| m.values().sum())
        .unwrap_or(total_ions as f64 * 4.0);
    let cp_298_j = (total_atoms * 22.0).max(40.0);

    let (hf_298_kj, gf_298_kj, gem_species) = if all_gas_hf {
        let hf = sum_gas_hf - lattice_enthalpy_kj;
        let (_, gf) = eval_third_law_kj(hf, s_298_j, cp_298_j, req.temp_k);
        let sp = GemThermoSpecies {
            formula_ascii: formula_ascii.clone(),
            phase: "condensed".to_string(),
            hf_298_kj: (hf * 10.0).round() / 10.0,
            s_298_j: (s_298_j * 10.0).round() / 10.0,
            cp_298_j: (cp_298_j * 10.0).round() / 10.0,
            t_min_k: 150.0,
            t_max_k: 1000.0,
        };
        (
            Some((hf * 10.0).round() / 10.0),
            Some((gf * 10.0).round() / 10.0),
            Some(sp),
        )
    } else {
        (None, None, None)
    };

    VbtSaltEstimate {
        formula_ascii,
        formula_unit_volume_nm3: (v_m * 10000.0).round() / 10000.0,
        ionic_strength_factor: ionic_strength,
        u_pot_kj: (u_pot_kj * 10.0).round() / 10.0,
        lattice_enthalpy_kj: (lattice_enthalpy_kj * 10.0).round() / 10.0,
        s_298_j: (s_298_j * 10.0).round() / 10.0,
        cp_298_j: (cp_298_j * 10.0).round() / 10.0,
        hf_298_kj,
        gf_298_kj,
        gem_species,
    }
}


pub mod equilibrium;
pub use equilibrium::*;

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_pool() -> Vec<GemThermoSpecies> {
        vec![
            GemThermoSpecies { formula_ascii: "S".into(), phase: "c".into(), hf_298_kj: 0.0, s_298_j: 32.05, cp_298_j: 22.6, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "AsF5".into(), phase: "g".into(), hf_298_kj: -1236.8, s_298_j: 317.4, cp_298_j: 97.5, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "AsF3".into(), phase: "c".into(), hf_298_kj: -821.3, s_298_j: 181.2, cp_298_j: 126.6, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "SF4".into(), phase: "g".into(), hf_298_kj: -763.2, s_298_j: 299.6, cp_298_j: 77.6, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "SF6".into(), phase: "g".into(), hf_298_kj: -1220.5, s_298_j: 291.5, cp_298_j: 97.0, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "As2F12S19".into(), phase: "c".into(), hf_298_kj: -3191.0, s_298_j: 820.0, cp_298_j: 520.0, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "As2F12S8".into(), phase: "c".into(), hf_298_kj: -3158.0, s_298_j: 510.0, cp_298_j: 320.0, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "As2F12S4".into(), phase: "c".into(), hf_298_kj: -3114.0, s_298_j: 395.0, cp_298_j: 250.0, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "Au".into(), phase: "c".into(), hf_298_kj: 0.0, s_298_j: 47.4, cp_298_j: 25.4, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "Cl2".into(), phase: "g".into(), hf_298_kj: 0.0, s_298_j: 223.1, cp_298_j: 33.9, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "AuCl3".into(), phase: "c".into(), hf_298_kj: -117.6, s_298_j: 148.1, cp_298_j: 94.8, t_min_k: 200.0, t_max_k: 1500.0 },
        ]
    }

    #[test]
    fn test_s_plus_asf5_stoichiometry_branching_via_gem() {
        // 19 S + 3 AsF5 -> S19(AsF6)2 + AsF3
        let r19 = solve_inorganic_gem(&GemSolveRequest {
            reactants: vec![
                GemReactantInput { formula: "S".into(), moles: 19.0, title: "硫".into(), is_excess: false },
                GemReactantInput { formula: "AsF5".into(), moles: 3.0, title: "五氟化砷".into(), is_excess: false },
            ],
            temp_k: 298.15,
            pressure_bar: 1.0,
            solvent: "neat".into(),
            species_pool: sample_pool(),
        });
        assert!(r19.reacted, "19 S + 3 AsF5 should react: {:?}", r19);
        assert!(r19.products.iter().any(|p| p.formula == "As2F12S19" && (p.moles - 1.0).abs() < 1e-2));
        assert!(r19.products.iter().any(|p| p.formula == "AsF3" && (p.moles - 1.0).abs() < 1e-2));

        // 8 S + 3 AsF5 -> S8(AsF6)2 + AsF3
        let r8 = solve_inorganic_gem(&GemSolveRequest {
            reactants: vec![
                GemReactantInput { formula: "S".into(), moles: 8.0, title: "硫".into(), is_excess: false },
                GemReactantInput { formula: "AsF5".into(), moles: 3.0, title: "五氟化砷".into(), is_excess: false },
            ],
            temp_k: 298.15,
            pressure_bar: 1.0,
            solvent: "neat".into(),
            species_pool: sample_pool(),
        });
        assert!(r8.reacted);
        assert!(r8.products.iter().any(|p| p.formula == "As2F12S8" && (p.moles - 1.0).abs() < 1e-2));

        // 4 S + 3 AsF5 -> S4(AsF6)2 + AsF3
        let r4 = solve_inorganic_gem(&GemSolveRequest {
            reactants: vec![
                GemReactantInput { formula: "S".into(), moles: 4.0, title: "硫".into(), is_excess: false },
                GemReactantInput { formula: "AsF5".into(), moles: 3.0, title: "五氟化砷".into(), is_excess: false },
            ],
            temp_k: 298.15,
            pressure_bar: 1.0,
            solvent: "neat".into(),
            species_pool: sample_pool(),
        });
        assert!(r4.reacted);
        assert!(r4.products.iter().any(|p| p.formula == "As2F12S4" && (p.moles - 1.0).abs() < 1e-2));
    }

    #[test]
    fn polycationic_chalcogen_hexafluoroarsenates_have_no_extra_h() {
        for (expected_formula, expected_mw) in [
            ("As2F12S4", 506.08_f64),
            ("As2F12Se4", 693.66_f64),
            ("As2F12Te4", 888.22_f64),
        ] {
            let smi = synthesize_inorganic_smiles(expected_formula)
                .expect("formula must have SMILES");
            let g = crate::smiles::parse_smiles(&smi, expected_formula)
                .expect("chalcogen salt SMILES must parse");
            let sum = crate::descriptors::compute_summary(&g);
            assert_eq!(sum.formula, expected_formula, "formula mismatch for {expected_formula}");
            assert!(
                (sum.mol_weight - expected_mw).abs() < 1.5,
                "MW mismatch for {expected_formula}: got {}",
                sum.mol_weight
            );
        }
    }

    #[test]
    fn test_missing_element_graceful_exit() {
        let res = solve_inorganic_gem(&GemSolveRequest {
            reactants: vec![
                GemReactantInput { formula: "XeF4".into(), moles: 1.0, title: "XeF4".into(), is_excess: false },
            ],
            temp_k: 298.15,
            pressure_bar: 1.0,
            solvent: "neat".into(),
            species_pool: sample_pool(),
        });
        assert!(!res.reacted);
        assert!(res.missing_elements.contains(&"Xe".to_string()));
        assert!(res.summary_zh.contains("暂缺元素"));
    }

    #[test]
    fn test_vbt_jenkins_glasser_polyatomic_sulfur_salts() {
        // S19(AsF6)2: 1 个 S19^2+ + 2 个 AsF6^-
        let s19 = estimate_vbt_salt_thermo(&VbtSaltRequest {
            salt_formula: "S19(AsF6)2".into(),
            ions: vec![
                VbtIonSpec { formula: "S19".into(), charge: 2, count: 1, volume_nm3: None, gas_hf_kj: Some(1520.0) },
                VbtIonSpec { formula: "AsF6".into(), charge: -1, count: 2, volume_nm3: Some(0.110), gas_hf_kj: Some(-1750.0) },
            ],
            temp_k: 298.15,
        });
        assert_eq!(s19.formula_ascii, "As2F12S19");
        assert!(s19.u_pot_kj > 1000.0 && s19.u_pot_kj < 1800.0, "U_POT out of physical range: {}", s19.u_pot_kj);
        assert!(s19.s_298_j > 700.0 && s19.s_298_j < 1200.0, "S298 out of physical range: {}", s19.s_298_j);
        assert!(s19.gem_species.is_some());

        // 2025 年新发现的大阴离子稳定化盐 [S20][B12Cl12]: 阴离子体积更大 -> U_POT 低于较小反离子，但 S20^2+ 与大阴离子晶格匹配
        let s20 = estimate_vbt_salt_thermo(&VbtSaltRequest {
            salt_formula: "S20B12Cl12".into(),
            ions: vec![
                VbtIonSpec { formula: "S20".into(), charge: 2, count: 1, volume_nm3: None, gas_hf_kj: None },
                VbtIonSpec { formula: "B12Cl12".into(), charge: -2, count: 1, volume_nm3: None, gas_hf_kj: None },
            ],
            temp_k: 298.15,
        });
        assert_eq!(s20.formula_ascii, "B12Cl12S20");
        assert!(s20.formula_unit_volume_nm3 > s19.formula_unit_volume_nm3);
        assert!(s20.u_pot_kj > 1200.0 && s20.u_pot_kj < 2000.0);
    }

    #[test]
    fn test_synthesize_inorganic_smiles_general() {
        let cases = [
            ("Na2SiO3", "[Na+].[Na+].[O-][Si](=O)[O-]"),
            ("Na2O3Si", "[Na+].[Na+].[O-][Si](=O)[O-]"),
            ("Fe(NO3)3", "[Fe+3].[O-][N+](=O)[O-].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"),
            ("FeN3O9", "[Fe+3].[O-][N+](=O)[O-].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"),
            ("NaAlO2", "[Na+].[O-][Al]=O"),
            ("AlNaO2", "[Na+].[O-][Al]=O"),
            ("H2SiF6", "[H+].[H+].F[Si-2](F)(F)(F)(F)F"),
            ("F6H2Si", "[H+].[H+].F[Si-2](F)(F)(F)(F)F"),
            ("Fe3O4", "[Fe+2].[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[O-2]"),
            ("Na2S2O3", "[Na+].[Na+].[O-]S(=O)(=S)[O-]"),
            ("Fe(OH)3", "O[Fe](O)O"),
            ("FeH3O3", "O[Fe](O)O"),
            ("Na2ZnO2", "[Na+].[Na+].[O-][Zn][O-]"),
            ("Al2(SO4)3", "[Al+3].[Al+3].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-]"),
        ];
        for (f, expected) in cases {
            assert_eq!(synthesize_inorganic_smiles(f).as_deref(), Some(expected), "formula={f}");
        }
    }

    #[test]
    fn test_aqueous_gem_couples_water_and_excludes_nah() {
        let mut pool = sample_pool();
        pool.extend([
            GemThermoSpecies { formula_ascii: "Si".into(), phase: "c".into(), hf_298_kj: 0.0, s_298_j: 18.8, cp_298_j: 20.0, t_min_k: 200.0, t_max_k: 3000.0 },
            GemThermoSpecies { formula_ascii: "HNaO".into(), phase: "c".into(), hf_298_kj: -425.6, s_298_j: 64.5, cp_298_j: 59.5, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "H2O".into(), phase: "c".into(), hf_298_kj: -285.8, s_298_j: 69.9, cp_298_j: 75.3, t_min_k: 200.0, t_max_k: 600.0 },
            GemThermoSpecies { formula_ascii: "H2".into(), phase: "g".into(), hf_298_kj: 0.0, s_298_j: 130.7, cp_298_j: 28.8, t_min_k: 200.0, t_max_k: 6000.0 },
            GemThermoSpecies { formula_ascii: "Na2O3Si".into(), phase: "c".into(), hf_298_kj: -1561.4, s_298_j: 113.8, cp_298_j: 111.8, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "HNa".into(), phase: "c".into(), hf_298_kj: -56.4, s_298_j: 40.0, cp_298_j: 36.4, t_min_k: 200.0, t_max_k: 1500.0 },
            GemThermoSpecies { formula_ascii: "O2Si".into(), phase: "c".into(), hf_298_kj: -910.7, s_298_j: 41.5, cp_298_j: 44.4, t_min_k: 200.0, t_max_k: 3000.0 },
        ]);
        let res = solve_inorganic_gem(&GemSolveRequest {
            reactants: vec![
                GemReactantInput { formula: "Si".into(), moles: 1.0, title: "硅".into(), is_excess: false },
                GemReactantInput { formula: "NaOH".into(), moles: 2.0, title: "氢氧化钠".into(), is_excess: false },
            ],
            temp_k: 298.15,
            pressure_bar: 1.0,
            solvent: "water".into(),
            species_pool: pool,
        });
        assert!(res.reacted, "Si + NaOH in water should react: {:?}", res);
        assert!(res.products.iter().any(|p| p.formula == "Na2O3Si"), "missing Na2SiO3: {:?}", res.products);
        assert!(res.products.iter().any(|p| p.formula == "H2"), "missing H2: {:?}", res.products);
        assert!(!res.products.iter().any(|p| p.formula == "HNa"), "must NEVER emit NaH in water: {:?}", res.products);
    }
}
