# Carbene v1.6.0+ 演进路线（Phase B & Phase C）

> 本文档在 `v1.5.2`（Phase A 架构瘦身与单一事实源落地）完成后定稿，规划下一阶段 **Phase B（外部先进引擎深度引入 + 桌面/移动端 UI 全面升级）** 与 **Phase C（彻底消除 TS/Rust 双轨，`TS:Rust < 0.5:1`）**。

---

## 一、Phase B：外部先进引擎引入与计算深度/广度扩展

以下第三方库均采用与 Carbene（`AGPL-3.0`）完全兼容的宽松开源协议（BSD-3-Clause / LGPL-3.0）：

### 1. 2D 化学排版引擎：`coordgenlibs`（BSD-3-Clause，Schrödinger / RDKit 默认引擎）
- **目标**：彻底替换 OpenChemLib `inventCoordinates()`，从源头根除大位阻分子（BINAP、XPhos、联芳基、大环、金属有机配合物）键长畸变与交叉叠压。
- **部署**：纯 C++ 无 Fortran，通过 Emscripten/WASM 与桌面端原生链接同步交付，双端 2D 排版 100% 一致；随后精简 `src/editor2d/geometry.ts` 中历史补丁函数。

### 2. 晶体与对称性引擎：`spglib`（BSD-3-Clause）
- **目标**：为晶体实验室补齐完整的 230 空间群自动识别、标准原胞/惯用胞转换、精确对称操作生成与 Miller 晶面切割。
- **部署**：通过 Rust FFI（`spglib` crate）接入 `crates/chem-core`，并同步评估 WASM 编译路径。

### 3. 内存态量子化学引擎：`tblite`（LGPL-3.0，GFN1/GFN2-xTB 原生库）
- **目标**：桌面端 FFI 直连 `tblite` C-API（保留 `xtb.exe` 兼容回退），消除子进程启动与磁盘 `.xyz` I/O 开销，将单分子/过渡态计算速度提升 5–10×，并直接获取解析梯度、Wiberg 键级、Fukui 与 Mulliken/CM5 电荷。

### 4. Avogadro2 式 3D SceneGraph 与实时力场松弛（Auto-Optimize）
- **目标**：借鉴 Avogadro2（`avogadrolibs`）的插件化渲染架构，用轻量化 WebGL/Three.js Marching Cubes 逐步替换带 `eval` 警告的 `3Dmol.js`；将 `conformer_3d.rs` 升级为标准 ETKDGv3 距离几何 + 扭转偏好 + MMFF94/UFF 解析梯度，支持**拖拽原子边拖边实时松弛**。

### 5. 计算化学广度与深度扩展
- **热力学与溶剂化**：扩展 NASA9/第三定律库至更广过渡金属配合物与有机自由基；接入 COSMO/PCM/GBSA 风格连续溶剂化自由能修正与活度系数模型（Debye–Hückel / Pitzer）。
- **动力学与反应网络**：扩充过渡金属催化循环（交叉偶联/氢甲酰化/烯烃复分解）、周环反应 Woodward–Hoffmann 轨道对称性自动校验、自由基链反应自动终止/歧化分支与微动力学刚性 ODE 灵敏度分析。
- **波谱与分析**：强化基于 EHT/xTB 的振动频率/IR 强度预测、$^{1}\text{H}/^{13}\text{C}$ 耦合分裂树与 2D HSQC/COSY 关联谱模拟。

---

## 二、Phase B：桌面端与移动端 UI 全面升级

坚持 `v1.5.2` 已确立的色彩规范：**90% 中性单色 + 品牌蓝（主推进 CTA）+ 警示红（破坏性删除）**。

### 桌面端
1. **全局命令面板（`Ctrl+K`）**：键盘模糊搜索直达 13 个工具箱模块、布局预设、主题切换与常用画布操作。
2. **上下文悬浮微工具条**：选中物质卡片或反应箭头时，在对象上方轻量浮现高频动作（自动推演 / 编辑 2D / 复制 / 删除）。
3. **设置页顶部即时搜索**：按关键词过滤 6 个设置分页内的全部选项（键粗 / 托盘 / 缩写 / xTB / 镜像等）。
4. **可展开/可取消的统一任务进度条**：聚合展示批量优化、xTB 路径、模型下载与全画布刷新的实时进度。

### 移动端
1. **触控热区升级**：底栏/顶栏图标在触控设备上自适应放大至 `>= 40×40 px`，降低误触率。
2. **无 Hover 状态可达性**：为 5 态多功能按钮提供极简状态徽标或长按提示气泡。
3. **三段式 Bottom Sheet**：竖屏抽屉支持「收起 / 半屏 / 全屏」拖拽，高频操作沉底进入拇指舒适区。
4. **原生手势优先**：默认单指拖动画布、双指捏合缩放、长按卡片触发上下文操作菜单。

---

## 三、反应引擎四层解耦架构（消灭“物理 + 补丁”混合态）

针对 `v1.4.1–v1.5.2` 迭代中暴露的“无机/有机规则与物理引擎在同一管道打架”问题，`v1.6.0` 按四个物理尺度显式分层：

1. **Layer 0：介质与物种形态预处理（Speciation）**
   - 依据 `pKa + Ksp + log β + Pourbaix` 自动求解水相/溶剂中真实存在形态（水解窗口、沉淀/络合、强酸/强碱脱质子与浓稀氧化性切换），在进入键重排前消灭绝大多数无机/水相硬编码特例。
2. **Layer 1：物理范式分流**
   - 显式分流为离子/酸碱/氧化还原平衡（GEM + Nernst）、闭壳极性/周环反应（Klopman–Salem + BE 矩阵）、开壳自由基/光化学路径、催化循环与超大分子局部活性区子图。
3. **Layer 2：Proposal–Ranker 统一自由能竞争**
   - 候选生成（BE-matrix / FMO / 反应算子）与能量排序（物理基线 + GFN2-xTB / ONNX-MLIP + 适用域不确定度）彻底解耦，统一按 `ΔG` / `ΔG‡` 与 `2σ` 置信区间竞争排序。
4. **Layer 3：声明式数据与 1000+ 盲测基准**
   - 将试剂不相容性、安全预警与官能团规则沉淀为声明式 SMARTS / 类别数据表，配合 `1000+` 冻结盲测反应集监控各版本准确率与假阳性率。

---

## 四、Phase C：架构边界 KPI 与 TS/Rust 协同

**核心指标从单纯代码行数比（LOC ratio）升级为三条硬边界指标**：
1. **100% Rust 化学与几何**：化学拓扑、反应推演、物理化学、芳香/离域分析与核心 2D/3D 几何算法全部以纯 Rust (`chem-core`) 为单一事实源；
2. **100% 自动生成 TS 类型**：通过 `ts-rs` / `wasm-bindgen` 自动派生跨语言契约，消除手写双端类型漂移；
3. **Rust 持有文档权威状态**：前端专注视图渲染、交互反馈与声明式布局。
（在稳态工程下健康的 `Rust:TS` 比例约为 `1:1 ~ 2:1`。）

按优先级逐个将 `src/kernel/` 中剩余 >3,000 行大文件下沉收编至 `crates/chem-core/src/`：
1. `propertyReactivityEngine.ts`（5,736 LOC）→ `crates/chem-core/src/reactivity/`
2. `productGraphRewriter.ts`（3,900 LOC）→ `crates/chem-core/src/graph_rxn/`
3. `universalReactionSandbox.ts`（3,864 LOC）→ `crates/chem-core/src/engine.rs` 调度层
4. `inorganicGeneralRules.ts`（3,413 LOC）→ `crates/chem-core/src/gem/` + `operators/`
5. `substanceEncyclopedia.ts`（3,137 LOC）→ 静态 JSON 数据 + Rust 检索索引
6. `stage2Verification.ts`（3,095 LOC）→ `crates/chem-core/src/verify.rs`

完成后，`src/kernel/` 仅保留类型声明与薄 WASM/IPC 门面，确保 Desktop / Web / Android 共享同一份 Rust 计算引擎字节码。

---

## 五、双许可合规就绪清单（AGPL-3.0 + Commercial）

在合并外部社区 PR 之前保持版权干净（当前为单人 100% 版权窗口期）：

1. **CLA vs DCO**：若计划面向 B 端提供闭源商业再许可，须在合入外部 PR 前引入明确授予商业再许可权的 **CLA**（现阶段仅 `DCO` 无法覆盖商业再许可）。
2. **代码 / 数据 / 模型许可解耦**：排查 Rust Cargo 与 npm 依赖以规避 GPL/AGPL 污染（`GFN2-xTB` 保持 LGPL-3.0 外部进程/动态链接隔离）；商业发行包仅内置版权清晰数据（CC0 / 公有领域 / CC-BY / 自产），含 `CC BY-NC` / `CC BY-SA` 限制的数据与模型严格拆为可选社区扩展。
3. **社区全功能开源 + 双轨商业模式**：社区版维持 AGPL-3.0 全功能开源不阉割；商业化聚焦 **OEM / SDK 组件许可**（`chem-core` + 2D/3D React 编辑器嵌入 ELN/LIMS/AI4Science SaaS）与 **Open Core 企业版**（协同权限、21 CFR Part 11 审计日志、私有计算集群与 SLA 支持）。
