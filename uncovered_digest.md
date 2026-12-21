# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）

- 更新日期：`2026-12-21` | 去重后待审模式总数：**630**（本次新增 **25**）
- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。

| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |
| ---: | :--- | :--- | :--- | :--- |
| 26 | `other_organic+water_or_alcohol|solv:neat|T:high_T` | 丙二酸 + 水 (neat, 430.15K) | 不反应 (-) | PENDING |
| 10 | `aromatic_hydrocarbon+halogen+organohalide|solv:dcm|T:ambient` | 苯 + 液溴 + 三溴化铁 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 10 | `aromatic_hydrocarbon+halogen|solv:dcm|T:ambient` | 苯 + 液溴 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 8 | `azide+organohalide|solv:dmso|T:warm` | 1-溴丁烷 + 叠氮化钠 (dmso, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 8 | `azide+organohalide|solv:protic_alcohol|T:warm` | 1-溴丁烷 + 叠氮化钠 (protic_alcohol, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 8 | `carbonyl+metal_hydride|solv:anhydrous_thf|T:ambient` | 苯甲醛 + 氢化铝锂 (anhydrous_thf, 273.15K) | 反应 (carbonyl_reduction) | PENDING |
| 8 | `other_organic+water_or_alcohol|solv:neat|T:ambient` | 丙二酸 + 水 (neat, 298.15K) | 不反应 (-) | PENDING |
| 7 | `peroxide+water_or_alcohol|solv:water|T:ambient` | 过氧化氢 + 水 (water, 298.15K) | 不反应 (-) | PENDING |
| 6 | `amine+other_organic|solv:acetonitrile|T:ambient` | 萘啶酸 + 2-(2-hydroxybenzoyl)oxybenzoic acid (acetonitrile, 298.15K) | 反应 (-) | PENDING |
| 6 | `amine+other_organic|solv:acetonitrile|T:warm` | 2-chloro-6-(trichloromethyl)pyridine + 2-phenylchromen-4-one (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 5 | `amine+amine+other_organic|solv:acetonitrile|T:warm` | (3E)-3-(dimethylcarbamoylimino)-1,1-dimethylurea + S-ethyl N,N-bis(2-methylpropyl)carbamothioate + (2S,3R)-2-amino-3-hydroxy-3-(4-hydroxyphenyl)propanoic acid (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 5 | `amine+other_organic|solv:dcm|T:warm` | 4-methylbenzoic acid + diethyl (6-methyl-2-propan-2-ylpyrimidin-4-yl) phosphate (dcm, 353.15K) | 反应 (-) | PENDING |
| 5 | `amine+other_organic|solv:dmf|T:warm` | N-bromoacetamide + 3-methylbutyl 3-methylbutanoate (dmf, 353.15K) | 不反应 (-) | PENDING |
| 4 | `amine+amine+other_organic+other_organic|solv:neat|T:ambient` | 1,2,3,4-tetramethylbenzene + 2-[2-[bis(carboxymethyl)amino]ethyl-(2-hydroxyethyl)amino]acetic acid + 2-(2-hydroxyethyldisulfanyl)ethanol + pyridine-4-carbaldehyde (neat, 321.57K) | 不反应 (-) | PENDING |
| 4 | `amine+amine|solv:neat|T:high_T` | pyrazine-2-carboxylic acid + (2S)-2-acetamidobutanedioic acid (neat, 1120.61K) | 不反应 (-) | PENDING |
| 4 | `amine+organohalide|solv:toluene|T:ambient` | 1,1,2-trichloro-1,2,2-trifluoroethane + 6-chloro-3H-1,3-benzoxazol-2-one (toluene, 298.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic+other_organic+other_organic|solv:toluene|T:high_T` | 5-methylhexane-2,3-dione + N-benzyl-2-(2-nitroimidazol-1-yl)acetamide + 靛蓝 + 2-tert-butylbenzene-1,4-diol (toluene, 422.58K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic+other_organic|solv:dmf|T:warm` | 1-(4-hydroxy-3-methoxyphenyl)decan-3-one + 1,3-bis(2-isocyanatopropan-2-yl)benzene + 2,4,6,8-tetrahydroxy-1,3,5,7,2lambda5,4lambda5,6lambda5,8lambda5-tetraoxatetraphosphocane 2,4,6,8-tetraoxide (dmf, 333.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic+other_organic|solv:toluene|T:ambient` | N-(4-nitrosophenyl)hydroxylamine + dihydroperoxy(trioxidanyl)oxidanium + phenylmethanethiol (toluene, 298.15K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+other_organic+other_organic+other_organic|solv:anhydrous_thf|T:high_T` | 2-(2-hydroxyethyldisulfanyl)ethanol + 11H-benzo[a]fluorene + [2,2,4-trimethyl-3-(2-methylpropanoyloxy)pentyl] 2-methylpropanoate + 2,6-dichlorobenzenecarbothioamide + octadecan-1-amine (anhydrous_thf, 416.05K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+other_organic|solv:anhydrous_thf|T:cold` | 3,5,7-trihydroxy-2-phenylchromen-4-one + 2-ethenylpyridine + (2S)-2-[[(2S)-2-aminopropanoyl]amino]-3-(4-hydroxyphenyl)propanoic acid (anhydrous_thf, 207.91K) | 反应 (-) | PENDING |
| 3 | `amine+amine|solv:dmf|T:ambient` | methylcarbamodithioic acid + naphthalene-1,5-diamine (dmf, 298.15K) | 不反应 (-) | PENDING |
| 3 | `amine+ester+other_organic|solv:neat|T:ambient` | 3-(3-hydroxyphenyl)propanoic acid + 2,2-dimethyl-1,3-dioxane-4,6-dione + 2-[(5-methyl-2-propan-2-ylphenoxy)methyl]-4,5-dihydro-1H-imidazole (neat, 314.39K) | 反应 (acid_base) | PENDING |
| 3 | `amine+ester|solv:toluene|T:warm` | 1,3-thiazolidine-2,4-dione + dibutyl (Z)-but-2-enedioate (toluene, 353.15K) | 不反应 (-) | PENDING |
| 3 | `amine+organohalide+other_organic+other_organic|solv:neat|T:ambient` | 2-cyclohexylethanol + 1,1-二氯乙烯 + (3R,5S)-3-hydroxy-1-methyl-5-pyridin-3-ylpyrrolidin-2-one + benzyl formate (neat, 318.15K) | 不反应 (-) | PENDING |
| 3 | `amine+other_organic|solv:anhydrous_thf|T:warm` | 联苯胺 + 2-butyl-2-ethylpropane-1,3-diol (anhydrous_thf, 353.15K) | 不反应 (-) | PENDING |
| 3 | `amine+other_organic|solv:dcm|T:ambient` | propan-2-amine + oxan-2-one (dcm, 298.15K) | 不反应 (-) | PENDING |
| 3 | `organohalide+other_organic|solv:toluene|T:warm` | 2-(3-fluoro-4-phenylphenyl)propanoic acid + 4-(2-hydroxyethyl)benzene-1,2-diol (toluene, 333.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine&ester+ester|solv:toluene|T:warm` | 3-butyl-3H-2-benzofuran-1-one + 5-ethyl-3,5-dimethyl-1,3-oxazolidine-2,4-dione + (2S)-2-amino-5-[[amino(dimethylamino)methylidene]amino]pentanoic acid (toluene, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+amine+amine+other_organic+other_organic|solv:acetonitrile|T:ambient` | ethane-1,2-disulfonic acid + 戊二酸 + heptan-2-amine + 1-(4-chlorophenyl)-2-methylpropan-2-amine + 4-methylhexan-2-amine + 2-[2-[bis(carboxymethyl)amino]ethyl-(2-hydroxyethyl)amino]acetic acid (acetonitrile, 322.33K) | 反应 (acid_base) | PENDING |
| 2 | `amine+amine+amine+amine+other_organic+other_organic|solv:anhydrous_thf|T:high_T` | 2,7-dimethylacridine-3,6-diamine + octan-2-ol + 2,3,5,6,7,8-hexahydro-1H-cyclopenta[b]quinolin-9-amine + N-butyl-N-phenylacetamide + 二異氰酸甲苯 + 2-ethylbutyl prop-2-enoate (anhydrous_thf, 434.73K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+amine+amine+other_organic|solv:dcm|T:ambient` | N-ethylaniline + 3-methylbutanal + 2-amino-3-(methylamino)propanoic acid + 1H-1,2,4-triazol-5-amine + 4-二甲氨基吡啶 (dcm, 281.62K) | 反应 (-) | PENDING |
| 2 | `amine+amine+amine+organosilicon|solv:toluene|T:high_T` | 四氯化硅 + 1,2-dimethylimidazole + 3-aminopropane-1-sulfonic acid + N-phenyl-4-propan-2-yloxyaniline (toluene, 600.09K) | 反应 (acid_base) | PENDING |
| 2 | `amine+amine+amine+other_organic+other_organic+other_organic|solv:neat|T:ambient` | 2,5-dihydroxybenzenesulfonic acid + 塔崩 + 舒马曲坦 + pyrazin-2-ylmethanethiol + 2-amino-3-chloronaphthalene-1,4-dione + 甲基叔丁基醚 (neat, 274.57K) | 反应 (acid_base) | PENDING |
| 2 | `amine+amine+amine+other_organic+other_organic|solv:anhydrous_thf|T:ambient` | (2S)-2-amino-3-thiophen-2-ylpropanoic acid + 4-benzylphenol + 4,6,6,7,8,8-hexamethyl-1,3,4,7-tetrahydrocyclopenta[g]isochromene + N,2,3-trimethyl-2-propan-2-ylbutanamide + 2-chloro-N-(2-chloroethyl)ethanamine (anhydrous_thf, 309.12K) | 反应 (-) | PENDING |
| 2 | `amine+amine+amine+other_organic+other_organic|solv:dcm|T:ambient` | 苯环己哌啶 + (2Z,4E)-nona-2,4-dienal + 6-aminohexanoic acid + 1-ethenyl-4-ethylbenzene + 1-methylpyrrole-2-carbaldehyde (dcm, 313.94K) | 反应 (bronsted_acid_base) | PENDING |
| 2 | `amine+amine+amine+other_organic+other_organic|solv:neat|T:ambient` | 2-methyldecane + 6-chloro-1,3,5-triazine-2,4-diamine + 1-(dimethylsulfamoylamino)-4-methylbenzene + 2-ethylhexyl 4-(dimethylamino)benzoate + 1-methylpyridin-1-ium-3-carboxamide (neat, 288.23K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+amine+other_organic+other_organic|solv:neat|T:high_T` | (NE)-N-[[1-[[4-[(E)-hydroxyiminomethyl]pyridin-1-ium-1-yl]methyl]pyridin-1-ium-4-yl]methylidene]hydroxylamine + 1-isothiocyanato-4-methylsulfinylbutane + 2-bromo-N-carbamoyl-2-ethylbutanamide + 1,2-dimethylnaphthalene + (1R,2S)-2-amino-1-phenylpropan-1-ol (neat, 456.65K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+amine|solv:acetonitrile|T:ambient` | 3-(5,6-dihydrobenzo[b][1]benzazepin-11-yl)-N-methylpropan-1-amine + 4-cyclopropyl-6-methyl-N-phenylpyrimidin-2-amine + 4-(aminomethyl)benzoic acid (acetonitrile, 279.72K) | 反应 (bronsted_acid_base) | PENDING |
| 2 | `amine+amine+amine|solv:acetonitrile|T:warm` | 2-dimethoxyphosphinothioylsulfanyl-N-methylacetamide + 4-(3-cyclopentyloxy-4-methoxyphenyl)pyrrolidin-2-one + 2-ethyl-3,5-dimethylpyrazine (acetonitrile, 397.18K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+ester+other_organic|solv:dmf|T:high_T` | 2-phenylethyl propanoate + 1,3-dichloro-5,5-dimethylimidazolidine-2,4-dione + 2-[2-(carboxymethylamino)ethylamino]acetic acid + ethyl dihydrogen phosphate (dmf, 1111.43K) | 反应 (acid_base) | PENDING |
| 2 | `amine+amine+ester+other_organic|solv:toluene|T:high_T` | 4-propan-2-ylaniline + 3-(5,6-dihydrobenzo[b][1]benzazepin-11-yl)-N-methylpropan-1-amine + hexane-2,3-dione + 7-hydroxychromen-2-one (toluene, 831.32K) | 反应 (-) | PENDING |
| 2 | `amine+amine+organohalide+other_organic+other_organic|solv:anhydrous_thf|T:ambient` | 5,7-dichloroquinolin-8-ol + 1-anilino-3-phenyliminothiourea + (E)-hept-2-enal + 1-(tert-butylamino)-3-(2,3-dimethylphenoxy)propan-2-ol + (3-fluoro-2,6-dioxopyrimidin-1-yl) nitrate (anhydrous_thf, 313.97K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+organohalide+other_organic+other_organic|solv:anhydrous_thf|T:warm` | 1-(2,6-dimethylphenoxy)propan-2-amine + 1,1,2,3,4,4-hexachlorobuta-1,3-diene + undecan-2-one + 1-(3-chlorophenyl)piperazine + tetraethylazanium (anhydrous_thf, 364.25K) | 反应 (-) | PENDING |
| 2 | `amine+amine+organohalide+other_organic+other_organic|solv:neat|T:ambient` | cyclopent-2-en-1-one + cyclopentanecarboxylic acid + 2-chloro-N-(2-chloroethyl)-N-methylethanamine oxide + 2-[methyl-[(E)-N'-phosphonocarbamimidoyl]amino]acetic acid + pyrazin-2-ylmethanethiol (neat, 310.31K) | 反应 (acid_base) | PENDING |
| 2 | `amine+amine+organohalide+other_organic|solv:anhydrous_thf|T:cold` | 9-methyl-3-(2H-tetrazol-5-yl)pyrido[1,2-a]pyrimidin-4-one + 2-methoxy-5-methylaniline + 4-(dipropylsulfamoyl)benzoic acid + 3,6-dichloro-2-hydroxybenzoic acid (anhydrous_thf, 239.07K) | 反应 (bronsted_acid_base) | PENDING |
| 2 | `amine+amine+organohalide+other_organic|solv:dcm|T:cold` | methyl (E)-3-phenylprop-2-enoate + 2-chlorobenzene-1,4-diol + (1R)-N-prop-2-ynyl-2,3-dihydro-1H-inden-1-amine + 2-(1H-imidazol-5-yl)acetic acid (dcm, 246.95K) | 反应 (bronsted_acid_base) | PENDING |
| 2 | `amine+amine+other_organic+other_organic+other_organic|solv:acetonitrile|T:high_T` | N,6-dimethylhept-5-en-2-amine + 1-(1-phenylpentan-2-yl)pyrrolidine + 2-methylbut-3-en-2-ol + hexane-1,2,6-triol + 2-phenylindene-1,3-dione (acetonitrile, 851.18K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+other_organic+other_organic+other_organic|solv:dcm|T:ambient` | benzene-1,2,4-tricarboxylic acid + 6-methyl-1H-pyrimidine-2,4-dione + (2S)-2-amino-3-(2-diazoacetyl)oxypropanoic acid + 4-methylaniline + 香芹酚 (dcm, 307.08K) | 反应 (bronsted_acid_base) | PENDING |
| 2 | `amine+amine+other_organic+other_organic+other_organic|solv:toluene|T:high_T` | 2-[1-(2,6-dichlorophenoxy)ethyl]-4,5-dihydro-1H-imidazole + [7-(dimethylamino)phenothiazin-3-ylidene]-dimethylazanium + pyridin-3-amine + 3,3,7-trimethyl-8-methylidenetricyclo[5.4.0.02,9]undecane + naphthalene-2,6-dicarboxylic acid (toluene, 990.16K) | 反应 (acid_base) | PENDING |
