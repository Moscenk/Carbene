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

export function fukuiToHeatmapColor(val: number, kind: 'nuc' | 'elec'): string {
  const clamped = Math.max(0, Math.min(0.6, val));
  if (clamped < 0.02) return 'rgba(148, 163, 184, 0.12)';
  const intensity = Math.min(0.72, 0.16 + clamped * 1.25);
  if (kind === 'nuc') {
    // f-（易受亲电进攻的亲核位点）：暖玫红
    return `rgba(244, 63, 94, ${intensity.toFixed(2)})`;
  }
  // f+（易受亲核进攻的亲电位点）：靛青蓝
  return `rgba(14, 165, 233, ${intensity.toFixed(2)})`;
}

export type HydrogenPlacement = 'none' | 'right' | 'left' | 'top' | 'bottom';

export interface AtomLabelLayout {
  visible: boolean;
  symbol: string;
  implicitH: number;
  hPlacement: HydrogenPlacement;
  /** Tight half-width / half-height of the heavy-atom box centered at (x, y) for bond clipping */
  boxHalfW: number;
  boxHalfH: number;
  /** Full text string (for backward compatibility / accessibility) */
  text: string;
  hOnLeft: boolean;
}

const LEFT_HYDRIDE_ELEMENTS = new Set([8, 9, 16, 17, 34, 35, 52, 53]); // H2O, HF, H2S, HCl, H2Se, HBr, H2Te, HI

/**
 * 依据 IUPAC 2008 / ACS 1996（ChemDraw）规范计算原子符号与隐式氢的排布：
 * 1. 重原子符号（O/N/S/P/Cl 等）始终精准锚定在键交点 (x, y)，绝不因 H 而偏移；
 * 2. 碳链/环内多键杂原子（如 R–NH–R、酰胺 –C(=O)–NH–R'、吡咯/哌啶 NH）的 H 垂直堆叠在远离双键张角的空旷侧（上方或下方），彻底避免“键指向 H”的假象；
 * 3. 端基杂原子按成键方向自动翻转（HO– / –OH、H₂N– / –NH₂），重原子保持在键端点；
 * 4. 累积二烯中心碳（=C=）按规范显式标出 C。
 */
export function computeAtomLabelLayout(
  atom: AtomNode,
  neighborCoords: Array<[number, number]>,
  neighborBondOrders?: number[]
): AtomLabelLayout {
  const sym = elementByNum(atom.atomic_num).symbol;
  const deg = neighborCoords.length;

  // 累积二烯（allene =C=）：2 条双键的中心碳按 IUPAC 规范应显式显示 C
  const isAlleneCenter =
    atom.atomic_num === 6 &&
    deg === 2 &&
    Boolean(neighborBondOrders && neighborBondOrders.every((o) => o === 2));

  if (
    atom.atomic_num === 6 &&
    deg > 0 &&
    atom.formal_charge === 0 &&
    atom.radical_electrons === 0 &&
    !isAlleneCenter
  ) {
    return {
      visible: false,
      symbol: sym,
      implicitH: atom.implicit_h,
      hPlacement: 'none',
      boxHalfW: 0,
      boxHalfH: 0,
      text: '',
      hOnLeft: false,
    };
  }

  const boxHalfW = Math.max(8.5, sym.length * 4.8 + 4.0);
  const boxHalfH = 9.5;
  const impH = atom.implicit_h;

  if (impH <= 0) {
    return {
      visible: true,
      symbol: sym,
      implicitH: 0,
      hPlacement: 'none',
      boxHalfW,
      boxHalfH,
      text: sym,
      hOnLeft: false,
    };
  }

  let hPlacement: HydrogenPlacement = 'right';
  if (deg === 0) {
    hPlacement = LEFT_HYDRIDE_ELEMENTS.has(atom.atomic_num) ? 'left' : 'right';
  } else {
    const [ax, ay] = atom.pos_2d;
    let sumUx = 0;
    let sumUy = 0;
    let hasLeft = false;
    let hasRight = false;
    for (const [nx, ny] of neighborCoords) {
      const dx = nx - ax;
      const dy = ny - ay;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      sumUx += ux;
      sumUy += uy;
      if (ux < -0.25) hasLeft = true;
      if (ux > 0.25) hasRight = true;
    }

    if (deg >= 2 && hasLeft && hasRight) {
      // 碳链/环内杂原子（左右均有键）：H 垂直堆叠在开角外侧（键向下则 H 在上，键向上则 H 在下）
      hPlacement = sumUy >= -0.05 ? 'top' : 'bottom';
    } else if (deg === 1) {
      // 端基杂原子：邻居在右侧则 H 置左（HO– / H₂N–），否则 H 置右（–OH / –NH₂）
      hPlacement = sumUx > 0.25 ? 'left' : 'right';
    } else {
      // 多键且均偏向同一侧（例如六元环左/右侧垂直边上的 NH）：H 放在另一侧空旷水平方向
      hPlacement = sumUx > 0.15 ? 'left' : 'right';
    }
  }

  const hStr = impH === 1 ? 'H' : `H${impH}`;
  const hOnLeft = hPlacement === 'left';
  return {
    visible: true,
    symbol: sym,
    implicitH: impH,
    hPlacement,
    boxHalfW,
    boxHalfH,
    text: hOnLeft ? `${hStr}${sym}` : `${sym}${hStr}`,
    hOnLeft,
  };
}

export function formatAtomLabel(
  atom: AtomNode,
  neighborCoords: Array<[number, number]>
): { text: string; hOnLeft: boolean } {
  const layout = computeAtomLabelLayout(atom, neighborCoords);
  return { text: layout.text, hOnLeft: layout.hOnLeft };
}

/**
 * 计算化学键线段在可见原子标签外接矩形边界处的精确裁剪端点（Bond Clipping），
 * 使单/双/三键与立体键干净地止于元素符号外缘，避免键线刺穿文字或留下生硬圆洞。
 */
export function clipBondEndpoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  startLayout: AtomLabelLayout | null,
  endLayout: AtomLabelLayout | null
): { x1: number; y1: number; x2: number; y2: number; dx: number; dy: number; len: number } {
  const rawDx = x2 - x1;
  const rawDy = y2 - y1;
  const rawLen = Math.hypot(rawDx, rawDy) || 1;
  const ux = rawDx / rawLen;
  const uy = rawDy / rawLen;

  const rayBoxExit = (layout: AtomLabelLayout | null, dirX: number, dirY: number): number => {
    if (!layout || !layout.visible) return 0;
    const tx = Math.abs(dirX) > 1e-4 ? layout.boxHalfW / Math.abs(dirX) : Infinity;
    const ty = Math.abs(dirY) > 1e-4 ? layout.boxHalfH / Math.abs(dirY) : Infinity;
    const d = Math.min(tx, ty);
    return Math.min(d, rawLen * 0.42);
  };

  const trimA = rayBoxExit(startLayout, ux, uy);
  const trimB = rayBoxExit(endLayout, -ux, -uy);

  const cx1 = x1 + ux * trimA;
  const cy1 = y1 + uy * trimA;
  const cx2 = x2 - ux * trimB;
  const cy2 = y2 - uy * trimB;
  const dx = cx2 - cx1;
  const dy = cy2 - cy1;
  return {
    x1: cx1,
    y1: cy1,
    x2: cx2,
    y2: cy2,
    dx,
    dy,
    len: Math.hypot(dx, dy) || 1,
  };
}

/**
 * 在远离所有成键邻居的空旷扇区排布孤对电子点对与自由基单点
 */
export function computeLonePairDots(
  atom: AtomNode,
  neighborCoords: Array<[number, number]>,
  radius = 18,
  hPlacement: HydrogenPlacement = 'none'
): Array<[number, number]> {
  const totalGroups = atom.lone_pairs + (atom.radical_electrons > 0 ? 1 : 0);
  if (totalGroups === 0) return [];

  const [x, y] = atom.pos_2d;
  // 把隐式氢占位方向也计入“已占用扇区”，防止孤对电子点与堆叠的 H 发生碰撞
  const occupiedDirs: Array<[number, number]> = neighborCoords.map(([nx, ny]) => {
    const dx = nx - x;
    const dy = ny - y;
    const len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  });
  if (hPlacement === 'top') occupiedDirs.push([0, -1]);
  else if (hPlacement === 'bottom') occupiedDirs.push([0, 1]);
  else if (hPlacement === 'left') occupiedDirs.push([-1, 0]);
  else if (hPlacement === 'right') occupiedDirs.push([1, 0]);

  let openAngle = -Math.PI / 2;
  if (occupiedDirs.length > 0) {
    let sx = 0;
    let sy = 0;
    for (const [ux, uy] of occupiedDirs) {
      sx += ux;
      sy += uy;
    }
    if (Math.hypot(sx, sy) > 0.05) {
      openAngle = Math.atan2(-sy, -sx);
    } else if (hPlacement === 'top' || hPlacement === 'bottom') {
      // 左右成键 + 垂直堆叠 H 时，孤对电子放在侧面偏离 H 的空位
      openAngle = hPlacement === 'top' ? Math.PI * 0.18 : -Math.PI * 0.18;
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
