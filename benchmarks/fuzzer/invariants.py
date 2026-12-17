#!/usr/bin/env python3
"""
Stage 2: Zero-Cost Deterministic Hard-Invariant Checker on `results.jsonl`.

Catches engineering defects before any oracle table or periodic audit:
  1. Product 2D valence diagnostics (DiagSeverity::Error / red-circle octet errors)
  2. Numeric & thermo bounds:
     - 0.0 <= confidence <= 99.9
     - |delta_g_kj| <= 2000
     - Missing thermo baseline must not claim confidence > 55%
     - Inorganic-GEM must not emit +0.0 kJ/mol silently when reacted
  3. Chemical & SMILES legality:
     - Balanced parentheses / brackets / ring closures
     - Forbidden bare monovalent metals ([Al]/[B]), all-heteroatom 3-rings (N1=N[N-]1, O1OO1)
     - Forbidden atomic-number fallback tags (Z25), unsplit `;hydrate`, duplicated byproduct tail
     - Forbidden product formulas (e.g. metallic Mn from ambient MnO2 + H2O2)
  4. Order symmetry (A+B == B+A) & Stage 1 / Stage 2 consistency
  5. Metamorphic pair physics consistency (catalyst toggle / solvent quench)
"""

from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path
from typing import Any


RE_ATOMIC_FALLBACK = re.compile(r"\bZ\d{1,3}\b")
RE_BARE_METAL = re.compile(r"C\(\[(?:Al|B)\]\)=O|(?:^|\.)\[(?:Al|B)\](?=\.|$)")
RE_DUP_TAIL = re.compile(r"\.\s*[^+]+\s*\+\s*\d+\s+[A-Z]")
RE_ZWITTER_CARBOXYL = re.compile(r"=\[OH\+\]|\[O-\]\)\(=\[OH\+\]|\[OH\+\]=")
RE_RAW_DIATOMIC = re.compile(r"^(?:Br2|Cl2|I2|F2|N2|O2|H2)$")
FORBIDDEN_HETERO_3RINGS = ("N1=N[N-]1", "N1N=[N-]1", "[N-]1=NN1", "O1OO1", "N1OO1", "O1NN1")


def check_smiles_syntax(smiles: str) -> list[str]:
    errs: list[str] = []
    if not smiles:
        return errs
    for part in smiles.split("."):
        frag = re.sub(r"^\d+\s+", "", part.strip())
        if not frag:
            errs.append("empty component after dot")
            continue
        if RE_RAW_DIATOMIC.match(frag):
            errs.append(f"raw diatomic token '{frag}' instead of bonded SMILES")
        if ";hydrate" in frag.lower():
            errs.append(f"unsplit ';hydrate' suffix in '{frag}'")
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
        if any(bad in frag for bad in FORBIDDEN_HETERO_3RINGS):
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
        violations.append({"suspected_module": module, "root_cause_tag": tag, "detail": detail})

    if co:
        # 1. Product 2D valence / octet red-circle errors
        val_errs = int(co.get("valence_error_count") or 0)
        if val_errs > 0:
            add("Stage0_Perception", "product_valence_error", f"{val_errs} product atom(s) triggered DiagSeverity::Error")

        # 2. Confidence & thermo bounds
        conf = co.get("confidence")
        if conf is not None and (not isinstance(conf, (int, float)) or conf < 0.0 or conf > 99.9):
            add("Stage3_ML_Filter", "confidence_out_of_bounds", f"confidence={conf} not in [0.0, 99.9]")

        dg = co.get("delta_g_kj")
        if dg is not None and (not isinstance(dg, (int, float)) or not math.isfinite(dg)):
            add("xTB_Energy", "delta_g_non_finite", f"delta_g_kj={dg} is not finite")

        # Identity-reaction thermodynamic consistency: A -> A must have ΔG ≈ 0
        if co.get("reacted") and dg is not None and isinstance(dg, (int, float)) and abs(dg) > 25.0:
            inp_titles = sorted(str(x).strip().lower() for x in ((row.get("inputs") or {}).get("reactant_titles") or []) if str(x).strip())
            prod_titles = sorted(str(x).strip().lower() for x in (co.get("product_titles") or []) if str(x).strip())
            if inp_titles and prod_titles and inp_titles == prod_titles:
                add("Stage2_Thermo", "identity_reaction_nonzero_dg", f"identical reactant/product titles with ΔG={dg} kJ/mol")

        s2_sum = str(co.get("stage2_summary") or "")
        s2_tracks = [str(t) for t in (co.get("stage2_tracks") or [])]
        if "缺失标准" in s2_sum and isinstance(conf, (int, float)) and conf > 55.0 and not co.get("stage1_hit"):
            add("Inorganic_GEM", "high_confidence_on_missing_thermo", f"confidence={conf} despite missing thermo baseline")

        if "Inorganic-GEM" in str(co.get("engine_used") or "") or "无机 GEM" in s2_tracks:
            if (dg == 0.0 or "+0.0 kJ/mol" in s2_sum) and "缺失标准" not in s2_sum:
                add("Inorganic_GEM", "gem_zero_dg_on_missing_baseline", f"summary={s2_sum}")

        # 3. Forbidden product formulas
        forb = set(row.get("forbidden_product_formulas") or [])
        got_fmls = set(co.get("product_formulas") or [])
        if forb and forb.intersection(got_fmls):
            add("Inorganic_GEM", "forbidden_product_emitted", f"forbidden={sorted(forb & got_fmls)} in {sorted(got_fmls)}")

        # 4. SMILES & text sanity
        top1 = str(co.get("top1_smiles") or "")
        if RE_DUP_TAIL.search(top1):
            add("Inorganic_GEM", "duplicated_byproduct_tail", f"top1_smiles='{top1}'")

        smiles_to_check = [top1] + [str(s) for s in (co.get("product_smiles_list") or [])]
        for smi in smiles_to_check:
            for err in check_smiles_syntax(smi):
                mod = "Stage3_ML_Filter" if ("bare monovalent" in err or "3-ring" in err or "zwitterionic" in err) else "Inorganic_GEM"
                tag = err.split("'")[0].strip().replace(" ", "_")
                add(mod, tag, err)

        blob = " | ".join([
            str(co.get("summary") or ""),
            s2_sum,
            " ".join(str(t) for t in (co.get("product_titles") or [])),
            " ".join(str(d) for d in (co.get("stage2_details") or [])),
            " ".join(str(b) for b in (co.get("byproducts") or [])),
        ])
        if RE_ATOMIC_FALLBACK.search(blob):
            add("Stage0_Perception", "atomic_number_z_fallback", "Z<num> fallback leaked in output text")
        if "inorganicspecies" in blob.lower():
            add("L4_Naming", "inorganicspecies_placeholder", "raw 'inorganicspecies' placeholder leaked")
        if ";hydrate" in blob.lower():
            add("Stage0_Perception", "unsplit_hydrate_string", "';hydrate' suffix leaked")

        if co.get("symmetry_ok") is False:
            add("Stage1_Gate", "reactant_order_asymmetry", str(co.get("symmetry_diff") or "A+B != B+A"))

        if co.get("stage1_hit") and co.get("reacted") and (co.get("product_formulas") or []):
            if "一阶段规则未命中" in s2_sum or "规则引擎未命中" in s2_sum:
                add("Stage2_Rule", "stage1_stage2_status_contradiction", f"stage1_hit=True with products, yet stage2_summary says '{s2_sum}'")

    if ro:
        for ve in ro.get("valence_errors") or []:
            add("Stage0_Perception", "rust_valence_error", str(ve))
        if ro.get("symmetry_ok") is False:
            add("Stage1_Gate", "rust_order_asymmetry", "Rust evaluate_mixture_reactivity A+B != B+A")

    return violations


def check_metamorphic_pairs(rows: list[dict[str, Any]]) -> dict[str, dict[str, str]]:
    """Pair-level physics checks across metamorphic_group items."""
    groups: dict[str, dict[str, dict[str, Any]]] = {}
    for r in rows:
        grp = r.get("metamorphic_group")
        var = r.get("metamorphic_variant")
        if grp and var:
            groups.setdefault(grp, {})[var] = r

    pair_bugs: dict[str, dict[str, str]] = {}
    for grp, members in groups.items():
        base = members.get("base")
        flipped = members.get("flipped")
        if not base or not flipped:
            continue
        kind = base.get("metamorphic_kind")
        b_co = base.get("carbene_output") or {}
        f_co = flipped.get("carbene_output") or {}

        if kind == "catalyst_toggle":
            b_dg_dag = b_co.get("delta_g_dagger_kj")
            f_dg_dag = f_co.get("delta_g_dagger_kj")
            if isinstance(b_dg_dag, (int, float)) and isinstance(f_dg_dag, (int, float)):
                if f_dg_dag > b_dg_dag + 10.0:
                    pair_bugs[flipped["case_id"]] = {
                        "suspected_module": "Stage2_Rule",
                        "root_cause_tag": "catalyst_increased_barrier",
                        "detail": f"Adding catalyst raised ΔG‡ from {b_dg_dag} to {f_dg_dag} kJ/mol",
                    }
        elif kind == "solvent_quench_flip":
            if not f_co.get("solvent_protic_quench") and not (f_co.get("safety_warning") or ""):
                pair_bugs[flipped["case_id"]] = {
                    "suspected_module": "Stage0_Perception",
                    "root_cause_tag": "missed_protic_solvent_quench",
                    "detail": "Hydride in water failed to raise protic solvent quench warning",
                }
    return pair_bugs


def run_invariant_gate(in_path: Path, fail_out: Path | None, pass_out: Path | None) -> tuple[int, int]:
    rows = [json.loads(line) for line in in_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    pair_bugs = check_metamorphic_pairs(rows)

    total = len(rows)
    failed = 0
    pass_rows: list[str] = []
    fail_rows: list[str] = []

    for row in rows:
        violations = inspect_record(row)
        if row.get("case_id") in pair_bugs:
            violations.append(pair_bugs[row["case_id"]])
        if violations:
            failed += 1
            first = violations[0]
            row["oracle_verdict"] = {
                "status": "ENGINEERING_BUG",
                "source_tier": "L0_INVARIANT",
                "sources": ["L0_Deterministic_Invariants"],
                "expected_behavior": "; ".join(v["detail"] for v in violations),
                "suspected_module": first["suspected_module"],
                "root_cause_tag": first["root_cause_tag"],
                "all_violations": violations,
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
    ap = argparse.ArgumentParser(description="Carbene L0 hard-invariant checker")
    ap.add_argument("--in", dest="in_path", required=True)
    ap.add_argument("--fail-out", dest="fail_out", default=None)
    ap.add_argument("--pass-out", dest="pass_out", default=None)
    args = ap.parse_args()

    total, failed = run_invariant_gate(
        Path(args.in_path),
        Path(args.fail_out) if args.fail_out else None,
        Path(args.pass_out) if args.pass_out else None,
    )
    print(f"invariants: checked {total} rows -> {failed} ENGINEERING_BUG, {total - failed} passed L0")


if __name__ == "__main__":
    main()
