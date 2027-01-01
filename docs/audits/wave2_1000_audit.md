# Carbene Full-Stack Reaction Audit (Seed `20270102`)

- **Generated**: 2027-01-01T05:58:20.392Z
- **Source**: `.tmp-wave2-1000.jsonl`
- **Sampled**: 1000 · **Evaluated**: 999 · **Parse-skipped**: 1 · **Crashes**: 0
- **Elapsed**: 88.3s · **Latency**: mean=88 ms, p50=31 ms, p95=354 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 52.0% (519/999) |
| Product Formula Hit | 17.8% (178/999) |
| Exact Canonical SMILES Hit | 14.3% (143/999) |
| Atom/Charge Conservation (no mismatch) | 35.5% (355/999) |
| ΔG Thermo Plausibility | 52.0% (519/999) |
| Mechanism Label Sanity | 52.0% (519/999) |
| Solvent Advisor Sanity | 100.0% (999/999) |
| 2D Rendering/Coords Sanity | 100.0% (999/999) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `USPTO_50K.csv` | 100 | 32.0% | 12.0% | 11.0% | 100.0% | 100.0% |
| `USPTO_MIT.csv` | 100 | 70.0% | 4.0% | 3.0% | 100.0% | 100.0% |
| `USPTO_STEREO.csv` | 100 | 64.0% | 14.0% | 8.0% | 100.0% | 100.0% |
| `USPTO_FULL.csv` | 100 | 73.0% | 13.0% | 9.0% | 100.0% | 100.0% |
| `FlowER_min` | 119 | 42.0% | 23.5% | 23.5% | 100.0% | 100.0% |
| `FlowER_full` | 80 | 82.5% | 26.3% | 25.0% | 100.0% | 100.0% |
| `ORDerly_AZ_ELN` | 50 | 100.0% | 94.0% | 64.0% | 100.0% | 100.0% |
| `ORDerly_USPTO1976` | 50 | 68.0% | 14.0% | 10.0% | 100.0% | 100.0% |
| `RxnINSIGHT` | 300 | 26.7% | 10.7% | 9.0% | 100.0% | 100.0% |

## Breakdown by RxnINSIGHT Reaction Class

| Class | N | Matched | Formula Hit | Exact SMILES | Solvent OK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Acylation | 28 | 75.0% | 57.1% | 46.4% | 100.0% |
| Aromatic Heterocycle Formation | 28 | 46.4% | 0.0% | 0.0% | 100.0% |
| C-C Coupling | 28 | 42.9% | 10.7% | 7.1% | 100.0% |
| Deprotection | 27 | 0.0% | 0.0% | 0.0% | 100.0% |
| Functional Group Addition | 27 | 33.3% | 14.8% | 11.1% | 100.0% |
| Functional Group Interconversion | 27 | 18.5% | 11.1% | 11.1% | 100.0% |
| Heteroatom Alkylation and Arylation | 27 | 25.9% | 7.4% | 7.4% | 100.0% |
| Miscellaneous | 27 | 25.9% | 0.0% | 0.0% | 100.0% |
| Oxidation | 27 | 0.0% | 0.0% | 0.0% | 100.0% |
| Protection | 27 | 22.2% | 14.8% | 14.8% | 100.0% |
| Reduction | 27 | 0.0% | 0.0% | 0.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `no_prediction` | 480 | 48.0% |
| `product_miss` | 341 | 34.1% |
| `stoich_diff` | 184 | 18.4% |
| `unbalanced_atoms_charge` | 164 | 16.4% |
| `isomer_miss` | 35 | 3.5% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 1 | `USPTO_50K.csv:40975` | `N + O=C(O)c1cn(-c2ccnc(Cl)c2)cc1-c1ccccc1Cl` | `C16H11Cl2N3O` | `C16H9Cl2N2O2 + H4N` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.3，ΔG | -36 | `anhydrous_thf` | product_miss |
| 3 | `USPTO_50K.csv:39453` | `CCCI + O=C1Nc2ccccc2Nc2cscc21` | `C14H14N2OS` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 4 | `USPTO_50K.csv:1399` | `CC(C)(C)OC(=O)N[C@@H]1C[C@H]1c1ccc(N)cc1 + O=C(O)c1cccc(N2CC` | `C26H31N3O4` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 5 | `USPTO_50K.csv:39711` | `CO + O=C(O)c1ccc(Cl)c(Cl)c1Sc1ccccc1` | `C14H10Cl2O2S` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 6 | `USPTO_50K.csv:24778` | `COCC(=O)Nc1cc2c(cc1F)CC(=O)N2 + Cc1c(C=O)[nH]c2c1C(=O)N(CCN1` | `C26H30FN5O5` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 7 | `USPTO_50K.csv:44862` | `COC(=O)[C@@H](N)CC(C)C + O=C(O)c1cnc(N2CCC(F)(F)CC2)c(OCC2CC` | `C23H34F2N4O4` | `C16H20F2N3O3 + C7H16NO2` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.3，ΔG | -36 | `anhydrous_thf` | product_miss |
| 8 | `USPTO_50K.csv:26581` | `C#CC(O)CCCCCCCC + CCCC[SnH](CCCC)CCCC` | `C23H48OSn` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 9 | `USPTO_50K.csv:26711` | `O=C(O)CCCCC[P+](c1ccccc1)(c1ccccc1)c1ccccc1 + O=Cc1ccccc1` | `C13H16O2` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 10 | `USPTO_50K.csv:29785` | `Cc1[nH]c(=O)c(C#N)cc1-c1ccc(OCCCN2C(=O)c3ccccc3C2=O)cc1` | `C16H17N3O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 11 | `USPTO_50K.csv:38906` | `CC(C)(CC(O)(Cn1ccc(=O)c2ccccc21)C(F)(F)F)c1cccc(C2(C)OCCO2)c` | `C24H24F3NO3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 12 | `USPTO_50K.csv:4918` | `C=CC(C)(C)O + COc1ccc(O)cc1` | `C12H16O2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 13 | `USPTO_50K.csv:28629` | `CCOC(=O)c1nc(C#N)c2c(-c3ccc(OC)cc3)noc2c1O + NCC(=O)O` | `C17H12N4O6` | `C19H18N4O7` | 亲核加成（C2H5NO2 → C17H13N3O5） | -5.2 | `dcm` | product_miss |
| 14 | `USPTO_50K.csv:42621` | `N#Cc1cc(-c2ccccc2)c(=O)n2c1-c1sccc1CC2` | `C18H16N2OS` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 15 | `USPTO_50K.csv:47637` | `CCOC(=O)C1CCNCC1 + O=C(O)c1ncoc1-c1ccccc1` | `C18H20N2O4` | `C10H6NO3 + C8H16NO2` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.3，ΔG | -36 | `dcm` | product_miss |
| 16 | `USPTO_50K.csv:23012` | `CC(=O)c1ccc(CBr)cc1 + Cn1ncc(C(=O)c2ccc(Cl)cc2Cl)c1O` | `C20H16Cl2N2O3` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 17 | `USPTO_50K.csv:41461` | `CCCc1ccccc1O + CI` | `C10H14O` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 18 | `USPTO_50K.csv:27256` | `NS(=O)(=O)c1ccc(Br)s1 + [C-]#N` | `C5H4N2O2S2` | `C5H4BrN2O2S2` | 亲核加成（C4H4BrNO2S2 → CN） | -5.2 | `dmf` | product_miss |
| 19 | `USPTO_50K.csv:17726` | `CC(C)CCC(CC(O)C(N)Cc1ccccc1)S(=O)(=O)c1ccccc1 + O=C(O)c1cnc2` | `C31H35N3O4S` | `C9H5N2O2 + C22H32NO3S` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.3，ΔG | -36 | `dcm` | product_miss |
| 20 | `USPTO_50K.csv:24646` | `COC(=O)c1c(C)cccc1Br + O=C1CCC(=O)N1Br` | `C9H8Br2O2` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 21 | `USPTO_50K.csv:7261` | `CC(C)(C)OC(=O)N[C@H]1CCCCN(Cc2ccccc2)C1=O` | `C13H18N2O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 22 | `USPTO_50K.csv:5909` | `CCOC(=O)c1c(N)nn2c(-c3ccc(C(F)(F)F)cc3)c(-c3ccccc3Cl)cnc12 +` | `C26H22ClF3N4O2` | `C26H23Cl2F3N4O2 + ClH` | 双分子亲核取代 N-烷基化（C26H23Cl2F3N4O2 +  | -54.3 | `anhydrous_thf` | product_miss |
| 25 | `USPTO_50K.csv:10634` | `CN(C)CCOc1ccccc1OCCO + C[C@@H]1CNCCN1c1nccnc1Cl` | `C21H31N5O3` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 26 | `USPTO_50K.csv:10603` | `CC(=O)NCc1cc(F)ccc1S(=O)(=O)Cl + NC1CC1` | `C12H15FN2O3S` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 28 | `USPTO_50K.csv:10880` | `CCOC(=O)Cc1cccc(OCc2c(C)cccc2C)c1` | `C17H18O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 29 | `USPTO_50K.csv:18119` | `CCc1c[nH]c2ncc(C=O)c(Cl)c12 + CNN` | `C11H12N4` | `C11H13ClN4 + H2O` | 亚胺 / 席夫碱缩合（C11H13ClN4 + H₂O） | 40 | `dcm` | product_miss |
| 30 | `USPTO_50K.csv:28243` | `C=[N+]=[N-] + O=C(O)C=Cc1ccc(Cl)c([N+](=O)[O-])c1` | `C10H8ClNO4` | `C10H8ClN3O4` | 前线轨道极性成键（CH2N2 HOMO #3 → C9H6ClN | -65 | `dmf` | product_miss |
| 31 | `USPTO_50K.csv:47493` | `Nc1cccc2c1cnn2CCN1CCCC1 + O=C(O)Cc1cccc(Oc2ccccc2)c1` | `C27H28N4O2` | `C14H11O3 + C13H19N4` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.19，Δ | -35.3 | `dcm` | product_miss |
| 32 | `USPTO_50K.csv:45458` | `C=C[C@@H]1C[C@]1(NC(=O)[C@@H]1C[C@@H]2CN1C(=O)[C@H](C1CCCC1)` | `C45H59N5O10S` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 33 | `USPTO_50K.csv:27320` | `O=Cc1c(OCCO)cccc1OCCO + [NH4+]` | `C11H17NO4` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 34 | `USPTO_50K.csv:12993` | `CCOC(=O)CCCN + Cc1c2c(cn1C)N(C)C(=O)C(O)N=C2c1ccccc1Cl` | `C22H27ClN4O3` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 35 | `USPTO_50K.csv:29034` | `CC(C)(C)OC(=O)NC12CCC1CNC2 + O=C(O)c1cn(C2CC2)c2c(Cl)c(F)c(F` | `C24H27ClFN3O5` | `C13H7ClF2NO3 + C11H21N2O2` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.75，Δ | -38.5 | `anhydrous_thf` | product_miss |
| 36 | `USPTO_50K.csv:34706` | `COc1ccc(C(C)(C)N)cc1 + C[C@]12CC[C@H]3[C@@H](CC=C4C=C(C#N)CC` | `C31H40N2O2` | `C21H26NO2 + C10H16NO` | Brønsted 酸碱质子转移成盐（ΔpKa = +5.74，Δ | -32.8 | `toluene` | product_miss |
| 37 | `USPTO_50K.csv:42465` | `CC(C)(C)C(=O)OCC[C@@H]1OC2(CCCC2)O[C@H]1c1ccccc1` | `C15H20O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 38 | `USPTO_50K.csv:47673` | `CC(C)O + O=C(O)c1ccc(I)cc1` | `C10H11IO2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 39 | `USPTO_50K.csv:23520` | `C[Mg+] + Cc1noc(-c2ccccc2)c1C=O` | `C12H13NO2` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 41 | `USPTO_50K.csv:22175` | `C[C@@H](NC(=O)OCc1ccccc1)c1ccc(C(=O)Nc2ccnc3[nH]ccc23)cc1` | `C16H16N4O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 42 | `USPTO_50K.csv:36669` | `COC(=O)c1ccc(Br)cc1OC(F)(F)F` | `C8H4BrF3O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 43 | `USPTO_50K.csv:14261` | `CCCN=C=O + Nc1ncc2cc(-c3c(Cl)cccc3Cl)c(N)nc2n1` | `C17H16Cl2N6O` | `C17H16Cl2N6O` | 异氰酸酯亲核加成成脲（CCCN=C=O + Nc1ncc2cc( | -82 | `dcm` | isomer_miss |
| 44 | `USPTO_50K.csv:18786` | `CCOC(=O)C(CC(=O)c1ccccc1)C(C)=O + Nc1cccc([N+](=O)[O-])c1` | `C20H18N2O4` | `C20H20N2O5 + H2O` | 亚胺 / 席夫碱缩合（C20H20N2O5 + H₂O） | 40 | `dmf` | product_miss |
| 48 | `USPTO_50K.csv:19120` | `CCI + COCCCc1cc(CN(C(=O)[C@H]2CN(C(=O)OC(C)(C)C)CC[C@]2(O)c2` | `C36H50F2N2O7` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
