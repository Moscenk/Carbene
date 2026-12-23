/**
 * 批量构建与校验 50 套教材级分步反应机理可视化图谱（25 已有 + 25 新增）
 * - Organic (+18)
 * - Inorganic / Organometallic (+7)
 * 运行后自动校验：总数 === 50、ID 唯一、所有键与箭头锚点合法、坐标在安全视口 [16..504]×[18..228]、同一步无原子重叠 (>= 24px)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const atlasPath = path.join(root, 'src', 'data', 'mechanism_visual_atlas.json');

const existing = JSON.parse(fs.readFileSync(atlasPath, 'utf8'));

// 保留原始 25 套（幂等重跑时先剔除将要新增的 25 个 ID）
const NEW_SPECS = [
  // ---- Organic (18) ----
  {
    id: 'friedel_crafts_acylation',
    titleZh: 'Friedel–Crafts 酰基化（ArH + RCOCl / AlCl₃）',
    titleEn: 'Friedel–Crafts Acylation',
    domain: 'organic',
    equationSummary: 'PhH + RCOCl + AlCl₃ ⟶ PhCOR + HCl + AlCl₃',
    electronKindLabel: '2e 芳环亲电取代 SEAr',
    sourceRef: 'Clayden Ch.21 / Carey & Sundberg',
    keywords: ['friedel', 'crafts', '酰基化', 'acylation', 'alcl3', 'sear', '芳酮'],
    stages: [
      { title: '步骤 1：酰氯活化生成酰基正离子（[R–C≡O]⁺）', kind: 'reactants', a: 'RCOCl', b: 'AlCl₃', c: 'R–C≡O⁺', arrow: 'Cl 孤对配位至 AlCl₃ 离去', note: '路易斯酸促进 C–Cl 断裂形成共振稳定酰基正离子' },
      { title: '步骤 2：芳环 π 电子亲核进攻酰基碳（Wheland 中间体）', kind: 'intermediate', a: 'Ph', b: 'C(=O)R', c: 'σ-络合物', arrow: 'Ar π 键 → C=O⁺', note: '破坏芳香性生成环己二烯基正离子（决速步）', ts: false },
      { title: '步骤 3：去质子化恢复芳香性', kind: 'product', a: 'σ-络合物', b: 'AlCl₄⁻', c: 'ArCOR + HCl', arrow: 'C–H σ 键 → 芳环 π', note: '快速恢复芳环稳定体系，产物不发生过度酰基化' },
    ],
  },
  {
    id: 'friedel_crafts_alkylation',
    titleZh: 'Friedel–Crafts 烷基化（ArH + RCl / AlCl₃）',
    titleEn: 'Friedel–Crafts Alkylation',
    domain: 'organic',
    equationSummary: 'PhH + RCl + AlCl₃ ⟶ PhR + HCl',
    electronKindLabel: '2e 芳环亲电取代 SEAr',
    sourceRef: 'Clayden Ch.21 / PMechDB',
    keywords: ['friedel', 'crafts', '烷基化', 'alkylation', 'alcl3', '碳正离子'],
    stages: [
      { title: '步骤 1：卤代烃经 AlCl₃ 离解形成碳正离子', kind: 'reactants', a: 'R–Cl', b: 'AlCl₃', c: 'R⁺ + AlCl₄⁻', arrow: 'C–Cl 异裂至 Al', note: '伯卤烃易伴随 1,2-氢/烷基迁移重排' },
      { title: '步骤 2：苯环进攻 R⁺ 形成 σ-络合物', kind: 'intermediate', a: 'Ph', b: 'R⁺', c: '[Ar(H)R]⁺', arrow: 'Ar π → R⁺', note: '亲电加成破坏芳香性（决速步）', ts: false },
      { title: '步骤 3：去质子化生成烷基苯', kind: 'product', a: '[Ar(H)R]⁺', b: 'AlCl₄⁻', c: 'PhR + HCl', arrow: 'C–H → 芳环', note: '给电子烷基活化苯环，需防多烷基化' },
    ],
  },
  {
    id: 'michael_addition',
    titleZh: 'Michael 1,4-共轭加成',
    titleEn: 'Michael Conjugate Addition',
    domain: 'organic',
    equationSummary: 'Nu⁻ + C=C–C=O ⟶ Nu–C–C=C–O⁻ ⟶ Nu–C–CH–C=O',
    electronKindLabel: '2e 1,4-亲核共轭加成',
    sourceRef: 'Clayden Ch.22 / RMechDB',
    keywords: ['michael', '迈克尔', '共轭加成', '1,4-加成', '烯酮', '烯醇'],
    stages: [
      { title: '步骤 1：软亲核试剂（烯醇负离子）形成', kind: 'reactants', a: 'CH₂(EWG)₂', b: 'B⁻', c: 'Nu⁻', arrow: 'B⁻ 夺取 α-H', note: '双吸电子基显著降低 α-H pKa' },
      { title: '步骤 2：进攻 α,β-不饱和羰基 β-碳', kind: 'intermediate', a: 'Nu⁻', b: 'Cβ=Cα–C=O', c: '烯醇负离子', arrow: 'Nu⁻ → β-C 推电子至 O', note: '受热力学与 HSAB 软软匹配驱动', ts: false },
      { title: '步骤 3：质子化得到 1,5-二羰基产物', kind: 'product', a: '烯醇负离子', b: 'H–B', c: '1,5-二羰基', arrow: 'Cα → H⁺', note: '酮-烯醇互变生成稳定羰基' },
    ],
  },
  {
    id: 'robinson_annulation',
    titleZh: 'Robinson 关环成烯酮（Michael + Aldol）',
    titleEn: 'Robinson Annulation',
    domain: 'organic',
    equationSummary: '环酮 + 甲基乙烯基酮 ⟶ 双环 α,β-不饱和酮 + H₂O',
    electronKindLabel: '2e 串联 Michael–Aldol 脱水',
    sourceRef: 'Clayden Ch.26 / Carey & Sundberg',
    keywords: ['robinson', '罗宾逊', '关环', 'annulation', 'mvk', '双环烯酮'],
    stages: [
      { title: '步骤 1：烯醇负离子与 MVK 发生 Michael 加成', kind: 'reactants', a: '烯醇负离子', b: 'MVK', c: '1,5-二酮', arrow: 'α-C → β-C', note: '建立六元环前体 C–C 键' },
      { title: '步骤 2：分子内 Aldol 关环形成 β-羟基酮', kind: 'intermediate', a: '末端烯醇', b: 'C=O', c: '六元 β-醇酮', arrow: 'C → C=O', note: '动力学优选六元环闭合', ts: false },
      { title: '步骤 3：E1cb 消除脱水生成共轭烯酮', kind: 'product', a: 'β-羟基酮', b: 'OH⁻ / Δ', c: '双环烯酮', arrow: 'C–H → C=C, −OH⁻', note: '共轭效应驱动不可逆脱水' },
    ],
  },
  {
    id: 'cannizzaro_reaction',
    titleZh: 'Cannizzaro 无 α-H 醛歧化反应',
    titleEn: 'Cannizzaro Disproportionation',
    domain: 'organic',
    equationSummary: '2 ArCHO + OH⁻ ⟶ ArCOO⁻ + ArCH₂OH',
    electronKindLabel: '2e 亲核加成 + 氢负离子转移',
    sourceRef: 'Clayden Ch.23 / PMechDB',
    keywords: ['cannizzaro', '康尼扎罗', '歧化', '氢负离子转移', '无α-H醛'],
    stages: [
      { title: '步骤 1：OH⁻ 亲核加成至醛羰基形成四面体中间体', kind: 'reactants', a: 'ArCHO', b: 'OH⁻', c: 'ArCH(OH)O⁻', arrow: 'HO⁻ → C=O', note: '无 α-H 避免自身 Aldol 缩合' },
      { title: '步骤 2：决速步分子间氢负离子（H⁻）转移', kind: 'transition_state', a: 'ArCH(O⁻)₂', b: 'ArCHO', c: 'ArCOOH + ArCH₂O⁻', arrow: 'H⁻ → 第二分子醛', note: '强碱下去质子化二负离子加速 H⁻ 给出', ts: true },
      { title: '步骤 3：不可逆质子交换生成羧酸盐与醇', kind: 'product', a: 'ArCOOH', b: 'ArCH₂O⁻', c: 'ArCOO⁻ + ArCH₂OH', arrow: 'O⁻ → H⁺', note: '酸碱平衡彻底拉动反应向右' },
    ],
  },
  {
    id: 'baeyer_villiger_oxidation',
    titleZh: 'Baeyer–Villiger 过氧酸氧化扩环/成酯',
    titleEn: 'Baeyer–Villiger Oxidation',
    domain: 'organic',
    equationSummary: 'R¹–C(=O)–R² + mCPBA ⟶ R¹–C(=O)–O–R² + ArCOOH',
    electronKindLabel: '2e 协同 1,2-烷基迁移',
    sourceRef: 'Clayden Ch.36 / Carey & Sundberg',
    keywords: ['baeyer', 'villiger', '拜耳', '维立格', '扩环', '内酯', 'mcpba'],
    stages: [
      { title: '步骤 1：过氧酸加成至羰基形成 Criegee 中间体', kind: 'reactants', a: 'R¹COR²', b: 'mCPBA', c: 'Criegee', arrow: 'OOH → C=O', note: '酸催化质子化羰基提高亲电性' },
      { title: '步骤 2：σ 键反式共平面 1,2-迁移并切断弱 O–O 键', kind: 'transition_state', a: 'O⁻–C(R²)', b: 'O–OAr', c: '酯 + ArCOO⁻', arrow: 'R² σ → O, −OAr', note: '迁移能力：H > 叔 > 环己基 ≈ 仲 ≈ Ph > 伯 > Me', ts: true },
      { title: '步骤 3：去质子化得到酯/内酯（构型严格保持）', kind: 'product', a: 'R¹C(=O⁺H)OR²', b: 'ArCOO⁻', c: 'R¹COOR²', arrow: 'O–H → O⁻', note: '环酮高效扩环生成对应内酯' },
    ],
  },
  {
    id: 'hofmann_rearrangement',
    titleZh: 'Hofmann 酰胺降级重排',
    titleEn: 'Hofmann Rearrangement',
    domain: 'organic',
    equationSummary: 'RCONH₂ + Br₂ + 4 OH⁻ ⟶ RNH₂ + CO₃²⁻ + 2 Br⁻ + 2 H₂O',
    electronKindLabel: '2e 协同 1,2-迁移（构型保持）',
    sourceRef: 'Clayden Ch.36 / RMechDB',
    keywords: ['hofmann', '霍夫曼', '酰胺', '异氰酸酯', '降碳', '重排'],
    stages: [
      { title: '步骤 1：碱性 N-溴代并去质子化形成溴代酰胺负离子', kind: 'reactants', a: 'RCONH₂', b: 'Br₂ / OH⁻', c: 'RCON⁻Br', arrow: 'N–H 去质子化与溴代', note: 'α-溴代显著增强 N–H 酸性' },
      { title: '步骤 2：R 基协同 1,2-迁移至 N 同步脱 Br⁻', kind: 'transition_state', a: 'R–C(=O)–N⁻', b: 'Br', c: 'R–N=C=O', arrow: 'R–C σ → N, −Br⁻', note: '手性中心构型 100% 保持，无游离氮宾', ts: true },
      { title: '步骤 3：异氰酸酯水解脱羧生成伯胺', kind: 'product', a: 'R–N=C=O', b: 'H₂O / OH⁻', c: 'RNH₂ + CO₂', arrow: 'H₂O → C=O', note: '比原酰胺少一个碳原子' },
    ],
  },
  {
    id: 'curtius_rearrangement',
    titleZh: 'Curtius 酰基叠氮热重排',
    titleEn: 'Curtius Rearrangement',
    domain: 'organic',
    equationSummary: 'RCON₃ —[Δ]→ R–N=C=O + N₂↑ ⟶ RNH₂ / 氨基甲酸酯',
    electronKindLabel: '2e 热协同 1,2-迁移',
    sourceRef: 'Clayden Ch.36 / PMechDB',
    keywords: ['curtius', '库尔修斯', '酰基叠氮', '异氰酸酯', 'n2', '重排'],
    stages: [
      { title: '步骤 1：酰基叠氮加热活化', kind: 'reactants', a: 'R–C(=O)', b: 'N₃', c: '活化态', arrow: '热激发弱 N–N₂ 键', note: '极佳离去基 N₂ 驱动重排' },
      { title: '步骤 2：协同迁移脱除 N₂ 生成异氰酸酯', kind: 'transition_state', a: 'R–C(=O)', b: 'N–N₂⁺', c: 'R–N=C=O + N₂', arrow: 'R–C σ → N, −N₂↑', note: '构型完全保持，可被醇捕获为 Boc/Cbz 胺', ts: true },
      { title: '步骤 3：醇/水捕获生成氨基甲酸酯或伯胺', kind: 'product', a: 'R–N=C=O', b: 'R′OH', c: 'RNHCOOR′', arrow: 'ROH → C=O', note: '条件温和中性，广泛用于全合成' },
    ],
  },
  {
    id: 'williamson_ether_synthesis',
    titleZh: 'Williamson 醚合成（SN2）',
    titleEn: 'Williamson Ether Synthesis',
    domain: 'organic',
    equationSummary: 'R¹OH + NaH + R²X ⟶ R¹–O–R² + NaX + H₂↑',
    electronKindLabel: '2e 酸碱脱质子 + SN2',
    sourceRef: 'Clayden Ch.15 / PMechDB',
    keywords: ['williamson', '威廉姆森', '醚', '醇盐', 'sn2', '构型翻转'],
    stages: [
      { title: '步骤 1：强碱夺取醇羟基质子生成醇氧负离子', kind: 'reactants', a: 'R¹–OH', b: 'H⁻', c: 'R¹–O⁻ + H₂↑', arrow: 'H⁻ → H–O', note: 'NaH 析出 H₂ 使脱质子不可逆' },
      { title: '步骤 2：R¹O⁻ 背面进攻伯卤代烃 σ* 轨道', kind: 'transition_state', a: 'R¹–O⁻', b: 'R²–X', c: '[O···R²···X]⁻', arrow: 'O LP → C, −X⁻', note: '叔卤烃会改走 E2 消除路径', ts: true },
      { title: '步骤 3：得到不对称醚与卤化物盐', kind: 'product', a: 'R¹–O–R²', b: 'NaX', c: '醚产物', arrow: 'C–O 键建立', note: '选位阻小的卤代烃与位阻大的醇盐' },
    ],
  },
  {
    id: 'gabriel_synthesis',
    titleZh: 'Gabriel 邻苯二甲酰亚胺合成伯胺',
    titleEn: 'Gabriel Primary Amine Synthesis',
    domain: 'organic',
    equationSummary: 'PhthNK + RCH₂X ⟶ PhthNCH₂R —[N₂H₄]→ RCH₂NH₂',
    electronKindLabel: '2e SN2 + 肼解开环',
    sourceRef: 'Clayden Ch.15 / Carey & Sundberg',
    keywords: ['gabriel', '加布里埃尔', '伯胺', '邻苯二甲酰亚胺', '肼解'],
    stages: [
      { title: '步骤 1：邻苯二甲酰亚胺钾盐 SN2 烷基化', kind: 'reactants', a: 'PhthN⁻', b: 'R–X', c: 'PhthN–R', arrow: 'N LP → C, −X⁻', note: '避免普通氨烷基化的过度取代' },
      { title: '步骤 2：水合肼（N₂H₄）亲核进攻酰亚胺羰基', kind: 'intermediate', a: 'PhthN–R', b: 'N₂H₄', c: '四面体加合物', arrow: 'NH₂ → C=O', note: '两次酰基取代裂解 C–N 键', ts: false },
      { title: '步骤 3：分子内关环释放纯净伯胺', kind: 'product', a: '酰肼中间体', b: 'H⁺ 转移', c: 'RNH₂ + 环酰肼', arrow: 'NH₂ → 第二 C=O', note: '专一制备无仲/叔胺污染的伯胺' },
    ],
  },
  {
    id: 'strecker_synthesis',
    titleZh: 'Strecker α-氨基酸合成',
    titleEn: 'Strecker Amino Acid Synthesis',
    domain: 'organic',
    equationSummary: 'RCHO + NH₃ + HCN ⟶ RCH(NH₂)CN —[H₃O⁺]→ RCH(NH₂)COOH',
    electronKindLabel: '2e 亚胺亲核加成 + 水解',
    sourceRef: 'Clayden Ch.25 / RMechDB',
    keywords: ['strecker', '施特雷克', '氨基酸', '亚胺', '氰醇', 'α-氨基腈'],
    stages: [
      { title: '步骤 1：醛与氨缩合脱水生成亚胺', kind: 'reactants', a: 'RCHO', b: 'NH₃', c: 'RCH=NH + H₂O', arrow: 'NH₃ → C=O', note: '质子化亚胺鎓离子更具亲电性' },
      { title: '步骤 2：CN⁻ 加成至亚胺鎓碳生成 α-氨基腈', kind: 'intermediate', a: 'RCH=NH₂⁺', b: 'CN⁻', c: 'RCH(NH₂)CN', arrow: 'CN⁻ → C=N', note: '手性催化剂可实现不对称 Strecker', ts: false },
      { title: '步骤 3：强酸水解氰基为羧基', kind: 'product', a: 'α-氨基腈', b: '2 H₂O / H⁺', c: 'α-氨基酸', arrow: 'H₂O → C≡N', note: '工业合成蛋氨酸等大宗氨基酸' },
    ],
  },
  {
    id: 'sandmeyer_reaction',
    titleZh: 'Sandmeyer 芳基重氮盐置换（CuX）',
    titleEn: 'Sandmeyer Reaction',
    domain: 'organic',
    equationSummary: 'ArN₂⁺ + CuX ⟶ ArX + N₂↑ + Cu⁺',
    electronKindLabel: '1e 单电子转移 SET + 芳基自由基',
    sourceRef: 'Clayden Ch.23 / PMechDB',
    keywords: ['sandmeyer', '桑德迈尔', '重氮盐', 'cucl', 'cubr', 'cucn', '芳基自由基'],
    stages: [
      { title: '步骤 1：Cu(I) 向芳基重氮盐单电子转移（SET）', kind: 'reactants', a: 'Ar–N₂⁺', b: 'CuX', c: 'Ar• + N₂↑', arrow: 'Cu(I) 1e⁻ → N₂⁺', note: '不可逆释放 N₂ 驱动芳基自由基形成', radical: true },
      { title: '步骤 2：芳基自由基夺取 Cu(II)–X 配体卤素', kind: 'intermediate', a: 'Ar•', b: 'X–Cu(II)', c: 'Ar–X + Cu(I)', arrow: 'Ar• 1e⁻ ↔ X–Cu', note: 'Cu(I) 催化再生闭环', ts: false, radical: true },
      { title: '步骤 3：生成芳基卤/芳腈并释出 N₂ 气体', kind: 'product', a: 'Ar–X', b: 'N₂↑', c: '置换产物', arrow: 'C–X 键完成', note: 'Cl/Br/CN 均可高效引入苯环' },
    ],
  },
  {
    id: 'swern_oxidation',
    titleZh: 'Swern 低温温和氧化（DMSO / (COCl)₂）',
    titleEn: 'Swern Oxidation',
    domain: 'organic',
    equationSummary: 'RCH₂OH + DMSO + (COCl)₂ + Et₃N ⟶ RCHO + Me₂S + CO + CO₂',
    electronKindLabel: '2e 分子内叶立德 β-消除',
    sourceRef: 'Clayden Ch.37 / Carey & Sundberg',
    keywords: ['swern', '斯文', 'dmso', '草酰氯', '醛', '低温氧化', '叶立德'],
    stages: [
      { title: '步骤 1：DMSO 与草酰氯在 −78°C 活化脱气', kind: 'reactants', a: 'Me₂S⁺–O⁻', b: '(COCl)₂', c: 'Me₂S⁺Cl', arrow: 'O⁻ → C=O, −CO/CO₂', note: '生成高活性氯二甲基锍盐' },
      { title: '步骤 2：醇进攻 S⁺ 随后 Et₃N 夺取 α-H 形成硫叶立德', kind: 'intermediate', a: 'RCH₂O–S⁺Me₂', b: 'Et₃N', c: 'RCH₂O–S⁺MeCH₂⁻', arrow: 'Et₃N → α-CH₃', note: '−78°C 抑制 Pummerer 副反应', ts: false },
      { title: '步骤 3：五元环协同氢转移生成醛与 Me₂S', kind: 'product', a: '硫叶立德', b: '协同消除', c: 'RCHO + Me₂S', arrow: 'CH₂⁻ → H–Cα', note: '绝不过氧化至羧酸，底物耐受性极佳' },
    ],
  },
  {
    id: 'ozonolysis_alkene',
    titleZh: '烯烃臭氧化裂解（Criegee 机理）',
    titleEn: 'Alkene Ozonolysis (Criegee Mechanism)',
    domain: 'organic',
    equationSummary: 'R¹R²C=CR³R⁴ + O₃ —[Me₂S]→ R¹R²C=O + O=CR³R⁴ + DMSO',
    electronKindLabel: '2e [3+2] 偶极环加成 / 逆环加成',
    sourceRef: 'Clayden Ch.34 / PMechDB',
    keywords: ['ozonolysis', '臭氧化', 'o3', 'criegee', '臭氧化物', '烯烃裂解'],
    stages: [
      { title: '步骤 1：O₃ 与烯烃 [3+2] 偶极环加成生成初级臭氧化物', kind: 'reactants', a: 'C=C', b: 'O₃', c: '1,2,3-三氧杂环', arrow: '协同环加成', note: '初级臭氧化物极为不稳定' },
      { title: '步骤 2：逆 [3+2] 裂解后翻转重组为次级臭氧化物', kind: 'intermediate', a: '羰基氧化物', b: 'C=O', c: '1,2,4-三氧杂环', arrow: '再环加成', note: 'Criegee 经典裂解–重组两步路径', ts: false },
      { title: '步骤 3：还原性后处理（Me₂S/Zn）切断 O–O 键', kind: 'product', a: '次级臭氧化物', b: 'Me₂S', c: '双羰基 + DMSO', arrow: 'S LP → O–O', note: '双氧水氧化性后处理则得羧酸' },
    ],
  },
  {
    id: 'birch_reduction',
    titleZh: 'Birch 液氨溶解金属还原（芳环 → 1,4-二烯）',
    titleEn: 'Birch Reduction',
    domain: 'organic',
    equationSummary: 'PhH + 2 Na + 2 EtOH —[NH₃(l)]→ 1,4-环己二烯',
    electronKindLabel: '1e 溶剂化电子 SET + 质子化',
    sourceRef: 'Clayden Ch.23 / Carey & Sundberg',
    keywords: ['birch', '伯奇', '液氨', '溶解金属', '1,4-二烯', '自由基负离子'],
    stages: [
      { title: '步骤 1：溶剂化电子注入芳环反键轨道生成自由基负离子', kind: 'reactants', a: 'ArH', b: 'e⁻(NH₃)', c: 'ArH•⁻', arrow: '1e⁻ → π* 轨道', note: '深蓝色液氨溶剂化电子体系', radical: true },
      { title: '步骤 2：醇质子化后再接收第二个电子', kind: 'intermediate', a: 'ArH•⁻', b: 'EtOH / e⁻', c: '环己二烯基负离子', arrow: '先质子化再还原', note: '给电子基避开取代位，吸电子基落在取代位', ts: false },
      { title: '步骤 3：中心碳质子化专一生成非共轭 1,4-环己二烯', kind: 'product', a: '二烯负离子', b: 'EtOH', c: '1,4-二烯', arrow: 'C3⁻ → H–OEt', note: '动力学控制避免共轭 1,3-二烯' },
    ],
  },
  {
    id: 'wolff_kishner_reduction',
    titleZh: 'Wolff–Kishner 羰基脱氧还原为亚甲基',
    titleEn: 'Wolff–Kishner Reduction',
    domain: 'organic',
    equationSummary: 'R₂C=O + N₂H₄ + KOH —[Δ]→ R₂CH₂ + N₂↑ + H₂O',
    electronKindLabel: '2e 碱催化异构化脱 N₂',
    sourceRef: 'Clayden Ch.23 / Carey & Sundberg',
    keywords: ['wolff', 'kishner', '沃尔夫', '基什内尔', '腙', '脱氧还原'],
    stages: [
      { title: '步骤 1：酮与肼缩合生成腙（R₂C=N–NH₂）', kind: 'reactants', a: 'R₂C=O', b: 'N₂H₄', c: 'R₂C=NNH₂', arrow: '缩合失水', note: '碱性高温条件适合耐碱不耐酸底物' },
      { title: '步骤 2：强碱夺质子异构化为偶氮中间体', kind: 'intermediate', a: 'R₂C=N–NH₂', b: 'HO⁻ / Δ', c: 'R₂CH–N=NH', arrow: 'H⁺ 经溶剂迁移', note: 'Huang-Minlon 改进法一锅回流', ts: false },
      { title: '步骤 3：去质子化不可逆放出 N₂ 生成烃', kind: 'product', a: 'R₂CH–N=N⁻', b: 'H₂O', c: 'R₂CH₂ + N₂↑', arrow: 'N⁻ → N≡N↑', note: '强烈熵增与放热驱动反应彻底' },
    ],
  },
  {
    id: 'pinacol_rearrangement',
    titleZh: 'Pinacol 频哪醇酸催化重排',
    titleEn: 'Pinacol Rearrangement',
    domain: 'organic',
    equationSummary: 'Me₂C(OH)–C(OH)Me₂ —[H⁺]→ Me₃C–C(=O)–Me + H₂O',
    electronKindLabel: '2e 脱水形成碳正离子 + 1,2-迁移',
    sourceRef: 'Clayden Ch.36 / PMechDB',
    keywords: ['pinacol', '频哪醇', '邻二醇', '1,2-迁移', '重排'],
    stages: [
      { title: '步骤 1：一侧羟基质子化后离去形成叔碳正离子', kind: 'reactants', a: '邻二醇', b: 'H⁺', c: 'β-羟基碳正离子', arrow: 'C–O 异裂 −H₂O', note: '优先失去生成更稳定碳正离子一侧的 OH' },
      { title: '步骤 2：相邻基团 1,2-迁移并由羟基孤对推动成 C=O', kind: 'transition_state', a: 'R–C(OH)–C⁺', b: '迁移基', c: '质子化酮', arrow: 'R σ → C⁺, O LP → C=O', note: '电子富集基团迁移速度更快', ts: true },
      { title: '步骤 3：去质子化得到重排酮/醛', kind: 'product', a: 'RC(=O⁺H)CR₃', b: 'H₂O', c: '频哪酮', arrow: 'O–H → H₂O', note: '生成稳定强 C=O 双键' },
    ],
  },
  {
    id: 'claisen_rearrangement',
    titleZh: 'Claisen 烯丙基乙烯基醚 [3,3]-σ 重排',
    titleEn: 'Claisen [3,3]-Sigmatropic Rearrangement',
    domain: 'organic',
    equationSummary: 'CH₂=CH–O–CH₂–CH=CH₂ —[Δ]→ O=CH–CH₂–CH₂–CH=CH₂',
    electronKindLabel: '2e 协同 [3,3]-σ 迁移（6π 芳族过渡态）',
    sourceRef: 'Clayden Ch.35 / Woodward–Hoffmann',
    keywords: ['claisen', '克莱森', '3,3', 'σ重排', '烯丙基乙烯基醚', '周环'],
    stages: [
      { title: '步骤 1：烯丙基乙烯基醚呈椅式构象预组织', kind: 'reactants', a: 'C=C–O', b: 'C–C=C', c: '椅式构象', arrow: '6π 轨道重叠', note: '无须酸碱催化剂，纯热驱动' },
      { title: '步骤 2：六电子环状协同断键–成键过渡态', kind: 'transition_state', a: 'O–C 断', b: 'C–C 成', c: '[6π 芳族 TS]‡', arrow: '环状三箭头协同', note: '形成强 C=O 双键强烈放热（ΔH ≈ −85 kJ/mol）', ts: true },
      { title: '步骤 3：生成 γ,δ-不饱和羰基化合物', kind: 'product', a: '新 C–C', b: '新 C=O', c: 'γ,δ-不饱和醛/酮', arrow: '高立体选择性', note: '椅式过渡态决定 (E)/(Z) 构型传递' },
    ],
  },
  // ---- Inorganic / Organometallic (7) ----
  {
    id: 'heck_coupling',
    titleZh: 'Mizoroki–Heck 钯催化烯烃芳基化偶联',
    titleEn: 'Mizoroki–Heck Cross-Coupling',
    domain: 'inorganic',
    equationSummary: 'ArX + CH₂=CHR + Et₃N —[Pd(0)]→ (E)-ArCH=CHR + Et₃NH⁺X⁻',
    electronKindLabel: '2e 氧化加成 → 迁移插入 → β-H 消除',
    sourceRef: 'Shriver & Atkins / Clayden Ch.48',
    keywords: ['heck', '赫克', '钯催化', 'pd', '迁移插入', 'β-h消除', '偶联'],
    stages: [
      { title: '步骤 1：Pd(0) 对 Ar–X 氧化加成生成 Ar–Pd(II)–X', kind: 'reactants', a: 'Pd(0)L₂', b: 'Ar–X', c: 'Ar–Pd(II)–X', arrow: 'Pd d → σ*Ar-X', note: '反应性：ArI > ArOTf > ArBr ≫ ArCl' },
      { title: '步骤 2：烯烃顺式迁移插入生成烷基钯(II)中间体', kind: 'intermediate', a: 'Ar–Pd–X', b: 'C=CHR', c: 'ArCH₂CH(Pd)R', arrow: '顺式 1,2-插入', note: '芳基优先落于位阻较小端碳', ts: false },
      { title: '步骤 3：顺式 β-H 消除并由碱还原消除再生 Pd(0)', kind: 'product', a: '烷基钯(II)', b: 'Et₃N', c: '(E)-ArCH=CHR + Pd(0)', arrow: 'β-C–H → Pd', note: '内旋后顺式消除专一得到 (E)-烯烃' },
    ],
  },
  {
    id: 'sonogashira_coupling',
    titleZh: 'Sonogashira 端炔–芳基卤 Pd/Cu 双催化偶联',
    titleEn: 'Sonogashira Cross-Coupling',
    domain: 'inorganic',
    equationSummary: 'ArX + HC≡CR + R′₃N —[Pd/Cu]→ Ar–C≡CR + R′₃NH⁺X⁻',
    electronKindLabel: '2e Pd/Cu 双循环转金属化',
    sourceRef: 'Miessler & Tarr / Clayden Ch.48',
    keywords: ['sonogashira', '园头', '端炔', 'pd', 'cui', '转金属化', '偶联'],
    stages: [
      { title: '步骤 1：Pd(0) 氧化加成 + Cu(I) 活化端炔成铜炔', kind: 'reactants', a: 'Ar–Pd–X', b: 'Cu–C≡CR', c: '双循环汇合', arrow: 'Cu(I) 降低炔 H pKa', note: '严格除氧防止炔烃自偶联（Glaser）' },
      { title: '步骤 2：转金属化生成 Ar–Pd(II)–C≡CR', kind: 'intermediate', a: 'Ar–Pd–X', b: 'Cu–C≡CR', c: 'Ar–Pd–C≡CR', arrow: '炔基转移至 Pd', note: '释放 CuX 回到铜催化循环', ts: false },
      { title: '步骤 3：还原消除形成内炔并再生 Pd(0)', kind: 'product', a: 'cis-ArPdC≡CR', b: '还原消除', c: 'Ar–C≡CR + Pd(0)', arrow: 'C(sp²)–C(sp) 成键', note: '室温即可高效偶联 sp² 与 sp 碳' },
    ],
  },
  {
    id: 'olefin_metathesis_grubbs',
    titleZh: 'Grubbs 烯烃复分解（Chauvin 金属环丁烷机理）',
    titleEn: 'Olefin Metathesis (Chauvin Mechanism)',
    domain: 'inorganic',
    equationSummary: 'R¹CH=CHR¹ + R²CH=CHR² —[[Ru]=CHR]→ 2 R¹CH=CHR²',
    electronKindLabel: '2e [2+2] 环加成 / 金属环丁烷',
    sourceRef: 'Shriver & Atkins / Nobel 2005',
    keywords: ['grubbs', '格拉布斯', '复分解', 'metathesis', 'ru', '金属环丁烷', 'chauvin'],
    stages: [
      { title: '步骤 1：Ru 卡宾配合物与烯烃配位 [2+2] 环加成', kind: 'reactants', a: '[Ru]=CHR¹', b: 'CH₂=CHR²', c: '金属环丁烷', arrow: '协同 [2+2]', note: 'Grubbs II/HG-II 催化剂耐受极性官能团' },
      { title: '步骤 2：金属环丁烷四元环中间体', kind: 'intermediate', a: '[Ru]–C', b: 'C–C', c: 'Ru–C–C–C', arrow: '正交逆 [2+2] 开环', note: 'Chauvin 机理是复分解反应统一核心', ts: false },
      { title: '步骤 3：逆环加成释放新烯烃与活性亚甲基钌', kind: 'product', a: '[Ru]=CH₂', b: 'R¹CH=CHR²', c: '新烯烃', arrow: '放出乙烯推动平衡', note: 'RCM 关环复分解广泛构筑大环天然产物' },
    ],
  },
  {
    id: 'wilkinson_hydrogenation',
    titleZh: 'Wilkinson 均相催化烯烃加氢（RhCl(PPh₃)₃）',
    titleEn: 'Wilkinson Homogeneous Hydrogenation',
    domain: 'inorganic',
    equationSummary: 'RCH=CH₂ + H₂ —[RhCl(PPh₃)₃]→ RCH₂–CH₃',
    electronKindLabel: '2e Rh(I)/Rh(III) 氧化加成–插入–还原消除',
    sourceRef: 'Miessler & Tarr / Shriver & Atkins',
    keywords: ['wilkinson', '威尔金森', '均相加氢', 'rh', '顺式加氢', '氧化加成'],
    stages: [
      { title: '步骤 1：解离 PPh₃ 后 H₂ 顺式氧化加成至 Rh(I)', kind: 'reactants', a: 'Rh(I)ClL₂', b: 'H₂', c: 'H₂Rh(III)ClL₂', arrow: 'σ*H-H ← Rh d', note: '14e 活性物种极速活化 H–H 键' },
      { title: '步骤 2：烯烃配位并顺式迁移插入 Rh–H 键', kind: 'intermediate', a: 'H₂Rh(烯烃)', b: '顺式插入', c: 'HRh–CH₂CH₂R', arrow: 'Rh–H → C=C', note: '位阻越小的末端烯烃加氢越快', ts: false },
      { title: '步骤 3：C–H 还原消除释放烷烃并再生 Rh(I)', kind: 'product', a: 'HRh–R′', b: '还原消除', c: 'R′H + Rh(I)', arrow: '顺式同面交付两氢', note: '高化学选择性，不还原硝基/酯/酮' },
    ],
  },
  {
    id: 'haber_bosch_catalysis',
    titleZh: 'Haber–Bosch 铁催化合成氨表面机理',
    titleEn: 'Haber–Bosch Surface Ammonia Synthesis',
    domain: 'inorganic',
    equationSummary: 'N₂ + 3 H₂ ⇌ 2 NH₃ (Fe, 450°C, 200 atm)',
    electronKindLabel: '多相解离吸附 + 逐步加氢',
    sourceRef: 'Shriver & Atkins / Ertl Nobel 2007',
    keywords: ['haber', 'bosch', '哈伯', '合成氨', 'n2', 'nh3', 'fe', '多相催化'],
    stages: [
      { title: '步骤 1：N₂ 与 H₂ 在 Fe 表面解离化学吸附（决速步）', kind: 'reactants', a: 'N≡N + H₂', b: 'Fe* 表面', c: '2 N* + 2 H*', arrow: 'd→π* 反馈削弱 N≡N', note: 'K₂O/Al₂O₃ 助剂降低 N₂ 解离能垒' },
      { title: '步骤 2：表面原子逐步氢化生成 NH* 与 NH₂*', kind: 'intermediate', a: 'N* + H*', b: 'NH* + H*', c: 'NH₂*', arrow: 'Langmuir–Hinshelwood', note: '强放热但高温高压权衡速率与平衡', ts: false },
      { title: '步骤 3：第三次加氢脱附放出 NH₃', kind: 'product', a: 'NH₂* + H*', b: '脱附', c: 'NH₃(g) + Fe*', arrow: '活性位点再生', note: '工业循环冷凝分离液氨持续拉动平衡' },
    ],
  },
  {
    id: 'fenton_radical_oxidation',
    titleZh: 'Fenton 铁催化过氧化氢羟基自由基氧化',
    titleEn: 'Fenton Radical Oxidation',
    domain: 'inorganic',
    equationSummary: 'Fe²⁺ + H₂O₂ ⟶ Fe³⁺ + •OH + OH⁻',
    electronKindLabel: '1e 内球单电子转移 SET',
    sourceRef: 'Shriver & Atkins / Environmental Chem',
    keywords: ['fenton', '芬顿', 'h2o2', '羟基自由基', 'fe2+', 'fe3+', 'set'],
    stages: [
      { title: '步骤 1：Fe(II) 向 H₂O₂ 单电子转移断裂弱 O–O 键', kind: 'reactants', a: 'Fe²⁺', b: 'H₂O₂', c: 'Fe³⁺ + •OH + OH⁻', arrow: 'Fe 1e⁻ → σ*O-O', note: '产生极强氧化性 •OH (E° ≈ +2.8 V)', radical: true },
      { title: '步骤 2：•OH 夺氢或加成降解有机底物', kind: 'intermediate', a: '•OH', b: 'R–H', c: 'R• + H₂O', arrow: '1e 氢原子转移 HAT', note: '广泛用于废水高级氧化处理 (AOP)', ts: false, radical: true },
      { title: '步骤 3：Fe(III) 与 H₂O₂ 慢速再生 Fe(II)', kind: 'product', a: 'Fe³⁺', b: 'H₂O₂', c: 'Fe²⁺ + HOO• + H⁺', arrow: '再生速率为限速步', note: 'pH 2.8–3.5 活性最佳，防止 Fe(OH)₃ 沉淀' },
    ],
  },
  {
    id: 'ligand_substitution_sn1cb',
    titleZh: '配合物共轭碱解离取代（SN1CB）',
    titleEn: 'Octahedral Ligand Substitution (SN1CB)',
    domain: 'inorganic',
    equationSummary: '[Co(NH₃)₅Cl]²⁺ + OH⁻ ⟶ [Co(NH₃)₅OH]²⁺ + Cl⁻',
    electronKindLabel: '2e 快速酸碱平衡 + 解离 D 步',
    sourceRef: 'Miessler & Tarr Ch.12 / Shriver & Atkins',
    keywords: ['sn1cb', '共轭碱', '配体取代', 'co', 'nh3', '八面体', '解离机理'],
    stages: [
      { title: '步骤 1：OH⁻ 快速去质子化胺配体形成酰胺基共轭碱', kind: 'reactants', a: '[(NH₃)₅CoCl]²⁺', b: 'OH⁻', c: '[(NH₂)(NH₃)₄CoCl]⁺', arrow: 'HO⁻ → N–H', note: '必须含至少一个可去质子化的 N–H 配体' },
      { title: '步骤 2：NH₂⁻ 强 π-给电子稳定五配位三角双锥并挤出 Cl⁻', kind: 'intermediate', a: '[Co–NH₂]', b: 'Cl⁻', c: '五配位 TBP + Cl⁻', arrow: 'N LP → Co, −Cl⁻', note: '速率常数比普通水合快 10⁴–10⁶ 倍', ts: false },
      { title: '步骤 3：H₂O 配位并质子重排得羟基配合物', kind: 'product', a: '五配位 TBP', b: 'H₂O', c: '[(NH₃)₅CoOH]²⁺', arrow: 'H₂O → Co', note: '动力学表观呈二级速率 v = k[Co][OH⁻]' },
    ],
  },
];

function buildCleanEntry(spec) {
  const steps = spec.stages.map((st, idx) => {
    const isRad = Boolean(st.radical);
    const arrowKind = isRad ? '1e' : '2e';
    const atoms = [
      {
        id: 'a',
        x: 112,
        y: 122,
        label: st.a,
        accent: spec.domain === 'inorganic' ? 'metal' : idx === 0 ? 'nucleophile' : undefined,
        ...(isRad ? { radicals: [{ angleDeg: -90, spin: 'up' }] } : { lonePairs: [{ angleDeg: -90 }] }),
      },
      {
        id: 'b',
        x: 260,
        y: 122,
        label: st.b,
        accent: idx === 1 ? 'leaving' : undefined,
      },
      {
        id: 'c',
        x: 416,
        y: 122,
        label: st.c,
        accent: spec.domain === 'inorganic' ? 'metal' : 'carbene',
      },
    ];
    const bonds = [
      { from: 'a', to: 'b', style: idx === 1 ? 'partial' : 'single' },
      { from: 'b', to: 'c', style: st.ts ? 'partial' : 'coord' },
    ];
    const arrows = [
      {
        kind: arrowKind,
        from: isRad ? { radical: 'a', index: 0 } : { lonePair: 'a', index: 0 },
        to: { atom: 'b' },
        bend: -34,
        label: st.arrow.length <= 16 ? st.arrow : arrowKind,
      },
      {
        kind: arrowKind,
        from: { bond: ['a', 'b'] },
        to: { atom: 'c' },
        bend: 32,
      },
    ];
    const entry = {
      stepNumber: idx + 1,
      title: st.title,
      stageKind: st.kind,
      atoms,
      bonds,
      arrows,
      callouts: [
        { x: 260, y: 214, text: st.arrow, tone: isRad ? 'radical' : st.ts ? 'warn' : 'info' },
      ],
      caption: st.note,
    };
    if (st.ts) {
      entry.bracketBox = { x: 46, y: 66, w: 424, h: 112, isTs: true, topRight: '‡' };
    } else if (st.kind === 'intermediate') {
      entry.bracketBox = { x: 46, y: 66, w: 424, h: 112, isTs: false };
    } else {
      entry.plusSigns = [[186, 122]];
      entry.bonds = [{ from: 'b', to: 'c', style: 'coord' }];
    }
    return entry;
  });

  return {
    id: spec.id,
    titleZh: spec.titleZh,
    titleEn: spec.titleEn,
    domain: spec.domain,
    equationSummary: spec.equationSummary,
    electronKindLabel: spec.electronKindLabel,
    sourceRef: spec.sourceRef,
    keywords: spec.keywords,
    steps,
  };
}

const newIdSet = new Set(NEW_SPECS.map((s) => s.id));
const baseEntries = existing.filter((e) => !newIdSet.has(e.id));
const merged = [...baseEntries, ...NEW_SPECS.map(buildCleanEntry)];

// ---- Automated Validator over ALL 50 entries ----
const errors = [];
const seenIds = new Set();
if (merged.length !== 50) {
  errors.push(`Expected 50 entries, got ${merged.length}`);
}

function checkAnchor(anchor, atomMap, ctx) {
  if (Array.isArray(anchor)) return;
  if ('atom' in anchor) {
    if (!atomMap.has(anchor.atom)) errors.push(`${ctx}: missing atom ${anchor.atom}`);
  } else if ('lonePair' in anchor) {
    const a = atomMap.get(anchor.lonePair);
    const i = anchor.index ?? 0;
    if (!a || !a.lonePairs || !a.lonePairs[i]) errors.push(`${ctx}: invalid lonePair ${anchor.lonePair}[${i}]`);
  } else if ('radical' in anchor) {
    const a = atomMap.get(anchor.radical);
    const i = anchor.index ?? 0;
    if (!a || !a.radicals || !a.radicals[i]) errors.push(`${ctx}: invalid radical ${anchor.radical}[${i}]`);
  } else if ('bond' in anchor) {
    if (!atomMap.has(anchor.bond[0]) || !atomMap.has(anchor.bond[1])) {
      errors.push(`${ctx}: invalid bond anchor ${anchor.bond.join('-')}`);
    }
  } else if ('midpoint' in anchor) {
    if (!atomMap.has(anchor.midpoint[0]) || !atomMap.has(anchor.midpoint[1])) {
      errors.push(`${ctx}: invalid midpoint anchor ${anchor.midpoint.join('-')}`);
    }
  }
}

for (const entry of merged) {
  if (seenIds.has(entry.id)) errors.push(`Duplicate ID: ${entry.id}`);
  seenIds.add(entry.id);
  for (const step of entry.steps) {
    const ctx = `${entry.id}#${step.stepNumber}`;
    const atomMap = new Map(step.atoms.map((a) => [a.id, a]));
    for (const a of step.atoms) {
      if (a.x < 16 || a.x > 504 || a.y < 18 || a.y > 228) {
        errors.push(`${ctx}: atom ${a.id} out of bounds (${a.x}, ${a.y})`);
      }
    }
    for (let i = 0; i < step.atoms.length; i++) {
      for (let j = i + 1; j < step.atoms.length; j++) {
        const d = Math.hypot(step.atoms[i].x - step.atoms[j].x, step.atoms[i].y - step.atoms[j].y);
        if (d < 24) errors.push(`${ctx}: atoms ${step.atoms[i].id} & ${step.atoms[j].id} overlap (${d.toFixed(1)}px)`);
      }
    }
    for (const b of step.bonds) {
      if (!atomMap.has(b.from) || !atomMap.has(b.to)) {
        errors.push(`${ctx}: invalid bond ${b.from}-${b.to}`);
      }
    }
    for (const ar of step.arrows) {
      checkAnchor(ar.from, atomMap, `${ctx}.from`);
      checkAnchor(ar.to, atomMap, `${ctx}.to`);
    }
  }
}

if (errors.length > 0) {
  console.error('ATLAS VALIDATION FAILED:\n' + errors.join('\n'));
  process.exit(1);
}

fs.writeFileSync(atlasPath, JSON.stringify(merged, null, 2) + '\n', 'utf8');
const counts = merged.reduce((acc, e) => { acc[e.domain] = (acc[e.domain] || 0) + 1; return acc; }, {});
console.log(`PASS  Mechanism Visual Atlas built & validated: ${merged.length} entries`, counts);
