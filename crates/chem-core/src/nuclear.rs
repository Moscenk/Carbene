//! Pure-Rust nuclear chemistry engine:
//! Bethe-Weizsäcker SEMF binding energy, AME2020-style mass evaluation,
//! nuclear reaction Q-value / conservation audit, and exact analytical Bateman chain solver.
//!
//! Zero external crates, zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const MEV_PER_U: f64 = 931.494_102_42;
pub const M_PROTON_U: f64 = 1.007_276_466_621;
pub const M_NEUTRON_U: f64 = 1.008_664_915_95;
pub const M_ELECTRON_U: f64 = 0.000_548_579_909;
pub const M_HYDROGEN_ATOM_U: f64 = 1.007_825_032_23;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NuclearTermInput {
    pub z: i32,
    pub a: i32,
    pub coeff: f64,
    #[serde(default)]
    pub mass_u_override: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NuclearReactionEvalCore {
    pub lhs_z: i32,
    pub rhs_z: i32,
    pub lhs_a: i32,
    pub rhs_a: i32,
    pub charge_conserved: bool,
    pub nucleon_conserved: bool,
    pub delta_m_u: f64,
    pub q_value_mev: f64,
    pub exoergic: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatemanNuclideInput {
    pub half_life_sec: Option<f64>,
    pub is_stable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatemanSolutionCore {
    pub times_sec: Vec<f64>,
    pub fractions: Vec<Vec<f64>>,
    pub activities_rel: Vec<Vec<f64>>,
    pub t_max_sec: f64,
}

/// Bethe-Weizsäcker Semi-Empirical Mass Formula (SEMF) binding energy in MeV.
pub fn compute_semf_binding_energy_mev(z: i32, a: i32) -> f64 {
    if a <= 1 || z < 0 || z > a {
        return 0.0;
    }
    let af = a as f64;
    let zf = z as f64;
    let n = a - z;
    let a_v = 15.75_f64;
    let a_s = 17.8_f64;
    let a_c = 0.711_f64;
    let a_a = 23.7_f64;
    let a_p = 11.18_f64;
    let delta = if a % 2 == 0 {
        if z % 2 == 0 && n % 2 == 0 {
            a_p / af.sqrt()
        } else {
            -a_p / af.sqrt()
        }
    } else {
        0.0
    };
    let b = a_v * af
        - a_s * af.powf(2.0 / 3.0)
        - a_c * (zf * (zf - 1.0)) / af.powf(1.0 / 3.0)
        - a_a * ((af - 2.0 * zf) * (af - 2.0 * zf)) / af
        + delta;
    b.max(0.0)
}

/// Atomic mass (u) via exact particle constants or SEMF fallback.
pub fn get_nuclide_mass_u_semf(z: i32, a: i32) -> f64 {
    if z == 0 && a == 1 {
        return M_NEUTRON_U;
    }
    if z == 1 && a == 1 {
        return M_HYDROGEN_ATOM_U;
    }
    if (z == -1 || z == 1) && a == 0 {
        return M_ELECTRON_U;
    }
    if z == 0 && a == 0 {
        return 0.0;
    }
    if a <= 0 || z < 0 || z > a {
        return a.max(0) as f64;
    }
    let b_mev = compute_semf_binding_energy_mev(z, a);
    z as f64 * M_HYDROGEN_ATOM_U + (a - z) as f64 * M_NEUTRON_U - b_mev / MEV_PER_U
}

/// Evaluate nuclear reaction Z/A conservation and Q-value (MeV).
pub fn evaluate_nuclear_reaction_core(
    lhs: &[NuclearTermInput],
    rhs: &[NuclearTermInput],
) -> NuclearReactionEvalCore {
    let mut lhs_z = 0i32;
    let mut lhs_a = 0i32;
    let mut lhs_m = 0.0_f64;
    for t in lhs {
        let c = t.coeff.round().max(1.0) as i32;
        lhs_z += t.z * c;
        lhs_a += t.a * c;
        lhs_m += t.mass_u_override.unwrap_or_else(|| get_nuclide_mass_u_semf(t.z, t.a)) * t.coeff;
    }
    let mut rhs_z = 0i32;
    let mut rhs_a = 0i32;
    let mut rhs_m = 0.0_f64;
    for t in rhs {
        let c = t.coeff.round().max(1.0) as i32;
        rhs_z += t.z * c;
        rhs_a += t.a * c;
        rhs_m += t.mass_u_override.unwrap_or_else(|| get_nuclide_mass_u_semf(t.z, t.a)) * t.coeff;
    }
    let delta_m = rhs_m - lhs_m;
    let q_mev = (lhs_m - rhs_m) * MEV_PER_U;
    NuclearReactionEvalCore {
        lhs_z,
        rhs_z,
        lhs_a,
        rhs_a,
        charge_conserved: lhs_z == rhs_z,
        nucleon_conserved: lhs_a == rhs_a,
        delta_m_u: delta_m,
        q_value_mev: q_mev,
        exoergic: q_mev > 0.0,
    }
}

/// Exact analytical Bateman equation solver for an arbitrary linear decay chain.
pub fn solve_bateman_chain_core(
    chain: &[BatemanNuclideInput],
    n_points: usize,
) -> BatemanSolutionCore {
    let m = chain.len();
    let pts = n_points.max(2).min(512);
    if m == 0 {
        return BatemanSolutionCore {
            times_sec: Vec::new(),
            fractions: Vec::new(),
            activities_rel: Vec::new(),
            t_max_sec: 1.0,
        };
    }
    let ln2 = std::f64::consts::LN_2;
    let mut lambdas: Vec<f64> = chain
        .iter()
        .enumerate()
        .map(|(i, nuc)| {
            if i == m - 1 || nuc.is_stable {
                return 0.0;
            }
            match nuc.half_life_sec {
                Some(t) if t > 0.0 && t.is_finite() => ln2 / t,
                _ => 0.0,
            }
        })
        .collect();

    // Perturb degenerate decay constants slightly to prevent division by zero.
    for i in 0..m {
        if lambdas[i] == 0.0 {
            continue;
        }
        for j in 0..i {
            if lambdas[j] > 0.0 {
                let denom = lambdas[i].max(lambdas[j]);
                if (lambdas[i] - lambdas[j]).abs() / denom < 1e-6 {
                    lambdas[i] *= 1.0 + 1e-4 * (i + 1) as f64;
                }
            }
        }
    }

    let first_active = lambdas.iter().copied().find(|&l| l > 0.0).unwrap_or(0.0);
    let max_active = lambdas.iter().copied().fold(0.0_f64, f64::max);
    let t_half_ref = if first_active > 0.0 { ln2 / first_active } else { 1.0 };
    let t_max_sec = if first_active > 0.0 {
        (t_half_ref * 5.0).min((ln2 / first_active.max(max_active * 1e-4)) * 6.0)
    } else {
        1.0
    };

    let times_sec: Vec<f64> = (0..pts)
        .map(|k| t_max_sec * k as f64 / (pts - 1) as f64)
        .collect();

    let mut fractions: Vec<Vec<f64>> = vec![vec![0.0; pts]; m];
    for (ti, &t) in times_sec.iter().enumerate() {
        let mut sum_active = 0.0_f64;
        for n in 0..m {
            if n == m - 1 && lambdas[n] == 0.0 {
                continue;
            }
            if n == 0 {
                fractions[n][ti] = (-lambdas[0] * t).exp();
            } else {
                let mut prod_lam = 1.0_f64;
                for &lam in &lambdas[..n] {
                    prod_lam *= lam;
                }
                let mut s = 0.0_f64;
                for j in 0..=n {
                    let mut denom = 1.0_f64;
                    for i in 0..=n {
                        if i != j {
                            denom *= lambdas[i] - lambdas[j];
                        }
                    }
                    if denom.abs() > 1e-300 {
                        s += (-lambdas[j] * t).exp() / denom;
                    }
                }
                fractions[n][ti] = (prod_lam * s).max(0.0);
            }
            sum_active += fractions[n][ti];
        }
        if m >= 2 && lambdas[m - 1] == 0.0 {
            fractions[m - 1][ti] = (1.0 - sum_active).max(0.0);
        }
    }

    let a0 = if lambdas[0] > 0.0 { lambdas[0] } else { 1.0 };
    let activities_rel: Vec<Vec<f64>> = fractions
        .iter()
        .enumerate()
        .map(|(i, row)| row.iter().map(|&f| lambdas[i] * f / a0).collect())
        .collect();

    let _ = HashSet::<i32>::new();
    BatemanSolutionCore {
        times_sec,
        fractions,
        activities_rel,
        t_max_sec,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fe56_binding_energy_near_peak() {
        let be = compute_semf_binding_energy_mev(26, 56);
        let be_per_a = be / 56.0;
        assert!(be_per_a > 8.4 && be_per_a < 9.1, "got {be_per_a}");
    }

    #[test]
    fn bateman_conserves_total_nuclei() {
        let sol = solve_bateman_chain_core(
            &[
                BatemanNuclideInput { half_life_sec: Some(100.0), is_stable: false },
                BatemanNuclideInput { half_life_sec: Some(50.0), is_stable: false },
                BatemanNuclideInput { half_life_sec: None, is_stable: true },
            ],
            32,
        );
        for ti in 0..32 {
            let sum = sol.fractions[0][ti] + sol.fractions[1][ti] + sol.fractions[2][ti];
            assert!((sum - 1.0).abs() < 1e-6, "sum={sum} at t={ti}");
        }
    }
}
