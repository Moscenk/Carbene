#!/usr/bin/env python3
"""
Carbene L2 纯离线开源正向反应预测 Sidecar（基于 ReactionT5v2-forward，MIT 协议）

用法：
  1. 首次按需下载权重（支持可选 HF_ENDPOINT 镜像）：
     python scripts/rxn_sidecar.py --download --model-dir <本地目录> [--model-id sagawa/ReactionT5v2-forward]
  2. 纯离线推理（强制 local_files_only=True，断网运行）：
     python scripts/rxn_sidecar.py --predict --model-dir <本地目录> --reactant "<SMILES>" --reagent "<SMILES>" --top-k 5
  3. 检查 Python 依赖是否齐备：
     python scripts/rxn_sidecar.py --check-deps
"""

import argparse
import json
import math
import os
import sys
from pathlib import Path


def canonicalize_smiles(smi: str) -> str:
    smi = smi.strip()
    if not smi:
        return ""
    try:
        from rdkit import Chem

        mol = Chem.MolFromSmiles(smi)
        if mol is None:
            return ""
        return Chem.MolToSmiles(mol, canonical=True)
    except Exception:
        return smi


def check_deps() -> None:
    missing = []
    for pkg in ("torch", "transformers", "sentencepiece"):
        try:
            __import__(pkg)
        except ImportError:
            missing.append(pkg)
    print(json.dumps({"ok": len(missing) == 0, "missing": missing}, ensure_ascii=False))
    if missing:
        sys.exit(2)


def do_download(model_id: str, model_dir: Path) -> None:
    try:
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
    except ImportError as exc:
        sys.stderr.write(
            f"缺少 Python 依赖（需安装 torch、transformers、sentencepiece）: {exc}\n"
        )
        sys.exit(2)

    model_dir.mkdir(parents=True, exist_ok=True)
    tokenizer = AutoTokenizer.from_pretrained(model_id)
    model = AutoModelForSeq2SeqLM.from_pretrained(model_id)
    tokenizer.save_pretrained(str(model_dir))
    model.save_pretrained(str(model_dir))
    print(json.dumps({"ok": True, "modelDir": str(model_dir), "modelId": model_id}))


def do_predict(model_dir: Path, reactant: str, reagent: str, top_k: int) -> None:
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    try:
        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
    except ImportError as exc:
        sys.stderr.write(
            f"缺少 Python 依赖（需安装 torch、transformers、sentencepiece）: {exc}\n"
        )
        sys.exit(2)

    if not (model_dir / "config.json").exists():
        sys.stderr.write(f"本地模型目录无效或未下载权重: {model_dir}\n")
        sys.exit(3)

    device = "cuda" if torch.cuda.is_available() else ("mps" if hasattr(torch.backends, "mps") and torch.backends.mps.is_available() else "cpu")
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir), local_files_only=True)
    model = AutoModelForSeq2SeqLM.from_pretrained(str(model_dir), local_files_only=True)
    model.to(device)
    model.eval()

    prompt = f"REACTANT:{reactant.strip()}REAGENT:{reagent.strip() if reagent.strip() else ' '}"
    inputs = tokenizer(prompt, return_tensors="pt", truncation=True, max_length=256)
    inputs = {k: v.to(device) for k, v in inputs.items()}
    num_beams = max(top_k, 5)
    with torch.inference_mode():
        outputs = model.generate(
            **inputs,
            max_new_tokens=160,
            num_beams=num_beams,
            num_return_sequences=min(top_k, num_beams),
            return_dict_in_generate=True,
            output_scores=True,
        )

    decoded = tokenizer.batch_decode(outputs.sequences, skip_special_tokens=True)
    seq_scores = (
        outputs.sequences_scores.tolist()
        if hasattr(outputs, "sequences_scores") and outputs.sequences_scores is not None
        else [0.0] * len(decoded)
    )

    seen = set()
    predictions = []
    for raw_smi, log_score in zip(decoded, seq_scores):
        cleaned = raw_smi.replace(" ", "").strip()
        canon = canonicalize_smiles(cleaned) or cleaned
        if not canon or canon in seen:
            continue
        seen.add(canon)
        # 将 beam log-prob 转为 0~1 可读置信分
        prob = round(float(math.exp(max(min(log_score, 0.0), -20.0))), 4)
        predictions.append({"smiles": canon, "score": prob})

    print(json.dumps({"predictions": predictions[:top_k]}, ensure_ascii=False))


def main() -> None:
    parser = argparse.ArgumentParser(description="Carbene 离线反应预测 Sidecar")
    parser.add_argument("--check-deps", action="store_true", help="检查 Python 依赖")
    parser.add_argument("--download", action="store_true", help="下载开源权重到本地目录")
    parser.add_argument("--predict", action="store_true", help="纯离线正向反应预测")
    parser.add_argument("--model-id", default="sagawa/ReactionT5v2-forward")
    parser.add_argument("--model-dir", default="")
    parser.add_argument("--reactant", default="")
    parser.add_argument("--reagent", default="")
    parser.add_argument("--top-k", type=int, default=5)
    args = parser.parse_args()

    if args.check_deps:
        check_deps()
        return

    if not args.model_dir:
        parser.error("--download 或 --predict 需要指定 --model-dir")

    model_dir = Path(args.model_dir)
    if args.download:
        do_download(args.model_id, model_dir)
    elif args.predict:
        do_predict(model_dir, args.reactant, args.reagent, args.top_k)
    else:
        parser.error("请指定 --check-deps、--download 或 --predict")


if __name__ == "__main__":
    main()
