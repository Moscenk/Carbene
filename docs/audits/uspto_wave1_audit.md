# Carbene Full-Stack Reaction Audit (Seed `20270101`)

- **Generated**: 2027-01-01T04:56:24.947Z
- **Source**: `50k, mit, stereo, full` from `D:\Carbene\datasets\uspto`
- **Sampled**: 200 · **Evaluated**: 200 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 387.6s · **Latency**: mean=1932 ms, p50=1002 ms, p95=7339 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 59.0% (118/200) |
| Product Formula Hit | 10.5% (21/200) |
| Exact Canonical SMILES Hit | 8.0% (16/200) |
| Atom/Charge Conservation (no mismatch) | 45.5% (91/200) |
| ΔG Thermo Plausibility | 58.0% (116/200) |
| Mechanism Label Sanity | 59.0% (118/200) |
| Solvent Advisor Sanity | 100.0% (200/200) |
| 2D Rendering/Coords Sanity | 100.0% (200/200) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `USPTO_50K.csv` | 50 | 22.0% | 12.0% | 8.0% | 100.0% | 100.0% |
| `USPTO_MIT.csv` | 50 | 68.0% | 6.0% | 6.0% | 100.0% | 100.0% |
| `USPTO_STEREO.csv` | 50 | 80.0% | 12.0% | 8.0% | 100.0% | 100.0% |
| `USPTO_FULL.csv` | 50 | 66.0% | 12.0% | 10.0% | 100.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `product_miss` | 97 | 48.5% |
| `no_prediction` | 82 | 41.0% |
| `stoich_diff` | 68 | 34.0% |
| `unbalanced_atoms_charge` | 27 | 13.5% |
| `isomer_miss` | 5 | 2.5% |
| `thermo_missing_or_outlier` | 2 | 1.0% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 1 | `USPTO_50K.csv:32400` | `O[C@@H]1CC[C@@H](N(Cc2ccccc2)Cc2ccccc2)CC1` | `C20H23NO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 2 | `USPTO_50K.csv:18545` | `CC(C)(C)OC(=O)N1CC[C@H](O)C1 + O=[N+]([O-])c1ccc(F)cc1` | `C15H20N2O5` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 3 | `USPTO_50K.csv:521` | `COC(=O)c1ccc(C(=O)NCc2ccnn2C)s1 + NN` | `C11H13N5O2S` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 4 | `USPTO_50K.csv:24789` | `Nc1cccc(F)n1 + OCCN1CCOCC1` | `C11H17N3O2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 5 | `USPTO_50K.csv:17998` | `CC(C)(CCl)c1cc(Br)ccc1O` | `C10H11BrO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 6 | `USPTO_50K.csv:39017` | `CC(C)(C)OC(=O)NCCN + Nc1nccc(Cl)n1` | `C11H19N5O2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 7 | `USPTO_50K.csv:65` | `COc1ccc(B(O)O)cc1 + O=S(=O)(OC1=CCC2(CC1)OCCO2)C(F)(F)F` | `C15H18O3` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 8 | `USPTO_50K.csv:34593` | `O=C(NCCOC(=O)c1ccc([N+](=O)[O-])cc1)OCC1c2ccccc2-c2ccccc21` | `C24H22N2O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 9 | `USPTO_50K.csv:23607` | `BrCC1CC1 + CC(C)(C)OC(=O)N1CCC(Sc2c[nH]c(=O)c3ccc(Br)cc23)CC` | `C23H29BrN2O3S` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 10 | `USPTO_50K.csv:44790` | `BrCCCc1ccccc1 + CCOC(=O)Nc1cc(-c2ccc(OC)cc2)nn(CC=Cc2ccc(Cl)` | `C32H32ClN3O4` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 12 | `USPTO_50K.csv:8417` | `CC1(CO[Si](C)(C)C(C)(C)C)Cc2nnc(C3(c4ccc(Br)cc4)CC3)n2CCS1 +` | `C27H39N5OSSi` | `` | 可逆路易斯酸碱配位缔合（无不可逆共价反应） | — | `anhydrous_thf` | no_prediction |
| 13 | `USPTO_50K.csv:10290` | `CC(=O)Cl + Nc1ncnc2c1nc(Sc1cc3c(cc1Br)OCO3)n2CCC(N)C1CC1` | `C20H21BrN6O3S` | `C20H21BrN6O3S + ClH` | 酰氯胺解成酰胺（C20H21BrN6O3S + HCl） | -54.3 | `toluene` | isomer_miss |
| 14 | `USPTO_50K.csv:2931` | `CCCn1c2ccccc2c2nc(SCC(=O)O)n(-c3ccccc3)c(=O)c21 + NC1CCCCC1` | `C27H30N4O2S` | `C21H18N3O3S + C6H14N` | Brønsted 酸碱质子转移成盐（ΔpKa = +5.74，Δ | -32.8 | `anhydrous_thf` | product_miss |
| 15 | `USPTO_50K.csv:42979` | `COC(=O)c1nccn(Cc2ccc(F)c(F)c2)c1=O` | `C12H8F2N2O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 16 | `USPTO_50K.csv:46129` | `COC(=O)c1ccc(N)cc1 + CS(=O)(=O)c1ccc(OCc2ccccc2)c(C=O)c1` | `C23H23NO5S` | `C23H21NO5S + H2O` | 亚胺 / 席夫碱缩合（C23H21NO5S + H₂O） | 40 | `dcm` | product_miss |
| 17 | `USPTO_50K.csv:16018` | `O=[N+]([O-])c1nc(Cl)[nH]c1I` | `C3H2ClN3O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 18 | `USPTO_50K.csv:8905` | `C/C(=C\c1ccc(C(C)(C)C)cc1)CO` | `C14H22O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 19 | `USPTO_50K.csv:7957` | `C=C[C@@H]1CCC[C@@H]2SCC[C@H](NC(=O)OC(C)(C)C)C(=O)N21` | `C11H18N2OS` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 20 | `USPTO_50K.csv:34876` | `CNc1cc(OC)ccc1[N+](=O)[O-] + O=C(O)COc1ccc(CC2SC(=O)NC2=O)cc` | `C20H19N3O7S` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 21 | `USPTO_50K.csv:35187` | `CCOC(=O)C[C@@H](NC(=O)CN)c1cc(C)cc(C)c1O + O=C(O)c1cc(NC2=NC` | `C26H31FN6O7` | `C11H10FN4O4 + C15H23N2O4` | Brønsted 酸碱质子转移成盐（ΔpKa = +7.3，ΔG | -41.7 | `dmf` | product_miss |
| 22 | `USPTO_50K.csv:42865` | `CCN1C(=O)C(C)(C)c2cc3[nH]c(-c4n[nH]cc4N)nc3cc21 + Cc1cc(C(=O` | `C21H22N8O2` | `C5H5N2O2 + C16H19N6O` | 酸碱质子转移成盐（Cc1cc(C(=O)O)n[nH]1 + C | -12.5 | `anhydrous_thf` | product_miss |
| 23 | `USPTO_50K.csv:49645` | `CCOC(=O)C(C)=Cc1cc(OC)c(OC)cc1[N+](=O)[O-]` | `C14H19NO4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 24 | `USPTO_50K.csv:29040` | `CC(C)(C)OC(=O)OC(=O)OC(C)(C)C + Cc1cccc2cc[nH]c12` | `C14H17NO2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 25 | `USPTO_50K.csv:3479` | `NCc1cccc(Cl)c1 + O=C(O)c1cccc(-c2cnc3c(c2)N(Cc2cc(Cl)ccc2C(F` | `C29H23Cl2F3N4O` | `C22H16ClF3N3O2 + C7H9ClN` | Brønsted 酸碱质子转移成盐（ΔpKa = +5.95，Δ | -34 | `anhydrous_thf` | product_miss |
| 26 | `USPTO_50K.csv:47642` | `CC(C)CC(=O)c1c(-c2ccc3c(Br)c(OCC#N)ccc3c2)oc2ccccc12 + [N-]=` | `C25H21BrN4O3` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 27 | `USPTO_50K.csv:29116` | `COc1cnn(C)c(=O)c1-c1nn(-c2ccc(C(F)(F)F)cc2)cc1C` | `C16H13F3N4O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 28 | `USPTO_50K.csv:25810` | `C[C@@H]1COC(=O)N1 + Cc1cnc(N2CCN(C(=O)c3ccc(Br)cc3NS(C)(=O)=` | `C23H29N5O5S` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 29 | `USPTO_50K.csv:13792` | `CCOC(=O)C1(NC(=O)c2cccc(C#N)c2C)Cc2ccccc2C1` | `C19H16N2O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 31 | `USPTO_50K.csv:8775` | `CCOC(=O)Cn1nc(C(=O)C(C)C)c2ccc(OC)cc21` | `C14H16N2O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 32 | `USPTO_50K.csv:18904` | `NN1CCCC(NC(=O)OCc2ccccc2)([PH](=O)NC(=O)COc2ccccc2)C1=O` | `C13H19N4O4P` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 33 | `USPTO_50K.csv:34571` | `CCOC(=O)Cc1cn2c(C(=O)NCC34CC5CC(CC(C5)C3)C4)cccc2n1` | `C21H25N3O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 34 | `USPTO_50K.csv:7650` | `CC(C)(C)OC(=O)N1CCc2cn(-c3ccc(C(N)=O)cc3)nc2CC1` | `C14H16N4O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 35 | `USPTO_50K.csv:39883` | `[N-]=[N+]=NCC(O)CCOc1cccc(CN2CCCCC2)c1` | `C16H26N2O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 36 | `USPTO_50K.csv:3530` | `CC(C)(C)OC(=O)N1CC=C(B2OC(C)(C)C(C)(C)O2)CC1 + O=[N+]([O-])c` | `C16H20N2O4` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 37 | `USPTO_50K.csv:23184` | `C=CCc1cc(C#N)ccc1O` | `C10H11NO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 40 | `USPTO_50K.csv:28041` | `CC(O)C1CC1 + O=S(=O)(Nc1ncc(Cl)nc1Cl)c1cccc(Cl)c1Cl` | `C15H14Cl3N3O3S` | `C15H14Cl3N3O3S + ClH` | Sₙ1 单分子溶剂解（O=S(=O)(Nc1ncc(Cl)nc1 | -35.3 | `dcm` | isomer_miss |
| 41 | `USPTO_50K.csv:3113` | `CC(C)(C)OC(=O)c1ccc(B2OC(C)(C)C(C)(C)O2)cc1 + O=Cc1cn2c(Br)c` | `C22H24N4O4` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 42 | `USPTO_50K.csv:40544` | `CN(C(=O)OC(C)(C)C)C(=O)c1c(-c2ccc(F)cc2)nn2ccc(Cl)c(F)c12 + ` | `C28H25F2N3O5` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 43 | `USPTO_50K.csv:15563` | `O=C(OCc1ccccc1)c1ccc(Oc2nc(F)c(F)c(F)c2F)cc1 + O=[N+]([O-])c` | `C32H21F3N2O7` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 44 | `USPTO_50K.csv:1367` | `CC(=O)C(Cl)Cl + SCCS` | `C5H8Cl2S2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
