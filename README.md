<div align="center">

<img src="public/carbene-logo.svg" alt="Carbene logo" width="128" height="128" />

# Carbene

**A local-first, offline-capable desktop chemistry workbench**  
Pure Rust BE-matrix curved-arrow engine · Computable infinite synthesis canvas · Real-time 3D conformers

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![Pure Rust](https://img.shields.io/badge/Kernel-Pure%20Rust-B7410E?logo=rust&logoColor=white)](crates/chem-core)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)]()

*[中文](#中文) · [English](#english)*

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

没有 Python 解释器，没有 C++ FFI，没有内嵌 Conda，也不需要联网。核心化学推理是一个用纯 Rust 编写的整数电子数矩阵求解器。

### 核心亮点

#### 可计算无限合成画布（Reactive Synthesis DAG）

多步反应节点可自由拖拽、连线。修改起始投料的克数，或调整任意单步收率，下游所有步骤的摩尔数与理论产量会在 **< 1 ms** 内级联重算——基于 Kahn 拓扑排序的当量与收率引擎，不是近似估算。

提交一组弯箭头后，产物会作为**真实节点**生长到画布右侧，并带出一条可继续编辑的反应边。

#### 语义化弯箭头引擎（Pure Rust BE-Matrix）

整数电子数 Ugi BE 矩阵求解器，同一套矩阵同时支持两类箭头：

- **`2e` 弯箭头**：孤对电子 / 成键电子对迁移
- **`1e` 自由基鱼钩**：单电子转移

引擎自动完成断键、成键与形式电荷更新，并进行电子守恒校验。非法操作会被明确拒绝（电子来源不足、鱼钩未成对结算、残留奇数成键电子等）。

价态诊断分级处理：第二周期严格八隅体校验（超限即报错），第三周期及以上超价态给温和提示，d 区过渡金属（`Au`、`Co`、`Pd`、`Pt` 等）自动切换到配位数与 18 电子参考模式，不会误拦配合物绘制。

#### 2D 几何守恒

环系原子按正多边形求解布局，键长与环内角严格一致（六元环 6 条键等长、内角 120°）。弯箭头推演只改变成键关系、不破坏既有几何，因此新闭合的环不会出现偏斜拉伸。

![Curved-arrow mechanism editor](docs/assets/screenshot-mechanism.png)

#### 3D 构象强制收敛（MMFF94s）

3D 构象生成后**强制通过 MMFF94s 力场收敛**，不会静默降级为未优化坐标或伪装成 3D 的 2D 平面。若体系超出经典力场参数范围，会明确提示，而不是给出误导性的几何。

同时提供重金属-重原子键长量测叠层，便于直观核对构象质量。

#### 电纸书纸墨美学与自定义主题

默认采用电纸书暖纸配色，长时间阅读密集结构不刺眼。内置 5 套预设：

| 预设 | 定位 |
|---|---|
| 电纸书暖纸 | 默认，温润米白底 + 浓墨线条 |
| 纯黑白高对比 | 无冷暖倾向，适合 ACS 印刷 |
| 经典暗夜 | 深蓝灰底，夜间高专注 |
| 冷白实验室 | 清爽中性白 + 科研钴蓝 |
| 护眼松绿纸 | 柔和绿调，缓解长时间浏览 |

另有 6 项自定义色板（画布底色、卡片底色、主文字墨色、边框、强调色、3D 视窗背景），即时生效并持久化到本地。

#### 100% 离线统一内置引擎（零 Python / 零 C++ FFI）

| 层 | 技术 | 职责 | 开箱可用 |
|---|---|---|---|
| **L0** | OpenChemLib-JS（独立 Web Worker） | SMILES → 2D 排布、2D 几何清理、MMFF94s 强制收敛的 3D 构象 | ✅ |
| **L0** | 3Dmol.js（WebGL） | 球棍 / 填充 / 棒状渲染，vdW / 极性表面，键长量测 | ✅ |
| **L1** | 纯 Rust `chem-core` | Gasteiger 电荷、ACS SVG、离线 LaTeX `\chemfig`、CRC-32 Smart-PNG、原生 V2000 / 多分子 SDF 解析与 Lipinski 筛选表 | ✅ |
| **L2** | ONNX 插件槽 | 自动侦测 `resources/models/*.onnx` | 需自备模型 |
| **L3** | GFN2-xTB CLI | 半经验量化构象优化、部分电荷、福井亲核/亲电指数 | 需自备 `xtb` |
| **L3** | OpenBabel CLI | `.cdx` / `.cif` / `.mol2` 等专有格式互转 | 需自备 `obabel` |

**Smart-PNG** 是一种可逆格式：导出的 PNG 内嵌经 CRC-32 校验的 `tEXt` 块，把图片拖回窗口即可还原成**可继续编辑**的分子图——贴进 Word/PPT 之后仍能找回原始结构。

#### 统一工作区

没有硬性模式隔离。工具条随上下文自适应浮现，全局 `Ctrl/Cmd + K` 命令面板可直达任何功能，项目通过本地 SQLite 持久化保存与恢复。

### 开箱即得 vs. 需自备

**无需任何额外配置即可使用：**

- 2D 分子编辑与弯箭头机理推演
- 反应 DAG 与投料 / 收率级联计算
- 3D 构象实时查看（MMFF94s 强制收敛 + 3Dmol 渲染）
- Gasteiger 部分电荷热图、HBD/HBA 徽章、化合价诊断
- ACS SVG / LaTeX `\chemfig` / Smart-PNG / V2000 / 多分子 SDF 导出与解析
- 本地 SQLite 项目存取
- 5 套主题与自定义配色

**需要你自备（不随源码仓库分发）：**

| 能力 | 需要什么 | 如何启用 |
|---|---|---|
| L3 量子化学精修、福井热图 | `xtb` 可执行文件（LGPL-3.0） | 放入 `PATH`，或在「导出 / 引擎」中指定绝对路径 |
| 专有格式互转（`.cdx`/`.cif`/`.mol2`） | `obabel` 可执行文件（GPL-2.0） | 同上 |
| L2 ONNX 推理 | 自定义 `.onnx` 模型 | 放入 `src-tauri/resources/models/` |
| AI 化学副驾驶 | 任意 OpenAI 兼容端点 + 你自己的 Key | 在「AI / 查库」抽屉本地填写，直连你的服务商 |

引擎缺失时应用不会静默失败，而是给出明确引导，并保持 L0 / L1 功能完整可用。

### 构建与测试

**前置依赖**：Node.js 18+、`pnpm`、Rust 工具链（`rustup`，含 MSVC Build Tools 或对应平台链接器）。

```powershell
# 1. Rust 内核单元测试
cd src-tauri
cargo test --workspace

# 2. 前端 + 桌面开发模式
pnpm install
pnpm tauri dev

# 3. 打包发行版
pnpm tauri build
```

产物位于 `src-tauri/target/release/bundle/`（Windows 下为 MSI / NSIS 安装包）。

> **注意**
> 仓库内置 `.npmrc` 以避免 pnpm 发布时间策略误拦截依赖。
> 若构建环境的 `%TEMP%` 路径包含空格（例如位于 `C:\Program Files\...` 之下），
> Rust 的 C 依赖编译与 esbuild 可能失败，请先将 `TMP`/`TEMP` 指向无空格目录。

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

No Python interpreter. No C++ FFI. No embedded Conda. No network required. The chemical reasoning core is an integer electron-count matrix solver written in pure Rust.

### Features

#### Computable infinite synthesis canvas (reactive DAG)

Reaction nodes are freely draggable and connectable. Change the starting mass of an input, or adjust the yield of any single step, and every downstream molar amount and theoretical yield recomputes in **under 1 ms** — a Kahn topological-sort stoichiometry engine, not an approximation.

Submitting a set of curved arrows grows the product as a **real node** on the right, together with a reaction edge you can keep editing.

#### Semantic curved-arrow engine (pure Rust BE-matrix)

An integer electron-count Ugi BE-matrix solver handling both arrow kinds with the same matrix:

- **`2e` curved arrows** — lone-pair / bonding-pair migration
- **`1e` radical fish-hooks** — single-electron transfer

Bond breaking, bond formation and formal-charge updates are applied automatically, with electron conservation enforced. Invalid operations are rejected explicitly (insufficient electron source, unpaired fish-hook settlement, leftover odd bonding electrons).

Valence diagnostics are tiered: strict octet enforcement for period 2, gentle hypervalence notices for period 3 and beyond, and automatic coordination-number / 18-electron mode for d-block metals (`Au`, `Co`, `Pd`, `Pt`, …) so organometallic structures are never falsely blocked.

#### 2D geometric integrity

Ring atoms are laid out on exact regular polygons — a six-membered ring gets six equal bonds and 120° interior angles. Curved-arrow deduction changes bonding only and never shears the existing geometry, so newly closed rings are not distorted.

#### 3D conformers, forced to converge (MMFF94s)

Generated conformers are **mandatorily minimized under MMFF94s**; the app never silently falls back to unoptimized coordinates or passes 2D data off as 3D. If a system falls outside classical force-field parameter coverage, that is stated plainly instead of returning misleading geometry.

A heavy-atom bond-length measurement overlay is available for checking conformer quality at a glance.

#### E-paper ink aesthetic with custom themes

The default palette is warm e-paper — comfortable for long sessions over dense structures. Five presets ship:

| Preset | Positioning |
|---|---|
| Warm e-paper | Default. Warm off-white with dense ink strokes |
| Pure high-contrast B&W | Neutral, suited to ACS print |
| Classic midnight | Deep blue-grey for focused night work |
| Cool lab white | Crisp neutral white with research cobalt |
| Eye-care sage paper | Soft green, for extended browsing |

Six custom color slots (canvas, surface, ink, border, accent, 3D viewport) apply instantly and persist locally.

#### 100% offline unified built-in engine (zero Python / zero C++ FFI)

| Layer | Tech | Responsibility | Out of the box |
|---|---|---|---|
| **L0** | OpenChemLib-JS in a dedicated Web Worker | SMILES → 2D layout, 2D cleanup, MMFF94s-converged 3D conformers | ✅ |
| **L0** | 3Dmol.js (WebGL) | Ball-and-stick / space-fill / stick, vdW / polar surfaces, bond measurement | ✅ |
| **L1** | Pure Rust `chem-core` | Gasteiger charges, ACS SVG, offline LaTeX `\chemfig`, CRC-32 Smart-PNG, native V2000 / multi-molecule SDF parsing with Lipinski table | ✅ |
| **L2** | ONNX plugin slot | Auto-discovers `resources/models/*.onnx` | Bring your own model |
| **L3** | GFN2-xTB CLI | Semi-empirical optimization, partial charges, Fukui indices | Bring your own `xtb` |
| **L3** | OpenBabel CLI | `.cdx` / `.cif` / `.mol2` conversion | Bring your own `obabel` |

**Smart-PNG** is a reversible format: the exported PNG embeds a CRC-32-checked `tEXt` chunk, so dragging the image back into the window restores an **editable** molecular graph — structure survives a round trip through Word or PowerPoint.

#### Unified workspace

No hard mode separation. The toolbar adapts to context, a global `Ctrl/Cmd + K` command palette reaches every feature, and projects persist through local SQLite.

### Out of the box vs. bring your own

**Works immediately, no configuration:**

- 2D molecule editing and curved-arrow mechanism deduction
- Reaction DAG with feedstock / yield cascade computation
- Real-time 3D conformers (MMFF94s forced convergence + 3Dmol rendering)
- Gasteiger partial-charge heatmap, HBD/HBA badges, valence diagnostics
- ACS SVG / LaTeX `\chemfig` / Smart-PNG / V2000 / multi-molecule SDF export and parsing
- Local SQLite project persistence
- Five themes plus custom palette

**Requires components you supply (not distributed in this repository):**

| Capability | What you need | How to enable |
|---|---|---|
| L3 quantum refinement, Fukui heatmaps | `xtb` executable (LGPL-3.0) | Put it on `PATH`, or set an absolute path in *Export / Engines* |
| Proprietary conversion (`.cdx`/`.cif`/`.mol2`) | `obabel` executable (GPL-2.0) | Same as above |
| L2 ONNX inference | Your own `.onnx` model | Place under `src-tauri/resources/models/` |
| AI chemistry co-pilot | Any OpenAI-compatible endpoint + your own key | Enter locally in the *AI / Lookup* drawer; requests go straight to your provider |

A missing engine never fails silently — Carbene explains what is missing and keeps L0/L1 fully usable.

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

> **NOTE**
> A `.npmrc` is committed to avoid pnpm release-age policy false positives.
> If your build environment `%TEMP%` path contains spaces (e.g. under `C:\Program Files\...`),
> Rust C-dependency compilation and esbuild may fail — point `TMP`/`TEMP` at a space-free directory first.

### License

Released under the **GNU Affero General Public License v3.0 (AGPL-3.0)**.

- You may freely use, modify and distribute this project;
- If you **distribute** a modified version, you must release it under **AGPL-3.0** as well;
- If you **offer a modified version as a network service** (SaaS, remote desktop, etc.), you must likewise make the corresponding source available to its users.

Full terms in [LICENSE](LICENSE). Independent licenses of third-party components and optional external engines are listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

---

<div align="center">
<sub>Built with Tauri v2 · React 18 · 3Dmol.js · OpenChemLib-JS · and a pure Rust chemistry kernel.</sub>
</div>