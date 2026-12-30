//! Core pure-Rust chemistry kernel (`chem-core`): BE-matrix reaction evaluator,
//! layered stereochemistry, 18-electron coordination checks, stoichiometry DAG,
//! flat CSR topology, SSSR/Hückel aromaticity, SMILES/Kekulization, CIP (R/S, E/Z),
//! ECFP4/VF2/SMARTS, 2D SDG, tautomer canonicalization, 3D UFF minimizer,
//! 3D->2D wedge projection, Chair/Haworth/Fischer/Newman/Sawhorse projections,
//! LaTeX chemnum, organic superatoms, clipboard SVG roundtrip, NMR/IR, CDXML, and Workstation.

pub mod adcr;
pub mod be_matrix;
pub mod cdxml;
pub mod cip;
pub mod conformer_3d;
pub mod coordination;
pub mod delocalized_pi;
pub mod descriptors;
pub mod elements;
pub mod engine;
pub mod export;
pub mod fingerprint;
pub mod formats;
pub mod fukui_enum;
pub mod gem;
pub mod graph;
pub mod graph_rxn;
pub mod isomers;
pub mod iupac;
pub mod kinetics_ode;
pub mod layout_2d;
pub mod macromol;
pub mod mixture;
pub mod orbitals;
pub mod physchem;
pub mod polymer;
pub mod projections;
pub mod pub_tools;
pub mod rings;
pub mod smarts;
pub mod smirks;
pub mod smiles;
pub mod speciation;
pub mod spectroscopy;
pub mod stereo;
pub mod stoich_dag;
pub mod tautomer;
pub mod topology;
pub mod reactivity;
pub mod reference_db;
pub mod workstation;

pub use adcr::{
    run_adcr_explore, select_adcr_active_atoms, AdcrActiveAtom, AdcrExploreRequest,
    AdcrExploreResult, AdcrNetworkEdge, AdcrNetworkNode,
};
pub use be_matrix::{
    apply_curved_arrows, CurvedArrowOp, ElectronSource, ElectronTarget, MechanismError,
    MechanismResult,
};
pub use cdxml::{export_cdxml, parse_cdxml, parse_v3000_molfile};
pub use cip::{assign_cip_labels, compare_cip_substituents, CipConfig, CipReport, EzConfig};
pub use conformer_3d::{
    generate_3d_conformer, generate_3d_conformers, Conformer3DReport, ConformerEnsembleItem,
};
pub use coordination::{
    evaluate_18e_rule, reconcile_coordination_after_reaction, CoordinationLayer, DativeBond,
    ElectronCountReport, MultiCenterGroup, MultiCenterKind,
};
pub use delocalized_pi::{
    analyze_delocalized_pi_core, aromatic_system_atom_ids, AromaticRingCore,
    DelocalizedPiCoreReport, LinearCumuleneCore, OpenShellClarCore, PiFormulaTermCore,
};
pub use kinetics_ode::{
    compute_condition_selectivity_map, solve_reaction_kinetics_ode, ConditionMapRequest,
    ConditionMapResult, KineticsChannelInput, KineticsOdeRequest, KineticsOdeResult,
    KineticsProductCurve,
};
pub use orbitals::{
    analyze_bimolecular_fmo, compute_eht_mo_grid, format_mo_grid_as_cube, pack_mo_grid_f32,
    solve_eht_orbitals, AtomOrbitalMetric, BimolecularFmoReport, EhtMoReport, FmoFrontierSite,
    MoAtomBohr, MoAtomContrib, MoLevelSummary, MoVolumetricGrid, WibergBondOrder,
};
pub use descriptors::{
    compute_ertl_tpsa, compute_extended_descriptors, compute_gasteiger_charges,
    compute_gasteiger_charges_with_topo, compute_summary, compute_wildman_crippen_logp_mr,
    refresh_l1_overlays, ExtendedDescriptors, GraphSummary,
};
pub use elements::{element_by_num, element_by_symbol, ElementInfo};
pub use engine::{
    run_reaction_engine_v2, CoreGraphOperatorPool, DefaultHazardEvaluator, EnergyScorer,
    EngineReactionReport, EngineReactionRequest, EvidencePatch, HazardAssessment, HazardEvaluator,
    KlopmanSalemBreakdown, PhysicsBepScorer, RankedEngineCandidate, ReactionEnginePipeline,
    ReactionOperator, ReactionSession, ReactionSessionStepResult, SessionPhase, StepDirective,
    step_reaction_session,
};
pub use export::{
    embed_smart_png_metadata, export_acs_svg, export_latex_chemfig, extract_smart_png_metadata,
};
pub use fingerprint::{
    compute_morgan_ecfp4, compute_morgan_fingerprint, find_substruct_matches, has_substruct_match,
    FingerprintIndex, MorganFingerprint,
};
pub use formats::{export_xyz, parse_multi_sdf, parse_v2000_molfile, SdfBatchRow};
pub use fukui_enum::{
    build_aligned_reaction_complex_xyz, enumerate_fukui_candidates, expand_explicit_hydrogens,
    split_connected_components, AlignedComplexXyz, FukuiReactionCandidate,
};
pub use gem::{
    estimate_ion_volume_nm3, estimate_vbt_salt_thermo, eval_third_law_kj,
    hill_formula_from_elements, parse_formula_elements, solve_gem_lp_simplex, solve_inorganic_gem,
    synthesize_inorganic_smiles, GemProductEntry, GemReactantInput, GemSolveRequest,
    GemSolveResult, GemThermoSpecies, VbtIonSpec, VbtSaltEstimate, VbtSaltRequest,
};
pub use graph::{
    AtomNode, AtomOverlayCache, BondEdge, BondStereo, ChemGraph, ComputeSource, DiagSeverity,
    ValenceDiag,
};
pub use graph_rxn::{
    generate_generic_graph_reactions, generate_generic_graph_reactions_with_speciation,
    GraphRxnCandidate, GraphRxnRequest,
};
pub use speciation::{solve_speciation, CatalystActivationEvent, SpeciationReport, SpeciesState};
pub use iupac::{generate_iupac_name, IupacNameResult};
pub use isomers::{enumerate_constitutional_isomers_batch, IsomerBatchResponse, IsomerEntry};
pub use layout_2d::generate_2d_coords;
pub use mixture::{
    classify_mixture_pool, ClassifiedComponent, MixtureClassifyReport, MixtureClassifyRequest,
    MixtureNodeInput,
};
pub use physchem::{estimate_physchem, PhyschemEstimateResult};
pub use polymer::{
    analyze_polymer_sru, evaluate_polymer_reaction, expand_polymer_to_oligomer,
    fold_oligomer_back_to_polymer, orient_polymer_sru_2d, PolymerMeta, PolymerOligomerExpansion,
    PolymerProductSpec, PolymerReactionReport,
};
pub use projections::{
    convert_projection, project_3d_to_2d_with_wedges, Projection2DReport, ProjectionKind,
};
pub use pub_tools::{
    detect_contractible_groups, detect_contractible_groups_v2, expand_superatom,
    export_clipboard_svg_bundle, export_latex_chemnum, parse_clipboard_svg_bundle,
    ContractibleGroupHit, SuperatomContractOptions, SuperatomContractReport, SuperatomDefinition,
    SUPERATOM_LIBRARY,
};
pub use rings::{perceive_rings_and_aromaticity, RingInfo};
pub use smarts::{
    batch_smarts_match, detect_functional_groups, detect_functional_groups_with_ctx,
    find_smarts_matches, find_smarts_matches_with_ctx, find_smarts_matches_with_screen,
    parse_smarts, smarts_match, FunctionalGroupHit, MolScreeningProfile, SmartsPattern,
};
pub use smirks::{
    apply_smirks, apply_smirks_str, parse_smirks, ProductTemplate, ProductTemplateAtom,
    SmirksProductSet, SmirksTransform,
};
pub use smiles::{parse_smiles, to_canonical_smiles};
pub use spectroscopy::{
    compute_hose_code, predict_spectroscopy, C13Peak, H1Peak, IrBand, SpectroscopyPrediction,
};
pub use stereo::{
    reconcile_stereo_after_reaction, AxialConfig, AxialStereoConstraint, ChiralCenterConstraint,
    DoubleBondConfig, DoubleBondStereoConstraint, StereoLayer, StereoTransitionEvent,
    StereoTransitionKind, TetrahedralParity,
};
pub use stoich_dag::{
    recompute_stoich_dag, CanvasDocument, CanvasNode, ReactionEdge, StoichEntry,
};
pub use tautomer::{
    canonicalize_tautomer, normalize_functional_groups, strip_salts, TautomerResult,
};
pub use topology::{AdjEdge, MolTopology};
pub use reactivity::{
    estimate_kinetic_barrier_bep, evaluate_mixture_reactivity, profile_species,
    propose_curved_arrows, CurvedArrowProposal, KineticAssessment, MixtureReactivityReport,
    PropertyPathway, ReactiveSite, SpeciesReactivityProfile,
};
pub use reference_db::{
    all_ghs_profiles, all_ksp_entries, all_pka_anchors, all_standard_potentials,
    evaluate_ghs_hazards, predict_redox_cell, query_ksp_table, query_pka_anchors,
    query_standard_potentials, GhsHazardHit, GhsProfileEntry, KspEntry, PkaAnchorEntry,
    RedoxCellPrediction, StandardPotentialEntry,
};
pub use workstation::{analyze_molecule_workstation, WorkstationAnalysis};
