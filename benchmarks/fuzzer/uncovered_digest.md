# Carbene 未覆盖反应模式待审摘要（Uncovered Digest）

- 更新日期：`2026-12-17` | 去重后待审模式总数：**21**（本次新增 **2**）
- 说明：日常离线巡检不消耗任何大模型 Token；攒满 20–30 条高频模式后，定期联网精审并回流至 `truth_tables/periodic_audit_truth.jsonl`（标记 `TIER3_PERIODIC_AUDIT`）。

| 频次 | 模式指纹 (`pattern_signature`) | 代表样本 | Carbene 推演 | 状态 |
| ---: | :--- | :--- | :--- | :--- |
| 4 | `amine+amine+other_organic|solv:acetonitrile|T:warm` | (3E)-3-(dimethylcarbamoylimino)-1,1-dimethylurea + S-ethyl N,N-bis(2-methylpropyl)carbamothioate + (2S,3R)-2-amino-3-hydroxy-3-(4-hydroxyphenyl)propanoic acid (acetonitrile, 353.15K) | 不反应 (-) | PENDING |
| 4 | `aromatic_hydrocarbon+halogen+organohalide|solv:dcm|T:ambient` | 苯 + 液溴 + 三溴化铁 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 4 | `aromatic_hydrocarbon+halogen|solv:dcm|T:ambient` | 苯 + 液溴 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine&ester+ester|solv:toluene|T:warm` | 3-butyl-3H-2-benzofuran-1-one + 5-ethyl-3,5-dimethyl-1,3-oxazolidine-2,4-dione + (2S)-2-amino-5-[[amino(dimethylamino)methylidene]amino]pentanoic acid (toluene, 353.15K) | 不反应 (-) | PENDING |
| 2 | `amine+amine+other_organic|solv:toluene|T:ambient` | 查耳酮 + N,N-dimethylethanamine + 邻苯二甲酰亚胺 (toluene, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+amine|solv:dmf|T:ambient` | methylcarbamodithioic acid + naphthalene-1,5-diamine (dmf, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+chlorinated_solvent|solv:dcm|T:ambient` | 二氯甲烷 + 磷酸吡哆醛 (dcm, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+ester|solv:neat|T:ambient` | 3,7-dichloroquinoline-8-carboxylic acid + 丙二酸二乙酯 (neat, 298.15K) | 不反应 (-) | PENDING |
| 2 | `amine+organohalide|solv:dcm|T:warm` | (E)-1-N'-[(6-chloropyridin-3-yl)methyl]-1-N'-ethyl-1-N-methyl-2-nitroethene-1,1-diamine + 磷酸吡哆醛 (dcm, 353.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+other_organic+other_organic|solv:dmf|T:ambient` | 3-(3-ethylcyclopentyl)propanoic acid + (3E)-3-hydroxyiminobutan-2-one + hexyl acetate (dmf, 298.15K) | 反应 (acid_base) | PENDING |
| 2 | `amine+other_organic|solv:acetonitrile|T:ambient` | 萘啶酸 + 2-(2-hydroxybenzoyl)oxybenzoic acid (acetonitrile, 298.15K) | 反应 (-) | PENDING |
| 2 | `amine+other_organic|solv:neat|T:warm` | octane-1-thiol + 1-(2-chloropyridin-4-yl)-3-phenylurea (neat, 353.15K) | 不反应 (-) | PENDING |
| 2 | `azide+organohalide|solv:dmso|T:warm` | 1-溴丁烷 + 叠氮化钠 (dmso, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 2 | `azide+organohalide|solv:protic_alcohol|T:warm` | 1-溴丁烷 + 叠氮化钠 (protic_alcohol, 323.15K) | 反应 (sn2_nucleophilic) | PENDING |
| 2 | `carbonyl+metal_hydride|solv:anhydrous_thf|T:ambient` | 苯甲醛 + 氢化铝锂 (anhydrous_thf, 273.15K) | 反应 (carbonyl_reduction) | PENDING |
| 2 | `halogen+halogen+other_organic|solv:neat|T:ambient` | 铜 + 氯气 + 液溴 (neat, 298.15K) | 反应 (inorganic_redox_fast) | PENDING |
| 2 | `organohalide+other_organic|solv:toluene|T:warm` | 2-(3-fluoro-4-phenylphenyl)propanoic acid + 4-(2-hydroxyethyl)benzene-1,2-diol (toluene, 333.15K) | 不反应 (-) | PENDING |
| 2 | `other_organic+water_or_alcohol|solv:neat|T:ambient` | 丙二酸 + 水 (neat, 298.15K) | 不反应 (-) | PENDING |
| 2 | `other_organic+water_or_alcohol|solv:neat|T:high_T` | 丙二酸 + 水 (neat, 430.15K) | 不反应 (-) | PENDING |
| 1 | `azide+other_organic|solv:water|T:warm` | 硝酸银 + 叠氮化钠 (water, 350K) | 不反应 (-) | PENDING |
| 1 | `peroxide+water_or_alcohol|solv:water|T:ambient` | 过氧化氢 + 水 (water, 298.15K) | 不反应 (-) | PENDING |
