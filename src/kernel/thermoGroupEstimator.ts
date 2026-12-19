/**
 * 离线有机物 Benson 基团贡献法 (Group Additivity) 热力学估算器
 * 直接基于 ChemGraph 拓扑估算标准生成焓 ΔHf°(298)、绝对熵 S°(298) 与标准生成吉布斯自由能 ΔGf°(298)，
 * 用于为 52 万离线物质库中缺乏实验热力学数据的有机物提供毫秒级物理估算（标注为估算值，不冒充实验基线）。
 */

import type { AtomNode, ChemGraph } from './types';

export interface BensonThermoEstimate {
  hf298KjMol: number;
  s298JMolK: number;
  gf298KjMol: number;
  coverage: number; // 0..1 已匹配重原子比例
  method: 'Benson-GA';
}

interface GroupParam {
  hf: number; // kJ/mol
  s: number;  // J/(mol·K)
}

// 常见元素 298.15 K 标准态原子熵 S°_elem (J/(mol·K) per atom)，用于 ΔfG° = ΔfH° - T·(S° - Σ ν_i S°_elem)
const ELEM_STD_ENTROPY_J: Record<number, number> = {
  1: 65.34,  // 1/2 H2(g)
  6: 5.74,   // C(graphite)
  7: 95.80,  // 1/2 N2(g)
  8: 102.57, // 1/2 O2(g)
  9: 101.40, // 1/2 F2(g)
  15: 41.09, // P(white)
  16: 32.05, // S(rhombic)
  17: 111.54,// 1/2 Cl2(g)
  35: 76.10, // 1/2 Br2(l)
  53: 58.07, // 1/2 I2(s)
};

// Benson / NIST-WebBook 标准基团贡献参数 (298.15 K 气相近似，ΔrG° 差值对消系统误差通常在 5-15 kJ/mol 内)
const BENSON_GROUPS: Record<string, GroupParam> = {
  // sp3 碳
  'C-(H)4': { hf: -74.8, s: 186.3 },
  'C-(C)(H)3': { hf: -42.2, s: 127.2 },
  'C-(C)2(H)2': { hf: -20.7, s: 39.4 },
  'C-(C)3(H)': { hf: -7.9, s: -50.5 },
  'C-(C)4': { hf: 2.1, s: -146.9 },
  'C-(O)(H)3': { hf: -42.2, s: 127.2 },
  'C-(C)(O)(H)2': { hf: -33.9, s: 41.0 },
  'C-(C)2(O)(H)': { hf: -30.1, s: -46.0 },
  'C-(C)3(O)': { hf: -27.6, s: -140.0 },
  'C-(N)(H)3': { hf: -42.2, s: 127.2 },
  'C-(C)(N)(H)2': { hf: -27.6, s: 41.0 },
  'C-(C)2(N)(H)': { hf: -21.8, s: -49.0 },
  'C-(X)(H)3': { hf: -82.0, s: 125.0 },
  'C-(C)(X)(H)2': { hf: -69.0, s: 40.0 },
  'C-(C)2(X)(H)': { hf: -62.0, s: -45.0 },
  'C-(C)(X)2(H)': { hf: -102.0, s: 42.0 },
  'C-(X)3(H)': { hf: -135.0, s: 120.0 },
  // 烯烃 sp2 碳
  'Cd-(H)2': { hf: 26.2, s: 115.5 },
  'Cd-(C)(H)': { hf: 35.9, s: 33.4 },
  'Cd-(C)2': { hf: 43.3, s: -53.1 },
  'Cd-(O)(H)': { hf: 36.0, s: 33.5 },
  'Cd-(C)(O)': { hf: 43.0, s: -50.0 },
  'Cd-(X)(H)': { hf: 5.0, s: 34.0 },
  // 炔烃 sp 碳
  'Ct-(H)': { hf: 112.7, s: 103.3 },
  'Ct-(C)': { hf: 115.3, s: 26.6 },
  'CN': { hf: 126.0, s: 110.0 },
  // 芳环碳
  'Cb-(H)': { hf: 13.8, s: 48.2 },
  'Cb-(C)': { hf: 23.1, s: -32.2 },
  'Cb-(O)': { hf: -3.8, s: -42.7 },
  'Cb-(N)': { hf: -2.1, s: -40.5 },
  'Cb-(X)': { hf: -15.9, s: -32.0 },
  // 羰基碳
  'CO-(H)2': { hf: -108.6, s: 218.8 },
  'CO-(C)(H)': { hf: -121.8, s: 146.1 },
  'CO-(C)2': { hf: -131.4, s: 62.8 },
  'CO-(C)(O)': { hf: -146.9, s: 61.8 },
  'CO-(O)(H)': { hf: -134.3, s: 146.0 },
  'CO-(C)(N)': { hf: -137.2, s: 65.0 },
  'CO-(O)2': { hf: -175.0, s: 60.0 },
  // 氧
  'O-(H)2': { hf: -241.8, s: 188.8 },
  'O-(H)(C)': { hf: -158.6, s: 121.6 },
  'O-(H)(CO)': { hf: -243.1, s: 102.6 },
  'O-(H)(Cb)': { hf: -158.6, s: 121.6 },
  'O-(C)2': { hf: -97.1, s: 36.3 },
  'O-(C)(CO)': { hf: -180.3, s: 35.1 },
  'O-(CO)2': { hf: -213.0, s: 34.0 },
  // 氮
  'N-(H)3': { hf: -45.9, s: 192.8 },
  'N-(H)2(C)': { hf: 20.1, s: 124.3 },
  'N-(H)(C)2': { hf: 64.4, s: 37.4 },
  'N-(C)3': { hf: 102.1, s: -56.3 },
  'N-(H)2(CO)': { hf: -62.3, s: 103.3 },
  'N-(H)(C)(CO)': { hf: -18.4, s: 16.3 },
  'N-arom': { hf: 55.0, s: 46.0 },
  'NO2': { hf: -32.0, s: 145.0 },
  // 卤素（已计入 C-(X) 时仅补充原子差值；单质/氢化物单独处理）
  'F-sub': { hf: -175.0, s: 108.0 },
  'Cl-sub': { hf: -28.0, s: 118.0 },
  'Br-sub': { hf: 18.0, s: 130.0 },
  'I-sub': { hf: 68.0, s: 139.0 },
  // 硫
  'S-(H)(C)': { hf: 19.3, s: 136.9 },
  'S-(C)2': { hf: 48.2, s: 55.0 },
};

const HALOGEN_Z = new Set([9, 17, 35, 53]);

function isOrganicEligible(graph: ChemGraph): boolean {
  if (graph.atoms.length === 0) return false;
  const hasCarbon = graph.atoms.some((a) => a.atomic_num === 6);
  if (!hasCarbon) return false;
  // 仅限常见有机主族元素（C, H, N, O, F, P, S, Cl, Br, I）
  const allowed = new Set([1, 6, 7, 8, 9, 15, 16, 17, 35, 53]);
  return graph.atoms.every((a) => allowed.has(a.atomic_num));
}

function countSmallRings(graph: ChemGraph): { r3: number; r4: number; r5: number } {
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const ringSigs = new Set<string>();
  let r3 = 0;
  let r4 = 0;
  let r5 = 0;
  const ids = graph.atoms.map((a) => a.id);
  for (const start of ids) {
    const dfs = (cur: number, path: number[]) => {
      if (path.length > 5) return;
      for (const nb of adj.get(cur) ?? []) {
        if (nb === start && path.length >= 3) {
          const sig = [...path].sort((a, b) => a - b).join('-');
          if (!ringSigs.has(sig)) {
            ringSigs.add(sig);
            if (path.length === 3) r3++;
            else if (path.length === 4) r4++;
            else if (path.length === 5) r5++;
          }
        } else if (nb > start && !path.includes(nb) && path.length < 5) {
          dfs(nb, [...path, nb]);
        }
      }
    };
    dfs(start, [start]);
  }
  return { r3, r4, r5 };
}

/** 估算单个有机分子的 298.15 K 热力学参数（Benson 基团加和法） */
export function estimateOrganicThermoBenson(graph: ChemGraph): BensonThermoEstimate | null {
  if (!isOrganicEligible(graph)) return null;

  const atomById = new Map<number, AtomNode>(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number; isAromatic: boolean }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    const isAr = b.order === 1.5 || b.order === 4;
    adj.get(b.from)?.push({ to: b.to, order: b.order, isAromatic: isAr });
    adj.get(b.to)?.push({ to: b.from, order: b.order, isAromatic: isAr });
  }

  // 统计各元素总原子数（含隐式氢）
  const elemCounts = new Map<number, number>();
  for (const a of graph.atoms) {
    elemCounts.set(a.atomic_num, (elemCounts.get(a.atomic_num) ?? 0) + 1);
    if (a.implicit_h > 0) {
      elemCounts.set(1, (elemCounts.get(1) ?? 0) + a.implicit_h);
    }
  }

  let totalHf = 0;
  let totalS = 0;
  let heavyTotal = 0;
  let heavyMatched = 0;

  const isCarbonylC = (id: number): boolean => {
    const a = atomById.get(id);
    if (!a || a.atomic_num !== 6) return false;
    return (adj.get(id) ?? []).some((e) => e.order === 2 && atomById.get(e.to)?.atomic_num === 8);
  };

  for (const a of graph.atoms) {
    if (a.atomic_num === 1) continue;
    heavyTotal++;
    const nbs = adj.get(a.id) ?? [];
    const expH = nbs.filter((e) => atomById.get(e.to)?.atomic_num === 1).length;
    const hCount = Math.max(0, a.implicit_h + expH);
    const heavyNbs = nbs.filter((e) => atomById.get(e.to)?.atomic_num !== 1);
    const isAr = Boolean(a.is_aromatic) || nbs.some((e) => e.isAromatic);

    let param: GroupParam | undefined;

    if (a.atomic_num === 6) {
      const hasDoubleO = heavyNbs.some((e) => e.order === 2 && atomById.get(e.to)?.atomic_num === 8);
      const hasTripleN = heavyNbs.some((e) => e.order === 3 && atomById.get(e.to)?.atomic_num === 7);
      const hasTripleC = heavyNbs.some((e) => e.order === 3 && atomById.get(e.to)?.atomic_num === 6);
      const hasDoubleC = heavyNbs.some((e) => e.order === 2 && atomById.get(e.to)?.atomic_num === 6);
      const halCount = heavyNbs.filter((e) => HALOGEN_Z.has(atomById.get(e.to)?.atomic_num ?? 0)).length;
      const oCount = heavyNbs.filter((e) => atomById.get(e.to)?.atomic_num === 8 && e.order === 1).length;
      const nCount = heavyNbs.filter((e) => atomById.get(e.to)?.atomic_num === 7 && e.order === 1).length;
      const cCount = heavyNbs.filter((e) => atomById.get(e.to)?.atomic_num === 6).length;

      if (hasTripleN) {
        param = BENSON_GROUPS['CN'];
      } else if (hasDoubleO) {
        if (oCount >= 2) param = BENSON_GROUPS['CO-(O)2'];
        else if (oCount === 1 && hCount >= 1) param = BENSON_GROUPS['CO-(O)(H)'];
        else if (oCount === 1) param = BENSON_GROUPS['CO-(C)(O)'];
        else if (nCount >= 1) param = BENSON_GROUPS['CO-(C)(N)'];
        else if (hCount >= 2) param = BENSON_GROUPS['CO-(H)2'];
        else if (hCount === 1) param = BENSON_GROUPS['CO-(C)(H)'];
        else param = BENSON_GROUPS['CO-(C)2'];
      } else if (isAr) {
        if (hCount >= 1) param = BENSON_GROUPS['Cb-(H)'];
        else if (oCount >= 1) param = BENSON_GROUPS['Cb-(O)'];
        else if (nCount >= 1) param = BENSON_GROUPS['Cb-(N)'];
        else if (halCount >= 1) param = BENSON_GROUPS['Cb-(X)'];
        else param = BENSON_GROUPS['Cb-(C)'];
      } else if (hasTripleC) {
        param = hCount >= 1 ? BENSON_GROUPS['Ct-(H)'] : BENSON_GROUPS['Ct-(C)'];
      } else if (hasDoubleC) {
        if (hCount >= 2) param = BENSON_GROUPS['Cd-(H)2'];
        else if (halCount >= 1) param = BENSON_GROUPS['Cd-(X)(H)'];
        else if (oCount >= 1 && hCount >= 1) param = BENSON_GROUPS['Cd-(O)(H)'];
        else if (oCount >= 1) param = BENSON_GROUPS['Cd-(C)(O)'];
        else if (hCount === 1) param = BENSON_GROUPS['Cd-(C)(H)'];
        else param = BENSON_GROUPS['Cd-(C)2'];
      } else {
        // sp3 碳
        if (halCount >= 3) param = BENSON_GROUPS['C-(X)3(H)'];
        else if (halCount === 2) param = BENSON_GROUPS['C-(C)(X)2(H)'];
        else if (halCount === 1) {
          param = hCount >= 3 ? BENSON_GROUPS['C-(X)(H)3'] : hCount === 2 ? BENSON_GROUPS['C-(C)(X)(H)2'] : BENSON_GROUPS['C-(C)2(X)(H)'];
        } else if (oCount >= 1) {
          param = hCount >= 3 ? BENSON_GROUPS['C-(O)(H)3'] : hCount === 2 ? BENSON_GROUPS['C-(C)(O)(H)2'] : hCount === 1 ? BENSON_GROUPS['C-(C)2(O)(H)'] : BENSON_GROUPS['C-(C)3(O)'];
        } else if (nCount >= 1) {
          param = hCount >= 3 ? BENSON_GROUPS['C-(N)(H)3'] : hCount === 2 ? BENSON_GROUPS['C-(C)(N)(H)2'] : BENSON_GROUPS['C-(C)2(N)(H)'];
        } else {
          if (hCount >= 4) param = BENSON_GROUPS['C-(H)4'];
          else if (hCount === 3) param = BENSON_GROUPS['C-(C)(H)3'];
          else if (hCount === 2) param = BENSON_GROUPS['C-(C)2(H)2'];
          else if (hCount === 1) param = BENSON_GROUPS['C-(C)3(H)'];
          else if (cCount >= 4) param = BENSON_GROUPS['C-(C)4'];
          else param = BENSON_GROUPS['C-(C)3(H)'];
        }
      }
    } else if (a.atomic_num === 8) {
      // 羰基双键氧与硝基氧已并入 CO / NO2 基团，避免重复计数
      const isDoubleToC = heavyNbs.length === 1 && heavyNbs[0].order === 2 && atomById.get(heavyNbs[0].to)?.atomic_num === 6;
      const isToNitroN = heavyNbs.length === 1 && atomById.get(heavyNbs[0].to)?.atomic_num === 7 && (adj.get(heavyNbs[0].to)?.filter((e) => atomById.get(e.to)?.atomic_num === 8).length ?? 0) >= 2;
      if (isDoubleToC || isToNitroN) {
        heavyMatched++;
        continue;
      }
      const coNbs = heavyNbs.filter((e) => isCarbonylC(e.to)).length;
      if (hCount >= 2) param = BENSON_GROUPS['O-(H)2'];
      else if (hCount === 1) param = coNbs >= 1 ? BENSON_GROUPS['O-(H)(CO)'] : BENSON_GROUPS['O-(H)(C)'];
      else if (coNbs >= 2) param = BENSON_GROUPS['O-(CO)2'];
      else if (coNbs === 1) param = BENSON_GROUPS['O-(C)(CO)'];
      else param = BENSON_GROUPS['O-(C)2'];
    } else if (a.atomic_num === 7) {
      const oNbs = heavyNbs.filter((e) => atomById.get(e.to)?.atomic_num === 8).length;
      const hasTripleC = heavyNbs.some((e) => e.order === 3 && atomById.get(e.to)?.atomic_num === 6);
      if (hasTripleC) {
        heavyMatched++;
        continue;
      }
      const coNbs = heavyNbs.filter((e) => isCarbonylC(e.to)).length;
      if (oNbs >= 2) param = BENSON_GROUPS['NO2'];
      else if (isAr) param = BENSON_GROUPS['N-arom'];
      else if (hCount >= 3) param = BENSON_GROUPS['N-(H)3'];
      else if (coNbs >= 1) param = hCount >= 2 ? BENSON_GROUPS['N-(H)2(CO)'] : BENSON_GROUPS['N-(H)(C)(CO)'];
      else if (hCount === 2) param = BENSON_GROUPS['N-(H)2(C)'];
      else if (hCount === 1) param = BENSON_GROUPS['N-(H)(C)2'];
      else param = BENSON_GROUPS['N-(C)3'];
    } else if (HALOGEN_Z.has(a.atomic_num)) {
      param =
        a.atomic_num === 9
          ? BENSON_GROUPS['F-sub']
          : a.atomic_num === 17
            ? BENSON_GROUPS['Cl-sub']
            : a.atomic_num === 35
              ? BENSON_GROUPS['Br-sub']
              : BENSON_GROUPS['I-sub'];
    } else if (a.atomic_num === 16) {
      param = hCount >= 1 ? BENSON_GROUPS['S-(H)(C)'] : BENSON_GROUPS['S-(C)2'];
    }

    if (param) {
      totalHf += param.hf;
      totalS += param.s;
      heavyMatched++;
    }
  }

  if (heavyTotal === 0) return null;
  const coverage = heavyMatched / heavyTotal;
  if (coverage < 0.75) return null;

  // 小环张力校正 (kJ/mol)
  const rings = countSmallRings(graph);
  totalHf += rings.r3 * 115.0 + rings.r4 * 110.0 + rings.r5 * 26.0;

  // ΔfG°(298) = ΔfH°(298) - 298.15 * (S°(298) - Σ n_i * S°_elem_i) / 1000
  let elemS = 0;
  for (const [z, cnt] of elemCounts.entries()) {
    const se = ELEM_STD_ENTROPY_J[z];
    if (se !== undefined) elemS += se * cnt;
  }
  const deltaSf = totalS - elemS;
  const gf298 = totalHf - (298.15 * deltaSf) / 1000.0;

  return {
    hf298KjMol: Math.round(totalHf * 10) / 10,
    s298JMolK: Math.round(totalS * 10) / 10,
    gf298KjMol: Math.round(gf298 * 10) / 10,
    coverage,
    method: 'Benson-GA',
  };
}

/** 用 Benson 基团贡献法估算完整有机反应的 ΔrG°(298) (kJ/mol) */
export function estimateReactionDeltaGBenson(
  reactants: Array<{ graph: ChemGraph; coeff?: number }>,
  products: Array<{ graph: ChemGraph; coeff?: number }>
): number | null {
  if (reactants.length === 0 || products.length === 0) return null;
  let rSum = 0;
  for (const r of reactants) {
    const est = estimateOrganicThermoBenson(r.graph);
    if (!est) return null;
    rSum += est.gf298KjMol * (r.coeff ?? 1);
  }
  let pSum = 0;
  for (const p of products) {
    const est = estimateOrganicThermoBenson(p.graph);
    if (!est) return null;
    pSum += est.gf298KjMol * (p.coeff ?? 1);
  }
  const dg = pSum - rSum;
  if (!Number.isFinite(dg) || Math.abs(dg) > 4000) return null;
  return Math.round(dg * 10) / 10;
}
