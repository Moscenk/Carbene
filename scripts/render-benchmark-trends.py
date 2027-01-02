#!/usr/bin/env python3
"""
Render Carbene Benchmark Trends PNG using Carbene's own bundled Sarasa UI SC / Sarasa Mono SC fonts.
Reads live from docs/audits/multi1000_v3_ledger.json and docs/audits/multi1000_v2_ledger.json.
Outputs:
  - docs/assets/benchmark-trends.png
  - D:/Carbene/Carbene_Benchmark_Trends.png (if parent exists)
"""
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent
FONTS_DIR = REPO_ROOT / "public" / "fonts"
V3_LEDGER = REPO_ROOT / "docs" / "audits" / "multi1000_v3_ledger.json"
V2_LEDGER = REPO_ROOT / "docs" / "audits" / "multi1000_v2_ledger.json"
OUT_REPO = REPO_ROOT / "docs" / "assets" / "benchmark-trends.png"
OUT_OUTER = Path(r"D:\Carbene\Carbene_Benchmark_Trends.png")

# Carbene Bauhaus Warm-White Palette
BG = "#FAF9F6"
CARD = "#FFFFFF"
CARD_ALT = "#F3F1EB"
BORDER = "#DEDAD0"
GRID = "#E9E5DC"
INK = "#181715"
INK_MUTED = "#5A564E"
CRIMSON = "#C8231B"   # Major accent / ExactSMILES highlight
COBALT = "#1446A0"    # Minor accent / Matched
EMERALD = "#047857"   # FormulaHit / Conserved
ORANGE = "#EA580C"    # Secondary accent / Target / Real 608 scatter
PURPLE = "#9333EA"    # Special highlight


def extract_ttf_fonts(tmp_dir: Path) -> dict[str, Path]:
    mapping = {
        "ui_reg": "SarasaUiSC-Regular.woff2",
        "ui_bold": "SarasaUiSC-SemiBold.woff2",
        "mono_reg": "SarasaMonoSC-Regular.woff2",
    }
    out: dict[str, Path] = {}
    for key, fname in mapping.items():
        src = FONTS_DIR / fname
        dst = tmp_dir / fname.replace(".woff2", ".ttf")
        if not dst.exists():
            font = TTFont(str(src))
            font.flavor = None
            font.save(str(dst))
        out[key] = dst
    return out


def assign_version_labels(versions: list[str]) -> list[str]:
    clean = [v.lstrip("vV") for v in versions]
    totals: dict[str, int] = {}
    for c in clean:
        totals[c] = totals.get(c, 0) + 1
    seen: dict[str, int] = {}
    labels: list[str] = []
    for c in clean:
        if totals[c] > 1:
            seen[c] = seen.get(c, 0) + 1
            labels.append(f"{c}({seen[c]})")
        else:
            labels.append(c)
    return labels


def draw_dashed_line(
    draw: ImageDraw.ImageDraw,
    p0: tuple[float, float],
    p1: tuple[float, float],
    fill: str,
    width: int = 2,
    dash: int = 12,
    gap: int = 8,
) -> None:
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    dist = (dx * dx + dy * dy) ** 0.5
    if dist < 1:
        return
    step = dash + gap
    n = int(dist // step) + 1
    for i in range(n):
        t0 = (i * step) / dist
        t1 = min(1.0, (i * step + dash) / dist)
        if t0 >= 1.0:
            break
        draw.line(
            [(x0 + dx * t0, y0 + dy * t0), (x0 + dx * t1, y0 + dy * t1)],
            fill=fill,
            width=width,
        )


def draw_text_centered(
    draw: ImageDraw.ImageDraw,
    xy: tuple[float, float],
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: str,
    anchor: str = "mm",
) -> None:
    draw.text(xy, text, font=font, fill=fill, anchor=anchor)


def infer_version(entry: dict, idx: int, is_real608: bool = False) -> str:
    if entry.get("version"):
        return str(entry["version"]).lstrip("vV")
    import re
    m = re.search(r"v?(\d+\.\d+\.\d+)", str(entry.get("label", "")))
    if m:
        return m.group(1)
    if is_real608:
        return "1.6.5" if idx < 5 else "1.7.0"
    return "1.7.0"


def load_data():
    v3_raw = json.loads(V3_LEDGER.read_text(encoding="utf-8"))
    v2_raw = json.loads(V2_LEDGER.read_text(encoding="utf-8"))

    v3_runs = v3_raw.get("multi1000_v3", v3_raw.get("runs", []))
    v3_labels = assign_version_labels([infer_version(r, i, False) for i, r in enumerate(v3_runs)])
    m1000 = []
    for r, lbl in zip(v3_runs, v3_labels):
        m = r.get("metrics", r)
        m1000.append({
            "label": lbl,
            "matched": float(m.get("matchedPct", 0.0)),
            "formula": float(m.get("formulaHitPct", 0.0)),
            "exact": float(m.get("exactSmilesPct", 0.0)),
            "conserved": float(m.get("conservedPct", 0.0)),
            "meanMs": float(m.get("meanMs", 0.0)),
            "bySource": r.get("bySource", {}),
        })

    real_runs = v2_raw.get("real_ccho_icho_608", [])
    real_labels = assign_version_labels([infer_version(r, i, True) for i, r in enumerate(real_runs)])
    real608 = []
    for r, lbl in zip(real_runs, real_labels):
        m = r.get("metrics", r)
        real608.append({
            "label": lbl,
            "matched": float(m.get("matchedPct", 0.0)),
            "formula": float(m.get("formulaHitPct", 0.0)),
            "exact": float(m.get("exactSmilesPct", 0.0)),
            "conserved": float(m.get("conservedPct", 0.0)),
            "meanMs": float(m.get("meanMs", 0.0)),
        })

    return m1000, real608


def render() -> None:
    m1000, real608 = load_data()

    # 2x super-sampling canvas: 3200 x 1920 -> downsample to 1600 x 960?
    # Keep high-DPI 2400 x 1440 final (render at 2400 x 1440 directly with crisp TrueType hinting).
    W, H = 2400, 1440
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    with tempfile.TemporaryDirectory(prefix="carbene-sarasa-") as td:
        tdir = Path(td)
        fonts = extract_ttf_fonts(tdir)

        f_title = ImageFont.truetype(str(fonts["ui_bold"]), 42)
        f_sub = ImageFont.truetype(str(fonts["ui_reg"]), 22)
        f_h2 = ImageFont.truetype(str(fonts["ui_bold"]), 26)
        f_h2_sub = ImageFont.truetype(str(fonts["ui_reg"]), 18)
        f_label = ImageFont.truetype(str(fonts["ui_reg"]), 19)
        f_label_b = ImageFont.truetype(str(fonts["ui_bold"]), 19)
        f_mono = ImageFont.truetype(str(fonts["mono_reg"]), 18)
        f_mono_b = ImageFont.truetype(str(fonts["ui_bold"]), 20)
        f_mono_sm = ImageFont.truetype(str(fonts["mono_reg"]), 16)
        f_kpi = ImageFont.truetype(str(fonts["ui_bold"]), 28)

        # Header band
        draw.rectangle([(0, 0), (W, 134)], fill=CARD)
        draw.rectangle([(0, 0), (14, 134)], fill=CRIMSON)
        draw.line([(0, 134), (W, 134)], fill=BORDER, width=2)

        draw.text((48, 26), "Carbene 反应引擎基准评测趋势", font=f_title, fill=INK)
        draw.text(
            (48, 86),
            "Multi-1000 v3 五源等权真实基准（N = 1,000 · 0 跳过 · 0 崩溃）与 CChO/IChO 历届真题（1989–2025 · N = 608）",
            font=f_sub,
            fill=INK_MUTED,
        )

        # Top-right KPI badges
        latest_m = m1000[-1]
        latest_r = real608[-1]
        kpis = [
            ("Multi-1000 Exact", f"{latest_m['exact']:.1f}%", CRIMSON),
            ("Multi-1000 Matched", f"{latest_m['matched']:.1f}%", COBALT),
            ("Real 608 Exact", f"{latest_r['exact']:.1f}%", ORANGE),
        ]
        kx = W - 48
        for title_k, val_k, col_k in reversed(kpis):
            bw = 236
            kx -= bw
            draw.rectangle([(kx, 24), (kx + bw, 110)], fill=BG, outline=BORDER, width=2)
            draw.rectangle([(kx, 24), (kx + 6, 110)], fill=col_k)
            draw.text((kx + 20, 34), title_k, font=f_mono_sm, fill=INK_MUTED)
            draw.text((kx + 20, 62), val_k, font=f_kpi, fill=col_k)
            kx -= 16

        # Layout grid: 2x2 cards
        pad = 36
        gap = 28
        top_y = 162
        card_w = (W - pad * 2 - gap) // 2
        row1_h = 608
        row2_h = H - top_y - row1_h - gap - 44

        def draw_card(x: int, y: int, w: int, h: int, title: str, subtitle: str, accent: str):
            draw.rectangle([(x, y), (x + w, y + h)], fill=CARD, outline=BORDER, width=2)
            draw.rectangle([(x, y), (x + w, y + 6)], fill=accent)
            draw.text((x + 28, y + 24), title, font=f_h2, fill=INK)
            draw.text((x + 28, y + 60), subtitle, font=f_h2_sub, fill=INK_MUTED)

        # ---------------- PANEL 1: Multi-1000 v3 (Grouped Bars + Trend) ----------------
        p1x, p1y = pad, top_y
        draw_card(
            p1x, p1y, card_w, row1_h,
            "Multi-1000 v3 综合准确率演进",
            "五源等权各 20%（ORDerly / FlowER / USPTO / I&CChO / RxnINSIGHT）· 仅保留 v3 起",
            CRIMSON,
        )

        # Legend for Panel 1
        lx = p1x + card_w - 30
        for lname, lcol in reversed([("Matched", COBALT), ("FormulaHit", EMERALD), ("ExactSMILES", CRIMSON)]):
            tw = draw.textlength(lname, font=f_label)
            lx -= int(tw) + 28
            draw.rectangle([(lx, p1y + 34), (lx + 16, p1y + 50)], fill=lcol)
            draw.text((lx + 22, p1y + 30), lname, font=f_label, fill=INK)
            lx -= 18

        px0, py0 = p1x + 86, p1y + 114
        px1, py1 = p1x + card_w - 36, p1y + row1_h - 64
        pw, ph = px1 - px0, py1 - py0

        for pct in range(0, 101, 20):
            yy = py1 - ph * (pct / 100.0)
            draw.line([(px0, yy), (px1, yy)], fill=GRID, width=2)
            draw.text((px0 - 12, yy), f"{pct}%", font=f_mono_sm, fill=INK_MUTED, anchor="rm")

        # 50% v1.7.1 target line
        y50 = py1 - ph * 0.50
        draw_dashed_line(draw, (px0, y50), (px1, y50), ORANGE, width=2, dash=10, gap=8)
        draw.text((px1 - 6, y50 - 8), "1.7.1 目标 50.0%", font=f_mono_sm, fill=ORANGE, anchor="rb")

        n1 = len(m1000)
        slot_w = pw / max(1, n1)
        bar_w = min(78, int(slot_w * 0.19))
        bar_gap = 14
        for i, item in enumerate(m1000):
            cx = px0 + slot_w * (i + 0.5)
            vals = [
                (item["matched"], COBALT),
                (item["formula"], EMERALD),
                (item["exact"], CRIMSON),
            ]
            total_bw = bar_w * 3 + bar_gap * 2
            bx_start = cx - total_bw / 2
            for j, (val, col) in enumerate(vals):
                bx0 = bx_start + j * (bar_w + bar_gap)
                bx1 = bx0 + bar_w
                by0 = py1 - ph * (val / 100.0)
                draw.rectangle([(bx0, by0), (bx1, py1)], fill=col)
                draw_text_centered(
                    draw,
                    ((bx0 + bx1) / 2, by0 - 16),
                    f"{val:.1f}%",
                    f_mono_b,
                    col,
                )
            draw_text_centered(draw, (cx, py1 + 26), item["label"], f_label_b, INK)

        # Delta pill between 1.7.0(1) and 1.7.0(2)
        if len(m1000) >= 2:
            d_m = m1000[-1]["matched"] - m1000[0]["matched"]
            d_f = m1000[-1]["formula"] - m1000[0]["formula"]
            d_e = m1000[-1]["exact"] - m1000[0]["exact"]
            delta_txt = f"净提升：Matched +{d_m:.1f} pp · Formula +{d_f:.1f} pp · Exact +{d_e:.1f} pp"
            draw.rectangle([(px0 + 16, py0 + 8), (px0 + 676, py0 + 44)], fill=CARD_ALT, outline=BORDER, width=1)
            draw.text((px0 + 30, py0 + 15), delta_txt, font=f_mono_sm, fill=INK)

        draw.line([(px0, py1), (px1, py1)], fill=INK_MUTED, width=2)

        # ---------------- PANEL 2: Real CChO/IChO 608 Line Trends ----------------
        p2x, p2y = pad + card_w + gap, top_y
        draw_card(
            p2x, p2y, card_w, row1_h,
            "Real CChO/IChO 608 历届真题趋势",
            "1989–2025 真实竞赛题（299 CChO + 309 IChO）· 保留全历史演进",
            COBALT,
        )

        lx = p2x + card_w - 30
        for lname, lcol in reversed([("Matched", COBALT), ("FormulaHit", EMERALD), ("ExactSMILES", CRIMSON)]):
            tw = draw.textlength(lname, font=f_label)
            lx -= int(tw) + 28
            draw.rectangle([(lx, p2y + 34), (lx + 16, p2y + 50)], fill=lcol)
            draw.text((lx + 22, p2y + 30), lname, font=f_label, fill=INK)
            lx -= 18

        q2x0, q2y0 = p2x + 86, p2y + 114
        q2x1, q2y1 = p2x + card_w - 36, p2y + row1_h - 64
        q2w, q2h = q2x1 - q2x0, q2y1 - q2y0

        y_min2, y_max2 = 15.0, 56.0
        for pct in [20, 30, 40, 50]:
            yy = q2y1 - q2h * ((pct - y_min2) / (y_max2 - y_min2))
            draw.line([(q2x0, yy), (q2x1, yy)], fill=GRID, width=2)
            draw.text((q2x0 - 12, yy), f"{pct}%", font=f_mono_sm, fill=INK_MUTED, anchor="rm")

        y50_2 = q2y1 - q2h * ((50.0 - y_min2) / (y_max2 - y_min2))
        draw_dashed_line(draw, (q2x0, y50_2), (q2x1, y50_2), ORANGE, width=2, dash=10, gap=8)
        draw.text((q2x1 - 6, y50_2 - 8), "1.7.1 目标 50.0%", font=f_mono_sm, fill=ORANGE, anchor="rb")

        n2 = len(real608)
        xs2 = [q2x0 + 46 + (q2w - 92) * (i / max(1, n2 - 1)) for i in range(n2)]

        series2 = [
            ("matched", COBALT, -18),
            ("formula", EMERALD, -18),
            ("exact", CRIMSON, 20),
        ]
        for key, col, yoff in series2:
            pts = [
                (xs2[i], q2y1 - q2h * ((real608[i][key] - y_min2) / (y_max2 - y_min2)))
                for i in range(n2)
            ]
            for i in range(len(pts) - 1):
                draw.line([pts[i], pts[i + 1]], fill=col, width=4)
            for i, (px, py) in enumerate(pts):
                r = 7 if i in (0, n2 - 1) else 5
                draw.ellipse([(px - r, py - r), (px + r, py + r)], fill=CARD, outline=col, width=3)
                # Label first, peak, and last to prevent crowding
                show_lbl = i in (0, n2 - 2, n2 - 1) or (key == "exact" and i == 3)
                if show_lbl:
                    dy = yoff
                    if key == "formula" and i >= n2 - 2:
                        dy = -20
                    if key == "exact" and i >= n2 - 2:
                        dy = 22
                    draw_text_centered(draw, (px, py + dy), f"{real608[i][key]:.1f}%", f_mono_sm, col)

        for i, item in enumerate(real608):
            draw_text_centered(draw, (xs2[i], q2y1 + 26), item["label"], f_mono_sm, INK)

        draw.line([(q2x0, q2y1), (q2x1, q2y1)], fill=INK_MUTED, width=2)

        # ---------------- PANEL 3: Speed vs Conservation Scatter ----------------
        p3x, p3y = pad, top_y + row1_h + gap
        draw_card(
            p3x, p3y, card_w, row2_h,
            "速度 × 守恒率散点图",
            "X 轴 = 单反应均值耗时（ms，越左越快）· Y 轴 = 原子守恒率（%，越高越稳）",
            EMERALD,
        )

        lx = p3x + card_w - 30
        for lname, lcol in reversed([("Multi-1000 v3", CRIMSON), ("Real 608", COBALT)]):
            tw = draw.textlength(lname, font=f_label)
            lx -= int(tw) + 28
            draw.ellipse([(lx, p3y + 34), (lx + 16, p3y + 50)], fill=lcol)
            draw.text((lx + 22, p3y + 30), lname, font=f_label, fill=INK)
            lx -= 18

        s3x0, s3y0 = p3x + 86, p3y + 114
        s3x1, s3y1 = p3x + card_w - 42, p3y + row2_h - 64
        s3w, s3h = s3x1 - s3x0, s3y1 - s3y0

        x_min3, x_max3 = 8.0, 62.0
        y_min3, y_max3 = 38.0, 80.0

        for yv in [40, 50, 60, 70, 80]:
            yy = s3y1 - s3h * ((yv - y_min3) / (y_max3 - y_min3))
            draw.line([(s3x0, yy), (s3x1, yy)], fill=GRID, width=2)
            draw.text((s3x0 - 12, yy), f"{yv}%", font=f_mono_sm, fill=INK_MUTED, anchor="rm")
        for xv in [10, 20, 30, 40, 50, 60]:
            xx = s3x0 + s3w * ((xv - x_min3) / (x_max3 - x_min3))
            draw.line([(xx, s3y0), (xx, s3y1)], fill=GRID, width=2)
            draw.text((xx, s3y1 + 22), f"{xv} ms", font=f_mono_sm, fill=INK_MUTED, anchor="mm")

        def map_s3(ms: float, cons: float) -> tuple[float, float]:
            return (
                s3x0 + s3w * ((ms - x_min3) / (x_max3 - x_min3)),
                s3y1 - s3h * ((cons - y_min3) / (y_max3 - y_min3)),
            )

        # Real 608 cluster
        r_pts = [map_s3(r["meanMs"], r["conserved"]) for r in real608]
        for i in range(len(r_pts) - 1):
            draw.line([r_pts[i], r_pts[i + 1]], fill="#93C5FD", width=2)
        for i, ((px, py), r) in enumerate(zip(r_pts, real608)):
            rad = 9 if i == len(real608) - 1 else 6
            draw.ellipse([(px - rad, py - rad), (px + rad, py + rad)], fill=COBALT, outline=CARD, width=2)
            if i == 0:
                draw.text((px + 14, py + 12), f"{r['label']} ({r['meanMs']:.0f}ms, {r['conserved']:.1f}%)", font=f_mono_sm, fill=COBALT, anchor="lm")
            elif i == len(real608) - 1:
                draw.text((px + 14, py - 12), f"{r['label']} ({r['meanMs']:.0f}ms, {r['conserved']:.1f}%)", font=f_mono_sm, fill=COBALT, anchor="lm")

        # Multi-1000 v3 trajectory
        m_pts = [map_s3(m["meanMs"], m["conserved"]) for m in m1000]
        for i in range(len(m_pts) - 1):
            draw.line([m_pts[i], m_pts[i + 1]], fill="#FCA5A5", width=3)
        for i, ((px, py), m) in enumerate(zip(m_pts, m1000)):
            rad = 10 if i == len(m1000) - 1 else 8
            draw.ellipse([(px - rad, py - rad), (px + rad, py + rad)], fill=CRIMSON, outline=CARD, width=2)
            draw.text(
                (px - 16, py + (12 if i == 0 else -12)),
                f"{m['label']} ({m['meanMs']:.0f}ms, {m['conserved']:.1f}%)",
                font=f_mono_b if i == len(m1000) - 1 else f_mono_sm,
                fill=CRIMSON,
                anchor="rm",
            )

        draw.line([(s3x0, s3y1), (s3x1, s3y1)], fill=INK_MUTED, width=2)
        draw.line([(s3x0, s3y0), (s3x0, s3y1)], fill=INK_MUTED, width=2)

        # ---------------- PANEL 4: Multi-1000 v3 By-Source Breakdown ----------------
        p4x, p4y = pad + card_w + gap, top_y + row1_h + gap
        draw_card(
            p4x, p4y, card_w, row2_h,
            f"Multi-1000 v3 五大来源分项（{latest_m['label']}）",
            "每来源严格 200 例 · 跨源去重 · 按 ExactSMILES 降序排列",
            ORANGE,
        )

        by_src = latest_m.get("bySource", {})
        src_rows = []
        name_map = {
            "ORDerly": "ORDerly",
            "FlowER": "FlowER",
            "USPTO": "USPTO",
            "I/CChO": "I/CChO",
            "RxnINSIGHT_Zenodo": "RxnINSIGHT",
        }
        for sk, sv in by_src.items():
            src_rows.append({
                "name": name_map.get(sk, sk),
                "matched": float(sv.get("matchedPct", 0.0)),
                "formula": float(sv.get("formulaHitPct", 0.0)),
                "exact": float(sv.get("exactSmilesPct", 0.0)),
                "meanMs": float(sv.get("meanMs", 0.0)),
            })
        src_rows.sort(key=lambda x: x["exact"], reverse=True)

        b4x0, b4y0 = p4x + 168, p4y + 114
        b4x1, b4y1 = p4x + card_w - 110, p4y + row2_h - 54
        b4w, b4h = b4x1 - b4x0, b4y1 - b4y0

        for pct in [0, 25, 50, 75, 100]:
            xx = b4x0 + b4w * (pct / 100.0)
            draw.line([(xx, b4y0), (xx, b4y1)], fill=GRID, width=2)
            draw.text((xx, b4y1 + 20), f"{pct}%", font=f_mono_sm, fill=INK_MUTED, anchor="mm")

        row_step = b4h / max(1, len(src_rows))
        bh = 16
        for idx, row in enumerate(src_rows):
            ry = b4y0 + row_step * (idx + 0.5)
            draw.text((b4x0 - 16, ry - 8), row["name"], font=f_label_b, fill=INK, anchor="rm")
            draw.text((b4x0 - 16, ry + 14), f"{row['meanMs']:.0f} ms", font=f_mono_sm, fill=INK_MUTED, anchor="rm")
            bars = [
                (row["matched"], COBALT, ry - 20),
                (row["formula"], EMERALD, ry - 2),
                (row["exact"], CRIMSON, ry + 16),
            ]
            for val, col, by in bars:
                bw_px = max(2, b4w * (val / 100.0))
                draw.rectangle([(b4x0, by - bh / 2), (b4x0 + bw_px, by + bh / 2)], fill=col)
            draw.text(
                (b4x1 + 12, ry),
                f"{row['exact']:.1f}%",
                font=f_mono_b,
                fill=CRIMSON,
                anchor="lm",
            )

        draw.line([(b4x0, b4y0), (b4x0, b4y1)], fill=INK_MUTED, width=2)

        # Footer
        draw.text(
            (pad, H - 28),
            "字体：Carbene 内置更纱黑体（Sarasa UI SC / Sarasa Mono SC）· 数据源：docs/audits/multi1000_v3_ledger.json & multi1000_v2_ledger.json",
            font=f_mono_sm,
            fill=INK_MUTED,
            anchor="lm",
        )

    OUT_REPO.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(OUT_REPO), format="PNG", optimize=True)
    if OUT_OUTER.parent.exists():
        img.save(str(OUT_OUTER), format="PNG", optimize=True)
    print(f"Saved {OUT_REPO} ({OUT_REPO.stat().st_size:,} bytes)")
    if OUT_OUTER.exists():
        print(f"Saved {OUT_OUTER} ({OUT_OUTER.stat().st_size:,} bytes)")


if __name__ == "__main__":
    render()
