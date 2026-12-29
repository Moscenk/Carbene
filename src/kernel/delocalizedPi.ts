import type { AtomNode, BondEdge, ChemGraph, CustomPiSystem } from './types';
import { classifyHuckelRings } from './bimolecularCoupling';
import { isCovalentStructuralBond } from './localKernel';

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
  /** 承载形式电荷/自旋的共振位点原子 ID（如 Wheland 5 中心阳离子的邻/对/邻 3 碳、羧酸根的 2 端基氧） */
  chargeAtomIds?: number[];
  /** 若该离域片段完整落在单个 5–8 元环内（如 Wheland σ-络合物），记录该环顶点序列以绘制平滑环内圆弧 */
  ringAtomIds?: number[];
  /** 沿共轭链从一端到另一端的有序原子 ID（用于计算环内圆弧起止角） */
  orderedAtomIds?: number[];
  /** 是否为对称线性累积三原子体系（如叠氮根 N₃⁻：[N⁻]=[N⁺]=[N⁻]） */
  isLinearCumulene?: boolean;
  /** 正交等价离域 π 体系数量（如叠氮根 N₃⁻ 含 2 套正交 Π₃⁴，记作 2Π₃⁴） */
  orthogonalPiCount?: number;
  bondIds: number[];
  centers: number;
  piElectrons: number;
  formula: string;
  tooltip: string;
}

export interface ClarMigrationArrow {
  /** 迁移六隅体经过的有序环顶点列表（首环为实线 Clar 圆圈所在环，后续为依次迁移指向的目标环） */
  ringAtomSeq: number[][];
  tooltip: string;
}

export interface OpenShellClarInfo {
  /** 开壳双自由基 / 多自由基的主要自旋未配对位点原子 ID */
  radicalAtomIds: number[];
  /** 未配对电子数（2 = 双自由基, 4 = 四自由基） */
  unpairedElectrons: number;
  /** 闭壳 Kekulé 共振式的最大 Clar 六隅体数 */
  closedShellSextets: number;
  /** 开壳自由基共振式的最大 Clar 六隅体数 */
  openShellSextets: number;
  /** 开壳带来的芳香六隅体增量 ΔC = openShellSextets - closedShellSextets */
  sextetGain: number;
  category: 'chichibabin' | 'acene' | 'perylene-extended' | 'pah-diradicaloid';
  label: string;
  tooltip: string;
}

export interface PiFormulaTerm {
  count: number;
  centers: number;
  piElectrons: number;
}

export interface PiSystemLabelSpec {
  id: string;
  placement: 'inside-ring' | 'below-system';
  centers: number;
  piElectrons: number;
  /** 合并汇总表达式项（按 centers 降序、piElectrons 降序排列；同类合并为 count·Πₘⁿ） */
  terms?: PiFormulaTerm[];
  atomIds: number[];
  bondIds: number[];
  /** 当 placement === 'inside-ring' 时，用于计算圆心/最大凸瓣中心的环顶点序 */
  ringAtomIds?: number[];
  /** 是否为非环/部分环离域体系（影响默认偏移与提示语） */
  isAcyclic?: boolean;
  formula: string;
  tooltip: string;
}

export interface DelocalizedPiAnalysis {
  aromaticRings: AromaticRingVisual[];
  aromaticBondIds: Set<number>;
  /** 稠环芳烃按 Clar π-六隅体规则求解后的剩余局域单/双键覆盖表（保证与 Clar 圆圈严格自洽） */
  clarBondOrderOverrides: Map<number, 1 | 2>;
  /** Clar 多解情形下的迁移六隅体虚线箭头（如萘、蒽、并四苯、晕苯、六螺烯等） */
  clarMigrationArrows: ClarMigrationArrow[];
  /** Clar 规则预言的开壳双自由基 / 多自由基多环芳烃信息（齐齐巴宾烃、并七/八/十五苯、延伸苝等） */
  openShellClar?: OpenShellClarInfo | null;
  acyclicGroups: AcyclicDelocalizedGroup[];
  acyclicBondMap: Map<number, AcyclicDelocalizedGroup>;
  bondTooltipMap: Map<number, string>;
  /** 方案一：按「整个连通共轭体系」统一口径生成的 Πₘⁿ 标注列表（单环/单外周圈内，多环 Clar 与非环正下方，零隐藏阈值） */
  piSystemLabels: PiSystemLabelSpec[];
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

export function formatPiTerms(terms: PiFormulaTerm[]): string {
  return terms
    .map((t) => `${t.count > 1 ? String(t.count) : ''}${formatPiNotation(t.centers, t.piElectrons)}`)
    .join(' + ');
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
interface PiCacheEntry {
  key: string;
  result: DelocalizedPiAnalysis;
}
const DELOC_PI_CACHE = new WeakMap<ChemGraph, PiCacheEntry>();

function delocPiCacheKey(graph: ChemGraph): string {
  const atoms = graph.atoms;
  const n = atoms.length;
  const m = graph.bonds.length;
  const a0 = atoms[0];
  const aN = atoms[n - 1];
  const posSig = a0 && aN
    ? `${a0.pos_2d[0].toFixed(1)},${a0.pos_2d[1].toFixed(1)}|${aN.pos_2d[0].toFixed(1)},${aN.pos_2d[1].toFixed(1)}`
    : '';
  return `${graph.revision ?? 0}|${n}|${m}|${graph.custom_pi_systems?.length ?? 0}|${posSig}`;
}

export function analyzeDelocalizedPiSystems(graph: ChemGraph): DelocalizedPiAnalysis {
  const cacheKey = delocPiCacheKey(graph);
  const cached = DELOC_PI_CACHE.get(graph);
  if (cached && cached.key === cacheKey) {
    return cached.result;
  }
  const result = analyzeDelocalizedPiSystemsUncached(graph);
  DELOC_PI_CACHE.set(graph, { key: cacheKey, result });
  return result;
}

function analyzeDelocalizedPiSystemsUncached(graph: ChemGraph): DelocalizedPiAnalysis {
  const atomMap = new Map<number, AtomNode>(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; bond: BondEdge }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    if (!atomMap.has(b.from) || !atomMap.has(b.to)) continue;
    adj.get(b.from)?.push({ to: b.to, bond: b });
    adj.get(b.to)?.push({ to: b.from, bond: b });
  }

  // 识别封闭三维多面体碳笼（如 C60/C70 等富勒烯家族：连通重原子 >= 20 且全部重原子度 >= 3、无边界 CH 原子）：
  // 富勒烯是曲率显著的三维球面笼体系，双键主要局域于 6-6 稠合边，2D 规范画法保留 Kekulé 双键而不画平面苯环圆圈。
  const hasFiveMemberedRingInComp = (compSet: Set<number>): boolean => {
    for (const start of compSet) {
      const n1s = (adj.get(start) ?? []).filter((e) => compSet.has(e.to));
      for (const e1 of n1s) {
        for (const e2 of adj.get(e1.to) ?? []) {
          if (e2.to === start || !compSet.has(e2.to)) continue;
          for (const e3 of adj.get(e2.to) ?? []) {
            if (e3.to === e1.to || e3.to === start || !compSet.has(e3.to)) continue;
            for (const e4 of adj.get(e3.to) ?? []) {
              if (e4.to === e2.to || e4.to === e1.to || e4.to === start || !compSet.has(e4.to)) continue;
              if ((adj.get(e4.to) ?? []).some((e5) => e5.to === start)) {
                return true;
              }
            }
          }
        }
      }
    }
    return false;
  };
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

  // 1. 环状芳香体系（Glidewell–Lloyd 1984：Hückel 4n+2 + 三重激发态 T₁ Baird 4n 芳香环 + 非 Kekulé 稠环 sp² π 自由基环）
  const countTotalHLocal = (atom: AtomNode): number => {
    const explicitH = (adj.get(atom.id) ?? []).filter(
      (e) => atomMap.get(e.to)?.atomic_num === 1
    ).length;
    return (atom.implicit_h ?? 0) + explicitH;
  };
  const allHuckelRings = classifyHuckelRings(graph);
  const aromaticAtomSets = allHuckelRings
    .filter((r) => r.classification === 'aromatic')
    .map((r) => new Set(r.atomIds));
  const isFusedSp2RadicalSixRing = (r: (typeof allHuckelRings)[number]): boolean => {
    if (r.size !== 6) return false;
    let hasRad = false;
    for (const id of r.atomIds) {
      const a = atomMap.get(id);
      if (!a || a.atomic_num !== 6 || a.formal_charge !== 0) return false;
      const rad = a.radical_electrons ?? 0;
      if (rad > 1) return false;
      if (rad === 1) hasRad = true;
      const heavyDeg = (adj.get(id) ?? []).filter((e) => (atomMap.get(e.to)?.atomic_num ?? 0) > 1).length;
      if (heavyDeg + countTotalHLocal(a) !== 3) return false;
    }
    if (!hasRad) return false;
    // Must fuse with at least one Hückel aromatic ring (shares >= 2 atoms)
    return aromaticAtomSets.some((aSet) => {
      let shared = 0;
      for (const id of r.atomIds) {
        if (aSet.has(id)) shared += 1;
      }
      return shared >= 2;
    });
  };
  const rawAromatic = allHuckelRings
    .filter((r) => {
      if (r.classification === 'aromatic') return true;
      // Baird 三重态芳香性 (T₁)：仅当 4n 环内显式含有未成对自由基电子时才纳入候选
      if (r.classification === 'antiaromatic' && (r.size === 4 || r.size === 8)) {
        const radCount = r.atomIds.reduce((s, id) => s + (atomMap.get(id)?.radical_electrons ?? 0), 0);
        if (radCount >= 2) return true;
      }
      if (isFusedSp2RadicalSixRing(r)) return true;
      return false;
    })
    .filter((r) => !r.atomIds.every((id) => closedPolyhedralCageAtomIds.has(id)))
    .sort((a, b) => a.size - b.size);

  const selectedRings: typeof rawAromatic = [];
  const coveredAtoms = new Set<number>();
  for (const ring of rawAromatic) {
    // 若该大环的所有原子已被更小的芳香环完全覆盖（如萘的 10 元外周已被两个 6 元环覆盖），则跳过大外周
    if (ring.size > 7 && ring.atomIds.every((id) => coveredAtoms.has(id))) {
      continue;
    }
    const planarity3D = evaluateRingPlanarity3D(ring.atomIds, atomMap);
    if (planarity3D) {
      if (ring.size >= 8 && ring.size <= 12) { if (!planarity3D.isPlanar) continue; }
      else if (planarity3D.rmsAngstrom > (ring.size >= 14 ? 0.55 : 0.45)) continue;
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

  // 1b. 稠环芳烃 Clar π-六隅体规则（最大化互不共享原子的 6 元芳环圆圈数，且剩余 1π 原子存在完整 Kekulé 完美匹配）
  const contributesOnePi = (atom: AtomNode | undefined): boolean => {
    if (!atom) return false;
    if (atom.atomic_num === 6) {
      if (atom.formal_charge !== 0) return false;
      const rad = atom.radical_electrons ?? 0;
      if (rad === 0) return true;
      if (rad === 1) {
        const heavyDeg = (adj.get(atom.id) ?? []).filter((e) => (atomMap.get(e.to)?.atomic_num ?? 0) > 1).length;
        return heavyDeg + countTotalHLocal(atom) === 3;
      }
      return false;
    }
    if (atom.atomic_num === 7) {
      const heavyDeg = (adj.get(atom.id) ?? []).filter((e) => (atomMap.get(e.to)?.atomic_num ?? 0) > 1).length;
      const totH = countTotalHLocal(atom);
      // 吡啶型 =N- (deg=2, H=0, q=0) 或吡啶鎓 =NH+- 贡献 1π；吡咯型 -NH- (deg=2, H=1) / -NR- (deg=3, q=0) 贡献 2π 孤对
      if (atom.formal_charge === 0) return heavyDeg === 2 && totH === 0;
      return atom.formal_charge === 1 && heavyDeg + totH === 3;
    }
    if (atom.atomic_num === 15) {
      const heavyDeg = (adj.get(atom.id) ?? []).filter((e) => (atomMap.get(e.to)?.atomic_num ?? 0) > 1).length;
      return atom.formal_charge === 0 && heavyDeg === 2 && countTotalHLocal(atom) === 0;
    }
    return false;
  };

  /** 在无向子图上求解完美匹配（先剥离度为 1 的强制边，再对余图回溯），返回匹配边 ID 集合或 null */
  const findPerfectMatching = (
    vertexIds: number[],
    edgeList: Array<{ id: number; u: number; v: number }>
  ): Set<number> | null => {
    if (vertexIds.length === 0) return new Set<number>();
    if (vertexIds.length % 2 !== 0) return null;
    const vSet = new Set(vertexIds);
    const localAdj = new Map<number, Array<{ to: number; bondId: number }>>();
    for (const v of vertexIds) localAdj.set(v, []);
    for (const e of edgeList) {
      if (vSet.has(e.u) && vSet.has(e.v)) {
        localAdj.get(e.u)!.push({ to: e.v, bondId: e.id });
        localAdj.get(e.v)!.push({ to: e.u, bondId: e.id });
      }
    }
    const matched = new Set<number>();
    const chosenBonds = new Set<number>();
    const solve = (): boolean => {
      // 反复剥离度 0（无解）或度 1（唯一强制匹配）顶点
      const forced: Array<[number, number, number]> = [];
      let changed = true;
      while (changed) {
        changed = false;
        for (const v of vertexIds) {
          if (matched.has(v)) continue;
          let avail: { to: number; bondId: number } | null = null;
          let cnt = 0;
          for (const e of localAdj.get(v)!) {
            if (!matched.has(e.to)) {
              avail = e;
              cnt += 1;
              if (cnt > 1) break;
            }
          }
          if (cnt === 0) {
            for (const [a, b, bid] of forced) {
              matched.delete(a);
              matched.delete(b);
              chosenBonds.delete(bid);
            }
            return false;
          }
          if (cnt === 1 && avail) {
            matched.add(v);
            matched.add(avail.to);
            chosenBonds.add(avail.bondId);
            forced.push([v, avail.to, avail.bondId]);
            changed = true;
          }
        }
      }
      // 选剩余度最小顶点分支
      let pick = -1;
      let minDeg = Infinity;
      for (const v of vertexIds) {
        if (matched.has(v)) continue;
        let deg = 0;
        for (const e of localAdj.get(v)!) {
          if (!matched.has(e.to)) deg += 1;
        }
        if (deg < minDeg) {
          minDeg = deg;
          pick = v;
        }
      }
      if (pick === -1) return true;
      for (const e of localAdj.get(pick)!) {
        if (matched.has(e.to)) continue;
        matched.add(pick);
        matched.add(e.to);
        chosenBonds.add(e.bondId);
        if (solve()) return true;
        matched.delete(pick);
        matched.delete(e.to);
        chosenBonds.delete(e.bondId);
      }
      for (const [a, b, bid] of forced) {
        matched.delete(a);
        matched.delete(b);
        chosenBonds.delete(bid);
      }
      return false;
    };
    return solve() ? chosenBonds : null;
  };

  /**
   * 二分图最大匹配（Kuhn 增广路，O(V·E)），用于快速精确求解苯系多环芳烃在给定 Clar 六隅体集合后
   * 剩余顶点的最小未配对电子（自由基）数与具体自由基位点。
   */
  const findBipartiteMaxMatching = (
    vertexIds: number[],
    edges: Array<{ id: number; u: number; v: number }>
  ): { matchedBonds: Set<number>; unmatched: number[] } | null => {
    const vSet = new Set(vertexIds);
    const localAdj = new Map<number, Array<{ to: number; bondId: number }>>();
    for (const v of vertexIds) localAdj.set(v, []);
    for (const e of edges) {
      if (vSet.has(e.u) && vSet.has(e.v)) {
        localAdj.get(e.u)!.push({ to: e.v, bondId: e.id });
        localAdj.get(e.v)!.push({ to: e.u, bondId: e.id });
      }
    }
    const color = new Map<number, 0 | 1>();
    for (const start of vertexIds) {
      if (color.has(start)) continue;
      color.set(start, 0);
      const q = [start];
      while (q.length > 0) {
        const cur = q.shift()!;
        const c = color.get(cur)!;
        const nc: 0 | 1 = c === 0 ? 1 : 0;
        for (const e of localAdj.get(cur)!) {
          const prev = color.get(e.to);
          if (prev === undefined) {
            color.set(e.to, nc);
            q.push(e.to);
          } else if (prev === c) {
            return null; // 非二分图
          }
        }
      }
    }
    const leftVerts = vertexIds.filter((v) => color.get(v) === 0);
    const matchRight = new Map<number, { u: number; bondId: number }>();
    const matchLeft = new Map<number, { v: number; bondId: number }>();
    const augment = (u: number, seen: Set<number>): boolean => {
      for (const e of localAdj.get(u)!) {
        if (seen.has(e.to)) continue;
        seen.add(e.to);
        const cur = matchRight.get(e.to);
        if (!cur || augment(cur.u, seen)) {
          matchRight.set(e.to, { u, bondId: e.bondId });
          matchLeft.set(u, { v: e.to, bondId: e.bondId });
          return true;
        }
      }
      return false;
    };
    for (const u of leftVerts) {
      augment(u, new Set());
    }
    const matchedBonds = new Set<number>();
    for (const m of matchLeft.values()) matchedBonds.add(m.bondId);
    const unmatched = vertexIds.filter((v) => !matchLeft.has(v) && !matchRight.has(v));
    return { matchedBonds, unmatched };
  };

  // 将 selectedRings 按共享原子划分为稠环连通分量
  const clarBondOrderOverrides = new Map<number, 1 | 2>();
  const macroLocalizedBondIds = new Set<number>();
  const clarMigrationArrows: ClarMigrationArrow[] = [];
  let openShellClar: OpenShellClarInfo | null = null;
  const finalSelectedRings: typeof selectedRings = [];
  const ringVisited = new Array<boolean>(selectedRings.length).fill(false);

  for (let ri = 0; ri < selectedRings.length; ri++) {
    if (ringVisited[ri]) continue;
    const compIdx: number[] = [ri];
    ringVisited[ri] = true;
    for (let q = 0; q < compIdx.length; q++) {
      const aSet = new Set(selectedRings[compIdx[q]].atomIds);
      for (let rj = 0; rj < selectedRings.length; rj++) {
        if (ringVisited[rj]) continue;
        if (selectedRings[rj].atomIds.some((id) => aSet.has(id))) {
          ringVisited[rj] = true;
          compIdx.push(rj);
        }
      }
    }

    if (compIdx.length === 1) {
      finalSelectedRings.push(selectedRings[compIdx[0]]);
      continue;
    }

    const compRings = compIdx.map((idx) => selectedRings[idx]);
    const compAtomSet = new Set<number>(), compBondIdSet = new Set<number>();
    const atomRingFreq = new Map<number, number>();
    for (const r of compRings) {
      for (const aid of r.atomIds) { compAtomSet.add(aid); atomRingFreq.set(aid, (atomRingFreq.get(aid) ?? 0) + 1); }
      for (const bid of r.bondIds) compBondIdSet.add(bid);
    }
    // 大环芳香体系（如卟啉/二氢卟酚/酞菁）将相邻共轭五元环并入残余匹配域，保证外侧 C_β=C_β 键级对称归一
    const macroRingsInComp = compRings.filter((r) => r.size >= 12 && r.classification === 'aromatic');
    if (macroRingsInComp.length > 0) {
      for (const mr of macroRingsInComp) {
        const mrSet = new Set(mr.atomIds);
        for (const hr of allHuckelRings) {
          if (hr.size !== 5) continue;
          if (hr.atomIds.filter((id) => mrSet.has(id)).length < 2) continue;
          for (const aid of hr.atomIds) { compAtomSet.add(aid); atomRingFreq.set(aid, (atomRingFreq.get(aid) ?? 0) + 1); }
          for (const bid of hr.bondIds) compBondIdSet.add(bid);
        }
      }
    }
    const compOnePiAtoms = Array.from(compAtomSet).filter((id) => contributesOnePi(atomMap.get(id)));
    const compEdges: Array<{ id: number; u: number; v: number }> = [];
    for (const b of graph.bonds) { if (compBondIdSet.has(b.id) && compAtomSet.has(b.from) && compAtomSet.has(b.to)) compEdges.push({ id: b.id, u: b.from, v: b.to }); }
    const ringStabScore = (r: (typeof compRings)[number]): number => {
      if (r.size >= 12 && r.piElectrons >= 14) return 120;
      const atoms = r.atomIds.map((id) => atomMap.get(id)).filter((x): x is AtomNode => Boolean(x));
      if (r.size === 6) return atoms.every((a) => a.atomic_num === 6) ? 100 : (atoms.some((a) => a.atomic_num === 5) && atoms.some((a) => a.atomic_num === 7)) ? 75 : 90;
      if (r.size === 5) return (atoms.every((a) => a.atomic_num === 6) || atoms.some((a) => a.atomic_num === 7)) ? 65 : atoms.some((a) => a.atomic_num === 16 || a.atomic_num === 34) ? 55 : atoms.some((a) => a.atomic_num === 8) ? 45 : 50;
      return (r.size === 3 || r.size === 7) && atoms.every((a) => a.atomic_num === 6) ? 50 : 30;
    };
    const candidatesAll = compRings
      .filter(
        (r) =>
          r.size >= 3 &&
          (r.classification === 'aromatic' ||
            (r.classification === 'antiaromatic' && (r.size === 4 || r.size === 8)) ||
            isFusedSp2RadicalSixRing(r))
      )
      .map((r) => ({
        ring: r,
        atomSet: new Set(r.atomIds),
        stabScore: ringStabScore(r),
        outerScore: r.atomIds.filter((id) => (atomRingFreq.get(id) ?? 0) === 1).length,
      }))
      .sort((a, b) => b.stabScore - a.stabScore || b.outerScore - a.outerScore);
    const macroAtoms = new Set<number>();
    for (const c of candidatesAll) if (c.ring.size >= 12 && c.ring.classification === 'aromatic') for (const id of c.ring.atomIds) macroAtoms.add(id);
    const candidates = macroAtoms.size > 0 ? candidatesAll.filter((c) => c.ring.size >= 12 || !c.ring.atomIds.some((id) => macroAtoms.has(id))) : candidatesAll;

    if (candidates.length === 0) {
      for (const r of compRings) finalSelectedRings.push(r);
      continue;
    }

    // 预计算每个非六隅体边所属 6 元环 / 4-5 元环标记（供 EzReson 规则 2 / 3 排序）
    const edgeIn6Ring = new Set<number>();
    const edgeIn4or5Ring = new Set<number>();
    for (const r of compRings) {
      if (r.size === 6) for (const bid of r.bondIds) edgeIn6Ring.add(bid);
      else if (r.size === 4 || r.size === 5) for (const bid of r.bondIds) edgeIn4or5Ring.add(bid);
    }

    // 枚举所有达到最大广义 Clar 覆盖数的合法解（EzReson 规则 1–3 + 多解迁移箭头）
    interface ClarSolution {
      indices: number[];
      matching: Set<number>;
      stabScore: number;
      outerScore: number;
      dblIn6Score: number;
      dblIn45Penalty: number;
    }
    let maxClarCount = 0;
    let bestStabScore = -1;
    let allMaxSolutions: ClarSolution[] = [];
    let searchBudget = 8192;
    const usedAtoms = new Set<number>();
    const currentIndices: number[] = [];

    const scoreMatchingEzReson = (matching: Set<number>) => {
      let dblIn6Score = 0;
      let dblIn45Penalty = 0;
      for (const bid of matching) {
        if (edgeIn6Ring.has(bid)) dblIn6Score += 1;
        if (edgeIn4or5Ring.has(bid)) dblIn45Penalty += 1;
      }
      return { dblIn6Score, dblIn45Penalty };
    };

    const searchClarAll = (idx: number, curStab: number, curOuter: number) => {
      if (searchBudget <= 0) return;
      searchBudget -= 1;

      const remainingPossible = candidates.length - idx;
      if (currentIndices.length + remainingPossible < maxClarCount) return;

      if (idx === candidates.length) {
        if (currentIndices.length === 0 || currentIndices.length < maxClarCount) return;
        const remVertices = compOnePiAtoms.filter((id) => !usedAtoms.has(id));
        const matching = findPerfectMatching(remVertices, compEdges);
        if (!matching) return;
        const { dblIn6Score, dblIn45Penalty } = scoreMatchingEzReson(matching);
        if (
          currentIndices.length > maxClarCount ||
          (currentIndices.length === maxClarCount && curStab > bestStabScore)
        ) {
          maxClarCount = currentIndices.length;
          bestStabScore = curStab;
          allMaxSolutions = [
            { indices: [...currentIndices], matching, stabScore: curStab, outerScore: curOuter, dblIn6Score, dblIn45Penalty },
          ];
        } else if (
          currentIndices.length === maxClarCount &&
          curStab === bestStabScore &&
          allMaxSolutions.length < 64
        ) {
          allMaxSolutions.push({
            indices: [...currentIndices],
            matching,
            stabScore: curStab,
            outerScore: curOuter,
            dblIn6Score,
            dblIn45Penalty,
          });
        }
        return;
      }

      const cand = candidates[idx];
      let disjoint = true;
      for (const aid of cand.atomSet) {
        if (usedAtoms.has(aid)) {
          disjoint = false;
          break;
        }
      }
      if (disjoint) {
        for (const aid of cand.atomSet) usedAtoms.add(aid);
        currentIndices.push(idx);
        searchClarAll(idx + 1, curStab + cand.stabScore, curOuter + cand.outerScore);
        currentIndices.pop();
        for (const aid of cand.atomSet) usedAtoms.delete(aid);
      }
      searchClarAll(idx + 1, curStab, curOuter);
    };

    searchClarAll(0, 0, 0);

    // 若闭壳 Kekulé 完美匹配无解（如非 Kekulé 拓扑受挫体系：三角烯 Triangulene / Clar 高脚杯）：
    // 按开壳层 Clar 规则（最大顶点不相交六隅体 + 二分图最大匹配 → 最小未配对自由基位点）求解
    if (allMaxSolutions.length === 0) {
      let bestFrustrated: {
        indices: number[];
        matching: Set<number>;
        unmatched: number[];
        stabScore: number;
        outerRadCount: number;
        radDistSum: number;
      } | null = null;
      let fBudget = 4096;
      const fUsed = new Set<number>();
      const fCurr: number[] = [];
      const searchFrustrated = (idx: number, curStab: number) => {
        if (fBudget <= 0) return;
        fBudget -= 1;
        if (idx === candidates.length) {
          if (fCurr.length === 0) return;
          const remVertices = compOnePiAtoms.filter((id) => !fUsed.has(id));
          const bm = findBipartiteMaxMatching(remVertices, compEdges);
          if (!bm) return;
          const outerRadCount = bm.unmatched.filter((id) => (atomRingFreq.get(id) ?? 0) === 1).length;
          let radDistSum = 0;
          for (let i = 0; i < bm.unmatched.length; i++) {
            const p1 = atomMap.get(bm.unmatched[i])?.pos_2d;
            if (!p1) continue;
            for (let j = i + 1; j < bm.unmatched.length; j++) {
              const p2 = atomMap.get(bm.unmatched[j])?.pos_2d;
              if (p2) radDistSum += Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
            }
          }
          const isBetter =
            !bestFrustrated ||
            bm.unmatched.length < bestFrustrated.unmatched.length ||
            (bm.unmatched.length === bestFrustrated.unmatched.length && fCurr.length > bestFrustrated.indices.length) ||
            (bm.unmatched.length === bestFrustrated.unmatched.length &&
              fCurr.length === bestFrustrated.indices.length &&
              curStab > bestFrustrated.stabScore) ||
            (bm.unmatched.length === bestFrustrated.unmatched.length &&
              fCurr.length === bestFrustrated.indices.length &&
              curStab === bestFrustrated.stabScore &&
              outerRadCount > bestFrustrated.outerRadCount) ||
            (bm.unmatched.length === bestFrustrated.unmatched.length &&
              fCurr.length === bestFrustrated.indices.length &&
              curStab === bestFrustrated.stabScore &&
              outerRadCount === bestFrustrated.outerRadCount &&
              radDistSum > bestFrustrated.radDistSum + 1e-2);
          if (isBetter) {
            bestFrustrated = {
              indices: [...fCurr],
              matching: bm.matchedBonds,
              unmatched: bm.unmatched,
              stabScore: curStab,
              outerRadCount,
              radDistSum,
            };
          }
          return;
        }
        const cand = candidates[idx];
        let disjoint = true;
        for (const aid of cand.atomSet) {
          if (fUsed.has(aid)) {
            disjoint = false;
            break;
          }
        }
        if (disjoint) {
          for (const aid of cand.atomSet) fUsed.add(aid);
          fCurr.push(idx);
          searchFrustrated(idx + 1, curStab + cand.stabScore);
          fCurr.pop();
          for (const aid of cand.atomSet) fUsed.delete(aid);
        }
        searchFrustrated(idx + 1, curStab);
      };
      searchFrustrated(0, 0);
      if (bestFrustrated) {
        const bf = bestFrustrated as {
          indices: number[];
          matching: Set<number>;
          unmatched: number[];
          stabScore: number;
        };
        const covB = new Set<number>();
        for (const ci of bf.indices) {
          finalSelectedRings.push(candidates[ci].ring);
          for (const bid of candidates[ci].ring.bondIds) covB.add(bid);
        }
        for (const e of compEdges) {
          clarBondOrderOverrides.set(e.id, covB.has(e.id) ? 1 : bf.matching.has(e.id) ? 2 : 1);
        }
        if (bf.unmatched.length >= 2) {
          openShellClar = {
            radicalAtomIds: bf.unmatched,
            unpairedElectrons: bf.unmatched.length,
            closedShellSextets: 0,
            openShellSextets: bf.indices.length,
            sextetGain: bf.indices.length,
            category: 'pah-diradicaloid',
            label: `非 Kekulé 开壳多自由基 (${bf.indices.length} Clar 六隅体, ${bf.unmatched.length} 未配对电子)`,
            tooltip: `非 Kekulé 拓扑受挫多环体系（开壳层 Clar 规则）：不存在闭壳 Kekulé 结构，基态呈开壳 ${bf.unmatched.length === 2 ? '双' : '多'}自由基态，保留 ${bf.indices.length} 个独立 Clar 六隅体。`,
          };
        }
      } else {
        for (const r of compRings) finalSelectedRings.push(r);
      }
      continue;
    }

    // 仅保留符合 EzReson 规则 2（非六隅体 6 元环双键数最大）与规则 3（4/5 元环双键数最小）的最优解集
    if (allMaxSolutions.length > 1) {
      const bestDbl6 = Math.max(...allMaxSolutions.map((s) => s.dblIn6Score));
      const r2 = allMaxSolutions.filter((s) => s.dblIn6Score === bestDbl6);
      const minDbl45 = Math.min(...r2.map((s) => s.dblIn45Penalty));
      allMaxSolutions = r2.filter((s) => s.dblIn45Penalty === minDbl45);
    }

    // 候选环之间共享 ≥2 原子（共享一条稠合边）则互为邻环
    const candAdj: number[][] = candidates.map(() => []);
    for (let i = 0; i < candidates.length; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        let shared = 0;
        for (const aid of candidates[i].atomSet) {
          if (candidates[j].atomSet.has(aid)) shared += 1;
        }
        if (shared >= 2) {
          candAdj[i].push(j);
          candAdj[j].push(i);
        }
      }
    }

    // --- Clar 开壳双自由基 / 多自由基判定（严格物理化学门控，防止在闭壳分子上滥用） ---
    // 总闸：分子本身必须是中性偶电子闭壳图（不已有显式自由基）
    const graphAlreadyHasRadicals = graph.atoms.some((a) => (a.radical_electrons || 0) > 0);
    // (A) 线性并苯 [n]acene（n >= 7：并七苯/并八苯为双自由基 2 六隅体，并十四/十五苯为四自由基 3 六隅体）
    let handledOpenShell = false;
    if (!graphAlreadyHasRadicals && candidates.length >= 7 && maxClarCount === 1 && !hasFiveMemberedRingInComp(compAtomSet)) {
      const ends = candidates
        .map((_, i) => i)
        .filter((i) => candAdj[i].length === 1);
      const isLinearAcene =
        ends.length === 2 &&
        candidates.every((_, i) => candAdj[i].length >= 1 && candAdj[i].length <= 2) &&
        candidates.every((_, i) => {
          if (candAdj[i].length !== 2) return true;
          const [n1, n2] = candAdj[i];
          const s1 = Array.from(candidates[i].atomSet).filter((a) => candidates[n1].atomSet.has(a));
          const s2 = Array.from(candidates[i].atomSet).filter((a) => candidates[n2].atomSet.has(a));
          // 线性并苯的每个中间环与左右邻环共享的两条稠合边严格无公共顶点（对边平行稠合）
          return s1.length === 2 && s2.length === 2 && s1.every((a) => !s2.includes(a));
        });
      if (isLinearAcene) {
        const ringCenterX = (idx: number) => {
          const pts = candidates[idx].ring.atomIds
            .map((id) => atomMap.get(id)?.pos_2d?.[0])
            .filter((x): x is number => typeof x === 'number');
          return pts.length > 0 ? pts.reduce((s, x) => s + x, 0) / pts.length : idx;
        };
        const startEnd = ringCenterX(ends[0]) <= ringCenterX(ends[1]) ? ends[0] : ends[1];
        const chain: number[] = [startEnd];
        let prev = -1;
        let cur = startEnd;
        while (chain.length < candidates.length) {
          const nxt = candAdj[cur].find((v) => v !== prev);
          if (nxt === undefined) break;
          chain.push(nxt);
          prev = cur;
          cur = nxt;
        }
        if (chain.length === candidates.length) {
          const n = chain.length;
          const isTetraradical = n >= 14;
          const radAtoms: number[] = [];
          const pickMesoPairAtSplit = (pos: number) => {
            // 若为奇数环中心，取中心环的两个非共享 meso 碳；若为偶数环中缝，取共享边两碳
            if (Number.isInteger(pos)) {
              const ci = chain[pos];
              const leftSet = candidates[chain[pos - 1]].atomSet;
              const rightSet = candidates[chain[pos + 1]].atomSet;
              for (const aid of candidates[ci].ring.atomIds) {
                if (!leftSet.has(aid) && !rightSet.has(aid)) radAtoms.push(aid);
              }
            } else {
              const leftIdx = Math.floor(pos);
              const rightIdx = Math.ceil(pos);
              for (const aid of candidates[chain[leftIdx]].ring.atomIds) {
                if (candidates[chain[rightIdx]].atomSet.has(aid)) radAtoms.push(aid);
              }
            }
          };

          if (isTetraradical) {
            const split1 = Math.floor(n / 3);
            const split2 = n - 1 - split1;
            pickMesoPairAtSplit(split1);
            pickMesoPairAtSplit(split2);
            const leftSeq = chain.slice(0, split1);
            const midIdx = Math.floor(n / 2);
            const rightSeq = chain.slice(split2 + 1).reverse();
            finalSelectedRings.push(
              candidates[leftSeq[0]].ring,
              candidates[chain[midIdx]].ring,
              candidates[rightSeq[0]].ring
            );
            if (leftSeq.length >= 2) {
              clarMigrationArrows.push({
                ringAtomSeq: leftSeq.map((ci) => candidates[ci].ring.atomIds),
                tooltip: `开壳并${n}苯左段 Clar 迁移六隅体`,
              });
            }
            if (rightSeq.length >= 2) {
              clarMigrationArrows.push({
                ringAtomSeq: rightSeq.map((ci) => candidates[ci].ring.atomIds),
                tooltip: `开壳并${n}苯右段 Clar 迁移六隅体`,
              });
            }
            openShellClar = {
              radicalAtomIds: radAtoms,
              unpairedElectrons: radAtoms.length,
              closedShellSextets: 1,
              openShellSextets: 3,
              sextetGain: 2,
              category: 'acene',
              label: `开壳四自由基 (3 Clar 六隅体, +2)`,
              tooltip: `Clar 规则预言：线性并 ${n} 苯闭壳仅有 1 个迁移六隅体，解偶形成 4 个未配对电子（四自由基）后可获得 3 个芳香六隅体（+2），呈现显著开壳多自由基特征。`,
            };
          } else {
            const midPos = (n - 1) / 2;
            pickMesoPairAtSplit(midPos);
            const leftEnd = n % 2 === 1 ? Math.floor(midPos) : Math.floor(midPos);
            const rightStart = n % 2 === 1 ? Math.floor(midPos) + 1 : Math.ceil(midPos) + 1;
            const leftSeq = chain.slice(0, leftEnd);
            const rightSeq = chain.slice(rightStart).reverse();
            finalSelectedRings.push(candidates[leftSeq[0]].ring, candidates[rightSeq[0]].ring);
            if (leftSeq.length >= 2) {
              clarMigrationArrows.push({
                ringAtomSeq: leftSeq.map((ci) => candidates[ci].ring.atomIds),
                tooltip: `开壳并${n}苯左段 Clar 迁移六隅体`,
              });
            }
            if (rightSeq.length >= 2) {
              clarMigrationArrows.push({
                ringAtomSeq: rightSeq.map((ci) => candidates[ci].ring.atomIds),
                tooltip: `开壳并${n}苯右段 Clar 迁移六隅体`,
              });
            }
            openShellClar = {
              radicalAtomIds: radAtoms,
              unpairedElectrons: radAtoms.length,
              closedShellSextets: 1,
              openShellSextets: 2,
              sextetGain: 1,
              category: 'acene',
              label: `开壳双自由基 (2 Clar 六隅体, +1)`,
              tooltip: `Clar 规则预言：线性并 ${n} 苯（n ≥ 7）闭壳仅有 1 个迁移六隅体，中央 meso 位解偶形成双自由基后可获得 2 个独立迁移六隅体（+1），基态呈开壳双自由基性质。`,
            };
          }
          const coveredAtoms = new Set<number>(radAtoms);
          for (const r of finalSelectedRings.slice(isTetraradical ? -3 : -2)) {
            for (const aid of r.atomIds) coveredAtoms.add(aid);
          }
          const aceneMatch = findPerfectMatching(
            compOnePiAtoms.filter((id) => !coveredAtoms.has(id)),
            compEdges
          );
          for (const e of compEdges) {
            clarBondOrderOverrides.set(e.id, aceneMatch?.has(e.id) ? 2 : 1);
          }
          handledOpenShell = true;
        }
      }
    }

    // (B) 通用稠环芳烃开壳双自由基（如延伸苝 2→5 六隅体、Zethrene 等，要求 ΔC >= 2）
    // 严格化学前提：仅适用于中性闭壳平面苯系二分图稠环芳烃（无五元环、有外围边缘碳、两自由基位点不直接相邻）
    const isWholeComponentBipartite =
      !graphAlreadyHasRadicals &&
      findBipartiteMaxMatching(compOnePiAtoms, compEdges) !== null &&
      !hasFiveMemberedRingInComp(compAtomSet) &&
      candidates.some((c) => c.outerScore > 0);
    if (!handledOpenShell && isWholeComponentBipartite && candidates.length >= 6 && candidates.length <= 18) {
      let bestOpen: {
        indices: number[];
        matchedBonds: Set<number>;
        radicalAtomIds: number[];
        outerScore: number;
      } | null = null;
      let openBudget = 4096;
      const openUsed = new Set<number>();
      const openCurr: number[] = [];

      const searchOpenShell = (idx: number, curOuter: number) => {
        if (openBudget <= 0) return;
        openBudget -= 1;
        const targetMin = bestOpen ? bestOpen.indices.length : maxClarCount + 2;
        if (openCurr.length + (candidates.length - idx) < targetMin) return;

        if (idx === candidates.length) {
          if (openCurr.length < maxClarCount + 2) return;
          if (bestOpen && openCurr.length < bestOpen.indices.length) return;
          const remVertices = compOnePiAtoms.filter((id) => !openUsed.has(id));
          if (remVertices.length < 2) return;
          const res = findBipartiteMaxMatching(remVertices, compEdges);
          if (!res || res.unmatched.length !== 2) return;
          // 两个自由基位点不得直接相连（若相邻则可直接成双键闭壳）
          const [rA, rB] = res.unmatched;
          if ((adj.get(rA) ?? []).some((e) => e.to === rB)) return;
          if (
            !bestOpen ||
            openCurr.length > bestOpen.indices.length ||
            (openCurr.length === bestOpen.indices.length && curOuter > bestOpen.outerScore)
          ) {
            bestOpen = {
              indices: [...openCurr],
              matchedBonds: res.matchedBonds,
              radicalAtomIds: res.unmatched,
              outerScore: curOuter,
            };
          }
          return;
        }

        const cand = candidates[idx];
        let disjoint = true;
        for (const aid of cand.atomSet) {
          if (openUsed.has(aid)) {
            disjoint = false;
            break;
          }
        }
        if (disjoint) {
          for (const aid of cand.atomSet) openUsed.add(aid);
          openCurr.push(idx);
          searchOpenShell(idx + 1, curOuter + cand.outerScore);
          openCurr.pop();
          for (const aid of cand.atomSet) openUsed.delete(aid);
        }
        searchOpenShell(idx + 1, curOuter);
      };

      searchOpenShell(0, 0);
      if (bestOpen) {
        const bo = bestOpen as {
          indices: number[];
          matchedBonds: Set<number>;
          radicalAtomIds: number[];
          outerScore: number;
        };
        const gain = bo.indices.length - maxClarCount;
        const openCoveredBonds = new Set<number>();
        for (const ci of bo.indices) {
          finalSelectedRings.push(candidates[ci].ring);
          for (const bid of candidates[ci].ring.bondIds) openCoveredBonds.add(bid);
        }
        for (const e of compEdges) {
          if (openCoveredBonds.has(e.id)) {
            clarBondOrderOverrides.set(e.id, 1);
          } else {
            clarBondOrderOverrides.set(e.id, bo.matchedBonds.has(e.id) ? 2 : 1);
          }
        }
        openShellClar = {
          radicalAtomIds: bo.radicalAtomIds,
          unpairedElectrons: 2,
          closedShellSextets: maxClarCount,
          openShellSextets: bo.indices.length,
          sextetGain: gain,
          category: gain >= 3 ? 'perylene-extended' : 'pah-diradicaloid',
          label: `开壳双自由基 (${bo.indices.length} Clar 六隅体, +${gain})`,
          tooltip: `Clar 规则预言：闭壳共振式最多仅有 ${maxClarCount} 个芳香六隅体；形成开壳双自由基后可增加至 ${bo.indices.length} 个芳香六隅体（+${gain}），显著稳定双自由基基态。`,
        };
        handledOpenShell = true;
      }
    }

    if (handledOpenShell) {
      continue;
    }

    // 辅助：在二部图 (fromList -> toList) 中按 candAdj 寻找完美邻环匹配
    const matchAdjacentRings = (
      fromList: number[],
      toList: number[]
    ): Array<[number, number]> | null => {
      if (fromList.length !== toList.length) return null;
      const toSet = new Set(toList);
      const matchTo = new Map<number, number>();
      const augment = (u: number, seen: Set<number>): boolean => {
        for (const v of candAdj[u]) {
          if (!toSet.has(v) || seen.has(v)) continue;
          seen.add(v);
          if (!matchTo.has(v) || augment(matchTo.get(v)!, seen)) {
            matchTo.set(v, u);
            return true;
          }
        }
        return false;
      };
      for (const u of fromList) {
        if (!augment(u, new Set())) return null;
      }
      return fromList.map((u) => {
        const v = toList.find((t) => matchTo.get(t) === u)!;
        return [u, v] as [number, number];
      });
    };

    let chosenSol = allMaxSolutions[0];

    if (allMaxSolutions.length === 1) {
      // 唯一最大 Clar 解：仅 chosenSol.indices 中的环画 Clar 圆圈。
    } else {
      // 多解情形：优先识别 (A) 单六隅体线性迁移链（萘/蒽/并四苯等）；(B) 同步多六隅体迁移解对（晕苯/六螺烯等）
      let handledMigration = false;

      if (maxClarCount === 1) {
        const mobileList = Array.from(new Set(allMaxSolutions.map((s) => s.indices[0])));
        const mobileSet = new Set(mobileList);
        const degInMob = (u: number) => candAdj[u].filter((v) => mobileSet.has(v)).length;
        const ends = mobileList.filter((u) => degInMob(u) === 1);
        const isLinearChain =
          mobileList.length >= 2 &&
          ends.length === 2 &&
          mobileList.every((u) => degInMob(u) <= 2);
        if (isLinearChain) {
          // 从最左侧端环出发沿共享边串联全部迁移环，画一条贯通虚线箭头
          const ringCenterX = (idx: number) => {
            const pts = candidates[idx].ring.atomIds
              .map((id) => atomMap.get(id)?.pos_2d?.[0])
              .filter((x): x is number => typeof x === 'number');
            return pts.length > 0 ? pts.reduce((s, x) => s + x, 0) / pts.length : idx;
          };
          const startEnd = ringCenterX(ends[0]) <= ringCenterX(ends[1]) ? ends[0] : ends[1];
          const pathIdx: number[] = [startEnd];
          let prev = -1;
          let cur = startEnd;
          while (pathIdx.length < mobileList.length) {
            const nxt = candAdj[cur].find((v) => mobileSet.has(v) && v !== prev);
            if (nxt === undefined) break;
            pathIdx.push(nxt);
            prev = cur;
            cur = nxt;
          }
          if (pathIdx.length === mobileList.length) {
            const startSol = allMaxSolutions.find((s) => s.indices[0] === startEnd);
            if (startSol) chosenSol = startSol;
            // 注意：迁移箭头经过的环不等于 Clar 圆圈所在环！只有 chosenSol.indices 画圆圈；
            // 其余迁移目标环必须保留 chosenSol.matching 的局域双键（如萘：1 圈 6π + 2 根双键 4π = 10π）。
            clarMigrationArrows.push({
              ringAtomSeq: pathIdx.map((ci) => candidates[ci].ring.atomIds),
              tooltip: `Clar 迁移芳香六隅体（1 个 π-六隅体在 ${pathIdx.length} 个并环间共振迁移）`,
            });
            handledMigration = true;
          }
        }
      }

      if (!handledMigration) {
        // 寻找能将尽可能多的六隅体同步迁移到合法最大解邻环的一对解 (S, T)
        let bestPair: {
          sol: ClarSolution;
          pairs: Array<[number, number]>;
          movedCount: number;
          outerScore: number;
        } | null = null;
        for (let i = 0; i < allMaxSolutions.length; i++) {
          const s = allMaxSolutions[i];
          const sSet = new Set(s.indices);
          for (let j = 0; j < allMaxSolutions.length; j++) {
            if (i === j) continue;
            const t = allMaxSolutions[j];
            const tSet = new Set(t.indices);
            const fromOnly = s.indices.filter((ci) => !tSet.has(ci));
            const toOnly = t.indices.filter((ci) => !sSet.has(ci));
            if (fromOnly.length === 0) continue;
            if (bestPair && fromOnly.length < bestPair.movedCount) continue;
            const pairs = matchAdjacentRings(fromOnly, toOnly);
            if (!pairs) continue;
            if (
              !bestPair ||
              fromOnly.length > bestPair.movedCount ||
              (fromOnly.length === bestPair.movedCount && s.outerScore > bestPair.outerScore)
            ) {
              bestPair = { sol: s, pairs, movedCount: fromOnly.length, outerScore: s.outerScore };
            }
          }
        }

        if (bestPair) {
          chosenSol = bestPair.sol;
          // 多六隅体体系（如六螺烯 26π = 3×6 + 4×2、晕苯 24π = 3×6 + 3×2）：
          // 仅对画有六隅体圆圈的环隐藏双键，空环外侧的剩余局域双键必须保留以严格满足总 π 电子守恒。
          for (const [u, v] of bestPair.pairs) {
            clarMigrationArrows.push({
              ringAtomSeq: [candidates[u].ring.atomIds, candidates[v].ring.atomIds],
              tooltip: `Clar 迁移芳香六隅体（多解等权共振迁移）`,
            });
          }
        } else {
          // 兜底：选 outerScore 最高的解
          allMaxSolutions.sort((a, b) => b.outerScore - a.outerScore);
          chosenSol = allMaxSolutions[0];
        }
      }
    }

    const coveredBondIds = new Set<number>();
    for (const ci of chosenSol.indices) {
      finalSelectedRings.push(candidates[ci].ring);
    }
    // 只有实际画有 Clar 圆圈的环（chosenSol.indices）隐藏环内双键；
    // 迁移箭头经过但未画圆圈的环不能隐藏双键，否则会丢失 π 电子（萘/蒽等线性并苯历史缺陷）。
    for (const ci of chosenSol.indices) {
      for (const bid of candidates[ci].ring.bondIds) coveredBondIds.add(bid);
    }
    const hasChosenMacro = chosenSol.indices.some((ci) => candidates[ci].ring.size >= 12);
    for (const e of compEdges) {
      clarBondOrderOverrides.set(e.id, coveredBondIds.has(e.id) ? 1 : chosenSol.matching.has(e.id) ? 2 : 1);
      if (hasChosenMacro) macroLocalizedBondIds.add(e.id);
    }
  }

  // --- (C) 非稠合对醌型共轭链开壳双自由基（如齐齐巴宾烃 Chichibabin / Müller 烃：>=2 个孤立对醌环经非环双键串联） ---
  // 严格图论门控（Tarjan 桥边判定）：
  // 1. 对醌环的 2 根环外对位 C=C 双键必须全是非环桥键（cut-edge，断之则分子断开），彻底杜绝稠环/富勒烯笼被误扫；
  // 2. 对醌环本身必须是非稠合 6 元独立环（环上 4 个非连接碳的所有环外键也必须是桥键，不参与任何其他环）；
  // 3. 两个末端自由基碳必须互异、互不相邻，且本身不在任何环内（如 Ph₂C•）。
  if (!openShellClar && !graph.atoms.some((a) => (a.radical_electrons || 0) > 0)) {
    // Tarjan 算法求全图所有桥边（非环键）O(V + E)
    const bridgeBondIds = new Set<number>();
    {
      const disc = new Map<number, number>();
      const low = new Map<number, number>();
      let timer = 0;
      const dfs = (u: number, parentBondId: number) => {
        timer += 1;
        disc.set(u, timer);
        low.set(u, timer);
        for (const e of adj.get(u) ?? []) {
          if (e.bond.id === parentBondId) continue;
          if (!disc.has(e.to)) {
            dfs(e.to, e.bond.id);
            low.set(u, Math.min(low.get(u)!, low.get(e.to)!));
            if (low.get(e.to)! > disc.get(u)!) {
              bridgeBondIds.add(e.bond.id);
            }
          } else {
            low.set(u, Math.min(low.get(u)!, disc.get(e.to)!));
          }
        }
      };
      for (const a of graph.atoms) {
        if (!disc.has(a.id)) dfs(a.id, -1);
      }
    }
    const isAtomInAnyRing = (atomId: number) =>
      (adj.get(atomId) ?? []).some((e) => !bridgeBondIds.has(e.bond.id));

    const selectedAtomSets = finalSelectedRings.map((r) => new Set(r.atomIds));
    const isAlreadySelected = (ringIds: number[]) =>
      selectedAtomSets.some((s) => s.size === ringIds.length && ringIds.every((id) => s.has(id)));

    // 收集所有非稠合 6 元全碳对醌环（环内恰好 2 根双键 + 2 个对位环外非环桥双键）
    interface QuinonoidRing {
      atomIds: number[];
      bondIds: number[];
      exoLinks: Array<{ ringAtom: number; exoAtom: number; bondId: number }>;
    }
    const bondById = new Map(graph.bonds.map((b) => [b.id, b]));
    const quinonoidRings: QuinonoidRing[] = [];
    const seenRingKey = new Set<string>();
    for (const a of graph.atoms) {
      if (a.atomic_num !== 6) continue;
      // 必须至少带 1 根环外桥双键，才可能是非稠合对醌环的连接碳
      const nbrs = adj.get(a.id) ?? [];
      if (nbrs.length !== 3) continue;
      if (!nbrs.some((e) => e.bond.order === 2 && bridgeBondIds.has(e.bond.id))) continue;
      const stack: Array<{ path: number[]; bonds: number[] }> = [{ path: [a.id], bonds: [] }];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const last = cur.path[cur.path.length - 1];
        for (const e of adj.get(last) ?? []) {
          if (bridgeBondIds.has(e.bond.id)) continue;
          if (cur.path.length === 6 && e.to === a.id) {
            const key = [...cur.path].sort((x, y) => x - y).join(',');
            if (seenRingKey.has(key)) continue;
            seenRingKey.add(key);
            const ringAtomIds = cur.path;
            const ringBondIds = [...cur.bonds, e.bond.id];
            if (isAlreadySelected(ringAtomIds)) continue;
            if (!ringAtomIds.every((id) => atomMap.get(id)?.atomic_num === 6)) continue;
            const ringSet = new Set(ringAtomIds);
            const ringBondSet = new Set(ringBondIds);
            // 严格要求非稠合独立环：环上每个碳在环外的所有键都必须是桥键（不与任何其他环共边/共点）
            const isIsolatedRing = ringAtomIds.every((ra) =>
              (adj.get(ra) ?? []).every((re) => ringBondSet.has(re.bond.id) || bridgeBondIds.has(re.bond.id))
            );
            if (!isIsolatedRing) continue;
            const endoDoubles = ringBondIds.filter((bid) => bondById.get(bid)?.order === 2).length;
            if (endoDoubles !== 2) continue;
            const exoLinks: Array<{ ringAtom: number; exoAtom: number; bondId: number }> = [];
            for (const ra of ringAtomIds) {
              for (const re of adj.get(ra) ?? []) {
                if (
                  !ringSet.has(re.to) &&
                  re.bond.order === 2 &&
                  bridgeBondIds.has(re.bond.id) &&
                  atomMap.get(re.to)?.atomic_num === 6
                ) {
                  exoLinks.push({ ringAtom: ra, exoAtom: re.to, bondId: re.bond.id });
                }
              }
            }
            if (exoLinks.length === 2) {
              const i0 = ringAtomIds.indexOf(exoLinks[0].ringAtom);
              const i1 = ringAtomIds.indexOf(exoLinks[1].ringAtom);
              if (Math.abs(i0 - i1) === 3) {
                quinonoidRings.push({ atomIds: ringAtomIds, bondIds: ringBondIds, exoLinks });
              }
            }
            continue;
          }
          if (cur.path.length < 6 && !cur.path.includes(e.to) && atomMap.get(e.to)?.atomic_num === 6) {
            stack.push({ path: [...cur.path, e.to], bonds: [...cur.bonds, e.bond.id] });
          }
        }
      }
    }

    if (quinonoidRings.length >= 2) {
      const qAdj: number[][] = quinonoidRings.map(() => []);
      for (let i = 0; i < quinonoidRings.length; i++) {
        const sI = new Set(quinonoidRings[i].atomIds);
        for (let j = i + 1; j < quinonoidRings.length; j++) {
          const linked = quinonoidRings[j].exoLinks.some((lk) => sI.has(lk.exoAtom));
          if (linked) {
            qAdj[i].push(j);
            qAdj[j].push(i);
          }
        }
      }
      const qVisited = new Array<boolean>(quinonoidRings.length).fill(false);
      for (let i = 0; i < quinonoidRings.length; i++) {
        if (qVisited[i]) continue;
        const comp: number[] = [i];
        qVisited[i] = true;
        for (let q = 0; q < comp.length; q++) {
          for (const nb of qAdj[comp[q]]) {
            if (!qVisited[nb]) {
              qVisited[nb] = true;
              comp.push(nb);
            }
          }
        }
        if (comp.length < 2) continue;
        const compRingAtomSet = new Set<number>();
        for (const ci of comp) for (const aid of quinonoidRings[ci].atomIds) compRingAtomSet.add(aid);
        const terminalRadicals: number[] = [];
        const exoBondIdsToSingle = new Set<number>();
        for (const ci of comp) {
          for (const lk of quinonoidRings[ci].exoLinks) {
            exoBondIdsToSingle.add(lk.bondId);
            if (!compRingAtomSet.has(lk.exoAtom)) {
              terminalRadicals.push(lk.exoAtom);
            }
          }
        }
        if (
          terminalRadicals.length === 2 &&
          terminalRadicals[0] !== terminalRadicals[1] &&
          !isAtomInAnyRing(terminalRadicals[0]) &&
          !isAtomInAnyRing(terminalRadicals[1]) &&
          !(adj.get(terminalRadicals[0]) ?? []).some((e) => e.to === terminalRadicals[1])
        ) {
          const closedCount = finalSelectedRings.length;
          for (const ci of comp) {
            const qr = quinonoidRings[ci];
            finalSelectedRings.push({
              atomIds: qr.atomIds,
              bondIds: qr.bondIds,
              size: 6,
              piElectrons: 6,
              classification: 'aromatic',
            });
            for (const bid of qr.bondIds) clarBondOrderOverrides.set(bid, 1);
          }
          for (const bid of exoBondIdsToSingle) {
            clarBondOrderOverrides.set(bid, 1);
          }
          const openCount = closedCount + comp.length;
          openShellClar = {
            radicalAtomIds: terminalRadicals,
            unpairedElectrons: 2,
            closedShellSextets: closedCount,
            openShellSextets: openCount,
            sextetGain: comp.length,
            category: 'chichibabin',
            label: `开壳双自由基 (+${comp.length} Clar 六隅体)`,
            tooltip: `Clar 规则预言（齐齐巴宾烃原理）：闭壳对醌式结构能量较高，两端解偶形成双自由基后可新增 ${comp.length} 个完整苯环 Clar 六隅体（${closedCount} → ${openCount}），显著稳定开壳双自由基态。`,
          };
          break;
        }
      }
    }
  }

  const aromaticBondIds = new Set<number>();
  const bondTooltipMap = new Map<number, string>();
  const aromaticRings: AromaticRingVisual[] = finalSelectedRings.map((r) => {
    const formula = formatPiNotation(r.size, r.piElectrons);
    const isClar = selectedRings.length > finalSelectedRings.length;
    const tooltip = isClar
      ? `${formula} Clar 芳香六隅体（${r.size} 中心 ${r.piElectrons} 电子）`
      : `${formula} 芳香环（${r.size} 中心 ${r.piElectrons} 电子）`;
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
        chargeAtomIds: members.map((m) => m.atom.id),
        // 2 端基 V 型共轭（RCOO⁻、NO₂⁻、O₃、SO₂、脒正离子等）记录有序三原子路径以绘制 IUPAC GR-6.1 连续实线曲线；
        // ≥3 端基星型离子（CO₃²⁻、NO₃⁻、SO₄²⁻、PO₄³⁻）留空以遵循 GR-6.5 保持 Lewis 局域画法
        orderedAtomIds:
          members.length === 2 ? [members[0].atom.id, center.id, members[1].atom.id] : undefined,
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
    }
  }

  // 2b. 通用连续奇数中心共轭体系（严谨档：碳及杂原子混合等价/奇数中心离子与自由基，如烯丙基、戊二烯基、氮杂烯丙基、acac⁻、Wheland σ-络合物）
  const hasTripleBond = (atomId: number): boolean =>
    (adj.get(atomId) ?? []).some((e) => e.bond.order === 3);
  const isNeutralSp2Carbon = (atom: AtomNode | undefined): boolean => {
    if (!atom || atom.atomic_num !== 6) return false;
    if (atom.formal_charge !== 0 || (atom.radical_electrons ?? 0) !== 0) return false;
    if (hasTripleBond(atom.id)) return false;
    return true;
  };
  const isAllowedConjugatedHetero = (atom: AtomNode | undefined): boolean => {
    if (!atom) return false;
    const z = atom.atomic_num;
    if (z !== 7 && z !== 8 && z !== 16 && z !== 34) return false;
    if ((atom.radical_electrons ?? 0) !== 0 || hasTripleBond(atom.id)) return false;
    return atom.formal_charge === 0 || atom.formal_charge === -1;
  };
  // 若已有真实 3D 坐标，检验连续四原子共轭二面角是否偏离平面 > 40°
  const isTorsionCoplanar3D = (id0: number, id1: number, id2: number, id3: number): boolean => {
    const p0 = atomMap.get(id0)?.pos_3d;
    const p1 = atomMap.get(id1)?.pos_3d;
    const p2 = atomMap.get(id2)?.pos_3d;
    const p3 = atomMap.get(id3)?.pos_3d;
    if (!p0 || !p1 || !p2 || !p3) return true;
    if (p0.length < 3 || p1.length < 3 || p2.length < 3 || p3.length < 3) return true;
    const b1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const b2 = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
    const b3 = [p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2]];
    const c1 = [b1[1] * b2[2] - b1[2] * b2[1], b1[2] * b2[0] - b1[0] * b2[2], b1[0] * b2[1] - b1[1] * b2[0]];
    const c2 = [b2[1] * b3[2] - b2[2] * b3[1], b2[2] * b3[0] - b2[0] * b3[2], b2[0] * b3[1] - b2[1] * b3[0]];
    const l1 = Math.hypot(c1[0], c1[1], c1[2]);
    const l2 = Math.hypot(c2[0], c2[1], c2[2]);
    if (l1 < 1e-4 || l2 < 1e-4) return true;
    const cosPhi = Math.max(-1, Math.min(1, (c1[0] * c2[0] + c1[1] * c2[1] + c1[2] * c2[2]) / (l1 * l2)));
    const phiDeg = (Math.acos(cosPhi) * 180) / Math.PI;
    return Math.min(phiDeg, 180 - phiDeg) <= 40;
  };
  const isAvailableConjugatedEdge = (bond: BondEdge): boolean =>
    !aromaticBondIds.has(bond.id) && !acyclicBondMap.has(bond.id);

  for (const seed of graph.atoms) {
    const isSeedCarbon = seed.atomic_num === 6;
    const isSeedHeteroAnion = (seed.atomic_num === 7 || seed.atomic_num === 8 || seed.atomic_num === 16) && seed.formal_charge === -1;
    if (!isSeedCarbon && !isSeedHeteroAnion) continue;
    const isChargedOrRad =
      seed.formal_charge === 1 || seed.formal_charge === -1 || (seed.radical_electrons ?? 0) > 0;
    if (!isChargedOrRad || hasTripleBond(seed.id)) continue;
    // 若种子原子已处于芳环或已有离域组中则跳过
    const seedEdges = (adj.get(seed.id) ?? []).filter(
      (e) => (atomMap.get(e.to)?.atomic_num ?? 0) > 1
    );
    if (seedEdges.some((e) => aromaticBondIds.has(e.bond.id) || acyclicBondMap.has(e.bond.id))) {
      continue;
    }
    // 活性原子本身带双键（如乙烯基阳离子）不按 sp2 p-轨道单/双交替共轭处理
    if (seedEdges.some((e) => e.bond.order === 2)) continue;

    // 严格交替扩展：parity 0（承载电荷/自旋的奇位原子） --单键--> parity 1（桥接偶位原子） ==双键==> parity 0（下一共振原子）
    const atomParity = new Map<number, 0 | 1>([[seed.id, 0]]);
    const parentAtom = new Map<number, number>();
    const bondSet = new Set<number>();
    const doubleBondSet = new Set<number>();
    const queue: number[] = [seed.id];

    while (queue.length > 0) {
      const uId = queue.shift()!;
      const uAtom = atomMap.get(uId);
      const uPrev = parentAtom.get(uId);
      for (const e1 of adj.get(uId) ?? []) {
        if (e1.bond.order !== 1 || !isAvailableConjugatedEdge(e1.bond) || bondSet.has(e1.bond.id)) {
          continue;
        }
        const v = atomMap.get(e1.to);
        const vOk = isNeutralSp2Carbon(v) || (isSeedHeteroAnion && v?.atomic_num === 6 && v.formal_charge === 0 && !hasTripleBond(v.id));
        if (!vOk || !v || atomParity.has(v.id)) continue;
        // 桥接原子 v 必须恰有一条未占用的双键（排除累积二烯 C=C=C）
        const vDoubleEdges = (adj.get(v.id) ?? []).filter(
          (e2) =>
            e2.bond.order === 2 &&
            isAvailableConjugatedEdge(e2.bond) &&
            !bondSet.has(e2.bond.id) &&
            (atomMap.get(e2.to)?.atomic_num ?? 0) > 1
        );
        if (vDoubleEdges.length !== 1) continue;
        const e2 = vDoubleEdges[0];
        const w = atomMap.get(e2.to);
        if (!w) continue;
        // 严谨档：
        // - 碳负离子/碳正离子/碳自由基种子：允许连接中性 C，或允许形成等价杂原子端基（例如 acac⁻：O=C-CH⁻-C=O 中两翼 C=O）
        // - 杂原子负离子种子（如 N⁻、O⁻）：仅允许与同元素双键端基对称共轭（如 O⁻-CH=CH-CH=O 等价共振），拒绝不对称单步烯醇（O⁻-CH=CH₂）
        const wIsSameHetero =
          uAtom && isSeedHeteroAnion && w && w.atomic_num === seed.atomic_num && w.formal_charge === 0 && !hasTripleBond(w.id);
        const wOk =
          isNeutralSp2Carbon(w) ||
          wIsSameHetero ||
          (!isSeedHeteroAnion &&
            isAllowedConjugatedHetero(w) &&
            w.atomic_num === 8 &&
            w.formal_charge === 0 &&
            (seed.formal_charge === -1));
        if (!wOk || !w || atomParity.has(w.id)) continue;
        // Skip crude fast-FF 3D torsion gate on acyclic heteroatom-capped resonance anions (e.g. E-acac⁻),
        // whose formal C-C single bond lacks resonance-locking dihedral terms in fast 3D optimization.
        if (!isSeedHeteroAnion && uPrev !== undefined && !isTorsionCoplanar3D(uPrev, uId, v.id, w.id)) continue;

        atomParity.set(v.id, 1);
        atomParity.set(w.id, 0);
        parentAtom.set(v.id, uId);
        parentAtom.set(w.id, v.id);
        bondSet.add(e1.bond.id);
        bondSet.add(e2.bond.id);
        doubleBondSet.add(e2.bond.id);
        queue.push(w.id);
      }
    }

    if (doubleBondSet.size === 0) continue;

    // 严谨档：若从碳负离子出发仅连到 1 个 C=O（即普通不对称烯醇负离子 C=C-O⁻），则剔除该不对称假阳性，仅保留对称 β-二酮 (acac⁻) 等价共振
    const parity0Atoms = Array.from(atomParity.keys()).filter((id) => atomParity.get(id) === 0);
    const hasHeteroTerminal = parity0Atoms.some((id) => id !== seed.id && (atomMap.get(id)?.atomic_num ?? 6) !== 6);
    if (!isSeedHeteroAnion && hasHeteroTerminal) {
      const heteroTermCount = parity0Atoms.filter((id) => (atomMap.get(id)?.atomic_num ?? 6) !== 6).length;
      if (heteroTermCount < 2) continue;
    }
    if (isSeedHeteroAnion) {
      const otherSameHetero = parity0Atoms.filter((id) => id !== seed.id && atomMap.get(id)?.atomic_num === seed.atomic_num);
      if (otherSameHetero.length === 0) continue;
    }

    const atomIds = Array.from(atomParity.keys());
    const chargeAtomIds = atomIds.filter((id) => atomParity.get(id) === 0);
    const extraPi = seed.formal_charge === -1 ? 2 : (seed.radical_electrons ?? 0) > 0 ? 1 : 0;
    const piElectrons = doubleBondSet.size * 2 + extraPi;

    // 若奇位碳之间存在直接闭合单键形成全 sp2 奇元环且为 4n 反芳香性（如环戊二烯阳离子 5c-4π），则跳过
    const chargeSet = new Set(chargeAtomIds);
    let formsClosedOddRing = false;
    for (const cid of chargeAtomIds) {
      for (const e of adj.get(cid) ?? []) {
        if (e.bond.order === 1 && !bondSet.has(e.bond.id) && chargeSet.has(e.to)) {
          formsClosedOddRing = true;
          break;
        }
      }
      if (formsClosedOddRing) break;
    }
    if (formsClosedOddRing && piElectrons % 4 === 0) continue;

    const centers = atomIds.length;
    const bondIds = Array.from(bondSet);
    const formula = formatPiNotation(centers, piElectrons);
    const centerAtomId =
      centers === 3 ? (atomIds.find((id) => atomParity.get(id) === 1) ?? seed.id) : seed.id;
    const tooltip =
      centers === 3 && extraPi === 1
        ? `${formula} 烯丙基自由基离域大π键（3 中心 3 电子，SOMO 节面在中心碳，自旋定域于两端碳）`
        : centers === 3
          ? `${formula} 烯丙基离域大π键（3 中心 ${piElectrons} 电子）`
          : `${formula} 多中心共轭离域大π键（${centers} 中心 ${piElectrons} 电子，电荷离域于 ${chargeAtomIds.length} 个共振位点）`;

    // 检测该共轭链是否为无分支路径且完整嵌入单个 5–8 元环内（如 Wheland σ-络合物 5c-4π 嵌入六元环），
    // 若是，记录有序共轭链与完整环顶点以供渲染器绘制平滑环内圆弧（IUPAC GR-6.5）
    let ringAtomIds: number[] | undefined;
    let orderedAtomIds: number[] | undefined;
    if (centers >= 3 && bondSet.size === centers - 1) {
      const grpAdj = new Map<number, number[]>();
      for (const id of atomIds) grpAdj.set(id, []);
      for (const b of graph.bonds) {
        if (!bondSet.has(b.id)) continue;
        grpAdj.get(b.from)?.push(b.to);
        grpAdj.get(b.to)?.push(b.from);
      }
      const endpoints = atomIds.filter((id) => (grpAdj.get(id)?.length ?? 0) === 1);
      const isSimplePath =
        endpoints.length === 2 &&
        atomIds.every((id) => (grpAdj.get(id)?.length ?? 0) <= 2);
      if (isSimplePath) {
        const path: number[] = [endpoints[0]];
        let prev = -1;
        let cur = endpoints[0];
        while (path.length < centers) {
          const nxt = (grpAdj.get(cur) ?? []).find((x) => x !== prev);
          if (nxt === undefined) break;
          path.push(nxt);
          prev = cur;
          cur = nxt;
        }
        if (path.length === centers) {
          orderedAtomIds = path;
          const pathSet = new Set(path);
          const startEnd = path[0];
          const finishEnd = path[path.length - 1];
          // 先检测首尾端点是否直接以闭合单键相连（桥长为 0，形成 5–8 元全 sp2 闭合奇元自由基环，如孤立 C5H5•）
          const closingEdge = (adj.get(finishEnd) ?? []).find(
            (e) =>
              e.to === startEnd &&
              e.bond.order === 1 &&
              !bondSet.has(e.bond.id) &&
              isAvailableConjugatedEdge(e.bond)
          );
          if (closingEdge && centers >= 5 && centers <= 8) {
            bondSet.add(closingEdge.bond.id);
            bondIds.push(closingEdge.bond.id);
            ringAtomIds = [...path];
          } else {
            // 在图外层寻找连接两端的 1–3 个非共轭环原子形成 5–8 元小环（如 Wheland σ-络合物）
            const bfsQ: Array<{ id: number; trail: number[] }> = [{ id: finishEnd, trail: [] }];
            const seenExt = new Set<number>([finishEnd]);
            let bridge: number[] | null = null;
            while (bfsQ.length > 0 && !bridge) {
              const { id, trail } = bfsQ.shift()!;
              if (trail.length >= 3) continue;
              for (const e of adj.get(id) ?? []) {
                const nb = e.to;
                if (nb === startEnd && trail.length >= 1) {
                  bridge = trail;
                  break;
                }
                if (pathSet.has(nb) || seenExt.has(nb)) continue;
                if ((atomMap.get(nb)?.atomic_num ?? 0) <= 1) continue;
                seenExt.add(nb);
                bfsQ.push({ id: nb, trail: [...trail, nb] });
              }
            }
            if (bridge && centers + bridge.length >= 5 && centers + bridge.length <= 8) {
              ringAtomIds = [...path, ...bridge];
            }
          }
        }
      }
    }

    // 若未落在单个 5–8 元环内（!ringAtomIds），禁止把跨稠环体系的残余环键当作开放锯齿链绘制
    if (!ringAtomIds) {
      let ringEdgeCount = 0;
      const bondById = new Map(graph.bonds.map((b) => [b.id, b]));
      for (const bid of bondIds) {
        const b = bondById.get(bid);
        if (!b) continue;
        const seen = new Set<number>([b.from]);
        const q: number[] = [b.from];
        let inCycle = false;
        while (q.length > 0 && !inCycle) {
          const cur = q.shift()!;
          for (const e of adj.get(cur) ?? []) {
            if (e.bond.id === bid) continue;
            if ((atomMap.get(e.to)?.atomic_num ?? 0) <= 1) continue;
            if (e.to === b.to) {
              inCycle = true;
              break;
            }
            if (!seen.has(e.to)) {
              seen.add(e.to);
              q.push(e.to);
            }
          }
        }
        if (inCycle) ringEdgeCount += 1;
      }
      if (ringEdgeCount >= 2) continue;
    }

    const group: AcyclicDelocalizedGroup = {
      centerAtomId,
      atomIds,
      chargeAtomIds,
      ringAtomIds,
      orderedAtomIds,
      bondIds,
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
  }

  // 2c. 对称线性累积三原子 1,3-偶极/阴离子共轭（如叠氮根 N₃⁻: [N⁻]=[N⁺]=[N⁻] 及共振式 [N²⁻]–[N⁺]≡N）
  for (const center of graph.atoms) {
    if (center.atomic_num === 1 || center.atomic_num <= 0) continue;
    const heavyEdges = (adj.get(center.id) ?? []).filter(
      (e) =>
        !aromaticBondIds.has(e.bond.id) &&
        !acyclicBondMap.has(e.bond.id) &&
        (atomMap.get(e.to)?.atomic_num ?? 0) > 1
    );
    if (heavyEdges.length !== 2) continue;
    const o0 = heavyEdges[0].bond.order;
    const o1 = heavyEdges[1].bond.order;
    const isCumuleneOrders =
      (o0 === 2 && o1 === 2) || (o0 === 3 && o1 === 1) || (o0 === 1 && o1 === 3);
    if (!isCumuleneOrders) continue;
    const t1 = atomMap.get(heavyEdges[0].to);
    const t2 = atomMap.get(heavyEdges[1].to);
    if (!t1 || !t2) continue;
    if (countHeavyDegree(t1.id) !== 1 || countHeavyDegree(t2.id) !== 1) continue;
    if (t1.atomic_num !== t2.atomic_num || countTotalH(t1) !== countTotalH(t2)) continue;
    // 仅针对含形式电荷/等价共振杂原子三原子线性体系（如 N₃⁻，排除普通中性 CO₂）
    const hasNetOrDipole =
      center.formal_charge !== 0 || t1.formal_charge !== 0 || t2.formal_charge !== 0;
    if (!hasNetOrDipole) continue;
    const formula = formatPiTerms([{ count: 2, centers: 3, piElectrons: 4 }]);
    const tooltip = `${formula} 双正交线性三中心四电子离域大π键（共 8 个 π 电子）`;
    const group: AcyclicDelocalizedGroup = {
      centerAtomId: center.id,
      atomIds: [t1.id, center.id, t2.id],
      chargeAtomIds: [t1.id, t2.id],
      orderedAtomIds: [t1.id, center.id, t2.id],
      isLinearCumulene: true,
      orthogonalPiCount: 2,
      bondIds: [heavyEdges[0].bond.id, heavyEdges[1].bond.id],
      centers: 3,
      piElectrons: 4,
      formula,
      tooltip,
    };
    acyclicGroups.push(group);
    for (const bid of group.bondIds) {
      acyclicBondMap.set(bid, group);
      bondTooltipMap.set(bid, tooltip);
    }
  }

  // 快照纯 Clar 多环覆盖键（在合并用户自定义单个大 π 环之前），确保单个自定义环仍保持 inside-ring
  const clarMultiRingBondIds = new Set(Array.from(clarBondOrderOverrides.keys()).filter((bid) => !macroLocalizedBondIds.has(bid)));

  // 3. 合并用户在 2D/3D 编辑器中手动创建的自定义大 π 键 / 一键芳香化体系
  for (const cp of graph.custom_pi_systems ?? []) {
    const validBonds = cp.bond_ids.filter((bid) => graph.bonds.some((b) => b.id === bid));
    const validAtoms = cp.atom_ids.filter((aid) => atomMap.has(aid));
    if (validBonds.length < 2 || validAtoms.length < 3) continue;
    const piE = Math.max(2, Math.round(cp.pi_electrons || validAtoms.length));
    const formula = formatPiNotation(validAtoms.length, piE);
    const tooltip = `自定义大 π 键 ${formula}（${validAtoms.length} 中心 ${piE} 电子）`;
    const bondSet = new Set(validBonds);

    if (cp.is_ring && validAtoms.length >= 3) {
      for (let i = aromaticRings.length - 1; i >= 0; i--) {
        if (
          aromaticRings[i].bondIds.length === validBonds.length &&
          aromaticRings[i].bondIds.every((bid) => bondSet.has(bid))
        ) {
          aromaticRings.splice(i, 1);
        }
      }
      aromaticRings.push({
        atomIds: validAtoms,
        bondIds: validBonds,
        size: validAtoms.length,
        piElectrons: piE,
        formula,
        tooltip,
      });
      for (const bid of validBonds) {
        aromaticBondIds.add(bid);
        clarBondOrderOverrides.set(bid, 1);
        bondTooltipMap.set(bid, tooltip);
      }
    } else {
      const localAdj = new Map<number, number[]>();
      for (const aid of validAtoms) localAdj.set(aid, []);
      for (const bid of validBonds) {
        const b = graph.bonds.find((x) => x.id === bid);
        if (!b) continue;
        localAdj.get(b.from)?.push(b.to);
        localAdj.get(b.to)?.push(b.from);
      }
      const endpoints = validAtoms.filter((aid) => (localAdj.get(aid)?.length ?? 0) === 1);
      let orderedAtomIds: number[] | undefined;
      if (endpoints.length === 2 && validAtoms.every((aid) => (localAdj.get(aid)?.length ?? 0) <= 2)) {
        const walk: number[] = [endpoints[0]];
        let prev = -1;
        let cur = endpoints[0];
        while (walk.length < validAtoms.length) {
          const nxt = (localAdj.get(cur) ?? []).find((v) => v !== prev);
          if (nxt === undefined) break;
          walk.push(nxt);
          prev = cur;
          cur = nxt;
        }
        if (walk.length === validAtoms.length) orderedAtomIds = walk;
      }
      const centerAtomId =
        validAtoms.reduce((best, aid) =>
          (localAdj.get(aid)?.length ?? 0) > (localAdj.get(best)?.length ?? 0) ? aid : best
        , validAtoms[0]);
      const group: AcyclicDelocalizedGroup = {
        centerAtomId,
        atomIds: validAtoms,
        orderedAtomIds,
        bondIds: validBonds,
        centers: validAtoms.length,
        piElectrons: piE,
        formula,
        tooltip,
      };
      acyclicGroups.push(group);
      for (const bid of validBonds) {
        acyclicBondMap.set(bid, group);
        clarBondOrderOverrides.set(bid, 1);
        bondTooltipMap.set(bid, tooltip);
      }
    }
  }

  // 4. 方案一：统一 Πₘⁿ 统计口径为「整个连通共轭体系」（保留 Clar 图形，不隐藏任何 Πₘⁿ）
  const piSystemLabels: PiSystemLabelSpec[] = [];
  {
    const bondById = new Map<number, BondEdge>(graph.bonds.map((b) => [b.id, b]));
    const unitAtoms: number[][] = [];
    const unitBonds: number[][] = [];
    const unitMeta: Array<{
      kind: 'ring' | 'clar-arrow' | 'clar-override' | 'open-shell' | 'acyclic';
      centers: number;
      piElectrons: number;
      orthogonalPiCount?: number;
      ringAtomIds?: number[];
      tooltip: string;
    }> = [];

    for (const r of aromaticRings) {
      unitAtoms.push([...r.atomIds]);
      unitBonds.push([...r.bondIds]);
      unitMeta.push({
        kind: 'ring',
        centers: r.size,
        piElectrons: r.piElectrons,
        ringAtomIds: [...r.atomIds],
        tooltip: r.tooltip,
      });
    }
    for (const arr of clarMigrationArrows) {
      const aSet = new Set<number>();
      for (const seq of arr.ringAtomSeq) for (const id of seq) aSet.add(id);
      if (aSet.size >= 3) {
        const bIds: number[] = [];
        for (const b of graph.bonds) {
          if (aSet.has(b.from) && aSet.has(b.to)) bIds.push(b.id);
        }
        unitAtoms.push(Array.from(aSet));
        unitBonds.push(bIds);
        unitMeta.push({
          kind: 'clar-arrow',
          centers: aSet.size,
          piElectrons: aSet.size,
          tooltip: arr.tooltip,
        });
      }
    }
    if (clarMultiRingBondIds.size > 0) {
      // 按纯 Clar 多环覆盖键分成连通分量（避免把两张不相连的稠环分子合并，也不误吞单个自定义大 π 环）
      const overrideAtomSet = new Set<number>();
      const overrideAdj = new Map<number, number[]>();
      const overrideBondIds = Array.from(clarMultiRingBondIds);
      for (const bid of overrideBondIds) {
        const b = bondById.get(bid);
        if (!b) continue;
        overrideAtomSet.add(b.from);
        overrideAtomSet.add(b.to);
        if (!overrideAdj.has(b.from)) overrideAdj.set(b.from, []);
        if (!overrideAdj.has(b.to)) overrideAdj.set(b.to, []);
        overrideAdj.get(b.from)!.push(b.to);
        overrideAdj.get(b.to)!.push(b.from);
      }
      const seenO = new Set<number>();
      for (const start of overrideAtomSet) {
        if (seenO.has(start)) continue;
        const cAtoms: number[] = [];
        const stack = [start];
        seenO.add(start);
        while (stack.length > 0) {
          const u = stack.pop()!;
          cAtoms.push(u);
          for (const v of overrideAdj.get(u) ?? []) {
            if (!seenO.has(v)) {
              seenO.add(v);
              stack.push(v);
            }
          }
        }
        const cSet = new Set(cAtoms);
        const cBonds = overrideBondIds.filter((bid) => {
          const b = bondById.get(bid);
          return Boolean(b && cSet.has(b.from) && cSet.has(b.to));
        });
        if (cAtoms.length >= 3) {
          unitAtoms.push(cAtoms);
          unitBonds.push(cBonds);
          unitMeta.push({
            kind: 'clar-override',
            centers: cAtoms.length,
            piElectrons: cAtoms.length,
            tooltip: `连通共轭多环体系（${cAtoms.length} 中心）`,
          });
        }
      }
    }
    if (openShellClar && openShellClar.radicalAtomIds.length > 0) {
      // 将开壳双自由基位点与所连接的芳香/共轭单元通过图连通并入同一体系（如 Chichibabin Π₃₈³⁸）
      const conjAtomsAll = new Set<number>();
      for (const arr of unitAtoms) for (const id of arr) conjAtomsAll.add(id);
      for (const id of openShellClar.radicalAtomIds) conjAtomsAll.add(id);
      // 广度优先沿共轭原子收集整条开壳共轭链
      const seed = openShellClar.radicalAtomIds[0];
      const radComp = new Set<number>([seed]);
      const q = [seed];
      while (q.length > 0) {
        const u = q.pop()!;
        for (const e of adj.get(u) ?? []) {
          if (conjAtomsAll.has(e.to) && !radComp.has(e.to)) {
            radComp.add(e.to);
            q.push(e.to);
          }
        }
      }
      // 保证所有 radicalAtomIds 均纳入
      for (const id of openShellClar.radicalAtomIds) radComp.add(id);
      const bIds: number[] = [];
      for (const b of graph.bonds) {
        if (radComp.has(b.from) && radComp.has(b.to)) bIds.push(b.id);
      }
      unitAtoms.push(Array.from(radComp));
      unitBonds.push(bIds);
      unitMeta.push({
        kind: 'open-shell',
        centers: radComp.size,
        piElectrons: radComp.size,
        tooltip: openShellClar.tooltip,
      });
    }
    for (const grp of acyclicGroups) {
      unitAtoms.push([...grp.atomIds]);
      unitBonds.push([...grp.bondIds]);
      unitMeta.push({
        kind: 'acyclic',
        centers: grp.centers,
        piElectrons: grp.piElectrons,
        orthogonalPiCount: grp.orthogonalPiCount,
        ringAtomIds: grp.ringAtomIds ? [...grp.ringAtomIds] : undefined,
        tooltip: grp.tooltip,
      });
    }

    // 并查集合并共享原子的所有单元（如 Clar 多环体系、交叉共轭环系、开壳多环体系）
    const nU = unitAtoms.length;
    const parent = Array.from({ length: nU }, (_, i) => i);
    const find = (x: number): number => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const unite = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    const atomOwner = new Map<number, number>();
    for (let i = 0; i < nU; i++) {
      for (const aid of unitAtoms[i]) {
        const prev = atomOwner.get(aid);
        if (prev !== undefined) unite(prev, i);
        else atomOwner.set(aid, i);
      }
    }
    // 合并通过双键/芳香键直接相连的非环/自由基单元（不合并仅通过单键相连的两个独立苯环，除非属于同一 openShellClar）
    for (const b of graph.bonds) {
      const u1 = atomOwner.get(b.from);
      const u2 = atomOwner.get(b.to);
      if (u1 === undefined || u2 === undefined || find(u1) === find(u2)) continue;
      if (b.order >= 2) {
        unite(u1, u2);
      }
    }

    const compMap = new Map<number, number[]>();
    for (let i = 0; i < nU; i++) {
      const r = find(i);
      if (!compMap.has(r)) compMap.set(r, []);
      compMap.get(r)!.push(i);
    }

    let lblIdx = 0;
    for (const memberIdxs of compMap.values()) {
      const sysAtomSet = new Set<number>();
      const sysBondSet = new Set<number>();
      let hasClarOrMultiRing = false;
      let hasOpenShell = false;
      let hasAcyclic = false;
      let ringUnitCount = 0;
      let singleRingAtomIds: number[] | undefined;

      for (const mi of memberIdxs) {
        const meta = unitMeta[mi];
        if (meta.kind === 'clar-arrow' || meta.kind === 'clar-override') {
          hasClarOrMultiRing = true;
        }
        if (meta.kind === 'open-shell') hasOpenShell = true;
        if (meta.kind === 'acyclic') hasAcyclic = true;
        if (meta.kind === 'ring') {
          ringUnitCount += 1;
          singleRingAtomIds = meta.ringAtomIds;
        } else if (meta.kind === 'acyclic' && meta.ringAtomIds && meta.ringAtomIds.length >= 5) {
          singleRingAtomIds = meta.ringAtomIds;
        }
        for (const aid of unitAtoms[mi]) sysAtomSet.add(aid);
        for (const bid of unitBonds[mi]) sysBondSet.add(bid);
      }

      const sysAtomIds = Array.from(sysAtomSet);
      const sysBondIds = Array.from(sysBondSet);

      // 严格基于诱导共价子图的独立环数（Euler 公式 R = E - V + C）区分真正单环与双环/多环融合体系：
      // 例如薁（5+7 双环，10 原子 11 键 → R = 2）虽为单个 10π 外周圈，但本质是非单环结构，
      // 必须与萘、蒽、五并苯等所有多环体系一致，统一将 Πₘⁿ 标在体系正下方（below-system），仅真单环（R === 1）才进环心。
      let inducedCovBondCount = 0;
      const indAdj = new Map<number, number[]>();
      for (const id of sysAtomSet) indAdj.set(id, []);
      for (const b of graph.bonds) {
        if (!isCovalentStructuralBond(b)) continue;
        if (sysAtomSet.has(b.from) && sysAtomSet.has(b.to)) {
          inducedCovBondCount += 1;
          indAdj.get(b.from)?.push(b.to);
          indAdj.get(b.to)?.push(b.from);
        }
      }
      const indVis = new Set<number>();
      let inducedComps = 0;
      for (const id of sysAtomSet) {
        if (indVis.has(id)) continue;
        inducedComps += 1;
        const st = [id];
        indVis.add(id);
        while (st.length > 0) {
          const u = st.pop()!;
          for (const v of indAdj.get(u) ?? []) {
            if (!indVis.has(v)) {
              indVis.add(v);
              st.push(v);
            }
          }
        }
      }
      const topoRingCount = Math.max(0, inducedCovBondCount - sysAtomSet.size + inducedComps);

      // 若该连通分量严格为单环（topoRingCount === 1，无内部共有键/桥键，如苯/吡啶/环丙烯正离子/Cp⁻/单环 Wheland）→ 圈内标注
      const isSingleStandaloneRing =
        topoRingCount === 1 &&
        memberIdxs.length === 1 &&
        (unitMeta[memberIdxs[0]].kind === 'ring' ||
          (unitMeta[memberIdxs[0]].kind === 'acyclic' &&
            Boolean(unitMeta[memberIdxs[0]].ringAtomIds && unitMeta[memberIdxs[0]].ringAtomIds!.length >= 5)));

      // 计算连通体系的总中心数 m 与总 π 电子数 n
      let centers = sysAtomIds.length;
      let piElectrons = 0;
      let tooltip = '';
      if (memberIdxs.length === 1 && !hasClarOrMultiRing && !hasOpenShell) {
        const m0 = unitMeta[memberIdxs[0]];
        centers = m0.centers;
        piElectrons = m0.piElectrons;
        tooltip = m0.tooltip;
      } else {
        // 多环 Clar 体系 / 开壳体系 / 混合共轭体系：从原始图精确核算 π 电子总量（杜绝重复或遗漏）
        const doubleBondedAtoms = new Set<number>();
        let piFromBonds = 0;
        for (const b of graph.bonds) {
          if (!sysAtomSet.has(b.from) || !sysAtomSet.has(b.to)) continue;
          if (b.order >= 2) {
            piFromBonds += 2;
            doubleBondedAtoms.add(b.from);
            doubleBondedAtoms.add(b.to);
          }
        }
        let piFromLoneOrRad = 0;
        for (const aid of sysAtomIds) {
          const a = atomMap.get(aid);
          if (!a) continue;
          if ((a.radical_electrons || 0) > 0) {
            piFromLoneOrRad += a.radical_electrons || 0;
          } else if (!doubleBondedAtoms.has(aid)) {
            if (a.atomic_num === 7 || a.atomic_num === 8 || a.atomic_num === 16 || a.atomic_num === 15 || a.atomic_num === 34) {
              if ((a.formal_charge || 0) <= 0) piFromLoneOrRad += 2;
            } else if (a.atomic_num === 6 && (a.formal_charge || 0) < 0) {
              piFromLoneOrRad += 2;
            } else if (hasOpenShell && openShellClar?.radicalAtomIds.includes(aid)) {
              piFromLoneOrRad += 1;
            }
          }
        }
        // 对于闭合双自由基/闭壳芳烃（如 Chichibabin / 并七苯），确保计入闭壳 Kekulé 等价电子总数
        piElectrons = Math.max(2, piFromBonds + piFromLoneOrRad);
        if (hasOpenShell && openShellClar && piElectrons === sysAtomIds.length - openShellClar.unpairedElectrons) {
          piElectrons = sysAtomIds.length;
        }
        const formulaTmp = formatPiNotation(centers, piElectrons);
        const sysKindLabel = hasOpenShell
          ? '开壳共轭多环体系'
          : hasClarOrMultiRing || ringUnitCount > 1
            ? '连通稠环共轭体系（Clar 规则 + 全局 π 统计）'
            : '非环/部分环离域共轭体系';
        tooltip = `${sysKindLabel}：总计 ${formulaTmp}（${centers} 个共轭中心，${piElectrons} 个 π 电子）`;
      }

      // 判定是否为多环 Clar 体系：单环且无 clar-arrow/clar-override/open-shell/额外环才进圈内；
      // 萘（单 Clar 圈 + 1 迁移箭头/override 覆盖 10 碳）、蒽、菲、[6]helicene、[7]acene、Chichibabin、C60 全部置正下方！
      const placement: 'inside-ring' | 'below-system' =
        isSingleStandaloneRing && !hasClarOrMultiRing && !hasOpenShell && ringUnitCount <= 1
          ? 'inside-ring'
          : 'below-system';

      const orthoCount =
        memberIdxs.length === 1 && !hasClarOrMultiRing && !hasOpenShell
          ? Math.max(1, unitMeta[memberIdxs[0]].orthogonalPiCount ?? 1)
          : 1;
      const terms = orthoCount > 1 ? [{ count: orthoCount, centers, piElectrons }] : undefined;
      const formula = terms ? formatPiTerms(terms) : formatPiNotation(centers, piElectrons);
      piSystemLabels.push({
        id: `pi-sys-${lblIdx++}`,
        placement,
        centers,
        piElectrons,
        terms,
        atomIds: sysAtomIds,
        bondIds: sysBondIds,
        ringAtomIds: placement === 'inside-ring' ? singleRingAtomIds : undefined,
        isAcyclic: hasAcyclic && ringUnitCount === 0 && !hasClarOrMultiRing,
        formula,
        tooltip,
      });
    }
  }

  // 4b. 统一汇总规则（v1.3.2）：
  // 唯一例外：全分子重原子共价拓扑环数 R_mol === 1 且全分子仅 1 个离域体系（真单环如苯/吡啶/吡咯/Cp⁻/䓬⁺）→ 放环心（inside-ring）。
  // 其余全部体系（多环、多组分离子对、单环+环外共轭、开链体系、二茂铁等）→ 统一合并为 1 条底部汇总标注（below-system），
  // 按 (centers 降序, piElectrons 降序) 排列，同类项合并系数，如 `3Π₁₀¹⁰ + 4Π₆⁶`、`Π₁₀¹⁰ + Π₆⁶`、`2Π₆⁶`、`2Π₅⁶`。
  if (piSystemLabels.length > 0) {
    const heavyAtomSet = new Set(
      graph.atoms.filter((a) => a.atomic_num > 1).map((a) => a.id)
    );
    let molCovBonds = 0;
    const molAdj = new Map<number, number[]>();
    for (const id of heavyAtomSet) molAdj.set(id, []);
    for (const b of graph.bonds) {
      if (!isCovalentStructuralBond(b)) continue;
      if (heavyAtomSet.has(b.from) && heavyAtomSet.has(b.to)) {
        molCovBonds += 1;
        molAdj.get(b.from)?.push(b.to);
        molAdj.get(b.to)?.push(b.from);
      }
    }
    const molVis = new Set<number>();
    let molComps = 0;
    for (const id of heavyAtomSet) {
      if (molVis.has(id)) continue;
      molComps += 1;
      const st = [id];
      molVis.add(id);
      while (st.length > 0) {
        const u = st.pop()!;
        for (const v of molAdj.get(u) ?? []) {
          if (!molVis.has(v)) {
            molVis.add(v);
            st.push(v);
          }
        }
      }
    }
    const molRingCount = Math.max(0, molCovBonds - heavyAtomSet.size + molComps);
    const keepSingleInsideRing =
      molRingCount === 1 &&
      piSystemLabels.length === 1 &&
      piSystemLabels[0].placement === 'inside-ring';

    if (!keepSingleInsideRing) {
      const termMap = new Map<string, PiFormulaTerm>();
      const allAtomIds = new Set<number>();
      const allBondIds = new Set<number>();
      let allAcyclic = true;
      for (const lbl of piSystemLabels) {
        const lblTerms =
          lbl.terms && lbl.terms.length > 0
            ? lbl.terms
            : [{ count: 1, centers: lbl.centers, piElectrons: lbl.piElectrons }];
        for (const t of lblTerms) {
          const k = `${t.centers}:${t.piElectrons}`;
          const prev = termMap.get(k);
          if (prev) prev.count += t.count;
          else termMap.set(k, { count: t.count, centers: t.centers, piElectrons: t.piElectrons });
        }
        for (const aid of lbl.atomIds) allAtomIds.add(aid);
        for (const bid of lbl.bondIds) allBondIds.add(bid);
        if (!lbl.isAcyclic) allAcyclic = false;
      }
      const terms = Array.from(termMap.values()).sort(
        (a, b) => b.centers - a.centers || b.piElectrons - a.piElectrons
      );
      const mergedFormula = formatPiTerms(terms);
      const primary = terms[0];
      const mergedTooltip =
        terms.length === 1 && primary.count === 1
          ? piSystemLabels[0].tooltip
          : `全分子离域 π 体系汇总：${mergedFormula}（按中心数降序合并，共 ${piSystemLabels.length} 个离域单元）`;
      piSystemLabels.splice(0, piSystemLabels.length, {
        id: 'pi-sys-0',
        placement: 'below-system',
        centers: primary.centers,
        piElectrons: primary.piElectrons,
        terms,
        atomIds: Array.from(allAtomIds),
        bondIds: Array.from(allBondIds),
        isAcyclic: allAcyclic,
        formula: mergedFormula,
        tooltip: mergedTooltip,
      });
    }
  }

  return {
    aromaticRings,
    aromaticBondIds,
    clarBondOrderOverrides,
    clarMigrationArrows,
    openShellClar,
    acyclicGroups,
    acyclicBondMap,
    bondTooltipMap,
    piSystemLabels,
  };
}

/**
 * 从 2D/3D 编辑器当前选中的原子集合构造自定义大 π 键 / 一键芳香化体系：
 * - 自动提取两端均在选区内的化学键（需 ≥ 2 根键）；
 * - 若选中的键恰好构成闭合单环，则标记 is_ring = true 并按环序排列原子；否则作为开放共轭/星型离域大 π 键。
 */
export function buildCustomPiSystemFromSelection(
  graph: ChemGraph,
  selectedAtomIds: number[],
  piElectrons: number
): CustomPiSystem | null {
  const selSet = new Set(selectedAtomIds);
  const subBonds = graph.bonds.filter((b) => selSet.has(b.from) && selSet.has(b.to));
  if (subBonds.length < 2) return null;

  const adj = new Map<number, number[]>();
  for (const b of subBonds) {
    if (!adj.has(b.from)) adj.set(b.from, []);
    if (!adj.has(b.to)) adj.set(b.to, []);
    adj.get(b.from)!.push(b.to);
    adj.get(b.to)!.push(b.from);
  }
  const involvedAtoms = Array.from(adj.keys());
  if (involvedAtoms.length < 3) return null;

  const allDeg2 = involvedAtoms.every((id) => (adj.get(id)?.length ?? 0) === 2);
  let isRing = false;
  let orderedAtoms = involvedAtoms;
  if (allDeg2 && subBonds.length === involvedAtoms.length) {
    const start = involvedAtoms[0];
    const walk: number[] = [start];
    let prev = -1;
    let cur = start;
    while (walk.length < involvedAtoms.length) {
      const nxt = (adj.get(cur) ?? []).find((v) => v !== prev);
      if (nxt === undefined || nxt === start) break;
      walk.push(nxt);
      prev = cur;
      cur = nxt;
    }
    if (walk.length === involvedAtoms.length && (adj.get(walk[walk.length - 1]) ?? []).includes(start)) {
      isRing = true;
      orderedAtoms = walk;
    }
  }

  const piE = Math.max(2, Math.round(Number.isFinite(piElectrons) ? piElectrons : orderedAtoms.length));
  return {
    id: `cpi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    atom_ids: orderedAtoms,
    bond_ids: subBonds.map((b) => b.id),
    pi_electrons: piE,
    is_ring: isRing,
    label: formatPiNotation(orderedAtoms.length, piE),
  };
}
