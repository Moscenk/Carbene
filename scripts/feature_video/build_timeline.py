#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Reusable timeline, TTS narration & subtitle builder for Carbene feature guide videos.

Reads:
  project.json + content/*.json
Writes (into <buildDir>):
  voice/<shot_id>.mp3 & voice_meta/<shot_id>.json  (SHA-1 cached)
  timeline.json
  subs/<shot_id>.ass
  subtitles.srt

Usage:
  python scripts/feature_video/build_timeline.py [--config project.json] [--force-tts] [--no-tts]
"""
from __future__ import annotations
import argparse
import asyncio
import hashlib
import json
import math
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass


def load_project(cfg_path: Path) -> dict:
    return json.loads(cfg_path.read_text(encoding="utf-8"))


def ensure_edge_tts(proj: dict):
    pylibs = proj.get("paths", {}).get("pythonLibs")
    if pylibs and Path(pylibs).is_dir() and str(pylibs) not in sys.path:
        sys.path.insert(0, str(pylibs))
    import edge_tts  # noqa: F401
    return edge_tts


def check_forbidden(proj: dict, chapters: list[dict]):
    terms = proj.get("forbiddenTerms", [])
    if not terms:
        return
    hits = []
    for ch in chapters:
        blob = json.dumps(ch, ensure_ascii=False)
        for t in terms:
            if t in blob:
                hits.append((ch.get("chapter"), t))
    if hits:
        raise RuntimeError(f"Forbidden style terms found in chapter content: {hits}")


def tts_normalize(s: str) -> str:
    """Convert scientific notation & abbreviations into natural Mandarin narration."""
    reps = [
        ("Kekulé", "凯库勒"), ("Newell", "纽厄尔"), ("Tarjan", "塔扬"),
        ("Bateman", "贝特曼"), ("Clar", "克拉尔"), ("Klopman-Salem", "克洛普曼-塞勒姆"),
        ("Segrè", "塞格雷"), ("Lipinski", "利平斯基"), ("Wiberg", "维伯格"),
        ("Mulliken", "马利肯"), ("Löwdin", "勒夫丁"), ("Pauling", "鲍林"),
        ("Pourbaix", "普尔贝"), ("Bravais", "布拉维"), ("Scherrer", "谢乐"),
        ("Markownikoff", "马氏"), ("Markovnikov", "马氏"),
        ("¹⁹²Ir", "铱-192"), ("¹⁹²Pt", "铂-192"), ("²²⁶Ra", "镭-226"),
        ("⁶⁰Co", "钴-60"), ("¹³⁷Cs", "铯-137"), ("⁹⁹ᵐTc", "锝-99m"),
        ("²³⁸U", "铀-238"), ("²³⁵U", "铀-235"), ("¹⁴C", "碳-14"),
        ("ν̄ₑ", "反电子中微子"), ("νₑ", "电子中微子"), ("e⁻", "电子"), ("e⁺", "正电子"),
        ("ΔG‡", "活化自由能垒"), ("ΔrG", "反应吉布斯自由能变"), ("ΔG", "自由能变"),
        ("ΔH", "焓变"), ("ΔS", "熵变"), ("ΔpKa", "pKa 差值"), ("pKa", "P K a"),
        ("Ksp", "溶度积 K s p"), ("E°", "标准电极电势"),
        ("Πₘⁿ", "大派键"), ("Π₆⁶", "派六六"), ("Π₁₀¹⁰", "派十十"),
        ("π", "派"), ("Π", "派"), ("σ", "西格玛"), ("δ", "德尔塔"), ("γ", "伽马"),
        ("α", "阿尔法"), ("β⁻", "贝塔负"), ("β⁺", "贝塔正"), ("β", "贝塔"),
        ("C₆H₅Br", "溴苯"), ("H₂O(l)", "液态水"), ("H₂O", "水"),
        ("HNO₃", "硝酸"), ("H₂SO₄", "硫酸"), ("NaOH", "氢氧化钠"),
        ("Fe(OH)₂", "氢氧化亚铁"), ("Na₂SiO₃", "硅酸钠"), ("HF", "氟化氢"),
        ("DMSO", "二甲基亚砜"), ("CCBr", "溴乙烷"), ("NaH", "氢化钠"),
        ("R/S", "R S"), ("E/Z", "E Z"), ("P/M", "P M"),
        ("GHS", "G H S"), ("CDXML", "C D X M L"), ("CIP", "C I P"),
        ("SVG", "S V G"), ("PNG", "P N G"), ("SDF", "S D F"), ("MOL", "M O L"),
        ("ELN", "电子实验记录本"), ("OCSR", "图像化学识图"), ("ADCR", "A D C R"),
        ("FMO", "前线轨道"), ("HOMO", "最高占据轨道"), ("LUMO", "最低未占轨道"),
        ("SCC-EHT", "自洽延展休克尔"), ("GFN2-xTB", "xTB 半经验方法"),
        ("GEM", "吉布斯自由能最小化"), ("ODE", "常微分方程"), ("XRD", "X 射线衍射"),
        ("NMR", "核磁共振"), ("IR", "红外光谱"), ("HRMS", "高分辨质谱"),
        ("ESP", "静电势"), ("VSEPR", "价层电子对互斥"), ("ONNX", "O N N X"),
        ("WASM", "WebAssembly"), ("IUPAC", "国际纯粹与应用化学联合会"),
        ("GR-2.3", "GR 2.3"), ("API", "A P I"), ("CLI", "命令行"),
        ("BENCH_PDF", "教材反应基准"), ("BENCH_V140", "v1.4.0 基准"), ("BENCH_V150", "v1.5.0 基准"),
        ("ECE", "期望校准误差"), ("FPR", "假阳性率"), ("OOD", "分布外"),
        ("↔", "到"), ("→", "生成"), ("≈", "约"), ("≤", "小于等于"), ("≥", "大于等于"),
        ("⁺", "正"), ("⁻", "负"),
        ("₀", "0"), ("₁", "1"), ("₂", "2"), ("₃", "3"), ("₄", "4"),
        ("₅", "5"), ("₆", "6"), ("₇", "7"), ("₈", "8"), ("₉", "9"),
        ("¹", "1"), ("²", "2"), ("³", "3"), ("⁴", "4"), ("⁵", "5"),
        ("⁶", "6"), ("⁷", "7"), ("⁸", "8"), ("⁹", "9"), ("⁰", "0"),
    ]
    for a, b in reps:
        s = s.replace(a, b)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def load_chapters(proj: dict) -> list[dict]:
    content_dir = HERE / "content"
    order = proj.get("chapters") or []
    if order:
        chapters = [json.loads((content_dir / name).read_text(encoding="utf-8")) for name in order]
    else:
        chapters = [json.loads(fp.read_text(encoding="utf-8")) for fp in sorted(content_dir.glob("*.json"))]
    chapters.sort(key=lambda c: c["chapter"])
    return chapters


def cache_key(voice: str, rate: str, pitch: str, volume: str, vt: str) -> str:
    return hashlib.sha1(f"{voice}|{rate}|{pitch}|{volume}|{vt}".encode("utf-8")).hexdigest()


async def synth_one(edge_tts, shot: dict, voice_cfg: dict, rate: str, voice_dir: Path, meta_dir: Path, sem: asyncio.Semaphore, force: bool):
    sid = shot["id"]
    vt = tts_normalize(shot.get("voice") or shot["narration"])
    voice = voice_cfg["name"]
    pitch = voice_cfg.get("pitch", "+0Hz")
    volume = voice_cfg.get("volume", "+0%")
    key = cache_key(voice, rate, pitch, volume, vt)
    mp3_path = voice_dir / f"{sid}.mp3"
    meta_path = meta_dir / f"{sid}.json"
    if not force and mp3_path.exists() and meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if meta.get("key") == key and mp3_path.stat().st_size > 1000:
                return meta
        except Exception:
            pass
    async with sem:
        last_exc = None
        for attempt in range(1, 6):
            try:
                comm = edge_tts.Communicate(vt, voice, rate=rate, pitch=pitch, volume=volume, boundary="WordBoundary")
                boundaries = []
                audio = bytearray()
                async for chunk in comm.stream():
                    if chunk["type"] == "audio":
                        audio.extend(chunk["data"])
                    elif chunk["type"] == "WordBoundary":
                        boundaries.append({
                            "offset": chunk["offset"] / 1e7,
                            "duration": chunk["duration"] / 1e7,
                            "text": chunk["text"],
                        })
                if len(audio) < 1000:
                    raise RuntimeError("edge-tts returned too few bytes")
                mp3_path.write_bytes(bytes(audio))
                dur = len(audio) / 6000.0  # 48 kbps CBR MP3
                speech_end = max((b["offset"] + b["duration"] for b in boundaries), default=dur)
                meta = {
                    "id": sid, "voice": voice, "rate": rate, "voiceText": vt, "key": key,
                    "audioDur": round(dur, 4), "speechEnd": round(min(speech_end, dur), 4),
                    "boundaries": boundaries, "bytes": len(audio),
                }
                meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
                print(f"  [tts] {sid:<14} {dur:6.2f}s  {len(vt):3d} chars  rate={rate}", flush=True)
                return meta
            except Exception as exc:
                last_exc = exc
                print(f"  [tts retry {attempt}/5] {sid}: {exc}", flush=True)
                await asyncio.sleep(1.8 * attempt)
        raise RuntimeError(f"TTS failed for {sid}: {last_exc}")


async def synth_all(edge_tts, proj: dict, chapters: list[dict], voice_dir: Path, meta_dir: Path, force: bool, override_rate: str | None):
    voice_dir.mkdir(parents=True, exist_ok=True)
    meta_dir.mkdir(parents=True, exist_ok=True)
    voice_cfg = proj["voice"]
    default_rate = voice_cfg.get("defaultRate", "+6%")
    sem = asyncio.Semaphore(4)
    tasks = []
    for ch in chapters:
        rate = override_rate or ch.get("rate") or default_rate
        for shot in ch["shots"]:
            tasks.append(synth_one(edge_tts, shot, voice_cfg, rate, voice_dir, meta_dir, sem, force))
    metas = await asyncio.gather(*tasks)
    return {m["id"]: m for m in metas}


def split_clauses(text: str, max_chars: int = 24) -> list[str]:
    """Split Chinese/English display narration into clean readable subtitle lines."""
    parts = re.split(r"(?<=[。！？；：])", text.strip())
    lines = []
    for p in parts:
        p = p.strip()
        if not p:
            continue
        if len(p) <= max_chars:
            lines.append(p)
            continue
        subparts = re.split(r"(?<=[，、])", p)
        buf = ""
        for sp in subparts:
            sp = sp.strip()
            if not sp:
                continue
            if not buf:
                buf = sp
            elif len(buf) + len(sp) <= max_chars:
                buf += sp
            else:
                lines.append(buf)
                buf = sp
        if buf:
            lines.append(buf)
    # Hard split any oversized single clause
    final = []
    for ln in lines:
        while len(ln) > max_chars + 6:
            final.append(ln[:max_chars].strip())
            ln = ln[max_chars:].strip()
        if ln:
            final.append(ln)
    return final


def ass_time(sec: float) -> str:
    sec = max(0.0, sec)
    cs = int(round(sec * 100))
    h, rem = divmod(cs, 360000)
    m, rem = divmod(rem, 6000)
    s, c = divmod(rem, 100)
    return f"{h}:{m:02d}:{s:02d}.{c:02d}"


def srt_time(sec: float) -> str:
    sec = max(0.0, sec)
    ms = int(round(sec * 1000))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, mi = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{mi:03d}"


def build_subtitle_events(text: str, lead: float, speech_dur: float) -> list[tuple[float, float, str]]:
    clauses = split_clauses(text, max_chars=24)
    if not clauses:
        return []
    weights = [max(4, len(c)) for c in clauses]
    total_w = sum(weights)
    events = []
    cur = lead
    for idx, (c, w) in enumerate(zip(clauses, weights)):
        dur = speech_dur * (w / total_w)
        st = cur
        et = lead + speech_dur if idx == len(clauses) - 1 else cur + dur
        c_clean = c.rstrip("，、。；：")
        if not c_clean:
            c_clean = c
        events.append((st, max(st + 0.35, et), c_clean))
        cur = et
    return events


def write_ass(path: Path, events: list[tuple[float, float, str]], width: int, height: int):
    header = f"""[Script Info]
Title: Carbene Feature Guide Subtitles
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Sarasa UI SC SemiBold,34,&H00FFFFFF,&H00FFFFFF,&H0018191C,&H9914161A,0,0,0,0,100,100,0.5,0,3,6,0,2,110,110,44,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    rows = []
    for st, et, txt in events:
        esc = txt.replace("{", "(").replace("}", ")")
        rows.append(f"Dialogue: 0,{ass_time(st)},{ass_time(et)},Default,,0,0,0,,{esc}")
    path.write_text(header + "\n".join(rows) + "\n", encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=str(HERE / "project.json"))
    ap.add_argument("--force-tts", action="store_true")
    ap.add_argument("--no-tts", action="store_true")
    ap.add_argument("--rate", default=None)
    args = ap.parse_args()

    proj = load_project(Path(args.config))
    chapters = load_chapters(proj)
    check_forbidden(proj, chapters)

    build_dir = Path(proj["paths"]["buildDir"])
    voice_dir = build_dir / "voice"
    meta_dir = build_dir / "voice_meta"
    subs_dir = build_dir / "subs"
    subs_dir.mkdir(parents=True, exist_ok=True)

    fps = int(proj["fps"])
    width = int(proj["width"])
    height = int(proj["height"])
    voice_cfg = proj["voice"]
    lead_sec = float(voice_cfg.get("leadSec", 0.45))
    tail_sec = float(voice_cfg.get("tailSec", 0.75))
    min_shot_sec = float(voice_cfg.get("minShotSec", 18.0))

    if args.no_tts:
        metas = {}
        for ch in chapters:
            for sh in ch["shots"]:
                sid = sh["id"]
                mp = meta_dir / f"{sid}.json"
                if mp.exists():
                    metas[sid] = json.loads(mp.read_text(encoding="utf-8"))
                else:
                    est = max(min_shot_sec - 2.0, len(sh["narration"]) / 4.4)
                    metas[sid] = {"id": sid, "audioDur": est, "speechEnd": est, "bytes": 0}
    else:
        edge_tts = ensure_edge_tts(proj)
        print(f"Synthesizing narration with {voice_cfg['name']} ({sum(len(c['shots']) for c in chapters)} shots)...", flush=True)
        metas = asyncio.run(synth_all(edge_tts, proj, chapters, voice_dir, meta_dir, args.force_tts, args.rate))

    clips = []
    shot_records = []
    chapter_starts = []
    srt_entries = []
    srt_idx = 1
    cursor_frames = 0

    def push_clip(rec: dict):
        nonlocal cursor_frames
        rec["startFrame"] = cursor_frames
        rec["startSec"] = round(cursor_frames / fps, 4)
        cursor_frames += rec["frames"]
        rec["endFrame"] = cursor_frames
        rec["endSec"] = round(cursor_frames / fps, 4)
        clips.append(rec)

    opening = proj["opening"]
    hero_frames = int(round(opening["heroSec"] * fps))
    montage_frames = int(round(opening["montageSec"] * fps))
    bumper_frames = int(round(opening["bumperSec"] * fps))

    # Hero opening
    push_clip({"id": "hero", "kind": "anim", "animKind": "hero", "frames": hero_frames, "chapter": 0, "title": "Opening Hero"})
    # Montage preview
    push_clip({"id": "montage", "kind": "anim", "animKind": "montage", "frames": montage_frames, "chapter": 0, "title": "Feature Highlights Montage"})

    for ch in chapters:
        ch_num = ch["chapter"]
        chapter_starts.append({
            "chapter": ch_num,
            "no": ch.get("bumper", {}).get("no", f"{ch_num:02d}"),
            "title": ch["title"],
            "en": ch.get("bumper", {}).get("en", ""),
            "startSec": round(cursor_frames / fps, 2),
            "startFrame": cursor_frames,
        })
        if ch.get("bumper"):
            push_clip({
                "id": f"bumper{ch_num}",
                "kind": "anim",
                "animKind": "bumper",
                "frames": bumper_frames,
                "chapter": ch_num,
                "title": ch["title"],
                "bumper": ch["bumper"],
            })
        for sh in ch["shots"]:
            sid = sh["id"]
            m = metas[sid]
            audio_dur = float(m["audioDur"])
            speech_end = float(m.get("speechEnd") or audio_dur)
            shot_sec = max(min_shot_sec, lead_sec + audio_dur + tail_sec)
            # Round up to full frame
            frames = int(math.ceil(shot_sec * fps))
            exact_sec = frames / fps

            local_events = build_subtitle_events(sh["narration"], lead_sec, speech_end)
            ass_path = subs_dir / f"{sid}.ass"
            write_ass(ass_path, local_events, width, height)

            abs_offset = cursor_frames / fps
            for st, et, txt in local_events:
                srt_entries.append(f"{srt_idx}\n{srt_time(abs_offset + st)} --> {srt_time(abs_offset + et)}\n{txt}\n")
                srt_idx += 1

            srec = {
                **sh,
                "chapter": ch_num,
                "chapterTitle": ch["title"],
                "lead": lead_sec,
                "tail": round(exact_sec - lead_sec - audio_dur, 4),
                "audioDur": round(audio_dur, 4),
                "speechEnd": round(speech_end, 4),
                "durationSec": round(exact_sec, 4),
                "frames": frames,
                "assFile": str(ass_path),
                "startFrame": cursor_frames,
                "startSec": round(abs_offset, 4),
            }
            shot_records.append(srec)
            push_clip({
                "id": sid,
                "kind": "shot",
                "mode": sh["mode"],
                "frames": frames,
                "chapter": ch_num,
                "title": sh["title"],
            })

    total_sec = cursor_frames / fps
    bounds = proj.get("durationBoundsSec", {})
    min_s = float(bounds.get("min", 1800))
    max_s = float(bounds.get("max", 3599))

    timeline = {
        "version": proj["version"],
        "fps": fps,
        "width": width,
        "height": height,
        "totalFrames": cursor_frames,
        "totalSec": round(total_sec, 4),
        "shotCount": len(shot_records),
        "liveShotCount": sum(1 for s in shot_records if s["mode"] == "live"),
        "plateShotCount": sum(1 for s in shot_records if s["mode"] == "plate"),
        "chapters": chapter_starts,
        "clips": clips,
        "shots": shot_records,
    }
    tl_path = build_dir / "timeline.json"
    tl_path.write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")
    srt_path = build_dir / "subtitles.srt"
    srt_path.write_text("\n".join(srt_entries), encoding="utf-8")

    mm, ss = divmod(int(round(total_sec)), 60)
    print(f"\nTimeline written: {tl_path}", flush=True)
    print(f"  Shots: {len(shot_records)} ({timeline['liveShotCount']} live + {timeline['plateShotCount']} plate)", flush=True)
    print(f"  Total: {mm:02d}:{ss:02d} ({total_sec:.1f}s, {cursor_frames} frames @ {fps} fps)", flush=True)
    for cs in chapter_starts:
        cm, csec = divmod(int(round(cs["startSec"])), 60)
        print(f"    [{cs['no']}] {cm:02d}:{csec:02d}  {cs['title']}", flush=True)
    if not args.no_tts and (total_sec < min_s or total_sec >= max_s):
        print(f"  WARNING: duration {total_sec:.1f}s outside bounds [{min_s}, {max_s})!", file=sys.stderr, flush=True)
        sys.exit(2)


if __name__ == "__main__":
    main()
