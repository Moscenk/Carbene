# Carbene Full-Stack Reaction Audit (Seed `20270101`)

- **Generated**: 2027-01-01T10:51:23.586Z
- **Source**: `benchmarks/real_ccho_icho_exams.jsonl`
- **Sampled**: 69 · **Evaluated**: 69 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 1.2s · **Latency**: mean=17 ms, p50=5 ms, p95=41 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 37.7% (26/69) |
| Product Formula Hit | 23.2% (16/69) |
| Exact Canonical SMILES Hit | 20.3% (14/69) |
| Atom/Charge Conservation (no mismatch) | 34.8% (24/69) |
| ΔG Thermo Plausibility | 37.7% (26/69) |
| Mechanism Label Sanity | 37.7% (26/69) |
| Solvent Advisor Sanity | 100.0% (69/69) |
| 2D Rendering/Coords Sanity | 100.0% (69/69) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `CChO-2015-Prelim` | 22 | 40.9% | 22.7% | 18.2% | 100.0% | 100.0% |
| `CChO-2016-Prelim` | 10 | 40.0% | 40.0% | 30.0% | 100.0% | 100.0% |
| `CChO-2018-Prelim` | 5 | 40.0% | 20.0% | 20.0% | 100.0% | 100.0% |
| `CChO-2019-Final` | 3 | 33.3% | 33.3% | 33.3% | 100.0% | 100.0% |
| `CChO-2020-Prelim` | 8 | 50.0% | 0.0% | 0.0% | 100.0% | 100.0% |
| `CChO-2021-Prelim` | 7 | 0.0% | 0.0% | 0.0% | 100.0% | 100.0% |
| `CChO-2021-Final` | 6 | 33.3% | 16.7% | 16.7% | 100.0% | 100.0% |
| `IChO-2016-Tbilisi` | 7 | 57.1% | 57.1% | 57.1% | 100.0% | 100.0% |
| `IChO-2019-Paris` | 1 | 0.0% | 0.0% | 0.0% | 100.0% | 100.0% |

## Breakdown by RxnINSIGHT Reaction Class

| Class | N | Matched | Formula Hit | Exact SMILES | Solvent OK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Inorganic-Redox | 30 | 36.7% | 20.0% | 20.0% | 100.0% |
| Inorganic-AcidBase | 4 | 50.0% | 25.0% | 25.0% | 100.0% |
| Inorganic-Disproportionation | 4 | 50.0% | 25.0% | 25.0% | 100.0% |
| Organic-Addition | 3 | 100.0% | 100.0% | 66.7% | 100.0% |
| Inorganic-LewisAcidBase | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Precipitation | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Hydrolysis | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organic-Acylation | 2 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-SolidGas | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-ThermalDecomp | 2 | 50.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Hydrolysis-Redox | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Coordination-Redox | 1 | 100.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Amphoteric | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Coordination | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Pyrolysis | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Comproportionation | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organometallic | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Addition | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Dissociation | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Catalysis-Carbonylation | 1 | 100.0% | 100.0% | 0.0% | 100.0% |
| Organic-Hydrolysis | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Organic-Multicomponent | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Organic-Redox | 1 | 100.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Elimination | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Electrolysis | 1 | 0.0% | 0.0% | 0.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `no_prediction` | 43 | 62.3% |
| `product_miss` | 10 | 14.5% |
| `unbalanced_atoms_charge` | 2 | 2.9% |
| `isomer_miss` | 2 | 2.9% |
| `stoich_diff` | 1 | 1.4% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 1 | `CChO-2015-Prelim:1` | `C#N + [Fe] + [K+] + [K+] + [O-]C(=O)[O-]` | `K + C6FeN6 + H2 + CO2 + H2O` | `C2HNO3` | 亲核加成（CO3 → CHN） | -5.2 | `water` | product_miss |
| 2 | `CChO-2015-Prelim:2` | `[Ag+] + [Ag+] + [O-]S(=O)(=O)[O-] + [S] + O` | `Ag2S + H2O4S` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 3 | `CChO-2015-Prelim:3` | `[Ca+2] + [O-]C(=O)[O-] + CC(=O)O` | `Ca + C2H3O2 + CO2 + H2O` | `C3H4O5` | 前线轨道极性成键（CO3 HOMO #4 → C2H4O2 LU | -55.7 | `dmf` | product_miss |
| 4 | `CChO-2015-Prelim:4` | `O[Zn]O + [OH-]` | `H4O4Zn` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
| 5 | `CChO-2015-Prelim:5` | `[Ag]Cl + N` | `AgH6N2 + Cl` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 6 | `CChO-2015-Prelim:6` | `[Zn]=S + Cl` | `Zn + Cl + H2S` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
| 7 | `CChO-2015-Prelim:7` | `O=S=O + [I-] + [H+]` | `I2 + S + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 8 | `CChO-2015-Prelim:8` | `O=S=O + II + O` | `O4S + I + H` | `H2O3S` | 酸性硫氧化物水合（O=S=O + H₂O ⇌ H₂SO₃） | -12 | `dmso` | product_miss |
| 9 | `CChO-2015-Prelim:9` | `O=S=O + O` | `O4S + S + H` | `H2O3S` | 酸性硫氧化物水合（O=S=O + H₂O ⇌ H₂SO₃） | -12 | `dmso` | product_miss |
| 10 | `CChO-2015-Prelim:10` | `[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-] + [C] + [H+]` | `Cr + CO2 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 11 | `CChO-2015-Prelim:11` | `[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-] + [Fe+2] + [H+]` | `Fe + Cr + H2O` | `Cr + Fe + H2O` | 水溶液电极电势耦合氧化还原（Cr2O7 + Fe → Cr +  | -108 | `water` | unbalanced_atoms_charge:8 |
| 12 | `CChO-2015-Prelim:12` | `C` | `C + H2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `toluene` | no_prediction |
| 14 | `CChO-2015-Prelim:14` | `Cl[Al](Cl)Cl + [Cl-]` | `AlCl4` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 15 | `CChO-2015-Prelim:15` | `[Sn] + ClCl` | `Cl4Sn` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
| 16 | `CChO-2015-Prelim:16` | `Cl[Sn](Cl)(Cl)Cl + [Sn]` | `Cl2Sn` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 18 | `CChO-2015-Prelim:18` | `Cl[Sn](Cl)(Cl)Cl + Br[Mg]c1ccccc1` | `C24H20Sn + BrClMg` | `` | 可逆路易斯酸碱配位缔合（无不可逆共价反应） | — | `dcm` | no_prediction |
| 19 | `CChO-2015-Prelim:19` | `Cl[Sn](Cl)(Cl)Cl + S` | `S2Sn + ClH` | `` | 未命中高确定度自发路径 | — | `neat` | no_prediction |
| 20 | `CChO-2015-Prelim:20` | `Cl[Sn]Cl + S` | `SSn + ClH` | `` | 未命中高确定度自发路径 | — | `neat` | no_prediction |
| 22 | `CChO-2015-Prelim:22` | `C=CC=C + BrBr` | `C4H6Br2` | `C4H6Br2` | 烯烃亲电加成（C=CC=C + BrBr） | -95 | `ccl4` | isomer_miss |
| 23 | `CChO-2016-Prelim:23` | `[O-][Cr](=O)(=O)[O-] + [O-]S(=O)S(=O)[O-] + O` | `CrH3O3 + O3S + HO3S` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 24 | `CChO-2016-Prelim:24` | `[Na+] + [F-] + [Na+] + [O-]P(=O)=O` | `Na + FO3P` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 25 | `CChO-2016-Prelim:25` | `[O-]P(=O)([O-])F + O` | `H2O4P + F` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
| 26 | `CChO-2016-Prelim:26` | `[Fe+2] + [O-][N+](=O)[O-] + [H+]` | `Fe + NO + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 27 | `CChO-2016-Prelim:27` | `O=[V+3] + [Fe+2]` | `OV + Fe` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
| 28 | `CChO-2016-Prelim:28` | `O=[N+]([O-])[N+](=O)[O-]` | `NO2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `water` | no_prediction |
| 29 | `CChO-2016-Prelim:29` | `CO + [C-]#[O+]` | `C2H4O2` | `C2H4O2` | 亲核加成（CH4O → CO） | -46.2 | `neat` | isomer_miss |
| 33 | `CChO-2018-Prelim:33` | `[SiH4] + N` | `HN4Si3 + H2` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 34 | `CChO-2018-Prelim:34` | `[Cu] + O=S(=O)(O)O` | `Cu2S + Cu + O4S + H2O` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 35 | `CChO-2018-Prelim:35` | `O=[Ge]=O + O=PO` | `Ge + HO3P + H2O` | `GeHO4P` | 前线轨道极性成键（GeO2 HOMO #1 → HO2P LUM | -65 | `dmso` | product_miss |
| 37 | `CChO-2018-Prelim:37` | `II + [HH]` | `HI` | `` | 热力学有利但动力学受阻（[HH] + II，无催化活化） | -104.2 | `neat` | no_prediction |
| 38 | `CChO-2019-Final:38` | `[Ni+2] + [O-]S(=O)(=O)[O-] + O=P(O)O + O` | `Ni + H3O4P + H2O4S` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 39 | `CChO-2019-Final:39` | `O=Cc1ccccc1 + CC(=O)CC(=O)OC + CC(=O)CC(=O)OC + N` | `C17H19NO4 + H2O` | `C12H12O3 + H2O` | Knoevenagel 缩合（C7H6O + C5H8O3） | -44 | `dcm` | stoich_diff:4 |
| 40 | `CChO-2019-Final:40` | `O[Ca]O + [S]` | `Ca + S + O3S2 + H2O` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
| 41 | `CChO-2020-Prelim:41` | `C=O + [H+] + [O-]S(=O)(=O)[O-]` | `CO2 + S + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `dmf` | no_prediction |
| 42 | `CChO-2020-Prelim:42` | `C=O + O=[Mn]=O + [H+]` | `CO2 + Mn + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `acetonitrile` | no_prediction |
| 43 | `CChO-2020-Prelim:43` | `[Fe+2] + O=O + O` | `FeHO2 + H` | `` | 未命中确定基元反应（超出适用域） | — | `neat` | no_prediction |
| 44 | `CChO-2020-Prelim:44` | `[NH4+] + [O-][N+](=O)[O-]` | `NO2 + N2 + H2O` | `H3N + HNO3` | 阳离子酸碱质子转移（H4N + NO3） | -45 | `water` | product_miss |
| 45 | `CChO-2020-Prelim:45` | `[Cu+2] + [Cu+2] + [OH-] + [OH-] + [O-]C(=O)[O-] + [HH]` | `Cu + H2O + CO2` | `CCuO3` | 离子复分解沉淀（Cu2+ + CO3^2- → CuCO₃↓ ( | -48 | `neat` | product_miss |
| 46 | `CChO-2020-Prelim:46` | `[Cu+2] + [Cu+2] + [OH-] + [OH-] + [O-]C(=O)[O-] + [C-]#[O+]` | `Cu + CO2 + H2O` | `CCuO3` | 离子复分解沉淀（Cu2+ + CO3^2- → CuCO₃↓ ( | -48 | `neat` | product_miss |
| 47 | `CChO-2020-Prelim:47` | `F[Ir](F)(F)(F)(F)F + O` | `IrO2 + O2 + FH` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
