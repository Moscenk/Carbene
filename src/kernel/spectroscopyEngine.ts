/**
 * 纯离线有机波谱预测引擎（IR 红外光谱 + 1H NMR 核磁共振氢谱 + 13C NMR 碳谱）
 * 直接读取当前画布分子的 ChemGraph 拓扑结构，基于官能团特征频率与 Shoolery / Grant–Paul 加和规则
 * 实时计算峰位、裂分（n+1 帕斯卡三角多重峰）与洛伦兹展宽谱图。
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

export interface HnmrSignal {
  atomId: number;
  shiftPpm: number;
  protons: number;
  neighbors: number;
  multiplicity: 's' | 'd' | 't' | 'q' | 'quint' | 'm';
  jHz: number;
  environment: string;
}

export interface CnmrSignal {
  atomId: number;
  shiftPpm: number;
  environment: string;
}

export interface SpectroscopyResult {
  ir: IrSpectrumResult;
  hnmr: HnmrSignal[];
  cnmr: CnmrSignal[];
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

  // Find simple 5- and 6-membered conjugated cycles (BFS/DFS bounded depth)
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
          // Count double bonds along this cycle
          let doubleCount = 0;
          let heteroCount = 0;
          for (let i = 0; i < path.length; i++) {
            const u = path[i];
            const v = path[(i + 1) % path.length];
            if (edgeOrder(u, v) === 2) doubleCount += 1;
            const z = atomMap.get(u)?.atomic_num ?? 0;
            if (z === 7 || z === 8 || z === 16) heteroCount += 1;
          }
          if ((path.length === 6 && doubleCount >= 3) || (path.length === 5 && doubleCount >= 2 && heteroCount >= 1)) {
            for (const id of path) aromatic.add(id);
          }
          continue;
        }
        if (path.length >= 6) continue;
        if (n.to <= start) continue; // canonical cycle traversal
        if (visited.has(n.to) || !ringCandidate(n.to)) continue;
        const nextVisited = new Set(visited);
        nextVisited.add(n.to);
        stack.push({ path: [...path, n.to], visited: nextVisited });
      }
    }
  }
  return aromatic;
}

export function predictSpectroscopy(graph: ChemGraph): SpectroscopyResult {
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

  const hnmr: HnmrSignal[] = [];
  const cnmr: CnmrSignal[] = [];

  const aromaticAtoms = detectAromaticRingAtoms(graph, atomMap, adj);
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

  // Aromatic / Alkene C=C IR bands
  const nonAromaticDoubleCC = Array.from(hasDoubleCC).filter((id) => !aromaticAtoms.has(id));
  if (aromaticAtoms.size > 0) {
    addIrPeak({ wavenumber: 1600, intensity: 0.55, width: 18, assignment: '芳环骨架 C=C 伸缩', atomIds: Array.from(aromaticAtoms) });
    addIrPeak({ wavenumber: 1495, intensity: 0.58, width: 18, assignment: '芳环骨架 C=C 伸缩', atomIds: Array.from(aromaticAtoms) });
  }
  if (nonAromaticDoubleCC.length >= 2) {
    addIrPeak({ wavenumber: 1645, intensity: 0.45, width: 20, assignment: '烯烃 C=C 伸缩', atomIds: nonAromaticDoubleCC });
  }

  let addedSp3CH = false;
  let addedSp2CH = false;
  let addedSpCH = false;

  for (const a of graph.atoms) {
    const nbrs = adj.get(a.id) ?? [];
    const protons = totalProtons(a);
    // O-H / N-H IR + 1H NMR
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
      hnmr.push({
        atomId: a.id,
        shiftPpm: isCarboxylic ? 11.4 : isPhenolic ? 5.8 : 3.2,
        protons,
        neighbors: 0,
        multiplicity: 's',
        jHz: 0,
        environment: isCarboxylic ? '羧酸 –COOH (宽单峰)' : isPhenolic ? '酚羟基 Ar–OH (活泼氢)' : '醇羟基 –OH (活泼氢)',
      });
    } else if (a.atomic_num === 7 && protons > 0) {
      addIrPeak({
        wavenumber: 3360,
        intensity: 0.56,
        width: 55,
        assignment: '胺/酰胺 N–H 伸缩',
        atomIds: [a.id],
      });
      hnmr.push({
        atomId: a.id,
        shiftPpm: nbrs.some((n) => isCarbonylC.has(n.to)) ? 7.6 : 2.1,
        protons,
        neighbors: 0,
        multiplicity: 's',
        jHz: 0,
        environment: '氨基/酰胺 –NH',
      });
    }

    // Carbon: 13C NMR & C-H 1H NMR + C-H IR
    if (a.atomic_num === 6) {
      const hasDouble = nbrs.some((n) => n.order === 2);
      const hasTriple = nbrs.some((n) => n.order === 3);
      const isCO = isCarbonylC.has(a.id);
      const isAr = aromaticAtoms.has(a.id);

      // 13C chemical shift estimation (Grant-Paul inspired)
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
        cShift = isAr ? 128.5 : 126.0;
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
      cnmr.push({
        atomId: a.id,
        shiftPpm: Number(Math.min(220, Math.max(0, cShift)).toFixed(1)),
        environment: `${elementByNum(a.atomic_num).symbol}#${a.id} · ${cEnv}`,
      });

      // 1H NMR for protons on this carbon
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
          hShift = isAr ? 7.25 : 5.45;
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

        // Count vicinal protons on adjacent carbons for n+1 splitting
        const vicinalH = nbrs.reduce((sum, n) => {
          const nb = atomMap.get(n.to);
          if (!nb || nb.atomic_num !== 6) return sum;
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

        hnmr.push({
          atomId: a.id,
          shiftPpm: Number(Math.min(13, Math.max(0.2, hShift)).toFixed(2)),
          protons,
          neighbors: vicinalH,
          multiplicity,
          jHz: vicinalH > 0 ? (isCO ? 1.8 : 7.1) : 0,
          environment: `C#${a.id} · ${hEnv}`,
        });
      }
    }
  }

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
    hnmr: hnmr.sort((a, b) => b.shiftPpm - a.shiftPpm),
    cnmr: cnmr.sort((a, b) => b.shiftPpm - a.shiftPpm),
  };
}
