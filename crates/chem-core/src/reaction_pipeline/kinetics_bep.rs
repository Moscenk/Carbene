//! Pure-Rust Bell–Evans–Polanyi (BEP) + Eyring kinetic barrier estimator.
//!
//! Single source of truth for `estimateKineticBarrierBep` & `buildKineticFromBarrier`
//! in `src/kernel/propertyReactivityEngine.ts`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KineticAssessmentCore {
    pub reaction_class: String,
    pub delta_g_kj_mol: f64,
    pub delta_g_dagger_kj_mol: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub half_life_seconds: Option<f64>,
    pub temp_k: f64,
    pub half_life_label: String,
    /// "instantaneous" | "room_temp_feasible" | "needs_heating_or_catalyst" | "kinetically_blocked"
    pub kinetic_verdict: String,
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn format_precision_6(v: f64) -> f64 {
    if v == 0.0 || !v.is_finite() {
        return v;
    }
    let exp = v.abs().log10().floor() as i32;
    let factor = 10.0_f64.powi(5 - exp);
    (v * factor).round() / factor
}

/// BEP parameters `(e0_kj, alpha, floor_kj)` matching TS reference exactly.
fn bep_params(reaction_class: &str) -> (f64, f64, f64) {
    match reaction_class {
        "acid_base" => (6.0, 0.15, 2.0),
        "ionic_precipitation" => (10.0, 0.10, 4.0),
        "hydrolysis_halide" => (22.0, 0.20, 12.0),
        "hydride_quench" => (18.0, 0.15, 10.0),
        "inorganic_redox_fast" => (32.0, 0.25, 18.0),
        "acyl_substitution" => (48.0, 0.30, 22.0),
        "alkene_electrophilic_addition" => (56.0, 0.30, 28.0),
        "carbonyl_reduction" => (54.0, 0.30, 26.0),
        "carbonyl_addition" => (62.0, 0.35, 30.0),
        "michael_conjugate_addition" => (58.0, 0.30, 28.0),
        "isocyanate_addition" => (46.0, 0.25, 22.0),
        "diels_alder_cycloaddition" => (78.0, 0.25, 42.0),
        "antiaromatic_instability" => (20.0, 0.15, 10.0),
        "sn2_nucleophilic" => (96.0, 0.25, 45.0),
        "eas_aromatic" => (95.0, 0.50, 35.0),
        "aromatic_halogenation" => (106.0, 0.35, 76.0),
        "aromatic_sulfonation" => (96.0, 0.40, 72.0),
        "aromatic_nitration" => (88.0, 0.35, 62.0),
        "friedel_crafts" => (95.0, 0.35, 70.0),
        "combustion_alkane" => (195.0, 0.10, 165.0),
        "kinetically_blocked_gas" => (185.0, 0.10, 155.0),
        "radical_abstraction" => (55.0, 0.35, 20.0),
        "halogen_pseudohalide_substitution" => (58.0, 0.17, 36.0),
        _ => (85.0, 0.40, 20.0),
    }
}

/// Layer 2: Bell–Evans–Polanyi (BEP) + Eyring kinetic barrier estimator.
pub fn estimate_kinetic_barrier_bep_core(
    reaction_class: &str,
    delta_g_kj_mol: f64,
    temp_k: f64,
) -> KineticAssessmentCore {
    let t = temp_k.clamp(0.0, 9999.0);
    let (e0, alpha, floor) = bep_params(reaction_class);
    let phys_floor = if delta_g_kj_mol > 0.0 {
        delta_g_kj_mol + floor.mul_add(0.5, 0.0).max(2.0)
    } else {
        floor
    };
    let delta_g_dagger = phys_floor.max(e0 + alpha * delta_g_kj_mol);
    build_kinetic_from_barrier_core(reaction_class, delta_g_kj_mol, delta_g_dagger, t)
}

/// Compute Eyring rate constant, half-life, and verdict directly from barrier ΔG‡.
pub fn build_kinetic_from_barrier_core(
    reaction_class: &str,
    delta_g_kj_mol: f64,
    delta_g_dagger: f64,
    temp_k: f64,
) -> KineticAssessmentCore {
    let t = temp_k.clamp(0.0, 9999.0);
    let safe_barrier = if delta_g_kj_mol > 0.0 {
        delta_g_dagger.max(delta_g_kj_mol + 1.0)
    } else {
        delta_g_dagger.max(0.0)
    };
    let t_safe = t.max(1e-3);
    let kb_t_over_h = 2.083_661_9e10 * t_safe;
    let exponent = if t <= 1e-3 {
        -1e9
    } else {
        -(safe_barrier * 1000.0) / (8.314_462_6 * t_safe)
    };
    let k = if exponent < -700.0 {
        0.0
    } else {
        kb_t_over_h * exponent.exp()
    };
    let half_life_s = if k > 1e-30 { 0.693_147 / k } else { f64::INFINITY };

    let half_life_label = if half_life_s < 1e-3 {
        "< 1 ms · 瞬时".to_string()
    } else if half_life_s < 1.0 {
        format!("{} ms · 极快", (half_life_s * 1000.0).round() as i64)
    } else if half_life_s < 60.0 {
        format!("{half_life_s:.1} s · 秒级")
    } else if half_life_s < 3600.0 {
        format!("{:.1} min · 分钟级", half_life_s / 60.0)
    } else if half_life_s < 86400.0 * 30.0 {
        format!("{:.1} h · 小时/天级", half_life_s / 3600.0)
    } else {
        "> 1 年 · 动力学阻滞".to_string()
    };

    let kinetic_verdict = if !half_life_s.is_finite() || half_life_s > 86400.0 * 30.0 {
        "kinetically_blocked"
    } else if half_life_s > 3600.0 {
        "needs_heating_or_catalyst"
    } else if half_life_s > 1.0 {
        "room_temp_feasible"
    } else {
        "instantaneous"
    };

    KineticAssessmentCore {
        reaction_class: reaction_class.to_string(),
        delta_g_kj_mol: round1(delta_g_kj_mol),
        delta_g_dagger_kj_mol: round1(safe_barrier),
        half_life_seconds: if half_life_s.is_finite() {
            Some(format_precision_6(half_life_s))
        } else {
            None
        },
        temp_k: t,
        half_life_label,
        kinetic_verdict: kinetic_verdict.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acid_base_is_instantaneous() {
        let k = estimate_kinetic_barrier_bep_core("acid_base", -80.0, 298.15);
        assert_eq!(k.kinetic_verdict, "instantaneous");
        assert!(k.delta_g_dagger_kj_mol <= 5.0);
    }

    #[test]
    fn endergonic_respects_physical_floor() {
        let k = estimate_kinetic_barrier_bep_core("sn2_nucleophilic", 40.0, 298.15);
        assert!(k.delta_g_dagger_kj_mol >= 40.0);
    }
}
