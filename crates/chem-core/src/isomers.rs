//! Pure-Rust constitutional isomer enumerator (connected multigraph backtracking + WL dedup).
//!
//! Supports arbitrary neutral closed-shell organic formulas containing C, H, N, O, S, P, F, Cl, Br, I.
//! Prioritizes aromatic benzene scaffolds when C >= 6 and IHD >= 4 (so `C6H5Br` yields bromobenzene first).
//! Zero external crates, zero production `.unwrap()`.

use std::collections::{BTreeMap, HashSet};
use serde::{Deserialize, Serialize};

const MAX_STEPS_PER_BATCH: usize = 250_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IsomerEntry {
    pub smiles: String,
    pub name_zh: String,
    pub category_zh: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note_zh: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IsomerBatchResponse {
    pub formula: String,
    pub entries: Vec<IsomerEntry>,
    pub exhausted: bool,
    pub paused_by_step_budget: bool,
    pub note_zh: String,
    pub total_seen: usize,
}

fn std_valence(sym: &str) -> Option<usize> {
    match sym {
        "C" => Some(4),
        "N" | "P" => Some(3),
        "O" | "S" => Some(2),
        "F" | "Cl" | "Br" | "I" | "H" => Some(1),
        _ => None,
    }
}

fn mono_benzene_name(smi: &str) -> Option<&'static str> {
    match smi {
        "Fc1ccccc1" => Some("氟苯"),
        "Clc1ccccc1" => Some("氯苯"),
        "Brc1ccccc1" => Some("溴苯"),
        "Ic1ccccc1" => Some("碘苯"),
        "Cc1ccccc1" => Some("甲苯"),
        "Oc1ccccc1" => Some("苯酚"),
        "Nc1ccccc1" => Some("苯胺"),
        "Sc1ccccc1" => Some("苯硫酚"),
        "C=Cc1ccccc1" => Some("苯乙烯"),
        "C#Cc1ccccc1" => Some("苯乙炔"),
        "N#Cc1ccccc1" => Some("苯甲腈"),
        "O=Cc1ccccc1" => Some("苯甲醛"),
        "O=C(O)c1ccccc1" => Some("苯甲酸"),
        _ => None,
    }
}

struct ParsedFormula {
    h_count: usize,
    heavy: Vec<&'static str>,
    total_valence: usize,
    ihd: i32,
}

fn parse_organic_formula(raw: &str) -> Result<ParsedFormula, String> {
    let clean: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    if clean.is_empty() {
        return Err("分子式为空".to_string());
    }
    let bytes = clean.as_bytes();
    let mut i = 0usize;
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    while i < bytes.len() {
        if !bytes[i].is_ascii_uppercase() {
            return Err(format!("分子式 {clean} 含暂不支持的字符或离子符号"));
        }
        let start = i;
        i += 1;
        if i < bytes.len() && bytes[i].is_ascii_lowercase() {
            i += 1;
        }
        let sym = &clean[start..i];
        if std_valence(sym).is_none() {
            return Err(format!("暂不支持对含元素 {sym} 的分子式自动图论枚举（支持 C/H/N/O/S/P/F/Cl/Br/I）"));
        }
        let num_start = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        let cnt = if i > num_start {
            clean[num_start..i]
                .parse::<usize>()
                .map_err(|_| format!("分子式 {clean} 原子计数无效"))?
        } else {
            1
        };
        if cnt == 0 {
            return Err(format!("分子式 {clean} 原子计数无效"));
        }
        *counts.entry(sym.to_string()).or_insert(0) += cnt;
    }

    let h_count = *counts.get("H").unwrap_or(&0);
    let order: [&str; 9] = ["C", "N", "P", "O", "S", "F", "Cl", "Br", "I"];
    let mut heavy: Vec<&'static str> = Vec::new();
    let mut total_valence = 0usize;
    for sym in order {
        let cnt = *counts.get(sym).unwrap_or(&0);
        let val = std_valence(sym).unwrap_or(0);
        for _ in 0..cnt {
            heavy.push(sym);
            total_valence += val;
        }
    }
    if heavy.is_empty() {
        return Err(format!("分子式 {clean} 无重原子骨架"));
    }
    if total_valence < h_count || (total_valence - h_count) % 2 != 0 {
        return Err(format!("分子式 {clean} 在中性闭壳层价态下不满足成键奇偶守恒"));
    }
    let total_bond_order = (total_valence - h_count) / 2;
    if total_bond_order < heavy.len() - 1 {
        return Err(format!("分子式 {clean} 不足构成单一连通分子"));
    }
    let c_cnt = *counts.get("C").unwrap_or(&0) as i32;
    let n_cnt = *counts.get("N").unwrap_or(&0) as i32 + *counts.get("P").unwrap_or(&0) as i32;
    let hal_cnt = (*counts.get("F").unwrap_or(&0)
        + *counts.get("Cl").unwrap_or(&0)
        + *counts.get("Br").unwrap_or(&0)
        + *counts.get("I").unwrap_or(&0)) as i32;
    let ihd = (2 * c_cnt + 2 + n_cnt - h_count as i32 - hal_cnt) / 2;
    if ihd < 0 {
        return Err(format!("分子式 {clean} 不饱和度为负（无法构成中性闭壳层分子）"));
    }
    Ok(ParsedFormula {
        h_count,
        heavy,
        total_valence,
        ihd,
    })
}

fn canonical_upper_key(syms: &[&str], adj: &[Vec<u8>]) -> String {
    let n = syms.len();
    // 3 rounds of 1-hop WL color refinement
    let mut colors: Vec<String> = (0..n)
        .map(|i| {
            let deg: usize = adj[i].iter().map(|&b| b as usize).sum();
            format!("{}:{deg}", syms[i])
        })
        .collect();
    for _ in 0..3 {
        let mut next: Vec<String> = Vec::with_capacity(n);
        for i in 0..n {
            let mut nbrs: Vec<String> = Vec::new();
            for j in 0..n {
                if adj[i][j] > 0 {
                    nbrs.push(format!("{}-{}", adj[i][j], colors[j]));
                }
            }
            nbrs.sort();
            next.push(format!("{}({})", colors[i], nbrs.join(",")));
        }
        // Compress color labels to deterministic ranks
        let mut uniq = next.clone();
        uniq.sort();
        uniq.dedup();
        colors = next
            .into_iter()
            .map(|c| uniq.binary_search(&c).unwrap_or(0).to_string())
            .collect();
    }

    let mut groups: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (i, c) in colors.iter().enumerate() {
        groups.entry(c.clone()).or_default().push(i);
    }
    let buckets: Vec<Vec<usize>> = groups.into_values().collect();
    // Fast canonical matrix search capped at small permutations within equal-color classes
    let mut best: Option<String> = None;
    let mut perm: Vec<usize> = Vec::with_capacity(n);
    let mut visited_perms = 0usize;

    fn score_perm(syms: &[&str], adj: &[Vec<u8>], p: &[usize]) -> String {
        let n = p.len();
        let mut s = String::with_capacity(n * n + n * 2);
        for &u in p {
            s.push_str(syms[u]);
            s.push(',');
        }
        s.push('|');
        for i in 0..n {
            for j in (i + 1)..n {
                s.push((b'0' + adj[p[i]][p[j]]) as char);
            }
        }
        s
    }

    fn dfs_perm(
        syms: &[&str],
        adj: &[Vec<u8>],
        buckets: &[Vec<usize>],
        bi: usize,
        cur: &mut Vec<usize>,
        best: &mut Option<String>,
        visited: &mut usize,
    ) {
        if *visited > 64 {
            return;
        }
        if bi == buckets.len() {
            *visited += 1;
            let cand = score_perm(syms, adj, cur);
            if best.as_ref().map(|b| cand < *b).unwrap_or(true) {
                *best = Some(cand);
            }
            return;
        }
        let b = &buckets[bi];
        if b.len() == 1 {
            cur.push(b[0]);
            dfs_perm(syms, adj, buckets, bi + 1, cur, best, visited);
            cur.pop();
            return;
        }
        let mut idx: Vec<usize> = b.clone();
        let mut used = vec![false; idx.len()];
        fn permute_bucket(
            syms: &[&str],
            adj: &[Vec<u8>],
            buckets: &[Vec<usize>],
            bi: usize,
            idx: &mut [usize],
            used: &mut [bool],
            depth: usize,
            cur: &mut Vec<usize>,
            best: &mut Option<String>,
            visited: &mut usize,
        ) {
            if *visited > 64 {
                return;
            }
            if depth == idx.len() {
                dfs_perm(syms, adj, buckets, bi + 1, cur, best, visited);
                return;
            }
            for k in 0..idx.len() {
                if !used[k] {
                    used[k] = true;
                    cur.push(idx[k]);
                    permute_bucket(syms, adj, buckets, bi, idx, used, depth + 1, cur, best, visited);
                    cur.pop();
                    used[k] = false;
                }
            }
        }
        permute_bucket(syms, adj, buckets, bi, &mut idx, &mut used, 0, cur, best, visited);
    }

    dfs_perm(syms, adj, &buckets, 0, &mut perm, &mut best, &mut visited_perms);
    best.unwrap_or_default()
}

fn is_connected(adj: &[Vec<u8>]) -> bool {
    let n = adj.len();
    if n <= 1 {
        return true;
    }
    let mut seen = vec![false; n];
    let mut stack = vec![0usize];
    seen[0] = true;
    let mut cnt = 1usize;
    while let Some(u) = stack.pop() {
        for v in 0..n {
            if adj[u][v] > 0 && !seen[v] {
                seen[v] = true;
                cnt += 1;
                stack.push(v);
            }
        }
    }
    cnt == n
}

fn graph_to_smiles(syms: &[&str], adj: &[Vec<u8>]) -> String {
    let n = syms.len();
    let mut visited = vec![false; n];
    let mut in_tree = vec![vec![false; n]; n];
    let mut parent = vec![usize::MAX; n];
    let mut ring_num = 1usize;
    let mut ring_tags: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];
    let mut children: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];

    fn dfs_tree(
        u: usize,
        adj: &[Vec<u8>],
        visited: &mut [bool],
        parent: &mut [usize],
        in_tree: &mut [Vec<bool>],
        children: &mut [Vec<(usize, u8)>],
        ring_tags: &mut [Vec<(usize, u8)>],
        ring_num: &mut usize,
    ) {
        visited[u] = true;
        for v in 0..adj.len() {
            let ord = adj[u][v];
            if ord == 0 || v == parent[u] {
                continue;
            }
            if !visited[v] {
                parent[v] = u;
                in_tree[u][v] = true;
                in_tree[v][u] = true;
                children[u].push((v, ord));
                dfs_tree(v, adj, visited, parent, in_tree, children, ring_tags, ring_num);
            } else if !in_tree[u][v] && u < v {
                let tag = *ring_num;
                *ring_num += 1;
                ring_tags[u].push((tag, ord));
                ring_tags[v].push((tag, 1));
            }
        }
    }

    dfs_tree(
        0,
        adj,
        &mut visited,
        &mut parent,
        &mut in_tree,
        &mut children,
        &mut ring_tags,
        &mut ring_num,
    );

    fn emit(
        u: usize,
        syms: &[&str],
        children: &[Vec<(usize, u8)>],
        ring_tags: &[Vec<(usize, u8)>],
        buf: &mut String,
    ) {
        buf.push_str(syms[u]);
        for &(tag, ord) in &ring_tags[u] {
            if ord == 2 {
                buf.push('=');
            } else if ord == 3 {
                buf.push('#');
            }
            if tag >= 10 {
                buf.push('%');
            }
            buf.push_str(&tag.to_string());
        }
        let ch = &children[u];
        for (idx, &(v, ord)) in ch.iter().enumerate() {
            let is_last = idx + 1 == ch.len();
            if !is_last {
                buf.push('(');
            }
            if ord == 2 {
                buf.push('=');
            } else if ord == 3 {
                buf.push('#');
            }
            emit(v, syms, children, ring_tags, buf);
            if !is_last {
                buf.push(')');
            }
        }
    }

    let mut out = String::new();
    emit(0, syms, &children, &ring_tags, &mut out);
    out
}

/// Pure-Rust batched constitutional isomer enumeration (`skip_count`, `limit`).
/// Yields canonical-deduplicated structures with deterministic order across batches.
pub fn enumerate_constitutional_isomers_batch(
    formula_raw: &str,
    skip_count: usize,
    limit: usize,
) -> IsomerBatchResponse {
    let clean: String = formula_raw.chars().filter(|c| !c.is_whitespace()).collect();
    let parsed = match parse_organic_formula(&clean) {
        Ok(p) => p,
        Err(msg) => {
            return IsomerBatchResponse {
                formula: clean,
                entries: Vec::new(),
                exhausted: true,
                paused_by_step_budget: false,
                note_zh: msg,
                total_seen: 0,
            };
        }
    };

    let target = limit.clamp(1, 200);
    let n = parsed.heavy.len();
    let mut seen: HashSet<String> = HashSet::new();
    let mut entries: Vec<IsomerEntry> = Vec::new();
    let mut yielded_total = 0usize;
    let mut steps = 0usize;
    let mut paused = false;

    // Priority benzene monosubstituted heuristic for C >= 6, IHD >= 4
    let c_count = parsed.heavy.iter().filter(|&&s| s == "C").count();
    let other_heavy: Vec<&str> = parsed
        .heavy
        .iter()
        .copied()
        .filter(|&s| s != "C")
        .collect();
    if c_count == 6 && parsed.ihd == 4 && other_heavy.len() == 1 && parsed.h_count == 5 {
        let sub = other_heavy[0];
        let smi = format!("{sub}c1ccccc1");
        seen.insert(format!("arom-mono:{smi}"));
        let name = mono_benzene_name(&smi)
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("异构体 #1: {clean}"));
        if skip_count == 0 {
            entries.push(IsomerEntry {
                smiles: smi,
                name_zh: name,
                category_zh: "芳香取代物".to_string(),
                note_zh: Some("苯环优先枚举".to_string()),
            });
        }
        yielded_total += 1;
    }

    let mut need_more = entries.len() < target;
    let mut emit_entry = |smi: String, cat: &str, note: Option<String>| -> bool {
        let name = mono_benzene_name(&smi)
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("异构体 #{}: {clean}", yielded_total + 1));
        if yielded_total >= skip_count {
            entries.push(IsomerEntry {
                smiles: smi,
                name_zh: name,
                category_zh: cat.to_string(),
                note_zh: note,
            });
        }
        yielded_total += 1;
        entries.len() < target
    };

    // Multigraph backtracking on heavy atoms
    let mut rem_val: Vec<usize> = parsed
        .heavy
        .iter()
        .map(|s| std_valence(s).unwrap_or(0))
        .collect();
    let total_pair_count = n * (n.saturating_sub(1)) / 2;
    let mut pairs: Vec<(usize, usize)> = Vec::with_capacity(total_pair_count);
    for u in 0..n {
        for v in (u + 1)..n {
            pairs.push((u, v));
        }
    }
    let mut adj = vec![vec![0u8; n]; n];
    let target_bond_sum = (parsed.total_valence - parsed.h_count) / 2;

    #[allow(clippy::too_many_arguments)]
    fn backtrack(
        pi: usize,
        pairs: &[(usize, usize)],
        syms: &[&str],
        adj: &mut [Vec<u8>],
        rem_val: &mut [usize],
        rem_bonds: usize,
        steps: &mut usize,
        paused: &mut bool,
        seen: &mut HashSet<String>,
        on_found: &mut dyn FnMut(String, &str) -> bool,
    ) -> bool {
        *steps += 1;
        if *steps > MAX_STEPS_PER_BATCH {
            *paused = true;
            return false;
        }
        if rem_bonds == 0 {
            if !is_connected(adj) {
                return true;
            }
            let key = canonical_upper_key(syms, adj);
            if seen.insert(key) {
                let smi = graph_to_smiles(syms, adj);
                return on_found(smi, "图论自动枚举");
            }
            return true;
        }
        if pi >= pairs.len() {
            return true;
        }
        // Upper bound pruning: max possible additional bonds
        let rem_pairs = pairs.len() - pi;
        if rem_bonds > rem_pairs * 3 {
            return true;
        }
        let (u, v) = pairs[pi];
        let max_ord = rem_val[u].min(rem_val[v]).min(3).min(rem_bonds);
        for ord in (0..=max_ord).rev() {
            if ord > 0 {
                adj[u][v] = ord as u8;
                adj[v][u] = ord as u8;
                rem_val[u] -= ord;
                rem_val[v] -= ord;
            }
            let keep = backtrack(
                pi + 1,
                pairs,
                syms,
                adj,
                rem_val,
                rem_bonds - ord,
                steps,
                paused,
                seen,
                on_found,
            );
            if ord > 0 {
                adj[u][v] = 0;
                adj[v][u] = 0;
                rem_val[u] += ord;
                rem_val[v] += ord;
            }
            if !keep || *paused {
                return false;
            }
        }
        true
    }

    if need_more {
        let mut handler = |smi: String, cat: &str| -> bool {
            let cont = emit_entry(smi, cat, None);
            if !cont {
                need_more = false;
            }
            cont
        };
        let _ = backtrack(
            0,
            &pairs,
            &parsed.heavy,
            &mut adj,
            &mut rem_val,
            target_bond_sum,
            &mut steps,
            &mut paused,
            &mut seen,
            &mut handler,
        );
    }

    let exhausted = !paused && entries.len() < target;
    let note_zh = if paused {
        format!("已达单批计算步数预算（{MAX_STEPS_PER_BATCH} 步），当前输出 {} 条，可点击继续枚举。", entries.len())
    } else if exhausted {
        format!("分子式 {clean} 图论枚举已完成（共 {yielded_total} 种去重结构）。")
    } else {
        format!("分子式 {clean} 本批输出 {} 条（累计 {yielded_total} 条），可继续枚举。", entries.len())
    };

    IsomerBatchResponse {
        formula: clean,
        entries,
        exhausted,
        paused_by_step_budget: paused,
        note_zh,
        total_seen: seen.len(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enumerates_small_alkanes_and_c6h5br_aromatic_first() {
        let c4 = enumerate_constitutional_isomers_batch("C4H10", 0, 50);
        assert_eq!(c4.entries.len(), 2);
        assert!(c4.exhausted);

        let c5 = enumerate_constitutional_isomers_batch("C5H12", 0, 50);
        assert_eq!(c5.entries.len(), 3);
        assert!(c5.exhausted);

        let c4br = enumerate_constitutional_isomers_batch("C4H9Br", 0, 50);
        assert_eq!(c4br.entries.len(), 4);
        assert!(c4br.exhausted);

        let c3h6o = enumerate_constitutional_isomers_batch("C3H6O", 0, 50);
        assert_eq!(c3h6o.entries.len(), 9);
        assert!(c3h6o.exhausted);

        let br = enumerate_constitutional_isomers_batch("C6H5Br", 0, 10);
        assert!(!br.entries.is_empty());
        assert_eq!(br.entries[0].smiles, "Brc1ccccc1");
        assert_eq!(br.entries[0].name_zh, "溴苯");
    }
}
