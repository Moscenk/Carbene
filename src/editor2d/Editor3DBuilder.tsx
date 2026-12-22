import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as $3Dmol from '3dmol';
import {
  AlertTriangle,
  Atom,
  Box,
  Check,
  CheckCircle2,
  Eraser,
  Eye,
  EyeOff,
  Hand,
  LayoutGrid,
  Link2,
  Loader2,
  Maximize2,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  RefreshCw,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { exportV2000Molfile } from '../kernel/dagAndExport';
import { parseMolfileV2000 } from '../kernel/kernelBridge';
import { computeSummary, elementByNum } from '../kernel/localKernel';
import type { AtomNode, BondEdge, ChemGraph } from '../kernel/types';
import { molfileTo3DSdfWorker } from '../services/oclWorkerClient';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { resolveTheme } from '../theme/themes';
import { BOND_LEN } from './geometry';

try {
  ($3Dmol as unknown as { setSyncSurface?: (v: boolean) => void }).setSyncSurface?.(true);
} catch {
  // ignore
}

type Builder3DMode = 'grow' | 'bond' | 'element' | 'delete';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Template3DDef {
  id: string;
  name: string;
  subtitle: string;
  atoms: Array<{ z: number; pos3: [number, number, number]; charge?: number }>;
  bonds: Array<[number, number, 1 | 2 | 3]>;
}

const STANDARD_BOND_ANGSTROM: Record<number, number> = {
  1: 1.54,
  2: 1.34,
  3: 1.2,
};

const QUICK_ELEMENTS_3D: Array<{ z: number; symbol: string; name: string }> = [
  { z: 6, symbol: 'C', name: '碳' },
  { z: 1, symbol: 'H', name: '氢' },
  { z: 7, symbol: 'N', name: '氮' },
  { z: 8, symbol: 'O', name: '氧' },
  { z: 16, symbol: 'S', name: '硫' },
  { z: 15, symbol: 'P', name: '磷' },
  { z: 9, symbol: 'F', name: '氟' },
  { z: 17, symbol: 'Cl', name: '氯' },
  { z: 35, symbol: 'Br', name: '溴' },
  { z: 53, symbol: 'I', name: '碘' },
  { z: 5, symbol: 'B', name: '硼' },
  { z: 14, symbol: 'Si', name: '硅' },
  { z: 11, symbol: 'Na', name: '钠' },
  { z: 19, symbol: 'K', name: '钾' },
  { z: 12, symbol: 'Mg', name: '镁' },
  { z: 26, symbol: 'Fe', name: '铁' },
  { z: 29, symbol: 'Cu', name: '铜' },
  { z: 78, symbol: 'Pt', name: '铂' },
];

/** 经典立体起始模板（内置精确 3D 坐标，可直接点击生长/成桥/验证） */
const TEMPLATES_3D: Template3DDef[] = [
  {
    id: 'tetra_c',
    name: '正四面体 C(C)₄',
    subtitle: 'sp³ 中心 (109.5°)',
    atoms: [
      { z: 6, pos3: [0, 0, 0] },
      { z: 6, pos3: [0.89, 0.89, 0.89] },
      { z: 6, pos3: [0.89, -0.89, -0.89] },
      { z: 6, pos3: [-0.89, 0.89, -0.89] },
      { z: 6, pos3: [-0.89, -0.89, 0.89] },
    ],
    bonds: [
      [0, 1, 1],
      [0, 2, 1],
      [0, 3, 1],
      [0, 4, 1],
    ],
  },
  {
    id: 'chair_c6',
    name: '椅式环己烷',
    subtitle: 'a/e 键清晰立体构象',
    atoms: [
      { z: 6, pos3: [1.26, 0.73, 0.25] },
      { z: 6, pos3: [0.0, 1.45, -0.25] },
      { z: 6, pos3: [-1.26, 0.73, 0.25] },
      { z: 6, pos3: [-1.26, -0.73, -0.25] },
      { z: 6, pos3: [0.0, -1.45, 0.25] },
      { z: 6, pos3: [1.26, -0.73, -0.25] },
    ],
    bonds: [
      [0, 1, 1],
      [1, 2, 1],
      [2, 3, 1],
      [3, 4, 1],
      [4, 5, 1],
      [5, 0, 1],
    ],
  },
  {
    id: 'prismane',
    name: '棱柱烷 (C₆H₆)',
    subtitle: 'D₃h 三棱柱笼状',
    atoms: [
      { z: 6, pos3: [0.0, 0.89, 0.77] },
      { z: 6, pos3: [-0.77, -0.445, 0.77] },
      { z: 6, pos3: [0.77, -0.445, 0.77] },
      { z: 6, pos3: [0.0, 0.89, -0.77] },
      { z: 6, pos3: [-0.77, -0.445, -0.77] },
      { z: 6, pos3: [0.77, -0.445, -0.77] },
    ],
    bonds: [
      [0, 1, 1],
      [1, 2, 1],
      [2, 0, 1],
      [3, 4, 1],
      [4, 5, 1],
      [5, 3, 1],
      [0, 3, 1],
      [1, 4, 1],
      [2, 5, 1],
    ],
  },
  {
    id: 'cubane',
    name: '立方烷 (C₈H₈)',
    subtitle: 'O_h 立方体张力笼',
    atoms: [
      { z: 6, pos3: [-0.78, -0.78, -0.78] },
      { z: 6, pos3: [0.78, -0.78, -0.78] },
      { z: 6, pos3: [0.78, 0.78, -0.78] },
      { z: 6, pos3: [-0.78, 0.78, -0.78] },
      { z: 6, pos3: [-0.78, -0.78, 0.78] },
      { z: 6, pos3: [0.78, -0.78, 0.78] },
      { z: 6, pos3: [0.78, 0.78, 0.78] },
      { z: 6, pos3: [-0.78, 0.78, 0.78] },
    ],
    bonds: [
      [0, 1, 1],
      [1, 2, 1],
      [2, 3, 1],
      [3, 0, 1],
      [4, 5, 1],
      [5, 6, 1],
      [6, 7, 1],
      [7, 4, 1],
      [0, 4, 1],
      [1, 5, 1],
      [2, 6, 1],
      [3, 7, 1],
    ],
  },
  {
    id: 'norbornane',
    name: '降冰片烷 (C₇H₁₂)',
    subtitle: '双环[2.2.1]庚烷桥环',
    atoms: [
      { z: 6, pos3: [-1.12, 0.0, 0.1] },
      { z: 6, pos3: [-0.77, 1.18, -0.78] },
      { z: 6, pos3: [0.77, 1.18, -0.78] },
      { z: 6, pos3: [1.12, 0.0, 0.1] },
      { z: 6, pos3: [0.77, -1.18, -0.78] },
      { z: 6, pos3: [-0.77, -1.18, -0.78] },
      { z: 6, pos3: [0.0, 0.0, 1.12] },
    ],
    bonds: [
      [0, 1, 1],
      [1, 2, 1],
      [2, 3, 1],
      [3, 4, 1],
      [4, 5, 1],
      [5, 0, 1],
      [0, 6, 1],
      [3, 6, 1],
    ],
  },
  {
    id: 'adamantane',
    name: '金刚烷 (C₁₀H₁₆)',
    subtitle: 'T_d 金刚石晶格单元',
    atoms: [
      { z: 6, pos3: [0.89, 0.89, 0.89] },
      { z: 6, pos3: [0.89, -0.89, -0.89] },
      { z: 6, pos3: [-0.89, 0.89, -0.89] },
      { z: 6, pos3: [-0.89, -0.89, 0.89] },
      { z: 6, pos3: [1.78, 0.0, 0.0] },
      { z: 6, pos3: [-1.78, 0.0, 0.0] },
      { z: 6, pos3: [0.0, 1.78, 0.0] },
      { z: 6, pos3: [0.0, -1.78, 0.0] },
      { z: 6, pos3: [0.0, 0.0, 1.78] },
      { z: 6, pos3: [0.0, 0.0, -1.78] },
    ],
    bonds: [
      [0, 4, 1],
      [0, 6, 1],
      [0, 8, 1],
      [1, 4, 1],
      [1, 7, 1],
      [1, 9, 1],
      [2, 5, 1],
      [2, 6, 1],
      [2, 9, 1],
      [3, 5, 1],
      [3, 7, 1],
      [3, 8, 1],
    ],
  },
  {
    id: 'benzene',
    name: '苯环 (C₆H₆)',
    subtitle: '平面共轭六元环',
    atoms: Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3;
      return { z: 6, pos3: [1.39 * Math.cos(a), 1.39 * Math.sin(a), 0] as [number, number, number] };
    }),
    bonds: [
      [0, 1, 2],
      [1, 2, 1],
      [2, 3, 2],
      [3, 4, 1],
      [4, 5, 2],
      [5, 0, 1],
    ],
  },
  {
    id: 'octahedral_fe',
    name: '八面体配合物 [FeN₆]',
    subtitle: 'O_h 过渡金属配位中心',
    atoms: [
      { z: 26, pos3: [0, 0, 0] },
      { z: 7, pos3: [2.0, 0, 0] },
      { z: 7, pos3: [-2.0, 0, 0] },
      { z: 7, pos3: [0, 2.0, 0] },
      { z: 7, pos3: [0, -2.0, 0] },
      { z: 7, pos3: [0, 0, 2.0] },
      { z: 7, pos3: [0, 0, -2.0] },
    ],
    bonds: [
      [0, 1, 1],
      [0, 2, 1],
      [0, 3, 1],
      [0, 4, 1],
      [0, 5, 1],
      [0, 6, 1],
    ],
  },
];

function vSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function vScale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function vLen(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

function vNorm(a: Vec3): Vec3 {
  const l = vLen(a);
  if (l < 1e-6) return { x: 1, y: 0, z: 0 };
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

function vCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** 为整个分子构造坐标系一致的 3D 位置表（避免 2D 新增原子缺少 pos_3d 时与旧 3D 坐标错位产生超长畸变键） */
function buildConsistentPos3Map(atoms: AtomNode[]): Map<number, Vec3> {
  const map = new Map<number, Vec3>();
  if (atoms.length === 0) return map;
  const allHave3d = atoms.every(
    (a) => a.pos_3d && a.pos_3d.length === 3 && a.pos_3d.every((n) => Number.isFinite(n))
  );
  if (allHave3d) {
    for (const a of atoms) {
      map.set(a.id, { x: a.pos_3d![0], y: a.pos_3d![1], z: a.pos_3d![2] });
    }
    return map;
  }
  const cx = atoms.reduce((s, a) => s + (a.pos_2d?.[0] ?? 0), 0) / atoms.length;
  const cy = atoms.reduce((s, a) => s + (a.pos_2d?.[1] ?? 0), 0) / atoms.length;
  const scale = 1.54 / BOND_LEN;
  for (const a of atoms) {
    const px = (a.pos_2d?.[0] ?? 0) - cx;
    const py = (a.pos_2d?.[1] ?? 0) - cy;
    map.set(a.id, { x: px * scale, y: -py * scale, z: 0 });
  }
  return map;
}

function getAtomPos3(atom: AtomNode): Vec3 {
  if (atom.pos_3d && atom.pos_3d.length === 3 && atom.pos_3d.every((n) => Number.isFinite(n))) {
    return { x: atom.pos_3d[0], y: atom.pos_3d[1], z: atom.pos_3d[2] };
  }
  const px = atom.pos_2d?.[0] ?? 0;
  const py = atom.pos_2d?.[1] ?? 0;
  const scale = 1.54 / BOND_LEN;
  return { x: px * scale, y: -py * scale, z: 0 };
}

/** 计算新生长原子的最佳 VSEPR 3D 方向（109.5° 四面体 / 120° 平面三角 / 避开已有邻原子） */
function computeBestVseprDirection(
  center: Vec3,
  neighborDirs: Vec3[],
  allAtomPositions: Vec3[],
  bondLen: number
): Vec3 {
  const unitDirs = neighborDirs.map(vNorm);
  const candidates: Vec3[] = [];

  if (unitDirs.length === 0) {
    candidates.push({ x: 1, y: 0, z: 0 });
  } else if (unitDirs.length === 1) {
    const d0 = unitDirs[0];
    const ref = Math.abs(d0.z) < 0.85 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
    const u = vNorm(vCross(d0, ref));
    const v = vNorm(vCross(d0, u));
    // 109.47° 四面体锥面上采样 6 个方向
    const cosT = -1 / 3;
    const sinT = Math.sqrt(8 / 9);
    for (let k = 0; k < 6; k++) {
      const phi = (k * Math.PI) / 3;
      candidates.push(
        vNorm(
          vAdd(
            vScale(d0, cosT),
            vScale(vAdd(vScale(u, Math.cos(phi)), vScale(v, Math.sin(phi))), sinT)
          )
        )
      );
    }
  } else if (unitDirs.length === 2) {
    const bis = vNorm(vAdd(unitDirs[0], unitDirs[1]));
    const negBis = vScale(bis, -1);
    const planeN = vCross(unitDirs[0], unitDirs[1]);
    if (vLen(planeN) > 1e-3) {
      const n = vNorm(planeN);
      // 两个四面体出平面方向（各偏转 ±54.7°）+ 一个平面内 120° 方向
      const c = Math.cos((54.735 * Math.PI) / 180);
      const s = Math.sin((54.735 * Math.PI) / 180);
      candidates.push(vNorm(vAdd(vScale(negBis, c), vScale(n, s))));
      candidates.push(vNorm(vAdd(vScale(negBis, c), vScale(n, -s))));
      candidates.push(negBis);
    } else {
      const ref = Math.abs(unitDirs[0].z) < 0.85 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
      candidates.push(vNorm(vCross(unitDirs[0], ref)));
    }
  } else {
    // 3 个或更多邻原子：取所有邻原子单位向量之和的反方向（四面体第 4 键或五配位轴向）
    let sum: Vec3 = { x: 0, y: 0, z: 0 };
    for (const d of unitDirs) sum = vAdd(sum, d);
    if (vLen(sum) > 1e-3) {
      candidates.push(vNorm(vScale(sum, -1)));
    }
    // 再补充斐波那契球面采样兜底（如八面体/高配位空位）
    const nPts = 24;
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < nPts; i++) {
      const y = 1 - (i / (nPts - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;
      candidates.push({ x: Math.cos(theta) * r, y, z: Math.sin(theta) * r });
    }
  }

  let best = candidates[0] ?? { x: 1, y: 0, z: 0 };
  let bestScore = -Infinity;
  for (const cand of candidates) {
    const pos = vAdd(center, vScale(cand, bondLen));
    let minNeighborAngle = Math.PI;
    for (const d of unitDirs) {
      const ang = Math.acos(Math.max(-1, Math.min(1, vDot(cand, d))));
      if (ang < minNeighborAngle) minNeighborAngle = ang;
    }
    let minOtherDist = 99;
    for (const p of allAtomPositions) {
      const d = vLen(vSub(pos, p));
      if (d > 1e-3 && d < minOtherDist) minOtherDist = d;
    }
    const score = minNeighborAngle * 2.0 + Math.min(minOtherDist, 3.0);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/** 将 3D 坐标按轻微斜轴测视角投影回干净的 2D 画布坐标 */
function project3DTo2D(atoms: AtomNode[]): AtomNode[] {
  if (atoms.length === 0) return atoms;
  const pts = atoms.map(getAtomPos3);
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p.z, 0) / pts.length;

  // 斜轴测旋转（yaw 22°, pitch 18°）避免立方烷/棱柱烷正视图重合
  const yaw = (22 * Math.PI) / 180;
  const pitch = (18 * Math.PI) / 180;
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cpitch = Math.cos(pitch);
  const spitch = Math.sin(pitch);

  const scale = BOND_LEN / 1.54;
  return atoms.map((a, idx) => {
    const p = pts[idx];
    const x0 = p.x - cx;
    const y0 = p.y - cy;
    const z0 = p.z - cz;
    const x1 = x0 * cyaw + z0 * syaw;
    const z1 = -x0 * syaw + z0 * cyaw;
    const y2 = y0 * cpitch - z1 * spitch;
    return {
      ...a,
      pos_3d: [Number(p.x.toFixed(4)), Number(p.y.toFixed(4)), Number(p.z.toFixed(4))],
      pos_2d: [Number((x1 * scale).toFixed(2)), Number((-y2 * scale).toFixed(2))],
    };
  });
}

const XH_BOND_ANGSTROM: Record<number, number> = {
  5: 1.19,
  6: 1.09,
  7: 1.01,
  8: 0.96,
  9: 0.92,
  14: 1.48,
  15: 1.42,
  16: 1.34,
  17: 1.27,
  35: 1.41,
  53: 1.61,
};

function computeImplicitHFor3D(atom: AtomNode, bondOrderSum: number): number {
  const z = atom.atomic_num;
  const q = atom.formal_charge || 0;
  const rad = atom.radical_electrons || 0;
  let targetValence = 0;
  if (z === 1) targetValence = q === 0 ? 1 : 0;
  else if (z === 5) targetValence = q < 0 ? 4 : 3;
  else if (z === 6) targetValence = Math.max(0, 4 - Math.abs(q));
  else if (z === 7) targetValence = q > 0 ? 4 : q < 0 ? 2 : 3;
  else if (z === 8) targetValence = q > 0 ? 3 : q < 0 ? 1 : 2;
  else if (z === 9 || z === 17 || z === 35 || z === 53) targetValence = q === 0 ? 1 : 0;
  else if (z === 14) targetValence = Math.max(0, 4 - Math.abs(q));
  else if (z === 15) targetValence = q > 0 ? 4 : bondOrderSum > 3 ? 5 : 3;
  else if (z === 16) targetValence = q < 0 ? 1 : bondOrderSum > 4 ? 6 : bondOrderSum > 2 ? 4 : 2;
  else return 0;
  return Math.max(0, Math.round(targetValence - bondOrderSum - rad));
}

/** 构造带有精确 3D 坐标的 V2000 Molfile 供 3Dmol.js 渲染（默认附带隐式氢原子，避免隐藏价态误导） */
function build3DMolfileFromGraph(graph: ChemGraph, includeImplicitH = true): string {
  const baseAtoms = graph.atoms;
  const baseBonds = graph.bonds;
  const idToIdx = new Map<number, number>();
  baseAtoms.forEach((a, i) => idToIdx.set(a.id, i + 1));
  const pos3Map = buildConsistentPos3Map(baseAtoms);

  const molAtoms: Array<{ sym: string; p: Vec3; charge: number }> = baseAtoms.map((a) => ({
    sym: elementByNum(a.atomic_num)?.symbol ?? 'C',
    p: pos3Map.get(a.id) ?? getAtomPos3(a),
    charge: a.formal_charge || 0,
  }));
  const molBonds: Array<{ i1: number; i2: number; order: number }> = [];
  for (const b of baseBonds) {
    const i1 = idToIdx.get(b.from);
    const i2 = idToIdx.get(b.to);
    if (!i1 || !i2) continue;
    const order = b.is_aromatic ? 4 : b.order === 2 ? 2 : b.order === 3 ? 3 : 1;
    molBonds.push({ i1, i2, order });
  }

  if (includeImplicitH) {
    const allPos: Vec3[] = molAtoms.map((a) => a.p);
    for (let idx = 0; idx < baseAtoms.length; idx++) {
      const a = baseAtoms[idx];
      let bondSum = 0;
      const neighborDirs: Vec3[] = [];
      const center = molAtoms[idx].p;
      for (const b of baseBonds) {
        if (b.from === a.id || b.to === a.id) {
          bondSum += b.is_aromatic ? 1.5 : b.order || 1;
          const otherId = b.from === a.id ? b.to : b.from;
          const otherIdx = idToIdx.get(otherId);
          if (otherIdx) {
            neighborDirs.push(vSub(molAtoms[otherIdx - 1].p, center));
          }
        }
      }
      const hCount = computeImplicitHFor3D(a, bondSum);
      if (hCount <= 0) continue;
      const hLen = XH_BOND_ANGSTROM[a.atomic_num] ?? 1.09;
      for (let h = 0; h < hCount; h++) {
        const dir = computeBestVseprDirection(center, neighborDirs, allPos, hLen);
        const hPos = vAdd(center, vScale(dir, hLen));
        neighborDirs.push(vSub(hPos, center));
        allPos.push(hPos);
        molAtoms.push({ sym: 'H', p: hPos, charge: 0 });
        molBonds.push({ i1: idx + 1, i2: molAtoms.length, order: 1 });
      }
    }
  }

  const lines: string[] = [
    'Carbene3DBuilder',
    '  Carbene   3D',
    '',
    `${String(molAtoms.length).padStart(3, ' ')}${String(molBonds.length).padStart(3, ' ')}  0  0  0  0  0  0  0  0999 V2000`,
  ];

  for (const a of molAtoms) {
    const sym = a.sym.padEnd(3, ' ');
    lines.push(
      `${a.p.x.toFixed(4).padStart(10, ' ')}${a.p.y.toFixed(4).padStart(10, ' ')}${a.p.z.toFixed(4).padStart(10, ' ')} ${sym} 0  0  0  0  0  0  0  0  0  0  0  0`
    );
  }

  for (const b of molBonds) {
    lines.push(`${String(b.i1).padStart(3, ' ')}${String(b.i2).padStart(3, ' ')}${String(b.order).padStart(3, ' ')}  0  0  0  0`);
  }

  const charged = molAtoms
    .map((a, idx) => ({ idx: idx + 1, q: a.charge }))
    .filter((item) => item.q !== 0);
  if (charged.length > 0) {
    const chunk = charged.slice(0, 8);
    lines.push(
      `M  CHG${String(chunk.length).padStart(3, ' ')}` +
        chunk.map((c) => `${String(c.idx).padStart(4, ' ')}${String(c.q).padStart(4, ' ')}`).join('')
    );
  }
  lines.push('M  END');
  return lines.join('\n');
}

interface GeometryAudit {
  badBonds: number;
  stericClashes: number;
  has3DDepth: boolean;
}

/** 实时 3D 几何内核校验：检测异常键长与非键空间碰撞 */
function audit3DGeometry(graph: ChemGraph): GeometryAudit {
  if (graph.atoms.length < 2) {
    return { badBonds: 0, stericClashes: 0, has3DDepth: false };
  }
  const posMap = buildConsistentPos3Map(graph.atoms);
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const a of graph.atoms) {
    const p = posMap.get(a.id) ?? getAtomPos3(a);
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }

  const bonded = new Set<string>();
  let badBonds = 0;
  for (const b of graph.bonds) {
    const key = b.from < b.to ? `${b.from}-${b.to}` : `${b.to}-${b.from}`;
    bonded.add(key);
    const p1 = posMap.get(b.from);
    const p2 = posMap.get(b.to);
    if (!p1 || !p2) continue;
    const d = vLen(vSub(p1, p2));
    if (d < 0.85 || d > 2.65) badBonds += 1;
  }

  let stericClashes = 0;
  for (let i = 0; i < graph.atoms.length; i++) {
    for (let j = i + 1; j < graph.atoms.length; j++) {
      const a = graph.atoms[i];
      const b = graph.atoms[j];
      const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
      if (bonded.has(key)) continue;
      const p1 = posMap.get(a.id)!;
      const p2 = posMap.get(b.id)!;
      if (vLen(vSub(p1, p2)) < 1.05) stericClashes += 1;
    }
  }

  return {
    badBonds,
    stericClashes,
    has3DDepth: maxZ - minZ > 0.15,
  };
}

function nextAtomId(atoms: AtomNode[]): number {
  return atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
}

function nextBondId(bonds: BondEdge[]): number {
  return bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;
}

export const Editor3DBuilder: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const closeNodeEditor = useWorkspaceStore((s) => s.closeNodeEditor);
  const setEditorViewMode = useWorkspaceStore((s) => s.setEditorViewMode);
  const commitActiveGraphEdit = useWorkspaceStore((s) => s.commitActiveGraphEdit);
  const activeElement = useWorkspaceStore((s) => s.activeElement);
  const setActiveElement = useWorkspaceStore((s) => s.setActiveElement);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const canUndo = useWorkspaceStore((s) => s.undoStack.length > 0);
  const canRedo = useWorkspaceStore((s) => s.redoStack.length > 0);
  const themeId = useWorkspaceStore((s) => s.themeId);
  const customColors = useWorkspaceStore((s) => s.customColors);

  const activeNode = doc.nodes.find((n) => n.id === editingNodeId) || doc.nodes[0];
  const graph = activeNode?.graph;

  const [mode, setMode] = useState<Builder3DMode>('grow');
  const [viewOnlyMode, setViewOnlyMode] = useState<boolean>(false);
  const [zoomPct3D, setZoomPct3D] = useState<number>(100);
  const selectedZ = activeElement;
  const setSelectedZ = setActiveElement;
  const [bondOrder, setBondOrder] = useState<1 | 2 | 3>(1);
  const [selectedAtomId, setSelectedAtomId] = useState<number | null>(null);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showImplicitH, setShowImplicitH] = useState<boolean>(true);
  const [showTemplatesPopover, setShowTemplatesPopover] = useState<boolean>(false);
  const [isRelaxing, setIsRelaxing] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<$3Dmol.GLViewer | null>(null);
  const hasAutoZoomedRef = useRef<string | null>(null);
  const stateRef = useRef({ mode, viewOnlyMode, selectedZ, bondOrder, selectedAtomId, graph });
  stateRef.current = { mode, viewOnlyMode, selectedZ, bondOrder, selectedAtomId, graph };

  const activeTheme = useMemo(() => resolveTheme(themeId, customColors), [themeId, customColors]);
  const isDarkTheme = activeTheme.isDark;
  const viewerBg = activeTheme.viewer3dBg;

  const summary = useMemo(() => (graph ? computeSummary(graph) : null), [graph]);
  const audit = useMemo(
    () => (graph ? audit3DGeometry(graph) : { badBonds: 0, stericClashes: 0, has3DDepth: false }),
    [graph]
  );

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  /** 加载立体起始模板 */
  const applyTemplate3D = useCallback(
    (tpl: Template3DDef) => {
      if (!graph) return;
      const newAtoms: AtomNode[] = tpl.atoms.map((a, idx) => ({
        id: idx + 1,
        atomic_num: a.z,
        formal_charge: a.charge ?? 0,
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: 0,
        pos_2d: [0, 0],
        pos_3d: [...a.pos3] as [number, number, number],
      }));
      const projected = project3DTo2D(newAtoms);
      const newBonds: BondEdge[] = tpl.bonds.map(([u, v, order], idx) => ({
        id: idx + 1,
        from: u + 1,
        to: v + 1,
        order,
        stereo: 'None',
      }));
      setSelectedAtomId(null);
      hasAutoZoomedRef.current = null;
      commitActiveGraphEdit((draft) => {
        draft.atoms = projected;
        draft.bonds = newBonds;
      });
      flashNotice(`已载入 3D 模板：${tpl.name}`);
    },
    [graph, commitActiveGraphEdit, flashNotice]
  );

  /** 空白画布时一键放置首个中心原子 */
  const placeSeedAtom = useCallback(() => {
    if (!graph) return;
    const atom: AtomNode = {
      id: 1,
      atomic_num: selectedZ,
      formal_charge: 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: 0,
      pos_2d: [0, 0],
      pos_3d: [0, 0, 0],
    };
    setSelectedAtomId(1);
    hasAutoZoomedRef.current = null;
    commitActiveGraphEdit((draft) => {
      draft.atoms = [atom];
      draft.bonds = [];
    });
    flashNotice(`已放置起始原子 ${elementByNum(selectedZ)?.symbol ?? 'C'}，继续点击它即可按 VSEPR 立体生长`);
  }, [graph, selectedZ, commitActiveGraphEdit, flashNotice]);

  /** 3Dmol 点击原子回调：支持生长 / 两点成键成桥 / 替换元素 / 删除原子 */
  const handleAtomClick3D = useCallback(
    (atomIndex: number) => {
      const { mode: curMode, viewOnlyMode: isViewOnly, selectedZ: curZ, bondOrder: curOrder, selectedAtomId: curSel, graph: curGraph } =
        stateRef.current;
      if (!curGraph) return;
      const target = curGraph.atoms[atomIndex];
      if (!target) return;
      if (isViewOnly) {
        setSelectedAtomId((prev) => (prev === target.id ? null : target.id));
        return;
      }

      if (curMode === 'grow') {
        const pos3Map = buildConsistentPos3Map(curGraph.atoms);
        const center = pos3Map.get(target.id) ?? getAtomPos3(target);
        const neighborDirs: Vec3[] = [];
        for (const b of curGraph.bonds) {
          if (b.from === target.id || b.to === target.id) {
            const otherId = b.from === target.id ? b.to : b.from;
            const otherPos = pos3Map.get(otherId);
            if (otherPos) neighborDirs.push(vSub(otherPos, center));
          }
        }
        const bLen = STANDARD_BOND_ANGSTROM[curOrder] ?? 1.54;
        const dir = computeBestVseprDirection(
          center,
          neighborDirs,
          Array.from(pos3Map.values()),
          bLen
        );
        const newPos = vAdd(center, vScale(dir, bLen));
        const newId = nextAtomId(curGraph.atoms);
        const normalizedExisting = curGraph.atoms.map((a) => {
          const p = pos3Map.get(a.id) ?? getAtomPos3(a);
          return {
            ...a,
            pos_3d: [
              Number(p.x.toFixed(4)),
              Number(p.y.toFixed(4)),
              Number(p.z.toFixed(4)),
            ] as [number, number, number],
          };
        });
        const newAtom: AtomNode = {
          id: newId,
          atomic_num: curZ,
          formal_charge: 0,
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: 0,
          pos_2d: [0, 0],
          pos_3d: [
            Number(newPos.x.toFixed(4)),
            Number(newPos.y.toFixed(4)),
            Number(newPos.z.toFixed(4)),
          ],
        };
        const newBond: BondEdge = {
          id: nextBondId(curGraph.bonds),
          from: target.id,
          to: newId,
          order: curOrder,
          stereo: 'None',
        };
        const updatedAtoms = project3DTo2D([...normalizedExisting, newAtom]);
        commitActiveGraphEdit((draft) => {
          draft.atoms = updatedAtoms;
          draft.bonds = [...curGraph.bonds, newBond];
        });
        setSelectedAtomId(newId);
        return;
      }

      if (curMode === 'bond') {
        if (curSel === null || curSel === target.id) {
          setSelectedAtomId(target.id);
          flashNotice(`已选起点原子 #${target.id}，请再点击另一原子成键/成桥`);
          return;
        }
        const existingIdx = curGraph.bonds.findIndex(
          (b) => (b.from === curSel && b.to === target.id) || (b.from === target.id && b.to === curSel)
        );
        let nextBonds: BondEdge[];
        if (existingIdx >= 0) {
          const ex = curGraph.bonds[existingIdx];
          const nextOrd = ex.order === 1 ? 2 : ex.order === 2 ? 3 : 1;
          nextBonds = curGraph.bonds.map((b, i) => (i === existingIdx ? { ...b, order: nextOrd } : b));
          flashNotice(`已切换键级为 ${nextOrd === 2 ? '双键' : nextOrd === 3 ? '三键' : '单键'}`);
        } else {
          const newBond: BondEdge = {
            id: nextBondId(curGraph.bonds),
            from: curSel,
            to: target.id,
            order: curOrder,
            stereo: 'None',
          };
          nextBonds = [...curGraph.bonds, newBond];
          flashNotice(`已在 #${curSel} 与 #${target.id} 之间建立立体桥键`);
        }
        const updatedAtoms = project3DTo2D(curGraph.atoms);
        commitActiveGraphEdit((draft) => {
          draft.atoms = updatedAtoms;
          draft.bonds = nextBonds;
        });
        setSelectedAtomId(null);
        return;
      }

      if (curMode === 'element') {
        const updatedAtoms = curGraph.atoms.map((a) =>
          a.id === target.id ? { ...a, atomic_num: curZ } : a
        );
        commitActiveGraphEdit((draft) => {
          draft.atoms = updatedAtoms;
        });
        setSelectedAtomId(target.id);
        return;
      }

      if (curMode === 'delete') {
        const updatedAtoms = curGraph.atoms.filter((a) => a.id !== target.id);
        const updatedBonds = curGraph.bonds.filter((b) => b.from !== target.id && b.to !== target.id);
        commitActiveGraphEdit((draft) => {
          draft.atoms = updatedAtoms;
          draft.bonds = updatedBonds;
        });
        if (curSel === target.id) setSelectedAtomId(null);
      }
    },
    [commitActiveGraphEdit, flashNotice]
  );

  /** 借助 3D 构象引擎规范化当前分子坐标、质心归零居中并同步回 2D 投影 */
  const handleRelax3D = useCallback(async () => {
    if (!graph || graph.atoms.length < 2 || isRelaxing) return;
    setIsRelaxing(true);
    try {
      const mol2d = exportV2000Molfile(graph);
      const sdf3d = await molfileTo3DSdfWorker(mol2d);
      if (sdf3d && sdf3d.includes('V2000')) {
        const [, parsed] = await parseMolfileV2000(sdf3d, 'relaxed.sdf');
        if (parsed && parsed.atoms.length >= graph.atoms.length) {
          const updatedAtoms = graph.atoms.map((a, idx) => {
            const p = parsed.atoms[idx];
            if (p?.pos_3d && p.pos_3d.every((n: number) => Number.isFinite(n))) {
              return { ...a, pos_3d: p.pos_3d };
            }
            return a;
          });
          // 质心归零，确保规范化后分子严格居中于 3D 原点
          let cx = 0;
          let cy = 0;
          let cz = 0;
          for (const a of updatedAtoms) {
            const p = getAtomPos3(a);
            cx += p.x;
            cy += p.y;
            cz += p.z;
          }
          const n = Math.max(1, updatedAtoms.length);
          cx /= n;
          cy /= n;
          cz /= n;
          const centeredAtoms = updatedAtoms.map((a) => {
            const p = getAtomPos3(a);
            return {
              ...a,
              pos_3d: [
                Number((p.x - cx).toFixed(4)),
                Number((p.y - cy).toFixed(4)),
                Number((p.z - cz).toFixed(4)),
              ] as [number, number, number],
            };
          });
          const projected = project3DTo2D(centeredAtoms);
          hasAutoZoomedRef.current = null;
          commitActiveGraphEdit((draft) => {
            draft.atoms = projected;
          });
          flashNotice('3D 构象规范化已完成并自动居中');
        } else {
          flashNotice('未能匹配规范化坐标，已保留当前 3D 构型');
        }
      }
    } catch {
      flashNotice('3D 构象规范化失败，请检查键合完整性');
    } finally {
      setIsRelaxing(false);
    }
  }, [graph, isRelaxing, commitActiveGraphEdit, flashNotice]);

  /** 将当前 3D 立体坐标投影同步回 2D 视图 */
  const handleSync2DProjection = useCallback(() => {
    if (!graph || graph.atoms.length === 0) return;
    const projected = project3DTo2D(graph.atoms);
    commitActiveGraphEdit((draft) => {
      draft.atoms = projected;
    });
    flashNotice('已按 3D 立体视角同步更新 2D 投影坐标');
  }, [graph, commitActiveGraphEdit, flashNotice]);

  // 初始化 3Dmol.js WebGL 容器（复用多功能检查器内核）
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const viewer = $3Dmol.createViewer(el, {
      backgroundColor: viewerBg,
      antialias: true,
    });
    viewerRef.current = viewer;

    const onUnifiedWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      viewer.zoom(factor, 0);
      viewer.render();
    };
    el.addEventListener('wheel', onUnifiedWheel, { passive: false, capture: true });

    const ro = new ResizeObserver(() => {
      viewerRef.current?.resize();
      viewerRef.current?.render();
    });
    ro.observe(el);

    return () => {
      el.removeEventListener('wheel', onUnifiedWheel, { capture: true });
      ro.disconnect();
      viewer.clear();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.setBackgroundColor(viewerBg, 1.0);
    viewer.render();
  }, [viewerBg]);

  // 每次分子图变化时重绘 3Dmol 模型与点击交互
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.removeAllLabels();
    viewer.removeAllShapes();
    viewer.removeAllModels();

    if (!graph || graph.atoms.length === 0) {
      viewer.render();
      return;
    }

    const mol3d = build3DMolfileFromGraph(graph, showImplicitH);
    viewer.addModel(mol3d, 'mol');
    viewer.setStyle(
      {},
      {
        stick: { radius: 0.16, colorscheme: 'Jmol' },
        sphere: { scale: 0.34, colorscheme: 'Jmol' },
      }
    );
    viewer.setStyle(
      { elem: 'H' },
      {
        stick: { radius: 0.11, colorscheme: 'Jmol' },
        sphere: { scale: 0.24, colorscheme: 'Jmol' },
      }
    );

    const pos3Map = buildConsistentPos3Map(graph.atoms);
    if (showLabels) {
      graph.atoms.forEach((a) => {
        const sym = elementByNum(a.atomic_num)?.symbol ?? 'C';
        const p = pos3Map.get(a.id) ?? getAtomPos3(a);
        if (sym !== 'C' || a.id === selectedAtomId) {
          viewer.addLabel(`${sym}${a.id === selectedAtomId ? ' *' : ''}`, {
            position: { x: p.x, y: p.y, z: p.z },
            fontSize: 11,
            fontColor: isDarkTheme ? '#e2e8f0' : '#0f172a',
            backgroundColor: isDarkTheme ? 'rgba(15,23,42,0.72)' : 'rgba(255,255,255,0.82)',
            backgroundOpacity: 0.85,
            borderThickness: 0,
            inFront: true,
          });
        }
      });
    }

    if (selectedAtomId !== null) {
      const selAtom = graph.atoms.find((a) => a.id === selectedAtomId);
      if (selAtom) {
        const p = pos3Map.get(selAtom.id) ?? getAtomPos3(selAtom);
        viewer.addSphere({
          center: { x: p.x, y: p.y, z: p.z },
          radius: 0.56,
          color: '#38bdf8',
          opacity: 0.36,
        });
      }
    }

    viewer.setClickable({}, true, (atom: { index?: number; serial?: number }) => {
      const idx =
        typeof atom?.index === 'number'
          ? atom.index
          : typeof atom?.serial === 'number'
            ? atom.serial - 1
            : -1;
      if (idx >= 0 && idx < graph.atoms.length) {
        handleAtomClick3D(idx);
      } else if (idx >= graph.atoms.length) {
        flashNotice('此为自动补全的隐式氢；提高键级会自动消除，或选左侧 H 添加显式氢');
      }
    });

    if (hasAutoZoomedRef.current !== activeNode?.id) {
      viewer.zoomTo();
      viewer.zoom(0.85);
      hasAutoZoomedRef.current = activeNode?.id ?? 'init';
    }
    viewer.render();
  }, [graph, activeNode?.id, selectedAtomId, showLabels, showImplicitH, isDarkTheme, handleAtomClick3D, flashNotice]);

  // 3D 编辑器全局撤销/重做快捷键（与 2D 编辑器一致）
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
        const k = ev.key.toLowerCase();
        if (k === 'z' && !ev.shiftKey) {
          ev.preventDefault();
          undo();
        } else if (k === 'y' || (k === 'z' && ev.shiftKey)) {
          ev.preventDefault();
          redo();
        }
      } else if (ev.key === 'Escape' && showTemplatesPopover) {
        setShowTemplatesPopover(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, showTemplatesPopover]);

  if (!activeNode || !graph) return null;

  return (
    <div className="relative flex-1 min-h-0 w-full h-full bg-[#0b1120] overflow-hidden flex flex-col">
      {/* 顶部工具栏（与主画布 TopToolbar 视觉完全统一） */}
      <div
        data-layer="toolbar"
        className="h-10 px-3 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-xs shrink-0 gap-2"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {/* 2D 骨架 / 3D 立体 视图切换 */}
          <div className="inline-flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setEditorViewMode('2d')}
              className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-medium transition-colors"
              title="切换到 2D 骨架视图编辑"
            >
              <PenTool className="w-3.5 h-3.5" />
              2D 骨架
            </button>
            <button
              type="button"
              onClick={() => setEditorViewMode('3d')}
              className="cb-major-active inline-flex items-center gap-1 h-8 px-2 text-xs font-semibold transition-colors"
              title="当前处于 3D 立体构建视图"
            >
              <Box className="w-3.5 h-3.5" />
              3D 立体
            </button>
          </div>

          <span className="h-4 w-px bg-slate-800 shrink-0" />

          <span className="font-semibold text-sky-300 truncate max-w-[200px] px-1" title={activeNode.title}>
            {activeNode.title}
          </span>

          <span className="h-4 w-px bg-slate-800 shrink-0" />

          <div className="inline-flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleRelax3D()}
              disabled={graph.atoms.length < 2 || isRelaxing}
              className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 disabled:opacity-40 text-xs font-medium transition-colors"
              title="规范化 3D 构型（优化立体几何与键长、自动居中并同步更新 2D 投影）"
            >
              {isRelaxing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wand2 className="w-3.5 h-3.5" />
              )}
              规范化
            </button>
            <button
              type="button"
              onClick={handleSync2DProjection}
              disabled={graph.atoms.length === 0}
              className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 disabled:opacity-40 text-xs font-medium transition-colors"
              title="将当前 3D 立体坐标投影同步回 2D 骨架视图"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              同步投影到 2D
            </button>
          </div>

          <span className="h-4 w-px bg-slate-800 shrink-0" />

          <button
            type="button"
            onClick={() => setShowImplicitH((v) => !v)}
            className={`inline-flex items-center gap-1 h-8 px-2 text-xs font-medium transition-colors ${
              showImplicitH ? 'cb-btn-ghost-active font-semibold' : 'cb-btn-ghost opacity-60'
            }`}
            title={showImplicitH ? '隐式氢显示：已开启（实时显示自动补全的氢原子）' : '隐式氢显示：已隐藏（点击开启）'}
          >
            <span>显示氢</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`inline-flex items-center justify-center h-8 w-8 transition-colors ${
              showLabels ? 'cb-btn-ghost-active' : 'cb-btn-ghost opacity-55'
            }`}
            aria-label={showLabels ? '原子标签：已开启' : '原子标签：已关闭'}
            title={`原子标签：${showLabels ? '已开启' : '已关闭'}（点击切换）`}
          >
            {showLabels ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>

          {notice && (
            <span className="cb-pill-success px-2 py-0.5 text-[11px] shrink-0">
              {notice}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => closeNodeEditor()}
          className="cb-btn-primary inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold shrink-0"
        >
          <Check className="w-3.5 h-3.5" />
          完成并返回画布
        </button>
      </div>

      {/* 主体：全画幅 3D 视口 + 与 2D 编辑器完全一致的三区布局（左侧元素栏 + 左下成键栏 + 右下复刻无限画布底栏） */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <div ref={containerRef} className="w-full h-full" />

        {/* 左侧元素栏（2 列紧凑包豪斯网格，与 2D 编辑器像素级统一） */}
        <div
          data-layer="toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="absolute left-3 top-3 bottom-16 z-20 flex items-start gap-2 pointer-events-none"
        >
          <div className="cb-bauhaus-card pointer-events-auto max-h-full overflow-y-auto no-scrollbar p-1.5 bg-slate-900 space-y-1">
            <div className="grid grid-cols-2 gap-1">
              {QUICK_ELEMENTS_3D.map((el) => (
                <button
                  key={el.z}
                  type="button"
                  onClick={() => {
                    setSelectedZ(el.z);
                    setViewOnlyMode(false);
                    if (mode === 'delete') setMode('grow');
                  }}
                  title={`${el.name} (${el.symbol})`}
                  className={`w-7 h-7 flex items-center justify-center text-[calc(0.6875rem*var(--cb-text-scale))] font-mono transition-colors ${
                    selectedZ === el.z ? 'cb-block-active font-bold' : 'cb-btn-secondary'
                  }`}
                >
                  {el.symbol}
                </button>
              ))}
            </div>
            {!QUICK_ELEMENTS_3D.some((e) => e.z === selectedZ) && (
              <button
                type="button"
                onClick={() => setShowPeriodicModal(true)}
                className="w-full h-7 flex items-center justify-center text-[calc(0.6875rem*var(--cb-text-scale))] font-mono cb-pill-warn font-bold"
                title="当前已从周期表选用的元素（点击重新选择）"
              >
                {elementByNum(selectedZ)?.symbol ?? 'X'}
              </button>
            )}
            <div className="border-t border-slate-800 pt-1 space-y-1">
              <button
                type="button"
                onClick={() => setShowPeriodicModal(true)}
                className="w-full h-7 flex items-center justify-center text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 hover:bg-slate-800 font-mono"
                title="打开 118 元素周期表选定 3D 生长/替换元素"
              >
                118▾
              </button>
              <button
                type="button"
                onClick={() => setShowTemplatesPopover((v) => !v)}
                className="w-full h-7 flex items-center justify-center text-[calc(0.625rem*var(--cb-text-scale))] cb-pill-accent"
                title="展开或收起 3D 立体起始模板"
              >
                3D模板
              </button>
            </div>
          </div>

          {/* 3D 立体起始模板浮动抽屉（按需展开） */}
          {showTemplatesPopover && (
            <div className="cb-bauhaus-card pointer-events-auto w-56 max-h-full overflow-y-auto no-scrollbar p-2 bg-slate-900/95 space-y-1.5 shadow-2xl">
              <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-800">
                <span className="text-[11px] font-semibold text-slate-200">3D 立体起始模板</span>
                <button
                  type="button"
                  onClick={() => setShowTemplatesPopover(false)}
                  className="text-slate-400 hover:text-slate-100 text-xs px-1"
                  aria-label="关闭模板列表"
                >
                  ✕
                </button>
              </div>
              <div className="space-y-1">
                {TEMPLATES_3D.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      applyTemplate3D(tpl);
                      setShowTemplatesPopover(false);
                    }}
                    className="cb-btn-secondary w-full text-left px-2 py-1.5 transition-colors"
                  >
                    <div className="text-[11px] font-medium text-slate-200">{tpl.name}</div>
                    <div className="text-[10px] text-slate-400">{tpl.subtitle}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 左下角 3D 成键与构建工具栏（与 2D 左下角成键栏完全对称，保留 3D 专属键级与立体模板变体） */}
        <div
          data-layer="toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="cb-bauhaus-card absolute left-3 bottom-3 z-20 flex items-center gap-0.5 px-1.5 py-1 bg-slate-900"
        >
          {(
            [
              { id: 'grow', label: '点原子生长（VSEPR 立体生长）', icon: <Plus className="w-3.5 h-3.5" /> },
              { id: 'bond', label: '两点成桥（点击两原子成键或切键级）', icon: <Link2 className="w-3.5 h-3.5" /> },
              { id: 'element', label: '替换元素（点击原子替换为当前元素）', icon: <Atom className="w-3.5 h-3.5" /> },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setViewOnlyMode(false);
                setMode(item.id);
                if (item.id !== 'bond') setSelectedAtomId(null);
              }}
              title={item.label}
              className={`h-7 w-7 flex items-center justify-center transition-colors ${
                !viewOnlyMode && mode === item.id ? 'cb-block-active font-semibold' : 'cb-btn-ghost'
              }`}
            >
              {item.icon}
            </button>
          ))}
          <span className="cb-divider-v" />
          {([1, 2, 3] as const).map((ord) => (
            <button
              key={ord}
              type="button"
              onClick={() => setBondOrder(ord)}
              title={ord === 1 ? '成键键级：单键' : ord === 2 ? '成键键级：双键' : '成键键级：三键'}
              className={`h-7 w-7 flex items-center justify-center text-xs font-mono transition-colors ${
                bondOrder === ord ? 'cb-block-active font-bold' : 'cb-btn-ghost'
              }`}
            >
              {ord === 1 ? '—' : ord === 2 ? '=' : '≡'}
            </button>
          ))}
          <span className="cb-divider-v" />
          <button
            type="button"
            onClick={() => setShowTemplatesPopover((v) => !v)}
            title="3D 立体起始模板（正四面体 / 椅式环己烷 / 笼状分子等）"
            className={`h-7 w-7 flex items-center justify-center transition-colors ${
              showTemplatesPopover ? 'cb-block-active font-semibold' : 'cb-btn-ghost'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 右下角 3D 画布操控底栏（与 2D 编辑器及无限画布底栏保持高度一致） */}
        <div
          data-layer="toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="cb-bauhaus-card absolute right-3 bottom-3 z-20 flex items-center gap-0.5 px-1.5 py-1 text-xs"
        >
          <div className="inline-flex items-center bg-[var(--cb-surface-alt)] p-0.5">
            <button
              type="button"
              onClick={() => setViewOnlyMode(false)}
              className={`inline-flex items-center gap-1 h-6 px-2 font-medium transition-colors ${
                !viewOnlyMode ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
              }`}
              title="编辑模式：点击原子执行当前 3D 构建操作 · 拖动旋转视角"
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span>编辑</span>
            </button>
            <button
              type="button"
              onClick={() => setViewOnlyMode(true)}
              className={`inline-flex items-center gap-1 h-6 px-2 font-medium transition-colors ${
                viewOnlyMode ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
              }`}
              title="旋转浏览模式：仅旋转/缩放与高亮检查，不误触修改分子"
            >
              <Hand className="w-3.5 h-3.5" />
              <span>浏览</span>
            </button>
          </div>

          <span className="cb-divider-v" />

          <button
            type="button"
            onClick={() => void handleRelax3D()}
            disabled={graph.atoms.length < 2 || isRelaxing}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
            title="规范化 3D 构型并自动居中"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRelaxing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
            title="撤销（Ctrl+Z）"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
            title="重做（Ctrl+Y）"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setViewOnlyMode(false);
              setMode(mode === 'delete' ? 'grow' : 'delete');
              setSelectedAtomId(null);
            }}
            className={`h-7 w-7 inline-flex items-center justify-center transition-colors ${
              !viewOnlyMode && mode === 'delete'
                ? 'cb-major-active'
                : 'cb-btn-ghost text-rose-500 hover:text-rose-400'
            }`}
            title="橡皮擦模式：点击 3D 原子删除"
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>

          <span className="cb-divider-v" />

          <button
            type="button"
            onClick={() => {
              viewerRef.current?.zoomTo();
              viewerRef.current?.zoom(0.85);
              viewerRef.current?.render();
              setZoomPct3D(100);
            }}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center"
            title="适应居中显示整个 3D 分子"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              viewerRef.current?.zoom(1 / 1.15, 0);
              viewerRef.current?.render();
              setZoomPct3D((v) => Math.max(35, Math.round(v / 1.15)));
            }}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center"
            title="缩小 3D 视图"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              viewerRef.current?.zoom(1.15, 0);
              viewerRef.current?.render();
              setZoomPct3D((v) => Math.min(300, Math.round(v * 1.15)));
            }}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center"
            title="放大 3D 视图"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              viewerRef.current?.zoomTo();
              viewerRef.current?.zoom(0.85);
              viewerRef.current?.render();
              setZoomPct3D(100);
            }}
            className="cb-btn-ghost h-7 px-1.5 font-mono text-[11px] tabular-nums"
            title="点击重置 3D 视角居中"
          >
            {zoomPct3D}%
          </button>
        </div>

        {/* 空白分子引导浮层 */}
        {graph.atoms.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <div className="cb-bauhaus-card pointer-events-auto bg-slate-900/95 px-5 py-4 shadow-xl text-center max-w-md space-y-3">
              <div className="text-sm font-semibold text-slate-100">开始在 3D 空间构建立体分子</div>
              <p className="text-xs text-slate-400">
                选择左侧任意元素放置首个原子，或点击「3D 模板」载入经典立体骨架。
              </p>
              <div className="flex items-center justify-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={placeSeedAtom}
                  className="cb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  放置起始 {elementByNum(selectedZ)?.symbol ?? 'C'} 原子
                </button>
                <button
                  type="button"
                  onClick={() => setShowTemplatesPopover(true)}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  3D 模板
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 右上角实时 3D 几何内核验证 HUD */}
        <div className="absolute right-3 top-3 z-20 pointer-events-none flex flex-wrap items-center gap-2">
          <div className="cb-bauhaus-card bg-slate-900/90 px-2.5 py-1 text-[11px] text-slate-200 flex items-center gap-2 shadow-lg">
            <span className="font-mono text-sky-300 font-semibold">
              {summary?.formula || '空白'}
            </span>
            <span className="text-slate-400">
              {graph.atoms.length} 原子 · {graph.bonds.length} 键
            </span>
            {graph.atoms.length >= 2 &&
              (audit.badBonds === 0 && audit.stericClashes === 0 ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  3D 验证通过
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {audit.badBonds > 0 ? `${audit.badBonds} 键长异常` : ''}
                  {audit.badBonds > 0 && audit.stericClashes > 0 ? ' · ' : ''}
                  {audit.stericClashes > 0 ? `${audit.stericClashes} 处碰撞` : ''}
                </span>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
};
