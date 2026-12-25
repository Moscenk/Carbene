import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as $3Dmol from '3dmol';
import {
  AlertTriangle,
  Atom,
  Box,
  Check,
  CheckCircle2,
  CheckSquare,
  Eraser,
  Eye,
  EyeOff,
  Hand,
  LayoutGrid,
  Link2,
  Loader2,
  Maximize2,
  MousePointer2,
  Move,
  PenTool,
  Plus,
  Redo2,
  RefreshCw,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { buildXtbRunOptions } from '../kernel/computeEngineScheduler';
import { buildCustomPiSystemFromSelection } from '../kernel/delocalizedPi';
import { exportV2000Molfile } from '../kernel/dagAndExport';
import { applyDelocalizedPiToSdf, renderDelocalizedPi3DOverlay } from '../viewer3d/delocalizedPi3D';
import { parseMolfileV2000, runXtbRefine } from '../kernel/kernelBridge';
import { computeSummary, elementByNum } from '../kernel/localKernel';
import type { AtomNode, BondEdge, ChemGraph } from '../kernel/types';
import { molfileTo3DSdfWorker } from '../services/oclWorkerClient';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { resolveTheme } from '../theme/themes';
import { BOND_LEN, saturateAllHydrogensInGraph, type CustomAtomDisplayOptions, type HydrogenDisplayMode } from './geometry';
import { EditorHydrogenBar } from './EditorHydrogenBar';
import { computeOctant, octantCursorClass, type OctantDir } from './navOctant';

try {
  ($3Dmol as unknown as { setSyncSurface?: (v: boolean) => void }).setSyncSurface?.(true);
} catch {
  // ignore
}

type Builder3DMode = 'grow' | 'bond' | 'element' | 'delete';
type Nav3DMode = 'select' | 'pan' | 'move';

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

/** 构造带有精确 3D 坐标的 V2000 Molfile 供 3Dmol.js 渲染（默认关闭自动补氢，按用户开关与氢显示模式控制） */
function build3DMolfileFromGraph(
  graph: ChemGraph,
  includeImplicitH = false,
  hydrogenMode: HydrogenDisplayMode = 'smart',
  xtbImplicitHByParent?: Map<number, Vec3[]> | null,
  customAtomDisplay?: CustomAtomDisplayOptions
): string {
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

  if (includeImplicitH && hydrogenMode !== 'none') {
    const allPos: Vec3[] = molAtoms.map((a) => a.p);
    for (let idx = 0; idx < baseAtoms.length; idx++) {
      const a = baseAtoms[idx];
      if (hydrogenMode === 'hetero' && a.atomic_num === 6) continue;
      if (hydrogenMode === 'custom' && customAtomDisplay) {
        if (a.atomic_num === 6 && !customAtomDisplay.expandCarbonH) continue;
        if (a.atomic_num !== 6 && !customAtomDisplay.expandHeteroH) continue;
      }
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
      const xtbHList = xtbImplicitHByParent?.get(a.id);
      if (xtbHList && xtbHList.length > 0) {
        for (const hPos of xtbHList) {
          allPos.push(hPos);
          molAtoms.push({ sym: 'H', p: hPos, charge: 0 });
          molBonds.push({ i1: idx + 1, i2: molAtoms.length, order: 1 });
        }
        continue;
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

/** 3Dmol getView() = [cx, cy, cz, zoom, qx, qy, qz, qw] 的四元数旋转与屏幕投影辅助 */
function rotateVecByQuat(v: Vec3, qx: number, qy: number, qz: number, qw: number): Vec3 {
  const tx = 2 * (qy * v.z - qz * v.y);
  const ty = 2 * (qz * v.x - qx * v.z);
  const tz = 2 * (qx * v.y - qy * v.x);
  return {
    x: v.x + qw * tx + (qy * tz - qz * ty),
    y: v.y + qw * ty + (qz * tx - qx * tz),
    z: v.z + qw * tz + (qx * ty - qy * tx),
  };
}

function projectPoint3DToScreen(
  p: Vec3,
  view: number[],
  width: number,
  height: number
): [number, number] | null {
  if (!view || view.length < 8 || width <= 0 || height <= 0) return null;
  const [cx, cy, cz, zoom, qx, qy, qz, qw] = view;
  const translated = { x: p.x + cx, y: p.y + cy, z: p.z + cz };
  const cam = rotateVecByQuat(translated, qx, qy, qz, qw);
  const cameraZ = 150;
  const dist = Math.max(1, cameraZ - (zoom + cam.z));
  const fovRad = (20 * Math.PI) / 180;
  const halfH = Math.tan(fovRad / 2) * dist;
  const halfW = halfH * (width / height);
  const sx = ((cam.x / halfW) * 0.5 + 0.5) * width;
  const sy = (0.5 - (cam.y / halfH) * 0.5) * height;
  return [sx, sy];
}

function screenDeltaToWorld3D(
  dxPx: number,
  dyPx: number,
  view: number[],
  width: number,
  height: number
): Vec3 {
  if (!view || view.length < 8 || width <= 0 || height <= 0) {
    return { x: dxPx * 0.02, y: -dyPx * 0.02, z: 0 };
  }
  const [, , , zoom, qx, qy, qz, qw] = view;
  const dist = Math.max(1, 150 - zoom);
  const fovRad = (20 * Math.PI) / 180;
  const worldH = 2 * Math.tan(fovRad / 2) * dist;
  const worldPerPx = worldH / height;
  const camDelta = { x: dxPx * worldPerPx, y: -dyPx * worldPerPx, z: 0 };
  // 反向四元数 (-qx, -qy, -qz, qw) 将相机视平面位移映回分子世界坐标系
  return rotateVecByQuat(camDelta, -qx, -qy, -qz, qw);
}

function parseXyzCoords(xyz: string): Array<{ sym: string; pos: Vec3 }> {
  const lines = xyz
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 3) return [];
  const count = Number.parseInt(lines[0], 10);
  const startIdx = Number.isFinite(count) ? 2 : 0;
  const out: Array<{ sym: string; pos: Vec3 }> = [];
  for (let i = startIdx; i < lines.length; i++) {
    const parts = lines[i].split(/\s+/);
    if (parts.length < 4) continue;
    const x = Number(parts[1]);
    const y = Number(parts[2]);
    const z = Number(parts[3]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      out.push({ sym: parts[0], pos: { x, y, z } });
    }
  }
  return out;
}

function graphTopologyKey(graph: ChemGraph): string {
  return `${graph.atoms.map((a) => `${a.id}:${a.atomic_num}:${a.implicit_h}`).join(',')}|${graph.bonds.map((b) => `${b.from}-${b.to}:${b.order}`).join(',')}`;
}

/** 构造供 xTB 优化的完整全原子 XYZ（保留显式原子顺序，必要时附带隐式氢初猜坐标并记录归属） */
function buildInitialXyzForXtb(
  graph: ChemGraph,
  includeImplicitH: boolean
): { xyz: string; implicitHParentIds: number[] } {
  const pos3Map = buildConsistentPos3Map(graph.atoms);
  const atoms: Array<{ sym: string; p: Vec3 }> = graph.atoms.map((a) => ({
    sym: elementByNum(a.atomic_num)?.symbol ?? 'C',
    p: pos3Map.get(a.id) ?? getAtomPos3(a),
  }));
  const implicitHParentIds: number[] = [];

  if (includeImplicitH) {
    const allPos: Vec3[] = atoms.map((a) => a.p);
    const idToIdx = new Map<number, number>();
    graph.atoms.forEach((a, i) => idToIdx.set(a.id, i));
    for (let idx = 0; idx < graph.atoms.length; idx++) {
      const a = graph.atoms[idx];
      let bondSum = 0;
      const neighborDirs: Vec3[] = [];
      const center = atoms[idx].p;
      for (const b of graph.bonds) {
        if (b.from === a.id || b.to === a.id) {
          bondSum += b.is_aromatic ? 1.5 : b.order || 1;
          const otherId = b.from === a.id ? b.to : b.from;
          const otherIdx = idToIdx.get(otherId);
          if (otherIdx !== undefined) {
            neighborDirs.push(vSub(atoms[otherIdx].p, center));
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
        atoms.push({ sym: 'H', p: hPos });
        implicitHParentIds.push(a.id);
      }
    }
  }

  const lines = [
    String(atoms.length),
    'Carbene 3D Builder xTB input',
    ...atoms.map((a) => `${a.sym} ${a.p.x.toFixed(5)} ${a.p.y.toFixed(5)} ${a.p.z.toFixed(5)}`),
  ];
  return { xyz: lines.join('\n'), implicitHParentIds };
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
  const hydrogenMode = useWorkspaceStore((s) => s.hydrogenDisplayMode);
  const customAtomDisplay = useWorkspaceStore((s) => s.customAtomDisplay);
  const showDelocalizedPi = useWorkspaceStore((s) => s.showDelocalizedPi);
  const toggleDelocalizedPi = useWorkspaceStore((s) => s.toggleDelocalizedPi);
  const computeSettings = useWorkspaceStore((s) => s.computeSettings);

  const activeNode = doc.nodes.find((n) => n.id === editingNodeId) || doc.nodes[0];
  const graph = activeNode?.graph;

  const [mode, setMode] = useState<Builder3DMode>('grow');
  const [navMode, setNavMode] = useState<Nav3DMode>('select');
  const [zoomPct3D, setZoomPct3D] = useState<number>(100);
  const selectedZ = activeElement;
  const setSelectedZ = setActiveElement;
  const [bondOrder, setBondOrder] = useState<1 | 2 | 3>(1);
  const [selectedAtomId, setSelectedAtomId] = useState<number | null>(null);
  const [selectedAtomIds, setSelectedAtomIds] = useState<number[]>([]);
  const [customPiElectrons3D, setCustomPiElectrons3D] = useState<string>('6');
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showTemplatesPopover, setShowTemplatesPopover] = useState<boolean>(false);
  const [isRelaxing, setIsRelaxing] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [moveHoverDir, setMoveHoverDir] = useState<OctantDir | null>(null);
  const [moveBirdseyeActive, setMoveBirdseyeActive] = useState<boolean>(false);
  const [xtbCacheVersion, setXtbCacheVersion] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<$3Dmol.GLViewer | null>(null);
  const hasAutoZoomedRef = useRef<string | null>(null);
  const xtbImplicitHCacheRef = useRef<{ key: string; byParent: Map<number, Vec3[]> } | null>(null);
  const moveHoldRef = useRef<{
    active: boolean;
    clientX: number;
    clientY: number;
    lastTs: number;
    rafId: number | null;
  }>({ active: false, clientX: 0, clientY: 0, lastTs: 0, rafId: null });
  const moveRightRef = useRef<{
    active: boolean;
    savedView: number[];
    isOverview: boolean;
    timerId: number | null;
  } | null>(null);
  const dragOpRef = useRef<{
    kind: 'marquee' | 'orbit' | 'move';
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    basePosMap?: Map<number, Vec3>;
    moveIds?: Set<number>;
    latestMovedAtoms?: AtomNode[];
  } | null>(null);
  const stopMoveHold = useCallback(() => {
    const mh = moveHoldRef.current;
    mh.active = false;
    if (mh.rafId !== null) {
      window.cancelAnimationFrame(mh.rafId);
      mh.rafId = null;
    }
  }, []);
  const renderPreviewRef = useRef<((previewAtoms: AtomNode[]) => void) | null>(null);
  const stateRef = useRef({ mode, navMode, selectedZ, bondOrder, selectedAtomId, selectedAtomIds, graph });
  stateRef.current = { mode, navMode, selectedZ, bondOrder, selectedAtomId, selectedAtomIds, graph };

  const activeTheme = useMemo(() => resolveTheme(themeId, customColors), [themeId, customColors]);
  const isDarkTheme = activeTheme.isDark;
  // 统一 3D 视口背景色与主画布 / 2D 节点编辑器完全一致
  const viewerBg = activeTheme.canvasBg;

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
      const { mode: curMode, navMode: curNav, selectedZ: curZ, bondOrder: curOrder, selectedAtomId: curSel, graph: curGraph } =
        stateRef.current;
      if (!curGraph) return;
      const target = curGraph.atoms[atomIndex];
      if (!target) return;
      if (curNav === 'pan' || curNav === 'move') {
        setSelectedAtomId((prev) => (prev === target.id ? null : target.id));
        setSelectedAtomIds((prev) => (prev.includes(target.id) ? prev.filter((id) => id !== target.id) : [target.id]));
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

  const handleSaturateAllHydrogens = useCallback(() => {
    if (!graph || graph.atoms.length === 0) return;
    const { graph: nextGraph, addedCount } = saturateAllHydrogensInGraph(graph);
    if (addedCount === 0) {
      flashNotice('所有主族原子均已满足常规价态，无需补氢');
      return;
    }
    commitActiveGraphEdit((draft) => {
      draft.atoms = nextGraph.atoms;
      draft.bonds = nextGraph.bonds;
    });
    flashNotice(`已手动补齐 ${addedCount} 个氢原子（可 Ctrl+Z 撤销）`);
  }, [graph, commitActiveGraphEdit, flashNotice]);

  /** 借助 xTB (GFN2-xTB) 优先优化 3D 构型（严格所见即所得，不擅自加氢），离线降级至内置 3D 引擎 */
  const handleRelax3D = useCallback(async () => {
    if (!graph || graph.atoms.length < 1 || isRelaxing) return;
    setIsRelaxing(true);
    try {
      const includeHInXtb = false;
      const { xyz: initialXyz, implicitHParentIds } = buildInitialXyzForXtb(graph, includeHInXtb);
      const xtbOpts = buildXtbRunOptions(computeSettings, 'opt', 1);
      const xtbRes = await runXtbRefine(graph, undefined, initialXyz, null, null, xtbOpts);

      if (xtbRes?.optimized_xyz) {
        const parsedCoords = parseXyzCoords(xtbRes.optimized_xyz);
        if (parsedCoords.length >= graph.atoms.length) {
          const allPts = parsedCoords.map((c) => c.pos);
          let cx = 0;
          let cy = 0;
          let cz = 0;
          for (const p of allPts) {
            cx += p.x;
            cy += p.y;
            cz += p.z;
          }
          const nAll = Math.max(1, allPts.length);
          cx /= nAll;
          cy /= nAll;
          cz /= nAll;

          const centeredAtoms = graph.atoms.map((a, idx) => {
            const p = parsedCoords[idx]?.pos ?? getAtomPos3(a);
            return {
              ...a,
              pos_3d: [
                Number((p.x - cx).toFixed(4)),
                Number((p.y - cy).toFixed(4)),
                Number((p.z - cz).toFixed(4)),
              ] as [number, number, number],
            };
          });

          const byParent = new Map<number, Vec3[]>();
          for (let i = 0; i < implicitHParentIds.length; i++) {
            const hCoord = parsedCoords[graph.atoms.length + i];
            if (!hCoord) continue;
            const pid = implicitHParentIds[i];
            const list = byParent.get(pid) ?? [];
            list.push({
              x: Number((hCoord.pos.x - cx).toFixed(4)),
              y: Number((hCoord.pos.y - cy).toFixed(4)),
              z: Number((hCoord.pos.z - cz).toFixed(4)),
            });
            byParent.set(pid, list);
          }
          xtbImplicitHCacheRef.current = { key: graphTopologyKey(graph), byParent };
          setXtbCacheVersion((v) => v + 1);

          const projected = project3DTo2D(centeredAtoms);
          hasAutoZoomedRef.current = null;
          commitActiveGraphEdit((draft) => {
            draft.atoms = projected;
          });
          flashNotice('已通过 xTB (GFN2-xTB) 优化 3D 构型并自动居中');
          return;
        }
      }

      // 降级：若纯 Web 环境无本地 xTB 引擎，单原子直接归零，多原子使用内置 3D 构象引擎
      if (graph.atoms.length === 1) {
        const centered = graph.atoms.map((a) => ({
          ...a,
          pos_3d: [0, 0, 0] as [number, number, number],
        }));
        const projected = project3DTo2D(centered);
        hasAutoZoomedRef.current = null;
        commitActiveGraphEdit((draft) => {
          draft.atoms = projected;
        });
        flashNotice('已完成单原子 3D 居中（xTB 不可用时使用内置 VSEPR 氢位）');
        return;
      }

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
  }, [graph, isRelaxing, computeSettings, commitActiveGraphEdit, flashNotice]);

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
      setZoomPct3D((v) => Math.max(35, Math.min(300, Math.round(v * factor))));
    };
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    const onPointerDown = (e: PointerEvent) => {
      const { navMode: curNav, graph: curGraph, selectedAtomIds: curIds, selectedAtomId: curSel } = stateRef.current;
      if (!curGraph) return;
      const rect = el.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;

      // 空白 3D 画布直接左键点击放置起始原子（与 2D 节点视图一致，无多余欢迎遮罩）
      if (curGraph.atoms.length === 0 && e.button === 0) {
        e.stopImmediatePropagation();
        placeSeedAtom();
        return;
      }

      // 100% 对齐主画布与 2D 底栏语义：
      // - select（选择）：左键框选 / 点击编辑，Alt+左键平移选中原子或整分子，右键旋转视角
      // - pan（拖动）：左键旋转/拖动视角（3Dmol 原生），右键框选
      // - move（移动）：左键按住 8 象限连续平滑平移相机；右键短按瞬移居中；右键长按鸟瞰定位并着陆
      if (curNav === 'select') {
        if (e.button === 2) {
          e.preventDefault();
          e.stopImmediatePropagation();
          dragOpRef.current = { kind: 'orbit', startX: lx, startY: ly, lastX: lx, lastY: ly, moved: false };
          return;
        }
        if (e.button === 0 && e.altKey && curGraph.atoms.length > 0) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const moveIds =
            curIds.length > 0
              ? new Set(curIds)
              : curSel !== null
                ? new Set([curSel])
                : new Set(curGraph.atoms.map((a) => a.id));
          dragOpRef.current = {
            kind: 'move',
            startX: lx,
            startY: ly,
            lastX: lx,
            lastY: ly,
            moved: false,
            basePosMap: buildConsistentPos3Map(curGraph.atoms),
            moveIds,
          };
          return;
        }
        if (e.button === 0) {
          dragOpRef.current = { kind: 'marquee', startX: lx, startY: ly, lastX: lx, lastY: ly, moved: false };
          return;
        }
      } else if (curNav === 'pan') {
        if (e.button === 2) {
          e.preventDefault();
          e.stopImmediatePropagation();
          dragOpRef.current = { kind: 'marquee', startX: lx, startY: ly, lastX: lx, lastY: ly, moved: false };
          return;
        }
        return;
      } else if (curNav === 'move') {
        if (e.button === 0) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const mh = moveHoldRef.current;
          mh.active = true;
          mh.clientX = e.clientX;
          mh.clientY = e.clientY;
          mh.lastTs = performance.now();
          const step = (now: number) => {
            if (!mh.active || !containerRef.current || !viewerRef.current) return;
            const dt = Math.min(0.05, Math.max(0.004, (now - mh.lastTs) / 1000));
            mh.lastTs = now;
            const r = containerRef.current.getBoundingClientRect();
            const oct = computeOctant(mh.clientX, mh.clientY, r);
            if (oct) {
              setMoveHoverDir(oct.dir);
              const speed = 300 + oct.intensity * 820;
              viewerRef.current.translate(-oct.ux * speed * dt, oct.uy * speed * dt, 0, false);
              viewerRef.current.render();
            }
            mh.rafId = window.requestAnimationFrame(step);
          };
          if (mh.rafId !== null) window.cancelAnimationFrame(mh.rafId);
          mh.rafId = window.requestAnimationFrame(step);
          return;
        }
        if (e.button === 2) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const savedView = viewer.getView() ? [...viewer.getView()] : [];
          const timerId = window.setTimeout(() => {
            const mr = moveRightRef.current;
            if (!mr || !mr.active || !viewerRef.current) return;
            mr.isOverview = true;
            setMoveBirdseyeActive(true);
            viewerRef.current.zoomTo();
            viewerRef.current.zoom(0.55);
            viewerRef.current.render();
          }, 220);
          moveRightRef.current = {
            active: true,
            savedView,
            isOverview: false,
            timerId,
          };
          return;
        }
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      if (stateRef.current.navMode === 'move') {
        const oct = computeOctant(e.clientX, e.clientY, rect);
        setMoveHoverDir(oct?.dir ?? null);
        if (moveHoldRef.current.active) {
          moveHoldRef.current.clientX = e.clientX;
          moveHoldRef.current.clientY = e.clientY;
          return;
        }
      } else if (moveHoverDir !== null) {
        setMoveHoverDir(null);
      }
      if (moveRightRef.current?.active) return;
      const op = dragOpRef.current;
      if (!op) return;
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const dxTotal = lx - op.startX;
      const dyTotal = ly - op.startY;
      const dxStep = lx - op.lastX;
      const dyStep = ly - op.lastY;
      op.lastX = lx;
      op.lastY = ly;

      if (!op.moved && Math.hypot(dxTotal, dyTotal) > 5) {
        op.moved = true;
      }
      if (!op.moved) return;

      if (op.kind === 'orbit') {
        e.stopImmediatePropagation();
        viewer.rotate(dxStep * 0.45, 'y');
        viewer.rotate(dyStep * 0.45, 'x');
        viewer.render();
      } else if (op.kind === 'marquee') {
        e.stopImmediatePropagation();
        setMarqueeBox({
          x: Math.min(op.startX, lx),
          y: Math.min(op.startY, ly),
          w: Math.abs(dxTotal),
          h: Math.abs(dyTotal),
        });
      } else if (op.kind === 'move' && op.basePosMap && op.moveIds) {
        e.stopImmediatePropagation();
        const { graph: curGraph } = stateRef.current;
        if (!curGraph) return;
        const view = viewer.getView();
        const delta3 = screenDeltaToWorld3D(dxTotal, dyTotal, view, rect.width, rect.height);
        const movedAtoms = curGraph.atoms.map((a) => {
          const base = op.basePosMap!.get(a.id) ?? getAtomPos3(a);
          if (!op.moveIds!.has(a.id)) return a;
          return {
            ...a,
            pos_3d: [
              Number((base.x + delta3.x).toFixed(4)),
              Number((base.y + delta3.y).toFixed(4)),
              Number((base.z + delta3.z).toFixed(4)),
            ] as [number, number, number],
          };
        });
        op.latestMovedAtoms = movedAtoms;
        renderPreviewRef.current?.(movedAtoms);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (moveHoldRef.current.active) {
        stopMoveHold();
        e.stopImmediatePropagation();
        return;
      }
      if (moveRightRef.current?.active) {
        const mr = moveRightRef.current;
        moveRightRef.current = null;
        if (mr.timerId !== null) window.clearTimeout(mr.timerId);
        e.stopImmediatePropagation();
        const rect = el.getBoundingClientRect();
        const lx = e.clientX - rect.left;
        const ly = e.clientY - rect.top;
        if (mr.isOverview) {
          setMoveBirdseyeActive(false);
          if (mr.savedView.length >= 8) {
            viewer.setView(mr.savedView);
          }
          viewer.translate(rect.width / 2 - lx, -(rect.height / 2 - ly), 0, false);
          viewer.render();
        } else {
          if (Math.hypot(rect.width / 2 - lx, rect.height / 2 - ly) < 24) {
            viewer.zoomTo();
            viewer.zoom(0.85);
            setZoomPct3D(100);
          } else {
            viewer.translate(rect.width / 2 - lx, -(rect.height / 2 - ly), 0, false);
          }
          viewer.render();
        }
        return;
      }
      const op = dragOpRef.current;
      if (!op) return;
      dragOpRef.current = null;
      const rect = el.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;

      if (op.kind === 'move' && op.moved && op.latestMovedAtoms) {
        e.stopImmediatePropagation();
        const finalAtoms = project3DTo2D(op.latestMovedAtoms);
        void commitActiveGraphEdit((draft) => {
          draft.atoms = finalAtoms;
        }, '移动 3D 原子');
        return;
      }

      if (op.kind === 'marquee') {
        setMarqueeBox(null);
        if (op.moved) {
          e.stopImmediatePropagation();
          const { graph: curGraph } = stateRef.current;
          if (curGraph) {
            const x1 = Math.min(op.startX, lx);
            const x2 = Math.max(op.startX, lx);
            const y1 = Math.min(op.startY, ly);
            const y2 = Math.max(op.startY, ly);
            const view = viewer.getView();
            const pos3Map = buildConsistentPos3Map(curGraph.atoms);
            const picked: number[] = [];
            for (const a of curGraph.atoms) {
              const p = pos3Map.get(a.id) ?? getAtomPos3(a);
              const scr = projectPoint3DToScreen(p, view, rect.width, rect.height);
              if (scr && scr[0] >= x1 && scr[0] <= x2 && scr[1] >= y1 && scr[1] <= y2) {
                picked.push(a.id);
              }
            }
            setSelectedAtomIds(picked);
            setSelectedAtomId(picked.length === 1 ? picked[0] : null);
          }
        }
      }
    };

    // 拦截 3Dmol 底层 mouse 事件，防止选择模式框选或移动模式拖动时误触发 3Dmol 视角旋转
    const onMouseDownGuard = (e: MouseEvent) => {
      const { navMode: curNav } = stateRef.current;
      if (e.button === 2) {
        e.stopImmediatePropagation();
      } else if (curNav === 'move' && e.button === 0) {
        e.stopImmediatePropagation();
      }
    };
    const onMouseMoveGuard = (e: MouseEvent) => {
      const op = dragOpRef.current;
      if (!op) return;
      if (op.moved && (op.kind === 'marquee' || op.kind === 'move' || op.kind === 'orbit')) {
        e.stopImmediatePropagation();
      }
    };
    const onMouseUpGuard = (e: MouseEvent) => {
      const op = dragOpRef.current;
      if (op && op.moved && (op.kind === 'marquee' || op.kind === 'move' || op.kind === 'orbit')) {
        e.stopImmediatePropagation();
      }
    };

    el.addEventListener('wheel', onUnifiedWheel, { passive: false, capture: true });
    el.addEventListener('contextmenu', onContextMenu, { capture: true });
    el.addEventListener('pointerdown', onPointerDown, { capture: true });
    el.addEventListener('mousedown', onMouseDownGuard, { capture: true });
    window.addEventListener('pointermove', onPointerMove, { capture: true });
    window.addEventListener('mousemove', onMouseMoveGuard, { capture: true });
    window.addEventListener('pointerup', onPointerUp, { capture: true });
    window.addEventListener('mouseup', onMouseUpGuard, { capture: true });
    const onBlur = () => {
      stopMoveHold();
      if (moveRightRef.current?.timerId !== null && moveRightRef.current?.timerId !== undefined) {
        window.clearTimeout(moveRightRef.current.timerId);
      }
      if (moveRightRef.current?.isOverview && moveRightRef.current.savedView.length >= 8) {
        viewer.setView(moveRightRef.current.savedView);
        viewer.render();
        setMoveBirdseyeActive(false);
      }
      moveRightRef.current = null;
    };
    window.addEventListener('blur', onBlur);

    const ro = new ResizeObserver(() => {
      viewerRef.current?.resize();
      viewerRef.current?.render();
    });
    ro.observe(el);

    return () => {
      stopMoveHold();
      if (moveRightRef.current?.timerId !== null && moveRightRef.current?.timerId !== undefined) {
        window.clearTimeout(moveRightRef.current.timerId);
      }
      window.removeEventListener('blur', onBlur);
      el.removeEventListener('wheel', onUnifiedWheel, { capture: true });
      el.removeEventListener('contextmenu', onContextMenu, { capture: true });
      el.removeEventListener('pointerdown', onPointerDown, { capture: true });
      el.removeEventListener('mousedown', onMouseDownGuard, { capture: true });
      window.removeEventListener('pointermove', onPointerMove, { capture: true });
      window.removeEventListener('mousemove', onMouseMoveGuard, { capture: true });
      window.removeEventListener('pointerup', onPointerUp, { capture: true });
      window.removeEventListener('mouseup', onMouseUpGuard, { capture: true });
      ro.disconnect();
      viewer.clear();
      viewerRef.current = null;
    };
  }, [placeSeedAtom, commitActiveGraphEdit]);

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
    const renderScene = (sceneGraph: ChemGraph, keepCamera: boolean) => {
      viewer.removeAllLabels();
      viewer.removeAllShapes();
      viewer.removeAllModels();

      if (sceneGraph.atoms.length === 0) {
        viewer.render();
        return;
      }

      const xtbCache =
        xtbImplicitHCacheRef.current && xtbImplicitHCacheRef.current.key === graphTopologyKey(sceneGraph)
          ? xtbImplicitHCacheRef.current.byParent
          : null;
      const mol3dRaw = build3DMolfileFromGraph(
        sceneGraph,
        false,
        hydrogenMode,
        xtbCache,
        customAtomDisplay
      );
      const mol3d = applyDelocalizedPiToSdf(mol3dRaw, sceneGraph, showDelocalizedPi);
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

      const highlightIds = new Set<number>(selectedAtomIds);
      if (selectedAtomId !== null) highlightIds.add(selectedAtomId);

      const pos3Map = buildConsistentPos3Map(sceneGraph.atoms);
      if (showLabels) {
        sceneGraph.atoms.forEach((a) => {
          const sym = elementByNum(a.atomic_num)?.symbol ?? 'C';
          const p = pos3Map.get(a.id) ?? getAtomPos3(a);
          const isSel = highlightIds.has(a.id);
          if (sym !== 'C' || isSel) {
            viewer.addLabel(`${sym}${isSel ? ' *' : ''}`, {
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

      if (showDelocalizedPi) {
        renderDelocalizedPi3DOverlay(viewer, sceneGraph, true, isDarkTheme);
      }

      for (const hid of highlightIds) {
        const selAtom = sceneGraph.atoms.find((a) => a.id === hid);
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
        if (idx >= 0 && idx < sceneGraph.atoms.length) {
          handleAtomClick3D(idx);
        }
      });

      if (!keepCamera && hasAutoZoomedRef.current !== activeNode?.id) {
        viewer.zoomTo();
        viewer.zoom(0.85);
        hasAutoZoomedRef.current = activeNode?.id ?? 'init';
      }
      viewer.render();
    };

    if (!graph) {
      viewer.removeAllLabels();
      viewer.removeAllShapes();
      viewer.removeAllModels();
      viewer.render();
      renderPreviewRef.current = null;
      return;
    }
    renderPreviewRef.current = (previewAtoms) => {
      const savedView = viewer.getView();
      renderScene({ ...graph, atoms: previewAtoms }, true);
      if (savedView) {
        viewer.setView(savedView);
        viewer.render();
      }
    };
    renderScene(graph, false);
  }, [
    graph,
    activeNode?.id,
    selectedAtomId,
    selectedAtomIds,
    showLabels,
    hydrogenMode,
    customAtomDisplay,
    xtbCacheVersion,
    isDarkTheme,
    handleAtomClick3D,
    flashNotice,
  ]);

  // 3D 编辑器全局快捷键（撤销/重做/全选/删除，与 2D 编辑器一致）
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
        } else if (k === 'a') {
          ev.preventDefault();
          const curGraph = stateRef.current.graph;
          if (curGraph) {
            setSelectedAtomIds(curGraph.atoms.map((a) => a.id));
            setSelectedAtomId(curGraph.atoms.length === 1 ? curGraph.atoms[0].id : null);
          }
        }
      } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && stateRef.current.graph) {
        const ids = new Set(stateRef.current.selectedAtomIds);
        if (stateRef.current.selectedAtomId !== null) ids.add(stateRef.current.selectedAtomId);
        if (ids.size > 0) {
          ev.preventDefault();
          const curGraph = stateRef.current.graph;
          commitActiveGraphEdit((draft) => {
            draft.atoms = curGraph.atoms.filter((a) => !ids.has(a.id));
            draft.bonds = curGraph.bonds.filter((b) => !ids.has(b.from) && !ids.has(b.to));
          });
          setSelectedAtomIds([]);
          setSelectedAtomId(null);
        }
      } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        const viewer = viewerRef.current;
        if (viewer) {
          ev.preventDefault();
          const step = ev.shiftKey ? 180 : 90;
          const dx = ev.key === 'ArrowRight' ? -step : ev.key === 'ArrowLeft' ? step : 0;
          const dy = ev.key === 'ArrowDown' ? step : ev.key === 'ArrowUp' ? -step : 0;
          viewer.translate(dx, dy, 0, false);
          viewer.render();
        }
      } else if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === 'v') {
        ev.preventDefault();
        setNavMode('select');
      } else if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === 'h') {
        ev.preventDefault();
        setNavMode('pan');
      } else if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === 'm') {
        ev.preventDefault();
        setNavMode('move');
      } else if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === 'f') {
        ev.preventDefault();
        viewerRef.current?.zoomTo();
        viewerRef.current?.zoom(0.85);
        viewerRef.current?.render();
        setZoomPct3D(100);
      } else if (ev.key === 'Escape') {
        if (showTemplatesPopover) setShowTemplatesPopover(false);
        setSelectedAtomIds([]);
        setSelectedAtomId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, showTemplatesPopover, commitActiveGraphEdit]);

  if (!activeNode || !graph) return null;

  return (
    <div
      className="relative flex-1 min-h-0 w-full h-full overflow-hidden flex flex-col"
      style={{ backgroundColor: viewerBg }}
    >
      {/* 顶部工具栏（与主画布及 2D 节点视图视觉完全统一） */}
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

          <span className="font-semibold cb-text-accent truncate max-w-[200px] px-1" title={activeNode.title}>
            {activeNode.title}
          </span>

          <span className="h-4 w-px bg-slate-800 shrink-0" />

          <button
            type="button"
            onClick={() => void handleRelax3D()}
            disabled={graph.atoms.length < 1 || isRelaxing}
            className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 disabled:opacity-40 text-xs font-medium transition-colors"
            title="调用 xTB (GFN2-xTB) 优化当前显式原子的 3D 立体构型并自动居中"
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
            onClick={handleSaturateAllHydrogens}
            disabled={graph.atoms.length < 1}
            className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 disabled:opacity-40 text-xs font-medium transition-colors"
            title="手动将所有不饱和主族原子补齐显式氢原子与单键（可 Ctrl+Z 撤销）"
          >
            <Plus className="w-3.5 h-3.5" />
            全部补齐氢
          </button>

          <span className="h-4 w-px bg-slate-800 shrink-0" />

          <EditorHydrogenBar />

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

          {(() => {
            const selSet3D = new Set(selectedAtomIds);
            const selBondCount3D = graph
              ? graph.bonds.filter((b) => selSet3D.has(b.from) && selSet3D.has(b.to)).length
              : 0;
            if (selBondCount3D < 2 && !(graph?.custom_pi_systems?.length)) return null;
            return (
              <div className="inline-flex items-center gap-1 pl-1.5 border-l border-slate-800 shrink-0">
                {selBondCount3D >= 2 && (
                  <>
                    <span className="text-[11px] text-slate-400 font-mono">πe</span>
                    <input
                      type="number"
                      min={2}
                      max={64}
                      step={1}
                      value={customPiElectrons3D}
                      onChange={(e) => setCustomPiElectrons3D(e.target.value)}
                      className="w-10 h-7 px-1 rounded bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 text-center"
                      title="输入自定义离域大 π 键电子数"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!graph) return;
                        const piVal = Math.max(2, parseInt(customPiElectrons3D, 10) || selectedAtomIds.length);
                        const sys = buildCustomPiSystemFromSelection(graph, selectedAtomIds, piVal);
                        if (!sys) return;
                        void commitActiveGraphEdit((draft) => {
                          draft.custom_pi_systems = [...(draft.custom_pi_systems ?? []), sys];
                          if (sys.is_ring) {
                            const bSet = new Set(sys.bond_ids);
                            for (const b of draft.bonds) {
                              if (bSet.has(b.id)) b.is_aromatic = true;
                            }
                          }
                        }, `一键芳香化/大 π 键 ${sys.label}`);
                        if (!showDelocalizedPi) toggleDelocalizedPi();
                        setNotice(`已创建大 π 键 ${sys.label}`);
                      }}
                      className="cb-btn-ghost-active h-7 px-2 text-xs font-medium whitespace-nowrap"
                      title="将选中键设为离域大 π 键 / 一键芳香化"
                    >
                      一键芳香化(Π)
                    </button>
                  </>
                )}
                {(graph?.custom_pi_systems?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void commitActiveGraphEdit((draft) => {
                        draft.custom_pi_systems = [];
                      }, '清除自定义大 π 键');
                      setNotice('已清除自定义大 π 键');
                    }}
                    className="cb-btn-ghost h-7 px-1.5 text-[11px] text-slate-400 hover:text-rose-400"
                    title="清除手动添加的自定义大 π 键"
                  >
                    清除Π
                  </button>
                )}
              </div>
            );
          })()}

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
        <div
          ref={containerRef}
          className={`w-full h-full ${
            navMode === 'pan'
              ? 'cursor-grab active:cursor-grabbing'
              : navMode === 'move'
                ? octantCursorClass(moveHoverDir)
                : 'cursor-default'
          }`}
        />
        {moveBirdseyeActive && (
          <div
            data-layer="overlay"
            className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full cb-bg-accent-soft border cb-border-accent-soft cb-text-accent text-xs font-semibold shadow-lg backdrop-blur-md"
          >
            鸟瞰定位中 · 移动鼠标瞄准目标位置，松开右键立即着陆
          </div>
        )}
        {marqueeBox && (
          <div
            className="pointer-events-none absolute z-10 border border-dashed cb-border-accent-soft"
            style={{
              left: marqueeBox.x,
              top: marqueeBox.y,
              width: marqueeBox.w,
              height: marqueeBox.h,
              // 与主画布一致：框选填充必须是半透明，不能用不透明的 cb-bg-accent-soft
              backgroundColor: 'color-mix(in srgb, var(--cb-accent) 10%, transparent)',
            }}
          />
        )}

        {/* 左侧元素栏（2 列紧凑网格，与 2D 编辑器像素级统一） */}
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
                    setNavMode('select');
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
          className="cb-bauhaus-card cb-dock-left absolute left-3 bottom-3 z-20 flex items-center gap-0.5 px-1.5 py-1 bg-slate-900 max-w-[calc(100vw-1.5rem)] overflow-x-auto no-scrollbar"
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
                setNavMode('select');
                setMode(item.id);
                if (item.id !== 'bond') setSelectedAtomId(null);
              }}
              title={item.label}
              className={`h-7 w-7 flex items-center justify-center transition-colors ${
                navMode === 'select' && mode === item.id ? 'cb-block-active font-semibold' : 'cb-btn-ghost'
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

        {/* 右下角 3D 画布操控底栏（与无限画布 / 2D 节点编辑器 100% 统一：选择 / 拖动 / 移动） */}
        <div
          data-layer="toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="cb-bauhaus-card cb-dock-right absolute right-3 bottom-3 z-20 flex items-center gap-0.5 px-1.5 py-1 text-xs max-w-[calc(100vw-1.5rem)] overflow-x-auto no-scrollbar"
        >
          <div className="inline-flex items-center bg-[var(--cb-surface-alt)] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setNavMode('select')}
              className={`inline-flex items-center gap-1 h-6 px-2 font-medium transition-colors ${
                navMode === 'select' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
              }`}
              title="选择模式（V）：左键框选或点击构建原子 · Alt+左键平移原子 · 右键旋转视角"
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span>选择</span>
            </button>
            <button
              type="button"
              onClick={() => setNavMode('pan')}
              className={`inline-flex items-center gap-1 h-6 px-2 font-medium transition-colors ${
                navMode === 'pan' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
              }`}
              title="拖动模式（H）：左键旋转/拖动画布视角 · 右键框选原子"
            >
              <Hand className="w-3.5 h-3.5" />
              <span>拖动</span>
            </button>
            <button
              type="button"
              onClick={() => setNavMode('move')}
              className={`inline-flex items-center gap-1 h-6 px-2 font-medium transition-colors ${
                navMode === 'move' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
              }`}
              title="移动模式（M）：左键按住 8 象限平滑平移相机 · 右键短按瞬移居中 · 右键长按鸟瞰定位着陆（↑↓←→ 方向键平移）"
            >
              <Move className="w-3.5 h-3.5" />
              <span>移动</span>
            </button>
          </div>

          <span className="cb-divider-v" />

          <button
            type="button"
            onClick={() => void handleRelax3D()}
            disabled={graph.atoms.length < 1 || isRelaxing}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
            title="调用 xTB 优化 3D 构型并自动居中"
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
              setSelectedAtomIds(graph.atoms.map((a) => a.id));
              setSelectedAtomId(graph.atoms.length === 1 ? graph.atoms[0].id : null);
            }}
            disabled={graph.atoms.length === 0}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
            title="全选原子（Ctrl+A）"
          >
            <CheckSquare className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setNavMode('select');
              setMode(mode === 'delete' ? 'grow' : 'delete');
              setSelectedAtomId(null);
            }}
            className={`h-7 w-7 inline-flex items-center justify-center transition-colors ${
              navMode === 'select' && mode === 'delete'
                ? 'cb-major-active'
                : 'cb-btn-ghost cb-text-danger hover:cb-text-danger'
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

        {/* 右上角实时 3D 几何内核验证 HUD */}
        <div className="absolute right-3 top-3 z-20 pointer-events-none flex flex-wrap items-center gap-2">
          <div className="cb-bauhaus-card bg-slate-900/90 px-2.5 py-1 text-[11px] text-slate-200 flex items-center gap-2 shadow-lg">
            <span className="font-mono cb-text-accent font-semibold">
              {summary?.formula || '空白'}
            </span>
            <span className="text-slate-400">
              {graph.atoms.length} 原子 · {graph.bonds.length} 键
            </span>
            {graph.atoms.length >= 2 &&
              (audit.badBonds === 0 && audit.stericClashes === 0 ? (
                <span className="inline-flex items-center gap-1 cb-text-success">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  3D 验证通过
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 cb-text-warn">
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
