//! 纯 Rust SMARTS 模式解析器、预筛选位掩码 + MRV 剪枝匹配引擎与缓存官能团识别器
//!
//! 支持核心 Daylight SMARTS 语法：
//! - 原子原语：`*`、`a`（芳香）、`A`（脂肪）、元素符号、`#n`（原子序数）、`Dn`（显式度）、`Xn`（总连接数）、
//!   `Hn`（总氢数）、`vn`（价键和）、`rn`（最小环长）、`Rn`/`R`（环归属）、`+n`/`-n`（电荷）、`:n`（原子映射号）、
//!   `!`（非）、`,`（或）、`&`/`;`（与）
//! - 键原语：`-`、`=`、`#`、`:`、`~`（任意键）、`@`（环键）
//! - 性能优化：编译期提取 `u128` 必含元素位掩码与预构建查询邻接表；DFS 采用 MRV（最少候选优先 + 连通优先）
//!   启发式排序；内置官能团库通过 `OnceLock` 零重复解析。

use std::collections::HashMap;
use std::sync::OnceLock;
use serde::{Deserialize, Serialize};

use crate::elements::element_by_symbol;
use crate::graph::ChemGraph;
use crate::rings::{perceive_rings_and_aromaticity, RingInfo};
use crate::topology::MolTopology;

#[derive(Debug, Clone)]
pub enum AtomExpr {
    Any,
    Aromatic,
    Aliphatic,
    AtomicNum(u8),
    AromaticNum(u8),
    AliphaticNum(u8),
    Degree(u8),
    TotalConn(u8),
    TotalH(u8),
    Valence(u8),
    InRing,
    RingCount(u8),
    RingSize(u8),
    Charge(i8),
    Not(Box<AtomExpr>),
    And(Vec<AtomExpr>),
    Or(Vec<AtomExpr>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BondExpr {
    Single,
    Double,
    Triple,
    Aromatic,
    SingleOrAromatic,
    Any,
    Ring,
}

/// 分子级 O(V) 预筛选指纹，用于批量 SMARTS 匹配前的快速拒判
#[derive(Debug, Clone, Copy)]
pub struct MolScreeningProfile {
    pub atom_count: usize,
    pub elements_mask: u128,
    pub has_aromatic: bool,
    pub has_ring: bool,
}

impl MolScreeningProfile {
    pub fn from_ctx(graph: &ChemGraph, rings: &RingInfo) -> Self {
        let mut elements_mask = 0u128;
        for a in &graph.atoms {
            if a.atomic_num < 128 {
                elements_mask |= 1u128 << (a.atomic_num as u32);
            }
        }
        let has_aromatic = rings.atom_is_aromatic.iter().any(|&b| b);
        let has_ring = rings.atom_in_ring.iter().any(|&b| b);
        Self {
            atom_count: graph.atoms.len(),
            elements_mask,
            has_aromatic,
            has_ring,
        }
    }
}

#[derive(Debug, Clone)]
pub struct SmartsPattern {
    pub raw: String,
    pub atoms: Vec<AtomExpr>,
    pub bonds: Vec<(usize, usize, BondExpr)>,
    /// 每个查询原子可选的 SMIRKS/SMARTS 原子映射号（如 `[C:1]` -> `Some(1)`）
    pub atom_maps: Vec<Option<u16>>,
    /// 编译期预构建的查询图邻接表
    q_adj: Vec<Vec<(usize, BondExpr)>>,
    /// 编译期提取的必含元素位掩码（仅当原子表达式确定要求某单一元素时置位）
    required_elements_mask: u128,
    /// 是否必定需要分子含芳香原子
    needs_aromatic: bool,
    /// 是否必定需要分子含环原子
    needs_ring: bool,
}

impl SmartsPattern {
    /// O(1) 预筛选：若返回 false，则该分子绝对不可能匹配此 SMARTS
    #[inline]
    pub fn passes_screen(&self, profile: &MolScreeningProfile) -> bool {
        if self.atoms.len() > profile.atom_count {
            return false;
        }
        if (profile.elements_mask & self.required_elements_mask) != self.required_elements_mask {
            return false;
        }
        if self.needs_aromatic && !profile.has_aromatic {
            return false;
        }
        if self.needs_ring && !profile.has_ring {
            return false;
        }
        true
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FunctionalGroupHit {
    pub name: String,
    pub name_zh: String,
    pub smarts: String,
    pub category: String,
    pub count: usize,
    pub atom_indices: Vec<Vec<usize>>,
}

/// 解析 SMARTS 字符串为可重复使用的 `SmartsPattern`
pub fn parse_smarts(smarts: &str) -> Result<SmartsPattern, String> {
    let bytes = smarts.trim().as_bytes();
    if bytes.is_empty() {
        return Err("空 SMARTS 表达式".to_string());
    }

    let mut atoms: Vec<AtomExpr> = Vec::new();
    let mut atom_maps: Vec<Option<u16>> = Vec::new();
    let mut bonds: Vec<(usize, usize, BondExpr)> = Vec::new();
    let mut ring_opens: HashMap<u16, (usize, Option<BondExpr>)> = HashMap::new();
    let mut stack: Vec<Option<usize>> = Vec::new();
    let mut cur: Option<usize> = None;
    let mut pending_bond: Option<BondExpr> = None;

    let mut i = 0usize;
    while i < bytes.len() {
        let ch = bytes[i];
        match ch {
            b'(' => {
                stack.push(cur);
                i += 1;
            }
            b')' => {
                cur = stack.pop().ok_or("SMARTS 多余的右括号")?;
                pending_bond = None;
                i += 1;
            }
            b'.' => {
                cur = None;
                pending_bond = None;
                i += 1;
            }
            b'-' => {
                pending_bond = Some(BondExpr::Single);
                i += 1;
            }
            b'=' => {
                pending_bond = Some(BondExpr::Double);
                i += 1;
            }
            b'#' => {
                pending_bond = Some(BondExpr::Triple);
                i += 1;
            }
            b':' => {
                pending_bond = Some(BondExpr::Aromatic);
                i += 1;
            }
            b'~' => {
                pending_bond = Some(BondExpr::Any);
                i += 1;
            }
            b'@' => {
                pending_bond = Some(BondExpr::Ring);
                i += 1;
            }
            b'0'..=b'9' | b'%' => {
                let rnum = if ch == b'%' {
                    if i + 2 >= bytes.len() {
                        return Err("SMARTS 非法环编号".to_string());
                    }
                    let v = ((bytes[i + 1] - b'0') as u16) * 10 + (bytes[i + 2] - b'0') as u16;
                    i += 3;
                    v
                } else {
                    let v = (ch - b'0') as u16;
                    i += 1;
                    v
                };
                let a_idx = cur.ok_or("SMARTS 环编号前缺少原子")?;
                if let Some((open_idx, open_b)) = ring_opens.remove(&rnum) {
                    let bexpr = pending_bond.or(open_b).unwrap_or(BondExpr::SingleOrAromatic);
                    bonds.push((open_idx, a_idx, bexpr));
                } else {
                    ring_opens.insert(rnum, (a_idx, pending_bond));
                }
                pending_bond = None;
            }
            b'[' => {
                let end = bytes[i + 1..]
                    .iter()
                    .position(|&b| b == b']')
                    .ok_or("SMARTS 缺少闭合 ']'")?
                    + i
                    + 1;
                let inner = std::str::from_utf8(&bytes[i + 1..end])
                    .map_err(|_| "SMARTS 非法 UTF-8")?;
                let (expr, map_num) = parse_bracket_expr_with_map(inner)?;
                let new_idx = atoms.len();
                atoms.push(expr);
                atom_maps.push(map_num);
                if let Some(prev) = cur {
                    let bexpr = pending_bond.unwrap_or(BondExpr::SingleOrAromatic);
                    bonds.push((prev, new_idx, bexpr));
                }
                cur = Some(new_idx);
                pending_bond = None;
                i = end + 1;
            }
            _ => {
                let (expr, consumed) = parse_bare_atom_expr(bytes, i)?;
                let new_idx = atoms.len();
                atoms.push(expr);
                atom_maps.push(None);
                if let Some(prev) = cur {
                    let bexpr = pending_bond.unwrap_or(BondExpr::SingleOrAromatic);
                    bonds.push((prev, new_idx, bexpr));
                }
                cur = Some(new_idx);
                pending_bond = None;
                i += consumed;
            }
        }
    }

    if !ring_opens.is_empty() {
        return Err("SMARTS 存在未闭合环".to_string());
    }

    let qn = atoms.len();
    let mut q_adj: Vec<Vec<(usize, BondExpr)>> = vec![Vec::new(); qn];
    for &(u, v, be) in &bonds {
        q_adj[u].push((v, be));
        q_adj[v].push((u, be));
    }

    let mut required_elements_mask = 0u128;
    let mut needs_aromatic = false;
    let mut needs_ring = false;
    for expr in &atoms {
        let (emask, arom, ring) = extract_expr_requirements(expr);
        required_elements_mask |= emask;
        needs_aromatic |= arom;
        needs_ring |= ring;
    }
    for &(_, _, be) in &bonds {
        if be == BondExpr::Aromatic {
            needs_aromatic = true;
            needs_ring = true;
        } else if be == BondExpr::Ring {
            needs_ring = true;
        }
    }

    Ok(SmartsPattern {
        raw: smarts.to_string(),
        atoms,
        bonds,
        atom_maps,
        q_adj,
        required_elements_mask,
        needs_aromatic,
        needs_ring,
    })
}

/// 静态提取某原子表达式的必要条件（保守下界，保证零假阴性）
fn extract_expr_requirements(expr: &AtomExpr) -> (u128, bool, bool) {
    match expr {
        AtomExpr::AtomicNum(z) | AtomExpr::AliphaticNum(z) => {
            if *z < 128 {
                (1u128 << (*z as u32), false, false)
            } else {
                (0, false, false)
            }
        }
        AtomExpr::AromaticNum(z) => {
            let m = if *z < 128 { 1u128 << (*z as u32) } else { 0 };
            (m, true, true)
        }
        AtomExpr::Aromatic => (0, true, true),
        AtomExpr::InRing | AtomExpr::RingSize(_) => (0, false, true),
        AtomExpr::RingCount(rc) => (0, false, *rc > 0),
        AtomExpr::And(list) => {
            let mut m = 0u128;
            let mut a = false;
            let mut r = false;
            for item in list {
                let (im, ia, ir) = extract_expr_requirements(item);
                m |= im;
                a |= ia;
                r |= ir;
            }
            (m, a, r)
        }
        AtomExpr::Or(list) => {
            if list.is_empty() {
                return (0, false, false);
            }
            let (mut m, mut a, mut r) = extract_expr_requirements(&list[0]);
            for item in &list[1..] {
                let (im, ia, ir) = extract_expr_requirements(item);
                m &= im;
                a &= ia;
                r &= ir;
            }
            (m, a, r)
        }
        _ => (0, false, false),
    }
}

fn parse_bare_atom_expr(bytes: &[u8], i: usize) -> Result<(AtomExpr, usize), String> {
    let ch = bytes[i];
    let next = bytes.get(i + 1).copied();
    match (ch, next) {
        (b'*', _) => Ok((AtomExpr::Any, 1)),
        (b'a', _) => Ok((AtomExpr::Aromatic, 1)),
        (b'A', _) => Ok((AtomExpr::Aliphatic, 1)),
        (b'C', Some(b'l')) => Ok((AtomExpr::AliphaticNum(17), 2)),
        (b'B', Some(b'r')) => Ok((AtomExpr::AliphaticNum(35), 2)),
        (b'B', _) => Ok((AtomExpr::AliphaticNum(5), 1)),
        (b'C', _) => Ok((AtomExpr::AliphaticNum(6), 1)),
        (b'N', _) => Ok((AtomExpr::AliphaticNum(7), 1)),
        (b'O', _) => Ok((AtomExpr::AliphaticNum(8), 1)),
        (b'P', _) => Ok((AtomExpr::AliphaticNum(15), 1)),
        (b'S', _) => Ok((AtomExpr::AliphaticNum(16), 1)),
        (b'F', _) => Ok((AtomExpr::AliphaticNum(9), 1)),
        (b'I', _) => Ok((AtomExpr::AliphaticNum(53), 1)),
        (b'c', _) => Ok((AtomExpr::AromaticNum(6), 1)),
        (b'n', _) => Ok((AtomExpr::AromaticNum(7), 1)),
        (b'o', _) => Ok((AtomExpr::AromaticNum(8), 1)),
        (b'p', _) => Ok((AtomExpr::AromaticNum(15), 1)),
        (b's', _) => Ok((AtomExpr::AromaticNum(16), 1)),
        _ => Err(format!("SMARTS 无法识别的裸原子 '{}'", ch as char)),
    }
}

/// 解析方括号表达式并分离尾部的原子映射号 `:n`（如 `[C:1]` / `[CX3;+0:2]`）
fn parse_bracket_expr_with_map(inner: &str) -> Result<(AtomExpr, Option<u16>), String> {
    let (expr_str, map_num) = if let Some(colon_pos) = inner.rfind(':') {
        let suffix = &inner[colon_pos + 1..];
        if !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_digit()) {
            let num = suffix
                .parse::<u16>()
                .map_err(|_| format!("SMARTS 非法原子映射号: {suffix}"))?;
            (&inner[..colon_pos], Some(num))
        } else {
            (inner, None)
        }
    } else {
        (inner, None)
    };
    if expr_str.is_empty() {
        return Err("SMARTS 方括号内缺少原子表达式".to_string());
    }
    let expr = parse_bracket_expr(expr_str)?;
    Ok((expr, map_num))
}

fn parse_bracket_expr(inner: &str) -> Result<AtomExpr, String> {
    // 优先级：`;` (低优先级 AND) > `,` (OR) > `&`/隐式连接 (高优先级 AND)
    let semi_parts: Vec<&str> = inner.split(';').collect();
    if semi_parts.len() > 1 {
        let mut exprs = Vec::new();
        for p in semi_parts {
            exprs.push(parse_or_expr(p)?);
        }
        return Ok(AtomExpr::And(exprs));
    }
    parse_or_expr(inner)
}

fn parse_or_expr(s: &str) -> Result<AtomExpr, String> {
    let or_parts: Vec<&str> = s.split(',').collect();
    if or_parts.len() > 1 {
        let mut exprs = Vec::new();
        for p in or_parts {
            exprs.push(parse_and_primitives(p)?);
        }
        return Ok(AtomExpr::Or(exprs));
    }
    parse_and_primitives(s)
}

fn parse_and_primitives(s: &str) -> Result<AtomExpr, String> {
    let bytes = s.as_bytes();
    let mut i = 0usize;
    let mut parts: Vec<AtomExpr> = Vec::new();

    while i < bytes.len() {
        if bytes[i] == b'&' {
            i += 1;
            continue;
        }
        let negated = if bytes[i] == b'!' {
            i += 1;
            true
        } else {
            false
        };
        if i >= bytes.len() {
            return Err(format!("SMARTS 非法否定符: {s}"));
        }

        let (prim, consumed) = match bytes[i] {
            b'*' => (AtomExpr::Any, 1),
            b'a' => (AtomExpr::Aromatic, 1),
            b'A' => (AtomExpr::Aliphatic, 1),
            b'#' => {
                let (num, c) = read_uint(bytes, i + 1)?;
                (AtomExpr::AtomicNum(num), 1 + c)
            }
            b'D' => {
                let (num, c) = read_opt_uint(bytes, i + 1, 1);
                (AtomExpr::Degree(num), 1 + c)
            }
            b'X' => {
                let (num, c) = read_opt_uint(bytes, i + 1, 1);
                (AtomExpr::TotalConn(num), 1 + c)
            }
            b'H' => {
                let (num, c) = read_opt_uint(bytes, i + 1, 1);
                (AtomExpr::TotalH(num), 1 + c)
            }
            b'v' => {
                let (num, c) = read_opt_uint(bytes, i + 1, 1);
                (AtomExpr::Valence(num), 1 + c)
            }
            b'r' => {
                let (num, c) = read_opt_uint(bytes, i + 1, 0);
                if c == 0 {
                    (AtomExpr::InRing, 1)
                } else {
                    (AtomExpr::RingSize(num), 1 + c)
                }
            }
            b'R' => {
                let (num, c) = read_opt_uint(bytes, i + 1, 0);
                if c == 0 {
                    (AtomExpr::InRing, 1)
                } else {
                    (AtomExpr::RingCount(num), 1 + c)
                }
            }
            b'+' | b'-' => {
                let sign: i8 = if bytes[i] == b'+' { 1 } else { -1 };
                let (num, c) = read_opt_uint(bytes, i + 1, 1);
                (AtomExpr::Charge(sign * num as i8), 1 + c)
            }
            ch if ch.is_ascii_lowercase() => {
                let z = match ch {
                    b'c' => 6,
                    b'n' => 7,
                    b'o' => 8,
                    b'p' => 15,
                    b's' => 16,
                    b'b' => 5,
                    _ => return Err(format!("SMARTS 未知芳香原语 '{}'", ch as char)),
                };
                (AtomExpr::AromaticNum(z), 1)
            }
            ch if ch.is_ascii_uppercase() => {
                let two = if i + 1 < bytes.len() && bytes[i + 1].is_ascii_lowercase() {
                    let slice = &s[i..i + 2];
                    element_by_symbol(slice).map(|e| (e.atomic_num, 2))
                } else {
                    None
                };
                if let Some((z, c)) = two {
                    (AtomExpr::AliphaticNum(z), c)
                } else {
                    let one = &s[i..i + 1];
                    let e = element_by_symbol(one)
                        .ok_or_else(|| format!("SMARTS 未知元素符号 '{one}'"))?;
                    (AtomExpr::AliphaticNum(e.atomic_num), 1)
                }
            }
            other => return Err(format!("SMARTS 未知原语 '{}'", other as char)),
        };

        let final_expr = if negated {
            AtomExpr::Not(Box::new(prim))
        } else {
            prim
        };
        parts.push(final_expr);
        i += consumed;
    }

    if parts.len() == 1 {
        parts.pop().ok_or_else(|| "SMARTS 原子表达式为空".to_string())
    } else {
        Ok(AtomExpr::And(parts))
    }
}

fn read_uint(bytes: &[u8], start: usize) -> Result<(u8, usize), String> {
    let mut p = start;
    let mut val = 0u8;
    while p < bytes.len() && bytes[p].is_ascii_digit() {
        val = val.saturating_mul(10).saturating_add(bytes[p] - b'0');
        p += 1;
    }
    if p == start {
        Err("SMARTS 缺少整数参数".to_string())
    } else {
        Ok((val, p - start))
    }
}

fn read_opt_uint(bytes: &[u8], start: usize, default: u8) -> (u8, usize) {
    let mut p = start;
    let mut val = 0u8;
    while p < bytes.len() && bytes[p].is_ascii_digit() {
        val = val.saturating_mul(10).saturating_add(bytes[p] - b'0');
        p += 1;
    }
    if p == start {
        (default, 0)
    } else {
        (val, p - start)
    }
}

fn eval_atom_expr(
    expr: &AtomExpr,
    ai: usize,
    graph: &ChemGraph,
    topo: &MolTopology,
    rings: &RingInfo,
) -> bool {
    let atom = &graph.atoms[ai];
    match expr {
        AtomExpr::Any => true,
        AtomExpr::Aromatic => rings.atom_is_aromatic[ai],
        AtomExpr::Aliphatic => !rings.atom_is_aromatic[ai],
        AtomExpr::AtomicNum(z) => atom.atomic_num == *z,
        AtomExpr::AromaticNum(z) => atom.atomic_num == *z && rings.atom_is_aromatic[ai],
        AtomExpr::AliphaticNum(z) => atom.atomic_num == *z && !rings.atom_is_aromatic[ai],
        AtomExpr::Degree(d) => topo.degree[ai] == *d,
        AtomExpr::TotalConn(x) => topo.degree[ai].saturating_add(atom.implicit_h) == *x,
        AtomExpr::TotalH(h) => {
            let exp_h = topo
                .neighbors(ai)
                .iter()
                .filter(|e| graph.atoms[e.to].atomic_num == 1)
                .count() as u8;
            atom.implicit_h.saturating_add(exp_h) == *h
        }
        AtomExpr::Valence(v) => topo.bond_order_sum[ai].saturating_add(atom.implicit_h) == *v,
        AtomExpr::InRing => rings.atom_in_ring[ai],
        AtomExpr::RingCount(rc) => {
            let c = rings.rings.iter().filter(|r| r.contains(&ai)).count() as u8;
            c == *rc
        }
        AtomExpr::RingSize(rs) => rings.atom_smallest_ring[ai] == *rs,
        AtomExpr::Charge(q) => atom.formal_charge == *q,
        AtomExpr::Not(inner) => !eval_atom_expr(inner, ai, graph, topo, rings),
        AtomExpr::And(list) => list.iter().all(|e| eval_atom_expr(e, ai, graph, topo, rings)),
        AtomExpr::Or(list) => list.iter().any(|e| eval_atom_expr(e, ai, graph, topo, rings)),
    }
}

#[inline]
fn eval_bond_expr(expr: BondExpr, order: u8, in_ring: bool, is_arom: bool) -> bool {
    match expr {
        BondExpr::Single => order == 1 && !is_arom,
        BondExpr::Double => order == 2 && !is_arom,
        BondExpr::Triple => order == 3,
        BondExpr::Aromatic => is_arom,
        BondExpr::SingleOrAromatic => order == 1 || is_arom,
        BondExpr::Any => true,
        BondExpr::Ring => in_ring,
    }
}

/// 判定分子是否匹配给定 SMARTS 字符串
pub fn smarts_match(graph: &ChemGraph, smarts: &str) -> Result<bool, String> {
    let pat = parse_smarts(smarts)?;
    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);
    Ok(!find_smarts_matches_with_ctx(graph, &topo, &rings, &pat, 1).is_empty())
}

/// 批量匹配多个分子（单次 SMARTS 编译 + O(1) 位掩码预筛选）
pub fn batch_smarts_match(graphs: &[&ChemGraph], smarts: &str) -> Result<Vec<bool>, String> {
    let pat = parse_smarts(smarts)?;
    let mut results = Vec::with_capacity(graphs.len());
    for &g in graphs {
        let topo = MolTopology::from_graph(g);
        let rings = perceive_rings_and_aromaticity(g, &topo);
        let screen = MolScreeningProfile::from_ctx(g, &rings);
        if !pat.passes_screen(&screen) {
            results.push(false);
        } else {
            results.push(!find_smarts_matches_with_ctx(g, &topo, &rings, &pat, 1).is_empty());
        }
    }
    Ok(results)
}

/// 返回所有 SMARTS 匹配映射（原子索引向量）
pub fn find_smarts_matches(
    graph: &ChemGraph,
    pat: &SmartsPattern,
    max_matches: usize,
) -> Vec<Vec<usize>> {
    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);
    find_smarts_matches_with_ctx(graph, &topo, &rings, pat, max_matches)
}

pub fn find_smarts_matches_with_ctx(
    graph: &ChemGraph,
    topo: &MolTopology,
    rings: &RingInfo,
    pat: &SmartsPattern,
    max_matches: usize,
) -> Vec<Vec<usize>> {
    let screen = MolScreeningProfile::from_ctx(graph, rings);
    find_smarts_matches_with_screen(graph, topo, rings, &screen, pat, max_matches)
}

/// 复用已计算的 `MolScreeningProfile` 执行预筛选 + MRV 剪枝匹配
pub fn find_smarts_matches_with_screen(
    graph: &ChemGraph,
    topo: &MolTopology,
    rings: &RingInfo,
    screen: &MolScreeningProfile,
    pat: &SmartsPattern,
    max_matches: usize,
) -> Vec<Vec<usize>> {
    let qn = pat.atoms.len();
    let tn = graph.atoms.len();
    if qn == 0 || qn > tn || max_matches == 0 || !pat.passes_screen(screen) {
        return Vec::new();
    }

    let mut candidates: Vec<Vec<usize>> = Vec::with_capacity(qn);
    for qi in 0..qn {
        let min_deg = pat.q_adj[qi].len();
        let mut cands = Vec::new();
        for ti in 0..tn {
            if topo.degree[ti] as usize >= min_deg
                && eval_atom_expr(&pat.atoms[qi], ti, graph, topo, rings)
            {
                cands.push(ti);
            }
        }
        if cands.is_empty() {
            return Vec::new();
        }
        candidates.push(cands);
    }

    // MRV（最少候选优先）+ 连通性优先构建查询访问顺序，加速剪枝同时保持输出按原查询下标对齐
    let mut order: Vec<usize> = Vec::with_capacity(qn);
    let mut in_order = vec![false; qn];
    for step in 0..qn {
        let mut best_q = usize::MAX;
        let mut best_connected = false;
        let mut best_cands = usize::MAX;
        let mut best_deg = 0usize;
        for qi in 0..qn {
            if in_order[qi] {
                continue;
            }
            let connected = step > 0 && pat.q_adj[qi].iter().any(|&(nb, _)| in_order[nb]);
            let c_len = candidates[qi].len();
            let deg = pat.q_adj[qi].len();
            let better = best_q == usize::MAX
                || (connected && !best_connected)
                || (connected == best_connected
                    && (c_len < best_cands || (c_len == best_cands && deg > best_deg)));
            if better {
                best_q = qi;
                best_connected = connected;
                best_cands = c_len;
                best_deg = deg;
            }
        }
        order.push(best_q);
        in_order[best_q] = true;
    }

    // 预计算每一步需要检查的前驱约束（仅检查已排在当前步之前的邻接查询原子）
    let mut pos_in_order = vec![0usize; qn];
    for (step, &qi) in order.iter().enumerate() {
        pos_in_order[qi] = step;
    }
    let mut step_checks: Vec<Vec<(usize, BondExpr)>> = Vec::with_capacity(qn);
    for (step, &qi) in order.iter().enumerate() {
        let mut checks = Vec::new();
        for &(nb, bexpr) in &pat.q_adj[qi] {
            if pos_in_order[nb] < step {
                checks.push((nb, bexpr));
            }
        }
        step_checks.push(checks);
    }

    let mut q_to_t = vec![usize::MAX; qn];
    let mut t_used = vec![false; tn];
    let mut out = Vec::new();

    smarts_dfs(
        0,
        qn,
        &order,
        &step_checks,
        &candidates,
        topo,
        rings,
        &mut q_to_t,
        &mut t_used,
        max_matches,
        &mut out,
    );
    out
}

#[allow(clippy::too_many_arguments)]
fn smarts_dfs(
    step: usize,
    qn: usize,
    order: &[usize],
    step_checks: &[Vec<(usize, BondExpr)>],
    candidates: &[Vec<usize>],
    topo: &MolTopology,
    rings: &RingInfo,
    q_to_t: &mut [usize],
    t_used: &mut [bool],
    max_matches: usize,
    out: &mut Vec<Vec<usize>>,
) {
    if out.len() >= max_matches {
        return;
    }
    if step == qn {
        out.push(q_to_t.to_vec());
        return;
    }

    let qi = order[step];
    let checks = &step_checks[step];

    // 若当前查询原子连有已映射的前驱原子，直接沿前驱的靶图邻接边扩展（比扫全局 candidates 更快）
    if let Some(&(anchor_q, anchor_bexpr)) = checks.first() {
        let anchor_t = q_to_t[anchor_q];
        for e in topo.neighbors(anchor_t) {
            let ti = e.to;
            if t_used[ti] {
                continue;
            }
            if !eval_bond_expr(
                anchor_bexpr,
                e.order,
                rings.bond_in_ring[e.bond_idx],
                rings.bond_is_aromatic[e.bond_idx],
            ) {
                continue;
            }
            if candidates[qi].binary_search(&ti).is_err() {
                continue;
            }
            let mut ok = true;
            for &(prev_q, bexpr) in &checks[1..] {
                let prev_t = q_to_t[prev_q];
                let edge_ok = topo.neighbors(ti).iter().any(|ne| {
                    ne.to == prev_t
                        && eval_bond_expr(
                            bexpr,
                            ne.order,
                            rings.bond_in_ring[ne.bond_idx],
                            rings.bond_is_aromatic[ne.bond_idx],
                        )
                });
                if !edge_ok {
                    ok = false;
                    break;
                }
            }
            if !ok {
                continue;
            }
            q_to_t[qi] = ti;
            t_used[ti] = true;
            smarts_dfs(
                step + 1,
                qn,
                order,
                step_checks,
                candidates,
                topo,
                rings,
                q_to_t,
                t_used,
                max_matches,
                out,
            );
            t_used[ti] = false;
            q_to_t[qi] = usize::MAX;
            if out.len() >= max_matches {
                return;
            }
        }
        return;
    }

    // 首个原子或新连通分量首原子：遍历其候选表
    for &ti in &candidates[qi] {
        if t_used[ti] {
            continue;
        }
        q_to_t[qi] = ti;
        t_used[ti] = true;
        smarts_dfs(
            step + 1,
            qn,
            order,
            step_checks,
            candidates,
            topo,
            rings,
            q_to_t,
            t_used,
            max_matches,
            out,
        );
        t_used[ti] = false;
        q_to_t[qi] = usize::MAX;
        if out.len() >= max_matches {
            return;
        }
    }
}

struct CompiledFgEntry {
    name: &'static str,
    name_zh: &'static str,
    smarts: &'static str,
    category: &'static str,
    pattern: SmartsPattern,
}

fn functional_group_library() -> &'static [CompiledFgEntry] {
    static LIB: OnceLock<Vec<CompiledFgEntry>> = OnceLock::new();
    LIB.get_or_init(|| {
        const RAW: &[(&str, &str, &str, &str)] = &[
            ("Carboxylic Acid", "羧酸", "[CX3](=O)[OX2H1]", "carbonyl"),
            ("Ester", "酯基", "[CX3](=O)[OX2][#6]", "carbonyl"),
            ("Amide", "酰胺", "[CX3](=O)[NX3]", "carbonyl"),
            ("Aldehyde", "醛基", "[CX3H1](=O)[#6]", "carbonyl"),
            ("Ketone", "酮羰基", "[#6][CX3](=O)[#6]", "carbonyl"),
            ("Phenol", "酚羟基", "[OX2H1]c1ccccc1", "hydroxyl"),
            ("Alcohol", "醇羟基", "[CX4][OX2H1]", "hydroxyl"),
            ("Primary Amine", "伯胺", "[NX3H2][#6]", "amine"),
            ("Secondary Amine", "仲胺", "[NX3H1]([#6])[#6]", "amine"),
            ("Nitrile", "氰基/腈", "[CX2]#[NX1]", "nitrogen"),
            ("Nitro", "硝基", "[NX3+1](=O)[O-1]", "nitrogen"),
            ("Sulfonamide", "磺酰胺", "[SX4](=O)(=O)[NX3]", "sulfur"),
            ("Epoxide", "环氧基", "C1OC1", "ring"),
            ("Alkene", "烯烃双键", "[CX3]=[CX3]", "unsaturation"),
            ("Alkyne", "炔烃三键", "[CX2]#[CX2]", "unsaturation"),
            ("Aromatic Ring", "芳环", "a1aaaaa1", "aromatic"),
        ];
        RAW.iter()
            .filter_map(|&(name, name_zh, smarts, category)| {
                parse_smarts(smarts).ok().map(|pattern| CompiledFgEntry {
                    name,
                    name_zh,
                    smarts,
                    category,
                    pattern,
                })
            })
            .collect()
    })
}

/// 复用已构建上下文执行官能团识别（避免重复计算拓扑与 SSSR）
pub fn detect_functional_groups_with_ctx(
    graph: &ChemGraph,
    topo: &MolTopology,
    rings: &RingInfo,
    screen: &MolScreeningProfile,
) -> Vec<FunctionalGroupHit> {
    let mut hits = Vec::new();
    for entry in functional_group_library() {
        let matches = find_smarts_matches_with_screen(graph, topo, rings, screen, &entry.pattern, 32);
        if !matches.is_empty() {
            let mut seen = std::collections::HashSet::new();
            let mut unique = Vec::new();
            for m in matches {
                let mut key = m.clone();
                key.sort_unstable();
                if seen.insert(key) {
                    unique.push(m);
                }
            }
            hits.push(FunctionalGroupHit {
                name: entry.name.to_string(),
                name_zh: entry.name_zh.to_string(),
                smarts: entry.smarts.to_string(),
                category: entry.category.to_string(),
                count: unique.len(),
                atom_indices: unique,
            });
        }
    }
    hits
}

/// 内置 16 类高频有机官能团与药物化学警示结构自动识别器（OnceLock 预编译缓存）
pub fn detect_functional_groups(graph: &ChemGraph) -> Vec<FunctionalGroupHit> {
    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);
    let screen = MolScreeningProfile::from_ctx(graph, &rings);
    detect_functional_groups_with_ctx(graph, &topo, &rings, &screen)
}
