//! Pure-Rust continuous thermodynamic equilibrium sweep (T-x / P-x)
//! and electrochemical Pourbaix (E-pH) diagram solver.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

const R_KJ_MOL_K: f64 = 8.314_462_618e-3;
const F_KJ_V_MOL: f64 = 96.485_332;
const DGF_H2O_298: f64 = -237.13;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SweepSpeciesInput {
    pub key: String,
    pub phase: String, // "solid" | "liquid" | "gas"
    pub stoich_coeff: f64,
    pub initial_moles: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SweepRequest {
    pub delta_h_kj: f64,
    pub delta_s_j: f64,
    pub t_min_k: f64,
    pub t_max_k: f64,
    pub pressure_bar: f64,
    pub steps: usize,
    pub species: Vec<SweepSpeciesInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SweepPointCore {
    pub temp_k: f64,
    pub delta_g_kj: f64,
    pub delta_g_pression_adjusted_kj: f64,
    pub kp: f64,
    pub extent: f64,
    pub gas_moles: f64,
    pub species_moles: HashMap<String, f64>,
    pub species_mole_fraction: HashMap<String, f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SweepResultCore {
    pub pressure_bar: f64,
    pub transition_temp_k: Option<f64>,
    pub points: Vec<SweepPointCore>,
}

fn solve_extent_at_tp(
    delta_h_kj: f64,
    delta_s_j: f64,
    species: &[SweepSpeciesInput],
    temp_k: f64,
    pressure_bar: f64,
) -> (f64, f64, f64, f64) {
    let t = temp_k.max(150.0);
    let p = pressure_bar.clamp(1e-4, 1e4);
    let dg_std = delta_h_kj - (t * delta_s_j) / 1000.0;

    let mut delta_nu_gas = 0.0_f64;
    let mut gas_init_total = 0.0_f64;
    let mut all_solids_zero_reactant_gas = true;
    for sp in species {
        if sp.phase == "gas" {
            delta_nu_gas += sp.stoich_coeff;
            gas_init_total += sp.initial_moles;
            if sp.stoich_coeff < 0.0 {
                all_solids_zero_reactant_gas = false;
            }
        }
    }

    let ln_kp = (-dg_std / (R_KJ_MOL_K * t)).clamp(-60.0, 60.0);
    let kp = ln_kp.exp();
    let dg_eff = dg_std + delta_nu_gas * R_KJ_MOL_K * t * p.ln();

    let mut xi_max = f64::INFINITY;
    for sp in species {
        if sp.stoich_coeff < 0.0 {
            xi_max = xi_max.min(sp.initial_moles / sp.stoich_coeff.abs());
        }
    }
    if !xi_max.is_finite() || xi_max <= 0.0 {
        xi_max = 1.0;
    }

    if all_solids_zero_reactant_gas {
        let mut qp_full = 1.0_f64;
        let gas_prod_total: f64 = species
            .iter()
            .filter(|s| s.phase == "gas" && s.stoich_coeff > 0.0)
            .map(|s| s.stoich_coeff)
            .sum();
        for sp in species {
            if sp.phase == "gas" && sp.stoich_coeff > 0.0 {
                let y = sp.stoich_coeff / gas_prod_total.max(1e-9);
                qp_full *= (y * p).powf(sp.stoich_coeff);
            }
        }
        let extent = if kp >= qp_full {
            1.0
        } else {
            ((kp / qp_full.max(1e-12)) * 0.02).clamp(0.0, 0.02)
        };
        return (kp, extent, dg_std, dg_eff);
    }

    let ln_qp_at = |u: f64| -> f64 {
        let xi = u * xi_max;
        let n_gas_tot = (gas_init_total + xi * delta_nu_gas).max(1e-9);
        let mut ln_q = 0.0_f64;
        for sp in species {
            if sp.phase != "gas" {
                continue;
            }
            let n = (sp.initial_moles + sp.stoich_coeff * xi).max(1e-12);
            let p_part = (n / n_gas_tot) * p;
            ln_q += sp.stoich_coeff * p_part.ln();
        }
        ln_q
    };

    let mut lo = 1e-6_f64;
    let mut hi = 1.0 - 1e-6_f64;
    if ln_qp_at(lo) - ln_kp >= 0.0 {
        return (kp, 0.0, dg_std, dg_eff);
    }
    if ln_qp_at(hi) - ln_kp <= 0.0 {
        return (kp, 1.0, dg_std, dg_eff);
    }
    for _ in 0..50 {
        let mid = 0.5 * (lo + hi);
        if ln_qp_at(mid) - ln_kp < 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    (kp, 0.5 * (lo + hi), dg_std, dg_eff)
}

pub fn solve_thermo_sweep_core(req: &SweepRequest) -> SweepResultCore {
    let min_t = req.t_min_k.max(150.0);
    let max_t = req.t_max_k.max(min_t + 40.0);
    let n_pts = req.steps.clamp(5, 81);
    let p = req.pressure_bar.clamp(1e-4, 1e4);

    let mut xi_max = f64::INFINITY;
    for sp in &req.species {
        if sp.stoich_coeff < 0.0 {
            xi_max = xi_max.min(sp.initial_moles / sp.stoich_coeff.abs());
        }
    }
    if !xi_max.is_finite() || xi_max <= 0.0 {
        xi_max = 1.0;
    }

    let mut points = Vec::with_capacity(n_pts);
    for i in 0..n_pts {
        let frac = if n_pts > 1 { i as f64 / (n_pts - 1) as f64 } else { 0.0 };
        let temp_k = ((min_t + (max_t - min_t) * frac) * 10.0).round() / 10.0;
        let (kp, extent, dg_std, dg_eff) =
            solve_extent_at_tp(req.delta_h_kj, req.delta_s_j, &req.species, temp_k, p);
        let xi = extent * xi_max;
        let mut species_moles = HashMap::new();
        let mut total_moles = 0.0_f64;
        let mut gas_moles = 0.0_f64;
        for sp in &req.species {
            let m = (sp.initial_moles + sp.stoich_coeff * xi).max(0.0);
            let mr = (m * 1000.0).round() / 1000.0;
            species_moles.insert(sp.key.clone(), mr);
            total_moles += mr;
            if sp.phase == "gas" {
                gas_moles += mr;
            }
        }
        let mut species_mole_fraction = HashMap::new();
        for sp in &req.species {
            let m = species_moles.get(&sp.key).copied().unwrap_or(0.0);
            species_mole_fraction.insert(
                sp.key.clone(),
                if total_moles > 1e-9 { m / total_moles } else { 0.0 },
            );
        }
        points.push(SweepPointCore {
            temp_k,
            delta_g_kj: (dg_std * 10.0).round() / 10.0,
            delta_g_pression_adjusted_kj: (dg_eff * 10.0).round() / 10.0,
            kp,
            extent: (extent * 1000.0).round() / 1000.0,
            gas_moles: (gas_moles * 1000.0).round() / 1000.0,
            species_moles,
            species_mole_fraction,
        });
    }

    let mut transition_temp_k = None;
    for i in 1..points.len() {
        let a = &points[i - 1];
        let b = &points[i];
        if (a.extent - 0.5) * (b.extent - 0.5) <= 0.0 && (a.extent - b.extent).abs() > 1e-4 {
            let t = a.temp_k + ((b.temp_k - a.temp_k) * (0.5 - a.extent)) / (b.extent - a.extent);
            transition_temp_k = Some((t * 10.0).round() / 10.0);
            break;
        }
    }

    SweepResultCore {
        pressure_bar: p,
        transition_temp_k,
        points,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PourbaixSpeciesInput {
    pub id: String,
    pub formula: String,
    pub name_zh: String,
    pub domain: String,
    pub metal_count: f64,
    pub ox_state: f64,
    pub oxygen_count: f64,
    pub hydrogen_count: f64,
    pub dgf_kj_mol: f64,
    pub is_aqueous: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PourbaixRequest {
    pub species: Vec<PourbaixSpeciesInput>,
    pub ion_conc_m: f64,
    pub temp_k: f64,
    pub ph_steps: usize,
    pub e_steps: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PourbaixCellCore {
    pub ph: f64,
    pub e_she: f64,
    pub species_id: String,
    pub domain: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PourbaixRegionCore {
    pub species_id: String,
    pub formula: String,
    pub name_zh: String,
    pub domain: String,
    pub centroid_ph: f64,
    pub centroid_e: f64,
    pub cell_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PourbaixResultCore {
    pub ion_conc_m: f64,
    pub temp_k: f64,
    pub ph_min: f64,
    pub ph_max: f64,
    pub e_min: f64,
    pub e_max: f64,
    pub ph_steps: usize,
    pub e_steps: usize,
    pub cells: Vec<PourbaixCellCore>,
    pub regions: Vec<PourbaixRegionCore>,
    pub water_slope_v_per_ph: f64,
}

fn eval_species_mu_per_m(
    sp: &PourbaixSpeciesInput,
    ph: f64,
    e_she: f64,
    ion_conc_m: f64,
    temp_k: f64,
) -> f64 {
    let mc = sp.metal_count.max(1e-9);
    let n_o = sp.oxygen_count / mc;
    let n_h = sp.hydrogen_count / mc;
    let dgf_per_m = sp.dgf_kj_mol / mc;
    let proton_coeff = 2.0 * n_o - n_h;
    let rt_log10 = R_KJ_MOL_K * temp_k * std::f64::consts::LN_10;
    let solute_term = if sp.is_aqueous {
        (R_KJ_MOL_K * temp_k * (ion_conc_m / mc).max(1e-12).ln()) / mc
    } else {
        0.0
    };
    dgf_per_m - n_o * DGF_H2O_298 + solute_term
        - sp.ox_state * F_KJ_V_MOL * e_she
        - proton_coeff * rt_log10 * ph
}

pub fn compute_pourbaix_core(req: &PourbaixRequest) -> PourbaixResultCore {
    let ion_conc_m = req.ion_conc_m.clamp(1e-9, 1.0);
    let temp_k = req.temp_k.clamp(273.15, 373.15);
    let ph_min = 0.0_f64;
    let ph_max = 14.0_f64;
    let e_min = -1.8_f64;
    let e_max = 2.0_f64;
    let ph_steps = req.ph_steps.clamp(14, 70);
    let e_steps = req.e_steps.clamp(14, 70);

    let mut cells = Vec::with_capacity(ph_steps * e_steps);
    let mut accum: HashMap<String, (f64, f64, usize, &PourbaixSpeciesInput)> = HashMap::new();

    if !req.species.is_empty() {
        for ei in 0..e_steps {
            let e_she = e_min + ((e_max - e_min) * (ei as f64 + 0.5)) / e_steps as f64;
            for pi in 0..ph_steps {
                let ph = ph_min + ((ph_max - ph_min) * (pi as f64 + 0.5)) / ph_steps as f64;
                let mut best = &req.species[0];
                let mut best_mu = f64::INFINITY;
                for sp in &req.species {
                    let mu = eval_species_mu_per_m(sp, ph, e_she, ion_conc_m, temp_k);
                    if mu < best_mu {
                        best_mu = mu;
                        best = sp;
                    }
                }
                cells.push(PourbaixCellCore {
                    ph,
                    e_she,
                    species_id: best.id.clone(),
                    domain: best.domain.clone(),
                });
                let entry = accum
                    .entry(best.id.clone())
                    .or_insert((0.0, 0.0, 0, best));
                entry.0 += ph;
                entry.1 += e_she;
                entry.2 += 1;
            }
        }
    }

    let mut regions: Vec<PourbaixRegionCore> = accum
        .into_values()
        .map(|(sp, se, cnt, spec)| PourbaixRegionCore {
            species_id: spec.id.clone(),
            formula: spec.formula.clone(),
            name_zh: spec.name_zh.clone(),
            domain: spec.domain.clone(),
            centroid_ph: ((sp / cnt.max(1) as f64) * 100.0).round() / 100.0,
            centroid_e: ((se / cnt.max(1) as f64) * 100.0).round() / 100.0,
            cell_count: cnt,
        })
        .collect();
    regions.sort_by(|a, b| b.cell_count.cmp(&a.cell_count));

    let water_slope_v_per_ph = (R_KJ_MOL_K * temp_k * std::f64::consts::LN_10) / F_KJ_V_MOL;
    PourbaixResultCore {
        ion_conc_m,
        temp_k,
        ph_min,
        ph_max,
        e_min,
        e_max,
        ph_steps,
        e_steps,
        cells,
        regions,
        water_slope_v_per_ph,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn haber_bosch_and_pourbaix_fe_work() {
        let res = solve_thermo_sweep_core(&SweepRequest {
            delta_h_kj: -92.2,
            delta_s_j: -198.8,
            t_min_k: 300.0,
            t_max_k: 900.0,
            pressure_bar: 100.0,
            steps: 13,
            species: vec![
                SweepSpeciesInput { key: "N2".into(), phase: "gas".into(), stoich_coeff: -1.0, initial_moles: 1.0 },
                SweepSpeciesInput { key: "H2".into(), phase: "gas".into(), stoich_coeff: -3.0, initial_moles: 3.0 },
                SweepSpeciesInput { key: "NH3".into(), phase: "gas".into(), stoich_coeff: 2.0, initial_moles: 0.0 },
            ],
        });
        assert_eq!(res.points.len(), 13);
        assert!(res.points[0].extent > res.points[12].extent);

        let pbx = compute_pourbaix_core(&PourbaixRequest {
            species: vec![
                PourbaixSpeciesInput { id: "Fe".into(), formula: "Fe(s)".into(), name_zh: "Fe".into(), domain: "immunity".into(), metal_count: 1.0, ox_state: 0.0, oxygen_count: 0.0, hydrogen_count: 0.0, dgf_kj_mol: 0.0, is_aqueous: false },
                PourbaixSpeciesInput { id: "Fe2+".into(), formula: "Fe2+".into(), name_zh: "Fe2+".into(), domain: "corrosion".into(), metal_count: 1.0, ox_state: 2.0, oxygen_count: 0.0, hydrogen_count: 0.0, dgf_kj_mol: -84.93, is_aqueous: true },
            ],
            ion_conc_m: 1e-6,
            temp_k: 298.15,
            ph_steps: 14,
            e_steps: 14,
        });
        assert_eq!(pbx.cells.len(), 196);
        assert!(!pbx.regions.is_empty());
    }
}
