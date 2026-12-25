# Carbene 自动化题海巡检报告 (`run_20261225_195600`)

- **模式**：`full-stack` | **Seed**：`526151` | **Rust GEM CLI**：`已连接`
- **总题数**：`200` | **已裁决**：`162` | **待定期精审 (UNCOVERED)**：`38`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **99.4%** (161/162) |  (持平) |
| L0 零硬不变量违背率 | **99.5%** (199/200) |  (-0.5% ↓) |
| 顺序对称率 (A+B = B+A) | **99.5%** |  (-0.5% ↓) |
| TIER1/2 失败数 | **1** |  (持平) |
| 黄金集 (Golden) 召回 / 阴性拦截 | **100.0%** / **100.0%** | 总计 43 题 |

## 2. 六大分桶表现

| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `rare_polyfunc` | 30 | 0 | 1 | 29 | 0.0% |
| `catalytic` | 40 | 40 | 0 | 0 | 100.0% |
| `explicit_negative` | 40 | 40 | 0 | 0 | 100.0% |
| `positive_perturb` | 40 | 40 | 0 | 0 | 100.0% |
| `inorganic_redox` | 20 | 11 | 0 | 9 | 100.0% |
| `metamorphic` | 30 | 30 | 0 | 0 | 100.0% |

## 3. 模块故障归因排行（Pareto Top-5）

| 疑似模块 | 根因标签 | 命中题数 |
| :--- | :--- | ---: |
| `Stage1_Gate` | `reactant_order_asymmetry` | 1 |

## 4. 典型错题样本（最多 15 题）

| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `rare_0134` | `rare_polyfunc` | **ENGINEERING_BUG** | 2-(3-phenoxyphenyl)propanoic acid + [(2R)-2-[(1S)-1,2-dihydroxyethyl]-3-hydroxy-5-oxo-2H-furan-4-yl] dihydrogen phosphate + 1H-pyridine-2-thione + bis(2-hydroxyethyl)carbamodithioic acid (dmf, 458.14K) | 反应 / - / C20H23NO4S2,H2O | fwd=(none, reacted=true) vs rev=(bronsted_acid_base, reacted=true) |
