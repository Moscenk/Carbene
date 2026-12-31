# Carbene 自动化题海巡检报告 (`run_20261231_195803`)

- **模式**：`full-stack` | **Seed**：`55348` | **Rust GEM CLI**：`已连接`
- **总题数**：`50` | **已裁决**：`43` | **待定期精审 (UNCOVERED)**：`7`

## 1. 核心记分卡（对比上轮）

| 指标 | 本轮表现 | 趋势 |
| :--- | ---: | :--- |
| 已裁决通过率 | **39.5%** (17/43) |  (-59.9% ↓) |
| L0 零硬不变量违背率 | **94.0%** (47/50) |  (-6.0% ↓) |
| 顺序对称率 (A+B = B+A) | **94.0%** |  (-6.0% ↓) |
| TIER1/2 失败数 | **26** |  (+25.00 ↑) |
| 黄金集 (Golden) 召回 / 阴性拦截 | **11.1%** / **93.8%** | 总计 43 题 |

## 2. 六大分桶表现

| 分桶 | 题数 | PASS | FAIL / L0_BUG | UNCOVERED | 通过率（已裁决） |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `positive_perturb` | 10 | 1 | 9 | 0 | 10.0% |
| `rare_polyfunc` | 8 | 0 | 1 | 7 | 0.0% |
| `catalytic` | 10 | 2 | 8 | 0 | 20.0% |
| `explicit_negative` | 10 | 10 | 0 | 0 | 100.0% |
| `inorganic_redox` | 5 | 1 | 4 | 0 | 20.0% |
| `metamorphic` | 7 | 3 | 4 | 0 | 42.9% |

## 3. 模块故障归因排行（Pareto Top-5）

| 疑似模块 | 根因标签 | 命中题数 |
| :--- | :--- | ---: |
| `Stage2_Rule` | `missed_catalytic` | 8 |
| `Stage2_Rule` | `missed_inorganic_redox` | 4 |
| `Stage1_Gate` | `reactant_order_asymmetry` | 3 |
| `Stage2_Rule` | `missed_hydride_quench` | 2 |
| `Stage2_Rule` | `missed_inorganic_redox_fast` | 2 |

## 4. 典型错题样本（最多 15 题）

| Case ID | 分桶 | 判定 | 反应物 & 条件 | Carbene 输出 | 期望 / 原因 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `pos_0022` | `positive_perturb` | **ENGINEERING_BUG** | 间氯过氧苯甲酸 + 氢化铝锂 + 氯化钠 (anhydrous_thf, 298.15K) | 反应 / - / C7H7ClO3 | fwd=(none, reacted=true) vs rev=(none, reacted=false) |
| `pos_0029` | `positive_perturb` | **ENGINEERING_BUG** | 硝酸银 + 氯化钠 + 甲苯 (water, 298.15K) | 不反应 / - /  | fwd=(none, reacted=false) vs rev=(none, reacted=true) |
| `rare_0031` | `rare_polyfunc` | **ENGINEERING_BUG** | 3-chlorobenzaldehyde + methyl 2-benzoylbenzoate + 果糖-6-磷酸 + 异氰酸甲酯 (dmf, 437.19K) | 反应 / acetal_ketal_protection / C21H23O11P,H2O | fwd=(acetal_ketal_protection, reacted=true) vs rev=(none, reacted=false) |
| `cat_0001` | `catalytic` | **FALSE_NEGATIVE** | 二氧化锰 + 过氧化氢 (water, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0002` | `catalytic` | **FALSE_NEGATIVE** | 二氧化锰 + 苯甲醇 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0003` | `catalytic` | **FALSE_NEGATIVE** | 4-氨基苯甲醇 + 二氧化锰 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0004` | `catalytic` | **FALSE_NEGATIVE** | 二氧化锰 + 肉桂醇 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0005` | `catalytic` | **FALSE_NEGATIVE** | 三溴化铁 + 液溴 + 苯 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0007` | `catalytic` | **FALSE_NEGATIVE** | 乙酸酐 + 苯酚 + DMAP (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0009` | `catalytic` | **FALSE_NEGATIVE** | 过氧化氢 + 二氧化锰 (water, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `cat_0010` | `catalytic` | **FALSE_NEGATIVE** | 二氧化锰 + 苯甲醇 (dcm, 298.15K) | 不反应 / - /  | Should react (catalytic) |
| `pos_0021` | `positive_perturb` | **FALSE_NEGATIVE** | 甲苯 + 浓硫酸 (neat, 298.15K) | 不反应 / - /  | Should react (aromatic_sulfonation) |
| `pos_0023` | `positive_perturb` | **FALSE_NEGATIVE** | 三氟乙酸 + 二异丁基氢化铝 (neat, 298.15K) | 不反应 / - /  | Should react (hydride_quench) |
| `pos_0024` | `positive_perturb` | **FALSE_NEGATIVE** | 苯酚 + 二异丁基氢化铝 (toluene, 298.15K) | 不反应 / - /  | Should react (hydride_quench) |
| `pos_0025` | `positive_perturb` | **FALSE_NEGATIVE** | 三氟乙酸 + 硫氰酸钾 (neat, 298.15K) | 不反应 / - /  | Should react (acid_base) |
