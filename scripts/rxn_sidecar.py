#!/usr/bin/env python3
"""
Carbene L2 纯离线开源正向反应预测 Sidecar（基于 ReactionT5v2-forward，MIT 协议）

支持双推理后端：
  - ONNX Runtime INT8 量化快速路径（若 model_dir 含 encoder_model*.onnx 且已安装 optimum[onnxruntime]）
  - PyTorch 原生回退路径（AutoModelForSeq2SeqLM）

用法：
  1. 首次按需下载权重（支持可选 HF_ENDPOINT 镜像）：
     python scripts/rxn_sidecar.py --download --model-dir <本地目录> [--model-id sagawa/ReactionT5v2-forward]
  2. 可选导出 ONNX INT8 量化权重以加速纯 CPU 推理：
     python scripts/rxn_sidecar.py --export-onnx --model-dir <本地目录>
  3. 纯离线推理（强制 local_files_only=True，断网运行）：
     python scripts/rxn_sidecar.py --predict --model-dir <本地目录> --reactant "<SMILES>" --reagent "<SMILES>" --top-k 5 [--backend auto|onnx|torch]
  4. 检查 Python 依赖是否齐备：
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


def has_onnx_weights(model_dir: Path) -> bool:
    candidates = (
        "encoder_model_quantized.onnx",
        "encoder_model.onnx",
        "decoder_model_quantized.onnx",
        "decoder_model.onnx",
    )
    return any((model_dir / name).exists() for name in candidates)


def is_onnx_runtime_available() -> bool:
    try:
        __import__("onnxruntime")
        from optimum.onnxruntime import ORTModelForSeq2SeqLM  # noqa: F401
        return True
    except Exception:
        return False


def check_deps() -> None:
    missing = []
    for pkg in ("torch", "transformers", "sentencepiece"):
        try:
            __import__(pkg)
        except ImportError:
            missing.append(pkg)
    onnx_ready = is_onnx_runtime_available()
    cuda_available = False
    gpu_name = None
    try:
        import torch
        cuda_available = bool(torch.cuda.is_available())
        if cuda_available and hasattr(torch.cuda, "get_device_name"):
            gpu_name = torch.cuda.get_device_name(0)
    except Exception:
        pass
    print(
        json.dumps(
            {
                "ok": len(missing) == 0,
                "missing": missing,
                "onnxReady": onnx_ready,
                "cudaAvailable": cuda_available,
                "gpuName": gpu_name,
            },
            ensure_ascii=False,
        )
    )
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


def do_export_onnx(model_dir: Path, quantize_int8: bool = True) -> None:
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    try:
        from optimum.onnxruntime import ORTModelForSeq2SeqLM, ORTQuantizer
        from optimum.onnxruntime.configuration import AutoQuantizationConfig
    except ImportError as exc:
        sys.stderr.write(
            f"缺少 ONNX 导出依赖（需安装 optimum[onnxruntime] 与 onnxruntime）: {exc}\n"
        )
        sys.exit(2)

    if not (model_dir / "config.json").exists():
        sys.stderr.write(f"本地模型目录无效或未下载权重: {model_dir}\n")
        sys.exit(3)

    ort_model = ORTModelForSeq2SeqLM.from_pretrained(str(model_dir), export=True, local_files_only=True)
    ort_model.save_pretrained(str(model_dir))

    quantized = False
    if quantize_int8:
        qconfig = AutoQuantizationConfig.avx2(is_static=False, per_channel=False)
        for onnx_file in sorted(model_dir.glob("*.onnx")):
            if onnx_file.stem.endswith("_quantized"):
                continue
            quantizer = ORTQuantizer.from_pretrained(str(model_dir), file_name=onnx_file.name)
            quantizer.quantize(save_dir=str(model_dir), quantization_config=qconfig)
            quantized = True

    print(
        json.dumps(
            {
                "ok": True,
                "modelDir": str(model_dir),
                "onnxExported": True,
                "int8Quantized": quantized,
            },
            ensure_ascii=False,
        )
    )


def do_predict(model_dir: Path, reactant: str, reagent: str, top_k: int, backend: str = "auto") -> None:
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

    tokenizer = AutoTokenizer.from_pretrained(str(model_dir), local_files_only=True)
    prompt = f"REACTANT:{reactant.strip()}REAGENT:{reagent.strip() if reagent.strip() else ' '}"
    inputs = tokenizer(prompt, return_tensors="pt", truncation=True, max_length=256)
    num_beams = max(top_k, 5)

    cuda_ready = bool(torch.cuda.is_available())
    use_onnx = False
    if backend == "onnx":
        use_onnx = is_onnx_runtime_available() and has_onnx_weights(model_dir)
        if not use_onnx:
            sys.stderr.write("已指定 --backend onnx，但缺少 onnxruntime/optimum 或 ONNX 权重文件\n")
            sys.exit(4)
    elif backend == "auto" and not cuda_ready:
        use_onnx = is_onnx_runtime_available() and has_onnx_weights(model_dir)

    active_backend = "torch"
    if use_onnx:
        from optimum.onnxruntime import ORTModelForSeq2SeqLM

        ort_model = ORTModelForSeq2SeqLM.from_pretrained(str(model_dir), local_files_only=True)
        outputs = ort_model.generate(
            **inputs,
            max_new_tokens=160,
            num_beams=num_beams,
            num_return_sequences=min(top_k, num_beams),
            return_dict_in_generate=True,
            output_scores=True,
        )
        active_backend = "onnx"
    else:
        device = (
            "cuda"
            if torch.cuda.is_available()
            else ("mps" if hasattr(torch.backends, "mps") and torch.backends.mps.is_available() else "cpu")
        )
        load_kwargs = {"local_files_only": True}
        if device == "cuda" and hasattr(torch, "float16"):
            load_kwargs["torch_dtype"] = torch.float16
            active_backend = "cuda-fp16"
        model = AutoModelForSeq2SeqLM.from_pretrained(str(model_dir), **load_kwargs)
        model.to(device)
        model.eval()
        inputs = {k: v.to(device) for k, v in inputs.items()}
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

    print(
        json.dumps(
            {
                "backend": active_backend,
                "predictions": predictions[:top_k],
            },
            ensure_ascii=False,
        )
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Carbene 离线反应预测 Sidecar")
    parser.add_argument("--check-deps", action="store_true", help="检查 Python 依赖")
    parser.add_argument("--download", action="store_true", help="下载开源权重到本地目录")
    parser.add_argument("--export-onnx", action="store_true", help="将本地模型导出为 ONNX INT8 量化格式")
    parser.add_argument("--predict", action="store_true", help="纯离线正向反应预测")
    parser.add_argument("--model-id", default="sagawa/ReactionT5v2-forward")
    parser.add_argument("--model-dir", default="")
    parser.add_argument("--reactant", default="")
    parser.add_argument("--reagent", default="")
    parser.add_argument("--top-k", type=int, default=5)
    parser.add_argument("--backend", choices=("auto", "onnx", "torch"), default="auto")
    args = parser.parse_args()

    if args.check_deps:
        check_deps()
        return

    if not args.model_dir:
        parser.error("--download、--export-onnx 或 --predict 需要指定 --model-dir")

    model_dir = Path(args.model_dir)
    if args.download:
        do_download(args.model_id, model_dir)
    elif args.export_onnx:
        do_export_onnx(model_dir, quantize_int8=True)
    elif args.predict:
        do_predict(model_dir, args.reactant, args.reagent, args.top_k, backend=args.backend)
    else:
        parser.error("请指定 --check-deps、--download、--export-onnx 或 --predict")


if __name__ == "__main__":
    main()
