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
  const atoms = centerAtoms(rawAtoms);
  const bonds = parseSdfBonds3D(sdf);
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
function applyMat3Vec(m: number[][], v: Vec3): Vec3 {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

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
  if (n === 2) {
    const R = rotationFromTwoVectors(sub3(srcPoints[1], srcPoints[0]), sub3(dstPoints[1], dstPoints[0]));
    return (p) => add3(applyMat3Vec(R, sub3(p, cSrc)), cDst);
  }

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
  const [qw, qx, qy, qz] = maxEigenvector4x4Symmetric(N);
  const R = [
    [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qw * qz), 2 * (qx * qz + qw * qy)],
    [2 * (qx * qy + qw * qz), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qw * qx)],
    [2 * (qx * qz - qw * qy), 2 * (qy * qz + qw * qx), 1 - 2 * (qx * qx + qy * qy)],
  ];
  return (p) => add3(applyMat3Vec(R, sub3(p, cSrc)), cDst);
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

/** 三次 Catmull-Rom 样条插值（支持多关键帧平滑弧线运动） */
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
  const k0 = Math.max(0, seg - 1);
  const k1 = seg;
  const k2 = Math.min(n - 1, seg + 1);
  const k3 = Math.min(n - 1, seg + 2);
  const span = keyframes[k2].xi - keyframes[k1].xi || 1;
  const t = Math.max(0, Math.min(1, (xi - keyframes[k1].xi) / span));
  const count = keyframes[0].pos.length;
  const out: Vec3[] = new Array(count);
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

/** 轻量短程非键排斥弛豫，仅作用于反应动态组之间，保护刚性共享骨架不变形 */
function relaxCollisions(
  coords: Vec3[],
  symbols: string[],
  bondedSet: Set<string>,
  rigidScaffoldSet: Set<number>
): void {
  const n = coords.length;
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (bondedSet.has(bondSetKey(i, j))) continue;
        if (rigidScaffoldSet.has(i) && rigidScaffoldSet.has(j)) continue;
        const dx = coords[j][0] - coords[i][0];
        const dy = coords[j][1] - coords[i][1];
        const dz = coords[j][2] - coords[i][2];
        const d = Math.hypot(dx, dy, dz);
        const minDist = symbols[i] === 'H' || symbols[j] === 'H' ? 0.92 : 1.35;
        if (d > 1e-4 && d < minDist) {
          const push = minDist - d;
          const ux = dx / d;
          const uy = dy / d;
          const uz = dz / d;
          const wi = rigidScaffoldSet.has(i) ? 0.08 : 0.45;
          const wj = rigidScaffoldSet.has(j) ? 0.08 : 0.45;
          const wSum = wi + wj || 1;
          const si = (push * 0.45 * wi) / wSum;
          const sj = (push * 0.45 * wj) / wSum;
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
  for (let iter = 0; iter < 4; iter++) {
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

export interface MultiComponentTrajectoryOptions {
  reactants: Array<{ sdf: string; title: string }>;
  products: Array<{ sdf: string; title: string }>;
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
  const frameCount = opts.frameCount ?? 41;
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

      if (archetype === 'electrophilic_aromatic' && anchorTargetAnchors.length > 0) {
        // 找到最近的主环碳计算局部 π-面法向量，让亲电试剂略从上方 π 轨道角度逼近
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
          retreatDir = norm3(add3(scale3(retreatDir, 0.8), scale3(ringN, 0.65)));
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

    let alignedLeaving = pm.atoms.map((a) => [a.x, a.y, a.z] as Vec3);
    let outDir: Vec3;
    if (originSrc.length > 0) {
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

  // 2) 未配对的残余重原子
  for (let i = 0; i < rAll.list.length; i++) {
    const ra = rAll.list[i];
    if (ra.symbol === 'H' || rFullToPFull.has(i)) continue;
    const dVec = norm3(ra.pos);
    pairs.push({
      symbol: ra.symbol,
      r: ra.pos,
      p: add3(ra.pos, scale3(dVec, 3.0)),
      rOrigIdx: i,
      pOrigIdx: null,
      rMol: ra.molIdx,
      pMol: -1,
    });
  }
  for (let j = 0; j < pAll.list.length; j++) {
    const pa = pAll.list[j];
    if (pa.symbol === 'H' || usedPFull.has(j)) continue;
    const dVec = norm3(pa.pos);
    pairs.push({
      symbol: pa.symbol,
      r: add3(pa.pos, scale3(dVec, 3.0)),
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

    const hCands: Array<{ rOrig: number; pOrig: number; d: number }> = [];
    for (const rh of rHs) {
      const rOrig = rAll.lookup.get(`${rm.mIdx}:${rh}`)!;
      for (const ph of pHs) {
        const pOrig = pAll.lookup.get(`${pm.mIdx}:${ph}`)!;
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

  const twoStep =
    opts.mechanismPlan?.hasIntermediate ??
    (archetype !== 'sn2' && archetype !== 'e2' && archetype !== 'pericyclic' && archetype !== 'acid_base');

  const lerpArc = (idx: number, frac: number, arcLift: number): Vec3 => {
    const { r, p } = pairs[idx];
    const dx = p[0] - r[0];
    const dy = p[1] - r[1];
    const dz = p[2] - r[2];
    const dist = Math.hypot(dx, dy, dz);
    if (rigidScaffoldSet.has(idx) || arcLift === 0 || dist < 0.35) {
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
  const symbols = pairs.map((pr) => pr.symbol);

  if (twoStep) {
    keyframes.push({ xi: 0.0, pos: pairs.map((pr) => [...pr.r] as Vec3) });
    keyframes.push({
      xi: 0.28,
      pos: pairs.map((pr, idx) => {
        if (rigidScaffoldSet.has(idx)) {
          const base = lerpArc(idx, 0.28, 0);
          const bump = whelandBumpByIdx.get(idx);
          return bump ? add3(base, scale3(bump, 0.5)) : base;
        }
        const isFormingOnly = formingAtomSet.has(idx) && !breakingAtomSet.has(idx);
        const isBreakingOnly = breakingAtomSet.has(idx) && !formingAtomSet.has(idx);
        const isTransfer = pr.rMol !== pr.pMol && pr.rMol >= 0 && pr.pMol >= 0;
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
      pos: pairs.map((pr, idx) => {
        if (rigidScaffoldSet.has(idx)) {
          const base = lerpArc(idx, 0.55, 0);
          const bump = whelandBumpByIdx.get(idx);
          return bump ? add3(base, bump) : base;
        }
        const isFormingOnly = formingAtomSet.has(idx) && !breakingAtomSet.has(idx);
        const isBreakingOnly = breakingAtomSet.has(idx) && !formingAtomSet.has(idx);
        const isTransfer = pr.rMol !== pr.pMol && pr.rMol >= 0 && pr.pMol >= 0;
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
        if (rigidScaffoldSet.has(idx)) {
          const base = lerpArc(idx, 0.78, 0);
          const bump = whelandBumpByIdx.get(idx);
          return bump ? add3(base, scale3(bump, 0.35)) : base;
        }
        const isBreakingOnly = breakingAtomSet.has(idx) && !formingAtomSet.has(idx);
        return isBreakingOnly ? lerpArc(idx, 0.72, 0.55) : lerpArc(idx, 0.86, 0.15);
      }),
    });
    keyframes.push({ xi: 1.0, pos: pairs.map((pr) => [...pr.p] as Vec3) });
  } else {
    keyframes.push({ xi: 0.0, pos: pairs.map((pr) => [...pr.r] as Vec3) });
    keyframes.push({
      xi: 0.5,
      pos: pairs.map((_, idx) => {
        const lift = rigidScaffoldSet.has(idx) ? 0 : archetype === 'sn2' ? 0.25 : 0.55;
        return lerpArc(idx, 0.5, lift);
      }),
    });
    keyframes.push({ xi: 1.0, pos: pairs.map((pr) => [...pr.p] as Vec3) });
  }

  const framesXyz: string[] = [];
  const frameBondHints: FrameDynamicBondHint[][] = [];

  for (let f = 0; f < frameCount; f++) {
    const xi = frameCount > 1 ? f / (frameCount - 1) : 0;
    const coords = sampleKeyframeCurve(keyframes, xi);
    if (f > 0 && f < frameCount - 1) {
      relaxCollisions(coords, symbols, allActiveBonds, rigidScaffoldSet);
      projectPreservedBonds(coords, preservedBonds, rigidScaffoldSet, xi);
    }

    const hints: FrameDynamicBondHint[] = [];
    if (xi >= 0.12 && xi <= 0.82) {
      const strength = Math.sin(((xi - 0.12) / 0.7) * Math.PI);
      for (const [u, v] of formingBonds.slice(0, 6)) {
        const d = dist3(coords[u], coords[v]);
        if (d > 1.25 && d < 4.5) {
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
        if (d > 1.25 && d < 4.8) {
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
