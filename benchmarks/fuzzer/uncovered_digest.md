# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）

- 更新日期：`2027-01-01` | 去重后待审模式总数：**90**（本次新增 **2**）
- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。

| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |
| ---: | :--- | :--- | :--- | :--- |
| 9 | `other_organic+water_or_alcohol|solv:neat|T:high_T` | 丙二酸 + 水 (neat, 430.15K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+amine+amine&ester+organohalide|solv:neat|T:high_T` | 2-[3-(4-tert-butylphenyl)-1H-1,2,4-triazol-5-yl]acetic acid + dibromo(difluoro)methane + 4-(2-methyloxiran-2-yl)pyridine + 5-bromo-1-methyl-3H-pyrrolo[2,3-b]pyridin-2-one + methyl 6-chloro-4-methylpyridazine-3-carboxylate (neat, 629.8K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+amine+amine&ester+other_organic|solv:toluene|T:ambient` | 1,6-dihydropyrazolo[5,4-c]pyridin-7-one + 1,4-dimethoxynaphthalene + 3-methylimidazo[1,2-a]pyridine-8-carbaldehyde + 2-[(4-cyclopropyl-1,2,4-triazol-3-yl)sulfanyl]acetic acid + methyl 6-chloro-4-methylpyridazine-3-carboxylate (toluene, 322.67K) | 反应 (-) | PENDING |
| 3 | `amine+amine+amine+amine+amine+amine&ester|solv:dcm|T:high_T` | 4-iodo-1-methylpiperidine + tert-butyl N-[2-(1,1-difluoroethyl)-1,3-thiazol-5-yl]carbamate + 1-(6-chloro-2-pyridinyl)ethanone + 2,5-dimethoxybenzenesulfonamide + N-tert-butylsulfanyl-N-methylmethanamine + methyl (2E)-2-hydroxyiminopropanoate (dcm, 1186.13K) | 反应 (-) | PENDING |
| 3 | `amine+amine+amine+amine+amine+organohalide|solv:anhydrous_thf|T:cold` | 4-methoxy-1H-indazole-3-carboxylic acid + N-(2-methoxy-5-methylphenyl)formamide + N-(2-methylpropyl)-1H-benzo[cd]indol-2-imine + 3-bromo-N,N,4-trimethylaniline + 2-amino-1,3-benzothiazol-6-ol + 3-bromo-1-oxidopyridin-1-ium (anhydrous_thf, 226.06K) | 反应 (acid_base) | PENDING |
| 3 | `amine+amine+amine+amine+ester|solv:dcm|T:high_T` | 5-[(3-chlorophenyl)methylsulfanyl]-1H-1,2,4-triazole + 2-(methylamino)-1-pyrrolidin-1-ylethanone + 4,5-dichloro-2-(trifluoromethyl)-1H-benzimidazole + 8-hydroxy-4-methoxy-7-methyl-7,8-dihydrofuro[2,3-g]isochromen-5-one + 2-(3,4-dihydro-1H-isoquinolin-2-yl)ethanol (dcm, 911.95K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+amine+ester+organohalide+other_organic|solv:dmf|T:high_T` | 2-cyclopropylbenzaldehyde + 2-hydroxyethyl dodecanoate + 3-(bromomethyl)-2,6-dimethylpyridine + 6-(dimethoxymethyl)-1,3-dimethylpyrimidine-2,4-dione + 1-(2,5-dichlorothiophen-3-yl)-2-hydroxyethanone + 2-[(2-chlorophenyl)methoxy]ethanamine (dmf, 933.06K) | 反应 (-) | PENDING |
| 3 | `amine+amine+amine+organohalide+other_organic|solv:dcm|T:ambient` | 2-(1H-indol-2-yl)acetic acid + pent-1-en-4-yn-3-ol + 5-chloro-1-methylpyrazolo[4,5-b]pyridine + 3-hydroxyoxetane-3-carboxamide + 4-(chloromethyl)-1-methyl-2-nitrobenzene (dcm, 292.52K) | 反应 (-) | PENDING |
| 3 | `amine+amine+amine|solv:toluene|T:ambient` | 4-benzyl-5-methyl-2-methylsulfanyl-1H-pyrimidin-6-one + 4-[4-(2-methylpropyl)phenyl]-1,3-thiazol-2-amine + 2,5-dimethoxybenzenesulfonamide (toluene, 275.24K) | 反应 (-) | PENDING |
| 3 | `amine+amine+ester+other_organic|solv:dmf|T:high_T` | 2-amino-3-pyrrolo[2,3-b]pyridin-1-ylpropanoic acid + (E)-4-methyldodec-2-enenitrile + 2-ethyl-N-prop-2-enyl-2-prop-2-enylsulfanylbutanamide + methyl (2E)-3,7-dimethylocta-2,6-dienoate (dmf, 727.85K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+ester|solv:dmf|T:high_T` | 5-(4-chlorobenzoyl)pyrazine-2-carboxamide + methyl 2-bromo-2-methylpentanoate + N-methyl-1-[1-methyl-5-(trifluoromethyl)imidazol-2-yl]methanamine (dmf, 409.59K) | 不反应 (-) | PENDING |
| 3 | `amine+amine+organohalide+other_organic|solv:acetonitrile|T:high_T` | 4-bromo-2,3,6-trifluoroaniline + 4-chloro-1-pyrrolidin-1-ylbutan-1-one + 1-(benzotriazol-1-yl)-2-chloroethanone + 4-amino-2,2-dimethylbutanenitrile (acetonitrile, 572.32K) | 反应 (-) | PENDING |
| 3 | `amine+amine+organohalide|solv:dcm|T:high_T` | 2-amino-1,3-benzothiazol-6-ol + 3-methyl-5,5-dipropyl-1,3-oxazinane-2,4-dione + 3-(6-chloro-4-oxochromen-3-yl)propanoic acid (dcm, 427.58K) | 反应 (-) | PENDING |
| 3 | `amine+amine+other_organic|solv:dcm|T:cold` | 3-(trifluoromethyl)-4,5,6,7-tetrahydro-1H-pyrazolo[5,4-c]pyridine + 2,2,3,3-tetramethylpentane + 3-(propan-2-yloxymethyl)aniline (dcm, 240.29K) | 不反应 (-) | PENDING |
| 3 | `amine+amine|solv:acetonitrile|T:warm` | 2-methyl-1,2-thiazol-3-one + 7-chloro-3-methyl-4H-1lambda6,2,4-benzothiadiazine 1,1-dioxide (acetonitrile, 333.15K) | 不反应 (-) | PENDING |
| 3 | `amine+ester|solv:acetonitrile|T:cold` | methyl 2-methyl-3-(4,4,5,5-tetramethyl-1,3,2-dioxaborolan-2-yl)benzoate + 2-(3,4-dichlorophenyl)-1H-benzimidazole (acetonitrile, 243.77K) | 不反应 (-) | PENDING |
| 3 | `amine+ester|solv:anhydrous_thf|T:ambient` | 3-phenylpropyl octanoate + methyl 2-chloro-6-oxo-1H-pyridine-3-carboxylate (anhydrous_thf, 282.93K) | 不反应 (-) | PENDING |
| 3 | `amine+other_organic|solv:dcm|T:warm` | 曲马多 + 4-phenylmethoxyphenol (dcm, 353.15K) | 不反应 (-) | PENDING |
| 3 | `azide+inorganic_salt+inorganic_species+moderate_metal|solv:water|T:high_T` | 叠氮化钠 + 铁 + 硫酸铜 + 铜 (water, 462.69K) | 反应 (inorganic_redox_fast) | PENDING |
| 3 | `azide+inorganic_salt+inorganic_species|solv:neat|T:warm` | 铜 + 叠氮化钠 + 硝酸银 (neat, 328.82K) | 反应 (inorganic_redox_fast) | PENDING |
| 3 | `carbonate+inorganic_salt+inorganic_salt+moderate_metal+moderate_metal+strong_base|solv:neat|T:cold` | 氯化钡 + 碳酸钠 + 锌 + 铁 + 氢氧化钠 + 硫酸铜 (neat, 244.64K) | 反应 (ionic_precipitation) | PENDING |
| 2 | `amine+amine+other_organic|solv:dcm|T:ambient` | 3,4-dimethylphenol + (2S)-2-aminohexanoic acid + N-phenylhydroxylamine (dcm, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+amine|solv:neat|T:ambient` | 阿米洛利 + 3,7-dichloroquinoline-8-carboxylic acid (neat, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:dmf|T:warm` | 2-N-tert-butyl-4-N-ethyl-6-methylsulfanyl-1,3,5-triazine-2,4-diamine + 2-methylnaphthalene (dmf, 333.15K) | 不反应 (-) | PENDING |
| 2 | `inorganic_salt+strong_acid|solv:water|T:high_T` | 硫酸铜 + 氯化氢 (water, 1100K) | 不反应 (-) | PENDING |
| 1 | `amine&ester+organohalide+other_organic|solv:anhydrous_thf|T:warm` | (1R,2S)-1-hydroxypropane-1,2,3-tricarboxylic acid + methyl 1-methyl-3,6-dihydro-2H-pyridine-5-carboxylate + 2-(4-chloro-2-methylphenoxy)propanoic acid (anhydrous_thf, 333.15K) | 反应 (-) | PENDING |
| 1 | `amine&ester+other_organic|solv:anhydrous_thf|T:warm` | 9H-xanthene + [3-[(1S)-1-(dimethylamino)ethyl]phenyl] N-ethyl-N-methylcarbamate (anhydrous_thf, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine&ester+other_organic|solv:neat|T:warm` | methyl 1-methyl-3,6-dihydro-2H-pyridine-5-carboxylate + 乙酸异戊酯 (neat, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine+amine|solv:acetonitrile|T:warm` | 6-benzyl-5-methylthieno[2,3-d]pyrimidine-2,4-diamine + 5-methyl-3H-1,3-benzoxazol-2-one + 3-(2-methoxyethyl)pyrrolidine + 1-prop-2-ynyl-3,4-dihydro-2H-quinoline (acetonitrile, 375.88K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine+other_organic|solv:dcm|T:cold` | N,4,4,6-tetramethyl-1,3-oxazinan-2-imine + [(4E,10E)-dodeca-4,10-dienyl] acetate + 2,4,6-trichloropyrimidine + ethyl 2-amino-5-phenylthiophene-3-carboxylate (dcm, 244.82K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine|solv:anhydrous_thf|T:ambient` | 阿米洛利 + [2-(dimethylamino)-5,6-dimethylpyrimidin-4-yl] N,N-dimethylcarbamate + 3,7-dichloroquinoline-8-carboxylic acid (anhydrous_thf, 298.15K) | 反应 (-) | PENDING |
| 1 | `amine+amine+amine|solv:dmf|T:warm` | 2-(tert-butylamino)-1-(2-chlorophenyl)ethanol + 腺嘌呤 + 别嘌醇 (dmf, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine|solv:neat|T:warm` | 2-(2-hydroxyethylamino)ethanol + 2-amino-3-methyl-4H-imidazol-5-one + [1-(dimethylcarbamoyl)-5-methylpyrazol-3-yl] N,N-dimethylcarbamate (neat, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+inorganic_species|solv:dcm|T:ambient` | 1,6-diisocyanatohexane + 萘啶酸 + 2,2,2-三氟乙醇 (dcm, 298.15K) | 反应 (-) | PENDING |
| 1 | `amine+amine+organohalide+organohalide|solv:anhydrous_thf|T:ambient` | 4-[(4-methylpiperazin-1-yl)methyl]benzoic acid + 2-(bromomethyl)-1,7-dioxaspiro[4.4]nonane + 2-chloro-1,6-naphthyridine + 2-chloro-4-nitrobenzonitrile (anhydrous_thf, 303.28K) | 反应 (sn2_substitution) | PENDING |
| 1 | `amine+amine+organohalide+other_organic|solv:dmf|T:cold` | 3,3-dimethylbut-1-ynyl-di(propan-2-yloxy)borane + [3-methyl-5-(trifluoromethyl)thiophen-2-yl]methanamine + 5-fluoro-2-hydroxy-3-methylbenzaldehyde + N'-[2-(dimethylamino)ethyl]-4-propan-2-yloxybenzenecarboximidamide (dmf, 242.08K) | 反应 (lewis_adduct) | PENDING |
| 1 | `amine+amine+other_organic|solv:dcm|T:warm` | 5-amino-4-oxopentanoic acid + 2-anilinobenzoic acid + (2Z)-2-benzylideneheptanal (dcm, 333.15K) | 反应 (-) | PENDING |
| 1 | `amine+amine+other_organic|solv:dmf|T:ambient` | 2,4-dihydroxybenzoic acid + (2R,3S)-3-[(4E,7E)-nona-4,7-dienoyl]oxirane-2-carboxamide + S-ethyl N,N-bis(2-methylpropyl)carbamothioate (dmf, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+other_organic|solv:dmf|T:warm` | 牛磺酸 + (1R,2S)-2-amino-1-phenylpropan-1-ol + 塔崩 (dmf, 353.15K) | 反应 (acid_base) | PENDING |
| 1 | `amine+amine+substituted_arene|solv:dmf|T:warm` | 吲哚 + acridin-9-amine + 4-methylbenzenesulfonamide (dmf, 333.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine|solv:anhydrous_thf|T:ambient` | 1,5-dimethyl-2-phenyl-4-propan-2-ylpyrazol-3-one + 1,4-diazabicyclo[2.2.2]octane (anhydrous_thf, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine|solv:dcm|T:ambient` | (2S)-2-amino-3-phosphonooxypropanoic acid + S-ethyl N,N-bis(2-methylpropyl)carbamothioate (dcm, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine|solv:dmf|T:ambient` | 哌替啶 + 米诺地尔 (dmf, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine|solv:dmf|T:warm` | 3-(2,4-dichlorophenoxy)-N-methyl-N-prop-2-ynylpropan-1-amine + 忽得 (dmf, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine|solv:toluene|T:ambient` | 别嘌醇 + 氨基磺酸 (toluene, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+chlorinated_solvent|solv:dcm|T:warm` | 米诺地尔 + 氯仿 (dcm, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+ester+other_organic|solv:dmf|T:warm` | (2-acetyloxy-3-hydroxypropyl) acetate + 苄胺 + 3,5,5-trimethylcyclohex-2-en-1-one (dmf, 333.15K) | 反应 (-) | PENDING |
| 1 | `amine+ester|solv:acetonitrile|T:ambient` | methyl (1E)-N-(methylcarbamoyloxy)ethanimidothioate + 过氧化苯甲酰 (acetonitrile, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+ester|solv:neat|T:warm` | 联苯胺 + 3-butyl-3H-2-benzofuran-1-one (neat, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+inorganic_species+other_organic|solv:acetonitrile|T:ambient` | N-methylacetamide + 3,5,5-trimethylcyclohex-2-en-1-one + 氯酸根离子 (acetonitrile, 298.15K) | 不反应 (-) | PENDING |
