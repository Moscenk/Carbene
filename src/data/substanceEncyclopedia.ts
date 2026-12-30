/**
 * Carbene 离线化学物质百科数据库（KingDraw 风格物性/CAS/GHS/安全/用途百科 + AI 可调用知识源）
 * - 内置 56 种高频实验室溶剂、酸碱试剂、氧化还原剂、金属催化剂、经典药物与基础原料
 * - 支持按中英文名称、别名、CAS 号、分子式、分类毫秒级检索
 * - 支持导入外部 JSON 词条包扩展
 */

import {
  getKbSqliteStats,
  searchKbSqlite,
  type KbSqliteStats,
  type KbTierSearchMode,
  type SqliteSubstanceRow,
} from '../kernel/kernelBridge';
import { isStrictElementalSubstance } from '../kernel/substanceTaxonomy';
import type { MediumState } from '../kernel/types';
import { searchSpeciesRegistry } from './speciesRegistry';
import { PERIODIC_ELEMENTAL_SUBSTANCES, WATER_SOLVENT_ENTRY } from './periodicElementSubstances';

export type SubstanceCategory =
  | '溶剂'
  | '常见酸碱'
  | '单质'
  | '盐与氧化物'
  | '氧化与还原剂'
  | '催化与金属试剂'
  | '气体'
  | '有机原料'
  | '药物与天然产物';

export interface SubstanceEntry {
  id: string;
  nameZh: string;
  nameEn: string;
  aliases: string[];
  cas: string;
  category: SubstanceCategory;
  formula: string;
  mw: number;
  smiles: string;
  mpC: string;
  bpC: string;
  density: string;
  pka?: string;
  solubility: string;
  structureKind?: string;
  formulaUnit?: string;
  phaseAtSTP?: string;
  allotrope?: string;
  ghsHazards: string[];
  safetyTips: string;
  typicalUses: string;
  /** 可选介质与活度状态（浓/稀酸、无水纯品、水溶液等） */
  mediumState?: MediumState;
}

export const SUBSTANCE_CATEGORIES: SubstanceCategory[] = [
  '溶剂',
  '常见酸碱',
  '单质',
  '盐与氧化物',
  '氧化与还原剂',
  '催化与金属试剂',
  '气体',
  '有机原料',
  '药物与天然产物',
];

export const BUILTIN_SUBSTANCES: SubstanceEntry[] = [
  // ===== 1. 常用溶剂 (15) =====
  WATER_SOLVENT_ENTRY,
  {
    id: 'dmso',
    nameZh: '二甲基亚砜',
    nameEn: 'Dimethyl sulfoxide (DMSO)',
    aliases: ['DMSO', '二甲亚砜'],
    cas: '67-68-5',
    category: '溶剂',
    formula: 'C₂H₆OS',
    mw: 78.13,
    smiles: 'CS(=O)C',
    mpC: '18.5 °C',
    bpC: '189 °C',
    density: '1.100 g/mL',
    pka: '35 (DMSO)',
    solubility: '与水及多数有机溶剂混溶',
    ghsHazards: ['刺激性'],
    safetyTips: '极强皮肤渗透性，会携带溶解其中的有毒溶质经皮吸收，操作须戴丁腈手套。',
    typicalUses: '极性非质子溶剂（极强加速 SN2）；Swern 氧化试剂；NMR 氘代溶剂 DMSO-d6。',
  },
  {
    id: 'dmf',
    nameZh: 'N,N-二甲基甲酰胺',
    nameEn: 'N,N-Dimethylformamide (DMF)',
    aliases: ['DMF', '二甲基甲酰胺'],
    cas: '68-12-2',
    category: '溶剂',
    formula: 'C₃H₇NO',
    mw: 73.09,
    smiles: 'CN(C)C=O',
    mpC: '-61 °C',
    bpC: '153 °C',
    density: '0.944 g/mL',
    solubility: '与水、醇、醚混溶',
    ghsHazards: ['易燃', '生殖毒性', '急性毒性'],
    safetyTips: '具肝毒性与生殖毒性，严禁与 NaH / 强碱高温长时间共热（存在热失控分解风险）。',
    typicalUses: '极性非质子溶剂；Vilsmeier–Haack 甲酰化试剂；多肽缩合与交叉偶联常用介质。',
  },
  {
    id: 'thf',
    nameZh: '四氢呋喃',
    nameEn: 'Tetrahydrofuran (THF)',
    aliases: ['THF', '氧杂环戊烷'],
    cas: '109-99-9',
    category: '溶剂',
    formula: 'C₄H₈O',
    mw: 72.11,
    smiles: 'C1CCOC1',
    mpC: '-108.4 °C',
    bpC: '66 °C',
    density: '0.889 g/mL',
    solubility: '与水及绝大多数有机溶剂混溶',
    ghsHazards: ['高度易燃', '致癌疑虑', '过氧化物风险'],
    safetyTips: '长期敞口光照易生成爆炸性过氧化物，蒸馏前须检测过氧化物并通常含 BHT 稳定剂。',
    typicalUses: '格氏试剂、有机锂、LiAlH4、硼氢化反应首选无水醚类溶剂。',
  },
  {
    id: 'dcm',
    nameZh: '二氯甲烷',
    nameEn: 'Dichloromethane (DCM)',
    aliases: ['DCM', 'CH2Cl2', '亚甲基氯'],
    cas: '75-09-2',
    category: '溶剂',
    formula: 'CH₂Cl₂',
    mw: 84.93,
    smiles: 'ClCCl',
    mpC: '-96.7 °C',
    bpC: '39.6 °C',
    density: '1.326 g/mL',
    solubility: '微溶于水 (13 g/L)，与多数有机溶剂混溶',
    ghsHazards: ['健康危害', '刺激性'],
    safetyTips: '低沸点易挥发且密度大于水（萃取在下层）；代谢产生 CO，必须在通风橱操作。',
    typicalUses: '萃取、柱层析洗脱剂；mCPBA 环氧化、Swern/DMP 氧化、Boc 脱保护常用溶剂。',
  },
  {
    id: 'allicin',
    nameZh: '大蒜素',
    nameEn: 'Allicin',
    aliases: ['二烯丙基硫代亚磺酸酯', '烯丙基硫代亚磺酸酯', '蒜素', '2-丙烯-1-亚磺酸硫代-2-丙烯基酯', 'Diallyl thiosulfinate', 'S-Allyl prop-2-ene-1-sulfinothioate'],
    cas: '539-86-6',
    category: '药物与天然产物',
    formula: 'C₆H₁₀OS₂',
    mw: 162.27,
    smiles: 'C=CCSS(=O)CC=C',
    mpC: '< 25 °C (油状液体)',
    bpC: '分解',
    density: '1.112 g/mL',
    solubility: '微溶于水，易溶于乙醇、乙醚、DMF、DMSO 等有机溶剂',
    ghsHazards: ['刺激性'],
    safetyTips: '热不稳定，常温放置或遇强碱易发生裂解、歧化为二烯丙基二硫醚 (DADS) 与乙烯基二噻英类；具强烈刺激性蒜臭。',
    typicalUses: '天然有机硫活性成分（硫代亚磺酸酯典型代表），用于研究硫醇亲核取代、二硫键交换及抗菌抗氧化机理。',
  },
  {
    id: 'chloroform',
    nameZh: '氯仿',
    nameEn: 'Chloroform',
    aliases: ['三氯甲烷', 'CHCl3'],
    cas: '67-66-3',
    category: '溶剂',
    formula: 'CHCl₃',
    mw: 119.38,
    smiles: 'ClC(Cl)Cl',
    mpC: '-63.5 °C',
    bpC: '61.2 °C',
    density: '1.489 g/mL',
    solubility: '微溶于水，与有机溶剂混溶',
    ghsHazards: ['急性毒性', '致癌疑虑'],
    safetyTips: '见光和空气易氧化生成剧毒光气 (COCl2)，需棕色瓶保存；严禁与丙酮+强碱混合（剧烈放热）。',
    typicalUses: 'NMR 常用氘代溶剂 CDCl3；Reimer–Tiemann 反应与二氯卡宾前体。',
  },
  {
    id: 'meoh',
    nameZh: '甲醇',
    nameEn: 'Methanol',
    aliases: ['MeOH', '木精', 'CH3OH'],
    cas: '67-56-1',
    category: '溶剂',
    formula: 'CH₄O',
    mw: 32.04,
    smiles: 'CO',
    mpC: '-97.6 °C',
    bpC: '64.7 °C',
    density: '0.792 g/mL',
    pka: '15.5 (H2O)',
    solubility: '与水、乙醇、乙醚混溶',
    ghsHazards: ['高度易燃', '急性毒性', '器官毒性'],
    safetyTips: '经口或大量吸入可致失明及代谢性酸中毒；燃烧火焰近乎无色不易察觉。',
    typicalUses: '极性质子溶剂、HPLC 流动相、NaBH4 还原介质、Fischer 甲酯化原料。',
  },
  {
    id: 'etoh',
    nameZh: '乙醇',
    nameEn: 'Ethanol',
    aliases: ['EtOH', '酒精', 'CH3CH2OH'],
    cas: '64-17-5',
    category: '溶剂',
    formula: 'C₂H₆O',
    mw: 46.07,
    smiles: 'CCO',
    mpC: '-114.1 °C',
    bpC: '78.4 °C',
    density: '0.789 g/mL',
    pka: '15.9 (H2O)',
    solubility: '与水任意比例混溶',
    ghsHazards: ['高度易燃', '眼刺激'],
    safetyTips: '远离明火与强氧化剂（如 CrO3、KMnO4 固体直接接触可能着火）。',
    typicalUses: '重结晶溶剂、极性质子反应介质、亲核取代/消除溶剂。',
  },
  {
    id: 'mecn',
    nameZh: '乙腈',
    nameEn: 'Acetonitrile',
    aliases: ['MeCN', 'ACN', 'CH3CN'],
    cas: '75-05-8',
    category: '溶剂',
    formula: 'C₂H₃N',
    mw: 41.05,
    smiles: 'CC#N',
    mpC: '-45 °C',
    bpC: '81.6 °C',
    density: '0.786 g/mL',
    pka: '25 (H2O)',
    solubility: '与水及多数极性有机溶剂混溶',
    ghsHazards: ['高度易燃', '急性毒性', '眼刺激'],
    safetyTips: '体内代谢可缓慢释放氰化物，需在通风橱使用并避免皮肤接触。',
    typicalUses: '反相 HPLC 首选有机相；极性非质子溶剂（SN2、电化学、光催化）。',
  },
  {
    id: 'etoac',
    nameZh: '乙酸乙酯',
    nameEn: 'Ethyl acetate',
    aliases: ['EtOAc', 'EA', '醋酸乙酯'],
    cas: '141-78-6',
    category: '溶剂',
    formula: 'C₄H₈O₂',
    mw: 88.11,
    smiles: 'CCOC(=O)C',
    mpC: '-83.6 °C',
    bpC: '77.1 °C',
    density: '0.902 g/mL',
    solubility: '微溶于水 (83 g/L)，与有机溶剂混溶',
    ghsHazards: ['高度易燃', '眼刺激'],
    safetyTips: '低毒绿色推荐溶剂，但蒸气易燃且具麻醉性，注意通风。',
    typicalUses: '柱层析（与石油醚/正己烷联用）及液液萃取最常用低毒溶剂。',
  },
  {
    id: 'acetone',
    nameZh: '丙酮',
    nameEn: 'Acetone',
    aliases: ['二甲基酮', 'CH3COCH3'],
    cas: '67-64-1',
    category: '溶剂',
    formula: 'C₃H₆O',
    mw: 58.08,
    smiles: 'CC(=O)C',
    mpC: '-94.7 °C',
    bpC: '56.1 °C',
    density: '0.784 g/mL',
    pka: '19.2 (H2O)',
    solubility: '与水、醇、醚混溶',
    ghsHazards: ['高度易燃', '眼刺激'],
    safetyTips: '严禁与双氧水+酸混合（会生成极高感爆炸物 TATP）；远离明火。',
    typicalUses: 'Finkelstein 卤素交换溶剂、Jones 氧化介质、玻璃仪器清洗。',
  },
  {
    id: 'toluene',
    nameZh: '甲苯',
    nameEn: 'Toluene',
    aliases: ['PhMe', '甲基苯'],
    cas: '108-88-3',
    category: '溶剂',
    formula: 'C₇H₈',
    mw: 92.14,
    smiles: 'Cc1ccccc1',
    mpC: '-95 °C',
    bpC: '110.6 °C',
    density: '0.867 g/mL',
    solubility: '不溶于水，与苯、醚、氯仿混溶',
    ghsHazards: ['高度易燃', '生殖毒性', '吸入危害'],
    safetyTips: '替代苯的常用芳烃溶剂，但仍具中枢神经与生殖毒性，须通风橱操作。',
    typicalUses: 'Dean–Stark 共沸分水回流、高温 Pd 偶联、重结晶与非极性反应介质。',
  },
  {
    id: 'diethyl_ether',
    nameZh: '乙醚',
    nameEn: 'Diethyl ether',
    aliases: ['Et2O', '二乙醚'],
    cas: '60-29-7',
    category: '溶剂',
    formula: 'C₄H₁₀O',
    mw: 74.12,
    smiles: 'CCOCC',
    mpC: '-116.3 °C',
    bpC: '34.6 °C',
    density: '0.713 g/mL',
    solubility: '微溶于水 (60 g/L)，与有机溶剂混溶',
    ghsHazards: ['极度易燃', '过氧化物风险', '麻醉性'],
    safetyTips: '闪点 -45 °C 且蒸气重于空气易沿台面蔓延引燃；久置易生成爆炸性过氧化物。',
    typicalUses: '格氏反应经典溶剂、低沸点快速萃取与重结晶。',
  },
  {
    id: 'dioxane',
    nameZh: '1,4-二氧六环',
    nameEn: '1,4-Dioxane',
    aliases: ['二噁烷', 'Dioxane'],
    cas: '123-91-1',
    category: '溶剂',
    formula: 'C₄H₈O₂',
    mw: 88.11,
    smiles: 'C1COCCO1',
    mpC: '11.8 °C',
    bpC: '101.1 °C',
    density: '1.033 g/mL',
    solubility: '与水及多数有机溶剂混溶',
    ghsHazards: ['高度易燃', '致癌疑虑', '过氧化物风险'],
    safetyTips: '长期存放易产生过氧化物，需避光防氧；具潜在致癌性。',
    typicalUses: '高温水相/有机相混合反应（Suzuki/Buchwald 偶联）、HCl/dioxane 脱 Boc。',
  },
  {
    id: 'hexane',
    nameZh: '正己烷',
    nameEn: 'n-Hexane',
    aliases: ['己烷', 'Hexane'],
    cas: '110-54-3',
    category: '溶剂',
    formula: 'C₆H₁₄',
    mw: 86.18,
    smiles: 'CCCCCC',
    mpC: '-95 °C',
    bpC: '68.7 °C',
    density: '0.655 g/mL',
    solubility: '不溶于水，与非极性有机溶剂混溶',
    ghsHazards: ['高度易燃', '神经毒性', '环境危害'],
    safetyTips: '长期吸入具周围神经毒性（代谢物 2,5-己二酮），柱层析可用正庚烷或石油醚替代。',
    typicalUses: '硅胶柱层析弱极性洗脱剂、非极性重结晶与萃取。',
  },

  // ===== 2. 有机酸碱与缩合剂 (12) =====
  {
    id: 'triethylamine',
    nameZh: '三乙胺',
    nameEn: 'Triethylamine (TEA)',
    aliases: ['TEA', 'Et3N', 'NEt3'],
    cas: '121-44-8',
    category: '有机原料',
    formula: 'C₆H₁₅N',
    mw: 101.19,
    smiles: 'CCN(CC)CC',
    mpC: '-114.7 °C',
    bpC: '89.3 °C',
    density: '0.726 g/mL',
    pka: '10.75 (共轭酸, H2O)',
    solubility: '微溶于水，易溶于有机溶剂',
    ghsHazards: ['高度易燃', '腐蚀性', '急性毒性'],
    safetyTips: '强烈刺激性鱼腥味，对眼和呼吸道有强腐蚀性，需通风橱量取。',
    typicalUses: '酰化/磺酰化反应缚酸剂、Sonogashira/Heck 偶联碱、Swern 氧化碱。',
  },
  {
    id: 'dipea',
    nameZh: 'N,N-二异丙基乙胺',
    nameEn: 'N,N-Diisopropylethylamine (DIPEA)',
    aliases: ['DIPEA', 'DIEA', 'Hunig base'],
    cas: '7087-68-5',
    category: '有机原料',
    formula: 'C₈H₁₉N',
    mw: 129.24,
    smiles: 'CCN(C(C)C)C(C)C',
    mpC: '-46 °C',
    bpC: '127 °C',
    density: '0.742 g/mL',
    pka: '10.98 (共轭酸, H2O)',
    solubility: '微溶于水，溶于有机溶剂',
    ghsHazards: ['高度易燃', '腐蚀性'],
    safetyTips: '大位阻非亲核碱，挥发性低于 Et3N，仍具腐蚀性与易燃性。',
    typicalUses: '多肽缩合（HATU/HBTU）首选缚酸剂、避免季铵化副反应的烷基化碱。',
  },
  {
    id: 'pyridine',
    nameZh: '吡啶',
    nameEn: 'Pyridine',
    aliases: ['Py', '氮苯'],
    cas: '110-86-1',
    category: '有机原料',
    formula: 'C₅H₅N',
    mw: 79.10,
    smiles: 'c1ccncc1',
    mpC: '-41.6 °C',
    bpC: '115.2 °C',
    density: '0.982 g/mL',
    pka: '5.23 (共轭酸, H2O)',
    solubility: '与水及多数有机溶剂混溶',
    ghsHazards: ['高度易燃', '急性毒性'],
    safetyTips: '特殊恶臭，具肝肾与生殖毒性，必须在通风橱中使用。',
    typicalUses: '酰氯/酸酐酰化反应兼作溶剂与亲核催化剂、TsCl/MsCl 磺酰化缚酸剂。',
  },
  {
    id: 'dmap',
    nameZh: '4-二甲氨基吡啶',
    nameEn: '4-Dimethylaminopyridine (DMAP)',
    aliases: ['DMAP'],
    cas: '1122-58-3',
    category: '有机原料',
    formula: 'C₇H₁₀N₂',
    mw: 122.17,
    smiles: 'CN(C)c1ccncc1',
    mpC: '108–110 °C',
    bpC: '162 °C (50 mmHg)',
    density: '固体',
    pka: '9.6 (共轭酸, H2O)',
    solubility: '溶于 DCM、THF、EtOAc、醇',
    ghsHazards: ['剧毒', '经皮吸收危险'],
    safetyTips: '急性毒性高且可经皮肤吸收，称量时须戴手套并在通风橱操作。',
    typicalUses: 'Steglich 酯化与大位阻醇酰化超强亲核催化剂（催化量 5–10 mol%）。',
  },
  {
    id: 'dbu',
    nameZh: '1,8-二氮杂二环[5.4.0]十一碳-7-烯',
    nameEn: '1,8-Diazabicyclo[5.4.0]undec-7-ene (DBU)',
    aliases: ['DBU'],
    cas: '6674-22-2',
    category: '有机原料',
    formula: 'C₉H₁₆N₂',
    mw: 152.24,
    smiles: 'C1CCC2=NCCCN2CC1',
    mpC: '-70 °C',
    bpC: '80–83 °C (0.6 mmHg)',
    density: '1.018 g/mL',
    pka: '13.5 (共轭酸, H2O)',
    solubility: '溶于水及常见有机溶剂',
    ghsHazards: ['腐蚀性', '急性毒性'],
    safetyTips: '强碱性脒类液体，极易吸潮吸收 CO2，对皮肤眼睛强腐蚀。',
    typicalUses: 'E2 脱卤化氢强非亲核碱、酯化/Baylis–Hillman/Horner–Wadsworth–Emmons 反应碱。',
  },
  {
    id: 'tbuok',
    nameZh: '叔丁醇钾',
    nameEn: 'Potassium tert-butoxide',
    aliases: ['t-BuOK', 'KOtBu'],
    cas: '865-47-4',
    category: '有机原料',
    formula: 'C₄H₉KO',
    mw: 112.21,
    smiles: 'CC(C)(C)[O-].[K+]',
    mpC: '256 °C (分解)',
    bpC: '升华',
    density: '固体',
    pka: '17 (H2O) / 32 (DMSO)',
    solubility: '溶于 THF、t-BuOH、DMSO',
    ghsHazards: ['易燃固体', '强腐蚀性', '遇水放热'],
    safetyTips: '极易吸湿水解失效，遇水剧烈放热，须干燥氮气保护保存。',
    typicalUses: '大位阻强碱：专一促进 Hofmann E2 消除、Wittig 叶立德制备、阴离子聚合。',
  },
  {
    id: 'lda',
    nameZh: '二异丙基氨基锂',
    nameEn: 'Lithium diisopropylamide (LDA)',
    aliases: ['LDA'],
    cas: '4111-54-0',
    category: '有机原料',
    formula: 'C₆H₁₄LiN',
    mw: 107.12,
    smiles: 'CC(C)[N-]C(C)C.[Li+]',
    mpC: '通常以 2M THF 溶液使用',
    bpC: '分解',
    density: '溶液 ~0.82 g/mL',
    pka: '36 (THF)',
    solubility: 'THF / 己烷溶液',
    ghsHazards: ['自燃风险', '遇水剧烈反应', '强腐蚀'],
    safetyTips: '对水氧极敏感，通常在 -78 °C 无水 THF 中由 n-BuLi + i-Pr2NH 现制现用。',
    typicalUses: '酮/酯动力学烯醇负离子定量去质子化、定向羟醛缩合与 α-烷基化。',
  },
  {
    id: 'tfa',
    nameZh: '三氟乙酸',
    nameEn: 'Trifluoroacetic acid (TFA)',
    aliases: ['TFA', 'CF3COOH'],
    cas: '76-05-1',
    category: '有机原料',
    formula: 'C₂HF₃O₂',
    mw: 114.02,
    smiles: 'O=C(O)C(F)(F)F',
    mpC: '-15.4 °C',
    bpC: '72.4 °C',
    density: '1.489 g/mL',
    pka: '0.23 (H2O)',
    solubility: '与水及有机溶剂混溶',
    ghsHazards: ['强腐蚀性', '吸入有害'],
    safetyTips: '强挥发性有机强酸，蒸气严重灼伤皮肤与呼吸道，须在通风橱使用。',
    typicalUses: '脱除 Boc / t-Bu 保护基（TFA/DCM）、反相 HPLC 酸性调节剂 (0.1%)。',
  },
  {
    id: 'acetic_acid',
    nameZh: '乙酸',
    nameEn: 'Acetic acid',
    aliases: ['AcOH', 'HOAc', '醋酸', '冰乙酸'],
    cas: '64-19-7',
    category: '有机原料',
    formula: 'C₂H₄O₂',
    mw: 60.05,
    smiles: 'CC(=O)O',
    mpC: '16.6 °C',
    bpC: '118.1 °C',
    density: '1.049 g/mL',
    pka: '4.76 (H2O)',
    solubility: '与水、醇、醚混溶',
    ghsHazards: ['易燃', '腐蚀性'],
    safetyTips: '高浓度冰醋酸具强腐蚀性，低温易凝固（16.6 °C）。',
    typicalUses: '酸性溶剂与催化剂、Fischer 酯化、还原胺化 pH 调节。',
  },
  {
    id: 'dcc',
    nameZh: 'N,N\'-二环己基碳二亚胺',
    nameEn: 'N,N\'-Dicyclohexylcarbodiimide (DCC)',
    aliases: ['DCC'],
    cas: '538-75-0',
    category: '有机原料',
    formula: 'C₁₃H₂₂N₂',
    mw: 206.33,
    smiles: 'C1CCC(CC1)N=C=NC2CCCCC2',
    mpC: '34–35 °C',
    bpC: '122–124 °C (6 mmHg)',
    density: '低熔点蜡状固体',
    solubility: '溶于 DCM、THF、DMF',
    ghsHazards: ['强致敏性', '急性毒性'],
    safetyTips: '极强皮肤致敏剂，严禁直接接触；副产物 DCU 难溶过滤去除（水溶性替代品可选 EDC·HCl）。',
    typicalUses: '羧酸与胺/醇常温脱水缩合（酰胺键构筑、Steglich 酯化）。',
  },
  {
    id: 'boc2o',
    nameZh: '二碳酸二叔丁酯',
    nameEn: 'Di-tert-butyl dicarbonate (Boc2O)',
    aliases: ['Boc2O', 'Boc酸酐'],
    cas: '24424-99-5',
    category: '有机原料',
    formula: 'C₁₀H₁₈O₅',
    mw: 218.25,
    smiles: 'CC(C)(C)OC(=O)OC(=O)OC(C)(C)C',
    mpC: '22–24 °C',
    bpC: '56–57 °C (0.5 mmHg)',
    density: '0.950 g/mL',
    solubility: '溶于 THF、DCM、MeOH',
    ghsHazards: ['吸入剧毒', '易燃'],
    safetyTips: '室温常为半熔状态，对呼吸道有较高毒性，须在通风橱中操作。',
    typicalUses: '氨基 Boc 保护基引入首选试剂（反应仅放出 CO2 与 t-BuOH）。',
  },
  {
    id: 'socl2',
    nameZh: '氯化亚砜',
    nameEn: 'Thionyl chloride',
    aliases: ['SOCl2', '亚硫酰氯'],
    cas: '7719-09-7',
    category: '盐与氧化物',
    formula: 'SOCl₂',
    mw: 118.97,
    smiles: 'O=S(Cl)Cl',
    mpC: '-104.5 °C',
    bpC: '74.6 °C',
    density: '1.638 g/mL',
    solubility: '与苯、氯仿、DCM 混溶；遇水剧烈分解',
    ghsHazards: ['强腐蚀性', '遇水放毒气'],
    safetyTips: '遇水剧烈反应释放腐蚀性 HCl 与 SO2 气体，必须严格无水并在通风橱内尾气吸收。',
    typicalUses: '羧酸转酰氯、醇转氯代烃（副产物均为气体易于除去）。',
  },

  // ===== 3. 氧化剂与还原剂 (10) =====
  {
    id: 'nabh4',
    nameZh: '硼氢化钠',
    nameEn: 'Sodium borohydride',
    aliases: ['NaBH4'],
    cas: '16940-66-2',
    category: '氧化与还原剂',
    formula: 'NaBH₄',
    mw: 37.83,
    smiles: '[BH4-].[Na+]',
    mpC: '400 °C (分解)',
    bpC: '分解',
    density: '1.074 g/mL',
    solubility: '溶于水、MeOH、EtOH、二甘醇二甲醚',
    ghsHazards: ['遇水/酸放氢气', '急性毒性', '腐蚀性'],
    safetyTips: '遇酸剧烈释放易燃 H2，严禁与强酸同锅混合；称量防潮。',
    typicalUses: '温和选择性还原醛、酮、酰氯、亚胺（通常不还原酯、酰胺、羧酸）。',
  },
  {
    id: 'lialh4',
    nameZh: '氢化铝锂',
    nameEn: 'Lithium aluminium hydride (LAH)',
    aliases: ['LiAlH4', 'LAH'],
    cas: '16853-85-3',
    category: '氧化与还原剂',
    formula: 'LiAlH₄',
    mw: 37.95,
    smiles: '[AlH4-].[Li+]',
    mpC: '150 °C (分解)',
    bpC: '分解',
    density: '0.917 g/mL',
    solubility: '溶于无水 THF、Et2O',
    ghsHazards: ['遇水自燃/爆炸', '强腐蚀性'],
    safetyTips: '严禁接触水、醇、酸或氯代溶剂！后处理须冰浴下按 Fieser 流程缓慢滴加水/NaOH 淬灭。',
    typicalUses: '强力通用还原剂：还原酯、羧酸、酰胺、腈、环氧化物、醛酮。',
  },
  {
    id: 'dibal',
    nameZh: '二异丁基氢化铝',
    nameEn: 'Diisobutylaluminium hydride (DIBAL-H)',
    aliases: ['DIBAL-H', 'DIBAL'],
    cas: '1191-15-7',
    category: '氧化与还原剂',
    formula: 'C₈H₁₉Al',
    mw: 142.22,
    smiles: 'CC(C)C[AlH]CC(C)C',
    mpC: '-80 °C',
    bpC: '118 °C (1 mmHg)',
    density: '0.798 g/mL',
    solubility: '甲苯/己烷/DCM 溶液',
    ghsHazards: ['自燃性液体', '遇水剧烈反应'],
    safetyTips: '高度自燃，严禁暴露空气与水分；后处理常用酒石酸钾钠（罗谢尔盐）饱和溶液破乳。',
    typicalUses: '-78 °C 选择性将酯或腈部分还原为醛。',
  },
  {
    id: 'mcpba',
    nameZh: '间氯过氧苯甲酸',
    nameEn: 'meta-Chloroperoxybenzoic acid (mCPBA)',
    aliases: ['mCPBA', 'm-CPBA'],
    cas: '937-14-4',
    category: '氧化与还原剂',
    formula: 'C₇H₅ClO₃',
    mw: 172.57,
    smiles: 'O=C(OO)c1cccc(Cl)c1',
    mpC: '92–94 °C (分解)',
    bpC: '分解',
    density: '固体 (通常 70–77% 湿品)',
    solubility: '溶于 DCM、CHCl3、EtOAc',
    ghsHazards: ['有机过氧化物', '氧化性', '冲击敏感'],
    safetyTips: '纯品具爆炸风险，市售品含 ~25% 水/间氯苯甲酸作钝感剂；低温避光保存，禁金属勺用力研磨。',
    typicalUses: '烯烃顺式环氧化（Prilezhaev 反应）、酮 Baeyer–Villiger 氧化、硫醚氧化成亚砜/砜。',
  },
  {
    id: 'dmp',
    nameZh: '戴斯-马丁氧化剂',
    nameEn: 'Dess–Martin periodinane (DMP)',
    aliases: ['DMP', 'Dess-Martin'],
    cas: '87413-09-0',
    category: '氧化与还原剂',
    formula: 'C₁₃H₁₃IO₈',
    mw: 424.14,
    smiles: 'CC(=O)OI1(OC(C)=O)(OC(C)=O)OC(=O)c2ccccc12',
    mpC: '130–133 °C (分解)',
    bpC: '分解',
    density: '固体',
    solubility: '溶于 DCM、CHCl3',
    ghsHazards: ['氧化性', '受热/撞击分解'],
    safetyTips: '温和无铬氧化剂，但属高价碘化合物，严禁高温烘干或剧烈撞击，需低温干燥密封保存。',
    typicalUses: '中性温和条件下将伯醇/仲醇高选择性氧化为醛/酮（不过度氧化为羧酸）。',
  },
  {
    id: 'pcc',
    nameZh: '氯铬酸吡啶鎓',
    nameEn: 'Pyridinium chlorochromate (PCC)',
    aliases: ['PCC'],
    cas: '26299-14-9',
    category: '氧化与还原剂',
    formula: 'C₅H₆ClCrNO₃',
    mw: 215.56,
    smiles: '[O-][Cr](=O)(=O)Cl.c1cc[nH+]cc1',
    mpC: '205 °C (分解)',
    bpC: '分解',
    density: '橙色晶体',
    solubility: '溶于 DCM',
    ghsHazards: ['六价铬致癌', '强氧化剂', '环境剧毒'],
    safetyTips: '含致癌 Cr(VI)，废液须单独收集做还原无害化处理；科研中建议优先用 DMP 或 Swern 替代。',
    typicalUses: '无水 DCM 中将伯醇氧化为醛、仲醇氧化为酮。',
  },
  {
    id: 'kmno4',
    nameZh: '高锰酸钾',
    nameEn: 'Potassium permanganate',
    aliases: ['KMnO4', '灰锰氧'],
    cas: '7722-64-7',
    category: '氧化与还原剂',
    formula: 'KMnO₄',
    mw: 158.03,
    smiles: '[O-][Mn](=O)(=O)=O.[K+]',
    mpC: '240 °C (分解)',
    bpC: '分解',
    density: '2.70 g/mL',
    solubility: '溶于水 (64 g/L)',
    ghsHazards: ['强氧化剂', '腐蚀性', '水生剧毒'],
    safetyTips: '严禁与甘油、浓硫酸或易燃有机物直接混合（可瞬间自燃爆炸）。',
    typicalUses: '烯烃顺式双羟化（冷稀碱）或氧化裂解（热酸）、烷基苯侧链氧化成苯甲酸、TLC 显色剂。',
  },
  {
    id: 'nbs',
    nameZh: 'N-溴代丁二酰亚胺',
    nameEn: 'N-Bromosuccinimide (NBS)',
    aliases: ['NBS'],
    cas: '128-08-5',
    category: '氧化与还原剂',
    formula: 'C₄H₄BrNO₂',
    mw: 177.98,
    smiles: 'O=C1CCC(=O)N1Br',
    mpC: '175–178 °C',
    bpC: '分解',
    density: '2.098 g/mL',
    solubility: '溶于丙酮、MeCN、DMF，微溶于 CCl4/水',
    ghsHazards: ['氧化性', '腐蚀性'],
    safetyTips: '避光低温保存；使用前若发黄建议热水重结晶。',
    typicalUses: 'Wohl–Ziegler 烯丙位/苄位自由基溴代、富电子芳环温和溴代、烯烃溴醇化。',
  },
  {
    id: 'h2o2',
    nameZh: '过氧化氢',
    nameEn: 'Hydrogen peroxide',
    aliases: ['H2O2', '双氧水'],
    cas: '7722-84-1',
    category: '氧化与还原剂',
    formula: 'H₂O₂',
    mw: 34.01,
    smiles: 'OO',
    mpC: '-0.4 °C (纯品)',
    bpC: '150.2 °C (纯品)',
    density: '1.11 g/mL (30%)',
    solubility: '与水混溶',
    ghsHazards: ['强氧化剂', '腐蚀性'],
    safetyTips: '严禁与丙酮+酸混合（生成爆炸性 TATP）；接触过渡金属/碱剧烈分解释氧。',
    typicalUses: '硼氢化-氧化第二步、绿色环氧化/硫醚氧化、Fenton 体系。',
  },
  {
    id: 'nah',
    nameZh: '氢化钠',
    nameEn: 'Sodium hydride',
    aliases: ['NaH'],
    cas: '7646-69-7',
    category: '氧化与还原剂',
    formula: 'NaH',
    mw: 24.00,
    smiles: '[H-].[Na+]',
    mpC: '800 °C (分解)',
    bpC: '分解',
    density: '60% 矿物油分散体',
    pka: '35 (H2)',
    solubility: '不溶于多数溶剂（悬浮反应）',
    ghsHazards: ['遇水释放易燃 H2', '自燃风险'],
    safetyTips: '严禁与 DMF/DMSO 高温长时间混合（存在热失控爆炸报道）；称量防潮，冰浴缓加淬灭。',
    typicalUses: '醇/酚/酰胺/丙二酸酯定量去质子化强碱（Williamson 醚合成）。',
  },

  // ===== 4. 催化配体与金属试剂 (8) =====
  {
    id: 'pph3',
    nameZh: '三苯基膦',
    nameEn: 'Triphenylphosphine',
    aliases: ['PPh3', 'TPP'],
    cas: '603-35-0',
    category: '催化与金属试剂',
    formula: 'C₁₈H₁₅P',
    mw: 262.29,
    smiles: 'c1ccc(P(c2ccccc2)c2ccccc2)cc1',
    mpC: '80 °C',
    bpC: '377 °C',
    density: '1.10 g/mL',
    solubility: '溶于 DCM、THF、甲苯、Et2O',
    ghsHazards: ['刺激性', '致敏性'],
    safetyTips: '低毒固体，但副产物 Ph3P=O 柱层析较难除去。',
    typicalUses: 'Wittig 反应、Mitsunobu 反应、Appel 卤代、Staudinger 还原、Pd/Rh 催化配体。',
  },
  {
    id: 'binap',
    nameZh: '联萘双膦',
    nameEn: 'BINAP',
    aliases: ['BINAP', "2,2'-双(二苯膦)-1,1'-联萘", "2,2'-bis(diphenylphosphino)-1,1'-binaphthyl"],
    cas: '98327-87-8',
    category: '催化与金属试剂',
    formula: 'C₄₄H₃₂P₂',
    mw: 622.67,
    smiles: 'c1ccc(P(c2ccccc2)c2ccc3ccccc3c2-c2c(P(c3ccccc3)c3ccccc3)ccc3ccccc23)cc1',
    mpC: '240–242 °C',
    bpC: '分解',
    density: '固体',
    solubility: '溶于甲苯、THF、DCM',
    ghsHazards: ['刺激性'],
    safetyTips: '轴手性双膦配体（(R)- / (S)-BINAP），避氧保存防止膦氧化。',
    typicalUses: 'Noyori 不对称氢化（2001 诺奖）、Buchwald–Hartwig 交叉偶联经典双齿配体。',
  },
  {
    id: 'binol',
    nameZh: '1,1\'-联-2-萘酚 (BINOL)',
    nameEn: '1,1\'-Bi-2-naphthol (BINOL)',
    aliases: ['BINOL'],
    cas: '602-09-5',
    category: '催化与金属试剂',
    formula: 'C₂₀H₁₄O₂',
    mw: 286.32,
    smiles: 'Oc1ccc2ccccc2c1-c1c(O)ccc2ccccc12',
    mpC: '208–210 °C',
    bpC: '分解',
    density: '固体',
    solubility: '溶于 THF、DCM、MeOH',
    ghsHazards: ['急性毒性', '刺激性'],
    safetyTips: '典型 C2 对称阻转异构轴手性分子，高温强酸碱下注意消旋化。',
    typicalUses: '手性磷酸 (CPA) 催化剂母核、不对称催化配体与手性拆分剂。',
  },
  {
    id: 'pd_oac2',
    nameZh: '醋酸钯',
    nameEn: 'Palladium(II) acetate',
    aliases: ['Pd(OAc)2', '乙酸钯'],
    cas: '3375-31-3',
    category: '催化与金属试剂',
    formula: 'C₄H₆O₄Pd',
    mw: 224.51,
    smiles: 'CC(=O)O[Pd]OC(=O)C',
    mpC: '205 °C (分解)',
    bpC: '分解',
    density: '棕橙色晶体',
    solubility: '溶于 DCM、甲苯、MeCN、AcOH',
    ghsHazards: ['严重眼损伤', '环境危害'],
    safetyTips: '贵金属催化剂，干燥避光保存；后处理注意除残钯。',
    typicalUses: 'Suzuki、Heck、Buchwald–Hartwig、Wacker 及 C–H 活化最常用 Pd 源。',
  },
  {
    id: 'nbuli',
    nameZh: '正丁基锂',
    nameEn: 'n-Butyllithium',
    aliases: ['n-BuLi', 'BuLi'],
    cas: '109-72-8',
    category: '催化与金属试剂',
    formula: 'C₄H₉Li',
    mw: 64.06,
    smiles: 'CCC[CH2-].[Li+]',
    mpC: '-76 °C',
    bpC: '以 1.6M / 2.5M 己烷溶液使用',
    density: '0.68 g/mL (溶液)',
    pka: '~50 (烷烃)',
    solubility: '己烷/环己烷溶液',
    ghsHazards: ['极度自燃', '遇水剧烈燃烧', '强腐蚀'],
    safetyTips: '暴露空气即自燃！必须用无水无氧 Schlenk/注射器技术转移，低温使用并先滴定浓度。',
    typicalUses: '卤素-锂交换、邻位导向锂化 (DoM)、制备 LDA 及强碱去质子化。',
  },
  {
    id: 'phmgbr',
    nameZh: '苯基溴化镁',
    nameEn: 'Phenylmagnesium bromide',
    aliases: ['PhMgBr', 'Grignard'],
    cas: '100-58-3',
    category: '催化与金属试剂',
    formula: 'C₆H₅BrMg',
    mw: 181.31,
    smiles: '[Mg+2].[Br-].[c-]1ccccc1',
    mpC: 'THF / Et2O 溶液',
    bpC: '分解',
    density: '~1.0 g/mL (溶液)',
    solubility: '无水 THF / Et2O',
    ghsHazards: ['高度易燃', '遇水剧烈放热', '腐蚀性'],
    safetyTips: '对水、醇、酸、空气 CO2 极敏感，须在氮气/氩气保护下无水操作，NH4Cl 饱和液冰浴淬灭。',
    typicalUses: '醛/酮/酯/腈亲核加成构筑 C–C 键、Kumada 交叉偶联。',
  },
  {
    id: 'tempo',
    nameZh: '2,2,6,6-四甲基哌啶氧化物',
    nameEn: 'TEMPO',
    aliases: ['TEMPO'],
    cas: '2564-83-2',
    category: '催化与金属试剂',
    formula: 'C₉H₁₈NO',
    mw: 156.25,
    smiles: 'CC1(C)CCCC(C)(C)N1[O]',
    mpC: '36–38 °C',
    bpC: '193 °C',
    density: '橙红色低熔点晶体',
    solubility: '溶于常见有机溶剂及水',
    ghsHazards: ['腐蚀性', '急性毒性'],
    safetyTips: '稳定氮氧自由基，易升华，低温密封保存。',
    typicalUses: 'Anelli–Montanari 催化伯醇氧化（TEMPO/NaClO）、自由基捕获机理探针。',
  },
  {
    id: 'aibn',
    nameZh: '偶氮二异丁腈',
    nameEn: 'Azobisisobutyronitrile (AIBN)',
    aliases: ['AIBN'],
    cas: '78-67-1',
    category: '催化与金属试剂',
    formula: 'C₈H₁₂N₄',
    mw: 164.21,
    smiles: 'CC(C)(C#N)N=NC(C)(C)C#N',
    mpC: '102–104 °C (分解)',
    bpC: '分解放 N2',
    density: '白色晶体',
    solubility: '溶于甲苯、MeOH、苯、DCM',
    ghsHazards: ['自反应物质', '易燃固体', '受热放 N2 爆炸'],
    safetyTips: '受热 >60 °C 均裂放 N2 产生异丁腈自由基，须冷藏避光存放，严禁高温密闭加热。',
    typicalUses: '自由基链反应引发剂（Wohl–Ziegler 溴代、Bu3SnH 脱卤、自由基聚合）。',
  },

  // ===== 5. 药物与天然产物 (6) =====
  {
    id: 'aspirin',
    nameZh: '阿司匹林',
    nameEn: 'Aspirin (Acetylsalicylic acid)',
    aliases: ['乙酰水杨酸', 'ASA'],
    cas: '50-78-2',
    category: '药物与天然产物',
    formula: 'C₉H₈O₄',
    mw: 180.16,
    smiles: 'CC(=O)Oc1ccccc1C(=O)O',
    mpC: '135–136 °C',
    bpC: '140 °C (分解)',
    density: '1.40 g/mL',
    pka: '3.5 (H2O)',
    solubility: '微溶于水 (3 g/L)，易溶于乙醇、乙醚',
    ghsHazards: ['急性毒性(经口)', '刺激性'],
    safetyTips: '遇湿缓慢水解产生乙酸气味与水杨酸；可用 FeCl3 显色检验游离酚羟基杂质。',
    typicalUses: '经典解热镇痛抗血小板药物（COX 不可逆乙酰化抑制剂）；教学酯化经典案例。',
  },
  {
    id: 'ibuprofen',
    nameZh: '(S)-布洛芬',
    nameEn: '(S)-Ibuprofen',
    aliases: ['布洛芬', '异丁苯丙酸'],
    cas: '51146-56-6',
    category: '药物与天然产物',
    formula: 'C₁₃H₁₈O₂',
    mw: 206.28,
    smiles: 'CC(C)Cc1ccc([C@H](C)C(=O)O)cc1',
    mpC: '50–52 °C (S-异构体) / 76 °C (消旋)',
    bpC: '157 °C (4 mmHg)',
    density: '1.03 g/mL',
    pka: '4.91 (H2O)',
    solubility: '难溶于水，易溶于乙醇、丙酮、DCM',
    ghsHazards: ['急性毒性(经口)', '眼刺激'],
    safetyTips: '(S)-构型为药理活性对映体，体内 (R)-体可经异构酶单向转化为 (S)-体。',
    typicalUses: '非甾体抗炎药 (NSAID)；手性 CIP (S)-构型与绿色催化羰基化工艺经典案例。',
  },
  {
    id: 'caffeine',
    nameZh: '咖啡因',
    nameEn: 'Caffeine',
    aliases: ['1,3,7-三甲基黄嘌呤'],
    cas: '58-08-2',
    category: '药物与天然产物',
    formula: 'C₈H₁₀N₄O₂',
    mw: 194.19,
    smiles: 'CN1C=NC2=C1C(=O)N(C(=O)N2C)C',
    mpC: '235–238 °C (升华 178 °C)',
    bpC: '升华',
    density: '1.23 g/mL',
    solubility: '热水、氯仿、DCM 易溶；冷水微溶',
    ghsHazards: ['急性毒性(经口)'],
    safetyTips: '纯品中枢兴奋剂，切勿误食；茶叶提取常利用其升华性质纯化。',
    typicalUses: '腺苷受体拮抗剂、生物碱提取与升华纯化经典教学实验。',
  },
  {
    id: 'paracetamol',
    nameZh: '对乙酰氨基酚',
    nameEn: 'Paracetamol (Acetaminophen)',
    aliases: ['扑热息痛', '乙酰氨基酚'],
    cas: '103-90-2',
    category: '药物与天然产物',
    formula: 'C₈H₉NO₂',
    mw: 151.16,
    smiles: 'CC(=O)Nc1ccc(O)cc1',
    mpC: '169–170 °C',
    bpC: '分解',
    density: '1.26 g/mL',
    pka: '9.38 (酚羟基)',
    solubility: '热水、甲醇、乙醇易溶，冷水微溶',
    ghsHazards: ['刺激性', '过量肝毒性'],
    safetyTips: '过量代谢生成亲电醌亚胺 NAPQI 耗竭谷胱甘肽导致严重肝损伤。',
    typicalUses: '解热镇痛药；对氨基酚选择性 N-乙酰化（而非 O-乙酰化）经典教学案例。',
  },
  {
    id: 'salicylic_acid',
    nameZh: '水杨酸',
    nameEn: 'Salicylic acid',
    aliases: ['邻羟基苯甲酸'],
    cas: '69-72-7',
    category: '药物与天然产物',
    formula: 'C₇H₆O₃',
    mw: 138.12,
    smiles: 'O=C(O)c1ccccc1O',
    mpC: '158.6 °C',
    bpC: '211 °C (20 mmHg)',
    density: '1.44 g/mL',
    pka: '2.97 (COOH) / 13.6 (OH)',
    solubility: '微溶于冷水，易溶于乙醇、乙醚、热水',
    ghsHazards: ['严重眼损伤', '生殖毒性疑虑'],
    safetyTips: '分子内氢键使其羧酸酸性强于苯甲酸 (pKa 2.97 vs 4.20)。',
    typicalUses: '阿司匹林与水杨酸甲酯（冬青油）合成前体；Kolbe–Schmitt 反应产物。',
  },
  {
    id: 'glucose',
    nameZh: 'D-葡萄糖',
    nameEn: 'D-Glucose',
    aliases: ['右旋糖', 'Glucose'],
    cas: '50-99-7',
    category: '药物与天然产物',
    formula: 'C₆H₁₂O₆',
    mw: 180.16,
    smiles: 'OC[C@H]1OC(O)[C@H](O)[C@@H](O)[C@@H]1O',
    mpC: '146 °C (α-D)',
    bpC: '分解',
    density: '1.54 g/mL',
    solubility: '极易溶于水 (909 g/L)',
    ghsHazards: ['无显著 GHS 危害'],
    safetyTips: '水溶液中 α/β 吡喃糖经开链醛式发生变旋平衡。',
    typicalUses: '糖化学手性砌块、还原糖（Tollens/Fehling 阳性）模型分子。',
  },

  // ===== 6. 无机酸碱与基础原料 (7) =====
  {
    id: 'h2so4',
    nameZh: '浓硫酸',
    nameEn: 'Concentrated sulfuric acid',
    aliases: ['H2SO4', 'H2SO4(浓)', '硫酸'],
    cas: '7664-93-9',
    category: '常见酸碱',
    formula: 'H₂SO₄',
    mw: 98.08,
    smiles: 'OS(=O)(=O)O',
    mpC: '10.3 °C',
    bpC: '337 °C',
    density: '1.84 g/mL (98%)',
    pka: '-3 / 1.99',
    solubility: '与水任意比混溶（剧烈放热）',
    ghsHazards: ['极强腐蚀性', '强脱水性'],
    safetyTips: '稀释时必须将浓硫酸沿杯壁缓慢注入大量水中（绝不可将水倒入浓硫酸！）。',
    typicalUses: '混酸硝化、Fischer 酯化催化剂、醇脱水消除、加热氧化 Cu/C（生成 SO₂）、干燥剂。',
    mediumState: { phase: 'neat', molarity: 18.4, waterActivity: 0.01, hammettH0: -11.9, label: '98% 浓硫酸' },
  },
  {
    id: 'dilute_h2so4',
    nameZh: '稀硫酸',
    nameEn: 'Dilute sulfuric acid',
    aliases: ['H2SO4(稀)', '稀H2SO4', '稀硫酸溶液'],
    cas: '7664-93-9',
    category: '常见酸碱',
    formula: 'H₂SO₄',
    mw: 98.08,
    smiles: 'OS(=O)(=O)O',
    mpC: '—（随浓度变化）',
    bpC: '≈ 102–106 °C (10–25%)',
    density: '1.06–1.18 g/mL (10–25%)',
    pka: '-3 / 1.99',
    solubility: '水溶液体系',
    ghsHazards: ['腐蚀性', '眼损伤'],
    safetyTips: '无浓硫酸的强脱水性与强氧化性，但仍具强酸性与腐蚀性，操作需佩戴护目镜与手套。',
    typicalUses: '活泼金属置换制 H₂（Fe/Zn 等）、金属氧化物酸溶、酯酸性水解、氧化还原反应酸性介质。',
    mediumState: { phase: 'aqueous', molarity: 1.5, waterActivity: 0.94, label: '稀硫酸 (~1.5 M)' },
  },
  {
    id: 'hno3',
    nameZh: '浓硝酸',
    nameEn: 'Concentrated nitric acid',
    aliases: ['HNO3', 'HNO3(浓)', '硝酸'],
    cas: '7697-37-2',
    category: '常见酸碱',
    formula: 'HNO₃',
    mw: 63.01,
    smiles: 'O=[N+]([O-])O',
    mpC: '-42 °C',
    bpC: '83 °C (发烟) / 120.5 °C (68%)',
    density: '1.41 g/mL (68%)',
    pka: '-1.4',
    solubility: '与水混溶',
    ghsHazards: ['强氧化剂', '极强腐蚀性', '有毒烟雾'],
    safetyTips: '见光分解产生红棕色剧毒 NO₂；与有机物/乙醇剧烈氧化可能爆炸；常温使 Fe/Al 钝化。',
    typicalUses: '芳环亲电硝化（与浓 H₂SO₄ 生成 NO₂⁺）、强氧化消解（与 Cu/P₄S₃ 等反应还原为 NO₂）。',
    mediumState: { phase: 'aqueous', molarity: 15.8, waterActivity: 0.35, hammettH0: -6.3, label: '68% 浓硝酸 (~15.8 M)' },
  },
  {
    id: 'dilute_hno3',
    nameZh: '稀硝酸',
    nameEn: 'Dilute nitric acid',
    aliases: ['HNO3(稀)', '稀HNO3', '稀硝酸溶液'],
    cas: '7697-37-2',
    category: '常见酸碱',
    formula: 'HNO₃',
    mw: 63.01,
    smiles: 'O=[N+]([O-])O',
    mpC: '—（随浓度变化）',
    bpC: '≈ 102–108 °C (10–30%)',
    density: '1.05–1.18 g/mL (10–30%)',
    pka: '-1.4',
    solubility: '水溶液体系',
    ghsHazards: ['氧化性', '腐蚀性'],
    safetyTips: '仍具强氧化性与腐蚀性；与金属或还原剂反应放出无色有毒 NO 气体（遇空气迅速氧化为红棕色 NO₂）。',
    typicalUses: '氧化性酸：与 Cu、硫化物、P₄S₃ 等反应通常还原为 NO 气体（区别于浓硝酸生成 NO₂）。',
    mediumState: { phase: 'aqueous', molarity: 2.0, waterActivity: 0.92, label: '稀硝酸 (~2 M)' },
  },
  {
    id: 'conc_hcl',
    nameZh: '浓盐酸',
    nameEn: 'Concentrated hydrochloric acid',
    aliases: ['HCl(浓)', '浓HCl', '盐酸'],
    cas: '7647-01-0',
    category: '常见酸碱',
    formula: 'HCl',
    mw: 36.46,
    smiles: 'Cl',
    mpC: '-27 °C (37%)',
    bpC: '48 °C (37%, 逸出 HCl)',
    density: '1.18–1.19 g/mL (36–38%)',
    pka: '-6.3',
    solubility: '与水混溶，易挥发冒白雾',
    ghsHazards: ['极强腐蚀性', '刺激性酸雾'],
    safetyTips: '浓盐酸极易挥发刺激性 HCl 酸雾，必须在通风橱中量取；与强氧化剂（KMnO₄/NaClO）混合会释放剧毒 Cl₂。',
    typicalUses: '与 MnO₂/KMnO₄ 制 Cl₂、配制王水（与浓硝酸 3:1）、脱除金属氧化物、有机酸化与催化。',
    mediumState: { phase: 'aqueous', molarity: 12.0, waterActivity: 0.45, hammettH0: -4.4, label: '37% 浓盐酸 (~12 M)' },
  },
  {
    id: 'dilute_hcl',
    nameZh: '稀盐酸',
    nameEn: 'Dilute hydrochloric acid',
    aliases: ['HCl(稀)', '稀HCl', '稀盐酸溶液'],
    cas: '7647-01-0',
    category: '常见酸碱',
    formula: 'HCl',
    mw: 36.46,
    smiles: 'Cl',
    mpC: '—（随浓度变化）',
    bpC: '≈ 101–105 °C (10–20%)',
    density: '1.05–1.10 g/mL (10–20%)',
    pka: '-6.3',
    solubility: '水溶液体系',
    ghsHazards: ['腐蚀性', '刺激性'],
    safetyTips: '挥发性较浓盐酸低，但仍具强酸性与腐蚀性；避免接触皮肤和眼睛。',
    typicalUses: '非氧化性强酸：活泼金属置换制 H₂、碳酸盐制 CO₂、金属氧化物酸溶、酸碱滴定与中和。',
    mediumState: { phase: 'aqueous', molarity: 1.0, waterActivity: 0.96, label: '稀盐酸 (~1 M)' },
  },
  {
    id: 'naoh',
    nameZh: '氢氧化钠',
    nameEn: 'Sodium hydroxide',
    aliases: ['NaOH', '烧碱', '火碱', '苛性钠'],
    cas: '1310-73-2',
    category: '常见酸碱',
    formula: 'NaOH',
    mw: 40.00,
    smiles: '[OH-].[Na+]',
    mpC: '318 °C',
    bpC: '1388 °C',
    density: '2.13 g/mL',
    solubility: '极易溶于水（放热）、溶于乙醇',
    ghsHazards: ['极强腐蚀性', '严重眼损伤'],
    safetyTips: '对眼睛具不可逆皂化灼伤风险，操作必须佩戴护目镜；易潮解吸收空气 CO2。',
    typicalUses: '酯皂化水解、羟醛缩合碱、中和洗涤与 SN2/E2 反应。',
  },
  {
    id: 'carbonic_acid',
    nameZh: '碳酸',
    nameEn: 'Carbonic acid',
    aliases: ['H2CO3', 'CO2水溶液'],
    cas: '463-79-6',
    category: '常见酸碱',
    formula: 'H₂CO₃',
    mw: 62.03,
    smiles: 'OC(=O)O',
    mpC: '—（仅稳定存在于水溶液中）',
    bpC: '分解为 CO₂ + H₂O',
    density: '1.668 g/mL (估算)',
    pka: '6.35 / 10.33',
    solubility: '仅存在于 CO₂ 水溶液平衡体系中',
    ghsHazards: ['弱酸（低危）'],
    safetyTips: '常温常压下自发分解为 CO₂ 与 H₂O，不可分离纯品。',
    typicalUses: '缓冲体系（HCO₃⁻/H₂CO₃）、碳酸盐酸化与生理酸碱平衡模型。',
  },
  {
    id: 'alcl3',
    nameZh: '无水三氯化铝',
    nameEn: 'Aluminium chloride (anhydrous)',
    aliases: ['AlCl3', '氯化铝'],
    cas: '7446-70-0',
    category: '盐与氧化物',
    formula: 'AlCl₃',
    mw: 133.34,
    smiles: 'Cl[Al](Cl)Cl',
    mpC: '192.4 °C (加压)',
    bpC: '180 °C 升华',
    density: '2.48 g/mL',
    solubility: '溶于硝基苯、DCM、CS2；遇水剧烈水解',
    ghsHazards: ['强腐蚀性', '遇水放热冒 HCl 烟'],
    safetyTips: '极强路易斯酸，开瓶即吸收空气水分释放刺激性 HCl 烟雾，后处理须冰水缓慢淬灭。',
    typicalUses: 'Friedel–Crafts 酰基化/烷基化经典路易斯酸、甲醚脱甲基。',
  },
  {
    id: 'br2',
    nameZh: '液溴',
    nameEn: 'Bromine',
    aliases: ['Br2', '溴素'],
    cas: '7726-95-6',
    category: '单质',
    formula: 'Br₂',
    mw: 159.81,
    smiles: 'BrBr',
    mpC: '-7.2 °C',
    bpC: '58.8 °C',
    density: '3.12 g/mL',
    solubility: '微溶于水，易溶于 DCM、CCl4、AcOH',
    ghsHazards: ['吸入剧毒', '极强腐蚀性', '强氧化性'],
    safetyTips: '极强挥发性深红棕色液体，皮肤接触立即引起深层灼伤；实验台常备硫代硫酸钠溶液应急还原。',
    typicalUses: '烯烃反式二溴加成、芳环亲电溴代、酮 α-溴代与 Hofmann 重排。',
  },
  {
    id: 'benzene',
    nameZh: '苯',
    nameEn: 'Benzene',
    aliases: ['PhH', 'C6H6'],
    cas: '71-43-2',
    category: '有机原料',
    formula: 'C₆H₆',
    mw: 78.11,
    smiles: 'c1ccccc1',
    mpC: '5.5 °C',
    bpC: '80.1 °C',
    density: '0.876 g/mL',
    solubility: '不溶于水，与多数有机溶剂混溶',
    ghsHazards: ['一级致癌物', '高度易燃', '血液毒性'],
    safetyTips: '明确人类致癌物（骨髓抑制/白血病风险），常规溶剂用途务必用甲苯或二甲苯替代。',
    typicalUses: '芳香性 (4n+2) 与亲电芳环取代 (SEAr) 基准模型分子。',
  },
  {
    id: 'sub-pcl3',
    nameZh: '三氯化磷',
    nameEn: 'Phosphorus trichloride',
    aliases: ['PCl3', '氯化磷', '三氯磷', 'phosphorus(III) chloride'],
    cas: '7719-12-2',
    category: '盐与氧化物',
    formula: 'PCl₃',
    mw: 137.33,
    smiles: 'ClP(Cl)Cl',
    mpC: '-93.6 °C',
    bpC: '76.1 °C',
    density: '1.574 g/cm³',
    solubility: '遇水剧烈水解为亚磷酸和氯化氢；溶于苯、乙醚、二氯甲烷、四氯化碳',
    ghsHazards: ['急性毒性 (吸入/经口)', '皮肤腐蚀', '遇水剧烈反应', '严重眼损伤'],
    safetyTips: '烧杯中遇湿空气强烈发白烟（HCl 酸雾）；严禁接触水或醇类直接大批量混合，必须在干燥通风橱中操作并佩戴防酸面罩',
    typicalUses: '有机合成核心氯化试剂（羧酸→酰氯、醇→氯代烃）、制备亚磷酸酯/膦配体与农药中间体',
  },
  {
    id: 'sub-p-benzoquinone',
    nameZh: '对苯醌',
    nameEn: '1,4-Benzoquinone',
    aliases: ['苯醌', '1,4-苯醌', 'p-苯醌', 'benzoquinone', 'p-benzoquinone', 'quinone', 'PBQ'],
    cas: '106-51-4',
    category: '氧化与还原剂',
    formula: 'C₆H₄O₂',
    mw: 108.09,
    smiles: 'O=C1C=CC(=O)C=C1',
    mpC: '115.7 °C',
    bpC: '升华',
    density: '1.318 g/cm³',
    solubility: '微溶于冷水，易溶于乙醇、乙醚、二氯甲烷与热苯',
    ghsHazards: ['急性毒性 (经口/吸入)', '皮肤刺激', '严重眼损伤', '水生环境急性危害'],
    safetyTips: '具强烈刺激性气味且易升华，可使皮肤染棕并引起角膜灼伤；请在通风橱内避光密封操作。',
    typicalUses: '经典 Diels–Alder 亲双烯体、Pd 催化氧化偶联（Wacker/Fujiwara–Moritani）共氧化剂及脱氢试剂。',
  },
  {
    id: 'sub-o-benzoquinone',
    nameZh: '邻苯醌',
    nameEn: '1,2-Benzoquinone',
    aliases: ['1,2-苯醌', 'o-苯醌', 'o-benzoquinone', 'ortho-benzoquinone'],
    cas: '583-63-1',
    category: '氧化与还原剂',
    formula: 'C₆H₄O₂',
    mw: 108.09,
    smiles: 'O=C1C=CC=CC1=O',
    mpC: '60–70 °C (分解)',
    bpC: '—',
    density: '—',
    solubility: '溶于乙醚、二氯甲烷与丙酮，不稳定易聚合',
    ghsHazards: ['急性毒性', '皮肤/眼刺激'],
    safetyTips: '热稳定性较差，易在空气与光照下二聚分解，建议低温现制现用。',
    typicalUses: '邻苯二酚氧化产物，用于杂环缩合与杂 Diels–Alder 环加成反应。',
  },
  {
    id: 'sub-hydroquinone',
    nameZh: '对苯二酚',
    nameEn: 'Hydroquinone',
    aliases: ['氢醌', '1,4-苯二酚', '苯二酚', 'HQ', 'quinol'],
    cas: '123-31-9',
    category: '氧化与还原剂',
    formula: 'C₆H₆O₂',
    mw: 110.11,
    smiles: 'Oc1ccc(O)cc1',
    mpC: '172 °C',
    bpC: '287 °C',
    density: '1.332 g/cm³',
    solubility: '易溶于热水、乙醇、乙醚',
    ghsHazards: ['急性毒性 (经口)', '严重眼损伤', '皮肤致敏', '疑致癌/致突变'],
    safetyTips: '避免粉尘吸入与皮肤接触，避光密封保存以防空气氧化变色。',
    typicalUses: '对苯醌的共轭还原态、自由基阻聚剂、显影剂与电化学氧化还原基准体系。',
  },
  {
    id: 'sub-ddq',
    nameZh: '2,3-二氯-5,6-二氰基对苯醌',
    nameEn: '2,3-Dichloro-5,6-dicyano-1,4-benzoquinone',
    aliases: ['DDQ', '二氯二氰基苯醌', '苯醌氧化剂'],
    cas: '84-58-2',
    category: '氧化与还原剂',
    formula: 'C₈Cl₂N₂O₂',
    mw: 227.00,
    smiles: 'O=C1C(Cl)=C(Cl)C(=O)C(C#N)=C1C#N',
    mpC: '213–216 °C',
    bpC: '—',
    density: '—',
    solubility: '溶于二氧六环、THF、二氯甲烷与苯；遇水分解放出 HCN',
    ghsHazards: ['急性毒性 (经口)', '遇水放出剧毒气体 (HCN)', '皮肤/眼刺激'],
    safetyTips: '遇潮湿空气或水会缓慢水解放出剧毒氢氰酸 (HCN)，必须严格无水密封并在通风橱中操作。',
    typicalUses: '高选择性氧化脱氢芳构化、苄位/烯丙位氧化及 PMB 保护基选择性脱除试剂。',
  },
  {
    id: 'sub-1-4-naphthoquinone',
    nameZh: '1,4-萘醌',
    nameEn: '1,4-Naphthoquinone',
    aliases: ['萘醌', 'α-萘醌', 'naphthoquinone'],
    cas: '130-15-4',
    category: '有机原料',
    formula: 'C₁₀H₆O₂',
    mw: 158.15,
    smiles: 'O=C1C=CC(=O)c2ccccc12',
    mpC: '126 °C',
    bpC: '升华',
    density: '1.422 g/cm³',
    solubility: '微溶于水，溶于乙醇、乙醚、苯与二氯甲烷',
    ghsHazards: ['急性毒性 (经口/吸入)', '皮肤致敏', '水生环境急性危害'],
    safetyTips: '强皮肤/呼吸道刺激物，操作时佩戴防尘口罩与手套。',
    typicalUses: '维生素 K 骨架前体、Diels–Alder 亲双烯体与染料/医药中间体。',
  },
  {
    id: 'sub-anthraquinone',
    nameZh: '蒽醌',
    nameEn: '9,10-Anthraquinone',
    aliases: ['9,10-蒽醌', 'anthraquinone'],
    cas: '84-65-1',
    category: '有机原料',
    formula: 'C₁₄H₈O₂',
    mw: 208.21,
    smiles: 'O=C1c2ccccc2C(=O)c2ccccc12',
    mpC: '286 °C',
    bpC: '379.8 °C',
    density: '1.438 g/cm³',
    solubility: '不溶于水，微溶于乙醇与乙醚，溶于热苯与硝基苯',
    ghsHazards: ['皮肤致敏', '疑致癌'],
    safetyTips: '避免粉尘吸入与长时间皮肤接触。',
    typicalUses: '工业蒽醌法制过氧化氢核心工作载体、蒽醌类染料与光催化氧化还原介质。',
  },
  // ===== 补充常见无机单质、氧化物、硫化物与复盐 =====
  {
    id: 'sub-as2s3',
    nameZh: '三硫化二砷',
    nameEn: 'Arsenic(III) sulfide',
    aliases: ['As2S3', 'As₂S₃', '雌黄', '硫化砷', 'diarsenic trisulfide'],
    cas: '1303-33-9',
    category: '盐与氧化物',
    formula: 'As₂S₃',
    mw: 246.04,
    smiles: 'S=[As]S[As]=S',
    mpC: '310 °C',
    bpC: '707 °C',
    density: '3.43 g/cm³',
    solubility: '不溶于水与稀酸，溶于碱液、硫化钠溶液及浓硝酸',
    ghsHazards: ['急性毒性', '致癌物', '水生环境危害'],
    safetyTips: '含砷剧毒化合物，严禁经口/吸入接触，避免与强氧化剂或强酸在通风柜外混合。',
    typicalUses: '经典无机氧化还原与硫代砷酸盐配位化学示教、红外光学玻璃与半导体原料。',
  },
  {
    id: 'sub-fe3o4',
    nameZh: '四氧化三铁',
    nameEn: 'Iron(II,III) oxide',
    aliases: ['Fe3O4', 'Fe₃O₄', '磁性氧化铁', '磁铁矿', 'magnetite'],
    cas: '1317-61-9',
    category: '盐与氧化物',
    formula: 'Fe₃O₄',
    mw: 231.53,
    smiles: '[Fe+2].[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[O-2]',
    mpC: '1597 °C',
    bpC: '2623 °C',
    density: '5.17 g/cm³',
    solubility: '不溶于水与碱，溶于热浓盐酸/硫酸生成 Fe²⁺ 与 Fe³⁺ 混合盐',
    ghsHazards: [],
    safetyTips: '黑色磁性粉末，常规防尘操作即可。',
    typicalUses: '铝热反应氧化剂、钢铁冶炼与铁氧体磁性材料、高温水蒸气与铁反应产物（反尖晶石离子晶体 Fe²⁺(Fe³⁺)₂(O²⁻)₄）。',
  },
  {
    id: 'sub-cu2s',
    nameZh: '硫化亚铜',
    nameEn: 'Copper(I) sulfide',
    aliases: ['Cu2S', 'Cu₂S', '辉铜矿', 'chalcocite'],
    cas: '22205-45-4',
    category: '盐与氧化物',
    formula: 'Cu₂S',
    mw: 159.16,
    smiles: '[Cu]S[Cu]',
    mpC: '1130 °C',
    bpC: '—',
    density: '5.60 g/cm³',
    solubility: '不溶于水与稀非氧化性酸，溶于热浓硝酸',
    ghsHazards: ['水生环境危害'],
    safetyTips: '与强氧化酸剧烈反应放出氮氧化物气体，须在通风柜中操作。',
    typicalUses: '火法炼铜核心中间产物、经典无机多元素氧化还原配平示教。',
  },
  {
    id: 'sub-kal-so4-2',
    nameZh: '明矾',
    nameEn: 'Potassium alum',
    aliases: ['KAl(SO4)2', 'KAl(SO₄)₂', '硫酸铝钾', '钾明矾', 'aluminum potassium sulfate'],
    cas: '10043-67-1',
    category: '盐与氧化物',
    formula: 'KAl(SO₄)₂',
    mw: 258.21,
    smiles: '[K+].[Al+3].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-]',
    mpC: '92.5 °C (十二水合物)',
    bpC: '—',
    density: '1.757 g/cm³',
    solubility: '易溶于热水，溶于冷水，水溶液因 Al³⁺ 水解呈酸性',
    ghsHazards: [],
    safetyTips: '低毒无色晶体，避免粉尘入眼。',
    typicalUses: '净水絮凝剂（Al(OH)₃ 胶体吸附）、与 Ba(OH)₂ 逐滴反应定量示教。',
  },
  {
    id: 'sub-mg3n2',
    nameZh: '氮化镁',
    nameEn: 'Magnesium nitride',
    aliases: ['Mg3N2', 'Mg₃N₂'],
    cas: '12057-71-5',
    category: '盐与氧化物',
    formula: 'Mg₃N₂',
    mw: 100.95,
    smiles: '[Mg+2].[Mg+2].[Mg+2].[N-3].[N-3]',
    mpC: '800 °C (分解)',
    bpC: '—',
    density: '2.712 g/cm³',
    solubility: '遇水剧烈水解生成 Mg(OH)₂ 沉淀与 NH₃ 气体',
    ghsHazards: ['遇湿易燃/放气', '腐蚀性'],
    safetyTips: '必须干燥密封保存，遇水剧烈放热并逸出刺激性氨气。',
    typicalUses: '镁在空气/氮气中燃烧副产物、水解制氨与氮化物合成示教。',
  },
  {
    id: 'sub-al2s3',
    nameZh: '硫化铝',
    nameEn: 'Aluminum sulfide',
    aliases: ['Al2S3', 'Al₂S₃', '三硫化二铝'],
    cas: '1302-81-4',
    category: '盐与氧化物',
    formula: 'Al₂S₃',
    mw: 150.16,
    smiles: 'S=[Al]S[Al]=S',
    mpC: '1100 °C',
    bpC: '1500 °C (升华)',
    density: '2.02 g/cm³',
    solubility: '遇水完全双水解生成 Al(OH)₃ 沉淀与 H₂S 气体',
    ghsHazards: ['遇湿释放有毒气体', '刺激性'],
    safetyTips: '严防受潮，遇水即生成剧毒硫化氢（H₂S）气体。',
    typicalUses: '干法化合制备与完全双水解反应经典示教。',
  },
  {
    id: 'sub-mn',
    nameZh: '锰',
    nameEn: 'Manganese',
    aliases: ['Mn', '金属锰'],
    cas: '7439-96-5',
    category: '单质',
    formula: 'Mn',
    mw: 54.94,
    smiles: '[Mn]',
    mpC: '1246 °C',
    bpC: '2061 °C',
    density: '7.21 g/cm³',
    solubility: '不溶于水，易溶于稀酸放出 H₂',
    ghsHazards: ['粉尘易燃'],
    safetyTips: '细锰粉具可燃性，远离火源与强氧化剂。',
    typicalUses: '铝热法冶炼高熔点金属（3 MnO₂ + 4 Al → 3 Mn + 2 Al₂O₃）、合金钢脱氧剂。',
  },
  {
    id: 'sub-cr',
    nameZh: '铬',
    nameEn: 'Chromium',
    aliases: ['Cr', '金属铬'],
    cas: '7440-47-3',
    category: '单质',
    formula: 'Cr',
    mw: 52.00,
    smiles: '[Cr]',
    mpC: '1907 °C',
    bpC: '2671 °C',
    density: '7.19 g/cm³',
    solubility: '不溶于水，溶于非氧化性酸，遇冷浓硝酸钝化',
    ghsHazards: [],
    safetyTips: '块状金属稳定，避免吸入铬金属粉尘。',
    typicalUses: '铝热法冶炼高熔点金属（Cr₂O₃ + 2 Al → 2 Cr + Al₂O₃）、不锈钢与电镀层。',
  },
  {
    id: 'sub-rbcl',
    nameZh: '氯化铷',
    nameEn: 'Rubidium chloride',
    aliases: ['RbCl'],
    cas: '7791-11-9',
    category: '盐与氧化物',
    formula: 'RbCl',
    mw: 120.92,
    smiles: '[Rb+].[Cl-]',
    mpC: '718 °C',
    bpC: '1390 °C',
    density: '2.80 g/cm³',
    solubility: '极易溶于水',
    ghsHazards: [],
    safetyTips: '常规碱金属卤化物，防潮保存。',
    typicalUses: '碱金属化学性质递变与分子生物学感受态细胞制备试剂。',
  },
  // ——— 常用实验室混合物 / 配制溶液（覆盖酸碱盐水溶液、氧化蚀刻显色液、非水试剂溶液与固/气混合物） ———
  {
    id: 'mix-dil-h3po4',
    nameZh: '稀磷酸',
    nameEn: 'Dilute phosphoric acid',
    aliases: ['H3PO4(aq)', '磷酸水溶液'],
    cas: '7664-38-2',
    category: '常见酸碱',
    formula: 'H₃PO₄(aq)',
    mw: 98.0,
    smiles: 'O=P(O)(O)O.O',
    mpC: '—',
    bpC: '—',
    density: '1.10 g/cm³',
    solubility: '与水混溶',
    ghsHazards: ['腐蚀性'],
    safetyTips: '配戴护目镜与耐酸手套，避免溅入眼睛。',
    typicalUses: '中强无机酸调节体系 pH、磷酸盐缓冲液配制与金属表面酸洗除锈。',
  },
  {
    id: 'mix-dil-acoh',
    nameZh: '稀醋酸',
    nameEn: 'Dilute acetic acid',
    aliases: ['稀乙酸', 'CH3COOH(aq)', '醋酸水溶液'],
    cas: '64-19-7',
    category: '常见酸碱',
    formula: 'CH₃COOH(aq)',
    mw: 60.05,
    smiles: 'CC(=O)O.O',
    mpC: '—',
    bpC: '—',
    density: '1.01 g/cm³',
    solubility: '与水混溶',
    ghsHazards: ['刺激性'],
    safetyTips: '刺激皮肤与眼睛，在通风处操作。',
    typicalUses: '弱酸性中和淬灭、酯化与蛋白质沉淀实验、色谱流动相调节。',
  },
  {
    id: 'mix-hf-aq',
    nameZh: '氢氟酸',
    nameEn: 'Hydrofluoric acid (40% aq)',
    aliases: ['HF(aq)', '氟化氢水溶液'],
    cas: '7664-39-3',
    category: '常见酸碱',
    formula: 'HF(aq)',
    mw: 20.01,
    smiles: 'F.O',
    mpC: '—',
    bpC: '—',
    density: '1.13 g/cm³',
    solubility: '与水混溶',
    ghsHazards: ['剧毒', '极强腐蚀性'],
    safetyTips: '严禁使用玻璃器皿（腐蚀 SiO₂），须配戴厚丁腈手套并备葡萄糖酸钙凝胶急救。',
    typicalUses: '硅烷保护基（TBS/TIPS）脱除、二氧化硅/玻璃蚀刻（生成 H₂SiF₆）与半导体清洗。',
    mediumState: { phase: 'aqueous', molarity: 22.0, waterActivity: 0.55, label: '40% 氢氟酸水溶液 (~22 M)' },
  },
  {
    id: 'anhydrous_hf',
    nameZh: '无水氟化氢',
    nameEn: 'Anhydrous hydrogen fluoride (HF)',
    aliases: ['HF', '无水HF', '液态氟化氢', '氟化氢'],
    cas: '7664-39-3',
    category: '常见酸碱',
    formula: 'HF',
    mw: 20.01,
    smiles: 'F',
    mpC: '-83.6 °C',
    bpC: '19.5 °C',
    density: '0.99 g/cm³ (19.5 °C)',
    pka: 'H₀ ≈ -11.0 (无水自偶电离)',
    solubility: '极性强氢键质子溶剂，与水剧烈放热混溶',
    ghsHazards: ['剧毒', '极强腐蚀性', '易挥发'],
    safetyTips: '常温即可沸腾逸出剧毒气体，碳钢因表面生成致密氟化铁膜可储运无水 HF，但遇水会立即剧烈腐蚀；严禁接触玻璃与皮肤。',
    typicalUses: 'Hammett 酸度 H₀ ≈ -11 强酸介质、与 SbF₅ 构筑氟锑酸超强酸、烯烃氢氟化加成、无水蚀刻 SiO₂ 生成 SiF₄↑。',
    mediumState: { phase: 'neat', molarity: 49.5, waterActivity: 0, hammettH0: -11.0, label: '无水氟化氢 (H₀ ≈ -11)' },
  },
  {
    id: 'mix-ammonia-aq',
    nameZh: '氨水',
    nameEn: 'Ammonia solution (25–28% aq)',
    aliases: ['NH3·H2O', '一水合氨', '氢氧化铵'],
    cas: '1336-21-6',
    category: '常见酸碱',
    formula: 'NH₃·H₂O(aq)',
    mw: 35.05,
    smiles: 'N.O',
    mpC: '—',
    bpC: '—',
    density: '0.90 g/cm³',
    solubility: '与水混溶',
    ghsHazards: ['腐蚀性', '刺激性气味'],
    safetyTips: '挥发出刺激性氨气，须在通风橱内开启并避免与酸/次氯酸钠混放。',
    typicalUses: '弱碱中和、配位络合溶解 AgCl/Cu(OH)₂、配制银氨溶液与薄层色谱碱洗。',
  },
  {
    id: 'mix-naoh-aq',
    nameZh: '氢氧化钠溶液',
    nameEn: 'Sodium hydroxide solution (10% aq)',
    aliases: ['烧碱溶液', 'NaOH(aq)'],
    cas: '1310-73-2',
    category: '常见酸碱',
    formula: 'NaOH(aq)',
    mw: 40.0,
    smiles: '[Na+].[OH-].O',
    mpC: '—',
    bpC: '—',
    density: '1.11 g/cm³',
    solubility: '与水混溶',
    ghsHazards: ['极强腐蚀性'],
    safetyTips: '严防碱液溅入眼部，稀释固体 NaOH 放热剧烈。',
    typicalUses: '酸碱滴定、酯皂化水解、CO₂ 吸收与常规水相碱洗萃取。',
  },
  {
    id: 'mix-koh-aq',
    nameZh: '氢氧化钾溶液',
    nameEn: 'Potassium hydroxide solution (10% aq)',
    aliases: ['苛性钾溶液', 'KOH(aq)'],
    cas: '1310-58-3',
    category: '常见酸碱',
    formula: 'KOH(aq)',
    mw: 56.11,
    smiles: '[K+].[OH-].O',
    mpC: '—',
    bpC: '—',
    density: '1.09 g/cm³',
    solubility: '与水混溶',
    ghsHazards: ['极强腐蚀性'],
    safetyTips: '强碱腐蚀皮肤，配戴护目镜与耐碱手套。',
    typicalUses: '强碱水解、皂化、尾气吸收及碱性电解质溶液。',
  },
  {
    id: 'mix-nahco3-aq',
    nameZh: '饱和碳酸氢钠溶液',
    nameEn: 'Saturated sodium bicarbonate solution',
    aliases: ['NaHCO3(aq)', '小苏打溶液'],
    cas: '144-55-8',
    category: '常见酸碱',
    formula: 'NaHCO₃(aq)',
    mw: 84.01,
    smiles: '[Na+].O=C([O-])O.O',
    mpC: '—',
    bpC: '—',
    density: '1.06 g/cm³',
    solubility: '20 °C 下约 9.6 g/100 mL 水',
    ghsHazards: [],
    safetyTips: '温和弱碱，与强酸反应释放大量 CO₂，萃取放气时切勿对准他人。',
    typicalUses: '有机合成后处理中和残留强酸、除去羧酸杂质与温和淬灭酰氯。',
  },
  {
    id: 'mix-na2co3-aq',
    nameZh: '碳酸钠溶液',
    nameEn: 'Sodium carbonate solution (10% aq)',
    aliases: ['纯碱溶液', 'Na2CO3(aq)'],
    cas: '497-19-8',
    category: '常见酸碱',
    formula: 'Na₂CO₃(aq)',
    mw: 105.99,
    smiles: '[Na+].[Na+].O=C([O-])[O-].O',
    mpC: '—',
    bpC: '—',
    density: '1.10 g/cm³',
    solubility: '易溶于水',
    ghsHazards: ['刺激性'],
    safetyTips: '溶液呈碱性，避免长时间接触皮肤与眼睛。',
    typicalUses: 'Suzuki 等交叉偶联反应碱源、酸性尾气吸收与酸碱中和。',
  },
  {
    id: 'mix-brine',
    nameZh: '饱和食盐水',
    nameEn: 'Brine (saturated NaCl aq)',
    aliases: ['饱和氯化钠溶液', 'NaCl(aq)'],
    cas: '7647-14-5',
    category: '盐与氧化物',
    formula: 'NaCl(aq)',
    mw: 58.44,
    smiles: '[Na+].[Cl-].O',
    mpC: '—',
    bpC: '—',
    density: '1.20 g/cm³',
    solubility: '约 26 wt% NaCl',
    ghsHazards: [],
    safetyTips: '常规无毒盐溶液。',
    typicalUses: '有机萃取盐析破乳、初脱水洗涤及氯碱电解教学原料。',
  },
  {
    id: 'mix-saline',
    nameZh: '生理盐水',
    nameEn: 'Normal saline (0.9% NaCl aq)',
    aliases: ['0.9% 氯化钠溶液'],
    cas: '7647-14-5',
    category: '盐与氧化物',
    formula: 'NaCl(aq)',
    mw: 58.44,
    smiles: '[Na+].[Cl-].O',
    mpC: '—',
    bpC: '—',
    density: '1.005 g/cm³',
    solubility: '与水混溶',
    ghsHazards: [],
    safetyTips: '注意实验级与医用级无菌区分。',
    typicalUses: '等渗生物缓冲与细胞清洗对照介质。',
  },
  {
    id: 'mix-limewater',
    nameZh: '澄清石灰水',
    nameEn: 'Limewater (saturated Ca(OH)2 aq)',
    aliases: ['氢氧化钙饱和水溶液', 'Ca(OH)2(aq)'],
    cas: '1305-62-0',
    category: '常见酸碱',
    formula: 'Ca(OH)₂(aq)',
    mw: 74.09,
    smiles: '[Ca+2].[OH-].[OH-].O',
    mpC: '—',
    bpC: '—',
    density: '1.00 g/cm³',
    solubility: '20 °C 约 0.17 g/100 mL 水',
    ghsHazards: ['刺激性'],
    safetyTips: '强碱性溶液，避免溅入眼睛；暴露空气会吸收 CO₂ 变浑浊。',
    typicalUses: '定性检验 CO₂（生成 CaCO₃ 白色沉淀）与中学/大学基础无机实验。',
  },
  {
    id: 'mix-pbs',
    nameZh: 'PBS 磷酸盐缓冲液',
    nameEn: 'Phosphate-buffered saline (PBS)',
    aliases: ['磷酸盐缓冲盐水', 'PBS buffer'],
    cas: '',
    category: '盐与氧化物',
    formula: 'PBS (pH 7.4 aq)',
    mw: 0,
    smiles: 'O=P(O)([O-])[O-].[Na+].[Na+].O',
    mpC: '—',
    bpC: '—',
    density: '1.01 g/cm³',
    solubility: '水相缓冲体系',
    ghsHazards: [],
    safetyTips: '无毒常规生化缓冲液，注意无菌低温保存防霉变。',
    typicalUses: '维持 pH 7.4 生理渗透压的生物化学与化学生物学标准缓冲液。',
  },
  {
    id: 'mix-h2o2-aq',
    nameZh: '双氧水 (30% 过氧化氢溶液)',
    nameEn: 'Hydrogen peroxide solution (30% aq)',
    aliases: ['H2O2(aq)', '过氧化氢水溶液'],
    cas: '7722-84-1',
    category: '氧化与还原剂',
    formula: 'H₂O₂(aq)',
    mw: 34.01,
    smiles: 'OO.O',
    mpC: '—',
    bpC: '—',
    density: '1.11 g/cm³',
    solubility: '与水混溶',
    ghsHazards: ['强氧化剂', '腐蚀性'],
    safetyTips: '避光冷存，切勿与丙酮、金属屑或还原剂混放；接触皮肤会发白灼伤。',
    typicalUses: '绿色氧化剂、硼氢化-氧化第二步、硫醚氧化及食人鱼洗液配制。',
    mediumState: { phase: 'aqueous', molarity: 9.8, waterActivity: 0.72, label: '30% 过氧化氢水溶液' },
  },
  {
    id: 'mix-aqua-regia',
    nameZh: '王水',
    nameEn: 'Aqua regia',
    aliases: ['硝基盐酸', '3:1 HCl:HNO3'],
    cas: '8007-56-5',
    category: '氧化与还原剂',
    formula: 'HNO₃ + 3HCl(aq)',
    mw: 0,
    smiles: 'O=[N+]([O-])O.Cl.Cl.Cl.O',
    mpC: '—',
    bpC: '—',
    density: '1.21 g/cm³',
    solubility: '强腐蚀酸性混合液',
    ghsHazards: ['极强腐蚀性', '强氧化剂', '剧毒酸雾'],
    safetyTips: '现配现用，严禁密封存放（持续放气生成 NOCl 与 Cl₂ 导致炸瓶）；全程通风橱操作。',
    typicalUses: '溶解金、铂等贵金属与重度无机残渣消解清洗。',
  },
  {
    id: 'mix-piranha',
    nameZh: '食人鱼洗液',
    nameEn: 'Piranha solution (H2SO4 / H2O2)',
    aliases: ['硫酸-双氧水洗液', '食人鱼溶液'],
    cas: '',
    category: '氧化与还原剂',
    formula: 'H₂SO₄ + H₂O₂(aq)',
    mw: 0,
    smiles: 'O=S(=O)(O)O.OO.O',
    mpC: '—',
    bpC: '—',
    density: '1.68 g/cm³',
    solubility: '强氧化强酸性混合液',
    ghsHazards: ['爆炸性', '极强腐蚀性', '强氧化剂'],
    safetyTips: '配制时必须将双氧水缓慢倒入浓硫酸中！严禁接触丙酮等有机溶剂，严禁密闭保存。',
    typicalUses: '极强氧化清洗玻璃器皿与硅片表面有机残留并实现羟基化。',
  },
  {
    id: 'mix-chromic-wash',
    nameZh: '铬酸洗液',
    nameEn: 'Chromic acid cleaning solution',
    aliases: ['重铬酸钾-浓硫酸洗液'],
    cas: '',
    category: '氧化与还原剂',
    formula: 'K₂Cr₂O₇ + H₂SO₄(aq)',
    mw: 0,
    smiles: '[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-].O=S(=O)(O)O',
    mpC: '—',
    bpC: '—',
    density: '1.82 g/cm³',
    solubility: '强氧化强酸性混合液',
    ghsHazards: ['致癌物', '极强腐蚀性', '强氧化剂'],
    safetyTips: '含六价铬剧毒致癌物，废液须专桶还原回收，不得排入下水道。',
    typicalUses: '传统实验室强氧化去污洗液（现多被环保洗液替代）。',
  },
  {
    id: 'mix-fehling',
    nameZh: '斐林试剂',
    nameEn: "Fehling's solution",
    aliases: ['斐林溶液', '碱性酒石酸铜溶液'],
    cas: '',
    category: '氧化与还原剂',
    formula: 'Cu²⁺/酒石酸盐(aq)',
    mw: 0,
    smiles: '[Cu+2].[O-]C(=O)C(O)C(O)C(=O)[O-].[OH-].O',
    mpC: '—',
    bpC: '—',
    density: '1.08 g/cm³',
    solubility: '水相碱性配位溶液',
    ghsHazards: ['腐蚀性'],
    safetyTips: '甲乙液分装保存，临用前等体积混合；含铜废液须集中回收。',
    typicalUses: '水浴加热鉴别脂肪醛与还原糖（生成砖红色 Cu₂O 沉淀）。',
  },
  {
    id: 'mix-tollens',
    nameZh: '银氨溶液',
    nameEn: "Tollens' reagent",
    aliases: ['Tollens reagent', '托伦斯试剂'],
    cas: '',
    category: '氧化与还原剂',
    formula: '[Ag(NH₃)₂]OH(aq)',
    mw: 0,
    smiles: '[Ag+].N.N.[OH-].O',
    mpC: '—',
    bpC: '—',
    density: '1.00 g/cm³',
    solubility: '水相碱性配位溶液',
    ghsHazards: ['爆炸性', '腐蚀性'],
    safetyTips: '严禁久置！存放后易生成爆炸性雷酸银/氮化银，用完立即用稀硝酸破坏并冲洗。',
    typicalUses: '经典银镜反应定性鉴别醛基与端基炔银盐沉淀试验。',
  },
  {
    id: 'mix-bromine-water',
    nameZh: '溴水',
    nameEn: 'Bromine water',
    aliases: ['Br2(aq)', '饱和溴水溶液'],
    cas: '7726-95-6',
    category: '氧化与还原剂',
    formula: 'Br₂(aq)',
    mw: 159.81,
    smiles: 'BrBr.O',
    mpC: '—',
    bpC: '—',
    density: '1.02 g/cm³',
    solubility: '20 °C 约 3.5 g/100 mL 水',
    ghsHazards: ['腐蚀性', '剧毒蒸汽'],
    safetyTips: '棕红色挥发性溶液，棕色瓶水封避光通风橱保存；溅皮肤立即用硫代硫酸钠溶液冲洗。',
    typicalUses: '鉴别烯/炔不饱和键加成褪色、苯酚生成白色三溴苯酚沉淀及氧化性演示。',
  },
  {
    id: 'mix-iodine-tincture',
    nameZh: '碘酒 (碘酊)',
    nameEn: 'Tincture of iodine',
    aliases: ['碘酊', 'I2/KI 乙醇溶液'],
    cas: '',
    category: '氧化与还原剂',
    formula: 'I₂ + KI(EtOH/H₂O)',
    mw: 0,
    smiles: 'II.[K+].[I-].CCO',
    mpC: '—',
    bpC: '—',
    density: '0.88 g/cm³',
    solubility: '醇水混合溶液',
    ghsHazards: ['易燃'],
    safetyTips: '远离明火，易在皮肤与衣物上留下棕黄碘渍。',
    typicalUses: '温和氧化显色、TLC 显色及传统抗菌消毒。',
  },
  {
    id: 'mix-naocl-aq',
    nameZh: '次氯酸钠溶液 (84消毒液)',
    nameEn: 'Sodium hypochlorite solution',
    aliases: ['漂白液', '84消毒液', 'NaClO(aq)'],
    cas: '7681-52-9',
    category: '氧化与还原剂',
    formula: 'NaClO(aq)',
    mw: 74.44,
    smiles: '[Na+].[O-]Cl.O',
    mpC: '—',
    bpC: '—',
    density: '1.08 g/cm³',
    solubility: '与水混溶',
    ghsHazards: ['腐蚀性', '强氧化剂'],
    safetyTips: '严禁与洁厕灵（盐酸）或氨水混合！否则会剧烈释放有毒氯气或氯胺。',
    typicalUses: 'TEMPO 协同氧化醇、卤仿反应、氧化漂白与实验台消毒。',
  },
  {
    id: 'mix-formalin',
    nameZh: '福尔马林 (37% 甲醛水溶液)',
    nameEn: 'Formalin (37% formaldehyde aq)',
    aliases: ['甲醛溶液', '37% 甲醛'],
    cas: '50-00-0',
    category: '有机原料',
    formula: 'CH₂O(aq)',
    mw: 30.03,
    smiles: 'C=O.O',
    mpC: '—',
    bpC: '—',
    density: '1.09 g/cm³',
    solubility: '含约 10–15% 甲醇稳定剂防聚合',
    ghsHazards: ['一级致癌物', '剧毒', '致敏'],
    safetyTips: '强烈刺激呼吸道，全程在通风橱操作并做好防渗防护。',
    typicalUses: 'Mannich 反应、Eschweiler-Clarke 甲基化、酚醛树脂合成及生物标本固定。',
  },
  {
    id: 'mix-ethanol-75',
    nameZh: '75% 乙醇溶液',
    nameEn: '75% Ethanol (v/v aq)',
    aliases: ['医用酒精', '75% 酒精'],
    cas: '64-17-5',
    category: '溶剂',
    formula: 'C₂H₅OH(aq)',
    mw: 46.07,
    smiles: 'CCO.O',
    mpC: '—',
    bpC: '—',
    density: '0.86 g/cm³',
    solubility: '与水混溶',
    ghsHazards: ['高度易燃'],
    safetyTips: '闪点约 21 °C，远离明火与电火花，严禁大面积喷洒。',
    typicalUses: '实验室表面消毒、常规萃取洗涤及重结晶混合溶剂。',
  },
  {
    id: 'mix-pet-ether',
    nameZh: '石油醚 (60–90 °C)',
    nameEn: 'Petroleum ether (60–90 °C)',
    aliases: ['PE', '低沸点轻质烷烃混合溶剂'],
    cas: '8032-32-4',
    category: '溶剂',
    formula: 'C₅–C₇ 烷烃混合物',
    mw: 0,
    smiles: 'CCCCCC',
    mpC: '—',
    bpC: '—',
    density: '0.66 g/cm³',
    solubility: '不溶于水，与多数有机溶剂混溶',
    ghsHazards: ['高度易燃', '吸入危害'],
    safetyTips: '非“醚类”，实为轻质烷烃混合物，极易挥发易燃，严禁明火加热。',
    typicalUses: '柱层析洗脱剂（PE/EA 体系）、非极性萃取与重结晶溶剂。',
  },
  {
    id: 'mix-nbuli-hex',
    nameZh: '正丁基锂正己烷溶液 (2.5 M)',
    nameEn: 'n-Butyllithium in hexanes (2.5 M)',
    aliases: ['n-BuLi in hexane', '2.5 M n-BuLi'],
    cas: '109-72-8',
    category: '催化与金属试剂',
    formula: 'n-BuLi(in hexane)',
    mw: 64.06,
    smiles: 'CCCC[Li].CCCCCC',
    mpC: '—',
    bpC: '—',
    density: '0.69 g/cm³',
    solubility: '遇水/氧气自燃',
    ghsHazards: ['自燃性', '极强腐蚀性', '遇水剧烈反应'],
    safetyTips: '必须无水无氧氮气/氩气保护下用注射器转移，严禁暴露空气或水。',
    typicalUses: '低温锂-卤交换、强碱脱质子（制备 LDA）与碳负离子亲核加成。',
  },
  {
    id: 'mix-memgbr-thf',
    nameZh: '甲基溴化镁 THF 溶液 (1.0 M)',
    nameEn: 'Methylmagnesium bromide in THF (1.0 M)',
    aliases: ['MeMgBr in THF', '格氏试剂溶液'],
    cas: '75-16-1',
    category: '催化与金属试剂',
    formula: 'MeMgBr(in THF)',
    mw: 119.24,
    smiles: 'C[Mg]Br.C1CCOC1',
    mpC: '—',
    bpC: '—',
    density: '0.96 g/cm³',
    solubility: '遇水/质子溶剂剧烈分解',
    ghsHazards: ['高度易燃', '遇水放气'],
    safetyTips: '无水无氧操作；后处理需在冰浴下用饱和 NH₄Cl 溶液缓慢淬灭。',
    typicalUses: '羰基化合物甲基化加成、环氧化合物开环与 Weinreb 酰胺合成甲基酮。',
  },
  {
    id: 'mix-bh3-thf',
    nameZh: '硼烷四氢呋喃溶液 (1.0 M)',
    nameEn: 'Borane-tetrahydrofuran complex in THF (1.0 M)',
    aliases: ['BH3·THF', '硼烷-THF'],
    cas: '14044-65-6',
    category: '氧化与还原剂',
    formula: 'BH₃·THF',
    mw: 85.94,
    smiles: 'B.C1CCOC1',
    mpC: '—',
    bpC: '—',
    density: '0.89 g/cm³',
    solubility: '遇水分解放出 H₂',
    ghsHazards: ['高度易燃', '遇水放气', '腐蚀性'],
    safetyTips: '低温避湿氮气保护储存，避免与空气长期接触。',
    typicalUses: '烯烃反马氏规则硼氢化-氧化制醇、羧酸高选择性还原为伯醇。',
  },
  {
    id: 'mix-pd-c',
    nameZh: '钯碳催化剂 (10% Pd/C)',
    nameEn: 'Palladium on carbon (10% Pd/C)',
    aliases: ['Pd/C', '10% Pd/C', '钯炭'],
    cas: '7440-05-3',
    category: '催化与金属试剂',
    formula: 'Pd/C (10 wt%)',
    mw: 106.42,
    smiles: '[Pd].[C]',
    mpC: '—',
    bpC: '—',
    density: '0.45 g/cm³',
    solubility: '不溶于水和常见溶剂（多相催化剂）',
    ghsHazards: ['自燃风险（干燥遇溶剂）'],
    safetyTips: '干燥 Pd/C 遇甲醇/乙醇与空气极易引燃！抽滤时严禁抽干并保持湿润。',
    typicalUses: '催化氢化还原烯/炔/硝基/芳环、脱除 Bn/Cbz 保护基及偶联催化。',
  },
  {
    id: 'mix-raney-ni',
    nameZh: '雷尼镍 (骨架镍)',
    nameEn: 'Raney nickel',
    aliases: ['Raney Ni', '骨架镍催化剂'],
    cas: '7440-02-0',
    category: '催化与金属试剂',
    formula: 'Ni-Al (水/醇润湿)',
    mw: 58.69,
    smiles: '[Ni]',
    mpC: '—',
    bpC: '—',
    density: '6.5 g/cm³',
    solubility: '不溶于水（水下密封保存）',
    ghsHazards: ['自燃性', '致敏'],
    safetyTips: '绝对禁止干燥暴露于空气中！使用后不可直接丢弃，须妥善湿法钝化回收。',
    typicalUses: '高活性多相氢化还原腈/硝基/芳环及硫缩醛脱硫反应。',
  },
  {
    id: 'mix-soda-lime',
    nameZh: '碱石灰',
    nameEn: 'Soda lime (CaO / NaOH mixture)',
    aliases: ['钠石灰', 'CaO + NaOH'],
    cas: '8006-28-8',
    category: '常见酸碱',
    formula: 'CaO + NaOH (s)',
    mw: 0,
    smiles: '[Ca+2].[O-2].[Na+].[OH-]',
    mpC: '—',
    bpC: '—',
    density: '0.90 g/cm³',
    solubility: '部分溶解放热',
    ghsHazards: ['极强腐蚀性'],
    safetyTips: '强碱性吸潮固体，避免接触皮肤与酸类，密封保存。',
    typicalUses: '干燥中性/碱性气体、吸收 CO₂/H₂S/SO₂ 等酸性气体与干燥管填料。',
  },
  {
    id: 'mix-thermite',
    nameZh: '铝热剂',
    nameEn: 'Thermite (Fe2O3 / Al mixture)',
    aliases: ['铝粉-氧化铁混合物'],
    cas: '',
    category: '氧化与还原剂',
    formula: 'Fe₂O₃ + 2Al (s)',
    mw: 0,
    smiles: '[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[Al].[Al]',
    mpC: '—',
    bpC: '—',
    density: '2.5 g/cm³',
    solubility: '不溶于水',
    ghsHazards: ['高温炽热剧烈反应'],
    safetyTips: '一旦引发温度超 2500 °C 且无法用水扑灭（会产生 H₂ 爆炸），须远离易燃物并备干沙。',
    typicalUses: '经典放热氧化还原演示反应（Fe₂O₃ + 2Al → 2Fe + Al₂O₃）与铁轨无缝焊接。',
  },
  {
    id: 'mix-dry-air',
    nameZh: '干燥空气',
    nameEn: 'Dry air (78% N2, 21% O2)',
    aliases: ['空气', 'Air'],
    cas: '132259-10-0',
    category: '盐与氧化物',
    formula: 'N₂ + O₂ (g)',
    mw: 28.97,
    smiles: 'N#N.O=O',
    mpC: '—',
    bpC: '—',
    density: '1.184 kg/m³',
    solubility: '微溶于水',
    ghsHazards: [],
    safetyTips: '常规气体混合物，注意高压钢瓶减压规范。',
    typicalUses: '气相色谱/燃烧参考介质与氧化反应温和氧源。',
  },
  {
    id: 'mix-syngas',
    nameZh: '合成气 (水煤气)',
    nameEn: 'Syngas (CO + H2)',
    aliases: ['水煤气', 'Syngas'],
    cas: '',
    category: '氧化与还原剂',
    formula: 'CO + H₂ (g)',
    mw: 0,
    smiles: '[C-]#[O+].[H][H]',
    mpC: '—',
    bpC: '—',
    density: '0.62 kg/m³',
    solubility: '难溶于水',
    ghsHazards: ['剧毒', '极易燃爆炸性'],
    safetyTips: 'CO 极毒且无色无味，必须在配备 CO 报警器的通风系统内操作。',
    typicalUses: '费托合成、甲醇合成、氢甲酰化（Oxo 反应）等大宗工业催化原料。',
  },
  { id: 'tapp', nameZh: '四(4-氨基苯基)卟啉', nameEn: '5,10,15,20-Tetrakis(4-aminophenyl)porphyrin', aliases: ['TAPP', '氨基四苯基卟啉'], cas: '22112-84-1', category: '有机原料', formula: 'C₄₄H₃₄N₈', mw: 674.81, smiles: 'Nc1ccc(cc1)c2c3ccc([nH]3)c(c4ccc(N)cc4)c5ccc(n5)c(c6ccc(N)cc6)c7ccc([nH]7)c(c8ccc(N)cc8)c9ccc2n9', mpC: '>300 °C (分解)', bpC: '分解', density: '—', solubility: '微溶于 DMF / DMSO，难溶于水', ghsHazards: ['刺激性'], safetyTips: '避光干燥密封保存；操作时佩戴防护口罩与手套。', typicalUses: 'COF/MOF 共价有机框架、光动力治疗与电催化氧还原前驱体。' },
  { id: 'annulene-18', nameZh: '[18]轮烯', nameEn: '[18]Annulene', aliases: ['18-轮烯', '十八轮烯', 'cyclooctadecanonaene'], cas: '2040-73-5', category: '有机原料', formula: 'C₁₈H₁₈', mw: 234.34, smiles: 'C1=CC=CC=CC=CC=CC=CC=CC=CC=C1', mpC: '230 °C (分解)', bpC: '分解', density: '—', solubility: '微溶于苯/THF，难溶于水', ghsHazards: ['刺激性'], safetyTips: '避光低温惰性气氛保存，防止光致异构化或氧化分解。', typicalUses: '经典 18π Hückel 芳香大环教学与核磁环电流示范分子。' },
];

const CUSTOM_SUBSTANCES_KEY = 'carbene.custom_substances.v1';
let extendedSubstances: SubstanceEntry[] = [];
let extraSubstances: SubstanceEntry[] = [];
let extendedSubLoaded = false;
let extendedSubPromise: Promise<number> | null = null;
const subListeners = new Set<() => void>();

function notifySubListeners(): void {
  for (const fn of subListeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

export function subscribeSubstancesLoaded(fn: () => void): () => void {
  subListeners.add(fn);
  return () => { subListeners.delete(fn); };
}

export function registerSubstancePack(entries: SubstanceEntry[]): number {
  const map = new Map<string, SubstanceEntry>();
  for (const s of extendedSubstances) map.set(s.id, s);
  let added = 0;
  for (const item of entries) {
    if (!item || typeof item.id !== 'string' || typeof item.nameZh !== 'string') continue;
    if (!map.has(item.id)) added++;
    map.set(item.id, sanitizeSubstanceEntry(item));
  }
  extendedSubstances = Array.from(map.values());
  extendedSubLoaded = true;
  if (added > 0) notifySubListeners();
  return added;
}

/** 按需加载内置扩展百科 public/data/kb/substances_extended.json + 桌面端 data/kb/substances*.json */
export async function ensureExtendedSubstancesLoaded(): Promise<number> {
  if (extendedSubLoaded && extendedSubstances.length > 0) return extendedSubstances.length;
  if (extendedSubPromise) return extendedSubPromise;

  extendedSubPromise = (async () => {
    if (typeof fetch === 'function') {
      try {
        const res = await fetch('./data/kb/substances_extended.json');
        if (res.ok) {
          const pack = (await res.json()) as { entries?: SubstanceEntry[] } | SubstanceEntry[];
          const list = Array.isArray(pack) ? pack : (pack.entries ?? []);
          registerSubstancePack(list);
        }
      } catch {
        // 离线或 Node 环境忽略
      }
    }

    try {
      const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core');
        const files = await invoke<Array<{ fileName: string; content: string }>>('list_data_subdir_json', {
          subdir: 'kb',
        });
        for (const f of files) {
          if (!/^substance/i.test(f.fileName)) continue;
          try {
            const parsed = JSON.parse(f.content) as { entries?: SubstanceEntry[] } | SubstanceEntry[];
            const list = Array.isArray(parsed) ? parsed : (parsed.entries ?? []);
            registerSubstancePack(list);
          } catch {
            // skip invalid json
          }
        }
      }
    } catch {
      // ignore non-tauri
    }

    extendedSubLoaded = true;
    notifySubListeners();
    return extendedSubstances.length;
  })();

  try {
    return await extendedSubPromise;
  } finally {
    extendedSubPromise = null;
  }
}

function hydrateExtra(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(CUSTOM_SUBSTANCES_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      extraSubstances = parsed
        .filter((x) => x && typeof x.id === 'string' && typeof x.nameZh === 'string')
        .map((x) => ({
          ...x,
          category: normalizeSubstanceCategory(x.category, x),
        }));
    }
  } catch {
    // ignore
  }
}
hydrateExtra();

export function getAllSubstances(): SubstanceEntry[] {
  const map = new Map<string, SubstanceEntry>();
  const seenCas = new Set<string>(), seenNames = new Set<string>();
  const seenPureSmiles = new Map<string, SubstanceEntry>(), seenPureEn = new Map<string, SubstanceEntry>();
  const isMixtureOrSolutionName = (zh: string): boolean => /^(?:浓|稀|饱和|医用|\d+%)/.test(zh) || /溶液|水溶液|氨水|双氧水|王水|食人鱼|洗液|斐林|银氨|溴水|碘酒|碘酊|福尔马林|盐水|缓冲液|石油醚|钯碳|雷尼镍|碱石灰|铝热剂|空气|合成气/.test(zh);
  const mergeAliases = (dst: SubstanceEntry, src: SubstanceEntry) => { dst.aliases = Array.from(new Set([...(dst.aliases || []), src.nameZh, ...(src.aliases || [])].map((x) => x.trim()).filter((x) => x && x !== dst.nameZh))); };
  const addUnique = (raw: SubstanceEntry, alreadySanitized = false, isElemFallback = false) => {
    if (map.has(raw.id)) return;
    const item = alreadySanitized ? raw : sanitizeSubstanceEntry(raw);
    const zhKey = item.nameZh.trim().toLowerCase(), casKey = (item.cas || '').trim().toLowerCase();
    const smiKey = (item.smiles || '').trim(), enKey = (item.nameEn || '').trim().toLowerCase();
    const isVariant = isMixtureOrSolutionName(item.nameZh.trim());
    if (zhKey && seenNames.has(zhKey)) return;
    if (casKey && !isVariant && seenCas.has(casKey)) return;
    if (isElemFallback && !isVariant) { const dup = (smiKey && seenPureSmiles.get(smiKey)) || (enKey && seenPureEn.get(enKey)); if (dup) { mergeAliases(dup, item); return; } }
    map.set(item.id, item);
    if (zhKey) seenNames.add(zhKey);
    if (casKey && !isVariant) seenCas.add(casKey);
    if (!isVariant && smiKey && !seenPureSmiles.has(smiKey)) seenPureSmiles.set(smiKey, item);
    if (!isVariant && enKey && !seenPureEn.has(enKey)) seenPureEn.set(enKey, item);
  };
  for (const s of BUILTIN_SUBSTANCES) addUnique(s, false, false);
  for (const s of PERIODIC_ELEMENTAL_SUBSTANCES) addUnique(s, false, true);
  for (const s of extendedSubstances) addUnique(s, true, false);
  for (const s of extraSubstances) addUnique(s, false, false);
  return Array.from(map.values());
}

const SEARCH_HAYSTACK_CACHE = new WeakMap<SubstanceEntry, string>();

function getSubstanceSearchHaystack(s: SubstanceEntry): string {
  let cached = SEARCH_HAYSTACK_CACHE.get(s);
  if (cached !== undefined) return cached;
  const fPlain = formulaToAsciiPlain(s.formula);
  const aliasesPlain = s.aliases.length > 0 ? s.aliases.map((a) => formulaToAsciiPlain(a)).join('\0') : '';
  cached = [
    s.nameZh,
    s.nameEn,
    s.cas,
    s.formula,
    fPlain,
    s.smiles,
    s.aliases.length > 0 ? s.aliases.join('\0') : '',
    aliasesPlain,
    s.typicalUses,
  ]
    .join('\0')
    .toLowerCase();
  SEARCH_HAYSTACK_CACHE.set(s, cached);
  return cached;
}

export function searchSubstances(
  query: string,
  category?: SubstanceCategory | 'all',
  limit?: number
): SubstanceEntry[] {
  const qRaw = query.trim().toLowerCase();
  const q = formulaToAsciiPlain(qRaw).toLowerCase();
  const all = getAllSubstances();
  const hasCat = Boolean(category && category !== 'all');
  if (!q && !hasCat) {
    return limit && limit > 0 ? all.slice(0, limit) : all.slice();
  }
  const cap = limit && limit > 0 ? limit : Number.POSITIVE_INFINITY;
  if (!q) {
    const out: SubstanceEntry[] = [];
    for (let i = 0; i < all.length; i++) {
      const s = all[i];
      if (hasCat && s.category !== category) continue;
      out.push(s);
      if (out.length >= cap) break;
    }
    return out;
  }

  // 按相关度分层排序：精确命中名称/分子式/CAS > 前缀命中 > 名称/分子式子串命中 > 仅用途描述命中
  const b0: SubstanceEntry[] = [];
  const b1: SubstanceEntry[] = [];
  const b2: SubstanceEntry[] = [];
  const b3: SubstanceEntry[] = [];
  for (let i = 0; i < all.length; i++) {
    const s = all[i];
    if (hasCat && s.category !== category) continue;
    const hay = getSubstanceSearchHaystack(s);
    if (!hay.includes(q) && (qRaw === q || !hay.includes(qRaw))) continue;
    const zh = s.nameZh.toLowerCase();
    const en = s.nameEn.toLowerCase();
    const cas = (s.cas || '').toLowerCase();
    const fPlain = formulaToAsciiPlain(s.formula).toLowerCase();
    if (
      zh === q ||
      en === q ||
      cas === q ||
      fPlain === q ||
      s.aliases.some((a) => formulaToAsciiPlain(a).toLowerCase() === q)
    ) {
      b0.push(s);
    } else if (
      zh.startsWith(q) ||
      en.startsWith(q) ||
      fPlain.startsWith(q) ||
      s.aliases.some((a) => formulaToAsciiPlain(a).toLowerCase().startsWith(q))
    ) {
      b1.push(s);
    } else if (
      zh.includes(q) ||
      en.includes(q) ||
      cas.includes(q) ||
      fPlain.includes(q) ||
      s.aliases.some((a) => formulaToAsciiPlain(a).toLowerCase().includes(q))
    ) {
      b2.push(s);
    } else {
      b3.push(s);
    }
  }
  const merged = [...b0, ...b1, ...b2, ...b3];
  if (merged.length > 0 || !/\s/.test(q)) {
    return Number.isFinite(cap) ? merged.slice(0, cap) : merged;
  }
  // 多词空格查询兜底：按空格分词匹配（命中词数越多排序越靠前）
  const tokens = Array.from(
    new Set(
      q
        .split(/[\s,，、;；+/()（）]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 || /[\u4e00-\u9fa5]/.test(t))
    )
  );
  if (tokens.length === 0) return [];
  const scored: Array<{ entry: SubstanceEntry; score: number }> = [];
  for (let i = 0; i < all.length; i++) {
    const s = all[i];
    if (hasCat && s.category !== category) continue;
    const hay = getSubstanceSearchHaystack(s);
    let score = 0;
    const zh = s.nameZh.toLowerCase();
    const en = s.nameEn.toLowerCase();
    const fPlain = formulaToAsciiPlain(s.formula).toLowerCase();
    for (const tok of tokens) {
      if (zh === tok || en === tok || fPlain === tok) score += 10;
      else if (zh.includes(tok) || en.includes(tok) || fPlain.includes(tok)) score += 5;
      else if (hay.includes(tok)) score += 2;
    }
    if (score >= 4) scored.push({ entry: s, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const fallback = scored.map((x) => x.entry);
  return Number.isFinite(cap) ? fallback.slice(0, cap) : fallback;
}

export function formatSubstanceForAi(entry: SubstanceEntry): string {
  return [
    `【${entry.nameZh} / ${entry.nameEn}】CAS: ${entry.cas} | 分类: ${entry.category}`,
    `  分子式: ${entry.formula} | MW: ${entry.mw} | SMILES: ${entry.smiles}`,
    `  物性: mp ${entry.mpC}, bp ${entry.bpC}, 密度 ${entry.density}${entry.pka ? `, pKa ${entry.pka}` : ''} | 溶解性: ${entry.solubility}`,
    `  GHS 危害: ${entry.ghsHazards.join('、')}`,
    `  安全要点: ${entry.safetyTips}`,
    `  典型用途: ${entry.typicalUses}`,
  ].join('\n');
}
/* ============================================================================
 * PubChem 在线检索（覆盖 1.19 亿化合物）
 *
 * 本地 56 条词条只是「离线可用的高价值速查表」，不是百科的全部。
 * 当本地未命中、或用户主动联网检索时，回落到 PubChem PUG REST：
 *   https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/{query}/property/.../JSON
 * 返回的数据结构与 SubstanceEntry 对齐，因此 UI 与 AI 工具无需区分来源。
 * ============================================================================ */

/** 物质条目的来源：本地内置 / 离线 SQLite 开源库 / 用户自定义 / PubChem 在线 */
export type SubstanceSource = 'builtin' | 'sqlite' | 'custom' | 'pubchem';

export interface SubstanceEntryWithSource extends SubstanceEntry {
  source: SubstanceSource;
  /** PubChem CID（仅在线结果有） */
  cid?: number;
  /** 数据来源标签（如 Wikidata-CC0 / Carbene-Curated） */
  dataSource?: string;
  /** 离线库层级：0 = 精选 1 万，1 = PubChemLite 扩展 */
  tier?: number;
  /** 结构化 GHS 危险码（v2.0.0） */
  ghsCodes?: string[];
  /** 脂水分配系数 XLogP（v2.0.0） */
  xlogp?: number;
}

const VALID_CATEGORIES = new Set<string>(SUBSTANCE_CATEGORIES);

const TRUE_INORGANIC_ACID_BASE_ZH_RE =
  /^(?:浓|稀|无水|发烟)?(?:硫酸|盐酸|氯化氢|硝酸|磷酸|亚磷酸|次磷酸|偏磷酸|焦磷酸|氢氟酸|氟化氢|氢溴酸|溴化氢|氢碘酸|碘化氢|高氯酸|氯酸|亚氯酸|次氯酸|亚硫酸|碳酸|硅酸|原硅酸|偏硅酸|硼酸|氢氰酸|氢硫酸|氰酸|硫氰酸|铬酸|重铬酸|高锰酸|锰酸|氢叠氮酸|氟硼酸|六氟磷酸|氯磺酸|氨基磺酸|氢氧化[钠钾锂钙镁钡铝铁铜锌银铵锰钴镍铬铅锡铋锶铯铷]|氨水|液氨|一水合氨)$/;

const TRUE_INORGANIC_ACID_BASE_EN_RE =
  /^(?:concentrated\s+|dilute\s+|fuming\s+)?(?:sulfuric|sulphuric|hydrochloric|nitric|phosphoric|phosphorous|hypophosphorous|pyrophosphoric|hydrofluoric|hydrobromic|hydroiodic|perchloric|chloric|chlorous|hypochlorous|sulfurous|carbonic|silicic|boric|hydrocyanic|hydrosulfuric|chromic|permanganic|sulfamic|chlorosulfonic)\s+acid$|^(?:sodium|potassium|lithium|calcium|magnesium|barium|aluminum|aluminium|iron|copper|zinc|silver|ammonium)\s+(?:\([IVX]+\)\s+)?hydroxide$|^ammonia(?:\s+solution)?$/i;

const COMMON_ORGANIC_ACID_BASE_ZH_RE =
  /^(?:冰?醋酸|乙酸|甲酸|蚁酸|丙酸|丁酸|草酸|乙二酸|柠檬酸|酒石酸|苹果酸|琥珀酸|丁二酸|马来酸|富马酸|苯甲酸|水杨酸|三氟乙酸|三氯乙酸|对甲苯磺酸|甲磺酸|三氟甲磺酸|樟脑磺酸|氨基磺酸|抗坏血酸|维生素C|三乙胺|二乙胺|乙二胺|二异丙胺|二异丙基乙胺|DIPEA|吡啶|2,6-二甲基吡啶|DMAP|4-二甲氨基吡啶|DBU|DBN|DABCO|咪唑|哌啶|吡咯烷|吗啉|苯胺|乙醇钠|甲醇钠|叔丁醇钾|叔丁醇钠|二异丙基氨基锂|LDA|双\(三甲基硅基\)氨基锂|LiHMDS|NaHMDS|KHMDS)$/i;

const COMMON_ORGANIC_ACID_BASE_EN_RE =
  /^(?:acetic|formic|oxalic|citric|tartaric|malic|succinic|maleic|fumaric|benzoic|salicylic|trifluoroacetic|trichloroacetic|p-toluenesulfonic|methanesulfonic|trifluoromethanesulfonic|propionic|butyric)\s+acid$|^(?:triethylamine|diethylamine|diisopropylamine|diisopropylethylamine|pyridine|imidazole|piperidine|pyrrolidine|morpholine|aniline|sodium\s+methoxide|sodium\s+ethoxide|potassium\s+tert-butoxide|sodium\s+tert-butoxide|lithium\s+diisopropylamide|DMAP|DBU|DBN|DIPEA|LDA|TFA|TsOH)$/i;

const INORGANIC_SALT_OR_OXIDE_ZH_RE =
  /^(?:无水|一水合?|二水合?|三水合?|四水合?|五水合?|六水合?|七水合?|十水合?|十二水合?)?(?:(?:硫代|焦|偏|过|高|亚|次|重|碱式|酸式)?(?:硫酸|硝酸|亚硝酸|磷酸|磷酸氢|磷酸二氢|碳酸|碳酸氢|亚硫酸|亚硫酸氢|氯酸|高氯酸|次氯酸|溴酸|碘酸|高碘酸|硅酸|硼酸|铬酸|重铬酸|高锰酸|锰酸|硫氰酸|氰酸|氟硼酸|六氟磷酸)|(?:氯化|溴化|碘化|氟化|氧化|过氧化|超氧化|硫化|氢硫化|氮化|磷化|碳化|氰化))[钠钾锂钙镁钡铝铁铜锌银铵锰钴镍铬铅锡汞铋锶铯铷]+(?:[（(][IVX]+[）)])?$/;

const GAS_FORMULA_RE =
  /^(H2|He|N2|O2|F2|Ne|Cl2|Ar|Kr|Xe|O3|CO|CO2|NO|NO2|N2O|SO2|H2S|NH3|CH4|C2H6|C2H4|C2H2|C3H8|C3H6|C4H10|PH3|SiH4|B2H6|SF6|BF3|COCl2)$/i;

const GAS_NAME_ZH_RE =
  /^(?:氢气|氦气|氮气|氧气|氟气|氖气|氯气|氩气|氪气|氙气|臭氧|一氧化碳|二氧化碳|一氧化氮|二氧化氮|一氧化二氮|笑气|二氧化硫|硫化氢|氨气|甲烷|乙烷|乙烯|乙炔|丙烷|丙烯|丁烷|光气|磷化氢|硅烷|乙硼烷|六氟化硫)$/;

const PURE_ELEMENT_FORMULA_RE =
  /^(?:H2|He|Li|Be|B|C|N2|O2|F2|Ne|Na|Mg|Al|Si|P|P4|S|S8|Cl2|Ar|K|Ca|Sc|Ti|V|Cr|Mn|Fe|Co|Ni|Cu|Zn|Ga|Ge|As|Se|Br2|Kr|Rb|Sr|Y|Zr|Nb|Mo|Tc|Ru|Rh|Pd|Ag|Cd|In|Sn|Sb|Te|I2|Xe|Cs|Ba|La|Ce|Pr|Nd|Pm|Sm|Eu|Gd|Tb|Dy|Ho|Er|Tm|Yb|Lu|Hf|Ta|W|Re|Os|Ir|Pt|Au|Hg|Tl|Pb|Bi|Po|At|Rn|Fr|Ra|Ac|Th|Pa|U|Np|Pu|Am|Cm|Bk|Cf|Es|Fm|Md|No|Lr|Rf|Db|Sg|Bh|Hs|Mt|Ds|Rg|Cn|Nh|Fl|Mc|Lv|Ts|Og)$/;

function normalizeSubstanceCategory(
  raw: string,
  hint?: { nameZh?: string; nameEn?: string; formula?: string }
): SubstanceCategory {
  const cleanZh = (hint?.nameZh || '').replace(/\s*[（(][^()（）]+[）)]\s*$/, '').trim();
  const cleanEn = (hint?.nameEn || '').replace(/\s*[（(][^()（）]+[）)]\s*$/, '').trim();
  const formulaPlain = (hint?.formula || '')
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (d) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(d)))
    .trim();

  if (formulaPlain === 'H2O' || /^(?:纯水|去离子水|蒸馏水|超纯水|重水|水)$/.test(cleanZh) || /^(?:water|deionized\s+water|distilled\s+water|heavy\s+water)$/i.test(cleanEn)) return '溶剂';

  // 1. 强化学分类优先：常见无机酸碱 + 常见有机酸碱统一归入「常见酸碱」
  if (
    TRUE_INORGANIC_ACID_BASE_ZH_RE.test(cleanZh) ||
    TRUE_INORGANIC_ACID_BASE_EN_RE.test(cleanEn) ||
    COMMON_ORGANIC_ACID_BASE_ZH_RE.test(cleanZh) ||
    COMMON_ORGANIC_ACID_BASE_EN_RE.test(cleanEn)
  ) {
    return '常见酸碱';
  }
  // 2. 常见气体优先归入「气体」
  if (GAS_FORMULA_RE.test(formulaPlain) || GAS_NAME_ZH_RE.test(cleanZh)) {
    return '气体';
  }
  // 3. 金属与非气态单质归入「单质」
  if (PURE_ELEMENT_FORMULA_RE.test(formulaPlain)) {
    return '单质';
  }
  // 4. 真正的无机盐与氧化物归入「盐与氧化物」
  if (INORGANIC_SALT_OR_OXIDE_ZH_RE.test(cleanZh)) {
    return '盐与氧化物';
  }
  // 防止多元素化合物（如 N₂O₃ / N₂O₄ / N₂O₅）沿用旧库误标的「单质」
  if (raw === '单质' && !isStrictElementalSubstance({ nameZh: cleanZh, nameEn: cleanEn, formula: formulaPlain })) {
    return /氧化|oxide|盐|酸|碱|氮|硫|磷|卤/i.test(`${cleanZh} ${cleanEn}`) ? '盐与氧化物' : '有机原料';
  }
  if (VALID_CATEGORIES.has(raw)) return raw as SubstanceCategory;
  switch (raw) {
    case '常用溶剂':
      return '溶剂';
    case '无机酸碱':
    case '有机酸碱与缩合剂':
      return '常见酸碱';
    case '单质与气体':
    case '气体与单质':
      return GAS_FORMULA_RE.test(formulaPlain) || GAS_NAME_ZH_RE.test(cleanZh) ? '气体' : '单质';
    case '无机盐与氧化物':
      return '盐与氧化物';
    case '氧化剂与还原剂':
      return '氧化与还原剂';
    case '催化配体与金属试剂':
      return '催化与金属试剂';
    case '有机原料与试剂':
    case '有机基础原料与中间体':
      return '有机原料';
    case '无机酸碱与基础原料': {
      if (GAS_FORMULA_RE.test(formulaPlain)) return '气体';
      if (PURE_ELEMENT_FORMULA_RE.test(formulaPlain)) return '单质';
      return '盐与氧化物';
    }
    default:
      return '有机原料';
  }
}

function cleanSubstanceDisplayNameZh(raw: string): string {
  const s = (raw || '').trim();
  if (!s || !/[\u4e00-\u9fa5]/.test(s)) return s;
  const m = s.match(/^(.*?)\s+[（(]([^()（）]+)[）)]\s*$/);
  if (!m) return s;
  const base = m[1].trim();
  return base === 'Selectfluor 氟化剂' ? 'Selectfluor' : base;
}

const SUBSCRIPT_TO_ASCII: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '+', '⁻': '-', '−': '-',
};

export function formulaToAsciiPlain(formula: string): string {
  return (formula || '').replace(/[₀₁₂₃₄₅₆₇₈₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻−]/g, (c) => SUBSCRIPT_TO_ASCII[c] ?? c).trim();
}

/** 常见 Hill 排序分子式 → 面向用户的常规化学式映射（原 Hill 式保留在 aliases 供检索） */
const CONVENTIONAL_FORMULA_BY_HILL: Record<string, string> = {
  H2O4S: 'H₂SO₄',
  H2O3S: 'H₂SO₃',
  CH2O3: 'H₂CO₃',
  O2S: 'SO₂',
  O3S: 'SO₃',
  CCl2O: 'COCl₂',
  H3O4P: 'H₃PO₄',
  H3O3P: 'H₃PO₃',
  H3O2P: 'H₃PO₂',
  ClHO4: 'HClO₄',
  ClHO3: 'HClO₃',
  ClHO2: 'HClO₂',
  ClHO: 'HClO',
  ClH: 'HCl',
  BrH: 'HBr',
  FH: 'HF',
  H3N: 'NH₃',
  H4N2: 'N₂H₄',
  HNaO: 'NaOH',
  HKO: 'KOH',
  HLiO: 'LiOH',
  CaH2O2: 'Ca(OH)₂',
  BaH2O2: 'Ba(OH)₂',
  H2MgO2: 'Mg(OH)₂',
  AlH3O3: 'Al(OH)₃',
  MnKO4: 'KMnO₄',
  Cr2K2O7: 'K₂Cr₂O₇',
  CHNaO3: 'NaHCO₃',
  CNa2O3: 'Na₂CO₃',
  CK2O3: 'K₂CO₃',
  CCaO3: 'CaCO₃',
  ClNa: 'NaCl',
  ClK: 'KCl',
  ClNaO: 'NaClO',
  ClKO3: 'KClO₃',
  Na2O4S: 'Na₂SO₄',
  K2O4S: 'K₂SO₄',
  CuO4S: 'CuSO₄',
  FeO4S: 'FeSO₄',
  Na2O3S2: 'Na₂S₂O₃',
  Na2O3S: 'Na₂SO₃',
  H2S: 'H₂S',
  H2O2: 'H₂O₂',
  NO2: 'NO₂',
  N2O: 'N₂O',
  HNO3: 'HNO₃',
  HNO2: 'HNO₂',
};

const CURATED_GAS_OVERRIDES_BY_CAS: Record<
  string,
  Partial<Pick<SubstanceEntry, 'nameZh' | 'nameEn' | 'formula' | 'ghsHazards' | 'safetyTips' | 'typicalUses' | 'aliases'>>
> = {
  '74-84-0': {
    nameZh: '乙烷',
    nameEn: 'Ethane',
    formula: 'C₂H₆',
    aliases: ['Ethane', 'C2H6', '二甲烷'],
    ghsHazards: ['极易燃气体', '高压气体', '高浓度窒息风险'],
    safetyTips:
      '极易燃气体（H220），与空气混合可形成爆炸性混合物（爆炸极限 3.0%–12.4%）；高浓度可置换氧气导致单纯性窒息（高浓度下部分供应商亦标注 H336 嗜睡/眩晕）。钢瓶内为加压气体（H280），深冷液化储运时需防低温冻伤（H281：含冷冻气体；可能造成低温灼伤或损伤）。远离火源、静电与强氧化剂。',
    typicalUses:
      '天然气与页岩气的重要组分；石化工业蒸汽裂解制备乙烯（C₂H₄）的核心原料；深冷系统低温制冷剂（R-170）。',
  },
  '106-97-8': {
    nameZh: '正丁烷',
    nameEn: 'n-Butane',
    formula: 'C₄H₁₀',
    aliases: ['丁烷', 'Butane', 'n-Butane', 'C4H10', 'R-600'],
    ghsHazards: ['极易燃气体', '高压气体', '高浓度窒息风险'],
    safetyTips:
      '极易燃气体（H220），密度大于空气，泄漏易在低洼处积聚并引发回火爆炸（爆炸极限 1.8%–8.4%）；高浓度具单纯性窒息与轻度中枢麻醉风险。注：纯净正丁烷本身不归为致突变/致癌物；仅当工业级烃类气体含 ≥ 0.1%（w/w）1,3-丁二烯杂质时，按 EU CLP 规则才触发致突变/致癌性（Muta. 1B / Carc. 1A）警示。',
    typicalUses:
      '液化石油气（LPG）与打火机/便携炉燃料；催化脱氢制 1,3-丁二烯与顺丁烯二酸酐的化工原料；气雾剂推进剂与环保制冷剂（R-600）。',
  },
  '74-82-8': {
    ghsHazards: ['极易燃气体', '高压气体', '高浓度窒息风险'],
  },
  '74-98-6': {
    ghsHazards: ['极易燃气体', '高压气体', '高浓度窒息风险'],
  },
  '115-07-1': {
    ghsHazards: ['极易燃气体', '高压气体', '高浓度窒息风险'],
  },
};

const RAW_STUB_USES_RE =
  /^(?:chemical\s+compound|organic\s+compound|inorganic\s+compound|化合物\s*[（(]Wikidata[\s\S]*$|离线开源化学物质库收录词条[\s\S]*$|开源化学库自动收录词条[\s\S]*$)/i;

/** 判断条目是否为自动导入的未润色占位词条（不应标注「精选」） */
export function isAutoImportedSubstanceStub(entry: {
  typicalUses?: string;
  dataSource?: string;
  tier?: number;
}): boolean {
  if ((entry.tier ?? 0) > 0) return true;
  const uses = (entry.typicalUses || '').trim();
  if (!uses) return true;
  if (RAW_STUB_USES_RE.test(uses)) return true;
  if (/Wikidata\s+Q\d+\s*\/\s*PubChem\s+CID\s+\d+/i.test(uses)) return true;
  return false;
}

function normalizeDisplayFormula(formula: string, nameZh?: string): string {
  const plain = formulaToAsciiPlain(formula);
  if (!plain) return formula || '';
  if (plain === 'CH2O2' && /甲酸|蚁酸/.test(nameZh || '')) return 'HCOOH';
  if (plain === 'C2H4O2' && /乙酸|醋酸/.test(nameZh || '')) return 'CH₃COOH';
  return CONVENTIONAL_FORMULA_BY_HILL[plain] ?? formula;
}

function normalizeGhsHazards(
  hazards: string[],
  category: SubstanceCategory,
  ghsCodes?: string[],
  safetyTips?: string
): string[] {
  const rawCodes: string[] = Array.isArray(ghsCodes)
    ? ghsCodes
    : typeof ghsCodes === 'string'
      ? (ghsCodes as string).split(/[;,|\s]+/)
      : [];
  const codes = new Set(rawCodes.map((c) => String(c).trim().toUpperCase()).filter(Boolean));
  const tipsText = safetyTips || '';
  const hasExplicitCodes = codes.size > 0;
  const hasIrritationCode =
    codes.has('H315') ||
    codes.has('H317') ||
    codes.has('H319') ||
    codes.has('H335') ||
    /\bH31[579]\b|\bH335\b/.test(tipsText);

  const mapped: string[] = [];
  for (const raw of hazards) {
    let h = (raw || '').trim();
    if (!h) continue;
    // 统一极易燃气体词表
    if (h === '极度易燃易爆气体' || h === '极度易燃气体') {
      h = '极易燃气体';
    } else if (h === '极易燃' && (category === '气体' || codes.has('H220'))) {
      h = '极易燃气体';
    }
    // 若仅有 H220/H280/H281/H336 而无皮肤/眼/呼吸道刺激 H 码，剔除由 GHS07 误映射的「刺激性」
    if (h === '刺激性' && hasExplicitCodes && !hasIrritationCode) {
      continue;
    }
    if (!mapped.includes(h)) mapped.push(h);
  }

  // 去重弱一级「易燃」标签（当已有极易燃/高度易燃时）
  const hasStrongFlammable = mapped.some((h) => /极易燃|高度易燃/.test(h));
  const deduped = hasStrongFlammable ? mapped.filter((h) => h !== '易燃') : mapped;
  return deduped;
}

function sanitizeSubstanceEntry<T extends SubstanceEntry & { ghsCodes?: string[]; dataSource?: string; tier?: number }>(
  entry: T
): T {
  const cleanZh = cleanSubstanceDisplayNameZh(entry.nameZh || entry.nameEn);
  const category = normalizeSubstanceCategory(entry.category, {
    nameZh: cleanZh,
    nameEn: entry.nameEn,
    formula: entry.formula,
  });
  const casKey = (entry.cas || '').trim();
  const override = casKey ? CURATED_GAS_OVERRIDES_BY_CAS[casKey] : undefined;

  const origFormula = entry.formula || '';
  const displayFormula = override?.formula ?? normalizeDisplayFormula(origFormula, override?.nameZh ?? cleanZh);
  const baseAliases = Array.isArray(entry.aliases) ? entry.aliases.slice() : [];
  if (override?.aliases) {
    for (const al of override.aliases) {
      if (!baseAliases.includes(al)) baseAliases.push(al);
    }
  }
  // 保留原 Hill 分子式到 aliases，确保搜索 Hill 式仍能命中
  const origPlain = formulaToAsciiPlain(origFormula);
  if (origPlain && origPlain !== formulaToAsciiPlain(displayFormula) && !baseAliases.includes(origPlain)) {
    baseAliases.push(origPlain);
  }

  const rawUses = (override?.typicalUses ?? entry.typicalUses ?? '').trim();
  const cleanedUses =
    RAW_STUB_USES_RE.test(rawUses) || /Wikidata\s+Q\d+\s*\/\s*PubChem\s+CID\s+\d+/i.test(rawUses)
      ? '开源化学库自动收录词条（暂无手工整理用途说明，可结合分子式与理化参数使用）。'
      : rawUses;

  const rawSafety = (override?.safetyTips ?? entry.safetyTips ?? '')
    .replace(/H281[:：][^。；;]*低温灼伤[^。；;]*/g, 'H281：含冷冻气体；可能造成低温灼伤或损伤');

  const ghsHazards = normalizeGhsHazards(
    override?.ghsHazards ?? (Array.isArray(entry.ghsHazards) ? entry.ghsHazards : []),
    category,
    entry.ghsCodes,
    rawSafety
  );

  return {
    ...entry,
    nameZh: override?.nameZh ?? cleanZh,
    nameEn: override?.nameEn ?? (entry.nameEn || cleanZh),
    aliases: baseAliases,
    category,
    formula: displayFormula,
    ghsHazards,
    safetyTips: rawSafety,
    typicalUses: cleanedUses,
  };
}

function sqliteRowToEntry(row: SqliteSubstanceRow): SubstanceEntryWithSource {
  const cleanZh = cleanSubstanceDisplayNameZh(row.nameZh || row.nameEn);
  return sanitizeSubstanceEntry({
    id: row.id,
    nameZh: cleanZh,
    nameEn: row.nameEn || cleanZh,
    aliases: Array.isArray(row.aliases) ? row.aliases : [],
    cas: row.cas || '',
    category: normalizeSubstanceCategory(row.category, {
      nameZh: row.nameZh,
      nameEn: row.nameEn,
      formula: row.formula,
    }),
    formula: row.formula || '',
    mw: Number.isFinite(row.mw) ? row.mw : 0,
    smiles: row.smiles || '',
    mpC: row.mpC || '—',
    bpC: row.bpC || '—',
    density: row.density || '—',
    ...(row.pka ? { pka: row.pka } : {}),
    solubility: row.solubility || '—',
    ghsHazards: Array.isArray(row.ghsHazards) ? row.ghsHazards : [],
    ...(Array.isArray(row.ghsCodes) && row.ghsCodes.length > 0 ? { ghsCodes: row.ghsCodes } : {}),
    ...(typeof row.xlogp === 'number' && Number.isFinite(row.xlogp) ? { xlogp: row.xlogp } : {}),
    safetyTips:
      row.safetyTips ||
      '开源化学库离线词条（不含完整实验室操作规程，实际操作前请查阅化学品 SDS）。',
    typicalUses:
      row.typicalUses ||
      `离线开源化学物质库收录词条${row.dataSource ? `（${row.dataSource}）` : ''}。`,
    source: 'sqlite',
    dataSource: row.dataSource,
    tier: row.tier,
  });
}

export async function getSqliteKbStats(): Promise<KbSqliteStats> {
  return getKbSqliteStats();
}

export async function searchSqliteSubstances(
  query: string,
  category?: SubstanceCategory | 'all',
  limit = 60,
  tierMode: KbTierSearchMode = 'tier0_first'
): Promise<SubstanceEntryWithSource[]> {
  // SQLite 离线库可能仍使用旧版分类名，故按 'all' 查回后统一经 normalizeSubstanceCategory 归一化再筛选
  const fetchLimit = category && category !== 'all' ? Math.max(limit * 3, 180) : limit;
  const rows = await searchKbSqlite(query, 'all', fetchLimit, tierMode);
  const mapped = rows.map(sqliteRowToEntry);
  if (category && category !== 'all') {
    return mapped.filter((e) => e.category === category).slice(0, limit);
  }
  return mapped.slice(0, limit);
}

export async function searchSubstancesMerged(
  query: string,
  category?: SubstanceCategory | 'all',
  limit = 60
): Promise<SubstanceEntryWithSource[]> {
  const local = searchLocalSubstances(query, category);
  const sqlite = await searchSqliteSubstances(query, category, limit);
  if (sqlite.length === 0) return local;

  const seenIds = new Set<string>(local.map((x) => x.id));
  const seenCas = new Set<string>(
    local.map((x) => x.cas.trim().toLowerCase()).filter((c) => c.length > 0)
  );
  const merged = [...local];
  for (const row of sqlite) {
    const casKey = row.cas.trim().toLowerCase();
    if (seenIds.has(row.id) || (casKey && seenCas.has(casKey))) continue;
    seenIds.add(row.id);
    if (casKey) seenCas.add(casKey);
    merged.push(row);
  }
  return merged;
}

const PUBCHEM_BASE = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
const PUBCHEM_VIEW_BASE = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug_view';

const GHS_PICTOGRAM_ZH: Record<string, string> = {
  Flammable: '易燃',
  'Acute Toxic': '急性毒性',
  Corrosive: '腐蚀性',
  'Health Hazard': '健康危害',
  Irritant: '刺激性',
  'Environmental Hazard': '环境危害',
  Oxidizer: '氧化性',
  Explosive: '爆炸性',
  'Compressed Gas': '高压气体',
};

/** 尽最大努力从 PubChem PUG-View 提取 GHS 象形图与 H 语句（3.5s 超时，不影响主查询） */
async function fetchPubChemGhsSummary(
  cid: number
): Promise<{ hazards: string[]; statements: string[] }> {
  const url = `${PUBCHEM_VIEW_BASE}/data/compound/${cid}/JSON?heading=GHS+Classification`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
  try {
    const resp = await fetch(url, controller ? { signal: controller.signal } : undefined);
    if (!resp.ok) return { hazards: [], statements: [] };
    const json = (await resp.json()) as unknown;
    const hazards = new Set<string>();
    const statements = new Set<string>();

    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      const rec = node as Record<string, unknown>;
      if (typeof rec.Extra === 'string') {
        const mapped = GHS_PICTOGRAM_ZH[rec.Extra.trim()];
        if (mapped) hazards.add(mapped);
      }
      if (typeof rec.String === 'string') {
        const s = rec.String.trim();
        if (/^H[234]\d{2}\b/.test(s) && statements.size < 4) {
          statements.add(s);
        }
      }
      for (const v of Object.values(rec)) {
        if (v && typeof v === 'object') walk(v);
      }
    };
    walk(json);
    return {
      hazards: Array.from(hazards),
      statements: Array.from(statements),
    };
  } catch {
    return { hazards: [], statements: [] };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 把 PubChem 的 property 结果转换成统一的 SubstanceEntry */
function pubchemToEntry(prop: Record<string, unknown>, query: string): SubstanceEntryWithSource | null {
  const cid = Number(prop.CID);
  const formula = String(prop.MolecularFormula ?? '').trim();
  if (!Number.isFinite(cid) || !formula) return null;
  const smiles = String(
    prop.IsomericSMILES ?? prop.SMILES ?? prop.CanonicalSMILES ?? prop.ConnectivitySMILES ?? ''
  ).trim();
  const iupac = String(prop.IUPACName ?? '').trim();
  const mw = Number(prop.MolecularWeight ?? 0);
  const title = iupac || query;
  return {
    id: `pubchem-${cid}`,
    nameZh: query,
    nameEn: iupac || query,
    aliases: [`CID ${cid}`, ...(iupac && iupac !== query ? [iupac] : [])],
    cas: '',
    category: '药物与天然产物',
    formula,
    mw: Number.isFinite(mw) ? mw : 0,
    smiles,
    mpC: '—',
    bpC: '—',
    density: '—',
    solubility: '—',
    ghsHazards: [],
    safetyTips: '在线结果：PubChem 未返回 GHS 分类条目，使用前请查阅官方 SDS。',
    typicalUses: `PubChem 在线检索结果（CID ${cid}）${title ? ` · ${title}` : ''}`,
    source: 'pubchem',
    cid,
    dataSource: `PubChem CID ${cid}`,
  };
}

const PUBCHEM_CACHE = new Map<string, SubstanceEntryWithSource | null>();
const PUBCHEM_TIMEOUT_MS = 8000;

/**
 * 若输入含中文且 PubChem 英文名接口未命中，自动通过 Wikidata CORS API (wbsearchentities + wbgetentities)
 * 将中文化学名翻译为英文名 / CAS / SMILES，再回查 PubChem 物性与 GHS。
 */
async function resolveChineseViaWikidata(
  zhQuery: string
): Promise<{ enName?: string; cas?: string; smiles?: string; desc?: string } | null> {
  if (!/[\u4e00-\u9fff]/.test(zhQuery)) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
  try {
    const searchUrl =
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(zhQuery)}` +
      '&language=zh&uselang=zh&format=json&origin=*&limit=4';
    const sResp = await fetch(searchUrl, controller ? { signal: controller.signal } : undefined);
    if (!sResp.ok) return null;
    const sJson = (await sResp.json()) as { search?: Array<{ id?: string; description?: string }> };
    const ids = (sJson.search ?? []).map((x) => x.id).filter((id): id is string => Boolean(id));
    if (ids.length === 0) return null;

    const entUrl =
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}` +
      '&props=labels|claims|descriptions&languages=en|zh&format=json&origin=*';
    const eResp = await fetch(entUrl, controller ? { signal: controller.signal } : undefined);
    if (!eResp.ok) return null;
    const eJson = (await eResp.json()) as {
      entities?: Record<
        string,
        {
          labels?: { en?: { value?: string }; zh?: { value?: string } };
          descriptions?: { zh?: { value?: string }; en?: { value?: string } };
          claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>>;
        }
      >;
    };
    for (const id of ids) {
      const ent = eJson.entities?.[id];
      if (!ent) continue;
      const casVal = ent.claims?.P231?.[0]?.mainsnak?.datavalue?.value;
      const smilesVal = ent.claims?.P233?.[0]?.mainsnak?.datavalue?.value;
      const enVal = ent.labels?.en?.value;
      if (typeof smilesVal === 'string' || typeof casVal === 'string') {
        return {
          enName: typeof enVal === 'string' ? enVal : undefined,
          cas: typeof casVal === 'string' ? casVal : undefined,
          smiles: typeof smilesVal === 'string' ? smilesVal : undefined,
          desc: ent.descriptions?.zh?.value || ent.descriptions?.en?.value,
        };
      }
    }
    const firstEnt = eJson.entities?.[ids[0]];
    if (firstEnt?.labels?.en?.value) {
      return { enName: firstEnt.labels.en.value };
    }
    return null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchPubChemPropertyByName(
  name: string,
  signal?: AbortSignal
): Promise<Record<string, unknown> | null> {
  const url =
    `${PUBCHEM_BASE}/compound/name/${encodeURIComponent(name)}` +
    '/property/MolecularFormula,MolecularWeight,IUPACName,IsomericSMILES,SMILES,ConnectivitySMILES/JSON';
  const resp = await fetch(url, signal ? { signal } : undefined);
  if (!resp.ok) return null;
  const data = (await resp.json()) as {
    PropertyTable?: { Properties?: Array<Record<string, unknown>> };
  };
  const props = data.PropertyTable?.Properties;
  return props && props.length > 0 ? props[0] : null;
}

/**
 * 在线检索 PubChem（PUG REST 物性 + PUG-View GHS 安全摘要；中文名自动经 Wikidata 映射为英文名/CAS/SMILES）。
 * 命中返回条目，未命中/超时/离线返回 null。结果按 query 缓存。
 */
export async function lookupPubChem(query: string): Promise<SubstanceEntryWithSource | null> {
  const q = query.trim();
  if (!q) return null;
  const key = q.toLowerCase();
  if (PUBCHEM_CACHE.has(key)) return PUBCHEM_CACHE.get(key) ?? null;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), PUBCHEM_TIMEOUT_MS) : null;
  try {
    let prop: Record<string, unknown> | null = null;
    let wdHint: { enName?: string; cas?: string; smiles?: string; desc?: string } | null = null;

    // 若为纯中文词条，先经 Wikidata 翻译为英文名/CAS 再查 PubChem（避免 PubChem 404）
    if (/[\u4e00-\u9fff]/.test(q)) {
      wdHint = await resolveChineseViaWikidata(q);
      for (const cand of [wdHint?.cas, wdHint?.enName].filter((s): s is string => Boolean(s))) {
        prop = await fetchPubChemPropertyByName(cand, controller?.signal);
        if (prop) break;
      }
    } else {
      prop = await fetchPubChemPropertyByName(q, controller?.signal);
    }

    let entry = prop ? pubchemToEntry(prop, q) : null;
    if (entry && wdHint) {
      if (wdHint.cas && !entry.cas) entry.cas = wdHint.cas;
      if (wdHint.enName) entry.nameEn = wdHint.enName;
      if (wdHint.desc) entry.typicalUses = `${wdHint.desc}（${entry.typicalUses}）`;
    } else if (!entry && wdHint?.smiles) {
      entry = {
        id: `wikidata-online-${encodeURIComponent(q)}`,
        nameZh: q,
        nameEn: wdHint.enName || q,
        aliases: wdHint.enName ? [wdHint.enName] : [],
        cas: wdHint.cas || '',
        category: '有机原料',
        formula: '',
        mw: 0,
        smiles: wdHint.smiles,
        mpC: '—',
        bpC: '—',
        density: '—',
        solubility: '—',
        ghsHazards: [],
        safetyTips: 'Wikidata 在线检索结果，操作前请查阅官方 SDS。',
        typicalUses: wdHint.desc || 'Wikidata 在线开源化学词条',
        source: 'pubchem',
        dataSource: 'Wikidata Online',
      };
    }

    if (entry?.cid) {
      const ghs = await fetchPubChemGhsSummary(entry.cid);
      if (ghs.hazards.length > 0) {
        entry.ghsHazards = ghs.hazards;
      }
      if (ghs.statements.length > 0) {
        entry.safetyTips = `PubChem GHS 危险声明：${ghs.statements.join('；')}（仍须核对官方 SDS）。`;
      } else if (ghs.hazards.length > 0) {
        entry.safetyTips = `PubChem GHS 象形图：${ghs.hazards.join('、')}（完整防护措施请查阅官方 SDS）。`;
      }
    }
    PUBCHEM_CACHE.set(key, entry);
    return entry;
  } catch {
    // 网络不可用/超时：不长期毒化缓存，允许后续重试
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 本地检索结果（带来源标记，可选 limit 避免大库全量克隆） */
export function searchLocalSubstances(
  query: string,
  category?: SubstanceCategory | 'all',
  limit?: number
): SubstanceEntryWithSource[] {
  const customIds = extraSubstances.length > 0 ? new Set(extraSubstances.map((s) => s.id)) : null;
  const base = searchSubstances(query, category, limit).map((s) => ({
    ...s,
    source: customIds && customIds.has(s.id) ? ('custom' as const) : ('builtin' as const),
    tier: 0,
  }));
  const allowAllotrope = !category || category === 'all' || category === '单质' || category === '有机原料';
  if (!allowAllotrope || !query.trim()) return base;
  const speciesEntries: SubstanceEntryWithSource[] = searchSpeciesRegistry(query).map((sp) => ({
    id: `species:${sp.speciesId}`,
    nameZh: sp.nameZh,
    nameEn: sp.nameEn,
    aliases: [...sp.aliases, ...(sp.casAliases ?? [])],
    cas: sp.casPrimary ?? '',
    category: sp.structureKind === 'polymer' ? '有机原料' : '单质',
    formula: sp.formulaDisplay,
    mw: sp.mw,
    smiles: sp.smiles,
    mpC: sp.mpC !== undefined && sp.mpC !== null ? `${sp.mpC} °C` : '—',
    bpC: sp.bpC !== undefined && sp.bpC !== null ? `${sp.bpC} °C` : '—',
    density: '—',
    solubility: '—',
    structureKind: sp.structureKind,
    formulaUnit: sp.formulaUnit,
    phaseAtSTP: sp.phaseAtSTP,
    allotrope: sp.allotrope,
    ghsHazards: [],
    safetyTips: sp.notes || '同素异形体/晶型条目（Carbene Species Registry）；结构类型与相态按物种记录区分。',
    typicalUses: sp.typicalUses || '同素异形体/晶型物种条目。',
    source: 'builtin',
    dataSource: 'Carbene Species Registry',
    tier: 0,
  }));
  const seenIds = new Set<string>();
  const seenCas = new Set<string>();
  const merged: SubstanceEntryWithSource[] = [];
  for (const e of [...speciesEntries, ...base]) {
    const casKey = (e.cas || '').trim().toLowerCase();
    if (seenIds.has(e.id) || (casKey && seenCas.has(casKey))) continue;
    seenIds.add(e.id);
    if (casKey) seenCas.add(casKey);
    merged.push(e);
    if (limit && limit > 0 && merged.length >= limit) break;
  }
  return merged;
}
