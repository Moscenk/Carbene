/**
 * Shared 2D geometry, bounding-box collision, and viewBox scaling helpers
 * extracted from `MoleculeSvg.tsx` for modularity and testability.
 */

export type Box2D = { minX: number; minY: number; maxX: number; maxY: number };

export function computeViewBoxRenderScale(
  viewBox: string,
  containerW: number,
  containerH: number
): number {
  const parts = viewBox.trim().split(/\s+/).map(Number);
  if (
    parts.length < 4 ||
    !Number.isFinite(parts[2]) ||
    !Number.isFinite(parts[3]) ||
    parts[2] <= 0 ||
    parts[3] <= 0
  ) {
    return 1;
  }
  return Math.min(containerW / parts[2], containerH / parts[3]);
}

export function renderChargeBadge(fc: number): string {
  if (fc === 0) return '';
  if (fc === 1) return '+';
  if (fc === -1) return '−';
  return fc > 0 ? `${fc}+` : `${Math.abs(fc)}−`;
}

export function rectOverlapArea(a: Box2D, b: Box2D, pad = 0): number {
  const ox = Math.min(a.maxX + pad, b.maxX + pad) - Math.max(a.minX - pad, b.minX - pad);
  const oy = Math.min(a.maxY + pad, b.maxY + pad) - Math.max(a.minY - pad, b.minY - pad);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

export function pointToSegDist2D(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function segIntersectsRect(x1: number, y1: number, x2: number, y2: number, box: Box2D): boolean {
  // Liang-Barsky exact AABB vs line segment test
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const checks: Array<[number, number]> = [
    [-dx, x1 - box.minX],
    [dx, box.maxX - x1],
    [-dy, y1 - box.minY],
    [dy, box.maxY - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

export function pointToRectDist(px: number, py: number, box: Box2D): number {
  const dx = Math.max(box.minX - px, 0, px - box.maxX);
  const dy = Math.max(box.minY - py, 0, py - box.maxY);
  return Math.hypot(dx, dy);
}

export function segToRectDist(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: Box2D
): number {
  if (segIntersectsRect(x1, y1, x2, y2, box)) return 0;
  let d = Math.min(pointToRectDist(x1, y1, box), pointToRectDist(x2, y2, box));
  const corners: Array<[number, number]> = [
    [box.minX, box.minY],
    [box.maxX, box.minY],
    [box.minX, box.maxY],
    [box.maxX, box.maxY],
  ];
  for (const [cx, cy] of corners) {
    d = Math.min(d, pointToSegDist2D(cx, cy, x1, y1, x2, y2));
  }
  return d;
}
