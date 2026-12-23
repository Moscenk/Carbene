<div align="center">

<img src="public/carbene-logo.svg" alt="Carbene logo" width="128" height="128" />

# Carbene

**一款本地运行的开源化学画图与分析桌面工作台**  
2D 结构式绘制与反应推演 · 多标签页合成画布 · 3D 构象与量子计算 · 56 万级离线库 / ELN 实验单 / AI 辅助

<!-- Row 1: Action links -->
**[🚀 免下载在线试玩（Web Demo · 56.7 万库 + 31 模型）](https://carbene.pages.dev/)** · **[📦 下载最新版（Win / macOS / Linux / Android）](https://github.com/Moscenk/Carbene/releases/latest)** · **[🐛 反馈与建议](https://github.com/Moscenk/Carbene/issues)** · *[中文](#中文) · [English](#english)*

<!-- Row 2: Status, Community & Quality -->
[![Release](https://img.shields.io/github/v/release/Moscenk/Carbene?style=flat-square&color=C8231B&label=Release)](https://github.com/Moscenk/Carbene/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Moscenk/Carbene/total?style=flat-square&color=0F766E&label=Downloads)](https://github.com/Moscenk/Carbene/releases)
[![Stars](https://flat.badgen.net/github/stars/Moscenk/Carbene?color=D97706&label=Stars)](https://github.com/Moscenk/Carbene/stargazers)
[![CI](https://img.shields.io/github/actions/workflow/status/Moscenk/Carbene/ci.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI)](https://github.com/Moscenk/Carbene/actions/workflows/ci.yml)
[![Fuzzer](https://img.shields.io/github/actions/workflow/status/Moscenk/Carbene/fuzzer-campaign.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=Fuzzer)](https://github.com/Moscenk/Carbene/actions/workflows/fuzzer-campaign.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-000000?style=flat-square&logo=gnu&logoColor=white)](COPYING)

<!-- Row 3: Distribution & Offline Capabilities -->
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-334155?style=flat-square)](https://github.com/Moscenk/Carbene/releases)
[![Web](https://img.shields.io/badge/Web-Cloudflare_Pages-F38020?style=flat-square&logo=cloudflarepages&logoColor=white)](https://carbene.pages.dev/)
[![Offline KB](https://img.shields.io/badge/Offline_KB-567k_SQLite-1446A0?style=flat-square&logo=sqlite&logoColor=white)](https://github.com/Moscenk/Carbene/releases)
[![Local AI](https://img.shields.io/badge/Local_AI-32_ONNX-6D28D9?style=flat-square&logo=onnx&logoColor=white)](crates/chem-core)
[![Runtime](https://img.shields.io/badge/Runtime-Zero_Python-15803D?style=flat-square)](crates/chem-core)

<!-- Row 4: Tech Stack -->
[![Rust](https://img.shields.io/badge/Rust-2024_Edition-B7410E?style=flat-square&logo=rust&logoColor=white)](crates/chem-core)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178C6?style=flat-square&logo=typescript&logoColor=white)](package.json)
[![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](package.json)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](vite.config.ts)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](src/index.css)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app/)
[![ONNX Runtime](https://img.shields.io/badge/ONNX_Runtime-Native-4F46E5?style=flat-square&logo=onnx&logoColor=white)](crates/chem-core)

</div>

| ✏️ 2D 绘图与机理 | 🧪 离线库与热力学 | 🧊 3D 构象与量子计算 | 📄 出版导出与多端 |
| :--- | :--- | :--- | :--- |
| 304+ 模板 · `2e`/`1e` 弯箭头 · 五档氢避碰显示 · 50 套动态机理图谱 + 189+ 机理库 | 1 万极速库 + 56.7 万 SQLite 离线库 · 12 张参考表 · NASA9 GEM 无机平衡 · Macro Lab | MMFF94s 3D · VdW/ESP 表面 · GFN2-xTB 福井热图与振动 · ORCA/Gaussian `.cube` | ACS / RSC / Nature / Angewandte SVG · ELN 实验单 · Smart-PNG · Win / Android / Web |

---

> **Logo 的由来**：图标是按真实键角绘制的三线态亚甲基（`:CH₂`），两条 C–H 键夹角精确为 **133.7°**（实验测得的 X̃ ³B₁ 基态平衡键角）。项目取名 Carbene（卡宾），代表它既能画常见有机分子，也能直接处理自由基、卡宾与过渡金属配合物。图形固定采用**纯白方底 + 纯黑折线 + 纯红双电子点**（`#FFFFFF / #000000 / #FF0000`，无任何混色）；深色模式下仅将黑白互换为 `#000000 / #FFFFFF`，红色保持不变。

![Carbene v1.0.0 瑞士包豪斯架构：二层整栏页签工作区、第一性原理物态/热力学引擎、AI ChemMarkdown、31+1 ONNX 矩阵与 56.7 万物质库](docs/assets/editions-architecture-v100.png)

![Carbene v1.0.0 核化学与核素实验室：AME2020/SEMF 衰变链、解析 Bateman 动力学曲线、Q 值/阈值配平与画布分子同位素标记/嬗变双向联动](docs/assets/screenshot-nuclear-lab.png)

![Carbene v1.0.0 瑞士包豪斯暖白工作台：对称极简顶栏、三图标布局切换、二层整栏+页签工作区与左侧竖排底栏（自适应零死白）](docs/assets/screenshot-carbene-route.png)

![Carbene v1.0.0 2D 高配位正交/45° × 外展排布与离域离子规范化核验（SO₄²⁻、Na₂SO₄、2-溴-2-甲基丙烷、甲基丙烷智能/全展开、H₂SO₄、SF₆、IF₇、环癸五烯环内 H 避碰）](docs/assets/screenshot-2d-coordination-v100.png)

![Carbene v1.0.0 统一三区包豪斯 2D 节点编辑器：左侧 18 元素栏 · 左下角成键/环系/弯箭头坞 · 顶栏「规范化 + 全部补齐氢 + 外观显示」· 右下角复刻主画布选择/拖动/移动操作坞](docs/assets/screenshot-node-editor-2d.png)

![Carbene v1.0.0 统一三区包豪斯 3D 立体构建器：严格所见即所得、与 2D 一致的「规范化 + 全部补齐氢 + 外观显示」控制栏及右下角视角/撤销/橡皮擦坞](docs/assets/screenshot-node-editor-3d.png)

![Carbene v1.0.0 6 分类二字标题包豪斯设置中心：外观 · 画布 · 导出 · 计算 · 网络 · 系统](docs/assets/screenshot-settings.png)

![Carbene 5 标签页浅色包豪斯图文说明书：画布与漫游 · 绘制与编辑 · 反应推演 · 工具库 · 快捷键与版本对照](docs/assets/screenshot-manual.png)

<p align="center">
  <img src="docs/assets/screenshot-portrait-mobile.png" alt="Carbene v1.0.0 移动端竖屏模式（390×844）：统一包豪斯上拉抽屉（42%/68%/90%）、三栏一键切换与完整 13 组件对齐" width="320" />
</p>

![Carbene v1.0.0 宏观实验引擎（Macro Lab）：浅色主题下高对比深色光学器皿视窗、自适应动力学时间轴与实时曲线](docs/assets/screenshot-macro-lab.png)

---

<a id="中文"></a>

## 中文

### Carbene 能做什么？

Carbene 把**画分子、查物性、推机理、算热力学与投料、导出实验单、看 3D 与波谱**放进同一个窗口，默认完全在本地运行、不强制联网、不绑定云账号。

你可以像用绿色软件一样直接双击运行 `Carbene.exe`（所有项目、配置与离线库都保存在同级 `data/` 目录里），也可以点开上面的 **Web Demo** 在浏览器里直接试用大部分功能。

### v1.0.0 正式版新特性亮点（13 组件「整栏 + 页签」工作区 · 单栏自适应零空隙 · 通用分批异构枚举 · 高区分度语义配色 · Macro Lab 重绘 · AI `ChemMarkdown`）
- **13 组件二层「整栏 + 页签」工作区与单栏自适应零空隙排布（`workspaceLayout.ts` · `DockSlotContainer.tsx` · `FloatingWidgetsHost.tsx`）**：
  - 清晰收敛为 **3 栏 × 13 组件**：`right1` 多功能查看器（**`视图` 置顶** · `反应 / 物化 / 立体 / 波谱 / 模板`，默认/最小 `351px`，支持 `单分子 | 反应动画` 切换与多选/多步分页）；`right2` 演算与草稿（`AI / 草稿 / 任务 / 健康`，默认/最小 `251px`）；`bottom1` 实验与筛选（**`几何数据` 置顶** · `实验计算 / 批量筛选表`，靠左 **`100px`** 均分竖排页签 + 等高合并按钮格：**单栏 `25–50px` / 严格封顶 `102–202px`**、**多栏 `50–75px` / 严格封顶 `202–302px`**，左轨零空隙且内容自适应滚动）。
  - **单栏堆叠与多栏等距页签**：多栏模式或单独展示时右侧页签与合并按钮格严格统一为 **`50×50px`** 正方形（拉宽页签最大 `75px`）；单栏模式下 `right2` 与 `right1` 上下并排时自动**均匀铺满整行零空隙**（默认 `351px` 下为 **`4×75px`**，手动拉宽拉窄实时自适应；关闭 `right1` 后自动回落 `251px` / `4×50px`）。双击分隔线或点 `组件 → 重置宽度` 一键复位，`组件 → 重置布局` 可将所有浮窗固定归位并重置默认宽度（不改变当前分栏模式）。
  - 新增 3 个专业面板：**`任务`**（ORCA / Gaussian / xTB / Psi4 量化输入生成器 + 实时脚本预览）、**`健康`**（聚焦价态 / 2D 原子重叠 / 反应未配平 / 同锅高危冲突 4 类可解释硬问题 + 一键定位居中与自动配平，旗舰教学关 **`健康 0 异常`**）、**`几何数据`**（`原子与坐标` 双向高亮 + XYZ、`键长与键角`、`构象能量`、`画布对比` 含 `Fsp³ / QED / SA / Lipinski` 与单行横滚 CSV 导出）。
  - 对称极简顶栏移除独立 `草稿`/`AI` 按钮，将 `设置` 移至 `组件` 左侧；标签栏最右侧为 **3 枚纯图标布局按钮**；浮窗 `z-index` 严格封顶于 `30–48`。
- **通用分批构造异构枚举、高区分度语义配色与旗舰教学关配平**：
  - 新增通用可续算分批构造异构枚举器（支持 `C/H/N/O/S/P/F/Cl/Br/I` 任意中性闭壳层有机分子式，如 `C₆H₅Br` 毫秒级输出「溴苯」等首批 `50` 种唯一异构体并支持 `继续枚举下一批`；`设置 → 计算` 可配 **`50 / 100 / 200`** 批大小）。
  - 全面升级语义配色：默认卡片边框统一为高辨识蓝色，`arrowActive` 升级为统一 **`选中状态色`**（鲜艳橙黄 `#F59E0B` / `#FBBF24`，作用于选中卡片与选中/待重算箭头），并对催化剂、中间体（虚线橙框）、过渡态、光波、核反应等建立清晰色差。
  - 旗舰卡宾教学关全步严格原子守恒（显式补齐 `H₂O`/`Cl⁻`、整数计量比、`:CCl₂`/`:CH₂` 中间体虚线标记），开箱即 **`全部 0 · 错误 0 · 警告 0`**。
- **4 档包豪斯高对比度按钮规范、反应详情合并与统一 `百科图谱`**：
  - 新增 `.cb-seg-group` / `.cb-seg-active`（浅石凹槽 + 深炭墨白字高对比选中态）与 `.cb-btn-crisp`（纯净白底清晰深框），零硬编码 Tailwind 彩色类名（`tw_color_classes: 0`）。
  - 反应详情合并 `计算与产物` + `机理与弯箭头` 为连贯单轴视图，`[简洁 | 完整]` 移至最左侧并附画布全部步骤速切列表；`物化` 补齐实时 **相态与温度尺**，`立体` 取消限高并加对称拓扑概览，`波谱` 新增 **`四谱总览`**。
  - 左下角按钮升级为 **`百科图谱`**（与工具箱及 `添加物质` 双向联动，内置 `物质百科 | 机理图谱 (50 + 189)` 切换），修复画布 `showScratchpad` 锁定与两处重复图标（`SlidersHorizontal` / `Sparkles`）。
- **右上角状态进度指示灯、移动端横竖屏抽屉与 Macro Lab 真实相态重绘**：
  - 右上角指示灯固定紧凑宽度并内置 `2px` 细进度条，下拉升级为 L3 高对比筛选条、任务细进度条、左侧状态色条、相对时间与一键 **`复制日志`**。
  - 移动端竖屏（`390×844`）采用统一包豪斯上拉抽屉（`42%/68%/90%`）；横屏（`844×390`）压缩顶栏且底栏/侧栏**零重叠**。
  - Macro Lab 移除硬编码分子式白名单，改用 `resolvePhysicalState` 实时判定（`异丁烯 + HBr` 不再误判 `固相干烧`），并将 `test_tube_dry` 重绘为居中 `440×220` 教材级倾斜试管排水集气装置。
- **AI 副驾驶升级、无机金属卤化物相态与 CI 稳健性（`156/156 TS PASS` + `28/28 chem-core Rust PASS`）**：
  - 机理库多词分词 + 同义词联合检索 **189+ 机理库 + 50 套弯箭头图谱**；新增 `get_reaction_report` 与零依赖 XSS 安全 **`ChemMarkdown`** 渲染器；补齐 `FeBr₃`/`CrBr₃` `(s)` vs `TiCl₄` `(l)` 晶格能路由；`pages.yml` 支持 `CFAPI`/`CFID` 回退。

<details>
<summary><strong>历史版本更新日志（v1.0.0-rc.1 – v0.6.2）</strong></summary>

### v1.0.0-rc.1 新特性亮点（2D/3D 导航与主画布完全统一 · 线性配体与多原子臂对称修复 · Macro Lab 与全栈审计修复）
- **2D / 3D 节点编辑器「选择 / 拖动 / 移动」完整复刻主画布语义（`navOctant.ts` · `Editor2DCanvas.tsx` · `Editor3DBuilder.tsx`）**：
  - **选择（`V`）**：左键框选/点击编辑，右键拖动画布（3D 下旋转视角，Alt+左键平移选中原子）；
  - **拖动（`H`）**：左键拖动画布（3D 旋转），右键框选；
  - **移动（`M`）**：完整移植主画布 **左键按住 8 象限平滑巡航 + 右键短按瞬移居中 + 右键长按全图鸟瞰着陆 + `↑↓←→` 方向键平移**；统一 2D 编辑器主题背景变量与移动端可横向滚动操作坞。
- **2D 几何通用对称性与线性配体修复（`geometry.ts`）**：
  - 修复 `C(CH₂CH₂OH)₄` 等多原子延长臂在 `45° ×` 字布局下对折撞车（`14.8px → 安全净空`）并强制上下对称外展；
  - 修复 `C(C≡N)₄`、`[Mo(CN)₈]⁴⁻` 等 `sp` 线性配体折弯（`7°–45° → ≤ 2°` 严格同轴共线）。
- **宏观实验（Macro Lab）与浅色主题修复**：
  - 修复强放能（`ΔG <= -1800 kJ/mol`）时 `Math.exp` 溢出导致的 `NaN` 转化率；修复无水酯化产水误判水溶液、备注 prose 误触发颜色/气体与非温度阻断文案；固定装置观测区深色光学背景以彻底解决浅色主题下玻璃器皿反色看不清。
- **45 组随机反应批测人工审计修复 + 百科/移动端优化**：
  - 修复 `AgNO₃ + NaCl` 生成 `AgCl` 被误加共价键变 `[ClH-][Ag+]` 的 bug（现为纯离子对 `[Ag+].[Cl-]`）；
  - 修复共价有机叠氮误判为 `N₃⁻` 离子的 bug；升级酸性氢为**按原子局域官能团打分**（多官能团氨基酸优先脱 `-COOH` 而非脂肪胺 `N-H`）；
  - 校准 `SN2` BEP 能垒（`ΔG‡ ≈ 82 kJ/mol`），修正酸碱 `+-` 文案与 `Brδ⁺–Brδ⁻–FeBr₃` 化学式显示，补齐 Fischer 酯化热力学与系统命名；
  - 修复物质百科双卡颜色误判（溴苯不再标红棕）与 `—` 占位符泄露，并将百科弹窗升级为移动端自适应上下分栏。
- **物质分类与混合物库纠偏、中文相态标签与 6 分类设置中心（`substanceTaxonomy.ts` · `substanceEncyclopedia.ts` · `ThemeModal.tsx`）**：
  - 修复别名串类（`过氧化氢`/`甲醛`/`氨`/`碳酸` 移出混合物）、43 种无机盐误归无机酸、大小写正则缺陷（恢复 `1,152` 条醛酮醌归类）、`氯仿` 误标强质子酸与泛词误标催化剂（`432 → 14`），补齐 `97` 项常用混合物/溶液并实现 `0` 缺失常温相态；相态筛选标签统一为中文 **`气态 / 液态 / 固态 / 水溶液`**；
  - 将原本 19 段扁平堆叠的设置面板重构为包豪斯 6 分类标签页（外观与排版 / 画布与显示 / 单位与导出 / 计算与加速 / 网络与镜像 / 数据与关于），统一置顶提示栏、合并重复组、动态版本号与完整默认重置；补齐 `layerFocus.ts` 与关闭弹窗 Esc/无障碍属性。
- **编辑器氢控制重构与岩沙海葵毒素等大分子 2D 规范化（`EditorHydrogenBar.tsx` · `cageLayoutTemplates.ts` · `geometry.ts`）**：
  - 移除易混淆的 `3D 自动补齐隐式氢` 开关（3D 严格所见即所得），在 2D/3D 编辑器「规范化」右侧新增可撤销的 **`全部补齐氢`** 手动按钮，并将 `H智能` 重命名为 **`外观显示`**；
  - 新增 `bicyclo[3.2.1]` / `bicyclo[3.3.1]` 桥环模板、`refineEmbeddedBridgedRings`（无 64 原子上限）与 `compactLongChain2DLayout` 蛇形折返紧凑化，在 186 重原子岩沙海葵毒素（Palytoxin）上消除 `1.364×` 桥环拉伸并实现 **64 个 `(R)/(S)` 与 7 个 `(E)/(Z)` 构型 100% 零漂移**。
- **第一性原理熔沸点/热分解引擎与双头 `Physchem-GNN-v2` ONNX（`physicalStateEngine.ts` · `macroLabEngine.ts` · `export_suite_onnx.py`）**：
  - 修复 **Stein–Brown (1994)** 沸点分段公式倒置导致大分子出现 `-30000 °C` 估算异常的根因，升级熔点为 **Yalkowsky UPPER** 热力学方程（图拓扑柔性度 `Φ` + WL 旋转对称数 `σ`），并接入 **Eyring/Arrhenius 单分子热分解门控 `Td`**（沸腾前热分解自动标定 `bpC = null`）；
  - 全量移除硬编码估算兜底：纯单质直查元素周期表实测 `mpK/bpK`，离子盐改用 **Kapustinskii–Jenkins–Glasser** 晶格能与 Pauling 电负性离子度判据（区分共价 `TiCl₄` 与真实离子盐），修复知识库温度解析误抓 `分解放 N2` / `2M` 的缺陷，并合并 `macroLabEngine` 重复溶剂沸点表至 `SOLVENT_DESCRIPTORS`；
  - 将 `Physchem-GNN` ONNX 升级为 **7 输出双头（新增 `mpC`，融合 50 条精编 + 172 条离线库实测数据联合掩码训练，Bp MAE 13.5 °C / Mp MAE 20.4 °C）**，并在 Rust、Web ONNX 与主画布接入适用域（AD）门控 L2 异步缓存融合。
- **核化学与核素实验室（画布深度联动 · `nuclearChemEngine.ts` · `NuclearChemModal.tsx`）**：
  - 严格保持化学反应元素守恒门控不变，独立引入 `AtomNode.isotope`（Rust `chem-core` SMILES `[14C]`/`[235U]`/`[D]`/`[T]` 往返序列化）、`ReactionArrowKind::Nuclear` 双线紫/琥珀色核反应箭头与精确同位素质量计算；
  - 内置 ~110 种 **IAEA AME2020 / NUBASE2020** 关键核素 + **Bethe–Weizsäcker SEMF** 连续外推，覆盖衰变链追踪、解析 **Bateman** 方程（严格总核数守恒）、核反应 `A/Z` 配平与 `Q` 值/吸热阈值 `Eth`、Segrè 核素图与 $B/A$ 结合能曲线，并支持画布分子同位素上标标记（强制显式碳标签）与一键分子内 `β⁻/α` 嬗变写回画布。
- **工具箱高内聚重构与 11 工具 ↔ 画布双向联动（`toolboxRegistry.ts` · `canvasToolBridge.ts`）**：
  - 收敛重复量子入口为声明式 **4 大领域组 × 11 项工具** 注册表；通过统一纯函数桥接层为 **元素周期表**（放入画布 / 直跳核素）、**晶体与 XRD**（晶胞化学式写入画布）、**晶体场 CFT**（配位拓扑写入画布）、**滴定与烧杯**（酸碱体系写入画布）与 **物质百科**（一键定位当前画布物质）补齐双向联动。

### v1.0.0-beta.6 新特性亮点（IUPAC 4–10 配位相位规范与 45° × 外展 · 单环/卡宾命名 · 3D 交互修复 · Android Gradle 缓存）
- **4–10 配位 2D 等角相位规范与 $O(N+E)$ 碳标签预计算（`geometry.ts` · `MoleculeSvg.tsx`）**：
  - **4 配位**：单原子端基（`SO₄²⁻`、`CCl₄`、新戊烷）保持 **`+` 字正交**；含 ≥3 条多原子延长支链的对称季碳（季戊四醇、3,3-二乙基戊烷等）自动旋转 **`45°` 为 `×` 字交叉**并沿臂轴对称外展（左臂向左、右臂向右，彻底避免 卐 字风车与基团撞车）；
  - **5–10 配位**：5 / 6 / 7 / 9 配位保持顶点朝上（`-90°`）左右对称；8 / 10 等更大偶数配位带延长支链时自动错开半步相位（`22.5°` / `18°`），弦长拉长上限升至 `2.05×`；
  - 新增单遍 $O(N+E)$ `buildForceShowCarbonSet(graph)` 替代逐原子全图扫描。
- **超价诊断、离线 IUPAC 单环/卡宾命名与 3D 编辑器修复**：
  - **主族扩壳上限**：`runValenceDiagnostics` 区分卤素 `14e` 与稀有气体 `16e/18e`，彻底消除 `IF₇` / `[XeF₈]²⁻` 误报超价告警；
  - **单环碳环与二价卡宾命名**：修复显式 C–H 导致 `:CH₂ → cyclomethane` 与总链长误判 `cyclopentane` 的 bug，补齐 `:CH₂` / `:CCl₂` 等二价卡宾中英命名及单环碳环 `2k` 种最低位次编号；
  - **3D 编辑器交互与状态统一**：移动模式改为拖动期间原地预览、`pointerup` 单次提交撤销栈；拦截底层 mouse 事件消除选择框选与视角旋转冲突；接入 `customAtomDisplay` 并严格遵循 `autoFillImplicitH3D`；顶栏/状态栏在 3D 视图下同步显示 `3D 立体`。
- **测试严谨度、版本同步与 Android CI 容错（`144/144 TS PASS` + `13/13 Rust PASS` · `0 warnings`）**：
  - 修复 `#140` / `#143` 误读 `.x/.y` 导致的 `NaN` 假通过并新增 `#144` 全覆盖断言；同步根 `Cargo.toml` 版本号并为 `bump-version.mjs` 支持 SemVer 预发布版；`android.yml` 增加 `~/.gradle/caches` / `wrapper` 持久化缓存与多镜像回退缓解 Maven Central `429`。

### v1.0.0-beta.5 新特性亮点（2D/3D 节点编辑器统一包豪斯三区重构 · 自定义等角/立体投影 · SemVer 2.0 更新与 DirectML 缓存修复 · Cloudflare 自动部署）
- **2D 与 3D 节点编辑器彻底重写与视觉统一（`Editor2DCanvas.tsx` · `Editor3DBuilder.tsx`）**：
  - **修复 2D 节点编辑器严重交互缺陷**：框选命中、`selectionBox` 选区框、磁吸吸附与键/箭头起点全部严格对齐展示层坐标（彻底消除展开氢/等角排布后的偏移错位）；新增完整画布平移（Space / 中键 / 右键拖拽）、光标锚定滚轮缩放、打开自动居中与网格开关，拖动原子自动清除过期 3D 坐标；
  - **修复 2D↔3D 切换拉键错位**：`Editor3DBuilder` 新增混合 2D/3D 坐标一致性重建（`buildConsistentPos3Map`），2D 编辑后再切入 3D 不再出现异常拉长键；
  - **包豪斯三区统一布局**：2D 与 3D 编辑器采用完全一致的三区统筹设计——**左侧**双列 18 常用元素栏 + `118▾` 周期表 + 环/模板入口、**左下角**成键/构建横排坞、**右下角**完整复刻无限画布底部操作坞（选择/拖动/移动、刷新、撤销/重做、复制、全选、**红色橡皮擦**、聚焦/适应/网格、缩放），并剔除节点编辑器用不到的配平/计量按钮。
- **自定义显示模式补齐与高配位排布生效（`geometry.ts` · `InfiniteCanvas.tsx`）**：
  - 修复「自定义」显示模式下未正确应用非环高配位均匀排布的问题，并在自定义多选区新增 **「等角排布」** 与 **「立体投影」** 复选框（均持久化至工作区配置）。
- **核心健壮性修复、CI/CD 与全量测试通过**：
  - **SemVer 2.0 预发布版本更新检测**：修复前端 `compareSemverStrings` 与 Rust `compare_semver` 直接截断 `-beta.x` 导致预发布版无法检测到后续 beta 或 `1.0.0` 正式版的问题，并将 Web 端 `checkAppUpdate()` 改为读取 `__APP_VERSION__`；
  - **DirectML GPU 开关全量缓存同步与性能优化**：切换硬件加速时同步清空 `T5_ENGINE_CACHE`、`GRAPHEDIT_CACHE`、`SUITE_SESSIONS` 并重置 `RXN_ACTIVE_DEVICE`；`detect_dml_dll_support()` 改为 `OnceLock` 单次探测，避免重复读取 17.3 MB DLL；消除全部 Rust 编译告警并修复 `onnx_inference_runs_when_model_present` 闭壳层价态测试底物；
  - **Cloudflare Pages 自动部署**：`.github/workflows/pages.yml` 新增 `deploy-cloudflare` 任务，推送 `main` 后同步部署至 GitHub Pages 与 Cloudflare Pages；重拍修复 `README` 全部实机核验截图并清理历史未引用旧图。

### v1.0.0-beta.4 新特性亮点（2D 高配位正交/径向排布 · 离域离子规范化 · Joback–Reid 熔沸点模型 · 3D 显式氢与多元素构建 · DirectML GPU 加速）
- **全模式非环高配位正多边形均匀排布 + 复合结构子树刚体对齐（`geometry.ts`）**：
  - 统一按非环中心当前可见显式连接数自动规整：**4 配位 `90°` 正交十字**（`SO₄²⁻`、`Na₂SO₄`、`H₂SO₄`、新戊烷、`2-溴-2-甲基丙烷`、全展开甲基丙烷等）、**5 配位 `72°` 正五角星**（`PCl₅`、`Fe(CO)₅`）、**6 配位 `60°` 六角星/八面体投影**（`SF₆`、`[Fe(CN)₆]⁴⁻`）、**7+ 配位 `360°/n` + 自适应弦长拉长**（`IF₇`、`[Mo(CN)₈]⁴⁻`）；
  - 借助 Tarjan 桥边检测严格保护普通环、桥环、螯合环与手性立体中心，仅对非环高配位中心执行子树刚体旋转平移，同时修复环癸五烯（`C₁₀H₁₀`）环内反式 `C–H` 碰撞。
- **离域离子化学一致性与虚线对称偏移（`MoleculeSvg.tsx`）**：
  - 开启离域 π 键时，对 `SO₄²⁻`、`CO₃²⁻`、`NO₃⁻`、`RCOO⁻` 等非环离域基团自动均分端基分数电荷徽章（`½−`、`⅔−`、`⅓−`、`¼−`、`¾−`）并统一孤对电子计数；
  - 放射状离域键统一以「中心 → 端基」顺时针 `90°` 确定法向，实线与虚线对称偏移 `±2.6px` 严格居中于键轴线。
- **L2 熔沸点估算升级为 Joback–Reid 基团贡献法 + Stein–Brown 高温修正（`physicalStateEngine.ts`）**：
  - 替换原简化经验算式，引入 Tarjan 桥边环检测、`-COOH` / `-COO-` / `-NO₂` / `-C≡N` 复合基团与 C/O/N/F/Cl/Br/I/S/Si/P 环内/环外增量，并在 `Tb > 700 K` 启用 Stein–Brown 修正；重原子覆盖率低于 75% 时回退校准经验式并在说明中标明所用模型。
- **3D 编辑器与桌面端 DirectML GPU 实装**：
  - 3D 编辑器移除默认棱柱烷/默认碳偏置，新增 8 元素快速起手（`H/C/N/O/P/S/Cl/Fe`）与左侧 `H/I/Na/Cu` 元素格；默认开启「显示氢」实时 VSEPR 隐式氢渲染；「3D 弛豫」统一更名为「规范化」并自动居中重算视角；
  - 桌面端实装 **Microsoft.ML.OnnxRuntime.DirectML（1.24.4）** 共享执行提供器，全面接入 ReactionT5、GraphEdit-BE 与 31 个 ONNX GNN 套件（无支持设备时自动无感回退 CPU）；
  - 设置弹窗将「画布与编辑设置」与「计算与加速设置」解耦；2D 氢显示五档重命名为 `智能 | 全展开 | 杂原子 | 全合并 | 自定义`；顶栏全部 11 枚按钮字体与排布统一规范。

### v0.9.11 新特性亮点（Vilsmeier 酰胺活化 · 闭壳层离散价态与 C–F/三元环硬门控 · 单组分溶剂/分解推演 · 审计无误报）
- **一阶段确定性 Vilsmeier 型酰胺活化引擎（`DMF + Tf₂O / POCl₃ / SOCl₂ / (COCl)₂`）**：
  - 将 `N,N-二甲基甲酰胺 + 三氟甲磺酸酐`（以及 `POCl₃ / SOCl₂ / (COCl)₂`）升级为一阶段原子与电荷全守恒的亲电亚胺鎓盐活化反应，直接生成 `[Me₂N=CH–OTf]⁺ [TfO]⁻`（或氯代亚胺鎓盐与对应副产物），不再落入图编辑碎片猜测。
- **GraphEdit 闭壳层离散价态、高价硫伪补氢、多氟甲基 C–F 与全杂原子三元环四重硬门控（Web + 桌面端同步）**：
  - 严格校验离散闭壳层价态（`O(0)=2`、`S(0)∈{2,4,6}`、`N(0)=3`、`P(0)∈{3,5}`、`[C-]≤3`）与总价电子奇偶性，并拦截 `S(IV)/S(VI)–H` 伪补氢幻觉、多氟甲基（`-CF₃/-CF₂-`）室温自发 `C–F` 断键释放 `[F⁻]` 以及 `N/O/S` 全杂原子高张力三元环闭环。
- **单组分反应物推演解锁（单分子热分解 + 单组分溶剂冲突红框提示）**：
  - 选中单张物质卡片（如仅选 `Tf₂O` 置于 `DMSO` 或 `DMF` 中）时不再直接弹出「请至少选中 2 种物质」，而是自动检查单组分热分解与试剂–溶剂相容性冲突（命中即亮画布红框溶剂连线预警，稳定则返回「单组分当前条件稳定」）。
- **能垒剖面与 Web-Lite 审计自洽修复**：
  - 未实算活化能垒时，反应坐标能垒剖面改标「ΔG‡ 未评估（示意势能面）」而非硬编 `45 kJ/mol`；拦截态候选不再顶置 `ΔG` 与能垒曲线；Web-Lite 未配置本地 `ReactionT5v2` 时不再点亮 `ReactionT5v2` 徽标或在摘要中误写 `ReactionT5v2`。

### v0.9.10 新特性亮点（双遍溶剂冲突预检 · 画布红框溶剂连线 · GraphEdit 严格守恒与价态硬门控 · 审计一致性）
- **两遍溶剂–试剂相容性预检与多选实时预警**：
  - 新增确定性溶剂冲突矩阵（`< 1 ms`）：覆盖强亲电酸酐/酰卤/磷卤（`Tf₂O / POCl₃ / SOCl₂ / (COCl)₂ / PCl₅ / Ac₂O`）× 亲核酰胺/亚砜（`DMF / DMSO`）、强氢负离子/吸湿酸酐 × 水/醇相以及强氧化剂 × 醚类溶剂，并内置经典 Vilsmeier–Haack 与低温 Swern 氧化智能白名单豁免；
  - **多选阶段实时拦截**：在画布多选反应物时即显示高对比红框溶剂冲突条与「一键换为推荐溶剂（如 DCM）」按钮；若仍带冲突推演，主结论直接升级为「试剂与溶剂不相容」，并在画布上以**只读红框溶剂卡片 + 红色虚线**仅连线到发生副反应的试剂（不污染画布节点/边与二次推演）。
- **GraphEdit ONNX 桌面端与 Web 端同步硬门控（零化学废片）**：
  - 桌面端 Rust (`sidecar_graphedit.rs`) 与浏览器端 WASM (`webGraphEditOnnx.ts`) 同步新增过渡金属配位络合物拦截（防止拆解 `K₃[Fe(CN)₆]` 等配合物生成游离 `CN⁻` 碎片）、严格八隅体/价态上限（封禁 4 键中性 `N`、4 键 9 电子 `[C-]`、相邻同号电荷）以及全原子隐式氢总数二次校验；
  - 候选卡片中对违背守恒/价态的拦截项移除可点击的「仅作碎片写入」按钮，改以只读「已拦截 · 禁止写入」标识防止污染画布。
- **审计明细与状态自洽修复**：
  - 修复 Web-Lite 端未配置本地 ReactionT5v2 时误报「ReactionT5v2 已运行」、图编辑先打印「严格守恒」后全部拦截、过渡金属配位晶格误套 Benson 有机基团加和法及悬空弯箭头提示等 4 处状态矛盾。

### v0.9.9 新特性亮点（Cloudflare 全量 Web 端 · 杂化/VSEPR 与孤对电子化学严谨化 · 物质百科清洗 · 浅色图文说明书）
- **Cloudflare 托管全能 Web Demo（`https://carbene.pages.dev`）**：
  - **567,468 条物质全库直连 Cloudflare D1 + FTS5**：浏览器端免下载即可毫秒检索 Tier 0 精选 1 万 + Tier 1 PubChemLite 55.7 万全量物质库；
  - **31 个轻量化 ONNX 化学模型开箱静默全启用**：通过 Cloudflare Pages Functions `/api/models/:filename` 边缘缓存代理 + 浏览器 `Cache Storage` 空闲预热持久化缓存，首次打开网页即默认静默启用全部 31 个纯前端 WASM 模型（亦可在「本地引擎」中心查看状态或手动刷新；`ReactionT5v2 INT8` 保留在桌面端本地运行）。
- **化学严谨度全面升级（VSEPR / 杂化 · 金属孤对电子 · 能垒剖面 ΔG 一致性）**：
  - **VSEPR 与杂化分析**（`quantumEngine.ts`）：单原子离子（如 `K⁺`）不再误套 `sp / 180° / 直线型`；端基单配位原子（如 `=O / -O⁻`）标注「端基原子（无 V 型构型）」；自动识别硫酸根 `SO₄²⁻`、碳酸根 `CO₃²⁻`、硝酸根 `NO₃⁻`、磷酸根 `PO₄³⁻`、高氯酸根 `ClO₄⁻`、羧酸根 `RCOO⁻` 等共振等价氧原子并注明平均键级与平均孤对电子对数；表头明确标注 `孤对电子（对）`；
  - **金属单质孤对电子根治**：底层 Rust `chem-core` 与前端渲染器同步将过渡金属与主族金属单质/阳离子的八隅体 `lone_pairs` 置 `0`（避免 `Fe` 周围画 8 个点及误判 HBA/亲核位点），并在开启孤对电子显示时于零价金属右上角提供 `*` 标注与价层排布悬停说明；
  - **能垒剖面 `ΔG` 口径统一**：修复半经验 GFN2-xTB 出现正负号反转偏差时，反应坐标剖面终点 `P (ΔG ...)` 与主卡片 `ΔG` 符号不一致的问题。
- **物质百科与快速添加三类系统性清洗**：
  - 常规化学式展示与 Hill 检索解耦（`H₂O₄S → H₂SO₄`、`O₂S → SO₂`、`CCl₂O → COCl₂`、`CH₂O₃ → H₂CO₃`、`CK₂O₃ → K₂CO₃` 等，原 Hill 式保留在别名中供检索）；同 CAS 自动去重（保留稀/浓酸并列条目）；
  - 修正丁烷裸标致突变、乙烷误标刺激性/冗余易燃标签，统一极易燃气体词表并补齐轻烃窒息提示与规范 `H281` 措辞；隔离自动导入占位词条（徽章改为 `收录` 而非 `精选`）；
  - 分子卡片 3D 检查器修复 Wheland σ-络合物构象缓存混杂问题；点击单卡片查看完整详情面板与独立草稿本合一。
- **桌面端统一网络代理设置（无 / 系统代理 / 手动填写）**：
  - 「设置」新增网络代理栏目，支持**无代理直连**、**系统代理**（自动读取 Windows 系统代理及环境变量，默认）与**手动填写**（支持 `http://` / `https://` / `socks5://`），统一生效于 OpenBabel / xTB / ONNX 模型 / Tier 1 离线库下载、版本更新检查与外部 AI 接口（本地 `localhost` / `127.0.0.1` 模型服务自动直连），并随配置文件导出/导入持久化。
- **浅色系 5 目录图文说明书**：
  - 全面扩充应用内说明书至 5 大目录覆盖 v0.9.9 全部功能，并将全部内置 SVG 示意图升级为暖白纸面浅色包豪斯风格。

### v0.9.6 新特性亮点
- **二阶 3D 物理反应路径与防跳变刚体对齐**：
  - L1 通用实时物理路径升级为 **IDPP（Image Dependent Pair Potential）$1/d^4$ 距离矩阵插值 + 短程核斥力 FIRE 弛豫**，所有反应类型均可按真实空间排斥自然避让，消除原子穿模与非物理穿透；
  - L2 后台异步调用 `xtb --path` 计算真实量子化学最小能量路径并自动热替换；坐标更新采用 **Kabsch 刚体对齐**，无缝平滑衔接且不重置 3D 视角。
- **画布增量自动优化、分子卡片状态徽标与懒加载福井热图**：
  - 新增画布化学指纹增量调度器：每次新增物质、修改结构或反应推演后，仅对受影响或新增的分子自动排队调用计算引擎优化（画布拖拽、缩放与选中不会触发重算），完成前先显示传统构象并可随时点击进度条取消；
  - 每个分子卡片右下角显示 `已优化` / `未优化` / `优化中` 状态标注；分子检查器与电子热图按钮旁实时展示队列总体进度并支持一键取消；
  - 分子检查器手动优化升级为**「调用计算引擎优化」**，附带独立的多选引擎下拉框（`GFN2-xTB` / `GFN-FF`），与反应推演引擎设置完全解耦；
  - 切换至**福井热图（`f⁻` / `f⁺`）**时，若画布中存在尚未计算福井数据的分子，系统自动启动后台计算并在完成后直接渲染与缓存。
- **笔记本友好多线程、本地磁盘缓存与 DirectML GPU 硬件加速**：
  - xTB 侧车默认采用智能线程调度（合理控制 OpenMP 线程数并配置 `OMP_STACKSIZE=512M` 与多进程并发），避免 8 核笔记本风扇满载或界面卡顿，同时持久化缓存优化结果至本地 `data/cache/xtb_opt/`，相同分子与环境秒级命中；
  - ONNX Runtime（`ReactionT5v2` 反应推演模型）新增 **DirectML GPU 硬件加速**开关，支持 Windows 独显/核显加速并在不支持的环境自动无感回退 CPU。

### 计算引擎与推荐设置

桌面端可在「本地计算引擎」弹窗的 **计算与加速设置** 卡片中调整以下参数：

| 设置项 | 默认值 | 推荐与说明 |
| :--- | :--- | :--- |
| **画布更新后自动调用计算引擎优化** | 开 | 推荐保持开启。仅对新增或化学结构/电荷/溶剂发生变化的分子触发后台增量优化，普通平移、缩放或选中不会重复计算。 |
| **硬件加速** | 开 | 面向 ONNX Runtime（`ReactionT5v2` 反应推演模型）启用 Windows **DirectML GPU** 加速；若显卡或驱动不支持则自动回退至 CPU。半经验量子计算（`GFN2-xTB` / `GFN-FF`）仍由 CPU 多线程执行。 |
| **自动优化最大原子数** | `50` | 超过该总原子数（含隐式氢）的大分子将跳过自动后台优化，避免长时间占用 CPU；仍可在分子检查器中随时手动点击「调用计算引擎优化」。台式机可调高至 `80–120`。 |
| **线程调度模式** | `智能` | 推荐笔记本用户保持「智能」：自动为每个 xTB 进程分配适度 OpenMP 线程并限制并发任务数（如 8 核 16 线程机型默认约 4 线程 × 2 并发），在保证总吞吐的同时留出系统响应余量并降低发热。需要极限跑分或台式工作站可切换为「手动」自定义单任务线程数与最大并发数。 |
| **优化超时上限 / 反应路径超时上限** | `30 秒` / `60 秒` | 单分子构象优化与 `xtb --path` 反应路径的保护性超时阈值，防止个别难收敛体系阻塞队列；大分子或复杂过渡态可适当调高。 |
| **3D 反应路径模式** | `自动升级` | 「自动升级」会先毫秒级渲染 L1 物理路径，随后在后台异步调用 `xtb --path` 升级为真实量子化学路径；低电量或追求零后台开销时可切换为「仅快速物理路径」。 |
| **单分子默认环境** | `跟随反应条件` | 决定隐式溶剂模型（ALPB）的默认取值：可跟随当前画布反应条件中的溶剂，或固定为「气相」/「水溶液」。 |
| **默认理论级别** | `GFN2-xTB` | 自动优化默认采用精度更高的 `GFN2-xTB`；处理较大有机/生物分子且仅需快速构象时可选用 `GFN-FF` 力场。分子检查器中的手动优化下拉框可独立勾选多个引擎，不受此项限制。 |
| **本地计算缓存** | 自动启用 | 按分子结构、电荷、自旋、理论级别与溶剂键持久化保存至 `data/cache/xtb_opt/`，重复打开或切换热图无需重复计算；需要释放磁盘空间时可点击「清空缓存」。 |

### v0.9.3 新特性亮点（16 / 24 / 32 本地 ONNX 模型矩阵 · 多模型交叉核查 · 一键下载 · 高中化学 Web 100% 通过）
- **16 / 24 / 32 三档本地 ONNX 模型矩阵（纯 Rust `ort` 原生推理，彻底零 Python 运行时依赖；全部外置于 `sidecar/models/`，主程序 `Carbene.exe` 体积零增长）**：
  - **Lite 档（16 个模型，便携包 `< 50 MB`，同步 Web Demo 能力）**：内置 `GraphEdit-BE`、`RetroEdit-BE`、`Physchem-GNN`、`Reactivity-GNN`、`Barrier-GNN`、`Spectra-GNN`、`Condition-GNN`、`Thermo-GNN`、`Selectivity-Ranker-GNN`、`pKa-AcidBase-GNN`、`Redox-Potential-GNN`、`Solubility-Phase-GNN`、`PartialCharge-Dipole-GNN`、`Color-Optical-GNN`、`Hazard-GNN`、`Balancing-Stoich-GNN`，覆盖正向/逆合成图编辑、理化、能垒、波谱、热力学、酸碱/氧化还原、安全与配平；
  - **Standard 档（24 个模型 = Lite 16 + 8，搭配 56.7 万 `carbene_core.sqlite` 离线库）**：追加 `FrontierOrbital-GNN`、`Conformer-Strain-GNN`、`Mechanism-Step-GNN`、`Coordination-Ligand-GNN`、`Catalyst-Solvent-GNN`、`NamedReaction-Classifier`、`Forward-Ranker-Mini`、`Retro-Planner-Mini`；
  - **Extended 档（32 个模型 = Standard 24 + 8，搭配 `GFN2-xTB` 量子引擎）**：追加 `ReactionT5v2-forward INT8`（预训练 Seq2Seq 反应大模型，SHA-256 校验）与 `TransitionState-3D-GNN`、`Kinetics-Arrhenius-GNN`、`Photochem-Excited-GNN`、`Catalyst-Turnover-GNN`、`Polymer-Network-GNN`、`SolidState-Crystal-GNN`、`Ensemble-Verifier-GNN`。
- **引擎中心 32 模型统筹 UI 与一键下载**：
  - `LocalEnginesModal` 升级为四档页签（`全部 32` / `Lite & Web 16` / `Standard +8` / `Extended +8`）+ 化学领域标签筛选，支持**整档一键批量下载**与**单模型一键下载**，自动从 GitHub Release 拉取并校验至 `sidecar/models/`。
- **多模型交叉核查共识与简洁/完整分层候选界面**：
  - Stage 2 多轨生成（Top-10 候选）并行接入 `Barrier-GNN`、`Selectivity-Ranker-GNN`、`Hazard-GNN` 与 `Ensemble-Verifier-GNN` 交叉核查并结合 RRF 共识与物理守恒门控统一排序；
  - **简洁模式**默认仅显示可能性最高 **#1 候选**，支持手动点击下拉展开查看更多（最多 **10 种**）；**完整模式**默认按可能性从高到低展示**前 10 种候选**及各模型核查明细（`ΔG` / `ΔG‡` / 轨道共识 / 交叉核查备注）。
- **高中化学全册 62 反应 Web 端 100% 通过（`135/135 TS PASS` + `39/39 Rust PASS`）**：
  - 覆盖高中化学金属（26 组）、非金属（18 组）、有机（18 组）共 **62 组**核心反应，纯前端 Web 引擎 **62/62（100%）通过**并固化为永久回归测试 `#135`；全量 31 个本地 GNN ONNX 与 `ReactionT5v2 INT8` 均通过 Rust `ort` 实测兼容性测试。

### v0.9.1 新特性亮点
- **全新极简顶栏、收藏夹、独立组件与设置中心**：
  - 顶栏全面移除冗余下拉箭头图标与重复撤销/重做按钮，重排为「搜索（**输入空格即显示全部候选**，底栏左侧新增「查看分类」直达完整添加界面）· **收藏夹** · **组件**（独立多选开关） · **工具箱**（三类重整，移除冗余入口） · **保存 / 导出**（单击直出多格式菜单） · **设置**（集中管理主题配色、缩放比例与 **JSON 配置文件导出/导入**，收藏夹随配置持久化）」；
  - 添加物质分类重整为 11 项有序栏目：`全部分类 · 收藏夹 · 溶剂 · 常见酸碱 · 单质 · 盐与氧化物 · 氧化与还原剂 · 催化与金属试剂 · 气体 · 有机原料 · 药物与天然产物`。
- **双区底部操作坞重构、八象限漫游与直编缩放**：
  - 左下角升级为纯文字零图标操作坞：`添加物质 · 机理图谱 · 外观显示 · 说明书`；「外观显示」上拉框最底部新增「横竖屏布局（自动 / 竖屏 / 横屏）」切换，并针对手机竖屏（`390×844`）做了视口防溢出钳位；
  - 右下角重构为 `[选择 | 拖动 | 移动]` · `[撤销 | 重做 | 刷新 | ≡ 恢复足量]` · `[聚焦 | 适应 | 网格]` · `[缩小 | 放大 | 可单击直接输入数值的比例%]`；
  - 真正区分「拖动」与「移动」：**移动模式（M）**支持画布中心八象限按住左键持续漫游（离中心越远越快）、**右键短按瞬移居中**与**右键长按全局鸟瞰瞄准着陆**。
- **四目录 SVG 图文说明书**：
  - 「画布快捷键与鼠标操作说明书」升级为四大目录（画布导航与操控 / 分子与反应推演 / 组件外观与设置 / 快捷键速查），内置八象限漫游罗盘、右键瞬移/鸟瞰流程图、碰撞混合与拉线步骤对照图、工作台三区布局图等矢量图解。
- **Web 端 GraphEdit-BE ONNX 真模型接入 + 图级 ReactionT5 升级（`134/134 PASS`）**：
  - Web Demo 与 Android WebView 预置 **1.06 MB `graphedit_be.onnx`** 神经图编辑模型及本地离线 `onnxruntime-web/wasm` 运行时（零 CDN 依赖，免 COOP/COEP 头），与桌面端 `sidecar_graphedit.rs` 共享严格 16 维特征编码与原子/价态守恒校验；
  - `Web-Lite ReactionT5` 由早期正则匹配全面重构为基于 OpenChemLib 分子图的拓扑编辑引擎，支持任意酮/醛还原、芳环邻对位/间位定位基 SEAr、通用 Fischer 酯化、烯烃马氏/反式加成、伯/仲醇氧化与通用卤代烷 SN2，并通过桌面端 `1440×900` 与移动端竖屏 `390×844` 双分辨率实机 E2E 零异常自查；同步修复 Android APK CI 编译问题。

### v0.9.0 新特性亮点
- **全栈语言与构建链跃迁（React 19 · TypeScript 7 · Vite 8 · Tailwind CSS 4 · Rust 2024）**：
  - 前端全面升级至 **React 19.3 + TypeScript 7.1 + Vite 8.4 (Rolldown) + Tailwind CSS 4.3 (`@tailwindcss/vite`)**，生产构建耗时降至 `~2.5 s`；Rust Workspace 全量迁移至 **Rust 2024 Edition**，CI / Web Demo / Android APK / Release 全线升级至 Node.js 22 并修复 Windows Release 构建中 `export_graphedit_onnx.py` 的 UTF-8 编码问题。
- **宏观实验引擎（Macro Lab）彻底重写**：
  - 推出真实动力学与传热驱动的宏观实验模拟器：支持**自适应时间轴**（按半衰期 $t_{1/2}$ 自动匹配 `ms / s / min / h`，支持线性/对数刻度与 `0.5× / 1× / 4×` 倍速播放）、**动态颜色插值**（如液溴红棕→无色、Cu²⁺/Fe³⁺ 络合变色）、**全量气体识别与理想气体体积曲线 $V_{\text{gas}}(t)$**（覆盖 `O₂ / HBr / HCl / NO₂ / Cl₂ / SO₂ / H₂S / NH₃ / CO₂ / H₂ / N₂`）、**沉淀平滑生长**（`AgCl / BaSO₄ / Al(OH)₃` 等）、**集总热容温升 ODE $T(t)$** 与实时 `pH(t)`；
  - 新增**倾斜硬质试管（干态热分解）**、圆底烧瓶、导气集气、回流冷凝、Schlenk 与高压釜多装置动画 SVG；支持**单反应物热分解**（如 `KClO₃`、`CaCO₃`）、画布多反应一键切换下拉菜单及按固/液/沉淀智能分流的后处理 SOP。
- **Web 端轻量 xTB / ReactionT5 替代引擎（`Web-Lite-xTB` & `Web-Lite-T5`）**：
  - 在无本地 GFN2-xTB 与 ONNX 二进制的 Web Demo / 移动端浏览器中，内置纯 TS/WASM 的轻量热力学与反应预测引擎（NIST-JANAF 无机标准 $\Delta G_f^\circ$ + Benson 基团贡献 + Onsager/Born 隐式溶剂化 + 轻量化福井指数 $f^-/f^+$ + 原子守恒门控），无缝接入二阶段校验管线，显著提升浏览器端与移动端反应推演准确率。
- **核心 Bug 修复与移动端/桌面端交互精修（`130/130 PASS` + `38/38 Rust PASS`）**：
  - 修复 `.r2c` 画布文件打开无反应及双击/命令行直开 `.r2c`（Rust `stoich_dag` 全面保留 `catalysts` 字段与 `notes`/`overlays` 缺省容错）；
  - 修复 `chem_core_wasm` 未随内核重编译导致 Web/移动端将 `K⁺`/`Na⁺`/`Li⁺` 等离子盐误补隐式氢（如 `KClO₃` 被显示为 `KHClO₃`、`KNO₃` 变为 `KHNO₃`）的跨端缺陷；
  - 全局实现「共用反应物 + 预催化剂原位活化 → 自动归入催化剂栏」（如 `Fe + Br₂ → FeBr₃` 催化苯溴代）及 3+ 组分催化反应零覆盖排版；全面移除生成物标题中的 `↑`/`↓` 箭头（保留电子自旋标注）；
  - 重构四阶段物化溶剂推荐管线（固/气相无溶剂识别 → 反应性排除 → Clausius–Clapeyron $T_b(P)$ 与紫外截止波长过滤 → 多反应物共溶与机理评分），修复 `MnO₂` 催化 `KClO₃` 热分解（≥ 430 K）在 Web 与移动端的预测与无溶剂推荐；
  - 修复多碎片离子化合物（如 `KAl(SO₄)₂`）初始 3D 离子丢失与 xTB 优化后硫酸根孤立的配位虚线渲染；
  - 画布右下角栏新增「移动」模式（键盘方向键 + 鼠标方向单击平移）与「刷新」重载按钮；修复「添加物质」搜索框聚焦双边框；修复移动 Web 端单指框选、顶栏图标单色规范与底部计量栏完全收起。

### v0.8.2 新特性亮点
- **反应条件栏全面重构（温度 · 压力 · 光照同行排布 + 自动单位换算 + 彩色图标状态指示器）**：
  - 桌面端多选条件条精简为两行：**温度、压力、光照**严格同行排布（仅在竖屏移动端自动换行），「水平对齐」精简为「对齐」；
  - 温度（`K → °C → °F`）、压力（`atm → bar → kPa → MPa`）与光照（`nm → eV → kJ/mol`）全部升级为**点击循环切换单位并自动实时换算数值**；暗态下光照输入框占位符改为「无」，消除状态重复；
  - 去除原生下拉框，升级为紧凑**彩色图标指示按钮**（点击弹出常用预设浮卡）：
    - **温度（开尔文取整七档彩虹）**：`< 120 K` 深冷（紫 · 液氮 77 K）、`120–220 K` 极低温（靛 · 干冰浴 195 K）、`220–280 K` 低温（蓝 · 冰水浴 273 K）、`280–320 K` 常温（绿 · 298 K）、`320–480 K` 加热（黄 · 353 K）、`480–1200 K` 高温（橙 · 800 K）、`≥ 1200 K` 超高温（红 · 1500 K）；
    - **压力（六档定制仪表指针 + 爆压图标）**：`< 0.01 atm` 真空（紫 · 指针向左）、`0.01–0.8 atm` 低压（蓝 · 左上）、`0.8–1.5 atm` 常压（绿 · 向上）、`1.5–50 atm` 高压（黄 · 右上）、`50–500 atm` 超高压（橙 · 向右）、`> 500 atm` 超超高压（红 · 爆炸图标无指针）；
    - **光照（ISO 21348 六档）**：暗态（灰 · 月亮）、红外线（暗红 · 波纹）、可见光（琥珀 · 太阳）、UVA / UVB / UVC（靛/紫 · 光束与闪电）。
- **`DIBAL-H + 强无机酸` 化学全断键修复与教学关规范命名（`121/121 PASS`）**：
  - 修复 `DIBAL-H + 浓 HNO₃`（及 `HCl / HBr / HI / HClO₄`）错误残留 `i-Bu₂Al–ONO₂` 的问题：彻底断裂 `Al–H` 与两条 `Al–C` 键，生成原子与电荷严格守恒的 `Al(NO₃)₃`（硝酸铝）`+ 2 i-C₄H₁₀↑`（异丁烷）`+ H₂↑`；
  - 清理卡宾/自由基教学关卡片标题中多余的括号提示，严格遵循标准化学命名并自动迁移旧缓存标签页。
- **Web `Demo` 独立浅灰徽标、关闭标签页保存提示与 NSIS 安装卡死修复**：
  - `Web Demo` 徽标脱离桌面端金/银/铜金属体系，采用独立**哑光浅灰**配色，与 `Standard` 银色保持清晰区分度；
  - 直接点击关闭非空画布标签页（`×` / 中键 / `Alt+W` / 右键菜单）时弹出「保存 / 不保存 / 取消」防误关提示；
  - 修复 Windows NSIS 安装包在 `Create shortcut` 后因隐藏 WinForms 对话框阻塞导致进度条卡死的问题（默认静默完成标准版安装并增加下载超时容错）。

### v0.8.1 新特性亮点
- **无机 GEM 热力学基线补全、足量/过量自动化学计量分配与 `P₄S₃ + 浓 HNO₃` 修复**：
  - 扩充 `thermo_supplement.json` 45 种 298.15 K 标准无机物热力学基线（含 `P₄S₃`、`H₃PO₄`、`HNO₃`、`NO₂/NO`、`KMnO₄`、`BaO₂`、重金属硫化物及常见铵盐/锌盐/碳酸氢盐/磷酸盐/硅酸盐），并在 Rust GEM 端接入基于 Pauling 共价键能的三律估算器，彻底消除无机热力学缺失基线回退；
  - 支持「足量 / 过量」反应物自动按化学计量放大进料摩尔数，修复 `HNO₃` 强氧化体系常温动力学过滤（抑制 `P₄O₁₀`、`H₂S`、`N₂` 等非物理产物），实测 `38 HNO₃ + P₄S₃ ⟶ 4 H₃PO₄(s) + 38 NO₂(g) + 10 H₂O(l) + 3 H₂SO₄(l)`（$\Delta G = -4013.3\text{ kJ/mol}$）；
  - 纯无机强氧化体系默认推荐水相或浓酸自身液相（不再错误推荐 DCM，亦不显式禁用任何溶剂）；
- **高中/大学经典有机与无机通则全量覆盖（`120/120 PASS`）与 UI 细节修复**：
  - 补全炔烃加成、烯烃水合、苯硝化/加氢（兼容 Kekulé 写法）、卤代烃醇相 E2 消去、醇脱水与 Cu/Ag 催化氧化、醛氧化、酯酸催化水解、烷烃卤代、燃烧及 `H₂S + 浓 H₂SO₄/HNO₃`、`Zn + NaOH`、重金属硫化物 $K_{sp}$ 沉淀与 `Al + 稀酸` 置换等通则；
  - 彻底去除搜索输入框遗留底部边框线；将「2D 原子显示」移至「视图」菜单首位，统一卡宾教学关边内中间体展示并自动迁移旧缓存；
  - 反应条件栏新增**光照波长 `nm` 数值输入**，并为**温度 / 压力 / 光照波长**三项参数右侧均配备状态指示与一键预设下拉框（`低温/常温/加热/高温`、`真空/低压/常压/高压/超高压`、`暗态/UVC/UVB/UVA/可见光/红外线`）；
  - Web 在线试玩统一更名为 **`Web Demo`**（避免与 `Desktop Lite` 混淆），并与 Android APK 共用竖屏/横屏响应式排版，支持自动识别旋转与在「视图」菜单中手动切换 `自动 / 竖屏 / 横屏`。

### v0.8.0 新特性亮点
- **分子检查器五栏重构（`视图 · 物化 · 立体 · 波谱 · 模板`）与 3D 视角工具栏**：
  - 将右侧分子检查器重组为逻辑清晰的五大栏目：**视图**（3D 构象 / 表面 / 轨道 + 新增浮动 3D 视角工具栏，支持缩放、四向 30° 旋转、自动旋转与重置居中）、**物化**（理化/pKa、量化/轨道、配位分析 CFT 三子标签）、**立体**（CIP `R/S` 与 `E/Z`、杂化/VSEPR 及统一归入的异构体/互变/共振展开器）、**波谱**、**模板**；
  - 晶体场理论（CFT）同步进驻顶栏工具箱；反应详情弹窗合二为一（统一分步机理与可视化图谱），审计切换升级为「简洁 / 完整」滑块并修复宏观实验过程（Macro Lab）绑定。
- **2D 立体楔形/虚线键通用化（含显式氢展开）与 `P₄S₃` 笼状模板**：
  - 显式氢全展开（`show-H: all`）后，自动按 OpenChemLib IUPAC 规则将楔形/虚线立体键重新指派至 `C–H / X–H` 键（纯显示层计算，不污染底层节点图）；
  - 笼状等轴测投影模板新增 **三硫化四磷（`P₄S₃`）** 并引入可选的教材式立体透视楔形/虚线键提示（`computeCageStereoBonds`），自动渲染 3D 笼状纵深透视。
- **Diels–Alder *endo* 立体选择性、物态与动力学修复**：
  - 修复刚性多环酸酐（如降冰片烯-5,6-二甲酸酐）误判气态 `(g)`、2D 桥碳重叠、缺少 *endo* 楔形/虚线构型、`1,3-丁二烯` 命名与 ReactionT5 竞争路径保留问题；协同周环反应按钮文案严谨化为「查看协同过渡态 / 机理」。
- **多离子复分解全沉淀与结晶水守恒修复**：
  - 抽取共用难溶盐规则表 `ionicSolubilityRules.ts`（补全 `Al³⁺ + OH⁻ → Al(OH)₃↓`），重写 `buildIonicPrecipitationProducts` 以收集全部离子与结晶水，修复 `[OH⁻]` 误标 `O⁻` 与 `Al³⁺` 阳离子识别；
  - 实测 `2 KAl(SO₄)₂·12H₂O + 3 Ba(OH)₂ ⟶ 2 Al(OH)₃↓ + 3 BaSO₄↓ + K₂SO₄ + 24 H₂O` 与 `Al₂(SO₄)₃ + 6 NaOH ⟶ 2 Al(OH)₃↓ + 3 Na₂SO₄` 原子与电荷严格守恒。
- **`.r2c` 工程文件读写、卡宾 3D / 中间体与 `P₄S₃` 立体断口精修**：
  - 全新 `.r2c`（`schemaVersion: 2`）本地工程文件格式：支持 `Ctrl+S` 原路径原子覆写（自动防损坏与路径安全校验）、`Ctrl+Shift+S` 另存为与对话框打开，并向下兼容旧版 `.chemdoc`；
  - 重构卡宾教学关为含可展开中间体（`[Cl₃C⁻]`、`[1,3-双自由基中间体]`、`[单线态卡宾协同过渡态 TS‡]`）的现代路线；修复 3D 视图中二甲基环丙烷氢原子丢失（持久化 `ChemGraph.sdf_3d`）及单线态卡宾 `:CCl₂` 误呈直线型问题（V2000 写出 `val=2` + `M  RAD  1` 并在 3D 端执行 VSEPR 弯曲构型校正）；
  - 校正 `P₄S₃` 凸笼前侧实楔形键透视方向、为前景实楔交叉键添加留白断口光晕、放宽左侧/中间 S 孤对电子间距，并取消卡片底部 IUPAC 系统名末尾截断；将 22 条快捷物质预设抽离至 `src/data/quick_substance_presets.json`。
- **通用无机/有机反应通则与回归门禁（`119/119 PASS`）**：
  - 新增 `inorganicGeneralRules.ts`（单物质热分解、氧化物/过氧化物水合与酸碱、卤素/硫/硅/铵盐经典反应、三组分 `Cl₂ + SO₂ + H₂O`、硫代硫酸盐酸性歧化、多相催化加氢与酯碱催化皂化图重写），所有产物严格通过全局元素与电荷守恒门控，通过 61/61 大学化学规范反应基准校验；
  - 针对全栈 Fuzzer 高频未覆盖项，新增 **β-二羧酸（丙二酸类 `≥ 403 K`）与 β-酮酸（`≥ 333 K`）六元环协同热脱羧**、**`Cl₂/Br₂ + H₂O₂ → 2 HX + O₂↑`**、**`MnO₂ + 4 HCl —[Δ]→ MnCl₂ + Cl₂↑ + 2 H₂O`** 及高温/铁/银催化 `H₂O₂` 歧化分解，并修复嘧啶/萘啶酮/O-磺酰基羟胺等弱碱在 `pKa` 与酸碱推演中的假阳性，同时将 `手性标注 (R/S · E/Z)` 接入顶栏「视图」菜单；
  - `tests/kernel.test.ts` 全量 **119/119 PASS**、WCAG 对比度审计 **559/559 PASS**；全栈 Fuzzer 200 例已判定 **160/160 PASS（0 失败）**。

### v0.7.2 新特性亮点
- **2D 原子显示 5 档模式 + 自定义三项独立开关**：
  - 顶栏「视图」下拉框升级为 **「2D 原子显示」五档预设**（`智能` / `全展开` / `杂原子` / `全简化` / `自定义`）：**「全展开」**同步显式标出全部骨架碳 `C` 与全部 `C–H / X–H` 键；**「智能」**规则升级为“独立基团（如单独的 `OH⁻`、`SH⁻`、`H₂O`、`NH₃`）与不含碳骨架的无机含氧酸（`H₂SO₄ / HSO₄⁻ / HNO₃ / H₃PO₄`）完整展开，仅当杂原子基团连接到碳骨架时才简化合并”；勾选**「自定义」**时展开第二栏三个独立多选框（**`骨架碳` / `碳氢` / `杂氢`**），可自由组合示性式（如 `CH₃–CH₂–OH`）或任意展开粒度。
- **元素周期表 4 套电负性标度（Pauling / Allen / Allred–Rochow / Mulliken）**：
  - 在「电负性」周期律热图视图内新增单标度次级切换条（`Pauling` / `Allen 光谱` / `Allred–Rochow` / `Mulliken`，热图严格单标度渲染不混排），完整覆盖 `He / Ne / Ar / Kr / Xe / Rn` 全部稀有气体；
  - 单元素详情卡片新增 4 标度电负性对照；对无 Pauling 定义的稀有气体（`He / Ne / Ar`）默认主显 **`Allen`** 标度并保留 `Pauling: —（无稳定中性共价键）` 说明。
- **Cr(VI) / Mn(VII) 高价过渡金属强氧化剂 × 氢负离子全守恒产物修复（`PCC + DIBAL-H` 等）**：
  - 扩展 `buildInorganicRedoxProducts`：完整支持氯铬酸吡啶鎓（`PCC`）、`CrO₃`、重铬酸盐（`K₂Cr₂O₇` / `Na₂Cr₂O₇`）与高锰酸盐配合 `DIBAL-H`、`LiAlH₄`、`NaBH₄/LiBH₄` 及碱金属氢化物（`NaH/KH/LiH`），自动生成原子与电荷严格守恒的化学计量产物（例如 `2 PCC + 2 DIBAL-H ⟶ Cr₂O₃↓ + Al₂O₃ + 2 Py·HCl + 3 i-C₄H₁₀ + i-C₄H₈↑`）；
  - 修复无水反应报告将 `Cr(VI)` 误并入 `Mn(VII) / MnO₂↓` 摘要的归类错误，细分为 `Cr(VI) → Cr₂O₃↓` 与 `Mn(VII) → MnO₂↓`。
- **推演候选区空白兜底修复与黄金门禁回归扩展**：
  - 修复一阶段返回空产物且二阶段在「简洁」视图下无可展示候选时「推演产物与候选方案」出现空白内容区的问题，改为明确提示已被物理守恒门控拦截的候选数量并提供一键切换「完整」审计视图入口；
  - 将 `PCC + DIBAL-H` 纳入 `tests/kernel.test.ts` 与 `benchmarks/golden_suite.jsonl` 双指标黄金回归门禁，守住正向召回与阴性拦截零回退。
- **Android ARM64 CI 构建缓存与多镜像容错**：
  - `android.yml` 为 `onnxruntime-android` AAR 增加 `actions/cache@v4` 持久化缓存与 `Maven Central / Google GCS / 阿里云` 三镜像自动重连回退，彻底消除 HTTP `429` 瞬时拉取失败，并支持手动 `workflow_dispatch` 将 `Carbene-0.7.2-android-arm64.apk` 直传指定 Release Tag。

### v0.7.1 新特性亮点
- **大学化学级交互式元素周期表（全 118 种元素 + 8 种周期律热图）**：
  - 点击任意元素一键展开完整大学化学原子结构与周期律详情：包含完整/简写电子排布、K–Q 壳层分布、**洪特规则轨道盒与未成对电子/顺逆磁性判定**、最外层电子四量子数 $(n, l, m_l, m_s)$、20 种异常构型（如 `Cr / Cu / Au` 等）标注，以及 Pauling 电负性、第一电离能、第一电子亲和能、共价/范德华半径、熔沸点、密度、晶体结构、常见氧化态与无机化学要点；
  - 支持 **8 种周期律热图着色视图**（`分类` / `s·p·d·f 分区` / `电负性` / `第一电离能` / `第一电子亲和能` / `原子半径` / `熔点` / `沸点`），并可直接向画布或编辑器填入元素。

![Carbene 大学化学级交互式元素周期表：8 种周期律热图着色模式与可展开三栏详情（选中 Cr(24) 展示电负性热图、3d⁵4s¹ 半满异常构型、洪特规则轨道盒、6 个未成对电子顺磁性、四量子数与熔沸点等物理常数）](docs/assets/screenshot-periodic-table.png)

- **瑞士包豪斯四阶语义配色与全站 UI 精修（6 套主题全量 WCAG 通过）**：
  - 确立清晰一致的**黑 / 红 / 蓝 / 白四阶视觉规范**：**纯黑底白字**用于全部主行动按钮（如 `+ 添加物质`、`导出实验单`、确认/运行主 CTA）与 `DESKTOP / WEB / MOBILE` 平台徽标；**包豪斯红**用于全部**大类选择**按钮/线/图标/字体（顶栏面板与菜单激活态、画布主标签顶线、检查器大类标签底线、画布选择/拖动模式、周期表 8 种热图大类切换、外观风格切换与焦点线，以及危险操作）；**实心深蓝白字**保留给**细分选择**（细分类筛选、缩放档位、视图开关、单个元素选中等，同步适配全部 6 套主题，WCAG 对比度 `6.39:1 – 15.41:1`）；**纯白底色**用于顶部「加入画布」与次级按钮；
  - 修复「外观与配色」中**自定义配色**色块显示与实际应用不一致的问题（实时同步当前主题全部 7 项色值，新增「大类强调色」与「细分强调色」独立可调，并补全暗色自定义面板/边框映射）；
  - 全站搜索框去除下划线，顶部「加入画布」搜索框新增实时候选下拉建议；将**「鲜明 / 朴素」**风格切换统一收口至「外观与配色」弹窗内，并去除桌面端「工具箱」与顶栏「引擎」的重复入口。
- **GraphEdit-BE 预装检测与本地引擎弹窗修复**：
  - 修复桌面端预装 `data/models/GraphEdit-BE/graphedit_be.onnx` 时仍误显示失效下载按钮的问题：检测到本地预装 ONNX 后直接显示就绪路径并隐藏导入区；未预装时仅提供本地 `.onnx` 导入，移除失效的 GitHub Release 下载逻辑。
- **两大核心反应热力学与多组分竞争内核修复**：
  - **酸碱质子转移（以 `H₂SO₄ + KSCN` 为代表）**：在二阶段核验中将 `pKa-Eq` 优先级置于 GFN2-xTB 与共价 BDE 之前（确保已装 xTB 的 Extended 桌面端与多反应物/含旁观组分混合体系重算时同样不会绕过 `pKa-Eq` 回退至 `+116 kJ/mol` 或倒挂能垒 `106 kJ/mol`），并在全部 BEP 估算中强制守住过渡态物理下界 $\Delta G^\ddagger_{\text{fwd}} \ge \max(0, \Delta_r G)$；统一无溶剂固-液酸碱体系的半衰期胶囊与报告摘要为「本征瞬时；表观受溶解/传质控制」；修复产物原子守恒（`KH₂SO₄` → `KHSO₄` 硫酸氢钾，并扩充磷酸二氢盐/碳酸氢盐/亚硫酸氢盐/卤化物/硝酸盐命名映射）、主导互变异构体（`HSCN` → `HNCS` 异硫氰酸，`HBD = 1`、实测熔点 `-110 °C`）与无溶剂浓硫酸高危毒气（`COS↑ / HCN↑ / CS₂ / SO₂↑`）竞争预警；
  - **强路易斯酸上下文归类与离子对相态（以 `H₂SO₄ + DMSO + 无水 AlCl₃` 为代表）**：统一画布与二阶段写入至上下文催化剂判定（`AlCl₃` 遇强质子酸/DMSO 时自动归类为化学计量竞争活性组分，不再错置箭头上方催化位或标为“旁观组分”，同时保留 Friedel-Crafts 催化阴性对照），新增 `AlCl₃ + H₂SO₄ → HCl↑` 与 `AlCl₃·nDMSO` 危险级竞争路径并降级确定度，统一无溶剂净电荷离子对相态与 `[Me₂S⁺–OH]` 价键记号。

### v0.7.0 新特性亮点
- **瑞士/包豪斯视觉系统升级与「鲜明 / 朴素」双基调 6 套主题**：
  - 全站升级为克制通透的瑞士/构成主义视觉体系：默认**暖白**基底（`#FAF9F6` 画布 + `#FFFFFF` 面板 + `1px` 墨线）、**全站 0px 方角**、无框排版按钮配竖向分隔线；品牌 Logo 固定为**纯白方底 + 纯黑折线 + 纯红双电子点**（深色模式仅黑白互换、红色不动）；全站内置 **Sarasa UI SC（更纱黑体）**，「外观与配色」归入「视图」菜单；
  - 新增**「鲜明 / 朴素」**双基调分类，6 套内置配色分为**鲜明**（`暖白` / `冷白` / `暗夜`）与**朴素**（`温馨` / `护眼` / `灰阶`），全量通过 WCAG 对比度审计（主按钮与激活态视觉规范已于 v0.7.1 收敛为纯黑主行动 + 包豪斯红大类选择 + 实心深蓝白字细分选择）。
- **2D 四档氢显示（统一有机/无机智能规则 + 全图避碰）、对称画布交互与 3D 表面渲染修复**：
  - 顶栏「视图」新增 **2D 氢原子四档显示（智能 / 全展开 / 杂原子 / 全合并）**：**「智能」**模式统一有机与无机含氧酸规则（`HSO₄⁻`、`H₂SO₄`、`HNO₃`、`H₃PO₄`、`HCO₃⁻` 与醇/酚/羧酸/胺均默认合并 `OH / NH₂ / SH`，同时保留单核小分子几何与 `B–H / Al–H / Si–H / P–H / 金属 M–H` 显式键），并内置端基 120°/90° 排布与全图净空避碰算法；
  - 画布底部重构为构成主义双区操作坞，支持「选择/拖动」对称右键交互（选择模式右键平移、拖动模式右键矩形框选）；修复 3Dmol.js `VdW` 范德华表面与 `极性 (ESP)` 全原子 Gasteiger–Marsili 部分电荷静电势表面同步渲染；产物卡片写入严格幂等防重复。
- **架构升级：统一反应执行管线与零告警工程底座**：
  - 新增 `src/kernel/reactionPipeline.ts` 统一反应执行管线（`executeUnifiedReactionPipeline` 与 `buildEngineRuntimeRegistry`），将一阶段规则/热力学漏斗、二阶段异步 AI/量子校验（支持 `AbortSignal` 与耗时遥测）及宏观实验快照收口至单一强类型契约；
  - 彻底消除 Vite 打包时的 `chem-engines <-> chem-knowledge-data` 循环分包警告，并清零 Rust 侧全部 7 条编译告警；修复 Android CI 流水线自动将 `Carbene-0.7.0-android-arm64.apk` 挂载至 GitHub Release。
- **宏观实验过程模拟器（Macro Lab）**：
  - 全新交互式「宏观实验过程」实验室（顶栏「实验室」菜单 & 命令面板直达）：内置 5 种真实玻璃仪器装置（圆底烧瓶、回流冷凝、滴液漏斗、Schlenk 无水无氧、高压釜）与 3 种投料顺序；
  - 实时渲染密度驱动的液液分层/析晶/产气动画，提供基于 Eyring 能垒 $\Delta G^\ddagger$ 的时间演进转化曲线（可播放/拖动进度条）、绝热温升 $\Delta T$ 放热风险预警、基于 $\text{p}K_a$/$\text{Log}D$ 的交互式萃取后处理（Workup）两相分配预测，以及一键导出标准 ELN SOP。
- **2D 绘图与论文出版排版增强**：
  - 全画布多步反应式矢量导出新增 **`Angewandte Chemie (Wiley-VCH)`** 期刊预设（现共支持 ACS / RSC / Nature / Angewandte 四大期刊规范），并新增**纯黑白印刷模式、条件标注/收率/分子式/标题独立开关与键线粗细调节**；
  - 2D 超原子缩写库新增 10 组高频合成保护基与偶联基团（`Cbz`、`Bz`、`Piv`、`PMB`、`MOM`、`TBS`、`Ms`、`Tf`、`Bpin`、`OAc`），支持折叠/展开与计算层无损物化。
- **大规模随机审计与反应内核准确率加固**：
  - 针对 300 组随机多组分混合体系审计中暴露的系统性边界，修复杂芳环 6π 吡唑/吲唑/咪唑/三唑/四唑 NH 在双分子胺亲核耦合中的误命中；
  - 补全 Brønsted 质子转移与无机自发氧化还原的 `reactionClass`、`ΔG`、`ΔG‡` 与半衰期字段，并在非电离有机溶剂（`DCM` / 甲苯 / `CCl₄` / 无水 THF）下门控水相 `E°` 氧化还原误触发。

### v0.6.2 新特性亮点
- **物质搜索升级：固定 20 行响应式网格 + 显式候选确认栏**：
  - 桌面端默认 **5 列 × 20 行（100 条/页）**，高缩放比例或小屏视口自动收缩列数、保持 20 行不变（平板/横屏 `3×20` / `4×20`，手机竖屏 `2×20`）；
  - 修复 54 万 SQLite 离线库「进一步搜索」结果展示与置顶提示；取消 PubChem / OPSIN / 直接 SMILES 解析后的静默入画布，统一进入顶部候选栏人工确认后再加入。
- **双阶段热力学与动力学统一体验 + 无硬上限物理核验**：
  - 推演卡片统一呈现自由能变 **`ΔG`** 与 Eyring/BEP 活化能垒 **`ΔG‡`**，取消 `|ΔG| ≤ 2000 kJ/mol` 硬性上限，改由有限值检查、原子/电荷守恒、恒等反应 `ΔG ≈ 0` 校验及 xTB 单重原子构象塌陷门控兜底。
- **Brønsted 质子转移溶剂分级与杂芳胺/吲哚内核加固**：
  - 按溶剂介电常数分级判定质子转移：极性溶剂（$\varepsilon \ge 15$）以 $\Delta\text{p}K_a \ge 2.0$ 触发，低极性/非极性/无溶剂（$\varepsilon < 15$）按成盐 **Rule of 3（$\Delta\text{p}K_a \ge 3.0$）** 触发，并区分「正向主导平衡」与「近定量成盐」；
  - 系统性修复 2-氨基噻唑/2-氨基嘧啶等杂芳胺碱性误判，并在双分子亲核胺位点排除 6π 吡咯/吲哚 NH、磺酰胺、硫代酰胺与磷酰胺。
- **全平台实时分级徽标、复合反应 DAG 分流与 Android ARM64（v0.6.1–v0.6.2）**：
  - 首页顶栏与本地引擎中心按运行形态和补充包状态实时显示 **`Web Demo`**、**`Desktop / Mobile Lite · Standard · Extended`**；支持复合反应 `split_ratio` / `excess_independent` / `priority_cascade` 分流扇出、V2000 `M  RAD` 自由基读写与 Android ARM64 原生 ONNX 推理（`Carbene-0.6.2-android-arm64.apk`）。

</details>

### 核心功能

#### 1. 专业级 2D / 3D 统一编辑器与弯箭头反应推演
- **教材级 2D 排版与大分子桥环折返**：自动处理环系正多边形、**IUPAC 4–10 配位相位与 45° × 对称外展**、`sp` 线性配体共线、端基杂原子翻转（`HO–` / `–OH`）、链内杂原子垂直堆叠氢、`sp²` 羰基 `=O` 反角平分线校准 + 居中斜接双键，以及最宽角隙动态避让孤对电子；内置 **`bicyclo[3.2.1]` / `[3.3.1]` 桥环模板**与无 64 原子上限蛇形折返紧凑化（186 重原子岩沙海葵毒素 `(R)/(S)` 与 `(E)/(Z)` **100% 零漂移**）。
- **统一包豪斯三区 2D/3D 编辑器与氢控制**：2D 与 3D 共享完全一致的三区布局与主画布「**选择 / 拖动 / 移动（八象限巡航 + 右键瞬移/鸟瞰）**」语义；3D 严格所见即所得，顶栏提供 **`外观显示`** 切换与可撤销的手动 **`全部补齐氢`** 按钮；支持 `r`=`Br`、`Shift+R`=`R1`、`k`=锯齿碳链、3× 高清 PNG 复制与双向 SMILES / V2000 MOL / CDXML 交换。
- **三维笼状与桥环等轴测投影**：金刚烷、金刚烷胺、立方烷、降冰片烷、双环[2.2.2]辛烷、棱柱烷、`P₄S₃` 等自动按教材 3D 立体视角排布，交叉化学键自动带白色纵深断口。
- **标签自动避碰、手性检查与四级结构命名**：电荷、`(R)/(S)`、`(E)/(Z)`、HBD/HBA 标注自动避开化学键；产物卡片、副标题与分子检查器自动接入 **L1 核心 1 万库 → L2 55.7 万 SQLite → L3 PubChem InChIKey → L4 离线确定性 IUPAC + 《有机化合物命名原则（2017）》中文规则** 四级命名链（例如自动生成 `(2Z)-4-(2,3-二羟基丙氧基)-4-氧代丁-2-烯酸`）。
- **弯箭头推演与 304+ 模板库**：在同一张图上画双电子弯箭头（`2e`）或单电子自由基鱼钩（`1e`），按 `Enter` 自动结算断键、成键、形式电荷并生成含系统命名的产物节点（支持完整 118 种元素）；内置 **304+ 结构模板**（芳环、杂环、桥环、保护基、配体、常见药物），支持点击原子挂载或点击化学键并环融合。

#### 2. 浏览器式多标签页画布、直接拖拽推演与 25+189 机理图谱
- **浏览器式多标签页画布**：顶部标签栏支持 `localStorage` 自动保存、双击内联重命名、拖拽排序、中键/直接关闭、右键菜单（复制/关闭其他）、**`+ 新画布 ▾`** 快速开启空白画布或教学示范关、独立 `pan`/`zoom` 视口记忆，以及 `Alt+N`/`Alt+W`/`Alt+1..9` 快捷键。
- **显式多反应物与教材级方程式**：原生支持 `A + B ⟶ [中间体] ⟶ C + D` 超边方程、单向 / 可逆（`⇌`）/ 共振（`↔`）/ 逆合成（`⇒`）箭头与自动分层排版；活性中间体自动以**虚线边框 + `[ ⋯ ]` 方括号 + 自旋徽标**区分，过渡态标注 `[ ⋯ ]‡`。
- **卡片碰撞沙盒、全化学域无机平衡与多轨交叉共识**：
  - **IUPAC *Red Book* 分子式与四级第一性原理物态引擎 `(s)/(l)/(g)/(aq)`**：内部索引沿用 Hill 规范键，展示按 IUPAC 序格式化（如 `NaN₃`、`H₂SO₄`、`KMnO₄`、`NH₄Cl`）；按 **L1 实测库 / 周期表直查 → L2 `Physchem-GNN-v2` 7 输出 ONNX（AD 内融合）→ L3 修正 Stein–Brown (1994) 沸点 + Yalkowsky UPPER 熔点 + Eyring 单分子热分解 `Td` + Kapustinskii 晶格能** 四级流水线实时计算并标注「实测值 / 估算值」，零硬编码温度上限；
  - **反应类型 × 溶解度 × 安全一票否决（Safety Veto）溶剂引擎**：新增 `DMF` 选项，精确区分纯无机水相与「有机底物 + 离子亲核盐（如 `NaN₃`/`NaCN` + `R–Br`）」极性非质子 S<sub>N</sub>2 体系，并对叠氮 × `DCM`/`CCl₄`（防二叠氮甲烷震爆）、强氧化剂 × 醚/醇/DMSO/DMF、强氢负离子 × 水/醇实行硬性一票否决；
  - **Rust 离线无机热力学平衡求解器（NASA9 GEM + 水相 $E^\circ$/$K_{\text{sp}}$/$\text{p}K_a$）**：当一阶段未命中纯无机反应时自动跳过仅适于有机的 `ReactionT5v2`，直接基于内置 2,030 条 NASA Glenn CEA 9 系数热力学多项式运行两阶段单纯形吉布斯自由能最小化（GEM），并联立水相沉淀、金属置换、氧化还原与强酸置换硫氰酸盐/碳酸盐平衡；
  - **动态热力学相图实验室（T–x / P–x 连续平衡 · Pourbaix E–pH 相图）**：联动 Rust NASA9 GEM 与压力耦合方程实时扫描 200–3500 K 与 0.01–200 atm 气固/气相平衡拐点并一键写回画布；支持 `Fe / Cu / Zn / Mn / Al / Cr / Ag / Ni` 8 种金属全自动绘制真实 Pourbaix 免疫–钝化–腐蚀热力学边界；
  - **晶体与固相材料实验室（`.cif` 解析 · 3D 配位多面体 · 粉末 XRD 模拟）**：支持直接拖入标准 `.cif` 文件或浏览内置经典晶体库（NaCl、钙钛矿、金刚石、石墨、金红石、萤石、闪锌矿等），在 3Dmol.js 中实时渲染周期性超胞与透明配位多面体，并计算 `Cu Kα / Mo Kα / Co Kα` 粉末 XRD 衍射峰位与密勒指数 `(hkl)`；
  - **内置 BE 矩阵图编辑核 + 可选轻量化 `GraphEdit-BE` ONNX 扩展与 RRF 共识 UI**：内置零依赖 BE 矩阵键变推演，并支持在「引擎中心」按需挂载 ~1 MB 纯稠密 `GraphEdit-BE` ONNX 扩展，与 `ReactionT5v2` 及 `GFN2-xTB` 组成「图编辑 + 序列 + 量子热力学」多轨 RRF 共识裁决（天然严格原子守恒，杜绝 `[Rh]` 类幻觉晋升）；
  - **互动「亲手画弯箭头」机理闯关 + 立体/互变/共振展开**：内含 8 关经典极性取代、消除、亲电加成与卡宾环丙烷化/C–H 插入机理挑战，用户亲手从孤对电子/π 键拖拽弯箭头到亲电中心，内核按 BE 电子守恒实时判分；支持一键展开任意分子的 `(R)/(S)` / `(E)/(Z)` 立体异构体、酮–烯醇/酰胺–亚胺酸互变异构与共振极限式。
  - **多步 DAG 级联与片段级 SE(3) 3D 反应路径**：支持直接拖卡碰撞（N ≥ 3 调度、Hückel 芳香性、旁观离子感知 E° 配平）、下游步骤脏链一键全路线重算、片段级 SE(3) 四元数 SLERP 动画与 `GFN2-xTB --path` 多帧实算 XYZ 轨迹回放。
  - **直接拉线与边热力学**：从端口拖出连线或合并为共反应物（`+`）；任意反应边可一键 **`计算 ΔG`**（优先 GFN2-xTB，无后端时回退 L1 BDE + 熵变估算）。
- **50 套精绘弯箭头图谱 + 189+ 反应机理库 + 底物实时动态机理**：内置包含 Diels–Alder、`Sₙ1`、`SᴇAr` 硝化、格氏加成、Friedel–Crafts、Michael、Robinson、Baeyer–Villiger、Swern、臭氧化、Birch、Heck、Sonogashira、Grubbs 复分解、Wilkinson 加氢、Haber–Bosch、Fenton、SN1CB 等 **50 套语义几何锚定弯箭头动画**（自动避碰弯箭头求解器），并与全量 **189+ 条可检索反应机理库（含 Eyring ΔG‡ 能垒曲线）** 打通；针对用户自己绘制的卤代烃 / 烯烃 / 羰基底物，还能实时把弯箭头投影到底物骨架上演示。

![教材级单电子自由基鱼钩弯箭头图谱：三线态卡宾 :CH₂ 的 Skell 步进自由基加成机理](docs/assets/screenshot-triplet-atlas.png)

#### 3. 3D 构象、轨道与本地量子计算
- **实时 3D 构象**：自动生成经 MMFF94s 力场优化的 3D 结构，支持球棍 / 填充 / 棒状、范德华 / 极性表面、真实键长测量与前线轨道（HOMO / LUMO）体积等值面显示。
- **内置 GFN2-xTB 对接**：将开源 `xtb` 放进 `data/binaries/xtb/` 后，右侧 3D 面板即可一键运行 **GFN2-xTB 构象优化、福井指数热图（`f⁻` / `f⁺`）、隐式溶剂 `--alpb` 与 Hessian 分子振动动画**。
- **ORCA / Gaussian 工作流**：支持一键导出 ORCA `.inp` 和 Gaussian `.gjf` 输入文件，也支持直接拖入算好的 `.cube` 轨道文件或 `.out` 频率文件进行 3D 可视化（若本机已安装 ORCA 也可直接调用）。

#### 4. 波谱实测对照、HRMS 质谱、实验配料与生物大分子
- **波谱联动与实测镜像对照（JCAMP-DX / CSV）**：预测 ¹H NMR、¹³C NMR（支持 `CDCl₃` / `DMSO-d₆` / `D₂O` 溶剂切换与 HOSE 码归属）和 IR 红外谱图并同步高亮 2D 原子；支持直接拖入实测 `.jdx/.dx/.csv` 谱图，在上方预测/下方实测的镜像坐标轴中自动标出匹配度评分与 `CDCl₃ / H₂O / EtOAc / DCM` 等溶剂残余峰。
- **HRMS 高分辨质谱与 m/z 反推分子式**：精确卷积 C/H/N/O/S/Cl/Br/B/Pd/Pt 等天然同位素丰度，准确还原 `[M+H]⁺ / [M+Na]⁺ / [M-H]⁻ / [M+Cl]⁻` 精细同位素峰簇（如含溴 1:1、含氯 3:1），并支持输入实测 `m/z` 结合氮规则与不饱和度 `RDB` 反推候选分子式与 `ppm` 误差。
- **实战称量配料单 + 可视化滴定烧杯**：由画布多步路线反算或正算每一步限量底物、当量、纯度折算克重（`g`/`mg`）及密度体积（`mL`），一键导出可打印投料单；联动内置指示剂色卡与滴定管烧杯实时演示溶液变色、`dpH/dV` 突跃峰与微物种分布 `α₀..αₙ`。
- **理化与无机物化**：实时计算分子式、精确质量、LogP / TPSA / 可旋转键、离线 IUPAC 命名、Hückel 分子轨道、配合物晶体场（CFT）颜色与分裂能、Hammett pK<sub>a</sub> 微物种分布、多步逆合成树与氢原子波函数截面。
- **多肽与核酸构建**：输入 `pep:AGFV`、`dna:ATGC`、`rna:AUGC` 或 HELM v2 序列直接生成结构，并给出分子量、等电点 pI 或解链温度 T<sub>m</sub>。
- **结构式识图（OCSR）**：拖入或粘贴论文截图、教材图片，经视觉模型识别并校验价键后转为可编辑的 2D 分子。

#### 5. Tier 0（1 万条精选）+ Tier 1（56.7 万条 SQLite + 12 张参考表）+ PubChem 联网
- **Tier 0 内置精选极速库（10,035 条，含 97 项常用混合物）**：随程序内置 **10,035 条**核心化学物质（覆盖 GHS 危害标签、安全提示、典型用途、CAS 与实测物性），采用三维统一分类：**4 大化学域（`单质 / 无机物 / 有机物 / 混合物`）+ 7 类用途角色（`溶剂 / 酸碱 / 氧化还原剂 / 催化剂 / 合成剂 / 基础原料 / 生物学`）+ 中文相态筛选（`气态 / 液态 / 固态 / 水溶液`）**，常温相态 `0` 缺失，在「添加物质到画布」弹窗（桌面默认 **5×20 响应式网格**）与百科中**优先内存极速检索（`< 2 ms`）**。
- **Tier 1 离线核心数据库（v2.0.0，`carbene_core.sqlite`）**：桌面端支持读取 `<data_dir>/kb/carbene_core.sqlite`（内置在 Release 全量便携包/安装包中，或可在百科点击「导入 Tier 1 离线库」选择 `carbene-tier1-core-v2.0.0.zip` 安装），收录 **567,468 条去重物质**（Tier 0 + 557,468 PubChemLite `2026-05-29` Tier 1，含结构化 `GHS 码` 与 `XLogP`）及 **12 张开源化学参考表**（NASA Glenn CEA 无机热力学 2,030 条、标准电极电势 E° 98 条、K<sub>sp</sub>、pK<sub>a</sub>、溶剂 NMR 残留峰、IR/NMR 参考等）。经 256 MB mmap 与严格索引改造，预热检索仅 **`0.46–0.99 ms`**。
- **PubChem 在线兜底**：离线未收录的极冷门物质自动联网检索 PubChem（覆盖 1.19 亿化合物 + GHS 安全摘要，中文名经 Wikidata 自动映射）。

![Carbene v1.0.0「添加物质到画布」：5×20 网格展示三维分类（单质/无机物/有机物/混合物 · 用途角色 · 气态/液态/固态/水溶液）、97 项常用溶液与 GHS 标签](docs/assets/screenshot-quick-add.png)

![Carbene v1.0.0 统一「百科图谱」（物质百科 + 50 套精绘机理 + 189 条反应机理库），并与「添加物质」双向联动](docs/assets/screenshot-encyclopedia.png)

#### 6. AI 化学副驾驶（支持本地模型与自定义 API）
- 不内置任何私有 Key；所有密钥仅保存于本机 `data/config.json`。
- 内置 4 个精简预设：**Gemini**、**DeepSeek**、**Qwen 本地**、**用户自定义（支持 API / 本地双模式）**，支持拉取模型列表、自由增删配置以及展示推理思考过程（`<think>` / `reasoning_content`）。
- 回答前自动调用本地只读工具查 Tier 0/Tier 1 百科、189+ 机理与试剂安全；写入画布支持多反应物 `+` 超边、虚线中间体、自旋标注与绑定 50 套精绘机理图谱，默认须经你**人工确认**。

#### 7. 宏观实验模拟（Macro Lab）、ELN 实验单导出与绿色便携
- **宏观实验过程模拟器（Macro Lab）**：内置 **7 种可交互玻璃仪器装置**（圆底烧瓶、回流冷凝、Schlenk 线、干态倾斜试管、导气集气、高压釜、光反应器）与 3 种投料顺序，固定深色光学视窗以适配浅色包豪斯主题；结合 Eyring 能垒 $\Delta G^\ddagger$ 曲线推演实时转化率、绝热温升 $\Delta T$、密度分层/析晶/产气现象以及基于 $\text{p}K_a$/$\text{Log}D$ 的萃取分液预测，并一键导出标准操作规程（SOP）。
- **一键 ELN 实验单导出**：底部投料收率栏（`StoichBar`）与导出中心可按百科密度自动将液体投料质量换算为精确体积（`mL` / `μL`），汇集绿色化学评级、同锅安全警告与反应路线 ACS 矢量图，支持导出 **Markdown (`.md`)**、**打印版实验单 (`.html`/PDF)** 与 **Excel 投料表 (`.csv`)**。
- **科研导出、6 分类设置中心与 6 套双基调语义主题**：高 DPI PNG、**Smart-PNG**（拖回软件还原编辑）、ACS / RSC / Nature / Angewandte SVG、LaTeX `\chemfig`、V2000 `.mol` / `.cdxml`、多分子 `.sdf` 筛选表与 `.r2c` / `.chemdoc` 工程文件；设置面板重构为包豪斯 6 分类标签页（外观与排版 / 画布与显示 / 单位与导出 / 计算与加速 / 网络与镜像 / 数据与关于）；内置 6 套配色分为**鲜明**（`暖白` 默认、`冷白`、`暗夜`）与**朴素**（`温馨`、`护眼`、`灰阶`），全量通过 WCAG 对比度门禁。
- **三档发行版与 Windows NSIS 组件安装器（模型全部外置 `sidecar/models/`，主程序体积零增长）**：
  - **Lite 轻量核心版（16 模型）**（`portable-lite.zip`，`< 50 MB`）：核心程序 + `onnxruntime.dll` + 16 个轻量本地 ONNX 模型（含双头 `Physchem-GNN-v2`，同步 Web Demo 能力），不含 56.7 万离线 SQLite 库 / xTB / T5 权重；
  - **Standard 标准版（24 模型，默认推荐）**（`portable-standard.zip`）：Lite 16 + 8 个进阶化学 ONNX 模型 + 完整 `data/kb/carbene_core.sqlite`（56.7 万物质 + 12 张参考表）；
  - **Extended 完整扩展版（32 模型）**（`portable-extended.zip`）：Standard 24 + 8 个科研级 ONNX 模型（含 `ReactionT5v2-forward INT8`）+ 预置 `GFN2-xTB`，**纯 Rust 原生推理（`ort` + `tokenizers`），彻底零 Python 依赖**，开箱即用；
  - **Windows NSIS 安装包（`-setup.exe`）**：安装期提供 Lite / Standard（默认）/ Extended 组件勾选（Extended 自动下载并做 SHA-256 校验），以及可选「添加到当前用户 `PATH`」（卸载时自动干净清理）。Rust 后端优先读取 `<exe_dir>/data` 与 `<exe_dir>/sidecar`，再回退 `%APPDATA%`。

---

### 快速使用与扩展

| 功能 | 开箱可用？ | 说明 |
|---|---|---|
| 2D 绘图（碳链/弯箭头/304+模板）、3D、波谱、25+189 机理图谱、ELN/矢量导出 | ✅ **开箱即用** | 零配置，全程离线 |
| Tier 0 极速化学百科与快速加料（10,000+ 条） | ✅ **开箱即用** | 内置精选库，优先 `< 2 ms` 内存检索；未命中可联网查 PubChem |
| Tier 1 全量离线核心库 v2.0.0（567,468 条物质 + 12 张参考表） | 🔘 **Standard/Extended 直带** | Standard 与 Extended 便携包及 NSIS 标准版直接附带于 `data/kb/`；Lite 版可在化学百科点击「导入 Tier 1 离线库」选择 `carbene-tier1-core-v2.0.0.zip`（自动 SHA-256 校验） |
| 本地 ONNX 模型矩阵（16 / 24 / 32 模型） | ✅ **分档预置 / 🔘 引擎中心一键下载** | Lite 预置 16 模型（`< 50 MB`）、Standard 预置 24 模型、Extended 预置全部 32 模型；所有模型外置于 `sidecar/models/`，支持在「引擎」中心按档位批量或单模型一键下载，纯 Rust `ort` 推理零 Python 依赖 |
| 离线正向反应大模型（ReactionT5v2 INT8 ONNX） | 🔘 **Extended 预置 / 一键安装（152 MB）** | Extended 版开箱即用；其它版本在顶栏「引擎」中心点击一键下载模型权重，**由 Rust 原生 `ort` + `tokenizers` 直接加载 `onnxruntime.dll` 推理**（彻底零 Python / PyTorch 依赖，CPU 约 `0.33 秒`/次） |
| GFN2-xTB 构象优化 / 福井热图 / 频率动画 | 🔘 **Extended 预置 / 一键安装** | Extended 版预置在 `sidecar/xtb/`；其它版本在顶栏「引擎」中心一键下载安装 |
| OpenBabel / ORCA DFT 直跑 | ⚠️ **需自备** | 引擎中心填写可执行文件路径或放入 `data/binaries/`（ORCA 因授权协议限制不可再分发） |
| AI 副驾驶 | ⚠️ **需自备模型** | 填写自己的 Gemini / DeepSeek / OpenAI 兼容 API，或本地 Ollama / vLLM 地址 |

---

### 从源码构建与测试

**环境要求**：Node.js 22+、`pnpm`、Rust 工具链（Windows 需 MSVC Build Tools）。

```powershell
# 1. 运行 Rust 单元测试 + 前端核心回归测试、主题对比度审计与知识库质量门禁
cargo test --workspace
pnpm test

# 2. 启动桌面开发模式
pnpm install
pnpm tauri dev

# 3. 打包桌面版
pnpm tauri build
```

> **提示**：若只想编译单个便携版 `carbene.exe`，先执行 `pnpm build` 生成 `dist/`，再执行：
> `cargo build --release -p carbene --features custom-protocol`

### 开源协议与安全政策

- 基于 **GNU Affero General Public License v3.0（AGPL-3.0）** 开源，详见 [COPYING](COPYING)、[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) 与 [SECURITY.md](SECURITY.md)。

---

<a id="english"></a>

## English

### What is Carbene?

Carbene is an open-source, **local-first desktop chemistry workbench** built with Tauri v2, Rust, React/TypeScript, OpenChemLib-JS, and 3Dmol.js. It brings pro-grade 2D drawing, curved-arrow & dynamic substrate mechanism reasoning, multi-tab synthesis canvases, 3D conformers, spectroscopy, a 567k-compound Tier 0/Tier 1 offline knowledge base, ELN experiment sheet export, and optional quantum/AI tools into one clean workspace—with no mandatory cloud account or Python runtime.

Try the zero-download **[Web Demo on Cloudflare Pages](https://carbene.pages.dev/)** (featuring the full **567k D1 FTS5 substance database** + **31 browser-cached ONNX GNN/BE models**) directly in your browser, or pick from three Windows portable editions (`portable-lite.zip` bundling 16 lightweight local ONNX models with `< 50 MB` footprint, `portable-standard.zip` default with 24 ONNX models + the full 567k `carbene_core.sqlite`, and `portable-extended.zip` bundling 32 models including `ReactionT5v2 INT8 ONNX` & `Physchem-GNN-v2` + `GFN2-xTB` powered by pure Rust `ort` + `tokenizers` with zero Python runtime), or use the Windows NSIS component installer (`-setup.exe`) with optional user `PATH` registration (automatically cleaned on uninstall).

### What's New in v1.0.0

- **13-Widget "Slot + Tab" Workspace & Zero-Gap Adaptive Tab Geometry (`workspaceLayout.ts`, `DockSlotContainer.tsx`, `FloatingWidgetsHost.tsx`)**:
  - **3 slots × 13 widgets**: `right1` (**`视图` first**, `反应 / 物化 / 立体 / 波谱 / 模板`, default/min `351px`, with `单分子 | 反应动画` mode toggle & multi-select/step pagination), `right2` (`AI / 草稿 / 任务 / 健康`, default/min `251px`), and `bottom1` (**`几何数据` first**, `实验计算 / 批量筛选表`, **`100px`** left vertical equal-flex rail strictly bounded to **`102–202px` single (`25–50px` cells) / `202–302px` multi (`50–75px` cells)** with zero rail gaps and scrollable content).
  - **Adaptive stacked tabs**: in multi-column or solo mode, right-side tabs and the combined action cell share an exact **`50×50px`** square footprint (growing up to **`75px`**); when `right2` is stacked below `right1` in single-column mode, its 4 tabs evenly stretch across the full bar with **`0px` gap** (**`4×75px`** at default `351px`, fluidly scaling on drag; snaps cleanly back to **`251px` / `4×50px`** when `right1` is closed). `重置布局` docks all floating windows and resets widths without changing the current layout mode, and `重置宽度` restores default dimensions.
  - Adds **`任务`** (Avogadro 2–style ORCA / Gaussian / xTB / Psi4 input generator with live editable scripts), **`健康`** (plain-language checks for valence, 2D overlap, reaction balance, and incompatible mixtures with auto-center focus — **`0` warnings** on the flagship route), and **`几何数据`** (4 engineering tables: `原子与坐标` + XYZ, `键长与键角`, `构象能量`, `画布对比` with `Fsp³ / QED / SA / Lipinski` & CSV export).
- **Resumable Batched Isomer Enumerator, High-Distinction Palette & Balanced Flagship Route**:
  - Adds a general resumable constitutional isomer enumerator for closed-shell organic formulas (`C/H/N/O/S/P/F/Cl/Br/I`, e.g., `C₆H₅Br` yields bromobenzene first in `50`-item batches with `50 / 100 / 200` configurable in Settings).
  - Unifies default blue card borders and a vivid amber-orange **`选中状态色`** (`#F59E0B` / `#FBBF24`) across selected cards and arrows, with distinct semantic hues for catalysts, dashed orange carbene intermediates, TS, photon, and nuclear arrows.
  - Balances the flagship Carbene teaching route with explicit `H₂O`/`Cl⁻` byproducts, integer stoichiometry, and dashed carbene intermediate nodes.
- **4-Level High-Contrast Button Grammar, Merged Reaction Detail & Unified `百科图谱`**:
  - Introduces `.cb-seg-group` / `.cb-seg-active` (high-contrast charcoal active pills) and `.cb-btn-crisp` (clean white secondary buttons, `tw_color_classes: 0`).
  - Merges `计算与产物` + `机理与弯箭头` into one continuous scroll view with `[简洁 | 完整]` on the far left and a clickable route step list; enriches `物化` (phase/temperature ruler), `立体` (symmetry overview, uncapped VSEPR table), and `波谱` (`四谱总览`).
  - Unifies `百科图谱` (567k Encyclopedia + 50 visual atlases + 189+ KB) bidirectionally with `添加物质` and keeps its Toolbox entry; fixes the `showScratchpad` canvas lock and duplicate dock icons (`SlidersHorizontal` / `Sparkles`).
- **Top-Right Progress Indicator, Mobile Drawers & Macro Lab Real-Phase SVG Overhaul**:
  - Compact fixed-width status button with a subtle `2px` progress bar; upgraded dropdown with `.cb-seg-group` filters, running-task progress bars, left status stripes, relative timestamps, and `复制日志`.
  - Mobile portrait (`390×844`) unified sheet (`42%/68%/90%`) and non-overlapping landscape (`844×390`) overlay drawers.
  - Macro Lab replaces the hardcoded neat-liquid whitelist with `resolvePhysicalState` (`isobutene + HBr` no longer triggers `固相干烧`) and redraws `test_tube_dry` as a balanced `440×220` textbook setup.
- **AI Copilot Overhaul, Metal Halide Phase Fix & CI Robustness (`156/156 TS PASS` + `28/28 chem-core Rust PASS`)**:
  - Multi-token/synonym KB + 50-atlas joint search, `get_reaction_report`, XSS-safe `ChemMarkdown`, `FeBr₃`/`CrBr₃` `(s)` vs `TiCl₄` `(l)` routing, and Cloudflare Pages `CFAPI`/`CFID` fallbacks.

<details>
<summary><strong>Previous Release Notes (v1.0.0-rc.1 – v0.6.2)</strong></summary>

### What's New in v1.0.0-rc.1

- **Unified 2D / 3D Editor Navigation (`navOctant.ts`, `Editor2DCanvas.tsx`, `Editor3DBuilder.tsx`)**:
  - Ports the infinite canvas **Select (`V`) / Pan (`H`) / Move (`M`)** semantics verbatim into both editors (8-quadrant smooth panning on left-hold, right-click instant center, right-hold bird's-eye landing, and arrow keys), with consistent theme variables and horizontally scrollable mobile docks.
- **General 2D Geometry, Bridged Rings & Palytoxin Compaction**:
  - Fixes multi-atom arm overlap on `45° ×` quaternary centers (`C(CH₂CH₂OH)₄`) and keeps `sp` linear ligands collinear (`C(C≡N)₄`, `[Mo(CN)₈]⁴⁻`).
  - Adds `bicyclo[3.2.1]` / `bicyclo[3.3.1]` templates, uncapped `refineEmbeddedBridgedRings`, and chirality-preserving `compactLongChain2DLayout` — removing bridged-ring distortion on 186-heavy-atom Palytoxin with **zero drift across 64 `(R)/(S)` and 7 `(E)/(Z)` stereocenters**.
- **Hydrogen Controls, 6-Tab Settings & Substance Taxonomy Overhaul**:
  - Removes the confusing `3D auto-fill implicit H` toggle (3D is strictly WYSIWYG), adds an undoable manual **`全部补齐氢`** button beside `规范化` in both 2D & 3D editors, and renames `H智能` to **`外观显示`**.
  - Refactors Settings into **6 Bauhaus tabs** (`Appearance & Layout / Canvas & Display / Units & Export / Compute & Acceleration / Network & Mirrors / Data & About`) with full default reset and Escape/accessibility polish.
  - Fixes misclassified substances (`H₂O₂`, `CH₂O`, `NH₃`, `H₂CO₃`, 43 inorganic salts, case-sensitive SMILES regex, chloroform acidity, catalysts `432 → 14`), adds **33 curated mixtures (`97` total, `0` undefined room-temp phases)**, and unifies phase filters in Chinese (`气态 / 液态 / 固态 / 水溶液`).
- **First-Principles Physical State Engine & Dual-Head `Physchem-GNN-v2` ONNX**:
  - Fixes the inverted **Stein–Brown (1994)** boiling-point branches that produced `-30000 °C` on macromolecules, upgrades melting-point estimation to **Yalkowsky UPPER** ($T_m = 1000\Delta H_m / \max(25, 56.5 - R\ln\sigma + 9.2\Phi)$ with WL orbit symmetry `σ` and topological flexibility `Φ`), and adds **Eyring/Arrhenius unimolecular thermal decomposition `Td`** (`bpC = null` when decomposing before boiling).
  - Eliminates hardcoded fallbacks: pure elements read `PERIODIC_ELEMENTS` `mpK/bpK` directly; salts use Pauling ionic character + **Kapustinskii–Jenkins–Glasser** lattice energy (separating covalent `TiCl₄` from ionic salts); KB temperature parsing rejects `"分解放 N2"` / `"2M"`; deduplicates `macroLabEngine` solvent boiling points into `SOLVENT_DESCRIPTORS`.
  - Upgrades **`Physchem-GNN-v2`** to **7 outputs** (adding `mpC`, trained offline on 50 curated 7-head samples + 172 real KB experimental `mpC/bpC` entries with masked Smooth-L1 loss: **Bp MAE 13.5 °C / Mp MAE 20.4 °C**), wired across Rust, Web ONNX, and an AD-gated async L2 cache on canvas cards.
- **Nuclear Chemistry Lab & Canvas-Linked Isotopes (`nuclearChemEngine.ts`, `NuclearChemModal.tsx`, `chem-core`)**:
  - Keeps chemical reaction element conservation untouched while introducing `AtomNode.isotope` (with Rust `chem-core` SMILES round-trip for `[14C]`, `[235U]`, `[18O]`, `[D]`, `[T]`), `ReactionArrowKind::Nuclear` double-stroke arrows, left-superscript isotope rendering, and exact nuclide masses in molecule summaries.
  - Bundles ~110 **AME2020/NUBASE2020** nuclides with **Bethe–Weizsäcker SEMF** fallback: decay chain tracing, exact analytical **Bateman** solver, strict `A/Z`-conserved `Q`-value / threshold (`Eth`) balancing, Segrè chart, $B/A$ curve, and one-click in-molecule isotope tagging / transmutation directly back to the canvas.
- **High-Cohesion Toolbox Registry & 11-Tool Canvas Bridges (`toolboxRegistry.ts`, `canvasToolBridge.ts`)**:
  - Consolidates the duplicate Quantum entry into a declarative **4-group, 11-tool registry** backed by a pure bridge layer adding bidirectional canvas actions to **Periodic Table**, **Crystal/XRD**, **CFT Complex Builder**, **Titration Lab**, and **Substance Encyclopedia**.
- **Macro Lab, 45-Reaction Audit & Full Verification Gates (`148/148 TS + 41/41 Rust + Fuzzer 27/27 & 16/16`)**:
  - Prevents `Math.exp` `NaN` overflow on strongly exergonic reactions, keeps a fixed dark optical glass viewport in light themes, fixes `AgCl` ionic representation, organic azide perception, functional-group-scored acidic H deprotonation, `SN2` BEP barriers, and encyclopedia dual-card rendering.

### What's New in v1.0.0-beta.6

- **IUPAC 4–10 Coordination 2D Phase Rules & 45° `×` Symmetric Layout (`geometry.ts`, `MoleculeSvg.tsx`)**:
  - Keeps single-atom 4-coord centers (`SO₄²⁻`, `CCl₄`, neopentane) as orthogonal `+`, rotates 4-coord quaternary centers with ≥3 extended arms (pentaerythritol, 3,3-diethylpentane) by **`45°` to `×`** with outward mirror reflection (no swastika / crowding), keeps 5/6/7/9-coord vertex-up for bilateral symmetry, offsets extended even 8/10-coord centers by a half-step (`22.5°` / `18°`), raises adaptive chord-length scaling to `2.05×`, and adds single-pass $O(N+E)$ `buildForceShowCarbonSet(graph)`.
- **Hypervalent Diagnostics, Monocyclic/Carbene IUPAC & 3D Editor Fixes**:
  - Uses element-aware Period ≥ 3 expanded-shell limits (`Cl/Br/I` `14e`, `Kr/Xe/Rn` `16e/18e`), clearing false `IF₇` / `[XeF₈]²⁻` warnings.
  - Fixes offline IUPAC naming for monocyclic carbocycles (`1,2-dimethylcyclopropane`, `1,1-dichloro-2,3-dimethylcyclopropane`) and simple divalent carbenes (`methylene`, `dichlorocarbene`), replacing the explicit-H `isCyclic` check with `cyclomaticNumber === 1`.
  - Fixes 3D Editor move mode (in-place preview + single undo commit on `pointerup`), prevents 3Dmol camera rotation during marquee/move via capture-phase mouse guards, syncs `customAtomDisplay` & `autoFillImplicitH3D` in 3D rendering/xTB, and updates 3D topbar/status copy.
- **Verified Regressions, Prerelease Bump Tooling & Resilient Android CI (`144/144 TS PASS` + `13/13 Rust PASS`)**:
  - Fixes vacuous `NaN` `.x/.y` assertions in `#140`/`#143`, adds `#144`, updates `bump-version.mjs` for SemVer prereleases, syncs root `Cargo.toml`, and adds Gradle cache + multi-mirror fallbacks in `android.yml`.

### What's New in v1.0.0-beta.4

- **Uniform 2D High-Coordination Polygon Layout & Acyclic Subtree Rigid Alignment (`geometry.ts`)**:
  - Automatically lays out acyclic centers with `>= 4` visible bonds across all hydrogen display modes (`90°` orthogonal cross for 4-coord `SO₄²⁻`/`Na₂SO₄`/`H₂SO₄`/neopentane/`t-BuBr`/expanded isobutane, `72°` for 5-coord, `60°` octahedral 2D projection for 6-coord `SF₆`/`[Fe(CN)₆]⁴⁻`, and `360°/n` with adaptive chord-length scaling for 7+ coord `IF₇`/`[Mo(CN)₈]⁴⁻`), while strictly preserving rings, bridges, chelates, and chiral stereocenters; also resolves inner-ring trans `C–H` collisions (e.g. cyclodecapentaene).
- **Delocalized Ion Consistency & Centered Dashed Bonds (`MoleculeSvg.tsx`)**:
  - Equalizes fractional formal charge badges (`½−`, `⅔−`, `⅓−`, `¼−`, `¾−`) and lone-pair counts across equivalent terminal atoms in acyclic delocalized ions (`SO₄²⁻`, `CO₃²⁻`, `NO₃⁻`, `RCOO⁻`), with rotationally consistent clockwise normals and symmetric `±2.6px` centered solid/dashed bond offsets.
- **Joback–Reid + Stein–Brown L2 Melting/Boiling Point Model (`physicalStateEngine.ts`)**:
  - Replaces the legacy heuristic formula with full Joback–Reid group-contribution increments (Tarjan ring detection + compound `-COOH`/`-COO-`/`-NO₂`/`-C≡N` groups + Stein–Brown `Tb > 700 K` correction) and calibrated fallback when heavy-atom coverage is `< 75%`.
- **3D Builder, DirectML GPU Acceleration & UI Polish**:
  - Removes default prismane/carbon bias in 3D empty state, adds `H` + 8-element starter & default-on real-time VSEPR hydrogen display, unifies 3D normalization (`规范化`) with origin centering, wires native **DirectML GPU** execution across ReactionT5, GraphEdit-BE, and all 31 ONNX GNNs, splits canvas vs. compute settings, renames 2D hydrogen presets (`智能 | 全展开 | 杂原子 | 全合并 | 自定义`), and unifies topbar button typography.

### What's New in v0.9.9

- **Full-Power Cloudflare Web Demo (`https://carbene.pages.dev`)**:
  - Connects the Web Demo to **Cloudflare D1 + FTS5** serving all **567,468 substances** (Tier 0 curated 10k + Tier 1 PubChemLite 557k) with sub-second full-text search.
  - Silently enables all **31 lightweight ONNX GNN/BE models** out of the box in the browser via edge-cached Cloudflare Pages Functions (`/api/models/:filename`) + idle `Cache Storage` warm-up for offline WASM inference (while `ReactionT5v2 INT8` remains Desktop-only).
- **Chemical Rigor Upgrades (VSEPR/Hybridization, Metal Lone Pairs & Energy Profile Consistency)**:
  - Fixes VSEPR/hybridization reporting for monatomic ions (`K⁺` → N/A instead of `sp / 180°`), terminal 1-coordinate atoms (`=O / -O⁻` → terminal atom, no bogus bent geometry), and resonance-equivalent oxyanions/carboxylates (`SO₄²⁻`, `CO₃²⁻`, `NO₃⁻`, `PO₄³⁻`, `ClO₄⁻`, `RCOO⁻`).
  - Removes spurious octet lone-pair dots from elemental/metallic atoms (`Fe`, `Cu`, `Zn`, `Mg`, etc.) in both Rust `chem-core` and 2D rendering, adding a subtle superscript `*` with valence-configuration hover tooltip when lone-pair display is enabled.
  - Unifies `ΔG` sign handling between the reaction coordinate energy profile (`P (ΔG ...)`) and the primary thermodynamic card.
- **Desktop Unified Network Proxy Settings (`None` / `System Proxy` / `Manual`)**:
  - Adds a Network Proxy section in Settings supporting **None (Direct)**, **System Proxy** (auto-detecting Windows system proxy & env vars by default), and **Manual** (`http://`, `https://`, `socks5://`) across OpenBabel, xTB, ONNX model, Tier 1 SQLite downloads, update checks, and external AI APIs (while automatically bypassing proxy for local `localhost` / `127.0.0.1` AI servers), persisted in config export/import.
- **Substance Encyclopedia Cleanup & Light-Theme 5-Chapter Manual**:
  - Decouples conventional display formulas (`H₂SO₄`, `SO₂`, `COCl₂`, `H₂CO₃`, `K₂CO₃`) from Hill-order search aliases, deduplicates identical-CAS entries (while preserving dilute/concentrated acid variants), fixes conditional/mismapped GHS hazard labels (e.g., pure n-Butane & Ethane), separates auto-imported stubs from curated entries, and upgrades the in-app manual to 5 chapters with crisp light-theme Bauhaus SVG diagrams.

### What's New in v0.9.3

- **16 / 24 / 32 Local ONNX Model Matrix (Pure Rust `ort`, Zero Python Runtime, External `sidecar/models/` Storage)**:
  - **Lite (16 models, `< 50 MB` portable ZIP, synced with Web Demo)**: `GraphEdit-BE`, `RetroEdit-BE`, `Physchem-GNN`, `Reactivity-GNN`, `Barrier-GNN`, `Spectra-GNN`, `Condition-GNN`, `Thermo-GNN`, `Selectivity-Ranker-GNN`, `pKa-AcidBase-GNN`, `Redox-Potential-GNN`, `Solubility-Phase-GNN`, `PartialCharge-Dipole-GNN`, `Color-Optical-GNN`, `Hazard-GNN`, `Balancing-Stoich-GNN`.
  - **Standard (24 models = Lite 16 + 8, paired with 567k `carbene_core.sqlite`)**: adds `FrontierOrbital-GNN`, `Conformer-Strain-GNN`, `Mechanism-Step-GNN`, `Coordination-Ligand-GNN`, `Catalyst-Solvent-GNN`, `NamedReaction-Classifier`, `Forward-Ranker-Mini`, `Retro-Planner-Mini`.
  - **Extended (32 models = Standard 24 + 8, paired with `GFN2-xTB`)**: adds `ReactionT5v2-forward INT8` (SHA-256 verified) plus `TransitionState-3D-GNN`, `Kinetics-Arrhenius-GNN`, `Photochem-Excited-GNN`, `Catalyst-Turnover-GNN`, `Polymer-Network-GNN`, `SolidState-Crystal-GNN`, `Ensemble-Verifier-GNN`.
  - All models are stored externally in `sidecar/models/` so `Carbene.exe` size never grows when downloading additional models.
- **Unified 32-Model Engine Hub & One-Click Downloads (`LocalEnginesModal`)**:
  - Organizes all 32 models by edition tier (`All 32 / Lite & Web 16 / Standard +8 / Extended +8`) and chemistry domain chips, with **one-click tier batch downloads** and **per-model one-click downloads** directly from GitHub Releases.
- **Multi-Model Cross-Verification & Tiered Candidate Reporting**:
  - Combines multi-track candidate generation (Top-10) with parallel `Barrier-GNN`, `Selectivity-Ranker-GNN`, `Hazard-GNN`, and `Ensemble-Verifier-GNN` cross-checks and RRF consensus.
  - **Simple Mode** displays the **#1 highest-probability candidate** by default with a manual dropdown to expand up to **10 ranked candidates**; **Full / Audit Mode** displays **top 10 candidates ranked high-to-low** by default with rich cross-check metrics.
- **100% High-School Chemistry Web Suite (`62/62 PASS`) & Full Compatibility Verification (`135/135 TS PASS` · `39/39 Rust PASS`)**:
  - Verifies 62 full-curriculum high-school chemistry reactions (26 Metals, 18 Nonmetals, 18 Organic) at **100% pass rate** on the Web engine (locked in regression test `#135`), alongside end-to-end Rust `ort` inference tests across all 31 local GNN ONNX models and `ReactionT5v2 INT8`.

### What's New in v0.9.1

- **Minimalist Topbar, Favorites, Independent Widgets, 8-Quadrant Panning & Interactive SVG Manual**:
  - Streamlines the topbar (`Search` with space-to-show-all · `Favorites` · `Widgets` · `Toolbox` · `Save/Export` · `Settings` with JSON config import/export), adds an 8-quadrant Move (`M`) mode with right-click instant center and bird's-eye landing, and ships a 4-chapter SVG visual manual.
  - Brings `GraphEdit-BE ONNX` (`onnxruntime-web/wasm`, zero CDN) and graph-level `Web-Lite ReactionT5` directly to **Web Demo** and **Android WebView**.

### What's New in v0.9.0

- **Full Toolchain Modernization (React 19 · TypeScript 7 · Vite 8 · Tailwind CSS 4 · Rust 2024)**:
  - Upgrades the frontend to **React 19.3, TypeScript 7.1, Vite 8.4 (Rolldown), and Tailwind CSS 4.3 (`@tailwindcss/vite`)** (`~2.5 s` production builds) and migrates the entire Rust workspace (`chem-core`, `chem-core-wasm`, `src-tauri`) to **Rust 2024 Edition**. Updates all GitHub Actions workflows to Node.js 22 and resolves the Windows Release `cp1252` `UnicodeEncodeError` in `scripts/export_graphedit_onnx.py`.
- **Complete Macro Lab Overhaul (`macroLabEngine.ts` + `MacroLabModal.tsx`)**:
  - Rebuilds Macro Lab on top of Eyring kinetics, lumped thermal ODE $T(t)$, ideal-gas $V_{\text{gas}}(t)$, and dynamic reactant→product color interpolation with an **adaptive timeline** (`ms / s / min / h`, linear/log scale, `0.5× / 1× / 4×` playback), full gas & precipitate detection (`O₂`, `HBr`, `NO₂`, `Cl₂`, `AgCl`, `BaSO₄`, `Al(OH)₃`, etc.), live `pH(t)`, multi-apparatus animated SVG (including angled dry test tube for solid-state thermolysis), single-reactant decomposition support, a canvas reaction switcher, and smart solid/precipitate/organic workup SOPs.
- **Web-Lite xTB & ReactionT5 Substitute Engine**:
  - Adds a pure TypeScript/WASM lightweight substitute (`webLiteChemEngine.ts`) combining NIST-JANAF inorganic $\Delta G_f^\circ$ tables, Benson group additivity, Onsager/Born implicit solvation, atomic Fukui indices ($f^-/f^+$), strict atom-balance gating, and multi-class reaction prediction—bringing high-accuracy Stage 2 verification to **Web Demo** and **Mobile Web** without native binaries.
- **Critical Bug Fixes & Desktop/Mobile UX Polish (`130/130 TS PASS` · `38/38 Rust PASS`)**:
  - Fixes `.r2c` canvas file loading and CLI/double-click `.r2c` launch (preserving `catalysts` and optional `notes`/`overlays` in Rust `stoich_dag`).
  - Rebuilds `chem_core_wasm` to eliminate the stale v0.6.0 WASM implicit-H bug on Web/Mobile where alkali/alkaline-earth ionic salts (e.g. `KClO₃`, `KNO₃`) were misparsed with extra hydrogen (`KHClO₃`, `KHNO₃`).
  - Implements global shared-reactant precatalyst activation → catalyst slot routing (e.g. `Fe + Br₂ → FeBr₃` catalyzing benzene bromination) with zero-overlap auto-layout, and removes `↑`/`↓` phase arrows from product titles while preserving electron spin labels.
  - Refactors `recommendOptimalSolvent` into a 4-stage physical-chemical pipeline (solvent-free solid/gas detection → reactivity exclusion → Clausius–Clapeyron $T_b(P)$ & UV cutoff filtering → multi-reactant co-solubility & mechanism scoring) and fixes `MnO₂`-catalyzed `KClO₃` decomposition (`≥ 430 K`) across Web and Mobile.
  - Fixes multi-fragment ionic 3D initial coordinates and post-xTB multi-center ionic coordination bonds (e.g. `KAl(SO₄)₂`), adds **Move (`M`)** mode and **Refresh** button to the bottom-right dock, removes the double focus border on the Quick-Add search box, fixes Mobile Web touch marquee selection, makes the Macro Lab icon monochrome, adds a right-edge Inspector reopen button, and collapses the bottom Stoichiometry Bar cleanly into a corner pill.

### What's New in v0.8.2

- **Redesigned Reaction Conditions Bar (Single-Row T/P/Light + Auto Unit Conversion + Color Icon Indicators)**:
  - Streamlines the floating selection bar into two clean rows with **Temperature, Pressure, and Light** strictly on one line on desktop (wrapping only on portrait mobile), and shortens 「水平对齐」 to 「对齐」.
  - Upgrades unit toggles for Temperature (`K → °C → °F`), Pressure (`atm → bar → kPa → MPa`), and Light (`nm → eV → kJ/mol`) to compact click-to-cycle buttons with **automatic live numeric conversion**; dark-mode light input now shows `无` as its placeholder to eliminate duplicate labels.
  - Replaces native status dropdowns with compact **colored icon buttons** that open clean preset popovers:
    - **Temperature (7-tier Kelvin-rounded rainbow)**: `< 120 K` Cryo (violet · LN₂ 77 K), `120–220 K` Ultra-Cold (indigo · dry ice 195 K), `220–280 K` Cold (blue · ice bath 273 K), `280–320 K` Ambient (green · 298 K), `320–480 K` Heated (yellow · 353 K), `480–1200 K` High-T (orange · 800 K), `≥ 1200 K` Ultra-High-T (red · 1500 K).
    - **Pressure (6-tier custom SVG gauge pointer + explosion icon)**: `< 0.01 atm` Vacuum (violet · left), `0.01–0.8 atm` Low (blue · top-left), `0.8–1.5 atm` Ambient (green · up), `1.5–50 atm` High (yellow · top-right), `50–500 atm` Ultra-High (orange · right), `> 500 atm` Extreme (red · explosion icon, no pointer).
    - **Light (6-tier ISO 21348)**: Dark (gray · moon), IR (red · waves), Visible (amber · sun), UVA / UVB / UVC (indigo/violet · sparkles & zap).
- **`DIBAL-H + Strong Mineral Acid` Complete Cleavage & Standard Tutorial Naming (`121/121 PASS`)**:
  - Fixes `DIBAL-H + conc. HNO₃` (and `HCl / HBr / HI / HClO₄`) so `Al–H` and both `Al–C` bonds cleave completely into atom- and charge-conserved `Al(NO₃)₃ + 2 i-C₄H₁₀↑ + H₂↑` instead of leaving a fake `i-Bu₂Al–ONO₂` intermediate.
  - Strips unnecessary parenthetical hints from Carbene/radical tutorial species titles and auto-migrates cached tabs.
- **Matte Light-Gray `Web Demo` Badge, Tab Close Save Prompt & NSIS Installer Hang Fix**:
  - Moves the `Web Demo` badge out of Desktop's bronze/silver/gold metallic hierarchy into a distinct matte light-gray style clearly separated from `Standard` silver.
  - Prompts **Save / Discard / Cancel** before closing a non-empty canvas tab (`×`, middle-click, `Alt+W`, or context menu).
  - Fixes the Windows NSIS installer hanging at `Create shortcut` caused by a hidden blocking WinForms `ShowDialog()` in `NSIS_HOOK_POSTINSTALL`.

### What's New in v0.8.1

- **Inorganic GEM Thermodynamic Baselines, Excess Stoichiometry Auto-Scaling & `P₄S₃ + Conc. HNO₃` Fix**:
  - Expands `thermo_supplement.json` with 45 standard 298.15 K inorganic baselines (`P₄S₃`, `H₃PO₄`, `HNO₃`, `NO₂/NO`, `KMnO₄`, `BaO₂`, heavy-metal sulfides, ammonium/zinc/bicarbonate/phosphate/silicate salts) and adds a Pauling covalent bond-energy estimator in Rust GEM to eliminate missing-baseline fallbacks.
  - Auto-scales excess/sufficient (`足量`/`过量`) reactant molar inputs and refines ambient kinetic filters for strong oxidizing acids, yielding `38 HNO₃ + P₄S₃ ⟶ 4 H₃PO₄(s) + 38 NO₂(g) + 10 H₂O(l) + 3 H₂SO₄(l)` ($\Delta G = -4013.3\text{ kJ/mol}$).
  - Recommends aqueous or neat concentrated acid media for inorganic strong-oxidant systems instead of DCM, without explicitly banning user-selectable solvents.
- **Broadened Organic/Inorganic General Rules (`120/120 PASS`) & Search-Input Polish**:
  - Adds general rules for alkyne addition, alkene hydration, benzene nitration/hydrogenation (Kekulé-compatible), haloalkane E2 elimination in alcohols, alcohol dehydration & Cu/Ag oxidation, aldehyde oxidation, acid-catalyzed ester hydrolysis, alkane halogenation, combustion, `H₂S + conc. H₂SO₄/HNO₃`, `Zn + NaOH`, heavy-metal sulfide $K_{sp}$ precipitation, and `Al + dilute acid` displacement.
  - Removes the residual bottom underline on search inputs, moves **2D Atom Display** to the top of the **View** menu, and unifies Carbene tutorial intermediates with standard canvas collapsible intermediates (auto-migrating persisted caches).
  - Adds numeric **Wavelength (`nm`)** input alongside Temperature and Pressure, each paired with a clickable status/preset dropdown (`Cryo/Cold/Ambient/Heated/High-T`, `Vacuum/Low/Ambient/High/Ultra-High`, `Dark/UVC/UVB/UVA/Visible/IR`).
  - Renames browser mode from `Web Lite` to **`Web Demo`** and unifies portrait/landscape responsive layout across Web Demo and Android APK with automatic orientation detection and a manual `Auto / Portrait / Landscape` switch in the **View** menu.

### What's New in v0.8.0

- **Redesigned 5-Tab Molecular Inspector (`View · PhysChem · Stereo · Spectra · Templates`) & 3D Camera Toolbar**:
  - Reorganizes the right-hand inspector into five clean domains: **View** (3D conformers, VdW/ESP surfaces, orbitals, plus a new floating 3D camera toolbar for zoom, 30° directional rotation, auto-spin, and reset/center), **PhysChem** (sub-tabs for Properties/pKa, Quantum/HMO, and Coordination CFT), **Stereo** (CIP `R/S` & `E/Z`, hybridization/VSEPR, and the unified Isomer/Tautomer/Resonance explorer moved out of the header), **Spectra**, and **Templates**.
  - Moves Crystal Field Theory (CFT) into the top Toolbox, unifies step-by-step mechanisms with the visual atlas inside the reaction inspector, upgrades the audit toggle to a **Simple / Complete** segmented slider, and fixes Macro Lab reaction binding.
- **Generalized 2D Stereo Wedge/Dash Bonds (Including Show-H) & `P₄S₃` Cage Template**:
  - Reassigns wedge/dash stereobonds onto explicit `C–H / X–H` bonds via OpenChemLib `setStereoBondsFromParity()` when expanding hydrogens (`show-H: all`), purely at the display layer without mutating the underlying molecular graph.
  - Adds a textbook isometric cage template for **tetraphosphorus trisulfide (`P₄S₃`)** with optional perspective wedge/dash hints (`computeCageStereoBonds`) applied during 2D layout.
- **Diels–Alder *endo* Stereochemistry, Phase & Kinetics Fixes**:
  - Fixes rigid polycyclic anhydride phase misassignment (e.g., nadic anhydride no longer misclassified as gas `(g)`), 2D bridge overlap, *endo* wedge/dash stereochemistry, `buta-1,3-diene` IUPAC naming, ReactionT5 competing-path preservation, and concerted transition-state labeling.
- **Multi-Ion Metathesis & Hydrate Conservation**:
  - Extracts shared solubility rules into `ionicSolubilityRules.ts` (adding `Al³⁺ + OH⁻ → Al(OH)₃↓`) and rewrites `buildIonicPrecipitationProducts` to collect all ions and waters of crystallization, fixing `[OH⁻]` mislabeling and `Al³⁺` profiling.
  - Verified strictly atom- and charge-conserved for `2 KAl(SO₄)₂·12H₂O + 3 Ba(OH)₂ ⟶ 2 Al(OH)₃↓ + 3 BaSO₄↓ + K₂SO₄ + 24 H₂O` and `Al₂(SO₄)₃ + 6 NaOH ⟶ 2 Al(OH)₃↓ + 3 Na₂SO₄`.
- **`.r2c` Project Files, Carbene 3D/Intermediates & `P₄S₃` Cage Perspective Polish**:
  - Introduces the dedicated `.r2c` (`schemaVersion: 2`) project format with `Ctrl+S` atomic in-place save (with path/extension safety guards), `Ctrl+Shift+S` Save As, and backward-compatible `.chemdoc` import.
  - Refactors the Carbene tutorial into inline expandable intermediates (`[Cl₃C⁻]`, `[1,3-diradical]`, `[singlet carbene concerted TS‡]`), fixes 3D hydrogen loss via `ChemGraph.sdf_3d` persistence, and fixes linear singlet carbene 3D artifacts (`exportV2000Molfile` emits `val=2` + `M  RAD  1` with bent VSEPR enforcement in `ocl.worker.ts`).
  - Corrects front solid-wedge orientation on the convex `P₄S₃` cage, adds crossing-bond gap halos beneath foreground wedges, widens lone-pair clearance, allows 2-line wrapping for long IUPAC subtitles, and extracts `QUICK_SUBSTANCE_PRESETS` to `src/data/quick_substance_presets.json`.
- **General Inorganic/Organic Rules & Regression Suite (`119/119 PASS`)**:
  - Adds `inorganicGeneralRules.ts` covering single-reactant thermal decomposition, oxide/peroxide/halide/sulfur/silicate reactions, 3-component `Cl₂ + SO₂ + H₂O`, thiosulfate disproportionation, catalytic hydrogenation (`Pd/Pt/Ni`), and ester saponification under strict atom/charge conservation, passing `61/61` university-standard reaction benchmarks.
  - Covers top uncovered fuzzer patterns with generalizable chemistry: **thermal decarboxylation of malonic (`≥ 403 K`) & β-keto (`≥ 333 K`) acids** via 6-membered cyclic TS, **`Cl₂/Br₂ + H₂O₂ → 2 HX + O₂↑`**, **Scheele's `MnO₂ + 4 HCl —[Δ]→ MnCl₂ + Cl₂↑ + 2 H₂O`**, high-T/Fe/Ag⁺ `H₂O₂` decomposition, and weak-base `pKaH` guards for diazines, naphthyridinones, and O-sulfonyl hydroxylamines, plus a global **Chirality Labels (`R/S · E/Z`)** toggle in the topbar **View** menu.
  - Passes all **`119/119`** kernel regression tests, all `559/559` WCAG theme-contrast checks, and `160/160` judged cases (`0` failures) in the 200-case full-stack fuzzer run.

### What's New in v0.7.2

- **5-Mode 2D Atom Display & Custom Orthogonal Toggles**:
  - Upgrades the View menu to **2D Atom Display** with 5 preset buttons (`Smart` / `Full` / `Heteroatom` / `Compact` / `Custom`): **Full** (`全展开`) now explicitly renders skeleton carbon `C` labels alongside all `C–H` and `X–H` bonds; **Smart** (`智能`) expands standalone species (`OH⁻`, `SH⁻`, `H₂O`, `NH₃`) and carbon-free inorganic oxyacids (`H₂SO₄`, `HSO₄⁻`, `HNO₃`, `H₃PO₄`), simplifying heteroatom groups only when bonded to a carbon skeleton; selecting **Custom** reveals a second row with three orthogonal checkboxes (**Skeleton C** `骨架碳`, **C–H** `碳氢`, **X–H** `杂氢`) enabling condensed formulas (`CH₃–CH₂–OH`) and arbitrary display granularity.
- **4 Electronegativity Scales in Periodic Table (`Pauling` / `Allen` / `Allred–Rochow` / `Mulliken`)**:
  - Adds a dedicated single-scale selector (`Pauling` / `Allen` / `Allred–Rochow` / `Mulliken`) inside the Electronegativity heatmap so scales are never mixed while covering all noble gases (`He / Ne / Ar / Kr / Xe / Rn`).
  - Displays all 4 electronegativity scales side-by-side in the element detail card, highlighting **`Allen`** as the default primary scale for noble gases (`He / Ne / Ar`) where Pauling is undefined.
- **Conserved Products for High-Valent Cr(VI) / Mn(VII) Oxidants × Hydrides (`PCC + DIBAL-H`, etc.)**:
  - Extends `buildInorganicRedoxProducts` to generate atom- and charge-conserved stoichiometric products for pyridinium chlorochromate (`PCC`), `CrO₃`, dichromates (`K₂Cr₂O₇` / `Na₂Cr₂O₇`), and permanganates reacting with `DIBAL-H`, `LiAlH₄`, `NaBH₄`/`LiBH₄`, and alkali hydrides (`NaH`/`KH`/`LiH`)—e.g. `2 PCC + 2 DIBAL-H ⟶ Cr₂O₃↓ + Al₂O₃ + 2 Py·HCl + 3 i-C₄H₁₀ + i-C₄H₈↑`.
  - Separates `Cr(VI) → Cr₂O₃↓` from `Mn(VII) → MnO₂↓` in anhydrous redox summaries so Chromium oxidants are no longer mislabeled as Manganese.
- **Stage 2 Candidate Fallback & Gold-Suite Regression Coverage**:
  - Eliminates blank UI cards when Stage 1 yields no products and Stage 2 has zero displayable candidates in Simple view, surfacing an informative summary banner with a one-click jump to the **Complete** audit view to inspect blocked candidates.
  - Adds `PCC + DIBAL-H` and uncatalyzed `C=C + H₂` order-symmetry cases to `tests/kernel.test.ts` and `benchmarks/golden_suite.jsonl`.
- **Resilient Android ARM64 CI Pipeline**:
  - Adds persistent `actions/cache@v4` caching, 3-mirror fallback (`Google GCS` → `Maven Central` → `Aliyun`) with curl retries for `onnxruntime-android`, and `workflow_dispatch` release attachment targeting (`Carbene-0.7.2-android-arm64.apk`).

### What's New in v0.7.1

- **University-Chemistry Interactive Periodic Table (All 118 Elements + 8 Trend Heatmaps)**:
  - Click any element to expand a 3-column university-chemistry detail panel covering full/condensed electron configuration, K–Q shells, **Hund's-rule orbital boxes with unpaired electron count & paramagnetism/diamagnetism**, last-electron quantum numbers $(n, l, m_l, m_s)$, 20 Aufbau exception notes (`Cr`, `Cu`, `Au`, etc.), Pauling electronegativity, 1st ionization energy, 1st electron affinity, covalent/vdW radii, melting/boiling points, density, crystal structure, oxidation states, and chemistry notes;
  - Includes **8 periodic-trend color modes** (`Category`, `s/p/d/f Block`, `Electronegativity`, `1st IE`, `1st Electron Affinity`, `Atomic Radius`, `Melting Point`, `Boiling Point`).
- **4-Tier Bauhaus Color Semantics & Workbench UI Polish (WCAG-Audited Across All 6 Themes)**:
  - Establishes a clear **Black / Red / Blue / White 4-tier convention**: **pure black with white text** for all primary action CTAs (`+ Add Substance`, `Export ELN`, confirm/run actions) and `DESKTOP / WEB / MOBILE` platform badges; **Bauhaus Red** for all **major category selections**, indicator lines, icons, and labels (top-level panel/menu states, active canvas tab top rule, inspector major tab bottom rule, canvas select/pan mode, 8 periodic-table trend modes, style tone switcher, focus rings, and danger semantics); **solid dark-blue with white text** reserved for **fine-grained sub-selections** (sub-category filters, scale presets, view toggles, individual element cells, passing `6.39:1` – `15.41:1` WCAG contrast across all 6 palettes); and **pure white** for topbar "Add to Canvas" and secondary controls;
  - Fixes **Custom Palette** color-sync discrepancies in **Appearance & Palette** (always reflecting the live resolved theme across all 7 fields including separate Major Accent & Sub Accent controls, with full dark-mode surface/border mapping);
  - Removes underlines from all search inputs, adds a live autocomplete dropdown to the topbar "Add to Canvas" bar, keeps the **Vivid / Plain** (`鲜明 / 朴素`) style switcher exclusively inside **Appearance & Palette**, and removes the duplicate engine entry between the desktop **Toolbox** dropdown and the topbar **Engines** button.
- **GraphEdit-BE Preinstalled ONNX Detection & Local Import**:
  - Automatically detects preinstalled `data/models/GraphEdit-BE/graphedit_be.onnx` on desktop and hides the import form when ready; removes the broken GitHub Release download button in favor of direct local `.onnx` file import.
- **Two Major Reaction Thermodynamics & Multi-Component Kernel Fixes**:
  - **Acid–Base Proton Transfer (`H₂SO₄ + KSCN`)**: Prioritizes `pKa-Eq` ahead of both GFN2-xTB and covalent BDE in Stage 2 verification (so Extended xTB desktops and 3+ reactant mixtures with spectators never bypass `pKa-Eq` into `+116 kJ/mol` or inverted `106 kJ/mol` barriers) and enforces the physical transition-state lower bound $\Delta G^\ddagger_{\text{fwd}} \ge \max(0, \Delta_r G)$ everywhere; harmonizes neat solid–liquid kinetics badges to report intrinsic speed alongside dissolution/mass-transfer control; fixes extra-H atom conservation (`KH₂SO₄` → `KHSO₄` plus expanded hydrogen-salt/halide/nitrate salt naming), dominant tautomer (`HSCN` → `HNCS`, `HBD = 1`, curated `mp = -110 °C`), and neat `H₂SO₄` toxic-gas side-reaction warnings (`COS↑ / HCN↑ / CS₂ / SO₂↑`).
  - **Contextual Lewis-Acid Classification & Ion-Pair Phases (`H₂SO₄ + DMSO + Anhydrous AlCl₃`)**: Switches canvas and Stage 2 writes to contextual catalyst partitioning (preventing `AlCl₃` from being placed in the catalyst slot or labeled as an inert spectator when mixed with protic acids/DMSO, while preserving Friedel-Crafts catalysis), surfaces danger-level `AlCl₃ + H₂SO₄ → HCl↑` and `AlCl₃·nDMSO` competing pathways with downgraded confidence, unifies neat isolated ion-pair phases, and corrects `[Me₂S⁺–OH]` valence notation.

### What's New in v0.7.0

- **Swiss Bauhaus Warm-White UI & Vivid / Plain Dual-Tone 6-Theme System**:
  - Redesigns the workbench in a crisp, restrained **Swiss Bauhaus / Constructivist** language (`Warm White` `#FAF9F6` canvas + `#FFFFFF` panels + `1px` ink rules, **0px square corners everywhere**, borderless typographic ghost controls with `1px` vertical dividers, bundled **Sarasa UI SC** font everywhere, and **Appearance & Palette** moved into the **View** menu). The logo is fixed to a **pure white tile + pure black 133.7° skeleton + pure red electron dots** (`#FFFFFF / #000000 / #FF0000`), with black and white swapped in dark mode and red unchanged.
  - Groups the 6 built-in themes into **Vivid** (`Warm White`, `Cool White`, `Dark`) and **Plain** (`Warm Paper`, `Eye Care`, `Monochrome`); all six palettes are contrast-audited, the Monochrome theme desaturates semantic badge/status colors, and the Dark theme ships themed native controls and square scrollbars (4-tier primary/category/sub-selection hierarchy was further refined in v0.7.1 to pure black CTAs + Bauhaus Red major categories + solid dark-blue fine sub-selections).
- **Unified 4-Mode 2D Hydrogen Display, Symmetric Canvas Controls & 3D Surface Fixes**:
  - Adds 4-mode 2D hydrogen display (`Smart / All / Heteroatom / Merged`) with a unified organic/inorganic `Smart` rule (merging `-OH / -NH₂ / -SH / -CHₓ` on both organic molecules and inorganic oxyacids such as `HSO₄⁻`, `H₂SO₄`, `HNO₃`, and `H₃PO₄`, while preserving single-heavy-atom geometries and explicit `B–H / Al–H / Si–H / P–H / Metal–H` hydrides) plus full-graph collision avoidance.
  - Rebuilds the bottom canvas dock into a two-zone Constructivist bar with symmetric right-click drag-pan (`Select` mode) and right-click marquee box-select (`Pan` mode), fixes synchronous 3D `VdW` and `ESP` polarity surface rendering (all-atom Gasteiger–Marsili charges), and enforces idempotent product card writes.
- **Architecture Upgrade & Zero-Warning Build Pipeline**:
  - Introduces a unified reaction execution pipeline and runtime registry (`src/kernel/reactionPipeline.ts`) consolidating Stage 1 deterministic chemistry, Stage 2 async AI/quantum verification (`AbortSignal` + telemetry), and macroscopic process snapshots under one strongly typed contract.
  - Eliminates the `chem-engines <-> chem-knowledge-data` circular Vite chunk warning, clears all 7 Rust compiler warnings, and wires `android.yml` to automatically attach `Carbene-0.7.0-android-arm64.apk` to GitHub Releases.
- **Macroscopic Experimental Process Simulator (Macro Lab)**:
  - Interactive **Macro Lab** modal with animated SVG apparatus (round-bottom flask, reflux condenser, addition funnel, Schlenk line, autoclave), 3 addition orders, density-accurate liquid–liquid phase layering, precipitate/gas phenomena, Eyring $\Delta G^\ddagger$ time-evolution scrubber, adiabatic $\Delta T$ exothermic alerts, `pKa`/`LogD`-driven aqueous/organic workup partitioning, and one-click ELN SOP export.
- **2D Drawing & Publication Layout Enhancements**:
  - Adds **`Angewandte Chemie (Wiley-VCH)`** alongside ACS, RSC, and Nature journal presets, plus fine-grained layout toggles (monochrome print mode, condition/yield/formula/title visibility, and bond stroke width `1.4 / 1.8 / 2.2`).
  - Expands the 2D superatom library with 10 high-frequency protecting and coupling groups (`Cbz`, `Bz`, `Piv`, `PMB`, `MOM`, `TBS`, `Ms`, `Tf`, `Bpin`, `OAc`).
- **Large-Scale Random Audit & Kernel Accuracy Hardening**:
  - Excludes aromatic 6π pyrazole/indazole/imidazole/triazole/tetrazole NH sites from nucleophilic amine coupling, populates `reactionClass` / `ΔG` / `ΔG‡` / half-life on Brønsted proton transfer and inorganic redox pathways, and gates aqueous `E°` redox evaluation in non-ionizing organic solvents (`DCM`, `toluene`, `CCl₄`, `anhydrous_thf`).

### What's New in v0.6.2

- **Responsive 20-Row Substance Search & Explicit Candidate Bar**:
  - Defaults to a **5×20 desktop grid (100 items/page)** and automatically narrows columns while preserving 20 rows on zoomed or smaller viewports (`4×20`, `3×20` tablet/landscape, `2×20` mobile portrait).
  - Surfaces clear loading/hit status when expanding the 567k SQLite library, and routes all PubChem / OPSIN / direct SMILES resolutions into an explicit top candidate confirmation bar (zero silent canvas insertion).
- **Unified ΔG + ΔG‡ Readout & Conservation-Based Thermo Validation**:
  - Displays both reaction free energy **`ΔG`** and activation barrier **`ΔG‡`** side by side, removing the artificial `|ΔG| ≤ 2000 kJ/mol` cap in favor of finite-value checks, atom/charge conservation, identity-reaction `ΔG ≈ 0` invariance, and xTB per-heavy-atom collapse guards.
- **Solvent-Tiered Brønsted Proton Transfer & Heteroaromatic/Indole Kernel Hardening**:
  - Applies dielectric-aware proton-transfer thresholds ($\Delta\text{p}K_a \ge 2.0$ in polar solvents with $\varepsilon \ge 15$; **Rule of 3** $\Delta\text{p}K_a \ge 3.0$ in low-polarity/non-polar/neat media) with accurate 1:1 thermodynamic equilibrium conversion percentages.
  - Fixes heteroaromatic amine basicity (`2-aminothiazole`, `2-aminopyrimidine`) and excludes aromatic 6π pyrrole/indole NH, sulfonamide, thioamide, and phosphoramide nitrogens from nucleophilic amine coupling.
- **Real-Time Multi-Platform Edition Badges, Compound Reaction DAG & Android ARM64 (v0.6.1–v0.6.2)**:
  - Live **`Web Demo`** / **`Desktop & Mobile Lite · Standard · Extended`** badges, multi-branch reactant stoichiometry allocation (`split_ratio`, `excess_independent`, `priority_cascade`), MDL V2000 `M  RAD` radical round-trip, and pure-Rust ZIP + native `libonnxruntime.so` Android ARM64 APK builds (`Carbene-0.6.2-android-arm64.apk`).

</details>

### Key Features

- **Unified 2D/3D Editors & Curved-Arrow Reasoning**: Textbook skeletal layout (proper heteroatom anchoring, vertical H stacking for in-chain `–NH–`, exact bond clipping, IUPAC 4–10 coordination phases & `45° ×` symmetric arms, collinear `sp` ligands, `sp²` exterior anti-bisector carbonyl calibration, mitered centered double bonds, widest-gap dynamic lone pairs, `bicyclo[3.2.1]`/`[3.3.1]` templates + stereo-preserving Palytoxin compaction, collision-free atom badges), unified 3-zone 2D/3D Bauhaus editors sharing Select/Pan/Move (`M`) 8-quadrant navigation, manual undoable `全部补齐氢` button & `外观显示` rename, drag-to-extend zigzag **Carbon Chain (`K`)**, ChemDraw-aligned hotkeys (`r`=`Br`, `Shift+R`=`R1`, `k`=chain, `b`=bond), **3× high-DPI PNG copy**, `Ctrl+C`/`Ctrl+V` clipboard SMILES/V2000 MOL/CDXML exchange, isometric 2D projections for 3D cages, `2e` curved arrows & `1e` radical fish-hooks powered by the Rust BE-matrix engine, and **304+ templates**.
- **Full-Domain Sandbox, Inorganic Thermodynamic GEM Solver & Multi-Track Consensus**:
  - **IUPAC Red Book Inorganic Display Formulas & 4-Tier First-Principles Physical States `(s)/(l)/(g)/(aq)`**: Preserves pure Hill keys for DB indexing while displaying inorganic species in textbook IUPAC order (`NaN₃`, `H₂SO₄`, `KMnO₄`, `NH₄Cl`), resolving real-time phase via `L1 Measured/Periodic Table → L2 Dual-Head Physchem-GNN-v2 ONNX (AD-gated) → L3 Stein–Brown (1994) + Yalkowsky UPPER + Eyring Td + Kapustinskii Lattice Energy` with zero hardcoded temperature ceilings.
  - **Reaction-Class × Solubility × Safety-Veto Solvent Engine**: Adds `DMF` support, differentiates pure aqueous inorganic systems from organic `SN2` reactions with ionic nucleophiles (`NaN₃` / `NaCN` + `R–Br` → `DMF`/`DMSO`/`MeCN`), and enforces hard safety vetoes (e.g., azide × `DCM`/`CCl₄` to prevent explosive diazidomethane `CH₂(N₃)₂`, strong oxidants × ethers/alcohols/DMSO/DMF, strong hydrides × protic solvents).
  - **Rust Offline Inorganic Equilibrium Solver (`NASA9 GEM` + Aqueous `E°`/`Ksp`/`pKa`) & Dynamic Phase Diagrams**: Automatically bypasses `ReactionT5v2` on unmatched pure inorganic mixtures and solves Gibbs energy minimization via Two-Phase Simplex over 2,030 NASA Glenn CEA 9-coefficient species alongside aqueous equilibria, live `T–x / P–x` sweeps (`200–3500 K`, `0.01–200 atm`), and automated **Pourbaix `E–pH` corrosion/passivation/immunity diagrams** for 8 metals (`Fe, Cu, Zn, Mn, Al, Cr, Ag, Ni`).
  - **Crystal & Solid-State Lab (`.cif` + 3D Coordination Polyhedra + Powder XRD)**: Drag-and-drop `.cif` files or browse 10 built-in crystal prototypes (`NaCl`, perovskite, diamond, graphite, rutile, fluorite, zincblende) with 3Dmol.js supercell & translucent polyhedra rendering plus simulated `Cu/Mo/Co Kα` powder XRD patterns indexed by `(hkl)`.
  - **Interactive Curved-Arrow Mechanism Challenges & Isomer Explorer**: 8 hands-on electron-pushing challenges (SN2, carbene cyclopropanation & C–H insertion, E2, SEAr, Markovnikov addition) with live BE-matrix conservation grading, plus one-click enumeration of `(R)/(S)` & `(E)/(Z)` stereoisomers, keto–enol/amide tautomers, and resonance contributors.
  - **Built-in BE-Matrix Graph-Edit Core + Pluggable `GraphEdit-BE` ONNX Extension & Multi-Track Consensus UI**: Combines a zero-dependency deterministic BE-matrix editor, an optional ~1 MB dense `GraphEdit-BE` ONNX model in the Engine Center, `ReactionT5v2`, and `GFN2-xTB` through Reciprocal Rank Fusion (RRF) with strict atom-conservation hallucination rejection (`多轨共识` / `xTB 仲裁` badges).
  - **Multi-Step DAG Dirty Cascade & SE(3) 3D Trajectories**: Native `A + B ⟶ [Intermediate] ⟶ C + D` hyperedges, Hückel `4n+2`/`4n` classification, rigid-body SE(3) quaternion SLERP animations with optional `GFN2-xTB --path` multi-frame XYZ trajectories, `50` anchored curved-arrow visual atlases linked with `189+` mechanisms, and dynamic `2e` mechanism projection onto user substrates.
- **Decoupled Export vs. Local Engine Center & 6 Dual-Tone Themes**: Dedicated toolbar entries for publication/ELN export and local compute engines (**pure Rust native ONNX `ReactionT5v2 INT8`** with zero Python runtime, `GFN2-xTB`, `OpenBabel`, portable mode), plus 6 built-in themes organized into **Vivid Constructivist** (`bauhaus-studio` default, `lab-blueprint`, `dark-slate`) and **Plain Paper & Ink** (`epaper-warm`, `sage-paper`, `mono-high-contrast`) with a 1-click **Vivid / Plain** toggle.
- **3D Conformers & Local Quantum Chemistry**: MMFF94s-minimized 3D conformers, HOMO/LUMO volumetric `.cube` orbitals, and direct integration with **GFN2-xTB** (`--alpb` implicit solvation, Fukui `f⁻`/`f⁺` heatmaps, real Hessian vibrational modes), plus ORCA `.inp` / Gaussian `.gjf` export and `.cube`/`.out` drag-and-drop visualization.
- **Experimental Spectra Overlay, HRMS Fine Isotopes, Weighing Prep Sheet & Titration Beaker**: Drag-and-drop `.jdx`/`.dx`/`.csv` spectra for mirror overlay comparison with automated `CDCl₃/H₂O/EtOAc` solvent-residue flagging; exact polynomial-convolved HRMS isotope clusters (`Cl 3:1`, `Br 1:1`, transition metals) + ppm reverse-formula solver; multi-step reaction stoichiometry weighing sheets (`g`/`mg`/`mL` with printable HTML/CSV export); and an interactive indicator-colored titration beaker synchronized with `dpH/dV` derivative peaks and $\alpha_0\text{–}\alpha_n$ microspecies bars.
- **Spectroscopy, Descriptors, 4-Tier Systematic Naming & Biopolymers**: ¹H/¹³C NMR (HOSE codes, solvent switching, interactive peak-to-atom highlighting), IR, CIP `(R)/(S)` & `(E)/(Z)`, LogP/TPSA, Hückel MO, CFT complexes, Hammett pKa microspecies, multi-step retrosynthesis trees, **4-tier Structure → Name resolution (`L1 Core 10k+ idCode` → `L2 557k SQLite` → `L3 PubChem InChIKey/IUPAC` → `L4 Deterministic IUPAC + CCS 2017 Chinese Translator`)**, peptide/DNA/RNA/HELM v2 builders (`pep:AGFV`, `dna:ATGC`, `rna:AUGC`), and OCSR image-to-structure recognition.
- **Tier 0 Instant 10k+ + Tier 1 Core 567k SQLite + PubChem**: Built-in **10,035 Tier 0** curated compounds (incl. **97 curated lab mixtures**, `< 2 ms` in-memory fast path in both **Add Substance** and **Encyclopedia**, GHS hazard labels, safety notes & typical uses) organized by **3-dimension taxonomy (`4 Domains: Element / Inorganic / Organic / Mixture` + `7 Use Roles` + Chinese phase filters `气态 / 液态 / 固态 / 水溶液`, `0` undefined room-temp phases)**, seamlessly backed by **Tier 1 Core v2.0.0 (`carbene_core.sqlite`)** containing **567,468 deduplicated compounds** (`ghs_codes`, `XLogP`) plus **12 chemistry reference tables** (`< 1 ms` warm FTS5/indexed lookups), and online PubChem + Wikidata fallback.
- **ELN Export, 7-Apparatus Macro Lab, 6-Tab Settings & Publication Formats**: One-click **ELN Lab Sheet Export** (`.md`, print HTML/PDF, `.csv`), **7 interactive Macro Lab apparatus** with dark optical glass viewport, **6-tab Bauhaus Settings** (`Appearance / Canvas / Units / Compute / Network / Data`), reversible **Smart-PNG**, ACS/RSC/Nature/Angewandte SVG, LaTeX `\chemfig`, V2000 `.mol`/`.sdf`/`.cdxml`, and `.r2c`/`.chemdoc` project files.
- **AI Chemistry Copilot**: Zero hardcoded keys (stored locally in `data/config.json`); connects to Gemini, DeepSeek, local Qwen/Ollama/vLLM, or any OpenAI-compatible API with reasoning trace display, read-only KB tool calls, and human-approved multi-reactant canvas writes.

### Quick Start & Optional Engines

| Capability | Out of the box? | How to enable |
|---|---|---|
| 2D drawing (`K` carbon chain, `304+` templates), 3D conformers, spectroscopy, `50+189` mechanisms, ELN export | ✅ **Ready** | Zero configuration, fully offline |
| Tier 0 fast compound picker & encyclopedia (`10,035` curated + `97` mixtures) | ✅ **Ready** | Built in (`< 2 ms` priority fast path, 3-dimension Chinese taxonomy); falls back to PubChem online |
| Tier 1 Core offline DB v2.0.0 (`567,468` compounds + 12 reference tables) | 🔘 **Standard / Extended** | Bundled in `portable-standard.zip`, `portable-extended.zip` and NSIS Standard; Lite can import `carbene-tier1-core-v2.0.0.zip` (SHA-256 verified) |
| Local ONNX Model Matrix (16 / 24 / 32 models) | ✅ **Tier-bundled / 🔘 One-click in Engine Center** | Lite bundles 16 models (`< 50 MB`), Standard 24, Extended all 32; stored externally in `sidecar/models/` with tier batch and per-model one-click downloads (pure Rust `ort`, zero Python) |
| Offline forward reaction model (`ReactionT5v2 INT8 ONNX`) | 🔘 **Extended / One click (`152 MB`)** | Pre-bundled in Extended; other editions download model weights in Engine Center and run **natively in Rust via `ort` + `tokenizers` + `onnxruntime.dll`** (`0.33 s`/prediction on CPU, zero Python/PyTorch) |
| GFN2-xTB optimization / `--alpb` / Fukui heatmaps / vibrations | 🔘 **Extended / One click** | Pre-bundled in Extended (`sidecar/xtb/`); other editions one-click install in Engine Center |
| OpenBabel / ORCA DFT | ⚠️ **Bring your own** | Set binary path in Engine Center or place inside `data/binaries/` (ORCA license prohibits redistribution) |
| AI Copilot | ⚠️ **Bring your own model** | Configure Gemini / DeepSeek / OpenAI-compatible API or local Ollama / vLLM |

### Build & Test

```powershell
cargo test --workspace
pnpm test
pnpm install
pnpm tauri dev
pnpm tauri build
```

### License & Security

Released under **AGPL-3.0**. See [COPYING](COPYING), [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md), and [SECURITY.md](SECURITY.md).
