//! Pure-Rust offline L1 thermochemistry estimators (0 `.unwrap()` in production):
//! 1. Benson Group Additivity (GA) for organic `ΔHf°(298)`, `S°(298)`, `ΔGf°(298)`.
//! 2. Average Bond Dissociation Energy (BDE) + gas-phase entropy / pressure ΔrG estimator.
//!
//! Single source of truth for `src/kernel/thermoGroupEstimator.ts` and `src/kernel/thermoLite.ts`.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::descriptors::compute_summary;
use crate::graph::ChemGraph;

const SANDBOX_PRESSURE_BAR_MIN: f64 = 1e-4;
const SANDBOX_PRESSURE_BAR_MAX: f64 = 1e4;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BensonThermoEstimate {
    pub hf298_kj_mol: f64,
    pub s298_j_mol_k: f64,
    pub gf298_kj_mol: f64,
    pub coverage: f64,
    pub method: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphStabilizationEstimate {
    pub bond_sum_kj: f64,
    pub is_gas: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionDeltaGEstimate {
    pub delta_h_kj_mol: f64,
    pub minus_t_delta_s_kj_mol: f64,
    pub delta_g_kj_mol: f64,
    pub gas_evolved_moles: f64,
    pub is_isomeric_unresolved: bool,
    pub reliable_delta_g_kj_mol: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeightedGraphInput {
    pub graph: ChemGraph,
    pub coeff: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionDeltaGRequest {
    pub reactants: Vec<WeightedGraphInput>,
    pub products: Vec<WeightedGraphInput>,
    pub temp_k: Option<f64>,
    pub pressure_bar: Option<f64>,
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn elem_std_entropy_j(z: u8) -> Option<f64> {
    match z {
        1 => Some(65.34),
        3 => Some(29.12),
        4 => Some(9.50),
        5 => Some(5.90),
        6 => Some(5.74),
        7 => Some(95.80),
        8 => Some(102.57),
        9 => Some(101.40),
        11 => Some(51.30),
        12 => Some(32.67),
        13 => Some(28.30),
        14 => Some(18.81),
        15 => Some(41.09),
        16 => Some(32.05),
        17 => Some(111.54),
        19 => Some(64.68),
        20 => Some(41.59),
        22 => Some(30.72),
        23 => Some(28.91),
        24 => Some(23.77),
        25 => Some(32.01),
        26 => Some(27.28),
        27 => Some(30.04),
        28 => Some(29.87),
        29 => Some(33.15),
        30 => Some(41.63),
        31 => Some(40.83),
        32 => Some(31.09),
        33 => Some(35.10),
        34 => Some(42.44),
        35 => Some(76.10),
        37 => Some(76.78),
        38 => Some(55.70),
        40 => Some(38.99),
        41 => Some(36.40),
        42 => Some(28.66),
        44 => Some(28.53),
        45 => Some(31.54),
        46 => Some(37.57),
        47 => Some(42.55),
        48 => Some(51.80),
        49 => Some(57.82),
        50 => Some(51.18),
        51 => Some(45.69),
        52 => Some(49.71),
        53 => Some(58.07),
        55 => Some(85.23),
        56 => Some(62.48),
        72 => Some(43.56),
        73 => Some(41.51),
        74 => Some(32.64),
        76 => Some(32.60),
        77 => Some(35.50),
        78 => Some(41.63),
        79 => Some(47.40),
        80 => Some(75.90),
        81 => Some(64.18),
        82 => Some(64.80),
        83 => Some(56.74),
        _ if z >= 1 => {
            let mass = crate::elements::element_by_num(z).atomic_weight;
            if mass > 0.0 {
                Some(25.0 + 12.5 * mass.ln())
            } else {
                None
            }
        }
        _ => None,
    }
}

fn benson_group_param(key: &str) -> Option<(f64, f64)> {
    match key {
        // sp3 C
        "C-(H)4" => Some((-74.8, 186.3)),
        "C-(C)(H)3" => Some((-42.2, 127.2)),
        "C-(C)2(H)2" => Some((-20.7, 39.4)),
        "C-(C)3(H)" => Some((-7.9, -50.5)),
        "C-(C)4" => Some((2.1, -146.9)),
        "C-(O)(H)3" => Some((-42.2, 127.2)),
        "C-(C)(O)(H)2" => Some((-33.9, 41.0)),
        "C-(C)2(O)(H)" => Some((-30.1, -46.0)),
        "C-(C)3(O)" => Some((-27.6, -140.0)),
        "C-(N)(H)3" => Some((-42.2, 127.2)),
        "C-(C)(N)(H)2" => Some((-27.6, 41.0)),
        "C-(C)2(N)(H)" => Some((-21.8, -49.0)),
        "C-(X)(H)3" => Some((-82.0, 125.0)),
        "C-(C)(X)(H)2" => Some((-69.0, 40.0)),
        "C-(C)2(X)(H)" => Some((-62.0, -45.0)),
        "C-(C)(X)2(H)" => Some((-102.0, 42.0)),
        "C-(X)3(H)" => Some((-135.0, 120.0)),
        // alkene sp2 C
        "Cd-(H)2" => Some((26.2, 115.5)),
        "Cd-(C)(H)" => Some((35.9, 33.4)),
        "Cd-(C)2" => Some((43.3, -53.1)),
        "Cd-(O)(H)" => Some((36.0, 33.5)),
        "Cd-(C)(O)" => Some((43.0, -50.0)),
        "Cd-(X)(H)" => Some((5.0, 34.0)),
        // alkyne sp C
        "Ct-(H)" => Some((112.7, 103.3)),
        "Ct-(C)" => Some((115.3, 26.6)),
        "CN" => Some((126.0, 110.0)),
        // aromatic C
        "Cb-(H)" => Some((13.8, 48.2)),
        "Cb-(C)" => Some((23.1, -32.2)),
        "Cb-(O)" => Some((-3.8, -42.7)),
        "Cb-(N)" => Some((-2.1, -40.5)),
        "Cb-(X)" => Some((-15.9, -32.0)),
        // carbonyl C
        "CO-(H)2" => Some((-108.6, 218.8)),
        "CO-(C)(H)" => Some((-121.8, 146.1)),
        "CO-(C)2" => Some((-131.4, 62.8)),
        "CO-(C)(O)" => Some((-146.9, 61.8)),
        "CO-(O)(H)" => Some((-134.3, 146.0)),
        "CO-(C)(N)" => Some((-137.2, 65.0)),
        "CO-(O)2" => Some((-175.0, 60.0)),
        // O
        "O-(H)2" => Some((-241.8, 188.8)),
        "O-(H)(C)" => Some((-158.6, 121.6)),
        "O-(H)(CO)" => Some((-243.1, 102.6)),
        "O-(H)(Cb)" => Some((-158.6, 121.6)),
        "O-(C)2" => Some((-97.1, 36.3)),
        "O-(C)(CO)" => Some((-180.3, 35.1)),
        "O-(CO)2" => Some((-213.0, 34.0)),
        // N
        "N-(H)3" => Some((-45.9, 192.8)),
        "N-(H)2(C)" => Some((20.1, 124.3)),
        "N-(H)(C)2" => Some((64.4, 37.4)),
        "N-(C)3" => Some((102.1, -56.3)),
        "N-(H)2(CO)" => Some((-62.3, 103.3)),
        "N-(H)(C)(CO)" => Some((-18.4, 16.3)),
        "N-arom" => Some((55.0, 46.0)),
        "NO2" => Some((-32.0, 145.0)),
        // halogens
        "F-sub" => Some((-175.0, 108.0)),
        "Cl-sub" => Some((-28.0, 118.0)),
        "Br-sub" => Some((18.0, 130.0)),
        "I-sub" => Some((68.0, 139.0)),
        // S
        "S-(H)(C)" => Some((19.3, 136.9)),
        "S-(C)2" => Some((48.2, 55.0)),
        _ => None,
    }
}

fn is_halogen(z: u8) -> bool {
    matches!(z, 9 | 17 | 35 | 53)
}

fn is_organic_eligible(graph: &ChemGraph) -> bool {
    if graph.atoms.is_empty() {
        return false;
    }
    let has_c = graph.atoms.iter().any(|a| a.atomic_num == 6);
    if !has_c {
        return false;
    }
    graph
        .atoms
        .iter()
        .all(|a| matches!(a.atomic_num, 1 | 6 | 7 | 8 | 9 | 15 | 16 | 17 | 35 | 53))
}

fn count_small_rings(graph: &ChemGraph) -> (usize, usize, usize) {
    let mut adj: HashMap<u32, Vec<u32>> = HashMap::new();
    for a in &graph.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &graph.bonds {
        if let Some(v) = adj.get_mut(&b.from) {
            v.push(b.to);
        }
        if let Some(v) = adj.get_mut(&b.to) {
            v.push(b.from);
        }
    }
    let mut sigs: HashSet<Vec<u32>> = HashSet::new();
    let (mut r3, mut r4, mut r5) = (0usize, 0usize, 0usize);

    fn dfs(
        start: u32,
        cur: u32,
        path: &mut Vec<u32>,
        adj: &HashMap<u32, Vec<u32>>,
        sigs: &mut HashSet<Vec<u32>>,
        r3: &mut usize,
        r4: &mut usize,
        r5: &mut usize,
    ) {
        if path.len() > 5 {
            return;
        }
        let Some(nbs) = adj.get(&cur) else {
            return;
        };
        for &nb in nbs {
            if nb == start && path.len() >= 3 {
                let mut sig = path.clone();
                sig.sort_unstable();
                if sigs.insert(sig) {
                    match path.len() {
                        3 => *r3 += 1,
                        4 => *r4 += 1,
                        5 => *r5 += 1,
                        _ => {}
                    }
                }
            } else if nb > start && !path.contains(&nb) && path.len() < 5 {
                path.push(nb);
                dfs(start, nb, path, adj, sigs, r3, r4, r5);
                path.pop();
            }
        }
    }

    for a in &graph.atoms {
        let mut path = vec![a.id];
        dfs(a.id, a.id, &mut path, &adj, &mut sigs, &mut r3, &mut r4, &mut r5);
    }
    (r3, r4, r5)
}

/// Estimate ΔHf°(298), S°(298), ΔGf°(298) using Benson Group Additivity.
pub fn estimate_organic_thermo_benson(graph: &ChemGraph) -> Option<BensonThermoEstimate> {
    if !is_organic_eligible(graph) {
        return None;
    }

    let atom_by_id: HashMap<u32, &crate::graph::AtomNode> =
        graph.atoms.iter().map(|a| (a.id, a)).collect();
    let aro_atoms = crate::delocalized_pi::aromatic_system_atom_ids(graph);
    let mut adj: HashMap<u32, Vec<(u32, u8, bool)>> = HashMap::new();
    for a in &graph.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &graph.bonds {
        let is_ar = b.order == 4 || (aro_atoms.contains(&b.from) && aro_atoms.contains(&b.to));
        if let Some(v) = adj.get_mut(&b.from) {
            v.push((b.to, b.order, is_ar));
        }
        if let Some(v) = adj.get_mut(&b.to) {
            v.push((b.from, b.order, is_ar));
        }
    }

    let mut elem_counts: BTreeMap<u8, f64> = BTreeMap::new();
    for a in &graph.atoms {
        *elem_counts.entry(a.atomic_num).or_insert(0.0) += 1.0;
        if a.implicit_h > 0 {
            *elem_counts.entry(1).or_insert(0.0) += a.implicit_h as f64;
        }
    }

    let is_carbonyl_c = |id: u32| -> bool {
        let Some(a) = atom_by_id.get(&id) else {
            return false;
        };
        if a.atomic_num != 6 {
            return false;
        }
        adj.get(&id).is_some_and(|nbs| {
            nbs.iter().any(|&(to, ord, _)| {
                ord == 2 && atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 8)
            })
        })
    };

    let mut total_hf = 0.0f64;
    let mut total_s = 0.0f64;
    let mut heavy_total = 0usize;
    let mut heavy_matched = 0usize;

    for a in &graph.atoms {
        if a.atomic_num == 1 {
            continue;
        }
        heavy_total += 1;
        let nbs = adj.get(&a.id).map(|v| v.as_slice()).unwrap_or(&[]);
        let exp_h = nbs
            .iter()
            .filter(|&&(to, _, _)| atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 1))
            .count();
        let h_count = (a.implicit_h as usize) + exp_h;
        let heavy_nbs: Vec<(u32, u8, bool)> = nbs
            .iter()
            .copied()
            .filter(|&(to, _, _)| atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num != 1))
            .collect();
        let is_ar = aro_atoms.contains(&a.id) || nbs.iter().any(|&(_, _, ar)| ar);

        let mut param: Option<(f64, f64)> = None;
        let mut skip_param_match = false;

        match a.atomic_num {
            6 => {
                let has_double_o = heavy_nbs.iter().any(|&(to, ord, _)| {
                    ord == 2 && atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 8)
                });
                let has_triple_n = heavy_nbs.iter().any(|&(to, ord, _)| {
                    ord == 3 && atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 7)
                });
                let has_triple_c = heavy_nbs.iter().any(|&(to, ord, _)| {
                    ord == 3 && atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 6)
                });
                let has_double_c = heavy_nbs.iter().any(|&(to, ord, _)| {
                    ord == 2 && atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 6)
                });
                let hal_count = heavy_nbs
                    .iter()
                    .filter(|&&(to, _, _)| atom_by_id.get(&to).is_some_and(|nb| is_halogen(nb.atomic_num)))
                    .count();
                let o_count = heavy_nbs
                    .iter()
                    .filter(|&&(to, ord, _)| ord == 1 && atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 8))
                    .count();
                let n_count = heavy_nbs
                    .iter()
                    .filter(|&&(to, ord, _)| ord == 1 && atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 7))
                    .count();
                let c_count = heavy_nbs
                    .iter()
                    .filter(|&&(to, _, _)| atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 6))
                    .count();

                let key = if has_triple_n {
                    "CN"
                } else if has_double_o {
                    if o_count >= 2 { "CO-(O)2" }
                    else if o_count == 1 && h_count >= 1 { "CO-(O)(H)" }
                    else if o_count == 1 { "CO-(C)(O)" }
                    else if n_count >= 1 { "CO-(C)(N)" }
                    else if h_count >= 2 { "CO-(H)2" }
                    else if h_count == 1 { "CO-(C)(H)" }
                    else { "CO-(C)2" }
                } else if is_ar {
                    if h_count >= 1 { "Cb-(H)" }
                    else if o_count >= 1 { "Cb-(O)" }
                    else if n_count >= 1 { "Cb-(N)" }
                    else if hal_count >= 1 { "Cb-(X)" }
                    else { "Cb-(C)" }
                } else if has_triple_c {
                    if h_count >= 1 { "Ct-(H)" } else { "Ct-(C)" }
                } else if has_double_c {
                    if h_count >= 2 { "Cd-(H)2" }
                    else if hal_count >= 1 { "Cd-(X)(H)" }
                    else if o_count >= 1 && h_count >= 1 { "Cd-(O)(H)" }
                    else if o_count >= 1 { "Cd-(C)(O)" }
                    else if h_count == 1 { "Cd-(C)(H)" }
                    else { "Cd-(C)2" }
                } else if hal_count >= 3 {
                    "C-(X)3(H)"
                } else if hal_count == 2 {
                    "C-(C)(X)2(H)"
                } else if hal_count == 1 {
                    if h_count >= 3 { "C-(X)(H)3" }
                    else if h_count == 2 { "C-(C)(X)(H)2" }
                    else { "C-(C)2(X)(H)" }
                } else if o_count >= 1 {
                    if h_count >= 3 { "C-(O)(H)3" }
                    else if h_count == 2 { "C-(C)(O)(H)2" }
                    else if h_count == 1 { "C-(C)2(O)(H)" }
                    else { "C-(C)3(O)" }
                } else if n_count >= 1 {
                    if h_count >= 3 { "C-(N)(H)3" }
                    else if h_count == 2 { "C-(C)(N)(H)2" }
                    else { "C-(C)2(N)(H)" }
                } else if h_count >= 4 {
                    "C-(H)4"
                } else if h_count == 3 {
                    "C-(C)(H)3"
                } else if h_count == 2 {
                    "C-(C)2(H)2"
                } else if h_count == 1 {
                    "C-(C)3(H)"
                } else if c_count >= 4 {
                    "C-(C)4"
                } else {
                    "C-(C)3(H)"
                };
                param = benson_group_param(key);
            }
            8 => {
                let is_double_to_c = heavy_nbs.len() == 1
                    && heavy_nbs[0].1 == 2
                    && atom_by_id.get(&heavy_nbs[0].0).is_some_and(|nb| nb.atomic_num == 6);
                let is_to_nitro_n = heavy_nbs.len() == 1
                    && atom_by_id.get(&heavy_nbs[0].0).is_some_and(|nb| nb.atomic_num == 7)
                    && adj.get(&heavy_nbs[0].0).is_some_and(|nn| {
                        nn.iter()
                            .filter(|&&(to, _, _)| atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 8))
                            .count()
                            >= 2
                    });
                if is_double_to_c || is_to_nitro_n {
                    heavy_matched += 1;
                    skip_param_match = true;
                } else {
                    let co_nbs = heavy_nbs.iter().filter(|&&(to, _, _)| is_carbonyl_c(to)).count();
                    let key = if h_count >= 2 {
                        "O-(H)2"
                    } else if h_count == 1 {
                        if co_nbs >= 1 { "O-(H)(CO)" } else { "O-(H)(C)" }
                    } else if co_nbs >= 2 {
                        "O-(CO)2"
                    } else if co_nbs == 1 {
                        "O-(C)(CO)"
                    } else {
                        "O-(C)2"
                    };
                    param = benson_group_param(key);
                }
            }
            7 => {
                let o_nbs = heavy_nbs
                    .iter()
                    .filter(|&&(to, _, _)| atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 8))
                    .count();
                let has_triple_c = heavy_nbs.iter().any(|&(to, ord, _)| {
                    ord == 3 && atom_by_id.get(&to).is_some_and(|nb| nb.atomic_num == 6)
                });
                if has_triple_c {
                    heavy_matched += 1;
                    skip_param_match = true;
                } else {
                    let co_nbs = heavy_nbs.iter().filter(|&&(to, _, _)| is_carbonyl_c(to)).count();
                    let key = if o_nbs >= 2 {
                        "NO2"
                    } else if is_ar {
                        "N-arom"
                    } else if h_count >= 3 {
                        "N-(H)3"
                    } else if co_nbs >= 1 {
                        if h_count >= 2 { "N-(H)2(CO)" } else { "N-(H)(C)(CO)" }
                    } else if h_count == 2 {
                        "N-(H)2(C)"
                    } else if h_count == 1 {
                        "N-(H)(C)2"
                    } else {
                        "N-(C)3"
                    };
                    param = benson_group_param(key);
                }
            }
            9 => param = benson_group_param("F-sub"),
            17 => param = benson_group_param("Cl-sub"),
            35 => param = benson_group_param("Br-sub"),
            53 => param = benson_group_param("I-sub"),
            16 => {
                param = benson_group_param(if h_count >= 1 { "S-(H)(C)" } else { "S-(C)2" });
            }
            _ => {}
        }

        if skip_param_match {
            continue;
        }
        if let Some((hf, s)) = param {
            total_hf += hf;
            total_s += s;
            heavy_matched += 1;
        }
    }

    if heavy_total == 0 {
        return None;
    }
    let coverage = (heavy_matched as f64) / (heavy_total as f64);
    if coverage < 0.75 {
        return None;
    }

    let (r3, r4, r5) = count_small_rings(graph);
    total_hf += (r3 as f64) * 115.0 + (r4 as f64) * 110.0 + (r5 as f64) * 26.0;

    let mut elem_s = 0.0f64;
    for (z, cnt) in elem_counts {
        if let Some(se) = elem_std_entropy_j(z) {
            elem_s += se * cnt;
        }
    }
    let gf298 = total_hf - (298.15 * (total_s - elem_s)) / 1000.0;

    Some(BensonThermoEstimate {
        hf298_kj_mol: round1(total_hf),
        s298_j_mol_k: round1(total_s),
        gf298_kj_mol: round1(gf298),
        coverage,
        method: "Benson-GA".to_string(),
    })
}

/// Estimate ΔrG°(298) (kJ/mol) for an organic reaction via Benson Group Additivity.
pub fn estimate_reaction_delta_g_benson(
    reactants: &[WeightedGraphInput],
    products: &[WeightedGraphInput],
) -> Option<f64> {
    if reactants.is_empty() || products.is_empty() {
        return None;
    }
    let mut r_sum = 0.0f64;
    for r in reactants {
        let est = estimate_organic_thermo_benson(&r.graph)?;
        r_sum += est.gf298_kj_mol * r.coeff.unwrap_or(1.0);
    }
    let mut p_sum = 0.0f64;
    for p in products {
        let est = estimate_organic_thermo_benson(&p.graph)?;
        p_sum += est.gf298_kj_mol * p.coeff.unwrap_or(1.0);
    }
    let dg = p_sum - r_sum;
    if !dg.is_finite() || dg.abs() > 4000.0 {
        return None;
    }
    Some(round1(dg))
}

/// Pauling electronegativity + homonuclear single-bond BDE + period-aware pi-overlap estimator
/// for any bond `(z1, z2, order)` not explicitly tabulated in the L1 experimental BDE table.
pub fn estimate_pauling_bond_energy_kj(z1: u8, z2: u8, order: u8) -> f64 {
    let ord = order.max(1);
    let e1 = crate::elements::element_by_num(z1);
    let e2 = crate::elements::element_by_num(z2);
    let d1 = crate::elements::homonuclear_single_bde_kj(z1);
    let d2 = crate::elements::homonuclear_single_bde_kj(z2);
    let chi1 = crate::elements::pauling_electronegativity(z1);
    let chi2 = crate::elements::pauling_electronegativity(z2);
    let dchi = (chi1 - chi2).abs();
    // Ionic saturation damping: avoids runaway quadratic blow-up for high-Δχ alkali/alkaline-earth halides
    // (e.g. Cs-F Δχ=3.19 → ~529 kJ/mol vs exp 519; Li-F → ~560 vs exp 577; covalent Δχ≤1.5 unchanged).
    let ionic_term = if dchi <= 1.5 {
        96.485 * dchi * dchi
    } else {
        let excess = dchi - 1.5;
        let dchi_eff = 1.5 + excess / (1.0 + 0.95 * excess);
        96.485 * dchi_eff * dchi_eff
    };
    let single = ((d1 * d2).sqrt() + ionic_term).clamp(10.0, 680.0);
    let p_max = e1.period.max(e2.period);
    let scaled = match ord {
        1 => single,
        2 => single * if p_max <= 2 { 1.80 } else if p_max == 3 { 1.50 } else { 1.38 },
        3 => single * if p_max <= 2 { 2.45 } else if p_max == 3 { 1.95 } else { 1.75 },
        4 => single * if p_max <= 2 { 1.48 } else { 1.30 },
        _ => single,
    };
    round1(scaled.clamp(10.0, 1100.0))
}

/// Average covalent bond dissociation energy BDE (kJ/mol).
/// L1: curated experimental BDEs (organic, main-group, diatomics, polarized & aromatic bonds).
/// L2: physics-based Pauling electronegativity + homonuclear BDE + period-aware pi-bond scaling.
pub fn lookup_bond_energy_kj(z1: u8, z2: u8, order: u8) -> f64 {
    let (a, b) = if z1 <= z2 { (z1, z2) } else { (z2, z1) };
    let ord = order.max(1);
    match (a, b, ord) {
        // Hydrogen & diatomics
        (1, 1, 1) => 436.0,
        (1, 5, 1) => 389.0,
        (1, 6, 1) => 413.0,
        (1, 7, 1) => 391.0,
        (1, 8, 1) => 463.0,
        (1, 9, 1) => 569.0,
        (1, 13, 1) => 285.0,
        (1, 14, 1) => 323.0,
        (1, 15, 1) => 322.0,
        (1, 16, 1) => 347.0,
        (1, 17, 1) => 431.0,
        (1, 34, 1) => 305.0,
        (1, 35, 1) => 366.0,
        (1, 53, 1) => 298.0,
        (5, 5, 1) => 293.0,
        (7, 7, 1) => 163.0,
        (7, 7, 2) => 418.0,
        (7, 7, 3) => 945.0,
        (7, 7, 4) => 380.0,
        (8, 8, 1) => 146.0,
        (8, 8, 2) => 498.0,
        (9, 9, 1) => 159.0,
        (14, 14, 1) => 226.0,
        (15, 15, 1) => 201.0,
        (16, 16, 1) => 266.0,
        (16, 16, 2) => 425.0,
        (17, 17, 1) => 243.0,
        (34, 34, 1) => 193.0,
        (35, 35, 1) => 193.0,
        (53, 53, 1) => 151.0,
        // Carbon-element & aromatic bonds (order 4 = aromatic)
        (5, 6, 1) => 372.0,
        (6, 6, 1) => 348.0,
        (6, 6, 2) => 614.0,
        (6, 6, 3) => 839.0,
        (6, 6, 4) => 518.0,
        (6, 7, 1) => 305.0,
        (6, 7, 2) => 615.0,
        (6, 7, 3) => 891.0,
        (6, 7, 4) => 480.0,
        (6, 8, 1) => 358.0,
        (6, 8, 2) => 799.0,
        (6, 8, 3) => 1072.0,
        (6, 8, 4) => 495.0,
        (6, 9, 1) => 485.0,
        (6, 14, 1) => 301.0,
        (6, 15, 1) => 264.0,
        (6, 16, 1) => 272.0,
        (6, 16, 2) => 573.0,
        (6, 16, 4) => 415.0,
        (6, 17, 1) => 328.0,
        (6, 34, 1) => 245.0,
        (6, 35, 1) => 276.0,
        (6, 53, 1) => 240.0,
        // Boron, Silicon, Aluminum, Phosphorus, Sulfur, Arsenic, N/O-halogens, Interhalogens
        (5, 7, 1) => 389.0,
        (5, 7, 2) => 445.0,
        (5, 8, 1) => 536.0,
        (5, 8, 2) => 536.0,
        (5, 9, 1) => 613.0,
        (5, 17, 1) => 456.0,
        (6, 14, 2) => 435.0,
        (6, 15, 2) => 450.0,
        (7, 8, 1) => 201.0,
        (7, 8, 2) => 607.0,
        (7, 9, 1) => 272.0,
        (7, 13, 1) => 340.0,
        (7, 14, 1) => 355.0,
        (7, 15, 2) => 510.0,
        (7, 16, 2) => 464.0,
        (7, 17, 1) => 200.0,
        (7, 33, 1) => 290.0,
        (7, 35, 1) => 243.0,
        (8, 9, 1) => 190.0,
        (8, 13, 1) => 511.0,
        (8, 14, 1) => 452.0,
        (8, 14, 2) => 640.0,
        (8, 15, 1) => 335.0,
        (8, 15, 2) => 544.0,
        (8, 16, 1) => 265.0,
        (8, 16, 2) => 523.0,
        (8, 17, 1) => 205.0,
        (8, 17, 2) => 272.0,
        (8, 33, 1) => 330.0,
        (8, 33, 2) => 480.0,
        (8, 34, 2) => 420.0,
        (8, 35, 2) => 235.0,
        (8, 53, 2) => 230.0,
        (15, 16, 2) => 335.0,
        (9, 14, 1) => 565.0,
        (9, 15, 1) => 490.0,
        (9, 16, 1) => 327.0,
        (9, 17, 1) => 253.0,
        (9, 33, 1) => 480.0,
        (13, 17, 1) => 421.0,
        (14, 17, 1) => 381.0,
        (14, 35, 1) => 310.0,
        (15, 17, 1) => 326.0,
        (15, 35, 1) => 264.0,
        (16, 17, 1) => 255.0,
        (17, 35, 1) => 218.0,
        (17, 53, 1) => 208.0,
        (35, 53, 1) => 178.0,
        _ => estimate_pauling_bond_energy_kj(a, b, ord),
    }
}

fn is_standard_gas_formula(formula: &str) -> bool {
    matches!(
        formula,
        "H2" | "O2" | "O3" | "N2" | "F2" | "Cl2" | "He" | "Ne" | "Ar" | "Kr" | "Xe"
            | "CO" | "CO2" | "NO" | "NO2" | "N2O" | "SO2" | "O2S" | "H2S" | "NH3" | "H3N"
            | "HCl" | "ClH" | "HBr" | "BrH" | "HI" | "IH" | "HF" | "FH"
            | "CH4" | "C2H6" | "C2H4" | "C2H2" | "C3H8" | "C3H6" | "C4H10" | "C4H8"
            | "PH3" | "H3P" | "SiH4" | "B2H6" | "SF6" | "BF3" | "COCl2" | "CCl2O"
    )
}

fn is_gas_at_temp(graph: &ChemGraph, formula: &str, temp_k: f64) -> bool {
    if is_standard_gas_formula(formula) {
        return true;
    }
    if formula == "H2O" && temp_k >= 373.15 {
        return true;
    }
    if temp_k >= 420.0
        && !graph.atoms.is_empty()
        && graph.atoms.iter().all(|a| a.atomic_num == 6 || a.atomic_num == 1)
    {
        let c_count = graph.atoms.iter().filter(|a| a.atomic_num == 6).count();
        if (1..=8).contains(&c_count) {
            return true;
        }
    }
    false
}

/// Estimate total internal bond stabilization energy + ion-pair & ring-strain corrections.
pub fn estimate_graph_stabilization_kj(graph: &ChemGraph, temp_k: f64) -> GraphStabilizationEstimate {
    let amap: HashMap<u32, &crate::graph::AtomNode> =
        graph.atoms.iter().map(|a| (a.id, a)).collect();
    let mut bond_sum = 0.0f64;

    for b in &graph.bonds {
        let (Some(a1), Some(a2)) = (amap.get(&b.from), amap.get(&b.to)) else {
            continue;
        };
        bond_sum += lookup_bond_energy_kj(a1.atomic_num, a2.atomic_num, b.order);
        if (a1.formal_charge > 0 && a2.formal_charge > 0)
            || (a1.formal_charge < 0 && a2.formal_charge < 0)
        {
            bond_sum -= 120.0;
        }
    }

    let mut pos_metal = 0usize;
    let mut neg_anions = 0usize;
    for a in &graph.atoms {
        if a.implicit_h > 0 {
            bond_sum += (a.implicit_h as f64) * lookup_bond_energy_kj(1, a.atomic_num, 1);
        }
        if matches!(a.atomic_num, 3 | 11 | 19 | 37 | 55 | 12 | 20 | 38 | 56) && a.formal_charge > 0 {
            pos_metal += 1;
        }
        if a.formal_charge < 0 {
            neg_anions += 1;
        }
    }
    bond_sum += (pos_metal.min(neg_anions) as f64) * 265.0;

    let mut adj_ids: HashMap<u32, Vec<u32>> = HashMap::new();
    for a in &graph.atoms {
        adj_ids.insert(a.id, Vec::new());
    }
    for b in &graph.bonds {
        if let Some(v) = adj_ids.get_mut(&b.from) {
            v.push(b.to);
        }
        if let Some(v) = adj_ids.get_mut(&b.to) {
            v.push(b.from);
        }
    }

    let mut tri_keys: BTreeSet<[u32; 3]> = BTreeSet::new();
    let mut quad_keys: BTreeSet<[u32; 4]> = BTreeSet::new();
    for b in &graph.bonds {
        let Some(u_nbs) = adj_ids.get(&b.from) else {
            continue;
        };
        let Some(v_nbs) = adj_ids.get(&b.to) else {
            continue;
        };
        let v_set: HashSet<u32> = v_nbs.iter().copied().collect();
        for &w in u_nbs {
            if w != b.to && v_set.contains(&w) {
                let mut tri = [b.from, b.to, w];
                tri.sort_unstable();
                tri_keys.insert(tri);
            }
        }
    }
    if graph.atoms.len() <= 48 {
        for a in &graph.atoms {
            let Some(nbs1) = adj_ids.get(&a.id) else {
                continue;
            };
            for i in 0..nbs1.len() {
                for j in (i + 1)..nbs1.len() {
                    let u = nbs1[i];
                    let v = nbs1[j];
                    let Some(u_nbs) = adj_ids.get(&u) else {
                        continue;
                    };
                    let u_set: HashSet<u32> = u_nbs.iter().copied().collect();
                    if u_set.contains(&v) {
                        continue;
                    }
                    let Some(v_nbs) = adj_ids.get(&v) else {
                        continue;
                    };
                    for &w in v_nbs {
                        if w != a.id && w != u && u_set.contains(&w) {
                            let mut q = [a.id, u, v, w];
                            q.sort_unstable();
                            quad_keys.insert(q);
                        }
                    }
                }
            }
        }
    }
    bond_sum -= (tri_keys.len() as f64) * 115.0 + (quad_keys.len() as f64) * 110.0;

    let summary = compute_summary(graph);
    let is_gas = is_gas_at_temp(graph, &summary.formula, temp_k);
    GraphStabilizationEstimate {
        bond_sum_kj: bond_sum,
        is_gas,
    }
}

fn count_elements(items: &[WeightedGraphInput]) -> BTreeMap<u8, f64> {
    let mut counts: BTreeMap<u8, f64> = BTreeMap::new();
    for item in items {
        let c = item.coeff.unwrap_or(1.0);
        for a in &item.graph.atoms {
            *counts.entry(a.atomic_num).or_insert(0.0) += c;
            if a.implicit_h > 0 {
                *counts.entry(1).or_insert(0.0) += (a.implicit_h as f64) * c;
            }
        }
    }
    counts
}

fn is_atom_balanced(reactants: &[WeightedGraphInput], products: &[WeightedGraphInput]) -> bool {
    let r = count_elements(reactants);
    let p = count_elements(products);
    if r.len() != p.len() {
        return false;
    }
    r.iter()
        .all(|(z, cnt)| p.get(z).is_some_and(|pc| (*pc - *cnt).abs() < 1e-6))
}

/// L1 deterministic reaction ΔG estimator (BDE + gas-phase entropy + pressure term).
pub fn estimate_reaction_delta_g_local(
    reactants: &[WeightedGraphInput],
    products: &[WeightedGraphInput],
    temp_k: f64,
    pressure_bar: f64,
) -> ReactionDeltaGEstimate {
    let mut reactant_stability = 0.0f64;
    let mut product_stability = 0.0f64;
    let mut gas_reactants = 0.0f64;
    let mut gas_products = 0.0f64;

    for r in reactants {
        let c = r.coeff.unwrap_or(1.0);
        let st = estimate_graph_stabilization_kj(&r.graph, temp_k);
        reactant_stability += st.bond_sum_kj * c;
        if st.is_gas {
            gas_reactants += c;
        }
    }
    for p in products {
        let c = p.coeff.unwrap_or(1.0);
        let st = estimate_graph_stabilization_kj(&p.graph, temp_k);
        product_stability += st.bond_sum_kj * c;
        if st.is_gas {
            gas_products += c;
        }
    }

    let delta_h_kj_mol = round1(reactant_stability - product_stability);
    let gas_delta_moles = gas_products - gas_reactants;
    let gas_evolved_moles = gas_delta_moles.max(0.0);
    let minus_t_delta_s_kj_mol = round1(-temp_k * gas_delta_moles * 0.125);
    let p_safe = if pressure_bar.is_finite() {
        pressure_bar.clamp(SANDBOX_PRESSURE_BAR_MIN, SANDBOX_PRESSURE_BAR_MAX)
    } else {
        1.0
    };
    let pressure_corr = if gas_delta_moles != 0.0 && (p_safe - 1.0).abs() > 1e-6 {
        0.0083144626 * temp_k * gas_delta_moles * p_safe.ln()
    } else {
        0.0
    };
    let delta_g_kj_mol = round1(delta_h_kj_mol + minus_t_delta_s_kj_mol + pressure_corr);

    let is_zero_bde_diff = !reactants.is_empty()
        && !products.is_empty()
        && delta_h_kj_mol.abs() < 1e-6
        && gas_delta_moles == 0.0
        && delta_g_kj_mol.abs() < 1e-6;
    let is_isomeric_unresolved = is_zero_bde_diff && is_atom_balanced(reactants, products);

    ReactionDeltaGEstimate {
        delta_h_kj_mol,
        minus_t_delta_s_kj_mol,
        delta_g_kj_mol,
        gas_evolved_moles,
        is_isomeric_unresolved,
        reliable_delta_g_kj_mol: if is_isomeric_unresolved {
            None
        } else {
            Some(delta_g_kj_mol)
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bde_estimator_ionic_saturation_and_weak_bonds() {
        let hg_hg = lookup_bond_energy_kj(80, 80, 1);
        assert!(hg_hg < 30.0, "Hg-Hg weak bond must not be inflated to 60: got {hg_hg}");

        let cs_f = lookup_bond_energy_kj(55, 9, 1);
        assert!((440.0..=590.0).contains(&cs_f), "Cs-F ionic bond must saturate realistically: got {cs_f}");

        let na_f = lookup_bond_energy_kj(11, 9, 1);
        assert!((440.0..=590.0).contains(&na_f), "Na-F ionic bond must saturate realistically: got {na_f}");

        assert!((lookup_bond_energy_kj(1, 6, 1) - 413.0).abs() < 1e-6);
        assert!((lookup_bond_energy_kj(6, 8, 2) - 799.0).abs() < 1e-6);
        assert!((lookup_bond_energy_kj(7, 7, 3) - 945.0).abs() < 1e-6);
        assert!((lookup_bond_energy_kj(8, 14, 2) - 640.0).abs() < 1e-6);
        assert!((lookup_bond_energy_kj(5, 8, 2) - 536.0).abs() < 1e-6);
    }

    #[test]
    fn entropy_covers_transition_and_heavy_elements() {
        assert!((elem_std_entropy_j(25).unwrap_or(0.0) - 32.01).abs() < 0.1);
        assert!((elem_std_entropy_j(78).unwrap_or(0.0) - 41.63).abs() < 0.1);
        assert!(elem_std_entropy_j(92).unwrap_or(0.0) > 60.0);
    }
}
