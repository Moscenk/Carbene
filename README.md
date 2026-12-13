<div align="center">

<img src="public/carbene-logo.svg" alt="Carbene logo" width="128" height="128" />

# Carbene

**一款本地运行的开源化学画图与分析桌面工作台**  
2D 结构式绘制与反应推演 · 3D 构象与量子计算 · 波谱/百科/AI 辅助

[![CI](https://github.com/Moscenk/Carbene/actions/workflows/ci.yml/badge.svg)](https://github.com/Moscenk/Carbene/actions/workflows/ci.yml)
[![Web Demo](https://img.shields.io/badge/Web%20Demo-在线试玩-0ea5e9?logo=githubpages&logoColor=white)](https://moscenk.github.io/Carbene/)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Rust + TypeScript](https://img.shields.io/badge/Stack-Rust%20%2B%20TypeScript-B7410E?logo=rust&logoColor=white)](crates/chem-core)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)]()

**[🚀 免下载在线试玩（Web Demo）](https://moscenk.github.io/Carbene/)** · *[中文](#中文) · [English](#english)*

</div>

---

> **Logo 的由来**：图标是按真实键角绘制的三线态亚甲基（`:CH₂`），两条 C–H 键夹角精确为 **$133.7^\circ$**（实验测得的 $\tilde{X}\,^3B_1$ 基态平衡键角）。项目取名 Carbene（卡宾），代表它既能画常见有机分子，也能直接处理自由基、卡宾与过渡金属配合物。

![Carbene v0.5.0 workbench: Singlet :CCl₂ vs Triplet :CH₂ multi-reactant canvas with dashed intermediates and 3D viewer](docs/assets/screenshot-carbene-route.png)

---

<a id="中文"></a>

## 中文

### Carbene 能做什么？

Carbene 把**画分子、查物性、推机理、算投料、看 3D 与波谱**放进同一个窗口，默认完全在本地运行、不强制联网、不绑定云账号。

你可以像用绿色软件一样直接双击运行 `Carbene.exe`（所有数据都保存在同级 `data/` 目录里），也可以点开上面的 **Web Demo** 在浏览器里直接试用大部分功能。

### 核心功能

#### 1. 2D 化学绘图与弯箭头反应推演
- **教材级 2D 排版**：自动处理环系正多边形、端基杂原子左右翻转（`HO–` / `–OH`）、链内杂原子垂直堆叠氢（如 `R–NH–R` 不再出现“键指着 H”的错位）、以及精确键线裁剪。
- **三维笼状与桥环自动等轴测投影**：金刚烷、金刚烷胺、立方烷、降冰片烷、双环[2.2.2]辛烷、棱柱烷等自动按教材 3D 立体视角排布，交叉化学键自动带白色纵深断口。
- **标签自动避碰与手性检查**：电荷、`(R)/(S)` 手性标注、氢键供受体标注自动避开化学键；外消旋体不会误标单一构型。
- **弯箭头推演产物**：在同一张图上画双电子弯箭头（`2e`）或单电子自由基鱼钩（`1e`），按 `Enter` 自动结算断键、成键、形式电荷并生成产物节点。支持完整 118 种元素，过渡金属配合物不会被八隅体规则误拦。
- **模板贴附与并环**：内置 **170+ 结构模板**（芳环、杂环、桥环、保护基、配体、常见药物），支持直接插入节点，也支持像 ChemDraw 一样点原子挂载、点化学键并环。

#### 2. 多反应物合成画布、直接拖拽推演与教材级机理图谱（v0.5.0 全新升级）
- **显式多反应物与教材级方程式**：画布原生支持 `A + B ⟶ [中间体] ⟶ C + D` 超边方程、单向 / 可逆（`⇌`）/ 共振（`↔`）/ 逆合成（`⇒`）箭头、以及自动分层排版（零重叠）。无法稳定存在的活性中间体（如 `:CCl₂`、`:CH₂`、`[Cl₃C⁻]`、`[1,3-双自由基]`）自动以**虚线边框 + `[ ⋯ ]` 方括号 + 自旋徽标**区分，过渡态标注 `[ ⋯ ]‡`。
- **像沙盒一样直接操作卡片**：
  - **直接拖卡碰撞混合**：把一张物质卡片拖到另一张卡片上松手，立即触发跨领域反应自动推演（卡宾 / 自由基 / 经典有机 / 无机路易斯酸碱 / 配合物取代 / 氧化还原）并弹出分步机理图谱；
  - **直接拉线与加入共反应物**：从卡片右侧端口拖出实时连线到另一张卡片即可建 `A → B`，把卡片或端口拖放到任意已有反应箭头上即可直接合并为共反应物（`+`）；单击右侧端口快捷延伸下一步。
- **内置 Carbene 旗舰教学关 & 13 套分步机理图谱**：首次打开为空白画布，可一键加载「单线态 `:CCl₂`（2e 协同）vs 三线态 `:CH₂`（133.7° · 1e 自由基 Skell 对照）」旗舰教学关，并在反应箭头上点击 **`图谱 ▾`** 逐帧查看带语义几何锚定（`2e` 红实头弯箭头 / `1e` 橙半钩鱼钩 / 外切孤对电子）的 13 套教材级分步机理图谱，或一键在右侧 3D 窗口播放反应过程动画。
- **投料收率级联与 189+ 机理查表**：底部投料栏实时联动整条多步路线，改动起始克数或任意一步收率，下游摩尔数和理论产量自动刷新；每条反应边同时提供 189+ 条有机反应机理查表与同锅试剂安全检查（如拦截 `NaOH + PCl₃`、`H₂O + LiAlH₄` 等危险组合）。

![Textbook 2e polar mechanism atlas: CHCl₃ + HO⁻ → :CCl₂](docs/assets/screenshot-mechanism-atlas.png)

![Textbook 1e radical fish-hook atlas: Triplet :CH₂ Skell hypothesis](docs/assets/screenshot-triplet-atlas.png)

#### 3. 3D 构象、轨道与本地量子计算
- **实时 3D 构象**：自动生成经 MMFF94s 力场优化的 3D 结构，支持球棍 / 填充 / 棒状、范德华 / 极性表面、真实键长测量与前线轨道（HOMO / LUMO）体积等值面显示。
- **内置 GFN2-xTB 对接**：将开源 `xtb` 放进 `data/binaries/xtb/` 后，右侧 3D 面板即可一键运行 **GFN2-xTB 构象优化、福井指数热图（`f⁻` / `f⁺`）与 Hessian 分子振动动画**。
- **ORCA / Gaussian 工作流**：支持一键导出 ORCA `.inp` 和 Gaussian `.gjf` 输入文件，也支持直接拖入算好的 `.cube` 轨道文件或 `.out` 频率文件进行 3D 可视化（若本机已安装 ORCA 也可直接调用）。

#### 4. 波谱、物化与生物大分子工具
- **波谱联动**：预测 ¹H NMR、¹³C NMR（支持 `CDCl₃` / `DMSO-d₆` / `D₂O` 溶剂切换与 HOSE 码归属）和 IR 红外谱图；鼠标悬停或点击谱峰，左侧 2D 分子图对应原子会同步高亮。
- **理化与无机物化**：实时计算分子式、精确质量、LogP / TPSA / 可旋转键、离线 IUPAC 命名、Hückel 分子轨道、配合物晶体场（CFT）颜色与分裂能、酸碱滴定曲线与氢原子波函数截面。
- **多肽与核酸构建**：输入 `pep:AGFV`、`dna:ATGC` 或 `rna:AUGC` 直接生成结构，并给出分子量、等电点 pI 或解链温度 $T_m$。
- **结构式识图（OCSR）**：拖入或粘贴论文截图、教材图片，经视觉模型识别并校验价键后转为可编辑的 2D 分子。

#### 5. 离线化学物质百科 + 万级 SQLite 数据库 + PubChem 联网补全
- **内置精选库**：随程序自带 **316+ 种**高频溶剂、酸碱、氧化还原剂、催化剂、有机原料与药物的详细物性（CAS、熔沸点、密度、pKa、溶解性、GHS 危害与实验安全提示）。
- **万级离线 SQLite 扩展库**：桌面端支持读取 `data/kb/substances.sqlite`（SQLite FTS5 全文检索）。运行仓库自带的 [`scripts/build-substances-sqlite.py`](scripts/build-substances-sqlite.py) 可一键从 **Wikidata CC0** 生成包含 **1.58 万+ 条中英文名称 + CAS + SMILES** 的离线库（约 8.8 MB），离线查 `金刚烷胺`、`立方烷`、`青蒿素`、`紫杉醇` 均为瞬间命中。
- **联网兜底**：离线未收录的冷门物质自动查 PubChem（覆盖 1.19 亿化合物），中文名自动经 Wikidata 映射为英文名/CAS，并顺带拉取 PubChem GHS 危害摘要。

#### 6. AI 化学副驾驶（支持本地模型与自定义 API）
- 不内置任何私有 Key；未配置模型时可使用内置本地分析。
- 内置 4 个精简预设：**Gemini**、**DeepSeek**、**Qwen 本地**、**用户自定义（支持 API / 本地双模式）**，支持拉取模型列表、自由增删自定义配置，以及展示模型的思考过程（`<think>` / `reasoning_content`）。
- 模型回答前可**自动调用本地只读工具**查询物质百科、189+ 反应机理库和试剂安全；需要修改或写入画布时，AI 原生支持输出**多反应物 `+` 超边、虚线方括号 `[⋯]` 中间体 / `[⋯]‡` 过渡态、自旋态标签、可逆箭头与绑定内置教材机理图谱**并自动分层排版，且默认需经你**人工确认**（或手动开启自动写入），避免画布被乱改。

#### 7. 科研导出与绿色便携体验
- 支持导出高 DPI PNG、**Smart-PNG**（内嵌分子数据，贴进 Word/PPT 后拖回软件还能继续编辑）、ACS 风格 SVG、离线 LaTeX `\chemfig` 代码、V2000 `.mol`、多分子 `.sdf` 批量筛选表和 `.chemdoc` 项目文件。
- 默认采用护眼**电纸书暖纸配色**，内置 5 套主题与自定义调色板。
- **绿色便携**：桌面版默认在 `Carbene.exe` 同级自动创建 `data/` 目录保存项目、配置、离线库与可选计算引擎，拷走整个文件夹即可在其他电脑直接使用。

---

### 快速使用与扩展

| 功能 | 开箱可用？ | 说明 |
|---|---|---|
| 2D 绘图、弯箭头、3D 构象、波谱、百科、导出 | ✅ 开箱即用 | 零配置，离线可用 |
| 万级中文离线物质库（1.58 万+） | 可选数据包 | 运行 `python scripts/build-substances-sqlite.py --output data/kb/substances.sqlite` 生成 |
| GFN2-xTB 构象优化 / 福井热图 / 振动频率 | 需自备开源 `xtb` | 从 [grimme-lab/xtb](https://github.com/grimme-lab/xtb/releases) 下载解压到 `data/binaries/xtb/` 或加入 `PATH` |
| ORCA DFT 直跑 | 需自备学术 `orca` | 需自行注册下载，放入 `data/binaries/orca/` 或直接导出 `.inp` 文件 |
| OpenBabel 专有格式转换（`.cdx`/`.cif`） | 需自备 `obabel` | 放入 `PATH` 或在「导出 → 本地计算引擎」中指定路径 |
| 离线正向反应预测（ReactionT5） | 可选 Python 模块 | 默认关闭，需 Python 3.9+ 与 PyTorch，在应用内按需下载权重后纯离线运行 |
| AI 副驾驶 | 需自备模型 | 填写你自己的 OpenAI 兼容 API 或本地 Ollama / vLLM 地址 |

---

### 从源码构建与测试

**环境要求**：Node.js 18+、`pnpm`、Rust 工具链（Windows 需 MSVC Build Tools）。

```powershell
# 1. 运行 Rust 单元测试 + 前端测试与对比度检查
cargo test --workspace
pnpm test

# 2. 启动桌面开发模式
pnpm install
pnpm tauri dev

# 3. 打包桌面版
pnpm tauri build
```

> **提示**：若只想直接编译单个便携版 `carbene.exe`，先执行 `pnpm build` 生成 `dist/`，再执行：
> `cargo build --release -p carbene --features custom-protocol`

### 开源协议

本项目基于 **GNU Affero General Public License v3.0（AGPL-3.0）** 开源，详见 [LICENSE](LICENSE) 与 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

---

<a id="english"></a>

## English

### What is Carbene?

Carbene is an open-source, **local-first desktop chemistry workbench** built with Tauri v2, Rust, React/TypeScript, OpenChemLib-JS, and 3Dmol.js. It brings 2D structure drawing, curved-arrow mechanism reasoning, multi-step route stoichiometry, 3D conformers, spectroscopy, substance lookup, and optional quantum/AI tools into one clean workspace—with no mandatory cloud account or Python runtime.

Try the zero-download **[Web Demo](https://moscenk.github.io/Carbene/)** directly in your browser, or run the portable desktop build (`Carbene.exe`) which keeps all data in an adjacent `data/` folder.

### Key Features

- **2D Drawing & Curved-Arrow Mechanisms**: Textbook-grade skeletal rendering (proper heteroatom anchoring, vertical H stacking for in-chain `–NH–`, exact bond clipping, automatic collision-free atom badges), isometric 2D projections with crossing-bond depth breaks for 3D cages (adamantane, amantadine, cubane, norbornane, bicyclo[2.2.2]octane, prismane), `2e` curved arrows and `1e` radical fish-hooks powered by a Rust BE-matrix engine, and **170+ templates** with attach/ring-fusion support.
- **Multi-Reactant Canvas, Direct Card Interaction & Visual Mechanism Atlas (v0.5.0)**: Native `A + B ⟶ [Intermediate] ⟶ C + D` hyperedge equations with automatic layered layout, distinct **dashed borders + `[ ⋯ ]` / `[ ⋯ ]‡` brackets + spin badges** for unstable intermediates/transition states, and direct spatial gestures (drag a card onto another card to collide and auto-deduce reactions across organic/carbene/inorganic domains, drag a card or right-edge port handle onto an existing arrow to join as a `+` co-reactant, or drag port-to-card to connect). Includes a flagship **Singlet `:CCl₂` vs. Triplet `:CH₂` (133.7° Skell)** teaching canvas, **13 geometrically anchored textbook visual mechanism atlases** (`2e` curved arrows + `1e` radical fish-hooks + tangent lone pairs), 3D reaction trajectory playback, **189+ searchable mechanisms**, incompatible-reagent safety checks, and live cascading stoichiometry.
- **3D Conformers & Local Quantum Chemistry**: MMFF94s-minimized 3D conformers, HOMO/LUMO volumetric `.cube` orbitals, and direct integration with open-source **GFN2-xTB** (drop `xtb` into `data/binaries/xtb/` for geometry optimization, Fukui `f⁻`/`f⁺` heatmaps, and real Hessian vibrational mode animations). One-click ORCA `.inp` / Gaussian `.gjf` export and `.cube`/`.out` drag-and-drop import.
- **Spectroscopy, Descriptors & Biopolymers**: ¹H/¹³C NMR (HOSE codes + solvent switching + click-to-highlight atoms on the 2D canvas), IR, CIP `(R)/(S)` & `(E)/(Z)`, LogP/TPSA, Hückel MO, crystal field theory (CFT), titration curves, peptide/DNA/RNA sequence builders (`pep:AGFV`, `dna:ATGC`), and OCSR image-to-structure recognition.
- **Offline Substance Database + PubChem Fallback**: Ships with **316+ curated lab reagents** (CAS, mp/bp, pKa, solubility, GHS safety notes), supports a local **SQLite FTS5** database (`data/kb/substances.sqlite` — build a **15,800+ compound** CC0 Wikidata bilingual DB in ~8.8 MB via [`scripts/build-substances-sqlite.py`](scripts/build-substances-sqlite.py)), and falls back online to PubChem + GHS summaries (with automatic Chinese→English/CAS resolution via Wikidata).
- **AI Chemistry Copilot**: Zero hardcoded keys; connects to Gemini, DeepSeek, local Ollama/vLLM, or any OpenAI-compatible endpoint. Supports reasoning/thinking trace display, automatic read-only KB tool calls, and human-approved canvas writes with full support for multi-reactant `+` hyperedges, `[⋯]` intermediates, spin labels, arrow styles, visual atlas links, and auto-layout.
- **Publication Export & Portable Layout**: High-DPI PNG, reversible **Smart-PNG** (drag exported PNG back to edit), ACS SVG, offline LaTeX `\chemfig`, V2000 `.mol`, multi-molecule `.sdf` screening table, and `.chemdoc` projects.

### Build & Test

```powershell
cargo test --workspace
pnpm test
pnpm install
pnpm tauri dev
pnpm tauri build
```

### License

Released under **AGPL-3.0**. See [LICENSE](LICENSE) and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
