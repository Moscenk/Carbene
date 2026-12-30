/**
 * Pure TypeScript 2D polymer GR-7 crossing-bond bracket layout geometry (zero React/DOM).
 * Shared by MoleculeSvg.tsx and pure Node geometry regression tests.
 */
import { isPolymerAnchorAtom } from '../../kernel/localKernel';
import type { AtomNode, ChemGraph } from '../../kernel/types';

export interface PolymerGr7BracketGeom {
  leftPath: string;
  rightPath: string;
  degX: number;
  degY: number;
  corners: Array<[number, number]>;
  bracketHeight: number;
  crossT: number;
}

export function computePolymerGr7Brackets(graph: ChemGraph): PolymerGr7BracketGeom | null {
  const anchors = graph.atoms.filter((a) => isPolymerAnchorAtom(a));
  if (anchors.length < 2) return null;
  const nbrOf = (aid: number): AtomNode | undefined => {
    for (const b of graph.bonds) {
      if (b.from === aid) return graph.atoms.find((x) => x.id === b.to);
      if (b.to === aid) return graph.atoms.find((x) => x.id === b.from);
    }
    return undefined;
  };
  let a1 = anchors[0];
  let a2 = anchors[1];
  if (a1.pos_2d[0] > a2.pos_2d[0]) {
    const tmp = a1;
    a1 = a2;
    a2 = tmp;
  }
  const h1 = nbrOf(a1.id);
  const h2 = nbrOf(a2.id);
  if (!h1 || !h2) return null;

  const bondLens = graph.bonds
    .map((b) => {
      const u = graph.atoms.find((x) => x.id === b.from);
      const v = graph.atoms.find((x) => x.id === b.to);
      return u && v ? Math.hypot(v.pos_2d[0] - u.pos_2d[0], v.pos_2d[1] - u.pos_2d[1]) : 0;
    })
    .filter((l) => l > 1e-2);
  const avgBondLen = bondLens.length > 0 ? bondLens.reduce((s, l) => s + l, 0) / bondLens.length : 46;

  const dx = a2.pos_2d[0] - a1.pos_2d[0];
  const dy = a2.pos_2d[1] - a1.pos_2d[1];
  const axisLen = Math.hypot(dx, dy) || 1;
  const ux = dx / axisLen;
  const uy = dy / axisLen;
  const vx = -uy;
  const vy = ux;

  const cx = (a1.pos_2d[0] + a2.pos_2d[0]) * 0.5;
  const cy = (a1.pos_2d[1] + a2.pos_2d[1]) * 0.5;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const a of graph.atoms) {
    if (isPolymerAnchorAtom(a)) continue;
    const pv = (a.pos_2d[0] - cx) * vx + (a.pos_2d[1] - cy) * vy;
    if (pv < minV) minV = pv;
    if (pv > maxV) maxV = pv;
  }
  if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
    minV = -12;
    maxV = 12;
  }
  const padV = Math.max(avgBondLen * 0.55, 18);
  minV -= padV;
  maxV += padV;

  const tCross = 0.52;
  const c1x = h1.pos_2d[0] + (a1.pos_2d[0] - h1.pos_2d[0]) * tCross;
  const c1y = h1.pos_2d[1] + (a1.pos_2d[1] - h1.pos_2d[1]) * tCross;
  const c2x = h2.pos_2d[0] + (a2.pos_2d[0] - h2.pos_2d[0]) * tCross;
  const c2y = h2.pos_2d[1] + (a2.pos_2d[1] - h2.pos_2d[1]) * tCross;

  const u1 = (c1x - cx) * ux + (c1y - cy) * uy;
  const u2 = (c2x - cx) * ux + (c2y - cy) * uy;
  const arm = Math.max(8, avgBondLen * 0.22);

  const pt = (uVal: number, vVal: number): [number, number] => [
    cx + ux * uVal + vx * vVal,
    cy + uy * uVal + vy * vVal,
  ];
  const lTop = pt(u1, minV);
  const lBot = pt(u1, maxV);
  const lTopArm = pt(u1 + arm, minV);
  const lBotArm = pt(u1 + arm, maxV);

  const rTop = pt(u2, minV);
  const rBot = pt(u2, maxV);
  const rTopArm = pt(u2 - arm, minV);
  const rBotArm = pt(u2 - arm, maxV);

  const degPt = pt(u2 + 5, maxV + 4);
  const fmt = (p: [number, number]) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
  return {
    leftPath: `M ${fmt(lTopArm)} L ${fmt(lTop)} L ${fmt(lBot)} L ${fmt(lBotArm)}`,
    rightPath: `M ${fmt(rTopArm)} L ${fmt(rTop)} L ${fmt(rBot)} L ${fmt(rBotArm)}`,
    degX: degPt[0],
    degY: degPt[1],
    corners: [lTop, lBot, rTop, rBot, degPt],
    bracketHeight: maxV - minV,
    crossT: tCross,
  };
}
