# Carbene v1.3+ 务实路线图（P0–P3）

> 更新时间：2026-12-27  
> 当前版本：**`v1.3.0`**（186 / 186 TS 回归通过，Rust `chem-core` 56 / 56 通过；100 例冻结 Held-out 基准见 `docs/BENCHMARK_v1.3.0.md`：总管线 100/100、纯 Rust 独立基线 76/76、阴性 FPR 0/20，p50=5.28ms / p95=17.72ms）  
> 约束：遵循根目录 `AGENTS.md`；化学内核单一事实来源保持在纯 Rust `crates/chem-core`。

---

## 0. 指导原则

1. **放弃“通用 99% Top-1”口号**：不再用单一准确率承诺覆盖全部化学空间；改用守恒合法性、阴性对照假阳性率、漏斗召回率、选择性预测准确率、置信区间与延迟等可验证指标。
2. **先基准，后优化**：没有冻结的独立 Held-out 基准，不继续堆规则或调参。
3. **不确定度优先于虚假精确**：能垒误差通过 Eyring 指数放大；输出必须携带来源与不确定度区间。
4. **分层负责**：xTB 不充当 `|ΔΔG‡| < 12 kJ/mol` 竞争路径的最终裁决者；真正最终精修只能交给用户显式触发的外部 DFT（ORCA/PySCF）。
5. **本地优先、默认不联网**：任何主动学习/社区数据贡献必须默认关闭或纯本地，禁止静默上传用户结构。

---

## 1. 当前基线与问题

### 1.1 已有基础（截至 `v1.3.0` 已落地闭环）

- `crates/chem-core/src/speciation.rs`：已完成 **L0a（介电常数 $\varepsilon_r$/水活度/解离/pH/脱水酸）** 与 **L0b（过渡金属加氢/路易斯酸 SEAr/Pd(0)L₂ 预活化/质子酸助剂）** 显式拆分，并直接驱动 `graph_rxn.rs`。
- `crates/chem-core/src/engine.rs`：Trait 驱动的六边形管线、L4a 标准态熵修正与 Born 隐式溶剂化修正、L5 Eyring 微动力学选择性与 `±1σ` 区间传播、可逆性物理判据、`2σ` `low_confidence_abstain` 拒答标记，以及 **P3 Sans-I/O `ReactionSession`** 确定性状态机。
- `src-tauri/src/sidecar_onnx_suite.rs`：`OnnxBarrierScorer` 已由固定 `55/45` 升级为 **AD 适用域门控 + 逆方差校准融合**（`onnx-barrier-gnn-l4b-calibrated`）。
- `src/kernel/runtime/chemRuntime.ts`：`IChemRuntime` Tier 0 同步 WASM / Tier 1 异步 Tauri IPC 路由 + **1-hop WL 拓扑指纹 LRU 缓存**（零异构体碰撞）；主界面的 `useWorkspaceStore.ts` 与 `InfiniteCanvas.tsx` 已接入 v2 不确定度与低置信拒答 UI；`localKernel.ts` L1 感知已同步委托纯 Rust `chem-core`。
- `docs/BENCHMARK_v1.3.0.md`：100 例六象限双列基准（Pipeline + PureRust-v2）已正式冻结，二者均达到正例 `76/76 (100%)`、阴性 FPR `0/20 (0%)`、`p95 = 17.72 ms`。
- 后续（`v1.4+`）演进重点：将冻结基准进一步扩充至 300–500 例陌生文献反应、持续下沉 `src/kernel/*.ts` 冗余化学规则进纯 Rust、按需接入 L4b-3D 反应型 MLIP 与用户显式触发的外部 DFT（ORCA/PySCF）Tier 3 精修。

### 1.2 必须修正的认知

- **通用 MLIP 不能直接算能垒**：未针对过渡态/反应路径训练的通用势函数，在有机反应能垒上误差可达数十 kJ/mol；必须明确选用反应型 MLIP（如 AIMNet2-rxn 类）并做适用域校验。
- **GFN2-xTB 的能垒误差远大于 12 kJ/mol**：用 xTB “精修裁决” Top-2 差距小于 12 kJ/mol 的竞争路径在统计上不成立；xTB 更适合电子结构描述符（Fukui/轨道/振动/几何）和缺 MLIP 覆盖元素的补位。
- **L4b 必须拆层**：图/描述符 Barrier-GNN 是毫秒级；3D 反应型 MLIP 过渡态搜索是秒级，二者不能混为一谈。
- **L5 需要不确定度传播**：单点 Eyring 归一化会给出误导性的“99.3% 收率”；应输出区间/灵敏度。
- **L3 不能暴力束搜索**：12 类基元算子在 3–4 步上的分支爆炸，必须用 GraphEdit / Fukui / T5 作为策略先验剪枝。
- **L0 需拆 L0a/L0b**：通用酸碱/质子化/解离/水活度平衡 vs 催化剂预活化/介质规则库（后者可递归调用 L2，不应伪装成平衡）。

---

## 2. 北极星指标（替代“99% 通用准确率”）

| 维度 | 指标 | 目标 |
|---|---|---|
| 硬约束 | 元素守恒 + 电荷守恒合法率 | 100% |
| 阴性对照 | 惰性体系假阳性率（FPR） | < 1%（基准至少 20% 阴性样本） |
| 漏斗召回 | L2/L3 Top-5 候选路径召回率 | > 95% |
| 选择性预测 | 高置信区（域内且 `|ΔΔG‡| > 2σ`）Top-1 | ≥ 95–98% |
| 拒答能力 | 低置信/超域显式拒绝武断排序 | 100% 展示竞争路径与不确定度 |
| 延迟 | Tier 0 / Tier 1 p50 & p95 | 交互路径 p95 < 300 ms；重型 Tier 2/3 异步且可取消 |
| 可解释性 | 每条结论带 `barrierSource`、`sigma`、守恒校验 | 100% |

基准报告必须分象限（有机、无机、多组分/配位、开壳层/高危、微动力学、阴性对照）输出，并记录提交哈希与延迟。

---

## 3. P0（先修正确性，约 1–2 周）

**目标：把已知用户可见错误清零，建立可信基线。**

1. **本轮反馈修复（已完成）**
   - 反应标题去除 `node-… → node-…`，改用分子式/名称。
   - 半衰期保留亚毫秒精度；`0` 秒视为瞬时而非“未计算”；自动写入与显示口径一致。
   - 温区精确中点（`-137 / -39 / 12.5 / 62.5 / 166 / 446 / 872.5 °C`）与 `沸液氮`。
   - 界面分隔符 `·` 改为方框/胶囊（化学式/单位/自由基标准中点保留）。
   - Clar 规则 π 电子守恒：萘/蒽/并苯等迁移六隅体目标环保留局域双键。
   - 中文主宣传片重录，录屏版本号与当前版本一致。
2. **冻结基准**
   - 运行并记录当前 100 例基准的 Top-1、FPR、分象限结果、延迟；提交到仓库作为 v1.2.4 基线。
   - 禁止在冻结测试集上调参；新增案例只能进入开发集或下一版 Held-out。
3. **发布门禁**
   - `cargo test -p chem-core`、`pnpm build:wasm`（若改内核）、`pnpm build`、`pnpm test` 全绿。
   - 桌面端 release 构建并覆盖 `D:\Carbene\Carbene.exe`。
   - 版本号、Tag、Release 资产、Cloudflare Web Demo 与文档一致。

**P0 验收**：上述检查全过；基准报告可复现；用户反馈的 1–6 问题全部有回归测试。

---

## 4. P1（数据契约与基准，约 2–4 周）

**目标：统一动力学/热力学数据契约，消灭多套口径；扩大独立基准。**

1. **动力学单一契约**
   - Rust 输出结构化字段：`half_life_seconds`、`delta_g_dagger_kj_mol`、`barrier_source`、`sigma_kj_mol`、`kinetic_verdict`。
   - TS 只做展示/路由，不再各自实现 BEP/Eyring/标签格式化。
   - 清理 `propertyReactivityEngine.ts`、`reactivity.rs`、`barrierEnrichment.ts` 中重复的动力学格式化与阈值判断。
2. **Held-out 基准扩充到 300–500 例**
   - 覆盖 6 象限，阴性对照 ≥ 20%。
   - 每条案例注明来源（文献/实验/规则外推）与预期产物/不反应标签。
   - 划分 dev/test，冻结 test 集；记录延迟 p50/p95。
3. **结构化 UI 标签**
   - 动力学、条件、来源统一使用 `CbChip`/`CbDotText` 类组件；禁止新增 `·` 文本拼接。
4. **类型与缓存**
   - 评估 `tauri-specta` / `ts-rs` 生成双端类型；后端按 `MolHash` 缓存拓扑与 L1 画像，前端传哈希引用。

**P1 验收**：基准 ≥ 300 例可复现；数据契约字段在 Rust/TS 双端一致；无重复动力学实现。

---

## 5. P2（物理层与不确定度，约 4–8 周）

**目标：把“能算”升级为“知道自己有多不确定”。**

1. **L0a + L0b 拆分**
   - L0a：pKa/质子化分布、离子解离、水活度、介质平衡（优先复用现有 NASA9 GEM/热力学表）。
   - L0b：催化剂预活化与介质规则库（如 `Pd(OAc)₂ + PPh₃ → Pd⁰L₂`），允许递归调用 L2，不伪装成热力学平衡。
2. **L4a 物理基线修正**
   - BEP/Eyring 之外加入隐式溶剂（ALPB/CPCM 或溶剂化 GNN）与标准态修正（1 atm → 1 M 熵校正，约 7.9 kJ/mol）。
   - 溶剂化与标准态写入 `EnergyScorer` 核心契约，而不是 L5 后处理补丁。
3. **L4b-fast 校准**
   - Barrier-GNN 只在适用域内使用；输出 `sigma` 与 AD 标记。
   - 将固定 55/45 混合替换为**不确定度加权/校准融合**（逆方差权重），域外回退 BEP/Eyring。
4. **L4c 重新定位**
   - GFN2-xTB 用于几何/电子结构描述符（Fukui、轨道、振动）与缺 MLIP 覆盖元素的补位；不再作为 `< 12 kJ/mol` 竞争路径最终裁决。
   - 评估 g-xTB 作为紧束缚层升级；外部 DFT（ORCA/PySCF）作为用户显式触发的 Tier 3 最终精修。
5. **L5 不确定度传播**
   - 按来源给 `sigma`（BEP、Barrier-GNN、xTB 不同），做轻量蒙特卡洛或区间灵敏度，输出选择性/转化率区间而非单点。
   - 与现有动力学观察窗联动：低置信/灰区明确提示需实验或高阶计算确认。
6. **L3 策略先验**
   - 保留并接入 GraphEdit / Fukui / ReactionT5 作为 Policy Prior，优先展开高概率位点组合；BE-matrix 守恒校验兜底。
   - 限制束宽/深度，记录超时与剪枝统计。
7. **选择性预测 UI**
   - 高置信：给出 Top-1 + 依据；低置信/超域：展示竞争路径、`ΔΔG‡`、`sigma` 与“建议实验/DFT 确认”，不强行排序。

**P2 验收**：冻结基准上报告分象限 Top-1、Top-5 召回、FPR、置信区间覆盖率；低置信拒答可验证；L5 输出区间。

---

## 6. P3（按需增强，约 8–12+ 周，不阻塞主线）

1. **L4b-3D 反应型 MLIP**
   - 仅接入反应型 MLIP（如 AIMNet2-rxn 类），要求 3D 过渡态初猜、收敛保护与适用域门控；秒级、异步、可取消。
   - 作为证据增强而非默认拦截；失败自动回退 L4b-fast/L4a。
2. **Sans-I/O `ReactionSession`**
   - 引擎实现纯同步状态机：`advance(evidence) -> StepDirective`；由 Tauri/Web Worker 执行重 IO 并回填。
   - 避免跨 WASM/Native 的 async trait；天然支持取消与确定性测试。
3. **Tier 2/3 渐进式流式刷新**
   - 第一帧快速候选 → 第二帧校准能垒/区间 → 第三帧（可选）xTB/DFT 精修；UI 明确标注当前证据层级。
4. **本地纠偏与可选贡献**
   - 本地 `Local Override`/少样本检索缓存；社区贡献仅显式手动导出脱敏案例，默认关闭。
5. **工程保持**
   - 继续单 Crate 内模块化（`chem-core/src/*.rs`），不要过早拆多个 Cargo crate；重型 IO 适配层留在 `src-tauri`。
   - `IChemRuntime` 继续按 `MolHash + ConditionFingerprint` 缓存。

**P3 验收**：重型精修全程可取消/回退；无默认联网；基准指标不退化。

---

## 7. 明确非目标

- 不承诺“通用 99% Top-1”。
- 不用未针对反应训练的通用 MLIP 直接预测能垒。
- 不用 GFN2-xTB 对 `< 12 kJ/mol` 的竞争能垒差做最终裁决。
- 不把 L3 做成 12 类算子的暴力 3–4 步束搜索。
- 不做默认开启的遥测/主动学习上传。

---

## 8. 参考代码位置

- `crates/chem-core/src/engine.rs`：Trait 管线、L5 微动力学、置信度与精修标记。
- `crates/chem-core/src/speciation.rs`：L0 介质与物种画像。
- `crates/chem-core/src/graph_rxn.rs`：L2/L3 通用图反应算子。
- `crates/chem-core/src/reactivity.rs`：BEP/Eyring 动力学与反应性画像。
- `src/kernel/runtime/chemRuntime.ts`：Tier 0/1 路由与缓存。
- `scripts/benchmark-heldout.ts`：Held-out 基准。
- `docs/DEVELOPMENT_PROGRESS.md`：已完成里程碑。
