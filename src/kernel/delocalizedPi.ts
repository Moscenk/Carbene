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
  /** 承载形式电荷/自旋的共振位点原子 ID（如 Wheland 5 中心阳离子的邻/对/邻 3 碳、羧酸根的 2 端基氧） */
  chargeAtomIds?: number[];
  /** 若该离域片段完整落在单个 5–8 元环内（如 Wheland σ-络合物），记录该环顶点序列以绘制平滑环内圆弧 */
  ringAtomIds?: number[];
  /** 沿共轭链从一端到另一端的有序原子 ID（用于计算环内圆弧起止角） */
  orderedAtomIds?: number[];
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

export interface DelocalizedPiAnalysis {
  aromaticRings: AromaticRingVisual[];
  aromaticBondIds: Set<number>;
  /** 稠环芳烃按 Clar π-六隅体规则求解后的剩余局域单/双键覆盖表（保证与 Clar 圆圈严格自洽） */
  clarBondOrderOverrides: Map<number, 1 | 2>;
  /** Clar 多解情形下的迁移六隅体虚线箭头（如萘、蒽、并四苯、晕苯、六螺烯等） */
  clarMigrationArrows: ClarMigrationArrow[];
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

  // 1b. 稠环芳烃 Clar π-六隅体规则（最大化互不共享原子的 6 元芳环圆圈数，且剩余 1π 原子存在完整 Kekulé 完美匹配）
  const countTotalHLocal = (atom: AtomNode): number => {
    const explicitH = (adj.get(atom.id) ?? []).filter(
      (e) => atomMap.get(e.to)?.atomic_num === 1
    ).length;
    return (atom.implicit_h ?? 0) + explicitH;
  };
  const contributesOnePi = (atom: AtomNode | undefined): boolean => {
    if (!atom) return false;
    if (atom.atomic_num === 6) return atom.formal_charge === 0 && (atom.radical_electrons ?? 0) === 0;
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

  // 将 selectedRings 按共享原子划分为稠环连通分量
  const clarBondOrderOverrides = new Map<number, 1 | 2>();
  const clarMigrationArrows: ClarMigrationArrow[] = [];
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
    const compAtomSet = new Set<number>();
    const compBondIdSet = new Set<number>();
    const atomRingFreq = new Map<number, number>();
    for (const r of compRings) {
      for (const aid of r.atomIds) {
        compAtomSet.add(aid);
        atomRingFreq.set(aid, (atomRingFreq.get(aid) ?? 0) + 1);
      }
      for (const bid of r.bondIds) compBondIdSet.add(bid);
    }

    const compOnePiAtoms = Array.from(compAtomSet).filter((id) => contributesOnePi(atomMap.get(id)));
    const compEdges: Array<{ id: number; u: number; v: number }> = [];
    for (const b of graph.bonds) {
      if (compBondIdSet.has(b.id) && compAtomSet.has(b.from) && compAtomSet.has(b.to)) {
        compEdges.push({ id: b.id, u: b.from, v: b.to });
      }
    }

    // 候选 Clar 六隅体：分量内所有 6 元全 1π 芳环，按外围非共享原子数降序（端环优先）
    const candidates = compRings
      .filter((r) => r.size === 6 && r.atomIds.every((id) => contributesOnePi(atomMap.get(id))))
      .map((r) => ({
        ring: r,
        atomSet: new Set(r.atomIds),
        outerScore: r.atomIds.filter((id) => (atomRingFreq.get(id) ?? 0) === 1).length,
      }))
      .sort((a, b) => b.outerScore - a.outerScore);

    if (candidates.length === 0) {
      for (const r of compRings) finalSelectedRings.push(r);
      continue;
    }

    // 枚举所有达到最大 Clar 六隅体数的合法解（以识别多解迁移六隅体）
    interface ClarSolution {
      indices: number[];
      matching: Set<number>;
      outerScore: number;
    }
    let maxClarCount = 0;
    let allMaxSolutions: ClarSolution[] = [];
    let searchBudget = 8192;
    const usedAtoms = new Set<number>();
    const currentIndices: number[] = [];

    const searchClarAll = (idx: number, curOuter: number) => {
      if (searchBudget <= 0) return;
      searchBudget -= 1;

      const remainingPossible = candidates.length - idx;
      if (currentIndices.length + remainingPossible < maxClarCount) return;

      if (idx === candidates.length) {
        if (currentIndices.length === 0 || currentIndices.length < maxClarCount) return;
        const remVertices = compOnePiAtoms.filter((id) => !usedAtoms.has(id));
        const matching = findPerfectMatching(remVertices, compEdges);
        if (!matching) return;
        if (currentIndices.length > maxClarCount) {
          maxClarCount = currentIndices.length;
          allMaxSolutions = [{ indices: [...currentIndices], matching, outerScore: curOuter }];
        } else if (allMaxSolutions.length < 64) {
          allMaxSolutions.push({ indices: [...currentIndices], matching, outerScore: curOuter });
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
        searchClarAll(idx + 1, curOuter + cand.outerScore);
        currentIndices.pop();
        for (const aid of cand.atomSet) usedAtoms.delete(aid);
      }
      searchClarAll(idx + 1, curOuter);
    };

    searchClarAll(0, 0);

    if (allMaxSolutions.length === 0) {
      for (const r of compRings) finalSelectedRings.push(r);
      continue;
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
    const coveredRingIdx = new Set<number>();

    if (allMaxSolutions.length === 1) {
      for (const ci of chosenSol.indices) coveredRingIdx.add(ci);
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
            for (const ci of pathIdx) coveredRingIdx.add(ci);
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
          for (const ci of chosenSol.indices) coveredRingIdx.add(ci);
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
          for (const ci of chosenSol.indices) coveredRingIdx.add(ci);
        }
      }
    }

    const coveredBondIds = new Set<number>();
    for (const ci of chosenSol.indices) {
      finalSelectedRings.push(candidates[ci].ring);
    }
    for (const ci of coveredRingIdx) {
      for (const bid of candidates[ci].ring.bondIds) coveredBondIds.add(bid);
    }
    // 仅在未被 Clar 圆圈或迁移箭头覆盖的剩余区域画局域双键；迁移环内的边全部画单键避免与迁移箭头冲突
    for (const e of compEdges) {
      if (coveredBondIds.has(e.id)) {
        clarBondOrderOverrides.set(e.id, 1);
      } else {
        clarBondOrderOverrides.set(e.id, chosenSol.matching.has(e.id) ? 2 : 1);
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

  // 2b. 通用连续奇数中心共轭碳离子 / 自由基（3 中心烯丙基、5 中心 Wheland σ-络合物 / 戊二烯基、7 中心庚三烯基及交叉共轭体系）
  const hasTripleBond = (atomId: number): boolean =>
    (adj.get(atomId) ?? []).some((e) => e.bond.order === 3);
  const isNeutralSp2Carbon = (atom: AtomNode | undefined): atom is AtomNode => {
    if (!atom || atom.atomic_num !== 6) return false;
    if (atom.formal_charge !== 0 || (atom.radical_electrons ?? 0) !== 0) return false;
    if (hasTripleBond(atom.id)) return false;
    return true;
  };
  const isAvailableConjugatedEdge = (bond: BondEdge): boolean =>
    !aromaticBondIds.has(bond.id) && !acyclicBondMap.has(bond.id);

  for (const seed of graph.atoms) {
    if (seed.atomic_num !== 6) continue;
    const isChargedOrRad =
      seed.formal_charge === 1 || seed.formal_charge === -1 || (seed.radical_electrons ?? 0) > 0;
    if (!isChargedOrRad || hasTripleBond(seed.id)) continue;
    // 若种子碳已处于芳环或已有离域组中则跳过
    const seedEdges = (adj.get(seed.id) ?? []).filter(
      (e) => (atomMap.get(e.to)?.atomic_num ?? 0) > 1
    );
    if (seedEdges.some((e) => aromaticBondIds.has(e.bond.id) || acyclicBondMap.has(e.bond.id))) {
      continue;
    }
    // 活性碳本身带双键（如乙烯基阳离子）不按 sp2 p-轨道单/双交替共轭处理
    if (seedEdges.some((e) => e.bond.order === 2)) continue;

    // 严格交替扩展：parity 0（承载电荷/自旋的奇位碳） --单键--> parity 1（桥接偶位碳） ==双键==> parity 0（下一共振碳）
    const atomParity = new Map<number, 0 | 1>([[seed.id, 0]]);
    const bondSet = new Set<number>();
    const doubleBondSet = new Set<number>();
    const queue: number[] = [seed.id];

    while (queue.length > 0) {
      const uId = queue.shift()!;
      for (const e1 of adj.get(uId) ?? []) {
        if (e1.bond.order !== 1 || !isAvailableConjugatedEdge(e1.bond) || bondSet.has(e1.bond.id)) {
          continue;
        }
        const v = atomMap.get(e1.to);
        if (!isNeutralSp2Carbon(v) || atomParity.has(v.id)) continue;
        // 桥接碳 v 必须恰有一条未占用的 C=C 双键（排除累积二烯 C=C=C）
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
        if (!isNeutralSp2Carbon(w) || atomParity.has(w.id)) continue;

        atomParity.set(v.id, 1);
        atomParity.set(w.id, 0);
        bondSet.add(e1.bond.id);
        bondSet.add(e2.bond.id);
        doubleBondSet.add(e2.bond.id);
        queue.push(w.id);
      }
    }

    if (doubleBondSet.size === 0) continue;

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

  return {
    aromaticRings,
    aromaticBondIds,
    clarBondOrderOverrides,
    clarMigrationArrows,
    acyclicGroups,
    acyclicBondMap,
    bondTooltipMap,
  };
}
