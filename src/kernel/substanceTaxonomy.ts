/**
 * Carbene 四维正交化学物质分类引擎（One Primary Structural Tree + Orthogonal Facets）
 *
 * 分类核心算法已完全下沉至纯 Rust `crates/chem-core/src/taxonomy.rs`（WASM 同源单一事实来源）；
 * 本模块仅保留导出类型、静态分类目录元数据与界面筛选/交集芯片辅助函数。
 */

import type { SubstanceEntry } from '../data/substanceEncyclopedia';
import {
  classifySubstanceWasmSync,
  extractUniqueElementsWasmSync,
  isStrictElementalWasmSync,
  normalizeAsciiFormulaWasmSync,
} from './chemCoreWasm';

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
  { code: 'g', label: '气态', title: '气态 (298 K, 1 bar)' },
  { code: 'l', label: '液态', title: '液态 (298 K, 1 bar)' },
  { code: 's', label: '固态', title: '固态 (298 K, 1 bar)' },
  { code: 'aq', label: '水溶液', title: '水溶液 (aqueous)' },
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
  混合物: ['酸碱与盐水溶液', '氧化、蚀刻与显色液', '有机与非水试剂溶液', '固体与气体混合物'],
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

export function normalizeAsciiFormula(formula: string): string {
  return (
    normalizeAsciiFormulaWasmSync(formula || '') ??
    (formula || '')
      .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (c) => SUBSCRIPT_MAP[c] ?? c)
      .replace(/\s+/g, '')
      .trim()
  );
}

/** 从分子式中提取唯一元素符号列表（委托纯 Rust `chem-core::taxonomy`） */
export function extractUniqueElements(formula: string): string[] {
  return extractUniqueElementsWasmSync(formula || '') ?? [];
}

/** 判断是否为严格化学单质（委托纯 Rust `chem-core::taxonomy`） */
export function isStrictElementalSubstance(entry: {
  nameZh?: string;
  nameEn?: string;
  formula?: string;
  smiles?: string;
}): boolean {
  return (
    isStrictElementalWasmSync(entry.nameZh || '', entry.nameEn || '', entry.formula || '') ?? false
  );
}

const TAXONOMY_CACHE = new WeakMap<SubstanceEntry, SubstanceTaxonomyMeta>();

export function classifySubstance(entry: SubstanceEntry): SubstanceTaxonomyMeta {
  const cached = TAXONOMY_CACHE.get(entry);
  if (cached) return cached;

  const wasmMeta = classifySubstanceWasmSync({
    nameZh: entry.nameZh || '',
    nameEn: entry.nameEn || '',
    formula: entry.formula || '',
    category: entry.category || '',
    smiles: entry.smiles || '',
    aliases: entry.aliases || [],
    typicalUses: entry.typicalUses || '',
    mpC: entry.mpC || '',
    bpC: entry.bpC || '',
    mw: Number.isFinite(entry.mw) ? entry.mw : 0,
  });

  if (wasmMeta) {
    const meta: SubstanceTaxonomyMeta = {
      domain: wasmMeta.domain,
      domainSub: wasmMeta.domainSub,
      roles: wasmMeta.roles as SubstanceRole[],
      roleSubs: wasmMeta.roleSubs as Partial<Record<SubstanceRole, string[]>>,
      state298K: wasmMeta.state298K,
    };
    TAXONOMY_CACHE.set(entry, meta);
    return meta;
  }

  // Fallback only before WASM finishes booting (do not memoize so next call uses Rust)
  return {
    domain: '有机物',
    domainSub: '烃类',
    roles: [],
    roleSubs: {},
    state298K: 's',
  };
}

export function isFilterEmpty(filter: SubstanceFilterState): boolean {
  return (
    filter.domains.length === 0 &&
    filter.roles.length === 0 &&
    filter.states.length === 0 &&
    filter.subcategories.length === 0
  );
}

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
