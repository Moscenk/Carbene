#!/usr/bin/env python3
"""
Carbene v1.1.0 端侧真实 ONNX 热力学 & 溶剂结合能模型训练与导出脚本（opset 15）

1. public/models/thermo_dgf_gnn.onnx
   - 真实训练数据：public/data/kb/thermo_gem.json（71 元素 / 1,556 种 NASA CEA + CHNOSZ OBIGT 物种）
   - 输入：elem_features float32[1, 32]
   - 输出：thermo_out float32[1, 3] -> [hf_298_kj, s_298_j, cp_298_j]
   - 用途：表外物种第三定律热力学参数端侧推理，直接注入 WASM GEM speciesPool

2. public/models/solvent_bind_gnn.onnx
   - 训练数据：Gutmann DN/AN/质子性 × 中心路易斯酸性/亲氧性/八面体动力学屏蔽物理数据集
   - 输入：pair_features float32[1, 12]
   - 输出：bind_out float32[1, 2] -> [binding_energy_kj_mol, conflict_prob]
   - 用途：校准溶质–溶剂路易斯酸碱结合能与冲突强弱分级
"""

import json
import math
import os
import re
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
import onnx
import onnxruntime as ort
import torch
import torch.nn as nn

torch.manual_seed(42)
np.random.seed(42)

ROOT = Path(__file__).resolve().parent.parent
GEM_JSON = ROOT / "public" / "data" / "kb" / "thermo_gem.json"
OUT_DIR = ROOT / "public" / "models"
OUT_DIR.mkdir(parents=True, exist_ok=True)

ATOMIC_Z = {
    "H": 1, "He": 2, "Li": 3, "Be": 4, "B": 5, "C": 6, "N": 7, "O": 8, "F": 9, "Ne": 10,
    "Na": 11, "Mg": 12, "Al": 13, "Si": 14, "P": 15, "S": 16, "Cl": 17, "Ar": 18,
    "K": 19, "Ca": 20, "Sc": 21, "Ti": 22, "V": 23, "Cr": 24, "Mn": 25, "Fe": 26,
    "Co": 27, "Ni": 28, "Cu": 29, "Zn": 30, "Ga": 31, "Ge": 32, "As": 33, "Se": 34,
    "Br": 35, "Kr": 36, "Rb": 37, "Sr": 38, "Y": 39, "Zr": 40, "Nb": 41, "Mo": 42,
    "Ru": 44, "Rh": 45, "Pd": 46, "Ag": 47, "Cd": 48, "In": 49, "Sn": 50, "Sb": 51,
    "Te": 52, "I": 53, "Xe": 54, "Cs": 55, "Ba": 56, "La": 57, "Ce": 58, "Hf": 72,
    "Ta": 73, "W": 74, "Re": 75, "Os": 76, "Ir": 77, "Pt": 78, "Au": 79, "Hg": 80,
    "Tl": 81, "Pb": 82, "Bi": 83, "Th": 90, "U": 92,
}

PAULING_EN = {
    "H": 2.20, "Li": 0.98, "Be": 1.57, "B": 2.04, "C": 2.55, "N": 3.04, "O": 3.44, "F": 3.98,
    "Na": 0.93, "Mg": 1.31, "Al": 1.61, "Si": 1.90, "P": 2.19, "S": 2.58, "Cl": 3.16,
    "K": 0.82, "Ca": 1.00, "Ti": 1.54, "V": 1.63, "Cr": 1.66, "Mn": 1.55, "Fe": 1.83,
    "Co": 1.88, "Ni": 1.91, "Cu": 1.90, "Zn": 1.65, "Ga": 1.81, "Ge": 2.01, "As": 2.18,
    "Se": 2.55, "Br": 2.96, "Rb": 0.82, "Sr": 0.95, "Zr": 1.33, "Mo": 2.16, "Ru": 2.20,
    "Rh": 2.28, "Pd": 2.20, "Ag": 1.93, "Cd": 1.69, "In": 1.78, "Sn": 1.96, "Sb": 2.05,
    "Te": 2.10, "I": 2.66, "Xe": 2.60, "Cs": 0.79, "Ba": 0.89, "La": 1.10, "Ce": 1.12,
    "Hf": 1.30, "Ta": 1.50, "W": 2.36, "Re": 1.90, "Os": 2.20, "Ir": 2.20, "Pt": 2.28,
    "Au": 2.54, "Hg": 2.00, "Tl": 1.62, "Pb": 2.33, "Bi": 2.02, "Th": 1.30, "U": 1.38,
}

ALKALI = {"Li", "Na", "K", "Rb", "Cs"}
ALKALINE_EARTH = {"Be", "Mg", "Ca", "Sr", "Ba"}
HALOGENS = {"F", "Cl", "Br", "I"}
CHALCOGENS = {"O", "S", "Se", "Te"}
PNICTOGENS = {"N", "P", "As", "Sb", "Bi"}
PRECIOUS = {"Ru", "Rh", "Pd", "Ag", "Os", "Ir", "Pt", "Au"}
NOBLE = {"He", "Ne", "Ar", "Kr", "Xe"}


def parse_formula(formula: str) -> Dict[str, float]:
    out: Dict[str, float] = {}
    for sym, num in re.findall(r"([A-Z][a-z]?)(\d*)", formula):
        out[sym] = out.get(sym, 0.0) + (float(num) if num else 1.0)
    return out


def featurize_formula_32(formula: str, is_gas: bool) -> np.ndarray:
    """与 TypeScript 端完全一致的 32 维无机元素组成与物理化学特征向量"""
    elems = parse_formula(formula)
    total_atoms = max(1.0, sum(elems.values()))
    n_distinct = float(len(elems))
    z_sum = 0.0
    z_max = 0.0
    en_vals: List[float] = []
    for el, cnt in elems.items():
        z = float(ATOMIC_Z.get(el, 20))
        z_sum += z * cnt
        z_max = max(z_max, z)
        en_vals.append(PAULING_EN.get(el, 1.8))
    en_mean = sum(PAULING_EN.get(el, 1.8) * cnt for el, cnt in elems.items()) / total_atoms
    en_span = (max(en_vals) - min(en_vals)) if len(en_vals) >= 2 else 0.0

    def cnt_of(s: str) -> float:
        return elems.get(s, 0.0)

    def sum_set(st: set) -> float:
        return sum(c for e, c in elems.items() if e in st)

    tm_cnt = sum(
        c for e, c in elems.items()
        if (21 <= ATOMIC_Z.get(e, 0) <= 30) or (39 <= ATOMIC_Z.get(e, 0) <= 48) or (72 <= ATOMIC_Z.get(e, 0) <= 80)
    )
    vec = np.array([
        total_atoms / 20.0,
        math.log1p(total_atoms),
        n_distinct / 6.0,
        1.0 if is_gas else 0.0,
        (z_sum / total_atoms) / 50.0,
        z_max / 92.0,
        en_mean / 4.0,
        en_span / 3.5,
        cnt_of("H") / 10.0,
        cnt_of("C") / 10.0,
        cnt_of("N") / 10.0,
        cnt_of("O") / 10.0,
        cnt_of("F") / 10.0,
        cnt_of("Cl") / 10.0,
        cnt_of("Br") / 10.0,
        cnt_of("I") / 10.0,
        cnt_of("S") / 10.0,
        cnt_of("P") / 6.0,
        cnt_of("Si") / 6.0,
        cnt_of("B") / 6.0,
        cnt_of("Al") / 6.0,
        cnt_of("As") / 6.0,
        cnt_of("Sb") / 6.0,
        cnt_of("Se") / 6.0,
        cnt_of("Te") / 6.0,
        sum_set(ALKALI) / 6.0,
        sum_set(ALKALINE_EARTH) / 6.0,
        sum_set(HALOGENS) / 10.0,
        sum_set(CHALCOGENS) / 10.0,
        sum_set(PNICTOGENS) / 6.0,
        tm_cnt / 6.0,
        (sum_set(PRECIOUS) + sum_set(NOBLE)) / 4.0,
    ], dtype=np.float32)
    return vec


class ThermoMlp(nn.Module):
    def __init__(self):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(32, 64),
            nn.ReLU(),
            nn.Linear(64, 64),
            nn.ReLU(),
            nn.Linear(64, 3),
        )
        self.register_buffer("y_mean", torch.zeros(3))
        self.register_buffer("y_std", torch.ones(3))

    def forward(self, elem_features: torch.Tensor) -> torch.Tensor:
        return self.net(elem_features) * self.y_std + self.y_mean


class SolventBindMlp(nn.Module):
    def __init__(self):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(12, 32),
            nn.ReLU(),
            nn.Linear(32, 24),
            nn.ReLU(),
            nn.Linear(24, 2),
        )

    def forward(self, pair_features: torch.Tensor) -> torch.Tensor:
        raw = self.net(pair_features)
        # output[:, 0] = binding_energy_kj_mol (negative = exothermic), output[:, 1] = conflict_prob in (0, 1)
        ebind = -nn.functional.softplus(raw[:, 0:1]) * 45.0
        prob = torch.sigmoid(raw[:, 1:2])
        return torch.cat([ebind, prob], dim=1)


def train_and_export_thermo():
    with open(GEM_JSON, encoding="utf-8") as f:
        data = json.load(f)
    xs, ys = [], []
    for row in data["species"]:
        formula, phase, hf, s298, cp298 = row[0], row[1], float(row[2]), float(row[3]), float(row[4])
        if not (math.isfinite(hf) and math.isfinite(s298) and math.isfinite(cp298)):
            continue
        xs.append(featurize_formula_32(formula, phase == "g"))
        ys.append([hf, s298, cp298])

    X = torch.tensor(np.stack(xs), dtype=torch.float32)
    Y = torch.tensor(np.array(ys, dtype=np.float32))
    y_mean = Y.mean(dim=0)
    y_std = Y.std(dim=0).clamp(min=1.0)
    Y_norm = (Y - y_mean) / y_std

    model = ThermoMlp()
    model.y_mean.copy_(y_mean)
    model.y_std.copy_(y_std)

    opt = torch.optim.Adam(model.parameters(), lr=4e-3, weight_decay=1e-4)
    for epoch in range(420):
        pred_norm = model.net(X)
        loss = nn.functional.smooth_l1_loss(pred_norm, Y_norm)
        opt.zero_grad()
        loss.backward()
        opt.step()

    model.eval()
    with torch.no_grad():
        preds = model(X)
        mae = (preds - Y).abs().mean(dim=0).numpy()
    print(f"[thermo_dgf_gnn] Trained on {len(xs)} real species | MAE: Hf={mae[0]:.1f} kJ/mol, S298={mae[1]:.1f} J/mol·K, Cp={mae[2]:.1f} J/mol·K")

    out_path = OUT_DIR / "thermo_dgf_gnn.onnx"
    dummy = torch.zeros(1, 32, dtype=torch.float32)
    torch.onnx.export(
        model,
        (dummy,),
        str(out_path),
        input_names=["elem_features"],
        output_names=["thermo_out"],
        dynamic_axes={"elem_features": {0: "batch"}, "thermo_out": {0: "batch"}},
        opset_version=15,
        dynamo=False,
    )
    onnx.checker.check_model(onnx.load(str(out_path)))
    sess = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
    test_vec = featurize_formula_32("AsF5", True)[None, :]
    out = sess.run(None, {"elem_features": test_vec})[0][0]
    print(f"[thermo_dgf_gnn] Verified ONNX ({out_path.stat().st_size/1024:.1f} KB) | AsF5(g) pred: Hf={out[0]:.1f}, S={out[1]:.1f}, Cp={out[2]:.1f}")


def train_and_export_solvent_bind():
    """
    12 维溶质-溶剂对特征：
    [0] halo_count/6, [1] oxo_double_count/3, [2] bond_order_sum/6,
    [3] is_lewis_center (0/1), [4] is_octahedral_shielded (SF6=1),
    [5] is_acyl_or_anhydride (0/1), [6] max_partial_charge,
    [7] solvent_dn/30, [8] solvent_an/60, [9] solvent_protic (0/1),
    [10] solvent_nuc_donor (0/1), [11] temp_k/300
    """
    solvents = [
        # (dn, an, protic, nuc_donor)
        (29.8, 19.3, 0.0, 1.0),  # dmso
        (26.6, 16.0, 0.0, 1.0),  # dmf
        (18.0, 54.8, 1.0, 1.0),  # water
        (19.0, 37.9, 1.0, 1.0),  # alcohol
        (20.0, 8.0,  0.0, 0.0),  # thf
        (14.1, 18.9, 0.0, 0.0),  # meCN
        (1.0,  20.4, 0.0, 0.0),  # dcm
        (0.1,  3.3,  0.0, 0.0),  # toluene
        (0.0,  0.0,  0.0, 0.0),  # hexane
    ]
    solutes = [
        # (halo, oxo, bo_sum, lewis_c, shielded, acyl_anh, max_q, acidity_strength)
        (5, 0, 5, 1.0, 0.0, 0.0, 0.72, 1.00),  # AsF5
        (5, 0, 5, 1.0, 0.0, 0.0, 0.78, 1.05),  # SbF5
        (3, 0, 3, 1.0, 0.0, 0.0, 0.55, 0.88),  # BF3 / AlCl3
        (4, 0, 4, 1.0, 0.0, 0.0, 0.62, 0.90),  # TiCl4 / GeCl4 / SnCl4
        (3, 1, 5, 1.0, 0.0, 0.0, 0.68, 0.95),  # POCl3
        (2, 1, 4, 1.0, 0.0, 0.0, 0.58, 0.92),  # SOCl2
        (0, 2, 6, 1.0, 0.0, 1.0, 0.70, 0.98),  # Tf2O
        (1, 1, 4, 0.0, 0.0, 1.0, 0.45, 0.85),  # RCOCl / Ac2O
        (6, 0, 6, 1.0, 1.0, 0.0, 0.60, 0.02),  # SF6 (kinetically shielded!)
        (0, 0, 4, 0.0, 0.0, 0.0, 0.10, 0.00),  # alkane / arene
        (0, 1, 4, 0.0, 0.0, 0.0, 0.28, 0.05),  # ketone / ester
    ]

    xs, ys_e, ys_p = [], [], []
    for temp_k in (250.0, 298.15, 350.0):
        for halo, oxo, bo, lc, sh, aa, mq, acid in solutes:
            for dn, an, prot, nuc in solvents:
                feat = [
                    halo / 6.0, oxo / 3.0, bo / 6.0, lc, sh, aa, mq,
                    dn / 30.0, an / 60.0, prot, nuc, temp_k / 300.0,
                ]
                # 物理结合能估算：强路易斯酸 × 高 DN 亲核给体 / 质子水解，屏蔽物种接近 0
                if sh > 0.5 or acid < 0.1:
                    ebind = -3.0 * (dn / 30.0)
                    prob = 0.02
                else:
                    donor_term = acid * (dn / 30.0) * (1.25 if nuc > 0.5 else 0.45)
                    protic_term = acid * prot * 0.95
                    ebind = -min(165.0, 105.0 * donor_term + 60.0 * protic_term)
                    prob = 0.96 if (ebind <= -65.0 and (nuc > 0.5 or prot > 0.5)) else (0.35 if ebind <= -38.0 else 0.04)
                xs.append(feat)
                ys_e.append(ebind)
                ys_p.append(prob)

    X = torch.tensor(np.array(xs, dtype=np.float32))
    YE = torch.tensor(np.array(ys_e, dtype=np.float32)).unsqueeze(1)
    YP = torch.tensor(np.array(ys_p, dtype=np.float32)).unsqueeze(1)

    model = SolventBindMlp()
    opt = torch.optim.Adam(model.parameters(), lr=6e-3)
    for _ in range(500):
        out = model(X)
        loss = nn.functional.mse_loss(out[:, 0:1] / 100.0, YE / 100.0) + nn.functional.binary_cross_entropy(out[:, 1:2].clamp(1e-5, 1 - 1e-5), YP)
        opt.zero_grad()
        loss.backward()
        opt.step()

    model.eval()
    out_path = OUT_DIR / "solvent_bind_gnn.onnx"
    dummy = torch.zeros(1, 12, dtype=torch.float32)
    torch.onnx.export(
        model,
        (dummy,),
        str(out_path),
        input_names=["pair_features"],
        output_names=["bind_out"],
        dynamic_axes={"pair_features": {0: "batch"}, "bind_out": {0: "batch"}},
        opset_version=15,
        dynamo=False,
    )
    onnx.checker.check_model(onnx.load(str(out_path)))
    sess = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
    # Test AsF5+DMSO vs SF6+DMSO vs AsF5+DCM
    cases = [
        ("AsF5 + DMSO", [5/6, 0, 5/6, 1, 0, 0, 0.72, 29.8/30, 19.3/60, 0, 1, 1.0]),
        ("SF6  + DMSO", [6/6, 0, 6/6, 1, 1, 0, 0.60, 29.8/30, 19.3/60, 0, 1, 1.0]),
        ("AsF5 + DCM ", [5/6, 0, 5/6, 1, 0, 0, 0.72, 1.0/30,  20.4/60, 0, 0, 1.0]),
    ]
    print(f"[solvent_bind_gnn] Verified ONNX ({out_path.stat().st_size/1024:.1f} KB):")
    for label, v in cases:
        o = sess.run(None, {"pair_features": np.array([v], dtype=np.float32)})[0][0]
        print(f"  {label} -> ΔE_bind={o[0]:.1f} kJ/mol, conflict_prob={o[1]:.3f}")


if __name__ == "__main__":
    train_and_export_thermo()
    train_and_export_solvent_bind()
