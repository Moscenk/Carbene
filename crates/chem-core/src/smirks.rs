//! 纯 Rust SMIRKS 反应变换引擎（支持正向反应模板、逆合成断键模板与多组分反应）
//!
//! 语法：`reactant_smarts >> product_template`（亦兼容 `reactants > agents > products`）
//! 特性：
//! - 通过原子映射号 `:n`（如 `[C:1](=[O:2])[O:3] >> [C:1](=[O:2])Cl`）精确追踪成键、断键、键级与电荷变化；
//! - 自动保留所有非反应中心旁观取代基（spectator atoms/bonds）；
//! - 自动移除反应物模板中未映射的离去基原子，并插入产物模板中新增的未映射原子；
//! - 产物自动重算隐式氢/孤对电子、拆分连通分量，并按规范 SMILES（Canonical SMILES）去重。

use std::collections::{HashMap, HashSet};
use serde::{Deserialize, Serialize};

use crate::descriptors::refresh_l1_overlays;
use crate::elements::element_by_symbol;
use crate::fukui_enum::split_connected_components;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::layout_2d::generate_2d_coords;
use crate::rings::perceive_rings_and_aromaticity;
use crate::smarts::{find_smarts_matches_with_ctx, parse_smarts, SmartsPattern};
use crate::smiles::to_canonical_smiles;
use crate::topology::MolTopology;

#[derive(Debug, Clone)]
pub struct ProductTemplateAtom {
    pub map_num: Option<u16>,
    pub atomic_num: Option<u8>,
    pub formal_charge: Option<i8>,
    pub is_aromatic: bool,
}

#[derive(Debug, Clone)]
pub struct ProductTemplate {
    pub raw: String,
    pub atoms: Vec<ProductTemplateAtom>,
    /// (u, v, bond_order)
    pub bonds: Vec<(usize, usize, u8)>,
}

#[derive(Debug, Clone)]
pub struct SmirksTransform {
    pub raw: String,
    pub reactant_pattern: SmartsPattern,
    /// 每个反应物查询原子所属的 `.` 分隔组分编号（0, 1, ...）
    pub reactant_component_ids: Vec<usize>,
    pub reactant_component_count: usize,
    pub product_template: ProductTemplate,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SmirksProductSet {
    pub products: Vec<ChemGraph>,
    pub product_smiles: Vec<String>,
    pub canonical_key: String,
}

/// 解析 SMIRKS 字符串为可重复执行的 `SmirksTransform`
pub fn parse_smirks(smirks: &str) -> Result<SmirksTransform, String> {
    let trimmed = smirks.trim();
    let (lhs, rhs) = if let Some((l, r)) = trimmed.split_once(">>") {
        (l.trim(), r.trim())
    } else {
        let parts: Vec<&str> = trimmed.split('>').collect();
        if parts.len() == 3 {
            (parts[0].trim(), parts[2].trim())
        } else {
            return Err("SMIRKS 格式错误：必须包含 '>>' 或 'r>a>p'".to_string());
        }
    };

    if lhs.is_empty() || rhs.is_empty() {
        return Err("SMIRKS 反应物或产物模板不能为空".to_string());
    }

    let reactant_pattern = parse_smarts(lhs)?;
    let (reactant_component_ids, reactant_component_count) =
        compute_reactant_components(lhs, reactant_pattern.atoms.len());
    let product_template = parse_product_template(rhs)?;

    Ok(SmirksTransform {
        raw: trimmed.to_string(),
        reactant_pattern,
        reactant_component_ids,
        reactant_component_count,
        product_template,
    })
}

/// 统计反应物 SMARTS 中每个原子所属的 `.` 分隔组分编号
fn compute_reactant_components(lhs: &str, expected_atoms: usize) -> (Vec<usize>, usize) {
    let mut comp_ids = Vec::with_capacity(expected_atoms);
    let mut comp = 0usize;
    for part in lhs.split('.') {
        let p = part.trim();
        if p.is_empty() {
            continue;
        }
        if let Ok(sub) = parse_smarts(p) {
            for _ in 0..sub.atoms.len() {
                comp_ids.push(comp);
            }
            comp += 1;
        }
    }
    if comp_ids.len() != expected_atoms {
        return (vec![0; expected_atoms], 1);
    }
    (comp_ids, comp.max(1))
}

/// 解析产物模板（SMILES/SMARTS 子集，保留原子映射号、元素、电荷与键级）
fn parse_product_template(rhs: &str) -> Result<ProductTemplate, String> {
    let bytes = rhs.as_bytes();
    let mut atoms: Vec<ProductTemplateAtom> = Vec::new();
    let mut bonds: Vec<(usize, usize, u8)> = Vec::new();
    let mut ring_opens: HashMap<u16, (usize, Option<u8>)> = HashMap::new();
    let mut stack: Vec<Option<usize>> = Vec::new();
    let mut cur: Option<usize> = None;
    let mut pending_order: Option<u8> = None;

    let mut i = 0usize;
    while i < bytes.len() {
        let ch = bytes[i];
        match ch {
            b'(' => {
                stack.push(cur);
                i += 1;
            }
            b')' => {
                cur = stack.pop().ok_or("SMIRKS 产物模板多余的右括号")?;
                pending_order = None;
                i += 1;
            }
            b'.' => {
                cur = None;
                pending_order = None;
                i += 1;
            }
            b'-' => {
                pending_order = Some(1);
                i += 1;
            }
            b'=' => {
                pending_order = Some(2);
                i += 1;
            }
            b'#' => {
                pending_order = Some(3);
                i += 1;
            }
            b':' => {
                pending_order = Some(1);
                i += 1;
            }
            b'0'..=b'9' | b'%' => {
                let rnum = if ch == b'%' {
                    if i + 2 >= bytes.len() {
                        return Err("SMIRKS 产物模板非法环编号".to_string());
                    }
                    let v = ((bytes[i + 1] - b'0') as u16) * 10 + (bytes[i + 2] - b'0') as u16;
                    i += 3;
                    v
                } else {
                    let v = (ch - b'0') as u16;
                    i += 1;
                    v
                };
                let a_idx = cur.ok_or("SMIRKS 产物模板环编号前缺少原子")?;
                if let Some((open_idx, open_ord)) = ring_opens.remove(&rnum) {
                    let ord = pending_order.or(open_ord).unwrap_or(1);
                    bonds.push((open_idx, a_idx, ord));
                } else {
                    ring_opens.insert(rnum, (a_idx, pending_order));
                }
                pending_order = None;
            }
            b'[' => {
                let end = bytes[i + 1..]
                    .iter()
                    .position(|&b| b == b']')
                    .ok_or("SMIRKS 产物模板缺少闭合 ']'")?
                    + i
                    + 1;
                let inner = std::str::from_utf8(&bytes[i + 1..end])
                    .map_err(|_| "SMIRKS 产物模板非法 UTF-8")?;
                let p_atom = parse_product_bracket_atom(inner)?;
                let new_idx = atoms.len();
                atoms.push(p_atom);
                if let Some(prev) = cur {
                    let ord = pending_order.unwrap_or(1);
                    bonds.push((prev, new_idx, ord));
                }
                cur = Some(new_idx);
                pending_order = None;
                i = end + 1;
            }
            _ => {
                let (p_atom, consumed) = parse_product_bare_atom(bytes, i)?;
                let new_idx = atoms.len();
                atoms.push(p_atom);
                if let Some(prev) = cur {
                    let ord = pending_order.unwrap_or(1);
                    bonds.push((prev, new_idx, ord));
                }
                cur = Some(new_idx);
                pending_order = None;
                i += consumed;
            }
        }
    }

    if !ring_opens.is_empty() {
        return Err("SMIRKS 产物模板存在未闭合环".to_string());
    }

    Ok(ProductTemplate {
        raw: rhs.to_string(),
        atoms,
        bonds,
    })
}

fn parse_product_bare_atom(bytes: &[u8], i: usize) -> Result<(ProductTemplateAtom, usize), String> {
    let ch = bytes[i];
    let next = bytes.get(i + 1).copied();
    let (z, arom, consumed) = match (ch, next) {
        (b'C', Some(b'l')) => (Some(17), false, 2),
        (b'B', Some(b'r')) => (Some(35), false, 2),
        (b'B', _) => (Some(5), false, 1),
        (b'C', _) => (Some(6), false, 1),
        (b'N', _) => (Some(7), false, 1),
        (b'O', _) => (Some(8), false, 1),
        (b'P', _) => (Some(15), false, 1),
        (b'S', _) => (Some(16), false, 1),
        (b'F', _) => (Some(9), false, 1),
        (b'I', _) => (Some(53), false, 1),
        (b'c', _) => (Some(6), true, 1),
        (b'n', _) => (Some(7), true, 1),
        (b'o', _) => (Some(8), true, 1),
        (b'p', _) => (Some(15), true, 1),
        (b's', _) => (Some(16), true, 1),
        (b'*', _) => (None, false, 1),
        _ => return Err(format!("SMIRKS 产物模板未知原子 '{}'", ch as char)),
    };
    Ok((
        ProductTemplateAtom {
            map_num: None,
            atomic_num: z,
            formal_charge: None,
            is_aromatic: arom,
        },
        consumed,
    ))
}

fn parse_product_bracket_atom(inner: &str) -> Result<ProductTemplateAtom, String> {
    let (body, map_num) = if let Some(pos) = inner.rfind(':') {
        let suf = &inner[pos + 1..];
        if !suf.is_empty() && suf.bytes().all(|b| b.is_ascii_digit()) {
            let num = suf
                .parse::<u16>()
                .map_err(|_| format!("SMIRKS 非法原子映射号: {suf}"))?;
            (&inner[..pos], Some(num))
        } else {
            (inner, None)
        }
    } else {
        (inner, None)
    };

    let bytes = body.as_bytes();
    let mut i = 0usize;
    // 跳过可选同位素数字
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }

    let mut atomic_num: Option<u8> = None;
    let mut is_aromatic = false;
    if i < bytes.len() {
        match bytes[i] {
            b'*' | b'A' | b'a' => {
                is_aromatic = bytes[i] == b'a';
                i += 1;
            }
            b'#' => {
                i += 1;
                let start = i;
                let mut val = 0u8;
                while i < bytes.len() && bytes[i].is_ascii_digit() {
                    val = val.saturating_mul(10).saturating_add(bytes[i] - b'0');
                    i += 1;
                }
                if i > start {
                    atomic_num = Some(val);
                }
            }
            ch if ch.is_ascii_lowercase() => {
                let z = match ch {
                    b'c' => 6,
                    b'n' => 7,
                    b'o' => 8,
                    b'p' => 15,
                    b's' => 16,
                    b'b' => 5,
                    _ => return Err(format!("SMIRKS 产物未知芳香原子 '{}'", ch as char)),
                };
                atomic_num = Some(z);
                is_aromatic = true;
                i += 1;
            }
            ch if ch.is_ascii_uppercase() => {
                let two = if i + 1 < bytes.len() && bytes[i + 1].is_ascii_lowercase() {
                    element_by_symbol(&body[i..i + 2]).map(|e| (e.atomic_num, 2))
                } else {
                    None
                };
                if let Some((z, c)) = two {
                    atomic_num = Some(z);
                    i += c;
                } else {
                    let e = element_by_symbol(&body[i..i + 1])
                        .ok_or_else(|| format!("SMIRKS 产物未知元素 '{}'", &body[i..i + 1]))?;
                    atomic_num = Some(e.atomic_num);
                    i += 1;
                }
            }
            _ => {}
        }
    }

    // 解析尾部可选手性/氢数/形式电荷（重点提取形式电荷 +/-）
    let mut formal_charge: Option<i8> = None;
    while i < bytes.len() {
        match bytes[i] {
            b'+' | b'-' => {
                let sign: i8 = if bytes[i] == b'+' { 1 } else { -1 };
                i += 1;
                let start = i;
                let mut mag = 0i8;
                while i < bytes.len() && bytes[i].is_ascii_digit() {
                    mag = mag.saturating_mul(10).saturating_add((bytes[i] - b'0') as i8);
                    i += 1;
                }
                if i == start {
                    let mut count = 1i8;
                    while i < bytes.len() && bytes[i] == if sign > 0 { b'+' } else { b'-' } {
                        count += 1;
                        i += 1;
                    }
                    formal_charge = Some(sign * count);
                } else {
                    formal_charge = Some(sign * mag);
                }
            }
            _ => {
                i += 1;
            }
        }
    }

    Ok(ProductTemplateAtom {
        map_num,
        atomic_num,
        formal_charge,
        is_aromatic,
    })
}

/// 将多个反应物合并为带独立 ID 与源分子标记的超级图
fn merge_reactant_graphs(reactants: &[&ChemGraph]) -> (ChemGraph, Vec<usize>) {
    let mut super_atoms: Vec<AtomNode> = Vec::new();
    let mut super_bonds: Vec<BondEdge> = Vec::new();
    let mut atom_mol_idx: Vec<usize> = Vec::new();
    let mut next_atom_id = 1u32;
    let mut next_bond_id = 1u32;

    for (mol_i, g) in reactants.iter().enumerate() {
        let mut id_map: HashMap<u32, u32> = HashMap::with_capacity(g.atoms.len());
        let x_off = (mol_i as f64) * 6.0;
        for a in &g.atoms {
            let new_id = next_atom_id;
            next_atom_id += 1;
            id_map.insert(a.id, new_id);
            let mut na = a.clone();
            na.id = new_id;
            na.pos_2d = [a.pos_2d[0] + x_off, a.pos_2d[1]];
            super_atoms.push(na);
            atom_mol_idx.push(mol_i);
        }
        for b in &g.bonds {
            if let (Some(&u), Some(&v)) = (id_map.get(&b.from), id_map.get(&b.to)) {
                let mut nb = b.clone();
                nb.id = next_bond_id;
                next_bond_id += 1;
                nb.from = u;
                nb.to = v;
                super_bonds.push(nb);
            }
        }
    }

    let mut merged = ChemGraph::new("smirks-super");
    merged.atoms = super_atoms;
    merged.bonds = super_bonds;
    (merged, atom_mol_idx)
}

/// 执行已编译的 SMIRKS 反应变换，返回按规范 SMILES 去重后的所有产物集合
pub fn apply_smirks(
    reactants: &[&ChemGraph],
    transform: &SmirksTransform,
    max_products: usize,
) -> Vec<SmirksProductSet> {
    if reactants.is_empty() || max_products == 0 {
        return Vec::new();
    }

    let (merged, atom_mol_idx) = merge_reactant_graphs(reactants);
    if merged.atoms.is_empty() {
        return Vec::new();
    }

    let topo = MolTopology::from_graph(&merged);
    let rings = perceive_rings_and_aromaticity(&merged, &topo);

    let raw_matches = find_smarts_matches_with_ctx(
        &merged,
        &topo,
        &rings,
        &transform.reactant_pattern,
        (max_products * 8).max(32),
    );
    if raw_matches.is_empty() {
        return Vec::new();
    }

    // 预索引反应物模板中已映射原子间的键（用于断键检测）
    let mut r_mapped_bonds: HashSet<(u16, u16)> = HashSet::new();
    for &(u, v, _) in &transform.reactant_pattern.bonds {
        if let (Some(mu), Some(mv)) = (
            transform.reactant_pattern.atom_maps[u],
            transform.reactant_pattern.atom_maps[v],
        ) {
            let key = if mu < mv { (mu, mv) } else { (mv, mu) };
            r_mapped_bonds.insert(key);
        }
    }

    // 预索引产物模板中映射号 -> 产物模板原子下标
    let mut p_map_to_idx: HashMap<u16, usize> = HashMap::new();
    for (pi, pa) in transform.product_template.atoms.iter().enumerate() {
        if let Some(m) = pa.map_num {
            p_map_to_idx.insert(m, pi);
        }
    }

    let enforce_distinct_mols =
        reactants.len() > 1 && transform.reactant_component_count == reactants.len();

    let mut seen_keys: HashSet<String> = HashSet::new();
    let mut out: Vec<SmirksProductSet> = Vec::new();

    for m in raw_matches {
        if out.len() >= max_products {
            break;
        }

        // 若多分子输入与多组分 SMIRKS 数量一致，确保不同反应物组分分别匹配到不同输入分子
        if enforce_distinct_mols {
            let mut comp_mol: HashMap<usize, usize> = HashMap::new();
            let mut used_mols: HashSet<usize> = HashSet::new();
            let mut cross_ok = true;
            for (qi, &ti) in m.iter().enumerate() {
                let comp = transform.reactant_component_ids[qi];
                let mol = atom_mol_idx[ti];
                if let Some(&prev_mol) = comp_mol.get(&comp) {
                    if prev_mol != mol {
                        cross_ok = false;
                        break;
                    }
                } else {
                    if !used_mols.insert(mol) {
                        cross_ok = false;
                        break;
                    }
                    comp_mol.insert(comp, mol);
                }
            }
            if !cross_ok {
                continue;
            }
        }

        // 1. 建立 map_num -> target_atom_idx 以及需要删除的未映射反应物匹配原子集合
        let mut map_to_target: HashMap<u16, usize> = HashMap::new();
        let mut mapped_targets: HashSet<usize> = HashSet::new();
        let mut removed_targets: HashSet<usize> = HashSet::new();
        for (qi, &ti) in m.iter().enumerate() {
            if let Some(mnum) = transform.reactant_pattern.atom_maps[qi] {
                if p_map_to_idx.contains_key(&mnum) {
                    map_to_target.insert(mnum, ti);
                    mapped_targets.insert(ti);
                } else {
                    // 反应物中带有映射号但在产物模板中消失 -> 视为离去原子删除
                    removed_targets.insert(ti);
                }
            } else {
                // 反应物模板中未映射的原子（如离去基 Cl / OH）予以删除
                removed_targets.insert(ti);
            }
        }

        // 2. 构建产物超级图
        let mut prod = merged.clone();
        let mut max_atom_id = prod.atoms.iter().map(|a| a.id).max().unwrap_or(0);
        let mut max_bond_id = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0);

        // 记录产物模板每个原子对应的最终 atom_id
        let mut p_idx_to_atom_id: Vec<u32> = vec![0; transform.product_template.atoms.len()];

        for (pi, pa) in transform.product_template.atoms.iter().enumerate() {
            if let Some(mnum) = pa.map_num {
                if let Some(&ti) = map_to_target.get(&mnum) {
                    let atom = &mut prod.atoms[ti];
                    if let Some(z) = pa.atomic_num {
                        atom.atomic_num = z;
                    }
                    if let Some(q) = pa.formal_charge {
                        atom.formal_charge = q;
                    }
                    p_idx_to_atom_id[pi] = atom.id;
                    continue;
                }
            }
            // 未映射的产物原子：新增原子节点
            max_atom_id += 1;
            let new_id = max_atom_id;
            let z = pa.atomic_num.unwrap_or(6);
            prod.atoms.push(AtomNode {
                id: new_id,
                atomic_num: z,
                pos_2d: [0.0, 0.0],
                pos_3d: None,
                formal_charge: pa.formal_charge.unwrap_or(0),
                radical_electrons: 0,
                implicit_h: 0,
                lone_pairs: 0,
                isotope: None,
                superatom_label: None,
                r_group_label: None,
                explicit_zero_h: None,
            });
            p_idx_to_atom_id[pi] = new_id;
        }

        // 3. 过滤被删除原子及反应物模板中已断裂的映射键
        let removed_atom_ids: HashSet<u32> = removed_targets
            .iter()
            .map(|&ti| merged.atoms[ti].id)
            .collect();

        // 收集产物模板中的所有新/改键（按 atom_id 归一化对）
        let mut p_bond_map: HashMap<(u32, u32), u8> = HashMap::new();
        for &(pu, pv, ord) in &transform.product_template.bonds {
            let au = p_idx_to_atom_id[pu];
            let av = p_idx_to_atom_id[pv];
            if au == 0 || av == 0 || au == av {
                continue;
            }
            let key = if au < av { (au, av) } else { (av, au) };
            p_bond_map.insert(key, ord);
        }

        // 反应物模板中原有的映射键（若不在 p_bond_map 中，说明已被切断）
        let mut broken_atom_pairs: HashSet<(u32, u32)> = HashSet::new();
        for &(mu, mv) in &r_mapped_bonds {
            if let (Some(&tu), Some(&tv)) = (map_to_target.get(&mu), map_to_target.get(&mv)) {
                let au = merged.atoms[tu].id;
                let av = merged.atoms[tv].id;
                let key = if au < av { (au, av) } else { (av, au) };
                if !p_bond_map.contains_key(&key) {
                    broken_atom_pairs.insert(key);
                }
            }
        }

        prod.atoms.retain(|a| !removed_atom_ids.contains(&a.id));

        let mut existing_pairs: HashSet<(u32, u32)> = HashSet::new();
        prod.bonds.retain_mut(|b| {
            if removed_atom_ids.contains(&b.from) || removed_atom_ids.contains(&b.to) {
                return false;
            }
            let key = if b.from < b.to {
                (b.from, b.to)
            } else {
                (b.to, b.from)
            };
            if broken_atom_pairs.contains(&key) {
                return false;
            }
            if let Some(&new_ord) = p_bond_map.get(&key) {
                b.order = new_ord;
                b.stereo = BondStereo::None;
            }
            existing_pairs.insert(key);
            true
        });

        // 4. 插入产物模板中新建的化学键
        for ((au, av), ord) in p_bond_map {
            if !existing_pairs.contains(&(au, av)) {
                max_bond_id += 1;
                prod.bonds.push(BondEdge {
                    id: max_bond_id,
                    from: au,
                    to: av,
                    order: ord,
                    stereo: BondStereo::None,
                });
            }
        }

        // 5. 重算隐式氢/孤对、拆分连通分量并按规范 SMILES 去重
        prod.perceive_implicit_h_and_lone_pairs();
        let mut components = split_connected_components(&prod);
        if components.is_empty() {
            continue;
        }

        let mut smiles_list: Vec<String> = Vec::with_capacity(components.len());
        for comp in &mut components {
            comp.perceive_implicit_h_and_lone_pairs();
            generate_2d_coords(comp);
            refresh_l1_overlays(comp);
            smiles_list.push(to_canonical_smiles(comp));
        }
        let mut sorted_smi = smiles_list.clone();
        sorted_smi.sort();
        let canonical_key = sorted_smi.join(".");

        if seen_keys.insert(canonical_key.clone()) {
            out.push(SmirksProductSet {
                products: components,
                product_smiles: smiles_list,
                canonical_key,
            });
        }
    }

    out
}

/// 便捷接口：直接用 SMIRKS 字符串作用于反应物图列表
pub fn apply_smirks_str(
    reactants: &[&ChemGraph],
    smirks: &str,
    max_products: usize,
) -> Result<Vec<SmirksProductSet>, String> {
    let tf = parse_smirks(smirks)?;
    Ok(apply_smirks(reactants, &tf, max_products))
}
