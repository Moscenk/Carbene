/**
 * 3D 反应路径机理轨迹生成器（全组分 + 分步中间体关键帧 + Catmull-Rom 弧线避碰 + 动态成键/断键指示）
 * 支持多个反应物与多个产物（含副产物）在 3D 空间完整预组织、按化学拓扑匹配原子、
 * 依据反应机理（亲核酰基取代 / SN2 / SN1 / E2 / 周环 / 羰基加成 / 质子转移等）构造过渡态 [TS‡] 与关键中间体 [INT]，
 * 输出标准多帧 XYZ 与每帧动态成键/断键虚线坐标供 3Dmol.js 交互播放与导出。
 */

import type { MechanismArchetype, MechanismPlan, MechanismStageSummary } from '../kernel/mechanismStageBuilder';

export interface Atom3D {
  symbol: string;
  x: number;
  y: number;
  z: number;
}

export interface Bond3D {
  i: number;
  j: number;
  order: number;
}

export interface FrameDynamicBondHint {
  kind: 'forming' | 'breaking';
  from: [number, number, number];
  to: [number, number, number];
  /** 0..1 虚线强调强度 */
  strength: number;
}

export interface ReactionTrajectory {
  framesXyz: string[];
  multiFrameXyz: string;
  frameCount: number;
  atomCount: number;
  /** 反应机理名称与分步阶段（含过渡态 [TS‡] 与关键中间体 [INT]） */
  mechanismName?: string;
  stages?: MechanismStageSummary[];
  reactantLabels?: string[];
  productLabels?: string[];
  /** 每帧正在形成/断裂的化学键 3D 虚线端点 */
  frameBondHints?: FrameDynamicBondHint[][];
}

export function parseSdfAtoms3D(sdf: string): Atom3D[] {
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 4) return [];
  const counts = lines[3];
  const nAtoms = parseInt(counts.slice(0, 3).trim(), 10);
  if (!Number.isFinite(nAtoms) || nAtoms <= 0) return [];
  const atoms: Atom3D[] = [];
  for (let i = 0; i < nAtoms; i++) {
    const line = lines[4 + i];
    if (!line) break;
    const x = parseFloat(line.slice(0, 10).trim());
    const y = parseFloat(line.slice(10, 20).trim());
    const z = parseFloat(line.slice(20, 30).trim());
    const symbol = line.slice(31, 34).trim() || 'C';
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      atoms.push({ symbol, x, y, z });
    }
  }
  return atoms;
}

export function parseSdfBonds3D(sdf: string): Bond3D[] {
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 4) return [];
  const counts = lines[3];
  const nAtoms = parseInt(counts.slice(0, 3).trim(), 10);
  const nBonds = parseInt(counts.slice(3, 6).trim(), 10);
  if (!Number.isFinite(nAtoms) || !Number.isFinite(nBonds) || nAtoms <= 0 || nBonds <= 0) return [];
  const bonds: Bond3D[] = [];
  for (let b = 0; b < nBonds; b++) {
    const line = lines[4 + nAtoms + b];
    if (!line) break;
    const i = parseInt(line.slice(0, 3).trim(), 10) - 1;
    const j = parseInt(line.slice(3, 6).trim(), 10) - 1;
    const order = parseInt(line.slice(6, 9).trim(), 10) || 1;
    if (Number.isFinite(i) && Number.isFinite(j) && i >= 0 && j >= 0 && i < nAtoms && j < nAtoms && i !== j) {
      bonds.push({ i, j, order });
    }
  }
  return bonds;
}

/** 将含显式氢的 3D SDF 转为标准全原子 XYZ（供 xTB / ORCA 量子化学引擎使用） */
export function sdfToAllAtomXyz(sdf: string, title = 'Carbene3D'): string | null {
  if (!sdf) return null;
  const atoms = parseSdfAtoms3D(sdf);
  if (atoms.length === 0) return null;
  const lines = [String(atoms.length), title];
  for (const a of atoms) {
    lines.push(
      `${a.symbol.padEnd(2, ' ')}  ${a.x.toFixed(6).padStart(12, ' ')}  ${a.y.toFixed(6).padStart(12, ' ')}  ${a.z.toFixed(6).padStart(12, ' ')}`
    );
  }
  return lines.join('\n');
}

/** 将 xTB/ORCA 优化后的全原子 3D 坐标写回原 SDF（保留键连接与显式氢） */
export function patchSdfWithCoords3D(
  sdf: string,
  coords: Array<[number, number, number]>
): string | null {
  if (!sdf || coords.length === 0) return null;
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 4) return null;
  const nAtoms = parseInt(lines[3].slice(0, 3).trim(), 10);
  if (!Number.isFinite(nAtoms) || nAtoms <= 0 || coords.length < nAtoms) return null;
  const out = [...lines];
  for (let i = 0; i < nAtoms; i++) {
    const line = out[4 + i];
    if (!line || line.length < 31) return null;
    const [x, y, z] = coords[i];
    out[4 + i] =
      x.toFixed(4).padStart(10, ' ') +
      y.toFixed(4).padStart(10, ' ') +
      z.toFixed(4).padStart(10, ' ') +
      line.slice(30);
  }
  return out.join('\n');
}

function centerAtoms(atoms: Atom3D[]): Atom3D[] {
  if (atoms.length === 0) return [];
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const a of atoms) {
    cx += a.x;
    cy += a.y;
    cz += a.z;
  }
  cx /= atoms.length;
  cy /= atoms.length;
  cz /= atoms.length;
  return atoms.map((a) => ({
    symbol: a.symbol,
    x: a.x - cx,
    y: a.y - cy,
    z: a.z - cz,
  }));
}

interface ParsedMolecule3D {
  atoms: Atom3D[];
  bonds: Bond3D[];
  radius: number;
  title: string;
}

function parseMolecule3D(sdf: string, title: string): ParsedMolecule3D | null {
  const rawAtoms = parseSdfAtoms3D(sdf);
  if (rawAtoms.length === 0) return null;
  const atoms = centerAtoms(rawAtoms);
  const bonds = parseSdfBonds3D(sdf);
  let maxR = 1.0;
  for (const a of atoms) {
    const r = Math.hypot(a.x, a.y, a.z);
    if (r > maxR) maxR = r;
  }
  return { atoms, bonds, radius: maxR, title };
}

/**
 * 将多个分子在 3D 空间沿合理碰撞/分离方位组装为一个完整复合体（绝不重叠、保留各分子内部键连）。
 */
function assembleComplex3D(
  molecules: ParsedMolecule3D[],
  gapAngstrom: number,
  sideSign = 1
): { atoms: Atom3D[]; bonds: Bond3D[]; molIndex: number[] } {
  if (molecules.length === 0) return { atoms: [], bonds: [], molIndex: [] };
  const atoms: Atom3D[] = [];
  const bonds: Bond3D[] = [];
  const molIndex: number[] = [];

  // 主分子（最重者）置中，其余伴随反应物/副产物按黄金角分布摆放在外围碰撞壳层
  const indexed = molecules.map((m, idx) => ({ m, idx }));
  indexed.sort((a, b) => b.m.atoms.length - a.m.atoms.length);

  const primary = indexed[0].m;
  const offsets = new Map<number, [number, number, number]>();
  offsets.set(indexed[0].idx, [0, 0, 0]);

  const directions: Array<[number, number, number]> = [
    [1 * sideSign, 0.32, 0.25],
    [-1 * sideSign, -0.28, 0.35],
    [0.25, 1.0, -0.3],
    [-0.25, -1.0, -0.3],
    [0.6 * sideSign, 0.6, 0.55],
  ];

  for (let k = 1; k < indexed.length; k++) {
    const { m, idx } = indexed[k];
    const dir = directions[(k - 1) % directions.length];
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dist = primary.radius + m.radius + gapAngstrom;
    offsets.set(idx, [(dir[0] / len) * dist, (dir[1] / len) * dist, (dir[2] / len) * dist]);
  }

  for (let mIdx = 0; mIdx < molecules.length; mIdx++) {
    const mol = molecules[mIdx];
    const [ox, oy, oz] = offsets.get(mIdx) ?? [0, 0, 0];
    const base = atoms.length;
    for (const a of mol.atoms) {
      atoms.push({ symbol: a.symbol, x: a.x + ox, y: a.y + oy, z: a.z + oz });
      molIndex.push(mIdx);
    }
    for (const b of mol.bonds) {
      bonds.push({ i: base + b.i, j: base + b.j, order: b.order });
    }
  }

  return { atoms: centerAtoms(atoms), bonds, molIndex };
}

function buildNeighborFingerprints(atoms: Atom3D[], bonds: Bond3D[]): string[] {
  const adj: string[][] = atoms.map(() => []);
  for (const b of bonds) {
    if (atoms[b.i] && atoms[b.j]) {
      adj[b.i].push(atoms[b.j].symbol);
      adj[b.j].push(atoms[b.i].symbol);
    }
  }
  return adj.map((list) => list.sort().join(','));
}

function bondSetKey(u: number, v: number): string {
  return u < v ? `${u}-${v}` : `${v}-${u}`;
}

/** 三次 Catmull-Rom 样条插值（支持多关键帧平滑弧线运动，彻底告别生硬直线 lerp） */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleKeyframeCurve(
  keyframes: Array<{ xi: number; pos: Array<[number, number, number]> }>,
  xi: number
): Array<[number, number, number]> {
  const n = keyframes.length;
  if (n === 0) return [];
  if (xi <= keyframes[0].xi) return keyframes[0].pos.map((p) => [...p] as [number, number, number]);
  if (xi >= keyframes[n - 1].xi) {
    return keyframes[n - 1].pos.map((p) => [...p] as [number, number, number]);
  }
  let seg = 0;
  for (let k = 0; k < n - 1; k++) {
    if (xi >= keyframes[k].xi && xi <= keyframes[k + 1].xi) {
      seg = k;
      break;
    }
  }
  const k0 = Math.max(0, seg - 1);
  const k1 = seg;
  const k2 = Math.min(n - 1, seg + 1);
  const k3 = Math.min(n - 1, seg + 2);
  const span = keyframes[k2].xi - keyframes[k1].xi || 1;
  const t = Math.max(0, Math.min(1, (xi - keyframes[k1].xi) / span));
  const count = keyframes[0].pos.length;
  const out: Array<[number, number, number]> = new Array(count);
  for (let i = 0; i < count; i++) {
    const a0 = keyframes[k0].pos[i];
    const a1 = keyframes[k1].pos[i];
    const a2 = keyframes[k2].pos[i];
    const a3 = keyframes[k3].pos[i];
    out[i] = [
      catmullRom(a0[0], a1[0], a2[0], a3[0], t),
      catmullRom(a0[1], a1[1], a2[1], a3[1], t),
      catmullRom(a0[2], a1[2], a2[2], a3[2], t),
    ];
  }
  return out;
}

/** 轻量短程非键排斥弛豫，避免中间帧原子互相穿模 */
function relaxCollisions(
  coords: Array<[number, number, number]>,
  symbols: string[],
  bondedSet: Set<string>
): void {
  const n = coords.length;
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (bondedSet.has(bondSetKey(i, j))) continue;
        const dx = coords[j][0] - coords[i][0];
        const dy = coords[j][1] - coords[i][1];
        const dz = coords[j][2] - coords[i][2];
        const d = Math.hypot(dx, dy, dz);
        const minDist = symbols[i] === 'H' || symbols[j] === 'H' ? 0.95 : 1.35;
        if (d > 1e-4 && d < minDist) {
          const push = (minDist - d) * 0.32;
          const ux = dx / d;
          const uy = dy / d;
          const uz = dz / d;
          coords[i][0] -= ux * push;
          coords[i][1] -= uy * push;
          coords[i][2] -= uz * push;
          coords[j][0] += ux * push;
          coords[j][1] += uy * push;
          coords[j][2] += uz * push;
        }
      }
    }
  }
}

export interface MultiComponentTrajectoryOptions {
  reactants: Array<{ sdf: string; title: string }>;
  products: Array<{ sdf: string; title: string }>;
  mechanismPlan?: MechanismPlan;
  frameCount?: number;
}

/**
 * 全组分、机理驱动的 3D 反应路径动画生成器：
 * - 完整包含全部反应物与全部产物（含副产物），消除“只有一个反应物和一个产物 / 凭空从空中飞来”的失真；
 * - 按化学拓扑指纹匹配原子，自动识别成键对与断键对；
 * - 依据机理类型生成分步关键帧（反应物复合体 → TS1‡ → 中间体 INT → TS2‡ → 产物分离态），
 *   采用 Catmull-Rom 弧线样条 + Bürgi-Dunitz/法向弧线偏移 + 短程防穿模弛豫。
 */
export function buildMultiComponentReactionTrajectory(
  opts: MultiComponentTrajectoryOptions
): ReactionTrajectory | null {
  const frameCount = opts.frameCount ?? 41;
  const parsedR = opts.reactants
    .map((r) => parseMolecule3D(r.sdf, r.title))
    .filter((m): m is ParsedMolecule3D => Boolean(m));
  const parsedP = opts.products
    .map((p) => parseMolecule3D(p.sdf, p.title))
    .filter((m): m is ParsedMolecule3D => Boolean(m));

  if (parsedR.length === 0 || parsedP.length === 0) return null;

  const rComplex = assembleComplex3D(parsedR, 1.55, 1);
  const pComplex = assembleComplex3D(parsedP, 2.05, 1);
  const rFp = buildNeighborFingerprints(rComplex.atoms, rComplex.bonds);
  const pFp = buildNeighborFingerprints(pComplex.atoms, pComplex.bonds);

  // 拓扑 + 空间综合代价匹配（优先匹配同元素且局部化学环境一致的骨架原子）
  const usedP = new Set<number>();
  const rToP = new Map<number, number>();
  const pairs: Array<{
    symbol: string;
    r: [number, number, number];
    p: [number, number, number];
    rOrigIdx: number | null;
    pOrigIdx: number | null;
    rMol: number;
    pMol: number;
  }> = [];

  // 先匹配重原子，再匹配氢原子
  const rOrder = rComplex.atoms
    .map((a, idx) => ({ idx, isH: a.symbol === 'H' }))
    .sort((a, b) => Number(a.isH) - Number(b.isH));

  for (const { idx: i } of rOrder) {
    const r = rComplex.atoms[i];
    let bestJ = -1;
    let bestCost = Infinity;
    for (let j = 0; j < pComplex.atoms.length; j++) {
      if (usedP.has(j) || pComplex.atoms[j].symbol !== r.symbol) continue;
      const p = pComplex.atoms[j];
      const dist = Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z);
      const fpPenalty = rFp[i] === pFp[j] ? 0 : 2.1;
      const molPenalty = rComplex.molIndex[i] === pComplex.molIndex[j] ? 0 : 0.45;
      const cost = dist + fpPenalty + molPenalty;
      if (cost < bestCost) {
        bestCost = cost;
        bestJ = j;
      }
    }
    if (bestJ >= 0) {
      usedP.add(bestJ);
      rToP.set(i, bestJ);
      const p = pComplex.atoms[bestJ];
      pairs.push({
        symbol: r.symbol,
        r: [r.x, r.y, r.z],
        p: [p.x, p.y, p.z],
        rOrigIdx: i,
        pOrigIdx: bestJ,
        rMol: rComplex.molIndex[i],
        pMol: pComplex.molIndex[bestJ],
      });
    } else {
      // 未配平残余离去原子：沿分子外法向平滑移出反应壳层
      const rLen = Math.hypot(r.x, r.y, r.z) || 1;
      pairs.push({
        symbol: r.symbol,
        r: [r.x, r.y, r.z],
        p: [r.x + (r.x / rLen) * 3.1, r.y + (r.y / rLen) * 3.1, r.z + (r.z / rLen) * 3.1],
        rOrigIdx: i,
        pOrigIdx: null,
        rMol: rComplex.molIndex[i],
        pMol: -1,
      });
    }
  }

  for (let j = 0; j < pComplex.atoms.length; j++) {
    if (usedP.has(j)) continue;
    const p = pComplex.atoms[j];
    const pLen = Math.hypot(p.x, p.y, p.z) || 1;
    pairs.push({
      symbol: p.symbol,
      r: [p.x + (p.x / pLen) * 3.1, p.y + (p.y / pLen) * 3.1, p.z + (p.z / pLen) * 3.1],
      p: [p.x, p.y, p.z],
      rOrigIdx: null,
      pOrigIdx: j,
      rMol: -1,
      pMol: pComplex.molIndex[j],
    });
  }

  const rOrigToPair = new Map<number, number>();
  const pOrigToPair = new Map<number, number>();
  pairs.forEach((pr, idx) => {
    if (pr.rOrigIdx !== null) rOrigToPair.set(pr.rOrigIdx, idx);
    if (pr.pOrigIdx !== null) pOrigToPair.set(pr.pOrigIdx, idx);
  });

  // 识别初态键、终态键、正在形成的键 (forming) 与正在断裂的键 (breaking)
  const rBondSet = new Set<string>();
  const pBondSet = new Set<string>();
  const rBondList: Array<[number, number]> = [];
  const pBondList: Array<[number, number]> = [];

  for (const b of rComplex.bonds) {
    const u = rOrigToPair.get(b.i);
    const v = rOrigToPair.get(b.j);
    if (u !== undefined && v !== undefined && u !== v) {
      const k = bondSetKey(u, v);
      if (!rBondSet.has(k)) {
        rBondSet.add(k);
        rBondList.push([u, v]);
      }
    }
  }
  for (const b of pComplex.bonds) {
    const u = pOrigToPair.get(b.i);
    const v = pOrigToPair.get(b.j);
    if (u !== undefined && v !== undefined && u !== v) {
      const k = bondSetKey(u, v);
      if (!pBondSet.has(k)) {
        pBondSet.add(k);
        pBondList.push([u, v]);
      }
    }
  }

  const formingBonds: Array<[number, number]> = pBondList.filter(([u, v]) => !rBondSet.has(bondSetKey(u, v)));
  const breakingBonds: Array<[number, number]> = rBondList.filter(([u, v]) => !pBondSet.has(bondSetKey(u, v)));
  const allActiveBonds = new Set<string>([...rBondSet, ...pBondSet]);

  const formingAtomSet = new Set<number>();
  formingBonds.forEach(([u, v]) => {
    formingAtomSet.add(u);
    formingAtomSet.add(v);
  });
  const breakingAtomSet = new Set<number>();
  breakingBonds.forEach(([u, v]) => {
    breakingAtomSet.add(u);
    breakingAtomSet.add(v);
  });

  // 根据反应机理决定是“两步带中间体”还是“一步协同过渡态”
  const archetype: MechanismArchetype = opts.mechanismPlan?.archetype ?? 'general';
  const twoStep =
    opts.mechanismPlan?.hasIntermediate ??
    (archetype !== 'sn2' && archetype !== 'e2' && archetype !== 'pericyclic' && archetype !== 'acid_base');

  const lerpArc = (
    idx: number,
    frac: number,
    arcLift: number
  ): [number, number, number] => {
    const { r, p } = pairs[idx];
    const dx = p[0] - r[0];
    const dy = p[1] - r[1];
    const dz = p[2] - r[2];
    const dist = Math.hypot(dx, dy, dz);
    // 垂直于位移矢量的弧线弯曲方向（Bürgi–Dunitz / 侧面绕行，彻底消除原子直来直去）
    let nx = -dy;
    let ny = dx;
    let nz = dist > 0.3 ? 0.45 * dist : 0;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const bend = Math.sin(Math.PI * frac) * arcLift * Math.min(1.1, dist * 0.28);
    return [
      r[0] + dx * frac + (nx / nLen) * bend,
      r[1] + dy * frac + (ny / nLen) * bend,
      r[2] + dz * frac + (nz / nLen) * bend,
    ];
  };

  // 构建分步机理关键帧（Keyframes）
  const keyframes: Array<{ xi: number; pos: Array<[number, number, number]> }> = [];
  const symbols = pairs.map((pr) => pr.symbol);

  if (twoStep) {
    // Keyframe 0 (ξ=0.00): 完整反应物碰撞复合体
    keyframes.push({ xi: 0.0, pos: pairs.map((pr) => [...pr.r] as [number, number, number]) });

    // Keyframe 1 (ξ=0.28): TS1‡ — 进攻原子沿弧线逼近成键位点，原离去键仍保持未断！
    keyframes.push({
      xi: 0.28,
      pos: pairs.map((pr, idx) => {
        const isFormingOnly = formingAtomSet.has(idx) && !breakingAtomSet.has(idx);
        const isBreakingOnly = breakingAtomSet.has(idx) && !formingAtomSet.has(idx);
        const isTransfer = pr.rMol !== pr.pMol && pr.rMol >= 0 && pr.pMol >= 0;
        if (isFormingOnly || (isTransfer && !isBreakingOnly)) {
          return lerpArc(idx, 0.52, 0.95);
        }
        if (isBreakingOnly) {
          return lerpArc(idx, 0.08, 0.25); // 离去基在 TS1 阶段先保持附着，绝不提前飘走
        }
        return lerpArc(idx, 0.24, 0.3);
      }),
    });

    // Keyframe 2 (ξ=0.55): 关键反应中间体 [INT] — 新键基本成型，旧键刚出现极化微伸长
    keyframes.push({
      xi: 0.55,
      pos: pairs.map((pr, idx) => {
        const isFormingOnly = formingAtomSet.has(idx) && !breakingAtomSet.has(idx);
        const isBreakingOnly = breakingAtomSet.has(idx) && !formingAtomSet.has(idx);
        const isTransfer = pr.rMol !== pr.pMol && pr.rMol >= 0 && pr.pMol >= 0;
        if (isFormingOnly) return lerpArc(idx, 0.86, 0.42);
        if (isBreakingOnly) return lerpArc(idx, 0.26, 0.45); // 仍在中心附近，体现四面体/加合物中间体
        if (isTransfer) return lerpArc(idx, 0.72, 0.65);
        return lerpArc(idx, 0.55, 0.25);
      }),
    });

    // Keyframe 3 (ξ=0.78): TS2‡ — 离去基沿反键轨道弧线脱离、质子转移至副产物
    keyframes.push({
      xi: 0.78,
      pos: pairs.map((_, idx) => {
        const isBreakingOnly = breakingAtomSet.has(idx) && !formingAtomSet.has(idx);
        if (isBreakingOnly) return lerpArc(idx, 0.72, 0.85);
        return lerpArc(idx, 0.86, 0.25);
      }),
    });

    // Keyframe 4 (ξ=1.00): 完整产物 + 副产物分离态
    keyframes.push({ xi: 1.0, pos: pairs.map((pr) => [...pr.p] as [number, number, number]) });
  } else {
    // 一步协同机理（SN2 / E2 / 周环 / 酸碱质子转移）
    keyframes.push({ xi: 0.0, pos: pairs.map((pr) => [...pr.r] as [number, number, number]) });
    keyframes.push({
      xi: 0.5,
      pos: pairs.map((_, idx) => {
        const lift = archetype === 'sn2' ? 0.35 : 0.75;
        return lerpArc(idx, 0.5, lift);
      }),
    });
    keyframes.push({ xi: 1.0, pos: pairs.map((pr) => [...pr.p] as [number, number, number]) });
  }

  const framesXyz: string[] = [];
  const frameBondHints: FrameDynamicBondHint[][] = [];

  for (let f = 0; f < frameCount; f++) {
    const xi = frameCount > 1 ? f / (frameCount - 1) : 0;
    const coords = sampleKeyframeCurve(keyframes, xi);
    if (f > 0 && f < frameCount - 1) {
      relaxCollisions(coords, symbols, allActiveBonds);
    }

    const hints: FrameDynamicBondHint[] = [];
    // 成键虚线在 ξ ∈ [0.12, 0.82] 之间高亮显示
    if (xi >= 0.12 && xi <= 0.82) {
      const strength = Math.sin(((xi - 0.12) / 0.7) * Math.PI);
      for (const [u, v] of formingBonds.slice(0, 6)) {
        const d = Math.hypot(
          coords[u][0] - coords[v][0],
          coords[u][1] - coords[v][1],
          coords[u][2] - coords[v][2]
        );
        if (d > 1.3 && d < 4.5) {
          hints.push({ kind: 'forming', from: coords[u], to: coords[v], strength });
        }
      }
    }
    // 断键虚线在两步机理中偏向后半段 [0.35, 0.92]，协同机理在 [0.18, 0.85]
    const bStart = twoStep ? 0.35 : 0.18;
    const bEnd = twoStep ? 0.92 : 0.85;
    if (xi >= bStart && xi <= bEnd) {
      const strength = Math.sin(((xi - bStart) / (bEnd - bStart)) * Math.PI);
      for (const [u, v] of breakingBonds.slice(0, 6)) {
        const d = Math.hypot(
          coords[u][0] - coords[v][0],
          coords[u][1] - coords[v][1],
          coords[u][2] - coords[v][2]
        );
        if (d > 1.35 && d < 4.8) {
          hints.push({ kind: 'breaking', from: coords[u], to: coords[v], strength });
        }
      }
    }
    frameBondHints.push(hints);

    const lines: string[] = [
      String(pairs.length),
      `Carbene 3D Mechanistic Trajectory Frame ${f + 1}/${frameCount} (xi=${xi.toFixed(2)})`,
    ];
    for (let idx = 0; idx < pairs.length; idx++) {
      const [x, y, z] = coords[idx];
      lines.push(
        `${symbols[idx].padEnd(2, ' ')} ${x.toFixed(5).padStart(10, ' ')} ${y.toFixed(5).padStart(10, ' ')} ${z.toFixed(5).padStart(10, ' ')}`
      );
    }
    framesXyz.push(lines.join('\n'));
  }

  return {
    framesXyz,
    multiFrameXyz: framesXyz.join('\n'),
    frameCount,
    atomCount: pairs.length,
    mechanismName: opts.mechanismPlan?.mechanismName,
    stages: opts.mechanismPlan?.stages,
    reactantLabels: parsedR.map((m) => m.title),
    productLabels: parsedP.map((m) => m.title),
    frameBondHints,
  };
}

/**
 * 向后兼容的快捷入口：构建单对反应物 -> 产物 3D 轨迹（自动升级至弧线样条引擎）
 */
export function buildReactionTrajectory(
  reactantSdf: string,
  productSdf: string,
  frameCount = 35
): ReactionTrajectory | null {
  return buildMultiComponentReactionTrajectory({
    reactants: [{ sdf: reactantSdf, title: '反应物' }],
    products: [{ sdf: productSdf, title: '产物' }],
    frameCount,
  });
}
