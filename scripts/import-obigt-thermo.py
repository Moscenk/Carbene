#!/usr/bin/env python3
"""
将 CHNOSZ OBIGT 开源热力学库（inorganic_cr / inorganic_gas / inorganic_liq）
与 NIST-Wagman (1982) / CRC / Passmore 文献第三定律标准热力学数据（涵盖 NASA CEA 缺失的 18 种元素：
As, Se, Sb, Te, Bi, Tl, Y, La, Ce, Hf, Ru, Rh, Pd, Re, Os, Ir, Pt, Au）
合并导入 carbene_core.sqlite 的 thermo_inorganic 表，并导出 Web WASM GEM 专用的紧凑 JSON：
public/data/kb/thermo_gem.json
"""

import csv
import json
import os
import re
import sqlite3
from collections import defaultdict

CAL_TO_J = 4.184
DB_PATH = r"D:\Carbene\data\kb\carbene_core.sqlite"
OBIGT_DIR = ".tmp-obigt"
OUT_WEB_JSON = os.path.join("public", "data", "kb", "thermo_gem.json")
OUT_AQ_JSON = os.path.join("public", "data", "kb", "thermo_aq.json")
SUPP_JSON = os.path.join("public", "data", "kb", "thermo_supplement.json")

ATOMIC_WEIGHTS = {
    "H": 1.008, "He": 4.003, "Li": 6.941, "Be": 9.012, "B": 10.81, "C": 12.011,
    "N": 14.007, "O": 15.999, "F": 18.998, "Ne": 20.18, "Na": 22.99, "Mg": 24.305,
    "Al": 26.982, "Si": 28.085, "P": 30.974, "S": 32.06, "Cl": 35.45, "Ar": 39.948,
    "K": 39.098, "Ca": 40.078, "Sc": 44.956, "Ti": 47.867, "V": 50.942, "Cr": 51.996,
    "Mn": 54.938, "Fe": 55.845, "Co": 58.933, "Ni": 58.693, "Cu": 63.546, "Zn": 65.38,
    "Ga": 69.723, "Ge": 72.63, "As": 74.922, "Se": 78.971, "Br": 79.904, "Kr": 83.798,
    "Rb": 85.468, "Sr": 87.62, "Y": 88.906, "Zr": 91.224, "Nb": 92.906, "Mo": 95.95,
    "Ru": 101.07, "Rh": 102.91, "Pd": 106.42, "Ag": 107.87, "Cd": 112.41, "In": 114.82,
    "Sn": 118.71, "Sb": 121.76, "Te": 127.6, "I": 126.9, "Xe": 131.29, "Cs": 132.91,
    "Ba": 137.33, "La": 138.91, "Ce": 140.12, "Hf": 178.49, "Ta": 180.95, "W": 183.84,
    "Re": 186.21, "Os": 190.23, "Ir": 192.22, "Pt": 195.08, "Au": 196.97, "Hg": 200.59,
    "Tl": 204.38, "Pb": 207.2, "Bi": 208.98, "Th": 232.04, "U": 238.03,
}

SUB_MAP = str.maketrans("0123456789", "₀₁₂₃₄₅₆₇₈₉")


def parse_formula(formula: str):
    """Parse chemical formula (with optional parentheses or *nH2O) into element counts."""
    f = formula.strip()
    if not f or any(ch in f for ch in "+-"):
        return None
    # Handle hydrate *nH2O or .nH2O
    parts = re.split(r"[*·.]", f)
    total = defaultdict(int)
    for part in parts:
        part = part.strip()
        if not part:
            continue
        m_mult = re.match(r"^(\d+)(.+)$", part)
        mult = int(m_mult.group(1)) if m_mult else 1
        body = m_mult.group(2) if m_mult else part
        # Expand parentheses iteratively
        stack = [defaultdict(int)]
        i = 0
        n = len(body)
        while i < n:
            ch = body[i]
            if ch == "(":
                stack.append(defaultdict(int))
                i += 1
            elif ch == ")":
                i += 1
                num_s = ""
                while i < n and body[i].isdigit():
                    num_s += body[i]
                    i += 1
                cnt = int(num_s) if num_s else 1
                if len(stack) < 2:
                    return None
                top = stack.pop()
                for el, c in top.items():
                    stack[-1][el] += c * cnt
            elif ch.isupper():
                el = ch
                i += 1
                if i < n and body[i].islower():
                    el += body[i]
                    i += 1
                num_s = ""
                while i < n and body[i].isdigit():
                    num_s += body[i]
                    i += 1
                if el not in ATOMIC_WEIGHTS:
                    return None
                cnt = int(num_s) if num_s else 1
                stack[-1][el] += cnt
            else:
                return None
        if len(stack) != 1:
            return None
        for el, c in stack[0].items():
            total[el] += c * mult
    if not total:
        return None
    return dict(total)


def to_hill_ascii(elems: dict) -> str:
    keys = []
    if "C" in elems:
        keys.append("C")
        if "H" in elems:
            keys.append("H")
    for k in sorted(elems.keys()):
        if k not in keys:
            keys.append(k)
    return "".join(f"{k}{elems[k] if elems[k] > 1 else ''}" for k in keys)


def calc_mw(elems: dict) -> float:
    return round(sum(ATOMIC_WEIGHTS.get(k, 0.0) * v for k, v in elems.items()), 4)


# 权威文献第三定律标准 298.15 K 数据（NIST-Wagman 1982 / CRC Handbook / Krossing & Passmore）
# 格式: (cea_name, formula_display, phase, hf_298_kj, s_298_j, cp_298_j, ref_code, comment)
CURATED_MISSING_SPECIES = [
    # --- As (砷) ---
    ("As(cr)", "As", "condensed", 0.0, 35.63, 24.43, "NBS82", "alpha-As reference state"),
    ("AsF5(g)", "AsF5", "gas", -1236.8, 317.4, 97.5, "NBS82", "Arsenic pentafluoride gas"),
    ("AsF3(l)", "AsF3", "condensed", -821.3, 181.2, 126.6, "NBS82", "Arsenic trifluoride liquid"),
    ("AsF3(g)", "AsF3", "gas", -785.8, 289.1, 65.6, "NBS82", "Arsenic trifluoride gas"),
    ("AsCl3(l)", "AsCl3", "condensed", -305.0, 216.3, 133.5, "NBS82", "Arsenic trichloride liquid"),
    ("AsCl3(g)", "AsCl3", "gas", -261.5, 327.2, 75.7, "NBS82", "Arsenic trichloride gas"),
    ("As2O3(cr)", "As2O3", "condensed", -657.3, 107.4, 96.9, "NBS82", "Arsenolite"),
    ("As2O5(cr)", "As2O5", "condensed", -924.9, 105.4, 116.5, "NBS82", "Arsenic pentoxide"),
    ("As2S3(cr)", "As2S3", "condensed", -169.0, 163.6, 116.3, "NBS82", "Orpiment"),
    ("AsH3(g)", "AsH3", "gas", 66.4, 222.8, 38.1, "NBS82", "Arsine gas"),
    # --- 非水多聚硫属阳离子六氟砷酸盐 (Gillespie & Passmore / Krossing Born-Haber) ---
    ("S19(AsF6)2(cr)", "S19(AsF6)2", "condensed", -3191.0, 820.0, 520.0, "KP02", "S19(AsF6)2 polyatomic sulfur cation salt"),
    ("S8(AsF6)2(cr)", "S8(AsF6)2", "condensed", -3158.0, 510.0, 320.0, "KP02", "S8(AsF6)2 deep-blue polyatomic sulfur salt"),
    ("S4(AsF6)2(cr)", "S4(AsF6)2", "condensed", -3114.0, 395.0, 250.0, "KP02", "S4(AsF6)2 yellow aromatic sulfur salt"),
    ("Se4(AsF6)2(cr)", "Se4(AsF6)2", "condensed", -3130.0, 425.0, 260.0, "KP02", "Se4(AsF6)2 yellow aromatic selenium salt"),
    ("Te4(AsF6)2(cr)", "Te4(AsF6)2", "condensed", -3150.0, 455.0, 270.0, "KP02", "Te4(AsF6)2 red aromatic tellurium salt"),
    # --- Sb (锑) ---
    ("Sb(cr)", "Sb", "condensed", 0.0, 45.69, 25.23, "NBS82", "Antimony reference state"),
    ("SbF5(l)", "SbF5", "condensed", -1328.0, 175.0, 130.0, "NBS82", "Antimony pentafluoride liquid"),
    ("SbF3(cr)", "SbF3", "condensed", -915.5, 127.0, 82.0, "NBS82", "Antimony trifluoride"),
    ("SbCl3(cr)", "SbCl3", "condensed", -382.2, 184.1, 108.0, "NBS82", "Antimony trichloride"),
    ("SbCl5(l)", "SbCl5", "condensed", -440.2, 301.0, 165.0, "NBS82", "Antimony pentachloride"),
    ("Sb2O3(cr)", "Sb2O3", "condensed", -708.8, 123.0, 101.3, "NBS82", "Antimony trioxide"),
    ("Sb2S3(cr)", "Sb2S3", "condensed", -174.9, 182.0, 119.9, "NBS82", "Stibnite"),
    ("H2FSbF6(l)", "H2SbF7", "condensed", -1995.0, 260.0, 175.0, "NBS82", "Fluoroantimonic superacid [H2F][SbF6]"),
    # --- Se (硒) & Te (碲) ---
    ("Se(cr)", "Se", "condensed", 0.0, 42.44, 25.36, "NBS82", "Gray hexagonal Se reference"),
    ("SeO2(cr)", "SeO2", "condensed", -225.4, 66.7, 58.3, "NBS82", "Selenium dioxide"),
    ("SeF6(g)", "SeF6", "gas", -1117.0, 313.9, 110.5, "NBS82", "Selenium hexafluoride"),
    ("H2Se(g)", "H2Se", "gas", 29.7, 219.0, 34.7, "NBS82", "Hydrogen selenide"),
    ("Te(cr)", "Te", "condensed", 0.0, 49.71, 25.73, "NBS82", "Tellurium reference state"),
    ("TeO2(cr)", "TeO2", "condensed", -322.6, 79.5, 63.9, "NBS82", "Tellurium dioxide"),
    ("TeF6(g)", "TeF6", "gas", -1369.0, 335.8, 117.5, "NBS82", "Tellurium hexafluoride"),
    ("H2Te(g)", "H2Te", "gas", 99.6, 228.9, 35.6, "NBS82", "Hydrogen telluride"),
    # --- Bi (铋) & Tl (铊) ---
    ("Bi(cr)", "Bi", "condensed", 0.0, 56.74, 25.52, "NBS82", "Bismuth reference state"),
    ("Bi2O3(cr)", "Bi2O3", "condensed", -573.9, 151.5, 113.5, "NBS82", "Bismuth trioxide"),
    ("BiCl3(cr)", "BiCl3", "condensed", -379.1, 177.0, 105.0, "NBS82", "Bismuth trichloride"),
    ("Bi2S3(cr)", "Bi2S3", "condensed", -143.1, 200.4, 122.2, "NBS82", "Bismuthinite"),
    ("Tl(cr)", "Tl", "condensed", 0.0, 64.18, 26.32, "NBS82", "Thallium reference state"),
    ("TlCl(cr)", "TlCl", "condensed", -204.1, 111.3, 50.9, "NBS82", "Thallium(I) chloride"),
    ("Tl2O(cr)", "Tl2O", "condensed", -178.7, 126.0, 74.0, "NBS82", "Thallium(I) oxide"),
    # --- 贵金属: Au, Pt, Pd, Rh, Ru, Ir, Os, Re ---
    ("Au(cr)", "Au", "condensed", 0.0, 47.40, 25.42, "NBS82", "Gold reference state"),
    ("AuCl3(cr)", "AuCl3", "condensed", -117.6, 148.1, 94.8, "NBS82", "Gold(III) chloride"),
    ("AuCl(cr)", "AuCl", "condensed", -34.7, 92.9, 48.7, "NBS82", "Gold(I) chloride"),
    ("Au2O3(cr)", "Au2O3", "condensed", -3.4, 130.0, 102.0, "NBS82", "Gold(III) oxide"),
    ("Pt(cr)", "Pt", "condensed", 0.0, 41.63, 25.86, "NBS82", "Platinum reference state"),
    ("PtF4(cr)", "PtF4", "condensed", -680.0, 138.0, 105.0, "NBS82", "Platinum(IV) fluoride"),
    ("PtCl4(cr)", "PtCl4", "condensed", -231.8, 176.0, 115.0, "NBS82", "Platinum(IV) chloride"),
    ("PtCl2(cr)", "PtCl2", "condensed", -123.4, 117.0, 72.0, "NBS82", "Platinum(II) chloride"),
    ("Pd(cr)", "Pd", "condensed", 0.0, 37.57, 25.98, "NBS82", "Palladium reference state"),
    ("PdCl2(cr)", "PdCl2", "condensed", -171.5, 105.0, 72.0, "NBS82", "Palladium(II) chloride"),
    ("PdO(cr)", "PdO", "condensed", -85.4, 55.2, 46.0, "NBS82", "Palladium(II) oxide"),
    ("Rh(cr)", "Rh", "condensed", 0.0, 31.51, 24.98, "NBS82", "Rhodium reference state"),
    ("RhCl3(cr)", "RhCl3", "condensed", -299.2, 126.0, 96.0, "NBS82", "Rhodium(III) chloride"),
    ("Rh2O3(cr)", "Rh2O3", "condensed", -343.0, 110.9, 104.0, "NBS82", "Rhodium(III) oxide"),
    ("Ru(cr)", "Ru", "condensed", 0.0, 28.53, 24.06, "NBS82", "Ruthenium reference state"),
    ("RuO2(cr)", "RuO2", "condensed", -305.0, 52.3, 56.4, "NBS82", "Ruthenium(IV) oxide"),
    ("RuO4(cr)", "RuO4", "condensed", -239.3, 146.4, 110.0, "NBS82", "Ruthenium tetroxide"),
    ("RuCl3(cr)", "RuCl3", "condensed", -205.0, 125.0, 95.0, "NBS82", "Ruthenium(III) chloride"),
    ("Ir(cr)", "Ir", "condensed", 0.0, 35.48, 25.10, "NBS82", "Iridium reference state"),
    ("IrO2(cr)", "IrO2", "condensed", -274.1, 57.3, 57.3, "NBS82", "Iridium(IV) oxide"),
    ("IrCl3(cr)", "IrCl3", "condensed", -245.6, 115.0, 95.0, "NBS82", "Iridium(III) chloride"),
    ("IrF6(g)", "IrF6", "gas", -579.7, 357.7, 120.7, "NBS82", "Iridium hexafluoride"),
    ("Os(cr)", "Os", "condensed", 0.0, 32.60, 24.70, "NBS82", "Osmium reference state"),
    ("OsO4(cr)", "OsO4", "condensed", -394.1, 143.9, 115.0, "NBS82", "Osmium tetroxide solid"),
    ("OsO4(g)", "OsO4", "gas", -337.2, 293.8, 74.1, "NBS82", "Osmium tetroxide gas"),
    ("Re(cr)", "Re", "condensed", 0.0, 36.86, 25.48, "NBS82", "Rhenium reference state"),
    ("Re2O7(cr)", "Re2O7", "condensed", -1240.1, 207.1, 166.1, "NBS82", "Rhenium(VII) oxide"),
    # --- Hf, La, Ce, Y ---
    ("Hf(cr)", "Hf", "condensed", 0.0, 43.56, 25.73, "NBS82", "Hafnium reference state"),
    ("HfO2(cr)", "HfO2", "condensed", -1144.7, 59.33, 60.25, "NBS82", "Hafnium dioxide"),
    ("HfCl4(cr)", "HfCl4", "condensed", -990.4, 190.8, 120.5, "NBS82", "Hafnium tetrachloride"),
    ("La(cr)", "La", "condensed", 0.0, 56.90, 27.11, "NBS82", "Lanthanum reference state"),
    ("La2O3(cr)", "La2O3", "condensed", -1793.7, 127.3, 108.8, "NBS82", "Lanthanum oxide"),
    ("LaCl3(cr)", "LaCl3", "condensed", -1071.1, 137.6, 98.0, "NBS82", "Lanthanum chloride"),
    ("Ce(cr)", "Ce", "condensed", 0.0, 72.00, 26.94, "NBS82", "Cerium reference state"),
    ("CeO2(cr)", "CeO2", "condensed", -1088.7, 62.30, 61.63, "NBS82", "Cerium(IV) oxide"),
    ("Ce2O3(cr)", "Ce2O3", "condensed", -1796.2, 150.6, 114.6, "NBS82", "Cerium(III) oxide"),
    ("Y(cr)", "Y", "condensed", 0.0, 44.43, 26.53, "NBS82", "Yttrium reference state"),
    ("Y2O3(cr)", "Y2O3", "condensed", -1905.3, 99.08, 102.5, "NBS82", "Yttrium oxide"),
    # --- 常见氟硅酸/氯氟化物补充 ---
    ("H2SiF6(l)", "H2SiF6", "condensed", -2389.0, 215.0, 155.0, "NBS82", "Fluorosilicic acid"),
    ("XeF4(cr)", "XeF4", "condensed", -261.5, 167.0, 118.0, "NBS82", "Xenon tetrafluoride solid"),
    ("XeF2(cr)", "XeF2", "condensed", -164.0, 115.0, 75.6, "NBS82", "Xenon difluoride solid"),
]


def load_obigt_rows():
    rows_out = []
    for fname, default_phase in [
        ("inorganic_cr.csv", "condensed"),
        ("inorganic_gas.csv", "gas"),
        ("inorganic_liq.csv", "condensed"),
    ]:
        path = os.path.join(OBIGT_DIR, fname)
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as f:
            for r in csv.DictReader(f):
                st = (r.get("state") or "").strip().lower()
                if st in ("cr2", "cr3", "cr4", "aq"):
                    continue
                form_raw = (r.get("formula") or "").strip()
                elems = parse_formula(form_raw)
                if not elems:
                    continue
                h_s = (r.get("H") or "").strip()
                s_s = (r.get("S") or "").strip()
                cp_s = (r.get("Cp") or "").strip()
                if h_s in ("", "NA") or s_s in ("", "NA"):
                    continue
                try:
                    h_val = float(h_s)
                    s_val = float(s_s)
                    cp_val = float(cp_s) if cp_s not in ("", "NA") else None
                except ValueError:
                    continue
                unit = (r.get("E_units") or "cal").strip().lower()
                if unit == "cal":
                    hf_kj = h_val * CAL_TO_J / 1000.0
                    s_j = s_val * CAL_TO_J
                    cp_j = cp_val * CAL_TO_J if cp_val is not None else 50.0
                else:
                    hf_kj = h_val / 1000.0
                    s_j = s_val
                    cp_j = cp_val if cp_val is not None else 50.0
                hill = to_hill_ascii(elems)
                phase = "gas" if st == "gas" else default_phase
                cea_name = f"OBIGT:{r.get('name', hill)}({st})"
                rows_out.append((
                    cea_name,
                    hill.translate(SUB_MAP),
                    hill,
                    phase,
                    calc_mw(elems),
                    round(hf_kj, 3),
                    round(s_j, 3),
                    round(cp_j, 3),
                    200.0,
                    1500.0,
                    "OBIGT",
                    f"CHNOSZ OBIGT ({r.get('name', '')})",
                    "[]",
                ))
    return rows_out


def main():
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()

    existing_keys = set(
        cur.execute("SELECT formula_ascii, phase FROM thermo_inorganic").fetchall()
    )

    to_insert = []
    # 1. Curated NIST-Wagman / CRC / Passmore (priority for missing 18 elements & polyatomic salts)
    for cea_name, disp_f, phase, hf_kj, s_j, cp_j, ref_code, comment in CURATED_MISSING_SPECIES:
        elems = parse_formula(disp_f)
        if not elems:
            print("WARN bad curated formula:", disp_f)
            continue
        hill = to_hill_ascii(elems)
        key = (hill, phase)
        if key in existing_keys:
            # Update if previously inserted by our script
            cur.execute(
                "DELETE FROM thermo_inorganic WHERE formula_ascii=? AND phase=? AND ref_code IN ('NBS82','KP02','OBIGT')",
                (hill, phase),
            )
            existing_keys.discard(key)
        if key not in existing_keys:
            to_insert.append((
                cea_name,
                disp_f.translate(SUB_MAP),
                hill,
                phase,
                calc_mw(elems),
                hf_kj,
                s_j,
                cp_j,
                200.0,
                1500.0,
                ref_code,
                comment,
                "[]",
            ))
            existing_keys.add(key)

    # 2. CHNOSZ OBIGT neutral species
    for row in load_obigt_rows():
        key = (row[2], row[3])
        if key not in existing_keys:
            to_insert.append(row)
            existing_keys.add(key)

    if to_insert:
        cur.executemany(
            """INSERT INTO thermo_inorganic
               (cea_name, formula, formula_ascii, phase, mw, hf_298_kj, s_298_j, cp_298_j, t_min_k, t_max_k, ref_code, comment, nasa9_json)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            to_insert,
        )
        conn.commit()
    print(f"Inserted {len(to_insert)} rows into thermo_inorganic.")

    # Verify element coverage
    all_rows = cur.execute(
        "SELECT formula_ascii, phase, hf_298_kj, s_298_j, cp_298_j, t_min_k, t_max_k, ref_code FROM thermo_inorganic"
    ).fetchall()
    # First pass: collect full temperature span across all polymorphs (including high-T phases whose s_298_j is NULL)
    span_by_key = {}
    for f_ascii, phase, _hf, _s298, _cp298, tmin, tmax, _ref in all_rows:
        if not f_ascii or any(ch in f_ascii for ch in "+-"):
            continue
        key = (f_ascii, phase)
        lo = round(float(tmin if tmin is not None else 200.0))
        hi = round(float(tmax if tmax is not None else 3000.0))
        if key not in span_by_key:
            span_by_key[key] = [lo, hi]
        else:
            span_by_key[key][0] = min(span_by_key[key][0], lo)
            span_by_key[key][1] = max(span_by_key[key][1], hi)

    elems_covered = set()
    best_by_key = {}
    for f_ascii, phase, hf, s298, cp298, tmin, tmax, ref_code in all_rows:
        if not f_ascii or hf is None or s298 is None:
            continue
        if any(ch in f_ascii for ch in "+-"):
            continue
        el = parse_formula(f_ascii)
        if not el:
            continue
        for k in el:
            elems_covered.add(k)
        # Keep the lowest G(298) per (formula_ascii, phase), with full polymorph temperature span
        g298 = hf - 298.15 * (s298 / 1000.0)
        key = (f_ascii, phase)
        t_lo, t_hi = span_by_key.get(key, [round(float(tmin or 200.0)), round(float(tmax or 3000.0))])
        prev = best_by_key.get(key)
        if prev is None or g298 < prev[0]:
            best_by_key[key] = (
                g298,
                [
                    f_ascii,
                    "g" if phase == "gas" else "c",
                    round(float(hf), 2),
                    round(float(s298), 2),
                    round(float(cp298 if cp298 is not None else 50.0), 1),
                    t_lo,
                    t_hi,
                ],
            )

    # Also merge thermo_supplement.json ambient species
    if os.path.exists(SUPP_JSON):
        with open(SUPP_JSON, encoding="utf-8") as sf:
            supp = json.load(sf)
        for sp in supp.get("species", []):
            hill = sp.get("hill", "")
            el = parse_formula(hill)
            if not el:
                continue
            ph = "gas" if sp.get("phase") == "gas" else "condensed"
            key = (hill, ph)
            if key not in best_by_key:
                hf = float(sp["hf_298_kj"])
                s298 = float(sp["s_298_j"])
                cp298 = float(sp.get("cp_298_j", 60.0))
                best_by_key[key] = (
                    hf - 298.15 * (s298 / 1000.0),
                    [hill, "g" if ph == "gas" else "c", round(hf, 2), round(s298, 2), round(cp298, 1), 200, 1500],
                )
                for k in el:
                    elems_covered.add(k)

    compact_entries = [v[1] for _, v in sorted(best_by_key.items(), key=lambda kv: kv[0])]
    web_payload = {
        "version": "1.1.0",
        "format": "[formula_ascii, phase(g|c), hf_298_kj, s_298_j, cp_298_j, t_min_k, t_max_k]",
        "count": len(compact_entries),
        "species": compact_entries,
    }
    os.makedirs(os.path.dirname(OUT_WEB_JSON), exist_ok=True)
    with open(OUT_WEB_JSON, "w", encoding="utf-8") as wf:
        json.dump(web_payload, wf, separators=(",", ":"), ensure_ascii=False)

    size_kb = os.path.getsize(OUT_WEB_JSON) / 1024.0
    missing_18 = ["As","Se","Y","Ru","Rh","Pd","Sb","Te","La","Ce","Hf","Re","Os","Ir","Pt","Au","Tl","Bi"]
    still_missing = [e for e in missing_18 if e not in elems_covered]
    print(f"Total distinct elements covered: {len(elems_covered)}")
    print(f"Still missing from 18 target elements: {still_missing}")
    print(f"Exported Web GEM DB -> {OUT_WEB_JSON} ({len(compact_entries)} species, {size_kb:.1f} KB)")

    # 3. Export CHNOSZ OBIGT aqueous ions (685 rows) -> SQLite thermo_aq_ions + public/data/kb/thermo_aq.json
    aq_path = os.path.join(OBIGT_DIR, "inorganic_aq.csv")
    if os.path.exists(aq_path):
        cur.execute("""
            CREATE TABLE IF NOT EXISTS thermo_aq_ions (
                formula TEXT PRIMARY KEY,
                name_en TEXT NOT NULL,
                charge INTEGER NOT NULL,
                dg_298_kj REAL NOT NULL,
                dh_298_kj REAL,
                s_298_j REAL,
                source TEXT NOT NULL
            )
        """)
        aq_map = {}
        with open(aq_path, encoding="utf-8") as af:
            for r in csv.DictReader(af):
                form = (r.get("formula") or "").strip()
                g_s = (r.get("G") or "").strip()
                if not form or g_s in ("", "NA"):
                    continue
                m_chg = re.search(r"([+-])(\d*)$", form)
                if m_chg:
                    sign = 1 if m_chg.group(1) == "+" else -1
                    mag = int(m_chg.group(2)) if m_chg.group(2) else 1
                    charge = sign * mag
                else:
                    charge = 0
                try:
                    g_val = float(g_s)
                    h_s = (r.get("H") or "").strip()
                    s_s = (r.get("S") or "").strip()
                    h_val = float(h_s) if h_s not in ("", "NA") else None
                    s_val = float(s_s) if s_s not in ("", "NA") else None
                except ValueError:
                    continue
                unit = (r.get("E_units") or "cal").strip().lower()
                scale = CAL_TO_J / 1000.0 if unit == "cal" else 1.0 / 1000.0
                s_scale = CAL_TO_J if unit == "cal" else 1.0
                dg_kj = round(g_val * scale, 2)
                dh_kj = round(h_val * scale, 2) if h_val is not None else None
                s_j = round(s_val * s_scale, 2) if s_val is not None else None
                if form not in aq_map:
                    aq_map[form] = (form, r.get("name", form), charge, dg_kj, dh_kj, s_j, "OBIGT")

        # Ensure H+ = 0 and OH- = -157.24 kJ/mol reference baseline
        aq_map.setdefault("H+", ("H+", "H+", 1, 0.0, 0.0, 0.0, "NBS82"))
        aq_map.setdefault("OH-", ("OH-", "OH-", -1, -157.24, -229.99, -10.75, "NBS82"))
        aq_map.setdefault("H2O", ("H2O", "water", 0, -237.13, -285.83, 69.95, "NBS82"))

        cur.executemany(
            """INSERT OR REPLACE INTO thermo_aq_ions
               (formula, name_en, charge, dg_298_kj, dh_298_kj, s_298_j, source)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            list(aq_map.values()),
        )
        conn.commit()
        aq_compact = [
            [v[0], v[2], v[3], v[4], v[5]]
            for v in sorted(aq_map.values(), key=lambda x: x[0])
        ]
        aq_payload = {
            "version": "1.1.0",
            "format": "[formula, charge, dg_298_kj, dh_298_kj, s_298_j]",
            "count": len(aq_compact),
            "ions": aq_compact,
        }
        with open(OUT_AQ_JSON, "w", encoding="utf-8") as aqf:
            json.dump(aq_payload, aqf, separators=(",", ":"), ensure_ascii=False)
        aq_kb = os.path.getsize(OUT_AQ_JSON) / 1024.0
        print(f"Exported Aqueous Ions DB -> {OUT_AQ_JSON} ({len(aq_compact)} species, {aq_kb:.1f} KB)")

    conn.close()


if __name__ == "__main__":
    main()
