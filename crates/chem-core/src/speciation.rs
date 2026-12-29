//! L0 Speciation & Medium Solver (`speciation.rs`):
//! Cleanly split into:
//! - **L0a (Thermodynamic Medium & Equilibrium Speciation)**: solvent dielectric ε, proticity,
//!   water activity (a_w), ionic dissociation, effective pH, and dehydrating acid medium detection.
//! - **L0b (Catalyst Pre-Activation & Promoter Recognition)**: transition-metal hydrogenation
//!   catalysts (Pd/Pt/Ni/Rh/Ru), Lewis-acid SEAr/Friedel-Crafts catalysts (FeX3/AlX3), Brønsted
//!   acid promoters, and Pd(II)+PR3 -> Pd(0)L2 precatalyst activation (distinct from equilibrium).

use crate::graph::ChemGraph;
use crate::reactivity::{compute_atom_oxidation_states, profile_species, SpeciesReactivityProfile};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalystActivationEvent {
    pub catalyst_indices: Vec<usize>,
    pub active_species: String,
    /// `"hydrogenation_metal"` | `"lewis_acid_sear"` | `"bronsted_acid_promoter"` | `"pd0_cross_coupling"` | `"oxide_decomp"`
    pub mechanism_class: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeciesState {
    pub index: usize,
    pub id: String,
    pub formula: String,
    pub is_dissociated: bool,
    pub is_strong_acid: bool,
    pub is_strong_base: bool,
    pub is_dehydrating_acid: bool,
    pub is_catalyst_precursor: bool,
    pub is_oxidizing_radical: bool,
    pub max_oxidation_state: i32,
    pub role_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeciationReport {
    pub solvent: String,
    pub temp_k: f64,
    /// Static relative dielectric constant ε_r of the reaction medium (L0a)
    pub dielectric_eps: f64,
    pub water_activity: f64,
    pub is_protic: bool,
    pub is_nonpolar_aprotic: bool,
    pub is_anhydrous_or_neat: bool,
    pub is_dehydrating_medium: bool,
    pub estimated_ph: Option<f64>,
    pub species: Vec<SpeciesState>,
    /// L0b recognized active catalysts & pre-activation events
    #[serde(default)]
    pub l0b_catalysts: Vec<CatalystActivationEvent>,
    pub notes: Vec<String>,
}

fn is_transition_metal(z: u8) -> bool {
    matches!(z, 21..=30 | 39..=48 | 72..=80)
}

fn has_ionic_counterion(g: &ChemGraph) -> bool {
    g.atoms.iter().any(|a| a.formal_charge != 0)
}

fn is_dehydrating_oxyacid(g: &ChemGraph, prof: &SpeciesReactivityProfile) -> bool {
    if prof.pka_acid.map(|p| p > -1.5).unwrap_or(true) {
        return false;
    }
    let oh_count = g
        .atoms
        .iter()
        .filter(|a| {
            a.atomic_num == 8
                && (a.implicit_h >= 1
                    || g.bonds.iter().any(|b| {
                        let other = if b.from == a.id {
                            b.to
                        } else if b.to == a.id {
                            b.from
                        } else {
                            return false;
                        };
                        g.atoms.iter().any(|h| h.id == other && h.atomic_num == 1)
                    }))
        })
        .count();
    let oxo_count = g
        .bonds
        .iter()
        .filter(|b| b.order >= 2)
        .filter(|b| {
            g.atoms
                .iter()
                .any(|a| (a.id == b.from || a.id == b.to) && a.atomic_num == 8)
        })
        .count();
    oh_count >= 2 && oxo_count >= 2
}

/// Solve L0 medium & species speciation for an arbitrary reactant pool.
pub fn solve_speciation(
    reactants: &[ChemGraph],
    solvent: &str,
    temp_k: f64,
) -> SpeciationReport {
    let solv = solvent.trim().to_ascii_lowercase();
    let is_water = solv == "water" || solv == "aqueous" || solv == "h2o";
    let is_protic = is_water || solv == "protic_alcohol" || solv == "meoh" || solv == "etoh";
    let is_nonpolar_aprotic = matches!(solv.as_str(), "toluene" | "ccl4" | "dcm" | "hexane");
    let is_anhydrous_or_neat = matches!(
        solv.as_str(),
        "neat" | "anhydrous_thf" | "dcm" | "toluene" | "ccl4" | "hexane" | "dmso" | "dmf" | "mecn"
    );

    let has_water_reactant = reactants
        .iter()
        .any(|g| profile_species(g).tags.iter().any(|t| t == "water"));

    let water_activity = if is_water {
        1.0
    } else if has_water_reactant {
        0.5
    } else if is_protic {
        0.2
    } else if matches!(solv.as_str(), "dmso" | "dmf" | "mecn" | "acetone") {
        0.02
    } else {
        0.0
    };

    let dielectric_eps = match solv.as_str() {
        "water" | "aqueous" | "h2o" => 78.4,
        "dmso" => 46.7,
        "dmf" => 36.7,
        "mecn" => 37.5,
        "meoh" => 32.7,
        "protic_alcohol" | "etoh" => 24.5,
        "acetone" => 20.7,
        "dcm" => 8.9,
        "anhydrous_thf" | "thf" => 7.6,
        "toluene" => 2.38,
        "ccl4" => 2.24,
        "hexane" => 1.89,
        _ => if has_water_reactant { 40.0 } else { 4.0 },
    };

    let mut species = Vec::with_capacity(reactants.len());
    let mut l0b_catalysts: Vec<CatalystActivationEvent> = Vec::new();
    let mut notes = Vec::new();
    let mut min_pka_acid: Option<f64> = None;
    let mut max_pka_base: Option<f64> = None;
    let mut any_dehydrating_acid = false;

    for (idx, g) in reactants.iter().enumerate() {
        let prof = profile_species(g);
        let ox_map = compute_atom_oxidation_states(g);
        let max_os = ox_map.values().copied().max().unwrap_or(0);

        let is_strong_acid = prof.pka_acid.map(|p| p <= 1.0).unwrap_or(false);
        let is_strong_base = prof.pka_conj_acid.map(|p| p >= 13.0).unwrap_or(false);
        let dehyd_acid = is_dehydrating_oxyacid(g, &prof);
        if dehyd_acid {
            any_dehydrating_acid = true;
        }
        if let Some(p) = prof.pka_acid {
            min_pka_acid = Some(min_pka_acid.map_or(p, |cur| cur.min(p)));
        }
        if let Some(p) = prof.pka_conj_acid {
            max_pka_base = Some(max_pka_base.map_or(p, |cur| cur.max(p)));
        }

        let is_ionic = has_ionic_counterion(g);
        let is_dissociated = is_ionic && (is_protic || matches!(solv.as_str(), "dmso" | "dmf" | "mecn"));
        let is_tm_catalyst_precursor = g.atoms.len() == 1
            && matches!(g.atoms[0].atomic_num, 28 | 46 | 78 | 45 | 44 | 77)
            && g.atoms[0].formal_charge == 0;
        let is_lewis_halide_cat = g.atoms.len() == 4
            && g.atoms.iter().any(|a| matches!(a.atomic_num, 13 | 26))
            && g.atoms
                .iter()
                .filter(|a| matches!(a.atomic_num, 17 | 35))
                .count()
                == 3;
        let is_ag_epox_cat = g.atoms.len() == 1
            && g.atoms[0].atomic_num == 47
            && g.atoms[0].formal_charge == 0;
        if is_ag_epox_cat {
            l0b_catalysts.push(CatalystActivationEvent {
                catalyst_indices: vec![idx],
                active_species: "Ag(0) 表面氧环氧化催化位点".to_string(),
                mechanism_class: "silver_epoxidation".to_string(),
                note: "L0b 识别银催化剂（促进烯烃与 O₂ 选择性 2:1 环氧化）".to_string(),
            });
        } else if is_tm_catalyst_precursor {
            l0b_catalysts.push(CatalystActivationEvent {
                catalyst_indices: vec![idx],
                active_species: format!("{}(0) 表面催化位点", prof.formula),
                mechanism_class: "hydrogenation_metal".to_string(),
                note: "L0b 识别零价过渡金属加氢/偶联催化剂".to_string(),
            });
        } else if is_lewis_halide_cat {
            l0b_catalysts.push(CatalystActivationEvent {
                catalyst_indices: vec![idx],
                active_species: prof.formula.clone(),
                mechanism_class: "lewis_acid_sear".to_string(),
                note: "L0b 识别三卤化路易斯酸催化剂（亲电芳环取代/Friedel-Crafts 活化）".to_string(),
            });
        }
        let is_ox_rad = prof.is_radical && prof.oxidant_e0_v.map(|e| e >= 0.9).unwrap_or(false);

        let role_summary = if is_ag_epox_cat {
            "银氧化催化剂".to_string()
        } else if is_tm_catalyst_precursor {
            "过渡金属催化剂".to_string()
        } else if is_lewis_halide_cat {
            "路易斯酸催化剂".to_string()
        } else if dehyd_acid && is_anhydrous_or_neat {
            "浓脱水强酸".to_string()
        } else if is_strong_acid {
            "强质子酸".to_string()
        } else if prof.is_strong_hydride {
            "强氢负离子还原剂".to_string()
        } else if is_ox_rad {
            "氧化性开壳层自由基".to_string()
        } else if max_os >= 6 && g.atoms.iter().any(|a| is_transition_metal(a.atomic_num)) {
            "高价含氧金属强氧化剂".to_string()
        } else if is_strong_base {
            "强碱".to_string()
        } else if is_ionic {
            if is_dissociated {
                "解离离子盐".to_string()
            } else {
                "未解离离子盐/固相".to_string()
            }
        } else {
            "中性底物/试剂".to_string()
        };

        species.push(SpeciesState {
            index: idx,
            id: g.id.clone(),
            formula: prof.formula,
            is_dissociated,
            is_strong_acid,
            is_strong_base,
            is_dehydrating_acid: dehyd_acid,
            is_catalyst_precursor: is_ag_epox_cat || is_tm_catalyst_precursor || is_lewis_halide_cat,
            is_oxidizing_radical: is_ox_rad,
            max_oxidation_state: max_os,
            role_summary,
        });
    }

    // L0b precatalyst + phosphine ligand pre-activation: Pd(II) + PR3 -> Pd(0)L2
    let pd_idx = reactants.iter().position(|g| g.atoms.iter().any(|a| a.atomic_num == 46) && g.atoms.len() > 1);
    let pr3_idx = reactants.iter().position(|g| g.atoms.iter().any(|a| a.atomic_num == 15) && g.atoms.iter().any(|a| a.atomic_num == 6));
    if let (Some(pi), Some(li)) = (pd_idx, pr3_idx) {
        if pi != li {
            l0b_catalysts.push(CatalystActivationEvent {
                catalyst_indices: vec![pi, li],
                active_species: "Pd(0)L₂".to_string(),
                mechanism_class: "pd0_cross_coupling".to_string(),
                note: "L0b 预催化剂原位还原活化：Pd(II) + PR₃ → Pd(0)L₂".to_string(),
            });
        }
    }
    // L0b Brønsted acid promoter for multi-reactant catalysis (e.g. nitration, esterification, hydration)
    for sp in &species {
        if sp.is_strong_acid && reactants.len() >= 3 {
            l0b_catalysts.push(CatalystActivationEvent {
                catalyst_indices: vec![sp.index],
                active_species: format!("H⁺ ({})", sp.formula),
                mechanism_class: "bronsted_acid_promoter".to_string(),
                note: "L0b 识别强质子酸助剂/催化介质".to_string(),
            });
        }
    }

    let is_dehydrating_medium = any_dehydrating_acid && water_activity < 0.05;
    let estimated_ph = if is_water {
        match (min_pka_acid, max_pka_base) {
            (Some(pa), Some(pb)) if pa <= 1.0 && pb >= 13.0 => Some(7.0),
            (Some(pa), _) if pa <= 1.0 => Some(0.5),
            (Some(pa), _) if pa <= 6.0 => Some((pa * 0.5).clamp(1.5, 6.5)),
            (_, Some(pb)) if pb >= 13.0 => Some(13.5),
            (_, Some(pb)) if pb >= 8.0 => Some((7.0 + pb * 0.5).min(13.0)),
            _ => Some(7.0),
        }
    } else {
        None
    };

    if is_dehydrating_medium {
        notes.push("检测到无水/低水活度强脱水含氧酸介质（a_w ≈ 0），优先考虑强脱水酸酐生成与剧烈放热风险。".to_string());
    } else if is_water && estimated_ph.map(|p| p <= 2.0).unwrap_or(false) {
        notes.push("强酸性水相介质（pH < 2），促进质子化与水相外层氧化还原。".to_string());
    }

    SpeciationReport {
        solvent: solv,
        temp_k,
        dielectric_eps,
        water_activity,
        is_protic,
        is_nonpolar_aprotic,
        is_anhydrous_or_neat,
        is_dehydrating_medium,
        estimated_ph,
        species,
        l0b_catalysts,
        notes,
    }
}
