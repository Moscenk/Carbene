//! Pure-Rust stereoisomer, tautomer, resonance contributor & WL topology hash engine.
//!
//! Single source of truth for section 2 of `src/kernel/isomerAndMechanismLab.ts`.
//! Zero `.unwrap()` in production paths.

use std::collections::{HashMap, HashSet, VecDeque};

use serde::{Deserialize, Serialize};

use crate::delocalized_pi::aromatic_system_atom_ids;
use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::graph::{BondEdge, BondStereo, ChemGraph, DiagSeverity};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StereoisomerVariantCore {
    pub id: String,
    pub label: String,
    pub relationship_zh: String,
    pub descriptors_text: String,
    pub rel_energy_kj: f64,
    pub graph: ChemGraph,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TautomerVariantCore {
    pub id: String,
    pub title_zh: String,
    pub rule_zh: String,
    pub delta_g_kj: f64,
    pub boltzmann_pct: f64,
    pub formula: String,
    pub graph: ChemGraph,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResonanceVariantCore {
    pub id: String,
    pub title_zh: String,
    pub weight_pct: f64,
    pub octet_complete: bool,
    pub note_zh: String,
    pub graph: ChemGraph,
}

fn build_adj(graph: &ChemGraph) -> (HashMap<u32, usize>, HashMap<u32, Vec<(usize, u32)>>) {
    let mut atom_idx = HashMap::new();
    let mut adj: HashMap<u32, Vec<(usize, u32)>> = HashMap::new();
    for (i, a) in graph.atoms.iter().enumerate() {
        atom_idx.insert(a.id, i);
        adj.insert(a.id, Vec::new());
    }
    for (bi, b) in graph.bonds.iter().enumerate() {
        if let Some(v) = adj.get_mut(&b.from) {
            v.push((bi, b.to));
        }
        if let Some(v) = adj.get_mut(&b.to) {
            v.push((bi, b.from));
        }
    }
    (atom_idx, adj)
}

fn compute_wl_ranks(graph: &ChemGraph) -> HashMap<u32, String> {
    let (_idx, adj) = build_adj(graph);
    let aro_atoms = aromatic_system_atom_ids(graph);
    let mut sig: HashMap<u32, String> = graph
        .atoms
        .iter()
        .map(|a| (a.id, format!("{}:{}:{}", a.atomic_num, a.formal_charge, a.implicit_h)))
        .collect();
    for _ in 0..5 {
        let mut next: HashMap<u32, String> = HashMap::new();
        for a in &graph.atoms {
            let mut nbrs: Vec<String> = adj
                .get(&a.id)
                .map(|list| {
                    list.iter()
                        .map(|&(bi, to)| {
                            let ord = if aro_atoms.contains(&a.id) && aro_atoms.contains(&to) {
                                4
                            } else {
                                graph.bonds.get(bi).map(|b| b.order).unwrap_or(1)
                            };
                            let r = sig.get(&to).map(|s| s.as_str()).unwrap_or("");
                            format!("{ord}-{r}")
                        })
                        .collect()
                })
                .unwrap_or_default();
            nbrs.sort();
            let base = sig.get(&a.id).map(|s| s.as_str()).unwrap_or("");
            next.insert(a.id, format!("{base}({})", nbrs.join(",")));
        }
        sig = next;
    }
    sig
}

pub fn canonical_topology_hash_core(graph: &ChemGraph) -> String {
    let ranks = compute_wl_ranks(graph);
    let aro_atoms = aromatic_system_atom_ids(graph);
    let mut atom_tokens: Vec<String> = graph
        .atoms
        .iter()
        .map(|a| {
            let r = ranks.get(&a.id).map(|s| s.as_str()).unwrap_or("");
            format!("{}:{}:{}:{r}", a.atomic_num, a.formal_charge, a.implicit_h)
        })
        .collect();
    atom_tokens.sort();
    let mut bond_tokens: Vec<String> = graph
        .bonds
        .iter()
        .map(|b| {
            let ra = ranks.get(&b.from).map(|s| s.as_str()).unwrap_or("");
            let rb = ranks.get(&b.to).map(|s| s.as_str()).unwrap_or("");
            let (lo, hi) = if ra <= rb { (ra, rb) } else { (rb, ra) };
            let ord = if aro_atoms.contains(&b.from) && aro_atoms.contains(&b.to) { 4 } else { b.order };
            format!("{ord}:{lo}~{hi}")
        })
        .collect();
    bond_tokens.sort();
    format!("{}#{}", atom_tokens.join("|"), bond_tokens.join("|"))
}

fn is_bond_in_small_or_aromatic_ring(
    graph: &ChemGraph,
    aro_atoms: &HashSet<u32>,
    adj: &HashMap<u32, Vec<(usize, u32)>>,
    bond: &BondEdge,
    max_ring: usize,
) -> bool {
    if aro_atoms.contains(&bond.from) && aro_atoms.contains(&bond.to) {
        return true;
    }
    let mut visited: HashSet<u32> = HashSet::new();
    visited.insert(bond.from);
    let mut q: VecDeque<(u32, usize)> = VecDeque::new();
    q.push_back((bond.from, 0));
    while let Some((cur, dist)) = q.pop_front() {
        if dist >= max_ring.saturating_sub(1) {
            continue;
        }
        let Some(edges) = adj.get(&cur) else { continue };
        for &(bi, to) in edges {
            let Some(eb) = graph.bonds.get(bi) else { continue };
            if eb.id == bond.id {
                continue;
            }
            if to == bond.to {
                return true;
            }
            if visited.insert(to) {
                q.push_back((to, dist + 1));
            }
        }
    }
    false
}

pub fn enumerate_stereoisomers_core(graph: &ChemGraph) -> Vec<StereoisomerVariantCore> {
    if graph.atoms.is_empty() {
        return Vec::new();
    }
    let (atom_idx, adj) = build_adj(graph);
    let aro_atoms = crate::delocalized_pi::aromatic_system_atom_ids(graph);
    let ranks = compute_wl_ranks(graph);

    let mut chiral_atoms: Vec<(u32, u32)> = Vec::new();
    for a in &graph.atoms {
        if !matches!(a.atomic_num, 6 | 7 | 14 | 15 | 16) {
            continue;
        }
        let nbrs = adj.get(&a.id).map(|v| v.as_slice()).unwrap_or(&[]);
        if nbrs.iter().any(|&(bi, _)| graph.bonds.get(bi).is_some_and(|b| b.order > 1)) {
            continue;
        }
        if a.implicit_h > 1 {
            continue;
        }
        let total_sub = nbrs.len() + if a.implicit_h == 1 { 1 } else { 0 };
        if total_sub != 4 {
            continue;
        }
        let mut sigs: HashSet<String> = HashSet::new();
        for &(bi, to) in nbrs {
            let ord = graph.bonds.get(bi).map(|b| b.order).unwrap_or(1);
            let r = ranks.get(&to).map(|s| s.as_str()).unwrap_or("");
            sigs.insert(format!("{ord}:{r}"));
        }
        if a.implicit_h == 1 {
            sigs.insert("1:H_imp".to_string());
        }
        if sigs.len() == 4 {
            if let Some(&(bi, _)) = nbrs.last() {
                if let Some(tb) = graph.bonds.get(bi) {
                    chiral_atoms.push((a.id, tb.id));
                }
            }
        }
    }

    let mut stereo_dbs: Vec<(u32, u32, u32, Option<(u32, u32)>)> = Vec::new();
    for b in &graph.bonds {
        if b.order != 2 || is_bond_in_small_or_aromatic_ring(graph, &aro_atoms, &adj, b, 7) {
            continue;
        }
        let (Some(&i1), Some(&i2)) = (atom_idx.get(&b.from), atom_idx.get(&b.to)) else {
            continue;
        };
        let (Some(a1), Some(a2)) = (graph.atoms.get(i1), graph.atoms.get(i2)) else {
            continue;
        };
        if a1.atomic_num != 6 || a2.atomic_num != 6 {
            continue;
        }
        let n1: Vec<(usize, u32)> = adj
            .get(&a1.id)
            .map(|v| v.iter().copied().filter(|&(bi, _)| graph.bonds.get(bi).is_some_and(|x| x.id != b.id)).collect())
            .unwrap_or_default();
        let n2: Vec<(usize, u32)> = adj
            .get(&a2.id)
            .map(|v| v.iter().copied().filter(|&(bi, _)| graph.bonds.get(bi).is_some_and(|x| x.id != b.id)).collect())
            .unwrap_or_default();
        let distinct_side = |list: &[(usize, u32)], imp_h: u8| -> bool {
            let ih = imp_h as usize;
            if list.len() + ih != 2 {
                return false;
            }
            if list.len() == 2 {
                ranks.get(&list[0].1) != ranks.get(&list[1].1)
            } else {
                list.len() == 1 && ih == 1
            }
        };
        if distinct_side(&n1, a1.implicit_h) && distinct_side(&n2, a2.implicit_h) {
            let right_sub = n2.first().and_then(|&(bi, _)| graph.bonds.get(bi).map(|rb| (rb.from, rb.to)));
            stereo_dbs.push((b.id, b.from, b.to, right_sub));
        }
    }

    let c_lim = chiral_atoms.len().min(3);
    let d_lim = stereo_dbs.len().min(2);
    if c_lim + d_lim == 0 {
        return vec![StereoisomerVariantCore {
            id: "iso-0".into(),
            label: "非手性 / 无顺反异构构型".into(),
            relationship_zh: "当前分子无手性中心或 E/Z 双键".into(),
            descriptors_text: "非手性对称结构".into(),
            rel_energy_kj: 0.0,
            graph: graph.clone(),
        }];
    }

    let total = (1usize << (c_lim + d_lim)).min(16);
    let mut variants = Vec::with_capacity(total);
    for mask in 0..total {
        let mut g = graph.clone();
        let mut desc_parts: Vec<String> = Vec::new();
        let mut steric_kj = 0.0f64;
        let mut inv_c = 0usize;
        let mut flip_d = 0usize;

        for ci in 0..c_lim {
            let bit = (mask >> ci) & 1;
            inv_c += bit;
            let (aid, bid) = chiral_atoms[ci];
            if let Some(b) = g.bonds.iter_mut().find(|x| x.id == bid) {
                b.stereo = if bit == 0 { BondStereo::Wedge } else { BondStereo::Dash };
            }
            desc_parts.push(format!("C#{aid} ({})", if bit == 0 { "R" } else { "S" }));
            steric_kj += (bit as f64) * 0.4;
        }

        for di in 0..d_lim {
            let bit = (mask >> (c_lim + di)) & 1;
            flip_d += bit;
            let (bid, b_from, b_to, right_sub) = stereo_dbs[di];
            if bit == 1 {
                if let Some((rf, rt)) = right_sub {
                    let sub_atom_id = if rf == b_to { rt } else { rf };
                    let a1_pos = g.atoms.iter().find(|a| a.id == b_from).map(|a| a.pos_2d);
                    let a2_pos = g.atoms.iter().find(|a| a.id == b_to).map(|a| a.pos_2d);
                    if let (Some(p1), Some(p2)) = (a1_pos, a2_pos) {
                        let mut g_adj: HashMap<u32, Vec<u32>> = HashMap::new();
                        for gb in &g.bonds {
                            g_adj.entry(gb.from).or_default().push(gb.to);
                            g_adj.entry(gb.to).or_default().push(gb.from);
                        }
                        let mut sub_ids: HashSet<u32> = HashSet::new();
                        sub_ids.insert(sub_atom_id);
                        let mut q = VecDeque::new();
                        q.push_back(sub_atom_id);
                        while let Some(cur) = q.pop_front() {
                            if let Some(nbs) = g_adj.get(&cur) {
                                for &nb in nbs {
                                    if nb == b_to || nb == b_from {
                                        continue;
                                    }
                                    if sub_ids.insert(nb) {
                                        q.push_back(nb);
                                    }
                                }
                            }
                        }
                        let vx = p2[0] - p1[0];
                        let vy = p2[1] - p1[1];
                        let v2 = (vx * vx + vy * vy).max(1.0);
                        for a in &mut g.atoms {
                            if sub_ids.contains(&a.id) {
                                let wx = a.pos_2d[0] - p1[0];
                                let wy = a.pos_2d[1] - p1[1];
                                let proj = (wx * vx + wy * vy) / v2;
                                let px = p1[0] + proj * vx;
                                let py = p1[1] + proj * vy;
                                a.pos_2d = [2.0 * px - a.pos_2d[0], 2.0 * py - a.pos_2d[1]];
                            }
                        }
                    }
                }
            }
            desc_parts.push(format!("C=C#{bid} ({})", if bit == 0 { "E" } else { "Z" }));
            if bit == 1 {
                steric_kj += 4.2;
            }
        }

        let rel = if mask == 0 {
            "基准参考构型"
        } else if inv_c == c_lim && c_lim > 0 && flip_d == 0 {
            "对映异构体 (Enantiomer)"
        } else if c_lim == 0 && flip_d > 0 {
            "顺反几何异构体 (E/Z)"
        } else {
            "非对映异构体 (Diastereomer)"
        };
        let desc = desc_parts.join(" · ");
        variants.push(StereoisomerVariantCore {
            id: format!("iso-{mask}"),
            label: format!("异构体 #{} · {}", mask + 1, desc_parts.join(", ")),
            relationship_zh: rel.into(),
            descriptors_text: desc,
            rel_energy_kj: (steric_kj * 10.0).round() / 10.0,
            graph: g,
        });
    }
    variants
}

pub fn enumerate_tautomers_core(graph: &ChemGraph) -> Vec<TautomerVariantCore> {
    if graph.atoms.is_empty() {
        return Vec::new();
    }
    let mut results = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    seen.insert(canonical_topology_hash_core(graph));
    results.push(TautomerVariantCore {
        id: "taut-0".into(),
        title_zh: "原始画布互变异构形式".into(),
        rule_zh: "基准输入结构".into(),
        delta_g_kj: 0.0,
        boltzmann_pct: 100.0,
        formula: compute_summary(graph).formula,
        graph: graph.clone(),
    });

    let mut try_add = |mut g: ChemGraph, title: &str, rule: &str, dg: f64| {
        refresh_l1_overlays(&mut g);
        if g.overlays.diagnostics.iter().any(|d| d.severity == DiagSeverity::Error) {
            return;
        }
        let h = canonical_topology_hash_core(&g);
        if seen.insert(h) {
            results.push(TautomerVariantCore {
                id: format!("taut-{}", results.len()),
                title_zh: title.into(),
                rule_zh: rule.into(),
                delta_g_kj: dg,
                boltzmann_pct: 0.0,
                formula: compute_summary(&g).formula,
                graph: g,
            });
        }
    };

    let (atom_idx, adj) = build_adj(graph);

    // 1. Keto -> Enol
    for co in &graph.bonds {
        if co.order != 2 {
            continue;
        }
        let (Some(&i1), Some(&i2)) = (atom_idx.get(&co.from), atom_idx.get(&co.to)) else { continue };
        let (a1, a2) = (&graph.atoms[i1], &graph.atoms[i2]);
        let (c_at, o_at) = if a1.atomic_num == 6 && a2.atomic_num == 8 {
            (a1, a2)
        } else if a2.atomic_num == 6 && a1.atomic_num == 8 {
            (a2, a1)
        } else {
            continue;
        };
        if adj.get(&o_at.id).map(|v| v.len()).unwrap_or(0) != 1 {
            continue;
        }
        let Some(c_edges) = adj.get(&c_at.id) else { continue };
        for &(ae_bi, alpha_id) in c_edges {
            let Some(ae) = graph.bonds.get(ae_bi) else { continue };
            if ae.order != 1 {
                continue;
            }
            let Some(&ai) = atom_idx.get(&alpha_id) else { continue };
            let alpha_c = &graph.atoms[ai];
            if alpha_c.atomic_num != 6 || alpha_c.implicit_h < 1 {
                continue;
            }
            let mut g = graph.clone();
            if let Some(b) = g.bonds.iter_mut().find(|x| x.id == co.id) { b.order = 1; }
            if let Some(b) = g.bonds.iter_mut().find(|x| x.id == ae.id) { b.order = 2; }
            if let Some(a) = g.atoms.iter_mut().find(|x| x.id == o_at.id) { a.implicit_h = a.implicit_h.saturating_add(1); }
            if let Some(a) = g.atoms.iter_mut().find(|x| x.id == alpha_c.id) { a.implicit_h = a.implicit_h.saturating_sub(1); }
            let is_beta_dicarb = adj.get(&alpha_c.id).is_some_and(|list| {
                list.iter().any(|&(_, nb_id)| {
                    nb_id != c_at.id
                        && adj.get(&nb_id).is_some_and(|nl| {
                            nl.iter().any(|&(xbi, xto)| {
                                graph.bonds.get(xbi).is_some_and(|xb| xb.order == 2)
                                    && atom_idx.get(&xto).is_some_and(|&xi| graph.atoms[xi].atomic_num == 8)
                            })
                        })
                })
            });
            try_add(g, "烯醇式 (Enol)", "酮–烯醇质子 1,3-迁移", if is_beta_dicarb { -2.5 } else { 18.5 });
        }
    }

    // 2. Enol -> Keto
    for cc in &graph.bonds {
        if cc.order != 2 {
            continue;
        }
        for (c_oh_id, c_other_id) in [(cc.from, cc.to), (cc.to, cc.from)] {
            let (Some(&ioh), Some(&ioth)) = (atom_idx.get(&c_oh_id), atom_idx.get(&c_other_id)) else { continue };
            if graph.atoms[ioh].atomic_num != 6 || graph.atoms[ioth].atomic_num != 6 {
                continue;
            }
            let Some(oh_edges) = adj.get(&c_oh_id) else { continue };
            for &(co_bi, o_id) in oh_edges {
                let Some(co_b) = graph.bonds.get(co_bi) else { continue };
                if co_b.order != 1 { continue; }
                let Some(&oi) = atom_idx.get(&o_id) else { continue };
                let o_at = &graph.atoms[oi];
                if o_at.atomic_num != 8 || o_at.implicit_h < 1 || adj.get(&o_id).map(|v| v.len()).unwrap_or(0) != 1 {
                    continue;
                }
                let mut g = graph.clone();
                if let Some(b) = g.bonds.iter_mut().find(|x| x.id == cc.id) { b.order = 1; }
                if let Some(b) = g.bonds.iter_mut().find(|x| x.id == co_b.id) { b.order = 2; }
                if let Some(a) = g.atoms.iter_mut().find(|x| x.id == o_id) { a.implicit_h = a.implicit_h.saturating_sub(1); }
                if let Some(a) = g.atoms.iter_mut().find(|x| x.id == c_other_id) { a.implicit_h = a.implicit_h.saturating_add(1); }
                try_add(g, "酮式 (Keto)", "烯醇–酮互变（热力学优势）", -18.5);
            }
        }
    }

    // 3. Amide -> Imidic acid
    for co in &graph.bonds {
        if co.order != 2 { continue; }
        let (Some(&i1), Some(&i2)) = (atom_idx.get(&co.from), atom_idx.get(&co.to)) else { continue };
        let (a1, a2) = (&graph.atoms[i1], &graph.atoms[i2]);
        let (c_at, o_at) = if a1.atomic_num == 6 && a2.atomic_num == 8 { (a1, a2) }
            else if a2.atomic_num == 6 && a1.atomic_num == 8 { (a2, a1) } else { continue };
        let Some(ce) = adj.get(&c_at.id) else { continue };
        for &(cn_bi, n_id) in ce {
            let Some(cn_b) = graph.bonds.get(cn_bi) else { continue };
            if cn_b.order != 1 { continue; }
            let Some(&ni) = atom_idx.get(&n_id) else { continue };
            if graph.atoms[ni].atomic_num != 7 || graph.atoms[ni].implicit_h < 1 { continue; }
            let mut g = graph.clone();
            if let Some(b) = g.bonds.iter_mut().find(|x| x.id == co.id) { b.order = 1; }
            if let Some(b) = g.bonds.iter_mut().find(|x| x.id == cn_b.id) { b.order = 2; }
            if let Some(a) = g.atoms.iter_mut().find(|x| x.id == o_at.id) { a.implicit_h = a.implicit_h.saturating_add(1); }
            if let Some(a) = g.atoms.iter_mut().find(|x| x.id == n_id) { a.implicit_h = a.implicit_h.saturating_sub(1); }
            try_add(g, "亚胺酸 / 亚胺醇式 (Imidic Acid)", "酰胺–亚胺酸质子迁移", 22.0);
        }
    }

    // 4. Imine -> Enamine
    for cn in &graph.bonds {
        if cn.order != 2 { continue; }
        let (Some(&i1), Some(&i2)) = (atom_idx.get(&cn.from), atom_idx.get(&cn.to)) else { continue };
        let (a1, a2) = (&graph.atoms[i1], &graph.atoms[i2]);
        let (c_at, n_at) = if a1.atomic_num == 6 && a2.atomic_num == 7 { (a1, a2) }
            else if a2.atomic_num == 6 && a1.atomic_num == 7 { (a2, a1) } else { continue };
        let Some(ce) = adj.get(&c_at.id) else { continue };
        for &(ae_bi, aid) in ce {
            let Some(ae) = graph.bonds.get(ae_bi) else { continue };
            if ae.order != 1 { continue; }
            let Some(&ai) = atom_idx.get(&aid) else { continue };
            if graph.atoms[ai].atomic_num != 6 || graph.atoms[ai].implicit_h < 1 { continue; }
            let mut g = graph.clone();
            if let Some(b) = g.bonds.iter_mut().find(|x| x.id == cn.id) { b.order = 1; }
            if let Some(b) = g.bonds.iter_mut().find(|x| x.id == ae.id) { b.order = 2; }
            if let Some(a) = g.atoms.iter_mut().find(|x| x.id == n_at.id) { a.implicit_h = a.implicit_h.saturating_add(1); }
            if let Some(a) = g.atoms.iter_mut().find(|x| x.id == aid) { a.implicit_h = a.implicit_h.saturating_sub(1); }
            try_add(g, "烯胺式 (Enamine)", "亚胺–烯胺质子迁移", 11.5);
        }
    }

    let rt = 8.31446e-3 * 298.15;
    let min_g = results.iter().map(|r| r.delta_g_kj).fold(f64::INFINITY, f64::min);
    let weights: Vec<f64> = results.iter().map(|r| (-(r.delta_g_kj - min_g) / rt).exp()).collect();
    let sum_w: f64 = weights.iter().sum::<f64>().max(1e-12);
    for (r, w) in results.iter_mut().zip(weights) {
        r.boltzmann_pct = ((w / sum_w) * 1000.0).round() / 10.0;
    }
    results
}

pub fn enumerate_resonance_structures_core(graph: &ChemGraph) -> Vec<ResonanceVariantCore> {
    if graph.atoms.is_empty() {
        return Vec::new();
    }
    let mut results = vec![ResonanceVariantCore {
        id: "res-0".into(),
        title_zh: "主共振贡献式 (基准路易斯结构)".into(),
        weight_pct: 100.0,
        octet_complete: true,
        note_zh: "电荷分离最小、八隅体最完整的主导共振式".into(),
        graph: graph.clone(),
    }];
    let (atom_idx, adj) = build_adj(graph);

    // 1. Anionic / Lone-pair π-delocalization
    for dbl in &graph.bonds {
        if dbl.order != 2 { continue; }
        for (mid_id, end_y_id) in [(dbl.from, dbl.to), (dbl.to, dbl.from)] {
            let Some(&yi) = atom_idx.get(&end_y_id) else { continue };
            let end_y = &graph.atoms[yi];
            let Some(me) = adj.get(&mid_id) else { continue };
            for &(ne_bi, z_id) in me {
                let Some(ne) = graph.bonds.get(ne_bi) else { continue };
                if ne.id == dbl.id || ne.order != 1 { continue; }
                let Some(&zi) = atom_idx.get(&z_id) else { continue };
                let z = &graph.atoms[zi];
                if z.formal_charge == -1 || (z.lone_pairs > 0 && matches!(z.atomic_num, 7 | 8 | 16)) {
                    let mut g = graph.clone();
                    if let Some(b) = g.bonds.iter_mut().find(|x| x.id == dbl.id) { b.order = 1; }
                    if let Some(b) = g.bonds.iter_mut().find(|x| x.id == ne.id) { b.order = 2; }
                    if let Some(gy) = g.atoms.iter_mut().find(|x| x.id == end_y.id) {
                        gy.formal_charge = gy.formal_charge.saturating_sub(1);
                        gy.lone_pairs = gy.lone_pairs.saturating_add(1);
                    }
                    let mut gz_fc = 0i8;
                    if let Some(gz) = g.atoms.iter_mut().find(|x| x.id == z.id) {
                        gz.formal_charge = gz.formal_charge.saturating_add(1);
                        gz.lone_pairs = gz.lone_pairs.saturating_sub(1);
                        gz_fc = gz.formal_charge;
                    }
                    let same_el = end_y.atomic_num == z.atomic_num;
                    let sym_y = element_by_num(end_y.atomic_num).symbol;
                    let sym_z = element_by_num(z.atomic_num).symbol;
                    results.push(ResonanceVariantCore {
                        id: format!("res-{}", results.len()),
                        title_zh: if same_el {
                            "等价负电荷离域共振式".into()
                        } else {
                            format!("两性电荷分离共振式 ({sym_y}⁻ / {sym_z}{})", if gz_fc > 0 { "⁺" } else { "" })
                        },
                        weight_pct: if same_el { 50.0 } else if z.formal_charge == -1 { 40.0 } else { 18.0 },
                        octet_complete: true,
                        note_zh: if same_el {
                            "完全等价共振杂化，键级 1.5、负电荷均分".into()
                        } else {
                            "孤对电子向 π* 反键轨道离域，降低亲核/羰基反应能垒".into()
                        },
                        graph: g,
                    });
                }
            }
        }
    }

    // 2. Carbonyl dipolar polarization resonance
    for b in &graph.bonds {
        if b.order != 2 { continue; }
        let (Some(&i1), Some(&i2)) = (atom_idx.get(&b.from), atom_idx.get(&b.to)) else { continue };
        let (a1, a2) = (&graph.atoms[i1], &graph.atoms[i2]);
        let (c_at, o_at) = if a1.atomic_num == 6 && matches!(a2.atomic_num, 7 | 8) { (a1, a2) }
            else if a2.atomic_num == 6 && matches!(a1.atomic_num, 7 | 8) { (a2, a1) } else { continue };
        let mut g = graph.clone();
        if let Some(gb) = g.bonds.iter_mut().find(|x| x.id == b.id) { gb.order = 1; }
        if let Some(gc) = g.atoms.iter_mut().find(|x| x.id == c_at.id) {
            gc.formal_charge = gc.formal_charge.saturating_add(1);
        }
        if let Some(go) = g.atoms.iter_mut().find(|x| x.id == o_at.id) {
            go.formal_charge = go.formal_charge.saturating_sub(1);
            go.lone_pairs = go.lone_pairs.saturating_add(1);
        }
        results.push(ResonanceVariantCore {
            id: format!("res-{}", results.len()),
            title_zh: "偶极极化共振式 (C⁺–O⁻ / C⁺–N⁻)".into(),
            weight_pct: 12.0,
            octet_complete: false,
            note_zh: "解释羰基碳 δ⁺ 亲电性的关键次级共振式".into(),
            graph: g,
        });
        break;
    }

    // 3. Aromatic Kekulé alternating single/double bond flip
    let aro_atoms = crate::delocalized_pi::aromatic_system_atom_ids(graph);
    let aro_count = graph
        .bonds
        .iter()
        .filter(|b| b.order == 4 || (aro_atoms.contains(&b.from) && aro_atoms.contains(&b.to)))
        .count();
    if aro_count >= 6 {
        let mut g = graph.clone();
        let mut flipped = 0usize;
        for b in &mut g.bonds {
            let both_ar = aro_atoms.contains(&b.from) && aro_atoms.contains(&b.to);
            if both_ar || b.order == 4 {
                if b.order == 1 { b.order = 2; flipped += 1; }
                else if b.order == 2 { b.order = 1; flipped += 1; }
            }
        }
        if flipped >= 4 {
            results.push(ResonanceVariantCore {
                id: format!("res-{}", results.len()),
                title_zh: "Kekulé 芳环交替共轭共振式".into(),
                weight_pct: 50.0,
                octet_complete: true,
                note_zh: "芳香 6π 电子完全离域均化为 1.5 级芳环键".into(),
                graph: g,
            });
        }
    }

    if results.len() > 1 {
        let sec_sum: f64 = results.iter().skip(1).map(|r| r.weight_pct).sum();
        results[0].weight_pct = (100.0 - sec_sum.min(75.0)).max(25.0);
        let tot: f64 = results.iter().map(|r| r.weight_pct).sum::<f64>().max(1e-9);
        for r in &mut results {
            r.weight_pct = ((r.weight_pct / tot) * 1000.0).round() / 10.0;
        }
    }
    results
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonical_hash_is_kekule_invariant() {
        let g1 = crate::smiles::parse_smiles("COc1cccc(Nc2cccc(C(F)(F)F)c2)c1", "k1").expect("parse k1");
        let mut g2 = g1.clone();
        let aro_set = aromatic_system_atom_ids(&g1);
        for b in &mut g2.bonds {
            if aro_set.contains(&b.from) && aro_set.contains(&b.to) {
                if b.order == 1 { b.order = 2; }
                else if b.order == 2 { b.order = 1; }
            }
        }
        assert_eq!(canonical_topology_hash_core(&g1), canonical_topology_hash_core(&g2));
    }
}
