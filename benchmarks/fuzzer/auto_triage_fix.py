#!/usr/bin/env python3
"""
Stage 4 & Stage 5: Failure Fingerprint Clustering + Dual-Metric Golden Regression Gate + Draft PR Triage.

Guardrails:
  - Ignores `NO_LITERATURE` verdicts (never invent chemical rules without evidence).
  - Clusters actionable failures into `tests/fuzz_failures/` by `(suspected_module, root_cause_tag)`
    and selects only Top 1-3 highest-impact root causes.
  - Runs the strict dual-metric golden regression gate (`positive_recall` AND `negative_rejection_rate`)
    across both Rust `cargo test -p chem-core` and full-stack TS `run_ts_bench.ts golden`.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
FUZZER_DIR = Path(__file__).resolve().parent
FAILURES_DIR = REPO_ROOT / "tests" / "fuzz_failures"
GOLDEN_SUITE = REPO_ROOT / "benchmarks" / "golden_suite.jsonl"
BASELINE_PATH = FUZZER_DIR / "golden_baseline.json"
NODE_DEFAULT = Path(r"C:\Program Files\Adobe\Adobe Photoshop 2026\node.exe")


def find_node() -> str:
    if NODE_DEFAULT.exists():
        return str(NODE_DEFAULT)
    return shutil.which("node") or "node"


def find_esbuild() -> str:
    pnpm_dir = REPO_ROOT / "node_modules" / ".pnpm"
    bin_name = "esbuild.exe" if os.name == "nt" else "esbuild"
    if pnpm_dir.exists():
        for d in pnpm_dir.iterdir():
            if not d.name.startswith("@esbuild+"):
                continue
            scope = d / "node_modules" / "@esbuild"
            if not scope.exists():
                continue
            for sub in scope.iterdir():
                for cand in (sub / bin_name, sub / "bin" / bin_name):
                    if cand.exists():
                        return str(cand)
    return str(REPO_ROOT / "node_modules" / ".bin" / ("esbuild.cmd" if os.name == "nt" else "esbuild"))


def cluster_failures(input_paths: list[Path], top_n: int = 3) -> dict[str, Any]:
    actionable: list[dict[str, Any]] = []
    clusters: dict[tuple[str, str], list[dict[str, Any]]] = {}

    for p in input_paths:
        if not p.exists():
            continue
        for line in p.read_text(encoding="utf-8").splitlines():
            t = line.strip()
            if not t:
                continue
            row = json.loads(t)
            v = row.get("oracle_verdict") or {}
            status = v.get("status", "")
            if status in ("PASS", "NO_LITERATURE", ""):
                continue
            actionable.append(row)
            key = (str(v.get("suspected_module") or "Unknown"), str(v.get("root_cause_tag") or "unknown"))
            clusters.setdefault(key, []).append(row)

    FAILURES_DIR.mkdir(parents=True, exist_ok=True)
    ts = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
    if actionable:
        out_jsonl = FAILURES_DIR / f"failures_{ts}.jsonl"
        out_jsonl.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in actionable), encoding="utf-8")

    ranked = sorted(clusters.items(), key=lambda kv: (-len(kv[1]), kv[0][0], kv[0][1]))
    top_clusters = ranked[:top_n]

    summary_lines = [
        "# Carbene Fuzz Failure Triage Summary",
        "",
        f"- Actionable failures clustered: **{len(actionable)}** across **{len(clusters)}** distinct `(module, root_cause_tag)` fingerprints.",
        f"- Priority queue (Top {len(top_clusters)} systemic root causes):",
        "",
    ]
    for rank, ((mod, tag), items) in enumerate(top_clusters, start=1):
        sample = items[0]
        summary_lines.append(f"## {rank}. `{mod}` / `{tag}` ({len(items)} cases)")
        summary_lines.append(f"- Sample case: `{sample.get('case_id')}` (`{sample.get('bucket')}`)")
        summary_lines.append(f"- Reactants: `{sample.get('inputs', {}).get('reactants')}`")
        summary_lines.append(f"- Verdict: `{sample.get('oracle_verdict', {}).get('status')}` — {sample.get('oracle_verdict', {}).get('expected_behavior')}")
        summary_lines.append("")

    summary_path = FAILURES_DIR / "triage_summary.md"
    summary_path.write_text("\n".join(summary_lines), encoding="utf-8")
    return {
        "actionable_count": len(actionable),
        "cluster_count": len(clusters),
        "top_clusters": [
            {"module": m, "root_cause_tag": tag, "count": len(items), "sample_case_id": items[0].get("case_id")}
            for (m, tag), items in top_clusters
        ],
        "summary_path": str(summary_path),
    }


def run_dual_metric_gate(init_baseline: bool = False) -> int:
    print("[Gate 1/2] Running Rust `cargo test -p chem-core --offline`...")
    rust_res = subprocess.run(["cargo", "test", "-p", "chem-core", "--offline"], cwd=REPO_ROOT)
    if rust_res.returncode != 0:
        print("FAIL: Rust chem-core regression gate failed!", file=sys.stderr)
        return rust_res.returncode

    print("[Gate 2/2] Running full-stack TS dual-metric golden benchmark...")
    tmp_dir = REPO_ROOT / ".tmp-fuzz-gate"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    bundle_out = tmp_dir / "run_ts_bench.cjs"
    report_out = tmp_dir / "golden_report.json"
    try:
        esbuild_bin = find_esbuild()
        node_bin = find_node()
        subprocess.run(
            [
                esbuild_bin,
                str(FUZZER_DIR / "run_ts_bench.ts"),
                "--bundle",
                "--platform=node",
                f"--outfile={bundle_out}",
            ],
            cwd=REPO_ROOT,
            check=True,
        )
        bench_res = subprocess.run(
            [node_bin, str(bundle_out), "golden", "--golden", str(GOLDEN_SUITE), "--report", str(report_out)],
            cwd=REPO_ROOT,
        )
        if not report_out.exists():
            print("FAIL: golden report missing!", file=sys.stderr)
            return 1
        report = json.loads(report_out.read_text(encoding="utf-8"))
        pos_recall = float(report["positive_recall"])
        neg_reject = float(report["negative_rejection_rate"])
        print(
            f"Dual-Metric Result: positive_recall={pos_recall:.4f} ({report['positive_passed']}/{report['positive_total']}), "
            f"negative_rejection_rate={neg_reject:.4f} ({report['negative_rejected']}/{report['negative_total']}), "
            f"symmetry_rate={report['symmetry_rate']:.4f}"
        )

        if init_baseline or not BASELINE_PATH.exists():
            baseline = {
                "positive_recall": pos_recall,
                "negative_rejection_rate": neg_reject,
                "symmetry_rate": report["symmetry_rate"],
                "total": report["total"],
            }
            BASELINE_PATH.write_text(json.dumps(baseline, indent=2) + "\n", encoding="utf-8")
            print(f"Saved golden baseline -> {BASELINE_PATH}")

        baseline = json.loads(BASELINE_PATH.read_text(encoding="utf-8"))
        if pos_recall + 1e-6 < float(baseline["positive_recall"]):
            print(
                f"FAIL: Positive recall regressed ({pos_recall:.4f} < baseline {baseline['positive_recall']:.4f})!",
                file=sys.stderr,
            )
            return 1
        if neg_reject + 1e-6 < float(baseline["negative_rejection_rate"]):
            print(
                f"FAIL: Negative rejection rate regressed ({neg_reject:.4f} < baseline {baseline['negative_rejection_rate']:.4f})!",
                file=sys.stderr,
            )
            return 1
        return bench_res.returncode
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Carbene Stage 4-5 Failure Clustering & Dual-Metric Regression Gate")
    parser.add_argument("--triage", nargs="*", default=[], help="Failure / oracle JSONL paths to cluster")
    parser.add_argument("--top", type=int, default=3, help="Top N systemic root causes to prioritize")
    parser.add_argument("--gate", action="store_true", help="Run dual-metric golden regression gate")
    parser.add_argument("--init-baseline", action="store_true", help="Update golden_baseline.json on --gate")
    args = parser.parse_args()

    if args.triage:
        res = cluster_failures([Path(p) for p in args.triage], top_n=args.top)
        print(json.dumps(res, ensure_ascii=False, indent=2))

    if args.gate:
        rc = run_dual_metric_gate(init_baseline=args.init_baseline)
        raise SystemExit(rc)


if __name__ == "__main__":
    main()
