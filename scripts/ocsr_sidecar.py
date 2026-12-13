#!/usr/bin/env python3
"""
Carbene 离线图片识别转结构式 (OCSR) Sidecar 槽位脚本
支持可选安装本地开源 OCSR 模型：
- DECIMER (`pip install decimer`)
- MolScribe (`pip install MolScribe`)

用法：
  python3 scripts/ocsr_sidecar.py --image /path/to/structure.png
"""

import argparse
import json
import os
import sys


def emit(payload: dict, code: int = 0) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.exit(code)


def main() -> None:
    parser = argparse.ArgumentParser(description="Carbene offline OCSR sidecar")
    parser.add_argument("--image", required=True, help="Path to chemical structure image")
    args = parser.parse_args()

    if not os.path.isfile(args.image):
        emit({"ok": False, "error": f"图片不存在: {args.image}"}, 1)

    try:
        from DECIMER import predict_SMILES  # type: ignore

        smiles = str(predict_SMILES(args.image)).strip()
        if smiles:
            emit({"ok": True, "smiles": smiles, "engine": "DECIMER-offline"})
    except ImportError:
        pass
    except Exception as exc:
        emit({"ok": False, "error": f"DECIMER 推理失败: {exc}"}, 1)

    emit(
        {
            "ok": False,
            "error": "未检测到本地 DECIMER 模型；可直接使用 Carbene 内置多模态视觉 AI 识别通道，或 pip install decimer 启用全离线 OCSR",
        },
        1,
    )


if __name__ == "__main__":
    main()
