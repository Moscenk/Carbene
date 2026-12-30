//! Pure-Rust Reaction Pipeline single source of truth (`reaction_pipeline/`).
//!
//! Consolidates:
//! - `kinetics_bep`: BEP + Eyring kinetic barrier estimator
//! - `byproducts`: byproduct auto-completion, residual decomposition, mild hallucination repair,
//!   inert alkane check, rearrangement plausibility, and TM complex detection
//! - `species_profiler`: O(N) species reactivity profiler & curved-arrow electron-flow proposer
//! - `solvent_advisor`: 4-stage optimal solvent recommender & solvent-reagent conflict inspector
//!   (strictly preserving `AGENTS.md` §1.3: strong oxidizing mineral acid/peroxide mixes → `neat`)
//! - `product_rewriter` & `product_rewriter_ops`: all 26 conserved product graph rewriters
//! - `mixture_eval`: single-call Layer 0–2 mixture reactivity funnel
//! - `verify`: closed-shell valence validation, multi-reactant atom/charge conservation audit

pub mod byproducts;
pub mod inorganic_general;
pub mod kinetics_bep;
pub mod mixture_eval;
pub mod organic_general_rewriter;
pub mod product_rewriter;
pub mod product_rewriter_ops;
pub mod solvent_advisor;
pub mod sandbox_core;
pub mod species_profiler;
pub mod stage2_scorer;
pub mod verify;

pub use sandbox_core::{
    check_edge_conservation_core, check_surface_passivation_core,
    compute_pressure_dg_correction_core, has_hyper_reactive_group_core,
    light_mode_to_default_wavelength_core, normalize_light_mode_core,
    normalize_sandbox_conditions_core, score_multi_pair_label_core,
    sum_side_elements_and_charge_core, try_classic_sandbox_channel_core, try_haber_bosch_core,
    try_lewis_adduct_core, try_thiosulfinate_alkaline_cleavage_core,
    wavelength_to_light_mode_core, SandboxChannelRequest, SandboxChannelResultCore,
    SandboxCondCore, SandboxNodeInputCore,
};

pub use stage2_scorer::{
    audit_unchanged_reactants_for_candidate_core, build_canonical_multiset_key_core,
    calibrate_candidate_confidence_core, check_candidate_excess_atoms_core,
    check_reaction_atom_balance_core, clamp_confidence_score_core, classify_simple_role_core,
    compute_condensed_phase_driving_correction_core, format_gem_equation_integer_core,
    has_invalid_bare_metal_fragment_core, is_multi_salt_metal_coordination_system_core,
    is_organic_carbon_graph_core, is_proton_transfer_graph_rewrite_core,
    map_sandbox_solvent_to_alpb_core, matches_rule_product_canonical_core,
    parse_ksp_precipitation_delta_g_core, solvent_to_reagent_smiles_core,
    validate_ml_candidate_smiles_hard_core, CalibrateConfidenceRequest, CondensedDrivingRequest,
    UnchangedReactantAuditRequest,
};

pub use inorganic_general::{
    deduce_general_inorganic_and_organic_rules_core, deduce_single_reactant_thermal_decomp_core,
    RuleConditionsInput, RuleDeductionOutputCore, RuleDeductionRequest, RuleNodeInput,
    RuleProductCore,
};

pub use byproducts::{
    auto_complete_small_byproducts_core, check_rearrangement_plausibility_core,
    decompose_residual_byproducts_core, has_transition_metal_coordination_complex,
    is_inert_unstrained_alkane_graph, try_auto_repair_mild_hallucination_core,
    AutoCompleteByproductsRequest, AutoCompleteByproductsResult, AutoRepairResult,
    DecomposeResidualResult, ExtractedByproductCore, MatchedByproductCore,
    RearrangementPlausibilityRequest, RearrangementPlausibilityResult, SmallByproductSpecCore,
};
pub use kinetics_bep::{
    build_kinetic_from_barrier_core, estimate_kinetic_barrier_bep_core, KineticAssessmentCore,
};
pub use mixture_eval::{
    evaluate_mixture_reactivity_core, MixtureEvalRequest, MixtureReactivityReportCore,
    PrecatalystStepCore, PropertyPathwayCore, Stage1GateVerdictCore,
};
pub use product_rewriter::{
    build_enhanced_proton_transfer_products, build_full_ion_pair_graph,
    build_ionic_precipitation_products, build_standard_small_graph, finalize_and_validate_graph,
    has_isocyanate_group, PathwayProductSpecCore, ProductRewriteEnvelope,
};
pub use product_rewriter_ops::{
    build_acyl_substitution_products, build_alkene_addition_products,
    build_alkene_epoxidation_products, build_aromatic_halogenation_products,
    build_aromatic_sulfonation_products, build_carbonyl_addition_products,
    build_carbonyl_reduction_products, build_complex_hydride_reduction_products,
    build_diels_alder_products, build_grignard_addition_products, build_halogen_azide_products,
    build_hydride_quench_products, build_inorganic_halide_hydrolysis_products,
    build_inorganic_redox_products, build_isocyanate_addition_products,
    build_michael_addition_products, build_selective_alcohol_oxidation_products,
    build_sn2_products, build_thermal_decarboxylation_products,
    build_vilsmeier_amide_activation_products,
};
pub use solvent_advisor::{
    inspect_solvent_reagent_conflicts_core, recommend_optimal_solvent_core,
    SolventAlternativeCore, SolventConflictReportCore, SolventConflictRequest, SolventRecCore,
    SolventRecRequest,
};
pub use species_profiler::{
    build_proton_transfer_products_core, profile_species_batch_core, profile_species_full_core,
    propose_curved_arrows_core, CurvedArrowSuggestionCore, ProfilerNodeInput,
    ProtonTransferRequest, ReactiveSiteCore, SpeciesReactivityProfileCore,
};
pub use verify::{
    audit_reaction_conservation, solve_positive_stoich_balance,
    validate_closed_shell_graph_valence, ConservationAuditResult, StoichBalanceResult,
    ValenceCheckResult,
};
