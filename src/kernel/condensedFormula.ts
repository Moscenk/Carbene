/**
 * 一键标注引擎（对标 KingDraw / ChemDraw 常用标注功能）：
 * - 确定性计算分子式 (Formula)、平均分子量 (MW)、单同位素精确质量 (Exact Mass, 4 位小数)
 * - 确定性推导常见链烃/官能团结构简式 (Condensed Structural Formula，如 CH3CH2OH、CH3COOH、CH3COCH3)
 * - 组合离线 IUPAC 命名输出规范画布标注文本
 */

import { generateOfflineIupacName } from './iupacEngine';
import { computeSummary, elementByNum } from './localKernel';
import type { ChemGraph } from './types';

/** 常见元素最丰同位素精确质量 (IUPAC / NIST) */
const MONOISOTOPIC_MASS: Record<number, number> = {
  1: 1.00782503,
  5: 11.0093054,
  6: 12.0,
  7: 14.0030740,
  8: 15.99491462,
  9: 18.99840316,
  11: 22.98976928,
  12: 23.9850417,
  13: 26.9815385,
  14: 27.97692653,
  15: 30.97376199,
  16: 31.97207117,
  17: 34.96885268,
  19: 38.96370649,
  20: 39.96259086,
  25: 54.9380439,
  26: 55.9349363,
  27: 58.9331943,
  28: 57.9353424,
  29: 62.9295977,
  30: 63.929142,
  35: 78.9183376,
  46: 105.9034804,
  53: 126.9044719,
  78: 194.9647917,
  79: 196.9665687,
};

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
  let mass = 0;
  for (const a of graph.atoms) {
    const iso = MONOISOTOPIC_MASS[a.atomic_num] ?? elementByNum(a.atomic_num).exact_mass ?? elementByNum(a.atomic_num).atomic_weight;
    mass += iso + (a.implicit_h || 0) * MONOISOTOPIC_MASS[1];
  }
  return Number(mass.toFixed(4));
}

function subH(n: number): string {
  if (n <= 0) return '';
  if (n === 1) return 'H';
  return `H${n}`;
}

/**
 * 从无环/单环常见有机分子图推导规范结构简式（如 CH3CH2OH、CH3COOH、CH3COCH3、CH3CH(CH3)CH3）；
 * 复杂稠环/多环结构自动优雅回退到规范分子式，避免输出冗长不可读串。
 */
export function buildCondensedFormula(graph: ChemGraph): string {
  if (graph.atoms.length === 0) return '';
  const summary = computeSummary(graph);

  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order });
    adj.get(b.to)?.push({ to: b.from, order: b.order });
  }

  // 检测是否存在环（仅对无环链状分子直接展开结构简式；单苯环单取代特判 Ph-R）
  const heavyAtoms = graph.atoms.filter((a) => a.atomic_num !== 1);
  const heavyIds = new Set(heavyAtoms.map((a) => a.id));
  const heavyEdges = graph.bonds.filter((b) => heavyIds.has(b.from) && heavyIds.has(b.to));

  // 统计重原子连通分量数
  const visited = new Set<number>();
  let components = 0;
  for (const a of heavyAtoms) {
    if (visited.has(a.id)) continue;
    components++;
    const stack = [a.id];
    visited.add(a.id);
    while (stack.length > 0) {
      const u = stack.pop()!;
      for (const e of adj.get(u) ?? []) {
        if (heavyIds.has(e.to) && !visited.has(e.to)) {
          visited.add(e.to);
          stack.push(e.to);
        }
      }
    }
  }

  const ringCount = heavyEdges.length - heavyAtoms.length + components;
  if (components !== 1 || heavyAtoms.length > 16 || ringCount > 0) {
    return summary.formula;
  }

  // 统计每个重原子所连 H 数量（含显式 H 与隐式 H）
  const hCount = (id: number): number => {
    const a = atomMap.get(id);
    if (!a) return 0;
    const expH = (adj.get(id) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num === 1).length;
    return (a.implicit_h || 0) + expH;
  };

  // 找到最长重原子主链（两遍 BFS 树的直径）
  const heavyAdj = (id: number) => (adj.get(id) ?? []).filter((n) => heavyIds.has(n.to));
  const bfsFarthest = (start: number) => {
    const dist = new Map<number, number>([[start, 0]]);
    const parent = new Map<number, number | null>([[start, null]]);
    const q = [start];
    let far = start;
    while (q.length > 0) {
      const u = q.shift()!;
      if ((dist.get(u) ?? 0) > (dist.get(far) ?? 0)) far = u;
      for (const e of heavyAdj(u)) {
        if (!dist.has(e.to)) {
          dist.set(e.to, (dist.get(u) ?? 0) + 1);
          parent.set(e.to, u);
          q.push(e.to);
        }
      }
    }
    return { far, parent };
  };

  const end1 = bfsFarthest(heavyAtoms[0].id).far;
  const { far: end2, parent } = bfsFarthest(end1);
  const spine: number[] = [];
  let cur: number | null = end2;
  while (cur !== null) {
    spine.push(cur);
    cur = parent.get(cur) ?? null;
  }
  // 若末端为杂原子（如 -OH, -COOH, -Br），倾向把碳链放左、官能团放右
  if (spine.length >= 2) {
    const firstZ = atomMap.get(spine[0])?.atomic_num ?? 6;
    const lastZ = atomMap.get(spine[spine.length - 1])?.atomic_num ?? 6;
    if (firstZ !== 6 && lastZ === 6) spine.reverse();
  }

  const spineSet = new Set(spine);

  const formatSubtree = (id: number, fromId: number): string => {
    const a = atomMap.get(id)!;
    const sym = elementByNum(a.atomic_num).symbol;
    const kids = heavyAdj(id).filter((n) => n.to !== fromId);
    const base = `${sym}${subH(hCount(id))}`;
    if (kids.length === 0) return base;
    if (kids.length === 1) {
      const bondSym = kids[0].order === 2 ? '=' : kids[0].order === 3 ? '≡' : '';
      return `${base}${bondSym}${formatSubtree(kids[0].to, id)}`;
    }
    return `${base}${kids.map((k) => `(${k.order === 2 ? '=' : k.order === 3 ? '≡' : ''}${formatSubtree(k.to, id)})`).join('')}`;
  };

  let out = '';
  for (let i = 0; i < spine.length; i++) {
    const id = spine[i];
    const a = atomMap.get(id)!;
    const sym = elementByNum(a.atomic_num).symbol;
    const nextId = i + 1 < spine.length ? spine[i + 1] : null;
    const prevId = i > 0 ? spine[i - 1] : null;

    // 特判末端 -COOH：当前为 C，无下一碳，挂着 =O 和 -OH
    const branches = heavyAdj(id).filter((n) => !spineSet.has(n.to));
    const nextEdge = nextId ? heavyAdj(id).find((n) => n.to === nextId) : null;

    // 简写 -C(=O)OH -> COOH（兼容 =O 在主链或 -OH 在主链两种遍历顺序）
    const isCoohCase1 =
      a.atomic_num === 6 &&
      i === spine.length - 2 &&
      nextId !== null &&
      atomMap.get(nextId)?.atomic_num === 8 &&
      nextEdge?.order === 1 &&
      hCount(nextId) === 1 &&
      branches.length === 1 &&
      branches[0].order === 2 &&
      atomMap.get(branches[0].to)?.atomic_num === 8;
    const isCoohCase2 =
      a.atomic_num === 6 &&
      i === spine.length - 2 &&
      nextId !== null &&
      atomMap.get(nextId)?.atomic_num === 8 &&
      nextEdge?.order === 2 &&
      branches.length === 1 &&
      branches[0].order === 1 &&
      atomMap.get(branches[0].to)?.atomic_num === 8 &&
      hCount(branches[0].to) === 1 &&
      heavyAdj(branches[0].to).length === 1;
    if (isCoohCase1 || isCoohCase2) {
      out += 'COOH';
      break;
    }

    // 简写 -C(=O)H -> CHO
    if (
      a.atomic_num === 6 &&
      i === spine.length - 2 &&
      nextId !== null &&
      atomMap.get(nextId)?.atomic_num === 8 &&
      nextEdge?.order === 2 &&
      hCount(id) === 1 &&
      branches.length === 0
    ) {
      out += 'CHO';
      break;
    }

    // 简写酮基 -C(=O)- -> CO
    if (
      a.atomic_num === 6 &&
      prevId !== null &&
      nextId !== null &&
      hCount(id) === 0 &&
      branches.length === 1 &&
      branches[0].order === 2 &&
      atomMap.get(branches[0].to)?.atomic_num === 8
    ) {
      out += 'CO';
      continue;
    }

    out += `${sym}${subH(hCount(id))}`;
    for (const br of branches) {
      const bSym = br.order === 2 ? '=' : br.order === 3 ? '≡' : '';
      out += `(${bSym}${formatSubtree(br.to, id)})`;
    }
    if (nextEdge) {
      if (nextEdge.order === 2) out += '=';
      else if (nextEdge.order === 3) out += '≡';
    }
  }

  return out || summary.formula;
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
