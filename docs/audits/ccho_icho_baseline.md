# Carbene Full-Stack Reaction Audit (Seed `20270101`)

- **Generated**: 2027-01-01T09:25:22.590Z
- **Source**: `benchmarks/ccho_icho_20y.jsonl`
- **Sampled**: 60 · **Evaluated**: 60 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 1.8s · **Latency**: mean=29 ms, p50=11 ms, p95=67 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 78.3% (47/60) |
| Product Formula Hit | 70.0% (42/60) |
| Exact Canonical SMILES Hit | 63.3% (38/60) |
| Atom/Charge Conservation (no mismatch) | 73.3% (44/60) |
| ΔG Thermo Plausibility | 78.3% (47/60) |
| Mechanism Label Sanity | 78.3% (47/60) |
| Solvent Advisor Sanity | 100.0% (60/60) |
| 2D Rendering/Coords Sanity | 100.0% (60/60) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `CChO-Dev` | 40 | 75.0% | 67.5% | 62.5% | 100.0% | 100.0% |
| `IChO-Heldout` | 20 | 85.0% | 75.0% | 65.0% | 100.0% | 100.0% |

## Breakdown by RxnINSIGHT Reaction Class

| Class | N | Matched | Formula Hit | Exact SMILES | Solvent OK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Carbonyl | 16 | 93.8% | 75.0% | 75.0% | 100.0% |
| Substitution | 9 | 77.8% | 77.8% | 66.7% | 100.0% |
| Pericyclic | 8 | 50.0% | 50.0% | 37.5% | 100.0% |
| Inorganic_Redox | 7 | 42.9% | 42.9% | 14.3% | 100.0% |
| Addition | 6 | 83.3% | 83.3% | 83.3% | 100.0% |
| Redox_Organic | 6 | 100.0% | 66.7% | 66.7% | 100.0% |
| Aromatic | 4 | 100.0% | 100.0% | 100.0% | 100.0% |
| CrossCoupling | 3 | 100.0% | 100.0% | 100.0% | 100.0% |
| Rearrangement | 1 | 0.0% | 0.0% | 0.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `no_prediction` | 13 | 21.7% |
| `product_miss` | 5 | 8.3% |
| `isomer_miss` | 4 | 6.7% |
| `unbalanced_atoms_charge` | 3 | 5.0% |
| `stoich_diff` | 1 | 1.7% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 3 | `CChO-Dev:3` | `c1ccoc1 + O=C1OC(=O)C=C1` | `C8H6O4` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 5 | `CChO-Dev:5` | `C=CCOc1ccccc1` | `C9H10O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 6 | `CChO-Dev:6` | `[N-]=[N+]=Nc1ccccc1 + C#Cc1ccccc1` | `C14H11N3` | `` | 未命中高确定度自发路径 | — | `toluene` | no_prediction |
| 10 | `CChO-Dev:10` | `O=Cc1ccccc1 + CC(=O)C + [OH-]` | `C10H10O` | `C6H12O2` | Aldol 羟醛缩合（2 CC(=O)C → C6H12O2） | 43 | `dmf` | product_miss |
| 12 | `CChO-Dev:12` | `O=Cc1ccccc1 + C[Mg]Br` | `C8H10O` | `C8H9BrMgO` | 格氏试剂 1,2-亲核加成（O=Cc1ccccc1 + C[Mg | -135 | `anhydrous_thf` | product_miss |
| 14 | `CChO-Dev:14` | `CC(=O)O + CCO + [H+]` | `C4H8O2 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `dmf` | no_prediction |
| 20 | `CChO-Dev:20` | `O=[N+]([O-])c1ccc(Cl)c([N+](=O)[O-])c1 + Nc1ccccc1` | `C12H9N3O4 + ClH` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 22 | `CChO-Dev:22` | `CC1(C)CO1 + CO + [H+]` | `C5H12O2` | `C5H12O2` | 环氧化物亲核开环（C4H8O + CH4O → β-O-醇） | -75 | `water` | isomer_miss |
| 26 | `CChO-Dev:26` | `CC(C)=C + O + [H+]` | `C4H10O` | `` | 未命中确定基元反应（超出适用域） | — | `dmf` | no_prediction |
| 30 | `CChO-Dev:30` | `CC(=O)c1ccccc1 + [BH4-]` | `C8H10O` | `C8H12BO` | 羰基氢负离子还原（CC(=O)c1ccccc1 + [BH4-] | -110 | `dmf` | product_miss |
| 31 | `CChO-Dev:31` | `O=[N+]([O-])c1ccccc1 + [H][H] + [Pd]` | `C6H7N + H2O` | `C6H7N + H2O + H2O` | 催化硝基还原（C6H5NO2 + 3 H₂ → C6H7N +  | -185 | `dmf` | stoich_diff:4 |
| 34 | `CChO-Dev:34` | `ON=C1CCCCC1 + [H+]` | `C6H11NO` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 35 | `CChO-Dev:35` | `Brc1ccccc1 + OB(O)c1ccccc1 + [Pd] + O=C([O-])[O-]` | `C12H10` | `C12H10 + BH3O3` | Suzuki–Miyaura 交叉偶联（Brc1ccccc1 + | -82 | `dmf` | unbalanced_atoms_charge:5 |
| 37 | `CChO-Dev:37` | `II + O=S(=O)([O-])[S-]` | `I + O6S3` | `` | 全局元素与电荷守恒门控拦截 | — | `water` | no_prediction |
| 38 | `CChO-Dev:38` | `ClCl + [OH-]` | `Cl + ClO + H2O` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
| 39 | `CChO-Dev:39` | `[Al] + [OH-] + O` | `AlH4O4 + H2` | `H2` | 两性金属碱溶制氢（Al + OH⁻ + H₂O → 含氧阴离子  | -210 | `water` | isomer_miss, unbalanced_atoms_charge:3 |
| 40 | `CChO-Dev:40` | `O=[Mn](=O)(=O)[O-] + [Fe+2] + [H+]` | `Mn + Fe + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 41 | `IChO-Heldout:41` | `c1ccc2cc3ccccc3cc2c1 + O=C1OC(=O)C=C1` | `C18H12O3` | `` | 未命中高确定度自发路径 | — | `toluene` | no_prediction |
| 42 | `IChO-Heldout:42` | `C=C(C)C=C + CC(=O)C=C` | `C9H14O` | `C9H14O` | Diels–Alder [4+2] 环加成（C=C(C)C=C  | -92 | `toluene` | isomer_miss |
| 44 | `IChO-Heldout:44` | `COC(=O)c1ccc(Cl)cc1 + [OH-]` | `C7H4ClO2 + CH4O` | `C8H8O3 + Cl` | 芳香亲核取代 SₙAr（COC(=O)c1ccc(Cl)cc1  | -30 | `dmf` | product_miss |
| 50 | `IChO-Heldout:50` | `Fc1ccc([N+](=O)[O-])cc1 + C1CCNCC1` | `C11H14N2O2 + FH` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 55 | `IChO-Heldout:55` | `O=Cc1ccc([N+](=O)[O-])cc1 + [BH4-]` | `C7H7NO3` | `C7H9BNO3` | 羰基氢负离子还原（O=Cc1ccc([N+](=O)[O-])c | -110 | `dmf` | product_miss |
| 57 | `IChO-Heldout:57` | `COc1ccc(Br)cc1 + OB(O)c1ccc(F)cc1 + [Pd] + O=C([O-])[O-]` | `C13H11FO` | `C13H11FO + BH3O3` | Suzuki–Miyaura 交叉偶联（COc1ccc(Br)c | -82 | `dmf` | unbalanced_atoms_charge:5 |
| 58 | `IChO-Heldout:58` | `O=[Cr](=O)([O-])O[Cr](=O)(=O)[O-] + [Fe+2] + [H+]` | `Cr + Fe + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 59 | `IChO-Heldout:59` | `[Ag+] + [O-][N+](=O)[O-] + [Na+] + [Cl-]` | `AgCl + Na + NO3` | `AgCl` | 离子复分解沉淀（Ag+ + Cl- → AgCl↓ (白色沉淀) | -48 | `water` | isomer_miss |
