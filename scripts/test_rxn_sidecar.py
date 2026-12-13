#!/usr/bin/env python3
"""End-to-end subprocess test for scripts/rxn_sidecar.py."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SIDECAR = ROOT / "scripts" / "rxn_sidecar.py"


def test_check_deps() -> None:
    proc = subprocess.run(
        [sys.executable, str(SIDECAR), "--check-deps"],
        capture_output=True,
        text=True,
    )
    data = json.loads(proc.stdout.strip())
    assert "ok" in data and "missing" in data and "onnxReady" in data, f"Unexpected check-deps output: {data}"
    print(f"PASS  rxn_sidecar --check-deps :: ok={data['ok']} onnxReady={data['onnxReady']} missing={data['missing']}")


def test_predict_subprocess_with_stub() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        stub_dir = tmp_path / "stubs"
        stub_dir.mkdir()
        model_dir = tmp_path / "model"
        model_dir.mkdir()
        (model_dir / "config.json").write_text('{"model_type": "t5"}', encoding="utf-8")

        # Stub torch & transformers to verify prompt, offline env vars, beam decode, and score math
        (stub_dir / "torch.py").write_text(
            """
class _Backends:
    class mps:
        @staticmethod
        def is_available():
            return False

backends = _Backends()

def is_available():
    return False

class cuda:
    @staticmethod
    def is_available():
        return False

class inference_mode:
    def __enter__(self):
        return self
    def __exit__(self, *args):
        return False
""",
            encoding="utf-8",
        )
        (stub_dir / "transformers.py").write_text(
            """
import os

class _Tensor:
    def to(self, device):
        return self

class _Scores:
    def tolist(self):
        return [-0.15, -1.2, -1.2]

class _GenOut:
    sequences = [[1], [2], [3]]
    sequences_scores = _Scores()

class AutoTokenizer:
    @classmethod
    def from_pretrained(cls, path, local_files_only=False):
        assert local_files_only is True, "Must enforce local_files_only=True"
        assert os.environ.get("HF_HUB_OFFLINE") == "1"
        assert os.environ.get("TRANSFORMERS_OFFLINE") == "1"
        return cls()

    def __call__(self, prompt, return_tensors="pt", truncation=True, max_length=256):
        assert prompt == "REACTANT:CC(=O)ClREAGENT:Nc1ccccc1", f"Bad prompt: {prompt}"
        return {"input_ids": _Tensor()}

    def batch_decode(self, seqs, skip_special_tokens=True):
        return ["CC(=O)Nc1ccccc1", "O=C(O)C", "O=C(O)C"]

class AutoModelForSeq2SeqLM:
    @classmethod
    def from_pretrained(cls, path, local_files_only=False):
        assert local_files_only is True
        return cls()

    def to(self, device):
        return self

    def eval(self):
        return self

    def generate(self, **kwargs):
        return _GenOut()
""",
            encoding="utf-8",
        )

        env = os.environ.copy()
        env["PYTHONPATH"] = str(stub_dir) + os.pathsep + env.get("PYTHONPATH", "")
        proc = subprocess.run(
            [
                sys.executable,
                str(SIDECAR),
                "--predict",
                "--model-dir",
                str(model_dir),
                "--reactant",
                "CC(=O)Cl",
                "--reagent",
                "Nc1ccccc1",
                "--top-k",
                "3",
            ],
            env=env,
            capture_output=True,
            text=True,
        )
        assert proc.returncode == 0, f"rxn_sidecar --predict failed: {proc.stderr}"
        out = json.loads(proc.stdout.strip())
        assert out.get("backend") == "torch", f"Expected torch fallback backend, got {out}"
        preds = out["predictions"]
        assert len(preds) == 2, f"Expected deduplicated 2 predictions, got {preds}"
        assert preds[0]["smiles"] == "CC(=O)Nc1ccccc1"
        assert 0.85 < preds[0]["score"] < 0.87, f"Bad score: {preds[0]['score']}"
        print(f"PASS  rxn_sidecar --predict offline E2E (torch) :: {preds}")

        # Now add ONNX stub + quantized weight file and verify auto-routing to ONNX INT8 path
        (model_dir / "encoder_model_quantized.onnx").write_bytes(b"stub-onnx")
        (stub_dir / "onnxruntime.py").write_text("__version__ = '1.18.0'\n", encoding="utf-8")
        opt_pkg = stub_dir / "optimum"
        opt_pkg.mkdir()
        (opt_pkg / "__init__.py").write_text("", encoding="utf-8")
        (opt_pkg / "onnxruntime.py").write_text(
            """
class _Scores:
    def tolist(self):
        return [-0.10]

class _GenOut:
    sequences = [[1]]
    sequences_scores = _Scores()

class ORTModelForSeq2SeqLM:
    @classmethod
    def from_pretrained(cls, path, local_files_only=False):
        assert local_files_only is True
        return cls()

    def generate(self, **kwargs):
        return _GenOut()
""",
            encoding="utf-8",
        )
        proc_onnx = subprocess.run(
            [
                sys.executable,
                str(SIDECAR),
                "--predict",
                "--model-dir",
                str(model_dir),
                "--reactant",
                "CC(=O)Cl",
                "--reagent",
                "Nc1ccccc1",
                "--top-k",
                "3",
                "--backend",
                "auto",
            ],
            env=env,
            capture_output=True,
            text=True,
        )
        assert proc_onnx.returncode == 0, f"rxn_sidecar ONNX --predict failed: {proc_onnx.stderr}"
        out_onnx = json.loads(proc_onnx.stdout.strip())
        assert out_onnx.get("backend") == "onnx", f"Expected onnx auto backend, got {out_onnx}"
        print(f"PASS  rxn_sidecar --predict offline E2E (onnx INT8) :: {out_onnx['predictions']}")


if __name__ == "__main__":
    test_check_deps()
    test_predict_subprocess_with_stub()
