# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）

- 更新日期：`2026-12-26` | 去重后待审模式总数：**1126**（本次新增 **24**）
- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。

| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |
| ---: | :--- | :--- | :--- | :--- |
| 26 | `other_organic+water_or_alcohol|solv:neat|T:high_T` | 丙二酸 + 水 (neat, 430.15K) | 不反应 (-) | PENDING |
| 10 | `amine+other_organic|solv:acetonitrile|T:ambient` | 萘啶酸 + 2-(2-hydroxybenzoyl)oxybenzoic acid (acetonitrile, 298.15K) | 反应 (-) | PENDING |
| 10 | `aromatic_hydrocarbon+halogen+organohalide|solv:dcm|T:ambient` | 苯 + 液溴 + 三溴化铁 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 10 | `aromatic_hydrocarbon+halogen|solv:dcm|T:ambient` | 苯 + 液溴 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 8 | `amine+other_organic|solv:acetonitrile|T:warm` | 2-chloro-6-(trichloromethyl)pyridine + 2-phenylchromen-4-one (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 8 | `amine+other_organic|solv:neat|T:ambient` | 4-amino-1-[(2R,4S,5R)-4-hydroxy-5-(hydroxymethyl)oxolan-2-yl]pyrimidin-2-one + oxacyclohexadecan-2-one (neat, 320.87K) | 不反应 (-) | PENDING |
| 8 | `azide+organohalide|solv:dmso|T:warm` | 1-溴丁烷 + 叠氮化钠 (dmso, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 8 | `azide+organohalide|solv:protic_alcohol|T:warm` | 1-溴丁烷 + 叠氮化钠 (protic_alcohol, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 8 | `carbonyl+metal_hydride|solv:anhydrous_thf|T:ambient` | 苯甲醛 + 氢化铝锂 (anhydrous_thf, 273.15K) | 反应 (carbonyl_reduction) | PENDING |
| 8 | `other_organic+water_or_alcohol|solv:neat|T:ambient` | 丙二酸 + 水 (neat, 298.15K) | 不反应 (-) | PENDING |
| 7 | `peroxide+water_or_alcohol|solv:water|T:ambient` | 过氧化氢 + 水 (water, 298.15K) | 不反应 (-) | PENDING |
| 6 | `amine+amine+other_organic|solv:toluene|T:warm` | 5-methyl-1-phenylpyridin-2-one + furan-2,5-dicarboxylic acid + 2-chloro-6-(trichloromethyl)pyridine (toluene, 353.15K) | 不反应 (-) | PENDING |
| 6 | `amine+other_organic|solv:dcm|T:warm` | 4-methylbenzoic acid + diethyl (6-methyl-2-propan-2-ylpyrimidin-4-yl) phosphate (dcm, 353.15K) | 反应 (-) | PENDING |
| 6 | `amine+other_organic|solv:dmf|T:warm` | N-bromoacetamide + 3-methylbutyl 3-methylbutanoate (dmf, 353.15K) | 不反应 (-) | PENDING |
| 5 | `amine+amine+other_organic+other_organic|solv:neat|T:ambient` | 1,2,3,4-tetramethylbenzene + 2-[2-[bis(carboxymethyl)amino]ethyl-(2-hydroxyethyl)amino]acetic acid + 2-(2-hydroxyethyldisulfanyl)ethanol + pyridine-4-carbaldehyde (neat, 321.57K) | 不反应 (-) | PENDING |
| 5 | `amine+amine+other_organic|solv:acetonitrile|T:warm` | (3E)-3-(dimethylcarbamoylimino)-1,1-dimethylurea + S-ethyl N,N-bis(2-methylpropyl)carbamothioate + (2S,3R)-2-amino-3-hydroxy-3-(4-hydroxyphenyl)propanoic acid (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 5 | `amine+amine|solv:acetonitrile|T:high_T` | N-[[(1R,2R)-2-(2,3-dihydro-1-benzofuran-4-yl)cyclopropyl]methyl]propanamide + (2S)-2-acetamidopropanoic acid (acetonitrile, 439.81K) | 不反应 (-) | PENDING |
| 5 | `amine+other_organic|solv:dcm|T:high_T` | 2-hydroxy-2-methyl-1-phenylpropan-1-one + 4-(2-imidazol-1-ylethoxy)benzoic acid (dcm, 808.79K) | 不反应 (-) | PENDING |
| 4 | `amine+amine+amine+other_organic+other_organic|solv:neat|T:ambient` | 2-methyldecane + 6-chloro-1,3,5-triazine-2,4-diamine + 1-(dimethylsulfamoylamino)-4-methylbenzene + 2-ethylhexyl 4-(dimethylamino)benzoate + 1-methylpyridin-1-ium-3-carboxamide (neat, 288.23K) | 不反应 (-) | PENDING |
| 4 | `amine+amine+amine+other_organic+other_organic|solv:neat|T:high_T` | (NE)-N-[[1-[[4-[(E)-hydroxyiminomethyl]pyridin-1-ium-1-yl]methyl]pyridin-1-ium-4-yl]methylidene]hydroxylamine + 1-isothiocyanato-4-methylsulfinylbutane + 2-bromo-N-carbamoyl-2-ethylbutanamide + 1,2-dimethylnaphthalene + (1R,2S)-2-amino-1-phenylpropan-1-ol (neat, 456.65K) | 不反应 (-) | PENDING |
| 4 | `amine+amine+ester+other_organic|solv:toluene|T:high_T` | 4-propan-2-ylaniline + 3-(5,6-dihydrobenzo[b][1]benzazepin-11-yl)-N-methylpropan-1-amine + hexane-2,3-dione + 7-hydroxychromen-2-one (toluene, 831.32K) | 反应 (-) | PENDING |
| 4 | `amine+amine+other_organic+other_organic|solv:dmf|T:ambient` | 2-N,4-N-diethyl-6-methylsulfanyl-1,3,5-triazine-2,4-diamine + 2-ethoxynaphthalene + 亮氨酸 + 1-(4-nitrophenyl)-3-(pyridin-3-ylmethyl)urea (dmf, 293K) | 不反应 (-) | PENDING |
| 4 | `amine+amine+other_organic|solv:acetonitrile|T:high_T` | hydroxymethylurea + 苯乙胺 + 2-(2-butoxyethoxy)ethyl acetate (acetonitrile, 876.86K) | 不反应 (-) | PENDING |
| 4 | `amine+amine+other_organic|solv:dcm|T:ambient` | 二苯基乙二酮 + 环磷酰胺 + 4-chlorobenzene-1,2-diamine (dcm, 304.2K) | 反应 (-) | PENDING |
| 4 | `amine+amine+other_organic|solv:dmf|T:ambient` | 2,3,4,6-tetrahydroxy-5-oxohexanoic acid + 6-methyl-4-[(E)-pyridin-3-ylmethylideneamino]-2,5-dihydro-1,2,4-triazin-3-one + 6-chloro-1,3,5-triazine-2,4-diamine (dmf, 309.94K) | 反应 (-) | PENDING |
| 4 | `amine+amine|solv:neat|T:high_T` | pyrazine-2-carboxylic acid + (2S)-2-acetamidobutanedioic acid (neat, 1120.61K) | 不反应 (-) | PENDING |
| 4 | `amine+organohalide+other_organic+other_organic|solv:neat|T:ambient` | 2-cyclohexylethanol + 1,1-二氯乙烯 + (3R,5S)-3-hydroxy-1-methyl-5-pyridin-3-ylpyrrolidin-2-one + benzyl formate (neat, 318.15K) | 不反应 (-) | PENDING |
| 4 | `amine+organohalide|solv:anhydrous_thf|T:ambient` | N-[(6-chloropyridin-3-yl)methyl]-N'-cyano-N-methylethanimidamide + 1-(propan-2-ylamino)-3-(2-prop-2-enoxyphenoxy)propan-2-ol (anhydrous_thf, 274.64K) | 不反应 (-) | PENDING |
| 4 | `amine+organohalide|solv:toluene|T:ambient` | 1,1,2-trichloro-1,2,2-trifluoroethane + 6-chloro-3H-1,3-benzoxazol-2-one (toluene, 298.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic+other_organic+other_organic|solv:toluene|T:high_T` | 5-methylhexane-2,3-dione + N-benzyl-2-(2-nitroimidazol-1-yl)acetamide + 靛蓝 + 2-tert-butylbenzene-1,4-diol (toluene, 422.58K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic+other_organic|solv:acetonitrile|T:ambient` | 1-hydroxy-4-methyl-6-(2,4,4-trimethylpentyl)pyridin-2-one + 1-庚醇 + 5-methylhexan-2-one (acetonitrile, 298.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic+other_organic|solv:dcm|T:warm` | 2-hydroxy-2-methyl-1-phenylpropan-1-one + 丙烯醛 + 吡嗪 (dcm, 375.71K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic+other_organic|solv:dmf|T:warm` | 1-(4-hydroxy-3-methoxyphenyl)decan-3-one + 1,3-bis(2-isocyanatopropan-2-yl)benzene + 2,4,6,8-tetrahydroxy-1,3,5,7,2lambda5,4lambda5,6lambda5,8lambda5-tetraoxatetraphosphocane 2,4,6,8-tetraoxide (dmf, 333.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic+other_organic|solv:toluene|T:ambient` | N-(4-nitrosophenyl)hydroxylamine + dihydroperoxy(trioxidanyl)oxidanium + phenylmethanethiol (toluene, 298.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic|solv:anhydrous_thf|T:warm` | 联苯胺 + 2-butyl-2-ethylpropane-1,3-diol (anhydrous_thf, 353.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic|solv:dcm|T:ambient` | propan-2-amine + oxan-2-one (dcm, 298.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic|solv:dmf|T:high_T` | 2-amino-2-methylpropan-1-ol + (4-methylcyclohexyl)methanol (dmf, 424.04K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic|solv:toluene|T:ambient` | 1-(3-二甲氨基丙基)-3-乙基碳二亚胺 + 2-nonylphenol (toluene, 320.58K) | 反应 (acid_base) | PENDING |
| 4 | `amine+other_organic|solv:toluene|T:warm` | amino sulfamate + 2-hydroperoxybenzoic acid (toluene, 353.15K) | 反应 (-) | PENDING |
| 4 | `moderate_metal+strong_base|solv:water|T:high_T` | 锌 + 氢氧化钠 (water, 492.68K) | 反应 (inorganic_redox_fast) | PENDING |
| 3 | `amine+amine+amine+other_organic+other_organic+other_organic|solv:dmf|T:high_T` | 1,3-thiazolidine-2-thione + N-methyl-3-(2-tricyclo[9.4.0.03,8]pentadeca-1(15),3,5,7,9,11,13-heptaenyl)propan-1-amine + ethyl 2-diethoxyphosphorylacetate + 2-methylbenzenethiol + 1,3-diphenylpropane-1,3-dione + 3,4-dihydro-1H-isoquinoline-2-carboximidamide (dmf, 479.2K) | 反应 (acid_base) | PENDING |
| 3 | `amine+amine+amine+other_organic+other_organic|solv:anhydrous_thf|T:ambient` | (2S)-2-amino-3-thiophen-2-ylpropanoic acid + 4-benzylphenol + 4,6,6,7,8,8-hexamethyl-1,3,4,7-tetrahydrocyclopenta[g]isochromene + N,2,3-trimethyl-2-propan-2-ylbutanamide + 2-chloro-N-(2-chloroethyl)ethanamine (anhydrous_thf, 309.12K) | 反应 (-) | PENDING |
| 3 | `amine+amine+amine+other_organic|solv:acetonitrile|T:ambient` | 5-methyl-1,2-oxazol-3-one + 2-methyl-5-propan-2-ylcyclohexa-1,3-diene + N-propylpropan-1-amine + [[hydroxy-(phosphonoamino)phosphoryl]amino]phosphonic acid (acetonitrile, 321.31K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+organohalide+other_organic+other_organic+other_organic|solv:toluene|T:ambient` | 十二烷 + 2-chloronaphthalene + N,3,4-trihydroxybenzamide + furan-2,5-dicarboxylic acid + 2-methylpropan-2-amine + 2,2,3-trimethylbutane (toluene, 315.07K) | 反应 (bronsted_acid_base) | PENDING |
| 3 | `amine+amine+organohalide+other_organic+other_organic|solv:anhydrous_thf|T:warm` | 1-(2,6-dimethylphenoxy)propan-2-amine + 1,1,2,3,4,4-hexachlorobuta-1,3-diene + undecan-2-one + 1-(3-chlorophenyl)piperazine + tetraethylazanium (anhydrous_thf, 364.25K) | 反应 (-) | PENDING |
| 3 | `amine+amine+other_organic+other_organic+other_organic+other_organic|solv:dmf|T:ambient` | hexane-1,2,6-triol + 1-phenoxypropan-2-ol + 2-ethylperoxy-2-methylpropane + 2-chloro-N-(2,4-dimethylthiophen-3-yl)-N-(1-methoxypropan-2-yl)acetamide + 5,6-dihydroimidazo[2,1-c][1,2,4]dithiazole-3-thione + 1-methyl-4-propan-2-ylcyclohexa-1,4-diene (dmf, 313.27K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+other_organic+other_organic+other_organic|solv:anhydrous_thf|T:high_T` | 2-(2-hydroxyethyldisulfanyl)ethanol + 11H-benzo[a]fluorene + [2,2,4-trimethyl-3-(2-methylpropanoyloxy)pentyl] 2-methylpropanoate + 2,6-dichlorobenzenecarbothioamide + octadecan-1-amine (anhydrous_thf, 416.05K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+other_organic+other_organic+other_organic|solv:neat|T:ambient` | 2-bromo-N-carbamoyl-2-ethylbutanamide + 2-ethylhexyl prop-2-enoate + (2R)-2-amino-5-phosphonopentanoic acid + 3-methylbutan-2-ol + 1-dibutylphosphorylbutane (neat, 307.07K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+other_organic+other_organic|solv:dcm|T:high_T` | 2-hydroxy-4-methylpentanoic acid + 1,3-bis(2-isocyanatopropan-2-yl)benzene + 1-methyl-4-nitrobenzene + 亚硝酸异戊酯 (dcm, 770.48K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+other_organic+other_organic|solv:neat|T:warm` | (4-methoxyphenyl)methanamine + undecanoic acid + 苯妥英 + 1-diethoxyphosphorylsulfanyl-2-ethylsulfanylethane (neat, 345.02K) | 反应 (bronsted_acid_base) | PENDING |
