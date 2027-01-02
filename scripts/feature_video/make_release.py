#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generate release kit into <outputDir>:
  - subtitles.srt
  - chapters.json
  - player.html (offline chapter-jump HTML5 player)
  - 发布文案.md (title, description, chapter timestamps, platform notes)
"""
from __future__ import annotations
import argparse
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def fmt_ts(sec: float) -> str:
    m, s = divmod(int(round(sec)), 60)
    return f"{m:02d}:{s:02d}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=str(HERE / "project.json"))
    args = ap.parse_args()

    proj = json.loads(Path(args.config).read_text(encoding="utf-8"))
    build = Path(proj["paths"]["buildDir"])
    out = Path(proj["paths"]["outputDir"])
    out.mkdir(parents=True, exist_ok=True)
    tl = json.loads((build / "timeline.json").read_text(encoding="utf-8"))
    v = proj["version"]
    mp4_name = f"{proj['paths']['outputName']}.mp4"

    # Copy SRT
    srt_src = build / "subtitles.srt"
    if srt_src.exists():
        shutil.copy2(srt_src, out / "subtitles.srt")

    # Export chapters.json
    chapters_out = out / "chapters.json"
    chapters_out.write_text(json.dumps({
        "version": v,
        "video": mp4_name,
        "totalSec": tl["totalSec"],
        "totalFormatted": fmt_ts(tl["totalSec"]),
        "chapters": tl["chapters"],
    }, ensure_ascii=False, indent=2), encoding="utf-8")

    # Build offline HTML5 chapter player
    tpl = (HERE / "player_template.html").read_text(encoding="utf-8")
    html = (
        tpl.replace("__TITLE__", f"Carbene v{v} 全功能实机指南")
        .replace("__VIDEO_FILE__", mp4_name)
        .replace("__VERSION__", v)
        .replace("__CHAPTERS_JSON__", json.dumps(tl["chapters"], ensure_ascii=False))
        .replace("__TOTAL_FMT__", fmt_ts(tl["totalSec"]))
    )
    (out / "player.html").write_text(html, encoding="utf-8")

    # Build 发布文案.md
    lines = [
        f"# Carbene v{v} 全功能实机深度指南 · 发布文案",
        "",
        "## 推荐标题",
        f"- 开源免费、全离线可用！30+ 分钟深度玩转本地化学实验室——Carbene v{v} 全功能实机指南",
        "",
        "## 简介",
        f"无需联网订阅，在屏幕中完整运行化学实验与理论计算！本视频以实机操作画面为主，搭配原理与实测基准动画，带大家从零到精通开源化学实验室 Carbene v{v}（总时长 {fmt_ts(tl['totalSec'])}，1080p）。",
        "",
        "【核心亮点】",
        f"- 内置 {proj['stats']['substances']} 离线物质库、{proj['stats']['templates']} 反应模板与纯 Rust 计算内核 chem-core（{proj['stats']['rustLoc']} 行，0 unwrap）",
        "- 符合 IUPAC GR-2.3 规范的超原子缩写、广义 Clar 大派键与居中 k Πₘⁿ 标注",
        "- SCC-EHT 量子分子轨道、Wiberg 键级、Klopman-Salem 前线轨道反应配对",
        "- 水相 GEM 溶剂储库 + 氧化还原前置门控 + ADCR 反应自动探索",
        f"- 教材反应基准 BENCH_PDF {proj['stats']['benchPdfBefore']} → {proj['stats']['benchPdfAfter']}（118/121），v1.4.0 基准 {proj['stats']['benchV140']}，v1.5.0 基准 {proj['stats']['benchV150']}",
        "- 宏观实验模拟、逆合成规划、核化学 Bateman 衰变链、118 元素周期表、XRD 与相图",
        "",
        "【在线体验与开源地址】",
        f"- Web Demo（即开即用，无需安装）：{proj['webUrl']}",
        f"- GitHub 仓库与发行版下载：{proj['repoUrl']}",
        f"- 开源协议：{proj['license']}",
        "",
        "【章节时间轴】",
        "00:00 开场动画与实机亮点抢先看",
    ]
    for ch in tl["chapters"]:
        lines.append(f"{fmt_ts(ch['startSec'])} {ch['no']} {ch['title']}")
    lines += [
        "",
        "【全平台支持】",
        "Windows（Lite / Standard / Extended 三档可选）· macOS · Linux · Android · Web Demo",
        "",
        "【安全声明】",
        "所有模拟结果仅用于学习探索与实验前初步辅助参考；涉及强氧化剂、有毒气体或剧烈放热体系时，请严格以权威文献、SDS 与专业指导为准。",
        "",
        "【推荐标签】",
        "Carbene, 化学软件, 开源软件, 计算化学, 有机化学, 无机化学, 分子轨道, 化学实验, Rust, 科研工具",
    ]
    (out / "发布文案.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Release kit generated in: {out}", flush=True)


if __name__ == "__main__":
    main()
