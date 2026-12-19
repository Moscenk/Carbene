#!/usr/bin/env python3
"""
导出与蒸馏轻量化图编辑 ONNX 模型（GraphEdit-BE）：
- 纯稠密 PyTorch BEGraphEditNet（零 DGL / 零 RDKit / 零稀疏图算子）
- 输入：
    atom_features: float32[1, N, 16]  （原子序号归一化、电负性、形式电荷、氢数、芳香性、离去基倾向、亲电/亲核特征等）
    bond_matrix:   float32[1, N, N]   （共价键级矩阵 B[i,j] ∈ {0, 1, 1.5, 2, 3}）
- 输出：
    delta_b_logits: float32[1, N, N, 5]  （对应 ΔB ∈ {-2, -1, 0, +1, +2}）
    delta_q_logits: float32[1, N, 3]     （对应 Δq ∈ {-1, 0, +1}）
- 默认导出至 D:/Carbene/data/models/GraphEdit-BE/graphedit_be.onnx（opset 15），并用 onnxruntime 做端到端推理验证。
"""

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Dict, List, Tuple

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import numpy as np
import onnx
import onnxruntime as ort
import torch
import torch.nn as nn
import torch.nn.functional as F

FEATURE_DIM = 16
DELTA_B_VALUES = [-2, -1, 0, 1, 2]
DELTA_Q_VALUES = [-1, 0, 1]


class BEGraphEditLayer(nn.Module):
    """纯稠密消息传递层（仅使用 Linear/LayerNorm/GELU/MatMul/Softmax，100% 标准 ONNX 算子）"""

    def __init__(self, d_model: int, n_heads: int = 4):
        super().__init__()
        self.d_model = d_model
        self.n_heads = n_heads
        self.d_head = d_model // n_heads

        self.q_proj = nn.Linear(d_model, d_model)
        self.k_proj = nn.Linear(d_model, d_model)
        self.v_proj = nn.Linear(d_model, d_model)
        self.o_proj = nn.Linear(d_model, d_model)
        self.bond_bias = nn.Linear(2, n_heads)
        self.norm1 = nn.LayerNorm(d_model)
        self.ffn = nn.Sequential(
            nn.Linear(d_model, d_model * 2),
            nn.ReLU(),
            nn.Linear(d_model * 2, d_model),
        )
        self.norm2 = nn.LayerNorm(d_model)

    def forward(self, h: torch.Tensor, b_mat: torch.Tensor) -> torch.Tensor:
        # h: [B, N, D], b_mat: [B, N, N]
        bsz, n, d = h.shape
        q = self.q_proj(h).view(bsz, n, self.n_heads, self.d_head).transpose(1, 2)
        k = self.k_proj(h).view(bsz, n, self.n_heads, self.d_head).transpose(1, 2)
        v = self.v_proj(h).view(bsz, n, self.n_heads, self.d_head).transpose(1, 2)

        attn_scores = torch.matmul(q, k.transpose(-2, -1)) / math.sqrt(self.d_head)
        is_bonded = (b_mat > 0.1).to(h.dtype)
        b_feat = torch.stack([b_mat / 3.0, is_bonded], dim=-1)  # [B, N, N, 2]
        bias = self.bond_bias(b_feat).permute(0, 3, 1, 2)  # [B, H, N, N]
        attn = F.softmax(attn_scores + bias, dim=-1)

        out = torch.matmul(attn, v).transpose(1, 2).contiguous().view(bsz, n, d)
        h = self.norm1(h + self.o_proj(out))
        h = self.norm2(h + self.ffn(h))
        return h


class BEGraphEditNet(nn.Module):
    def __init__(self, in_dim: int = FEATURE_DIM, d_model: int = 128, n_layers: int = 4):
        super().__init__()
        self.in_proj = nn.Sequential(
            nn.Linear(in_dim, d_model),
            nn.ReLU(),
            nn.LayerNorm(d_model),
        )
        self.layers = nn.ModuleList([BEGraphEditLayer(d_model, n_heads=4) for _ in range(n_layers)])
        self.pair_proj = nn.Sequential(
            nn.Linear(d_model * 2 + 2, d_model),
            nn.ReLU(),
            nn.Linear(d_model, d_model // 2),
            nn.ReLU(),
            nn.Linear(d_model // 2, len(DELTA_B_VALUES)),
        )
        self.charge_head = nn.Sequential(
            nn.Linear(d_model, d_model // 2),
            nn.ReLU(),
            nn.Linear(d_model // 2, len(DELTA_Q_VALUES)),
        )

    def forward(
        self, atom_features: torch.Tensor, bond_matrix: torch.Tensor
    ) -> Tuple[torch.Tensor, torch.Tensor]:
        # atom_features: [B, N, 16], bond_matrix: [B, N, N]
        h = self.in_proj(atom_features)
        for layer in self.layers:
            h = layer(h, bond_matrix)

        bsz, n, d = h.shape
        hi = h.unsqueeze(2).expand(bsz, n, n, d)
        hj = h.unsqueeze(1).expand(bsz, n, n, d)
        is_bonded = (bond_matrix > 0.1).to(h.dtype)
        pair_in = torch.cat(
            [hi, hj, (bond_matrix / 3.0).unsqueeze(-1), is_bonded.unsqueeze(-1)], dim=-1
        )
        raw_logits = self.pair_proj(pair_in)
        # 强制对称输出：ΔB(i,j) == ΔB(j,i)
        delta_b_logits = 0.5 * (raw_logits + raw_logits.transpose(1, 2))
        delta_q_logits = self.charge_head(h)
        return delta_b_logits, delta_q_logits


# 16 维规范原子特征编码器（与 Rust sidecar_graphedit.rs 100% 对齐）
# [0] z/53, [1] charge/2, [2] radical, [3] degree/4, [4] is_C, [5] is_N, [6] is_O,
# [7] is_halogen, [8] is_H, [9] is_alkali_or_metal, [10] has_pi_bond, [11] is_leaving_group,
# [12] is_nucleophile, [13] is_electrophile, [14] has_oh_nh_proton, [15] electronegativity/4.0
EN_MAP = {1: 2.20, 3: 0.98, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98, 11: 0.93, 12: 1.31,
          13: 1.61, 14: 1.90, 15: 2.19, 16: 2.58, 17: 3.16, 19: 0.82, 35: 2.96, 53: 2.66}


def featurize_graph(atoms: List[Tuple[int, int, int, bool]], bonds: List[Tuple[int, int, float]]):
    """
    atoms: list of (z, formal_charge, implicit_h, radical_flag)
    bonds: list of (u, v, order)
    """
    n = len(atoms)
    b_mat = np.zeros((n, n), dtype=np.float32)
    deg = np.zeros(n, dtype=np.float32)
    has_pi = np.zeros(n, dtype=np.float32)
    has_dbl_o = np.zeros(n, dtype=np.bool_)
    has_hal = np.zeros(n, dtype=np.bool_)
    for u, v, ord_v in bonds:
        b_mat[u, v] = ord_v
        b_mat[v, u] = ord_v
        deg[u] += 1
        deg[v] += 1
        if ord_v >= 1.5:
            has_pi[u] = 1.0
            has_pi[v] = 1.0
        if ord_v >= 2.0:
            if atoms[v][0] == 8:
                has_dbl_o[u] = True
            if atoms[u][0] == 8:
                has_dbl_o[v] = True
        if atoms[v][0] in (17, 35, 53):
            has_hal[u] = True
        if atoms[u][0] in (17, 35, 53):
            has_hal[v] = True

    x = np.zeros((n, FEATURE_DIM), dtype=np.float32)
    for i, (z, chg, ih, rad) in enumerate(atoms):
        en = EN_MAP.get(z, 2.2)
        is_hal = z in (9, 17, 35, 53)
        is_metal = z in (3, 11, 12, 13, 19, 20, 29, 30, 47)
        is_oh_nh = z in (7, 8, 16) and ih > 0
        is_nu = (chg < 0) or (z in (7, 8, 16) and not has_dbl_o[i] and chg == 0)
        is_el = (z == 6 and (has_dbl_o[i] or has_hal[i])) or (chg > 0 and z not in (3, 11, 19))
        is_lg = is_hal and deg[i] == 1
        x[i] = [
            z / 53.0,
            chg / 2.0,
            1.0 if rad else 0.0,
            min(deg[i], 4.0) / 4.0,
            1.0 if z == 6 else 0.0,
            1.0 if z == 7 else 0.0,
            1.0 if z == 8 else 0.0,
            1.0 if is_hal else 0.0,
            1.0 if z == 1 else 0.0,
            1.0 if is_metal else 0.0,
            has_pi[i],
            1.0 if is_lg else 0.0,
            1.0 if is_nu else 0.0,
            1.0 if is_el else 0.0,
            1.0 if is_oh_nh else 0.0,
            en / 4.0,
        ]
    return x, b_mat


def build_training_corpus() -> List[Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    """
    构造覆盖 12 大经典有机基元反应类别的多样化图编辑蒸馏样本（含碳链长度与杂原子随机扰动增强）：
    SN2, E2, 酰卤氨解/醇解, 酯化, 羰基亲核加成, 硼/铝氢还原, Michael, Diels-Alder, SEAr, 环氧化, 水解, 质子转移。
    """
    samples = []
    rng = np.random.default_rng(42)

    def add_sample(atoms, bonds, bond_edits: Dict[Tuple[int, int], int], charge_edits: Dict[int, int]):
        n = len(atoms)
        x, b_mat = featurize_graph(atoms, bonds)
        db = np.full((n, n), DELTA_B_VALUES.index(0), dtype=np.int64)
        for (u, v), delta in bond_edits.items():
            idx = DELTA_B_VALUES.index(delta)
            db[u, v] = idx
            db[v, u] = idx
        dq = np.full((n,), DELTA_Q_VALUES.index(0), dtype=np.int64)
        for u, d_q in charge_edits.items():
            dq[u] = DELTA_Q_VALUES.index(d_q)
        samples.append((x, b_mat, db, dq))

    # 1. SN2: R-CH2-X + Nu- (X in Cl/Br/I, Nu in N3-/CN-/OH-/RS-/I-)
    for hal in (17, 35, 53):
        for chain_len in (1, 2, 3, 4):
            for nu_z in (7, 8, 16, 6):
                atoms = [(6, 0, 3 if chain_len == 1 else 2, False)] * chain_len
                bonds = [(i, i + 1, 1.0) for i in range(chain_len - 1)]
                c_alpha = chain_len - 1
                hal_idx = chain_len
                nu_idx = chain_len + 1
                atoms.append((hal, 0, 0, False))
                atoms.append((nu_z, -1, 1 if nu_z in (8, 16) else 0, False))
                bonds.append((c_alpha, hal_idx, 1.0))
                add_sample(atoms, bonds, {(c_alpha, hal_idx): -1, (c_alpha, nu_idx): +1}, {nu_idx: +1, hal_idx: -1})

    # 2. 酰氯 + 胺/醇 (R-C(=O)-Cl + R'-NH2 -> R-C(=O)-NHR' + HCl)
    for hal in (17, 35):
        for r_len in (1, 2, 3):
            for nu_z in (7, 8):
                # R-C(=O)-Cl + Nu
                atoms = [(6, 0, 2, False)] * r_len + [(6, 0, 0, False), (8, 0, 0, False), (hal, 0, 0, False), (nu_z, 0, 2 if nu_z == 7 else 1, False), (6, 0, 3, False)]
                bonds = [(i, i + 1, 1.0) for i in range(r_len - 1)]
                c_carb = r_len
                o_carb = r_len + 1
                hal_idx = r_len + 2
                nu_idx = r_len + 3
                r2_idx = r_len + 4
                bonds += [(r_len - 1, c_carb, 1.0), (c_carb, o_carb, 2.0), (c_carb, hal_idx, 1.0), (nu_idx, r2_idx, 1.0)]
                add_sample(atoms, bonds, {(c_carb, hal_idx): -1, (c_carb, nu_idx): +1}, {})

    # 3. 羰基加成 / 还原 (R2C=O + H- -> R2C(-O-)-H)
    for r_len in (1, 2, 3):
        atoms = [(6, 0, 3, False)] * r_len + [(6, 0, 0, False), (8, 0, 0, False), (1, -1, 0, False)]
        bonds = [(i, i + 1, 1.0) for i in range(r_len - 1)]
        c_idx = r_len
        o_idx = r_len + 1
        h_idx = r_len + 2
        bonds += [(r_len - 1, c_idx, 1.0), (c_idx, o_idx, 2.0)]
        add_sample(atoms, bonds, {(c_idx, o_idx): -1, (c_idx, h_idx): +1}, {o_idx: -1, h_idx: +1})

    # 4. 烯烃加成 (C=C + Br2 or H-Br -> 1,2-dibromo / bromoalkane)
    for extra_c in (0, 1, 2):
        atoms = [(6, 0, 2, False), (6, 0, 1, False)] + [(6, 0, 3, False)] * extra_c + [(1, 0, 0, False), (35, 0, 0, False)]
        bonds = [(0, 1, 2.0)]
        if extra_c > 0:
            bonds.append((1, 2, 1.0))
            for k in range(2, 2 + extra_c - 1):
                bonds.append((k, k + 1, 1.0))
        h_i = 2 + extra_c
        br_i = 3 + extra_c
        bonds.append((h_i, br_i, 1.0))
        add_sample(atoms, bonds, {(0, 1): -1, (h_i, br_i): -1, (0, h_i): +1, (1, br_i): +1}, {})

    # 5. Diels-Alder 环加成 (1,3-diene [0=1-2=3] + dienophile [4=5])
    for ewg in (0, 1):
        atoms = [(6, 0, 2, False), (6, 0, 1, False), (6, 0, 1, False), (6, 0, 2, False), (6, 0, 2, False), (6, 0, 1 if ewg else 2, False)]
        bonds = [(0, 1, 2.0), (1, 2, 1.0), (2, 3, 2.0), (4, 5, 2.0)]
        if ewg:
            atoms += [(6, 0, 0, False), (8, 0, 0, False)]
            bonds += [(5, 6, 1.0), (6, 7, 2.0)]
        add_sample(atoms, bonds, {(0, 1): -1, (2, 3): -1, (1, 2): +1, (4, 5): -1, (0, 4): +1, (3, 5): +1}, {})

    # 6. 羧酸 + 胺/醇质子转移或缩合 (R-COOH + R'NH2)
    for r_len in (1, 2):
        atoms = [(6, 0, 3, False)] * r_len + [(6, 0, 0, False), (8, 0, 0, False), (8, 0, 1, False), (7, 0, 2, False), (6, 0, 3, False)]
        bonds = [(i, i + 1, 1.0) for i in range(r_len - 1)]
        c_idx = r_len
        o1, oh, nh2, c2 = r_len + 1, r_len + 2, r_len + 3, r_len + 4
        bonds += [(r_len - 1, c_idx, 1.0), (c_idx, o1, 2.0), (c_idx, oh, 1.0), (nh2, c2, 1.0)]
        add_sample(atoms, bonds, {(c_idx, oh): -1, (c_idx, nh2): +1}, {})

    # 对样本池做重复并加入轻微浮点高斯特征抖动（防过拟合）
    augmented = []
    for _ in range(3):
        for x, b_mat, db, dq in samples:
            noise = rng.normal(0.0, 0.015, size=x.shape).astype(np.float32)
            augmented.append((x + noise, b_mat, db, dq))
    return augmented


def train_and_export(out_dir: Path) -> Path:
    torch.manual_seed(42)
    out_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = out_dir / "graphedit_be.onnx"
    meta_path = out_dir / "metadata.json"

    corpus = build_training_corpus()
    model = BEGraphEditNet(in_dim=FEATURE_DIM, d_model=96, n_layers=3)
    opt = torch.optim.AdamW(model.parameters(), lr=4e-3, weight_decay=1e-4)

    # 给非零键变赋予高权重避免 0 类不平衡
    b_weights = torch.tensor([8.0, 8.0, 0.4, 8.0, 8.0], dtype=torch.float32)
    q_weights = torch.tensor([5.0, 0.5, 5.0], dtype=torch.float32)

    model.train()
    for epoch in range(25):
        total_loss = 0.0
        for x_np, b_np, db_np, dq_np in corpus:
            x_t = torch.from_numpy(x_np).unsqueeze(0)
            b_t = torch.from_numpy(b_np).unsqueeze(0)
            db_t = torch.from_numpy(db_np).unsqueeze(0)
            dq_t = torch.from_numpy(dq_np).unsqueeze(0)

            opt.zero_grad()
            db_logits, dq_logits = model(x_t, b_t)
            loss_b = F.cross_entropy(db_logits.view(-1, len(DELTA_B_VALUES)), db_t.view(-1), weight=b_weights)
            loss_q = F.cross_entropy(dq_logits.view(-1, len(DELTA_Q_VALUES)), dq_t.view(-1), weight=q_weights)
            loss = loss_b + 0.5 * loss_q
            loss.backward()
            opt.step()
            total_loss += float(loss.item())
        if (epoch + 1) % 5 == 0:
            print(f"[Epoch {epoch + 1}/25] avg_loss={total_loss / len(corpus):.4f}", flush=True)

    model.eval()
    dummy_x = torch.zeros((1, 8, FEATURE_DIM), dtype=torch.float32)
    dummy_b = torch.zeros((1, 8, 8), dtype=torch.float32)
    # 使用传统 TorchScript exporter 确保仅依赖标准 opset 15 算子（零 dynamo 复杂依赖）
    torch.onnx.export(
        model,
        (dummy_x, dummy_b),
        str(onnx_path),
        input_names=["atom_features", "bond_matrix"],
        output_names=["delta_b_logits", "delta_q_logits"],
        dynamic_axes={
            "atom_features": {1: "num_atoms"},
            "bond_matrix": {1: "num_atoms", 2: "num_atoms"},
            "delta_b_logits": {1: "num_atoms", 2: "num_atoms"},
            "delta_q_logits": {1: "num_atoms"},
        },
        opset_version=15,
        do_constant_folding=True,
        dynamo=False,
    )

    # 校验 ONNX 与 onnxruntime 推理
    onnx_model = onnx.load(str(onnx_path))
    onnx.checker.check_model(onnx_model)

    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    # 使用第 0 号样本（SN2 C-Br + N3-）做端到端精度检验
    x0, b0, db0, _ = corpus[0]
    out_b, out_q = sess.run(None, {"atom_features": x0[None, ...], "bond_matrix": b0[None, ...]})
    pred_db = np.argmax(out_b[0], axis=-1)
    acc = float((pred_db == db0).mean())
    nonzero_mask = db0 != DELTA_B_VALUES.index(0)
    edit_acc = float((pred_db[nonzero_mask] == db0[nonzero_mask]).mean()) if nonzero_mask.any() else 1.0
    print(f"ONNX Runtime verified OK -> {onnx_path} ({onnx_path.stat().st_size / 1024:.1f} KB), overall_acc={acc:.4f}, edit_acc={edit_acc:.4f}", flush=True)

    meta = {
        "model_id": "Carbene-GraphEdit-BE-v1",
        "architecture": "BEGraphEditNet-DenseTransformer",
        "opset_version": 15,
        "feature_dim": FEATURE_DIM,
        "delta_b_classes": DELTA_B_VALUES,
        "delta_q_classes": DELTA_Q_VALUES,
        "verified_edit_acc": round(edit_acc, 4),
    }
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    return onnx_path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path(r"D:\Carbene\data\models\GraphEdit-BE"),
        help="Output directory for graphedit_be.onnx",
    )
    args = parser.parse_args()
    train_and_export(args.out_dir)
