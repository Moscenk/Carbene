#!/usr/bin/env python3
"""
Carbene Stage 2 Physics-Informed Residual Physchem-GNN v3 trainer.
Exports a 9-output opset-15 ONNX model:
  props [1, 9] = [logP, logS, pkaAcid, pkaBase, bpC, deltaHfKj, mpC, bpSigma, mpSigma]
where bpSigma / mpSigma (in °C) are learned positive uncertainty bounds used for
inverse-variance fusion with the pure-Rust Stage 1 physchem estimator.
Zero copyright-encumbered datasets: uses curated physical constants + repo KB +
local carbene_core.sqlite experimental mp/bp entries.
"""

from __future__ import annotations

import argparse
import json
import math
import sqlite3
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import numpy as np
import onnx
import onnxruntime as ort
import torch
import torch.nn as nn
import torch.nn.functional as F

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))

from export_suite_onnx import (
    FEATURE_DIM,
    DenseGraphAttnLayer,
    build_physchem_corpus,
    featurize_graph,
    load_kb_physchem_samples,
    parse_kb_temp_c,
    parse_smiles_to_graph as _base_parse_smiles,
)

# Public physical constants (IUPAC/NIST/CRC handbook reference points, multi-ring & polar coverage)
EXTRA_MULTIRING_CORPUS: List[Tuple[str, str, Optional[float], Optional[float]]] = [
    ("azulene", "c1ccc2cccc2cc1", 99.5, 242.0),
    ("naphthalene", "c1ccc2ccccc2c1", 80.3, 218.0),
    ("anthracene", "c1ccc2cc3ccccc3cc2c1", 216.0, 340.0),
    ("phenanthrene", "c1ccc2c(c1)ccc3ccccc23", 100.0, 340.0),
    ("pyrene", "c1cc2ccc3cccc4ccc(c1)c2c34", 151.0, 404.0),
    ("fluoranthene", "c1ccc2c(c1)c3cccc4cccc2c34", 110.8, 384.0),
    ("fluorene", "c1ccc2c(c1)Cc3ccccc32", 116.0, 295.0),
    ("biphenyl", "c1ccc(cc1)c2ccccc2", 69.2, 255.0),
    ("carbazole", "c1ccc2c(c1)nc3ccccc23", 245.0, 355.0),
    ("dibenzofuran", "c1ccc2c(c1)c3ccccc3o2", 83.0, 287.0),
    ("dibenzothiophene", "c1ccc2c(c1)c3ccccc3s2", 99.0, 332.0),
    ("salicylic_acid", "OC(=O)c1ccccc1O", 158.6, 211.0),
    ("p_hydroxybenzoic_acid", "OC(=O)c1ccc(O)cc1", 214.5, None),
    ("catechol", "Oc1ccccc1O", 105.0, 245.5),
    ("resorcinol", "Oc1cccc(O)c1", 110.0, 277.0),
    ("hydroquinone", "Oc1ccc(O)cc1", 172.0, 287.0),
    ("p_xylene", "Cc1ccc(C)cc1", 13.3, 138.4),
    ("m_xylene", "Cc1cccc(C)c1", -47.9, 139.1),
    ("o_xylene", "Cc1ccccc1C", -25.2, 144.4),
    ("mesitylene", "Cc1cc(C)cc(C)c1", -44.7, 164.7),
    ("hexamethylbenzene", "Cc1c(C)c(C)c(C)c(C)c1C", 166.0, 264.0),
    ("oxalic_acid", "OC(=O)C(=O)O", 189.5, None),
    ("succinic_acid", "OC(=O)CCC(=O)O", 185.0, 235.0),
    ("adipic_acid", "OC(=O)CCCCC(=O)O", 152.0, 337.5),
    ("urea", "NC(=O)N", 133.0, None),
    ("benzamide", "NC(=O)c1ccccc1", 128.0, 288.0),
    ("acetanilide", "CC(=O)Nc1ccccc1", 114.3, 304.0),
    ("glycerol", "OCC(O)CO", 17.8, 290.0),
    ("ethylene_glycol", "OCCO", -12.9, 197.3),
    ("perfluorohexane", "FC(F)(F)C(F)(F)C(F)(F)C(F)(F)C(F)(F)C(F)(F)F", -87.0, 56.6),
    ("hexafluorobenzene", "Fc1c(F)c(F)c(F)c(F)c1F", 5.1, 80.2),
    ("hexachlorobenzene", "Clc1c(Cl)c(Cl)c(Cl)c(Cl)c1Cl", 231.0, 325.0),
    ("p_dichlorobenzene", "Clc1ccc(Cl)cc1", 53.5, 174.0),
    ("o_dichlorobenzene", "Clc1ccccc1Cl", -17.0, 180.5),
    ("p_dibromobenzene", "Brc1ccc(Br)cc1", 87.3, 218.5),
    ("pyridine", "c1ccncc1", -41.6, 115.2),
    ("quinoline", "c1ccc2ncccc2c1", -15.0, 237.7),
    ("indole", "c1ccc2c(c1)ccn2", 52.5, 253.0),
    ("furan", "c1ccoc1", -85.6, 31.4),
    ("thiophene", "c1ccsc1", -38.2, 84.0),
    ("acridine", "c1ccc2nc3ccccc3cc2c1", 107.0, 346.0),
    ("phenazine", "c1ccc2nc3ccccc3nc2c1", 174.0, 357.0),
    ("coronene", "c1cc2ccc3ccc4ccc5ccc6ccc1c7c2c3c4c5c67", 438.0, 525.0),
    ("chrysene", "c1ccc2c(c1)ccc3c2ccc4ccccc34", 258.0, 448.0),
    ("triphenylene", "c1ccc2c(c1)c3ccccc3c4ccccc24", 198.0, 438.0),
    ("terphenyl_p", "c1ccc(cc1)c2ccc(cc2)c3ccccc3", 213.0, 389.0),
    ("stilbene_e", "c1ccc(cc1)C=Cc2ccccc2", 124.0, 307.0),
    ("diphenylmethane", "c1ccc(cc1)Cc2ccccc2", 25.0, 264.0),
    ("benzophenone", "O=C(c1ccccc1)c2ccccc2", 48.5, 305.4),
    ("coumarin", "O=c1ccc2ccccc2o1", 71.0, 301.7),
    ("phthalic_anhydride", "O=C1OC(=O)c2ccccc12", 131.6, 295.0),
    ("dmso_neutral", "CS(=O)C", 19.0, 189.0),
    ("dmf", "CN(C)C=O", -60.5, 153.0),
    ("acetonitrile", "CC#N", -45.7, 81.6),
    ("thf", "C1CCOC1", -108.4, 66.0),
    ("dioxane", "C1COCCO1", 11.8, 101.1),
    ("cyclohexane", "C1CCCCC1", 6.5, 80.7),
    ("cyclopentane", "C1CCCC1", -93.9, 49.3),
    ("annulene18", "C1=CC=CC=CC=CC=CC=CC=CC=CC=C1", 230.0, None),
]


def parse_smiles_extended(smi: str):
    """Wrap export_suite_onnx parser, gracefully dropping explicit brackets like [nH] or %xx for clean neutral coverage."""
    cleaned = smi.replace("[nH]", "n").replace("[oH]", "o").replace("[sH]", "s")
    parsed = _base_parse_smiles(cleaned)
    return parsed


def load_sqlite_samples(db_path: Path, seen_smiles: set) -> List[Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    if not db_path.is_file():
        return []
    out = []
    try:
        con = sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True)
        cur = con.cursor()
        rows = cur.execute(
            "SELECT smiles, mp_c, bp_c FROM substances WHERE smiles != '' AND (mp_c != '—' OR bp_c != '—') LIMIT 1200"
        ).fetchall()
        con.close()
    except Exception as exc:
        print(f"  [SQLite] skip ({exc})")
        return []

    for smi_raw, mp_raw, bp_raw in rows:
        smi = (smi_raw or "").strip()
        if not smi or smi in seen_smiles or "." in smi or "+" in smi or "-" in smi:
            continue
        mp = parse_kb_temp_c(mp_raw)
        bp = parse_kb_temp_c(bp_raw)
        if mp is None and bp is None:
            continue
        if mp is not None and bp is not None and mp >= bp:
            continue
        parsed = parse_smiles_extended(smi)
        if parsed is None:
            continue
        atoms, bonds = parsed
        x, b_mat = featurize_graph(atoms, bonds)
        props = np.zeros(7, dtype=np.float32)
        mask = np.zeros(7, dtype=np.float32)
        if bp is not None:
            props[4] = float(bp)
            mask[4] = 1.0
        if mp is not None:
            props[6] = float(mp)
            mask[6] = 1.0
        seen_smiles.add(smi)
        out.append((x, b_mat, props, mask))
    return out


class PhyschemGNNv3Net(nn.Module):
    """
    9-output Physics-Informed Residual GNN:
      [0..6] = [logP, logS, pkaAcid, pkaBase, bpC, deltaHfKj, mpC]
      [7..8] = [bpSigma, mpSigma] (strictly positive uncertainties in °C via softplus + floor)
    """

    def __init__(self, in_dim: int = FEATURE_DIM, d_model: int = 96, n_layers: int = 3):
        super().__init__()
        self.in_proj = nn.Sequential(nn.Linear(in_dim, d_model), nn.ReLU(), nn.LayerNorm(d_model))
        self.layers = nn.ModuleList([DenseGraphAttnLayer(d_model, 4) for _ in range(n_layers)])
        self.head = nn.Sequential(
            nn.Linear(d_model * 2 + 1, d_model),
            nn.ReLU(),
            nn.Linear(d_model, d_model // 2),
            nn.ReLU(),
            nn.Linear(d_model // 2, 7),
        )
        self.sigma_head = nn.Sequential(
            nn.Linear(d_model * 2 + 1, d_model // 2),
            nn.ReLU(),
            nn.Linear(d_model // 2, 2),
        )

    def forward(self, atom_features: torch.Tensor, bond_matrix: torch.Tensor) -> torch.Tensor:
        h0 = self.in_proj(atom_features)
        h = h0
        for layer in self.layers:
            h = layer(h, bond_matrix)
        h = h + h0
        h_mean = h.mean(dim=1)
        h_sum = h.sum(dim=1) / 12.0
        n_scale = torch.ones_like(atom_features[:, :, :1]).sum(dim=1) / 20.0
        pooled = torch.cat([h_mean, h_sum, n_scale], dim=-1)
        props = self.head(pooled)
        # Positive uncertainty in normalized units (multiplied by 100.0 after export scaling -> °C)
        sigmas = F.softplus(self.sigma_head(pooled)) + 0.12
        return torch.cat([props, sigmas], dim=-1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-root", type=Path, default=Path(r"D:\Carbene\sidecar\models"))
    ap.add_argument("--sqlite", type=Path, default=Path(r"D:\Carbene\data\kb\carbene_core.sqlite"))
    ap.add_argument("--epochs", type=int, default=90)
    args = ap.parse_args()

    t0 = time.perf_counter()
    torch.manual_seed(2028)
    rng = np.random.default_rng(2028)

    curated = build_physchem_corpus()
    kb_samples = load_kb_physchem_samples()
    seen: set = set()
    sqlite_samples = load_sqlite_samples(args.sqlite, seen)

    extra_samples: List[Tuple[str, np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = []
    for name, smi, mp, bp in EXTRA_MULTIRING_CORPUS:
        parsed = parse_smiles_extended(smi)
        if parsed is None:
            print(f"  [WARN] skip unparsed multi-ring {name}: {smi}")
            continue
        atoms, bonds = parsed
        x, b_mat = featurize_graph(atoms, bonds)
        props = np.zeros(7, dtype=np.float32)
        mask = np.zeros(7, dtype=np.float32)
        if bp is not None:
            props[4] = float(bp)
            mask[4] = 1.0
        if mp is not None:
            props[6] = float(mp)
            mask[6] = 1.0
        extra_samples.append((name, x, b_mat, props, mask))

    # Build train/val split (hold out 15% of KB + SQLite for real generalization MAE)
    full_mask = np.ones(7, dtype=np.float32)
    train_set: List[Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, float]] = []
    val_set: List[Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = []

    for x, b, p in curated:
        train_set.append((x, b, p, full_mask, 2.0))
    for _name, x, b, p, m in extra_samples:
        train_set.append((x, b, p, m, 1.8))

    pooled_real = kb_samples + sqlite_samples
    perm = rng.permutation(len(pooled_real))
    n_val = max(12, int(len(pooled_real) * 0.15)) if pooled_real else 0
    val_idx = set(int(i) for i in perm[:n_val])
    for idx, (x, b, p, m) in enumerate(pooled_real):
        if idx in val_idx:
            val_set.append((x, b, p, m))
        else:
            train_set.append((x, b, p, m, 1.0))

    print(
        f"[Physchem-GNN-v3] Corpus: {len(curated)} curated + {len(extra_samples)} multi-ring + "
        f"{len(kb_samples)} repoKB + {len(sqlite_samples)} sqlite | "
        f"train={len(train_set)}, held-out val={len(val_set)}"
    )

    scales = np.array([2.0, 2.0, 15.0, 6.0, 100.0, 200.0, 100.0], dtype=np.float32)
    model = PhyschemGNNv3Net()
    opt = torch.optim.AdamW(model.parameters(), lr=3.5e-3, weight_decay=2e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=max(1, args.epochs))

    for ep in range(args.epochs):
        order = rng.permutation(len(train_set))
        total = 0.0
        opt.zero_grad()
        for step, idx in enumerate(order):
            x, b, props, mask, wt = train_set[int(idx)]
            xt = torch.from_numpy(x).unsqueeze(0)
            bt = torch.from_numpy(b).unsqueeze(0)
            pt = torch.from_numpy(props / scales).unsqueeze(0)
            mt = torch.from_numpy(mask).unsqueeze(0)
            out = model(xt, bt)
            pred = out[:, :7]
            sig_bp = out[:, 7:8]
            sig_mp = out[:, 8:9]
            elem_huber = F.smooth_l1_loss(pred, pt, reduction="none") * mt
            loss_main = elem_huber.sum() / (mt.sum() + 1e-6)
            # Gaussian NLL term for calibrated uncertainty (bp = idx 4, mp = idx 6)
            nll = torch.tensor(0.0)
            if mask[4] > 0.5:
                err_bp = (pred[:, 4:5].detach() - pt[:, 4:5]) ** 2
                nll = nll + 0.15 * (0.5 * err_bp / (sig_bp ** 2) + torch.log(sig_bp))
            if mask[6] > 0.5:
                err_mp = (pred[:, 6:7].detach() - pt[:, 6:7]) ** 2
                nll = nll + 0.15 * (0.5 * err_mp / (sig_mp ** 2) + torch.log(sig_mp))
            loss = ((loss_main + nll.mean()) * wt) / 8.0
            loss.backward()
            total += float(loss.item() * 8.0)
            if (step + 1) % 8 == 0 or step == len(order) - 1:
                torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
                opt.step()
                opt.zero_grad()
        sched.step()
        if (ep + 1) % 15 == 0 or ep == args.epochs - 1:
            print(f"  [epoch {ep+1:3d}/{args.epochs}] loss={total/len(train_set):.4f}")

    # Bake denormalization scales into linear heads so ONNX directly emits °C and sigma in °C!
    with torch.no_grad():
        scale_t = torch.from_numpy(scales)
        last_lin: nn.Linear = model.head[-1]  # type: ignore
        last_lin.weight.mul_(scale_t.unsqueeze(1))
        last_lin.bias.mul_(scale_t)

    # Wrap sigma scaling by 100.0 °C inside a tiny export wrapper
    class ExportWrapper(nn.Module):
        def __init__(self, inner: PhyschemGNNv3Net):
            super().__init__()
            self.inner = inner

        def forward(self, atom_features: torch.Tensor, bond_matrix: torch.Tensor) -> torch.Tensor:
            out = self.inner(atom_features, bond_matrix)
            props = out[:, :7]
            sigs = torch.clamp(out[:, 7:9] * 100.0, min=10.0, max=180.0)
            return torch.cat([props, sigs], dim=-1)

    wrapped = ExportWrapper(model).eval()

    def eval_mae(ds):
        bp_e, mp_e, bp_s, mp_s = [], [], [], []
        with torch.no_grad():
            for row in ds:
                x, b, p, m = row[0], row[1], row[2], row[3]
                o = wrapped(torch.from_numpy(x).unsqueeze(0), torch.from_numpy(b).unsqueeze(0))[0].numpy()
                if m[4] > 0.5:
                    bp_e.append(abs(float(o[4]) - float(p[4])))
                    bp_s.append(float(o[7]))
                if m[6] > 0.5:
                    mp_e.append(abs(float(o[6]) - float(p[6])))
                    mp_s.append(float(o[8]))
        return bp_e, mp_e, bp_s, mp_s

    tr_bp, tr_mp, _, _ = eval_mae(train_set)
    va_bp, va_mp, va_bps, va_mps = eval_mae(val_set)
    print(
        f"[Physchem-GNN-v3] Train time={time.perf_counter()-t0:.1f}s\n"
        f"  Train: BpMAE={np.mean(tr_bp):.1f}°C (n={len(tr_bp)}) | MpMAE={np.mean(tr_mp):.1f}°C (n={len(tr_mp)})\n"
        f"  Held-out Val: BpMAE={np.mean(va_bp) if va_bp else float('nan'):.1f}°C (n={len(va_bp)}, meanσ={np.mean(va_bps) if va_bps else 0:.1f}°C) | "
        f"MpMAE={np.mean(va_mp) if va_mp else float('nan'):.1f}°C (n={len(va_mp)}, meanσ={np.mean(va_mps) if va_mps else 0:.1f}°C)"
    )

    # Sanity checks
    for nm, smi in [
        ("ethanol", "CCO"),
        ("azulene", "c1ccc2cccc2cc1"),
        ("naphthalene", "c1ccc2ccccc2c1"),
        ("anthracene", "c1ccc2cc3ccccc3cc2c1"),
        ("pyrene", "c1cc2ccc3cccc4ccc(c1)c2c34"),
        ("coronene", "c1cc2ccc3ccc4ccc5ccc6ccc1c7c2c3c4c5c67"),
    ]:
        parsed = parse_smiles_extended(smi)
        if parsed is None:
            continue
        x, b = featurize_graph(*parsed)
        with torch.no_grad():
            o = wrapped(torch.from_numpy(x).unsqueeze(0), torch.from_numpy(b).unsqueeze(0))[0].numpy()
        print(f"  [Sanity] {nm:12s}: Bp={o[4]:6.1f}±{o[7]:.0f}°C | Mp={o[6]:6.1f}±{o[8]:.0f}°C | LogP={o[0]:5.2f}")

    out_path = args.out_root / "Physchem-GNN" / "physchem_gnn.onnx"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    dummy_x = torch.from_numpy(curated[9][0]).unsqueeze(0)
    dummy_b = torch.from_numpy(curated[9][1]).unsqueeze(0)
    with torch.no_grad():
        torch.onnx.export(
            wrapped,
            (dummy_x, dummy_b),
            str(out_path),
            export_params=True,
            opset_version=15,
            do_constant_folding=True,
            input_names=["atom_features", "bond_matrix"],
            output_names=["props"],
            dynamic_axes={
                "atom_features": {0: "batch", 1: "num_atoms"},
                "bond_matrix": {0: "batch", 1: "num_atoms", 2: "num_atoms"},
                "props": {0: "batch"},
            },
            dynamo=False,
        )
    onnx_model = onnx.load(str(out_path))
    onnx.checker.check_model(onnx_model)
    sess = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
    outs = sess.run(None, {"atom_features": curated[9][0][None, ...], "bond_matrix": curated[9][1][None, ...]})
    assert outs[0].shape == (1, 9) and np.all(np.isfinite(outs[0])), f"Bad output: {outs[0]}"

    meta = {
        "model_id": "Carbene-Physchem-GNN-v3",
        "tier": "standard",
        "outputs": ["logP", "logS", "pkaAcid", "pkaBase", "bpC", "deltaHfKj", "mpC", "bpSigma", "mpSigma"],
        "curated_samples": len(curated),
        "multiring_samples": len(extra_samples),
        "repo_kb_samples": len(kb_samples),
        "sqlite_samples": len(sqlite_samples),
        "heldout_val_bp_mae_c": round(float(np.mean(va_bp)), 2) if va_bp else None,
        "heldout_val_mp_mae_c": round(float(np.mean(va_mp)), 2) if va_mp else None,
        "opset": 15,
    }
    (out_path.parent / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[OK] Exported {out_path} ({out_path.stat().st_size/1024:.1f} KB), ORT shape={list(outs[0].shape)}")


if __name__ == "__main__":
    main()
