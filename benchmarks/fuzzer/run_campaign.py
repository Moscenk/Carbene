#!/usr/bin/env python3
"""
Carbene One-Command Automated Fuzzer & Regression Campaign Runner (v2).

Examples:
  # Standard 200-case full-stack offline campaign (TS + Rust GEM CLI + 4-table oracle + MD/HTML reports)
  python benchmarks/fuzzer/run_campaign.py --count 200 --seed auto --mode full-stack

  # Fast replay of last run's failures + golden regression suite
  python benchmarks/fuzzer/run_campaign.py --replay-failures last --with-golden
"""

from __future__ import annotations

import argparse
import collections
import datetime
import html
import json
import os
import random
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
FUZZER_DIR = Path(__file__).resolve().parent
RUNS_DIR = REPO_ROOT / "benchmarks" / "runs"
LATEST_SUMMARY_JSON = RUNS_DIR / "latest_summary.json"
GOLDEN_JSONL = REPO_ROOT / "benchmarks" / "golden_suite.jsonl"
TS_BENCH_SRC = FUZZER_DIR / "run_ts_bench.ts"
TS_BENCH_BUNDLE = REPO_ROOT / ".tmp-test" / "run_ts_bench.cjs"


def _find_rust_cli(explicit: str | None) -> Path | None:
    if explicit:
        p = Path(explicit)
        return p if p.exists() else None
    exe_name = "carbene_engine_cli.exe" if os.name == "nt" else "carbene_engine_cli"
    candidates = [
        REPO_ROOT / "target" / "release" / exe_name,
        REPO_ROOT / "src-tauri" / "target" / "release" / exe_name,
        REPO_ROOT / "target" / "debug" / exe_name,
    ]
    for c in candidates:
        if c.exists():
            return c
    return None


def _find_kb_path(explicit: str | None) -> Path | None:
    if explicit:
        p = Path(explicit)
        return p if p.exists() else None
    for c in [
        REPO_ROOT / "carbene_core.sqlite",
        Path(r"D:\Carbene\data\kb\carbene_core.sqlite"),
        REPO_ROOT / "src-tauri" / "resources" / "kb" / "carbene_core.sqlite",
    ]:
        if c.exists():
            return c
    return None


def _find_esbuild_bin() -> str | None:
    bin_name = "esbuild.exe" if os.name == "nt" else "esbuild"
    pnpm_dir = REPO_ROOT / "node_modules" / ".pnpm"
    if pnpm_dir.exists():
        for entry in pnpm_dir.iterdir():
            if not entry.name.startswith("@esbuild+"):
                continue
            pkg_scope = entry / "node_modules" / "@esbuild"
            if not pkg_scope.exists():
                continue
            for sub in pkg_scope.iterdir():
                for cand in (sub / bin_name, sub / "bin" / bin_name):
                    if cand.exists():
                        return str(cand)
    local_bin = REPO_ROOT / "node_modules" / ".bin" / ("esbuild.cmd" if os.name == "nt" else "esbuild")
    if local_bin.exists():
        return str(local_bin)
    return shutil.which("esbuild")


def _node_cmd_prefix() -> list[str]:
    node = shutil.which("node")
    if node:
        return [node]
    pnpm = shutil.which("pnpm") or r"C:\Users\Moscenk\AppData\Local\pnpm\bin\pnpm.cmd"
    if Path(pnpm).exists():
        return [pnpm, "exec", "node"]
    return ["node"]


def _bundle_ts_bench() -> Path:
    TS_BENCH_BUNDLE.parent.mkdir(parents=True, exist_ok=True)
    esbuild_bin = _find_esbuild_bin()
    if not esbuild_bin:
        raise RuntimeError("esbuild binary not found in node_modules/.pnpm or PATH")
    cmd = [
        esbuild_bin,
        str(TS_BENCH_SRC),
        "--bundle",
        "--platform=node",
        "--format=cjs",
        f"--outfile={TS_BENCH_BUNDLE}",
    ]
    res = subprocess.run(cmd, cwd=str(REPO_ROOT), capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"esbuild failed:\n{res.stderr}\n{res.stdout}")
    return TS_BENCH_BUNDLE


def _read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def _fmt_delta(cur: float, prev: float | None, pct: bool = True) -> str:
    if prev is None:
        return ""
    diff = cur - prev
    if abs(diff) < 1e-4:
        return " (持平)"
    arrow = "↑" if diff > 0 else "↓"
    val = f"{diff * 100:+.1f}%" if pct else f"{diff:+.2f}"
    return f" ({val} {arrow})"


def _render_reports(
    run_dir: Path,
    summary: dict[str, Any],
    prev_summary: dict[str, Any] | None,
    all_rows: list[dict[str, Any]],
    failures: list[dict[str, Any]],
) -> None:
    prev_m = (prev_summary or {}).get("metrics") or {}
    m = summary["metrics"]

    md: list[str] = [
        f"# Carbene 自动化题海巡检报告 (`{summary['run_id']}`)",
        "",
        f"- **模式**：`{summary['mode']}` | **Seed**：`{summary['seed']}` | **Rust GEM CLI**：`{'已连接' if summary['rust_gem_connected'] else '未连接（纯 TS）'}`",
        f"- **总题数**：`{m['total']}` | **已裁决**：`{m['adjudicated']}` | **待定期精审 (UNCOVERED)**：`{m['uncovered']}`",
        "",
        "## 1. 核心记分卡（对比上轮）",
        "",
        "| 指标 | 本轮表现 | 趋势 |",
        "| :--- | ---: | :--- |",
        f"| 已裁决通过率 | **{m['pass_rate'] * 100:.1f}%** ({m['passed']}/{m['adjudicated']}) | {_fmt_delta(m['pass_rate'], prev_m.get('pass_rate'))} |",
        f"| L0 零硬不变量违背率 | **{m['l0_clean_rate'] * 100:.1f}%** ({m['total'] - m['l0_bugs']}/{m['total']}) | {_fmt_delta(m['l0_clean_rate'], prev_m.get('l0_clean_rate'))} |",
        f"| 顺序对称率 (A+B = B+A) | **{m['symmetry_rate'] * 100:.1f}%** | {_fmt_delta(m['symmetry_rate'], prev_m.get('symmetry_rate'))} |",
        f"| TIER1/2 失败数 | **{m['failures']}** | {_fmt_delta(float(m['failures']), float(prev_m['failures']) if 'failures' in prev_m else None, pct=False)} |",
    ]
    if summary.get("golden"):
        g = summary["golden"]
        md.append(
            f"| 黄金集 (Golden) 召回 / 阴性拦截 | **{g['positive_recall']*100:.1f}%** / **{g['negative_rejection_rate']*100:.1f}%** | 总计 {g['total']} 题 |"
        )

    md += [
        "",
        "## 2. 六大分桶表现",
        "",
        "| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |",
        "| :--- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for b, stats in summary["buckets"].items():
        adj = stats["pass"] + stats["fail"]
        rate = f"{(stats['pass'] / adj) * 100:.1f}%" if adj > 0 else "-"
        md.append(f"| `{b}` | {stats['total']} | {stats['pass']} | {stats['fail']} | {stats['uncovered']} | {rate} |")

    md += [
        "",
        "## 3. 模块故障归因排行（Pareto Top-5）",
        "",
        "| 疑似模块 | 根因标签 | 命中题数 |",
        "| :--- | :--- | ---: |",
    ]
    if summary["top_root_causes"]:
        for rc in summary["top_root_causes"]:
            md.append(f"| `{rc['module']}` | `{rc['tag']}` | {rc['count']} |")
    else:
        md.append("| - | 无故障 | 0 |")

    md += ["", "## 4. 典型错题样本（最多 15 题）", ""]
    if not failures:
        md.append("本轮零失败。")
    else:
        md += [
            "| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |",
            "| :--- | :--- | :--- | :--- | :--- | :--- |",
        ]
        for row in failures[:15]:
            inp = row.get("inputs") or {}
            co = row.get("carbene_output") or {}
            v = row.get("oracle_verdict") or {}
            names = " + ".join(inp.get("reactant_titles") or inp.get("reactants") or [])
            cond = f"{inp.get('solvent')}, {inp.get('temp_k')}K"
            out_s = f"{'反应' if co.get('reacted') else '不反应'} / {co.get('reaction_class') or '-'} / {','.join(co.get('product_formulas') or [])}"
            exp_s = str(v.get("expected_behavior") or "").replace("|", "/")[:90]
            md.append(f"| `{row.get('case_id')}` | `{row.get('bucket')}` | **{v.get('status')}** | {names} ({cond}) | {out_s} | {exp_s} |")

    report_md_text = "\n".join(md) + "\n"
    (run_dir / "report.md").write_text(report_md_text, encoding="utf-8")

    # Standalone offline HTML report
    rows_html = []
    for row in failures[:30]:
        inp = row.get("inputs") or {}
        co = row.get("carbene_output") or {}
        v = row.get("oracle_verdict") or {}
        names = html.escape(" + ".join(inp.get("reactant_titles") or inp.get("reactants") or []))
        rows_html.append(
            f"<tr><td><code>{html.escape(str(row.get('case_id')))}</code></td>"
            f"<td>{html.escape(str(row.get('bucket')))}</td>"
            f"<td><span class='badge fail'>{html.escape(str(v.get('status')))}</span></td>"
            f"<td>{names} <small>({html.escape(str(inp.get('solvent')))}, {inp.get('temp_k')}K)</small></td>"
            f"<td>{html.escape(str(v.get('expected_behavior') or ''))}</td></tr>"
        )
    html_doc = f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Carbene Campaign {html.escape(summary['run_id'])}</title>
<style>
body{{font-family:system-ui,-apple-system,sans-serif;max-width:1100px;margin:28px auto;padding:0 18px;color:#1f2937;background:#fafafa}}
.grid{{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:16px 0}}
.card{{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:14px}}
.card h3{{margin:0 0 6px;font-size:13px;color:#6b7280;font-weight:600}}
.card .val{{font-size:24px;font-weight:700}}
table{{width:100%;border-collapse:collapse;background:#fff;border-radius:8px;overflow:hidden;border:1px solid #e5e7eb;margin:14px 0}}
th,td{{padding:9px 11px;border-bottom:1px solid #f3f4f6;text-align:left;font-size:13px}}
th{{background:#f9fafb;color:#374151}}
.badge.fail{{background:#fee2e2;color:#991b1b;padding:2px 7px;border-radius:999px;font-weight:600;font-size:11px}}
</style></head><body>
<h1>Carbene 自动化题海巡检报告 — {html.escape(summary['run_id'])}</h1>
<p>模式：<code>{html.escape(summary['mode'])}</code> · Seed：<code>{summary['seed']}</code> · Rust GEM CLI：<b>{'已连接' if summary['rust_gem_connected'] else '纯 TS'}</b></p>
<div class="grid">
  <div class="card"><h3>已裁决通过率</h3><div class="val">{m['pass_rate']*100:.1f}%</div><div>{m['passed']} / {m['adjudicated']}</div></div>
  <div class="card"><h3>L0 零硬不变量违背</h3><div class="val">{m['l0_clean_rate']*100:.1f}%</div><div>{m['l0_bugs']} bugs</div></div>
  <div class="card"><h3>顺序对称率</h3><div class="val">{m['symmetry_rate']*100:.1f}%</div></div>
  <div class="card"><h3>待定期精审 (UNCOVERED)</h3><div class="val">{m['uncovered']}</div><div>0 Token 离线入队</div></div>
</div>
<h2>错题明细（前 30 题）</h2>
<table><thead><tr><th>Case ID</th><th>分桶</th><th>状态</th><th>反应体系</th><th>期望 / 根因</th></tr></thead>
<tbody>{''.join(rows_html) if rows_html else '<tr><td colspan="5">本轮零失败</td></tr>'}</tbody></table>
</body></html>"""
    (run_dir / "report.html").write_text(html_doc, encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description="Carbene one-command automated fuzzer campaign runner")
    ap.add_argument("--count", type=int, default=100)
    ap.add_argument("--seed", type=str, default="42")
    ap.add_argument("--mode", choices=["fast-ts", "full-stack"], default="full-stack")
    ap.add_argument("--replay-failures", type=str, default=None, help="'last' or path to failures.jsonl")
    ap.add_argument("--with-golden", action="store_true")
    ap.add_argument("--rust-cli", type=str, default=None)
    ap.add_argument("--kb-path", type=str, default=None)
    args = ap.parse_args()

    seed = random.randint(1, 999999) if args.seed == "auto" else int(args.seed)
    run_id = datetime.datetime.now().strftime("run_%Y%m%d_%H%M%S")
    run_dir = RUNS_DIR / run_id
    run_dir.mkdir(parents=True, exist_ok=True)

    batch_path = run_dir / "batch.jsonl"
    results_path = run_dir / "results.jsonl"
    l0_fail_path = run_dir / "l0_failures.jsonl"
    l0_pass_path = run_dir / "l0_passed.jsonl"
    oracle_out_path = run_dir / "adjudicated.jsonl"
    oracle_fail_path = run_dir / "oracle_failures.jsonl"
    all_fail_path = run_dir / "failures.jsonl"

    # 1. Build or replay batch
    if args.replay_failures:
        if args.replay_failures == "last":
            prev_runs = sorted([p for p in RUNS_DIR.glob("run_*") if p.is_dir() and p != run_dir])
            src_fail = (prev_runs[-1] / "failures.jsonl") if prev_runs else None
        else:
            src_fail = Path(args.replay_failures)
        if not src_fail or not src_fail.exists():
            raise SystemExit(f"No failures file found to replay: {src_fail}")
        replayed = []
        for row in _read_jsonl(src_fail):
            replayed.append({
                "case_id": row["case_id"],
                "bucket": row.get("bucket", "replay"),
                "expected_reacts": row.get("expected_reacts"),
                "expected_class": row.get("expected_class"),
                "expected_product_formulas": row.get("expected_product_formulas"),
                "forbidden_product_formulas": row.get("forbidden_product_formulas"),
                "delta_g_range_kj": row.get("delta_g_range_kj"),
                "inputs": row["inputs"],
            })
        batch_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in replayed) + "\n", encoding="utf-8")
        print(f"campaign: replaying {len(replayed)} failure cases from {src_fail}")
    else:
        subprocess.run(
            [sys.executable, str(FUZZER_DIR / "sampler.py"), "--count", str(args.count), "--seed", str(seed), "--out", str(batch_path)],
            check=True,
        )

    # 2. Bundle TS bench & execute (with Rust CLI if full-stack)
    bundle = _bundle_ts_bench()
    rust_cli = _find_rust_cli(args.rust_cli) if args.mode == "full-stack" else None
    kb_path = _find_kb_path(args.kb_path)

    node_prefix = _node_cmd_prefix()
    node_cmd = [*node_prefix, str(bundle), "run", "--in", str(batch_path), "--out", str(results_path)]
    if rust_cli:
        node_cmd += ["--rust-cli", str(rust_cli)]
        if kb_path:
            node_cmd += ["--kb-path", str(kb_path)]
    subprocess.run(node_cmd, cwd=str(REPO_ROOT), check=True)

    golden_report = None
    if args.with_golden and GOLDEN_JSONL.exists():
        g_rep_path = run_dir / "golden_report.json"
        g_cmd = [*node_prefix, str(bundle), "golden", "--golden", str(GOLDEN_JSONL), "--report", str(g_rep_path)]
        if rust_cli:
            g_cmd += ["--rust-cli", str(rust_cli)]
            if kb_path:
                g_cmd += ["--kb-path", str(kb_path)]
        subprocess.run(g_cmd, cwd=str(REPO_ROOT), check=False)
        if g_rep_path.exists():
            golden_report = json.loads(g_rep_path.read_text(encoding="utf-8"))

    # 3. L0 Hard Invariants
    subprocess.run(
        [sys.executable, str(FUZZER_DIR / "invariants.py"), "--in", str(results_path), "--fail-out", str(l0_fail_path), "--pass-out", str(l0_pass_path)],
        check=True,
    )

    # 4. Offline 4-Table Oracle + Uncovered Queue
    subprocess.run(
        [sys.executable, str(FUZZER_DIR / "online_oracle.py"), "--in", str(l0_pass_path), "--out", str(oracle_out_path), "--fail-out", str(oracle_fail_path), "--offline"],
        check=True,
    )

    # 5. Aggregate & Render Reports
    l0_fails = _read_jsonl(l0_fail_path)
    oracle_rows = _read_jsonl(oracle_out_path)
    oracle_fails = _read_jsonl(oracle_fail_path)
    all_rows = l0_fails + oracle_rows
    all_fails = l0_fails + oracle_fails
    all_fail_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in all_fails) + ("\n" if all_fails else ""), encoding="utf-8")

    passed = sum(1 for r in oracle_rows if (r.get("oracle_verdict") or {}).get("status") == "PASS")
    uncovered = sum(1 for r in oracle_rows if (r.get("oracle_verdict") or {}).get("status") == "UNCOVERED")
    adjudicated = passed + len(all_fails)
    sym_ok = sum(1 for r in all_rows if (r.get("carbene_output") or {}).get("symmetry_ok", True))

    buckets: dict[str, dict[str, int]] = {}
    rc_counter: collections.Counter[tuple[str, str]] = collections.Counter()
    for r in all_rows:
        b = str(r.get("bucket") or "unknown")
        st = (r.get("oracle_verdict") or {}).get("status", "UNKNOWN")
        bs = buckets.setdefault(b, {"total": 0, "pass": 0, "fail": 0, "uncovered": 0})
        bs["total"] += 1
        if st == "PASS":
            bs["pass"] += 1
        elif st == "UNCOVERED":
            bs["uncovered"] += 1
        else:
            bs["fail"] += 1
            v = r.get("oracle_verdict") or {}
            rc_counter[(str(v.get("suspected_module") or "Unknown"), str(v.get("root_cause_tag") or st))] += 1

    prev_summary = json.loads(LATEST_SUMMARY_JSON.read_text(encoding="utf-8")) if LATEST_SUMMARY_JSON.exists() else None
    summary = {
        "run_id": run_id,
        "mode": args.mode,
        "seed": seed,
        "rust_gem_connected": bool(rust_cli),
        "metrics": {
            "total": len(all_rows),
            "adjudicated": adjudicated,
            "passed": passed,
            "failures": len(all_fails),
            "l0_bugs": len(l0_fails),
            "uncovered": uncovered,
            "pass_rate": round(passed / adjudicated, 4) if adjudicated > 0 else 1.0,
            "l0_clean_rate": round((len(all_rows) - len(l0_fails)) / len(all_rows), 4) if all_rows else 1.0,
            "symmetry_rate": round(sym_ok / len(all_rows), 4) if all_rows else 1.0,
        },
        "buckets": buckets,
        "top_root_causes": [
            {"module": mod, "tag": tag, "count": cnt}
            for (mod, tag), cnt in rc_counter.most_common(5)
        ],
        "golden": golden_report,
    }
    (run_dir / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    _render_reports(run_dir, summary, prev_summary, all_rows, all_fails)
    LATEST_SUMMARY_JSON.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"campaign complete -> {run_dir / 'report.md'}")
    print(json.dumps(summary["metrics"], ensure_ascii=False))


if __name__ == "__main__":
    main()
