//! Pure-Rust byproduct auto-completion, residual decomposition, mild hallucination
//! protonation repair, inert alkane check, rearrangement plausibility, and TM complex detection.
//!
//! Single source of truth for `src/kernel/propertyReactivityEngine.ts` L4621–L5348.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};

use crate::descriptors::compute_summary;
use crate::elements::element_by_num;
use crate::graph::ChemGraph;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmallByproductSpecCore {
    pub formula: String,
    pub smiles: String,
    pub atoms: BTreeMap<u8, i32>,
    pub bond_sum_kj: f64,
    pub is_gas: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchedByproductCore {
    pub spec: SmallByproductSpecCore,
    pub coeff: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoCompleteByproductsResult {
    pub balanced: bool,
    pub byproducts: Vec<MatchedByproductCore>,
    pub byproducts_text: String,
    pub extra_bond_sum_kj: f64,
    pub extra_gas_moles: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unreacted_reactant_detected: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unreacted_formula: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedByproductCore {
    pub formula: String,
    pub smiles: String,
    pub coeff: i32,
    /// "common" | "implausible" | "residual"
    pub plausibility: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DecomposeResidualResult {
    pub extracted: Vec<ExtractedByproductCore>,
    pub residual_formula: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoRepairResult {
    pub repaired: bool,
    pub repaired_graph: Option<ChemGraph>,
    pub repair_summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub byproducts: Option<Vec<MatchedByproductCore>>,
    pub byproducts_text: String,
    pub extra_bond_sum_kj: f64,
    pub extra_gas_moles: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RearrangementPlausibilityResult {
    pub plausible: bool,
    pub bond_edit_distance: i32,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoCompleteByproductsRequest {
    pub reactants: Vec<ChemGraph>,
    pub candidate: ChemGraph,
    #[serde(default)]
    pub reactant_coeffs: Option<Vec<f64>>,
    #[serde(default)]
    pub allow_h2: Option<bool>,
    #[serde(default)]
    pub temp_k: Option<f64>,
    #[serde(default)]
    pub solvent: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RearrangementPlausibilityRequest {
    pub reactants: Vec<ChemGraph>,
    pub candidate: ChemGraph,
    #[serde(default)]
    pub byproducts: Vec<MatchedByproductCore>,
}

fn spec(formula: &str, smiles: &str, atoms: &[(u8, i32)], bond_sum_kj: f64, is_gas: bool) -> SmallByproductSpecCore {
    let mut map = BTreeMap::new();
    for &(z, c) in atoms {
        map.insert(z, c);
    }
    SmallByproductSpecCore {
        formula: formula.to_string(),
        smiles: smiles.to_string(),
        atoms: map,
        bond_sum_kj,
        is_gas,
    }
}

fn small_byproduct_basis() -> Vec<SmallByproductSpecCore> {
    vec![
        // Inorganic small molecules & common gases
        spec("H2O", "O", &[(1, 2), (8, 1)], 926.0, false),
        spec("HCl", "Cl", &[(1, 1), (17, 1)], 431.0, true),
        spec("HBr", "Br", &[(1, 1), (35, 1)], 366.0, true),
        spec("HI", "I", &[(1, 1), (53, 1)], 299.0, true),
        spec("HF", "F", &[(1, 1), (9, 1)], 567.0, true),
        spec("NH3", "N", &[(1, 3), (7, 1)], 1173.0, true),
        spec("CO2", "O=C=O", &[(6, 1), (8, 2)], 1598.0, true),
        spec("H2", "[H][H]", &[(1, 2)], 436.0, true),
        spec("N2", "N#N", &[(7, 2)], 945.0, true),
        spec("H2S", "S", &[(1, 2), (16, 1)], 694.0, true),
        spec("NO2", "[O-][N+]=O", &[(7, 1), (8, 2)], 937.0, true),
        spec("SO2", "O=S=O", &[(16, 1), (8, 2)], 1046.0, true),
        // Common inorganic salts & hydroxides
        spec("LiCl", "[Li+].[Cl-]", &[(3, 1), (17, 1)], 469.0, false),
        spec("LiBr", "[Li+].[Br-]", &[(3, 1), (35, 1)], 423.0, false),
        spec("LiI", "[Li+].[I-]", &[(3, 1), (53, 1)], 352.0, false),
        spec("NaCl", "[Na+].[Cl-]", &[(11, 1), (17, 1)], 411.0, false),
        spec("NaBr", "[Na+].[Br-]", &[(11, 1), (35, 1)], 367.0, false),
        spec("NaI", "[Na+].[I-]", &[(11, 1), (53, 1)], 304.0, false),
        spec("KCl", "[K+].[Cl-]", &[(19, 1), (17, 1)], 427.0, false),
        spec("KBr", "[K+].[Br-]", &[(19, 1), (35, 1)], 380.0, false),
        spec("KI", "[K+].[I-]", &[(19, 1), (53, 1)], 325.0, false),
        spec("NaOH", "[Na+].[OH-]", &[(11, 1), (8, 1), (1, 1)], 760.0, false),
        spec("KOH", "[K+].[OH-]", &[(19, 1), (8, 1), (1, 1)], 760.0, false),
        spec("LiOH", "[Li+].[OH-]", &[(3, 1), (8, 1), (1, 1)], 780.0, false),
        spec("AgCl", "[Ag+].[Cl-]", &[(47, 1), (17, 1)], 314.0, false),
        spec("AgBr", "[Ag+].[Br-]", &[(47, 1), (35, 1)], 293.0, false),
        spec("AgI", "[Ag+].[I-]", &[(47, 1), (53, 1)], 255.0, false),
        // Common organic leaving groups & synthesis byproducts
        spec("CH3OH", "CO", &[(6, 1), (1, 4), (8, 1)], 2039.0, false),
        spec("C2H5OH", "CCO", &[(6, 2), (1, 6), (8, 1)], 3224.0, false),
        spec("iPrOH", "CC(C)O", &[(6, 3), (1, 8), (8, 1)], 4409.0, false),
        spec("tBuOH", "CC(C)(C)O", &[(6, 4), (1, 10), (8, 1)], 5594.0, false),
        spec("PhOH", "Oc1ccccc1", &[(6, 6), (1, 6), (8, 1)], 5970.0, false),
        spec("HCOOH", "O=CO", &[(6, 1), (1, 2), (8, 2)], 2018.0, false),
        spec("AcOH", "CC(=O)O", &[(6, 2), (1, 4), (8, 2)], 3203.0, false),
        spec("EtCO2H", "CCC(=O)O", &[(6, 3), (1, 6), (8, 2)], 4388.0, false),
        spec("BzOH", "O=C(O)c1ccccc1", &[(6, 7), (1, 6), (8, 2)], 7130.0, false),
        spec("MsOH", "CS(=O)(=O)O", &[(6, 1), (1, 4), (16, 1), (8, 3)], 3150.0, false),
        spec("TsOH", "Cc1ccc(S(=O)(=O)O)cc1", &[(6, 7), (1, 8), (16, 1), (8, 3)], 8420.0, false),
        spec("NaOTs", "[Na+].Cc1ccc(S(=O)(=O)[O-])cc1", &[(11, 1), (6, 7), (1, 7), (16, 1), (8, 3)], 8380.0, false),
        spec("Ph3PO", "O=P(c1ccccc1)(c1ccccc1)c1ccccc1", &[(6, 18), (1, 15), (15, 1), (8, 1)], 17450.0, false),
        spec("MeNH2", "CN", &[(6, 1), (1, 5), (7, 1)], 2305.0, false),
        spec("EtNH2", "CCN", &[(6, 2), (1, 7), (7, 1)], 3490.0, false),
        spec("Me2NH", "CNC", &[(6, 2), (1, 7), (7, 1)], 3480.0, false),
        spec("Et3N", "CCN(CC)CC", &[(6, 6), (1, 15), (7, 1)], 8220.0, false),
        spec("CO", "[C-]#[O+]", &[(6, 1), (8, 1)], 1072.0, true),
        spec("CH4", "C", &[(6, 1), (1, 4)], 1652.0, true),
        spec("C2H4", "C=C", &[(6, 2), (1, 4)], 2266.0, true),
        spec("SO3", "O=S(=O)=O", &[(16, 1), (8, 3)], 1422.0, true),
        spec("POCl3", "O=P(Cl)(Cl)Cl", &[(15, 1), (8, 1), (17, 3)], 1522.0, false),
        spec("NH4Cl", "[NH4+].[Cl-]", &[(7, 1), (1, 4), (17, 1)], 1720.0, false),
        spec("NaOAc", "[Na+].CC(=O)[O-]", &[(11, 1), (6, 2), (1, 3), (8, 2)], 3180.0, false),
        spec("KOAc", "[K+].CC(=O)[O-]", &[(19, 1), (6, 2), (1, 3), (8, 2)], 3180.0, false),
        spec("Me2S", "CSC", &[(6, 2), (1, 6), (16, 1)], 3020.0, false),
        spec("DMSO", "CS(=O)C", &[(6, 2), (1, 6), (16, 1), (8, 1)], 3420.0, false),
        spec("B(OH)3", "OB(O)O", &[(5, 1), (8, 3), (1, 3)], 2890.0, false),
        spec("Al(OH)3", "O[Al](O)O", &[(13, 1), (8, 3), (1, 3)], 2940.0, false),
        spec("O2", "O=O", &[(8, 2)], 498.0, true),
        // Common inorganic redox metal oxides/salts
        spec("MnO", "O=[Mn]", &[(25, 1), (8, 1)], 402.0, false),
        spec("Mn(OH)2", "O[Mn]O", &[(25, 1), (8, 2), (1, 2)], 1420.0, false),
        spec("MnCl2", "Cl[Mn]Cl", &[(25, 1), (17, 2)], 690.0, false),
        spec("Cr2O3", "O=[Cr]O[Cr]=O", &[(24, 2), (8, 3)], 1960.0, false),
        spec("Cu2O", "[Cu]O[Cu]", &[(29, 2), (8, 1)], 540.0, false),
        spec("CuO", "O=[Cu]", &[(29, 1), (8, 1)], 343.0, false),
        spec("ZnO", "O=[Zn]", &[(30, 1), (8, 1)], 284.0, false),
        spec("ZnCl2", "Cl[Zn]Cl", &[(30, 1), (17, 2)], 640.0, false),
        spec("ZnBr2", "Br[Zn]Br", &[(30, 1), (35, 2)], 550.0, false),
        spec("MgO", "O=[Mg]", &[(12, 1), (8, 1)], 363.0, false),
        spec("MgCl2", "Cl[Mg]Cl", &[(12, 1), (17, 2)], 760.0, false),
        spec("MgBr2", "Br[Mg]Br", &[(12, 1), (35, 2)], 650.0, false),
        spec("Na2SO4", "[Na+].[Na+].[O-]S(=O)(=O)[O-]", &[(11, 2), (16, 1), (8, 4)], 2450.0, false),
        spec("NaHSO4", "[Na+].OS(=O)(=O)[O-]", &[(11, 1), (1, 1), (16, 1), (8, 4)], 2480.0, false),
        spec("Na2CO3", "[Na+].[Na+].[O-]C(=O)[O-]", &[(11, 2), (6, 1), (8, 3)], 2080.0, false),
        spec("NaHCO3", "[Na+].OC(=O)[O-]", &[(11, 1), (1, 1), (6, 1), (8, 3)], 2100.0, false),
        spec("K2CO3", "[K+].[K+].[O-]C(=O)[O-]", &[(19, 2), (6, 1), (8, 3)], 2080.0, false),
        spec("NaNO2", "[Na+].[O-]N=O", &[(11, 1), (7, 1), (8, 2)], 1050.0, false),
        spec("I2", "II", &[(53, 2)], 151.0, false),
        spec("Br2", "BrBr", &[(35, 2)], 193.0, false),
    ]
}

fn is_anhydrous_aprotic_context(reactants: &[ChemGraph], solvent: Option<&str>) -> bool {
    let Some(s) = solvent else { return false; };
    if !matches!(s, "anhydrous_thf" | "dcm" | "ccl4" | "toluene" | "acetonitrile" | "dmso" | "dmf") {
        return false;
    }
    !reactants.iter().any(|g| compute_summary(g).formula == "H2O")
}

fn is_aqueous_hydroxide(formula: &str) -> bool {
    matches!(formula, "NaOH" | "KOH" | "LiOH" | "Mn(OH)2" | "Al(OH)3" | "B(OH)3")
}

fn count_elements_i32(graphs: &[ChemGraph], coeffs: Option<&[f64]>) -> BTreeMap<u8, i32> {
    let mut m: BTreeMap<u8, i32> = BTreeMap::new();
    for (idx, g) in graphs.iter().enumerate() {
        let c = coeffs.and_then(|cs| cs.get(idx)).copied().unwrap_or(1.0).round().max(0.0) as i32;
        for a in &g.atoms {
            if a.atomic_num == 0 {
                continue;
            }
            *m.entry(a.atomic_num).or_insert(0) += c;
            if a.implicit_h > 0 {
                *m.entry(1).or_insert(0) += (a.implicit_h as i32) * c;
            }
        }
    }
    m
}

fn format_elem_map(m: &BTreeMap<u8, i32>, order: &[u8]) -> String {
    let mut keys: Vec<u8> = m.iter().filter(|&(_, &v)| v > 0).map(|(&k, _)| k).collect();
    keys.sort_by_key(|z| order.iter().position(|x| x == z).unwrap_or(999));
    let mut out = String::new();
    for z in keys {
        let cnt = m.get(&z).copied().unwrap_or(0);
        if cnt <= 0 {
            continue;
        }
        let sym = element_by_num(z).symbol;
        out.push_str(sym);
        if cnt > 1 {
            out.push_str(&cnt.to_string());
        }
    }
    out
}

fn z_to_smiles_sym(z: u8) -> String {
    match z {
        1 => "H".to_string(),
        5 => "B".to_string(),
        6 => "C".to_string(),
        7 => "N".to_string(),
        8 => "O".to_string(),
        9 => "F".to_string(),
        15 => "P".to_string(),
        16 => "S".to_string(),
        17 => "Cl".to_string(),
        35 => "Br".to_string(),
        53 => "I".to_string(),
        _ => format!("[#{z}]"),
    }
}

fn serialize_subtree_to_smiles(g: &ChemGraph, root_id: u32, allowed: &BTreeSet<u32>) -> String {
    let amap: HashMap<u32, _> = g.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for &id in allowed {
        adj.insert(id, Vec::new());
    }
    for b in &g.bonds {
        if allowed.contains(&b.from) && allowed.contains(&b.to) {
            adj.entry(b.from).or_default().push((b.to, b.order));
            adj.entry(b.to).or_default().push((b.from, b.order));
        }
    }
    let mut visited: BTreeSet<u32> = BTreeSet::new();
    let mut ring_nums: HashMap<(u32, u32), u32> = HashMap::new();
    let mut next_ring = 1u32;

    fn dfs(
        u: u32,
        parent: Option<u32>,
        amap: &HashMap<u32, &crate::graph::AtomNode>,
        adj: &HashMap<u32, Vec<(u32, u8)>>,
        visited: &mut BTreeSet<u32>,
        ring_nums: &mut HashMap<(u32, u32), u32>,
        next_ring: &mut u32,
    ) -> String {
        visited.insert(u);
        let Some(atom) = amap.get(&u) else { return String::new(); };
        if atom.atomic_num == 1 {
            return String::new();
        }
        let sym = z_to_smiles_sym(atom.atomic_num);
        let mut branches: Vec<String> = Vec::new();
        let mut ring_suffix = String::new();
        if let Some(nbs) = adj.get(&u) {
            for &(to, order) in nbs {
                if Some(to) == parent {
                    continue;
                }
                let Some(nb) = amap.get(&to) else { continue; };
                if nb.atomic_num == 1 {
                    continue;
                }
                let b_sym = if order == 2 { "=" } else if order == 3 { "#" } else { "" };
                if visited.contains(&to) {
                    let key = if u < to { (u, to) } else { (to, u) };
                    let rn = *ring_nums.entry(key).or_insert_with(|| {
                        let r = *next_ring;
                        *next_ring += 1;
                        r
                    });
                    ring_suffix.push_str(&format!("{b_sym}{rn}"));
                } else {
                    let child = dfs(to, Some(u), amap, adj, visited, ring_nums, next_ring);
                    if !child.is_empty() {
                        branches.push(format!("{b_sym}{child}"));
                    }
                }
            }
        }
        if branches.is_empty() {
            format!("{sym}{ring_suffix}")
        } else if branches.len() == 1 {
            format!("{sym}{ring_suffix}{}", branches[0])
        } else if let Some(last) = branches.pop() {
            let paren: String = branches.iter().map(|b| format!("({b})")).collect();
            format!("{sym}{ring_suffix}{paren}{last}")
        } else {
            format!("{sym}{ring_suffix}")
        }
    }

    dfs(root_id, None, &amap, &adj, &mut visited, &mut ring_nums, &mut next_ring)
}

fn collect_subtree_atoms(g: &ChemGraph, start_id: u32, blocked_id: u32) -> Option<(BTreeMap<u8, i32>, String)> {
    let amap: HashMap<u32, _> = g.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<u32>> = HashMap::new();
    for b in &g.bonds {
        adj.entry(b.from).or_default().push(b.to);
        adj.entry(b.to).or_default().push(b.from);
    }
    let mut visited: BTreeSet<u32> = BTreeSet::new();
    visited.insert(blocked_id);
    let mut sub_ids: BTreeSet<u32> = BTreeSet::new();
    let mut queue: VecDeque<u32> = VecDeque::new();
    queue.push_back(start_id);
    let mut counts: BTreeMap<u8, i32> = BTreeMap::new();
    let mut heavy = 0usize;

    while let Some(cur) = queue.pop_front() {
        if !visited.insert(cur) {
            continue;
        }
        sub_ids.insert(cur);
        let Some(atom) = amap.get(&cur) else { continue; };
        if atom.atomic_num != 1 {
            heavy += 1;
        }
        *counts.entry(atom.atomic_num).or_insert(0) += 1;
        if atom.implicit_h > 0 {
            *counts.entry(1).or_insert(0) += atom.implicit_h as i32;
        }
        if let Some(nbs) = adj.get(&cur) {
            for &nb in nbs {
                if nb == blocked_id && cur != start_id {
                    return None; // Ring cleavage is not a simple leaving group
                }
                if !visited.contains(&nb) {
                    queue.push_back(nb);
                }
            }
        }
    }
    let total_heavy = g.atoms.iter().filter(|a| a.atomic_num != 1).count();
    if heavy == 0 || heavy >= total_heavy {
        return None;
    }
    *counts.entry(1).or_insert(0) += 1; // Cap leaving group with 1 H
    let smiles = serialize_subtree_to_smiles(g, start_id, &sub_ids);
    Some((counts, smiles))
}

fn is_strong_acid_graph(g: &ChemGraph) -> bool {
    let heavy: Vec<_> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if heavy.len() == 1 && matches!(heavy[0].atomic_num, 9 | 17 | 35 | 53) && heavy[0].formal_charge == 0 {
        return true;
    }
    let amap: HashMap<u32, _> = g.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for b in &g.bonds {
        adj.entry(b.from).or_default().push((b.to, b.order));
        adj.entry(b.to).or_default().push((b.from, b.order));
    }
    g.atoms.iter().any(|a| {
        if a.atomic_num != 16 {
            return false;
        }
        let Some(nbs) = adj.get(&a.id) else { return false; };
        let dbl_o = nbs
            .iter()
            .filter(|(to, ord)| *ord >= 2 && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false))
            .count();
        let has_oh = nbs.iter().any(|(to, ord)| {
            if *ord != 1 {
                return false;
            }
            let Some(o) = amap.get(to) else { return false; };
            o.atomic_num == 8
                && (o.implicit_h > 0
                    || adj
                        .get(&o.id)
                        .map(|os| os.iter().any(|(oo, _)| amap.get(oo).map(|x| x.atomic_num == 1).unwrap_or(false)))
                        .unwrap_or(false))
        });
        dbl_o >= 2 && has_oh
    })
}

fn has_decarboxylation_precursor(reactants: &[ChemGraph]) -> bool {
    reactants.iter().any(|g| {
        let amap: HashMap<u32, _> = g.atoms.iter().map(|a| (a.id, a)).collect();
        let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
        for b in &g.bonds {
            adj.entry(b.from).or_default().push((b.to, b.order));
            adj.entry(b.to).or_default().push((b.from, b.order));
        }
        g.atoms.iter().any(|a| {
            if a.atomic_num != 6 {
                return false;
            }
            let Some(nbs) = adj.get(&a.id) else { return false; };
            let has_dbl_o = nbs
                .iter()
                .any(|(to, ord)| *ord == 2 && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false));
            if !has_dbl_o {
                return false;
            }
            let single_o: Vec<_> = nbs
                .iter()
                .filter(|(to, ord)| *ord == 1 && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false))
                .collect();
            single_o.len() >= 2
                || single_o.iter().any(|(to, _)| {
                    let Some(o) = amap.get(to) else { return false; };
                    let o_has_h = o.implicit_h > 0
                        || adj
                            .get(&o.id)
                            .map(|os| os.iter().any(|(oo, _)| amap.get(oo).map(|x| x.atomic_num == 1).unwrap_or(false)))
                            .unwrap_or(false);
                    o_has_h || o.formal_charge < 0
                })
        })
    })
}

fn is_active_metal_z(z: u8) -> bool {
    matches!(z, 3 | 11 | 12 | 13 | 19 | 20 | 26 | 30)
}

fn has_hydride_or_active_metal(reactants: &[ChemGraph]) -> bool {
    reactants.iter().any(|g| {
        if g.atoms.len() == 1 && is_active_metal_z(g.atoms[0].atomic_num) && g.atoms[0].formal_charge == 0 {
            return true;
        }
        if g.atoms.iter().any(|a| {
            (a.atomic_num == 1 && a.formal_charge == -1)
                || (matches!(a.atomic_num, 5 | 13) && a.implicit_h > 0)
        }) {
            return true;
        }
        let amap: HashMap<u32, _> = g.atoms.iter().map(|a| (a.id, a)).collect();
        g.bonds.iter().any(|b| {
            let (Some(a1), Some(a2)) = (amap.get(&b.from), amap.get(&b.to)) else { return false; };
            let c1 = a1.atomic_num == 1 && (matches!(a2.atomic_num, 5 | 13) || is_active_metal_z(a2.atomic_num));
            let c2 = a2.atomic_num == 1 && (matches!(a1.atomic_num, 5 | 13) || is_active_metal_z(a1.atomic_num));
            c1 || c2
        })
    })
}

pub fn auto_complete_small_byproducts_core(req: &AutoCompleteByproductsRequest) -> AutoCompleteByproductsResult {
    let coeffs_slice = req.reactant_coeffs.as_deref();
    let r_map = count_elements_i32(&req.reactants, coeffs_slice);
    let p_map = count_elements_i32(std::slice::from_ref(&req.candidate), Some(&[1.0]));
    let mut diff: BTreeMap<u8, i32> = BTreeMap::new();
    let all_z: BTreeSet<u8> = r_map.keys().chain(p_map.keys()).copied().collect();
    for z in all_z {
        let d = r_map.get(&z).copied().unwrap_or(0) - p_map.get(&z).copied().unwrap_or(0);
        if d < 0 {
            return AutoCompleteByproductsResult {
                balanced: false,
                byproducts: Vec::new(),
                byproducts_text: String::new(),
                extra_bond_sum_kj: 0.0,
                extra_gas_moles: 0,
                unreacted_reactant_detected: None,
                unreacted_formula: None,
            };
        }
        if d > 0 {
            diff.insert(z, d);
        }
    }
    if diff.is_empty() {
        return AutoCompleteByproductsResult {
            balanced: true,
            byproducts: Vec::new(),
            byproducts_text: String::new(),
            extra_bond_sum_kj: 0.0,
            extra_gas_moles: 0,
            unreacted_reactant_detected: None,
            unreacted_formula: None,
        };
    }

    // Unreacted reactant exact-match guard
    if req.reactants.len() >= 2 {
        const ORDER: [u8; 16] = [6, 1, 7, 8, 9, 15, 16, 17, 35, 53, 3, 11, 13, 19, 25, 45];
        for (idx, g) in req.reactants.iter().enumerate() {
            if g.atoms.iter().filter(|a| a.atomic_num != 1).count() < 2 {
                continue;
            }
            let single = count_elements_i32(std::slice::from_ref(g), Some(&[1.0]));
            if single.len() != diff.len() {
                continue;
            }
            let max_k = coeffs_slice
                .and_then(|cs| cs.get(idx))
                .copied()
                .unwrap_or(1.0)
                .round()
                .max(1.0) as i32;
            for k in 1..=max_k {
                if single.iter().all(|(z, &cnt)| diff.get(z).copied().unwrap_or(0) == cnt * k) {
                    return AutoCompleteByproductsResult {
                        balanced: false,
                        byproducts: Vec::new(),
                        byproducts_text: String::new(),
                        extra_bond_sum_kj: 0.0,
                        extra_gas_moles: 0,
                        unreacted_reactant_detected: Some(true),
                        unreacted_formula: Some(format_elem_map(&diff, &ORDER)),
                    };
                }
            }
        }
    }

    // Dynamic leaving-group basis from reactant acyl C(=O)-X cleavages
    let mut dynamic_basis: Vec<SmallByproductSpecCore> = Vec::new();
    for g in &req.reactants {
        let amap: HashMap<u32, _> = g.atoms.iter().map(|a| (a.id, a)).collect();
        let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
        for b in &g.bonds {
            adj.entry(b.from).or_default().push((b.to, b.order));
            adj.entry(b.to).or_default().push((b.from, b.order));
        }
        for a in &g.atoms {
            if a.atomic_num != 6 {
                continue;
            }
            let Some(nbs) = adj.get(&a.id) else { continue; };
            let has_dbl_o = nbs
                .iter()
                .any(|(to, ord)| *ord == 2 && amap.get(to).map(|x| x.atomic_num == 8).unwrap_or(false));
            if !has_dbl_o {
                continue;
            }
            for &(to, ord) in nbs {
                if ord != 1 {
                    continue;
                }
                let Some(nb) = amap.get(&to) else { continue; };
                if !matches!(nb.atomic_num, 7 | 8 | 16) {
                    continue;
                }
                if let Some((sub, smi)) = collect_subtree_atoms(g, nb.id, a.id) {
                    let f = format_elem_map(&sub, &[6, 1, 7, 8, 16]);
                    if !f.is_empty() {
                        let sum_atoms: i32 = sub.values().sum();
                        dynamic_basis.push(SmallByproductSpecCore {
                            formula: format!("{f}(离去基)"),
                            smiles: smi,
                            atoms: sub,
                            bond_sum_kj: (sum_atoms as f64 * 360.0).max(800.0),
                            is_gas: false,
                        });
                    }
                }
            }
        }
    }

    let has_decarb = has_decarboxylation_precursor(&req.reactants);
    let system_has_strong_acid = req
        .reactants
        .iter()
        .chain(std::iter::once(&req.candidate))
        .any(is_strong_acid_graph);
    let allow_h2 = req
        .allow_h2
        .unwrap_or_else(|| has_hydride_or_active_metal(&req.reactants) || req.temp_k.unwrap_or(298.0) >= 573.0);
    let anhydrous = is_anhydrous_aprotic_context(&req.reactants, req.solvent.as_deref());

    let mut eligible: Vec<SmallByproductSpecCore> = small_byproduct_basis()
        .into_iter()
        .chain(dynamic_basis)
        .filter(|s| {
            if s.formula == "H2" && !allow_h2 {
                return false;
            }
            if s.formula == "CO2" && !has_decarb {
                return false;
            }
            if system_has_strong_acid && matches!(s.formula.as_str(), "NaOH" | "KOH" | "LiOH" | "NH3") {
                return false;
            }
            if anhydrous && is_aqueous_hydroxide(&s.formula) {
                return false;
            }
            s.atoms.iter().all(|(z, &cnt)| diff.get(z).copied().unwrap_or(0) >= cnt)
        })
        .collect();

    let matches_diff = |picked: &[(&SmallByproductSpecCore, i32)]| -> bool {
        let mut sum: BTreeMap<u8, i32> = BTreeMap::new();
        for &(s, c) in picked {
            for (&z, &cnt) in &s.atoms {
                *sum.entry(z).or_insert(0) += cnt * c;
            }
        }
        sum == diff
    };

    for s1 in &eligible {
        for c1 in 1..=3 {
            if matches_diff(&[(s1, c1)]) {
                let text = if c1 > 1 { format!("{c1} {}", s1.formula) } else { s1.formula.clone() };
                return AutoCompleteByproductsResult {
                    balanced: true,
                    byproducts: vec![MatchedByproductCore { spec: s1.clone(), coeff: c1 }],
                    byproducts_text: text,
                    extra_bond_sum_kj: s1.bond_sum_kj * c1 as f64,
                    extra_gas_moles: if s1.is_gas { c1 } else { 0 },
                    unreacted_reactant_detected: None,
                    unreacted_formula: None,
                };
            }
        }
    }
    let len = eligible.len();
    for i in 0..len {
        for j in (i + 1)..len {
            let s1 = &eligible[i];
            let s2 = &eligible[j];
            for c1 in 1..=3 {
                for c2 in 1..=3 {
                    if matches_diff(&[(s1, c1), (s2, c2)]) {
                        let t1 = if c1 > 1 { format!("{c1} {}", s1.formula) } else { s1.formula.clone() };
                        let t2 = if c2 > 1 { format!("{c2} {}", s2.formula) } else { s2.formula.clone() };
                        return AutoCompleteByproductsResult {
                            balanced: true,
                            byproducts: vec![
                                MatchedByproductCore { spec: s1.clone(), coeff: c1 },
                                MatchedByproductCore { spec: s2.clone(), coeff: c2 },
                            ],
                            byproducts_text: format!("{t1} + {t2}"),
                            extra_bond_sum_kj: s1.bond_sum_kj * c1 as f64 + s2.bond_sum_kj * c2 as f64,
                            extra_gas_moles: (if s1.is_gas { c1 } else { 0 }) + (if s2.is_gas { c2 } else { 0 }),
                            unreacted_reactant_detected: None,
                            unreacted_formula: None,
                        };
                    }
                }
            }
        }
    }
    eligible.clear();

    AutoCompleteByproductsResult {
        balanced: false,
        byproducts: Vec::new(),
        byproducts_text: String::new(),
        extra_bond_sum_kj: 0.0,
        extra_gas_moles: 0,
        unreacted_reactant_detected: None,
        unreacted_formula: None,
    }
}

pub fn decompose_residual_byproducts_core(
    reactants: &[ChemGraph],
    candidate: &ChemGraph,
    reactant_coeffs: Option<&[f64]>,
    solvent: Option<&str>,
) -> DecomposeResidualResult {
    let r_map = count_elements_i32(reactants, reactant_coeffs);
    let p_map = count_elements_i32(std::slice::from_ref(candidate), Some(&[1.0]));
    let mut rem: BTreeMap<u8, i32> = BTreeMap::new();
    let all_z: BTreeSet<u8> = r_map.keys().chain(p_map.keys()).copied().collect();
    for z in all_z {
        let d = r_map.get(&z).copied().unwrap_or(0) - p_map.get(&z).copied().unwrap_or(0);
        if d > 0 {
            rem.insert(z, d);
        }
    }
    if rem.is_empty() {
        return DecomposeResidualResult {
            extracted: Vec::new(),
            residual_formula: None,
        };
    }

    let anhydrous = is_anhydrous_aprotic_context(reactants, solvent);
    let mut sorted_basis: Vec<SmallByproductSpecCore> = small_byproduct_basis()
        .into_iter()
        .filter(|s| !anhydrous || !is_aqueous_hydroxide(&s.formula))
        .collect();
    sorted_basis.sort_by_key(|s| {
        let heavy: i32 = s.atoms.iter().filter(|&(&z, _)| z != 1).map(|(_, &v)| v).sum();
        std::cmp::Reverse(heavy)
    });

    let mut extracted: Vec<ExtractedByproductCore> = Vec::new();
    for spec in &sorted_basis {
        let mut coeff = 0i32;
        while coeff < 3 {
            let fits = spec.atoms.iter().all(|(z, &cnt)| rem.get(z).copied().unwrap_or(0) >= cnt);
            if !fits {
                break;
            }
            for (&z, &cnt) in &spec.atoms {
                let left = rem.get(&z).copied().unwrap_or(0) - cnt;
                if left <= 0 {
                    rem.remove(&z);
                } else {
                    rem.insert(z, left);
                }
            }
            coeff += 1;
        }
        if coeff > 0 {
            let suspicious = matches!(spec.formula.as_str(), "O2" | "CO");
            extracted.push(ExtractedByproductCore {
                formula: spec.formula.clone(),
                smiles: spec.smiles.clone(),
                coeff,
                plausibility: if suspicious { "implausible" } else { "common" }.to_string(),
                note: if suspicious {
                    "该小分子副产物在常规条件下极难自发生成"
                } else {
                    "贪心剥离的常见小分子副产物"
                }
                .to_string(),
            });
        }
        if rem.is_empty() {
            break;
        }
    }

    const ORDER: [u8; 24] = [6, 1, 7, 8, 9, 15, 16, 17, 35, 53, 3, 11, 12, 13, 19, 24, 25, 26, 29, 45, 46, 47, 78, 79];
    let residual_formula = if rem.is_empty() {
        None
    } else {
        let f = format_elem_map(&rem, &ORDER);
        extracted.push(ExtractedByproductCore {
            formula: format!("[残余 {f}]"),
            smiles: String::new(),
            coeff: 1,
            plausibility: "residual".to_string(),
            note: "剩余原子无法组成常见稳定中性副产物，提示主产物可能存在 AI 幻觉".to_string(),
        });
        Some(f)
    };
    DecomposeResidualResult {
        extracted,
        residual_formula,
    }
}

pub fn is_inert_unstrained_alkane_graph(g: &ChemGraph) -> bool {
    if g.atoms.is_empty() {
        return false;
    }
    if !g.atoms.iter().any(|a| a.atomic_num == 6) {
        return false;
    }
    if !g.atoms.iter().all(|a| {
        matches!(a.atomic_num, 1 | 6) && a.formal_charge == 0 && a.radical_electrons == 0
    }) {
        return false;
    }
    if g.bonds.iter().any(|b| b.order > 1) {
        return false;
    }
    let mut adj: HashMap<u32, BTreeSet<u32>> = HashMap::new();
    for b in &g.bonds {
        adj.entry(b.from).or_default().insert(b.to);
        adj.entry(b.to).or_default().insert(b.from);
    }
    for b in &g.bonds {
        if let (Some(n1), Some(n2)) = (adj.get(&b.from), adj.get(&b.to)) {
            if n1.iter().any(|x| n2.contains(x)) {
                return false; // 3-membered cyclopropane strain ring
            }
        }
    }
    true
}

fn bond_histogram(graphs: &[ChemGraph]) -> BTreeMap<String, i32> {
    let mut hist: BTreeMap<String, i32> = BTreeMap::new();
    for g in graphs {
        let amap: HashMap<u32, _> = g.atoms.iter().map(|a| (a.id, a)).collect();
        for b in &g.bonds {
            let (Some(a1), Some(a2)) = (amap.get(&b.from), amap.get(&b.to)) else { continue; };
            if a1.atomic_num == 1 || a2.atomic_num == 1 {
                continue;
            }
            let z1 = a1.atomic_num.min(a2.atomic_num);
            let z2 = a1.atomic_num.max(a2.atomic_num);
            let ord = if b.order == 4 { "1.5".to_string() } else { b.order.to_string() };
            let key = format!("{z1}-{z2}:{ord}");
            *hist.entry(key).or_insert(0) += 1;
        }
    }
    hist
}

fn heavy_ring_count(g: &ChemGraph) -> i32 {
    let heavy_ids: BTreeSet<u32> = g.atoms.iter().filter(|a| a.atomic_num != 1).map(|a| a.id).collect();
    if heavy_ids.is_empty() {
        return 0;
    }
    let mut adj: HashMap<u32, Vec<u32>> = HashMap::new();
    for &id in &heavy_ids {
        adj.insert(id, Vec::new());
    }
    let mut e = 0i32;
    for b in &g.bonds {
        if heavy_ids.contains(&b.from) && heavy_ids.contains(&b.to) {
            adj.entry(b.from).or_default().push(b.to);
            adj.entry(b.to).or_default().push(b.from);
            e += 1;
        }
    }
    let mut vis: BTreeSet<u32> = BTreeSet::new();
    let mut comps = 0i32;
    for &id in &heavy_ids {
        if !vis.insert(id) {
            continue;
        }
        comps += 1;
        let mut q = VecDeque::new();
        q.push_back(id);
        while let Some(cur) = q.pop_front() {
            if let Some(nbs) = adj.get(&cur) {
                for &nb in nbs {
                    if vis.insert(nb) {
                        q.push_back(nb);
                    }
                }
            }
        }
    }
    (e - heavy_ids.len() as i32 + comps).max(0)
}

pub fn check_rearrangement_plausibility_core(
    req: &RearrangementPlausibilityRequest,
) -> RearrangementPlausibilityResult {
    let r_hist = bond_histogram(&req.reactants);
    let mut p_hist = bond_histogram(std::slice::from_ref(&req.candidate));
    for bp in &req.byproducts {
        match bp.spec.formula.as_str() {
            "CO2" => *p_hist.entry("6-8:2".to_string()).or_insert(0) += 2 * bp.coeff,
            "SO2" => *p_hist.entry("8-16:2".to_string()).or_insert(0) += 2 * bp.coeff,
            "NO2" => *p_hist.entry("7-8:1.5".to_string()).or_insert(0) += 2 * bp.coeff,
            _ => {}
        }
    }
    let all_keys: BTreeSet<&String> = r_hist.keys().chain(p_hist.keys()).collect();
    let l1: i32 = all_keys
        .into_iter()
        .map(|k| (r_hist.get(k).copied().unwrap_or(0) - p_hist.get(k).copied().unwrap_or(0)).abs())
        .sum();
    let r_rings: i32 = req.reactants.iter().map(heavy_ring_count).sum();
    let p_rings = heavy_ring_count(&req.candidate);
    let has_inert_alkane = req.reactants.iter().any(is_inert_unstrained_alkane_graph);
    if has_inert_alkane && p_rings > r_rings {
        return RearrangementPlausibilityResult {
            plausible: false,
            bond_edit_distance: l1,
            reason: format!(
                "惰性饱和烷烃体系中出现无端扩环（环数 {r_rings} → {p_rings}，重原子键变动 {l1} 处），属于动力学死锁重排幻觉"
            ),
        };
    }
    if l1 > 6 {
        return RearrangementPlausibilityResult {
            plausible: false,
            bond_edit_distance: l1,
            reason: format!("骨架重排幅度超出常规单步反应上限（重原子键型变动 {l1} > 6），疑似代数巧合配平幻觉"),
        };
    }
    RearrangementPlausibilityResult {
        plausible: true,
        bond_edit_distance: l1,
        reason: String::new(),
    }
}

pub fn try_auto_repair_mild_hallucination_core(
    reactants: &[ChemGraph],
    candidate: &ChemGraph,
    reactant_coeffs: Option<&[f64]>,
) -> AutoRepairResult {
    let count_heavy = |gs: &[ChemGraph], cs: Option<&[f64]>| -> BTreeMap<u8, i32> {
        let mut m = BTreeMap::new();
        for (i, g) in gs.iter().enumerate() {
            let c = cs.and_then(|v| v.get(i)).copied().unwrap_or(1.0).round().max(0.0) as i32;
            for a in &g.atoms {
                if a.atomic_num != 1 && a.atomic_num != 0 {
                    *m.entry(a.atomic_num).or_insert(0) += c;
                }
            }
        }
        m
    };
    let r_heavy = count_heavy(reactants, reactant_coeffs);
    let p_heavy = count_heavy(std::slice::from_ref(candidate), Some(&[1.0]));
    if p_heavy.iter().any(|(z, &pv)| pv > r_heavy.get(z).copied().unwrap_or(0)) {
        return AutoRepairResult {
            repaired: false,
            repaired_graph: None,
            repair_summary: String::new(),
            byproducts: None,
            byproducts_text: String::new(),
            extra_bond_sum_kj: 0.0,
            extra_gas_moles: 0,
        };
    }

    let r_net_q: i32 = reactants
        .iter()
        .enumerate()
        .map(|(i, g)| {
            let c = reactant_coeffs.and_then(|v| v.get(i)).copied().unwrap_or(1.0).round() as i32;
            g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() * c
        })
        .sum();
    if !candidate
        .atoms
        .iter()
        .any(|a| a.formal_charge != 0 && matches!(a.atomic_num, 7 | 8 | 15 | 16))
    {
        return AutoRepairResult {
            repaired: false,
            repaired_graph: None,
            repair_summary: String::new(),
            byproducts: None,
            byproducts_text: String::new(),
            extra_bond_sum_kj: 0.0,
            extra_gas_moles: 0,
        };
    }

    let mut clone = candidate.clone();
    let orig_charges: HashMap<u32, i8> = clone.atoms.iter().map(|a| (a.id, a.formal_charge)).collect();
    let is_adj_pos = |atom_id: u32, g: &ChemGraph| -> bool {
        g.bonds.iter().any(|b| {
            let other = if b.from == atom_id {
                Some(b.to)
            } else if b.to == atom_id {
                Some(b.from)
            } else {
                None
            };
            other.and_then(|id| orig_charges.get(&id)).map(|&q| q > 0).unwrap_or(false)
        })
    };

    let mut edits: Vec<String> = Vec::new();
    let bonds_snapshot = clone.bonds.clone();
    let temp_g = ChemGraph {
        id: clone.id.clone(),
        revision: clone.revision,
        atoms: clone.atoms.clone(),
        bonds: bonds_snapshot,
        coordination: clone.coordination.clone(),
        stereo: clone.stereo.clone(),
        overlays: clone.overlays.clone(),
    };
    for a in &mut clone.atoms {
        if !matches!(a.atomic_num, 7 | 8 | 15 | 16) {
            continue;
        }
        if a.formal_charge < 0 {
            if is_adj_pos(a.id, &temp_g) {
                continue; // Preserve azide/nitro/N-oxide resonance dipoles
            }
            let add_h = (a.formal_charge.unsigned_abs()).min(2);
            a.implicit_h = a.implicit_h.saturating_add(add_h);
            a.formal_charge = a.formal_charge.saturating_add(add_h as i8);
            edits.push(format!("#{} 补 {add_h} H 中和负电荷", a.id));
        } else if a.formal_charge > 0 && a.implicit_h >= a.formal_charge as u8 {
            let rem_h = a.formal_charge as u8;
            a.implicit_h = a.implicit_h.saturating_sub(rem_h);
            a.formal_charge = a.formal_charge.saturating_sub(rem_h as i8);
            edits.push(format!("#{} 去 {rem_h} H 中和正电荷", a.id));
        }
    }
    let repaired_q: i32 = clone.atoms.iter().map(|a| a.formal_charge as i32).sum();
    if edits.is_empty() || repaired_q != r_net_q {
        return AutoRepairResult {
            repaired: false,
            repaired_graph: None,
            repair_summary: String::new(),
            byproducts: None,
            byproducts_text: String::new(),
            extra_bond_sum_kj: 0.0,
            extra_gas_moles: 0,
        };
    }

    let recheck = auto_complete_small_byproducts_core(&AutoCompleteByproductsRequest {
        reactants: reactants.to_vec(),
        candidate: clone.clone(),
        reactant_coeffs: reactant_coeffs.map(|s| s.to_vec()),
        allow_h2: None,
        temp_k: None,
        solvent: None,
    });
    let rearr = check_rearrangement_plausibility_core(&RearrangementPlausibilityRequest {
        reactants: reactants.to_vec(),
        candidate: clone.clone(),
        byproducts: recheck.byproducts.clone(),
    });
    if recheck.balanced && rearr.plausible {
        let bp_note = if recheck.byproducts_text.is_empty() {
            String::new()
        } else {
            format!("并补全副产物 {}", recheck.byproducts_text)
        };
        return AutoRepairResult {
            repaired: true,
            repaired_graph: Some(clone),
            repair_summary: format!("轻度质子化幻觉已自动修正（{}）{bp_note}", edits.join("，")),
            byproducts: Some(recheck.byproducts),
            byproducts_text: recheck.byproducts_text,
            extra_bond_sum_kj: recheck.extra_bond_sum_kj,
            extra_gas_moles: recheck.extra_gas_moles,
        };
    }
    AutoRepairResult {
        repaired: false,
        repaired_graph: None,
        repair_summary: String::new(),
        byproducts: None,
        byproducts_text: String::new(),
        extra_bond_sum_kj: 0.0,
        extra_gas_moles: 0,
    }
}

pub fn has_transition_metal_coordination_complex(graphs: &[ChemGraph]) -> bool {
    let is_tm = |z: u8| (21..=30).contains(&z) || (39..=48).contains(&z) || (72..=80).contains(&z);
    for g in graphs {
        if !g.atoms.iter().any(|a| is_tm(a.atomic_num)) {
            continue;
        }
        let has_coord = !g.coordination.dative_bonds.is_empty() || !g.coordination.multicenter_groups.is_empty();
        if has_coord {
            return true;
        }
        let cn_like = g
            .atoms
            .iter()
            .filter(|a| matches!(a.atomic_num, 6 | 7) && a.formal_charge < 0)
            .count();
        if cn_like >= 2 || g.atoms.len() >= 6 {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn alkane_and_tm_complex_checks() {
        let chx = parse_smiles("C1CCCCC1", "c").expect("chx");
        assert!(is_inert_unstrained_alkane_graph(&chx));
        let cp = parse_smiles("C1CC1", "cp").expect("cp");
        assert!(!is_inert_unstrained_alkane_graph(&cp));
        let fecn = parse_smiles("[K+].[K+].[K+].[Fe-3](C#N)(C#N)(C#N)(C#N)(C#N)C#N", "fe").expect("fecn");
        assert!(has_transition_metal_coordination_complex(&[fecn]));
    }
}
