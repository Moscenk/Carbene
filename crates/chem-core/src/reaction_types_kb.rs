//! Declarative Tier 1 Reaction Type Knowledge Base (`reaction_types_kb.rs`).
//!
//! Anchored on the **Rxn-INSIGHT** 10+1 Ugi BE/R-matrix reaction superclass
//! taxonomy, ordered by topological specificity (`order_priority`, inspired by
//! ReactionClassifier 2026), enriched with RXNO ontology IDs, RDChiral
//! stereochemistry policies, explicit stoichiometric byproducts, and
//! mandatory Tier 3 quantum/thermodynamic verification contracts (`eht_fmo` /
//! `gem` / `eht_fmo+gem`).
//!
//! Single source of truth: `public/data/kb/reactions/reaction_types.json`.
//! Zero `.unwrap()` in production code.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Embedded default declarative reaction type table (shared with frontend UI).
pub const DEFAULT_REACTION_TYPES_JSON: &str =
    include_str!("../../../public/data/kb/reactions/reaction_types.json");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RxnInsightClassDef {
    pub id: String,
    pub name_zh: String,
    pub name_en: String,
    pub short_circuit_rank: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ReactionConditionSpec {
    #[serde(default)]
    pub temp_k_range: Option<[f64; 2]>,
    #[serde(default)]
    pub catalyst_smarts: Option<String>,
    #[serde(default)]
    pub reagent_roles: Vec<String>,
    #[serde(default)]
    pub solvent_class: Option<String>,
    #[serde(default)]
    pub ph_range: Option<[f64; 2]>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ReactionTypeEntry {
    pub id: String,
    pub name_zh: String,
    pub name_en: String,
    #[serde(default)]
    pub rxno_id: Option<String>,
    pub rxn_insight_class: String,
    pub order_priority: u32,
    pub smirks: String,
    #[serde(default)]
    pub stoichiometry_byproducts: Vec<String>,
    pub stereo_policy: String,
    #[serde(default)]
    pub r_matrix_sig: Vec<String>,
    pub required_conditions: ReactionConditionSpec,
    /// `"eht_fmo"` | `"gem"` | `"eht_fmo+gem"`
    pub quantum_checks: String,
    #[serde(default)]
    pub atlas_id: Option<String>,
    pub example_equation: String,
    pub notes_zh: String,
    pub source: String,
    pub license: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReactionTypesKb {
    pub schema_version: String,
    pub taxonomy_backbone: String,
    pub priority_policy: String,
    pub classes: Vec<RxnInsightClassDef>,
    pub reactions: Vec<ReactionTypeEntry>,
}

impl ReactionTypesKb {
    /// Parse, validate, and sort a declarative reaction type table JSON payload.
    pub fn from_json_str(raw: &str) -> Result<Self, String> {
        let mut kb: Self = serde_json::from_str(raw)
            .map_err(|e| format!("Failed to parse reaction_types.json: {e}"))?;

        if kb.classes.len() != 11 {
            return Err(format!(
                "Expected 11 Rxn-INSIGHT (10+1) classes, found {}",
                kb.classes.len()
            ));
        }

        kb.classes.sort_by_key(|c| c.short_circuit_rank);
        let class_ids: HashSet<&str> = kb.classes.iter().map(|c| c.id.as_str()).collect();
        let mut seen_ids: HashSet<String> = HashSet::with_capacity(kb.reactions.len());

        for r in &kb.reactions {
            if r.id.trim().is_empty() {
                return Err("Reaction type entry has empty id".to_string());
            }
            if !seen_ids.insert(r.id.clone()) {
                return Err(format!("Duplicate reaction type id: {}", r.id));
            }
            if !class_ids.contains(r.rxn_insight_class.as_str()) {
                return Err(format!(
                    "Reaction '{}' references unknown rxn_insight_class '{}'",
                    r.id, r.rxn_insight_class
                ));
            }
            if !r.smirks.contains(">>") {
                return Err(format!(
                    "Reaction '{}' has invalid SMIRKS (missing '>>'): {}",
                    r.id, r.smirks
                ));
            }
            if !matches!(
                r.quantum_checks.as_str(),
                "eht_fmo" | "gem" | "eht_fmo+gem"
            ) {
                return Err(format!(
                    "Reaction '{}' has unsupported quantum_checks '{}'",
                    r.id, r.quantum_checks
                ));
            }
        }

        // Enforce topological specificity ordering (lower order_priority matches first).
        kb.reactions
            .sort_by(|a, b| a.order_priority.cmp(&b.order_priority).then_with(|| a.id.cmp(&b.id)));
        Ok(kb)
    }

    /// Filter reaction types by optional free-text query and/or Rxn-INSIGHT class ID.
    pub fn query<'a>(
        &'a self,
        query: &str,
        class_filter: Option<&str>,
    ) -> Vec<&'a ReactionTypeEntry> {
        let q = query.trim().to_lowercase();
        let cls = class_filter.map(str::trim).filter(|s| !s.is_empty() && *s != "all");
        self.reactions
            .iter()
            .filter(|r| {
                if let Some(c) = cls {
                    if r.rxn_insight_class != c {
                        return false;
                    }
                }
                if q.is_empty() {
                    return true;
                }
                r.name_zh.to_lowercase().contains(&q)
                    || r.name_en.to_lowercase().contains(&q)
                    || r.id.to_lowercase().contains(&q)
                    || r.smirks.to_lowercase().contains(&q)
                    || r.example_equation.to_lowercase().contains(&q)
                    || r.notes_zh.to_lowercase().contains(&q)
                    || r.rxno_id
                        .as_deref()
                        .map(|x| x.to_lowercase().contains(&q))
                        .unwrap_or(false)
            })
            .collect()
    }

    /// Exact lookup by reaction type ID.
    pub fn get_by_id(&self, id: &str) -> Option<&ReactionTypeEntry> {
        self.reactions.iter().find(|r| r.id == id)
    }
}

use std::sync::OnceLock;

static DEFAULT_KB_CACHE: OnceLock<Option<ReactionTypesKb>> = OnceLock::new();

/// Load the embedded default Carbene declarative reaction type knowledge base.
pub fn load_default_reaction_types_kb() -> Result<ReactionTypesKb, String> {
    ReactionTypesKb::from_json_str(DEFAULT_REACTION_TYPES_JSON)
}

/// Cached read-only reference to the embedded default Tier 1 reaction type table.
pub fn default_reaction_types_kb() -> Option<&'static ReactionTypesKb> {
    DEFAULT_KB_CACHE
        .get_or_init(|| load_default_reaction_types_kb().ok())
        .as_ref()
}

/// Map a Rust `GraphRxnCandidate` (`kind`, `label`) to its canonical Tier 1
/// `ReactionTypeEntry` so downstream solvers can inspect `order_priority`,
/// `rxn_insight_class`, and mandatory `quantum_checks` (`eht_fmo` / `gem` / `eht_fmo+gem`).
pub fn match_candidate_to_kb(kind: &str, label: &str) -> Option<&'static ReactionTypeEntry> {
    let kb = default_reaction_types_kb()?;
    let target_id = match kind {
        "pd_cross_coupling" => {
            if label.contains("Suzuki") {
                "suzuki_miyaura_coupling"
            } else {
                "buchwald_hartwig_amination"
            }
        }
        "diels_alder" => "diels_alder_cycloaddition",
        "dipolar_cycloaddition" => "huisgen_azide_alkyne_cycloaddition",
        "fischer_esterification" => "fischer_esterification",
        "ester_saponification" => "ester_saponification",
        "deprotection" => {
            if label.contains("BBr") || label.contains("脱甲基") {
                "bbr3_aryl_ether_demethylation"
            } else if label.contains("叔丁酯") {
                "tbu_ester_acid_deprotection"
            } else if label.contains("缩酮") || label.contains("缩醛") || label.contains("丙酮叉") {
                "acetal_ketal_acid_hydrolysis"
            } else if label.contains("硅醚") || label.contains("TBAF") {
                "silyl_ether_deprotection_tbaf"
            } else {
                "boc_acid_deprotection"
            }
        }
        "sear_substitution" => {
            if label.contains("卤代") || label.contains("溴代") || label.contains("氯代") {
                "eas_aromatic_halogenation"
            } else {
                "friedel_crafts_acylation"
            }
        }
        "heterocycle_formation" => {
            if label.contains("嘧啶") {
                "heterocycle_amidine_pyrimidine"
            } else {
                "heterocycle_hydrazine_pyrazole"
            }
        }
        "heteroaryl_halogenation" => "pocl3_heteroaryl_chlorination",
        "deoxyfluorination" => "dast_deoxyfluorination",
        "acyl_substitution" => {
            if label.contains("硅醚保护") {
                "alcohol_silyl_protection"
            } else if label.contains("酰氯") {
                "schotten_baumann_amidation"
            } else {
                "carboxylic_amide_coupling"
            }
        }
        "beckmann_rearrangement" => "beckmann_rearrangement",
        "sigmatropic_rearrangement" => "claisen_sigmatropic_rearrangement",
        "electron_transfer_redox" | "ionic_metathesis" | "amphoteric_redox" => {
            "inorg_nernst_gem_redox_displacement"
        }
        _ => return None,
    };
    kb.get_by_id(target_id)
}

/// Whether this reaction type requires EHT Frontier Molecular Orbital verification.
pub fn requires_fmo_check(entry: &ReactionTypeEntry) -> bool {
    entry.quantum_checks == "eht_fmo" || entry.quantum_checks == "eht_fmo+gem"
}

/// Whether this reaction type requires Gibbs Energy Minimization (GEM) verification.
pub fn requires_gem_check(entry: &ReactionTypeEntry) -> bool {
    entry.quantum_checks == "gem" || entry.quantum_checks == "eht_fmo+gem"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_reaction_types_kb_validates_and_covers_all_11_classes() {
        let kb = load_default_reaction_types_kb().expect("embedded reaction_types.json must parse");
        assert_eq!(kb.taxonomy_backbone, "rxn-insight-10+1");
        assert_eq!(kb.classes.len(), 11);
        assert!(kb.reactions.len() >= 30);

        for cls in &kb.classes {
            let hits = kb.query("", Some(&cls.id));
            assert!(
                !hits.is_empty(),
                "Rxn-INSIGHT class '{}' must have at least one curated reaction entry",
                cls.id
            );
        }

        // Verify strict ascending order_priority
        for w in kb.reactions.windows(2) {
            assert!(
                w[0].order_priority <= w[1].order_priority,
                "order_priority out of order: {} ({}) > {} ({})",
                w[0].id,
                w[0].order_priority,
                w[1].id,
                w[1].order_priority
            );
        }
    }

    #[test]
    fn query_and_quantum_verification_contract_work() {
        let kb = load_default_reaction_types_kb().expect("embedded KB must load");
        let suzuki = kb.get_by_id("suzuki_miyaura_coupling").expect("Suzuki must exist");
        assert_eq!(suzuki.rxn_insight_class, "cc_coupling");
        assert_eq!(suzuki.rxno_id.as_deref(), Some("RXNO:0000117"));
        assert!(requires_fmo_check(suzuki));
        assert!(requires_gem_check(suzuki));

        let rxno_hits = kb.query("RXNO:0000060", None);
        assert_eq!(rxno_hits.len(), 1);
        assert_eq!(rxno_hits[0].id, "diels_alder_cycloaddition");
    }
}
