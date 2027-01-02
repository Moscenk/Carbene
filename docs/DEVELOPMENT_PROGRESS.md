# Carbene 开发进度与架构路线文档

> 更新时间：2027-01-02 | 当前版本：**`v1.7.0`** | 回归测试：**`242 / 242 PASS`（`IPC_CONTRACT: PASS` 180 导出 + `ARCH_GUARD: PASS`）** | Rust `chem-core` 单测：**`151 / 151 PASS`（`0` `.unwrap()`，86 文件）** | 纯 Rust 占比：**`TS=37,699 | Rust=74,691 | ratio=0.50:1 (< 1.0)`** | `TSX=55,935 / 56,200` | Multi-1000 v3（五源等权 N=1,000）：**`Matched 74.6% | FormulaHit 41.2% | ExactSMILES 38.3% | Conserved 73.5% | mean 52ms`** | Real CChO/IChO 608：**`Matched 46.4% | FormulaHit 29.1% | ExactSMILES 27.5%`**
> 开发红线与规范约束见根目录 `AGENTS.md`。冻结基准详情见 `docs/BENCHMARK_v1.3.0.md` 与 `benchmarks/v150_digest.md`，务实路线见 `docs/ROADMAP_P0_P3.md`，合规扫描见 `docs/LICENSE_COMPLIANCE_AUDIT.md`。

---

## 一、当前已完成进度（v1.1.0 → v1.7.0）

### 0k. `v1.7.0` 电化学/单组分光解、法扬斯共价规范化、`U = 25px` 画布标准化、语义色收口与 Waves 13–14 跃升
- **外加电压（通电）电化学全链路与单组分光化学光解（纯 Rust `mixture_eval.rs` + `universalReactionSandbox.ts`）**：
  - 条件栏新增「通电」电压输入与 `V/mV` 预设下拉（`-3.0 V` 至 `+3.0 V`），补齐光照预设全波段说明徽标；
  - 纯 Rust 引擎新增 Nernst 标准电极电势半反应/水电解通路，以及基于 $E_\gamma = 119626.57/\lambda$ vs BDE 的通用单组分光解引擎（覆盖 `2 O₃ —hν(254 nm)→ 3 O₂`、`2 H₂O₂ → 2 H₂O + O₂`、`Cl₂/Br₂/I₂` 均裂与 `2 NO₂ → 2 NO + O₂`）；
  - 通电与光化学反应自动在催化剂栏附着紫色 `e⁻` / `γ` 粒子催化剂卡片（`#9333EA`），完整接入「清除标记」机制。
- **法扬斯规则共价金属卤化物规范化与 2D 渲染全链路居中审计**：
  - `crates/chem-core/src/smiles.rs`（`normalize_covalent_metal_halide`）与 `chem-core-wasm/src/lib.rs`、`localKernel.ts`：依据法扬斯极化规则与 Pauling 电负性差 $\Delta\chi$，自动将 PubChem 离散离子式强极化卤化物（`FeBr₃`/`FeCl₃`/`AlCl₃`/`TiCl₄`/`SnCl₄`/`HgCl₂` 等）转为对称共价结构，同时保留 `NaCl`/`CaCl₂`/`AlF₃` 等典型离子盐；
  - `crates/chem-core/src/pub_tools.rs` 修复带电环正离子（如 `6-bromocyclohexa-2,4-dien-1-ylium`）被误缩为 `Cy` 超原子的问题，并完成全应用 8 处 `<MoleculeSvg>` / `computeGraphViewBox` 居中对齐排查。
- **画布 `U = 25px` 网格标准化、箭头/展开中间体精修与主题语义色收口**：
  - 常规卡片/箭头对齐主题细分强调色 `#1446A0`，核反应对齐大类强调色 `#C8231B`，与错误/溶剂冲突红 `#DC2626` 分离；「动力学 / 能垒高亮」并入中间体/过渡态橙色 `#EA580C` / `#FB923C`；统一工具箱 ADCR 图标样式；
  - `canvasAutoLayout.ts` / `InfiniteCanvas.tsx` / `useWorkspaceStore.ts` 全面标准化为 `U = 25px` 整数倍与单一伸出段基准 `S`（紧凑 `2U=50` / 标准 `3U=75` / 宽松 `4U=100`），横纵伸出段 1:1 等长；收起/展开箭头由反应卡两侧分段伸出并统一三角大小，双展开中间体居中留白放置反应卡，删除多余 `+`、外层 `[ ]` 及催化剂冗余文字。
- **Multi-1000 v3 与基准趋势图升级**：
  - Waves 13–14 推动 Multi-1000 v3 达到 `Matched 74.6% | FormulaHit 41.2% | ExactSMILES 38.3% | Conserved 73.5%`（均值 `52ms`），并生成更纱黑体版 `docs/assets/benchmark-trends.png`。

### 0j. `v1.6.5` Wave-2/Wave-3 五库联合审计与全量根因修复、7 大通用有机算子、Kekulé 无关哈希与 Cloudflare D1 5,000× 止血
- **Cloudflare D1 `rows_read` 每日 5M 限额止血与优雅降级**（[functions/api/[[path]].ts](../functions/api/[[path]].ts)、[webOnnxSuite.ts](../src/kernel/webOnnxSuite.ts)）：
  - 彻底移除 FTS5 查询中的 `ORDER BY bm25(substances_fts)` 全索引排序（改为纯 `LIMIT` 截断 postings，自然按 `rowid` 优先返回 Tier 0）；
  - 移除 B-tree 前缀索引（`idx_sub_name_en` / `idx_sub_name_zh`）上的 SQL `LENGTH()` / `s.tier` 排序与未索引过滤条件，改为严格按索引顺序读取并在 Worker JS 内存中完成筛选/排序；
  - 空查询改为 `rowid > 0 / 10000` 主键切片，ASCII 仅在 `>=3` 字符时触发 FTS5；规范化 24h 边缘缓存键；新增 5 分钟服务端 / 10 分钟客户端配额熔断；D1 受阻时 `/api/feedback` 自动直投 GitHub Issues 兜底避免 500；`/api/health` 同步至 `1.6.5`。
- **Wave-2 明细表全量错因根因修复（纯 Rust 单一事实来源，零硬编码）**：
  - [isomer_lab.rs](../crates/chem-core/src/isomer_lab.rs)：`compute_wl_ranks` 与 `canonical_topology_hash_core` 对 `aromatic_system_atom_ids` 内部芳香键统一归一化为键阶 `4`，彻底消除同分子不同 Kekulé 相位导致的假 `isomer_miss`（驱动 `ORDerly_AZ_ELN` Exact SMILES 飙升至 **`86.0%`** / **`92.0%`**）；
  - [product_rewriter_ops.rs](../crates/chem-core/src/reaction_pipeline/product_rewriter_ops.rs)、[mixture_eval.rs](../crates/chem-core/src/reaction_pipeline/mixture_eval.rs)：修复裸 `[H⁻]` 羰基还原与裸 `[C⁻]#N` 氰醇加成的真实守恒漏洞（无质子源时严格生成 `[O⁻]` 负离子）；
  - [species_profiler.rs](../crates/chem-core/src/reaction_pipeline/species_profiler.rs)、[ch_acid_lewis.rs](../crates/chem-core/src/graph_rxn/ch_acid_lewis.rs)、[ch_catalysis_general.rs](../crates/chem-core/src/graph_rxn/ch_catalysis_general.rs)、[ch_organic_polar.rs](../crates/chem-core/src/graph_rxn/ch_organic_polar.rs)、[bimolecularCoupling.ts](../src/kernel/bimolecularCoupling.ts)、[organicReactionRules.ts](../src/kernel/organicReactionRules.ts)：① 排除含碳 `R-SO₂Cl` 误标无机水敏卤化物、无水醇/酸存在时跳过 `SOCl₂` 无机水解；② 排除 `[BF₄⁻]`/`[AlCl₄⁻]` 无 H 阴离子误判氢负离子供体；③ 拦截大体积硼酸/硼烷虚假路易斯加合与硼氢根 FMO 加合；④ 阻止 `CO₃²⁻` 抢占 SN2 自烷基化；⑤ 修复亚胺缩合 `ΔG = -22`、SNAr 无金属阴离子 `X⁻` 电荷守恒、路易斯加合 `-42 kJ/mol`、芳基卤脱卤 `-185 kJ/mol` 与燃烧路径 `-418 kJ/mol·O₂` 兜底；
  - [sandbox_core.rs](../crates/chem-core/src/reaction_pipeline/sandbox_core.rs)、[graph_rxn/mod.rs](../crates/chem-core/src/graph_rxn/mod.rs)、[universalReactionSandbox.ts](../src/kernel/universalReactionSandbox.ts)：重构多组分「共价成键优先于可逆旁观者酸碱成盐/路易斯加合」通用排序，并修复 Boc 脱保护将酸催化剂误计入参与反应物。
- **新增 7 类通用纯 Rust 有机转化算子**（[ch_organic_functional.rs](../crates/chem-core/src/graph_rxn/ch_organic_functional.rs)，零 `.unwrap()`，严格守恒）+ 3 类催化/离子基元算子（`ch_catalysis_general.rs` Channel T Pd/Ni 偶联、`ch_acid_lewis.rs` A2/B2、`mod.rs` 四面体氧负离子塌缩）：
  - 磺酰化（`sulfonylation`）、`SOCl₂/(COCl)₂` 氯代/酰氯化（`thionyl_chlorination`）、环氧化物亲核开环（`epoxide_ring_opening`）、异氰酸酯/异硫氰酸酯加成（`isocyanate_addition`）、通用还原（`hydride_reduction` 含离解态 `[Al+3]+[H-]` / `nitro_reduction`）、酯皂化与酸酐/氯甲酸酯酰化与碱促 `O/N/S`-烷基化（`ester_saponification` / `acyl_substitution` / `base_promoted_alkylation`）、醇氧化与酸/氟脱保护（`alcohol_oxidation` / `deprotection`: Boc + 硅醚）；
  - 审计工具升级：[extract-extra-datasets.py](../scripts/extract-extra-datasets.py)（`RxnINSIGHT` 并入 `REAGENT/CATALYST` 列 + `--wave3`）、[audit-uspto-full.ts](../scripts/audit-uspto-full.ts)（边级参与物精确守恒校验 + CSV `rxnClass` 列）。
- **Wave-2 修复前后（同种子 `20270102`）vs Wave-3 盲测（`20270103`）对比**（[wave2_1000_audit.md](audits/wave2_1000_audit.md)、[wave3_1000_audit.md](audits/wave3_1000_audit.md)）：

| 指标 | Wave-2 修复前 (`20270102`) | Wave-2 修复后 (`20270102`) | Wave-3 盲测 (`20270103`) |
| --- | ---: | ---: | ---: |
| 耗时 / 均值 / p95 | `88.3s` / `88 ms` / `354 ms` | **`67.1s`** / `67 ms` / `251 ms` | **`65.6s`** / `66 ms` / `238 ms` |
| 崩溃 / SolventOK / 2D_OK | `0` / `100%` / `100%` | **`0` / `100%` / `100%`** | **`0` / `100%` / `100%`** |
| Matched | `52.0% (519/999)` | **`67.5% (674/999)`** | **`68.4% (683/999)`** |
| Formula Hit | `17.8% (178/999)` | **`23.1% (231/999)`** | **`23.6% (236/999)`** |
| Exact SMILES | `14.3% (143/999)` | **`20.6% (206/999)`** | **`21.2% (212/999)`** |
| `unbalanced_atoms_charge` | `164` | **`5` (`-97.0%`)** | **`2` (`-98.8%`)** |
| `thermo_missing_or_outlier` | `0` | **`0`** | **`0`** |
| `ORDerly_AZ_ELN` (Formula / Exact) | `94.0%` / `64.0%` | **`94.0%` / `86.0%`** | **`92.0%` / `92.0%`** |
| `RxnINSIGHT` (FGA / Ox / HetAlk Exact) | `11.1%` / `0.0%` / `7.4%` | `25.9%` / `3.7%` / `14.8%` | **`37.0%` / `25.9%` / `25.9%`** |

### 0i. `v1.6.4` 补丁：居中四向对称反应枢纽卡、溶剂/动力学配色重构、BDE/D1/反馈加固与多库 Wave-1 审计
- **居中四向对称「反应枢纽卡」与栅格对称间距（消除悬空断线与丑陋常数）**：
  - [InfiniteCanvas.tsx](../src/canvas/InfiniteCanvas.tsx)：反应条件卡垂直居中骑跨主反应箭头 `y = my`（不透明底色 `bg-slate-900`），将原悬浮 ΔG / ΔG‡ 胶囊合并入卡片底部单行；上方催化剂双向线直连卡片顶边 `my`（三角箭头置于可见段中点 `cy..my-36`），下方溶剂双向线直连卡片底边 `my`（三角箭头置于可见段中点 `my+36..sy`）；多选序号徽标由硬编码绿色 `#16a34a` 改为主题品牌蓝 `var(--cb-accent)`；
  - [canvasAutoLayout.ts](../src/canvas/canvasAutoLayout.ts)：移除非栅格常数 `62/65/6/96/25`，统一为 `HUB_HALF_H = 75 (3U)` + `SIDE_CHANNEL_GAP` 预设（`compact 2U / standard 3U / relaxed 4U`，上下镜像严格对称 `±5U / ±6U / ±7U`）；
  - [SolventPickerPopover.tsx](../src/canvas/SolventPickerPopover.tsx)：清理硬编码 `rgb(...)` 浅字暗底导致浅色模式下文字黯淡的问题，全部改用 `--cb-surface / --cb-surface-alt / --cb-ink / --cb-ink-muted / --cb-border` 语义变量。
- **语义配色调整（`themes.ts` / `index.css` / `SettingsWidgets.tsx` / `enTranslator.ts`）**：
  - 溶剂卡片与连线由 `#0D9488`/`#2DD4BF` 调整为更醒目的天青蓝 **`#0891B2`（浅）/ `#22D3EE`（暗）**，拉大与墨绿催化剂（`#047857`/`#10B981`）的色差；
  - 「动力学 / 能垒高亮」（`--cb-sem-kinetics`：能垒曲线 ΔG‡、TS‡ 标记、LUMO 轨道线与 ODE 曲线）调整为靛蓝 **`#4F46E5`（浅）/ `#818CF8`（暗）**，避免白色在浅色背景不可见，并补齐双语说明。
- **物理热力学、反馈链路与 Cloudflare D1 额度加固**：
  - [thermo_group.rs](../crates/chem-core/src/thermo_group.rs)：`estimate_pauling_bond_energy_kj` 增加高 Δχ 离子键饱和阻尼（`Cs-F ≈ 529 kJ/mol`），弱键下限由 `60` 降至 `10 kJ/mol`（不虚高 `Hg-Hg`），补齐 `B=O / B=N / Si=O / C=Si / C=P / P=N / N=S / O=Cl,Br,I / P=S / As=O / Se=O` 实验 BDE，并扩充 `elem_std_entropy_j` 与原子量兜底；
  - [feedbackCapture.ts](../src/services/feedbackCapture.ts) / [reactionFeedback.ts](../src/services/reactionFeedback.ts) / [ReactionFeedbackBox.tsx](../src/ui/ReactionFeedbackBox.tsx)：截图克隆补齐 `data-theme-mode`，新增画布卡片可见文字快照、`edgeMeta`、`displaySettings`、`safeSmiles` 结构摘要兜底及超体积省略原因；
  - [functions/api/[[path]].ts](../functions/api/[[path]].ts) / [webOnnxSuite.ts](../src/kernel/webOnnxSuite.ts)：修复 D1 每日 77% `rows_read` 飙升（FTS5 改为内层 `LIMIT` 子查询截断后再 JOIN，消除 56.7 万行全表 JOIN 排序；中文与英文兜底改走 `idx_sub_name_zh` / `idx_sub_name_en` 索引前缀范围查询，消除 10,000 行无索引 `LIKE` 全扫；`ensureFeedbackTable` 按 isolate 缓存；`s-maxage>=3600` 缓存头；修复 `payload_json` 在 64 KB 硬截断产生非法 JSON 的缺陷）。
- **通用引擎修复（Wave-1 多库审计 + 薁/`C₃H₃⁺` + `S₄/Se₄/Te₄`）**：
  - 将 `delocalized_pi::aromatic_system_atom_ids` 并入 `product_rewriter.rs::aromatic_id_set` 与 `species_profiler.rs::aromatic_ids`（`has_aromatic_ring` 阈值 `≥3`），`ch_organic_polar.rs` 阻止环丙基正离子触发 Diels–Alder；`solvent_advisor.rs` 对带电有机离子/裸碳正离子排除 `toluene`/`hexane`/`ccl4` 并提示补充弱配位抗衡离子；新增 `As₂F₁₂S₄/Se₄/Te₄` 零多余 H 回归单测；
  - **每分子 EHT 轨道缓存**（`orbitals.rs::analyze_bimolecular_fmo_from_reports` + `graph_rxn::PairCtx::cached_fmo`）消除多试剂反应中重复的 Jacobi 矩阵对角化；
  - 修复 Wave-1 USPTO 审计捕获的 3 处通用引擎缺陷：① `sandbox_core.rs` 严格区分 `[Li+]/[Na+]/[K+]` 阳离子与零价碱金属单质（消除误判遇水爆炸，`thermo_missing_or_outlier` **`17 → 2`**）；② `solvent_advisor.rs` 独立检测共价有机叠氮 `R-N=[N+]=[N-]` 并禁推 `dcm/ccl4`（同时保持 `species_profiler.rs` `#145` 不将其误判为离子 `N₃⁻`）；③ `ch_acid_lewis.rs` 阻止 π 供体稳定的硼酸/Bpin 与电中性供体（如 4-硝基溴苯 `[O-]`）误生成 `-78.3 kJ/mol` 路易斯加合物；
  - 新增全维度审计工具 [audit-uspto-full.ts](../scripts/audit-uspto-full.ts) 与流式多库采样器 [extract-extra-datasets.py](../scripts/extract-extra-datasets.py)（支持 `USPTO`、`FlowER`、`ORDerly` 及 1.78M 行 `rxn_insight_zenodo` 低内存列式采样）：
    - **Wave-1 USPTO（200 例，同种子 `20270101`）**：`SolventOK` `99.5% → 100.0%`、`thermo_missing_or_outlier` `17 → 2`（`-88.2%`）、`ThermoOK/Matched` `86.5% → 98.3%`、`product_miss` `105 → 97`、`2D_OK 100.0%`、`0` 崩溃，耗时 `492 s → 387.6 s`（[uspto_wave1_audit.md](audits/uspto_wave1_audit.md)）；
    - **Wave-1 FlowER + ORDerly（198 例）**：`Matched 51.0%`（`FlowER_full 85.0%` / `ORDerly_USPTO1976 62.5%`）、`FormulaHit 15.2%`、`ExactSMILES 13.1%`、`SolventOK 100.0%`、`2D_OK 100.0%`、`0` 崩溃（[multi_dataset_wave1_audit.md](audits/multi_dataset_wave1_audit.md)）。

### 0h. `v1.6.3` 五大反应内核全面下沉纯 Rust、零 3,000+ 行 TS 迁移债与前端收敛护栏
- **五大巨石 TS 反应内核全面迁入 `crates/chem-core/src/reaction_pipeline/`（零生产 `.unwrap()`、`0` 编译警告）**：
  - `propertyReactivityEngine.ts`：`5,742 → 639` 行（`-88.9%`），物种画像、弯箭头建议、溶剂推荐/冲突与副产物/BEP 动力学全部迁入 `species_profiler.rs`、`solvent_advisor.rs`、`byproducts.rs`、`kinetics_bep.rs`、`mixture_eval.rs`；
  - `productGraphRewriter.ts`：`3,900 → 361` 行（`-90.8%`），22 类守恒产物图重写器全部迁入 `product_rewriter.rs` / `product_rewriter_ops.rs`；
  - `inorganicGeneralRules.ts`：`3,413 → 164` 行（`-95.3%`），单组分热分解、无机通则与 128 位精确有理数高系数配平（支持 `As₂S₃ + 28 HNO₃` 等大系数）以及有机通则全部迁入 `inorganic_general.rs` / `organic_general_rewriter.rs`；
  - `stage2Verification.ts`：`3,086 → 2,557` 行（`-17.1%`），18 项确定性校验、守恒检查、Ksp/凝聚相修正与置信度校准迁入 `stage2_scorer.rs`（保留异步多引擎编排）；
  - `universalReactionSandbox.ts`：`3,917 → 2,170` 行（`-44.6%`），条件/光照归一化、理想气体压力修正、表面钝化门控、路易斯配位加合、硫代亚磺酸酯碱促歧化、碱金属与活泼氢/芳基卤反应、Haber–Bosch 与经典卡宾/配合物通道全部迁入 `sandbox_core.rs`；
  - 新增紧凑 WASM 同步桥接模块 `src/kernel/reactionPipelineWasm.ts`、`src/kernel/stage2ScorerWasm.ts` 与 `src/kernel/sandboxCoreWasm.ts`，`IPC_CONTRACT` 扩充至 **180 项 WASM 导出**。
- **架构护栏全面收紧与新增 Guard #8**：
  - `TS_KERNEL_LINE_CEILING` 由 `51,000` 大幅收紧至 **`38,000`**，5 大迁移文件棘轮上限同步锁紧（`700 / 500 / 250 / 2,600 / 2,200`）；
  - 新增 **Guard #8（前端 React 体量收敛棘轮）**：递归统计 `src/**/*.tsx`，锁定 `TSX_TOTAL_LINE_CEILING = 55,600`（实测 `55,519` / `59` 文件）；
  - 新增回归套件 [v163_architecture.test.ts](../tests/suites/v163_architecture.test.ts)（**`8/8 PASS`**），修复 `catalyst: null` 反序列化与 `refresh_l1_overlays` 单参调用细节。
- **聚合物红框误判清零与侧栏宽高自适应修复（`v1.6.3` 补丁）**：
  - 将 [nuclearChemEngine.ts](../src/kernel/nuclearChemEngine.ts) `isPureNuclideOrParticleGraph` 及 [InfiniteCanvas.tsx](../src/canvas/InfiniteCanvas.tsx)、[canvasAutoLayout.ts](../src/canvas/canvasAutoLayout.ts)、[canvasViewportHelpers.ts](../src/canvas/canvasViewportHelpers.ts)、[cardNaming.ts](../src/services/cardNaming.ts)、[superatomDisplay.ts](../src/editor2d/superatomDisplay.ts)、[iupacEngine.ts](../src/kernel/iupacEngine.ts) 中 7 处裸 `atomic_num <= 0` 全部统一为 `isSubatomicParticleAtom`（排除聚合物 `*` 锚点），消除聚合物卡片误套核反应红框及误触发核素排版；同步使聚合物卡显示「已优化」并在 [TaskInteractionPanel.tsx](../src/ui/TaskInteractionPanel.tsx) 生成量化脚本时跳过 `atomic_num <= 0` 占位符。
  - 重构 [StoichBar.tsx](../src/canvas/StoichBar.tsx)（`实验` 页签）窄栏自适应：移除窄栏步骤卡 `overflow-x-auto`，改为 `overflow-x-hidden` + 两行紧凑物质卡片（`等当量`/`限量` 锁定 `whitespace-nowrap shrink-0` 防止竖排折字）；取消 `!isNarrow` 隐藏限制，在高度充裕且少步时于滚动容器内自动展开 SOP 工艺要点与绿色化学摘要填充底部空白；同步补齐 [TaskInteractionPanel.tsx](../src/ui/TaskInteractionPanel.tsx) `flex-wrap`、[MolecularInspectorDrawer.tsx](../src/ui/MolecularInspectorDrawer.tsx) `min-h-0` 与 [GeometryDataPanel.tsx](../src/ui/GeometryDataPanel.tsx) 顶栏分段换行。
- **`v1.6.2`（Phase 0 基线）vs `v1.6.3` 量化对比**：

| 指标 | `v1.6.2` 基线 | `v1.6.3` | 变化 |
| --- | ---: | ---: | ---: |
| TS 内核总行数 (`src/kernel/**/*.ts`) | `50,387` | **`37,038`** | **`-13,349 (-26.5%)`** |
| Rust `chem-core` 总行数 | `52,056` | **`67,526`** | **`+15,470 (+29.7%)`** |
| `TS : Rust` 行数比 | `0.97:1` | **`0.55:1`** | **`-0.42`** |
| `> 3,000` 行 TS 迁移债 | `5` | **`0`** | **`清零`** |
| WASM 导出函数数 | `128` | **`180`** | **`+52`** |
| WASM 产物体积 | `4,354.5 KB` | `6,294.1 KB` | `+1,939.6 KB` |
| Rust `chem-core` 单元测试 | `115/115` | **`135/135`** | **`+20`**（`0` 警告 / `0` `.unwrap()`） |
| `bench:pdf` (`121/121`) | `2,812 ms` | **`2,542 ms`** | **`-9.6%`** |
| `bench:v140` (`92/92`) | `2,376 ms` | `2,442 ms` | `+2.8%` |
| `bench:v150` (`129/129`) | `2,752 ms` | **`2,588 ms`** | **`-6.0%`** |
| `audit:random100 --seed 20261231` | `167.8 ms/例` | `173.8 ms/例` | `conserved=41/45` / `safety_blocked=0` / `crashes=0` |

### 0g. `v1.6.2` 内核倒挂正式反转（`0.97:1 < 1.0`）、设置与控制台整洁重构、70 种超原子缩写与随机多反应物 100 例审计
- **纯 Rust 内核反超 TS（`TS=50,387 | Rust=51,924 | ratio=0.97:1`，零 `.unwrap()`）**：
  - 完整下沉并经 WASM 接入纯 Rust 模块：`thermo_group.rs`、`macro_lab.rs`、`inorganic_ops.rs`、`isomer_lab.rs`、`retrosynthesis.rs`、`taxonomy.rs`、`aqueous_thermo.rs`、`nuclear.rs`、`huckel.rs`、`phase_diagram.rs`、`crystal.rs`、`exp_spec.rs`，并瘦身 `dagAndExport.ts` / `substanceTaxonomy.ts` / `aqueousThermoEngine.ts`；
  - 拆分巨石文件：`ThemeModal.tsx`（`2,550 → 654` 行，按 6 大分页拆入 `src/ui/settings/{Appearance,Canvas,Export,Compute,Network,System}Tab.tsx`），提取 `src/editor2d/piSvgHelpers.ts`（`MoleculeSvg.tsx → 5,047` 行）、`src/canvas/canvasViewportHelpers.ts`（`InfiniteCanvas.tsx → 8,050` 行）与 `src/store/helpers/configSerialization.ts`（`useWorkspaceStore.ts → 11,870` 行）；
  - 收紧 `scripts/audit-architecture-guards.mjs`：`TS_KERNEL_LINE_CEILING = 51,000`，新增硬性 `tsTotalLines >= rustTotalLines` 失败门禁，并下调单文件棘轮上限（`ThemeModal.tsx → 700`）；
  - `chemCoreWorkerClient.ts` 接入 `IsomerExplorerModal.tsx`（`nextBatchAsync`）；`delocalizedPi.ts` 与 `physicalStateEngine.ts` 接入 `molHashCache.ts` 有界 LRU；`audit-ipc-contracts.mjs` 扩充至 **128 项 WASM 导出**与 4 个 DTO `camelCase` 校验；`vite.config.ts` 新增 `vendor-onnx` / `chem-core-wasm` / `ui-settings` 分包；新增 [RESEARCH_v1.7.0_ENGINES.md](RESEARCH_v1.7.0_ENGINES.md)。
- **界面规范、超原子缩写与硫/化学计量升级**：
  - 警示/宏观提醒语义色改为柠檬黄 `#FACC15`；画布缩放上限放宽至 **`1000%`（`10.0`）**；统一虚线为纯 **`0.10 L̄`**（移除多余的 `baseStroke * 1.5` 下限），Clar 箭头与孤对电子随粗细倍率等比缩放；
  - **设置页与控制台全面整洁化**：修复滑块拇指与刻度严格中心对齐（`display: block; margin: 0; padding: 0` + 精确中心偏移）；移除「芳香性显示风格」冗余滑块；拆分超时与线程数至独立整行；将 `RuntimeCapabilityCard` 与关闭/自动保存设置移至「系统」，将半衰期阈值、`autoComputeDeltaG` 与去重后的 `autoOptimizeOnCanvasUpdate` / `autoOptimizeMaxAtoms` 移至「计算」；移除控制台底部冗余说明文案；
  - **70 种 IUPAC GR-2.3 超原子缩写**（50 核心分类显示 + 20 进阶可展开/搜索 + 双语 EN 界面），补齐 `OTs*` / `OMs` / `Fmoc` / `TBS` / `Bpin` / `Mes` / `Dipp` / `Ad` 等，严格 GR-2.3.3 左侧镜像反写（`MeO—` / `O₂N—`），底注修正为 `117号鿬(Ts)` / `Tennessine (Ts)` 并移除 `/铟`；
  - 新增 `.gitattributes` 改善 GitHub Linguist 统计口径；新增单质硫 Layer 0 惰性门控（`T < 433 K` 无活化剂保持惰性，高温分流噻吩/裂解）与正整数线性计量求解器（`2 C₂H₂ + S → C₄H₄S`、`3 C₂H₂ → C₆H₆`）。
- **分层随机多反应物（`k = 2..10`）100 例审计与纯 Rust 根因修复**：
  - 新增 `scripts/audit-random-100-table.ts`（`pnpm run audit:random100`，`45 × k=2`、`35 × k=3..5`、`20 × k=6..10`，输出 12 列 Markdown + CSV）；
  - 针对首轮 `seed=20261230` 审计暴露的 5 类通用根因（零硬编码、零安全拦截）完成纯 Rust 修复：排除卤离子盐/卤素单质/未活化烯烃的虚假 FMO 两性离子加成（`ch_catalysis_general.rs`）；`AlCl₃ + NH₃/PhOH` 归位 Lewis 加合物并修正非酰卤文案（`ch_acid_lewis.rs`）；排除双羰基共轭缺电子烯烃的银催化环氧化并动态化底物燃爆提示（`ch_catalysis_general.rs`）；修正 `M + X₂` 价态（`AgBr` 而非 `AgBr₂`）、补齐 `M + HNO₃` 硝酸盐与 `H₂S + O₂` 水副产物、新增 `NaBH₄` 排除尿素/酰胺/羧酸根选择性门控（`ch_redox_inorganic.rs`）；过滤强吸能死端 `nucleophilic_addition`（`ΔG > 25 && ΔG‡ > 85`）并按 `ΔG`/`ΔG‡` 校准置信度（`engine.rs`）；
  - 新增回归套件 [v162_random_audit_regressions.test.ts](../tests/suites/v162_random_audit_regressions.test.ts)（**`7/7 PASS`**）。`seed=20261230`：`Before`（`rust_cand=56`，含 12+ 虚假/吸能命中）→ `After`（`rust_cand=43`，`conserved=35/43`，`0` 崩溃、`0` 安全拦截）；盲测 `seed=20261231`：`rust_cand=45`，**`conserved=41/45 (91.1%)`**，**`0` 崩溃 / `0` 安全拦截**，平均延迟 `218.7 ms`。

### 0f. `v1.6.1` 全架构重构、`bench:v150` 满分闭环与双许可法务加固
- **纯 Rust 反应基准满分突破（`bench:v150`: `95.3% → 100.0% (129/129)`，`pKaMAE`: `0.26 → 0.19`，`FPR = 0`）**：
  - `crates/chem-core/src/kinetics_ode.rs`：`ConditionMapRequest` 新增 `#[serde(alias = "durationsS")]`，修复 5×5 选择性矩阵断言；
  - `src/kernel/pkaMicrospeciesEngine.ts`：卤素 α-诱导效应改按电负性加权 Taft `σ*`（`F > Cl > Br > I`），TFA `pKa` 与实测对齐；
  - `crates/chem-core/src/graph_rxn/ch_acid_lewis.rs`：放行 DCM/非极性非质子介质中的强酸-中性胺离子对成盐（`pKa_BH+ - pKa_HA >= 10`）；
  - `crates/chem-core/src/graph_rxn/ch_organic_polar.rs`：新增通用 Fischer 酯化通道（`T >= 330 K` 或酸催化）并修正极性非质子溶剂中 Finkelstein 卤交换 `NaCl/NaBr` 晶格沉淀驱动力。
- **TS→Rust 下沉、应用服务分层与 Worker/Sidecar 底座**：
  - 新增纯 Rust [isomers.rs](../crates/chem-core/src/isomers.rs)（零 `.unwrap()`，支持 `50/100/200` 分批与芳环优先枚举）并经 WASM 暴露；瘦身 `src/kernel/constitutionalIsomers.ts`（`1,024 → 170` 行）并接入 WL 哈希拓扑去重；
  - 将 4 个应用/AI/ELN 编排模块（`aiCanvasTools.ts`、`aiReadOnlyTools.ts`、`canvasToolBridge.ts`、`elnExport.ts`）迁出 `src/kernel/` 至 `src/services/`，`TS_KERNEL_LINE_CEILING` 由 `66,500` 收紧至 `62,200`（较 `v1.5.x` 的 `72,550` 累计净减 **10,000+ 行**）；
  - 新增 `src/kernel/molHashCache.ts`（1-hop WL 哈希 + 有界 LRU）、`src/workers/chemCore.worker.ts` + `src/services/chemCoreWorkerClient.ts`（后台 WASM Worker）、`src-tauri/src/sidecar_core.rs`（统一进程隐窗、超时熔断、RAII 临时目录与磁盘缓存），以及 `scripts/audit-ipc-contracts.mjs`（67 WASM 导出 + 86/145 Tauri 命令契约核验）。
- **前端巨石拆解、模块化测试套件、Web 构建与护栏升级**：
  - 拆分纯 2D 几何布局模块 `src/editor2d/layout/{polymerBrackets,piNotationLayout}.ts`（零 DOM 依赖）、`src/canvas/CanvasManualModal.tsx`（`InfiniteCanvas.tsx` `8,738 → 8,287` 行）与 `src/ui/settings/SettingsWidgets.tsx`（`ThemeModal.tsx` `2,683 → 2,501` 行）；
  - 升级 `scripts/run-tests.mjs` 支持 `--suite <name>`，新增 `tests/suites/geometry2d.test.ts` 与 `tests/suites/v161_architecture.test.ts`；在 `package.json` 补齐 `bench:pdf` 脚本；
  - 修正 `vite.config.ts` `manualChunks` 过时 `/src/kernel/` 路径至 `/src/data/`，`scripts/build-wasm.mjs` 接入可选 `wasm-opt -Oz` 压缩；
  - `scripts/audit-architecture-guards.mjs` 新增 **Guard #6（单文件膨胀上限，新文件 `<= 1,500` 行）** 与 **Guard #7（文档禁词自动扫描）**。
- **双许可与开源治理文档加固（`CLA.md` / `CONTRIBUTING.md`）**：
  - [CLA.md](../CLA.md) 补全专利接收方再许可与反制终止、继受方/受让方与公司过户条款、“AS IS” 免责与无采用/报酬义务、唯一标准 Bot 确认串、企业私密备案通道与英文优先解释条款，并将起草免责说明迁至 [LICENSE_COMPLIANCE_AUDIT.md](LICENSE_COMPLIANCE_AUDIT.md)；
  - [CONTRIBUTING.md](../CONTRIBUTING.md) 更新为 `Node.js 20.19+ / 22.12+`（Vite 8），纳入 `pnpm run audit:licenses`，补齐外部 PR 禁改版本号提示、统一 CLA+DCO 拦截文案与 AI 辅助贡献规范，并修正 `src/data/mechanismVisualAtlas.ts` 路径。

### 0e. `v1.6.0` 双许可合规前置、Layer 0 形态预处理/范式分流与桌面/移动端效率升级
- **开源 + 商业双许可合规三件套**：
  - 新增双语贡献者许可协议 [CLA.md](../CLA.md)（个人保留版权、明确授予 AGPL-3.0 及闭源 OEM/商业再许可权），并将 [CONTRIBUTING.md](../CONTRIBUTING.md) 更新为 `CLA + DCO` 双轨确认与 `1.x` 版本规范；
  - 在 [README.md](../README.md) 中英文授权区补充商业 / OEM / 企业合规授权说明与联系入口；
  - 新增自动化协议审计脚本 `scripts/audit-licenses.mjs`（`pnpm run audit:licenses`：`npm 90` 包 `0` 强传染、`Cargo 562` 外部 Crate 中已缓存 `422` 项 `0` 强传染）、数据/32 模型解耦清单 [LICENSE_COMPLIANCE_AUDIT.md](LICENSE_COMPLIANCE_AUDIT.md) 并同步刷新 [THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md)。
- **纯 Rust Layer 0 形态预处理与 Layer 1 物理范式分流（`crates/chem-core/src/speciation.rs`）**：新增 `WaterStabilityWindow`（Nernst 析氢/析氧电位随 `(pH, T)` 计算）、`AqueousEquilibriumHint`（`hydrolysis_window` / 联动 `reference_db::all_ksp_entries` 的 `ksp_precipitation` / 典型 `complexation_log_beta`）与 `paradigm` 6 类物理范式自动路由，零生产 `.unwrap()`，且不增加 TS `src/kernel/*.ts` 行数。
- **桌面端与移动端 UI 效率升级**：设置中心顶部新增跨 6 分类实时搜索框（`ThemeModal.tsx`）；画布新增贴合 90% 中性 + 品牌蓝/警示红色阶规范的选中上下文悬浮微工具条（`InfiniteCanvas.tsx`）；新增 `@media (pointer: coarse)` 触控热区自适应（`>= 40×40 px`）及 5 态多功能按钮触屏微标签。
- **9 项视觉、命名、3D 与设置标准化修复**：自由基改用橙色活性边框并取消方括号，剥离 `(自由基)` 与 `配阴离子/反应物/产物` 等角色前缀（消除 `[ 配阴离子 [BrAlCl₃]⁻ ]` 双层括号）；过渡态默认色由青色统一为中间体橙色（`#EA580C` / `#FB923C`）；修复亚铁氰化钾前缀化学计量数字误下标（`K₄[Fe(CN)₆]` / `K₄[Fe(CN)₆]·3H₂O`）；强化单环与稠环正多边形重建（`2.5°` / `3.0°` 角偏差触发、全弦弹簧与 `hasHealthy2DCoords` 升级）修复 BINAP 等畸变环；`cardNaming.ts` 识别中文系统名确保俗名居主标题（`联萘双膦`）、系统名居副标题；`getAllSubstances()` 按 SMILES/英文名合并去重单质（如 `溴`/`液溴`）；`Mol3DViewer` 与 `delocalizedPi3D.ts` 新增 `active3DTargetKey`、陈旧 SDF 原子数守卫与双瓣无交叉配对修复薁 3D 异常；设置弹窗全部小节标题图标与按钮色阶统一为 `cb-text-accent` + `cb-block-active`。
- **通用大环芳香性、3D 大环 E/Z 平面化、2D/3D 正圆弧直连大环 π 圈与装饰小方块清理**：TS `bimolecularCoupling.ts` 与 Rust `rings.rs` 均新增 O(V+E) 2-core 非小环最短大环发现（11–26 元，完整覆盖 `[14]/[18]/[22]` 轮烯、卟吩/TAPP、二氢卟酚、咕啉与酞菁）；`delocalizedPi.ts` 赋予大环芳香体系更高 Clar 权重（`120`）并对称定域外侧 `C_β=C_β` 双键（`[18]轮烯` 环心标 `Π₁₈¹⁸`、卟吩标 `Π₁₆¹⁸`、TAPP 标 `Π₁₆¹⁸ + 4Π₆⁶`）；2D（`MoleculeSvg.tsx`）与 3D（`delocalizedPi3D.ts`）移除违规 `n>=12` 二次 Bézier 曲线分支，统一按 `AGENTS.md` §3.2「凹顶点拆凸瓣 → $\theta = 360^\circ \times k/N$ 内切正圆弧 → 相邻弧端单条直线段连接」规范绘制大环 π 圈，并修复 `MoleculeSvg.tsx` 渲染处（`bondCip`）漏判 `aromaticBondIds` 导致的芳香大环 `(E)/(Z)` 胶囊泄漏；`ocl.worker.ts` 与 Rust `conformer_3d.rs` 补齐大环双键 2D→3D E/Z 立体锁定与芳香大环平面化松弛（保持 `[18]轮烯` 精确 `3Z+6E` 与平面度）；清除 4 处因全局 `border-radius: 0` 压扁为小方块的装饰性圆点。
- **`kΠₘⁿ` 系数与 `Π` 紧致右对齐排版修复**：`src/editor2d/geometry.ts` 已全部切换为实测自内置字体 `public/fonts/SarasaUiSC-Regular.woff2`（`UPEM=1000`, `sCapHeight=727`）的 `SARASA_CHAR_WIDTH_RATIO` / `measureSarasaTextWidth`（移除过时 Arial/Helvetica 近似表，数字 `0.648`、空格 `0.269`、`Π=0.743`）；`src/editor2d/MoleculeSvg.tsx` 将 `countGap` 标准化为 `0.1F + 0.5sw`，系数 `countStr` 改为 `textAnchor="end"` 锚定于 `piX - m.countGap`，确保单位数与多位数系数（如 `4Π₆⁶`、`10Π₆⁶`）均紧致均匀。
- **Stage 1+2 熔沸点重构与不确定度融合 + TAPP 吡咯 HBA 与 `Π₁₆¹⁸` 裁切 + 命名/工具栏/配色/银镜闭环（`v1.6.0` 覆盖）**：
  - `crates/chem-core/src/physchem.rs`：引入 Nannoolal `n^0.6583` 沸点饱和、表面积饱和 Yalkowsky UPPER、氢键封顶、悬挂环-环桥键扭转熵、Marrero–Gani `> 680 K` 对数阻尼及多芳胺/二酸/大 PAH 熔前热分解门控（`mp_decomposes_before_melt`），并放宽 `within_gnn_ad`（排除桥环笼状分子）；
  - 新增 `scripts/train-physchem-residual-onnx.py`，导出 9 输出 `Physchem-GNN-v3`（含 `bpSigma`/`mpSigma`，留出集 `BpMAE=14.5 °C / MpMAE=21.8 °C`）至 `D:\Carbene\sidecar\models\Physchem-GNN\physchem_gnn.onnx`；双端（`sidecar_onnx_suite.rs` / `webOnnxSuite.ts` / `physicalStateEngine.ts`）接入逆方差融合与水溶液 `(aq)` 识别；
  - `crates/chem-core/src/graph.rs` 与 `src/kernel/localKernel.ts` 同步排除吡咯型共轭 `NH` 与酰胺/磺酰胺 `N` 的 `HBA` 误标；`MoleculeSvg.tsx` 为非凸大环 `lobeArcs` 增加环杂原子标签与孤对电子裁切避让（保持零 Bézier 曲线）；
  - `cardNaming.ts` 保持常用名 `高锰酸钾` 居主标题、`灰锰氧` 居副标题；`substanceEncyclopedia.ts` 新增 `四(4-氨基苯基)卟啉 (TAPP)` 与 `[18]轮烯`，并修复 `银氨溶液` 水相 `(aq)` 与 `QuickAddSubstanceModal` 透传 `speciesMeta` 补齐副标题；移除画布重复悬浮工具条并将「宏观实验」合并入顶置 `cb-selection-bar`；`ThemeModal` 合并中间体/过渡态色块，`semWarning` 改为柠檬黄（`#CA8A04` / `#FDE047`）、`semKinetics` 改为青色（`#0891B2` / `#22D3EE`）；
  - `crates/chem-core/src/speciation.rs` 新增拓扑级 `open_cyclic_hemiacetal`（经 WASM 暴露），`mixtureEngine.ts` 支持环状 D-葡萄糖等还原糖开环并严格按 2e 银镜反应配平（`[1,2] -> [1,2,3,1]`，自动推断水相介质，拒绝甲基糖苷），`stage2Verification.ts` 将 GraphEdit 质子转移候选路由至 `pKa-Eq`（消除气相 `Benson-GA-Est` `+405.7 kJ/mol` 误否决）；
  - 落实高危反应「只警告、严禁拦截推演」铁律（写入 `AGENTS.md`）：`mixtureEngine.ts` 移除食人鱼洗液 + 有机物与王水自发分解的 `stage1Blocked` 拦截，改为输出严格守恒的氧化矿化/分解产物（`CO₂↑ + H₂O + H₂SO₄` / `NOCl↑ + Cl₂↑ + H₂O`）并附加高危 `safetyWarning`；`propertyReactivityEngine.ts::recommendOptimalSolvent` 禁止对强氧化性无机酸/过氧化物混液推荐 DCM 或任何有机溶剂（固定为 `neat` 自身酸/水相）。
- **设置中心色彩与内容重构 + 聚合物 SRU 全链路（`crates/chem-core/src/polymer.rs`）+ 首批 TS→Rust 瘦身（`v1.6.0` 覆盖）**：
  - **设置中心（`ThemeModal.tsx`）**：严格执行「红左蓝右、零黑色按钮」分层（仅顶部标题齿轮图标与左侧 6 大分类激活页签使用主题强调红 `cb-major-active`，右侧全部按钮、分段开关与小节图标统一使用蓝色 `cb-block-active` / `cb-text-accent`）；移除未启用的「画布最小保护宽度（360/420/520px）」并改为响应式下限；补齐点阵背景开关、新增卡片自动优化开关、聚合物聚合度符号（`n/m/x`）与 3D 寡聚链长（`3/6/9`）、新反应默认温度与溶剂（全部持久化、导出导入、重置与跨栏搜索）；
  - **聚合物端到端（`polymer.rs` + WASM + 2D/3D/UI/反应）**：修复 SMILES `*`/`[*]` 与 V2000 `*`/`A`/`R#` 锚点解析导出（不再误映为碳 `C`，亦不触发亚原子粒子逻辑）；内置 9 种聚合物真实 SRU（修正聚乙烯 `*CC*` 等 6 种，新增 `PET`、`尼龙-6,6`、`PVA`）；2D 实现 IUPAC GR-7 交叉键方括号（`—[—CH₂—CH₂—]ₙ—`）并保持聚苯乙烯 `Π₆⁶` 芳香环；卡片底栏显示 `(C₂H₄)ₙ`、`MW / 单元` 与 `(s) 高聚物`；3D 自动展开为 `3/6/9` 聚体寡聚链；接入纯 Rust 6 通道通用聚合物反应评估（氧化矿化、聚酯/聚酰胺水解、PVC 脱 HCl、侧链取代/酯化、聚烯烃/PTFE 惰性、烯烃加聚）；
  - **首批架构瘦身**：将 8 个纯静态数据表（`substanceEncyclopedia.ts`、`reactionKnowledgeBase.ts`、`periodicTableData.ts`、`speciesRegistry.ts`、`catalystRegistry.ts`、`reactionNameRegistry.ts`、`mechanismVisualAtlas.ts`、`templateLibrary.ts`，6,706 行）迁出 `src/kernel/` 至 `src/data/`，棘轮上限由 `72,550` 收紧至 `66,500`（`TS=66,241 | Rust=38,423 | ratio=1.72:1`）。

### 0d. `v1.5.2` Phase A 架构瘦身、单一事实源 GEM 统一、BINAP 正多边形修复、刷新提速与 Web CI 全自动 WASM 同步
- **BINAP 与孤立单环正多边形重建（`src/editor2d/geometry.ts`）**：新增 `regularizeMonocyclicRings2D()`（针对与其他 3–8 元环零共享顶点的畸变单环执行等边正多边形重建，单外环桥键 `-Ph` 自动沿外键对称对齐并刚性随动悬挂子图），同步将 `symmetrizePlanarFusedRings2D` 触发阈值自 `1.25` 收紧至 `1.08` 并优化管线顺序；BINAP 全部 8 个六元环由 OCL 原始 **`1.576×`** 畸变统一修复至 **`1.000–1.002×`** 且 **`0` 交叉**。
- **刷新去重排、健康 2D 快路径与 `useWorkspaceStore.ts` Slice 拆分（`src/store/slices/`）**：
  - 拆分出 `canvasRefresh.ts`、`tabPersistence.ts`、`teachingDocs.ts`、`settingsAndThemeSlice.ts`、`sidecarModelsSlice.ts` 5 个独立模块，`useWorkspaceStore.ts` 净减 **1,352 行**。
  - `refreshAllCanvasCards` 彻底移除越权调用 `applyAutoLayoutToNodes`（严格保留当前排版），对健康 2D 坐标跳过 OCL Worker 往返，合并单次命名解析，并在拓扑未变时保留既有 `sdf_3d` 与优化缓存。
- **无机 GEM 彻底统一为单一事实源（`crates/chem-core/src/gem/`）**：将原 `src-tauri/src/inorganic_gem.rs`（3,476 行）全部纯计算逻辑（NASA9 GEM、水相离子平衡/氧化还原/Ksp、卤素-叠氮氧化还原、温压扫描）迁入 `crates/chem-core/src/gem/equilibrium.rs`（`InorganicDataProvider` + `BuiltinInorganicProvider`），`src-tauri/src/inorganic_gem.rs` 收敛为 **`143` 行薄 SQLite 适配器**；WASM 同步导出 `solve_inorganic_equilibrium_v2_json` 与 `sweep_inorganic_equilibrium_v2_json`。
- **`graph_rxn.rs` 插件式模块化（`crates/chem-core/src/graph_rxn/`）**：将 4,916 行巨石文件拆分为 `mod.rs`、`helpers.rs`、`ch_acid_lewis.rs`、`ch_organic_polar.rs`、`ch_redox_inorganic.rs`、`ch_catalysis_general.rs`、`tests.rs` 7 个职责清晰子模块。
- **架构护栏升级与 Web CI 全自动同步**：
  - `scripts/audit-architecture-guards.mjs` 升级为递归扫描 `crates/chem-core/src/**/*.rs`（同步清零 `bin/carbene_cli.rs` 1 处历史 `.unwrap()`），并新增 **Guard #5** 强制限制 `inorganic_gem.rs` 生产代码 `<= 400` 行且委托 `chem_core::gem`。
  - `.github/workflows/pages.yml` 自动安装 `wasm32-unknown-unknown` 与匹配 `Cargo.lock` 的 `wasm-bindgen-cli`，执行 `pnpm build:wasm` 并通过 `bench:pdf` / `bench:v140` 门禁后再构建部署 Cloudflare Pages。
- **UI 色彩规范复核**：确认顶栏与画布底栏严格遵循 **90% 中性单色 + 品牌蓝（主推进 CTA）+ 警示红（破坏性删除）**。
- **芳香性显示 6 档滑块、`[7]Acene` 局域双键、同位素 `M  ISO` 与 CI/Android 构建修复（`v1.5.2` 补丁）**：
  - 修复 GitHub Actions `CI`/`Release`/`Release (macOS)` 中 `crates/chem-core/src/graph_rxn/tests.rs` 缺失 `refresh_l1_overlays` 导入，以及 Android `aarch64-linux-android` 中 `src-tauri/Cargo.toml` 桌面 `tray-icon` 特性与 `src-tauri/src/lib.rs` `on_window_event` 需加 `#[cfg(desktop)]` 门控的问题。
  - 顶栏设置中心新增 6 档**芳香性显示风格滑块**（`原创 / Kekulé / Robinson / Thiele / Clar / Clar+`，`src/editor2d/aromaticityStyle.ts`，持久化并与 `showDelocalizedPi` 自动联动），严格区分 **`原创`**（Carbene 完整体系含非环弧与 `kΠₘⁿ`）与 **`Clar+`**（学界广义 Clar，仅环系不含非环弧与 `Πₘⁿ`）。
  - 修复 `[7]Acene` 等线性开壳并苯缺失 8 根剩余局域双键的问题（对未覆盖原子执行 `findPerfectMatching`）；修复 V2000 `M  ISO` 同位素往返丢失导致 `³⁵Cl⁻` 缺失质量数 `35`（`crates/chem-core/src/formats.rs` + `dagAndExport.ts` + `ocl.worker.ts`）；修复说明书右上角白卡底部说明文本裁切（`InfiniteCanvas.tsx`）与 `Π₇⁶` 直连线段触碰 `¼+` 蓝圈边缘（`geometry.ts::clipSvgPathByCircles` + `MoleculeSvg.tsx`）。
  - 吸收四层反应引擎解耦（Layer 0 Speciation → 物理范式分流 → Proposal-Ranker → 声明式数据）、三条硬边界 KPI 与 `AGPL-3.0 + Commercial` 双许可合规清单写入 `docs/ROADMAP_v1.6.0.md`。
- **下一阶段路线**：详见 `docs/ROADMAP_v1.6.0.md`（Phase B 外部引擎与桌面/移动端 UI 升级 + 四层反应引擎 + Phase C 边界指标 + 双许可合规清单）。
- **验证指标**：`TS:Rust` 历史首次跌破 `2:1` 达 **`1.99:1`**（`TS=72,528 / Rust=36,527`），回归测试 **`216/216 PASS`**（新增 `#214–#216`），`chem-core` **`105/105 PASS`**，桌面 `inorganic_gem` **`6/6 PASS`**，`bench:pdf` **`100.0% (121/121)`**，`bench:v140` **`100.0% (92/92)`**，`bench:v150` **`95.3% (123/129)`（`FPR=0`）**。

### 0c. `v1.5.1` 高中课内 PDF 满分闭环、银催化乙烯环氧化、超大分子子图引擎与桌面端系统集成
- **高中课内反应 PDF 满分 `100.0% (121/121)`（0 失败）**：
  - `KMnO4 / KClO3 + HCl`：纯 Rust `gem.rs` 与桌面端 `inorganic_gem.rs` 排除虚假 `O3` 竞争，并修正 `graph_rxn.rs` `N7` 完整输出 `MnCl2` / `CrCl3` + 旁观盐 `KCl/NaCl` + `Cl2` + `H2O`。
  - `C2H4 + H2O -> C2H6O`：`graph_rxn.rs` `Channel F` 新增通用烯烃水合加成算子（`alkene_hydration`，高温或 Brønsted 酸催化驱动）。
  - `AcOH + CaCO3 -> Ca(OAc)2 + CO2 + H2O`：`graph_rxn.rs` `M2` 扩展至弱羧酸（`pKa <= 5.5`）与碳酸盐放气反应，同时保持 `H2S/HCN` 仅限强酸放气护栏。
- **银催化乙烯环氧化（`2 C2H4 + O2 ->[Ag] 2 C2H4O`）**：`speciation.rs` L0b 新增零价银氧化催化剂识别（`silver_epoxidation`），`graph_rxn.rs` `P2b` 新增通用 2:1 严格守恒催化环氧化算子（附烯丙位 C–H 选择性提醒）。
- **MW 1000+ 超大分子局部活性区子图抽取引擎（`crates/chem-core/src/macromol.rs`）**：对 `atoms.len() > 48` 的肽链、大环、聚合物端基与多官能团大分子执行 $O(N)$ 活性位扫描去重、半径 2/3 BFS 子图抽取（`<= 26` 重原子）与边界 H 链接封帽（兼容 `collapse_explicit_hydrogens` 隐式氢折叠与高键级封帽）、位阻埋藏修正 `ΔG‡`（`0..+18 kJ/mol`）及精确回接守恒校验，零生产 `.unwrap()`；已在 `engine.rs` 统一调度并经 WASM 与 Rust 单测双端验证。
- **桌面端系统能力升级（`src-tauri/src/desktop_sys.rs` / `sidecar_onnx_suite.rs` / `src/services/desktopSystem.ts` / `ThemeModal.tsx`）**：
  - **版本与同版本覆盖推送双检更新器**：`build.rs` 注入 `CARBENE_BUILD_SHA` 与 `CARBENE_BUILD_EPOCH`，远端比对 GitHub tag SHA 及资产 `updated_at`，精准识别 `newer_version` / 同版本覆盖 `newer_build` / `up_to_date`；下载过程通过 `carbene://update-progress` 实时回传进度条。
  - **开机自动启动**：跨平台支持 Windows 注册表 `HKCU\...\Run`、macOS LaunchAgent 与 Linux `.desktop`。
  - **最小化到系统托盘**：启用 Tauri `tray-icon` 特性，支持关闭窗口隐藏至托盘、托盘菜单「显示 Carbene / 检查更新 / 退出 Carbene」及设置持久化。
- **质量与护栏指标**：`tsc --noEmit` 0 错误、`cargo test -p chem-core` **`102/102 PASS`**、回归测试 **`213/213 PASS`**（新增 `#211–#213`）、`bench:pdf` **`100.0% (121/121)`**、`bench:v140` **`100.0% (92/92)`**、`bench:v150` **`95.3% (123/129)`**（`FPR=0`、`ECE=0.0198`）、Rust `chem-core` **32,892 行**（**`0` `.unwrap()`**）、TS 内核 **72,528 行**（上限 `72,550`，`TS:Rust = 2.21:1`）。

### 0b. `v1.5.0` 纯 Rust 参考库、SCC-EHT/d轨道/Wiberg、ADCR 工具箱、Klopman–Salem v3 与冻结 OOD 基准
- **高精度参考库（`crates/chem-core/src/reference_db.rs`）**：83 条标准电极电势（含酸/中/碱介质与 Nernst `pH/T`）、57 类 UN GHS 危险性档案与不相容对评估（透传 `ghsCodes` / NFPA 至 `engine.rs`）、48 条 `Ksp` 与 40 个 IUPAC `pKa` 锚点，双端暴露 WASM / Tauri IPC。
- **SCC-EHT + 3d/4d/5d 过渡金属 d 轨道 + Wiberg 键级（`orbitals.rs`）**：12×12 Gauss–Legendre 长球坐标重叠积分 + $R^\top Q R$ 变换、阻尼自洽电荷迭代、Löwdin Wiberg 键级（`[1.03, 1.44, 2.02, 2.87]`）、凝聚 Fukui $f^-/f^+$、自由基自旋密度（`[CH₃]`=`0.98`）与 SET $E^\circ_{\text{ox}}/E^\circ_{\text{red}}$ 估算，接入 `MoEnergyLadderPanel`。
- **ADCR 反应自动设计工具箱（`adcr.rs` + `src/ui/AdcrModal.tsx`）**：SCC-EHT Fukui 增强活性位排序、双端暴露（`chem_run_adcr_explore` / `runAdcrExploreWasm`）、工具箱第 13 项入口、SVG 反应网络与 8 点 CD 势能剖面及一键写入画布。
- **Klopman–Salem v3、L3 级联与 TS → Rust 下沉**：`engine.rs` 增加 `KlopmanSalemBreakdown` 与策略剪枝 2 步级联（`enableCascade`）；新增 `mixture.rs` 接管 `mixtureEngine.ts` 预处理，`reagentSafety.ts` 委托 `evaluateGhsHazardsWasmSync`；Rust 增至 **30,527 行**（`0` `.unwrap()`）、TS 降至 **72,530 行**（棘轮收紧至 `72,550`，`TS:Rust = 2.38:1`）。
- **Zero-Masking 2D 几何管线、超原子语义解耦与回归加固（`v1.5.0` 覆盖）**：全面移除 `MoleculeSvg.tsx` 中所有 `var(--cb-mol-bg)` 白框与 `<defs><mask>`（`0` 命中），改用精确非对称 AABB 射线裁剪（`geometry.ts` `rayAabbExit` / `clipParallelBondLine` / 宽端基锚定对齐）与垂直下层键的纯几何区间断开（`splitSegmentByOverSegments` / `splitCircleByOverSegments` / `splitSvgPathByOverSegments`）；新增 `AtomNode.superatom_canonical` 解耦 2D 左右朝向翻转（`NC—Ph` 下分子式严格为 `PhCN`）；修复窄列 Inspector 标题换行（`ReactionDetailFrame.tsx` / `MolecularInspectorDrawer.tsx`）；精简 `release-macos.yml` 重复全量单测；新增回归 `#208`–`#210`（`210/210 PASS`）。
- **冻结 OOD 基准 `bench:v150`**：129 例 `dev` / `frozen-ood` 分区基准实测 **`95.3% (123/129)`**（`dev=96.9%`、`frozen-ood=93.8%`、`FPR=0`、5-bin **`ECE=0.0198`**、`BpMAE=17.5°C`、`pKaMAE=0.26`）；`bench:v140` 保持 **`100.0% (92/92)`**。

### 0a. `v1.4.2` 零模糊缩放、方案 A 顶栏、五类独立收藏库、混合物引擎与 `bench:v140` 满分闭环
- **零模糊矢量缩放与方案 A 顶栏**：移除 `InfiniteCanvas.tsx` 世界容器 `willChange: 'transform'` 并将卡片容器改为 `contain: 'layout style'`；顶栏 `<Star />` 恢复中性 `currentColor`。
- **五类独立收藏库**：新增 `src/store/favoritesVault.ts` 与 `src/ui/FavoritesPopover.tsx`（物质/反应/条件/图谱/草稿五类快照，置顶/分组/备注/搜索/导出/导入），桌面端原子备份 `data/favorites.json`（仅设置中手动清空），`ThemeModal` 新增独立 `导出收藏夹 / 导入收藏夹 / 清空全部收藏`。
- **多组分混合物反应引擎（`src/kernel/mixtureEngine.ts`）**：四角色拆分 + 9 类协同反应（王水/铝热剂/食人鱼/碱石灰/斐林与银氨/钯碳/干燥空气/溴水），并修复高温 `H₂ + O₂` 误报常温动力学阻滞。
- **`physchem.rs` 单环芳烃熔点修正**：修正苯与苯胺 25 °C 相态为液态 `(l)`，`bench:v140` 达 **`100.0% (92/92)`**；TS 回归 **`192 / 192 PASS`**。

### 0. `v1.4.1` 教材级 MO/FMO 能级图、纯 Rust Klopman–Salem 引擎、BINAP 2D 位阻展开与多卡片性能优化
- **教材级 MO / FMO 图形化与纯 Rust 前线轨道评分器**：`MoEnergyLadderPanel.tsx` 升级为单分子 SVG 轨道能级图（简并能级横排、自旋箭头、HOMO–LUMO 间隔标尺与列表切换）；新增 `ReactionFmoDiagram.tsx` 三栏式双分子 Klopman–Salem FMO 交互图并接入反应详情；`crates/chem-core/src/engine.rs` 集成 `FmoKlopmanSalemScorer` (`"fmo-klopman-salem-l4b"`) 与 `EngineReactionReport.fmo_analysis`；`graph_rxn.rs` 为 Diels–Alder 增加 FMO 能隙调制并新增通用兜底 `Channel S`（`fmo_polar_bond_formation`，含强轨道控制与非羧酸/非强酸物理门控），同时退役 `universalReactionSandbox.ts` 硬编码分支 `6/7/8`。
- **通用反应精度与安全护栏**：`delocalized_pi.rs` 排除外环双键杂原子（修复顺丁烯二酸酐芳香性误判）；补齐 `Azulene + C₃H₃⁺`（FMO 导向 `SEAr`，禁止误触 Diels–Alder）、醇解脱 `HX`、`NaN₃ + POCl₃` 室温 `S_N2@P` 预警、`n-BuLi+DCM` / `AsF₅+甲苯` 致命溶剂冲突、`Benson-GA` 裸离子防护及惰性烷烃载体剥离。
- **通用 2D 位阻重叠展开器（`resolveStericOverlaps2D`）**：在 `src/editor2d/geometry.ts` 实现保手性/顺反刚性桥边展开（规范 `BINAP`: `0.334, x=4` → **`0.767, x=0`**；`XPhos`: `0.297, x=3` → **`0.746, x=0`**）。
- **多卡片桌面端 / 移动端画布性能优化**：`analyzeDelocalizedPiSystems`、`resolvePhysicalState`、`computeMoleculeVisualBounds` 与 `computeGraphViewBox` 接入 `WeakMap` 缓存；`MoleculeSvg` 启用 `React.memo`、EHT `useMemo` 与按需 Store 订阅；`InfiniteCanvas` 启用 `contain: layout style paint`、`willChange: transform`、缓冲视口裁剪（桌面 `1.5×` / 移动端 `1.0×`）与预建催化剂集合。
- **指标提升**：Rust `chem-core` 达 **28,147 行**（`0` `.unwrap()`，**`80 / 80`** 单测全绿），`TS:Rust = 2.56:1`（棘轮收紧至 `72,100`），TS 回归 **`191 / 191 PASS`**，`bench:v140` 达 **`97.8% (90/92)`**（有机 `20/20` FPR=0%、无机 `12/12`、Grand Clar `12/12`、pKa `12/12`、量子/FMO/ODE `12/12`）。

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
- **Held-out 黄金反应基准测试（`scripts/benchmark-heldout.ts`）与回归 `#182`**：覆盖有机、无机、多组分/配位、高危非拦截、微动力学与阴性对照 6 大象限。

### 5. `v1.3.0` P0–P3 核心架构闭环、纯 Rust 通用引擎跃升与 2D/相态第一性原理精修
- **纯 Rust `chem-core` 六边形多保真度引擎全面升级（`speciation.rs` / `engine.rs` / `graph_rxn.rs` / `reactivity.rs`）**：
  - **L0a / L0b 显式拆分**：L0a 求解介质介电常数 $\varepsilon_r$、水活度 $a_w$、解离态与 `pH`；L0b 独立识别零价过渡金属加氢催化剂、路易斯酸催化剂（`FeX3/AlX3`）、`Pd(II)+PR3 -> Pd(0)L2` 预活化与多组分质子酸助剂，彻底消除 `speciation` 死代码。
  - **L4a/L4b 物理与神经融合**：`PhysicsBepScorer` 接入溶液标准态熵修正（`1 atm -> 1 M`）与基于 $\varepsilon_r$ 的 Born 隐式溶剂化修正；`src-tauri` 中 `OnnxBarrierScorer` 升级为 **适用域（AD）门控 + 逆方差校准融合**（替代固定 `55/45`）；前端 `barrierEnrichment.ts` 同步增加金属元素与无断键配位反应类 AD 门控。
  - **L5 不确定度传播、可逆性判据与 P3 Sans-I/O `ReactionSession`**：按逆反应能垒 $k_{\text{rev}} \cdot t_{\text{obs}}$ 判定动力学/热力学控制；输出 `half_life_seconds`、`sigma_kj_mol`、`[selectivity_low_pct, selectivity_high_pct]` 与 `2σ` `low_confidence_abstain` 低置信拒答标记并正式接入主界面反应面板；落地纯同步 `ReactionSession` 渐进精修状态机与 `EvidencePatch` 逆方差更新。
  - **纯 Rust 通用算子大幅扩充 & 零分子式硬编码**：清零 `graph_rxn.rs` 中所有分子式字符串比对与 Channel J 写死标题，改用纯图拓扑谓词；新增游离碱金属旁观离子放行、FLP 大位阻惩罚（清零阴性 FP）、非配位溶剂氢化铝二聚体解离代价、强氢负离子对弱杂原子单键（`P–S`/`P–P`/`S–S`，如 $\text{P}_4\text{S}_3 + \text{DIBAL-H}$）还原开笼通道、芳香酚/苯胺精准 `pKa` 识别，以及催化加氢、SEAr、水相沉淀/产气、$E^\circ$ 驱动金属/卤素氧化还原、Fischer 酯化、Prilezhaev 环氧化、卤化物水解、酸酐酰基取代与单组分热分解等通用通道。
- **TS → Rust 单一事实源迁移与异构体缓存防碰撞**：
  - `localKernel.ts` 的 `analyzeGraphLocal` 同步委托纯 Rust `analyze_graph_json`（过滤非共价虚线键保价态隔离），彻底收敛 L1 感知/孤对/HBD/HBA/诊断双写漂移。
  - `chemRuntime.ts` 升级 1-hop Weisfeiler–Lehman 邻域拓扑指纹，根除乙醇/甲醚等同分异构体 LRU 缓存碰撞；消除顶部反应说明与下方核算卡片的 $\Delta G / \Delta G^\ddagger$ 数值打架。
- **2D $\Pi_m^n$ 无魔法数几何标注与手性全家族正上方优先（`MoleculeSvg.tsx`）**：
  - 仅在开启大 $\pi$ 键且关闭电子密度热图时显示标准堆叠上下标 $\Pi_m^n$；环内字号按可用内接半径闭式反推无魔法数，薁跨环大圈自动选最大凸瓣只标整体 $\Pi_{10}^{10}$，Clar 剩余定域双键环留空，开链/V 型弧正下方优先并全图避碰；手性 `(R)/(S)`、`(E)/(Z)`、`(P)/(M)`、`(Ra)/(Sa)` 统一正上方优先并避碰。
- **第一性原理相态/熔点精修（`physicalStateEngine.ts`）**：
  - 新增 `isPureAdjacentDativeDipole` 区分相邻成键配位键偶极（`D⁺–A⁻`）与分离离子对/两性离子盐，消除中性路易斯配合物误判高熔点离子盐。
  - 改进 WL 共轭环对称数 $\sigma$（消除 Kekulé 假破缺、支持 $C_{2v}$ 轴上固定原子）、稠环桥头共轭碳 `ΔHf`、Coulson–Rushbrooke 二分图检验非交替偶极内聚修正与 Chickos–Acree 多稠环熵项：薁从误判 `(l) 24 °C` 精准修正为 **`(s) 96 °C`**（实测 `99.5 °C`）。
- **100 例 Held-out 黄金基准冻结（`docs/BENCHMARK_v1.3.0.md`）**：总管线 **`100/100 (100%)`**、纯 Rust 独立基线从 **`28.9%` 跃升至 `76/76 (100%)`**、阴性 FPR 双双 **`0/20 (0.0%)`**，端到端 `p50 = 5.28 ms`、`p95 = 17.72 ms`；回归测试推进至 **`186 / 186 PASS`**、Rust 单测 **`56 / 56 PASS`**。

### 6. `v1.3.1` 方案一连通体系 $\Pi_m^n$、纯 Rust `physchem.rs` 单一事实源与 `ReactionSession` 落地
- **方案一连通共轭体系 $\Pi_m^n$ 与零隐藏落位（`delocalizedPi.ts` / `MoleculeSvg.tsx` / `InfiniteCanvas.tsx`）**：
  - 保留 Clar 六隅体迁移箭头与局域双键精度，统一按「整个连通共轭体系」输出 `piSystemLabels: PiSystemLabelSpec[]`（单环/单外周圈内，二茂铁 η-配位线自动外移；多环 Clar 如萘 $\Pi_{10}^{10}$、蒽/菲 $\Pi_{14}^{14}$、`[6]helicene` $\Pi_{26}^{26}$、`[7]acene` $\Pi_{30}^{30}$、齐齐巴宾烃 $\Pi_{38}^{38}$ 及非环/星型阴离子 `Na₂SO₄`/`Na₂S₂O₃` 统一正下方优先）。
  - 取消隐藏阈值、统一 `tm.F` 字号比例，升级 Liang–Barsky 精确 AABB-线段避碰（覆盖共价/配位/多中心键与离子方括号）、中央列 `visualBottomY` 避让 `½⁻`/`⅔⁻`/`HBA`/LP 与最小惩罚兜底，并导出 `computeMoleculeVisualBounds` 外扩卡片 `viewBox`。
- **纯 Rust `chem-core::physchem` 单一事实源（`crates/chem-core/src/physchem.rs`）**：
  - 完整下沉重原子拓扑、对称数 `σ`、柔性度 `Φ`、Eyring 热分解 `Td`、Joback–Stein–Brown 沸点、Yalkowsky UPPER 熔点、Coulson–Rushbrooke 非交替碳环检验与 Kapustinskii 晶格能（移除 `physicalStateEngine.ts` 中约 1,100 行重复 TS 代码），过滤非共价虚线键并采用 3-round Weisfeiler–Lehman 异构体安全缓存键；画布/物化/几何面板通过 `useSyncExternalStore` 实时响应异步 GNN 更新。
  - 236 例零查表基准达成 `MpMAE = 61.3 °C`、`BpMAE = 32.8 °C`、25 °C 相态准确率 `92.8% (219/236)`。
- **`ReactionSession` 渐进会话、零生产 `.unwrap()` 与 CI 自动重试修复**：
  - `ReactionSession` 派生 `Serialize/Deserialize`，新增 `step_reaction_session` 并经 WASM 与 `runReactionSessionAsync` 接入主流程；
  - 清零 Rust 生产路径全部 6 处 `.unwrap()`（`graph_rxn.rs`、`kb_fp_index.rs`、`inorganic_gem.rs`）；
  - 修复 `.github/workflows/release-retry.yml` 对 GitHub hosted runner 获取超时的自动重试判定；
  - 刷新 `v1.3.1` 架构图与全部 15 张实机截图（修复 `README.md` UTF-8 BOM/NUL/Tab 损坏与 `¹⁹²Pt` 遮挡）；回归测试推进至 **`187 / 187 PASS`**、Rust 单测 **`61 / 61 PASS`**。

### 7. `v1.3.2` 统一底部 `kΠₘⁿ` 汇总标注、广义 Clar 杂芳稠环与严谨档非环扩展
- **唯一例外环心 / 其余全底部降序合并汇总（`delocalizedPi.ts` / `MoleculeSvg.tsx`）**：
  - 仅当全分子重原子共价拓扑环数 $R_{\text{mol}} = 1$ 且全分子仅有 1 个离域单元（真单环/杂芳单环/单取代苯）时标注于环心（`inside-ring`）；
  - 其余全部多环、单键连接多环、多组分及单环+环外共轭体系一律合并为 1 条正下方 `below-system` 汇总表达式，按中心数降序排列并合并同类系数（如荧蒽 `Π₁₀¹⁰ + Π₆⁶`、联苯/联苯烯/芴 `2Π₆⁶`、三联苯 `3Π₆⁶`、二茂铁 `2Π₅⁶`、苯甲酸根/硝基苯 `Π₆⁶ + Π₃⁴`、`3Π₁₀¹⁰ + 4Π₆⁶`）。
- **严谨档非环扩展与 3D 二面角共平面门控（`delocalizedPi.ts`）**：
  - 允许对称杂原子端基参与奇数中心离域（新增 `acac⁻` `Π₅⁶` 等等价共振）；严格拒绝不对称烯醇负离子（`C=C-O⁻`）、酰胺（`CH₃CONH₂`）与中性偶数中心闭壳层共轭多烯（丁二烯、己三烯），符合 IUPAC GR-6.5；
  - 已有有效 `pos_3d` 坐标时检验共轭四原子二面角（偏离平面 $>40^\circ$ 自动断开共轭）。
- **54 分子三展板全量核验**：全部 54 类单环、杂芳单环、稠环、广义 Clar 杂芳稠环、合并 `kΠₘⁿ`、严谨档非环与阴性对照 **`54 / 54 PASS`**，逐张截图核验零裁切、零误判、统一 1.0px 线宽。

### 8. `v1.4.0` 里程碑（M1–M4 全量落地）
- **M1 纯 Rust 内核扩容与架构护栏**：
  - 新增 `crates/chem-core/src/orbitals.rs`（全价电子 STO 扩展 Hückel EHT、双变量长球坐标重叠积分、Löwdin $S^{-1/2}$ + 循环 Jacobi 本征求解、三维体积网格零拷贝 `Vec<f32>` 与 `.cube` 导出）；
  - 新增 `crates/chem-core/src/kinetics_ode.rs`（Eyring + 细致平衡刚性闭式后向欧拉求解器与 `Temp × Time` 条件选择性图谱）；
  - 新增 `crates/chem-core/src/delocalized_pi.rs`（Glidewell–Lloyd + EzReson + 开壳 Clar + 含带电小环、非苯型稠环外周 `Azulene` 与开链共轭 `Allyl⁻` 12/12 与 TS 零漂移）；
  - `reactivity.rs` 新增结构化阴离子碱 `pKa(BH)` 感知（`OH⁻`、羧酸根、磺酸/硫酸/硝酸/磷酸氧阴离子、酚氧、醇氧、叠氮/酰胺负离子等）；`conformer_3d.rs` 与 `orbitals.rs` 统一像素级 `pos_2d` 归一化；`physchem.rs` 补齐 `H₂O` 与线性对称 `CO₂` 边界态；
  - `graph.rs` 为 `AtomOverlayCache` 添加 `#[serde(default)]`；双端导出至 `chem-core-wasm`、`src-tauri/src/commands.rs` 与 `src/kernel/chemCoreWasm.ts`；
  - Rust `chem-core` 达 **27,058 行**（**`76 / 76 PASS`**，0 处生产 `.unwrap()`），TS:Rust 比例由 ~3.0:1 降至 **2.66:1**。
- **M2 图形化 MO/FMO 显示与 5 栏 Inspector 零重复重组**：
  - `src/viewer3d/orbitalVolumetric.ts` 新增 `alignGraphPos3dWithSdf` / `solveEhtOrbitalsFor3D` / `buildEhtMoCube`（全面覆盖 $\pi$ 与 $\sigma$ 分子）；新增 `src/viewer3d/MoEnergyLadderPanel.tsx` 并集成至 `Mol3DViewer.tsx`；
  - `src/editor2d/MoleculeSvg.tsx` 新增可选 2D EHT FMO 相位瓣叠加（`show2dFmoOverlay`）；
  - `src/ui/MolecularInspectorDrawer.tsx` 保持 `视图` 名称不变，完成 5 栏零重复重组（`物化` 移除旧 Hückel 与配位卡片；`立体` 收拢对称性/CIP/杂化 VSEPR/配位与 CFT；`波谱` 移除重复分子式/RDB 与冗余对称横幅）。
- **M3 多轨自动化刷题与错题聚类平台（`pnpm bench:v140`）**：
  - `scripts/benchmark-suite-v140.ts` + `scripts/run-bench-v140.mjs` 覆盖 6 轨 88 例，支持 `--seed` / `--random`，输出 `benchmarks/history.jsonl`（含 `mode` 标记）与 `benchmarks/wrong_cases_digest.md`；
  - 综合准确率从初版 **`65.9% (58/88)`** 跃升至 **`97.7% (86/88)`**（有机 20/20 FPR=0%、无机 12/12、Grand Clar 12/12、pKa 12/12 MAE=0.28、EHT/ODE 8/8、物态 22/24）。
- **M4 工程与动力学 UI 升级**：
  - 新增 `src/ui/ReactionKineticsPanel.tsx` 并接入 `InfiniteCanvas.tsx` 反应详情卡（「动力学 ODE」开关 + 5×5 `Temp × Time` 选择性热图）；
  - `scripts/audit-architecture-guards.mjs` 接入 `pnpm test`，执行 Rust 生产代码零 `.unwrap()` 与 TS 内核行数棘轮门禁。

---

## 二、下一阶段重点路线图

> 已修订为更务实的 **P0–P3 路线图**，详见 `docs/ROADMAP_P0_P3.md`。
> 核心调整：放弃“通用 99% Top-1”口号；以守恒合法性、阴性 FPR、Top-5 召回率、选择性预测与不确定度区间为核心指标；L4b 拆分为图模型快层与反应型 MLIP 3D 慢层；GFN2-xTB 不再对 `|ΔΔG‡| < 12 kJ/mol` 竞争路径做最终裁决，最终精修交由用户显式触发的外部 DFT。

### 方向 B：宣传片与多端生态
- 中文 2 分钟主宣传片已按 `v1.2.4` 重新录制并同步至 `D:\Carbene\Carbene-v1.2.4-promo-1080p.mp4`；中文 9:16 竖屏、英文 1080p 成片位于 `D:\Carbene\`。后续按需升级英文/竖屏版本与 Edge TTS 神经旁白。
