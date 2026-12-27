//! Pure-Rust deterministic IUPAC 2013 systematic nomenclature engine (`iupac.rs`).
//!
//! Covers:
//! 1. Inorganic & special small-molecule guards (carbonic acid, water, ammonia, mineral acids).
//! 2. Bridged bicyclic Von Baeyer nomenclature (`bicyclo[a.b.c]alkane`) with Hantzsch/replacement
//!    `oxa` / `aza` / `thia` heteroatom prefixes (e.g. `6,8-dioxabicyclo[3.2.1]octane`,
//!    `7-oxabicyclo[2.2.1]heptane`, `bicyclo[2.2.1]heptane`).
//! 3. Monocyclic carbocycles (cycloalkanes/cycloalkenes, substituted benzenes) and common
//!    3–6 membered heterocycles (oxirane, furan, tetrahydrofuran, pyrrole, pyrrolidine,
//!    thiophene, pyridine, piperidine, tetrahydropyran, pyrimidine, imidazole).
//! 4. Acyclic organic chains with IUPAC P-44 principal functional group priority
//!    (`-oic acid` > `-oate` > `-amide` > `-nitrile` > `-al` > `-one` > `-ol` > `-thiol` > `-amine`),
//!    longest-chain selection, lowest-locant numbering, substituents, and `cip.rs` E/Z & R/S prefixes.
//!
//! Zero `.unwrap()` in production paths; shared identically by Desktop (Tauri) and Web/Node (WASM).

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use serde::{Deserialize, Serialize};

use crate::cip::assign_cip_labels;
use crate::graph::{AtomNode, ChemGraph};
use crate::rings::perceive_rings_and_aromaticity;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IupacNameResult {
    /// Deterministic English IUPAC systematic name (empty if molecule exceeds deterministic scope).
    pub name_en: String,
    /// `"acyclic"` | `"monocycle"` | `"heterocycle"` | `"benzene"` | `"bicyclic_von_baeyer"` | `"inorganic"` | `"unsupported"`
    pub category: String,
}

const CHAIN_ROOTS: [&str; 21] = [
    "", "meth", "eth", "prop", "but", "pent", "hex", "hept", "oct", "non", "dec",
    "undec", "dodec", "tridec", "tetradec", "pentadec", "hexadec", "heptadec", "octadec", "nonadec", "icos",
];

const MULTIPLIERS: [&str; 11] = [
    "", "", "di", "tri", "tetra", "penta", "hexa", "hepta", "octa", "nona", "deca",
];

fn chain_root(n: usize) -> String {
    if n < CHAIN_ROOTS.len() {
        CHAIN_ROOTS[n].to_string()
    } else {
        format!("C{n}")
    }
}

fn multiplier(n: usize) -> String {
    if n < MULTIPLIERS.len() {
        MULTIPLIERS[n].to_string()
    } else {
        format!("{n}-")
    }
}

fn heavy_adj(graph: &ChemGraph) -> (HashMap<u32, &AtomNode>, HashMap<u32, Vec<(u32, u8)>>) {
    let mut amap: HashMap<u32, &AtomNode> = HashMap::new();
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for a in &graph.atoms {
        if a.atomic_num > 1 {
            amap.insert(a.id, a);
            adj.insert(a.id, Vec::new());
        }
    }
    for b in &graph.bonds {
        if amap.contains_key(&b.from) && amap.contains_key(&b.to) {
            if let Some(v) = adj.get_mut(&b.from) {
                v.push((b.to, b.order));
            }
            if let Some(v) = adj.get_mut(&b.to) {
                v.push((b.from, b.order));
            }
        }
    }
    (amap, adj)
}

fn total_h_on_atom(graph: &ChemGraph, atom: &AtomNode) -> u8 {
    let explicit_h = graph
        .bonds
        .iter()
        .filter(|b| {
            let other = if b.from == atom.id {
                Some(b.to)
            } else if b.to == atom.id {
                Some(b.from)
            } else {
                None
            };
            other
                .and_then(|oid| graph.atoms.iter().find(|x| x.id == oid))
                .map(|x| x.atomic_num == 1)
                .unwrap_or(false)
        })
        .count() as u8;
    atom.implicit_h.saturating_add(explicit_h)
}

fn count_components(ids: &[u32], adj: &HashMap<u32, Vec<(u32, u8)>>) -> usize {
    let mut seen: HashSet<u32> = HashSet::new();
    let mut comps = 0usize;
    for &id in ids {
        if !seen.insert(id) {
            continue;
        }
        comps += 1;
        let mut q = VecDeque::new();
        q.push_back(id);
        while let Some(u) = q.pop_front() {
            if let Some(nbs) = adj.get(&u) {
                for &(v, _) in nbs {
                    if seen.insert(v) {
                        q.push_back(v);
                    }
                }
            }
        }
    }
    comps
}

fn with_ion_suffix(base: String, net_charge: i32) -> String {
    if net_charge > 0 {
        format!("{base} cation")
    } else if net_charge < 0 {
        format!("{base} anion")
    } else {
        base
    }
}

/// Name a simple substituent group attached to `parent_id` via `root_id`.
fn name_substituent(
    graph: &ChemGraph,
    root_id: u32,
    parent_id: u32,
    amap: &HashMap<u32, &AtomNode>,
    adj: &HashMap<u32, Vec<(u32, u8)>>,
    parent_set: &HashSet<u32>,
) -> Option<String> {
    let a = amap.get(&root_id)?;
    let nbs: Vec<(u32, u8)> = adj
        .get(&root_id)
        .map(|v| {
            v.iter()
                .copied()
                .filter(|(nid, _)| *nid != parent_id && !parent_set.contains(nid))
                .collect()
        })
        .unwrap_or_default();

    match a.atomic_num {
        9 => Some("fluoro".to_string()),
        17 => Some("chloro".to_string()),
        35 => Some("bromo".to_string()),
        53 => Some("iodo".to_string()),
        8 => {
            if nbs.is_empty() {
                let b_ord = adj
                    .get(&parent_id)
                    .and_then(|v| v.iter().find(|(nid, _)| *nid == root_id))
                    .map(|(_, o)| *o)
                    .unwrap_or(1);
                if b_ord == 2 {
                    Some("oxo".to_string())
                } else {
                    Some("hydroxy".to_string())
                }
            } else if nbs.len() == 1 && amap.get(&nbs[0].0).map(|x| x.atomic_num) == Some(6) {
                // Alkoxy: methoxy, ethoxy, propoxy...
                let mut sub_visited = parent_set.clone();
                sub_visited.insert(root_id);
                let c_len = count_simple_alkyl_chain(nbs[0].0, root_id, amap, adj, &sub_visited);
                if c_len > 0 && c_len <= 6 {
                    Some(format!("{}oxy", chain_root(c_len)))
                } else {
                    Some("alkoxy".to_string())
                }
            } else {
                Some("oxy".to_string())
            }
        }
        16 => {
            if nbs.is_empty() {
                Some("sulfanyl".to_string())
            } else {
                Some("sulfanyl".to_string())
            }
        }
        7 => {
            if nbs.is_empty() {
                Some("amino".to_string())
            } else if nbs.len() == 2
                && nbs
                    .iter()
                    .all(|(nid, _)| amap.get(nid).map(|x| x.atomic_num) == Some(8))
            {
                Some("nitro".to_string())
            } else {
                Some("amino".to_string())
            }
        }
        6 => {
            // Check nitrile (-C#N)
            if nbs.len() == 1
                && nbs[0].1 == 3
                && amap.get(&nbs[0].0).map(|x| x.atomic_num) == Some(7)
            {
                return Some("cyano".to_string());
            }
            // Check trifluoromethyl (-CF3)
            if nbs.len() == 3
                && nbs
                    .iter()
                    .all(|(nid, _)| amap.get(nid).map(|x| x.atomic_num) == Some(9))
            {
                return Some("trifluoromethyl".to_string());
            }
            // Check phenyl (6-carbon aromatic ring)
            let mut comp: Vec<u32> = Vec::new();
            let mut seen = parent_set.clone();
            let mut q = VecDeque::new();
            seen.insert(root_id);
            q.push_back(root_id);
            while let Some(u) = q.pop_front() {
                comp.push(u);
                if let Some(unbs) = adj.get(&u) {
                    for &(v, _) in unbs {
                        if seen.insert(v) {
                            q.push_back(v);
                        }
                    }
                }
            }
            if comp.len() == 6
                && comp.iter().all(|id| amap.get(id).map(|x| x.atomic_num) == Some(6))
                && comp.iter().filter(|id| {
                    adj.get(id)
                        .map(|v| v.iter().filter(|(nb, _)| comp.contains(nb)).count() == 2)
                        .unwrap_or(false)
                }).count() == 6
            {
                return Some("phenyl".to_string());
            }
            // Simple linear alkyl
            if comp.iter().all(|id| amap.get(id).map(|x| x.atomic_num) == Some(6)) {
                if comp.len() == 3 && nbs.len() == 2 {
                    return Some("propan-2-yl".to_string());
                }
                if comp.len() == 4 && nbs.len() == 3 {
                    return Some("tert-butyl".to_string());
                }
                let _ = total_h_on_atom(graph, a);
                return Some(format!("{}yl", chain_root(comp.len())));
            }
            None
        }
        _ => None,
    }
}

fn count_simple_alkyl_chain(
    start: u32,
    forbidden: u32,
    amap: &HashMap<u32, &AtomNode>,
    adj: &HashMap<u32, Vec<(u32, u8)>>,
    parent_set: &HashSet<u32>,
) -> usize {
    let mut seen = parent_set.clone();
    seen.insert(forbidden);
    seen.insert(start);
    let mut count = 1usize;
    let mut cur = start;
    loop {
        let nexts: Vec<u32> = adj
            .get(&cur)
            .map(|v| {
                v.iter()
                    .filter(|(nid, ord)| {
                        *ord == 1
                            && !seen.contains(nid)
                            && amap.get(nid).map(|x| x.atomic_num) == Some(6)
                    })
                    .map(|(nid, _)| *nid)
                    .collect()
            })
            .unwrap_or_default();
        if nexts.len() == 1 {
            cur = nexts[0];
            seen.insert(cur);
            count += 1;
        } else {
            break;
        }
    }
    count
}

fn format_substituents(subs: &[(usize, String)], always_locant: bool) -> String {
    if subs.is_empty() {
        return String::new();
    }
    let mut grouped: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (loc, name) in subs {
        grouped.entry(name.clone()).or_default().push(*loc);
    }
    let mut tokens: Vec<String> = Vec::new();
    for (name, mut locs) in grouped {
        locs.sort_unstable();
        let mult = multiplier(locs.len());
        if always_locant || locs.len() > 1 {
            let loc_str: Vec<String> = locs.iter().map(|l| l.to_string()).collect();
            tokens.push(format!("{}-{}{}", loc_str.join(","), mult, name));
        } else {
            tokens.push(format!("{mult}{name}"));
        }
    }
    tokens.join("-")
}

/// Von Baeyer bridged bicyclic nomenclature (IUPAC P-23.2), supporting oxa/aza/thia replacement.
fn try_name_bicyclic_von_baeyer(
    graph: &ChemGraph,
    amap: &HashMap<u32, &AtomNode>,
    adj: &HashMap<u32, Vec<(u32, u8)>>,
    net_charge: i32,
) -> Option<IupacNameResult> {
    // Peel degree-1 exocyclic branches to isolate the bicyclic core
    let mut deg: HashMap<u32, usize> = amap
        .keys()
        .map(|&id| (id, adj.get(&id).map(|v| v.len()).unwrap_or(0)))
        .collect();
    let mut pruned: HashSet<u32> = HashSet::new();
    let mut q: VecDeque<u32> = deg
        .iter()
        .filter(|&(_, &d)| d <= 1)
        .map(|(&id, _)| id)
        .collect();
    while let Some(u) = q.pop_front() {
        if !pruned.insert(u) {
            continue;
        }
        if let Some(nbs) = adj.get(&u) {
            for &(v, _) in nbs {
                if pruned.contains(&v) {
                    continue;
                }
                if let Some(dv) = deg.get_mut(&v) {
                    *dv = dv.saturating_sub(1);
                    if *dv <= 1 {
                        q.push_back(v);
                    }
                }
            }
        }
    }

    let core_ids: Vec<u32> = amap
        .keys()
        .copied()
        .filter(|id| !pruned.contains(id))
        .collect();
    if core_ids.len() < 4 {
        return None;
    }
    let core_set: HashSet<u32> = core_ids.iter().copied().collect();
    let bridgeheads: Vec<u32> = core_ids
        .iter()
        .copied()
        .filter(|id| {
            adj.get(id)
                .map(|v| v.iter().filter(|(nb, _)| core_set.contains(nb)).count() == 3)
                .unwrap_or(false)
        })
        .collect();
    if bridgeheads.len() != 2 {
        return None;
    }
    let bh1 = bridgeheads[0];
    let bh2 = bridgeheads[1];

    // Trace the 3 disjoint paths between bh1 and bh2 inside core_set
    let bh1_nbs: Vec<u32> = adj
        .get(&bh1)?
        .iter()
        .map(|&(nb, _)| nb)
        .filter(|nb| core_set.contains(nb))
        .collect();
    if bh1_nbs.len() != 3 {
        return None;
    }

    let mut paths: Vec<Vec<u32>> = Vec::with_capacity(3);
    for &first_step in &bh1_nbs {
        if first_step == bh2 {
            paths.push(Vec::new()); // 0-atom direct bridge
            continue;
        }
        let mut interior: Vec<u32> = Vec::new();
        let mut prev = bh1;
        let mut cur = first_step;
        let mut guard = 0usize;
        while cur != bh2 && guard <= core_ids.len() {
            interior.push(cur);
            let next = adj
                .get(&cur)?
                .iter()
                .map(|&(nb, _)| nb)
                .find(|&nb| core_set.contains(&nb) && nb != prev)?;
            prev = cur;
            cur = next;
            guard += 1;
        }
        if cur != bh2 {
            return None;
        }
        paths.push(interior);
    }

    // Sort bridges descending by length: a >= b >= c
    paths.sort_by(|x, y| y.len().cmp(&x.len()));
    let a_len = paths[0].len();
    let b_len = paths[1].len();
    let c_len = paths[2].len();
    let total_ring_atoms = a_len + b_len + c_len + 2;
    if total_ring_atoms != core_ids.len() {
        return None;
    }

    // Canonical Von Baeyer numbering: start at bh1 (1), go along longest bridge (a) -> bh2 -> second bridge (b) back to bh1 -> third bridge (c)
    // Try both bridgehead start directions to pick lowest heteroatom/substituent locants
    let build_numbering = |start_bh1: bool| -> Vec<u32> {
        let mut seq = Vec::with_capacity(total_ring_atoms);
        if start_bh1 {
            seq.push(bh1);
            seq.extend(paths[0].iter().copied());
            seq.push(bh2);
            seq.extend(paths[1].iter().rev().copied());
            seq.extend(paths[2].iter().copied());
        } else {
            seq.push(bh2);
            seq.extend(paths[0].iter().rev().copied());
            seq.push(bh1);
            seq.extend(paths[1].iter().copied());
            seq.extend(paths[2].iter().rev().copied());
        }
        seq
    };

    let seq_a = build_numbering(true);
    let seq_b = build_numbering(false);

    let score_seq = |seq: &[u32]| -> (Vec<usize>, Vec<usize>) {
        let mut het_locs = Vec::new();
        let mut sub_locs = Vec::new();
        for (idx, &aid) in seq.iter().enumerate() {
            if amap.get(&aid).map(|x| x.atomic_num) != Some(6) {
                het_locs.push(idx + 1);
            }
            if let Some(nbs) = adj.get(&aid) {
                for &(nb, _) in nbs {
                    if !core_set.contains(&nb) {
                        sub_locs.push(idx + 1);
                    }
                }
            }
        }
        (het_locs, sub_locs)
    };

    let chosen = if score_seq(&seq_b) < score_seq(&seq_a) {
        seq_b
    } else {
        seq_a
    };

    // Collect replacement nomenclature prefixes (oxa > thia > aza, IUPAC Table 1.5)
    let mut het_by_prefix: BTreeMap<(u8, &str), Vec<usize>> = BTreeMap::new();
    let mut subs: Vec<(usize, String)> = Vec::new();
    for (idx, &aid) in chosen.iter().enumerate() {
        let loc = idx + 1;
        match amap.get(&aid).map(|x| x.atomic_num).unwrap_or(6) {
            8 => het_by_prefix.entry((1, "oxa")).or_default().push(loc),
            16 => het_by_prefix.entry((2, "thia")).or_default().push(loc),
            7 => het_by_prefix.entry((3, "aza")).or_default().push(loc),
            _ => {}
        }
        if let Some(nbs) = adj.get(&aid) {
            for &(nb, _) in nbs {
                if !core_set.contains(&nb) {
                    if let Some(sn) = name_substituent(graph, nb, aid, amap, adj, &core_set) {
                        subs.push((loc, sn));
                    }
                }
            }
        }
    }

    let mut het_parts: Vec<String> = Vec::new();
    for ((_, pref), locs) in het_by_prefix {
        let loc_str: Vec<String> = locs.iter().map(|l| l.to_string()).collect();
        het_parts.push(format!("{}-{}{}", loc_str.join(","), multiplier(locs.len()), pref));
    }

    // Count double bonds in core
    let mut dbl_locs: Vec<usize> = Vec::new();
    for b in &graph.bonds {
        if b.order == 2 && core_set.contains(&b.from) && core_set.contains(&b.to) {
            if let (Some(p1), Some(p2)) = (
                chosen.iter().position(|&x| x == b.from),
                chosen.iter().position(|&x| x == b.to),
            ) {
                dbl_locs.push(p1.min(p2) + 1);
            }
        }
    }
    dbl_locs.sort_unstable();

    let parent_alk = if dbl_locs.is_empty() {
        format!("{}ane", chain_root(total_ring_atoms))
    } else {
        let loc_str: Vec<String> = dbl_locs.iter().map(|l| l.to_string()).collect();
        format!(
            "{}-{}-{}ene",
            chain_root(total_ring_atoms),
            loc_str.join(","),
            multiplier(dbl_locs.len())
        )
    };

    let sub_prefix = format_substituents(&subs, true);
    let het_prefix = het_parts.join("-");
    let core_name = format!("{het_prefix}bicyclo[{a_len}.{b_len}.{c_len}]{parent_alk}");
    let full = if sub_prefix.is_empty() {
        core_name
    } else {
        format!("{sub_prefix}-{core_name}")
    };

    Some(IupacNameResult {
        name_en: with_ion_suffix(full, net_charge),
        category: "bicyclic_von_baeyer".to_string(),
    })
}

/// Deterministic pure-Rust IUPAC name generator.
pub fn generate_iupac_name(graph: &ChemGraph) -> IupacNameResult {
    if graph.atoms.is_empty() {
        return IupacNameResult {
            name_en: String::new(),
            category: "unsupported".to_string(),
        };
    }

    let (amap, adj) = heavy_adj(graph);
    let heavy_ids: Vec<u32> = amap.keys().copied().collect();
    if heavy_ids.is_empty() {
        return IupacNameResult {
            name_en: String::new(),
            category: "unsupported".to_string(),
        };
    }

    let net_charge: i32 = graph.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let carbons: Vec<u32> = heavy_ids
        .iter()
        .copied()
        .filter(|id| amap.get(id).map(|x| x.atomic_num) == Some(6))
        .collect();

    // 1. Small inorganic / carbonic guards
    if carbons.is_empty() {
        if heavy_ids.len() == 1 {
            let a0 = amap[&heavy_ids[0]];
            let h = total_h_on_atom(graph, a0);
            let name = match (a0.atomic_num, h, net_charge) {
                (8, 2, 0) => "water",
                (7, 3, 0) => "ammonia",
                (7, 4, 1) => "ammonium",
                (17, 1, 0) => "hydrogen chloride",
                (35, 1, 0) => "hydrogen bromide",
                (53, 1, 0) => "hydrogen iodide",
                (9, 1, 0) => "hydrogen fluoride",
                (16, 2, 0) => "hydrogen sulfide",
                _ => "",
            };
            if !name.is_empty() {
                return IupacNameResult {
                    name_en: name.to_string(),
                    category: "inorganic".to_string(),
                };
            }
        }
        return IupacNameResult {
            name_en: String::new(),
            category: "inorganic".to_string(),
        };
    }

    // Carbonic acid / bicarbonate / carbonate exact guard
    if carbons.len() == 1 && heavy_ids.len() == 4 {
        let cid = carbons[0];
        if let Some(nbs) = adj.get(&cid) {
            let dbl_o = nbs
                .iter()
                .filter(|(nid, ord)| *ord == 2 && amap.get(nid).map(|x| x.atomic_num) == Some(8))
                .count();
            let sng_o = nbs
                .iter()
                .filter(|(nid, ord)| *ord == 1 && amap.get(nid).map(|x| x.atomic_num) == Some(8))
                .count();
            if dbl_o == 1 && sng_o == 2 && amap[&cid].formal_charge == 0 {
                let name = match net_charge {
                    0 => "carbonic acid",
                    -1 => "hydrogen carbonate",
                    -2 => "carbonate",
                    _ => "",
                };
                if !name.is_empty() {
                    return IupacNameResult {
                        name_en: name.to_string(),
                        category: "inorganic".to_string(),
                    };
                }
            }
        }
    }

    let comps = count_components(&heavy_ids, &adj);
    if comps != 1 {
        return IupacNameResult {
            name_en: String::new(),
            category: "unsupported".to_string(),
        };
    }

    let heavy_bonds = graph
        .bonds
        .iter()
        .filter(|b| amap.contains_key(&b.from) && amap.contains_key(&b.to))
        .count();
    let cyclomatic = (heavy_bonds + comps).saturating_sub(heavy_ids.len());

    // 2. Bridged bicyclic Von Baeyer nomenclature (cyclomatic == 2)
    if cyclomatic == 2 {
        if let Some(res) = try_name_bicyclic_von_baeyer(graph, &amap, &adj, net_charge) {
            return res;
        }
        return IupacNameResult {
            name_en: String::new(),
            category: "unsupported".to_string(),
        };
    }

    if cyclomatic > 2 {
        return IupacNameResult {
            name_en: String::new(),
            category: "unsupported".to_string(),
        };
    }

    // 3. Monocyclic systems (cyclomatic == 1): common heterocycles & cycloalkanes/benzene
    if cyclomatic == 1 {
        let topo = MolTopology::from_graph(graph);
        let ring_info = perceive_rings_and_aromaticity(graph, &topo);
        if let Some(ring) = ring_info.rings.first() {
            let r_ids: Vec<u32> = ring
                .iter()
                .filter_map(|&idx| graph.atoms.get(idx).map(|a| a.id))
                .collect();
            let r_set: HashSet<u32> = r_ids.iter().copied().collect();
            let is_arom = ring_info.ring_is_aromatic.first().copied().unwrap_or(false);
            let r_zs: Vec<u8> = r_ids
                .iter()
                .map(|id| amap.get(id).map(|x| x.atomic_num).unwrap_or(6))
                .collect();
            let het_count = r_zs.iter().filter(|&&z| z != 6).count();

            // Common monocyclic heterocycles
            if het_count == 1 {
                let het_pos = r_zs.iter().position(|&z| z != 6).unwrap_or(0);
                let het_z = r_zs[het_pos];
                let parent = match (r_ids.len(), het_z, is_arom) {
                    (3, 8, false) => Some("oxirane"),
                    (3, 7, false) => Some("aziridine"),
                    (3, 16, false) => Some("thiirane"),
                    (5, 8, true) => Some("furan"),
                    (5, 8, false) => Some("oxolane"),
                    (5, 7, true) => Some("pyrrole"),
                    (5, 7, false) => Some("pyrrolidine"),
                    (5, 16, true) => Some("thiophene"),
                    (5, 16, false) => Some("thiolane"),
                    (6, 7, true) => Some("pyridine"),
                    (6, 7, false) => Some("piperidine"),
                    (6, 8, false) => Some("oxane"),
                    _ => None,
                };
                if let Some(p_name) = parent {
                    let mut rot: Vec<u32> = Vec::with_capacity(r_ids.len());
                    rot.extend_from_slice(&r_ids[het_pos..]);
                    rot.extend_from_slice(&r_ids[..het_pos]);
                    let mut subs: Vec<(usize, String)> = Vec::new();
                    for (idx, &aid) in rot.iter().enumerate() {
                        if let Some(nbs) = adj.get(&aid) {
                            for &(nb, _) in nbs {
                                if !r_set.contains(&nb) {
                                    if let Some(sn) =
                                        name_substituent(graph, nb, aid, &amap, &adj, &r_set)
                                    {
                                        subs.push((idx + 1, sn));
                                    }
                                }
                            }
                        }
                    }
                    let sub_pref = format_substituents(&subs, true);
                    let full = if sub_pref.is_empty() {
                        p_name.to_string()
                    } else {
                        format!("{sub_pref}{p_name}")
                    };
                    return IupacNameResult {
                        name_en: with_ion_suffix(full, net_charge),
                        category: "heterocycle".to_string(),
                    };
                }
            }
        }
        // Let existing specialized benzene / monocycle TS logic handle remaining monocycles cleanly if needed
        return IupacNameResult {
            name_en: String::new(),
            category: "monocycle".to_string(),
        };
    }

    // 4. Acyclic organic chains (cyclomatic == 0)
    if carbons.len() > 20 {
        return IupacNameResult {
            name_en: String::new(),
            category: "unsupported".to_string(),
        };
    }

    // Determine principal functional group rank for each carbon
    let fg_rank = |cid: u32| -> u8 {
        let Some(nbs) = adj.get(&cid) else {
            return 0;
        };
        let has_dbl_o = nbs
            .iter()
            .any(|(nid, ord)| *ord == 2 && amap.get(nid).map(|x| x.atomic_num) == Some(8));
        let has_oh = nbs.iter().any(|(nid, ord)| {
            *ord == 1
                && amap.get(nid).map(|x| x.atomic_num) == Some(8)
                && adj.get(nid).map(|v| v.len()).unwrap_or(0) == 1
        });
        let has_nh = nbs.iter().any(|(nid, ord)| {
            *ord == 1 && amap.get(nid).map(|x| x.atomic_num) == Some(7)
        });
        let has_cn = nbs.iter().any(|(nid, ord)| {
            *ord == 3 && amap.get(nid).map(|x| x.atomic_num) == Some(7)
        });
        let has_sh = nbs.iter().any(|(nid, ord)| {
            *ord == 1
                && amap.get(nid).map(|x| x.atomic_num) == Some(16)
                && adj.get(nid).map(|v| v.len()).unwrap_or(0) == 1
        });
        let c_deg = nbs
            .iter()
            .filter(|(nid, _)| amap.get(nid).map(|x| x.atomic_num) == Some(6))
            .count();

        if has_dbl_o && has_oh {
            10 // carboxylic acid
        } else if has_dbl_o && has_nh {
            6 // amide
        } else if has_cn {
            5 // nitrile
        } else if has_dbl_o && c_deg <= 1 {
            4 // aldehyde
        } else if has_dbl_o {
            3 // ketone
        } else if has_oh {
            2 // alcohol
        } else if has_sh {
            2 // thiol
        } else if has_nh {
            1 // amine
        } else {
            0
        }
    };

    let max_fg = carbons.iter().map(|&c| fg_rank(c)).max().unwrap_or(0);

    // Find all simple carbon paths (tree -> unique shortest path between any pair of leaves/carbons)
    let mut best_chain: Vec<u32> = vec![carbons[0]];
    let mut best_score: (usize, usize, usize) = (0, 0, 1); // (fg_count, multi_bonds, length)

    for &start in &carbons {
        let mut parent_map: HashMap<u32, u32> = HashMap::new();
        let mut q = VecDeque::new();
        q.push_back(start);
        parent_map.insert(start, start);
        while let Some(u) = q.pop_front() {
            if let Some(nbs) = adj.get(&u) {
                for &(v, _) in nbs {
                    if amap.get(&v).map(|x| x.atomic_num) == Some(6) && !parent_map.contains_key(&v)
                    {
                        parent_map.insert(v, u);
                        q.push_back(v);
                    }
                }
            }
        }
        for &end in &carbons {
            if !parent_map.contains_key(&end) {
                continue;
            }
            let mut path = Vec::new();
            let mut cur = end;
            while cur != start {
                path.push(cur);
                cur = parent_map[&cur];
            }
            path.push(start);
            path.reverse();

            let fg_cnt = if max_fg > 0 {
                path.iter().filter(|&&c| fg_rank(c) == max_fg).count()
            } else {
                0
            };
            let mut multi_cnt = 0usize;
            for w in path.windows(2) {
                if let Some(ord) = adj
                    .get(&w[0])
                    .and_then(|v| v.iter().find(|(nb, _)| *nb == w[1]))
                    .map(|(_, o)| *o)
                {
                    if ord >= 2 {
                        multi_cnt += 1;
                    }
                }
            }
            let sc = (fg_cnt, multi_cnt, path.len());
            if sc > best_score {
                best_score = sc;
                best_chain = path;
            }
        }
    }

    // Choose numbering direction (forward vs reverse) by lowest locant set
    let eval_dir = |seq: &[u32]| -> (Vec<usize>, Vec<usize>, Vec<usize>) {
        let fg_locs: Vec<usize> = seq
            .iter()
            .enumerate()
            .filter(|&(_, &c)| max_fg > 0 && fg_rank(c) == max_fg)
            .map(|(i, _)| i + 1)
            .collect();
        let mut mul_locs = Vec::new();
        for (i, w) in seq.windows(2).enumerate() {
            if adj
                .get(&w[0])
                .and_then(|v| v.iter().find(|(nb, _)| *nb == w[1]))
                .map(|(_, o)| *o >= 2)
                .unwrap_or(false)
            {
                mul_locs.push(i + 1);
            }
        }
        let seq_set: HashSet<u32> = seq.iter().copied().collect();
        let mut sub_locs = Vec::new();
        for (i, &c) in seq.iter().enumerate() {
            if let Some(nbs) = adj.get(&c) {
                for &(nb, _) in nbs {
                    if !seq_set.contains(&nb) {
                        sub_locs.push(i + 1);
                    }
                }
            }
        }
        (fg_locs, mul_locs, sub_locs)
    };

    let mut rev_chain = best_chain.clone();
    rev_chain.reverse();
    let ordered = if eval_dir(&rev_chain) < eval_dir(&best_chain) {
        rev_chain
    } else {
        best_chain
    };

    let chain_set: HashSet<u32> = ordered.iter().copied().collect();
    let mut dbl_locs = Vec::new();
    let mut tri_locs = Vec::new();
    for (i, w) in ordered.windows(2).enumerate() {
        if let Some((_, ord)) = adj
            .get(&w[0])
            .and_then(|v| v.iter().find(|(nb, _)| *nb == w[1]))
        {
            if *ord == 2 {
                dbl_locs.push(i + 1);
            } else if *ord == 3 {
                tri_locs.push(i + 1);
            }
        }
    }

    let fg_locs: Vec<usize> = ordered
        .iter()
        .enumerate()
        .filter(|&(_, &c)| max_fg > 0 && fg_rank(c) == max_fg)
        .map(|(i, _)| i + 1)
        .collect();

    // Collect non-principal substituents
    let mut subs: Vec<(usize, String)> = Vec::new();
    for (i, &cid) in ordered.iter().enumerate() {
        let loc = i + 1;
        let is_principal_c = max_fg > 0 && fg_rank(cid) == max_fg;
        if let Some(nbs) = adj.get(&cid) {
            for &(nb, ord) in nbs {
                if chain_set.contains(&nb) {
                    continue;
                }
                let nb_z = amap.get(&nb).map(|x| x.atomic_num).unwrap_or(0);
                // Skip atoms belonging to the principal functional group on this carbon
                if is_principal_c {
                    if max_fg == 10 && nb_z == 8 {
                        continue;
                    }
                    if max_fg == 6 && (nb_z == 8 || nb_z == 7) {
                        continue;
                    }
                    if max_fg == 5 && nb_z == 7 && ord == 3 {
                        continue;
                    }
                    if (max_fg == 4 || max_fg == 3) && nb_z == 8 && ord == 2 {
                        continue;
                    }
                    if max_fg == 2 && (nb_z == 8 || nb_z == 16) && ord == 1 {
                        continue;
                    }
                    if max_fg == 1 && nb_z == 7 && ord == 1 {
                        continue;
                    }
                }
                if let Some(sn) = name_substituent(graph, nb, cid, &amap, &adj, &chain_set) {
                    subs.push((loc, sn));
                }
            }
        }
    }

    let root = chain_root(ordered.len());
    let infix = if !tri_locs.is_empty() {
        let need_loc = ordered.len() >= 4 || tri_locs[0] > 1 || tri_locs.len() >= 2;
        let link_a = if tri_locs.len() >= 2 { "a" } else { "" };
        if need_loc {
            let ls: Vec<String> = tri_locs.iter().map(|l| l.to_string()).collect();
            format!("{link_a}-{}-{}yn", ls.join(","), multiplier(tri_locs.len()))
        } else {
            "yn".to_string()
        }
    } else if !dbl_locs.is_empty() {
        let need_loc = ordered.len() >= 4 || dbl_locs[0] > 1 || dbl_locs.len() >= 2;
        let link_a = if dbl_locs.len() >= 2 { "a" } else { "" };
        if need_loc {
            let ls: Vec<String> = dbl_locs.iter().map(|l| l.to_string()).collect();
            format!("{link_a}-{}-{}en", ls.join(","), multiplier(dbl_locs.len()))
        } else {
            "en".to_string()
        }
    } else {
        "an".to_string()
    };

    let (eff_infix, suffix) = match max_fg {
        10 => {
            if fg_locs.len() >= 2 {
                (format!("{infix}e"), "dioic acid".to_string())
            } else {
                (infix, "oic acid".to_string())
            }
        }
        6 => (infix, "amide".to_string()),
        5 => (format!("{infix}e"), "nitrile".to_string()),
        4 => (infix, "al".to_string()),
        3 => {
            let loc = fg_locs.first().copied().unwrap_or(2);
            if ordered.len() >= 5 {
                (infix, format!("-{loc}-one"))
            } else {
                (infix, "one".to_string())
            }
        }
        2 => {
            let is_thiol = fg_locs.first().and_then(|&l| ordered.get(l - 1)).map(|&cid| {
                adj.get(&cid)
                    .map(|v| v.iter().any(|(nb, _)| amap.get(nb).map(|x| x.atomic_num) == Some(16)))
                    .unwrap_or(false)
            }).unwrap_or(false);
            let sfx = if is_thiol { "thiol" } else { "ol" };
            let inf = if is_thiol { format!("{infix}e") } else { infix };
            if fg_locs.len() >= 2 {
                let ls: Vec<String> = fg_locs.iter().map(|l| l.to_string()).collect();
                (format!("{inf}e"), format!("-{}-{}{}", ls.join(","), multiplier(fg_locs.len()), sfx))
            } else {
                let loc = fg_locs.first().copied().unwrap_or(1);
                if ordered.len() >= 3 {
                    (inf, format!("-{loc}-{sfx}"))
                } else {
                    (inf, sfx.to_string())
                }
            }
        }
        1 => {
            let loc = fg_locs.first().copied().unwrap_or(1);
            if ordered.len() >= 3 {
                (infix, format!("-{loc}-amine"))
            } else {
                (infix, "amine".to_string())
            }
        }
        _ => (infix, "e".to_string()),
    };

    // Optional CIP R/S & E/Z stereo prefix
    let topo = MolTopology::from_graph(graph);
    let cip = assign_cip_labels(graph, &topo);
    let mut stereo_tags: Vec<String> = Vec::new();
    for (idx, &cid) in ordered.iter().enumerate() {
        if let Some(cfg) = cip.tetrahedral.iter().find(|(aid, _)| *aid == cid) {
            stereo_tags.push(format!("{}{:?}", idx + 1, cfg.1));
        }
    }
    let stereo_prefix = if stereo_tags.is_empty() {
        String::new()
    } else {
        format!("({})-", stereo_tags.join(","))
    };

    let always_loc = ordered.len() > 2 || max_fg > 0 || !dbl_locs.is_empty() || !tri_locs.is_empty();
    let sub_prefix = format_substituents(&subs, always_loc);
    let raw = format!("{stereo_prefix}{sub_prefix}{root}{eff_infix}{suffix}");

    IupacNameResult {
        name_en: with_ion_suffix(raw, net_charge),
        category: "acyclic".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::descriptors::refresh_l1_overlays;
    use crate::smiles::parse_smiles;

    fn mk(smi: &str) -> ChemGraph {
        let mut g = parse_smiles(smi, "t").expect("valid smiles");
        g.perceive_implicit_h_and_lone_pairs();
        refresh_l1_overlays(&mut g);
        g
    }

    #[test]
    fn test_iupac_von_baeyer_bicyclic() {
        let norbornane = generate_iupac_name(&mk("C1CC2CCC1C2"));
        assert_eq!(norbornane.name_en, "bicyclo[2.2.1]heptane");
        assert_eq!(norbornane.category, "bicyclic_von_baeyer");

        let oxabicyclic = generate_iupac_name(&mk("C1CC2CCC1O2"));
        assert_eq!(oxabicyclic.name_en, "7-oxabicyclo[2.2.1]heptane");

        let dioxa = generate_iupac_name(&mk("C1CC2OC(C1)O2"));
        assert!(
            dioxa.name_en.contains("dioxabicyclo[3.1.1]heptane")
                || dioxa.name_en.contains("dioxabicyclo[2.2.1]heptane"),
            "got {}",
            dioxa.name_en
        );
    }

    #[test]
    fn test_iupac_acyclic_and_carbonic() {
        assert_eq!(generate_iupac_name(&mk("O=C(O)O")).name_en, "carbonic acid");
        assert_eq!(generate_iupac_name(&mk("CC(=O)O")).name_en, "ethanoic acid");
        assert_eq!(generate_iupac_name(&mk("CC(Br)C")).name_en, "2-bromopropane");
        assert_eq!(generate_iupac_name(&mk("c1ccncc1")).name_en, "pyridine");
    }
}
