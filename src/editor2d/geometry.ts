import { elementByNum } from '../kernel/localKernel';
import type { AtomNode, BondEdge, ChemGraph, CurvedArrowOp } from '../kernel/types';

export const BOND_LEN = 64;

export function snapTo30Deg(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  length = BOND_LEN
): [number, number] {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const rawAngle = Math.atan2(dy, dx);
  const step = Math.PI / 6; // 30°
  const snapped = Math.round(rawAngle / step) * step;
  return [
    Math.round((x0 + Math.cos(snapped) * length) * 10) / 10,
    Math.round((y0 + Math.sin(snapped) * length) * 10) / 10,
  ];
}

export function buildRingCoords(
  cx: number,
  cy: number,
  sides: number,
  bondLen = BOND_LEN
): Array<[number, number]> {
  const radius = bondLen / (2 * Math.sin(Math.PI / sides));
  const coords: Array<[number, number]> = [];
  const startAngle = -Math.PI / 2;
  for (let i = 0; i < sides; i++) {
    const a = startAngle + (i * 2 * Math.PI) / sides;
    coords.push([
      Math.round((cx + radius * Math.cos(a)) * 10) / 10,
      Math.round((cy + radius * Math.sin(a)) * 10) / 10,
    ]);
  }
  return coords;
}

export function chargeToHeatmapColor(q: number): string {
  const clamped = Math.max(-0.5, Math.min(0.5, q));
  if (Math.abs(clamped) < 0.03) return 'rgba(148, 163, 184, 0.14)';
  const intensity = Math.min(0.68, 0.16 + Math.abs(clamped) * 1.05);
  if (clamped < 0) {
    // 富电子（亲核位点 δ-）：暖红色
    return `rgba(239, 68, 68, ${intensity.toFixed(2)})`;
  }
  // 缺电子（亲电位点 δ+）：亮蓝色
  return `rgba(56, 189, 248, ${intensity.toFixed(2)})`;
}

export function formatAtomLabel(
  atom: AtomNode,
  neighborCoords: Array<[number, number]>
): { text: string; hOnLeft: boolean } {
  const sym = elementByNum(atom.atomic_num).symbol;
  if (atom.atomic_num === 6 && neighborCoords.length > 0 && atom.formal_charge === 0 && atom.radical_electrons === 0) {
    return { text: '', hOnLeft: false };
  }
  if (atom.implicit_h <= 0) {
    return { text: sym, hOnLeft: false };
  }
  // 智能判断邻接键平均方向：若邻接原子都在右侧，则将 H 排在左侧（如 HO-）
  const avgDx =
    neighborCoords.length > 0
      ? neighborCoords.reduce((s, [nx]) => s + (nx - atom.pos_2d[0]), 0) / neighborCoords.length
      : -1;
  const hOnLeft = avgDx > 8;
  const hStr = atom.implicit_h === 1 ? 'H' : `H${atom.implicit_h}`;
  return {
    text: hOnLeft ? `${hStr}${sym}` : `${sym}${hStr}`,
    hOnLeft,
  };
}

/**
 * 在远离所有成键邻居的空旷扇区排布孤对电子点对与自由基单点
 */
export function computeLonePairDots(
  atom: AtomNode,
  neighborCoords: Array<[number, number]>,
  radius = 18
): Array<[number, number]> {
  const totalGroups = atom.lone_pairs + (atom.radical_electrons > 0 ? 1 : 0);
  if (totalGroups === 0) return [];

  const [x, y] = atom.pos_2d;
  // 计算所有邻居的平均反方向作为首选空旷角
  let openAngle = -Math.PI / 2;
  if (neighborCoords.length > 0) {
    let sx = 0;
    let sy = 0;
    for (const [nx, ny] of neighborCoords) {
      const dx = nx - x;
      const dy = ny - y;
      const len = Math.hypot(dx, dy) || 1;
      sx += dx / len;
      sy += dy / len;
    }
    if (Math.hypot(sx, sy) > 0.05) {
      openAngle = Math.atan2(-sy, -sx);
    }
  }

  const dots: Array<[number, number]> = [];
  const spread = totalGroups === 1 ? 0 : totalGroups === 2 ? Math.PI * 0.55 : Math.PI * 0.65;

  for (let g = 0; g < totalGroups; g++) {
    const offset =
      totalGroups === 1 ? 0 : -spread / 2 + (g / (totalGroups - 1)) * spread;
    const ang = openAngle + offset;
    const cx = x + Math.cos(ang) * radius;
    const cy = y + Math.sin(ang) * radius;

    if (g < atom.lone_pairs) {
      // 孤对电子：沿切线方向排两个圆点
      const tx = -Math.sin(ang) * 3.4;
      const ty = Math.cos(ang) * 3.4;
      dots.push([cx + tx, cy + ty], [cx - tx, cy - ty]);
    } else {
      // 单电子自由基：单点
      dots.push([cx, cy]);
    }
  }

  return dots;
}

export function getAtomPos(graph: ChemGraph, atomId: number): [number, number] | null {
  const a = graph.atoms.find((x) => x.id === atomId);
  return a ? a.pos_2d : null;
}

export function getBondMidpoint(graph: ChemGraph, bond: BondEdge): [number, number] | null {
  const a = getAtomPos(graph, bond.from);
  const b = getAtomPos(graph, bond.to);
  if (!a || !b) return null;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

export function computeArrowEndpoints(
  graph: ChemGraph,
  op: CurvedArrowOp
): { start: [number, number]; end: [number, number] } | null {
  let start: [number, number] | null = null;
  if ('LonePair' in op.source) {
    start = getAtomPos(graph, op.source.LonePair);
  } else if ('Radical' in op.source) {
    start = getAtomPos(graph, op.source.Radical);
  } else if ('Bond' in op.source) {
    const bondId = op.source.Bond;
    const b = graph.bonds.find((x) => x.id === bondId);
    start = b ? getBondMidpoint(graph, b) : null;
  }

  let end: [number, number] | null = null;
  if ('Atom' in op.target) {
    end = getAtomPos(graph, op.target.Atom);
  } else {
    const [uId, vId] = op.target.NewBond;
    const pu = getAtomPos(graph, uId);
    const pv = getAtomPos(graph, vId);
    if (pu && pv) {
      end = [(pu[0] + pv[0]) / 2, (pu[1] + pv[1]) / 2];
    }
  }

  if (!start || !end) return null;
  return { start, end };
}

export function computeCurvedArrowPath(
  start: [number, number],
  end: [number, number],
  curveFactor = 0.28
): { path: string; tipAngle: number; tipPoint: [number, number] } {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;

  // 起点与终点略微回缩，避免遮挡原子符号
  const sx = start[0] + ux * Math.min(12, dist * 0.18);
  const sy = start[1] + uy * Math.min(12, dist * 0.18);
  const ex = end[0] - ux * Math.min(14, dist * 0.2);
  const ey = end[1] - uy * Math.min(14, dist * 0.2);

  const mx = (sx + ex) / 2;
  const my = (sy + ey) / 2;
  const nx = -uy;
  const ny = ux;
  const bend = Math.max(20, dist * curveFactor);
  const cx = mx + nx * bend;
  const cy = my + ny * bend;

  const tipAngle = Math.atan2(ey - cy, ex - cx);
  return {
    path: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    tipAngle,
    tipPoint: [ex, ey],
  };
}
