/**
 * 物质实时相态（s / l / g / aq）与规范标题/下标分子式引擎：
 * 1. 统一清洗标题中冗余括号分子式与硬编码 ↑/↓ 相态箭头（保留中文修饰如“（水合物）”）；
 * 2. 结合当前沙盒温度 T（K）与反应介质溶剂，按「L1 实测物性 → L2 结构估算」两级流水线
 *    实时计算每个分子的物理形态 (s) / (l) / (g) / (aq)，并显式区分「实测值」与「估算值」。
 */

import { computeSummary, isCovalentStructuralBond } from './localKernel';
import { PERIODIC_ELEMENTS, type PeriodicElementRecord } from './periodicTableData';
import { getAllSubstances, type SubstanceEntry } from './substanceEncyclopedia';
import { resolveSubatomicParticleInfo } from './nuclearChemEngine';
import type { ChemGraph } from './types';
import type { SandboxSolvent } from './universalReactionSandbox';

const R_GAS_J = 8.314462618;
const ELEMENT_BY_Z = new Map<number, PeriodicElementRecord>(PERIODIC_ELEMENTS.map((e) => [e.z, e]));
const PHYSCHEM_GNN_ELEMENTS = new Set([1, 6, 7, 8, 9, 15, 16, 17, 35, 53]);
const PHYSCHEM_GNN_CACHE = new Map<string, { mpC: number | null; bpC: number | null }>();

export function isWithinPhyschemGnnAD(graph: ChemGraph): boolean {
  if (!graph || graph.atoms.length === 0) return false;
  if (graph.atoms.some((a) => a.formal_charge !== 0)) return false;
  const heavyAtoms = graph.atoms.filter((a) => a.atomic_num !== 1);
  if (heavyAtoms.length < 2 || heavyAtoms.length > 48) return false;
  if (graph.atoms.some((a) => !PHYSCHEM_GNN_ELEMENTS.has(a.atomic_num))) return false;
  const summary = computeSummary(graph);
  if (summary.net_charge !== 0 || (summary.mol_weight || 0) > 650) return false;
  const heavySet = new Set(heavyAtoms.map((a) => a.id));
  const adj = new Map<number, number[]>();
  for (const a of heavyAtoms) adj.set(a.id, []);
  let heavyBondCount = 0;
  for (const b of graph.bonds) {
    if (heavySet.has(b.from) && heavySet.has(b.to)) {
      heavyBondCount += 1;
      adj.get(b.from)?.push(b.to);
      adj.get(b.to)?.push(b.from);
    }
  }
  const seen = new Set<number>([heavyAtoms[0].id]);
  const stack = [heavyAtoms[0].id];
  while (stack.length > 0) {
    const u = stack.pop()!;
    for (const v of adj.get(u) ?? []) {
      if (!seen.has(v)) {
        seen.add(v);
        stack.push(v);
      }
    }
  }
  if (seen.size !== heavyAtoms.length) return false;
  // 轻量局部 MPNN（Physchem-GNN-v2，仅 222 样本训练）无法感知稠环对称性、非交替偶极（如薁）或桥环笼状塑晶，
  // 因此严格限定其 AD 为单环及无环常规有机小分子（ringCount <= 1），多环/稠环/桥环交由第一性原理物理引擎计算。
  const ringCount = Math.max(0, heavyBondCount - heavyAtoms.length + 1);
  return ringCount <= 1;
}

export function getPhyschemGnnCacheKey(graph: ChemGraph): string {
  const summary = computeSummary(graph);
  const fKey = canonicalFormulaKey(summary.formula);
  const heavyAtoms = graph.atoms.filter((a) => a.atomic_num !== 1);
  const heavyIds = new Set(heavyAtoms.map((a) => a.id));
  const deg = new Map<number, number>();
  const boSum = new Map<number, number>();
  for (const a of heavyAtoms) {
    deg.set(a.id, 0);
    boSum.set(a.id, 0);
  }
  const edgeSig: string[] = [];
  for (const b of graph.bonds) {
    if (!heavyIds.has(b.from) || !heavyIds.has(b.to)) continue;
    deg.set(b.from, (deg.get(b.from) ?? 0) + 1);
    deg.set(b.to, (deg.get(b.to) ?? 0) + 1);
    boSum.set(b.from, (boSum.get(b.from) ?? 0) + b.order);
    boSum.set(b.to, (boSum.get(b.to) ?? 0) + b.order);
    const a1 = graph.atoms.find((a) => a.id === b.from)?.atomic_num ?? 0;
    const a2 = graph.atoms.find((a) => a.id === b.to)?.atomic_num ?? 0;
    const lo = Math.min(a1, a2);
    const hi = Math.max(a1, a2);
    edgeSig.push(`${lo}-${b.order}-${hi}`);
  }
  const nodeSig = heavyAtoms
    .map((a) => `${a.atomic_num}:${deg.get(a.id) ?? 0}:${boSum.get(a.id) ?? 0}:${a.implicit_h ?? 0}:${a.is_aromatic ? 1 : 0}`)
    .sort()
    .join(',');
  edgeSig.sort();
  return `${fKey}|${nodeSig}|${edgeSig.join(',')}`;
}

export function registerPhyschemGnnEstimate(
  cacheKey: string,
  mpC: number | null,
  bpC: number | null
): void {
  if (!cacheKey) return;
  const cleanMp = mpC !== null && Number.isFinite(mpC) && mpC > -272 ? mpC : null;
  const cleanBp = bpC !== null && Number.isFinite(bpC) && bpC > -272 ? bpC : null;
  if (cleanMp === null && cleanBp === null) return;
  PHYSCHEM_GNN_CACHE.set(cacheKey, { mpC: cleanMp, bpC: cleanBp });
}

export function clearPhyschemGnnCache(): void {
  PHYSCHEM_GNN_CACHE.clear();
}

export type PhysicalStateCode = 's' | 'l' | 'g' | 'aq';
export type PhysicalStateSource = 'measured' | 'estimated';

export interface PhysicalStateResult {
  state: PhysicalStateCode;
  badge: '(s)' | '(l)' | '(g)' | '(aq)';
  labelZh: '固态' | '液态' | '气态' | '水溶液';
  source: PhysicalStateSource;
  sourceLabel: '实测值' | '估算值';
  mpC: number | null;
  bpC: number | null;
  tempC: number;
  reason: string;
}

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
};

const SUBSCRIPT_TO_ASCII: Record<string, string> = Object.fromEntries(
  Object.entries(SUBSCRIPT_MAP).map(([k, v]) => [v, k])
);

/** 将分子式里的化学计量数字转成规范 Unicode 下标（保留 ^ 后的电荷上标与普通前缀） */
export function formatFormulaSubscript(formula: string): string {
  const s = formula.trim();
  if (!s) return '';
  let out = '';
  let afterCaret = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '^') {
      afterCaret = true;
      continue;
    }
    if (afterCaret) {
      out += ch;
      if (ch === '+' || ch === '-' || ch === ' ') afterCaret = false;
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      out += SUBSCRIPT_MAP[ch] ?? ch;
    } else {
      out += ch;
    }
  }
  return out;
}

/** 规范化任意分子式字符串到与 computeSummary 完全一致的 Hill 检索键（如 H2SO4 -> H2O4S，KOH -> HKO） */
export function canonicalFormulaKey(raw: string): string {
  if (!raw) return '';
  let normalized = '';
  for (const ch of raw) {
    normalized += SUBSCRIPT_TO_ASCII[ch] ?? ch;
  }
  normalized = normalized.replace(/[↑↓\s·]/g, '').replace(/\^[0-9]*[+-]/g, '').replace(/[+-]$/g, '');
  if (!normalized || normalized.includes('(') || normalized.includes('[')) {
    // 含括号（如 Al(OH)3）交由正则简化展开处理
    normalized = normalized.replace(/\(([A-Za-z0-9]+)\)(\d+)/g, (_, inner: string, multStr: string) => {
      const mult = parseInt(multStr, 10) || 1;
      return inner.repeat(mult);
    });
  }
  const counts = new Map<string, number>();
  const re = /([A-Z][a-z]?)(\d*)/g;
  let m: RegExpExecArray | null;
  let consumed = 0;
  while ((m = re.exec(normalized)) !== null) {
    if (m.index !== consumed) return raw.trim();
    consumed = re.lastIndex;
    const sym = m[1];
    const cnt = m[2] ? parseInt(m[2], 10) : 1;
    if (!Number.isFinite(cnt) || cnt <= 0) return raw.trim();
    counts.set(sym, (counts.get(sym) ?? 0) + cnt);
  }
  if (counts.size === 0 || consumed !== normalized.length) return raw.trim();
  const pushSym = (sym: string, cnt: number) => (cnt > 1 ? `${sym}${cnt}` : sym);
  const parts: string[] = [];
  if (counts.has('C')) {
    parts.push(pushSym('C', counts.get('C')!));
    if (counts.has('H')) parts.push(pushSym('H', counts.get('H')!));
    [...counts.keys()]
      .filter((k) => k !== 'C' && k !== 'H')
      .sort()
      .forEach((k) => parts.push(pushSym(k, counts.get(k)!)));
  } else {
    [...counts.keys()].sort().forEach((k) => parts.push(pushSym(k, counts.get(k)!)));
  }
  return parts.join('');
}

const INORGANIC_CARBON_DISPLAY: Record<string, string> = {
  CO: 'CO',
  CO2: 'CO2',
  CS2: 'CS2',
  CCl4: 'CCl4',
  CF4: 'CF4',
  CBr4: 'CBr4',
  CH2O3: 'H2CO3',
  CHNaO3: 'NaHCO3',
  CHKO3: 'KHCO3',
  CNa2O3: 'Na2CO3',
  CK2O3: 'K2CO3',
  CCaO3: 'CaCO3',
  CMgO3: 'MgCO3',
  CBaO3: 'BaCO3',
  CFeO3: 'FeCO3',
  CCuO3: 'CuCO3',
  CZnO3: 'ZnCO3',
  CAg2O3: 'Ag2CO3',
  C2H2O4: 'H2C2O4',
  C2CaO4: 'CaC2O4',
  CHN: 'HCN',
  CNaN: 'NaCN',
  CNNa: 'NaCN',
  CKN: 'KCN',
  CKNS: 'KSCN',
  CNNaS: 'NaSCN',
  CHNS: 'HNCS',
  COS: 'COS',
  C2N2: '(CN)2',
  C2Ca: 'CaC2',
  CSi: 'SiC',
  CCl2O: 'COCl2',
};

const CATION_METALS_ASC = new Set([
  'Cs', 'Rb', 'K', 'Na', 'Li',
  'Ba', 'Sr', 'Ca', 'Mg', 'Be',
  'Al', 'Ga', 'In', 'Tl',
  'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn',
  'Y', 'Zr', 'Nb', 'Mo', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd',
  'La', 'Ce', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg', 'Sn', 'Pb', 'Bi',
]);

const ELECTROPOSITIVE_METALS = ['Cs', 'Rb', 'K', 'Na', 'Li', 'Ba', 'Sr', 'Ca', 'Mg', 'Be'];

const IUPAC_ELECTRONEG_ORDER = [
  'Cs', 'Rb', 'K', 'Na', 'Li', 'Ba', 'Sr', 'Ca', 'Mg', 'Be',
  'La', 'Ce', 'Y', 'Zr', 'Ti', 'V', 'Al', 'Zn', 'Cr', 'Mn', 'Fe', 'Cd', 'Co', 'Ni',
  'Sn', 'Pb', 'Cu', 'Ag', 'Hg', 'Bi', 'Pd', 'Pt', 'Au',
  'Si', 'B', 'Ge', 'As', 'P', 'H', 'Sb', 'Te', 'Se', 'S', 'I', 'Br', 'N', 'Cl', 'O', 'F',
];

function iupacRank(sym: string): number {
  const idx = IUPAC_ELECTRONEG_ORDER.indexOf(sym);
  return idx >= 0 ? idx : 100 + sym.charCodeAt(0);
}

function fmtSymCnt(sym: string, cnt: number): string {
  return cnt > 1 ? `${sym}${cnt}` : sym;
}

function parseFormulaStringToCounts(raw: string): Map<string, number> | null {
  let normalized = '';
  for (const ch of raw.trim()) {
    normalized += SUBSCRIPT_TO_ASCII[ch] ?? ch;
  }
  normalized = normalized.replace(/[↑↓\s·]/g, '').replace(/\^[0-9]*[+-]/g, '').replace(/[+-]$/g, '');
  if (!normalized) return null;
  if (normalized.includes('(')) {
    normalized = normalized.replace(/\(([A-Za-z0-9]+)\)(\d+)/g, (_, inner: string, multStr: string) => {
      const mult = parseInt(multStr, 10) || 1;
      return inner.repeat(mult);
    });
  }
  const counts = new Map<string, number>();
  const re = /([A-Z][a-z]?)(\d*)/g;
  let m: RegExpExecArray | null;
  let consumed = 0;
  while ((m = re.exec(normalized)) !== null) {
    if (m.index !== consumed) return null;
    consumed = re.lastIndex;
    const sym = m[1];
    const cnt = m[2] ? parseInt(m[2], 10) : 1;
    if (!Number.isFinite(cnt) || cnt <= 0) return null;
    counts.set(sym, (counts.get(sym) ?? 0) + cnt);
  }
  if (counts.size === 0 || consumed !== normalized.length) return null;
  return counts;
}

function formatInorganicCountsIupac(counts: Map<string, number>): string {
  const keys = [...counts.keys()];
  if (keys.length === 1) {
    const sym = keys[0];
    return fmtSymCnt(sym, counts.get(sym)!);
  }

  // 1. 识别阳离子（碱金属/碱土金属优先于过渡金属，含铝酸根时 Al 视为中心非氧金属）
  const metals = keys.filter((k) => CATION_METALS_ASC.has(k));
  const electropos = metals.filter((k) => ELECTROPOSITIVE_METALS.includes(k));
  const otherMetals = metals.filter((k) => !ELECTROPOSITIVE_METALS.includes(k));

  if (metals.length > 0) {
    // 特例：铝酸盐 KAlO2 / NaAlO2 / LiAlO2
    if (
      electropos.length === 1 &&
      metals.length === 2 &&
      otherMetals[0] === 'Al' &&
      counts.has('O') &&
      keys.length === 3
    ) {
      const m = electropos[0];
      return `${fmtSymCnt(m, counts.get(m)!)}${fmtSymCnt('Al', counts.get('Al')!)}${fmtSymCnt('O', counts.get('O')!)}`;
    }

    // 多元酸根氧化物盐（如 KMnO4, K2Cr2O7）中碱金属为阳离子、Cr/Mn 属酸根中心
    const hasNonMetalOxoCenter = keys.some((k) => !CATION_METALS_ASC.has(k) && k !== 'O' && k !== 'H');
    const oxoAnionMetals =
      !hasNonMetalOxoCenter && electropos.length > 0 && otherMetals.length > 0 && counts.has('O')
        ? otherMetals
        : [];
    const cationMetals = metals
      .filter((k) => !oxoAnionMetals.includes(k))
      .sort((a, b) => iupacRank(a) - iupacRank(b));

    const cationStr = cationMetals.map((m) => fmtSymCnt(m, counts.get(m)!)).join('');
    const restKeys = keys.filter((k) => !cationMetals.includes(k));

    // 金属 + N 叠氮化物（NaN3, KN3, LiN3, Ca(N3)2）
    if (restKeys.length === 1 && restKeys[0] === 'N') {
      const nCnt = counts.get('N')!;
      if (cationMetals.length === 1 && counts.get(cationMetals[0]) === 1 && nCnt === 6) {
        return `${cationMetals[0]}(N3)2`;
      }
      return `${cationStr}${fmtSymCnt('N', nCnt)}`;
    }

    // 复杂氢化物（LiAlH4, NaAlH4, NaBH4, KBH4 — 严格要求无氧且由碱/碱土金属与 Al/B、H 三元素组成，避免 Al(OH)3 误拼为 AlAlH3）
    if (
      electropos.length === 1 &&
      !counts.has('O') &&
      counts.has('H') &&
      keys.length === 3 &&
      ((counts.has('Al') && electropos[0] !== 'Al') || (counts.has('B') && electropos[0] !== 'B'))
    ) {
      const m = electropos[0];
      const center = counts.has('Al') ? 'Al' : 'B';
      return `${fmtSymCnt(m, counts.get(m)!)}${fmtSymCnt(center, counts.get(center)!)}${fmtSymCnt('H', counts.get('H')!)}`;
    }

    // 纯氢氧化物 M(OH)k（如 KOH, NaOH, Ca(OH)2, Al(OH)3, Fe(OH)3）
    if (restKeys.length === 2 && counts.has('O') && counts.has('H')) {
      const oCnt = counts.get('O')!;
      const hCnt = counts.get('H')!;
      if (oCnt === hCnt) {
        if (oCnt === 1) return `${cationStr}OH`;
        if (cationMetals.length === 1 && counts.get(cationMetals[0]) === 1) {
          return `${cationStr}(OH)${oCnt}`;
        }
      }
    }

    // 碱金属氨基化物 NaNH2 / KNH2 / LiNH2
    if (restKeys.length === 2 && counts.has('N') && counts.has('H') && counts.get('N') === 1 && counts.get('H') === 2) {
      return `${cationStr}NH2`;
    }

    // 简单金属氢化物 NaH / KH / CaH2
    if (restKeys.length === 1 && restKeys[0] === 'H') {
      return `${cationStr}${fmtSymCnt('H', counts.get('H')!)}`;
    }

    // 含氧酸式盐 / 正盐 / 氧化物 / 卤化物：阳离子 + [H] + 中心元素 + [O] + 卤素
    const hasO = counts.has('O');
    const restSorted = [...restKeys].sort((a, b) => {
      if (hasO) {
        if (a === 'H' && b !== 'H') return -1;
        if (b === 'H' && a !== 'H') return 1;
        if (a === 'O' && b !== 'O') return 1;
        if (b === 'O' && a !== 'O') return -1;
      }
      return iupacRank(a) - iupacRank(b);
    });
    return `${cationStr}${restSorted.map((k) => fmtSymCnt(k, counts.get(k)!)).join('')}`;
  }

  // 2. 无金属：铵盐（NH4Cl, NH4NO3, NH4OH 等）
  if (counts.has('N') && counts.has('H') && keys.length >= 3) {
    const nCnt = counts.get('N')!;
    const hCnt = counts.get('H')!;
    if (nCnt === 1 && hCnt === 5 && counts.get('O') === 1 && keys.length === 3) {
      return 'NH4OH';
    }
    if (nCnt === 1 && hCnt === 4 && (counts.has('Cl') || counts.has('Br') || counts.has('I') || counts.has('F'))) {
      const hal = ['F', 'Cl', 'Br', 'I'].find((x) => counts.has(x))!;
      return `NH4${fmtSymCnt(hal, counts.get(hal)!)}`;
    }
    if (nCnt === 2 && hCnt === 4 && counts.get('O') === 3 && keys.length === 3) {
      return 'NH4NO3';
    }
    if (nCnt === 2 && hCnt === 8 && counts.get('S') === 1 && counts.get('O') === 4 && keys.length === 4) {
      return '(NH4)2SO4';
    }
  }

  // 3. 纯氢化物（无 O，仅 X + H）
  if (keys.length === 2 && counts.has('H')) {
    const other = keys.find((k) => k !== 'H')!;
    // 传统非金属氢化物：中心非金属在前，H 在后
    if (['B', 'Si', 'N', 'P', 'As', 'Sb'].includes(other)) {
      // 例外：叠氮酸 HN3 (N=3, H=1)
      if (other === 'N' && counts.get('N') === 3 && counts.get('H') === 1) {
        return 'HN3';
      }
      return `${fmtSymCnt(other, counts.get(other)!)}${fmtSymCnt('H', counts.get('H')!)}`;
    }
    // 卤化氢/硫属氢化物：H 在前（H2O, H2S, HCl, HBr, HI, HF）
    return `${fmtSymCnt('H', counts.get('H')!)}${fmtSymCnt(other, counts.get(other)!)}`;
  }

  // 4. 含氧酸（H + 非金属 + O，如 H2SO4, HNO3, H3PO4, HClO4, H3BO3）
  if (counts.has('H') && counts.has('O') && !counts.has('F') && keys.length >= 3) {
    const hasOnlyOxoAcidCenters = keys.every(
      (k) => k === 'H' || k === 'O' || ['S', 'N', 'P', 'Cl', 'Br', 'I', 'B', 'Si', 'Se', 'Te', 'As', 'Cr', 'Mn'].includes(k)
    );
    if (hasOnlyOxoAcidCenters) {
      const centers = keys.filter((k) => k !== 'H' && k !== 'O').sort((a, b) => iupacRank(a) - iupacRank(b));
      return (
        fmtSymCnt('H', counts.get('H')!) +
        centers.map((c) => fmtSymCnt(c, counts.get(c)!)).join('') +
        fmtSymCnt('O', counts.get('O')!)
      );
    }
  }

  // 5. 常见无机氧卤化物（POCl3, SOCl2, SO2Cl2）
  if (counts.has('O') && (counts.has('Cl') || counts.has('Br') || counts.has('F')) && (counts.has('P') || counts.has('S')) && keys.length === 3) {
    const center = counts.has('P') ? 'P' : 'S';
    const hal = ['Cl', 'Br', 'F'].find((x) => counts.has(x))!;
    return `${fmtSymCnt(center, counts.get(center)!)}${fmtSymCnt('O', counts.get('O')!)}${fmtSymCnt(hal, counts.get(hal)!)}`;
  }

  // 6. 通用共价/二元分子：按 IUPAC Table VI 电负性升序排列（如 SO2, PCl3, SF6, NO2, SiO2）
  return [...keys].sort((a, b) => iupacRank(a) - iupacRank(b)).map((k) => fmtSymCnt(k, counts.get(k)!)).join('');
}

/**
 * 格式化化学式为规范展示序（ASCII）：
 * - 含碳有机物：沿用标准 Hill 序（C → H → 其余字母序）；
 * - 含碳无机小分子/碳酸盐/氰化物（如 Na₂CO₃, CaCO₃, CO₂, NaCN）：按无机展示惯例；
 * - 无碳无机物：按 IUPAC Red Book 规则（阳离子在前、含氧酸酸性 H 在前、二元共价按电负性升序），
 *   消除 N₃Na / H₂O₄S / ClNa / HKO / H₃N 等反直觉索引排序。
 * 注意：内部数据库检索仍保留 computeSummary().formula（纯 Hill 规范键）不变。
 */
export function formatDisplayFormula(graphOrFormula: ChemGraph | string): string {
  if (typeof graphOrFormula === 'string') {
    const raw = graphOrFormula.trim();
    if (!raw) return '';
    const hillKey = canonicalFormulaKey(raw);
    if (INORGANIC_CARBON_DISPLAY[hillKey]) return INORGANIC_CARBON_DISPLAY[hillKey];
    const counts = parseFormulaStringToCounts(raw);
    if (!counts) return raw;
    if (counts.has('C')) return hillKey;
    return formatInorganicCountsIupac(counts);
  }

  const summary = computeSummary(graphOrFormula);
  const hill = summary.formula;
  if (!hill) return '';
  if (INORGANIC_CARBON_DISPLAY[hill]) return INORGANIC_CARBON_DISPLAY[hill];
  const counts = parseFormulaStringToCounts(hill);
  if (!counts || counts.has('C')) return hill;
  return formatInorganicCountsIupac(counts);
}

/** 将整数净电荷格式化为 Unicode 上标（如 +1 -> ⁺, -1 -> ⁻, +2 -> ²⁺, -2 -> ²⁻） */
function formatFormalChargeSuperscript(netCharge: number): string {
  if (!Number.isFinite(netCharge) || netCharge === 0) return '';
  const abs = Math.abs(Math.round(netCharge));
  const sign = netCharge > 0 ? '⁺' : '⁻';
  if (abs === 1) return sign;
  const supDigits = String(abs).replace(/[0-9]/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)] ?? d);
  return `${supDigits}${sign}`;
}

/** 结合 IUPAC/Hill 规范序、Unicode 下标与离子净电荷上标的最终前端展示分子式 */
export function formatDisplayFormulaSubscript(graphOrFormula: ChemGraph | string): string {
  if (
    typeof graphOrFormula !== 'string' &&
    graphOrFormula?.atoms?.length === 1 &&
    graphOrFormula.atoms[0].atomic_num <= 0
  ) {
    return resolveSubatomicParticleInfo(graphOrFormula.atoms[0]).symbol;
  }
  const base = formatFormulaSubscript(formatDisplayFormula(graphOrFormula));
  if (typeof graphOrFormula !== 'string' && graphOrFormula?.atoms?.length) {
    const netCharge = graphOrFormula.atoms.reduce((acc, a) => acc + (a.formal_charge || 0), 0);
    if (netCharge !== 0) {
      return `${base}${formatFormalChargeSuperscript(netCharge)}`;
    }
  }
  return base;
}

/**
 * 清洗节点标题末尾的冗余括号分子式与硬编码相态箭头（如 “水（H₂O）” -> “水”、“二氧化氮 ↑” -> “二氧化氮”、“二氧化锰（MnO₂↓）” -> “二氧化锰”），
 * 同时保留有区分意义的中文状态标注（如 “（水合物）”、“（无水）”、“（亚稳态）”）以及电子自旋符号（↑↓、↑↑）。
 */
export function stripFormulaSuffixFromTitle(title: string): string {
  let s = (title ?? '').trim();
  if (!s) return '';
  // 先剥离末尾独立的气体/沉淀箭头（排除电子自旋符号 ↑↓ / ↑↑）
  if (!/(?:↑↓|↑↑|↓↑)$/.test(s)) {
    s = s.replace(/\s*[↑↓]+$/u, '').trim();
  }
  // 匹配结尾的中/英文括号，且括号内不含汉字（即纯分子式/缩写/离子式/↑↓箭头）
  const m = /^(.*?)\s*[（(]([A-Za-z0-9₀₁₂₃₄₅₆₇₈₉()·+\-^↑↓\s,′']+)[）)]$/.exec(s);
  if (!m) return s;
  const base = m[1].trim();
  const inner = m[2].trim();
  if (!base) return s;
  // (2+)/(2-)/(III) 等是离子电荷或氧化态，属于名称本身，不能当作冗余分子式剥离
  if (/^[0-9]*[+\-−]$/.test(inner) || /^[IVXLCDM]+$/.test(inner)) return s;
  // 若括号内含数字/下标/↑↓/常见公式特征（如 H2O, p-TsOH, DIBAL-H, C7H4ClLiO3, NaCl, OH-），剥离避免与底部分子式和动态相态冲突
  const looksLikeFormulaOrAbbrev =
    /[0-9₀₁₂₃₄₅₆₇₈₉↑↓^+\-]/.test(inner) ||
    /^[A-Z][a-z]?(?:[A-Z][a-z]?|[0-9])*$/.test(inner) ||
    /^i-[A-Z]/.test(inner);
  return looksLikeFormulaOrAbbrev ? base : s;
}

/**
 * 清洗物质卡片的 spin_label 徽标：
 * 已有动态物理态徽标 (s)/(l)/(g)/(aq)，因此全局剥离冗余的气体/沉淀箭头标注（如 “红棕色气体 ↑”、“气体 ↑”、“沉淀 ↓”），
 * 仅保留真正的电子自旋态与角色标注（如 “单线态 ↑↓”、“三线态 ↑↑”、“单电子 ↑”、“原位催化剂”、“副产物”）。
 */
export function sanitizeNodeSpinLabel(label?: string): string | undefined {
  const s = (label ?? '').trim();
  if (!s) return undefined;
  // 保留真正的电子自旋 / 自由基 / 角色徽标
  if (/(?:↑↓|↑↑|↓↑|单电子|单线态|三线态|双自由基|自由基|催化剂|副产物|中间体|过渡态)/.test(s)) {
    return s;
  }
  // 剥离任何带气体/沉淀语义或末尾 ↑/↓ 的冗余相态徽标
  if (/[↑↓]/.test(s) || /(?:气体|沉淀|浑浊|固体)$/.test(s)) {
    return undefined;
  }
  return s;
}

interface CuratedMeasuredSpec {
  mpC: number;
  bpC: number;
  waterSoluble: boolean;
  /** 易挥发气体溶质在水相高于此温度时不再视作稳定水溶液而以气泡逸出 */
  gasEscapeC?: number;
  /** 可匹配多异构体时优先检查的标题关键词 */
  titleMatch?: RegExp;
  label?: string;
}

const CURATED_MEASURED_PHYS: Record<string, CuratedMeasuredSpec[]> = {
  // 常见无机小分子、气体与单质
  H2: [{ mpC: -259.2, bpC: -252.9, waterSoluble: false, label: 'H₂' }],
  O2: [{ mpC: -218.8, bpC: -183.0, waterSoluble: false, label: 'O₂' }],
  O3: [{ mpC: -192.5, bpC: -111.9, waterSoluble: false, label: 'O₃' }],
  N2: [{ mpC: -210.0, bpC: -195.8, waterSoluble: false, label: 'N₂' }],
  NO: [{ mpC: -163.6, bpC: -151.7, waterSoluble: false, label: 'NO' }],
  NO2: [{ mpC: -11.2, bpC: 21.15, waterSoluble: false, label: 'NO₂' }],
  N2O: [{ mpC: -90.8, bpC: -88.5, waterSoluble: false, label: 'N₂O' }],
  ClO2: [{ mpC: -59.0, bpC: 11.0, waterSoluble: false, label: 'ClO₂' }],
  CO2: [{ mpC: -78.5, bpC: -78.5, waterSoluble: false, label: 'CO₂' }],
  CO: [{ mpC: -205.0, bpC: -191.5, waterSoluble: false, label: 'CO' }],
  CHNS: [{ mpC: -110.0, bpC: 25.0, waterSoluble: true, gasEscapeC: 20, label: 'HNCS' }],
  O2S: [{ mpC: -72.0, bpC: -10.0, waterSoluble: true, gasEscapeC: 60, label: 'SO₂' }],
  O3S: [{ mpC: 16.9, bpC: 45.0, waterSoluble: false, label: 'SO₃' }],
  H2S: [{ mpC: -85.5, bpC: -60.3, waterSoluble: true, gasEscapeC: 20, label: 'H₂S' }],
  H3N: [{ mpC: -77.7, bpC: -33.3, waterSoluble: true, gasEscapeC: 60, label: 'NH₃' }],
  H3P: [{ mpC: -133.8, bpC: -87.7, waterSoluble: false, label: 'PH₃' }],
  FH: [{ mpC: -83.6, bpC: 19.5, waterSoluble: true, gasEscapeC: 60, label: 'HF' }],
  ClH: [{ mpC: -114.2, bpC: -85.1, waterSoluble: true, gasEscapeC: 60, label: 'HCl' }],
  BrH: [{ mpC: -86.9, bpC: -66.4, waterSoluble: true, gasEscapeC: 60, label: 'HBr' }],
  HI: [{ mpC: -50.8, bpC: -35.4, waterSoluble: true, gasEscapeC: 60, label: 'HI' }],
  F2: [{ mpC: -219.7, bpC: -188.1, waterSoluble: false, label: 'F₂' }],
  Cl2: [{ mpC: -101.5, bpC: -34.0, waterSoluble: false, label: 'Cl₂' }],
  Br2: [{ mpC: -7.2, bpC: 58.8, waterSoluble: false, label: 'Br₂' }],
  I2: [{ mpC: 113.7, bpC: 184.3, waterSoluble: false, label: 'I₂' }],
  F4Si: [{ mpC: -90.2, bpC: -86.0, waterSoluble: false, label: 'SiF₄' }],
  P4: [{ mpC: 44.1, bpC: 280.5, waterSoluble: false, label: 'P₄' }],
  P4S3: [{ mpC: 172.5, bpC: 408.0, waterSoluble: false, label: 'P₄S₃' }],
  // 七氧化二锰：暗红/深绿色油状液体，mp 5.9 °C，约 95 °C 分解（不能按金属氧化物默认固体）
  Mn2O7: [{ mpC: 5.9, bpC: 95.0, waterSoluble: true, label: 'Mn₂O₇' }],
  // 常见烃类（含 C4 异构体区分）
  CH4: [{ mpC: -182.5, bpC: -161.5, waterSoluble: false, label: 'CH₄' }],
  C2H4: [{ mpC: -169.2, bpC: -103.7, waterSoluble: false, label: 'C₂H₄' }],
  C2H6: [{ mpC: -182.8, bpC: -88.6, waterSoluble: false, label: 'C₂H₆' }],
  C3H6: [
    { mpC: -127.6, bpC: -32.8, waterSoluble: false, titleMatch: /环丙烷/, label: '环丙烷' },
    { mpC: -185.2, bpC: -47.6, waterSoluble: false, label: '丙烯' },
  ],
  C3H8: [{ mpC: -187.7, bpC: -42.1, waterSoluble: false, label: 'C₃H₈' }],
  C4H10: [
    { mpC: -159.6, bpC: -11.7, waterSoluble: false, titleMatch: /异丁烷|2-甲基丙烷/, label: '异丁烷' },
    { mpC: -138.3, bpC: -0.5, waterSoluble: false, label: '正丁烷' },
  ],
  C4H8: [
    { mpC: -140.3, bpC: -6.9, waterSoluble: false, titleMatch: /异丁烯|2-甲基丙烯/, label: '异丁烯' },
    { mpC: -185.3, bpC: -6.3, waterSoluble: false, label: '丁烯' },
  ],
  // 水、无机酸、卤化物与常见溶剂/反应底物
  H2O: [{ mpC: 0.0, bpC: 100.0, waterSoluble: false, label: 'H₂O' }],
  H2O2: [{ mpC: -0.4, bpC: 150.2, waterSoluble: true, label: 'H₂O₂' }],
  H2O4S: [{ mpC: 10.3, bpC: 337.0, waterSoluble: true, label: 'H₂SO₄' }],
  HNO3: [{ mpC: -42.0, bpC: 83.0, waterSoluble: true, label: 'HNO₃' }],
  H3O4P: [{ mpC: 42.4, bpC: 158.0, waterSoluble: true, label: 'H₃PO₄' }],
  H3O3P: [{ mpC: 73.6, bpC: 200.0, waterSoluble: true, label: 'H₃PO₃' }],
  Cl3P: [{ mpC: -93.6, bpC: 76.1, waterSoluble: false, label: 'PCl₃' }],
  Cl3OP: [{ mpC: 1.2, bpC: 105.8, waterSoluble: false, label: 'POCl₃' }],
  Cl2OS: [{ mpC: -104.5, bpC: 74.6, waterSoluble: false, label: 'SOCl₂' }],
  // 常见无机路易斯酸金属卤化物（Hill 键按字母序：AlBr3, AlCl3, Br2Cu, Br3Fe, Cl2Cu, Cl2Pd, Cl2Zn, Cl3Fe, Cl4Sn, Cl4Ti）
  Br3Fe: [{ mpC: 200.0, bpC: 200.0, waterSoluble: true, label: 'FeBr₃' }],
  Cl3Fe: [{ mpC: 306.0, bpC: 316.0, waterSoluble: true, label: 'FeCl₃' }],
  AlCl3: [{ mpC: 192.4, bpC: 180.0, waterSoluble: true, label: 'AlCl₃' }],
  AlBr3: [{ mpC: 97.5, bpC: 255.0, waterSoluble: true, label: 'AlBr₃' }],
  Cl2Zn: [{ mpC: 290.0, bpC: 732.0, waterSoluble: true, label: 'ZnCl₂' }],
  Cl2Cu: [{ mpC: 498.0, bpC: 993.0, waterSoluble: true, label: 'CuCl₂' }],
  Br2Cu: [{ mpC: 498.0, bpC: 900.0, waterSoluble: true, label: 'CuBr₂' }],
  Cl2Pd: [{ mpC: 679.0, bpC: 679.0, waterSoluble: false, label: 'PdCl₂' }],
  Cl4Ti: [{ mpC: -24.1, bpC: 136.4, waterSoluble: false, label: 'TiCl₄' }],
  // 砷卤化物：AsF3 常温为无色发烟液体（mp -6°C / bp 57.8°C），AsF5 为气体（bp -53.1°C）
  AsF3: [{ mpC: -6.0, bpC: 57.8, waterSoluble: false, label: 'AsF₃' }],
  AsF5: [{ mpC: -79.8, bpC: -53.1, waterSoluble: false, label: 'AsF₅' }],
  Cl4Sn: [{ mpC: -33.0, bpC: 114.1, waterSoluble: false, label: 'SnCl₄' }],
  C8H19Al: [{ mpC: -80.0, bpC: 140.0, waterSoluble: false, label: 'DIBAL-H' }],
  C7H8: [{ mpC: -95.0, bpC: 110.6, waterSoluble: false, label: '甲苯' }],
  C6H6: [{ mpC: 5.5, bpC: 80.1, waterSoluble: false, label: '苯' }],
  C6H10: [{ mpC: -103.5, bpC: 83.0, waterSoluble: false, label: '环己烯' }],
  C3H6O: [{ mpC: -94.7, bpC: 56.1, waterSoluble: true, label: '丙酮' }],
  C3H8O: [{ mpC: -89.5, bpC: 82.6, waterSoluble: true, label: '异丙醇' }],
  C2H6O: [{ mpC: -114.1, bpC: 78.4, waterSoluble: true, label: '乙醇' }],
  CH4O: [{ mpC: -97.6, bpC: 64.7, waterSoluble: true, label: '甲醇' }],
  C2H4O2: [{ mpC: 16.6, bpC: 117.9, waterSoluble: true, label: '乙酸' }],
  C3H8O3: [{ mpC: 17.8, bpC: 290.0, waterSoluble: true, label: '丙三醇' }],
  C6H6O: [{ mpC: 40.5, bpC: 181.7, waterSoluble: false, label: '苯酚' }],
  C4H2O3: [{ mpC: 52.8, bpC: 202.0, waterSoluble: false, label: '马来酸酐' }],
  C9H8O3: [
    {
      mpC: 165.0,
      bpC: 295.0,
      waterSoluble: false,
      label: '纳迪克酸酐',
      titleMatch: /纳迪克酸酐|内迪克酸酐|降冰片烯.*酸酐|nadic|norbornene.*anhydride|oxatricyclo|diels.?alder/i,
    },
  ],
  C4H6: [
    {
      mpC: -108.9,
      bpC: -4.4,
      waterSoluble: false,
      label: '1,3-丁二烯',
      titleMatch: /丁二烯|butadiene|buta-1,3-diene/i,
    },
  ],
  C8H12: [
    {
      mpC: -101.0,
      bpC: 128.0,
      waterSoluble: false,
      label: '4-乙烯基环己烯',
      titleMatch: /乙烯基环己烯|vinylcyclohexene/i,
    },
  ],
  C4H9Br: [
    {
      mpC: -16.2,
      bpC: 73.1,
      waterSoluble: false,
      label: '2-溴-2-甲基丙烷',
      titleMatch: /2-溴-2-甲基丙烷|叔丁基溴|tert-butyl\s*bromide|2-bromo-2-methylpropane/i,
    },
    {
      mpC: -112.4,
      bpC: 101.6,
      waterSoluble: false,
      label: '1-溴丁烷',
      titleMatch: /1-溴丁烷|正溴丁烷|1-bromobutane|n-butyl\s*bromide/i,
    },
    {
      mpC: -111.9,
      bpC: 91.2,
      waterSoluble: false,
      label: '2-溴丁烷',
      titleMatch: /2-溴丁烷|仲丁基溴|2-bromobutane|sec-butyl\s*bromide/i,
    },
    {
      mpC: -118.5,
      bpC: 91.5,
      waterSoluble: false,
      label: '1-溴-2-甲基丙烷',
      titleMatch: /1-溴-2-甲基丙烷|异丁基溴|1-bromo-2-methylpropane|isobutyl\s*bromide/i,
    },
  ],
  C4H7Br: [
    {
      mpC: -115.0,
      bpC: 90.0,
      waterSoluble: false,
      label: '3-溴丁-1-烯',
      titleMatch: /3-溴丁-1-烯|3-溴-1-丁烯|3-bromobut-1-ene/i,
    },
    {
      mpC: -85.0,
      bpC: 104.0,
      waterSoluble: false,
      label: '1-溴丁-2-烯',
      titleMatch: /1-溴丁-2-烯|1-溴-2-丁烯|巴豆基溴|1-bromobut-2-ene|crotyl\s*bromide/i,
    },
  ],
  C7H8O3S: [{ mpC: 106.0, bpC: 140.0, waterSoluble: true, label: '对甲苯磺酸' }],
  C7H5ClO3: [{ mpC: 92.0, bpC: 220.0, waterSoluble: false, label: 'm-CPBA' }],
  // 金属碱、氧化物与无机盐
  HNaO: [{ mpC: 323.0, bpC: 1388.0, waterSoluble: true, label: 'NaOH' }],
  HKO: [{ mpC: 360.0, bpC: 1327.0, waterSoluble: true, label: 'KOH' }],
  HLiO: [{ mpC: 462.0, bpC: 924.0, waterSoluble: true, label: 'LiOH' }],
  AlH3O3: [{ mpC: 300.0, bpC: 1000.0, waterSoluble: false, label: 'Al(OH)₃' }],
  MnO2: [{ mpC: 535.0, bpC: 1200.0, waterSoluble: false, label: 'MnO₂' }],
  Cr2O3: [{ mpC: 2435.0, bpC: 4000.0, waterSoluble: false, label: 'Cr₂O₃' }],
  CrO3: [{ mpC: 197.0, bpC: 250.0, waterSoluble: true, label: 'CrO₃' }],
  KMnO4: [{ mpC: 240.0, bpC: 500.0, waterSoluble: true, label: 'KMnO₄' }],
  MnNaO4: [{ mpC: 170.0, bpC: 450.0, waterSoluble: true, label: 'NaMnO₄' }],
  Cr2K2O7: [{ mpC: 398.0, bpC: 500.0, waterSoluble: true, label: 'K₂Cr₂O₇' }],
  AlKO2: [{ mpC: 1650.0, bpC: 2500.0, waterSoluble: true, label: 'KAlO₂' }],
  AlNaO2: [{ mpC: 1650.0, bpC: 2500.0, waterSoluble: true, label: 'NaAlO₂' }],
  AlLiO2: [{ mpC: 1610.0, bpC: 2500.0, waterSoluble: false, label: 'LiAlO₂' }],
  Al2O3: [{ mpC: 2072.0, bpC: 2977.0, waterSoluble: false, label: 'Al₂O₃' }],
  K2O: [{ mpC: 740.0, bpC: 1500.0, waterSoluble: true, label: 'K₂O' }],
  Na2O: [{ mpC: 1132.0, bpC: 1950.0, waterSoluble: true, label: 'Na₂O' }],
  AlH4Li: [{ mpC: 150.0, bpC: 300.0, waterSoluble: false, label: 'LiAlH₄' }],
  BH4Na: [{ mpC: 400.0, bpC: 500.0, waterSoluble: true, label: 'NaBH₄' }],
  HNa: [{ mpC: 425.0, bpC: 800.0, waterSoluble: false, label: 'NaH' }],
  ClNa: [{ mpC: 801.0, bpC: 1465.0, waterSoluble: true, label: 'NaCl' }],
  ClK: [{ mpC: 770.0, bpC: 1420.0, waterSoluble: true, label: 'KCl' }],
  ClLi: [{ mpC: 605.0, bpC: 1382.0, waterSoluble: true, label: 'LiCl' }],
  BrNa: [{ mpC: 747.0, bpC: 1390.0, waterSoluble: true, label: 'NaBr' }],
  BrK: [{ mpC: 734.0, bpC: 1435.0, waterSoluble: true, label: 'KBr' }],
  INa: [{ mpC: 661.0, bpC: 1304.0, waterSoluble: true, label: 'NaI' }],
  IK: [{ mpC: 681.0, bpC: 1330.0, waterSoluble: true, label: 'KI' }],
  AgCl: [{ mpC: 455.0, bpC: 1547.0, waterSoluble: false, label: 'AgCl' }],
  AgBr: [{ mpC: 432.0, bpC: 1502.0, waterSoluble: false, label: 'AgBr' }],
  AgI: [{ mpC: 558.0, bpC: 1506.0, waterSoluble: false, label: 'AgI' }],
  BaO4S: [{ mpC: 1580.0, bpC: 2000.0, waterSoluble: false, label: 'BaSO₄' }],
  CCaO3: [{ mpC: 825.0, bpC: 1500.0, waterSoluble: false, label: 'CaCO₃' }],
  MnO4S: [{ mpC: 710.0, bpC: 850.0, waterSoluble: true, label: 'MnSO₄' }],
  K2O4S: [{ mpC: 1069.0, bpC: 1689.0, waterSoluble: true, label: 'K₂SO₄' }],
  Na2O4S: [{ mpC: 884.0, bpC: 1429.0, waterSoluble: true, label: 'Na₂SO₄' }],
  Na2O3S: [{ mpC: 33.4, bpC: 500.0, waterSoluble: true, label: 'Na₂SO₃' }],
  K2O3S: [{ mpC: 300.0, bpC: 600.0, waterSoluble: true, label: 'K₂SO₃' }],
  Na2O3S2: [{ mpC: 48.3, bpC: 100.0, waterSoluble: true, label: 'Na₂S₂O₃' }],
  Na2O6S4: [{ mpC: 200.0, bpC: 500.0, waterSoluble: true, label: 'Na₂S₄O₆' }],
  CuO4S: [{ mpC: 560.0, bpC: 650.0, waterSoluble: true, label: 'CuSO₄' }],
  // v0.8.0 三维晶相无机固体与硼酸盐/高氯酸盐实测物性
  Fe3O4: [{ mpC: 1597.0, bpC: 2623.0, waterSoluble: false, label: 'Fe₃O₄' }],
  Fe2O3: [{ mpC: 1565.0, bpC: 2400.0, waterSoluble: false, label: 'Fe₂O₃' }],
  B4Na2O7: [{ mpC: 743.0, bpC: 1575.0, waterSoluble: true, label: 'Na₂B₄O₇' }],
  B2O3: [{ mpC: 450.0, bpC: 1860.0, waterSoluble: true, label: 'B₂O₃' }],
  BHO2: [{ mpC: 176.0, bpC: 500.0, waterSoluble: true, label: 'HBO₂' }],
  BNaO2: [{ mpC: 966.0, bpC: 1434.0, waterSoluble: true, label: 'NaBO₂' }],
  BH3O3: [{ mpC: 170.9, bpC: 300.0, waterSoluble: true, label: 'H₃BO₃' }],
  ClKO3: [{ mpC: 356.0, bpC: 400.0, waterSoluble: true, label: 'KClO₃' }],
  ClKO4: [{ mpC: 610.0, bpC: 700.0, waterSoluble: true, label: 'KClO₄' }],
  ClNaO4: [{ mpC: 468.0, bpC: 550.0, waterSoluble: true, label: 'NaClO₄' }],
};

interface ParsedTempField {
  valueC: number | null;
  isDecomp: boolean;
  isSublime: boolean;
}

function parseTempField(raw: string | undefined): ParsedTempField {
  if (!raw) return { valueC: null, isDecomp: false, isSublime: false };
  const s = raw.trim().replace(/[−–—]/g, (m) => (m === '−' ? '-' : '–'));
  if (!s || s === '—' || s === '-' || s === '–') {
    return { valueC: null, isDecomp: false, isSublime: false };
  }
  const isDecomp = /分解|\bdec\.?\b/i.test(s);
  const isSublime = /升华|\bsubl\.?\b/i.test(s);
  // 拒绝明显描述溶液/浓度的字符串（如 "通常以 2M THF 溶液使用"、"THF / Et2O 溶液"）
  if (/溶液|溶剂|\b\d+(?:\.\d+)?\s*M\b/i.test(s) && !/°\s*C|℃|\bK\b/.test(s)) {
    return { valueC: null, isDecomp, isSublime };
  }
  // 优先匹配显式温度范围（如 "92–94 °C"）或带单位温度（如 "18.5 °C" / "300 K"）
  const rangeMatch = /(?:^|[\s(>~≈约])(-?\d+(?:\.\d+)?)\s*–\s*(-?\d+(?:\.\d+)?)\s*(°\s*C|℃|K)?/i.exec(s);
  if (rangeMatch) {
    const a = parseFloat(rangeMatch[1]);
    const b = parseFloat(rangeMatch[2]);
    const unit = (rangeMatch[3] ?? 'C').toUpperCase();
    if (Number.isFinite(a) && Number.isFinite(b)) {
      const avg = (a + b) * 0.5;
      const valC = unit === 'K' ? avg - 273.15 : avg;
      return { valueC: valC > -273.15 ? valC : null, isDecomp, isSublime };
    }
  }
  const unitMatch = /(-?\d+(?:\.\d+)?)\s*(°\s*C|℃|\bK\b)/i.exec(s);
  if (unitMatch) {
    const val = parseFloat(unitMatch[1]);
    const unit = unitMatch[2].toUpperCase();
    if (Number.isFinite(val)) {
      const valC = unit === 'K' ? val - 273.15 : val;
      return { valueC: valC > -273.15 ? valC : null, isDecomp, isSublime };
    }
  }
  // 仅当纯数字位于字符串开头（允许 > / < / ~ / ≈ / 约 前缀）且紧跟空白/结尾/括号，避免误抓取 "分解放 N2" 中的 2
  const leadMatch = /^[><~≈约\s]*(-?\d+(?:\.\d+)?)(?:\s*$|\s*[（(])/.exec(s);
  if (leadMatch) {
    const val = parseFloat(leadMatch[1]);
    if (Number.isFinite(val) && val > -273.15) {
      return { valueC: val, isDecomp, isSublime };
    }
  }
  return { valueC: null, isDecomp, isSublime };
}

function isSolubilityWaterSoluble(sol: string | undefined): boolean | null {
  if (!sol) return null;
  const s = sol.trim();
  if (!s || s === '—' || s === '-') return null;
  if (/不溶|难溶|几乎不溶|不溶于水|微溶/.test(s)) return false;
  if (/混溶|易溶|可溶|极易溶|溶于水/.test(s)) return true;
  return null;
}

let cachedKbLen = -1;
let cachedKbByTitle = new Map<string, SubstanceEntry>();
let cachedKbByFormula = new Map<string, SubstanceEntry>();

function getKbIndexes(): { byTitle: Map<string, SubstanceEntry>; byFormula: Map<string, SubstanceEntry> } {
  const all = getAllSubstances();
  if (all.length !== cachedKbLen) {
    const bt = new Map<string, SubstanceEntry>();
    const bf = new Map<string, SubstanceEntry>();
    const formulaCounts = new Map<string, number>();
    for (const entry of all) {
      const mpF = parseTempField(entry.mpC);
      const bpF = parseTempField(entry.bpC);
      const hasMeas = mpF.valueC !== null || bpF.valueC !== null || mpF.isDecomp || bpF.isDecomp;
      if (!hasMeas) continue;
      const tKey = stripFormulaSuffixFromTitle(entry.nameZh).toLowerCase();
      if (tKey && !bt.has(tKey)) bt.set(tKey, entry);
      for (const al of entry.aliases ?? []) {
        const ak = al.trim().toLowerCase();
        if (ak && !bt.has(ak)) bt.set(ak, entry);
      }
      const fk = canonicalFormulaKey(entry.formula);
      if (fk) {
        formulaCounts.set(fk, (formulaCounts.get(fk) ?? 0) + 1);
        if (!bf.has(fk)) bf.set(fk, entry);
      }
    }
    // 同分子式存在多个异构体条目，或含碳数 >= 3 的有机分子（存在大量构造异构体）时，
    // 清除纯分子式兜底索引，防止把正构异构体熔沸点张冠李戴给支链异构体（如 1-溴丁烷 vs 2-溴-2-甲基丙烷）
    for (const [fk, cnt] of formulaCounts.entries()) {
      const cMatch = /^C(\d+)/.exec(fk);
      const cNum = cMatch ? parseInt(cMatch[1], 10) : 0;
      if (cnt > 1 || cNum >= 3) bf.delete(fk);
    }
    cachedKbLen = all.length;
    cachedKbByTitle = bt;
    cachedKbByFormula = bf;
  }
  return { byTitle: cachedKbByTitle, byFormula: cachedKbByFormula };
}

function buildResult(
  state: PhysicalStateCode,
  source: PhysicalStateSource,
  mpC: number | null,
  bpC: number | null,
  tempC: number,
  reason: string
): PhysicalStateResult {
  const labelMap: Record<PhysicalStateCode, PhysicalStateResult['labelZh']> = {
    s: '固态',
    l: '液态',
    g: '气态',
    aq: '水溶液',
  };
  return {
    state,
    badge: `(${state})`,
    labelZh: labelMap[state],
    source,
    sourceLabel: source === 'measured' ? '实测值' : '估算值',
    mpC: mpC !== null ? Math.round(mpC * 10) / 10 : null,
    bpC: bpC !== null ? Math.round(bpC * 10) / 10 : null,
    tempC: Math.round(tempC * 10) / 10,
    reason,
  };
}

function decideStateFromPoints(
  formulaKey: string,
  tempC: number,
  solvent: SandboxSolvent,
  mpC: number,
  bpC: number | null,
  waterSoluble: boolean,
  gasEscapeC?: number
): PhysicalStateCode {
  // 纯水溶剂本身永不标为 (aq)
  if (formulaKey === 'H2O') {
    if (tempC < mpC) return 's';
    if (bpC !== null && tempC >= bpC) return 'g';
    return 'l';
  }
  // 仅当水相且处于液态水温度区间 (0..100 °C) 时检查水溶液形态
  if (solvent === 'water' && tempC >= 0 && tempC < 100 && waterSoluble) {
    if (gasEscapeC === undefined || tempC <= gasEscapeC) {
      return 'aq';
    }
  }
  if (tempC < mpC) return 's';
  if (bpC !== null && tempC >= bpC) return 'g';
  return 'l';
}

const ALKALI_METALS = new Set([3, 11, 19, 37, 55]);
const ALKALINE_EARTH_METALS = new Set([4, 12, 20, 38, 56]);
const METAL_ELEMENTS = new Set([
  3, 4, 11, 12, 13, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
  37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 55, 56,
  72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83,
]);

/** 基于元素周期表 vdw 半径（极化率 α ∝ r_vdw^3）推导 Joback 未收录共价元素的基团增量 */
function vdwGroupDelta(z: number): { dTb: number; dHf: number } {
  const el = ELEMENT_BY_Z.get(z);
  const r = el?.vdwRadius ?? (el?.covRadius ? el.covRadius + 65 : 175);
  const rRatio3 = Math.pow(r / 170, 3); // 相对于碳原子 vdw=170 pm
  return {
    dTb: 26.0 * rRatio3,
    dHf: 2.2 * rRatio3,
  };
}

/** 计算共价分子图重原子的连通分量数、环数、相邻表与单质特征 */
function analyzeHeavyTopology(graph: ChemGraph) {
  const heavyAtoms = graph.atoms.filter((a) => a.atomic_num !== 1);
  const heavyCount = heavyAtoms.length;
  const heavySet = new Set(heavyAtoms.map((a) => a.id));
  const heavyBonds = graph.bonds.filter((b) => heavySet.has(b.from) && heavySet.has(b.to));
  const atomById = new Map(graph.atoms.map((a) => [a.id, a]));
  const incBonds = new Map<number, typeof heavyBonds>();
  const hAdj = new Map<number, number[]>();
  for (const a of heavyAtoms) {
    incBonds.set(a.id, []);
    hAdj.set(a.id, []);
  }
  for (const b of heavyBonds) {
    incBonds.get(b.from)?.push(b);
    incBonds.get(b.to)?.push(b);
    hAdj.get(b.from)?.push(b.to);
    hAdj.get(b.to)?.push(b.from);
  }
  const visited = new Set<number>();
  let components = 0;
  for (const a of heavyAtoms) {
    if (visited.has(a.id)) continue;
    components += 1;
    const stack = [a.id];
    visited.add(a.id);
    while (stack.length > 0) {
      const u = stack.pop()!;
      for (const v of hAdj.get(u) ?? []) {
        if (!visited.has(v)) {
          visited.add(v);
          stack.push(v);
        }
      }
    }
  }
  const ringCount = Math.max(0, heavyBonds.length - heavyCount + components);

  // 通过 Tarjan 桥边识别属于任意环的重原子
  const inRingAtoms = new Set<number>();
  const bridgeEdges = new Set<number>();
  if (ringCount > 0) {
    const disc = new Map<number, number>();
    const low = new Map<number, number>();
    let timer = 0;
    const dfs = (u: number, parentBondId: number) => {
      timer += 1;
      disc.set(u, timer);
      low.set(u, timer);
      for (const b of incBonds.get(u) ?? []) {
        if (b.id === parentBondId) continue;
        const v = b.from === u ? b.to : b.from;
        if (!disc.has(v)) {
          dfs(v, b.id);
          low.set(u, Math.min(low.get(u)!, low.get(v)!));
          if (low.get(v)! > disc.get(u)!) {
            bridgeEdges.add(b.id);
          }
        } else {
          low.set(u, Math.min(low.get(u)!, disc.get(v)!));
        }
      }
    };
    for (const a of heavyAtoms) {
      if (!disc.has(a.id)) dfs(a.id, -1);
    }
    for (const b of heavyBonds) {
      if (!bridgeEdges.has(b.id)) {
        inRingAtoms.add(b.from);
        inRingAtoms.add(b.to);
      }
    }
  } else {
    for (const b of heavyBonds) bridgeEdges.add(b.id);
  }

  const totalH = (a: typeof heavyAtoms[number]): number => {
    let expH = 0;
    for (const b of graph.bonds) {
      const otherId = b.from === a.id ? b.to : b.to === a.id ? b.from : -1;
      if (otherId >= 0 && atomById.get(otherId)?.atomic_num === 1) expH += 1;
    }
    return Math.max(0, (a.implicit_h ?? 0) + expH);
  };

  // 识别共轭/芳香环原子（仅环内存在芳香键或环内多键，排除孤立脂肪环酮 C=O），用于区分平面稠环与 3D 饱和桥环笼
  const conjRingAtoms = new Set<number>();
  for (const a of heavyAtoms) {
    if (!inRingAtoms.has(a.id)) continue;
    const bs = incBonds.get(a.id) ?? [];
    const hasRingMultiple = bs.some(
      (b) =>
        inRingAtoms.has(b.from === a.id ? b.to : b.from) &&
        (b.is_aromatic || b.order >= 2)
    );
    if (a.is_aromatic || hasRingMultiple) {
      conjRingAtoms.add(a.id);
    }
  }

  // 计算重原子图直径（用于球形度/紧致度 compactness = heavyCount / (diam + 1)）
  let graphDiameter = Math.max(0, heavyCount - 1);
  if (heavyCount >= 2 && heavyCount <= 40 && components === 1) {
    let maxD = 0;
    for (const start of heavyAtoms) {
      const dist = new Map<number, number>([[start.id, 0]]);
      const q: number[] = [start.id];
      while (q.length > 0) {
        const cur = q.shift()!;
        const d0 = dist.get(cur)!;
        if (d0 > maxD) maxD = d0;
        for (const nb of hAdj.get(cur) ?? []) {
          if (!dist.has(nb)) {
            dist.set(nb, d0 + 1);
            q.push(nb);
          }
        }
      }
    }
    graphDiameter = maxD;
  }
  const compactness = heavyCount / (graphDiameter + 1);

  // 严格区分 3D 桥环笼状塑晶骨架（如降冰片烷/樟脑/金刚烷）与平面稠环/甾体并环（如蒽/芘/雌二醇/十氢萘）：
  // 真实 3D 桥环笼的桥头原子均为非共轭饱和环原子，且彼此不直接相连（排除并环共有边两端相邻的 fused junction）。
  let isBridgedCage = false;
  let bridgeheadCount = 0;
  if (ringCount >= 2 && heavyCount <= 22 && compactness >= 1.55) {
    const ringAdj = new Map<number, Set<number>>();
    for (const id of inRingAtoms) ringAdj.set(id, new Set());
    for (const b of heavyBonds) {
      if (!bridgeEdges.has(b.id) && inRingAtoms.has(b.from) && inRingAtoms.has(b.to)) {
        ringAdj.get(b.from)?.add(b.to);
        ringAdj.get(b.to)?.add(b.from);
      }
    }
    const allRingJunctions = new Set<number>();
    for (const id of inRingAtoms) {
      if ((ringAdj.get(id)?.size ?? 0) >= 3) allRingJunctions.add(id);
    }
    // 孤立饱和桥头：自身非共轭、环度 >= 3，且不与任何其他环交汇点直接相连（严格排除并环共享边）
    const isolatedBridgeheads: number[] = [];
    for (const id of allRingJunctions) {
      if (conjRingAtoms.has(id)) continue;
      const rNbs = ringAdj.get(id)!;
      const touchesOtherJunction = [...rNbs].some((nb) => allRingJunctions.has(nb));
      if (!touchesOtherJunction) {
        isolatedBridgeheads.push(id);
      }
    }
    bridgeheadCount = isolatedBridgeheads.length;
    if (isolatedBridgeheads.length >= 2) {
      for (let i = 0; i < isolatedBridgeheads.length && !isBridgedCage; i++) {
        const u = isolatedBridgeheads[i];
        const seenR = new Set<number>([u]);
        const q = [u];
        while (q.length > 0) {
          const cur = q.shift()!;
          if (cur !== u && isolatedBridgeheads.includes(cur)) {
            isBridgedCage = true;
            break;
          }
          for (const nb of ringAdj.get(cur) ?? []) {
            if (!seenR.has(nb)) {
              seenR.add(nb);
              q.push(nb);
            }
          }
        }
      }
    }
  }

  return {
    heavyAtoms,
    heavyCount,
    heavyBonds,
    atomById,
    incBonds,
    hAdj,
    components,
    ringCount,
    inRingAtoms,
    conjRingAtoms,
    bridgeEdges,
    totalH,
    isBridgedCage,
    bridgeheadCount,
    graphDiameter,
    compactness,
  };
}

/** 计算共价分子图拓扑旋转对称数 σ（基于 3 轮 Weisfeiler–Lehman 轨道等价划分，芳香/共轭环键规范化避免 Kekulé 假破缺，支持 Td/Oh/D6h/D3h/D2h/C2v） */
function estimateSymmetryNumber(topo: ReturnType<typeof analyzeHeavyTopology>): number {
  const { heavyAtoms, incBonds, inRingAtoms, totalH, ringCount, isBridgedCage, bridgeheadCount } = topo;
  const n = heavyAtoms.length;
  if (n <= 1) return 1;

  // 识别共轭/芳香环原子（排除孤立脂肪环酮 C=O）
  const conjRingAtom = new Set<number>();
  for (const a of heavyAtoms) {
    if (!inRingAtoms.has(a.id)) continue;
    const bs = incBonds.get(a.id) ?? [];
    const hasRingMultiple = bs.some(
      (b) =>
        inRingAtoms.has(b.from === a.id ? b.to : b.from) &&
        (b.is_aromatic || b.order >= 2)
    );
    if (a.is_aromatic || hasRingMultiple) {
      conjRingAtom.add(a.id);
    }
  }

  let labels = new Map<number, string>();
  for (const a of heavyAtoms) {
    const bs = incBonds.get(a.id) ?? [];
    labels.set(a.id, `${a.atomic_num}:${bs.length}:${totalH(a)}:${conjRingAtom.has(a.id) ? 1 : 0}`);
  }
  for (let round = 0; round < 3; round++) {
    const next = new Map<number, string>();
    for (const a of heavyAtoms) {
      const nbs = (incBonds.get(a.id) ?? [])
        .map((b) => {
          const other = b.from === a.id ? b.to : b.from;
          const bondTag =
            b.is_aromatic || (conjRingAtom.has(a.id) && conjRingAtom.has(other))
              ? 'a'
              : String(b.order);
          return `${bondTag}@${labels.get(other)}`;
        })
        .sort()
        .join(',');
      next.set(a.id, `${labels.get(a.id)}|${nbs}`);
    }
    labels = next;
  }
  const orbits = new Map<string, number>();
  for (const l of labels.values()) orbits.set(l, (orbits.get(l) ?? 0) + 1);
  const orbitCounts = [...orbits.values()].sort((a, b) => a - b);

  // 严格按点群轨道分解判定中心八面体/四面体对称（零原子数上限硬编码）：
  // 唯一中心原子（唯一大小为 1 的轨道）度为 6/4，且其余所有轨道大小均为 6/4 的整数倍
  if (orbitCounts.length >= 2 && orbitCounts[0] === 1) {
    const centerLabel = [...orbits.entries()].find(([, cnt]) => cnt === 1)?.[0];
    const centerAtom = centerLabel
      ? heavyAtoms.find((a) => labels.get(a.id) === centerLabel)
      : undefined;
    const centerDeg = centerAtom ? (incBonds.get(centerAtom.id)?.length ?? 0) : 0;
    const restOrbits = orbitCounts.slice(1);
    if (centerDeg === 6 && restOrbits.every((c) => c % 6 === 0)) return 24;
    if (centerDeg === 4 && restOrbits.every((c) => c % 4 === 0)) return 12;
  }
  // Td 桥环笼（如金刚烷：3 环、4 等价桥头 + 6 等价亚甲基）-> σ = 12
  if (isBridgedCage && ringCount >= 3 && bridgeheadCount >= 4 && orbits.size === 2 && orbitCounts[0] === 4 && orbitCounts[1] === 6) {
    return 12;
  }
  // 全等价单环：苯 D6h -> σ=12；环己烷椅式 D3d -> σ=6；环戊烷赝旋转 -> σ=2
  if (orbits.size === 1 && ringCount === 1 && n >= 5) {
    if (conjRingAtom.size === n) return 2 * n;
    return n === 6 ? 6 : 2;
  }
  // 六取代 D6h 芳环（如六甲苯、六氯苯、六氟苯：所有轨道均为 6 的倍数）-> σ = 12
  if (ringCount === 1 && conjRingAtom.size === 6 && orbitCounts.every((c) => c % 6 === 0)) {
    return 12;
  }
  // 1,3,5-三取代 D3h 芳环（如均三甲苯：所有轨道均为 3 的倍数）-> σ = 6
  if (ringCount === 1 && conjRingAtom.size === 6 && orbitCounts.every((c) => c % 3 === 0)) {
    return 6;
  }
  if (n <= 30) {
    const oddCounts = orbitCounts.filter((c) => c % 2 === 1);
    const evenCounts = orbitCounts.filter((c) => c % 2 === 0);
    if (oddCounts.length === 0) {
      // D2h 稠环（萘/蒽/芘）或 D2h 对位二取代苯（对二甲苯/对二氯苯/对苯二酚/联苯）-> σ = 4
      const quadOrbitCount = evenCounts.filter((c) => c % 4 === 0).length;
      if (ringCount >= 2 && quadOrbitCount >= 2 && n >= 10) return 4;
      if (ringCount === 1 && conjRingAtom.size === 6 && quadOrbitCount >= 1 && evenCounts.includes(2)) return 4;
      return 2;
    }
    // C2v / C2 轴上含 1–3 个固定原子（如薁、吡啶、咔唑、甲苯、尿素）-> σ = 2
    if (oddCounts.length <= 3 && oddCounts.every((c) => c === 1) && evenCounts.length >= 2) {
      return 2;
    }
  }
  return 1;
}

/** 计算分子拓扑柔性度（分离无环链旋转键 phiChain 与总有效柔性度 phiEff，用于 Yalkowsky UPPER 熵与长链烷烃渐近焓） */
function estimateFlexibilityMetrics(topo: ReturnType<typeof analyzeHeavyTopology>): {
  phi: number;
  phiChain: number;
  flexAliphaticRings: number;
} {
  const { heavyAtoms, heavyBonds, atomById, incBonds, inRingAtoms, bridgeEdges, totalH, ringCount, isBridgedCage } = topo;
  let phi = 0;
  let phiChain = 0;

  const isCarbonylC = (id: number) => {
    const a = atomById.get(id);
    if (!a || a.atomic_num !== 6) return false;
    return (incBonds.get(id) ?? []).some(
      (b) => b.order === 2 && atomById.get(b.from === id ? b.to : b.from)?.atomic_num === 8
    );
  };
  const isConjRingC = (id: number) => {
    const a = atomById.get(id);
    if (!a || !inRingAtoms.has(id)) return false;
    return Boolean(a.is_aromatic) || (incBonds.get(id) ?? []).some((b) => inRingAtoms.has(b.from === id ? b.to : b.from) && (b.is_aromatic || b.order >= 2));
  };

  for (const b of heavyBonds) {
    if (b.order !== 1 || b.is_aromatic) continue;
    const u = atomById.get(b.from);
    const v = atomById.get(b.to);
    if (!u || !v) continue;
    const uDeg = incBonds.get(u.id)?.length ?? 0;
    const vDeg = incBonds.get(v.id)?.length ?? 0;
    if (!bridgeEdges.has(b.id)) continue;

    // 排除酰胺 C(=O)–N 与 尿素/酰亚胺 部分双键（共轭刚性平面）
    const isAmideCN =
      (u.atomic_num === 7 && isCarbonylC(v.id)) ||
      (v.atomic_num === 7 && isCarbonylC(u.id));
    if (isAmideCN) continue;

    // 酯 C(=O)–O 部分共轭减半
    const isEsterCO =
      (u.atomic_num === 8 && isCarbonylC(v.id)) ||
      (v.atomic_num === 8 && isCarbonylC(u.id));
    // 芳环–羰基 / 芳环–芳环 / 芳环–硝基 共轭受限
    const isArConj =
      (isConjRingC(u.id) && (isCarbonylC(v.id) || isConjRingC(v.id) || v.atomic_num === 7)) ||
      (isConjRingC(v.id) && (isCarbonylC(u.id) || isConjRingC(u.id) || u.atomic_num === 7));
    // 两端均在环内（联芳基/联环烷基）、或直接连在环上的大位阻桥连杂原子（Ar–P / Cy–P / Ar–O–Ar）、或端基叔丁基/三甲基硅基主轴键均受空间位阻锁死
    const uInRing = inRingAtoms.has(u.id);
    const vInRing = inRingAtoms.has(v.id);
    const isBulkyQuatAxis = (atom: typeof u, deg: number) => {
      if (deg < 4 || (atom.atomic_num !== 6 && atom.atomic_num !== 14)) return false;
      const termCh3 = (incBonds.get(atom.id) ?? []).filter((eb) => {
        const oid = eb.from === atom.id ? eb.to : eb.from;
        const oa = atomById.get(oid);
        return oa && oa.atomic_num === 6 && (incBonds.get(oid)?.length ?? 0) === 1;
      }).length;
      return termCh3 >= 3;
    };
    const isRingAttachedRigid =
      (uInRing && vInRing) ||
      (uInRing && (v.atomic_num === 15 || v.atomic_num === 16 || v.atomic_num === 14 || v.atomic_num === 5)) ||
      (vInRing && (u.atomic_num === 15 || u.atomic_num === 16 || u.atomic_num === 14 || u.atomic_num === 5)) ||
      isBulkyQuatAxis(u, uDeg) ||
      isBulkyQuatAxis(v, vDeg);

    if (uDeg >= 2 && vDeg >= 2) {
      if (isRingAttachedRigid) {
        phi += 0.30;
      } else if (isArConj) {
        phi += 0.35;
      } else if (isEsterCO) {
        phi += 0.50;
      } else if (uInRing || vInRing) {
        // 环外直接取代单键（如 Ar–iPr、Ar–OMe、Cy–N=C）受环平面与邻位位阻限制，构象自由度约为无环烷烃单键的 0.45 倍
        phi += 0.45;
      } else {
        phi += 1.0;
        // 仅脂肪族柔性链单键计入长链聚乙烯式结晶焓增长
        if ((u.atomic_num === 6 || u.atomic_num === 8) && (v.atomic_num === 6 || v.atomic_num === 8)) {
          phiChain += 1.0;
        }
      }
    } else if (
      (u.atomic_num === 8 && totalH(u) >= 1 && uDeg === 1 && !isCarbonylC(v.id)) ||
      (v.atomic_num === 8 && totalH(v) >= 1 && vDeg === 1 && !isCarbonylC(u.id))
    ) {
      // 仅脂肪族醇羟基有可旋转 H 贡献（羧酸/酚羟基在晶格中形成平面氢键）
      const otherId = u.atomic_num === 8 ? v.id : u.id;
      if (!isConjRingC(otherId)) {
        phi += 0.5;
      }
    }
  }

  // 非芳香、非桥环的柔性饱和环（如环戊烷、环己烷、十氢萘、DBU、18-冠-6）存在环折叠构象熵
  let flexAliphaticRings = 0;
  if (ringCount > 0 && !isBridgedCage) {
    let aliphRingAtoms = 0;
    for (const id of inRingAtoms) {
      const a = atomById.get(id);
      if (a && !isConjRingC(id)) aliphRingAtoms += 1;
    }
    if (aliphRingAtoms >= 4) {
      // 大环（如 18-冠-6，18 原子 1 环）按额外非刚性环键折算
      if (ringCount === 1 && aliphRingAtoms >= 8) {
        phi += (aliphRingAtoms - 6) * 0.45;
        phiChain += (aliphRingAtoms - 6) * 0.35;
      } else {
        flexAliphaticRings = Math.max(1, Math.round((aliphRingAtoms / Math.max(1, inRingAtoms.size)) * ringCount));
      }
    }
  }
  void heavyAtoms;
  return { phi, phiChain, flexAliphaticRings };
}

/** 第一性原理 Eyring/Arrhenius 单分子热分解温度 Td (K) 估算（无硬编码上限，由最弱断键能垒与活性位点数决定） */
function estimateThermalDecompositionK(topo: ReturnType<typeof analyzeHeavyTopology>): { tdK: number; motif: string } {
  const { heavyAtoms, heavyBonds, atomById, incBonds, inRingAtoms, totalH } = topo;
  let peroxideCount = 0;
  let azoAzideCount = 0;
  let acetalCount = 0;
  let ohCount = 0;
  let carbonylPolarCount = 0;
  let aliphaticBondCount = 0;
  let aromaticAtomCount = 0;

  for (const b of heavyBonds) {
    const a1 = atomById.get(b.from);
    const a2 = atomById.get(b.to);
    if (!a1 || !a2) continue;
    if (a1.atomic_num === 8 && a2.atomic_num === 8 && b.order === 1) peroxideCount += 1;
    if (a1.atomic_num === 7 && a2.atomic_num === 7 && b.order >= 2) azoAzideCount += 1;
    if (b.order === 1 && !a1.is_aromatic && !a2.is_aromatic) aliphaticBondCount += 1;
  }
  for (const a of heavyAtoms) {
    const bs = incBonds.get(a.id) ?? [];
    if (a.is_aromatic) aromaticAtomCount += 1;
    if (a.atomic_num === 8 && totalH(a) >= 1) ohCount += 1;
    if (a.atomic_num === 6) {
      const singleO = bs.filter((b) => b.order === 1 && atomById.get(b.from === a.id ? b.to : b.from)?.atomic_num === 8).length;
      const doubleO = bs.some((b) => b.order === 2 && atomById.get(b.from === a.id ? b.to : b.from)?.atomic_num === 8);
      if (singleO >= 2 && !doubleO) acetalCount += 1;
      if (doubleO && (singleO >= 1 || bs.some((b) => atomById.get(b.from === a.id ? b.to : b.from)?.atomic_num === 7))) {
        carbonylPolarCount += 1;
      }
    }
  }

  let eaKj = 250;
  let nLabile = Math.max(1, aliphaticBondCount);
  let motif = '脂肪族共价键热裂解';
  if (azoAzideCount > 0) {
    eaKj = 130;
    nLabile = azoAzideCount;
    motif = '偶氮/叠氮键热解';
  } else if (peroxideCount > 0) {
    eaKj = 145;
    nLabile = peroxideCount;
    motif = '过氧键均裂热解';
  } else if (acetalCount > 0 || ohCount >= 4) {
    eaKj = 185;
    nLabile = Math.max(1, acetalCount * 2 + ohCount);
    motif = ohCount >= 4 ? '多羟基脱水/缩醛热分解' : '缩醛/半缩醛热分解';
  } else if (carbonylPolarCount > 0 || ohCount > 0) {
    eaKj = 215;
    nLabile = Math.max(1, carbonylPolarCount + ohCount);
    motif = '极性官能团消除热分解';
  } else if (aromaticAtomCount >= heavyAtoms.length * 0.6 && inRingAtoms.size > 0) {
    eaKj = 350;
    nLabile = Math.max(1, aromaticAtomCount);
    motif = '芳香骨架热解';
  } else if (heavyAtoms.length > 0 && heavyAtoms.every((a) => a.atomic_num === 6 || a.atomic_num === 9)) {
    eaKj = 310;
    nLabile = Math.max(1, heavyBonds.length);
    motif = '全氟/碳氟骨架热解';
  }

  // Eyring/Arrhenius 特征分解速率 k_d ≈ 0.01 s^-1（约分钟级明显分解），A ≈ N_labile * 1e14 s^-1
  const tdK = (eaKj * 1000) / (R_GAS_J * Math.log(Math.max(1, nLabile) * 1e14 / 1e-2));
  return { tdK: Math.max(200, tdK), motif };
}

/**
 * 第一性原理共价分子熔沸点引擎（v1.3 重构版）：
 * - 沸点 Tb：扩展 Joback–Reid + 完整复合官能团（砜/亚砜/磺酰胺/N-氧化物/酰亚胺/尿素/内酯/内酰胺/硼酸/酸酐/环酮）
 *   + Marrero–Gani 二阶相互作用（邻位分子内氢键削弱、多氟屏蔽、非交替偶极）+ Stein–Brown (1994) 渐近饱和校正；
 * - 熔点 Tm：Tb 锚定内聚焓 + 晶体合作氢键/偶极/卤键网络焓 + 脂肪族柔性链堆叠焓，除以 Yalkowsky UPPER 完整熔化熵
 *   （精确对称数 σ、有效柔性度 Φ、饱和环折叠熵、大分子天平动熵与 3D 桥环/球形塑晶转子相修正）；
 * - 零分子式/名称硬编码，全部由分子图拓扑与物理化学基本方程决定。
 */
function estimateCovalentPoints(topo: ReturnType<typeof analyzeHeavyTopology>): {
  tbC: number | null;
  tmC: number;
  decompC: number | null;
  decompMotif: string | null;
  groups: number;
  phi: number;
  sigma: number;
} {
  const { heavyAtoms, heavyCount, atomById, incBonds, inRingAtoms, totalH, isBridgedCage, compactness } = topo;
  const used = new Set<number>();
  let sumTb = 0;
  let crystalCohesionKj = 0;
  let groupCount = 0;

  // 统计用于二阶效应的关键基元计数
  let nCooh = 0;
  let nAmideNh = 0;
  let nArOh = 0;
  let nAliphOh = 0;
  let nRingNh = 0;
  let nRingSp2N = 0;
  let nArNh2 = 0;
  let nNitro = 0;
  let nPhenolAtomIds: number[] = [];
  let nHbaOrthoAttachAtomIds: number[] = [];

  const getNeighbors = (id: number) =>
    (incBonds.get(id) ?? [])
      .map((b) => ({ bond: b, atom: atomById.get(b.from === id ? b.to : b.from) }))
      .filter((x): x is { bond: typeof topo.heavyBonds[number]; atom: typeof heavyAtoms[number] } => Boolean(x.atom));

  const conjRingAtoms = new Set<number>();
  for (const a of heavyAtoms) {
    if (!inRingAtoms.has(a.id)) continue;
    const bs = incBonds.get(a.id) ?? [];
    if (
      a.is_aromatic ||
      bs.some((b) => inRingAtoms.has(b.from === a.id ? b.to : b.from) && (b.is_aromatic || b.order >= 2))
    ) {
      conjRingAtoms.add(a.id);
    }
  }

  // 1A) 优先识别含 S / P / B / N-oxide / Nitro 强极性复合官能团
  for (const a of heavyAtoms) {
    if (used.has(a.id)) continue;
    const nbs = getNeighbors(a.id);

    // 砜 (-SO2-) / 亚砜 (-S(=O)-) / 磺酰胺 (-SO2NH-) / 磺酸 (-SO3H) / 亚砜氯 (SOCl2)
    if (a.atomic_num === 16) {
      const termOs = nbs.filter(
        ({ bond, atom }) =>
          atom.atomic_num === 8 &&
          !used.has(atom.id) &&
          (incBonds.get(atom.id)?.length ?? 0) === 1 &&
          totalH(atom) === 0 &&
          (bond.order === 2 || (a.formal_charge > 0 && atom.formal_charge < 0))
      );
      if (termOs.length >= 2) {
        const ohNb = nbs.find(({ bond, atom }) => bond.order === 1 && atom.atomic_num === 8 && !used.has(atom.id) && totalH(atom) >= 1 && (incBonds.get(atom.id)?.length ?? 0) === 1);
        const nNb = nbs.find(({ bond, atom }) => bond.order === 1 && atom.atomic_num === 7 && !used.has(atom.id));
        used.add(a.id);
        termOs.forEach(({ atom }) => used.add(atom.id));
        if (ohNb) {
          used.add(ohNb.atom.id);
          sumTb += 235.0;
          crystalCohesionKj += 10.5;
        } else if (nNb) {
          used.add(nNb.atom.id);
          const hn = totalH(nNb.atom);
          sumTb += hn >= 2 ? 225.0 : hn === 1 ? 205.0 : 165.0;
          crystalCohesionKj += hn >= 1 ? 9.0 * Math.min(2, hn) : 5.0;
        } else {
          // 若 S 直接连有全氟烷基（如 -CF3，三氟甲磺酸酐/三氟甲磺酸酯），强低极化率氟壳层屏蔽显著削弱 SO2 沸点增量
          const hasPerfluoroNb = nbs.some(
            ({ atom }) =>
              atom.atomic_num === 6 &&
              getNeighbors(atom.id).filter(({ atom: fa }) => fa.atomic_num === 9).length >= 2
          );
          sumTb += hasPerfluoroNb ? 72.0 : inRingAtoms.has(a.id) ? 178.0 : 165.0;
          crystalCohesionKj += hasPerfluoroNb ? 1.0 : 5.5;
        }
        groupCount += 1;
        continue;
      } else if (termOs.length === 1) {
        const halNbs = nbs.filter(({ atom }) => atom.atomic_num === 17 || atom.atomic_num === 35);
        used.add(a.id);
        used.add(termOs[0].atom.id);
        if (halNbs.length >= 2) {
          // 如 SOCl2：S=O 核 + 两个外围 Cl 留给步骤 2
          sumTb += 82.0;
        } else {
          sumTb += 152.0;
          crystalCohesionKj += 4.5;
        }
        groupCount += 1;
        continue;
      }
    }

    // 磷酰基 P=O
    if (a.atomic_num === 15) {
      const dblO = nbs.find(({ bond, atom }) => bond.order === 2 && atom.atomic_num === 8 && !used.has(atom.id) && (incBonds.get(atom.id)?.length ?? 0) === 1);
      if (dblO) {
        used.add(a.id);
        used.add(dblO.atom.id);
        sumTb += 102.0;
        crystalCohesionKj += 3.0;
        groupCount += 1;
        continue;
      }
    }

    // 硼酸 -B(OH)2（形成强二聚/层状氢键晶体）
    if (a.atomic_num === 5) {
      const ohNbs = nbs.filter(({ bond, atom }) => bond.order === 1 && atom.atomic_num === 8 && !used.has(atom.id) && totalH(atom) >= 1 && (incBonds.get(atom.id)?.length ?? 0) === 1);
      if (ohNbs.length >= 2) {
        used.add(a.id);
        ohNbs.forEach(({ atom }) => used.add(atom.id));
        sumTb += 188.0 + (ohNbs.length - 2) * 35.0;
        crystalCohesionKj += 13.5;
        groupCount += 1;
        continue;
      }
    }

    // 硝基 -NO2 与 半极性 N-氧化物 ([N+]-[O-])
    if (a.atomic_num === 7) {
      const termOs = nbs.filter(
        ({ atom }) => atom.atomic_num === 8 && !used.has(atom.id) && (incBonds.get(atom.id)?.length ?? 0) === 1 && totalH(atom) === 0
      );
      if (termOs.length === 2) {
        used.add(a.id);
        used.add(termOs[0].atom.id);
        used.add(termOs[1].atom.id);
        sumTb += 152.54;
        nNitro += 1;
        const cNb = nbs.find(({ atom }) => atom.atomic_num === 6)?.atom;
        if (cNb && conjRingAtoms.has(cNb.id)) {
          nHbaOrthoAttachAtomIds.push(cNb.id);
          crystalCohesionKj += 3.2;
        } else {
          crystalCohesionKj += 2.0;
        }
        groupCount += 1;
        continue;
      }
      if (termOs.length === 1 && a.formal_charge > 0 && termOs[0].atom.formal_charge < 0) {
        // 半极性 N→O 强偶极（如吡啶-N-氧化物、NMMO、TMAO，偶极矩 ~4.3–5.0 D）
        used.add(a.id);
        used.add(termOs[0].atom.id);
        sumTb += conjRingAtoms.has(a.id) ? 148.0 : 162.0;
        crystalCohesionKj += conjRingAtoms.has(a.id) ? 6.2 : 9.2;
        groupCount += 1;
        continue;
      }
    }
  }

  // 1B) 识别含多羰基/共享杂原子的复合官能团：酰亚胺 (-C(=O)-N-C(=O)-)、尿素 (N-C(=O)-N)、酸酐 (-C(=O)-O-C(=O)-)
  const findCarbonylO = (cId: number) =>
    getNeighbors(cId).find(
      ({ bond, atom }) => bond.order === 2 && atom.atomic_num === 8 && !used.has(atom.id) && (incBonds.get(atom.id)?.length ?? 0) === 1
    )?.atom;

  // 酰亚胺 C(=O)-N-C(=O)（如丁二酰亚胺、邻苯二甲酰亚胺、NBS/NCS/NIS、尿嘧啶/胸腺嘧啶的酰亚胺核）
  for (const a of heavyAtoms) {
    if (used.has(a.id) || a.atomic_num !== 7) continue;
    const coCands = getNeighbors(a.id).filter(
      ({ bond, atom }) => bond.order === 1 && atom.atomic_num === 6 && !used.has(atom.id) && Boolean(findCarbonylO(atom.id))
    );
    if (coCands.length >= 2) {
      const c1 = coCands[0].atom;
      const c2 = coCands[1].atom;
      const o1 = findCarbonylO(c1.id)!;
      const o2 = findCarbonylO(c2.id)!;
      used.add(a.id);
      used.add(c1.id);
      used.add(c2.id);
      used.add(o1.id);
      used.add(o2.id);
      const hn = totalH(a);
      const halNb = getNeighbors(a.id).find(({ atom }) => atom.atomic_num === 17 || atom.atomic_num === 35 || atom.atomic_num === 53)?.atom;
      if (hn >= 1) {
        sumTb += 255.0;
        nAmideNh += 1;
        crystalCohesionKj += 12.0;
      } else if (halNb) {
        // N-卤代酰亚胺（NCS/NBS/NIS）：晶体中存在强直线型 N–X···O=C 卤键链（随卤素极化率 Cl < Br < I 增强）
        sumTb += 215.0;
        crystalCohesionKj += halNb.atomic_num === 53 ? 15.0 : halNb.atomic_num === 35 ? 12.5 : 10.5;
      } else {
        sumTb += 205.0;
        crystalCohesionKj += 6.5;
      }
      groupCount += 1;
    }
  }

  // 酸酐 C(=O)-O-C(=O)
  for (const a of heavyAtoms) {
    if (used.has(a.id) || a.atomic_num !== 8) continue;
    const coCands = getNeighbors(a.id).filter(
      ({ bond, atom }) => bond.order === 1 && atom.atomic_num === 6 && !used.has(atom.id) && Boolean(findCarbonylO(atom.id))
    );
    if (coCands.length === 2) {
      const c1 = coCands[0].atom;
      const c2 = coCands[1].atom;
      const o1 = findCarbonylO(c1.id)!;
      const o2 = findCarbonylO(c2.id)!;
      used.add(a.id);
      used.add(c1.id);
      used.add(c2.id);
      used.add(o1.id);
      used.add(o2.id);
      sumTb += 172.0;
      crystalCohesionKj += 4.5;
      groupCount += 1;
    }
  }

  // 1C) 识别其余单羰基复合官能团（尿素/碳酸酯/氨基甲酸酯/羧酸/酯/内酯/酰胺/内酰胺/腈/醛/酮含环酮）
  for (const a of heavyAtoms) {
    if (used.has(a.id) || a.atomic_num !== 6) continue;
    const nbs = getNeighbors(a.id);
    const dblO = findCarbonylO(a.id);
    if (dblO) {
      const sglOs = nbs.filter(
        ({ bond, atom }) => bond.order === 1 && atom.atomic_num === 8 && !used.has(atom.id) && (incBonds.get(atom.id)?.length ?? 0) <= 2
      );
      const sglNs = nbs.filter(
        ({ bond, atom }) => bond.order === 1 && atom.atomic_num === 7 && !used.has(atom.id)
      );

      // 尿素 >N-C(=O)-N<
      if (sglNs.length >= 2) {
        used.add(a.id);
        used.add(dblO.id);
        used.add(sglNs[0].atom.id);
        used.add(sglNs[1].atom.id);
        const hSum = totalH(sglNs[0].atom) + totalH(sglNs[1].atom);
        sumTb += 180.0 + 22.0 * Math.min(4, hSum);
        nAmideNh += Math.min(3, hSum);
        crystalCohesionKj += hSum >= 1 ? 7.5 * Math.min(2.6, hSum) : 3.0;
        groupCount += 1;
        continue;
      }
      // 碳酸酯 -O-C(=O)-O-
      if (sglOs.length >= 2) {
        used.add(a.id);
        used.add(dblO.id);
        used.add(sglOs[0].atom.id);
        used.add(sglOs[1].atom.id);
        sumTb += inRingAtoms.has(a.id) ? 165.0 : 122.0;
        crystalCohesionKj += 2.5;
        groupCount += 1;
        continue;
      }
      // 氨基甲酸酯 -O-C(=O)-N<
      if (sglOs.length === 1 && sglNs.length === 1) {
        used.add(a.id);
        used.add(dblO.id);
        used.add(sglOs[0].atom.id);
        used.add(sglNs[0].atom.id);
        const hn = totalH(sglNs[0].atom);
        sumTb += 155.0 + 20.0 * hn;
        if (hn >= 1) {
          nAmideNh += hn;
          crystalCohesionKj += 6.8 * Math.min(2, hn);
        } else {
          crystalCohesionKj += 2.5;
        }
        groupCount += 1;
        continue;
      }
      // 羧酸 -COOH 或 酯/内酯 -COO-
      if (sglOs.length === 1) {
        const o2 = sglOs[0].atom;
        const o2Deg = incBonds.get(o2.id)?.length ?? 0;
        used.add(a.id);
        used.add(dblO.id);
        used.add(o2.id);
        if (o2Deg === 1 && totalH(o2) >= 1) {
          sumTb += 169.09;
          nCooh += 1;
          const cAttach = nbs.find(({ atom }) => atom.id !== dblO.id && atom.id !== o2.id && atom.atomic_num === 6)?.atom;
          if (cAttach && conjRingAtoms.has(cAttach.id)) nHbaOrthoAttachAtomIds.push(cAttach.id);
        } else {
          sumTb += inRingAtoms.has(a.id) ? 112.0 : 81.10;
          crystalCohesionKj += inRingAtoms.has(a.id) ? 2.2 : 0.8;
        }
        groupCount += 1;
        continue;
      }
      // 酰胺 / 内酰胺 -C(=O)-N<
      if (sglNs.length === 1) {
        const n1 = sglNs[0].atom;
        const hn = totalH(n1);
        used.add(a.id);
        used.add(dblO.id);
        used.add(n1.id);
        sumTb += hn >= 2 ? 198.0 : hn === 1 ? 182.0 : 138.0;
        if (hn >= 1) {
          nAmideNh += hn;
          crystalCohesionKj += hn >= 2 ? 11.5 : 8.8;
        } else {
          crystalCohesionKj += 1.5;
        }
        groupCount += 1;
        continue;
      }
      // 醛 -CH=O / 酮（含环酮如樟脑、环己酮、醌）>C=O
      used.add(a.id);
      used.add(dblO.id);
      const h = totalH(a);
      if (h >= 1) {
        sumTb += 94.97;
        crystalCohesionKj += 1.2;
      } else {
        sumTb += inRingAtoms.has(a.id) ? 94.97 : 76.75;
        crystalCohesionKj += inRingAtoms.has(a.id) ? 2.2 : 1.0;
      }
      const cAttach = nbs.find(({ atom }) => atom.id !== dblO.id && atom.atomic_num === 6)?.atom;
      if (cAttach && conjRingAtoms.has(cAttach.id)) nHbaOrthoAttachAtomIds.push(cAttach.id);
      groupCount += 1;
      continue;
    }

    // 腈 -C≡N
    const tplN = nbs.find(({ bond, atom }) => bond.order === 3 && atom.atomic_num === 7 && !used.has(atom.id))?.atom;
    if (tplN) {
      used.add(a.id);
      used.add(tplN.id);
      sumTb += 125.66;
      crystalCohesionKj += 2.8;
      groupCount += 1;
      continue;
    }
  }

  // 2) 逐原子累加剩余基团 Joback ΔTb 并识别晶体氢键/稠环/多氟效应
  let fusedConjJunctions = 0;
  for (const a of heavyAtoms) {
    if (used.has(a.id)) continue;
    const z = a.atomic_num;
    const bs = incBonds.get(a.id) ?? [];
    const nbs = getNeighbors(a.id);
    const h = totalH(a);
    const isRing = inRingAtoms.has(a.id);
    const isConjRing = conjRingAtoms.has(a.id);
    const dblCount = bs.filter((b) => b.order === 2).length;
    const tplCount = bs.filter((b) => b.order === 3).length;

    if (z === 6) {
      if (isRing) {
        if (isConjRing || dblCount >= 1) {
          if (h >= 1) {
            sumTb += 26.73;
          } else {
            const ringNbCount = bs.filter((b) => inRingAtoms.has(b.from === a.id ? b.to : b.from)).length;
            if (bs.length >= 3 && ringNbCount >= 3) fusedConjJunctions += 1;
            sumTb += 31.01;
          }
        } else {
          if (h >= 2) sumTb += 27.15;
          else if (h === 1) sumTb += 21.78;
          else sumTb += 21.32;
        }
      } else {
        if (tplCount >= 1) {
          sumTb += h >= 1 ? 9.20 : 27.38;
        } else if (dblCount >= 2) {
          sumTb += 26.15;
        } else if (dblCount === 1) {
          sumTb += h >= 2 ? 18.18 : h === 1 ? 24.96 : 24.14;
        } else {
          sumTb += h >= 3 ? 23.58 : h === 2 ? 22.88 : h === 1 ? 21.74 : 18.25;
        }
      }
    } else if (z === 8) {
      if (h >= 1) {
        const cNb = nbs.find(({ atom }) => atom.atomic_num === 6)?.atom;
        const isPhenol = Boolean(cNb && conjRingAtoms.has(cNb.id));
        if (isPhenol && cNb) {
          sumTb += 76.34;
          nArOh += 1;
          nPhenolAtomIds.push(cNb.id);
        } else {
          sumTb += 92.88;
          nAliphOh += 1;
        }
      } else if (isRing) {
        sumTb += 31.22;
      } else {
        sumTb += 22.42;
      }
    } else if (z === 7) {
      if (h >= 2) {
        sumTb += 73.23;
        const cNb = nbs.find(({ atom }) => atom.atomic_num === 6)?.atom;
        if (cNb && conjRingAtoms.has(cNb.id)) {
          nArNh2 += 1;
          nPhenolAtomIds.push(cNb.id);
        } else {
          crystalCohesionKj += 2.0;
        }
      } else if (h === 1) {
        if (isRing) {
          sumTb += 52.82;
          nRingNh += 1;
        } else {
          sumTb += 50.17;
          crystalCohesionKj += 1.6;
        }
      } else {
        if (isRing) {
          sumTb += 57.55;
          if (isConjRing || dblCount >= 1) nRingSp2N += 1;
        } else {
          sumTb += 11.74;
        }
      }
    } else if (z === 9) {
      // 多氟屏蔽效应（CF2/CF3/SF6/BF3）：F 极化率极低，密集氟取代反而削弱色散力
      const host = nbs[0]?.atom;
      const hostFCount = host ? getNeighbors(host.id).filter(({ atom }) => atom.atomic_num === 9).length : 1;
      if (host && host.atomic_num !== 6 && hostFCount >= 3) {
        sumTb += -4.2;
      } else if (hostFCount >= 2) {
        sumTb += -1.5;
      } else {
        sumTb += -0.03;
      }
    } else if (z === 17) {
      sumTb += 38.13;
    } else if (z === 35) {
      sumTb += 66.86;
    } else if (z === 53) {
      sumTb += 93.84;
    } else if (z === 16) {
      const fCount = nbs.filter(({ atom }) => atom.atomic_num === 9).length;
      if (fCount >= 4) {
        // SF6 等全氟高配位硫被低极化率氟壳层完全屏蔽
        sumTb += 20.0;
      } else if (h >= 1) {
        sumTb += 63.56;
      } else if (isRing) {
        sumTb += 52.10;
      } else {
        sumTb += 68.78;
      }
    } else if (z === 14) {
      sumTb += 36.0;
    } else if (z === 15) {
      sumTb += 48.0;
    } else if (z === 5) {
      const fCount = nbs.filter(({ atom }) => atom.atomic_num === 9).length;
      sumTb += fCount >= 3 ? 12.0 : 34.0;
    } else {
      const fb = vdwGroupDelta(z);
      sumTb += fb.dTb;
    }
    used.add(a.id);
    groupCount += 1;
  }

  // 3) Marrero–Gani 二阶相互作用与晶体合作网络修正（全由图拓扑自动判定）
  // 3a) 芳环邻位分子内氢键螯合（如邻硝基苯酚、水杨酸、邻苯二酚）：同时降低沸点与晶体熔化焓
  let orthoChelatePairs = 0;
  if (nPhenolAtomIds.length > 0 && (nHbaOrthoAttachAtomIds.length > 0 || nPhenolAtomIds.length >= 2)) {
    const hbaSet = new Set([...nHbaOrthoAttachAtomIds, ...nPhenolAtomIds]);
    const countedPairs = new Set<string>();
    for (const pid of nPhenolAtomIds) {
      for (const { atom: nb } of getNeighbors(pid)) {
        if (nb.id !== pid && hbaSet.has(nb.id) && conjRingAtoms.has(nb.id)) {
          const pk = pid < nb.id ? `${pid}:${nb.id}` : `${nb.id}:${pid}`;
          if (!countedPairs.has(pk)) {
            countedPairs.add(pk);
            orthoChelatePairs += 1;
          }
        }
      }
    }
  }
  if (orthoChelatePairs > 0) {
    sumTb -= 26.0 * orthoChelatePairs;
  }

  // 3b) 杂芳环 >NH + =N- 无限氢键链（如咪唑、吡唑、三唑、嘌呤）
  if (nRingNh > 0 && nRingSp2N > 0) {
    sumTb += 42.0 * Math.min(nRingNh, nRingSp2N);
    crystalCohesionKj += 8.8 * Math.min(nRingNh, nRingSp2N);
  } else if (nRingNh > 0) {
    // 平面稠环芳胺（如咔唑、吲哚）
    crystalCohesionKj += (topo.ringCount >= 2 ? 5.2 : 3.2) * nRingNh;
  }

  // 3c) 羧酸、酚羟基、醇羟基、芳胺的晶体氢键贡献
  if (nCooh >= 2) {
    crystalCohesionKj += 10.2 * nCooh;
  } else if (nCooh === 1) {
    crystalCohesionKj += 6.8;
  }
  if (nArOh > 0) {
    crystalCohesionKj += Math.max(0.5, 4.8 * nArOh - 3.6 * orthoChelatePairs);
  }
  if (nAliphOh > 0) {
    crystalCohesionKj += (nAliphOh >= 3 ? 3.2 : 2.1) * nAliphOh;
  }
  if (nArNh2 > 0) {
    crystalCohesionKj += 3.6 * nArNh2;
  }

  // 3d) 推拉电子共轭芳杂环偶极（如 4-二甲氨基吡啶 DMAP：环外给电子 NR2 接在含 =N- 缺电子芳环上）
  if (nRingSp2N > 0) {
    const hasExoAminoOnConj = heavyAtoms.some(
      (a) =>
        a.atomic_num === 7 &&
        !inRingAtoms.has(a.id) &&
        getNeighbors(a.id).some(({ atom }) => atom.atomic_num === 6 && conjRingAtoms.has(atom.id))
    );
    if (hasExoAminoOnConj) {
      crystalCohesionKj += 7.2;
      sumTb += 24.0;
    }
  }

  // 3e) 第一性原理非交替共轭稠环偶极内聚修正（Coulson–Rushbrooke 二分图检验，如薁 5-7 并环、荧蒽）
  let isNonBipartiteFused = false;
  if (topo.ringCount >= 2 && fusedConjJunctions >= 2 && conjRingAtoms.size >= 8) {
    const color = new Map<number, number>();
    for (const startId of conjRingAtoms) {
      if (color.has(startId)) continue;
      color.set(startId, 0);
      const q: number[] = [startId];
      while (q.length > 0 && !isNonBipartiteFused) {
        const cur = q.shift()!;
        const c0 = color.get(cur)!;
        for (const b of incBonds.get(cur) ?? []) {
          const nb = b.from === cur ? b.to : b.from;
          if (!conjRingAtoms.has(nb)) continue;
          if (!color.has(nb)) {
            color.set(nb, 1 - c0);
            q.push(nb);
          } else if (color.get(nb) === c0) {
            isNonBipartiteFused = true;
            break;
          }
        }
      }
      if (isNonBipartiteFused) break;
    }
    if (isNonBipartiteFused) {
      sumTb += 18.0;
      crystalCohesionKj += 2.4;
    }
  }
  void nNitro;

  // 4) Exact Stein & Brown (1994) boiling point saturation equation
  const tb0 = 198.2 + sumTb;
  const tbKRaw =
    tb0 <= 700
      ? tb0 - 94.84 + 0.5577 * tb0 - 0.0007705 * tb0 * tb0
      : tb0 + 282.7 - 0.5209 * tb0;
  const tbK = Math.max(10, tbKRaw);

  // 5) 统一热力学熔点方程：Tm = ΔHm / ΔSm（Tb 饱和锚定 + 柔性链堆叠 + 晶体合作氢键/偶极 + UPPER 熔化熵 + 塑晶球形修正）
  const { phi, phiChain, flexAliphaticRings } = estimateFlexibilityMetrics(topo);
  const sigma = estimateSymmetryNumber(topo);

  // 刚性环占比决定基础 ΔHm/Tb 比例（无环脂肪族 ≈ 0.0172，全刚性芳环 ≈ 0.0335）；
  // 叠加重原子数范德华晶格接触焓（Chickos 定律：tbK 在高温段按 Stein–Brown 饱和，但大分子刚性环堆叠的 ΔHm 仍随接触面积增长）
  const rigidFrac = heavyCount > 0 ? inRingAtoms.size / heavyCount : 0;
  const conjRingFrac = heavyCount > 0 ? conjRingAtoms.size / heavyCount : 0;
  const baseHmFactor = 0.0172 + 0.0160 * Math.max(rigidFrac * 0.88, conjRingFrac);
  const largeRigidVdwHm = inRingAtoms.size > 10 ? 0.52 * (inRingAtoms.size - 10) : 0;
  // 多重氢键/偶极按局部极性密度饱和：小分子高密度拥挤（如柠檬酸/酒石酸）触发竞争饱和，
  // 分散在长链大分子（如岩沙海葵毒素）上的众多羟基/酰胺仍按分子尺寸正常贡献晶格内聚焓
  const cohesionCap = Math.max(15.0, 1.15 * heavyCount);
  const effectiveCrystalCohesion =
    crystalCohesionKj <= cohesionCap
      ? crystalCohesionKj
      : cohesionCap + 9.0 * Math.log1p((crystalCohesionKj - cohesionCap) / 9.0);
  let deltaHmKj = baseHmFactor * tbK + 3.45 * phiChain + largeRigidVdwHm + effectiveCrystalCohesion;

  // 紧致 3D 桥环笼与无机共价多面体笼（如金刚烷、樟脑、P4S3）具有温和的各向同性密堆积焓
  if (isBridgedCage) {
    deltaHmKj += 0.9 * Math.min(3, topo.ringCount);
  }
  // 高极化重卤素/多氯取代芳环（如六氯苯、对二氯苯）晶体 Cl···Cl 堆积增强
  const heavyHalOnRing = heavyAtoms.filter(
    (a) =>
      (a.atomic_num === 17 || a.atomic_num === 35 || a.atomic_num === 53) &&
      getNeighbors(a.id).some(({ atom }) => conjRingAtoms.has(atom.id))
  ).length;
  if (heavyHalOnRing >= 2) {
    deltaHmKj += 1.0 * heavyHalOnRing;
  }

  // 完整 Yalkowsky UPPER 熔化熵 ΔSm（J/(mol·K)）
  // 含刚性多环骨架（如甾体、青蒿素）的饱和并环因相互锁死，折叠熵弱于孤立单环
  const ringFlexEntropy =
    flexAliphaticRings * (topo.ringCount >= 3 ? 2.4 : 4.2);
  // 大分子刚性骨架（N > 14）的温和天平动熵增
  const largeRigidEntropy =
    heavyCount > 14 && inRingAtoms.size >= 12 ? 0.35 * (heavyCount - 14) : 0;
  // 3D 桥环笼与高紧致球形分子的塑晶转子相（rotator phase）低熔化熵修正（与 R ln σ 协同，避免金刚烷等高对称笼双重扣除）
  const symEntropyDrop = R_GAS_J * Math.log(Math.max(1, sigma));
  let globularEntropyDrop = 0;
  if (isBridgedCage) {
    globularEntropyDrop = Math.max(0, 15.5 - 0.55 * symEntropyDrop);
  } else if (topo.ringCount === 0 && heavyCount >= 5 && heavyCount <= 10 && compactness >= 1.55) {
    globularEntropyDrop = Math.max(0, 12.0 - 0.35 * symEntropyDrop);
  } else if (topo.ringCount >= 3 && heavyCount <= 12 && heavyAtoms.every((a) => a.atomic_num === 15 || a.atomic_num === 16)) {
    // 球状无机分子笼（如 P4S3）塑晶相变低熵
    globularEntropyDrop = Math.max(0, 16.0 - 0.4 * symEntropyDrop);
  }

  const dSm = Math.max(
    22.0,
    56.5 - symEntropyDrop + 9.2 * phi + ringFlexEntropy + largeRigidEntropy - globularEntropyDrop
  );
  const tmKRaw = deltaHmKj > 0.2 ? (deltaHmKj * 1000) / dSm : tbK * 0.58;
  const tmKBase = Math.max(10, tmKRaw);

  // Eyring/Arrhenius 热分解门控：当理论正常沸点超过单分子热分解阈值 Td 时，标为常压沸腾前热分解
  const { tdK, motif } = heavyCount >= 4 ? estimateThermalDecompositionK(topo) : { tdK: Infinity, motif: '' };
  const decomposesBeforeBoiling = tbK > tdK || tmKBase > tdK;

  if (decomposesBeforeBoiling) {
    const effTmC = Math.round(Math.min(tmKBase, tdK) - 273.15);
    return {
      tbC: null,
      tmC: Math.max(-272, effTmC),
      decompC: Math.round(tdK - 273.15),
      decompMotif: motif,
      groups: groupCount,
      phi,
      sigma,
    };
  }
  const tbC = Math.max(-271, Math.round(tbK - 273.15));
  // 球形塑晶（如金刚烷、SF6）常压下可先升华（Tm > Tb），常规分子则约束 Tm <= Tb - 1
  const allowSublime = isBridgedCage || (sigma >= 12 && compactness >= 1.8);
  const tmC = allowSublime
    ? Math.max(-272, Math.round(tmKBase - 273.15))
    : Math.max(-272, Math.min(Math.round(tmKBase - 273.15), tbC - 1));
  return { tbC, tmC, decompC: null, decompMotif: null, groups: groupCount, phi, sigma };
}

/** Kapustinskii–Jenkins–Glasser 离子晶格能估算真实熔点（取代硬编码 320 / 1100） */
function estimateIonicLatticePoints(
  topo: ReturnType<typeof analyzeHeavyTopology>
): { mpC: number; bpC: number | null; uLatticeKj: number; ionicFrac: number; hasOrganic: boolean } {
  const metalAtoms = topo.heavyAtoms.filter((a) => METAL_ELEMENTS.has(a.atomic_num));
  const nonMetalAtoms = topo.heavyAtoms.filter((a) => !METAL_ELEMENTS.has(a.atomic_num));
  const chiM =
    metalAtoms.length > 0
      ? metalAtoms.reduce((s, a) => s + (ELEMENT_BY_Z.get(a.atomic_num)?.en ?? 1.2), 0) / metalAtoms.length
      : 1.0;
  const chiX =
    nonMetalAtoms.length > 0
      ? nonMetalAtoms.reduce((s, a) => s + (ELEMENT_BY_Z.get(a.atomic_num)?.en ?? 3.0), 0) / nonMetalAtoms.length
      : 3.0;
  const dChi = Math.abs(chiX - chiM);
  const ionicFrac = 1 - Math.exp(-(dChi * dChi) / 4);

  const hasOrganic =
    topo.heavyAtoms.some((a) => a.atomic_num === 6 && topo.totalH(a) > 0) ||
    topo.heavyBonds.some(
      (b) => topo.atomById.get(b.from)?.atomic_num === 6 && topo.atomById.get(b.to)?.atomic_num === 6
    );
  const posAtoms = topo.heavyAtoms.filter((a) => a.formal_charge > 0);
  const negAtoms = topo.heavyAtoms.filter((a) => a.formal_charge < 0);
  const zPlus = posAtoms.length > 0 ? Math.max(...posAtoms.map((a) => Math.abs(a.formal_charge))) : metalAtoms.some((a) => ALKALINE_EARTH_METALS.has(a.atomic_num)) ? 2 : 1;
  const zMinus = negAtoms.length > 0 ? Math.max(...negAtoms.map((a) => Math.abs(a.formal_charge))) : 1;
  const nu = Math.max(2, topo.components);

  const rPlus =
    metalAtoms.length > 0
      ? metalAtoms.reduce((s, a) => s + (ELEMENT_BY_Z.get(a.atomic_num)?.covRadius ?? 140), 0) / metalAtoms.length * 0.72
      : 115 * Math.pow(Math.max(1, posAtoms.length), 1 / 3);
  const anionHeavyCount = Math.max(1, nonMetalAtoms.length);
  const rMinus =
    anionHeavyCount === 1
      ? (ELEMENT_BY_Z.get(nonMetalAtoms[0].atomic_num)?.covRadius ?? 100) * 1.45
      : 132 * Math.pow(anionHeavyCount, 1 / 3);

  const dPm = Math.max(140, rPlus + rMinus);
  const chargeProduct = zPlus * zMinus;
  const effChargeScale = chargeProduct >= 4 && anionHeavyCount >= 3 ? Math.pow(chargeProduct, 0.72) : chargeProduct;
  const uLattice = (120200 * nu * effChargeScale) / dPm * (1 - 34.5 / dPm);
  const uPerIonPair = uLattice / nu;
  // 由晶格能标定熔点：NaCl (U/ν ≈ 390 kJ/mol -> ~800 °C)、MgO (U/ν ≈ 1900 -> ~2800 °C)、大有机羧酸盐 (U/ν ≈ 240 -> ~200 °C)
  const tmK = Math.max(220, 2.75 * uPerIonPair);
  const mpRawC = Math.round(tmK - 273.15);

  if (hasOrganic) {
    const { tdK } = estimateThermalDecompositionK(topo);
    const mpC = Math.min(mpRawC, Math.round(tdK - 273.15));
    return { mpC: Math.max(-272, mpC), bpC: null, uLatticeKj: Math.round(uLattice), ionicFrac, hasOrganic: true };
  }
  const bpC = Math.round(tmK * 1.75 - 273.15);
  return { mpC: Math.max(-272, mpRawC), bpC: Math.max(mpRawC + 10, bpC), uLatticeKj: Math.round(uLattice), ionicFrac, hasOrganic: false };
}

/**
 * 依据当前温度（K）与反应介质溶剂实时判断化学物质的物理形态 (s/l/g/aq) 及数据来源（实测值 / 估算值）。
 */
export function resolvePhysicalState(
  graph: ChemGraph,
  tempK: number,
  solvent: SandboxSolvent,
  titleHint?: string
): PhysicalStateResult {
  const tempC = (Number.isFinite(tempK) ? tempK : 298) - 273.15;
  const summary = computeSummary(graph);
  const fKey = canonicalFormulaKey(summary.formula);
  const cleanTitle = stripFormulaSuffixFromTitle(titleHint ?? '').toLowerCase();

  // 1) L1A：内置高置信实测物理常数库
  const curatedList = CURATED_MEASURED_PHYS[fKey];
  if (curatedList && curatedList.length > 0) {
    const matched =
      (cleanTitle ? curatedList.find((c) => c.titleMatch && c.titleMatch.test(cleanTitle)) : undefined) ??
      curatedList.find((c) => !c.titleMatch);
    if (matched) {
      const st = decideStateFromPoints(
        fKey,
        tempC,
        solvent,
        matched.mpC,
        matched.bpC,
        matched.waterSoluble,
        matched.gasEscapeC
      );
      const phasePointText =
        Math.abs(matched.mpC - matched.bpC) < 1e-6 && fKey === 'CO2'
          ? `常压升华点 ${matched.bpC} °C`
          : `mp ${matched.mpC} °C / bp ${matched.bpC} °C`;
      return buildResult(
        st,
        'measured',
        matched.mpC,
        matched.bpC,
        tempC,
        `实测物性（${phasePointText}），当前 ${tempC.toFixed(1)} °C · 溶剂=${solvent}`
      );
    }
  }

  // 1B) L1-Element：纯单质直接读取元素周期表实测 mpK / bpK
  const topo = analyzeHeavyTopology(graph);
  if (topo.heavyCount >= 1) {
    const uniqueHeavyZ = new Set(topo.heavyAtoms.map((a) => a.atomic_num));
    const hasHydrogen = graph.atoms.some((a) => a.atomic_num === 1 || (a.implicit_h ?? 0) > 0);
    if (uniqueHeavyZ.size === 1 && !hasHydrogen && summary.net_charge === 0) {
      const elZ = [...uniqueHeavyZ][0];
      const el = ELEMENT_BY_Z.get(elZ);
      if (el && el.mpK !== null) {
        const elMpC = el.mpK - 273.15;
        const elBpC = el.bpK !== null ? el.bpK - 273.15 : null;
        const st = decideStateFromPoints(fKey, tempC, solvent, elMpC, elBpC, false);
        return buildResult(
          st,
          'measured',
          elMpC,
          elBpC,
          tempC,
          `元素周期表实测物性（${el.zh} mp ${elMpC.toFixed(1)} °C${elBpC !== null ? ` / bp ${elBpC.toFixed(1)} °C` : ''}），当前 ${tempC.toFixed(1)} °C · 溶剂=${solvent}`
        );
      }
    }
  }

  // 2) L1C：百科/Tier-0 实测物性检索（优先按物质标题，再按无歧义分子式）
  const { byTitle, byFormula } = getKbIndexes();
  const kbHit = (cleanTitle ? byTitle.get(cleanTitle) : undefined) ?? (fKey ? byFormula.get(fKey) : undefined);
  if (kbHit) {
    const mpField = parseTempField(kbHit.mpC);
    const bpField = parseTempField(kbHit.bpC);
    if (mpField.valueC !== null || bpField.valueC !== null) {
      const estFallback =
        mpField.valueC === null || (bpField.valueC === null && !bpField.isDecomp && !bpField.isSublime)
          ? estimateCovalentPoints(topo)
          : null;
      const mp = mpField.valueC ?? estFallback?.tmC ?? 25;
      const bp = bpField.valueC ?? (bpField.isDecomp || bpField.isSublime ? null : estFallback?.tbC ?? null);
      const solFlag = isSolubilityWaterSoluble(kbHit.solubility) ?? false;
      const st = decideStateFromPoints(fKey, tempC, solvent, mp, bp, solFlag);
      const bpLabel = bpField.valueC !== null ? `${kbHit.bpC}` : bpField.isDecomp ? '分解' : bpField.isSublime ? '升华' : bp !== null ? `≈${bp} °C(估算)` : '—';
      return buildResult(
        st,
        'measured',
        mpField.valueC,
        bpField.valueC,
        tempC,
        `百科实测值（mp ${mpField.valueC !== null ? kbHit.mpC : `≈${mp} °C(估算)`} / bp ${bpLabel}），当前 ${tempC.toFixed(1)} °C · 溶剂=${solvent}`
      );
    }
  }

  // 3) 物理化学估算层（L2 Physchem-GNN ONNX → L3 第一性原理方程）
  const mw = Math.max(2, summary.mol_weight || 28);
  const metalAtoms = topo.heavyAtoms.filter((a) => METAL_ELEMENTS.has(a.atomic_num));
  const hasMetal = metalAtoms.length > 0;
  const hasAlkali = graph.atoms.some((a) => ALKALI_METALS.has(a.atomic_num));
  const posChargeAtoms = graph.atoms.filter((a) => a.formal_charge > 0);
  const negChargeAtoms = graph.atoms.filter((a) => a.formal_charge < 0);
  const hasOppositeIonPair = posChargeAtoms.length > 0 && negChargeAtoms.length > 0;
  // 第一性原理区分「相邻成键配位键/偶极形式电荷 (D⁺–A⁻)」与「分离离子对 / 远距两性离子盐」：
  // 若单连通中性分子中每个带正电原子都直接键合至带负电原子（且反之亦然），如 R3P⁺–Al⁻HR2、R3N⁺–BH3⁻、
  // R2O⁺–BF3⁻、R3N⁺–O⁻、R–NO2 等，化学本质是电中性共价分子/分子型路易斯配合物，绝非高熔点离子盐！
  const bondedPairSet = new Set<string>();
  for (const b of graph.bonds) {
    if (!isCovalentStructuralBond(b)) continue;
    bondedPairSet.add(`${b.from}:${b.to}`);
    bondedPairSet.add(`${b.to}:${b.from}`);
  }
  const isPureAdjacentDativeDipole =
    topo.components === 1 &&
    summary.net_charge === 0 &&
    hasOppositeIonPair &&
    posChargeAtoms.every((p) => negChargeAtoms.some((n) => bondedPairSet.has(`${p.id}:${n.id}`))) &&
    negChargeAtoms.every((n) => posChargeAtoms.some((p) => bondedPairSet.has(`${n.id}:${p.id}`)));
  const hasSeparatedOppositeIonPair = hasOppositeIonPair && !isPureAdjacentDativeDipole;
  const netChargeNonZero = summary.net_charge !== 0;
  const isAlkaliOrEarth = hasAlkali || graph.atoms.some((a) => ALKALINE_EARTH_METALS.has(a.atomic_num));

  // 用 Pauling 电负性差区分真实离子盐/桥联配位晶体与共价金属分子（如 TiCl4 / SnCl4 / Al(i-Bu)2H）
  const INORGANIC_HALIDE_CHALCO_Z = new Set([7, 8, 9, 16, 17, 34, 35, 53]);
  const nonMetalAtoms = topo.heavyAtoms.filter((a) => !METAL_ELEMENTS.has(a.atomic_num));
  const isPureInorganicMetalCompound =
    hasMetal &&
    nonMetalAtoms.length > 0 &&
    !topo.heavyAtoms.some((a) => a.atomic_num === 6) &&
    nonMetalAtoms.every((a) => INORGANIC_HALIDE_CHALCO_Z.has(a.atomic_num));
  const xToMRatio = metalAtoms.length > 0 ? nonMetalAtoms.length / metalAtoms.length : Infinity;

  // 仅当碱/碱土金属与高电负性非金属（N/O/F/P/S/Cl/Se/Br/I）配对时才是真实高熔点离子盐；
  // 纯碳氢烷基金属（无论写为共价 C–Li 还是离子式 [Li+].[CH2-]R，如 n-BuLi、Et2Mg）均为极性共价分子簇，不误入无机盐晶格。
  const hasElectronegativeAnionElem = nonMetalAtoms.some((a) => INORGANIC_HALIDE_CHALCO_Z.has(a.atomic_num));
  const isOrganoAlkaliHydrocarbon =
    isAlkaliOrEarth && nonMetalAtoms.length > 0 && !hasElectronegativeAnionElem;
  let isTrueIonicSalt = isAlkaliOrEarth && hasElectronegativeAnionElem;
  let covalentLatticeScale = 1.0;
  if (!isTrueIonicSalt && !isOrganoAlkaliHydrocarbon && hasMetal && nonMetalAtoms.length > 0) {
    const ionicRes = estimateIonicLatticePoints(topo);
    if (topo.components > 1 || ionicRes.ionicFrac >= 0.45) {
      isTrueIonicSalt = true;
      // 非碱/碱土过渡及后过渡金属（如 AgNO3、FeSO4、CuSO4）因 d 电子极化共价性，按离子键占比折减理想岩盐晶格熔点
      if (!isAlkaliOrEarth && ionicRes.ionicFrac < 0.72) {
        covalentLatticeScale = 0.48 + 0.52 * ionicRes.ionicFrac;
      }
    } else if (isPureInorganicMetalCompound && xToMRatio <= 3.0 && ionicRes.ionicFrac >= 0.08) {
      // FeBr3 / AlBr3 / CuBr2 / CuI / SnCl2 / PdCl2 等低配位比（X/M <= 3）无机金属卤化物与硫属化物在常温下均形成
      // 2D/3D 桥联配位或离子晶体固体（仅 TiCl4 / SnCl4 等 X/M >= 4 饱和四面体分子为共价液体）；
      // 严禁落入有机 Joback 基团法，按离子键占比平滑折减晶格能。
      isTrueIonicSalt = true;
      covalentLatticeScale = 0.52 + 0.48 * ionicRes.ionicFrac;
    }
  }

  const hasCarbocationCenter = graph.atoms.some(
    (a) => a.atomic_num === 6 && (a.formal_charge ?? 0) > 0
  );
  if (netChargeNonZero && !hasOppositeIonPair && hasCarbocationCenter) {
    // 裸碳正离子没有抗衡离子，常压下不能作为纯净凝聚相独立存在；
    // 短链共轭碳正离子通常仅存在于超强酸溶液或气相质谱中。
    const st: PhysicalStateCode =
      solvent === 'water' && tempC >= 0 && tempC < 100 ? 'aq' : 'g';
    return buildResult(
      st,
      'estimated',
      null,
      null,
      tempC,
      `裸碳正离子（无抗衡离子，仅在超强酸/气相中稳定），常压下不能作为凝聚相独立存在；当前 ${tempC.toFixed(1)} °C · 溶剂=${solvent}`
    );
  }

  if ((netChargeNonZero || hasSeparatedOppositeIonPair) && !isTrueIonicSalt && !isOrganoAlkaliHydrocarbon) {
    // 凝聚相离子对 / 远距两性离子：多连通分量分离离子盐（如铵盐 [NH4+][HCOO-]、季铵盐 [R4N+][Br-]）具有完整 Madelung 晶格稳定化；
    // 单分子远距两性离子（如氨基酸）按偶极静电稳定化估算。
    const covEst = estimateCovalentPoints(topo);
    const elecBoostK =
      topo.components >= 2 && hasSeparatedOppositeIonPair
        ? 185 / (1 + 0.038 * topo.heavyCount)
        : 105 / (1 + 0.07 * topo.heavyCount);
    const mpEst = Math.round(covEst.tmC + elecBoostK);
    const st: PhysicalStateCode =
      solvent === 'water' && tempC >= 0 && tempC < 100
        ? 'aq'
        : tempC < mpEst
          ? 's'
          : 'l';
    return buildResult(
      st,
      'estimated',
      mpEst,
      null,
      tempC,
      `凝聚相离子对物种（${hasSeparatedOppositeIonPair ? '紧离子对/两性离子盐' : `净电荷 ${summary.net_charge > 0 ? `+${summary.net_charge}` : summary.net_charge}`} · Yalkowsky UPPER+静电修正 mp ≈ ${mpEst} °C），当前 ${tempC.toFixed(1)} °C · 溶剂=${solvent}`
    );
  }

  if (isTrueIonicSalt) {
    const ionic = estimateIonicLatticePoints(topo);
    const scaledMpK = Math.max(220, (ionic.mpC + 273.15) * covalentLatticeScale);
    const scaledMpC = Math.round(scaledMpK - 273.15);
    const scaledBpC =
      ionic.bpC !== null
        ? Math.max(scaledMpC + 10, Math.round((ionic.bpC + 273.15) * covalentLatticeScale - 273.15))
        : null;
    const isOxideLike =
      !hasAlkali &&
      graph.atoms.every((a) => METAL_ELEMENTS.has(a.atomic_num) || a.atomic_num === 8);
    const waterSolEst = hasAlkali && !isOxideLike;
    const st = decideStateFromPoints(fKey, tempC, solvent, scaledMpC, scaledBpC, waterSolEst);
    const labelPrefix = covalentLatticeScale < 0.99 ? '桥联配位/离子晶格能估算' : 'Kapustinskii 晶格能估算';
    return buildResult(
      st,
      'estimated',
      scaledMpC,
      scaledBpC,
      tempC,
      `${labelPrefix}（U_L ≈ ${ionic.uLatticeKj} kJ/mol · mp ≈ ${scaledMpC} °C${scaledBpC !== null ? ` / bp ≈ ${scaledBpC} °C` : ' · 沸腾前热分解'}，${waterSolEst ? '含碱金属离子推测可水溶' : '推测水溶度有限'}），当前 ${tempC.toFixed(1)} °C · 溶剂=${solvent}`
    );
  }

  // 共价分子：先算 L3 第一性原理方程（Stein–Brown 沸点 + Yalkowsky UPPER 熔点 + Eyring 热分解），
  // 若在 AD 内且缓存命中 L2 Physchem-GNN ONNX，则以 GNN 预测优先融合（并保留热分解门控）。
  const hbdEst = summary.hbd_count ?? 0;
  const polarAtoms = graph.atoms.filter(
    (a) => a.atomic_num === 7 || a.atomic_num === 8 || a.atomic_num === 15 || a.atomic_num === 16
  ).length;
  const covEst = estimateCovalentPoints(topo);
  let mpEst = covEst.tmC;
  let bpEst: number | null = covEst.tbC;
  let methodLabel = `Joback–Stein–Brown / Yalkowsky UPPER（${covEst.groups} 个基团 · Φ=${covEst.phi.toFixed(1)} · σ=${covEst.sigma}）`;

  if (isWithinPhyschemGnnAD(graph)) {
    const gnnHit = PHYSCHEM_GNN_CACHE.get(getPhyschemGnnCacheKey(graph));
    if (gnnHit) {
      const { tdK } = topo.heavyCount >= 4 ? estimateThermalDecompositionK(topo) : { tdK: Infinity };
      const tdC = Number.isFinite(tdK) ? Math.round(tdK - 273.15) : Infinity;
      let usedGnn = false;
      // 物理一致性离群熔断门控（熔点 ±75 °C / 沸点 ±45 °C）：允许合理支链/异构体精修，拦截轻量 GNN 的极端域外幻觉
      if (gnnHit.mpC !== null && Math.abs(gnnHit.mpC - covEst.tmC) <= 75) {
        mpEst = Math.round(Math.min(gnnHit.mpC, tdC));
        usedGnn = true;
      }
      if (gnnHit.bpC !== null && (covEst.tbC === null || Math.abs(gnnHit.bpC - covEst.tbC) <= 45)) {
        bpEst = gnnHit.bpC <= tdC ? Math.round(gnnHit.bpC) : null;
        usedGnn = true;
      }
      if (bpEst !== null && mpEst >= bpEst) {
        mpEst = bpEst - 1;
      }
      if (usedGnn) {
        methodLabel = `Physchem-GNN ONNX（AD内融合 · ${covEst.groups} 基团）`;
      }
    }
  }

  const waterSolEst = (hbdEst >= 1 || polarAtoms >= 2) && mw <= 180 && topo.ringCount <= 1;
  const st = decideStateFromPoints(fKey, tempC, solvent, mpEst, bpEst, waterSolEst);
  const bpDesc =
    bpEst !== null
      ? `bp ≈ ${bpEst} °C`
      : `常压沸腾前易热分解${covEst.decompC !== null ? `（估算 Td ≈ ${covEst.decompC} °C · ${covEst.decompMotif ?? '热解'}）` : ''}`;
  return buildResult(
    st,
    'estimated',
    mpEst,
    bpEst,
    tempC,
    `${methodLabel}（MW ${mw.toFixed(1)} · HBD ${hbdEst}${topo.ringCount > 0 ? ` · ${topo.ringCount}环` : ''} · 估算 mp ≈ ${mpEst} °C / ${bpDesc}），当前 ${tempC.toFixed(1)} °C · 溶剂=${solvent}`
  );
}

/** 按分子式查询实测相态（用于只有分子式/无图的热力学副产物标注，如 GEM 的 AsF3(l)） */
export function resolveFormulaPhaseCode(
  rawFormula: string,
  tempK = 298.15,
  fallbackPhase?: string
): PhysicalStateCode {
  const fKey = canonicalFormulaKey(rawFormula);
  const curated = CURATED_MEASURED_PHYS[fKey]?.[0];
  if (curated) {
    const tempC = (Number.isFinite(tempK) ? tempK : 298.15) - 273.15;
    return decideStateFromPoints(fKey, tempC, 'neat', curated.mpC, curated.bpC, curated.waterSoluble);
  }
  if (fallbackPhase === 'gas') return 'g';
  if (fallbackPhase === 'aqueous') return 'aq';
  if (fallbackPhase === 'liquid') return 'l';
  return 's';
}
