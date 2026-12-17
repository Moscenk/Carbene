# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）

- 更新日期：`2026-12-17` | 去重后待审模式总数：**68**（本次新增 **31**）
- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。

| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |
| ---: | :--- | :--- | :--- | :--- |
| 6 | `other_organic+water_or_alcohol|solv:neat|T:high_T` | 丙二酸 + 水 (neat, 430.15K) | 不反应 (-) | PENDING |
| 3 | `amine+other_organic|solv:dcm|T:warm` | 曲马多 + 4-phenylmethoxyphenol (dcm, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+other_organic|solv:dcm|T:ambient` | 3,4-dimethylphenol + (2S)-2-aminohexanoic acid + N-phenylhydroxylamine (dcm, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+amine|solv:acetonitrile|T:warm` | 2-methyl-1,2-thiazol-3-one + 7-chloro-3-methyl-4H-1lambda6,2,4-benzothiadiazine 1,1-dioxide (acetonitrile, 333.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine|solv:neat|T:ambient` | 阿米洛利 + 3,7-dichloroquinoline-8-carboxylic acid (neat, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:dmf|T:warm` | 2-N-tert-butyl-4-N-ethyl-6-methylsulfanyl-1,3,5-triazine-2,4-diamine + 2-methylnaphthalene (dmf, 333.15K) | 不反应 (-) | PENDING |
| 2 | `inorganic_salt+strong_acid|solv:water|T:high_T` | 硫酸铜 + 氯化氢 (water, 1100K) | 不反应 (-) | PENDING |
| 1 | `amine&ester+organohalide+other_organic|solv:anhydrous_thf|T:warm` | (1R,2S)-1-hydroxypropane-1,2,3-tricarboxylic acid + methyl 1-methyl-3,6-dihydro-2H-pyridine-5-carboxylate + 2-(4-chloro-2-methylphenoxy)propanoic acid (anhydrous_thf, 333.15K) | 反应 (-) | PENDING |
| 1 | `amine&ester+other_organic|solv:anhydrous_thf|T:warm` | 9H-xanthene + [3-[(1S)-1-(dimethylamino)ethyl]phenyl] N-ethyl-N-methylcarbamate (anhydrous_thf, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine&ester+other_organic|solv:neat|T:warm` | methyl 1-methyl-3,6-dihydro-2H-pyridine-5-carboxylate + 乙酸异戊酯 (neat, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine|solv:anhydrous_thf|T:ambient` | 阿米洛利 + [2-(dimethylamino)-5,6-dimethylpyrimidin-4-yl] N,N-dimethylcarbamate + 3,7-dichloroquinoline-8-carboxylic acid (anhydrous_thf, 298.15K) | 反应 (-) | PENDING |
| 1 | `amine+amine+amine|solv:dmf|T:warm` | 2-(tert-butylamino)-1-(2-chlorophenyl)ethanol + 腺嘌呤 + 别嘌醇 (dmf, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine|solv:neat|T:warm` | 2-(2-hydroxyethylamino)ethanol + 2-amino-3-methyl-4H-imidazol-5-one + [1-(dimethylcarbamoyl)-5-methylpyrazol-3-yl] N,N-dimethylcarbamate (neat, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+inorganic_species|solv:dcm|T:ambient` | 1,6-diisocyanatohexane + 萘啶酸 + 2,2,2-三氟乙醇 (dcm, 298.15K) | 反应 (-) | PENDING |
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
| 1 | `amine+organohalide+other_organic|solv:toluene|T:warm` | 1,2,4,5-tetrachloro-3-nitrobenzene + ethyl 3-methyl-2-sulfanylideneimidazole-1-carboxylate + 4-(4-hydroxy-3-methoxyphenyl)butan-2-one (toluene, 333.15K) | 不反应 (-) | PENDING |
| 1 | `amine+organohalide+substituted_arene|solv:anhydrous_thf|T:ambient` | 2-methyl-4-phenyl-3,4-dihydro-1H-isoquinolin-8-amine + 对苯二甲酸 + 1-bromopropane (anhydrous_thf, 298.15K) | 反应 (-) | PENDING |
| 1 | `amine+organohalide|solv:dcm|T:warm` | 2-acetyloxy-4-(trifluoromethyl)benzoic acid + [1-(dimethylcarbamoyl)-5-methylpyrazol-3-yl] N,N-dimethylcarbamate (dcm, 333.15K) | 不反应 (-) | PENDING |
| 1 | `amine+organosilicon+other_organic|solv:dmf|T:warm` | ethyl-(3-hydroxyphenyl)-dimethylazanium + 三甲基氯硅烷 + N,N-dimethyl-2-[5-(1,2,4-triazol-1-ylmethyl)-1H-indol-3-yl]ethanamine (dmf, 333.15K) | 反应 (-) | PENDING |
| 1 | `amine+other_organic+other_organic|solv:acetonitrile|T:ambient` | dibutylcarbamodithioic acid + (2R,3R)-1,4-bis(sulfanyl)butane-2,3-diol + (2-carboxyethylamino)-trimethylazanium (acetonitrile, 298.15K) | 反应 (-) | PENDING |
| 1 | `amine+other_organic+other_organic|solv:neat|T:warm` | 布洛芬 + thiophene-2-carbaldehyde + 5-[(2-chlorophenyl)methyl]-6,7-dihydro-4H-thieno[3,2-c]pyridine (neat, 353.15K) | 反应 (-) | PENDING |
| 1 | `amine+other_organic+substituted_arene|solv:acetonitrile|T:warm` | 2-amino-9-(1,3-dihydroxypropan-2-yloxymethyl)-1H-purin-6-one + propyl 4-hydroxybenzoate + 溴苯 (acetonitrile, 333.15K) | 反应 (-) | PENDING |
| 1 | `amine+other_organic|solv:acetonitrile|T:warm` | (1S,5R)-4-methyl-1-propan-2-ylbicyclo[3.1.0]hexan-3-one + 3,8-dimethylimidazo[4,5-f]quinoxalin-2-amine (acetonitrile, 353.15K) | 反应 (-) | PENDING |
| 1 | `amine+other_organic|solv:anhydrous_thf|T:warm` | 2-amino-1,7-dihydropurin-6-one + propyl acetate (anhydrous_thf, 333.15K) | 不反应 (-) | PENDING |
| 1 | `amine+other_organic|solv:neat|T:ambient` | 邻苯二酚 + 3,5,6-trichloro-1H-pyridin-2-one (neat, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+other_organic|solv:toluene|T:warm` | phenylhydrazine + (E)-1-(1,3-benzodioxol-5-yl)-4,4-dimethylpent-1-en-3-ol (toluene, 333.15K) | 不反应 (-) | PENDING |
| 1 | `amine+substituted_arene|solv:anhydrous_thf|T:warm` | 硝基苯 + 2-phenylquinoline-4-carboxylic acid (anhydrous_thf, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+substituted_arene|solv:toluene|T:ambient` | 对苯二甲酸 + 3-ethyl-3-phenylpiperidine-2,6-dione (toluene, 298.15K) | 不反应 (-) | PENDING |
| 1 | `azide+moderate_metal+peroxide|solv:water|T:high_T` | 叠氮化钠 + 过氧化氢 + 锌 (water, 500K) | 不反应 (-) | PENDING |
| 1 | `azide+peroxide|solv:water|T:ambient` | 过氧化氢 + 叠氮化钠 (water, 298.15K) | 不反应 (-) | PENDING |
| 1 | `carbonate+metal_oxide_cat+mild_salt|solv:neat|T:warm` | 氯化钠 + 碳酸钠 + 二氧化锰 (neat, 350K) | 不反应 (-) | PENDING |
| 1 | `ester+organohalide+other_organic|solv:acetonitrile|T:ambient` | dimethyl hexanedioate + 4-(2,2-difluoro-1,3-benzodioxol-4-yl)-1H-pyrrole-3-carbonitrile + 1-methyl-4-propan-2-yl-7-oxabicyclo[2.2.1]heptane (acetonitrile, 298.15K) | 不反应 (-) | PENDING |
| 1 | `ester+other_organic+other_organic|solv:acetonitrile|T:ambient` | 十氢萘 + 4-hexylbenzene-1,3-diol + dimethyl hexanedioate (acetonitrile, 298.15K) | 不反应 (-) | PENDING |
| 1 | `halogen+halogen+inorganic_salt|solv:water|T:high_T` | 硝酸银 + 液溴 + 氯气 (water, 800K) | 不反应 (-) | PENDING |
| 1 | `halogen+inorganic_salt|solv:neat|T:high_T` | 氯气 + 硝酸银 (neat, 500K) | 不反应 (-) | PENDING |
| 1 | `halogen+metal_oxide_cat+strong_acid|solv:neat|T:high_T` | 氯化氢 + 液溴 + 二氧化锰 (neat, 500K) | 不反应 (-) | PENDING |
| 1 | `inorganic_salt+inorganic_salt+moderate_metal|solv:neat|T:high_T` | 铁 + 硝酸银 + 氯化钡 (neat, 1100K) | 反应 (ionic_precipitation) | PENDING |
