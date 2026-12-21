import type { ChemGraph } from '../kernel/types';

export interface EditorSessionSnapshot {
  nodeId: string;
  isHandDrawnNew: boolean;
  initialAtomPos: Record<number, [number, number]>;
  initialBondKeys: string[];
  initialRingCount: number;
  manualCleanRevision: number | null;
}

export interface EditorExitLayoutDecision {
  shouldRelayout: boolean;
  useKabschAnchor: boolean;
  reason:
    | 'too-small'
    | 'special-features'
    | 'already-cleaned-manually'
    | 'hand-drawn-new'
    | 'no-geometry-change'
    | 'atom-collision'
    | 'ring-topology-changed'
    | 'dirty-bond-distorted'
    | 'dirty-ring-distorted'
    | 'clean-incremental-edit';
}

export function hasSpecialCoordinationLayer(g: ChemGraph): boolean {
  return (
    (g.coordination?.dative_bonds?.length ?? 0) > 0 ||
    (g.coordination?.multicenter_groups?.length ?? 0) > 0
  );
}

export function hasSpecialDrawingFeatures(g: ChemGraph): boolean {
  return (
    g.atoms.some((a) => Boolean(a.superatom_label) || Boolean(a.r_group_label)) ||
    g.bonds.some(
      (b) => b.bond_style === 'Dashed' || b.bond_style === 'Dative' || Boolean(b.query_type)
    ) ||
    hasSpecialCoordinationLayer(g)
  );
}

/** 计算分子图的环数（Cyclomatic number: E - V + C） */
export function computeGraphRingCount(g: ChemGraph): number {
  const n = g.atoms.length;
  if (n === 0) return 0;
  const adj = new Map<number, number[]>();
  for (const a of g.atoms) adj.set(a.id, []);
  for (const b of g.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const visited = new Set<number>();
  let components = 0;
  for (const a of g.atoms) {
    if (visited.has(a.id)) continue;
    components++;
    const stack = [a.id];
    visited.add(a.id);
    while (stack.length > 0) {
      const u = stack.pop()!;
      for (const v of adj.get(u) ?? []) {
        if (!visited.has(v)) {
          visited.add(v);
          stack.push(v);
        }
      }
    }
  }
  return Math.max(0, g.bonds.length - n + components);
}

export function createEditorSessionSnapshot(
  nodeId: string,
  graph: ChemGraph,
  forceHandDrawnNew = false
): EditorSessionSnapshot {
  const initialAtomPos: Record<number, [number, number]> = {};
  for (const a of graph.atoms) {
    initialAtomPos[a.id] = [a.pos_2d[0], a.pos_2d[1]];
  }
  const initialBondKeys = graph.bonds
    .map((b) => (b.from < b.to ? `${b.from}-${b.to}` : `${b.to}-${b.from}`))
    .sort();
  return {
    nodeId,
    isHandDrawnNew: forceHandDrawnNew || graph.atoms.length <= 1,
    initialAtomPos,
    initialBondKeys,
    initialRingCount: computeGraphRingCount(graph),
    manualCleanRevision: null,
  };
}

/**
 * 立体化学增删防护：自动清理失效的「幽灵楔/虚线键」
 * - 非单键（双键/三键/芳键）不允许携带楔/虚线
 * - C/Si/N/B/Ge 等原子若连接了双键或三键（sp2/sp），不再构成四面体手性中心，清除其楔/虚线
 * - C/Si 等原子若重原子配位数 < 3（即至少连有 2 个等价隐式氢，如 CH2/CH3），不再构成手性中心，清除其楔/虚线
 * 返回被清理的键数量。
 */
export function sanitizeInvalidStereoBonds(graph: ChemGraph): number {
  const atomById = new Map(graph.atoms.map((a) => [a.id, a]));
  const incidentBonds = new Map<number, typeof graph.bonds>();
  for (const a of graph.atoms) incidentBonds.set(a.id, []);
  for (const b of graph.bonds) {
    incidentBonds.get(b.from)?.push(b);
    incidentBonds.get(b.to)?.push(b);
  }

  let cleaned = 0;
  for (const b of graph.bonds) {
    if (b.stereo !== 'Wedge' && b.stereo !== 'Dash') continue;
    if (b.order !== 1) {
      b.stereo = 'None';
      cleaned++;
      continue;
    }
    const center = atomById.get(b.from);
    if (!center) {
      b.stereo = 'None';
      cleaned++;
      continue;
    }
    const inc = incidentBonds.get(center.id) ?? [];
    const atomicNum = center.atomic_num;
    // S(16), P(15), Se(34), As(33) 允许亚砜/氧化膦等含双键的锥形/四面体手性中心
    const allowsMultipleBondStereo =
      atomicNum === 15 || atomicNum === 16 || atomicNum === 33 || atomicNum === 34;
    const hasMultipleBond = inc.some((eb) => eb.order >= 2);
    if (!allowsMultipleBondStereo && hasMultipleBond) {
      b.stereo = 'None';
      cleaned++;
      continue;
    }
    // 对 C(6)/Si(14)/Ge(32) 而言，若总邻接键数 < 3，必含至少 2 个等价隐式氢（CH2/CH3），不可能为手性中心
    if ((atomicNum === 6 || atomicNum === 14 || atomicNum === 32) && inc.length < 3) {
      b.stereo = 'None';
      cleaned++;
      continue;
    }
    // 任意元素的单配位末端原子都不可能是手性中心
    if (inc.length < 2) {
      b.stereo = 'None';
      cleaned++;
    }
  }
  return cleaned;
}

/**
 * 2D Kabsch 刚体朝向对齐（严格纯旋转 det=+1 + 平移，绝不做镜像翻转）
 * 将 nextGraph 的 2D 坐标旋转平移到最贴近 refGraph 的朝向，
 * 保证规整/保手性重建后分子不会莫名其妙旋转或倒置，同时 100% 保持全部手性构型。
 */
export function alignGraph2DKabsch(
  nextGraph: ChemGraph,
  refGraph: ChemGraph,
  preferredAnchorIds?: Set<number>
): boolean {
  if (nextGraph.atoms.length < 2 || refGraph.atoms.length < 2) return false;

  const refById = new Map(refGraph.atoms.map((a) => [a.id, a]));
  const pairs: Array<{ p: [number, number]; q: [number, number] }> = [];

  // 路径 1：同 ID 原子直接对齐（clean2DGraphWorker 场景）
  const sameIdCount = nextGraph.atoms.filter((a) => refById.has(a.id)).length;
  const sameIdAllMatch =
    sameIdCount >= 2 &&
    nextGraph.atoms.every((a) => {
      const r = refById.get(a.id);
      return !r || r.atomic_num === a.atomic_num;
    });

  if (sameIdAllMatch) {
    for (const a of nextGraph.atoms) {
      if (preferredAnchorIds && preferredAnchorIds.size >= 2 && !preferredAnchorIds.has(a.id)) {
        continue;
      }
      const r = refById.get(a.id);
      if (r) pairs.push({ p: a.pos_2d, q: r.pos_2d });
    }
    if (pairs.length < 2) {
      pairs.length = 0;
      for (const a of nextGraph.atoms) {
        const r = refById.get(a.id);
        if (r) pairs.push({ p: a.pos_2d, q: r.pos_2d });
      }
    }
  } else {
    // 路径 2：SMILES 往返重建后原子 ID 重排，按 2-hop 拓扑签名匹配唯一锚点原子
    const buildSig = (g: ChemGraph): Map<string, [number, number][]> => {
      const adj = new Map<number, number[]>();
      for (const a of g.atoms) adj.set(a.id, []);
      for (const b of g.bonds) {
        adj.get(b.from)?.push(b.to);
        adj.get(b.to)?.push(b.from);
      }
      const byId = new Map(g.atoms.map((a) => [a.id, a]));
      const deg1Sig = new Map<number, string>();
      for (const a of g.atoms) {
        const nbrs = (adj.get(a.id) ?? [])
          .map((nid) => byId.get(nid)?.atomic_num ?? 0)
          .sort((x, y) => x - y)
          .join(',');
        deg1Sig.set(a.id, `${a.atomic_num}:${a.formal_charge}:(${nbrs})`);
      }
      const map = new Map<string, [number, number][]>();
      for (const a of g.atoms) {
        const nbr2 = (adj.get(a.id) ?? [])
          .map((nid) => deg1Sig.get(nid) ?? '')
          .sort()
          .join('|');
        const sig = `${deg1Sig.get(a.id)}[${nbr2}]`;
        if (!map.has(sig)) map.set(sig, []);
        map.get(sig)!.push(a.pos_2d);
      }
      return map;
    };

    const nextSigs = buildSig(nextGraph);
    const refSigs = buildSig(refGraph);
    for (const [sig, ptsNext] of nextSigs.entries()) {
      const ptsRef = refSigs.get(sig);
      if (ptsNext.length === 1 && ptsRef && ptsRef.length === 1) {
        pairs.push({ p: ptsNext[0], q: ptsRef[0] });
      }
    }
  }

  if (pairs.length < 2) {
    // 至少对齐质心位置，不乱跳视野
    const cxNext = nextGraph.atoms.reduce((s, a) => s + a.pos_2d[0], 0) / nextGraph.atoms.length;
    const cyNext = nextGraph.atoms.reduce((s, a) => s + a.pos_2d[1], 0) / nextGraph.atoms.length;
    const cxRef = refGraph.atoms.reduce((s, a) => s + a.pos_2d[0], 0) / refGraph.atoms.length;
    const cyRef = refGraph.atoms.reduce((s, a) => s + a.pos_2d[1], 0) / refGraph.atoms.length;
    const dx = cxRef - cxNext;
    const dy = cyRef - cyNext;
    for (const a of nextGraph.atoms) {
      a.pos_2d = [a.pos_2d[0] + dx, a.pos_2d[1] + dy];
    }
    return false;
  }

  let meanPx = 0;
  let meanPy = 0;
  let meanQx = 0;
  let meanQy = 0;
  for (const { p, q } of pairs) {
    meanPx += p[0];
    meanPy += p[1];
    meanQx += q[0];
    meanQy += q[1];
  }
  meanPx /= pairs.length;
  meanPy /= pairs.length;
  meanQx /= pairs.length;
  meanQy /= pairs.length;

  let A = 0;
  let B = 0;
  for (const { p, q } of pairs) {
    const px = p[0] - meanPx;
    const py = p[1] - meanPy;
    const qx = q[0] - meanQx;
    const qy = q[1] - meanQy;
    A += px * qx + py * qy;
    B += px * qy - py * qx;
  }

  if (Math.hypot(A, B) < 1e-6) return false;
  const theta = Math.atan2(B, A);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  for (const a of nextGraph.atoms) {
    const dx = a.pos_2d[0] - meanPx;
    const dy = a.pos_2d[1] - meanPy;
    a.pos_2d = [
      meanQx + dx * cosT - dy * sinT,
      meanQy + dx * sinT + dy * cosT,
    ];
  }
  return true;
}

/**
 * 智能决策：退出 2D 编辑器时是否需要自动重排，以及是否启用 Kabsch 骨架朝向对齐。
 * 彻底替代一刀切全局阈值，按编辑意图 + 局部碰撞 + 环拓扑变化精准判断。
 */
export function evaluateEditorExitLayoutDecision(
  snapshot: EditorSessionSnapshot | null,
  graph: ChemGraph
): EditorExitLayoutDecision {
  if (graph.atoms.length < 3 || graph.bonds.length < 2) {
    return { shouldRelayout: false, useKabschAnchor: false, reason: 'too-small' };
  }
  if (hasSpecialDrawingFeatures(graph)) {
    return { shouldRelayout: false, useKabschAnchor: false, reason: 'special-features' };
  }
  if (snapshot && snapshot.manualCleanRevision !== null && snapshot.manualCleanRevision === graph.revision) {
    return { shouldRelayout: false, useKabschAnchor: false, reason: 'already-cleaned-manually' };
  }
  // 1. 纯手绘新建：无条件强制全分子规整（即使用户画的误差 < 1.2 和 < 6° 也彻底规范化）
  if (snapshot?.isHandDrawnNew) {
    return { shouldRelayout: true, useKabschAnchor: false, reason: 'hand-drawn-new' };
  }

  // 2. 非手绘已有分子：分析本次编辑究竟动了什么
  const currentBondKeys = graph.bonds
    .map((b) => (b.from < b.to ? `${b.from}-${b.to}` : `${b.to}-${b.from}`))
    .sort();
  const initialBondSet = new Set(snapshot?.initialBondKeys ?? []);
  const currentBondSet = new Set(currentBondKeys);

  const dirtyAtoms = new Set<number>();
  if (snapshot) {
    for (const a of graph.atoms) {
      const prevPos = snapshot.initialAtomPos[a.id];
      if (!prevPos) {
        dirtyAtoms.add(a.id);
      } else if (Math.hypot(a.pos_2d[0] - prevPos[0], a.pos_2d[1] - prevPos[1]) > 1.0) {
        dirtyAtoms.add(a.id);
      }
    }
    for (const b of graph.bonds) {
      const k = b.from < b.to ? `${b.from}-${b.to}` : `${b.to}-${b.from}`;
      if (!initialBondSet.has(k)) {
        dirtyAtoms.add(b.from);
        dirtyAtoms.add(b.to);
      }
    }
    for (const k of initialBondSet) {
      if (!currentBondSet.has(k)) {
        const [u, v] = k.split('-').map(Number);
        dirtyAtoms.add(u);
        dirtyAtoms.add(v);
      }
    }
  } else {
    for (const a of graph.atoms) dirtyAtoms.add(a.id);
  }

  // 未改动任何坐标或键拓扑（例如只改了元素、电荷、自由基、楔形键方向、或仅打开浏览）→ 绝不重排
  if (snapshot && dirtyAtoms.size === 0) {
    return { shouldRelayout: false, useKabschAnchor: false, reason: 'no-geometry-change' };
  }

  const atomPos = new Map(graph.atoms.map((a) => [a.id, a.pos_2d]));
  const lengths = graph.bonds
    .map((b) => {
      const p1 = atomPos.get(b.from);
      const p2 = atomPos.get(b.to);
      return p1 && p2 ? Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) : 0;
    })
    .filter((d) => d > 1e-3)
    .sort((a, b) => a - b);

  const medianL = lengths.length > 0 ? lengths[Math.floor(lengths.length / 2)] : 46;

  // 2a. 环拓扑发生变化（新闭合了环或打断了环）→ 需规整并用 Kabsch 对齐回原骨架朝向
  if (snapshot && computeGraphRingCount(graph) !== snapshot.initialRingCount) {
    return { shouldRelayout: true, useKabschAnchor: true, reason: 'ring-topology-changed' };
  }

  // 2b. 原子碰撞检测（任意非成键原子间距 < 0.50 * medianL，且至少一端涉及本次编辑）
  const collisionThresh = Math.max(18, medianL * 0.5);
  for (let i = 0; i < graph.atoms.length; i++) {
    const a1 = graph.atoms[i];
    for (let j = i + 1; j < graph.atoms.length; j++) {
      const a2 = graph.atoms[j];
      if (!dirtyAtoms.has(a1.id) && !dirtyAtoms.has(a2.id)) continue;
      const k = a1.id < a2.id ? `${a1.id}-${a2.id}` : `${a2.id}-${a1.id}`;
      if (currentBondSet.has(k)) continue;
      const dist = Math.hypot(a2.pos_2d[0] - a1.pos_2d[0], a2.pos_2d[1] - a1.pos_2d[1]);
      if (dist < collisionThresh) {
        return { shouldRelayout: true, useKabschAnchor: true, reason: 'atom-collision' };
      }
    }
  }

  // 2c. 仅对「本次编辑触碰的键」检测键长畸变（避免对未动过的桥环/笼状旧键误触发）
  for (const b of graph.bonds) {
    if (!dirtyAtoms.has(b.from) && !dirtyAtoms.has(b.to)) continue;
    const p1 = atomPos.get(b.from);
    const p2 = atomPos.get(b.to);
    if (!p1 || !p2) continue;
    const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    if (d < 22 || d > 90 || d / Math.max(1e-3, medianL) > 1.2 || medianL / Math.max(1e-3, d) > 1.2) {
      return { shouldRelayout: true, useKabschAnchor: true, reason: 'dirty-bond-distorted' };
    }
  }

  // 2d. 仅对「包含本次编辑原子的 3–8 元环」检测内角畸变（> 6°）
  const adj = new Map<number, number[]>();
  for (const b of graph.bonds) {
    if (!adj.has(b.from)) adj.set(b.from, []);
    if (!adj.has(b.to)) adj.set(b.to, []);
    adj.get(b.from)!.push(b.to);
    adj.get(b.to)!.push(b.from);
  }
  const seenRings = new Set<string>();
  for (const b of graph.bonds) {
    if (!dirtyAtoms.has(b.from) && !dirtyAtoms.has(b.to)) continue;
    const start = b.from;
    const goal = b.to;
    const prev = new Map<number, number | null>([[start, null]]);
    const dist = new Map<number, number>([[start, 0]]);
    const queue: number[] = [start];
    let found = false;
    while (queue.length > 0 && !found) {
      const u = queue.shift()!;
      const d = dist.get(u)!;
      if (d >= 7) continue;
      for (const v of adj.get(u) ?? []) {
        if (u === start && v === goal) continue;
        if (prev.has(v)) continue;
        prev.set(v, u);
        dist.set(v, d + 1);
        if (v === goal) {
          found = true;
          break;
        }
        queue.push(v);
      }
    }
    if (!found) continue;
    const ring: number[] = [];
    let cur: number | null = goal;
    while (cur !== null) {
      ring.push(cur);
      cur = prev.get(cur) ?? null;
    }
    const k = ring.length;
    if (k < 3 || k > 8) continue;
    const key = [...ring].sort((x, y) => x - y).join(',');
    if (seenRings.has(key)) continue;
    seenRings.add(key);

    const expectedDeg = ((k - 2) * 180) / k;
    for (let i = 0; i < k; i++) {
      const pPrev = atomPos.get(ring[(i - 1 + k) % k]);
      const pCur = atomPos.get(ring[i]);
      const pNext = atomPos.get(ring[(i + 1) % k]);
      if (!pPrev || !pCur || !pNext) continue;
      const ux = pPrev[0] - pCur[0];
      const uy = pPrev[1] - pCur[1];
      const vx = pNext[0] - pCur[0];
      const vy = pNext[1] - pCur[1];
      const lu = Math.hypot(ux, uy);
      const lv = Math.hypot(vx, vy);
      if (lu < 1e-3 || lv < 1e-3) {
        return { shouldRelayout: true, useKabschAnchor: true, reason: 'dirty-ring-distorted' };
      }
      const cosA = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)));
      const angleDeg = (Math.acos(cosA) * 180) / Math.PI;
      if (Math.abs(angleDeg - expectedDeg) > 6) {
        return { shouldRelayout: true, useKabschAnchor: true, reason: 'dirty-ring-distorted' };
      }
    }
  }

  return { shouldRelayout: false, useKabschAnchor: false, reason: 'clean-incremental-edit' };
}
