/**
 * 纯离线量子化学与电子结构计算内核 (Carbene Quantum Engine)
 * 1. 实对称矩阵 Jacobi 特征值求解器 -> Hückel 分子轨道 (HMO) 与前线轨道 (FMO: HOMO/LUMO, Fukui f-/f+)
 * 2. 考虑共轭离域的杂化轨道与 VSEPR 构型分析器
 * 3. 氢样原子定态薛定谔方程精确解析解 ψ_{n,l,m}(r, θ, φ) 与径向概率分布 4πr²|R_{nl}(r)|²
 */

import { elementByNum } from './localKernel';
import type { AtomNode, ChemGraph } from './types';

// ============================================================
// 1. Exact Jacobi Symmetric Eigenvalue Solver (H c = E c)
// ============================================================

export interface EigenResult {
  eigenvalues: number[];
  /** eigenvectors[k][i] = 第 k 个本征态在第 i 个原子轨道上的 LCAO 系数 c_{ik} */
  eigenvectors: number[][];
}

export function jacobiEigenSolver(matrix: number[][], maxIter = 200, eps = 1e-11): EigenResult {
  const n = matrix.length;
  if (n === 0) return { eigenvalues: [], eigenvectors: [] };

  const a = matrix.map((row) => [...row]);
  const v: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
  );

  for (let iter = 0; iter < maxIter * n * n; iter++) {
    let p = 0;
    let q = 1;
    let maxOff = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const val = Math.abs(a[i][j]);
        if (val > maxOff) {
          maxOff = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < eps) break;

    const app = a[p][p];
    const aqq = a[q][q];
    const apq = a[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    a[p][p] = app - t * apq;
    a[q][q] = aqq + t * apq;
    a[p][q] = 0;
    a[q][p] = 0;

    for (let r = 0; r < n; r++) {
      if (r === p || r === q) continue;
      const arp = a[r][p];
      const arq = a[r][q];
      a[r][p] = c * arp - s * arq;
      a[p][r] = a[r][p];
      a[r][q] = s * arp + c * arq;
      a[q][r] = a[r][q];
    }

    for (let r = 0; r < n; r++) {
      const vrp = v[r][p];
      const vrq = v[r][q];
      v[r][p] = c * vrp - s * vrq;
      v[r][q] = s * vrp + c * vrq;
    }
  }

  // Note: in Hückel units, E_k = α + x_k β with β < 0, so larger x_k means LOWER (more bonding) energy.
  const pairs = Array.from({ length: n }, (_, k) => ({
    x: a[k][k],
    vec: Array.from({ length: n }, (_, i) => v[i][k]),
  }));

  // Sort from lowest energy (largest x_k) to highest energy (smallest x_k)
  pairs.sort((u, w) => w.x - u.x);

  return {
    eigenvalues: pairs.map((p) => p.x),
    eigenvectors: pairs.map((p) => p.vec),
  };
}

// ============================================================
// 2. Hückel Molecular Orbital (HMO) & Frontier Orbital (FMO)
// ============================================================

export interface HuckelOrbital {
  index: number; // 1-based MO index
  /** x_k in E_k = α + x_k β (β < 0; positive x_k = bonding, negative = antibonding) */
  xBeta: number;
  /** Estimated energy in eV (using standard α ≈ -6.50 eV, β ≈ -2.50 eV) */
  energyEv: number;
  occupancy: number; // 0, 1, or 2
  label: 'HOMO' | 'LUMO' | 'SOMO' | 'Occupied' | 'Virtual';
  coefficients: number[]; // parallel to piAtomIds
}

export interface HuckelAtomMetrics {
  atomId: number;
  symbol: string;
  piElectronsContributed: number;
  piChargeDensity: number; // q_i^π
  netPiCharge: number; // n_contrib - q_i^π
  homoCoeff: number;
  lumoCoeff: number;
  fukuiElectrophilicAttack: number; // f_i^- = c_{i,HOMO}^2 (易受亲电试剂进攻)
  fukuiNucleophilicAttack: number; // f_i^+ = c_{i,LUMO}^2 (易受亲核试剂进攻)
}

export interface HuckelBondOrder {
  bondId: number;
  from: number;
  to: number;
  piBondOrder: number;
  totalBondOrder: number;
}

export interface HuckelResult {
  hasPiSystem: boolean;
  piAtomIds: number[];
  totalPiElectrons: number;
  orbitals: HuckelOrbital[];
  homoIndex: number | null; // 0-based into orbitals
  lumoIndex: number | null;
  homoLumoGapBeta: number | null;
  homoLumoGapEv: number | null;
  totalPiEnergyBeta: number;
  delocalizationEnergyBeta: number;
  aromaticity: 'aromatic' | 'antiaromatic' | 'nonaromatic';
  aromaticityNote: string;
  atomMetrics: HuckelAtomMetrics[];
  bondOrders: HuckelBondOrder[];
}

// Streitwieser standard Hückel heteroatom parameters (h_X, k_CX)
function getHuckelAtomParam(atom: AtomNode, hasMultipleBond: boolean): { h: number; contrib: number } {
  switch (atom.atomic_num) {
    case 6: {
      // Carbon in π system: neutral contributes 1e, C+ contributes 0e, C- contributes 2e
      const contrib = Math.max(0, Math.min(2, 1 - atom.formal_charge));
      return { h: 0.0, contrib };
    }
    case 7: {
      if (hasMultipleBond && atom.formal_charge === 0) {
        // Pyridine-like =N-
        return { h: 0.5, contrib: 1 };
      }
      if (atom.formal_charge > 0) {
        // Pyridinium / nitro =N+
        return { h: 2.0, contrib: 1 };
      }
      // Pyrrole / aniline / amide -NH- lone pair conjugated into π
      return { h: 1.5, contrib: 2 };
    }
    case 8: {
      if (hasMultipleBond && atom.formal_charge === 0) {
        // Carbonyl =O
        return { h: 1.0, contrib: 1 };
      }
      if (atom.formal_charge < 0) {
        // Enolate / carboxylate O-
        return { h: 0.8, contrib: 2 };
      }
      // Furan / phenol / ester -O-
      return { h: 2.0, contrib: 2 };
    }
    case 16: {
      if (hasMultipleBond) return { h: 0.5, contrib: 1 };
      return { h: 1.0, contrib: 2 };
    }
    case 9:
      return { h: 3.0, contrib: 2 };
    case 17:
      return { h: 2.0, contrib: 2 };
    case 35:
      return { h: 1.5, contrib: 2 };
    case 5:
      // Boron empty p-orbital
      return { h: -1.0, contrib: 0 };
    default:
      return { h: 0.0, contrib: 1 };
  }
}

function getHuckelBondK(a: AtomNode, b: AtomNode): number {
  const pair = [a.atomic_num, b.atomic_num].sort((x, y) => x - y);
  if (pair[0] === 6 && pair[1] === 6) return 1.0;
  if (pair[0] === 6 && pair[1] === 7) return 0.9;
  if (pair[0] === 6 && pair[1] === 8) return 0.9;
  if (pair[0] === 6 && pair[1] === 9) return 0.7;
  if (pair[0] === 6 && pair[1] === 16) return 0.6;
  if (pair[0] === 6 && pair[1] === 17) return 0.4;
  if (pair[0] === 7 && pair[1] === 8) return 0.7;
  return 0.8;
}

function hasSingleConjugatedCycle(piIds: number[], graph: ChemGraph): boolean {
  if (piIds.length < 3) return false;
  const set = new Set(piIds);
  const deg = new Map<number, number>();
  for (const id of piIds) deg.set(id, 0);
  for (const b of graph.bonds) {
    if (set.has(b.from) && set.has(b.to)) {
      deg.set(b.from, (deg.get(b.from) ?? 0) + 1);
      deg.set(b.to, (deg.get(b.to) ?? 0) + 1);
    }
  }
  // Check if at least one ring of size >= 3 exists inside the π subgraph
  const ringAtoms = piIds.filter((id) => (deg.get(id) ?? 0) >= 2);
  return ringAtoms.length >= 3;
}

export function solveHuckelMO(graph: ChemGraph): HuckelResult {
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const multipleBondAtoms = new Set<number>();
  for (const b of graph.bonds) {
    if (b.order >= 2) {
      multipleBondAtoms.add(b.from);
      multipleBondAtoms.add(b.to);
    }
  }

  // Also include sp2 carbocations/carbanions/radicals and heteroatoms with lone pairs directly attached to a π atom
  const piSet = new Set<number>(multipleBondAtoms);
  for (const a of graph.atoms) {
    if (a.atomic_num === 6 && (a.formal_charge !== 0 || a.radical_electrons > 0)) {
      piSet.add(a.id);
    }
  }
  for (const b of graph.bonds) {
    const a = atomMap.get(b.from);
    const c = atomMap.get(b.to);
    if (!a || !c) continue;
    if (piSet.has(a.id) && !piSet.has(c.id) && [5, 7, 8, 9, 16, 17].includes(c.atomic_num)) {
      piSet.add(c.id);
    } else if (piSet.has(c.id) && !piSet.has(a.id) && [5, 7, 8, 9, 16, 17].includes(a.atomic_num)) {
      piSet.add(a.id);
    }
  }

  const piAtomIds = Array.from(piSet).sort((x, y) => x - y);
  const n = piAtomIds.length;
  if (n < 2) {
    return {
      hasPiSystem: false,
      piAtomIds,
      totalPiElectrons: 0,
      orbitals: [],
      homoIndex: null,
      lumoIndex: null,
      homoLumoGapBeta: null,
      homoLumoGapEv: null,
      totalPiEnergyBeta: 0,
      delocalizationEnergyBeta: 0,
      aromaticity: 'nonaromatic',
      aromaticityNote: '当前分子不含共轭 π 体系（均为 σ 饱和键）',
      atomMetrics: [],
      bondOrders: [],
    };
  }

  const idToIdx = new Map(piAtomIds.map((id, i) => [id, i]));
  const H: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const contribs: number[] = [];

  for (let i = 0; i < n; i++) {
    const atom = atomMap.get(piAtomIds[i])!;
    const { h, contrib } = getHuckelAtomParam(atom, multipleBondAtoms.has(atom.id));
    H[i][i] = h;
    contribs.push(contrib);
  }

  for (const b of graph.bonds) {
    const u = idToIdx.get(b.from);
    const v = idToIdx.get(b.to);
    if (u === undefined || v === undefined) continue;
    const k = getHuckelBondK(atomMap.get(b.from)!, atomMap.get(b.to)!);
    H[u][v] = k;
    H[v][u] = k;
  }

  const { eigenvalues, eigenvectors } = jacobiEigenSolver(H);
  const totalPiElectrons = contribs.reduce((s, c) => s + c, 0);

  // Fill electrons using Aufbau + Hund's rule for degenerate levels (within 1e-4)
  const occupancies = Array(n).fill(0);
  let remaining = totalPiElectrons;
  let idx = 0;
  while (idx < n && remaining > 0) {
    // Find degenerate group
    let end = idx + 1;
    while (end < n && Math.abs(eigenvalues[end] - eigenvalues[idx]) < 1e-4) {
      end++;
    }
    const deg = end - idx;
    if (remaining >= deg * 2) {
      for (let k = idx; k < end; k++) occupancies[k] = 2;
      remaining -= deg * 2;
    } else if (remaining <= deg) {
      for (let k = idx; k < idx + remaining; k++) occupancies[k] = 1;
      remaining = 0;
    } else {
      for (let k = idx; k < end; k++) occupancies[k] = 1;
      remaining -= deg;
      for (let k = idx; k < idx + remaining; k++) occupancies[k] = 2;
      remaining = 0;
    }
    idx = end;
  }

  let homoIndex: number | null = null;
  let lumoIndex: number | null = null;
  for (let k = 0; k < n; k++) {
    if (occupancies[k] > 0) homoIndex = k;
    if (occupancies[k] === 0 && lumoIndex === null) lumoIndex = k;
  }

  const ALPHA_EV = -6.5;
  const BETA_EV = -2.5; // β < 0

  const orbitals: HuckelOrbital[] = eigenvalues.map((xBeta, k) => {
    let label: HuckelOrbital['label'] = occupancies[k] > 0 ? 'Occupied' : 'Virtual';
    if (k === homoIndex) {
      label = occupancies[k] === 1 ? 'SOMO' : 'HOMO';
    } else if (k === lumoIndex) {
      label = 'LUMO';
    }
    return {
      index: k + 1,
      xBeta,
      energyEv: ALPHA_EV + xBeta * BETA_EV,
      occupancy: occupancies[k],
      label,
      coefficients: eigenvectors[k],
    };
  });

  const homoLumoGapBeta =
    homoIndex !== null && lumoIndex !== null
      ? Math.max(0, eigenvalues[homoIndex] - eigenvalues[lumoIndex])
      : null;
  const homoLumoGapEv = homoLumoGapBeta !== null ? homoLumoGapBeta * Math.abs(BETA_EV) : null;

  const totalPiEnergyBeta = orbitals.reduce((s, o) => s + o.occupancy * o.xBeta, 0);
  // 精确局域化参考能量（避免杂原子孤对电子 h_X 与异核双键 C=O/C=N 失真，且每个原子至多计入一条局域双键）：
  // 1) 独立局域双键 A=B 的精确 2×2 键能 = (h_A + h_B) + sqrt((h_A - h_B)^2 + 4 k_AB^2)
  // 2) 未进入局域双键的孤对/自由基/离子中心 i 的局域轨道能 = contrib_i * h_i
  const matchedInLocBond = new Set<number>();
  let localizedRefBeta = 0;
  for (const b of graph.bonds) {
    if (b.order < 2) continue;
    const u = idToIdx.get(b.from);
    const v = idToIdx.get(b.to);
    if (u === undefined || v === undefined) continue;
    if (matchedInLocBond.has(u) || matchedInLocBond.has(v)) continue;
    matchedInLocBond.add(u);
    matchedInLocBond.add(v);
    const hu = H[u][u];
    const hv = H[v][v];
    const kuv = H[u][v];
    localizedRefBeta += hu + hv + Math.sqrt((hu - hv) * (hu - hv) + 4 * kuv * kuv);
  }
  for (let i = 0; i < n; i++) {
    if (!matchedInLocBond.has(i)) {
      localizedRefBeta += contribs[i] * H[i][i];
    }
  }
  const delocalizationEnergyBeta = Math.max(0, totalPiEnergyBeta - localizedRefBeta);

  const atomMetrics: HuckelAtomMetrics[] = piAtomIds.map((id, i) => {
    const atom = atomMap.get(id)!;
    let qPi = 0;
    for (let k = 0; k < n; k++) {
      qPi += occupancies[k] * eigenvectors[k][i] * eigenvectors[k][i];
    }
    const homoC = homoIndex !== null ? eigenvectors[homoIndex][i] : 0;
    const lumoC = lumoIndex !== null ? eigenvectors[lumoIndex][i] : 0;
    return {
      atomId: id,
      symbol: elementByNum(atom.atomic_num).symbol,
      piElectronsContributed: contribs[i],
      piChargeDensity: qPi,
      netPiCharge: contribs[i] - qPi,
      homoCoeff: homoC,
      lumoCoeff: lumoC,
      fukuiElectrophilicAttack: homoC * homoC,
      fukuiNucleophilicAttack: lumoC * lumoC,
    };
  });

  const bondOrders: HuckelBondOrder[] = [];
  for (const b of graph.bonds) {
    const u = idToIdx.get(b.from);
    const v = idToIdx.get(b.to);
    if (u === undefined || v === undefined) continue;
    let pij = 0;
    for (let k = 0; k < n; k++) {
      pij += occupancies[k] * eigenvectors[k][u] * eigenvectors[k][v];
    }
    bondOrders.push({
      bondId: b.id,
      from: b.from,
      to: b.to,
      piBondOrder: pij,
      totalBondOrder: 1 + Math.max(0, pij),
    });
  }

  // Hückel 4n+2 Aromaticity check
  let aromaticity: HuckelResult['aromaticity'] = 'nonaromatic';
  let aromaticityNote = '非环状或非闭壳共轭体系（非芳香性）';
  const isCyclic = hasSingleConjugatedCycle(piAtomIds, graph);
  const closedShell = homoIndex !== null && occupancies[homoIndex] === 2 && (homoLumoGapBeta ?? 0) > 0.05;
  const hmoPiSet = new Set(piAtomIds);
  const piDegree = new Map<number, number>();
  for (const id of piAtomIds) piDegree.set(id, 0);
  for (const b of graph.bonds) {
    if (hmoPiSet.has(b.from) && hmoPiSet.has(b.to)) {
      piDegree.set(b.from, (piDegree.get(b.from) ?? 0) + 1);
      piDegree.set(b.to, (piDegree.get(b.to) ?? 0) + 1);
    }
  }
  const hasExocyclicCrossConj = piAtomIds.some((id) => (piDegree.get(id) ?? 0) === 1);

  if (isCyclic && totalPiElectrons >= 2) {
    if ((totalPiElectrons - 2) % 4 === 0 && closedShell && !hasExocyclicCrossConj) {
      aromaticity = 'aromatic';
      aromaticityNote = `满足 Hückel 4n+2 规则（${totalPiElectrons} 个 π 电子，闭壳层，离域稳定化能 ${delocalizationEnergyBeta.toFixed(2)} |β|）→ 芳香性`;
    } else if (totalPiElectrons % 4 === 0 && !hasExocyclicCrossConj) {
      aromaticity = 'antiaromatic';
      aromaticityNote = `含 4n 个 π 电子（${totalPiElectrons} 个 π 电子）且形成纯环内共轭，若保持平面则呈反芳香性（常通过 Jahn–Teller 畸变或非平面化避开）`;
    } else if (hasExocyclicCrossConj) {
      aromaticity = 'nonaromatic';
      aromaticityNote = `含环外双键/交叉共轭取代基（如醌式 C=O、氰基等），破坏环内闭合回路 → 非芳香性`;
    }
  }

  return {
    hasPiSystem: true,
    piAtomIds,
    totalPiElectrons,
    orbitals,
    homoIndex,
    lumoIndex,
    homoLumoGapBeta,
    homoLumoGapEv,
    totalPiEnergyBeta,
    delocalizationEnergyBeta,
    aromaticity,
    aromaticityNote,
    atomMetrics,
    bondOrders,
  };
}

// ============================================================
// 3. Hybridization & VSEPR Molecular Geometry Analyzer
// ============================================================

export interface HybridizationReport {
  atomId: number;
  symbol: string;
  sigmaBonds: number;
  piBonds: number;
  lonePairs: number;
  stericNumber: number;
  conjugatedLonePair: boolean;
  bondSummary: string;
  lonePairsDisplay: string;
  hybridization:
    | 's'
    | 'sp'
    | 'sp²'
    | 'sp³'
    | 'sp³（σ 骨架）'
    | 'sp³d'
    | 'sp³d²'
    | 'd-metal'
    | '不适用'
    | '不适用（端基）'
    | '不适用（共振离域态）';
  idealAngle: string;
  electronGeometry: string;
  molecularGeometry: string;
  resonanceNote?: string;
}

function formatChargeSuperscript(charge: number): string {
  if (charge === 0) return '';
  const digits = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const abs = Math.abs(charge);
  const mag = abs === 1 ? '' : String(abs).replace(/\d/g, (d) => digits[Number(d)]);
  return `${mag}${charge > 0 ? '⁺' : '⁻'}`;
}

function formatCleanNumber(val: number): string {
  if (Number.isInteger(val)) return String(val);
  return Number(val.toFixed(2)).toString();
}

export function analyzeHybridizationVsepr(graph: ChemGraph): HybridizationReport[] {
  const atomById = new Map(graph.atoms.map((a) => [a.id, a]));
  const incByAtom = new Map<number, typeof graph.bonds>();
  const piAtomIds = new Set<number>();

  for (const a of graph.atoms) incByAtom.set(a.id, []);
  for (const b of graph.bonds) {
    incByAtom.get(b.from)?.push(b);
    incByAtom.get(b.to)?.push(b);
    if (b.order >= 2) {
      piAtomIds.add(b.from);
      piAtomIds.add(b.to);
    }
  }

  // Detect resonance-equivalent terminal atom groups around central atoms
  // e.g. SO4^2- (4 equiv O, avg BO 1.5), CO3^2- / NO3^- (3 equiv O, avg BO 1.33),
  // PO4^3- (4 equiv O, avg BO 1.25), ClO4^- (4 equiv O, avg BO 1.75), RCOO^- / RNO2 (2 equiv O, avg BO 1.5)
  interface TerminalResonanceInfo {
    centralId: number;
    groupSize: number;
    avgBondOrder: number;
    avgLonePairs: number;
    minLonePairs: number;
    maxLonePairs: number;
    totalPi: number;
  }
  interface CentralResonanceInfo {
    terminalSymbol: string;
    groupSize: number;
    allExplicitBondsResonant: boolean;
    totalPi: number;
    avgBondOrder: number;
  }

  const terminalResonanceMap = new Map<number, TerminalResonanceInfo>();
  const centralResonanceMap = new Map<number, CentralResonanceInfo>();

  for (const c of graph.atoms) {
    const cInc = incByAtom.get(c.id) || [];
    const cSigma = cInc.length + c.implicit_h;
    if (cSigma < 2) continue;

    const groupsByZ = new Map<number, Array<{ atom: (typeof graph.atoms)[number]; order: number }>>();
    for (const b of cInc) {
      const otherId = b.from === c.id ? b.to : b.from;
      const other = atomById.get(otherId);
      if (!other || other.atomic_num === 1) continue;
      const otherInc = incByAtom.get(otherId) || [];
      const otherSigma = otherInc.length + other.implicit_h;
      if (otherSigma !== 1) continue; // only terminal atoms
      const list = groupsByZ.get(other.atomic_num) || [];
      list.push({ atom: other, order: b.order });
      groupsByZ.set(other.atomic_num, list);
    }

    for (const [z, entries] of groupsByZ.entries()) {
      if (entries.length < 2) continue;
      const hasMultiple = entries.some((e) => e.order >= 2);
      const hasSingleWithLp = entries.some((e) => e.order === 1 && e.atom.lone_pairs >= 1);
      if (!hasMultiple || !hasSingleWithLp) continue;

      const totalOrder = entries.reduce((s, e) => s + e.order, 0);
      const totalPi = entries.reduce((s, e) => s + Math.max(0, e.order - 1), 0);
      const avgBondOrder = totalOrder / entries.length;
      const lps = entries.map((e) => e.atom.lone_pairs);
      const avgLonePairs = lps.reduce((s, v) => s + v, 0) / entries.length;
      const minLonePairs = Math.min(...lps);
      const maxLonePairs = Math.max(...lps);

      for (const e of entries) {
        terminalResonanceMap.set(e.atom.id, {
          centralId: c.id,
          groupSize: entries.length,
          avgBondOrder,
          avgLonePairs,
          minLonePairs,
          maxLonePairs,
          totalPi,
        });
      }
      centralResonanceMap.set(c.id, {
        terminalSymbol: elementByNum(z).symbol,
        groupSize: entries.length,
        allExplicitBondsResonant: entries.length === cInc.length && c.implicit_h === 0,
        totalPi,
        avgBondOrder,
      });
    }
  }

  return graph.atoms.map((a) => {
    const sym = elementByNum(a.atomic_num).symbol;
    const inc = incByAtom.get(a.id) || [];
    const explicitSigma = inc.length;
    const sigmaBonds = explicitSigma + a.implicit_h;
    const piBonds = inc.reduce((s, b) => s + Math.max(0, b.order - 1), 0);
    const lp = a.lone_pairs;

    // 1. Monatomic ions / unbonded atoms (e.g., K+, Na+, Cl-, Fe2+, noble gases)
    // Hybridization, bond angle, and VSEPR molecular geometry do not apply.
    if (sigmaBonds === 0) {
      const chargeStr = formatChargeSuperscript(a.formal_charge);
      const geom =
        a.formal_charge > 0
          ? `游离单原子阳离子（${sym}${chargeStr}）`
          : a.formal_charge < 0
            ? `游离单原子阴离子（${sym}${chargeStr}）`
            : `游离单原子（${sym}）`;
      return {
        atomId: a.id,
        symbol: sym,
        sigmaBonds: 0,
        piBonds: 0,
        lonePairs: lp,
        stericNumber: 0,
        conjugatedLonePair: false,
        bondSummary: '0 σ / 0 π',
        lonePairsDisplay: lp === 0 && a.formal_charge > 0 ? '0（价层）' : String(lp),
        hybridization: '不适用',
        idealAngle: '不适用',
        electronGeometry: '不适用',
        molecularGeometry: geom,
      };
    }

    // 2. Terminal hydrogen
    if (a.atomic_num === 1) {
      return {
        atomId: a.id,
        symbol: sym,
        sigmaBonds,
        piBonds,
        lonePairs: lp,
        stericNumber: sigmaBonds,
        conjugatedLonePair: false,
        bondSummary: `${sigmaBonds} σ / ${piBonds} π`,
        lonePairsDisplay: String(lp),
        hybridization: 's',
        idealAngle: '不适用',
        electronGeometry: '1s 轨道',
        molecularGeometry: '端基氢',
      };
    }

    // 3. Resonance-equivalent terminal heavy atoms (e.g., 4 equivalent O in SO4^2-, 3 in CO3^2-/NO3^-, 2 in RCOO^-)
    const termRes = terminalResonanceMap.get(a.id);
    if (termRes) {
      return {
        atomId: a.id,
        symbol: sym,
        sigmaBonds,
        piBonds,
        lonePairs: lp,
        stericNumber: sigmaBonds + lp,
        conjugatedLonePair: false,
        bondSummary: `端基${sym}（平均键级 ${formatCleanNumber(termRes.avgBondOrder)}）`,
        lonePairsDisplay: `平均 ${formatCleanNumber(termRes.avgLonePairs)}（定域式 ${termRes.minLonePairs} 或 ${termRes.maxLonePairs}）`,
        hybridization: '不适用（共振离域态）',
        idealAngle: '不适用',
        electronGeometry: '不适用（共振等价）',
        molecularGeometry: '端基原子（无 V 型构型）',
        resonanceNote: `共 ${termRes.groupSize} 个共振等价端基 ${sym}`,
      };
    }

    // 4. Non-resonant terminal heavy atoms (coordination number = 1, e.g., =O, -Cl, ≡N)
    // A single-bonded/terminal atom has no A-X-B bond angle and cannot be V-shaped.
    if (sigmaBonds === 1) {
      return {
        atomId: a.id,
        symbol: sym,
        sigmaBonds,
        piBonds,
        lonePairs: lp,
        stericNumber: sigmaBonds + lp,
        conjugatedLonePair: false,
        bondSummary: `${sigmaBonds} σ / ${piBonds} π`,
        lonePairsDisplay: String(lp),
        hybridization: '不适用（端基）',
        idealAngle: '不适用',
        electronGeometry: '不适用',
        molecularGeometry: '端基原子（无键角）',
      };
    }

    // 5. Transition metals with coordination number >= 2
    if (
      (a.atomic_num >= 21 && a.atomic_num <= 30) ||
      (a.atomic_num >= 39 && a.atomic_num <= 48) ||
      (a.atomic_num >= 72 && a.atomic_num <= 80)
    ) {
      const geom =
        sigmaBonds === 2
          ? '直线型 (180°)'
          : sigmaBonds === 4
            ? '平面四方 / 四面体'
            : sigmaBonds === 6
              ? '八面体 (90°)'
              : `${sigmaBonds} 配位`;
      return {
        atomId: a.id,
        symbol: sym,
        sigmaBonds,
        piBonds,
        lonePairs: lp,
        stericNumber: sigmaBonds,
        conjugatedLonePair: false,
        bondSummary: `${sigmaBonds} σ / ${piBonds} π`,
        lonePairsDisplay: String(lp),
        hybridization: 'd-metal',
        idealAngle: sigmaBonds === 2 ? '180°' : sigmaBonds === 6 ? '90°' : '90° / 109.5°',
        electronGeometry: '配体场 / d-轨道杂化',
        molecularGeometry: geom,
      };
    }

    // 6. Multi-coordinate main-group central atoms (sigmaBonds >= 2)
    // Check if a heteroatom lone pair is conjugated into an adjacent π bond (e.g. amide N, phenol O, pyrrole N)
    const adjacentToPi = inc.some((b) => {
      const other = b.from === a.id ? b.to : b.from;
      return piAtomIds.has(other);
    });
    const conjugatedLonePair =
      piBonds === 0 &&
      lp >= 1 &&
      [7, 8, 16].includes(a.atomic_num) &&
      adjacentToPi &&
      sigmaBonds >= 2;

    const effectiveLp = conjugatedLonePair ? lp - 1 : lp;
    const sn = sigmaBonds + effectiveLp;

    let hybridization: HybridizationReport['hybridization'] = 'sp³';
    let idealAngle = '109.5°';
    let electronGeometry = '正四面体';
    let molecularGeometry = '正四面体';

    if (sn <= 2) {
      hybridization = 'sp';
      idealAngle = '180°';
      electronGeometry = '直线型';
      molecularGeometry = '直线型';
    } else if (sn === 3) {
      hybridization = 'sp²';
      idealAngle = effectiveLp === 0 ? '120°' : '<120°';
      electronGeometry = '平面三角形';
      molecularGeometry = effectiveLp === 0 ? '平面三角形' : 'V 型 (弯折, <120°)';
    } else if (sn === 4) {
      hybridization = 'sp³';
      idealAngle = effectiveLp === 0 ? '109.5°' : effectiveLp === 1 ? '~107°' : '~104.5°';
      electronGeometry = '正四面体';
      molecularGeometry =
        effectiveLp === 0
          ? '正四面体'
          : effectiveLp === 1
            ? '三角锥形'
            : 'V 型 (折线形)';
    } else if (sn === 5) {
      hybridization = 'sp³d';
      idealAngle = '90° / 120°';
      electronGeometry = '三角双锥';
      molecularGeometry =
        effectiveLp === 0 ? '三角双锥' : effectiveLp === 1 ? '跷跷板型' : effectiveLp === 2 ? 'T 型' : '直线型';
    } else {
      hybridization = 'sp³d²';
      idealAngle = '90°';
      electronGeometry = '正八面体';
      molecularGeometry =
        effectiveLp === 0 ? '正八面体' : effectiveLp === 1 ? '四方锥形' : '平面正方形';
    }

    const centRes = centralResonanceMap.get(a.id);
    let bondSummary = `${sigmaBonds} σ / ${piBonds} π`;
    let resonanceNote: string | undefined;
    if (centRes) {
      if (centRes.allExplicitBondsResonant) {
        bondSummary = `${sigmaBonds} σ（共振均摊 ${centRes.totalPi} π，平均键级 ${formatCleanNumber(centRes.avgBondOrder)}）`;
      } else {
        bondSummary = `${sigmaBonds} σ / ${piBonds} π（${sym}–${centRes.terminalSymbol} 平均键级 ${formatCleanNumber(centRes.avgBondOrder)}）`;
      }
      if (a.atomic_num >= 14 && sn === 4 && piBonds > 0) {
        hybridization = 'sp³（σ 骨架）';
      }
      resonanceNote = `${centRes.groupSize} 个 ${centRes.terminalSymbol} 共振等价`;
    }

    return {
      atomId: a.id,
      symbol: sym,
      sigmaBonds,
      piBonds,
      lonePairs: lp,
      stericNumber: sn,
      conjugatedLonePair,
      bondSummary,
      lonePairsDisplay: String(lp),
      hybridization,
      idealAngle,
      electronGeometry,
      molecularGeometry,
      resonanceNote,
    };
  });
}

// ============================================================
// 4. Exact Hydrogenic Schrödinger Equation Solver ψ_{n,l,m}
// ============================================================

export interface HydrogenOrbitalSpec {
  id: string;
  label: string;
  n: number;
  l: number;
  m: number; // real orbital index (e.g., 2px: m=1, 2py: m=-1, 2pz: m=0)
  radialNodes: number;
  angularNodes: number;
}

export const HYDROGEN_ORBITALS: HydrogenOrbitalSpec[] = [
  { id: '1s', label: '1s', n: 1, l: 0, m: 0, radialNodes: 0, angularNodes: 0 },
  { id: '2s', label: '2s', n: 2, l: 0, m: 0, radialNodes: 1, angularNodes: 0 },
  { id: '2pz', label: '2p_z', n: 2, l: 1, m: 0, radialNodes: 0, angularNodes: 1 },
  { id: '2px', label: '2p_x', n: 2, l: 1, m: 1, radialNodes: 0, angularNodes: 1 },
  { id: '3s', label: '3s', n: 3, l: 0, m: 0, radialNodes: 2, angularNodes: 0 },
  { id: '3pz', label: '3p_z', n: 3, l: 1, m: 0, radialNodes: 1, angularNodes: 1 },
  { id: '3dz2', label: '3d_{z²}', n: 3, l: 2, m: 0, radialNodes: 0, angularNodes: 2 },
  { id: '3dxz', label: '3d_{xz}', n: 3, l: 2, m: 1, radialNodes: 0, angularNodes: 2 },
  { id: '3dx2y2', label: '3d_{x²-y²}', n: 3, l: 2, m: 2, radialNodes: 0, angularNodes: 2 },
];

function factorial(k: number): number {
  let res = 1;
  for (let i = 2; i <= k; i++) res *= i;
  return res;
}

/** Associated Laguerre polynomial L_p^alpha(x) via exact recurrence */
function assocLaguerre(p: number, alpha: number, x: number): number {
  if (p <= 0) return 1;
  if (p === 1) return 1 + alpha - x;
  let lPrev = 1;
  let lCurr = 1 + alpha - x;
  for (let k = 2; k <= p; k++) {
    const lNext = ((2 * k - 1 + alpha - x) * lCurr - (k - 1 + alpha) * lPrev) / k;
    lPrev = lCurr;
    lCurr = lNext;
  }
  return lCurr;
}

/** Exact radial wavefunction R_{n,l}(r) in atomic units (a0 = 1) */
export function evalRadialR(n: number, l: number, r: number, Z = 1): number {
  const rho = (2 * Z * r) / n;
  const norm = Math.sqrt(
    Math.pow((2 * Z) / n, 3) * (factorial(n - l - 1) / (2 * n * factorial(n + l)))
  );
  const lag = assocLaguerre(n - l - 1, 2 * l + 1, rho);
  return norm * Math.exp(-rho / 2) * Math.pow(rho, l) * lag;
}

/** Exact real spherical harmonics Y_{l,m}(x, y, z) on unit sphere (r > 0) */
export function evalRealSphericalY(l: number, m: number, x: number, y: number, z: number, r: number): number {
  if (r < 1e-9) return l === 0 ? 1 / Math.sqrt(4 * Math.PI) : 0;
  const ux = x / r;
  const uy = y / r;
  const uz = z / r;

  if (l === 0) return 0.5 / Math.sqrt(Math.PI);
  if (l === 1) {
    const c = Math.sqrt(3 / (4 * Math.PI));
    if (m === 0) return c * uz;
    if (m === 1) return c * ux;
    return c * uy;
  }
  if (l === 2) {
    if (m === 0) return 0.25 * Math.sqrt(5 / Math.PI) * (3 * uz * uz - 1);
    if (m === 1) return 0.5 * Math.sqrt(15 / Math.PI) * ux * uz;
    if (m === -1) return 0.5 * Math.sqrt(15 / Math.PI) * uy * uz;
    if (m === 2) return 0.25 * Math.sqrt(15 / Math.PI) * (ux * ux - uy * uy);
    return 0.5 * Math.sqrt(15 / Math.PI) * ux * uy;
  }
  return 0;
}

/** Exact hydrogenic wavefunction ψ_{n,l,m}(x, y, z) in atomic units */
export function evalHydrogenPsi(n: number, l: number, m: number, x: number, y: number, z: number, Z = 1): number {
  const r = Math.hypot(x, y, z);
  return evalRadialR(n, l, r, Z) * evalRealSphericalY(l, m, x, y, z, r);
}

/** Exact Bohr energy level E_n = -13.6057 * Z^2 / n^2 eV */
export function evalHydrogenEnergyEv(n: number, Z = 1): number {
  return (-13.605693 * Z * Z) / (n * n);
}

/** Sample radial probability distribution P(r) = r² |R_{nl}(r)|² (normalized so ∫ P(r) dr = 1) */
export function computeRadialDistribution(
  n: number,
  l: number,
  Z = 1,
  rMax = 24,
  steps = 160
): Array<{ r: number; prob: number; R: number }> {
  const pts: Array<{ r: number; prob: number; R: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const r = (rMax * i) / steps;
    const R = evalRadialR(n, l, r, Z);
    pts.push({ r, prob: r * r * R * R, R });
  }
  return pts;
}
