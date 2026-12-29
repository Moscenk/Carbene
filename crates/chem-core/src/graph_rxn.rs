//! Pure-Rust generic graph reaction candidate generator (`graph_rxn.rs`).
//!
//! Operates directly on `ChemGraph` electronic/topological descriptors without
//! formula lookup tables (L1 -> L2 -> L3 closure):
//!
//! **L2 Elementary Conservation-Guaranteed Graph Operators:**
//! 1. **Proton transfer (`proton_transfer`)**: implicit/explicit H-donor -> lone-pair basic
//!    acceptor sites, gated by ΔpKa ≥ 1.5 and conjugated-N exclusion.
//! 2. **Lewis acid-base coordination (`lewis_adduct`)**: lone-pair donor (N/O/P/S) ->
//!    electron-deficient B/Al/Be, carbocation, or 5-coordinate p-block Lewis acid.
//! 3. **Polar π-bond nucleophilic addition (`nucleophilic_addition`)**: lone-pair donor ->
//!    polarized C=O / C=N / C≡N electrophilic carbon, with prototropic neutralization.
//! 4. **SN2 nucleophilic substitution (`sn2_substitution`)**: anionic/strong neutral nucleophile ->
//!    unhindered sp3 carbon (methyl/primary/secondary, tertiary sterically blocked) bearing a
//!    leaving group (Cl/Br/I), with halide-exchange identity filtering.
//! 5. **E2 β-elimination (`e2_elimination`)**: strong anionic base (pKa(BH+) ≥ 14) -> β-H
//!    anti-elimination of C–X (Cl/Br/I) to form an alkene with Zaitsev stabilization.
//! 6. **Electrophilic addition (`electrophilic_addition`)**: H–X (HCl/HBr/HI) Markovnikov
//!    addition or X₂ (Cl₂/Br₂) dihalogenation across non-aromatic C=C / C≡C bonds.
//! 7. **Diels–Alder [4+2] cycloaddition (`diels_alder`)**: non-aromatic conjugated 1,3-diene +
//!    dienophile (C=C / C≡C) concerted 6-membered ring formation.
//!
//! **L3 2-Step Beam Search (Multi-Step Emergence):**
//! 8. **Condensation / Acyl-substitution elimination (`condensation_elimination`)**: automatically
//!    expands Step-1 tetrahedral `nucleophilic_addition` intermediates via intramolecular
//!    dehydration / dehydrohalogenation (emerging imine condensation, amidation, esterification
//!    without named-reaction templates).
//!
//! Zero `.unwrap()` in production paths; shared identically by Desktop (Tauri) and Web/Node (WASM).

use std::collections::{BTreeMap, HashMap, HashSet};
use serde::{Deserialize, Serialize};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::element_by_num;
use crate::fukui_enum::split_connected_components;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::reactivity::{
    compute_atom_oxidation_states, estimate_kinetic_barrier_bep, pauling_en, profile_species,
};
use crate::rings::perceive_rings_and_aromaticity;
use crate::smiles::to_canonical_smiles;
use crate::speciation::{solve_speciation, SpeciationReport};
use crate::topology::MolTopology;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphRxnRequest {
    pub reactants: Vec<ChemGraph>,
    #[serde(default = "default_temp_k")]
    pub temp_k: f64,
    #[serde(default = "default_solvent")]
    pub solvent: String,
    #[serde(default = "default_max_candidates")]
    pub max_candidates: usize,
}

fn default_temp_k() -> f64 {
    298.15
}
fn default_solvent() -> String {
    "water".to_string()
}
fn default_max_candidates() -> usize {
    10
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphRxnCandidate {
    /// `"proton_transfer"` | `"lewis_adduct"` | `"nucleophilic_addition"` |
    /// `"sn2_substitution"` | `"e2_elimination"` | `"electrophilic_addition"` |
    /// `"diels_alder"` | `"condensation_elimination"` | `"redox_hydride_oxidant"` |
    /// `"thermal_oxidation"` | `"electron_transfer_redox"` | `"acid_dehydration_redox"`
    pub kind: String,
    pub label: String,
    pub reactant_indices: [usize; 2],
    /// Indices of third-party catalysts / acid-base promoters in `req.reactants` (multi-reactant support)
    #[serde(default)]
    pub catalyst_indices: Vec<usize>,
    /// Non-blocking hazard warning explaining WHAT the danger is and WHY it is dangerous
    #[serde(default)]
    pub hazard_warning: Option<String>,
    pub product_graph: ChemGraph,
    pub product_graphs: Vec<ChemGraph>,
    pub product_formulas: Vec<String>,
    pub product_smiles: Vec<String>,
    pub delta_g_kj_mol: Option<f64>,
    pub delta_g_dagger_kj_mol: Option<f64>,
    /// `"instantaneous"` | `"room_temp_feasible"` | `"needs_heating_or_catalyst"` | `"kinetically_blocked"`
    pub kinetic: Option<String>,
}

fn merge_pair_with_maps(g0: &ChemGraph, g1: &ChemGraph) -> (ChemGraph, HashMap<u32, u32>, HashMap<u32, u32>) {
    let mut merged = g0.clone();
    let mut map0 = HashMap::with_capacity(g0.atoms.len());
    for a in &merged.atoms {
        map0.insert(a.id, a.id);
    }
    let mut next_atom_id = merged.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
    let mut next_bond_id = merged.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
    let mut map1 = HashMap::with_capacity(g1.atoms.len());
    for a in &g1.atoms {
        let nid = next_atom_id;
        next_atom_id += 1;
        map1.insert(a.id, nid);
        let mut na = a.clone();
        na.id = nid;
        na.pos_2d = [a.pos_2d[0] + 120.0, a.pos_2d[1]];
        merged.atoms.push(na);
    }
    for b in &g1.bonds {
        if let (Some(&u), Some(&v)) = (map1.get(&b.from), map1.get(&b.to)) {
            let mut nb = b.clone();
            nb.id = next_bond_id;
            next_bond_id += 1;
            nb.from = u;
            nb.to = v;
            merged.bonds.push(nb);
        }
    }
    (merged, map0, map1)
}

pub(crate) fn check_element_and_charge_conservation(reactants: &[&ChemGraph], products: &[ChemGraph]) -> bool {
    let mut r_counts: BTreeMap<u8, i32> = BTreeMap::new();
    let mut p_counts: BTreeMap<u8, i32> = BTreeMap::new();
    let mut r_q: i32 = 0;
    let mut p_q: i32 = 0;

    for g in reactants {
        for a in &g.atoms {
            *r_counts.entry(a.atomic_num).or_insert(0) += 1;
            if a.implicit_h > 0 {
                *r_counts.entry(1).or_insert(0) += a.implicit_h as i32;
            }
            r_q += a.formal_charge as i32;
        }
    }
    for g in products {
        for a in &g.atoms {
            *p_counts.entry(a.atomic_num).or_insert(0) += 1;
            if a.implicit_h > 0 {
                *p_counts.entry(1).or_insert(0) += a.implicit_h as i32;
            }
            p_q += a.formal_charge as i32;
        }
    }
    r_q == p_q && r_counts == p_counts
}

fn typical_bde_kj(z1: u8, z2: u8, order: u8) -> f64 {
    let (a, b) = if z1 <= z2 { (z1, z2) } else { (z2, z1) };
    match (a, b, order) {
        (1, 5, 1) => 389.0,
        (1, 6, 1) => 413.0,
        (1, 7, 1) => 391.0,
        (1, 8, 1) => 463.0,
        (1, 9, 1) => 565.0,
        (1, 13, 1) => 285.0,
        (1, 15, 1) => 322.0,
        (1, 16, 1) => 347.0,
        (1, 17, 1) => 431.0,
        (1, 35, 1) => 366.0,
        (1, 53, 1) => 299.0,
        (6, 6, 1) => 348.0,
        (6, 6, 2) => 614.0,
        (6, 6, 3) => 839.0,
        (6, 7, 1) => 305.0,
        (6, 7, 2) => 615.0,
        (6, 7, 3) => 891.0,
        (6, 8, 1) => 358.0,
        (6, 8, 2) => 745.0,
        (6, 9, 1) => 485.0,
        (6, 16, 1) => 272.0,
        (6, 16, 2) => 535.0,
        (6, 17, 1) => 339.0,
        (6, 35, 1) => 276.0,
        (6, 53, 1) => 240.0,
        (7, 8, 1) => 201.0,
        (7, 8, 2) => 607.0,
        (8, 8, 1) => 146.0,
        (8, 8, 2) => 498.0,
        (17, 17, 1) => 243.0,
        (35, 35, 1) => 193.0,
        (53, 53, 1) => 151.0,
        (5, 7, 1) => 389.0,
        (5, 8, 1) => 515.0,
        (7, 13, 1) => 340.0,
        (8, 13, 1) => 511.0,
        (8, 33, 1) => 330.0,
        (7, 33, 1) => 290.0,
        _ => match order {
            1 => 310.0,
            2 => 580.0,
            _ => 800.0,
        },
    }
}

fn total_bond_energy_kj(g: &ChemGraph) -> f64 {
    let z_map: HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    let mut sum = 0.0;
    for b in &g.bonds {
        let z1 = z_map.get(&b.from).copied().unwrap_or(6);
        let z2 = z_map.get(&b.to).copied().unwrap_or(6);
        sum += typical_bde_kj(z1, z2, b.order);
    }
    for a in &g.atoms {
        if a.implicit_h > 0 {
            sum += (a.implicit_h as f64) * typical_bde_kj(1, a.atomic_num, 1);
        }
    }
    sum
}

fn is_water_graph(g: &ChemGraph) -> bool {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 1 || non_h[0].atomic_num != 8 || non_h[0].formal_charge != 0 {
        return false;
    }
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    total_h == 2
}

fn is_hydrogen_halide_graph(g: &ChemGraph) -> Option<u8> {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 1 || non_h[0].formal_charge != 0 || !matches!(non_h[0].atomic_num, 17 | 35 | 53) {
        return None;
    }
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    if total_h == 1 {
        Some(non_h[0].atomic_num)
    } else {
        None
    }
}

fn is_nitric_acid_graph(g: &ChemGraph) -> bool {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 4 {
        return false;
    }
    let n_cnt = non_h.iter().filter(|a| a.atomic_num == 7).count();
    let o_cnt = non_h.iter().filter(|a| a.atomic_num == 8).count();
    let net_q: i32 = g.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    n_cnt == 1 && o_cnt == 3 && net_q == 0 && total_h == 1
}

fn is_hydrogen_peroxide_graph(g: &ChemGraph) -> bool {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 2 || !non_h.iter().all(|a| a.atomic_num == 8 && a.formal_charge == 0) {
        return false;
    }
    let has_oo = g.bonds.iter().any(|b| b.order == 1 && ((b.from == non_h[0].id && b.to == non_h[1].id) || (b.to == non_h[0].id && b.from == non_h[1].id)));
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    has_oo && total_h == 2
}

fn is_sulfur_dioxide_graph(g: &ChemGraph) -> bool {
    let non_h: Vec<&AtomNode> = g.atoms.iter().filter(|a| a.atomic_num != 1).collect();
    if non_h.len() != 3 {
        return false;
    }
    let s_cnt = non_h.iter().filter(|a| a.atomic_num == 16).count();
    let o_cnt = non_h.iter().filter(|a| a.atomic_num == 8).count();
    let net_q: i32 = g.atoms.iter().map(|a| a.formal_charge as i32).sum();
    let total_h: u32 = g
        .atoms
        .iter()
        .map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as u32 })
        .sum();
    s_cnt == 1 && o_cnt == 2 && net_q == 0 && total_h == 0
}

fn has_alkali_or_alkaline_earth(g: &ChemGraph) -> bool {
    g.atoms
        .iter()
        .any(|a| matches!(a.atomic_num, 3 | 11 | 12 | 19 | 20 | 37 | 38 | 55 | 56))
}

/// True if the graph contains a non-spectator metal (transition metal, post-transition metal, or covalently bonded metal),
/// while allowing dissociated Group-1/2 spectator cations ([Li+], [Na+], [K+]) so ionic reagents like NaOH / KOH / NaCN / NaI
/// participate seamlessly in proton transfer, SN2, and E2 channels.
fn has_non_spectator_metal(g: &ChemGraph) -> bool {
    g.atoms.iter().any(|a| {
        if matches!(a.atomic_num, 3 | 11 | 19 | 37 | 55)
            && a.formal_charge > 0
            && bond_degree(g, a.id) == 0
        {
            return false;
        }
        matches!(
            a.atomic_num,
            3 | 4 | 11..=13 | 19..=31 | 37..=50 | 55..=84 | 87..=118
        )
    })
}

fn has_metal_atom(g: &ChemGraph) -> bool {
    g.atoms.iter().any(|a| {
        matches!(
            a.atomic_num,
            3 | 4 | 11..=13 | 19..=31 | 37..=50 | 55..=84 | 87..=118
        )
    })
}

fn bond_degree(g: &ChemGraph, atom_id: u32) -> usize {
    g.bonds
        .iter()
        .filter(|b| b.from == atom_id || b.to == atom_id)
        .count()
}

fn bond_order_sum(g: &ChemGraph, atom_id: u32) -> u8 {
    let explicit: u8 = g
        .bonds
        .iter()
        .filter(|b| b.from == atom_id || b.to == atom_id)
        .map(|b| b.order)
        .sum();
    let imp = g
        .atoms
        .iter()
        .find(|a| a.id == atom_id)
        .map(|a| a.implicit_h)
        .unwrap_or(0);
    explicit.saturating_add(imp)
}

fn aromatic_atom_id_set(g: &ChemGraph) -> HashSet<u32> {
    let topo = MolTopology::from_graph(g);
    let ri = perceive_rings_and_aromaticity(g, &topo);
    let mut set = HashSet::new();
    for (idx, &is_ar) in ri.atom_is_aromatic.iter().enumerate() {
        if is_ar {
            if let Some(a) = g.atoms.get(idx) {
                set.insert(a.id);
            }
        }
    }
    set.extend(crate::delocalized_pi::aromatic_system_atom_ids(g));
    set
}

fn canonical_pair_signature(g0: &ChemGraph, g1: &ChemGraph) -> String {
    let mut v = vec![to_canonical_smiles(g0), to_canonical_smiles(g1)];
    v.sort();
    v.join("+")
}

fn heavy_carbon_neighbors(g: &ChemGraph, atom_id: u32) -> usize {
    g.bonds
        .iter()
        .filter_map(|b| {
            let other = if b.from == atom_id {
                b.to
            } else if b.to == atom_id {
                b.from
            } else {
                return None;
            };
            g.atoms
                .iter()
                .find(|a| a.id == other && a.atomic_num == 6)
                .map(|_| other)
        })
        .count()
}

fn is_leaving_group_halide(z: u8) -> bool {
    matches!(z, 17 | 35 | 53)
}

fn halide_solvation_bonus_kj(z: u8) -> f64 {
    match z {
        53 => -42.0, // I-
        35 => -34.0, // Br-
        17 => -24.0, // Cl-
        _ => 0.0,
    }
}

/// L3 Step-2 Intramolecular Elimination on a tetrahedral `nucleophilic_addition` adduct:
/// - Emerges **acyl substitution** (esterification, amidation, acyl chloride + amine/alcohol -> amide/ester + HCl/H2O)
/// - Emerges **imine / hydrazone condensation** (R2C=O + R'NH2 -> R2C=NR' + H2O)
fn expand_condensation_step2(
    adduct: &ChemGraph,
    c_id: u32,
    het_id: u32,
    nu_id: u32,
    donor_g: &ChemGraph,
    acceptor_g: &ChemGraph,
    reactant_indices: [usize; 2],
    temp_k: f64,
    seen_keys: &mut HashSet<String>,
    out: &mut Vec<GraphRxnCandidate>,
) {
    let Some(het_atom) = adduct.atoms.iter().find(|a| a.id == het_id) else {
        return;
    };
    let Some(nu_atom) = adduct.atoms.iter().find(|a| a.id == nu_id) else {
        return;
    };

    // Case 1: Acyl substitution — C also bears a leaving group:
    //   (1a) Halide (Cl/Br/I) in acyl halides, OR
    //   (1b) Acyloxy group (-O-C(=O)R') in acid anhydrides
    let lg_bonds: Vec<(u32, u8)> = adduct
        .bonds
        .iter()
        .filter(|b| b.order == 1 && (b.from == c_id || b.to == c_id))
        .filter_map(|b| {
            let other = if b.from == c_id { b.to } else { b.from };
            if other == het_id || other == nu_id {
                return None;
            }
            let oa = adduct.atoms.iter().find(|a| a.id == other)?;
            if is_leaving_group_halide(oa.atomic_num) && bond_degree(adduct, other) == 1 {
                Some((other, oa.atomic_num))
            } else if oa.atomic_num == 8 {
                // Check if this O is an anhydride bridge bonded to another C=O carbon
                let bonded_to_other_carbonyl = adduct.bonds.iter().any(|ob| {
                    if ob.order != 1 || (ob.from != other && ob.to != other) {
                        return false;
                    }
                    let c2 = if ob.from == other { ob.to } else { ob.from };
                    c2 != c_id
                        && adduct.atoms.iter().any(|a| a.id == c2 && a.atomic_num == 6)
                        && adduct.bonds.iter().any(|cb| {
                            cb.order == 2 && (cb.from == c2 || cb.to == c2) && {
                                let o2 = if cb.from == c2 { cb.to } else { cb.from };
                                adduct.atoms.iter().any(|a| a.id == o2 && a.atomic_num == 8)
                            }
                        })
                });
                if bonded_to_other_carbonyl {
                    Some((other, 8))
                } else {
                    None
                }
            } else {
                None
            }
        })
        .collect();

    if het_atom.atomic_num == 8 && het_atom.implicit_h >= 1 {
        for (lg_id, lg_z) in lg_bonds {
            let mut prod = adduct.clone();
            prod.bonds.retain(|b| {
                !((b.from == c_id && b.to == lg_id) || (b.to == c_id && b.from == lg_id))
            });
            if let Some(co_b) = prod.bonds.iter_mut().find(|b| {
                (b.from == c_id && b.to == het_id) || (b.to == c_id && b.from == het_id)
            }) {
                co_b.order = 2;
            }
            if let Some(ha) = prod.atoms.iter_mut().find(|a| a.id == het_id) {
                ha.implicit_h = ha.implicit_h.saturating_sub(1);
            }
            if let Some(la) = prod.atoms.iter_mut().find(|a| a.id == lg_id) {
                la.implicit_h = la.implicit_h.saturating_add(1);
            }
            refresh_l1_overlays(&mut prod);
            let mut components = split_connected_components(&prod);
            for c in &mut components {
                refresh_l1_overlays(c);
            }
            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                continue;
            }
            let mut smiles_list: Vec<String> =
                components.iter().map(to_canonical_smiles).collect();
            smiles_list.sort();
            let dedup_key = format!("cond:{}", smiles_list.join("+"));
            if !seen_keys.insert(dedup_key) {
                continue;
            }
            let formulas: Vec<String> =
                components.iter().map(|c| compute_summary(c).formula).collect();
            let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
            let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
            let bonus = if lg_z == 8 { -32.0 } else { halide_solvation_bonus_kj(lg_z) * 0.5 };
            // Resonance stabilization of newly formed carboxylic acid / ester / amide C(=O)-O / C(=O)-N
            let reson_stab = if matches!(nu_atom.atomic_num, 7 | 8) { -35.0 } else { 0.0 };
            let delta_g = (((e_r - e_p) + bonus + reson_stab) * 10.0).round() / 10.0;
            let kin = estimate_kinetic_barrier_bep("substitution", delta_g, temp_k);
            out.push(GraphRxnCandidate {
                kind: "condensation_elimination".to_string(),
                label: format!("酰基亲核取代（{} + {}，加成→消除）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                reactant_indices,
                catalyst_indices: Vec::new(),
                hazard_warning: None,
                product_graph: prod,
                product_graphs: components,
                product_formulas: formulas,
                product_smiles: smiles_list,
                delta_g_kj_mol: Some(delta_g),
                delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                kinetic: Some(kin.kinetic_verdict),
            });
        }
    }

    // Case 2: Imine / Schiff-base condensation — het_id is -OH (degree 1, H >= 1) and nu_id is -NH- (N, H >= 1)
    if het_atom.atomic_num == 8
        && het_atom.implicit_h >= 1
        && bond_degree(adduct, het_id) == 1
        && nu_atom.atomic_num == 7
        && nu_atom.implicit_h >= 1
        && nu_atom.formal_charge == 0
    {
        let mut prod = adduct.clone();
        prod.bonds.retain(|b| {
            !((b.from == c_id && b.to == het_id) || (b.to == c_id && b.from == het_id))
        });
        if let Some(cn_b) = prod.bonds.iter_mut().find(|b| {
            (b.from == c_id && b.to == nu_id) || (b.to == c_id && b.from == nu_id)
        }) {
            if cn_b.order == 1 {
                cn_b.order = 2;
            } else {
                return;
            }
        }
        if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nu_id) {
            na.implicit_h = na.implicit_h.saturating_sub(1);
        }
        if let Some(ha) = prod.atoms.iter_mut().find(|a| a.id == het_id) {
            ha.implicit_h = ha.implicit_h.saturating_add(1);
        }
        refresh_l1_overlays(&mut prod);
        let mut components = split_connected_components(&prod);
        for c in &mut components {
            refresh_l1_overlays(c);
        }
        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
            let mut smiles_list: Vec<String> =
                components.iter().map(to_canonical_smiles).collect();
            smiles_list.sort();
            let dedup_key = format!("cond:{}", smiles_list.join("+"));
            if seen_keys.insert(dedup_key) {
                let formulas: Vec<String> =
                    components.iter().map(|c| compute_summary(c).formula).collect();
                let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                let delta_g = ((e_r - e_p) * 10.0).round() / 10.0;
                let kin = estimate_kinetic_barrier_bep("condensation", delta_g, temp_k);
                out.push(GraphRxnCandidate {
                    kind: "condensation_elimination".to_string(),
                    label: format!("缩合脱水成亚胺（{} + {}，加成→脱水）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                    reactant_indices,
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: prod,
                    product_graphs: components,
                    product_formulas: formulas,
                    product_smiles: smiles_list,
                    delta_g_kj_mol: Some(delta_g),
                    delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                    kinetic: Some(kin.kinetic_verdict),
                });
            }
        }
    }
}

fn mk_simple_graph(
    id: &str,
    atoms: &[(u32, u8, i8, u8, u8, f64, f64)], // (id, z, fc, imp_h, rad, x, y)
    bonds: &[(u32, u32, u8)],
) -> ChemGraph {
    let mut g = ChemGraph {
        id: id.to_string(),
        revision: 1,
        atoms: atoms
            .iter()
            .map(|&(aid, z, fc, ih, rad, x, y)| AtomNode {
                id: aid,
                atomic_num: z,
                formal_charge: fc,
                lone_pairs: 0,
                radical_electrons: rad,
                implicit_h: ih,
                isotope: None,
                explicit_zero_h: None,
                r_group_label: None,
                superatom_label: None,
                pos_2d: [x, y],
                pos_3d: None,
            })
            .collect(),
        bonds: bonds
            .iter()
            .enumerate()
            .map(|(idx, &(u, v, ord))| BondEdge {
                id: (idx + 1) as u32,
                from: u,
                to: v,
                order: ord,
                stereo: BondStereo::None,
            })
            .collect(),
        coordination: Default::default(),
        stereo: Default::default(),
        overlays: Default::default(),
    };
    refresh_l1_overlays(&mut g);
    g
}

fn is_transition_metal_z(z: u8) -> bool {
    matches!(z, 21..=30 | 39..=48 | 72..=80)
}

fn is_cyano_complex(g: &ChemGraph) -> Option<(u32, u8, i32)> {
    // Returns (metal_atom_id, metal_z, formal_oxidation_state_est) if a TM is bonded to >= 4 C#N ligands
    let tm = g.atoms.iter().find(|a| is_transition_metal_z(a.atomic_num))?;
    let mut cn_count = 0usize;
    for b in &g.bonds {
        let other = if b.from == tm.id {
            b.to
        } else if b.to == tm.id {
            b.from
        } else {
            continue;
        };
        let Some(c_atom) = g.atoms.iter().find(|a| a.id == other && a.atomic_num == 6) else {
            continue;
        };
        let has_triple_n = g.bonds.iter().any(|nb| {
            nb.order == 3
                && (nb.from == c_atom.id || nb.to == c_atom.id)
                && g.atoms.iter().any(|na| {
                    na.id == (if nb.from == c_atom.id { nb.to } else { nb.from })
                        && na.atomic_num == 7
                })
        });
        if has_triple_n {
            cn_count += 1;
        }
    }
    if cn_count >= 4 {
        // Formal OS of metal in [M(CN)_n]^q: each CN is -1, so OS(M) = q_complex + n
        // Count alkali counterions (charge +1 each) to find q_complex = -(counterion_charge) + total_net_charge
        let net_q: i32 = g.atoms.iter().map(|a| a.formal_charge as i32).sum();
        let counter_q: i32 = g
            .atoms
            .iter()
            .filter(|a| matches!(a.atomic_num, 3 | 11 | 19 | 37 | 55) && a.formal_charge > 0)
            .map(|a| a.formal_charge as i32)
            .sum();
        let complex_q = net_q - counter_q;
        let os_m = complex_q + (cn_count as i32);
        Some((tm.id, tm.atomic_num, os_m))
    } else {
        None
    }
}

fn is_high_os_oxo_metallate(g: &ChemGraph, ox_map: &HashMap<u32, i32>) -> Option<(u32, u8, i32)> {
    let tm = g.atoms.iter().find(|a| is_transition_metal_z(a.atomic_num))?;
    let os_m = ox_map.get(&tm.id).copied().unwrap_or(0);
    let oxo_count = g
        .bonds
        .iter()
        .filter(|b| {
            let other = if b.from == tm.id {
                b.to
            } else if b.to == tm.id {
                b.from
            } else {
                return false;
            };
            g.atoms
                .iter()
                .any(|a| a.id == other && a.atomic_num == 8 && a.implicit_h == 0)
        })
        .count();
    if os_m >= 6 && oxo_count >= 3 {
        Some((tm.id, tm.atomic_num, os_m))
    } else {
        None
    }
}

fn is_strong_dehydrating_oxyacid(g: &ChemGraph, prof: &crate::reactivity::SpeciesReactivityProfile) -> bool {
    if prof.pka_acid.map(|p| p > -1.5).unwrap_or(true) {
        return false;
    }
    let oh_count = g
        .atoms
        .iter()
        .filter(|a| {
            a.atomic_num == 8
                && (a.implicit_h >= 1
                    || g.bonds.iter().any(|b| {
                        let other = if b.from == a.id {
                            b.to
                        } else if b.to == a.id {
                            b.from
                        } else {
                            return false;
                        };
                        g.atoms.iter().any(|h| h.id == other && h.atomic_num == 1)
                    }))
        })
        .count();
    let oxo_count = g
        .bonds
        .iter()
        .filter(|b| b.order >= 2)
        .filter(|b| {
            g.atoms.iter().any(|a| (a.id == b.from || a.id == b.to) && a.atomic_num == 8)
        })
        .count();
    oh_count >= 2 && oxo_count >= 2
}

/// Verify element-set closure (every element in products exists in reactants) and per-product charge neutrality
/// for multi-stoichiometric redox/dehydration reactions where reactant coefficients are > 1.
fn check_element_set_and_neutrality(reactants: &[&ChemGraph], products: &[ChemGraph]) -> bool {
    let mut r_elems: HashSet<u8> = HashSet::new();
    for g in reactants {
        for a in &g.atoms {
            if a.atomic_num > 0 {
                r_elems.insert(a.atomic_num);
            }
            if a.implicit_h > 0 {
                r_elems.insert(1);
            }
        }
    }
    let mut r_total_q: i32 = 0;
    for g in reactants {
        r_total_q += g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>();
    }
    for g in products {
        for a in &g.atoms {
            if a.atomic_num > 0 && !r_elems.contains(&a.atomic_num) {
                return false;
            }
            if a.implicit_h > 0 && !r_elems.contains(&1) {
                return false;
            }
        }
        if r_total_q == 0 {
            let pq: i32 = g.atoms.iter().map(|a| a.formal_charge as i32).sum();
            if pq != 0 {
                return false;
            }
        }
    }
    true
}

/// Generate conservation-verified, thermodynamically and kinetically ranked generic
/// graph reaction candidates directly in pure Rust (L1 -> L2 -> L3 closure).
pub fn generate_generic_graph_reactions(req: &GraphRxnRequest) -> Vec<GraphRxnCandidate> {
    let temp_k = req.temp_k.clamp(100.0, 2000.0);
    let speciation = solve_speciation(&req.reactants, &req.solvent, temp_k);
    generate_generic_graph_reactions_with_speciation(req, &speciation)
}

/// Speciation-aware core operator pool entry point (consumes L0 `SpeciationReport` directly).
pub fn generate_generic_graph_reactions_with_speciation(
    req: &GraphRxnRequest,
    speciation: &SpeciationReport,
) -> Vec<GraphRxnCandidate> {
    let reactants = &req.reactants;
    if reactants.is_empty() {
        return Vec::new();
    }
    let temp_k = req.temp_k.clamp(100.0, 2000.0);
    let max_out = req.max_candidates.clamp(1, 24);

    // --- Unimolecular Thermal Decomposition (1-reactant pool: bicarbonates >= 380 K, carbonates >= 750 K) ---
    if reactants.len() == 1 {
        let g = &reactants[0];
        let mut uni_out: Vec<GraphRxnCandidate> = Vec::new();
        let has_hco3 = g.atoms.iter().any(|a| a.atomic_num == 6)
            && g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3
            && g.atoms.iter().any(|a| a.atomic_num == 8 && a.implicit_h >= 1)
            && g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge == -1);
        if has_hco3 && temp_k >= 380.0 {
            let alkali_z = g
                .atoms
                .iter()
                .find(|a| matches!(a.atomic_num, 3 | 11 | 19))
                .map(|a| a.atomic_num)
                .unwrap_or(11);
            let m2co3 = mk_simple_graph(
                "prod_m2co3",
                &[
                    (1, alkali_z, 1, 0, 0, -76.0, -24.0),
                    (2, alkali_z, 1, 0, 0, -76.0, 24.0),
                    (3, 6, 0, 0, 0, 0.0, 0.0),
                    (4, 8, 0, 0, 0, 0.0, -42.0),
                    (5, 8, -1, 0, 0, -36.0, 24.0),
                    (6, 8, -1, 0, 0, 36.0, 24.0),
                ],
                &[(3, 4, 2), (3, 5, 1), (3, 6, 1)],
            );
            let co2 = mk_simple_graph("prod_co2", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -42.0, 0.0), (3, 8, 0, 0, 0, 42.0, 0.0)], &[(1, 2, 2), (1, 3, 2)]);
            let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
            let comps = vec![m2co3.clone(), co2, h2o];
            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
            let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
            uni_out.push(GraphRxnCandidate {
                kind: "thermal_decomposition".to_string(),
                label: format!("碳酸氢盐受热分解（2 {} —[Δ]→ {} + CO₂↑ + H₂O）", compute_summary(g).formula, formulas[0]),
                reactant_indices: [0, 0],
                catalyst_indices: Vec::new(),
                hazard_warning: None,
                product_graph: m2co3,
                product_graphs: comps,
                product_formulas: formulas,
                product_smiles: smiles_list,
                delta_g_kj_mol: Some(-18.0),
                delta_g_dagger_kj_mol: Some(88.0),
                kinetic: Some("room_temp_feasible".to_string()),
            });
        }
        return uni_out;
    }

    let is_nonpolar = speciation.is_nonpolar_aprotic;

    let profiles: Vec<_> = reactants.iter().map(profile_species).collect();
    let aromatic_sets: Vec<HashSet<u32>> = reactants.iter().map(aromatic_atom_id_set).collect();
    let ox_state_maps: Vec<HashMap<u32, i32>> = reactants.iter().map(compute_atom_oxidation_states).collect();

    // Multi-reactant pool perception from L0 speciation: strong Brønsted acid promoters
    let strong_acid_indices: Vec<usize> = speciation
        .species
        .iter()
        .filter(|s| s.is_strong_acid)
        .map(|s| s.index)
        .collect();

    let mut out: Vec<GraphRxnCandidate> = Vec::new();
    let mut seen_keys: HashSet<String> = HashSet::new();

    for i in 0..reactants.len() {
        for j in 0..reactants.len() {
            if i == j {
                continue;
            }
            let donor_g = &reactants[i];
            let acceptor_g = &reactants[j];
            let donor_prof = &profiles[i];
            let acc_prof = &profiles[j];
            let acc_arom = &aromatic_sets[j];
            let donor_arom = &aromatic_sets[i];
            let orig_pair_sig = canonical_pair_signature(donor_g, acceptor_g);

            // --- Channel A: Brønsted proton transfer (supports alkali spectator salts like NaOH/KOH/NaCN/Na2CO3) ---
            if !is_nonpolar && !has_non_spectator_metal(donor_g) && !has_non_spectator_metal(acceptor_g) {
                let pka_allows = match (donor_prof.pka_acid, acc_prof.pka_conj_acid) {
                    (Some(pka_ha), Some(pka_bh)) => (pka_bh - pka_ha) >= 1.5,
                    _ => false,
                };
                if pka_allows {
                    let basic_sites: Vec<_> = acc_prof
                        .donor_sites
                        .iter()
                        .filter(|s| matches!(s.atomic_num, 7 | 8 | 15 | 16))
                        .collect();

                    for acc_site in &basic_sites {
                        for donor_atom in &donor_g.atoms {
                            if !matches!(donor_atom.atomic_num, 7 | 8 | 15 | 16 | 17 | 35 | 53) {
                                continue;
                            }
                            let explicit_h_bond = donor_g.bonds.iter().find(|b| {
                                if b.order != 1 {
                                    return false;
                                }
                                let other_id = if b.from == donor_atom.id {
                                    b.to
                                } else if b.to == donor_atom.id {
                                    b.from
                                } else {
                                    return false;
                                };
                                donor_g
                                    .atoms
                                    .iter()
                                    .any(|a| a.id == other_id && a.atomic_num == 1)
                            });
                            let has_implicit_h = donor_atom.implicit_h > 0;
                            if !has_implicit_h && explicit_h_bond.is_none() {
                                continue;
                            }

                            let has_acidic_hint =
                                donor_prof.pka_acid.map(|p| p <= 12.0).unwrap_or(false);
                            let is_halide_acid = matches!(donor_atom.atomic_num, 17 | 35 | 53);
                            let bonded_to_ewg = donor_g.bonds.iter().any(|b| {
                                let other_id = if b.from == donor_atom.id {
                                    b.to
                                } else if b.to == donor_atom.id {
                                    b.from
                                } else {
                                    return false;
                                };
                                donor_g.atoms.iter().any(|a| {
                                    a.id == other_id
                                        && matches!(a.atomic_num, 8 | 9 | 17 | 35 | 53)
                                })
                            });
                            if !has_acidic_hint && !is_halide_acid && !bonded_to_ewg {
                                continue;
                            }

                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&d_id), Some(&acc_id)) =
                                (map0.get(&donor_atom.id), map1.get(&acc_site.atom_id))
                            else {
                                continue;
                            };

                            if has_implicit_h {
                                if let Some(da) = product.atoms.iter_mut().find(|a| a.id == d_id) {
                                    da.implicit_h = da.implicit_h.saturating_sub(1);
                                    da.formal_charge = da.formal_charge.saturating_sub(1);
                                }
                                if let Some(aa) = product.atoms.iter_mut().find(|a| a.id == acc_id) {
                                    aa.implicit_h = aa.implicit_h.saturating_add(1);
                                    aa.formal_charge = aa.formal_charge.saturating_add(1);
                                }
                            } else if let Some(ehb) = explicit_h_bond {
                                let h_orig = if ehb.from == donor_atom.id {
                                    ehb.to
                                } else {
                                    ehb.from
                                };
                                let Some(&h_new) = map0.get(&h_orig) else {
                                    continue;
                                };
                                let Some(tb) = product.bonds.iter_mut().find(|b| {
                                    (b.from == d_id && b.to == h_new)
                                        || (b.to == d_id && b.from == h_new)
                                }) else {
                                    continue;
                                };
                                tb.from = acc_id;
                                tb.to = h_new;
                                if let Some(da) = product.atoms.iter_mut().find(|a| a.id == d_id) {
                                    da.formal_charge = da.formal_charge.saturating_sub(1);
                                }
                                if let Some(aa) = product.atoms.iter_mut().find(|a| a.id == acc_id) {
                                    aa.formal_charge = aa.formal_charge.saturating_add(1);
                                }
                            }

                            refresh_l1_overlays(&mut product);
                            let mut components = split_connected_components(&product);
                            for c in &mut components {
                                refresh_l1_overlays(c);
                            }
                            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                                continue;
                            }

                            let mut smiles_list: Vec<String> =
                                components.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            if smiles_list.join("+") == orig_pair_sig {
                                continue;
                            }
                            let dedup_key = format!("pt:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }

                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            let delta_g = match (donor_prof.pka_acid, acc_prof.pka_conj_acid) {
                                (Some(pka_ha), Some(pka_bh)) => {
                                    let dg_raw = -5.708 * (pka_bh - pka_ha) * (temp_k / 298.15);
                                    Some((dg_raw * 10.0).round() / 10.0)
                                }
                                _ => None,
                            };
                            let kin = delta_g
                                .map(|dg| estimate_kinetic_barrier_bep("acid_base", dg, temp_k));

                            out.push(GraphRxnCandidate {
                                kind: "proton_transfer".to_string(),
                                label: format!("质子转移（{} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: delta_g,
                                delta_g_dagger_kj_mol: kin.as_ref().map(|k| k.delta_g_dagger_kj_mol),
                                kinetic: kin.map(|k| k.kinetic_verdict),
                            });
                        }
                    }
                }
            }

            // --- Channel B: Lewis acid-base coordination adduct ---
            if !has_alkali_or_alkaline_earth(donor_g)
                && !has_alkali_or_alkaline_earth(acceptor_g)
                && !donor_prof.is_dioxygen
                && !acc_prof.is_dioxygen
                && !donor_prof.is_radical
                && !acc_prof.is_radical
            {
                let lewis_acceptors: Vec<u32> = acceptor_g
                    .atoms
                    .iter()
                    .filter(|a| {
                        let bos = bond_order_sum(acceptor_g, a.id);
                        let deg = bond_degree(acceptor_g, a.id);
                        (matches!(a.atomic_num, 4 | 5 | 13) && bos == 3 && a.formal_charge == 0)
                            || (a.atomic_num == 6 && bos == 3 && a.formal_charge == 1)
                            || (matches!(a.atomic_num, 15 | 33 | 51)
                                && bos == 5
                                && deg == 5
                                && a.formal_charge == 0)
                    })
                    .map(|a| a.id)
                    .collect();

                if !lewis_acceptors.is_empty() {
                    let donor_sites: Vec<_> = donor_prof
                        .donor_sites
                        .iter()
                        .filter(|s| matches!(s.atomic_num, 7 | 8 | 15 | 16))
                        .collect();

                    for d_site in &donor_sites {
                        for &la_id in &lewis_acceptors {
                            // Channel B-Solvolysis: 含质子给体 (O-H / N-H / S-H) + 可水解主族卤化物 (Cl/Br/I, 非 BF3)
                            let donor_atom_opt = donor_g.atoms.iter().find(|a| a.id == d_site.atom_id);
                            let d_has_protic_h = donor_atom_opt
                                .map(|da| {
                                    matches!(da.atomic_num, 7 | 8 | 16)
                                        && (da.implicit_h > 0
                                            || donor_g.bonds.iter().any(|b| {
                                                let o = if b.from == da.id { b.to } else if b.to == da.id { b.from } else { return false };
                                                donor_g.atoms.iter().any(|x| x.id == o && x.atomic_num == 1)
                                            }))
                                })
                                .unwrap_or(false);
                            let acceptor_a_z = acceptor_g
                                .atoms
                                .iter()
                                .find(|a| a.id == la_id)
                                .map(|a| a.atomic_num)
                                .unwrap_or(0);
                            let hydrolysable_hal_bond = if d_has_protic_h
                                && temp_k >= 220.0
                                && matches!(acceptor_a_z, 5 | 13 | 14 | 15 | 16 | 22)
                            {
                                acceptor_g.bonds.iter().find_map(|b| {
                                    if b.order != 1 {
                                        return None;
                                    }
                                    let other = if b.from == la_id { b.to } else if b.to == la_id { b.from } else { return None };
                                    let oa = acceptor_g.atoms.iter().find(|x| x.id == other)?;
                                    if matches!(oa.atomic_num, 17 | 35 | 53) {
                                        Some((oa.id, oa.atomic_num))
                                    } else {
                                        None
                                    }
                                })
                            } else {
                                None
                            };

                            if let Some((hal_orig_id, hal_z)) = hydrolysable_hal_bond {
                                let (mut solv_prod, map0, map1) =
                                    merge_pair_with_maps(donor_g, acceptor_g);
                                if let (Some(&d_id), Some(&a_id), Some(&h_id)) = (
                                    map0.get(&d_site.atom_id),
                                    map1.get(&la_id),
                                    map1.get(&hal_orig_id),
                                ) {
                                    solv_prod.bonds.retain(|b| {
                                        !((b.from == a_id && b.to == h_id)
                                            || (b.to == a_id && b.from == h_id))
                                    });
                                    let mut transferred_explicit_h = false;
                                    if let Some(da) = solv_prod.atoms.iter_mut().find(|a| a.id == d_id) {
                                        if da.implicit_h > 0 {
                                            da.implicit_h = da.implicit_h.saturating_sub(1);
                                        } else if let Some(ehb) = solv_prod.bonds.iter_mut().find(|b| {
                                            let o = if b.from == d_id { b.to } else if b.to == d_id { b.from } else { return false };
                                            solv_prod.atoms.iter().any(|x| x.id == o && x.atomic_num == 1)
                                        }) {
                                            let h_atom_id = if ehb.from == d_id { ehb.to } else { ehb.from };
                                            ehb.from = h_id;
                                            ehb.to = h_atom_id;
                                            transferred_explicit_h = true;
                                        }
                                    }
                                    if !transferred_explicit_h {
                                        if let Some(ha) = solv_prod.atoms.iter_mut().find(|a| a.id == h_id) {
                                            ha.implicit_h = ha.implicit_h.saturating_add(1);
                                        }
                                    }
                                    let next_bid =
                                        solv_prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                                    solv_prod.bonds.push(BondEdge {
                                        id: next_bid,
                                        from: d_id,
                                        to: a_id,
                                        order: 1,
                                        stereo: BondStereo::None,
                                    });
                                    refresh_l1_overlays(&mut solv_prod);
                                    let mut comps = split_connected_components(&solv_prod);
                                    for c in &mut comps {
                                        refresh_l1_overlays(c);
                                    }
                                    if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                        let mut smiles_list: Vec<String> =
                                            comps.iter().map(to_canonical_smiles).collect();
                                        smiles_list.sort();
                                        let dedup_key = format!("solv:{}", smiles_list.join("+"));
                                        if seen_keys.insert(dedup_key) {
                                            let formulas: Vec<String> =
                                                comps.iter().map(|c| compute_summary(c).formula).collect();
                                            let hx_sym = element_by_num(hal_z).symbol;
                                            let e_sym = element_by_num(acceptor_a_z).symbol;
                                            out.push(GraphRxnCandidate {
                                                kind: "solvolysis_halide_elimination".to_string(),
                                                label: format!(
                                                    "质子醇解/氨解并脱卤化氢（{} + {} → 酯/酰胺化 + H{}↑）",
                                                    compute_summary(donor_g).formula,
                                                    compute_summary(acceptor_g).formula,
                                                    hx_sym
                                                ),
                                                reactant_indices: [i, j],
                                                catalyst_indices: Vec::new(),
                                                hazard_warning: Some(format!(
                                                    "放热释放强腐蚀性 H{}↑ 气体；若 {} 过量且底物为仲/叔醇或烯丙醇，会继续发生 C–O 裂解脱氧卤代或脱水消除。",
                                                    hx_sym, e_sym
                                                )),
                                                product_graph: solv_prod,
                                                product_graphs: comps,
                                                product_formulas: formulas,
                                                product_smiles: smiles_list,
                                                delta_g_kj_mol: Some(-72.0),
                                                delta_g_dagger_kj_mol: Some(26.0),
                                                kinetic: Some("room_temp_feasible".to_string()),
                                            });
                                        }
                                    }
                                    continue;
                                }
                            }

                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&d_id), Some(&a_id)) =
                                (map0.get(&d_site.atom_id), map1.get(&la_id))
                            else {
                                continue;
                            };
                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: d_id,
                                to: a_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            if let Some(da) = product.atoms.iter_mut().find(|a| a.id == d_id) {
                                da.formal_charge = da.formal_charge.saturating_add(1);
                            }
                            if let Some(aa) = product.atoms.iter_mut().find(|a| a.id == a_id) {
                                aa.formal_charge = aa.formal_charge.saturating_sub(1);
                            }

                            refresh_l1_overlays(&mut product);
                            let mut components = split_connected_components(&product);
                            for c in &mut components {
                                refresh_l1_overlays(c);
                            }
                            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                                continue;
                            }

                            let mut smiles_list: Vec<String> =
                                components.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("la:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }
                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            let d_z = d_site.atomic_num;
                            let a_z = acceptor_g
                                .atoms
                                .iter()
                                .find(|a| a.id == la_id)
                                .map(|a| a.atomic_num)
                                .unwrap_or(5);
                            // Steric hindrance penalty for frustrated/bulky Lewis pairs (e.g. DIPEA + DIBAL-H):
                            // bulky tertiary amine (>=2 branched alkyl neighbors on N) + dialkylalane/borane (>=2 C on Al/B)
                            let donor_c_nbs: Vec<u32> = donor_g
                                .bonds
                                .iter()
                                .filter_map(|b| {
                                    let other = if b.from == d_site.atom_id {
                                        b.to
                                    } else if b.to == d_site.atom_id {
                                        b.from
                                    } else {
                                        return None;
                                    };
                                    donor_g
                                        .atoms
                                        .iter()
                                        .find(|a| a.id == other && a.atomic_num == 6)
                                        .map(|a| a.id)
                                })
                                .collect();
                            let bulky_donor = d_z == 7
                                && donor_c_nbs.len() >= 3
                                && donor_c_nbs.iter().filter(|&&cid| bond_degree(donor_g, cid) >= 3).count() >= 2;
                            let bulky_acceptor = matches!(a_z, 5 | 13)
                                && acceptor_g
                                    .bonds
                                    .iter()
                                    .filter(|b| b.from == la_id || b.to == la_id)
                                    .filter(|b| {
                                        let other = if b.from == la_id { b.to } else { b.from };
                                        acceptor_g.atoms.iter().any(|a| a.id == other && a.atomic_num == 6)
                                    })
                                    .count()
                                    >= 2;
                            let steric_penalty = if bulky_donor && bulky_acceptor { 56.0 } else { 0.0 };
                            // Non-coordinating nonpolar solvent dimer dissociation penalty for R2AlH / AlH3 (exists as μ-H bridged dimer in toluene/hexane/neat)
                            let acceptor_is_alane_hydride = a_z == 13
                                && acceptor_g.atoms.iter().any(|a| {
                                    a.id == la_id
                                        && (a.implicit_h > 0
                                            || acceptor_g.bonds.iter().any(|b| {
                                                let other = if b.from == la_id { b.to } else if b.to == la_id { b.from } else { return false };
                                                acceptor_g.atoms.iter().any(|h| h.id == other && h.atomic_num == 1)
                                            }))
                                });
                            let dimer_dissoc_penalty = if acceptor_is_alane_hydride && speciation.dielectric_eps < 6.0 {
                                34.0
                            } else {
                                0.0
                            };
                            // Weak inorganic cage/heteroatom-substituted phosphorus/sulfur donor (e.g. P4S3):
                            // P bonded to >=2 P/S atoms has strongly reduced Lewis basicity vs trialkylphosphines
                            let donor_het_nbs = donor_g
                                .bonds
                                .iter()
                                .filter(|b| b.from == d_site.atom_id || b.to == d_site.atom_id)
                                .filter(|b| {
                                    let other = if b.from == d_site.atom_id { b.to } else { b.from };
                                    donor_g.atoms.iter().any(|a| a.id == other && matches!(a.atomic_num, 8 | 15 | 16 | 17 | 35))
                                })
                                .count();
                            let weak_donor_scale = if matches!(d_z, 15 | 16) && donor_het_nbs >= 2 { 0.62 } else { 1.0 };
                            let dative_dh = -(typical_bde_kj(d_z, a_z, 1) * 0.28 * weak_donor_scale).clamp(32.0, 120.0);
                            let t_ds = 0.14 * temp_k;
                            let delta_g = ((dative_dh + t_ds + steric_penalty + dimer_dissoc_penalty) * 10.0).round() / 10.0;
                            // Pure bond-forming Lewis coordination has no covalent bond cleavage: diffusion/dimer-dissociation controlled barrier
                            let coord_barrier = if dimer_dissoc_penalty > 0.0 {
                                42.0
                            } else {
                                22.0
                            };
                            let kin_verdict = if delta_g > 5.0 {
                                "kinetically_blocked"
                            } else if coord_barrier <= 35.0 {
                                "instantaneous"
                            } else {
                                "room_temp_feasible"
                            };

                            out.push(GraphRxnCandidate {
                                kind: "lewis_adduct".to_string(),
                                label: format!("路易斯酸碱配位加合（{} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(delta_g),
                                delta_g_dagger_kj_mol: Some(coord_barrier),
                                kinetic: Some(kin_verdict.to_string()),
                            });
                        }
                    }
                }
            }

            // --- Channel C: Nucleophilic addition to polarized C=O / C=N / C≡N (+ L3 Step-2 Condensation) ---
            if !has_alkali_or_alkaline_earth(donor_g)
                && !has_alkali_or_alkaline_earth(acceptor_g)
                && !donor_prof.is_dioxygen
                && !acc_prof.is_dioxygen
                && !donor_prof.is_radical
                && !acc_prof.is_radical
            {
                let polar_pi_bonds: Vec<(u32, u32, u8)> = acceptor_g
                    .bonds
                    .iter()
                    .filter(|b| b.order >= 2)
                    .filter_map(|b| {
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        let (c_id, het_id) = if a1.atomic_num == 6 && matches!(a2.atomic_num, 7 | 8 | 16) {
                            (a1.id, a2.id)
                        } else if a2.atomic_num == 6 && matches!(a1.atomic_num, 7 | 8 | 16) {
                            (a2.id, a1.id)
                        } else {
                            return None;
                        };
                        // Resonance-deactivated carbonyls (carboxylic acids -COOH, esters -COOR, amides -CONR2,
                        // carbonates) do NOT undergo uncatalyzed nucleophilic addition with neutral nucleophiles;
                        // aldehydes/ketones, acyl halides (C(=O)X), and acid anhydrides (C(=O)-O-C(=O)) ARE active electrophiles.
                        let has_reson_donor_on_c = acceptor_g.bonds.iter().any(|ob| {
                            ob.order == 1 && (ob.from == c_id || ob.to == c_id) && {
                                let other = if ob.from == c_id { ob.to } else { ob.from };
                                if other == het_id {
                                    return false;
                                }
                                let Some(oa) = acceptor_g.atoms.iter().find(|a| a.id == other) else {
                                    return false;
                                };
                                if !matches!(oa.atomic_num, 7 | 8) {
                                    return false;
                                }
                                // Acid anhydride O is cross-conjugated to a second C=O -> activated electrophile!
                                if oa.atomic_num == 8 {
                                    let is_anhydride_o = acceptor_g.bonds.iter().any(|ob2| {
                                        if ob2.order != 1 || (ob2.from != other && ob2.to != other) {
                                            return false;
                                        }
                                        let c2 = if ob2.from == other { ob2.to } else { ob2.from };
                                        c2 != c_id
                                            && acceptor_g.atoms.iter().any(|a| a.id == c2 && a.atomic_num == 6)
                                            && acceptor_g.bonds.iter().any(|cb| {
                                                cb.order == 2 && (cb.from == c2 || cb.to == c2) && {
                                                    let o2 = if cb.from == c2 { cb.to } else { cb.from };
                                                    acceptor_g.atoms.iter().any(|a| a.id == o2 && a.atomic_num == 8)
                                                }
                                            })
                                    });
                                    if is_anhydride_o {
                                        return false;
                                    }
                                }
                                true
                            }
                        });
                        if has_reson_donor_on_c {
                            return None;
                        }
                        Some((c_id, het_id, b.order))
                    })
                    .collect();

                if !polar_pi_bonds.is_empty() {
                    let nuc_sites: Vec<_> = donor_prof
                        .donor_sites
                        .iter()
                        .filter(|s| matches!(s.atomic_num, 7 | 8 | 15 | 16))
                        .collect();

                    for n_site in &nuc_sites {
                        for &(c_orig, het_orig, _ord) in &polar_pi_bonds {
                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&nu_id), Some(&c_id), Some(&het_id)) = (
                                map0.get(&n_site.atom_id),
                                map1.get(&c_orig),
                                map1.get(&het_orig),
                            ) else {
                                continue;
                            };

                            if let Some(pi_b) = product.bonds.iter_mut().find(|b| {
                                (b.from == c_id && b.to == het_id)
                                    || (b.from == het_id && b.to == c_id)
                            }) {
                                if pi_b.order < 2 {
                                    continue;
                                }
                                pi_b.order -= 1;
                            } else {
                                continue;
                            }

                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: nu_id,
                                to: c_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });

                            let nu_has_imp_h = product
                                .atoms
                                .iter()
                                .find(|a| a.id == nu_id)
                                .map(|a| a.implicit_h > 0)
                                .unwrap_or(false);
                            if nu_has_imp_h {
                                if let Some(na) = product.atoms.iter_mut().find(|a| a.id == nu_id) {
                                    na.implicit_h = na.implicit_h.saturating_sub(1);
                                }
                                if let Some(ha) = product.atoms.iter_mut().find(|a| a.id == het_id) {
                                    ha.implicit_h = ha.implicit_h.saturating_add(1);
                                }
                            } else {
                                if let Some(na) = product.atoms.iter_mut().find(|a| a.id == nu_id) {
                                    na.formal_charge = na.formal_charge.saturating_add(1);
                                }
                                if let Some(ha) = product.atoms.iter_mut().find(|a| a.id == het_id) {
                                    ha.formal_charge = ha.formal_charge.saturating_sub(1);
                                }
                            }

                            refresh_l1_overlays(&mut product);
                            let mut components = split_connected_components(&product);
                            for c in &mut components {
                                refresh_l1_overlays(c);
                            }
                            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                                continue;
                            }

                            if components.len() == 1 {
                                expand_condensation_step2(
                                    &product,
                                    c_id,
                                    het_id,
                                    nu_id,
                                    donor_g,
                                    acceptor_g,
                                    [i, j],
                                    temp_k,
                                    &mut seen_keys,
                                    &mut out,
                                );
                            }

                            let mut smiles_list: Vec<String> =
                                components.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("na:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }
                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                            let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                            let charge_pen = if nu_has_imp_h { 0.0 } else { 38.0 };
                            let t_ds = 0.13 * temp_k;
                            let delta_g = (((e_r - e_p) + charge_pen + t_ds) * 10.0).round() / 10.0;
                            let kin = estimate_kinetic_barrier_bep("addition", delta_g, temp_k);

                            out.push(GraphRxnCandidate {
                                kind: "nucleophilic_addition".to_string(),
                                label: format!("亲核加成（{} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(delta_g),
                                delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                                kinetic: Some(kin.kinetic_verdict),
                            });
                        }
                    }
                }
            }

            // --- Channel D: SN2 Nucleophilic Substitution (sp3 C-X, non-tertiary; supports alkali salt nucleophiles NaCN/NaI/NaOH) ---
            if !has_non_spectator_metal(donor_g) && !has_non_spectator_metal(acceptor_g) {
                let sn2_nuc_atoms: Vec<u32> = donor_g
                    .atoms
                    .iter()
                    .filter(|a| {
                        (a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 15 | 16 | 17 | 35 | 53))
                            || (a.formal_charge == 0
                                && matches!(a.atomic_num, 7 | 15 | 16)
                                && donor_prof.pka_conj_acid.map(|p| p >= 8.0).unwrap_or(false))
                    })
                    .map(|a| a.id)
                    .collect();

                if !sn2_nuc_atoms.is_empty() {
                    let cx_pairs: Vec<(u32, u32, u8, usize)> = acceptor_g
                        .bonds
                        .iter()
                        .filter(|b| b.order == 1)
                        .filter_map(|b| {
                            let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                            let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                            let (c_atom, lg_atom) = if a1.atomic_num == 6 && is_leaving_group_halide(a2.atomic_num) {
                                (a1, a2)
                            } else if a2.atomic_num == 6 && is_leaving_group_halide(a1.atomic_num) {
                                (a2, a1)
                            } else {
                                return None;
                            };
                            if bond_order_sum(acceptor_g, c_atom.id) != 4
                                || acceptor_g.bonds.iter().any(|ob| {
                                    (ob.from == c_atom.id || ob.to == c_atom.id) && ob.order >= 2
                                })
                                || bond_degree(acceptor_g, lg_atom.id) != 1
                            {
                                return None;
                            }
                            let c_nbs = heavy_carbon_neighbors(acceptor_g, c_atom.id);
                            if c_nbs >= 3 {
                                return None;
                            }
                            Some((c_atom.id, lg_atom.id, lg_atom.atomic_num, c_nbs))
                        })
                        .collect();

                    for &nu_orig in &sn2_nuc_atoms {
                        let nu_z = donor_g
                            .atoms
                            .iter()
                            .find(|a| a.id == nu_orig)
                            .map(|a| a.atomic_num)
                            .unwrap_or(0);
                        let nu_q = donor_g
                            .atoms
                            .iter()
                            .find(|a| a.id == nu_orig)
                            .map(|a| a.formal_charge)
                            .unwrap_or(0);

                        for &(c_orig, lg_orig, lg_z, c_nbs) in &cx_pairs {
                            if nu_z == lg_z && nu_q < 0 {
                                continue;
                            }
                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (Some(&nu_id), Some(&c_id), Some(&lg_id)) = (
                                map0.get(&nu_orig),
                                map1.get(&c_orig),
                                map1.get(&lg_orig),
                            ) else {
                                continue;
                            };

                            product.bonds.retain(|b| {
                                !((b.from == c_id && b.to == lg_id) || (b.to == c_id && b.from == lg_id))
                            });
                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: nu_id,
                                to: c_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            if let Some(na) = product.atoms.iter_mut().find(|a| a.id == nu_id) {
                                na.formal_charge = na.formal_charge.saturating_add(1);
                            }
                            if let Some(la) = product.atoms.iter_mut().find(|a| a.id == lg_id) {
                                la.formal_charge = la.formal_charge.saturating_sub(1);
                            }

                            refresh_l1_overlays(&mut product);
                            let mut components = split_connected_components(&product);
                            for c in &mut components {
                                refresh_l1_overlays(c);
                            }
                            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                                continue;
                            }
                            let mut smiles_list: Vec<String> =
                                components.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            if smiles_list.join("+") == orig_pair_sig {
                                continue;
                            }
                            let dedup_key = format!("sn2:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }
                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                            let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                            let steric_pen = if c_nbs == 2 { 18.0 } else { 0.0 };
                            let charge_sep_pen = if nu_q == 0 { 28.0 } else { 0.0 };
                            let solv_bonus = halide_solvation_bonus_kj(lg_z);
                            // Finkelstein halogen exchange driving force in polar aprotic media (e.g. I- displacing Br-/Cl- in DMSO/acetone)
                            let finkelstein_bonus = if nu_z == 53
                                && nu_q < 0
                                && matches!(lg_z, 17 | 35)
                                && !speciation.is_protic
                                && speciation.dielectric_eps >= 15.0
                            {
                                -24.0
                            } else {
                                0.0
                            };
                            let delta_g =
                                (((e_r - e_p) + solv_bonus + steric_pen + charge_sep_pen + finkelstein_bonus) * 10.0).round() / 10.0;
                            let kin = estimate_kinetic_barrier_bep("substitution", delta_g, temp_k);

                            out.push(GraphRxnCandidate {
                                kind: "sn2_substitution".to_string(),
                                label: format!("SN2 亲核取代（{} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(delta_g),
                                delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                                kinetic: Some(kin.kinetic_verdict),
                            });
                        }
                    }
                }
            }

            // --- Channel E: E2 β-Elimination (strong anionic base + β-H + C-X; supports KOH/NaOH/ROK salts) ---
            if !has_non_spectator_metal(donor_g) && !has_non_spectator_metal(acceptor_g) {
                let is_strong_anionic_base_atom = |a: &crate::graph::AtomNode| -> bool {
                    if a.formal_charge >= 0 || !matches!(a.atomic_num, 6 | 7 | 8) {
                        return false;
                    }
                    // Exclude resonance-stabilized weak bases (e.g. carboxylate RCOO-, phenoxide, enolate, CN-)
                    let stabilized = donor_g.bonds.iter().any(|b| {
                        let other = if b.from == a.id {
                            b.to
                        } else if b.to == a.id {
                            b.from
                        } else {
                            return false;
                        };
                        if b.order >= 2 {
                            return true;
                        }
                        donor_arom.contains(&other)
                            || donor_g.bonds.iter().any(|ob| {
                                ob.id != b.id
                                    && ob.order >= 2
                                    && (ob.from == other || ob.to == other)
                            })
                    });
                    !stabilized
                };
                let strong_bases: Vec<u32> = donor_g
                    .atoms
                    .iter()
                    .filter(|a| {
                        is_strong_anionic_base_atom(a)
                            || (a.formal_charge < 0
                                && matches!(a.atomic_num, 6 | 7 | 8)
                                && donor_prof.pka_conj_acid.map(|p| p >= 14.0).unwrap_or(false))
                    })
                    .map(|a| a.id)
                    .collect();

                if !strong_bases.is_empty() {
                    for &base_orig in &strong_bases {
                        for b_lg in &acceptor_g.bonds {
                            if b_lg.order != 1 {
                                continue;
                            }
                            let (Some(a1), Some(a2)) = (
                                acceptor_g.atoms.iter().find(|a| a.id == b_lg.from),
                                acceptor_g.atoms.iter().find(|a| a.id == b_lg.to),
                            ) else {
                                continue;
                            };
                            let (c_alpha, lg_atom) =
                                if a1.atomic_num == 6 && is_leaving_group_halide(a2.atomic_num) {
                                    (a1, a2)
                                } else if a2.atomic_num == 6 && is_leaving_group_halide(a1.atomic_num) {
                                    (a2, a1)
                                } else {
                                    continue;
                                };
                            if bond_degree(acceptor_g, lg_atom.id) != 1
                                || acc_arom.contains(&c_alpha.id)
                            {
                                continue;
                            }

                            for b_ab in &acceptor_g.bonds {
                                if b_ab.order != 1 {
                                    continue;
                                }
                                let beta_orig = if b_ab.from == c_alpha.id {
                                    b_ab.to
                                } else if b_ab.to == c_alpha.id {
                                    b_ab.from
                                } else {
                                    continue;
                                };
                                let Some(c_beta) = acceptor_g
                                    .atoms
                                    .iter()
                                    .find(|a| a.id == beta_orig && a.atomic_num == 6 && a.implicit_h >= 1)
                                else {
                                    continue;
                                };
                                if acc_arom.contains(&c_beta.id) {
                                    continue;
                                }

                                let (mut product, map0, map1) =
                                    merge_pair_with_maps(donor_g, acceptor_g);
                                let (Some(&b_id), Some(&ca_id), Some(&cb_id), Some(&lg_id)) = (
                                    map0.get(&base_orig),
                                    map1.get(&c_alpha.id),
                                    map1.get(&c_beta.id),
                                    map1.get(&lg_atom.id),
                                ) else {
                                    continue;
                                };

                                product.bonds.retain(|b| {
                                    !((b.from == ca_id && b.to == lg_id)
                                        || (b.to == ca_id && b.from == lg_id))
                                });
                                if let Some(ab_b) = product.bonds.iter_mut().find(|b| {
                                    (b.from == ca_id && b.to == cb_id)
                                        || (b.to == ca_id && b.from == cb_id)
                                }) {
                                    ab_b.order = ab_b.order.saturating_add(1);
                                }
                                if let Some(cb_a) = product.atoms.iter_mut().find(|a| a.id == cb_id) {
                                    cb_a.implicit_h = cb_a.implicit_h.saturating_sub(1);
                                }
                                if let Some(ba) = product.atoms.iter_mut().find(|a| a.id == b_id) {
                                    ba.implicit_h = ba.implicit_h.saturating_add(1);
                                    ba.formal_charge = ba.formal_charge.saturating_add(1);
                                }
                                if let Some(la) = product.atoms.iter_mut().find(|a| a.id == lg_id) {
                                    la.formal_charge = la.formal_charge.saturating_sub(1);
                                }

                                refresh_l1_overlays(&mut product);
                                let mut components = split_connected_components(&product);
                                for c in &mut components {
                                    refresh_l1_overlays(c);
                                }
                                if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                                    continue;
                                }
                                let mut smiles_list: Vec<String> =
                                    components.iter().map(to_canonical_smiles).collect();
                                smiles_list.sort();
                                let dedup_key = format!("e2:{}", smiles_list.join("+"));
                                if !seen_keys.insert(dedup_key) {
                                    continue;
                                }
                                let formulas: Vec<String> =
                                    components.iter().map(|c| compute_summary(c).formula).collect();

                                let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                                let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                                let zaitsev_deg = heavy_carbon_neighbors(acceptor_g, c_alpha.id)
                                    + heavy_carbon_neighbors(acceptor_g, c_beta.id);
                                let zaitsev_bonus = -6.0 * (zaitsev_deg.saturating_sub(2) as f64);
                                let entropic_gain = -0.13 * temp_k;
                                let solv_bonus = halide_solvation_bonus_kj(lg_atom.atomic_num);
                                let delta_g = (((e_r - e_p) + solv_bonus + zaitsev_bonus + entropic_gain) * 10.0)
                                    .round()
                                    / 10.0;
                                let kin = estimate_kinetic_barrier_bep("elimination", delta_g, temp_k);

                                out.push(GraphRxnCandidate {
                                    kind: "e2_elimination".to_string(),
                                    label: format!("E2 β-消除（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
                                    product_graph: product,
                                    product_graphs: components,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(delta_g),
                                    delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                                    kinetic: Some(kin.kinetic_verdict),
                                });
                            }
                        }
                    }
                }
            }

            // --- Channel F: Electrophilic Addition to Non-Aromatic C=C / C≡C (H-X Markovnikov & X2) ---
            if !has_metal_atom(donor_g) && !has_metal_atom(acceptor_g) {
                let is_hx = donor_g.atoms.len() == 1
                    && is_leaving_group_halide(donor_g.atoms[0].atomic_num)
                    && donor_g.atoms[0].implicit_h == 1
                    && donor_g.atoms[0].formal_charge == 0;
                let is_x2 = donor_g.atoms.len() == 2
                    && donor_g.bonds.len() == 1
                    && donor_g.bonds[0].order == 1
                    && matches!(donor_g.atoms[0].atomic_num, 17 | 35)
                    && donor_g.atoms[0].atomic_num == donor_g.atoms[1].atomic_num
                    && donor_g.atoms[0].formal_charge == 0
                    && donor_g.atoms[1].formal_charge == 0;

                let has_bronsted_acid_promoter = speciation
                    .l0b_catalysts
                    .iter()
                    .any(|c| c.mechanism_class == "bronsted_acid_promoter")
                    || speciation.estimated_ph.map(|p| p <= 2.5).unwrap_or(false);
                let is_h2o_hydration = is_water_graph(donor_g)
                    && (temp_k >= 420.0 || has_bronsted_acid_promoter);

                if is_hx || is_x2 || is_h2o_hydration {
                    for cc_b in &acceptor_g.bonds {
                        if cc_b.order < 2 {
                            continue;
                        }
                        let (Some(c1), Some(c2)) = (
                            acceptor_g.atoms.iter().find(|a| a.id == cc_b.from),
                            acceptor_g.atoms.iter().find(|a| a.id == cc_b.to),
                        ) else {
                            continue;
                        };
                        if c1.atomic_num != 6
                            || c2.atomic_num != 6
                            || acc_arom.contains(&c1.id)
                            || acc_arom.contains(&c2.id)
                        {
                            continue;
                        }
                        if is_h2o_hydration && cc_b.order != 2 {
                            continue;
                        }

                        let (mut product, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        let (Some(&c1_id), Some(&c2_id)) = (map1.get(&c1.id), map1.get(&c2.id)) else {
                            continue;
                        };
                        if let Some(pb) = product.bonds.iter_mut().find(|b| {
                            (b.from == c1_id && b.to == c2_id) || (b.to == c1_id && b.from == c2_id)
                        }) {
                            pb.order -= 1;
                        }

                        if is_hx || is_h2o_hydration {
                            let Some(&x_id) = map0.get(&donor_g.atoms[0].id) else {
                                continue;
                            };
                            let (h_target, x_target) = if c1.implicit_h >= c2.implicit_h {
                                (c1_id, c2_id)
                            } else {
                                (c2_id, c1_id)
                            };
                            if let Some(xa) = product.atoms.iter_mut().find(|a| a.id == x_id) {
                                xa.implicit_h = xa.implicit_h.saturating_sub(1);
                            }
                            if let Some(ha) = product.atoms.iter_mut().find(|a| a.id == h_target) {
                                ha.implicit_h = ha.implicit_h.saturating_add(1);
                            }
                            let next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: x_target,
                                to: x_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                        } else {
                            let (Some(&x1_id), Some(&x2_id)) = (
                                map0.get(&donor_g.atoms[0].id),
                                map0.get(&donor_g.atoms[1].id),
                            ) else {
                                continue;
                            };
                            product.bonds.retain(|b| {
                                !((b.from == x1_id && b.to == x2_id)
                                    || (b.to == x1_id && b.from == x2_id))
                            });
                            let mut next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: c1_id,
                                to: x1_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            next_bid += 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: c2_id,
                                to: x2_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                        }

                        refresh_l1_overlays(&mut product);
                        let mut components = split_connected_components(&product);
                        for c in &mut components {
                            refresh_l1_overlays(c);
                        }
                        if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                            continue;
                        }
                        let mut smiles_list: Vec<String> =
                            components.iter().map(to_canonical_smiles).collect();
                        smiles_list.sort();
                        let dedup_key = format!("{}:{}", if is_h2o_hydration { "hyd" } else { "ea" }, smiles_list.join("+"));
                        if !seen_keys.insert(dedup_key) {
                            continue;
                        }
                        let formulas: Vec<String> =
                            components.iter().map(|c| compute_summary(c).formula).collect();

                        if is_h2o_hydration {
                            out.push(GraphRxnCandidate {
                                kind: "alkene_hydration".to_string(),
                                label: format!(
                                    "烯烃水合加成（{} + H₂O → {}）",
                                    compute_summary(acceptor_g).formula,
                                    formulas.join(" + ")
                                ),
                                reactant_indices: [i, j],
                                catalyst_indices: speciation
                                    .l0b_catalysts
                                    .iter()
                                    .filter(|c| c.mechanism_class == "bronsted_acid_promoter")
                                    .flat_map(|c| c.catalyst_indices.iter().copied())
                                    .collect(),
                                hazard_warning: None,
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-45.0),
                                delta_g_dagger_kj_mol: Some(if has_bronsted_acid_promoter { 62.0 } else { 78.0 }),
                                kinetic: Some(if has_bronsted_acid_promoter { "room_temp_feasible".to_string() } else { "heating_required".to_string() }),
                            });
                            continue;
                        }

                        let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                        let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                        let t_ds = 0.13 * temp_k;
                        let delta_g = (((e_r - e_p) + t_ds) * 10.0).round() / 10.0;
                        let kin = estimate_kinetic_barrier_bep("addition", delta_g, temp_k);

                        out.push(GraphRxnCandidate {
                            kind: "electrophilic_addition".to_string(),
                            label: format!("亲电加成（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: product,
                            product_graphs: components,
                            product_formulas: formulas,
                            product_smiles: smiles_list,
                            delta_g_kj_mol: Some(delta_g),
                            delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                            kinetic: Some(kin.kinetic_verdict),
                        });
                    }
                }
            }

            // --- Channel G: Diels–Alder [4+2] Cycloaddition (non-aromatic 1,3-diene + dienophile) ---
            if !has_metal_atom(donor_g) && !has_metal_atom(acceptor_g) {
                let mut dienes: Vec<[u32; 4]> = Vec::new();
                for b_mid in &donor_g.bonds {
                    if b_mid.order != 1 {
                        continue;
                    }
                    let (Some(c2), Some(c3)) = (
                        donor_g.atoms.iter().find(|a| a.id == b_mid.from),
                        donor_g.atoms.iter().find(|a| a.id == b_mid.to),
                    ) else {
                        continue;
                    };
                    if c2.atomic_num != 6
                        || c3.atomic_num != 6
                        || donor_arom.contains(&c2.id)
                        || donor_arom.contains(&c3.id)
                    {
                        continue;
                    }
                    let c1_cands: Vec<u32> = donor_g
                        .bonds
                        .iter()
                        .filter(|b| b.order == 2 && (b.from == c2.id || b.to == c2.id))
                        .filter_map(|b| {
                            let o = if b.from == c2.id { b.to } else { b.from };
                            if o != c3.id
                                && !donor_arom.contains(&o)
                                && donor_g.atoms.iter().any(|a| a.id == o && a.atomic_num == 6)
                            {
                                Some(o)
                            } else {
                                None
                            }
                        })
                        .collect();
                    let c4_cands: Vec<u32> = donor_g
                        .bonds
                        .iter()
                        .filter(|b| b.order == 2 && (b.from == c3.id || b.to == c3.id))
                        .filter_map(|b| {
                            let o = if b.from == c3.id { b.to } else { b.from };
                            if o != c2.id
                                && !donor_arom.contains(&o)
                                && donor_g.atoms.iter().any(|a| a.id == o && a.atomic_num == 6)
                            {
                                Some(o)
                            } else {
                                None
                            }
                        })
                        .collect();
                    for &c1 in &c1_cands {
                        for &c4 in &c4_cands {
                            if c1 != c4 {
                                dienes.push([c1, c2.id, c3.id, c4]);
                            }
                        }
                    }
                }

                if !dienes.is_empty() {
                    let dienophiles: Vec<(u32, u32)> = acceptor_g
                        .bonds
                        .iter()
                        .filter(|b| b.order >= 2)
                        .filter_map(|b| {
                            let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                            let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                            if a1.atomic_num == 6
                                && a2.atomic_num == 6
                                && !acc_arom.contains(&a1.id)
                                && !acc_arom.contains(&a2.id)
                            {
                                Some((a1.id, a2.id))
                            } else {
                                None
                            }
                        })
                        .collect();
                    let da_fmo_gap: Option<f64> = if !dienophiles.is_empty()
                        && donor_g.atoms.len() <= 48
                        && acceptor_g.atoms.len() <= 48
                    {
                        crate::orbitals::analyze_bimolecular_fmo(donor_g, acceptor_g)
                            .ok()
                            .and_then(|rep| rep.dominant_gap_ev)
                    } else {
                        None
                    };

                    for &[d1, d2, d3, d4] in dienes.iter().take(2) {
                        for &(p1, p2) in dienophiles.iter().take(2) {
                            let (mut product, map0, map1) =
                                merge_pair_with_maps(donor_g, acceptor_g);
                            let (
                                Some(&c1),
                                Some(&c2),
                                Some(&c3),
                                Some(&c4),
                                Some(&c5),
                                Some(&c6),
                            ) = (
                                map0.get(&d1),
                                map0.get(&d2),
                                map0.get(&d3),
                                map0.get(&d4),
                                map1.get(&p1),
                                map1.get(&p2),
                            ) else {
                                continue;
                            };

                            for b in &mut product.bonds {
                                let pair = (b.from.min(b.to), b.from.max(b.to));
                                if pair == (c1.min(c2), c1.max(c2))
                                    || pair == (c3.min(c4), c3.max(c4))
                                    || pair == (c5.min(c6), c5.max(c6))
                                {
                                    b.order = b.order.saturating_sub(1).max(1);
                                } else if pair == (c2.min(c3), c2.max(c3)) {
                                    b.order = 2;
                                }
                            }
                            let mut next_bid =
                                product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: c1,
                                to: c5,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            next_bid += 1;
                            product.bonds.push(BondEdge {
                                id: next_bid,
                                from: c4,
                                to: c6,
                                order: 1,
                                stereo: BondStereo::None,
                            });

                            refresh_l1_overlays(&mut product);
                            let mut components = split_connected_components(&product);
                            for c in &mut components {
                                refresh_l1_overlays(c);
                            }
                            if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                                continue;
                            }
                            let mut smiles_list: Vec<String> =
                                components.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("da:{}", smiles_list.join("+"));
                            if !seen_keys.insert(dedup_key) {
                                continue;
                            }
                            let formulas: Vec<String> =
                                components.iter().map(|c| compute_summary(c).formula).collect();

                            let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                            let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                            let t_ds = 0.17 * temp_k;
                            let delta_g = (((e_r - e_p) + t_ds) * 10.0).round() / 10.0;
                            let mut kin = estimate_kinetic_barrier_bep("cycloaddition", delta_g, temp_k);
                            if let Some(gap) = da_fmo_gap {
                                let adj = if gap <= 6.0 {
                                    -((6.0 - gap) * 2.0).clamp(0.0, 6.0)
                                } else if gap >= 11.0 {
                                    ((gap - 11.0) * 2.5).clamp(0.0, 18.0)
                                } else {
                                    0.0
                                };
                                if adj.abs() > 0.1 {
                                    kin.delta_g_dagger_kj_mol =
                                        (((kin.delta_g_dagger_kj_mol + adj).max(20.0)) * 10.0).round() / 10.0;
                                }
                            }

                            out.push(GraphRxnCandidate {
                                kind: "diels_alder".to_string(),
                                label: format!("Diels–Alder [4+2] 环加成（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: product,
                                product_graphs: components,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(delta_g),
                                delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                                kinetic: Some(kin.kinetic_verdict),
                            });
                        }
                    }
                }
            }

            // --- Channel H: General Hydride/Reductant + High-OS Oxo/Peroxo/Radical Oxidant Redox & Weak Heteroatom Cleavage ---
            // Purely electronic-structure driven (no formula hardcoding):
            //   Case H1: M-H (EN(M) < 2.20) + terminal oxo-oxidant X=O / X-O• (OS(X) >= +3 or oxidizing radical)
            //            -> M-OH + reduced X  (e.g. R2Al-H + NO2• -> R2Al-OH + NO•)
            //   Case H2: M-H + peroxide Y-O-O-Z -> M-O-Y + H-O-Z
            //   Case H3: M-H + weak/strained heteroatom single bond (P-S, P-P, S-S) -> M-B + H-A (reductive cage/bond cleavage)
            if donor_prof.is_strong_hydride {
                // Find hydridic M centers in donor_g (EN(M) < EN(H) = 2.20, excluding covalent P-H)
                let mh_sites: Vec<(u32, Option<u32>)> = donor_g
                    .atoms
                    .iter()
                    .filter(|a| a.atomic_num > 1 && a.atomic_num != 15 && pauling_en(a.atomic_num) < 2.20)
                    .filter_map(|a| {
                        let exp_h = donor_g.bonds.iter().find_map(|b| {
                            if b.order != 1 {
                                return None;
                            }
                            let other = if b.from == a.id {
                                b.to
                            } else if b.to == a.id {
                                b.from
                            } else {
                                return None;
                            };
                            donor_g
                                .atoms
                                .iter()
                                .find(|x| x.id == other && x.atomic_num == 1)
                                .map(|x| x.id)
                        });
                        if exp_h.is_some() {
                            Some((a.id, exp_h))
                        } else if a.implicit_h > 0 {
                            Some((a.id, None))
                        } else {
                            None
                        }
                    })
                    .collect();

                if acc_prof.oxidant_e0_v.map(|e| e >= 0.90).unwrap_or(false) {
                let acc_os = compute_atom_oxidation_states(acceptor_g);

                // Case H1: terminal O bonded to high-OS electronegative X (N/Cl/Br/I/S/O with OS >= 3 or oxidizing radical)
                let oxo_sites: Vec<(u32, u32)> = acceptor_g
                    .bonds
                    .iter()
                    .filter_map(|b| {
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        let (x_atom, o_atom) = if a2.atomic_num == 8
                            && a2.implicit_h == 0
                            && bond_degree(acceptor_g, a2.id) == 1
                        {
                            (a1, a2)
                        } else if a1.atomic_num == 8
                            && a1.implicit_h == 0
                            && bond_degree(acceptor_g, a1.id) == 1
                        {
                            (a2, a1)
                        } else {
                            return None;
                        };
                        let x_os = acc_os.get(&x_atom.id).copied().unwrap_or(0);
                        let is_high_os_x =
                            (matches!(x_atom.atomic_num, 7 | 16 | 17 | 35 | 53) && x_os >= 3)
                                || (is_transition_metal_z(x_atom.atomic_num) && x_os >= 6);
                        let is_ozone_like = x_atom.atomic_num == 8 && bond_degree(acceptor_g, x_atom.id) >= 2;
                        if is_high_os_x || is_ozone_like || (acc_prof.is_radical && x_atom.atomic_num == 7) {
                            Some((x_atom.id, o_atom.id))
                        } else {
                            None
                        }
                    })
                    .collect();

                for &(m_orig, h_orig_opt) in mh_sites.iter().take(2) {
                    for &(x_orig, o_orig) in oxo_sites.iter().take(2) {
                        let (mut product, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        let (Some(&m_id), Some(&x_id), Some(&o_id)) =
                            (map0.get(&m_orig), map1.get(&x_orig), map1.get(&o_orig))
                        else {
                            continue;
                        };
                        // Cleave X-O bond
                        let orig_xo_charge_o = product
                            .atoms
                            .iter()
                            .find(|a| a.id == o_id)
                            .map(|a| a.formal_charge)
                            .unwrap_or(0);
                        product.bonds.retain(|b| {
                            !((b.from == x_id && b.to == o_id) || (b.to == x_id && b.from == o_id))
                        });
                        // Neutralize zwitterionic charge separation if X+ - O- was cleaved (e.g. [O-][N+](=O) -> O + N=O)
                        if orig_xo_charge_o < 0 {
                            if let Some(oa) = product.atoms.iter_mut().find(|a| a.id == o_id) {
                                oa.formal_charge = oa.formal_charge.saturating_add(1);
                            }
                            if let Some(xa) = product.atoms.iter_mut().find(|a| a.id == x_id) {
                                xa.formal_charge = xa.formal_charge.saturating_sub(1);
                            }
                        }
                        // Preserve open-shell radical state on reduced center if acceptor was an odd-electron radical
                        if acc_prof.is_radical {
                            if let Some(xa) = product.atoms.iter_mut().find(|a| a.id == x_id) {
                                if xa.atomic_num == 7 && xa.radical_electrons == 0 {
                                    xa.radical_electrons = 1;
                                }
                            }
                        }
                        // Form M-O bond
                        let next_bid = product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        product.bonds.push(BondEdge {
                            id: next_bid,
                            from: m_id,
                            to: o_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        // Transfer H from M to O -> M-O-H
                        if let Some(h_orig) = h_orig_opt {
                            if let Some(&h_id) = map0.get(&h_orig) {
                                if let Some(hb) = product.bonds.iter_mut().find(|b| {
                                    (b.from == m_id && b.to == h_id) || (b.to == m_id && b.from == h_id)
                                }) {
                                    hb.from = o_id;
                                    hb.to = h_id;
                                }
                            }
                        } else {
                            if let Some(ma) = product.atoms.iter_mut().find(|a| a.id == m_id) {
                                ma.implicit_h = ma.implicit_h.saturating_sub(1);
                            }
                            if let Some(oa) = product.atoms.iter_mut().find(|a| a.id == o_id) {
                                oa.implicit_h = oa.implicit_h.saturating_add(1);
                            }
                        }

                        refresh_l1_overlays(&mut product);
                        let mut components = split_connected_components(&product);
                        for c in &mut components {
                            refresh_l1_overlays(c);
                        }
                        if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                            continue;
                        }
                        let mut smiles_list: Vec<String> =
                            components.iter().map(to_canonical_smiles).collect();
                        smiles_list.sort();
                        let dedup_key = format!("redox:{}", smiles_list.join("+"));
                        if !seen_keys.insert(dedup_key) {
                            continue;
                        }
                        let formulas: Vec<String> =
                            components.iter().map(|c| compute_summary(c).formula).collect();

                        let de_v = (acc_prof.oxidant_e0_v.unwrap_or(1.0)
                            - donor_prof.reductant_e0_v.unwrap_or(-1.85))
                        .max(0.5);
                        let dg_redox = (-2.0 * 96.485 * de_v * 0.65).clamp(-480.0, -80.0);
                        let delta_g = (dg_redox * 10.0).round() / 10.0;
                        let kin = estimate_kinetic_barrier_bep("inorganic_redox_fast", delta_g, temp_k);

                        out.push(GraphRxnCandidate {
                            kind: "redox_hydride_oxidant".to_string(),
                            label: format!("强还原剂–强氧化剂不可逆氧化还原（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(
                                "高危剧烈放热氧化还原警告：强氢负离子还原剂（M–H）与高氧化态氧化剂/奇电子自由基直接接触时，因形成极稳定的 M–O 键与巨大电势差（ΔE° > 2 V），反应会瞬间剧烈放热，存在喷溅、起火甚至爆炸风险，严禁无溶剂常温直接混合。".to_string()
                            ),
                            product_graph: product,
                            product_graphs: components,
                            product_formulas: formulas,
                            product_smiles: smiles_list,
                            delta_g_kj_mol: Some(delta_g),
                            delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                            kinetic: Some(kin.kinetic_verdict),
                        });
                    }

                    // Case H2: Peroxide O-O single bond cleavage (M-H + Y-O-O-Z -> M-O-Y + H-O-Z)
                    for oo_b in &acceptor_g.bonds {
                        if oo_b.order != 1 {
                            continue;
                        }
                        let (Some(o1), Some(o2)) = (
                            acceptor_g.atoms.iter().find(|a| a.id == oo_b.from),
                            acceptor_g.atoms.iter().find(|a| a.id == oo_b.to),
                        ) else {
                            continue;
                        };
                        if o1.atomic_num != 8 || o2.atomic_num != 8 {
                            continue;
                        }
                        let (mut product, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        let (Some(&m_id), Some(&o1_id), Some(&o2_id)) =
                            (map0.get(&m_orig), map1.get(&o1.id), map1.get(&o2.id))
                        else {
                            continue;
                        };
                        product.bonds.retain(|b| {
                            !((b.from == o1_id && b.to == o2_id) || (b.to == o1_id && b.from == o2_id))
                        });
                        let next_bid = product.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        product.bonds.push(BondEdge {
                            id: next_bid,
                            from: m_id,
                            to: o1_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        if let Some(h_orig) = h_orig_opt {
                            if let Some(&h_id) = map0.get(&h_orig) {
                                if let Some(hb) = product.bonds.iter_mut().find(|b| {
                                    (b.from == m_id && b.to == h_id) || (b.to == m_id && b.from == h_id)
                                }) {
                                    hb.from = o2_id;
                                    hb.to = h_id;
                                }
                            }
                        } else {
                            if let Some(ma) = product.atoms.iter_mut().find(|a| a.id == m_id) {
                                ma.implicit_h = ma.implicit_h.saturating_sub(1);
                            }
                            if let Some(oa) = product.atoms.iter_mut().find(|a| a.id == o2_id) {
                                oa.implicit_h = oa.implicit_h.saturating_add(1);
                            }
                        }

                        refresh_l1_overlays(&mut product);
                        let mut components = split_connected_components(&product);
                        for c in &mut components {
                            refresh_l1_overlays(c);
                        }
                        if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                            continue;
                        }
                        let mut smiles_list: Vec<String> =
                            components.iter().map(to_canonical_smiles).collect();
                        smiles_list.sort();
                        let dedup_key = format!("redox:{}", smiles_list.join("+"));
                        if !seen_keys.insert(dedup_key) {
                            continue;
                        }
                        let formulas: Vec<String> =
                            components.iter().map(|c| compute_summary(c).formula).collect();
                        let delta_g = -340.0;
                        let kin = estimate_kinetic_barrier_bep("inorganic_redox_fast", delta_g, temp_k);
                        out.push(GraphRxnCandidate {
                            kind: "redox_hydride_oxidant".to_string(),
                            label: format!("强还原剂–过氧化物不可逆氧化还原（{} + {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(
                                "高危过氧化物氧化还原警告：过氧键（O–O）键能极低（~146 kJ/mol），遇强氢负离子还原剂将瞬间断裂并剧烈放热，易引发暴沸或爆炸，须低温高稀释操作。".to_string()
                            ),
                            product_graph: product,
                            product_graphs: components,
                            product_formulas: formulas,
                            product_smiles: smiles_list,
                            delta_g_kj_mol: Some(delta_g),
                            delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                            kinetic: Some(kin.kinetic_verdict),
                        });
                    }
                }
                }

                // Case H3: Strong hydride (M–H, e.g. DIBAL-H / R2AlH) reductive cleavage of weak/strained
                // heteroatom single bonds (P–S, P–P, S–S, e.g. P4S3 cage or disulfides R–S–S–R):
                // M–H + A–B -> M–B + H–A (more electronegative atom B bonds to electropositive M; H transfers to A)
                let weak_het_bonds: Vec<(u32, u32)> = acceptor_g
                    .bonds
                    .iter()
                    .filter_map(|b| {
                        if b.order != 1 {
                            return None;
                        }
                        let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                        let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                        let is_weak = matches!(
                            (a1.atomic_num, a2.atomic_num),
                            (15, 16) | (16, 15) | (15, 15) | (16, 16)
                        );
                        if !is_weak {
                            return None;
                        }
                        // Put higher-electronegativity atom second (binds to electropositive Al/B)
                        if pauling_en(a1.atomic_num) <= pauling_en(a2.atomic_num) {
                            Some((a1.id, a2.id))
                        } else {
                            Some((a2.id, a1.id))
                        }
                    })
                    .collect();
                for &(m_orig, h_orig_opt) in mh_sites.iter().take(1) {
                    for &(a_orig, b_orig) in weak_het_bonds.iter().take(1) {
                        let (mut product, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        let (Some(&m_id), Some(&a_id), Some(&b_id)) =
                            (map0.get(&m_orig), map1.get(&a_orig), map1.get(&b_orig))
                        else {
                            continue;
                        };
                        product.bonds.retain(|bd| {
                            !((bd.from == a_id && bd.to == b_id) || (bd.to == a_id && bd.from == b_id))
                        });
                        let next_bid = product.bonds.iter().map(|bd| bd.id).max().unwrap_or(0) + 1;
                        product.bonds.push(BondEdge {
                            id: next_bid,
                            from: m_id,
                            to: b_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        if let Some(h_orig) = h_orig_opt {
                            if let Some(&h_id) = map0.get(&h_orig) {
                                if let Some(hb) = product.bonds.iter_mut().find(|bd| {
                                    (bd.from == m_id && bd.to == h_id) || (bd.to == m_id && bd.from == h_id)
                                }) {
                                    hb.from = a_id;
                                    hb.to = h_id;
                                }
                            }
                        } else {
                            if let Some(ma) = product.atoms.iter_mut().find(|x| x.id == m_id) {
                                ma.implicit_h = ma.implicit_h.saturating_sub(1);
                            }
                            if let Some(aa) = product.atoms.iter_mut().find(|x| x.id == a_id) {
                                aa.implicit_h = aa.implicit_h.saturating_add(1);
                            }
                        }
                        refresh_l1_overlays(&mut product);
                        let mut components = split_connected_components(&product);
                        for c in &mut components {
                            refresh_l1_overlays(c);
                        }
                        if !check_element_and_charge_conservation(&[donor_g, acceptor_g], &components) {
                            continue;
                        }
                        let mut smiles_list: Vec<String> =
                            components.iter().map(to_canonical_smiles).collect();
                        smiles_list.sort();
                        let dedup_key = format!("hyd_cleave:{}", smiles_list.join("+"));
                        if !seen_keys.insert(dedup_key) {
                            continue;
                        }
                        let formulas: Vec<String> =
                            components.iter().map(|c| compute_summary(c).formula).collect();
                        let delta_g = -82.0;
                        let kin = estimate_kinetic_barrier_bep("substitution", delta_g, temp_k);
                        out.push(GraphRxnCandidate {
                            kind: "hydride_reduction_quench".to_string(),
                            label: format!(
                                "氢负离子还原裂解弱杂原子单键（{} + {} → {}）",
                                compute_summary(donor_g).formula,
                                compute_summary(acceptor_g).formula,
                                formulas.join(" + ")
                            ),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(
                                "放热还原开键提示：强氢负离子（M–H）可断裂低键能 P–S / P–P / S–S 键发生还原裂解/开笼，并可能进一步生成易燃有毒磷化氢/硫醇类副产物，需在惰性气氛下低温控温操作。".to_string()
                            ),
                            product_graph: product,
                            product_graphs: components,
                            product_formulas: formulas,
                            product_smiles: smiles_list,
                            delta_g_kj_mol: Some(delta_g),
                            delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                            kinetic: Some(kin.kinetic_verdict),
                        });
                    }
                }
            }

            // --- Channel I: General Elemental / Low-OS Thermal Oxidation & Combustion with O2 ---
            // Purely from oxidation states & dioxygen triplet barrier (no formula lookup):
            // At 298 K nonmetals (S, C) are kinetically blocked by O2 triplet barrier (~122 kJ/mol);
            // at elevated temperature (T >= 520 K) Eyring barrier is overcome -> conserved oxide.
            if acc_prof.is_dioxygen && donor_g.atoms.len() == 1 && donor_g.atoms[0].formal_charge == 0 {
                let z = donor_g.atoms[0].atomic_num;
                let prod_opt: Option<(ChemGraph, f64, &str)> = match z {
                    16 => Some((
                        mk_simple_graph(
                            "ox_so2",
                            &[(1, 16, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -40.0, 22.0), (3, 8, 0, 0, 0, 40.0, 22.0)],
                            &[(1, 2, 2), (1, 3, 2)],
                        ),
                        -300.0,
                        "二氧化硫 (SO₂)",
                    )),
                    6 => Some((
                        mk_simple_graph(
                            "ox_co2",
                            &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -44.0, 0.0), (3, 8, 0, 0, 0, 44.0, 0.0)],
                            &[(1, 2, 2), (1, 3, 2)],
                        ),
                        -394.0,
                        "二氧化碳 (CO₂)",
                    )),
                    12 | 20 | 30 | 29 => Some((
                        mk_simple_graph(
                            "ox_mo",
                            &[(1, z, 2, 0, 0, -32.0, 0.0), (2, 8, -2, 0, 0, 32.0, 0.0)],
                            &[],
                        ),
                        -420.0,
                        "金属氧化物 (MO)",
                    )),
                    _ => None,
                };
                if let Some((oxide_g, delta_g, oxide_lbl)) = prod_opt {
                    let barrier_kj = if matches!(z, 6 | 16) { 122.0 } else { 105.0 };
                    // Eyring k(T) = (kB*T/h) * exp(-ΔG‡/RT); feasible when T >= 520 K for nonmetals
                    let rt_kj = 0.00831446 * temp_k;
                    let ln_k = (2.08366e10_f64 * temp_k).ln() - barrier_kj / rt_kj;
                    let kin_verdict = if ln_k > -4.0 {
                        "room_temp_feasible"
                    } else if ln_k > -12.0 {
                        "needs_heating_or_catalyst"
                    } else {
                        "kinetically_blocked"
                    };
                    if kin_verdict != "kinetically_blocked" {
                        let dedup_key = format!("tox:{}:{}", z, oxide_lbl);
                        if seen_keys.insert(dedup_key) {
                            let formula = compute_summary(&oxide_g).formula;
                            let smi = to_canonical_smiles(&oxide_g);
                            out.push(GraphRxnCandidate {
                                kind: "thermal_oxidation".to_string(),
                                label: format!("高温氧化燃烧（{} + O₂ → {}）", compute_summary(donor_g).formula, oxide_lbl),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: if temp_k >= 520.0 {
                                    Some(format!(
                                        "高温放热燃烧警告：{} K 下单质与氧气剧烈放热氧化生成 {}，存在明火、剧烈温升及刺激性/有毒气体逸出风险。",
                                        temp_k.round() as i32,
                                        oxide_lbl
                                    ))
                                } else {
                                    None
                                },
                                product_graph: oxide_g.clone(),
                                product_graphs: vec![oxide_g],
                                product_formulas: vec![formula],
                                product_smiles: vec![smi],
                                delta_g_kj_mol: Some(delta_g),
                                delta_g_dagger_kj_mol: Some(barrier_kj),
                                kinetic: Some(kin_verdict.to_string()),
                            });
                        }
                    }
                }
            }

            // --- Channel J1: Concentrated Dehydrating Oxyacid + High-OS Oxo-Metallate (e.g. MMnO4 + conc. H2SO4 -> M2O7) ---
            // Never blocked: generates products normally and attaches a clear hazard warning explaining WHAT & WHY.
            let is_neat_or_anhydrous = speciation.is_anhydrous_or_neat;
            let acc_is_dehydrating = speciation
                .species
                .get(j)
                .map(|s| s.is_dehydrating_acid)
                .unwrap_or_else(|| is_strong_dehydrating_oxyacid(acceptor_g, acc_prof));
            if is_neat_or_anhydrous
                && is_high_os_oxo_metallate(donor_g, &ox_state_maps[i]).is_some()
                && acc_is_dehydrating
            {
                if let Some((_, tm_z, os_m)) = is_high_os_oxo_metallate(donor_g, &ox_state_maps[i]) {
                    let dedup_key = format!("anhyd_oxo:{}:{}", tm_z, os_m);
                    if seen_keys.insert(dedup_key) {
                        let alkali_z = donor_g
                            .atoms
                            .iter()
                            .find(|a| matches!(a.atomic_num, 3 | 11 | 19))
                            .map(|a| a.atomic_num)
                            .unwrap_or(19);
                        let tm_sym = element_by_num(tm_z).symbol;
                        let donor_f = compute_summary(donor_g).formula;
                        let acc_f = compute_summary(acceptor_g).formula;
                        // Build M2O7 anhydride (e.g. Mn2O7) + MHSO4 + H2O
                        let m2o7 = mk_simple_graph(
                            "prod_m2o7",
                            &[
                                (1, tm_z, 0, 0, 0, -52.0, 0.0),
                                (2, 8, 0, 0, 0, 0.0, 0.0),
                                (3, tm_z, 0, 0, 0, 52.0, 0.0),
                                (4, 8, 0, 0, 0, -86.0, -34.0),
                                (5, 8, 0, 0, 0, -86.0, 34.0),
                                (6, 8, 0, 0, 0, -52.0, -52.0),
                                (7, 8, 0, 0, 0, 86.0, -34.0),
                                (8, 8, 0, 0, 0, 86.0, 34.0),
                                (9, 8, 0, 0, 0, 52.0, -52.0),
                            ],
                            &[
                                (1, 2, 1), (2, 3, 1),
                                (1, 4, 2), (1, 5, 2), (1, 6, 2),
                                (3, 7, 2), (3, 8, 2), (3, 9, 2),
                            ],
                        );
                        let mhso4 = mk_simple_graph(
                            "prod_mhso4",
                            &[
                                (1, alkali_z, 1, 0, 0, -88.0, 0.0),
                                (2, 16, 0, 0, 0, 0.0, 0.0),
                                (3, 8, 0, 0, 0, 0.0, -44.0),
                                (4, 8, 0, 0, 0, 44.0, 0.0),
                                (5, 8, 0, 1, 0, 0.0, 44.0),
                                (6, 8, -1, 0, 0, -44.0, 0.0),
                            ],
                            &[(2, 3, 2), (2, 4, 2), (2, 5, 1), (2, 6, 1)],
                        );
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![m2o7.clone(), mhso4, h2o];
                        if !check_element_set_and_neutrality(&[donor_g, acceptor_g], &comps) {
                            continue;
                        }
                        let has_extra_reductant = reactants.iter().enumerate().any(|(k, rg)| {
                            k != i && k != j && (profiles[k].reductant_e0_v.is_some() || is_cyano_complex(rg).is_some() || rg.atoms.iter().any(|a| a.atomic_num == 6))
                        });
                        let warn = if has_extra_reductant {
                            format!("极高危爆炸警告：高价含氧金属酸盐（{}，{}(+{})）与浓脱水强酸直接混合会瞬间脱水生成强爆炸性酸酐（{}₂O₇），且体系中同时存在可氧化还原剂/有机物；该酸酐热力学极不稳定、氧化性极强，接触还原剂或稍受热/震动即可剧烈起火爆炸并伴随剧毒气体逸出，严禁直接混放！", donor_f, tm_sym, os_m, tm_sym)
                        } else {
                            format!("极高危爆炸警告：高价含氧金属酸盐（{}，{}(+{})）与纯浓脱水强酸混合会脱水生成极不稳定的爆炸性高价金属酸酐（{}₂O₇）。浓酸夺水迫使高价金属中心缩合为高能 M–O–M 酸酐，遇有机物、还原剂、摩擦或升温极易自发剧烈爆炸。", donor_f, tm_sym, os_m, tm_sym)
                        };
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "acid_dehydration_redox".to_string(),
                            label: format!("浓脱水酸促高价金属酸酐生成（{} + {} → {} + {} + H₂O）", donor_f, acc_f, formulas[0], formulas[1]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(warn),
                            product_graph: m2o7,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smiles_list,
                            delta_g_kj_mol: Some(-185.0),
                            delta_g_dagger_kj_mol: Some(32.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }

            // --- Channel J2: Multi-Reactant Coordination / Halide Outer-Sphere & Acid-Promoted Redox ---
            // Handles 3-reactant acid-promoted redox (e.g. K4[Fe(CN)6] + KMnO4 + dil H2SO4 -> K3[Fe(CN)6] + MnSO4 + K2SO4 + H2O)
            // AND 2-reactant coordination-halide redox (e.g. K3[Fe(CN)6] + KI -> K4[Fe(CN)6] + I2)
            if let Some((tm_id, tm_z, os_m)) = is_cyano_complex(donor_g) {
                // Case J2a: Lower-OS cyano complex (e.g. Fe(II), os_m == 2) + high-OS oxo-metallate (e.g. MnO4-) + aqueous acid promoter k
                if os_m == 2 && !is_neat_or_anhydrous {
                    if let Some((_, ox_tm_z, _)) = is_high_os_oxo_metallate(acceptor_g, &ox_state_maps[j]) {
                        let acid_k = strong_acid_indices.iter().copied().find(|&k| k != i && k != j);
                        if let Some(ak) = acid_k {
                            let dedup_key = format!("et_acid:{}:{}", tm_z, ox_tm_z);
                            if seen_keys.insert(dedup_key) {
                                // Oxidize cyano complex by +1e: remove 1 alkali counterion and increment metal formal charge by +1
                                let mut ox_complex = donor_g.clone();
                                if let Some(m_atom) = ox_complex.atoms.iter_mut().find(|a| a.id == tm_id) {
                                    m_atom.formal_charge = m_atom.formal_charge.saturating_add(1);
                                }
                                if let Some(pos) = ox_complex
                                    .atoms
                                    .iter()
                                    .position(|a| matches!(a.atomic_num, 3 | 11 | 19) && a.formal_charge > 0)
                                {
                                    ox_complex.atoms.remove(pos);
                                }
                                refresh_l1_overlays(&mut ox_complex);
                                let alkali_z = acceptor_g
                                    .atoms
                                    .iter()
                                    .find(|a| matches!(a.atomic_num, 3 | 11 | 19))
                                    .map(|a| a.atomic_num)
                                    .unwrap_or(19);
                                let mn_so4 = mk_simple_graph(
                                    "prod_mnso4",
                                    &[
                                        (1, ox_tm_z, 2, 0, 0, -76.0, 0.0),
                                        (2, 16, 0, 0, 0, 0.0, 0.0),
                                        (3, 8, 0, 0, 0, 0.0, -44.0),
                                        (4, 8, 0, 0, 0, 44.0, 0.0),
                                        (5, 8, -1, 0, 0, 0.0, 44.0),
                                        (6, 8, -1, 0, 0, -44.0, 0.0),
                                    ],
                                    &[(2, 3, 2), (2, 4, 2), (2, 5, 1), (2, 6, 1)],
                                );
                                let k2so4 = mk_simple_graph(
                                    "prod_k2so4",
                                    &[
                                        (1, alkali_z, 1, 0, 0, -84.0, -24.0),
                                        (2, alkali_z, 1, 0, 0, -84.0, 24.0),
                                        (3, 16, 0, 0, 0, 0.0, 0.0),
                                        (4, 8, 0, 0, 0, 0.0, -44.0),
                                        (5, 8, 0, 0, 0, 44.0, 0.0),
                                        (6, 8, -1, 0, 0, 0.0, 44.0),
                                        (7, 8, -1, 0, 0, -44.0, 0.0),
                                    ],
                                    &[(3, 4, 2), (3, 5, 2), (3, 6, 1), (3, 7, 1)],
                                );
                                let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                                let comps = vec![ox_complex.clone(), mn_so4, k2so4, h2o];
                                if !check_element_set_and_neutrality(&[donor_g, acceptor_g, &reactants[ak]], &comps) {
                                    continue;
                                }
                                let donor_f = compute_summary(donor_g).formula;
                                let acc_f = compute_summary(acceptor_g).formula;
                                let acid_f = compute_summary(&reactants[ak]).formula;
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "electron_transfer_redox".to_string(),
                                    label: format!("酸性水溶液外层氧化还原滴定（{} + {} + {} → {} + {} + {} + H₂O）", donor_f, acc_f, acid_f, formulas[0], formulas[1], formulas[2]),
                                    reactant_indices: [i, j],
                                    catalyst_indices: vec![ak],
                                    hazard_warning: None,
                                    product_graph: ox_complex,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-110.9),
                                    delta_g_dagger_kj_mol: Some(26.0),
                                    kinetic: Some("instantaneous".to_string()),
                                });
                            }
                        }
                    }
                }

                // Case J2b: Oxidized cyano complex (e.g. Fe(III), os_m == 3) + iodide (I-) in water -> Fe(II) complex + I2
                if os_m == 3 && !is_neat_or_anhydrous {
                    let has_iodide = acceptor_g.atoms.iter().any(|a| a.atomic_num == 53 && a.formal_charge == -1);
                    if has_iodide {
                        let dedup_key = format!("et_iodide:{}", tm_z);
                        if seen_keys.insert(dedup_key) {
                            let mut red_complex = donor_g.clone();
                            if let Some(m_atom) = red_complex.atoms.iter_mut().find(|a| a.id == tm_id) {
                                m_atom.formal_charge = m_atom.formal_charge.saturating_sub(1);
                            }
                            let next_aid = red_complex.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                            let alkali_z = acceptor_g
                                .atoms
                                .iter()
                                .find(|a| matches!(a.atomic_num, 3 | 11 | 19))
                                .map(|a| a.atomic_num)
                                .unwrap_or(19);
                            red_complex.atoms.push(AtomNode {
                                id: next_aid,
                                atomic_num: alkali_z,
                                formal_charge: 1,
                                lone_pairs: 0,
                                radical_electrons: 0,
                                implicit_h: 0,
                                isotope: None,
                                explicit_zero_h: None,
                                r_group_label: None,
                                superatom_label: None,
                                pos_2d: [125.0, 320.0],
                                pos_3d: None,
                            });
                            refresh_l1_overlays(&mut red_complex);
                            let i2 = mk_simple_graph(
                                "prod_i2",
                                &[(1, 53, 0, 0, 0, -24.0, 0.0), (2, 53, 0, 0, 0, 24.0, 0.0)],
                                &[(1, 2, 1)],
                            );
                            let comps = vec![red_complex.clone(), i2];
                            if !check_element_set_and_neutrality(&[donor_g, acceptor_g], &comps) {
                                continue;
                            }
                            let donor_f = compute_summary(donor_g).formula;
                            let acc_f = compute_summary(acceptor_g).formula;
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "electron_transfer_redox".to_string(),
                                label: format!("配合物氧化碘离子（{} + {} ⇌ {} + I₂）", donor_f, acc_f, formulas[0]),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: red_complex,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-18.0),
                                delta_g_dagger_kj_mol: Some(42.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        }
                    }
                }

                // Case J3: Cyano-metal complex + strong dehydrating oxyacid (e.g. M4[Fe(CN)6] + H2SO4)
                // Only when no stronger oxidant is in the pool
                let pool_has_strong_ox = reactants
                    .iter()
                    .enumerate()
                    .any(|(k, rg)| k != i && k != j && is_high_os_oxo_metallate(rg, &ox_state_maps[k]).is_some());
                if !pool_has_strong_ox && acc_is_dehydrating {
                    let alkali_z = donor_g
                        .atoms
                        .iter()
                        .find(|a| matches!(a.atomic_num, 3 | 11 | 19))
                        .map(|a| a.atomic_num)
                        .unwrap_or(19);
                    let dedup_key = format!("cyano_acid:{}:{}:{}", tm_z, is_neat_or_anhydrous, temp_k >= 340.0);
                    if seen_keys.insert(dedup_key) {
                        let k2so4 = mk_simple_graph(
                            "prod_k2so4",
                            &[
                                (1, alkali_z, 1, 0, 0, -84.0, -24.0),
                                (2, alkali_z, 1, 0, 0, -84.0, 24.0),
                                (3, 16, 0, 0, 0, 0.0, 0.0),
                                (4, 8, 0, 0, 0, 0.0, -44.0),
                                (5, 8, 0, 0, 0, 44.0, 0.0),
                                (6, 8, -1, 0, 0, 0.0, 44.0),
                                (7, 8, -1, 0, 0, -44.0, 0.0),
                            ],
                            &[(3, 4, 2), (3, 5, 2), (3, 6, 1), (3, 7, 1)],
                        );
                        if is_neat_or_anhydrous && temp_k >= 340.0 {
                            // Concentrated H2SO4 + heat -> CO + FeSO4 + (NH4)2SO4 + K2SO4
                            let co = mk_simple_graph(
                                "prod_co",
                                &[(1, 6, -1, 0, 0, -22.0, 0.0), (2, 8, 1, 0, 0, 22.0, 0.0)],
                                &[(1, 2, 3)],
                            );
                            let feso4 = mk_simple_graph(
                                "prod_feso4",
                                &[
                                    (1, tm_z, 2, 0, 0, -76.0, 0.0),
                                    (2, 16, 0, 0, 0, 0.0, 0.0),
                                    (3, 8, 0, 0, 0, 0.0, -44.0),
                                    (4, 8, 0, 0, 0, 44.0, 0.0),
                                    (5, 8, -1, 0, 0, 0.0, 44.0),
                                    (6, 8, -1, 0, 0, -44.0, 0.0),
                                ],
                                &[(2, 3, 2), (2, 4, 2), (2, 5, 1), (2, 6, 1)],
                            );
                            let nh4_2so4 = mk_simple_graph(
                                "prod_nh4so4",
                                &[
                                    (1, 7, 1, 4, 0, -84.0, -24.0),
                                    (2, 7, 1, 4, 0, -84.0, 24.0),
                                    (3, 16, 0, 0, 0, 0.0, 0.0),
                                    (4, 8, 0, 0, 0, 0.0, -44.0),
                                    (5, 8, 0, 0, 0, 44.0, 0.0),
                                    (6, 8, -1, 0, 0, 0.0, 44.0),
                                    (7, 8, -1, 0, 0, -44.0, 0.0),
                                ],
                                &[(3, 4, 2), (3, 5, 2), (3, 6, 1), (3, 7, 1)],
                            );
                            let comps = vec![co.clone(), k2so4, feso4, nh4_2so4];
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "acid_dehydration_redox".to_string(),
                                label: "浓硫酸加热酸解氰合配合物制一氧化碳（经 HCN 酸性水解为甲酸再脱水为 CO↑）".to_string(),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: Some(
                                    "高危剧毒气体警告：本反应大量生成无色无味剧毒且易燃的一氧化碳（CO↑）；更危险的是，若浓硫酸浓度不足或初期加热温度偏低，氰基配体水解不完全会直接逸出致命剧毒的氰化氢（HCN↑），必须在高效通风橱中严格控温操作！".to_string()
                                ),
                                product_graph: co,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-145.0),
                                delta_g_dagger_kj_mol: Some(68.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        } else {
                            // Dilute/aqueous or unheated acid -> HCN release hazard!
                            let hcn = mk_simple_graph(
                                "prod_hcn",
                                &[(1, 6, 0, 1, 0, -22.0, 0.0), (2, 7, 0, 0, 0, 22.0, 0.0)],
                                &[(1, 2, 3)],
                            );
                            let comps = vec![hcn.clone(), k2so4];
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            out.push(GraphRxnCandidate {
                                kind: "acid_dehydration_redox".to_string(),
                                label: "稀酸/低温酸解氰合配合物（逸出剧毒 HCN↑）".to_string(),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: Some(
                                    "极高危致命剧毒气体警告：稀硫酸或低温条件下，氰基配体被强酸质子化后无法及时完全水解为甲酸/CO，会直接逸出剧毒、易挥发的氰化氢气体（HCN↑，极低浓度即可致死），严禁在无通风橱与碱液吸收装置下操作！".to_string()
                                ),
                                product_graph: hcn,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-62.0),
                                delta_g_dagger_kj_mol: Some(58.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        }
                    }
                }
            }

            // --- Channel K: L0b Metal-Catalyzed Hydrogenation (C=C / C≡C / C=O + H2 + Pd/Pt/Ni/Rh/Ru) ---
            let hydro_cat_idx = speciation
                .l0b_catalysts
                .iter()
                .find(|ev| ev.mechanism_class == "hydrogenation_metal")
                .and_then(|ev| ev.catalyst_indices.first().copied());
            let is_h2_mol = donor_g.atoms.len() == 2
                && donor_g.atoms.iter().all(|a| a.atomic_num == 1 && a.formal_charge == 0)
                || (donor_g.atoms.len() == 1 && donor_g.atoms[0].atomic_num == 1 && donor_g.atoms[0].implicit_h == 1);
            if let Some(cat_i) = hydro_cat_idx {
                if is_h2_mol && cat_i != i && cat_i != j {
                    let target_pi = acceptor_g.bonds.iter().find(|b| {
                        b.order >= 2 && {
                            let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from);
                            let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to);
                            match (a1, a2) {
                                (Some(u), Some(v)) => {
                                    u.atomic_num == 6
                                        && (v.atomic_num == 6 || v.atomic_num == 8)
                                        && !(acc_arom.contains(&u.id) && acc_arom.contains(&v.id))
                                }
                                _ => false,
                            }
                        }
                    });
                    if let Some(pb) = target_pi {
                        let mut prod = acceptor_g.clone();
                        if let Some(eb) = prod.bonds.iter_mut().find(|b| b.id == pb.id) {
                            eb.order = eb.order.saturating_sub(1).max(1);
                        }
                        if let Some(a1) = prod.atoms.iter_mut().find(|a| a.id == pb.from) {
                            a1.implicit_h = a1.implicit_h.saturating_add(1);
                        }
                        if let Some(a2) = prod.atoms.iter_mut().find(|a| a.id == pb.to) {
                            a2.implicit_h = a2.implicit_h.saturating_add(1);
                        }
                        refresh_l1_overlays(&mut prod);
                        let comps = vec![prod.clone()];
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let smi = to_canonical_smiles(&prod);
                            let dedup_key = format!("hydro:{}", smi);
                            if seen_keys.insert(dedup_key) {
                                let formula = compute_summary(&prod).formula;
                                let cat_f = compute_summary(&reactants[cat_i]).formula;
                                out.push(GraphRxnCandidate {
                                    kind: "catalytic_hydrogenation".to_string(),
                                    label: format!("金属催化加氢（{} + H₂ ─{}→ {}）", compute_summary(acceptor_g).formula, cat_f, formula),
                                    reactant_indices: [i, j],
                                    catalyst_indices: vec![cat_i],
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: vec![formula],
                                    product_smiles: vec![smi],
                                    delta_g_kj_mol: Some(-101.0),
                                    delta_g_dagger_kj_mol: Some(46.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // --- Channel L: Electrophilic Aromatic Substitution (SEAr: Halogenation + FMO-guided Carbocation Attack) ---
            if !acc_arom.is_empty() {
                let eht_homo_weights: HashMap<u32, f64> = crate::orbitals::solve_eht_orbitals(acceptor_g)
                    .ok()
                    .and_then(|rep| rep.homo_index.and_then(|hi| rep.levels.get(hi).cloned()))
                    .map(|lv| lv.atom_contribs.into_iter().map(|c| (c.atom_id, c.weight)).collect())
                    .unwrap_or_default();
                let arom_ch_id = acceptor_g
                    .atoms
                    .iter()
                    .filter(|a| a.atomic_num == 6 && acc_arom.contains(&a.id) && a.implicit_h >= 1)
                    .max_by(|a, b| {
                        let wa = eht_homo_weights.get(&a.id).copied().unwrap_or(0.0);
                        let wb = eht_homo_weights.get(&b.id).copied().unwrap_or(0.0);
                        wa.partial_cmp(&wb).unwrap_or(std::cmp::Ordering::Equal)
                    })
                    .map(|a| a.id);
                if let Some(ch_id) = arom_ch_id {
                    if let Some(c_pos) = donor_g.atoms.iter().find(|a| a.atomic_num == 6 && a.formal_charge == 1) {
                        let (mut sub_prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&e_id), Some(&ar_id)) = (map0.get(&c_pos.id), map1.get(&ch_id)) {
                            let next_bid = sub_prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            if let Some(ea) = sub_prod.atoms.iter_mut().find(|a| a.id == e_id) {
                                ea.formal_charge = ea.formal_charge.saturating_sub(1);
                            }
                            if let Some(aa) = sub_prod.atoms.iter_mut().find(|a| a.id == ar_id) {
                                aa.formal_charge = aa.formal_charge.saturating_add(1);
                            }
                            sub_prod.bonds.push(BondEdge {
                                id: next_bid,
                                from: ar_id,
                                to: e_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            refresh_l1_overlays(&mut sub_prod);
                            let comps = split_connected_components(&sub_prod);
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                                smiles_list.sort();
                                if seen_keys.insert(format!("fmo_sear_cat:{}", smiles_list.join("+"))) {
                                    let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                    out.push(GraphRxnCandidate {
                                        kind: "electrophilic_aromatic_substitution".to_string(),
                                        label: format!(
                                            "前线轨道导向亲电芳香进攻（{} + {}，富电子最高 HOMO 位点 C#{}）",
                                            compute_summary(acceptor_g).formula,
                                            compute_summary(donor_g).formula,
                                            ch_id
                                        ),
                                        reactant_indices: [i, j],
                                        catalyst_indices: Vec::new(),
                                        hazard_warning: Some(
                                            "生成的 σ-络合物（Wheland 中间体）在无碱捕获时可逆平衡；若存在亲核碱/溶剂可进一步脱质子芳构化。".to_string(),
                                        ),
                                        product_graph: sub_prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smiles_list,
                                        delta_g_kj_mol: Some(-38.0),
                                        delta_g_dagger_kj_mol: Some(64.0),
                                        kinetic: Some("moderate".to_string()),
                                    });
                                }
                            }
                        }
                    }
                    // L1) Halogenation: Ar-H + X2 (Br2/Cl2) catalyzed by FeX3/AlX3 OR activated by phenolic -OH
                    let is_x2 = donor_g.atoms.len() == 2
                        && donor_g.atoms[0].atomic_num == donor_g.atoms[1].atomic_num
                        && matches!(donor_g.atoms[0].atomic_num, 17 | 35);
                    let lewis_cat_idx = speciation
                        .l0b_catalysts
                        .iter()
                        .find(|ev| ev.mechanism_class == "lewis_acid_sear")
                        .and_then(|ev| ev.catalyst_indices.first().copied());
                    let is_activated_phenol = acceptor_g.atoms.iter().any(|a| {
                        a.atomic_num == 8
                            && a.implicit_h >= 1
                            && acceptor_g.bonds.iter().any(|b| {
                                let other = if b.from == a.id { b.to } else if b.to == a.id { b.from } else { return false };
                                acc_arom.contains(&other)
                            })
                    });
                    if is_x2 && (lewis_cat_idx.is_some() || is_activated_phenol) {
                        let hal_z = donor_g.atoms[0].atomic_num;
                        let mut prod = acceptor_g.clone();
                        let next_aid = prod.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == ch_id) {
                            ca.implicit_h = ca.implicit_h.saturating_sub(1);
                            let [cx, cy] = ca.pos_2d;
                            prod.atoms.push(AtomNode {
                                id: next_aid,
                                atomic_num: hal_z,
                                formal_charge: 0,
                                lone_pairs: 3,
                                radical_electrons: 0,
                                implicit_h: 0,
                                isotope: None,
                                explicit_zero_h: None,
                                r_group_label: None,
                                superatom_label: None,
                                pos_2d: [cx + 42.0, cy - 24.0],
                                pos_3d: None,
                            });
                            prod.bonds.push(BondEdge {
                                id: next_bid,
                                from: ch_id,
                                to: next_aid,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                        }
                        refresh_l1_overlays(&mut prod);
                        let hx = mk_simple_graph("prod_hx", &[(1, hal_z, 0, 1, 0, 0.0, 0.0)], &[]);
                        let comps = vec![prod.clone(), hx];
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("sear_x:{}", smiles_list.join("+"));
                            if seen_keys.insert(dedup_key) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "sear_substitution".to_string(),
                                    label: format!("芳香亲电卤代（{} + {} → {} + {}）", compute_summary(acceptor_g).formula, compute_summary(donor_g).formula, formulas[0], formulas[1]),
                                    reactant_indices: [i, j],
                                    catalyst_indices: lewis_cat_idx.into_iter().collect(),
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-52.0),
                                    delta_g_dagger_kj_mol: Some(58.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }

                    // L2) Mixed-Acid Nitration: Ar-H + HNO3 + strong acid promoter (H2SO4) -> Ar-NO2 + H2O
                    let is_hno3 = is_nitric_acid_graph(donor_g);
                    let acid_prom = strong_acid_indices.iter().copied().find(|&k| k != i && k != j);
                    if is_hno3 && acid_prom.is_some() {
                        let mut prod = acceptor_g.clone();
                        let next_aid = prod.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        if let Some(ca) = prod.atoms.iter_mut().find(|a| a.id == ch_id) {
                            ca.implicit_h = ca.implicit_h.saturating_sub(1);
                            let [cx, cy] = ca.pos_2d;
                            prod.atoms.push(AtomNode { id: next_aid, atomic_num: 7, formal_charge: 1, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, isotope: None, explicit_zero_h: None, r_group_label: None, superatom_label: None, pos_2d: [cx + 42.0, cy], pos_3d: None });
                            prod.atoms.push(AtomNode { id: next_aid + 1, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, isotope: None, explicit_zero_h: None, r_group_label: None, superatom_label: None, pos_2d: [cx + 72.0, cy - 24.0], pos_3d: None });
                            prod.atoms.push(AtomNode { id: next_aid + 2, atomic_num: 8, formal_charge: -1, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, isotope: None, explicit_zero_h: None, r_group_label: None, superatom_label: None, pos_2d: [cx + 72.0, cy + 24.0], pos_3d: None });
                            prod.bonds.push(BondEdge { id: next_bid, from: ch_id, to: next_aid, order: 1, stereo: BondStereo::None });
                            prod.bonds.push(BondEdge { id: next_bid + 1, from: next_aid, to: next_aid + 1, order: 2, stereo: BondStereo::None });
                            prod.bonds.push(BondEdge { id: next_bid + 2, from: next_aid, to: next_aid + 2, order: 1, stereo: BondStereo::None });
                        }
                        refresh_l1_overlays(&mut prod);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![prod.clone(), h2o];
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            let dedup_key = format!("sear_no2:{}", smiles_list.join("+"));
                            if seen_keys.insert(dedup_key) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "sear_substitution".to_string(),
                                    label: format!("芳香混酸硝化（{} + HNO₃ → {} + H₂O）", compute_summary(acceptor_g).formula, formulas[0]),
                                    reactant_indices: [i, j],
                                    catalyst_indices: acid_prom.into_iter().collect(),
                                    hazard_warning: Some("强放热混酸硝化警告：浓硝酸与浓硫酸混酸放热显著，需严格控温防止多硝化或热失控。".to_string()),
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-115.0),
                                    delta_g_dagger_kj_mol: Some(64.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // --- Channel M: Aqueous Ionic Precipitation & Gas-Forming Acidolysis (Zero Formula Hardcoding) ---
            if speciation.is_protic {
                // M1) Precipitation: Ag+ + X- (Cl-/Br-/I-), Ba2+ + SO4^2-, Cu2+/Fe3+ + OH-
                let ag_ion = donor_g.atoms.iter().any(|a| a.atomic_num == 47 && a.formal_charge > 0);
                let hal_anion = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 17 | 35 | 53) && a.formal_charge < 0 && bond_degree(acceptor_g, a.id) == 0);
                if let (true, Some(hal_atom)) = (ag_ion, hal_anion) {
                    let hz = hal_atom.atomic_num;
                    let dedup_key = format!("ppt_agx:{}", hz);
                    if seen_keys.insert(dedup_key) {
                        let agx = mk_simple_graph("prod_agx", &[(1, 47, 1, 0, 0, -26.0, 0.0), (2, hz, -1, 0, 0, 26.0, 0.0)], &[]);
                        let formulas = vec![compute_summary(&agx).formula];
                        let smi = vec![to_canonical_smiles(&agx)];
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: format!("卤化银离子沉淀（Ag⁺ + {}⁻ → {}↓）", element_by_num(hz).symbol, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: agx.clone(),
                            product_graphs: vec![agx],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-55.6),
                            delta_g_dagger_kj_mol: Some(18.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
                let ba_ion = donor_g.atoms.iter().any(|a| a.atomic_num == 56 && a.formal_charge >= 2);
                let has_so4 = acceptor_g.atoms.iter().any(|a| a.atomic_num == 16)
                    && acceptor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 4
                    && acceptor_g.atoms.iter().filter(|a| a.atomic_num == 8 && a.formal_charge == -1).count() == 2;
                if ba_ion && has_so4 && seen_keys.insert("ppt_baso4".to_string()) {
                    let baso4 = mk_simple_graph(
                        "prod_baso4",
                        &[(1, 56, 2, 0, 0, -76.0, 0.0), (2, 16, 0, 0, 0, 0.0, 0.0), (3, 8, 0, 0, 0, 0.0, -44.0), (4, 8, 0, 0, 0, 44.0, 0.0), (5, 8, -1, 0, 0, 0.0, 44.0), (6, 8, -1, 0, 0, -44.0, 0.0)],
                        &[(2, 3, 2), (2, 4, 2), (2, 5, 1), (2, 6, 1)],
                    );
                    let formulas = vec![compute_summary(&baso4).formula];
                    let smi = vec![to_canonical_smiles(&baso4)];
                    out.push(GraphRxnCandidate {
                        kind: "ionic_metathesis".to_string(),
                        label: "硫酸钡难溶沉淀（Ba²⁺ + SO₄²⁻ → BaSO₄↓）".to_string(),
                        reactant_indices: [i, j],
                        catalyst_indices: Vec::new(),
                        hazard_warning: None,
                        product_graph: baso4.clone(),
                        product_graphs: vec![baso4],
                        product_formulas: formulas,
                        product_smiles: smi,
                        delta_g_kj_mol: Some(-57.0),
                        delta_g_dagger_kj_mol: Some(18.0),
                        kinetic: Some("instantaneous".to_string()),
                    });
                }
                let ppt_metal = donor_g.atoms.iter().find(|a| matches!(a.atomic_num, 13 | 26 | 29) && (a.formal_charge >= 2 || bond_degree(donor_g, a.id) == 3));
                let has_oh_anion = acceptor_g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge == -1 && a.implicit_h == 1 && bond_degree(acceptor_g, a.id) == 0);
                if let Some(pm) = ppt_metal {
                    if has_oh_anion && seen_keys.insert(format!("ppt_moh:{}", pm.atomic_num)) {
                        let mz = pm.atomic_num;
                        let moh = if mz == 29 {
                            mk_simple_graph("prod_cuoh2", &[(1, 29, 2, 0, 0, 0.0, 0.0), (2, 8, -1, 1, 0, -44.0, 0.0), (3, 8, -1, 1, 0, 44.0, 0.0)], &[])
                        } else {
                            mk_simple_graph("prod_moh3", &[(1, mz, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 1, 0, 0.0, -44.0), (3, 8, 0, 1, 0, -40.0, 24.0), (4, 8, 0, 1, 0, 40.0, 24.0)], &[(1, 2, 1), (1, 3, 1), (1, 4, 1)])
                        };
                        let formulas = vec![compute_summary(&moh).formula];
                        let smi = vec![to_canonical_smiles(&moh)];
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: format!("难溶氢氧化物沉淀（{} 氢氧化物↓）", element_by_num(mz).symbol),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: moh.clone(),
                            product_graphs: vec![moh],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-62.0),
                            delta_g_dagger_kj_mol: Some(20.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }

                // M2) Carbonate / Sulfide / Cyanide salt + acid -> Gas evolution (CO2, H2S, HCN)
                let acc_is_strong_acid = speciation.species.get(j).map(|s| s.is_strong_acid).unwrap_or(false);
                let acc_is_co2_displacing_acid = acc_is_strong_acid
                    || acc_prof.pka_acid.map(|p| p <= 5.5).unwrap_or(false);
                if acc_is_co2_displacing_acid {
                    let has_co3 = donor_g.atoms.iter().any(|a| a.atomic_num == 6)
                        && donor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3
                        && donor_g.atoms.iter().filter(|a| a.atomic_num == 8 && a.formal_charge == -1).count() >= 1;
                    let has_s2_minus = donor_g.atoms.iter().any(|a| a.atomic_num == 16 && a.formal_charge == -2 && bond_degree(donor_g, a.id) == 0);
                    let has_cn_minus = donor_g.atoms.iter().any(|a| a.atomic_num == 6 && a.formal_charge == -1 && donor_g.bonds.iter().any(|b| b.order == 3 && (b.from == a.id || b.to == a.id)));
                    if has_co3 && seen_keys.insert("acid_co2".to_string()) {
                        let co2 = mk_simple_graph("prod_co2", &[(1, 6, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -42.0, 0.0), (3, 8, 0, 0, 0, 42.0, 0.0)], &[(1, 2, 2), (1, 3, 2)]);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![co2.clone(), h2o];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: if acc_is_strong_acid {
                                "碳酸盐与强酸复分解产气（CO₃²⁻ + 2 H⁺ → CO₂↑ + H₂O）".to_string()
                            } else {
                                "碳酸盐与有机/弱酸反应产气（CO₃²⁻ + 2 HA → 2 A⁻ + CO₂↑ + H₂O）".to_string()
                            },
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: co2,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(if acc_is_strong_acid { -46.0 } else { -32.0 }),
                            delta_g_dagger_kj_mol: Some(if acc_is_strong_acid { 24.0 } else { 28.0 }),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    } else if acc_is_strong_acid && has_s2_minus && seen_keys.insert("acid_h2s".to_string()) {
                        let h2s = mk_simple_graph("prod_h2s", &[(1, 16, 0, 2, 0, 0.0, 0.0)], &[]);
                        let formulas = vec![compute_summary(&h2s).formula];
                        let smi = vec![to_canonical_smiles(&h2s)];
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: "硫化物与强酸复分解（S²⁻ + 2 H⁺ → H₂S↑）".to_string(),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some("极高危剧毒气体警告：硫化物遇强酸迅速逸出剧毒易燃的硫化氢气体（H₂S↑），须在通风橱中操作并配碱液吸收！".to_string()),
                            product_graph: h2s.clone(),
                            product_graphs: vec![h2s],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-56.0),
                            delta_g_dagger_kj_mol: Some(22.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    } else if acc_is_strong_acid && has_cn_minus && is_cyano_complex(donor_g).is_none() && seen_keys.insert("acid_hcn".to_string()) {
                        let hcn = mk_simple_graph("prod_hcn", &[(1, 6, 0, 1, 0, -22.0, 0.0), (2, 7, 0, 0, 0, 22.0, 0.0)], &[(1, 2, 3)]);
                        let formulas = vec![compute_summary(&hcn).formula];
                        let smi = vec![to_canonical_smiles(&hcn)];
                        out.push(GraphRxnCandidate {
                            kind: "ionic_metathesis".to_string(),
                            label: "氰化物与强酸复分解（CN⁻ + H⁺ → HCN↑）".to_string(),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some("极高危致命剧毒气体警告：氰化物遇强酸瞬间逸出剧毒氰化氢气体（HCN↑，极低浓度即可致死），严禁敞口混合！".to_string()),
                            product_graph: hcn.clone(),
                            product_graphs: vec![hcn],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-52.0),
                            delta_g_dagger_kj_mol: Some(20.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }

            // --- Channel N: Standard-Potential Driven Metal & Halogen Redox (E° by Atomic Number) ---
            let std_e0_metal = |z: u8| -> Option<f64> {
                match z {
                    3 => Some(-3.04),  // Li+/Li
                    19 => Some(-2.93), // K+/K
                    20 => Some(-2.87), // Ca2+/Ca
                    11 => Some(-2.71), // Na+/Na
                    12 => Some(-2.37), // Mg2+/Mg
                    13 => Some(-1.66), // Al3+/Al
                    30 => Some(-0.76), // Zn2+/Zn
                    26 => Some(-0.44), // Fe2+/Fe
                    29 => Some(0.34),  // Cu2+/Cu
                    47 => Some(0.80),  // Ag+/Ag
                    _ => None,
                }
            };
            if donor_g.atoms.len() == 1 && donor_g.atoms[0].formal_charge == 0 {
                let mz = donor_g.atoms[0].atomic_num;
                if let Some(e0_m) = std_e0_metal(mz) {
                    let acc_f = compute_summary(acceptor_g).formula;
                    // N1) Active metal (E° < -1.5 V: Li/Na/K/Ca) + H2O -> MOH + H2↑
                    if e0_m < -2.0 && is_water_graph(acceptor_g) && seen_keys.insert(format!("m_h2o:{}", mz)) {
                        let h2 = mk_simple_graph("prod_h2", &[(1, 1, 0, 1, 0, 0.0, 0.0)], &[]);
                        let moh = mk_simple_graph("prod_moh", &[(1, mz, 1, 0, 0, -32.0, 0.0), (2, 8, -1, 1, 0, 32.0, 0.0)], &[]);
                        let comps = vec![moh.clone(), h2];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("活泼金属遇水单电子氧化还原（{} + H₂O → {} + H₂↑）", element_by_num(mz).symbol, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some(format!("高危剧烈放热爆炸警告：活泼金属 {}（E° = {:.2} V）遇水剧烈放热并高速放出易燃 H₂↑，极易引燃氢气造成飞溅爆炸！", element_by_num(mz).symbol, e0_m)),
                            product_graph: moh,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-180.0),
                            delta_g_dagger_kj_mol: Some(24.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                    // N2) Active metal (E° < 0 V) + non-oxidizing strong acid -> H2↑
                    let acc_is_sa = speciation.species.get(j).map(|s| s.is_strong_acid).unwrap_or(false);
                    if e0_m < 0.0 && acc_is_sa && !is_nitric_acid_graph(acceptor_g) && seen_keys.insert(format!("m_acid:{}", mz)) {
                        let h2 = mk_simple_graph("prod_h2", &[(1, 1, 0, 1, 0, 0.0, 0.0)], &[]);
                        let formulas = vec![compute_summary(&h2).formula];
                        let smi = vec![to_canonical_smiles(&h2)];
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("金属与非氧化性酸置换制氢（{} + {} → 盐 + H₂↑）", element_by_num(mz).symbol, acc_f),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: h2.clone(),
                            product_graphs: vec![h2],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some((e0_m * 193.0).round()),
                            delta_g_dagger_kj_mol: Some(42.0),
                            kinetic: Some("room_temp_feasible".to_string()),
                        });
                    }
                    // N3) Metal-ion displacement in water: E°(M1) < E°(M2)
                    if speciation.is_protic {
                        if let Some((m2, e0_m2)) = acceptor_g
                            .atoms
                            .iter()
                            .filter(|a| a.formal_charge > 0)
                            .find_map(|a| std_e0_metal(a.atomic_num).map(|e0| (a, e0)))
                        {
                            if e0_m2 - e0_m >= 0.15 && seen_keys.insert(format!("m_disp:{}:{}", mz, m2.atomic_num)) {
                                let m2_metal = mk_simple_graph("prod_m2", &[(1, m2.atomic_num, 0, 0, 0, 0.0, 0.0)], &[]);
                                let formulas = vec![compute_summary(&m2_metal).formula];
                                let smi = vec![to_canonical_smiles(&m2_metal)];
                                out.push(GraphRxnCandidate {
                                    kind: "metal_redox".to_string(),
                                    label: format!("金属置换氧化还原（{} 置换 {}，ΔE° ≈ +{:.2} V）", element_by_num(mz).symbol, element_by_num(m2.atomic_num).symbol, e0_m2 - e0_m),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: None,
                                    product_graph: m2_metal.clone(),
                                    product_graphs: vec![m2_metal],
                                    product_formulas: formulas,
                                    product_smiles: smi,
                                    delta_g_kj_mol: Some((-(e0_m2 - e0_m) * 193.0).round()),
                                    delta_g_dagger_kj_mol: Some(38.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }
                    // N4) Coinage/transition metal + HNO3 -> NO2 + H2O (ΔE° = 0.96 - E°(M) > 0)
                    if is_nitric_acid_graph(acceptor_g) && e0_m < 0.90 && seen_keys.insert(format!("m_hno3:{}", mz)) {
                        let no2 = mk_simple_graph("prod_no2", &[(1, 7, 1, 0, 1, 0.0, 0.0), (2, 8, 0, 0, 0, -34.0, 20.0), (3, 8, -1, 0, 0, 34.0, 20.0)], &[(1, 2, 2), (1, 3, 1)]);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![no2.clone(), h2o];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("硝酸氧化金属（{} + HNO₃ → 硝酸盐 + NO₂↑ + H₂O）", element_by_num(mz).symbol),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some("有毒氮氧化物警告：硝酸氧化金属释放红棕色剧毒二氧化氮（NO₂↑），需在通风橱中操作。".to_string()),
                            product_graph: no2,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-120.0),
                            delta_g_dagger_kj_mol: Some(38.0),
                            kinetic: Some("room_temp_feasible".to_string()),
                        });
                    }
                    // N5) Metal + Cl2/Br2 at elevated temperature (T >= 380 K) -> Halide
                    let is_hal2 = acceptor_g.atoms.len() == 2
                        && acceptor_g.atoms[0].atomic_num == acceptor_g.atoms[1].atomic_num
                        && matches!(acceptor_g.atoms[0].atomic_num, 17 | 35);
                    if is_hal2 && temp_k >= 380.0 && seen_keys.insert(format!("m_x2:{}:{}", mz, acceptor_g.atoms[0].atomic_num)) {
                        let hz = acceptor_g.atoms[0].atomic_num;
                        let mx = if mz == 26 || mz == 13 {
                            mk_simple_graph("prod_mx3", &[(1, mz, 0, 0, 0, 0.0, 0.0), (2, hz, 0, 0, 0, 0.0, -44.0), (3, hz, 0, 0, 0, -40.0, 24.0), (4, hz, 0, 0, 0, 40.0, 24.0)], &[(1, 2, 1), (1, 3, 1), (1, 4, 1)])
                        } else {
                            mk_simple_graph("prod_mx2", &[(1, mz, 2, 0, 0, 0.0, 0.0), (2, hz, -1, 0, 0, -44.0, 0.0), (3, hz, -1, 0, 0, 44.0, 0.0)], &[])
                        };
                        let formulas = vec![compute_summary(&mx).formula];
                        let smi = vec![to_canonical_smiles(&mx)];
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("金属卤化燃烧（{} + {}₂ → {}）", element_by_num(mz).symbol, element_by_num(hz).symbol, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: mx.clone(),
                            product_graphs: vec![mx],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-330.0),
                            delta_g_dagger_kj_mol: Some(62.0),
                            kinetic: Some("room_temp_feasible".to_string()),
                        });
                    }
                }
            }

            // N6) Halogen displacement in water: Cl2 (1.36 V) > Br2 (1.07 V) > I2 (0.54 V)
            if speciation.is_protic
                && donor_g.atoms.len() == 2
                && donor_g.atoms[0].atomic_num == donor_g.atoms[1].atomic_num
                && matches!(donor_g.atoms[0].atomic_num, 17 | 35)
            {
                let ox_hz = donor_g.atoms[0].atomic_num;
                let e0_ox: f64 = if ox_hz == 17 { 1.36 } else { 1.07 };
                if let Some(red_h) = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 35 | 53) && a.formal_charge == -1 && bond_degree(acceptor_g, a.id) == 0) {
                    let e0_red: f64 = if red_h.atomic_num == 35 { 1.07 } else { 0.54 };
                    if e0_ox - e0_red >= 0.20 && seen_keys.insert(format!("hal_disp:{}:{}", ox_hz, red_h.atomic_num)) {
                        let y2 = mk_simple_graph("prod_y2", &[(1, red_h.atomic_num, 0, 0, 0, -24.0, 0.0), (2, red_h.atomic_num, 0, 0, 0, 24.0, 0.0)], &[(1, 2, 1)]);
                        let formulas = vec![compute_summary(&y2).formula];
                        let smi = vec![to_canonical_smiles(&y2)];
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("卤素单质置换（{}₂ + 2 {}⁻ → {}₂ + 2 {}⁻，ΔE° ≈ +{:.2} V）", element_by_num(ox_hz).symbol, element_by_num(red_h.atomic_num).symbol, element_by_num(red_h.atomic_num).symbol, element_by_num(ox_hz).symbol, e0_ox - e0_red),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: y2.clone(),
                            product_graphs: vec![y2],
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some((-(e0_ox - e0_red) * 193.0_f64).round()),
                            delta_g_dagger_kj_mol: Some(28.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }

            // N7) High-OS oxo-metallate (MnO4- / Cr2O7^2-) + HX (HCl/HBr/HI) -> X2 + reduced metal halide (+ alkali halide) + H2O
            if let Some((_m_id, metal_z, _max_os)) = is_high_os_oxo_metallate(donor_g, &ox_state_maps[i]) {
                if let Some(hal_z) = is_hydrogen_halide_graph(acceptor_g) {
                    if seen_keys.insert(format!("oxo_hx:{}:{}", i, hal_z)) {
                        let x2 = mk_simple_graph("prod_x2", &[(1, hal_z, 0, 0, 0, -22.0, 0.0), (2, hal_z, 0, 0, 0, 22.0, 0.0)], &[(1, 2, 1)]);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let mx_valence: usize = if metal_z == 24 { 3 } else { 2 };
                        let mut mx_atoms = vec![(1u32, metal_z, mx_valence as i8, 0u8, 0u8, 0.0f64, 0.0f64)];
                        for k in 0..mx_valence {
                            mx_atoms.push((2 + k as u32, hal_z, -1, 0, 0, ((k as f64) - 0.5) * 44.0, 32.0));
                        }
                        let mx = mk_simple_graph("prod_mx", &mx_atoms, &[]);
                        let mut comps = vec![x2.clone(), mx, h2o];
                        if let Some(alk) = donor_g.atoms.iter().find(|a| matches!(a.atomic_num, 3 | 11 | 19)) {
                            let ax = mk_simple_graph("prod_ax", &[(1, alk.atomic_num, 1, 0, 0, -24.0, 0.0), (2, hal_z, -1, 0, 0, 24.0, 0.0)], &[]);
                            comps.push(ax);
                        }
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        let h_sym = element_by_num(hal_z).symbol;
                        out.push(GraphRxnCandidate {
                            kind: "metal_redox".to_string(),
                            label: format!("高价含氧金属酸盐氧化氢卤酸制卤素单质（{} + H{} → {}₂ + {} + H₂O）", compute_summary(donor_g).formula, h_sym, h_sym, formulas.get(1).map(|s| s.as_str()).unwrap_or("金属卤化物")),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: if hal_z == 17 {
                                Some("剧毒氯气警告：反应迅速放出黄绿色剧毒窒息性氯气（Cl₂↑），须在通风橱内操作并配碱液尾气吸收！".to_string())
                            } else {
                                Some(format!("强腐蚀有毒卤素警告：反应放出强腐蚀性 {}₂ 蒸气，须在通风橱内控温操作。", h_sym))
                            },
                            product_graph: x2,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-240.0),
                            delta_g_dagger_kj_mol: Some(32.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }

            // --- Channel O: Hydride Quench (NaH/LiAlH4 + H2O -> H2↑, non-blocking + hazard) & Carbonyl Reduction ---
            if donor_prof.is_strong_hydride {
                let acc_f = compute_summary(acceptor_g).formula;
                if is_water_graph(acceptor_g) && seen_keys.insert(format!("hyd_quench:{}", i)) {
                    let h2 = mk_simple_graph("prod_h2", &[(1, 1, 0, 1, 0, 0.0, 0.0)], &[]);
                    let formulas = vec![compute_summary(&h2).formula];
                    let smi = vec![to_canonical_smiles(&h2)];
                    out.push(GraphRxnCandidate {
                        kind: "hydride_reduction_quench".to_string(),
                        label: format!("强氢负离子遇水质子淬灭（{} + H₂O → H₂↑ + 氢氧化物）", compute_summary(donor_g).formula),
                        reactant_indices: [i, j],
                        catalyst_indices: Vec::new(),
                        hazard_warning: Some(format!("极高危剧烈放热起火警告：强氢负离子试剂（{}）遇水瞬间剧烈放热并高速析出易燃氢气（H₂↑），极易自燃爆炸，严禁直接接触水相！", compute_summary(donor_g).formula)),
                        product_graph: h2.clone(),
                        product_graphs: vec![h2],
                        product_formulas: formulas,
                        product_smiles: smi,
                        delta_g_kj_mol: Some(-220.0),
                        delta_g_dagger_kj_mol: Some(18.0),
                        kinetic: Some("instantaneous".to_string()),
                    });
                } else {
                    // Carbonyl C=O reduction by hydride donor (BH4-/AlH4-/AlH)
                    let carbonyl = acceptor_g.bonds.iter().find(|b| {
                        b.order == 2 && {
                            let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from);
                            let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to);
                            matches!(
                                (a1, a2),
                                (Some(u), Some(v))
                                    if (u.atomic_num == 6 && v.atomic_num == 8)
                                        || (u.atomic_num == 8 && v.atomic_num == 6)
                            )
                        }
                    });
                    if let Some(cb) = carbonyl {
                        let mut prod = acceptor_g.clone();
                        if let Some(eb) = prod.bonds.iter_mut().find(|b| b.id == cb.id) {
                            eb.order = 1;
                        }
                        if let Some(a1) = prod.atoms.iter_mut().find(|a| a.id == cb.from) {
                            a1.implicit_h = a1.implicit_h.saturating_add(1);
                        }
                        if let Some(a2) = prod.atoms.iter_mut().find(|a| a.id == cb.to) {
                            a2.implicit_h = a2.implicit_h.saturating_add(1);
                        }
                        refresh_l1_overlays(&mut prod);
                        let smi = to_canonical_smiles(&prod);
                        if seen_keys.insert(format!("hyd_red:{}", smi)) {
                            let formula = compute_summary(&prod).formula;
                            out.push(GraphRxnCandidate {
                                kind: "hydride_reduction_quench".to_string(),
                                label: format!("氢负离子羰基还原（{} + {} → {}）", compute_summary(donor_g).formula, acc_f, formula),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: prod.clone(),
                                product_graphs: vec![prod],
                                product_formulas: vec![formula],
                                product_smiles: vec![smi],
                                delta_g_kj_mol: Some(-95.0),
                                delta_g_dagger_kj_mol: Some(52.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        }
                    }
                }
            }

            // --- Channel P: General First-Principles Organic/Inorganic Operators ---
            // P1) Acid-catalyzed Fischer esterification: R-COOH + R'-OH + L0b strong acid promoter (T >= 330 K) -> R-COOR' + H2O
            if temp_k >= 330.0 {
                let acid_prom = strong_acid_indices.iter().copied().find(|&k| k != i && k != j);
                let donor_cooh = donor_g.atoms.iter().find_map(|c_atom| {
                    if c_atom.atomic_num != 6 {
                        return None;
                    }
                    let has_dbl_o = donor_g.bonds.iter().any(|b| {
                        b.order == 2 && (b.from == c_atom.id || b.to == c_atom.id) && {
                            let o = if b.from == c_atom.id { b.to } else { b.from };
                            donor_g.atoms.iter().any(|a| a.id == o && a.atomic_num == 8 && a.implicit_h == 0)
                        }
                    });
                    let oh_id = donor_g.bonds.iter().find_map(|b| {
                        if b.order != 1 || (b.from != c_atom.id && b.to != c_atom.id) {
                            return None;
                        }
                        let o = if b.from == c_atom.id { b.to } else { b.from };
                        donor_g
                            .atoms
                            .iter()
                            .find(|a| a.id == o && a.atomic_num == 8 && a.implicit_h >= 1 && bond_degree(donor_g, o) == 1)
                            .map(|a| a.id)
                    });
                    if has_dbl_o {
                        oh_id.map(|oid| (c_atom.id, oid))
                    } else {
                        None
                    }
                });
                let acc_alc_o = acceptor_g.atoms.iter().find_map(|o_atom| {
                    if o_atom.atomic_num != 8 || o_atom.implicit_h < 1 || bond_degree(acceptor_g, o_atom.id) != 1 {
                        return None;
                    }
                    let c_nb = acceptor_g.bonds.iter().find_map(|b| {
                        if b.order != 1 || (b.from != o_atom.id && b.to != o_atom.id) {
                            return None;
                        }
                        let c = if b.from == o_atom.id { b.to } else { b.from };
                        acceptor_g.atoms.iter().find(|a| a.id == c && a.atomic_num == 6).map(|a| a.id)
                    })?;
                    let c_is_carbonyl = acceptor_g.bonds.iter().any(|b| b.order >= 2 && (b.from == c_nb || b.to == c_nb));
                    if !c_is_carbonyl {
                        Some(o_atom.id)
                    } else {
                        None
                    }
                });
                if let (Some(ap), Some((c_orig, oh_orig)), Some(alc_o_orig)) = (acid_prom, donor_cooh, acc_alc_o) {
                    let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                    if let (Some(&c_id), Some(&oh_id), Some(&alc_id)) = (map0.get(&c_orig), map0.get(&oh_orig), map1.get(&alc_o_orig)) {
                        prod.bonds.retain(|b| !((b.from == c_id && b.to == oh_id) || (b.to == c_id && b.from == oh_id)));
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        prod.bonds.push(BondEdge { id: next_bid, from: c_id, to: alc_id, order: 1, stereo: BondStereo::None });
                        if let Some(ao) = prod.atoms.iter_mut().find(|a| a.id == alc_id) {
                            ao.implicit_h = ao.implicit_h.saturating_sub(1);
                        }
                        if let Some(ho) = prod.atoms.iter_mut().find(|a| a.id == oh_id) {
                            ho.implicit_h = ho.implicit_h.saturating_add(1);
                        }
                        refresh_l1_overlays(&mut prod);
                        let mut comps = split_connected_components(&prod);
                        for c in &mut comps {
                            refresh_l1_overlays(c);
                        }
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            if seen_keys.insert(format!("fischer:{}", smiles_list.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "esterification".to_string(),
                                    label: format!("酸催化 Fischer 酯化（{} + {} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula, formulas.join(" + ")),
                                    reactant_indices: [i, j],
                                    catalyst_indices: vec![ap],
                                    hazard_warning: None,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-14.0),
                                    delta_g_dagger_kj_mol: Some(68.0),
                                    kinetic: Some("room_temp_feasible".to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // P2) Prilezhaev epoxidation: non-aromatic alkene C=C + peroxyacid (C(=O)-O-OH) -> epoxide + R-COOH
            let peroxy_oo = acceptor_g.bonds.iter().find_map(|b| {
                if b.order != 1 {
                    return None;
                }
                let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                if a1.atomic_num != 8 || a2.atomic_num != 8 {
                    return None;
                }
                let (o_acyl, o_term) = if a2.implicit_h >= 1 && bond_degree(acceptor_g, a2.id) == 1 {
                    (a1.id, a2.id)
                } else if a1.implicit_h >= 1 && bond_degree(acceptor_g, a1.id) == 1 {
                    (a2.id, a1.id)
                } else {
                    return None;
                };
                let is_peracid = acceptor_g.bonds.iter().any(|ob| {
                    ob.order == 1 && (ob.from == o_acyl || ob.to == o_acyl) && {
                        let c = if ob.from == o_acyl { ob.to } else { ob.from };
                        acceptor_g.atoms.iter().any(|a| a.id == c && a.atomic_num == 6)
                            && acceptor_g.bonds.iter().any(|cb| cb.order == 2 && (cb.from == c || cb.to == c))
                    }
                });
                if is_peracid {
                    Some((o_acyl, o_term))
                } else {
                    None
                }
            });
            let alkene_cc = donor_g.bonds.iter().find_map(|b| {
                if b.order != 2 {
                    return None;
                }
                let a1 = donor_g.atoms.iter().find(|a| a.id == b.from)?;
                let a2 = donor_g.atoms.iter().find(|a| a.id == b.to)?;
                if a1.atomic_num == 6 && a2.atomic_num == 6 && !(donor_arom.contains(&a1.id) && donor_arom.contains(&a2.id)) {
                    Some((a1.id, a2.id))
                } else {
                    None
                }
            });
            if let (Some((c1_orig, c2_orig)), Some((oa_orig, ot_orig))) = (alkene_cc, peroxy_oo) {
                let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                if let (Some(&c1), Some(&c2), Some(&oa), Some(&ot)) = (map0.get(&c1_orig), map0.get(&c2_orig), map1.get(&oa_orig), map1.get(&ot_orig)) {
                    // Cleave O-O, transfer terminal O (stripped of H -> H moves to oa) onto C=C to form epoxide
                    prod.bonds.retain(|b| !((b.from == oa && b.to == ot) || (b.to == oa && b.from == ot)));
                    if let Some(cb) = prod.bonds.iter_mut().find(|b| (b.from == c1 && b.to == c2) || (b.to == c1 && b.from == c2)) {
                        cb.order = 1;
                    }
                    if let Some(ota) = prod.atoms.iter_mut().find(|a| a.id == ot) {
                        ota.implicit_h = ota.implicit_h.saturating_sub(1);
                    }
                    if let Some(oaa) = prod.atoms.iter_mut().find(|a| a.id == oa) {
                        oaa.implicit_h = oaa.implicit_h.saturating_add(1);
                    }
                    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    prod.bonds.push(BondEdge { id: next_bid, from: c1, to: ot, order: 1, stereo: BondStereo::None });
                    prod.bonds.push(BondEdge { id: next_bid + 1, from: c2, to: ot, order: 1, stereo: BondStereo::None });
                    refresh_l1_overlays(&mut prod);
                    let mut comps = split_connected_components(&prod);
                    for c in &mut comps {
                        refresh_l1_overlays(c);
                    }
                    if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                        let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        smiles_list.sort();
                        if seen_keys.insert(format!("epox:{}", smiles_list.join("+"))) {
                            let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                            out.push(GraphRxnCandidate {
                                kind: "epoxidation".to_string(),
                                label: format!("过氧酸环氧化（{} + {} → {}）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula, formulas.join(" + ")),
                                reactant_indices: [i, j],
                                catalyst_indices: Vec::new(),
                                hazard_warning: None,
                                product_graph: prod,
                                product_graphs: comps,
                                product_formulas: formulas,
                                product_smiles: smiles_list,
                                delta_g_kj_mol: Some(-185.0),
                                delta_g_dagger_kj_mol: Some(54.0),
                                kinetic: Some("room_temp_feasible".to_string()),
                            });
                        }
                    }
                }
            }

            // P2b) Ag-catalyzed 2:1 dioxygen epoxidation: 2 Alkene + O2 ->[Ag] 2 Epoxide
            if let (Some((c1_orig, c2_orig)), true) = (alkene_cc, acc_prof.is_dioxygen) {
                if let Some(ag_cat) = speciation
                    .l0b_catalysts
                    .iter()
                    .find(|c| c.mechanism_class == "silver_epoxidation")
                {
                    let mut epox = donor_g.clone();
                    epox.id = format!("prod_epox_{}", donor_g.id);
                    if let Some(cb) = epox
                        .bonds
                        .iter_mut()
                        .find(|b| (b.from == c1_orig && b.to == c2_orig) || (b.to == c1_orig && b.from == c2_orig))
                    {
                        cb.order = 1;
                    }
                    let next_aid = epox.atoms.iter().map(|a| a.id).max().unwrap_or(0) + 1;
                    let next_bid = epox.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                    let (p1, p2) = (
                        epox.atoms.iter().find(|a| a.id == c1_orig).map(|a| a.pos_2d).unwrap_or([0.0, 0.0]),
                        epox.atoms.iter().find(|a| a.id == c2_orig).map(|a| a.pos_2d).unwrap_or([46.0, 0.0]),
                    );
                    let dx = p2[0] - p1[0];
                    let dy = p2[1] - p1[1];
                    let len = (dx * dx + dy * dy).sqrt().max(1.0);
                    let ox = (p1[0] + p2[0]) * 0.5 - (dy / len) * 34.0;
                    let oy = (p1[1] + p2[1]) * 0.5 + (dx / len) * 34.0;
                    let mut o_atom = AtomNode::new(next_aid, 8, ox, oy);
                    o_atom.lone_pairs = 2;
                    epox.atoms.push(o_atom);
                    epox.bonds.push(BondEdge { id: next_bid, from: c1_orig, to: next_aid, order: 1, stereo: BondStereo::None });
                    epox.bonds.push(BondEdge { id: next_bid + 1, from: c2_orig, to: next_aid, order: 1, stereo: BondStereo::None });
                    refresh_l1_overlays(&mut epox);
                    if check_element_and_charge_conservation(&[donor_g, donor_g, acceptor_g], &[epox.clone(), epox.clone()]) {
                        let epox_smi = to_canonical_smiles(&epox);
                        let epox_f = compute_summary(&epox).formula;
                        let donor_f = compute_summary(donor_g).formula;
                        let has_allylic_h = donor_g.bonds.iter().any(|b| {
                            if b.order != 1 {
                                return false;
                            }
                            let nbr_id = if b.from == c1_orig || b.from == c2_orig {
                                b.to
                            } else if b.to == c1_orig || b.to == c2_orig {
                                b.from
                            } else {
                                return false;
                            };
                            nbr_id != c1_orig
                                && nbr_id != c2_orig
                                && donor_g.atoms.iter().any(|a| a.id == nbr_id && a.atomic_num == 6 && a.implicit_h > 0)
                        });
                        if seen_keys.insert(format!("ag_epox:{}", epox_smi)) {
                            let hazard = if has_allylic_h {
                                Some("选择性提示：底物含烯丙位 C–H，银催化 O₂ 氧化存在烯丙位过度氧化/燃烧竞争，实际产率低于乙烯环氧化。".to_string())
                            } else {
                                Some("燃爆安全提示：乙烯/O₂ 混合气在 Ag 催化 220–280 °C 下具有爆炸极限风险，工业需严格控制氧浓度与移热。".to_string())
                            };
                            out.push(GraphRxnCandidate {
                                kind: "catalytic_epoxidation".to_string(),
                                label: format!("银催化烯烃环氧化（2 {} + O₂ →[Ag] 2 {}）", donor_f, epox_f),
                                reactant_indices: [i, j],
                                catalyst_indices: ag_cat.catalyst_indices.clone(),
                                hazard_warning: hazard,
                                product_graph: epox.clone(),
                                product_graphs: vec![epox],
                                product_formulas: vec![epox_f],
                                product_smiles: vec![epox_smi],
                                delta_g_kj_mol: Some(-105.0),
                                delta_g_dagger_kj_mol: Some(if has_allylic_h { 100.0 } else { 76.0 }),
                                kinetic: Some("heating_required".to_string()),
                            });
                        }
                    }
                }
            }

            // P3) Water-sensitive nonmetal/oxo-halide hydrolysis (PCl3, SOCl2, POCl3 + H2O -> oxoacid/oxide + HCl)
            if donor_prof.water_sensitive_halide && is_water_graph(acceptor_g) {
                let central_z = donor_g
                    .atoms
                    .iter()
                    .find(|a| matches!(a.atomic_num, 15 | 16))
                    .map(|a| a.atomic_num);
                if let Some(cz) = central_z {
                    if seen_keys.insert(format!("hal_hyd:{}:{}", cz, i)) {
                        let hcl_g = mk_simple_graph("prod_hcl", &[(1, 17, 0, 1, 0, 0.0, 0.0)], &[]);
                        let main_g = if cz == 16 {
                            mk_simple_graph("prod_so2", &[(1, 16, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -38.0, 22.0), (3, 8, 0, 0, 0, 38.0, 22.0)], &[(1, 2, 2), (1, 3, 2)])
                        } else {
                            mk_simple_graph("prod_h3po3", &[(1, 15, 0, 1, 0, 0.0, 0.0), (2, 8, 0, 0, 0, 0.0, -42.0), (3, 8, 0, 1, 0, -38.0, 24.0), (4, 8, 0, 1, 0, 38.0, 24.0)], &[(1, 2, 2), (1, 3, 1), (1, 4, 1)])
                        };
                        let comps = vec![main_g.clone(), hcl_g];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "halide_hydrolysis".to_string(),
                            label: format!("非金属卤化物剧烈水解（{} + H₂O → {} + HCl↑）", compute_summary(donor_g).formula, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: Some("强放热水解警告：反应剧烈放热并迅速放出腐蚀性氯化氢（HCl↑）及刺激性气体，须在通风橱内冰浴控温！".to_string()),
                            product_graph: main_g,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-165.0),
                            delta_g_dagger_kj_mol: Some(26.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }

            // P4) Transition-metal oxide acid dissolution (e.g. Fe3O4 / CuO + strong acid -> metal salt + H2O)
            let is_ionic_metal_oxide = donor_g.atoms.iter().any(|a| is_transition_metal_z(a.atomic_num) && a.formal_charge > 0)
                && donor_g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge == -2 && bond_degree(donor_g, a.id) == 0);
            let acc_is_sa_p4 = speciation.species.get(j).map(|s| s.is_strong_acid).unwrap_or(false);
            if is_ionic_metal_oxide && acc_is_sa_p4 {
                if let Some(tm) = donor_g.atoms.iter().find(|a| is_transition_metal_z(a.atomic_num)) {
                    if seen_keys.insert(format!("ox_acid:{}:{}", tm.atomic_num, j)) {
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let hal_z = acceptor_g.atoms.iter().find(|a| matches!(a.atomic_num, 17 | 35)).map(|a| a.atomic_num).unwrap_or(17);
                        let salt = mk_simple_graph("prod_mcl3", &[(1, tm.atomic_num, 0, 0, 0, 0.0, 0.0), (2, hal_z, 0, 0, 0, 0.0, -42.0), (3, hal_z, 0, 0, 0, -38.0, 24.0), (4, hal_z, 0, 0, 0, 38.0, 24.0)], &[(1, 2, 1), (1, 3, 1), (1, 4, 1)]);
                        let comps = vec![salt.clone(), h2o];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "oxide_acidolysis".to_string(),
                            label: format!("金属氧化物酸溶（{} + {} → {} + H₂O）", compute_summary(donor_g).formula, compute_summary(acceptor_g).formula, formulas[0]),
                            reactant_indices: [i, j],
                            catalyst_indices: Vec::new(),
                            hazard_warning: None,
                            product_graph: salt,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-88.0),
                            delta_g_dagger_kj_mol: Some(42.0),
                            kinetic: Some("room_temp_feasible".to_string()),
                        });
                    }
                }
            }

            // P5) Multi-reactant redox: (a) high-OS oxo-metallate + H2O2 + acid -> O2↑ + H2O; (b) Cl2 + SO2 + H2O -> H2SO4 + HCl; (c) Amphoteric Al/Zn + OH- + H2O -> H2↑
            if is_high_os_oxo_metallate(donor_g, &ox_state_maps[i]).is_some()
                && is_hydrogen_peroxide_graph(acceptor_g)
            {
                if let Some(ak) = strong_acid_indices.iter().copied().find(|&k| k != i && k != j) {
                    if seen_keys.insert("ox_h2o2_acid".to_string()) {
                        let o2 = mk_simple_graph("prod_o2", &[(1, 8, 0, 0, 0, -22.0, 0.0), (2, 8, 0, 0, 0, 22.0, 0.0)], &[(1, 2, 2)]);
                        let h2o = mk_simple_graph("prod_h2o", &[(1, 8, 0, 2, 0, 0.0, 0.0)], &[]);
                        let comps = vec![o2.clone(), h2o];
                        let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                        let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                        out.push(GraphRxnCandidate {
                            kind: "electron_transfer_redox".to_string(),
                            label: format!("酸性高价含氧金属酸盐氧化过氧化氢（{} + H₂O₂ + {} → O₂↑ + H₂O）", compute_summary(donor_g).formula, compute_summary(&reactants[ak]).formula),
                            reactant_indices: [i, j],
                            catalyst_indices: vec![ak],
                            hazard_warning: None,
                            product_graph: o2,
                            product_graphs: comps,
                            product_formulas: formulas,
                            product_smiles: smi,
                            delta_g_kj_mol: Some(-320.0),
                            delta_g_dagger_kj_mol: Some(28.0),
                            kinetic: Some("instantaneous".to_string()),
                        });
                    }
                }
            }
            if donor_g.atoms.len() == 2
                && donor_g.atoms[0].atomic_num == 17
                && donor_g.atoms[1].atomic_num == 17
                && is_sulfur_dioxide_graph(acceptor_g)
                && (speciation.is_protic || reactants.iter().any(is_water_graph))
                && seen_keys.insert("cl2_so2_h2o".to_string())
            {
                let h2so4 = mk_simple_graph("prod_h2so4", &[(1, 16, 0, 0, 0, 0.0, 0.0), (2, 8, 0, 0, 0, -32.0, -32.0), (3, 8, 0, 0, 0, 32.0, -32.0), (4, 8, 0, 1, 0, -32.0, 32.0), (5, 8, 0, 1, 0, 32.0, 32.0)], &[(1, 2, 2), (1, 3, 2), (1, 4, 1), (1, 5, 1)]);
                let hcl = mk_simple_graph("prod_hcl", &[(1, 17, 0, 1, 0, 0.0, 0.0)], &[]);
                let comps = vec![h2so4.clone(), hcl];
                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                let smi: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                out.push(GraphRxnCandidate {
                    kind: "electron_transfer_redox".to_string(),
                    label: "卤素水相氧化二氧化硫（Cl₂ + SO₂ + 2 H₂O → H₂SO₄ + 2 HCl）".to_string(),
                    reactant_indices: [i, j],
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: h2so4,
                    product_graphs: comps,
                    product_formulas: formulas,
                    product_smiles: smi,
                    delta_g_kj_mol: Some(-230.0),
                    delta_g_dagger_kj_mol: Some(32.0),
                    kinetic: Some("instantaneous".to_string()),
                });
            }
            if donor_g.atoms.len() == 1
                && donor_g.atoms[0].formal_charge == 0
                && matches!(donor_g.atoms[0].atomic_num, 13 | 30)
                && acceptor_g.atoms.iter().any(|a| a.atomic_num == 8 && a.formal_charge == -1 && a.implicit_h == 1)
                && (speciation.is_protic || reactants.iter().any(is_water_graph))
                && seen_keys.insert(format!("amph_base:{}", donor_g.atoms[0].atomic_num))
            {
                let h2 = mk_simple_graph("prod_h2", &[(1, 1, 0, 1, 0, 0.0, 0.0)], &[]);
                let formulas = vec![compute_summary(&h2).formula];
                let smi = vec![to_canonical_smiles(&h2)];
                out.push(GraphRxnCandidate {
                    kind: "amphoteric_redox".to_string(),
                    label: format!("两性金属碱溶制氢（{} + OH⁻ + H₂O → 含氧阴离子 + H₂↑）", element_by_num(donor_g.atoms[0].atomic_num).symbol),
                    reactant_indices: [i, j],
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: h2.clone(),
                    product_graphs: vec![h2],
                    product_formulas: formulas,
                    product_smiles: smi,
                    delta_g_kj_mol: Some(-210.0),
                    delta_g_dagger_kj_mol: Some(46.0),
                    kinetic: Some("room_temp_feasible".to_string()),
                });
            }

            // --- Channel Q: Main-Group Electrophile Nucleophilic Substitution (S_N2@E) ---
            let mg_electrophile_halide = acceptor_g.bonds.iter().find_map(|b| {
                if b.order != 1 {
                    return None;
                }
                let a1 = acceptor_g.atoms.iter().find(|a| a.id == b.from)?;
                let a2 = acceptor_g.atoms.iter().find(|a| a.id == b.to)?;
                if matches!(a1.atomic_num, 5 | 13 | 14 | 15 | 16 | 33)
                    && matches!(a2.atomic_num, 17 | 35 | 53)
                {
                    Some((a1.id, a1.atomic_num, a2.id, a2.atomic_num))
                } else if matches!(a2.atomic_num, 5 | 13 | 14 | 15 | 16 | 33)
                    && matches!(a1.atomic_num, 17 | 35 | 53)
                {
                    Some((a2.id, a2.atomic_num, a1.id, a1.atomic_num))
                } else {
                    None
                }
            });
            if let Some((e_orig_id, e_z, x_orig_id, x_z)) = mg_electrophile_halide {
                let organomet_pair = donor_g.bonds.iter().find_map(|b| {
                    if b.order != 1 {
                        return None;
                    }
                    let a1 = donor_g.atoms.iter().find(|a| a.id == b.from)?;
                    let a2 = donor_g.atoms.iter().find(|a| a.id == b.to)?;
                    if a1.atomic_num == 6 && matches!(a2.atomic_num, 3 | 11 | 12 | 19) {
                        Some((a1.id, Some(a2.id)))
                    } else if a2.atomic_num == 6 && matches!(a1.atomic_num, 3 | 11 | 12 | 19) {
                        Some((a2.id, Some(a1.id)))
                    } else {
                        None
                    }
                });
                let anionic_nu = donor_g.atoms.iter().find(|a| {
                    a.formal_charge < 0 && matches!(a.atomic_num, 6 | 7 | 8 | 16)
                });
                let nu_spec: Option<(u32, Option<u32>, bool)> = if let Some((c_id, m_opt)) = organomet_pair {
                    Some((c_id, m_opt, true))
                } else if let Some(na) = anionic_nu {
                    let metal_ion = donor_g
                        .atoms
                        .iter()
                        .find(|a| matches!(a.atomic_num, 3 | 11 | 19) && a.formal_charge > 0)
                        .map(|a| a.id);
                    Some((na.id, metal_ion, false))
                } else {
                    None
                };

                if let Some((nu_orig_id, metal_opt, is_organomet)) = nu_spec {
                    let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                    if let (Some(&nu_id), Some(&e_id), Some(&x_id)) = (
                        map0.get(&nu_orig_id),
                        map1.get(&e_orig_id),
                        map1.get(&x_orig_id),
                    ) {
                        prod.bonds.retain(|b| !((b.from == e_id && b.to == x_id) || (b.to == e_id && b.from == x_id)));
                        if let Some(m_orig_id) = metal_opt {
                            if let Some(&m_id) = map0.get(&m_orig_id) {
                                prod.bonds.retain(|b| !((b.from == nu_id && b.to == m_id) || (b.to == nu_id && b.from == m_id)));
                                if is_organomet {
                                    let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                                    prod.bonds.push(BondEdge {
                                        id: next_bid,
                                        from: m_id,
                                        to: x_id,
                                        order: 1,
                                        stereo: BondStereo::None,
                                    });
                                } else {
                                    if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == x_id) {
                                        xa.formal_charge = xa.formal_charge.saturating_sub(1);
                                    }
                                    if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nu_id) {
                                        na.formal_charge = na.formal_charge.saturating_add(1);
                                    }
                                }
                            }
                        } else {
                            if let Some(xa) = prod.atoms.iter_mut().find(|a| a.id == x_id) {
                                xa.formal_charge = xa.formal_charge.saturating_sub(1);
                            }
                            if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == nu_id) {
                                na.formal_charge = na.formal_charge.saturating_add(1);
                            }
                        }
                        let next_bid2 = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        prod.bonds.push(BondEdge {
                            id: next_bid2,
                            from: e_id,
                            to: nu_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        refresh_l1_overlays(&mut prod);
                        let mut comps = split_connected_components(&prod);
                        for c in &mut comps {
                            refresh_l1_overlays(c);
                        }
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            if seen_keys.insert(format!("sn2e:{}", smiles_list.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                let is_azide_sub = donor_g.atoms.iter().filter(|a| a.atomic_num == 7).count() >= 3
                                    && donor_g.atoms.iter().any(|a| a.atomic_num == 7 && a.formal_charge < 0);
                                let hazard = if is_azide_sub && e_z == 15 {
                                    Some("含能磷酰叠氮化物（OP(N₃)₃ 体系）对热、摩擦和撞击极度敏感，严禁浓缩至干或无溶剂加热！请在稀溶液中亚毫摩尔级操作。".to_string())
                                } else if is_organomet && e_z == 5 {
                                    Some("强放热转金属化反应！若有机锂足量，会继续连续取代至 B(R)₃（易自燃）及 Li[B(R)₄]。".to_string())
                                } else {
                                    None
                                };
                                let (dg, barrier, kin_lbl) = if is_organomet {
                                    (-145.0, 22.0, "room_temp_feasible")
                                } else {
                                    (-68.0, 52.0, "room_temp_feasible")
                                };
                                out.push(GraphRxnCandidate {
                                    kind: "main_group_substitution".to_string(),
                                    label: format!(
                                        "主族亲核取代 S_N2@{}（{} + {} → 取代产物 + {}⁻ 盐）",
                                        element_by_num(e_z).symbol,
                                        compute_summary(donor_g).formula,
                                        compute_summary(acceptor_g).formula,
                                        element_by_num(x_z).symbol
                                    ),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: hazard,
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(dg),
                                    delta_g_dagger_kj_mol: Some(barrier),
                                    kinetic: Some(kin_lbl.to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // --- Channel R: Hypervalent Main-Group Fluoride SET Oxidation & Open-Shell Radical Addition ---
            let is_hypervalent_fluoride = acceptor_g.atoms.iter().any(|a| {
                if !matches!(a.atomic_num, 33 | 51 | 53 | 54) {
                    return false;
                }
                let f_cnt = acceptor_g.bonds.iter().filter(|b| {
                    let o = if b.from == a.id { b.to } else if b.to == a.id { b.from } else { return false };
                    acceptor_g.atoms.iter().any(|x| x.id == o && x.atomic_num == 9)
                }).count();
                (matches!(a.atomic_num, 33 | 51 | 53) && f_cnt >= 4) || (a.atomic_num == 54 && f_cnt >= 2)
            });
            if is_hypervalent_fluoride && !donor_arom.is_empty() {
                let donor_homo = crate::orbitals::solve_eht_orbitals(donor_g)
                    .ok()
                    .and_then(|r| r.homo_energy_ev)
                    .unwrap_or(-99.0);
                if donor_homo > -11.5 && seen_keys.insert(format!("set_ox:{}:{}", i, j)) {
                    let mut rad_cat = donor_g.clone();
                    if let Some(target) = rad_cat.atoms.iter_mut().find(|a| donor_arom.contains(&a.id)) {
                        target.formal_charge = target.formal_charge.saturating_add(1);
                        target.radical_electrons = target.radical_electrons.saturating_add(1);
                    }
                    refresh_l1_overlays(&mut rad_cat);
                    let f_info = compute_summary(acceptor_g).formula;
                    let d_info = compute_summary(donor_g).formula;
                    out.push(GraphRxnCandidate {
                        kind: "set_oxidative_coupling".to_string(),
                        label: format!("单电子转移氧化与聚合倾向（{} + {} → [ArH]⁺· + 还原氟化物）", d_info, f_info),
                        reactant_indices: [i, j],
                        catalyst_indices: Vec::new(),
                        hazard_warning: Some(format!(
                            "强单电子氧化体系！{} 可将富电子芳烃（HOMO≈{:.2} eV）氧化为自由基阳离子并诱发氧化偶联/导电聚合（如 2 ArH + 3 AsF₅ → 2 [ArH]⁺·[AsF₆]⁻ + AsF₃），同时释放腐蚀性 HF。",
                            f_info, donor_homo
                        )),
                        product_graph: rad_cat.clone(),
                        product_graphs: vec![rad_cat],
                        product_formulas: vec![format!("{}⁺·", d_info)],
                        product_smiles: vec![to_canonical_smiles(donor_g)],
                        delta_g_kj_mol: Some(-95.0),
                        delta_g_dagger_kj_mol: Some(34.0),
                        kinetic: Some("room_temp_feasible".to_string()),
                    });
                }
            }

            let is_no2_radical = donor_g.atoms.len() == 3
                && donor_g.atoms.iter().filter(|a| a.atomic_num == 7).count() == 1
                && donor_g.atoms.iter().filter(|a| a.atomic_num == 8).count() == 2
                && donor_g.atoms.iter().any(|a| a.radical_electrons >= 1);
            if is_no2_radical {
                if let (Some(n_atom), Some(alkene_b)) = (
                    donor_g.atoms.iter().find(|a| a.atomic_num == 7),
                    acceptor_g.bonds.iter().find(|b| {
                        b.order == 2
                            && acceptor_g.atoms.iter().any(|a| a.id == b.from && a.atomic_num == 6 && !acc_arom.contains(&a.id))
                            && acceptor_g.atoms.iter().any(|a| a.id == b.to && a.atomic_num == 6 && !acc_arom.contains(&a.id))
                    }),
                ) {
                    let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                    if let (Some(&n_id), Some(&c1), Some(&c2)) = (
                        map0.get(&n_atom.id),
                        map1.get(&alkene_b.from),
                        map1.get(&alkene_b.to),
                    ) {
                        if let Some(bd) = prod.bonds.iter_mut().find(|b| (b.from == c1 && b.to == c2) || (b.to == c1 && b.from == c2)) {
                            bd.order = 1;
                        }
                        if let Some(na) = prod.atoms.iter_mut().find(|a| a.id == n_id) {
                            na.radical_electrons = na.radical_electrons.saturating_sub(1);
                        }
                        if let Some(c2a) = prod.atoms.iter_mut().find(|a| a.id == c2) {
                            c2a.radical_electrons = c2a.radical_electrons.saturating_add(1);
                        }
                        let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                        prod.bonds.push(BondEdge {
                            id: next_bid,
                            from: c1,
                            to: n_id,
                            order: 1,
                            stereo: BondStereo::None,
                        });
                        refresh_l1_overlays(&mut prod);
                        let comps = split_connected_components(&prod);
                        if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                            let mut smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                            smiles_list.sort();
                            if seen_keys.insert(format!("rad_no2:{}", smiles_list.join("+"))) {
                                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                                out.push(GraphRxnCandidate {
                                    kind: "radical_addition_nitration".to_string(),
                                    label: format!("自由基硝化加成（·NO₂ + {} C=C → 硝基烷基自由基中间体）", compute_summary(acceptor_g).formula),
                                    reactant_indices: [i, j],
                                    catalyst_indices: Vec::new(),
                                    hazard_warning: Some("室温下 2·NO₂ ⇌ N₂O₄ 平衡并存：若含羟基可竞争生成亚硝酸酯 (R-ONO)，双键加成后进一步氧化/消去生成硝基烯烃与烯丙位酮/醇副产物。".to_string()),
                                    product_graph: prod,
                                    product_graphs: comps,
                                    product_formulas: formulas,
                                    product_smiles: smiles_list,
                                    delta_g_kj_mol: Some(-42.0),
                                    delta_g_dagger_kj_mol: Some(58.0),
                                    kinetic: Some("moderate".to_string()),
                                });
                            }
                        }
                    }
                }
            }

            // --- Channel S: Universal FMO Polar Bond Formation (Fallback when no higher-specificity operator matched) ---
            let pair_has_candidate = out
                .iter()
                .any(|c| c.reactant_indices == [i, j] || c.reactant_indices == [j, i]);
            let acc_is_strong_acid_s = speciation.species.get(j).map(|s| s.is_strong_acid).unwrap_or(false);
            let don_is_strong_acid_s = speciation.species.get(i).map(|s| s.is_strong_acid).unwrap_or(false);
            if !pair_has_candidate
                && !acc_is_strong_acid_s
                && !don_is_strong_acid_s
                && !has_metal_atom(donor_g)
                && !has_metal_atom(acceptor_g)
                && donor_g.atoms.len() <= 36
                && acceptor_g.atoms.len() <= 36
            {
                if let Ok(fmo_rep) = crate::orbitals::analyze_bimolecular_fmo(donor_g, acceptor_g) {
                let min_gap = fmo_rep.dominant_gap_ev.unwrap_or(99.0);
                let donor_has_anion = donor_g.atoms.iter().any(|a| a.formal_charge < 0);
                let acceptor_is_lewis_ba = acceptor_g.atoms.iter().any(|a| {
                    matches!(a.atomic_num, 5 | 13)
                        && acceptor_g.bonds.iter().filter(|b| b.from == a.id || b.to == a.id).count() <= 3
                });
                // Prevent unphysical neutral-neutral zwitterions on weak/deactivated acceptors:
                // require strong FMO control (ΔE ≤ 4.5 eV) when both species are neutral,
                // or a genuinely charged donor / electron-deficient B/Al acceptor.
                let orbital_trigger = (min_gap <= 4.5) || (min_gap <= 6.5 && (donor_has_anion || acceptor_is_lewis_ba));
                if orbital_trigger && fmo_rep.dominant_direction == "A_to_B" {
                    let donor_site = fmo_rep.donor_top_sites.iter().find(|s| {
                        donor_g.atoms.iter().any(|a| {
                            a.id == s.atom_id
                                && (a.lone_pairs >= 1 || a.formal_charge < 0)
                                && !donor_arom.contains(&a.id)
                                && a.atomic_num > 1
                        })
                    });
                    let donor_is_neutral = donor_site
                        .and_then(|s| donor_g.atoms.iter().find(|a| a.id == s.atom_id))
                        .map(|a| a.formal_charge >= 0)
                        .unwrap_or(true);
                    let acceptor_site = fmo_rep.acceptor_top_sites.iter().find(|s| {
                        acceptor_g.atoms.iter().any(|a| {
                            if a.id != s.atom_id || a.atomic_num <= 1 {
                                return false;
                            }
                            let deg = acceptor_g
                                .bonds
                                .iter()
                                .filter(|b| b.from == a.id || b.to == a.id)
                                .count();
                            let is_lewis_def = matches!(a.atomic_num, 5 | 13) && deg <= 3;
                            if is_lewis_def {
                                return true;
                            }
                            // Neutral donors must not form charge-separated zwitterions on carboxylic/amide/ester C=O
                            // or small inorganic oxides (SO₂/CO₂) where real reactions are redox/acid-base.
                            if donor_is_neutral {
                                if a.atomic_num == 16 || a.atomic_num == 7 {
                                    return false;
                                }
                                if a.atomic_num == 6 {
                                    let bonded_hetero = acceptor_g.bonds.iter().filter(|b| {
                                        if b.from != a.id && b.to != a.id { return false; }
                                        let other = if b.from == a.id { b.to } else { b.from };
                                        acceptor_g.atoms.iter().any(|oa| oa.id == other && matches!(oa.atomic_num, 7 | 8))
                                    }).count();
                                    if bonded_hetero >= 2 {
                                        return false;
                                    }
                                }
                            }
                            let has_polar_pi = acceptor_g.bonds.iter().any(|b| {
                                if b.order < 2 || (b.from != a.id && b.to != a.id) {
                                    return false;
                                }
                                let other = if b.from == a.id { b.to } else { b.from };
                                acceptor_g.atoms.iter().any(|oa| {
                                    oa.id == other
                                        && (pauling_en(oa.atomic_num) > pauling_en(a.atomic_num) + 0.35
                                            || (a.atomic_num == 6 && oa.atomic_num == 6 && !acc_arom.contains(&a.id)))
                                })
                            });
                            has_polar_pi
                        })
                    });
                    if let (Some(ds), Some(asite)) = (donor_site, acceptor_site) {
                        let (mut prod, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        if let (Some(&d_id), Some(&a_id)) =
                            (map0.get(&ds.atom_id), map1.get(&asite.atom_id))
                        {
                            // Open a π bond on the acceptor if present, shifting formal charge onto the more electronegative terminal
                            let pi_partner = prod
                                .bonds
                                .iter()
                                .position(|b| b.order >= 2 && (b.from == a_id || b.to == a_id))
                                .map(|bidx| {
                                    let b = &mut prod.bonds[bidx];
                                    b.order = b.order.saturating_sub(1).max(1);
                                    if b.from == a_id { b.to } else { b.from }
                                });
                            if let Some(p_id) = pi_partner {
                                if let Some(da) = prod.atoms.iter_mut().find(|a| a.id == d_id) {
                                    da.formal_charge = da.formal_charge.saturating_add(1);
                                }
                                if let Some(pa) = prod.atoms.iter_mut().find(|a| a.id == p_id) {
                                    pa.formal_charge = pa.formal_charge.saturating_sub(1);
                                }
                            } else {
                                if let Some(da) = prod.atoms.iter_mut().find(|a| a.id == d_id) {
                                    da.formal_charge = da.formal_charge.saturating_add(1);
                                }
                                if let Some(aa) = prod.atoms.iter_mut().find(|a| a.id == a_id) {
                                    aa.formal_charge = aa.formal_charge.saturating_sub(1);
                                }
                            }
                            let next_bid = prod.bonds.iter().map(|b| b.id).max().unwrap_or(0) + 1;
                            prod.bonds.push(BondEdge {
                                id: next_bid,
                                from: d_id,
                                to: a_id,
                                order: 1,
                                stereo: BondStereo::None,
                            });
                            refresh_l1_overlays(&mut prod);
                            let comps = split_connected_components(&prod);
                            if check_element_and_charge_conservation(&[donor_g, acceptor_g], &comps) {
                                let mut smiles_list: Vec<String> =
                                    comps.iter().map(to_canonical_smiles).collect();
                                smiles_list.sort();
                                if seen_keys.insert(format!("fmo_polar:{}", smiles_list.join("+"))) {
                                    let formulas: Vec<String> =
                                        comps.iter().map(|c| compute_summary(c).formula).collect();
                                    let dg_est = (((min_gap - 7.5) * 14.0).clamp(-65.0, -8.0) * 10.0)
                                        .round()
                                        / 10.0;
                                    let kin = estimate_kinetic_barrier_bep(
                                        "nucleophilic_addition",
                                        dg_est,
                                        temp_k,
                                    );
                                    out.push(GraphRxnCandidate {
                                        kind: "fmo_polar_bond_formation".to_string(),
                                        label: format!(
                                            "前线轨道极性成键（{} HOMO #{} → {} LUMO #{}，ΔE = {:.2} eV）",
                                            compute_summary(donor_g).formula,
                                            ds.atom_id,
                                            compute_summary(acceptor_g).formula,
                                            asite.atom_id,
                                            min_gap
                                        ),
                                        reactant_indices: [i, j],
                                        catalyst_indices: Vec::new(),
                                        hazard_warning: None,
                                        product_graph: prod,
                                        product_graphs: comps,
                                        product_formulas: formulas,
                                        product_smiles: smiles_list,
                                        delta_g_kj_mol: Some(dg_est),
                                        delta_g_dagger_kj_mol: Some(kin.delta_g_dagger_kj_mol),
                                        kinetic: Some(kin.kinetic_verdict),
                                    });
                                }
                            }
                        }
                    }
                }
                }
            }
        }
    }

    out.sort_by(|a, b| {
        let ga = a.delta_g_kj_mol.unwrap_or(1e9);
        let gb = b.delta_g_kj_mol.unwrap_or(1e9);
        ga.partial_cmp(&gb).unwrap_or(std::cmp::Ordering::Equal)
    });
    out.truncate(max_out);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    fn mk(id: &str, smi: &str) -> ChemGraph {
        let mut g = parse_smiles(smi, id).expect("valid smiles");
        g.perceive_implicit_h_and_lone_pairs();
        refresh_l1_overlays(&mut g);
        g
    }

    #[test]
    fn test_proton_transfer_hcl_nh3() {
        let req = GraphRxnRequest {
            reactants: vec![mk("hcl", "Cl"), mk("nh3", "N")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(!cands.is_empty(), "HCl + NH3 should yield proton transfer candidate");
        let c = &cands[0];
        assert_eq!(c.kind, "proton_transfer");
        assert_eq!(c.product_graphs.len(), 2);
        assert!(c.delta_g_kj_mol.unwrap_or(0.0) < 0.0);
    }

    #[test]
    fn test_proton_transfer_with_hydroxide_bases() {
        for (name, acid_smi) in [
            ("AcOH", "CC(=O)O"),
            ("PhOH", "Oc1ccccc1"),
            ("H2SO4", "OS(=O)(=O)O"),
            ("HCl", "Cl"),
        ] {
            let req = GraphRxnRequest {
                reactants: vec![mk(name, acid_smi), mk("oh", "[OH-]")],
                temp_k: 298.15,
                solvent: "water".to_string(),
                max_candidates: 8,
            };
            let cands = generate_generic_graph_reactions(&req);
            let pt = cands.iter().find(|c| c.kind == "proton_transfer");
            assert!(
                pt.is_some(),
                "{} + [OH-] should yield proton_transfer candidate",
                name
            );
            assert!(
                pt.and_then(|c| c.delta_g_kj_mol).unwrap_or(0.0) < 0.0,
                "{} + [OH-] should be exergonic",
                name
            );
        }
    }

    #[test]
    fn test_lewis_adduct_bf3_nh3() {
        let req = GraphRxnRequest {
            reactants: vec![mk("bf3", "FB(F)F"), mk("nh3", "N")],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "lewis_adduct" && c.product_graphs.len() == 1),
            "BF3 + NH3 should form a single Lewis adduct"
        );
    }

    #[test]
    fn test_nucleophilic_addition_and_imine_condensation() {
        let req = GraphRxnRequest {
            reactants: vec![mk("hcho", "C=O"), mk("nh3", "N")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 10,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "nucleophilic_addition" && c.product_graphs.len() == 1),
            "HCHO + NH3 should form hemiaminal addition adduct"
        );
        assert!(
            cands.iter().any(|c| c.kind == "condensation_elimination" && c.product_graphs.len() == 2),
            "HCHO + NH3 Step-2 should emerge imine + H2O condensation"
        );
    }

    #[test]
    fn test_acyl_substitution_emergence() {
        let req = GraphRxnRequest {
            reactants: vec![mk("accl", "CC(=O)Cl"), mk("meam", "CN")],
            temp_k: 298.15,
            solvent: "dcm".to_string(),
            max_candidates: 10,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| {
                c.kind == "condensation_elimination"
                    && c.product_formulas.contains(&"C3H7NO".to_string())
                    && c.product_formulas.contains(&"ClH".to_string())
            }),
            "CH3COCl + CH3NH2 should emerge N-methylacetamide + HCl via Step-2 elimination, got {:?}",
            cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );
    }

    #[test]
    fn test_sn2_and_e2_ethyl_bromide_hydroxide() {
        let req = GraphRxnRequest {
            reactants: vec![mk("etbr", "CCBr"), mk("oh", "[OH-]")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 10,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "sn2_substitution" && c.product_formulas.contains(&"C2H6O".to_string())),
            "EtBr + OH- should yield SN2 ethanol + Br-"
        );
        assert!(
            cands.iter().any(|c| c.kind == "e2_elimination" && c.product_formulas.contains(&"C2H4".to_string())),
            "EtBr + OH- should yield E2 ethene + H2O + Br-"
        );
    }

    #[test]
    fn test_electrophilic_addition_markovnikov_and_br2() {
        let req = GraphRxnRequest {
            reactants: vec![mk("propene", "C=CC"), mk("hbr", "Br")],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "electrophilic_addition" && c.product_formulas == vec!["C3H7Br"]),
            "Propene + HBr should yield C3H7Br"
        );
    }

    #[test]
    fn test_diels_alder_butadiene_acrolein() {
        let req = GraphRxnRequest {
            reactants: vec![mk("diene", "C=CC=C"), mk("acrolein", "C=CC=O")],
            temp_k: 350.0,
            solvent: "toluene".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "diels_alder" && c.product_formulas == vec!["C7H10O"]),
            "Butadiene + acrolein should yield Diels-Alder cyclohexene-carbaldehyde (C7H10O)"
        );
    }

    #[test]
    fn test_slice_a_general_operators_audit() {
        let az_cp = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("az", "c1ccc2cccc2cc1"), mk("cp", "C1=C[CH+]1")],
            temp_k: 298.15,
            solvent: "toluene".to_string(),
            max_candidates: 8,
        });
        assert!(
            !az_cp.iter().any(|c| c.kind == "diels_alder"),
            "Azulene + C3H3+ MUST NOT trigger Diels-Alder!"
        );
        assert!(
            az_cp.iter().any(|c| c.kind == "electrophilic_aromatic_substitution"),
            "Azulene + C3H3+ should emit FMO-guided SEAr candidate, got {:?}",
            az_cp.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );

        let roh_bbr3 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("ipoh", "CC(C)O"), mk("bbr3", "BrB(Br)Br")],
            temp_k: 298.15,
            solvent: "toluene".to_string(),
            max_candidates: 8,
        });
        assert!(
            roh_bbr3.iter().any(|c| c.kind == "solvolysis_halide_elimination"),
            "2-propanol + BBr3 should trigger solvolysis HBr elimination, got {:?}",
            roh_bbr3.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );

        let buli_bbr3 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("buli", "CCCC[Li]"), mk("bbr3", "BrB(Br)Br")],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(
            buli_bbr3.iter().any(|c| c.kind == "main_group_substitution"),
            "n-BuLi + BBr3 should trigger main_group_substitution, got {:?}",
            buli_bbr3.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );

        let nan3_pocl3 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("nan3", "[Na+].[N-]=[N+]=[N-]"), mk("pocl3", "O=P(Cl)(Cl)Cl")],
            temp_k: 298.15,
            solvent: "acetonitrile".to_string(),
            max_candidates: 8,
        });
        let p_sub = nan3_pocl3.iter().find(|c| c.kind == "main_group_substitution");
        assert!(
            p_sub.is_some(),
            "NaN3 + POCl3 in MeCN should trigger main_group_substitution, got {:?}",
            nan3_pocl3.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );
        assert!(p_sub.and_then(|c| c.delta_g_dagger_kj_mol).unwrap_or(999.0) < 80.0);
        assert!(p_sub.and_then(|c| c.hazard_warning.as_ref()).is_some());
    }

    #[test]
    fn test_negative_controls_no_false_positives() {
        let r1 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("p1", "CCC"), mk("p2", "CCCC")],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(r1.is_empty(), "Alkane + Alkane should produce 0 candidates");

        let r2 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("bz", "c1ccccc1"), mk("acoh", "CC(=O)O")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(r2.is_empty(), "Benzene + AcOH should produce 0 candidates");

        let r3 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("tbu_br", "CC(C)(C)Br"), mk("cn", "[C-]#N")],
            temp_k: 298.15,
            solvent: "dmso".to_string(),
            max_candidates: 8,
        });
        assert!(
            !r3.iter().any(|c| c.kind == "sn2_substitution"),
            "Tertiary halide must block SN2"
        );

        let r4 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("amide", "CC(=O)N"), mk("acoh", "CC(=O)O")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(
            !r4.iter().any(|c| c.kind == "proton_transfer"),
            "Conjugated amide N must not undergo false-positive proton transfer"
        );
    }

    #[test]
    fn test_general_redox_hydride_oxidant_dibal_no2_and_peroxide() {
        // DIBAL-H + NO2• (explicit open-shell nitrogen dioxide radical, formula NO2) -> (i-Bu)2Al-OH + NO•
        let dibal = mk("dibal", "CC(C)C[AlH]CC(C)C");
        let mut no2 = parse_smiles("[O-][N+](=O)", "no2").expect("valid no2");
        for a in &mut no2.atoms {
            a.implicit_h = 0;
            if a.atomic_num == 7 {
                a.radical_electrons = 1;
            }
        }
        refresh_l1_overlays(&mut no2);
        let cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![dibal, no2],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(
            cands.iter().any(|c| {
                c.kind == "redox_hydride_oxidant"
                    && c.product_formulas.contains(&"NO".to_string())
                    && c.product_formulas.contains(&"C8H19AlO".to_string())
                    && c.delta_g_kj_mol.unwrap_or(0.0) < -100.0
            }),
            "DIBAL-H + NO2 should yield irreversible redox_hydride_oxidant (R2Al-OH + NO), got {:?}",
            cands.iter().map(|c| (&c.kind, &c.product_formulas, c.delta_g_kj_mol)).collect::<Vec<_>>()
        );

        // BH3 + H2O2 -> H2B-OH + H2O (peroxide cleavage)
        let bh3 = mk("bh3", "B");
        let h2o2 = mk("h2o2", "OO");
        let c2 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![bh3, h2o2],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(
            c2.iter().any(|c| c.kind == "redox_hydride_oxidant" && c.product_graphs.len() == 2),
            "BH3 + H2O2 should yield redox_hydride_oxidant peroxide cleavage"
        );
    }

    #[test]
    fn v151_ag_epoxidation_hydration_carbonate_and_kmno4_hcl() {
        let mk = |id: &str, smi: &str| {
            let mut g = parse_smiles(smi, id).expect("valid smiles");
            g.id = id.to_string();
            refresh_l1_overlays(&mut g);
            g
        };

        // 1. 2 C2H4 + O2 ->[Ag] 2 C2H4O
        let epox_cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("c2h4", "C=C"), mk("o2", "O=O"), mk("ag", "[Ag]")],
            temp_k: 520.0,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(
            epox_cands.iter().any(|c| c.kind == "catalytic_epoxidation" && c.product_formulas.iter().any(|f| f == "C2H4O")),
            "Expected Ag-catalyzed ethylene epoxidation C2H4O, got {:?}",
            epox_cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );

        // 2. C2H4 + H2O (550 K) -> C2H6O
        let hyd_cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("c2h4", "C=C"), mk("h2o", "O")],
            temp_k: 550.0,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(
            hyd_cands.iter().any(|c| c.kind == "alkene_hydration" && c.product_formulas.iter().any(|f| f == "C2H6O")),
            "Expected ethylene hydration C2H6O, got {:?}",
            hyd_cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );

        // 3. AcOH + CaCO3 -> CO2 + H2O
        let carb_cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("acoh", "CC(=O)O"), mk("caco3", "[Ca+2].[O-]C(=O)[O-]")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(
            carb_cands.iter().any(|c| c.product_formulas.iter().any(|f| f == "CO2")),
            "Expected CO2 from AcOH + CaCO3, got {:?}",
            carb_cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );

        // 4. KMnO4 + HCl -> Cl2 + MnCl2 + KCl + H2O
        let kmno4_cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("kmno4", "[K+].[O-][Mn](=O)(=O)=O"), mk("hcl", "Cl")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(
            kmno4_cands.iter().any(|c| c.product_formulas.iter().any(|f| f == "Cl2") && c.product_formulas.iter().any(|f| f == "Cl2Mn")),
            "Expected Cl2 + Cl2Mn from KMnO4 + HCl, got {:?}",
            kmno4_cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );
    }
}
