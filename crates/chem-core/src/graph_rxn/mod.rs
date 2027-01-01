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

use std::collections::{HashMap, HashSet};
use serde::{Deserialize, Serialize};

use crate::descriptors::compute_summary;
use crate::graph::ChemGraph;
use crate::reactivity::{compute_atom_oxidation_states, profile_species};
use crate::smiles::to_canonical_smiles;
use crate::speciation::{solve_speciation, SpeciationReport};

pub(crate) mod helpers;
mod ch_acid_lewis;
mod ch_organic_polar;
mod ch_organic_functional;
mod ch_redox_inorganic;
mod ch_catalysis_general;

pub(crate) use helpers::check_element_and_charge_conservation;
use helpers::*;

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


pub(crate) struct PairCtx<'a> {
    pub(crate) reactants: &'a [ChemGraph],
    pub(crate) speciation: &'a SpeciationReport,
    pub(crate) temp_k: f64,
    pub(crate) is_nonpolar: bool,
    pub(crate) profiles: &'a [crate::reactivity::SpeciesReactivityProfile],
    pub(crate) aromatic_sets: &'a [HashSet<u32>],
    pub(crate) ox_state_maps: &'a [HashMap<u32, i32>],
    pub(crate) strong_acid_indices: &'a [usize],
    pub(crate) eht_cache: &'a std::cell::RefCell<Vec<Option<Option<crate::orbitals::EhtMoReport>>>>,
    pub(crate) i: usize,
    pub(crate) j: usize,
    pub(crate) donor_g: &'a ChemGraph,
    pub(crate) acceptor_g: &'a ChemGraph,
    pub(crate) donor_prof: &'a crate::reactivity::SpeciesReactivityProfile,
    pub(crate) acc_prof: &'a crate::reactivity::SpeciesReactivityProfile,
    pub(crate) acc_arom: &'a HashSet<u32>,
    pub(crate) donor_arom: &'a HashSet<u32>,
    pub(crate) orig_pair_sig: &'a str,
}

impl<'a> PairCtx<'a> {
    pub(crate) fn cached_eht(&self, idx: usize) -> Option<crate::orbitals::EhtMoReport> {
        {
            let cache = self.eht_cache.borrow();
            if let Some(Some(entry)) = cache.get(idx) {
                return entry.clone();
            }
        }
        let g = self.reactants.get(idx)?;
        let solved = crate::orbitals::solve_eht_orbitals_screening(g).ok();
        let mut cache = self.eht_cache.borrow_mut();
        if let Some(slot) = cache.get_mut(idx) {
            *slot = Some(solved.clone());
        }
        solved
    }

    pub(crate) fn cached_fmo(&self) -> Option<crate::orbitals::BimolecularFmoReport> {
        let ra = self.cached_eht(self.i)?;
        let rb = self.cached_eht(self.j)?;
        Some(crate::orbitals::analyze_bimolecular_fmo_from_reports(
            self.donor_g,
            self.acceptor_g,
            &ra,
            &rb,
        ))
    }
}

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
        // Unimolecular tetrahedral oxyanion collapse: R-C([O-])(LG)-R' -> R-C(=O)-R' + LG-
        for c_atom in &g.atoms {
            if !matches!(c_atom.atomic_num, 6 | 16) {
                continue;
            }
            let c_bonds: Vec<&crate::graph::BondEdge> = g
                .bonds
                .iter()
                .filter(|b| b.from == c_atom.id || b.to == c_atom.id)
                .collect();
            if c_bonds.len() < 3 || c_bonds.iter().any(|b| b.order >= 2) {
                continue;
            }
            let oxy_anion_bond = c_bonds.iter().find_map(|b| {
                let o_id = if b.from == c_atom.id { b.to } else { b.from };
                let oa = g.atoms.iter().find(|a| a.id == o_id)?;
                if oa.atomic_num == 8 && oa.formal_charge == -1 && oa.implicit_h == 0 && bond_degree(g, o_id) == 1 {
                    Some((b.id, o_id))
                } else {
                    None
                }
            });
            let Some((ox_bid, ox_id)) = oxy_anion_bond else { continue; };
            let lg_bond = c_bonds.iter().find_map(|b| {
                let l_id = if b.from == c_atom.id { b.to } else { b.from };
                if l_id == ox_id { return None; }
                let la = g.atoms.iter().find(|a| a.id == l_id)?;
                let is_hal = matches!(la.atomic_num, 17 | 35 | 53) && bond_degree(g, l_id) == 1;
                let is_acyloxy_o = la.atomic_num == 8 && la.implicit_h == 0 && g.bonds.iter().any(|ob| {
                    ob.id != b.id && (ob.from == l_id || ob.to == l_id) && {
                        let next_id = if ob.from == l_id { ob.to } else { ob.from };
                        g.atoms.iter().any(|na| na.id == next_id && matches!(na.atomic_num, 6 | 7))
                            && g.bonds.iter().any(|nb| nb.order >= 2 && (nb.from == next_id || nb.to == next_id))
                    }
                });
                if is_hal || is_acyloxy_o { Some((b.id, l_id)) } else { None }
            });
            let Some((lg_bid, lg_id)) = lg_bond else { continue; };
            let mut prod = g.clone();
            if let Some(ob) = prod.bonds.iter_mut().find(|b| b.id == ox_bid) {
                ob.order = 2;
            }
            if let Some(oa) = prod.atoms.iter_mut().find(|a| a.id == ox_id) {
                oa.formal_charge = 0;
            }
            prod.bonds.retain(|b| b.id != lg_bid);
            if let Some(la) = prod.atoms.iter_mut().find(|a| a.id == lg_id) {
                la.formal_charge = la.formal_charge.saturating_sub(1);
            }
            crate::descriptors::refresh_l1_overlays(&mut prod);
            let mut comps = crate::fukui_enum::split_connected_components(&prod);
            for comp in &mut comps {
                crate::descriptors::refresh_l1_overlays(comp);
            }
            if check_element_and_charge_conservation(&[g], &comps) {
                let formulas: Vec<String> = comps.iter().map(|c| compute_summary(c).formula).collect();
                let smiles_list: Vec<String> = comps.iter().map(to_canonical_smiles).collect();
                uni_out.push(GraphRxnCandidate {
                    kind: "tetrahedral_collapse".to_string(),
                    label: format!("四面体氧负离子塌缩消除（{} → {}）", compute_summary(g).formula, formulas.join(" + ")),
                    reactant_indices: [0, 0],
                    catalyst_indices: Vec::new(),
                    hazard_warning: None,
                    product_graph: prod,
                    product_graphs: comps,
                    product_formulas: formulas,
                    product_smiles: smiles_list,
                    delta_g_kj_mol: Some(-55.0),
                    delta_g_dagger_kj_mol: Some(35.0),
                    kinetic: Some("instantaneous".to_string()),
                });
                break;
            }
        }
        return uni_out;
    }

    let is_nonpolar = speciation.is_nonpolar_aprotic;

    let profiles: Vec<_> = reactants.iter().map(profile_species).collect();
    let aromatic_sets: Vec<HashSet<u32>> = reactants.iter().map(aromatic_atom_id_set).collect();
    let ox_state_maps: Vec<HashMap<u32, i32>> = reactants.iter().map(compute_atom_oxidation_states).collect();
    let eht_cache = std::cell::RefCell::new(vec![None; reactants.len()]);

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
            if speciation.inert_sulfur_blocked
                && (crate::speciation::is_elemental_sulfur_graph(donor_g)
                    || crate::speciation::is_elemental_sulfur_graph(acceptor_g))
            {
                continue;
            }
            let donor_prof = &profiles[i];
            let acc_prof = &profiles[j];
            let acc_arom = &aromatic_sets[j];
            let donor_arom = &aromatic_sets[i];
            let orig_pair_sig = canonical_pair_signature(donor_g, acceptor_g);

            let ctx = PairCtx {
                reactants,
                speciation,
                temp_k,
                is_nonpolar,
                profiles: &profiles,
                aromatic_sets: &aromatic_sets,
                ox_state_maps: &ox_state_maps,
                strong_acid_indices: &strong_acid_indices,
                eht_cache: &eht_cache,
                i,
                j,
                donor_g,
                acceptor_g,
                donor_prof,
                acc_prof,
                acc_arom,
                donor_arom,
                orig_pair_sig: &orig_pair_sig,
            };
            ch_acid_lewis::run(&ctx, &mut out, &mut seen_keys);
            ch_organic_polar::run(&ctx, &mut out, &mut seen_keys);
            ch_organic_functional::run(&ctx, &mut out, &mut seen_keys);
            ch_redox_inorganic::run(&ctx, &mut out, &mut seen_keys);
            ch_catalysis_general::run(&ctx, &mut out, &mut seen_keys);
        }
    }

    let kind_priority = |k: &str| -> u8 {
        match k {
            "pd_cross_coupling" | "catalytic_hydrogenation" | "nitro_reduction" | "electron_transfer_redox" | "acid_dehydration_redox" => 4,
            "sulfonylation" | "thionyl_chlorination" | "epoxide_ring_opening" | "isocyanate_addition" | "acyl_substitution" | "ester_saponification" | "deprotection" | "alcohol_oxidation" | "hydride_reduction" | "base_promoted_alkylation" | "sear_substitution" | "diels_alder" => 3,
            "sn2_substitution" | "e2_elimination" | "condensation_elimination" | "electrophilic_addition" | "nucleophilic_addition" | "esterification" | "epoxidation" | "solvolysis_halide_elimination" | "halide_hydrolysis" | "oxide_acidolysis" | "amphoteric_redox" | "redox_hydride_oxidant" | "thermal_oxidation" | "carbocation_capture" | "tetrahedral_collapse" | "fmo_polar_bond_formation" => 2,
            "proton_transfer" | "lewis_adduct" => 0,
            _ => 1,
        }
    };
    out.sort_by(|a, b| {
        let pa = kind_priority(&a.kind);
        let pb = kind_priority(&b.kind);
        if pa != pb && a.delta_g_kj_mol.unwrap_or(1e9) < -5.0 && b.delta_g_kj_mol.unwrap_or(1e9) < -5.0 {
            return pb.cmp(&pa);
        }
        let ga = a.delta_g_kj_mol.unwrap_or(1e9);
        let gb = b.delta_g_kj_mol.unwrap_or(1e9);
        ga.partial_cmp(&gb).unwrap_or(std::cmp::Ordering::Equal)
    });
    out.truncate(max_out);
    out
}


#[cfg(test)]
mod tests;
