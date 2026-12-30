//! L0 Speciation & Medium Solver (`speciation.rs`):
//! Cleanly split into:
//! - **L0a (Thermodynamic Medium & Equilibrium Speciation)**: solvent dielectric ε, proticity,
//!   water activity (a_w), ionic dissociation, effective pH, and dehydrating acid medium detection.
//! - **L0b (Catalyst Pre-Activation & Promoter Recognition)**: transition-metal hydrogenation
//!   catalysts (Pd/Pt/Ni/Rh/Ru), Lewis-acid SEAr/Friedel-Crafts catalysts (FeX3/AlX3), Brønsted
//!   acid promoters, and Pd(II)+PR3 -> Pd(0)L2 precatalyst activation (distinct from equilibrium).

use crate::graph::ChemGraph;
use crate::reactivity::{compute_atom_oxidation_states, profile_species, SpeciesReactivityProfile};
use crate::reference_db::all_ksp_entries;
use serde::{Deserialize, Serialize};

const R_GAS_J_MOL_K: f64 = 8.314_462_618;
const FARADAY_C_MOL: f64 = 96_485.332_12;

/// Layer 0 Nernst thermodynamic stability window of liquid water at `(pH, temp_k)`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaterStabilityWindow {
    pub ph: f64,
    /// Lower bound: `2H+ + 2e- -> H2` (`E_H2 = -slope * pH`)
    pub e_h2_evolution_v: f64,
    /// Upper bound: `O2 + 4H+ + 4e- -> 2H2O` (`E_O2 = 1.229 - slope * pH`)
    pub e_o2_evolution_v: f64,
    pub note: String,
}

/// Layer 0 aqueous speciation hint derived from Nernst window, `reference_db::all_ksp_entries`, and `log β`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AqueousEquilibriumHint {
    /// `"hydrolysis_window"` | `"ksp_precipitation"` | `"complexation_log_beta"`
    pub kind: String,
    pub species_indices: Vec<usize>,
    pub detail: String,
    #[serde(default)]
    pub log_k: Option<f64>,
}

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
    /// Layer 0 Nernst water-stability window (present for aqueous media)
    #[serde(default)]
    pub water_stability_window: Option<WaterStabilityWindow>,
    /// Layer 0 hydrolysis / Ksp precipitation / log β complexation hints
    #[serde(default)]
    pub aqueous_hints: Vec<AqueousEquilibriumHint>,
    /// Layer 1 physical paradigm routing label
    #[serde(default)]
    pub paradigm: String,
    /// Layer 0 kinetic inertness flag for elemental sulfur (S/S8) below 160 °C without activator
    #[serde(default)]
    pub inert_sulfur_blocked: bool,
    /// Optional sulfur + alkyne temperature/medium regime classification
    #[serde(default)]
    pub sulfur_regime: Option<String>,
    pub notes: Vec<String>,
}

/// Layer 0 kinetic gate result for elemental sulfur (`S` / `S₈`) in organic/inorganic mixtures.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SulfurKineticGate {
    pub has_elemental_sulfur: bool,
    pub inert_blocked: bool,
    pub has_activator: bool,
    pub has_alkyne: bool,
    /// `"inert_s8_ambient"` | `"superbase_trofimov"` | `"thermal_thiophene"` | `"thermal_pyrolysis"` | `"activated"` | `"none"`
    pub regime: String,
    pub reason: Option<String>,
}

/// True when a graph represents neutral elemental sulfur (`S` or cyclic `S₈`, `Sₙ` with `1 <= n <= 8`).
pub fn is_elemental_sulfur_graph(g: &ChemGraph) -> bool {
    !g.atoms.is_empty()
        && g.atoms.len() <= 8
        && g.atoms
            .iter()
            .all(|a| a.atomic_num == 16 && a.formal_charge == 0 && a.implicit_h == 0)
}

fn has_acetylene_like_alkyne(g: &ChemGraph) -> bool {
    g.bonds.iter().any(|b| {
        if b.order != 3 {
            return false;
        }
        let f = g.atoms.iter().find(|a| a.id == b.from);
        let t = g.atoms.iter().find(|a| a.id == b.to);
        matches!((f, t), (Some(a), Some(c)) if a.atomic_num == 6 && c.atomic_num == 6)
    })
}

/// Evaluate Layer 0 kinetic inertness and regime for elemental sulfur (`S`/`S₈`).
/// At ambient temperature (`T < 433 K` / 160 °C) without strong base+polar aprotic medium,
/// alkali metal, strong hydride, or strong oxidizer, cyclic S₈ is kinetically inert and must
/// NOT be fed to organic ReactionT5v2 / GraphEdit models (which hallucinate `[Sn]` tin products).
pub fn evaluate_sulfur_kinetic_gate(
    reactants: &[ChemGraph],
    solvent: &str,
    temp_k: f64,
) -> SulfurKineticGate {
    let has_elemental_sulfur = reactants.iter().any(is_elemental_sulfur_graph);
    if !has_elemental_sulfur {
        return SulfurKineticGate {
            has_elemental_sulfur: false,
            inert_blocked: false,
            has_activator: false,
            has_alkyne: false,
            regime: "none".to_string(),
            reason: None,
        };
    }
    let solv = solvent.trim().to_ascii_lowercase();
    let is_dmso_like = solv.contains("dmso")
        || solv.contains("hmpt")
        || solv.contains("hmpa")
        || solv.contains("dmf");
    let has_strong_base = reactants.iter().any(|g| {
        g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge < 0)
            || (g.atoms.iter().any(|a| matches!(a.atomic_num, 3 | 11 | 19))
                && g.atoms.iter().any(|a| a.atomic_num == 8 && a.implicit_h >= 1))
    });
    let has_alkali_metal = reactants.iter().any(|g| {
        g.atoms.len() == 1 && matches!(g.atoms[0].atomic_num, 3 | 11 | 19 | 37 | 55)
            && g.atoms[0].formal_charge == 0
    });
    let has_strong_oxidizer = reactants.iter().any(|g| {
        let prof = profile_species(g);
        prof.is_dioxygen || prof.oxidant_e0_v.unwrap_or(0.0) >= 0.85
            || g.atoms.iter().any(|a| matches!(a.atomic_num, 9 | 17 | 35) && g.atoms.len() <= 2)
    });
    let has_strong_hydride = reactants.iter().any(|g| profile_species(g).is_strong_hydride);
    let has_activator = has_alkali_metal
        || has_strong_oxidizer
        || has_strong_hydride
        || (has_strong_base && is_dmso_like);
    let has_alkyne = reactants.iter().any(has_acetylene_like_alkyne);
    let has_superbase_system = has_strong_base && is_dmso_like;

    if has_alkyne && has_superbase_system && temp_k >= 343.15 && temp_k <= 423.15 {
        return SulfurKineticGate {
            has_elemental_sulfur: true,
            inert_blocked: false,
            has_activator: true,
            has_alkyne: true,
            regime: "superbase_trofimov".to_string(),
            reason: Some(
                "超碱介质（KOH/DMSO/H₂O，70–150 °C）活化环状 S₈ 开环生成硫化物阴离子，与乙炔经 Trofimov 途径生成二乙烯基硫醚 (C=CSC=C)".to_string(),
            ),
        };
    }
    if has_alkyne && temp_k >= 973.15 {
        return SulfurKineticGate {
            has_elemental_sulfur: true,
            inert_blocked: false,
            has_activator: true,
            has_alkyne: true,
            regime: "thermal_pyrolysis".to_string(),
            reason: Some(
                "超高温（>700 °C）下硫与乙炔发生热裂解，趋向生成 CS₂ + H₂S + C(s)".to_string(),
            ),
        };
    }
    if has_alkyne && temp_k >= 673.15 && temp_k <= 823.15 {
        return SulfurKineticGate {
            has_elemental_sulfur: true,
            inert_blocked: false,
            has_activator: true,
            has_alkyne: true,
            regime: "thermal_thiophene".to_string(),
            reason: Some(
                "高温（400–550 °C）下 S₈ 裂解为活性硫自由基/S₂，与乙炔按 1:2 计量环化生成噻吩 (C₄H₄S)".to_string(),
            ),
        };
    }
    if !has_activator && temp_k < 433.15 {
        return SulfurKineticGate {
            has_elemental_sulfur: true,
            inert_blocked: true,
            has_activator: false,
            has_alkyne,
            regime: "inert_s8_ambient".to_string(),
            reason: Some(
                "室温下固态单质硫以惰性八元环 S₈ 存在（开环活化能约 130 kJ/mol），当前温度/介质下动力学受阻；需升温至 >160–400 °C 或加入超碱介质 (KOH/DMSO) / 催化剂活化，已跳过有机 ReactionT5v2/GraphEdit 以防 OOD 错配幻觉。".to_string(),
            ),
        };
    }
    SulfurKineticGate {
        has_elemental_sulfur: true,
        inert_blocked: false,
        has_activator,
        has_alkyne,
        regime: "activated".to_string(),
        reason: None,
    }
}

/// Pure-topology Layer 0 cyclic hemiacetal ring-chain tautomer opener (D-glucose/galactose/mannose/ribose/maltose -> open-chain -CHO).
/// Strictly ignores acetals/glycosides (no free `-OH` on the anomeric carbon). Zero production `.unwrap()`.
pub fn open_cyclic_hemiacetal(graph: &ChemGraph) -> Option<ChemGraph> {
    use crate::descriptors::refresh_l1_overlays;
    use crate::rings::perceive_rings_and_aromaticity;
    use crate::topology::MolTopology;

    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);
    let mut candidate: Option<(u32, u32, u32, u32)> = None; // (c_anom_id, o_ring_id, o_oh_id, ring_bond_id)

    for ring in &rings.rings {
        if ring.len() != 5 && ring.len() != 6 {
            continue;
        }
        let r_set: std::collections::HashSet<usize> = ring.iter().copied().collect();
        for (ri, &o_idx) in ring.iter().enumerate() {
            let o_atom = &graph.atoms[o_idx];
            if o_atom.atomic_num != 8 || o_atom.formal_charge != 0 || topo.degree[o_idx] != 2 {
                continue;
            }
            let adj_in_ring = [ring[(ri + ring.len() - 1) % ring.len()], ring[(ri + 1) % ring.len()]];
            for c_idx in adj_in_ring {
                let c_atom = &graph.atoms[c_idx];
                if c_atom.atomic_num != 6 || c_atom.formal_charge != 0 {
                    continue;
                }
                let c_nbs = topo.neighbors(c_idx);
                if c_nbs.iter().any(|e| e.order > 1) {
                    continue;
                }
                let c_exp_h = c_nbs.iter().filter(|e| graph.atoms[e.to].atomic_num == 1).count();
                if (c_atom.implicit_h as usize) + c_exp_h < 1 {
                    continue;
                }
                let Some(ring_edge) = c_nbs.iter().find(|e| e.to == o_idx && e.order == 1) else {
                    continue;
                };
                // Must have an exocyclic free -OH on the anomeric carbon (rules out glycosides/acetals!)
                let exo_oh = c_nbs.iter().find(|e| {
                    if r_set.contains(&e.to) || e.order != 1 {
                        return false;
                    }
                    let oa = &graph.atoms[e.to];
                    if oa.atomic_num != 8 || oa.formal_charge != 0 {
                        return false;
                    }
                    let o_exp_h = topo
                        .neighbors(e.to)
                        .iter()
                        .filter(|ne| graph.atoms[ne.to].atomic_num == 1)
                        .count();
                    let o_heavy = topo
                        .neighbors(e.to)
                        .iter()
                        .filter(|ne| graph.atoms[ne.to].atomic_num > 1)
                        .count();
                    o_heavy == 1 && (oa.implicit_h as usize) + o_exp_h >= 1
                });
                if let Some(oh_edge) = exo_oh {
                    candidate = Some((
                        c_atom.id,
                        o_atom.id,
                        graph.atoms[oh_edge.to].id,
                        graph.bonds[ring_edge.bond_idx].id,
                    ));
                    break;
                }
            }
            if candidate.is_some() {
                break;
            }
        }
        if candidate.is_some() {
            break;
        }
    }

    let (c_id, o_ring_id, o_oh_id, ring_bond_id) = candidate?;
    let mut out = graph.clone();
    out.bonds.retain(|b| b.id != ring_bond_id);
    for b in &mut out.bonds {
        if (b.from == c_id && b.to == o_oh_id) || (b.from == o_oh_id && b.to == c_id) {
            b.order = 2;
            b.stereo = crate::graph::BondStereo::None;
        }
    }
    let mut exp_h_to_drop: Option<u32> = None;
    for b in &out.bonds {
        let other = if b.from == o_oh_id {
            Some(b.to)
        } else if b.to == o_oh_id {
            Some(b.from)
        } else {
            None
        };
        if let Some(oid) = other {
            if out.atoms.iter().any(|a| a.id == oid && a.atomic_num == 1) {
                exp_h_to_drop = Some(oid);
                break;
            }
        }
    }
    if let Some(hid) = exp_h_to_drop {
        out.bonds.retain(|b| b.from != hid && b.to != hid);
        out.atoms.retain(|a| a.id != hid);
    } else if let Some(oh) = out.atoms.iter_mut().find(|a| a.id == o_oh_id) {
        oh.implicit_h = oh.implicit_h.saturating_sub(1);
    }
    if let Some(orng) = out.atoms.iter_mut().find(|a| a.id == o_ring_id) {
        orng.implicit_h = orng.implicit_h.saturating_add(1);
    }
    // Clear stereo markers invalidated by ring opening
    out.stereo.chiral_centers.retain(|c| c.atom_id != c_id);
    out.perceive_implicit_h_and_lone_pairs();
    refresh_l1_overlays(&mut out);
    Some(out)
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

    let water_stability_window = if is_water {
        let ph = estimated_ph.unwrap_or(7.0);
        let slope = (R_GAS_J_MOL_K * temp_k.max(200.0) / FARADAY_C_MOL) * std::f64::consts::LN_10;
        let e_h2 = (-slope * ph * 1000.0).round() / 1000.0;
        let e_o2 = ((1.229 - slope * ph) * 1000.0).round() / 1000.0;
        Some(WaterStabilityWindow {
            ph,
            e_h2_evolution_v: e_h2,
            e_o2_evolution_v: e_o2,
            note: format!("水稳定窗口（pH={ph:.1}, {temp_k:.1} K）：析氢 {e_h2:.3} V ~ 析氧 {e_o2:.3} V vs SHE"),
        })
    } else {
        None
    };

    // Layer 0 aqueous speciation hints (hydrolysis window, Ksp precipitation, log β complexation)
    let mut aqueous_hints: Vec<AqueousEquilibriumHint> = Vec::new();
    let has_strong_base_aq = is_water && estimated_ph.unwrap_or(7.0) >= 12.0;
    let has_carbon_org = reactants
        .iter()
        .any(|g| g.atoms.iter().filter(|a| a.atomic_num == 6).count() >= 1 && g.atoms.iter().any(|a| a.atomic_num == 1 || a.implicit_h > 0));
    let mut present_cations: Vec<(&'static str, usize)> = Vec::new();
    let mut present_anions: Vec<(&'static str, usize)> = Vec::new();
    let mut nh3_idx: Option<usize> = None;
    let mut cn_idx: Option<usize> = None;
    let mut oh_idx: Option<usize> = None;
    let mut cl_idx: Option<usize> = None;
    for (idx, g) in reactants.iter().enumerate() {
        let prof = profile_species(g);
        let is_single_si = g.atoms.len() == 1 && g.atoms[0].atomic_num == 14 && g.atoms[0].formal_charge == 0;
        let is_active_metal = g.atoms.len() == 1
            && matches!(g.atoms[0].atomic_num, 3 | 11 | 12 | 19 | 20 | 37 | 55 | 56)
            && g.atoms[0].formal_charge == 0;
        if is_water && (prof.is_strong_hydride || is_active_metal) {
            aqueous_hints.push(AqueousEquilibriumHint {
                kind: "hydrolysis_window".to_string(),
                species_indices: vec![idx],
                detail: format!("{} 电位低于水相析氢边界，遇水不可逆水解/放氢（禁生成稳定 NaH/LiAlH₄）", prof.formula),
                log_k: None,
            });
        } else if has_strong_base_aq && is_single_si {
            aqueous_hints.push(AqueousEquilibriumHint {
                kind: "hydrolysis_window".to_string(),
                species_indices: vec![idx],
                detail: "强碱水相（pH ≥ 12）下元素 Si 发生水解氧化生成硅酸根并放出 H₂（避免虚假氢化钠路径）".to_string(),
                log_k: None,
            });
        }
        // Check NH3 / CN- / OH- / Cl- ligands
        let heavy_n = g.atoms.iter().filter(|a| a.atomic_num == 7).count();
        let heavy_c = g.atoms.iter().filter(|a| a.atomic_num == 6).count();
        let heavy_o = g.atoms.iter().filter(|a| a.atomic_num == 8).count();
        let heavy_cl = g.atoms.iter().filter(|a| a.atomic_num == 17).count();
        if heavy_n == 1 && g.atoms.len() == 1 && g.atoms[0].formal_charge == 0 {
            nh3_idx = Some(idx);
        }
        if g.atoms.iter().any(|a| a.atomic_num == 7 && a.formal_charge == -1) && heavy_c == 1 && heavy_n == 1 {
            cn_idx = Some(idx);
        }
        if g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge == -1) && heavy_o >= 1 {
            oh_idx = Some(idx);
            present_anions.push(("OH-", idx));
        }
        if g.atoms.iter().any(|a| a.atomic_num == 17 && a.formal_charge == -1) && heavy_cl >= 1 {
            cl_idx = Some(idx);
            present_anions.push(("Cl-", idx));
        }
        if g.atoms.iter().any(|a| a.atomic_num == 35 && a.formal_charge == -1) {
            present_anions.push(("Br-", idx));
        }
        if g.atoms.iter().any(|a| a.atomic_num == 53 && a.formal_charge == -1) {
            present_anions.push(("I-", idx));
        }
        if g.atoms.iter().any(|a| a.atomic_num == 16 && a.formal_charge == -2) && heavy_o == 0 {
            present_anions.push(("S2-", idx));
        }
        if heavy_c == 1 && heavy_o == 3 && g.atoms.iter().any(|a| a.formal_charge < 0) {
            present_anions.push(("CO3^2-", idx));
        }
        if g.atoms.iter().any(|a| a.atomic_num == 16) && heavy_o == 4 {
            present_anions.push(("SO4^2-", idx));
        }
        for a in &g.atoms {
            let cat = match (a.atomic_num, a.formal_charge) {
                (47, 1) => Some("Ag+"),
                (56, 2) => Some("Ba2+"),
                (20, 2) => Some("Ca2+"),
                (12, 2) => Some("Mg2+"),
                (82, 2) => Some("Pb2+"),
                (29, 2) => Some("Cu2+"),
                (26, 3) => Some("Fe3+"),
                (26, 2) => Some("Fe2+"),
                (13, 3) => Some("Al3+"),
                (30, 2) => Some("Zn2+"),
                (25, 2) => Some("Mn2+"),
                (28, 2) => Some("Ni2+"),
                _ => None,
            };
            if let Some(c) = cat {
                present_cations.push((c, idx));
            }
        }
    }

    if is_water && !present_cations.is_empty() {
        let ksp_table = all_ksp_entries();
        let mut seen_ksp: std::collections::HashSet<String> = std::collections::HashSet::new();
        for &(cat, c_idx) in &present_cations {
            for &(an, a_idx) in &present_anions {
                if let Some(entry) = ksp_table.iter().find(|e| e.cation == cat && e.anion == an) {
                    if seen_ksp.insert(entry.formula.clone()) {
                        aqueous_hints.push(AqueousEquilibriumHint {
                            kind: "ksp_precipitation".to_string(),
                            species_indices: if c_idx == a_idx { vec![c_idx] } else { vec![c_idx, a_idx] },
                            detail: format!("水相难溶盐沉淀平衡：{}（{}，pKsp = {:.2}）", entry.formula, entry.color_zh, entry.p_ksp_298),
                            log_k: Some(-entry.p_ksp_298),
                        });
                    }
                }
            }
            // Typical aqueous cumulative stability constants (log β)
            if let Some(ni) = nh3_idx {
                let cplx = match cat {
                    "Ag+" => Some(("[Ag(NH3)2]+", 7.20)),
                    "Cu2+" => Some(("[Cu(NH3)4]2+", 12.60)),
                    "Zn2+" => Some(("[Zn(NH3)4]2+", 9.46)),
                    _ => None,
                };
                if let Some((lbl, log_b)) = cplx {
                    aqueous_hints.push(AqueousEquilibriumHint {
                        kind: "complexation_log_beta".to_string(),
                        species_indices: if c_idx == ni { vec![c_idx] } else { vec![c_idx, ni] },
                        detail: format!("氨配位络合平衡：{lbl}（log β ≈ {log_b:.2}）"),
                        log_k: Some(log_b),
                    });
                }
            }
            if let Some(oi) = oh_idx {
                let amph = match cat {
                    "Al3+" => Some(("[Al(OH)4]-", 33.00)),
                    "Zn2+" => Some(("[Zn(OH)4]2-", 15.50)),
                    _ => None,
                };
                if let Some((lbl, log_b)) = amph {
                    aqueous_hints.push(AqueousEquilibriumHint {
                        kind: "complexation_log_beta".to_string(),
                        species_indices: if c_idx == oi { vec![c_idx] } else { vec![c_idx, oi] },
                        detail: format!("强碱过量两性羟基配位：{lbl}（log β₄ ≈ {log_b:.2}）"),
                        log_k: Some(log_b),
                    });
                }
            }
            if let (Some(cni), "Ag+") = (cn_idx, cat) {
                aqueous_hints.push(AqueousEquilibriumHint {
                    kind: "complexation_log_beta".to_string(),
                    species_indices: if c_idx == cni { vec![c_idx] } else { vec![c_idx, cni] },
                    detail: "氰根强络合平衡：[Ag(CN)2]-（log β₂ ≈ 20.50）".to_string(),
                    log_k: Some(20.50),
                });
            }
            if let (Some(cli), "Fe3+") = (cl_idx, cat) {
                aqueous_hints.push(AqueousEquilibriumHint {
                    kind: "complexation_log_beta".to_string(),
                    species_indices: if c_idx == cli { vec![c_idx] } else { vec![c_idx, cli] },
                    detail: "氯配位弱络合：[FeCl4]- / [FeCl]2+（log β₁ ≈ 1.48）".to_string(),
                    log_k: Some(1.48),
                });
            }
        }
    }

    // Layer 1 physical paradigm routing
    let has_macromol = reactants.iter().any(|g| g.atoms.len() > 48);
    let has_catalyst = !l0b_catalysts.is_empty();
    let has_radical = species.iter().any(|s| s.is_oxidizing_radical)
        || reactants.iter().any(|g| g.atoms.iter().any(|a| a.radical_electrons > 0));
    let has_conjugated_diene = reactants.iter().any(|g| {
        g.bonds.iter().filter(|b| b.order == 2).count() >= 2
            && g.atoms.iter().all(|a| matches!(a.atomic_num, 1 | 6 | 7 | 8))
    });
    let has_dienophile = reactants.len() >= 2
        && reactants.iter().any(|g| g.bonds.iter().any(|b| b.order >= 2));
    let has_strong_ionic_pair = species.iter().any(|s| s.is_strong_acid || s.is_strong_base);
    let paradigm = if has_macromol {
        "macromol_local_active"
    } else if has_catalyst {
        "catalytic_cycle"
    } else if !has_carbon_org || (is_water && (!aqueous_hints.is_empty() || has_strong_ionic_pair)) {
        "ionic_aqueous_equilibrium"
    } else if has_radical {
        "open_shell_radical"
    } else if has_conjugated_diene && has_dienophile && !has_strong_ionic_pair {
        "pericyclic_concerted"
    } else {
        "polar_closed_shell"
    }
    .to_string();

    if is_dehydrating_medium {
        notes.push("检测到无水/低水活度强脱水含氧酸介质（a_w ≈ 0），优先考虑强脱水酸酐生成与剧烈放热风险。".to_string());
    } else if is_water && estimated_ph.map(|p| p <= 2.0).unwrap_or(false) {
        notes.push("强酸性水相介质（pH < 2），促进质子化与水相外层氧化还原。".to_string());
    }
    if let Some(ref win) = water_stability_window {
        notes.push(win.note.clone());
    }
    for hint in aqueous_hints.iter().take(3) {
        notes.push(hint.detail.clone());
    }

    let sulfur_gate = evaluate_sulfur_kinetic_gate(reactants, &solv, temp_k);
    if sulfur_gate.inert_blocked {
        if let Some(ref r) = sulfur_gate.reason {
            notes.push(r.clone());
        }
    } else if matches!(
        sulfur_gate.regime.as_str(),
        "superbase_trofimov" | "thermal_thiophene" | "thermal_pyrolysis"
    ) {
        if let Some(ref r) = sulfur_gate.reason {
            notes.push(r.clone());
        }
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
        water_stability_window,
        aqueous_hints,
        paradigm,
        inert_sulfur_blocked: sulfur_gate.inert_blocked,
        sulfur_regime: if sulfur_gate.regime == "none" {
            None
        } else {
            Some(sulfur_gate.regime)
        },
        notes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    fn mk(smi: &str, id: &str) -> ChemGraph {
        let mut g = parse_smiles(smi, id).expect("valid smiles");
        g.perceive_implicit_h_and_lone_pairs();
        g
    }

    #[test]
    fn water_stability_window_nernst_ph_bounds() {
        let acid = solve_speciation(&[mk("Cl", "hcl")], "water", 298.15);
        let neut = solve_speciation(&[mk("O", "h2o")], "water", 298.15);
        let base = solve_speciation(&[mk("[Na+].[OH-]", "naoh")], "water", 298.15);
        let wa = acid.water_stability_window.expect("acid window");
        let wn = neut.water_stability_window.expect("neutral window");
        let wb = base.water_stability_window.expect("base window");
        assert!(wa.e_h2_evolution_v > wn.e_h2_evolution_v);
        assert!(wn.e_h2_evolution_v > wb.e_h2_evolution_v);
        assert!((wn.e_o2_evolution_v - wn.e_h2_evolution_v - 1.229).abs() < 0.005);
    }

    #[test]
    fn si_naoh_water_triggers_hydrolysis_hint_and_ionic_paradigm() {
        let rep = solve_speciation(&[mk("[Si]", "si"), mk("[Na+].[OH-]", "naoh")], "water", 298.15);
        assert!(rep.aqueous_hints.iter().any(|h| h.kind == "hydrolysis_window"));
        assert_eq!(rep.paradigm, "ionic_aqueous_equilibrium");
    }

    #[test]
    fn ag_nh3_complexation_and_fe_oh_ksp_hints() {
        let ag_rep = solve_speciation(&[mk("[Ag+]", "ag"), mk("N", "nh3")], "water", 298.15);
        assert!(ag_rep
            .aqueous_hints
            .iter()
            .any(|h| h.kind == "complexation_log_beta" && h.detail.contains("Ag(NH3)2")));

        let fe_rep = solve_speciation(&[mk("[Fe+3]", "fe"), mk("[OH-]", "oh")], "water", 298.15);
        assert!(fe_rep
            .aqueous_hints
            .iter()
            .any(|h| h.kind == "ksp_precipitation" && h.detail.contains("Fe(OH)3")));
    }

    #[test]
    fn layer1_paradigm_classification() {
        let cat = solve_speciation(&[mk("C=C", "et"), mk("[Pd]", "pd")], "etoh", 298.15);
        assert_eq!(cat.paradigm, "catalytic_cycle");

        let peri = solve_speciation(&[mk("C=CC=C", "diene"), mk("C=CC=O", "acr")], "toluene", 298.15);
        assert_eq!(peri.paradigm, "pericyclic_concerted");

        let polar = solve_speciation(&[mk("CCBr", "etbr"), mk("CCO", "etoh")], "dmso", 298.15);
        assert_eq!(polar.paradigm, "polar_closed_shell");

        let mut big = mk("CCBr", "big");
        for id in 10..60u32 {
            big.atoms.push(crate::graph::AtomNode::new(id, 6, 0.0, 0.0));
        }
        let macro_rep = solve_speciation(&[big, mk("Br", "hbr")], "dcm", 298.15);
        assert_eq!(macro_rep.paradigm, "macromol_local_active");
    }

    #[test]
    fn cyclic_hemiacetal_opens_glucose_and_rejects_methyl_glycoside() {
        let glc = mk("OC[C@H]1OC(O)[C@H](O)[C@@H](O)[C@@H]1O", "glc");
        let opened = open_cyclic_hemiacetal(&glc).expect("D-glucose pyranose must open");
        assert_eq!(opened.atoms.iter().filter(|a| a.atomic_num == 6).count(), 6);
        assert_eq!(opened.atoms.iter().filter(|a| a.atomic_num == 8).count(), 6);
        let has_cho = opened.bonds.iter().any(|b| b.order == 2);
        assert!(has_cho, "opened glucose must contain C=O aldehyde bond");

        let me_glc = mk("CO[C@H]1O[C@H](CO)[C@@H](O)[C@H](O)[C@H]1O", "me_glc");
        assert!(open_cyclic_hemiacetal(&me_glc).is_none(), "methyl glycoside (acetal) must NOT open");
    }
}
