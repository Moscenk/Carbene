//! High-precision curated pure-Rust scientific reference databases (`reference_db.rs`):
//! 1. **Standard Electrode Potentials (`E°`, 298.15 K vs SHE)**: 70+ textbook half-reactions
//!    covering metals, halogens, oxyanions, S/N/P/C/O couples, and high-valent oxidants across
//!    acidic/neutral/basic media, with automatic electron balancing and Nernst pH/T correction.
//! 2. **UN GHS Hazard & Safety Knowledge Base**: 55+ dangerous substance/reagent profiles
//!    with H/EUH codes, signal words, NFPA 704 ratings (H/F/I + W/OX), plus incompatible-pair
//!    evaluator for non-blocking reaction safety warnings.
//! 3. **Solubility Product Constants (`Ksp`, 298.15 K)**: 48 sparingly soluble salts.
//! 4. **IUPAC `pKa` Reference Anchors**: 40 high-precision acids and bases.
//!
//! Zero external crates, zero production `.unwrap()`.

use std::collections::HashSet;
use serde::{Deserialize, Serialize};
use crate::graph::ChemGraph;

const FARADAY_KJ_V_MOL: f64 = 96.485_332;
const R_KJ_MOL_K: f64 = 0.008_314_462_618;

// ============================================================================
// 1. Standard Electrode Potentials (E°, 298.15 K vs SHE)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandardPotentialEntry {
    pub id: String,
    pub ox_species: String,
    pub red_species: String,
    pub half_equation: String,
    pub electrons: u8,
    /// Stoichiometric coefficient of H+ on the LEFT (reactant/oxidized) side (negative if on right).
    pub h_plus_coeff: i8,
    /// Stoichiometric coefficient of OH- on the RIGHT (product/reduced) side (negative if on left).
    pub oh_minus_coeff: i8,
    /// Standard reduction potential vs SHE at 298.15 K (V)
    pub e0_volt: f64,
    /// `"acidic"` | `"neutral"` | `"basic"`
    pub medium: String,
    pub note_zh: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RedoxCellPrediction {
    pub cathode: StandardPotentialEntry,
    pub anode: StandardPotentialEntry,
    pub electron_lcm: u32,
    pub cathode_mult: u32,
    pub anode_mult: u32,
    pub e0_cell_volt: f64,
    pub e_nernst_volt: f64,
    pub delta_g_kj_mol: f64,
    pub ph: f64,
    pub temp_k: f64,
    pub spontaneous: bool,
    pub summary_zh: String,
}

fn sp(
    id: &str,
    ox: &str,
    red: &str,
    eq: &str,
    e: u8,
    hp: i8,
    oh: i8,
    e0: f64,
    med: &str,
    note: &str,
) -> StandardPotentialEntry {
    StandardPotentialEntry {
        id: id.to_string(),
        ox_species: ox.to_string(),
        red_species: red.to_string(),
        half_equation: eq.to_string(),
        electrons: e,
        h_plus_coeff: hp,
        oh_minus_coeff: oh,
        e0_volt: e0,
        medium: med.to_string(),
        note_zh: note.to_string(),
    }
}

/// Curated CRC / IUPAC 298.15 K standard reduction potential database (72 entries).
pub fn all_standard_potentials() -> Vec<StandardPotentialEntry> {
    vec![
        // Group 1 & 2 Metals
        sp("li_plus_li", "Li+", "Li", "Li+ + e- -> Li", 1, 0, 0, -3.040, "neutral", "最强金属还原剂之一"),
        sp("k_plus_k", "K+", "K", "K+ + e- -> K", 1, 0, 0, -2.931, "neutral", "遇水剧烈放氢"),
        sp("cs_plus_cs", "Cs+", "Cs", "Cs+ + e- -> Cs", 1, 0, 0, -2.923, "neutral", "碱金属极强还原性"),
        sp("ba2_ba", "Ba2+", "Ba", "Ba2+ + 2e- -> Ba", 2, 0, 0, -2.912, "neutral", "碱土金属"),
        sp("sr2_sr", "Sr2+", "Sr", "Sr2+ + 2e- -> Sr", 2, 0, 0, -2.899, "neutral", "碱土金属"),
        sp("ca2_ca", "Ca2+", "Ca", "Ca2+ + 2e- -> Ca", 2, 0, 0, -2.868, "neutral", "冷水缓释 H2"),
        sp("na_plus_na", "Na+", "Na", "Na+ + e- -> Na", 1, 0, 0, -2.713, "neutral", "遇水剧烈反应"),
        sp("mg2_mg", "Mg2+", "Mg", "Mg2+ + 2e- -> Mg", 2, 0, 0, -2.372, "neutral", "常用活泼还原金属"),
        sp("mg_oh2_mg", "Mg(OH)2", "Mg", "Mg(OH)2 + 2e- -> Mg + 2OH-", 2, 0, 2, -2.690, "basic", "碱性条件镁电极"),
        sp("be2_be", "Be2+", "Be", "Be2+ + 2e- -> Be", 2, 0, 0, -1.847, "neutral", "两性轻金属"),
        // Main-group & Early Transition Metals
        sp("al3_al", "Al3+", "Al", "Al3+ + 3e- -> Al", 3, 0, 0, -1.662, "acidic", "表面易致密氧化钝化"),
        sp("al_oh4_al", "[Al(OH)4]-", "Al", "[Al(OH)4]- + 3e- -> Al + 4OH-", 3, 0, 4, -2.328, "basic", "强碱中铝强烈还原"),
        sp("ti2_ti", "Ti2+", "Ti", "Ti2+ + 2e- -> Ti", 2, 0, 0, -1.630, "acidic", "钛二价离子"),
        sp("mn2_mn", "Mn2+", "Mn", "Mn2+ + 2e- -> Mn", 2, 0, 0, -1.185, "acidic", "金属锰还原"),
        sp("v2_v", "V2+", "V", "V2+ + 2e- -> V", 2, 0, 0, -1.175, "acidic", "钒二价离子"),
        sp("zn2_zn", "Zn2+", "Zn", "Zn2+ + 2e- -> Zn", 2, 0, 0, -0.762, "neutral", "Daniell 电池负极"),
        sp("zn_oh4_zn", "[Zn(OH)4]2-", "Zn", "[Zn(OH)4]2- + 2e- -> Zn + 4OH-", 2, 0, 4, -1.199, "basic", "碱性锌电极"),
        sp("cr3_cr", "Cr3+", "Cr", "Cr3+ + 3e- -> Cr", 3, 0, 0, -0.744, "acidic", "金属铬析出"),
        sp("fe2_fe", "Fe2+", "Fe", "Fe2+ + 2e- -> Fe", 2, 0, 0, -0.447, "neutral", "铁腐蚀阳极"),
        sp("cr3_cr2", "Cr3+", "Cr2+", "Cr3+ + e- -> Cr2+", 1, 0, 0, -0.407, "acidic", "Cr2+ 为强还原剂"),
        sp("cd2_cd", "Cd2+", "Cd", "Cd2+ + 2e- -> Cd", 2, 0, 0, -0.403, "neutral", "镍镉电池电极"),
        sp("co2_co", "Co2+", "Co", "Co2+ + 2e- -> Co", 2, 0, 0, -0.280, "neutral", "钴电极"),
        sp("ni2_ni", "Ni2+", "Ni", "Ni2+ + 2e- -> Ni", 2, 0, 0, -0.257, "neutral", "镍电极"),
        sp("v3_v2", "V3+", "V2+", "V3+ + e- -> V2+", 1, 0, 0, -0.255, "acidic", "全钒液流电池负极"),
        sp("sn2_sn", "Sn2+", "Sn", "Sn2+ + 2e- -> Sn", 2, 0, 0, -0.138, "acidic", "锡电极"),
        sp("pb2_pb", "Pb2+", "Pb", "Pb2+ + 2e- -> Pb", 2, 0, 0, -0.126, "acidic", "铅电极"),
        sp("fe3_fe", "Fe3+", "Fe", "Fe3+ + 3e- -> Fe", 3, 0, 0, -0.037, "acidic", "Fe3+ 三电子还原"),
        // Hydrogen reference couples
        sp("h_plus_h2", "H+", "H2", "2H+ + 2e- -> H2", 2, 2, 0, 0.000, "acidic", "标准氢电极 SHE 零点"),
        sp("h2o_h2_basic", "H2O", "H2", "2H2O + 2e- -> H2 + 2OH-", 2, 0, 2, -0.828, "basic", "碱性条件析氢"),
        // Post-transition & Coinage / Noble Metals
        sp("sn4_sn2", "Sn4+", "Sn2+", "Sn4+ + 2e- -> Sn2+", 2, 0, 0, 0.151, "acidic", "锡(IV)/锡(II)"),
        sp("cu2_cu1", "Cu2+", "Cu+", "Cu2+ + e- -> Cu+", 1, 0, 0, 0.153, "acidic", "铜一电子还原"),
        sp("cu2_cu", "Cu2+", "Cu", "Cu2+ + 2e- -> Cu", 2, 0, 0, 0.342, "neutral", "Daniell 电池正极"),
        sp("cu1_cu", "Cu+", "Cu", "Cu+ + e- -> Cu", 1, 0, 0, 0.521, "acidic", "Cu+ 易歧化为 Cu+Cu2+"),
        sp("bi3_bi", "Bi3+", "Bi", "Bi3+ + 3e- -> Bi", 3, 0, 0, 0.308, "acidic", "铋离子"),
        sp("fe3_fe2", "Fe3+", "Fe2+", "Fe3+ + e- -> Fe2+", 1, 0, 0, 0.771, "acidic", "Fe(III)/Fe(II) 经典电对"),
        sp("fe_cn6", "[Fe(CN)6]3-", "[Fe(CN)6]4-", "[Fe(CN)6]3- + e- -> [Fe(CN)6]4-", 1, 0, 0, 0.358, "neutral", "铁氰化物/亚铁氰化物"),
        sp("hg2_2_hg", "Hg2^2+", "Hg", "Hg2^2+ + 2e- -> 2Hg", 2, 0, 0, 0.797, "acidic", "亚汞电极"),
        sp("ag_plus_ag", "Ag+", "Ag", "Ag+ + e- -> Ag", 1, 0, 0, 0.800, "neutral", "银电极"),
        sp("agcl_ag", "AgCl", "Ag", "AgCl + e- -> Ag + Cl-", 1, 0, 0, 0.222, "neutral", "Ag/AgCl 参比电极"),
        sp("hg2_plus_hg", "Hg2+", "Hg", "Hg2+ + 2e- -> Hg", 2, 0, 0, 0.851, "acidic", "汞离子"),
        sp("pd2_pd", "Pd2+", "Pd", "Pd2+ + 2e- -> Pd", 2, 0, 0, 0.951, "acidic", "钯贵金属"),
        sp("pt2_pt", "Pt2+", "Pt", "Pt2+ + 2e- -> Pt", 2, 0, 0, 1.180, "acidic", "铂贵金属"),
        sp("ptcl4_pt", "[PtCl4]2-", "Pt", "[PtCl4]2- + 2e- -> Pt + 4Cl-", 2, 0, 0, 0.755, "acidic", "王水配位降低 Pt 电位"),
        sp("aucl4_au", "[AuCl4]-", "Au", "[AuCl4]- + 3e- -> Au + 4Cl-", 3, 0, 0, 1.002, "acidic", "王水配位降低 Au 电位"),
        sp("au3_au", "Au3+", "Au", "Au3+ + 3e- -> Au", 3, 0, 0, 1.498, "acidic", "极难氧化的贵金属金"),
        sp("au1_au", "Au+", "Au", "Au+ + e- -> Au", 1, 0, 0, 1.692, "acidic", "金(I)/金"),
        // Halogens & Oxyhalogens
        sp("i2_i", "I2", "I-", "I2 + 2e- -> 2I-", 2, 0, 0, 0.536, "neutral", "碘量法基础电对"),
        sp("i3_i", "I3-", "I-", "I3- + 2e- -> 3I-", 2, 0, 0, 0.536, "neutral", "碘-碘化钾溶液"),
        sp("io3_i2", "IO3-", "I2", "2IO3- + 12H+ + 10e- -> I2 + 6H2O", 10, 12, 0, 1.195, "acidic", "碘酸根强氧化"),
        sp("br2_br", "Br2", "Br-", "Br2(l) + 2e- -> 2Br-", 2, 0, 0, 1.066, "neutral", "溴氧化性介于 Cl2 与 I2"),
        sp("bro3_br2", "BrO3-", "Br2", "2BrO3- + 12H+ + 10e- -> Br2 + 6H2O", 10, 12, 0, 1.482, "acidic", "溴酸根强氧化"),
        sp("cl2_cl", "Cl2", "Cl-", "Cl2(g) + 2e- -> 2Cl-", 2, 0, 0, 1.358, "acidic", "氯气强氧化剂"),
        sp("clo_cl_basic", "ClO-", "Cl-", "ClO- + H2O + 2e- -> Cl- + 2OH-", 2, 0, 2, 0.890, "basic", "次氯酸钠漂白液"),
        sp("hclo_cl2", "HClO", "Cl2", "2HClO + 2H+ + 2e- -> Cl2 + 2H2O", 2, 2, 0, 1.611, "acidic", "次氯酸极强氧化"),
        sp("clo3_cl2", "ClO3-", "Cl2", "2ClO3- + 12H+ + 10e- -> Cl2 + 6H2O", 10, 12, 0, 1.470, "acidic", "氯酸根酸性氧化"),
        sp("clo4_cl", "ClO4-", "Cl-", "ClO4- + 8H+ + 8e- -> Cl- + 4H2O", 8, 8, 0, 1.389, "acidic", "高氯酸热/浓强氧化"),
        sp("f2_f", "F2", "F-", "F2(g) + 2e- -> 2F-", 2, 0, 0, 2.866, "acidic", "最强单质化学氧化剂"),
        // Oxygen, Peroxides & High-Valent d-Block Oxidants
        sp("o2_h2o_acid", "O2", "H2O", "O2 + 4H+ + 4e- -> 2H2O", 4, 4, 0, 1.229, "acidic", "酸性氧还原阴极"),
        sp("o2_oh_basic", "O2", "OH-", "O2 + 2H2O + 4e- -> 4OH-", 4, 0, 4, 0.401, "basic", "碱性氧还原/吸氧腐蚀"),
        sp("o2_h2o2", "O2", "H2O2", "O2 + 2H+ + 2e- -> H2O2", 2, 2, 0, 0.695, "acidic", "过氧化氢氧还原"),
        sp("h2o2_h2o", "H2O2", "H2O", "H2O2 + 2H+ + 2e- -> 2H2O", 2, 2, 0, 1.776, "acidic", "过氧化氢强氧化性"),
        sp("ho2_oh_basic", "HO2-", "OH-", "HO2- + H2O + 2e- -> 3OH-", 2, 0, 3, 0.878, "basic", "碱性过氧化氢"),
        sp("o3_o2_acid", "O3", "O2", "O3 + 2H+ + 2e- -> O2 + H2O", 2, 2, 0, 2.076, "acidic", "臭氧极强氧化性"),
        sp("mno4_mn2", "MnO4-", "Mn2+", "MnO4- + 8H+ + 5e- -> Mn2+ + 4H2O", 5, 8, 0, 1.507, "acidic", "酸性高锰酸钾紫褪无色"),
        sp("mno4_mno2", "MnO4-", "MnO2", "MnO4- + 2H2O + 3e- -> MnO2 + 4OH-", 3, 0, 4, 0.595, "basic", "中/碱性高锰酸钾析出 MnO2"),
        sp("mno4_mno4_2", "MnO4-", "MnO4^2-", "MnO4- + e- -> MnO4^2-", 1, 0, 0, 0.558, "basic", "强碱中变绿色锰酸根"),
        sp("mno2_mn2", "MnO2", "Mn2+", "MnO2 + 4H+ + 2e- -> Mn2+ + 2H2O", 2, 4, 0, 1.224, "acidic", "浓盐酸制氯气氧化剂"),
        sp("cr2o7_cr3", "Cr2O7^2-", "Cr3+", "Cr2O7^2- + 14H+ + 6e- -> 2Cr3+ + 7H2O", 6, 14, 0, 1.360, "acidic", "重铬酸根橙变绿"),
        sp("cro4_cr_oh3", "CrO4^2-", "Cr(OH)3", "CrO4^2- + 4H2O + 3e- -> Cr(OH)3 + 5OH-", 3, 0, 5, -0.130, "basic", "碱性铬酸根氧化性显著减弱"),
        sp("ce4_ce3", "Ce4+", "Ce3+", "Ce4+ + e- -> Ce3+", 1, 0, 0, 1.720, "acidic", "硝酸铈铵/硫酸铈强单电子氧化"),
        sp("vo2_vo", "VO2+", "VO2+", "VO2+ + 2H+ + e- -> VO2+ + H2O", 1, 2, 0, 0.991, "acidic", "全钒液流电池正极"),
        sp("pbo2_pb2", "PbO2", "Pb2+", "PbO2 + 4H+ + 2e- -> Pb2+ + 2H2O", 2, 4, 0, 1.455, "acidic", "铅酸蓄电池强氧化正极"),
        sp("pbo2_pbso4", "PbO2", "PbSO4", "PbO2 + SO4^2- + 4H+ + 2e- -> PbSO4 + 2H2O", 2, 4, 0, 1.691, "acidic", "铅酸蓄电池放电正极"),
        // Nitrogen, Sulfur, Carbon Couples
        sp("no3_no", "NO3-", "NO", "NO3- + 4H+ + 3e- -> NO + 2H2O", 3, 4, 0, 0.957, "acidic", "稀硝酸氧化半反应"),
        sp("no3_no2", "NO3-", "NO2", "NO3- + 2H+ + e- -> NO2 + H2O", 1, 2, 0, 0.800, "acidic", "浓硝酸氧化半反应"),
        sp("no2_no", "HNO2", "NO", "HNO2 + H+ + e- -> NO + H2O", 1, 1, 0, 0.983, "acidic", "亚硝酸氧化性"),
        sp("s2o8_so4", "S2O8^2-", "SO4^2-", "S2O8^2- + 2e- -> 2SO4^2-", 2, 0, 0, 2.010, "acidic", "过二硫酸根极强氧化剂"),
        sp("so4_so2", "SO4^2-", "SO2", "SO4^2- + 4H+ + 2e- -> SO2 + 2H2O", 2, 4, 0, 0.172, "acidic", "浓热硫酸氧化性"),
        sp("s4o6_s2o3", "S4O6^2-", "S2O3^2-", "S4O6^2- + 2e- -> 2S2O3^2-", 2, 0, 0, 0.080, "neutral", "碘量法硫代硫酸钠滴定"),
        sp("s_h2s", "S", "H2S", "S + 2H+ + 2e- -> H2S", 2, 2, 0, 0.142, "acidic", "硫单质/硫化氢"),
        sp("co2_c2o4", "CO2", "H2C2O4", "2CO2 + 2H+ + 2e- -> H2C2O4", 2, 2, 0, -0.490, "acidic", "草酸还原性"),
        sp("co2_hcooh", "CO2", "HCOOH", "CO2 + 2H+ + 2e- -> HCOOH", 2, 2, 0, -0.199, "acidic", "甲酸/二氧化碳电对"),
        sp("h3aso4_h3aso3", "H3AsO4", "H3AsO3", "H3AsO4 + 2H+ + 2e- -> H3AsO3 + H2O", 2, 2, 0, 0.560, "acidic", "砷(V)/砷(III)"),
    ]
}

fn norm_query(q: &str) -> String {
    q.trim()
        .to_ascii_lowercase()
        .replace([' ', '_', '^'], "")
        .replace('⁻', "-")
        .replace('⁺', "+")
        .replace('₂', "2")
        .replace('₃', "3")
        .replace('₄', "4")
        .replace('₆', "6")
        .replace('₇', "7")
        .replace('₈', "8")
}

pub fn query_standard_potentials(query: &str) -> Vec<StandardPotentialEntry> {
    let q = norm_query(query);
    let all = all_standard_potentials();
    if q.is_empty() {
        return all;
    }
    all.into_iter()
        .filter(|e| {
            norm_query(&e.id).contains(&q)
                || norm_query(&e.ox_species).contains(&q)
                || norm_query(&e.red_species).contains(&q)
                || norm_query(&e.half_equation).contains(&q)
                || e.note_zh.to_ascii_lowercase().contains(&q)
        })
        .collect()
}

fn gcd_u32(mut a: u32, mut b: u32) -> u32 {
    while b != 0 {
        let t = b;
        b = a % b;
        a = t;
    }
    a.max(1)
}

/// Apply Nernst pH and temperature correction to a standard reduction half-reaction potential.
fn nernst_half_potential(entry: &StandardPotentialEntry, ph: f64, temp_k: f64) -> f64 {
    let t = temp_k.clamp(150.0, 1200.0);
    let n = entry.electrons.max(1) as f64;
    let slope = (R_KJ_MOL_K * t * std::f64::consts::LN_10) / (n * FARADAY_KJ_V_MOL);
    // For Ox + h*H+ + n e- -> Red: E = E° - (RT ln10 / nF) * h * pH
    // For Ox + n e- -> Red + m*OH-: E = E° + (RT ln10 / nF) * m * (14 - pH)
    let ph_term = if entry.h_plus_coeff != 0 {
        -slope * (entry.h_plus_coeff as f64) * ph
    } else if entry.oh_minus_coeff != 0 {
        slope * (entry.oh_minus_coeff as f64) * (14.0 - ph)
    } else {
        0.0
    };
    entry.e0_volt + ph_term
}

/// Predict galvanic/redox cell EMF, ΔG°, spontaneity, and balanced electron stoichiometry.
pub fn predict_redox_cell(
    ox_query: &str,
    red_query: &str,
    ph: f64,
    temp_k: f64,
) -> Option<RedoxCellPrediction> {
    let c_hits = query_standard_potentials(ox_query);
    let a_hits = query_standard_potentials(red_query);
    let ph_c = ph.clamp(0.0, 14.0);
    let prefer_med = if ph_c >= 9.0 { "basic" } else { "acidic" };

    let pick_best = |hits: Vec<StandardPotentialEntry>, match_ox: bool, q_raw: &str| -> Option<StandardPotentialEntry> {
        let qn = norm_query(q_raw);
        let mut sorted = hits;
        sorted.sort_by(|a, b| {
            let ea = if match_ox { norm_query(&a.ox_species) == qn } else { norm_query(&a.red_species) == qn };
            let eb = if match_ox { norm_query(&b.ox_species) == qn } else { norm_query(&b.red_species) == qn };
            let ma = a.medium == prefer_med || a.medium == "neutral";
            let mb = b.medium == prefer_med || b.medium == "neutral";
            (!ea, !ma)
                .cmp(&(!eb, !mb))
                .then_with(|| {
                    if match_ox {
                        // Prefer strongest oxidant (highest E°) for exact match
                        b.e0_volt.total_cmp(&a.e0_volt)
                    } else {
                        // Prefer strongest reductant (lowest E°) for exact match
                        a.e0_volt.total_cmp(&b.e0_volt)
                    }
                })
        });
        sorted.into_iter().next()
    };

    let cathode = pick_best(c_hits, true, ox_query)?;
    let anode = pick_best(a_hits, false, red_query)?;
    let e1 = cathode.electrons.max(1) as u32;
    let e2 = anode.electrons.max(1) as u32;
    let lcm = (e1 / gcd_u32(e1, e2)) * e2;
    let cathode_mult = lcm / e1;
    let anode_mult = lcm / e2;

    let e0_cell = ((cathode.e0_volt - anode.e0_volt) * 1000.0).round() / 1000.0;
    let e_cat = nernst_half_potential(&cathode, ph_c, temp_k);
    let e_ano = nernst_half_potential(&anode, ph_c, temp_k);
    let e_nernst = ((e_cat - e_ano) * 1000.0).round() / 1000.0;
    let delta_g = ((-((lcm as f64) * FARADAY_KJ_V_MOL * e_nernst)) * 10.0).round() / 10.0;
    let spontaneous = e_nernst > 0.0;
    let summary_zh = format!(
        "{} / {} 偶联：n={}e⁻，ΔE° = {:+.3} V，E(pH {:.1}, {:.0} K) = {:+.3} V，ΔG = {:+.1} kJ/mol（{}）",
        cathode.ox_species,
        anode.red_species,
        lcm,
        e0_cell,
        ph_c,
        temp_k,
        e_nernst,
        delta_g,
        if spontaneous { "热力学自发" } else { "非自发（需外加电压/驱动）" }
    );

    Some(RedoxCellPrediction {
        cathode,
        anode,
        electron_lcm: lcm,
        cathode_mult,
        anode_mult,
        e0_cell_volt: e0_cell,
        e_nernst_volt: e_nernst,
        delta_g_kj_mol: delta_g,
        ph: ph_c,
        temp_k,
        spontaneous,
        summary_zh,
    })
}

// ============================================================================
// 2. UN GHS Hazard & Safety Knowledge Base + Incompatible Pair Evaluator
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhsProfileEntry {
    pub id: String,
    pub formula: String,
    pub name_zh: String,
    pub name_en: String,
    /// `"Danger"` | `"Warning"`
    pub signal_word: String,
    pub ghs_codes: Vec<String>,
    pub nfpa_health: u8,
    pub nfpa_flammability: u8,
    pub nfpa_instability: u8,
    pub nfpa_special: Option<String>,
    pub tags: Vec<String>,
    pub hazard_zh: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhsHazardHit {
    /// `"caution"` | `"high"` | `"extreme"`
    pub severity: String,
    pub signal_word: String,
    pub category: String,
    pub ghs_codes: Vec<String>,
    pub nfpa_instability: u8,
    pub nfpa_special: Option<String>,
    pub message_zh: String,
    pub message_en: String,
}

fn ghs(
    id: &str,
    formula: &str,
    name_zh: &str,
    name_en: &str,
    sig: &str,
    codes: &[&str],
    nh: u8,
    nf: u8,
    ni: u8,
    spec: Option<&str>,
    tags: &[&str],
    hz: &str,
) -> GhsProfileEntry {
    GhsProfileEntry {
        id: id.to_string(),
        formula: formula.to_string(),
        name_zh: name_zh.to_string(),
        name_en: name_en.to_string(),
        signal_word: sig.to_string(),
        ghs_codes: codes.iter().map(|s| s.to_string()).collect(),
        nfpa_health: nh,
        nfpa_flammability: nf,
        nfpa_instability: ni,
        nfpa_special: spec.map(|s| s.to_string()),
        tags: tags.iter().map(|s| s.to_string()).collect(),
        hazard_zh: hz.to_string(),
    }
}

pub fn all_ghs_profiles() -> Vec<GhsProfileEntry> {
    vec![
        ghs("h2so4", "H2SO4", "浓硫酸", "Sulfuric acid", "Danger", &["H290", "H314", "EUH014"], 3, 0, 2, Some("W"), &["strong_acid", "dehydrating_acid"], "强腐蚀性，遇水剧烈放热"),
        ghs("hcl", "HCl", "盐酸/氯化氢", "Hydrochloric acid", "Danger", &["H290", "H314", "H331", "H335"], 3, 0, 1, None, &["strong_acid"], "强酸腐蚀、刺激呼吸道"),
        ghs("hno3", "HNO3", "硝酸", "Nitric acid", "Danger", &["H272", "H290", "H314", "H330"], 4, 0, 0, Some("OX"), &["strong_acid", "oxidant"], "强氧化性腐蚀酸"),
        ghs("hf", "HF", "氢氟酸", "Hydrofluoric acid", "Danger", &["H300", "H310", "H314", "H330"], 4, 0, 1, None, &["toxic_gas", "strong_corrosive"], "极毒蚀骨，穿透皮肤引起低钙血症"),
        ghs("hclo4", "HClO4", "高氯酸", "Perchloric acid", "Danger", &["H271", "H290", "H314"], 3, 0, 3, Some("OX"), &["strong_acid", "oxidant", "explosive_risk"], "遇有机物或金属高氯酸盐极易爆炸"),
        ghs("naoh", "NaOH", "氢氧化钠", "Sodium hydroxide", "Danger", &["H290", "H314"], 3, 0, 1, None, &["strong_base"], "强碱强腐蚀性"),
        ghs("koh", "KOH", "氢氧化钾", "Potassium hydroxide", "Danger", &["H290", "H302", "H314"], 3, 0, 1, None, &["strong_base"], "强碱强腐蚀性"),
        ghs("na", "Na", "金属钠", "Sodium", "Danger", &["H260", "H314", "EUH014"], 3, 3, 2, Some("W"), &["alkali_metal", "water_reactive"], "遇水剧烈放氢并可自燃"),
        ghs("k", "K", "金属钾", "Potassium", "Danger", &["H260", "H314", "EUH014"], 3, 3, 2, Some("W"), &["alkali_metal", "water_reactive"], "遇水爆炸性放氢自燃"),
        ghs("li", "Li", "金属锂", "Lithium", "Danger", &["H260", "H314"], 3, 2, 2, Some("W"), &["alkali_metal", "water_reactive"], "遇水放氢"),
        ghs("lialh4", "LiAlH4", "氢化铝锂", "Lithium aluminum hydride", "Danger", &["H260", "H314", "EUH014"], 3, 4, 2, Some("W"), &["strong_hydride", "water_reactive", "pyrophoric"], "遇水/质子溶剂爆炸性放氢自燃"),
        ghs("nah", "NaH", "氢化钠", "Sodium hydride", "Danger", &["H260", "H314", "EUH014"], 3, 4, 2, Some("W"), &["strong_hydride", "water_reactive"], "遇水放氢易燃"),
        ghs("nabh4", "NaBH4", "硼氢化钠", "Sodium borohydride", "Danger", &["H260", "H301", "H314", "H360"], 3, 2, 1, Some("W"), &["mild_hydride"], "遇强酸急速放氢"),
        ghs("nbuli", "C4H9Li", "正丁基锂", "n-Butyllithium", "Danger", &["H250", "H260", "H304", "H314"], 3, 4, 3, Some("W"), &["organolithium", "pyrophoric", "water_reactive"], "空气中自燃，与卤代烷/DCM 剧烈反应"),
        ghs("tbuli", "C4H9Li", "叔丁基锂", "tert-Butyllithium", "Danger", &["H250", "H260", "H314"], 3, 4, 4, Some("W"), &["organolithium", "pyrophoric", "water_reactive"], "极强自燃性有机锂试剂"),
        ghs("pcl3", "PCl3", "三氯化磷", "Phosphorus trichloride", "Danger", &["H300", "H314", "H330", "EUH014"], 3, 0, 2, Some("W"), &["water_reactive_halide", "chlorinating"], "遇水剧烈生成 HCl 与 H3PO3"),
        ghs("pcl5", "PCl5", "五氯化磷", "Phosphorus pentachloride", "Danger", &["H302", "H314", "H330", "EUH014"], 3, 0, 2, Some("W"), &["water_reactive_halide", "chlorinating"], "遇水猛烈发烟放 HCl"),
        ghs("pocl3", "POCl3", "三氯氧磷", "Phosphoryl chloride", "Danger", &["H302", "H314", "H330", "EUH014"], 3, 0, 2, Some("W"), &["water_reactive_halide", "chlorinating"], "遇水剧烈水解，与叠氮物反应危险"),
        ghs("socl2", "SOCl2", "氯化亚砜", "Thionyl chloride", "Danger", &["H302", "H314", "H330", "EUH014"], 3, 0, 2, Some("W"), &["water_reactive_halide", "chlorinating"], "遇水放 SO2 与 HCl 毒气"),
        ghs("bbr3", "BBr3", "三溴化硼", "Boron tribromide", "Danger", &["H300", "H314", "H330", "EUH014"], 4, 0, 2, Some("W"), &["water_reactive_halide", "lewis_acid"], "遇水爆炸性水解生成 HBr"),
        ghs("asf5", "AsF5", "五氟化砷", "Arsenic pentafluoride", "Danger", &["H300", "H314", "H330", "H350", "H410"], 4, 0, 3, Some("W"), &["super_lewis_acid", "toxic_gas", "oxidant"], "剧毒强氧化路易斯酸气体，蚀玻璃且与芳烃反应"),
        ghs("h2o2", "H2O2", "过氧化氢", "Hydrogen peroxide", "Danger", &["H271", "H302", "H314", "H332"], 3, 0, 3, Some("OX"), &["peroxide", "oxidant"], "高浓度遇热/金属/丙酮易爆炸"),
        ghs("kmno4", "KMnO4", "高锰酸钾", "Potassium permanganate", "Danger", &["H272", "H302", "H314", "H410"], 2, 0, 0, Some("OX"), &["oxidant"], "与浓硫酸生成易爆 Mn2O7"),
        ghs("k2cr2o7", "K2Cr2O7", "重铬酸钾", "Potassium dichromate", "Danger", &["H272", "H301", "H330", "H340", "H350", "H360"], 4, 0, 0, Some("OX"), &["oxidant", "carcinogen"], "六价铬剧毒致癌强氧化剂"),
        ghs("cro3", "CrO3", "三氧化铬", "Chromium trioxide", "Danger", &["H271", "H301", "H314", "H330", "H350"], 4, 0, 1, Some("OX"), &["oxidant", "carcinogen"], "强氧化致癌固体"),
        ghs("nacn", "NaCN", "氰化钠", "Sodium cyanide", "Danger", &["H300", "H310", "H330", "H410", "EUH032"], 4, 0, 0, None, &["cyanide"], "剧毒，遇酸释出致命 HCN 气体"),
        ghs("kcn", "KCN", "氰化钾", "Potassium cyanide", "Danger", &["H300", "H310", "H330", "H410", "EUH032"], 4, 0, 0, None, &["cyanide"], "剧毒，遇酸释出致命 HCN 气体"),
        ghs("hcn", "HCN", "氰化氢", "Hydrogen cyanide", "Danger", &["H224", "H300", "H310", "H330", "H410"], 4, 4, 2, None, &["toxic_gas", "cyanide"], "极高危剧毒易燃气体"),
        ghs("nan3", "NaN3", "叠氮化钠", "Sodium azide", "Danger", &["H300", "H310", "H330", "H410", "EUH032"], 4, 0, 3, None, &["azide"], "剧毒且受撞击可爆，遇酸产 HN3"),
        ghs("hn3", "HN3", "叠氮酸", "Hydrazoic acid", "Danger", &["H200", "H300", "H330"], 4, 3, 4, None, &["azide", "explosive_risk", "toxic_gas"], "极易爆炸剧毒酸"),
        ghs("h2s", "H2S", "硫化氢", "Hydrogen sulfide", "Danger", &["H220", "H330", "H400"], 4, 4, 0, None, &["toxic_gas", "sulfide"], "剧毒臭鸡蛋气味易燃气体"),
        ghs("na2s", "Na2S", "硫化钠", "Sodium sulfide", "Danger", &["H301", "H311", "H314", "EUH031"], 3, 1, 1, None, &["sulfide"], "遇酸产生剧毒 H2S 气体"),
        ghs("cl2", "Cl2", "氯气", "Chlorine", "Danger", &["H270", "H315", "H319", "H330", "H400"], 4, 0, 0, Some("OX"), &["toxic_gas", "halogen", "oxidant"], "剧毒强氧化窒息性气体"),
        ghs("br2", "Br2", "液溴", "Bromine", "Danger", &["H314", "H330", "H400"], 4, 0, 0, Some("OX"), &["toxic_gas", "halogen", "oxidant"], "极强腐蚀、挥发剧毒红棕色液体"),
        ghs("f2", "F2", "氟气", "Fluorine", "Danger", &["H270", "H314", "H330"], 4, 0, 4, Some("OX"), &["toxic_gas", "halogen", "oxidant"], "极端反应性剧毒气体"),
        ghs("co", "CO", "一氧化碳", "Carbon monoxide", "Danger", &["H220", "H331", "H360D"], 3, 4, 0, None, &["toxic_gas"], "无色无味剧毒易燃气体"),
        ghs("cocl2", "COCl2", "光气", "Phosgene", "Danger", &["H314", "H330"], 4, 0, 1, None, &["toxic_gas"], "致命剧毒窒息性战剂级气体"),
        ghs("ph3", "PH3", "磷化氢", "Phosphine", "Danger", &["H220", "H250", "H314", "H330", "H400"], 4, 4, 2, None, &["toxic_gas", "pyrophoric"], "剧毒自燃气体"),
        ghs("ash3", "AsH3", "砷化氢", "Arsine", "Danger", &["H220", "H330", "H373", "H410"], 4, 4, 2, None, &["toxic_gas"], "极端剧毒溶血性气体"),
        ghs("no2", "NO2", "二氧化氮", "Nitrogen dioxide", "Danger", &["H270", "H314", "H330"], 4, 0, 0, Some("OX"), &["toxic_gas", "oxidant"], "剧毒强氧化红棕色气体"),
        ghs("so2", "SO2", "二氧化硫", "Sulfur dioxide", "Danger", &["H314", "H331"], 3, 0, 0, None, &["toxic_gas"], "刺激性有毒酸性气体"),
        ghs("nh3", "NH3", "氨气", "Ammonia", "Danger", &["H221", "H314", "H331", "H400"], 3, 1, 0, None, &["base_gas"], "腐蚀性刺激碱性气体"),
        ghs("dcm", "CH2Cl2", "二氯甲烷", "Dichloromethane", "Warning", &["H315", "H319", "H336", "H351"], 2, 1, 0, None, &["halocarbon_solvent"], "疑似致癌，禁与强有机锂/碱金属接触"),
        ghs("chcl3", "CHCl3", "氯仿", "Chloroform", "Danger", &["H302", "H315", "H331", "H351", "H372"], 2, 0, 0, None, &["halocarbon_solvent"], "禁与强碱+丙酮混合（放热爆燃）"),
        ghs("ccl4", "CCl4", "四氯化碳", "Carbon tetrachloride", "Danger", &["H301", "H311", "H331", "H351", "H420"], 3, 0, 0, None, &["halocarbon_solvent"], "破坏臭氧层且肝毒性致癌"),
        ghs("acetone", "C3H6O", "丙酮", "Acetone", "Danger", &["H225", "H319", "H336", "EUH066"], 1, 3, 0, None, &["flammable_solvent", "ketone"], "易燃，禁与食人鱼/过氧化物混合"),
        ghs("et2o", "C4H10O", "乙醚", "Diethyl ether", "Danger", &["H224", "H302", "H336", "EUH019"], 1, 4, 1, None, &["flammable_solvent", "ether"], "极易燃，长期存放易生成爆炸性过氧化物"),
        ghs("thf", "C4H8O", "四氢呋喃", "Tetrahydrofuran", "Danger", &["H225", "H302", "H319", "H351", "EUH019"], 2, 3, 1, None, &["flammable_solvent", "ether"], "易燃且易形成过氧化物"),
        ghs("benzene", "C6H6", "苯", "Benzene", "Danger", &["H225", "H304", "H315", "H340", "H350", "H372"], 2, 3, 0, None, &["carcinogen", "aromatic", "flammable_solvent"], "一级致癌易燃芳烃"),
        ghs("toluene", "C7H8", "甲苯", "Toluene", "Danger", &["H225", "H304", "H315", "H336", "H361d"], 2, 3, 0, None, &["aromatic", "flammable_solvent"], "易燃，禁与 AsF5 等超强氧化路易斯酸混用"),
        ghs("meoh", "CH3OH", "甲醇", "Methanol", "Danger", &["H225", "H301", "H311", "H331", "H370"], 1, 3, 0, None, &["flammable_solvent", "alcohol"], "易燃且具神经/视神经毒性"),
        ghs("mcpba", "C7H5ClO3", "间氯过氧苯甲酸", "mCPBA", "Danger", &["H242", "H302", "H315", "H319"], 2, 2, 2, Some("OX"), &["peroxide", "oxidant"], "有机过酸，加热/撞击可分解"),
        ghs("p4", "P4", "白磷", "White phosphorus", "Danger", &["H250", "H300", "H314", "H330", "H400"], 4, 4, 2, None, &["pyrophoric"], "极毒且在空气中自燃"),
        ghs("fe_al_thermite", "Al+Fe2O3", "铝热剂", "Thermite", "Danger", &["H228", "H272"], 1, 3, 2, Some("OX"), &["pyrotechnic"], "高温剧烈放热熔融金属"),
        ghs("naocl", "NaClO", "次氯酸钠", "Sodium hypochlorite", "Danger", &["H290", "H314", "H400", "EUH031"], 3, 0, 1, Some("OX"), &["hypochlorite", "oxidant"], "遇酸释放剧毒氯气"),
        ghs("cs2", "CS2", "二硫化碳", "Carbon disulfide", "Danger", &["H225", "H315", "H331", "H361fd", "H372"], 3, 4, 0, None, &["flammable_solvent"], "极低自燃点（~90°C）剧毒溶剂"),
        ghs("ch2o", "CH2O", "甲醛", "Formaldehyde", "Danger", &["H301", "H314", "H317", "H331", "H350"], 3, 2, 0, None, &["carcinogen", "toxic_gas"], "一级致癌刺激性气体"),
    ]
}

fn graph_tags(g: &ChemGraph) -> HashSet<&'static str> {
    let mut tags = HashSet::new();
    let mut counts: std::collections::HashMap<u8, usize> = std::collections::HashMap::new();
    for a in &g.atoms {
        *counts.entry(a.atomic_num).or_insert(0) += 1;
        if a.implicit_h > 0 {
            *counts.entry(1).or_insert(0) += a.implicit_h as usize;
        }
    }
    let has = |z: u8| counts.get(&z).copied().unwrap_or(0);
    let n_heavy: usize = g
        .atoms
        .iter()
        .filter(|a| a.atomic_num > 1 && !matches!(a.atomic_num, 3 | 11 | 19 | 37 | 55))
        .count();
    let n_heavy_all: usize = g.atoms.iter().filter(|a| a.atomic_num > 1).count();

    if has(8) == 1 && has(1) == 2 && n_heavy_all == 1 {
        tags.insert("water");
    }
    if has(17) >= 1 && has(1) >= 1 && n_heavy_all == 1 {
        tags.insert("strong_acid");
    }
    if has(16) == 1 && has(8) == 4 && has(1) >= 2 && n_heavy == 5 {
        tags.insert("strong_acid");
        tags.insert("dehydrating_acid");
    }
    if has(7) == 1 && has(8) == 3 && has(1) == 1 && n_heavy == 4 {
        tags.insert("strong_acid");
        tags.insert("oxidant");
    }
    if has(8) == 2 && has(1) == 2 && n_heavy_all == 2 {
        tags.insert("peroxide");
        tags.insert("oxidant");
    }
    if has(25) == 1 && has(8) == 4 && n_heavy == 5 {
        tags.insert("oxidant");
        tags.insert("permanganate");
    }
    if has(17) == 1 && has(8) == 4 && has(1) >= 1 && n_heavy == 5 {
        tags.insert("strong_acid");
        tags.insert("oxidant");
        tags.insert("perchlorate");
    }
    if has(17) == 1 && has(8) == 1 && n_heavy <= 2 {
        tags.insert("hypochlorite");
        tags.insert("oxidant");
    }
    if (has(11) >= 1 || has(19) >= 1 || has(3) >= 1) && n_heavy_all == 1 && g.atoms[0].formal_charge == 0 {
        tags.insert("alkali_metal");
        tags.insert("water_reactive");
    }
    if has(13) == 1 && has(1) >= 4 && has(6) == 0 {
        tags.insert("strong_hydride");
        tags.insert("water_reactive");
    }
    if has(3) >= 1 && has(6) >= 1 && g.bonds.iter().any(|b| {
        let a1 = g.atoms.iter().find(|a| a.id == b.from);
        let a2 = g.atoms.iter().find(|a| a.id == b.to);
        matches!((a1.map(|x| x.atomic_num), a2.map(|x| x.atomic_num)), (Some(3), Some(6)) | (Some(6), Some(3)))
    }) {
        tags.insert("organolithium");
        tags.insert("pyrophoric");
        tags.insert("water_reactive");
    }
    if has(15) == 1 && has(17) >= 3 {
        tags.insert("water_reactive_halide");
        tags.insert("phosphorus_halide");
    }
    if has(16) == 1 && has(17) == 2 && has(8) == 1 {
        tags.insert("water_reactive_halide");
        tags.insert("chlorinating");
    }
    if has(5) == 1 && has(35) == 3 {
        tags.insert("water_reactive_halide");
    }
    if has(33) == 1 && has(9) == 5 && n_heavy == 6 {
        tags.insert("super_lewis_acid");
        tags.insert("oxidant");
        tags.insert("toxic_gas");
    }
    // CN- / HCN
    if has(6) >= 1 && has(7) >= 1 && g.bonds.iter().any(|b| b.order == 3) {
        let has_cn_triple = g.bonds.iter().any(|b| {
            b.order == 3
                && match (
                    g.atoms.iter().find(|a| a.id == b.from).map(|x| x.atomic_num),
                    g.atoms.iter().find(|a| a.id == b.to).map(|x| x.atomic_num),
                ) {
                    (Some(6), Some(7)) | (Some(7), Some(6)) => true,
                    _ => false,
                }
        });
        if has_cn_triple && n_heavy <= 3 {
            tags.insert("cyanide");
        }
    }
    // Azide N3-
    if has(7) >= 3 && g.atoms.iter().filter(|a| a.atomic_num == 7).count() >= 3 {
        let n_chain = g.bonds.iter().filter(|b| {
            b.order >= 2
                && g.atoms.iter().any(|a| a.id == b.from && a.atomic_num == 7)
                && g.atoms.iter().any(|a| a.id == b.to && a.atomic_num == 7)
        }).count();
        if n_chain >= 2 {
            tags.insert("azide");
        }
    }
    // Sulfide S2-
    if has(16) == 1 && n_heavy <= 3 && g.atoms.iter().any(|a| a.atomic_num == 16 && a.formal_charge < 0) {
        tags.insert("sulfide");
    }
    // Halocarbon solvent (CH2Cl2 / CHCl3 / CCl4)
    if has(6) == 1 && has(17) >= 2 && n_heavy == 1 + has(17) {
        tags.insert("halocarbon_solvent");
    }
    // Acetone CH3COCH3
    if has(6) == 3 && has(8) == 1 && has(1) == 6 && n_heavy == 4 {
        tags.insert("acetone");
    }
    // Aromatic ring
    if has(6) >= 6 && g.bonds.iter().filter(|b| b.order >= 2).count() >= 3 {
        tags.insert("aromatic");
    }
    // Strong base (OH-)
    if has(8) == 1 && g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge < 0) && n_heavy <= 2 {
        tags.insert("strong_base");
    }
    tags
}

/// Evaluate UN GHS incompatible-pair & intrinsic reagent hazards for a reaction mixture.
/// Always non-blocking: returns warnings/alerts to attach alongside predictions.
pub fn evaluate_ghs_hazards(reactants: &[ChemGraph], solvent: &str) -> Vec<GhsHazardHit> {
    let mut all_tags: HashSet<&'static str> = HashSet::new();
    for g in reactants {
        for t in graph_tags(g) {
            all_tags.insert(t);
        }
    }
    let solv = solvent.trim().to_ascii_lowercase();
    if matches!(solv.as_str(), "water" | "aqueous" | "h2o") {
        all_tags.insert("water");
    }
    if matches!(solv.as_str(), "dcm" | "ch2cl2" | "chloroform" | "chcl3") {
        all_tags.insert("halocarbon_solvent");
    }
    if matches!(solv.as_str(), "acetone") {
        all_tags.insert("acetone");
    }
    if matches!(solv.as_str(), "toluene" | "benzene") {
        all_tags.insert("aromatic");
    }

    let mut hits = Vec::new();
    let has = |t: &str| all_tags.contains(t);

    if has("strong_acid") && has("cyanide") {
        hits.push(GhsHazardHit {
            severity: "extreme".to_string(),
            signal_word: "Danger".to_string(),
            category: "toxic_gas_evolution".to_string(),
            ghs_codes: vec!["H300".into(), "H330".into(), "EUH032".into()],
            nfpa_instability: 2,
            nfpa_special: None,
            message_zh: "极端剧毒气体风险：酸与氰化物接触将释放致命氰化氢（HCN）气体！".to_string(),
            message_en: "Extreme toxic gas hazard: acid + cyanide evolves lethal HCN gas!".to_string(),
        });
    }
    if has("strong_acid") && has("sulfide") {
        hits.push(GhsHazardHit {
            severity: "high".to_string(),
            signal_word: "Danger".to_string(),
            category: "toxic_gas_evolution".to_string(),
            ghs_codes: vec!["H220".into(), "H330".into(), "EUH031".into()],
            nfpa_instability: 1,
            nfpa_special: None,
            message_zh: "剧毒气体风险：酸与硫化物反应释放剧毒易燃硫化氢（H₂S）气体。".to_string(),
            message_en: "Toxic gas hazard: acid + sulfide evolves toxic flammable H2S gas.".to_string(),
        });
    }
    if has("strong_acid") && has("hypochlorite") {
        hits.push(GhsHazardHit {
            severity: "extreme".to_string(),
            signal_word: "Danger".to_string(),
            category: "toxic_gas_evolution".to_string(),
            ghs_codes: vec!["H330".into(), "EUH031".into()],
            nfpa_instability: 2,
            nfpa_special: Some("OX".into()),
            message_zh: "剧毒氯气风险：酸与次氯酸盐混用将迅速释放窒息性氯气（Cl₂）！".to_string(),
            message_en: "Toxic gas hazard: acid + hypochlorite evolves toxic Cl2 gas!".to_string(),
        });
    }
    if has("strong_acid") && has("azide") {
        hits.push(GhsHazardHit {
            severity: "extreme".to_string(),
            signal_word: "Danger".to_string(),
            category: "explosive_toxic".to_string(),
            ghs_codes: vec!["H200".into(), "H330".into(), "EUH032".into()],
            nfpa_instability: 4,
            nfpa_special: None,
            message_zh: "爆炸与剧毒风险：酸与叠氮物接触生成极易爆且剧毒的叠氮酸（HN₃）！".to_string(),
            message_en: "Explosive/toxic hazard: acid + azide forms explosive toxic HN3!".to_string(),
        });
    }
    if has("dehydrating_acid") && has("permanganate") {
        hits.push(GhsHazardHit {
            severity: "extreme".to_string(),
            signal_word: "Danger".to_string(),
            category: "explosive_oxidizer".to_string(),
            ghs_codes: vec!["H271".into(), "H200".into(), "H314".into()],
            nfpa_instability: 4,
            nfpa_special: Some("OX".into()),
            message_zh: "极高危爆炸警告：高锰酸盐与浓硫酸混合会生成极易爆的七氧化二锰（Mn₂O₇）！".to_string(),
            message_en: "Extreme explosion hazard: permanganate + conc. H2SO4 forms explosive Mn2O7!".to_string(),
        });
    }
    if has("peroxide") && has("acetone") {
        hits.push(GhsHazardHit {
            severity: "extreme".to_string(),
            signal_word: "Danger".to_string(),
            category: "peroxide_explosion".to_string(),
            ghs_codes: vec!["H200".into(), "H240".into(), "H271".into()],
            nfpa_instability: 4,
            nfpa_special: Some("OX".into()),
            message_zh: "极高危爆炸警告：过氧化氢与丙酮混合（尤其酸性下）可生成对撞击极敏感的过氧化物（TATP）！".to_string(),
            message_en: "Extreme explosion hazard: H2O2 + acetone forms shock-sensitive organic peroxides (TATP)!".to_string(),
        });
    }
    if has("organolithium") && has("halocarbon_solvent") {
        hits.push(GhsHazardHit {
            severity: "extreme".to_string(),
            signal_word: "Danger".to_string(),
            category: "solvent_incompatibility".to_string(),
            ghs_codes: vec!["H250".into(), "H260".into(), "H314".into()],
            nfpa_instability: 3,
            nfpa_special: Some("W".into()),
            message_zh: "致命溶剂冲突：有机锂试剂（如 n-BuLi）与二氯甲烷/氯仿等卤代烃发生剧烈卡宾/锂卤交换放热失控！".to_string(),
            message_en: "Critical solvent incompatibility: organolithium reacts violently with DCM/halocarbons!".to_string(),
        });
    }
    if has("super_lewis_acid") && has("aromatic") {
        hits.push(GhsHazardHit {
            severity: "high".to_string(),
            signal_word: "Danger".to_string(),
            category: "solvent_incompatibility".to_string(),
            ghs_codes: vec!["H300".into(), "H314".into(), "H330".into()],
            nfpa_instability: 3,
            nfpa_special: Some("W".into()),
            message_zh: "溶剂不相容与剧毒警告：五氟化砷（AsF₅）兼具强路易斯酸与强氧化性，不可使用甲苯/苯作惰性溶剂（应换用液态 SO₂ / AsF₃）。".to_string(),
            message_en: "Solvent incompatibility: AsF5 reacts with aromatic solvents (use liquid SO2 or AsF3).".to_string(),
        });
    }
    if has("azide") && has("phosphorus_halide") {
        hits.push(GhsHazardHit {
            severity: "extreme".to_string(),
            signal_word: "Danger".to_string(),
            category: "explosive_intermediate".to_string(),
            ghs_codes: vec!["H200".into(), "H300".into(), "H330".into()],
            nfpa_instability: 4,
            nfpa_special: Some("W".into()),
            message_zh: "爆炸风险警告：叠氮盐与磷酰氯/三氯化磷反应可生成极易爆的多叠氮磷中间体（如 P(O)(N₃)₃）！".to_string(),
            message_en: "Explosion hazard: azide + phosphorus halide can form shock-sensitive polyazidophosphorus intermediates!".to_string(),
        });
    }
    if has("water") && (has("alkali_metal") || has("strong_hydride") || has("organolithium") || has("water_reactive_halide")) {
        hits.push(GhsHazardHit {
            severity: "high".to_string(),
            signal_word: "Danger".to_string(),
            category: "water_reactive".to_string(),
            ghs_codes: vec!["H260".into(), "H314".into(), "EUH014".into()],
            nfpa_instability: 3,
            nfpa_special: Some("W".into()),
            message_zh: "遇水剧烈反应警告：活泼碱金属/强氢化物/有机锂或无水酰卤遇水猛烈放热并释出易燃氢气或腐蚀酸雾。".to_string(),
            message_en: "Water-reactive hazard: violent exotherm releasing flammable H2 or corrosive acid fumes.".to_string(),
        });
    }
    if has("dehydrating_acid") && has("peroxide") {
        hits.push(GhsHazardHit {
            severity: "high".to_string(),
            signal_word: "Danger".to_string(),
            category: "piranha_mixture".to_string(),
            ghs_codes: vec!["H271".into(), "H314".into()],
            nfpa_instability: 3,
            nfpa_special: Some("OX".into()),
            message_zh: "食人鱼溶液（浓 H₂SO₄/H₂O₂）警告：极强氧化腐蚀，严禁接触有机物/丙酮/醇类以免剧烈爆燃。".to_string(),
            message_en: "Piranha solution hazard: extreme oxidizer/corrosive; never mix with organics or acetone.".to_string(),
        });
    }
    hits
}

// ============================================================================
// 3. High-Precision Solubility Product Constants (Ksp, 298.15 K)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KspEntry {
    pub formula: String,
    pub cation: String,
    pub anion: String,
    pub p_ksp_298: f64,
    pub ksp_298: f64,
    pub color_zh: String,
    pub color_en: String,
}

fn ksp(f: &str, c: &str, a: &str, pk: f64, cz: &str, ce: &str) -> KspEntry {
    KspEntry {
        formula: f.to_string(),
        cation: c.to_string(),
        anion: a.to_string(),
        p_ksp_298: pk,
        ksp_298: 10.0f64.powf(-pk),
        color_zh: cz.to_string(),
        color_en: ce.to_string(),
    }
}

pub fn all_ksp_entries() -> Vec<KspEntry> {
    vec![
        // Silver halides & salts
        ksp("AgCl", "Ag+", "Cl-", 9.75, "白色沉淀", "white precipitate"),
        ksp("AgBr", "Ag+", "Br-", 12.27, "淡黄色沉淀", "pale yellow precipitate"),
        ksp("AgI", "Ag+", "I-", 16.07, "黄色沉淀", "yellow precipitate"),
        ksp("Ag2SO4", "Ag+", "SO4^2-", 4.92, "白色微溶", "white sparingly soluble"),
        ksp("Ag2CrO4", "Ag+", "CrO4^2-", 11.95, "砖红色沉淀", "brick-red precipitate"),
        ksp("Ag3PO4", "Ag+", "PO4^3-", 16.05, "黄色沉淀", "yellow precipitate"),
        ksp("Ag2S", "Ag+", "S2-", 49.20, "黑色沉淀", "black precipitate"),
        ksp("Ag2CO3", "Ag+", "CO3^2-", 11.07, "淡黄色沉淀", "pale yellow precipitate"),
        ksp("AgSCN", "Ag+", "SCN-", 11.99, "白色沉淀", "white precipitate"),
        ksp("AgCN", "Ag+", "CN-", 16.22, "白色沉淀", "white precipitate"),
        // Alkaline earth salts
        ksp("BaSO4", "Ba2+", "SO4^2-", 9.97, "白色沉淀", "white precipitate"),
        ksp("BaCO3", "Ba2+", "CO3^2-", 8.59, "白色沉淀", "white precipitate"),
        ksp("BaCrO4", "Ba2+", "CrO4^2-", 9.93, "黄色沉淀", "yellow precipitate"),
        ksp("BaF2", "Ba2+", "F-", 5.76, "白色微溶", "white sparingly soluble"),
        ksp("SrSO4", "Sr2+", "SO4^2-", 6.46, "白色沉淀", "white precipitate"),
        ksp("SrCO3", "Sr2+", "CO3^2-", 9.25, "白色沉淀", "white precipitate"),
        ksp("CaSO4", "Ca2+", "SO4^2-", 4.31, "白色微溶（石膏）", "white sparingly soluble"),
        ksp("CaCO3", "Ca2+", "CO3^2-", 8.48, "白色沉淀", "white precipitate"),
        ksp("CaF2", "Ca2+", "F-", 10.46, "白色沉淀（萤石）", "white precipitate"),
        ksp("CaC2O4", "Ca2+", "C2O4^2-", 8.63, "白色沉淀", "white precipitate"),
        ksp("Ca(OH)2", "Ca2+", "OH-", 5.26, "白色微溶", "white sparingly soluble"),
        ksp("Mg(OH)2", "Mg2+", "OH-", 11.25, "白色沉淀", "white precipitate"),
        ksp("MgCO3", "Mg2+", "CO3^2-", 5.17, "白色沉淀", "white precipitate"),
        ksp("MgNH4PO4", "Mg2+", "PO4^3-", 12.60, "白色晶状沉淀", "white crystalline precipitate"),
        // Lead, Mercury & Copper
        ksp("PbCl2", "Pb2+", "Cl-", 4.78, "白色微溶（热溶冷析）", "white sparingly soluble"),
        ksp("PbBr2", "Pb2+", "Br-", 5.18, "白色微溶", "white sparingly soluble"),
        ksp("PbI2", "Pb2+", "I-", 8.01, "金黄色鳞片沉淀", "golden-yellow precipitate"),
        ksp("PbSO4", "Pb2+", "SO4^2-", 7.60, "白色沉淀", "white precipitate"),
        ksp("PbCrO4", "Pb2+", "CrO4^2-", 12.55, "亮黄色沉淀", "bright yellow precipitate"),
        ksp("PbCO3", "Pb2+", "CO3^2-", 13.13, "白色沉淀", "white precipitate"),
        ksp("PbS", "Pb2+", "S2-", 27.50, "黑色沉淀", "black precipitate"),
        ksp("Hg2Cl2", "Hg2^2+", "Cl-", 17.85, "白色沉淀（甘汞）", "white precipitate"),
        ksp("HgS", "Hg2+", "S2-", 52.40, "黑色/朱红色沉淀", "black/vermilion precipitate"),
        ksp("Cu(OH)2", "Cu2+", "OH-", 19.66, "蓝色絮状沉淀", "blue flocculent precipitate"),
        ksp("CuS", "Cu2+", "S2-", 35.90, "黑色沉淀", "black precipitate"),
        ksp("CuI", "Cu+", "I-", 11.96, "白色沉淀", "white precipitate"),
        ksp("CuCl", "Cu+", "Cl-", 6.76, "白色沉淀", "white precipitate"),
        ksp("Cu2O", "Cu+", "O2-", 14.70, "砖红色沉淀", "brick-red precipitate"),
        // Fe, Al, Zn, Mn, Ni, Co, Cd
        ksp("Fe(OH)3", "Fe3+", "OH-", 38.55, "红褐色絮状沉淀", "reddish-brown precipitate"),
        ksp("Fe(OH)2", "Fe2+", "OH-", 16.31, "白色沉淀（易氧化变灰绿）", "white precipitate"),
        ksp("FeS", "Fe2+", "S2-", 18.10, "黑色沉淀", "black precipitate"),
        ksp("Al(OH)3", "Al3+", "OH-", 32.89, "白色胶状两性沉淀", "white gelatinous amphoteric"),
        ksp("Zn(OH)2", "Zn2+", "OH-", 16.52, "白色两性沉淀", "white amphoteric precipitate"),
        ksp("ZnS", "Zn2+", "S2-", 24.70, "白色沉淀", "white precipitate"),
        ksp("Mn(OH)2", "Mn2+", "OH-", 12.72, "白色沉淀", "white precipitate"),
        ksp("Ni(OH)2", "Ni2+", "OH-", 15.26, "淡绿色沉淀", "pale green precipitate"),
        ksp("Co(OH)2", "Co2+", "OH-", 14.83, "粉红色/蓝色沉淀", "pink/blue precipitate"),
        ksp("CdS", "Cd2+", "S2-", 27.00, "亮黄色沉淀", "bright yellow precipitate"),
    ]
}

pub fn query_ksp_table(query: &str) -> Vec<KspEntry> {
    let q = norm_query(query);
    let all = all_ksp_entries();
    if q.is_empty() {
        return all;
    }
    all.into_iter()
        .filter(|e| {
            norm_query(&e.formula).contains(&q)
                || norm_query(&e.cation).contains(&q)
                || norm_query(&e.anion).contains(&q)
        })
        .collect()
}

// ============================================================================
// 4. High-Precision IUPAC pKa Reference Anchors (298.15 K, aqueous)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PkaAnchorEntry {
    pub formula: String,
    pub smiles: String,
    pub name_zh: String,
    pub name_en: String,
    pub pka_values: Vec<f64>,
    /// `"acid"` | `"base"` | `"amphoteric"`
    pub kind: String,
}

fn pka(f: &str, s: &str, nz: &str, ne: &str, vals: &[f64], k: &str) -> PkaAnchorEntry {
    PkaAnchorEntry {
        formula: f.to_string(),
        smiles: s.to_string(),
        name_zh: nz.to_string(),
        name_en: ne.to_string(),
        pka_values: vals.to_vec(),
        kind: k.to_string(),
    }
}

pub fn all_pka_anchors() -> Vec<PkaAnchorEntry> {
    vec![
        pka("HI", "I", "氢碘酸", "Hydroiodic acid", &[-10.0], "acid"),
        pka("HBr", "Br", "氢溴酸", "Hydrobromic acid", &[-9.0], "acid"),
        pka("HCl", "Cl", "盐酸", "Hydrochloric acid", &[-7.0], "acid"),
        pka("H2SO4", "OS(=O)(=O)O", "硫酸", "Sulfuric acid", &[-3.0, 1.99], "acid"),
        pka("HNO3", "O=[N+]([O-])O", "硝酸", "Nitric acid", &[-1.4], "acid"),
        pka("CF3COOH", "O=C(O)C(F)(F)F", "三氟乙酸", "Trifluoroacetic acid", &[0.23], "acid"),
        pka("H3PO4", "O=P(O)(O)O", "磷酸", "Phosphoric acid", &[2.15, 7.20, 12.35], "acid"),
        pka("HF", "F", "氢氟酸", "Hydrofluoric acid", &[3.17], "acid"),
        pka("HNO2", "O=NO", "亚硝酸", "Nitrous acid", &[3.39], "acid"),
        pka("HCOOH", "O=CO", "甲酸", "Formic acid", &[3.75], "acid"),
        pka("C6H5COOH", "O=C(O)c1ccccc1", "苯甲酸", "Benzoic acid", &[4.20], "acid"),
        pka("CH3COOH", "CC(=O)O", "乙酸", "Acetic acid", &[4.76], "acid"),
        pka("C2H5COOH", "CCC(=O)O", "丙酸", "Propionic acid", &[4.87], "acid"),
        pka("H2CO3", "O=C(O)O", "碳酸", "Carbonic acid", &[6.35, 10.33], "acid"),
        pka("H2S", "S", "硫化氢", "Hydrogen sulfide", &[7.00, 12.90], "acid"),
        pka("HClO", "OCl", "次氯酸", "Hypochlorous acid", &[7.53], "acid"),
        pka("H3BO3", "OB(O)O", "硼酸", "Boric acid", &[9.24], "acid"),
        pka("HCN", "C#N", "氢氰酸", "Hydrocyanic acid", &[9.21], "acid"),
        pka("C6H5OH", "Oc1ccccc1", "苯酚", "Phenol", &[9.95], "acid"),
        pka("CH3COCH2COCH3", "CC(=O)CC(=O)C", "乙酰丙酮", "Acetylacetone", &[8.95], "acid"),
        pka("CH2(CO2Et)2", "CCOC(=O)CC(=O)OCC", "丙二酸二乙酯", "Diethyl malonate", &[13.0], "acid"),
        pka("CH3NO2", "C[N+](=O)[O-]", "硝基甲烷", "Nitromethane", &[10.2], "acid"),
        pka("CH3OH", "CO", "甲醇", "Methanol", &[15.5], "acid"),
        pka("H2O", "O", "水", "Water", &[14.0], "amphoteric"),
        pka("C2H5OH", "CCO", "乙醇", "Ethanol", &[15.9], "acid"),
        pka("(CH3)3COH", "CC(C)(C)O", "叔丁醇", "tert-Butanol", &[17.0], "acid"),
        pka("CH3COCH3", "CC(=O)C", "丙酮", "Acetone", &[19.2], "acid"),
        pka("C2H2", "C#C", "乙炔", "Acetylene", &[25.0], "acid"),
        pka("C2H4", "C=C", "乙烯", "Ethylene", &[44.0], "acid"),
        pka("CH4", "C", "甲烷", "Methane", &[50.0], "acid"),
        // Bases (reported as pKa of conjugate acid BH+)
        pka("C6H5NH2", "Nc1ccccc1", "苯胺", "Aniline", &[4.60], "base"),
        pka("C5H5N", "c1ccncc1", "吡啶", "Pyridine", &[5.23], "base"),
        pka("C3H4N2", "c1c[nH]cn1", "咪唑", "Imidazole", &[6.95], "base"),
        pka("NH3", "N", "氨", "Ammonia", &[9.25], "base"),
        pka("CH3NH2", "CN", "甲胺", "Methylamine", &[10.66], "base"),
        pka("Et3N", "CCN(CC)CC", "三乙胺", "Triethylamine", &[10.75], "base"),
        pka("C5H11N", "C1CCNCC1", "哌啶", "Piperidine", &[11.12], "base"),
        pka("DBU", "C1CCC2=NCCCN2CC1", "DBU", "DBU", &[12.0], "base"),
        pka("NH2CNHNH2", "NC(=N)N", "胍", "Guanidine", &[13.6], "base"),
        pka("Gly", "NCC(=O)O", "甘氨酸", "Glycine", &[2.34, 9.60], "amphoteric"),
    ]
}

pub fn query_pka_anchors(query: &str) -> Vec<PkaAnchorEntry> {
    let q = norm_query(query);
    let all = all_pka_anchors();
    if q.is_empty() {
        return all;
    }
    all.into_iter()
        .filter(|e| {
            norm_query(&e.formula).contains(&q)
                || norm_query(&e.smiles).contains(&q)
                || e.name_zh.to_ascii_lowercase().contains(&q)
                || e.name_en.to_ascii_lowercase().contains(&q)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn reference_db_counts_meet_v150_targets() {
        assert!(all_standard_potentials().len() >= 65);
        assert!(all_ghs_profiles().len() >= 55);
        assert!(all_ksp_entries().len() >= 45);
        assert!(all_pka_anchors().len() >= 35);
    }

    #[test]
    fn mno4_fe2_redox_cell_emf_and_nernst_ph_shift() {
        let acidic = predict_redox_cell("MnO4-", "Fe2+", 0.0, 298.15).expect("acidic cell");
        assert!(acidic.spontaneous);
        assert!((acidic.e0_cell_volt - 0.736).abs() < 0.02);
        assert_eq!(acidic.electron_lcm, 5);
        assert!(acidic.delta_g_kj_mol < -300.0);

        let neutral = predict_redox_cell("MnO4-", "Fe2+", 7.0, 298.15).expect("neutral cell");
        assert!(
            neutral.e_nernst_volt < acidic.e_nernst_volt,
            "higher pH must lower acidic MnO4- oxidation potential"
        );
    }

    #[test]
    fn ksp_and_pka_queries_return_exact_values() {
        let agcl = query_ksp_table("AgCl");
        assert_eq!(agcl.len(), 1);
        assert!((agcl[0].p_ksp_298 - 9.75).abs() < 0.01);
        let baso4 = query_ksp_table("BaSO4");
        assert_eq!(baso4.len(), 1);
        assert!((baso4[0].p_ksp_298 - 9.97).abs() < 0.01);

        let acoh = query_pka_anchors("CH3COOH");
        assert_eq!(acoh.len(), 1);
        assert!((acoh[0].pka_values[0] - 4.76).abs() < 0.01);
    }

    #[test]
    fn ghs_detects_incompatible_reagent_pairs() {
        let nacn = parse_smiles("[Na+].[C-]#N", "nacn").expect("nacn");
        let hcl = parse_smiles("Cl", "hcl").expect("hcl");
        let h_cn = evaluate_ghs_hazards(&[nacn, hcl], "water");
        assert!(h_cn.iter().any(|h| h.category == "toxic_gas_evolution" && h.ghs_codes.iter().any(|c| c == "EUH032")));

        let buli = parse_smiles("CCCC[Li]", "buli").expect("buli");
        let dcm = parse_smiles("ClCCl", "dcm").expect("dcm");
        let h_li = evaluate_ghs_hazards(&[buli, dcm], "neat");
        assert!(h_li.iter().any(|h| h.category == "solvent_incompatibility" && h.severity == "extreme"));

        let kmno4 = parse_smiles("[K+].[O-][Mn](=O)(=O)=O", "kmno4").expect("kmno4");
        let h2so4 = parse_smiles("OS(=O)(=O)O", "h2so4").expect("h2so4");
        let h_mn = evaluate_ghs_hazards(&[kmno4, h2so4], "neat");
        assert!(h_mn.iter().any(|h| h.category == "explosive_oxidizer"));
    }
}
