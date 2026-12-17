# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）

- 更新日期：`2026-12-17` | 去重后待审模式总数：**151**（本次新增 **30**）
- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。

| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |
| ---: | :--- | :--- | :--- | :--- |
| 14 | `other_organic+water_or_alcohol|solv:neat|T:high_T` | 丙二酸 + 水 (neat, 430.15K) | 不反应 (-) | PENDING |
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
| 2 | `amine+amine+organohalide+other_organic|solv:anhydrous_thf|T:cold` | 9-methyl-3-(2H-tetrazol-5-yl)pyrido[1,2-a]pyrimidin-4-one + 2-methoxy-5-methylaniline + 4-(dipropylsulfamoyl)benzoic acid + 3,6-dichloro-2-hydroxybenzoic acid (anhydrous_thf, 239.07K) | 反应 (bronsted_acid_base) | PENDING |
| 2 | `amine+amine+other_organic|solv:toluene|T:ambient` | 查耳酮 + N,N-dimethylethanamine + 邻苯二甲酰亚胺 (toluene, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+chlorinated_solvent|solv:dcm|T:ambient` | 二氯甲烷 + 磷酸吡哆醛 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+ester|solv:neat|T:ambient` | 3,7-dichloroquinoline-8-carboxylic acid + 丙二酸二乙酯 (neat, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+organohalide|solv:dcm|T:warm` | (E)-1-N'-[(6-chloropyridin-3-yl)methyl]-1-N'-ethyl-1-N-methyl-2-nitroethene-1,1-diamine + 磷酸吡哆醛 (dcm, 353.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+organohalide|solv:toluene|T:ambient` | 1,1,2-trichloro-1,2,2-trifluoroethane + 6-chloro-3H-1,3-benzoxazol-2-one (toluene, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:anhydrous_thf|T:warm` | (E)-octadec-9-enal + propyl 4-hydroxybenzoate + 5,6-diamino-1H-pyrimidine-2,4-dione (anhydrous_thf, 333.15K) | 反应 (-) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:dmf|T:ambient` | 3-(3-ethylcyclopentyl)propanoic acid + (3E)-3-hydroxyiminobutan-2-one + hexyl acetate (dmf, 298.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:toluene|T:ambient` | N-(4-nitrosophenyl)hydroxylamine + dihydroperoxy(trioxidanyl)oxidanium + phenylmethanethiol (toluene, 298.15K) | 不反应 (-) | PENDING |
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
| 1 | `amine+amine+amine&organosilicon+azide+other_organic+other_organic|solv:toluene|T:ambient` | 2-methyl-1,3-benzothiazole + 3-azidopropan-1-amine + 3-(carbamoylamino)propanoic acid + 1-methyl-5-nitro-2-propan-2-ylimidazole + 3-[diethoxy(methyl)silyl]propan-1-amine + (E)-hexadec-2-enoic acid (toluene, 309.8K) | 反应 (bronsted_acid_base) | PENDING |
| 1 | `amine+amine+amine+amine+amine+other_organic|solv:acetonitrile|T:high_T` | (1E)-1-(2,6,6-trimethylcyclohex-2-en-1-yl)hepta-1,6-dien-3-one + amino hydrogen sulfate + 雙羥萘酸噻嘧啶 + 1-(4-methoxyphenyl)-N-methylpropan-2-amine + 3-aminopropyl(butyl)phosphinic acid + 2,5-dichloroaniline (acetonitrile, 503.39K) | 反应 (acid_base) | PENDING |
| 1 | `amine+amine+amine+amine+organohalide+other_organic|solv:dmf|T:high_T` | [(E)-(2-methyl-2-methylsulfanylpropylidene)amino] N-methylcarbamate + 3-aminopropane-1,2-diol + 1-methoxy-4-nitrobenzene + (3R,5S)-3-hydroxy-1-methyl-5-pyridin-3-ylpyrrolidin-2-one + iodomethanesulfonic acid + 4-[1-hydroxy-2-(propan-2-ylamino)butyl]benzene-1,2-diol (dmf, 444.02K) | 反应 (acid_base) | PENDING |
| 1 | `amine+amine+amine+amine+other_organic+other_organic|solv:toluene|T:high_T` | 2-phosphonooxybenzoic acid + 2-propylpiperidine + diethyl sulfate + 1,3-diaminothiourea + 2-aminoethanesulfinic acid + 2-(diaminomethylideneamino)acetic acid (toluene, 941.59K) | 反应 (acid_base) | PENDING |
| 1 | `amine+amine+amine+amine+other_organic|solv:dcm|T:ambient` | N-ethylaniline + 3-methylbutanal + 2-amino-3-(methylamino)propanoic acid + 1H-1,2,4-triazol-5-amine + 4-二甲氨基吡啶 (dcm, 281.62K) | 反应 (-) | PENDING |
| 1 | `amine+amine+amine+amine+other_organic|solv:dmf|T:ambient` | (2S)-2-amino-3-(4-boronophenyl)propanoic acid + 5,12-dihydrophthalazino[3,2-b]phthalazine-7,14-dione + 6-oxabicyclo[3.1.0]hexane + 2,4-dimethyl-N-phenyl-1,3-thiazole-5-carboxamide + 9H-pyrido[3,4-b]indole (dmf, 307.82K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine+amine|solv:anhydrous_thf|T:ambient` | 4-[1-hydroxy-2-(propan-2-ylamino)butyl]benzene-1,2-diol + 2-ethyl-5-methylpyrazine + amino hydrogen sulfate + N,N'-diphenylethane-1,2-diamine (anhydrous_thf, 286.19K) | 反应 (acid_base) | PENDING |
| 1 | `amine+amine+amine+ester+inorganic_species+other_organic|solv:anhydrous_thf|T:ambient` | 1-hydroxy-2,2,6,6-tetramethylpiperidin-4-ol + 2-[[(2S)-2-amino-3-phenylpropanoyl]amino]acetic acid + cyclohex-2-en-1-one + [(E)-3-phenylprop-2-enyl] propanoate + dihydroxy(trioxidanylperoxyperoxyperoxyperoxyperoxyperoxyperoxy)oxidanium + 苯海拉明 (anhydrous_thf, 293.17K) | 反应 (bronsted_acid_base) | PENDING |
