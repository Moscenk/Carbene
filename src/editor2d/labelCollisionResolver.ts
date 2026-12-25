/**
 * 统一 2D 原子附属角标避碰求解器（Label Placement & Collision Resolver）
 *
 * 彻底告别在 MoleculeSvg 中写死 (-15, -13) / (x - 16, y + 15) 等静态偏移：
 * 1. 构建全分子化学键线段障碍物 + 原子核心标签包围盒 + 孤对电子点包围盒；
 * 2. 按最大空闲键角扇区 + 360° 细粒度扫描 + 渐进外推半径搜索每个角标（形式电荷 / CIP / HBD·HBA / 原子编号）的严格零碰撞坐标；
 * 3. 同时导出 auditMoleculeBadgeCollisions() 供自动化 CI 断言零撞键、零重叠。
 */

import type { ChemGraph } from '../kernel/types';
import {
  clipBondEndpoints,
  computeAtomLabelLayout,
  computeLonePairDots,
  getAtomTypographyMetrics,
  measureArialTextWidth,
  type AtomLabelLayout,
} from './geometry';

export interface Rect2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Segment2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  fromId: number;
  toId: number;
}

export type BadgeKind = 'charge' | 'cip' | 'hbdHba' | 'atomId' | 'partialCharge';

export interface ResolvedBadgePlacement {
  atomId: number;
  kind: BadgeKind;
  x: number;
  y: number;
  box: Rect2D;
}

export interface AtomBadgeRequest {
  atomId: number;
  kind: BadgeKind;
  width: number;
  height: number;
  /** 首选贴近距离（px），碰撞时会自动顺时针换扇区或外推 */
  baseRadius: number;
  /** 可选软偏好方向（弧度），仅在同为零碰撞且空旷度接近时作为微弱加分 */
  preferAngle?: number;
}

export function makeCenteredRect(cx: number, cy: number, width: number, height: number): Rect2D {
  return {
    minX: cx - width / 2,
    minY: cy - height / 2,
    maxX: cx + width / 2,
    maxY: cy + height / 2,
  };
}

export function rectsOverlap(a: Rect2D, b: Rect2D, pad = 0): boolean {
  return !(
    a.maxX + pad < b.minX ||
    a.minX - pad > b.maxX ||
    a.maxY + pad < b.minY ||
    a.minY - pad > b.maxY
  );
}

/** Liang-Barsky 精确线段与扩边 AABB 相交检测 */
export function segmentIntersectsRect(seg: Segment2D, rect: Rect2D, pad = 0): boolean {
  const minX = rect.minX - pad;
  const maxX = rect.maxX + pad;
  const minY = rect.minY - pad;
  const maxY = rect.maxY + pad;

  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;

  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [seg.x1 - minX, maxX - seg.x1, seg.y1 - minY, maxY - seg.y1];

  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-9) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

function pointToSegmentDist(px: number, py: number, seg: Segment2D): number {
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(px - seg.x1, py - seg.y1);
  const t = Math.max(0, Math.min(1, ((px - seg.x1) * dx + (py - seg.y1) * dy) / lenSq));
  return Math.hypot(px - (seg.x1 + t * dx), py - (seg.y1 + t * dy));
}

function computeAtomCoreRect(
  x: number,
  y: number,
  layout: AtomLabelLayout
): Rect2D | null {
  if (!layout.visible) return null;
  const m = getAtomTypographyMetrics(layout.labelScale);
  let minX = x - layout.boxHalfW;
  let maxX = x + layout.boxHalfW;
  let minY = y - layout.boxHalfH;
  let maxY = y + layout.boxHalfH;

  if (layout.implicitH > 0 && layout.hPlacement !== 'none') {
    const hW = measureArialTextWidth('H', m.F);
    const subW = layout.implicitH > 1 ? measureArialTextWidth(String(layout.implicitH), m.F_sub) : 0;
    const hTotalW = hW + subW;
    if (layout.hPlacement === 'right') {
      maxX = Math.max(maxX, x + layout.symWidth / 2 + hTotalW + m.pad);
    } else if (layout.hPlacement === 'left') {
      minX = Math.min(minX, x - layout.symWidth / 2 - hTotalW - m.pad);
    } else if (layout.hPlacement === 'top') {
      const hy = y - (m.H_cap + m.pad);
      minY = Math.min(minY, hy - m.H_cap / 2 - m.pad);
      minX = Math.min(minX, x - hTotalW / 2 - m.pad);
      maxX = Math.max(maxX, x + hTotalW / 2 + m.pad);
    } else if (layout.hPlacement === 'bottom') {
      const hy = y + (m.H_cap + m.pad);
      maxY = Math.max(maxY, hy + m.H_cap / 2 + m.pad);
      minX = Math.min(minX, x - hTotalW / 2 - m.pad);
      maxX = Math.max(maxX, x + hTotalW / 2 + m.pad);
    }
  }
  return { minX, minY, maxX, maxY };
}

function buildOpenGapBisectors(bondAngles: number[]): number[] {
  if (bondAngles.length === 0) {
    return [-Math.PI / 4, -3 * Math.PI / 4, Math.PI / 2, -Math.PI / 2];
  }
  const sorted = [...bondAngles]
    .map((a) => {
      let v = a % (2 * Math.PI);
      if (v < 0) v += 2 * Math.PI;
      return v;
    })
    .sort((a, b) => a - b);

  const gaps: Array<{ mid: number; span: number }> = [];
  for (let i = 0; i < sorted.length; i++) {
    const a1 = sorted[i];
    const a2 = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + 2 * Math.PI;
    const span = a2 - a1;
    gaps.push({ mid: a1 + span / 2, span });
  }
  gaps.sort((a, b) => b.span - a.span);
  return gaps.map((g) => g.mid);
}

/**
 * 为整张分子图的所有原子附属角标一次性求解严格无撞键、无重叠坐标。
 */
export function resolveMoleculeBadgePlacements(
  graph: ChemGraph,
  labelLayouts: Map<number, AtomLabelLayout>,
  lonePairsByAtom: Map<number, Array<[number, number]>>,
  requests: AtomBadgeRequest[],
  labelScale = 1
): Map<string, ResolvedBadgePlacement> {
  const result = new Map<string, ResolvedBadgePlacement>();
  if (requests.length === 0 || graph.atoms.length === 0) return result;
  const m = getAtomTypographyMetrics(labelScale);

  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const bondAnglesByAtom = new Map<number, number[]>();
  for (const a of graph.atoms) bondAnglesByAtom.set(a.id, []);

  // 1. 全分子化学键线段障碍物（使用实际裁剪后的渲染线段）
  const segments: Segment2D[] = [];
  for (const b of graph.bonds) {
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (!a1 || !a2) continue;
    bondAnglesByAtom
      .get(b.from)
      ?.push(Math.atan2(a2.pos_2d[1] - a1.pos_2d[1], a2.pos_2d[0] - a1.pos_2d[0]));
    bondAnglesByAtom
      .get(b.to)
      ?.push(Math.atan2(a1.pos_2d[1] - a2.pos_2d[1], a1.pos_2d[0] - a2.pos_2d[0]));

    const l1 = labelLayouts.get(a1.id) ?? null;
    const l2 = labelLayouts.get(a2.id) ?? null;
    const { x1, y1, x2, y2 } = clipBondEndpoints(
      a1.pos_2d[0],
      a1.pos_2d[1],
      a2.pos_2d[0],
      a2.pos_2d[1],
      l1,
      l2
    );
    segments.push({ x1, y1, x2, y2, fromId: b.from, toId: b.to });
  }

  // 2. 全分子固定障碍盒：可见原子核心盒 + 孤对电子点盒
  const occupiedRects: Rect2D[] = [];
  for (const a of graph.atoms) {
    const layout = labelLayouts.get(a.id);
    if (layout) {
      const core = computeAtomCoreRect(a.pos_2d[0], a.pos_2d[1], layout);
      if (core) occupiedRects.push(core);
    }
    const lps = lonePairsByAtom.get(a.id);
    if (lps) {
      const lpBox = m.lpDotRadius * 2 + m.pad * 0.5;
      for (const [lx, ly] of lps) {
        occupiedRects.push(makeCenteredRect(lx, ly, lpBox, lpBox));
      }
    }
  }

  // 3. 按优先级依次放置：charge -> cip -> hbdHba -> partialCharge -> atomId
  const priorityOrder: Record<BadgeKind, number> = {
    charge: 0,
    cip: 1,
    hbdHba: 2,
    partialCharge: 3,
    atomId: 4,
  };
  const orderedReqs = [...requests].sort(
    (a, b) => priorityOrder[a.kind] - priorityOrder[b.kind]
  );

  // 预生成 24 个均匀候选角
  const sweepAngles = Array.from({ length: 24 }, (_, i) => (i * Math.PI * 2) / 24);

  for (const req of orderedReqs) {
    const atom = atomMap.get(req.atomId);
    if (!atom) continue;
    const [ax, ay] = atom.pos_2d;
    const bondAngles = bondAnglesByAtom.get(req.atomId) ?? [];
    const gapBisectors = buildOpenGapBisectors(bondAngles);
    const candidateAngles = [
      ...gapBisectors,
      ...(req.preferAngle !== undefined ? [req.preferAngle] : []),
      ...sweepAngles,
    ];

    const step = m.pad * 1.5;
    const radii = [
      req.baseRadius,
      req.baseRadius + step,
      req.baseRadius + step * 2.2,
      req.baseRadius + step * 3.6,
      req.baseRadius + step * 5.2,
    ];

    let chosen: { x: number; y: number; box: Rect2D; score: number } | null = null;

    for (let rIdx = 0; rIdx < radii.length; rIdx++) {
      const r = radii[rIdx];
      let bestAtRadius: { x: number; y: number; box: Rect2D; score: number } | null = null;

      for (const ang of candidateAngles) {
        const cx = Math.round((ax + Math.cos(ang) * r) * 10) / 10;
        const cy = Math.round((ay + Math.sin(ang) * r) * 10) / 10;
        const box = makeCenteredRect(cx, cy, req.width, req.height);

        // 严格检测与所有化学键线段是否碰撞
        let hitsBond = false;
        let minSegDist = 999;
        for (const seg of segments) {
          if (segmentIntersectsRect(seg, box, m.pad * 0.65)) {
            hitsBond = true;
            break;
          }
          const d = pointToSegmentDist(cx, cy, seg);
          if (d < minSegDist) minSegDist = d;
        }
        if (hitsBond) continue;

        // 严格检测与所有原子标签盒、孤对电子、已放角标是否重叠
        let hitsRect = false;
        for (const occ of occupiedRects) {
          if (rectsOverlap(box, occ, m.pad * 0.5)) {
            hitsRect = true;
            break;
          }
        }
        if (hitsRect) continue;

        // 评分：越远离化学键越优雅，略微偏好最大空旷扇区与自然象限
        let score = Math.min(minSegDist, 40);
        if (gapBisectors.length > 0) {
          const dGap = Math.abs(Math.atan2(Math.sin(ang - gapBisectors[0]), Math.cos(ang - gapBisectors[0])));
          score += (Math.PI - dGap) * 1.4;
        }
        if (req.preferAngle !== undefined) {
          const dPref = Math.abs(Math.atan2(Math.sin(ang - req.preferAngle), Math.cos(ang - req.preferAngle)));
          score += (Math.PI - dPref) * 0.45;
        }

        if (!bestAtRadius || score > bestAtRadius.score) {
          bestAtRadius = { x: cx, y: cy, box, score };
        }
      }

      if (bestAtRadius) {
        chosen = bestAtRadius;
        break;
      }
    }

    // 极端致密结构兜底（理论上半径 +26 几乎总能找到空位）
    if (!chosen) {
      const ang = gapBisectors[0] ?? -Math.PI / 4;
      const r = req.baseRadius + step * 6;
      const cx = Math.round((ax + Math.cos(ang) * r) * 10) / 10;
      const cy = Math.round((ay + Math.sin(ang) * r) * 10) / 10;
      chosen = { x: cx, y: cy, box: makeCenteredRect(cx, cy, req.width, req.height), score: -1 };
    }

    occupiedRects.push(chosen.box);
    result.set(`${req.atomId}:${req.kind}`, {
      atomId: req.atomId,
      kind: req.kind,
      x: chosen.x,
      y: chosen.y,
      box: chosen.box,
    });
  }

  return result;
}

/**
 * 自动化 CI 几何碰撞体检：对任意分子图运行统一避碰求解器并验证零撞键、零角标重叠。
 */
export function auditMoleculeBadgeCollisions(
  graph: ChemGraph,
  opts?: {
    showLonePairs?: boolean;
    showHbdHba?: boolean;
    cipAtoms?: Array<{ atomId: number; label: string }>;
  }
): { totalBadges: number; bondCollisions: number; badgeOverlaps: number } {
  const showLonePairs = opts?.showLonePairs ?? true;
  const showHbdHba = opts?.showHbdHba ?? true;
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const neighborMap = new Map<number, { coords: Array<[number, number]>; orders: number[] }>();
  for (const a of graph.atoms) neighborMap.set(a.id, { coords: [], orders: [] });
  for (const b of graph.bonds) {
    const u = atomMap.get(b.from);
    const v = atomMap.get(b.to);
    if (!u || !v) continue;
    neighborMap.get(b.from)?.coords.push(v.pos_2d);
    neighborMap.get(b.from)?.orders.push(b.order);
    neighborMap.get(b.to)?.coords.push(u.pos_2d);
    neighborMap.get(b.to)?.orders.push(b.order);
  }

  const labelLayouts = new Map<number, AtomLabelLayout>();
  const lonePairsByAtom = new Map<number, Array<[number, number]>>();
  const hbdSet = new Set(graph.overlays.hbd_atoms);
  const hbaSet = new Set(graph.overlays.hba_atoms);
  const cipSet = new Set((opts?.cipAtoms ?? []).map((c) => c.atomId));
  const requests: AtomBadgeRequest[] = [];

  for (const atom of graph.atoms) {
    const info = neighborMap.get(atom.id) ?? { coords: [], orders: [] };
    const layout = computeAtomLabelLayout(atom, info.coords, info.orders);
    labelLayouts.set(atom.id, layout);
    if (showLonePairs) {
      lonePairsByAtom.set(
        atom.id,
        computeLonePairDots(atom, info.coords, undefined, layout.hPlacement, layout.labelScale, layout.symWidth)
      );
    }
    if (atom.formal_charge !== 0) {
      requests.push({
        atomId: atom.id,
        kind: 'charge',
        width: 15,
        height: 15,
        baseRadius: 17,
        preferAngle: -Math.PI / 4,
      });
    }
    if (cipSet.has(atom.id)) {
      requests.push({
        atomId: atom.id,
        kind: 'cip',
        width: 22,
        height: 14,
        baseRadius: 21,
      });
    }
    if (showHbdHba && (hbdSet.has(atom.id) || hbaSet.has(atom.id))) {
      requests.push({
        atomId: atom.id,
        kind: 'hbdHba',
        width: 22,
        height: 11,
        baseRadius: 22,
      });
    }
  }

  const placements = resolveMoleculeBadgePlacements(
    graph,
    labelLayouts,
    lonePairsByAtom,
    requests
  );

  // 重算线段验证是否真为 0 碰撞
  const segments: Segment2D[] = [];
  for (const b of graph.bonds) {
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (!a1 || !a2) continue;
    const l1 = labelLayouts.get(a1.id) ?? null;
    const l2 = labelLayouts.get(a2.id) ?? null;
    const { x1, y1, x2, y2 } = clipBondEndpoints(
      a1.pos_2d[0],
      a1.pos_2d[1],
      a2.pos_2d[0],
      a2.pos_2d[1],
      l1,
      l2
    );
    segments.push({ x1, y1, x2, y2, fromId: b.from, toId: b.to });
  }

  const placedList = Array.from(placements.values());
  let bondCollisions = 0;
  let badgeOverlaps = 0;

  for (let i = 0; i < placedList.length; i++) {
    const p = placedList[i];
    if (segments.some((seg) => segmentIntersectsRect(seg, p.box, 1.0))) {
      bondCollisions++;
    }
    for (let j = i + 1; j < placedList.length; j++) {
      if (rectsOverlap(p.box, placedList[j].box, 0.5)) {
        badgeOverlaps++;
      }
    }
  }

  return {
    totalBadges: placedList.length,
    bondCollisions,
    badgeOverlaps,
  };
}
