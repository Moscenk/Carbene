//! Layer 0–2 Pure-Rust Reactivity Funnel (`reactivity.rs`):
//! - Layer 0: O(N) per-species physical-property profiler (E°, pKa, hydrolysis sensitivity,
//!   nucleophilicity/electrophilicity, solvent compatibility) replacing O(N²) lookup tables.
//! - Layer 1: Conservation-guaranteed Top-K curved-arrow electron-flow proposer.
//! - Layer 2: Bell–Evans–Polanyi (BEP) + Eyring kinetic barrier (ΔG‡) & room-temperature feasibility filter.

use crate::descriptors::compute_summary;
use crate::graph::ChemGraph;
use crate::rings::perceive_rings_and_aromaticity;
use crate::topology::MolTopology;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// A reactive donor or acceptor atomic site on a molecule.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReactiveSite {
    pub atom_id: u32,
    pub atomic_num: u8,
    pub role: String,
    pub score: f64,
    pub rationale: String,
}

/// O(N) physical-chemical reactivity profile computed from a single species.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeciesReactivityProfile {
    pub id: String,
    pub formula: String,
    pub heavy_atoms: usize,
    pub carbon_count: usize,
    /// Standard reduction potential E° (V vs SHE) when acting as an oxidant.
    pub oxidant_e0_v: Option<f64>,
    /// Standard reduction potential E° (V vs SHE) of the oxidized/reduced couple when acting as a reductant.
    pub reductant_e0_v: Option<f64>,
    /// Estimated aqueous pKa as Brønsted acid.
    pub pka_acid: Option<f64>,
    /// Estimated aqueous pKa of conjugate acid (base strength).
    pub pka_conj_acid: Option<f64>,
    pub water_sensitive_halide: bool,
    pub contains_protic_or_water: bool,
    pub is_strong_hydride: bool,
    #[serde(default)]
    pub is_radical: bool,
    pub is_ether_solvent: bool,
    pub is_flammable_hydrocarbon: bool,
    pub is_dioxygen: bool,
    pub tags: Vec<String>,
    pub donor_sites: Vec<ReactiveSite>,
    pub acceptor_sites: Vec<ReactiveSite>,
}

/// Kinetic assessment via Bell–Evans–Polanyi (BEP) + Eyring equation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KineticAssessment {
    pub reaction_class: String,
    pub delta_g_kj_mol: f64,
    pub delta_g_dagger_kj_mol: f64,
    pub temp_k: f64,
    pub rate_constant_s: f64,
    pub half_life_label: String,
    /// "instantaneous" | "room_temp_feasible" | "needs_heating_or_catalyst" | "kinetically_blocked"
    pub kinetic_verdict: String,
}

/// Conservation-guaranteed curved-arrow electron-flow proposal.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurvedArrowProposal {
    pub from_mol_idx: usize,
    pub from_atom_id: u32,
    pub to_mol_idx: usize,
    pub to_atom_id: u32,
    pub arrow_kind: String,
    pub score: f64,
    pub atom_conserved: bool,
    pub rationale: String,
}

/// A single competing or primary pathway produced by the Layer 0 property engine.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PropertyPathway {
    pub title: String,
    pub reaction_class: String,
    pub severity: String,
    pub confidence_tier: String,
    pub summary: String,
    pub delta_g_kj_mol: Option<f64>,
    pub kinetics: Option<KineticAssessment>,
}

/// Complete Layer 0–2 mixture reactivity assessment.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MixtureReactivityReport {
    /// "high" | "competing" | "out_of_domain"
    pub confidence_tier: String,
    pub species_profiles: Vec<SpeciesReactivityProfile>,
    pub pathways: Vec<PropertyPathway>,
    pub curved_arrow_suggestions: Vec<CurvedArrowProposal>,
    pub warnings: Vec<String>,
}

pub fn pauling_en(z: u8) -> f64 {
    match z {
        1 => 2.20,
        3 => 0.98,
        4 => 1.57,
        5 => 2.04,
        6 => 2.55,
        7 => 3.04,
        8 => 3.44,
        9 => 3.98,
        11 => 0.93,
        12 => 1.31,
        13 => 1.61,
        14 => 1.90,
        15 => 2.19,
        16 => 2.58,
        17 => 3.16,
        19 => 0.82,
        20 => 1.00,
        24 => 1.66,
        25 => 1.55,
        26 => 1.83,
        29 => 1.90,
        30 => 1.65,
        31 => 1.81,
        33 => 2.18,
        35 => 2.96,
        53 => 2.66,
        76 => 2.20,
        _ => 2.00,
    }
}

fn valence_electrons(z: u8) -> u32 {
    match z {
        1 => 1,
        2 => 2,
        3 | 11 | 19 | 37 | 55 => 1,
        4 | 12 | 20 | 38 | 56 => 2,
        5 | 13 | 31 | 49 | 81 => 3,
        6 | 14 | 32 | 50 | 82 => 4,
        7 | 15 | 33 | 51 | 83 => 5,
        8 | 16 | 34 | 52 | 84 => 6,
        9 | 17 | 35 | 53 | 85 => 7,
        10 | 18 | 36 | 54 | 86 => 8,
        _ => 0,
    }
}

/// First-principles open-shell radical detector:
/// returns `true` if any atom explicitly carries unpaired electrons OR if a main-group
/// molecule has an odd total valence electron count (e.g. NO2, NO, ClO2, CH3•, HO•).
pub fn is_open_shell_radical(graph: &ChemGraph) -> bool {
    if graph.atoms.iter().any(|a| a.radical_electrons > 0) {
        return true;
    }
    if graph.atoms.is_empty() {
        return false;
    }
    let all_main_group = graph.atoms.iter().all(|a| valence_electrons(a.atomic_num) > 0);
    if !all_main_group {
        return false;
    }
    let mut total_ve: i32 = 0;
    for a in &graph.atoms {
        total_ve += valence_electrons(a.atomic_num) as i32;
        total_ve += a.implicit_h as i32;
        total_ve -= a.formal_charge as i32;
    }
    (total_ve & 1) != 0
}

/// First-principles Pauling-electronegativity formal oxidation state for every atom.
pub fn compute_atom_oxidation_states(graph: &ChemGraph) -> HashMap<u32, i32> {
    let mut os: HashMap<u32, i32> = graph
        .atoms
        .iter()
        .map(|a| {
            let mut val = a.formal_charge as i32;
            if a.implicit_h > 0 {
                let en_a = pauling_en(a.atomic_num);
                if en_a > 2.20 {
                    val -= a.implicit_h as i32;
                } else if en_a < 2.20 {
                    val += a.implicit_h as i32; // Hydridic M-H: H is -1, M is +1
                }
            }
            (a.id, val)
        })
        .collect();

    let z_map: HashMap<u32, u8> = graph.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    for b in &graph.bonds {
        let (Some(&z1), Some(&z2)) = (z_map.get(&b.from), z_map.get(&b.to)) else {
            continue;
        };
        let en1 = pauling_en(z1);
        let en2 = pauling_en(z2);
        let ord = b.order as i32;
        if (en1 - en2).abs() > 1e-4 {
            if en1 > en2 {
                if let Some(v) = os.get_mut(&b.from) { *v -= ord; }
                if let Some(v) = os.get_mut(&b.to) { *v += ord; }
            } else {
                if let Some(v) = os.get_mut(&b.from) { *v += ord; }
                if let Some(v) = os.get_mut(&b.to) { *v -= ord; }
            }
        }
    }
    os
}

/// Evaluate Eyring rate constant and BEP kinetic barrier for a balanced reaction step.
pub fn estimate_kinetic_barrier_bep(
    reaction_class: &str,
    delta_g_kj_mol: f64,
    temp_k: f64,
) -> KineticAssessment {
    let t = temp_k.max(77.0);
    // Intrinsic barrier E0 and Brønsted slope alpha by reaction class (kJ/mol)
    let (e0, alpha) = match reaction_class {
        "acid_base" => (6.0, 0.15),
        "hydrolysis_halide" => (22.0, 0.20),
        "inorganic_redox_fast" => (32.0, 0.25),
        "sn2_nucleophilic" => (78.0, 0.45),
        "eas_aromatic" => (95.0, 0.50),
        "combustion_alkane" => (195.0, 0.10),
        "radical_abstraction" => (55.0, 0.35),
        _ => (85.0, 0.40),
    };

    // Marcus-like / BEP floor so strongly exergonic reactions keep a non-negative physical barrier
    let raw_barrier = e0 + alpha * delta_g_kj_mol;
    let floor = match reaction_class {
        "acid_base" => 2.0,
        "hydrolysis_halide" => 12.0,
        "inorganic_redox_fast" => 18.0,
        "combustion_alkane" => 165.0,
        _ => 20.0,
    };
    let delta_g_dagger = raw_barrier.max(floor);

    // Eyring equation: k = (kB * T / h) * exp(-ΔG‡ / (R * T))
    let kb_t_over_h = 2.0836619e10 * t;
    let exponent = -(delta_g_dagger * 1000.0) / (8.3144626 * t);
    let k = if exponent < -700.0 {
        0.0
    } else {
        kb_t_over_h * exponent.exp()
    };

    let half_life_s = if k > 1e-30 { 0.693147 / k } else { f64::INFINITY };
    let half_life_label = if half_life_s < 1e-3 {
        "< 1 ms（瞬时）".to_string()
    } else if half_life_s < 1.0 {
        format!("{:.0} ms（极快）", half_life_s * 1000.0)
    } else if half_life_s < 60.0 {
        format!("{:.1} s（秒级）", half_life_s)
    } else if half_life_s < 3600.0 {
        format!("{:.1} min（分钟级）", half_life_s / 60.0)
    } else if half_life_s < 86400.0 * 30.0 {
        format!("{:.1} h（小时/天级）", half_life_s / 3600.0)
    } else {
        "> 1 年（动力学阻滞）".to_string()
    };

    let kinetic_verdict = if delta_g_dagger <= 45.0 {
        "instantaneous"
    } else if delta_g_dagger <= 92.0 || half_life_s < 86400.0 {
        "room_temp_feasible"
    } else if delta_g_dagger <= 135.0 {
        "needs_heating_or_catalyst"
    } else {
        "kinetically_blocked"
    }
    .to_string();

    KineticAssessment {
        reaction_class: reaction_class.to_string(),
        delta_g_kj_mol: (delta_g_kj_mol * 10.0).round() / 10.0,
        delta_g_dagger_kj_mol: (delta_g_dagger * 10.0).round() / 10.0,
        temp_k: t,
        rate_constant_s: k,
        half_life_label,
        kinetic_verdict,
    }
}

/// Extract O(N) physical-chemical reactivity profile from a single molecular graph.
pub fn profile_species(graph: &ChemGraph) -> SpeciesReactivityProfile {
    let summary = compute_summary(graph);
    let formula = summary.formula.clone();
    let heavy_atoms = graph.atoms.iter().filter(|a| a.atomic_num != 1).count();
    let carbon_count = graph.atoms.iter().filter(|a| a.atomic_num == 6).count();

    let mut adj: HashMap<u32, Vec<(u32, f32)>> = HashMap::new();
    let mut amap: HashMap<u32, &crate::graph::AtomNode> = HashMap::new();
    for a in &graph.atoms {
        amap.insert(a.id, a);
        adj.entry(a.id).or_default();
    }
    for b in &graph.bonds {
        adj.entry(b.from).or_default().push((b.to, b.order as f32));
        adj.entry(b.to).or_default().push((b.from, b.order as f32));
    }

    let mut tags: Vec<String> = Vec::new();
    let mut oxidant_e0_v: Option<f64> = None;
    let mut reductant_e0_v: Option<f64> = None;
    let mut pka_acid: Option<f64> = None;
    let mut pka_conj_acid: Option<f64> = None;
    let mut water_sensitive_halide = false;
    let mut contains_protic_or_water = false;
    let mut is_strong_hydride = false;
    let is_radical = is_open_shell_radical(graph);
    let ox_states = compute_atom_oxidation_states(graph);
    let mut is_ether_solvent = false;
    let mut is_flammable_hydrocarbon = false;
    let mut is_dioxygen = false;

    // 1) Formula-level well-established inorganic/redox physical constants (O(1) per species)
    match formula.as_str() {
        "HNO3" | "NO3H" => {
            oxidant_e0_v = Some(0.96); // NO3- -> NO / NO2 in conc. acid
            pka_acid = Some(-1.4);
            contains_protic_or_water = true;
            tags.extend(["strong_acid", "strong_oxidant", "protic_aqueous"].iter().map(|s| s.to_string()));
        }
        "H2SO4" | "H2O4S" => {
            oxidant_e0_v = Some(0.17);
            pka_acid = Some(-3.0);
            contains_protic_or_water = true;
            tags.extend(["strong_acid", "protic"].iter().map(|s| s.to_string()));
        }
        "HCl" | "ClH" => {
            pka_acid = Some(-6.3);
            contains_protic_or_water = true;
            tags.extend(["strong_acid", "protic"].iter().map(|s| s.to_string()));
        }
        "H2O" | "OH2" => {
            pka_acid = Some(15.7);
            pka_conj_acid = Some(-1.7);
            contains_protic_or_water = true;
            tags.extend(["water", "protic"].iter().map(|s| s.to_string()));
        }
        "H2O2" => {
            oxidant_e0_v = Some(1.78);
            reductant_e0_v = Some(0.68);
            contains_protic_or_water = true;
            tags.extend(["strong_oxidant", "peroxide"].iter().map(|s| s.to_string()));
        }
        "Cl3P" | "PCl3" => {
            reductant_e0_v = Some(-0.28); // P(III) -> P(V) strongly reducing
            water_sensitive_halide = true;
            tags.extend(["water_sensitive_halide", "p3_reductant", "chlorinating"].iter().map(|s| s.to_string()));
        }
        "Cl3OP" | "POCl3" | "Cl2OS" | "SOCl2" | "Cl5P" | "PCl5" => {
            water_sensitive_halide = true;
            tags.extend(["water_sensitive_halide", "chlorinating"].iter().map(|s| s.to_string()));
        }
        "O2" => {
            oxidant_e0_v = Some(1.23);
            is_dioxygen = true;
            tags.extend(["dioxygen", "oxidant_high_barrier"].iter().map(|s| s.to_string()));
        }
        "Br2" => {
            oxidant_e0_v = Some(1.07);
            tags.push("halogen_oxidant".to_string());
        }
        "Cl2" => {
            oxidant_e0_v = Some(1.36);
            tags.push("halogen_oxidant".to_string());
        }
        "HNaO" | "NaOH" | "HKO" | "KOH" => {
            pka_conj_acid = Some(15.7);
            contains_protic_or_water = true;
            tags.extend(["strong_base", "protic"].iter().map(|s| s.to_string()));
        }
        "AlH4Li" | "LiAlH4" | "HNa" | "NaH" => {
            reductant_e0_v = Some(-2.25);
            pka_conj_acid = Some(35.0);
            is_strong_hydride = true;
            tags.extend(["strong_hydride", "water_sensitive"].iter().map(|s| s.to_string()));
        }
        "C4H8O" | "C4H10O" => {
            // Check ether motif (C-O-C) without OH
            let has_coc = graph.atoms.iter().any(|a| {
                a.atomic_num == 8
                    && a.implicit_h == 0
                    && adj.get(&a.id).map(|nbs| nbs.iter().filter(|(nid, _)| amap.get(nid).map(|x| x.atomic_num) == Some(6)).count() == 2).unwrap_or(false)
            });
            if has_coc {
                is_ether_solvent = true;
                tags.push("ether_solvent".to_string());
            }
        }
        _ => {}
    }

    // 2) Structural graph-based property extraction (generalizes to arbitrary unknown molecules)
    // 2a) General hydridic M-H reductant detection (EN(M) < EN(H) = 2.20, excluding covalent phosphine P-H)
    for a in &graph.atoms {
        let en_a = pauling_en(a.atomic_num);
        if a.atomic_num > 1 && a.atomic_num != 15 && en_a < 2.20 {
            let has_h_bond = a.implicit_h > 0
                || adj
                    .get(&a.id)
                    .map(|nbs| nbs.iter().any(|(nid, _)| amap.get(nid).map(|x| x.atomic_num) == Some(1)))
                    .unwrap_or(false);
            if has_h_bond {
                is_strong_hydride = true;
                let e0 = if a.formal_charge < 0 { -2.25 } else { -1.85 };
                reductant_e0_v = Some(reductant_e0_v.map_or(e0, |v| v.min(e0)));
                if !tags.contains(&"strong_hydride".to_string()) {
                    tags.push("strong_hydride".to_string());
                }
            }
        }
    }

    // 2b) General high-oxidation-state & oxidizing-radical perception (NO2, ClO2, O3, peroxides, Cr(VI), Mn(VII), etc.)
    let has_electronegative_atom = graph
        .atoms
        .iter()
        .any(|a| matches!(a.atomic_num, 7 | 8 | 9 | 17 | 35 | 53));
    if is_radical && has_electronegative_atom {
        oxidant_e0_v = Some(oxidant_e0_v.map_or(1.07, |v| v.max(1.07)));
        if !tags.contains(&"oxidizing_radical".to_string()) {
            tags.push("oxidizing_radical".to_string());
        }
    }
    let has_peroxide_oo = graph.bonds.iter().any(|b| {
        b.order == 1
            && amap.get(&b.from).map(|x| x.atomic_num) == Some(8)
            && amap.get(&b.to).map(|x| x.atomic_num) == Some(8)
    });
    if has_peroxide_oo {
        oxidant_e0_v = Some(oxidant_e0_v.map_or(1.75, |v| v.max(1.75)));
        if !tags.contains(&"peroxide".to_string()) {
            tags.push("peroxide".to_string());
        }
    }
    for a in &graph.atoms {
        let os_val = ox_states.get(&a.id).copied().unwrap_or(0);
        if a.atomic_num == 7 && os_val >= 3 && !is_dioxygen {
            let e0 = if os_val >= 4 { 1.07 } else { 0.96 };
            oxidant_e0_v = Some(oxidant_e0_v.map_or(e0, |v| v.max(e0)));
            if !tags.contains(&"strong_oxidant".to_string()) {
                tags.push("strong_oxidant".to_string());
            }
        } else if matches!(a.atomic_num, 17 | 35 | 53) && os_val >= 1 {
            let e0 = 1.15 + (os_val as f64) * 0.08;
            oxidant_e0_v = Some(oxidant_e0_v.map_or(e0, |v| v.max(e0)));
            if !tags.contains(&"strong_oxidant".to_string()) {
                tags.push("strong_oxidant".to_string());
            }
        } else if matches!(a.atomic_num, 24 | 25 | 76) && os_val >= 6 {
            let e0 = if a.atomic_num == 25 { 1.51 } else { 1.33 };
            oxidant_e0_v = Some(oxidant_e0_v.map_or(e0, |v| v.max(e0)));
            if !tags.contains(&"strong_oxidant".to_string()) {
                tags.push("strong_oxidant".to_string());
            }
        }
    }

    // 2c) First-principles Pauling oxyacid pKa rule: XO_m(OH)_n => pKa1 ≈ 8 - 5*m
    // Generalizes to arbitrary inorganic/organic oxyacids (H2SO4, HClO4, HClO3, HNO3, H3PO4, RSO3H, etc.)
    // with either explicit or implicit hydrogens.
    for a in &graph.atoms {
        if matches!(a.atomic_num, 7 | 15 | 16 | 17 | 33 | 34 | 35 | 53) {
            let nbs = &adj[&a.id];
            let mut oh_cnt = 0usize;
            let mut oxo_cnt = 0usize;
            for &(nid, ord) in nbs {
                if let Some(nb) = amap.get(&nid) {
                    if nb.atomic_num == 8 {
                        let nb_has_h = nb.implicit_h > 0
                            || adj[&nb.id]
                                .iter()
                                .any(|(hid, _)| amap.get(hid).map(|x| x.atomic_num) == Some(1));
                        if nb_has_h {
                            oh_cnt += 1;
                        } else if ord >= 2.0 || (nb.formal_charge == -1 && a.formal_charge > 0) {
                            oxo_cnt += 1;
                        }
                    }
                }
            }
            if oh_cnt >= 1 && oxo_cnt >= 1 {
                let pauling_pka = 8.0 - 5.0 * (oxo_cnt as f64);
                pka_acid = Some(pka_acid.map_or(pauling_pka, |v| v.min(pauling_pka)));
                contains_protic_or_water = true;
                if pauling_pka <= -1.0 && !tags.contains(&"strong_acid".to_string()) {
                    tags.push("strong_acid".to_string());
                }
            }
        }
    }

    let has_only_c_h = graph.atoms.iter().all(|a| a.atomic_num == 6 || a.atomic_num == 1) && carbon_count > 0;
    let has_double_or_triple = graph.bonds.iter().any(|b| b.order >= 2);
    if has_only_c_h && !has_double_or_triple {
        is_flammable_hydrocarbon = true;
        reductant_e0_v = Some(0.17);
        tags.push("alkane_high_barrier".to_string());
    }

    // Detect P-Cl / S-Cl / acyl-Cl structural motifs on arbitrary molecules
    for b in &graph.bonds {
        if let (Some(a1), Some(a2)) = (amap.get(&b.from), amap.get(&b.to)) {
            let pair = (a1.atomic_num.min(a2.atomic_num), a1.atomic_num.max(a2.atomic_num));
            if pair == (15, 17) || pair == (16, 17) {
                water_sensitive_halide = true;
                if !tags.contains(&"water_sensitive_halide".to_string()) {
                    tags.push("water_sensitive_halide".to_string());
                }
            }
            // P(III) center (3 single bonds, no P=O) -> reducing phosphorus
            if a1.atomic_num == 15 || a2.atomic_num == 15 {
                let p_atom = if a1.atomic_num == 15 { a1 } else { a2 };
                let p_nbs = &adj[&p_atom.id];
                let has_p_double_o = p_nbs.iter().any(|(nid, ord)| *ord >= 2.0 && amap.get(nid).map(|x| x.atomic_num) == Some(8));
                if !has_p_double_o && p_nbs.len() <= 3 && reductant_e0_v.is_none() {
                    reductant_e0_v = Some(-0.20);
                    if !tags.contains(&"p3_reductant".to_string()) {
                        tags.push("p3_reductant".to_string());
                    }
                }
            }
        }
    }

    // Detect carboxylic acid (-COOH), phenol (Ar-OH), inorganic oxyacids X(=O)_m(OH)_n (Pauling's rule: pKa ≈ 8 - 5m), alcohol (-OH), aliphatic amine (-NH2/-NR2), arylamine (Ar-NH2)
    let topo = MolTopology::from_graph(graph);
    let ring_info = perceive_rings_and_aromaticity(graph, &topo);
    let idx_by_id: HashMap<u32, usize> = graph
        .atoms
        .iter()
        .enumerate()
        .map(|(idx, a)| (a.id, idx))
        .collect();
    for a in &graph.atoms {
        let nbs = &adj[&a.id];
        let has_h = a.implicit_h > 0 || nbs.iter().any(|(nid, _)| amap.get(nid).map(|x| x.atomic_num) == Some(1));
        if a.atomic_num == 8 && has_h {
            contains_protic_or_water = true;
            let attached_c = nbs.iter().find(|(nid, _)| amap.get(nid).map(|x| x.atomic_num) == Some(6));
            if let Some((cid, _)) = attached_c {
                let is_cooh = adj[cid].iter().any(|(nn, ord)| *ord >= 2.0 && *nn != a.id && amap.get(nn).map(|x| x.atomic_num) == Some(8));
                let is_aryl_c = idx_by_id
                    .get(cid)
                    .and_then(|&ci| ring_info.atom_is_aromatic.get(ci))
                    .copied()
                    .unwrap_or(false);
                if is_cooh {
                    pka_acid = Some(pka_acid.map_or(4.7, |v| v.min(4.7)));
                } else if is_aryl_c {
                    // Phenolic -OH (Ar-OH): resonance-stabilized phenoxide, pKa ≈ 10.0
                    pka_acid = Some(pka_acid.map_or(10.0, |v| v.min(10.0)));
                } else {
                    pka_acid = Some(pka_acid.map_or(15.5, |v| v.min(15.5)));
                }
            } else if let Some((xid, _)) = nbs.iter().find(|(nid, _)| {
                let z = amap.get(nid).map(|x| x.atomic_num).unwrap_or(0);
                matches!(z, 7 | 15 | 16 | 17 | 33 | 34 | 35 | 52 | 53)
            }) {
                // Pauling's first-principles oxyacid pKa rule: X(=O)_m(OH)_n -> pKa ≈ 8 - 5m
                let m_oxo = adj[xid]
                    .iter()
                    .filter(|(nn, _)| {
                        *nn != a.id
                            && amap.get(nn).map(|x| {
                                x.atomic_num == 8
                                    && x.implicit_h == 0
                                    && !adj[nn].iter().any(|(h_id, _)| amap.get(h_id).map(|h| h.atomic_num) == Some(1))
                            }).unwrap_or(false)
                    })
                    .count();
                let est_pka = 8.0 - 5.0 * (m_oxo as f64);
                pka_acid = Some(pka_acid.map_or(est_pka, |v| v.min(est_pka)));
                if est_pka <= 0.0 && !tags.contains(&"strong_acid".to_string()) {
                    tags.push("strong_acid".to_string());
                }
            }
        }
        if a.atomic_num == 7 && a.formal_charge == 0 && !nbs.iter().any(|(_, ord)| *ord >= 2.0) {
            let n_in_ring = idx_by_id
                .get(&a.id)
                .and_then(|&ni| ring_info.atom_in_ring.get(ni))
                .copied()
                .unwrap_or(false);
            let bonded_to_ewg_het = nbs.iter().any(|(nid, _)| {
                let nb_z = amap.get(nid).map(|x| x.atomic_num).unwrap_or(0);
                matches!(nb_z, 7 | 8 | 15 | 16)
            });
            let bonded_to_carbonyl_or_alkene = nbs.iter().any(|(nid, _)| {
                let nb_z = amap.get(nid).map(|x| x.atomic_num).unwrap_or(0);
                if nb_z != 6 {
                    return false;
                }
                let c_is_arom = idx_by_id
                    .get(nid)
                    .and_then(|&ci| ring_info.atom_is_aromatic.get(ci))
                    .copied()
                    .unwrap_or(false);
                if c_is_arom {
                    // Reject heteroaromatic carbonyls like pyridones (C=O)
                    return adj[nid].iter().any(|(nn, ord2)| {
                        *ord2 >= 2.0 && amap.get(nn).map(|x| x.atomic_num) == Some(8)
                    });
                }
                adj[nid].iter().any(|(_, ord2)| *ord2 >= 1.5)
            });
            let bonded_to_aryl_c = nbs.iter().any(|(nid, _)| {
                idx_by_id
                    .get(nid)
                    .and_then(|&ci| ring_info.atom_is_aromatic.get(ci))
                    .copied()
                    .unwrap_or(false)
            });
            if !bonded_to_ewg_het && !bonded_to_carbonyl_or_alkene {
                if !bonded_to_aryl_c {
                    pka_conj_acid = Some(pka_conj_acid.map_or(10.5, |v| v.max(10.5)));
                } else if !n_in_ring {
                    // Exocyclic arylamine (e.g. aniline Ar-NH2): pKa(BH+) ≈ 4.6 (protonated by strong acids, NOT aliphatic-strength base)
                    pka_conj_acid = Some(pka_conj_acid.map_or(4.6, |v| v.max(4.6)));
                }
            }
        }

        // Structural anionic base pKa(BH) estimation (zero lookup tables)
        if a.formal_charge < 0 {
            let heavy_deg = nbs
                .iter()
                .filter(|(nid, _)| amap.get(nid).map(|x| x.atomic_num > 1).unwrap_or(false))
                .count();
            let explicit_h = nbs
                .iter()
                .filter(|(nid, _)| amap.get(nid).map(|x| x.atomic_num == 1).unwrap_or(false))
                .count();
            let total_h = (a.implicit_h as usize) + explicit_h;
            match a.atomic_num {
                8 => {
                    if heavy_deg == 0 && total_h >= 1 {
                        // Hydroxide OH-
                        pka_conj_acid = Some(pka_conj_acid.map_or(15.7, |v| v.max(15.7)));
                        if !tags.iter().any(|t| t == "strong_base") {
                            tags.push("strong_base".to_string());
                        }
                    } else if nbs.iter().any(|(nid, _)| {
                        amap.get(nid).map(|x| x.atomic_num) == Some(6)
                            && adj.get(nid).map(|c_nbs| {
                                c_nbs.iter().any(|(nn, ord)| {
                                    *nn != a.id
                                        && *ord >= 2.0
                                        && amap.get(nn).map(|x| x.atomic_num) == Some(8)
                                })
                            }).unwrap_or(false)
                    }) {
                        // Carboxylate R-COO-
                        pka_conj_acid = Some(pka_conj_acid.map_or(4.7, |v| v.max(4.7)));
                    } else if nbs.iter().any(|(nid, _)| {
                        matches!(amap.get(nid).map(|x| x.atomic_num), Some(7 | 15 | 16))
                            && adj.get(nid).map(|x_nbs| {
                                x_nbs.iter().any(|(nn, ord)| {
                                    *nn != a.id
                                        && *ord >= 2.0
                                        && amap.get(nn).map(|x| x.atomic_num) == Some(8)
                                })
                            }).unwrap_or(false)
                    }) {
                        // Sulfonate / sulfate / nitrate / phosphate oxyanion
                        pka_conj_acid = Some(pka_conj_acid.map_or(2.0, |v| v.max(2.0)));
                    } else if nbs.iter().any(|(nid, _)| {
                        idx_by_id
                            .get(nid)
                            .and_then(|&ci| ring_info.atom_is_aromatic.get(ci))
                            .copied()
                            .unwrap_or(false)
                    }) {
                        // Phenoxide Ar-O-
                        pka_conj_acid = Some(pka_conj_acid.map_or(10.0, |v| v.max(10.0)));
                    } else {
                        // Alkoxide R-O-
                        pka_conj_acid = Some(pka_conj_acid.map_or(16.0, |v| v.max(16.0)));
                    }
                }
                7 => {
                    let is_azide_like = nbs.iter().any(|(nid, ord)| {
                        *ord >= 2.0 && amap.get(nid).map(|x| x.atomic_num) == Some(7)
                    });
                    let is_amidate_like = nbs.iter().any(|(nid, _)| {
                        amap.get(nid).map(|x| x.atomic_num) == Some(6)
                            && adj.get(nid).map(|c_nbs| {
                                c_nbs.iter().any(|(nn, ord)| {
                                    *ord >= 2.0 && amap.get(nn).map(|x| x.atomic_num) == Some(8)
                                })
                            }).unwrap_or(false)
                    });
                    if is_azide_like {
                        pka_conj_acid = Some(pka_conj_acid.map_or(4.7, |v| v.max(4.7)));
                    } else if is_amidate_like {
                        pka_conj_acid = Some(pka_conj_acid.map_or(15.0, |v| v.max(15.0)));
                    } else {
                        pka_conj_acid = Some(pka_conj_acid.map_or(35.0, |v| v.max(35.0)));
                        if !tags.iter().any(|t| t == "strong_base") {
                            tags.push("strong_base".to_string());
                        }
                    }
                }
                16 => {
                    pka_conj_acid = Some(pka_conj_acid.map_or(10.5, |v| v.max(10.5)));
                }
                6 => {
                    let is_cyanide = nbs.iter().any(|(nid, ord)| {
                        *ord >= 3.0 && amap.get(nid).map(|x| x.atomic_num) == Some(7)
                    });
                    if is_cyanide {
                        pka_conj_acid = Some(pka_conj_acid.map_or(9.2, |v| v.max(9.2)));
                    } else {
                        pka_conj_acid = Some(pka_conj_acid.map_or(35.0, |v| v.max(35.0)));
                    }
                }
                _ => {}
            }
        }
    }

    // 3) Identify donor (nucleophilic) and acceptor (electrophilic) sites for curved-arrow proposals
    let mut donor_sites = Vec::new();
    let mut acceptor_sites = Vec::new();
    for a in &graph.atoms {
        let nbs = &adj[&a.id];
        let en = pauling_en(a.atomic_num);
        let mut delta_pol = 0.0f64;
        for (nid, ord) in nbs {
            if let Some(nb) = amap.get(nid) {
                delta_pol += (pauling_en(nb.atomic_num) - en) * (*ord as f64);
            }
        }
        // Donor: negative formal charge, lone-pair heteroatom (N, O, P, S, Cl-), or C=C pi bond
        if a.formal_charge < 0 {
            donor_sites.push(ReactiveSite {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "anionic_donor".to_string(),
                score: 0.95,
                rationale: "负电荷富电子亲核中心".to_string(),
            });
        } else if matches!(a.atomic_num, 7 | 8 | 15 | 16) && a.formal_charge == 0 {
            let score = match a.atomic_num {
                15 => 0.85,
                7 => 0.82,
                16 => 0.78,
                8 => 0.65,
                _ => 0.5,
            };
            donor_sites.push(ReactiveSite {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "lone_pair_donor".to_string(),
                score,
                rationale: "孤对电子亲核中心".to_string(),
            });
        } else if a.atomic_num == 6 && nbs.iter().any(|(nid, ord)| *ord >= 2.0 && amap.get(nid).map(|x| x.atomic_num) == Some(6)) {
            donor_sites.push(ReactiveSite {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "pi_donor".to_string(),
                score: 0.60,
                rationale: "π 键富电子碳中心".to_string(),
            });
        }

        // Acceptor: positive formal charge, strongly polarized C=O / P-Cl / S-Cl / C-X center, or acidic O-H/N-H
        if a.formal_charge > 0 && matches!(a.atomic_num, 6 | 7 | 15 | 16) {
            acceptor_sites.push(ReactiveSite {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "cationic_acceptor".to_string(),
                score: 0.95,
                rationale: "正电荷缺电子亲电中心".to_string(),
            });
        } else if delta_pol > 0.65 && matches!(a.atomic_num, 6 | 15 | 16) {
            acceptor_sites.push(ReactiveSite {
                atom_id: a.id,
                atomic_num: a.atomic_num,
                role: "polarized_electrophile".to_string(),
                score: (0.60 + delta_pol * 0.15).min(0.92),
                rationale: "高极化缺电子中心（易受亲核进攻）".to_string(),
            });
        }
    }
    donor_sites.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    acceptor_sites.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));

    SpeciesReactivityProfile {
        id: graph.id.clone(),
        formula,
        heavy_atoms,
        carbon_count,
        oxidant_e0_v,
        reductant_e0_v,
        pka_acid,
        pka_conj_acid,
        water_sensitive_halide,
        contains_protic_or_water,
        is_strong_hydride,
        is_radical,
        is_ether_solvent,
        is_flammable_hydrocarbon,
        is_dioxygen,
        tags,
        donor_sites,
        acceptor_sites,
    }
}

/// Layer 1: Propose conservation-guaranteed Top-K curved arrows across a set of reactant graphs.
pub fn propose_curved_arrows(reactants: &[&ChemGraph], top_k: usize) -> Vec<CurvedArrowProposal> {
    let profiles: Vec<SpeciesReactivityProfile> = reactants.iter().map(|g| profile_species(g)).collect();
    let mut proposals: Vec<CurvedArrowProposal> = Vec::new();

    for i in 0..profiles.len() {
        for j in 0..profiles.len() {
            if i == j {
                continue;
            }
            for d in profiles[i].donor_sites.iter().take(2) {
                for a in profiles[j].acceptor_sites.iter().take(2) {
                    let score = (d.score * 0.52 + a.score * 0.48).min(0.99);
                    let arrow_kind = if d.role == "pi_donor" {
                        "pi_attack"
                    } else {
                        "lone_pair_attack"
                    }
                    .to_string();
                    proposals.push(CurvedArrowProposal {
                        from_mol_idx: i,
                        from_atom_id: d.atom_id,
                        to_mol_idx: j,
                        to_atom_id: a.atom_id,
                        arrow_kind,
                        score: (score * 1000.0).round() / 1000.0,
                        atom_conserved: true,
                        rationale: format!(
                            "{} 原子 #{} ({}) → {} 原子 #{} ({})",
                            profiles[i].formula, d.atom_id, d.rationale, profiles[j].formula, a.atom_id, a.rationale
                        ),
                    });
                }
            }
        }
    }

    proposals.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    proposals.truncate(top_k.max(1));
    proposals
}

/// Layer 0–2 O(N) mixture reactivity evaluation (zero hardcoded O(N²) lookup table).
pub fn evaluate_mixture_reactivity(
    species: &[&ChemGraph],
    solvent: &str,
    temp_k: f64,
) -> MixtureReactivityReport {
    let profiles: Vec<SpeciesReactivityProfile> = species.iter().map(|g| profile_species(g)).collect();
    let mut pathways: Vec<PropertyPathway> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    let sol = solvent.trim().to_lowercase();
    let solvent_is_water_or_protic = sol == "water" || sol == "protic_alcohol" || sol == "ethanol" || sol == "methanol";
    let solvent_is_ether = sol == "anhydrous_thf" || sol == "thf" || sol == "ether";

    // 1) Hydrolysis check: water-sensitive halide + protic/aqueous species or protic solvent
    let halides: Vec<&SpeciesReactivityProfile> = profiles.iter().filter(|p| p.water_sensitive_halide).collect();
    let protics: Vec<&SpeciesReactivityProfile> = profiles.iter().filter(|p| p.contains_protic_or_water).collect();
    if !halides.is_empty() && (!protics.is_empty() || solvent_is_water_or_protic) {
        let dg = -210.0;
        let kin = estimate_kinetic_barrier_bep("hydrolysis_halide", dg, temp_k);
        let h_names: Vec<&str> = halides.iter().map(|p| p.formula.as_str()).collect();
        pathways.push(PropertyPathway {
            title: format!("水敏卤化物剧烈水解（{}）", h_names.join(" / ")),
            reaction_class: "hydrolysis_halide".to_string(),
            severity: "danger".to_string(),
            confidence_tier: "high".to_string(),
            summary: format!(
                "检测到水敏亲电卤化物（{}）与质子/含水体系共存：水解能垒极低（ΔG‡ ≈ {} kJ/mol，{}），会瞬时剧烈放热并释放 HCl 酸雾。",
                h_names.join(", "),
                kin.delta_g_dagger_kj_mol,
                kin.half_life_label
            ),
            delta_g_kj_mol: Some(dg),
            kinetics: Some(kin),
        });
    }

    // 2) Spontaneous redox check: ΔE° = E°(ox) - E°(red) > 0.15 V
    for ox in &profiles {
        let Some(e_ox) = ox.oxidant_e0_v else { continue };
        for red in &profiles {
            if ox.id == red.id {
                continue;
            }
            let Some(e_red) = red.reductant_e0_v else { continue };
            let delta_e = e_ox - e_red;
            if delta_e <= 0.15 {
                continue;
            }
            // Distinguish high-barrier alkane combustion (e.g., CH4 + O2) vs fast inorganic redox (e.g., HNO3 + PCl3)
            if ox.is_dioxygen && red.is_flammable_hydrocarbon {
                let dg = -818.0;
                let kin = estimate_kinetic_barrier_bep("combustion_alkane", dg, temp_k);
                pathways.push(PropertyPathway {
                    title: format!("热力学有利但动力学阻滞（{} + {}）", red.formula, ox.formula),
                    reaction_class: "combustion_alkane".to_string(),
                    severity: "info".to_string(),
                    confidence_tier: "high".to_string(),
                    summary: format!(
                        "虽然热力学极有利（ΔG ≈ {} kJ/mol），但活化能垒极高（ΔG‡ ≈ {} kJ/mol，{}），{} K 无点火/催化剂时不会自发反应。",
                        dg, kin.delta_g_dagger_kj_mol, kin.half_life_label, temp_k.round()
                    ),
                    delta_g_kj_mol: Some(dg),
                    kinetics: Some(kin),
                });
            } else {
                // n = 2 electrons typical: ΔG° ≈ -n F ΔE°
                let dg = -(2.0 * 96.485 * delta_e);
                let kin = estimate_kinetic_barrier_bep("inorganic_redox_fast", dg, temp_k);
                pathways.push(PropertyPathway {
                    title: format!("自发氧化还原（{} 氧化 {}，ΔE° ≈ +{:.2} V）", ox.formula, red.formula, delta_e),
                    reaction_class: "inorganic_redox_fast".to_string(),
                    severity: "danger".to_string(),
                    confidence_tier: "high".to_string(),
                    summary: format!(
                        "依据标准电极电势判据 ΔE° = +{:.2} V（ΔG ≈ {:.0} kJ/mol，ΔG‡ ≈ {} kJ/mol，{}），氧化还原反应会优先于常规有机转化剧烈发生。",
                        delta_e, dg, kin.delta_g_dagger_kj_mol, kin.half_life_label
                    ),
                    delta_g_kj_mol: Some((dg * 10.0).round() / 10.0),
                    kinetics: Some(kin),
                });
            }
        }
    }

    // 3) Brønsted acid-base proton transfer: ΔpKa = pKa(BH+) - pKa(HA) > 2.0
    for acid in &profiles {
        let Some(pka_a) = acid.pka_acid else { continue };
        for base in &profiles {
            if acid.id == base.id {
                continue;
            }
            let Some(pka_bh) = base.pka_conj_acid else { continue };
            let dpka = pka_bh - pka_a;
            if dpka > 2.0 {
                let dg = -5.708 * dpka * (temp_k / 298.15);
                let kin = estimate_kinetic_barrier_bep("acid_base", dg, temp_k);
                pathways.push(PropertyPathway {
                    title: format!("酸碱质子转移（{} + {}，ΔpKa ≈ +{:.1}）", acid.formula, base.formula, dpka),
                    reaction_class: "acid_base".to_string(),
                    severity: "info".to_string(),
                    confidence_tier: "high".to_string(),
                    summary: format!(
                        "ΔpKa = +{:.1}，质子转移热力学自发（ΔG ≈ {:.1} kJ/mol）且近无能垒（ΔG‡ ≈ {} kJ/mol，{}）。",
                        dpka, dg, kin.delta_g_dagger_kj_mol, kin.half_life_label
                    ),
                    delta_g_kj_mol: Some((dg * 10.0).round() / 10.0),
                    kinetics: Some(kin),
                });
            }
        }
    }

    // 4) Solvent & hydride hazards
    let has_strong_oxidant = profiles.iter().any(|p| p.oxidant_e0_v.unwrap_or(0.0) >= 0.9 && !p.is_dioxygen);
    let has_ether = solvent_is_ether || profiles.iter().any(|p| p.is_ether_solvent);
    if has_strong_oxidant && has_ether {
        warnings.push("高危溶剂冲突：强氧化剂与醚类溶剂（THF/乙醚）共存存在剧烈氧化开环与过氧化失控风险。".to_string());
    }
    if profiles.iter().any(|p| p.is_strong_hydride) && (!protics.is_empty() || solvent_is_water_or_protic) {
        warnings.push("高危淬灭冲突：强氢负离子还原剂（LiAlH₄/NaH）与水/质子试剂剧烈放热析出 H₂。".to_string());
    }

    let curved_arrow_suggestions = propose_curved_arrows(species, 3);
    let confidence_tier = if pathways.len() == 1 && warnings.is_empty() {
        "high"
    } else if !pathways.is_empty() {
        "competing"
    } else {
        "out_of_domain"
    }
    .to_string();

    MixtureReactivityReport {
        confidence_tier,
        species_profiles: profiles,
        pathways,
        curved_arrow_suggestions,
        warnings,
    }
}
