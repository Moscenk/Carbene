/**
 * 一键标注引擎（对标 KingDraw / ChemDraw 常用标注功能）：
 * 核心结构简式推导与精确质量计算已下沉至纯 Rust `chem-core::condensed_formula`（WASM 单一事实来源）。
 */

import { buildCondensedFormulaWasmSync, computeExactMassWasmSync } from './chemCoreWasm';
import { generateOfflineIupacName } from './iupacEngine';
import { computeSummary, elementByNum } from './localKernel';
import { getNuclideMassU, resolveSubatomicParticleInfo } from './nuclearChemEngine';
import { formatDisplayFormula, formatDisplayFormulaSubscript, formatFormulaSubscript } from './physicalStateEngine';
import type { ChemGraph } from './types';

export type CardFormulaMode = 'condensed' | 'molecular' | 'empirical';

export interface MolecularAnnotation {
  formula: string;
  molWeight: number;
  exactMass: number;
  condensedFormula: string;
  iupacName: string;
  summaryLine: string;
}

/** 计算单同位素精确质量 (Exact Mass, Da) */
export function computeExactMass(graph: ChemGraph): number {
  const hasIso = graph.atoms.some((a) => a.isotope != null && a.isotope > 0);
  if (!hasIso) {
    const wasmVal = computeExactMassWasmSync(graph);
    if (wasmVal !== null && Number.isFinite(wasmVal)) return wasmVal;
  }
  let mass = 0;
  for (const a of graph.atoms) {
    const iso = a.isotope != null && a.isotope > 0
      ? getNuclideMassU(a.atomic_num, a.isotope)
      : (elementByNum(a.atomic_num).exact_mass ?? elementByNum(a.atomic_num).atomic_weight);
    mass += iso + (a.implicit_h || 0) * 1.00782503;
  }
  return Number(mass.toFixed(4));
}

/** 从分子图推导规范结构简式（委托纯 Rust `chem-core::condensed_formula`） */
export function buildCondensedFormula(graph: ChemGraph): string {
  if (graph.atoms.length === 0) return '';
  const summary = computeSummary(graph);
  const hasCarbon = graph.atoms.some((a) => a.atomic_num === 6);
  const displayMolecular = formatDisplayFormula(graph);
  if (!hasCarbon || (displayMolecular && displayMolecular !== summary.formula)) {
    return displayMolecular || summary.formula;
  }
  const hasSuper = graph.atoms.some((a) => a.superatom_canonical || a.superatom_label);
  const target = hasSuper
    ? {
        ...graph,
        atoms: graph.atoms.map((a) =>
          a.superatom_canonical ? { ...a, superatom_label: a.superatom_canonical } : a
        ),
      }
    : graph;
  const wasmOut = buildCondensedFormulaWasmSync(target);
  if (wasmOut) return wasmOut;
  return displayMolecular || summary.formula;
}

/** 计算分子图的最简实验式（Empirical Formula，各元素原子数除以最大公约数） */
export function buildEmpiricalFormulaSubscript(graph: ChemGraph): string {
  if (!graph.atoms.length) return '';
  const counts = new Map<string, number>();
  for (const a of graph.atoms) {
    const sym = elementByNum(a.atomic_num).symbol;
    counts.set(sym, (counts.get(sym) ?? 0) + 1);
    if (a.implicit_h > 0) {
      counts.set('H', (counts.get('H') ?? 0) + a.implicit_h);
    }
  }
  const vals = Array.from(counts.values()).filter((v) => v > 0);
  if (vals.length === 0) return '';
  const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
  const g = vals.reduce((acc, v) => gcd(acc, v), vals[0]);
  const hasC = counts.has('C');
  const keys = Array.from(counts.keys());
  let ordered: string[];
  if (hasC) {
    ordered = ['C', ...(counts.has('H') ? ['H'] : []), ...keys.filter((k) => k !== 'C' && k !== 'H').sort()];
  } else {
    const disp = formatDisplayFormula(graph);
    const seen = new Set<string>();
    ordered = [];
    const re = /([A-Z][a-z]?)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(disp)) !== null) {
      if (counts.has(m[1]) && !seen.has(m[1])) {
        seen.add(m[1]);
        ordered.push(m[1]);
      }
    }
    for (const k of keys) {
      if (!seen.has(k)) ordered.push(k);
    }
  }
  const ascii = ordered
    .map((k) => {
      const n = Math.max(1, Math.round((counts.get(k) ?? 0) / g));
      return n === 1 ? k : `${k}${n}`;
    })
    .join('');
  return formatFormulaSubscript(ascii);
}

/** 检测分子图是否含环（任意连通分量满足 边数 >= 顶点数） */
function graphHasRing(graph: ChemGraph): boolean {
  if (!graph.atoms.length || !graph.bonds.length) return false;
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    if (!adj.has(b.from) || !adj.has(b.to)) continue;
    adj.get(b.from)!.push(b.to);
    adj.get(b.to)!.push(b.from);
  }
  const visited = new Set<number>();
  for (const a of graph.atoms) {
    if (visited.has(a.id)) continue;
    const queue = [a.id];
    visited.add(a.id);
    let nodes = 0;
    let degSum = 0;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      nodes += 1;
      const nbs = adj.get(cur) ?? [];
      degSum += nbs.length;
      for (const nxt of nbs) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    if (degSum / 2 >= nodes) return true;
  }
  return false;
}

function appendNetChargeSup(base: string, netCharge: number): string {
  if (netCharge === 0) return base;
  const abs = Math.abs(Math.round(netCharge));
  const sign = netCharge > 0 ? '⁺' : '⁻';
  const sup = abs === 1 ? sign : `${String(abs).replace(/[0-9]/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)] ?? d)}${sign}`;
  return `${base}${sup}`;
}

/** 统一按卡片化学式模式格式化（condensed=结构简式 / molecular=分子式 / empirical=实验式） */
export function formatCardFormulaSubscript(
  graph: ChemGraph,
  mode: CardFormulaMode,
  superatomLabelOverride?: { standaloneLabel?: string | null; contractedGraph?: ChemGraph | null } | null
): string {
  if (!graph?.atoms?.length) return '';
  if (graph.atoms.length === 1 && graph.atoms[0].atomic_num <= 0) {
    return resolveSubatomicParticleInfo(graph.atoms[0]).symbol;
  }
  if (mode === 'empirical') {
    return buildEmpiricalFormulaSubscript(graph);
  }
  if (mode === 'molecular') {
    return formatDisplayFormulaSubscript(graph);
  }
  const netCharge = graph.atoms.reduce((acc, a) => acc + (a.formal_charge || 0), 0);
  if (superatomLabelOverride?.standaloneLabel) {
    return superatomLabelOverride.standaloneLabel;
  }
  if (superatomLabelOverride?.contractedGraph && !graphHasRing(superatomLabelOverride.contractedGraph)) {
    return appendNetChargeSup(formatFormulaSubscript(buildCondensedFormula(superatomLabelOverride.contractedGraph)), netCharge);
  }
  if (graphHasRing(graph)) {
    return formatDisplayFormulaSubscript(graph);
  }
  return appendNetChargeSup(formatFormulaSubscript(buildCondensedFormula(graph)), netCharge);
}

export function computeMolecularAnnotation(graph: ChemGraph): MolecularAnnotation {
  const summary = computeSummary(graph);
  const exactMass = computeExactMass(graph);
  const condensedFormula = buildCondensedFormula(graph);
  const iupacName = generateOfflineIupacName(graph);
  const parts = [
    condensedFormula && condensedFormula !== summary.formula ? condensedFormula : null,
    summary.formula || null,
    summary.mol_weight > 0 ? `MW: ${summary.mol_weight.toFixed(2)}` : null,
    exactMass > 0 ? `Exact Mass: ${exactMass.toFixed(4)}` : null,
  ].filter(Boolean);

  return {
    formula: summary.formula,
    molWeight: summary.mol_weight,
    exactMass,
    condensedFormula,
    iupacName,
    summaryLine: parts.join(' | '),
  };
}
