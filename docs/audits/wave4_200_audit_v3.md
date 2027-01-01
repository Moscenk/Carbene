# Carbene Full-Stack Reaction Audit (Seed `20270104`)

- **Generated**: 2027-01-01T09:55:34.678Z
- **Source**: `50k, mit, stereo, full` from `D:\Carbene\datasets\uspto`
- **Sampled**: 200 · **Evaluated**: 200 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 19.4s · **Latency**: mean=92 ms, p50=61 ms, p95=308 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 59.5% (119/200) |
| Product Formula Hit | 24.5% (49/200) |
| Exact Canonical SMILES Hit | 20.0% (40/200) |
| Atom/Charge Conservation (no mismatch) | 59.5% (119/200) |
| ΔG Thermo Plausibility | 59.5% (119/200) |
| Mechanism Label Sanity | 59.5% (119/200) |
| Solvent Advisor Sanity | 100.0% (200/200) |
| 2D Rendering/Coords Sanity | 100.0% (200/200) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `USPTO_50K.csv` | 50 | 26.0% | 20.0% | 18.0% | 100.0% | 100.0% |
| `USPTO_MIT.csv` | 50 | 60.0% | 20.0% | 16.0% | 100.0% | 100.0% |
| `USPTO_STEREO.csv` | 50 | 82.0% | 28.0% | 24.0% | 100.0% | 100.0% |
| `USPTO_FULL.csv` | 50 | 70.0% | 30.0% | 22.0% | 100.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `no_prediction` | 81 | 40.5% |
| `product_miss` | 70 | 35.0% |
| `isomer_miss` | 9 | 4.5% |
| `stoich_diff` | 3 | 1.5% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 1 | `USPTO_50K.csv:855` | `CCOC(=O)CC1CC2CCN1CC2` | `C9H17NO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 2 | `USPTO_50K.csv:47686` | `CC(CC[N+](=O)[O-])c1ccc(-c2ccc(F)cc2)cc1` | `C16H18FN` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 3 | `USPTO_50K.csv:49463` | `CC(C)(C/C=C/C(=O)O)NC(=O)OC(C)(C)C + CN[C@H](Cc1ccc2ccccc2c1` | `C44H61N5O5` | `C12H20NO4 + C32H43N4O2` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.3，ΔG | -36 | `anhydrous_thf` | product_miss |
| 4 | `USPTO_50K.csv:4360` | `CC1(C)Cc2c(Oc3cc(F)cc(F)c3)cc(C(=O)O)cc2O1 + Cn1ccc(N)n1` | `C21H19F2N3O3` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 5 | `USPTO_50K.csv:13796` | `Cc1cc2ccccc2[nH]1 + Fc1cc(Br)ccc1OCc1ccccc1` | `C22H18FNO` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 6 | `USPTO_50K.csv:6656` | `Cc1cc(C)c(CN)c(=O)[nH]1 + Cc1nn(C2CCOCC2)c2nc(C3CC3)cc(C(=O)` | `C24H29N5O3` | `C16H18N3O3 + C8H13N2O` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.3，ΔG | -36 | `anhydrous_thf` | product_miss |
| 9 | `USPTO_50K.csv:37711` | `CC1=NC2(CCN(C(=O)OCc3ccccc3)CC2)C(=O)Nc2ccccc21` | `C14H17N3O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 11 | `USPTO_50K.csv:35763` | `CCCCc1nc2c(N)nc3ccccc3c2n1CCCCN + O=C(Cl)c1ccccc1` | `C25H29N5O` | `C25H29N5O + ClH` | 酰氯胺解成酰胺（C25H29N5O + HCl） | -54.3 | `toluene` | isomer_miss |
| 12 | `USPTO_50K.csv:44088` | `CC(C)OP(OC(C)C)OC(C)C + O=[N+]([O-])c1ccc(CBr)cc1` | `C13H20NO5P` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 13 | `USPTO_50K.csv:24535` | `COC(=S)c1cc(-c2ccccc2)n(C)c1` | `C12H11NOS` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 15 | `USPTO_50K.csv:15639` | `COC(=O)c1sc(CO[Si](C)(C)C(C)(C)C)cc1-c1ccccc1` | `C13H12O3S` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 18 | `USPTO_50K.csv:17167` | `Cc1cc(C)c2c(c1)c1c(n2C)CCN(C(=O)OC(C)(C)C)C1` | `C14H18N2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 19 | `USPTO_50K.csv:4832` | `COC(=O)c1nc(OC)ccc1OCc1ccccc1` | `C14H13NO4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 20 | `USPTO_50K.csv:16041` | `Cc1cc([N+](=O)[O-])ccc1OCCN1CCCC1` | `C13H20N2O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 21 | `USPTO_50K.csv:29253` | `COc1nc2ccc(C(O)c3cnc(C)n3C)cc2c(Cl)c1CC(C)C` | `C20H22ClN3O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 22 | `USPTO_50K.csv:46226` | `Oc1ccc(Cl)cc1[C@@H]1CN(Cc2ccccc2)C[C@H]1c1ccccc1Br` | `C23H20ClNO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 23 | `USPTO_50K.csv:30601` | `COc1ccc(C2=CCCCCCC2)cc1` | `C14H18O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 24 | `USPTO_50K.csv:45867` | `CNC1CCc2c(OCOC)cccc21 + Clc1cnc(-c2ccccc2)c(-c2ccccc2)n1` | `C28H27N3O2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 25 | `USPTO_50K.csv:126` | `CC(C)(C)OC(=O)N1CCNCC1 + CCOC(=O)CC1OB(O)c2cc(Oc3cccc(C=O)c3` | `C27H35BN2O7` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 26 | `USPTO_50K.csv:19587` | `CC(O)C1CCCCC1 + O=Cc1ccc(O)cc1` | `C15H20O2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 27 | `USPTO_50K.csv:25721` | `COC(=O)c1ccc(OCc2ccsc2)cc1O + C[Si](C)(C)CCOCCl` | `C19H26O5SSi` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 28 | `USPTO_50K.csv:26143` | `COC(=O)COc1ccc(SCc2ccc(OCc3ccc(Cl)cc3)cc2)c2c1CCC2` | `C25H23ClO4S` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 29 | `USPTO_50K.csv:9451` | `Nc1cc(C(=O)N2CCOCC2)cc(C(F)(F)F)c1` | `C12H15F3N2O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 31 | `USPTO_50K.csv:40118` | `COc1cc2c(cc1OC)CC(=O)N(CCCN(C)CCSc1ccccc1)CC2 + OO` | `C24H32N2O4S` | `` | 未命中高确定度自发路径 | — | `acetonitrile` | no_prediction |
| 32 | `USPTO_50K.csv:40272` | `CN(C)CCO + O=[N+]([O-])c1ccc2nc(Cl)ccc2c1` | `C13H15N3O3` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 33 | `USPTO_50K.csv:12830` | `CCCCC[C@@H]1CC[C@@H](C=O)CC1 + c1ccc([P+](CCCc2ccc(OC3CCCCO3` | `C26H40O2` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 34 | `USPTO_50K.csv:20414` | `CC1(C)OB(c2ccc(C(=O)NC3CC3)cc2)OC1(C)C + O=C(OCc1ccccc1)N1CC` | `C28H27N5O3` | `` | 可逆路易斯酸碱配位缔合（无不可逆共价反应） | — | `anhydrous_thf` | no_prediction |
| 35 | `USPTO_50K.csv:32542` | `COC(=O)C(CN1CCC(NC(=O)OC(C)(C)C)CC1)c1c(F)ccc2ncc(OC)nc12` | `C22H31FN4O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 36 | `USPTO_50K.csv:24126` | `C[P+](c1ccccc1)(c1ccccc1)c1ccccc1 + O=C(c1cc(Cl)c(F)c(Cl)c1F` | `C9H3Cl2F5` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 37 | `USPTO_50K.csv:960` | `CC(C)C(C(=O)NC(Cc1ccc(O)c(C(C)(C)C)c1)c1ncno1)N(C)C(=O)C(Cc1` | `C29H38FN5O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 38 | `USPTO_50K.csv:20743` | `CCOC(=O)c1coc(C(C)(C)O)n1 + C[C@@H](CN)n1ccc(-c2cc(F)c(C#N)c` | `C20H19ClFN5O3` | `C22H25ClFN5O4` | 亲核加成（C9H13NO4 → C13H12ClFN4） | -5.2 | `dcm` | product_miss |
| 39 | `USPTO_50K.csv:28315` | `CCO + CCOC(=O)C(=O)C1=COCC1` | `C10H16O5` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 41 | `USPTO_50K.csv:36663` | `COc1cc2c(c(Cl)c1Cl)C(=O)C(C)(c1ccc(F)cc1)C2` | `C16H11Cl2FO2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 42 | `USPTO_50K.csv:31653` | `COc1ccc(Cn2nc(-c3cc(C(F)(F)F)ncn3)c3c(NC(C)C)nccc32)cc1` | `C14H13F3N6` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 43 | `USPTO_50K.csv:47634` | `O=Cc1ccc(Br)s1 + OCc1ccc(B(O)O)cc1` | `C12H10O2S` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 44 | `USPTO_50K.csv:41052` | `CC(OS(C)(=O)=O)c1ccon1 + CNc1nccc(-c2c(-c3ccc(F)cc3)ncn2C2CC` | `C24H26FN7O` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 45 | `USPTO_50K.csv:8912` | `CCOC(=O)c1ncccc1-c1cc(F)ccc1F` | `C12H9F2NO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 46 | `USPTO_50K.csv:49143` | `Cc1ccc2nc(-c3ccc(NC(=O)c4ccccc4[N+](=O)[O-])cc3)sc2c1` | `C21H17N3OS` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 47 | `USPTO_50K.csv:2275` | `C=CCOC(=O)N1C[C@H](O[Si](C)(C)C(C)(C)C)C[C@H]1CCn1ccnc1` | `C13H19N3O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 48 | `USPTO_50K.csv:17655` | `CCOC(=O)CNC(=O)c1cc(Cl)ccc1OC(C)(C)c1nnc(-c2ccccc2C(F)(F)F)n` | `C25H25ClF3N5O3` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
