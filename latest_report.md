# Carbene 自动化题海巡检报告 (`run_20270101_234843`)

- **模式**：`full-stack` | **Seed**：`491289` | **Rust GEM CLI**：`已连接`
- **总题数**：`200` | **已裁决**：`166` | **待定期精审 (UNCOVERED)**：`34`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **39.2%** (65/166) |  (-1.9% ↓) |
| L0 零硬不变量违背率 | **95.0%** (190/200) |  (持平) |
| 顺序对称率 (A+B = B+A) | **95.0%** |  (持平) |
| TIER1/2 失败数 | **101** |  (+5.00 ↑) |
| 黄金集 (Golden) 召回 / 阴性拦截 | **11.1%** / **93.8%** | 总计 43 题 |

## 2. 六大分桶表现

| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `positive_perturb` | 40 | 5 | 35 | 0 | 12.5% |
| `metamorphic` | 30 | 9 | 21 | 0 | 30.0% |
| `catalytic` | 40 | 10 | 30 | 0 | 25.0% |
| `explicit_negative` | 40 | 40 | 0 | 0 | 100.0% |
| `rare_polyfunc` | 30 | 0 | 0 | 30 | - |
| `inorganic_redox` | 20 | 1 | 15 | 4 | 6.2% |

## 3. 模块故障归因排行（Pareto Top-5）

| 疑似模块 | 根因标签 | 命中题数 |
| :--- | :--- | ---: |
| `Stage2_Rule` | `missed_catalytic` | 30 |
| `Stage1_Gate` | `reactant_order_asymmetry` | 10 |
| `Stage2_Rule` | `missed_acid_base` | 6 |
| `Stage2_Rule` | `missed_hydride_quench` | 5 |
| `Stage2_Rule` | `missed_inorganic_redox_fast` | 4 |

## 4. 典型错题样本（最多 15 题）

| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `pos_0082` | `positive_perturb` | **ENGINEERING_BUG** | 间氯过氧苯甲酸 + 氢化铝锂 + 甲苯 (anhydrous_thf, 298.15K) | 反应 / - / C7H7ClO3 | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `pos_0089` | `positive_perturb` | **ENGINEERING_BUG** | 硝酸银 + 氯化钠 + 甲苯 (water, 298.15K) | 不反应 / - /  | fwd=(none, reacted=false) vs rev=(none, reacted=true) |
| `pos_0098` | `positive_perturb` | **ENGINEERING_BUG** | 丙烯 + 液溴 + 氯化钠 (ccl4, 298.15K) | 反应 / - / C3H6Br2 | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `pos_0109` | `positive_perturb` | **ENGINEERING_BUG** | 间氯过氧苯甲酸 + 氢化铝锂 (anhydrous_thf, 298.15K) | 反应 / - / C7H7ClO3 | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `meta_0179` | `metamorphic` | **ENGINEERING_BUG** | 苯甲醛 + 氢化铝锂 (anhydrous_thf, 273.15K) | 反应 / - / C7H8O | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `meta_0180` | `metamorphic` | **ENGINEERING_BUG** | 苯甲醛 + 氢化铝锂 (water, 298.15K) | 反应 / - / C7H8O | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `meta_0189` | `metamorphic` | **ENGINEERING_BUG** | 苯甲醛 + 氢化铝锂 (anhydrous_thf, 273.15K) | 反应 / - / C7H8O | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `meta_0190` | `metamorphic` | **ENGINEERING_BUG** | 苯甲醛 + 氢化铝锂 (water, 298.15K) | 反应 / - / C7H8O | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `meta_0199` | `metamorphic` | **ENGINEERING_BUG** | 苯甲醛 + 氢化铝锂 (anhydrous_thf, 273.15K) | 反应 / - / C7H8O | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `meta_0200` | `metamorphic` | **ENGINEERING_BUG** | 苯甲醛 + 氢化铝锂 (water, 298.15K) | 反应 / - / C7H8O | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `cat_0001` | `catalytic` | **FALSE_NEGATIVE** | 过氧化氢 + 二氧化锰 (water, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0002` | `catalytic` | **FALSE_NEGATIVE** | 苯甲醇 + 二氧化锰 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0003` | `catalytic` | **FALSE_NEGATIVE** | 4-氨基苯甲醇 + 二氧化锰 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0004` | `catalytic` | **FALSE_NEGATIVE** | 二氧化锰 + 肉桂醇 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0005` | `catalytic` | **FALSE_NEGATIVE** | 三溴化铁 + 苯 + 液溴 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
