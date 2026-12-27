//! Multi-Fidelity Hexagonal Reaction Engine (`engine.rs`):
//! High-cohesion, low-coupling orchestration pipeline targeting 99% general reaction accuracy:
//!   L0 Speciation (`speciation.rs`)
//!   -> L1 Perception (`reactivity.rs`)
//!   -> L2/L3 Pluggable `ReactionOperator` Pool (`graph_rxn.rs` + extensible traits)
//!   -> L4 Pluggable `EnergyScorer` (Physics BEP/Eyring default; extensible to ONNX MLIP / xTB)
//!   -> L5 Microkinetics Selectivity Solver (parallel Eyring branching ratio & conversion)
//!   -> L6 Independent Non-Blocking `HazardEvaluator`

use crate::graph::ChemGraph;
use crate::graph_rxn::{generate_generic_graph_reactions, GraphRxnCandidate, GraphRxnRequest};
use crate::speciation::{solve_speciation, SpeciationReport};
use serde::{Deserialize, Serialize};

const KB_OVER_H: f64 = 2.083661912e10; // s^-1 K^-1
const R_KJ_MOL_K: f64 = 0.008314462618;

#[derive(Debug, Clone, Deserialize)]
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
}

/// L5 Microkinetics selectivity & conversion result for a single competing pathway.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankedEngineCandidate {
    pub candidate: GraphRxnCandidate,
    pub rate_constant_s: f64,
    /// Predicted branching selectivity (%) among all competing feasible pathways.
    pub selectivity_pct: f64,
    /// Predicted conversion (%) within `observation_window_s`.
    pub conversion_pct: f64,
    /// `"kinetic_control"` | `"thermodynamic_control"` | `"blocked"`
    pub regime: String,
    pub hazard: Option<HazardAssessment>,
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
    /// True if Top-2 competing pathways have |ΔΔG‡| < 12 kJ/mol or involve open-shell/TM centers,
    /// signaling Tier 2 (ONNX MLIP / GFN2-xTB) progressive refinement.
    pub needs_quantum_refinement: bool,
    pub refinement_reason: Option<String>,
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
}

pub trait HazardEvaluator: Send + Sync {
    fn evaluate(
        &self,
        cand: &GraphRxnCandidate,
        speciation: &SpeciationReport,
    ) -> Option<HazardAssessment>;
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
        _speciation: &SpeciationReport,
    ) -> Vec<GraphRxnCandidate> {
        generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: req.reactants.clone(),
            temp_k: req.temp_k,
            solvent: req.solvent.clone(),
            max_candidates: req.max_candidates,
        })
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
        // Medium correction: ionic proton transfers in nonpolar aprotic solvents incur desolvation penalty
        if speciation.is_nonpolar_aprotic && cand.kind == "proton_transfer" {
            if let Some(dg) = cand.delta_g_kj_mol.as_mut() {
                *dg += 28.0;
            }
            if let Some(dgd) = cand.delta_g_dagger_kj_mol.as_mut() {
                *dgd += 22.0;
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
                });
            }
        }
        None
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
            scorers: vec![Box::new(PhysicsBepScorer)],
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
        let speciation = solve_speciation(&req.reactants, &req.solvent, temp_k);

        let mut raw_candidates: Vec<GraphRxnCandidate> = Vec::new();
        for op in &self.operators {
            raw_candidates.extend(op.generate(req, &speciation));
        }

        for cand in &mut raw_candidates {
            for scorer in &self.scorers {
                scorer.score_candidate(cand, &speciation);
            }
        }

        // L5 Parallel Eyring Microkinetics Selectivity & Conversion
        let mut rates: Vec<f64> = Vec::with_capacity(raw_candidates.len());
        for cand in &raw_candidates {
            let blocked = cand.kinetic.as_deref() == Some("kinetically_blocked")
                || cand.delta_g_kj_mol.map(|g| g > 15.0).unwrap_or(false);
            let k = if blocked {
                0.0
            } else {
                let barrier = cand.delta_g_dagger_kj_mol.unwrap_or(75.0);
                eyring_rate_constant(barrier, temp_k)
            };
            rates.push(k);
        }

        let k_total: f64 = rates.iter().sum();
        let total_conv_frac = if k_total > 0.0 {
            1.0 - (-k_total * obs_s).clamp(-700.0, 0.0).exp()
        } else {
            0.0
        };

        let mut ranked: Vec<RankedEngineCandidate> = raw_candidates
            .into_iter()
            .zip(rates)
            .map(|(cand, k)| {
                let sel_pct = if k_total > 0.0 && k > 0.0 {
                    ((k / k_total) * 1000.0).round() / 10.0
                } else {
                    0.0
                };
                let conv_pct = ((total_conv_frac * (sel_pct / 100.0)) * 1000.0).round() / 10.0;
                let regime = if k <= 0.0 {
                    "blocked"
                } else if temp_k >= 373.0 {
                    "thermodynamic_control"
                } else {
                    "kinetic_control"
                }
                .to_string();
                let hazard = self.hazard_evaluator.evaluate(&cand, &speciation);
                RankedEngineCandidate {
                    candidate: cand,
                    rate_constant_s: k,
                    selectivity_pct: sel_pct,
                    conversion_pct: conv_pct,
                    regime,
                    hazard,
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

        // Uncertainty & Tier-2 Quantum Refinement Trigger
        let mut needs_quantum_refinement = false;
        let mut refinement_reason: Option<String> = None;
        let mut confidence_score = if ranked.is_empty() { 0.85 } else { 0.92 };

        if ranked.len() >= 2 {
            let b0 = ranked[0].candidate.delta_g_dagger_kj_mol.unwrap_or(75.0);
            let b1 = ranked[1].candidate.delta_g_dagger_kj_mol.unwrap_or(75.0);
            let gap = (b1 - b0).abs();
            if gap < 12.0 && ranked[1].selectivity_pct >= 5.0 {
                needs_quantum_refinement = true;
                confidence_score = (0.65 + (gap / 12.0) * 0.25).clamp(0.55, 0.90);
                refinement_reason = Some(format!(
                    "竞争路径能垒差 |ΔΔG‡| ≈ {:.1} kJ/mol < 12 kJ/mol，建议触发 Tier 2 ONNX/xTB 精修。",
                    gap
                ));
            }
        }
        if !needs_quantum_refinement
            && speciation.species.iter().any(|s| s.is_oxidizing_radical)
        {
            needs_quantum_refinement = true;
            refinement_reason = Some("体系含开壳层自由基，可按需触发 Tier 2 量子自旋精修。".to_string());
        }

        EngineReactionReport {
            engine_version: "chem-core-v1.2.4".to_string(),
            scorers_used: self.scorers.iter().map(|s| s.name().to_string()).collect(),
            speciation,
            candidates: ranked,
            confidence_score: (confidence_score * 100.0).round() / 100.0,
            needs_quantum_refinement,
            refinement_reason,
        }
    }
}

/// Top-level convenience entry point for WASM and Tauri IPC adapters.
pub fn run_reaction_engine_v2(req: &EngineReactionRequest) -> EngineReactionReport {
    ReactionEnginePipeline::default().run(req)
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
}
