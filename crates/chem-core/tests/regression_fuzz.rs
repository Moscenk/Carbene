//! Dual-metric & invariant gate over `benchmarks/golden_suite.jsonl` inside `cargo test -p chem-core`.

use chem_core::descriptors::refresh_l1_overlays;
use chem_core::graph::{ChemGraph, DiagSeverity};
use chem_core::reactivity::evaluate_mixture_reactivity;
use chem_core::smiles::parse_smiles;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct GoldenInputs {
    reactants: Vec<String>,
    solvent: String,
    temp_k: f64,
}

#[derive(Debug, Deserialize)]
struct GoldenCase {
    case_id: String,
    expected_reacts: bool,
    inputs: GoldenInputs,
}

#[test]
fn golden_suite_rust_invariants_and_order_symmetry() {
    let raw = include_str!("../../../benchmarks/golden_suite.jsonl");
    let mut total = 0usize;
    let mut neg_checked = 0usize;
    let mut neg_leaks = Vec::new();

    for (line_no, line) in raw.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let case: GoldenCase = serde_json::from_str(trimmed)
            .unwrap_or_else(|e| panic!("Bad JSON at golden line {}: {e}", line_no + 1));
        total += 1;

        let mut graphs: Vec<ChemGraph> = Vec::with_capacity(case.inputs.reactants.len());
        for (idx, smi) in case.inputs.reactants.iter().enumerate() {
            let mut g = parse_smiles(smi, format!("{}_{}", case.case_id, idx))
                .unwrap_or_else(|e| panic!("{} reactant[{}] SMILES parse failed ({}): {}", case.case_id, idx, smi, e));
            refresh_l1_overlays(&mut g);
            let errs: Vec<_> = g
                .overlays
                .diagnostics
                .iter()
                .filter(|d| d.severity == DiagSeverity::Error)
                .collect();
            assert!(
                errs.is_empty(),
                "{} reactant[{}] had valence errors: {:?}",
                case.case_id,
                idx,
                errs
            );
            graphs.push(g);
        }

        let refs: Vec<&ChemGraph> = graphs.iter().collect();
        let fwd = evaluate_mixture_reactivity(&refs, &case.inputs.solvent, case.inputs.temp_k);
        let mut rev_refs = refs.clone();
        rev_refs.reverse();
        let rev = evaluate_mixture_reactivity(&rev_refs, &case.inputs.solvent, case.inputs.temp_k);

        assert_eq!(
            fwd.pathways.len(),
            rev.pathways.len(),
            "{}: pathway count changed under reactant reversal ({} vs {})",
            case.case_id,
            fwd.pathways.len(),
            rev.pathways.len()
        );
        assert_eq!(
            fwd.pathways.first().map(|p| &p.reaction_class),
            rev.pathways.first().map(|p| &p.reaction_class),
            "{}: top pathway class changed under reactant reversal",
            case.case_id
        );

        for pw in &fwd.pathways {
            if let Some(dg) = pw.delta_g_kj_mol {
                assert!(
                    dg.is_finite() && dg.abs() <= 2000.0,
                    "{}: out-of-bounds delta_g_kj_mol = {}",
                    case.case_id,
                    dg
                );
            }
        }

        if !case.expected_reacts {
            neg_checked += 1;
            let active_hit = fwd.pathways.first().is_some_and(|p| {
                p.kinetics
                    .as_ref()
                    .map(|k| k.kinetic_verdict != "kinetically_blocked")
                    .unwrap_or(true)
            });
            if active_hit {
                neg_leaks.push(format!("{}:{:?}", case.case_id, fwd.pathways.first().map(|p| &p.reaction_class)));
            }
        }
    }

    assert!(total >= 35, "Expected at least 35 golden cases, found {total}");
    assert!(
        neg_leaks.is_empty(),
        "Negative rejection failures in Rust chem-core ({}/{}): {:?}",
        neg_leaks.len(),
        neg_checked,
        neg_leaks
    );
}
