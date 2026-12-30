//! Pure-Rust inorganic redox & Nernst potential operations (`inorganic_ops`).
//!
//! Single source of truth for `src/kernel/inorganicRedoxEngine.ts`:
//! - Nernst equation acid-redox evaluator (`mno2_hcl`, `hno3_metal`, `h2so4_metal`)
//! - Exact graph element+charge signature half-reaction matcher
//! - Half-reaction LCM electron balance + ΔE° + ΔG° evaluator
//!
//! Zero `.unwrap()` in production paths.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::graph::ChemGraph;

const GAS_CONSTANT_R: f64 = 8.3144626;
const FARADAY_F: f64 = 96485.332;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NernstAcidRedoxRequest {
    pub system: String, // "mno2_hcl" | "hno3_metal" | "h2so4_metal"
    pub temp_k: f64,
    pub molarity: Option<f64>,
    pub phase: String,
    pub water_activity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NernstAcidRedoxResult {
    pub system: String,
    pub e_cathode_v: f64,
    pub e_anode_v: f64,
    pub delta_e_v: f64,
    pub spontaneous: bool,
    pub preferred_product: Option<String>,
    pub detail: String,
}

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

pub fn evaluate_nernst_acid_redox_core(req: &NernstAcidRedoxRequest) -> NernstAcidRedoxResult {
    let t = if req.temp_k.is_finite() {
        req.temp_k.max(200.0)
    } else {
        298.15
    };
    let rt_over_f = (GAS_CONSTANT_R * t) / FARADAY_F;
    let c_acid = req
        .molarity
        .unwrap_or(if req.phase == "neat" { 18.0 } else { 1.0 })
        .max(1e-3);
    let aw = if req.water_activity > 0.0 {
        req.water_activity.clamp(0.01, 1.0)
    } else {
        0.01
    };

    match req.system.as_str() {
        "mno2_hcl" => {
            let e_mn = 1.23 - (rt_over_f / 2.0) * ((1e-3 * aw * aw) / c_acid.powi(4)).ln();
            let e_cl = 1.36 - (rt_over_f / 2.0) * ((c_acid * c_acid) / 0.01).ln();
            let delta_e = round3(e_mn - e_cl);
            let spontaneous = delta_e > 0.01;
            NernstAcidRedoxResult {
                system: req.system.clone(),
                e_cathode_v: round3(e_mn),
                e_anode_v: round3(e_cl),
                delta_e_v: delta_e,
                spontaneous,
                preferred_product: None,
                detail: format!(
                    "Nernst (T={} K, c≈{c_acid:.1} M, a_w={aw:.2}): E(MnO₂/Mn²⁺)=+{e_mn:.2} V vs E(Cl₂/Cl⁻)=+{e_cl:.2} V → ΔE={}{delta_e:.2} V",
                    t.round() as i64,
                    if delta_e >= 0.0 { "+" } else { "" }
                ),
            }
        }
        "hno3_metal" => {
            let p_gas = 0.1;
            let e_no2 = 0.80 - rt_over_f * ((p_gas * aw) / c_acid.powi(3)).ln();
            let e_no = 0.96 - (rt_over_f / 3.0) * ((p_gas * aw * aw) / c_acid.powi(5)).ln();
            let preferred = if e_no2 >= e_no - 0.02 || c_acid >= 8.0 {
                "NO2"
            } else {
                "NO"
            };
            let e_cat = if preferred == "NO2" { e_no2 } else { e_no };
            let e_cu = 0.34;
            let delta_e = round3(e_cat - e_cu);
            NernstAcidRedoxResult {
                system: req.system.clone(),
                e_cathode_v: round3(e_cat),
                e_anode_v: e_cu,
                delta_e_v: delta_e,
                spontaneous: delta_e > 0.01,
                preferred_product: Some(preferred.to_string()),
                detail: format!(
                    "Nernst (c≈{c_acid:.1} M, a_w={aw:.2}): E(NO₃⁻/NO₂)=+{e_no2:.2} V, E(NO₃⁻/NO)=+{e_no:.2} V → 主导 {preferred}（ΔE=+{delta_e:.2} V）"
                ),
            }
        }
        _ => {
            let e_h2so4 =
                0.17 - (rt_over_f / 2.0) * ((0.01 * aw * aw) / c_acid.powi(3)).ln();
            let e_cu = 0.34;
            let delta_e = round3(e_h2so4 - e_cu);
            let spontaneous = delta_e > 0.01 && aw <= 0.25;
            NernstAcidRedoxResult {
                system: req.system.clone(),
                e_cathode_v: round3(e_h2so4),
                e_anode_v: e_cu,
                delta_e_v: delta_e,
                spontaneous,
                preferred_product: None,
                detail: format!(
                    "Nernst (T={} K, c≈{c_acid:.1} M, a_w={aw:.2}): E(H₂SO₄/SO₂)=+{e_h2so4:.2} V vs E°(Cu²⁺/Cu)=+0.34 V → ΔE={}{delta_e:.2} V",
                    t.round() as i64,
                    if delta_e >= 0.0 { "+" } else { "" }
                ),
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HalfSpeciesMatchCore {
    pub id: String,
    pub role: String, // "ox" | "red"
}

fn graph_signature(graph: &ChemGraph) -> (BTreeMap<u8, usize>, i32, String) {
    let mut counts: BTreeMap<u8, usize> = BTreeMap::new();
    let mut net_charge = 0i32;
    for a in &graph.atoms {
        *counts.entry(a.atomic_num).or_insert(0) += 1;
        if a.implicit_h > 0 {
            *counts.entry(1).or_insert(0) += a.implicit_h as usize;
        }
        net_charge += a.formal_charge as i32;
    }
    let parts: Vec<String> = counts.iter().map(|(z, n)| format!("{z}:{n}")).collect();
    let sig = format!("{}@q={net_charge}", parts.join("|"));
    (counts, net_charge, sig)
}

pub fn match_half_species_core(graph: &ChemGraph) -> Option<HalfSpeciesMatchCore> {
    if graph.atoms.is_empty() {
        return None;
    }
    let (counts, _q, sig) = graph_signature(graph);
    if counts.get(&6).copied().unwrap_or(0) > 0 {
        return None;
    }

    if graph.atoms.len() == 1 && counts.get(&1).copied().unwrap_or(0) == 0 {
        let a = &graph.atoms[0];
        if a.atomic_num == 26 && a.formal_charge == 3 {
            return Some(HalfSpeciesMatchCore { id: "fe3_fe2".into(), role: "ox".into() });
        }
        if a.atomic_num == 26 && a.formal_charge == 2 {
            return Some(HalfSpeciesMatchCore { id: "fe2_fe".into(), role: "ox".into() });
        }
        if a.atomic_num == 17 && a.formal_charge == -1 {
            return Some(HalfSpeciesMatchCore { id: "cl2_cl".into(), role: "red".into() });
        }
        if a.atomic_num == 35 && a.formal_charge == -1 {
            return Some(HalfSpeciesMatchCore { id: "br2_br".into(), role: "red".into() });
        }
        if a.atomic_num == 53 && a.formal_charge == -1 {
            return Some(HalfSpeciesMatchCore { id: "i2_i".into(), role: "red".into() });
        }
        let hid = match a.atomic_num {
            12 => Some("mg2_mg"),
            13 => Some("al3_al"),
            17 => Some("cl2_cl"),
            24 => Some("cr2o7_cr3"),
            25 => Some("mno4_mn2"),
            26 => Some("fe2_fe"),
            28 => Some("ni2_ni"),
            29 => Some("cu2_cu"),
            30 => Some("zn2_zn"),
            35 => Some("br2_br"),
            47 => Some("ag_plus_ag"),
            53 => Some("i2_i"),
            82 => Some("pb2_pb"),
            _ => None,
        };
        if let Some(id) = hid {
            if a.formal_charge > 0 {
                return Some(HalfSpeciesMatchCore { id: id.into(), role: "ox".into() });
            }
            if a.formal_charge == 0 {
                return Some(HalfSpeciesMatchCore { id: id.into(), role: "red".into() });
            }
        }
    }

    if graph.atoms.len() == 1 && graph.atoms[0].atomic_num == 1 {
        let h = &graph.atoms[0];
        if h.formal_charge == 1 && h.implicit_h == 0 {
            return Some(HalfSpeciesMatchCore { id: "h_plus_h2".into(), role: "ox".into() });
        }
        if h.formal_charge == 0 && h.implicit_h == 1 {
            return Some(HalfSpeciesMatchCore { id: "h_plus_h2".into(), role: "red".into() });
        }
    }

    let hit = match sig.as_str() {
        "1:2@q=0" => Some(("h_plus_h2", "red")),
        "1:1|17:1@q=0" | "1:1|35:1@q=0" | "1:2|8:4|16:1@q=0" => Some(("h_plus_h2", "ox")),
        "17:2@q=0" => Some(("cl2_cl", "ox")),
        "35:2@q=0" => Some(("br2_br", "ox")),
        "53:2@q=0" => Some(("i2_i", "ox")),
        "8:4|25:1@q=-1" | "8:4|19:1|25:1@q=0" => Some(("mno4_mn2", "ox")),
        "8:7|24:2@q=-2" | "8:7|19:2|24:2@q=0" | "8:7|11:2|24:2@q=0" => Some(("cr2o7_cr3", "ox")),
        "8:1|17:1@q=-1" | "8:1|11:1|17:1@q=0" => Some(("clo_cl", "ox")),
        "8:6|16:4@q=-2" => Some(("s4o6_s2o3", "ox")),
        "8:3|16:2@q=-2" | "8:3|11:2|16:2@q=0" => Some(("s4o6_s2o3", "red")),
        "17:3|26:1@q=0" => Some(("fe3_fe2", "ox")),
        "8:4|16:1|26:1@q=0" | "17:2|26:1@q=0" => Some(("fe2_fe", "ox")),
        "8:4|16:1|29:1@q=0" | "17:2|29:1@q=0" => Some(("cu2_cu", "ox")),
        "7:1|8:3|47:1@q=0" => Some(("ag_plus_ag", "ox")),
        "8:4|16:1|30:1@q=0" | "17:2|30:1@q=0" => Some(("zn2_zn", "ox")),
        "11:1|17:1@q=0" | "17:1|19:1@q=0" => Some(("cl2_cl", "red")),
        "11:1|35:1@q=0" | "19:1|35:1@q=0" => Some(("br2_br", "red")),
        "19:1|53:1@q=0" | "11:1|53:1@q=0" => Some(("i2_i", "red")),
        _ => None,
    };
    hit.map(|(id, role)| HalfSpeciesMatchCore { id: id.into(), role: role.into() })
}

fn gcd_u32(a: u32, b: u32) -> u32 {
    let (mut x, mut y) = (a, b);
    while y != 0 {
        let t = y;
        y = x % y;
        x = t;
    }
    x.max(1)
}

fn lcm_u32(a: u32, b: u32) -> u32 {
    (a / gcd_u32(a, b)) * b
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RedoxBalanceRequest {
    pub cathode_id: String,
    pub cathode_e0: f64,
    pub cathode_electrons: u32,
    pub cathode_ox_coeff: u32,
    pub cathode_red_coeff: u32,
    pub cathode_molarity: Option<f64>,
    pub cathode_water_activity: f64,
    pub anode_id: String,
    pub anode_e0: f64,
    pub anode_electrons: u32,
    pub anode_ox_coeff: u32,
    pub anode_red_coeff: u32,
    pub anode_molarity: Option<f64>,
    pub anode_water_activity: f64,
    pub temp_k: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RedoxBalanceResult {
    pub e_cat_eff: f64,
    pub e_an_eff: f64,
    pub delta_e0_volt: f64,
    pub delta_g0_kj_mol: f64,
    pub electrons_transferred: u32,
    pub cathode_reactant_coeff: u32,
    pub anode_reactant_coeff: u32,
    pub cathode_product_coeff: u32,
    pub anode_product_coeff: u32,
    pub spontaneous: bool,
}

fn nernst_half_shift(id: &str, molarity: Option<f64>, water_activity: f64, rt_over_f: f64) -> f64 {
    let Some(c) = molarity else { return 0.0 };
    if c <= 0.0 || (c - 1.0).abs() < 0.15 {
        return 0.0;
    }
    let aw = if water_activity > 0.0 {
        water_activity.clamp(0.01, 1.0)
    } else {
        1.0
    };
    match id {
        "h_plus_h2" => rt_over_f * c.ln(),
        "cl2_cl" => -(rt_over_f / 2.0) * (c * c).ln(),
        "mno4_mn2" => (rt_over_f / 5.0) * (8.0 * c.ln() - 4.0 * aw.ln()),
        "cr2o7_cr3" => (rt_over_f / 6.0) * (14.0 * c.ln() - 7.0 * aw.ln()),
        _ => 0.0,
    }
}

pub fn balance_redox_pair_core(req: &RedoxBalanceRequest) -> RedoxBalanceResult {
    let t = if req.temp_k.is_finite() { req.temp_k.max(200.0) } else { 298.15 };
    let rt_over_f = (GAS_CONSTANT_R * t) / FARADAY_F;
    let e_cat_eff = req.cathode_e0
        + nernst_half_shift(&req.cathode_id, req.cathode_molarity, req.cathode_water_activity, rt_over_f);
    let e_an_eff = req.anode_e0
        + nernst_half_shift(&req.anode_id, req.anode_molarity, req.anode_water_activity, rt_over_f);
    let delta_e0 = round3(e_cat_eff - e_an_eff);
    let n_tr = lcm_u32(req.cathode_electrons.max(1), req.anode_electrons.max(1));
    let c_mult = n_tr / req.cathode_electrons.max(1);
    let a_mult = n_tr / req.anode_electrons.max(1);
    let delta_g = round1(-(n_tr as f64) * 96.485 * delta_e0);
    RedoxBalanceResult {
        e_cat_eff: round3(e_cat_eff),
        e_an_eff: round3(e_an_eff),
        delta_e0_volt: delta_e0,
        delta_g0_kj_mol: delta_g,
        electrons_transferred: n_tr,
        cathode_reactant_coeff: c_mult * req.cathode_ox_coeff,
        anode_reactant_coeff: a_mult * req.anode_red_coeff,
        cathode_product_coeff: c_mult * req.cathode_red_coeff,
        anode_product_coeff: a_mult * req.anode_ox_coeff,
        spontaneous: delta_e0 > 0.01,
    }
}
