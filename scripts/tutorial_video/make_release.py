#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate the release kit (SRT, Bilibili/YouTube copy, covers, offline player) from timeline.json."""
from __future__ import annotations
import json, shutil, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
WORKSPACE = HERE.parents[3]
BUILD = WORKSPACE / ".tutorial-build"
OUT = WORKSPACE / "tutorial_video"
CONTENT = HERE / "content"

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def mmss(t):
    t = int(round(t)); return f"{t // 60:02d}:{t % 60:02d}"


def hms(t):
    t = max(0.0, t); h = int(t // 3600); m = int((t % 3600) // 60); s = t % 60
    return f"{h:02d}:{m:02d}:{int(s):02d},{int(round((s - int(s)) * 1000)):03d}"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    timeline = json.loads((BUILD / "timeline.json").read_text(encoding="utf-8"))
    shot_by_id = {s["id"]: s for s in timeline["shots"]}
    chapters_full = [json.loads(f.read_text(encoding="utf-8")) for f in sorted(CONTENT.glob("*.json"))]

    # ---------- SRT ----------
    idx = 1; srt = []
    for s in timeline["shots"]:
        for ev in s["events"]:
            srt.append(f"{idx}\n{hms(ev['start'])} --> {hms(ev['end'])}\n{ev['text']}\n")
            idx += 1
    (OUT / "Carbene-v1.0.0-tutorial-1080p.srt").write_text("\n".join(srt), encoding="utf-8")
    print("SRT events:", idx - 1)

    # ---------- covers ----------
    for src, dst in [("cover_16x9.png", "Carbene-v1.0.0-tutorial-cover-16x9.png"), ("cover_4x3.png", "Carbene-v1.0.0-tutorial-cover-4x3.png")]:
        s = BUILD / "covers" / src
        if s.exists():
            shutil.copyfile(s, OUT / dst)

    ch_rows = [("00:00", "开篇引入：为什么需要一个本地优先的化学工作台？")]
    ch_rows += [(mmss(c["startSec"]), f"{['一','二','三','四','五','六','七','八','九'][c['chapter']-1]}、{c['title']}") for c in timeline["chapters"] if c["chapter"] >= 1]
    ch_rows.append(("45:00", "（完）开源地址与下期再见"))
    chapter_lines = "\n".join(f"{ts} {title}" for ts, title in ch_rows)

    detail_blocks = []
    for ch in chapters_full:
        cno = ch["chapter"]
        co = next(c for c in timeline["chapters"] if c["chapter"] == cno)
        head = "开篇引入" if cno == 0 else f"第 {cno} 章 · {ch['title']}"
        lines = [f"**{mmss(co['startSec'])} · {head}**"]
        for s in ch["shots"]:
            t = shot_by_id[s["id"]]
            lines.append(f"· {mmss(t['startSec'])} {s['title']}")
        detail_blocks.append("\n".join(lines))
    detail_text = "\n\n".join(detail_blocks)

    desc_cn = f"""Carbene 1.0.0 是一款开源、本地优先（Local-First）的现代化学工作台，把 2D 出版级结构式绘制、3D 实时构象与离域大 π 键可视化、全维立体化学（R/S & E/Z & P/M）标注、多步反应推演与多相态溶剂安全评估、56.7 万条离线化合物检索，以及核化学实验室，放进同一个本地窗口。提供 Windows 桌面端、便携扩展包与纯浏览器 Web 端。

本期 45 分钟完整教程从零开始，结合真实有机、无机、立体与核化学案例，按九个章节逐项拆解 Carbene 1.0.0 的核心功能、算法逻辑与实操工作流，适合化学本科生、研究生、竞赛党与一线科研工作者收藏备用。

【相关链接】
Web 在线体验：https://carbene.pages.dev/
GitHub 开源仓库与 1.0.0 便携包下载：https://github.com/Moscenk/Carbene
许可证：AGPL-3.0（开源免费，使用与分发请遵守许可证）

【章节时间轴】
{chapter_lines}

【本期你会看到】
· 极速输入：名称 / CAS / SMILES / 带上下标与电荷的结构简式直译（如庚三烯基阳离子）/ SDF、MOL 文件拖入
· 开放锯齿链离域弧新标准：凹拐点取完整内切圆弧（完整 120°，非 60° 残弧），相邻弧端点用单条直线直连，零延长切线 / 零外绕弧 / 零多余折点
· 2D 出版级细节：无 Halo 精确交叉断口、全分子平均键长基准 L̄、统一线宽、孤对电子紧凑成对并避让质量数
· 芳香性与大 π 键：Clar 六隅体、Tarjan 桥边门控、齐齐巴宾烃与并七苯开壳双自由基预言、C₆₀ 零误报、一键芳香化（Π）
· 全维立体化学：R/S 与伪手性 r/s、E/Z 逐键判断、P/M 螺旋手性，三类标注同时显示
· 3D 查看与建模：Newell 平面拟合的 3D 芳香圆环、开放链虚线 π 圆柱、3D 一键芳香化
· 反应与安全：可追溯的推演报告；三环庚烷 + O₂ 的多相态硬门控（禁用甲苯 / THF / 醇类，只推荐无溶剂 neat）
· 核化学实验室：¹⁹²Ir、⁶⁰Co、⁹⁹ᵐTc 衰变方程与独立 γ 光子产物、解除截断的完整衰变链、亚原子粒子 3D 模型
· 出版导出：期刊风格 SVG、高分辨率 / 透明 PNG、SDF / MOL / SMILES / CDXML、r2c 工程快照

【分段速查】
{detail_text}

【说明】
· 桌面端的 56.7 万离线物质库位于本地 SQLite；Web 端为在线检索与按需缓存，具体以软件当前版本为准。
· 自动推演与溶剂推荐是辅助工具，硬安全门控不能替代 MSDS 查阅、风险评估与所在机构的实验规范。
· 本片为图文动画精讲版；软件界面与截图取自 Carbene 1.0.0，功能细节以实际版本为准。

#Carbene #开源化学软件 #化学绘图 #有机化学 #计算化学 #结构式 #科研工具 #化学教程"""

    tags = "化学, 开源软件, 化学绘图, 化学工作台, Carbene, 有机化学, 结构式, 计算化学, 立体化学, 核化学, Clar芳香性, 科研工具, 教程, 软件教程"

    pinned = "【置顶】Carbene 1.0.0 完整教程 · 45 分钟 · 9 章\nWeb 在线体验：https://carbene.pages.dev/\nGitHub 仓库 / 便携包：https://github.com/Moscenk/Carbene\n\n章节直达：\n" + "\n".join(f"{ts} {title}" for ts, title in ch_rows[:-1]) + "\n\n建议收藏后按需跳转；第一次看可 1.25× 连续播放，第二遍打开 Web 端跟着操作。欢迎在评论区留下你希望下期细讲的模块（量子计算 / 波谱 / ELN / Macro Lab……）"

    en_rows = [("00:00", "Prologue — Why a local-first chemistry workbench?")]
    en_titles = ["Interface, Infinite Canvas & Shortcuts", "Instant Input & 567k Offline Library", "Publication-Grade 2D Drawing",
                 "Aromaticity & Delocalized π-Engine", "Full-Spectrum Stereochemistry (R/S · E/Z · P/M)",
                 "3D Viewer & 3D Node Builder", "Reaction Prediction, Solvent Safety & Route Layout",
                 "Nuclear Chemistry Lab", "Publication Export, Themes & Workflow"]
    en_rows += [(mmss(c["startSec"]), f"{i+1}. {t}") for i, (c, t) in enumerate(zip([c for c in timeline["chapters"] if c["chapter"] >= 1], en_titles))]
    en_chapters = "\n".join(f"{ts} {t}" for ts, t in en_rows)
    desc_en = f"""Carbene 1.0.0 is an open-source, local-first chemistry workbench that brings publication-grade 2D structure drawing, real-time 3D conformers and delocalized π-systems, full-spectrum stereochemistry (R/S, E/Z, P/M), multi-step reaction prediction with phase-aware solvent safety, a 567k-entry offline compound library, and a nuclear chemistry lab into one window. Available as a Windows desktop app, portable bundle, and pure browser Web app.

This 45-minute full tutorial walks through every core module in nine chapters, using real organic, inorganic, stereochemistry, and nuclear chemistry examples. Built for chemistry students, graduate researchers, Olympiad competitors, and bench scientists.

Links
Web demo: https://carbene.pages.dev/
GitHub repository & downloads: https://github.com/Moscenk/Carbene
License: AGPL-3.0

Chapters
{en_chapters}

Highlights
· Fast input from names, CAS numbers, SMILES, condensed formulas with subscripts and charges, and SDF/MOL files
· Clean 2D details: Halo-free crossing gaps, molecule-wide mean bond length L̄, unified stroke width, paired lone pairs that dodge isotope labels
· Clar sextet engine with Tarjan bridge gating: Chichibabin's hydrocarbon, heptacene open-shell prediction, zero false radicals on C₆₀, one-click aromatization (Π)
· Stereochemistry: R/S and pseudoasymmetric r/s, E/Z on every double bond, P/M helicity — all displayed together
· 3D aromatic rings fitted with Newell's method, open-chain dashed π-cylinders, 3D one-click aromatization
· Traceable reaction reports and a hard solvent gate: tricycloheptane + O₂ bans toluene/THF/alcohols and recommends neat only
· Nuclear lab: ¹⁹²Ir, ⁶⁰Co, ⁹⁹ᵐTc decay equations with γ photons as independent product nodes, full decay chains, dedicated subatomic particle 3D models
· Export journal-style SVG, high-res/transparent PNG, SDF/MOL/SMILES/CDXML, and .r2c project snapshots

Note: This is a narrated visual explainer built from Carbene 1.0.0 screenshots and diagrams; UI details follow the current release. Reaction predictions and solvent recommendations are decision support, not a substitute for MSDS review and institutional safety rules.

#Carbene #OpenSource #Chemistry #Cheminformatics #ComputationalChemistry #StructuralChemistry #SciComm #Tutorial"""

    md = "## 六、发布与剪辑建议\n\n" + "\n".join([
        "1. **封面**：优先使用 16:9 封面；B 站 / 小红书可再用 4:3 裁切版。标题字控制在「开源化学工作台 / 45 分钟完整教程」两行内。",
        "2. **章节**：把「章节时间轴」原样放在简介最上方，B 站会自动生成进度条章节；分段速查放在分隔线后，避免和章节解析冲突。",
        "3. **合集**：建议建「Carbene 从 0 到 1」合集，按 9 个章节拆成切片（每个章节卡片处的画面都可直接作为切片封面），正片导流切片、切片导流完整教程与 GitHub。",
        "4. **节奏**：本期旁白语速略快、信息密度高；建议发布后根据完播率曲线，在 16:30（Clar 引擎）、33:00（多相态安全门控）、38:00（核化学实验室）三处高峰单独剪 60–90 秒短视频二次分发。",
        "5. **字幕**：成片已烧录中文字幕；上传 B 站时可直接上传附带 SRT（或关闭 CC 字幕避免双字幕）；YouTube 可上传 SRT 做多语言字幕底稿。",
        "6. **免责声明**：简介与置顶评论保留「自动推演 / 溶剂推荐是辅助工具，不替代 MSDS 与机构安全规范」，避免被误读为实验操作指令。",
        "",
        "---",
        "",
        "## 七、内容与事实口径（发布前请核对）",
        "",
        "- 离线库口径：桌面端 **567,468 条去重物质**（约 56.7 万，含 10,000+ 核心精选）；Web 端是在线检索与按需缓存，不承诺离线 56.7 万。",
        "- 运行形态：Windows 桌面端（Lite / Standard / Extended）、便携扩展包、Web 端（carbene.pages.dev）；README 另列 macOS / Linux / Android 发布物，口播未展开。",
        "- 核素数据：¹⁹²Ir（t½ 73.8 d，β⁻/γ，Q = +1.460 MeV）、⁶⁰Co（β⁻/2γ，1.173 + 1.332 MeV）、⁹⁹ᵐTc（IT，t½ 6.01 h，Eγ ≈ 140.5 keV）；均为片中出现的数值。",
        "- 安全门控：三环庚烷 + O₂ 是代码中明确列出的多相态硬门控示例（propertyReactivityEngine.ts），禁用清单包含甲苯、THF、醇类、DMSO、DMF，最终仅推荐 neat。",
        "- 许可证：AGPL-3.0；开源与免费使用不等同于放弃 Copyleft 义务，商业分发请遵守许可证。",
    ])
    md_full = "\n\n".join([
        "# Carbene 1.0.0 完整教程 · 视频发布包",
        "> 成片：**Carbene-v1.0.0-tutorial-1080p.mp4**（45:00 · 1920×1080 · 24 fps · 中文字幕已烧录）\n> 封面：**Carbene-v1.0.0-tutorial-cover-16x9.png**（1920×1080）、**Carbene-v1.0.0-tutorial-cover-4x3.png**（1440×1080）\n> 字幕：**Carbene-v1.0.0-tutorial-1080p.srt**（与画面内烧录字幕一致）\n> 离线播放页：**Carbene-v1.0.0-tutorial-player.html**",
        "---",
        "## 一、推荐标题（按平台风格备选）\n\n**B 站 / 综合首发首选**\n【开源化学工作台】Carbene 1.0.0 完整教程：从结构式绘制、3D 离域大 π 键到反应推演与核化学（45 分钟全功能详解）\n\n**硬核科研向**\n告别繁琐绘图！免费开源本地化学工作台 Carbene 1.0.0 深度教程：Clar 芳香性、立体手性、机理推演与 56 万离线化合物库\n\n**教程 / 学生向**\n一个窗口画完有机、立体、反应与核化学？Carbene 1.0.0 保姆级教程（45 分钟 · 9 章 · 可跟练）\n\n**短标题（信息流 / 分享）**\n开源化学工作台 Carbene 1.0.0：45 分钟完整教程\n\n**YouTube / 国际传播双语**\nCarbene 1.0.0 Full Tutorial (45 Min) | Open-Source Local-First Chemistry Workbench: 2D/3D Drawing, Clar π-Systems, Stereochemistry & Nuclear Lab",
        "---",
        "## 二、视频简介（B 站 / 综合首发 · 可直接粘贴）\n\n" + desc_cn,
        "---",
        "## 三、标签（B 站 / 抖音 / 小红书）\n\n" + tags,
        "---",
        "## 四、置顶评论\n\n" + pinned,
        "---",
        "## 五、YouTube 国际版\n\n**Title**\nCarbene 1.0.0 Full Tutorial (45 Min) | Open-Source Local-First Chemistry Workbench: 2D/3D Drawing, Clar π-Systems, Stereochemistry & Nuclear Lab\n\n**Description**\n" + desc_en + "\n\n**Tags**\nCarbene, open source chemistry software, chemistry workbench, 2D structure drawing, Clar sextet, aromaticity, delocalized pi system, stereochemistry CIP, R/S E/Z P/M, reaction prediction, solvent safety, nuclear chemistry, decay chain, Ir-192, Co-60, Tc-99m, offline compound library, cheminformatics, computational chemistry tutorial, AGPL",
        "---",
        md,
    ])
    (OUT / "发布文案.md").write_text(md_full, encoding="utf-8")

    # ---------- player ----------
    chapters_js = []
    for ch in chapters_full:
        co = next(c for c in timeline["chapters"] if c["chapter"] == ch["chapter"])
        chapters_js.append({"no": ch["chapter"], "title": "开篇引入" if ch["chapter"] == 0 else ch["title"], "start": co["startSec"], "end": co["endSec"],
                            "shots": [{"t": shot_by_id[s["id"]]["startSec"], "title": s["title"]} for s in ch["shots"]]})
    chapters_json = json.dumps(chapters_js, ensure_ascii=False)
    player = (HERE / "player_template.html").read_text(encoding="utf-8").replace("__CHAPTERS__", chapters_json)
    (OUT / "Carbene-v1.0.0-tutorial-player.html").write_text(player, encoding="utf-8")
    print("Release kit generated in", OUT)


if __name__ == "__main__":
    main()
