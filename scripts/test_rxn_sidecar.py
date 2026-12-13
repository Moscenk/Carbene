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
    assert "ok" in data and "missing" in data, f"Unexpected check-deps output: {data}"
    print(f"PASS  rxn_sidecar --check-deps :: ok={data['ok']} missing={data['missing']}")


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
        preds = out["predictions"]
        assert len(preds) == 2, f"Expected deduplicated 2 predictions, got {preds}"
        assert preds[0]["smiles"] == "CC(=O)Nc1ccccc1"
        assert 0.85 < preds[0]["score"] < 0.87, f"Bad score: {preds[0]['score']}"
        print(f"PASS  rxn_sidecar --predict offline E2E :: {preds}")


if __name__ == "__main__":
    test_check_deps()
    test_predict_subprocess_with_stub()
