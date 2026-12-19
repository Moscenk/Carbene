# Carbene 自动化题海巡检报告 (`run_20261219_021738`)

- **模式**：`full-stack` | **Seed**：`435615` | **Rust GEM CLI**：`已连接`
- **总题数**：`200` | **已裁决**：`167` | **待定期精审 (UNCOVERED)**：`33`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **98.8%** (165/167) |  (-1.2% ↓) |
| L0 零硬不变量违背率 | **99.5%** (199/200) |  (-0.5% ↓) |
| 顺序对称率 (A+B = B+A) | **99.5%** |  (-0.5% ↓) |
| TIER1/2 失败数 | **2** |  (+2.00 ↑) |
| 黄金集 (Golden) 召回 / 阴性拦截 | **100.0%** / **100.0%** | 总计 43 题 |

## 2. 六大分桶表现

| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `rare_polyfunc` | 30 | 0 | 2 | 28 | 0.0% |
| `catalytic` | 40 | 40 | 0 | 0 | 100.0% |
| `explicit_negative` | 40 | 40 | 0 | 0 | 100.0% |
| `positive_perturb` | 40 | 40 | 0 | 0 | 100.0% |
| `inorganic_redox` | 20 | 15 | 0 | 5 | 100.0% |
| `metamorphic` | 30 | 30 | 0 | 0 | 100.0% |

## 3. 模块故障归因排行（Pareto Top-5）

| 疑似模块 | 根因标签 | 命中题数 |
| :--- | :--- | ---: |
| `Stage1_Gate` | `reactant_order_asymmetry` | 1 |
| `Stage2_Rule` | `cameo_missed_react_exotherm` | 1 |

## 4. 典型错题样本（最多 15 题）

| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `rare_0145` | `rare_polyfunc` | **ENGINEERING_BUG** | phenoxyboronic acid + 三碘甲烷 + [hydroxy(phosphono)methyl]phosphonic acid + 3-[butan-2-ylsulfanyl(ethoxy)phosphoryl]-1,3-thiazolidin-2-one + (E)-3-(1H-indol-3-yl)prop-2-enoic acid + trihydroxy(sulfanylidene)-lambda5-phosphane (anhydrous_thf, 458.25K) | 反应 / - / C12H13NO8P2,H2O | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `rare_0122` | `rare_polyfunc` | **FALSE_NEGATIVE** | dibenzo-p-dioxin + 1-nitrosopyrrolidine + butanoyl butanoate (toluene, 356.51K) | 不反应 / - /  | Acid anhydride acylates primary/secondary amine |
