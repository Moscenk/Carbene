//! Pure-Rust Hammett / Taft pKa predictor, Henderson–Hasselbalch microspecies curve,
//! and pKa-driven reaction condition recommender.
//!
//! Single source of truth for `src/kernel/pkaMicrospeciesEngine.ts`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};

use crate::graph::{AtomNode, ChemGraph};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IonizableSite {
    pub atom_id: u32,
    pub kind: String, // "acidic" | "basic"
    pub group_label: String,
    pub pka: f64,
    pub base_pka: f64,
    pub substituent_shift: f64,
    pub rationale: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MicrospeciesPoint {
    pub ph: f64,
    pub fractions: Vec<f64>,
    pub net_charge: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DominantMicrospecies {
    pub label: String,
    pub fraction_pct: f64,
    pub net_charge: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PkaMicrospeciesReport {
    pub sites: Vec<IonizableSite>,
    pub acidic_pkas: Vec<f64>,
    pub basic_pkas: Vec<f64>,
    pub species_labels: Vec<String>,
    pub curve: Vec<MicrospeciesPoint>,
    pub dominant_at_ph74: DominantMicrospecies,
    pub isoelectric_point: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConditionRecommendation {
    pub goal: String,
    pub recommended_base_or_reagent: String,
    pub solvent: String,
    pub temp_range: String,
    pub rationale: String,
    pub warnings: Vec<String>,
}

#[derive(Clone, Copy)]
struct AdjItem {
    to: u32,
    order_x2: u8, // 2 for single, 3 for aromatic/1.5, 4 for double, 6 for triple
}

fn bond_order_x2(order: u8) -> u8 {
    match order {
        4 => 3, // aromatic bond order code in ChemGraph
        1 => 2,
        2 => 4,
        3 => 6,
        _ => order.saturating_mul(2),
    }
}

fn find_five_membered_rings(atom_ids: &[u32], adj: &HashMap<u32, Vec<AdjItem>>) -> Vec<Vec<u32>> {
    let mut rings = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut sorted_ids = atom_ids.to_vec();
    sorted_ids.sort_unstable();

    fn dfs(
        start: u32,
        cur: u32,
        path: &mut Vec<u32>,
        adj: &HashMap<u32, Vec<AdjItem>>,
        seen: &mut HashSet<String>,
        rings: &mut Vec<Vec<u32>>,
    ) {
        if path.len() == 5 {
            if let Some(nbs) = adj.get(&cur) {
                if nbs.iter().any(|e| e.to == start) {
                    let mut key_vec = path.clone();
                    key_vec.sort_unstable();
                    let key = key_vec
                        .iter()
                        .map(|x| x.to_string())
                        .collect::<Vec<_>>()
                        .join(",");
                    if seen.insert(key) {
                        rings.push(path.clone());
                    }
                }
            }
            return;
        }
        if let Some(nbs) = adj.get(&cur) {
            for e in nbs {
                if e.to < start || path.contains(&e.to) {
                    continue;
                }
                path.push(e.to);
                dfs(start, e.to, path, adj, seen, rings);
                path.pop();
            }
        }
    }

    for &start in &sorted_ids {
        let mut path = vec![start];
        dfs(start, start, &mut path, adj, &mut seen, &mut rings);
    }
    rings
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

/// Predict ionizable sites, Hammett/Taft-shifted pKa values, pH 0–14 microspecies curves, and pI.
pub fn predict_pka_and_microspecies(graph: &ChemGraph) -> PkaMicrospeciesReport {
    let amap: HashMap<u32, &AtomNode> = graph.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<AdjItem>> = HashMap::new();
    for a in &graph.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &graph.bonds {
        let ox2 = bond_order_x2(b.order);
        if let Some(v) = adj.get_mut(&b.from) {
            v.push(AdjItem { to: b.to, order_x2: ox2 });
        }
        if let Some(v) = adj.get_mut(&b.to) {
            v.push(AdjItem { to: b.from, order_x2: ox2 });
        }
    }

    let is_carbonyl_c = |cid: u32| -> bool {
        amap.get(&cid).map(|a| a.atomic_num == 6).unwrap_or(false)
            && adj
                .get(&cid)
                .map(|nbs| {
                    nbs.iter()
                        .any(|e| e.order_x2 == 4 && amap.get(&e.to).map(|x| x.atomic_num == 8).unwrap_or(false))
                })
                .unwrap_or(false)
    };

    let is_sulfonyl_s = |sid: u32| -> bool {
        amap.get(&sid).map(|a| a.atomic_num == 16).unwrap_or(false)
            && adj
                .get(&sid)
                .map(|nbs| {
                    nbs.iter()
                        .filter(|e| e.order_x2 == 4 && amap.get(&e.to).map(|x| x.atomic_num == 8).unwrap_or(false))
                        .count()
                        >= 2
                })
                .unwrap_or(false)
    };

    let has_proton = |aid: u32| -> bool {
        let Some(a) = amap.get(&aid) else {
            return false;
        };
        if a.implicit_h >= 1 {
            return true;
        }
        adj.get(&aid)
            .map(|nbs| nbs.iter().any(|e| amap.get(&e.to).map(|x| x.atomic_num == 1).unwrap_or(false)))
            .unwrap_or(false)
    };

    let bfs_dist = |start_id: u32, max_depth: usize| -> HashMap<u32, usize> {
        let mut dist = HashMap::new();
        dist.insert(start_id, 0);
        let mut q = VecDeque::new();
        q.push_back(start_id);
        while let Some(cur) = q.pop_front() {
            let d = dist.get(&cur).copied().unwrap_or(0);
            if d >= max_depth {
                continue;
            }
            if let Some(nbs) = adj.get(&cur) {
                for e in nbs {
                    if !dist.contains_key(&e.to) {
                        dist.insert(e.to, d + 1);
                        q.push_back(e.to);
                    }
                }
            }
        }
        dist
    };

    let compute_shift = |site_id: u32,
                         exclude: &HashSet<u32>,
                         ar_anchor: Option<u32>,
                         steric_mode: Option<&str>|
     -> (f64, Vec<String>) {
        let dist = bfs_dist(site_id, 5);
        let mut delta = 0.0_f64;
        let mut notes = Vec::new();
        for a in &graph.atoms {
            if exclude.contains(&a.id) {
                continue;
            }
            let Some(&d) = dist.get(&a.id) else {
                continue;
            };
            if d == 0 {
                continue;
            }
            // Electronegativity-weighted Taft α-halogen σ* (F > Cl > Br > I)
            if matches!(a.atomic_num, 9 | 17 | 35 | 53) {
                let (sym, alpha_base) = match a.atomic_num {
                    9 => ("F", -1.45_f64),
                    17 => ("Cl", -1.25_f64),
                    35 => ("Br", -1.15_f64),
                    _ => ("I", -0.95_f64),
                };
                let w = if d <= 3 {
                    alpha_base
                } else if d == 4 {
                    alpha_base * 0.52
                } else {
                    alpha_base * 0.28
                };
                delta += w;
                notes.push(format!("{sym}(距{d}键 {w:.2})"));
            }
            // Nitro -NO2 (-I, -M)
            if a.atomic_num == 7 && a.formal_charge == 1 && d <= 5 {
                let is_nitro = adj
                    .get(&a.id)
                    .map(|nbs| {
                        nbs.iter()
                            .filter(|e| amap.get(&e.to).map(|x| x.atomic_num == 8).unwrap_or(false))
                            .count()
                            >= 2
                    })
                    .unwrap_or(false);
                if is_nitro
                    && matches!(steric_mode, Some("phenol") | Some("aniline"))
                    && (d == 3 || d == 5)
                {
                    let w = if steric_mode == Some("phenol") { -2.8 } else { -2.2 };
                    delta += w;
                    notes.push(format!("NO₂(-M σ⁻共轭 {w:.2})"));
                } else {
                    let w = if d <= 3 { -1.8 } else { -1.0 };
                    delta += w;
                    notes.push(format!("NO₂({w:.2})"));
                }
            }
            // Ortho phenolic -OH H-bond stabilization for benzoic acids
            if a.atomic_num == 8 && a.implicit_h >= 1 && d == 4 {
                let is_phenolic_nb = adj
                    .get(&a.id)
                    .map(|nbs| nbs.iter().any(|e| amap.get(&e.to).map(|x| x.atomic_num == 6).unwrap_or(false)))
                    .unwrap_or(false);
                if is_phenolic_nb {
                    delta -= 1.15;
                    notes.push("邻位-OH 分子内氢键稳定(-1.15)".to_string());
                }
            }
            // Alkoxy +M on aniline
            if steric_mode == Some("aniline")
                && a.atomic_num == 8
                && a.implicit_h == 0
                && (d == 3 || d == 5)
            {
                let c_cnt = adj
                    .get(&a.id)
                    .map(|nbs| {
                        nbs.iter()
                            .filter(|e| amap.get(&e.to).map(|x| x.atomic_num == 6).unwrap_or(false))
                            .count()
                    })
                    .unwrap_or(0);
                if c_cnt == 2 {
                    delta += 0.65;
                    notes.push("-OR 给电子共轭(+0.65)".to_string());
                }
            }
        }
        if let (Some(anchor), Some(mode)) = (ar_anchor, steric_mode) {
            let ring_nbs: Vec<u32> = adj
                .get(&anchor)
                .map(|nbs| {
                    nbs.iter()
                        .map(|e| e.to)
                        .filter(|id| !exclude.contains(id) && amap.get(id).map(|x| x.atomic_num == 6).unwrap_or(false))
                        .collect()
                })
                .unwrap_or_default();
            let mut sub_ortho = 0usize;
            for oc in ring_nbs {
                let has_exo = adj
                    .get(&oc)
                    .map(|nbs| {
                        nbs.iter().any(|e| {
                            if e.to == anchor {
                                return false;
                            }
                            let Some(nb) = amap.get(&e.to) else {
                                return false;
                            };
                            if nb.atomic_num == 1 {
                                return false;
                            }
                            let ring_deg = adj
                                .get(&e.to)
                                .map(|xs| {
                                    xs.iter()
                                        .filter(|x| x.order_x2 >= 3 && amap.get(&x.to).map(|y| y.atomic_num == 6).unwrap_or(false))
                                        .count()
                                })
                                .unwrap_or(0);
                            nb.atomic_num != 6 || ring_deg == 0
                        })
                    })
                    .unwrap_or(false);
                if has_exo {
                    sub_ortho += 1;
                }
            }
            if sub_ortho >= 2 {
                let st = if mode == "benzoic" { -0.45 } else { -0.6 };
                delta += st;
                notes.push(format!("2,6-邻位双取代立体位阻扭转({st:.2})"));
            }
        }
        (round2(delta), notes)
    };

    let mut sites: Vec<IonizableSite> = Vec::new();
    let mut carboxyl_carbons: BTreeSet<u32> = BTreeSet::new();

    let atom_ids: Vec<u32> = graph.atoms.iter().map(|a| a.id).collect();
    let five_rings = find_five_membered_rings(&atom_ids, &adj);
    let mut imid_basic = HashSet::new();
    let mut imid_acidic = HashSet::new();
    let mut pyraz_basic = HashSet::new();
    let mut hetero_ring_n = HashSet::new();

    for ring in &five_rings {
        let n_idx: Vec<usize> = ring
            .iter()
            .enumerate()
            .filter_map(|(i, id)| amap.get(id).and_then(|a| if a.atomic_num == 7 { Some(i) } else { None }))
            .collect();
        if n_idx.len() == 2 {
            let diff = n_idx[0].abs_diff(n_idx[1]);
            let is_adj = diff == 1 || diff == 4;
            for idx in n_idx {
                let nid = ring[idx];
                hetero_ring_n.insert(nid);
                let has_dbl = adj.get(&nid).map(|nbs| nbs.iter().any(|e| e.order_x2 >= 3)).unwrap_or(false);
                let hp = has_proton(nid);
                if is_adj {
                    if has_dbl && !hp {
                        pyraz_basic.insert(nid);
                    }
                } else if has_dbl && !hp {
                    imid_basic.insert(nid);
                } else if hp {
                    imid_acidic.insert(nid);
                }
            }
        }
    }

    // 1. Acidic -OH (-COOH / phenol / alcohol) & -SH
    for a in &graph.atoms {
        let nbs = adj.get(&a.id).cloned().unwrap_or_default();
        let hp = has_proton(a.id);
        if a.atomic_num == 8 && a.formal_charge == 0 && hp {
            let Some(c_edge) = nbs
                .iter()
                .find(|e| e.order_x2 == 2 && amap.get(&e.to).map(|x| x.atomic_num == 6).unwrap_or(false))
            else {
                continue;
            };
            let c_nbs = adj.get(&c_edge.to).cloned().unwrap_or_default();
            if let Some(carb_o) = c_nbs
                .iter()
                .find(|e| e.order_x2 == 4 && amap.get(&e.to).map(|x| x.atomic_num == 8).unwrap_or(false))
            {
                carboxyl_carbons.insert(c_edge.to);
                let ar_anchor = c_nbs.iter().find_map(|e| {
                    if e.to == a.id || e.to == carb_o.to {
                        return None;
                    }
                    let nb = amap.get(&e.to)?;
                    if nb.atomic_num == 6
                        && adj
                            .get(&nb.id)
                            .map(|xs| xs.iter().any(|x| x.order_x2 >= 3 && amap.get(&x.to).map(|y| y.atomic_num == 6).unwrap_or(false)))
                            .unwrap_or(false)
                    {
                        Some(e.to)
                    } else {
                        None
                    }
                });
                let is_benzoic = ar_anchor.is_some();
                let non_ox: Vec<&AdjItem> = c_nbs
                    .iter()
                    .filter(|e| e.to != a.id && e.to != carb_o.to && amap.get(&e.to).map(|x| x.atomic_num != 1).unwrap_or(false))
                    .collect();
                let is_formic = non_ox.is_empty();
                let is_phenylacetic = !is_benzoic
                    && non_ox.len() == 1
                    && adj
                        .get(&non_ox[0].to)
                        .map(|es| {
                            es.iter().any(|e| {
                                if e.to == c_edge.to {
                                    return false;
                                }
                                amap.get(&e.to).map(|x| x.atomic_num == 6).unwrap_or(false)
                                    && adj
                                        .get(&e.to)
                                        .map(|xs| xs.iter().any(|x| x.order_x2 >= 3 && amap.get(&x.to).map(|y| y.atomic_num == 6).unwrap_or(false)))
                                        .unwrap_or(false)
                            })
                        })
                        .unwrap_or(false);
                let base = if is_formic {
                    3.75
                } else if is_benzoic {
                    4.2
                } else if is_phenylacetic {
                    4.31
                } else {
                    4.76
                };
                let ex: HashSet<u32> = [a.id, c_edge.to, carb_o.to].into_iter().collect();
                let (delta, notes) = compute_shift(a.id, &ex, ar_anchor, if is_benzoic { Some("benzoic") } else { None });
                let pka = round2((base + delta).clamp(0.2, 7.5));
                sites.push(IonizableSite {
                    atom_id: a.id,
                    kind: "acidic".to_string(),
                    group_label: if is_benzoic { "芳香羧基 (Ar-COOH)" } else { "脂肪羧基 (R-COOH)" }.to_string(),
                    pka,
                    base_pka: base,
                    substituent_shift: delta,
                    rationale: if notes.is_empty() {
                        format!("基准 {base}")
                    } else {
                        format!("基准 {base}；取代基效应：{}", notes.join("，"))
                    },
                });
                continue;
            }
            let is_phenolic = c_nbs
                .iter()
                .any(|e| e.order_x2 >= 3 && amap.get(&e.to).map(|x| x.atomic_num == 6).unwrap_or(false));
            if is_phenolic {
                let base = 9.95;
                let ex: HashSet<u32> = [a.id, c_edge.to].into_iter().collect();
                let (delta, notes) = compute_shift(a.id, &ex, None, Some("phenol"));
                let dist = bfs_dist(a.id, 4);
                let ortho_cooh = carboxyl_carbons.iter().any(|cid| dist.get(cid).copied().unwrap_or(99) <= 3);
                let hb = if ortho_cooh { 2.6 } else { 0.0 };
                let shift = round2(delta + hb);
                let pka = round2((base + shift).clamp(4.0, 13.8));
                let mut rat = String::new();
                if ortho_cooh {
                    rat.push_str("邻位 -COO⁻ 分子内氢键抑制二次电离(+2.60)；");
                }
                if notes.is_empty() {
                    rat.push_str(&format!("基准 {base}"));
                } else {
                    rat.push_str(&format!("取代基效应：{}", notes.join("，")));
                }
                sites.push(IonizableSite {
                    atom_id: a.id,
                    kind: "acidic".to_string(),
                    group_label: "酚羟基 (Ar-OH)".to_string(),
                    pka,
                    base_pka: base,
                    substituent_shift: shift,
                    rationale: rat,
                });
                continue;
            }
            let base = 15.5;
            let ex: HashSet<u32> = [a.id, c_edge.to].into_iter().collect();
            let (delta, notes) = compute_shift(a.id, &ex, None, None);
            let shift = round2(delta * 0.6);
            let pka = round2((base + shift).clamp(11.0, 17.5));
            sites.push(IonizableSite {
                atom_id: a.id,
                kind: "acidic".to_string(),
                group_label: "醇羟基 (R-OH)".to_string(),
                pka,
                base_pka: base,
                substituent_shift: shift,
                rationale: if notes.is_empty() {
                    format!("基准 {base}")
                } else {
                    format!("基准 {base}；诱导效应：{}", notes.join("，"))
                },
            });
        } else if a.atomic_num == 16 && a.formal_charge == 0 && hp {
            let base = 10.3;
            let ex: HashSet<u32> = [a.id].into_iter().collect();
            let (delta, notes) = compute_shift(a.id, &ex, None, None);
            let pka = round2((base + delta).clamp(6.0, 12.0));
            sites.push(IonizableSite {
                atom_id: a.id,
                kind: "acidic".to_string(),
                group_label: "巯基 (-SH)".to_string(),
                pka,
                base_pka: base,
                substituent_shift: delta,
                rationale: if notes.is_empty() {
                    format!("基准 {base}")
                } else {
                    format!("基准 {base}；{}", notes.join("，"))
                },
            });
        }
    }

    // 2. Active methylene (-CO-CH2-CO-)
    for a in &graph.atoms {
        if a.atomic_num != 6 || a.formal_charge != 0 || !has_proton(a.id) {
            continue;
        }
        let nbs = adj.get(&a.id).cloned().unwrap_or_default();
        let carbs: Vec<u32> = nbs
            .iter()
            .filter(|e| e.order_x2 == 2 && is_carbonyl_c(e.to))
            .map(|e| e.to)
            .collect();
        if carbs.len() >= 2 {
            let ester_cnt = carbs
                .iter()
                .filter(|&&cid| {
                    adj.get(&cid)
                        .map(|es| es.iter().any(|e| e.order_x2 == 2 && amap.get(&e.to).map(|x| x.atomic_num == 8).unwrap_or(false)))
                        .unwrap_or(false)
                })
                .count();
            let (base, label) = match ester_cnt {
                0 => (9.0, "1,3-二酮活性亚甲基 (-CO-CH₂-CO-)"),
                1 => (10.7, "β-酮酯活性亚甲基"),
                _ => (13.0, "丙二酸酯活性亚甲基"),
            };
            let mut ex: HashSet<u32> = [a.id].into_iter().collect();
            for c in &carbs {
                ex.insert(*c);
            }
            let (delta, notes) = compute_shift(a.id, &ex, None, None);
            let shift = round2(delta * 0.7);
            sites.push(IonizableSite {
                atom_id: a.id,
                kind: "acidic".to_string(),
                group_label: label.to_string(),
                pka: round2((base + shift).clamp(4.5, 14.0)),
                base_pka: base,
                substituent_shift: shift,
                rationale: if notes.is_empty() {
                    format!("双羰基烯醇共轭稳定，基准 {base}")
                } else {
                    format!("双羰基烯醇共轭稳定，基准 {base}；{}", notes.join("，"))
                },
            });
        }
    }

    // 3. Nitrogen sites
    for a in &graph.atoms {
        if a.atomic_num != 7 || a.formal_charge != 0 {
            continue;
        }
        let nbs = adj.get(&a.id).cloned().unwrap_or_default();
        let hp = has_proton(a.id);

        if let Some(s_nb) = nbs.iter().find(|e| e.order_x2 == 2 && is_sulfonyl_s(e.to)) {
            if hp {
                let is_aryl = adj
                    .get(&s_nb.to)
                    .map(|es| {
                        es.iter().any(|e| {
                            amap.get(&e.to).map(|x| x.atomic_num == 6).unwrap_or(false)
                                && adj
                                    .get(&e.to)
                                    .map(|xs| xs.iter().any(|x| x.order_x2 >= 3 && amap.get(&x.to).map(|y| y.atomic_num == 6).unwrap_or(false)))
                                    .unwrap_or(false)
                        })
                    })
                    .unwrap_or(false);
                let base = if is_aryl { 10.0 } else { 10.8 };
                let ex: HashSet<u32> = [a.id, s_nb.to].into_iter().collect();
                let (delta, notes) = compute_shift(a.id, &ex, None, None);
                let shift = round2(delta * 0.85);
                sites.push(IonizableSite {
                    atom_id: a.id,
                    kind: "acidic".to_string(),
                    group_label: if is_aryl { "芳基磺酰胺 (Ar-SO₂NH-)" } else { "烷基磺酰胺 (R-SO₂NH-)" }.to_string(),
                    pka: round2((base + shift).clamp(5.5, 12.2)),
                    base_pka: base,
                    substituent_shift: shift,
                    rationale: if notes.is_empty() {
                        format!("磺酰基强吸电子稳定氮负离子，基准 {base}")
                    } else {
                        format!("磺酰基强吸电子稳定氮负离子，基准 {base}；{}", notes.join("，"))
                    },
                });
            }
            continue;
        }

        let carbs: Vec<u32> = nbs
            .iter()
            .filter(|e| e.order_x2 == 2 && is_carbonyl_c(e.to))
            .map(|e| e.to)
            .collect();
        if carbs.len() >= 2 {
            if hp {
                let base = 8.8;
                let mut ex: HashSet<u32> = [a.id].into_iter().collect();
                for c in &carbs {
                    ex.insert(*c);
                }
                let (delta, notes) = compute_shift(a.id, &ex, None, None);
                let shift = round2(delta * 0.8);
                sites.push(IonizableSite {
                    atom_id: a.id,
                    kind: "acidic".to_string(),
                    group_label: "酰亚胺 (-CO-NH-CO-)".to_string(),
                    pka: round2((base + shift).clamp(5.0, 11.0)),
                    base_pka: base,
                    substituent_shift: shift,
                    rationale: if notes.is_empty() {
                        format!("双羰基离域稳定氮负离子，基准 {base}")
                    } else {
                        format!("双羰基离域稳定氮负离子，基准 {base}；{}", notes.join("，"))
                    },
                });
            }
            continue;
        }
        if carbs.len() == 1 || nbs.iter().any(|e| e.order_x2 == 6) {
            continue;
        }

        let ex1: HashSet<u32> = [a.id].into_iter().collect();
        if imid_basic.contains(&a.id) {
            let base = 6.95;
            let (delta, notes) = compute_shift(a.id, &ex1, None, None);
            sites.push(IonizableSite {
                atom_id: a.id,
                kind: "basic".to_string(),
                group_label: "咪唑环碱性氮 (Imidazole BH⁺)".to_string(),
                pka: round2((base + delta).clamp(2.0, 9.5)),
                base_pka: base,
                substituent_shift: delta,
                rationale: if notes.is_empty() { format!("咪唑共轭酸基准 {base}") } else { format!("咪唑共轭酸基准 {base}；{}", notes.join("，")) },
            });
            continue;
        }
        if imid_acidic.contains(&a.id) {
            let base = 14.4;
            let (delta, notes) = compute_shift(a.id, &ex1, None, None);
            sites.push(IonizableSite {
                atom_id: a.id,
                kind: "acidic".to_string(),
                group_label: "咪唑环 NH (弱酸性)".to_string(),
                pka: round2((base + delta).clamp(9.0, 15.0)),
                base_pka: base,
                substituent_shift: delta,
                rationale: if notes.is_empty() { format!("基准 {base}") } else { format!("基准 {base}；{}", notes.join("，")) },
            });
            continue;
        }
        if pyraz_basic.contains(&a.id) {
            let base = 2.5;
            let (delta, notes) = compute_shift(a.id, &ex1, None, None);
            sites.push(IonizableSite {
                atom_id: a.id,
                kind: "basic".to_string(),
                group_label: "吡唑环碱性氮 (Pyrazole BH⁺)".to_string(),
                pka: round2((base + delta).clamp(0.2, 5.5)),
                base_pka: base,
                substituent_shift: delta,
                rationale: if notes.is_empty() { format!("吡唑共轭酸基准 {base}") } else { format!("吡唑共轭酸基准 {base}；{}", notes.join("，")) },
            });
            continue;
        }
        if hetero_ring_n.contains(&a.id) {
            continue;
        }

        let is_sulfon_or_phosph = nbs.iter().any(|e| {
            let Some(nb) = amap.get(&e.to) else { return false };
            if nb.atomic_num == 16 {
                return adj.get(&nb.id).map(|es| es.iter().filter(|x| x.order_x2 >= 4 && amap.get(&x.to).map(|y| y.atomic_num == 8).unwrap_or(false)).count() >= 2).unwrap_or(false);
            }
            if nb.atomic_num == 15 {
                return adj.get(&nb.id).map(|es| es.iter().any(|x| x.order_x2 >= 4 && amap.get(&x.to).map(|y| y.atomic_num == 8).unwrap_or(false))).unwrap_or(false);
            }
            false
        });
        if is_sulfon_or_phosph {
            continue;
        }
        let o_nb = nbs.iter().find(|e| amap.get(&e.to).map(|x| x.atomic_num == 8).unwrap_or(false));
        if let Some(oe) = o_nb {
            let is_oxime = nbs.iter().any(|e| e.order_x2 == 4 && amap.get(&e.to).map(|x| x.atomic_num == 6).unwrap_or(false));
            let is_o_acyl_sulf = adj.get(&oe.to).map(|oes| {
                oes.iter().any(|x| {
                    if x.to == a.id { return false; }
                    let oz = amap.get(&x.to).map(|y| y.atomic_num).unwrap_or(0);
                    matches!(oz, 6 | 15 | 16) && adj.get(&x.to).map(|zs| zs.iter().any(|z| z.order_x2 >= 4 && amap.get(&z.to).map(|w| w.atomic_num == 8).unwrap_or(false))).unwrap_or(false)
                })
            }).unwrap_or(false);
            if is_oxime || is_o_acyl_sulf {
                continue;
            }
        }

        let is_pyridine = nbs.iter().any(|e| e.order_x2 >= 3 && amap.get(&e.to).map(|x| x.atomic_num == 6).unwrap_or(false));
        let aniline_anchor = if !is_pyridine {
            nbs.iter().find_map(|e| {
                let nb = amap.get(&e.to)?;
                if nb.atomic_num != 6 {
                    return None;
                }
                let hit = adj.get(&nb.id).map(|xs| {
                    xs.iter().any(|x| {
                        if x.to == a.id { return false; }
                        let xz = amap.get(&x.to).map(|y| y.atomic_num).unwrap_or(0);
                        (x.order_x2 >= 3 && (xz == 6 || xz == 7)) || (x.order_x2 == 3 && (xz == 8 || xz == 16))
                    })
                }).unwrap_or(false);
                if hit { Some(e.to) } else { None }
            })
        } else {
            None
        };
        let is_aniline = aniline_anchor.is_some();
        let base = if is_pyridine {
            5.23
        } else if is_aniline {
            4.6
        } else if o_nb.is_some() {
            5.5
        } else {
            10.5
        };
        let (delta, notes) = compute_shift(a.id, &ex1, aniline_anchor, if is_aniline { Some("aniline") } else { None });
        sites.push(IonizableSite {
            atom_id: a.id,
            kind: "basic".to_string(),
            group_label: if is_pyridine {
                "吡啶氮 (共轭酸 BH⁺)"
            } else if is_aniline {
                "芳胺 (Ar-NH₃⁺)"
            } else {
                "脂肪胺 (R-NH₃⁺)"
            }
            .to_string(),
            pka: round2((base + delta).clamp(0.5, 12.5)),
            base_pka: base,
            substituent_shift: delta,
            rationale: if notes.is_empty() {
                format!("共轭酸基准 {base}")
            } else {
                format!("共轭酸基准 {base}；{}", notes.join("，"))
            },
        });
    }

    let mut active: Vec<IonizableSite> = sites.iter().filter(|s| s.pka <= 14.5).cloned().collect();
    active.sort_by(|a, b| a.pka.partial_cmp(&b.pka).unwrap_or(std::cmp::Ordering::Equal));
    let n = active.len();
    let max_charge = active.iter().filter(|s| s.kind == "basic").count() as i32;

    let mut species_labels = Vec::with_capacity(n + 1);
    for k in 0..=n {
        let chg = max_charge - k as i32;
        let chg_str = if chg == 0 {
            "中性分子 (0)".to_string()
        } else if chg > 0 {
            format!("阳离子 (+{chg})")
        } else {
            format!("阴离子 ({chg})")
        };
        if n == 0 {
            species_labels.push("中性分子 (0)".to_string());
        } else {
            let h_cnt = n - k;
            let h_part = if h_cnt > 0 { h_cnt.to_string() } else { String::new() };
            species_labels.push(format!("H{h_part}L · {chg_str}"));
        }
    }

    let compute_point = |ph: f64| -> MicrospeciesPoint {
        if n == 0 {
            return MicrospeciesPoint {
                ph,
                fractions: vec![1.0],
                net_charge: 0.0,
            };
        }
        let mut weights = vec![1.0_f64];
        let mut log_acc = 0.0_f64;
        for s in &active {
            log_acc += ph - s.pka;
            weights.push(10.0_f64.powf(log_acc.clamp(-40.0, 40.0)));
        }
        let sum: f64 = weights.iter().sum();
        let denom = if sum.abs() > 1e-18 { sum } else { 1.0 };
        let fractions: Vec<f64> = weights.iter().map(|w| round3(w / denom)).collect();
        let mut net = 0.0_f64;
        for (k, &f) in fractions.iter().enumerate() {
            net += f * (max_charge - k as i32) as f64;
        }
        MicrospeciesPoint {
            ph,
            fractions,
            net_charge: round2(net),
        }
    };

    let curve: Vec<MicrospeciesPoint> = (0..=14).map(|ph| compute_point(ph as f64)).collect();
    let p74 = compute_point(7.4);
    let mut dom_idx = 0usize;
    for i in 1..p74.fractions.len() {
        if p74.fractions[i] > p74.fractions[dom_idx] {
            dom_idx = i;
        }
    }

    let mut acidic_pkas: Vec<f64> = sites.iter().filter(|s| s.kind == "acidic").map(|s| s.pka).collect();
    acidic_pkas.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mut basic_pkas: Vec<f64> = sites.iter().filter(|s| s.kind == "basic").map(|s| s.pka).collect();
    basic_pkas.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));

    let isoelectric_point = match (acidic_pkas.first(), basic_pkas.last()) {
        (Some(&a), Some(&b)) => Some(round2((a + b) / 2.0)),
        _ => None,
    };

    sites.sort_by(|a, b| a.pka.partial_cmp(&b.pka).unwrap_or(std::cmp::Ordering::Equal));

    PkaMicrospeciesReport {
        sites,
        acidic_pkas,
        basic_pkas,
        dominant_at_ph74: DominantMicrospecies {
            label: species_labels.get(dom_idx).cloned().unwrap_or_else(|| "中性分子 (0)".to_string()),
            fraction_pct: round1(p74.fractions.get(dom_idx).copied().unwrap_or(1.0) * 100.0),
            net_charge: p74.net_charge,
        },
        species_labels,
        curve,
        isoelectric_point,
    }
}

/// Generate pKa-driven base/reagent/solvent/temperature recommendations.
pub fn recommend_reaction_conditions(graph: &ChemGraph) -> Vec<ConditionRecommendation> {
    let report = predict_pka_and_microspecies(graph);
    let mut recs = Vec::new();
    let has_halide = graph.atoms.iter().any(|a| matches!(a.atomic_num, 17 | 35 | 53));

    if report.acidic_pkas.len() >= 2 {
        let pka1 = report.acidic_pkas[0];
        let pka2 = report.acidic_pkas[1];
        recs.push(ConditionRecommendation {
            goal: "选择性单去质子化（仅成一钠盐）".to_string(),
            recommended_base_or_reagent: if pka1 < 4.5 {
                "NaHCO₃ (1.05 equiv)"
            } else {
                "K₂CO₃ (1.1 equiv)"
            }
            .to_string(),
            solvent: "MeOH / H₂O 或 无水 THF".to_string(),
            temp_range: "273–298 K (0–25 °C)".to_string(),
            rationale: format!(
                "pKa₁ = {pka1} 与 pKa₂ = {pka2} 相差 {:.1} 个单位，弱碱可定量选择性去质子化第一位点而不触及第二位点",
                pka2 - pka1
            ),
            warnings: if has_halide {
                vec!["避免使用过量金属 Na 或高温强还原体系，防止芳环 C–X 键还原脱卤".to_string()]
            } else {
                vec![]
            },
        });
        recs.push(ConditionRecommendation {
            goal: "完全双去质子化（二钠盐）".to_string(),
            recommended_base_or_reagent: "NaH (2.1 equiv) 或 NaOH (2.1 equiv)".to_string(),
            solvent: "无水 THF / DMF (配 NaH) 或 乙醇/水 (配 NaOH)".to_string(),
            temp_range: "298–333 K (25–60 °C)".to_string(),
            rationale: format!("需碱共轭酸 pKa > {:.1} 才能定量剥离第二酸性位点（pKa₂ = {pka2}）", pka2 + 2.0),
            warnings: if has_halide {
                vec!["分子含芳基卤素：NaH 优于金属 Na，可避免单电子转移 (SET) 还原脱卤副反应".to_string()]
            } else {
                vec![]
            },
        });
    } else if let Some(&pka1) = report.acidic_pkas.first() {
        recs.push(ConditionRecommendation {
            goal: "温和去质子化 / 成盐".to_string(),
            recommended_base_or_reagent: if pka1 < 5.5 {
                "NaHCO₃ / Et₃N (1.1 equiv)"
            } else if pka1 < 11.0 {
                "K₂CO₃ / Cs₂CO₃ (1.2 equiv)"
            } else {
                "NaH (1.2 equiv)"
            }
            .to_string(),
            solvent: if pka1 < 11.0 { "DMF / MeCN / THF" } else { "无水 THF" }.to_string(),
            temp_range: "273–313 K (0–40 °C)".to_string(),
            rationale: format!("测算酸性位点 pKa ≈ {pka1}，所选碱的共轭酸 pKa 至少高出 2 个数量级以确保平衡右移"),
            warnings: if has_halide {
                vec!["含卤代位点，升温超过 373 K 时需留意亲核取代或还原脱卤副反应".to_string()]
            } else {
                vec![]
            },
        });
    }

    if let Some(&bpka) = report.basic_pkas.last() {
        let target_ph = (bpka + 2.0).ceil().min(13.0) as i32;
        recs.push(ConditionRecommendation {
            goal: "游离碱游离/萃取 pH 窗口".to_string(),
            recommended_base_or_reagent: format!("水相调碱至 pH ≥ {target_ph}"),
            solvent: "EtOAc / DCM 液液萃取".to_string(),
            temp_range: "293–298 K (室温)".to_string(),
            rationale: format!("共轭酸 pKa ≈ {bpka}，水相 pH 高于 pKa + 2 时 >99% 以中性游离碱存在，萃取收率最高"),
            warnings: vec![],
        });
    }

    recs
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn tfa_stronger_than_acetic_acid() {
        let acoh = predict_pka_and_microspecies(&parse_smiles("CC(=O)O", "acoh").expect("acoh"));
        let tfa = predict_pka_and_microspecies(&parse_smiles("O=C(O)C(F)(F)F", "tfa").expect("tfa"));
        assert!((acoh.acidic_pkas[0] - 4.76).abs() < 0.05);
        assert!(tfa.acidic_pkas[0] < 0.6);
    }

    #[test]
    fn glycine_is_zwitterion_with_pi() {
        let gly = predict_pka_and_microspecies(&parse_smiles("NCC(=O)O", "gly").expect("gly"));
        assert!(gly.isoelectric_point.is_some());
        assert_eq!(gly.curve.len(), 15);
    }
}
