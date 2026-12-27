# Carbene Agent 开发铁律与红线（AGENTS.md）

> **所有参与 Carbene 开发的 AI Agent / 协作者在修改任何代码前必须完整阅读本文件。**
> 详细开发进度、已完成里程碑与后续路线图见 `docs/DEVELOPMENT_PROGRESS.md`。

---

## 一、核心架构红线（严禁违背）

1. **化学内核单一事实来源必须在纯 Rust（`crates/chem-core`）**
   - **严禁**在 TypeScript（`src/kernel/*.ts`）中新增或堆积化学图算法、反应图变换、电子结构计算、守恒/热力学求解等核心化学内核逻辑。
   - 新增通用化学算法必须写在 `crates/chem-core/src/`，通过 `crates/chem-core-wasm`（WASM）与 `src-tauri/src/commands.rs`（Tauri IPC）双端暴露；TS 层仅允许做薄桥接、UI 适配与极轻量回退。
   - 生产路径的 Rust 代码**禁止 `.unwrap()`**，须妥善处理 `Option`/`Result`。
2. **严禁用「按分子式/元素计量查表」冒充「通用图变换计算引擎」**
   - 通用反应引擎必须从 `ChemGraph` 的电子/拓扑描述符出发（电荷、孤对电子、可转移显/隐式 H、Fukui 指数、pKa、轨道空位等），执行原子/键/电荷守恒图变换（优先经 `be_matrix::apply_curved_arrows`）并用热力学/动力学模型排序。
   - 质子转移通道必须有严格的 $\Delta\text{p}K_a = \text{p}K_a(\text{BH}^+) - \text{p}K_a(\text{HA}) \ge 1.5$ 门控，且必须排除与羰基/芳环/不饱和碳/吸电子杂原子共轭的非碱性氮（酰胺、吡啶酮、萘啶酸、苯胺、O-磺酰羟胺等），防止假阳性质子化。

---

## 二、UI / 布局 / 命名不可违背规则

1. **卡片主标题与副标题规则（任何入口零例外，含逆合成、反应推演、导入、刷新）**
   - **主标题**：常用名优先（缺失时回退系统/标准名，再回退规范分子式）。
   - **副标题**：系统/标准名优先（与主标题重复时去重隐藏）。
   - **严禁**把角色占位词或步骤描述写入 `node.title`（如 `胺前体`、`醛/酮前体`、`金属氢氧化物沉淀 (Al(OH)3)`、`推演产物`、`砌块`、`底物`）。角色与步骤说明只能写入 `node.notes`。
   - 逆合成单步/多步铺开（`applyRetrosynthesisToCanvas` / `applyMultiStepRetrosynthesisToCanvas`）与卡片刷新（`refreshAllCanvasCards`）必须走统一命名管道（`resolveStructureName` + 占位词清洗）。
2. **三栏布局与页签定稿（严禁擅自改名或增删顺序）**
   - **右一栏（扩展信息 / `Inspector`，默认 `301px`）**：5 页签顺序固定为 `视图 (View)` · `反应 (Rxn)` · `物化 (Props)` · `立体 (Stereo)` · `波谱 (Spec)`。其中 **`视图` 严禁改名**；`立体` 面板集成几何数据与杂化/VSEPR/Fukui/键长键角详情。
   - **右二栏（辅助工具 / `Tools`，默认 `251px`）**：4 页签顺序固定为 `AI` · `任务 (Tasks)` · `实验 (Lab)` · `草稿 (Pad)`。窄栏（`251px`）与单栏上下堆叠模式下，所有输入框（特别是 AI 输入框 `min-h-[46px]`、`rows>=2`）与按钮条必须完整显示、绝不裁切或挤压。
   - **底栏（`bottom1`）**：保留底层代码，默认隐藏为空。
   - **工具箱**：逆合成归属「反应与实验」分组弹窗（支持 2–10 步多步树递归一键铺开）。
   - **右上角状态灯**：下拉框整合全宽双分段切页 `任务状态 | 健康检查`。
3. **保存与另存为行为**
   - 空白画布或默认未命名标题（`未命名化学画布` / `未命名` / `工作区` / `Workspace`）与历史 `filePath` 文件名不匹配时，点击「保存」**必须弹出「另存为」对话框**，严禁静默覆写旧文件。
   - 静默覆写成功时，状态灯必须明确提示带文件名的反馈（如 `已保存 xxx.r2c`）。
4. **搜索框与 SMILES / CAS / 结构简式解析**
   - 输入明显 SMILES 语法串（含 `[` `]` `=` `#` `@` 等）时，**禁止**本地/SQLite FTS5 模糊候选劫持回车。
   - 解析失败时**严禁静默清空输入框**，必须保留用户输入并弹出清晰错误提示。
   - 省略 `=`/`#` 的结构简式（如 `CH2CHCH2+`）须自动配对相邻价态亏缺原子（→ `C=C[CH2+]`），避免误生成双自由基。
   - 常见高聚物（如 `25067-58-7` 聚乙炔等）按 `structure_kind: 'polymer'` + 重复单元方括号 `[ … ]ₙ` + `(C₂H₂)ₙ` 展示。
5. **中英文双语 UI**
   - `locale`（`'zh' | 'en'`）与 `nameDisplayLocale` 联动，所有新增顶栏、侧栏页签、工具箱、弹窗控件必须通过 `src/i18n/ui.ts`（`tr(locale, zh, en)`）或对应双语映射提供英文文案。

---

## 三、2D / 3D 化学绘图严格几何规范

1. **双键绘制与粗细倍率（`MoleculeSvg.tsx`）**
   - **环内双键与隐藏碳内烯烃（`layout.mode === 'inner'`）必须保留内侧双线模式**，确保所有环顶点严格闭合、零断口；**严禁**强行把环内双键改为居中双线导致外线端点悬空脱节。
   - 端基杂原子双键（`C=O`、`O=C=O`、`C=NH` 等）与孤立双键（`layout.mode === 'centered'`）统一采用对称居中双线，保证在任意粗细倍率下视觉中心严格对齐原子字母中心。
2. **离域大 $\Pi$ 键圆弧规则（2D `MoleculeSvg.tsx` 与 3D `delocalizedPi3D.ts` 严格同步）**
   - **内切正圆半径**：统一 $r = \text{apothem} - 0.10\bar{L}$（全分子平均键长的 10%）。
   - **圆心角严格按共轭键占比计算**：$\theta = 360^\circ \times \frac{k}{N}$（$k$ 为共轭键数，$N$ 为所属/补齐凸多边形总边数）。
     - 例：薁（Azulene）10π 外周拆为 5 元环（$k=4, N=5 \Rightarrow \mathbf{288^\circ}$）+ 7 元环（$k=6, N=7 \Rightarrow \mathbf{308.6^\circ}$），两段完整圆弧的端点之间直接用**单条直线段**连接闭合，严禁只画到边中点或用质心收缩折线。
     - 例：开放锯齿链每个凹拐点画完整内切圆弧（覆盖相邻两整键），相邻圆弧端点直接用直线段连接。
   - 中性偶数中心闭壳层无环共轭多烯（如 `(3E)-己-1,3,5-三烯`）遵循 IUPAC GR-6.5 保持局域交替双键，不自动画大 $\Pi$ 弧。

---

## 四、性能与发布验证门禁

1. **xTB 优化性能红线**
   - `sidecar_xtb.rs` 必须对常规画布优化命中内存与磁盘缓存（不得因传入 `xyz_override` 绕过缓存）；重试与 GFN-FF 兜底必须共享同一条总 `deadline` 预算，小分子（$\le 12$ 原子）总预算 $\le 25\text{s}$、单次 $\le 12\text{s}$。
   - 优化队列按总原子数升序排入，确保小分子秒出，不被超大分子阻塞。
2. **提交/发版前必过检查**
   - `cargo test -p chem-core` 全部通过；
   - `pnpm build:wasm`（若修改了 `crates/chem-core*`）；
   - `pnpm build` 零 TypeScript/Vite 错误；
   - `pnpm test` 全量回归测试 `0 FAIL`；
   - 桌面端发布：`cargo build --release --manifest-path src-tauri/Cargo.toml --features custom-protocol`，覆盖 `D:\Carbene\Carbene.exe` 后推送 Git 与 Tag。
