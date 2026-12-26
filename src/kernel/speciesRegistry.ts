/**
 * 同素异形体 / 晶型物种注册表（Species Registry）
 * - speciesId 是稳定主键；CAS、名称、分子式均为别名/属性，不作为唯一身份
 * - 通用元素 CAS/名称默认映射到指定物种（S → α-S8、P → 红磷、C → 无定形碳）
 * - 分子型同素异形体保留真实分子结构 SMILES；网络/无定形型使用元素单元图，并带 structureKind 标记
 */
export type AllotropeStructureKind = 'molecular' | 'covalent_network' | 'amorphous' | 'polyatomic';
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
