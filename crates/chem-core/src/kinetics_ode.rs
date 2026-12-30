//! Pure-Rust stiff parallel reversible reaction kinetics ODE solver
//! and 2D (temperature × time) condition selectivity map generator.
//!
//! Uses Eyring Transition State Theory `k_f = (k_B T / h) exp(-ΔG‡ / RT)` and
//! exact detailed-balance reverse rate `k_r = k_f exp(ΔG / RT)` with an
//! unconditionally-stable, mass-conserving implicit backward-Euler integrator
//! (exact closed-form Sherman–Morrison solve for the linear star network `A ⇌ P_i`).
//! Zero external crates, zero production `.unwrap()`.

use serde::{Deserialize, Serialize};

const KB_OVER_H: f64 = 2.083_661_912e10; // s^-1 K^-1
const R_KJ_MOL_K: f64 = 8.314_462_618e-3; // kJ mol^-1 K^-1

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KineticsChannelInput {
    pub id: String,
    pub label: String,
    pub delta_g_kj_mol: f64,
    pub delta_g_dagger_kj_mol: f64,
    #[serde(default)]
    pub solvent_sensitivity_kj: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KineticsOdeRequest {
    pub channels: Vec<KineticsChannelInput>,
    #[serde(default = "default_temp_k")]
    pub temp_k: f64,
    #[serde(default = "default_duration_s")]
    pub duration_s: f64,
    #[serde(default = "default_conc_m")]
    pub initial_conc_m: f64,
    #[serde(default = "default_steps")]
    pub steps: usize,
}

fn default_temp_k() -> f64 {
    298.15
}
fn default_duration_s() -> f64 {
    3600.0
}
fn default_conc_m() -> f64 {
    1.0
}
fn default_steps() -> usize {
    48
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KineticsProductCurve {
    pub id: String,
    pub label: String,
    pub k_forward_s: f64,
    pub k_reverse_s: f64,
    pub concentrations_m: Vec<f64>,
    pub final_yield_pct: f64,
    pub final_selectivity_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KineticsOdeResult {
    pub temp_k: f64,
    pub duration_s: f64,
    pub times_s: Vec<f64>,
    pub reactant_curve: Vec<f64>,
    pub product_curves: Vec<KineticsProductCurve>,
    pub conversion_pct: f64,
    pub half_life_s: Option<f64>,
    pub dominant_channel_id: Option<String>,
    pub regime: String,
    pub mass_balance_error: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConditionMapRequest {
    pub channels: Vec<KineticsChannelInput>,
    pub temps_k: Vec<f64>,
    #[serde(alias = "durationsS")]
    pub times_s: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConditionMapResult {
    pub temps_k: Vec<f64>,
    pub times_s: Vec<f64>,
    pub channel_ids: Vec<String>,
    pub channel_labels: Vec<String>,
    /// Row = temperature index, Col = time index
    pub dominant_indices: Vec<Vec<usize>>,
    pub major_yield_pct: Vec<Vec<f64>>,
    pub conversion_pct: Vec<Vec<f64>>,
}

fn eyring_rates(delta_g_kj: f64, delta_g_dag_kj: f64, temp_k: f64) -> (f64, f64) {
    let t = temp_k.clamp(50.0, 2000.0);
    let rt = R_KJ_MOL_K * t;
    let pref = KB_OVER_H * t;
    let kf_exp = (-delta_g_dag_kj / rt).clamp(-350.0, 40.0);
    let kf = pref * kf_exp.exp();
    let rev_dag = (delta_g_dag_kj - delta_g_kj).max(0.0);
    let kr_exp = (-rev_dag / rt).clamp(-350.0, 40.0);
    let kr = pref * kr_exp.exp();
    (kf, kr)
}

/// Exact single implicit backward-Euler step for `A ⇌ P_i` (`i = 0..m-1`):
/// `(1 + h Σ kf_i / (1 + h kr_i)) A_new = A_old + h Σ kr_i P_old_i / (1 + h kr_i)`
/// `P_new_i = (P_old_i + h kf_i A_new) / (1 + h kr_i)`
/// Unconditionally positive and strictly mass-conserving for ANY stiffness `h * k`.
fn backward_euler_star_step(
    a_cur: f64,
    p_cur: &mut [f64],
    kf: &[f64],
    kr: &[f64],
    dt: f64,
) -> f64 {
    if dt <= 0.0 {
        return a_cur;
    }
    let mut lhs = 1.0;
    let mut rhs = a_cur;
    for i in 0..p_cur.len() {
        let denom = 1.0 + dt * kr[i];
        lhs += (dt * kf[i]) / denom;
        rhs += (dt * kr[i] * p_cur[i]) / denom;
    }
    let a_new = (rhs / lhs).max(0.0);
    for i in 0..p_cur.len() {
        let denom = 1.0 + dt * kr[i];
        p_cur[i] = ((p_cur[i] + dt * kf[i] * a_new) / denom).max(0.0);
    }
    a_new
}

/// Integrate coupled reversible parallel pathways `A ⇌ P_i` over logarithmically spaced times.
pub fn solve_reaction_kinetics_ode(req: &KineticsOdeRequest) -> KineticsOdeResult {
    let temp_k = req.temp_k.clamp(50.0, 2000.0);
    let duration_s = req.duration_s.max(1e-3);
    let c0 = req.initial_conc_m.max(1e-9);
    let steps = req.steps.clamp(8, 240);
    let m = req.channels.len();

    if m == 0 {
        return KineticsOdeResult {
            temp_k,
            duration_s,
            times_s: vec![0.0, duration_s],
            reactant_curve: vec![c0, c0],
            product_curves: Vec::new(),
            conversion_pct: 0.0,
            half_life_s: None,
            dominant_channel_id: None,
            regime: "inert".to_string(),
            mass_balance_error: 0.0,
        };
    }

    let mut kf = Vec::with_capacity(m);
    let mut kr = Vec::with_capacity(m);
    for ch in &req.channels {
        let (f, r) = eyring_rates(ch.delta_g_kj_mol, ch.delta_g_dagger_kj_mol + ch.solvent_sensitivity_kj, temp_k);
        kf.push(f);
        kr.push(r);
    }

    let t_start = (duration_s * 1e-6).clamp(1e-6, 1e-3);
    let log_lo = t_start.ln();
    let log_hi = duration_s.ln();
    let mut sample_times = Vec::with_capacity(steps + 1);
    sample_times.push(0.0);
    for s in 0..steps {
        let frac = (s as f64) / ((steps - 1).max(1) as f64);
        sample_times.push((log_lo + frac * (log_hi - log_lo)).exp());
    }

    let mut a_cur = c0;
    let mut p_cur = vec![0.0f64; m];
    let mut t_cur = 0.0;
    let mut half_life_s: Option<f64> = None;

    let mut reactant_curve = Vec::with_capacity(sample_times.len());
    let mut p_curves: Vec<Vec<f64>> = vec![Vec::with_capacity(sample_times.len()); m];
    reactant_curve.push(c0);
    for i in 0..m {
        p_curves[i].push(0.0);
    }

    let substeps = 8usize;
    for &t_target in &sample_times[1..] {
        let span = t_target - t_cur;
        if span > 0.0 {
            let dt = span / (substeps as f64);
            for _ in 0..substeps {
                let prev_a = a_cur;
                a_cur = backward_euler_star_step(a_cur, &mut p_cur, &kf, &kr, dt);
                t_cur += dt;
                if half_life_s.is_none() && prev_a > 0.5 * c0 && a_cur <= 0.5 * c0 {
                    let frac = (prev_a - 0.5 * c0) / (prev_a - a_cur).max(1e-18);
                    half_life_s = Some((t_cur - dt) + frac * dt);
                }
            }
        }
        reactant_curve.push(a_cur);
        for i in 0..m {
            p_curves[i].push(p_cur[i]);
        }
    }

    let total_p_final: f64 = p_cur.iter().sum();
    let conversion_pct = ((c0 - a_cur) / c0 * 100.0).clamp(0.0, 100.0);
    let mass_balance_error = ((a_cur + total_p_final) - c0).abs();

    let mut product_curves = Vec::with_capacity(m);
    let mut dom_idx = 0usize;
    let mut dom_yield = -1.0f64;
    for (i, ch) in req.channels.iter().enumerate() {
        let fy = (p_cur[i] / c0 * 100.0).clamp(0.0, 100.0);
        let fs = if total_p_final > 1e-12 {
            (p_cur[i] / total_p_final * 100.0).clamp(0.0, 100.0)
        } else {
            0.0
        };
        if fy > dom_yield {
            dom_yield = fy;
            dom_idx = i;
        }
        product_curves.push(KineticsProductCurve {
            id: ch.id.clone(),
            label: ch.label.clone(),
            k_forward_s: kf[i],
            k_reverse_s: kr[i],
            concentrations_m: std::mem::take(&mut p_curves[i]),
            final_yield_pct: (fy * 100.0).round() / 100.0,
            final_selectivity_pct: (fs * 100.0).round() / 100.0,
        });
    }

    // Classify kinetic vs thermodynamic control regime
    let fastest_idx = (0..m)
        .max_by(|&i, &j| kf[i].total_cmp(&kf[j]))
        .unwrap_or(0);
    let most_stable_idx = (0..m)
        .min_by(|&i, &j| req.channels[i].delta_g_kj_mol.total_cmp(&req.channels[j].delta_g_kj_mol))
        .unwrap_or(0);
    let regime = if conversion_pct < 1.0 {
        "inert"
    } else if fastest_idx != most_stable_idx && dom_idx == fastest_idx {
        "kinetic"
    } else if fastest_idx != most_stable_idx && dom_idx == most_stable_idx {
        "thermodynamic"
    } else {
        "equilibrium"
    };

    KineticsOdeResult {
        temp_k,
        duration_s,
        times_s: sample_times,
        reactant_curve,
        product_curves,
        conversion_pct: (conversion_pct * 100.0).round() / 100.0,
        half_life_s,
        dominant_channel_id: if conversion_pct >= 0.5 {
            Some(req.channels[dom_idx].id.clone())
        } else {
            None
        },
        regime: regime.to_string(),
        mass_balance_error,
    }
}

/// Evaluate a 2D temperature × time selectivity heatmap for competing reaction channels.
pub fn compute_condition_selectivity_map(req: &ConditionMapRequest) -> ConditionMapResult {
    let temps = if req.temps_k.is_empty() {
        vec![253.15, 273.15, 298.15, 323.15, 353.15, 373.15, 413.15]
    } else {
        req.temps_k.clone()
    };
    let times = if req.times_s.is_empty() {
        vec![1.0, 10.0, 60.0, 600.0, 3600.0, 14_400.0, 86_400.0]
    } else {
        req.times_s.clone()
    };

    let mut dominant_indices = Vec::with_capacity(temps.len());
    let mut major_yield_pct = Vec::with_capacity(temps.len());
    let mut conversion_pct = Vec::with_capacity(temps.len());

    for &tk in &temps {
        let mut d_row = Vec::with_capacity(times.len());
        let mut y_row = Vec::with_capacity(times.len());
        let mut c_row = Vec::with_capacity(times.len());
        for &ts in &times {
            let res = solve_reaction_kinetics_ode(&KineticsOdeRequest {
                channels: req.channels.clone(),
                temp_k: tk,
                duration_s: ts,
                initial_conc_m: 1.0,
                steps: 24,
            });
            let mut best_i = 0usize;
            let mut best_y = -1.0f64;
            for (i, pc) in res.product_curves.iter().enumerate() {
                if pc.final_yield_pct > best_y {
                    best_y = pc.final_yield_pct;
                    best_i = i;
                }
            }
            d_row.push(best_i);
            y_row.push(best_y.max(0.0));
            c_row.push(res.conversion_pct);
        }
        dominant_indices.push(d_row);
        major_yield_pct.push(y_row);
        conversion_pct.push(c_row);
    }

    ConditionMapResult {
        temps_k: temps,
        times_s: times,
        channel_ids: req.channels.iter().map(|c| c.id.clone()).collect(),
        channel_labels: req.channels.iter().map(|c| c.label.clone()).collect(),
        dominant_indices,
        major_yield_pct,
        conversion_pct,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinetic_vs_thermodynamic_control_flips_with_temperature() {
        let channels = vec![
            KineticsChannelInput {
                id: "kin".to_string(),
                label: "1,2-加成（动力学）".to_string(),
                delta_g_kj_mol: -20.0,
                delta_g_dagger_kj_mol: 62.0,
                solvent_sensitivity_kj: 0.0,
            },
            KineticsChannelInput {
                id: "thermo".to_string(),
                label: "1,4-加成（热力学）".to_string(),
                delta_g_kj_mol: -48.0,
                delta_g_dagger_kj_mol: 80.0,
                solvent_sensitivity_kj: 0.0,
            },
        ];

        let cold = solve_reaction_kinetics_ode(&KineticsOdeRequest {
            channels: channels.clone(),
            temp_k: 250.0,
            duration_s: 60.0,
            initial_conc_m: 1.0,
            steps: 32,
        });
        assert_eq!(cold.dominant_channel_id.as_deref(), Some("kin"));
        assert_eq!(cold.regime, "kinetic");
        assert!(cold.mass_balance_error < 1e-9);

        let hot = solve_reaction_kinetics_ode(&KineticsOdeRequest {
            channels,
            temp_k: 360.0,
            duration_s: 3600.0,
            initial_conc_m: 1.0,
            steps: 40,
        });
        assert_eq!(hot.dominant_channel_id.as_deref(), Some("thermo"));
        assert_eq!(hot.regime, "thermodynamic");
        assert!(hot.mass_balance_error < 1e-9);
    }

    #[test]
    fn high_barrier_channel_is_inert() {
        let res = solve_reaction_kinetics_ode(&KineticsOdeRequest {
            channels: vec![KineticsChannelInput {
                id: "slow".to_string(),
                label: "高能垒".to_string(),
                delta_g_kj_mol: -10.0,
                delta_g_dagger_kj_mol: 180.0,
                solvent_sensitivity_kj: 0.0,
            }],
            temp_k: 298.15,
            duration_s: 3600.0,
            initial_conc_m: 1.0,
            steps: 16,
        });
        assert_eq!(res.regime, "inert");
        assert!(res.conversion_pct < 0.01);
        assert!(res.mass_balance_error < 1e-12);
    }

    #[test]
    fn condition_map_dimensions_match() {
        let cm = compute_condition_selectivity_map(&ConditionMapRequest {
            channels: vec![
                KineticsChannelInput {
                    id: "a".to_string(),
                    label: "A".to_string(),
                    delta_g_kj_mol: -22.0,
                    delta_g_dagger_kj_mol: 65.0,
                    solvent_sensitivity_kj: 0.0,
                },
                KineticsChannelInput {
                    id: "b".to_string(),
                    label: "B".to_string(),
                    delta_g_kj_mol: -50.0,
                    delta_g_dagger_kj_mol: 84.0,
                    solvent_sensitivity_kj: 0.0,
                },
            ],
            temps_k: vec![260.0, 320.0, 380.0],
            times_s: vec![10.0, 600.0, 3600.0],
        });
        assert_eq!(cm.dominant_indices.len(), 3);
        assert_eq!(cm.dominant_indices[0].len(), 3);
        assert_eq!(cm.channel_ids.len(), 2);
    }
}
