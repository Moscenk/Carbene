# Carbene Full-Stack Reaction Audit (Seed `20270101`)

- **Generated**: 2027-01-01T10:18:51.696Z
- **Source**: `benchmarks/ccho_icho_20y.jsonl`
- **Sampled**: 200 · **Evaluated**: 200 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 2.0s · **Latency**: mean=10 ms, p50=6 ms, p95=25 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 95.5% (191/200) |
| Product Formula Hit | 90.0% (180/200) |
| Exact Canonical SMILES Hit | 89.5% (179/200) |
| Atom/Charge Conservation (no mismatch) | 81.5% (163/200) |
| ΔG Thermo Plausibility | 95.5% (191/200) |
| Mechanism Label Sanity | 95.5% (191/200) |
| Solvent Advisor Sanity | 100.0% (200/200) |
| 2D Rendering/Coords Sanity | 100.0% (200/200) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `CChO-Dev` | 151 | 94.7% | 89.4% | 89.4% | 100.0% | 100.0% |
| `IChO-Heldout` | 49 | 98.0% | 91.8% | 89.8% | 100.0% | 100.0% |

## Breakdown by RxnINSIGHT Reaction Class

| Class | N | Matched | Formula Hit | Exact SMILES | Solvent OK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Carbonyl | 44 | 97.7% | 88.6% | 88.6% | 100.0% |
| Substitution | 24 | 95.8% | 95.8% | 95.8% | 100.0% |
| Inorganic_Redox | 24 | 100.0% | 100.0% | 95.8% | 100.0% |
| Aromatic | 18 | 88.9% | 88.9% | 88.9% | 100.0% |
| Pericyclic | 17 | 94.1% | 94.1% | 94.1% | 100.0% |
| Redox_Organic | 17 | 94.1% | 70.6% | 70.6% | 100.0% |
| Addition | 13 | 100.0% | 92.3% | 92.3% | 100.0% |
| Inorganic_AcidBase | 11 | 100.0% | 100.0% | 100.0% | 100.0% |
| Rearrangement | 10 | 80.0% | 70.0% | 70.0% | 100.0% |
| CrossCoupling | 10 | 100.0% | 100.0% | 100.0% | 100.0% |
| Elimination | 4 | 100.0% | 100.0% | 100.0% | 100.0% |
| Heterocycle | 4 | 75.0% | 75.0% | 75.0% | 100.0% |
| Inorganic_Hydrolysis | 3 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic_Precipitation | 1 | 100.0% | 0.0% | 0.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `unbalanced_atoms_charge` | 28 | 14.0% |
| `stoich_diff` | 12 | 6.0% |
| `product_miss` | 11 | 5.5% |
| `no_prediction` | 9 | 4.5% |
| `isomer_miss` | 1 | 0.5% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 9 | `CChO-Dev:9` | `CC=O + CC=O + [OH-]` | `C4H8O2` | `C4H8O2` | Aldol 羟醛缩合（C2H4O + C2H4O） | -18 | `dmf` | unbalanced_atoms_charge:2 |
| 10 | `CChO-Dev:10` | `O=Cc1ccccc1 + CC(=O)C + [OH-]` | `C10H10O` | `C10H10O + H2O` | Aldol 羟醛缩合（C7H6O + C3H6O） | -38 | `dmf` | unbalanced_atoms_charge:2 |
| 12 | `CChO-Dev:12` | `O=Cc1ccccc1 + C[Mg]Br` | `C8H10O` | `C8H9BrMgO` | 格氏试剂 1,2-亲核加成（O=Cc1ccccc1 + C[Mg | -135 | `anhydrous_thf` | product_miss |
| 14 | `CChO-Dev:14` | `CC(=O)O + CCO + [H+]` | `C4H8O2 + H2O` | `C2H4 + H2O` | 醇酸催化脱水成烯（C2H6O ─H⁺→ C2H4 + H2O） | -28 | `dmf` | unbalanced_atoms_charge:1 |
| 26 | `CChO-Dev:26` | `CC(C)=C + O + [H+]` | `C4H10O` | `C4H10O` | 烯烃水合加成（C4H8 + H₂O → C4H10O） | -45 | `dmf` | unbalanced_atoms_charge:1 |
| 30 | `CChO-Dev:30` | `CC(=O)c1ccccc1 + [BH4-]` | `C8H10O` | `C8H12BO` | 羰基氢负离子还原（CC(=O)c1ccccc1 + [BH4-] | -110 | `dmf` | product_miss |
| 31 | `CChO-Dev:31` | `O=[N+]([O-])c1ccccc1 + [H][H] + [Pd]` | `C6H7N + H2O` | `C6H7N + H2O + H2O` | 催化硝基还原（C6H5NO2 + 3 H₂ → C6H7N +  | -185 | `dmf` | stoich_diff:4 |
| 34 | `CChO-Dev:34` | `ON=C1CCCCC1 + [H+]` | `C6H11NO` | `C6H11NO` | 酸碱质子转移成盐（[H+] + ON=C1CCCCC1，ΔpKa | -95 | `dmf` | unbalanced_atoms_charge:1 |
| 39 | `CChO-Dev:39` | `[Al] + [OH-] + O` | `AlH4O4 + H2` | `AlH4O4 + H2` | 两性金属碱溶制氢（Al + OH⁻ + H₂O → [M(OH) | -210 | `water` | stoich_diff:8 |
| 40 | `CChO-Dev:40` | `O=[Mn](=O)(=O)[O-] + [Fe+2] + [H+]` | `Mn + Fe + H2O` | `Mn + Fe + H2O` | 水溶液电极电势耦合氧化还原（MnO4 + Fe → Mn + F | -142 | `water` | unbalanced_atoms_charge:4 |
| 55 | `IChO-Heldout:55` | `O=Cc1ccc([N+](=O)[O-])cc1 + [BH4-]` | `C7H7NO3` | `C7H9BNO3` | 羰基氢负离子还原（O=Cc1ccc([N+](=O)[O-])c | -110 | `dmf` | product_miss |
| 58 | `IChO-Heldout:58` | `O=[Cr](=O)([O-])O[Cr](=O)(=O)[O-] + [Fe+2] + [H+]` | `Cr + Fe + H2O` | `Cr + Fe + H2O` | 水溶液电极电势耦合氧化还原（Cr2O7 + Fe → Cr +  | -108 | `water` | unbalanced_atoms_charge:8 |
| 59 | `IChO-Heldout:59` | `[Ag+] + [O-][N+](=O)[O-] + [Na+] + [Cl-]` | `AgCl + Na + NO3` | `AgCl` | 离子复分解沉淀（Ag+ + Cl- → AgCl↓ (白色沉淀) | -48 | `water` | isomer_miss |
| 67 | `CChO-Dev:67` | `[O-][N+]#Cc1ccccc1 + C=Cc1ccccc1` | `C15H13NO` | `` | 未命中高确定度自发路径 | — | `toluene` | no_prediction |
| 69 | `CChO-Dev:69` | `C=CCC(C)C=C` | `C7H12` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `toluene` | no_prediction |
| 70 | `CChO-Dev:70` | `CC(=NO)c1ccccc1 + [H+]` | `C8H9NO` | `C8H9NO` | 酸碱质子转移成盐（[H+] + CC(=NO)c1ccccc1， | -95 | `dmf` | unbalanced_atoms_charge:1 |
| 71 | `CChO-Dev:71` | `CC(C)(O)C(C)(C)O + [H+]` | `C6H12O + H2O` | `C6H12O + H2O` | Pinacol 频哪醇重排（C6H14O2 ─H⁺→ C6H12 | -64 | `dmf` | unbalanced_atoms_charge:1 |
| 72 | `CChO-Dev:72` | `NC(=O)c1ccccc1 + BrBr + [OH-]` | `C6H7N + CO3 + Br + H2O` | `Br + BrO + H2O` | 卤素碱性歧化反应（Br₂ + 2 OH⁻ → Br⁻ + BrO | -95 | `acetonitrile` | unbalanced_atoms_charge:2 |
| 73 | `CChO-Dev:73` | `O=C(c1ccccc1)C(=O)c1ccccc1 + [OH-]` | `C14H11O3` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 74 | `CChO-Dev:74` | `CC(=O)Oc1ccccc1 + Cl[Al](Cl)Cl` | `C8H8O2` | `C8H8AlCl3O2` | 路易斯酸碱配位加合（CC(=O)Oc1ccccc1 + Cl[A | -42 | `dcm` | product_miss |
| 77 | `IChO-Heldout:77` | `ON=C1CCCC1 + [H+]` | `C5H9NO` | `C5H9NO` | 酸碱质子转移成盐（[H+] + ON=C1CCCC1，ΔpKa  | -95 | `dmf` | unbalanced_atoms_charge:1 |
| 81 | `CChO-Dev:81` | `O=Cc1ccccc1 + COC(=O)CC(=O)OC + C1CCNCC1` | `C12H12O4 + H2O` | `C12H12O4 + H2O` | Knoevenagel 缩合（C7H6O + C5H8O4） | -44 | `dcm` | stoich_diff:17 |
| 82 | `CChO-Dev:82` | `O=Cc1ccccc1 + N#CCC#N + C1CCNCC1` | `C10H6N2 + H2O` | `C10H6N2 + H2O` | Knoevenagel 缩合（C7H6O + C3H2N2） | -44 | `dcm` | stoich_diff:17 |
| 84 | `CChO-Dev:84` | `CCOC(=O)CC(=O)OCC + C=CC#N + CC[O-]` | `C10H15NO4` | `C12H18O7 + C2H6O` | Claisen 酯缩合（2 CCOC(=O)CC(=O)OCC  | -40 | `dmf` | product_miss |
| 85 | `CChO-Dev:85` | `O=Cc1ccccc1 + CC(=O)c1ccccc1 + [OH-]` | `C15H12O + H2O` | `C15H12O + H2O` | Aldol 羟醛缩合（C7H6O + C8H8O） | -38 | `dmf` | unbalanced_atoms_charge:2 |
| 86 | `CChO-Dev:86` | `O=Cc1ccc(Cl)cc1 + CC(=O)C + [OH-]` | `C10H9ClO + H2O` | `C10H9ClO + H2O` | Aldol 羟醛缩合（C7H5ClO + C3H6O） | -38 | `dmf` | unbalanced_atoms_charge:2 |
| 87 | `CChO-Dev:87` | `O=Cc1ccccc1 + O=Cc1ccccc1 + [OH-]` | `C7H5O2 + C7H8O` | `C7H7O2` | 前线轨道极性成键（HO HOMO #1 → C7H6O LUMO | -65 | `dmf` | product_miss |
| 92 | `CChO-Dev:92` | `O=Cc1ccccc1 + OCCO + [H+]` | `C9H10O2 + H2O` | `C9H10O2 + H2O` | 酸催化缩醛保护（C7H6O + C2H6O2） | -26 | `dmf` | unbalanced_atoms_charge:1 |
| 97 | `CChO-Dev:97` | `Br[Mg]c1ccccc1 + O=C=O` | `C7H5O2 + Mg + Br` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 100 | `IChO-Heldout:100` | `O=Cc1ccco1 + CC(=O)C + [OH-]` | `C8H8O2 + H2O` | `C8H8O2 + H2O` | Aldol 羟醛缩合（C5H4O2 + C3H6O） | -38 | `dmf` | unbalanced_atoms_charge:2 |
| 101 | `IChO-Heldout:101` | `CCC(=O)O + CCO + [H+]` | `C5H10O2 + H2O` | `C2H4 + H2O` | 醇酸催化脱水成烯（C2H6O ─H⁺→ C2H4 + H2O） | -28 | `dmf` | unbalanced_atoms_charge:1 |
| 106 | `IChO-Heldout:106` | `COC(=O)CC(=O)OC + C=CC#N + C[O-]` | `C8H11NO4` | `C9H12O7 + CH4O` | Claisen 酯缩合（2 COC(=O)CC(=O)OC →  | -40 | `dmf` | product_miss |
| 113 | `CChO-Dev:113` | `Clc1ccccn1 + C1CCNCC1` | `C11H17N + ClH` | `` | 物理混合溶剂（298 K 下无化学反应） | — | `dcm` | no_prediction |
| 121 | `CChO-Dev:121` | `OC1CCCCC1 + [H+]` | `C6H10 + H2O` | `H2O + C6H10` | 醇酸催化脱水成烯（C6H12O ─H⁺→ H2O + C6H10 | -28 | `dmf` | unbalanced_atoms_charge:1 |
| 124 | `CChO-Dev:124` | `CC=C + BrBr + O` | `C3H7BrO + BrH` | `C3H6Br2` | 烯烃亲电加成（CC=C + BrBr） | -95 | `ccl4` | product_miss |
| 125 | `CChO-Dev:125` | `C1=CCCCC1 + O + [H+]` | `C6H12O` | `C6H12O` | 烯烃水合加成（C6H10 + H₂O → C6H12O） | -45 | `dmf` | unbalanced_atoms_charge:1 |
| 139 | `CChO-Dev:139` | `c1ccsc1 + BrBr` | `C4H3BrS + BrH` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 140 | `CChO-Dev:140` | `c1ccccc1 + O=S(=O)=O` | `C6H6O3S` | `` | 未命中高确定度自发路径 | — | `toluene` | no_prediction |
| 150 | `IChO-Heldout:150` | `Nc1ccccc1N + O=CO` | `C7H6N2 + H2O` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 152 | `CChO-Dev:152` | `Cc1ccc([N+](=O)[O-])cc1 + [H][H] + [Pd]` | `C7H9N + H2O` | `C7H9N + H2O + H2O` | 催化硝基还原（C7H7NO2 + 3 H₂ → C7H9N +  | -185 | `dmf` | stoich_diff:4 |
