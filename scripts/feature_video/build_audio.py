#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Build exact sample-accurate master audio track for Carbene feature guide videos:
  - Decodes edge-tts MP3 voices -> 48kHz stereo PCM
  - Places each voice at its shot lead-in; exact silence for anim/bumpers
  - Normalizes narration statically (no drift)
  - Loops BGM, ducks cleanly under narration via sidechaincompress, limits output
Writes: <buildDir>/audio/master.wav
"""
from __future__ import annotations
import argparse
import json
import os
import re
import subprocess
import sys
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
SR = 48000
CH = 2

FFMPEG = next((p for p in [
    os.environ.get("FFMPEG_PATH"),
    r"C:\Program Files (x86)\FormatFactory\ffmpeg.exe",
    r"C:\ffmpeg\bin\ffmpeg.exe",
] if p and os.path.exists(p)), None)

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def run_ff(args, check=True):
    p = subprocess.run([FFMPEG, "-y", "-hide_banner"] + args, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    err = p.stderr.decode("utf-8", "replace")
    if check and p.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {err[-1200:]}")
    return p.returncode, err


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=str(HERE / "project.json"))
    args = ap.parse_args()
    if not FFMPEG:
        raise RuntimeError("ffmpeg not found")

    proj = json.loads(Path(args.config).read_text(encoding="utf-8"))
    fps = int(proj["fps"])
    frame_samples = SR // fps
    build = Path(proj["paths"]["buildDir"])
    audio_dir = build / "audio"
    dec_dir = audio_dir / "decoded"
    audio_dir.mkdir(parents=True, exist_ok=True)
    dec_dir.mkdir(parents=True, exist_ok=True)

    tl = json.loads((build / "timeline.json").read_text(encoding="utf-8"))
    clips = tl["clips"]
    shots = {s["id"]: s for s in tl["shots"]}
    total_frames = int(tl["totalFrames"])
    total_samples = total_frames * frame_samples

    shot_clips = [c for c in clips if c["kind"] == "shot"]
    print(f"Decoding {len(shot_clips)} voice tracks to 48 kHz stereo PCM...", flush=True)

    def dec_one(c):
        sid = c["id"]
        src = build / "voice" / f"{sid}.mp3"
        dst = dec_dir / f"{sid}.wav"
        run_ff(["-loglevel", "error", "-i", str(src), "-ar", str(SR), "-ac", str(CH), "-c:a", "pcm_s16le", str(dst)])
        return sid

    with ThreadPoolExecutor(max_workers=4) as ex:
        list(ex.map(dec_one, shot_clips))

    raw_wav = audio_dir / "voice_raw.wav"
    print("Assembling sample-accurate narration timeline...", flush=True)
    with wave.open(str(raw_wav), "wb") as out:
        out.setnchannels(CH)
        out.setsampwidth(2)
        out.setframerate(SR)
        written = 0

        def write_zeros(n_bytes: int):
            blk = bytes(min(n_bytes, 1 << 20))
            left = n_bytes
            while left > 0:
                take = min(left, len(blk))
                out.writeframesraw(blk[:take])
                left -= take

        for c in clips:
            need = int(c["frames"]) * frame_samples
            if c["kind"] == "shot":
                sh = shots[c["id"]]
                lead = int(round(float(sh["lead"]) * SR))
                with wave.open(str(dec_dir / f"{c['id']}.wav"), "rb") as vf:
                    vbytes = vf.readframes(vf.getnframes())
                vsamples = len(vbytes) // (CH * 2)
                room = need - lead
                if vsamples > room:
                    print(f"  WARN {c['id']}: truncated {(vsamples - room) / SR:.3f}s", flush=True)
                    vbytes = vbytes[:room * CH * 2]
                    vsamples = room
                write_zeros(lead * CH * 2)
                out.writeframesraw(vbytes)
                write_zeros((need - lead - vsamples) * CH * 2)
            else:
                write_zeros(need * CH * 2)
            written += need
    if written != total_samples:
        raise RuntimeError(f"sample mismatch {written} != {total_samples}")

    # Measure voice RMS
    _, err = run_ff(["-i", str(raw_wav), "-af", "volumedetect", "-f", "null", "-"], check=False)
    m = re.search(r"mean_volume:\s*(-?[\d.]+) dB", err)
    mean_db = float(m.group(1)) if m else -22.0
    target_db = float(proj.get("audio", {}).get("targetVoiceMeanDb", -19.0))
    gain = max(-10.0, min(10.0, target_db - mean_db))
    print(f"voice_raw mean={mean_db:.1f} dB -> applying static gain {gain:+.1f} dB", flush=True)

    voice_gain = audio_dir / "voice_gain.wav"
    run_ff([
        "-loglevel", "error", "-i", str(raw_wav),
        "-af", f"volume={gain:.2f}dB,alimiter=limit=0.92:level=disabled",
        "-c:a", "pcm_s16le", str(voice_gain),
    ])

    bgm_path = REPO / proj["audio"]["bgm"]
    bgm_ss = str(proj["audio"].get("bgmStartSec", 7.2))
    bgm_vol = float(proj["audio"].get("bgmVolume", 0.36))
    dur_sec = total_frames / fps
    master_wav = audio_dir / "master.wav"
    print(f"Mixing looped BGM ({bgm_path.name}, vol={bgm_vol}) with sidechain ducking...", flush=True)

    fc = (
        f"[0:a]asplit=2[vo_sc][vo_mix];"
        f"[1:a]atrim=start={bgm_ss},asetpts=PTS-STARTPTS,"
        f"aloop=loop=-1:size=2000000000,atrim=0:{dur_sec:.4f},asetpts=PTS-STARTPTS,"
        f"volume={bgm_vol:.3f},"
        f"afade=t=in:st=0:d=2.2,afade=t=out:st={max(0, dur_sec - 4.0):.4f}:d=4.0[bgm];"
        f"[bgm][vo_sc]sidechaincompress=threshold=0.03:ratio=5:attack=40:release=450[bgm_duck];"
        f"[vo_mix][bgm_duck]amix=inputs=2:duration=first:normalize=0,"
        f"alimiter=limit=0.95:level=disabled[out]"
    )
    run_ff([
        "-loglevel", "error",
        "-i", str(voice_gain),
        "-i", str(bgm_path),
        "-filter_complex", fc,
        "-map", "[out]",
        "-ar", str(SR), "-ac", str(CH), "-c:a", "pcm_s16le",
        str(master_wav),
    ])
    mb = master_wav.stat().st_size / 1048576
    print(f"Master audio ready: {master_wav} ({mb:.1f} MB, {dur_sec:.1f}s)", flush=True)


if __name__ == "__main__":
    main()
