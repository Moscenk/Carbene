# Carbene 自动化题海巡检报告 (`run_20261224_113751`)

- **模式**：`full-stack` | **Seed**：`624361` | **Rust GEM CLI**：`已连接`
- **总题数**：`200` | **已裁决**：`162` | **待定期精审 (UNCOVERED)**：`38`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **99.4%** (161/162) |  (持平) |
| L0 零硬不变量违背率 | **100.0%** (200/200) |  (持平) |
| 顺序对称率 (A+B = B+A) | **100.0%** |  (持平) |
| TIER1/2 失败数 | **1** |  (持平) |
| 黄金集 (Golden) 召回 / 阴性拦截 | **100.0%** / **100.0%** | 总计 43 题 |

## 2. 六大分桶表现

| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `catalytic` | 40 | 40 | 0 | 0 | 100.0% |
| `explicit_negative` | 40 | 40 | 0 | 0 | 100.0% |
| `positive_perturb` | 40 | 40 | 0 | 0 | 100.0% |
| `rare_polyfunc` | 30 | 0 | 1 | 29 | 0.0% |
| `inorganic_redox` | 20 | 11 | 0 | 9 | 100.0% |
| `metamorphic` | 30 | 30 | 0 | 0 | 100.0% |

## 3. 模块故障归因排行（Pareto Top-5）

| 疑似模块 | 根因标签 | 命中题数 |
| :--- | :--- | ---: |
| `Stage2_Rule` | `cameo_missed_react_exotherm` | 1 |

## 4. 典型错题样本（最多 15 题）

| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `rare_0123` | `rare_polyfunc` | **FALSE_NEGATIVE** | 2,4,6-tris(prop-2-enoxy)-1,3,5-triazine + 2-phenylethyl formate + prop-2-enyl carbonochloridate + (3E)-3-(dimethylcarbamoylimino)-1,1-dimethylurea + 2-[2-(2-acetyloxyethoxy)ethoxy]ethyl acetate + dichloro(ethyl)alumane (neat, 311.75K) | 不反应 / - /  | Acyl halide + amine forms amide + HX salt |
