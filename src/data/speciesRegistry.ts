/**
 * 同素异形体 / 晶型物种注册表（Species Registry）
 * - speciesId 是稳定主键；CAS、名称、分子式均为别名/属性，不作为唯一身份
 * - 通用元素 CAS/名称默认映射到指定物种（S → α-S8、P → 红磷、C → 无定形碳）
 * - 分子型同素异形体保留真实分子结构 SMILES；网络/无定形型使用元素单元图，并带 structureKind 标记
 */
export type AllotropeStructureKind = 'molecular' | 'covalent_network' | 'amorphous' | 'polyatomic' | 'polymer';
export type AllotropePhase = 's' | 'l' | 'g';

export interface AllotropeSpecies {
  speciesId: string;
  nameZh: string;
  nameEn: string;
  commonNameZh?: string;
  aliases: string[];
  casPrimary?: string;
  casAliases?: string[];
  formulaDisplay: string;
  formulaUnit: string;
  elementCounts: Record<string, number>;
  smiles: string;
  structureKind: AllotropeStructureKind;
  allotrope?: string;
  polymorph?: string;
  phaseAtSTP: AllotropePhase;
  mpC?: number | null;
  bpC?: number | null;
  mw: number;
  thermoKey?: string;
  parentElement: string;
  notes?: string;
  typicalUses?: string;
}

export interface SpeciesCardMeta {
  speciesId: string;
  nameZh: string;
  nameEn: string;
  commonNameZh?: string;
  cas?: string;
  allotrope?: string;
  structureKind?: AllotropeStructureKind;
  formulaUnit?: string;
  phaseAtSTP?: AllotropePhase;
  thermoKey?: string;
}

export const ALLOTROPE_SPECIES: AllotropeSpecies[] = [
  {
    speciesId: 'O2',
    nameZh: '氧气',
    nameEn: 'dioxygen',
    commonNameZh: 'O₂',
    aliases: ['氧气', '氧', '氧分子', 'O2', 'dioxygen', 'oxygen', '7782-44-7'],
    casPrimary: '7782-44-7',
    formulaDisplay: 'O₂',
    formulaUnit: 'O2',
    elementCounts: { O: 2 },
    smiles: 'O=O',
    structureKind: 'molecular',
    allotrope: '氧气（双原子 O₂ 分子）',
    phaseAtSTP: 'g',
    mpC: -218.8,
    bpC: -183.0,
    mw: 31.999,
    thermoKey: 'O2',
    parentElement: 'O',
    notes: '双原子氧分子，常温常压下为气体；与臭氧 O₃ 为不同物种。',
    typicalUses: '氧化剂、燃烧支持、呼吸作用氧化剂。',
  },
  {
    speciesId: 'O3',
    nameZh: '臭氧',
    nameEn: 'ozone',
    commonNameZh: 'O₃',
    aliases: ['臭氧', 'O3', 'ozone', '10028-15-6'],
    casPrimary: '10028-15-6',
    formulaDisplay: 'O₃',
    formulaUnit: 'O3',
    elementCounts: { O: 3 },
    smiles: '[O-][O+]=O',
    structureKind: 'molecular',
    allotrope: '臭氧（O₃ 弯折分子）',
    phaseAtSTP: 'g',
    mpC: -192.5,
    bpC: -111.9,
    mw: 47.997,
    thermoKey: 'O3',
    parentElement: 'O',
    notes: '独立分子物种，强氧化性；不可与 O₂ 合并为同一卡片。',
    typicalUses: '强氧化剂、消毒、臭氧化反应。',
  },
  {
    speciesId: 'P4.white',
    nameZh: '白磷',
    nameEn: 'white phosphorus',
    commonNameZh: 'P₄（白磷/黄磷）',
    aliases: ['白磷', '黄磷', 'P4', 'white phosphorus', 'yellow phosphorus', '12185-10-3', '磷（白磷）'],
    casPrimary: '12185-10-3',
    formulaDisplay: 'P₄',
    formulaUnit: 'P4',
    elementCounts: { P: 4 },
    smiles: 'P12P3P1P23',
    structureKind: 'molecular',
    allotrope: '白磷（P₄ 正四面体）',
    phaseAtSTP: 's',
    mpC: 44.1,
    bpC: 280.0,
    mw: 123.895,
    thermoKey: 'P4.white',
    parentElement: 'P',
    notes: 'P₄ 分子四面体，黄色/白色蜡状固体，约 34 °C 自燃，剧毒；与红磷（聚合网络）完全不同。',
    typicalUses: '高活性磷源、燃烧弹/烟幕、有机磷合成原料。',
  },
  {
    speciesId: 'P.red',
    nameZh: '红磷',
    nameEn: 'red phosphorus',
    commonNameZh: 'P（红磷，聚合网络）',
    aliases: ['红磷', '赤磷', '磷', 'phosphorus', 'red phosphorus', '7723-14-0'],
    casPrimary: '7723-14-0',
    formulaDisplay: 'P',
    formulaUnit: 'P',
    elementCounts: { P: 1 },
    smiles: '[P]',
    structureKind: 'covalent_network',
    allotrope: '红磷（无定形/聚合 P 网络）',
    phaseAtSTP: 's',
    mw: 30.974,
    thermoKey: 'P.red',
    parentElement: 'P',
    notes: '通用 CAS 7723-14-0 常指红磷；聚合网络结构，非 P₄ 分子，常温空气中较稳定。',
    typicalUses: '安全火柴、阻燃剂、磷化物合成。',
  },
  {
    speciesId: 'S8.alpha',
    nameZh: '斜方硫（α-S₈）',
    nameEn: 'rhombic sulfur (α-S8)',
    commonNameZh: 'S₈（通用硫默认 α-S₈）',
    aliases: ['硫', '硫单质', '斜方硫', '斜方硫（α-S₈）', 'α-硫', 'α-S8', '环八硫', 'S8', 'sulfur', 'rhombic sulfur', '10544-50-0', '7704-34-9'],
    casPrimary: '10544-50-0',
    casAliases: ['7704-34-9'],
    formulaDisplay: 'S₈',
    formulaUnit: 'S8',
    elementCounts: { S: 8 },
    smiles: 'S1SSSSSSS1',
    structureKind: 'molecular',
    allotrope: '斜方硫 α-S₈（环八硫分子，常温稳定晶型）',
    phaseAtSTP: 's',
    mpC: 115.2,
    bpC: 444.6,
    mw: 256.52,
    thermoKey: 'S8.alpha',
    parentElement: 'S',
    notes: '常温常压最稳定晶型为斜方硫 α-S₈；通用硫 CAS 7704-34-9 默认映射为 α-S₈，1 mol S₈ = 8 mol S 原子。',
    typicalUses: '硫磺、硫酸/橡胶硫化原料、热力学标准态参考。',
  },
  {
    speciesId: 'C.graphite',
    nameZh: '石墨',
    nameEn: 'graphite',
    commonNameZh: 'C（石墨，sp² 层状网络）',
    aliases: ['石墨', '石墨晶型', 'graphite', '7782-42-5', '碳（石墨）'],
    casPrimary: '7782-42-5',
    formulaDisplay: 'C',
    formulaUnit: 'C',
    elementCounts: { C: 1 },
    smiles: '[C]',
    structureKind: 'covalent_network',
    allotrope: '石墨（sp² 层状碳网络，热力学标准态）',
    phaseAtSTP: 's',
    mw: 12.011,
    thermoKey: 'C.graphite',
    parentElement: 'C',
    notes: '碳的 sp² 层状石墨晶型，热力学标准态；与金刚石、C₆₀、无定形碳为不同物种卡片。',
    typicalUses: '电极、润滑剂、导电材料、铅笔芯。',
  },
  {
    speciesId: 'C.diamond',
    nameZh: '金刚石',
    nameEn: 'diamond',
    commonNameZh: 'C（金刚石，sp³ 碳网络）',
    aliases: ['金刚石', '钻石', 'diamond', '7782-40-3', '碳（金刚石）'],
    casPrimary: '7782-40-3',
    formulaDisplay: 'C',
    formulaUnit: 'C',
    elementCounts: { C: 1 },
    smiles: '[C]',
    structureKind: 'covalent_network',
    allotrope: '金刚石（sp³ 三维共价碳网络）',
    phaseAtSTP: 's',
    mw: 12.011,
    thermoKey: 'C.diamond',
    parentElement: 'C',
    notes: '碳的 sp³ 三维共价网络；与石墨晶型、热力学稳定性不同。',
    typicalUses: '超硬材料、磨具、光学窗口、宝石。',
  },
  {
    speciesId: 'C60',
    nameZh: '富勒烯 C₆₀',
    nameEn: 'fullerene C60',
    commonNameZh: 'C₆₀（Buckminsterfullerene）',
    aliases: ['富勒烯', '富勒烯 C₆₀', 'C60', 'fullerene', 'buckminsterfullerene', '99685-96-8', '碳（C60）'],
    casPrimary: '99685-96-8',
    formulaDisplay: 'C₆₀',
    formulaUnit: 'C60',
    elementCounts: { C: 60 },
    smiles: 'C12=C3C4=C5C6=C1C7=C8C9=C1C%10=C%11C(=C29)C3=C2C3=C4C4=C5C5=C9C6=C7C6=C7C8=C1C1=C8C%10=C%10C%11=C2C2=C3C3=C4C4=C5C5=C%11C%12=C(C6=C95)C7=C1C1=C%12C5=C%11C4=C3C3=C5C(=C81)C%10=C23',
    structureKind: 'molecular',
    allotrope: '富勒烯 C₆₀（截角二十面体分子）',
    phaseAtSTP: 's',
    mw: 720.66,
    thermoKey: 'C60',
    parentElement: 'C',
    notes: '截角二十面体 C₆₀ 分子，独立分子型碳同素异形体。',
    typicalUses: '纳米材料、导体/超导研究、电子受体。',
  },
  {
    speciesId: 'C.amorphous',
    nameZh: '无定形碳',
    nameEn: 'amorphous carbon',
    commonNameZh: 'C（无定形/通用碳）',
    aliases: ['碳', '碳单质', '无定形碳', 'carbon', 'amorphous carbon', '7440-44-0'],
    casPrimary: '7440-44-0',
    formulaDisplay: 'C',
    formulaUnit: 'C',
    elementCounts: { C: 1 },
    smiles: '[C]',
    structureKind: 'amorphous',
    allotrope: '无定形/未指定晶型碳',
    phaseAtSTP: 's',
    mw: 12.011,
    thermoKey: 'C.amorphous',
    parentElement: 'C',
    notes: '通用碳 CAS 7440-44-0；晶型未指定，石墨/金刚石/C₆₀ 为独立条目。',
    typicalUses: '吸附剂、填料、炭黑、无定形碳材料。',
  },
  {
    speciesId: 'polymer.polyacetylene',
    nameZh: '聚乙炔',
    nameEn: 'polyacetylene',
    commonNameZh: '导电共轭高聚物 (C₂H₂)ₙ',
    aliases: ['聚乙炔', 'polyacetylene', 'PA', '25067-58-7', '(C2H2)n'],
    casPrimary: '25067-58-7',
    formulaDisplay: '(C₂H₂)ₙ',
    formulaUnit: '(C₂H₂)ₙ',
    elementCounts: { C: 2, H: 2 },
    smiles: '*C=C*',
    structureKind: 'polymer',
    allotrope: '共轭导电高聚物重复单元 [-CH=CH-]ₙ',
    phaseAtSTP: 's',
    mw: 26.038,
    parentElement: 'C',
    notes: '重复单元 -CH=CH-，掺杂后具有金属级电导率（2000 年诺贝尔化学奖）。',
    typicalUses: '有机半导体、导电聚合物研究模型。',
  },
  {
    speciesId: 'polymer.polyethylene',
    nameZh: '聚乙烯',
    nameEn: 'polyethylene',
    commonNameZh: 'PE (C₂H₄)ₙ',
    aliases: ['聚乙烯', 'polyethylene', 'PE', 'HDPE', 'LDPE', '9002-88-4', '(C2H4)n'],
    casPrimary: '9002-88-4',
    formulaDisplay: '(C₂H₄)ₙ',
    formulaUnit: '(C₂H₄)ₙ',
    elementCounts: { C: 2, H: 4 },
    smiles: '*CC*',
    structureKind: 'polymer',
    allotrope: '热塑性高聚物重复单元 [-CH₂-CH₂-]ₙ',
    phaseAtSTP: 's',
    mw: 28.054,
    parentElement: 'C',
    notes: '最常见的通用聚烯烃，重复单元 -CH₂-CH₂-。',
    typicalUses: '包装薄膜、管材、化学耐腐蚀容器。',
  },
  {
    speciesId: 'polymer.polypropylene',
    nameZh: '聚丙烯',
    nameEn: 'polypropylene',
    commonNameZh: 'PP (C₃H₆)ₙ',
    aliases: ['聚丙烯', 'polypropylene', 'PP', '9003-07-0', '(C3H6)n'],
    casPrimary: '9003-07-0',
    formulaDisplay: '(C₃H₆)ₙ',
    formulaUnit: '(C₃H₆)ₙ',
    elementCounts: { C: 3, H: 6 },
    smiles: '*CC(C)*',
    structureKind: 'polymer',
    allotrope: '聚烯烃重复单元 [-CH₂-CH(CH₃)-]ₙ',
    phaseAtSTP: 's',
    mw: 42.081,
    parentElement: 'C',
    notes: '重复单元 -CH₂-CH(CH₃)-，耐热性与刚性优于聚乙烯。',
    typicalUses: '实验室离心管、移液枪头、工程塑料。',
  },
  {
    speciesId: 'polymer.polystyrene',
    nameZh: '聚苯乙烯',
    nameEn: 'polystyrene',
    commonNameZh: 'PS (C₈H₈)ₙ',
    aliases: ['聚苯乙烯', 'polystyrene', 'PS', '9003-53-6', '(C8H8)n'],
    casPrimary: '9003-53-6',
    formulaDisplay: '(C₈H₈)ₙ',
    formulaUnit: '(C₈H₈)ₙ',
    elementCounts: { C: 8, H: 8 },
    smiles: '*CC(c1ccccc1)*',
    structureKind: 'polymer',
    allotrope: '芳香乙烯基高聚物重复单元 [-CH₂-CH(Ph)-]ₙ',
    phaseAtSTP: 's',
    mw: 104.152,
    parentElement: 'C',
    notes: '重复单元 -CH₂-CH(C₆H₅)-。',
    typicalUses: '培养皿、光学塑料、泡沫保温材料。',
  },
  {
    speciesId: 'polymer.pvc',
    nameZh: '聚氯乙烯',
    nameEn: 'poly(vinyl chloride)',
    commonNameZh: 'PVC (C₂H₃Cl)ₙ',
    aliases: ['聚氯乙烯', 'polyvinyl chloride', 'poly(vinyl chloride)', 'PVC', '9002-86-2', '(C2H3Cl)n'],
    casPrimary: '9002-86-2',
    formulaDisplay: '(C₂H₃Cl)ₙ',
    formulaUnit: '(C₂H₃Cl)ₙ',
    elementCounts: { C: 2, H: 3, Cl: 1 },
    smiles: '*CC(Cl)*',
    structureKind: 'polymer',
    allotrope: '含氯乙烯基高聚物重复单元 [-CH₂-CHCl-]ₙ',
    phaseAtSTP: 's',
    mw: 62.498,
    parentElement: 'C',
    notes: '重复单元 -CH₂-CHCl-。',
    typicalUses: '耐酸碱管材、电线绝缘层、建筑型材。',
  },
  {
    speciesId: 'polymer.ptfe',
    nameZh: '聚四氟乙烯',
    nameEn: 'polytetrafluoroethylene',
    commonNameZh: 'PTFE / 特氟龙 (C₂F₄)ₙ',
    aliases: ['聚四氟乙烯', '特氟龙', '铁氟龙', 'polytetrafluoroethylene', 'PTFE', 'teflon', '9002-84-0', '(C2F4)n'],
    casPrimary: '9002-84-0',
    formulaDisplay: '(C₂F₄)ₙ',
    formulaUnit: '(C₂F₄)ₙ',
    elementCounts: { C: 2, F: 4 },
    smiles: '*C(F)(F)C(F)(F)*',
    structureKind: 'polymer',
    allotrope: '全氟高聚物重复单元 [-CF₂-CF₂-]ₙ',
    phaseAtSTP: 's',
    mw: 100.015,
    parentElement: 'C',
    notes: '极强 C–F 键赋予卓越化学惰性，耐王水与氢氟酸。',
    typicalUses: '反应釜内衬、磁力搅拌子、耐腐蚀密封垫片。',
  },
  {
    speciesId: 'polymer.pet',
    nameZh: '聚对苯二甲酸乙二醇酯',
    nameEn: 'poly(ethylene terephthalate)',
    commonNameZh: 'PET (C₁₀H₈O₄)ₙ',
    aliases: ['聚对苯二甲酸乙二醇酯', '涤纶', 'PET', 'polyethylene terephthalate', '25038-59-9', '(C10H8O4)n'],
    casPrimary: '25038-59-9',
    formulaDisplay: '(C₁₀H₈O₄)ₙ',
    formulaUnit: '(C₁₀H₈O₄)ₙ',
    elementCounts: { C: 10, H: 8, O: 4 },
    smiles: '*OCCOC(=O)c1ccc(C(=O)*)cc1',
    structureKind: 'polymer',
    allotrope: '缩聚聚酯重复单元 [-O-CH₂-CH₂-O-C(=O)-C₆H₄-C(=O)-]ₙ',
    phaseAtSTP: 's',
    mw: 192.17,
    parentElement: 'C',
    notes: '主链含酯键，强碱或高温水热可解聚为对苯二甲酸（盐）与乙二醇。',
    typicalUses: '饮料瓶、合成纤维（涤纶）、耐溶剂薄膜。',
  },
  {
    speciesId: 'polymer.nylon66',
    nameZh: '尼龙-6,6',
    nameEn: 'nylon-6,6',
    commonNameZh: 'PA66 (C₁₂H₂₂N₂O₂)ₙ',
    aliases: ['尼龙-6,6', '尼龙66', '聚己二酰己二胺', 'nylon-6,6', 'nylon 66', 'PA66', '32131-17-2', '(C12H22N2O2)n'],
    casPrimary: '32131-17-2',
    formulaDisplay: '(C₁₂H₂₂N₂O₂)ₙ',
    formulaUnit: '(C₁₂H₂₂N₂O₂)ₙ',
    elementCounts: { C: 12, H: 22, N: 2, O: 2 },
    smiles: '*NCCCCCCNC(=O)CCCCC(=O)*',
    structureKind: 'polymer',
    allotrope: '缩聚聚酰胺重复单元 [-NH-(CH₂)₆-NH-C(=O)-(CH₂)₄-C(=O)-]ₙ',
    phaseAtSTP: 's',
    mw: 226.32,
    parentElement: 'C',
    notes: '主链含酰胺键，分子间氢键赋予高强度；强酸强碱加热可水解为己二酸与己二胺。',
    typicalUses: '工程塑料齿轮、耐磨纤维、过滤膜。',
  },
  {
    speciesId: 'polymer.pva',
    nameZh: '聚乙烯醇',
    nameEn: 'poly(vinyl alcohol)',
    commonNameZh: 'PVA (C₂H₄O)ₙ',
    aliases: ['聚乙烯醇', 'PVA', 'polyvinyl alcohol', 'poly(vinyl alcohol)', '9002-89-5', '(C2H4O)n'],
    casPrimary: '9002-89-5',
    formulaDisplay: '(C₂H₄O)ₙ',
    formulaUnit: '(C₂H₄O)ₙ',
    elementCounts: { C: 2, H: 4, O: 1 },
    smiles: '*CC(O)*',
    structureKind: 'polymer',
    allotrope: '多羟基高聚物重复单元 [-CH₂-CH(OH)-]ₙ',
    phaseAtSTP: 's',
    mw: 44.05,
    parentElement: 'C',
    notes: '侧链富含羟基，可与羧酸/酸酐酯化改性；热水中可溶解形成胶体溶液。',
    typicalUses: '胶黏剂、水溶性包装膜、乳液稳定剂。',
  },
];

function normalizeAllotropeQuery(raw: string): string {
  let s = (raw ?? '').trim().toLowerCase();
  s = s
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (c) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(c)))
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)))
    .replace(/[\s()（）\[\]{}·・\-_.]/g, '');
  return s;
}

/** 按名称 / 别名 / CAS / speciesId / 明确分子式解析单个规范物种（顺序确定性） */
export function findSpeciesByQuery(query: string): AllotropeSpecies | null {
  const q = normalizeAllotropeQuery(query);
  if (!q) return null;
  const exactId = ALLOTROPE_SPECIES.find((sp) => normalizeAllotropeQuery(sp.speciesId) === q);
  if (exactId) return exactId;
  const casExact = ALLOTROPE_SPECIES.find(
    (sp) =>
      normalizeAllotropeQuery(sp.casPrimary ?? '') === q ||
      (sp.casAliases ?? []).some((c) => normalizeAllotropeQuery(c) === q)
  );
  if (casExact) return casExact;
  const aliasExact = ALLOTROPE_SPECIES.find((sp) =>
    [sp.nameZh, sp.nameEn, sp.commonNameZh ?? '', ...sp.aliases].some((a) => normalizeAllotropeQuery(a) === q)
  );
  if (aliasExact) return aliasExact;
  // 仅对明确分子式字符串做兜底；不把裸单字母 S/P/C 当元素卡片（可能与 SMILES 冲突）
  const formulaDefaults: Record<string, string> = {
    O2: 'O2',
    O3: 'O3',
    P4: 'P4.white',
    S8: 'S8.alpha',
    C60: 'C60',
  };
  const fid = formulaDefaults[q.toUpperCase()];
  return fid ? ALLOTROPE_SPECIES.find((sp) => sp.speciesId === fid) ?? null : null;
}

/** 搜索建议：返回所有匹配的同素异形体/晶型条目（例如“碳”返回石墨/金刚石/C60/无定形碳） */
export function searchSpeciesRegistry(query: string): AllotropeSpecies[] {
  const q = normalizeAllotropeQuery(query);
  if (!q) return [];
  return ALLOTROPE_SPECIES.filter((sp) => {
    const hay = [sp.speciesId, sp.nameZh, sp.nameEn, sp.commonNameZh ?? '', sp.casPrimary ?? '', ...(sp.casAliases ?? []), ...sp.aliases, sp.formulaDisplay, sp.formulaUnit]
      .map(normalizeAllotropeQuery)
      .join('|');
    return hay.includes(q);
  });
}

export function speciesToCardMeta(sp: AllotropeSpecies): SpeciesCardMeta {
  return {
    speciesId: sp.speciesId,
    nameZh: sp.nameZh,
    nameEn: sp.nameEn,
    commonNameZh: sp.commonNameZh,
    cas: sp.casPrimary,
    allotrope: sp.allotrope,
    structureKind: sp.structureKind,
    formulaUnit: sp.formulaUnit,
    phaseAtSTP: sp.phaseAtSTP,
    thermoKey: sp.thermoKey,
  };
}
