# Carbene 1.0.0 45 分钟完整教程 · 视频生成管线

本目录把 **Carbene 1.0.0 的功能与算法** 渲染成一条 45:00、1920×1080、24 fps 的中文旁白教程，输出到工作区 `D:\Carbene\tutorial_video\`。

## 成片规格

- 时长 **45:00.000**（2700 s / 64,800 帧 @ 24 fps），H.264 High / yuv420p / TV range / BT.709 + AAC 192 kbps 48 kHz stereo
- 结构：Hero 4 s → Montage 14 s → 9 个章节过场（2 s）→ 57 个讲解镜头（~18–70 s）→ 片尾；第 9 章片尾卡即总结
- 画面：Bauhaus 学术极简（米白 #F7F5F0、炭黑 #1B1A18、茜红 #C8231B、钴蓝 #1446A0）；真实截图 / 界面局部 + 自绘 SVG 原理图
- 声音：Microsoft Edge TTS `zh-CN-YunxiNeural` 中文旁白（内容驱动，按章微调语速）+ 既有 `docs/promo/bgm.mp3` 侧链闪避配乐
- 字幕：逐镜头 ASS 烧录（微软雅黑 40 px 圆角深底）+ 外挂 SRT 835 条
- 素材：`docs/assets/screenshot-*.png`（v1.0.0 最新截图）、`docs/promo/frames/*.png`（实机工作台帧）；不修改 Carbene 源码

> **定位说明**：本片是“图文动画精讲版”，用真实软件截图 / 局部裁切 + Ken Burns 缓推 + 自绘原理动画完成讲解，并非 1:1 桌面录屏。真实录屏动作片段见既有 `D:\Carbene\Carbene-v1.0.0-promo-1080p.mp4` 与 `scripts/promo_video/`。如需下一版做成全实机录屏，可直接沿用本目录的 `content/*.json` 旁白与时间轴，只替换 plating 层。

## 目录与流程

```
content/00_prologue.json … 09_export_outro.json   # 分镜：标题 / 旁白 / 字幕文本 / 卡片 / 布局 / 配图
build_timeline.py     # 1) edge-tts 逐镜头合成 + word boundaries；2) 精确对齐每章 targetSec；3) 生成 timeline.json、每镜头 ASS、全局 SRT
plate.html/.css/.js   # 2) 1920×1080 版式引擎（16 种布局：screen / full / split / diagram / zoom / layout_map / formula_flow / cip / solvent_gate / decay_board / export_cards / pain / features / roadmap / particles / pi_compare / outro）
anim.html             # 3) Hero / 章节过场 / Montage 的逐帧 CSS/JS 时间线
render_plates.mjs     # 2) Edge headless + CDP 批量截图（2400×1350 PNG，@1.25x）+ 16:9 / 4:3 封面
render_anims.mjs      # 3) 逐帧导出 Hero / 9 个 Bumper / Montage，再 ffmpeg 编码（BT.709 TV range）
build_audio.py        # 4) 48 kHz 精确采样拼装旁白轨、静音占位、浮点增益、BGM 侧链闪避、限幅 → master.wav
render_video.mjs      # 5) 逐镜头 zoompan + ASS 烧录 → 片段；concat 流拷贝 → video_track；mux master.wav → 成片
make_release.py       # 6) SRT / 封面 / 发布文案 / 离线播放页
player_template.html  # 离线播放页模板（章节点按时间跳转、上次进度续播）
```

构建产物在 `D:\Carbene\.tutorial-build\`（可整目录删除后重跑）。

## 一键重跑（PowerShell，需要完整本机权限以启动 Edge headless）

```powershell
cd D:\Carbene\project\carbene
python scripts/tutorial_video/build_timeline.py       # 改过 content 或需重配 TTS 时；已缓存则秒过
node   scripts/tutorial_video/render_plates.mjs       # ~40 s
node   scripts/tutorial_video/render_anims.mjs        # ~70 s
python scripts/tutorial_video/build_audio.py          # ~40 s
node   scripts/tutorial_video/render_video.mjs --jobs 4   # 逐镜头 ~3 min + 拼接 + mux
python scripts/tutorial_video/make_release.py         # 发布包
```

依赖：Windows + Microsoft Edge、Node ≥ 22、Python ≥ 3.12（Pillow 用于检查脚本，非必须）、`pip install edge-tts`、ffmpeg（脚本默认发现 `C:\Program Files (x86)\FormatFactory\ffmpeg.exe`，可改 `FFMPEG` 常量）。

## 时间轴机制（必须刚好 45:00）

1. 每个 `content/*.json` 有 `targetSec`（150/210/300/330/390/330/270/300/270/150 s，合计 2700 s）与 `rate`（TTS 语速，当前 +10% ~ +19%）。
2. `build_timeline.py` 给每镜头预留 0.35 s 入点 + 0.55 s 尾点，其余空白（slack）按帧均分给同章镜头；若某章音频超出，直接报错提示提高 rate 或删减文本。
3. 每个镜头 = N 帧整；旁白从 `lead` 开始，ASS 字幕与该镜头旁白同起点。`build_audio.py` 按同一帧数放置旁白 / 静音，所以音画与字幕帧级对齐。
4. 修改 `text` 后重新跑 `build_timeline.py`：只对变更镜头重配 TTS（`key` 为 `voiceText+rate+voice+pitch+volume` 的 SHA-1），完成后 `--no-tts` 可离线重算时间轴。

## 内容口径（已与 1.0.0 仓库/代码对齐）

- 离线库：**567,468** 条去重物质、10,000+ 核心精选；只在桌面端 / 便携包离线；Web 端在线检索。
- 结构简式直译：`CH₂CH=CHCH=CHCH=CH₂⁺ → [CH2+]C=CC=CC=C`（`condensedFormula.ts`）。
- Clar / 开壳预言：`delocalizedPi.ts`：二分图 + Tarjan 桥边门控；齐齐巴宾烃 4→6 六隅体；线性并苯 n≥7；C₆₀ 闭壳 0 自由基误报。
- 3D 芳香圆环：`delocalizedPi3D.ts`：环中心 + Newell 平面；开放链 1:1 虚线圆柱；开壳红球。
- 立体化学：`chemSanitizer.ts`：R/S、伪手性小写 r/s、E/Z、P/M 可同时显示。
- 多相态安全门控：`propertyReactivityEngine.ts`（三环庚烷 + O₂ → neat；硬禁用 toluene / THF / 醇 / DMSO / DMF）。
- 核素：`nuclearChemEngine.ts`：¹⁹²Ir → ¹⁹²Pt + e⁻ + ν̄ₑ + γ（Q = +1.460 MeV）；⁶⁰Co → ⁶⁰Ni + e⁻ + ν̄ₑ + 2γ（1.173 / 1.332 MeV）；⁹⁹ᵐTc → ⁹⁹Tc + γ（IT，140.5 keV）；γ 光子为独立产物节点；亚原子粒子独立 3D 渲染。
- 免责：自动推演与溶剂推荐不能替代 MSDS、机构安全规范与人工复核。

## 设计 / 动效组件

- 章节卡片过场（9 次）；Hero 与 Montage 快闪（8 段 × 1.75 s）；圆角钴蓝放大镜（Zoom Loupe）在 c3s2 / c3s4 / c4s2；按键胶囊 HUD（c1s2 / c1s4 / c5s6 / c6s4）；化学原理浮动卡片（Concept Card，遍布各章）；Before / After 对比（c6s2 的 3D 离域对比、c3s3、c4s6、c8s4）。
- 未包含：真实鼠标轨迹 / 点击涟漪录屏、1.2 s 自动滑动 Wipe 条（当前为分屏或并列对比）。如后续补录，建议直接录制 2K 60 fps 实机，再按 `timeline.json` 的章节帧区间替换对应 plate 片段。

## v2 修订：开放锯齿链离域弧新标准（2026-12-25）

- **源码口径**：对齐 e9b5c2c（开放锯齿链保留完整内切弧 + 相邻弧端点单条直线直连）、662e6e4（取消尖角折点 / 延长切线 / 外绕弧）与 a794a32（[6]helicene 2D 粗键与前后遮挡）。
- **官方素材重拍**：用最新源码重新 `node scripts/copy-ocl-resources.mjs`、`node node_modules/typescript/bin/tsc --noEmit`、`node node_modules/vite/bin/vite.js build`，再跑官方 `node scripts/capture-readme-screenshots.mjs` 刷新 `docs/assets/`（`npm run build` 在本机被 npm 运行时 shim 拦截，直接调 Node 才成功）。
- **c2s5 重做**：旁白重写（+55 字，ch2 语速从 +11% 调到 +16%，仍精确 06:00–11:00）；新镜头标题「高光：结构简式直译 + 开放锯齿链新标准」；左侧用最新 `screenshot-clar-deloc-v100.png` 的 `CH₂CH=CHCH=CHCH=CH₂⁺` 实机卡，右侧新增 **ARC STANDARD 卡**：`R = L/(2cos(α/2)) · a = R sin(α/2) · r = a − 0.2L̄`，并写明“凹拐点补成完整多边形取内切圆 → 完整 120° 弧（非 60° 残弧）→ 相邻弧端点单条直线直连，越过中间凸顶点；零延长切线 / 零外绕弧 / 零多余折点”。c5s3 的 E/Z 页同样换用新锯齿链实机裁切。
- **受影响镜头全部重渲**：所有 plate（2400×1350）→ Montage（Hero/Bumper 不变）→ 逐镜头 clip → video_track → 新 master.wav → 成片 → SRT / 封面 / 文案。
- **六螺烯残留问题（重要）**：重拍后的官方 `screenshot-stereo-3d-pi.png` 卡片与右栏仍显示 `C26H20` / `MW 332.45`（与 [6]helicene 应为 C26H16 不符；`MoleculeSvg` 的 2D 粗键与前后遮挡已修复，但整屏图里的分子式/标题元数据仍错）。因此成片内 **不再使用这张整屏图**：c5s1 / c5s5 改为 split 布局（官方 `clar` 六螺烯裁切 + 官方 3D 视口裁切），c4s5 改用 `node2d` 编辑器实机图，c6s1 改用 `node3d` 实机图；全片不再出现 `C26H20` 字样。若官方后续把该整屏图修正为 C26H16，可把上述 4 个镜头的 media 恢复为 `stereo` 后按第 1–5 步重跑。

## 视觉自检

`.tutorial-build/contact_plates.py`、`contact_anim.py`、`final_check2.py` 为制作期抽帧 / 接触表 / 音量校验脚本，可按需复用或忽略。
