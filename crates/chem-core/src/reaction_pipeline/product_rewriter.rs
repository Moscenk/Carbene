//! Pure-Rust deterministic product graph rewriter (`product_rewriter.rs`).
//!
//! Single source of truth for all 26 exported functions in `src/kernel/productGraphRewriter.ts`:
//! - Small molecule/ion standard graph constructors (via `parse_smiles` + `generate_2d_coords`)
//! - Strict valence-guarded `finalize_and_validate_graph`
//! - All 22 conserved elementary-reaction product rewriters
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::layout_2d::generate_2d_coords;
use crate::rings::perceive_rings_and_aromaticity;
use crate::smiles::parse_smiles;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathwayProductSpecCore {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub smiles: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub graph: Option<ChemGraph>,
    pub title: String,
    pub coeff: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_byproduct: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spin_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductRewriteEnvelope {
    pub products: Vec<PathwayProductSpecCore>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_aldehyde: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub site_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_g_kj_mol: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub safety_warning: Option<String>,
}

fn is_alkali_z(z: u8) -> bool {
    matches!(z, 3 | 11 | 19 | 37 | 55)
}

fn is_metal_cation_z(z: u8) -> bool {
    matches!(
        z,
        3 | 4 | 11 | 12 | 13 | 19 | 20 | 24 | 25 | 26 | 27 | 28 | 29 | 30 | 37 | 38 | 47 | 55 | 56 | 82
    )
}

fn alkali_zh(sym: &str) -> &str {
    match sym {
        "Li" => "锂",
        "Na" => "钠",
        "K" => "钾",
        "Rb" => "铷",
        "Cs" => "铯",
        _ => sym,
    }
}

fn alkali_z_zh(z: u8) -> &'static str {
    match z {
        3 => "锂",
        11 => "钠",
        _ => "钾",
    }
}

fn sym_to_z(sym: &str) -> Option<u8> {
    match sym {
        "H" => Some(1), "Li" => Some(3), "B" => Some(5), "C" => Some(6), "N" => Some(7),
        "O" => Some(8), "F" => Some(9), "Na" => Some(11), "Mg" => Some(12), "Al" => Some(13),
        "Si" => Some(14), "P" => Some(15), "S" => Some(16), "Cl" => Some(17), "K" => Some(19),
        "Ca" => Some(20), "Cr" => Some(24), "Mn" => Some(25), "Fe" => Some(26), "Cu" => Some(29),
        "Zn" => Some(30), "Br" => Some(35), "Ag" => Some(47), "I" => Some(53), "Ba" => Some(56),
        "Pb" => Some(82),
        _ => None,
    }
}

fn mk_atom(id: u32, z: u8, charge: i8, implicit_h: u8, x: f64, y: f64) -> AtomNode {
    AtomNode {
        id,
        atomic_num: z,
        formal_charge: charge,
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h,
        pos_2d: [x, y],
        pos_3d: None,
        isotope: None,
        r_group_label: None,
        superatom_label: None,
        explicit_zero_h: None,
    }
}

fn mk_bond(id: u32, from: u32, to: u32, order: u8, stereo: BondStereo) -> BondEdge {
    BondEdge { id, from, to, order, stereo }
}

fn mk_raw(id: String, atoms: Vec<AtomNode>, bonds: Vec<BondEdge>) -> ChemGraph {
    ChemGraph {
        id,
        revision: 1,
        atoms,
        bonds,
        overlays: Default::default(),
        stereo: Default::default(),
        coordination: Default::default(),
    }
}

pub(crate) fn build_adj(g: &ChemGraph) -> HashMap<u32, Vec<(u32, u8)>> {
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for a in &g.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &g.bonds {
        adj.entry(b.from).or_default().push((b.to, b.order));
        adj.entry(b.to).or_default().push((b.from, b.order));
    }
    adj
}

fn aromatic_id_set(g: &ChemGraph) -> HashSet<u32> {
    let topo = MolTopology::from_graph(g);
    let rinfo = perceive_rings_and_aromaticity(g, &topo);
    let mut set: HashSet<u32> = g
        .atoms
        .iter()
        .enumerate()
        .filter_map(|(i, a)| if rinfo.atom_is_aromatic.get(i).copied().unwrap_or(false) { Some(a.id) } else { None })
        .collect();
    for id in crate::delocalized_pi::aromatic_system_atom_ids(g) {
        set.insert(id);
    }
    for b in &g.bonds {
        if b.order == 4 {
            set.insert(b.from);
            set.insert(b.to);
        }
    }
    set
}

fn has_h_on_atom(g: &ChemGraph, adj: &HashMap<u32, Vec<(u32, u8)>>, aid: u32) -> bool {
    let amap: HashMap<u32, &AtomNode> = g.atoms.iter().map(|a| (a.id, a)).collect();
    if amap.get(&aid).map(|a| a.implicit_h > 0).unwrap_or(false) {
        return true;
    }
    adj.get(&aid)
        .map(|nbs| nbs.iter().any(|(to, _)| amap.get(to).map(|x| x.atomic_num == 1).unwrap_or(false)))
        .unwrap_or(false)
}

fn gcd_i32(a: i32, b: i32) -> i32 {
    let (mut x, mut y) = (a.abs(), b.abs());
    while y != 0 {
        let t = y;
        y = x % y;
        x = t;
    }
    x.max(1)
}

/// Renumber atoms 1..N, deduplicate bonds, run L1 overlay refresh, and enforce strict valence checks.
pub fn finalize_and_validate_graph(g: &ChemGraph, id_suffix: &str) -> Option<ChemGraph> {
    if g.atoms.is_empty() {
        return None;
    }
    let mut id_map: HashMap<u32, u32> = HashMap::new();
    let new_atoms: Vec<AtomNode> = g
        .atoms
        .iter()
        .enumerate()
        .map(|(idx, a)| {
            let nid = (idx + 1) as u32;
            id_map.insert(a.id, nid);
            let mut copy = a.clone();
            copy.id = nid;
            copy
        })
        .collect();
    let mut new_bonds: Vec<BondEdge> = Vec::new();
    let mut seen: BTreeSet<(u32, u32)> = BTreeSet::new();
    for b in &g.bonds {
        let (Some(&f), Some(&t)) = (id_map.get(&b.from), id_map.get(&b.to)) else { continue; };
        if f == t {
            continue;
        }
        let key = if f < t { (f, t) } else { (t, f) };
        if !seen.insert(key) {
            continue;
        }
        let mut bc = b.clone();
        bc.id = (new_bonds.len() + 1) as u32;
        bc.from = f;
        bc.to = t;
        new_bonds.push(bc);
    }

    let mut analyzed = mk_raw(format!("l0-prod-{id_suffix}"), new_atoms, new_bonds);
    refresh_l1_overlays(&mut analyzed);

    let mut bo_sum: HashMap<u32, f64> = HashMap::new();
    for b in &analyzed.bonds {
        let ord = if b.order == 4 { 1.5 } else { b.order as f64 };
        *bo_sum.entry(b.from).or_insert(0.0) += ord;
        *bo_sum.entry(b.to).or_insert(0.0) += ord;
    }
    let adj = build_adj(&analyzed);
    let amap: HashMap<u32, &AtomNode> = analyzed.atoms.iter().map(|a| (a.id, a)).collect();
    for a in &analyzed.atoms {
        let total = bo_sum.get(&a.id).copied().unwrap_or(0.0) + a.implicit_h as f64;
        if a.atomic_num == 6 && total > 4.6 { return None; }
        if a.atomic_num == 7 && total > 4.6 { return None; }
        if a.atomic_num == 8 && total > 3.6 { return None; }
        if a.atomic_num == 9 && total > 1.5 && a.formal_charge == 0 { return None; }
        if matches!(a.atomic_num, 17 | 35 | 53) {
            let bonded_ox_f = adj
                .get(&a.id)
                .map(|xs| xs.iter().any(|(to, _)| matches!(amap.get(to).map(|x| x.atomic_num).unwrap_or(0), 8 | 9)))
                .unwrap_or(false);
            if bonded_ox_f {
                if total > 7.5 { return None; }
            } else if total > 1.5 && a.formal_charge == 0 {
                return None;
            }
        }
    }
    Some(analyzed)
}

fn split_components(g: &ChemGraph) -> Vec<ChemGraph> {
    let adj = build_adj(g);
    let mut visited: HashSet<u32> = HashSet::new();
    let mut comps: Vec<ChemGraph> = Vec::new();
    for a in &g.atoms {
        if !visited.insert(a.id) {
            continue;
        }
        let mut ids: HashSet<u32> = HashSet::new();
        let mut q = VecDeque::new();
        q.push_back(a.id);
        while let Some(cur) = q.pop_front() {
            ids.insert(cur);
            if let Some(nbs) = adj.get(&cur) {
                for &(to, _) in nbs {
                    if visited.insert(to) {
                        q.push_back(to);
                    }
                }
            }
        }
        let sub_atoms: Vec<AtomNode> = g.atoms.iter().filter(|x| ids.contains(&x.id)).cloned().collect();
        let sub_bonds: Vec<BondEdge> = g.bonds.iter().filter(|b| ids.contains(&b.from) && ids.contains(&b.to)).cloned().collect();
        comps.push(mk_raw(format!("{}-c{}", g.id, comps.len()), sub_atoms, sub_bonds));
    }
    comps
}

fn strip_one_h(g: &mut ChemGraph, atom_id: u32) -> bool {
    let explicit_h = g.bonds.iter().find_map(|b| {
        let other = if b.from == atom_id { Some(b.to) } else if b.to == atom_id { Some(b.from) } else { None }?;
        g.atoms.iter().find(|a| a.id == other && a.atomic_num == 1).map(|a| a.id)
    });
    if let Some(hid) = explicit_h {
        g.bonds.retain(|b| b.from != hid && b.to != hid);
        g.atoms.retain(|a| a.id != hid);
        return true;
    }
    if let Some(a) = g.atoms.iter_mut().find(|a| a.id == atom_id) {
        if a.implicit_h > 0 {
            a.implicit_h -= 1;
            return true;
        }
    }
    false
}

fn merge_and_bond(g_a: &ChemGraph, atom_a: u32, g_b: &ChemGraph, atom_b: u32, order: u8, suffix: &str) -> Option<ChemGraph> {
    let max_id_a = g_a.atoms.iter().map(|a| a.id).max().unwrap_or(0);
    let max_x_a = g_a.atoms.iter().map(|a| a.pos_2d[0]).fold(f64::NEG_INFINITY, f64::max);
    let min_x_b = g_b.atoms.iter().map(|a| a.pos_2d[0]).fold(f64::INFINITY, f64::min);
    let shift_x = if max_x_a.is_finite() && min_x_b.is_finite() { max_x_a - min_x_b + 95.0 } else { 95.0 };

    let mut atoms = g_a.atoms.clone();
    for a in &g_b.atoms {
        let mut copy = a.clone();
        copy.id += max_id_a;
        copy.pos_2d = [copy.pos_2d[0] + shift_x, copy.pos_2d[1]];
        atoms.push(copy);
    }
    let mut bonds = g_a.bonds.clone();
    for b in &g_b.bonds {
        bonds.push(mk_bond((bonds.len() + 1) as u32, b.from + max_id_a, b.to + max_id_a, b.order, b.stereo));
    }
    bonds.push(mk_bond((bonds.len() + 1) as u32, atom_a, atom_b + max_id_a, order, BondStereo::None));
    finalize_and_validate_graph(&mk_raw(format!("merged-{suffix}"), atoms, bonds), suffix)
}

fn combine_as_salt(frags: &[ChemGraph], suffix: &str) -> Option<ChemGraph> {
    let mut atoms: Vec<AtomNode> = Vec::new();
    let mut bonds: Vec<BondEdge> = Vec::new();
    let mut id_off = 0u32;
    let mut x_off = 0.0_f64;
    for f in frags {
        let min_x = f.atoms.iter().map(|a| a.pos_2d[0]).fold(0.0_f64, f64::min);
        let max_x = f.atoms.iter().map(|a| a.pos_2d[0]).fold(0.0_f64, f64::max);
        for a in &f.atoms {
            let mut copy = a.clone();
            copy.id += id_off;
            copy.pos_2d = [copy.pos_2d[0] - min_x + x_off, copy.pos_2d[1]];
            atoms.push(copy);
        }
        for b in &f.bonds {
            bonds.push(mk_bond((bonds.len() + 1) as u32, b.from + id_off, b.to + id_off, b.order, b.stereo));
        }
        id_off += f.atoms.iter().map(|a| a.id).max().unwrap_or(0);
        x_off += (max_x - min_x + 70.0).max(70.0);
    }
    finalize_and_validate_graph(&mk_raw(format!("salt-{suffix}"), atoms, bonds), suffix)
}

fn from_smi(smi: &str, suffix: &str) -> Option<ChemGraph> {
    let mut g = parse_smiles(smi, &format!("std-{suffix}")).ok()?;
    generate_2d_coords(&mut g);
    refresh_l1_overlays(&mut g);
    Some(g)
}

/// Standard small molecule / inorganic ion graph constructors (compact SMILES + 2D SDG).
pub fn build_standard_small_graph(key: &str, suffix: &str) -> Option<ChemGraph> {
    let s = if suffix.is_empty() { key } else { suffix };
    match key {
        "H2O" => finalize_and_validate_graph(&mk_raw(format!("std-{s}"), vec![mk_atom(1, 8, 0, 2, 0.0, 0.0)], vec![]), s),
        "CO2" => from_smi("O=C=O", s),
        "H2" => finalize_and_validate_graph(
            &mk_raw(format!("std-{s}"), vec![mk_atom(1, 1, 0, 0, -25.0, 0.0), mk_atom(2, 1, 0, 0, 25.0, 0.0)], vec![mk_bond(1, 1, 2, 1, BondStereo::None)]),
            s,
        ),
        "O2" => from_smi("O=O", s),
        "KCl" => finalize_and_validate_graph(&mk_raw(format!("std-{s}"), vec![mk_atom(1, 19, 1, 0, -35.0, 0.0), mk_atom(2, 17, -1, 0, 35.0, 0.0)], vec![]), s),
        "NaCl" => finalize_and_validate_graph(&mk_raw(format!("std-{s}"), vec![mk_atom(1, 11, 1, 0, -35.0, 0.0), mk_atom(2, 17, -1, 0, 35.0, 0.0)], vec![]), s),
        "SO2" => from_smi("O=S=O", s),
        "HCl" => finalize_and_validate_graph(&mk_raw(format!("std-{s}"), vec![mk_atom(1, 17, 0, 1, 0.0, 0.0)], vec![]), s),
        "HBr" => finalize_and_validate_graph(&mk_raw(format!("std-{s}"), vec![mk_atom(1, 35, 0, 1, 0.0, 0.0)], vec![]), s),
        "HI" => finalize_and_validate_graph(&mk_raw(format!("std-{s}"), vec![mk_atom(1, 53, 0, 1, 0.0, 0.0)], vec![]), s),
        "I2" => from_smi("II", s),
        "Br2" => from_smi("BrBr", s),
        "Cl2" => from_smi("ClCl", s),
        "HPO3^2-" => from_smi("[PH](=O)([O-])[O-]", s),
        "SO3^2-" => from_smi("O=S([O-])[O-]", s),
        "H3PO3" => from_smi("O=[PH](O)O", s),
        "H3PO4" => from_smi("O=P(O)(O)O", s),
        "PO4^3-" => from_smi("O=P([O-])([O-])[O-]", s),
        "SO4^2-" => from_smi("O=S(=O)([O-])[O-]", s),
        "CO3^2-" => from_smi("O=C([O-])[O-]", s),
        "NO3-" => from_smi("O=[N+]([O-])[O-]", s),
        "OH-" => finalize_and_validate_graph(&mk_raw(format!("std-{s}"), vec![mk_atom(1, 8, -1, 1, 0.0, 0.0)], vec![]), s),
        "I-" => finalize_and_validate_graph(&mk_raw(format!("std-{s}"), vec![mk_atom(1, 53, -1, 0, 0.0, 0.0)], vec![]), s),
        "Br-" => finalize_and_validate_graph(&mk_raw(format!("std-{s}"), vec![mk_atom(1, 35, -1, 0, 0.0, 0.0)], vec![]), s),
        "S4O6^2-" => from_smi("[O-]S(=O)(=O)SSS(=O)(=O)[O-]", s),
        "MnO2" => from_smi("O=[Mn]=O", s),
        "Cr2O3" => from_smi("O=[Cr]O[Cr]=O", s),
        "AlO2-" => from_smi("[O-][Al]=O", s),
        "BO2-" => from_smi("[O-]B=O", s),
        "Al2O3" => from_smi("O=[Al]O[Al]=O", s),
        "i-C4H10" => from_smi("CC(C)C", s),
        "i-C4H8" => from_smi("CC(=C)C", s),
        "Al(OH)3" => from_smi("O[Al](O)O", s),
        "EtOH" => from_smi("CCO", s),
        _ => None,
    }
}

fn parse_ion_spec(label: &str) -> Option<(ChemGraph, i32)> {
    let poly: Option<(&str, i32)> = match label {
        "SO4^2-" => Some(("SO4^2-", -2)),
        "CO3^2-" => Some(("CO3^2-", -2)),
        "NO3-" => Some(("NO3-", -1)),
        "OH-" => Some(("OH-", -1)),
        "PO4^3-" => Some(("PO4^3-", -3)),
        "S4O6^2-" => Some(("S4O6^2-", -2)),
        "HPO3^2-" => Some(("HPO3^2-", -2)),
        "SO3^2-" => Some(("SO3^2-", -2)),
        "AlO2-" => Some(("AlO2-", -1)),
        "BO2-" => Some(("BO2-", -1)),
        _ => None,
    };
    if let Some((key, q)) = poly {
        let suf: String = label.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
        return build_standard_small_graph(key, &suf).map(|g| (g, q));
    }
    let bytes = label.as_bytes();
    let mut i = 0;
    if i >= bytes.len() || !bytes[i].is_ascii_uppercase() {
        return None;
    }
    i += 1;
    if i < bytes.len() && bytes[i].is_ascii_lowercase() {
        i += 1;
    }
    let sym = &label[..i];
    let z = sym_to_z(sym)?;
    let rest = &label[i..];
    let sign = if rest.ends_with('+') { 1 } else if rest.ends_with('-') { -1 } else { return None; };
    let digits: String = rest[..rest.len() - 1].chars().filter(|c| c.is_ascii_digit()).collect();
    let mag: i32 = if digits.is_empty() { 1 } else { digits.parse().ok()? };
    let charge = sign * mag;
    let g = finalize_and_validate_graph(&mk_raw(format!("ion-{sym}"), vec![mk_atom(1, z, charge as i8, 0, 0.0, 0.0)], vec![]), sym)?;
    Some((g, charge))
}

pub fn build_full_ion_pair_graph(cation: &str, anion: &str, suffix: &str) -> Option<ChemGraph> {
    let (cg, cq) = parse_ion_spec(cation)?;
    let (ag, aq) = parse_ion_spec(anion)?;
    if cq <= 0 || aq >= 0 {
        return None;
    }
    let g = gcd_i32(cq, -aq);
    let n_cat = (-aq / g) as usize;
    let n_an = (cq / g) as usize;
    let mut frags: Vec<ChemGraph> = Vec::with_capacity(n_cat + n_an);
    for _ in 0..n_cat {
        frags.push(cg.clone());
    }
    for _ in 0..n_an {
        frags.push(ag.clone());
    }
    combine_as_salt(&frags, suffix)
}

fn split_salt_spectators(g: &ChemGraph) -> (Vec<ChemGraph>, Vec<ChemGraph>, Vec<ChemGraph>) {
    let mut cations = Vec::new();
    let mut anions = Vec::new();
    let mut neutrals = Vec::new();
    for c in split_components(g) {
        let q: i32 = c.atoms.iter().map(|a| a.formal_charge as i32).sum();
        if q > 0 && c.atoms.len() == 1 && is_metal_cation_z(c.atoms[0].atomic_num) {
            cations.push(c);
        } else if q < 0 {
            anions.push(c);
        } else {
            neutrals.push(c);
        }
    }
    (cations, anions, neutrals)
}

pub(crate) fn mk_prod(graph: ChemGraph, title: String, coeff: i32, is_byproduct: Option<bool>, notes: Option<String>, spin_label: Option<String>) -> PathwayProductSpecCore {
    PathwayProductSpecCore { smiles: None, graph: Some(graph), title, coeff, is_byproduct, notes, spin_label }
}

pub(crate) fn is_alkali_z_pub(z: u8) -> bool { is_alkali_z(z) }
pub(crate) fn alkali_zh_pub(sym: &str) -> &str { alkali_zh(sym) }
pub(crate) fn alkali_z_zh_pub(z: u8) -> &'static str { alkali_z_zh(z) }
pub(crate) fn mk_atom_pub(id: u32, z: u8, charge: i8, implicit_h: u8, x: f64, y: f64) -> AtomNode { mk_atom(id, z, charge, implicit_h, x, y) }
pub(crate) fn mk_bond_pub(id: u32, from: u32, to: u32, order: u8, stereo: BondStereo) -> BondEdge { mk_bond(id, from, to, order, stereo) }
pub(crate) fn mk_raw_pub(id: String, atoms: Vec<AtomNode>, bonds: Vec<BondEdge>) -> ChemGraph { mk_raw(id, atoms, bonds) }
pub(crate) fn split_components_pub(g: &ChemGraph) -> Vec<ChemGraph> { split_components(g) }
pub(crate) fn strip_one_h_pub(g: &mut ChemGraph, atom_id: u32) -> bool { strip_one_h(g, atom_id) }
pub(crate) fn merge_and_bond_pub(g_a: &ChemGraph, atom_a: u32, g_b: &ChemGraph, atom_b: u32, order: u8, suffix: &str) -> Option<ChemGraph> { merge_and_bond(g_a, atom_a, g_b, atom_b, order, suffix) }
pub(crate) fn combine_as_salt_pub(frags: &[ChemGraph], suffix: &str) -> Option<ChemGraph> { combine_as_salt(frags, suffix) }
pub(crate) fn split_salt_spectators_pub(g: &ChemGraph) -> (Vec<ChemGraph>, Vec<ChemGraph>, Vec<ChemGraph>) { split_salt_spectators(g) }
pub(crate) fn aromatic_id_set_pub(g: &ChemGraph) -> HashSet<u32> { aromatic_id_set(g) }
pub(crate) fn has_h_on_atom_pub(g: &ChemGraph, adj: &HashMap<u32, Vec<(u32, u8)>>, aid: u32) -> bool { has_h_on_atom(g, adj, aid) }
pub(crate) fn from_smi_pub(smi: &str, suffix: &str) -> Option<ChemGraph> { from_smi(smi, suffix) }

pub fn insoluble_pair_title_pub(cat: &str, an: &str) -> Option<&'static str> {
    insoluble_pair_title(cat, an)
}

fn insoluble_pair_title(cat: &str, an: &str) -> Option<&'static str> {
    match (cat, an) {
        ("Ag+", "Cl-") => Some("AgCl↓ (白色沉淀)"),
        ("Ag+", "Br-") => Some("AgBr↓ (淡黄色沉淀)"),
        ("Ag+", "I-") => Some("AgI↓ (黄色沉淀)"),
        ("Ag+", "CO3^2-") => Some("Ag₂CO₃↓ (淡黄色沉淀)"),
        ("Ag+", "OH-") => Some("Ag₂O↓ (棕褐色沉淀)"),
        ("Ag+", "S^2-") => Some("Ag₂S↓ (黑色沉淀)"),
        ("Pb2+", "Cl-") => Some("PbCl₂↓ (白色沉淀)"),
        ("Pb2+", "Br-") => Some("PbBr₂↓ (白色沉淀)"),
        ("Pb2+", "I-") => Some("PbI₂↓ (亮黄色沉淀)"),
        ("Pb2+", "SO4^2-") => Some("PbSO₄↓ (白色沉淀)"),
        ("Pb2+", "CO3^2-") => Some("PbCO₃↓ (白色沉淀)"),
        ("Pb2+", "OH-") => Some("Pb(OH)₂↓ (白色沉淀)"),
        ("Pb2+", "S^2-") => Some("PbS↓ (黑色沉淀)"),
        ("Ba2+", "SO4^2-") => Some("BaSO₄↓ (白色沉淀)"),
        ("Ba2+", "CO3^2-") => Some("BaCO₃↓ (白色沉淀)"),
        ("Ca2+", "CO3^2-") => Some("CaCO₃↓ (白色沉淀)"),
        ("Cu2+", "OH-") => Some("Cu(OH)₂↓ (蓝色絮状沉淀)"),
        ("Cu2+", "CO3^2-") => Some("CuCO₃↓ (蓝绿色沉淀)"),
        ("Cu2+", "S^2-") => Some("CuS↓ (黑色沉淀)"),
        ("Al3+", "OH-") => Some("Al(OH)₃↓ (白色胶状沉淀)"),
        ("Fe3+", "OH-") => Some("Fe(OH)₃↓ (红褐色沉淀)"),
        ("Fe2+", "OH-") => Some("Fe(OH)₂↓ (白色/灰绿色沉淀)"),
        ("Fe2+", "CO3^2-") => Some("FeCO₃↓ (浅色沉淀)"),
        ("Fe2+", "S^2-") => Some("FeS↓ (黑色沉淀)"),
        ("Mg2+", "OH-") => Some("Mg(OH)₂↓ (白色沉淀)"),
        ("Mg2+", "CO3^2-") => Some("MgCO₃↓ (白色沉淀)"),
        ("Zn2+", "OH-") => Some("Zn(OH)₂↓ (白色沉淀)"),
        ("Zn2+", "CO3^2-") => Some("ZnCO₃↓ (白色沉淀)"),
        ("Zn2+", "S^2-") => Some("ZnS↓ (白色沉淀)"),
        _ => None,
    }
}

fn cation_zh(cat: &str) -> Option<&'static str> {
    match cat {
        "K+" => Some("钾"), "Na+" => Some("钠"), "Li+" => Some("锂"), "NH4+" => Some("铵"), "H+" => Some("氢"),
        "Ag+" => Some("银"), "Cu+" => Some("亚铜"), "Cu2+" => Some("铜"), "Fe2+" => Some("亚铁"), "Fe3+" => Some("铁"),
        "Ca2+" => Some("钙"), "Mg2+" => Some("镁"), "Ba2+" => Some("钡"), "Sr2+" => Some("锶"), "Zn2+" => Some("锌"),
        "Pb2+" => Some("铅"), "Mn2+" => Some("锰"), "Al3+" => Some("铝"), "Cr3+" => Some("铬"), "Ni2+" => Some("镍"),
        "Co2+" => Some("钴"), "Hg2+" => Some("汞"), "Cd2+" => Some("镉"), "Sn2+" => Some("亚锡"),
        _ => None,
    }
}

fn anion_zh(an: &str) -> Option<&'static str> {
    match an {
        "SO4^2-" | "SO42-" => Some("硫酸"), "HSO4-" => Some("硫酸氢"), "NO3-" => Some("硝酸"), "NO2-" => Some("亚硝酸"),
        "Cl-" => Some("氯化"), "Br-" => Some("溴化"), "I-" => Some("碘化"), "F-" => Some("氟化"),
        "S2-" | "S^2-" => Some("硫化"), "CN-" => Some("氰化"), "SCN-" => Some("硫氰酸"),
        "CO3^2-" | "CO32-" => Some("碳酸"), "HCO3-" => Some("碳酸氢"), "PO4^3-" | "PO43-" => Some("磷酸"),
        "SO3^2-" | "SO32-" => Some("亚硫酸"), "OH-" => Some("氢氧化"), "AlO2-" => Some("偏铝酸"),
        _ => None,
    }
}

fn poly_anion_label(key: &str) -> Option<&'static str> {
    match key {
        "HO" => Some("OH-"),
        "O4S" => Some("SO4^2-"),
        "CO3" => Some("CO3^2-"),
        "NO3" => Some("NO3-"),
        "O4P" => Some("PO4^3-"),
        "O3S" => Some("SO3^2-"),
        "AlO2" => Some("AlO2-"),
        "BO2" => Some("BO2-"),
        "HO3P" => Some("HPO3^2-"),
        _ => None,
    }
}

pub fn build_ionic_precipitation_products(
    g1: &ChemGraph,
    g2: &ChemGraph,
    cat_label: &str,
    an_label: &str,
    ppt_title: &str,
) -> Option<Vec<PathwayProductSpecCore>> {
    struct IonUnit { label: String, graph: ChemGraph, src: u8 }
    let collect = |g: &ChemGraph, src: u8| -> (Vec<IonUnit>, Vec<IonUnit>, usize) {
        let mut cats = Vec::new();
        let mut ans = Vec::new();
        let mut waters = 0usize;
        for c in split_components(g) {
            let q: i32 = c.atoms.iter().map(|a| a.formal_charge as i32).sum();
            if q == 0 {
                if compute_summary(&c).formula == "H2O" {
                    waters += 1;
                }
                continue;
            }
            if q > 0 {
                if c.atoms.len() == 1 && is_metal_cation_z(c.atoms[0].atomic_num) {
                    let sym = element_by_num(c.atoms[0].atomic_num).symbol;
                    if !sym.is_empty() {
                        let lbl = if q > 1 { format!("{sym}{q}+") } else { format!("{sym}+") };
                        cats.push(IonUnit { label: lbl, graph: c, src });
                    }
                }
                continue;
            }
            let mut counts: BTreeMap<String, usize> = BTreeMap::new();
            for a in &c.atoms {
                let sym = element_by_num(a.atomic_num).symbol;
                if sym.is_empty() { continue; }
                *counts.entry(sym.to_string()).or_insert(0) += 1;
                if a.implicit_h > 0 {
                    *counts.entry("H".to_string()).or_insert(0) += a.implicit_h as usize;
                }
            }
            let total: usize = counts.values().sum();
            let lbl = if total == 1 {
                let sym = element_by_num(c.atoms[0].atomic_num).symbol;
                if sym.is_empty() { None } else if q < -1 { Some(format!("{sym}^{}-", -q)) } else { Some(format!("{sym}-")) }
            } else {
                let key: String = counts.iter().map(|(s, &n)| if n > 1 { format!("{s}{n}") } else { s.clone() }).collect();
                poly_anion_label(&key).map(String::from)
            };
            if let Some(l) = lbl {
                ans.push(IonUnit { label: l, graph: c, src });
            }
        }
        (cats, ans, waters)
    };
    let (c1, a1, w1) = collect(g1, 1);
    let (c2, a2, w2) = collect(g2, 2);
    let mut all_cats: Vec<IonUnit> = Vec::new();
    let mut seen_c = HashSet::new();
    for u in c1.into_iter().chain(c2) {
        if seen_c.insert(u.label.clone()) {
            all_cats.push(u);
        }
    }
    let mut all_ans: Vec<IonUnit> = Vec::new();
    let mut seen_a = HashSet::new();
    for u in a1.into_iter().chain(a2) {
        if seen_a.insert(u.label.clone()) {
            all_ans.push(u);
        }
    }

    let mut precips: BTreeMap<(String, String), String> = BTreeMap::new();
    precips.insert((cat_label.to_string(), an_label.to_string()), ppt_title.to_string());
    for c in &all_cats {
        for a in &all_ans {
            if let Some(t) = insoluble_pair_title(&c.label, &a.label) {
                precips.entry((c.label.clone(), a.label.clone())).or_insert_with(|| t.to_string());
            }
        }
    }

    let mut products: Vec<PathwayProductSpecCore> = Vec::new();
    for ((cat, an), title) in &precips {
        if let Some(graph) = build_full_ion_pair_graph(cat, an, &format!("{cat}-{an}")) {
            products.push(PathwayProductSpecCore {
                smiles: None,
                graph: Some(graph),
                title: title.clone(),
                coeff: 1,
                is_byproduct: None,
                notes: Some("难溶离子化合物沉淀".to_string()),
                spin_label: None,
            });
        }
    }
    if products.is_empty() {
        return None;
    }

    let p_cats: HashSet<&str> = precips.keys().map(|(c, _)| c.as_str()).collect();
    let p_ans: HashSet<&str> = precips.keys().map(|(_, a)| a.as_str()).collect();
    let spec_cats: Vec<&IonUnit> = all_cats.iter().filter(|c| !p_cats.contains(c.label.as_str())).collect();
    let spec_ans: Vec<&IonUnit> = all_ans.iter().filter(|a| !p_ans.contains(a.label.as_str())).collect();

    let mut added: HashSet<(String, String)> = HashSet::new();
    let mut push_salt = |cat: &str, an: &str| {
        if !added.insert((cat.to_string(), an.to_string())) {
            return;
        }
        let Some(graph) = build_full_ion_pair_graph(cat, an, &format!("spec-{cat}-{an}")) else { return; };
        let title = match (cation_zh(cat), anion_zh(an)) {
            (Some(cn), Some(an_n)) => {
                if cat == "H+" {
                    if let Some(stem) = an_n.strip_suffix('化') { format!("氢{stem}酸") }
                    else if an_n == "氢氧化" { "水".to_string() }
                    else { an_n.to_string() }
                } else if an_n.ends_with('化') || an_n == "氢氧化" {
                    format!("{an_n}{cn}")
                } else {
                    format!("{an_n}{cn}")
                }
            }
            _ => compute_summary(&graph).formula,
        };
        products.push(PathwayProductSpecCore {
            smiles: None,
            graph: Some(graph),
            title,
            coeff: 1,
            is_byproduct: Some(true),
            notes: Some("复分解反应生成的旁观可溶盐".to_string()),
            spin_label: None,
        });
    };

    if !spec_cats.is_empty() && !spec_ans.is_empty() {
        for c in &spec_cats {
            let partner = spec_ans.iter().find(|a| a.src != c.src).or_else(|| spec_ans.first());
            if let Some(p) = partner {
                push_salt(&c.label, &p.label);
            }
        }
    } else if !spec_cats.is_empty() {
        for c in &spec_cats {
            if let Some(p) = all_ans.iter().find(|a| a.src == c.src) {
                push_salt(&c.label, &p.label);
            }
        }
    } else if !spec_ans.is_empty() {
        for a in &spec_ans {
            let mut protonated = a.graph.clone();
            if let Some(neg) = protonated.atoms.iter_mut().find(|x| x.formal_charge < 0) {
                let add_h = neg.formal_charge.unsigned_abs();
                neg.formal_charge = 0;
                neg.implicit_h = neg.implicit_h.saturating_add(add_h);
                if let Some(bp) = finalize_and_validate_graph(&protonated, &format!("spec-acid-{}", a.label)) {
                    products.push(PathwayProductSpecCore {
                        smiles: None,
                        graph: Some(bp),
                        title: "游离酸副产物".to_string(),
                        coeff: 1,
                        is_byproduct: Some(true),
                        notes: Some("复分解沉淀释放的游离酸副产物".to_string()),
                        spin_label: None,
                    });
                }
            }
        }
    }

    let water_cnt = w1 + w2;
    if water_cnt > 0 {
        if let Some(h2o) = build_standard_small_graph("H2O", "spec-hydrate-water") {
            products.push(PathwayProductSpecCore {
                smiles: None,
                graph: Some(h2o),
                title: "水".to_string(),
                coeff: water_cnt as i32,
                is_byproduct: Some(true),
                notes: Some("反应物释放的结晶水/水合水".to_string()),
                spin_label: None,
            });
        }
    }
    Some(products)
}

pub fn build_enhanced_proton_transfer_products(
    acid_graph: &ChemGraph,
    acid_proton_atom_id: u32,
    acid_title: &str,
    base_graph: &ChemGraph,
    base_acceptor_atom_id: u32,
    base_title: &str,
) -> Option<Vec<PathwayProductSpecCore>> {
    let mut acid = acid_graph.clone();
    let mut base = base_graph.clone();

    let passed_atom = acid.atoms.iter().find(|a| a.id == acid_proton_atom_id)?.clone();
    let acid_heavy_id: u32;
    let acid_heavy_q: i8;
    if passed_atom.atomic_num == 1 {
        let bond = acid.bonds.iter().find(|b| b.from == passed_atom.id || b.to == passed_atom.id)?;
        let cid = if bond.from == passed_atom.id { bond.to } else { bond.from };
        acid.bonds.retain(|b| b.from != passed_atom.id && b.to != passed_atom.id);
        acid.atoms.retain(|a| a.id != passed_atom.id);
        let carrier = acid.atoms.iter_mut().find(|a| a.id == cid)?;
        carrier.formal_charge = carrier.formal_charge.saturating_sub(1);
        acid_heavy_id = cid;
        acid_heavy_q = carrier.formal_charge;
    } else {
        if !strip_one_h(&mut acid, passed_atom.id) {
            return None;
        }
        let carrier = acid.atoms.iter_mut().find(|a| a.id == passed_atom.id)?;
        carrier.formal_charge = carrier.formal_charge.saturating_sub(1);
        acid_heavy_id = passed_atom.id;
        acid_heavy_q = carrier.formal_charge;
    }
    let _ = acid_heavy_id;

    let base_atom = base.atoms.iter_mut().find(|a| a.id == base_acceptor_atom_id)?;
    base_atom.implicit_h = base_atom.implicit_h.saturating_add(1);
    base_atom.formal_charge = base_atom.formal_charge.saturating_add(1);

    // Divalent alkaline-earth hydroxide M(OH)2 + 2 HA -> MA2 + 2 H2O
    if let Some(div_cat) = base.atoms.iter().find(|a| matches!(a.atomic_num, 12 | 20 | 38 | 56) && a.formal_charge == 2).cloned() {
        let oh_cnt = base.atoms.iter().filter(|a| a.atomic_num == 8 && a.formal_charge == -1 && a.implicit_h == 1).count();
        if oh_cnt == 2 && acid_heavy_q == -1 {
            let cat_frag = mk_raw("div-cat".into(), vec![mk_atom(1, div_cat.atomic_num, 2, 0, 0.0, 0.0)], vec![]);
            if let (Some(salt_g), Some(h2o)) = (
                combine_as_salt(&[cat_frag, acid.clone(), acid.clone()], "pt-div-salt"),
                build_standard_small_graph("H2O", "pt-div-h2o"),
            ) {
                return Some(vec![
                    PathwayProductSpecCore { smiles: None, graph: Some(salt_g), title: format!("{acid_title}盐"), coeff: 1, is_byproduct: None, notes: Some("二价碱土氢氧化物完全中和生成的盐".into()), spin_label: None },
                    PathwayProductSpecCore { smiles: None, graph: Some(h2o), title: "水".into(), coeff: 2, is_byproduct: Some(true), notes: Some("酸碱中和生成的水".into()), spin_label: None },
                ]);
            }
        }
    }

    // Move exact 1 charge-equivalent of alkali spectator cations
    let mut moved_salt = false;
    if acid_heavy_q < 0 {
        let needed = acid_heavy_q.unsigned_abs() as i32;
        let mut moved_q = 0i32;
        let mut move_ids: HashSet<u32> = HashSet::new();
        let mut to_move: Vec<AtomNode> = Vec::new();
        for cat in &base.atoms {
            if is_alkali_z(cat.atomic_num) && cat.formal_charge > 0 && moved_q + cat.formal_charge as i32 <= needed {
                moved_q += cat.formal_charge as i32;
                move_ids.insert(cat.id);
                to_move.push(cat.clone());
            }
        }
        if !to_move.is_empty() {
            base.atoms.retain(|a| !move_ids.contains(&a.id));
            let mut max_id = acid.atoms.iter().map(|a| a.id).max().unwrap_or(0);
            let max_x = acid.atoms.iter().map(|a| a.pos_2d[0]).fold(0.0_f64, f64::max);
            for (i, mut cat) in to_move.into_iter().enumerate() {
                max_id += 1;
                cat.id = max_id;
                cat.implicit_h = 0;
                cat.pos_2d = [max_x + 65.0 + (i as f64) * 35.0, 15.0];
                acid.atoms.push(cat);
            }
            moved_salt = true;
        }
    }
    for a in acid.atoms.iter_mut().chain(base.atoms.iter_mut()) {
        if is_alkali_z(a.atomic_num) && a.formal_charge > 0 {
            a.implicit_h = 0;
        }
    }

    let acid_final = finalize_and_validate_graph(&acid, "pt-acid")?;
    let mut base_final = finalize_and_validate_graph(&base, "pt-base")?;

    let q_sum = |g: &ChemGraph| g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>();
    if q_sum(acid_graph) + q_sum(base_graph) != q_sum(&acid_final) + q_sum(&base_final) {
        return None;
    }
    let count_all = |gs: &[&ChemGraph]| -> BTreeMap<u8, i32> {
        let mut m = BTreeMap::new();
        for g in gs {
            for a in &g.atoms {
                *m.entry(a.atomic_num).or_insert(0) += 1;
                if a.implicit_h > 0 {
                    *m.entry(1).or_insert(0) += a.implicit_h as i32;
                }
            }
        }
        m
    };
    if count_all(&[acid_graph, base_graph]) != count_all(&[&acid_final, &base_final]) {
        return None;
    }

    let mut base_sum = compute_summary(&base_final);
    let mut is_hncs = false;
    if base_sum.formula == "CHNS" && base_final.atoms.iter().all(|a| a.formal_charge == 0) {
        if let Some(hncs) = from_smi("N=C=S", "pt-hncs") {
            base_final = hncs;
            base_sum = compute_summary(&base_final);
            is_hncs = true;
        }
    }

    let acid_f = compute_summary(&acid_final).formula;
    let acid_q = q_sum(&acid_final);
    let clean_acid = acid_title.trim_start_matches(['浓', '稀', '无', '水', '发', '烟', '冰']).trim();
    let clean_acid = if clean_acid.is_empty() { acid_title } else { clean_acid };
    let metal_zh = if acid_final.atoms.iter().any(|a| a.atomic_num == 19) { "钾" }
        else if acid_final.atoms.iter().any(|a| a.atomic_num == 11) { "钠" }
        else if acid_final.atoms.iter().any(|a| a.atomic_num == 3) { "锂" }
        else { "" };
    let conj_title = match acid_f.as_str() {
        "HKO4S" => "硫酸氢钾".into(), "HNaO4S" => "硫酸氢钠".into(), "HLiO4S" => "硫酸氢锂".into(),
        "HO4S" if acid_q == -1 => "硫酸氢根".into(),
        "K2O4S" => "硫酸钾".into(), "Na2O4S" => "硫酸钠".into(),
        "H2KO4P" => "磷酸二氢钾".into(), "H2NaO4P" => "磷酸二氢钠".into(), "H2LiO4P" => "磷酸二氢锂".into(),
        "HK2O4P" => "磷酸氢二钾".into(), "HNa2O4P" => "磷酸氢二钠".into(),
        "CHKO3" => "碳酸氢钾".into(), "CHNaO3" => "碳酸氢钠".into(), "CHLiO3" => "碳酸氢锂".into(),
        "CK2O3" => "碳酸钾".into(), "CNa2O3" => "碳酸钠".into(),
        "HKO3S" => "亚硫酸氢钾".into(), "HNaO3S" => "亚硫酸氢钠".into(), "HLiO3S" => "亚硫酸氢锂".into(),
        "HKS" => "硫氢化钾".into(), "HNaS" => "硫氢化钠".into(), "HLiS" => "硫氢化锂".into(),
        "C2HKO4" => "草酸氢钾".into(), "C2HNaO4" => "草酸氢钠".into(),
        "ClK" => "氯化钾".into(), "ClNa" => "氯化钠".into(), "ClLi" => "氯化锂".into(),
        "BrK" => "溴化钾".into(), "BrNa" => "溴化钠".into(), "BrLi" => "溴化锂".into(),
        "IK" => "碘化钾".into(), "INa" => "碘化钠".into(), "ILi" => "碘化锂".into(),
        "FK" => "氟化钾".into(), "FNa" => "氟化钠".into(), "FLi" => "氟化锂".into(),
        "KNO3" => "硝酸钾".into(), "NNaO3" => "硝酸钠".into(), "LiNO3" => "硝酸锂".into(),
        _ if moved_salt && !metal_zh.is_empty() => {
            if clean_acid.ends_with('酸') { format!("{clean_acid}{metal_zh}") } else { format!("{clean_acid}{metal_zh}盐") }
        }
        _ if moved_salt => format!("{clean_acid}盐"),
        _ => format!("{clean_acid}共轭碱"),
    };

    if base_sum.formula == "CH2O3" && base_final.atoms.iter().all(|a| a.formal_charge == 0) {
        if let (Some(h2o), Some(co2)) = (build_standard_small_graph("H2O", "pt-h2o"), build_standard_small_graph("CO2", "pt-co2")) {
            return Some(vec![
                PathwayProductSpecCore { smiles: None, graph: Some(acid_final), title: if moved_salt { format!("{acid_title}盐") } else { format!("{acid_title}共轭碱") }, coeff: 1, is_byproduct: None, notes: Some("质子转移后生成的共轭碱盐".into()), spin_label: None },
                PathwayProductSpecCore { smiles: None, graph: Some(h2o), title: "水".into(), coeff: 1, is_byproduct: Some(true), notes: Some("碳酸分解副产物".into()), spin_label: None },
                PathwayProductSpecCore { smiles: None, graph: Some(co2), title: "二氧化碳".into(), coeff: 1, is_byproduct: Some(true), notes: Some("碳酸自发分解逸出 CO₂ 气体".into()), spin_label: None },
            ]);
        }
    }
    if base_sum.formula == "H2O3S" && base_final.atoms.iter().all(|a| a.formal_charge == 0) {
        if let (Some(h2o), Some(so2)) = (build_standard_small_graph("H2O", "pt-h2o-so2"), build_standard_small_graph("SO2", "pt-so2")) {
            return Some(vec![
                PathwayProductSpecCore { smiles: None, graph: Some(acid_final), title: if moved_salt { format!("{acid_title}盐") } else { format!("{acid_title}共轭碱") }, coeff: 1, is_byproduct: None, notes: Some("质子转移后生成的共轭碱盐".into()), spin_label: None },
                PathwayProductSpecCore { smiles: None, graph: Some(h2o), title: "水".into(), coeff: 1, is_byproduct: Some(true), notes: Some("亚硫酸分解副产物".into()), spin_label: None },
                PathwayProductSpecCore { smiles: None, graph: Some(so2), title: "二氧化硫".into(), coeff: 1, is_byproduct: Some(true), notes: Some("亚硫酸自发分解逸出刺激性 SO₂ 气体".into()), spin_label: None },
            ]);
        }
    }

    let base_is_h2o = base_sum.formula == "H2O";
    Some(vec![
        PathwayProductSpecCore {
            smiles: None,
            graph: Some(acid_final),
            title: conj_title,
            coeff: 1,
            is_byproduct: Some(false),
            notes: Some(if moved_salt { "质子转移后酸阴离子与金属阳离子成盐" } else { "质子转移后酸的共轭碱" }.into()),
            spin_label: None,
        },
        PathwayProductSpecCore {
            smiles: None,
            graph: Some(base_final),
            title: if base_is_h2o { "水".into() } else if is_hncs { "异硫氰酸".into() } else { format!("{base_title}质子化产物") },
            coeff: 1,
            is_byproduct: Some(base_is_h2o),
            notes: Some(if base_is_h2o {
                "酸碱中和生成的水"
            } else if is_hncs {
                "质子转移后碱的共轭酸（主导互变异构体 HNCS，H–N=C=S，比硫醇式 HSCN 更稳定）"
            } else {
                "质子转移后碱的共轭酸"
            }.into()),
            spin_label: None,
        },
    ])
}

pub fn has_isocyanate_group(graph: &ChemGraph) -> bool {
    let adj = build_adj(graph);
    let amap: HashMap<u32, &AtomNode> = graph.atoms.iter().map(|a| (a.id, a)).collect();
    let arom = aromatic_id_set(graph);
    for c in &graph.atoms {
        if c.atomic_num != 6 || c.formal_charge != 0 { continue; }
        let nbs = adj.get(&c.id).map(Vec::as_slice).unwrap_or(&[]);
        if nbs.len() != 2 { continue; }
        let has_o = nbs.iter().any(|(to, ord)| {
            *ord == 2 && !arom.contains(to) && amap.get(to).map(|o| o.atomic_num == 8 && o.formal_charge == 0 && adj.get(to).map(Vec::len).unwrap_or(0) == 1).unwrap_or(false)
        });
        let has_n = nbs.iter().any(|(to, ord)| {
            if *ord != 2 || arom.contains(to) { return false; }
            let Some(n) = amap.get(to) else { return false; };
            if n.atomic_num != 7 || n.formal_charge != 0 { return false; }
            let nn = adj.get(to).map(Vec::as_slice).unwrap_or(&[]);
            nn.len() <= 2 && nn.iter().all(|(nto, nord)| *nto == c.id || (*nord == 1 && amap.get(nto).map(|x| x.atomic_num != 8).unwrap_or(false)))
        });
        if has_o && has_n { return true; }
    }
    false
}
