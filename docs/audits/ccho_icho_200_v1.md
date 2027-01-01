# Carbene Full-Stack Reaction Audit (Seed `20270101`)

- **Generated**: 2027-01-01T10:11:30.362Z
- **Source**: `benchmarks/ccho_icho_20y.jsonl`
- **Sampled**: 200 · **Evaluated**: 200 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 3.3s · **Latency**: mean=15 ms, p50=8 ms, p95=44 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 83.0% (166/200) |
| Product Formula Hit | 75.5% (151/200) |
| Exact Canonical SMILES Hit | 75.0% (150/200) |
| Atom/Charge Conservation (no mismatch) | 75.5% (151/200) |
| ΔG Thermo Plausibility | 83.0% (166/200) |
| Mechanism Label Sanity | 83.0% (166/200) |
| Solvent Advisor Sanity | 100.0% (200/200) |
| 2D Rendering/Coords Sanity | 100.0% (200/200) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `CChO-Dev` | 151 | 78.8% | 70.9% | 70.9% | 100.0% | 100.0% |
| `IChO-Heldout` | 49 | 95.9% | 89.8% | 87.8% | 100.0% | 100.0% |

## Breakdown by RxnINSIGHT Reaction Class

| Class | N | Matched | Formula Hit | Exact SMILES | Solvent OK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Carbonyl | 44 | 88.6% | 77.3% | 77.3% | 100.0% |
| Substitution | 24 | 91.7% | 87.5% | 87.5% | 100.0% |
| Inorganic_Redox | 24 | 58.3% | 58.3% | 54.2% | 100.0% |
| Aromatic | 18 | 83.3% | 83.3% | 83.3% | 100.0% |
| Pericyclic | 17 | 94.1% | 94.1% | 94.1% | 100.0% |
| Redox_Organic | 17 | 82.4% | 52.9% | 52.9% | 100.0% |
| Addition | 13 | 100.0% | 92.3% | 92.3% | 100.0% |
| Inorganic_AcidBase | 11 | 81.8% | 72.7% | 72.7% | 100.0% |
| Rearrangement | 10 | 70.0% | 60.0% | 60.0% | 100.0% |
| CrossCoupling | 10 | 70.0% | 70.0% | 70.0% | 100.0% |
| Elimination | 4 | 75.0% | 75.0% | 75.0% | 100.0% |
| Heterocycle | 4 | 75.0% | 75.0% | 75.0% | 100.0% |
| Inorganic_Hydrolysis | 3 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic_Precipitation | 1 | 100.0% | 0.0% | 0.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `no_prediction` | 34 | 17.0% |
| `unbalanced_atoms_charge` | 15 | 7.5% |
| `product_miss` | 15 | 7.5% |
| `stoich_diff` | 5 | 2.5% |
| `isomer_miss` | 1 | 0.5% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 9 | `CChO-Dev:9` | `CC=O + CC=O + [OH-]` | `C4H8O2` | `C4H8O2` | Aldol 羟醛缩合（C2H4O + C2H4O） | -18 | `dmf` | unbalanced_atoms_charge:2 |
| 10 | `CChO-Dev:10` | `O=Cc1ccccc1 + CC(=O)C + [OH-]` | `C10H10O` | `C10H10O + H2O` | Aldol 羟醛缩合（C7H6O + C3H6O） | -38 | `dmf` | unbalanced_atoms_charge:2 |
| 12 | `CChO-Dev:12` | `O=Cc1ccccc1 + C[Mg]Br` | `C8H10O` | `C8H9BrMgO` | 格氏试剂 1,2-亲核加成（O=Cc1ccccc1 + C[Mg | -135 | `anhydrous_thf` | product_miss |
| 26 | `CChO-Dev:26` | `CC(C)=C + O + [H+]` | `C4H10O` | `C4H10O` | 烯烃水合加成（C4H8 + H₂O → C4H10O） | -45 | `dmf` | unbalanced_atoms_charge:1 |
| 30 | `CChO-Dev:30` | `CC(=O)c1ccccc1 + [BH4-]` | `C8H10O` | `C8H12BO` | 羰基氢负离子还原（CC(=O)c1ccccc1 + [BH4-] | -110 | `dmf` | product_miss |
| 31 | `CChO-Dev:31` | `O=[N+]([O-])c1ccccc1 + [H][H] + [Pd]` | `C6H7N + H2O` | `C6H7N + H2O + H2O` | 催化硝基还原（C6H5NO2 + 3 H₂ → C6H7N +  | -185 | `dmf` | stoich_diff:4 |
| 34 | `CChO-Dev:34` | `ON=C1CCCCC1 + [H+]` | `C6H11NO` | `C6H11NO` | 酸碱质子转移成盐（[H+] + ON=C1CCCCC1，ΔpKa | -95 | `dmf` | unbalanced_atoms_charge:1 |
| 39 | `CChO-Dev:39` | `[Al] + [OH-] + O` | `AlH4O4 + H2` | `AlH4O4 + H2` | 两性金属碱溶制氢（Al + OH⁻ + H₂O → [M(OH) | -210 | `water` | stoich_diff:8 |
| 40 | `CChO-Dev:40` | `O=[Mn](=O)(=O)[O-] + [Fe+2] + [H+]` | `Mn + Fe + H2O` | `Mn + Fe + H2O` | 酸性含氧金属酸根氧化还原（MnO4 + Fe + H⁺ → Mn | -355 | `water` | unbalanced_atoms_charge:4 |
| 55 | `IChO-Heldout:55` | `O=Cc1ccc([N+](=O)[O-])cc1 + [BH4-]` | `C7H7NO3` | `C7H9BNO3` | 羰基氢负离子还原（O=Cc1ccc([N+](=O)[O-])c | -110 | `dmf` | product_miss |
| 58 | `IChO-Heldout:58` | `O=[Cr](=O)([O-])O[Cr](=O)(=O)[O-] + [Fe+2] + [H+]` | `Cr + Fe + H2O` | `Cr + Fe + H2O` | 酸性含氧金属酸根氧化还原（Cr2O7 + Fe + H⁺ → C | -270 | `water` | unbalanced_atoms_charge:8 |
| 59 | `IChO-Heldout:59` | `[Ag+] + [O-][N+](=O)[O-] + [Na+] + [Cl-]` | `AgCl + Na + NO3` | `AgCl` | 离子复分解沉淀（Ag+ + Cl- → AgCl↓ (白色沉淀) | -48 | `water` | isomer_miss |
| 67 | `CChO-Dev:67` | `[O-][N+]#Cc1ccccc1 + C=Cc1ccccc1` | `C15H13NO` | `` | 未命中高确定度自发路径 | — | `toluene` | no_prediction |
| 69 | `CChO-Dev:69` | `C=CCC(C)C=C` | `C7H12` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `toluene` | no_prediction |
| 70 | `CChO-Dev:70` | `CC(=NO)c1ccccc1 + [H+]` | `C8H9NO` | `C8H9NO` | 酸碱质子转移成盐（[H+] + CC(=NO)c1ccccc1， | -95 | `dmf` | unbalanced_atoms_charge:1 |
| 71 | `CChO-Dev:71` | `CC(C)(O)C(C)(C)O + [H+]` | `C6H12O + H2O` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 72 | `CChO-Dev:72` | `NC(=O)c1ccccc1 + BrBr + [OH-]` | `C6H7N + CO3 + Br + H2O` | `Br + BrO + H2O` | 卤素碱性歧化反应（Br₂ + 2 OH⁻ → Br⁻ + BrO | -95 | `acetonitrile` | unbalanced_atoms_charge:2 |
| 73 | `CChO-Dev:73` | `O=C(c1ccccc1)C(=O)c1ccccc1 + [OH-]` | `C14H11O3` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 74 | `CChO-Dev:74` | `CC(=O)Oc1ccccc1 + Cl[Al](Cl)Cl` | `C8H8O2` | `C8H8AlCl3O2` | 路易斯酸碱配位加合（CC(=O)Oc1ccccc1 + Cl[A | -42 | `dcm` | product_miss |
| 77 | `IChO-Heldout:77` | `ON=C1CCCC1 + [H+]` | `C5H9NO` | `C5H9NO` | 酸碱质子转移成盐（[H+] + ON=C1CCCC1，ΔpKa  | -95 | `dmf` | unbalanced_atoms_charge:1 |
| 81 | `CChO-Dev:81` | `O=Cc1ccccc1 + COC(=O)CC(=O)OC + C1CCNCC1` | `C12H12O4 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `dcm` | no_prediction |
| 82 | `CChO-Dev:82` | `O=Cc1ccccc1 + N#CCC#N + C1CCNCC1` | `C10H6N2 + H2O` | `C10H8N2O` | 亲核加成（C7H6O → C3H2N2） | -5.2 | `dcm` | product_miss |
| 84 | `CChO-Dev:84` | `CCOC(=O)CC(=O)OCC + C=CC#N + CC[O-]` | `C10H15NO4` | `C12H18O7 + C2H6O` | Claisen 酯缩合（2 CCOC(=O)CC(=O)OCC  | -40 | `dmf` | product_miss |
| 85 | `CChO-Dev:85` | `O=Cc1ccccc1 + CC(=O)c1ccccc1 + [OH-]` | `C15H12O + H2O` | `C15H12O + H2O` | Aldol 羟醛缩合（C7H6O + C8H8O） | -38 | `dmf` | unbalanced_atoms_charge:2 |
| 86 | `CChO-Dev:86` | `O=Cc1ccc(Cl)cc1 + CC(=O)C + [OH-]` | `C10H9ClO + H2O` | `C10H9ClO + H2O` | Aldol 羟醛缩合（C7H5ClO + C3H6O） | -38 | `dmf` | unbalanced_atoms_charge:2 |
| 87 | `CChO-Dev:87` | `O=Cc1ccccc1 + O=Cc1ccccc1 + [OH-]` | `C7H5O2 + C7H8O` | `C7H7O2` | 前线轨道极性成键（HO HOMO #1 → C7H6O LUMO | -65 | `dmf` | product_miss |
| 92 | `CChO-Dev:92` | `O=Cc1ccccc1 + OCCO + [H+]` | `C9H10O2 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `dmf` | no_prediction |
| 94 | `CChO-Dev:94` | `COC(=O)c1ccccc1 + CN` | `C8H9NO + CH4O` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 97 | `CChO-Dev:97` | `Br[Mg]c1ccccc1 + O=C=O` | `C7H5O2 + Mg + Br` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 98 | `CChO-Dev:98` | `CCOP(OCC)OCC + BrCc1ccccc1` | `C11H17O3P + C2H5Br` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 100 | `IChO-Heldout:100` | `O=Cc1ccco1 + CC(=O)C + [OH-]` | `C8H8O2 + H2O` | `C8H8O2 + H2O` | Aldol 羟醛缩合（C5H4O2 + C3H6O） | -38 | `dmf` | unbalanced_atoms_charge:2 |
| 106 | `IChO-Heldout:106` | `COC(=O)CC(=O)OC + C=CC#N + C[O-]` | `C8H11NO4` | `C9H12O7 + CH4O` | Claisen 酯缩合（2 COC(=O)CC(=O)OC →  | -40 | `dmf` | product_miss |
| 110 | `CChO-Dev:110` | `CCOS(=O)(=O)c1ccc(C)cc1 + [C-]#N` | `C3H5N + C7H7O3S` | `C10H12NO3S` | 亲核加成（C9H12O3S → CN） | -5.2 | `dmf` | product_miss |
| 113 | `CChO-Dev:113` | `Clc1ccccn1 + C1CCNCC1` | `C11H17N + ClH` | `` | 物理混合溶剂（298 K 下无化学反应） | — | `dcm` | no_prediction |
| 117 | `CChO-Dev:117` | `CC1CO1 + Br` | `C3H7BrO` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 121 | `CChO-Dev:121` | `OC1CCCCC1 + [H+]` | `C6H10 + H2O` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 124 | `CChO-Dev:124` | `CC=C + BrBr + O` | `C3H7BrO + BrH` | `C3H6Br2` | 烯烃亲电加成（CC=C + BrBr） | -95 | `ccl4` | product_miss |
| 125 | `CChO-Dev:125` | `C1=CCCCC1 + O + [H+]` | `C6H12O` | `C6H12O` | 烯烃水合加成（C6H10 + H₂O → C6H12O） | -45 | `dmf` | unbalanced_atoms_charge:1 |
| 139 | `CChO-Dev:139` | `c1ccsc1 + BrBr` | `C4H3BrS + BrH` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 140 | `CChO-Dev:140` | `c1ccccc1 + O=S(=O)=O` | `C6H6O3S` | `` | 未命中高确定度自发路径 | — | `toluene` | no_prediction |
