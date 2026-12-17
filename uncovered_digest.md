# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）

- 更新日期：`2026-12-17` | 去重后待审模式总数：**121**（本次新增 **35**）
- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。

| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |
| ---: | :--- | :--- | :--- | :--- |
| 11 | `other_organic+water_or_alcohol|solv:neat|T:high_T` | 丙二酸 + 水 (neat, 430.15K) | 不反应 (-) | PENDING |
| 10 | `aromatic_hydrocarbon+halogen+organohalide|solv:dcm|T:ambient` | 苯 + 液溴 + 三溴化铁 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 10 | `aromatic_hydrocarbon+halogen|solv:dcm|T:ambient` | 苯 + 液溴 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 8 | `azide+organohalide|solv:dmso|T:warm` | 1-溴丁烷 + 叠氮化钠 (dmso, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 8 | `azide+organohalide|solv:protic_alcohol|T:warm` | 1-溴丁烷 + 叠氮化钠 (protic_alcohol, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 8 | `carbonyl+metal_hydride|solv:anhydrous_thf|T:ambient` | 苯甲醛 + 氢化铝锂 (anhydrous_thf, 273.15K) | 反应 (carbonyl_reduction) | PENDING |
| 8 | `other_organic+water_or_alcohol|solv:neat|T:ambient` | 丙二酸 + 水 (neat, 298.15K) | 不反应 (-) | PENDING |
| 7 | `peroxide+water_or_alcohol|solv:water|T:ambient` | 过氧化氢 + 水 (water, 298.15K) | 不反应 (-) | PENDING |
| 5 | `amine+other_organic|solv:acetonitrile|T:warm` | 2-chloro-6-(trichloromethyl)pyridine + 2-phenylchromen-4-one (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 4 | `amine+amine+other_organic|solv:acetonitrile|T:warm` | (3E)-3-(dimethylcarbamoylimino)-1,1-dimethylurea + S-ethyl N,N-bis(2-methylpropyl)carbamothioate + (2S,3R)-2-amino-3-hydroxy-3-(4-hydroxyphenyl)propanoic acid (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic|solv:dcm|T:warm` | 4-methylbenzoic acid + diethyl (6-methyl-2-propan-2-ylpyrimidin-4-yl) phosphate (dcm, 353.15K) | 反应 (-) | PENDING |
| 3 | `amine+amine|solv:dmf|T:ambient` | methylcarbamodithioic acid + naphthalene-1,5-diamine (dmf, 298.15K) | 不反应 (-) | PENDING |
| 3 | `amine+other_organic|solv:acetonitrile|T:ambient` | 萘啶酸 + 2-(2-hydroxybenzoyl)oxybenzoic acid (acetonitrile, 298.15K) | 反应 (-) | PENDING |
| 3 | `amine+other_organic|solv:dmf|T:warm` | N-bromoacetamide + 3-methylbutyl 3-methylbutanoate (dmf, 353.15K) | 不反应 (-) | PENDING |
| 3 | `organohalide+other_organic|solv:toluene|T:warm` | 2-(3-fluoro-4-phenylphenyl)propanoic acid + 4-(2-hydroxyethyl)benzene-1,2-diol (toluene, 333.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine&ester+ester|solv:toluene|T:warm` | 3-butyl-3H-2-benzofuran-1-one + 5-ethyl-3,5-dimethyl-1,3-oxazolidine-2,4-dione + (2S)-2-amino-5-[[amino(dimethylamino)methylidene]amino]pentanoic acid (toluene, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+other_organic|solv:toluene|T:ambient` | 查耳酮 + N,N-dimethylethanamine + 邻苯二甲酰亚胺 (toluene, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+chlorinated_solvent|solv:dcm|T:ambient` | 二氯甲烷 + 磷酸吡哆醛 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+ester|solv:neat|T:ambient` | 3,7-dichloroquinoline-8-carboxylic acid + 丙二酸二乙酯 (neat, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+organohalide|solv:dcm|T:warm` | (E)-1-N'-[(6-chloropyridin-3-yl)methyl]-1-N'-ethyl-1-N-methyl-2-nitroethene-1,1-diamine + 磷酸吡哆醛 (dcm, 353.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+organohalide|solv:toluene|T:ambient` | 1,1,2-trichloro-1,2,2-trifluoroethane + 6-chloro-3H-1,3-benzoxazol-2-one (toluene, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:anhydrous_thf|T:warm` | (E)-octadec-9-enal + propyl 4-hydroxybenzoate + 5,6-diamino-1H-pyrimidine-2,4-dione (anhydrous_thf, 333.15K) | 反应 (-) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:dmf|T:ambient` | 3-(3-ethylcyclopentyl)propanoic acid + (3E)-3-hydroxyiminobutan-2-one + hexyl acetate (dmf, 298.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+other_organic|solv:anhydrous_thf|T:warm` | 联苯胺 + 2-butyl-2-ethylpropane-1,3-diol (anhydrous_thf, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:neat|T:warm` | octane-1-thiol + 1-(2-chloropyridin-4-yl)-3-phenylurea (neat, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:toluene|T:warm` | amino sulfamate + 2-hydroperoxybenzoic acid (toluene, 353.15K) | 反应 (-) | PENDING |
| 2 | `halogen+halogen+other_organic|solv:neat|T:ambient` | 铜 + 氯气 + 液溴 (neat, 298.15K) | 反应 (inorganic_redox_fast) | PENDING |
| 1 | `active_metal+amine&mild_salt|solv:neat|T:warm` | 铁 + 氯化钠 (neat, 350K) | 不反应 (-) | PENDING |
| 1 | `active_metal+azide+organohalide|solv:neat|T:warm` | 锌 + 叠氮化钠 + 氯化钡 (neat, 350K) | 不反应 (-) | PENDING |
| 1 | `active_metal+azide+other_organic|solv:neat|T:warm` | 叠氮化钠 + 硫酸铜 + 锌 (neat, 350K) | 反应 (inorganic_redox_fast) | PENDING |
| 1 | `amine&carbonate+amine&mild_salt+other_organic|solv:water|T:warm` | 硫酸铜 + 碳酸钠 + 氯化钠 (water, 350K) | 反应 (ionic_precipitation) | PENDING |
| 1 | `amine&carbonate+amine&mild_salt|solv:neat|T:high_T` | 碳酸钠 + 氯化钠 (neat, 500K) | 不反应 (-) | PENDING |
| 1 | `amine&carbonate+organohalide|solv:neat|T:high_T` | 氯化钡 + 碳酸钠 (neat, 1100K) | 反应 (ionic_precipitation) | PENDING |
| 1 | `amine&ester+other_organic|solv:dmf|T:ambient` | 5-[(3,5-dimethylphenoxy)methyl]-1,3-oxazolidin-2-one + 2-ethylhexyl prop-2-enoate (dmf, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine&mild_salt+azide|solv:water|T:ambient` | 叠氮化钠 + 氯化钠 (water, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine&mild_salt+other_organic|solv:water|T:warm` | 氯化钠 + 硫酸铜 (water, 350K) | 不反应 (-) | PENDING |
| 1 | `amine&mild_salt+strong_acid|solv:water|T:ambient` | 氯化氢 + 氯化钠 (water, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine&organosilicon+organosilicon+other_organic|solv:dcm|T:warm` | trimethoxy-[2-(7-oxabicyclo[4.1.0]heptan-3-yl)ethyl]silane + ethane-1,1-dithiol + 3-(4,5-dihydroimidazol-1-yl)propyl-triethoxysilane (dcm, 333.15K) | 反应 (acid_base) | PENDING |
| 1 | `amine&strong_base+halogen|solv:water|T:high_T` | 氢氧化钠 + 氯气 (water, 1100K) | 不反应 (-) | PENDING |
| 1 | `amine&strong_base+organohalide|solv:water|T:high_T` | 氢氧化钠 + 氯化钡 (water, 500K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine+amine+other_organic+other_organic|solv:toluene|T:high_T` | 2-phosphonooxybenzoic acid + 2-propylpiperidine + diethyl sulfate + 1,3-diaminothiourea + 2-aminoethanesulfinic acid + 2-(diaminomethylideneamino)acetic acid (toluene, 941.59K) | 反应 (acid_base) | PENDING |
| 1 | `amine+amine+amine+amine+other_organic|solv:dcm|T:ambient` | N-ethylaniline + 3-methylbutanal + 2-amino-3-(methylamino)propanoic acid + 1H-1,2,4-triazol-5-amine + 4-二甲氨基吡啶 (dcm, 281.62K) | 反应 (-) | PENDING |
| 1 | `amine+amine+amine+ester+metal_hydride+other_organic|solv:dcm|T:high_T` | pyridine-4-carboxylic acid + 2-[4-(2-hydroxyethyl)piperazin-1-yl]ethanol + 戊酸 + N-ethylaniline + oxepan-2-one + 二异丁基氢化铝 (dcm, 1102.84K) | 反应 (hydride_quench) | PENDING |
| 1 | `amine+amine+amine+other_organic+other_organic+other_organic|solv:neat|T:high_T` | 2,2-dichloroacetamide + pyridine-4-carbaldehyde + 2,5-bis(2-methylbutan-2-yl)benzene-1,4-diol + ethyl 2-dimethoxyphosphinothioylsulfanyl-2-phenylacetate + 4-(2-imidazol-1-ylethoxy)benzoic acid + 3-(4-hydroxyphenyl)propanoic acid (neat, 426.34K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine|solv:dcm|T:warm` | (5-methyl-2-propan-2-ylpyrazol-3-yl) N,N-dimethylcarbamate + hexadecan-1-amine + 4-(aminomethyl)benzenesulfonamide (dcm, 333.15K) | 反应 (-) | PENDING |
| 1 | `amine+amine+amine|solv:dmf|T:warm` | 2-[dodecyl(methyl)amino]acetic acid + (1E)-1-[amino-(3,4-dichloroanilino)methylidene]-2-propan-2-ylguanidine + N-methyl-2-[(2-methylphenyl)-phenylmethoxy]ethanamine (dmf, 353.15K) | 反应 (-) | PENDING |
| 1 | `amine+amine+ester+organohalide+other_organic+other_organic|solv:acetonitrile|T:cold` | oxepane + 2-phosphonooxybenzoic acid + 2-(dimethylamino)acetic acid + 3-bromopropanoic acid + (1R,9S)-7,11-diazatricyclo[7.3.1.02,7]trideca-2,4-dien-6-one + dibutyl (Z)-but-2-enedioate (acetonitrile, 260.5K) | 反应 (bronsted_acid_base) | PENDING |
| 1 | `amine+amine+ester+organohalide+other_organic+other_organic|solv:dmf|T:ambient` | dihydroxydiazene + (2,2-dimethyl-3-oxo-1-benzofuran-7-yl) N-methylcarbamate + (3R,4S,5S,6R)-3,4,5-trihydroxy-6-(hydroxymethyl)oxan-2-one + (3-methylphenyl)boronic acid + 2-(2,3,6-trichlorophenyl)acetic acid + 2,5-dimethylthiophene (dmf, 311.32K) | 反应 (bronsted_acid_base) | PENDING |
| 1 | `amine+amine+ester+other_organic|solv:acetonitrile|T:ambient` | 大蒜素 + 2-[1-methyl-5-(4-methylbenzoyl)pyrrol-2-yl]acetic acid + 7,8-dihydroxychromen-2-one + (2S)-2-acetamidobutanedioic acid (acetonitrile, 299.5K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+organohalide+organosilicon+organosilicon|solv:dmf|T:ambient` | (2S)-2-amino-5-[[amino(dimethylamino)methylidene]amino]pentanoic acid + 2-氯苯乙酮 + 氨苯砜 + bis(ethenyl)-dimethylsilane + dimethoxy-methyl-(3,3,3-trifluoropropyl)silane (dmf, 307.9K) | 反应 (-) | PENDING |
