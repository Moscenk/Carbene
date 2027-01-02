#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Build the 45-minute Carbene 1.0.0 tutorial timeline:
  content/*.json -> edge-tts voice + word boundaries -> exact chapter timings -> ASS/SRT subtitles.

Usage:
  python build_timeline.py [--build-dir DIR] [--force-tts] [--no-tts]
"""
from __future__ import annotations
import argparse, asyncio, hashlib, json, math, os, re, sys, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
WORKSPACE = HERE.parents[3]
DEFAULT_BUILD = WORKSPACE / ".tutorial-build"
CONTENT_DIR = HERE / "content"
FPS = 24
VOICE = "zh-CN-YunxiNeural"
PITCH = "+0Hz"
VOLUME = "+0%"
DEFAULT_RATE = "+0%"
LEAD_SEC = 0.35
TAIL_SEC = 0.55
MIN_PAUSE = 0.90

# Allow edge-tts installed in a local directory (workspace .tmp-build/pylibs)
LOCAL_LIBS = WORKSPACE / ".tmp-build" / "pylibs"
if LOCAL_LIBS.is_dir() and str(LOCAL_LIBS) not in sys.path:
    sys.path.insert(0, str(LOCAL_LIBS))
try:
    import edge_tts
except Exception as exc:  # pragma: no cover
    print("ERROR: edge-tts is not installed. Run: pip install edge-tts", file=sys.stderr)
    raise

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass


def tts_text(s: str) -> str:
    """Convert display text into clean Mandarin narration text."""
    reps = [
        ("Kekulé", "凯库勒"), ("Kekulé", "凯库勒"), ("Newell", "纽厄尔"), ("Tarjan", "塔扬"),
        ("Bateman", "贝特曼"), ("Chichibabin", "齐齐巴宾"), ("Clar", "克拉尔"),
        ("¹⁹²Ir", "铱-192"), ("⁶⁰Co", "钴-60"), ("¹³⁷Cs", "铯-137"), ("⁹⁹ᵐTc", "锝-99m"),
        ("⁹⁹Tc", "锝-99"), ("²³⁸U", "铀-238"), ("²³²Th", "钍-232"), ("²²⁶Ra", "镭-226"),
        ("⁹⁰Sr", "锶-90"), ("¹⁴C", "碳-14"), ("¹⁸F", "氟-18"), ("⁹⁹Mo", "钼-99"),
        ("¹³¹I", "碘-131"), ("²³⁵U", "铀-235"), ("C₆₀", "碳六十"), ("C60", "碳六十"),
        ("ν̄ₑ", "反电子中微子"), ("e⁻", "电子"), ("ΔG‡", "活化能垒"), ("ΔG", "自由能变"),
        ("R/S", "R S"), ("E/Z", "E Z"), ("P/M", "P M"), ("r/s", "r s"), ("A/Z", "A Z"),
        ("GHS", "G H S"), ("CDXML", "C D X M L"), ("CIP", "C I P"), ("SVG", "S V G"),
        ("PNG", "P N G"), ("SDF", "S D F"), ("MOL", "M O L"),
        ("π", "派"), ("Π", "派"), ("Σ", "总和"),
        ("¹", "1"), ("²", "2"), ("³", "3"), ("⁺", "正"), ("⁻", "负"),
        ("₀", "0"), ("₁", "1"), ("₂", "2"), ("₃", "3"), ("₄", "4"), ("₅", "5"), ("₆", "6"),
        ("₇", "7"), ("₈", "8"), ("₉", "9"),
    ]
    for a, b in reps:
        s = s.replace(a, b)
    return s


def load_content():
    chapters = []
    for fp in sorted(CONTENT_DIR.glob("*.json")):
        chapters.append(json.loads(fp.read_text(encoding="utf-8")))
    chapters.sort(key=lambda c: c["chapter"])
    return chapters


def voice_rate(ch: dict, override: str | None) -> str:
    if override:
        return override
    return ch.get("rate") or DEFAULT_RATE


def shot_voice_text(shot: dict) -> str:
    return tts_text(shot.get("voice") or shot["text"])


def cache_key(voice_text: str, rate: str) -> str:
    return hashlib.sha1(f"{VOICE}|{rate}|{PITCH}|{VOLUME}|{voice_text}".encode("utf-8")).hexdigest()


async def synth_one(shot: dict, rate: str, voice_dir: Path, meta_dir: Path, sem: asyncio.Semaphore, force: bool):
    sid = shot["id"]
    vt = shot_voice_text(shot)
    key = cache_key(vt, rate)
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
                comm = edge_tts.Communicate(vt, VOICE, rate=rate, pitch=PITCH, volume=VOLUME, boundary="WordBoundary")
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
                dur = len(audio) / 6000.0  # 48 kbps CBR -> 6000 bytes/sec
                speech_end = max((b["offset"] + b["duration"] for b in boundaries), default=dur)
                meta = {
                    "id": sid, "voice": VOICE, "rate": rate, "voiceText": vt, "key": key,
                    "audioDur": round(dur, 4), "speechEnd": round(min(speech_end, dur), 4),
                    "boundaries": boundaries, "bytes": len(audio),
                }
                meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
                print(f"  [tts] {sid}  {dur:6.2f}s  {len(vt)} chars  rate={rate}", flush=True)
                return meta
            except Exception as exc:
                last_exc = exc
                await asyncio.sleep(1.8 * attempt)
        raise RuntimeError(f"TTS failed for {sid}: {last_exc}")


async def synth_all(chapters, voice_dir: Path, meta_dir: Path, force: bool, override_rate):
    voice_dir.mkdir(parents=True, exist_ok=True)
    meta_dir.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(3)
    tasks = []
    for ch in chapters:
        rate = voice_rate(ch, override_rate)
        for shot in ch["shots"]:
            tasks.append(asyncio.create_task(synth_one(shot, rate, voice_dir, meta_dir, sem, force)))
    metas = await asyncio.gather(*tasks)
    return {m["id"]: m for m in metas}


# ---------------------------- subtitles ----------------------------
CJK_RE = re.compile(r"[\u3400-\u9fff]")
PUNCT = "，。；：！？、"


def char_weight(text: str) -> float:
    w = 0.0
    for ch in text:
        if CJK_RE.match(ch):
            w += 1.0
        elif ch.isalnum() or ch in "+-−/":
            w += 0.42
        elif ch in "，。；：！？、":
            w += 0.25
        elif ch.isspace():
            w += 0.0
        else:
            w += 0.3
    return max(w, 0.1)


def split_sentence(sentence: str, max_chars: int = 23):
    """Split one sentence into caption lines <= ~max chars, keeping punctuation natural."""
    s = sentence.strip()
    if not s:
        return []
    if len(s) <= max_chars:
        return [s]
    # split at commas first
    parts = re.split(r"(?<=[，、；：])", s)
    parts = [p for p in parts if p]
    out, cur = [], ""
    for p in parts:
        if len(cur) + len(p) <= max_chars:
            cur += p
        else:
            if cur:
                out.append(cur)
            if len(p) <= max_chars + 4:
                cur = p
            else:
                # hard split a very long clause at a comfortable boundary
                buf = ""
                for ch in p:
                    buf += ch
                    if len(buf) >= max_chars - 4 and ch in "的了着过与和及把被在是有为对向于":
                        out.append(buf)
                        buf = ""
                cur = buf
    if cur:
        out.append(cur)
    # merge tiny tails
    merged = []
    for c in out:
        if merged and len(merged[-1]) + len(c) <= max_chars + 3:
            merged[-1] += c
        else:
            merged.append(c)
    return merged


def split_captions(text: str, max_chars: int = 23):
    text = re.sub(r"\s+", " ", text).strip()
    sents = re.split(r"(?<=[。！？；])", text)
    lines = []
    for sen in sents:
        if sen.strip():
            lines.extend(split_sentence(sen.strip(), max_chars=max_chars))
    # merge adjacent short lines if they fit nicely
    merged = []
    for ln in lines:
        if merged and len(merged[-1]) + len(ln) <= max_chars and merged[-1][-1] in "，、；：":
            merged[-1] += ln
        else:
            merged.append(ln)
    return merged


def ass_time(t: float) -> str:
    t = max(0.0, t)
    h = int(t // 3600); m = int((t % 3600) // 60); s = int(t % 60); cs = int(round((t - int(t)) * 100))
    if cs >= 100:
        s += 1; cs = 0
    if s >= 60:
        m += 1; s = 0
    if m >= 60:
        h += 1; m = 0
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def srt_time(t: float) -> str:
    t = max(0.0, t)
    ms = int(round(t * 1000)); h = ms // 3600000; m = (ms % 3600000) // 60000; s = (ms % 60000) // 1000; r = ms % 1000
    return f"{h:02d}:{m:02d}:{s:02d},{r:03d}"


def ass_escape(s: str) -> str:
    return s.replace("\\", "＼").replace("{", "｛").replace("}", "｝").replace("\n", " ")


def wrap_caption(line: str, max_chars: int = 23) -> str:
    """Wrap long captions into at most two visual lines; prefer punctuation break."""
    if len(line) <= 15:
        return line
    # choose break near middle, preferring punctuation
    mid = len(line) // 2
    best = None
    for i in range(8, len(line) - 4):
        if line[i] in "，、；：":
            cand = i + 1
            if best is None or abs(cand - mid) < abs(best - mid):
                best = cand
    if best is None:
        best = mid
    return line[:best] + r"\N" + line[best:]


def make_events(text: str, audio_dur: float, speech_end: float):
    """Return [{relStart, relEnd, text}] relative to voice start."""
    caps = split_captions(text)
    if not caps:
        return []
    weights = [char_weight(c) for c in caps]
    total = sum(weights)
    span = max(0.4, min(speech_end if speech_end and speech_end > 0.3 else audio_dur, audio_dur))
    events, acc = [], 0.0
    for cap, w in zip(caps, weights):
        st = acc / total * span
        acc += w
        en = acc / total * span
        events.append({"relStart": round(st, 3), "relEnd": round(en, 3), "text": cap})
    # extend the last event slightly if there is comfortable tail time
    events[-1]["relEnd"] = round(min(audio_dur + 0.15, events[-1]["relEnd"] + 0.25), 3)
    return events


ASS_HEADER = """[Script Info]
Title: Carbene 1.0.0 Tutorial
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Microsoft YaHei,40,&H00FFFFFF,&H000000FF,&H2A121110,&H64000000,-1,0,0,0,100,100,1,0,3,12,0,2,150,150,52,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def write_shot_ass(path: Path, events, lead: float, footer: str | None = None):
    lines = [ASS_HEADER]
    for ev in events:
        st = lead + ev["relStart"]
        en = lead + ev["relEnd"]
        dur_cs = max(1, int(round((en - st) * 100)))
        text = wrap_caption(ass_escape(ev["text"]))
        fade = min(140, max(60, dur_cs * 10))
        lines.append(f"Dialogue: 0,{ass_time(st)},{ass_time(en)},Sub,,0,0,0,,{{\\fad({fade},{fade})}}{text}\n")
    path.write_text("".join(lines), encoding="utf-8")


# ---------------------------- timeline ----------------------------
def build_timeline(chapters, metas, build_dir: Path):
    F = FPS
    clips = []     # flat ordered video clips
    shots = []     # detailed shot entries (with subtitles)
    chapters_out = []
    abs_f = 0

    def add_clip(kind, cid, frames, chapter, extra=None):
        nonlocal abs_f
        c = {"kind": kind, "id": cid, "chapter": chapter, "startFrame": abs_f, "frames": frames,
             "startSec": abs_f / F, "durSec": frames / F}
        if extra:
            c.update(extra)
        clips.append(c); abs_f += frames
        return c

    for ch in chapters:
        cno = ch["chapter"]
        target_f = int(round(ch["targetSec"] * F))
        ch_start_f = abs_f
        ch_pair = {"chapter": cno, "title": ch["title"], "targetSec": ch["targetSec"], "startSec": ch_start_f / F, "shots": []}

        # fixed clips first
        for cl in ch.get("clips", []):
            frames = int(round(cl["durationSec"] * F))
            add_clip("anim", cl["id"], frames, cno, {"animKind": cl["kind"]})
        if ch.get("bumper"):
            add_clip("bumper", f"bumper{cno}", 2 * F, cno, {"no": ch["bumper"]["no"]})

        fixed_end_f = abs_f

        # base frames for shots
        entries = []
        for shot in ch["shots"]:
            meta = metas.get(shot["id"])
            if not meta:
                raise RuntimeError(f"Missing TTS meta for {shot['id']}")
            a_frames = int(math.ceil(meta["audioDur"] * F))
            base_frames = int(math.ceil((meta["audioDur"] + MIN_PAUSE) * F))
            entries.append({"shot": shot, "meta": meta, "base": base_frames, "a_frames": a_frames})
        base_sum = sum(e["base"] for e in entries)
        slack_f = target_f - (fixed_end_f - ch_start_f) - base_sum
        if slack_f < 0:
            raise RuntimeError(f"Chapter {cno} overflows by {-slack_f / F:.2f}s; raise rate or trim narration.")
        # distribute slack: prologue gives up to 4.5s to last shot first, rest evenly; chapters evenly
        n = len(entries)
        extra = [0] * n
        if slack_f > 0:
            if cno == 0:
                give_last = min(slack_f, int(4.5 * F))
                extra[-1] += give_last
                slack_f -= give_last
                if slack_f > 0:
                    # distribute rest evenly across all
                    q, r = divmod(slack_f, n)
                    for i in range(n):
                        extra[i] += q + (1 if i < r else 0)
            else:
                q, r = divmod(slack_f, n)
                # first shots get extra frame first, spread for natural pacing
                for i in range(n):
                    extra[i] += q + (1 if i < r else 0)

        for e, ex in zip(entries, extra):
            shot, meta = e["shot"], e["meta"]
            frames = e["base"] + ex
            audio_dur = meta["audioDur"]
            free = frames / F - audio_dur
            lead = LEAD_SEC + max(0.0, (free - MIN_PAUSE)) * 0.35
            # keep roughly 35% lead / 65% tail, minimum 0.35 lead and 0.55 tail
            lead = min(lead, max(LEAD_SEC, free - 0.55))
            clip = add_clip("shot", shot["id"], frames, cno, {"data": shot})
            events_rel = make_events(shot["text"], audio_dur, meta.get("speechEnd", audio_dur))
            ev_abs = []
            for ev in events_rel:
                ev_abs.append({"start": round(clip["startSec"] + lead + ev["relStart"], 3),
                               "end": round(clip["startSec"] + lead + ev["relEnd"], 3),
                               "text": ev["text"]})
            # per-shot ASS
            subs_dir = build_dir / "subs"
            subs_dir.mkdir(parents=True, exist_ok=True)
            write_shot_ass(subs_dir / f"{shot['id']}.ass", events_rel, lead)
            shot_rec = {
                "id": shot["id"], "chapter": cno, "layout": shot.get("layout", "screen"),
                "startFrame": clip["startFrame"], "frames": frames, "startSec": clip["startSec"], "durSec": frames / F,
                "audioDur": audio_dur, "lead": round(lead, 3), "voiceStart": round(lead, 3),
                "voiceFile": f"voice/{shot['id']}.mp3",
                "events": ev_abs,
            }
            shot_rec["_eventsRel"] = events_rel
            shot_rec["_lead"] = lead
            shots.append(shot_rec)
            ch_pair["shots"].append(shot_rec["id"])
        ch_pair["endSec"] = abs_f / F
        ch_pair["startFrame"] = ch_start_f
        chapters_out.append(ch_pair)

    total_sec = abs_f / F
    return clips, shots, chapters_out, abs_f, total_sec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--build-dir", default=str(DEFAULT_BUILD))
    ap.add_argument("--force-tts", action="store_true")
    ap.add_argument("--no-tts", action="store_true")
    ap.add_argument("--rate", default=None, help="override narration rate for all chapters, e.g. +8%%")
    args = ap.parse_args()
    build_dir = Path(args.build_dir)
    build_dir.mkdir(parents=True, exist_ok=True)
    chapters = load_content()

    if args.no_tts:
        metas = {}
        for ch in chapters:
            for shot in ch["shots"]:
                mp = build_dir / "meta" / f"{shot['id']}.json"
                if not mp.exists():
                    raise RuntimeError(f"Missing cached meta {mp}")
                metas[shot["id"]] = json.loads(mp.read_text(encoding="utf-8"))
    else:
        metas = asyncio.run(synth_all(chapters, build_dir / "voice", build_dir / "meta", args.force_tts, args.rate))

    clips, shots, chapters_out, total_f, total_sec = build_timeline(chapters, metas, build_dir)

    # global SRT
    srt_lines = []
    idx = 1
    for sh in shots:
        for ev in sh["events"]:
            srt_lines.append(f"{idx}\n{srt_time(ev['start'])} --> {srt_time(ev['end'])}\n{ev['text']}\n")
            idx += 1
    (build_dir / "subtitles.srt").write_text("\n".join(srt_lines), encoding="utf-8")

    # timeline.json (strip private subtitle fields)
    out_shots = []
    for sh in shots:
        r = {k: v for k, v in sh.items() if not k.startswith("_")}
        out_shots.append(r)

    def fmt(sec):
        sec = int(round(sec)); return f"{sec // 60}:{sec % 60:02d}"

    timeline = {
        "title": "Carbene 1.0.0 完整教程", "fps": FPS, "width": 1920, "height": 1080,
        "totalFrames": total_f, "totalSec": total_sec,
        "chapters": [{"chapter": c["chapter"], "title": c["title"], "startSec": c["startSec"],
                      "endSec": c["endSec"], "shots": c["shots"]} for c in chapters_out],
        "clips": clips, "shots": out_shots,
    }
    (build_dir / "timeline.json").write_text(json.dumps(timeline, ensure_ascii=False, indent=1), encoding="utf-8")

    # content snapshot with timeline for plate renderer (no private fields)
    print("\n=== TIMELINE ===")
    for c in chapters_out:
        length = c["endSec"] - c["startSec"]
        print(f"  ch{c['chapter']}  {fmt(c['startSec'])}–{fmt(c['endSec'])}  ({length:6.2f}s)  {c['title']}  shots={len(c['shots'])}")
    print(f"  TOTAL {fmt(total_sec)} ({total_sec:.2f}s, {total_f} frames @ {FPS}fps)")
    slack_report = []
    for ch, co in zip(chapters_out, [None] + [c for c in chapters_out[1:]]):
        pass
    for co in chapters_out:
        tgt = next(c["targetSec"] for c in chapters if c["chapter"] == co["chapter"])
        slack_report.append(f"ch{co['chapter']}:{(co['endSec']-co['startSec'])-tgt:+.2f}s")
    print("  delta vs targets:", " ".join(slack_report))
    # per shot padding info
    for cno in range(len(chapters_out)):
        ss = [s for s in out_shots if s["chapter"] == cno]
        print(f"  ch{cno}: " + "  ".join(f"{s['id']}={s['durSec']:.1f}s(a{s['audioDur']:.1f},+{s['durSec']-s['audioDur']:.1f})" for s in ss))


if __name__ == "__main__":
    main()
