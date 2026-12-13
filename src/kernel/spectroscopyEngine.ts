/**
 * 纯离线有机波谱预测引擎（IR 红外光谱 + 1H NMR 核磁共振氢谱 + 13C NMR 碳谱）
 * - 基于 Weisfeiler–Lehman 拓扑迭代划分化学等价原子（自动归并对称氢/碳，排除等价质子自裂分）
 * - 自动统计隐式氢 + 显式氢，支持 5/6 元共轭芳香环检测与 IR 峰去重合并
 * - 合成 4000 → 400 cm⁻¹ 洛伦兹红外透射曲线与 12 → 0 ppm 帕斯卡多重峰 ¹H NMR 谱图曲线
 */

import { elementByNum } from './localKernel';
import type { AtomNode, ChemGraph } from './types';

export interface IrPeak {
  wavenumber: number; // cm^-1
  intensity: number; // 0..1 absorption depth
  width: number; // Lorentzian HWHM in cm^-1
  assignment: string;
  atomIds: number[];
}

export interface IrSpectrumResult {
  peaks: IrPeak[];
  /** Sampled transmittance curve from 4000 down to 400 cm^-1 */
  curve: Array<{ cm1: number; transmittance: number }>;
}

export type NmrSolvent = 'CDCl3' | 'DMSO-d6' | 'D2O' | 'none';

export interface SpectroscopyOptions {
  /** OpenChemLib-Utils 真实非对映异位原子 ID（优先于 WL 哈希用于精确立体等价归并） */
  diastereotopicIds?: Record<number, string>;
  /** OpenChemLib-Utils HOSE 码（Sphere 1–3） */
  hoseCodes?: Record<number, string[]>;
  /** 核磁测试溶剂（自动添加残余溶剂峰，D₂O 自动淬灭活泼氢） */
  solvent?: NmrSolvent;
}

export interface HnmrSignal {
  atomId: number;
  atomIds: number[];
  shiftPpm: number;
  protons: number;
  neighbors: number;
  multiplicity: 's' | 'd' | 't' | 'q' | 'quint' | 'm';
  jHz: number;
  environment: string;
  hoseCode?: string;
  isSolvent?: boolean;
}

export interface CnmrSignal {
  atomId: number;
  atomIds: number[];
  equivalentCount: number;
  shiftPpm: number;
  environment: string;
  hoseCode?: string;
  isSolvent?: boolean;
}

export interface SpectroscopyResult {
  ir: IrSpectrumResult;
  hnmr: HnmrSignal[];
  /** Sampled ¹H NMR curve from 12.5 down to 0 ppm (IUPAC right-to-left) */
  hnmrCurve: Array<{ ppm: number; intensity: number }>;
  cnmr: CnmrSignal[];
  solvent: NmrSolvent;
  symmetrySource: 'diastereotopic-ocl' | 'wl-topology';
}

function buildAdj(graph: ChemGraph) {
  const atomMap = new Map<number, AtomNode>(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order });
    adj.get(b.to)?.push({ to: b.from, order: b.order });
  }
  return { atomMap, adj };
}

/**
 * 6 轮 Weisfeiler–Lehman 拓扑邻域签名迭代：划分化学等价重原子类。
 * 注意：芳香环内凯库勒单双键交替时，对芳环键统一按芳香键级 1.5 编码，确保苯/吡啶/对二甲苯等对称性精确归并。
 */
function computeSymmetryClasses(
  graph: ChemGraph,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>,
  aromaticAtoms: Set<number>,
  totalProtons: (atom: AtomNode) => number
): Map<number, string> {
  let sigs = new Map<number, string>();
  for (const a of graph.atoms) {
    if (a.atomic_num === 1) continue;
    const deg = (adj.get(a.id) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num !== 1).length;
    sigs.set(
      a.id,
      `${a.atomic_num}:${a.formal_charge}:${totalProtons(a)}:${deg}:${aromaticAtoms.has(a.id) ? 1 : 0}`
    );
  }

  for (let iter = 0; iter < 6; iter++) {
    const next = new Map<number, string>();
    for (const a of graph.atoms) {
      if (a.atomic_num === 1) continue;
      const nbrTokens = (adj.get(a.id) ?? [])
        .filter((n) => atomMap.get(n.to)?.atomic_num !== 1)
        .map((n) => {
          const effOrder = aromaticAtoms.has(a.id) && aromaticAtoms.has(n.to) ? 'ar' : String(n.order);
          return `${effOrder}-${sigs.get(n.to) ?? ''}`;
        })
        .sort();
      next.set(a.id, `${sigs.get(a.id)}[${nbrTokens.join(',')}]`);
    }
    // 压缩签名长度为紧凑类别号，避免字符串指数增长
    const unique = Array.from(new Set(next.values())).sort();
    const idMap = new Map(unique.map((v, i) => [v, `C${i}`]));
    sigs = new Map();
    for (const [aid, raw] of next.entries()) {
      sigs.set(aid, idMap.get(raw) ?? raw);
    }
  }
  return sigs;
}

function detectAromaticRingAtoms(
  graph: ChemGraph,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>
): Set<number> {
  const aromatic = new Set<number>();
  const ringCandidate = (id: number): boolean => {
    const a = atomMap.get(id);
    if (!a) return false;
    return a.atomic_num === 6 || a.atomic_num === 7 || a.atomic_num === 8 || a.atomic_num === 16;
  };
  const edgeOrder = (u: number, v: number): number => {
    const nb = adj.get(u)?.find((x) => x.to === v);
    return nb?.order ?? 0;
  };

  const atomIds = graph.atoms.map((a) => a.id).filter(ringCandidate);
  for (const start of atomIds) {
    const stack: Array<{ path: number[]; visited: Set<number> }> = [
      { path: [start], visited: new Set([start]) },
    ];
    while (stack.length > 0) {
      const { path, visited } = stack.pop()!;
      const cur = path[path.length - 1];
      const nbrs = adj.get(cur) ?? [];
      for (const n of nbrs) {
        if (n.to === start && (path.length === 5 || path.length === 6)) {
          let doubleCount = 0;
          let heteroCount = 0;
          for (let i = 0; i < path.length; i++) {
            const u = path[i];
            const v = path[(i + 1) % path.length];
            if (edgeOrder(u, v) === 2) doubleCount += 1;
            const z = atomMap.get(u)?.atomic_num ?? 0;
            if (z === 7 || z === 8 || z === 16) heteroCount += 1;
          }
          if (
            (path.length === 6 && doubleCount >= 3) ||
            (path.length === 5 && doubleCount >= 2 && heteroCount >= 1)
          ) {
            for (const id of path) aromatic.add(id);
          }
          continue;
        }
        if (path.length >= 6) continue;
        if (n.to <= start) continue;
        if (visited.has(n.to) || !ringCandidate(n.to)) continue;
        const nextVisited = new Set(visited);
        nextVisited.add(n.to);
        stack.push({ path: [...path, n.to], visited: nextVisited });
      }
    }
  }
  return aromatic;
}

const PASCAL_WEIGHTS: Record<HnmrSignal['multiplicity'], number[]> = {
  s: [1],
  d: [1, 1],
  t: [1, 2, 1],
  q: [1, 3, 3, 1],
  quint: [1, 4, 6, 4, 1],
  m: [1, 3, 5, 5, 3, 1],
};

function synthesizeHnmrCurve(signals: HnmrSignal[]): Array<{ ppm: number; intensity: number }> {
  // 采样 12.5 → 0.0 ppm（步长 0.04 ppm，约 313 点），采用 200 MHz 教学等效展宽让裂分清晰可见
  const lines: Array<{ center: number; amp: number; width: number }> = [];
  for (const sig of signals) {
    const weights = PASCAL_WEIGHTS[sig.multiplicity];
    const sumW = weights.reduce((a, b) => a + b, 0);
    const isBroad = sig.environment.includes('活泼氢') || sig.environment.includes('–COOH') || sig.environment.includes('–NH');
    const stepPpm = sig.jHz > 0 ? Math.max(0.045, sig.jHz / 140) : 0;
    const halfSpan = ((weights.length - 1) / 2) * stepPpm;
    for (let i = 0; i < weights.length; i++) {
      lines.push({
        center: sig.shiftPpm - halfSpan + i * stepPpm,
        amp: (sig.protons * weights[i]) / sumW,
        width: isBroad ? 0.14 : 0.028,
      });
    }
  }

  const raw: Array<{ ppm: number; intensity: number }> = [];
  let maxI = 1e-6;
  for (let ppm = 12.5; ppm >= -0.001; ppm -= 0.04) {
    let val = 0;
    for (const ln of lines) {
      const d = (ppm - ln.center) / ln.width;
      if (Math.abs(d) > 12) continue;
      val += ln.amp / (1 + d * d);
    }
    if (val > maxI) maxI = val;
    raw.push({ ppm: Number(Math.max(0, ppm).toFixed(2)), intensity: val });
  }
  return raw.map((pt) => ({
    ppm: pt.ppm,
    intensity: Number(((pt.intensity / maxI) * 100).toFixed(1)),
  }));
}

function computeAromaticSubstituentDelta(
  atomId: number,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; order: number }>>,
  aromaticAtoms: Set<number>,
  isCarbonylC: Set<number>
): { dH: number; dC: number } {
  if (!aromaticAtoms.has(atomId)) return { dH: 0, dC: 0 };
  // BFS up to 3 aromatic bonds to find ortho (d=1), meta (d=2), para (d=3) substituents
  const dist = new Map<number, number>([[atomId, 0]]);
  const queue: number[] = [atomId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const d = dist.get(cur)!;
    if (d >= 3) continue;
    for (const nb of adj.get(cur) ?? []) {
      if (!aromaticAtoms.has(nb.to) || dist.has(nb.to)) continue;
      dist.set(nb.to, d + 1);
      queue.push(nb.to);
    }
  }

  let dH = 0;
  let dC = 0;
  for (const [ringAtomId, d] of dist.entries()) {
    if (d === 0) continue;
    for (const nb of adj.get(ringAtomId) ?? []) {
      if (aromaticAtoms.has(nb.to)) continue;
      const sub = atomMap.get(nb.to);
      if (!sub || sub.atomic_num === 1) continue;
      const subNbrs = adj.get(sub.id) ?? [];
      // Classify substituent electronic effect (Hammett σ-like increment table)
      let type: 'edg_strong' | 'edg_weak' | 'ewg_strong' | 'ewg_carbonyl' | 'halogen' = 'edg_weak';
      if (sub.atomic_num === 8 || (sub.atomic_num === 7 && !subNbrs.some((x) => atomMap.get(x.to)?.atomic_num === 8))) {
        type = 'edg_strong'; // -OH, -OR, -NH2, -NR2
      } else if (sub.atomic_num === 7 && subNbrs.some((x) => atomMap.get(x.to)?.atomic_num === 8)) {
        type = 'ewg_strong'; // -NO2
      } else if (isCarbonylC.has(sub.id) || (sub.atomic_num === 6 && subNbrs.some((x) => x.order === 3 && atomMap.get(x.to)?.atomic_num === 7))) {
        type = 'ewg_carbonyl'; // -CHO, -COR, -COOH, -COOR, -CN
      } else if (sub.atomic_num === 9 || sub.atomic_num === 17 || sub.atomic_num === 35 || sub.atomic_num === 53) {
        type = 'halogen';
      } else if (sub.atomic_num === 6) {
        type = 'edg_weak'; // alkyl
      }

      if (type === 'edg_strong') {
        if (d === 1) { dH -= 0.45; dC -= 13.5; }
        else if (d === 2) { dH -= 0.10; dC += 1.0; }
        else if (d === 3) { dH -= 0.40; dC -= 7.8; }
      } else if (type === 'ewg_strong') {
        if (d === 1) { dH += 0.92; dC -= 4.8; }
        else if (d === 2) { dH += 0.25; dC += 1.0; }
        else if (d === 3) { dH += 0.38; dC += 6.0; }
      } else if (type === 'ewg_carbonyl') {
        if (d === 1) { dH += 0.62; dC += 1.5; }
        else if (d === 2) { dH += 0.14; dC += 0.2; }
        else if (d === 3) { dH += 0.26; dC += 4.5; }
      } else if (type === 'halogen') {
        if (d === 1) { dH += 0.05; dC += 0.3; }
        else if (d === 2) { dH -= 0.05; dC += 1.2; }
        else if (d === 3) { dH -= 0.12; dC -= 1.8; }
      } else {
        if (d === 1) { dH -= 0.15; dC += 0.7; }
        else if (d === 2) { dH -= 0.10; dC -= 0.1; }
        else if (d === 3) { dH -= 0.18; dC -= 2.8; }
      }
    }
  }
  return { dH, dC };
}

export function predictSpectroscopy(
  graph: ChemGraph,
  options?: SpectroscopyOptions
): SpectroscopyResult {
  const solvent: NmrSolvent = options?.solvent ?? 'none';
  const diaMap = options?.diastereotopicIds;
  const hoseMap = options?.hoseCodes;
  const useDiastereotopic = Boolean(diaMap && Object.keys(diaMap).length > 0);
  const { atomMap, adj } = buildAdj(graph);
  const irPeakMap = new Map<string, IrPeak>();
  const addIrPeak = (peak: IrPeak) => {
    const key = `${peak.wavenumber}|${peak.assignment}`;
    const existing = irPeakMap.get(key);
    if (existing) {
      for (const id of peak.atomIds) {
        if (!existing.atomIds.includes(id)) existing.atomIds.push(id);
      }
    } else {
      irPeakMap.set(key, { ...peak, atomIds: [...peak.atomIds] });
    }
  };
  const totalProtons = (atom: AtomNode): number => {
    const explicitH = (adj.get(atom.id) ?? []).filter((n) => atomMap.get(n.to)?.atomic_num === 1).length;
    return atom.implicit_h + explicitH;
  };

  const aromaticAtoms = detectAromaticRingAtoms(graph, atomMap, adj);
  const wlSymClass = computeSymmetryClasses(graph, atomMap, adj, aromaticAtoms, totalProtons);
  const symClass = new Map<number, string>();
  for (const a of graph.atoms) {
    if (useDiastereotopic && diaMap?.[a.id]) {
      symClass.set(a.id, `D:${diaMap[a.id]}`);
    } else {
      symClass.set(a.id, wlSymClass.get(a.id) ?? `U${a.id}`);
    }
  }
  const getHose = (atomId: number): string | undefined => {
    const codes = hoseMap?.[atomId];
    if (!codes || codes.length === 0) return undefined;
    return codes[1] || codes[0];
  };

  const hasTripleCC = new Set<number>();
  const hasDoubleCC = new Set<number>();
  const isCarbonylC = new Set<number>();

  for (const b of graph.bonds) {
    const a = atomMap.get(b.from);
    const c = atomMap.get(b.to);
    if (!a || !c) continue;
    if (b.order === 3 && a.atomic_num === 6 && c.atomic_num === 6) {
      hasTripleCC.add(a.id);
      hasTripleCC.add(c.id);
      addIrPeak({ wavenumber: 2150, intensity: 0.42, width: 22, assignment: 'C≡C 伸缩振动', atomIds: [a.id, c.id] });
    }
    if (b.order === 3 && ((a.atomic_num === 6 && c.atomic_num === 7) || (c.atomic_num === 6 && a.atomic_num === 7))) {
      addIrPeak({ wavenumber: 2240, intensity: 0.65, width: 16, assignment: 'C≡N 腈基伸缩振动', atomIds: [a.id, c.id] });
    }
    if (b.order === 2 && a.atomic_num === 6 && c.atomic_num === 6) {
      hasDoubleCC.add(a.id);
      hasDoubleCC.add(c.id);
    }
    if (b.order === 2 && ((a.atomic_num === 6 && c.atomic_num === 8) || (c.atomic_num === 6 && a.atomic_num === 8))) {
      const cAtom = a.atomic_num === 6 ? a : c;
      isCarbonylC.add(cAtom.id);
      const nbrs = adj.get(cAtom.id) ?? [];
      const hasCl = nbrs.some((n) => atomMap.get(n.to)?.atomic_num === 17);
      const hasN = nbrs.some((n) => atomMap.get(n.to)?.atomic_num === 7);
      const hasSingleO = nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8);
      const hasOH = nbrs.some((n) => {
        const nb = atomMap.get(n.to);
        return n.order === 1 && nb?.atomic_num === 8 && totalProtons(nb) > 0;
      });
      let wn = 1715;
      let label = '酮/醛 C=O 伸缩';
      if (hasCl) {
        wn = 1800;
        label = '酰氯 C=O 强吸收';
      } else if (hasOH) {
        wn = 1710;
        label = '羧酸 C=O 强吸收';
      } else if (hasSingleO) {
        wn = 1740;
        label = '酯基 C=O 强吸收';
      } else if (hasN) {
        wn = 1665;
        label = '酰胺 C=O (酰胺 I 带)';
      } else if (totalProtons(cAtom) > 0) {
        wn = 1725;
        label = '醛基 C=O 强吸收';
      }
      addIrPeak({ wavenumber: wn, intensity: 0.88, width: 22, assignment: label, atomIds: [a.id, c.id] });
    }
    if (b.order === 1 && ((a.atomic_num === 6 && c.atomic_num === 8) || (c.atomic_num === 6 && a.atomic_num === 8))) {
      addIrPeak({ wavenumber: 1150, intensity: 0.62, width: 32, assignment: 'C–O 单键伸缩', atomIds: [a.id, c.id] });
    }
    if (b.order === 1 && ((a.atomic_num === 6 && c.atomic_num === 17) || (c.atomic_num === 6 && a.atomic_num === 17))) {
      addIrPeak({ wavenumber: 730, intensity: 0.68, width: 25, assignment: 'C–Cl 伸缩', atomIds: [a.id, c.id] });
    }
    if (b.order === 1 && ((a.atomic_num === 6 && c.atomic_num === 35) || (c.atomic_num === 6 && a.atomic_num === 35))) {
      addIrPeak({ wavenumber: 610, intensity: 0.64, width: 24, assignment: 'C–Br 伸缩', atomIds: [a.id, c.id] });
    }
  }

  const nonAromaticDoubleCC = Array.from(hasDoubleCC).filter((id) => !aromaticAtoms.has(id));
  if (aromaticAtoms.size > 0) {
    addIrPeak({ wavenumber: 1600, intensity: 0.55, width: 18, assignment: '芳环骨架 C=C 伸缩', atomIds: Array.from(aromaticAtoms) });
    addIrPeak({ wavenumber: 1495, intensity: 0.58, width: 18, assignment: '芳环骨架 C=C 伸缩', atomIds: Array.from(aromaticAtoms) });
  }
  if (nonAromaticDoubleCC.length >= 2) {
    addIrPeak({ wavenumber: 1645, intensity: 0.45, width: 20, assignment: '烯烃 C=C 伸缩', atomIds: nonAromaticDoubleCC });
  }

  const rawHnmr: Array<HnmrSignal & { cls: string; baseEnv: string }> = [];
  const rawCnmr: Array<{ atomId: number; cls: string; shiftPpm: number; baseEnv: string }> = [];

  let addedSp3CH = false;
  let addedSp2CH = false;
  let addedSpCH = false;

  for (const a of graph.atoms) {
    const nbrs = adj.get(a.id) ?? [];
    const protons = totalProtons(a);
    const cls = symClass.get(a.id) ?? `U${a.id}`;

    if (a.atomic_num === 8 && protons > 0) {
      const isCarboxylic = nbrs.some((n) => isCarbonylC.has(n.to));
      const isPhenolic = nbrs.some((n) => aromaticAtoms.has(n.to));
      addIrPeak({
        wavenumber: isCarboxylic ? 3000 : 3380,
        intensity: 0.78,
        width: isCarboxylic ? 260 : 120,
        assignment: isCarboxylic ? '羧酸 O–H 宽强吸收 (氢键缔合)' : '醇/酚 O–H 宽吸收',
        atomIds: [a.id],
      });
      const baseEnv = isCarboxylic ? '羧酸 –COOH (宽单峰)' : isPhenolic ? '酚羟基 Ar–OH (活泼氢)' : '醇羟基 –OH (活泼氢)';
      if (solvent !== 'D2O') {
        rawHnmr.push({
          atomId: a.id,
          atomIds: [a.id],
          cls,
          shiftPpm: isCarboxylic ? (solvent === 'DMSO-d6' ? 12.1 : 11.4) : isPhenolic ? (solvent === 'DMSO-d6' ? 9.3 : 5.8) : (solvent === 'DMSO-d6' ? 4.4 : 3.2),
          protons,
          neighbors: 0,
          multiplicity: 's',
          jHz: 0,
          environment: baseEnv,
          baseEnv,
          hoseCode: getHose(a.id),
        });
      }
    } else if (a.atomic_num === 7 && protons > 0) {
      addIrPeak({
        wavenumber: 3360,
        intensity: 0.56,
        width: 55,
        assignment: '胺/酰胺 N–H 伸缩',
        atomIds: [a.id],
      });
      const baseEnv = '氨基/酰胺 –NH';
      if (solvent !== 'D2O') {
        rawHnmr.push({
          atomId: a.id,
          atomIds: [a.id],
          cls,
          shiftPpm: nbrs.some((n) => isCarbonylC.has(n.to)) ? (solvent === 'DMSO-d6' ? 8.1 : 7.6) : 2.1,
          protons,
          neighbors: 0,
          multiplicity: 's',
          jHz: 0,
          environment: baseEnv,
          baseEnv,
          hoseCode: getHose(a.id),
        });
      }
    }

    if (a.atomic_num === 6) {
      const hasDouble = nbrs.some((n) => n.order === 2);
      const hasTriple = nbrs.some((n) => n.order === 3);
      const isCO = isCarbonylC.has(a.id);
      const isAr = aromaticAtoms.has(a.id);

      const arDelta = isAr ? computeAromaticSubstituentDelta(a.id, atomMap, adj, aromaticAtoms, isCarbonylC) : { dH: 0, dC: 0 };
      let cShift = 18.0;
      let cEnv = '饱和烷烃 sp³ 碳';
      if (isCO) {
        const hasSingleO = nbrs.some((n) => n.order === 1 && atomMap.get(n.to)?.atomic_num === 8);
        const hasN = nbrs.some((n) => atomMap.get(n.to)?.atomic_num === 7);
        const hasCl = nbrs.some((n) => atomMap.get(n.to)?.atomic_num === 17);
        if (hasSingleO || hasN || hasCl) {
          cShift = hasCl ? 170.5 : hasN ? 168.0 : 173.5;
          cEnv = '羧酸/酯/酰胺/酰氯 羰基碳 (C=O)';
        } else {
          cShift = protons > 0 ? 198.0 : 206.0;
          cEnv = protons > 0 ? '醛羰基碳 (–CHO)' : '酮羰基碳 (C=O)';
        }
      } else if (hasTriple) {
        const isNitrile = nbrs.some((n) => n.order === 3 && atomMap.get(n.to)?.atomic_num === 7);
        cShift = isNitrile ? 117.5 : 74.0;
        cEnv = isNitrile ? '腈基碳 (–C≡N)' : '炔烃 sp 碳 (–C≡C–)';
      } else if (isAr || hasDouble) {
        cShift = (isAr ? 128.5 + arDelta.dC : 126.0);
        cEnv = isAr ? '芳环 sp² 碳' : '烯烃 sp² 碳 (C=C)';
        for (const n of nbrs) {
          const z = atomMap.get(n.to)?.atomic_num ?? 0;
          if (z === 8) cShift += 24;
          else if (z === 7) cShift += 16;
          else if (z === 9) cShift += 32;
          else if (z === 17) cShift += 6;
        }
      } else {
        const cDeg = nbrs.filter((n) => atomMap.get(n.to)?.atomic_num === 6).length;
        cShift = 14 + cDeg * 9.2;
        for (const n of nbrs) {
          const z = atomMap.get(n.to)?.atomic_num ?? 0;
          if (z === 8) { cShift += 44; cEnv = '连氧 sp³ 碳 (C–O)'; }
          else if (z === 7) { cShift += 28; cEnv = '连氮 sp³ 碳 (C–N)'; }
          else if (z === 17) { cShift += 26; cEnv = '连氯 sp³ 碳 (C–Cl)'; }
          else if (z === 35) { cShift += 18; cEnv = '连溴 sp³ 碳 (C–Br)'; }
          else if (isCarbonylC.has(n.to)) { cShift += 14; cEnv = '羰基 α-碳'; }
        }
      }

      rawCnmr.push({
        atomId: a.id,
        cls,
        shiftPpm: Number(Math.min(220, Math.max(0, cShift)).toFixed(1)),
        baseEnv: cEnv,
      });

      if (protons > 0) {
        if (hasTriple && !addedSpCH) {
          addedSpCH = true;
          addIrPeak({ wavenumber: 3300, intensity: 0.62, width: 22, assignment: '端炔 ≡C–H 尖锐伸缩', atomIds: [a.id] });
        } else if ((isAr || hasDouble) && !addedSp2CH) {
          addedSp2CH = true;
          addIrPeak({ wavenumber: 3060, intensity: 0.44, width: 26, assignment: '芳环/烯烃 =C–H 伸缩 (>3000)', atomIds: [a.id] });
        } else if (!isAr && !hasDouble && !hasTriple && !addedSp3CH) {
          addedSp3CH = true;
          addIrPeak({ wavenumber: 2940, intensity: 0.66, width: 42, assignment: '饱和烷烃 sp³ C–H 伸缩 (<3000)', atomIds: [a.id] });
        }

        let hShift = 0.9;
        let hEnv = '饱和烷基 C–H';
        if (isCO) {
          hShift = 9.8;
          hEnv = '醛氢 –CHO';
        } else if (hasTriple) {
          hShift = 2.5;
          hEnv = '端炔氢 ≡C–H';
        } else if (isAr || hasDouble) {
          hShift = isAr ? 7.25 + arDelta.dH : 5.45;
          hEnv = isAr ? '芳环氢 Ar–H' : '烯烃氢 =C–H';
        } else {
          const cDeg = nbrs.filter((n) => atomMap.get(n.to)?.atomic_num === 6).length;
          hShift = 0.88 + Math.max(0, cDeg - 1) * 0.35;
          for (const n of nbrs) {
            const z = atomMap.get(n.to)?.atomic_num ?? 0;
            if (z === 8) { hShift += 2.5; hEnv = 'O–C–H 邻氧质子'; }
            else if (z === 7) { hShift += 1.6; hEnv = 'N–C–H 邻氮质子'; }
            else if (z === 17) { hShift += 2.4; hEnv = 'Cl–C–H 邻氯质子'; }
            else if (z === 35) { hShift += 2.25; hEnv = 'Br–C–H 邻溴质子'; }
            else if (isCarbonylC.has(n.to)) { hShift += 1.25; hEnv = '羰基 α-H'; }
            else if (aromaticAtoms.has(n.to) || hasDoubleCC.has(n.to)) { hShift += 1.1; hEnv = '烯丙位 / 苄位质子'; }
          }
        }

        // 仅统计【非化学等价】邻碳质子参与 n+1 裂分（例如苯环 6 个对称氢互不裂分 -> 单峰 s）
        const vicinalH = nbrs.reduce((sum, n) => {
          const nb = atomMap.get(n.to);
          if (!nb || nb.atomic_num !== 6) return sum;
          if (symClass.get(nb.id) === cls) return sum;
          return sum + totalProtons(nb);
        }, 0);

        const multiplicity: HnmrSignal['multiplicity'] =
          vicinalH === 0
            ? 's'
            : vicinalH === 1
              ? 'd'
              : vicinalH === 2
                ? 't'
                : vicinalH === 3
                  ? 'q'
                  : vicinalH === 4
                    ? 'quint'
                    : 'm';

        const typicalJ =
          vicinalH === 0 ? 0 : isCO ? 1.8 : isAr ? 7.8 : hasDouble ? 11.5 : 7.1;

        rawHnmr.push({
          atomId: a.id,
          atomIds: [a.id],
          cls,
          shiftPpm: Number(Math.min(13, Math.max(0.2, hShift)).toFixed(2)),
          protons,
          neighbors: vicinalH,
          multiplicity,
          jHz: typicalJ,
          environment: `C#${a.id} · ${hEnv}`,
          baseEnv: hEnv,
          hoseCode: getHose(a.id),
        });
      }
    }
  }

  // 按化学等价类归并 ¹H NMR 信号
  const mergedH = new Map<string, HnmrSignal & { baseEnv: string }>();
  for (const sig of rawHnmr) {
    const key = `${sig.cls}|${sig.shiftPpm}|${sig.multiplicity}`;
    const prev = mergedH.get(key);
    if (prev) {
      prev.protons += sig.protons;
      prev.atomIds.push(sig.atomId);
    } else {
      mergedH.set(key, { ...sig, atomIds: [sig.atomId] });
    }
  }
  const hnmr: HnmrSignal[] = Array.from(mergedH.values())
    .map((sig) => {
      const idTag =
        sig.atomIds.length > 1
          ? `等价×${sig.atomIds.length} (#${sig.atomIds.slice(0, 3).join(',')}${sig.atomIds.length > 3 ? '…' : ''})`
          : `#${sig.atomId}`;
      return {
        atomId: sig.atomId,
        atomIds: sig.atomIds,
        shiftPpm: sig.shiftPpm,
        protons: sig.protons,
        neighbors: sig.neighbors,
        multiplicity: sig.multiplicity,
        jHz: sig.jHz,
        environment: `${idTag} · ${sig.baseEnv}`,
        hoseCode: sig.hoseCode,
      };
    })
    .sort((a, b) => b.shiftPpm - a.shiftPpm);

  // 按化学等价类归并 ¹³C NMR 信号
  const mergedC = new Map<string, { atomIds: number[]; shiftPpm: number; baseEnv: string; hoseCode?: string }>();
  for (const sig of rawCnmr) {
    const key = `${sig.cls}|${sig.shiftPpm}`;
    const prev = mergedC.get(key);
    if (prev) {
      prev.atomIds.push(sig.atomId);
    } else {
      mergedC.set(key, {
        atomIds: [sig.atomId],
        shiftPpm: sig.shiftPpm,
        baseEnv: sig.baseEnv,
        hoseCode: getHose(sig.atomId),
      });
    }
  }
  const cnmr: CnmrSignal[] = Array.from(mergedC.values())
    .map((g) => {
      const cnt = g.atomIds.length;
      const prefix = cnt > 1 ? `${cnt}×C (等价)` : `${elementByNum(6).symbol}#${g.atomIds[0]}`;
      return {
        atomId: g.atomIds[0],
        atomIds: g.atomIds,
        equivalentCount: cnt,
        shiftPpm: g.shiftPpm,
        environment: `${prefix} · ${g.baseEnv}`,
        hoseCode: g.hoseCode,
      };
    })
    .sort((a, b) => b.shiftPpm - a.shiftPpm);

  // 注入核磁溶剂残余峰（不污染真实原子列表，atomIds=[]，isSolvent=true）
  if (solvent === 'CDCl3') {
    hnmr.push({ atomId: -1, atomIds: [], shiftPpm: 7.26, protons: 0.4, neighbors: 0, multiplicity: 's', jHz: 0, environment: '溶剂残余峰 · CHCl₃ (CDCl₃)', isSolvent: true });
    cnmr.push({ atomId: -1, atomIds: [], equivalentCount: 1, shiftPpm: 77.16, environment: '溶剂三重峰 · CDCl₃ (1:1:1)', isSolvent: true });
  } else if (solvent === 'DMSO-d6') {
    hnmr.push({ atomId: -1, atomIds: [], shiftPpm: 2.50, protons: 0.5, neighbors: 0, multiplicity: 'quint', jHz: 1.9, environment: '溶剂残余峰 · DMSO-d₅ (五重峰)', isSolvent: true });
    cnmr.push({ atomId: -1, atomIds: [], equivalentCount: 1, shiftPpm: 39.52, environment: '溶剂七重峰 · DMSO-d₆', isSolvent: true });
  } else if (solvent === 'D2O') {
    hnmr.push({ atomId: -1, atomIds: [], shiftPpm: 4.79, protons: 0.7, neighbors: 0, multiplicity: 's', jHz: 0, environment: '溶剂峰 · HDO (D₂O，活泼氢已交换淬灭)', isSolvent: true });
  }
  hnmr.sort((a, b) => b.shiftPpm - a.shiftPpm);
  cnmr.sort((a, b) => b.shiftPpm - a.shiftPpm);

  const irPeaks = Array.from(irPeakMap.values()).sort((a, b) => b.wavenumber - a.wavenumber);

  // Synthesize smooth Lorentzian IR Transmittance curve (4000 -> 400 cm^-1)
  const curve: Array<{ cm1: number; transmittance: number }> = [];
  for (let cm1 = 4000; cm1 >= 400; cm1 -= 15) {
    let absorb = 0;
    for (const p of irPeaks) {
      const diff = (cm1 - p.wavenumber) / p.width;
      absorb += p.intensity / (1 + diff * diff);
    }
    const transmittance = Math.max(6, 98 * Math.exp(-1.35 * absorb));
    curve.push({ cm1, transmittance: Number(transmittance.toFixed(1)) });
  }

  return {
    ir: { peaks: irPeaks, curve },
    hnmr,
    hnmrCurve: synthesizeHnmrCurve(hnmr),
    cnmr,
    solvent,
    symmetrySource: useDiastereotopic ? 'diastereotopic-ocl' : 'wl-topology',
  };
}
