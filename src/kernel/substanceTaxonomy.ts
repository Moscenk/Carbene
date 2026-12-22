/**
 * Carbene 四维正交化学物质分类引擎（One Primary Structural Tree + Orthogonal Facets）
 *
 * 1. 红组 · 本体（严格互斥单主归属）：单质 | 无机物 | 有机物 | 混合物
 * 2. 蓝组 · 角色（可多选，允许为空）：溶剂 | 酸碱 | 氧化还原剂 | 催化剂 | 合成剂 | 基础原料 | 生物学
 * 3. 黑组 · 常温相态（298 K, 1 atm，可为空）：g | l | s | aq
 * 4. 二级标题：与当前筛选命中的物质集合动态取交集，避免出现 0 结果的废标签
 */

import type { SubstanceEntry } from './substanceEncyclopedia';

export type SubstanceDomain = '单质' | '无机物' | '有机物' | '混合物';

export type SubstanceRole =
  | '溶剂'
  | '酸碱'
  | '氧化还原剂'
  | '催化剂'
  | '合成剂'
  | '基础原料'
  | '生物学';

export type SubstanceState298K = 'g' | 'l' | 's' | 'aq';

export const SUBSTANCE_DOMAINS: SubstanceDomain[] = ['单质', '无机物', '有机物', '混合物'];

export const SUBSTANCE_ROLES: SubstanceRole[] = [
  '溶剂',
  '酸碱',
  '氧化还原剂',
  '催化剂',
  '合成剂',
  '基础原料',
  '生物学',
];

export const SUBSTANCE_STATES: Array<{ code: SubstanceState298K; label: string; title: string }> = [
  { code: 'g', label: 'g', title: '气态 (298 K, 1 atm)' },
  { code: 'l', label: 'l', title: '液态 (298 K, 1 atm)' },
  { code: 's', label: 's', title: '固态 (298 K, 1 atm)' },
  { code: 'aq', label: 'aq', title: '水溶液 (aqueous)' },
];

export const DOMAIN_SUBCATEGORIES: Record<SubstanceDomain, string[]> = {
  单质: ['金属', '非金属', '稀有气体'],
  无机物: [
    '氧化物与过氧化物',
    '无机酸',
    '无机碱',
    '无机盐',
    '配位化合物',
    '氢化物与非金属共价物',
  ],
  有机物: [
    '烃类',
    '卤代与硝基',
    '醇酚醚与硫化物',
    '醛酮醌',
    '羧酸及衍生物',
    '胺腈与含氮类',
    '杂环',
    '有机盐与金属有机',
  ],
  混合物: ['无机酸碱水溶液', '氧化与蚀刻液', '非水试剂溶液', '固体与气体混合物'],
};

export const ROLE_SUBCATEGORIES: Record<SubstanceRole, string[]> = {
  溶剂: ['极性质子', '极性非质子', '弱极性/非极性'],
  酸碱: ['强质子酸', '弱质子酸', '强质子碱', '弱质子碱', '路易斯酸碱'],
  氧化还原剂: ['强氧化剂', '温和氧化剂', '强还原剂', '温和还原剂'],
  催化剂: ['均相金属催化剂', '多相催化剂与载体', '有机与酸碱催化', '相转移催化剂', '配体'],
  合成剂: ['缩合偶联剂', '酰化/卤化活化剂', '金属有机亲核试剂', '保护基与脱保护剂', '干燥与脱水剂'],
  基础原料: ['大宗化工原料', '有机合成砌块', '高分子单体', '指示剂与染料'],
  生物学: ['小分子药物', '天然产物', '氨基酸与多肽', '糖类与核苷', '缓冲液与辅酶'],
};

export interface SubstanceTaxonomyMeta {
  domain: SubstanceDomain;
  domainSub: string;
  roles: SubstanceRole[];
  roleSubs: Partial<Record<SubstanceRole, string[]>>;
  state298K?: SubstanceState298K;
}

export interface SubstanceFilterState {
  domains: SubstanceDomain[];
  roles: SubstanceRole[];
  states: SubstanceState298K[];
  /** 已勾选的二级标题（格式："domain:xxx" 或 "role:xxx"） */
  subcategories: string[];
}

export interface DynamicSubcategoryChip {
  key: string;
  group: 'domain' | 'role';
  parent: string;
  label: string;
  count: number;
}

const SUBSCRIPT_MAP: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
};

const VALID_ELEMENTS = new Set([
  'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar',
  'K', 'Ca', 'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr',
  'Rb', 'Sr', 'Y', 'Zr', 'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn', 'Sb', 'Te', 'I', 'Xe',
  'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd', 'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb', 'Lu',
  'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg', 'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn',
  'Fr', 'Ra', 'Ac', 'Th', 'Pa', 'U', 'Np', 'Pu',
]);

const NOBLE_GASES = new Set(['He', 'Ne', 'Ar', 'Kr', 'Xe', 'Rn']);
const NONMETALS = new Set(['H', 'B', 'C', 'N', 'O', 'F', 'Si', 'P', 'S', 'Cl', 'As', 'Se', 'Br', 'Te', 'I', 'At']);
const METALS = new Set(
  Array.from(VALID_ELEMENTS).filter((el) => !NOBLE_GASES.has(el) && !NONMETALS.has(el))
);

const KNOWN_GAS_FORMULAS = new Set([
  'H2', 'He', 'N2', 'O2', 'F2', 'Ne', 'Cl2', 'Ar', 'Kr', 'Xe', 'O3',
  'CO', 'CO2', 'NO', 'NO2', 'N2O', 'N2O3', 'SO2', 'H2S', 'NH3',
  'HCl', 'ClH', 'HBr', 'BrH', 'HI', 'IH', 'HF', 'FH',
  'CH4', 'C2H6', 'C2H4', 'C2H2', 'C3H8', 'C3H6', 'C4H10', 'C4H8',
  'PH3', 'SiH4', 'B2H6', 'SF6', 'BF3', 'COCl2', 'CCl2O', 'CF4', 'CH3Cl', 'CH3F',
]);

const INORGANIC_CARBON_FORMULAS = new Set([
  'CO', 'CO2', 'CS2', 'COCl2', 'CCl2O', 'H2CO3', 'CH2O3', 'HCN', 'CHN', 'HSCN', 'CHNS', 'HOCN',
  'Na2CO3', 'CNa2O3', 'NaHCO3', 'CHNaO3', 'K2CO3', 'CK2O3', 'KHCO3', 'CHKO3', 'CaCO3', 'CCaO3',
  'BaCO3', 'MgCO3', 'Li2CO3', 'Cs2CO3', 'NH4HCO3', '(NH4)2CO3',
  'NaCN', 'CNaN', 'KCN', 'CKN', 'KSCN', 'CKNS', 'NaSCN', 'NH4SCN', 'CaC2', 'SiC', 'WC',
]);

export function normalizeAsciiFormula(formula: string): string {
  return (formula || '')
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (c) => SUBSCRIPT_MAP[c] ?? c)
    .replace(/\s+/g, '')
    .trim();
}

/** 从分子式中提取唯一元素符号列表（过滤电荷与括注） */
export function extractUniqueElements(formula: string): string[] {
  const plain = normalizeAsciiFormula(formula)
    .replace(/\(aq[^)]*\)/gi, '')
    .replace(/\(in[^)]*\)/gi, '')
    .replace(/[·•]\d*H2O/gi, 'H2O')
    .replace(/[⁺⁻+-]\d*/g, '');
  const found = new Set<string>();
  const re = /([A-Z][a-z]?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(plain)) !== null) {
    if (VALID_ELEMENTS.has(m[1])) {
      found.add(m[1]);
    }
  }
  return Array.from(found);
}

/** 判断是否为严格化学单质：分子式恰好含 1 种化学元素，且不是溶液/混合物/离子盐 */
export function isStrictElementalSubstance(entry: {
  nameZh?: string;
  nameEn?: string;
  formula?: string;
  smiles?: string;
}): boolean {
  const nameAll = `${entry.nameZh || ''} ${entry.nameEn || ''}`;
  if (/溶液|水溶液|混合物|王水|氨水|盐酸|双氧水|钯碳|Pd\/C|合金|石油醚|in\s+(?:hexane|thf|toluene|ether|water)|\(aq/i.test(nameAll)) {
    return false;
  }
  const elements = extractUniqueElements(entry.formula || '');
  if (elements.length === 1) {
    // 排除带明确电荷的单原子离子（如 Na+, Cl-）
    if (/[⁺⁻]/.test(entry.formula || '') || /[+-]$/.test((entry.formula || '').trim())) {
      return false;
    }
    return true;
  }
  return false;
}

function parseTempNumC(raw: string | undefined): number | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s || s === '—' || s === '-' || /分解|未知|N\/A/i.test(s)) return null;
  const m = s.match(/([+-]?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) ? v : null;
}

function inferState298K(entry: SubstanceEntry, domain: SubstanceDomain): SubstanceState298K | undefined {
  const nameAll = `${entry.nameZh} ${entry.nameEn} ${entry.formula}`;
  if (
    /\(aq|水溶液|氨水|浓盐酸|稀盐酸|浓硝酸|浓硫酸|双氧水|王水|福尔马林|缓冲液|aqueous/i.test(nameAll)
  ) {
    return 'aq';
  }
  if (domain === '混合物') {
    if (/溶液|石油醚|二甲苯|in\s+(?:hexane|thf|toluene|ether|dmf|meoh|etoh)/i.test(nameAll)) {
      return 'l';
    }
    if (/空气|水煤气|合成气|保护气|混合气/i.test(nameAll)) {
      return 'g';
    }
    if (/钯碳|Pd\/C|雷尼镍|碱石灰|铝热剂|合金|焊锡/i.test(nameAll)) {
      return 's';
    }
  }

  const plainF = normalizeAsciiFormula(entry.formula);
  if (KNOWN_GAS_FORMULAS.has(plainF)) {
    return 'g';
  }

  const mp = parseTempNumC(entry.mpC);
  const bp = parseTempNumC(entry.bpC);
  if (bp !== null && bp < 25) return 'g';
  if (mp !== null && mp > 25) return 's';
  if (mp !== null && bp !== null && mp <= 25 && bp >= 25) return 'l';
  if (mp !== null && mp <= 25 && bp === null) return 'l';

  if (domain === '单质') {
    const els = extractUniqueElements(entry.formula);
    if (els.length === 1) {
      const el = els[0];
      if (NOBLE_GASES.has(el) || ['H', 'N', 'O', 'F', 'Cl'].includes(el)) return 'g';
      if (el === 'Br' || el === 'Hg') return 'l';
      return 's';
    }
  }
  return undefined;
}

function classifyDomainAndSub(entry: SubstanceEntry): { domain: SubstanceDomain; domainSub: string } {
  const nameAll = `${entry.nameZh} ${entry.nameEn} ${entry.aliases.join(' ')}`;
  const fPlain = normalizeAsciiFormula(entry.formula);
  const elements = extractUniqueElements(entry.formula);

  // 1. 混合物 / 配制溶液
  if (
    /\(aq|水溶液|氨水|浓盐酸|稀盐酸|王水|双氧水|福尔马林|石油醚|钯碳|Pd\/C|雷尼镍|碱石灰|铝热剂|缓冲液|in\s+(?:hexane|thf|toluene|ether)/i.test(
      `${nameAll} ${entry.formula}`
    )
  ) {
    if (/双氧水|王水|洗液|蚀刻/i.test(nameAll)) {
      return { domain: '混合物', domainSub: '氧化与蚀刻液' };
    }
    if (/水溶液|氨水|盐酸|硝酸|硫酸|氢氟酸|缓冲液|\(aq/i.test(`${nameAll} ${entry.formula}`)) {
      return { domain: '混合物', domainSub: '无机酸碱水溶液' };
    }
    if (/溶液|石油醚|in\s+/i.test(nameAll)) {
      return { domain: '混合物', domainSub: '非水试剂溶液' };
    }
    return { domain: '混合物', domainSub: '固体与气体混合物' };
  }

  // 2. 严格单质（仅 1 种元素）
  if (isStrictElementalSubstance(entry)) {
    const el = elements[0];
    if (NOBLE_GASES.has(el)) return { domain: '单质', domainSub: '稀有气体' };
    if (NONMETALS.has(el)) return { domain: '单质', domainSub: '非金属' };
    return { domain: '单质', domainSub: '金属' };
  }

  // 3. 无机化合物 vs 有机化合物
  const hasC = elements.includes('C');
  const hasH = elements.includes('H');
  const hasMetal = elements.some((e) => METALS.has(e));
  const isCoordination =
    /\[[A-Z][a-z]?\(|配合物|络合物|铁氰化|亚铁氰化|二茂铁|ferrocene|Pd\(PPh3|Grubbs|Wilkinson|EDTA|乙酰丙酮/i.test(
      `${nameAll} ${entry.formula}`
    );

  const isInorganicCarbon =
    INORGANIC_CARBON_FORMULAS.has(fPlain) ||
    /^(?:一氧化碳|二氧化碳|碳酸|碳酸氢|氰化|硫氰酸|光气|二硫化碳|碳化)/.test(entry.nameZh.trim()) ||
    (hasC && !hasH && !/[a-z]/.test(entry.smiles || '') && elements.every((e) => e === 'C' || e === 'O' || e === 'S' || e === 'N' || METALS.has(e)));

  if (!hasC || isInorganicCarbon || (isCoordination && !/锂|镁|铝|格氏|Grignard|BuLi|DIBAL/i.test(nameAll))) {
    if (isCoordination) {
      return { domain: '无机物', domainSub: '配位化合物' };
    }
    if (/氢氧化|hydroxide/i.test(nameAll)) {
      return { domain: '无机物', domainSub: '无机碱' };
    }
    if (
      /酸$|acid$/i.test(entry.nameZh.trim()) ||
      /^(?:硫酸|硝酸|盐酸|磷酸|亚磷酸|高氯酸|氢氟酸|氢溴酸|氢碘酸|硼酸|硅酸|碳酸|铬酸|氯磺酸)/.test(entry.nameZh.trim())
    ) {
      return { domain: '无机物', domainSub: '无机酸' };
    }
    if (
      /氧化|过氧化|超氧化|oxide|peroxide/i.test(nameAll) ||
      (elements.length === 2 && elements.includes('O') && !elements.includes('H'))
    ) {
      return { domain: '无机物', domainSub: '氧化物与过氧化物' };
    }
    if (
      hasMetal ||
      /铵|ammonium|盐$|氯化|溴化|碘化|氟化|硫酸|硝酸|碳酸|磷酸|氰化|硫氰酸|高锰酸|重铬酸|氯酸|次氯酸/i.test(
        entry.nameZh
      )
    ) {
      return { domain: '无机物', domainSub: '无机盐' };
    }
    return { domain: '无机物', domainSub: '氢化物与非金属共价物' };
  }

  // 4. 有机化合物（按 IUPAC 特征基团优先序裁决主细类）
  const smi = entry.smiles || '';
  if (
    hasMetal ||
    /盐$|钠$|钾$|锂$|镁$|铵$|HATU|HBTU|TBTU|PyBOP|格氏|Grignard|BuLi|LDA|LiHMDS|DIBAL|离子液体/i.test(nameAll)
  ) {
    return { domain: '有机物', domainSub: '有机盐与金属有机' };
  }
  if (/酸|羧酸|磺酸|膦酸|酐|酰氯|酰溴|酯|酰胺|内酯|内酰胺|DMF|DMAc|NMP|carboxylic|ester|amide|anhydride/i.test(nameAll) || /C\(=O\)[O|N|Cl|Br]|S\(=O\)\(=O\)/i.test(smi)) {
    return { domain: '有机物', domainSub: '羧酸及衍生物' };
  }
  if (/腈|异氰酸|异硫氰酸|nitrile|cyanide|acetonitrile/i.test(nameAll) || /C#N/.test(smi)) {
    return { domain: '有机物', domainSub: '胺腈与含氮类' };
  }
  if (/醛|酮|醌|aldehyde|ketone|quinone|acetone/i.test(nameAll) || /C=O/.test(smi)) {
    return { domain: '有机物', domainSub: '醛酮醌' };
  }
  if (/吡啶|呋喃|噻吩|吡咯|咪唑|噻唑|噁唑|吲哚|喹啉|嘧啶|哌啶|吗啉|THF|吡唑|三唑|pyridine|furan|pyrrole|imidazole|indole|quinoline/i.test(nameAll) || /[n|o|s]/.test(smi)) {
    return { domain: '有机物', domainSub: '杂环' };
  }
  if (/胺|亚胺|肼|羟胺|苯胺|DBU|DBN|DMAP|DIPEA|TEA|amine|aniline|hydrazine/i.test(nameAll) || (/N/.test(smi) && !/\[N\+\]\(=O\)\[O-\]/.test(smi))) {
    return { domain: '有机物', domainSub: '胺腈与含氮类' };
  }
  if (/醇|酚|硫醇|醚|硫醚|亚砜|砜|DMSO|醇|phenol|alcohol|ether|thiol/i.test(nameAll) || /O|S/.test(smi)) {
    return { domain: '有机物', domainSub: '醇酚醚与硫化物' };
  }
  if (/氯|溴|碘|氟|硝基|卤|chloro|bromo|iodo|fluoro|nitro/i.test(nameAll) || /F|Cl|Br|I|\[N\+\]\(=O\)/.test(smi)) {
    return { domain: '有机物', domainSub: '卤代与硝基' };
  }
  return { domain: '有机物', domainSub: '烃类' };
}

function classifyRolesAndSubs(
  entry: SubstanceEntry,
  domain: SubstanceDomain
): { roles: SubstanceRole[]; roleSubs: Partial<Record<SubstanceRole, string[]>> } {
  const roles = new Set<SubstanceRole>();
  const roleSubs: Partial<Record<SubstanceRole, string[]>> = {};
  const addRole = (role: SubstanceRole, sub?: string) => {
    roles.add(role);
    if (sub) {
      const arr = roleSubs[role] ?? [];
      if (!arr.includes(sub)) arr.push(sub);
      roleSubs[role] = arr;
    }
  };

  const nameAll = `${entry.nameZh} ${entry.nameEn} ${entry.aliases.join(' ')}`;
  const uses = `${entry.typicalUses || ''} ${entry.safetyTips || ''}`;
  const full = `${nameAll} ${uses}`;
  const isStub = /开源化学库自动收录词条|暂无手工整理用途/i.test(entry.typicalUses || '');

  // 1. 溶剂
  if (entry.category === '溶剂' || /极性质子溶剂|极性非质子溶剂|非极性溶剂|常用溶剂|有机溶剂/.test(uses)) {
    if (/极性质子|甲醇|乙醇|异丙醇|水|乙酸|甲酸|乙二醇|丙三醇|正丁醇|叔丁醇/.test(full)) {
      addRole('溶剂', '极性质子');
    } else if (/极性非质子|DMSO|DMF|DMAc|NMP|乙腈|丙酮|THF|四氢呋喃|乙酸乙酯|二氧六环|硝基甲烷|碳酸丙烯酯/.test(full)) {
      addRole('溶剂', '极性非质子');
    } else {
      addRole('溶剂', '弱极性/非极性');
    }
  }

  // 2. 酸碱
  if (
    entry.category === '常见酸碱' ||
    /质子酸|质子碱|强酸|弱酸|强碱|弱碱|路易斯酸|路易斯碱|缓冲|中和/.test(uses) ||
    /^(?:浓|稀|无水)?(?:硫酸|盐酸|硝酸|磷酸|高氯酸|氢氟酸|氢溴酸|氢碘酸|三氟乙酸|对甲苯磺酸|甲磺酸|三氟甲磺酸|乙酸|甲酸|草酸|柠檬酸|氢氧化|氨水|三乙胺|吡啶|DBU|DMAP|DIPEA|LDA|叔丁醇钾|乙醇钠|甲醇钠)/.test(
      entry.nameZh.trim()
    )
  ) {
    if (/路易斯酸|Lewis\s*acid|AlCl3|BF3|TiCl4|FeCl3|ZnCl2|SnCl4|三氯化铝|三氟化硼|四氯化钛/i.test(full)) {
      addRole('酸碱', '路易斯酸碱');
    } else if (/强酸|硫酸|盐酸|硝酸|高氯酸|氢溴酸|氢碘酸|三氟甲磺酸|对甲苯磺酸|三氟乙酸|H2SO4|HCl|HNO3|HClO4|TfOH/i.test(nameAll)) {
      addRole('酸碱', '强质子酸');
    } else if (/强碱|氢氧化钠|氢氧化钾|氢氧化锂|氢氧化钡|NaOH|KOH|LiOH|叔丁醇钾|LDA|NaH|LiHMDS|DBU/i.test(nameAll)) {
      addRole('酸碱', '强质子碱');
    } else if (/碱|胺|吡啶|咪唑|碳酸钠|碳酸钾|碳酸氢钠|氨水|NH3|TEA|DIPEA|DMAP/i.test(nameAll)) {
      addRole('酸碱', '弱质子碱');
    } else {
      addRole('酸碱', '弱质子酸');
    }
  }

  // 3. 氧化还原剂
  if (
    entry.category === '氧化与还原剂' ||
    /强氧化|温和氧化|选择性氧化|强还原|温和还原|氧化剂|还原剂|漂白|还原性|氧化性/.test(uses) ||
    /^(?:氧气|臭氧|氯气|氟气|溴|碘|双氧水|过氧化氢|高锰酸钾|重铬酸钾|铬酸|次氯酸钠|浓硝酸|mCPBA|间氯过氧苯甲酸|戴斯-马丁|DMP|PCC|PDC|四氧化锇|过硫酸|氢气|硼氢化钠|氢化铝锂|DIBAL-H|锌粉|铁粉|铝粉|钠|钾|肼|水合肼|亚硫酸钠|硫代硫酸钠|连二亚硫酸钠)/.test(
      entry.nameZh.trim()
    )
  ) {
    if (/硼氢化钠|NaBH4|氰基硼氢化|三乙酰氧基硼氢化|亚硫酸|硫代硫酸|维生素C|抗坏血酸|锌粉|铁粉|温和还原/i.test(full)) {
      addRole('氧化还原剂', '温和还原剂');
    } else if (/氢化铝锂|LiAlH4|LAH|DIBAL|NaH|氢气|H2|肼|金属钠|金属钾|强还原|氢化物/i.test(full)) {
      addRole('氧化还原剂', '强还原剂');
    } else if (/mCPBA|DMP|戴斯|PCC|PDC|TEMPO|MnO2|二氧化锰|碘|铁氰化钾|温和氧化|选择性氧化/i.test(full)) {
      addRole('氧化还原剂', '温和氧化剂');
    } else {
      addRole('氧化还原剂', '强氧化剂');
    }
  }

  // 4. 催化剂（严格聚焦催化物种与配体）
  if (
    /催化剂|催化|钯|铂|铑|钌|铱|镍|铜盐|相转移|配体|PPh3|BINAP|dppf|Pd\(|Grubbs|Wilkinson|Pd\/C|雷尼镍|分子筛/i.test(
      full
    ) &&
    !/缩合剂|偶联剂|酰化剂|保护基/.test(nameAll)
  ) {
    if (/配体|ligand|三苯基膦|PPh3|BINAP|dppf|联吡啶|bpy|菲啰啉/i.test(full)) {
      addRole('催化剂', '配体');
    } else if (/相转移|TBAB|四丁基溴化铵|冠醚|18-冠-6/i.test(full)) {
      addRole('催化剂', '相转移催化剂');
    } else if (/Pd\/C|钯碳|雷尼镍|Raney|多相|负载|铂黑|分子筛|二氧化锰/i.test(full)) {
      addRole('催化剂', '多相催化剂与载体');
    } else if (/DMAP|脯氨酸|有机催化|酸催化|碱催化|路易斯酸催化/i.test(full)) {
      addRole('催化剂', '有机与酸碱催化');
    } else {
      addRole('催化剂', '均相金属催化剂');
    }
  }

  // 5. 合成剂（等当量消耗的缩合/活化/金属有机/保护基/干燥剂）
  if (
    /缩合|偶联试剂|EDCI|EDC|DCC|HATU|HBTU|HOBt|CDI|NHS|酰化|磺酰化|卤化|草酰氯|氯化亚砜|SOCl2|POCl3|Tf2O|NBS|NCS|NIS|Selectfluor|格氏|Grignard|正丁基锂|n-BuLi|有机锂|Boc2O|二碳酸二叔丁酯|TBSCl|TMSCl|保护基|脱保护|干燥剂|无水硫酸镁|无水硫酸钠|五氧化二磷/i.test(
      full
    ) ||
    (entry.category === '催化与金属试剂' && !roles.has('催化剂'))
  ) {
    if (/EDCI|EDC|DCC|HATU|HBTU|TBTU|HOBt|CDI|NHS|PyBOP|缩合|多肽偶联/i.test(full)) {
      addRole('合成剂', '缩合偶联剂');
    } else if (/草酰氯|氯化亚砜|SOCl2|POCl3|PCl5|PBr3|Tf2O|TsCl|MsCl|NBS|NCS|NIS|Selectfluor|卤化|酰化|磺酰化/i.test(full)) {
      addRole('合成剂', '酰化/卤化活化剂');
    } else if (/格氏|Grignard|BuLi|甲基锂|有机锂|有机铜|有机锌|试剂/i.test(nameAll) && domain === '有机物') {
      addRole('合成剂', '金属有机亲核试剂');
    } else if (/Boc|Fmoc|Cbz|TBSCl|TMSCl|TBDMS|保护基|脱保护/i.test(full)) {
      addRole('合成剂', '保护基与脱保护剂');
    } else {
      addRole('合成剂', '干燥与脱水剂');
    }
  }

  // 6. 基础原料（仅针对非占位词条或明确标注的化工/砌块/单体/染料）
  if (
    (!isStub && entry.category === '有机原料' && roles.size === 0) ||
    /大宗化工|化工原料|合成砌块|原料|单体|聚合|染料|指示剂|酚酞|甲基橙|石蕊|溴百里酚蓝/.test(uses)
  ) {
    if (/指示剂|染料|酚酞|甲基橙|亚甲蓝|荧光素/i.test(full)) {
      addRole('基础原料', '指示剂与染料');
    } else if (/单体|聚合|乙烯|丙烯|苯乙烯|丙烯酸|氯乙烯|己内酰胺/i.test(full)) {
      addRole('基础原料', '高分子单体');
    } else if (/大宗|基础化工|合成氨|纯碱|烧碱|工业原料/i.test(full)) {
      addRole('基础原料', '大宗化工原料');
    } else {
      addRole('基础原料', '有机合成砌块');
    }
  }

  // 7. 生物学（药物、天然产物、生化分子）
  if (
    entry.category === '药物与天然产物' ||
    /药物|解热|镇痛|抗菌|抗炎|抗生素|生物碱|萜类|黄酮|甾体|天然产物|氨基酸|多肽|糖类|葡萄糖|蔗糖|核苷|ATP|NAD|辅酶|缓冲液|Tris|HEPES|PBS|维生素/i.test(
      full
    )
  ) {
    if (/氨基酸|甘氨酸|丙氨酸|脯氨酸|半胱氨酸|谷氨酸|赖氨酸|多肽/i.test(full)) {
      addRole('生物学', '氨基酸与多肽');
    } else if (/葡萄糖|果糖|蔗糖|核糖|脱氧核糖|腺苷|鸟苷|胞苷|尿苷|胸苷|核苷/i.test(full)) {
      addRole('生物学', '糖类与核苷');
    } else if (/缓冲液|Tris|HEPES|MES|PBS|ATP|NAD|辅酶|维生素/i.test(full)) {
      addRole('生物学', '缓冲液与辅酶');
    } else if (/天然产物|生物碱|咖啡因|青蒿素|紫杉醇|薄荷醇|樟脑|柠檬烯|槲皮素|白藜芦醇|姜黄素|大蒜素/i.test(full)) {
      addRole('生物学', '天然产物');
    } else {
      addRole('生物学', '小分子药物');
    }
  }

  return { roles: Array.from(roles), roleSubs };
}

const TAXONOMY_CACHE = new WeakMap<SubstanceEntry, SubstanceTaxonomyMeta>();

export function classifySubstance(entry: SubstanceEntry): SubstanceTaxonomyMeta {
  const cached = TAXONOMY_CACHE.get(entry);
  if (cached) return cached;
  const { domain, domainSub } = classifyDomainAndSub(entry);
  const { roles, roleSubs } = classifyRolesAndSubs(entry, domain);
  const state298K = inferState298K(entry, domain);
  const meta: SubstanceTaxonomyMeta = {
    domain,
    domainSub,
    roles,
    roleSubs,
    state298K,
  };
  TAXONOMY_CACHE.set(entry, meta);
  return meta;
}

export function isFilterEmpty(filter: SubstanceFilterState): boolean {
  return (
    filter.domains.length === 0 &&
    filter.roles.length === 0 &&
    filter.states.length === 0 &&
    filter.subcategories.length === 0
  );
}

/**
 * 第一排过滤（不含二级标题过滤，用于计算动态交集二级标题）：
 * - 红组（本体）内：OR
 * - 黑组（相态）内：OR
 * - 蓝组（角色）内：AND
 * - 三组之间：AND
 */
export function matchesPrimaryTaxonomyFilter(
  entry: SubstanceEntry,
  filter: Pick<SubstanceFilterState, 'domains' | 'roles' | 'states'>
): boolean {
  const meta = classifySubstance(entry);
  if (filter.domains.length > 0 && !filter.domains.includes(meta.domain)) {
    return false;
  }
  if (filter.states.length > 0 && (!meta.state298K || !filter.states.includes(meta.state298K))) {
    return false;
  }
  if (filter.roles.length > 0 && !filter.roles.every((r) => meta.roles.includes(r))) {
    return false;
  }
  return true;
}

/** 完整过滤（含二级标题多选：同父级内 OR，跨父级间 AND） */
export function matchesFullTaxonomyFilter(entry: SubstanceEntry, filter: SubstanceFilterState): boolean {
  if (!matchesPrimaryTaxonomyFilter(entry, filter)) return false;
  if (filter.subcategories.length === 0) return true;

  const meta = classifySubstance(entry);
  const byParent = new Map<string, string[]>();
  for (const key of filter.subcategories) {
    const idx = key.indexOf(':');
    if (idx < 0) continue;
    const prefix = key.slice(0, idx);
    const label = key.slice(idx + 1);
    const list = byParent.get(prefix) ?? [];
    list.push(label);
    byParent.set(prefix, list);
  }

  for (const [parentKey, labels] of byParent.entries()) {
    if (parentKey === 'domain') {
      if (!labels.includes(meta.domainSub)) return false;
    } else if (parentKey.startsWith('role-')) {
      const roleName = parentKey.slice(5) as SubstanceRole;
      const subs = meta.roleSubs[roleName] ?? [];
      if (!labels.some((l) => subs.includes(l))) return false;
    }
  }
  return true;
}

/**
 * 根据当前一级过滤命中的物质集合，动态计算二级标题交集：
 * 只展示属于已勾选红组/蓝组大类、且在当前结果集中实际有物质命中的二级细分类。
 */
export function computeDynamicSubcategories(
  primaryMatchedItems: SubstanceEntry[],
  filter: Pick<SubstanceFilterState, 'domains' | 'roles'>
): DynamicSubcategoryChip[] {
  if (filter.domains.length === 0 && filter.roles.length === 0) return [];
  if (primaryMatchedItems.length === 0) return [];

  const chips: DynamicSubcategoryChip[] = [];

  if (filter.domains.length > 0) {
    const domainSubCounts = new Map<string, number>();
    for (const item of primaryMatchedItems) {
      const meta = classifySubstance(item);
      if (filter.domains.includes(meta.domain)) {
        domainSubCounts.set(meta.domainSub, (domainSubCounts.get(meta.domainSub) ?? 0) + 1);
      }
    }
    for (const dom of filter.domains) {
      for (const sub of DOMAIN_SUBCATEGORIES[dom]) {
        const count = domainSubCounts.get(sub) ?? 0;
        if (count > 0) {
          chips.push({
            key: `domain:${sub}`,
            group: 'domain',
            parent: dom,
            label: sub,
            count,
          });
        }
      }
    }
  }

  if (filter.roles.length > 0) {
    for (const role of filter.roles) {
      const roleSubCounts = new Map<string, number>();
      for (const item of primaryMatchedItems) {
        const meta = classifySubstance(item);
        const subs = meta.roleSubs[role] ?? [];
        for (const s of subs) {
          roleSubCounts.set(s, (roleSubCounts.get(s) ?? 0) + 1);
        }
      }
      for (const sub of ROLE_SUBCATEGORIES[role]) {
        const count = roleSubCounts.get(sub) ?? 0;
        if (count > 0) {
          chips.push({
            key: `role-${role}:${sub}`,
            group: 'role',
            parent: role,
            label: sub,
            count,
          });
        }
      }
    }
  }

  return chips;
}
