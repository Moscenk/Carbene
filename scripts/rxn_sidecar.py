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
from typing import Optional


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


# ONNX 权重文件名候选（优先 INT8 量化版，其次 FP32）
_ENCODER_CANDIDATES = ("encoder_model_int8.onnx", "encoder_model_quantized.onnx", "encoder_model.onnx")
_DECODER_CANDIDATES = ("decoder_model_int8.onnx", "decoder_model_quantized.onnx", "decoder_model.onnx")


def find_onnx_pair(model_dir: Path):
    """返回 (encoder_path, decoder_path) 或 None。优先 INT8。"""
    enc = next((model_dir / n for n in _ENCODER_CANDIDATES if (model_dir / n).exists()), None)
    dec = next((model_dir / n for n in _DECODER_CANDIDATES if (model_dir / n).exists()), None)
    if enc is None or dec is None:
        return None
    return enc, dec


def has_onnx_weights(model_dir: Path) -> bool:
    return find_onnx_pair(model_dir) is not None


def has_torch_weights(model_dir: Path) -> bool:
    return (
        (model_dir / "model.safetensors").exists()
        or (model_dir / "pytorch_model.bin").exists()
        or any(model_dir.glob("model-*.safetensors"))
        or any(model_dir.glob("pytorch_model-*.bin"))
    )


def is_onnx_runtime_available() -> bool:
    """要求 onnxruntime + numpy + (tokenizers 或 transformers)，不依赖 optimum/torch。"""
    try:
        __import__("onnxruntime")
        __import__("numpy")
    except Exception:
        return False
    for tok_pkg in ("tokenizers", "transformers"):
        try:
            __import__(tok_pkg)
            return True
        except Exception:
            continue
    return False


def check_deps(model_dir: Optional[Path] = None) -> None:
    missing = []
    if model_dir is not None and has_onnx_weights(model_dir):
        onnx_missing = []
        for pkg in ("onnxruntime", "numpy"):
            try:
                __import__(pkg)
            except ImportError:
                onnx_missing.append(pkg)
        has_tok = False
        for tok_pkg in ("tokenizers", "transformers"):
            try:
                __import__(tok_pkg)
                has_tok = True
                break
            except ImportError:
                continue
        if not has_tok:
            onnx_missing.append("tokenizers")
        if not onnx_missing:
            missing = []
        else:
            torch_missing = []
            for pkg in ("torch", "transformers", "sentencepiece"):
                try:
                    __import__(pkg)
                except ImportError:
                    torch_missing.append(pkg)
            missing = onnx_missing if torch_missing else []
    else:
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
    """
    导出 ReactionT5 为 ONNX 并做 INT8 动态量化。

    不依赖 optimum（其与 Python 3.13+/新版 transformers 存在元编程不兼容），
    直接用 torch.onnx.export + onnxruntime.quantization，兼容性更好。

    支持 CARBENE_SOURCE_MODEL_DIR：从该目录读取 PyTorch 权重，
    导出结果写入 model_dir。
    """
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"

    source_dir = Path(os.environ.get("CARBENE_SOURCE_MODEL_DIR", "")).expanduser()
    if not str(source_dir) or not (source_dir / "config.json").exists():
        source_dir = model_dir

    if not (source_dir / "config.json").exists():
        sys.stderr.write(f"源模型目录无效或未下载权重: {source_dir}\n")
        sys.exit(3)

    model_dir.mkdir(parents=True, exist_ok=True)

    try:
        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
    except ImportError as exc:
        sys.stderr.write(f"缺少 PyTorch/transformers: {exc}\n")
        sys.exit(2)

    tokenizer = AutoTokenizer.from_pretrained(str(source_dir), local_files_only=True)
    model = AutoModelForSeq2SeqLM.from_pretrained(str(source_dir), local_files_only=True)
    model.eval()

    # ---- encoder ----
    enc_path = model_dir / "encoder_model.onnx"
    enc = model.get_encoder()
    ids = torch.randint(3, 1000, (1, 32), dtype=torch.long)
    mask = torch.ones(1, 32, dtype=torch.long)
    torch.onnx.export(
        enc,
        (ids, mask),
        str(enc_path),
        input_names=["input_ids", "attention_mask"],
        output_names=["last_hidden_state"],
        dynamic_axes={
            "input_ids": {0: "b", 1: "s"},
            "attention_mask": {0: "b", 1: "s"},
            "last_hidden_state": {0: "b", 1: "s"},
        },
        opset_version=14,
        do_constant_folding=True,
    )

    # ---- decoder（单步，含 lm_head）----
    dec_path = model_dir / "decoder_model.onnx"

    class _DecoderWithHead(torch.nn.Module):
        def __init__(self, m):
            super().__init__()
            self.dec = m.get_decoder()
            self.lm_head = m.lm_head

        def forward(self, decoder_input_ids, encoder_hidden_states, encoder_attention_mask):
            out = self.dec(
                input_ids=decoder_input_ids,
                encoder_hidden_states=encoder_hidden_states,
                encoder_attention_mask=encoder_attention_mask,
                use_cache=False,
                return_dict=True,
            )
            return self.lm_head(out.last_hidden_state)

    step = _DecoderWithHead(model)
    d_ids = torch.randint(3, 1000, (1, 4), dtype=torch.long)
    e_hidden = torch.randn(1, 32, model.config.d_model)
    e_mask = torch.ones(1, 32, dtype=torch.long)
    with torch.no_grad():
        torch.onnx.export(
            step,
            (d_ids, e_hidden, e_mask),
            str(dec_path),
            input_names=["decoder_input_ids", "encoder_hidden_states", "encoder_attention_mask"],
            output_names=["logits"],
            dynamic_axes={
                "decoder_input_ids": {0: "b", 1: "ds"},
                "encoder_hidden_states": {0: "b", 1: "es"},
                "encoder_attention_mask": {0: "b", 1: "es"},
                "logits": {0: "b", 1: "ds"},
            },
            opset_version=14,
            do_constant_folding=True,
        )

    tokenizer.save_pretrained(str(model_dir))
    # 复制配置文件，否则后续加载会报「目录无效」
    for name in ("config.json", "generation_config.json", "special_tokens_map.json"):
        src_file = source_dir / name
        if src_file.exists():
            (model_dir / name).write_bytes(src_file.read_bytes())

    quantized = False
    if quantize_int8:
        try:
            from onnxruntime.quantization import quantize_dynamic, QuantType

            for name in ("encoder_model.onnx", "decoder_model.onnx"):
                s = model_dir / name
                d = model_dir / name.replace(".onnx", "_int8.onnx")
                quantize_dynamic(str(s), str(d), weight_type=QuantType.QInt8)
            quantized = True
        except Exception as exc:
            sys.stderr.write(f"INT8 量化失败（已保留 FP32 ONNX）: {exc}\n")

    print(
        json.dumps(
            {
                "ok": True,
                "modelDir": str(model_dir),
                "sourceDir": str(source_dir),
                "onnxExported": True,
                "int8Quantized": quantized,
            },
            ensure_ascii=False,
        )
    )


class _FastTokenizerAdapter:
    """基于 HuggingFace `tokenizers` 库的零 transformers 轻量化适配器。"""

    def __init__(self, model_dir: Path):
        from tokenizers import Tokenizer

        tok_file = model_dir / "tokenizer.json"
        if not tok_file.exists():
            raise RuntimeError(f"缺少 tokenizer.json: {tok_file}")
        self._tok = Tokenizer.from_file(str(tok_file))
        self.pad_token_id = 0
        self.eos_token_id = 1
        cfg_file = model_dir / "config.json"
        if cfg_file.exists():
            try:
                cfg = json.loads(cfg_file.read_text(encoding="utf-8"))
                if isinstance(cfg.get("pad_token_id"), int):
                    self.pad_token_id = cfg["pad_token_id"]
                if isinstance(cfg.get("eos_token_id"), int):
                    self.eos_token_id = cfg["eos_token_id"]
            except Exception:
                pass

    def encode_np(self, text: str, max_length: int = 256):
        import numpy as np

        enc = self._tok.encode(text)
        ids = enc.ids[:max_length]
        mask = enc.attention_mask[:max_length]
        return {
            "input_ids": np.array([ids], dtype=np.int64),
            "attention_mask": np.array([mask], dtype=np.int64),
        }

    def decode(self, token_ids, skip_special_tokens: bool = True) -> str:
        return self._tok.decode([int(i) for i in token_ids], skip_special_tokens=skip_special_tokens)


def _load_onnx_tokenizer(model_dir: Path):
    """优先使用轻量级 `tokenizers`（零 transformers/torch 依赖），不存在时回退 AutoTokenizer。"""
    tok_json = model_dir / "tokenizer.json"
    if tok_json.exists():
        try:
            return _FastTokenizerAdapter(model_dir)
        except Exception:
            pass
    from transformers import AutoTokenizer

    return AutoTokenizer.from_pretrained(str(model_dir), local_files_only=True)


def predict_onnx_native(model_dir: Path, prompt: str, tokenizer, top_k: int):
    """
    用原生 onnxruntime 做 encoder-decoder 贪心解码（不依赖 optimum 或 transformers）。
    返回 (decoded_text, score)。
    """
    import numpy as np
    import onnxruntime as ort

    pair = find_onnx_pair(model_dir)
    if pair is None:
        raise RuntimeError("未找到 ONNX encoder/decoder 权重")
    enc_path, dec_path = pair

    so = ort.SessionOptions()
    so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    enc_sess = ort.InferenceSession(str(enc_path), so, providers=["CPUExecutionProvider"])
    dec_sess = ort.InferenceSession(str(dec_path), so, providers=["CPUExecutionProvider"])

    enc_inputs = {i.name for i in enc_sess.get_inputs()}
    dec_inputs = {i.name for i in dec_sess.get_inputs()}

    if hasattr(tokenizer, "encode_np"):
        inp = tokenizer.encode_np(prompt, max_length=256)
    else:
        inp = tokenizer(prompt, return_tensors="np", truncation=True, max_length=256)
    ids = inp["input_ids"].astype(np.int64)
    mask = inp["attention_mask"].astype(np.int64)

    enc_feed = {}
    if "input_ids" in enc_inputs:
        enc_feed["input_ids"] = ids
    if "attention_mask" in enc_inputs:
        enc_feed["attention_mask"] = mask
    hidden = enc_sess.run(None, enc_feed)[0]

    start_id = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else 0
    eos_id = tokenizer.eos_token_id if tokenizer.eos_token_id is not None else 1
    dec_ids = np.array([[start_id]], dtype=np.int64)

    import math as _math
    total_logprob = 0.0
    steps = 0
    for _ in range(160):
        feed = {}
        if "decoder_input_ids" in dec_inputs:
            feed["decoder_input_ids"] = dec_ids
        elif "input_ids" in dec_inputs:
            feed["input_ids"] = dec_ids
        if "encoder_hidden_states" in dec_inputs:
            feed["encoder_hidden_states"] = hidden
        if "encoder_attention_mask" in dec_inputs:
            feed["encoder_attention_mask"] = mask
        logits = dec_sess.run(None, feed)[0]

        last = logits[0, -1, :].astype(np.float64)
        last -= last.max()
        probs = np.exp(last)
        probs /= probs.sum()
        nxt = int(np.argmax(probs))
        total_logprob += _math.log(max(float(probs[nxt]), 1e-12))
        steps += 1

        dec_ids = np.concatenate([dec_ids, np.array([[nxt]], dtype=np.int64)], axis=1)
        if nxt == eos_id:
            break

    text = tokenizer.decode(dec_ids[0], skip_special_tokens=True)
    score = _math.exp(max(total_logprob / max(steps, 1), -20.0))
    return text, round(float(score), 4)


def do_predict(model_dir: Path, reactant: str, reagent: str, top_k: int, backend: str = "auto") -> None:
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"

    if not (model_dir / "config.json").exists():
        sys.stderr.write(f"本地模型目录无效或未下载权重: {model_dir}\n")
        sys.exit(3)

    prompt = f"REACTANT:{reactant.strip()}REAGENT:{reagent.strip() if reagent.strip() else ' '}"
    num_beams = max(top_k, 5)

    cuda_ready = False
    try:
        import torch as _torch
        cuda_ready = bool(_torch.cuda.is_available())
    except Exception:
        cuda_ready = False

    has_onnx = has_onnx_weights(model_dir)
    has_torch = has_torch_weights(model_dir)
    onnx_ready = is_onnx_runtime_available()

    use_onnx = False
    if backend == "onnx":
        use_onnx = onnx_ready and has_onnx
        if not use_onnx:
            sys.stderr.write("已指定 --backend onnx，但缺少 onnxruntime / tokenizers / numpy 或 ONNX 权重文件\n")
            sys.exit(4)
    elif backend == "auto":
        # 目录中仅有 ONNX 权重（无 PyTorch 权重）时，即使本机有 CUDA GPU 也必须走 ONNX，
        # 严禁静默落入 PyTorch 报误导性的 "no file named model.safetensors"。
        if has_onnx and not has_torch:
            if not onnx_ready:
                sys.stderr.write(
                    "检测到本地 ReactionT5v2 INT8 ONNX 模型，但当前 Python 缺少 onnxruntime / tokenizers / numpy；"
                    "请在「计算引擎」中点击一键补齐独立 Python 依赖。\n"
                )
                sys.exit(2)
            use_onnx = True
        elif not cuda_ready and has_onnx and onnx_ready:
            use_onnx = True

    active_backend = "torch"
    if use_onnx:
        # 原生 onnxruntime + tokenizers 贪心解码：不依赖 optimum、transformers 或 PyTorch
        try:
            tokenizer = _load_onnx_tokenizer(model_dir)
        except ImportError as exc:
            sys.stderr.write(f"缺少 Python 依赖（ONNX 推理需安装 tokenizers 或 transformers）: {exc}\n")
            sys.exit(2)
        text, score = predict_onnx_native(model_dir, prompt, tokenizer, top_k)
        cleaned = text.replace(" ", "").strip()
        canon = canonicalize_smiles(cleaned) or cleaned
        print(
            json.dumps(
                {
                    "predictions": [{"smiles": canon, "score": score}] if canon else [],
                    "backend": "onnx-int8",
                },
                ensure_ascii=False,
            )
        )
        return

    else:
        try:
            import torch
            from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
        except ImportError as exc:
            sys.stderr.write(
                f"缺少 Python 依赖（PyTorch 回退推理需安装 torch、transformers、sentencepiece）: {exc}\n"
            )
            sys.exit(2)

        tokenizer = AutoTokenizer.from_pretrained(str(model_dir), local_files_only=True)

        inputs = tokenizer(prompt, return_tensors="pt", truncation=True, max_length=256)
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
        check_deps(Path(args.model_dir) if args.model_dir else None)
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
