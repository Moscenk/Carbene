#!/usr/bin/env python3
"""
Stage 2: Zero-Cost Deterministic Hard-Invariant Checker on `results.jsonl`.

Catches ~70% of engineering defects before any web / LLM oracle calls:
  1. Numeric & thermo bounds:
     - 0.0 <= confidence <= 99.9
     - |delta_g_kj| <= 2000
     - Inorganic-GEM must not emit +0.0 kJ/mol silently when reacted or missing baseline
  2. Chemical & string legality:
     - Balanced SMILES parentheses / brackets / ring closures
     - Forbidden bare monovalent metals ([Al]/[B]) like C([Al])=O
     - Forbidden strained all-heteroatom 3-rings (e.g. N1=N[N-]1)
     - Forbidden atomic-number fallback tags (Z25, Z45)
     - Forbidden unsplit `;hydrate`, duplicated byproduct tail (`+ 2 NaBr`), or `inorganicspecies`
  3. Order symmetry & Stage 1 / Stage 2 consistency:
     - A + B must match B + A (`symmetry_ok == True`)
     - Stage 1 hit with balanced products cannot coexist with "规则引擎未命中" in Stage 2 logs
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from typing import Any


RE_ATOMIC_FALLBACK = re.compile(r"\bZ\d{1,3}\b")
RE_BARE_METAL = re.compile(r"C\(\[(?:Al|B)\]\)=O|(?:^|\.)\[(?:Al|B)\](?=\.|$)")
RE_DUP_TAIL = re.compile(r"\.\s*[^+]+\s*\+\s*\d+\s+[A-Z]")
RE_ZWITTER_CARBOXYL = re.compile(r"=\[OH\+\]|\[O-\]\)\(=\[OH\+\]|\[OH\+\]=")
RE_RAW_DIATOMIC = re.compile(r"^(?:Br2|Cl2|I2|F2|N2|O2|H2)$")


def check_smiles_syntax(smiles: str) -> list[str]:
    errs: list[str] = []
    if not smiles:
        return errs
    for part in smiles.split("."):
        frag = part.strip()
        if not frag:
            errs.append("empty component after dot")
            continue
        if RE_RAW_DIATOMIC.match(frag):
            errs.append(f"raw diatomic token '{frag}' instead of bonded SMILES")
        if ";hydrate" in frag.lower():
            errs.append(f"unsplit ';hydrate' suffix in '{frag}'")
        # Balanced () and []
        paren = 0
        in_bracket = False
        i = 0
        rings: dict[str, int] = {}
        while i < len(frag):
            ch = frag[i]
            if ch == "[":
                if in_bracket:
                    errs.append(f"nested '[' in '{frag}'")
                    break
                in_bracket = True
            elif ch == "]":
                if not in_bracket:
                    errs.append(f"unmatched ']' in '{frag}'")
                    break
                in_bracket = False
            elif not in_bracket:
                if ch == "(":
                    paren += 1
                elif ch == ")":
                    paren -= 1
                    if paren < 0:
                        errs.append(f"unmatched ')' in '{frag}'")
                        break
                elif ch == "%" and i + 2 < len(frag) and frag[i + 1 : i + 3].isdigit():
                    tok = frag[i : i + 3]
                    rings[tok] = rings.get(tok, 0) + 1
                    i += 2
                elif ch.isdigit():
                    rings[ch] = rings.get(ch, 0) + 1
            i += 1
        if in_bracket:
            errs.append(f"unclosed '[' in '{frag}'")
        if paren != 0:
            errs.append(f"unbalanced parentheses in '{frag}'")
        dangling = [k for k, v in rings.items() if v % 2 != 0]
        if dangling:
            errs.append(f"dangling ring closure {dangling} in '{frag}'")
        # Check tiny strained all-heteroatom 3-ring heuristic e.g. N1=N[N-]1 or O1NN1
        if "N1=N[N-]1" in frag or "N1N=[N-]1" in frag or "[N-]1=NN1" in frag:
            errs.append(f"strained all-heteroatom 3-ring '{frag}'")
        if RE_BARE_METAL.search(frag):
            errs.append(f"bare monovalent metal fragment in '{frag}'")
        if RE_ZWITTER_CARBOXYL.search(frag):
            errs.append(f"spurious zwitterionic carboxyl in '{frag}'")
    return errs


def inspect_record(row: dict[str, Any]) -> list[dict[str, str]]:
    violations: list[dict[str, str]] = []
    co = row.get("carbene_output") or {}
    ro = row.get("rust_output") or {}

    def add(module: str, tag: str, detail: str) -> None:
        violations.append(
            {
                "suspected_module": module,
                "root_cause_tag": tag,
                "detail": detail,
            }
        )

    # Check TS carbene_output if present
    if co:
        conf = co.get("confidence")
        if conf is not None and (not isinstance(conf, (int, float)) or conf < 0.0 or conf > 99.9):
            add("Stage3_ML_Filter", "confidence_out_of_bounds", f"confidence={conf} not in [0.0, 99.9]")

        dg = co.get("delta_g_kj")
        if dg is not None and (not isinstance(dg, (int, float)) or abs(dg) > 2000.0):
            add("xTB_Energy", "delta_g_explosion", f"|delta_g_kj|={dg} > 2000 kJ/mol")

        s2_sum = str(co.get("stage2_summary") or "")
        s2_tracks = [str(t) for t in (co.get("stage2_tracks") or [])]
        if "Inorganic-GEM" in str(co.get("engine_used") or "") or "无机 GEM" in s2_tracks:
            if (dg == 0.0 or "+0.0 kJ/mol" in s2_sum) and "缺失标准" not in s2_sum:
                add("Inorganic_GEM", "gem_zero_dg_on_missing_baseline", f"summary={s2_sum}")

        top1 = str(co.get("top1_smiles") or "")
        if RE_DUP_TAIL.search(top1):
            add("Inorganic_GEM", "duplicated_byproduct_tail", f"top1_smiles='{top1}'")

        smiles_to_check = [top1] + [str(s) for s in (co.get("product_smiles_list") or [])]
        for smi in smiles_to_check:
            for err in check_smiles_syntax(smi):
                mod = "Stage3_ML_Filter" if ("bare monovalent" in err or "3-ring" in err or "zwitterionic" in err) else "Inorganic_GEM"
                tag = err.split("'")[0].strip().replace(" ", "_")
                add(mod, tag, err)

        blob = " | ".join(
            [
                str(co.get("summary") or ""),
                s2_sum,
                " ".join(str(t) for t in (co.get("product_titles") or [])),
                " ".join(str(d) for d in (co.get("stage2_details") or [])),
                " ".join(str(b) for b in (co.get("byproducts") or [])),
            ]
        )
        if RE_ATOMIC_FALLBACK.search(blob):
            add("Stage0_Perception", "atomic_number_z_fallback", f"Z<num> fallback leaked in output text")
        if "inorganicspecies" in blob.lower():
            add("L4_Naming", "inorganicspecies_placeholder", "raw 'inorganicspecies' placeholder leaked")
        if ";hydrate" in blob.lower():
            add("Stage0_Perception", "unsplit_hydrate_string", "';hydrate' suffix leaked")

        if co.get("symmetry_ok") is False:
            add("Stage1_Gate", "reactant_order_asymmetry", str(co.get("symmetry_diff") or "A+B != B+A"))

        if co.get("stage1_hit") and co.get("reacted") and (co.get("product_formulas") or []):
            if "一阶段规则未命中" in s2_sum or "规则引擎未命中" in s2_sum:
                add(
                    "Stage2_Rule",
                    "stage1_stage2_status_contradiction",
                    f"stage1_hit=True with products, yet stage2_summary says '{s2_sum}'",
                )

    # Check Rust rust_output if present
    if ro:
        for ve in ro.get("valence_errors") or []:
            add("Stage0_Perception", "rust_valence_error", str(ve))
        if ro.get("symmetry_ok") is False:
            add("Stage1_Gate", "rust_order_asymmetry", "Rust evaluate_mixture_reactivity A+B != B+A")
        rdg = ro.get("delta_g_kj")
        if rdg is not None and abs(rdg) > 2000.0:
            add("xTB_Energy", "rust_delta_g_explosion", f"rust delta_g_kj={rdg}")
        rconf = ro.get("confidence")
        if rconf is not None and (rconf < 0.0 or rconf > 99.9):
            add("Stage2_Rule", "rust_confidence_bounds", f"rust confidence={rconf}")

    return violations


def run_invariant_gate(in_path: Path, fail_out: Path | None, pass_out: Path | None) -> tuple[int, int]:
    total = 0
    failed = 0
    pass_rows: list[str] = []
    fail_rows: list[str] = []

    for line in in_path.read_text(encoding="utf-8").splitlines():
        t = line.strip()
        if not t:
            continue
        row = json.loads(t)
        total += 1
        violations = inspect_record(row)
        if violations:
            failed += 1
            first = violations[0]
            row["oracle_verdict"] = {
                "status": "ENGINEERING_BUG",
                "sources": ["local_hard_invariants"],
                "expected_behavior": "Zero hard-invariant violations (syntax, bounds, symmetry, consistency)",
                "suspected_module": first["suspected_module"],
                "root_cause_tag": first["root_cause_tag"],
                "violations": violations,
            }
            fail_rows.append(json.dumps(row, ensure_ascii=False))
        else:
            pass_rows.append(json.dumps(row, ensure_ascii=False))

    if fail_out:
        fail_out.parent.mkdir(parents=True, exist_ok=True)
        fail_out.write_text("\n".join(fail_rows) + ("\n" if fail_rows else ""), encoding="utf-8")
    if pass_out:
        pass_out.parent.mkdir(parents=True, exist_ok=True)
        pass_out.write_text("\n".join(pass_rows) + ("\n" if pass_rows else ""), encoding="utf-8")

    return total, failed


def main() -> None:
    parser = argparse.ArgumentParser(description="Carbene Stage 2 deterministic hard-invariant gate")
    parser.add_argument("--in", dest="in_path", required=True, help="Results JSONL from carbene_bench / run_ts_bench")
    parser.add_argument("--fail-out", default="", help="Write failed ENGINEERING_BUG records here")
    parser.add_argument("--pass-out", default="", help="Write clean records passing hard invariants here")
    parser.add_argument("--strict", action="store_true", help="Exit 1 if any invariant violation exists")
    args = parser.parse_args()

    total, failed = run_invariant_gate(
        Path(args.in_path),
        Path(args.fail_out) if args.fail_out else None,
        Path(args.pass_out) if args.pass_out else None,
    )
    print(f"invariants: total={total} passed={total - failed} failed={failed}")
    if args.strict and failed > 0:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
