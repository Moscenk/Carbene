//! Pure-Rust experimental spectroscopy parser (JCAMP-DX / CSV), peak matching,
//! HRMS fine isotope pattern convolution, and exact-mass reverse formula solver.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

const ELECTRON_MASS: f64 = 0.000_548_58;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpecPointCore {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExperimentalSpectrumCore {
    pub title: String,
    pub modality: String, // "hnmr" | "cnmr" | "ir"
    pub x_unit: String,
    pub y_unit: String,
    pub points: Vec<SpecPointCore>,
    pub raw_format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpectrumMatchPairCore {
    pub exp_x: f64,
    pub pred_x: f64,
    pub delta: f64,
    pub assignment: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolventImpurityHitCore {
    pub exp_x: f64,
    pub solvent_name: String,
    pub delta: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PredPeakInput {
    pub x: f64,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpectrumComparisonCore {
    pub modality: String,
    pub match_score_pct: u32,
    pub matched: Vec<SpectrumMatchPairCore>,
    pub unmatched_pred_x: Vec<f64>,
    pub unmatched_exp_x: Vec<f64>,
    pub solvent_residues: Vec<SolventImpurityHitCore>,
    pub summary_zh: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IsotopePeakCore {
    pub nominal_offset: i32,
    pub label: String,
    pub mz: f64,
    pub rel_intensity_pct: f64,
    pub abs_prob_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HrmsResultCore {
    pub formula: String,
    pub adduct_label: String,
    pub monoisotopic_neutral_mass: f64,
    pub monoisotopic_mz: f64,
    pub base_peak_mz: f64,
    pub rdb: f64,
    pub peaks: Vec<IsotopePeakCore>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormulaMassCandidateCore {
    pub formula: String,
    pub exact_mz: f64,
    pub ppm_error: f64,
    pub rdb: f64,
}

fn normalize_points(mut pts: Vec<SpecPointCore>, modality: &str, y_units: &str) -> Vec<SpecPointCore> {
    if pts.is_empty() {
        return Vec::new();
    }
    pts.sort_by(|a, b| b.x.partial_cmp(&a.x).unwrap_or(std::cmp::Ordering::Equal));
    let mut ys: Vec<f64> = pts.iter().map(|p| p.y).collect();
    let max_y = ys.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let min_y = ys.iter().copied().fold(f64::INFINITY, f64::min);
    if modality == "ir"
        && (y_units.contains("TRANSMITTANCE")
            || (max_y > 50.0 && min_y < 40.0 && ys.first().copied().unwrap_or(0.0) > 70.0))
    {
        let top = if max_y <= 1.2 { 1.0 } else { 100.0 };
        for v in &mut ys {
            *v = (top - *v).max(0.0);
        }
    }
    let hi = ys.iter().copied().fold(1e-9_f64, f64::max);
    let lo = ys.iter().copied().fold(0.0_f64, f64::min);
    let span = (hi - lo).max(1e-9);
    pts.into_iter()
        .enumerate()
        .map(|(i, p)| SpecPointCore {
            x: (p.x * 1000.0).round() / 1000.0,
            y: (((ys[i] - lo) / span) * 1000.0).round() / 10.0,
        })
        .collect()
}

pub fn parse_experimental_spectrum_core(content: &str, file_name: &str) -> ExperimentalSpectrumCore {
    let trimmed = content.trim();
    let is_jcamp = trimmed.lines().any(|l| {
        let t = l.trim();
        t.starts_with("##") && t.contains('=')
    });
    if is_jcamp {
        let mut title = file_name.to_string();
        let mut data_type = String::new();
        let mut x_units = String::new();
        let mut y_units = String::new();
        let (mut first_x, mut last_x, mut n_pts) = (f64::NAN, f64::NAN, f64::NAN);
        let (mut xf, mut yf) = (1.0_f64, 1.0_f64);
        let mut mode = 0u8; // 0 none, 1 xydata, 2 peaktable
        let mut pts = Vec::new();
        for raw_line in trimmed.lines() {
            let line = raw_line.trim();
            if line.is_empty() || line.starts_with("$$") {
                continue;
            }
            if let Some(rest) = line.strip_prefix("##") {
                let (k_raw, v_raw) = rest.split_once('=').unwrap_or((rest, ""));
                let key = k_raw.trim().to_ascii_uppercase();
                let val = v_raw.trim();
                match key.as_str() {
                    "END" => break,
                    "TITLE" if !val.is_empty() => title = val.to_string(),
                    "DATA TYPE" => data_type = val.to_ascii_uppercase(),
                    "XUNITS" => x_units = val.to_ascii_uppercase(),
                    "YUNITS" => y_units = val.to_ascii_uppercase(),
                    "FIRSTX" => first_x = val.parse().unwrap_or(f64::NAN),
                    "LASTX" => last_x = val.parse().unwrap_or(f64::NAN),
                    "NPOINTS" => n_pts = val.parse().unwrap_or(f64::NAN),
                    "XFACTOR" => {
                        if let Ok(v) = val.parse::<f64>() {
                            if v.is_finite() && v != 0.0 {
                                xf = v;
                            }
                        }
                    }
                    "YFACTOR" => {
                        if let Ok(v) = val.parse::<f64>() {
                            if v.is_finite() && v != 0.0 {
                                yf = v;
                            }
                        }
                    }
                    "XYDATA" => mode = 1,
                    "PEAK TABLE" => mode = 2,
                    _ => mode = 0,
                }
                continue;
            }
            if mode == 2 {
                for ch in line.split(|c| c == ';' || c == '\t') {
                    let nums: Vec<f64> = ch
                        .split(|c: char| c.is_whitespace() || c == ',')
                        .filter_map(|t| t.parse::<f64>().ok())
                        .filter(|v| v.is_finite())
                        .collect();
                    if nums.len() >= 2 {
                        pts.push(SpecPointCore { x: nums[0] * xf, y: nums[1] * yf });
                    }
                }
            } else if mode == 1 {
                let nums: Vec<f64> = line
                    .split(|c: char| c.is_whitespace() || c == ',' || c == ';')
                    .filter_map(|t| t.parse::<f64>().ok())
                    .filter(|v| v.is_finite())
                    .collect();
                if nums.len() >= 2 {
                    let start_x = nums[0] * xf;
                    let step_x = if first_x.is_finite() && last_x.is_finite() && n_pts.is_finite() && n_pts > 1.0 {
                        (last_x - first_x) / (n_pts - 1.0)
                    } else {
                        -0.02
                    };
                    for (k, &yv) in nums[1..].iter().enumerate() {
                        pts.push(SpecPointCore { x: start_x + k as f64 * step_x, y: yv * yf });
                    }
                }
            }
        }
        let max_x = pts.iter().map(|p| p.x).fold(f64::NEG_INFINITY, f64::max);
        let max_x = if max_x.is_finite() { max_x } else { 10.0 };
        let modality = if data_type.contains("INFRARED") || x_units.contains("1/CM") || max_x > 350.0 {
            "ir"
        } else if max_x > 25.0 {
            "cnmr"
        } else {
            "hnmr"
        };
        let normalized = normalize_points(pts, modality, &y_units);
        return ExperimentalSpectrumCore {
            title,
            modality: modality.to_string(),
            x_unit: if modality == "ir" { "cm⁻¹" } else { "ppm" }.to_string(),
            y_unit: if modality == "ir" { "Absorbance %" } else { "Rel. Intensity" }.to_string(),
            points: normalized,
            raw_format: "jcamp-dx".to_string(),
        };
    }

    let mut pts = Vec::new();
    for raw_line in trimmed.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let nums: Vec<f64> = line
            .split(|c: char| c.is_whitespace() || c == ',' || c == ';')
            .filter_map(|t| t.parse::<f64>().ok())
            .filter(|v| v.is_finite())
            .collect();
        if nums.len() >= 2 {
            pts.push(SpecPointCore { x: nums[0], y: nums[1] });
        }
    }
    let max_x = pts.iter().map(|p| p.x).fold(f64::NEG_INFINITY, f64::max);
    let max_x = if max_x.is_finite() { max_x } else { 10.0 };
    let modality = if max_x > 350.0 { "ir" } else if max_x > 25.0 { "cnmr" } else { "hnmr" };
    ExperimentalSpectrumCore {
        title: file_name.to_string(),
        modality: modality.to_string(),
        x_unit: if modality == "ir" { "cm⁻¹" } else { "ppm" }.to_string(),
        y_unit: "Rel. Intensity".to_string(),
        points: normalize_points(pts, modality, ""),
        raw_format: "csv".to_string(),
    }
}

fn pick_local_peaks(points: &[SpecPointCore], threshold: f64) -> Vec<f64> {
    if points.is_empty() {
        return Vec::new();
    }
    if points.len() <= 3 {
        return points.iter().filter(|p| p.y >= threshold).map(|p| p.x).collect();
    }
    let mut peaks: Vec<f64> = Vec::new();
    for i in 1..(points.len() - 1) {
        if points[i].y >= threshold && points[i].y >= points[i - 1].y && points[i].y >= points[i + 1].y {
            if peaks.last().map(|&prev| (prev - points[i].x).abs() > 0.08).unwrap_or(true) {
                peaks.push(points[i].x);
            }
        }
    }
    if peaks.is_empty() {
        for p in points {
            if p.y >= threshold {
                peaks.push(p.x);
            }
        }
    }
    peaks
}

pub fn compare_spectra_core(
    pred_list: &[PredPeakInput],
    exp_points: &[SpecPointCore],
    mode: &str,
) -> SpectrumComparisonCore {
    let tol = match mode {
        "hnmr" => 0.35,
        "cnmr" => 5.0,
        _ => 40.0,
    };
    let exp_peaks = pick_local_peaks(exp_points, 10.0);
    let mut used = HashSet::new();
    let mut matched = Vec::new();
    let mut unmatched_pred_x = Vec::new();

    for pred in pred_list {
        let mut best_idx: Option<usize> = None;
        let mut best_d = f64::INFINITY;
        for (i, &ex) in exp_peaks.iter().enumerate() {
            if used.contains(&i) {
                continue;
            }
            let d = (ex - pred.x).abs();
            if d <= tol && d < best_d {
                best_d = d;
                best_idx = Some(i);
            }
        }
        if let Some(bi) = best_idx {
            used.insert(bi);
            matched.push(SpectrumMatchPairCore {
                exp_x: exp_peaks[bi],
                pred_x: pred.x,
                delta: ((exp_peaks[bi] - pred.x) * 100.0).round() / 100.0,
                assignment: pred.label.clone(),
            });
        } else {
            unmatched_pred_x.push(pred.x);
        }
    }

    const SOLVENTS: &[(&str, &[f64], &[f64])] = &[
        ("CDCl₃ 残余 CHCl₃", &[7.26], &[77.16]),
        ("H₂O 痕量水 (CDCl₃ / DMSO)", &[1.56, 3.33], &[]),
        ("DMSO-d₆ 残余峰", &[2.50], &[39.52]),
        ("乙酸乙酯 (EtOAc)", &[4.12, 2.05, 1.26], &[171.36, 60.49, 21.04, 14.19]),
        ("二氯甲烷 (DCM)", &[5.30], &[53.52]),
        ("丙酮 (Acetone)", &[2.17], &[207.07, 30.92]),
        ("甲醇 (MeOH)", &[3.49, 1.09], &[50.41]),
        ("THF", &[3.76, 1.85], &[67.97, 25.62]),
        ("硅油真空脂 (Grease)", &[0.07], &[1.04]),
    ];

    let mut unmatched_exp_x = Vec::new();
    let mut solvent_residues = Vec::new();
    for (i, &xv) in exp_peaks.iter().enumerate() {
        if used.contains(&i) {
            continue;
        }
        let mut hit = None;
        if mode == "hnmr" || mode == "cnmr" {
            let stol = if mode == "hnmr" { 0.12 } else { 1.5 };
            for &(name, h_refs, c_refs) in SOLVENTS {
                let refs = if mode == "hnmr" { h_refs } else { c_refs };
                for &r in refs {
                    if (xv - r).abs() <= stol {
                        hit = Some(SolventImpurityHitCore {
                            exp_x: xv,
                            solvent_name: name.to_string(),
                            delta: ((xv - r) * 100.0).round() / 100.0,
                        });
                        break;
                    }
                }
                if hit.is_some() {
                    break;
                }
            }
        }
        if let Some(sh) = hit {
            solvent_residues.push(sh);
        } else {
            unmatched_exp_x.push(xv);
        }
    }

    let recall = if !pred_list.is_empty() { matched.len() as f64 / pred_list.len() as f64 } else { 0.0 };
    let clean_exp = (exp_peaks.len().saturating_sub(solvent_residues.len())).max(1) as f64;
    let prec = matched.len() as f64 / clean_exp;
    let f1 = if recall + prec > 0.0 { 2.0 * recall * prec / (recall + prec) } else { 0.0 };
    let pct = (f1 * 100.0).round().clamp(0.0, 100.0) as u32;
    let mut summary = format!(
        "共识别 {} 个实测峰，匹配 {}/{} 个预测信号（综合匹配度 {pct}%）",
        exp_peaks.len(), matched.len(), pred_list.len()
    );
    if !solvent_residues.is_empty() {
        summary.push_str(&format!("；自动检出 {} 个溶剂/水痕峰", solvent_residues.len()));
    }
    SpectrumComparisonCore {
        modality: mode.to_string(),
        match_score_pct: pct,
        matched,
        unmatched_pred_x,
        unmatched_exp_x,
        solvent_residues,
        summary_zh: summary,
    }
}

fn isotopes_for(sym: &str) -> &'static [(i32, f64, f64)] {
    match sym {
        "H" => &[(0, 1.007825032, 0.999885), (1, 2.014101778, 0.000115)],
        "B" => &[(0, 10.0129369, 0.199), (1, 11.0093054, 0.801)],
        "C" => &[(0, 12.0, 0.9893), (1, 13.003354835, 0.0107)],
        "N" => &[(0, 14.003074004, 0.99636), (1, 15.000108899, 0.00364)],
        "O" => &[(0, 15.99491462, 0.99757), (1, 16.999131757, 0.00038), (2, 17.999159613, 0.00205)],
        "F" => &[(0, 18.998403163, 1.0)],
        "Na" => &[(0, 22.989769282, 1.0)],
        "Si" => &[(0, 27.976926535, 0.92223), (1, 28.976494665, 0.04685), (2, 29.973770136, 0.03092)],
        "P" => &[(0, 30.973761998, 1.0)],
        "S" => &[(0, 31.972071174, 0.9499), (1, 32.97145891, 0.0075), (2, 33.96786701, 0.0425)],
        "Cl" => &[(0, 34.968852682, 0.7576), (2, 36.965902602, 0.2424)],
        "K" => &[(0, 38.963706486, 0.93258), (2, 40.961825258, 0.06730)],
        "Fe" => &[(0, 53.939609, 0.05845), (2, 55.9349363, 0.91754), (3, 56.9353928, 0.02119)],
        "Cu" => &[(0, 62.9295977, 0.6915), (2, 64.9277897, 0.3085)],
        "Br" => &[(0, 78.9183376, 0.5069), (2, 80.9162897, 0.4931)],
        "Pd" => &[(0, 103.90403, 0.1114), (1, 104.90508, 0.2233), (2, 105.90348, 0.2733), (4, 107.90389, 0.2646), (6, 109.90517, 0.1172)],
        "I" => &[(0, 126.9044719, 1.0)],
        "Pt" => &[(0, 193.96268, 0.3286), (1, 194.96479, 0.3378), (2, 195.96495, 0.2521), (4, 197.96789, 0.0736)],
        _ => &[],
    }
}

fn adduct_info(id: &str) -> (&'static str, f64, f64, &'static [(&'static str, i32)]) {
    match id {
        "M+Na" => ("[M+Na]⁺", 1.0, 22.98976928 - ELECTRON_MASS, &[("Na", 1)]),
        "M+K" => ("[M+K]⁺", 1.0, 38.96370649 - ELECTRON_MASS, &[("K", 1)]),
        "M+NH4" => ("[M+NH₄]⁺", 1.0, 18.034374 - ELECTRON_MASS, &[("N", 1), ("H", 4)]),
        "M+" => ("[M]⁺• (EI/APCI)", 1.0, -ELECTRON_MASS, &[]),
        "M-H" => ("[M-H]⁻", 1.0, -1.007825032 + ELECTRON_MASS, &[]),
        "M+Cl" => ("[M+Cl]⁻", 1.0, 34.96885268 + ELECTRON_MASS, &[("Cl", 1)]),
        "M+HCOO" => ("[M+HCOO]⁻", 1.0, 44.997654 + ELECTRON_MASS, &[("C", 1), ("H", 1), ("O", 2)]),
        "M+2H" => ("[M+2H]²⁺", 2.0, 2.0 * (1.007825032 - ELECTRON_MASS), &[("H", 2)]),
        _ => ("[M+H]⁺", 1.0, 1.007825032 - ELECTRON_MASS, &[("H", 1)]),
    }
}

fn format_hill(counts: &HashMap<String, i32>) -> String {
    let mut out = String::new();
    let has_c = counts.get("C").copied().unwrap_or(0) > 0;
    if has_c {
        let cc = counts.get("C").copied().unwrap_or(0);
        out.push_str(&if cc == 1 { "C".to_string() } else { format!("C{cc}") });
        let hc = counts.get("H").copied().unwrap_or(0);
        if hc > 0 {
            out.push_str(&if hc == 1 { "H".to_string() } else { format!("H{hc}") });
        }
    }
    let mut keys: Vec<&String> = counts.keys().collect();
    keys.sort();
    for k in keys {
        if has_c && (k == "C" || k == "H") {
            continue;
        }
        let n = counts.get(k).copied().unwrap_or(0);
        if n > 0 {
            out.push_str(&if n == 1 { k.clone() } else { format!("{k}{n}") });
        }
    }
    out
}

fn compute_rdb(counts: &HashMap<String, i32>) -> f64 {
    let get = |k: &str| counts.get(k).copied().unwrap_or(0) as f64;
    get("C") - (get("H") + get("F") + get("Cl") + get("Br") + get("I")) / 2.0 + (get("N") + get("P")) / 2.0 + 1.0
}

fn multiply_dist(
    a: &BTreeMap<i32, (f64, f64)>,
    b: &BTreeMap<i32, (f64, f64)>,
    max_off: i32,
) -> BTreeMap<i32, (f64, f64)> {
    let mut res: BTreeMap<i32, (f64, f64)> = BTreeMap::new();
    for (&oa, &(wa, pa)) in a {
        for (&ob, &(wb, pb)) in b {
            let o = oa + ob;
            if o > max_off {
                continue;
            }
            let p = pa * pb;
            if p < 1e-7 {
                continue;
            }
            let avg_ma = wa / pa;
            let avg_mb = wb / pb;
            let e = res.entry(o).or_insert((0.0, 0.0));
            e.1 += p;
            e.0 += p * (avg_ma + avg_mb);
        }
    }
    res
}

fn convolve_isotopes(counts: &HashMap<String, i32>, max_off: i32) -> Vec<(i32, f64, f64)> {
    let mut dist: BTreeMap<i32, (f64, f64)> = BTreeMap::new();
    dist.insert(0, (0.0, 1.0));
    for (sym, &count) in counts {
        if count <= 0 {
            continue;
        }
        let iso_list = isotopes_for(sym);
        if iso_list.is_empty() {
            let m = 12.0 * count as f64;
            for v in dist.values_mut() {
                v.0 += v.1 * m;
            }
            continue;
        }
        if iso_list.len() == 1 {
            let m = iso_list[0].1 * count as f64;
            for v in dist.values_mut() {
                v.0 += v.1 * m;
            }
            continue;
        }
        let mut base: BTreeMap<i32, (f64, f64)> = BTreeMap::new();
        for &(off, mass, prob) in iso_list {
            base.insert(off, (prob * mass, prob));
        }
        let mut pow: BTreeMap<i32, (f64, f64)> = BTreeMap::new();
        pow.insert(0, (0.0, 1.0));
        let mut rem = count;
        while rem > 0 {
            if (rem & 1) == 1 {
                pow = multiply_dist(&pow, &base, max_off);
            }
            rem >>= 1;
            if rem > 0 {
                base = multiply_dist(&base, &base, max_off);
            }
        }
        dist = multiply_dist(&dist, &pow, max_off);
    }
    dist.into_iter()
        .filter(|(_, (_, p))| *p >= 1e-4)
        .map(|(o, (w, p))| (o, w / p, p))
        .collect()
}

pub fn compute_hrms_isotope_pattern_core(counts: &HashMap<String, i32>, adduct_id: &str) -> HrmsResultCore {
    let (label, charge, _, extra) = adduct_info(adduct_id);
    let neutral = convolve_isotopes(counts, 10);
    let mono_neutral = neutral.first().map(|x| x.1).unwrap_or(0.0);
    let mut ion_counts = counts.clone();
    if adduct_id == "M-H" {
        let h = ion_counts.entry("H".to_string()).or_insert(0);
        if *h > 0 {
            *h -= 1;
        }
    } else {
        for &(el, c) in extra {
            *ion_counts.entry(el.to_string()).or_insert(0) += c;
        }
    }
    let ion_dist = convolve_isotopes(&ion_counts, 10);
    let chg_adj = if adduct_id == "M-H" { ELECTRON_MASS } else { -charge * ELECTRON_MASS };
    let max_p = ion_dist.iter().map(|x| x.2).fold(1e-9_f64, f64::max);
    let peaks: Vec<IsotopePeakCore> = ion_dist
        .into_iter()
        .map(|(o, mass, p)| IsotopePeakCore {
            nominal_offset: o,
            label: if o == 0 { "M".to_string() } else { format!("M+{o}") },
            mz: (((mass + chg_adj) / charge) * 100000.0).round() / 100000.0,
            rel_intensity_pct: (((p / max_p) * 100.0) * 10.0).round() / 10.0,
            abs_prob_pct: ((p * 10000.0).round()) / 100.0,
        })
        .collect();
    let base_mz = peaks
        .iter()
        .max_by(|a, b| a.rel_intensity_pct.partial_cmp(&b.rel_intensity_pct).unwrap_or(std::cmp::Ordering::Equal))
        .map(|p| p.mz)
        .unwrap_or(0.0);
    let mono_mz = peaks.first().map(|p| p.mz).unwrap_or(0.0);
    let f_str = format_hill(counts);
    HrmsResultCore {
        formula: if f_str.is_empty() { "—".to_string() } else { f_str },
        adduct_label: label.to_string(),
        monoisotopic_neutral_mass: (mono_neutral * 100000.0).round() / 100000.0,
        monoisotopic_mz: mono_mz,
        base_peak_mz: base_mz,
        rdb: (compute_rdb(counts) * 10.0).round() / 10.0,
        peaks,
    }
}

pub fn find_formula_by_exact_mass_core(
    target_mz: f64,
    adduct_id: &str,
    ppm_tol: f64,
    max_n: i32,
    max_o: i32,
    max_s: i32,
    max_f: i32,
    max_cl: i32,
    max_br: i32,
) -> Vec<FormulaMassCandidateCore> {
    if !target_mz.is_finite() || target_mz <= 1.0 {
        return Vec::new();
    }
    let (_, charge, mass_off, _) = adduct_info(adduct_id);
    let neutral_target = target_mz * charge - mass_off;
    if !(12.0..=650.0).contains(&neutral_target) {
        return Vec::new();
    }
    let tol_da = ((target_mz * ppm_tol) / 1e6).max(0.001) * charge;
    const M_C: f64 = 12.0;
    const M_H: f64 = 1.007825032;
    const M_N: f64 = 14.003074004;
    const M_O: f64 = 15.99491462;
    const M_F: f64 = 18.998403163;
    const M_S: f64 = 31.972071174;
    const M_CL: f64 = 34.968852682;
    const M_BR: f64 = 78.9183376;

    let mut out = Vec::new();
    let lim_br = max_br.min((neutral_target / M_BR).floor() as i32);
    let lim_cl = max_cl.min((neutral_target / M_CL).floor() as i32);
    let lim_s = max_s.min((neutral_target / M_S).floor() as i32);
    for br in 0..=lim_br {
        for cl in 0..=lim_cl {
            for s in 0..=lim_s {
                let m_hvy = br as f64 * M_BR + cl as f64 * M_CL + s as f64 * M_S;
                if m_hvy > neutral_target + tol_da {
                    continue;
                }
                for f in 0..=max_f {
                    let m1 = m_hvy + f as f64 * M_F;
                    if m1 > neutral_target + tol_da {
                        continue;
                    }
                    for n in 0..=max_n {
                        let m2 = m1 + n as f64 * M_N;
                        if m2 > neutral_target + tol_da {
                            continue;
                        }
                        for o in 0..=max_o {
                            let m3 = m2 + o as f64 * M_O;
                            if m3 > neutral_target + tol_da {
                                continue;
                            }
                            let rem_ch = neutral_target - m3;
                            let max_c = 40.min(((rem_ch + tol_da) / M_C).floor() as i32);
                            for c in 1..=max_c {
                                let rem_h = rem_ch - c as f64 * M_C;
                                if rem_h < -tol_da {
                                    continue;
                                }
                                let h = (rem_h / M_H).round() as i32;
                                if h < 0 || h > 2 * c + 2 + n {
                                    continue;
                                }
                                let nm = m3 + c as f64 * M_C + h as f64 * M_H;
                                if (nm - neutral_target).abs() > tol_da {
                                    continue;
                                }
                                let two_rdb = 2 * c - (h + f + cl + br) + n + 2;
                                if two_rdb < -1 || two_rdb % 2 != 0 {
                                    continue;
                                }
                                let exact_mz = (nm + mass_off) / charge;
                                let ppm = ((exact_mz - target_mz) / target_mz) * 1e6;
                                if ppm.abs() <= ppm_tol {
                                    let mut map = HashMap::new();
                                    map.insert("C".into(), c);
                                    map.insert("H".into(), h);
                                    if n > 0 { map.insert("N".into(), n); }
                                    if o > 0 { map.insert("O".into(), o); }
                                    if s > 0 { map.insert("S".into(), s); }
                                    if f > 0 { map.insert("F".into(), f); }
                                    if cl > 0 { map.insert("Cl".into(), cl); }
                                    if br > 0 { map.insert("Br".into(), br); }
                                    out.push(FormulaMassCandidateCore {
                                        formula: format_hill(&map),
                                        exact_mz: (exact_mz * 100000.0).round() / 100000.0,
                                        ppm_error: (ppm * 100.0).round() / 100.0,
                                        rdb: two_rdb as f64 / 2.0,
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    out.sort_by(|a, b| a.ppm_error.abs().partial_cmp(&b.ppm_error.abs()).unwrap_or(std::cmp::Ordering::Equal));
    out.truncate(20);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hrms_bromobenzene_doublet_and_find_formula() {
        let mut counts = HashMap::new();
        counts.insert("C".into(), 6);
        counts.insert("H".into(), 5);
        counts.insert("Br".into(), 1);
        let res = compute_hrms_isotope_pattern_core(&counts, "M+");
        assert_eq!(res.formula, "C6H5Br");
        assert!(res.peaks.iter().any(|p| p.nominal_offset == 2 && p.rel_intensity_pct > 90.0));
        let found = find_formula_by_exact_mass_core(res.monoisotopic_mz, "M+", 5.0, 2, 2, 0, 0, 0, 1);
        assert!(found.iter().any(|c| c.formula == "C6H5Br"));
    }
}
