# Carbene 自动化题海巡检报告 (`run_20261227_085950`)

- **模式**：`full-stack` | **Seed**：`393652` | **Rust GEM CLI**：`已连接`
- **总题数**：`200` | **已裁决**：`162` | **待定期精审 (UNCOVERED)**：`38`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **98.8%** (160/162) |  (-1.2% ↓) |
| L0 零硬不变量违背率 | **99.0%** (198/200) |  (-1.0% ↓) |
| 顺序对称率 (A+B = B+A) | **99.0%** |  (-1.0% ↓) |
| TIER1/2 失败数 | **2** |  (+2.00 ↑) |
| 黄金集 (Golden) 召回 / 阴性拦截 | **100.0%** / **93.8%** | 总计 43 题 |

## 2. 六大分桶表现

| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `rare_polyfunc` | 30 | 0 | 2 | 28 | 0.0% |
| `catalytic` | 40 | 40 | 0 | 0 | 100.0% |
| `explicit_negative` | 40 | 40 | 0 | 0 | 100.0% |
| `positive_perturb` | 40 | 40 | 0 | 0 | 100.0% |
| `inorganic_redox` | 20 | 10 | 0 | 10 | 100.0% |
| `metamorphic` | 30 | 30 | 0 | 0 | 100.0% |

## 3. 模块故障归因排行（Pareto Top-5）

| 疑似模块 | 根因标签 | 命中题数 |
| :--- | :--- | ---: |
| `Stage1_Gate` | `reactant_order_asymmetry` | 2 |

## 4. 典型错题样本（最多 15 题）

| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `rare_0121` | `rare_polyfunc` | **ENGINEERING_BUG** | N,N-二甲基乙酰胺 + 2-hydroxyethyl dodecanoate + 3-(4-methylphenyl)sulfonylprop-2-enenitrile + 苯乙酸 (toluene, 362.5K) | 不反应 / - /  | fwd=(none, reacted=false) vs rev=(none, reacted=true) |
| `rare_0143` | `rare_polyfunc` | **ENGINEERING_BUG** | 2-chloroethylphosphonic acid + butoxycarbonyloxy butyl carbonate + 2-benzamidobenzoic acid + 4-methyl-2-phenyl-1,3-dioxolane + (E)-3-(3-hydroxyphenyl)prop-2-enoic acid (anhydrous_thf, 445.17K) | 不反应 / - /  | fwd=(none, reacted=false) vs rev=(none, reacted=true) |
