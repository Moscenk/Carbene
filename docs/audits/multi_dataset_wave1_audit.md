# Carbene Full-Stack Reaction Audit (Seed `20270101`)

- **Generated**: 2027-01-01T04:58:24.316Z
- **Source**: `.tmp-extra-datasets.jsonl`
- **Sampled**: 200 · **Evaluated**: 198 · **Parse-skipped**: 2 · **Crashes**: 0
- **Elapsed**: 496.9s · **Latency**: mean=2510 ms, p50=544 ms, p95=10939 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 51.0% (101/198) |
| Product Formula Hit | 15.2% (30/198) |
| Exact Canonical SMILES Hit | 13.1% (26/198) |
| Atom/Charge Conservation (no mismatch) | 29.3% (58/198) |
| ΔG Thermo Plausibility | 50.5% (100/198) |
| Mechanism Label Sanity | 51.0% (101/198) |
| Solvent Advisor Sanity | 100.0% (198/198) |
| 2D Rendering/Coords Sanity | 100.0% (198/198) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `FlowER_min` | 78 | 26.9% | 11.5% | 10.3% | 100.0% | 100.0% |
| `FlowER_full` | 40 | 85.0% | 35.0% | 32.5% | 100.0% | 100.0% |
| `ORDerly_AZ_ELN` | 40 | 52.5% | 0.0% | 0.0% | 100.0% | 100.0% |
| `ORDerly_USPTO1976` | 40 | 62.5% | 17.5% | 12.5% | 100.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `no_prediction` | 97 | 49.0% |
| `product_miss` | 71 | 35.9% |
| `unbalanced_atoms_charge` | 43 | 21.7% |
| `stoich_diff` | 31 | 15.7% |
| `isomer_miss` | 4 | 2.0% |
| `thermo_missing_or_outlier` | 1 | 0.5% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 1 | `FlowER_min:258822` | `CNC1=NC(N2CC(C(=O)ON3N=NC4=CC=CN=C43)OCC2C)=CC(C2=CC=C(C#N)C` | `C30H29FN10O3` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 3 | `FlowER_min:258681` | `CC1=C(C(=O)ON2N=NC3=CC=CN=C32)SC2=NC=NC(NC3=CC=C(F)C=C3OC3CC` | `C24H23FN8O4S` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 4 | `FlowER_min:259330` | `[OH2+]C1(C2=NN=CC=C2)CC2CCC(C1)[N-]2` | `C11H15N3O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 6 | `FlowER_min:258631` | `CC1=CC=C(S(=O)(=O)N2C=C(C3=CN(CC4=CC(F)=CC=C4)N=C3)C3=C2N=CC` | `C37H35FN7O3S + Cl` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `acetonitrile` | no_prediction |
| 7 | `FlowER_min:259347` | `C=[N+](CCCCCCCCCCCC)CCC(C)C + O=CO` | `C18H40N + CO2` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 8 | `FlowER_min:258601` | `CC(C)(C)OC(=O)N1CCC(CO)(C2=CC=C(Cl)C=C2)CC1 + CI` | `C18H27ClNO3 + I` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 10 | `FlowER_min:259933` | `COCCOC1C2=C(NC(C3=CC=CC=C3)C1OC(C)([O-])OC(C)=O)C1=NC(C)=C(C` | `C2H3O2 + C23H27N3O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 11 | `FlowER_min:259381` | `C[C+](C)C + [Cl-]` | `C4H9Cl` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 13 | `FlowER_min:257702` | `CC1=CC=C(S(=O)([O-])(Cl)[NH+]2CC3COCCN3C3=NC(Cl)=NC=C32)C=C1` | `C16H18ClN4O3S + Cl` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `toluene` | no_prediction |
| 14 | `FlowER_min:258851` | `CCOC(=O)[N-]N(C(=O)OCC)[P+](C1=CC=CC=C1)(C1=CC=CC=C1)C1=CC=C` | `C24H26N2O4P + C8H4NO2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 15 | `FlowER_min:259205` | `CCNC(=NCCCN(C)C)OC([O-])([OH+]N1N=NC2=CC=CC=C21)C1(O)CC1` | `C8H18N3O + C10H10N3O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 16 | `FlowER_min:259637` | `CCCCCCC(C(C)=O)C(=O)[OH+]N1N=NC2=CC=CC=C21 + CCNC(=O)[N-]CCC` | `C16H21N3O3 + C8H19N3O` | `C24H38N6O3 + H2O` | 烯胺缩合合成（CCCCCCC(C(C)=O)C(=O)[OH+] | 106 | `dmf` | product_miss |
| 17 | `FlowER_min:259122` | `CC1CC2=C(C=CC(Br)[CH+]2)O1 + [Br-]` | `BrH + C9H9BrO` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 18 | `FlowER_min:258097` | `C1=CC=C([P+](OCCN2CCOCC2)(C2=CC=CC=C2)C2=CC=CC=C2)C=C1 + O=C` | `C19H25NO3 + C18H15OP` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 19 | `FlowER_min:258476` | `C1=CN=C2NC3=C(C=C(C4C[N-]CCO4)C=C3)C2=C1 + CC[OH+]CC` | `C15H15N3O + C4H10O` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 20 | `FlowER_min:259797` | `CC(=O)NC1(C2=CC=CC=C2)CC[NH+](CCC2CC2(C(=O)N(C)CC2=CC=C(F)C=` | `C33H36Cl2FN3O2 + CHO3` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 21 | `FlowER_min:258852` | `CC1=C(N2CCOCC2)SC([NH2+]C(=O)C2C(C)(C)C2(C)C)=N1 + [O-]N1N=N` | `C16H25N3O2S + C6H5N3O` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 22 | `FlowER_min:259032` | `CCN(CC)CC + O=C(C1=CC=CC=C1)C1=CN=C(N2CC[NH+](C(=O)OCC3=CC=C` | `C6H16N + C23H22N4O3` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 23 | `FlowER_min:258247` | `CC(C)(C)[Si](C)(C)Cl + COC(=O)C(CO)NC(=O)OC(C)(C)C` | `C15H32NO5Si + Cl` | `` | 水敏卤化物剧烈水解/醇解（C6H15ClSi） | -210 | `dcm` | no_prediction |
| 25 | `FlowER_min:257614` | `CC(=O)C1=NNC(C(=O)NC(C)CN2C=CC(C3=CC=C(C#N)C(Cl)=C3)=N2)=C1C` | `BH3 + C19H17Cl2N6O2` | `C19H20BCl2N6O2` | 羰基氢负离子还原（CC(=O)C1=NNC(C(=O)NC(C) | -110 | `dmf` | product_miss |
| 26 | `FlowER_min:257776` | `CC[NH+]=C=NCCCN(C)C + O=C([O-])C1=NC(C(F)(F)F)=CN1` | `C13H20F3N5O2` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 27 | `FlowER_min:259899` | `CC(=O)N1C2=CC=C(C3=CN(C4CCN(C(=O)OC(C)(C)C)CC4)N=C3)C([NH+](` | `C36H47N5O5 + C4H10O` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 29 | `FlowER_min:257864` | `CC[OH2+] + O=C(CC(O)(NNC1=CC=C(CCO)C=C1)C(F)(F)F)C1=CC=CC=C1` | `C2H6O + C18H20F3N2O3` | `C20H26F3N2O4` | 前线轨道极性成键（C2H7O HOMO #3 → C18H19F | -65 | `dmf` | product_miss |
| 30 | `FlowER_min:259582` | `CCNC(=NCCCN(C)C)OC([O-])(CC(C(=O)OCC)(C(=O)OCC)N1C=CC=C1)[OH` | `C8H18N3O + C17H21N2O8` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 31 | `FlowER_min:258121` | `CCCC(CO)[NH+](C)C1(Cl)N=C(SCC2=CC=CC=C2)N=C2N=C(N)S[C-]21 + ` | `C18H23ClN5OS2 + C8H20N` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 32 | `FlowER_min:258972` | `COC1=C(Br)C=C(C([O-])(Cl)[NH+]2CCOC3=NC=C(C4=CC=C(OC(F)(F)F)` | `C22H16Br2F3N2O4 + Cl` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 34 | `FlowER_min:258101` | `CCC1C(=O)NC2=C(C=CC(F)=C2)N1C(=O)C1=CC=C(OC)C=C1 + CI` | `C19H20FN2O3 + I` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 35 | `FlowER_min:259374` | `CN(CC1=CNC(C2=C(F)N=CC=C2)=C1F)C(=O)OC(C)(C)C + CS(=O)(=O)C1` | `C23H26ClF2N3O6S2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 36 | `FlowER_min:257764` | `O=S(Cl)OC(=[OH+])CC1CC1(F)F + [Cl-]` | `C5H6Cl2F2O3S` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 37 | `FlowER_min:257981` | `CCN1C(NC2=NC3=CC=C(Cl)C=C3S2)=NC2=CC(C(=O)[NH2+]CC(C)(C)OC)=` | `C22H24ClN5O2S + C6H5N3O` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 38 | `FlowER_min:259429` | `CC1(C)CCCN(C(=O)[O-])C1=O` | `C7H12NO + CO2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 39 | `FlowER_min:258160` | `CC(C)(C)CC1NC(C(=O)ON2N=NC3=CC=CN=C32)C(C2=CC(Cl)=CC=C2)C1(C` | `C36H44Cl2N8O4` | `C36H44Cl2N8O4` | 亲核加成（C8H18N2O2 → C28H26Cl2N6O2） | -5.2 | `dcm` | isomer_miss |
| 40 | `FlowER_min:259447` | `CC(C)(NC(=O)OCC1=CC=CC=C1)C(=O)ON1N=NC2=CC=CC=C21 + NC1=C(N)` | `C24H25BrN6O4` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 41 | `FlowER_min:258882` | `CC1=C([OH+]CC2=CC=CC=C2)C(C)=CC(Br)=C1 + O=C([O-])[O-]` | `C15H15BrO + CHO3` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 42 | `FlowER_min:259120` | `CCOC([O-])(O)C1CCCN(C(=O)CCC2CCN(C(=O)OC(C)(C)C)CC2)C1` | `C19H32N2O5 + C2H5O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 44 | `FlowER_min:259227` | `CC(C)(C)OC(=O)N1CCC2=C(C(C(=O)[NH+]3CCCCC3)=NO2)C1C1=CC=CC=C` | `C23H29N3O4 + C6H5N3O` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 45 | `FlowER_min:259828` | `CC(C)(C)[O-] + CCOC1=CC=CC=C1C1(O)C(=O)[NH+](S(=O)(=O)C2=C(O` | `C4H10O + C25H22N2O7S` | `C29H32N2O8S` | 亲核加成（C4H9O → C25H23N2O7S） | -5.2 | `dmf` | product_miss |
| 46 | `FlowER_min:257285` | `CCCCCCC1=CC2=C(C=C1[OH+]S(=O)(=O)C(F)(F)F)C(=O)CC2 + O=S(=O)` | `C16H19F3O4S + CHF3O3S` | `C32H40F6O8S2` | Aldol 羟醛缩合（2 CCCCCCC1=CC2=C(C=C1 | 43 | `dcm` | product_miss, unbalanced_atoms_charge:36 |
| 47 | `FlowER_min:258474` | `COC1=CC2=C(CNCC2)C(OC)=C1OC + O=[N+]([O-])C1=CC=C(CCBr)C=C1` | `C20H25N2O5 + Br` | `C20H24N2O5 + BrH` | 双分子亲核取代 N-烷基化（C20H24N2O5 + HBr） | -41.3 | `dmf` | product_miss |
| 48 | `FlowER_min:258395` | `CC1=C(C(=O)NCC2=CC=CC=C2)NC2=C1CC1CN(C)CCC1(C1=CC=CC([O-])=C` | `C27H31N3O2 + CH3BBr2O` | `` | 可逆路易斯酸碱配位缔合（无不可逆共价反应） | — | `dmf` | no_prediction |
