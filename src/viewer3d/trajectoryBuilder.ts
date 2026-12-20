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
  /** 轨迹生成引擎来源与实算能量注释 */
  engineSource?: 'IDPP-Physics' | 'SE3-Geometric' | 'GFN2-xTB --path' | 'Web-UFF/NEB';
  fromCache?: boolean;
  barrierKjMol?: number | null;
  reactionEnergyKjMol?: number | null;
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

/** 将优化后的新 3D 坐标按 Kabsch 刚体叠加对齐到旧坐标，热替换时不跳视角 */
export function alignCoords3DKabsch(
  newCoords: Array<[number, number, number]>,
  oldCoords: Array<[number, number, number]>
): Array<[number, number, number]> {
  if (
    newCoords.length === 0 ||
    oldCoords.length === 0 ||
    newCoords.length !== oldCoords.length
  ) {
    return newCoords;
  }
  const src: Vec3[] = newCoords.map(([x, y, z]) => [x, y, z]);
  const dst: Vec3[] = oldCoords.map(([x, y, z]) => [x, y, z]);
  const xf = computeKabschTransform(src, dst);
  return src.map((p) => xf(p));
}

/**
 * 标准 Smidstrup–Jónsson IDPP (Image Dependent Pair Potential) + 核排斥物理松弛器：
 * 对任意中间帧按成对目标距离矩阵 d_ij(ξ) = (1-ξ)d_ij(0) + ξ d_ij(1)（权重 1/d^4）
 * 与短程核排斥势执行迭代梯度下降，使所有原子沿无穿核的连续物理势能面运动。
 */
function relaxFrameIdppPhysics(
  coords: Vec3[],
  rStart: Vec3[],
  rEnd: Vec3[],
  symbols: string[],
  activeBonds: Set<string>,
  rigidScaffoldSet: Set<number>,
  xi: number,
  iterations = 18
): void {
  const n = coords.length;
  if (n < 3 || n > 140) return;

  // 预计算目标成对距离矩阵与权重 w_ij = 1 / max(d_target, 0.85)^4
  const dTarget = new Float64Array(n * n);
  const weight = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d0 = dist3(rStart[i], rStart[j]);
      const d1 = dist3(rEnd[i], rEnd[j]);
      const dt = (1 - xi) * d0 + xi * d1;
      const idx = i * n + j;
      dTarget[idx] = dt;
      const denom = Math.max(dt, 0.85);
      const d2 = denom * denom;
      weight[idx] = 1.0 / (d2 * d2);
    }
  }

  const grad = new Float64Array(n * 3);
  const vel = new Float64Array(n * 3);
  const stepBase = 0.045;

  for (let iter = 0; iter < iterations; iter++) {
    grad.fill(0);
    for (let i = 0; i < n; i++) {
      const pi = coords[i];
      const hi = symbols[i] === 'H';
      for (let j = i + 1; j < n; j++) {
        const pj = coords[j];
        const dx = pi[0] - pj[0];
        const dy = pi[1] - pj[1];
        const dz = pi[2] - pj[2];
        const dist = Math.hypot(dx, dy, dz);
        const safeDist = Math.max(dist, 1e-4);
        const ux = dx / safeDist;
        const uy = dy / safeDist;
        const uz = dz / safeDist;

        const pairIdx = i * n + j;
        const isBonded = activeBonds.has(bondSetKey(i, j));
        const dt = dTarget[pairIdx];
        const w = weight[pairIdx];

        // 1. IDPP 距离势能梯度（化学键与近邻原子对权重自然放大；已形成离去分子键不反向拉长）
        let forceMag = 0;
        if (!(isBonded && dist < dt && xi > 0.45 && dist3(rEnd[i], rEnd[j]) < 1.85)) {
          forceMag = -2.0 * w * (dist - dt) * (isBonded ? 2.4 : 0.75);
        }

        // 2. 非成键短程核排斥势（防止 H/重原子穿核）
        if (!isBonded) {
          const hj = symbols[j] === 'H';
          const rMin = hi && hj ? 1.02 : hi || hj ? 1.24 : 1.72;
          if (dist < rMin) {
            const overlap = rMin - dist;
            forceMag += 16.0 * overlap * overlap;
          }
        }

        const fx = forceMag * ux;
        const fy = forceMag * uy;
        const fz = forceMag * uz;
        grad[i * 3] += fx;
        grad[i * 3 + 1] += fy;
        grad[i * 3 + 2] += fz;
        grad[j * 3] -= fx;
        grad[j * 3 + 1] -= fy;
        grad[j * 3 + 2] -= fz;
      }
    }

    // 带阻尼速度的轻量化 FIRE 步进，并限制单步最大位移防发散
    const damp = 0.72;
    for (let i = 0; i < n; i++) {
      const mobility = rigidScaffoldSet.has(i) ? 0.25 : 1.0;
      const vx = vel[i * 3] * damp + grad[i * 3] * stepBase * mobility;
      const vy = vel[i * 3 + 1] * damp + grad[i * 3 + 1] * stepBase * mobility;
      const vz = vel[i * 3 + 2] * damp + grad[i * 3 + 2] * stepBase * mobility;
      const vNorm = Math.hypot(vx, vy, vz);
      const maxDisp = 0.14;
      const scale = vNorm > maxDisp ? maxDisp / vNorm : 1.0;
      const dx = vx * scale;
      const dy = vy * scale;
      const dz = vz * scale;
      vel[i * 3] = dx;
      vel[i * 3 + 1] = dy;
      vel[i * 3 + 2] = dz;
      coords[i][0] += dx;
      coords[i][1] += dy;
      coords[i][2] += dz;
    }
  }
}

/** 将 xTB/ORCA 优化后的全原子 3D 坐标写回原 SDF（保留键连接与显式氢） */
export function patchSdfWithCoords3D(
  sdf: string,
  coords: Array<[number, number, number]>,
  preserveOrientation = true
): string | null {
  if (!sdf || coords.length === 0) return null;
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 4) return null;
  const nAtoms = parseInt(lines[3].slice(0, 3).trim(), 10);
  if (!Number.isFinite(nAtoms) || nAtoms <= 0 || coords.length < nAtoms) return null;
  let finalCoords = coords.slice(0, nAtoms);
  if (preserveOrientation) {
    const oldAtoms = parseSdfAtoms3D(sdf);
    if (oldAtoms.length === nAtoms) {
      const oldCoords: Array<[number, number, number]> = oldAtoms.map((a) => [a.x, a.y, a.z]);
      finalCoords = alignCoords3DKabsch(finalCoords, oldCoords);
    }
  }
  const out = [...lines];
  for (let i = 0; i < nAtoms; i++) {
    const line = out[4 + i];
    if (!line || line.length < 31) return null;
    const [x, y, z] = finalCoords[i];
    out[4 + i] =
      x.toFixed(4).padStart(10, ' ') +
      y.toFixed(4).padStart(10, ' ') +
      z.toFixed(4).padStart(10, ' ') +
      line.slice(30);
  }
  return out.join('\n');
}

export const STANDARD_XH_BOND_LENGTHS: Record<string, { target: number; max: number }> = {
  O: { target: 0.96, max: 1.22 },
  N: { target: 1.01, max: 1.25 },
  F: { target: 0.92, max: 1.15 },
  C: { target: 1.09, max: 1.30 },
  B: { target: 1.19, max: 1.40 },
  Si: { target: 1.48, max: 1.68 },
  Al: { target: 1.58, max: 1.85 },
  S: { target: 1.34, max: 1.55 },
  P: { target: 1.42, max: 1.62 },
  Cl: { target: 1.27, max: 1.48 },
  Br: { target: 1.41, max: 1.62 },
  I: { target: 1.61, max: 1.82 },
};

/** 修正 OCL 等构象器在单重原子小分子（如 H₂O=1.50 Å）上产生的过长 X–H 键，保留原键角 */
export function normalizeStretchedXHBonds(
  atoms: Array<{ symbol: string; x: number; y: number; z: number }>,
  bonds: Array<{ i: number; j: number }>
): boolean {
  let changed = false;
  for (const b of bonds) {
    const a1 = atoms[b.i];
    const a2 = atoms[b.j];
    if (!a1 || !a2) continue;
    const hAtom = a1.symbol === 'H' && a2.symbol !== 'H' ? a1 : a2.symbol === 'H' && a1.symbol !== 'H' ? a2 : null;
    const xAtom = hAtom === a1 ? a2 : hAtom === a2 ? a1 : null;
    if (!hAtom || !xAtom) continue;
    const spec = STANDARD_XH_BOND_LENGTHS[xAtom.symbol];
    if (!spec) continue;
    const dx = hAtom.x - xAtom.x;
    const dy = hAtom.y - xAtom.y;
    const dz = hAtom.z - xAtom.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > 1e-4 && (d > spec.max || d < 0.65)) {
      const s = spec.target / d;
      hAtom.x = xAtom.x + dx * s;
      hAtom.y = xAtom.y + dy * s;
      hAtom.z = xAtom.z + dz * s;
      changed = true;
    }
  }
  return changed;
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
  adjHeavy: number[][];
  heavyAdjWithOrder: Array<Array<{ to: number; order: number }>>;
  heavyIndices: number[];
  hOfHeavy: Map<number, number[]>;
  ringSizes: number[][];
  hop1Key: string[];
  hop2Key: string[];
}

type Vec3 = [number, number, number];

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function norm3(a: Vec3): Vec3 {
  const len = Math.hypot(a[0], a[1], a[2]);
  return len > 1e-8 ? [a[0] / len, a[1] / len, a[2] / len] : [0, 0, 1];
}

function computeCentroid3(pts: Vec3[]): Vec3 {
  if (pts.length === 0) return [0, 0, 0];
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const p of pts) {
    sx += p[0];
    sy += p[1];
    sz += p[2];
  }
  return [sx / pts.length, sy / pts.length, sz / pts.length];
}

function detectSmallRingMembership(nAtoms: number, adjHeavy: number[][]): number[][] {
  const ringSizes: Set<number>[] = Array.from({ length: nAtoms }, () => new Set<number>());
  for (let start = 0; start < nAtoms; start++) {
    if (adjHeavy[start].length < 2) continue;
    const dfs = (cur: number, depth: number, path: number[]) => {
      for (const nb of adjHeavy[cur]) {
        if (nb === start && depth >= 3) {
          for (const v of path) ringSizes[v].add(depth);
        } else if (nb > start && depth < 7 && !path.includes(nb)) {
          path.push(nb);
          dfs(nb, depth + 1, path);
          path.pop();
        }
      }
    };
    dfs(start, 1, [start]);
  }
  return ringSizes.map((s) => [...s].sort((a, b) => a - b));
}

function parseMolecule3D(sdf: string, title: string): ParsedMolecule3D | null {
  const rawAtoms = parseSdfAtoms3D(sdf);
  if (rawAtoms.length === 0) return null;
  let atoms = centerAtoms(rawAtoms);
  const bonds = parseSdfBonds3D(sdf);
  if (normalizeStretchedXHBonds(atoms, bonds)) {
    atoms = centerAtoms(atoms);
  }
  let maxR = 1.0;
  for (const a of atoms) {
    const r = Math.hypot(a.x, a.y, a.z);
    if (r > maxR) maxR = r;
  }

  const adjHeavy: number[][] = atoms.map(() => []);
  const heavyAdjWithOrder: Array<Array<{ to: number; order: number }>> = atoms.map(() => []);
  const hOfHeavy = new Map<number, number[]>();
  for (const b of bonds) {
    const ai = atoms[b.i];
    const aj = atoms[b.j];
    if (!ai || !aj) continue;
    if (ai.symbol !== 'H' && aj.symbol !== 'H') {
      adjHeavy[b.i].push(b.j);
      adjHeavy[b.j].push(b.i);
      heavyAdjWithOrder[b.i].push({ to: b.j, order: b.order });
      heavyAdjWithOrder[b.j].push({ to: b.i, order: b.order });
    } else if (ai.symbol === 'H' && aj.symbol !== 'H') {
      const list = hOfHeavy.get(b.j) ?? [];
      list.push(b.i);
      hOfHeavy.set(b.j, list);
    } else if (aj.symbol === 'H' && ai.symbol !== 'H') {
      const list = hOfHeavy.get(b.i) ?? [];
      list.push(b.j);
      hOfHeavy.set(b.i, list);
    }
  }

  const heavyIndices = atoms.map((a, idx) => (a.symbol !== 'H' ? idx : -1)).filter((x) => x >= 0);
  const ringSizes = detectSmallRingMembership(atoms.length, adjHeavy);
  const hop1Key = atoms.map((a, i) => {
    if (a.symbol === 'H') return 'H';
    const nbrs = adjHeavy[i].map((nb) => atoms[nb].symbol).sort().join('');
    const hCnt = (hOfHeavy.get(i) ?? []).length;
    const rTag = ringSizes[i].join(',');
    return `${a.symbol}[${rTag}](${nbrs})H${hCnt}`;
  });
  const hop2Key = atoms.map((a, i) => {
    if (a.symbol === 'H') return 'H';
    const nbrHop1 = adjHeavy[i].map((nb) => hop1Key[nb]).sort().join(';');
    return `${hop1Key[i]}->{${nbrHop1}}`;
  });

  return {
    atoms,
    bonds,
    radius: maxR,
    title,
    adjHeavy,
    heavyAdjWithOrder,
    heavyIndices,
    hOfHeavy,
    ringSizes,
    hop1Key,
    hop2Key,
  };
}

function bondSetKey(u: number, v: number): string {
  return u < v ? `${u}-${v}` : `${v}-${u}`;
}

/**
 * 计算 Horn 四元数刚体旋转 + 平移（Kabsch 算法，严格保手性 det(R) = +1 绝不发生镜像翻转），
 * 将点集 src 对齐到 dst。
 */
function maxEigenvector4x4Symmetric(mat: number[][]): [number, number, number, number] {
  const a = mat.map((row) => [...row]);
  const v = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  for (let sweep = 0; sweep < 36; sweep++) {
    let p = 0;
    let q = 1;
    let maxOff = 0;
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const val = Math.abs(a[i][j]);
        if (val > maxOff) {
          maxOff = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-12) break;
    const app = a[p][p];
    const aqq = a[q][q];
    const apq = a[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;
    a[p][p] = app - t * apq;
    a[q][q] = aqq + t * apq;
    a[p][q] = 0;
    a[q][p] = 0;
    for (let r = 0; r < 4; r++) {
      if (r === p || r === q) continue;
      const arp = a[r][p];
      const arq = a[r][q];
      a[r][p] = c * arp - s * arq;
      a[p][r] = a[r][p];
      a[r][q] = s * arp + c * arq;
      a[q][r] = a[r][q];
    }
    for (let r = 0; r < 4; r++) {
      const vrp = v[r][p];
      const vrq = v[r][q];
      v[r][p] = c * vrp - s * vrq;
      v[r][q] = s * vrp + c * vrq;
    }
  }
  let bestCol = 0;
  for (let col = 1; col < 4; col++) {
    if (a[col][col] > a[bestCol][bestCol]) bestCol = col;
  }
  const qLen = Math.hypot(v[0][bestCol], v[1][bestCol], v[2][bestCol], v[3][bestCol]) || 1;
  return [
    v[0][bestCol] / qLen,
    v[1][bestCol] / qLen,
    v[2][bestCol] / qLen,
    v[3][bestCol] / qLen,
  ];
}

function rotationFromTwoVectors(srcVec: Vec3, dstVec: Vec3): number[][] {
  const u = norm3(srcVec);
  const v = norm3(dstVec);
  const d = Math.max(-1, Math.min(1, dot3(u, v)));
  if (d > 0.99999) {
    return [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
  }
  let axis = cross3(u, v);
  if (Math.hypot(axis[0], axis[1], axis[2]) < 1e-6) {
    const ortho: Vec3 = Math.abs(u[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
    axis = cross3(u, ortho);
  }
  axis = norm3(axis);
  const angle = Math.acos(d);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  const [x, y, z] = axis;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

export type UnitQuat = [number, number, number, number];

export function rotateVecByQuat(q: UnitQuat, v: Vec3): Vec3 {
  const [qw, qx, qy, qz] = q;
  return [
    (1 - 2 * (qy * qy + qz * qz)) * v[0] + 2 * (qx * qy - qw * qz) * v[1] + 2 * (qx * qz + qw * qy) * v[2],
    2 * (qx * qy + qw * qz) * v[0] + (1 - 2 * (qx * qx + qz * qz)) * v[1] + 2 * (qy * qz - qw * qx) * v[2],
    2 * (qx * qz - qw * qy) * v[0] + 2 * (qy * qz + qw * qx) * v[1] + (1 - 2 * (qx * qx + qy * qy)) * v[2],
  ];
}

export function slerpQuat(q0: UnitQuat, q1: UnitQuat, t: number): UnitQuat {
  let [w0, x0, y0, z0] = q0;
  let [w1, x1, y1, z1] = q1;
  let cosHalf = w0 * w1 + x0 * x1 + y0 * y1 + z0 * z1;
  if (cosHalf < 0) {
    w1 = -w1; x1 = -x1; y1 = -y1; z1 = -z1;
    cosHalf = -cosHalf;
  }
  if (cosHalf > 0.9995) {
    const rw = w0 + t * (w1 - w0);
    const rx = x0 + t * (x1 - x0);
    const ry = y0 + t * (y1 - y0);
    const rz = z0 + t * (z1 - z0);
    const len = Math.hypot(rw, rx, ry, rz) || 1;
    return [rw / len, rx / len, ry / len, rz / len];
  }
  const halfTheta = Math.acos(Math.min(1, Math.max(-1, cosHalf)));
  const sinHalf = Math.sqrt(1 - cosHalf * cosHalf) || 1;
  const ratioA = Math.sin((1 - t) * halfTheta) / sinHalf;
  const ratioB = Math.sin(t * halfTheta) / sinHalf;
  return [
    w0 * ratioA + w1 * ratioB,
    x0 * ratioA + x1 * ratioB,
    y0 * ratioA + y1 * ratioB,
    z0 * ratioA + z1 * ratioB,
  ];
}

function quatFromRotationMatrix(R: number[][]): UnitQuat {
  const tr = R[0][0] + R[1][1] + R[2][2];
  let qw = 1, qx = 0, qy = 0, qz = 0;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1.0) * 2;
    qw = 0.25 * s;
    qx = (R[2][1] - R[1][2]) / s;
    qy = (R[0][2] - R[2][0]) / s;
    qz = (R[1][0] - R[0][1]) / s;
  } else if (R[0][0] > R[1][1] && R[0][0] > R[2][2]) {
    const s = Math.sqrt(1.0 + R[0][0] - R[1][1] - R[2][2]) * 2;
    qw = (R[2][1] - R[1][2]) / s;
    qx = 0.25 * s;
    qy = (R[0][1] + R[1][0]) / s;
    qz = (R[0][2] + R[2][0]) / s;
  } else if (R[1][1] > R[2][2]) {
    const s = Math.sqrt(1.0 + R[1][1] - R[0][0] - R[2][2]) * 2;
    qw = (R[0][2] - R[2][0]) / s;
    qx = (R[0][1] + R[1][0]) / s;
    qy = 0.25 * s;
    qz = (R[1][2] + R[2][1]) / s;
  } else {
    const s = Math.sqrt(1.0 + R[2][2] - R[0][0] - R[1][1]) * 2;
    qw = (R[1][0] - R[0][1]) / s;
    qx = (R[0][2] + R[2][0]) / s;
    qy = (R[1][2] + R[2][1]) / s;
    qz = 0.25 * s;
  }
  const len = Math.hypot(qw, qx, qy, qz) || 1;
  return [qw / len, qx / len, qy / len, qz / len];
}

export function computeKabschQuaternion(srcPoints: Vec3[], dstPoints: Vec3[]): UnitQuat {
  const n = Math.min(srcPoints.length, dstPoints.length);
  if (n <= 1) return [1, 0, 0, 0];
  if (n === 2) {
    const R = rotationFromTwoVectors(sub3(srcPoints[1], srcPoints[0]), sub3(dstPoints[1], dstPoints[0]));
    return quatFromRotationMatrix(R);
  }
  const cSrc = computeCentroid3(srcPoints.slice(0, n));
  const cDst = computeCentroid3(dstPoints.slice(0, n));
  let sxx = 0, sxy = 0, sxz = 0;
  let syx = 0, syy = 0, syz = 0;
  let szx = 0, szy = 0, szz = 0;
  for (let i = 0; i < n; i++) {
    const px = srcPoints[i][0] - cSrc[0];
    const py = srcPoints[i][1] - cSrc[1];
    const pz = srcPoints[i][2] - cSrc[2];
    const qx = dstPoints[i][0] - cDst[0];
    const qy = dstPoints[i][1] - cDst[1];
    const qz = dstPoints[i][2] - cDst[2];
    sxx += px * qx; sxy += px * qy; sxz += px * qz;
    syx += py * qx; syy += py * qy; syz += py * qz;
    szx += pz * qx; szy += pz * qy; szz += pz * qz;
  }
  const N = [
    [sxx + syy + szz, syz - szy, szx - sxz, sxy - syx],
    [syz - szy, sxx - syy - szz, sxy + syx, szx + sxz],
    [szx - sxz, sxy + syx, -sxx + syy - szz, syz + szy],
    [sxy - syx, szx + sxz, syz + szy, -sxx - syy + szz],
  ];
  return maxEigenvector4x4Symmetric(N);
}

export function computeKabschTransform(
  srcPoints: Vec3[],
  dstPoints: Vec3[]
): (p: Vec3) => Vec3 {
  const n = Math.min(srcPoints.length, dstPoints.length);
  if (n === 0) return (p) => [...p] as Vec3;
  const cSrc = computeCentroid3(srcPoints.slice(0, n));
  const cDst = computeCentroid3(dstPoints.slice(0, n));
  if (n === 1) {
    return (p) => [p[0] - cSrc[0] + cDst[0], p[1] - cSrc[1] + cDst[1], p[2] - cSrc[2] + cDst[2]];
  }
  const q = computeKabschQuaternion(srcPoints, dstPoints);
  return (p) => add3(rotateVecByQuat(q, sub3(p, cSrc)), cDst);
}

interface FlatHeavyRef {
  flatIdx: number;
  molIdx: number;
  localIdx: number;
  symbol: string;
  deg: number;
  ringTag: string;
  hop1: string;
  hop2: string;
  adjFlat: number[];
}

/**
 * 拓扑最大化共同子结构重原子映射（MCS + 保留共价键数最大化）：
 * 无论 3D 构象最初旋转多少度，优先沿同一共价骨架（如甲苯 7 个碳、硫酸 SO3 核心）扩展保键双射，
 * 彻底消除“苯环碳原子乱跑/开环并合”等匹配错乱。
 */
function mapHeavyAtomsTopologically(
  parsedR: ParsedMolecule3D[],
  parsedP: ParsedMolecule3D[]
): Map<number, number> {
  const buildFlat = (mols: ParsedMolecule3D[]) => {
    const nodes: FlatHeavyRef[] = [];
    const localToFlat = new Map<string, number>();
    mols.forEach((m, mIdx) => {
      for (const lIdx of m.heavyIndices) {
        const flatIdx = nodes.length;
        localToFlat.set(`${mIdx}:${lIdx}`, flatIdx);
        nodes.push({
          flatIdx,
          molIdx: mIdx,
          localIdx: lIdx,
          symbol: m.atoms[lIdx].symbol,
          deg: m.adjHeavy[lIdx].length,
          ringTag: m.ringSizes[lIdx].join(','),
          hop1: m.hop1Key[lIdx],
          hop2: m.hop2Key[lIdx],
          adjFlat: [],
        });
      }
    });
    mols.forEach((m, mIdx) => {
      for (const lIdx of m.heavyIndices) {
        const u = localToFlat.get(`${mIdx}:${lIdx}`)!;
        for (const nbLocal of m.adjHeavy[lIdx]) {
          const v = localToFlat.get(`${mIdx}:${nbLocal}`);
          if (v !== undefined) nodes[u].adjFlat.push(v);
        }
      }
    });
    return { nodes, localToFlat };
  };

  const rFlat = buildFlat(parsedR);
  const pFlat = buildFlat(parsedP);
  const rNodes = rFlat.nodes;
  const pNodes = pFlat.nodes;
  const rBondLookup = new Set<string>();
  const pBondLookup = new Set<string>();
  for (const u of rNodes) for (const v of u.adjFlat) rBondLookup.add(bondSetKey(u.flatIdx, v));
  for (const u of pNodes) for (const v of u.adjFlat) pBondLookup.add(bondSetKey(u.flatIdx, v));

  const expandConnectedComponent = (
    seedU: number,
    seedV: number,
    lockedRToP: Map<number, number>,
    lockedUsedP: Set<number>
  ): Map<number, number> => {
    const rToP = new Map(lockedRToP);
    const usedP = new Set(lockedUsedP);
    if (rToP.has(seedU) || usedP.has(seedV) || rNodes[seedU].symbol !== pNodes[seedV].symbol) {
      return rToP;
    }
    rToP.set(seedU, seedV);
    usedP.add(seedV);
    const queue: Array<[number, number]> = [[seedU, seedV]];

    while (queue.length > 0) {
      const [u, v] = queue.shift()!;
      const rNbrs = rNodes[u].adjFlat.filter((nb) => !rToP.has(nb));
      const pNbrs = pNodes[v].adjFlat.filter((nb) => !usedP.has(nb));
      if (rNbrs.length === 0 || pNbrs.length === 0) continue;

      const candPairs: Array<{ ru: number; pv: number; score: number }> = [];
      for (const ru of rNbrs) {
        for (const pv of pNbrs) {
          if (rNodes[ru].symbol !== pNodes[pv].symbol) continue;
          let preservedEdges = 0;
          for (const rnb of rNodes[ru].adjFlat) {
            const mappedPnb = rToP.get(rnb);
            if (mappedPnb !== undefined && pBondLookup.has(bondSetKey(pv, mappedPnb))) {
              preservedEdges++;
            }
          }
          let score = preservedEdges * 100;
          if (rNodes[ru].hop2 === pNodes[pv].hop2) score += 45;
          else if (rNodes[ru].hop1 === pNodes[pv].hop1) score += 25;
          if (rNodes[ru].ringTag && rNodes[ru].ringTag === pNodes[pv].ringTag) score += 20;
          else if (Boolean(rNodes[ru].ringTag) === Boolean(pNodes[pv].ringTag)) score += 6;
          if (rNodes[ru].deg === pNodes[pv].deg) score += 8;
          // 保守键序一致优先（如 S=O 优先配 S=O）
          const rOrd =
            parsedR[rNodes[ru].molIdx].heavyAdjWithOrder[rNodes[ru].localIdx]?.find(
              (x) => x.to === rNodes[u].localIdx
            )?.order ?? 1;
          const pOrd =
            parsedP[pNodes[pv].molIdx].heavyAdjWithOrder[pNodes[pv].localIdx]?.find(
              (x) => x.to === pNodes[v].localIdx
            )?.order ?? 1;
          if (rOrd === pOrd) score += 12;
          candPairs.push({ ru, pv, score });
        }
      }
      candPairs.sort((a, b) => b.score - a.score);
      for (const cp of candPairs) {
        if (rToP.has(cp.ru) || usedP.has(cp.pv)) continue;
        rToP.set(cp.ru, cp.pv);
        usedP.add(cp.pv);
        queue.push([cp.ru, cp.pv]);
      }
    }
    return rToP;
  };

  const scoreMapping = (m: Map<number, number>): number => {
    let preservedBonds = 0;
    let exactHop2 = 0;
    let ringAgree = 0;
    for (const [ru, pv] of m.entries()) {
      if (rNodes[ru].hop2 === pNodes[pv].hop2) exactHop2++;
      if (Boolean(rNodes[ru].ringTag) === Boolean(pNodes[pv].ringTag)) ringAgree++;
      for (const rnb of rNodes[ru].adjFlat) {
        if (rnb <= ru) continue;
        const pnb = m.get(rnb);
        if (pnb !== undefined && pBondLookup.has(bondSetKey(pv, pnb))) {
          preservedBonds++;
        }
      }
    }
    return preservedBonds * 1000 + exactHop2 * 25 + ringAgree * 5 + m.size * 2;
  };

  let bestMap = new Map<number, number>();
  let bestScore = -1;

  // 第一阶段：按拓扑连接组分搜索最大保键核心子结构（优先主分子、优先环系/高连接中心）
  const rSeedOrder = [...rNodes]
    .sort((a, b) => (b.ringTag ? 10 : 0) + b.deg - ((a.ringTag ? 10 : 0) + a.deg))
    .slice(0, Math.min(18, rNodes.length));

  for (const rSeed of rSeedOrder) {
    const pCands = pNodes
      .filter((pn) => pn.symbol === rSeed.symbol)
      .sort((a, b) => {
        const sa = (a.hop2 === rSeed.hop2 ? 50 : a.hop1 === rSeed.hop1 ? 20 : 0) + (Boolean(a.ringTag) === Boolean(rSeed.ringTag) ? 10 : 0);
        const sb = (b.hop2 === rSeed.hop2 ? 50 : b.hop1 === rSeed.hop1 ? 20 : 0) + (Boolean(b.ringTag) === Boolean(rSeed.ringTag) ? 10 : 0);
        return sb - sa;
      })
      .slice(0, 8);
    for (const pSeed of pCands) {
      const trial = expandConnectedComponent(rSeed.flatIdx, pSeed.flatIdx, new Map(), new Set());
      const sc = scoreMapping(trial);
      if (sc > bestScore) {
        bestScore = sc;
        bestMap = trial;
      }
    }
  }

  // 第二阶段：针对剩余未映射片段（如浓硫酸的 SO3 转入对甲苯磺酸、或离散水/副产物片段）继续按最大保键 BFS 补全
  let progress = true;
  while (progress) {
    progress = false;
    let bestExtMap = bestMap;
    let bestExtScore = scoreMapping(bestMap);
    const unmappedR = rNodes.filter((rn) => !bestMap.has(rn.flatIdx));
    const usedP = new Set(bestMap.values());
    const unmappedP = pNodes.filter((pn) => !usedP.has(pn.flatIdx));
    if (unmappedR.length === 0 || unmappedP.length === 0) break;

    unmappedR.sort((a, b) => b.deg - a.deg);
    for (const rn of unmappedR.slice(0, 8)) {
      for (const pn of unmappedP.filter((p) => p.symbol === rn.symbol).slice(0, 8)) {
        const trial = expandConnectedComponent(rn.flatIdx, pn.flatIdx, bestMap, usedP);
        const sc = scoreMapping(trial);
        if (sc > bestExtScore) {
          bestExtScore = sc;
          bestExtMap = trial;
        }
      }
    }
    if (bestExtMap.size > bestMap.size) {
      bestMap = bestExtMap;
      progress = true;
    }
  }

  // 第三阶段：若仍有零星单原子（同元素），按保边与局部指纹兜底配对
  const usedPFinal = new Set(bestMap.values());
  for (const rn of rNodes) {
    if (bestMap.has(rn.flatIdx)) continue;
    let bestPv = -1;
    let bestLocal = -1e9;
    for (const pn of pNodes) {
      if (usedPFinal.has(pn.flatIdx) || pn.symbol !== rn.symbol) continue;
      let local = 0;
      for (const rnb of rn.adjFlat) {
        const pnb = bestMap.get(rnb);
        if (pnb !== undefined && pBondLookup.has(bondSetKey(pn.flatIdx, pnb))) local += 100;
      }
      if (rn.hop1 === pn.hop1) local += 15;
      if (local > bestLocal) {
        bestLocal = local;
        bestPv = pn.flatIdx;
      }
    }
    if (bestPv >= 0) {
      bestMap.set(rn.flatIdx, bestPv);
      usedPFinal.add(bestPv);
    }
  }

  return bestMap;
}

/** 单调保形三次 Hermite 样条插值（Fritsch-Carlson 斜率限幅，杜绝非均匀关键帧过冲与回弹） */
function sampleKeyframeCurve(
  keyframes: Array<{ xi: number; pos: Vec3[] }>,
  xi: number
): Vec3[] {
  const n = keyframes.length;
  if (n === 0) return [];
  if (xi <= keyframes[0].xi) return keyframes[0].pos.map((p) => [...p] as Vec3);
  if (xi >= keyframes[n - 1].xi) return keyframes[n - 1].pos.map((p) => [...p] as Vec3);
  let seg = 0;
  for (let k = 0; k < n - 1; k++) {
    if (xi >= keyframes[k].xi && xi <= keyframes[k + 1].xi) {
      seg = k;
      break;
    }
  }
  const h = keyframes[seg + 1].xi - keyframes[seg].xi || 1;
  const t = Math.max(0, Math.min(1, (xi - keyframes[seg].xi) / h));
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  const count = keyframes[0].pos.length;
  const out: Vec3[] = new Array(count);
  const clampedTangent = (k: number, i: number, axis: 0 | 1 | 2): number => {
    if (k === 0) {
      return (keyframes[1].pos[i][axis] - keyframes[0].pos[i][axis]) / (keyframes[1].xi - keyframes[0].xi || 1);
    }
    if (k === n - 1) {
      return (keyframes[n - 1].pos[i][axis] - keyframes[n - 2].pos[i][axis]) / (keyframes[n - 1].xi - keyframes[n - 2].xi || 1);
    }
    const d0 = (keyframes[k].pos[i][axis] - keyframes[k - 1].pos[i][axis]) / (keyframes[k].xi - keyframes[k - 1].xi || 1);
    const d1 = (keyframes[k + 1].pos[i][axis] - keyframes[k].pos[i][axis]) / (keyframes[k + 1].xi - keyframes[k].xi || 1);
    if (d0 * d1 <= 0) return 0;
    const avg = 0.5 * (d0 + d1);
    const limit = 2.2 * Math.min(Math.abs(d0), Math.abs(d1));
    return Math.sign(avg) * Math.min(Math.abs(avg), limit);
  };

  for (let i = 0; i < count; i++) {
    const p1 = keyframes[seg].pos[i];
    const p2 = keyframes[seg + 1].pos[i];
    const m1x = clampedTangent(seg, i, 0);
    const m1y = clampedTangent(seg, i, 1);
    const m1z = clampedTangent(seg, i, 2);
    const m2x = clampedTangent(seg + 1, i, 0);
    const m2y = clampedTangent(seg + 1, i, 1);
    const m2z = clampedTangent(seg + 1, i, 2);
    out[i] = [
      h00 * p1[0] + h10 * h * m1x + h01 * p2[0] + h11 * h * m2x,
      h00 * p1[1] + h10 * h * m1y + h01 * p2[1] + h11 * h * m2y,
      h00 * p1[2] + h10 * h * m1z + h01 * p2[2] + h11 * h * m2z,
    ];
  }
  return out;
}

/** 硬核原子排斥防穿模（含成键/断键原子对）：绝对禁止 H 原子穿过 C 核或其他重原子球体 */
function enforceNuclearCoreFloor(
  coords: Vec3[],
  symbols: string[],
  rigidScaffoldSet: Set<number>
): void {
  const n = coords.length;
  for (let iter = 0; iter < 5; iter++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (rigidScaffoldSet.has(i) && rigidScaffoldSet.has(j)) continue;
        const dx = coords[j][0] - coords[i][0];
        const dy = coords[j][1] - coords[i][1];
        const dz = coords[j][2] - coords[i][2];
        const d = Math.hypot(dx, dy, dz);
        const involvesH = symbols[i] === 'H' || symbols[j] === 'H';
        const hardFloor = involvesH ? 0.94 : 1.18;
        if (d < hardFloor) {
          const ux = d > 1e-5 ? dx / d : ((i * 7 + j * 13) % 3 === 0 ? 0.577 : -0.577);
          const uy = d > 1e-5 ? dy / d : 0.577;
          const uz = d > 1e-5 ? dz / d : 0.577;
          const push = hardFloor - d + 0.02;
          const wi = rigidScaffoldSet.has(i) ? 0.05 : symbols[i] === 'H' ? 0.78 : 0.45;
          const wj = rigidScaffoldSet.has(j) ? 0.05 : symbols[j] === 'H' ? 0.78 : 0.45;
          const wSum = wi + wj || 1;
          const si = (push * wi) / wSum;
          const sj = (push * wj) / wSum;
          coords[i][0] -= ux * si;
          coords[i][1] -= uy * si;
          coords[i][2] -= uz * si;
          coords[j][0] += ux * sj;
          coords[j][1] += uy * sj;
          coords[j][2] += uz * sj;
        }
      }
    }
  }
}

/** 短程非键排斥弛豫：维持重原子 >= 1.88 Å、含氢 >= 1.32 Å，彻底杜绝 3Dmol XYZ 距离猜键闪现伪共价棒/伪三元环 */
function relaxCollisions(
  coords: Vec3[],
  symbols: string[],
  bondedSet: Set<string>,
  rigidScaffoldSet: Set<number>
): void {
  const n = coords.length;
  for (let iter = 0; iter < 6; iter++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (bondedSet.has(bondSetKey(i, j))) continue;
        if (rigidScaffoldSet.has(i) && rigidScaffoldSet.has(j)) continue;
        const dx = coords[j][0] - coords[i][0];
        const dy = coords[j][1] - coords[i][1];
        const dz = coords[j][2] - coords[i][2];
        const d = Math.hypot(dx, dy, dz);
        const minDist = symbols[i] === 'H' || symbols[j] === 'H' ? 1.32 : 1.88;
        if (d > 1e-4 && d < minDist) {
          const push = minDist - d;
          const ux = dx / d;
          const uy = dy / d;
          const uz = dz / d;
          const wi = rigidScaffoldSet.has(i) ? 0.08 : 0.45;
          const wj = rigidScaffoldSet.has(j) ? 0.08 : 0.45;
          const wSum = wi + wj || 1;
          const si = (push * 0.48 * wi) / wSum;
          const sj = (push * 0.48 * wj) / wSum;
          coords[i][0] -= ux * si;
          coords[i][1] -= uy * si;
          coords[i][2] -= uz * si;
          coords[j][0] += ux * sj;
          coords[j][1] += uy * sj;
          coords[j][2] += uz * sj;
        }
      }
    }
  }
  enforceNuclearCoreFloor(coords, symbols, rigidScaffoldSet);
}

/** 3D 线段遮挡检测：若虚线端点之间穿过第三方原子球体，则抑制该虚线避免穿模 */
function isBondHintOccluded(
  coords: Vec3[],
  symbols: string[],
  u: number,
  v: number
): boolean {
  const a = coords[u];
  const b = coords[v];
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const ab2 = abx * abx + aby * aby + abz * abz;
  if (ab2 < 1e-4) return false;
  for (let k = 0; k < coords.length; k++) {
    if (k === u || k === v) continue;
    const p = coords[k];
    const t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / ab2;
    if (t <= 0.12 || t >= 0.88) continue;
    const cx = a[0] + t * abx;
    const cy = a[1] + t * aby;
    const cz = a[2] + t * abz;
    const dPerp = Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz);
    const hitR = symbols[k] === 'H' ? 0.58 : 0.92;
    if (dPerp < hitR) return true;
  }
  return false;
}

/**
 * SHAKE 风格保守键长投影约束：
 * 在每个中间帧对反应前后始终保持连接的共价键（rBondSet ∩ pBondSet）强制拉回平滑插值目标键长，
 * 确保如苯环 6 元芳环等保守骨架在任何推演与插值阶段都绝不断裂或畸变。
 */
function projectPreservedBonds(
  coords: Vec3[],
  preservedBonds: Array<{ u: number; v: number; rLen: number; pLen: number }>,
  rigidScaffoldSet: Set<number>,
  xi: number
): void {
  if (preservedBonds.length === 0) return;
  for (let iter = 0; iter < 6; iter++) {
    for (const pb of preservedBonds) {
      const targetLen = pb.rLen + (pb.pLen - pb.rLen) * xi;
      const a = coords[pb.u];
      const b = coords[pb.v];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-6) continue;
      const diff = d - targetLen;
      if (Math.abs(diff) < 0.004) continue;
      const ux = dx / d;
      const uy = dy / d;
      const uz = dz / d;
      const rA = rigidScaffoldSet.has(pb.u);
      const rB = rigidScaffoldSet.has(pb.v);
      const wA = rA && !rB ? 0.15 : !rA && rB ? 0.85 : 0.5;
      const wB = 1 - wA;
      a[0] += ux * diff * wA;
      a[1] += uy * diff * wA;
      a[2] += uz * diff * wA;
      b[0] -= ux * diff * wB;
      b[1] -= uy * diff * wB;
      b[2] -= uz * diff * wB;
    }
  }
}

/** 离去小分子（如 H2O）在后半程 ξ >= 0.60 强制收敛内部新生 O-H 键至成品距离，彻底杜绝 H2O 分子原子脱离飞散 */
function projectLeavingMoleculeCohesion(
  coords: Vec3[],
  leavingBonds: Array<{ u: number; v: number; pLen: number }>,
  xi: number
): void {
  if (leavingBonds.length === 0 || xi < 0.6) return;
  const s = (xi - 0.6) / 0.4;
  const gain = s * s * (3 - 2 * s);
  for (let iter = 0; iter < 4; iter++) {
    for (const lb of leavingBonds) {
      const a = coords[lb.u];
      const b = coords[lb.v];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-6) continue;
      const maxAllowed = lb.pLen * (1 + 2.2 * (1 - gain)) + 0.12;
      if (d <= maxAllowed) continue;
      const diff = (d - maxAllowed) * gain;
      const ux = dx / d;
      const uy = dy / d;
      const uz = dz / d;
      a[0] += ux * diff * 0.35;
      a[1] += uy * diff * 0.35;
      a[2] += uz * diff * 0.35;
      b[0] -= ux * diff * 0.65;
      b[1] -= uy * diff * 0.65;
      b[2] -= uz * diff * 0.65;
    }
  }
}

export interface MultiComponentTrajectoryOptions {
  reactants: Array<{ sdf: string; title: string }>;
  products: Array<{ sdf: string; title: string }>;
  catalysts?: Array<{ sdf: string; title: string }>;
  mechanismPlan?: MechanismPlan;
  frameCount?: number;
}

/**
 * 全组分、机理驱动 + Kabsch 刚体骨架对齐的 3D 反应路径动画生成器：
 * 1. 基于拓扑 MCS 最大保键算法匹配重原子（完全免疫初始 3D 绝对朝向差异）；
 * 2. Horn 四元数严格旋转 Kabsch 算法（det=+1）将主产物刚体叠加到主反应物骨架；
 * 3. 次级反应物按转移基团目标朝向 Kabsch 预对齐并置于无碰撞反应进攻方位，离去副产物沿断键外法向平滑移出；
 * 4. 对齐后按父重原子就近映射显式氢，并在中间帧执行保守键长 SHAKE 投影约束，杜绝芳环旋转撕裂或穿模。
 */
export function buildMultiComponentReactionTrajectory(
  opts: MultiComponentTrajectoryOptions
): ReactionTrajectory | null {
  const frameCount = opts.frameCount ?? 60;
  const parsedR = opts.reactants
    .map((r) => parseMolecule3D(r.sdf, r.title))
    .filter((m): m is ParsedMolecule3D => Boolean(m));
  const parsedP = opts.products
    .map((p) => parseMolecule3D(p.sdf, p.title))
    .filter((m): m is ParsedMolecule3D => Boolean(m));

  if (parsedR.length === 0 || parsedP.length === 0) return null;

  // Stage 1: 拓扑最大化共同子结构重原子映射
  const heavyRToPFlat = mapHeavyAtomsTopologically(parsedR, parsedP);

  // 重原子扁平索引辅助查找表
  const rHeavyList: Array<{ mIdx: number; lIdx: number }> = [];
  const rLocalToFlat = new Map<string, number>();
  parsedR.forEach((m, mIdx) => {
    for (const lIdx of m.heavyIndices) {
      rLocalToFlat.set(`${mIdx}:${lIdx}`, rHeavyList.length);
      rHeavyList.push({ mIdx, lIdx });
    }
  });
  const pHeavyList: Array<{ mIdx: number; lIdx: number }> = [];
  const pLocalToFlat = new Map<string, number>();
  parsedP.forEach((m, mIdx) => {
    for (const lIdx of m.heavyIndices) {
      pLocalToFlat.set(`${mIdx}:${lIdx}`, pHeavyList.length);
      pHeavyList.push({ mIdx, lIdx });
    }
  });

  const sharedCounts = new Map<string, number>();
  for (const [rF, pF] of heavyRToPFlat.entries()) {
    const key = `${rHeavyList[rF].mIdx}:${pHeavyList[pF].mIdx}`;
    sharedCounts.set(key, (sharedCounts.get(key) ?? 0) + 1);
  }

  // 选择主反应物与主产物（拥有最多共享映射重原子的反应物–产物对）
  let rPrimaryIdx = 0;
  let pPrimaryIdx = 0;
  let bestShared = -1;
  for (const [k, cnt] of sharedCounts.entries()) {
    const [ri, pi] = k.split(':').map(Number);
    const weight = cnt * 100 + parsedR[ri].heavyIndices.length;
    if (weight > bestShared) {
      bestShared = weight;
      rPrimaryIdx = ri;
      pPrimaryIdx = pi;
    }
  }

  // Stage 2: 将主反应物置于原点坐标系，并将主产物按共享重原子通过 Kabsch 刚体对齐到主反应物
  const rCoordsByMol: Vec3[][] = parsedR.map((m) => m.atoms.map((a) => [a.x, a.y, a.z] as Vec3));
  const pCoordsByMol: Vec3[][] = parsedP.map((m) => m.atoms.map((a) => [a.x, a.y, a.z] as Vec3));

  const primarySrcPts: Vec3[] = [];
  const primaryDstPts: Vec3[] = [];
  for (const [rF, pF] of heavyRToPFlat.entries()) {
    if (rHeavyList[rF].mIdx === rPrimaryIdx && pHeavyList[pF].mIdx === pPrimaryIdx) {
      const ra = parsedR[rPrimaryIdx].atoms[rHeavyList[rF].lIdx];
      const pa = parsedP[pPrimaryIdx].atoms[pHeavyList[pF].lIdx];
      primarySrcPts.push([pa.x, pa.y, pa.z]);
      primaryDstPts.push([ra.x, ra.y, ra.z]);
    }
  }
  const kabschPPrimaryToR = computeKabschTransform(primarySrcPts, primaryDstPts);
  pCoordsByMol[pPrimaryIdx] = parsedP[pPrimaryIdx].atoms.map((a) =>
    kabschPPrimaryToR([a.x, a.y, a.z])
  );

  // 计算主分子骨架若存在环平面，计算主进攻位点的芳环局部法向（供 SEAr π-进攻使用）
  const archetype: MechanismArchetype = opts.mechanismPlan?.archetype ?? 'general';

  // SN2 单碳底物（如 CH3Br + OH- -> CH3OH + Br-）仅有 1 个共享重原子时，Kabsch 仅做平移无法定向；
  // 强制旋转主产物使新成键 C-Nuc 严格指向离去基 C-LG 的 180° 背面，实现真实瓦尔登伞状翻转！
  if (archetype === 'sn2' && primarySrcPts.length <= 2) {
    let cCenterR = -1;
    let cCenterP = -1;
    for (const [rF, pF] of heavyRToPFlat.entries()) {
      if (rHeavyList[rF].mIdx === rPrimaryIdx && pHeavyList[pF].mIdx === pPrimaryIdx) {
        if (parsedR[rPrimaryIdx].atoms[rHeavyList[rF].lIdx].symbol === 'C') {
          cCenterR = rHeavyList[rF].lIdx;
          cCenterP = pHeavyList[pF].lIdx;
          break;
        }
      }
    }
    if (cCenterR >= 0 && cCenterP >= 0) {
      const pNbs = new Set(parsedP[pPrimaryIdx].adjHeavy[cCenterP]);
      const rNbs = new Set(parsedR[rPrimaryIdx].adjHeavy[cCenterR]);
      let lgLocalR = -1;
      for (const nbR of rNbs) {
        const nbRF = rLocalToFlat.get(`${rPrimaryIdx}:${nbR}`);
        const nbPF = nbRF !== undefined ? heavyRToPFlat.get(nbRF) : undefined;
        if (nbPF === undefined || pHeavyList[nbPF].mIdx !== pPrimaryIdx || !pNbs.has(pHeavyList[nbPF].lIdx)) {
          lgLocalR = nbR;
          break;
        }
      }
      let nucLocalP = -1;
      for (const nbP of pNbs) {
        const pNbFlat = pLocalToFlat.get(`${pPrimaryIdx}:${nbP}`);
        const matchR = [...heavyRToPFlat.entries()].find(([, pf]) => pf === pNbFlat);
        if (!matchR || rHeavyList[matchR[0]].mIdx !== rPrimaryIdx) {
          nucLocalP = nbP;
          break;
        }
      }
      if (lgLocalR >= 0 && nucLocalP >= 0) {
        const cPosR = rCoordsByMol[rPrimaryIdx][cCenterR];
        const cPosP = pCoordsByMol[pPrimaryIdx][cCenterP];
        const backsideDir = norm3(sub3(cPosR, rCoordsByMol[rPrimaryIdx][lgLocalR]));
        const curNucDir = norm3(sub3(pCoordsByMol[pPrimaryIdx][nucLocalP], cPosP));
        const R = rotationFromTwoVectors(curNucDir, backsideDir);
        const applyR = (v: Vec3): Vec3 => [
          R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2],
          R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2],
          R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2],
        ];
        pCoordsByMol[pPrimaryIdx] = pCoordsByMol[pPrimaryIdx].map((pt) =>
          add3(cPosR, applyR(sub3(pt, cPosP)))
        );
      }
    }
  }
  const getPrimaryRingNormalNear = (localAtomIdx: number): Vec3 | null => {
    const rPrim = parsedR[rPrimaryIdx];
    const nbrs = rPrim.adjHeavy[localAtomIdx];
    if (nbrs.length < 2) return null;
    const p0 = rCoordsByMol[rPrimaryIdx][localAtomIdx];
    const p1 = rCoordsByMol[rPrimaryIdx][nbrs[0]];
    const p2 = rCoordsByMol[rPrimaryIdx][nbrs[1]];
    const n = cross3(sub3(p1, p0), sub3(p2, p0));
    if (Math.hypot(n[0], n[1], n[2]) < 1e-4) return null;
    return norm3(n);
  };

  // Stage 3a: 预组织次级反应物（如 H2SO4）：按转入主产物的碎片先 Kabsch 对齐，再退至 ~3.0 Å 无碰撞进攻位
  const placedReactantMols = new Set<number>([rPrimaryIdx]);
  const collectPlacedRHeavyPoints = (): Vec3[] => {
    const pts: Vec3[] = [];
    for (const mi of placedReactantMols) {
      for (const li of parsedR[mi].heavyIndices) pts.push(rCoordsByMol[mi][li]);
    }
    return pts;
  };

  const fallbackDirs: Vec3[] = [
    [1, 0.35, 0.45],
    [-1, -0.3, 0.4],
    [0.3, 1, -0.35],
    [-0.3, -1, -0.35],
  ];

  for (let mIdx = 0; mIdx < parsedR.length; mIdx++) {
    if (mIdx === rPrimaryIdx) continue;
    const m = parsedR[mIdx];
    const transferSrc: Vec3[] = [];
    const transferDst: Vec3[] = [];
    const anchorTargetAnchors: Vec3[] = [];
    const anchorBondPartnerLocal: number[] = [];

    for (const lIdx of m.heavyIndices) {
      const rF = rLocalToFlat.get(`${mIdx}:${lIdx}`)!;
      const pF = heavyRToPFlat.get(rF);
      if (pF !== undefined && pHeavyList[pF].mIdx === pPrimaryIdx) {
        const pLocal = pHeavyList[pF].lIdx;
        transferSrc.push(rCoordsByMol[mIdx][lIdx]);
        transferDst.push(pCoordsByMol[pPrimaryIdx][pLocal]);
        // 在已对齐主产物中找到该迁移基团在主反应物上的新键合支点
        for (const pNb of parsedP[pPrimaryIdx].adjHeavy[pLocal]) {
          // 寻找属于主反应物的邻接重原子
          const matchingR = [...heavyRToPFlat.entries()].find(
            ([rf2, pf2]) =>
              rHeavyList[rf2].mIdx === rPrimaryIdx &&
              pHeavyList[pf2].mIdx === pPrimaryIdx &&
              pHeavyList[pf2].lIdx === pNb
          );
          if (matchingR) {
            const targetInRPrim = rHeavyList[matchingR[0]].lIdx;
            anchorTargetAnchors.push(rCoordsByMol[rPrimaryIdx][targetInRPrim]);
            anchorBondPartnerLocal.push(lIdx);
          }
        }
      }
    }

    if (transferSrc.length > 0) {
      const kabschSec = computeKabschTransform(transferSrc, transferDst);
      rCoordsByMol[mIdx] = m.atoms.map((a) => kabschSec([a.x, a.y, a.z]));

      // 计算沿“支点 → 迁移中心”的退离方向，SEAr 体系叠加芳环 π 法向俯冲倾角
      const secAnchorPos =
        anchorBondPartnerLocal.length > 0
          ? rCoordsByMol[mIdx][anchorBondPartnerLocal[0]]
          : computeCentroid3(rCoordsByMol[mIdx]);
      const primAnchor = anchorTargetAnchors[0] ?? computeCentroid3(rCoordsByMol[rPrimaryIdx]);
      let retreatDir = sub3(secAnchorPos, primAnchor);
      if (Math.hypot(retreatDir[0], retreatDir[1], retreatDir[2]) < 0.15) {
        retreatDir = sub3(computeCentroid3(rCoordsByMol[mIdx]), computeCentroid3(rCoordsByMol[rPrimaryIdx]));
      }
      retreatDir = norm3(retreatDir);

      // 物理机理预组织 A：烯烃 + H-X 亲电加成（π-络合垂直进攻：H 指向双键 π 云，X 位于外侧，绝不穿过碳核）
      if (m.atoms.length === 2 && m.heavyIndices.length === 1 && anchorBondPartnerLocal.length > 0) {
        const xLocal = m.heavyIndices[0];
        const hLocal = xLocal === 0 ? 1 : 0;
        const xSym = m.atoms[xLocal].symbol;
        const hSym = m.atoms[hLocal].symbol;
        if (hSym === 'H' && ['F', 'Cl', 'Br', 'I', 'O', 'S'].includes(xSym)) {
          // 找到主反应物上与 X 成键的烯烃碳 cX，以及其 C=C 双键伙伴 cH
          const rFX = rLocalToFlat.get(`${mIdx}:${xLocal}`);
          const pFX = rFX !== undefined ? heavyRToPFlat.get(rFX) : undefined;
          let cXLocalR = -1;
          let cHLocalR = -1;
          let pXPos: Vec3 | null = null;
          if (pFX !== undefined && pHeavyList[pFX].mIdx === pPrimaryIdx) {
            const pXLocal = pHeavyList[pFX].lIdx;
            pXPos = pCoordsByMol[pPrimaryIdx][pXLocal];
            for (const pNb of parsedP[pPrimaryIdx].adjHeavy[pXLocal]) {
              const matchR = [...heavyRToPFlat.entries()].find(
                ([rf2, pf2]) =>
                  rHeavyList[rf2].mIdx === rPrimaryIdx &&
                  pHeavyList[pf2].mIdx === pPrimaryIdx &&
                  pHeavyList[pf2].lIdx === pNb
              );
              if (matchR) {
                const candC = rHeavyList[matchR[0]].lIdx;
                const dbl = parsedR[rPrimaryIdx].heavyAdjWithOrder[candC]?.find((e) => e.order >= 2 && parsedR[rPrimaryIdx].atoms[e.to].symbol === 'C');
                if (dbl) {
                  cXLocalR = candC;
                  cHLocalR = dbl.to;
                  break;
                }
              }
            }
          }
          if (cXLocalR >= 0 && cHLocalR >= 0 && pXPos) {
            const cXPos = rCoordsByMol[rPrimaryIdx][cXLocalR];
            const cHPos = rCoordsByMol[rPrimaryIdx][cHLocalR];
            const ccAxis = norm3(sub3(cXPos, cHPos));
            // 计算烯烃局部平面法向 piNormal
            let piNormal = getPrimaryRingNormalNear(cXLocalR) ?? getPrimaryRingNormalNear(cHLocalR);
            if (!piNormal) {
              const refNb =
                parsedR[rPrimaryIdx].adjHeavy[cXLocalR].find((nb) => nb !== cHLocalR) ??
                parsedR[rPrimaryIdx].adjHeavy[cHLocalR].find((nb) => nb !== cXLocalR);
              if (refNb !== undefined) {
                const nRaw = cross3(ccAxis, sub3(rCoordsByMol[rPrimaryIdx][refNb], cXPos));
                if (Math.hypot(nRaw[0], nRaw[1], nRaw[2]) > 1e-4) piNormal = norm3(nRaw);
              }
            }
            if (!piNormal) {
              const ortho: Vec3 = Math.abs(ccAxis[2]) < 0.85 ? [0, 0, 1] : [0, 1, 0];
              piNormal = norm3(cross3(ccAxis, ortho));
            }
            // 将 +piNormal 朝向产物中 X 所在的一侧，避免整个加成过程发生不必要的跨面翻转
            if (dot3(sub3(pXPos, cXPos), piNormal) < 0) {
              piNormal = scale3(piNormal, -1);
            }
            const hxLen = STANDARD_XH_BOND_LENGTHS[xSym]?.target ?? 1.41;
            const hPos = add3(cHPos, scale3(piNormal, 2.42));
            const hxDir = norm3(add3(scale3(piNormal, 0.82), scale3(ccAxis, 0.57)));
            const xPos = add3(hPos, scale3(hxDir, hxLen));
            const placedHx: Vec3[] = [];
            placedHx[hLocal] = hPos;
            placedHx[xLocal] = xPos;
            rCoordsByMol[mIdx] = placedHx;
            placedReactantMols.add(mIdx);
            continue;
          }
        }
      }

      // 物理机理预组织 B：SN2 严格 180° 背面进攻方位
      if (archetype === 'sn2' && anchorTargetAnchors.length > 0) {
        let cCenterR = -1;
        let minD = Infinity;
        for (const li of parsedR[rPrimaryIdx].heavyIndices) {
          const d = dist3(rCoordsByMol[rPrimaryIdx][li], primAnchor);
          if (d < minD) {
            minD = d;
            cCenterR = li;
          }
        }
        if (cCenterR >= 0) {
          // 寻找在产物中断裂的离去基重原子
          const cCenterRF = rLocalToFlat.get(`${rPrimaryIdx}:${cCenterR}`);
          const cCenterPF = cCenterRF !== undefined ? heavyRToPFlat.get(cCenterRF) : undefined;
          const pNeighborsOfCenter = new Set<number>(
            cCenterPF !== undefined && pHeavyList[cCenterPF].mIdx === pPrimaryIdx
              ? parsedP[pPrimaryIdx].adjHeavy[pHeavyList[cCenterPF].lIdx]
              : []
          );
          let lgLocalR = -1;
          for (const nbR of parsedR[rPrimaryIdx].adjHeavy[cCenterR]) {
            const nbRF = rLocalToFlat.get(`${rPrimaryIdx}:${nbR}`);
            const nbPF = nbRF !== undefined ? heavyRToPFlat.get(nbRF) : undefined;
            if (nbPF === undefined || pHeavyList[nbPF].mIdx !== pPrimaryIdx || !pNeighborsOfCenter.has(pHeavyList[nbPF].lIdx)) {
              lgLocalR = nbR;
              break;
            }
          }
          if (lgLocalR >= 0) {
            retreatDir = norm3(sub3(rCoordsByMol[rPrimaryIdx][cCenterR], rCoordsByMol[rPrimaryIdx][lgLocalR]));
          }
        }
      }

      // 物理机理预组织 C：羰基亲核加成 / 酰基取代 Bürgi–Dunitz ~107° 轨道进攻方位
      if ((archetype === 'carbonyl_addition' || archetype === 'acyl_substitution') && anchorTargetAnchors.length > 0) {
        let cCarbR = -1;
        let minD = Infinity;
        for (const li of parsedR[rPrimaryIdx].heavyIndices) {
          const d = dist3(rCoordsByMol[rPrimaryIdx][li], primAnchor);
          if (d < minD) {
            minD = d;
            cCarbR = li;
          }
        }
        const oCarb = cCarbR >= 0
          ? parsedR[rPrimaryIdx].heavyAdjWithOrder[cCarbR]?.find((e) => e.order >= 2 && parsedR[rPrimaryIdx].atoms[e.to].symbol === 'O')
          : undefined;
        if (cCarbR >= 0 && oCarb) {
          const cPos = rCoordsByMol[rPrimaryIdx][cCarbR];
          const oPos = rCoordsByMol[rPrimaryIdx][oCarb.to];
          const uCO = norm3(sub3(oPos, cPos));
          let coNormal = getPrimaryRingNormalNear(cCarbR);
          if (!coNormal) {
            const ortho: Vec3 = Math.abs(uCO[2]) < 0.85 ? [0, 0, 1] : [0, 1, 0];
            coNormal = norm3(cross3(uCO, ortho));
          }
          if (dot3(retreatDir, coNormal) < 0) coNormal = scale3(coNormal, -1);
          // sin(107°) ≈ 0.956, cos(107°) ≈ -0.292
          retreatDir = norm3(add3(scale3(coNormal, 0.956), scale3(uCO, -0.292)));
        }
      }

      if (archetype === 'electrophilic_aromatic' && anchorTargetAnchors.length > 0) {
        // 找到最近的主环碳计算局部 π-面法向量，让亲电试剂从垂直 π 轨道上方 (~67°) 俯冲逼近而非共面撞向 ipso-H
        let nearestRingLocal = 0;
        let minD = Infinity;
        for (const li of parsedR[rPrimaryIdx].heavyIndices) {
          const d = dist3(rCoordsByMol[rPrimaryIdx][li], primAnchor);
          if (d < minD) {
            minD = d;
            nearestRingLocal = li;
          }
        }
        const ringN = getPrimaryRingNormalNear(nearestRingLocal);
        if (ringN) {
          const ringCenter = computeCentroid3(rCoordsByMol[rPrimaryIdx]);
          const radialRaw = sub3(primAnchor, ringCenter);
          const radialProj = sub3(radialRaw, scale3(ringN, dot3(radialRaw, ringN)));
          const radialUnit = Math.hypot(radialProj[0], radialProj[1], radialProj[2]) > 1e-4 ? norm3(radialProj) : retreatDir;
          retreatDir = norm3(add3(scale3(ringN, 0.88), scale3(radialUnit, 0.38)));
          // 若次级反应物为双原子亲电试剂（Br2/Cl2/I2），沿 π-俯冲轴线重新定向，使进攻端朝向 ipso-C、离去端背向芳环以利催化剂配位
          if (m.atoms.length === 2 && anchorBondPartnerLocal.length > 0) {
            const elecLocal = anchorBondPartnerLocal[0];
            const leaveLocal = elecLocal === 0 ? 1 : 0;
            const bondLen = Math.max(1.8, Math.min(2.7, dist3(rCoordsByMol[mIdx][0], rCoordsByMol[mIdx][1]) || 2.28));
            const elecPos = add3(primAnchor, scale3(retreatDir, 2.85));
            const leavePos = add3(elecPos, scale3(retreatDir, bondLen));
            rCoordsByMol[mIdx][elecLocal] = elecPos;
            rCoordsByMol[mIdx][leaveLocal] = leavePos;
            placedReactantMols.add(mIdx);
            continue;
          }
        }
      }

      const existingPts = collectPlacedRHeavyPoints();
      let shift = 1.65;
      for (let step = 0; step < 24; step++) {
        const delta = scale3(retreatDir, shift);
        let minHeavyGap = Infinity;
        for (const li of m.heavyIndices) {
          const moved = add3(rCoordsByMol[mIdx][li], delta);
          for (const ep of existingPts) {
            const gd = dist3(moved, ep);
            if (gd < minHeavyGap) minHeavyGap = gd;
          }
        }
        if (minHeavyGap >= 2.55) break;
        shift += 0.25;
      }
      const finalDelta = scale3(retreatDir, shift);
      rCoordsByMol[mIdx] = rCoordsByMol[mIdx].map((pt) => add3(pt, finalDelta));
    } else {
      // 无重原子转入主产物（如单纯质子受体/溶剂碱），放在外围无碰撞壳层
      const baseDir = norm3(fallbackDirs[(mIdx - 1) % fallbackDirs.length]);
      const distOut = parsedR[rPrimaryIdx].radius + m.radius + 1.85;
      const offset = scale3(baseDir, distOut);
      rCoordsByMol[mIdx] = rCoordsByMol[mIdx].map((pt) => add3(pt, offset));
    }
    placedReactantMols.add(mIdx);
  }

  // Stage 3b: 为次级产物/离去副产物（如 H2O）分配离去位置：紧贴其重原子在反应物态的原始所在侧向外平滑分离
  const placedProductMols = new Set<number>([pPrimaryIdx]);
  const collectPlacedPHeavyPoints = (): Vec3[] => {
    const pts: Vec3[] = [];
    for (const mi of placedProductMols) {
      for (const li of parsedP[mi].heavyIndices) pts.push(pCoordsByMol[mi][li]);
    }
    return pts;
  };
  const pPrimaryCentroid = computeCentroid3(pCoordsByMol[pPrimaryIdx]);

  for (let pIdx = 0; pIdx < parsedP.length; pIdx++) {
    if (pIdx === pPrimaryIdx) continue;
    const pm = parsedP[pIdx];
    const originSrc: Vec3[] = [];
    const originDstInR: Vec3[] = [];
    for (const [rF, pF] of heavyRToPFlat.entries()) {
      if (pHeavyList[pF].mIdx === pIdx) {
        originSrc.push(pCoordsByMol[pIdx][pHeavyList[pF].lIdx]);
        originDstInR.push(rCoordsByMol[rHeavyList[rF].mIdx][rHeavyList[rF].lIdx]);
      }
    }

    if (
      archetype === 'electrophilic_aromatic' &&
      pm.heavyIndices.length === 1 &&
      pm.atoms.length === 2
    ) {
      // SEAr 离去 HX（如 HBr / HCl）置于 ipso-C 下方 (-ringN) 外侧，与上方 π-进攻的 Br 形成真正四面体反侧离去，避免 HBr 悬停在 C-Br 顶部
      const halLocal = pm.heavyIndices[0];
      const hLocal = halLocal === 0 ? 1 : 0;
      const hxLen = Math.max(1.2, Math.min(1.65, dist3(pCoordsByMol[pIdx][0], pCoordsByMol[pIdx][1]) || 1.42));
      // 寻找主环上的 ipso 碳（连接新引入重原子的环碳）
      let ipsoLocalR = 0;
      let incomingPosR: Vec3 | null = null;
      for (const [rF, pF] of heavyRToPFlat.entries()) {
        if (pHeavyList[pF].mIdx === pPrimaryIdx && rHeavyList[rF].mIdx !== rPrimaryIdx) {
          incomingPosR = rCoordsByMol[rHeavyList[rF].mIdx][rHeavyList[rF].lIdx];
          const pInLocal = pHeavyList[pF].lIdx;
          for (const pNb of parsedP[pPrimaryIdx].adjHeavy[pInLocal]) {
            const matchR = [...heavyRToPFlat.entries()].find(
              ([rf2, pf2]) =>
                rHeavyList[rf2].mIdx === rPrimaryIdx &&
                pHeavyList[pf2].mIdx === pPrimaryIdx &&
                pHeavyList[pf2].lIdx === pNb
            );
            if (matchR) {
              ipsoLocalR = rHeavyList[matchR[0]].lIdx;
              break;
            }
          }
          break;
        }
      }
      const ipsoPos = rCoordsByMol[rPrimaryIdx][ipsoLocalR];
      let ringN = getPrimaryRingNormalNear(ipsoLocalR) ?? ([0, 0, 1] as Vec3);
      if (incomingPosR && dot3(sub3(incomingPosR, ipsoPos), ringN) < 0) {
        ringN = scale3(ringN, -1);
      }
      const radialRaw = sub3(ipsoPos, pPrimaryCentroid);
      const radialProj = sub3(radialRaw, scale3(ringN, dot3(radialRaw, ringN)));
      const radialUnit =
        Math.hypot(radialProj[0], radialProj[1], radialProj[2]) > 1e-4 ? norm3(radialProj) : ([1, 0, 0] as Vec3);
      const leaveDir = norm3(add3(scale3(ringN, -0.78), scale3(radialUnit, 0.62)));
      const hFinalPos = add3(ipsoPos, scale3(leaveDir, 2.75));
      const halFinalPos = add3(hFinalPos, scale3(leaveDir, hxLen));
      const placedHx: Vec3[] = [];
      placedHx[hLocal] = hFinalPos;
      placedHx[halLocal] = halFinalPos;
      pCoordsByMol[pIdx] = placedHx;
      placedProductMols.add(pIdx);
      continue;
    }

    let alignedLeaving = pm.atoms.map((a) => [a.x, a.y, a.z] as Vec3);
    let outDir: Vec3;
    if (originSrc.length > 0) {
      if (originSrc.length === 1) {
        for (const [rF, pF] of heavyRToPFlat.entries()) {
          if (pHeavyList[pF].mIdx === pIdx) {
            const pLocal = pHeavyList[pF].lIdx;
            const rLocal = rHeavyList[rF].lIdx;
            const rMol = rHeavyList[rF].mIdx;
            const rHs = parsedR[rMol].hOfHeavy.get(rLocal) ?? [];
            const pHs = pm.hOfHeavy.get(pLocal) ?? [];
            if (rHs.length > 0 && pHs.length > 0) {
              originSrc.push(pCoordsByMol[pIdx][pHs[0]]);
              originDstInR.push(rCoordsByMol[rMol][rHs[0]]);
            }
          }
        }
      }
      const kabschLeave = computeKabschTransform(originSrc, originDstInR);
      alignedLeaving = alignedLeaving.map(kabschLeave);
      const leaveCenter = computeCentroid3(alignedLeaving);
      outDir = norm3(sub3(leaveCenter, pPrimaryCentroid));
    } else {
      outDir = norm3(fallbackDirs[pIdx % fallbackDirs.length]);
      const baseOff = scale3(outDir, parsedP[pPrimaryIdx].radius + pm.radius + 2.1);
      alignedLeaving = alignedLeaving.map((pt) => add3(pt, baseOff));
    }

    const existingP = collectPlacedPHeavyPoints();
    let shift = 1.4;
    for (let step = 0; step < 24; step++) {
      const delta = scale3(outDir, shift);
      let minGap = Infinity;
      for (const li of pm.heavyIndices) {
        const moved = add3(alignedLeaving[li], delta);
        for (const ep of existingP) {
          const gd = dist3(moved, ep);
          if (gd < minGap) minGap = gd;
        }
      }
      if (minGap >= 2.7) break;
      shift += 0.25;
    }
    const finalOff = scale3(outDir, shift);
    pCoordsByMol[pIdx] = alignedLeaving.map((pt) => add3(pt, finalOff));
    placedProductMols.add(pIdx);
  }

  // 构建全局扁平原子（包含 H）并在同坐标系对齐后按“同父重原子优先、空间距离最短”配对全部原子
  interface FlatFullAtom {
    molIdx: number;
    localIdx: number;
    symbol: string;
    pos: Vec3;
  }
  const flattenAll = (mols: ParsedMolecule3D[], coordsByMol: Vec3[][]) => {
    const list: FlatFullAtom[] = [];
    const lookup = new Map<string, number>();
    mols.forEach((m, mi) => {
      m.atoms.forEach((a, li) => {
        const idx = list.length;
        lookup.set(`${mi}:${li}`, idx);
        list.push({ molIdx: mi, localIdx: li, symbol: a.symbol, pos: coordsByMol[mi][li] });
      });
    });
    return { list, lookup };
  };

  const rAll = flattenAll(parsedR, rCoordsByMol);
  const pAll = flattenAll(parsedP, pCoordsByMol);

  const pairs: Array<{
    symbol: string;
    r: Vec3;
    p: Vec3;
    rOrigIdx: number | null;
    pOrigIdx: number | null;
    rMol: number;
    pMol: number;
  }> = [];

  const rFullToPFull = new Map<number, number>();
  const usedPFull = new Set<number>();

  // 1) 重原子严格按照 MCS 映射结果建对
  for (const [rF, pF] of heavyRToPFlat.entries()) {
    const rm = rHeavyList[rF];
    const pm = pHeavyList[pF];
    const rOrig = rAll.lookup.get(`${rm.mIdx}:${rm.lIdx}`)!;
    const pOrig = pAll.lookup.get(`${pm.mIdx}:${pm.lIdx}`)!;
    rFullToPFull.set(rOrig, pOrig);
    usedPFull.add(pOrig);
    pairs.push({
      symbol: rAll.list[rOrig].symbol,
      r: rAll.list[rOrig].pos,
      p: pAll.list[pOrig].pos,
      rOrigIdx: rOrig,
      pOrigIdx: pOrig,
      rMol: rm.mIdx,
      pMol: pm.mIdx,
    });
  }

  // 2) 未配对的残余重原子（分配分散外法向，避免原点附近全部堆叠在同一方向）
  let residualDriftIdx = 0;
  const nextDriftDir = (pos: Vec3): Vec3 => {
    const len = Math.hypot(pos[0], pos[1], pos[2]);
    if (len > 0.35) return [pos[0] / len, pos[1] / len, pos[2] / len];
    const angle = (residualDriftIdx++ * 2.39996) % (Math.PI * 2);
    return norm3([Math.cos(angle), Math.sin(angle), 0.35 * ((residualDriftIdx % 3) - 1)]);
  };
  for (let i = 0; i < rAll.list.length; i++) {
    const ra = rAll.list[i];
    if (ra.symbol === 'H' || rFullToPFull.has(i)) continue;
    const dVec = nextDriftDir(ra.pos);
    pairs.push({
      symbol: ra.symbol,
      r: ra.pos,
      p: add3(ra.pos, scale3(dVec, 2.2)),
      rOrigIdx: i,
      pOrigIdx: null,
      rMol: ra.molIdx,
      pMol: -1,
    });
  }
  for (let j = 0; j < pAll.list.length; j++) {
    const pa = pAll.list[j];
    if (pa.symbol === 'H' || usedPFull.has(j)) continue;
    const dVec = nextDriftDir(pa.pos);
    pairs.push({
      symbol: pa.symbol,
      r: add3(pa.pos, scale3(dVec, 2.2)),
      p: pa.pos,
      rOrigIdx: null,
      pOrigIdx: j,
      rMol: -1,
      pMol: pa.molIdx,
    });
  }

  // 3) 显式氢（Stage 4）：先同父重原子内按对齐后 3D 距离贪心匹配（100% 锁定观众 C-H），再全局距离匹配迁移质子
  for (const [rF, pF] of heavyRToPFlat.entries()) {
    const rm = rHeavyList[rF];
    const pm = pHeavyList[pF];
    const rHs = parsedR[rm.mIdx].hOfHeavy.get(rm.lIdx) ?? [];
    const pHs = parsedP[pm.mIdx].hOfHeavy.get(pm.lIdx) ?? [];
    if (rHs.length === 0 || pHs.length === 0) continue;

    // 若该重原子在产物中新增了氢（如烯烃 =CH2 质子化为 -CH3），先为即将迁入的质子预留朝向进攻面最近的 pH 槽位，
    // 防止已有氢抢占进攻面槽位、迫使迁入质子绕碳核翻到背面！
    const reservedForIncomingP = new Set<number>();
    if (pHs.length > rHs.length) {
      const donorHPositions: Vec3[] = [];
      for (const [rF2, pF2] of heavyRToPFlat.entries()) {
        const rm2 = rHeavyList[rF2];
        const pm2 = pHeavyList[pF2];
        const rHs2 = parsedR[rm2.mIdx].hOfHeavy.get(rm2.lIdx) ?? [];
        const pHs2 = parsedP[pm2.mIdx].hOfHeavy.get(pm2.lIdx) ?? [];
        if (rHs2.length > pHs2.length) {
          for (const dh of rHs2) {
            const dhOrig = rAll.lookup.get(`${rm2.mIdx}:${dh}`);
            if (dhOrig !== undefined) donorHPositions.push(rAll.list[dhOrig].pos);
          }
        }
      }
      if (donorHPositions.length > 0) {
        const extraCount = pHs.length - rHs.length;
        const pRanked = pHs
          .map((ph) => {
            const pOrig = pAll.lookup.get(`${pm.mIdx}:${ph}`)!;
            const pPos = pAll.list[pOrig].pos;
            const minD = Math.min(...donorHPositions.map((dp) => dist3(dp, pPos)));
            return { pOrig, minD };
          })
          .sort((a, b) => a.minD - b.minD);
        for (let k = 0; k < Math.min(extraCount, pRanked.length); k++) {
          reservedForIncomingP.add(pRanked[k].pOrig);
        }
      }
    }

    const hCands: Array<{ rOrig: number; pOrig: number; d: number }> = [];
    for (const rh of rHs) {
      const rOrig = rAll.lookup.get(`${rm.mIdx}:${rh}`)!;
      for (const ph of pHs) {
        const pOrig = pAll.lookup.get(`${pm.mIdx}:${ph}`)!;
        if (reservedForIncomingP.has(pOrig)) continue;
        hCands.push({ rOrig, pOrig, d: dist3(rAll.list[rOrig].pos, pAll.list[pOrig].pos) });
      }
    }
    hCands.sort((a, b) => a.d - b.d);
    const localUsedR = new Set<number>();
    for (const c of hCands) {
      if (localUsedR.has(c.rOrig) || rFullToPFull.has(c.rOrig) || usedPFull.has(c.pOrig)) continue;
      localUsedR.add(c.rOrig);
      rFullToPFull.set(c.rOrig, c.pOrig);
      usedPFull.add(c.pOrig);
      pairs.push({
        symbol: 'H',
        r: rAll.list[c.rOrig].pos,
        p: pAll.list[c.pOrig].pos,
        rOrigIdx: c.rOrig,
        pOrigIdx: c.pOrig,
        rMol: rm.mIdx,
        pMol: pm.mIdx,
      });
    }
  }

  // 迁移质子（如对位芳氢 → H2O 中的 H，或者 -OH 质子转移）：按对齐后全局 3D 最短距离匹配
  const remRH: number[] = [];
  const remPH: number[] = [];
  for (let i = 0; i < rAll.list.length; i++) {
    if (rAll.list[i].symbol === 'H' && !rFullToPFull.has(i)) remRH.push(i);
  }
  for (let j = 0; j < pAll.list.length; j++) {
    if (pAll.list[j].symbol === 'H' && !usedPFull.has(j)) remPH.push(j);
  }
  const remCands: Array<{ rOrig: number; pOrig: number; d: number }> = [];
  for (const ri of remRH) {
    for (const pj of remPH) {
      remCands.push({ rOrig: ri, pOrig: pj, d: dist3(rAll.list[ri].pos, pAll.list[pj].pos) });
    }
  }
  remCands.sort((a, b) => a.d - b.d);
  for (const c of remCands) {
    if (rFullToPFull.has(c.rOrig) || usedPFull.has(c.pOrig)) continue;
    rFullToPFull.set(c.rOrig, c.pOrig);
    usedPFull.add(c.pOrig);
    pairs.push({
      symbol: 'H',
      r: rAll.list[c.rOrig].pos,
      p: pAll.list[c.pOrig].pos,
      rOrigIdx: c.rOrig,
      pOrigIdx: c.pOrig,
      rMol: rAll.list[c.rOrig].molIdx,
      pMol: pAll.list[c.pOrig].molIdx,
    });
  }
  for (const ri of remRH) {
    if (rFullToPFull.has(ri)) continue;
    const ra = rAll.list[ri];
    pairs.push({
      symbol: 'H',
      r: ra.pos,
      p: add3(ra.pos, scale3(norm3(ra.pos), 2.8)),
      rOrigIdx: ri,
      pOrigIdx: null,
      rMol: ra.molIdx,
      pMol: -1,
    });
  }
  for (const pj of remPH) {
    if (usedPFull.has(pj)) continue;
    const pa = pAll.list[pj];
    pairs.push({
      symbol: 'H',
      r: add3(pa.pos, scale3(norm3(pa.pos), 2.8)),
      p: pa.pos,
      rOrigIdx: null,
      pOrigIdx: pj,
      rMol: -1,
      pMol: pa.molIdx,
    });
  }

  // 全局定心基准（用初态质心对所有帧做恒定平移，防止刚体骨架飘移）
  const globalOrigin = computeCentroid3(pairs.map((pr) => pr.r));
  for (const pr of pairs) {
    pr.r = sub3(pr.r, globalOrigin);
    pr.p = sub3(pr.p, globalOrigin);
  }

  const rOrigToPair = new Map<number, number>();
  const pOrigToPair = new Map<number, number>();
  pairs.forEach((pr, idx) => {
    if (pr.rOrigIdx !== null) rOrigToPair.set(pr.rOrigIdx, idx);
    if (pr.pOrigIdx !== null) pOrigToPair.set(pr.pOrigIdx, idx);
  });

  // 识别初态键、终态键、保守键、成键对与断键对
  const rBondSet = new Set<string>();
  const pBondSet = new Set<string>();
  const rBondList: Array<[number, number]> = [];
  const pBondList: Array<[number, number]> = [];

  parsedR.forEach((m, mi) => {
    for (const b of m.bonds) {
      const rO1 = rAll.lookup.get(`${mi}:${b.i}`);
      const rO2 = rAll.lookup.get(`${mi}:${b.j}`);
      if (rO1 === undefined || rO2 === undefined) continue;
      const u = rOrigToPair.get(rO1);
      const v = rOrigToPair.get(rO2);
      if (u !== undefined && v !== undefined && u !== v) {
        const k = bondSetKey(u, v);
        if (!rBondSet.has(k)) {
          rBondSet.add(k);
          rBondList.push([u, v]);
        }
      }
    }
  });
  parsedP.forEach((m, mi) => {
    for (const b of m.bonds) {
      const pO1 = pAll.lookup.get(`${mi}:${b.i}`);
      const pO2 = pAll.lookup.get(`${mi}:${b.j}`);
      if (pO1 === undefined || pO2 === undefined) continue;
      const u = pOrigToPair.get(pO1);
      const v = pOrigToPair.get(pO2);
      if (u !== undefined && v !== undefined && u !== v) {
        const k = bondSetKey(u, v);
        if (!pBondSet.has(k)) {
          pBondSet.add(k);
          pBondList.push([u, v]);
        }
      }
    }
  });

  const formingBonds: Array<[number, number]> = pBondList.filter(([u, v]) => !rBondSet.has(bondSetKey(u, v)));
  const breakingBonds: Array<[number, number]> = rBondList.filter(([u, v]) => !pBondSet.has(bondSetKey(u, v)));
  const allActiveBonds = new Set<string>([...rBondSet, ...pBondSet]);

  const preservedBonds: Array<{ u: number; v: number; rLen: number; pLen: number }> = [];
  for (const [u, v] of rBondList) {
    if (pBondSet.has(bondSetKey(u, v))) {
      preservedBonds.push({
        u,
        v,
        rLen: dist3(pairs[u].r, pairs[v].r),
        pLen: dist3(pairs[u].p, pairs[v].p),
      });
    }
  }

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

  // 刚性保守骨架点集：属于主反应物→主产物、且始末位移小于 0.90 Å 的观众/芳环原子，禁止无意义弧线漂移
  const rigidScaffoldSet = new Set<number>();
  pairs.forEach((pr, idx) => {
    if (pr.rMol === rPrimaryIdx && pr.pMol === pPrimaryIdx && dist3(pr.r, pr.p) < 0.90) {
      rigidScaffoldSet.add(idx);
    }
  });

  // 片段级 SE(3) 刚体四元数 SLERP 控制器：
  // 将转移中的共价保键连通片段（如 H2SO4 中转入 p-TsOH 的 -SO3H 基团、或转移中的含 O-H 离去碎片）
  // 整体提取质心弧线与 Horn 单位四元数旋转，彻底避免片段内各原子按独立直线/弧线穿越碰撞！
  const preservedAdj = new Map<number, number[]>();
  for (const pb of preservedBonds) {
    if (!preservedAdj.has(pb.u)) preservedAdj.set(pb.u, []);
    if (!preservedAdj.has(pb.v)) preservedAdj.set(pb.v, []);
    preservedAdj.get(pb.u)!.push(pb.v);
    preservedAdj.get(pb.v)!.push(pb.u);
  }
  interface MobileFragmentPose {
    atomIndices: number[];
    rCenter: Vec3;
    pCenter: Vec3;
    rLocal: Vec3[];
    pLocal: Vec3[];
    quat: UnitQuat;
  }
  const atomToMobileFrag = new Map<number, { frag: MobileFragmentPose; slotIdx: number }>();
  const fragVisited = new Set<number>();
  for (let i = 0; i < pairs.length; i++) {
    if (fragVisited.has(i) || rigidScaffoldSet.has(i)) continue;
    const pr = pairs[i];
    if (pr.rMol < 0 || pr.pMol < 0) continue;
    const comp: number[] = [];
    const q: number[] = [i];
    fragVisited.add(i);
    while (q.length > 0) {
      const cur = q.shift()!;
      comp.push(cur);
      for (const nb of preservedAdj.get(cur) ?? []) {
        if (!fragVisited.has(nb) && !rigidScaffoldSet.has(nb) && pairs[nb].rMol >= 0 && pairs[nb].pMol >= 0) {
          fragVisited.add(nb);
          q.push(nb);
        }
      }
    }
    if (comp.length >= 2) {
      const rPts = comp.map((idx) => pairs[idx].r);
      const pPts = comp.map((idx) => pairs[idx].p);
      const rCenter = computeCentroid3(rPts);
      const pCenter = computeCentroid3(pPts);
      const rLocal = rPts.map((pt) => sub3(pt, rCenter));
      const pLocal = pPts.map((pt) => sub3(pt, pCenter));
      const quat = computeKabschQuaternion(rLocal, pLocal);
      const frag: MobileFragmentPose = { atomIndices: comp, rCenter, pCenter, rLocal, pLocal, quat };
      comp.forEach((idx, slotIdx) => atomToMobileFrag.set(idx, { frag, slotIdx }));
    }
  }

  // 离去次级产物（如 H2O）内部所有终态键，用于在 ξ >= 0.60 阶段收紧分子团聚性
  const leavingCohesionBonds: Array<{ u: number; v: number; pLen: number }> = [];
  for (const [u, v] of pBondList) {
    if (pairs[u].pMol !== pPrimaryIdx && pairs[u].pMol >= 0 && pairs[u].pMol === pairs[v].pMol) {
      leavingCohesionBonds.push({ u, v, pLen: dist3(pairs[u].p, pairs[v].p) });
    }
  }

  // 探测 SEAr ipso-C 轻微 Wheland 锥化偏置（ξ = 0.55 时向背离进攻方向轻微凸起 ~0.24 Å）
  const whelandBumpByIdx = new Map<number, Vec3>();
  if (archetype === 'electrophilic_aromatic') {
    for (const [u, v] of formingBonds) {
      const uScaff = rigidScaffoldSet.has(u);
      const vScaff = rigidScaffoldSet.has(v);
      const ipsoIdx = uScaff && !vScaff ? u : vScaff && !uScaff ? v : -1;
      const incomingIdx = ipsoIdx === u ? v : u;
      if (ipsoIdx >= 0 && pairs[ipsoIdx].symbol === 'C') {
        const awayDir = norm3(sub3(pairs[ipsoIdx].r, pairs[incomingIdx].r));
        whelandBumpByIdx.set(ipsoIdx, scale3(awayDir, 0.14));
        // 若存在同在 ipso 上的离去氢，其在 TS1/INT 阶段随锥化偏离平面
        for (const [bu, bv] of breakingBonds) {
          const hCandidate = bu === ipsoIdx ? bv : bv === ipsoIdx ? bu : -1;
          if (hCandidate >= 0 && pairs[hCandidate].symbol === 'H') {
            whelandBumpByIdx.set(hCandidate, scale3(awayDir, 0.28));
          }
        }
      }
    }
  }

  const symbols = pairs.map((pr) => pr.symbol);

  // === 物理机理精确关键帧求解器 2：烯烃 + H-X 两步亲电加成（π-质子化 TS1‡ → 碳正离子紧离子对 INT → 卤负离子捕获 TS2‡）===
  let alkHIdx = -1;
  let alkXIdx = -1;
  let alkCHIdx = -1;
  let alkCXIdx = -1;
  let alkPiN: Vec3 = [0, 0, 1];
  let alkAxis: Vec3 = [1, 0, 0];
  const alkCXSpectators: number[] = [];

  for (const [bu, bv] of breakingBonds) {
    const hCand = symbols[bu] === 'H' && symbols[bv] !== 'H' ? bu : symbols[bv] === 'H' && symbols[bu] !== 'H' ? bv : -1;
    const xCand = hCand === bu ? bv : hCand === bv ? bu : -1;
    if (hCand < 0 || xCand < 0) continue;
    if (!['F', 'Cl', 'Br', 'I', 'O', 'S'].includes(symbols[xCand])) continue;
    const formCH = formingBonds.find(([u, v]) => (u === hCand && symbols[v] === 'C') || (v === hCand && symbols[u] === 'C'));
    const formCX = formingBonds.find(([u, v]) => (u === xCand && symbols[v] === 'C') || (v === xCand && symbols[u] === 'C'));
    if (formCH && formCX) {
      const cH = formCH[0] === hCand ? formCH[1] : formCH[0];
      const cX = formCX[0] === xCand ? formCX[1] : formCX[0];
      if (cH !== cX && preservedBonds.some((pb) => (pb.u === cH && pb.v === cX) || (pb.u === cX && pb.v === cH))) {
        alkHIdx = hCand;
        alkXIdx = xCand;
        alkCHIdx = cH;
        alkCXIdx = cX;
        break;
      }
    }
  }
  const isAlkeneHxTwoStep = alkHIdx >= 0 && alkXIdx >= 0 && alkCHIdx >= 0 && alkCXIdx >= 0;
  if (isAlkeneHxTwoStep) {
    const cHR = pairs[alkCHIdx].r;
    const cXR = pairs[alkCXIdx].r;
    alkAxis = norm3(sub3(cXR, cHR));
    for (const pb of preservedBonds) {
      if (pb.u === alkCXIdx && pb.v !== alkCHIdx) alkCXSpectators.push(pb.v);
      else if (pb.v === alkCXIdx && pb.u !== alkCHIdx) alkCXSpectators.push(pb.u);
    }
    if (alkCXSpectators.length > 0) {
      const nRaw = cross3(alkAxis, sub3(pairs[alkCXSpectators[0]].r, cXR));
      if (Math.hypot(nRaw[0], nRaw[1], nRaw[2]) > 1e-4) alkPiN = norm3(nRaw);
    } else {
      const ortho: Vec3 = Math.abs(alkAxis[2]) < 0.85 ? [0, 0, 1] : [0, 1, 0];
      alkPiN = norm3(cross3(alkAxis, ortho));
    }
    if (dot3(sub3(pairs[alkXIdx].p, pairs[alkCXIdx].p), alkPiN) < 0) {
      alkPiN = scale3(alkPiN, -1);
    }
  }

  const alkeneHxExactPos = (xiKey: 0.28 | 0.55 | 0.78, idx: number): Vec3 | null => {
    if (!isAlkeneHxTwoStep) return null;
    const cHR = pairs[alkCHIdx].r;
    const cHP = pairs[alkCHIdx].p;
    const cXR = pairs[alkCXIdx].r;
    const cXP = pairs[alkCXIdx].p;
    const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    const cHNow = lerpV(cHR, cHP, xiKey === 0.28 ? 0.35 : xiKey === 0.55 ? 0.85 : 0.96);
    const cXNow = lerpV(cXR, cXP, xiKey === 0.28 ? 0.12 : xiKey === 0.55 ? 0.30 : 0.72);
    const hxFinalDir = norm3(sub3(pairs[alkHIdx].p, cHP));
    const cxFinalDir = norm3(sub3(pairs[alkXIdx].p, cXP));
    const cXLen = Math.max(1.4, Math.min(2.15, dist3(pairs[alkXIdx].p, cXP) || 1.94));
    if (idx === alkCHIdx) return cHNow;
    if (idx === alkCXIdx) return cXNow;
    if (xiKey === 0.28) {
      // TS1‡: H⁺ 沿垂直 π 面法向下降至 cH 上方 1.48 Å，H···X 异裂拉长
      if (idx === alkHIdx) return add3(cHNow, scale3(alkPiN, 1.48));
      if (idx === alkXIdx) return add3(add3(cXNow, scale3(alkPiN, 2.85)), scale3(alkAxis, 0.18));
    } else if (xiKey === 0.55) {
      // 碳正离子紧离子对 INT: C-H 已完全成键 (1.09 Å)，cX 维持平面 sp²，X⁻ 悬停于空 p 轨道上方 2.72 Å
      if (idx === alkHIdx) {
        const hDir = dot3(hxFinalDir, alkPiN) > 0.15 ? hxFinalDir : norm3(add3(scale3(alkPiN, 0.82), scale3(hxFinalDir, 0.57)));
        return add3(cHNow, scale3(hDir, 1.09));
      }
      if (idx === alkXIdx) return add3(cXNow, scale3(alkPiN, 2.72));
      // 保持碳正离子中心 cX 周围取代基处于平面 sp² 构型
      if (alkCXSpectators.includes(idx)) {
        const spR = sub3(pairs[idx].r, cXR);
        const inPlane = sub3(spR, scale3(alkPiN, dot3(spR, alkPiN)));
        const rLen = dist3(pairs[idx].r, cXR);
        if (Math.hypot(inPlane[0], inPlane[1], inPlane[2]) > 0.2) {
          return add3(cXNow, scale3(norm3(inPlane), rLen));
        }
      }
    } else if (xiKey === 0.78) {
      // TS2‡: X⁻ 沿空 p 轨道俯冲捕获碳正离子 (C···X ≈ 2.34 Å)，cX 逐步四面体锥化
      if (idx === alkHIdx) return add3(cHNow, scale3(hxFinalDir, 1.09));
      if (idx === alkXIdx) return add3(cXNow, scale3(cxFinalDir, Math.max(cXLen + 0.42, 2.32)));
    }
    return null;
  };

  // === 物理机理精确关键帧求解器 3：SN2 协同背面 180° 进攻与三角双锥瓦尔登翻转 ===
  let sn2CenterIdx = -1;
  let sn2NucIdx = -1;
  let sn2LgIdx = -1;
  let sn2AxisLG: Vec3 = [1, 0, 0];
  const sn2Equatorial: number[] = [];
  if (archetype === 'sn2' && formingBonds.length >= 1 && breakingBonds.length >= 1) {
    for (const [fu, fv] of formingBonds) {
      for (const [bu, bv] of breakingBonds) {
        const shared = fu === bu || fu === bv ? fu : fv === bu || fv === bv ? fv : -1;
        if (shared >= 0 && symbols[shared] === 'C') {
          sn2CenterIdx = shared;
          sn2NucIdx = fu === shared ? fv : fu;
          sn2LgIdx = bu === shared ? bv : bu;
          break;
        }
      }
      if (sn2CenterIdx >= 0) break;
    }
    if (sn2CenterIdx >= 0 && sn2NucIdx >= 0 && sn2LgIdx >= 0) {
      sn2AxisLG = norm3(sub3(pairs[sn2LgIdx].r, pairs[sn2CenterIdx].r));
      for (const pb of preservedBonds) {
        if (pb.u === sn2CenterIdx) sn2Equatorial.push(pb.v);
        else if (pb.v === sn2CenterIdx) sn2Equatorial.push(pb.u);
      }
    }
  }
  const isSn2Exact = sn2CenterIdx >= 0 && sn2NucIdx >= 0 && sn2LgIdx >= 0;

  const twoStep =
    isAlkeneHxTwoStep ||
    (opts.mechanismPlan?.hasIntermediate ??
      (archetype !== 'sn2' && archetype !== 'e2' && archetype !== 'pericyclic' && archetype !== 'acid_base'));

  const lerpArc = (idx: number, frac: number, arcLift: number): Vec3 => {
    const mobile = atomToMobileFrag.get(idx);
    if (mobile && !rigidScaffoldSet.has(idx)) {
      const { frag, slotIdx } = mobile;
      const dx = frag.pCenter[0] - frag.rCenter[0];
      const dy = frag.pCenter[1] - frag.rCenter[1];
      const dz = frag.pCenter[2] - frag.rCenter[2];
      const dist = Math.hypot(dx, dy, dz);
      let cX = frag.rCenter[0] + dx * frac;
      let cY = frag.rCenter[1] + dy * frac;
      let cZ = frag.rCenter[2] + dz * frac;
      if (arcLift !== 0 && dist >= 0.35) {
        const nx = -dy;
        const ny = dx;
        const nz = 0.4 * dist;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        const bend = Math.sin(Math.PI * frac) * arcLift * Math.min(0.8, dist * 0.2);
        cX += (nx / nLen) * bend;
        cY += (ny / nLen) * bend;
        cZ += (nz / nLen) * bend;
      }
      const qStep = slerpQuat([1, 0, 0, 0], frag.quat, frac);
      const rotLocal = rotateVecByQuat(qStep, frag.rLocal[slotIdx]);
      const pTargetLocal = frag.pLocal[slotIdx];
      const endLocal = rotateVecByQuat(frag.quat, frag.rLocal[slotIdx]);
      // 对纯刚体旋转与微小内部键角弛豫做平滑混合（内部形状变化通常 < 0.1 Å）
      const localPos: Vec3 = [
        rotLocal[0] + (pTargetLocal[0] - endLocal[0]) * frac,
        rotLocal[1] + (pTargetLocal[1] - endLocal[1]) * frac,
        rotLocal[2] + (pTargetLocal[2] - endLocal[2]) * frac,
      ];
      return [cX + localPos[0], cY + localPos[1], cZ + localPos[2]];
    }
    const { r, p } = pairs[idx];
    const dx = p[0] - r[0];
    const dy = p[1] - r[1];
    const dz = p[2] - r[2];
    const dist = Math.hypot(dx, dy, dz);
    if (rigidScaffoldSet.has(idx) || dist < 0.35) {
      return [r[0] + dx * frac, r[1] + dy * frac, r[2] + dz * frac];
    }
    // 物理核排斥绕行检测：若直线路径 r→p 穿过第三方原子核（尤其是 C/O/N 等重原子），自动沿垂向背离核外弯绕过，绝不穿核
    const ab2 = dx * dx + dy * dy + dz * dz;
    let worstBlocker = -1;
    let worstPerp = 1.48;
    let worstAvoidDir: Vec3 | null = null;
    for (let k = 0; k < pairs.length; k++) {
      if (k === idx) continue;
      const kr = pairs[k].r;
      const kp = pairs[k].p;
      // 取该原子在弦中段位置的近似中心
      const tProj = Math.max(0.15, Math.min(0.85, ((kr[0] - r[0]) * dx + (kr[1] - r[1]) * dy + (kr[2] - r[2]) * dz) / ab2));
      const kPos: Vec3 = [
        kr[0] + (kp[0] - kr[0]) * tProj,
        kr[1] + (kp[1] - kr[1]) * tProj,
        kr[2] + (kp[2] - kr[2]) * tProj,
      ];
      const cx = r[0] + dx * tProj;
      const cy = r[1] + dy * tProj;
      const cz = r[2] + dz * tProj;
      const vx = cx - kPos[0];
      const vy = cy - kPos[1];
      const vz = cz - kPos[2];
      const dPerp = Math.hypot(vx, vy, vz);
      const clearR = pairs[k].symbol === 'H' ? 1.05 : 1.48;
      if (dPerp < clearR && dPerp < worstPerp) {
        worstPerp = dPerp;
        worstBlocker = k;
        if (dPerp > 0.08) {
          worstAvoidDir = [vx / dPerp, vy / dPerp, vz / dPerp];
        } else {
          const uChord = norm3([dx, dy, dz]);
          const ref: Vec3 = Math.abs(uChord[2]) < 0.85 ? [0, 0, 1] : [0, 1, 0];
          worstAvoidDir = norm3(cross3(uChord, ref));
        }
      }
    }
    if (worstBlocker >= 0 && worstAvoidDir) {
      const clearNeeded = (pairs[worstBlocker].symbol === 'H' ? 1.15 : 1.58) - worstPerp;
      const bend = Math.sin(Math.PI * frac) * Math.max(0.55, Math.min(1.85, clearNeeded + 0.35));
      return [
        r[0] + dx * frac + worstAvoidDir[0] * bend,
        r[1] + dy * frac + worstAvoidDir[1] * bend,
        r[2] + dz * frac + worstAvoidDir[2] * bend,
      ];
    }
    if (arcLift === 0) {
      return [r[0] + dx * frac, r[1] + dy * frac, r[2] + dz * frac];
    }
    const nx = -dy;
    const ny = dx;
    const nz = 0.4 * dist;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const bend = Math.sin(Math.PI * frac) * arcLift * Math.min(0.85, dist * 0.22);
    return [
      r[0] + dx * frac + (nx / nLen) * bend,
      r[1] + dy * frac + (ny / nLen) * bend,
      r[2] + dz * frac + (nz / nLen) * bend,
    ];
  };

  // 构建分步机理关键帧
  const keyframes: Array<{ xi: number; pos: Vec3[] }> = [];

  if (twoStep) {
    // 若原子属于同一刚性迁移碎片，统一整个碎片的时间相位与弧度避免内部撕裂
    const getPhaseFlags = (idx: number) => {
      const mobile = atomToMobileFrag.get(idx);
      const idxs = mobile ? mobile.frag.atomIndices : [idx];
      const hasForm = idxs.some((k) => formingAtomSet.has(k));
      const hasBreak = idxs.some((k) => breakingAtomSet.has(k));
      const isTransfer = idxs.some((k) => pairs[k].rMol !== pairs[k].pMol && pairs[k].rMol >= 0 && pairs[k].pMol >= 0);
      return {
        isFormingOnly: hasForm && !hasBreak,
        isBreakingOnly: hasBreak && !hasForm,
        isTransfer,
      };
    };
    const isSearTwoStep =
      archetype === 'electrophilic_aromatic' &&
      breakingBonds.some(
        ([u, v]) =>
          (symbols[u] === 'Br' && symbols[v] === 'Br') ||
          (symbols[u] === 'Cl' && symbols[v] === 'Cl')
      );
    const isHBond = (u: number, v: number) => symbols[u] === 'H' || symbols[v] === 'H';
    const searStep1FormSet = new Set<number>();
    const searStep1LeaveSet = new Set<number>();
    const searIpsoHSet = new Set<number>();
    let searIpsoCIdx = -1;
    let searBrElecIdx = -1;
    let searBrLeaveIdx = -1;
    let searIpsoHIdx = -1;
    let searRingN: Vec3 = [0, 0, 1];
    let searRadial: Vec3 = [1, 0, 0];
    let searTangent: Vec3 = [0, 1, 0];

    if (isSearTwoStep) {
      const addFrag = (set: Set<number>, idx: number) => {
        const mob = atomToMobileFrag.get(idx);
        if (mob) {
          for (const k of mob.frag.atomIndices) set.add(k);
        } else {
          set.add(idx);
        }
      };
      for (const [u, v] of formingBonds) {
        if (!isHBond(u, v)) {
          if (rigidScaffoldSet.has(u) && !rigidScaffoldSet.has(v)) {
            searIpsoCIdx = u;
            searBrElecIdx = v;
          } else if (rigidScaffoldSet.has(v) && !rigidScaffoldSet.has(u)) {
            searIpsoCIdx = v;
            searBrElecIdx = u;
          }
          if (!rigidScaffoldSet.has(u)) addFrag(searStep1FormSet, u);
          if (!rigidScaffoldSet.has(v)) addFrag(searStep1FormSet, v);
        }
      }
      for (const [u, v] of breakingBonds) {
        if (isHBond(u, v)) {
          if (symbols[u] === 'H') {
            searIpsoHSet.add(u);
            searIpsoHIdx = u;
          }
          if (symbols[v] === 'H') {
            searIpsoHSet.add(v);
            searIpsoHIdx = v;
          }
        } else {
          if (!rigidScaffoldSet.has(u) && !searStep1FormSet.has(u)) {
            addFrag(searStep1LeaveSet, u);
            if (searBrLeaveIdx < 0) searBrLeaveIdx = u;
          }
          if (!rigidScaffoldSet.has(v) && !searStep1FormSet.has(v)) {
            addFrag(searStep1LeaveSet, v);
            if (searBrLeaveIdx < 0) searBrLeaveIdx = v;
          }
        }
      }
      // 防止 ipso-H 与其他集合冲突
      for (const h of searIpsoHSet) {
        searStep1FormSet.delete(h);
        searStep1LeaveSet.delete(h);
      }
      // 计算严格基于芳环局部坐标系的 (searRingN, searRadial, searTangent) 正交标架
      if (searIpsoCIdx >= 0 && searBrElecIdx >= 0) {
        const scaffPts = [...rigidScaffoldSet].filter((k) => symbols[k] !== 'H').map((k) => pairs[k].r);
        const ringCenter = scaffPts.length >= 3 ? computeCentroid3(scaffPts) : ([0, 0, 0] as Vec3);
        const ipsoR = pairs[searIpsoCIdx].r;
        const elecR = pairs[searBrElecIdx].r;
        // 寻找两个邻接环碳构成芳环平面法向
        const ringNbs = preservedBonds
          .map((pb) => (pb.u === searIpsoCIdx ? pb.v : pb.v === searIpsoCIdx ? pb.u : -1))
          .filter((k) => k >= 0 && symbols[k] !== 'H');
        if (ringNbs.length >= 2) {
          const nRaw = cross3(sub3(pairs[ringNbs[0]].r, ipsoR), sub3(pairs[ringNbs[1]].r, ipsoR));
          if (Math.hypot(nRaw[0], nRaw[1], nRaw[2]) > 1e-4) {
            searRingN = norm3(nRaw);
          }
        }
        // 确保 +searRingN 指向亲电试剂初始进攻一侧
        if (dot3(sub3(elecR, ipsoR), searRingN) < 0) {
          searRingN = scale3(searRingN, -1);
        }
        const radRaw = sub3(ipsoR, ringCenter);
        const radProj = sub3(radRaw, scale3(searRingN, dot3(radRaw, searRingN)));
        searRadial = Math.hypot(radProj[0], radProj[1], radProj[2]) > 1e-4 ? norm3(radProj) : ([1, 0, 0] as Vec3);
        searTangent = norm3(cross3(searRingN, searRadial));
      }
    }

    const searExactPos = (xiKey: 0.28 | 0.55 | 0.78, idx: number): Vec3 | null => {
      if (!isSearTwoStep || searIpsoCIdx < 0 || searBrElecIdx < 0 || searBrLeaveIdx < 0 || searIpsoHIdx < 0) {
        return null;
      }
      const ipsoR = pairs[searIpsoCIdx].r;
      const cBrLen = Math.max(1.75, Math.min(2.05, dist3(pairs[searIpsoCIdx].p, pairs[searBrElecIdx].p) || 1.91));
      if (xiKey === 0.28) {
        // TS1‡: Br_elec 沿 +ringN 俯冲进攻 ipso-C；Br-Br 异裂拉长；ipso-C 微锥化，ipso-H 向 -ringN 偏折
        const ipsoPos = add3(ipsoR, scale3(searRingN, -0.09));
        if (idx === searIpsoCIdx) return ipsoPos;
        if (idx === searBrElecIdx) {
          const dir = norm3(add3(scale3(searRingN, 0.78), scale3(searRadial, 0.62)));
          return add3(ipsoPos, scale3(dir, 2.38));
        }
        if (idx === searBrLeaveIdx) {
          const dir = norm3(add3(scale3(searRingN, 0.58), scale3(searRadial, 0.81)));
          return add3(ipsoPos, add3(scale3(dir, 4.45), scale3(searTangent, 0.45)));
        }
        if (idx === searIpsoHIdx) {
          const dir = norm3(add3(scale3(searRingN, -0.34), scale3(searRadial, 0.94)));
          return add3(ipsoPos, scale3(dir, 1.09));
        }
      } else if (xiKey === 0.55) {
        // Wheland INT (真 sp³ 四面体 σ-络合物): Br_elec 在 +ringN (+35°)，ipso-H 在 -ringN (-35°)，Br_leaving 绕外侧转向 ipso-H 一侧
        const ipsoPos = add3(ipsoR, scale3(searRingN, -0.15));
        if (idx === searIpsoCIdx) return ipsoPos;
        if (idx === searBrElecIdx) {
          const dir = norm3(add3(scale3(searRingN, 0.58), scale3(searRadial, 0.81)));
          return add3(ipsoPos, scale3(dir, cBrLen + 0.04));
        }
        if (idx === searIpsoHIdx) {
          const dir = norm3(add3(scale3(searRingN, -0.58), scale3(searRadial, 0.81)));
          return add3(ipsoPos, scale3(dir, 1.10));
        }
        if (idx === searBrLeaveIdx) {
          const dir = norm3(add3(scale3(searRingN, -0.25), scale3(searRadial, 0.97)));
          return add3(ipsoPos, add3(scale3(dir, 3.55), scale3(searTangent, 0.65)));
        }
      } else if (xiKey === 0.78) {
        // TS2‡ (去质子恢复芳香性): Br_leaving 位于 -ringN 外侧夺取 ipso-H⁺，C···H 断键与 H···Br 成键完全无遮挡
        const ipsoPos = add3(ipsoR, scale3(searRingN, -0.05));
        if (idx === searIpsoCIdx) return ipsoPos;
        if (idx === searBrElecIdx) {
          const dir = norm3(add3(scale3(searRingN, 0.16), scale3(searRadial, 0.99)));
          return add3(ipsoPos, scale3(dir, cBrLen));
        }
        const leaveAxis = norm3(add3(scale3(searRingN, -0.68), scale3(searRadial, 0.73)));
        if (idx === searIpsoHIdx) {
          return add3(ipsoPos, scale3(leaveAxis, 1.62));
        }
        if (idx === searBrLeaveIdx) {
          return add3(ipsoPos, scale3(leaveAxis, 3.25));
        }
      }
      return null;
    };

    keyframes.push({ xi: 0.0, pos: pairs.map((pr) => [...pr.r] as Vec3) });
    keyframes.push({
      xi: 0.28,
      pos: pairs.map((_, idx) => {
        const exact = searExactPos(0.28, idx) ?? alkeneHxExactPos(0.28, idx);
        if (exact) return exact;
        if (rigidScaffoldSet.has(idx)) {
          const base = lerpArc(idx, 0.28, 0);
          const bump = whelandBumpByIdx.get(idx);
          return bump ? add3(base, scale3(bump, 0.5)) : base;
        }
        if (isSearTwoStep) {
          if (searStep1FormSet.has(idx)) return lerpArc(idx, 0.58, 0.55);
          if (searStep1LeaveSet.has(idx)) return lerpArc(idx, 0.35, 0.25);
          if (searIpsoHSet.has(idx)) {
            const base = lerpArc(idx, 0.06, 0.08);
            const bump = whelandBumpByIdx.get(idx);
            return bump ? add3(base, scale3(bump, 0.55)) : base;
          }
        }
        const { isFormingOnly, isBreakingOnly, isTransfer } = getPhaseFlags(idx);
        const base =
          isFormingOnly || (isTransfer && !isBreakingOnly)
            ? lerpArc(idx, 0.52, 0.65)
            : isBreakingOnly
              ? lerpArc(idx, 0.08, 0.15)
              : lerpArc(idx, 0.25, 0.2);
        const bump = whelandBumpByIdx.get(idx);
        return bump ? add3(base, scale3(bump, 0.5)) : base;
      }),
    });
    keyframes.push({
      xi: 0.55,
      pos: pairs.map((_, idx) => {
        const exact = searExactPos(0.55, idx) ?? alkeneHxExactPos(0.55, idx);
        if (exact) return exact;
        if (rigidScaffoldSet.has(idx)) {
          const base = lerpArc(idx, 0.55, 0);
          const bump = whelandBumpByIdx.get(idx);
          return bump ? add3(base, bump) : base;
        }
        if (isSearTwoStep) {
          // Wheland INT: C-Br 已基本成键，Br-Br 已完全断裂，ipso-H 仍连在 sp3 碳上
          if (searStep1FormSet.has(idx)) return lerpArc(idx, 0.92, 0.18);
          if (searStep1LeaveSet.has(idx)) return lerpArc(idx, 0.80, 0.35);
          if (searIpsoHSet.has(idx)) {
            const base = lerpArc(idx, 0.14, 0.12);
            const bump = whelandBumpByIdx.get(idx);
            return bump ? add3(base, bump) : base;
          }
        }
        const { isFormingOnly, isBreakingOnly, isTransfer } = getPhaseFlags(idx);
        const base = isFormingOnly
          ? lerpArc(idx, 0.86, 0.3)
          : isBreakingOnly
            ? lerpArc(idx, 0.26, 0.3)
            : isTransfer
              ? lerpArc(idx, 0.72, 0.45)
              : lerpArc(idx, 0.55, 0.15);
        const bump = whelandBumpByIdx.get(idx);
        return bump ? add3(base, bump) : base;
      }),
    });
    keyframes.push({
      xi: 0.78,
      pos: pairs.map((_, idx) => {
        const exact = searExactPos(0.78, idx) ?? alkeneHxExactPos(0.78, idx);
        if (exact) return exact;
        if (rigidScaffoldSet.has(idx)) {
          const base = lerpArc(idx, 0.78, 0);
          const bump = whelandBumpByIdx.get(idx);
          return bump ? add3(base, scale3(bump, 0.35)) : base;
        }
        if (isSearTwoStep) {
          // TS2‡: C-Br 已成实键，Br-Br 已完全脱离，ipso-H 正在向离去基转移（C···H 断键 + H···X 成键）
          if (searStep1FormSet.has(idx)) return lerpArc(idx, 0.96, 0.05);
          if (searStep1LeaveSet.has(idx)) return lerpArc(idx, 0.80, 0.25);
          if (searIpsoHSet.has(idx)) return lerpArc(idx, 0.74, 0.15);
        }
        const { isBreakingOnly } = getPhaseFlags(idx);
        return isBreakingOnly ? lerpArc(idx, 0.72, 0.55) : lerpArc(idx, 0.86, 0.15);
      }),
    });
    keyframes.push({ xi: 1.0, pos: pairs.map((pr) => [...pr.p] as Vec3) });
  } else {
    keyframes.push({ xi: 0.0, pos: pairs.map((pr) => [...pr.r] as Vec3) });
    keyframes.push({
      xi: 0.5,
      pos: pairs.map((_, idx) => {
        if (isSn2Exact) {
          const cMid: Vec3 = [
            0.5 * (pairs[sn2CenterIdx].r[0] + pairs[sn2CenterIdx].p[0]),
            0.5 * (pairs[sn2CenterIdx].r[1] + pairs[sn2CenterIdx].p[1]),
            0.5 * (pairs[sn2CenterIdx].r[2] + pairs[sn2CenterIdx].p[2]),
          ];
          if (idx === sn2CenterIdx) return cMid;
          if (idx === sn2NucIdx) return add3(cMid, scale3(sn2AxisLG, -2.18));
          if (idx === sn2LgIdx) return add3(cMid, scale3(sn2AxisLG, 2.18));
          if (sn2Equatorial.includes(idx)) {
            // 三角双锥赤道面投影（真实瓦尔登伞状翻转，绝不穿碳核）
            const vAvg = sub3(
              [
                0.5 * (pairs[idx].r[0] + pairs[idx].p[0]),
                0.5 * (pairs[idx].r[1] + pairs[idx].p[1]),
                0.5 * (pairs[idx].r[2] + pairs[idx].p[2]),
              ],
              cMid
            );
            const eqProj = sub3(vAvg, scale3(sn2AxisLG, dot3(vAvg, sn2AxisLG)));
            const targetLen = 0.5 * (dist3(pairs[idx].r, pairs[sn2CenterIdx].r) + dist3(pairs[idx].p, pairs[sn2CenterIdx].p));
            if (Math.hypot(eqProj[0], eqProj[1], eqProj[2]) > 0.15) {
              return add3(cMid, scale3(norm3(eqProj), targetLen));
            }
          }
        }
        const lift = rigidScaffoldSet.has(idx) ? 0 : archetype === 'sn2' ? 0.25 : 0.55;
        return lerpArc(idx, 0.5, lift);
      }),
    });
    keyframes.push({ xi: 1.0, pos: pairs.map((pr) => [...pr.p] as Vec3) });
  }

  // === 3D 催化剂分子挂载与动态配位/再生轨迹 ===
  const parsedCats = (opts.catalysts ?? [])
    .map((c) => parseMolecule3D(c.sdf, c.title))
    .filter((m): m is ParsedMolecule3D => Boolean(m && m.atoms.length > 0));
  const catalystCoordHints: Array<{
    catAtomIdx: number;
    targetAtomIdx: number;
    isSearLewis: boolean;
  }> = [];

  if (parsedCats.length > 0) {
    const metalPreferred = new Set([
      'Fe', 'Al', 'Mn', 'Pd', 'Pt', 'Cu', 'Zn', 'Ni', 'Ti', 'B', 'Sn', 'Co', 'Cr', 'Rh', 'Ru', 'Ir', 'Ag', 'Au', 'V',
    ]);
    // 识别 SEAr 离去卤素原子索引（用于路易斯酸 FeBr3/AlCl3 轴向配位生成 [BrFeBr3]⁻）
    let searBrLeaveTarget = -1;
    let searBrElecRef = -1;
    let searIpsoCRef = -1;
    if (archetype === 'electrophilic_aromatic') {
      for (const [u, v] of breakingBonds) {
        if ((symbols[u] === 'Br' && symbols[v] === 'Br') || (symbols[u] === 'Cl' && symbols[v] === 'Cl')) {
          const uFormsC = formingBonds.some(([a, b]) => (a === u && symbols[b] === 'C') || (b === u && symbols[a] === 'C'));
          searBrElecRef = uFormsC ? u : v;
          searBrLeaveTarget = uFormsC ? v : u;
          const cPair = formingBonds.find(([a, b]) => a === searBrElecRef || b === searBrElecRef);
          if (cPair) searIpsoCRef = cPair[0] === searBrElecRef ? cPair[1] : cPair[0];
          break;
        }
      }
    }

    // 计算通用反应活性中心（所有成/断键重原子的初态质心）
    const activeHeavyIndices = [...new Set([...formingAtomSet, ...breakingAtomSet])].filter((k) => symbols[k] !== 'H');
    const rxnCenter =
      activeHeavyIndices.length > 0
        ? computeCentroid3(activeHeavyIndices.map((k) => keyframes[0].pos[k]))
        : ([0, 0, 0] as Vec3);

    parsedCats.forEach((cat, catIdx) => {
      const baseIdx = symbols.length;
      const catCoords = cat.atoms.map((a) => [a.x, a.y, a.z] as Vec3);
      const catCenter = computeCentroid3(catCoords);
      // 选定催化活性中心原子（优先金属/路易斯酸中心）
      let activeLocal = 0;
      const metalIdx = cat.atoms.findIndex((a) => metalPreferred.has(a.symbol));
      if (metalIdx >= 0) {
        activeLocal = metalIdx;
      } else if (cat.heavyIndices.length > 0) {
        let bestD = Infinity;
        for (const hi of cat.heavyIndices) {
          const d = dist3(catCoords[hi], catCenter);
          if (d < bestD) {
            bestD = d;
            activeLocal = hi;
          }
        }
      }
      const activeOrigin = catCoords[activeLocal];
      const relCoords = catCoords.map((pt) => sub3(pt, activeOrigin));
      // 估算催化剂分子局域法向（若为平面三角形如 FeBr3，法向垂直于三配体平面）
      let catNormal: Vec3 = [0, 0, 1];
      const activeNbs = cat.bonds
        .map((b) => (b.i === activeLocal ? b.j : b.j === activeLocal ? b.i : -1))
        .filter((k) => k >= 0);
      if (activeNbs.length >= 2) {
        const n0 = cross3(relCoords[activeNbs[0]], relCoords[activeNbs[1]]);
        if (Math.hypot(n0[0], n0[1], n0[2]) > 1e-4) catNormal = norm3(n0);
      }

      // 绕任意轴旋转 relCoords，使 catNormal 对齐目标轴 targetAxis
      const orientRelToAxis = (targetAxis: Vec3): Vec3[] => {
        const ax = norm3(targetAxis);
        const dot = Math.max(-1, Math.min(1, dot3(catNormal, ax)));
        if (dot > 0.999) return relCoords.map((v) => [...v] as Vec3);
        if (dot < -0.999) {
          const ortho = Math.abs(catNormal[0]) < 0.9 ? norm3(cross3(catNormal, [1, 0, 0])) : norm3(cross3(catNormal, [0, 1, 0]));
          return relCoords.map((v) => {
            const p = scale3(ortho, 2 * dot3(v, ortho));
            return sub3(p, v);
          });
        }
        const rotAxis = norm3(cross3(catNormal, ax));
        const angle = Math.acos(dot);
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        return relCoords.map((v) => {
          const kxv = cross3(rotAxis, v);
          const kdv = dot3(rotAxis, v);
          return [
            v[0] * c + kxv[0] * s + rotAxis[0] * kdv * (1 - c),
            v[1] * c + kxv[1] * s + rotAxis[1] * kdv * (1 - c),
            v[2] * c + kxv[2] * s + rotAxis[2] * kdv * (1 - c),
          ] as Vec3;
        });
      };

      const isSearLewis = searBrLeaveTarget >= 0 && metalPreferred.has(cat.atoms[activeLocal].symbol);

      // 追加催化剂原子到 symbols / pairs，并把催化剂内部键锁定到 preservedBonds + allActiveBonds
      for (let li = 0; li < cat.atoms.length; li++) {
        symbols.push(cat.atoms[li].symbol);
      }
      for (const b of cat.bonds) {
        const u = baseIdx + b.i;
        const v = baseIdx + b.j;
        const len = dist3(catCoords[b.i], catCoords[b.j]);
        allActiveBonds.add(bondSetKey(u, v));
        preservedBonds.push({ u, v, rLen: len, pLen: len });
      }

      if (isSearLewis) {
        // 路易斯酸催化剂（FeBr3 / AlCl3）随离去卤素协同配位形成 [BrFeBr3]⁻，并在 TS2 后再生分离
        for (const kf of keyframes) {
          const leavePos = kf.pos[searBrLeaveTarget];
          const refPos =
            kf.xi <= 0.15 && searBrElecRef >= 0
              ? kf.pos[searBrElecRef]
              : searIpsoCRef >= 0
                ? kf.pos[searIpsoCRef]
                : rxnCenter;
          const outAxis = norm3(sub3(leavePos, refPos));
          const coordDist =
            kf.xi <= 0.05
              ? 2.65
              : kf.xi <= 0.35
                ? 2.40
                : kf.xi <= 0.65
                  ? 2.35
                  : kf.xi <= 0.85
                    ? 2.75
                    : 3.55;
          const activePos = add3(leavePos, scale3(outAxis, coordDist));
          const oriented = orientRelToAxis(outAxis);
          // 轻微把三个赤道配体向背离离去卤素方向微倾，在 [BrFeBr3]⁻ 阶段呈四面体伞状构型
          const umbrellaTilt = kf.xi >= 0.2 && kf.xi <= 0.8 ? 0.32 * Math.sin(((kf.xi - 0.15) / 0.7) * Math.PI) : 0;
          for (let li = 0; li < cat.atoms.length; li++) {
            const p =
              li === activeLocal
                ? activePos
                : add3(add3(activePos, oriented[li]), scale3(outAxis, umbrellaTilt));
            kf.pos.push(p);
          }
        }
        catalystCoordHints.push({
          catAtomIdx: baseIdx + activeLocal,
          targetAtomIdx: searBrLeaveTarget,
          isSearLewis: true,
        });
      } else {
        // 通用催化剂：停泊在反应中心无碰撞法向一侧，在 TS/INT 阶段贴近活性位配位，产物态脱离再生
        const dirCands: Vec3[] = [
          [0, 0.35, 1],
          [0, -0.35, -1],
          [0.9, 0.4, 0.25],
          [-0.9, -0.4, 0.25],
        ];
        const catDir = norm3(dirCands[catIdx % dirCands.length]);
        const oriented = orientRelToAxis(catDir);
        const nearTarget = activeHeavyIndices[0] ?? 0;
        const baseClear = Math.max(2.6, cat.radius + 1.8);
        for (const kf of keyframes) {
          const approach = Math.sin(Math.PI * kf.xi);
          const dist = baseClear + 0.85 - 0.75 * approach;
          const activePos = add3(rxnCenter, scale3(catDir, dist));
          for (let li = 0; li < cat.atoms.length; li++) {
            kf.pos.push(add3(activePos, oriented[li]));
          }
        }
        catalystCoordHints.push({
          catAtomIdx: baseIdx + activeLocal,
          targetAtomIdx: nearTarget,
          isSearLewis: false,
        });
      }
      // 同步扩展 pairs 长度，确保后续 framesXyz 输出全部原子（含催化剂）
      for (let li = 0; li < cat.atoms.length; li++) {
        pairs.push({
          symbol: cat.atoms[li].symbol,
          r: keyframes[0].pos[baseIdx + li],
          p: keyframes[keyframes.length - 1].pos[baseIdx + li],
          rOrigIdx: null,
          pOrigIdx: null,
          rMol: -1,
          pMol: -1,
        });
      }
    });
  }

  const framesXyz: string[] = [];
  const frameBondHints: FrameDynamicBondHint[][] = [];

  const rStartCoords = pairs.map((pr) => pr.r);
  const rEndCoords = pairs.map((pr) => pr.p);

  for (let f = 0; f < frameCount; f++) {
    const xi = frameCount > 1 ? f / (frameCount - 1) : 0;
    const coords = sampleKeyframeCurve(keyframes, xi);
    if (f > 0 && f < frameCount - 1) {
      relaxFrameIdppPhysics(
        coords,
        rStartCoords,
        rEndCoords,
        symbols,
        allActiveBonds,
        rigidScaffoldSet,
        xi,
        16
      );
      relaxCollisions(coords, symbols, allActiveBonds, rigidScaffoldSet);
      projectPreservedBonds(coords, preservedBonds, rigidScaffoldSet, xi);
      projectLeavingMoleculeCohesion(coords, leavingCohesionBonds, xi);
      projectPreservedBonds(coords, preservedBonds, rigidScaffoldSet, xi);
      enforceNuclearCoreFloor(coords, symbols, rigidScaffoldSet);
    }

    const hints: FrameDynamicBondHint[] = [];
    const isSearStepSplit = twoStep && archetype === 'electrophilic_aromatic';
    if (isAlkeneHxTwoStep) {
      // 烯烃 + H-X 分步虚线：TS1‡ (ξ=0.08–0.52) 显示 C_H···H 成键与 H···X 断键；TS2‡ (ξ=0.56–0.94) 显示 C_X···X 成键
      if (xi >= 0.08 && xi <= 0.52) {
        const strength = Math.sin(((xi - 0.08) / 0.44) * Math.PI);
        const dCH = dist3(coords[alkCHIdx], coords[alkHIdx]);
        if (dCH > 1.15 && dCH < 3.6 && !isBondHintOccluded(coords, symbols, alkCHIdx, alkHIdx)) {
          hints.push({ kind: 'forming', from: coords[alkCHIdx], to: coords[alkHIdx], strength });
        }
        const dHX = dist3(coords[alkHIdx], coords[alkXIdx]);
        if (dHX > 1.35 && dHX < 3.8 && !isBondHintOccluded(coords, symbols, alkHIdx, alkXIdx)) {
          hints.push({ kind: 'breaking', from: coords[alkHIdx], to: coords[alkXIdx], strength });
        }
      }
      if (xi >= 0.56 && xi <= 0.94) {
        const strength = Math.sin(((xi - 0.56) / 0.38) * Math.PI);
        const dCX = dist3(coords[alkCXIdx], coords[alkXIdx]);
        if (dCX > 1.85 && dCX < 3.9 && !isBondHintOccluded(coords, symbols, alkCXIdx, alkXIdx)) {
          hints.push({ kind: 'forming', from: coords[alkCXIdx], to: coords[alkXIdx], strength });
        }
      }
    } else if (isSearStepSplit) {
      // SEAr 分步虚线：TS1‡ (ξ≈0.10–0.52) 显示 C···E 成键与 X···X 断键；TS2‡ (ξ≈0.55–0.94) 显示 C···H 断键与 H···X 成键
      for (const [u, v] of formingBonds.slice(0, 6)) {
        const involvesH = symbols[u] === 'H' || symbols[v] === 'H';
        const winStart = involvesH ? 0.54 : 0.10;
        const winEnd = involvesH ? 0.94 : 0.54;
        if (xi >= winStart && xi <= winEnd) {
          const strength = Math.sin(((xi - winStart) / (winEnd - winStart)) * Math.PI);
          const d = dist3(coords[u], coords[v]);
          if (d > 1.05 && d < 3.9 && !isBondHintOccluded(coords, symbols, u, v)) {
            hints.push({ kind: 'forming', from: coords[u], to: coords[v], strength });
          }
        }
      }
      for (const [u, v] of breakingBonds.slice(0, 6)) {
        const involvesH = symbols[u] === 'H' || symbols[v] === 'H';
        const winStart = involvesH ? 0.54 : 0.12;
        const winEnd = involvesH ? 0.94 : 0.54;
        if (xi >= winStart && xi <= winEnd) {
          const strength = Math.sin(((xi - winStart) / (winEnd - winStart)) * Math.PI);
          const d = dist3(coords[u], coords[v]);
          if (d > 1.05 && d < 3.9 && !isBondHintOccluded(coords, symbols, u, v)) {
            hints.push({ kind: 'breaking', from: coords[u], to: coords[v], strength });
          }
        }
      }
    } else {
      if (xi >= 0.12 && xi <= 0.82) {
        const strength = Math.sin(((xi - 0.12) / 0.7) * Math.PI);
        for (const [u, v] of formingBonds.slice(0, 6)) {
          const d = dist3(coords[u], coords[v]);
          if (d > 1.25 && d < 3.9 && !isBondHintOccluded(coords, symbols, u, v)) {
            hints.push({ kind: 'forming', from: coords[u], to: coords[v], strength });
          }
        }
      }
      const bStart = twoStep ? 0.35 : 0.18;
      const bEnd = twoStep ? 0.92 : 0.85;
      if (xi >= bStart && xi <= bEnd) {
        const strength = Math.sin(((xi - bStart) / (bEnd - bStart)) * Math.PI);
        for (const [u, v] of breakingBonds.slice(0, 6)) {
          const d = dist3(coords[u], coords[v]);
          if (d > 1.25 && d < 3.9 && !isBondHintOccluded(coords, symbols, u, v)) {
            hints.push({ kind: 'breaking', from: coords[u], to: coords[v], strength });
          }
        }
      }
    }
    // 催化剂动态配位（青虚线）与脱附再生（琥珀虚线）提示
    for (const ch of catalystCoordHints) {
      const d = dist3(coords[ch.catAtomIdx], coords[ch.targetAtomIdx]);
      if (ch.isSearLewis) {
        if (xi >= 0.04 && xi <= 0.62 && d > 1.6 && d < 3.6) {
          hints.push({
            kind: 'forming',
            from: coords[ch.catAtomIdx],
            to: coords[ch.targetAtomIdx],
            strength: Math.min(1, 0.55 + 0.45 * Math.sin(((xi - 0.04) / 0.58) * Math.PI)),
          });
        } else if (xi > 0.62 && xi <= 0.94 && d > 1.6 && d < 3.9) {
          hints.push({
            kind: 'breaking',
            from: coords[ch.catAtomIdx],
            to: coords[ch.targetAtomIdx],
            strength: Math.sin(((xi - 0.62) / 0.32) * Math.PI),
          });
        }
      } else if (xi >= 0.15 && xi <= 0.85 && d > 1.6 && d < 4.2) {
        hints.push({
          kind: xi <= 0.55 ? 'forming' : 'breaking',
          from: coords[ch.catAtomIdx],
          to: coords[ch.targetAtomIdx],
          strength: Math.sin(((xi - 0.15) / 0.7) * Math.PI),
        });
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
    engineSource: 'SE3-Geometric',
  };
}

/**
 * 将 `GFN2-xTB --path` 输出的多帧 `xtbpath.xyz` 解析并升级为标准 ReactionTrajectory：
 * 对每一帧基于重原子执行相对第 0 帧的 Kabsch 去旋转平移对齐，保留原机理分步阶段并更新动态成断键虚线提示。
 */
export function parseMultiFrameXyzToTrajectory(
  multiFrameXyz: string,
  baseTraj: ReactionTrajectory,
  meta?: {
    barrierKjMol?: number | null;
    reactionEnergyKjMol?: number | null;
    fromCache?: boolean;
    engineSource?: 'GFN2-xTB --path' | 'Web-UFF/NEB';
  }
): ReactionTrajectory | null {
  const rawLines = multiFrameXyz.split(/\r?\n/);
  const parsedFrames: Array<Array<{ sym: string; pos: Vec3 }>> = [];
  let idx = 0;
  while (idx < rawLines.length) {
    const nStr = rawLines[idx].trim();
    const nAtoms = parseInt(nStr, 10);
    if (!Number.isFinite(nAtoms) || nAtoms <= 0 || idx + 1 + nAtoms >= rawLines.length) {
      idx += 1;
      continue;
    }
    const frame: Array<{ sym: string; pos: Vec3 }> = [];
    for (let k = 0; k < nAtoms; k++) {
      const parts = rawLines[idx + 2 + k]?.trim().split(/\s+/) ?? [];
      if (parts.length >= 4) {
        const x = parseFloat(parts[1]);
        const y = parseFloat(parts[2]);
        const z = parseFloat(parts[3]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          frame.push({ sym: parts[0], pos: [x, y, z] });
        }
      }
    }
    if (frame.length === nAtoms) {
      parsedFrames.push(frame);
      idx += 2 + nAtoms;
    } else {
      idx += 1;
    }
  }
  if (parsedFrames.length < 2) return null;

  const refFrame = parsedFrames[0];
  const heavyIdx = refFrame
    .map((a, i) => (a.sym !== 'H' ? i : -1))
    .filter((x) => x >= 0);
  const alignRef = (heavyIdx.length >= 3 ? heavyIdx : refFrame.map((_, i) => i)).map(
    (i) => refFrame[i].pos
  );
  const alignCols = heavyIdx.length >= 3 ? heavyIdx : refFrame.map((_, i) => i);

  const alignedFramesXyz: string[] = [];
  const alignedCoordsList: Vec3[][] = [];
  for (let f = 0; f < parsedFrames.length; f++) {
    const cur = parsedFrames[f];
    const srcPts = alignCols.map((i) => cur[i]?.pos ?? refFrame[i].pos);
    const xf = computeKabschTransform(srcPts, alignRef);
    const aligned = cur.map((a) => xf(a.pos));
    alignedCoordsList.push(aligned);
    const xi = parsedFrames.length > 1 ? f / (parsedFrames.length - 1) : 0;
    const lines = [
      String(cur.length),
      `Carbene GFN2-xTB --path Trajectory Frame ${f + 1}/${parsedFrames.length} (xi=${xi.toFixed(2)})`,
    ];
    cur.forEach((a, i) => {
      const [x, y, z] = aligned[i];
      lines.push(
        `${a.sym.padEnd(2, ' ')} ${x.toFixed(5).padStart(10, ' ')} ${y.toFixed(5).padStart(10, ' ')} ${z.toFixed(5).padStart(10, ' ')}`
      );
    });
    alignedFramesXyz.push(lines.join('\n'));
  }

  // 检测首末帧中发生变化的新成键/断裂重原子或质子对以生成每帧虚线提示
  const fStart = alignedCoordsList[0];
  const fEnd = alignedCoordsList[alignedCoordsList.length - 1];
  const formingIdxPairs: Array<[number, number]> = [];
  const breakingIdxPairs: Array<[number, number]> = [];
  const nAt = refFrame.length;
  for (let i = 0; i < nAt; i++) {
    for (let j = i + 1; j < nAt; j++) {
      const d0 = dist3(fStart[i], fStart[j]);
      const d1 = dist3(fEnd[i], fEnd[j]);
      const cut = refFrame[i].sym === 'H' || refFrame[j].sym === 'H' ? 1.3 : 1.95;
      if (d0 > cut + 0.35 && d1 <= cut) formingIdxPairs.push([i, j]);
      else if (d0 <= cut && d1 > cut + 0.35) breakingIdxPairs.push([i, j]);
    }
  }
  const frameBondHints: FrameDynamicBondHint[][] = alignedCoordsList.map((coords, f) => {
    const xi = alignedCoordsList.length > 1 ? f / (alignedCoordsList.length - 1) : 0;
    const hints: FrameDynamicBondHint[] = [];
    if (xi >= 0.1 && xi <= 0.85) {
      const str = Math.sin(((xi - 0.1) / 0.75) * Math.PI);
      for (const [u, v] of formingIdxPairs.slice(0, 6)) {
        const d = dist3(coords[u], coords[v]);
        if (d > 1.25 && d < 4.5) hints.push({ kind: 'forming', from: coords[u], to: coords[v], strength: str });
      }
    }
    if (xi >= 0.18 && xi <= 0.92) {
      const str = Math.sin(((xi - 0.18) / 0.74) * Math.PI);
      for (const [u, v] of breakingIdxPairs.slice(0, 6)) {
        const d = dist3(coords[u], coords[v]);
        if (d > 1.25 && d < 4.8) hints.push({ kind: 'breaking', from: coords[u], to: coords[v], strength: str });
      }
    }
    return hints;
  });

  return {
    ...baseTraj,
    framesXyz: alignedFramesXyz,
    multiFrameXyz: alignedFramesXyz.join('\n'),
    frameCount: alignedFramesXyz.length,
    atomCount: nAt,
    frameBondHints,
    engineSource: meta?.engineSource ?? 'GFN2-xTB --path',
    fromCache: meta?.fromCache,
    barrierKjMol: meta?.barrierKjMol ?? baseTraj.barrierKjMol,
    reactionEnergyKjMol: meta?.reactionEnergyKjMol ?? baseTraj.reactionEnergyKjMol,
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
