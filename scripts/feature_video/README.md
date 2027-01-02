# Carbene 可复用实机长视频模板（`scripts/feature_video/`）

一套配置驱动、零 npm 第三方依赖的长时长（30–60 分钟）功能介绍视频生成模板。以 **真实 `dist/` 实机录屏为主**，搭配统一风格的动态片头、章节转场、亮点蒙太奇、原理/基准展板、中文配音（`edge-tts`）、自适应压低背景音乐、硬烧字幕与离线章节播放器。

## 目录结构

| 文件 | 作用 |
| --- | --- |
| `project.json` | 唯一配置源：版本号、分辨率、配音、BGM、配色、关键数据指标、路径与禁用词表 |
| `content/*.json` | 10 章声明式分镜脚本（每章含 `bumper` 转场与 `shots[]` 旁白、`live`/`plate` 模式与 `recipe`） |
| `build_timeline.py` | 校验禁用词 → `edge-tts` 语音合成（SHA-1 缓存）→ 精确帧数 `timeline.json` → `subs/*.ass` & `subtitles.srt` |
| `capture_live.mjs` | Node 22 + Headless Edge CDP 实机录制器（矢量光标、平滑贝塞尔移动、点击波纹、左上角毛玻璃标题条、按键提示） |
| `live_recipes.mjs` | 实机操作脚本集合（对应 `content/*.json` 中的 `recipe` 字段） |
| `anim.html` / `render_anims.mjs` | 动态片头 Hero、章节 Bumper 与 8 格实机亮点 Montage |
| `plate.html` / `plate.css` / `plate.js` / `render_plates.mjs` | 架构、发行版、渲染规范、量子内核、实测基准、片尾展板，以及 `16:9` / `4:3` 浅色封面 |
| `build_audio.py` | 48 kHz 立体声采样精确对齐人声轨 + 循环 BGM 侧链压低混音 |
| `render_video.mjs` | 1:1 像素硬烧字幕 + 无损拼接 + AAC 192 kbps faststart 混流 |
| `make_release.py` / `player_template.html` | 生成 `subtitles.srt`、`chapters.json`、离线章节跳转 `player.html` 与 `发布文案.md` |
| `verify_video.mjs` | 校验时长、分辨率、编码、色域、响度、禁用词，并导出 20 帧 QC 拼图 |
| `run_all.mjs` | 一键串联全部 8 个步骤 |

## 如何复用于未来新版本（如 v1.6.0 / v2.0.0）

1. 先构建最新的前端产物：
   ```powershell
   node node_modules/vite/bin/vite.js build
   ```
2. 编辑 `scripts/feature_video/project.json`：
   - 更新 `version`、`releaseDate`、`paths.outputDir`、`paths.outputName`
   - 更新 `stats` 中最新物质数、代码行数、测试结果与基准分数
3. 更新 `content/*.json` 中对应章节的文案（仅改动文本的分镜会复用未变更的语音缓存）；如需新增实机画面，在 `live_recipes.mjs` 中补充同名函数即可。
4. 一键生成新版长视频与全套发布物料：
   ```powershell
   node scripts/feature_video/run_all.mjs
   ```
5. 如仅微调某几个实机镜头，可用增量重录：
   ```powershell
   node scripts/feature_video/capture_live.mjs --only c3s2,c6s4
   node scripts/feature_video/render_video.mjs
   node scripts/feature_video/verify_video.mjs
   ```

## 输出物料清单

- `Carbene-v<version>-feature-guide-1080p.mp4`（1920×1080，24 fps，H.264 BT.709，AAC 192 kbps 48 kHz）
- `cover_16x9.png`（1920×1080）与 `cover_4x3.png`（1440×1080）
- `subtitles.srt`、`chapters.json`、`player.html`、`发布文案.md`
