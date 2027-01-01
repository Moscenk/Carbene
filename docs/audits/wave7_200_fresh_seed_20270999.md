# Carbene Full-Stack Reaction Audit (Seed `20270999`)

- **Generated**: 2027-01-01T11:33:47.750Z
- **Source**: `50k, mit, stereo, full` from `D:\Carbene\datasets\uspto`
- **Sampled**: 200 · **Evaluated**: 200 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 14.6s · **Latency**: mean=71 ms, p50=41 ms, p95=262 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 69.0% (138/200) |
| Product Formula Hit | 29.0% (58/200) |
| Exact Canonical SMILES Hit | 24.5% (49/200) |
| Atom/Charge Conservation (no mismatch) | 68.0% (136/200) |
| ΔG Thermo Plausibility | 69.0% (138/200) |
| Mechanism Label Sanity | 69.0% (138/200) |
| Solvent Advisor Sanity | 100.0% (200/200) |
| 2D Rendering/Coords Sanity | 100.0% (200/200) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `USPTO_50K.csv` | 50 | 34.0% | 20.0% | 16.0% | 100.0% | 100.0% |
| `USPTO_MIT.csv` | 50 | 78.0% | 36.0% | 28.0% | 100.0% | 100.0% |
| `USPTO_STEREO.csv` | 50 | 84.0% | 30.0% | 24.0% | 100.0% | 100.0% |
| `USPTO_FULL.csv` | 50 | 80.0% | 30.0% | 30.0% | 100.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `product_miss` | 80 | 40.0% |
| `no_prediction` | 62 | 31.0% |
| `isomer_miss` | 9 | 4.5% |
| `stoich_diff` | 5 | 2.5% |
| `unbalanced_atoms_charge` | 2 | 1.0% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 1 | `USPTO_50K.csv:46066` | `CC1(C)OB(c2ccc3[nH]c(=O)oc3c2)OC1(C)C + Fc1ccc(-c2cccc(Br)n2` | `C18H11FN2O2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 2 | `USPTO_50K.csv:3531` | `COc1nc(C)c(N2CCCn3c2nc2c(Cl)ccc(CO)c23)c(C)n1` | `C18H18ClN5O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 3 | `USPTO_50K.csv:33862` | `CCOC(=O)[C@H]1O[C@@H]1C(=O)O + CO[C@H](c1ccccc1)[C@@H](N)CC(` | `C19H27NO5` | `C6H7O5 + C13H22NO` | Brønsted 酸碱质子转移成盐（ΔpKa = +5.74，Δ | -32.8 | `dcm` | product_miss |
| 5 | `USPTO_50K.csv:15990` | `CCCC[Sn](CCCC)(CCCC)c1scc(P(=O)(OCC)OCC)c1P(=O)(OCC)OCC + CC` | `C24H42O12P4S2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 6 | `USPTO_50K.csv:32786` | `COc1ccccc1C1(O)C(C)CCC2CNCC21 + O=C(O)Cc1c[nH]c2ccccc12` | `C26H30N2O3` | `C10H8NO2 + C16H24NO2` | Brønsted 酸碱质子转移成盐（ΔpKa = +5.04，Δ | -28.8 | `dcm` | product_miss |
| 8 | `USPTO_50K.csv:7106` | `CNCCNC + Fc1ccccn1` | `C9H15N3` | `` | 物理混合溶剂（298 K 下无化学反应） | — | `dcm` | no_prediction |
| 9 | `USPTO_50K.csv:12576` | `COC(=O)C1CCC(c2ncc(-c3ccc(NC(=O)Nc4ccc(Oc5ccccc5)cc4)cc3)s2)` | `C29H27N3O4S` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 10 | `USPTO_50K.csv:15119` | `COC(=O)c1cnc(CCOC2CCCCO2)cn1` | `C12H16N2O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 11 | `USPTO_50K.csv:48652` | `N#CCc1csc2ccc(F)cc12` | `C10H10FNS` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 12 | `USPTO_50K.csv:10266` | `CC(C)(CN)CO + COC(=O)C(C)(Br)c1ccc(Cl)cc1` | `C15H22ClNO3` | `C14H19BrClNO2 + CH4O` | 酯氨解生成酰胺（C10H10BrClO2 + C5H13NO） | -34 | `dcm` | product_miss |
| 13 | `USPTO_50K.csv:19611` | `Cn1cc([N+](=O)[O-])ccc1=O` | `C6H8N2O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 14 | `USPTO_50K.csv:41054` | `CCc1[nH]n(C2CCCC2)c2nc(CO)nc(=O)c1-2 + CS(=O)(=O)Cl` | `C14H20N4O4S` | `C14H20N4O4S + ClH` | 磺酰胺化（CH3ClO2S + C13H18N4O2 → R–S | -68 | `anhydrous_thf` | isomer_miss |
| 15 | `USPTO_50K.csv:7075` | `N#Cc1cccc2c1Cc1c-2[nH]c(=O)c2nccn12` | `C14H12N4O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 16 | `USPTO_50K.csv:6079` | `C=C(C)c1cc(CC#N)ccc1OC` | `C12H15NO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 17 | `USPTO_50K.csv:7086` | `CCCI + O=C(NCC1CCCCC1)c1nc(O)ccc1NC(=O)c1ccc(Cn2ccnn2)c2cccc` | `C30H34N6O3` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 18 | `USPTO_50K.csv:14973` | `O=C1C=C2CCCc3cc(O)ccc3C2(Cc2ccccc2)CC1` | `C22H24O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 19 | `USPTO_50K.csv:36301` | `CCC(N)=S + O=C(CBr)c1ccc(F)cc1` | `C11H10FNS` | `C11H12FNOS + BrH` | 碱促亲核 N-烷基化（C3H7NS + C8H6BrFO → C | -54 | `dcm` | product_miss |
| 21 | `USPTO_50K.csv:31253` | `O=C(O)C(C(Oc1ccc(F)cc1[N+](=O)[O-])C(F)(F)F)N(Cc1ccccc1)Cc1c` | `C24H22F4N2O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 22 | `USPTO_50K.csv:11425` | `C=O + CN(C)C(=O)[C@@H]1C[C@@H](O)CN1` | `C8H16N2O2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 23 | `USPTO_50K.csv:36243` | `CC(C)(C)OC(=O)CBr + C[C@@H](NC(=O)[C@H]1C[C@@H]1c1ccc(O)cc1)` | `C25H29F3N2O5` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 24 | `USPTO_50K.csv:22731` | `CC(C)(C)OC(=O)N1CCC[C@@H](n2nc(I)c3c(N)ncnc32)C1 + CC1(C)OB(` | `C27H28F2N6O3` | `` | 可逆路易斯酸碱配位缔合（无不可逆共价反应） | — | `anhydrous_thf` | no_prediction |
| 27 | `USPTO_50K.csv:13759` | `Clc1ncc2cccc(Br)c2n1 + Nc1cccc(B(O)O)c1` | `C14H10ClN3` | `C14H11BBrN3O2 + ClH` | 芳香亲核取代 SₙAr（C8H4BrClN2 + C6H8BNO | -61 | `dcm` | product_miss |
| 28 | `USPTO_50K.csv:8090` | `CC(C)(C)OC(=O)N1CCC[C@@H](n2nc(-c3ccc(Oc4ccccc4F)cc3)c3c(N)n` | `C22H21FN6O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 29 | `USPTO_50K.csv:19779` | `Cc1ccc(B(O)O)cc1 + O=S(=O)(c1ccc(Br)s1)n1cccc1` | `C15H13NO2S2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 30 | `USPTO_50K.csv:10771` | `C[C@@H](CO)CBr + Cc1cc(O)cc(C)c1Br` | `C12H17BrO2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 31 | `USPTO_50K.csv:28146` | `COC(=O)c1cc(B2OC(C)(C)C(C)(C)O2)cc(-c2ccc(C)cn2)c1 + Cc1ncc(` | `C19H17N3O2` | `` | 未命中高确定度自发路径 | — | `dcm` | no_prediction |
| 33 | `USPTO_50K.csv:3770` | `CC1(C)OB(c2cnc3[nH]ccc3c2)OC1(C)C + COc1cccc(Nc2nc(Cl)nc3c2c` | `C20H17N7O` | `` | 可逆路易斯酸碱配位缔合（无不可逆共价反应） | — | `dcm` | no_prediction |
| 34 | `USPTO_50K.csv:14518` | `O=C1c2ccc([N+](=O)[O-])cc2C(=O)c2c1cccc2[N+](=O)[O-]` | `C14H8N2O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmf` | no_prediction |
| 35 | `USPTO_50K.csv:23108` | `CC(C)(C)C(=O)C(CCCn1ccc2cccc(Cl)c21)n1cncn1` | `C19H25ClN4O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 36 | `USPTO_50K.csv:17330` | `Cn1cccc1-c1cncc(NC(=O)OC(C)(C)C)c1` | `C10H11N3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 37 | `USPTO_50K.csv:17650` | `CCCc1nc2c(cc1C(=O)OC)C(=O)N(C1CCN(Cc3cc(C4CC4)c(-c4cccc(F)c4` | `C35H40FN3O4` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 38 | `USPTO_50K.csv:42741` | `CS(=O)(=O)Cl + O=C(Nc1ccc(Oc2ccnc3cc(-c4ccc(CO)cn4)sc23)c(F)` | `C24H21FN4O5S2` | `C24H21FN4O5S2 + ClH` | 磺酸酯化（CH3ClO2S + C23H19FN4O3S → R | -68 | `dcm` | isomer_miss |
| 39 | `USPTO_50K.csv:46595` | `CC(C)(C)OC(=O)N1CCOc2ccc(C=O)cc21` | `C9H9NO2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 40 | `USPTO_50K.csv:36869` | `CC(C)(C)OC(=O)N(Cc1ccccc1)Cc1cccc2cc[nH]c12` | `C21H26N2O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 41 | `USPTO_50K.csv:35887` | `CCOC(=O)c1cccc(-n2cccc2)c1` | `C11H11NO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 42 | `USPTO_50K.csv:11878` | `COC(=O)c1ccccc1-n1cccc1` | `C11H11NO` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `anhydrous_thf` | no_prediction |
| 43 | `USPTO_50K.csv:12500` | `CCOC(=O)c1cc(-c2ccn[nH]2)n[nH]1` | `C7H6N4O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 46 | `USPTO_50K.csv:130` | `C1CN(CCN2CCOCC2)CCN1 + COc1ccccc1[C@H](c1cccc2ccccc12)[C@@](` | `C32H38N4O3` | `C22H18NO3 + C10H22N3O` | Brønsted 酸碱质子转移成盐（ΔpKa = +5.74，Δ | -32.8 | `dcm` | product_miss |
| 47 | `USPTO_50K.csv:6198` | `CCOC(=O)C1CCC(Cc2nc3ccccc3c(=O)[nH]2)CC1` | `C16H18N2O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
| 48 | `USPTO_50K.csv:39829` | `COC(=O)CCC(=O)c1ccc(-c2ccc(C(F)(F)F)cc2)cc1` | `C17H13F3O3` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dcm` | no_prediction |
