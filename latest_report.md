# Carbene 自动化题海巡检报告 (`run_20261222_090206`)

- **模式**：`full-stack` | **Seed**：`382267` | **Rust GEM CLI**：`已连接`
- **总题数**：`200` | **已裁决**：`164` | **待定期精审 (UNCOVERED)**：`36`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **99.4%** (163/164) |  (持平) |
| L0 零硬不变量违背率 | **99.5%** (199/200) |  (持平) |
| 顺序对称率 (A+B = B+A) | **99.5%** |  (持平) |
| TIER1/2 失败数 | **1** |  (持平) |
| 黄金集 (Golden) 召回 / 阴性拦截 | **100.0%** / **100.0%** | 总计 43 题 |

## 2. 六大分桶表现

| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `rare_polyfunc` | 30 | 0 | 1 | 29 | 0.0% |
| `catalytic` | 40 | 40 | 0 | 0 | 100.0% |
| `explicit_negative` | 40 | 40 | 0 | 0 | 100.0% |
| `positive_perturb` | 40 | 40 | 0 | 0 | 100.0% |
| `inorganic_redox` | 20 | 13 | 0 | 7 | 100.0% |
| `metamorphic` | 30 | 30 | 0 | 0 | 100.0% |

## 3. 模块故障归因排行（Pareto Top-5）

| 疑似模块 | 根因标签 | 命中题数 |
| :--- | :--- | ---: |
| `Stage1_Gate` | `reactant_order_asymmetry` | 1 |

## 4. 典型错题样本（最多 15 题）

| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `rare_0142` | `rare_polyfunc` | **ENGINEERING_BUG** | 2-(2-hydroxyphenyl)acetic acid + 1,2-diphenylhydrazine + 8-methylnonyl 2-methylprop-2-enoate + but-2-ynedioic acid + 2-hydroxy-1-phenylethanone + 2-methylpentan-1-ol (dmf, 353.43K) | 反应 / - / C10H14O4,H2O | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
