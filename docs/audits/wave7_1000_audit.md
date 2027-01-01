# Carbene Full-Stack Reaction Audit (Seed `20270101`)

- **Generated**: 2027-01-01T11:25:06.833Z
- **Source**: `.tmp-multi1000-eval.jsonl`
- **Sampled**: 999 · **Evaluated**: 999 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 56.4s · **Latency**: mean=56 ms, p50=28 ms, p95=203 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 72.7% (726/999) |
| Product Formula Hit | 25.2% (252/999) |
| Exact Canonical SMILES Hit | 22.5% (225/999) |
| Atom/Charge Conservation (no mismatch) | 72.2% (721/999) |
| ΔG Thermo Plausibility | 72.7% (726/999) |
| Mechanism Label Sanity | 72.7% (726/999) |
| Solvent Advisor Sanity | 100.0% (999/999) |
| 2D Rendering/Coords Sanity | 100.0% (999/999) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `USPTO_50K.csv` | 100 | 47.0% | 29.0% | 27.0% | 100.0% | 100.0% |
| `USPTO_MIT.csv` | 100 | 76.0% | 25.0% | 21.0% | 100.0% | 100.0% |
| `USPTO_STEREO.csv` | 100 | 80.0% | 19.0% | 16.0% | 100.0% | 100.0% |
| `USPTO_FULL.csv` | 100 | 83.0% | 15.0% | 13.0% | 100.0% | 100.0% |
| `FlowER_min` | 119 | 54.6% | 24.4% | 23.5% | 100.0% | 100.0% |
| `FlowER_full` | 80 | 92.5% | 25.0% | 25.0% | 100.0% | 100.0% |
| `ORDerly_AZ_ELN` | 50 | 100.0% | 92.0% | 92.0% | 100.0% | 100.0% |
| `ORDerly_USPTO1976` | 50 | 74.0% | 20.0% | 12.0% | 100.0% | 100.0% |
| `RxnINSIGHT` | 300 | 71.3% | 19.7% | 16.0% | 100.0% | 100.0% |

## Breakdown by RxnINSIGHT Reaction Class

| Class | N | Matched | Formula Hit | Exact SMILES | Solvent OK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Acylation | 28 | 96.4% | 53.6% | 42.9% | 100.0% |
| Aromatic Heterocycle Formation | 28 | 92.9% | 0.0% | 0.0% | 100.0% |
| C-C Coupling | 28 | 67.9% | 7.1% | 7.1% | 100.0% |
| Deprotection | 27 | 66.7% | 0.0% | 0.0% | 100.0% |
| Functional Group Addition | 27 | 70.4% | 44.4% | 37.0% | 100.0% |
| Functional Group Interconversion | 27 | 48.1% | 14.8% | 11.1% | 100.0% |
| Heteroatom Alkylation and Arylation | 27 | 74.1% | 37.0% | 29.6% | 100.0% |
| Miscellaneous | 27 | 63.0% | 3.7% | 3.7% | 100.0% |
| Oxidation | 27 | 48.1% | 25.9% | 25.9% | 100.0% |
| Protection | 27 | 77.8% | 29.6% | 18.5% | 100.0% |
| Reduction | 27 | 77.8% | 0.0% | 0.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `product_miss` | 474 | 47.4% |
| `no_prediction` | 273 | 27.3% |
| `stoich_diff` | 42 | 4.2% |
| `isomer_miss` | 27 | 2.7% |
| `unbalanced_atoms_charge` | 5 | 0.5% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 2 | `USPTO_50K.csv:16524` | `COc1cc(-c2ccncc2)ccc1C(=O)O + NC1CCc2ccccc21` | `C22H20N2O2` | `C13H10NO3 + C9H12N` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.3，ΔG | -36 | `dcm` | product_miss |
| 4 | `USPTO_50K.csv:47103` | `O=Cc1ccc(-c2ccccc2)c(F)c1` | `C13H11FO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 5 | `USPTO_50K.csv:41042` | `Nc1nc(-n2nc(Sc3ccccc3F)c3ncccc32)nc(N)c1[N+](=O)[O-]` | `C16H13FN8S` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 6 | `USPTO_50K.csv:40643` | `COc1ccc(F)c(F)c1C(=O)c1cnc(NC2CCN(S(C)(=O)=O)CC2O)nc1N` | `C18H19F2N5O5S` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 7 | `USPTO_50K.csv:1365` | `Fc1ccc(I)cc1 + O=c1cc(N2CCOCC2)nc2n1CC[C@@H](C(F)(F)F)N2` | `C18H18F4N4O2` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 8 | `USPTO_50K.csv:3569` | `NC(=O)C(N)Cc1ccccc1 + O=C(O)c1cc2cc(Cl)ccc2nc1Cl` | `C19H16ClN3O3` | `C10H4Cl2NO2 + C9H13N2O` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.95，Δ | -39.7 | `dcm` | product_miss |
| 9 | `USPTO_50K.csv:46805` | `CCC(C)(C)Cc1c[nH]cn1 + CN(C)S(=O)(=O)Cl` | `C11H21N3O2S` | `` | 可逆路易斯酸碱配位缔合（无不可逆共价反应） | — | `dcm` | no_prediction |
| 10 | `USPTO_50K.csv:44573` | `CCO + O=[N+]([O-])c1cc(C(F)(F)F)c(Cl)c([N+](=O)[O-])c1Nc1ncc` | `C15H9ClF6N4O5` | `C15H9ClF6N4O5 + ClH` | Sₙ1 单分子溶剂解（O=[N+]([O-])c1cc(C(F) | -35.3 | `dmf` | isomer_miss |
| 11 | `USPTO_50K.csv:45187` | `CCc1nnc(-c2cc(C(=O)O)c(C)cc2C2CC(F)(F)C2)[nH]1 + N#Cc1ccc(C2` | `C28H29F2N5O` | `C16H16F2N3O2 + C12H15N2` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.3，ΔG | -36 | `dcm` | product_miss |
| 12 | `USPTO_50K.csv:39376` | `CNC + CSc1nc(Cl)cc(Cl)n1` | `C7H10ClN3S` | `` | 物理混合溶剂（298 K 下无化学反应） | — | `dcm` | no_prediction |
| 14 | `USPTO_50K.csv:26157` | `Cc1c[nH]cn1 + N#Cc1cc(F)cc(C(F)(F)F)c1` | `C12H8F3N3` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 15 | `USPTO_50K.csv:45349` | `CC(C)(C)OC(=O)NC(C(CO[Si](C)(C)C(C)(C)C)O[Si](C)(C)C(C)(C)C)` | `C21H36FNO4Si` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 16 | `USPTO_50K.csv:24379` | `O=[N+]([O-])c1ccc(Cl)c([N+](=O)[O-])c1 + OCCO` | `C8H8N2O6` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 17 | `USPTO_50K.csv:42645` | `CCN1CCNCC1 + C[C@@H](Nc1ncnc2[nH]c(-c3ccc(C(=O)O)cc3)cc12)c1` | `C27H30N6O` | `C21H17N4O2 + C6H15N2` | Brønsted 酸碱质子转移成盐（ΔpKa = +6.3，ΔG | -36 | `dcm` | product_miss |
| 18 | `USPTO_50K.csv:19275` | `C=CCCC[Mg+] + N#Cc1ccc([C@@H]2CC[C@@H](CI)CC2)cc1` | `C19H25N` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 19 | `USPTO_50K.csv:5939` | `CCOC(=O)c1cccc(O)c1 + Cc1cccc(B(O)O)c1` | `C16H16O3` | `C16H19BO5` | 前线轨道极性成键（C9H10O3 HOMO #3 → C7H9B | -65 | `dcm` | product_miss |
| 21 | `USPTO_50K.csv:14804` | `COc1cc(C(=O)O)c(Cl)cc1[N+](=O)[O-] + Nc1ccccc1` | `C14H11ClN2O4` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 23 | `USPTO_50K.csv:39972` | `CN(C(=O)OC(C)(C)C)c1cc(Oc2ccc(Oc3ccccc3)cc2)ccc1[N+](=O)[O-]` | `C24H26N2O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 24 | `USPTO_50K.csv:11234` | `O=C(c1ccc(-c2ccccc2)o1)N1CCN(c2cccc(C(F)(F)F)c2)CC1` | `C22H21F3N2O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 25 | `USPTO_50K.csv:3458` | `CO + O=C(O)C1Oc2ccccc2C2(CC2)c2ccccc2O1` | `C18H16O4` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 26 | `USPTO_50K.csv:44010` | `CC(C)S(=O)(=O)c1cc(OCc2ccccc2)c2[nH]nc(Nc3nccs3)c2c1` | `C13H14N4O3S2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 27 | `USPTO_50K.csv:43389` | `CC(=O)c1ccc(N)cc1 + O=Cc1c(O)ccc2c1CCCO2` | `C18H19NO3` | `C18H17NO3 + H2O` | 亚胺 / 席夫碱缩合（C18H17NO3 + H₂O） | -22 | `dcm` | product_miss |
| 29 | `USPTO_50K.csv:22088` | `COc1ccc(C(CN(C)C)C2(O)CCCCC2)cc1` | `C16H25NO2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 32 | `USPTO_50K.csv:36567` | `Cn1cc(-c2ccc(N3CCC(=O)CC3)nn2)cn1 + Fc1ccc2c(c1)CCN2` | `C21H23FN6` | `C21H21FN6 + H2O` | 烯胺缩合合成（Cn1cc(-c2ccc(N3CCC(=O)CC3 | 106 | `anhydrous_thf` | product_miss |
| 34 | `USPTO_50K.csv:18733` | `O=C(O)Cc1cc(OCc2ccccc2)ccc1C(=O)O` | `C16H12O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 40 | `USPTO_50K.csv:16849` | `CC(C)(C)OC(=O)N1CCC(O)CC1 + O=C(CCl)N1CCCC1` | `C16H28N2O4` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 41 | `USPTO_50K.csv:25155` | `O=C(NCc1ccc(Cl)cc1Cl)c1ccc(F)nc1 + Oc1ccc(F)cc1` | `C19H13Cl2FN2O2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 43 | `USPTO_50K.csv:37408` | `CCc1nc(C)ccc1C(=O)OC` | `C9H13NO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 44 | `USPTO_50K.csv:31985` | `O=C(c1ccccc1)c1ccc2nccnc2c1` | `C15H12N2O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 45 | `USPTO_50K.csv:13923` | `Clc1cc(NC2CCOCC2)c2[nH]c(C3=N[C@H](CCN4CCNCC4)CS3)cc2c1 + O=` | `C25H32ClN9O2S` | `C3H3N4O2 + C22H31ClN5OS` | Brønsted 酸碱质子转移成盐（ΔpKa = +5.74，Δ | -32.8 | `dcm` | product_miss |
| 47 | `USPTO_50K.csv:40979` | `CC1CCNCC1 + Fc1cc(F)c(-c2c(Cl)nc3ncncc3c2Cl)c(F)c1` | `C19H16ClF3N4` | `C19H16ClF3N4 + ClH` | 芳香亲核取代 SₙAr（C13H4Cl2F3N3 + C6H13 | -61 | `dcm` | isomer_miss |
| 49 | `USPTO_50K.csv:29535` | `CI + Cc1cc2c(=O)[nH]c(Cn3cc(CO)c(C(F)(F)F)n3)nc2s1` | `C14H13F3N4O2S` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 50 | `USPTO_50K.csv:46008` | `CC[Mg+] + CON(C)C(=O)c1ccc(O)nc1` | `C8H9NO2` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 51 | `USPTO_50K.csv:18592` | `CCCC(C(=O)OC)c1c(C)nc(-c2ccccc2)nc1-c1ccc2c(c1)CCCO2` | `C25H26N2O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 52 | `USPTO_50K.csv:34351` | `CC(=O)c1cnc2ccc(Cl)nc2c1Cl + CN(C)C[C@@H]1CC[C@@H](N)CC1` | `C19H25ClN4O` | `C19H24Cl2N4 + H2O` | 亚胺 / 席夫碱缩合（C19H24Cl2N4 + H₂O） | -22 | `dcm` | product_miss |
| 53 | `USPTO_50K.csv:24356` | `Cn1nnc(N(Cc2cc(C(F)(F)F)cc(C(F)(F)F)c2)Cc2cc(C(F)(F)F)ccc2Br` | `C20H13F9N6` | `` | 未命中高确定度自发路径 | — | `dmf` | no_prediction |
| 54 | `USPTO_50K.csv:5121` | `CC(C)(C)OC(=O)N1CCNCC1 + Clc1cccc(Cc2cnc3c(Cl)cccc3c2)c1` | `C25H28ClN3O2` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
| 55 | `USPTO_50K.csv:25182` | `CCOC(=O)CCN + O=Cc1cccs1` | `C10H15NO2S` | `C10H13NO2S + H2O` | 亚胺 / 席夫碱缩合（C10H13NO2S + H₂O） | -22 | `dcm` | product_miss |
| 56 | `USPTO_50K.csv:7654` | `CC(C)(C)OC(=O)N1CCC(CCc2noc3c(COS(C)(=O)=O)c(OCc4ccc(C#N)cc4` | `C30H38N4O4` | `C27H32N4O6S + C4H10O` | 酯氨解生成酰胺（C29H35N3O7S + C2H7N） | -34 | `anhydrous_thf` | product_miss |
| 57 | `USPTO_50K.csv:44062` | `Brc1ccccn1 + CC(C)(C)OC(=O)N1CCC(=Cc2cccc(O)c2)CC1` | `C22H26N2O3` | `` | 未命中高确定度自发路径 | — | `anhydrous_thf` | no_prediction |
