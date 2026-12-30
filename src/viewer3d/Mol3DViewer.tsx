import { buildEhtMoCube } from './orbitalVolumetric';
import { MoEnergyLadderPanel } from './MoEnergyLadderPanel';
import { resolveSubatomicParticleInfo } from '../kernel/nuclearChemEngine';
import { align3DViewTo2D, applyDelocalizedPiToSdf, renderDelocalizedPi3DOverlay } from './delocalizedPi3D';
import { resolveTheme } from '../theme/themes';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as $3Dmol from '3dmol';
import {
  ArrowDown,
  ArrowUp,
  Atom,
  Box,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Loader2,
  Maximize2,
  Orbit,
  PanelRightClose,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Ruler,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { solveHuckelMO } from '../kernel/quantumEngine';
import { MANUAL_OPT_ENGINE_SPECS } from '../kernel/computeEngineScheduler';
import {
  getEngineCapabilities,
  getOrcaStatus,
  isTauriRuntime,
  runOrcaJob,
  fetchCubeBlobText,
  runXtbFreqCube,
  saveTextFile,
} from '../kernel/kernelBridge';
import type { ChemGraph } from '../kernel/types';
import {
  useWorkspaceStore,
  type OrbitalOverlay3D,
  type RenderStyle3D,
  type SurfaceMode3D,
} from '../store/useWorkspaceStore';
import {
  exportGaussianInput,
  exportOrcaInput,
} from './orbitalVolumetric';
import { parseSdfAtoms3D, sdfToAllAtomXyz } from './trajectoryBuilder';
import {
  buildVibrationFramesXyz,
  parseQuantumVibrationFile,
  synthesizeApproxVibrationModes,
  type ParsedVibrationDataset,
} from './vibrationEngine';

// 强制 3Dmol.js 使用同步表面网格计算，彻底规避 Vite 生产压缩后 Blob SurfaceWorker 抛错导致 VdW / 极性面空白的问题
try {
  ($3Dmol as unknown as { setSyncSurface?: (v: boolean) => void }).setSyncSurface?.(true);
} catch {
  // ignore
}

const PAULING_EN: Record<string, number> = {
  H: 2.2, Li: 0.98, Be: 1.57, B: 2.04, C: 2.55, N: 3.04, O: 3.44, F: 3.98,
  Na: 0.93, Mg: 1.31, Al: 1.61, Si: 1.9, P: 2.19, S: 2.58, Cl: 3.16,
  K: 0.82, Ca: 1.0, Ti: 1.54, Fe: 1.83, Co: 1.88, Ni: 1.91, Cu: 1.9, Zn: 1.65,
  Br: 2.96, Pd: 2.2, Ag: 1.93, I: 2.66, Pt: 2.28, Au: 2.54,
};

/** 基于 3D SDF 含氢全原子拓扑计算 Gasteiger-Marsili 近似部分电荷（用于 3D ESP 极性表面着色） */
function computeSdfPartialCharges(sdf: string): number[] {
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 5) return [];
  const countsLine = lines[3];
  const nAtoms = parseInt(countsLine.slice(0, 3).trim(), 10);
  const nBonds = parseInt(countsLine.slice(3, 6).trim(), 10);
  if (!Number.isFinite(nAtoms) || nAtoms <= 0) return [];

  const elems: string[] = [];
  const formalCharges: number[] = [];
  for (let i = 0; i < nAtoms; i++) {
    const line = lines[4 + i] ?? '';
    elems.push(line.slice(31, 34).trim() || 'C');
    const chgCode = parseInt(line.slice(36, 39).trim(), 10);
    const fc = chgCode >= 1 && chgCode <= 7 ? 4 - chgCode : 0;
    formalCharges.push(fc);
  }

  // 解析 M  CHG 覆盖形式电荷
  for (let i = 4 + nAtoms + Math.max(0, nBonds); i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.startsWith('M  END')) break;
    if (line.startsWith('M  CHG')) {
      const parts = line.slice(6).trim().split(/\s+/).map(Number);
      const count = parts[0] || 0;
      for (let k = 0; k < count; k++) {
        const idx = (parts[1 + k * 2] || 0) - 1;
        const val = parts[2 + k * 2] || 0;
        if (idx >= 0 && idx < nAtoms) formalCharges[idx] = val;
      }
    }
  }

  const adj: Array<Array<{ to: number; order: number }>> = Array.from({ length: nAtoms }, () => []);
  for (let i = 0; i < nBonds; i++) {
    const line = lines[4 + nAtoms + i] ?? '';
    const a1 = parseInt(line.slice(0, 3).trim(), 10) - 1;
    const a2 = parseInt(line.slice(3, 6).trim(), 10) - 1;
    const ord = parseInt(line.slice(6, 9).trim(), 10) || 1;
    if (a1 >= 0 && a1 < nAtoms && a2 >= 0 && a2 < nAtoms) {
      adj[a1].push({ to: a2, order: ord });
      adj[a2].push({ to: a1, order: ord });
    }
  }

  const q = formalCharges.map((fc) => fc * 0.65);
  const baseEn = elems.map((el) => PAULING_EN[el] ?? 2.4);

  // 6 轮阻尼电负性均衡迭代
  for (let iter = 0; iter < 6; iter++) {
    const damp = Math.pow(0.5, iter + 1);
    const dq = new Array<number>(nAtoms).fill(0);
    for (let i = 0; i < nAtoms; i++) {
      const chiI = baseEn[i] + 1.45 * q[i];
      for (const { to: j, order } of adj[i]) {
        if (j <= i) continue;
        const chiJ = baseEn[j] + 1.45 * q[j];
        const bondFactor = order >= 2 ? 1.15 : 1.0;
        const shift = ((chiJ - chiI) / 3.8) * damp * bondFactor;
        dq[i] += shift;
        dq[j] -= shift;
      }
    }
    for (let i = 0; i < nAtoms; i++) q[i] += dq[i];
  }
  return q;
}

/** 将部分电荷 q ∈ [-0.4, +0.4] 映射为标准科学 ESP 红(δ⁻) - 浅灰(0) - 蓝(δ⁺) 渐变色 */
function espChargeToHex(q: number): string {
  const clamped = Math.max(-0.42, Math.min(0.42, q));
  const t = clamped / 0.42; // -1 (红 δ⁻) .. 0 (中性) .. +1 (蓝 δ⁺)
  const lerp = (a: number, b: number, f: number) => Math.round(a + (b - a) * f);
  let r: number;
  let g: number;
  let b: number;
  if (t < 0) {
    const f = -t;
    // 中性 #e5e7eb -> 负电深红 #dc2626
    r = lerp(229, 220, f);
    g = lerp(231, 38, f);
    b = lerp(235, 38, f);
  } else {
    const f = t;
    // 中性 #e5e7eb -> 正电深蓝 #2563eb
    r = lerp(229, 37, f);
    g = lerp(231, 99, f);
    b = lerp(235, 235, f);
  }
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

interface HeavyBondMeasure {
  length: number;
  mid: { x: number; y: number; z: number };
}

/** 直接从 3D SDF 坐标计算每条重原子化学键的真实 3D 欧氏距离（Å），确保所见即所算 */
function extractHeavyBondMeasures(sdf: string): HeavyBondMeasure[] {
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 5) return [];
  const countsLine = lines[3];
  const nAtoms = parseInt(countsLine.slice(0, 3).trim(), 10);
  const nBonds = parseInt(countsLine.slice(3, 6).trim(), 10);
  if (!Number.isFinite(nAtoms) || !Number.isFinite(nBonds) || nAtoms <= 0) return [];

  const atoms: Array<{ x: number; y: number; z: number; elem: string }> = [];
  for (let i = 0; i < nAtoms; i++) {
    const line = lines[4 + i];
    if (!line) break;
    const x = parseFloat(line.slice(0, 10).trim());
    const y = parseFloat(line.slice(10, 20).trim());
    const z = parseFloat(line.slice(20, 30).trim());
    const elem = line.slice(31, 34).trim();
    atoms.push({ x, y, z, elem });
  }

  const out: HeavyBondMeasure[] = [];
  for (let i = 0; i < nBonds; i++) {
    const line = lines[4 + nAtoms + i];
    if (!line) break;
    const a1 = parseInt(line.slice(0, 3).trim(), 10) - 1;
    const a2 = parseInt(line.slice(3, 6).trim(), 10) - 1;
    const p1 = atoms[a1];
    const p2 = atoms[a2];
    if (!p1 || !p2) continue;
    if (p1.elem === 'H' || p2.elem === 'H') continue;
    const length = Math.hypot(p1.x - p2.x, p1.y - p2.y, p1.z - p2.z);
    out.push({
      length,
      mid: {
        x: (p1.x + p2.x) / 2,
        y: (p1.y + p2.y) / 2,
        z: (p1.z + p2.z) / 2,
      },
    });
  }
  return out;
}

/**
 * 渲染真实的 3D 体积波函数等值面 (.cube)：
 * 优先调用 3Dmol.js addVolumetricData 渲染正/负相位半透明等值面（支持外部 ORCA/Gaussian/Multiwfn .cube 或内置 Hückel Slater 2p_z 体积网格），
 * 仅在无法构造网格时退化为球瓣近似。
 */
function renderOrbitalVolumetricOrLobes(
  viewer: $3Dmol.GLViewer,
  graph: ChemGraph,
  sdf: string,
  mode: OrbitalOverlay3D,
  isoval: number,
  customCube?: string | null
) {
  const cubeText = customCube || null;

  if (cubeText) {
    try {
      const vAny = viewer as unknown as {
        addVolumetricData: (
          data: string,
          format: string,
          spec: Record<string, unknown>
        ) => void;
      };
      vAny.addVolumetricData(cubeText, 'cube', {
        isoval: Math.abs(isoval),
        color: '#38bdf8',
        opacity: 0.72,
        smoothness: 2,
      });
      vAny.addVolumetricData(cubeText, 'cube', {
        isoval: -Math.abs(isoval),
        color: '#fb7185',
        opacity: 0.72,
        smoothness: 2,
      });
      return;
    } catch {
      // Fallback to discrete p_z lobes below
    }
  }

  if (mode === 'none') return;
  const huckel = solveHuckelMO(graph);
  if (!huckel.hasPiSystem) return;
  const sdfHeavy = parseSdfAtoms3D(sdf).filter((a) => a.symbol !== 'H');
  if (sdfHeavy.length === 0) return;

  let nx = 0;
  let ny = 0;
  let nz = 1;
  if (sdfHeavy.length >= 3) {
    const p0 = sdfHeavy[0];
    const p1 = sdfHeavy[1];
    const p2 = sdfHeavy[2];
    const ux = p1.x - p0.x;
    const uy = p1.y - p0.y;
    const uz = p1.z - p0.z;
    const vx = p2.x - p0.x;
    const vy = p2.y - p0.y;
    const vz = p2.z - p0.z;
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    const norm = Math.hypot(cx, cy, cz);
    if (norm > 1e-4) {
      nx = cx / norm;
      ny = cy / norm;
      nz = cz / norm;
    }
  }

  const graphHeavyIndex = new Map<number, number>();
  let hIdx = 0;
  for (const a of graph.atoms) {
    if (a.atomic_num !== 1) {
      graphHeavyIndex.set(a.id, hIdx++);
    }
  }

  for (const m of huckel.atomMetrics) {
    const coeff = mode === 'homo' ? m.homoCoeff : m.lumoCoeff;
    const absC = Math.abs(coeff);
    if (absC < 0.08) continue;
    const idx = graphHeavyIndex.get(m.atomId);
    if (idx === undefined || idx >= sdfHeavy.length) continue;
    const pos = sdfHeavy[idx];
    const radius = 0.25 + absC * 0.72;
    const dist = radius * 0.85;
    const posColor = coeff >= 0 ? '#38bdf8' : '#fb7185';
    const negColor = coeff >= 0 ? '#fb7185' : '#38bdf8';

    viewer.addSphere({
      center: { x: pos.x + nx * dist, y: pos.y + ny * dist, z: pos.z + nz * dist },
      radius,
      color: posColor,
      opacity: 0.62,
    });
    viewer.addSphere({
      center: { x: pos.x - nx * dist, y: pos.y - ny * dist, z: pos.z - nz * dist },
      radius,
      color: negColor,
      opacity: 0.62,
    });
  }
}

export const Mol3DViewer: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<$3Dmol.GLViewer | null>(null);
  const cubeFileRef = useRef<HTMLInputElement | null>(null);

  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const selectedNodeIds = useWorkspaceStore((s) => s.selectedNodeIds);
  const lastSandboxReport = useWorkspaceStore((s) => s.lastSandboxReport);
  const selectNode = useWorkspaceStore((s) => s.selectNode);
  const playEdge3DTrajectory = useWorkspaceStore((s) => s.playEdge3DTrajectory);
  const inspectedIntermediate = useWorkspaceStore((s) => s.inspectedIntermediate);
  const active3DSdf = useWorkspaceStore((s) => s.active3DSdf);
  const active3DTargetKey = useWorkspaceStore((s) => s.active3DTargetKey);
  const active3DSource = useWorkspaceStore((s) => s.active3DSource);
  const active3DError = useWorkspaceStore((s) => s.active3DError);
  const is3DLoading = useWorkspaceStore((s) => s.is3DLoading);
  const isXtbRunning = useWorkspaceStore((s) => s.isXtbRunning);
  const renderStyle = useWorkspaceStore((s) => s.renderStyle3D);
  const viewer3dLowPower = useWorkspaceStore((s) => s.viewer3dLowPower);
  const surfaceMode = useWorkspaceStore((s) => s.surfaceMode3D);
  const showHydrogens = useWorkspaceStore((s) => s.showHydrogens3D);
  const showBondLengths = useWorkspaceStore((s) => s.showBondLengths3D);
  const showDelocalizedPi = useWorkspaceStore((s) => s.showDelocalizedPi);
  const orbitalOverlay3D = useWorkspaceStore((s) => s.orbitalOverlay3D);
  const selectedMoIndex3D = useWorkspaceStore((s) => s.selectedMoIndex3D);
  const show2dFmoOverlay = useWorkspaceStore((s) => s.show2dFmoOverlay);
  const customCubeData = useWorkspaceStore((s) => s.customCubeData);
  const customCubeIsoval = useWorkspaceStore((s) => s.customCubeIsoval);
  const activeTrajectory = useWorkspaceStore((s) => s.activeTrajectory);

  const setRenderStyle = useWorkspaceStore((s) => s.setRenderStyle3D);
  const setSurfaceMode = useWorkspaceStore((s) => s.setSurfaceMode3D);
  const toggleHydrogens = useWorkspaceStore((s) => s.toggleHydrogens3D);
  const toggleBondLengths = useWorkspaceStore((s) => s.toggleBondLengths3D);
  const setOrbitalOverlay3D = useWorkspaceStore((s) => s.setOrbitalOverlay3D);
  const setSelectedMoIndex3D = useWorkspaceStore((s) => s.setSelectedMoIndex3D);
  const toggle2dFmoOverlay = useWorkspaceStore((s) => s.toggle2dFmoOverlay);
  const setCustomCubeData = useWorkspaceStore((s) => s.setCustomCubeData);
  const setCustomCubeIsoval = useWorkspaceStore((s) => s.setCustomCubeIsoval);
  const setActiveTrajectory = useWorkspaceStore((s) => s.setActiveTrajectory);
  const isRefiningTrajectoryXtb = useWorkspaceStore((s) => s.isRefiningTrajectoryXtb);
  const xtbPathProgress = useWorkspaceStore((s) => s.xtbPathProgress);
  const refineActiveTrajectoryWithXtbPath = useWorkspaceStore((s) => s.refineActiveTrajectoryWithXtbPath);
  const toggle3DDrawer = useWorkspaceStore((s) => s.toggle3DDrawer);
  const triggerXtbRefine = useWorkspaceStore((s) => s.triggerXtbRefine);
  const computeSettings = useWorkspaceStore((s) => s.computeSettings);
  const toggleManualOptEngine = useWorkspaceStore((s) => s.toggleManualOptEngine);
  const computeQueueProgress = useWorkspaceStore((s) => s.computeQueueProgress);
  const cancelComputeQueue = useWorkspaceStore((s) => s.cancelComputeQueue);
  const xtbCustomPath = useWorkspaceStore((s) => s.xtbCustomPath);
  const themeId = useWorkspaceStore((s) => s.themeId);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const themeObj = resolveTheme(themeId, customColors);
  const viewerBg = themeObj.viewer3dBg;
  const isDarkTheme = themeObj.isDark;

  const [trajFrame, setTrajFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const lastFramedKeyRef = useRef<string | null>(null);
  const [vibDataset, setVibDataset] = useState<ParsedVibrationDataset | null>(null);
  const [vibModeIdx, setVibModeIdx] = useState(0);
  const [vibFrame, setVibFrame] = useState(0);
  const [showMoLadder, setShowMoLadder] = useState(false);
  const [workerHuckelCube, setWorkerHuckelCube] = useState<string | null>(null);
  const [vibPlaying, setVibPlaying] = useState(true);
  const [autoSpin, setAutoSpin] = useState(false);

  const toggleAutoSpin = useCallback(() => {
    setAutoSpin((prev) => {
      const next = !prev;
      try {
        (viewerRef.current as unknown as { spin?: (axis: string | boolean, speed?: number) => void })?.spin?.(
          next ? 'y' : false,
          next ? 0.8 : undefined
        );
      } catch {
        // ignore
      }
      return next;
    });
  }, []);
  const [vibAmp, setVibAmp] = useState(0.42);
  const [quantumBusy, setQuantumBusy] = useState<'xtb-freq' | 'orca' | null>(null);
  const [quantumMsg, setQuantumMsg] = useState<string | null>(null);
  const [xtbReady, setXtbReady] = useState<boolean | null>(null);
  const [orcaReady, setOrcaReady] = useState<boolean | null>(null);
  const [showMoreQuantum, setShowMoreQuantum] = useState(false);
  const [showManualEngineMenu, setShowManualEngineMenu] = useState(false);
  const manualEngineMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showManualEngineMenu) return;
    const onDown = (e: MouseEvent) => {
      if (manualEngineMenuRef.current && !manualEngineMenuRef.current.contains(e.target as Node)) {
        setShowManualEngineMenu(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [showManualEngineMenu]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void getEngineCapabilities(xtbCustomPath).then((caps) => setXtbReady(caps.xtb.available));
    void getOrcaStatus().then((st) => setOrcaReady(st.available));
  }, [xtbCustomPath]);

  const activeNode = inspectedIntermediate
    ? {
        id: inspectedIntermediate.id,
        title: inspectedIntermediate.title,
        graph: inspectedIntermediate.graph,
      }
    : doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  const polymerOligomerUnits = useWorkspaceStore((s) => s.polymerOligomerUnits);
  const subatomicParticleInfo = React.useMemo(() => {
    if (
      activeNode?.graph &&
      activeNode.graph.atoms.length > 0 &&
      activeNode.graph.atoms.every((a) => a.atomic_num <= 0 && !a.r_group_label?.trimStart().startsWith('*'))
    ) {
      const pAtom = activeNode.graph.atoms[0];
      return resolveSubatomicParticleInfo(pAtom, pAtom.formal_charge, activeNode.title);
    }
    return null;
  }, [activeNode?.graph, activeNode?.title]);
  const isPolymer3DNode = Boolean(
    activeNode?.graph &&
      activeNode.graph.atoms.filter((a) => a.atomic_num <= 0 && a.r_group_label?.trimStart().startsWith('*')).length >= 2
  );
  const isSubatomicParticleNode = Boolean(subatomicParticleInfo);

  useEffect(() => {
    if (customCubeData || !active3DSdf || !activeNode?.graph || orbitalOverlay3D === 'none') {
      setWorkerHuckelCube(null);
      return;
    }
    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        const cube = buildEhtMoCube(activeNode.graph, active3DSdf, {
          mode: orbitalOverlay3D,
          orbitalIndex: selectedMoIndex3D,
          gridN: 22,
        });
        if (!cancelled) setWorkerHuckelCube(cube);
      } catch {
        if (!cancelled) setWorkerHuckelCube(null);
      }
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [activeNode?.graph, active3DSdf, orbitalOverlay3D, selectedMoIndex3D, customCubeData]);

  const applyStyle = useCallback(
    (
      viewer: $3Dmol.GLViewer,
      style: RenderStyle3D,
      withH: boolean,
      surface: SurfaceMode3D,
      sdf: string,
      withBondLengths: boolean,
      orbMode: OrbitalOverlay3D,
      isoval: number,
      customCube?: string | null,
      graph?: ChemGraph
    ) => {
      viewer.setStyle({}, {});
      viewer.removeAllSurfaces();
      viewer.removeAllLabels();
      viewer.removeAllShapes();
      const sel = withH ? {} : { elem: 'H', invert: true };

      if (style === 'ball-stick') {
        viewer.setStyle(sel, {
          stick: { radius: 0.14, colorscheme: 'Jmol' },
          sphere: { scale: 0.28, colorscheme: 'Jmol' },
        });
      } else if (style === 'sphere') {
        viewer.setStyle(sel, { sphere: { scale: 0.92, colorscheme: 'Jmol' } });
      } else {
        viewer.setStyle(sel, { stick: { radius: 0.18, colorscheme: 'Jmol' } });
        // 棒状模式兜底：3Dmol.js 的 stick 仅渲染化学键圆柱，无键单原子（如金属单质、裸离子或单原子片段）需补球显示以防隐身
        try {
          const matchedAtoms = (viewer.selectedAtoms(sel) as Array<{ serial?: number; bonds?: unknown[] }>) ?? [];
          const unbondedSerials = matchedAtoms
            .filter((a) => !a.bonds || a.bonds.length === 0)
            .map((a) => a.serial)
            .filter((s): s is number => typeof s === 'number');
          for (const serial of unbondedSerials) {
            viewer.setStyle(
              { serial },
              { sphere: { scale: 0.30, colorscheme: 'Jmol' } }
            );
          }
        } catch {
          // ignore
        }
      }

      // 离子键灰色虚线渲染：
      // 1) 从 SDF M  CHG 与 graph 共同解析形式电荷，确保与含氢 3Dmol 原子索引一致；
      // 2) 严格执行 3D 线段防遮挡检测（禁止虚线穿过第三方原子）；
      // 3) 优先 1 对 1 电荷均衡配对，合理距离上限 <= 3.6 Å（近距螯合副配位 <= 3.1 Å，绝不拉出穿模长虚线）。
      if (style !== 'sphere') {
        try {
          const allAtoms = (viewer.selectedAtoms(sel) as Array<{
            serial?: number;
            index?: number;
            elem?: string;
            x?: number;
            y?: number;
            z?: number;
            bonds?: number[];
          }>) ?? [];
          const sdfFormalCharges: number[] = [];
          if (sdf) {
            const sLines = sdf.split(/\r?\n/);
            if (sLines.length >= 5) {
              const nA = parseInt(sLines[3].slice(0, 3).trim(), 10);
              const nB = parseInt(sLines[3].slice(3, 6).trim(), 10);
              if (Number.isFinite(nA) && nA > 0) {
                for (let k = 0; k < nA; k++) {
                  const chgCode = parseInt((sLines[4 + k] ?? '').slice(36, 39).trim(), 10);
                  sdfFormalCharges.push(chgCode >= 1 && chgCode <= 7 ? 4 - chgCode : 0);
                }
                for (let k = 4 + nA + Math.max(0, nB); k < sLines.length; k++) {
                  const ln = sLines[k];
                  if (!ln || ln.startsWith('M  END')) break;
                  if (ln.startsWith('M  CHG')) {
                    const parts = ln.slice(6).trim().split(/\s+/).map(Number);
                    const cnt = parts[0] || 0;
                    for (let m = 0; m < cnt; m++) {
                      const aIdx = (parts[1 + m * 2] || 0) - 1;
                      const val = parts[2 + m * 2] || 0;
                      if (aIdx >= 0 && aIdx < sdfFormalCharges.length) sdfFormalCharges[aIdx] = val;
                    }
                  }
                }
              }
            }
          }

          const METAL_ELEMS = new Set([
            'Li', 'Na', 'K', 'Rb', 'Cs', 'Be', 'Mg', 'Ca', 'Sr', 'Ba',
            'Al', 'Fe', 'Cu', 'Zn', 'Ag', 'Mn', 'Cr', 'Co', 'Ni', 'Pd', 'Pt', 'Ti', 'Sn', 'Pb',
          ]);
          const ANION_ELEMS = new Set(['O', 'N', 'F', 'Cl', 'Br', 'I', 'S', 'C']);
          const graphCharges = graph?.atoms ?? [];
          const cations: Array<{ x: number; y: number; z: number; idx: number; bonded: Set<number> }> = [];
          const anions: Array<{ x: number; y: number; z: number; idx: number; bonded: Set<number> }> = [];
          for (let i = 0; i < allAtoms.length; i++) {
            const a = allAtoms[i];
            if (typeof a.x !== 'number' || typeof a.y !== 'number' || typeof a.z !== 'number') continue;
            const idx = typeof a.index === 'number' ? a.index : i;
            const fc =
              idx < sdfFormalCharges.length
                ? sdfFormalCharges[idx]
                : (graphCharges[idx]?.formal_charge ?? 0);
            const elem = a.elem || '';
            const bonded = new Set<number>(Array.isArray(a.bonds) ? a.bonds : []);
            const isUnbonded = bonded.size === 0;
            if (fc > 0 || (isUnbonded && METAL_ELEMS.has(elem))) {
              cations.push({ x: a.x, y: a.y, z: a.z, idx, bonded });
            } else if (fc < 0 || (isUnbonded && ANION_ELEMS.has(elem))) {
              anions.push({ x: a.x, y: a.y, z: a.z, idx, bonded });
            }
          }

          // 3D 线段遮挡检测：若两原子连线在中间段穿过任意第三方原子，则不画穿模虚线
          const isSegmentOccluded = (
            a: { x: number; y: number; z: number; idx: number },
            b: { x: number; y: number; z: number; idx: number }
          ): boolean => {
            const abx = b.x - a.x;
            const aby = b.y - a.y;
            const abz = b.z - a.z;
            const ab2 = abx * abx + aby * aby + abz * abz;
            if (ab2 < 1e-4) return false;
            for (let k = 0; k < allAtoms.length; k++) {
              const o = allAtoms[k];
              if (typeof o.x !== 'number' || typeof o.y !== 'number' || typeof o.z !== 'number') continue;
              const oIdx = typeof o.index === 'number' ? o.index : k;
              if (oIdx === a.idx || oIdx === b.idx) continue;
              const t = ((o.x - a.x) * abx + (o.y - a.y) * aby + (o.z - a.z) * abz) / ab2;
              if (t <= 0.1 || t >= 0.9) continue;
              const cx = a.x + t * abx;
              const cy = a.y + t * aby;
              const cz = a.z + t * abz;
              const dPerp = Math.hypot(o.x - cx, o.y - cy, o.z - cz);
              const hitRadius = o.elem === 'H' ? 0.65 : 1.02;
              if (dPerp < hitRadius) return true;
            }
            return false;
          };

          if (cations.length > 0 && anions.length > 0) {
            // 计算共价连通分量 ID（按碎片维度追踪配位，杜绝多阴离子盐如 KAl(SO₄)₂ / Al₂(SO₄)₃ 中
            // 多个阳离子全挤向同一个硫酸根而把另一硫酸根彻底孤立）
            const atomIdxList: number[] = [];
            const bondMap = new Map<number, number[]>();
            for (let i = 0; i < allAtoms.length; i++) {
              const a = allAtoms[i];
              const idx = typeof a.index === 'number' ? a.index : i;
              atomIdxList.push(idx);
              bondMap.set(idx, Array.isArray(a.bonds) ? a.bonds : []);
            }
            const compOfAtom = new Map<number, number>();
            let nextComp = 0;
            for (const startIdx of atomIdxList) {
              if (compOfAtom.has(startIdx)) continue;
              const cid = nextComp++;
              const q = [startIdx];
              compOfAtom.set(startIdx, cid);
              while (q.length > 0) {
                const cur = q.shift()!;
                for (const nb of bondMap.get(cur) ?? []) {
                  if (!compOfAtom.has(nb)) {
                    compOfAtom.set(nb, cid);
                    q.push(nb);
                  }
                }
              }
            }

            const drawnPairs = new Set<string>();
            const anionAtomAssignedCount = new Map<number, number>();
            const anionCompAssignedCount = new Map<number, number>();
            const cationAssignedCount = new Map<number, number>();
            const drawIonicDash = (
              cat: (typeof cations)[number],
              an: (typeof anions)[number]
            ) => {
              const pKey = cat.idx < an.idx ? `${cat.idx}-${an.idx}` : `${an.idx}-${cat.idx}`;
              if (drawnPairs.has(pKey)) return;
              drawnPairs.add(pKey);
              anionAtomAssignedCount.set(an.idx, (anionAtomAssignedCount.get(an.idx) ?? 0) + 1);
              const aComp = compOfAtom.get(an.idx) ?? an.idx;
              anionCompAssignedCount.set(aComp, (anionCompAssignedCount.get(aComp) ?? 0) + 1);
              cationAssignedCount.set(cat.idx, (cationAssignedCount.get(cat.idx) ?? 0) + 1);
              viewer.addCylinder({
                start: { x: cat.x, y: cat.y, z: cat.z },
                end: { x: an.x, y: an.y, z: an.z },
                radius: 0.052,
                dashed: true,
                dashLength: 0.17,
                gapLength: 0.14,
                color: '#94a3b8',
                fromCap: 1,
                toCap: 1,
              } as unknown as Record<string, unknown>);
            };

            // 第一轮：优先覆盖尚未建立配位的阴离子碎片，为每个阳离子匹配主配位（<= 4.6 Å 且无遮挡）
            for (const cat of cations) {
              const catComp = compOfAtom.get(cat.idx) ?? -1;
              const cands = anions
                .filter((an) => {
                  if (cat.idx === an.idx || cat.bonded.has(an.idx)) return false;
                  return (compOfAtom.get(an.idx) ?? -2) !== catComp;
                })
                .map((an) => ({
                  an,
                  aComp: compOfAtom.get(an.idx) ?? an.idx,
                  d: Math.hypot(cat.x - an.x, cat.y - an.y, cat.z - an.z),
                }))
                .filter((c) => c.d <= 4.6 && !isSegmentOccluded(cat, c.an))
                .sort((x, y) => {
                  const cx = anionCompAssignedCount.get(x.aComp) ?? 0;
                  const cy = anionCompAssignedCount.get(y.aComp) ?? 0;
                  if (cx !== cy && x.d <= 4.0 && y.d <= 4.0) return cx - cy;
                  const ax = anionAtomAssignedCount.get(x.an.idx) ?? 0;
                  const ay = anionAtomAssignedCount.get(y.an.idx) ?? 0;
                  if (ax !== ay && x.d <= 3.6 && y.d <= 3.6) return ax - ay;
                  return x.d - y.d;
                });
              if (cands.length > 0) {
                drawIonicDash(cat, cands[0].an);
                const linkedComps = new Set<number>([cands[0].aComp]);
                // 第二轮：补充多中心桥连配位（不同阴离子碎片 <= 3.8 Å）与近距双齿螯合（同碎片 <= 3.15 Å）
                for (let ci = 1; ci < cands.length; ci++) {
                  const c = cands[ci];
                  const isNewAnionComp = !linkedComps.has(c.aComp);
                  if ((isNewAnionComp && c.d <= 3.8) || (!isNewAnionComp && c.d <= 3.15)) {
                    drawIonicDash(cat, c.an);
                    linkedComps.add(c.aComp);
                  }
                }
              }
            }

            // 第三轮（全局碎片完整性保障）：确保每一个独立阴离子碎片（如 KAl(SO₄)₂ 的第二个 SO₄²⁻）
            // 都至少与最近的阳离子建立配位虚线，绝不遗留孤立阴离子碎片
            const distinctAnionComps = new Set<number>(
              anions.map((an) => compOfAtom.get(an.idx) ?? an.idx)
            );
            for (const aComp of distinctAnionComps) {
              if ((anionCompAssignedCount.get(aComp) ?? 0) > 0) continue;
              const compAnions = anions.filter((an) => (compOfAtom.get(an.idx) ?? an.idx) === aComp);
              const pairs: Array<{ cat: (typeof cations)[number]; an: (typeof anions)[number]; d: number; occ: boolean }> = [];
              for (const an of compAnions) {
                for (const cat of cations) {
                  if ((compOfAtom.get(cat.idx) ?? -1) === aComp || cat.bonded.has(an.idx)) continue;
                  const d = Math.hypot(cat.x - an.x, cat.y - an.y, cat.z - an.z);
                  if (d <= 6.5) {
                    pairs.push({ cat, an, d, occ: isSegmentOccluded(cat, an) });
                  }
                }
              }
              pairs.sort((x, y) => {
                if (x.occ !== y.occ) return x.occ ? 1 : -1;
                return x.d - y.d;
              });
              if (pairs.length > 0) {
                drawIonicDash(pairs[0].cat, pairs[0].an);
              }
            }

            // 第四轮：若仍有游离阳离子未连线，为其匹配最近无共价键的异碎片阴离子（<= 6.5 Å）
            for (const cat of cations) {
              if ((cationAssignedCount.get(cat.idx) ?? 0) > 0) continue;
              const catComp = compOfAtom.get(cat.idx) ?? -1;
              const fallback = anions
                .filter((an) => (compOfAtom.get(an.idx) ?? -2) !== catComp && !cat.bonded.has(an.idx))
                .map((an) => ({ an, d: Math.hypot(cat.x - an.x, cat.y - an.y, cat.z - an.z), occ: isSegmentOccluded(cat, an) }))
                .filter((c) => c.d <= 6.5)
                .sort((x, y) => (x.occ !== y.occ ? (x.occ ? 1 : -1) : x.d - y.d));
              if (fallback.length > 0) {
                drawIonicDash(cat, fallback[0].an);
              }
            }
          }
        } catch {
          // ignore ionic dashed cylinder error
        }
      }

      if (surface === 'vdw' || surface === 'esp') {
        try {
          ($3Dmol as unknown as { setSyncSurface?: (v: boolean) => void }).setSyncSurface?.(true);
        } catch {
          // ignore
        }
        let surfPromise: unknown = null;
        if (surface === 'vdw') {
          surfPromise = viewer.addSurface(
            $3Dmol.SurfaceType.VDW,
            {
              opacity: isDarkTheme ? 0.44 : 0.40,
              color: isDarkTheme ? '#cbd5e1' : '#475569',
            },
            sel
          );
        } else {
          const charges = sdf ? computeSdfPartialCharges(sdf) : [];
          surfPromise = viewer.addSurface(
            $3Dmol.SurfaceType.VDW,
            {
              opacity: 0.72,
              colorfunc: (atom: { index?: number; serial?: number; elem?: string }) => {
                const idx = typeof atom.index === 'number'
                  ? atom.index
                  : typeof atom.serial === 'number'
                    ? atom.serial - 1
                    : -1;
                if (idx >= 0 && idx < charges.length) {
                  return espChargeToHex(charges[idx]);
                }
                const en = PAULING_EN[atom.elem || 'C'] ?? 2.55;
                return espChargeToHex((2.55 - en) * 0.35);
              },
            } as unknown as Record<string, unknown>,
            sel
          );
        }
        if (surfPromise && typeof (surfPromise as Promise<unknown>).then === 'function') {
          void (surfPromise as Promise<unknown>).then(() => {
            viewer.render();
          });
        }
      }

      if (withBondLengths && sdf) {
        const measures = extractHeavyBondMeasures(sdf);
        for (const m of measures) {
          viewer.addLabel(`${m.length.toFixed(2)} Å`, {
            position: m.mid,
            fontSize: 11,
            fontColor: '#f8fafc',
            backgroundColor: '#0f172a',
            backgroundOpacity: 0.78,
            borderThickness: 0.5,
            borderColor: '#38bdf8',
            inFront: true,
          });
        }
      }

      if (customCube || (graph && sdf && orbMode !== 'none')) {
        renderOrbitalVolumetricOrLobes(
          viewer,
          graph!,
          sdf,
          orbMode,
          isoval,
          customCube
        );
      }

      if (style !== 'sphere' && showDelocalizedPi && graph) {
        renderDelocalizedPi3DOverlay(viewer, graph, true, isDarkTheme, style);
      }

      viewer.render();
    },
    [isDarkTheme, showDelocalizedPi]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const viewer = $3Dmol.createViewer(el, {
      backgroundColor: viewerBg,
      antialias: !viewer3dLowPower,
    });
    viewerRef.current = viewer;

    // 统一 3D 滚轮缩放方向与主画布一致（向上滚 deltaY < 0 放大，向下滚 deltaY > 0 缩小）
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

  // Reset frame & auto-play when new trajectory arrives
  useEffect(() => {
    if (activeTrajectory) {
      setTrajFrame(0);
      setIsPlaying(true);
    }
  }, [activeTrajectory]);

  // Trajectory animation playback timer
  useEffect(() => {
    if (!activeTrajectory || !isPlaying) return;
    const total = activeTrajectory.trajectory.frameCount;
    const timer = window.setInterval(() => {
      setTrajFrame((f) => (f + 1) % total);
    }, 100);
    return () => window.clearInterval(timer);
  }, [activeTrajectory, isPlaying]);

  // Clear local approximate vibration preview when switching molecule
  useEffect(() => {
    setVibDataset(null);
    setVibModeIdx(0);
    setQuantumMsg(null);
  }, [activeNodeId]);

  const activeVibFrames = React.useMemo(() => {
    if (!vibDataset || vibDataset.modes.length === 0) return null;
    const mode = vibDataset.modes[Math.min(vibModeIdx, vibDataset.modes.length - 1)];
    return buildVibrationFramesXyz(vibDataset.atoms, mode, vibAmp, 24);
  }, [vibDataset, vibModeIdx, vibAmp]);

  useEffect(() => {
    if (!activeVibFrames || !vibPlaying || activeTrajectory) return;
    const timer = window.setInterval(() => {
      setVibFrame((f) => (f + 1) % activeVibFrames.length);
    }, 65);
    return () => window.clearInterval(timer);
  }, [activeVibFrames, vibPlaying, activeTrajectory]);

  // Render either active trajectory frame OR single molecule 3D conformer
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.removeAllSurfaces();
    viewer.removeAllLabels();
    viewer.removeAllShapes();
    viewer.removeAllModels();

    if (activeTrajectory) {
      const xyz = activeTrajectory.trajectory.framesXyz[trajFrame] ?? activeTrajectory.trajectory.framesXyz[0];
      viewer.addModel(xyz, 'xyz');
      applyStyle(viewer, renderStyle, showHydrogens, 'none', '', false, 'none', customCubeIsoval, null);
      // 渲染当前帧正在形成（青色虚线）与正在断裂（琥珀/玫瑰虚线）的动态化学键
      const hints = activeTrajectory.trajectory.frameBondHints?.[trajFrame] ?? [];
      for (const h of hints) {
        viewer.addCylinder({
          start: { x: h.from[0], y: h.from[1], z: h.from[2] },
          end: { x: h.to[0], y: h.to[1], z: h.to[2] },
          radius: 0.065,
          dashed: true,
          dashLength: 0.16,
          gapLength: 0.14,
          color: h.kind === 'forming' ? '#38bdf8' : '#f59e0b',
          opacity: Math.max(0.35, Math.min(0.95, h.strength)),
        });
      }
      const trajKey = `traj:${activeTrajectory.title}:${activeTrajectory.trajectory.frameCount}`;
      if (lastFramedKeyRef.current !== trajKey) {
        lastFramedKeyRef.current = trajKey;
        viewer.zoomTo();
        viewer.rotate(-22, 'x');
        viewer.rotate(26, 'y');
        viewer.zoom(0.84);
      }
      viewer.render();
      return;
    }

    if (activeVibFrames && activeVibFrames.length > 0) {
      const xyz = activeVibFrames[vibFrame % activeVibFrames.length];
      viewer.addModel(xyz, 'xyz');
      applyStyle(viewer, renderStyle, showHydrogens, 'none', '', false, 'none', customCubeIsoval, null);
      const vibKey = `vib:${vibDataset?.modes.length ?? 0}:${vibModeIdx}`;
      if (lastFramedKeyRef.current !== vibKey) {
        lastFramedKeyRef.current = vibKey;
        viewer.zoomTo();
        viewer.rotate(-20, 'x');
        viewer.rotate(24, 'y');
        viewer.zoom(0.84);
      }
      viewer.render();
      return;
    }

    if (customCubeData) {
      // 外部 .cube 文件自带原子坐标与 3D 体积格点
      viewer.addModel(customCubeData.content, 'cube');
      applyStyle(
        viewer,
        renderStyle,
        showHydrogens,
        'none',
        '',
        false,
        'none',
        customCubeIsoval,
        customCubeData.content,
        activeNode?.graph
      );
      const cubeKey = `cube:${customCubeData.name}`;
      if (lastFramedKeyRef.current !== cubeKey) {
        lastFramedKeyRef.current = cubeKey;
        viewer.zoomTo();
        viewer.rotate(-20, 'x');
        viewer.rotate(24, 'y');
        viewer.zoom(0.84);
      }
      viewer.render();
      return;
    }

    // 亚原子粒子专属 3D 渲染（中微子 / 电子 / 正电子 / γ 光子 / 中子 / 质子）：无化学键、无伪氢原子、无空态遮挡
    if (subatomicParticleInfo && activeNode) {
      const pInfo = subatomicParticleInfo;
      const colorByKind: Record<string, string> = {
        electron: '#38bdf8',
        positron: '#fb7185',
        proton: '#ef4444',
        neutron: '#94a3b8',
        gamma: '#f59e0b',
        neutrino: '#22d3ee',
        antineutrino: '#a855f7',
      };
      const pCol = colorByKind[pInfo.kind] ?? '#38bdf8';
      const isMassless = pInfo.kind === 'gamma' || pInfo.kind === 'neutrino' || pInfo.kind === 'antineutrino';
      viewer.addSphere({
        center: { x: 0, y: 0, z: 0 },
        radius: isMassless ? 0.55 : 0.72,
        color: pCol,
        opacity: isMassless ? 0.72 : 0.94,
      });
      if (isMassless) {
        viewer.addSphere({
          center: { x: 0, y: 0, z: 0 },
          radius: 0.95,
          color: pCol,
          opacity: 0.22,
        });
      }
      const pKey = `particle:${activeNode.id}:${pInfo.kind}`;
      if (lastFramedKeyRef.current !== pKey) {
        lastFramedKeyRef.current = pKey;
        viewer.zoomTo();
        viewer.zoom(0.46);
      }
      viewer.render();
      return;
    }

    const currentTargetKey = inspectedIntermediate
      ? `int:${inspectedIntermediate.id}`
      : `node:${activeNode?.id ?? ''}`;
    const sdfCountsLine = active3DSdf.split(/\r?\n/)[3] ?? '';
    const sdfAtomCount = sdfCountsLine.includes('V2000') ? parseInt(sdfCountsLine.slice(0, 3).trim(), 10) || 0 : 0;
    const isStaleSdf =
      !active3DSdf ||
      (active3DTargetKey !== null && active3DTargetKey !== currentTargetKey) ||
      (activeNode?.graph && sdfAtomCount > 0 && sdfAtomCount < activeNode.graph.atoms.length);
    if (isStaleSdf) {
      viewer.render();
      return;
    }
    const displaySdf = applyDelocalizedPiToSdf(active3DSdf, activeNode?.graph, showDelocalizedPi);
    viewer.addModel(displaySdf, 'sdf');
    applyStyle(
      viewer,
      renderStyle,
      showHydrogens,
      surfaceMode,
      displaySdf,
      showBondLengths,
      orbitalOverlay3D,
      customCubeIsoval,
      workerHuckelCube,
      activeNode?.graph
    );
    const sdfKey = `sdf:${activeNode?.id ?? ''}:${active3DSdf.length}:${active3DSdf.slice(0, 80)}`;
    if (lastFramedKeyRef.current !== sdfKey) {
      lastFramedKeyRef.current = sdfKey;
      viewer.zoomTo();
      // 默认以严格保手性的 Horn 四元数对齐 2D 卡片朝向，使 3D 视图初始角度与 2D 一一对应
      const aligned = align3DViewTo2D(viewer, activeNode?.graph);
      if (!aligned) {
        viewer.rotate(-20, 'x');
        viewer.rotate(24, 'y');
      }
      viewer.zoom(0.86);
    }
    viewer.render();
  }, [
    activeTrajectory,
    trajFrame,
    activeVibFrames,
    vibFrame,
    active3DSdf,
    active3DTargetKey,
    inspectedIntermediate,
    customCubeData,
    customCubeIsoval,
    applyStyle,
    renderStyle,
    showHydrogens,
    surfaceMode,
    showBondLengths,
    showDelocalizedPi,
    orbitalOverlay3D,
    selectedMoIndex3D,
    workerHuckelCube,
    activeNode?.graph,
  ]);

  const xi =
    activeTrajectory && activeTrajectory.trajectory.frameCount > 1
      ? trajFrame / (activeTrajectory.trajectory.frameCount - 1)
      : 0;
  const trajStages = activeTrajectory?.trajectory.stages ?? [];
  const activeStage =
    trajStages.length > 0
      ? trajStages.reduce((best, st) =>
          Math.abs(st.xi - xi) < Math.abs(best.xi - xi) ? st : best
        )
      : null;
  const stageText = activeStage
    ? activeStage.label
    : xi < 0.25
      ? '反应物 (Reactant)'
      : xi > 0.75
        ? '产物 (Product)'
        : '过渡态区域 (TS ‡)';

  const loadQuantumFileText = (name: string, text: string) => {
    if (/\.(cube|cub)$/i.test(name)) {
      setVibDataset(null);
      setCustomCubeData({ name, content: text });
      setQuantumMsg(`已载入 3D 体积轨道：${name}`);
      return;
    }
    const parsedVib = parseQuantumVibrationFile(text);
    if (parsedVib) {
      setCustomCubeData(null);
      setVibDataset(parsedVib);
      setVibModeIdx(0);
      setVibFrame(0);
      setVibPlaying(true);
      setQuantumMsg(`已解析 ${parsedVib.modes.length} 个简正振动模态（${name}）`);
      return;
    }
    setCustomCubeData({ name, content: text });
  };

  const handleCubeFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    loadQuantumFileText(file.name, text);
    e.target.value = '';
  };

  const handleRunXtbFreq = async () => {
    if (!activeNode) return;
    setQuantumBusy('xtb-freq');
    setQuantumMsg('正在运行 GFN2-xTB --ohess 频率与简正振动模态计算…');
    try {
      const allAtomXyz = sdfToAllAtomXyz(active3DSdf, activeNode.title);
      const res = await runXtbFreqCube(activeNode.graph, xtbCustomPath, allAtomXyz);
      const xtbCubeText = res.cubeContent ?? (res.cubeBlobId ? await fetchCubeBlobText(res.cubeBlobId) : null);
      if (xtbCubeText) {
        setCustomCubeData({ name: res.cubeFileName || 'xtb_orbital.cube', content: xtbCubeText });
      }
      if (res.vibrationOutputText) {
        const parsed = parseQuantumVibrationFile(res.vibrationOutputText);
        if (parsed) {
          setVibDataset(parsed);
          setVibModeIdx(0);
          setVibFrame(0);
          setVibPlaying(true);
        }
      }
      setQuantumMsg(
        `${res.summary}${res.totalEnergyHartree != null ? `（E = ${res.totalEnergyHartree.toFixed(4)} Eh）` : ''}`
      );
    } catch (err) {
      setQuantumMsg(err instanceof Error ? err.message : 'xTB 频率计算失败');
    } finally {
      setQuantumBusy(null);
    }
  };

  const handleRunOrca = async () => {
    if (!activeNode) return;
    if (orcaReady === false) {
      setQuantumMsg(
        '本机未检测到 ORCA（学术免费软件约 3 GB，因协议限制不能随包分发，需至 orcaforum.kofo.mpg.de 安装并加入 PATH 或放入 data/binaries/orca/）。可点击下方「ORCA .inp」导出输入文件，或直接使用左侧 GFN2-xTB 即时计算。'
      );
      return;
    }
    setQuantumBusy('orca');
    setQuantumMsg('正在运行本地 ORCA (B3LYP/def2-SVP Opt Freq + Cube)…');
    try {
      const allAtomXyz = sdfToAllAtomXyz(active3DSdf, activeNode.title);
      const res = await runOrcaJob(activeNode.graph, '! B3LYP def2-SVP Opt Freq', undefined, allAtomXyz);
      const orcaCubeText = res.cubeContent ?? (res.cubeBlobId ? await fetchCubeBlobText(res.cubeBlobId) : null);
      if (orcaCubeText) {
        setCustomCubeData({ name: res.cubeFileName || 'orca_eldens.cube', content: orcaCubeText });
      }
      if (res.vibrationOutputText) {
        const parsed = parseQuantumVibrationFile(res.vibrationOutputText);
        if (parsed) {
          setVibDataset(parsed);
          setVibModeIdx(0);
          setVibFrame(0);
          setVibPlaying(true);
        }
      }
      setQuantumMsg(res.summary);
    } catch (err) {
      setQuantumMsg(err instanceof Error ? err.message : 'ORCA 计算失败');
    } finally {
      setQuantumBusy(null);
    }
  };

  const handlePreviewApproxVib = () => {
    if (!active3DSdf) return;
    const approx = synthesizeApproxVibrationModes(active3DSdf);
    if (approx) {
      setCustomCubeData(null);
      setVibDataset(approx);
      setVibModeIdx(0);
      setVibFrame(0);
      setVibPlaying(true);
      setQuantumMsg('已开启特征振动模态交互预览（桌面端可一键直跑 xTB/ORCA 获取精确 Hessian）');
    }
  };

  const handleExportOrca = async () => {
    if (!activeNode) return;
    const content = exportOrcaInput(activeNode.graph, active3DSdf || null);
    const safe = activeNode.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'molecule';
    await saveTextFile(`${safe}_orca.inp`, 'ORCA 输入文件', ['inp'], content);
  };

  const handleExportGaussian = async () => {
    if (!activeNode) return;
    const content = exportGaussianInput(activeNode.graph, active3DSdf || null);
    const safe = activeNode.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'molecule';
    await saveTextFile(`${safe}_gaussian.gjf`, 'Gaussian 输入文件', ['gjf'], content);
  };

  const showIsovalBar = !activeTrajectory && (orbitalOverlay3D !== 'none' || customCubeData !== null);

  return (
    <div
      className={
        embedded
          ? 'flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-900'
          : 'shrink-0 h-full bg-slate-900 border-l border-slate-800 flex flex-col overflow-hidden'
      }
      style={embedded ? undefined : { width: 'clamp(17rem, 24vw, 26rem)' }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        const f = e.dataTransfer.files?.[0];
        if (f && /\.(cube|cub|out|log)$/i.test(f.name)) {
          e.preventDefault();
          e.stopPropagation();
          void f.text().then((content) => loadQuantumFileText(f.name, content));
        }
      }}
    >
      <input
        ref={cubeFileRef}
        type="file"
        accept=".cube,.cub,.out,.log,.txt"
        className="hidden"
        onChange={(e) => void handleCubeFileChange(e)}
      />

      {!embedded && (
        <div className="h-10 px-3 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5">
            <Box className="w-3.5 h-3.5 cb-text-accent" />
            <span className="text-xs font-semibold text-slate-100">
              {activeTrajectory ? '3D 反应路径动画' : '3D 构象与体积轨道'}
            </span>
            {!activeTrajectory && active3DSource && (
              <span
                className={`text-[calc(0.625rem*var(--cb-text-scale))] font-mono px-1.5 py-0.5 rounded ${
                  active3DSource === 'GFN2-xTB'
                    ? 'cb-bg-success-soft cb-text-success'
                    : 'cb-bg-accent-soft cb-text-accent'
                }`}
              >
                {active3DSource}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={toggle3DDrawer}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <PanelRightClose className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 视图模式切换（单分子 / 反应动画）与多选/多步分页条 */}
      {(doc.edges.length > 0 || selectedNodeIds.length >= 2 || activeTrajectory) && (() => {
        const currentEdgeIdx = doc.edges.length > 0
          ? Math.max(
              0,
              doc.edges.findIndex(
                (e) =>
                  (activeTrajectory?.edgeId && e.id === activeTrajectory.edgeId) ||
                  (!activeTrajectory?.edgeId && lastSandboxReport?.edgeIds?.[0] && e.id === lastSandboxReport.edgeIds[0])
              )
            )
          : -1;
        const targetEdge = currentEdgeIdx >= 0 ? doc.edges[currentEdgeIdx] : doc.edges[0];
        const browseItems: Array<{ id: string; title: string; role: string }> = [];
        const seen = new Set<string>();
        const isMultiPick = selectedNodeIds.length >= 2;
        if (isMultiPick) {
          for (const nid of selectedNodeIds) {
            const n = doc.nodes.find((x) => x.id === nid);
            if (n && !seen.has(n.id)) {
              seen.add(n.id);
              browseItems.push({ id: n.id, title: n.title, role: '多选' });
            }
          }
        } else if (targetEdge) {
          for (const r of targetEdge.reactants) {
            const n = doc.nodes.find((x) => x.id === r.node_id);
            if (n && !seen.has(n.id)) {
              seen.add(n.id);
              browseItems.push({ id: n.id, title: n.title, role: '反应物' });
            }
          }
          for (const c of targetEdge.catalysts ?? []) {
            const n = doc.nodes.find((x) => x.id === c.node_id);
            if (n && !seen.has(n.id)) {
              seen.add(n.id);
              browseItems.push({ id: n.id, title: n.title, role: '催化剂' });
            }
          }
          for (const p of targetEdge.products) {
            const n = doc.nodes.find((x) => x.id === p.node_id);
            if (n && !seen.has(n.id)) {
              seen.add(n.id);
              browseItems.push({ id: n.id, title: n.title, role: '产物' });
            }
          }
        }
        const curBrowseIdx = Math.max(0, browseItems.findIndex((it) => it.id === activeNodeId));
        const jumpNode = (delta: number) => {
          if (browseItems.length < 2) return;
          const next = browseItems[(curBrowseIdx + delta + browseItems.length) % browseItems.length];
          if (isMultiPick) {
            useWorkspaceStore.setState({ activeNodeId: next.id });
            void useWorkspaceStore.getState().refreshActive3D();
          } else {
            selectNode(next.id);
          }
        };
        const jumpEdge = (delta: number) => {
          if (doc.edges.length === 0) return;
          const nextEdge = doc.edges[(currentEdgeIdx + delta + doc.edges.length) % doc.edges.length];
          void playEdge3DTrajectory(nextEdge.id);
        };
        return (
          <div className="px-2.5 py-1 border-b border-slate-800 flex items-center justify-between gap-2 text-[calc(0.625rem*var(--cb-text-scale))] bg-slate-950/70 shrink-0">
            <div className="cb-seg-group shrink-0" role="group" aria-label="3D 视图模式">
              <button
                type="button"
                onClick={() => setActiveTrajectory(null)}
                className={`px-2 py-0.5 whitespace-nowrap ${
                  !activeTrajectory ? 'cb-seg-active' : 'cb-seg-item'
                }`}
              >
                单分子
              </button>
              {doc.edges.length > 0 && (
                <button
                  type="button"
                  onClick={() => targetEdge && void playEdge3DTrajectory(targetEdge.id)}
                  className={`px-2 py-0.5 whitespace-nowrap ${
                    activeTrajectory ? 'cb-seg-active' : 'cb-seg-item'
                  }`}
                >
                  反应动画
                </button>
              )}
            </div>

            {activeTrajectory && doc.edges.length > 0 ? (
              <div className="flex items-center gap-1 min-w-0">
                <button
                  type="button"
                  disabled={doc.edges.length < 2}
                  onClick={() => jumpEdge(-1)}
                  className="cb-btn-crisp p-0.5 disabled:opacity-40"
                  title="上一条反应动画"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <span className="font-mono text-slate-300 whitespace-nowrap">
                  {currentEdgeIdx + 1}/{doc.edges.length}
                </span>
                <button
                  type="button"
                  disabled={doc.edges.length < 2}
                  onClick={() => jumpEdge(1)}
                  className="cb-btn-crisp p-0.5 disabled:opacity-40"
                  title="下一条反应动画"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            ) : browseItems.length >= 2 ? (
              <div className="flex items-center gap-1 min-w-0">
                <span className="px-1 py-0.5 bg-slate-900 border border-slate-700 text-slate-300 shrink-0 whitespace-nowrap">
                  {browseItems[curBrowseIdx]?.role}
                </span>
                <span className="text-slate-200 truncate max-w-[78px]" title={browseItems[curBrowseIdx]?.title}>
                  {browseItems[curBrowseIdx]?.title}
                </span>
                <button
                  type="button"
                  onClick={() => jumpNode(-1)}
                  className="cb-btn-crisp p-0.5 shrink-0"
                  title="上一个分子"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <span className="font-mono text-slate-300 whitespace-nowrap shrink-0">
                  {curBrowseIdx + 1}/{browseItems.length}
                </span>
                <button
                  type="button"
                  onClick={() => jumpNode(1)}
                  className="cb-btn-crisp p-0.5 shrink-0"
                  title="下一个分子"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            ) : null}
          </div>
        );
      })()}

      {/* 样式、表面与键长控制条 */}
      <div className="px-2.5 py-1.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-1.5 text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-900 shrink-0">
        <div className="cb-seg-group">
          {(
            [
              { id: 'ball-stick', label: '球棍' },
              { id: 'sphere', label: '填充' },
              { id: 'stick', label: '棒状' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setRenderStyle(s.id)}
              className={`px-2 py-0.5 font-medium ${
                renderStyle === s.id ? 'cb-seg-active' : 'cb-seg-item'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="cb-seg-group">
          {(
            [
              { id: 'none', label: '无面' },
              { id: 'vdw', label: 'VdW' },
              { id: 'esp', label: '极性' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSurfaceMode(m.id)}
              className={`px-2 py-0.5 font-medium ${
                surfaceMode === m.id ? 'cb-seg-active' : 'cb-seg-item'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              if (orbitalOverlay3D === 'none') {
                setOrbitalOverlay3D('homo');
                setShowMoLadder(true);
              } else {
                setShowMoLadder((v) => !v);
              }
            }}
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-mono transition-colors ${
              orbitalOverlay3D !== 'none' || showMoLadder
                ? 'cb-block-active font-semibold'
                : 'cb-btn-ghost'
            }`}
            title="打开纯 Rust 全价电子 EHT 分子轨道能级阶梯与 3D 体积等值面"
          >
            <Orbit className="w-3 h-3" />
            {orbitalOverlay3D === 'none'
              ? 'MO'
              : selectedMoIndex3D !== null
                ? `MO#${selectedMoIndex3D + 1}`
                : orbitalOverlay3D.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={toggleBondLengths}
            className={`p-1 transition-colors ${
              showBondLengths ? 'cb-block-active' : 'cb-btn-ghost'
            }`}
            title={showBondLengths ? '隐藏 3D 键长 (Å)' : '显示 3D 真实键长 (Å)'}
          >
            <Ruler className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleHydrogens}
            className="cb-btn-ghost p-1"
            title={showHydrogens ? '隐藏氢原子' : '显示氢原子'}
          >
            {showHydrogens ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!viewerRef.current) return;
              viewerRef.current.zoomTo();
              align3DViewTo2D(viewerRef.current, activeNode?.graph);
              viewerRef.current.zoom(0.86);
              viewerRef.current.render();
            }}
            className="cb-btn-ghost p-1"
            title="重置视角"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 体积等值面滑块 & 外部 .cube 状态条 */}
      {showIsovalBar && (
        <div className="px-2.5 py-1.5 border-b border-slate-800 bg-slate-950/70 flex items-center gap-2 text-[calc(0.625rem*var(--cb-text-scale))] shrink-0">
          <span className="font-mono cb-text-kinetics shrink-0">
            {customCubeData
              ? `Cube: ${customCubeData.name}`
              : selectedMoIndex3D !== null
                ? `EHT MO #${selectedMoIndex3D + 1}`
                : `EHT ${orbitalOverlay3D.toUpperCase()}`}
          </span>
          <input
            type="range"
            min={0.005}
            max={0.12}
            step={0.005}
            value={customCubeIsoval}
            onChange={(e) => setCustomCubeIsoval(Number(e.target.value))}
            className="flex-1 cb-accent-kinetics"
            title="调整波函数等值面阈值 (isovalue)"
          />
          <span className="font-mono text-slate-300 w-10 text-right">
            ±{customCubeIsoval.toFixed(3)}
          </span>
          {!customCubeData && (
            <button
              type="button"
              onClick={() => setShowMoLadder((v) => !v)}
              className="px-1.5 py-0.5 rounded cb-btn-secondary font-mono shrink-0"
              title="展开或收起 EHT 分子轨道能级阶梯"
            >
              {showMoLadder ? '收起能级' : '能级阶梯'}
            </button>
          )}
          {customCubeData && (
            <button
              type="button"
              onClick={() => setCustomCubeData(null)}
              className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              title="清除外部 .cube 文件"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* 纯 Rust 全价电子 EHT 交互式分子轨道能级阶梯 */}
      {!activeTrajectory && !customCubeData && showMoLadder && activeNode?.graph && !isSubatomicParticleNode && (
        <MoEnergyLadderPanel
          graph={activeNode.graph}
          sdf3d={active3DSdf}
          orbitalOverlay3D={orbitalOverlay3D}
          selectedMoIndex3D={selectedMoIndex3D}
          show2dFmoOverlay={show2dFmoOverlay}
          onSelectOrbital={(mode, idx) => {
            setOrbitalOverlay3D(mode);
            setSelectedMoIndex3D(idx);
          }}
          onToggle2dFmo={toggle2dFmoOverlay}
        />
      )}

      {/* 精简量化与振动控制栏：主行仅保留高频操作，外部文件导入/导出与 ORCA 收纳在「更多」中 */}
      {!activeTrajectory && (
        <div className="px-2.5 py-1.5 border-b border-slate-800 bg-slate-900 space-y-1.5 shrink-0">
          <div className="flex items-center gap-1 text-[calc(0.6875rem*var(--cb-text-scale))]">
            <div className="relative flex-1 flex items-stretch" ref={manualEngineMenuRef}>
              <button
                type="button"
                disabled={isXtbRunning || quantumBusy !== null || (!activeNodeId && !inspectedIntermediate)}
                onClick={() => void triggerXtbRefine()}
                className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 ${
                  isTauriRuntime() ? 'rounded-l' : 'rounded'
                } cb-bg-success-soft hover:cb-bg-success-soft-hover disabled:opacity-40 border cb-border-success-soft cb-text-success font-medium transition-colors`}
                title="调用计算引擎优化当前分子"
              >
                {isXtbRunning ? (
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                ) : (
                  <Cpu className="w-3 h-3 shrink-0" />
                )}
                <span className="truncate">
                  {isXtbRunning ? '计算中…' : isTauriRuntime() ? '调用计算引擎优化' : '轻量优化'}
                </span>
              </button>
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={() => setShowManualEngineMenu((v) => !v)}
                  className="px-1.5 py-1 rounded-r cb-bg-success-soft hover:cb-bg-success-soft-hover border-l cb-border-success-soft cb-text-success transition-colors"
                  title="选择手动优化引擎"
                >
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${showManualEngineMenu ? 'rotate-180' : ''}`}
                  />
                </button>
              )}
              {isTauriRuntime() && showManualEngineMenu && (
                <div className="cb-bauhaus-card absolute left-0 top-full mt-1 z-30 w-44 rounded-md bg-slate-900 border border-slate-700 shadow-xl py-1 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  <div className="px-2.5 py-1 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 border-b border-slate-800">
                    手动优化引擎
                  </div>
                  {MANUAL_OPT_ENGINE_SPECS.map((spec) => {
                    const checked = computeSettings.manualOptEngines.includes(spec.id);
                    return (
                      <button
                        key={spec.id}
                        type="button"
                        onClick={() => toggleManualOptEngine(spec.id)}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-800 text-slate-200 text-left transition-colors"
                      >
                        <span>{spec.label}</span>
                        <span
                          className={`cb-keep-border w-3.5 h-3.5 rounded border inline-flex items-center justify-center ${
                            checked
                              ? 'cb-bg-success-soft cb-border-success-soft cb-text-success'
                              : 'border-slate-600 text-transparent'
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={quantumBusy !== null || !activeNodeId || (!isTauriRuntime() && !active3DSdf)}
              onClick={() => {
                if (isTauriRuntime() && xtbReady) {
                  void handleRunXtbFreq();
                } else {
                  handlePreviewApproxVib();
                }
              }}
              className="cb-btn-secondary inline-flex items-center justify-center gap-1 px-2 py-1 rounded disabled:opacity-40 font-medium shrink-0"
              title="播放分子振动动画"
            >
              {quantumBusy === 'xtb-freq' ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Play className="w-3 h-3 cb-text-success" />
              )}
              {quantumBusy === 'xtb-freq' ? '计算中…' : '振动动画'}
            </button>
            <button
              type="button"
              onClick={() => setShowMoreQuantum((v) => !v)}
              className={`inline-flex items-center gap-0.5 px-2 py-1 rounded transition-colors shrink-0 ${
                showMoreQuantum
                  ? 'cb-block-active font-semibold'
                  : 'cb-btn-secondary'
              }`}
              title="导入或导出量化文件"
            >
              更多
              <ChevronDown
                className={`w-3 h-3 transition-transform ${showMoreQuantum ? 'rotate-180' : ''}`}
              />
            </button>
          </div>

          {(computeQueueProgress.active || isXtbRunning) && (
            <button
              type="button"
              onClick={() => void cancelComputeQueue()}
              title="点击取消当前计算任务"
              className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded cb-bg-warn-soft hover:cb-bg-warn-soft-hover border cb-border-warn-soft cb-text-warn text-[calc(0.625rem*var(--cb-text-scale))] transition-colors"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Loader2 className="w-3 h-3 animate-spin shrink-0 cb-text-warn" />
                <span className="truncate">
                  调用计算引擎优化中
                  {computeQueueProgress.active && computeQueueProgress.total > 0
                    ? ` ${computeQueueProgress.completed}/${computeQueueProgress.total}`
                    : ''}
                </span>
              </span>
              <X className="w-3 h-3 shrink-0 cb-text-warn" />
            </button>
          )}

          {showMoreQuantum && (
            <div className="grid grid-cols-2 gap-1 pt-1 border-t border-slate-800/70 text-[calc(0.625rem*var(--cb-text-scale))]">
              <button
                type="button"
                onClick={() => cubeFileRef.current?.click()}
                className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                title="导入 .cube 轨道文件或 xTB / ORCA 频率输出（也支持直接拖放）"
              >
                <Upload className="w-3 h-3 cb-text-kinetics" />
                导入 .cube / .out
              </button>
              <button
                type="button"
                disabled={!active3DSdf}
                onClick={handlePreviewApproxVib}
                className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700"
                title="快速预览近似振动（无需等待量化频率计算）"
              >
                <Play className="w-3 h-3 cb-text-accent" />
                快速近似振动
              </button>
              <button
                type="button"
                onClick={() => void handleExportOrca()}
                className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                title="导出 ORCA 输入文件 (.inp)"
              >
                <FileCode2 className="w-3 h-3 cb-text-accent" />
                导出 ORCA .inp
              </button>
              <button
                type="button"
                onClick={() => void handleExportGaussian()}
                className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                title="导出 Gaussian 输入文件 (.gjf)"
              >
                <FileCode2 className="w-3 h-3 cb-text-warn" />
                导出 Gaussian .gjf
              </button>
              {isTauriRuntime() && (
                <button
                  type="button"
                  disabled={quantumBusy !== null || !activeNodeId}
                  onClick={() => void handleRunOrca()}
                  className={`col-span-2 inline-flex items-center justify-center gap-1 px-2 py-1 rounded disabled:opacity-40 border ${
                    orcaReady === false
                      ? 'bg-slate-800/70 hover:bg-slate-800 border-slate-700 text-slate-400'
                      : 'cb-bg-kinetics-soft hover:cb-bg-kinetics-soft-hover cb-border-kinetics-soft cb-text-kinetics'
                  }`}
                >
                  {quantumBusy === 'orca' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Orbit className="w-3 h-3" />
                  )}
                  {orcaReady === false ? 'ORCA（本机未安装）' : '运行本机 ORCA'}
                </button>
              )}
            </div>
          )}

          {quantumMsg && (
            <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 bg-slate-900/90 border border-slate-800 rounded px-2 py-1 leading-snug">
              {quantumMsg}
            </div>
          )}
        </div>
      )}

      <div className="relative flex-1 w-full h-full">
        <div ref={containerRef} className="w-full h-full" />
        {(active3DSdf || activeTrajectory) && (
          <div
            className="absolute bottom-2.5 right-2.5 z-10 flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-slate-900/90 border border-slate-700/80 shadow-md backdrop-blur-sm"
            role="toolbar"
            aria-label="3D 视图操作工具栏"
          >
            <button
              type="button"
              onClick={() => {
                viewerRef.current?.zoom(1.18, 120);
                viewerRef.current?.render();
              }}
              className="cb-btn-ghost p-1 rounded"
              title="放大视图 (+)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                viewerRef.current?.zoom(0.84, 120);
                viewerRef.current?.render();
              }}
              className="cb-btn-ghost p-1 rounded"
              title="缩小视图 (-)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="w-px h-3.5 bg-slate-700 mx-0.5" />
            <button
              type="button"
              onClick={() => {
                viewerRef.current?.rotate(-30, 'y', 160);
                viewerRef.current?.render();
              }}
              className="cb-btn-ghost p-1 rounded"
              title="向左旋转 30°"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                viewerRef.current?.rotate(30, 'y', 160);
                viewerRef.current?.render();
              }}
              className="cb-btn-ghost p-1 rounded"
              title="向右旋转 30°"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                viewerRef.current?.rotate(-30, 'x', 160);
                viewerRef.current?.render();
              }}
              className="cb-btn-ghost p-1 rounded"
              title="向上翻转 30°"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                viewerRef.current?.rotate(30, 'x', 160);
                viewerRef.current?.render();
              }}
              className="cb-btn-ghost p-1 rounded"
              title="向下翻转 30°"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <span className="w-px h-3.5 bg-slate-700 mx-0.5" />
            <button
              type="button"
              onClick={toggleAutoSpin}
              className={`p-1 rounded transition-colors ${
                autoSpin ? 'cb-block-active' : 'cb-btn-ghost'
              }`}
              title={autoSpin ? '停止自动旋转' : '开启自动旋转'}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoSpin ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                if (autoSpin) toggleAutoSpin();
                if (!viewerRef.current) return;
                viewerRef.current.zoomTo();
                align3DViewTo2D(viewerRef.current, activeNode?.graph);
                viewerRef.current.zoom(0.86);
                viewerRef.current.render();
              }}
              className="cb-btn-ghost p-1 rounded"
              title="居中并重置视角"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {!activeTrajectory && active3DSdf && surfaceMode === 'esp' && (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-1.5 px-2 py-1 bg-slate-900/90 text-[calc(0.625rem*var(--cb-text-scale))] font-mono">
            <span className="font-bold cb-text-danger">δ⁻ 富电</span>
            <span
              className="w-16 h-2 inline-block"
              style={{ background: 'linear-gradient(90deg, #dc2626 0%, #e5e7eb 50%, #2563eb 100%)' }}
            />
            <span className="font-bold cb-text-accent">δ⁺ 缺电</span>
          </div>
        )}
        {!activeTrajectory && active3DSdf && surfaceMode === 'vdw' && (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 px-2 py-1 bg-slate-900/90 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-200">
            VdW 范德华包络面
          </div>
        )}
        {is3DLoading && !activeTrajectory && (
          <div className="pointer-events-none absolute top-2.5 right-2.5 flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900/90 border cb-border-accent-soft text-[calc(0.6875rem*var(--cb-text-scale))] cb-text-accent">
            <Loader2 className="w-3 h-3 animate-spin" />
            生成 3D 构象…
          </div>
        )}
        {!activeTrajectory && isPolymer3DNode && active3DSdf && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 bg-slate-900/90 border border-[color:var(--cb-border)] text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-[var(--cb-accent)]">
            {polymerOligomerUnits} 聚体 3D 链段
          </div>
        )}
        {!activeTrajectory && isSubatomicParticleNode && subatomicParticleInfo && (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-2 px-2.5 py-1 border border-[var(--cb-border)] bg-[var(--cb-surface)]/92 text-[calc(0.6875rem*var(--cb-text-scale))] text-[var(--cb-ink)] shadow-sm">
            <span className="font-mono font-bold text-sm">{subatomicParticleInfo.symbol}</span>
            <span className="font-medium">{subatomicParticleInfo.nameZh}</span>
            <span className="text-[var(--cb-ink-muted)] font-mono">
              {subatomicParticleInfo.nameEn}
              {subatomicParticleInfo.massU > 0 ? ` · ${subatomicParticleInfo.massU.toFixed(6)} u` : ' · 静质量 0'}
            </span>
          </div>
        )}
        {!activeTrajectory && !active3DSdf && !isSubatomicParticleNode && !is3DLoading && active3DError && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center text-slate-400 text-xs gap-2">
            <Atom className="w-8 h-8 opacity-50 cb-text-warn" />
            <div className="font-medium text-slate-200">
              当前分子超出经典力场支持范围
            </div>
            <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 leading-relaxed">
              可点击上方「xTB 优化」进行量子化学构象优化。
            </div>
          </div>
        )}
        {!activeTrajectory && !active3DSdf && !isSubatomicParticleNode && !is3DLoading && !active3DError && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-500 text-xs">
            <Atom className="w-8 h-8 mb-2 opacity-50" />
            选中任意分子节点实时计算 3D 构象
          </div>
        )}
      </div>

      {/* 3D 简正振动模态动画控制器 */}
      {!activeTrajectory && vibDataset && vibDataset.modes.length > 0 && (
        <div className="p-2.5 border-t border-slate-800 bg-slate-950/95 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
            <span className="font-semibold cb-text-success truncate">
              振动动画 · {vibDataset.source === 'orca-out' ? 'ORCA DFT' : vibDataset.source === 'xtb-g98' ? 'GFN2-xTB Hessian' : '特征近似模态'}
            </span>
            <button
              type="button"
              onClick={() => setVibDataset(null)}
              className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              title="退出振动动画"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <select
            value={vibModeIdx}
            onChange={(e) => {
              setVibModeIdx(Number(e.target.value));
              setVibFrame(0);
            }}
            className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100"
          >
            {vibDataset.modes.map((m, idx) => (
              <option key={m.index} value={idx}>
                {m.label}{m.intensityKmMol !== undefined ? ` · IR ${m.intensityKmMol} km/mol` : ''}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2 text-[calc(0.625rem*var(--cb-text-scale))]">
            <button
              type="button"
              onClick={() => setVibPlaying((p) => !p)}
              className="p-1.5 rounded cb-bg-success-solid hover:cb-bg-success-soft-hover text-slate-950"
              title={vibPlaying ? '暂停振动' : '播放振动'}
            >
              {vibPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <span className="text-slate-400 shrink-0">振幅</span>
            <input
              type="range"
              min={0.15}
              max={0.9}
              step={0.05}
              value={vibAmp}
              onChange={(e) => setVibAmp(Number(e.target.value))}
              className="flex-1 cb-accent-success"
            />
            <span className="font-mono text-slate-300 w-9 text-right">{vibAmp.toFixed(2)}Å</span>
          </div>
        </div>
      )}

      {/* 3D 反应路径动画控制器（含全组分机理阶段与中间体跳转） */}
      {activeTrajectory && (
        <div className="p-2.5 border-t border-slate-800 bg-slate-950/95 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
            <div className="min-w-0 flex-1">
              <div className="font-semibold cb-text-accent truncate" title={activeTrajectory.title}>
                {activeTrajectory.title}
              </div>
              {activeTrajectory.trajectory.mechanismName && (
                <div className="text-[calc(0.625rem*var(--cb-text-scale))] cb-text-kinetics truncate">
                  机理：{activeTrajectory.trajectory.mechanismName}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {(xtbReady || !isTauriRuntime()) && (
                activeTrajectory.trajectory.engineSource === 'GFN2-xTB --path' ||
                activeTrajectory.trajectory.engineSource === 'Web-UFF/NEB' ? (
                  <span
                    className="px-1.5 py-0.5 rounded cb-bg-success-soft border cb-border-success-soft cb-text-success text-[calc(0.5625rem*var(--cb-text-scale))] font-medium"
                    title={
                      activeTrajectory.trajectory.barrierKjMol !== null && activeTrajectory.trajectory.barrierKjMol !== undefined
                        ? `${activeTrajectory.trajectory.engineSource}：ΔG‡ ≈ ${activeTrajectory.trajectory.barrierKjMol} kJ/mol`
                        : `${activeTrajectory.trajectory.engineSource} 多帧路径`
                    }
                  >
                    {activeTrajectory.trajectory.engineSource === 'Web-UFF/NEB'
                      ? 'Web-NEB 近似'
                      : `GFN2-xTB ${activeTrajectory.trajectory.fromCache ? '缓存' : '实算'}`}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={isRefiningTrajectoryXtb}
                    onClick={() => void refineActiveTrajectoryWithXtbPath()}
                    className="px-1.5 py-0.5 rounded cb-bg-accent-soft hover:cb-bg-accent-soft-hover border cb-border-accent-soft cb-text-accent disabled:opacity-50 text-[calc(0.5625rem*var(--cb-text-scale))] font-medium"
                    title={
                      isTauriRuntime()
                        ? '调用桌面端 GFN2-xTB --path 计算底物骨架 3D 反应路径'
                        : '运行浏览器端 Web-UFF/NEB 轻量弹性带路径松弛与近似能垒估算'
                    }
                  >
                    {isRefiningTrajectoryXtb
                      ? `${isTauriRuntime() ? 'xTB' : 'NEB'} ${xtbPathProgress?.percent ?? 0}%`
                      : isTauriRuntime()
                        ? 'xTB 骨架路径'
                        : 'Web NEB 路径'}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => setActiveTrajectory(null)}
                className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 shrink-0"
                title="退出 3D 反应动画，返回单分子构象"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          {isRefiningTrajectoryXtb && (
            <div className="space-y-1">
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full cb-bg-accent-solid transition-all duration-200"
                  style={{ width: `${Math.max(8, xtbPathProgress?.percent ?? 10)}%` }}
                />
              </div>
              <div className="text-[calc(0.5625rem*var(--cb-text-scale))] cb-text-accent truncate">
                {xtbPathProgress?.message || '正在运行 GFN2-xTB --path…'}
              </div>
            </div>
          )}
          {trajStages.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {trajStages.map((st, idx) => {
                const isCur = activeStage?.label === st.label && activeStage?.xi === st.xi;
                const tone =
                  st.kind === 'intermediate'
                    ? isCur
                      ? 'cb-bg-success-soft cb-border-success-soft cb-text-success'
                      : 'cb-bg-success-soft cb-border-success-soft cb-text-success hover:cb-bg-success-soft-hover'
                    : st.kind === 'ts'
                      ? isCur
                        ? 'cb-bg-warn-soft cb-border-warn-soft cb-text-warn'
                        : 'cb-bg-warn-soft cb-border-warn-soft cb-text-warn hover:cb-bg-warn-soft-hover'
                      : isCur
                        ? 'cb-bg-accent-soft cb-border-accent-soft cb-text-accent'
                        : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-700';
                return (
                  <button
                    key={`${st.shortLabel}-${idx}`}
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      const targetFrame = Math.round(
                        st.xi * Math.max(1, activeTrajectory.trajectory.frameCount - 1)
                      );
                      setTrajFrame(targetFrame);
                    }}
                    className={`px-1.5 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] font-medium transition-colors ${tone}`}
                    title={st.description}
                  >
                    {st.shortLabel}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="p-1.5 rounded cb-btn-primary"
              title={isPlaying ? '暂停' : '播放'}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={activeTrajectory.trajectory.frameCount - 1}
              value={trajFrame}
              onChange={(e) => {
                setIsPlaying(false);
                setTrajFrame(Number(e.target.value));
              }}
              className="flex-1 cb-accent-accent"
            />
            <button
              type="button"
              onClick={() =>
                void saveTextFile(
                  'reaction-trajectory.xyz',
                  'XYZ 轨迹',
                  ['xyz'],
                  activeTrajectory.trajectory.multiFrameXyz
                )
              }
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="导出多帧 XYZ 反应轨迹文件"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-300">
            <span className="truncate">ξ = {xi.toFixed(2)} · {stageText}</span>
            <span className="shrink-0 text-slate-400">帧 {trajFrame + 1} / {activeTrajectory.trajectory.frameCount}</span>
          </div>
          {activeStage?.description && (
            <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 leading-relaxed bg-slate-900/80 border border-slate-800 rounded px-2 py-1">
              {activeStage.description}
              <span className="ml-2 cb-text-accent">青虚线=成键</span>
              <span className="ml-1.5 cb-text-warn">琥珀虚线=断键</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
