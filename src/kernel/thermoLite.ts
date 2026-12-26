/**
 * 共享的 L1 确定性热力学估算器（BDE + 气相熵变）；Steam/桌面/Web 统一使用，
 * 供 Stage 2 校验与第一阶段规则（如氧化动力学）共享，避免各自复制一套硬编码热化学。
 */
import { computeSummary } from './localKernel';
import type { ChemGraph } from './types';

const SANDBOX_PRESSURE_BAR_MIN = 1e-4;
const SANDBOX_PRESSURE_BAR_MAX = 1e4;

function countElementsLocal(graphs: ChemGraph[], coeffs?: number[]): Map<number, number> {
  const counts = new Map<number, number>();
  graphs.forEach((g, idx) => {
    const c = coeffs?.[idx] ?? 1;
    for (const a of g.atoms) {
      counts.set(a.atomic_num, (counts.get(a.atomic_num) ?? 0) + c);
      if (a.implicit_h > 0) counts.set(1, (counts.get(1) ?? 0) + a.implicit_h * c);
    }
  });
  return counts;
}

function isAtomBalancedLocal(
  reactantGraphs: ChemGraph[],
  productGraphs: ChemGraph[],
  reactantCoeffs?: number[],
  productCoeffs?: number[]
): boolean {
  const r = countElementsLocal(reactantGraphs, reactantCoeffs);
  const p = countElementsLocal(productGraphs, productCoeffs);
  const zs = new Set([...r.keys(), ...p.keys()]);
  for (const z of zs) if ((r.get(z) ?? 0) !== (p.get(z) ?? 0)) return false;
  return true;
}

/**
 * 常用共价键平均键解离能 BDE (kJ/mol)，用于无 GFN2-xTB 时的 L1 热力学估算回退。
 * 键能越负表示成键越稳，ΔH ≈ Σ BDE(断键) - Σ BDE(成键)。
 */
export function lookupBondEnergyKj(z1: number, z2: number, order: number): number {
  const a = Math.min(z1, z2);
  const b = Math.max(z1, z2);
  const key = `${a}-${b}-${Math.round(order)}`;
  const table: Record<string, number> = {
    '1-1-1': 436, // H-H
    '1-6-1': 413, // C-H
    '1-7-1': 391, // N-H
    '1-8-1': 463, // O-H
    '1-17-1': 431, // H-Cl
    '1-35-1': 366, // H-Br
    '6-6-1': 348, // C-C
    '6-6-2': 614, // C=C
    '6-6-3': 839, // C#C
    '6-7-1': 305, // C-N
    '6-7-2': 615, // C=N
    '6-7-3': 891, // C#N
    '6-8-1': 358, // C-O
    '6-8-2': 799, // C=O
    '6-9-1': 485, // C-F
    '6-17-1': 328, // C-Cl
    '6-35-1': 276, // C-Br
    '6-53-1': 240, // C-I
    '7-8-1': 201, // N-O
    '7-8-2': 607, // N=O
    '8-8-1': 146, // O-O
    '8-8-2': 498, // O=O
    '1-15-1': 322, // P-H
    '6-15-1': 264, // P-C
    '8-15-1': 335, // P-O
    '8-15-2': 544, // P=O
    '15-17-1': 326, // P-Cl
    '1-16-1': 347, // S-H
    '6-16-1': 272, // C-S
    '8-16-1': 265, // S-O
    '8-16-2': 523, // S=O
    '16-17-1': 255, // S-Cl
  };
  if (table[key] !== undefined) return table[key];
  if (order >= 2) return 560;
  return 310;
}

/**
 * 估算单个分子图的内部键能总和 + 离子对稳定化修正（kJ/mol，越大越稳定）。
 */
const STANDARD_GAS_FORMULAS = new Set([
  'H2', 'O2', 'O3', 'N2', 'F2', 'Cl2', 'He', 'Ne', 'Ar', 'Kr', 'Xe',
  'CO', 'CO2', 'NO', 'NO2', 'N2O', 'SO2', 'O2S', 'H2S', 'NH3', 'H3N',
  'HCl', 'ClH', 'HBr', 'BrH', 'HI', 'IH', 'HF', 'FH',
  'CH4', 'C2H6', 'C2H4', 'C2H2', 'C3H8', 'C3H6', 'C4H10', 'C4H8',
  'PH3', 'H3P', 'SiH4', 'B2H6', 'SF6', 'BF3', 'COCl2', 'CCl2O',
]);

function isGasAtTempLocal(graph: ChemGraph, formula: string, tempK: number): boolean {
  if (STANDARD_GAS_FORMULAS.has(formula)) return true;
  if (formula === 'H2O' && tempK >= 373.15) return true;
  // 高温（如点燃/燃烧 >= 420 K）下中小分子烃类（C1–C8）为气相
  if (tempK >= 420 && graph.atoms.length > 0 && graph.atoms.every((a) => a.atomic_num === 6 || a.atomic_num === 1)) {
    const cCount = graph.atoms.filter((a) => a.atomic_num === 6).length;
    if (cCount >= 1 && cCount <= 8) return true;
  }
  return false;
}

export function estimateGraphStabilizationKj(graph: ChemGraph, tempK = 298): { bondSumKj: number; isGas: boolean } {
  const amap = new Map(graph.atoms.map((a) => [a.id, a]));
  let bondSum = 0;

  for (const b of graph.bonds) {
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) continue;
    bondSum += lookupBondEnergyKj(a1.atomic_num, a2.atomic_num, b.order);
    // Pauling 相邻同号电荷库仑排斥惩罚（如 [O+]=[N+]、[OH+]-[N+] 显著不稳定）
    if (
      (a1.formal_charge > 0 && a2.formal_charge > 0) ||
      (a1.formal_charge < 0 && a2.formal_charge < 0)
    ) {
      bondSum -= 120;
    }
  }

  let positiveMetalIons = 0;
  let negativeAnions = 0;
  for (const a of graph.atoms) {
    const ih = a.implicit_h || 0;
    if (ih > 0) {
      bondSum += ih * lookupBondEnergyKj(1, a.atomic_num, 1);
    }
    if ((a.atomic_num === 3 || a.atomic_num === 11 || a.atomic_num === 19) && a.formal_charge > 0) {
      positiveMetalIons += 1;
    }
    if (a.formal_charge < 0) {
      negativeAnions += 1;
    }
  }

  const ionPairs = Math.min(positiveMetalIons, negativeAnions);
  bondSum += ionPairs * 265;

  // 扣减高张力三元环（≈115 kJ/mol）与四元环（≈110 kJ/mol）角张力（避免 N1=N[N-]1 等伪环化被误算为放能）
  const adjIds = new Map<number, number[]>();
  for (const a of graph.atoms) adjIds.set(a.id, []);
  for (const b of graph.bonds) {
    adjIds.get(b.from)?.push(b.to);
    adjIds.get(b.to)?.push(b.from);
  }
  const triKeys = new Set<string>();
  const quadKeys = new Set<string>();
  for (const b of graph.bonds) {
    const uNbs = adjIds.get(b.from) ?? [];
    const vNbs = adjIds.get(b.to) ?? [];
    const vSet = new Set(vNbs);
    for (const w of uNbs) {
      if (w !== b.to && vSet.has(w)) {
        triKeys.add([b.from, b.to, w].sort((x, y) => x - y).join('-'));
      }
    }
  }
  if (graph.atoms.length <= 48) {
    for (const a of graph.atoms) {
      const nbs1 = adjIds.get(a.id) ?? [];
      for (let i = 0; i < nbs1.length; i++) {
        for (let j = i + 1; j < nbs1.length; j++) {
          const u = nbs1[i];
          const v = nbs1[j];
          const uSet = new Set(adjIds.get(u) ?? []);
          if (uSet.has(v)) continue; // already a triangle
          for (const w of adjIds.get(v) ?? []) {
            if (w !== a.id && w !== u && uSet.has(w)) {
              quadKeys.add([a.id, u, v, w].sort((x, y) => x - y).join('-'));
            }
          }
        }
      }
    }
  }
  bondSum -= triKeys.size * 115 + quadKeys.size * 110;

  const summary = computeSummary(graph);
  const isGas = isGasAtTempLocal(graph, summary.formula, tempK);
  return { bondSumKj: bondSum, isGas };
}

/**
 * L1 确定性热力学估算器（基于平均键解离能 BDE + 气相摩尔数变化熵变 -TΔS）。
 * 在 Web Demo 或桌面端未安装 xTB 时作为透明回退。
 */
export function estimateReactionDeltaGLocal(
  reactantGraphs: Array<{ graph: ChemGraph; coeff?: number }>,
  productGraphs: Array<{ graph: ChemGraph; coeff?: number }>,
  tempK = 298,
  pressureBar = 1.0
): {
  deltaHKjMol: number;
  minusTDeltaSKjMol: number;
  deltaGKjMol: number;
  gasEvolvedMoles: number;
  /** 当反应物与产物原子守恒但平均 BDE 差与气相摩尔数变化均为 0（如同分异构体/立体异构/构象重排）时，L1 键能模型无分辨能力，不得伪造 ΔG = 0 */
  isIsomericUnresolved: boolean;
  /** 经异构分辨力检查后的可靠 ΔG（无法分辨时为 null，UI 应显示未知而非 0.0） */
  reliableDeltaGKjMol: number | null;
} {
  let reactantStability = 0;
  let productStability = 0;
  let gasReactants = 0;
  let gasProducts = 0;

  for (const r of reactantGraphs) {
    const c = r.coeff ?? 1;
    const st = estimateGraphStabilizationKj(r.graph, tempK);
    reactantStability += st.bondSumKj * c;
    if (st.isGas) gasReactants += c;
  }

  for (const p of productGraphs) {
    const c = p.coeff ?? 1;
    const st = estimateGraphStabilizationKj(p.graph, tempK);
    productStability += st.bondSumKj * c;
    if (st.isGas) gasProducts += c;
  }

  const deltaHKjMol = Math.round((reactantStability - productStability) * 10) / 10;
  const gasDeltaMoles = gasProducts - gasReactants;
  const gasEvolvedMoles = Math.max(0, gasDeltaMoles);
  // 气相平动/转动净熵变（带符号，约 0.125 kJ/(mol·K) 每净增 1 mol 气体）
  const deltaSKjPerK = gasDeltaMoles * 0.125;
  const minusTDeltaSKjMol = Math.round(-tempK * deltaSKjPerK * 10) / 10;
  // 气相压力修正 ΔG(P) = ΔG° + RT·Δν_g·ln(P / 1 bar)
  const pSafe = Math.max(
    SANDBOX_PRESSURE_BAR_MIN,
    Math.min(SANDBOX_PRESSURE_BAR_MAX, Number.isFinite(pressureBar) ? pressureBar : 1.0)
  );
  const pressureCorrKj =
    gasDeltaMoles !== 0 && Math.abs(pSafe - 1.0) > 1e-6
      ? 0.0083144626 * tempK * gasDeltaMoles * Math.log(pSafe)
      : 0;
  const deltaGKjMol = Math.round((deltaHKjMol + minusTDeltaSKjMol + pressureCorrKj) * 10) / 10;

  const isZeroBdeDiff =
    reactantGraphs.length > 0 &&
    productGraphs.length > 0 &&
    Math.abs(deltaHKjMol) < 1e-6 &&
    gasDeltaMoles === 0 &&
    Math.abs(deltaGKjMol) < 1e-6;
  const isIsomericUnresolved =
    isZeroBdeDiff &&
    isAtomBalancedLocal(
      reactantGraphs.map((r) => r.graph),
      productGraphs.map((p) => p.graph),
      reactantGraphs.map((r) => r.coeff ?? 1),
      productGraphs.map((p) => p.coeff ?? 1)
    );

  return {
    deltaHKjMol,
    minusTDeltaSKjMol,
    deltaGKjMol,
    gasEvolvedMoles,
    isIsomericUnresolved,
    reliableDeltaGKjMol: isIsomericUnresolved ? null : deltaGKjMol,
  };
}

