//! Pure-Rust Crystal Field Theory (CFT) simulator:
//! Oh / Td / D4h d-orbital splitting, high/low spin, CFSE + pairing energy,
//! spin-only magnetic moment, Jahn-Teller classification, and visible-spectrum color synthesis.
//!
//! Single source of truth for `src/kernel/inorganicCftEngine.ts`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CftRequest {
    pub d_electrons: usize,
    pub base_delta_o_cm1: f64,
    pub pairing_energy_cm1: f64,
    pub field_factor: f64,
    pub geometry: String, // "octahedral" | "tetrahedral" | "square_planar"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CftOrbitalLevel {
    pub label: String,
    pub orbitals: Vec<String>,
    pub energy_rel_delta_o: f64,
    pub slot_electrons: Vec<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CftResult {
    pub geometry: String,
    pub delta_cm1: f64,
    pub delta_kj_mol: f64,
    pub pairing_energy_cm1: f64,
    pub spin_state: String,
    pub spin_forbidden: bool,
    pub config_notation: String,
    pub unpaired_electrons: usize,
    pub magnetic_moment_bm: f64,
    pub cfse_delta_units: f64,
    pub cfse_kj_mol: f64,
    pub pairing_penalty_count: usize,
    pub net_cfse_with_pairing_kj_mol: f64,
    pub cfse_formula_text: String,
    pub jahn_teller: String,
    pub lambda_abs_nm: Option<f64>,
    pub absorbed_color: String,
    pub observed_color_name: String,
    pub observed_color_hex: String,
    pub levels: Vec<CftOrbitalLevel>,
}

fn fill_slots(count: usize, electrons: usize) -> Vec<usize> {
    let mut slots = vec![0usize; count];
    let mut rem = electrons;
    for s in &mut slots {
        if rem == 0 {
            break;
        }
        *s += 1;
        rem -= 1;
    }
    for s in &mut slots {
        if rem == 0 {
            break;
        }
        *s += 1;
        rem -= 1;
    }
    slots
}

fn synthesize_color(nm: Option<f64>, d: usize, spin_forbidden: bool, jt: &str) -> (String, String, String) {
    let Some(lam_abs) = nm else {
        return ("无 d–d 跃迁".to_string(), "无色 / 白色".to_string(), "#e2e8f0".to_string());
    };
    if d == 0 || d == 10 {
        return ("无 d–d 跃迁".to_string(), "无色 / 白色".to_string(), "#e2e8f0".to_string());
    }
    if spin_forbidden {
        return (
            format!("自旋禁阻 ({lam_abs:.0} nm，极弱)"),
            "极浅粉 / 近无色（自旋禁阻）".to_string(),
            "#fce7f3".to_string(),
        );
    }
    let sigma = if jt == "强畸变" { 105.0 } else { 68.0 };
    let peak = if jt == "强畸变" { 1.15 } else { 1.05 };
    let (mut sr, mut sg, mut sb) = (0.0_f64, 0.0_f64, 0.0_f64);
    let (mut rr, mut rg, mut rb) = (0.0_f64, 0.0_f64, 0.0_f64);
    let mut lam = 380.0_f64;
    while lam <= 760.0 {
        let r_resp = (-0.5 * ((lam - 605.0) / 48.0).powi(2)).exp()
            + 0.22 * (-0.5 * ((lam - 442.0) / 22.0).powi(2)).exp();
        let g_resp = (-0.5 * ((lam - 540.0) / 46.0).powi(2)).exp();
        let b_resp = (-0.5 * ((lam - 452.0) / 34.0).powi(2)).exp();
        let diff = (lam - lam_abs) / sigma;
        let trans = 10.0_f64.powf(-(peak * (-0.5 * diff * diff).exp()));
        sr += r_resp * trans;
        sg += g_resp * trans;
        sb += b_resp * trans;
        rr += r_resp;
        rg += g_resp;
        rb += b_resp;
        lam += 5.0;
    }
    let mut r = (sr / rr.max(1e-9)).clamp(0.0, 1.0);
    let mut g = (sg / rg.max(1e-9)).clamp(0.0, 1.0);
    let mut b = (sb / rb.max(1e-9)).clamp(0.0, 1.0);
    let max_c = r.max(g).max(b).max(0.01);
    let boost = 0.94 / max_c;
    r = (r * boost).powf(0.72).clamp(0.0, 1.0);
    g = (g * boost).powf(0.72).clamp(0.0, 1.0);
    b = (b * boost).powf(0.72).clamp(0.0, 1.0);
    let hex = format!("#{:02x}{:02x}{:02x}", (r * 255.0).round() as u8, (g * 255.0).round() as u8, (b * 255.0).round() as u8);
    let absorbed = if lam_abs < 380.0 {
        format!("紫外 ({lam_abs:.0} nm)")
    } else if lam_abs < 435.0 {
        format!("紫光 ({lam_abs:.0} nm)")
    } else if lam_abs < 480.0 {
        format!("蓝光 ({lam_abs:.0} nm)")
    } else if lam_abs < 495.0 {
        format!("青蓝光 ({lam_abs:.0} nm)")
    } else if lam_abs < 560.0 {
        format!("绿光 ({lam_abs:.0} nm)")
    } else if lam_abs < 580.0 {
        format!("黄绿光 ({lam_abs:.0} nm)")
    } else if lam_abs < 605.0 {
        format!("黄光 ({lam_abs:.0} nm)")
    } else if lam_abs < 650.0 {
        format!("橙光 ({lam_abs:.0} nm)")
    } else if lam_abs <= 760.0 {
        format!("红光 ({lam_abs:.0} nm)")
    } else if jt == "强畸变" {
        format!("近红外–红光宽带 ({lam_abs:.0} nm)")
    } else {
        format!("近红外 ({lam_abs:.0} nm)")
    };
    let min_c = r.min(g).min(b);
    let delta = max_c - min_c;
    let sat = (r.max(g).max(b) - min_c) / r.max(g).max(b).max(1e-4);
    let observed_name = if sat >= 0.14 && delta > 1e-6 {
        let mut hue = if r >= g && r >= b {
            60.0 * (((g - b) / delta + 6.0) % 6.0)
        } else if g >= r && g >= b {
            60.0 * ((b - r) / delta + 2.0)
        } else {
            60.0 * ((r - g) / delta + 4.0)
        };
        if hue < 0.0 {
            hue += 360.0;
        }
        if hue < 25.0 || hue >= 335.0 {
            "红橙色 / 玫瑰红"
        } else if hue < 52.0 {
            "橙黄色"
        } else if hue < 78.0 {
            "柠檬黄 / 黄绿色"
        } else if hue < 155.0 {
            "翠绿色 / 浅绿色"
        } else if hue < 195.0 {
            "蓝绿色 / 天蓝色"
        } else if hue < 245.0 {
            "天蓝色 / 蔚蓝色"
        } else if hue < 290.0 {
            "蓝紫色 / 紫色"
        } else {
            "紫红色 / 玫瑰紫"
        }
    } else if lam_abs > 760.0 && jt == "强畸变" {
        "天蓝色"
    } else {
        "极浅色 / 近无色"
    };
    (absorbed, observed_name.to_string(), hex)
}

pub fn compute_cft_analysis(req: &CftRequest) -> CftResult {
    let d = req.d_electrons.min(10);
    let delta_o = req.base_delta_o_cm1 * req.field_factor;
    let delta_cm1 = match req.geometry.as_str() {
        "tetrahedral" => (4.0 / 9.0) * delta_o,
        "square_planar" => 1.3 * delta_o,
        _ => delta_o,
    };
    let cm1_to_kj = 0.0119627;
    let delta_kj = delta_cm1 * cm1_to_kj;
    let pairing_kj = req.pairing_energy_cm1 * cm1_to_kj;
    let free_pairs = d.saturating_sub(5);

    let (spin_state, unpaired, cfse_units, pairing_cnt, config_notation, jt, levels) =
        match req.geometry.as_str() {
            "tetrahedral" => {
                let spin = if (3..=6).contains(&d) { "高自旋 (High-Spin)" } else { "唯一构型" };
                let e = if d <= 2 { d } else if d <= 5 { 2 } else if d <= 7 { d - 3 } else { 4 };
                let t2 = d - e;
                let unp = if d <= 5 { d } else { 10 - d };
                let jt = if matches!(t2, 1 | 2 | 4 | 5) || matches!(e, 1 | 3) { "弱畸变" } else { "无" };
                (
                    spin,
                    unp,
                    -0.6 * e as f64 + 0.4 * t2 as f64,
                    0usize,
                    format!("e^{e} t₂^{t2}"),
                    jt,
                    vec![
                        CftOrbitalLevel {
                            label: "t₂".into(),
                            orbitals: vec!["dxy".into(), "dxz".into(), "dyz".into()],
                            energy_rel_delta_o: (4.0 / 9.0) * 0.4,
                            slot_electrons: fill_slots(3, t2),
                        },
                        CftOrbitalLevel {
                            label: "e".into(),
                            orbitals: vec!["dz²".into(), "dx²-y²".into()],
                            energy_rel_delta_o: -(4.0 / 9.0) * 0.6,
                            slot_electrons: fill_slots(2, e),
                        },
                    ],
                )
            }
            "square_planar" => {
                let spin = if (4..=8).contains(&d) { "低自旋 (Low-Spin)" } else { "唯一构型" };
                let n_xzyz = d.min(4);
                let n_z2 = d.saturating_sub(4).min(2);
                let n_xy = d.saturating_sub(6).min(2);
                let n_x2y2 = d.saturating_sub(8).min(2);
                let s_xzyz = fill_slots(2, n_xzyz);
                let s_z2 = fill_slots(1, n_z2);
                let s_xy = fill_slots(1, n_xy);
                let s_x2y2 = fill_slots(1, n_x2y2);
                let all: Vec<usize> = s_xzyz.iter().chain(&s_z2).chain(&s_xy).chain(&s_x2y2).copied().collect();
                let unp = all.iter().filter(|&&x| x == 1).count();
                let pairs = all.iter().filter(|&&x| x == 2).count();
                let cfse_do = -0.514 * n_xzyz as f64 - 0.428 * n_z2 as f64 + 0.228 * n_xy as f64 + 1.228 * n_x2y2 as f64;
                let jt = if n_xzyz == 1 || n_xzyz == 3 { "弱畸变" } else { "无" };
                (
                    spin,
                    unp,
                    cfse_do / 1.3,
                    pairs.saturating_sub(free_pairs),
                    format!("(dxz,dyz)^{n_xzyz} (dz²)^{n_z2} (dxy)^{n_xy} (dx²-y²)^{n_x2y2}"),
                    jt,
                    vec![
                        CftOrbitalLevel { label: "dx²-y²".into(), orbitals: vec!["dx²-y²".into()], energy_rel_delta_o: 1.228, slot_electrons: s_x2y2 },
                        CftOrbitalLevel { label: "dxy".into(), orbitals: vec!["dxy".into()], energy_rel_delta_o: 0.228, slot_electrons: s_xy },
                        CftOrbitalLevel { label: "dz²".into(), orbitals: vec!["dz²".into()], energy_rel_delta_o: -0.428, slot_electrons: s_z2 },
                        CftOrbitalLevel { label: "dxz,dyz".into(), orbitals: vec!["dxz".into(), "dyz".into()], energy_rel_delta_o: -0.514, slot_electrons: s_xzyz },
                    ],
                )
            }
            _ => {
                let low_spin = (4..=7).contains(&d) && delta_cm1 > req.pairing_energy_cm1;
                let spin = if (4..=7).contains(&d) {
                    if low_spin { "低自旋 (Low-Spin)" } else { "高自旋 (High-Spin)" }
                } else {
                    "唯一构型"
                };
                let (t2g, eg, unp) = if d <= 3 {
                    (d, 0, d)
                } else if d >= 8 {
                    (6, d - 6, 10 - d)
                } else if low_spin {
                    let t = d.min(6);
                    let e = d.saturating_sub(6);
                    (t, e, if t < 6 { 6 - t } else { e })
                } else if d <= 5 {
                    (3, d - 3, d)
                } else {
                    (d - 2, 2, 10 - d)
                };
                let s_t2g = fill_slots(3, t2g);
                let s_eg = fill_slots(2, eg);
                let pairs = s_t2g.iter().filter(|&&x| x == 2).count() + s_eg.iter().filter(|&&x| x == 2).count();
                let jt = if eg == 1 || eg == 3 {
                    "强畸变"
                } else if matches!(t2g, 1 | 2 | 4 | 5) {
                    "弱畸变"
                } else {
                    "无"
                };
                (
                    spin,
                    unp,
                    -0.4 * t2g as f64 + 0.6 * eg as f64,
                    pairs.saturating_sub(free_pairs),
                    format!("t₂g^{t2g} eg^{eg}"),
                    jt,
                    vec![
                        CftOrbitalLevel { label: "e_g".into(), orbitals: vec!["dz²".into(), "dx²-y²".into()], energy_rel_delta_o: 0.6, slot_electrons: s_eg },
                        CftOrbitalLevel { label: "t₂g".into(), orbitals: vec!["dxy".into(), "dxz".into(), "dyz".into()], energy_rel_delta_o: -0.4, slot_electrons: s_t2g },
                    ],
                )
            }
        };

    let spin_forbidden = d == 5 && unpaired == 5;
    let mu = ((unpaired * (unpaired + 2)) as f64).sqrt();
    let cfse_kj = cfse_units * delta_kj;
    let net_cfse = cfse_kj + pairing_cnt as f64 * pairing_kj;
    let sym = match req.geometry.as_str() {
        "tetrahedral" => "Δ_t",
        "square_planar" => "Δ_sp",
        _ => "Δ_o",
    };
    let cfse_formula_text = if pairing_cnt > 0 {
        format!("{cfse_units:.2} {sym} + {pairing_cnt}P")
    } else {
        format!("{cfse_units:.2} {sym}")
    };
    let lam = if delta_cm1 > 0.0 && d > 0 && d < 10 {
        Some((1e7 / delta_cm1).round())
    } else {
        None
    };
    let (absorbed_color, observed_color_name, observed_color_hex) =
        synthesize_color(lam, d, spin_forbidden, jt);

    CftResult {
        geometry: req.geometry.clone(),
        delta_cm1: delta_cm1.round(),
        delta_kj_mol: (delta_kj * 10.0).round() / 10.0,
        pairing_energy_cm1: req.pairing_energy_cm1,
        spin_state: spin_state.to_string(),
        spin_forbidden,
        config_notation,
        unpaired_electrons: unpaired,
        magnetic_moment_bm: (mu * 100.0).round() / 100.0,
        cfse_delta_units: (cfse_units * 100.0).round() / 100.0,
        cfse_kj_mol: (cfse_kj * 10.0).round() / 10.0,
        pairing_penalty_count: pairing_cnt,
        net_cfse_with_pairing_kj_mol: (net_cfse * 10.0).round() / 10.0,
        cfse_formula_text,
        jahn_teller: jt.to_string(),
        lambda_abs_nm: lam,
        absorbed_color,
        observed_color_name,
        observed_color_hex,
        levels,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fe_cn6_low_spin_vs_fe_h2o6_high_spin() {
        let low = compute_cft_analysis(&CftRequest {
            d_electrons: 6,
            base_delta_o_cm1: 10400.0,
            pairing_energy_cm1: 17600.0,
            field_factor: 1.9,
            geometry: "octahedral".into(),
        });
        assert_eq!(low.unpaired_electrons, 0);
        assert!(low.spin_state.contains("低自旋"));

        let high = compute_cft_analysis(&CftRequest {
            d_electrons: 6,
            base_delta_o_cm1: 10400.0,
            pairing_energy_cm1: 17600.0,
            field_factor: 1.0,
            geometry: "octahedral".into(),
        });
        assert_eq!(high.unpaired_electrons, 4);
        assert!(high.spin_state.contains("高自旋"));
    }
}
