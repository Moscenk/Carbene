# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）

- 更新日期：`2026-12-18` | 去重后待审模式总数：**257**（本次新增 **34**）
- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。

| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |
| ---: | :--- | :--- | :--- | :--- |
| 23 | `other_organic+water_or_alcohol|solv:neat|T:high_T` | 丙二酸 + 水 (neat, 430.15K) | 不反应 (-) | PENDING |
| 10 | `aromatic_hydrocarbon+halogen+organohalide|solv:dcm|T:ambient` | 苯 + 液溴 + 三溴化铁 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 10 | `aromatic_hydrocarbon+halogen|solv:dcm|T:ambient` | 苯 + 液溴 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 8 | `azide+organohalide|solv:dmso|T:warm` | 1-溴丁烷 + 叠氮化钠 (dmso, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 8 | `azide+organohalide|solv:protic_alcohol|T:warm` | 1-溴丁烷 + 叠氮化钠 (protic_alcohol, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 8 | `carbonyl+metal_hydride|solv:anhydrous_thf|T:ambient` | 苯甲醛 + 氢化铝锂 (anhydrous_thf, 273.15K) | 反应 (carbonyl_reduction) | PENDING |
| 8 | `other_organic+water_or_alcohol|solv:neat|T:ambient` | 丙二酸 + 水 (neat, 298.15K) | 不反应 (-) | PENDING |
| 7 | `peroxide+water_or_alcohol|solv:water|T:ambient` | 过氧化氢 + 水 (water, 298.15K) | 不反应 (-) | PENDING |
| 6 | `amine+other_organic|solv:acetonitrile|T:warm` | 2-chloro-6-(trichloromethyl)pyridine + 2-phenylchromen-4-one (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 4 | `amine+amine+other_organic|solv:acetonitrile|T:warm` | (3E)-3-(dimethylcarbamoylimino)-1,1-dimethylurea + S-ethyl N,N-bis(2-methylpropyl)carbamothioate + (2S,3R)-2-amino-3-hydroxy-3-(4-hydroxyphenyl)propanoic acid (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 4 | `amine+other_organic|solv:dcm|T:warm` | 4-methylbenzoic acid + diethyl (6-methyl-2-propan-2-ylpyrimidin-4-yl) phosphate (dcm, 353.15K) | 反应 (-) | PENDING |
| 4 | `amine+other_organic|solv:dmf|T:warm` | N-bromoacetamide + 3-methylbutyl 3-methylbutanoate (dmf, 353.15K) | 不反应 (-) | PENDING |
| 3 | `amine+amine|solv:dmf|T:ambient` | methylcarbamodithioic acid + naphthalene-1,5-diamine (dmf, 298.15K) | 不反应 (-) | PENDING |
| 3 | `amine+other_organic|solv:acetonitrile|T:ambient` | 萘啶酸 + 2-(2-hydroxybenzoyl)oxybenzoic acid (acetonitrile, 298.15K) | 反应 (-) | PENDING |
| 3 | `organohalide+other_organic|solv:toluene|T:warm` | 2-(3-fluoro-4-phenylphenyl)propanoic acid + 4-(2-hydroxyethyl)benzene-1,2-diol (toluene, 333.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine&ester+ester|solv:toluene|T:warm` | 3-butyl-3H-2-benzofuran-1-one + 5-ethyl-3,5-dimethyl-1,3-oxazolidine-2,4-dione + (2S)-2-amino-5-[[amino(dimethylamino)methylidene]amino]pentanoic acid (toluene, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+organohalide+other_organic|solv:anhydrous_thf|T:cold` | 9-methyl-3-(2H-tetrazol-5-yl)pyrido[1,2-a]pyrimidin-4-one + 2-methoxy-5-methylaniline + 4-(dipropylsulfamoyl)benzoic acid + 3,6-dichloro-2-hydroxybenzoic acid (anhydrous_thf, 239.07K) | 反应 (bronsted_acid_base) | PENDING |
| 2 | `amine+amine+other_organic|solv:neat|T:warm` | 2-methyl-6-methylideneoct-7-en-2-ol + 9H-pyrido[3,4-b]indole + 2-methyl-4,5-dihydro-1,3-thiazole (neat, 387.49K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+other_organic|solv:toluene|T:ambient` | 查耳酮 + N,N-dimethylethanamine + 邻苯二甲酰亚胺 (toluene, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+amine|solv:neat|T:warm` | 6-methoxy-7H-purin-2-amine + 3-methylbutanamide (neat, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+chlorinated_solvent|solv:dcm|T:ambient` | 二氯甲烷 + 磷酸吡哆醛 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+ester|solv:neat|T:ambient` | 3,7-dichloroquinoline-8-carboxylic acid + 丙二酸二乙酯 (neat, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+organohalide+other_organic+other_organic|solv:neat|T:ambient` | 2-cyclohexylethanol + 1,1-二氯乙烯 + (3R,5S)-3-hydroxy-1-methyl-5-pyridin-3-ylpyrrolidin-2-one + benzyl formate (neat, 318.15K) | 不反应 (-) | PENDING |
| 2 | `amine+organohalide|solv:dcm|T:warm` | (E)-1-N'-[(6-chloropyridin-3-yl)methyl]-1-N'-ethyl-1-N-methyl-2-nitroethene-1,1-diamine + 磷酸吡哆醛 (dcm, 353.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+organohalide|solv:toluene|T:ambient` | 1,1,2-trichloro-1,2,2-trifluoroethane + 6-chloro-3H-1,3-benzoxazol-2-one (toluene, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:anhydrous_thf|T:warm` | (E)-octadec-9-enal + propyl 4-hydroxybenzoate + 5,6-diamino-1H-pyrimidine-2,4-dione (anhydrous_thf, 333.15K) | 反应 (-) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:dmf|T:ambient` | 3-(3-ethylcyclopentyl)propanoic acid + (3E)-3-hydroxyiminobutan-2-one + hexyl acetate (dmf, 298.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:toluene|T:ambient` | N-(4-nitrosophenyl)hydroxylamine + dihydroperoxy(trioxidanyl)oxidanium + phenylmethanethiol (toluene, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:anhydrous_thf|T:warm` | 联苯胺 + 2-butyl-2-ethylpropane-1,3-diol (anhydrous_thf, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:neat|T:warm` | octane-1-thiol + 1-(2-chloropyridin-4-yl)-3-phenylurea (neat, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:toluene|T:warm` | amino sulfamate + 2-hydroperoxybenzoic acid (toluene, 353.15K) | 反应 (-) | PENDING |
| 2 | `halogen+halogen+other_organic|solv:neat|T:ambient` | 铜 + 氯气 + 液溴 (neat, 298.15K) | 反应 (inorganic_redox_fast) | PENDING |
| 2 | `inorganic_species+other_organic|solv:acetonitrile|T:high_T` | 11H-benzo[a]fluorene + 五氧化二氮 (acetonitrile, 918.05K) | 不反应 (-) | PENDING |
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
| 1 | `amine&organosilicon+inorganic_species+other_organic|solv:neat|T:ambient` | isocyanato(trimethyl)silane + 氟磺酸 + 甲基丙烯酸 (neat, 313.06K) | 不反应 (-) | PENDING |
| 1 | `amine&organosilicon+organosilicon+other_organic|solv:dcm|T:warm` | trimethoxy-[2-(7-oxabicyclo[4.1.0]heptan-3-yl)ethyl]silane + ethane-1,1-dithiol + 3-(4,5-dihydroimidazol-1-yl)propyl-triethoxysilane (dcm, 333.15K) | 反应 (acid_base) | PENDING |
| 1 | `amine&strong_base+halogen|solv:water|T:high_T` | 氢氧化钠 + 氯气 (water, 1100K) | 不反应 (-) | PENDING |
| 1 | `amine&strong_base+organohalide|solv:water|T:high_T` | 氢氧化钠 + 氯化钡 (water, 500K) | 不反应 (-) | PENDING |
| 1 | `amine+amine&ester+inorganic_species+organohalide+organosilicon+other_organic|solv:dcm|T:cold` | ethenyl-tris(2-methoxyethoxy)silane + 高锰酸 + 4-(2,2-dimethylhydrazinyl)-4-oxobutanoic acid + 6-(1,3-dioxoisoindol-2-yl)hexaneperoxoic acid + (4R,4aS,6R)-4,4a-dimethyl-6-prop-1-en-2-yl-3,4,5,6,7,8-hexahydronaphthalen-2-one + 1,1-二氯乙烷 (dcm, 230.52K) | 反应 (acid_base) | PENDING |
| 1 | `amine+amine&ester+other_organic|solv:anhydrous_thf|T:ambient` | 4-chlorobut-2-ynyl N-(3-chlorophenyl)carbamate + 2-methyl-1-(2-propan-2-ylpyrazolo[1,5-a]pyridin-3-yl)propan-1-one + cyclohexane-1,4-dicarboxylic acid (anhydrous_thf, 302.2K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine&ester+ester+other_organic+other_organic|solv:acetonitrile|T:high_T` | N-(furan-2-ylmethyl)-7H-purin-6-amine + 4,5,6,7-tetrachloro-2-benzofuran-1,3-dione + 2-(2-amino-3-methoxyphenyl)chromen-4-one + 棕榈油酸 + diethoxyphosphoryl diethyl phosphate + 6-(1,3-dioxoisoindol-2-yl)hexaneperoxoic acid (acetonitrile, 427.07K) | 反应 (bronsted_acid_base) | PENDING |
