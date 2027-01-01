# Carbene 交接文档（Wave 5 完成 → 真实 CChO/IChO 真题盲测 & Wave 6）

> **生成时间**：2027-01-01  
> **项目根目录**：`D:\Carbene\project\carbene`（桌面端覆盖路径：`D:\Carbene\carbene.exe`）

## 1. 硬性工程红线（所有后续 Wave 必须严格遵守）

1. **零硬编码原则**：禁止任何**单分子硬编码**，也禁止**分子类别白名单硬编码**（如按化学式列表枚举溶剂/碱/试剂）。所有判据必须基于图拓扑、连续电子/位阻/pKa/E° 物理量或通用机理算子。
2. **Rust 生产代码零 `.unwrap()`**，每次改动后必须通过：
   - `cargo test -p chem-core --lib -- --test-threads=4`
   - `node scripts/build-wasm.mjs`
   - `node scripts/audit-architecture-guards.mjs`（必须 `ARCH_GUARD: PASS (0 errors, 0 migration targets)`）
3. **绝对诚实与可追溯**：
   - 之前的 `benchmarks/ccho_icho_20y.jsonl`（60 → 200 题）是**人工编写的竞赛风格测试集**，并非历年真题原卷。已在 `wave_progress_ledger.json` 中更正标注为 `Synthetic-Olympiad-Style`，绝不得再称为真实历年真题。
   - 随本交接文档附带的 `real_ccho_icho_exams.jsonl`（69 题）中**每一条反应**均来自联网核验的官方真题 PDF，附带 `examYear`、`examName`、`problemNo`、`officialEquation`、`rxnSmiles` 与原始 `sourceUrl`。
4. **长期进度账本**：每完成一轮 Wave 盲测，追加更新 `docs/audits/wave_progress_ledger.json` 和 `docs/audits/wave_progress_ledger.md`，供后续绘制带每次改进说明的可视化图表。
5. **桌面端发布**：发布桌面版时重新构建并覆盖 `D:\Carbene\carbene.exe`。（注：目前 `D:\Carbene\carbene.exe` 仍为 Wave 4 v4 版本，Wave 5 仅构建了 WASM，尚未重编 `.exe`。）

## 2. 当前代码与指标状态（Wave 5 结束）

- **Rust 单测**：`148 passed; 0 failed`
- **架构守卫**：`ARCH_GUARD: PASS (0 errors, 0 migration targets)`（`TS=37,671 < 38,000`，`Rust=70,764`，`0 .unwrap()`）
- **Wave 5 核心改动**：
  - `crates/chem-core/src/graph_rxn/ch_redox_inorganic.rs`：通用水溶液半反应 $E^\circ$ 耦合器（$\Delta E^\circ > 0.15\text{ V}$）、酸性氧化物 + 碱、亚硫酸盐酸化。
  - `crates/chem-core/src/graph_rxn/ch_catalysis_general.rs`：Channel K（腈还原、炔烃完全加氢）、Channel K2（Pd 催化 Heck / Sonogashira 偶联）。
  - `crates/chem-core/src/graph_rxn/ch_organic_functional.rs`：清除 `is_base_promoter` 公式白名单；下调杂芳环 SNAr 阈值；新增 `run_wave5_general_organic`（磺酸酯 SN2、Arbuzov、硫醚过氧化氢氧化、酯氨解、环氧化物 + HX、Pinacol 重排、醇脱水、Knoevenagel、缩醛、FC 烷基化）。
  - `crates/chem-core/src/graph_rxn/mod.rs`：更新 `kind_priority`。
- **USPTO-200 盲测进展（固定 `seed=20270104`）**：
  - Wave 4 v1：`57.0% Matched / 22.0% FormulaHit / 18.0% ExactSMILES / 0 unbalanced`
  - Wave 4 v4：`60.0% Matched / 25.0% FormulaHit / 20.5% ExactSMILES / 0 unbalanced`
  - **Wave 5**：**`65.5% Matched (131/200) / 28.5% FormulaHit (57/200) / 23.5% ExactSMILES (47/200) / 0 unbalanced / 0 crashes / 78ms`**（报告：`docs/audits/wave5_200_audit.md` & `.csv`）

## 3. 真实官方真题库来源（69 题，`real_ccho_icho_exams.jsonl`）

1. **2015 第29届 CChO 初赛（22 题）**：`https://file.chemistry-olympiad.com/cn/2016/2016_round1_solution.pdf`
2. **2016 第30届 CChO 初赛（10 题）**：`http://18933226.s21d-18.faiusrd.com/0/ABUIABA9GAAgrZz65QUo-8y-qQE?f=%E7%AC%AC30%E5%B1%8A%EF%BC%882016%E5%B9%B48%E6%9C%8828%E6%97%A5%EF%BC%89%E4%B8%AD%E5%9B%BD%E5%8C%96%E5%AD%A6%E5%A5%A5%E6%9E%97%E5%8C%B9%E5%85%8B%EF%BC%88%E5%88%9D%E8%B5%9B%EF%BC%89%E8%AF%95%E9%A2%98%EF%BC%88PDF%E7%89%88%EF%BC%8C%E5%90%AB%E5%8F%82%E8%80%83%E7%AD%94%E6%A1%88%EF%BC%89.pdf&v=1555992109`
3. **2018 第32届 CChO 初赛（5 题）**：`https://cdn.zizzs.com/17164595180032012-2018%E5%B9%B4%E5%85%A8%E5%9B%BD%E4%B8%AD%E5%AD%A6%E7%94%9F%E5%8C%96%E5%AD%A6%E7%AB%9E%E8%B5%9B%EF%BC%88%E5%88%9D%E8%B5%9B%EF%BC%89%E7%9C%9F%E9%A2%98%E5%8F%8A%E7%AD%94%E6%A1%88.pdf`
4. **2019 第33届 CChO 决赛（3 题）**：`https://cdn.zizzs.com/17164586016062019%E5%B9%B4%E7%AC%AC33%E5%B1%8A%E4%B8%AD%E5%9B%BD%E5%8C%96%E5%AD%A6%E5%A5%A5%E6%9E%97%E5%8C%B9%E5%85%8B%EF%BC%88%E5%86%B3%E8%B5%9B%EF%BC%89%E8%AF%95%E9%A2%98%E5%8F%8A%E7%AD%94%E6%A1%88.pdf`
5. **2020 第34届 CChO 初赛（8 题）**：`https://cdn.zizzs.com/1716200278246%E7%AC%AC34%E5%B1%8A%E4%B8%AD%E5%9B%BD%E5%8C%96%E5%AD%A6%E5%A5%A5%E6%9E%97%E5%8C%B9%E5%85%8B(%E5%88%9D%E8%B5%9B)%E8%AF%95%E9%A2%98%E5%92%8C%E5%8F%82%E8%80%83%E7%AD%94%E6%A1%88.pdf`
6. **2021 第35届 CChO 初赛（7 题）**：`https://cdn.zizzs.com/17161998410072021%E5%B9%B4%E7%AC%AC35%E5%B1%8A%E4%B8%AD%E5%9B%BD%E5%8C%96%E5%AD%A6%E5%A5%A5%E6%9E%97%E5%8C%B9%E5%85%8B%EF%BC%88%E5%88%9D%E8%B5%9B%EF%BC%89%E8%AF%95%E9%A2%98%E7%AD%94%E6%A1%88.pdf`
7. **2021 第35届 CChO 决赛一试（6 题）**：`https://cdn.zizzs.com/17171495005752021%E5%B9%B4%E7%AC%AC35%E5%B1%8A%E5%8C%96%E5%AD%A6%E5%86%B3%E8%B5%9B%E4%B8%80%E8%AF%95%E8%AF%95%E9%A2%98%E5%8F%8A%E7%AD%94%E6%A1%88%E6%B1%87%E6%80%BB.pdf`
8. **2016 48th IChO Tbilisi（7 题）**：`https://www.icho2021.org/pdf/IChO2016_theory_public.pdf`
9. **2019 51st IChO Paris（1 题）**：`https://www.icho2021.org/wp/wp-content/uploads/2021/01/IChO2019_TheoreticalTasks_official.pdf`

可继续扩充的已发现官方 PDF：
- `https://www.icho.sk/files/documents/competition-problems/volume%204%20-%20icho%2046-50.pdf`（46th–50th IChO 2014–2018）
- `https://www.icho.sk/files/documents/competition-problems/volume%202%20-%20icho%2021-40.pdf`（21st–40th IChO 1989–2008）
- `https://www.icho2021.org/pdf/Offical%20English%20version%20with%20Solution.pdf`（53rd IChO 2021 Japan 官方解答）

## 4. 新对话接手后立即执行的步骤

1. 将随附文件放入项目对应位置：
   - `real_ccho_icho_exams.jsonl.txt` 重命名为 `benchmarks/real_ccho_icho_exams.jsonl`
   - `wave_progress_ledger.json` 覆盖 `docs/audits/wave_progress_ledger.json`
   - `HANDOFF_REAL_OLYMP_WAVE6.md` 放入 `docs/audits/HANDOFF_REAL_OLYMP_WAVE6.md`
2. 立即跑真实历年真题盲测（Wave 5 基线）：
   ```powershell
   cd D:\Carbene\project\carbene
   node scripts/run-audit-uspto-full.mjs --file=benchmarks/real_ccho_icho_exams.jsonl --n=69 --seed=fixed-real-69
   Copy-Item docs/audits/uspto_wave1_audit.md docs/audits/real_ccho_icho_v1.md -Force
   Copy-Item docs/audits/uspto_wave1_audit.csv docs/audits/real_ccho_icho_v1.csv -Force
   git checkout -- docs/audits/uspto_wave1_audit.md docs/audits/uspto_wave1_audit.csv
   ```
3. 如实汇报真实真题盲测原始正确率与失败根因分布，追加写入 `docs/audits/wave_progress_ledger.json` 和 `.md`，并启动 Wave 6 通用物理/机理升级（同步验证 `real_ccho_icho_exams.jsonl` 与 `USPTO-200`）。
