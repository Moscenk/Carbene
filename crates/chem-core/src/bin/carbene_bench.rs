//! Headless batch reaction evaluator CLI for `chem-core`.
//!
//! Subcommands:
//!   carbene_bench run --in <batch.jsonl> --out <results.jsonl> [--threads N]
//!   carbene_bench check-golden --golden <golden_suite.jsonl>

use chem_core::descriptors::{compute_summary, refresh_l1_overlays};
use chem_core::graph::{ChemGraph, DiagSeverity};
use chem_core::reactivity::evaluate_mixture_reactivity;
use chem_core::smiles::{parse_smiles, to_canonical_smiles};
use serde::{Deserialize, Serialize};
use std::env;
use std::fs::File;
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::time::Instant;

#[derive(Debug, Clone, Deserialize)]
struct BenchInputs {
    reactants: Vec<String>,
    #[serde(default)]
    reactant_titles: Vec<String>,
    #[serde(default = "default_solvent")]
    solvent: String,
    #[serde(default = "default_temp_k")]
    temp_k: f64,
    #[serde(default)]
    stoich: Vec<String>,
}

fn default_solvent() -> String {
    "neat".to_string()
}

fn default_temp_k() -> f64 {
    298.15
}

#[derive(Debug, Clone, Deserialize)]
struct BenchCase {
    case_id: String,
    #[serde(default = "default_bucket")]
    bucket: String,
    inputs: BenchInputs,
    #[serde(default)]
    expected_reacts: Option<bool>,
}

fn default_bucket() -> String {
    "unknown".to_string()
}

#[derive(Debug, Clone, Serialize)]
struct RustBenchOutput {
    stage1_hit: bool,
    confidence_tier: String,
    reaction_class: Option<String>,
    confidence: f64,
    delta_g_kj: Option<f64>,
    delta_g_dagger_kj: Option<f64>,
    warnings: Vec<String>,
    valence_errors: Vec<String>,
    canonical_reactants: Vec<String>,
    formulas: Vec<String>,
    symmetry_ok: bool,
    curved_arrows_count: usize,
    elapsed_ms: f64,
}

#[derive(Debug, Clone, Serialize)]
struct BenchResultRecord {
    case_id: String,
    bucket: String,
    inputs: BenchInputsEcho,
    rust_output: RustBenchOutput,
    #[serde(skip_serializing_if = "Option::is_none")]
    expected_reacts: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
struct BenchInputsEcho {
    reactants: Vec<String>,
    reactant_titles: Vec<String>,
    solvent: String,
    temp_k: f64,
    stoich: Vec<String>,
}

fn eval_single_case(c: &BenchCase) -> BenchResultRecord {
    let t0 = Instant::now();
    let mut graphs: Vec<ChemGraph> = Vec::with_capacity(c.inputs.reactants.len());
    let mut valence_errors: Vec<String> = Vec::new();
    let mut canonical_reactants: Vec<String> = Vec::with_capacity(c.inputs.reactants.len());
    let mut formulas: Vec<String> = Vec::with_capacity(c.inputs.reactants.len());

    for (idx, smi) in c.inputs.reactants.iter().enumerate() {
        match parse_smiles(smi, format!("{}_{}", c.case_id, idx)) {
            Ok(mut g) => {
                let sum = refresh_l1_overlays(&mut g);
                for diag in &g.overlays.diagnostics {
                    if diag.severity == DiagSeverity::Error {
                        valence_errors.push(format!("reactant[{}] atom {}: {}", idx, diag.atom_id, diag.message));
                    }
                }
                canonical_reactants.push(to_canonical_smiles(&g));
                formulas.push(sum.formula);
                graphs.push(g);
            }
            Err(err) => {
                valence_errors.push(format!("reactant[{}] parse error ({}): {}", idx, smi, err));
                canonical_reactants.push(String::new());
                formulas.push(String::new());
            }
        }
    }

    let refs: Vec<&ChemGraph> = graphs.iter().collect();
    let report = evaluate_mixture_reactivity(&refs, &c.inputs.solvent, c.inputs.temp_k);

    let mut rev_refs = refs.clone();
    rev_refs.reverse();
    let rev_report = evaluate_mixture_reactivity(&rev_refs, &c.inputs.solvent, c.inputs.temp_k);
    let symmetry_ok = report.pathways.len() == rev_report.pathways.len()
        && report.pathways.first().map(|p| &p.reaction_class)
            == rev_report.pathways.first().map(|p| &p.reaction_class);

    let top = report.pathways.first();
    let is_kinetically_blocked = top
        .and_then(|p| p.kinetics.as_ref())
        .map(|k| k.kinetic_verdict == "kinetically_blocked")
        .unwrap_or(false);
    let stage1_hit = top.is_some() && !is_kinetically_blocked;

    let conf: f64 = if !stage1_hit {
        0.0
    } else if report.confidence_tier == "high" {
        92.0
    } else {
        75.0
    };

    BenchResultRecord {
        case_id: c.case_id.clone(),
        bucket: c.bucket.clone(),
        inputs: BenchInputsEcho {
            reactants: c.inputs.reactants.clone(),
            reactant_titles: c.inputs.reactant_titles.clone(),
            solvent: c.inputs.solvent.clone(),
            temp_k: c.inputs.temp_k,
            stoich: c.inputs.stoich.clone(),
        },
        rust_output: RustBenchOutput {
            stage1_hit,
            confidence_tier: report.confidence_tier,
            reaction_class: top.map(|p| p.reaction_class.clone()),
            confidence: conf.clamp(0.0, 99.9),
            delta_g_kj: top.and_then(|p| p.delta_g_kj_mol),
            delta_g_dagger_kj: top.and_then(|p| p.kinetics.as_ref().map(|k| k.delta_g_dagger_kj_mol)),
            warnings: report.warnings,
            valence_errors,
            canonical_reactants,
            formulas,
            symmetry_ok,
            curved_arrows_count: report.curved_arrow_suggestions.len(),
            elapsed_ms: (t0.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0,
        },
        expected_reacts: c.expected_reacts,
    }
}

fn load_jsonl(path: &str) -> Result<Vec<BenchCase>, String> {
    let f = File::open(path).map_err(|e| format!("Failed to open {path}: {e}"))?;
    let reader = BufReader::new(f);
    let mut cases = Vec::new();
    for (line_no, line) in reader.lines().enumerate() {
        let l = line.map_err(|e| format!("IO error line {}: {e}", line_no + 1))?;
        let trimmed = l.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let parsed: BenchCase = serde_json::from_str(trimmed)
            .map_err(|e| format!("JSON parse error line {}: {e}", line_no + 1))?;
        cases.push(parsed);
    }
    Ok(cases)
}

fn run_batch(cases: &[BenchCase], threads: usize) -> Vec<BenchResultRecord> {
    let n_workers = threads.max(1).min(cases.len().max(1));
    if n_workers <= 1 || cases.len() < 4 {
        return cases.iter().map(eval_single_case).collect();
    }
    let chunk_size = (cases.len() + n_workers - 1) / n_workers;
    let chunks: Vec<&[BenchCase]> = cases.chunks(chunk_size).collect();
    let results: Vec<Vec<BenchResultRecord>> = std::thread::scope(|s| {
        let handles: Vec<_> = chunks
            .into_iter()
            .map(|chunk| s.spawn(move || chunk.iter().map(eval_single_case).collect::<Vec<_>>()))
            .collect();
        handles.into_iter().map(|h| h.join().expect("worker panicked")).collect()
    });
    results.into_iter().flatten().collect()
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        eprintln!("Usage:");
        eprintln!("  carbene_bench run --in <batch.jsonl> --out <results.jsonl> [--threads N]");
        eprintln!("  carbene_bench check-golden --golden <golden_suite.jsonl>");
        std::process::exit(2);
    }
    let cmd = args[1].as_str();
    match cmd {
        "run" => {
            let mut in_path = None;
            let mut out_path = None;
            let mut threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
            let mut i = 2;
            while i < args.len() {
                match args[i].as_str() {
                    "--in" if i + 1 < args.len() => {
                        in_path = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--out" if i + 1 < args.len() => {
                        out_path = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--threads" if i + 1 < args.len() => {
                        threads = args[i + 1].parse().unwrap_or(threads);
                        i += 2;
                    }
                    other => {
                        eprintln!("Unknown arg: {other}");
                        std::process::exit(2);
                    }
                }
            }
            let in_p = in_path.expect("--in is required");
            let out_p = out_path.expect("--out is required");
            let cases = load_jsonl(&in_p).expect("load_jsonl failed");
            let t0 = Instant::now();
            let results = run_batch(&cases, threads);
            let out_file = File::create(&out_p).expect("create out file");
            let mut writer = BufWriter::new(out_file);
            let mut sym_fail = 0usize;
            let mut val_err = 0usize;
            for r in &results {
                if !r.rust_output.symmetry_ok {
                    sym_fail += 1;
                }
                if !r.rust_output.valence_errors.is_empty() {
                    val_err += 1;
                }
                serde_json::to_writer(&mut writer, r).expect("serialize");
                writeln!(writer).expect("newline");
            }
            writer.flush().expect("flush");
            let _ = compute_summary(&ChemGraph::new("noop"));
            eprintln!(
                "carbene_bench(rust): processed {} cases in {:.2}s (threads={}, symmetry_failures={}, valence_errors={})",
                results.len(),
                t0.elapsed().as_secs_f64(),
                threads,
                sym_fail,
                val_err
            );
        }
        "check-golden" => {
            let mut golden_path = "benchmarks/golden_suite.jsonl".to_string();
            let mut i = 2;
            while i < args.len() {
                if args[i] == "--golden" && i + 1 < args.len() {
                    golden_path = args[i + 1].clone();
                    i += 2;
                } else {
                    i += 1;
                }
            }
            let cases = load_jsonl(&golden_path).expect("load golden failed");
            let results = run_batch(&cases, 4);
            let mut valence_errs = 0usize;
            let mut sym_errs = 0usize;
            for r in &results {
                if !r.rust_output.valence_errors.is_empty() {
                    valence_errs += 1;
                    eprintln!("VALENCE_ERR {} -> {:?}", r.case_id, r.rust_output.valence_errors);
                }
                if !r.rust_output.symmetry_ok {
                    sym_errs += 1;
                    eprintln!("SYM_ERR {}", r.case_id);
                }
            }
            println!(
                "{{\"total\":{},\"valence_errors\":{},\"symmetry_errors\":{}}}",
                results.len(),
                valence_errs,
                sym_errs
            );
            if valence_errs > 0 || sym_errs > 0 {
                std::process::exit(1);
            }
        }
        other => {
            eprintln!("Unknown subcommand: {other}");
            std::process::exit(2);
        }
    }
}
