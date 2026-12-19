# Carbene 自动化题海巡检报告 (`run_20261219_221544`)

- **模式**：`full-stack` | **Seed**：`996429` | **Rust GEM CLI**：`已连接`
- **总题数**：`200` | **已裁决**：`164` | **待定期精审 (UNCOVERED)**：`36`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **99.4%** (163/164) |  (-0.6% ↓) |
| L0 零硬不变量违背率 | **99.5%** (199/200) |  (-0.5% ↓) |
| 顺序对称率 (A+B = B+A) | **99.5%** |  (-0.5% ↓) |
| TIER1/2 失败数 | **1** |  (+1.00 ↑) |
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
| `rare_0130` | `rare_polyfunc` | **ENGINEERING_BUG** | octane-1,2-diol + 4-phenyldiazenylbenzene-1,3-diol + [(Z)-tetradec-9-enyl] acetate + (2S)-2-amino-3-(4-phosphonooxyphenyl)propanoic acid + 酪胺 + 4-iodoaniline (toluene, 543.54K) | 反应 / bronsted_acid_base / C9H11NO6P,C8H12NO | fwd=(bronsted_acid_base, reacted=true) vs rev=(acid_base, reacted=true) |
