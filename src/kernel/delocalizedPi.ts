import type { AtomNode, BondEdge, ChemGraph } from './types';
import { classifyHuckelRings } from './bimolecularCoupling';

export interface AromaticRingVisual {
  atomIds: number[];
  bondIds: number[];
  size: number;
  piElectrons: number;
  formula: string;
  tooltip: string;
}

export interface AcyclicDelocalizedGroup {
  centerAtomId: number;
  atomIds: number[];
  bondIds: number[];
  centers: number;
  piElectrons: number;
  formula: string;
  tooltip: string;
}

export interface DelocalizedPiAnalysis {
  aromaticRings: AromaticRingVisual[];
  aromaticBondIds: Set<number>;
  acyclicGroups: AcyclicDelocalizedGroup[];
  acyclicBondMap: Map<number, AcyclicDelocalizedGroup>;
  bondTooltipMap: Map<number, string>;
}

const SUB_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];
const SUP_DIGITS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];

function toSub(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUB_DIGITS[Number(ch)] ?? ch)
    .join('');
}

function toSup(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUP_DIGITS[Number(ch)] ?? ch)
    .join('');
}

export function formatPiNotation(centers: number, piElectrons: number): string {
  return `Π${toSub(centers)}${toSup(piElectrons)}`;
}

/**
 * 基于真实 3D 原子坐标（pos_3d）检验环骨架的共平面性：
 * 使用 Newell 平面法向量计算环原子离面 RMS 距离（Å）及环内键二面角平均扭转角（°）。
 * 若无有效 3D 坐标（未优化或纯 2D 零坐标），返回 null，交由 2D 拓扑规则兜底。
 */
function evaluateRingPlanarity3D(
  atomIds: number[],
  atomMap: Map<number, AtomNode>
): { isPlanar: boolean; rmsAngstrom: number; meanDihedralDevDeg: number } | null {
  const n = atomIds.length;
  if (n < 3) return null;
  const pts: Array<[number, number, number]> = [];
  let maxSpan = 0;
  for (const id of atomIds) {
    const p = atomMap.get(id)?.pos_3d;
    if (!p || p.length < 3 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) {
      return null;
    }
    pts.push([p[0], p[1], p[2]]);
  }
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    if (d > maxSpan) maxSpan = d;
  }
  // 全零占位或退化坐标，不算有效 3D 构象
  if (maxSpan < 0.4) return null;

  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const p of pts) {
    cx += p[0];
    cy += p[1];
    cz += p[2];
  }
  cx /= n;
  cy /= n;
  cz /= n;

  // Newell 法向量
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < n; i++) {
    const cur = pts[i];
    const nxt = pts[(i + 1) % n];
    nx += (cur[1] - nxt[1]) * (cur[2] + nxt[2]);
    ny += (cur[2] - nxt[2]) * (cur[0] + nxt[0]);
    nz += (cur[0] - nxt[0]) * (cur[1] + nxt[1]);
  }
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-6) return null;
  nx /= nLen;
  ny /= nLen;
  nz /= nLen;

  let sumSq = 0;
  for (const p of pts) {
    const dist = (p[0] - cx) * nx + (p[1] - cy) * ny + (p[2] - cz) * nz;
    sumSq += dist * dist;
  }
  const rmsAngstrom = Math.sqrt(sumSq / n);

  // 计算相邻四原子的环内二面角偏离平面（0° 或 180°）的平均值
  let devSum = 0;
  let devCount = 0;
  if (n >= 4) {
    for (let i = 0; i < n; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % n];
      const p2 = pts[(i + 2) % n];
      const p3 = pts[(i + 3) % n];
      const b1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const b2 = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
      const b3 = [p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2]];
      const c1 = [
        b1[1] * b2[2] - b1[2] * b2[1],
        b1[2] * b2[0] - b1[0] * b2[2],
        b1[0] * b2[1] - b1[1] * b2[0],
      ];
      const c2 = [
        b2[1] * b3[2] - b2[2] * b3[1],
        b2[2] * b3[0] - b2[0] * b3[2],
        b2[0] * b3[1] - b2[1] * b3[0],
      ];
      const l1 = Math.hypot(c1[0], c1[1], c1[2]);
      const l2 = Math.hypot(c2[0], c2[1], c2[2]);
      if (l1 > 1e-5 && l2 > 1e-5) {
        const cosPhi = Math.max(-1, Math.min(1, (c1[0] * c2[0] + c1[1] * c2[1] + c1[2] * c2[2]) / (l1 * l2)));
        const phiDeg = (Math.acos(cosPhi) * 180) / Math.PI;
        const dev = Math.min(phiDeg, 180 - phiDeg);
        devSum += dev;
        devCount += 1;
      }
    }
  }
  const meanDihedralDevDeg = devCount > 0 ? devSum / devCount : 0;
  // 真实芳香环（含微皱 1,6-亚甲基[10]轮烯 RMS ~0.18 Å）离面 RMS <= 0.28 Å 且平均二面角扭转 <= 26°
  const isPlanar = rmsAngstrom <= 0.28 && meanDihedralDevDeg <= 26;
  return { isPlanar, rmsAngstrom, meanDihedralDevDeg };
}

/**
 * 通用大 π 键与芳香性离域体系分析器（纯图论，不硬编码具体分子）：
 * 1. 环状芳香性：复用 Hückel 4n+2 共轭环分类器，保留最小芳香环（自动去除已被较小芳环完全覆盖的稠环大外周，
 *    使萘/蒽/菲等稠环各自呈现独立纯虚线内环，而薁 10π 等无小芳环覆盖的体系仍完整保留）。
 * 2. 非环 / 多中心等价离域大 π 键：
 *    - 等价端基杂原子共轭（如 NO₂、O₃、RCOO⁻、CO₃²⁻、NO₃⁻、RSO₂⁻、ClO₂⁻、ClO₃⁻、PO₄³⁻、脒/胍正离子等）：
 *      同一中心原子同时以双键和单键连接多个同元素、同氢数的端基共轭原子（单键端带负电荷、自由基或与双键端等价的孤对供体）；
 *    - 烯丙基型共轭碳离子 / 自由基（CH₂=CH–CH₂⁺ / ⁻ / ·）。
 */
export function analyzeDelocalizedPiSystems(graph: ChemGraph): DelocalizedPiAnalysis {
  const atomMap = new Map<number, AtomNode>(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; bond: BondEdge }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    if (!atomMap.has(b.from) || !atomMap.has(b.to)) continue;
    adj.get(b.from)?.push({ to: b.to, bond: b });
    adj.get(b.to)?.push({ to: b.from, bond: b });
  }

  // 识别封闭三维多面体碳笼（如 C60/C70 等富勒烯家族：连通重原子 >= 20 且全部重原子度 >= 3、无边界 CH 原子）：
  // 富勒烯是曲率显著的三维球面笼体系，双键主要局域于 6-6 稠合边，2D 规范画法保留 Kekulé 双键而不画平面苯环虚线圆圈。
  const closedPolyhedralCageAtomIds = new Set<number>();
  {
    const heavyIds = graph.atoms.filter((a) => a.atomic_num !== 1).map((a) => a.id);
    const visited = new Set<number>();
    for (const seed of heavyIds) {
      if (visited.has(seed)) continue;
      const comp: number[] = [];
      const q = [seed];
      visited.add(seed);
      while (q.length > 0) {
        const cur = q.shift()!;
        comp.push(cur);
        for (const e of adj.get(cur) ?? []) {
          const nb = atomMap.get(e.to);
          if (nb && nb.atomic_num !== 1 && !visited.has(e.to)) {
            visited.add(e.to);
            q.push(e.to);
          }
        }
      }
      if (comp.length >= 20) {
        const allDeg3Plus = comp.every((id) => {
          const deg = (adj.get(id) ?? []).filter((e) => (atomMap.get(e.to)?.atomic_num ?? 0) > 1).length;
          return deg >= 3;
        });
        if (allDeg3Plus) {
          for (const id of comp) closedPolyhedralCageAtomIds.add(id);
        }
      }
    }
  }

  // 1. 环状芳香体系（Hückel 4n+2）
  const rawAromatic = classifyHuckelRings(graph)
    .filter((r) => r.classification === 'aromatic')
    .filter((r) => !r.atomIds.every((id) => closedPolyhedralCageAtomIds.has(id)))
    .sort((a, b) => a.size - b.size);

  const selectedRings: typeof rawAromatic = [];
  const coveredAtoms = new Set<number>();
  for (const ring of rawAromatic) {
    // 若该大环的所有原子已被更小的芳香环完全覆盖（如萘的 10 元外周已被两个 6 元环覆盖），则跳过大外周
    if (ring.size > 7 && ring.atomIds.every((id) => coveredAtoms.has(id))) {
      continue;
    }
    // 真实立体化学共平面性约束：
    // 1. 若分子已有真实 3D 构象（pos_3d），直接以 3D 离面 RMS 与二面角扭转判定共平面性：
    //    - 轮烯衍生物若通过桥联/炔键或空间修饰避开位阻并在 3D 中共平面，将正确判为芳香环；
    //    - 扭曲出平面的 [10] 轮烯或 3D 笼环将被直接排除。
    // 2. 若尚无 3D 坐标（纯 2D 绘制态），对 8–12 元单环轮烯回退到拓扑刚性检查（允许内部稠合键、1–2 原子桥联或 sp 炔键）。
    const planarity3D = evaluateRingPlanarity3D(ring.atomIds, atomMap);
    if (planarity3D) {
      if (ring.size >= 8 && ring.size <= 12) {
        if (!planarity3D.isPlanar) continue;
      } else if (planarity3D.rmsAngstrom > 0.45) {
        continue;
      }
    } else if (ring.size >= 8 && ring.size <= 12) {
      const ringAtomSet = new Set(ring.atomIds);
      const ringBondSet = new Set(ring.bondIds);
      let hasInternalChordOrBridge = false;
      let hasTripleBond = false;
      for (const b of graph.bonds) {
        if (ringBondSet.has(b.id)) {
          if (b.order === 3) hasTripleBond = true;
          continue;
        }
        // 连接同一环内两个原子的内部稠合键或桥联键（如薁的 5+7 共有键）
        if (ringAtomSet.has(b.from) && ringAtomSet.has(b.to)) {
          hasInternalChordOrBridge = true;
          break;
        }
      }
      // 也检查通过 1 个或 2 个桥原子（如 -CH2- / -O- / -CH=CH- / -CH2-CH2-）连接环内两个原子的刚性桥环体系
      if (!hasInternalChordOrBridge) {
        const ringContactAtoms = new Set<number>();
        for (const a of graph.atoms) {
          if (ringAtomSet.has(a.id) || a.atomic_num === 1) continue;
          let ringContacts = 0;
          for (const e of adj.get(a.id) ?? []) {
            if (ringAtomSet.has(e.to)) ringContacts += 1;
          }
          if (ringContacts >= 2) {
            hasInternalChordOrBridge = true;
            break;
          }
          if (ringContacts === 1) {
            ringContactAtoms.add(a.id);
          }
        }
        if (!hasInternalChordOrBridge && ringContactAtoms.size >= 2) {
          for (const b of graph.bonds) {
            if (ringContactAtoms.has(b.from) && ringContactAtoms.has(b.to)) {
              // 两个各自连向环内不同原子的外部重原子成键，构成 2 原子跨环桥
              const cFrom = (adj.get(b.from) ?? []).find((e) => ringAtomSet.has(e.to))?.to;
              const cTo = (adj.get(b.to) ?? []).find((e) => ringAtomSet.has(e.to))?.to;
              if (cFrom !== undefined && cTo !== undefined && cFrom !== cTo) {
                hasInternalChordOrBridge = true;
                break;
              }
            }
          }
        }
      }
      if (!hasInternalChordOrBridge && !hasTripleBond) {
        continue;
      }
    }
    selectedRings.push(ring);
    for (const id of ring.atomIds) coveredAtoms.add(id);
  }

  const aromaticBondIds = new Set<number>();
  const bondTooltipMap = new Map<number, string>();
  const aromaticRings: AromaticRingVisual[] = selectedRings.map((r) => {
    const formula = formatPiNotation(r.size, r.piElectrons);
    const tooltip = `${formula} 芳香环（${r.size} 中心 ${r.piElectrons} 电子）`;
    for (const bid of r.bondIds) {
      aromaticBondIds.add(bid);
      if (!bondTooltipMap.has(bid)) {
        bondTooltipMap.set(bid, tooltip);
      }
    }
    return {
      atomIds: r.atomIds,
      bondIds: r.bondIds,
      size: r.size,
      piElectrons: r.piElectrons,
      formula,
      tooltip,
    };
  });

  // 2. 非环 / 多中心等价离域大 π 键
  const acyclicGroups: AcyclicDelocalizedGroup[] = [];
  const acyclicBondMap = new Map<number, AcyclicDelocalizedGroup>();

  const countTotalH = (atom: AtomNode): number => {
    const explicitH = (adj.get(atom.id) ?? []).filter(
      (e) => atomMap.get(e.to)?.atomic_num === 1
    ).length;
    return (atom.implicit_h ?? 0) + explicitH;
  };

  const countHeavyDegree = (atomId: number): number =>
    (adj.get(atomId) ?? []).filter((e) => (atomMap.get(e.to)?.atomic_num ?? 0) > 1).length;

  for (const center of graph.atoms) {
    if (center.atomic_num === 1) continue;
    const edges = (adj.get(center.id) ?? []).filter(
      (e) => !aromaticBondIds.has(e.bond.id) && (atomMap.get(e.to)?.atomic_num ?? 0) > 1
    );
    if (edges.length < 2) continue;
    // 跳过三键中心（非平面等价双/单共振）
    if (edges.some((e) => e.bond.order === 3)) continue;

    // 2a. 等价端基杂原子共轭（按 atomic_num + totalH 分桶）
    const terminalBuckets = new Map<
      string,
      {
        atomicNum: number;
        doubles: Array<{ atom: AtomNode; bond: BondEdge }>;
        singles: Array<{ atom: AtomNode; bond: BondEdge }>;
      }
    >();

    for (const e of edges) {
      if (e.bond.order !== 1 && e.bond.order !== 2) continue;
      const nb = atomMap.get(e.to);
      if (!nb) continue;
      // 仅针对端基杂原子（O=8, N=7, S=16, Se=34）
      if (nb.atomic_num !== 8 && nb.atomic_num !== 7 && nb.atomic_num !== 16 && nb.atomic_num !== 34) {
        continue;
      }
      if (countHeavyDegree(nb.id) !== 1) continue;
      const totalH = countTotalH(nb);
      const bucketKey = `${nb.atomic_num}:${totalH}`;
      let bucket = terminalBuckets.get(bucketKey);
      if (!bucket) {
        bucket = { atomicNum: nb.atomic_num, doubles: [], singles: [] };
        terminalBuckets.set(bucketKey, bucket);
      }
      if (e.bond.order === 2) {
        bucket.doubles.push({ atom: nb, bond: e.bond });
      } else {
        // 单键端须具备离域条件：负电荷、自由基，或作为中性孤对供体与带正电双键端（如胍/脒正离子）等价
        const isDelocSingle =
          nb.formal_charge < 0 ||
          (nb.radical_electrons ?? 0) > 0 ||
          (nb.atomic_num === 7 && nb.formal_charge === 0);
        if (isDelocSingle) {
          bucket.singles.push({ atom: nb, bond: e.bond });
        }
      }
    }

    let matchedCenter = false;
    for (const bucket of terminalBuckets.values()) {
      if (bucket.doubles.length === 0 || bucket.singles.length === 0) continue;
      // 若为中性 N 单键端，要求双键端带正电荷（如脒/胍正离子 C(=NH₂⁺)–NH₂），避免误把普通酰胺当作完全对称大 π 键
      if (
        bucket.atomicNum === 7 &&
        bucket.singles.every((s) => s.atom.formal_charge === 0 && (s.atom.radical_electrons ?? 0) === 0) &&
        !bucket.doubles.some((d) => d.atom.formal_charge > 0)
      ) {
        continue;
      }

      const members = [...bucket.doubles, ...bucket.singles];
      const centers = 1 + members.length;
      // 垂直平面 p 轨道 π 电子数：每条双键贡献 2e，每个等价单键杂原子端贡献 2e（一对孤对电子入离域 π 系）
      const piElectrons = bucket.doubles.length * 2 + bucket.singles.length * 2;
      const formula = formatPiNotation(centers, piElectrons);
      const tooltip = `${formula} 离域大π键（${centers} 中心 ${piElectrons} 电子）`;
      const group: AcyclicDelocalizedGroup = {
        centerAtomId: center.id,
        atomIds: [center.id, ...members.map((m) => m.atom.id)],
        bondIds: members.map((m) => m.bond.id),
        centers,
        piElectrons,
        formula,
        tooltip,
      };
      acyclicGroups.push(group);
      for (const bid of group.bondIds) {
        acyclicBondMap.set(bid, group);
        bondTooltipMap.set(bid, tooltip);
      }
      matchedCenter = true;
    }

    // 2b. 烯丙基型共轭碳离子 / 自由基（C=C–C⁺ / ⁻ / ·）
    if (!matchedCenter && center.atomic_num === 6 && center.formal_charge === 0) {
      const doubleC = edges.filter(
        (e) =>
          e.bond.order === 2 &&
          atomMap.get(e.to)?.atomic_num === 6 &&
          !acyclicBondMap.has(e.bond.id)
      );
      const activeSingleC = edges.filter((e) => {
        if (e.bond.order !== 1 || acyclicBondMap.has(e.bond.id)) return false;
        const nb = atomMap.get(e.to);
        if (!nb || nb.atomic_num !== 6) return false;
        return nb.formal_charge === 1 || nb.formal_charge === -1 || (nb.radical_electrons ?? 0) > 0;
      });
      if (doubleC.length === 1 && activeSingleC.length === 1) {
        const dEdge = doubleC[0];
        const sEdge = activeSingleC[0];
        const sAtom = atomMap.get(sEdge.to)!;
        const extraPi = sAtom.formal_charge === -1 ? 2 : (sAtom.radical_electrons ?? 0) > 0 ? 1 : 0;
        const piElectrons = 2 + extraPi;
        const formula = formatPiNotation(3, piElectrons);
        const tooltip =
          extraPi === 1
            ? `${formula} 烯丙基自由基离域大π键（3 中心 3 电子，SOMO 节面在中心碳，自旋定域于两端碳）`
            : `${formula} 烯丙基离域大π键（3 中心 ${piElectrons} 电子）`;
        const group: AcyclicDelocalizedGroup = {
          centerAtomId: center.id,
          atomIds: [center.id, dEdge.to, sEdge.to],
          bondIds: [dEdge.bond.id, sEdge.bond.id],
          centers: 3,
          piElectrons,
          formula,
          tooltip,
        };
        acyclicGroups.push(group);
        for (const bid of group.bondIds) {
          acyclicBondMap.set(bid, group);
          bondTooltipMap.set(bid, tooltip);
        }
      }
    }
  }

  return {
    aromaticRings,
    aromaticBondIds,
    acyclicGroups,
    acyclicBondMap,
    bondTooltipMap,
  };
}
