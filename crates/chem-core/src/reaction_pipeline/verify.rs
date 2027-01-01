//! Pure-Rust closed-shell valence validation & multi-reactant conservation audit.
//!
//! Single source of truth for `src/kernel/stage2Verification.ts` core checks.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

use crate::elements::element_by_num;
use crate::graph::ChemGraph;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValenceCheckResult {
    pub ok: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConservationAuditResult {
    pub conserved: bool,
    pub charge_delta: i32,
    pub element_deltas: BTreeMap<String, i32>,
    pub hallucinated_elements: Vec<String>,
    pub missing_elements: Vec<String>,
    pub summary: String,
}

fn is_transition_metal_z(z: u8) -> bool {
    (21..=30).contains(&z) || (39..=48).contains(&z) || (72..=80).contains(&z)
}

/// Validate closed-shell valence invariants (flags neutral 3-valent O, 5-valent S, 4-valent N,
/// hypervalent [C-], and S(IV/VI)-H hallucinations).
pub fn validate_closed_shell_graph_valence(
    graph: &ChemGraph,
    allow_radicals: bool,
) -> ValenceCheckResult {
    if allow_radicals {
        return ValenceCheckResult { ok: true, reason: None };
    }
    let atom_by_id: HashMap<u32, _> = graph.atoms.iter().map(|a| (a.id, a)).collect();
    let mut bond_sum: HashMap<u32, f64> = HashMap::new();
    let mut tm_dative: HashMap<u32, f64> = HashMap::new();

    for b in &graph.bonds {
        let ord = if b.order == 4 { 1.5 } else { b.order as f64 };
        *bond_sum.entry(b.from).or_insert(0.0) += ord;
        *bond_sum.entry(b.to).or_insert(0.0) += ord;
        if let (Some(af), Some(at)) = (atom_by_id.get(&b.from), atom_by_id.get(&b.to)) {
            if is_transition_metal_z(af.atomic_num) && !is_transition_metal_z(at.atomic_num) {
                *tm_dative.entry(b.to).or_insert(0.0) += ord;
            } else if is_transition_metal_z(at.atomic_num) && !is_transition_metal_z(af.atomic_num) {
                *tm_dative.entry(b.from).or_insert(0.0) += ord;
            }
        }
    }

    for a in &graph.atoms {
        if a.radical_electrons > 0 || a.atomic_num == 0 {
            continue;
        }
        let bs = bond_sum.get(&a.id).copied().unwrap_or(0.0);
        let dative = tm_dative.get(&a.id).copied().unwrap_or(0.0);
        let total_val = (bs + a.implicit_h as f64).round() as i32;
        let eff_val = (bs - dative + a.implicit_h as f64).round() as i32;
        let q = a.formal_charge as i32;

        if a.atomic_num == 8 && q == 0 && total_val != 2 && !(dative > 0.0 && eff_val == 2) {
            return ValenceCheckResult {
                ok: false,
                reason: Some(format!("存在 {total_val} 价电中性氧原子（非法闭壳层价态）")),
            };
        }
        if a.atomic_num == 16
            && q == 0
            && !matches!(total_val, 2 | 4 | 6)
            && !(dative > 0.0 && eff_val == 2)
        {
            return ValenceCheckResult {
                ok: false,
                reason: Some(format!("存在 {total_val} 价电中性硫原子（奇数电子自由基价态）")),
            };
        }
        if a.atomic_num == 16 && q == 0 && bs >= 3.5 && a.implicit_h > 0 {
            return ValenceCheckResult {
                ok: false,
                reason: Some("存在高价硫氢键（S(IV)/S(VI)–H 伪价态补氢幻觉）".to_string()),
            };
        }
        if a.atomic_num == 7 && q == 0 && total_val != 3 && !(dative > 0.0 && eff_val == 3) {
            return ValenceCheckResult {
                ok: false,
                reason: Some(format!("存在 {total_val} 价电中性氮原子（违背八隅体）")),
            };
        }
        if a.atomic_num == 6 && q < 0 && total_val > 3 {
            return ValenceCheckResult {
                ok: false,
                reason: Some(format!("存在 {total_val} 键碳负离子 [C-]（9 电子超价碳）")),
            };
        }
        if a.atomic_num == 15
            && q == 0
            && !matches!(total_val, 3 | 5)
            && !(dative > 0.0 && eff_val == 3)
        {
            return ValenceCheckResult {
                ok: false,
                reason: Some(format!("存在 {total_val} 价电中性磷原子（奇数电子自由基价态）")),
            };
        }
    }
    ValenceCheckResult { ok: true, reason: None }
}

fn tally_atoms_and_charge(graphs: &[ChemGraph], coeffs: &[f64]) -> (BTreeMap<String, i32>, i32) {
    let mut counts: BTreeMap<String, i32> = BTreeMap::new();
    let mut charge = 0_i32;
    for (idx, g) in graphs.iter().enumerate() {
        let c = coeffs.get(idx).copied().unwrap_or(1.0).round().max(1.0) as i32;
        for a in &g.atoms {
            if a.atomic_num == 0 {
                continue;
            }
            let sym = element_by_num(a.atomic_num).symbol;
            if !sym.is_empty() {
                *counts.entry(sym.to_string()).or_insert(0) += c;
            }
            if a.implicit_h > 0 {
                *counts.entry("H".to_string()).or_insert(0) += c * a.implicit_h as i32;
            }
            charge += c * a.formal_charge as i32;
        }
    }
    (counts, charge)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoichBalanceResult {
    pub balanced: bool,
    pub r_coeffs: Vec<u32>,
    pub p_coeffs: Vec<u32>,
    pub summary: String,
}

fn vec_for_graph(g: &ChemGraph) -> (BTreeMap<String, i32>, i32) {
    let mut counts: BTreeMap<String, i32> = BTreeMap::new();
    let mut charge = 0_i32;
    for a in &g.atoms {
        if a.atomic_num == 0 {
            continue;
        }
        let sym = element_by_num(a.atomic_num).symbol;
        if !sym.is_empty() {
            *counts.entry(sym.to_string()).or_insert(0) += 1;
        }
        if a.implicit_h > 0 {
            *counts.entry("H".to_string()).or_insert(0) += a.implicit_h as i32;
        }
        charge += a.formal_charge as i32;
    }
    (counts, charge)
}

/// Check whether positive integers `a_i, c_j in [1..=max_coeff]` satisfy
/// `sum_i a_i * v(R_i) == sum_j c_j * v(P_j)` and charge balance.
/// Supports oligomerizations/cyclizations like `2 C2H2 + S -> C4H4S` and `3 C2H2 -> C6H6`.
pub fn solve_positive_stoich_balance(
    reactants: &[ChemGraph],
    products: &[ChemGraph],
    max_coeff: u32,
) -> StoichBalanceResult {
    let nr = reactants.len();
    let np = products.len();
    if nr == 0 || np == 0 {
        return StoichBalanceResult {
            balanced: false,
            r_coeffs: vec![],
            p_coeffs: vec![],
            summary: "反应物或产物为空".to_string(),
        };
    }

    let r_vecs: Vec<_> = reactants.iter().map(vec_for_graph).collect();
    let p_vecs: Vec<_> = products.iter().map(vec_for_graph).collect();
    let mut elems: Vec<String> = Vec::new();
    for (m, _) in r_vecs.iter().chain(p_vecs.iter()) {
        for k in m.keys() {
            if !elems.contains(k) {
                elems.push(k.clone());
            }
        }
    }
    elems.sort();

    // First fast check: all 1:1
    let mut lhs_total = vec![0i32; elems.len()];
    let mut rhs_total = vec![0i32; elems.len()];
    let mut lhs_q = 0i32;
    let mut rhs_q = 0i32;
    for (m, q) in &r_vecs {
        for (ei, el) in elems.iter().enumerate() {
            lhs_total[ei] += m.get(el).copied().unwrap_or(0);
        }
        lhs_q += q;
    }
    for (m, q) in &p_vecs {
        for (ei, el) in elems.iter().enumerate() {
            rhs_total[ei] += m.get(el).copied().unwrap_or(0);
        }
        rhs_q += q;
    }
    if lhs_total == rhs_total && lhs_q == rhs_q {
        return StoichBalanceResult {
            balanced: true,
            r_coeffs: vec![1; nr],
            p_coeffs: vec![1; np],
            summary: "1:1 严格守恒".to_string(),
        };
    }

    // Build signed integer matrix A (rows = elements + charge, cols = nr + np), rhs positive for products negated.
    let n_vars = nr + np;
    let n_rows = elems.len() + 1;
    let mut rows: Vec<Vec<i32>> = vec![vec![0; n_vars]; n_rows];
    for (ei, el) in elems.iter().enumerate() {
        for (ri, (m, _)) in r_vecs.iter().enumerate() {
            rows[ei][ri] = m.get(el).copied().unwrap_or(0);
        }
        for (pi, (m, _)) in p_vecs.iter().enumerate() {
            rows[ei][nr + pi] = -m.get(el).copied().unwrap_or(0);
        }
    }
    for (ri, (_, q)) in r_vecs.iter().enumerate() {
        rows[elems.len()][ri] = *q;
    }
    for (pi, (_, q)) in p_vecs.iter().enumerate() {
        rows[elems.len()][nr + pi] = -*q;
    }

    // Fast element-span rejection: every element appearing on one side must appear on the other.
    for ei in 0..elems.len() {
        let has_r = (0..nr).any(|ri| rows[ei][ri] > 0);
        let has_p = (0..np).any(|pi| rows[ei][nr + pi] < 0);
        if has_r != has_p {
            return StoichBalanceResult {
                balanced: false,
                r_coeffs: vec![],
                p_coeffs: vec![],
                summary: format!("元素 {} 仅出现在反应一侧，无法通过正整数计量配平", elems[ei]),
            };
        }
    }

    // Exact rational RREF null-space solver (handles 1D redox/stoich systems with arbitrary coefficients, e.g. 14 H+ or 16 H+).
    {
        fn gcd_i64(mut a: i64, mut b: i64) -> i64 {
            a = a.abs();
            b = b.abs();
            while b != 0 {
                let t = a % b;
                a = b;
                b = t;
            }
            if a == 0 { 1 } else { a }
        }
        fn r_norm(n: i64, d: i64) -> (i64, i64) {
            if n == 0 { return (0, 1); }
            let sign = if d < 0 { -1 } else { 1 };
            let g = gcd_i64(n, d);
            (sign * (n / g), (d / g).abs())
        }
        fn r_sub(a: (i64, i64), b: (i64, i64)) -> Option<(i64, i64)> {
            let num = a.0.checked_mul(b.1)?.checked_sub(b.0.checked_mul(a.1)?)?;
            let den = a.1.checked_mul(b.1)?;
            Some(r_norm(num, den))
        }
        fn r_mul(a: (i64, i64), b: (i64, i64)) -> Option<(i64, i64)> {
            let num = a.0.checked_mul(b.0)?;
            let den = a.1.checked_mul(b.1)?;
            Some(r_norm(num, den))
        }
        fn r_div(a: (i64, i64), b: (i64, i64)) -> Option<(i64, i64)> {
            if b.0 == 0 { return None; }
            r_mul(a, (b.1, b.0))
        }
        let mut mat: Vec<Vec<(i64, i64)>> = rows
            .iter()
            .map(|r| r.iter().map(|&v| (v as i64, 1i64)).collect())
            .collect();
        let mut pivot_cols: Vec<usize> = Vec::new();
        let mut r_idx = 0usize;
        let mut overflowed = false;
        for c_idx in 0..n_vars {
            if r_idx >= n_rows { break; }
            if let Some(p_rel) = (r_idx..n_rows).find(|&rr| mat[rr][c_idx].0 != 0) {
                mat.swap(r_idx, p_rel);
                let piv = mat[r_idx][c_idx];
                for j in c_idx..n_vars {
                    match r_div(mat[r_idx][j], piv) {
                        Some(v) => mat[r_idx][j] = v,
                        None => { overflowed = true; break; }
                    }
                }
                if overflowed { break; }
                for rr in 0..n_rows {
                    if rr == r_idx || mat[rr][c_idx].0 == 0 { continue; }
                    let factor = mat[rr][c_idx];
                    for j in c_idx..n_vars {
                        match r_mul(factor, mat[r_idx][j]).and_then(|prod| r_sub(mat[rr][j], prod)) {
                            Some(v) => mat[rr][j] = v,
                            None => { overflowed = true; break; }
                        }
                    }
                    if overflowed { break; }
                }
                if overflowed { break; }
                pivot_cols.push(c_idx);
                r_idx += 1;
            }
        }
        if !overflowed && pivot_cols.len() + 1 == n_vars {
            let free_col = (0..n_vars).find(|c| !pivot_cols.contains(c));
            if let Some(fc) = free_col {
                let mut sol: Vec<(i64, i64)> = vec![(0, 1); n_vars];
                sol[fc] = (1, 1);
                for (row_i, &pc) in pivot_cols.iter().enumerate() {
                    let v = mat[row_i][fc];
                    sol[pc] = (-v.0, v.1);
                }
                let mut lcm_den = 1i64;
                let mut lcm_ok = true;
                for &(_, d) in &sol {
                    let g = gcd_i64(lcm_den, d);
                    match (lcm_den / g).checked_mul(d) {
                        Some(v) => lcm_den = v,
                        None => { lcm_ok = false; break; }
                    }
                }
                if lcm_ok {
                    let ints: Vec<i64> = sol.iter().map(|&(n, d)| n * (lcm_den / d)).collect();
                    let all_pos = ints.iter().all(|&x| x > 0);
                    let all_neg = ints.iter().all(|&x| x < 0);
                    if all_pos || all_neg {
                        let pos: Vec<i64> = ints.iter().map(|&x| x.abs()).collect();
                        let g_all = pos.iter().copied().fold(0i64, gcd_i64);
                        let reduced: Vec<i64> = pos.iter().map(|&x| x / g_all.max(1)).collect();
                        let lim = (max_coeff as i64).max(64);
                        if reduced.iter().all(|&x| x >= 1 && x <= lim) {
                            let r_c: Vec<u32> = reduced[..nr].iter().map(|&x| x as u32).collect();
                            let p_c: Vec<u32> = reduced[nr..].iter().map(|&x| x as u32).collect();
                            let r_s = r_c.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(":");
                            let p_s = p_c.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(":");
                            return StoichBalanceResult {
                                balanced: true,
                                r_coeffs: r_c,
                                p_coeffs: p_c,
                                summary: format!("精确有理数零空间自动配平通过 ({r_s} → {p_s})"),
                            };
                        }
                    }
                }
            }
        }
    }

    // Bounded backtracking search with pruning (fallback for >=2D null-space systems).
    let cap = max_coeff.clamp(2, 16) as i32;
    let mut coeffs = vec![0i32; n_vars];
    let mut steps = 0usize;
    let max_steps = 40_000usize;

    fn dfs(
        idx: usize,
        n_vars: usize,
        cap: i32,
        rows: &[Vec<i32>],
        coeffs: &mut [i32],
        steps: &mut usize,
        max_steps: usize,
    ) -> bool {
        if *steps >= max_steps {
            return false;
        }
        *steps += 1;
        if idx == n_vars {
            return rows.iter().all(|row| {
                row.iter().zip(coeffs.iter()).map(|(&a, &x)| a * x).sum::<i32>() == 0
            });
        }
        // Check feasibility bounds for each row using remaining unassigned variables.
        let upper_bound = cap;
        for v in 1..=upper_bound {
            coeffs[idx] = v;
            let mut ok = true;
            for row in rows {
                let partial: i32 = (0..=idx).map(|j| row[j] * coeffs[j]).sum();
                let mut min_rem = 0i32;
                let mut max_rem = 0i32;
                for j in (idx + 1)..n_vars {
                    let a = row[j];
                    if a > 0 {
                        min_rem += a;
                        max_rem += a * cap;
                    } else if a < 0 {
                        min_rem += a * cap;
                        max_rem += a;
                    }
                }
                if partial + max_rem < 0 || partial + min_rem > 0 {
                    ok = false;
                    break;
                }
            }
            if ok && dfs(idx + 1, n_vars, cap, rows, coeffs, steps, max_steps) {
                return true;
            }
        }
        coeffs[idx] = 0;
        false
    }

    if n_vars <= 8 && dfs(0, n_vars, cap, &rows, &mut coeffs, &mut steps, max_steps) {
        let r_c: Vec<u32> = coeffs[..nr].iter().map(|&x| x.max(1) as u32).collect();
        let p_c: Vec<u32> = coeffs[nr..].iter().map(|&x| x.max(1) as u32).collect();
        let r_s = r_c.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(":");
        let p_s = p_c.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(":");
        return StoichBalanceResult {
            balanced: true,
            r_coeffs: r_c,
            p_coeffs: p_c,
            summary: format!("正整数计量自动配平通过 ({r_s} → {p_s})"),
        };
    }

    StoichBalanceResult {
        balanced: false,
        r_coeffs: vec![],
        p_coeffs: vec![],
        summary: "无法在正整数计量空间内配平".to_string(),
    }
}

/// Multi-reactant strict atom & formal-charge conservation audit.
pub fn audit_reaction_conservation(
    reactants: &[ChemGraph],
    r_coeffs: &[f64],
    products: &[ChemGraph],
    p_coeffs: &[f64],
) -> ConservationAuditResult {
    let (lhs, lhs_q) = tally_atoms_and_charge(reactants, r_coeffs);
    let (rhs, rhs_q) = tally_atoms_and_charge(products, p_coeffs);
    let mut deltas: BTreeMap<String, i32> = BTreeMap::new();
    let mut hallucinated = Vec::new();
    let mut missing = Vec::new();

    for (el, &rc) in &lhs {
        let pc = rhs.get(el).copied().unwrap_or(0);
        if rc != pc {
            deltas.insert(el.clone(), pc - rc);
            if pc < rc {
                missing.push(format!("{el}: 左{rc}/右{pc}"));
            } else {
                hallucinated.push(format!("{el}: 左{rc}/右{pc}"));
            }
        }
    }
    for (el, &pc) in &rhs {
        if !lhs.contains_key(el) && pc > 0 {
            deltas.insert(el.clone(), pc);
            hallucinated.push(format!("{el}: 反应物无/产物{pc}"));
        }
    }
    let charge_delta = rhs_q - lhs_q;
    let conserved = deltas.is_empty() && charge_delta == 0;
    let mut parts = Vec::new();
    for (el, &d) in &deltas {
        let lc = lhs.get(el).copied().unwrap_or(0);
        let rc = rhs.get(el).copied().unwrap_or(0);
        let _ = d;
        parts.push(format!("{el}: 左{lc}/右{rc}"));
    }
    if charge_delta != 0 {
        parts.push(format!("电荷: 左{lhs_q}/右{rhs_q}"));
    }
    ConservationAuditResult {
        conserved,
        charge_delta,
        element_deltas: deltas,
        hallucinated_elements: hallucinated,
        missing_elements: missing,
        summary: if conserved {
            "原子与电荷严格守恒".to_string()
        } else {
            parts.join(", ")
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn water_and_sn2_conservation_pass() {
        let etbr = parse_smiles("CCBr", "r1").expect("etbr");
        let oh = parse_smiles("[OH-]", "r2").expect("oh");
        let etoh = parse_smiles("CCO", "p1").expect("etoh");
        let br = parse_smiles("[Br-]", "p2").expect("br");
        let res = audit_reaction_conservation(&[etbr, oh], &[1.0, 1.0], &[etoh, br], &[1.0, 1.0]);
        assert!(res.conserved);
        assert_eq!(res.charge_delta, 0);
    }

    #[test]
    fn detects_phantom_element_hallucination() {
        let bz = parse_smiles("c1ccccc1", "r1").expect("bz");
        let cl = parse_smiles("Clc1ccccc1", "p1").expect("cl");
        let res = audit_reaction_conservation(&[bz], &[1.0], &[cl], &[1.0]);
        assert!(!res.conserved);
        assert!(!res.hallucinated_elements.is_empty());
    }

    #[test]
    fn positive_stoich_balances_thiophene_and_benzene_trimer() {
        let ethyne = parse_smiles("C#C", "r1").expect("ethyne");
        let sulfur = parse_smiles("[S]", "r2").expect("s");
        let thiophene = parse_smiles("c1ccsc1", "p1").expect("thiophene");
        let res = solve_positive_stoich_balance(&[ethyne.clone(), sulfur], &[thiophene], 8);
        assert!(res.balanced, "expected 2:1 -> 1 thiophene balance");
        assert_eq!(res.r_coeffs, vec![2, 1]);
        assert_eq!(res.p_coeffs, vec![1]);

        let benzene = parse_smiles("c1ccccc1", "bz").expect("bz");
        let tri = solve_positive_stoich_balance(&[ethyne], &[benzene], 8);
        assert!(tri.balanced, "expected 3 -> 1 benzene trimer balance");
        assert_eq!(tri.r_coeffs, vec![3]);
        assert_eq!(tri.p_coeffs, vec![1]);
    }
}
