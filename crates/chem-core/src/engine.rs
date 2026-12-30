//! Multi-Fidelity Hexagonal Reaction Engine (`engine.rs`):
//! High-cohesion, low-coupling orchestration pipeline targeting 99% general reaction accuracy:
//!   L0 Speciation (`speciation.rs`)
//!   -> L1 Perception (`reactivity.rs`)
//!   -> L2/L3 Pluggable `ReactionOperator` Pool (`graph_rxn.rs` + extensible traits)
//!   -> L4 Pluggable `EnergyScorer` (Physics BEP/Eyring default; extensible to ONNX MLIP / xTB)
//!   -> L5 Microkinetics Selectivity Solver (parallel Eyring branching ratio & conversion)
//!   -> L6 Independent Non-Blocking `HazardEvaluator`

use crate::graph::ChemGraph;
use crate::graph_rxn::{
    generate_generic_graph_reactions_with_speciation, GraphRxnCandidate, GraphRxnRequest,
};
use crate::speciation::{solve_speciation, SpeciationReport};
use serde::{Deserialize, Serialize};

const KB_OVER_H: f64 = 2.083661912e10; // s^-1 K^-1
const R_KJ_MOL_K: f64 = 0.008314462618;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineReactionRequest {
    pub reactants: Vec<ChemGraph>,
    #[serde(default = "default_temp_k")]
    pub temp_k: f64,
    #[serde(default = "default_solvent")]
    pub solvent: String,
    #[serde(default = "default_obs_window_s")]
    pub observation_window_s: f64,
    #[serde(default = "default_max_candidates")]
    pub max_candidates: usize,
    #[serde(default = "default_true")]
    pub enable_cascade: bool,
}

fn default_true() -> bool {
    true
}

fn default_temp_k() -> f64 {
    298.15
}
fn default_solvent() -> String {
    "water".to_string()
}
fn default_obs_window_s() -> f64 {
    3600.0
}
fn default_max_candidates() -> usize {
    8
}

/// L6 Non-blocking hazard assessment attached to a candidate (never blocks product generation).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HazardAssessment {
    /// `"none"` | `"caution"` | `"high"` | `"extreme"`
    pub severity: String,
    pub category: String,
    pub message: String,
    pub estimated_exotherm_kj_mol: Option<f64>,
    #[serde(default)]
    pub ghs_codes: Vec<String>,
    #[serde(default)]
    pub nfpa_instability: Option<u8>,
    #[serde(default)]
    pub nfpa_special: Option<String>,
}

/// Two-term Klopman–Salem reactivity breakdown (electrostatic + FMO covalent + steric).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KlopmanSalemBreakdown {
    pub electrostatic_term_kj: f64,
    pub orbital_term_kj: f64,
    pub steric_term_kj: f64,
    pub total_score_kj: f64,
    /// `"electrostatic_hard"` | `"orbital_soft"` | `"mixed"`
    pub hard_soft_regime: String,
}

/// L5 Microkinetics selectivity & conversion result for a single competing pathway.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankedEngineCandidate {
    pub candidate: GraphRxnCandidate,
    pub rate_constant_s: f64,
    /// Estimated kinetic half-life in seconds (`ln(2)/k`), retaining sub-ms precision.
    pub half_life_seconds: Option<f64>,
    /// Barrier uncertainty σ (kJ/mol) propagated to selectivity interval.
    pub sigma_kj_mol: f64,
    /// Predicted branching selectivity (%) among all competing feasible pathways.
    pub selectivity_pct: f64,
    /// Lower bound of branching selectivity (%) under ±1σ barrier uncertainty propagation.
    pub selectivity_low_pct: f64,
    /// Upper bound of branching selectivity (%) under ±1σ barrier uncertainty propagation.
    pub selectivity_high_pct: f64,
    /// Predicted conversion (%) within `observation_window_s`.
    pub conversion_pct: f64,
    /// `"kinetic_control"` | `"thermodynamic_control"` | `"blocked"`
    pub regime: String,
    pub hazard: Option<HazardAssessment>,
    #[serde(default)]
    pub klopman_salem: Option<KlopmanSalemBreakdown>,
}

/// Unified multi-fidelity reaction engine report.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineReactionReport {
    pub engine_version: String,
    #[serde(default)]
    pub scorers_used: Vec<String>,
    pub speciation: SpeciationReport,
    pub candidates: Vec<RankedEngineCandidate>,
    /// Confidence score in [0.0, 1.0] based on barrier separation and conservation.
    pub confidence_score: f64,
    /// True if Top-2 competing pathways fall within 2σ uncertainty band (refuse dogmatic ranking).
    pub low_confidence_abstain: bool,
    /// True if Top-2 competing pathways have |ΔΔG‡| < 12 kJ/mol or involve open-shell/TM centers,
    /// signaling optional external DFT / electronic descriptor refinement.
    pub needs_quantum_refinement: bool,
    pub refinement_reason: Option<String>,
    /// Optional pure-Rust Klopman–Salem bimolecular FMO interaction analysis for the first reactant pair.
    #[serde(default)]
    pub fmo_analysis: Option<crate::orbitals::BimolecularFmoReport>,
}

// ============================================================================
// Hexagonal Ports (Traits) for High Cohesion & Low Coupling
// ============================================================================

pub trait ReactionOperator: Send + Sync {
    fn name(&self) -> &'static str;
    fn generate(
        &self,
        req: &EngineReactionRequest,
        speciation: &SpeciationReport,
    ) -> Vec<GraphRxnCandidate>;
}

pub trait EnergyScorer: Send + Sync {
    fn name(&self) -> &'static str;
    fn score_candidate(
        &self,
        cand: &mut GraphRxnCandidate,
        speciation: &SpeciationReport,
    );
    fn score_candidate_with_fmo(
        &self,
        cand: &mut GraphRxnCandidate,
        speciation: &SpeciationReport,
        _fmo: Option<&crate::orbitals::BimolecularFmoReport>,
    ) {
        self.score_candidate(cand, speciation);
    }
}

pub trait HazardEvaluator: Send + Sync {
    fn evaluate(
        &self,
        cand: &GraphRxnCandidate,
        speciation: &SpeciationReport,
    ) -> Option<HazardAssessment>;
    fn evaluate_with_reactants(
        &self,
        cand: &GraphRxnCandidate,
        speciation: &SpeciationReport,
        _reactants: &[ChemGraph],
    ) -> Option<HazardAssessment> {
        self.evaluate(cand, speciation)
    }
}

// ============================================================================
// Default Built-in Implementations (Pure Rust, Platform-Agnostic)
// ============================================================================

pub struct CoreGraphOperatorPool;

impl ReactionOperator for CoreGraphOperatorPool {
    fn name(&self) -> &'static str {
        "chem-core-graph-rxn-pool"
    }

    fn generate(
        &self,
        req: &EngineReactionRequest,
        speciation: &SpeciationReport,
    ) -> Vec<GraphRxnCandidate> {
        generate_generic_graph_reactions_with_speciation(
            &GraphRxnRequest {
                reactants: req.reactants.clone(),
                temp_k: req.temp_k,
                solvent: req.solvent.clone(),
                max_candidates: req.max_candidates,
            },
            speciation,
        )
    }
}

pub struct PhysicsBepScorer;

impl EnergyScorer for PhysicsBepScorer {
    fn name(&self) -> &'static str {
        "physics-bep-eyring-l4a"
    }

    fn score_candidate(
        &self,
        cand: &mut GraphRxnCandidate,
        speciation: &SpeciationReport,
    ) {
        let t = speciation.temp_k.clamp(100.0, 2500.0);
        // 1) Solution standard-state entropy correction (1 atm gas -> 1 M solution):
        //    ΔG°_corr = -Δn * RT * ln(24.465 * T / 298.15) ≈ +7.9 kJ/mol for 2 -> 1 association.
        if !speciation.is_anhydrous_or_neat || speciation.dielectric_eps >= 6.0 {
            let n_prod = cand.product_graphs.len() as i32;
            let n_react = 2i32;
            let delta_n = n_prod - n_react;
            if delta_n != 0 && matches!(cand.kind.as_str(), "lewis_adduct" | "nucleophilic_addition" | "diels_alder" | "e2_elimination") {
                let ss_kj = R_KJ_MOL_K * t * (24.465 * (t / 298.15)).ln();
                let corr = -(delta_n as f64) * ss_kj;
                if let Some(dg) = cand.delta_g_kj_mol.as_mut() {
                    *dg = ((*dg + corr) * 10.0).round() / 10.0;
                }
            }
        }

        // 2) Born/dielectric implicit solvation correction using L0a ε_r:
        //    Charge separation in nonpolar aprotic media (ε_r < 10) incurs desolvation penalty,
        //    while polar protic media stabilize ionic transition states.
        let born_factor = 1.0 - (1.0 / speciation.dielectric_eps.max(1.0));
        if speciation.is_nonpolar_aprotic && cand.kind == "proton_transfer" {
            let penalty = ((1.0 - born_factor) * 65.0).clamp(18.0, 35.0);
            if let Some(dg) = cand.delta_g_kj_mol.as_mut() {
                *dg = ((*dg + penalty) * 10.0).round() / 10.0;
            }
            if let Some(dgd) = cand.delta_g_dagger_kj_mol.as_mut() {
                *dgd = ((*dgd + penalty * 0.8) * 10.0).round() / 10.0;
            }
        } else if cand.kind == "sn2_substitution" && speciation.is_protic && speciation.water_activity >= 0.5 {
            // Protic H-bond cage moderately raises anionic SN2 barrier vs polar aprotic DMSO/DMF
            if let Some(dgd) = cand.delta_g_dagger_kj_mol.as_mut() {
                *dgd = ((*dgd + 6.0) * 10.0).round() / 10.0;
            }
        }
    }
}

pub struct FmoKlopmanSalemScorer;

impl EnergyScorer for FmoKlopmanSalemScorer {
    fn name(&self) -> &'static str {
        "fmo-klopman-salem-l4b"
    }

    fn score_candidate(
        &self,
        _cand: &mut GraphRxnCandidate,
        _speciation: &SpeciationReport,
    ) {
    }

    fn score_candidate_with_fmo(
        &self,
        cand: &mut GraphRxnCandidate,
        _speciation: &SpeciationReport,
        fmo: Option<&crate::orbitals::BimolecularFmoReport>,
    ) {
        let Some(report) = fmo else {
            return;
        };
        if !matches!(
            cand.kind.as_str(),
            "diels_alder"
                | "nucleophilic_addition"
                | "electrophilic_aromatic_substitution"
                | "lewis_adduct"
                | "fmo_polar_bond_formation"
        ) {
            return;
        }
        let min_gap = match (report.gap_a_to_b_ev, report.gap_b_to_a_ev) {
            (Some(a), Some(b)) => a.min(b),
            (Some(a), None) => a,
            (None, Some(b)) => b,
            (None, None) => return,
        };
        if let Some(dgd) = cand.delta_g_dagger_kj_mol.as_mut() {
            if min_gap <= 5.5 {
                let bonus = ((5.5 - min_gap) * 2.2).clamp(0.0, 8.0);
                *dgd = ((*dgd - bonus).max(5.0) * 10.0).round() / 10.0;
            } else if min_gap >= 10.5
                && matches!(
                    cand.kind.as_str(),
                    "diels_alder" | "electrophilic_aromatic_substitution"
                )
            {
                let penalty = ((min_gap - 10.5) * 2.5).clamp(0.0, 18.0);
                *dgd = ((*dgd + penalty) * 10.0).round() / 10.0;
            }
        }
    }
}

pub struct DefaultHazardEvaluator;

impl HazardEvaluator for DefaultHazardEvaluator {
    fn evaluate(
        &self,
        cand: &GraphRxnCandidate,
        speciation: &SpeciationReport,
    ) -> Option<HazardAssessment> {
        let exotherm = cand.delta_g_kj_mol.filter(|&dg| dg < -120.0);
        if let Some(ref msg) = cand.hazard_warning {
            let is_extreme = msg.contains("极高危")
                || msg.contains("爆炸")
                || msg.contains("致命剧毒")
                || cand.product_formulas.iter().any(|f| f == "Mn2O7" || f == "CHN" || f == "HCN");
            return Some(HazardAssessment {
                severity: if is_extreme { "extreme" } else { "high" }.to_string(),
                category: cand.kind.clone(),
                message: msg.clone(),
                estimated_exotherm_kj_mol: exotherm,
                ghs_codes: Vec::new(),
                nfpa_instability: Some(if is_extreme { 4 } else { 3 }),
                nfpa_special: None,
            });
        }
        if let Some(dg) = exotherm {
            if dg <= -250.0 && speciation.is_anhydrous_or_neat {
                return Some(HazardAssessment {
                    severity: "high".to_string(),
                    category: "strong_exotherm".to_string(),
                    message: format!(
                        "强放热失控警告：无溶剂/无水条件下估算反应放热 ΔG ≈ {:.1} kJ/mol，缺乏溶剂热容缓冲，易引发暴沸、喷溅或热失控，建议低温稀释操作。",
                        dg
                    ),
                    estimated_exotherm_kj_mol: Some(dg),
                    ghs_codes: vec!["H242".to_string()],
                    nfpa_instability: Some(2),
                    nfpa_special: None,
                });
            }
        }
        None
    }

    fn evaluate_with_reactants(
        &self,
        cand: &GraphRxnCandidate,
        speciation: &SpeciationReport,
        reactants: &[ChemGraph],
    ) -> Option<HazardAssessment> {
        let base = self.evaluate(cand, speciation);
        let ghs_hits = crate::reference_db::evaluate_ghs_hazards(reactants, &speciation.solvent);
        let top_ghs = ghs_hits.into_iter().max_by_key(|h| match h.severity.as_str() {
            "extreme" => 3,
            "high" => 2,
            _ => 1,
        });
        match (base, top_ghs) {
            (Some(mut b), Some(g)) => {
                if b.ghs_codes.is_empty() {
                    b.ghs_codes = g.ghs_codes;
                }
                if g.nfpa_instability > b.nfpa_instability.unwrap_or(0) {
                    b.nfpa_instability = Some(g.nfpa_instability);
                }
                if b.nfpa_special.is_none() {
                    b.nfpa_special = g.nfpa_special;
                }
                if g.severity == "extreme" {
                    b.severity = "extreme".to_string();
                }
                Some(b)
            }
            (Some(b), None) => Some(b),
            (None, Some(g)) => Some(HazardAssessment {
                severity: g.severity,
                category: g.category,
                message: g.message_zh,
                estimated_exotherm_kj_mol: cand.delta_g_kj_mol.filter(|&dg| dg < -120.0),
                ghs_codes: g.ghs_codes,
                nfpa_instability: Some(g.nfpa_instability),
                nfpa_special: g.nfpa_special,
            }),
            (None, None) => None,
        }
    }
}

// ============================================================================
// L5 Microkinetics Selectivity Solver & Pipeline Orchestrator
// ============================================================================

fn eyring_rate_constant(delta_g_dagger_kj: f64, temp_k: f64) -> f64 {
    let t = temp_k.clamp(100.0, 2500.0);
    let exponent = (-delta_g_dagger_kj / (R_KJ_MOL_K * t)).clamp(-700.0, 60.0);
    KB_OVER_H * t * exponent.exp()
}

pub struct ReactionEnginePipeline {
    operators: Vec<Box<dyn ReactionOperator>>,
    scorers: Vec<Box<dyn EnergyScorer>>,
    hazard_evaluator: Box<dyn HazardEvaluator>,
}

impl Default for ReactionEnginePipeline {
    fn default() -> Self {
        Self {
            operators: vec![Box::new(CoreGraphOperatorPool)],
            scorers: vec![Box::new(PhysicsBepScorer), Box::new(FmoKlopmanSalemScorer)],
            hazard_evaluator: Box::new(DefaultHazardEvaluator),
        }
    }
}

impl ReactionEnginePipeline {
    pub fn add_operator(&mut self, op: Box<dyn ReactionOperator>) {
        self.operators.push(op);
    }

    pub fn add_scorer(&mut self, scorer: Box<dyn EnergyScorer>) {
        self.scorers.push(scorer);
    }

    pub fn run(&self, req: &EngineReactionRequest) -> EngineReactionReport {
        let temp_k = req.temp_k.clamp(100.0, 2500.0);
        let obs_s = req.observation_window_s.clamp(1.0, 86400.0 * 30.0);
        let mut speciation = solve_speciation(&req.reactants, &req.solvent, temp_k);

        let mut raw_candidates: Vec<GraphRxnCandidate> = Vec::new();
        let has_macromol = req.reactants.iter().any(crate::macromol::is_macromolecule);
        if has_macromol && req.reactants.len() >= 2 {
            speciation.notes.push("检测到超大分子（>48 原子），启用 QM/MM 局部活性区子图抽取与精确回接引擎。".to_string());
            raw_candidates.extend(crate::macromol::run_macromol_subgraph_reactions(req, |sub_req| {
                self.run(sub_req)
            }));
        } else {
            for op in &self.operators {
                raw_candidates.extend(op.generate(req, &speciation));
            }
        }

        let fmo_analysis = if req.reactants.len() >= 2
            && req.reactants[0].atoms.len() <= 48
            && req.reactants[1].atoms.len() <= 48
        {
            crate::orbitals::analyze_bimolecular_fmo(&req.reactants[0], &req.reactants[1]).ok()
        } else {
            None
        };

        // L3 Policy-pruned 2-step cascade search on reactive step-1 intermediates
        if req.enable_cascade && !raw_candidates.is_empty() && req.reactants.len() >= 2 {
            let mut seen_sigs: std::collections::HashSet<String> = raw_candidates
                .iter()
                .map(|c| {
                    let mut fs = c.product_formulas.clone();
                    fs.sort();
                    fs.join("+")
                })
                .collect();
            let step1_snapshot: Vec<GraphRxnCandidate> = raw_candidates
                .iter()
                .filter(|c| {
                    c.kinetic.as_deref() != Some("kinetically_blocked")
                        && c.delta_g_kj_mol.unwrap_or(0.0) <= 5.0
                        && c.product_graphs.len() >= 1
                        && c.product_graphs.len() <= 3
                        && matches!(
                            c.kind.as_str(),
                            "nucleophilic_addition"
                                | "lewis_adduct"
                                | "electrophilic_addition"
                                | "sn2_substitution"
                        )
                })
                .take(2)
                .cloned()
                .collect();
            for c1 in step1_snapshot {
                if c1.product_graphs.len() < 2 {
                    continue;
                }
                let dg1 = c1.delta_g_kj_mol.unwrap_or(0.0);
                let b1 = c1.delta_g_dagger_kj_mol.unwrap_or(75.0);
                let step2 = generate_generic_graph_reactions_with_speciation(
                    &GraphRxnRequest {
                        reactants: c1.product_graphs.clone(),
                        temp_k,
                        solvent: req.solvent.clone(),
                        max_candidates: 2,
                    },
                    &speciation,
                );
                for mut c2 in step2 {
                    let dg2 = c2.delta_g_kj_mol.unwrap_or(0.0);
                    let b2 = c2.delta_g_dagger_kj_mol.unwrap_or(99.0);
                    if dg2 >= -5.0 || b2 > 115.0 {
                        continue;
                    }
                    let mut sigs = c2.product_formulas.clone();
                    sigs.sort();
                    let sig = sigs.join("+");
                    if seen_sigs.contains(&sig) {
                        continue;
                    }
                    seen_sigs.insert(sig);
                    c2.kind = format!("{}_cascade", c1.kind);
                    c2.label = format!("{} → 级联{}", c1.label, c2.label);
                    c2.delta_g_kj_mol = Some(((dg1 + dg2) * 10.0).round() / 10.0);
                    c2.delta_g_dagger_kj_mol = Some((b1.max(dg1 + b2) * 10.0).round() / 10.0);
                    raw_candidates.push(c2);
                }
            }
        }

        for cand in &mut raw_candidates {
            for scorer in &self.scorers {
                scorer.score_candidate_with_fmo(cand, &speciation, fmo_analysis.as_ref());
            }
        }

        // Filter out severely endergonic & high-barrier dead-end nucleophilic additions
        // (e.g., neutral acids/sulfates covalently attacking pyridine rings or ketones).
        raw_candidates.retain(|c| {
            if c.kind == "nucleophilic_addition" {
                let dg = c.delta_g_kj_mol.unwrap_or(0.0);
                let dgd = c.delta_g_dagger_kj_mol.unwrap_or(0.0);
                if dg > 25.0 && dgd > 85.0 {
                    return false;
                }
            }
            true
        });

        // Precompute unified two-term Klopman–Salem descriptor breakdown
        let ks_base = fmo_analysis.as_ref().map(|fmo| {
            let eps = speciation.dielectric_eps.max(1.0);
            let q_a: f64 = req
                .reactants
                .first()
                .map(|g| g.atoms.iter().map(|a| a.formal_charge.abs() as f64).sum())
                .unwrap_or(0.0);
            let q_b: f64 = req
                .reactants
                .get(1)
                .map(|g| g.atoms.iter().map(|a| a.formal_charge.abs() as f64).sum())
                .unwrap_or(0.0);
            let q_prod = (q_a.max(0.15) * q_b.max(0.15)).min(4.0);
            // Electrostatic Coulomb term scaled by medium dielectric ε_r (negative = stabilizing)
            let elec_kj = -((q_prod * 180.0 / eps.sqrt()).clamp(0.5, 90.0) * 10.0).round() / 10.0;
            // FMO covalent term: 2 * (c_H * c_L * beta)^2 / max(|ΔE|, 1.2)
            let c_h = fmo.donor_top_sites.first().map(|s| s.weight).unwrap_or(0.25);
            let c_l = fmo.acceptor_top_sites.first().map(|s| s.weight).unwrap_or(0.25);
            let gap = fmo.dominant_gap_ev.unwrap_or(8.0).abs().max(1.2);
            let beta_sq = 420.0;
            let orb_kj = -(((2.0 * c_h * c_l * beta_sq) / gap).clamp(1.0, 95.0) * 10.0).round() / 10.0;
            let max_deg = req
                .reactants
                .iter()
                .take(2)
                .flat_map(|g| g.atoms.iter())
                .filter(|a| a.atomic_num == 6)
                .count()
                .min(24) as f64;
            let steric_kj = ((max_deg * 0.45).clamp(0.0, 12.0) * 10.0).round() / 10.0;
            let total = ((elec_kj + orb_kj + steric_kj) * 10.0).round() / 10.0;
            let hard_soft_regime = if elec_kj.abs() > orb_kj.abs() * 1.35 {
                "electrostatic_hard"
            } else if orb_kj.abs() > elec_kj.abs() * 1.35 {
                "orbital_soft"
            } else {
                "mixed"
            }
            .to_string();
            KlopmanSalemBreakdown {
                electrostatic_term_kj: elec_kj,
                orbital_term_kj: orb_kj,
                steric_term_kj: steric_kj,
                total_score_kj: total,
                hard_soft_regime,
            }
        });

        // L5 Parallel Eyring Microkinetics Selectivity, Reversibility Regime & ±1σ Uncertainty Propagation
        let mut rates: Vec<f64> = Vec::with_capacity(raw_candidates.len());
        let mut sigmas: Vec<f64> = Vec::with_capacity(raw_candidates.len());
        for cand in &raw_candidates {
            let blocked = cand.kinetic.as_deref() == Some("kinetically_blocked")
                || cand.delta_g_kj_mol.map(|g| g > 15.0).unwrap_or(false);
            let k = if blocked {
                0.0
            } else {
                let barrier = cand.delta_g_dagger_kj_mol.unwrap_or(75.0);
                eyring_rate_constant(barrier, temp_k)
            };
            let sigma = match cand.kind.as_str() {
                "proton_transfer" | "lewis_adduct" => 5.0,
                "sn2_substitution" | "e2_elimination" | "diels_alder" | "electrophilic_addition" => 10.0,
                _ => 14.0,
            };
            rates.push(k);
            sigmas.push(sigma);
        }

        let k_total: f64 = rates.iter().sum();
        let total_conv_frac = if k_total > 0.0 {
            1.0 - (-k_total * obs_s).clamp(-700.0, 0.0).exp()
        } else {
            0.0
        };

        let mut ranked: Vec<RankedEngineCandidate> = raw_candidates
            .into_iter()
            .enumerate()
            .map(|(idx, cand)| {
                let k = rates[idx];
                let sigma = sigmas[idx];
                let sel_pct = if k_total > 0.0 && k > 0.0 {
                    ((k / k_total) * 1000.0).round() / 10.0
                } else {
                    0.0
                };
                // Propagate ±1σ barrier uncertainty into competitive branching interval
                let (sel_low, sel_high) = if k_total > 0.0 && k > 0.0 {
                    let k_others = (k_total - k).max(0.0);
                    if k_others <= 0.0 {
                        (sel_pct, sel_pct)
                    } else {
                        let barrier = cand.delta_g_dagger_kj_mol.unwrap_or(75.0);
                        let k_lo = eyring_rate_constant(barrier + sigma, temp_k);
                        let k_hi = eyring_rate_constant((barrier - sigma).max(0.0), temp_k);
                        let lo = ((k_lo / (k_lo + k_others)) * 1000.0).round() / 10.0;
                        let hi = ((k_hi / (k_hi + k_others)) * 1000.0).round() / 10.0;
                        (lo.min(sel_pct), hi.max(sel_pct))
                    }
                } else {
                    (0.0, 0.0)
                };
                let conv_pct = ((total_conv_frac * (sel_pct / 100.0)) * 1000.0).round() / 10.0;
                let half_life_seconds = if k > 0.0 {
                    Some(std::f64::consts::LN_2 / k)
                } else {
                    None
                };
                // Determine kinetic vs thermodynamic control from physical reversibility (k_rev * obs_s)
                let regime = if k <= 0.0 {
                    "blocked"
                } else {
                    let barrier_fwd = cand.delta_g_dagger_kj_mol.unwrap_or(75.0);
                    let dg = cand.delta_g_kj_mol.unwrap_or(-20.0);
                    let barrier_rev = (barrier_fwd - dg).max(0.0);
                    let k_rev = eyring_rate_constant(barrier_rev, temp_k);
                    if dg.abs() < 45.0 && (k_rev * obs_s) >= 0.1 {
                        "thermodynamic_control"
                    } else {
                        "kinetic_control"
                    }
                }
                .to_string();
                let hazard = self.hazard_evaluator.evaluate_with_reactants(&cand, &speciation, &req.reactants);
                RankedEngineCandidate {
                    candidate: cand,
                    rate_constant_s: k,
                    half_life_seconds,
                    sigma_kj_mol: sigma,
                    selectivity_pct: sel_pct,
                    selectivity_low_pct: sel_low,
                    selectivity_high_pct: sel_high,
                    conversion_pct: conv_pct,
                    regime,
                    hazard,
                    klopman_salem: ks_base.clone(),
                }
            })
            .collect();

        // Sort by selectivity descending, then by delta_g ascending
        ranked.sort_by(|a, b| {
            b.selectivity_pct
                .partial_cmp(&a.selectivity_pct)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| {
                    a.candidate
                        .delta_g_kj_mol
                        .unwrap_or(1e9)
                        .partial_cmp(&b.candidate.delta_g_kj_mol.unwrap_or(1e9))
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
        });
        ranked.truncate(req.max_candidates.clamp(1, 24));

        // Uncertainty, Abstention & Refinement Trigger
        let mut needs_quantum_refinement = false;
        let mut low_confidence_abstain = false;
        let mut refinement_reason: Option<String> = None;
        let mut confidence_score = if ranked.is_empty() {
            0.85
        } else {
            let top_dg = ranked[0].candidate.delta_g_kj_mol.unwrap_or(0.0);
            let top_dgd = ranked[0].candidate.delta_g_dagger_kj_mol.unwrap_or(50.0);
            if top_dg > 10.0 || top_dgd > 100.0 {
                0.55
            } else if top_dg > 0.0 || top_dgd > 85.0 {
                0.72
            } else {
                0.92
            }
        };

        if ranked.len() >= 2 {
            let b0 = ranked[0].candidate.delta_g_dagger_kj_mol.unwrap_or(75.0);
            let b1 = ranked[1].candidate.delta_g_dagger_kj_mol.unwrap_or(75.0);
            let gap = (b1 - b0).abs();
            let sigma_eff = (ranked[0].sigma_kj_mol.hypot(ranked[1].sigma_kj_mol)).max(6.0);
            if gap < 2.0 * sigma_eff && ranked[1].selectivity_pct >= 5.0 {
                low_confidence_abstain = true;
            }
            if gap < 12.0 && ranked[1].selectivity_pct >= 5.0 {
                needs_quantum_refinement = true;
                confidence_score = (0.65 + (gap / 12.0) * 0.25).clamp(0.55, 0.90);
                refinement_reason = Some(format!(
                    "竞争路径能垒差 |ΔΔG‡| ≈ {:.1} kJ/mol < 2σ（±{:.1} kJ/mol），拒绝武断单点排序；需外部 DFT（ORCA/PySCF）或实验复核。",
                    gap, sigma_eff
                ));
            }
        }
        if !needs_quantum_refinement
            && speciation.species.iter().any(|s| s.is_oxidizing_radical)
        {
            needs_quantum_refinement = true;
            refinement_reason = Some("体系含开壳层自由基，可按需触发电子结构描述符或外部 DFT 自旋精修。".to_string());
        }

        EngineReactionReport {
            engine_version: concat!("chem-core-v", env!("CARGO_PKG_VERSION")).to_string(),
            scorers_used: self.scorers.iter().map(|s| s.name().to_string()).collect(),
            speciation,
            candidates: ranked,
            confidence_score: (confidence_score * 100.0).round() / 100.0,
            low_confidence_abstain,
            needs_quantum_refinement,
            refinement_reason,
            fmo_analysis,
        }
    }
}

/// Top-level convenience entry point for WASM and Tauri IPC adapters.
pub fn run_reaction_engine_v2(req: &EngineReactionRequest) -> EngineReactionReport {
    ReactionEnginePipeline::default().run(req)
}

// ============================================================================
// P3 Sans-I/O Progressive Refinement State Machine (`ReactionSession`)
// Pure synchronous state machine: host (Tauri IPC / Web Worker) executes
// external neural or DFT directives and feeds `EvidencePatch` back in.
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SessionPhase {
    Init,
    FastReady,
    NeuralRefined,
    QuantumRefined,
    Done,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum StepDirective {
    RunFastEngine,
    RunNeuralBarrier {
        candidate_indices: Vec<usize>,
        reason: String,
    },
    OfferExternalDft {
        candidate_indices: Vec<usize>,
        reason: String,
    },
    Complete,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidencePatch {
    pub source_name: String,
    pub candidate_index: usize,
    pub delta_g_dagger_kj_mol: Option<f64>,
    pub sigma_kj_mol: Option<f64>,
    pub delta_g_kj_mol: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionSession {
    req: EngineReactionRequest,
    phase: SessionPhase,
    report: Option<EngineReactionReport>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionSessionStepResult {
    pub session: ReactionSession,
    pub directive: StepDirective,
}

pub fn step_reaction_session(
    mut session: ReactionSession,
    patches: &[EvidencePatch],
) -> ReactionSessionStepResult {
    let directive = session.advance(patches);
    ReactionSessionStepResult { session, directive }
}

impl ReactionSession {
    pub fn new(req: EngineReactionRequest) -> Self {
        Self {
            req,
            phase: SessionPhase::Init,
            report: None,
        }
    }

    pub fn phase(&self) -> SessionPhase {
        self.phase
    }

    pub fn report(&self) -> Option<&EngineReactionReport> {
        self.report.as_ref()
    }

    /// Advance the Sans-I/O state machine with optional external evidence patches.
    pub fn advance(&mut self, patches: &[EvidencePatch]) -> StepDirective {
        match self.phase {
            SessionPhase::Init => {
                let rep = run_reaction_engine_v2(&self.req);
                let top_indices: Vec<usize> = (0..rep.candidates.len().min(3)).collect();
                let has_organic_covalent = rep.candidates.iter().any(|c| {
                    matches!(
                        c.candidate.kind.as_str(),
                        "sn2_substitution"
                            | "e2_elimination"
                            | "nucleophilic_addition"
                            | "electrophilic_addition"
                            | "diels_alder"
                            | "condensation_elimination"
                    )
                });
                self.report = Some(rep);
                self.phase = SessionPhase::FastReady;
                if has_organic_covalent && !top_indices.is_empty() {
                    StepDirective::RunNeuralBarrier {
                        candidate_indices: top_indices,
                        reason: "L4b-fast 有机共价路径可用，请求本地 Barrier-GNN 校准融合".to_string(),
                    }
                } else {
                    self.phase = SessionPhase::Done;
                    StepDirective::Complete
                }
            }
            SessionPhase::FastReady => {
                self.apply_evidence_patches(patches);
                self.phase = SessionPhase::NeuralRefined;
                if let Some(ref rep) = self.report {
                    if rep.low_confidence_abstain || rep.needs_quantum_refinement {
                        let top_indices: Vec<usize> = (0..rep.candidates.len().min(2)).collect();
                        return StepDirective::OfferExternalDft {
                            candidate_indices: top_indices,
                            reason: rep
                                .refinement_reason
                                .clone()
                                .unwrap_or_else(|| "竞争路径落入 2σ 不确定区间，建议用户显式触发外部 DFT 精修".to_string()),
                        };
                    }
                }
                self.phase = SessionPhase::Done;
                StepDirective::Complete
            }
            SessionPhase::NeuralRefined => {
                if !patches.is_empty() {
                    self.apply_evidence_patches(patches);
                    self.phase = SessionPhase::QuantumRefined;
                } else {
                    self.phase = SessionPhase::Done;
                }
                StepDirective::Complete
            }
            SessionPhase::QuantumRefined | SessionPhase::Done => {
                self.phase = SessionPhase::Done;
                StepDirective::Complete
            }
        }
    }

    fn apply_evidence_patches(&mut self, patches: &[EvidencePatch]) {
        let Some(ref mut rep) = self.report else {
            return;
        };
        if patches.is_empty() {
            return;
        }
        let temp_k = self.req.temp_k.clamp(100.0, 2500.0);
        let obs_s = self.req.observation_window_s.clamp(1.0, 86400.0 * 30.0);
        for p in patches {
            if !rep.scorers_used.contains(&p.source_name) {
                rep.scorers_used.push(p.source_name.clone());
            }
            if let Some(rc) = rep.candidates.get_mut(p.candidate_index) {
                if let Some(b_new) = p.delta_g_dagger_kj_mol {
                    let s_old = rc.sigma_kj_mol.max(2.0);
                    let s_new = p.sigma_kj_mol.unwrap_or(10.0).max(2.0);
                    let b_old = rc.candidate.delta_g_dagger_kj_mol.unwrap_or(75.0);
                    // Inverse-variance calibrated fusion
                    let w_old = 1.0 / (s_old * s_old);
                    let w_new = 1.0 / (s_new * s_new);
                    let fused = (b_old * w_old + b_new * w_new) / (w_old + w_new);
                    let s_fused = (1.0 / (w_old + w_new)).sqrt();
                    rc.candidate.delta_g_dagger_kj_mol = Some((fused * 10.0).round() / 10.0);
                    rc.sigma_kj_mol = (s_fused * 10.0).round() / 10.0;
                }
                if let Some(dg_new) = p.delta_g_kj_mol {
                    rc.candidate.delta_g_kj_mol = Some((dg_new * 10.0).round() / 10.0);
                }
            }
        }
        // Recompute L5 microkinetics rates & selectivity intervals after fusion
        let rates: Vec<f64> = rep
            .candidates
            .iter()
            .map(|rc| {
                if rc.regime == "blocked" {
                    0.0
                } else {
                    eyring_rate_constant(rc.candidate.delta_g_dagger_kj_mol.unwrap_or(75.0), temp_k)
                }
            })
            .collect();
        let k_total: f64 = rates.iter().sum();
        let total_conv_frac = if k_total > 0.0 {
            1.0 - (-k_total * obs_s).clamp(-700.0, 0.0).exp()
        } else {
            0.0
        };
        for (idx, rc) in rep.candidates.iter_mut().enumerate() {
            let k = rates[idx];
            rc.rate_constant_s = k;
            rc.half_life_seconds = if k > 0.0 {
                Some(std::f64::consts::LN_2 / k)
            } else {
                None
            };
            let sel = if k_total > 0.0 && k > 0.0 {
                ((k / k_total) * 1000.0).round() / 10.0
            } else {
                0.0
            };
            rc.selectivity_pct = sel;
            rc.conversion_pct = ((total_conv_frac * (sel / 100.0)) * 1000.0).round() / 10.0;
            let k_others = (k_total - k).max(0.0);
            if k_total > 0.0 && k > 0.0 && k_others > 0.0 {
                let b = rc.candidate.delta_g_dagger_kj_mol.unwrap_or(75.0);
                let k_lo = eyring_rate_constant(b + rc.sigma_kj_mol, temp_k);
                let k_hi = eyring_rate_constant((b - rc.sigma_kj_mol).max(0.0), temp_k);
                rc.selectivity_low_pct = (((k_lo / (k_lo + k_others)) * 1000.0).round() / 10.0).min(sel);
                rc.selectivity_high_pct = (((k_hi / (k_hi + k_others)) * 1000.0).round() / 10.0).max(sel);
            } else {
                rc.selectivity_low_pct = sel;
                rc.selectivity_high_pct = sel;
            }
        }
        rep.candidates.sort_by(|a, b| {
            b.selectivity_pct
                .partial_cmp(&a.selectivity_pct)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::descriptors::refresh_l1_overlays;
    use crate::smiles::parse_smiles;

    fn mk(id: &str, smi: &str) -> ChemGraph {
        let mut g = parse_smiles(smi, id).expect("valid smiles");
        g.perceive_implicit_h_and_lone_pairs();
        refresh_l1_overlays(&mut g);
        g
    }

    #[test]
    fn test_engine_v2_microkinetics_selectivity_sn2_e2() {
        let req = EngineReactionRequest {
            reactants: vec![mk("etbr", "CCBr"), mk("oh", "[OH-]")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            observation_window_s: 3600.0,
            max_candidates: 8,
            enable_cascade: true,
        };
        let rep = run_reaction_engine_v2(&req);
        assert!(rep.speciation.is_protic);
        assert!(rep.candidates.len() >= 2);
        let sum_sel: f64 = rep.candidates.iter().map(|c| c.selectivity_pct).sum();
        assert!(
            (sum_sel - 100.0).abs() <= 1.0,
            "Selectivities should sum to ~100%, got {}",
            sum_sel
        );
    }

    #[test]
    fn test_engine_v2_nonblocking_extreme_hazard_kmno4_h2so4() {
        let req = EngineReactionRequest {
            reactants: vec![
                mk("kmno4", "[O-][Mn](=O)(=O)=O.[K+]"),
                mk("h2so4", "OS(=O)(=O)O"),
            ],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            observation_window_s: 3600.0,
            max_candidates: 8,
            enable_cascade: true,
        };
        let rep = run_reaction_engine_v2(&req);
        assert!(rep.speciation.is_dehydrating_medium);
        assert!(!rep.candidates.is_empty());
        let top = &rep.candidates[0];
        assert!(top.candidate.product_formulas.contains(&"Mn2O7".to_string()));
        assert_eq!(
            top.hazard.as_ref().map(|h| h.severity.as_str()),
            Some("extreme")
        );
    }

    #[test]
    fn test_sans_io_reaction_session_and_inverse_variance_fusion() {
        let req = EngineReactionRequest {
            reactants: vec![mk("etbr", "CCBr"), mk("oh", "[OH-]")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            observation_window_s: 3600.0,
            max_candidates: 6,
            enable_cascade: true,
        };
        let mut session = ReactionSession::new(req);
        assert_eq!(session.phase(), SessionPhase::Init);
        let d1 = session.advance(&[]);
        assert_eq!(session.phase(), SessionPhase::FastReady);
        assert!(matches!(d1, StepDirective::RunNeuralBarrier { .. }));
        let target_kind = session.report().unwrap().candidates[0].candidate.kind.clone();
        let before_sigma = session.report().unwrap().candidates[0].sigma_kj_mol;
        let _d2 = session.advance(&[EvidencePatch {
            source_name: "onnx-barrier-gnn-l4b-calibrated".to_string(),
            candidate_index: 0,
            delta_g_dagger_kj_mol: Some(72.0),
            sigma_kj_mol: Some(10.0),
            delta_g_kj_mol: None,
        }]);
        let rep = session.report().unwrap();
        assert!(rep.scorers_used.iter().any(|s| s == "onnx-barrier-gnn-l4b-calibrated"));
        let fused_cand = rep
            .candidates
            .iter()
            .find(|c| c.candidate.kind == target_kind)
            .expect("fused candidate exists");
        assert!(fused_cand.sigma_kj_mol < before_sigma);
    }

    #[test]
    fn test_l0b_catalytic_hydrogenation_and_sear() {
        let req = EngineReactionRequest {
            reactants: vec![mk("c2h4", "C=C"), mk("h2", "[H][H]"), mk("pd", "[Pd]")],
            temp_k: 298.15,
            solvent: "protic_alcohol".to_string(),
            observation_window_s: 3600.0,
            max_candidates: 6,
            enable_cascade: true,
        };
        let rep = run_reaction_engine_v2(&req);
        assert!(rep.speciation.l0b_catalysts.iter().any(|c| c.mechanism_class == "hydrogenation_metal"));
        assert!(rep.candidates.iter().any(|c| c.candidate.product_formulas.contains(&"C2H6".to_string())));
    }

    #[test]
    fn test_fmo_scorer_and_azulene_cyclopropenyl_no_diels_alder() {
        let req = EngineReactionRequest {
            reactants: vec![mk("az", "c1ccc2cccc2cc1"), mk("cp", "C1=C[CH+]1")],
            temp_k: 298.15,
            solvent: "toluene".to_string(),
            observation_window_s: 3600.0,
            max_candidates: 6,
            enable_cascade: true,
        };
        let rep = run_reaction_engine_v2(&req);
        assert!(rep.scorers_used.iter().any(|s| s == "fmo-klopman-salem-l4b"));
        assert!(rep.fmo_analysis.is_some());
        let fmo = rep.fmo_analysis.as_ref().expect("fmo analysis present");
        assert_eq!(fmo.dominant_direction, "A_to_B");
        assert!(
            !rep.candidates.iter().any(|c| c.candidate.kind == "diels_alder"),
            "Azulene + cyclopropenyl cation must not fire Diels–Alder"
        );
        let kinds: Vec<&str> = rep.candidates.iter().map(|c| c.candidate.kind.as_str()).collect();
        assert!(
            rep.candidates.iter().any(|c| c.candidate.kind == "electrophilic_aromatic_substitution"),
            "Azulene + cyclopropenyl cation should emit FMO-guided SEAr, got kinds={:?}, formulas={:?}, fmo={:?}",
            kinds,
            rep.candidates.iter().map(|c| &c.candidate.product_formulas).collect::<Vec<_>>(),
            fmo.summary_zh
        );
    }
}
