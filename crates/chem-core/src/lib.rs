//! Core pure-Rust chemistry kernel (`chem-core`): BE-matrix reaction evaluator,
//! layered stereochemistry, 18-electron coordination checks, stoichiometry DAG, and exports.

pub mod be_matrix;
pub mod coordination;
pub mod descriptors;
pub mod elements;
pub mod export;
pub mod formats;
pub mod graph;
pub mod stereo;
pub mod stoich_dag;

pub use be_matrix::{
    apply_curved_arrows, CurvedArrowOp, ElectronSource, ElectronTarget, MechanismError,
    MechanismResult,
};
pub use coordination::{
    evaluate_18e_rule, reconcile_coordination_after_reaction, CoordinationLayer, DativeBond,
    ElectronCountReport, MultiCenterGroup, MultiCenterKind,
};
pub use descriptors::{compute_gasteiger_charges, compute_summary, refresh_l1_overlays, GraphSummary};
pub use elements::{element_by_num, element_by_symbol, ElementInfo};
pub use export::{
    embed_smart_png_metadata, export_acs_svg, export_latex_chemfig, extract_smart_png_metadata,
};
pub use formats::{export_xyz, parse_multi_sdf, parse_v2000_molfile, SdfBatchRow};
pub use graph::{
    AtomNode, AtomOverlayCache, BondEdge, BondStereo, ChemGraph, ComputeSource, DiagSeverity,
    ValenceDiag,
};
pub use stereo::{
    reconcile_stereo_after_reaction, AxialConfig, AxialStereoConstraint, ChiralCenterConstraint,
    DoubleBondConfig, DoubleBondStereoConstraint, StereoLayer, StereoTransitionEvent,
    StereoTransitionKind, TetrahedralParity,
};
pub use stoich_dag::{
    recompute_stoich_dag, CanvasDocument, CanvasNode, ReactionEdge, StoichEntry,
};
