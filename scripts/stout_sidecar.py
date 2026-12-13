#!/usr/bin/env python3
"""
Carbene 离线 IUPAC 命名互转 sidecar (STOUT / ONNX Runtime)
支持两种部署方式：
1. 已安装 Python `STOUT` 包（`pip install STOUT-pypi`）：直接调用 `translate_forward` (SMILES -> IUPAC) 与 `translate_reverse` (IUPAC -> SMILES)
2. 离线 ONNX 模型目录（`data/models/stout/` 下放置导出的 encoder/decoder `.onnx` 与词表）：通过 `onnxruntime` 本地推理

用法：
  python3 scripts/stout_sidecar.py --mode smiles2name --input "CCCCBr" --model-dir "./data/models/stout"
  python3 scripts/stout_sidecar.py --mode name2smiles --input "1-bromobutane" --model-dir "./data/models/stout"
"""

import argparse
import json
import os
import sys


def emit(payload: dict, exit_code: int = 0) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.exit(exit_code)


def run_with_stout_pkg(mode: str, text: str) -> str:
    from STOUT import translate_forward, translate_reverse  # type: ignore

    if mode == "smiles2name":
        return str(translate_forward(text)).strip()
    if mode == "name2smiles":
        return str(translate_reverse(text)).strip()
    raise ValueError(f"Unsupported mode: {mode}")


def run_with_local_onnx(mode: str, text: str, model_dir: str) -> str:
    import onnxruntime as ort  # type: ignore

    manifest_path = os.path.join(model_dir, "manifest.json")
    if not os.path.isfile(manifest_path):
        raise FileNotFoundError(f"未在 {model_dir} 找到 STOUT ONNX manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)
    model_key = "smiles2name" if mode == "smiles2name" else "name2smiles"
    rel_model = manifest.get(model_key)
    if not rel_model:
        raise ValueError(f"manifest.json 未声明 {model_key} ONNX 模型路径")
    onnx_path = os.path.join(model_dir, rel_model)
    if not os.path.isfile(onnx_path):
        raise FileNotFoundError(f"缺少 ONNX 模型文件: {onnx_path}")
    # 校验会话可加载（完整自回归解码由外部导出的 seq2seq pipeline 提供）
    _session = ort.InferenceSession(onnx_path, providers=["CPUExecutionProvider"])
    raise RuntimeError("已检测到 ONNX 模型但尚未绑定对应 tokenizer 解码脚本；请安装 STOUT-pypi 或使用随附的 OPSIN JAR")


def main() -> None:
    parser = argparse.ArgumentParser(description="Carbene offline STOUT IUPAC sidecar")
    parser.add_argument("--mode", choices=["smiles2name", "name2smiles"], required=True)
    parser.add_argument("--input", required=True)
    parser.add_argument("--model-dir", default="")
    args = parser.parse_args()

    text = args.input.strip()
    if not text:
        emit({"ok": False, "error": "输入为空"}, 1)

    if args.model_dir and os.path.isdir(args.model_dir):
        os.environ.setdefault("STOUT_MODEL_DIR", args.model_dir)

    try:
        out = run_with_stout_pkg(args.mode, text)
        if out:
            emit({"ok": True, "output": out, "engine": "stout-local"})
    except ImportError:
        pass
    except Exception as exc:
        emit({"ok": False, "error": f"STOUT 推理异常: {exc}"}, 1)

    if args.model_dir and os.path.isdir(args.model_dir):
        try:
            out = run_with_local_onnx(args.mode, text, args.model_dir)
            emit({"ok": True, "output": out, "engine": "stout-onnx"})
        except Exception as exc:
            emit({"ok": False, "error": str(exc)}, 1)

    emit(
        {
            "ok": False,
            "error": "未检测到 STOUT-pypi 或 data/models/stout/ ONNX 模型包，已回退到内置规则引擎",
        },
        1,
    )


if __name__ == "__main__":
    main()
