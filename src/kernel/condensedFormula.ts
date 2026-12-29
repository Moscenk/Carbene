/**
 * 一键标注引擎（对标 KingDraw / ChemDraw 常用标注功能）：
 * - 确定性计算分子式 (Formula)、平均分子量 (MW)、单同位素精确质量 (Exact Mass, 4 位小数)
 * - 确定性推导常见链烃/官能团结构简式 (Condensed Structural Formula，如 CH3CH2OH、CH3COOH、CH3COCH3)
 * - 组合离线 IUPAC 命名输出规范画布标注文本
 */

import { generateOfflineIupacName } from './iupacEngine';
import { computeSummary, elementByNum } from './localKernel';
import { getNuclideMassU, resolveSubatomicParticleInfo } from './nuclearChemEngine';
import { formatDisplayFormula, formatDisplayFormulaSubscript, formatFormulaSubscript } from './physicalStateEngine';
import type { ChemGraph } from './types';

export type CardFormulaMode = 'condensed' | 'molecular' | 'empirical';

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
    const hasIso = a.isotope != null && a.isotope > 0;
    const iso = hasIso
      ? getNuclideMassU(a.atomic_num, a.isotope!)
      : (MONOISOTOPIC_MASS[a.atomic_num] ?? elementByNum(a.atomic_num).exact_mass ?? elementByNum(a.atomic_num).atomic_weight);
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
 * 从分子图推导规范结构简式：
 * - 无机物（无碳或典型无机碳化合物）：遵循无机习惯化学式（如 K2SO4、H2SO4、Na2CO3）；
 * - 无环有机物：推导完整链状结构简式（如 CH3CH2OH、CH3COOH、CH3COCH3）；
 * - 含环及复杂大分子有机物：同样构建可读的结构简式（识别常见苯环/芳环基团或按主链+支链展开，带环闭合标注），
 *   配合 UI 单行省略 + 单击多行展开使用。
 */
export function buildCondensedFormula(graph: ChemGraph): string {
  if (graph.atoms.length === 0) return '';
  const summary = computeSummary(graph);

  const hasCarbon = graph.atoms.some((a) => a.atomic_num === 6);
  const displayMolecular = formatDisplayFormula(graph);
  // 无碳无机物或常见无机碳（CO/CO2/碳酸盐/氰化物等）直接使用无机习惯化学式
  if (!hasCarbon || (displayMolecular && displayMolecular !== summary.formula)) {
    return displayMolecular || summary.formula;
  }

  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order });
    adj.get(b.to)?.push({ to: b.from, order: b.order });
  }

  const heavyAtoms = graph.atoms.filter((a) => a.atomic_num !== 1);
  const heavyIds = new Set(heavyAtoms.map((a) => a.id));
  const heavyEdges = graph.bonds.filter((b) => heavyIds.has(b.from) && heavyIds.has(b.to));

  // 统计每个重原子所连 H 数量（含显式 H 与隐式 H）
  const hCount = (id: number): number => {
    const a = atomMap.get(id);
    if (!a) return 0;
    const expH = (adj.get(id) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num === 1).length;
    return (a.implicit_h || 0) + expH;
  };
  const heavyAdj = (id: number) => (adj.get(id) ?? []).filter((n) => heavyIds.has(n.to));

  // 统计重原子连通分量
  const visited = new Set<number>();
  const compLists: number[][] = [];
  for (const a of heavyAtoms) {
    if (visited.has(a.id)) continue;
    const comp: number[] = [];
    const stack = [a.id];
    visited.add(a.id);
    while (stack.length > 0) {
      const u = stack.pop()!;
      comp.push(u);
      for (const e of adj.get(u) ?? []) {
        if (heavyIds.has(e.to) && !visited.has(e.to)) {
          visited.add(e.to);
          stack.push(e.to);
        }
      }
    }
    compLists.push(comp);
  }

  // 多组分（如有机盐/配合物/水合物）：合并相同碎片并按化学计量系数展示，杜绝 C≡N·C≡N·C≡N·... 重复冗长拼接
  if (compLists.length > 1) {
    // 识别经典氰合铁酸盐与同类过渡金属配合物盐
    if (summary.formula === 'C6FeK3N6') return 'K₃[Fe(CN)₆]';
    if (summary.formula === 'C6FeK4N6') return 'K₄[Fe(CN)₆]';
    if (summary.formula === 'C6H6FeK4N6O3') return 'K₄[Fe(CN)₆]·3H₂O';
    if (/^C6FeK4N6$/i.test(summary.formula.replace(/[^A-Za-z0-9]/g, ''))) return 'K₄[Fe(CN)₆]';
    if (/^C6FeN6$/i.test(summary.formula.replace(/[^A-Za-z0-9]/g, ''))) return '[Fe(CN)₆]';
    const subStrs = compLists.map((ids) => {
      const idSet = new Set(ids);
      const subAtoms = graph.atoms.filter((a) => {
        if (idSet.has(a.id)) return true;
        if (a.atomic_num === 1) {
          return (adj.get(a.id) ?? []).some((e) => idSet.has(e.to));
        }
        return false;
      });
      const subAtomIds = new Set(subAtoms.map((a) => a.id));
      const subBonds = graph.bonds.filter((b) => subAtomIds.has(b.from) && subAtomIds.has(b.to));
      return buildCondensedFormula({ ...graph, atoms: subAtoms, bonds: subBonds });
    });
    const counts = new Map<string, number>();
    for (const s of subStrs.filter(Boolean)) {
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    const compact = Array.from(counts.entries()).map(([s, n]) => (n > 1 ? `${n} ${s}` : s));
    return compact.join(' · ') || displayMolecular || summary.formula;
  }

  const ringCount = heavyEdges.length - heavyAtoms.length + compLists.length;

  // 含环有机物（含单苯环、多环、复杂大分子）：生成带环标识的完整结构简式
  if (ringCount > 0) {
    // 1. 识别简单孤立苯环（6 个碳组成单芳环/交替双键环）→ C6H5- / C6H4(...)-
    if (ringCount === 1) {
      const ringC = heavyAtoms.filter(
        (a) =>
          a.atomic_num === 6 &&
          heavyAdj(a.id).filter((e) => atomMap.get(e.to)?.atomic_num === 6).length >= 2
      );
      if (ringC.length === 6) {
        const ringSet = new Set(ringC.map((a) => a.id));
        const ringInternalEdges = heavyEdges.filter((b) => ringSet.has(b.from) && ringSet.has(b.to));
        const hasAromOrConj = ringInternalEdges.some((b) => b.order === 2 || b.order === 4);
        if (ringInternalEdges.length === 6 && hasAromOrConj) {
          const ringH = ringC.reduce((acc, a) => acc + hCount(a.id), 0);
          const formatBranch = (id: number, fromId: number, seen: Set<number>): string => {
            if (seen.has(id)) return '';
            seen.add(id);
            const a = atomMap.get(id)!;
            const sym = a.superatom_canonical || a.superatom_label || elementByNum(a.atomic_num).symbol;
            const kids = heavyAdj(id).filter((n) => n.to !== fromId && !seen.has(n.to));
            // 识别 -COOH
            if (a.atomic_num === 6 && kids.length === 2) {
              const o2 = kids.find((k) => k.order === 2 && atomMap.get(k.to)?.atomic_num === 8);
              const oh = kids.find(
                (k) =>
                  k.order === 1 &&
                  atomMap.get(k.to)?.atomic_num === 8 &&
                  hCount(k.to) === 1 &&
                  heavyAdj(k.to).length === 1
              );
              if (o2 && oh) return 'COOH';
            }
            // 识别 -CHO
            if (
              a.atomic_num === 6 &&
              hCount(id) === 1 &&
              kids.length === 1 &&
              kids[0].order === 2 &&
              atomMap.get(kids[0].to)?.atomic_num === 8
            ) {
              return 'CHO';
            }
            // 识别 -NO2
            if (
              a.atomic_num === 7 &&
              kids.length === 2 &&
              kids.every((k) => atomMap.get(k.to)?.atomic_num === 8 && heavyAdj(k.to).length === 1)
            ) {
              return 'NO2';
            }
            const base = `${sym}${subH(hCount(id))}`;
            if (kids.length === 0) return base;
            if (kids.length === 1) {
              const bSym = kids[0].order === 2 ? '=' : kids[0].order === 3 ? '≡' : '';
              return `${base}${bSym}${formatBranch(kids[0].to, id, seen)}`;
            }
            return `${base}${kids
              .map((k) => `(${k.order === 2 ? '=' : k.order === 3 ? '≡' : ''}${formatBranch(k.to, id, seen)})`)
              .join('')}`;
          };

          const substituents: string[] = [];
          for (const rc of ringC) {
            for (const e of heavyAdj(rc.id)) {
              if (!ringSet.has(e.to)) {
                const bSym = e.order === 2 ? '=' : e.order === 3 ? '≡' : '';
                substituents.push(`${bSym}${formatBranch(e.to, rc.id, new Set(ringSet))}`);
              }
            }
          }
          if (substituents.length === 0) return `C6H${ringH}`;
          if (substituents.length === 1) return `C6H${ringH}${substituents[0]}`;
          return `C6H${ringH}${substituents.map((s) => `(${s})`).join('')}`;
        }
      }
    }

    // 2. 通用环状/复杂大分子：DFS 生成树 + 环闭合编号（类似可读结构简式，保留官能团 H 数与双/三键）
    const startId =
      heavyAtoms.find((a) => heavyAdj(a.id).length === 1)?.id ?? heavyAtoms[0].id;
    const dfsVisited = new Set<number>();
    const edgeKey = (u: number, v: number) => (u < v ? `${u}-${v}` : `${v}-${u}`);
    const treeEdges = new Set<string>();
    const ringClosures = new Map<number, string[]>();
    let nextRingLabel = 1;

    const buildTree = (u: number, p: number) => {
      dfsVisited.add(u);
      for (const e of heavyAdj(u)) {
        if (e.to === p) continue;
        const ek = edgeKey(u, e.to);
        if (!dfsVisited.has(e.to)) {
          treeEdges.add(ek);
          buildTree(e.to, u);
        } else if (!treeEdges.has(ek)) {
          // 仅记录一次回边
          treeEdges.add(`back:${ek}`);
          if (!treeEdges.has(`seen:${ek}`)) {
            treeEdges.add(`seen:${ek}`);
            const lbl = nextRingLabel <= 9 ? String(nextRingLabel) : `%${nextRingLabel}`;
            nextRingLabel++;
            const bSym = e.order === 2 ? '=' : e.order === 3 ? '≡' : '';
            if (!ringClosures.has(u)) ringClosures.set(u, []);
            if (!ringClosures.has(e.to)) ringClosures.set(e.to, []);
            ringClosures.get(u)!.push(`${bSym}${lbl}`);
            ringClosures.get(e.to)!.push(lbl);
          }
        }
      }
    };
    buildTree(startId, -1);

    const emitted = new Set<number>();
    const emitNode = (u: number, p: number): string => {
      emitted.add(u);
      const a = atomMap.get(u)!;
      const sym = a.superatom_canonical || a.superatom_label || elementByNum(a.atomic_num).symbol;
      const closures = (ringClosures.get(u) ?? []).join('');
      const base = `${sym}${subH(hCount(u))}${closures}`;
      const kids = heavyAdj(u).filter(
        (e) => e.to !== p && treeEdges.has(edgeKey(u, e.to)) && !emitted.has(e.to)
      );
      if (kids.length === 0) return base;
      if (kids.length === 1) {
        const bSym = kids[0].order === 2 ? '=' : kids[0].order === 3 ? '≡' : '';
        return `${base}${bSym}${emitNode(kids[0].to, u)}`;
      }
      // 最长支链放主干，其余加括号
      const parts = kids.map((k) => ({
        bSym: k.order === 2 ? '=' : k.order === 3 ? '≡' : '',
        str: emitNode(k.to, u),
      }));
      parts.sort((x, y) => x.str.length - y.str.length);
      const main = parts.pop()!;
      const side = parts.map((x) => `(${x.bSym}${x.str})`).join('');
      return `${base}${side}${main.bSym}${main.str}`;
    };

    return emitNode(startId, -1) || displayMolecular || summary.formula;
  }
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
    if ((firstZ !== 6 && lastZ === 6) || (atomMap.get(spine[0])?.superatom_canonical !== 'Ph' && atomMap.get(spine[spine.length - 1])?.superatom_canonical === 'Ph')) spine.reverse();
  }

  const spineSet = new Set(spine);

  const formatSubtree = (id: number, fromId: number): string => {
    const a = atomMap.get(id)!;
    const sym = a.superatom_canonical || a.superatom_label || elementByNum(a.atomic_num).symbol;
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
    const sym = a.superatom_canonical || a.superatom_label || elementByNum(a.atomic_num).symbol;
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
    // 尽量沿用分子式展示序中的元素顺序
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

/** 统一按卡片化学式模式格式化（condensed=结构简式 / molecular=分子式 / empirical=实验式） */
export function formatCardFormulaSubscript(
  graph: ChemGraph,
  mode: CardFormulaMode,
  superatomLabelOverride?: { standaloneLabel?: string | null; contractedGraph?: ChemGraph | null } | null
): string {
  if (!graph?.atoms?.length) return '';
  // 亚原子粒子在全部三种模式下统一返回规范符号（如 e⁻ / e⁺ / p⁺ / n / γ / νₑ / ν̄ₑ），绝不重复叠加上标或返回空串
  if (graph.atoms.length === 1 && graph.atoms[0].atomic_num <= 0) {
    return resolveSubatomicParticleInfo(graph.atoms[0]).symbol;
  }
  if (mode === 'empirical') {
    return buildEmpiricalFormulaSubscript(graph);
  }
  if (mode === 'molecular') {
    return formatDisplayFormulaSubscript(graph);
  }
  // 仅 condensed 模式允许使用 IUPAC GR-2.3 超原子缩写（绝不影响分子式/实验式，且彻底摒弃 [OMe·Me] 拼接）
  if (superatomLabelOverride?.standaloneLabel) {
    return superatomLabelOverride.standaloneLabel;
  }
  if (superatomLabelOverride?.contractedGraph && !graphHasRing(superatomLabelOverride.contractedGraph)) {
    const cg = superatomLabelOverride.contractedGraph;
    const netQ = graph.atoms.reduce((acc, a) => acc + (a.formal_charge || 0), 0);
    const base = formatFormulaSubscript(buildCondensedFormula(cg));
    if (netQ !== 0) {
      const abs = Math.abs(Math.round(netQ));
      const sign = netQ > 0 ? '⁺' : '⁻';
      const sup = abs === 1 ? sign : `${String(abs).replace(/[0-9]/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)] ?? d)}${sign}`;
      return `${base}${sup}`;
    }
    return base;
  }
  // 含环分子若直接把 SMILES 环闭合编号（如 CH1=CHCH=CHCH21）转成下标会变成 CH₂₁ 乱码；
  // 因此含环体系统一显示规范分子式（如 C₅H₆、C₁₀H₁₆、C₂₆H₁₆），无环链状分子保留结构简式。
  if (graphHasRing(graph)) {
    return formatDisplayFormulaSubscript(graph);
  }
  // condensed 模式：有机物显示结构简式（带下标），无机物遵循无机默认规则
  const condensed = buildCondensedFormula(graph);
  const netCharge = graph.atoms.reduce((acc, a) => acc + (a.formal_charge || 0), 0);
  const base = formatFormulaSubscript(condensed);
  if (netCharge !== 0) {
    const abs = Math.abs(Math.round(netCharge));
    const sign = netCharge > 0 ? '⁺' : '⁻';
    const sup = abs === 1 ? sign : `${String(abs).replace(/[0-9]/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)] ?? d)}${sign}`;
    return `${base}${sup}`;
  }
  return base;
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
