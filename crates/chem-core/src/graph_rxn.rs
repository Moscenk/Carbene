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
use crate::fukui_enum::split_connected_components;
use crate::graph::{BondEdge, BondStereo, ChemGraph};
use crate::reactivity::{estimate_kinetic_barrier_bep, profile_species};
use crate::rings::perceive_rings_and_aromaticity;
use crate::smiles::to_canonical_smiles;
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
    /// `"diels_alder"` | `"condensation_elimination"`
    pub kind: String,
    pub label: String,
    pub reactant_indices: [usize; 2],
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

fn check_element_and_charge_conservation(reactants: &[&ChemGraph], products: &[ChemGraph]) -> bool {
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
        (1, 6, 1) => 413.0,
        (1, 7, 1) => 391.0,
        (1, 8, 1) => 463.0,
        (1, 9, 1) => 565.0,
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
        (17, 17, 1) => 243.0,
        (35, 35, 1) => 193.0,
        (53, 53, 1) => 151.0,
        (5, 7, 1) => 389.0,
        (5, 8, 1) => 515.0,
        (7, 13, 1) => 340.0,
        (8, 13, 1) => 420.0,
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

fn has_alkali_or_alkaline_earth(g: &ChemGraph) -> bool {
    g.atoms
        .iter()
        .any(|a| matches!(a.atomic_num, 3 | 11 | 12 | 19 | 20 | 37 | 38 | 55 | 56))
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

    // Case 1: Acyl substitution — C also bears a leaving group (Cl/Br/I) and het_id is -OH (from C=O)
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
            let bonus = halide_solvation_bonus_kj(lg_z) * 0.5;
            let delta_g = (((e_r - e_p) + bonus) * 10.0).round() / 10.0;
            let kin = estimate_kinetic_barrier_bep("substitution", delta_g, temp_k);
            out.push(GraphRxnCandidate {
                kind: "condensation_elimination".to_string(),
                label: format!("酰基亲核取代（{} + {}，加成→消除）", donor_g.id, acceptor_g.id),
                reactant_indices,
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
                    label: format!("缩合脱水成亚胺（{} + {}，加成→脱水）", donor_g.id, acceptor_g.id),
                    reactant_indices,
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

/// Generate conservation-verified, thermodynamically and kinetically ranked generic
/// graph reaction candidates directly in pure Rust (L1 -> L2 -> L3 closure).
pub fn generate_generic_graph_reactions(req: &GraphRxnRequest) -> Vec<GraphRxnCandidate> {
    let reactants = &req.reactants;
    if reactants.len() < 2 {
        return Vec::new();
    }
    let temp_k = req.temp_k.clamp(100.0, 2000.0);
    let max_out = req.max_candidates.clamp(1, 24);
    let solvent_lower = req.solvent.trim().to_ascii_lowercase();
    let is_nonpolar = matches!(solvent_lower.as_str(), "toluene" | "ccl4" | "dcm" | "hexane");

    let profiles: Vec<_> = reactants.iter().map(profile_species).collect();
    let aromatic_sets: Vec<HashSet<u32>> = reactants.iter().map(aromatic_atom_id_set).collect();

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

            // --- Channel A: Brønsted proton transfer ---
            if !is_nonpolar && !has_metal_atom(donor_g) && !has_metal_atom(acceptor_g) {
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
                                label: format!("质子转移（{} → {}）", donor_g.id, acceptor_g.id),
                                reactant_indices: [i, j],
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
            if !has_alkali_or_alkaline_earth(donor_g) && !has_alkali_or_alkaline_earth(acceptor_g) {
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
                            let dative_dh = -(typical_bde_kj(d_z, a_z, 1) * 0.28).clamp(55.0, 120.0);
                            let t_ds = 0.14 * temp_k;
                            let delta_g = ((dative_dh + t_ds) * 10.0).round() / 10.0;
                            let kin = estimate_kinetic_barrier_bep("addition", delta_g, temp_k);

                            out.push(GraphRxnCandidate {
                                kind: "lewis_adduct".to_string(),
                                label: format!("路易斯酸碱配位加合（{} → {}）", donor_g.id, acceptor_g.id),
                                reactant_indices: [i, j],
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

            // --- Channel C: Nucleophilic addition to polarized C=O / C=N / C≡N (+ L3 Step-2 Condensation) ---
            if !has_alkali_or_alkaline_earth(donor_g) && !has_alkali_or_alkaline_earth(acceptor_g) {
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
                        // only aldehydes/ketones or activated acyl halides (C(=O)X) are active electrophiles here.
                        let has_reson_donor_on_c = acceptor_g.bonds.iter().any(|ob| {
                            ob.order == 1 && (ob.from == c_id || ob.to == c_id) && {
                                let other = if ob.from == c_id { ob.to } else { ob.from };
                                other != het_id
                                    && acceptor_g
                                        .atoms
                                        .iter()
                                        .any(|a| a.id == other && matches!(a.atomic_num, 7 | 8))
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
                                label: format!("亲核加成（{} → {}）", donor_g.id, acceptor_g.id),
                                reactant_indices: [i, j],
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

            // --- Channel D: SN2 Nucleophilic Substitution (sp3 C-X, non-tertiary) ---
            if !has_metal_atom(donor_g) && !has_metal_atom(acceptor_g) {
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
                            let delta_g =
                                (((e_r - e_p) + solv_bonus + steric_pen + charge_sep_pen) * 10.0).round() / 10.0;
                            let kin = estimate_kinetic_barrier_bep("substitution", delta_g, temp_k);

                            out.push(GraphRxnCandidate {
                                kind: "sn2_substitution".to_string(),
                                label: format!("SN2 亲核取代（{} → {}）", donor_g.id, acceptor_g.id),
                                reactant_indices: [i, j],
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

            // --- Channel E: E2 β-Elimination (strong anionic base + β-H + C-X) ---
            if !has_metal_atom(donor_g) && !has_metal_atom(acceptor_g) {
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
                                    label: format!("E2 β-消除（{} + {}）", donor_g.id, acceptor_g.id),
                                    reactant_indices: [i, j],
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

                if is_hx || is_x2 {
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

                        let (mut product, map0, map1) = merge_pair_with_maps(donor_g, acceptor_g);
                        let (Some(&c1_id), Some(&c2_id)) = (map1.get(&c1.id), map1.get(&c2.id)) else {
                            continue;
                        };
                        if let Some(pb) = product.bonds.iter_mut().find(|b| {
                            (b.from == c1_id && b.to == c2_id) || (b.to == c1_id && b.from == c2_id)
                        }) {
                            pb.order -= 1;
                        }

                        if is_hx {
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
                        let dedup_key = format!("ea:{}", smiles_list.join("+"));
                        if !seen_keys.insert(dedup_key) {
                            continue;
                        }
                        let formulas: Vec<String> =
                            components.iter().map(|c| compute_summary(c).formula).collect();

                        let e_r = total_bond_energy_kj(donor_g) + total_bond_energy_kj(acceptor_g);
                        let e_p: f64 = components.iter().map(total_bond_energy_kj).sum();
                        let t_ds = 0.13 * temp_k;
                        let delta_g = (((e_r - e_p) + t_ds) * 10.0).round() / 10.0;
                        let kin = estimate_kinetic_barrier_bep("addition", delta_g, temp_k);

                        out.push(GraphRxnCandidate {
                            kind: "electrophilic_addition".to_string(),
                            label: format!("亲电加成（{} + {}）", donor_g.id, acceptor_g.id),
                            reactant_indices: [i, j],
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
                            let kin = estimate_kinetic_barrier_bep("cycloaddition", delta_g, temp_k);

                            out.push(GraphRxnCandidate {
                                kind: "diels_alder".to_string(),
                                label: format!("Diels–Alder [4+2] 环加成（{} + {}）", donor_g.id, acceptor_g.id),
                                reactant_indices: [i, j],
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
}
