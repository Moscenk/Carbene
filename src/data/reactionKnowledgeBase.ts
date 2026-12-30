/**
 * 可扩展本地化学反应与机理知识库（启发自 PMechDB / RMechDB / ORD / Clayden）
 * 核心差异化：
 * 1. 不再写死玩具产物 SMILES，而是直接在用户画布上的真实 ChemGraph 上执行子图模式匹配与图变换，
 *    保留用户骨架、立体键（如 SN2 瓦尔登翻转）与取代基，长出真正属于该底物的产物节点；
 * 2. 同时提供分步弯箭头机理讲解、Eyring 竞争分支比 ΔG‡(T) 与同锅试剂安全红牌，直接内嵌于主画布反应边。
 */

import { sanitizeChemGraphStereoLocal } from '../kernel/chemSanitizer';
import { analyzeGraphLocal, cloneGraph } from '../kernel/localKernel';
import { checkReagentCompatibility, type ReagentConflict } from '../kernel/reagentSafety';
import type { AtomNode, ChemGraph } from '../kernel/types';
import {
  getExternalAndCustomReactionEntries,
  ensureExtendedReactionKbLoaded,
  registerReactionKbPack,
  addCustomReactionEntry,
  removeCustomReactionEntry,
  importCustomReactionKbJson,
  exportCustomReactionKbJson,
  getCustomReactionEntries,
  getReactionKbStats,
  subscribeReactionKbLoaded,
  type SerializedReactionKbEntry,
  type SerializedReactionKbPack,
} from '../kernel/reactionKbLoader';

export {
  ensureExtendedReactionKbLoaded,
  registerReactionKbPack,
  addCustomReactionEntry,
  removeCustomReactionEntry,
  importCustomReactionKbJson,
  exportCustomReactionKbJson,
  getCustomReactionEntries,
  getReactionKbStats,
  subscribeReactionKbLoaded,
  type SerializedReactionKbEntry,
  type SerializedReactionKbPack,
};

export type ReactionCategory =
  | '取代 (Substitution)'
  | '消除 (Elimination)'
  | '烯烃加成 (Alkene Addition)'
  | '羰基/酰基 (Carbonyl & Acyl)'
  | '芳环取代 (SEAr)'
  | '氧化还原 (Redox)'
  | '周环反应 (Pericyclic)'
  | '偶联/重排 (Coupling & Rearrangement)';

export interface ReactionConditionsInput {
  tempK: number;
  solvent: 'polar_aprotic' | 'polar_protic' | 'nonpolar';
  energyMode: 'thermal' | 'photochemical';
}

export interface MechanismStep {
  title: string;
  arrowSummary: string;
  detail: string;
}

export interface ReactionKbEntry {
  id: string;
  nameZh: string;
  nameEn: string;
  category: ReactionCategory;
  smirks: string;
  sourceRef: string;
  typicalReagents: string;
  reagentRegex: RegExp;
  typicalDeltaHKj: number;
  typicalDeltaSJ: number; // J/(mol·K)
  conditionsNote: string;
  selectivity: string;
  steps: MechanismStep[];
}

export interface MatchedReactionPath {
  entry: ReactionKbEntry;
  effectiveBarrierKj: number;
  branchingPercent: number;
  reason: string;
  productGraph: ChemGraph | null;
  productFormula: string | null;
}

export interface EdgeMechanismAnalysis {
  substrateFeatures: string[];
  reagentConflicts: ReagentConflict[];
  matches: MatchedReactionPath[];
}

export const REACTION_KNOWLEDGE_BASE: ReactionKbEntry[] = [
  {
    id: 'sn2',
    nameZh: '双分子亲核取代 (Sₙ2)',
    nameEn: 'Bimolecular Nucleophilic Substitution',
    category: '取代 (Substitution)',
    smirks: '[C;X4:1]-[Cl,Br,I:2].[Nu-:3] >> [C:1]-[Nu:3].[X-:2]',
    sourceRef: 'PMechDB · Clayden Ch.15',
    typicalReagents: 'NaOH, NaCN, NaOMe, NaSH, KI (DMSO/丙酮/DMF)',
    reagentRegex: /naoh|koh|oh-|nacn|kcn|cn-|naome|meo-|eto-|sh-|ki|nai|nh3|胺|氢氧|氰/i,
    typicalDeltaHKj: 78,
    typicalDeltaSJ: -95,
    conditionsNote: '极性非质子溶剂（DMSO/DMF/丙酮）加速；1° > 2° 卤代烃优先',
    selectivity: '严格背面进攻 → 手性中心 100% 构型翻转（Walden Inversion）',
    steps: [
      { title: '一步协同背面进攻', arrowSummary: 'Nu:⁻ → C_α；C_α–X → X:⁻', detail: '亲核试剂沿 C–X σ* 反键轨道 180° 背面进攻，经五配位三角双锥过渡态同步离去卤离子。' },
    ],
  },
  {
    id: 'e2',
    nameZh: '双分子反式消除 (E2)',
    nameEn: 'Bimolecular Elimination',
    category: '消除 (Elimination)',
    smirks: '[H:4]-[C:1]-[C:2]-[Cl,Br,I:3].[B-:5] >> [C:1]=[C:2].[B:5]-[H:4].[X-:3]',
    sourceRef: 'PMechDB · Clayden Ch.17',
    typicalReagents: 'NaOH/Δ, KOH/EtOH, t-BuOK, DBU, LDA',
    reagentRegex: /naoh|koh|etona|meona|t-?buo|叔丁醇|dbu|lda|强碱|热/i,
    typicalDeltaHKj: 88,
    typicalDeltaSJ: -22,
    conditionsNote: '升温 Δ 显著扩大熵项优势；大位阻碱（t-BuOK）几乎专一 E2',
    selectivity: '反式共平面消除；小碱得 Zaitsev 多取代烯烃，大位阻碱得 Hofmann 少取代烯烃',
    steps: [
      { title: '反式共平面协同脱质子与离去', arrowSummary: 'B:⁻ → H_β；C_β–H → C_α=C_β；C_α–X → X:⁻', detail: '碱攫取与离去基呈 180° 反式共平面的 β-H，同步成 π 键并离去 X⁻。' },
    ],
  },
  {
    id: 'sn1',
    nameZh: '单分子亲核取代 (Sₙ1)',
    nameEn: 'Unimolecular Nucleophilic Substitution',
    category: '取代 (Substitution)',
    smirks: '[C;X4:1]-[Cl,Br,I:2] >> [C+:1] >> [C:1]-[OH,OR:3]',
    sourceRef: 'PMechDB · Clayden Ch.15',
    typicalReagents: 'H₂O, EtOH, MeOH, AcOH（极性质子溶剂）',
    reagentRegex: /h2o|水|etoh|meoh|乙醇|甲醇|acoh|弱亲核|溶剂解/i,
    typicalDeltaHKj: 84,
    typicalDeltaSJ: +18,
    conditionsNote: '极性质子溶剂稳定碳正离子与离去基；3° / 苄基 / 烯丙基卤代烃优先',
    selectivity: '平面 sp² 碳正离子两面进攻 → 外消旋化（伴随少量构型翻转）',
    steps: [
      { title: '决速步：C–X 异裂生成碳正离子', arrowSummary: 'C–X → X:⁻', detail: '极性质子溶剂氢键溶剂化离去基，形成平面碳正离子中间体。' },
      { title: '快步：溶剂亲核捕获并去质子', arrowSummary: 'ROH: → C⁺', detail: '弱亲核溶剂从平面上下两面捕获碳正离子，随后脱质子得产物。' },
    ],
  },
  {
    id: 'e1',
    nameZh: '单分子消除 (E1)',
    nameEn: 'Unimolecular Elimination',
    category: '消除 (Elimination)',
    smirks: '[H]-[C:1]-[C:2]-[Cl,Br,I] >> [C:1]=[C:2]',
    sourceRef: 'PMechDB · Clayden Ch.17',
    typicalReagents: 'H₂O/Δ, EtOH/Δ, H₂SO₄/Δ',
    reagentRegex: /h2o|水|etoh|meoh|h2so4|硫酸|酸催化|热/i,
    typicalDeltaHKj: 92,
    typicalDeltaSJ: +32,
    conditionsNote: '与 Sₙ1 共用碳正离子中间体，高温下 E1 比例显著上升',
    selectivity: '主要生成热力学更稳定的 Zaitsev 多取代反式烯烃',
    steps: [
      { title: '决速步：离去基电离形成碳正离子', arrowSummary: 'C–X → X:⁻', detail: '离去基离去形成碳正离子（可发生 1,2-氢/烷基迁移重排）。' },
      { title: '快步：弱碱脱 β-H 形成双键', arrowSummary: 'B: → H_β；C–H → C=C', detail: '溶剂分子夺取 β-质子形成最稳定多取代烯烃。' },
    ],
  },
  {
    id: 'carbonyl_red_nabh4',
    nameZh: '硼氢化钠 / 氢化铝锂羰基还原',
    nameEn: 'Hydride Reduction of Carbonyls',
    category: '氧化还原 (Redox)',
    smirks: '[C:1]=[O:2] >> [C:1]-[OH:2]',
    sourceRef: 'PMechDB · ORD',
    typicalReagents: 'NaBH₄ (MeOH/EtOH) 或 LiAlH₄ (THF) 后 H₃O⁺',
    reagentRegex: /nabh4|lialh4|lah|硼氢化钠|氢化铝锂|还原/i,
    typicalDeltaHKj: 58,
    typicalDeltaSJ: -85,
    conditionsNote: 'NaBH₄ 温和选择性还原醛/酮；LiAlH₄ 可同时还原酯/羧酸/酰胺（须无水醚类）',
    selectivity: '沿 Bürgi–Dunitz 角（~107°）亲核进攻羰基 π* 轨道',
    steps: [
      { title: '氢负离子亲核加成', arrowSummary: 'B–H / Al–H → C(=O)；C=O → O:⁻', detail: '氢负离子进攻缺电子羰基碳，生成四面体烷氧负离子中间体。' },
      { title: '质子化淬灭', arrowSummary: 'O:⁻ → H⁺', detail: '醇溶剂或酸性后处理质子化得到伯醇（由醛）或仲醇（由酮）。' },
    ],
  },
  {
    id: 'alkene_hydrohal',
    nameZh: '烯烃马氏亲电加成 (HX)',
    nameEn: 'Markovnikov Electrophilic Addition',
    category: '烯烃加成 (Alkene Addition)',
    smirks: '[C:1]=[C:2].[H:3]-[Cl,Br,I:4] >> [C:1]([H:3])-[C:2]-[Cl,Br,I:4]',
    sourceRef: 'PMechDB · Clayden Ch.19',
    typicalReagents: 'HBr, HCl, HI',
    reagentRegex: /\bhbr\b|\bhcl\b|\bhi\b|溴化氢|氯化氢|氢溴酸|盐酸/i,
    typicalDeltaHKj: 66,
    typicalDeltaSJ: -90,
    conditionsNote: '室温无过氧化物条件（有 ROOR 时转自由基反马氏加成）',
    selectivity: '遵循 Markovnikov 规则：H 加在含氢较多的双键碳，X 接在取代基较多的碳上',
    steps: [
      { title: 'π 键亲核进攻质子', arrowSummary: 'C=C → H–X；H–X → X:⁻', detail: '双键 π 电子捕获质子，优先生成更稳定的高取代碳正离子。' },
      { title: '卤离子捕获碳正离子', arrowSummary: 'X:⁻ → C⁺', detail: '卤负离子进攻碳正离子完成加成。' },
    ],
  },
  {
    id: 'alkene_bromination',
    nameZh: '烯烃反式双卤代 (Br₂ / Cl₂)',
    nameEn: 'Anti-Halogenation via Halonium Ion',
    category: '烯烃加成 (Alkene Addition)',
    smirks: '[C:1]=[C:2].[Br:3]-[Br:4] >> [Br:3]-[C:1]-[C:2]-[Br:4]',
    sourceRef: 'PMechDB · Clayden Ch.19',
    typicalReagents: 'Br₂ / CCl₄ 或 CH₂Cl₂',
    reagentRegex: /\bbr2\b|\bcl2\b|溴水|液溴|溴单质/i,
    typicalDeltaHKj: 54,
    typicalDeltaSJ: -105,
    conditionsNote: '惰性溶剂（CH₂Cl₂/CCl₄）；水相中会生成邻卤代醇',
    selectivity: '经三元环状溴鎓离子 → 100% 反式（anti）立体专一加成',
    steps: [
      { title: '形成环状溴鎓离子', arrowSummary: 'C=C → Br–Br；Br: → C', detail: '双键与 Br₂ 同步成三元桥环溴鎓离子，阻挡同侧进攻。' },
      { title: '背面开环', arrowSummary: 'Br:⁻ → C（背面）', detail: 'Br⁻ 从溴鎓离子背面进攻开环，得反式邻二溴代烷。' },
    ],
  },
  {
    id: 'alkene_hydrogenation',
    nameZh: '烯烃催化加氢 (H₂ / Pd-C)',
    nameEn: 'Catalytic Hydrogenation',
    category: '氧化还原 (Redox)',
    smirks: '[C:1]=[C:2] >> [C:1]-[C:2]',
    sourceRef: 'ORD · Clayden Ch.23',
    typicalReagents: 'H₂, Pd/C (或 PtO₂, RhCl(PPh₃)₃)',
    reagentRegex: /\bh2\b|pd\/c|pd-c|pt|催化加氢|氢气/i,
    typicalDeltaHKj: 48,
    typicalDeltaSJ: -110,
    conditionsNote: '非均相贵金属催化（Pd/C、Pt），常温常压即可还原非芳环双键',
    selectivity: '催化剂表面同侧传递 → 严格顺式（syn）加成',
    steps: [
      { title: '金属表面吸附与 H–H 氧化加成', arrowSummary: 'H–H + Pd → H–Pd–H', detail: 'H₂ 与烯烃 π 键同时吸附配位到 Pd 金属表面。' },
      { title: '顺式迁移插入与还原消除', arrowSummary: '双侧同面递送 2H', detail: '两个氢原子先后从同一面转移至双键两碳，脱附得烷烃。' },
    ],
  },
  {
    id: 'alkene_epoxidation',
    nameZh: 'Prilezhaev 环氧化 (mCPBA)',
    nameEn: 'Alkene Epoxidation with Peracid',
    category: '氧化还原 (Redox)',
    smirks: '[C:1]=[C:2] >> [C:1]1-[O]-[C:2]1',
    sourceRef: 'PMechDB · Clayden Ch.19',
    typicalReagents: 'mCPBA (CH₂Cl₂)',
    reagentRegex: /mcpba|过氧酸|r?co3h|环氧化/i,
    typicalDeltaHKj: 62,
    typicalDeltaSJ: -115,
    conditionsNote: '一步“蝴蝶式”协同过渡态；富电子多取代烯烃反应更快',
    selectivity: '严格立体构型保持（顺式烯烃得顺式环氧化物，反式得反式）',
    steps: [
      { title: '蝴蝶式协同氧转移', arrowSummary: 'C=C → O–O（过氧酸）', detail: '单步协同断 O–O 键、成两条 C–O 键并释放间氯苯甲酸。' },
    ],
  },
  {
    id: 'alkene_hydroboration',
    nameZh: '硼氢化-氧化 (反马氏水合)',
    nameEn: 'Hydroboration-Oxidation',
    category: '烯烃加成 (Alkene Addition)',
    smirks: '[C:1]=[C:2] >> [C:1](-[OH])-[C:2]',
    sourceRef: 'PMechDB · ORD',
    typicalReagents: '1) BH₃·THF  2) H₂O₂, NaOH',
    reagentRegex: /bh3|b2h6|9-bbn|硼氢化/i,
    typicalDeltaHKj: 56,
    typicalDeltaSJ: -108,
    conditionsNote: '无碳正离子重排；两步一锅法',
    selectivity: '顺式加成 + 反 Markovnikov 选择性（OH 接在位阻更小的双键碳）',
    steps: [
      { title: '四元环协同顺式硼氢化', arrowSummary: 'C=C + B–H → C(H)–C(BH₂)', detail: '硼原子优先加到空间位阻较小的双键碳上。' },
      { title: '过氧化氢碱性迁移氧化', arrowSummary: 'HO₂⁻ → B；C→O 迁移', detail: '构型保持地把 C–B 键氧化替换为 C–OH 键。' },
    ],
  },
  {
    id: 'alcohol_oxidation_pcc',
    nameZh: '醇选择性氧化 (PCC / Swern)',
    nameEn: 'Mild Alcohol Oxidation (PCC / Swern)',
    category: '氧化还原 (Redox)',
    smirks: '[C:1]-[OH:2] >> [C:1]=[O:2]',
    sourceRef: 'ORD · Clayden Ch.23',
    typicalReagents: 'PCC / CH₂Cl₂, Dess-Martin (DMP), Swern (DMSO/(COCl)₂)',
    reagentRegex: /\bpcc\b|dmp|dess-martin|swern|mno2|温和氧化/i,
    typicalDeltaHKj: 64,
    typicalDeltaSJ: -70,
    conditionsNote: '无水条件将伯醇停在醛（不发生过氧化），仲醇氧化为酮',
    selectivity: '伯醇 → 醛，仲醇 → 酮，叔醇不反应',
    steps: [
      { title: '形成铬酸酯 / 锍盐中间体', arrowSummary: 'ROH → Cr(VI) / S⁺', detail: '羟基与氧化剂成酯/活性中间体。' },
      { title: '碱脱 α-H 同步 β-消除', arrowSummary: 'B: → H_α；C–H → C=O', detail: '消除 α-质子形成 C=O 双键并释放还原态副产物。' },
    ],
  },
  {
    id: 'alcohol_oxidation_jones',
    nameZh: '醇强氧化 (Jones / KMnO₄)',
    nameEn: 'Strong Oxidation to Carboxylic Acid / Ketone',
    category: '氧化还原 (Redox)',
    smirks: '[CH2:1]-[OH:2] >> [C:1](=[O:2])-[OH]',
    sourceRef: 'ORD',
    typicalReagents: 'CrO₃/H₂SO₄ (Jones), KMnO₄, K₂Cr₂O₇/H⁺',
    reagentRegex: /jones|cro3|kmno4|k2cr2o7|高锰酸钾|重铬酸钾|强氧化/i,
    typicalDeltaHKj: 60,
    typicalDeltaSJ: -65,
    conditionsNote: '含水强氧化体系：伯醇先生成醛水合物并彻底氧化为羧酸，仲醇得酮',
    selectivity: '伯醇 → 羧酸；仲醇 → 酮',
    steps: [
      { title: '伯醇氧化为醛并水合', arrowSummary: 'RCH₂OH → RCHO → RCH(OH)₂', detail: '水相中醛迅速水合为偕二醇，继续被 Cr(VI) 氧化为羧酸。' },
    ],
  },
  {
    id: 'sear_nitration',
    nameZh: '芳环亲电硝化 (SₑAr)',
    nameEn: 'Electrophilic Aromatic Nitration',
    category: '芳环取代 (SEAr)',
    smirks: '[cH:1] >> [c:1]-[N+](=O)[O-]',
    sourceRef: 'PMechDB · Clayden Ch.21',
    typicalReagents: '浓 HNO₃ / 浓 H₂SO₄',
    reagentRegex: /hno3|硝酸|硝化|no2\+/i,
    typicalDeltaHKj: 76,
    typicalDeltaSJ: -88,
    conditionsNote: '混酸生成强亲电试剂硝酰阳离子 NO₂⁺',
    selectivity: '给电子基（–OH/–OR/–NR₂/–R）邻对位定位；吸电子基（–NO₂/–COR/–CN）间位定位',
    steps: [
      { title: '生成 Wheland σ-络合物', arrowSummary: 'Ar π → NO₂⁺', detail: '芳环进攻 NO₂⁺ 暂时破坏芳香性形成共轭碳正离子中间体。' },
      { title: '脱质子恢复 6π 芳香性', arrowSummary: 'HSO₄⁻ → H；C–H → 芳环', detail: '快速脱去 ipso-质子恢复芳环芳香稳定化能。' },
    ],
  },
  {
    id: 'sear_halogenation',
    nameZh: '芳环路易斯酸催化卤代 (SₑAr)',
    nameEn: 'Electrophilic Aromatic Halogenation',
    category: '芳环取代 (SEAr)',
    smirks: '[cH:1] >> [c:1]-[Br,Cl]',
    sourceRef: 'PMechDB · ORD',
    typicalReagents: 'Br₂/FeBr₃ 或 Cl₂/AlCl₃',
    reagentRegex: /febr3|fecl3|alcl3.*(?:br2|cl2)|(?:br2|cl2).*fe|芳环卤代/i,
    typicalDeltaHKj: 72,
    typicalDeltaSJ: -84,
    conditionsNote: '需路易斯酸（FeBr₃ / AlCl₃）极化卤素单质；强活化酚/苯胺无需催化剂',
    selectivity: '受既有取代基电子效应与位阻控制（邻对位 vs 间位）',
    steps: [
      { title: '路易斯酸极化卤素并进攻芳环', arrowSummary: 'Ar π → X–X–FeX₃', detail: '形成 Wheland σ-络合物与 FeX₄⁻。' },
      { title: '去质子恢复芳香性', arrowSummary: 'FeX₄⁻ → H', detail: '释放 HX 与再生路易斯酸催化剂。' },
    ],
  },
  {
    id: 'friedel_crafts_acylation',
    nameZh: 'Friedel–Crafts 酰基化',
    nameEn: 'Friedel-Crafts Acylation',
    category: '芳环取代 (SEAr)',
    smirks: '[cH:1].[C:2](=O)Cl >> [c:1]-[C:2](=O)',
    sourceRef: 'ORD · Clayden Ch.21',
    typicalReagents: 'RCOCl / AlCl₃ (CH₂Cl₂)',
    reagentRegex: /accl|ch3cocl|rcocl|酰氯.*alcl3|alcl3.*酰氯|酰基化/i,
    typicalDeltaHKj: 74,
    typicalDeltaSJ: -90,
    conditionsNote: '酰基阳离子无碳正离子重排且产物钝化不会过度多取代；强钝化芳环不反应',
    selectivity: '主要得对位单酰基化芳酮',
    steps: [
      { title: '形成酰基阳离子 R–C≡O⁺', arrowSummary: 'RCOCl + AlCl₃ → RCO⁺ + AlCl₄⁻', detail: '共振稳定的酰基阳离子作为亲电试剂。' },
      { title: 'SₑAr 进攻并脱质子', arrowSummary: 'Ar π → RCO⁺；脱 H⁺', detail: '生成芳酮产物（与 AlCl₃ 络合，水淬灭释放）。' },
    ],
  },
  {
    id: 'acyl_chloride_prep',
    nameZh: '羧酸酰氯化 (SOCl₂ / PCl₃)',
    nameEn: 'Acyl Chloride Formation',
    category: '羰基/酰基 (Carbonyl & Acyl)',
    smirks: '[C:1](=O)-[OH] >> [C:1](=O)-[Cl]',
    sourceRef: 'ORD · Clayden Ch.10',
    typicalReagents: 'SOCl₂ (催化 DMF) 或 (COCl)₂ / PCl₃',
    reagentRegex: /socl2|pcl3|pcl5|\(cocl\)2|氯化亚砜|草酰氯/i,
    typicalDeltaHKj: 65,
    typicalDeltaSJ: +15,
    conditionsNote: '须严格无水无碱（与 NaOH / H₂O 同锅会剧烈水解中和！）',
    selectivity: '副产物 SO₂↑ 与 HCl↑ 逸出推动反应完全转化',
    steps: [
      { title: '形成氯代亚硫酸混酐', arrowSummary: 'RCOOH → SOCl₂', detail: '将难离去的 –OH 转化为极佳离去基 –OS(=O)Cl。' },
      { title: 'Cl⁻ 加成-消除释放 SO₂', arrowSummary: 'Cl⁻ → C=O；离去 SO₂ + Cl⁻', detail: '经四面体中间体坍塌生成高活性酰氯 RCOCl。' },
    ],
  },
  {
    id: 'fischer_esterification',
    nameZh: 'Fischer 酸催化酯化',
    nameEn: 'Fischer Esterification',
    category: '羰基/酰基 (Carbonyl & Acyl)',
    smirks: '[C:1](=O)-[OH].[R:2]-[OH] >> [C:1](=O)-O-[R:2]',
    sourceRef: 'PMechDB · ORD',
    typicalReagents: 'MeOH / EtOH, 催化浓 H₂SO₄, 回流',
    reagentRegex: /(?:meoh|etoh|甲醇|乙醇).*(?:h2so4|h\+|酸|cat)|酯化/i,
    typicalDeltaHKj: 74,
    typicalDeltaSJ: -82,
    conditionsNote: '可逆平衡反应：过量醇或分水（Dean–Stark）驱动正向转化',
    selectivity: '经四面体中间体完成亲核酰基取代（¹⁸O 同位素标记证实断酰氧键）',
    steps: [
      { title: '羰基氧质子化活化', arrowSummary: 'C=O → H⁺', detail: '增强羰基碳亲电性，允许中性醇分子进攻。' },
      { title: '醇亲核加成与质子转移脱水', arrowSummary: 'ROH → C(=OH⁺)；离去 H₂O', detail: '四面体中间体经质子转移消除 H₂O 生成酯。' },
    ],
  },
  {
    id: 'acyl_sub_amide',
    nameZh: '酰卤亲核酰基取代 (胺解/水解/醇解)',
    nameEn: 'Nucleophilic Acyl Substitution',
    category: '羰基/酰基 (Carbonyl & Acyl)',
    smirks: '[C:1](=O)-[Cl] >> [C:1](=O)-[NH2,OH,OR]',
    sourceRef: 'PMechDB · Clayden Ch.10',
    typicalReagents: 'NH₃ / RNH₂ / ROH / H₂O (Et₃N 缚酸)',
    reagentRegex: /nh3|胺|aniline|etoh|meoh|醇|h2o|水|naoh/i,
    typicalDeltaHKj: 52,
    typicalDeltaSJ: -95,
    conditionsNote: '酰氯活性最高，室温即可迅速完成加成-消除',
    selectivity: '加成-消除两步法（绝非单步 Sₙ2）',
    steps: [
      { title: '亲核加成形成四面体中间体', arrowSummary: 'Nu: → C=O；C=O → O:⁻', detail: '亲核试剂进攻 C=O π* 轨道。' },
      { title: '四面体坍塌离去 Cl⁻', arrowSummary: 'O:⁻ → C=O；C–Cl → Cl:⁻', detail: '恢复 C=O 双键并踢出优良离去基 Cl⁻。' },
    ],
  },
  {
    id: 'diels_alder',
    nameZh: 'Diels–Alder [4+2] 环加成',
    nameEn: 'Diels-Alder [4+2] Cycloaddition',
    category: '周环反应 (Pericyclic)',
    smirks: '[C:1]=[C:2]-[C:3]=[C:4].[C:5]=[C:6] >> [C:1]1-[C:2]=[C:3]-[C:4]-[C:5]-[C:6]1',
    sourceRef: 'PMechDB · Woodward-Hoffmann',
    typicalReagents: '亲二烯体（乙烯 / 马来酸酐 / 丙烯酸酯）, 加热 Δ',
    reagentRegex: /c=c|乙烯|马来|丙烯|dienophile|亲二烯|环加成/i,
    typicalDeltaHKj: 82,
    typicalDeltaSJ: -145,
    conditionsNote: '热力学 Δ 允许 [4πs + 2πs]；二烯需呈 s-cis 构象；富电子二烯 + 缺电子亲二烯体最快',
    selectivity: '顺式立体专一 + 动力学 Endo 规则优先（次级轨道相互作用）',
    steps: [
      { title: '6π 协同芳香过渡态环加成', arrowSummary: '3 对 π 电子环状同步迁移', detail: '单步无中间体同步生成两条 σ 键与一条新 C=C 双键，构建六元环。' },
    ],
  },
  {
    id: 'photo_2_2',
    nameZh: '光化学 [2+2] 环加成 (hν)',
    nameEn: 'Photochemical [2+2] Cycloaddition',
    category: '周环反应 (Pericyclic)',
    smirks: '[C:1]=[C:2].[C:3]=[C:4] >> [C:1]1-[C:2]-[C:3]-[C:4]1',
    sourceRef: 'Woodward-Hoffmann · Clayden Ch.34',
    typicalReagents: 'UV 光照 (hν) + 烯烃',
    reagentRegex: /hv|hν|uv|光照|紫外|c=c|乙烯/i,
    typicalDeltaHKj: 50,
    typicalDeltaSJ: -118,
    conditionsNote: '仅在紫外光照 hν 激发 π→π* 后满足对称性允许（热力学条件下禁阻）',
    selectivity: '构建四元环丁烷骨架（如肉桂酸光二聚、分子内 [2+2]）',
    steps: [
      { title: 'π→π* 激发态前线轨道对称性翻转', arrowSummary: 'SOMO–LUMO 同面协同成四元环', detail: '光照激发反转 HOMO 对称性，[2πs + 2πs] 转为对称性允许。' },
    ],
  },
  {
    id: 'grignard_add',
    nameZh: 'Grignard 格氏试剂羰基加成',
    nameEn: 'Grignard Carbonyl Addition',
    category: '羰基/酰基 (Carbonyl & Acyl)',
    smirks: '[C:1]=[O:2].[R:3]-[MgBr] >> [C:1]([R:3])-[OH:2]',
    sourceRef: 'ORD · Clayden Ch.9',
    typicalReagents: 'RMgBr (无水 THF / Et₂O) 后 H₃O⁺',
    reagentRegex: /mgbr|mgcl|grignard|格氏|rli|buli/i,
    typicalDeltaHKj: 52,
    typicalDeltaSJ: -95,
    conditionsNote: '必须绝对无水无质子（遇水/醇/羧酸立刻淬灭生成烷烃）',
    selectivity: '构建新 C–C 键：甲醛→伯醇、醛→仲醇、酮/酯→叔醇',
    steps: [
      { title: '强碳亲核试剂进攻羰基', arrowSummary: 'R–MgBr → C=O；C=O → O:⁻', detail: '极性 C–Mg 键作为强碳负离子等价物进攻 C=O 并配位 Mg²⁺。' },
    ],
  },
  {
    id: 'wittig',
    nameZh: 'Wittig 磷叶立德烯烃化',
    nameEn: 'Wittig Olefination',
    category: '羰基/酰基 (Carbonyl & Acyl)',
    smirks: '[C:1]=[O].[C:2]=[PPh3] >> [C:1]=[C:2]',
    sourceRef: 'ORD · Clayden Ch.27',
    typicalReagents: 'Ph₃P=CHR (或 Ph₃P⁺CH₂R Br⁻ / n-BuLi)',
    reagentRegex: /wittig|pph3|叶立德|ylide/i,
    typicalDeltaHKj: 68,
    typicalDeltaSJ: -110,
    conditionsNote: '精准定位双键位置（无双键异构化副产物）',
    selectivity: '非稳定叶立德主得 Z-烯烃；稳定叶立德（连酯/酮）主得 E-烯烃',
    steps: [
      { title: '形成四元氧杂磷杂环丁烷', arrowSummary: 'C=O + C=P → 四元环', detail: '同步环加成形成 oxaphosphetane 中间体。' },
      { title: '顺式消除释放 Ph₃P=O', arrowSummary: '驱动力：强 P=O 键生成', detail: '不可逆顺式消除得到定位明确的烯烃。' },
    ],
  },
  {
    id: 'suzuki_coupling',
    nameZh: 'Suzuki–Miyaura 钯催化交叉偶联',
    nameEn: 'Suzuki-Miyaura Cross-Coupling',
    category: '偶联/重排 (Coupling & Rearrangement)',
    smirks: '[c:1]-[Br,I,Cl].[R:2]-B(OH)2 >> [c:1]-[R:2]',
    sourceRef: 'ORD · Nobel 2010',
    typicalReagents: 'R-B(OH)₂, Pd(PPh₃)₄, K₂CO₃ (THF/H₂O)',
    reagentRegex: /suzuki|b\(oh\)2|硼酸|pd\(pph3\)|pd\(dppf\)/i,
    typicalDeltaHKj: 78,
    typicalDeltaSJ: -60,
    conditionsNote: '条件温和、耐水耐官能团，需碱活化硼酸完成转金属化',
    selectivity: '高效构建 sp²–sp² 联芳基与共轭二烯 C–C 键，烯烃构型严格保持',
    steps: [
      { title: 'Pd(0) 氧化加成 Ar–X', arrowSummary: 'Pd(0) + Ar–X → Ar–Pd(II)–X', detail: '反应活性：Ar–I > Ar–OTf ≈ Ar–Br >> Ar–Cl。' },
      { title: '碱促进转金属化与还原消除', arrowSummary: 'Ar–Pd–R → Ar–R + Pd(0)', detail: '硼酸根转移有机基团到 Pd(II)，还原消除得偶联产物并再生 Pd(0)。' },
    ],
  },
  {
    id: 'radical_halogenation',
    nameZh: '烷烃自由基卤代 (hν / ROOR)',
    nameEn: 'Free-Radical Halogenation',
    category: '取代 (Substitution)',
    smirks: '[C;X4;H1,H2,H3:1] >> [C:1]-[Br,Cl]',
    sourceRef: 'RMechDB · Clayden Ch.37',
    typicalReagents: 'Br₂ 或 Cl₂ / 光照 hν（或 NBS / AIBN）',
    reagentRegex: /nbs|aibn|(?:br2|cl2).*(?:hv|hν|光照|uv)|自由基/i,
    typicalDeltaHKj: 62,
    typicalDeltaSJ: -15,
    conditionsNote: '单电子自由基链式机理（引发 → 增长 → 终止）',
    selectivity: 'Br₂ 对 3°/苄位/烯丙位选择性极高（3°:2°:1° ≈ 1600:82:1）；Cl₂ 选择性较低',
    steps: [
      { title: '链引发：卤素 1e 均裂', arrowSummary: 'X–X 鱼钩均裂 → 2 X•', detail: '紫外光或热引发剂断裂弱 X–X 键产生卤自由基。' },
      { title: '链增长：攫氢与卤原子转移', arrowSummary: 'R–H + X• → R• + HX；R• + X₂ → R–X + X•', detail: '优先在最稳定自由基位点（3°/烯丙位/苄位）取代。' },
    ],
  },
];

// ===== 真实底物图谱分析与子图变换引擎 =====

function buildAdj(graph: ChemGraph) {
  const atomMap = new Map<number, AtomNode>(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number; bondId: number }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order, bondId: b.id });
    adj.get(b.to)?.push({ to: b.from, order: b.order, bondId: b.id });
  }
  return { atomMap, adj };
}

function nextAtomId(g: ChemGraph): number {
  return g.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
}

function nextBondId(g: ChemGraph): number {
  return g.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;
}

function findOpenOffset(atom: AtomNode, nbrCoords: Array<[number, number]>, len = 58): [number, number] {
  const [x, y] = atom.pos_2d;
  if (nbrCoords.length === 0) return [x + len, y];
  let sx = 0;
  let sy = 0;
  for (const [nx, ny] of nbrCoords) {
    const dx = nx - x;
    const dy = ny - y;
    const d = Math.hypot(dx, dy) || 1;
    sx += dx / d;
    sy += dy / d;
  }
  const ang = Math.hypot(sx, sy) > 0.05 ? Math.atan2(-sy, -sx) : -Math.PI / 2;
  return [
    Math.round((x + Math.cos(ang) * len) * 10) / 10,
    Math.round((y + Math.sin(ang) * len) * 10) / 10,
  ];
}

function detectAromaticSet(
  graph: ChemGraph,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>
): Set<number> {
  const aromatic = new Set<number>();
  const cand = (id: number) => {
    const z = atomMap.get(id)?.atomic_num ?? 0;
    return z === 6 || z === 7 || z === 8 || z === 16;
  };
  for (const start of graph.atoms.map((a) => a.id).filter(cand)) {
    const stack: Array<{ path: number[]; vis: Set<number> }> = [{ path: [start], vis: new Set([start]) }];
    while (stack.length > 0) {
      const { path, vis } = stack.pop()!;
      const cur = path[path.length - 1];
      for (const n of adj.get(cur) ?? []) {
        if (n.to === start && (path.length === 5 || path.length === 6)) {
          let dbl = 0;
          let het = 0;
          for (let i = 0; i < path.length; i++) {
            const u = path[i];
            const v = path[(i + 1) % path.length];
            if ((adj.get(u) ?? []).some((e) => e.to === v && e.order === 2)) dbl += 1;
            const z = atomMap.get(u)?.atomic_num ?? 0;
            if (z === 7 || z === 8 || z === 16) het += 1;
          }
          if ((path.length === 6 && dbl >= 3) || (path.length === 5 && dbl >= 2 && het >= 1)) {
            path.forEach((id) => aromatic.add(id));
          }
          continue;
        }
        if (path.length >= 6 || n.to <= start || vis.has(n.to) || !cand(n.to)) continue;
        const nv = new Set(vis);
        nv.add(n.to);
        stack.push({ path: [...path, n.to], vis: nv });
      }
    }
  }
  return aromatic;
}

/**
 * 在用户真实画布分子 ChemGraph 上执行确定性图变换，生成真实骨架产物（非硬编码 SMILES）。
 */
export function applyReactionTransformOnGraph(
  substrate: ChemGraph,
  mechId: string,
  rawReagents: string
): ChemGraph | null {
  const raw = applyReactionTransformOnGraphInner(substrate, mechId, rawReagents);
  if (!raw) return null;
  // 全局立体化学门禁：清除任何落在非手性中心或小环杂原子上的非法楔形/虚线键
  return sanitizeChemGraphStereoLocal(raw);
}

function applyReactionTransformOnGraphInner(
  substrate: ChemGraph,
  mechId: string,
  rawReagents: string
): ChemGraph | null {
  const g = cloneGraph(substrate);
  g.id = `${substrate.id}-${mechId}-prod`;
  g.revision += 1;
  const { atomMap, adj } = buildAdj(g);
  const aromatic = detectAromaticSet(g, atomMap, adj);
  const lower = rawReagents.toLowerCase();

  const isHal = (z: number) => z === 17 || z === 35 || z === 53;

  // 1. Sₙ2 / Sₙ1：在真实卤代烃 C_α–X 位点替换离去基（Sₙ2 自动翻转楔形/虚线立体键！）
  if (mechId === 'sn2' || mechId === 'sn1') {
    for (const b of g.bonds) {
      if (b.order !== 1) continue;
      const a = atomMap.get(b.from);
      const c = atomMap.get(b.to);
      if (!a || !c) continue;
      const [cAtom, xAtom] =
        a.atomic_num === 6 && isHal(c.atomic_num) && !aromatic.has(a.id)
          ? [a, c]
          : c.atomic_num === 6 && isHal(a.atomic_num) && !aromatic.has(c.id)
            ? [c, a]
            : [null, null];
      if (!cAtom || !xAtom) continue;
      // 跳过酰氯、烯基/炔基卤代烃、以及多卤甲烷/偕多卤代烃（如 CHCl3 / CH2Cl2 / CCl4 不走 Sₙ2）
      const cNbrs = adj.get(cAtom.id) ?? [];
      if (cNbrs.some((n) => n.order >= 2)) continue;
      const halogensOnC = cNbrs.filter((n) => {
        const z = atomMap.get(n.to)?.atomic_num ?? 0;
        return z === 9 || z === 17 || z === 35 || z === 53;
      }).length;
      if (halogensOnC >= 2) continue;

      if (/nacn|kcn|cn-|氰/i.test(lower)) {
        // 替换为 –C≡N
        xAtom.atomic_num = 6;
        const nId = nextAtomId(g);
        const dirX = xAtom.pos_2d[0] - cAtom.pos_2d[0];
        const dirY = xAtom.pos_2d[1] - cAtom.pos_2d[1];
        const d = Math.hypot(dirX, dirY) || 1;
        g.atoms.push({
          id: nId,
          atomic_num: 7,
          formal_charge: 0,
          lone_pairs: 1,
          radical_electrons: 0,
          implicit_h: 0,
          pos_2d: [xAtom.pos_2d[0] + (dirX / d) * 56, xAtom.pos_2d[1] + (dirY / d) * 56],
          pos_3d: null,
        });
        g.bonds.push({ id: nextBondId(g), from: xAtom.id, to: nId, order: 3, stereo: 'None' });
      } else if (/sh-|硫醇/i.test(lower)) {
        xAtom.atomic_num = 16;
      } else if (/nh3|胺/i.test(lower)) {
        xAtom.atomic_num = 7;
      } else {
        // 默认羟基 –OH（或甲氧基/乙氧基）
        xAtom.atomic_num = 8;
        if (/meo|甲醇/i.test(lower)) {
          const mId = nextAtomId(g);
          const pos = findOpenOffset(xAtom, [cAtom.pos_2d], 54);
          g.atoms.push({ id: mId, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: pos, pos_3d: null });
          g.bonds.push({ id: nextBondId(g), from: xAtom.id, to: mId, order: 1, stereo: 'None' });
        }
      }
      // Sₙ2 瓦尔登构型翻转：楔形 ↔ 虚线
      if (mechId === 'sn2') {
        if (b.stereo === 'Wedge') b.stereo = 'Dash';
        else if (b.stereo === 'Dash') b.stereo = 'Wedge';
      } else {
        b.stereo = 'None'; // Sₙ1 外消旋化
      }
      return analyzeGraphLocal(g, true).graph;
    }
  }

  // 2. E2 / E1：删除真实 X，并在 Zaitsev（或大位阻碱 Hofmann）β-C 上生成真实双键
  if (mechId === 'e2' || mechId === 'e1') {
    const isBulky = /t-?buo|叔丁醇|lda|dbu/i.test(lower);
    for (const b of g.bonds) {
      if (b.order !== 1) continue;
      const a = atomMap.get(b.from);
      const c = atomMap.get(b.to);
      if (!a || !c) continue;
      const [cAtom, xAtom] =
        a.atomic_num === 6 && isHal(c.atomic_num) && !aromatic.has(a.id)
          ? [a, c]
          : c.atomic_num === 6 && isHal(a.atomic_num) && !aromatic.has(c.id)
            ? [c, a]
            : [null, null];
      if (!cAtom || !xAtom) continue;
      const betaCandidates = (adj.get(cAtom.id) ?? [])
        .filter((n) => n.order === 1 && n.to !== xAtom.id)
        .map((n) => ({ bondId: n.bondId, atom: atomMap.get(n.to)! }))
        .filter((x) => x.atom && x.atom.atomic_num === 6 && x.atom.implicit_h > 0);
      if (betaCandidates.length === 0) continue;

      // Zaitsev 选碳取代最多的 β-C，Hofmann 选碳取代最少的 β-C
      betaCandidates.sort((u, v) => {
        const subU = (adj.get(u.atom.id) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num === 6).length;
        const subV = (adj.get(v.atom.id) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num === 6).length;
        return isBulky ? subU - subV : subV - subU;
      });
      const chosen = betaCandidates[0];
      const targetBond = g.bonds.find((eb) => eb.id === chosen.bondId);
      if (targetBond) {
        targetBond.order = 2;
        targetBond.stereo = 'None';
      }
      g.atoms = g.atoms.filter((at) => at.id !== xAtom.id);
      g.bonds = g.bonds.filter((eb) => eb.from !== xAtom.id && eb.to !== xAtom.id);
      return analyzeGraphLocal(g, true).graph;
    }
  }

  // 3. 羰基还原 (NaBH4 / LiAlH4)：真实 C=O 降为 C–OH
  if (mechId === 'carbonyl_red_nabh4') {
    for (const b of g.bonds) {
      if (b.order !== 2) continue;
      const a = atomMap.get(b.from);
      const c = atomMap.get(b.to);
      if (!a || !c) continue;
      if ((a.atomic_num === 6 && c.atomic_num === 8) || (c.atomic_num === 6 && a.atomic_num === 8)) {
        b.order = 1;
        return analyzeGraphLocal(g, true).graph;
      }
    }
  }

  // 4. 格氏试剂加成：C=O -> C(–Me)–OH
  if (mechId === 'grignard_add') {
    for (const b of g.bonds) {
      if (b.order !== 2) continue;
      const a = atomMap.get(b.from);
      const c = atomMap.get(b.to);
      if (!a || !c) continue;
      const cAtom = a.atomic_num === 6 && c.atomic_num === 8 ? a : c.atomic_num === 6 && a.atomic_num === 8 ? c : null;
      if (!cAtom) continue;
      b.order = 1;
      const nbrCoords = (adj.get(cAtom.id) ?? []).map((n) => atomMap.get(n.to)!.pos_2d);
      const newCId = nextAtomId(g);
      g.atoms.push({
        id: newCId,
        atomic_num: 6,
        formal_charge: 0,
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: 3,
        pos_2d: findOpenOffset(cAtom, nbrCoords, 58),
        pos_3d: null,
      });
      g.bonds.push({ id: nextBondId(g), from: cAtom.id, to: newCId, order: 1, stereo: 'None' });
      return analyzeGraphLocal(g, true).graph;
    }
  }

  // 5. 烯烃加氢 / 亲电加成 / 双溴代 / 环氧化 / 硼氢化-氧化
  if (
    mechId === 'alkene_hydrogenation' ||
    mechId === 'alkene_hydrohal' ||
    mechId === 'alkene_bromination' ||
    mechId === 'alkene_epoxidation' ||
    mechId === 'alkene_hydroboration'
  ) {
    for (const b of g.bonds) {
      if (b.order !== 2) continue;
      const a = atomMap.get(b.from);
      const c = atomMap.get(b.to);
      if (!a || !c || a.atomic_num !== 6 || c.atomic_num !== 6) continue;
      if (aromatic.has(a.id) && aromatic.has(c.id)) continue;

      b.order = 1;
      if (mechId === 'alkene_hydrogenation') {
        return analyzeGraphLocal(g, true).graph;
      }
      if (mechId === 'alkene_epoxidation') {
        const mx = (a.pos_2d[0] + c.pos_2d[0]) / 2;
        const my = (a.pos_2d[1] + c.pos_2d[1]) / 2;
        const dx = c.pos_2d[0] - a.pos_2d[0];
        const dy = c.pos_2d[1] - a.pos_2d[1];
        const len = Math.hypot(dx, dy) || 1;
        const oId = nextAtomId(g);
        g.atoms.push({
          id: oId,
          atomic_num: 8,
          formal_charge: 0,
          lone_pairs: 2,
          radical_electrons: 0,
          implicit_h: 0,
          pos_2d: [mx - (dy / len) * 44, my + (dx / len) * 44],
          pos_3d: null,
        });
        const b1 = nextBondId(g);
        // 非手性过氧酸（mCPBA）进攻非手性烯烃得外消旋环氧化物，按 IUPAC 2006 规范画平面单键，不强加单一绝对楔形构型
        g.bonds.push({ id: b1, from: a.id, to: oId, order: 1, stereo: 'None' });
        g.bonds.push({ id: b1 + 1, from: c.id, to: oId, order: 1, stereo: 'None' });
        return analyzeGraphLocal(g, true).graph;
      }
      if (mechId === 'alkene_bromination') {
        const halZ = /\bcl2\b/i.test(lower) ? 17 : 35;
        const id1 = nextAtomId(g);
        const id2 = id1 + 1;
        const pos1 = findOpenOffset(a, (adj.get(a.id) ?? []).map((n) => atomMap.get(n.to)!.pos_2d), 54);
        const pos2 = findOpenOffset(c, (adj.get(c.id) ?? []).map((n) => atomMap.get(n.to)!.pos_2d), 54);
        g.atoms.push(
          { id: id1, atomic_num: halZ, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: pos1, pos_3d: null },
          { id: id2, atomic_num: halZ, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: pos2, pos_3d: null }
        );
        const b1 = nextBondId(g);
        // 非手性烯烃经溴鎓离子加成得外消旋/内消旋体，按 IUPAC 规范使用平面单键，避免误标单一绝对 (R)/(S)
        g.bonds.push({ id: b1, from: a.id, to: id1, order: 1, stereo: 'None' });
        g.bonds.push({ id: b1 + 1, from: c.id, to: id2, order: 1, stereo: 'None' });
        return analyzeGraphLocal(g, true).graph;
      }
      // hydrohal (Markovnikov) vs hydroboration (Anti-Markovnikov)
      const degA = (adj.get(a.id) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num === 6).length;
      const degC = (adj.get(c.id) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num === 6).length;
      const target = mechId === 'alkene_hydroboration' ? (degA <= degC ? a : c) : degA >= degC ? a : c;
      const addZ = mechId === 'alkene_hydroboration' ? 8 : /\bhcl\b|氯/i.test(lower) ? 17 : /\bhi\b/i.test(lower) ? 53 : 35;
      const newId = nextAtomId(g);
      const pos = findOpenOffset(target, (adj.get(target.id) ?? []).map((n) => atomMap.get(n.to)!.pos_2d), 54);
      g.atoms.push({ id: newId, atomic_num: addZ, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: pos, pos_3d: null });
      g.bonds.push({ id: nextBondId(g), from: target.id, to: newId, order: 1, stereo: 'None' });
      return analyzeGraphLocal(g, true).graph;
    }
  }

  // 6. 醇氧化 (PCC / Jones)
  if (mechId === 'alcohol_oxidation_pcc' || mechId === 'alcohol_oxidation_jones') {
    for (const b of g.bonds) {
      if (b.order !== 1) continue;
      const a = atomMap.get(b.from);
      const c = atomMap.get(b.to);
      if (!a || !c) continue;
      const [cAtom, oAtom] =
        a.atomic_num === 6 && c.atomic_num === 8 && c.implicit_h > 0 && a.implicit_h > 0 && !aromatic.has(a.id)
          ? [a, c]
          : c.atomic_num === 6 && a.atomic_num === 8 && a.implicit_h > 0 && c.implicit_h > 0 && !aromatic.has(c.id)
            ? [c, a]
            : [null, null];
      if (!cAtom || !oAtom) continue;
      const isPrimary = cAtom.implicit_h >= 2;
      b.order = 2;
      if (mechId === 'alcohol_oxidation_jones' && isPrimary) {
        const ohId = nextAtomId(g);
        const pos = findOpenOffset(cAtom, (adj.get(cAtom.id) ?? []).map((n) => atomMap.get(n.to)!.pos_2d), 56);
        g.atoms.push({ id: ohId, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: pos, pos_3d: null });
        g.bonds.push({ id: nextBondId(g), from: cAtom.id, to: ohId, order: 1, stereo: 'None' });
      }
      return analyzeGraphLocal(g, true).graph;
    }
  }

  // 7. 羧酸酰氯化 / Fischer 酯化 / 酰卤亲核取代
  if (mechId === 'acyl_chloride_prep' || mechId === 'fischer_esterification') {
    for (const a of g.atoms) {
      if (a.atomic_num !== 6) continue;
      const nbrs = adj.get(a.id) ?? [];
      const hasDoubleO = nbrs.some((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
      const ohNbr = nbrs.find((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8 && (atomMap.get(n.to)?.implicit_h ?? 0) > 0);
      if (!hasDoubleO || !ohNbr) continue;
      const ohAtom = atomMap.get(ohNbr.to)!;
      if (mechId === 'acyl_chloride_prep') {
        ohAtom.atomic_num = 17;
      } else {
        const cId = nextAtomId(g);
        const pos = findOpenOffset(ohAtom, [a.pos_2d], 54);
        g.atoms.push({ id: cId, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: pos, pos_3d: null });
        g.bonds.push({ id: nextBondId(g), from: ohAtom.id, to: cId, order: 1, stereo: 'None' });
      }
      return analyzeGraphLocal(g, true).graph;
    }
  }

  if (mechId === 'acyl_sub_amide') {
    for (const a of g.atoms) {
      if (a.atomic_num !== 6) continue;
      const nbrs = adj.get(a.id) ?? [];
      const hasDoubleO = nbrs.some((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
      const clNbr = nbrs.find((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 17);
      if (!hasDoubleO || !clNbr) continue;
      const clAtom = atomMap.get(clNbr.to)!;
      clAtom.atomic_num = /nh3|胺|aniline/i.test(lower) ? 7 : 8;
      return analyzeGraphLocal(g, true).graph;
    }
  }

  // 8. 芳环亲电取代 (SₑAr 硝化 / 卤代 / Friedel-Crafts 酰基化)
  if (mechId === 'sear_nitration' || mechId === 'sear_halogenation' || mechId === 'friedel_crafts_acylation') {
    const arCH = g.atoms.find((a) => aromatic.has(a.id) && a.atomic_num === 6 && a.implicit_h > 0);
    if (arCH) {
      const pos = findOpenOffset(arCH, (adj.get(arCH.id) ?? []).map((n) => atomMap.get(n.to)!.pos_2d), 56);
      if (mechId === 'sear_halogenation') {
        const halZ = /cl2|氯/i.test(lower) ? 17 : 35;
        const hId = nextAtomId(g);
        g.atoms.push({ id: hId, atomic_num: halZ, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: pos, pos_3d: null });
        g.bonds.push({ id: nextBondId(g), from: arCH.id, to: hId, order: 1, stereo: 'None' });
      } else if (mechId === 'sear_nitration') {
        const nId = nextAtomId(g);
        const o1 = nId + 1;
        const o2 = nId + 2;
        const dx = pos[0] - arCH.pos_2d[0];
        const dy = pos[1] - arCH.pos_2d[1];
        const ang = Math.atan2(dy, dx);
        g.atoms.push(
          { id: nId, atomic_num: 7, formal_charge: 1, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: pos, pos_3d: null },
          { id: o1, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [pos[0] + Math.cos(ang + 0.9) * 46, pos[1] + Math.sin(ang + 0.9) * 46], pos_3d: null },
          { id: o2, atomic_num: 8, formal_charge: -1, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [pos[0] + Math.cos(ang - 0.9) * 46, pos[1] + Math.sin(ang - 0.9) * 46], pos_3d: null }
        );
        const b0 = nextBondId(g);
        g.bonds.push(
          { id: b0, from: arCH.id, to: nId, order: 1, stereo: 'None' },
          { id: b0 + 1, from: nId, to: o1, order: 2, stereo: 'None' },
          { id: b0 + 2, from: nId, to: o2, order: 1, stereo: 'None' }
        );
      } else {
        // Friedel-Crafts 乙酰基化 –C(=O)CH3
        const cId = nextAtomId(g);
        const oId = cId + 1;
        const mId = cId + 2;
        const ang = Math.atan2(pos[1] - arCH.pos_2d[1], pos[0] - arCH.pos_2d[0]);
        g.atoms.push(
          { id: cId, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: pos, pos_3d: null },
          { id: oId, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [pos[0] + Math.cos(ang + 1.0) * 48, pos[1] + Math.sin(ang + 1.0) * 48], pos_3d: null },
          { id: mId, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: [pos[0] + Math.cos(ang - 1.0) * 48, pos[1] + Math.sin(ang - 1.0) * 48], pos_3d: null }
        );
        const b0 = nextBondId(g);
        g.bonds.push(
          { id: b0, from: arCH.id, to: cId, order: 1, stereo: 'None' },
          { id: b0 + 1, from: cId, to: oId, order: 2, stereo: 'None' },
          { id: b0 + 2, from: cId, to: mId, order: 1, stereo: 'None' }
        );
      }
      return analyzeGraphLocal(g, true).graph;
    }
  }

  // 9. Diels–Alder [4+2]：在用户真实共轭二烯 C1=C2-C3=C4 上成环！
  if (mechId === 'diels_alder') {
    for (const midBond of g.bonds) {
      if (midBond.order !== 1) continue;
      const c2 = atomMap.get(midBond.from);
      const c3 = atomMap.get(midBond.to);
      if (!c2 || !c3 || c2.atomic_num !== 6 || c3.atomic_num !== 6) continue;
      if (aromatic.has(c2.id) || aromatic.has(c3.id)) continue;
      const b12 = (adj.get(c2.id) ?? []).find((n) => n.order === 2 && n.to !== c3.id && atomMap.get(n.to)?.atomic_num === 6);
      const b34 = (adj.get(c3.id) ?? []).find((n) => n.order === 2 && n.to !== c2.id && atomMap.get(n.to)?.atomic_num === 6);
      if (!b12 || !b34) continue;
      const c1 = atomMap.get(b12.to)!;
      const c4 = atomMap.get(b34.to)!;
      // 迁移双键：C1=C2 -> 1, C2-C3 -> 2, C3=C4 -> 1，并接上乙烯 C5-C6 闭合成真实六元环
      const e12 = g.bonds.find((e) => e.id === b12.bondId);
      const e34 = g.bonds.find((e) => e.id === b34.bondId);
      if (e12) e12.order = 1;
      midBond.order = 2;
      if (e34) e34.order = 1;
      const c5Id = nextAtomId(g);
      const c6Id = c5Id + 1;
      const v1x = c1.pos_2d[0] - c2.pos_2d[0];
      const v1y = c1.pos_2d[1] - c2.pos_2d[1];
      const v4x = c4.pos_2d[0] - c3.pos_2d[0];
      const v4y = c4.pos_2d[1] - c3.pos_2d[1];
      g.atoms.push(
        { id: c5Id, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 2, pos_2d: [c1.pos_2d[0] + v1x * 0.85, c1.pos_2d[1] + v1y * 0.85], pos_3d: null },
        { id: c6Id, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 2, pos_2d: [c4.pos_2d[0] + v4x * 0.85, c4.pos_2d[1] + v4y * 0.85], pos_3d: null }
      );
      const b0 = nextBondId(g);
      g.bonds.push(
        { id: b0, from: c1.id, to: c5Id, order: 1, stereo: 'None' },
        { id: b0 + 1, from: c5Id, to: c6Id, order: 1, stereo: 'None' },
        { id: b0 + 2, from: c6Id, to: c4.id, order: 1, stereo: 'None' }
      );
      return analyzeGraphLocal(g, true).graph;
    }
  }

  return null;
}

/**
 * 在主画布反应边上直接执行的统一机理查表与 Eyring 竞争分析引擎
 */
/** 返回合并后的全量反应机理词条（内置 24 核心 + data/kb/ 扩展 132+ + 用户自定义词条） */
export function getAllReactionKbEntries(): ReactionKbEntry[] {
  const map = new Map<string, ReactionKbEntry>();
  for (const e of REACTION_KNOWLEDGE_BASE) map.set(e.id, e);
  for (const e of getExternalAndCustomReactionEntries()) {
    if (!map.has(e.id) || e.sourceRef === '用户自定义 KB') {
      map.set(e.id, e);
    }
  }
  return Array.from(map.values());
}

const KB_SYNONYM_GROUPS: string[][] = [
  ['eas', 'sear', '亲电芳香取代', '亲电芳环取代', '芳环亲电取代', '芳香亲电取代', 'electrophilic aromatic substitution', 'electrophilic aromatic'],
  ['溴代', '溴化', 'bromination', 'br2', 'febr3', '三溴化铁', '芳环溴代', '苯环溴代'],
  ['氯代', '氯化', 'chlorination', 'cl2', 'fecl3', 'alcl3', '三氯化铝', '三氯化铁'],
  ['硝化', 'nitration', 'hno3', 'no2+', '混酸'],
  ['磺化', 'sulfonation', 'h2so4', 'so3', '浓硫酸'],
  ['傅克', 'friedel', 'friedel-crafts', '酰基化', '烷基化', 'acylation', 'alkylation'],
  ['苯', 'benzene', '芳环', '芳香', 'aromatic'],
  ['偶联', 'coupling', 'suzuki', 'heck', 'sonogashira', 'buchwald', 'palladium', '交叉偶联'],
  ['sn2', '亲核取代', 'nucleophilic substitution'],
  ['sn1', '碳正离子', 'carbocation'],
  ['e2', '消除', 'elimination'],
  ['diels', 'alder', 'diels-alder', '环加成', 'cycloaddition', '周环'],
  ['卡宾', 'carbene', 'ccl2', '环丙烷化', 'cyclopropanation'],
  ['酯化', 'esterification', 'fischer'],
  ['水解', 'hydrolysis', '皂化', 'saponification'],
  ['氧化', 'oxidation', 'swern', 'dmp', 'pcc', 'kmno4', 'mcpba'],
  ['还原', 'reduction', 'nabh4', 'lialh4', 'dibal', '氢化', 'hydrogenation'],
  ['缩合', 'condensation', 'aldol', '羟醛', 'claisen', 'wittig', 'mannich'],
  ['重排', 'rearrangement', 'beckmann', 'pinacol', 'cope', 'claisen', 'wagner'],
  ['加成', 'addition', 'markovnikov', '马氏', '亲电加成', '亲核加成', 'epoxidation', '环氧化'],
  ['点击', 'click', 'azide', '叠氮', 'alkyne', '炔烃'],
  ['光氧化', 'photoredox', 'hv', '光照', '光催化'],
  ['自由基', 'radical', 'nbs', 'aibn', 'peroxide', '过氧化'],
];

const KB_STOP_TOKENS = new Set(['反应', '机理', '催化', '条件', '合成', '的', '与', '和', '及', '中', '在', 'to', 'of', 'in', 'with', 'by', 'and', 'the']);

function tokenizeKbQuery(query: string): string[] {
  const parts = query
    .toLowerCase()
    .split(/[\s,，、;；+/()（）[\]{}:：]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 1);
  return Array.from(new Set(parts));
}

function expandKbSynonyms(tokens: string[]): string[] {
  const expanded = new Set<string>(tokens);
  for (const tok of tokens) {
    if (KB_STOP_TOKENS.has(tok) || tok.length < 2) continue;
    for (const grp of KB_SYNONYM_GROUPS) {
      if (grp.some((g) => g === tok || (tok.length >= 2 && (g.includes(tok) || tok.includes(g))))) {
        for (const g of grp) expanded.add(g);
      }
    }
  }
  return Array.from(expanded);
}

/** 关键词与分类检索全量反应知识库（支持多词分词 + 化学同义词扩展 + 加权相关度排序） */
export function searchReactionKb(query: string, category?: ReactionCategory | '全部'): ReactionKbEntry[] {
  const all = getAllReactionKbEntries().filter((e) => {
    if (category && category !== '全部' && e.category !== category) return false;
    return true;
  });
  const q = query.trim().toLowerCase();
  if (!q) return all;

  const rawTokens = tokenizeKbQuery(q);
  const meaningfulTokens = rawTokens.filter((t) => !KB_STOP_TOKENS.has(t));
  const activeTokens = meaningfulTokens.length > 0 ? meaningfulTokens : rawTokens;
  const expandedTokens = expandKbSynonyms(activeTokens);

  const scored: Array<{ entry: ReactionKbEntry; score: number }> = [];
  for (const e of all) {
    const nameZh = e.nameZh.toLowerCase();
    const nameEn = e.nameEn.toLowerCase();
    const idL = e.id.toLowerCase();
    const reagents = e.typicalReagents.toLowerCase();
    const smirks = e.smirks.toLowerCase();
    const cond = e.conditionsNote.toLowerCase();
    const sel = (e.selectivity || '').toLowerCase();
    const cat = e.category.toLowerCase();
    const stepsText = (e.steps || [])
      .map((s) => `${s.title} ${s.arrowSummary} ${s.detail}`)
      .join(' ')
      .toLowerCase();

    let score = 0;
    // 整串直接命中给予最高加权
    if (nameZh.includes(q) || nameEn.includes(q) || idL.includes(q)) score += 60;
    else if (reagents.includes(q) || smirks.includes(q) || cond.includes(q)) score += 32;

    // 逐原始关键词加权
    for (const tok of activeTokens) {
      if (tok.length < 2 && !/[a-z0-9\u4e00-\u9fa5]/i.test(tok)) continue;
      if (nameZh.includes(tok) || nameEn.includes(tok)) score += 16;
      else if (idL.includes(tok)) score += 13;
      else if (reagents.includes(tok)) score += 11;
      else if (cat.includes(tok)) score += 7;
      else if (smirks.includes(tok)) score += 6;
      else if (cond.includes(tok) || sel.includes(tok)) score += 6;
      else if (stepsText.includes(tok)) score += 4;
    }

    // 化学同义词/缩写扩展加权
    for (const syn of expandedTokens) {
      if (activeTokens.includes(syn)) continue;
      if (nameZh.includes(syn) || nameEn.includes(syn)) score += 9;
      else if (idL.includes(syn)) score += 7;
      else if (reagents.includes(syn)) score += 6;
      else if (cat.includes(syn)) score += 4;
      else if (cond.includes(syn) || sel.includes(syn)) score += 3;
      else if (stepsText.includes(syn)) score += 2;
    }

    if (score >= 4) {
      scored.push({ entry: e, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((x) => x.entry);
}

export function analyzeReactionEdge(
  substrate: ChemGraph,
  rawReagents: string,
  conditions: ReactionConditionsInput = { tempK: 298, solvent: 'polar_aprotic', energyMode: 'thermal' }
): EdgeMechanismAnalysis {
  const { atomMap, adj } = buildAdj(substrate);
  const aromatic = detectAromaticSet(substrate, atomMap, adj);
  const reagentConflicts = checkReagentCompatibility(rawReagents);
  const lower = rawReagents.toLowerCase().trim();
  const T = Math.max(180, Math.min(600, conditions.tempK));

  // 检测真实底物官能团
  let hasAlkylHalide = false;
  let halideDeg = 1;
  let hasAlcohol = false;
  let hasCarboxylicAcid = false;
  let hasAcylChloride = false;
  let hasAldehydeOrKetone = false;
  let hasNonArAlkene = false;
  let hasConjugatedDiene = false;
  const hasAromatic = aromatic.size >= 5;

  const isHal = (z: number) => z === 17 || z === 35 || z === 53;
  for (const a of substrate.atoms) {
    const nbrs = adj.get(a.id) ?? [];
    if (a.atomic_num === 6) {
      const hasDblO = nbrs.some((n) => n.order === 2 && atomMap.get(n.to)?.atomic_num === 8);
      if (hasDblO) {
        const hasOH = nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8 && (atomMap.get(n.to)?.implicit_h ?? 0) > 0);
        const hasCl = nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 17);
        const hasSingleO = nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8);
        const hasN = nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 7);
        if (hasOH) hasCarboxylicAcid = true;
        else if (hasCl) hasAcylChloride = true;
        else if (!hasSingleO && !hasN) hasAldehydeOrKetone = true;
      } else if (!aromatic.has(a.id)) {
        const hasMultipleBond = nbrs.some((n) => n.order >= 2);
        const halogensOnC = nbrs.filter((n) => {
          const z = atomMap.get(n.to)?.atomic_num ?? 0;
          return z === 9 || z === 17 || z === 35 || z === 53;
        }).length;
        if (!hasMultipleBond && halogensOnC === 1 && nbrs.some((n) => n.order === 1 && isHal(atomMap.get(n.to)?.atomic_num ?? 0))) {
          hasAlkylHalide = true;
          halideDeg = Math.max(1, Math.min(3, nbrs.filter((n) => atomMap.get(n.to)?.atomic_num === 6).length));
        }
        if (nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8 && (atomMap.get(n.to)?.implicit_h ?? 0) > 0)) {
          hasAlcohol = true;
        }
      }
    }
  }
  for (const b of substrate.bonds) {
    if (b.order === 2) {
      const u = atomMap.get(b.from);
      const v = atomMap.get(b.to);
      if (u?.atomic_num === 6 && v?.atomic_num === 6 && !(aromatic.has(u.id) && aromatic.has(v.id))) {
        hasNonArAlkene = true;
      }
    }
    if (b.order === 1) {
      const u = atomMap.get(b.from);
      const v = atomMap.get(b.to);
      if (u?.atomic_num === 6 && v?.atomic_num === 6 && !aromatic.has(u.id) && !aromatic.has(v.id)) {
        const uDbl = (adj.get(u.id) ?? []).some((n) => n.order === 2 && n.to !== v.id && atomMap.get(n.to)?.atomic_num === 6);
        const vDbl = (adj.get(v.id) ?? []).some((n) => n.order === 2 && n.to !== u.id && atomMap.get(n.to)?.atomic_num === 6);
        if (uDbl && vDbl) hasConjugatedDiene = true;
      }
    }
  }

  const substrateFeatures: string[] = [];
  if (hasAlkylHalide) substrateFeatures.push(`${halideDeg}° 卤代烃 (C–X)`);
  if (hasAcylChloride) substrateFeatures.push('酰氯 (–COCl)');
  if (hasCarboxylicAcid) substrateFeatures.push('羧酸 (–COOH)');
  if (hasAldehydeOrKetone) substrateFeatures.push('醛/酮羰基 (C=O)');
  if (hasAlcohol) substrateFeatures.push('醇羟基 (C–OH)');
  if (hasConjugatedDiene) substrateFeatures.push('共轭二烯 (4π)');
  else if (hasNonArAlkene) substrateFeatures.push('烯烃双键 (C=C)');
  if (hasAromatic) substrateFeatures.push('芳香共轭环');

  const allEntries = getAllReactionKbEntries();
  const kbById = new Map(allEntries.map((e) => [e.id, e]));
  const rawCands: Array<{ entry: ReactionKbEntry; barrier: number; reason: string }> = [];

  const pushCand = (id: string, barrierAdjust: number, reason: string) => {
    const entry = kbById.get(id);
    if (!entry) return;
    const barrier = Math.max(22, entry.typicalDeltaHKj - (T * entry.typicalDeltaSJ) / 1000 + barrierAdjust);
    rawCands.push({ entry, barrier, reason });
  };

  // 按底物官能团 × 试剂条件精准查表匹配
  if (hasAlkylHalide) {
    const isBulky = /t-?buo|叔丁醇|lda|dbu/i.test(lower);
    const isStrongBase = /naoh|koh|etona|meona|氢氧|强碱/i.test(lower) || isBulky;
    const isGoodNuc = /nacn|kcn|cn-|ki|nai|sh-/i.test(lower);
    const isProtic = /h2o|水|etoh|meoh|乙醇|甲醇/i.test(lower) || (!lower && conditions.solvent === 'polar_protic');
    const aproticBonus = conditions.solvent === 'polar_aprotic' ? -12 : +8;
    const proticIonBonus = conditions.solvent === 'polar_protic' ? -16 : +12;

    if (halideDeg < 3 && (isStrongBase || isGoodNuc || isProtic || !lower)) {
      let adjVal = aproticBonus + (halideDeg === 2 ? 4 : 0) + (isBulky ? 26 : 0) + (isGoodNuc ? -10 : 0);
      pushCand('sn2', adjVal, `${halideDeg}° 卤代烃背面取代；${conditions.solvent === 'polar_aprotic' ? '非质子溶剂加速' : '质子溶剂减缓'}`);
    }
    if (isStrongBase || !lower) {
      let adjVal = (halideDeg === 1 ? 10 : halideDeg === 3 ? -8 : 0) + (isBulky ? -10 : 0) + (conditions.solvent === 'polar_aprotic' ? -6 : 0);
      pushCand('e2', adjVal, `T = ${T} K 升温熵项有利消除${isBulky ? ' + 大位阻碱压低位阻' : ''}`);
    }
    if (halideDeg >= 2 && (isProtic || !isStrongBase)) {
      const degShift = halideDeg === 3 ? -12 : +12;
      pushCand('sn1', degShift + proticIonBonus, `${halideDeg}° 碳正离子溶剂解取代`);
      pushCand('e1', degShift + proticIonBonus, `碳正离子竞争消除`);
    }
  }

  if (hasAldehydeOrKetone) {
    if (/nabh4|lialh4|lah|硼氢化|氢化铝|还原/i.test(lower) || !lower) {
      pushCand('carbonyl_red_nabh4', 0, '羰基 C=O 亲核氢负离子还原为醇');
    }
    if (/mgbr|mgcl|grignard|格氏|rli|buli/i.test(lower)) {
      pushCand('grignard_add', 0, '格氏试剂亲核加成构筑 C–C 键');
    }
    if (/wittig|pph3|叶立德|ylide/i.test(lower)) {
      pushCand('wittig', 0, 'Wittig 磷叶立德构筑定位烯烃');
    }
  }

  if (hasConjugatedDiene) {
    if (conditions.energyMode === 'photochemical') {
      pushCand('photo_2_2', 0, '光照 hν 触发对称性允许的 [2+2] 环加成');
    } else if (/c=c|乙烯|马来|丙烯|dienophile|亲二烯/i.test(lower) || !lower) {
      pushCand('diels_alder', 0, '热力学 Δ 允许的 [4πs+2πs] 协同环加成');
    }
  } else if (hasNonArAlkene) {
    if (conditions.energyMode === 'photochemical') pushCand('photo_2_2', 0, '紫外光照激发 [2+2] 环加成');
    if (/\bhbr\b|\bhcl\b|\bhi\b|溴化氢|氯化氢/i.test(lower) || !lower) pushCand('alkene_hydrohal', 0, '烯烃马氏亲电加成');
    if (/\bbr2\b|\bcl2\b|溴|液溴/i.test(lower)) pushCand('alkene_bromination', 0, '环状溴鎓离子反式加成');
    if (/\bh2\b|pd\/c|pd-c|加氢/i.test(lower)) pushCand('alkene_hydrogenation', 0, '贵金属催化顺式加氢');
    if (/mcpba|过氧酸|环氧化/i.test(lower)) pushCand('alkene_epoxidation', 0, '蝴蝶式协同环氧化');
    if (/bh3|b2h6|硼氢化/i.test(lower)) pushCand('alkene_hydroboration', 0, '反马氏顺式硼氢化-氧化');
  }

  if (hasAlcohol) {
    if (/\bpcc\b|dmp|dess-martin|swern|温和氧化/i.test(lower)) pushCand('alcohol_oxidation_pcc', 0, '无水温和氧化为醛/酮');
    if (/jones|cro3|kmno4|k2cr2o7|高锰酸钾|重铬酸钾|强氧化/i.test(lower)) pushCand('alcohol_oxidation_jones', 0, '水相强氧化为羧酸/酮');
  }

  if (hasCarboxylicAcid) {
    if (/socl2|pcl3|pcl5|\(cocl\)2|氯化亚砜|草酰氯/i.test(lower)) pushCand('acyl_chloride_prep', 0, '羧酸转化为高活性酰氯');
    if (/meoh|etoh|甲醇|乙醇|酯化/i.test(lower) || !lower) pushCand('fischer_esterification', 0, '酸催化 Fischer 酯化');
  }

  if (hasAcylChloride && (/nh3|胺|etoh|meoh|醇|h2o|水|naoh/i.test(lower) || !lower)) {
    pushCand('acyl_sub_amide', 0, '酰氯经四面体中间体加成-消除');
  }

  if (hasAromatic) {
    if (/hno3|硝酸|硝化/i.test(lower)) pushCand('sear_nitration', 0, '混酸硝酰阳离子 SₑAr 硝化');
    if (/febr3|fecl3|br2|cl2|卤代/i.test(lower)) pushCand('sear_halogenation', 0, '路易斯酸催化芳环卤代');
    if (/accl|ch3cocl|rcocl|alcl3|酰基化/i.test(lower)) pushCand('friedel_crafts_acylation', 0, '酰基阳离子 Friedel–Crafts 酰基化');
    if (/suzuki|b\(oh\)2|硼酸|pd\(/i.test(lower)) pushCand('suzuki_coupling', 0, 'Pd(0) 催化 Suzuki–Miyaura 交叉偶联');
  }

  // 扩展知识库（data/kb/ 132+ 人名反应与用户自定义词条）试剂正则命中补充
  if (lower) {
    const existingIds = new Set(rawCands.map((c) => c.entry.id));
    for (const entry of allEntries) {
      if (existingIds.has(entry.id)) continue;
      if (entry.reagentRegex.test(lower)) {
        // 若核心引擎已有匹配，仅追加扩展/自定义高相关条目（上限 6 条避免刷屏）
        if (rawCands.length >= 6) break;
        pushCand(entry.id, rawCands.length > 0 ? 4 : 0, `基于试剂特征匹配 ${entry.sourceRef}`);
        existingIds.add(entry.id);
      }
    }
  }

  // Eyring 相对速率 Boltzmann 归一化计算分支比
  const RT = 0.008314 * T;
  const minG = rawCands.length > 0 ? Math.min(...rawCands.map((c) => c.barrier)) : 0;
  const weights = rawCands.map((c) => Math.exp(-(c.barrier - minG) / RT));
  const sumW = weights.reduce((a, b) => a + b, 0) || 1;

  const matches: MatchedReactionPath[] = rawCands
    .map((c, idx) => {
      const prodGraph = applyReactionTransformOnGraph(substrate, c.entry.id, rawReagents);
      const prodSummary = prodGraph ? analyzeGraphLocal(prodGraph, false).summary : null;
      return {
        entry: c.entry,
        effectiveBarrierKj: Number(c.barrier.toFixed(1)),
        branchingPercent: Number(((weights[idx] / sumW) * 100).toFixed(1)),
        reason: c.reason,
        productGraph: prodGraph,
        productFormula: prodSummary?.formula ?? null,
      };
    })
    .sort((a, b) => b.branchingPercent - a.branchingPercent);

  return {
    substrateFeatures,
    reagentConflicts,
    matches,
  };
}
