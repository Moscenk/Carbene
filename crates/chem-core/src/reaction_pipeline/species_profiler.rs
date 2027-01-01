//! Pure-Rust O(N) species reactivity profiler & curved-arrow electron-flow proposer.
//!
//! Single source of truth for `profileSpeciesLocal`, `buildProtonTransferProductsLocal`,
//! and `proposeCurvedArrowsLocal` in `src/kernel/propertyReactivityEngine.ts`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::graph::{AtomNode, ChemGraph};
use crate::huckel::{analyze_huckel_rings_and_fmo_core, HmoFmoReportCore, HuckelRingReportCore};
use crate::reactivity::pauling_en;
use crate::rings::perceive_rings_and_aromaticity;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilerNodeInput {
    pub id: String,
    pub title: String,
    pub graph: ChemGraph,
    #[serde(default)]
    pub medium_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactiveSiteCore {
    pub atom_id: u32,
    pub atomic_num: u8,
    pub role: String,
    pub score: f64,
    pub rationale: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeciesReactivityProfileCore {
    pub id: String,
    pub title: String,
    pub formula: String,
    pub heavy_atoms: usize,
    pub carbon_count: usize,
    #[serde(rename = "oxidantE0V")]
    pub oxidant_e0_v: Option<f64>,
    #[serde(rename = "reductantE0V")]
    pub reductant_e0_v: Option<f64>,
    pub pka_acid: Option<f64>,
    pub pka_conj_acid: Option<f64>,
    pub water_sensitive_halide: bool,
    pub contains_protic_or_water: bool,
    pub is_water: bool,
    pub is_strong_hydride: bool,
    pub is_hydride_donor: bool,
    pub is_radical: bool,
    pub is_ether_solvent: bool,
    pub is_inert_solvent: bool,
    pub is_standard_solvent: bool,
    pub is_sterically_hindered_base: bool,
    pub is_carbodiimide: bool,
    pub is_lewis_acid: bool,
    pub is_lewis_base: bool,
    pub is_strong_oxidant: bool,
    pub is_strained_anhydride: bool,
    pub is_flammable_hydrocarbon: bool,
    pub is_dioxygen: bool,
    pub is_dihydrogen: bool,
    pub is_dinitrogen: bool,
    pub is_ionic_salt: bool,
    pub is_azide: bool,
    pub is_cyanide_or_sulfide: bool,
    pub is_polarizable_halogen_electrophile: bool,
    pub is_pseudohalide_nucleophile: bool,
    pub is_strong_acid: bool,
    pub is_organic_substrate: bool,
    pub is_acyl_halide: bool,
    pub is_anhydride: bool,
    pub is_acyl_nucleophile: bool,
    pub has_alcohol_oh: bool,
    pub acyl_nucleophile_strength: Option<String>,
    pub is_acylation_catalyst: bool,
    pub has_sn2_alkyl_halide: bool,
    pub sn2_leaving_halogen_z: Option<u8>,
    pub is_sn2_nucleophile: bool,
    pub sn2_nu_halogen_z: Option<u8>,
    pub has_non_aromatic_alkene: bool,
    pub is_alkene_electrophile: bool,
    pub is_peroxyacid: bool,
    pub has_aldehyde_or_ketone: bool,
    pub is_carbonyl_nucleophile: bool,
    pub is_grignard_reagent: bool,
    pub cations: Vec<String>,
    pub anions: Vec<String>,
    pub huckel_rings: Vec<HuckelRingReportCore>,
    pub has_aromatic_ring: bool,
    pub has_antiaromatic_ring: bool,
    pub has_conjugated_diene: bool,
    pub has_enone_dienophile: bool,
    pub is_soft_conjugate_nucleophile: bool,
    pub fmo: Option<HmoFmoReportCore>,
    pub donor_sites: Vec<ReactiveSiteCore>,
    pub acceptor_sites: Vec<ReactiveSiteCore>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurvedArrowSuggestionCore {
    pub from_title: String,
    pub from_atom_id: u32,
    pub to_title: String,
    pub to_atom_id: u32,
    pub arrow_kind: String,
    pub score: f64,
    pub atom_conserved: bool,
    pub rationale: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProtonTransferRequest {
    pub acid_graph: ChemGraph,
    pub acid_proton_atom_id: u32,
    pub base_graph: ChemGraph,
    pub base_acceptor_atom_id: u32,
    #[serde(default = "default_true")]
    pub pair_spectator_cations_with_acid: bool,
}

fn default_true() -> bool {
    true
}

fn main_group_ve(z: u8) -> Option<i32> {
    match z {
        1 => Some(1),
        2 => Some(2),
        3 | 11 | 19 | 37 => Some(1),
        4 | 12 | 20 | 38 => Some(2),
        5 | 13 | 31 | 49 => Some(3),
        6 | 14 | 32 | 50 => Some(4),
        7 | 15 | 33 | 51 => Some(5),
        8 | 16 | 34 | 52 => Some(6),
        9 | 17 | 35 | 53 => Some(7),
        10 | 18 | 36 | 54 => Some(8),
        _ => None,
    }
}

fn metal_std_e0(z: u8) -> Option<f64> {
    match z {
        3 => Some(-3.04),
        11 => Some(-2.71),
        12 => Some(-2.37),
        13 => Some(-1.66),
        19 => Some(-2.93),
        20 => Some(-2.87),
        26 => Some(-0.44),
        29 => Some(0.34),
        30 => Some(-0.76),
        47 => Some(0.80),
        _ => None,
    }
}

fn upgrade_acyl_nu(cur: &mut Option<String>, lvl: &str) {
    let rank = |s: &str| match s {
        "phenol_aniline" => 1,
        "alcohol" => 2,
        "strong" => 3,
        _ => 0,
    };
    if cur.as_deref().map(|c| rank(lvl) > rank(c)).unwrap_or(true) {
        *cur = Some(lvl.to_string());
    }
}

fn min_opt(cur: &mut Option<f64>, val: f64) {
    *cur = Some(cur.map(|c| c.min(val)).unwrap_or(val));
}

fn max_opt(cur: &mut Option<f64>, val: f64) {
    *cur = Some(cur.map(|c| c.max(val)).unwrap_or(val));
}

fn is_anhydrous_hf_title(title: &str, hint: Option<&str>) -> bool {
    if hint == Some("anhydrous_neat") {
        return true;
    }
    let tl = title.to_lowercase();
    (tl.contains("无水") || tl.contains("液态") || tl.contains("anhydrous") || tl.contains("neat"))
        && !tl.contains("水溶液")
        && !tl.contains("氢氟酸")
        && !tl.contains("aq")
}

pub fn profile_species_full_core(input: &ProfilerNodeInput) -> SpeciesReactivityProfileCore {
    let g = &input.graph;
    let summary = compute_summary(g);
    let formula = summary.formula;
    let heavy_atoms = g.atoms.iter().filter(|a| a.atomic_num != 1 && a.atomic_num != 0).count();
    let carbon_count = g.atoms.iter().filter(|a| a.atomic_num == 6).count();

    let amap: HashMap<u32, &AtomNode> = g.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for a in &g.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &g.bonds {
        adj.entry(b.from).or_default().push((b.to, b.order));
        adj.entry(b.to).or_default().push((b.from, b.order));
    }

    let mut oxidant_e0_v: Option<f64> = None;
    let mut reductant_e0_v: Option<f64> = None;
    let mut pka_acid: Option<f64> = None;
    let mut pka_conj_acid: Option<f64> = None;
    let mut water_sensitive_halide = false;
    let mut contains_protic_or_water = false;
    let mut is_water = false;
    let mut is_strong_hydride = false;
    let mut is_hydride_donor = false;

    let mut is_radical = g.atoms.iter().any(|a| a.radical_electrons > 0);
    if !is_radical && !g.atoms.is_empty() && g.atoms.iter().all(|a| main_group_ve(a.atomic_num).is_some()) {
        let total_ve: i32 = g
            .atoms
            .iter()
            .map(|a| main_group_ve(a.atomic_num).unwrap_or(0) + a.implicit_h as i32 - a.formal_charge as i32)
            .sum();
        if (total_ve & 1) != 0 {
            is_radical = true;
        }
    }

    let mut is_ether_solvent = false;
    let mut is_inert_solvent = false;
    let mut is_standard_solvent = false;
    let mut is_sterically_hindered_base = false;
    let mut is_carbodiimide = false;
    let mut is_lewis_acid = false;
    let mut is_lewis_base = false;
    let mut is_strong_oxidant = false;
    let mut is_strained_anhydride = false;
    let mut is_flammable_hydrocarbon = false;
    let mut is_dioxygen = false;
    let mut is_dihydrogen = false;
    let mut is_dinitrogen = false;
    let mut is_ionic_salt = false;
    let mut is_azide = false;
    let mut is_cyanide_or_sulfide = false;
    let mut is_polarizable_halogen_electrophile = false;
    let mut is_acyl_halide = false;
    let mut is_anhydride = false;
    let mut is_acyl_nucleophile = false;
    let mut acyl_nucleophile_strength: Option<String> = None;
    let mut is_acylation_catalyst = false;
    let mut has_sn2_alkyl_halide = false;
    let mut sn2_leaving_halogen_z: Option<u8> = None;
    let mut is_sn2_nucleophile = false;
    let mut sn2_nu_halogen_z: Option<u8> = None;
    let mut has_non_aromatic_alkene = false;
    let mut is_alkene_electrophile = false;
    let mut is_peroxyacid = false;
    let mut has_alcohol_oh = false;
    let mut has_aldehyde_or_ketone = false;
    let mut is_carbonyl_nucleophile = false;
    let mut is_grignard_reagent = false;
    let mut cations: Vec<String> = Vec::new();
    let mut anions: Vec<String> = Vec::new();

    let has_h_on = |aid: u32| -> bool {
        let Some(a) = amap.get(&aid) else { return false; };
        if a.implicit_h > 0 {
            return true;
        }
        adj.get(&aid)
            .map(|nbs| nbs.iter().any(|(to, _)| amap.get(to).map(|x| x.atomic_num == 1).unwrap_or(false)))
            .unwrap_or(false)
    };

    let huckel = analyze_huckel_rings_and_fmo_core(g);
    let mut aromatic_ids: HashSet<u32> = huckel.aromatic_atom_ids.iter().copied().collect();
    for id in crate::delocalized_pi::aromatic_system_atom_ids(g) {
        aromatic_ids.insert(id);
    }
    let has_aromatic_ring = huckel.rings.iter().any(|r| r.classification == "aromatic") || aromatic_ids.len() >= 3;
    let has_antiaromatic_ring = huckel.rings.iter().any(|r| r.classification == "antiaromatic");
    let mut has_conjugated_diene = false;
    let mut has_enone_dienophile = false;
    let mut is_soft_conjugate_nucleophile = false;

    // 0. Bare proton [H+] or hydronium [OH3+] — canonical Brønsted acid catalyst
    if (g.atoms.len() == 1 && g.atoms[0].atomic_num == 1 && g.atoms[0].formal_charge > 0)
        || (g.atoms.len() == 1
            && g.atoms[0].atomic_num == 8
            && g.atoms[0].formal_charge > 0
            && g.atoms[0].implicit_h >= 3)
    {
        pka_acid = Some(-1.7);
        contains_protic_or_water = true;
    }

    // 1. Small inorganic / diatomic / simple mineral species
    match formula.as_str() {
        "HNO3" | "NO3H" => {
            oxidant_e0_v = Some(0.96);
            pka_acid = Some(-1.4);
            contains_protic_or_water = true;
        }
        "H2SO4" | "H2O4S" => {
            oxidant_e0_v = Some(0.17);
            pka_acid = Some(-3.0);
            contains_protic_or_water = true;
            anions.push("SO4^2-".to_string());
        }
        "HClO4" | "ClHO4" => {
            oxidant_e0_v = Some(1.19);
            pka_acid = Some(-10.0);
            contains_protic_or_water = true;
        }
        "H3PO4" | "H3O4P" => {
            pka_acid = Some(2.15);
            contains_protic_or_water = true;
            anions.push("PO4^3-".to_string());
        }
        "HF" | "FH" => {
            if is_anhydrous_hf_title(&input.title, input.medium_hint.as_deref()) {
                pka_acid = Some(-11.0);
                contains_protic_or_water = false;
                is_alkene_electrophile = true;
            } else {
                pka_acid = Some(3.17);
                contains_protic_or_water = true;
            }
        }
        "HCl" | "ClH" => {
            pka_acid = Some(-6.3);
            contains_protic_or_water = true;
            is_alkene_electrophile = true;
            anions.push("Cl-".to_string());
        }
        "HBr" | "BrH" => {
            pka_acid = Some(-9.0);
            reductant_e0_v = Some(1.07);
            contains_protic_or_water = true;
            is_alkene_electrophile = true;
            anions.push("Br-".to_string());
        }
        "HI" | "IH" => {
            pka_acid = Some(-10.0);
            reductant_e0_v = Some(0.54);
            contains_protic_or_water = true;
            is_alkene_electrophile = true;
            anions.push("I-".to_string());
        }
        "H2O" | "OH2" => {
            pka_acid = Some(15.7);
            pka_conj_acid = Some(-1.7);
            contains_protic_or_water = true;
            is_water = true;
        }
        "H2O2" => {
            oxidant_e0_v = Some(1.78);
            reductant_e0_v = Some(0.68);
            contains_protic_or_water = true;
        }
        "Cl3P" | "PCl3" => {
            reductant_e0_v = Some(-0.28);
            water_sensitive_halide = true;
        }
        "Cl3OP" | "POCl3" | "Cl2OS" | "SOCl2" | "Cl5P" | "PCl5" | "Cl4Si" | "SiCl4" => {
            water_sensitive_halide = true;
        }
        "O2" => {
            oxidant_e0_v = Some(1.23);
            is_dioxygen = true;
        }
        "H2" => {
            reductant_e0_v = Some(0.0);
            is_dihydrogen = true;
        }
        "N2" => {
            is_dinitrogen = true;
        }
        "Br2" => {
            oxidant_e0_v = Some(1.07);
            is_alkene_electrophile = true;
            is_polarizable_halogen_electrophile = true;
        }
        "Cl2" => {
            oxidant_e0_v = Some(1.36);
            is_alkene_electrophile = true;
            is_polarizable_halogen_electrophile = true;
        }
        "I2" => {
            oxidant_e0_v = Some(0.54);
            is_polarizable_halogen_electrophile = true;
        }
        "ClI" | "ICl" | "BrI" | "IBr" | "BrCl" | "ClBr" => {
            oxidant_e0_v = Some(1.1);
            is_alkene_electrophile = true;
            is_polarizable_halogen_electrophile = true;
        }
        "CHN" | "HCN" => {
            pka_acid = Some(9.2);
            is_carbonyl_nucleophile = true;
        }
        "H3N" | "NH3" => {
            pka_conj_acid = Some(9.25);
            is_acyl_nucleophile = true;
            upgrade_acyl_nu(&mut acyl_nucleophile_strength, "strong");
            is_sn2_nucleophile = true;
            is_carbonyl_nucleophile = true;
        }
        _ => {}
    }

    // 2. General hydrocarbon perception
    let only_ch = !g.atoms.is_empty() && g.atoms.iter().all(|a| matches!(a.atomic_num, 1 | 6)) && carbon_count > 0;
    let has_unsat = g.bonds.iter().any(|b| b.order >= 2);
    if only_ch {
        is_flammable_hydrocarbon = true;
        if reductant_e0_v.is_none() {
            reductant_e0_v = Some(0.17);
        }
    }

    // 3. Bond-level perception
    for b in &g.bonds {
        let (Some(a1), Some(a2)) = (amap.get(&b.from), amap.get(&b.to)) else { continue; };
        let min_z = a1.atomic_num.min(a2.atomic_num);
        let max_z = a1.atomic_num.max(a2.atomic_num);
        if matches!((min_z, max_z), (14 | 15 | 16, 17 | 35)) && carbon_count == 0 {
            water_sensitive_halide = true;
        }
        if a1.atomic_num == 6
            && a2.atomic_num == 6
            && b.order == 2
            && !aromatic_ids.contains(&a1.id)
            && !aromatic_ids.contains(&a2.id)
        {
            has_non_aromatic_alkene = true;
        }
        if a1.atomic_num == 15 || a2.atomic_num == 15 {
            let p_atom = if a1.atomic_num == 15 { a1 } else { a2 };
            let p_nbs = adj.get(&p_atom.id).map(Vec::as_slice).unwrap_or(&[]);
            let has_po = p_nbs
                .iter()
                .any(|(to, ord)| *ord >= 2 && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false));
            if !has_po && p_nbs.len() <= 3 && reductant_e0_v.is_none() {
                reductant_e0_v = Some(-0.20);
            }
        }
    }

    // 4. Atom / functional group & ion perception
    for a in &g.atoms {
        let nbs = adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
        let heavy_nbs: Vec<(u32, u8)> = nbs
            .iter()
            .copied()
            .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num != 1).unwrap_or(false))
            .collect();
        let has_h = has_h_on(a.id);

        if heavy_nbs.is_empty() {
            if a.formal_charge > 0 {
                is_ionic_salt = true;
                match (a.atomic_num, a.formal_charge) {
                    (47, 1) => cations.push("Ag+".to_string()),
                    (13, 3) => cations.push("Al3+".to_string()),
                    (56, 2) => cations.push("Ba2+".to_string()),
                    (82, 2) => cations.push("Pb2+".to_string()),
                    (20, 2) => cations.push("Ca2+".to_string()),
                    (29, 2) => cations.push("Cu2+".to_string()),
                    (26, 3) => cations.push("Fe3+".to_string()),
                    (26, 2) => {
                        cations.push("Fe2+".to_string());
                        min_opt(&mut reductant_e0_v, 0.77);
                    }
                    (12, 2) => cations.push("Mg2+".to_string()),
                    (30, 2) => cations.push("Zn2+".to_string()),
                    _ => {}
                }
            } else if a.formal_charge == 0 && g.atoms.len() == 1 {
                if let Some(e0) = metal_std_e0(a.atomic_num) {
                    reductant_e0_v = Some(e0);
                }
            } else if a.formal_charge < 0 {
                is_ionic_salt = true;
                match (a.atomic_num, a.formal_charge) {
                    (1, -1) => {
                        is_strong_hydride = true;
                        is_hydride_donor = true;
                        min_opt(&mut reductant_e0_v, -2.25);
                        max_opt(&mut pka_conj_acid, 35.0);
                    }
                    (9, -1) => {
                        anions.push("F-".to_string());
                        max_opt(&mut pka_conj_acid, 3.17);
                    }
                    (17, -1) => anions.push("Cl-".to_string()),
                    (35, -1) => {
                        anions.push("Br-".to_string());
                        min_opt(&mut reductant_e0_v, 1.07);
                        is_sn2_nucleophile = true;
                        sn2_nu_halogen_z = Some(35);
                    }
                    (53, -1) => {
                        anions.push("I-".to_string());
                        min_opt(&mut reductant_e0_v, 0.54);
                        is_sn2_nucleophile = true;
                        sn2_nu_halogen_z = Some(53);
                    }
                    (8, -1) if has_h => {
                        anions.push("OH-".to_string());
                        max_opt(&mut pka_conj_acid, 15.7);
                        contains_protic_or_water = true;
                        is_sn2_nucleophile = true;
                    }
                    (16, -1) if has_h => {
                        is_sn2_nucleophile = true;
                    }
                    (16, -2) => anions.push("S^2-".to_string()),
                    _ => {}
                }
            }
        }

        // Complex hydrides & Al-H / B-H donors
        if a.atomic_num == 13 && a.formal_charge == -1 && has_h {
            is_strong_hydride = true;
            is_hydride_donor = true;
            is_ionic_salt = true;
            min_opt(&mut reductant_e0_v, -2.25);
            max_opt(&mut pka_conj_acid, 35.0);
        } else if a.atomic_num == 13 && a.formal_charge == 0 && has_h {
            is_strong_hydride = true;
            is_hydride_donor = true;
            min_opt(&mut reductant_e0_v, -1.85);
            max_opt(&mut pka_conj_acid, 32.0);
        }
        if a.atomic_num == 5 && a.formal_charge == -1 && has_h {
            is_hydride_donor = true;
            is_ionic_salt = true;
            min_opt(&mut reductant_e0_v, -1.24);
        } else if a.atomic_num == 5 && a.formal_charge == 0 && has_h {
            is_hydride_donor = true;
            min_opt(&mut reductant_e0_v, -1.2);
        }

        // CN- / S2- / HS-
        if a.atomic_num == 6
            && a.formal_charge < 0
            && heavy_nbs
                .iter()
                .any(|(to, ord)| *ord >= 3 && amap.get(to).map(|x| x.atomic_num == 7).unwrap_or(false))
        {
            anions.push("CN-".to_string());
            is_ionic_salt = true;
            is_cyanide_or_sulfide = true;
            max_opt(&mut pka_conj_acid, 9.21);
        }
        if a.atomic_num == 16 && a.formal_charge < 0 && heavy_nbs.is_empty() {
            is_ionic_salt = true;
            is_cyanide_or_sulfide = true;
            max_opt(&mut pka_conj_acid, if a.formal_charge <= -2 { 12.9 } else { 7.0 });
        }

        // Grignard R-Mg-X & M(OH)2
        if a.atomic_num == 12 {
            let has_c = heavy_nbs.iter().any(|(to, _)| amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false));
            let has_hal = heavy_nbs
                .iter()
                .any(|(to, _)| amap.get(to).map(|x| matches!(x.atomic_num, 17 | 35 | 53)).unwrap_or(false));
            let c_cnt = heavy_nbs
                .iter()
                .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false))
                .count();
            if has_c && (has_hal || c_cnt >= 2) {
                is_grignard_reagent = true;
                is_carbonyl_nucleophile = true;
                max_opt(&mut pka_conj_acid, 40.0);
            }
        }
        if matches!(a.atomic_num, 12 | 20 | 56) && heavy_nbs.len() >= 2 {
            let oh_cnt = heavy_nbs
                .iter()
                .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false) && has_h_on(*to))
                .count();
            if oh_cnt >= 2 {
                is_ionic_salt = true;
                contains_protic_or_water = true;
                anions.push("OH-".to_string());
                max_opt(&mut pka_conj_acid, 15.7);
            }
        }

        // Oxo-anions & high-valent TM oxidants
        let o_nbs: Vec<u32> = heavy_nbs
            .iter()
            .filter_map(|(to, _)| amap.get(to).filter(|x| x.atomic_num == 8).map(|x| x.id))
            .collect();
        let neg_o_cnt = o_nbs.iter().filter(|id| amap.get(id).map(|x| x.formal_charge < 0).unwrap_or(false)).count();
        let oh_o_cnt = o_nbs
            .iter()
            .filter(|id| amap.get(id).map(|x| x.formal_charge == 0).unwrap_or(false) && has_h_on(**id))
            .count();

        match a.atomic_num {
            7 => {
                if o_nbs.len() == 2 && neg_o_cnt >= 1 {
                    max_opt(&mut pka_conj_acid, 3.35);
                    is_ionic_salt = true;
                } else if o_nbs.len() == 3 && oh_o_cnt >= 1 {
                    min_opt(&mut pka_acid, -1.4);
                    contains_protic_or_water = true;
                }
            }
            17 if o_nbs.len() == 4 && oh_o_cnt >= 1 => {
                min_opt(&mut pka_acid, -10.0);
                contains_protic_or_water = true;
            }
            15 => {
                if o_nbs.len() == 4 && oh_o_cnt >= 1 && neg_o_cnt == 0 {
                    min_opt(&mut pka_acid, 2.15);
                    contains_protic_or_water = true;
                    anions.push("PO4^3-".to_string());
                } else if o_nbs.len() == 4 && neg_o_cnt >= 1 {
                    is_ionic_salt = true;
                    if neg_o_cnt >= 3 {
                        anions.push("PO4^3-".to_string());
                    }
                    max_opt(
                        &mut pka_conj_acid,
                        if neg_o_cnt >= 3 { 12.3 } else if neg_o_cnt == 2 { 7.2 } else { 2.15 },
                    );
                }
            }
            25 => {
                if o_nbs.len() >= 4 {
                    max_opt(&mut oxidant_e0_v, 1.51);
                    is_ionic_salt = true;
                } else if o_nbs.len() == 2 {
                    max_opt(&mut oxidant_e0_v, 1.23);
                }
            }
            24 if o_nbs.len() >= 3 => {
                max_opt(&mut oxidant_e0_v, 1.33);
                is_ionic_salt = true;
            }
            16 => {
                let s_nbs = heavy_nbs
                    .iter()
                    .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num == 16).unwrap_or(false))
                    .count();
                let c_nbs = heavy_nbs
                    .iter()
                    .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false))
                    .count();
                if o_nbs.len() == 4 && oh_o_cnt >= 1 {
                    min_opt(&mut pka_acid, if oh_o_cnt >= 2 { -3.0 } else { 1.99 });
                    contains_protic_or_water = true;
                } else if o_nbs.len() == 3 && c_nbs == 1 && oh_o_cnt >= 1 {
                    min_opt(&mut pka_acid, -2.8);
                    contains_protic_or_water = true;
                } else if o_nbs.len() == 1 && c_nbs == 2 {
                    max_opt(&mut pka_conj_acid, -1.5);
                }
                if o_nbs.len() == 4 && neg_o_cnt >= 2 {
                    anions.push("SO4^2-".to_string());
                    is_ionic_salt = true;
                } else if o_nbs.len() == 3 && s_nbs == 1 && neg_o_cnt >= 1 {
                    min_opt(&mut reductant_e0_v, 0.08);
                    is_ionic_salt = true;
                } else if o_nbs.len() == 3 && s_nbs == 0 && neg_o_cnt >= 1 {
                    min_opt(&mut reductant_e0_v, -0.09);
                    max_opt(&mut pka_conj_acid, if neg_o_cnt >= 2 { 7.2 } else { 1.85 });
                    is_ionic_salt = true;
                }
            }
            _ => {}
        }

        // Anionic organic nucleophiles
        if a.atomic_num == 6
            && a.formal_charge == -1
            && nbs
                .iter()
                .any(|(to, ord)| *ord == 3 && amap.get(to).map(|x| x.atomic_num == 7).unwrap_or(false))
        {
            is_sn2_nucleophile = true;
            is_carbonyl_nucleophile = true;
            is_ionic_salt = true;
        }
        if a.atomic_num == 8
            && a.formal_charge == -1
            && heavy_nbs.len() == 1
            && amap.get(&heavy_nbs[0].0).map(|x| x.atomic_num == 6).unwrap_or(false)
        {
            let cid = heavy_nbs[0].0;
            let c_dbl_o = adj
                .get(&cid)
                .map(|cs| cs.iter().any(|(to, ord)| *ord >= 2 && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false)))
                .unwrap_or(false);
            if !c_dbl_o {
                max_opt(&mut pka_conj_acid, 16.0);
                is_sn2_nucleophile = true;
                is_ionic_salt = true;
            }
        }
        if a.atomic_num == 16
            && a.formal_charge == -1
            && heavy_nbs.len() == 1
            && amap.get(&heavy_nbs[0].0).map(|x| x.atomic_num == 6).unwrap_or(false)
        {
            let cid = heavy_nbs[0].0;
            let is_scn = adj
                .get(&cid)
                .map(|cs| cs.iter().any(|(to, ord)| *ord == 3 && amap.get(to).map(|x| x.atomic_num == 7).unwrap_or(false)))
                .unwrap_or(false);
            if is_scn {
                anions.push("SCN-".to_string());
                max_opt(&mut pka_conj_acid, 0.9);
            } else {
                is_sn2_nucleophile = true;
            }
            is_ionic_salt = true;
        }
        if a.atomic_num == 7
            && a.formal_charge == -1
            && heavy_nbs.len() == 1
            && amap.get(&heavy_nbs[0].0).map(|x| x.atomic_num == 6).unwrap_or(false)
        {
            let cid = heavy_nbs[0].0;
            let is_scn = adj
                .get(&cid)
                .map(|cs| cs.iter().any(|(to, ord)| *ord == 2 && amap.get(to).map(|x| x.atomic_num == 16).unwrap_or(false)))
                .unwrap_or(false);
            if is_scn {
                anions.push("SCN-".to_string());
                max_opt(&mut pka_conj_acid, 0.9);
                is_ionic_salt = true;
            }
        }
        // Free azide N3- / HN3 only
        if a.atomic_num == 7
            && ((a.formal_charge == -1
                && nbs.iter().any(|(to, _)| amap.get(to).map(|x| x.atomic_num == 7).unwrap_or(false)))
                || nbs
                    .iter()
                    .filter(|(to, ord)| *ord >= 2 && amap.get(to).map(|x| x.atomic_num == 7).unwrap_or(false))
                    .count()
                    == 2)
        {
            let mut comp: HashSet<u32> = HashSet::new();
            let mut q = VecDeque::new();
            comp.insert(a.id);
            q.push_back(a.id);
            let mut only_nh = true;
            let mut n_cnt = 1usize;
            while let Some(cur) = q.pop_front() {
                if !only_nh {
                    break;
                }
                if let Some(c_nbs) = adj.get(&cur) {
                    for &(to, _) in c_nbs {
                        if comp.contains(&to) {
                            continue;
                        }
                        let nb_z = amap.get(&to).map(|x| x.atomic_num).unwrap_or(0);
                        if nb_z == 7 {
                            comp.insert(to);
                            n_cnt += 1;
                            q.push_back(to);
                        } else if nb_z == 1 {
                            comp.insert(to);
                        } else {
                            only_nh = false;
                            break;
                        }
                    }
                }
            }
            if only_nh && n_cnt == 3 {
                is_sn2_nucleophile = true;
                is_ionic_salt = true;
                is_azide = true;
                max_opt(&mut pka_conj_acid, 4.65);
            }
        }

        // 4e. Carbonyl / acyl halide / anhydride / carbonate / SN2 alkyl halide
        if a.atomic_num == 6 {
            if let Some(&(dbl_o_id, _)) = nbs
                .iter()
                .find(|(to, ord)| *ord == 2 && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false))
            {
                let other_heavy: Vec<(u32, u8)> = heavy_nbs.iter().copied().filter(|(to, _)| *to != dbl_o_id).collect();
                let o_single: Vec<u32> = other_heavy
                    .iter()
                    .filter_map(|(to, ord)| {
                        if *ord == 1 && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false) {
                            Some(*to)
                        } else {
                            None
                        }
                    })
                    .collect();
                let neg_o = o_single.iter().filter(|id| amap.get(id).map(|x| x.formal_charge < 0).unwrap_or(false)).count();
                let oh_nb = o_single
                    .iter()
                    .filter(|id| amap.get(id).map(|x| x.formal_charge == 0).unwrap_or(false) && has_h_on(**id))
                    .count();
                let is_peroxy = o_single.iter().any(|&oid| {
                    adj.get(&oid)
                        .map(|os| {
                            os.iter().any(|(to, _)| {
                                *to != a.id
                                    && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false)
                                    && has_h_on(*to)
                            })
                        })
                        .unwrap_or(false)
                });
                let is_anhyd = o_single.iter().any(|&oid| {
                    adj.get(&oid)
                        .map(|os| {
                            os.iter().any(|(to, _)| {
                                *to != a.id
                                    && amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false)
                                    && adj
                                        .get(to)
                                        .map(|cs| {
                                            cs.iter().any(|(cto, cord)| {
                                                *cord == 2 && amap.get(cto).map(|x| x.atomic_num == 8).unwrap_or(false)
                                            })
                                        })
                                        .unwrap_or(false)
                            })
                        })
                        .unwrap_or(false)
                });
                if neg_o == 2 && other_heavy.len() == 2 {
                    anions.push("CO3^2-".to_string());
                    max_opt(&mut pka_conj_acid, 10.3);
                    is_ionic_salt = true;
                } else if neg_o == 1 && oh_nb == 1 && other_heavy.len() == 2 {
                    max_opt(&mut pka_conj_acid, 6.35);
                    min_opt(&mut pka_acid, 10.3);
                    is_ionic_salt = true;
                } else if neg_o == 1 && o_single.len() == 1 && other_heavy.len() <= 2 {
                    max_opt(&mut pka_conj_acid, 4.76);
                    is_ionic_salt = true;
                } else if is_peroxy {
                    is_peroxyacid = true;
                    max_opt(&mut oxidant_e0_v, 1.5);
                    min_opt(&mut pka_acid, 7.6);
                    contains_protic_or_water = true;
                } else if other_heavy
                    .iter()
                    .any(|(to, _)| amap.get(to).map(|x| matches!(x.atomic_num, 17 | 35)).unwrap_or(false))
                {
                    is_acyl_halide = true;
                    water_sensitive_halide = true;
                } else if is_anhyd {
                    is_anhydride = true;
                } else if other_heavy
                    .iter()
                    .all(|(to, _)| amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false))
                {
                    has_aldehyde_or_ketone = true;
                }
            } else if !aromatic_ids.contains(&a.id) && nbs.iter().all(|(_, ord)| *ord == 1) {
                let hal_nbs: Vec<u32> = heavy_nbs
                    .iter()
                    .filter_map(|(to, _)| {
                        amap.get(to)
                            .filter(|x| matches!(x.atomic_num, 17 | 35 | 53))
                            .map(|x| x.id)
                    })
                    .collect();
                let c_nbs: Vec<u32> = heavy_nbs
                    .iter()
                    .filter_map(|(to, _)| amap.get(to).filter(|x| x.atomic_num == 6).map(|x| x.id))
                    .collect();
                let has_alpha_poly_f = c_nbs.iter().any(|&cid| {
                    adj.get(&cid)
                        .map(|cs| {
                            cs.iter()
                                .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num == 9).unwrap_or(false))
                                .count()
                                >= 2
                        })
                        .unwrap_or(false)
                });
                if hal_nbs.len() == 1
                    && c_nbs.len() <= 2
                    && heavy_nbs.len() == hal_nbs.len() + c_nbs.len()
                    && !has_alpha_poly_f
                {
                    has_sn2_alkyl_halide = true;
                    sn2_leaving_halogen_z = amap.get(&hal_nbs[0]).map(|x| x.atomic_num);
                }
            }
        }

        // 4f. Oxygen functional groups
        if a.atomic_num == 8 && a.formal_charge == 0 && has_h {
            contains_protic_or_water = true;
            if let Some(&(cid, _)) = nbs
                .iter()
                .find(|(to, _)| amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false))
            {
                let c_adj = adj.get(&cid).map(Vec::as_slice).unwrap_or(&[]);
                let is_cooh = c_adj.iter().any(|(to, ord)| {
                    *ord >= 2 && *to != a.id && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false)
                });
                if is_cooh {
                    let alpha_c = c_adj
                        .iter()
                        .find(|(to, _)| amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false))
                        .map(|(to, _)| *to);
                    let pka = match alpha_c {
                        None => 3.75,
                        Some(ac) => {
                            let hal_cnt = adj
                                .get(&ac)
                                .map(|xs| {
                                    xs.iter()
                                        .filter(|(to, _)| amap.get(to).map(|x| matches!(x.atomic_num, 9 | 17)).unwrap_or(false))
                                        .count()
                                })
                                .unwrap_or(0);
                            if hal_cnt >= 3 { 0.23 } else if hal_cnt == 2 { 1.25 } else if hal_cnt == 1 { 2.86 } else { 4.76 }
                        }
                    };
                    min_opt(&mut pka_acid, pka);
                } else if aromatic_ids.contains(&cid) {
                    min_opt(&mut pka_acid, 10.0);
                    is_acyl_nucleophile = true;
                    upgrade_acyl_nu(&mut acyl_nucleophile_strength, "phenol_aniline");
                } else {
                    min_opt(&mut pka_acid, 15.5);
                    is_acyl_nucleophile = true;
                    has_alcohol_oh = true;
                    upgrade_acyl_nu(&mut acyl_nucleophile_strength, "alcohol");
                }
            }
        }
        if a.atomic_num == 8
            && !has_h
            && nbs.iter().filter(|(to, _)| amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false)).count() == 2
            && !has_unsat
        {
            is_ether_solvent = true;
            let in_ring = g.bonds.len() >= g.atoms.len();
            max_opt(&mut pka_conj_acid, if in_ring { -2.1 } else { -3.5 });
        }

        // 4g. Thiols
        if a.atomic_num == 16
            && a.formal_charge == 0
            && has_h
            && heavy_nbs.iter().any(|(to, _)| amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false))
        {
            contains_protic_or_water = true;
            min_opt(&mut pka_acid, 10.0);
            is_acyl_nucleophile = true;
            upgrade_acyl_nu(&mut acyl_nucleophile_strength, "alcohol");
        }

        // 4h. Nitrogen functional groups
        if a.atomic_num == 7 && a.formal_charge == 0 {
            let is_amide = heavy_nbs.iter().any(|(to, _)| {
                let Some(c) = amap.get(to) else { return false; };
                c.atomic_num == 6
                    && adj
                        .get(&c.id)
                        .map(|cs| {
                            cs.iter().any(|(cto, cord)| {
                                *cord == 2 && amap.get(cto).map(|x| matches!(x.atomic_num, 8 | 16)).unwrap_or(false)
                            })
                        })
                        .unwrap_or(false)
            });
            let is_sulfon_or_phosphor = heavy_nbs.iter().any(|(to, _)| {
                let Some(nb) = amap.get(to) else { return false; };
                if nb.atomic_num == 16 {
                    adj.get(&nb.id)
                        .map(|se| {
                            se.iter()
                                .filter(|(sto, sord)| *sord == 2 && amap.get(sto).map(|x| x.atomic_num == 8).unwrap_or(false))
                                .count()
                                >= 2
                        })
                        .unwrap_or(false)
                } else if nb.atomic_num == 15 {
                    adj.get(&nb.id)
                        .map(|pe| {
                            pe.iter().any(|(pto, pord)| *pord == 2 && amap.get(pto).map(|x| x.atomic_num == 8).unwrap_or(false))
                        })
                        .unwrap_or(false)
                } else {
                    false
                }
            });
            if is_amide || is_sulfon_or_phosphor {
                max_opt(&mut pka_conj_acid, if is_sulfon_or_phosphor { -6.0 } else { -0.5 });
            }
            if aromatic_ids.contains(&a.id) && !has_h && heavy_nbs.len() == 2 {
                fn find_arom_ring(
                    target: u32,
                    curr: u32,
                    path: &mut Vec<u32>,
                    adj: &HashMap<u32, Vec<(u32, u8)>>,
                    arom: &HashSet<u32>,
                ) -> Option<Vec<u32>> {
                    let nbs = adj.get(&curr)?;
                    for &(to, _) in nbs {
                        if to == target && (path.len() == 5 || path.len() == 6) {
                            return Some(path.clone());
                        }
                        if path.len() < 6 && !path.contains(&to) && arom.contains(&to) {
                            path.push(to);
                            if let Some(found) = find_arom_ring(target, to, path, adj, arom) {
                                return Some(found);
                            }
                            path.pop();
                        }
                    }
                    None
                }
                let mut path = vec![a.id];
                let ring_path = find_arom_ring(a.id, a.id, &mut path, &adj, &aromatic_ids);
                let mut arom_pka_h = 5.2;
                let mut can_cat = true;
                if let Some(rp) = ring_path {
                    let ring_ns: Vec<u32> = rp
                        .iter()
                        .copied()
                        .filter(|id| amap.get(id).map(|x| x.atomic_num == 7).unwrap_or(false))
                        .collect();
                    let ring_os = rp
                        .iter()
                        .filter(|id| amap.get(id).map(|x| matches!(x.atomic_num, 8 | 16)).unwrap_or(false))
                        .count();
                    let has_ortho_ewg = heavy_nbs.iter().any(|(to, _)| {
                        adj.get(to)
                            .map(|xs| {
                                xs.iter().any(|(nto, _)| {
                                    *nto != a.id
                                        && !rp.contains(nto)
                                        && amap.get(nto).map(|x| matches!(x.atomic_num, 7 | 8 | 9 | 17 | 35)).unwrap_or(false)
                                })
                            })
                            .unwrap_or(false)
                    });
                    if rp.len() == 6 && ring_ns.len() >= 2 {
                        arom_pka_h = 1.3;
                        can_cat = false;
                    } else if rp.len() == 5 && ring_os >= 1 {
                        arom_pka_h = 1.5;
                        can_cat = false;
                    } else if rp.len() == 5 && ring_ns.len() == 2 && ring_ns.iter().any(|&id| id != a.id && has_h_on(id)) {
                        arom_pka_h = 6.95;
                    } else if has_ortho_ewg {
                        arom_pka_h = 1.2;
                        can_cat = false;
                    }
                }
                max_opt(&mut pka_conj_acid, arom_pka_h);
                if can_cat {
                    is_acylation_catalyst = true;
                }
            } else if !aromatic_ids.contains(&a.id) && !is_amide && !is_sulfon_or_phosphor {
                if let Some(&(dbl_c, _)) = nbs
                    .iter()
                    .find(|(to, ord)| *ord == 2 && amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false))
                {
                    let is_oxime = heavy_nbs.iter().any(|(to, _)| amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false));
                    let is_hydrazone = heavy_nbs.iter().any(|(to, _)| amap.get(to).map(|x| x.atomic_num == 7).unwrap_or(false));
                    if is_oxime {
                        max_opt(&mut pka_conj_acid, 1.0);
                    } else if is_hydrazone {
                        max_opt(&mut pka_conj_acid, 2.5);
                    } else {
                        let has_second_n = adj
                            .get(&dbl_c)
                            .map(|cs| cs.iter().any(|(to, _)| *to != a.id && amap.get(to).map(|x| x.atomic_num == 7).unwrap_or(false)))
                            .unwrap_or(false);
                        max_opt(&mut pka_conj_acid, if has_second_n { 13.5 } else { 7.0 });
                    }
                } else if !nbs.iter().any(|(_, ord)| *ord >= 2) {
                    if let Some(&(o_id, _)) = heavy_nbs
                        .iter()
                        .find(|(to, _)| amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false))
                    {
                        let is_o_acyl_or_sulf = adj
                            .get(&o_id)
                            .map(|os| {
                                os.iter().any(|(to, _)| {
                                    *to != a.id
                                        && amap.get(to).map(|x| matches!(x.atomic_num, 6 | 15 | 16)).unwrap_or(false)
                                        && adj
                                            .get(to)
                                            .map(|xs| {
                                                xs.iter().any(|(xto, xord)| {
                                                    *xord >= 2 && amap.get(xto).map(|x| x.atomic_num == 8).unwrap_or(false)
                                                })
                                            })
                                            .unwrap_or(false)
                                })
                            })
                            .unwrap_or(false);
                        max_opt(&mut pka_conj_acid, if is_o_acyl_or_sulf { 1.0 } else { 5.5 });
                    } else {
                        let att_arom = heavy_nbs.iter().any(|(to, _)| aromatic_ids.contains(to));
                        max_opt(&mut pka_conj_acid, if att_arom { 4.6 } else { 10.5 });
                        if has_h {
                            is_acyl_nucleophile = true;
                            upgrade_acyl_nu(&mut acyl_nucleophile_strength, if att_arom { "phenol_aniline" } else { "strong" });
                            if heavy_nbs.len() == 1 && !att_arom {
                                is_carbonyl_nucleophile = true;
                            }
                        }
                        if !att_arom {
                            is_sn2_nucleophile = true;
                        }
                    }
                }
            }
        }

        if a.formal_charge.abs() >= 1 && matches!(a.atomic_num, 3 | 11 | 19 | 20 | 47 | 56 | 82) {
            is_ionic_salt = true;
        }
    }

    // 4i. Conjugated dienes, enone dienophiles, soft conjugate nucleophiles, cyclopentadiene
    for b in &g.bonds {
        if b.order != 1 {
            continue;
        }
        let (Some(a1), Some(a2)) = (amap.get(&b.from), amap.get(&b.to)) else { continue; };
        if a1.atomic_num == 6 && a2.atomic_num == 6 && !aromatic_ids.contains(&a1.id) && !aromatic_ids.contains(&a2.id) {
            let a1_dbl = adj
                .get(&a1.id)
                .map(|xs| xs.iter().any(|(to, ord)| *ord == 2 && amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false) && !aromatic_ids.contains(to)))
                .unwrap_or(false);
            let a2_dbl = adj
                .get(&a2.id)
                .map(|xs| xs.iter().any(|(to, ord)| *ord == 2 && amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false) && !aromatic_ids.contains(to)))
                .unwrap_or(false);
            if a1_dbl && a2_dbl {
                has_conjugated_diene = true;
            }
            let a1_ewg = adj
                .get(&a1.id)
                .map(|xs| {
                    xs.iter().any(|(to, ord)| {
                        let z = amap.get(to).map(|x| x.atomic_num).unwrap_or(0);
                        (*ord == 2 && z == 8) || (*ord == 3 && z == 7)
                    })
                })
                .unwrap_or(false);
            let a2_ewg = adj
                .get(&a2.id)
                .map(|xs| {
                    xs.iter().any(|(to, ord)| {
                        let z = amap.get(to).map(|x| x.atomic_num).unwrap_or(0);
                        (*ord == 2 && z == 8) || (*ord == 3 && z == 7)
                    })
                })
                .unwrap_or(false);
            if (a1_dbl && a2_ewg) || (a2_dbl && a1_ewg) {
                has_enone_dienophile = true;
            }
        }
    }
    if formula == "C5H6" && has_conjugated_diene {
        min_opt(&mut pka_acid, 16.0);
    }
    if g.atoms.iter().any(|a| {
        (a.atomic_num == 16 && (a.formal_charge < 0 || has_h_on(a.id)))
            || (a.atomic_num == 6
                && a.formal_charge == -1
                && adj
                    .get(&a.id)
                    .map(|xs| xs.iter().any(|(to, ord)| *ord == 3 && amap.get(to).map(|x| x.atomic_num == 7).unwrap_or(false)))
                    .unwrap_or(false))
    }) {
        is_soft_conjugate_nucleophile = true;
    }

    // 5. Reactive donor & acceptor sites
    let mut donor_sites: Vec<ReactiveSiteCore> = Vec::new();
    let mut acceptor_sites: Vec<ReactiveSiteCore> = Vec::new();

    for a in &g.atoms {
        let nbs = adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
        let heavy_nbs: Vec<(u32, u8)> = nbs
            .iter()
            .copied()
            .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num != 1).unwrap_or(false))
            .collect();
        let bond_order_sum: f64 = nbs.iter().map(|(_, o)| *o as f64).sum::<f64>() + a.implicit_h as f64;
        let en = pauling_en(a.atomic_num);
        let delta_pol: f64 = nbs
            .iter()
            .filter_map(|(to, o)| amap.get(to).map(|nb| (pauling_en(nb.atomic_num) - en) * (*o as f64)))
            .sum();

        let has_lp = (a.atomic_num == 7 && bond_order_sum <= 3.0)
            || (a.atomic_num == 8 && bond_order_sum <= 2.0)
            || (a.atomic_num == 15 && bond_order_sum <= 3.0)
            || (a.atomic_num == 16
                && bond_order_sum <= 4.0
                && heavy_nbs.iter().filter(|(to, _)| amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false)).count() <= 1);
        let is_sulfoxide_o = a.atomic_num == 8
            && heavy_nbs.iter().any(|(to, _)| {
                let Some(s) = amap.get(to) else { return false; };
                if s.atomic_num != 16 {
                    return false;
                }
                adj.get(&s.id)
                    .map(|sn| {
                        sn.iter()
                            .filter(|(sto, _)| amap.get(sto).map(|x| x.atomic_num == 8).unwrap_or(false))
                            .count()
                            == 1
                    })
                    .unwrap_or(false)
            });

        if a.formal_charge < 0 {
            donor_sites.push(ReactiveSiteCore {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "anionic_donor".to_string(),
                score: 0.95,
                rationale: "负电荷亲核中心".to_string(),
                display_label: None,
            });
        } else if matches!(a.atomic_num, 7 | 8 | 15 | 16) && a.formal_charge == 0 && has_lp {
            let score = if is_sulfoxide_o {
                0.88
            } else if a.atomic_num == 15 {
                0.85
            } else if a.atomic_num == 7 {
                0.82
            } else if a.atomic_num == 16 {
                0.72
            } else {
                0.68
            };
            donor_sites.push(ReactiveSiteCore {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "lone_pair_donor".to_string(),
                score,
                rationale: if is_sulfoxide_o { "亚砜氧孤对电子碱中心" } else { "孤对电子亲核中心" }.to_string(),
                display_label: None,
            });
        } else if a.atomic_num == 6
            && nbs.iter().any(|(to, ord)| *ord >= 2 && amap.get(to).map(|x| x.atomic_num == 6).unwrap_or(false))
        {
            let mut pi_score: f64 = 0.60;
            let mut pi_rationale: &'static str = "π 键富电子碳中心";
            let has_avail_h = a.implicit_h > 0
                || nbs.iter().any(|(to, _)| amap.get(to).map(|x| x.atomic_num == 1).unwrap_or(false));
            if has_avail_h {
                // Find a 6-membered carbon aromatic ring containing `a.id`
                let mut stack: Vec<(u32, Vec<u32>)> = vec![(a.id, vec![a.id])];
                let mut found_ring6: Option<Vec<u32>> = None;
                while let Some((cur, path)) = stack.pop() {
                    if path.len() == 6 {
                        if adj
                            .get(&cur)
                            .map(|xs| xs.iter().any(|(to, _)| *to == a.id))
                            .unwrap_or(false)
                        {
                            // Verify alternating/aromatic ring (sum of ring bond orders >= 9)
                            let mut ord_sum = 0u32;
                            for idx in 0..6 {
                                let u = path[idx];
                                let v = path[(idx + 1) % 6];
                                if let Some((_, o)) = adj
                                    .get(&u)
                                    .and_then(|xs| xs.iter().find(|(to, _)| *to == v))
                                {
                                    ord_sum += *o as u32;
                                }
                            }
                            if ord_sum >= 9 {
                                found_ring6 = Some(path);
                                break;
                            }
                        }
                        continue;
                    }
                    if let Some(xs) = adj.get(&cur) {
                        for &(to, _) in xs {
                            if path.contains(&to) {
                                continue;
                            }
                            if amap.get(&to).map(|x| x.atomic_num == 6).unwrap_or(false) {
                                let mut next_p = path.clone();
                                next_p.push(to);
                                stack.push((to, next_p));
                            }
                        }
                    }
                }
                if let Some(ring6) = found_ring6 {
                    let ring_set: HashSet<u32> = ring6.iter().copied().collect();
                    let mut edg_boost: f64 = 0.0;
                    let mut ewg_penalty: f64 = 0.0;
                    let mut pos_tag = "";
                    for (i, &rc_id) in ring6.iter().enumerate() {
                        if i == 0 {
                            continue;
                        }
                        let dist = i.min(6 - i);
                        let Some(rc_nbs) = adj.get(&rc_id) else { continue; };
                        for &(nb_id, _) in rc_nbs {
                            if ring_set.contains(&nb_id) {
                                continue;
                            }
                            let Some(nb) = amap.get(&nb_id) else { continue; };
                            if nb.atomic_num == 1 {
                                continue;
                            }
                            let nb_edges = adj.get(&nb.id).map(Vec::as_slice).unwrap_or(&[]);
                            let has_dbl_hetero = nb_edges.iter().any(|(to, o)| {
                                *to != rc_id
                                    && *o >= 2
                                    && amap
                                        .get(to)
                                        .map(|x| matches!(x.atomic_num, 7 | 8))
                                        .unwrap_or(false)
                            });
                            let has_triple = nb_edges.iter().any(|(_, o)| *o == 3);
                            let is_edg = (nb.atomic_num == 6 && !has_dbl_hetero && !has_triple)
                                || (matches!(nb.atomic_num, 7 | 8)
                                    && !has_dbl_hetero
                                    && nb.formal_charge <= 0);
                            let is_ewg = has_dbl_hetero
                                || nb.atomic_num == 16
                                || (nb.atomic_num == 7 && nb.formal_charge > 0);
                            if is_edg {
                                if dist == 3 {
                                    edg_boost = edg_boost.max(0.16);
                                    pos_tag = "对位";
                                } else if dist == 1 {
                                    edg_boost = edg_boost.max(0.11);
                                    if pos_tag != "对位" {
                                        pos_tag = "邻位";
                                    }
                                } else if dist == 2 {
                                    edg_boost = edg_boost.min(-0.08);
                                    if pos_tag.is_empty() {
                                        pos_tag = "间位";
                                    }
                                }
                            } else if is_ewg && (dist == 1 || dist == 3) {
                                ewg_penalty = ewg_penalty.max(0.12);
                            }
                        }
                    }
                    if edg_boost != 0.0 || ewg_penalty != 0.0 {
                        pi_score = (pi_score + edg_boost - ewg_penalty).clamp(0.35, 0.88);
                        pi_rationale = match pos_tag {
                            "对位" => "给电子基活化对位 π 富电子碳中心",
                            "邻位" => "给电子基活化邻位 π 富电子碳中心",
                            "间位" => "芳环间位 π 碳中心（未受共振活化）",
                            _ => "π 键富电子碳中心",
                        };
                    }
                }
            }
            donor_sites.push(ReactiveSiteCore {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "pi_donor".to_string(),
                score: pi_score,
                rationale: pi_rationale.to_string(),
                display_label: None,
            });
        }

        // Local acidic proton score
        let is_cat_donor = a.formal_charge > 0 && matches!(a.atomic_num, 7 | 8 | 15 | 16) && has_h_on(a.id);
        let is_oxo_oh = a.atomic_num == 8
            && a.formal_charge == 0
            && has_h_on(a.id)
            && heavy_nbs.iter().any(|(to, _)| {
                let Some(nb) = amap.get(to) else { return false; };
                matches!(nb.atomic_num, 6 | 7 | 15 | 16 | 17 | 35 | 53)
                    && adj
                        .get(&nb.id)
                        .map(|ne| {
                            ne.iter().any(|(nto, nord)| {
                                *nto != a.id && *nord >= 2 && amap.get(nto).map(|x| x.atomic_num == 8).unwrap_or(false)
                            })
                        })
                        .unwrap_or(false)
            });
        let is_inorg_hx = matches!(a.atomic_num, 9 | 17 | 35 | 53)
            && a.formal_charge == 0
            && heavy_nbs.is_empty()
            && has_h_on(a.id);
        let is_phenolic_oh = a.atomic_num == 8
            && a.formal_charge == 0
            && has_h_on(a.id)
            && heavy_nbs.iter().any(|(to, _)| {
                let Some(nb) = amap.get(to) else { return false; };
                nb.atomic_num == 6
                    && (aromatic_ids.contains(&nb.id)
                        || adj
                            .get(&nb.id)
                            .map(|ne| {
                                ne.iter().any(|(nto, nord)| *nord >= 2 && amap.get(nto).map(|x| x.atomic_num == 6).unwrap_or(false))
                            })
                            .unwrap_or(false))
            });
        let is_thiol_sh = a.atomic_num == 16 && a.formal_charge == 0 && has_h_on(a.id);
        let is_acidic_nh = a.atomic_num == 7
            && a.formal_charge == 0
            && has_h_on(a.id)
            && heavy_nbs.iter().any(|(to, _)| {
                let Some(nb) = amap.get(to) else { return false; };
                if nb.atomic_num == 7 && heavy_nbs.len() == 1 {
                    return true;
                }
                adj.get(&nb.id)
                    .map(|ne| {
                        (nb.atomic_num == 6 && ne.iter().any(|(nto, nord)| *nord >= 2 && amap.get(nto).map(|x| matches!(x.atomic_num, 8 | 16)).unwrap_or(false)))
                            || (nb.atomic_num == 16 && ne.iter().any(|(nto, nord)| *nord >= 2 && amap.get(nto).map(|x| x.atomic_num == 8).unwrap_or(false)))
                    })
                    .unwrap_or(false)
            });
        let is_plain_oh = a.atomic_num == 8 && a.formal_charge == 0 && has_h_on(a.id);

        let local_proton_score = if is_inorg_hx {
            0.97
        } else if is_oxo_oh {
            if pka_acid.map(|p| p <= 0.0).unwrap_or(false) { 0.98 } else { 0.95 }
        } else if is_cat_donor {
            0.93
        } else if is_phenolic_oh {
            0.86
        } else if is_thiol_sh {
            0.84
        } else if is_acidic_nh {
            0.80
        } else if is_plain_oh && pka_acid.map(|p| p <= 11.0).unwrap_or(false) {
            0.72
        } else if a.atomic_num == 7 && aromatic_ids.contains(&a.id) && has_h_on(a.id) && pka_acid.map(|p| p <= 6.0).unwrap_or(false) {
            0.76
        } else {
            0.0
        };

        if local_proton_score > 0.0 {
            let explicit_hs: Vec<u32> = nbs
                .iter()
                .filter_map(|(to, _)| amap.get(to).filter(|x| x.atomic_num == 1).map(|x| x.id))
                .collect();
            let rationale = if is_cat_donor {
                "正电荷共轭酸质子（σ* X–H 质子转移受体）"
            } else {
                "酸性活性质子（质子转移受体）"
            };
            if !explicit_hs.is_empty() {
                for hid in explicit_hs {
                    acceptor_sites.push(ReactiveSiteCore {
                        atom_id: hid,
                        atomic_num: 1,
                        role: "acidic_proton".to_string(),
                        score: local_proton_score,
                        rationale: rationale.to_string(),
                        display_label: None,
                    });
                }
            } else if a.implicit_h > 0 {
                let sym = element_by_num(a.atomic_num).symbol;
                acceptor_sites.push(ReactiveSiteCore {
                    atom_id: a.id,
                    atomic_num: 1,
                    role: "acidic_proton".to_string(),
                    score: local_proton_score,
                    rationale: rationale.to_string(),
                    display_label: Some(format!("H(酸性{sym}#{}-H)", a.id)),
                });
            }
        }

        // Electrophilic acceptor sites
        let own_en = pauling_en(a.atomic_num);
        let has_pushable_pi = !aromatic_ids.contains(&a.id)
            && nbs.iter().any(|(to, ord)| {
                *ord >= 2
                    && amap
                        .get(to)
                        .map(|p| pauling_en(p.atomic_num) >= own_en - 0.05)
                        .unwrap_or(false)
            });
        let is_2nd_period = (5..=9).contains(&a.atomic_num);
        let has_open_orb = !is_2nd_period || bond_order_sum <= 3.05 || has_pushable_pi;
        let elem = element_by_num(a.atomic_num);
        let is_shielded_oxo = matches!(a.atomic_num, 15 | 16)
            && heavy_nbs.iter().filter(|(to, _)| amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false)).count() >= 4;

        if elem.is_transition_metal {
            let ox_hal_bo: u8 = heavy_nbs
                .iter()
                .filter_map(|(to, ord)| {
                    amap.get(to)
                        .filter(|x| matches!(x.atomic_num, 8 | 9 | 17 | 35 | 53))
                        .map(|_| *ord)
                })
                .sum();
            if ox_hal_bo >= 3 || a.formal_charge >= 2 {
                let s = (0.70 + ox_hal_bo as f64 * 0.04 + (a.formal_charge.max(0) as f64) * 0.05).min(0.95);
                acceptor_sites.push(ReactiveSiteCore {
                    atom_id: a.id,
                    atomic_num: a.atomic_num,
                    role: "polarized_electrophile".to_string(),
                    score: s,
                    rationale: "高价过渡金属空 d 轨道 / M=O π* 亲电氧化中心".to_string(),
                    display_label: None,
                });
            }
        } else if a.formal_charge > 0 && matches!(a.atomic_num, 6 | 7 | 15 | 16) && has_open_orb {
            acceptor_sites.push(ReactiveSiteCore {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "cationic_acceptor".to_string(),
                score: 0.95,
                rationale: "正电荷亲电中心（含空轨道/可极化 π*）".to_string(),
                display_label: None,
            });
        } else if is_peroxyacid
            && a.atomic_num == 8
            && a.formal_charge == 0
            && has_h_on(a.id)
            && heavy_nbs.len() == 1
            && amap.get(&heavy_nbs[0].0).map(|x| x.atomic_num == 8).unwrap_or(false)
        {
            acceptor_sites.push(ReactiveSiteCore {
                atom_id: a.id,
                atomic_num: 8,
                role: "peroxy_electrophile".to_string(),
                score: 0.94,
                rationale: "过氧酸末端亲电氧（弱 O–O σ* 反键轨道氧转移中心）".to_string(),
                display_label: None,
            });
        } else if !is_shielded_oxo && delta_pol > 0.65 && matches!(a.atomic_num, 6 | 15 | 16) {
            acceptor_sites.push(ReactiveSiteCore {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "polarized_electrophile".to_string(),
                score: (0.60 + delta_pol * 0.15).min(0.92),
                rationale: "高极化缺电子中心".to_string(),
                display_label: None,
            });
        } else if matches!(formula.as_str(), "H2O4S" | "H2SO4") && a.atomic_num == 16 && is_shielded_oxo {
            acceptor_sites.push(ReactiveSiteCore {
                atom_id: a.id,
                atomic_num: 16,
                role: "polarized_electrophile".to_string(),
                score: 0.56,
                rationale: "浓硫酸亲电磺酰硫中心（经脱水/质子化生成 HSO₃⁺ / SO₃）".to_string(),
                display_label: None,
            });
        }
    }

    if is_polarizable_halogen_electrophile
        || (g.atoms.len() == 2 && g.atoms.iter().all(|at| matches!(at.atomic_num, 17 | 35 | 53)))
    {
        is_polarizable_halogen_electrophile = true;
        if let Some(target_hal) = g.atoms.iter().max_by_key(|a| a.atomic_num) {
            if !acceptor_sites.iter().any(|s| s.atom_id == target_hal.id && s.role == "sigma_star_electrophile") {
                acceptor_sites.push(ReactiveSiteCore {
                    atom_id: target_hal.id,
                    atomic_num: target_hal.atomic_num,
                    role: "sigma_star_electrophile".to_string(),
                    score: 0.78,
                    rationale: "可极化卤素低能 σ* 反键轨道亲电中心（受 N₃⁻ / CN⁻ / SCN⁻ 等拟卤素亲核进攻）".to_string(),
                    display_label: None,
                });
            }
        }
    }

    let final_is_azide = is_azide || matches!(formula.as_str(), "N3Na" | "KN3" | "LiN3" | "HN3");
    let final_is_cyanide_or_sulfide =
        is_cyanide_or_sulfide || matches!(formula.as_str(), "CNaN" | "CKN" | "CHN" | "H2S" | "Na2S");
    let is_pseudohalide_nucleophile = final_is_azide
        || anions.iter().any(|a| a == "SCN-" || a == "CN-")
        || matches!(formula.as_str(), "CNaN" | "CKN");

    // General main-group Lewis acid center
    for a in &g.atoms {
        if !matches!(a.atomic_num, 5 | 13 | 14 | 15 | 16 | 31 | 33 | 50 | 51) || a.formal_charge > 0 {
            continue;
        }
        let heavy_nbs: Vec<(u32, u8)> = adj
            .get(&a.id)
            .map(|xs| {
                xs.iter()
                    .copied()
                    .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num != 1).unwrap_or(false))
                    .collect()
            })
            .unwrap_or_default();
        if !(3..=5).contains(&heavy_nbs.len()) {
            continue;
        }
        let ewg_cnt = heavy_nbs
            .iter()
            .filter(|(to, _)| amap.get(to).map(|x| matches!(x.atomic_num, 7 | 8 | 9 | 17 | 35 | 53)).unwrap_or(false))
            .count();
        if ewg_cnt < 3 || ewg_cnt < heavy_nbs.len() {
            continue;
        }
        if acceptor_sites.iter().any(|s| s.atom_id == a.id && s.role != "polarized_electrophile") {
            continue;
        }
        acceptor_sites.push(ReactiveSiteCore {
            atom_id: a.id,
            atomic_num: a.atomic_num,
            role: "lewis_acid_center".to_string(),
            score: 0.82 + ((ewg_cnt as f64 - 3.0) * 0.045).min(0.13),
            rationale: format!("缺电子主族路易斯酸中心（{} 个全吸电子配体，具备空轨道/可扩张配位层）", heavy_nbs.len()),
            display_label: None,
        });
        is_lewis_acid = true;
    }

    donor_sites.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    acceptor_sites.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));

    // Stage 0 descriptors — derived from general topology & functional groups (zero formula blacklists)
    let has_any_charge = g.atoms.iter().any(|a| a.formal_charge != 0);
    let has_strained_small_ring = {
        let mut strained = false;
        for b in &g.bonds {
            let (u, v) = (b.from, b.to);
            let nbs_u = adj.get(&u).map(|xs| xs.as_slice()).unwrap_or(&[]);
            let nbs_v = adj.get(&v).map(|xs| xs.as_slice()).unwrap_or(&[]);
            if nbs_u.iter().any(|&(w, _)| w != v && nbs_v.iter().any(|&(z, _)| z == w)) {
                strained = true;
                break;
            }
            for &(w, _) in nbs_u {
                if w == v { continue; }
                let nbs_w = adj.get(&w).map(|xs| xs.as_slice()).unwrap_or(&[]);
                if nbs_w.iter().any(|&(x, _)| x != u && x != v && nbs_v.iter().any(|&(y, _)| y == x)) {
                    strained = true;
                    break;
                }
            }
            if strained { break; }
        }
        strained
    };
    let has_unhindered_mono_halide = g.atoms.iter().any(|a| {
        if a.atomic_num != 6 { return false; }
        let nbs = adj.get(&a.id).map(|xs| xs.as_slice()).unwrap_or(&[]);
        let hal_cnt = nbs.iter().filter(|&&(to, ord)| ord == 1 && amap.get(&to).map(|x| matches!(x.atomic_num, 17 | 35 | 53)).unwrap_or(false)).count();
        let dbl_cnt = nbs.iter().filter(|&&(_, ord)| ord >= 2).count();
        hal_cnt == 1 && dbl_cnt == 0 && !aromatic_ids.contains(&a.id)
    });
    let has_metal_or_metalloid = g.atoms.iter().any(|a| {
        !matches!(a.atomic_num, 1 | 6 | 7 | 8 | 9 | 15 | 16 | 17 | 35 | 53)
    });
    let has_reactive_hetero_multiple_bond = g.bonds.iter().any(|b| {
        if b.order < 2 { return false; }
        let (Some(a1), Some(a2)) = (amap.get(&b.from), amap.get(&b.to)) else { return false; };
        if aromatic_ids.contains(&a1.id) && aromatic_ids.contains(&a2.id) { return false; }
        let is_nitrile = b.order == 3 && ((a1.atomic_num == 6 && a2.atomic_num == 7) || (a1.atomic_num == 7 && a2.atomic_num == 6));
        let is_so = b.order == 2 && ((a1.atomic_num == 16 && a2.atomic_num == 8) || (a1.atomic_num == 8 && a2.atomic_num == 16));
        let is_tert_amide_or_ester_co = b.order == 2 && ((a1.atomic_num == 6 && a2.atomic_num == 8) || (a1.atomic_num == 8 && a2.atomic_num == 6)) && {
            let cid = if a1.atomic_num == 6 { a1.id } else { a2.id };
            adj.get(&cid).map(|xs| xs.iter().any(|&(to, ord)| ord == 1 && amap.get(&to).map(|x| (x.atomic_num == 7 || x.atomic_num == 8) && !has_h_on(x.id)).unwrap_or(false))).unwrap_or(false)
        };
        !(is_nitrile || is_so || is_tert_amide_or_ester_co)
    });
    let is_five_ring_heteroaromatic = aromatic_ids.len() == 5
        && g.atoms.iter().any(|a| aromatic_ids.contains(&a.id) && matches!(a.atomic_num, 7 | 8 | 16));
    if !has_any_charge
        && !is_radical
        && !is_five_ring_heteroaromatic
        && !is_acyl_halide
        && !is_anhydride
        && !water_sensitive_halide
        && !has_aldehyde_or_ketone
        && !has_non_aromatic_alkene
        && !has_strained_small_ring
        && !has_unhindered_mono_halide
        && !has_metal_or_metalloid
        && !has_reactive_hetero_multiple_bond
        && !is_strong_oxidant
        && !is_hydride_donor
        && !is_azide
        && !contains_protic_or_water
        && heavy_atoms >= 3
        && heavy_atoms <= 10
        && carbon_count >= 1
    {
        is_inert_solvent = true;
        is_standard_solvent = true;
    } else if !has_any_charge
        && !is_radical
        && !has_strained_small_ring
        && !has_metal_or_metalloid
        && !has_aldehyde_or_ketone
        && !has_non_aromatic_alkene
        && contains_protic_or_water
        && heavy_atoms >= 1
        && heavy_atoms <= 5
        && g.atoms.iter().all(|a| matches!(a.atomic_num, 1 | 6 | 8))
        && g.bonds.iter().all(|b| b.order == 1)
    {
        is_standard_solvent = true;
    }
    if is_ether_solvent && !contains_protic_or_water && !has_any_charge && !has_strained_small_ring {
        is_inert_solvent = true;
        is_standard_solvent = true;
    }

    for a in &g.atoms {
        if a.atomic_num == 7 && a.formal_charge == 0 && !has_h_on(a.id) {
            let nbs: Vec<(u32, u8)> = adj
                .get(&a.id)
                .map(|xs| {
                    xs.iter()
                        .copied()
                        .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num != 1).unwrap_or(false))
                        .collect()
                })
                .unwrap_or_default();
            if nbs.len() == 3 && nbs.iter().all(|(_, o)| *o == 1) {
                let mut branched_alpha = 0usize;
                let mut two_hop = 0usize;
                for (cid, _) in &nbs {
                    let Some(ac) = amap.get(cid) else { continue; };
                    if ac.atomic_num != 6 {
                        continue;
                    }
                    let children = adj
                        .get(cid)
                        .map(|xs| {
                            xs.iter()
                                .filter(|(to, _)| *to != a.id && amap.get(to).map(|x| x.atomic_num != 1).unwrap_or(false))
                                .count()
                        })
                        .unwrap_or(0);
                    two_hop += 1 + children;
                    if children >= 2 {
                        branched_alpha += 1;
                    }
                }
                if branched_alpha >= 2 || two_hop >= 7 {
                    is_sterically_hindered_base = true;
                    is_sn2_nucleophile = false;
                    is_carbonyl_nucleophile = false;
                }
            }
            if nbs.len() >= 2 && pka_conj_acid.unwrap_or(-99.0) >= 4.0 {
                is_lewis_base = true;
            }
        }
        if a.atomic_num == 6 {
            let dbl_n = adj
                .get(&a.id)
                .map(|xs| {
                    xs.iter()
                        .filter(|(to, o)| *o == 2 && amap.get(to).map(|x| x.atomic_num == 7).unwrap_or(false))
                        .count()
                })
                .unwrap_or(0);
            if dbl_n == 2 {
                is_carbodiimide = true;
            }
        }
        if matches!(a.atomic_num, 5 | 13) && a.formal_charge == 0 {
            let total_coord = adj.get(&a.id).map(Vec::len).unwrap_or(0) + a.implicit_h as usize;
            if total_coord <= 3 {
                is_lewis_acid = true;
            }
        }
    }

    let has_ox_atom = g.atoms.iter().any(|a| matches!(a.atomic_num, 7 | 8 | 9 | 17 | 35 | 53));
    if is_radical && has_ox_atom {
        max_opt(&mut oxidant_e0_v, 1.07);
        is_strong_oxidant = true;
    }
    let has_peroxide = g.bonds.iter().any(|b| {
        b.order == 1
            && amap.get(&b.from).map(|x| x.atomic_num == 8).unwrap_or(false)
            && amap.get(&b.to).map(|x| x.atomic_num == 8).unwrap_or(false)
    });
    if has_peroxide {
        max_opt(&mut oxidant_e0_v, 1.75);
        is_strong_oxidant = true;
    }
    if is_strong_hydride || is_hydride_donor || is_radical || is_strong_oxidant || is_lewis_acid {
        is_lewis_base = false;
    } else if !is_lewis_base && pka_conj_acid.unwrap_or(-99.0) >= 4.5 && !is_ionic_salt && !contains_protic_or_water {
        is_lewis_base = true;
    }

    let quinone_co = g
        .atoms
        .iter()
        .filter(|a| {
            a.atomic_num == 6
                && adj
                    .get(&a.id)
                    .map(|xs| xs.iter().any(|(to, o)| *o == 2 && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false)))
                    .unwrap_or(false)
        })
        .count();
    let has_strong_ewg = g.atoms.iter().any(|a| matches!(a.atomic_num, 9 | 17))
        || g.bonds.iter().any(|b| {
            b.order == 3
                && matches!(
                    (
                        amap.get(&b.from).map(|x| x.atomic_num).unwrap_or(0),
                        amap.get(&b.to).map(|x| x.atomic_num).unwrap_or(0)
                    ),
                    (6, 7) | (7, 6)
                )
        });
    if (oxidant_e0_v.map(|v| v >= 0.9).unwrap_or(false) && !is_dioxygen)
        || (quinone_co >= 2 && has_strong_ewg && has_non_aromatic_alkene)
    {
        is_strong_oxidant = true;
        if oxidant_e0_v.is_none() {
            oxidant_e0_v = Some(0.95);
        }
    }
    if is_anhydride && g.bonds.len() >= g.atoms.len() {
        is_strained_anhydride = true;
    }

    let has_c_c_bond = g.bonds.iter().any(|b| {
        amap.get(&b.from).map(|x| x.atomic_num == 6).unwrap_or(false)
            && amap.get(&b.to).map(|x| x.atomic_num == 6).unwrap_or(false)
    });
    let has_c_h_bond = g.atoms.iter().any(|a| {
        a.atomic_num == 6
            && (a.implicit_h > 0
                || adj.get(&a.id).map(|xs| xs.iter().any(|&(to, _)| amap.get(&to).map(|x| x.atomic_num == 1).unwrap_or(false))).unwrap_or(false))
    });
    let is_simple_hcn = heavy_atoms == 2
        && carbon_count == 1
        && g.bonds.iter().any(|b| b.order == 3);
    let is_organic_substrate = carbon_count > 0
        && (has_c_c_bond || (has_c_h_bond && !is_simple_hcn))
        && !is_standard_solvent;

    SpeciesReactivityProfileCore {
        id: input.id.clone(),
        title: input.title.clone(),
        formula,
        heavy_atoms,
        carbon_count,
        oxidant_e0_v,
        reductant_e0_v,
        pka_acid,
        pka_conj_acid,
        water_sensitive_halide,
        contains_protic_or_water,
        is_water,
        is_strong_hydride,
        is_hydride_donor,
        is_radical,
        is_ether_solvent,
        is_inert_solvent,
        is_standard_solvent,
        is_sterically_hindered_base,
        is_carbodiimide,
        is_lewis_acid,
        is_lewis_base,
        is_strong_oxidant,
        is_strained_anhydride,
        is_flammable_hydrocarbon,
        is_dioxygen,
        is_dihydrogen,
        is_dinitrogen,
        is_ionic_salt,
        is_azide: final_is_azide,
        is_cyanide_or_sulfide: final_is_cyanide_or_sulfide,
        is_polarizable_halogen_electrophile,
        is_pseudohalide_nucleophile,
        is_strong_acid: pka_acid.map(|p| p <= 2.5).unwrap_or(false),
        is_organic_substrate,
        is_acyl_halide,
        is_anhydride,
        is_acyl_nucleophile,
        has_alcohol_oh,
        acyl_nucleophile_strength,
        is_acylation_catalyst: is_acylation_catalyst || pka_acid.map(|p| p <= 0.0).unwrap_or(false),
        has_sn2_alkyl_halide,
        sn2_leaving_halogen_z,
        is_sn2_nucleophile,
        sn2_nu_halogen_z,
        has_non_aromatic_alkene,
        is_alkene_electrophile,
        is_peroxyacid,
        has_aldehyde_or_ketone,
        is_carbonyl_nucleophile,
        is_grignard_reagent,
        cations,
        anions,
        huckel_rings: huckel.rings,
        has_aromatic_ring,
        has_antiaromatic_ring,
        has_conjugated_diene,
        has_enone_dienophile,
        is_soft_conjugate_nucleophile,
        fmo: huckel.fmo,
        donor_sites,
        acceptor_sites,
    }
}

pub fn profile_species_batch_core(nodes: &[ProfilerNodeInput]) -> Vec<SpeciesReactivityProfileCore> {
    nodes.iter().map(profile_species_full_core).collect()
}

pub fn compute_lewis_electrophile_score_core(graph: &ChemGraph, profile: &SpeciesReactivityProfileCore) -> (f64, String) {
    if profile.is_acyl_halide || profile.is_anhydride {
        return (0.92, "强亲电酰卤/酸酐中心".to_string());
    }
    if profile.water_sensitive_halide {
        return (0.90, "强亲氧可水解卤化物".to_string());
    }
    if graph.atoms.len() < 3 {
        return (0.0, String::new());
    }
    let amap: HashMap<u32, &AtomNode> = graph.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for b in &graph.bonds {
        adj.entry(b.from).or_default().push((b.to, b.order));
        adj.entry(b.to).or_default().push((b.from, b.order));
    }
    let mut max_score = 0.0_f64;
    let mut best_reason = String::new();
    let has_any_f = graph.atoms.iter().any(|x| x.atomic_num == 9);
    for (i, a) in graph.atoms.iter().enumerate() {
        if !matches!(a.atomic_num, 5 | 13 | 14 | 15 | 16 | 22 | 26 | 31 | 32 | 33 | 50 | 51 | 83) {
            continue;
        }
        let nbs = adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
        let mut halo_cnt = 0usize;
        let mut oxo_dbl = 0usize;
        let mut bo_sum = 0u32;
        let mut has_c = false;
        for &(to, ord) in nbs {
            bo_sum += ord as u32;
            let Some(nb) = amap.get(&to) else { continue; };
            if matches!(nb.atomic_num, 9 | 17 | 35 | 53) {
                halo_cnt += 1;
            } else if nb.atomic_num == 8 && ord >= 2 {
                oxo_dbl += 1;
            } else if nb.atomic_num == 6 {
                has_c = true;
            }
        }
        if a.atomic_num == 16 && halo_cnt == 6 && oxo_dbl == 0 {
            continue;
        }
        if halo_cnt >= 3 && !has_c {
            let s = (0.72 + halo_cnt as f64 * 0.05 + if bo_sum >= 5 { 0.08 } else { 0.0 }).min(1.0);
            if s > max_score {
                max_score = s;
                best_reason = format!("高价/缺电子路易斯酸中心（配位 {halo_cnt} 个强吸电子卤素）");
            }
        }
        if halo_cnt >= 2 && oxo_dbl >= 1 && 0.92 > max_score {
            max_score = 0.92;
            best_reason = "强亲电氧卤化物中心".to_string();
        }
        if a.atomic_num == 16 && oxo_dbl >= 2 && bo_sum >= 6 {
            let pq = graph.overlays.partial_charges.get(i).copied().unwrap_or(0.0);
            if (pq > 0.35 || has_any_f) && 0.95 > max_score {
                max_score = 0.95;
                best_reason = "强吸电子磺酰/磺酸酐亲电中心".to_string();
            }
        }
    }
    (max_score, best_reason)
}

pub fn build_proton_transfer_products_core(req: &ProtonTransferRequest) -> Option<[ChemGraph; 2]> {
    let mut acid = req.acid_graph.clone();
    let mut base = req.base_graph.clone();

    // Remove one proton from acid
    let explicit_h_id = acid.bonds.iter().find_map(|b| {
        let other = if b.from == req.acid_proton_atom_id {
            Some(b.to)
        } else if b.to == req.acid_proton_atom_id {
            Some(b.from)
        } else {
            None
        }?;
        acid.atoms.iter().find(|a| a.id == other && a.atomic_num == 1).map(|a| a.id)
    });
    let acid_atom_charge_after: i8;
    if let Some(hid) = explicit_h_id {
        acid.bonds.retain(|b| b.from != hid && b.to != hid);
        acid.atoms.retain(|a| a.id != hid);
        let acid_atom = acid.atoms.iter_mut().find(|a| a.id == req.acid_proton_atom_id)?;
        acid_atom.formal_charge = acid_atom.formal_charge.saturating_sub(1);
        acid_atom_charge_after = acid_atom.formal_charge;
    } else {
        let acid_atom = acid.atoms.iter_mut().find(|a| a.id == req.acid_proton_atom_id)?;
        if acid_atom.implicit_h == 0 {
            return None;
        }
        acid_atom.implicit_h -= 1;
        acid_atom.formal_charge = acid_atom.formal_charge.saturating_sub(1);
        acid_atom_charge_after = acid_atom.formal_charge;
    }

    // Add one proton to base
    let base_atom = base.atoms.iter_mut().find(|a| a.id == req.base_acceptor_atom_id)?;
    base_atom.implicit_h = base_atom.implicit_h.saturating_add(1);
    base_atom.formal_charge = base_atom.formal_charge.saturating_add(1);

    refresh_l1_overlays(&mut acid);
    refresh_l1_overlays(&mut base);

    let q_sum = |g: &ChemGraph| g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>();
    if q_sum(&req.acid_graph) + q_sum(&req.base_graph) != q_sum(&acid) + q_sum(&base) {
        return None;
    }

    if req.pair_spectator_cations_with_acid && acid_atom_charge_after < 0 {
        let is_alk = |z: u8| matches!(z, 3 | 4 | 11 | 12 | 19 | 20 | 37 | 38 | 55 | 56);
        let mut moved: Vec<AtomNode> = Vec::new();
        base.atoms.retain(|a| {
            if is_alk(a.atomic_num) && a.formal_charge > 0 {
                moved.push(a.clone());
                false
            } else {
                true
            }
        });
        if !moved.is_empty() {
            let max_x = acid.atoms.iter().map(|a| a.pos_2d[0]).fold(0.0_f64, f64::max);
            let mut next_id = acid.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
            for (i, mut cat) in moved.into_iter().enumerate() {
                cat.id = next_id;
                next_id += 1;
                cat.pos_2d = [max_x + 60.0 + (i as f64) * 30.0, 20.0];
                acid.atoms.push(cat);
            }
            refresh_l1_overlays(&mut acid);
            refresh_l1_overlays(&mut base);
        }
    }
    Some([acid, base])
}

fn wl_symmetry_classes(g: &ChemGraph) -> HashMap<u32, String> {
    let topo = MolTopology::from_graph(g);
    let rinfo = perceive_rings_and_aromaticity(g, &topo);
    let arom_by_id: HashMap<u32, bool> = g
        .atoms
        .iter()
        .enumerate()
        .map(|(i, a)| (a.id, rinfo.atom_is_aromatic.get(i).copied().unwrap_or(false)))
        .collect();
    let mut adj: HashMap<u32, Vec<(u32, u8, bool)>> = HashMap::new();
    for (bi, b) in g.bonds.iter().enumerate() {
        let ar = rinfo.bond_is_aromatic.get(bi).copied().unwrap_or(false) || b.order == 4;
        adj.entry(b.from).or_default().push((b.to, b.order, ar));
        adj.entry(b.to).or_default().push((b.from, b.order, ar));
    }
    let mut labels: HashMap<u32, String> = g
        .atoms
        .iter()
        .map(|a| {
            let deg = adj.get(&a.id).map(Vec::len).unwrap_or(0);
            let ar = if arom_by_id.get(&a.id).copied().unwrap_or(false) { 1 } else { 0 };
            (a.id, format!("{}:{}:{}:{deg}:{ar}", a.atomic_num, a.formal_charge, a.implicit_h))
        })
        .collect();
    for _ in 0..3 {
        let mut next: HashMap<u32, String> = HashMap::new();
        for a in &g.atoms {
            let mut nbs: Vec<String> = adj
                .get(&a.id)
                .map(|xs| {
                    xs.iter()
                        .map(|(to, ord, ar)| {
                            format!("{}:{}", if *ar { "a".to_string() } else { ord.to_string() }, labels.get(to).map(String::as_str).unwrap_or(""))
                        })
                        .collect()
                })
                .unwrap_or_default();
            nbs.sort();
            next.insert(a.id, format!("{}|[{}]", labels.get(&a.id).map(String::as_str).unwrap_or(""), nbs.join(",")));
        }
        labels = next;
    }
    labels
}

fn atom_sym_label(g: &ChemGraph, aid: u32) -> String {
    match g.atoms.iter().find(|a| a.id == aid) {
        Some(a) => format!("{}#{aid}", element_by_num(a.atomic_num).symbol),
        None => format!("#{aid}"),
    }
}

pub fn propose_curved_arrows_core(nodes: &[ProfilerNodeInput], top_k: usize) -> Vec<CurvedArrowSuggestionCore> {
    let profiles: Vec<_> = nodes.iter().map(profile_species_full_core).collect();
    let sym_maps: Vec<_> = nodes.iter().map(|n| wl_symmetry_classes(&n.graph)).collect();

    struct Bucket {
        from_title: String,
        to_title: String,
        from_ids: BTreeSet<u32>,
        to_ids: BTreeSet<u32>,
        from_idx: usize,
        to_idx: usize,
        to_disp: Vec<String>,
        from_rat: String,
        to_rat: String,
        arrow_kind: String,
        score: f64,
        fmo_tag: String,
    }
    let mut buckets: HashMap<String, Bucket> = HashMap::new();

    for i in 0..profiles.len() {
        for j in 0..profiles.len() {
            if i == j {
                continue;
            }
            for d in profiles[i].donor_sites.iter().take(4) {
                for a in profiles[j].acceptor_sites.iter().take(4) {
                    let fmo_d = profiles[i].fmo.as_ref();
                    let fmo_a = profiles[j].fmo.as_ref();
                    let homo_c2 = fmo_d.and_then(|f| f.homo_coeffs_sq.get(&d.atom_id).copied()).unwrap_or(0.0);
                    let lumo_c2 = fmo_a.and_then(|f| f.lumo_coeffs_sq.get(&a.atom_id).copied()).unwrap_or(0.0);
                    let mut fmo_bonus = 0.0_f64;
                    let mut fmo_tag = String::new();
                    if let (Some(fd), Some(fa)) = (fmo_d, fmo_a) {
                        if homo_c2 > 0.05 && lumo_c2 > 0.05 {
                            let gap = (fd.homo_energy_beta - fa.lumo_energy_beta).abs().max(0.35);
                            fmo_bonus = ((homo_c2 * lumo_c2) / gap * 0.45).min(0.18);
                            fmo_tag = format!(" [FMO: HOMO c²={homo_c2:.2} → LUMO c²={lumo_c2:.2}]");
                        }
                    }
                    let is_arom_acyl = d.role == "pi_donor"
                        && profiles[i].has_aromatic_ring
                        && (profiles[j].is_anhydride || profiles[j].is_acyl_halide || profiles[j].has_aldehyde_or_ketone);
                    let pi_pen = if is_arom_acyl { 0.22 } else { 0.0 };
                    let is_arom_h2so4 = d.role == "pi_donor"
                        && profiles[i].has_aromatic_ring
                        && matches!(profiles[j].formula.as_str(), "H2O4S" | "H2SO4");
                    let sear_adj = if is_arom_h2so4 {
                        if a.atomic_num == 16 && a.role == "polarized_electrophile" {
                            0.26
                        } else if a.role == "acidic_proton" {
                            -0.30
                        } else {
                            0.0
                        }
                    } else {
                        0.0
                    };
                    let is_pt = a.role == "acidic_proton" && (d.role == "lone_pair_donor" || d.role == "anionic_donor");
                    let pt_bonus = if is_pt && profiles[j].pka_acid.map(|p| p <= 5.0).unwrap_or(false) { 0.08 } else { 0.0 };
                    let score = ((d.score * 0.50 + a.score * 0.45 + fmo_bonus + pt_bonus + sear_adj - pi_pen) * 1000.0).round() / 1000.0;
                    let score = score.clamp(0.1, 0.99);
                    let arrow_kind = if is_pt {
                        "proton_transfer"
                    } else if d.role == "pi_donor" {
                        "pi_attack"
                    } else {
                        "lone_pair_attack"
                    };
                    let d_sym = sym_maps[i].get(&d.atom_id).map(String::as_str).unwrap_or("?");
                    let a_sym = sym_maps[j].get(&a.atom_id).map(String::as_str).unwrap_or("?");
                    let key = format!("{i}|{d_sym}|{j}|{}:{a_sym}|{arrow_kind}", a.role);
                    if let Some(b) = buckets.get_mut(&key) {
                        b.from_ids.insert(d.atom_id);
                        if b.to_ids.insert(a.atom_id) {
                            if let Some(lbl) = &a.display_label {
                                if !b.to_disp.contains(lbl) {
                                    b.to_disp.push(lbl.clone());
                                }
                            }
                        }
                        if score > b.score {
                            b.score = score;
                            b.fmo_tag = fmo_tag;
                        }
                    } else {
                        let mut from_ids = BTreeSet::new();
                        from_ids.insert(d.atom_id);
                        let mut to_ids = BTreeSet::new();
                        to_ids.insert(a.atom_id);
                        let to_disp = a.display_label.clone().into_iter().collect();
                        buckets.insert(
                            key,
                            Bucket {
                                from_title: profiles[i].title.clone(),
                                to_title: profiles[j].title.clone(),
                                from_ids,
                                to_ids,
                                from_idx: i,
                                to_idx: j,
                                to_disp,
                                from_rat: d.rationale.clone(),
                                to_rat: a.rationale.clone(),
                                arrow_kind: arrow_kind.to_string(),
                                score,
                                fmo_tag,
                            },
                        );
                    }
                }
            }
        }
    }

    let mut out: Vec<CurvedArrowSuggestionCore> = buckets
        .into_values()
        .map(|b| {
            let from_label: String = b
                .from_ids
                .iter()
                .map(|id| atom_sym_label(&nodes[b.from_idx].graph, *id))
                .collect::<Vec<_>>()
                .join("/");
            let to_label = if !b.to_disp.is_empty() {
                b.to_disp.join("/")
            } else {
                b.to_ids
                    .iter()
                    .map(|id| atom_sym_label(&nodes[b.to_idx].graph, *id))
                    .collect::<Vec<_>>()
                    .join("/")
            };
            CurvedArrowSuggestionCore {
                from_atom_id: b.from_ids.iter().next().copied().unwrap_or(0),
                to_atom_id: b.to_ids.iter().next().copied().unwrap_or(0),
                rationale: format!(
                    "{} {from_label} ({}) → {} {to_label} ({}){}",
                    b.from_title, b.from_rat, b.to_title, b.to_rat, b.fmo_tag
                ),
                from_title: b.from_title,
                to_title: b.to_title,
                arrow_kind: b.arrow_kind,
                score: b.score,
                atom_conserved: true,
            }
        })
        .collect();
    out.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    out.truncate(top_k.max(1));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn profile_acetic_acid_and_amine() {
        let acoh = parse_smiles("CC(=O)O", "a").expect("acoh");
        let pa = profile_species_full_core(&ProfilerNodeInput {
            id: "a".into(),
            title: "乙酸".into(),
            graph: acoh,
            medium_hint: None,
        });
        assert!(pa.pka_acid.map(|p| (p - 4.76).abs() < 0.1).unwrap_or(false));
        assert!(pa.is_organic_substrate);

        let etnh2 = parse_smiles("CCN", "b").expect("etnh2");
        let pb = profile_species_full_core(&ProfilerNodeInput {
            id: "b".into(),
            title: "乙胺".into(),
            graph: etnh2,
            medium_hint: None,
        });
        assert!(pb.pka_conj_acid.map(|p| (p - 10.5).abs() < 0.2).unwrap_or(false));
    }
}
