/**
 * 纯离线量子化学与电子结构计算内核 (Carbene Quantum Engine)
 * Jacobi 特征值求解、Hückel MO 与氢样原子波函数 ψ_{n,l,m} 已下沉至纯 Rust `chem-core::huckel`（WASM 单一事实来源）。
 */

import {
  evalHydrogenPsiWasmSync,
  evalRadialRWasmSync,
  jacobiEigenWasmSync,
  solveHuckelMoWasmSync,
} from './chemCoreWasm';
import { elementByNum } from './localKernel';
import type { ChemGraph } from './types';

export interface EigenResult {
  eigenvalues: number[];
  eigenvectors: number[][];
}

export function jacobiEigenSolver(matrix: number[][], maxIter = 200, eps = 1e-11): EigenResult {
  const wasm = jacobiEigenWasmSync(matrix);
  if (wasm) return wasm;
  const n = matrix.length;
  if (n === 0) return { eigenvalues: [], eigenvectors: [] };
  const a = matrix.map((row) => [...row]);
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let iter = 0; iter < maxIter * n * n; iter++) {
    let p = 0, q = 1, maxOff = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const val = Math.abs(a[i][j]); if (val > maxOff) { maxOff = val; p = i; q = j; } }
    if (maxOff < eps) break;
    const tau = (a[q][q] - a[p][p]) / (2 * a[p][q]);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t), s = t * c;
    const apq = a[p][q];
    a[p][p] -= t * apq; a[q][q] += t * apq; a[p][q] = 0; a[q][p] = 0;
    for (let r = 0; r < n; r++) {
      if (r === p || r === q) continue;
      const arp = a[r][p], arq = a[r][q];
      a[r][p] = c * arp - s * arq; a[p][r] = a[r][p];
      a[r][q] = s * arp + c * arq; a[q][r] = a[r][q];
    }
    for (let r = 0; r < n; r++) {
      const vrp = v[r][p], vrq = v[r][q];
      v[r][p] = c * vrp - s * vrq; v[r][q] = s * vrp + c * vrq;
    }
  }
  const pairs = Array.from({ length: n }, (_, k) => ({ x: a[k][k], vec: Array.from({ length: n }, (_, i) => v[i][k]) })).sort((u, w) => w.x - u.x);
  return { eigenvalues: pairs.map((p) => p.x), eigenvectors: pairs.map((p) => p.vec) };
}

export interface HuckelOrbital {
  index: number;
  xBeta: number;
  energyEv: number;
  occupancy: number;
  label: 'HOMO' | 'LUMO' | 'SOMO' | 'Occupied' | 'Virtual';
  coefficients: number[];
}

export interface HuckelAtomMetrics {
  atomId: number;
  symbol: string;
  piElectronsContributed: number;
  piChargeDensity: number;
  netPiCharge: number;
  homoCoeff: number;
  lumoCoeff: number;
  fukuiElectrophilicAttack: number;
  fukuiNucleophilicAttack: number;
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
  homoIndex: number | null;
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

export function solveHuckelMO(graph: ChemGraph): HuckelResult {
  const wasm = solveHuckelMoWasmSync(graph) as HuckelResult | null;
  if (wasm) return wasm;
  // Minimal fallback only used when invoked before WASM init
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const mult = new Set<number>();
  for (const b of graph.bonds) if (b.order >= 2) { mult.add(b.from); mult.add(b.to); }
  const piAtomIds = Array.from(mult).sort((x, y) => x - y);
  const n = piAtomIds.length;
  if (n < 2) {
    return {
      hasPiSystem: false, piAtomIds, totalPiElectrons: 0, orbitals: [],
      homoIndex: null, lumoIndex: null, homoLumoGapBeta: null, homoLumoGapEv: null,
      totalPiEnergyBeta: 0, delocalizationEnergyBeta: 0, aromaticity: 'nonaromatic',
      aromaticityNote: '当前分子不含共轭 π 体系（均为 σ 饱和键）', atomMetrics: [], bondOrders: [],
    };
  }
  const idToIdx = new Map(piAtomIds.map((id, i) => [id, i]));
  const H: number[][] = Array.from({ length: n }, (_, i) => {
    const a = atomMap.get(piAtomIds[i])!;
    const row = Array(n).fill(0);
    row[i] = a.atomic_num === 8 ? 1.0 : a.atomic_num === 7 ? 0.5 : 0.0;
    return row;
  });
  for (const b of graph.bonds) {
    const u = idToIdx.get(b.from), v = idToIdx.get(b.to);
    if (u === undefined || v === undefined) continue;
    const k = atomMap.get(b.from)!.atomic_num === 6 && atomMap.get(b.to)!.atomic_num === 6 ? 1.0 : 0.9;
    H[u][v] = k; H[v][u] = k;
  }
  const { eigenvalues, eigenvectors } = jacobiEigenSolver(H);
  const occ = eigenvalues.map((_, k) => (k < Math.floor(n / 2) ? 2 : 0));
  const homoIndex = n >= 2 ? Math.max(0, Math.floor(n / 2) - 1) : null;
  const lumoIndex = n >= 2 ? Math.floor(n / 2) : null;
  const orbitals: HuckelOrbital[] = eigenvalues.map((xBeta, k) => ({
    index: k + 1, xBeta, energyEv: -6.5 - 2.5 * xBeta, occupancy: occ[k],
    label: k === homoIndex ? 'HOMO' : k === lumoIndex ? 'LUMO' : occ[k] > 0 ? 'Occupied' : 'Virtual',
    coefficients: eigenvectors[k],
  }));
  const totE = orbitals.reduce((s, o) => s + o.occupancy * o.xBeta, 0);
  const matched = new Set<number>();
  let locRef = 0;
  for (const b of graph.bonds) {
    if (b.order < 2) continue;
    const u = idToIdx.get(b.from), v = idToIdx.get(b.to);
    if (u === undefined || v === undefined || matched.has(u) || matched.has(v)) continue;
    matched.add(u); matched.add(v);
    locRef += H[u][u] + H[v][v] + Math.sqrt((H[u][u] - H[v][v]) ** 2 + 4 * H[u][v] ** 2);
  }
  const deloc = Math.max(0, totE - locRef);
  const atomMetrics: HuckelAtomMetrics[] = piAtomIds.map((id, i) => {
    const atom = atomMap.get(id)!;
    let qPi = 0;
    for (let k = 0; k < n; k++) qPi += occ[k] * eigenvectors[k][i] * eigenvectors[k][i];
    const hc = homoIndex !== null ? eigenvectors[homoIndex][i] : 0;
    const lc = lumoIndex !== null ? eigenvectors[lumoIndex][i] : 0;
    return {
      atomId: id, symbol: elementByNum(atom.atomic_num).symbol,
      piElectronsContributed: 1, piChargeDensity: qPi, netPiCharge: 1 - qPi,
      homoCoeff: hc, lumoCoeff: lc,
      fukuiElectrophilicAttack: hc * hc, fukuiNucleophilicAttack: lc * lc,
    };
  });
  return {
    hasPiSystem: true, piAtomIds, totalPiElectrons: n, orbitals, homoIndex, lumoIndex,
    homoLumoGapBeta: homoIndex !== null && lumoIndex !== null ? Math.max(0, eigenvalues[homoIndex] - eigenvalues[lumoIndex]) : null,
    homoLumoGapEv: homoIndex !== null && lumoIndex !== null ? Math.max(0, eigenvalues[homoIndex] - eigenvalues[lumoIndex]) * 2.5 : null,
    totalPiEnergyBeta: totE, delocalizationEnergyBeta: deloc,
    aromaticity: deloc > 0.5 ? 'aromatic' : 'nonaromatic',
    aromaticityNote: deloc > 0.5 ? '满足 Hückel 4n+2 规则 → 芳香性' : '非芳香性',
    atomMetrics, bondOrders: [],
  };
}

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
  hybridization: 's' | 'sp' | 'sp²' | 'sp³' | 'sp³（σ 骨架）' | 'sp³d' | 'sp³d²' | 'd-metal' | '不适用' | '不适用（端基）' | '不适用（共振离域态）';
  idealAngle: string;
  electronGeometry: string;
  molecularGeometry: string;
  resonanceNote?: string;
}

const fmtSup = (q: number) => (q === 0 ? '' : `${Math.abs(q) === 1 ? '' : String(Math.abs(q)).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)])}${q > 0 ? '⁺' : '⁻'}`);
const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : Number(v.toFixed(2)).toString());

export function analyzeHybridizationVsepr(graph: ChemGraph): HybridizationReport[] {
  const atomById = new Map(graph.atoms.map((a) => [a.id, a]));
  const incByAtom = new Map<number, typeof graph.bonds>();
  const piAtomIds = new Set<number>();
  for (const a of graph.atoms) incByAtom.set(a.id, []);
  for (const b of graph.bonds) {
    incByAtom.get(b.from)?.push(b); incByAtom.get(b.to)?.push(b);
    if (b.order >= 2) { piAtomIds.add(b.from); piAtomIds.add(b.to); }
  }
  const termRes = new Map<number, { groupSize: number; avgBO: number; avgLP: number; minLP: number; maxLP: number }>();
  const centRes = new Map<number, { sym: string; groupSize: number; allRes: boolean; totalPi: number; avgBO: number }>();
  for (const c of graph.atoms) {
    const cInc = incByAtom.get(c.id) || [];
    if (cInc.length + c.implicit_h < 2) continue;
    const byZ = new Map<number, Array<{ atom: (typeof graph.atoms)[number]; order: number }>>();
    for (const b of cInc) {
      const other = atomById.get(b.from === c.id ? b.to : b.from);
      if (!other || other.atomic_num === 1) continue;
      if ((incByAtom.get(other.id) || []).length + other.implicit_h !== 1) continue;
      const list = byZ.get(other.atomic_num) || [];
      list.push({ atom: other, order: b.order }); byZ.set(other.atomic_num, list);
    }
    for (const [z, entries] of byZ.entries()) {
      if (entries.length < 2 || !entries.some((e) => e.order >= 2) || !entries.some((e) => e.order === 1 && e.atom.lone_pairs >= 1)) continue;
      const totalOrder = entries.reduce((s, e) => s + e.order, 0);
      const totalPi = entries.reduce((s, e) => s + Math.max(0, e.order - 1), 0);
      const avgBO = totalOrder / entries.length;
      const lps = entries.map((e) => e.atom.lone_pairs);
      const avgLP = lps.reduce((s, v) => s + v, 0) / entries.length;
      for (const e of entries) termRes.set(e.atom.id, { groupSize: entries.length, avgBO, avgLP, minLP: Math.min(...lps), maxLP: Math.max(...lps) });
      centRes.set(c.id, { sym: elementByNum(z).symbol, groupSize: entries.length, allRes: entries.length === cInc.length && c.implicit_h === 0, totalPi, avgBO });
    }
  }
  return graph.atoms.map((a) => {
    const sym = elementByNum(a.atomic_num).symbol;
    const inc = incByAtom.get(a.id) || [];
    const sigmaBonds = inc.length + a.implicit_h;
    const piBonds = inc.reduce((s, b) => s + Math.max(0, b.order - 1), 0);
    const lp = a.lone_pairs;
    if (sigmaBonds === 0) {
      return {
        atomId: a.id, symbol: sym, sigmaBonds: 0, piBonds: 0, lonePairs: lp, stericNumber: 0, conjugatedLonePair: false,
        bondSummary: '0 σ / 0 π', lonePairsDisplay: lp === 0 && a.formal_charge > 0 ? '0（价层）' : String(lp),
        hybridization: '不适用', idealAngle: '不适用', electronGeometry: '不适用',
        molecularGeometry: a.formal_charge > 0 ? `游离单原子阳离子（${sym}${fmtSup(a.formal_charge)}）` : a.formal_charge < 0 ? `游离单原子阴离子（${sym}${fmtSup(a.formal_charge)}）` : `游离单原子（${sym}）`,
      };
    }
    if (a.atomic_num === 1) {
      return { atomId: a.id, symbol: sym, sigmaBonds, piBonds, lonePairs: lp, stericNumber: sigmaBonds, conjugatedLonePair: false, bondSummary: `${sigmaBonds} σ / ${piBonds} π`, lonePairsDisplay: String(lp), hybridization: 's', idealAngle: '不适用', electronGeometry: '1s 轨道', molecularGeometry: '端基氢' };
    }
    const tr = termRes.get(a.id);
    if (tr) {
      return {
        atomId: a.id, symbol: sym, sigmaBonds, piBonds, lonePairs: lp, stericNumber: sigmaBonds + lp, conjugatedLonePair: false,
        bondSummary: `端基${sym}（平均键级 ${fmtNum(tr.avgBO)}）`, lonePairsDisplay: `平均 ${fmtNum(tr.avgLP)}（定域式 ${tr.minLP} 或 ${tr.maxLP}）`,
        hybridization: '不适用（共振离域态）', idealAngle: '不适用', electronGeometry: '不适用（共振等价）', molecularGeometry: '端基原子（无 V 型构型）',
        resonanceNote: `共 ${tr.groupSize} 个共振等价端基 ${sym}`,
      };
    }
    if (sigmaBonds === 1) {
      return { atomId: a.id, symbol: sym, sigmaBonds, piBonds, lonePairs: lp, stericNumber: sigmaBonds + lp, conjugatedLonePair: false, bondSummary: `${sigmaBonds} σ / ${piBonds} π`, lonePairsDisplay: String(lp), hybridization: '不适用（端基）', idealAngle: '不适用', electronGeometry: '不适用', molecularGeometry: '端基原子（无键角）' };
    }
    if ((a.atomic_num >= 21 && a.atomic_num <= 30) || (a.atomic_num >= 39 && a.atomic_num <= 48) || (a.atomic_num >= 72 && a.atomic_num <= 80)) {
      return {
        atomId: a.id, symbol: sym, sigmaBonds, piBonds, lonePairs: lp, stericNumber: sigmaBonds, conjugatedLonePair: false,
        bondSummary: `${sigmaBonds} σ / ${piBonds} π`, lonePairsDisplay: String(lp), hybridization: 'd-metal',
        idealAngle: sigmaBonds === 2 ? '180°' : sigmaBonds === 6 ? '90°' : '90° / 109.5°', electronGeometry: '配体场 / d-轨道杂化',
        molecularGeometry: sigmaBonds === 2 ? '直线型 (180°)' : sigmaBonds === 4 ? '平面四方 / 四面体' : sigmaBonds === 6 ? '八面体 (90°)' : `${sigmaBonds} 配位`,
      };
    }
    const adjacentToPi = inc.some((b) => piAtomIds.has(b.from === a.id ? b.to : b.from));
    const conjugatedLonePair = piBonds === 0 && lp >= 1 && [7, 8, 16].includes(a.atomic_num) && adjacentToPi && sigmaBonds >= 2;
    const effLp = conjugatedLonePair ? lp - 1 : lp;
    const sn = sigmaBonds + effLp;
    let hybridization: HybridizationReport['hybridization'] = 'sp³', idealAngle = '109.5°', electronGeometry = '正四面体', molecularGeometry = '正四面体';
    if (sn <= 2) { hybridization = 'sp'; idealAngle = '180°'; electronGeometry = '直线型'; molecularGeometry = '直线型'; }
    else if (sn === 3) { hybridization = 'sp²'; idealAngle = effLp === 0 ? '120°' : '<120°'; electronGeometry = '平面三角形'; molecularGeometry = effLp === 0 ? '平面三角形' : 'V 型 (弯折, <120°)'; }
    else if (sn === 4) { idealAngle = effLp === 0 ? '109.5°' : effLp === 1 ? '~107°' : '~104.5°'; molecularGeometry = effLp === 0 ? '正四面体' : effLp === 1 ? '三角锥形' : 'V 型 (折线形)'; }
    else if (sn === 5) { hybridization = 'sp³d'; idealAngle = '90° / 120°'; electronGeometry = '三角双锥'; molecularGeometry = effLp === 0 ? '三角双锥' : effLp === 1 ? '跷跷板型' : effLp === 2 ? 'T 型' : '直线型'; }
    else { hybridization = 'sp³d²'; idealAngle = '90°'; electronGeometry = '正八面体'; molecularGeometry = effLp === 0 ? '正八面体' : effLp === 1 ? '四方锥形' : '平面正方形'; }
    const cr = centRes.get(a.id);
    let bondSummary = `${sigmaBonds} σ / ${piBonds} π`, resonanceNote: string | undefined;
    if (cr) {
      bondSummary = cr.allRes ? `${sigmaBonds} σ（共振均摊 ${cr.totalPi} π，平均键级 ${fmtNum(cr.avgBO)}）` : `${sigmaBonds} σ / ${piBonds} π（${sym}–${cr.sym} 平均键级 ${fmtNum(cr.avgBO)}）`;
      if (a.atomic_num >= 14 && sn === 4 && piBonds > 0) hybridization = 'sp³（σ 骨架）';
      resonanceNote = `${cr.groupSize} 个 ${cr.sym} 共振等价`;
    }
    return { atomId: a.id, symbol: sym, sigmaBonds, piBonds, lonePairs: lp, stericNumber: sn, conjugatedLonePair, bondSummary, lonePairsDisplay: String(lp), hybridization, idealAngle, electronGeometry, molecularGeometry, resonanceNote };
  });
}

export interface HydrogenOrbitalSpec {
  id: string; label: string; n: number; l: number; m: number; radialNodes: number; angularNodes: number;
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

export function evalRadialR(n: number, l: number, r: number, Z = 1): number {
  const w = evalRadialRWasmSync(n, l, r, Z);
  if (w !== null && Number.isFinite(w)) return w;
  const rho = (2 * Z * r) / n;
  const fact = (k: number) => { let res = 1; for (let i = 2; i <= k; i++) res *= i; return res; };
  let p = n - l - 1, alpha = 2 * l + 1;
  let lag = p <= 0 ? 1 : 1 + alpha - rho;
  if (p >= 2) { let lp = 1, lc = lag; for (let k = 2; k <= p; k++) { const ln = ((2 * k - 1 + alpha - rho) * lc - (k - 1 + alpha) * lp) / k; lp = lc; lc = ln; } lag = lc; }
  return Math.sqrt(Math.pow((2 * Z) / n, 3) * (fact(p) / (2 * n * fact(n + l)))) * Math.exp(-rho / 2) * Math.pow(rho, l) * lag;
}

export function evalRealSphericalY(l: number, m: number, x: number, y: number, z: number, r: number): number {
  if (r < 1e-9) return l === 0 ? 1 / Math.sqrt(4 * Math.PI) : 0;
  const ux = x / r, uy = y / r, uz = z / r;
  if (l === 0) return 0.5 / Math.sqrt(Math.PI);
  if (l === 1) { const c = Math.sqrt(3 / (4 * Math.PI)); return m === 0 ? c * uz : m === 1 ? c * ux : c * uy; }
  if (l === 2) {
    if (m === 0) return 0.25 * Math.sqrt(5 / Math.PI) * (3 * uz * uz - 1);
    if (m === 1) return 0.5 * Math.sqrt(15 / Math.PI) * ux * uz;
    if (m === -1) return 0.5 * Math.sqrt(15 / Math.PI) * uy * uz;
    if (m === 2) return 0.25 * Math.sqrt(15 / Math.PI) * (ux * ux - uy * uy);
    return 0.5 * Math.sqrt(15 / Math.PI) * ux * uy;
  }
  return 0;
}

export function evalHydrogenPsi(n: number, l: number, m: number, x: number, y: number, z: number, Z = 1): number {
  const w = evalHydrogenPsiWasmSync(n, l, m, x, y, z, Z);
  if (w !== null && Number.isFinite(w)) return w;
  const r = Math.hypot(x, y, z);
  return evalRadialR(n, l, r, Z) * evalRealSphericalY(l, m, x, y, z, r);
}

export function evalHydrogenEnergyEv(n: number, Z = 1): number {
  return (-13.605693 * Z * Z) / (n * n);
}

export function computeRadialDistribution(n: number, l: number, Z = 1, rMax = 24, steps = 160): Array<{ r: number; prob: number; R: number }> {
  const pts: Array<{ r: number; prob: number; R: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const r = (rMax * i) / steps;
    const R = evalRadialR(n, l, r, Z);
    pts.push({ r, prob: r * r * R * R, R });
  }
  return pts;
}
