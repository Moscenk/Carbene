# Carbene 开发进度与架构路线文档

> 更新时间：2026-12-27 | 当前版本：**`v1.2.5`** | 回归测试：**`185 / 185 PASS`** | Rust `chem-core` 单测：**`54 / 54 PASS`** | Held-out 基准：**`18/18 (100%)` · `FPR 0%`（旧版）**
> 开发红线与规范约束见根目录 `AGENTS.md`。下一阶段务实路线见 `docs/ROADMAP_P0_P3.md`。

---

## 一、当前已完成进度（v1.1.0 → v1.2.4）

### 1. 工作台 UI / 布局 / 双语国际化
- **右侧双栏定稿**：
  - 右一栏（扩展信息 / `Inspector`，默认 `301px`）：`视图` · `反应` · `物化` · `立体` · `波谱`（`立体` 集成几何数据与杂化/VSEPR/Fukui/键长键角详情）。
  - 右二栏（辅助工具 / `Tools`，默认 `251px`）：`AI` · `任务` · `实验` · `草稿`（`实验` 适配窄栏竖排并直达宏观实验模拟器；`AI` 输入框 `rows>=2`、`min-h-[46px]`、快捷条横向滚动，杜绝窄栏/单栏裁切）。
  - 底栏代码保留但默认隐藏；右上角状态灯整合 `任务状态 | 健康检查` 双切页；逆合成放回工具箱「反应与实验」弹窗并支持最高 10 步多步树一键铺开。
- **英文 UI 切换（`src/i18n/ui.ts`）**：顶栏按钮、组件面板、左右两栏页签、4 组 12 项工具箱菜单、语言设置项及实验面板已接入 `locale === 'en'` 实时双语切换。
- **保存与搜索体验加固**：
  - 空白画布及默认未命名标题与历史路径不匹配时，点击保存强制弹出「另存为」；静默保存状态灯明确提示文件名。
  - 顶栏搜索输入 SMILES 特征串时禁止 SQLite FTS5 模糊候选劫持回车；解析失败保留输入并展示红色错误条。
  - 结构简式解析器（`parseCondensedFormulaToSmiles`）支持相邻价态亏缺自动成键配对（如 `CH2CHCH2+` → `C=C[CH2+]`）。
  - 修正碳酸 `O=C(O)O` 离线系统名误判为甲酸；支持常见高聚物（含 `25067-58-7` 聚乙炔等）`[ … ]ₙ` 规范展示。
  - 逆合成铺开与画布全面刷新严格遵循主/副标题规则，自动清洗 `前体 / 砌块 / 底物` 等占位标题。

### 2. 2D / 3D 化学绘图几何修复
- **环内双键闭合**：恢复 `MoleculeSvg.tsx` 中 `layout.mode === 'inner'` 分支，环内双键严格闭合零断口；端基杂原子/孤立双键保持对称居中严格对齐原子字母中心。
- **非凸芳香外周（薁 10π 等）圆弧规范化**：2D（`MoleculeSvg.tsx`）与 3D（`delocalizedPi3D.ts`）同步重构——识别凹桥头/稠合弦拆分凸瓣，按 $\theta = 360^\circ \times \frac{k}{N}$ 绘制完整内切正圆弧（五元环 $288^\circ$、七元环 $308.6^\circ$），相邻圆弧端点直接用单条直线段连接闭合。

### 3. 纯 Rust 化学内核与计算引擎闭环（v1.2.3）
- **纯 Rust 确定性 IUPAC 2013 命名器（`crates/chem-core/src/iupac.rs`）**：原生支持 Von Baeyer 桥环与 `oxa/aza/thia` 杂原子替换命名（如 `bicyclo[2.2.1]heptane`、`7-oxabicyclo[2.2.1]heptane`）、常见单环杂环、碳酸守恒及完整无环主链/主官能团系统命名；已双端接入 WASM / Tauri，回归测试 `#179` 通过。
- **纯 Rust 通用图反应引擎 L2+L3+L5 闭环（`crates/chem-core/src/graph_rxn.rs`）**：
  - 扩充至 **7 大守恒基元算子**：质子转移（$\Delta\text{p}K_a \ge 1.5$ + 共轭氮门控）、路易斯酸碱配位、极性 $\pi$ 键亲核加成（排除共振钝化羰基假阳性）、$S_N2$ 亲核取代（叔碳位阻拦截）、$E2$ $\beta$-消除（非共振强阴离子碱 + Zaitsev 加权）、烯/炔亲电加成（马氏规则 & $\text{X}_2$）、Diels–Alder $[4+2]$ 环加成；
  - 新增 **L3 2 步缩合消除涌现（`condensation_elimination`）**：自动从四面体加合物展开酰基亲核取代（酰氯+胺→酰胺+HCl）与亚胺缩合脱水，无需手写人名反应模板；
  - 新增 **Channel H（`redox_hydride_oxidant`）第一性原理氧化还原算子**：基于 `is_open_shell_radical`（显式自由基/主族总价电子数奇偶）与 `compute_atom_oxidation_states`（Pauling 电负性氧化态），自动识别氢负离子还原剂（$EN(M)<2.15$）与氧化性自由基/高价端基氧/过氧键的不可逆氧化还原并生成守恒产物；同步修复 `propertyReactivityEngine.ts` 可逆路易斯配位自指与假阳性拦截，回归测试 `#181` 通过。
  - 内置连通分量拆分、规范 SMILES 去重、逐元素 + 电荷守恒检验与 **L5 Held-out 阴性对照基准**，回归测试 `#178` / `#180` / `#181` 与 51 项 Rust 单测全绿。
- **2D/3D 视觉与交互细节打磨（v1.2.3）**：大分子 1.0× 键宽按平均键长上限约束防粗黑体；两处粗细倍率滑块下方标记统一为抗锯齿 SVG 等腰直角三角形；设置「界面语言」与「屏幕布局」置顶并全工作台打通英文切换；温/压/光预设补全 `.cb-tier-pressure6` 深红色、单行防折行、大数统一科学计数法与同色单线方框（`cb-keep-border`）；3D 视图初始角度采用 Horn 四元数保手性对齐 2D 卡片；框选期间全局禁止误选 UI/SVG 文字。
- **xTB 性能与缓存修复（`src-tauri/src/sidecar_xtb.rs` & `useWorkspaceStore.ts`）**：修复 `xyz_override` 绕过缓存问题；重试/GFN-FF 兜底共享总 `deadline`；队列按总原子数升序执行，小分子秒出。

### 4. `v1.2.4` 高内聚低耦合复合架构与多保真度纯 Rust v2 引擎落地
- **六边形纯 Rust `chem-core` v2 引擎（`crates/chem-core/src/speciation.rs` & `engine.rs`）**：
  - 新增 **L0 物种分布与介质求解器（`speciation.rs`）**：自动识别反应池中的水活度/浓稀酸脱水环境、介质类型与活性物种。
  - 新增 **Trait 驱动的六边形管线（`engine.rs`）**：抽离 `ReactionOperator`、`EnergyScorer`（`PhysicsBepScorer`）与 `HazardEvaluator`（`DefaultHazardEvaluator`）三大独立 Trait，实现 L5 竞争路径微动力学选择性（Eyring Boltzmann 归一化，总和 100%）、自适应量子精修标记（`needs_quantum_refine`）与非拦截式高危评估。
  - 双端暴露统一入口：WASM `run_reaction_engine_v2_json` 与 Tauri 原生命令 `chem_run_reaction_engine_v2`。
- **复合运行时门面 `IChemRuntime`（`src/kernel/runtime/chemRuntime.ts`）**：
  - 严格分层路由：**Tier 0 同步快路径**（主线程同源 `chem-core-wasm`）、**Tier 1 异步算力路径**（桌面端优先走原生 Tauri Rust IPC，Web 端回退 WASM）与 `(CanonicalReactionHash, ConditionFingerprint)` LRU 结果缓存，业务层与平台实现彻底解耦。
  - 同步收紧 2D 过渡金属 `*`（外推 `0.2×pad`、基线 `+0.1×H_cap`）与孤对电子（`0.5×pad`）间距。
- **Held-out 黄金反应基准测试（`scripts/benchmark-heldout.ts`）与回归 `#182`**：覆盖有机、无机、多组分/配位、高危非拦截、微动力学与阴性对照 6 大象限，实测 **Top-1 `18/18 (100%)`、阴性假阳性率 `0/4 (0%)`**，`182 / 182 PASS`、`53 / 53` Rust 单测全绿。

---

## 二、下一阶段重点路线图

> 已修订为更务实的 **P0–P3 路线图**，详见 `docs/ROADMAP_P0_P3.md`。
> 核心调整：放弃“通用 99% Top-1”口号；以守恒合法性、阴性 FPR、Top-5 召回率、选择性预测与不确定度区间为核心指标；L4b 拆分为图模型快层与反应型 MLIP 3D 慢层；GFN2-xTB 不再对 `|ΔΔG‡| < 12 kJ/mol` 竞争路径做最终裁决，最终精修交由用户显式触发的外部 DFT。

### 方向 B：宣传片与多端生态
- 中文 2 分钟主宣传片已按 `v1.2.4` 重新录制并同步至 `D:\Carbene\Carbene-v1.2.4-promo-1080p.mp4`；中文 9:16 竖屏、英文 1080p 成片位于 `D:\Carbene\`。后续按需升级英文/竖屏版本与 Edge TTS 神经旁白。
