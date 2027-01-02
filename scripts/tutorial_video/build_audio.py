#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Build exact 45:00 master audio for the tutorial:
  - decode edge-tts mp3 voices -> 48k stereo PCM
  - place each voice at its shot lead-in; insert exact silence for anim/bumper clips
  - normalize voice level statically (no timing shift)
  - loop BGM, duck it under narration via sidechaincompress, mix and limit
Outputs in <build>/audio: voice_raw.wav, voice_gain.wav, master.wav
"""
from __future__ import annotations
import json, math, os, re, subprocess, sys, wave
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
WORKSPACE = HERE.parents[3]
BUILD = WORKSPACE / ".tutorial-build"
AUDIO = BUILD / "audio"
DEC = AUDIO / "decoded"
FFMPEG = next((p for p in [r"C:\Program Files (x86)\FormatFactory\ffmpeg.exe", r"C:\ffmpeg\bin\ffmpeg.exe"] if os.path.exists(p)), None)
BGM = REPO / "docs" / "promo" / "bgm.mp3"
SR = 48000
CH = 2
FRAME_SAMPLES = SR // 24  # 2000
FRAME_BYTES = FRAME_SAMPLES * CH * 2  # 8000
TARGET_MEAN_DB = -19.0
BGM_VOL = 0.44
BGM_START_SS = "7.2"

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def run_ff(args, cwd=None, check=True):
    p = subprocess.run([FFMPEG, "-y", "-hide_banner"] + args, cwd=str(cwd) if cwd else None,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    err = p.stderr.decode("utf-8", "replace")
    if check and p.returncode != 0:
        raise RuntimeError("ffmpeg failed (" + " ".join(args[:8]) + "): " + err[-1600:])
    return p.returncode, err


def decode_one(rec):
    sid = rec["id"]
    src = BUILD / "voice" / (sid + ".mp3")
    dst = DEC / (sid + ".wav")
    if not src.exists():
        raise RuntimeError("missing voice " + str(src))
    run_ff(["-loglevel", "error", "-i", str(src), "-ar", str(SR), "-ac", str(CH), "-c:a", "pcm_s16le", str(dst)])
    return sid, dst


def main():
    timeline = json.loads((BUILD / "timeline.json").read_text(encoding="utf-8"))
    clips = timeline["clips"]
    shots = {s["id"]: s for s in timeline["shots"]}
    total_frames = timeline["totalFrames"]
    total_samples = total_frames * FRAME_SAMPLES
    AUDIO.mkdir(parents=True, exist_ok=True)
    DEC.mkdir(parents=True, exist_ok=True)

    recs = [c for c in clips if c["kind"] == "shot"]
    print(f"Decoding {len(recs)} voices to 48k stereo PCM...", flush=True)
    with ThreadPoolExecutor(max_workers=5) as ex:
        for sid, dst in ex.map(decode_one, recs):
            pass

    raw_path = AUDIO / "voice_raw.wav"
    print("Placing voices into exact timeline...", flush=True)
    with wave.open(str(raw_path), "wb") as out:
        out.setnchannels(CH); out.setsampwidth(2); out.setframerate(SR)
        written = 0
        for c in clips:
            need = c["frames"] * FRAME_SAMPLES
            if c["kind"] == "shot":
                sh = shots[c["id"]]
                lead = int(round(sh["lead"] * SR))
                with wave.open(str(DEC / (c["id"] + ".wav")), "rb") as v:
                    if v.getframerate() != SR or v.getnchannels() != CH or v.getsampwidth() != 2:
                        raise RuntimeError("bad decoded format for " + c["id"])
                    vframes = v.readframes(v.getnframes())
                vsamples = len(vframes) // (CH * 2)
                room = need - lead
                if vsamples > room:
                    print(f"  WARN {c['id']}: voice {vsamples/SR:.2f}s truncated by {(vsamples-room)/SR:.3f}s at tail", flush=True)
                    vframes = vframes[: room * CH * 2]
                # zeros in chunks
                def zeros(nbytes):
                    chunk = bytes(min(nbytes, 1 << 20))
                    left = nbytes
                    while left > 0:
                        take = min(left, len(chunk))
                        out.writeframesraw(chunk[:take]); left -= take
                zeros(lead * CH * 2)
                out.writeframesraw(vframes)
                used = lead + min(vsamples, room)
                zeros((need - used) * CH * 2)
            else:
                # silent anim/bumper clip
                chunk = bytes(1 << 20); left = need * CH * 2
                while left > 0:
                    take = min(left, len(chunk)); out.writeframesraw(chunk[:take]); left -= take
            written += need
            if c["id"] in ("hero", "bumper1", "c1s1", "c4s1", "c7s3", "c9s4"):
                print(f"  at {written/SR:8.2f}s  after {c['id']}", flush=True)
    if written != total_samples:
        raise RuntimeError(f"sample mismatch {written} vs {total_samples}")

    # measure voice level
    _, err = run_ff(["-i", str(raw_path), "-af", "volumedetect", "-f", "null", "-"], check=False)
    m = re.search(r"mean_volume:\s*(-?[\d.]+) dB", err)
    mx = re.search(r"max_volume:\s*(-?[\d.]+) dB", err)
    mean_db = float(m.group(1)) if m else -22.0
    max_db = float(mx.group(1)) if mx else -1.0
    gain = max(-12.0, min(12.0, TARGET_MEAN_DB - mean_db))
    print(f"voice_raw: mean {mean_db:.1f} dB, max {max_db:.1f} dB -> gain {gain:+.1f} dB", flush=True)

    gain_path = AUDIO / "voice_gain.wav"
    run_ff(["-loglevel", "error", "-i", str(raw_path), "-af", f"volume={gain:.2f}dB", "-ar", str(SR), "-ac", str(CH), "-c:a", "pcm_f32le", str(gain_path)])
    print("voice_gain written as 32-bit float (headroom preserved)", flush=True)

    total_sec = total_frames / 24.0
    master_path = AUDIO / "master.wav"
    if not BGM.exists():
        raise RuntimeError("BGM missing: " + str(BGM))
    fc = (
        f"[0:a]aresample={SR},aformat=sample_rates={SR}:channel_layouts=stereo,atrim=0:{total_sec:.4f},asetpts=N/SR/TB,"
        f"volume={BGM_VOL},afade=t=in:st=0:d=2.5,afade=t=out:st={total_sec-12:.2f}:d=12[bgm];"
        f"[bgm][1:a]sidechaincompress=threshold=0.04:ratio=9:attack=35:release=500:makeup=1[duck];"
        f"[1:a][duck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.98,atrim=0:{total_sec:.4f}[aout]"
    )
    print("Mixing BGM with sidechain ducking...", flush=True)
    rc, err = run_ff([
        "-loglevel", "error", "-stream_loop", "-1", "-ss", BGM_START_SS, "-i", str(BGM), "-i", str(gain_path),
        "-filter_complex", fc, "-map", "[aout]", "-t", f"{total_sec:.4f}", "-ar", str(SR), "-ac", str(CH),
        "-c:a", "pcm_s16le", str(master_path)
    ], check=False)
    if rc != 0:
        print("sidechain mix failed, falling back to plain mix:", err[-800:], flush=True)
        fc2 = (
            f"[0:a]aresample={SR},aformat=sample_rates={SR}:channel_layouts=stereo,atrim=0:{total_sec:.4f},asetpts=N/SR/TB,"
            f"volume={BGM_VOL * 0.5:.3f},afade=t=in:st=0:d=2.5,afade=t=out:st={total_sec-12:.2f}:d=12[bgm];"
            f"[1:a][bgm]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.98,atrim=0:{total_sec:.4f}[aout]"
        )
        run_ff([
            "-loglevel", "error", "-stream_loop", "-1", "-ss", BGM_START_SS, "-i", str(BGM), "-i", str(gain_path),
            "-filter_complex", fc2, "-map", "[aout]", "-t", f"{total_sec:.4f}", "-ar", str(SR), "-ac", str(CH),
            "-c:a", "pcm_s16le", str(master_path)
        ])
    with wave.open(str(master_path), "rb") as w:
        dur = w.getnframes() / w.getframerate()
        print(f"MASTER: {dur:.3f}s  channels={w.getnchannels()} rate={w.getframerate()} samples={w.getnframes()}", flush=True)
        if abs(dur - total_sec) > 0.05:
            raise RuntimeError(f"master duration mismatch {dur} vs {total_sec}")
    _, err = run_ff(["-i", str(master_path), "-af", "volumedetect", "-f", "null", "-"], check=False)
    m = re.search(r"mean_volume:\s*(-?[\d.]+) dB", err); mx = re.search(r"max_volume:\s*(-?[\d.]+) dB", err)
    print(f"master level: mean {m.group(1) if m else '?'} dB, max {mx.group(1) if mx else '?'} dB", flush=True)


if __name__ == "__main__":
    main()
