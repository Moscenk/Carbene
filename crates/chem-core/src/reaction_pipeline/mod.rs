//! Pure-Rust Reaction Pipeline single source of truth (`reaction_pipeline/`).
//!
//! Consolidates:
//! - `verify`: closed-shell valence validation, multi-reactant atom/charge conservation audit,
//!   phantom-atom hallucination checks, and Stage 2 thermodynamic sanity gating.
//! - `solvent_advisor`: multi-reactant optimal solvent scoring & hard safety exclusions
//!   (strictly preserving `AGENTS.md` §1.3: strong oxidizing mineral acid/peroxide mixes → `neat`).

pub mod solvent_advisor;
pub mod verify;

pub use solvent_advisor::{recommend_optimal_solvent_core, SolventRecCore, SolventRecRequest};
pub use verify::{
    audit_reaction_conservation, solve_positive_stoich_balance,
    validate_closed_shell_graph_valence, ConservationAuditResult, StoichBalanceResult,
    ValenceCheckResult,
};
