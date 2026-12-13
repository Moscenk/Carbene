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

export interface DoubleBondLayout {
  /** 'inner' = 一根居中全长主单键 + 内侧缩短的第二根 π 键；'centered' = 两根居中对称平行线（如羰基 C=O、孤立乙烯） */
  mode: 'inner' | 'centered';
  /** 仅 mode === 'inner' 时有意义：+1 表示沿法向量 (nx, ny) 偏移，-1 表示沿 (-nx, -ny) 偏移 */
  side: 1 | -1;
  /** 内侧第二根键在两端各内缩的比例（如 0.15 表示取 [0.15, 0.85]） */
  trimStart: number;
  trimEnd: number;
}

/**
 * 依据 IUPAC / ACS (ChemDraw) 2D 化学绘图规范计算双键绘制方式：
 * 1. 环内双键（3~8 元环）：一根居中全长主键 + 一根偏向最小环质心内侧且两端内缩的 π 键；
 * 2. 端基杂原子双键（如 C=O、C=S、O=C=O）或孤立乙烯 CH2=CH2：两根居中对称平行线；
 * 3. 非环链内/带支链烯烃（如 1,3-丁二烯、取代烯烃）：一根居中全长主键 + 一根偏向取代基内弯侧的内缩 π 键。
 */
export function computeDoubleBondLayout(
  graph: ChemGraph,
  bond: BondEdge,
  nx: number,
  ny: number
): DoubleBondLayout {
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const a = atomMap.get(bond.from);
  const b = atomMap.get(bond.to);
  if (!a || !b) {
    return { mode: 'centered', side: 1, trimStart: 0, trimEnd: 0 };
  }

  // 构建邻接表
  const adj = new Map<number, number[]>();
  for (const at of graph.atoms) adj.set(at.id, []);
  for (const e of graph.bonds) {
    adj.get(e.from)?.push(e.to);
    adj.get(e.to)?.push(e.from);
  }

  // 1. BFS 查找包含 (from, to) 的最小环（3~8 元环）
  const queue: number[][] = [[bond.from]];
  const visited = new Set<number>([bond.from]);
  let shortestRing: number[] | null = null;

  while (queue.length > 0 && !shortestRing) {
    const path = queue.shift()!;
    const last = path[path.length - 1];
    if (path.length >= 8) continue;
    for (const nbr of adj.get(last) || []) {
      // 跳过直连边 (bond.from, bond.to) 本身
      if (path.length === 1 && nbr === bond.to) continue;
      if (nbr === bond.to) {
        shortestRing = [...path, bond.to];
        break;
      }
      if (!visited.has(nbr)) {
        visited.add(nbr);
        queue.push([...path, nbr]);
      }
    }
  }

  const mx = (a.pos_2d[0] + b.pos_2d[0]) / 2;
  const my = (a.pos_2d[1] + b.pos_2d[1]) / 2;

  if (shortestRing && shortestRing.length >= 3) {
    let cx = 0;
    let cy = 0;
    for (const id of shortestRing) {
      const pt = atomMap.get(id);
      if (pt) {
        cx += pt.pos_2d[0];
        cy += pt.pos_2d[1];
      }
    }
    cx /= shortestRing.length;
    cy /= shortestRing.length;
    const dot = (cx - mx) * nx + (cy - my) * ny;
    return {
      mode: 'inner',
      side: dot >= 0 ? 1 : -1,
      trimStart: 0.15,
      trimEnd: 0.15,
    };
  }

  // 2. 非环双键：端基杂原子双键（如 C=O、O=C=O、C=NH）或孤立乙烯 CH2=CH2 居中对称
  const degA = (adj.get(bond.from) || []).length;
  const degB = (adj.get(bond.to) || []).length;
  const isTerminalHetero =
    (degA === 1 && a.atomic_num !== 6) || (degB === 1 && b.atomic_num !== 6);
  if (isTerminalHetero || (degA <= 1 && degB <= 1)) {
    return { mode: 'centered', side: 1, trimStart: 0, trimEnd: 0 };
  }

  // 3. 非环带取代基烯烃（如 1,3-丁二烯、顺/反烯烃）：一根居中主线 + 偏向取代基内弯侧的内缩副线
  let sx = 0;
  let sy = 0;
  for (const nbr of adj.get(bond.from) || []) {
    if (nbr === bond.to) continue;
    const pt = atomMap.get(nbr);
    if (pt) {
      sx += pt.pos_2d[0] - a.pos_2d[0];
      sy += pt.pos_2d[1] - a.pos_2d[1];
    }
  }
  for (const nbr of adj.get(bond.to) || []) {
    if (nbr === bond.from) continue;
    const pt = atomMap.get(nbr);
    if (pt) {
      sx += pt.pos_2d[0] - b.pos_2d[0];
      sy += pt.pos_2d[1] - b.pos_2d[1];
    }
  }
  const dot = sx * nx + sy * ny;
  // 若两侧取代基完全反式对称抵消（dot ≈ 0），取固定一致的侧边
  const side: 1 | -1 = Math.abs(dot) > 1e-2 ? (dot > 0 ? 1 : -1) : 1;
  return {
    mode: 'inner',
    side,
    trimStart: degA > 1 ? 0.13 : 0.04,
    trimEnd: degB > 1 ? 0.13 : 0.04,
  };
}
