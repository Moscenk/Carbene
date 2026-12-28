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

export interface BadgePlacementOptions {
  /** Additional obstacle rectangles (e.g., star delocalized arcs around NO₃⁻ center N) */
  extraObstacles?: Rect2D[];
  /** Ring polygons (3–8 membered) whose interiors should be kept free of formal-charge/CIP badges */
  ringPolygons?: Array<Array<[number, number]>>;
}

function pointInPolygon2D(px: number, py: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * 为整张分子图的所有原子附属角标一次性求解严格无撞键、无重叠坐标。
 */
export function resolveMoleculeBadgePlacements(
  graph: ChemGraph,
  labelLayouts: Map<number, AtomLabelLayout>,
  lonePairsByAtom: Map<number, Array<[number, number]>>,
  requests: AtomBadgeRequest[],
  labelScale = 1,
  opts?: BadgePlacementOptions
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

  // 2. 全分子固定障碍盒：可见原子核心盒 + 孤对电子点盒 + 外部障碍（如星型离域弧）
  const occupiedRects: Rect2D[] = [];
  if (opts?.extraObstacles) {
    for (const eo of opts.extraObstacles) occupiedRects.push(eo);
  }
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
  const ringPolys = opts?.ringPolygons ?? [];
  const ringClearBoxes: Rect2D[] = ringPolys
    .filter((p) => p.length >= 3 && p.length <= 8)
    .map((p) => {
      const rcx = p.reduce((s, pt) => s + pt[0], 0) / p.length;
      const rcy = p.reduce((s, pt) => s + pt[1], 0) / p.length;
      return makeCenteredRect(rcx, rcy, m.F, m.F);
    });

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
    // 稳定角度优先级：角标优先落在与 preferAngle 最近的开放键角扇区；
    // 优先固定角度、只沿径向让出空间，避免粗细倍率变化时电荷/HBA 角标在多个象限间跳来跳去。
    const angularDistance = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    const dedupeAngles = (angles: number[]) => {
      const out: number[] = [];
      for (const ang of angles) {
        if (!out.some((prev) => angularDistance(prev, ang) < 0.02)) out.push(ang);
      }
      return out;
    };
    const preferRef = req.preferAngle ?? gapBisectors[0] ?? 0;
    const sortAnglesByPreference = (angles: number[]) =>
      angles.slice().sort((a, b) => angularDistance(a, preferRef) - angularDistance(b, preferRef));
    const candidateAngles = dedupeAngles([
      ...sortAnglesByPreference(gapBisectors),
      ...(req.preferAngle !== undefined ? [req.preferAngle] : []),
      ...sortAnglesByPreference(sweepAngles),
    ]);

    const step = m.pad * 1.5;
    const radii = [
      req.baseRadius,
      req.baseRadius + step,
      req.baseRadius + step * 2,
      req.baseRadius + step * 3.5,
      req.baseRadius + step * 5,
      req.baseRadius + step * 7,
    ];

    const isInsideAnyRing = (cx: number, cy: number, box: Rect2D): boolean => {
      for (const poly of ringPolys) {
        if (poly.length >= 3 && poly.length <= 8 && pointInPolygon2D(cx, cy, poly)) {
          return true;
        }
      }
      for (const rb of ringClearBoxes) {
        if (rectsOverlap(box, rb, 0)) return true;
      }
      return false;
    };

    let chosen: { x: number; y: number; box: Rect2D; score: number } | null = null;
    let bestFallback: { x: number; y: number; box: Rect2D; penalty: number } | null = null;

    // 严格沿用无撞键/无重叠约束；优先落在环外侧，先选稳定角度、再取该角度上最小可行半径
    outerAngles: for (const ang of candidateAngles) {
      for (const r of radii) {
        const cx = Math.round((ax + Math.cos(ang) * r) * 10) / 10;
        const cy = Math.round((ay + Math.sin(ang) * r) * 10) / 10;
        const box = makeCenteredRect(cx, cy, req.width, req.height);
        const insideRing = isInsideAnyRing(cx, cy, box);
        let hitsBond = false;
        for (const seg of segments) {
          if (segmentIntersectsRect(seg, box, m.pad * 0.5)) {
            hitsBond = true;
            break;
          }
        }
        let hitsRect = false;
        for (const occ of occupiedRects) {
          if (rectsOverlap(box, occ, m.pad * 0.5)) {
            hitsRect = true;
            break;
          }
        }
        if (!hitsBond && !hitsRect && !insideRing) {
          chosen = { x: cx, y: cy, box, score: 0 };
          break outerAngles;
        }
        const penalty =
          (insideRing ? 10000 : 0) +
          (hitsBond ? 1000 : 0) +
          (hitsRect ? 200 : 0) +
          angularDistance(ang, preferRef) * 10 +
          (r - req.baseRadius) * 0.5;
        if (!bestFallback || penalty < bestFallback.penalty) {
          bestFallback = { x: cx, y: cy, box, penalty };
        }
      }
    }

    if (!chosen) {
      if (bestFallback) {
        chosen = { x: bestFallback.x, y: bestFallback.y, box: bestFallback.box, score: -1 };
      } else {
        const ang = preferRef;
        const r = req.baseRadius + step * 6;
        const cx = Math.round((ax + Math.cos(ang) * r) * 10) / 10;
        const cy = Math.round((ay + Math.sin(ang) * r) * 10) / 10;
        chosen = { x: cx, y: cy, box: makeCenteredRect(cx, cy, req.width, req.height), score: -1 };
      }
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
