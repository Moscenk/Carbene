# Carbene 自动化题海巡检报告 (`run_20261226_001414`)

- **模式**：`full-stack` | **Seed**：`339793` | **Rust GEM CLI**：`已连接`
- **总题数**：`200` | **已裁决**：`164` | **待定期精审 (UNCOVERED)**：`36`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **99.4%** (163/164) |  (持平) |
| L0 零硬不变量违背率 | **100.0%** (200/200) |  (+0.5% ↑) |
| 顺序对称率 (A+B = B+A) | **100.0%** |  (+0.5% ↑) |
| TIER1/2 失败数 | **1** |  (持平) |
| 黄金集 (Golden) 召回 / 阴性拦截 | **100.0%** / **100.0%** | 总计 43 题 |

## 2. 六大分桶表现

| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `catalytic` | 40 | 40 | 0 | 0 | 100.0% |
| `explicit_negative` | 40 | 40 | 0 | 0 | 100.0% |
| `positive_perturb` | 40 | 40 | 0 | 0 | 100.0% |
| `rare_polyfunc` | 30 | 0 | 0 | 30 | - |
| `inorganic_redox` | 20 | 13 | 1 | 6 | 92.9% |
| `metamorphic` | 30 | 30 | 0 | 0 | 100.0% |

## 3. 模块故障归因排行（Pareto Top-5）

| 疑似模块 | 根因标签 | 命中题数 |
| :--- | :--- | ---: |
| `Stage2_Rule` | `periodic_missed_inorganic_salt+strong_acid|solv:neat|T:a` | 1 |

## 4. 典型错题样本（最多 15 题）

| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `inorg_0162` | `inorganic_redox` | **FALSE_NEGATIVE** | 氯化氢 + 氯化钡 (neat, 303.8K) | 不反应 / - /  | BaCl2 + concentrated H2SO4 undergoes metathesis to insoluble BaSO4(s) + HCl(g) |
