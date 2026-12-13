<div align="center">

<img src="public/carbene-logo.svg" alt="Carbene logo" width="128" height="128" />

# Carbene

**A local-first, offline-capable desktop chemistry workbench**  
Rust `chem-core` BE-matrix engine · React/TypeScript 2D editor & chemistry labs · Real-time 3D conformers

[![CI](https://github.com/Moscenk/Carbene/actions/workflows/ci.yml/badge.svg)](https://github.com/Moscenk/Carbene/actions/workflows/ci.yml)
[![Web Demo](https://img.shields.io/badge/Web%20Demo-Try%20Online-0ea5e9?logo=githubpages&logoColor=white)](https://moscenk.github.io/Carbene/)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![Rust + TypeScript](https://img.shields.io/badge/Stack-Rust%20%2B%20TypeScript-B7410E?logo=rust&logoColor=white)](crates/chem-core)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)]()

**[🚀 零下载在线试玩（Web Demo）](https://moscenk.github.io/Carbene/)** · *[中文](#中文) · [English](#english)*

</div>

---

> **The logo is not decoration.** It is a triplet methylene (:CH₂) drawn to scale: the two C–H bonds
> sit at exactly **$133.7^\circ$**, the experimentally determined $\tilde{X}\,^3B_1$ equilibrium bond angle
> of the simplest carbene — a divalent carbon with an unfilled p orbital. The project takes its name
> from the species its engine is built to reason about.

![Carbene workbench](docs/assets/screenshot-epaper.png)

---

<a id="中文"></a>

## 中文

### 这是什么

Carbene 是一个**完全本地运行、可离线使用**的桌面化学工作台。它把「画分子」与「推机理」放进同一块无限画布：你在左侧画出反应物，用弯箭头描述电子如何迁移，引擎在右侧把真实产物「长」出来，并把整条多步合成路线的投料与收率串成可实时重算的 DAG。

底层化学内核（`crates/chem-core`）——弯箭头电子推演、化合价诊断、当量级联、格式解析与导出——由 **Rust 实现（无 C++ FFI / RDKit 绑定）**；交互界面、2D/3D 可视化以及本科化学实验室引擎（量子/波谱/晶体场/滴定/反应沙盒）由 **TypeScript / React**（配合 OpenChemLib-JS 与 3Dmol.js）实现，全部开箱离线运行，不强制依赖 Python 或外网。

### 核心亮点

#### 可计算无限合成画布（Reactive Synthesis DAG）

多步反应节点可自由拖拽、连线。修改起始投料的克数，或调整任意单步收率，下游所有步骤的摩尔数与理论产量会在 **< 1 ms** 内级联重算——基于 Kahn 拓扑排序的当量与收率引擎，不是近似估算。

提交一组弯箭头后，产物会作为**真实节点**生长到画布右侧，并带出一条可继续编辑的反应边。

#### 语义化弯箭头引擎（Rust `chem-core` BE-Matrix）

整数电子数 Ugi BE 矩阵求解器，同一套矩阵同时支持两类箭头：

- **`2e` 弯箭头**：孤对电子 / 成键电子对迁移
- **`1e` 自由基鱼钩**：单电子转移

引擎自动完成断键、成键与形式电荷更新，并进行电子守恒校验。非法操作会被明确拒绝（电子来源不足、鱼钩未成对结算、残留奇数成键电子等）。

价态诊断分级处理：第二周期严格八隅体校验（超限即报错），第三周期及以上超价态给温和提示，d 区过渡金属（`Au`、`Co`、`Pd`、`Pt` 等）自动切换到配位数与 18 电子参考模式，不会误拦配合物绘制。

#### 2D 教材级绘图规范（IUPAC 2008 / ACS 1996）

- **几何守恒**：环系原子按正多边形求解布局，键长与环内角严格一致（六元环 6 条键等长、内角 120°）；弯箭头推演只改变成键关系、不破坏既有几何。
- **杂原子精准锚定与链内 H 垂直堆叠**：重原子（O、N、S、P、Cl 等）始终严格锚定于成键交点；碳链或环内多键杂原子（如仲胺 `R–NH–R`、酰胺 `–C(=O)–NH–R'`、吡咯/哌啶）的隐式氢自动垂直堆叠在开角外侧（峰顶向上、谷底向下），彻底避免“化学键指向 H”的视觉误导；端基杂原子自动左右翻转（`HO–` / `–OH`、`H₂N–` / `–NH₂`）并使用规范化学下标；累积二烯中心碳（`=C=`）显式标出 `C`。
- **精确键线裁剪（Bond Clipping）**：实时 2D 画布与导出 ACS SVG（Rust / TS 双端一致）均按重原子外接矩形精确裁剪单/双/三键与立体键端点，键线止于字母外缘不刺穿文字。

![Curved-arrow mechanism editor](docs/assets/screenshot-mechanism.png)

#### 试剂安全体检（纯本地确定性）

在调用任何模型之前，先把常见中英文试剂名规范为 SMILES，并拦截**明显会同锅自毁或剧烈放热**的组合（如 `NaOH` + `PCl₃`、`H₂O` + `LiAlH₄`），给出严重度、原因与替代建议。全部为本地查表逻辑，零联网、毫秒级。

#### 3D 构象强制收敛（MMFF94s）

3D 构象生成后**强制通过 MMFF94s 力场收敛**，不会静默降级为未优化坐标或伪装成 3D 的 2D 平面。若体系超出经典力场参数范围，会明确提示，而不是给出误导性的几何。

同时提供重金属-重原子键长量测叠层，便于直观核对构象质量。

#### 主画布内联反应机理查表与真实产物转化（24 条本地机理知识库）

反应沙盒已直接融合进无限画布的每一条反应箭头：点击箭头上的 **`机理 ▾`** 即可在画布原位调整试剂、温度（250–500 K）、溶剂与热/光（Δ / hν）模式，实时检查同锅试剂安全红牌，并从内置 **24 条本地机理知识库**（启发自 PMechDB / RMechDB / Clayden）查阅 Eyring 竞争分支比与分步弯箭头讲解。

不同于写死示例产物的教学工具，Carbene 会直接在你画布上的**真实底物分子图**上执行子图匹配与拓扑图变换（含 Sₙ2 瓦尔登楔形↔虚线翻转、E2 Zaitsev vs Hofmann 区域选择性、羰基还原、格氏加成、烯烃加成/环氧化、醇氧化、SₑAr、Diels–Alder 等），一键将真实产物写入下游节点并级联重算全路线当量。

#### 统一右侧分子检查器（3D 体积轨道 · 波谱联动 · 手性量化 · 48 模板与生物大分子）

右侧可折叠**分子检查器**将所有分子级分析统一在同一上下文中，无需在多个隔离弹窗间来回切换：

- **3D 构象与专业体积轨道 (`.cube`)**：MMFF94s 强制收敛 3D 构象 + 实时生成 Slater $2p_z$ 体积波函数 `.cube` 等值面（HOMO / LUMO 正负相位半透明等值面，支持调节 isovalue），支持拖放导入外部 ORCA / Gaussian / Multiwfn / xTB 生成的真实 `.cube` 文件，并提供一键导出 **ORCA `.inp`** 与 **Gaussian `.gjf`** 输入文件。
- **波谱分析（HOSE 码 + 非对映异位归并 + 2D 峰↔原子联动高亮）**：集成 `openchemlib-utils` 真实非对映异位原子 ID 与 Sphere 1–3 HOSE 码，支持溶剂峰切换（`CDCl₃` / `DMSO-d₆` / `D₂O` 活泼氢淬灭）与芳环邻/间/对位取代基位移增量；悬停或点击任意 ¹H / ¹³C NMR 或 IR 谱峰，左侧 2D 分子图对应原子实时亮起金色定位环。
- **CIP 立体化学、离线 IUPAC 与成药性描述符**：基于 OpenChemLib 实时感知 `(R)/(S)` 手性中心与 `(E)/(Z)` 双键并直接在 2D 结构图叠加立体标注；同步输出离线 IUPAC 命名参考、Canonical SMILES、cLogP / cLogS / TPSA / 可旋转键、HMO 分子轨道与杂化/VSEPR。
- **48 常用模板库 + 生物大分子构建器**：内置 5 大类 48 个常用有机/杂环/桥环/保护基/配体/药物模板；支持 20 种天然 L-氨基酸多肽构建（单字母 `pep:AGFV` / 三字母 `Ala-Gly-Phe-Val`、N-Ac / C-NH₂ 封端、实时 MW / 等电点 pI / pH 7.4 净电荷）与 DNA / RNA 寡核苷酸构建（`dna:ATGC` / `rna:AUGC`、MW / GC% / $T_m$）。
- **无机晶体场 CFT / 滴定热力学 / 氢原子薛定谔波函数**：均收纳于检查器「配位/物化」标签页；完整 **118 元素周期表**已完成浅色电纸书与暗夜双主题高对比度适配，支持在 2D 绘图栏一键唤出。

#### 零 Key 离线化学诊断 + 克制的模型源配置

AI 副驾驶默认绝不硬编码任何私有 API Key，开箱自带**零 API Key 本地确定性化学诊断**（融合 CIP、HMO 反应位点、IR/NMR 与 24 条反应知识库零幻觉回答）；设置中仅内置 4 个模型源预设（**Gemini 官方** / **DeepSeek 官方** / **Qwen 本地** / **用户自定义（支持 API / 本地双模式）**），并支持用户自由新增或删除自定义双模式端点。

#### 内置模型思考过程可视化

接入的任何大语言模型（官方 API 或本地 / 云端自建端点，如 AMD GPU Cloud 上的 Qwen 系）在回答时，Carbene 会以可折叠的**「思考过程」面板**实时展示思维链，正文输出后自动折叠、点击即可回看。

- **双通道解析**：原生 `reasoning_content` / `reasoning` / `thinking` 字段，以及把思考写进正文的 `think` / `<thought>` 标签式网关，都能正确拆分——思考文本不会混进正式回答。
- **请求端思考开关**：自动附带 `chat_template_kwargs.enable_thinking` 与 `enable_thinking`；端点若严格校验返回 400/422，会逐级降级重试（先去掉思考参数、再去掉 tools），不会把老服务打挂。
- **可持久化开关**：模式条上的「思考过程·开/关」会记住你的选择。

#### 模型可主动调用本地化学知识库（免审批）

接入的大模型不再只能"凭记忆"回答化学问题。Carbene 暴露 3 个**只读**化学工具，模型可随时调用，系统自动执行并把确定性结果回灌给模型继续作答（最多 3 轮）：

- `lookup_substance_encyclopedia`：本地物质百科（CAS、分子式、MW、熔沸点、pKa、溶解性、GHS 危害、安全要点、SMILES）。
- `search_reaction_mechanism_kb`：反应机理知识库检索（SMIRKS、典型试剂、ΔH‡/ΔS‡、选择性与分步弯箭头）。
- `run_chem_kernel_check`：确定性内核——同锅试剂安全红牌 / Eyring 反应边预测 / 精确质量与结构简式。

系统提示词明确要求：涉及试剂物性、安全相容性、人名反应机理、路线规划或不确定的事实时，**必须先查库再作答**。
只读工具**免审批自动执行**（只读不写，无副作用）；画布写入工具仍走人工审批或「自动写入」开关。
对话中会显示每次查库的轨迹徽章（如「物质百科(“DMSO”) · 命中 1 条」），可追溯模型到底查了什么。

知识库可通过 `public/data/kb/reactions_extended.json` 持续扩充，后续新增词条无需改代码。

#### 物质百科 · 结构式识图 · 模板贴附并环 · 振动模态

- **化学物质百科**：内置 56+ 条常用溶剂、酸碱、氧化还原剂、催化配体与药物的结构化词条——CAS 号、分子式、MW、熔沸点、密度、pKa、溶解性、SMILES、典型用途与 GHS 危害/安全操作要点，支持中英文名、缩写、CAS 或用途关键词检索，一键插入画布。
- **结构式识图（OCSR）**：上传/拖入/粘贴论文截图、教材结构式或手绘照片，经视觉模型识别后交由 OpenChemLib 做确定性价键校验，转换为可编辑的 2D 结构；识别结果实时预览。
- **模板贴附与并环融合**：模板库每个条目除「插入节点」外，新增「贴附/并环」模式——点击原子把模板挂载上去，点击化学键做并环融合，等价于 ChemDraw 的环并合操作；Esc 退出。
- **振动模态动画**：解析 ORCA/GFN2-xTB 频率输出得到真实简正模态，也可对现有 3D 构象合成特征近似模态，逐模态播放并调节振幅。

#### 化学语义与 2D 排版的一劳永逸防线

- **统一 ChemGraph Sanitizer 门禁**：任何结构（机理产物、AI 写入、手绘、导入）落画布前都过同一道 OpenChemLib 清洗——非手性中心上的非法楔形/虚线、外消旋反应误标的单一 `(R)/(S)`、三元环里两条楔形挤向同一杂原子，都会被自动清理或按 IUPAC 规则重选立体键。
- **统一 2D 标签避碰求解器**：形式电荷、CIP `(R)/(S)`、HBD/HBA、原子编号等所有原子角标不再写死偏移，而是按「最大空白键角扇区 + 360° 扫描 + 渐进外推半径」求解，并对每个角标包围盒与全部化学键线段做严格几何相交检测——环朝上、朝下、三元环还是桥环，数学上都不会压键。
- **不变量 CI 门禁**：立体化学合法性（`getStereoProblem()` 必须为 0）、48 模板 + 三元环的**零撞键/零重叠**几何断言、以及**文本对比度硬性 ≥ 3:1**（仅文本，不约束图形与 UI 元素）三项硬不变量接入 CI，任何人改 UI 或加新角标，撞键 1 像素或文字对比度不足都直接红灯。

#### 电纸书纸墨美学与自定义主题

默认采用电纸书暖纸配色，长时间阅读密集结构不刺眼。内置 5 套预设（电纸书暖纸、纯黑白高对比、经典暗夜、冷白实验室、护眼松绿纸），另有 6 项自定义色板，即时生效并持久化到本地。

#### 统一工作区

没有硬性模式隔离。工具条随上下文自适应浮现，全局 `Ctrl/Cmd + K` 命令面板可直达任何功能，项目通过本地 SQLite 持久化保存与恢复。

### 引擎分层

| 层 | 技术 | 职责 | 开箱可用 |
|---|---|---|---|
| **L0** | OpenChemLib-JS + `openchemlib-utils`（独立 Web Worker） | SMILES → 2D 排布、2D 几何清理、MMFF94s 强制收敛 3D 构象、CIP `(R)/(S)` & `(E)/(Z)` 立体感知、cLogP/TPSA、非对映异位原子 ID 与 Sphere 1–3 HOSE 码 | 是 |
| **L0** | 3Dmol.js（WebGL） | 球棍 / 填充 / 棒状渲染，vdW / 极性表面，真实 `.cube` 体积波函数等值面，键长量测 | 是 |
| **L1** | Rust `chem-core` | 弯箭头 BE 矩阵、化合价诊断、Gasteiger 电荷、多步 DAG 当量级联、ACS SVG、离线 LaTeX `chemfig`、CRC-32 Smart-PNG、原生 V2000 / 多分子 SDF 解析与 Lipinski 筛选表 | 是 |
| **L1** | TypeScript 本地科学引擎 | 24 条反应机理知识库与底物图变换（`reactionKnowledgeBase`）、48 模板库（`templateLibrary`）、多肽/DNA/RNA 构建（`biopolymerEngine`）、离线 IUPAC（`iupacEngine`）、`.cube`/ORCA/Gaussian 导出（`orbitalVolumetric`）、试剂安全（`reagentSafety`）、HMO/波谱/CFT/滴定 | 是 |
| **L2** | 可选 Python sidecar + 本地 ONNX 槽位 | 离线正向反应预测（ReactionT5v2-forward）、自定义 ONNX 推理 | 默认关闭，按需启用 |
| **L3** | GFN2-xTB CLI | 半经验量化构象优化、部分电荷、福井亲核/亲电指数 | 需自备 `xtb` |
| **L3** | OpenBabel CLI | 专有格式互转（cdx / cif / mol2） | 需自备 `obabel` |

**Smart-PNG** 是一种可逆格式：导出的 PNG 内嵌经 CRC-32 校验的 `tEXt` 块，把图片拖回窗口即可还原成**可继续编辑**的分子图——贴进 Word/PPT 之后仍能找回原始结构。

### 开箱即得 vs. 需自备

**无需任何额外配置即可使用：**

- 2D 分子编辑与弯箭头机理推演
- 反应 DAG 与投料 / 收率级联计算
- 3D 构象实时查看（MMFF94s 强制收敛 + 3Dmol 渲染）
- 试剂安全体检
- Gasteiger 部分电荷热图、HBD/HBA 徽章、化合价诊断
- ACS SVG / LaTeX `chemfig` / Smart-PNG / V2000 / 多分子 SDF 导出与解析
- 本地 SQLite 项目存取
- 5 套主题与自定义配色

**需要你自备（不随源码仓库与安装包分发）：**

| 能力 | 需要什么 | 如何启用 |
|---|---|---|
| 离线反应预测（L2） | Python 3.9+ 与 torch / transformers / sentencepiece（可选 rdkit） | 默认关闭；在「反应预测」弹窗中按需下载权重（约 900 MB）到本地目录 |
| L2 自定义 ONNX 推理 | 自定义 ONNX 模型 | 放入模型目录后自动侦测 |
| L3 量子化学精修、福井热图 | `xtb` 可执行文件（LGPL-3.0） | 放入 `PATH`，或在「导出 / 引擎」中指定绝对路径 |
| 专有格式互转 | `obabel` 可执行文件（GPL-2.0） | 同上 |
| AI 化学副驾驶 | 任意 OpenAI 兼容端点 + 你自己的 Key | 在「AI / 查库」抽屉本地填写，直连你的服务商 |

> **关于反应预测的 Python 依赖。** 这是本仓库中**唯一**需要 Python 的功能，且完全可选：
> 安装包不含任何模型权重，默认关闭。启用后推理脚本会强制设置
> `HF_HUB_OFFLINE=1` 与 `local_files_only=True`，**全程断网在本地运行**，不会上传你的分子结构。
> 其余所有核心与实验室功能均不经过 Python，由本地 Rust（`chem-core`）+ TypeScript/JS 引擎直接运行。

引擎缺失时应用不会静默失败，而是给出明确引导，并保持其余功能完整可用。

### 运行时文件与默认绿色便携目录

- **默认绿色便携模式**：发布版 `Carbene.exe` 已通过 Tauri v2 将前端资源与 SQLite 库内嵌进单个可执行文件，复用 Windows 系统自带 Edge WebView2 运行时；首次运行即自动在程序同级目录创建 `data/` 文件夹，集中保存 `carbene.sqlite`（项目库）、`config.json`（配置）、`models/`（可选模型）与 `webview2/` 缓存，不污染 C 盘，整目录拷贝即可迁移。
- **只读安装目录回退**：仅当程序被放进无写权限的系统目录（如 `Program Files`）或同级存在 `system-data.flag` 时，才会自动回退到 `%APPDATA%\com.carbene.desktop\`。

### 构建与测试

**前置依赖**：Node.js 18+、`pnpm`、Rust 工具链（`rustup`，含 MSVC Build Tools 或对应平台链接器）。

```powershell
# 1. Rust 内核单元测试 + TS 确定性内核单元测试
cd src-tauri
cargo test --workspace
cd ..
pnpm test

# 2. 前端 + 桌面开发模式
pnpm install
pnpm tauri dev

# 3. 打包发行版
pnpm tauri build
```

产物位于 `src-tauri/target/release/bundle/`（Windows 下为 MSI / NSIS 安装包）。

> **直接用 cargo 构建独立 exe？** 必须开启 `custom-protocol` feature，
> 否则二进制会去连开发服务器（`http://localhost:5173`）而不是加载内嵌前端，启动后白屏：

```powershell
pnpm build                                        # 产出 dist/
cargo build --release -p carbene --features custom-protocol
```

> **注意**
> 仓库内置 `.npmrc` 以避免 pnpm 发布时间策略误拦截依赖。
> 若构建环境的 `%TEMP%` 路径包含空格，Rust 的 C 依赖编译与 esbuild 可能失败，
> 请先将 `TMP`/`TEMP` 指向无空格目录。
> 开发模式下若用 `.cmd` 包装脚本启动 vite，会残留 `cmd.exe` 控制台窗口；
> 可使用 `scripts/dev-server.ps1` 直接调用 vite 的 JS 入口来避免。

### 开源协议

本项目以 **GNU Affero General Public License v3.0（AGPL-3.0）** 开源发布。

- 你可以自由使用、修改、分发本项目；
- 若你**分发**修改后的版本，必须以 **AGPL-3.0** 同样开源；
- 若你**通过网络提供修改版服务**（SaaS、远程桌面等），同样必须向使用者提供对应源码。

完整条款见 [LICENSE](LICENSE)。第三方组件与可选外部引擎的独立协议见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

---

<a id="english"></a>

## English

### What this is

Carbene is a **fully local, offline-capable** desktop chemistry workbench. It puts *drawing molecules* and *reasoning about mechanisms* on the same infinite canvas: you draw the reactants, describe electron flow with curved arrows, and the engine **grows the actual product** on the right — chaining the whole multi-step route into a DAG that recomputes feedstock and yields in real time.

The low-level chemistry kernel (`crates/chem-core`) — curved-arrow electron deduction, valence diagnostics, stoichiometry cascade, and format parsing/export — is **written in Rust with no C++ FFI (no RDKit bindings)**; the interactive UI, 2D/3D views, and undergraduate chemistry lab engines (HMO, spectroscopy, CFT, titration, reaction sandbox, reagent safety) run locally in **TypeScript / React** alongside OpenChemLib-JS and 3Dmol.js, completely offline with no mandatory Python runtime.

### Features

#### Computable infinite synthesis canvas (reactive DAG)

Reaction nodes are freely draggable and connectable. Change the starting mass of an input, or adjust the yield of any single step, and every downstream molar amount and theoretical yield recomputes in **under 1 ms** — a Kahn topological-sort stoichiometry engine, not an approximation.

Submitting a set of curved arrows grows the product as a **real node** on the right, together with a reaction edge you can keep editing.

#### Semantic curved-arrow engine (Rust `chem-core` BE-matrix)

An integer electron-count Ugi BE-matrix solver handling both arrow kinds with the same matrix:

- **`2e` curved arrows** — lone-pair / bonding-pair migration
- **`1e` radical fish-hooks** — single-electron transfer

Bond breaking, bond formation and formal-charge updates are applied automatically, with electron conservation enforced. Invalid operations are rejected explicitly (insufficient electron source, unpaired fish-hook settlement, leftover odd bonding electrons).

Valence diagnostics are tiered: strict octet enforcement for period 2, gentle hypervalence notices for period 3 and beyond, and automatic coordination-number / 18-electron mode for d-block metals (`Au`, `Co`, `Pd`, `Pt`) so organometallic structures are never falsely blocked.

#### Textbook-grade 2D rendering (IUPAC 2008 / ACS 1996)

- **Geometric integrity**: Ring atoms are laid out on exact regular polygons (six equal bonds and 120° interior angles for six-membered rings). Curved-arrow deduction updates bonding only and never shears existing coordinates.
- **Heavy-atom anchoring & vertical H stacking for in-chain heteroatoms**: Every heteroatom symbol (`O`, `N`, `S`, `P`, `Cl`, etc.) is anchored strictly at the bond vertex; divalent/in-chain heteroatoms with implicit hydrogens (e.g. secondary amines `R–NH–R`, amides `–C(=O)–NH–R'`, pyrrole/piperidine) stack `H` vertically above or below along the open bisector so bonds always point to the heteroatom rather than `H`. Terminal groups flip automatically (`HO–` / `–OH`, `H₂N–` / `–NH₂`) with proper subscripts, and allene central carbons (`=C=`) are shown explicitly.
- **Exact bond clipping**: Both live 2D rendering and exported ACS SVGs (in Rust and TS) clip single, double, triple and stereo bonds precisely at each visible atom's bounding box.

#### Reagent safety screening (local and deterministic)

Before any model is invoked, common reagent names are normalized to SMILES and **obviously self-destructive or violently exothermic same-pot combinations** are intercepted (e.g. NaOH + PCl3, H2O + LiAlH4), with severity, cause and an alternative suggestion. Pure local lookup — no network, millisecond latency.

#### 3D conformers, forced to converge (MMFF94s)

Generated conformers are **mandatorily minimized under MMFF94s**; the app never silently falls back to unoptimized coordinates or passes 2D data off as 3D. If a system falls outside classical force-field parameter coverage, that is stated plainly instead of returning misleading geometry.

A heavy-atom bond-length measurement overlay is available for checking conformer quality at a glance.

#### Inline canvas reaction mechanism lookup & real graph transforms (24-entry KB)

The reaction sandbox is merged directly into every reaction arrow on the infinite canvas: click **`机理 ▾`** on any reaction edge to edit reagents, temperature (250–500 K), solvent and thermal/photochemical (Δ / hν) conditions, check same-pot reagent safety alerts, and browse the built-in **24-entry local mechanism knowledge base** (inspired by PMechDB / RMechDB / Clayden) with Eyring branching ratios and step-by-step arrow explanations.

Instead of returning hardcoded textbook SMILES, Carbene applies real subgraph matching and topology transforms directly on your substrate `ChemGraph` (including Sₙ2 Walden wedge↔dash inversion, E2 Zaitsev vs. Hofmann selectivity, carbonyl reduction, Grignard, alkene additions/epoxidation, alcohol oxidation, SₑAr, Diels–Alder), updating downstream nodes and cascading route stoichiometry automatically.

#### Unified right-side Molecular Inspector (3D `.cube` orbitals · HOSE NMR · CIP · 48 templates & biopolymers)

- **3D conformers & volumetric `.cube` orbitals**: MMFF94s-converged 3D conformers + real Slater $2p_z$ volumetric `.cube` HOMO/LUMO isosurfaces (adjustable isovalue), drag-and-drop external `.cube` loading (ORCA / Gaussian / Multiwfn / xTB), and one-click **ORCA `.inp`** / **Gaussian `.gjf`** export.
- **Spectroscopy (HOSE + diastereotopic symmetry + 2D peak↔atom highlight)**: Powered by `openchemlib-utils` diastereotopic atom IDs & Sphere 1–3 HOSE codes, with solvent switching (`CDCl₃` / `DMSO-d₆` / `D₂O` exchangeable-H quenching) and aromatic ortho/meta/para shift increments; hovering or clicking any IR / ¹H / ¹³C NMR peak highlights the exact atoms on the 2D canvas.
- **CIP stereochemistry, offline IUPAC & physchem descriptors**: Real OpenChemLib `(R)/(S)` & `(E)/(Z)` perception overlaid on 2D structures, offline IUPAC naming helper, canonical SMILES, cLogP / cLogS / TPSA / rotatable bonds, HMO/FMO and VSEPR hybridization.
- **48 structure templates & biopolymer builders**: 48 curated organic/heterocycle/ring/protecting-group/ligand/drug templates + 20 natural L-amino acid peptide builder (`pep:AGFV` / `Ala-Gly-Phe-Val`, N-Ac / C-NH₂ caps, MW / pI / pH 7.4 charge) + DNA / RNA oligonucleotide builder (`dna:ATGC` / `rna:AUGC`, MW / GC% / $T_m$).
- **Inorganic CFT, titration & Schrödinger wavefunctions**: Consolidated into the Inspector's coordination/physchem tab; complete **118-element periodic table** with high-contrast light/dark palettes accessible right from the 2D drawing strip.

#### Zero-key offline chemistry assistant + minimal LLM presets

No API keys are ever hardcoded. Without any API key, the copilot runs a deterministic offline chemistry diagnosis powered by CIP, HMO, IR/NMR and the 24-entry reaction KB. Settings ship with 4 clean presets (**Gemini**, **DeepSeek**, **Qwen Local**, **Custom (API / Local dual-mode)**) plus user-defined dual-mode preset add/remove.

#### The model can call the local chemistry knowledge base (no approval needed)

Connected LLMs are no longer limited to answering from memory. Carbene exposes three **read-only** chemistry tools; the model may call them at any time and the app executes them automatically, feeding the deterministic results back for up to 3 rounds:

- `lookup_substance_encyclopedia`: local substance encyclopedia (CAS, formula, MW, melting/boiling points, pKa, solubility, GHS hazards, handling notes, SMILES).
- `search_reaction_mechanism_kb`: reaction-mechanism knowledge base (SMIRKS, typical reagents, dH#/dS#, selectivity, step-by-step curved arrows).
- `run_chem_kernel_check`: deterministic kernel checks - same-pot reagent incompatibility, Eyring reaction-edge prediction, exact mass and condensed formula.

The system prompt instructs the model to **consult these tools before answering** whenever a question touches reagent properties, safety compatibility, named-reaction mechanisms, route planning, or anything it is unsure about.
Read-only calls run automatically because they cannot modify anything; canvas writes still go through approval or the auto-apply switch. Every lookup leaves a trace badge in the conversation (for example "物质百科(\"DMSO\") · 命中 1 条") so you can see exactly what the model consulted.

The knowledge base keeps growing via `public/data/kb/reactions_extended.json`; new entries need no code changes.

#### Substance encyclopedia, OCSR, template attach/fuse, and vibrational modes

- **Chemistry encyclopedia**: 56+ structured entries for common solvents, acids/bases, redox reagents, ligands and drugs - CAS, formula, MW, mp/bp, density, pKa, solubility, SMILES, typical uses, plus GHS hazards and handling notes. Search by name, abbreviation, CAS or use; insert into the canvas in one click.
- **Structure recognition (OCSR)**: upload, drag or paste a paper screenshot, textbook structure or clear photo; a vision model proposes the structure and OpenChemLib validates valences before it becomes an editable 2D molecule.
- **Template attach and ring fusion**: every template offers an "attach/fuse" mode alongside "insert node" - click an atom to attach the template, or click a bond to fuse rings, mirroring ChemDraw ring fusion. Esc exits.
- **Vibrational mode animation**: parse real normal modes from ORCA / GFN2-xTB frequency output, or synthesize approximate modes for the current 3D conformer, then play each mode with adjustable amplitude.

#### E-paper ink aesthetic with custom themes

The default palette is warm e-paper — comfortable for long sessions over dense structures. Five presets ship: warm e-paper, pure high-contrast B&W, classic midnight, cool lab white, and eye-care sage paper. Six custom color slots apply instantly and persist locally.

#### Unified workspace

No hard mode separation. The toolbar adapts to context, a global `Ctrl/Cmd + K` command palette reaches every feature, and projects persist through local SQLite.

### Engine layers

| Layer | Tech | Responsibility | Out of the box |
|---|---|---|---|
| **L0** | OpenChemLib-JS + `openchemlib-utils` in a dedicated Web Worker | SMILES → 2D layout, 2D cleanup, MMFF94s-converged 3D conformers, CIP `(R)/(S)` & `(E)/(Z)`, cLogP/TPSA, diastereotopic IDs & Sphere 1–3 HOSE codes | Yes |
| **L0** | 3Dmol.js (WebGL) | Ball-and-stick / space-fill / stick, vdW / polar surfaces, volumetric `.cube` orbital isosurfaces, bond measurement | Yes |
| **L1** | Rust `chem-core` | BE-matrix curved arrows, valence diagnostics, Gasteiger charges, stoichiometry DAG, ACS SVG, offline LaTeX `chemfig`, CRC-32 Smart-PNG, native V2000 / multi-molecule SDF parsing with Lipinski table | Yes |
| **L1** | TypeScript local science engines | 24-entry reaction KB & real graph transforms (`reactionKnowledgeBase`), 48 templates (`templateLibrary`), peptide/DNA/RNA builder (`biopolymerEngine`), offline IUPAC (`iupacEngine`), `.cube`/ORCA/Gaussian export (`orbitalVolumetric`), reagent safety, HMO/NMR/CFT/titration | Yes |
| **L2** | Optional Python sidecar + local ONNX slot | Offline forward reaction prediction (ReactionT5v2-forward), custom ONNX inference | Off by default |
| **L3** | GFN2-xTB CLI | Semi-empirical optimization, partial charges, Fukui indices | Bring your own `xtb` |
| **L3** | OpenBabel CLI | Proprietary format conversion (cdx / cif / mol2) | Bring your own `obabel` |

**Smart-PNG** is a reversible format: the exported PNG embeds a CRC-32-checked `tEXt` chunk, so dragging the image back into the window restores an **editable** molecular graph — structure survives a round trip through Word or PowerPoint.

### Out of the box vs. bring your own

**Works immediately, no configuration:**

- 2D molecule editing and curved-arrow mechanism deduction
- Reaction DAG with feedstock / yield cascade computation
- Real-time 3D conformers (MMFF94s forced convergence + 3Dmol rendering)
- Reagent safety screening
- Gasteiger partial-charge heatmap, HBD/HBA badges, valence diagnostics
- ACS SVG / LaTeX chemfig / Smart-PNG / V2000 / multi-molecule SDF export and parsing
- Local SQLite project persistence
- Five themes plus custom palette

**Requires components you supply (not distributed in this repository or the installer):**

| Capability | What you need | How to enable |
|---|---|---|
| Offline reaction prediction (L2) | Python 3.9+ with torch / transformers / sentencepiece (optional rdkit) | Off by default; download weights (~900 MB) into a local directory from the Reaction Prediction dialog |
| L2 custom ONNX inference | Your own ONNX model | Place under the model directory; detected automatically |
| L3 quantum refinement, Fukui heatmaps | `xtb` executable (LGPL-3.0) | Put it on `PATH`, or set an absolute path in Export / Engines |
| Proprietary format conversion | `obabel` executable (GPL-2.0) | Same as above |
| AI chemistry co-pilot | Any OpenAI-compatible endpoint + your own key | Enter locally in the AI / Lookup drawer; requests go straight to your provider |

> **On the Python dependency for reaction prediction.** This is the *only* feature in the repository
> that uses Python, and it is entirely optional: the installer ships **no model weights** and the module
> is **off by default**. When enabled, the inference script forces `HF_HUB_OFFLINE=1` and
> `local_files_only=True`, so it **runs fully offline** and never uploads your structures.
> Every core and lab feature runs locally in Rust (`chem-core`) + TypeScript/JS and never touches Python.

A missing engine never fails silently — Carbene explains what is missing and keeps everything else usable.

### Runtime files & default portable data folder

- **Portable green-software mode (default)**: Release `Carbene.exe` embeds the frontend bundle and SQLite library inside a single binary via Tauri v2 while reusing Windows WebView2. On first launch it automatically creates a `data/` folder right next to `Carbene.exe` storing `carbene.sqlite`, `config.json`, `models/`, and `webview2/` cache—copy the folder anywhere with zero C-drive clutter.
- **Read-only fallback**: Only if placed in a read-only directory (such as `Program Files`) or when a `system-data.flag` file is present next to the executable does it fall back to `%APPDATA%\com.carbene.desktop\`.

### Build & test

**Prerequisites**: Node.js 18+, `pnpm`, Rust toolchain via `rustup` (with MSVC build tools or your platform linker).

```powershell
# 1. Rust kernel unit tests
cd src-tauri
cargo test --workspace

# 2. Frontend + desktop dev mode
pnpm install
pnpm tauri dev

# 3. Production bundle
pnpm tauri build
```

Bundle artifacts land in `src-tauri/target/release/bundle/` (MSI / NSIS on Windows).

> **Building the standalone executable directly with cargo?**
> The `custom-protocol` Cargo feature must be enabled, otherwise the binary tries to load the dev server
> (`http://localhost:5173`) instead of the embedded frontend and shows a blank window:

```powershell
pnpm build                                        # produces dist/
cargo build --release -p carbene --features custom-protocol
```

> **NOTE**
> A `.npmrc` is committed to avoid pnpm release-age policy false positives.
> If your build environment `%TEMP%` path contains spaces, Rust C-dependency compilation and esbuild may
> fail — point `TMP`/`TEMP` at a space-free directory first.
> Starting vite through a `.cmd` wrapper in dev mode leaves a lingering `cmd.exe` console window;
> use `scripts/dev-server.ps1` to invoke the vite JS entry directly instead.

### License

Released under the **GNU Affero General Public License v3.0 (AGPL-3.0)**.

- You may freely use, modify and distribute this project;
- If you **distribute** a modified version, you must release it under **AGPL-3.0** as well;
- If you **offer a modified version as a network service** (SaaS, remote desktop, etc.), you must likewise make the corresponding source available to its users.

Full terms in [LICENSE](LICENSE). Independent licenses of third-party components and optional external engines are listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

---

<div align="center">
<sub>Built with Tauri v2 · Rust (`chem-core`) · React 18 / TypeScript · 3Dmol.js · OpenChemLib-JS.</sub>
</div>