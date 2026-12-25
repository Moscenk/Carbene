/**
 * 卡片介质与活度状态（MediumState）统一解析层：
 * - 显式区分纯化合物/无水液态 (neat)、水溶液 (aqueous) 与有机相 (organic)
 * - 提供溶质摩尔浓度 molarity、水活度 waterActivity 与 Hammett 酸度函数 H₀
 * - 供 Nernst 方程动态电极电势分流与无水/水相 HF 等体系直接读取，避免各规则散落正则猜测
 */

import { computeSummary } from './localKernel';
import type { CanvasNode, ChemGraph, MediumState } from './types';

function graphContainsSeparateWater(g: ChemGraph): boolean {
  if (!g || g.atoms.length < 2) return false;
  const adj = new Map<number, number[]>();
  for (const a of g.atoms) adj.set(a.id, []);
  for (const b of g.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const visited = new Set<number>();
  let compCount = 0;
  let hasWater = false;
  for (const a of g.atoms) {
    if (visited.has(a.id)) continue;
    compCount++;
    const stack = [a.id];
    const comp: ChemGraph['atoms'] = [];
    visited.add(a.id);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const node = g.atoms.find((x) => x.id === cur);
      if (node) comp.push(node);
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          stack.push(nxt);
        }
      }
    }
    const idSet = new Set(comp.map((x) => x.id));
    const sub: ChemGraph = {
      ...g,
      atoms: comp,
      bonds: g.bonds.filter((b) => idSet.has(b.from) && idSet.has(b.to)),
    };
    if (computeSummary(sub).formula === 'H2O') hasWater = true;
  }
  return compCount >= 2 && hasWater;
}

/**
 * 根据标题、分子图与（可选）显式 medium_state 解析标准化的 MediumState。
 * 优先级：node.medium_state 显式字段 > 图中含独立 H₂O 片段 > 已知酸/溶液默认活度 > 纯化合物 neat。
 */
export function resolveMediumState(
  node: Pick<CanvasNode, 'title' | 'graph' | 'medium_state'> | null | undefined,
  fallbackSolvent?: string | null
): MediumState {
  if (!node) {
    return { phase: 'neat', waterActivity: 0 };
  }
  if (node.medium_state) {
    return node.medium_state;
  }

  const title = (node.title ?? '').trim();
  const formula = computeSummary(node.graph).formula;
  const hasWaterFrag = graphContainsSeparateWater(node.graph);
  const hasDiluteTag = /稀|dilute/i.test(title) && !/浓|conc|发烟/i.test(title);
  const hasConcTag = /浓|conc|发烟|fuming/i.test(title);
  const hasAnhydrousTag = /无水|anhydrous|纯品|液态氟化氢|气态/i.test(title);
  const hasAqueousTag = hasWaterFrag || /溶液|水溶液|双氧水|氨水|氢氟酸|盐酸|\(aq\)|aq\)/i.test(title);

  // 1. 硫酸 H2SO4
  if (formula === 'H2O4S' || formula === 'H2SO4') {
    if (hasDiluteTag) {
      return { phase: 'aqueous', molarity: 1.5, waterActivity: 0.94, label: '稀硫酸水溶液 (~1.5 M)' };
    }
    if (hasConcTag || hasAnhydrousTag) {
      return { phase: 'neat', molarity: 18.4, waterActivity: 0.01, hammettH0: -11.9, label: '98% 浓硫酸' };
    }
    if (fallbackSolvent === 'water') {
      return { phase: 'aqueous', molarity: 1.5, waterActivity: 0.94, label: '水相稀硫酸' };
    }
    return { phase: 'neat', molarity: 18.4, waterActivity: 0.01, hammettH0: -11.9, label: '浓硫酸' };
  }

  // 2. 硝酸 HNO3
  if (formula === 'HNO3' || formula === 'NO3H') {
    if (hasDiluteTag) {
      return { phase: 'aqueous', molarity: 2.0, waterActivity: 0.92, label: '稀硝酸水溶液 (~2 M)' };
    }
    return { phase: 'aqueous', molarity: 15.8, waterActivity: 0.35, hammettH0: -6.3, label: '68% 浓硝酸 (~15.8 M)' };
  }

  // 3. 盐酸 / 氯化氢 HCl
  if (formula === 'ClH' || formula === 'HCl') {
    if (hasAnhydrousTag) {
      return { phase: 'neat', waterActivity: 0, label: '无水氯化氢' };
    }
    if (hasDiluteTag) {
      return { phase: 'aqueous', molarity: 1.0, waterActivity: 0.96, label: '稀盐酸 (~1 M)' };
    }
    if (hasConcTag) {
      return { phase: 'aqueous', molarity: 12.0, waterActivity: 0.45, hammettH0: -4.4, label: '37% 浓盐酸 (~12 M)' };
    }
    // 裸 HCl 在水相下默认 2 M 中等稀盐酸；neat 下按无水气态
    if (hasAqueousTag || fallbackSolvent === 'water') {
      return { phase: 'aqueous', molarity: 2.0, waterActivity: 0.93, label: '盐酸水溶液 (~2 M)' };
    }
    return { phase: 'neat', waterActivity: 0, label: '氯化氢' };
  }

  // 4. 氟化氢 / 氢氟酸 HF (FH 或 F.O -> FH3O)
  if (formula === 'FH' || formula === 'HF' || (hasWaterFrag && (formula === 'FH3O' || /氢氟酸|HF/i.test(title)))) {
    if (hasAnhydrousTag || (!hasAqueousTag && !hasWaterFrag && !/氢氟酸/i.test(title) && fallbackSolvent !== 'water')) {
      return {
        phase: 'neat',
        molarity: 49.5,
        waterActivity: 0,
        hammettH0: -11.0,
        label: '无水氟化氢 (H₀ ≈ -11)',
      };
    }
    return {
      phase: 'aqueous',
      molarity: hasDiluteTag ? 2.0 : 22.0,
      waterActivity: hasDiluteTag ? 0.95 : 0.55,
      label: hasDiluteTag ? '稀氢氟酸水溶液' : '40% 氢氟酸水溶液 (~22 M)',
    };
  }

  // 5. 过氧化氢 / 双氧水
  if (formula === 'H2O2' || (hasWaterFrag && /过氧化氢|双氧水/i.test(title))) {
    if (hasAqueousTag || hasWaterFrag) {
      return { phase: 'aqueous', molarity: 9.8, waterActivity: 0.72, label: '30% 过氧化氢水溶液' };
    }
    return { phase: 'neat', waterActivity: 0, label: '纯过氧化氢' };
  }

  // 6. 其余含水片段或明确溶液卡片
  if (hasAqueousTag) {
    return {
      phase: 'aqueous',
      molarity: hasConcTag ? 10.0 : 1.0,
      waterActivity: hasConcTag ? 0.55 : 0.96,
      label: '水溶液',
    };
  }

  if (fallbackSolvent === 'water') {
    return { phase: 'aqueous', molarity: 1.0, waterActivity: 0.98 };
  }

  return { phase: 'neat', waterActivity: 0 };
}

export function isAqueousMedium(ms: MediumState): boolean {
  return ms.phase === 'aqueous' || ms.waterActivity >= 0.05;
}

export function isAnhydrousNeat(ms: MediumState): boolean {
  return ms.phase === 'neat' && ms.waterActivity <= 0.02;
}

export function isConcentratedAcidMedium(ms: MediumState): boolean {
  return (ms.molarity ?? 0) >= 6.0 || (ms.hammettH0 !== undefined && ms.hammettH0 <= -4.0);
}

export function isDiluteAcidMedium(ms: MediumState): boolean {
  return ms.phase === 'aqueous' && !isConcentratedAcidMedium(ms);
}
