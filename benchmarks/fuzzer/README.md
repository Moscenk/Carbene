# Carbene 5-Stage Automated Reaction Fuzzing & Golden Regression Pipeline

This directory implements the closed-loop fuzzing & quality gate pipeline for `chem-core` and Carbene's TypeScript reaction kernel:

1. **Stratified Sampler (`sampler.py`)** — Avoids uniform random noise over 567k compounds by sampling `40%` Tier-0 role-bucketed reagents, `35%` ORD/benchmark known-positive reactions, and `25%` 3–5 component perturbed mixtures:
   ```bash
   python benchmarks/fuzzer/sampler.py --count 120 --seed 42 --out benchmarks/fuzzer/.batch.jsonl
   ```
2. **Headless Batch Engines (`crates/chem-core/src/bin/carbene_bench.rs` & `run_ts_bench.ts`)** — Run both Rust (`cargo run -p chem-core --bin carbene_bench --offline -- run --in ... --out ...`) and the full-stack TS kernel headlessly, checking order symmetry (`A + B` vs `B + A`).
3. **Zero-Cost Hard Invariants (`invariants.py`)** — Filters numeric bounds (`0.0 <= confidence <= 99.9`, `|delta_g_kj| <= 2000`), SMILES validity, bare `[Al]`/`[B]` fragments, `Z25`/`Z45` atomic fallbacks, `;hydrate`, duplicate tails, and Stage 1/2 consistency before any network call:
   ```bash
   python benchmarks/fuzzer/invariants.py --in results.jsonl --fail-out inv_fail.jsonl --pass-out clean.jsonl
   ```
4. **Tiered Online Oracle (`online_oracle.py`)** — Matches ORD ground truth & NOAA CAMEO group matrix (L1), PubChem SDS Section 10 / Wikipedia RAG (L2), and optional `LLM-as-a-Judge` (`CARBENE_JUDGE_API_KEY`) strictly skipping `NO_LITERATURE` cases:
   ```bash
   python benchmarks/fuzzer/online_oracle.py --in clean.jsonl --out oracle.jsonl --offline
   ```
5. **Failure Clustering & Dual-Metric Golden Gate (`auto_triage_fix.py` & `crates/chem-core/tests/regression_fuzz.rs`)** — Clusters failures by `(suspected_module, root_cause_tag)` into `tests/fuzz_failures/` and enforces zero regression on both **Positive Recall** and **Negative Rejection Rate** across `benchmarks/golden_suite.jsonl`:
   ```bash
   python benchmarks/fuzzer/auto_triage_fix.py --gate
   ```
