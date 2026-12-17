# Carbene 自动化题海巡检报告 (`run_20261217_002615`)

- **模式**：`full-stack` | **Seed**：`412206` | **Rust GEM CLI**：`已连接`
- **总题数**：`200` | **已裁决**：`137` | **待定期精审 (UNCOVERED)**：`63`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **92.7%** (127/137) |  |
| L0 零硬不变量违背率 | **97.5%** (195/200) |  |
| 顺序对称率 (A+B = B+A) | **100.0%** |  |
| TIER1/2 失败数 | **10** |  |
| 黄金集 (Golden) 召回 / 阴性拦截 | **100.0%** / **100.0%** | 总计 42 题 |

## 2. 六大分桶表现

| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `positive_perturb` | 40 | 38 | 2 | 0 | 95.0% |
| `inorganic_redox` | 20 | 8 | 3 | 9 | 72.7% |
| `catalytic` | 40 | 35 | 5 | 0 | 87.5% |
| `explicit_negative` | 40 | 40 | 0 | 0 | 100.0% |
| `rare_polyfunc` | 30 | 0 | 0 | 30 | - |
| `metamorphic` | 30 | 6 | 0 | 24 | 100.0% |

## 3. 模块故障归因排行（Pareto Top-5）

| 疑似模块 | 根因标签 | 命中题数 |
| :--- | :--- | ---: |
| `Stage2_Rule` | `missed_catalytic` | 5 |
| `Stage2_Rule` | `stage1_stage2_status_contradiction` | 4 |
| `Inorganic_GEM` | `gem_zero_dg_on_missing_baseline` | 1 |

## 4. 典型错题样本（最多 15 题）

| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `pos_0088` | `positive_perturb` | **ENGINEERING_BUG** | 硝酸银 + 氯化钠 + 甲苯 (water, 298.15K) | 反应 / - / AgCl,NNaO3 | stage1_hit=True with products, yet stage2_summary says '一阶段规则未命中，当前环境尚未启用本地 ReactionT5v2 或 |
| `pos_0114` | `positive_perturb` | **ENGINEERING_BUG** | 硝酸银 + 氯化钠 + 乙腈 (water, 298.15K) | 反应 / - / AgCl,NNaO3 | stage1_hit=True with products, yet stage2_summary says '一阶段规则未命中，当前环境尚未启用本地 ReactionT5v2 或 |
| `inorg_0152` | `inorganic_redox` | **ENGINEERING_BUG** | 铁 + 硫酸铜 (water, 298.15K) | 反应 / inorganic_redox_fast / FeO4S,Cu | summary=二阶段校验通过（无机 GEM 一致 · 近热力学平衡区间（ΔG ≈ 0 kJ/mol，L1-BDE-Est），受当量与平衡移动控制） |
| `inorg_0154` | `inorganic_redox` | **ENGINEERING_BUG** | 氢氧化钠 + 氯化氢 (water, 298.15K) | 反应 / - / H2O,ClNa | stage1_hit=True with products, yet stage2_summary says '纯无机体系一阶段规则未命中（ReactionT5v2 仅适用于有机体 |
| `inorg_0158` | `inorganic_redox` | **ENGINEERING_BUG** | 硝酸银 + 氯化钠 + 二氧化锰 (neat, 298.15K) | 反应 / - / AgCl,NNaO3 | stage1_hit=True with products, yet stage2_summary says '纯无机体系一阶段规则未命中（ReactionT5v2 仅适用于有机体 |
| `cat_0005` | `catalytic` | **FALSE_NEGATIVE** | 苯 + 三溴化铁 + 液溴 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0013` | `catalytic` | **FALSE_NEGATIVE** | 液溴 + 苯 + 三溴化铁 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0021` | `catalytic` | **FALSE_NEGATIVE** | 苯 + 三溴化铁 + 液溴 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0029` | `catalytic` | **FALSE_NEGATIVE** | 三溴化铁 + 苯 + 液溴 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0037` | `catalytic` | **FALSE_NEGATIVE** | 苯 + 液溴 + 三溴化铁 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
