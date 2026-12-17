# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）

- 更新日期：`2026-12-17` | 去重后待审模式总数：**55**（本次新增 **34**）
- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。

| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |
| ---: | :--- | :--- | :--- | :--- |
| 7 | `aromatic_hydrocarbon+halogen+organohalide|solv:dcm|T:ambient` | 苯 + 液溴 + 三溴化铁 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 7 | `aromatic_hydrocarbon+halogen|solv:dcm|T:ambient` | 苯 + 液溴 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 5 | `azide+organohalide|solv:dmso|T:warm` | 1-溴丁烷 + 叠氮化钠 (dmso, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 5 | `azide+organohalide|solv:protic_alcohol|T:warm` | 1-溴丁烷 + 叠氮化钠 (protic_alcohol, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 5 | `carbonyl+metal_hydride|solv:anhydrous_thf|T:ambient` | 苯甲醛 + 氢化铝锂 (anhydrous_thf, 273.15K) | 反应 (carbonyl_reduction) | PENDING |
| 5 | `other_organic+water_or_alcohol|solv:neat|T:ambient` | 丙二酸 + 水 (neat, 298.15K) | 不反应 (-) | PENDING |
| 5 | `other_organic+water_or_alcohol|solv:neat|T:high_T` | 丙二酸 + 水 (neat, 430.15K) | 不反应 (-) | PENDING |
| 4 | `amine+amine+other_organic|solv:acetonitrile|T:warm` | (3E)-3-(dimethylcarbamoylimino)-1,1-dimethylurea + S-ethyl N,N-bis(2-methylpropyl)carbamothioate + (2S,3R)-2-amino-3-hydroxy-3-(4-hydroxyphenyl)propanoic acid (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 4 | `peroxide+water_or_alcohol|solv:water|T:ambient` | 过氧化氢 + 水 (water, 298.15K) | 不反应 (-) | PENDING |
| 3 | `organohalide+other_organic|solv:toluene|T:warm` | 2-(3-fluoro-4-phenylphenyl)propanoic acid + 4-(2-hydroxyethyl)benzene-1,2-diol (toluene, 333.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine&ester+ester|solv:toluene|T:warm` | 3-butyl-3H-2-benzofuran-1-one + 5-ethyl-3,5-dimethyl-1,3-oxazolidine-2,4-dione + (2S)-2-amino-5-[[amino(dimethylamino)methylidene]amino]pentanoic acid (toluene, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+other_organic|solv:toluene|T:ambient` | 查耳酮 + N,N-dimethylethanamine + 邻苯二甲酰亚胺 (toluene, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+amine|solv:dmf|T:ambient` | methylcarbamodithioic acid + naphthalene-1,5-diamine (dmf, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+chlorinated_solvent|solv:dcm|T:ambient` | 二氯甲烷 + 磷酸吡哆醛 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+ester|solv:neat|T:ambient` | 3,7-dichloroquinoline-8-carboxylic acid + 丙二酸二乙酯 (neat, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+organohalide|solv:dcm|T:warm` | (E)-1-N'-[(6-chloropyridin-3-yl)methyl]-1-N'-ethyl-1-N-methyl-2-nitroethene-1,1-diamine + 磷酸吡哆醛 (dcm, 353.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:anhydrous_thf|T:warm` | (E)-octadec-9-enal + propyl 4-hydroxybenzoate + 5,6-diamino-1H-pyrimidine-2,4-dione (anhydrous_thf, 333.15K) | 反应 (-) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:dmf|T:ambient` | 3-(3-ethylcyclopentyl)propanoic acid + (3E)-3-hydroxyiminobutan-2-one + hexyl acetate (dmf, 298.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+other_organic|solv:acetonitrile|T:ambient` | 萘啶酸 + 2-(2-hydroxybenzoyl)oxybenzoic acid (acetonitrile, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:acetonitrile|T:warm` | 2-chloro-6-(trichloromethyl)pyridine + 2-phenylchromen-4-one (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:dcm|T:warm` | 4-methylbenzoic acid + diethyl (6-methyl-2-propan-2-ylpyrimidin-4-yl) phosphate (dcm, 353.15K) | 反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:dmf|T:warm` | N-bromoacetamide + 3-methylbutyl 3-methylbutanoate (dmf, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:neat|T:warm` | octane-1-thiol + 1-(2-chloropyridin-4-yl)-3-phenylurea (neat, 353.15K) | 不反应 (-) | PENDING |
| 2 | `halogen+halogen+other_organic|solv:neat|T:ambient` | 铜 + 氯气 + 液溴 (neat, 298.15K) | 反应 (inorganic_redox_fast) | PENDING |
| 1 | `active_metal+azide+organohalide|solv:neat|T:warm` | 锌 + 叠氮化钠 + 氯化钡 (neat, 350K) | 不反应 (-) | PENDING |
| 1 | `active_metal+azide+other_organic|solv:neat|T:warm` | 叠氮化钠 + 硫酸铜 + 锌 (neat, 350K) | 反应 (inorganic_redox_fast) | PENDING |
| 1 | `amine&carbonate+amine&mild_salt+other_organic|solv:water|T:warm` | 硫酸铜 + 碳酸钠 + 氯化钠 (water, 350K) | 反应 (ionic_precipitation) | PENDING |
| 1 | `amine&carbonate+organohalide|solv:neat|T:high_T` | 氯化钡 + 碳酸钠 (neat, 1100K) | 反应 (ionic_precipitation) | PENDING |
| 1 | `amine&ester+other_organic|solv:dmf|T:ambient` | 5-[(3,5-dimethylphenoxy)methyl]-1,3-oxazolidin-2-one + 2-ethylhexyl prop-2-enoate (dmf, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine&organosilicon+organosilicon+other_organic|solv:dcm|T:warm` | trimethoxy-[2-(7-oxabicyclo[4.1.0]heptan-3-yl)ethyl]silane + ethane-1,1-dithiol + 3-(4,5-dihydroimidazol-1-yl)propyl-triethoxysilane (dcm, 333.15K) | 反应 (acid_base) | PENDING |
| 1 | `amine&strong_base+organohalide|solv:water|T:high_T` | 氢氧化钠 + 氯化钡 (water, 500K) | 不反应 (-) | PENDING |
| 1 | `amine+amine+amine|solv:dcm|T:warm` | (5-methyl-2-propan-2-ylpyrazol-3-yl) N,N-dimethylcarbamate + hexadecan-1-amine + 4-(aminomethyl)benzenesulfonamide (dcm, 333.15K) | 反应 (-) | PENDING |
| 1 | `amine+amine+other_organic|solv:acetonitrile|T:ambient` | 1,2-丙二醇 + 乙醯半胱氨酸 + methyl N-(1H-benzimidazol-2-yl)carbamate (acetonitrile, 298.15K) | 反应 (-) | PENDING |
| 1 | `amine+amine+other_organic|solv:toluene|T:warm` | 5-methyl-1-phenylpyridin-2-one + furan-2,5-dicarboxylic acid + 2-chloro-6-(trichloromethyl)pyridine (toluene, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine|solv:acetonitrile|T:warm` | 3-(2-amino-1-hydroxyethyl)phenol + (5-methyl-2-propan-2-ylpyrazol-3-yl) N,N-dimethylcarbamate (acetonitrile, 333.15K) | 不反应 (-) | PENDING |
| 1 | `amine+amine|solv:dcm|T:warm` | 6-chloro-1,1-dioxo-4H-1lambda6,2,4-benzothiadiazine-7-sulfonamide + 1-(4-methylphenyl)-3-azabicyclo[3.1.0]hexane (dcm, 353.15K) | 反应 (-) | PENDING |
| 1 | `amine+amine|solv:neat|T:warm` | 6-methoxy-7H-purin-2-amine + 3-methylbutanamide (neat, 353.15K) | 不反应 (-) | PENDING |
| 1 | `amine+azide+other_organic|solv:dmf|T:warm` | butane-1-thiol + 4-(7-bromo-5-methoxy-1-benzofuran-2-yl)piperidine + 2-azidoethanamine (dmf, 333.15K) | 不反应 (-) | PENDING |
| 1 | `amine+organosilicon|solv:dmf|T:warm` | methyl(tripropoxy)silane + piperidine-2,6-dione (dmf, 333.15K) | 不反应 (-) | PENDING |
| 1 | `amine+other_organic+other_organic|solv:acetonitrile|T:ambient` | 1-hydroxy-4-methyl-6-(2,4,4-trimethylpentyl)pyridin-2-one + 1-庚醇 + 5-methylhexan-2-one (acetonitrile, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+other_organic+other_organic|solv:anhydrous_thf|T:ambient` | tris(2-methylpropyl)phosphane + 2-[2-(azocan-1-yl)ethyl]guanidine + (2E,4E)-hexa-2,4-dien-1-ol (anhydrous_thf, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+other_organic+other_organic|solv:neat|T:ambient` | [(1S,4R)-7,7-dimethyl-2-oxo-1-bicyclo[2.2.1]heptanyl]methanesulfonic acid + 4-(3-cyclopentyloxy-4-methoxyphenyl)pyrrolidin-2-one + 4-aminobenzonitrile (neat, 298.15K) | 反应 (acid_base) | PENDING |
| 1 | `amine+other_organic+other_organic|solv:neat|T:warm` | (6E,10E,14E)-2,6,10,14-tetramethylhexadeca-2,6,10,14-tetraene + tert-butyl(diphenyl)silane + 3-methylbutanamide (neat, 333.15K) | 不反应 (-) | PENDING |
| 1 | `amine+other_organic+other_organic|solv:toluene|T:ambient` | N-(4-nitrosophenyl)hydroxylamine + dihydroperoxy(trioxidanyl)oxidanium + phenylmethanethiol (toluene, 298.15K) | 不反应 (-) | PENDING |
| 1 | `amine+other_organic|solv:toluene|T:warm` | amino sulfamate + 2-hydroperoxybenzoic acid (toluene, 353.15K) | 反应 (-) | PENDING |
| 1 | `azide+other_organic+other_organic|solv:neat|T:high_T` | 铜 + 叠氮化钠 + 硫酸铜 (neat, 500K) | 不反应 (-) | PENDING |
| 1 | `azide+other_organic|solv:water|T:high_T` | 硝酸银 + 叠氮化钠 (water, 500K) | 不反应 (-) | PENDING |
| 1 | `azide+other_organic|solv:water|T:warm` | 硝酸银 + 叠氮化钠 (water, 350K) | 不反应 (-) | PENDING |
| 1 | `halogen+halogen+strong_acid|solv:water|T:ambient` | 浓硫酸 + 液溴 + 氯气 (water, 298.15K) | 不反应 (-) | PENDING |
| 1 | `halogen+halogen|solv:water|T:warm` | 液溴 + 氯气 (water, 350K) | 不反应 (-) | PENDING |
