# Carbene Full-Stack Reaction Audit (Seed `20270101`)

- **Generated**: 2027-01-01T09:55:14.571Z
- **Source**: `benchmarks/ccho_icho_20y.jsonl`
- **Sampled**: 60 · **Evaluated**: 60 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 1.0s · **Latency**: mean=17 ms, p50=8 ms, p95=49 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 96.7% (58/60) |
| Product Formula Hit | 91.7% (55/60) |
| Exact Canonical SMILES Hit | 90.0% (54/60) |
| Atom/Charge Conservation (no mismatch) | 86.7% (52/60) |
| ΔG Thermo Plausibility | 96.7% (58/60) |
| Mechanism Label Sanity | 96.7% (58/60) |
| Solvent Advisor Sanity | 100.0% (60/60) |
| 2D Rendering/Coords Sanity | 100.0% (60/60) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `CChO-Dev` | 40 | 95.0% | 90.0% | 90.0% | 100.0% | 100.0% |
| `IChO-Heldout` | 20 | 100.0% | 95.0% | 90.0% | 100.0% | 100.0% |

## Breakdown by RxnINSIGHT Reaction Class

| Class | N | Matched | Formula Hit | Exact SMILES | Solvent OK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Carbonyl | 16 | 93.8% | 87.5% | 87.5% | 100.0% |
| Substitution | 9 | 100.0% | 100.0% | 100.0% | 100.0% |
| Pericyclic | 8 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic_Redox | 7 | 85.7% | 85.7% | 71.4% | 100.0% |
| Addition | 6 | 100.0% | 100.0% | 100.0% | 100.0% |
| Redox_Organic | 6 | 100.0% | 66.7% | 66.7% | 100.0% |
| Aromatic | 4 | 100.0% | 100.0% | 100.0% | 100.0% |
| CrossCoupling | 3 | 100.0% | 100.0% | 100.0% | 100.0% |
| Rearrangement | 1 | 100.0% | 100.0% | 100.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `unbalanced_atoms_charge` | 6 | 10.0% |
| `product_miss` | 3 | 5.0% |
| `no_prediction` | 2 | 3.3% |
| `stoich_diff` | 2 | 3.3% |
| `isomer_miss` | 1 | 1.7% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 9 | `CChO-Dev:9` | `CC=O + CC=O + [OH-]` | `C4H8O2` | `C4H8O2` | Aldol 羟醛缩合（C2H4O + C2H4O） | -18 | `dmf` | unbalanced_atoms_charge:2 |
| 10 | `CChO-Dev:10` | `O=Cc1ccccc1 + CC(=O)C + [OH-]` | `C10H10O` | `C10H10O + H2O` | Aldol 羟醛缩合（C7H6O + C3H6O） | -38 | `dmf` | unbalanced_atoms_charge:2 |
| 12 | `CChO-Dev:12` | `O=Cc1ccccc1 + C[Mg]Br` | `C8H10O` | `C8H9BrMgO` | 格氏试剂 1,2-亲核加成（O=Cc1ccccc1 + C[Mg | -135 | `anhydrous_thf` | product_miss |
| 14 | `CChO-Dev:14` | `CC(=O)O + CCO + [H+]` | `C4H8O2 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `dmf` | no_prediction |
| 26 | `CChO-Dev:26` | `CC(C)=C + O + [H+]` | `C4H10O` | `C4H10O` | 烯烃水合加成（C4H8 + H₂O → C4H10O） | -45 | `dmf` | unbalanced_atoms_charge:1 |
| 30 | `CChO-Dev:30` | `CC(=O)c1ccccc1 + [BH4-]` | `C8H10O` | `C8H12BO` | 羰基氢负离子还原（CC(=O)c1ccccc1 + [BH4-] | -110 | `dmf` | product_miss |
| 31 | `CChO-Dev:31` | `O=[N+]([O-])c1ccccc1 + [H][H] + [Pd]` | `C6H7N + H2O` | `C6H7N + H2O + H2O` | 催化硝基还原（C6H5NO2 + 3 H₂ → C6H7N +  | -185 | `dmf` | stoich_diff:4 |
| 34 | `CChO-Dev:34` | `ON=C1CCCCC1 + [H+]` | `C6H11NO` | `C6H11NO` | 酸碱质子转移成盐（[H+] + ON=C1CCCCC1，ΔpKa | -95 | `dmf` | unbalanced_atoms_charge:1 |
| 37 | `CChO-Dev:37` | `II + O=S(=O)([O-])[S-]` | `I + O6S4` | `` | 全局元素与电荷守恒门控拦截 | — | `water` | no_prediction |
| 39 | `CChO-Dev:39` | `[Al] + [OH-] + O` | `AlH4O4 + H2` | `AlH4O4 + H2` | 两性金属碱溶制氢（Al + OH⁻ + H₂O → [M(OH) | -210 | `water` | stoich_diff:8 |
| 40 | `CChO-Dev:40` | `O=[Mn](=O)(=O)[O-] + [Fe+2] + [H+]` | `Mn + Fe + H2O` | `Mn + Fe + H2O` | 酸性含氧金属酸根氧化还原（MnO4 + Fe + H⁺ → Mn | -355 | `water` | unbalanced_atoms_charge:4 |
| 55 | `IChO-Heldout:55` | `O=Cc1ccc([N+](=O)[O-])cc1 + [BH4-]` | `C7H7NO3` | `C7H9BNO3` | 羰基氢负离子还原（O=Cc1ccc([N+](=O)[O-])c | -110 | `dmf` | product_miss |
| 58 | `IChO-Heldout:58` | `O=[Cr](=O)([O-])O[Cr](=O)(=O)[O-] + [Fe+2] + [H+]` | `Cr + Fe + H2O` | `Cr + Fe + H2O` | 酸性含氧金属酸根氧化还原（Cr2O7 + Fe + H⁺ → C | -270 | `water` | unbalanced_atoms_charge:8 |
| 59 | `IChO-Heldout:59` | `[Ag+] + [O-][N+](=O)[O-] + [Na+] + [Cl-]` | `AgCl + Na + NO3` | `AgCl` | 离子复分解沉淀（Ag+ + Cl- → AgCl↓ (白色沉淀) | -48 | `water` | isomer_miss |
