import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Atom,
  Box,
  Check,
  CheckSquare,
  ClipboardCopy,
  Compass,
  Copy,
  CornerUpRight,
  Crosshair,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Grid3X3,
  Hand,
  Hexagon,
  Magnet,
  Maximize2,
  MousePointer2,
  Move,
  Pentagon,
  PenTool,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Sparkles,
  Spline,
  Square,
  Trash2,
  Undo2,
  Wand2,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { elementByNum, elementBySymbol } from '../kernel/localKernel';
import { buildCustomPiSystemFromSelection } from '../kernel/delocalizedPi';
import type { AtomNode, BondEdge, ChemGraph, ElectronSource, ElectronTarget } from '../kernel/types';
import {
  copyPngToClipboard,
  copyTextToClipboard,
  exportGraphAcsSvg,
  parseMolfileV2000,
} from '../kernel/kernelBridge';
import { computeOctant, octantCursorClass, type OctantDir } from './navOctant';
import { graphToSmilesWorker, smilesTo2DMolfileWorker } from '../services/oclWorkerClient';
import { attachTemplateToAtom, fuseTemplateToBond, stampTemplateAtPoint } from './templateFusion';
import { useWorkspaceStore, type EditorTool } from '../store/useWorkspaceStore';
import {
  BOND_LEN,
  buildRingCoords,
  computeCurvedArrowPath,
  expandGraphHydrogensForDisplay,
  getBondMidpoint,
  saturateAllHydrogensInGraph,
  snapToStepDeg,
} from './geometry';
import { MoleculeSvg } from './MoleculeSvg';
import { EditorHydrogenBar } from './EditorHydrogenBar';
import {
  expandSuperatomOnGraph,
  findSuperatomSpec,
  setAtomFoldedSuperatom,
  SUPERATOM_LIBRARY,
} from './superatoms';
import {
  addPolymerSGroup,
  assignEnhancedStereoGroup,
  setAtomRGroupLabel,
} from '../kernel/advancedChemFeatures';
import { blurActiveElementOutsideCanvas, shouldCanvasHandleKeyboard } from '../ui/layerFocus';

const HOTKEY_ELEMENTS: Record<string, string> = {
  c: 'C',
  n: 'N',
  o: 'O',
  p: 'P',
  s: 'S',
  f: 'F',
  h: 'H',
  b: 'B',
  l: 'Cl',
  r: 'Br',
  i: 'I',
  a: 'Au',
};

const QUICK_ELEMENTS: Array<{ z: number; symbol: string; title: string }> = [
  { z: 6, symbol: 'C', title: '碳 (C)' },
  { z: 1, symbol: 'H', title: '氢 (H)' },
  { z: 7, symbol: 'N', title: '氮 (N)' },
  { z: 8, symbol: 'O', title: '氧 (O)' },
  { z: 16, symbol: 'S', title: '硫 (S)' },
  { z: 15, symbol: 'P', title: '磷 (P)' },
  { z: 9, symbol: 'F', title: '氟 (F)' },
  { z: 17, symbol: 'Cl', title: '氯 (L)' },
  { z: 35, symbol: 'Br', title: '溴 (R)' },
  { z: 53, symbol: 'I', title: '碘 (I)' },
  { z: 5, symbol: 'B', title: '硼 (B)' },
  { z: 14, symbol: 'Si', title: '硅 (Si)' },
  { z: 11, symbol: 'Na', title: '钠 (Na)' },
  { z: 19, symbol: 'K', title: '钾 (K)' },
  { z: 12, symbol: 'Mg', title: '镁 (Mg)' },
  { z: 26, symbol: 'Fe', title: '铁 (Fe)' },
  { z: 29, symbol: 'Cu', title: '铜 (Cu)' },
  { z: 46, symbol: 'Pd', title: '钯 (Pd)' },
];

const BOND_TOOLS: Array<{ id: EditorTool; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'bond', label: '键 / 原子 (B)', shortLabel: 'B', icon: <Atom className="w-3.5 h-3.5" /> },
  { id: 'chain', label: '碳链 (K)', shortLabel: 'K', icon: <Spline className="w-3.5 h-3.5" /> },
  { id: 'wedge', label: '实心楔形键 (W) · 细端指向手性中心', shortLabel: 'W', icon: <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-bold leading-none">▲</span> },
  { id: 'dash', label: '虚线楔形键 Hash (D) · 细端指向手性中心', shortLabel: 'D', icon: <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-bold leading-none">≡</span> },
];

const RING_TOOLS: Array<{ id: EditorTool; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'benzene', label: '苯环 (Z)', shortLabel: 'Ph', icon: <Hexagon className="w-3.5 h-3.5" /> },
  { id: 'cyclohexane', label: '六元环', shortLabel: 'C6', icon: <Hexagon className="w-3.5 h-3.5 opacity-70" /> },
  { id: 'cyclopentane', label: '五元环', shortLabel: 'C5', icon: <Pentagon className="w-3.5 h-3.5" /> },
];

const ARROW_TOOLS: Array<{ id: EditorTool; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'arrow2', label: '2e 弯箭头', shortLabel: '2e', icon: <CornerUpRight className="w-3.5 h-3.5" /> },
  { id: 'arrow1', label: '1e 鱼钩', shortLabel: '1e', icon: <Zap className="w-3.5 h-3.5" /> },
];

type Nav2DMode = 'select' | 'pan' | 'move';

interface DragBondPreview {
  fromAtomId: number | null;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface DragArrowPreview {
  source: ElectronSource;
  start: [number, number];
  cursor: [number, number];
  electrons: 1 | 2;
}

interface DragChainPreview {
  startAtomId: number | null;
  points: Array<[number, number]>;
}

/** 计算 ChemDraw 锯齿碳链工具在起止拖拽方向上的多折线顶点 */
function computeChainPoints(
  x0: number,
  y0: number,
  x1: number,
  y1: number
): Array<[number, number]> {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 16) return [[x0, y0]];
  const stepAdvance = BOND_LEN * Math.cos(Math.PI / 6);
  const nBonds = Math.max(1, Math.min(20, Math.round(dist / stepAdvance)));
  const axisAngle = Math.atan2(dy, dx);
  const pts: Array<[number, number]> = [[x0, y0]];
  let cx = x0;
  let cy = y0;
  for (let i = 0; i < nBonds; i++) {
    const offsetAngle = i % 2 === 0 ? -Math.PI / 6 : Math.PI / 6;
    const ang = axisAngle + offsetAngle;
    cx += BOND_LEN * Math.cos(ang);
    cy += BOND_LEN * Math.sin(ang);
    pts.push([Math.round(cx * 10) / 10, Math.round(cy * 10) / 10]);
  }
  return pts;
}

async function svgMarkupToPngDataUrl(svgString: string, scale = 3): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const w = (img.width || 480) * scale;
        const h = (img.height || 320) * scale;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建 2D Canvas');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('SVG 光栅化失败'));
    };
    img.src = url;
  });
}

interface Marquee2D {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  additive: boolean;
}

interface DragMoveSelection {
  startX: number;
  startY: number;
  dx: number;
  dy: number;
}

/**
 * 单一共享 2D 分子编辑器与语义化弯箭头交互层（支持框选子图、平移/旋转/翻转/复制粘贴、右键菜单）
 */
export const Editor2DCanvas: React.FC = () => {
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const hydrogenDisplayMode = useWorkspaceStore((s) => s.hydrogenDisplayMode);
  const customAtomDisplay = useWorkspaceStore((s) => s.customAtomDisplay);
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const activeTemplate = useWorkspaceStore((s) => s.activeTemplate);
  const setActiveTemplate = useWorkspaceStore((s) => s.setActiveTemplate);
  const bondStrokeWidth = useWorkspaceStore((s) => s.bondStrokeWidth);
  const templateGraphCacheRef = useRef<Map<string, ChemGraph>>(new Map());

  const resolveTemplateGraph = async (smiles: string): Promise<ChemGraph | null> => {
    const cached = templateGraphCacheRef.current.get(smiles);
    if (cached) return cached;
    try {
      const molfile = await smilesTo2DMolfileWorker(smiles);
      const [, g] = await parseMolfileV2000(molfile, 'tpl-stamp');
      templateGraphCacheRef.current.set(smiles, g);
      return g;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (!activeTemplate) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setActiveTemplate(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTemplate, setActiveTemplate]);

  const activeElement = useWorkspaceStore((s) => s.activeElement);
  const setActiveElement = useWorkspaceStore((s) => s.setActiveElement);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const draftArrows = useWorkspaceStore((s) => s.draftArrows);
  const showLonePairs = useWorkspaceStore((s) => s.showLonePairs);
  const showFormalCharges = useWorkspaceStore((s) => s.showFormalCharges);
  const showDelocalizedPi = useWorkspaceStore((s) => s.showDelocalizedPi);
  const toggleDelocalizedPi = useWorkspaceStore((s) => s.toggleDelocalizedPi);
  const heatmapMode = useWorkspaceStore((s) => s.heatmapMode);
  const showHbdHbaBadges = useWorkspaceStore((s) => s.showHbdHbaBadges);
  const showAtomIds = useWorkspaceStore((s) => s.showAtomIds);
  const showCipLabels = useWorkspaceStore((s) => s.showCipLabels);
  const activeOclAnalysis = useWorkspaceStore((s) => s.activeOclAnalysis);
  const highlightedAtomIds = useWorkspaceStore((s) => s.highlightedAtomIds);
  const mechanismError = useWorkspaceStore((s) => s.mechanismError);

  const cleanActive2DLayout = useWorkspaceStore((s) => s.cleanActive2DLayout);
  const commitActiveGraphEdit = useWorkspaceStore((s) => s.commitActiveGraphEdit);
  const cycleBondOrder = useWorkspaceStore((s) => s.cycleBondOrder);
  const setBondStereo = useWorkspaceStore((s) => s.setBondStereo);
  const setAtomElement = useWorkspaceStore((s) => s.setAtomElement);
  const adjustAtomCharge = useWorkspaceStore((s) => s.adjustAtomCharge);
  const deleteAtom = useWorkspaceStore((s) => s.deleteAtom);
  const deleteBond = useWorkspaceStore((s) => s.deleteBond);
  const addDraftArrow = useWorkspaceStore((s) => s.addDraftArrow);
  const removeLastDraftArrow = useWorkspaceStore((s) => s.removeLastDraftArrow);
  const clearDraftArrows = useWorkspaceStore((s) => s.clearDraftArrows);
  const submitDraftArrows = useWorkspaceStore((s) => s.submitDraftArrows);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const closeNodeEditor = useWorkspaceStore((s) => s.closeNodeEditor);
  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const canUndo = useWorkspaceStore((s) => s.undoStack.length > 0);
  const canRedo = useWorkspaceStore((s) => s.redoStack.length > 0);

  const activeNode =
    doc.nodes.find((n) => n.id === (editingNodeId || activeNodeId)) || doc.nodes[0];
  const graph = activeNode?.graph ?? {
    id: 'empty',
    revision: 0,
    atoms: [],
    bonds: [],
    overlays: {
      partial_charges: [],
      charge_source: 'GasteigerL1' as const,
      fukui_nucleophilic: null,
      fukui_electrophilic: null,
      hbd_atoms: [],
      hba_atoms: [],
      diagnostics: [],
    },
  };

  // 与 MoleculeSvg 共享同一套展示坐标映射，确保框选/选框/吸附/点击命中与屏幕渲染像素级对齐
  const displayGraph = useMemo(
    () => expandGraphHydrogensForDisplay(graph, hydrogenDisplayMode, customAtomDisplay),
    [graph, hydrogenDisplayMode, customAtomDisplay]
  );
  const displayPosMap = useMemo(() => {
    const map = new Map<number, [number, number]>();
    for (const a of displayGraph.atoms) {
      map.set(a.id, a.pos_2d);
    }
    for (const a of graph.atoms) {
      if (!map.has(a.id)) map.set(a.id, a.pos_2d);
    }
    return map;
  }, [displayGraph, graph.atoms]);
  const getAtomDisplayPos = (a: AtomNode): [number, number] => displayPosMap.get(a.id) ?? a.pos_2d;
  // 绘图参数·粗细倍率：仅影响画布/节点编辑器的分子图面；键中心距、字号、形式电荷、孤对电子与全部标注按同一倍率缩放
  const spacingScale = Math.max(0.5, Math.min(2.0, bondStrokeWidth));
  const spacingCenter = React.useMemo<[number, number]>(() => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const a of graph.atoms) {
      minX = Math.min(minX, a.pos_2d[0]);
      maxX = Math.max(maxX, a.pos_2d[0]);
      minY = Math.min(minY, a.pos_2d[1]);
      maxY = Math.max(maxY, a.pos_2d[1]);
    }
    if (!Number.isFinite(minX)) return [0, 0];
    return [(minX + maxX) / 2, (minY + maxY) / 2];
  }, [graph.atoms]);
  const spacingTransform =
    Math.abs(spacingScale - 1) < 1e-3
      ? undefined
      : `translate(${spacingCenter[0]} ${spacingCenter[1]}) scale(${spacingScale}) translate(${-spacingCenter[0]} ${-spacingCenter[1]})`;

  // 2D 节点编辑器视口平移 / 缩放 / 网格 / 导航模式（与无限画布体验完全一致）
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [navMode, setNavMode] = useState<Nav2DMode | null>(null);
  const [spacePressed, setSpacePressed] = useState<boolean>(false);
  const [moveHoverDir, setMoveHoverDir] = useState<OctantDir | null>(null);
  const [moveBirdseyeActive, setMoveBirdseyeActive] = useState<boolean>(false);
  const panDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    isRightButton: boolean;
    moved: boolean;
  } | null>(null);
  const moveHoldRef = useRef<{
    active: boolean;
    clientX: number;
    clientY: number;
    lastTs: number;
    rafId: number | null;
  }>({ active: false, clientX: 0, clientY: 0, lastTs: 0, rafId: null });
  const moveRightRef = useRef<{
    active: boolean;
    savedPan: { x: number; y: number };
    savedZoom: number;
    isOverview: boolean;
    timerId: number | null;
  } | null>(null);
  const panZoomLatestRef = useRef<{ pan: { x: number; y: number }; zoom: number }>({ pan, zoom });
  panZoomLatestRef.current = { pan, zoom };
  const suppressNextCtxMenuRef = useRef<boolean>(false);
  const autoCenteredNodeRef = useRef<string | null>(null);

  const stopMoveHold = () => {
    const mh = moveHoldRef.current;
    mh.active = false;
    if (mh.rafId !== null) {
      window.cancelAnimationFrame(mh.rafId);
      mh.rafId = null;
    }
  };

  const fitAtomsToViewport = (targetAtoms: AtomNode[]) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    if (targetAtoms.length === 0) {
      setZoom(1);
      setPan({ x: Math.round(rect.width / 2), y: Math.round(rect.height / 2) });
      return;
    }
    const [scx, scy] = spacingCenter;
    const pts = targetAtoms
      .map((a) => displayPosMap.get(a.id) ?? a.pos_2d)
      .map(([px, py]) => [scx + (px - scx) * spacingScale, scy + (py - scy) * spacingScale] as [number, number]);
    const fitPad = 46 * Math.max(1, spacingScale);
    const minX = Math.min(...pts.map((p) => p[0])) - fitPad;
    const maxX = Math.max(...pts.map((p) => p[0])) + fitPad;
    const minY = Math.min(...pts.map((p) => p[1])) - fitPad;
    const maxY = Math.max(...pts.map((p) => p[1])) + fitPad;
    const contentW = Math.max(80, maxX - minX);
    const contentH = Math.max(80, maxY - minY);
    const padLeft = 100;
    const padRight = 48;
    const padTop = 44;
    const padBottom = 76;
    const availW = Math.max(120, rect.width - padLeft - padRight);
    const availH = Math.max(120, rect.height - padTop - padBottom);
    const nextZoom = Math.max(0.45, Math.min(1.65, Number(Math.min(availW / contentW, availH / contentH).toFixed(2))));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const viewCx = padLeft + availW / 2;
    const viewCy = padTop + availH / 2;
    setZoom(nextZoom);
    setPan({
      x: Math.round(viewCx - cx * nextZoom),
      y: Math.round(viewCy - cy * nextZoom),
    });
  };

  useEffect(() => {
    const nodeKey = `${activeNode?.id ?? 'none'}:${graph.atoms.length > 0 ? 'has' : 'empty'}`;
    if (autoCenteredNodeRef.current === nodeKey) return;
    const raf = window.requestAnimationFrame(() => {
      fitAtomsToViewport(graph.atoms);
      autoCenteredNodeRef.current = nodeKey;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeNode?.id, graph.atoms.length]);

  useEffect(() => {
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') setSpacePressed(false);
    };
    const onBlur = () => {
      setSpacePressed(false);
      stopMoveHold();
      if (moveRightRef.current?.timerId !== null && moveRightRef.current?.timerId !== undefined) {
        window.clearTimeout(moveRightRef.current.timerId);
      }
      if (moveRightRef.current?.isOverview) {
        setPan(moveRightRef.current.savedPan);
        setZoom(moveRightRef.current.savedZoom);
        setMoveBirdseyeActive(false);
      }
      moveRightRef.current = null;
    };
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      stopMoveHold();
      if (moveRightRef.current?.timerId !== null && moveRightRef.current?.timerId !== undefined) {
        window.clearTimeout(moveRightRef.current.timerId);
      }
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const [hoveredAtomId, setHoveredAtomId] = useState<number | null>(null);
  const [hoveredBondId, setHoveredBondId] = useState<number | null>(null);
  const [hotspotPrompt, setHotspotPrompt] = useState<{ atomId: number; value: string; expandMode: boolean } | null>(null);
  const [dragBond, setDragBond] = useState<DragBondPreview | null>(null);
  const [dragChain, setDragChain] = useState<DragChainPreview | null>(null);
  const [dragArrow, setDragArrow] = useState<DragArrowPreview | null>(null);
  const [magneticSnap, setMagneticSnap] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('carbene-editor2d-magnetic-snap');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [angleSnap15, setAngleSnap15] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('carbene-editor2d-angle-snap-15');
      return saved === '1';
    } catch {
      return false;
    }
  });
  const [clipNotice, setClipNotice] = useState<string | null>(null);
  const [selectedAtomIds, setSelectedAtomIds] = useState<number[]>([]);
  const [customPiElectrons, setCustomPiElectrons] = useState<string>('6');
  const [marquee, setMarquee] = useState<Marquee2D | null>(null);
  const [dragMove, setDragMove] = useState<DragMoveSelection | null>(null);
  const [clipboardFrag, setClipboardFrag] = useState<{
    atoms: AtomNode[];
    bonds: BondEdge[];
  } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    atomId: number | null;
    bondId: number | null;
  } | null>(null);

  const clientToSvg = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const rect = svg.getBoundingClientRect();
    const layerX = (e.clientX - rect.left - pan.x) / zoom;
    const layerY = (e.clientY - rect.top - pan.y) / zoom;
    if (Math.abs(spacingScale - 1) < 1e-3) return [layerX, layerY];
    return [
      spacingCenter[0] + (layerX - spacingCenter[0]) / spacingScale,
      spacingCenter[1] + (layerY - spacingCenter[1]) / spacingScale,
    ];
  };

  const handleSvgWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.max(0.35, Math.min(3.0, Number((zoom * factor).toFixed(3))));
    const worldX = (sx - pan.x) / zoom;
    const worldY = (sy - pan.y) / zoom;
    setZoom(nextZoom);
    setPan({
      x: sx - worldX * nextZoom,
      y: sy - worldY * nextZoom,
    });
  };

  const applyZoomDelta = (delta: number) => {
    const svg = svgRef.current;
    const nextZoom = Math.max(0.35, Math.min(3.0, Number((zoom + delta).toFixed(2))));
    if (!svg) {
      setZoom(nextZoom);
      return;
    }
    const rect = svg.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const wx = (cx - pan.x) / zoom;
    const wy = (cy - pan.y) / zoom;
    setZoom(nextZoom);
    setPan({ x: cx - wx * nextZoom, y: cy - wy * nextZoom });
  };

  const rotateSelected = (deg: number) => {
    if (selectedAtomIds.length === 0) return;
    const selSet = new Set(selectedAtomIds);
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    void commitActiveGraphEdit((draft) => {
      const targets = draft.atoms.filter((a) => selSet.has(a.id));
      if (targets.length === 0) return;
      const cx = targets.reduce((s, a) => s + a.pos_2d[0], 0) / targets.length;
      const cy = targets.reduce((s, a) => s + a.pos_2d[1], 0) / targets.length;
      for (const a of targets) {
        const dx = a.pos_2d[0] - cx;
        const dy = a.pos_2d[1] - cy;
        a.pos_2d = [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
      }
    }, `已旋转选中结构 ${deg > 0 ? `+${deg}°` : `${deg}°`}`);
  };

  const flipSelected = (axis: 'x' | 'y') => {
    if (selectedAtomIds.length === 0) return;
    const selSet = new Set(selectedAtomIds);
    void commitActiveGraphEdit((draft) => {
      const targets = draft.atoms.filter((a) => selSet.has(a.id));
      if (targets.length === 0) return;
      const cx = targets.reduce((s, a) => s + a.pos_2d[0], 0) / targets.length;
      const cy = targets.reduce((s, a) => s + a.pos_2d[1], 0) / targets.length;
      for (const a of targets) {
        a.pos_2d =
          axis === 'x'
            ? [2 * cx - a.pos_2d[0], a.pos_2d[1]]
            : [a.pos_2d[0], 2 * cy - a.pos_2d[1]];
      }
    }, `已${axis === 'x' ? '水平' : '垂直'}翻转选中结构`);
  };

  const copySelectedAtoms = () => {
    if (selectedAtomIds.length === 0) return;
    const selSet = new Set(selectedAtomIds);
    const atoms = graph.atoms
      .filter((a) => selSet.has(a.id))
      .map((a) => ({ ...a, pos_2d: [...a.pos_2d] as [number, number] }));
    const bonds = graph.bonds
      .filter((b) => selSet.has(b.from) && selSet.has(b.to))
      .map((b) => ({ ...b }));
    setClipboardFrag({ atoms, bonds });
    const subGraph: ChemGraph = { ...graph, atoms, bonds };
    void graphToSmilesWorker(subGraph)
      .then((smi) => {
        if (smi) void copyTextToClipboard(smi);
      })
      .catch(() => {});
  };

  const handleCopyImageToClipboard = async () => {
    if (graph.atoms.length === 0) return;
    try {
      const svg = await exportGraphAcsSvg(graph);
      const png = await svgMarkupToPngDataUrl(svg, 3);
      await copyPngToClipboard(png);
      setClipNotice('已复制 3x 高清图，可直接 Ctrl+V 粘贴到 Word/PPT');
      window.setTimeout(() => setClipNotice(null), 2600);
    } catch (e) {
      setClipNotice(e instanceof Error ? e.message : '复制高清图失败');
      window.setTimeout(() => setClipNotice(null), 2600);
    }
  };

  const handleSystemClipboardPaste = async () => {
    if (clipboardFrag && clipboardFrag.atoms.length > 0) {
      pasteClipboardAtoms();
      return;
    }
    try {
      const text = (await navigator.clipboard?.readText())?.trim() ?? '';
      if (!text) return;
      if (text.includes('V2000') || text.includes('<CDXML')) {
        await useWorkspaceStore.getState().importRawFile(
          text.includes('<CDXML') ? 'clipboard.cdxml' : 'clipboard.mol',
          text.includes('<CDXML') ? 'cdxml' : 'mol',
          text
        );
        return;
      }
      if (!text.includes('\n') && text.length <= 320 && /^[A-Za-z0-9@+\-\[\]()=#$./\\:%]+$/.test(text)) {
        const mol2d = await smilesTo2DMolfileWorker(text);
        const [, imported] = await parseMolfileV2000(mol2d, 'paste-frag');
        if (imported.atoms.length > 0) {
          await commitActiveGraphEdit((draft) => {
            stampTemplateAtPoint(draft, imported, 260, 190);
          }, `已从剪贴板 SMILES 粘贴结构 (${text})`);
        }
      }
    } catch {
      // 浏览器无剪贴板读取权限时静默跳过
    }
  };

  const pasteClipboardAtoms = () => {
    if (!clipboardFrag || clipboardFrag.atoms.length === 0) return;
    void commitActiveGraphEdit((draft) => {
      let nextAtomId = draft.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
      let nextBondId = draft.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;
      const idMap = new Map<number, number>();
      const newIds: number[] = [];
      for (const a of clipboardFrag.atoms) {
        const nid = nextAtomId++;
        idMap.set(a.id, nid);
        newIds.push(nid);
        draft.atoms.push({
          ...a,
          id: nid,
          pos_2d: [a.pos_2d[0] + 34, a.pos_2d[1] + 34],
        });
      }
      for (const b of clipboardFrag.bonds) {
        const nf = idMap.get(b.from);
        const nt = idMap.get(b.to);
        if (nf && nt) {
          draft.bonds.push({ ...b, id: nextBondId++, from: nf, to: nt });
        }
      }
      setSelectedAtomIds(newIds);
    }, `已粘贴 ${clipboardFrag.atoms.length} 个原子基团`);
  };

  const deleteSelectedAtoms = () => {
    if (selectedAtomIds.length === 0) return;
    const selSet = new Set(selectedAtomIds);
    setSelectedAtomIds([]);
    void commitActiveGraphEdit((draft) => {
      draft.atoms = draft.atoms.filter((a) => !selSet.has(a.id));
      draft.bonds = draft.bonds.filter((b) => !selSet.has(b.from) && !selSet.has(b.to));
    }, `已删除选中的 ${selSet.size} 个原子`);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showShortcutHelp) {
        e.preventDefault();
        setShowShortcutHelp(false);
        return;
      }
      if (
        !shouldCanvasHandleKeyboard({
          eventTarget: e.target,
          activeElement: document.activeElement,
          canvasHost: editorHostRef.current,
          globalState: useWorkspaceStore.getState(),
          hasLocalModal: showShortcutHelp,
        })
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedAtomIds(graph.atoms.map((a) => a.id));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        if (selectedAtomIds.length > 0) {
          copySelectedAtoms();
        } else if (graph.atoms.length > 0) {
          void graphToSmilesWorker(graph).then((smi) => {
            if (smi) {
              void copyTextToClipboard(smi);
              setClipNotice(`已复制 SMILES 到系统剪贴板：${smi}`);
              window.setTimeout(() => setClipNotice(null), 2200);
            }
          });
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        void handleSystemClipboardPaste();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAtomIds.length > 0 && hoveredAtomId === null) {
        e.preventDefault();
        deleteSelectedAtoms();
        return;
      }
      if (e.key === 'Enter' && draftArrows.length > 0) {
        e.preventDefault();
        void submitDraftArrows();
        return;
      }
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setShowShortcutHelp((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        if (showShortcutHelp) {
          setShowShortcutHelp(false);
          return;
        }
        setCtxMenu(null);
        if (draftArrows.length > 0) {
          e.preventDefault();
          clearDraftArrows();
        } else if (selectedAtomIds.length > 0) {
          setSelectedAtomIds([]);
        }
        return;
      }

      if (e.key === ' ' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 180 : 90;
        const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
        const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
        setPan((prev) => ({ x: prev.x - dx, y: prev.y - dy }));
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && hoveredAtomId === null && hoveredBondId === null) {
        const lk = e.key.toLowerCase();
        if (lk === 'h') {
          e.preventDefault();
          setNavMode('pan');
          return;
        }
        if (lk === 'm') {
          e.preventDefault();
          setNavMode('move');
          return;
        }
        if (lk === 'f') {
          e.preventDefault();
          if (e.shiftKey && selectedAtomIds.length > 0) {
            const selSet = new Set(selectedAtomIds);
            fitAtomsToViewport(graph.atoms.filter((a) => selSet.has(a.id)));
          } else {
            fitAtomsToViewport(graph.atoms);
          }
          return;
        }
        if (lk === 'g') {
          e.preventDefault();
          setShowGrid((v) => !v);
          return;
        }
      }

      // ChemDraw 风格悬停热键：悬停化学键直接按 1/2/3 改键级、w/d 设楔形/虚线、Delete 删键
      if (hoveredBondId !== null && hoveredAtomId === null) {
        const bk = e.key.toLowerCase();
        if (bk === '1' || bk === '2' || bk === '3') {
          e.preventDefault();
          const targetOrder = Number(bk);
          void commitActiveGraphEdit((draft) => {
            const b = draft.bonds.find((x) => x.id === hoveredBondId);
            if (b) b.order = targetOrder;
          }, `悬停热键设置键级为 ${targetOrder}`);
          return;
        }
        if (bk === 'w' || bk === 'd') {
          e.preventDefault();
          void setBondStereo(hoveredBondId, bk === 'w' ? 'Wedge' : 'Dash');
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          void deleteBond(hoveredBondId);
          return;
        }
      }

      if (hoveredAtomId !== null) {
        const k = e.key.toLowerCase();
        if (e.key === 'Enter' && draftArrows.length === 0) {
          e.preventDefault();
          const cur = graph.atoms.find((a) => a.id === hoveredAtomId);
          setHotspotPrompt({
            atomId: hoveredAtomId,
            value: cur?.superatom_label || cur?.r_group_label || '',
            expandMode: true,
          });
          return;
        }
        if (k === 'e') {
          const cur = graph.atoms.find((a) => a.id === hoveredAtomId);
          if (cur?.superatom_label && findSuperatomSpec(cur.superatom_label)) {
            e.preventDefault();
            void commitActiveGraphEdit((draft) => {
              expandSuperatomOnGraph(draft, hoveredAtomId, cur.superatom_label!);
            }, `已展开超原子 ${cur.superatom_label}`);
            return;
          }
        }
        if (k === 'r' && e.shiftKey) {
          e.preventDefault();
          void commitActiveGraphEdit((draft) => {
            setAtomRGroupLabel(draft, hoveredAtomId, 'R1');
          }, '标记为马库什 R1 基团');
          return;
        }
        if (HOTKEY_ELEMENTS[k]) {
          const meta = elementBySymbol(HOTKEY_ELEMENTS[k]);
          if (meta) {
            e.preventDefault();
            void setAtomElement(hoveredAtomId, meta.atomic_num);
          }
        } else if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          void adjustAtomCharge(hoveredAtomId, 1);
        } else if (e.key === '-') {
          e.preventDefault();
          void adjustAtomCharge(hoveredAtomId, -1);
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          void deleteAtom(hoveredAtomId);
        }
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') {
          e.preventDefault();
          setNavMode('select');
          setActiveTool('select');
        } else if (k === 'k') {
          e.preventDefault();
          setNavMode(null);
          setActiveTool('chain');
        } else if (k === 'b') {
          e.preventDefault();
          setNavMode(null);
          setActiveTool('bond');
        } else if (k === 'e') {
          e.preventDefault();
          setNavMode(null);
          setActiveTool('erase');
        } else if (k === 'z') {
          e.preventDefault();
          setNavMode(null);
          setActiveTool('benzene');
        } else if (HOTKEY_ELEMENTS[k]) {
          const meta = elementBySymbol(HOTKEY_ELEMENTS[k]);
          if (meta) {
            e.preventDefault();
            setActiveElement(meta.atomic_num);
            if (activeTool === 'erase' || activeTool === 'select' || navMode !== null) {
              setNavMode(null);
              setActiveTool('bond');
            }
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const stampRingAt = async (cx: number, cy: number, sides: number, aromatic: boolean) => {
    const coords = buildRingCoords(cx, cy, sides, BOND_LEN);
    await commitActiveGraphEdit((draft) => {
      let nextAtomId = draft.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
      let nextBondId = draft.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;

      const ringAtomIds: number[] = [];
      for (const [rx, ry] of coords) {
        const nearby = draft.atoms.find((a) => Math.hypot(a.pos_2d[0] - rx, a.pos_2d[1] - ry) < 18);
        if (nearby) {
          ringAtomIds.push(nearby.id);
        } else {
          const id = nextAtomId++;
          draft.atoms.push({
            id,
            atomic_num: 6,
            formal_charge: 0,
            lone_pairs: 0,
            radical_electrons: 0,
            implicit_h: 0,
            pos_2d: [rx, ry],
            pos_3d: null,
          });
          ringAtomIds.push(id);
        }
      }

      for (let i = 0; i < sides; i++) {
        const u = ringAtomIds[i];
        const v = ringAtomIds[(i + 1) % sides];
        const exists = draft.bonds.some(
          (b) => (b.from === u && b.to === v) || (b.from === v && b.to === u)
        );
        if (!exists && u !== v) {
          draft.bonds.push({
            id: nextBondId++,
            from: u,
            to: v,
            order: aromatic && i % 2 === 0 ? 2 : 1,
            stereo: 'None',
          });
        }
      }
    }, aromatic ? '已拼接苯环（凯库勒构型）' : `已拼接 ${sides} 元环`);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    blurActiveElementOutsideCanvas(editorHostRef.current);
    setCtxMenu(null);

    // 移动模式（move）：100% 复刻主画布三态视窗操控
    // - 左键按住：以画布中心划分 8 个 45° 象限，视窗向光标方向平滑巡航
    // - 右键短按（<220ms）：瞬移居中到点击处
    // - 右键长按（>=220ms）：进入全图鸟瞰，松开右键恢复原倍率并落点到光标位置
    if (navMode === 'move' && !spacePressed) {
      if (e.button === 0) {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        const mh = moveHoldRef.current;
        mh.active = true;
        mh.clientX = e.clientX;
        mh.clientY = e.clientY;
        mh.lastTs = performance.now();
        const step = (now: number) => {
          if (!mh.active || !svgRef.current) return;
          const dt = Math.min(0.05, Math.max(0.004, (now - mh.lastTs) / 1000));
          mh.lastTs = now;
          const rect = svgRef.current.getBoundingClientRect();
          const oct = computeOctant(mh.clientX, mh.clientY, rect);
          if (oct) {
            setMoveHoverDir(oct.dir);
            const speed = 300 + oct.intensity * 820;
            setPan((prev) => ({
              x: prev.x - oct.ux * speed * dt,
              y: prev.y - oct.uy * speed * dt,
            }));
          }
          mh.rafId = window.requestAnimationFrame(step);
        };
        if (mh.rafId !== null) window.cancelAnimationFrame(mh.rafId);
        mh.rafId = window.requestAnimationFrame(step);
        return;
      }
      if (e.button === 2) {
        e.preventDefault();
        suppressNextCtxMenuRef.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        const savedPan = { ...pan };
        const savedZoom = zoom;
        const timerId = window.setTimeout(() => {
          const mr = moveRightRef.current;
          if (!mr || !mr.active) return;
          mr.isOverview = true;
          setMoveBirdseyeActive(true);
          fitAtomsToViewport(graph.atoms);
        }, 220);
        moveRightRef.current = {
          active: true,
          savedPan,
          savedZoom,
          isOverview: false,
          timerId,
        };
        return;
      }
    }

    // 拖动模式 (pan) 下右键框选，与主画布完全一致
    if (e.button === 2 && navMode === 'pan' && !spacePressed) {
      e.preventDefault();
      const [mx, my] = clientToSvg(e);
      setMarquee({ x0: mx, y0: my, x1: mx, y1: my, additive: e.shiftKey });
      return;
    }

    const isPanTrigger =
      e.button === 1 ||
      e.button === 2 ||
      (e.button === 0 && (spacePressed || navMode === 'pan'));
    if (isPanTrigger) {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      panDragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        isRightButton: e.button === 2,
        moved: false,
      };
      return;
    }

    if (e.button !== 0) return;
    const [x, y] = clientToSvg(e);

    if (activeTemplate) {
      void resolveTemplateGraph(activeTemplate.smiles).then((tplG) => {
        if (!tplG) return;
        void commitActiveGraphEdit((draft) => {
          stampTemplateAtPoint(draft, tplG, x, y);
        }, `已放置模板：${activeTemplate.nameZh}`);
      });
      return;
    }
    if (activeTool === 'select' || navMode === 'select' || e.shiftKey) {
      setMarquee({ x0: x, y0: y, x1: x, y1: y, additive: e.shiftKey });
      return;
    }
    if (selectedAtomIds.length > 0) {
      setSelectedAtomIds([]);
    }
    if (activeTool === 'benzene') return void stampRingAt(x, y, 6, true);
    if (activeTool === 'cyclohexane') return void stampRingAt(x, y, 6, false);
    if (activeTool === 'cyclopentane') return void stampRingAt(x, y, 5, false);
    if (activeTool === 'bond') {
      setDragBond({ fromAtomId: null, x0: x, y0: y, x1: x, y1: y });
    } else if (activeTool === 'chain') {
      setDragChain({ startAtomId: null, points: [[x, y]] });
    }
  };

  const collectConnectedComponentAtomIds = (seedAtomId: number): number[] => {
    const adj = new Map<number, number[]>();
    for (const a of graph.atoms) adj.set(a.id, []);
    for (const b of graph.bonds) {
      adj.get(b.from)?.push(b.to);
      adj.get(b.to)?.push(b.from);
    }
    const visited = new Set<number>();
    const stack = [seedAtomId];
    visited.add(seedAtomId);
    while (stack.length > 0) {
      const u = stack.pop()!;
      for (const v of adj.get(u) ?? []) {
        if (!visited.has(v)) {
          visited.add(v);
          stack.push(v);
        }
      }
    }
    return Array.from(visited);
  };

  const handleAtomPointerDown = (atom: AtomNode, e: React.PointerEvent) => {
    if (spacePressed || navMode === 'pan' || navMode === 'move' || e.button === 1 || e.button === 2) {
      return;
    }
    e.stopPropagation();
    setCtxMenu(null);
    if (e.button !== 0) return;

    const dispPos = getAtomDisplayPos(atom);

    if (activeTemplate) {
      void resolveTemplateGraph(activeTemplate.smiles).then((tplG) => {
        if (!tplG) return;
        void commitActiveGraphEdit((draft) => {
          attachTemplateToAtom(draft, tplG, atom.id);
        }, `已将模板「${activeTemplate.nameZh}」贴附到原子 #${atom.id}`);
      });
      return;
    }

    if (activeTool === 'select' || navMode === 'select') {
      const [x, y] = clientToSvg(e);
      if (e.detail >= 2) {
        const compIds = collectConnectedComponentAtomIds(atom.id);
        setSelectedAtomIds((prev) =>
          e.shiftKey ? Array.from(new Set([...prev, ...compIds])) : compIds
        );
        setDragMove(null);
        return;
      }
      if (e.shiftKey) {
        setSelectedAtomIds((prev) =>
          prev.includes(atom.id) ? prev.filter((id) => id !== atom.id) : [...prev, atom.id]
        );
        return;
      }
      if (!selectedAtomIds.includes(atom.id)) {
        setSelectedAtomIds([atom.id]);
      }
      setDragMove({ startX: x, startY: y, dx: 0, dy: 0 });
      return;
    }

    if (activeTool === 'erase') return void deleteAtom(atom.id);
    if (activeTool === 'benzene') return void stampRingAt(dispPos[0] + BOND_LEN, dispPos[1], 6, true);
    if (activeTool === 'cyclohexane') return void stampRingAt(dispPos[0] + BOND_LEN, dispPos[1], 6, false);
    if (activeTool === 'cyclopentane') return void stampRingAt(dispPos[0] + BOND_LEN * 0.85, dispPos[1], 5, false);
    if (activeTool === 'arrow2' || activeTool === 'arrow1') {
      const electrons: 1 | 2 = activeTool === 'arrow2' ? 2 : 1;
      const source: ElectronSource =
        electrons === 1 && atom.radical_electrons > 0
          ? { Radical: atom.id }
          : { LonePair: atom.id };
      setDragArrow({ source, start: dispPos, cursor: dispPos, electrons });
      return;
    }
    if (activeTool === 'bond') {
      setDragBond({
        fromAtomId: atom.id,
        x0: dispPos[0],
        y0: dispPos[1],
        x1: dispPos[0],
        y1: dispPos[1],
      });
    } else if (activeTool === 'chain') {
      setDragChain({
        startAtomId: atom.id,
        points: [[dispPos[0], dispPos[1]]],
      });
    }
  };

  const handleBondPointerDown = (bond: BondEdge, e: React.PointerEvent) => {
    if (spacePressed || navMode === 'pan' || navMode === 'move' || e.button === 1 || e.button === 2) {
      return;
    }
    e.stopPropagation();
    setCtxMenu(null);
    if (e.button !== 0) return;

    if (activeTemplate) {
      void resolveTemplateGraph(activeTemplate.smiles).then((tplG) => {
        if (!tplG) return;
        void commitActiveGraphEdit((draft) => {
          fuseTemplateToBond(draft, tplG, bond.id);
        }, `已将模板「${activeTemplate.nameZh}」并环融合到化学键 #${bond.id}`);
      });
      return;
    }

    if (activeTool === 'select') {
      const [x, y] = clientToSvg(e);
      if (e.detail >= 2) {
        const compIds = collectConnectedComponentAtomIds(bond.from);
        setSelectedAtomIds((prev) =>
          e.shiftKey ? Array.from(new Set([...prev, ...compIds])) : compIds
        );
        setDragMove(null);
        return;
      }
      if (e.shiftKey) {
        setSelectedAtomIds((prev) => Array.from(new Set([...prev, bond.from, bond.to])));
      } else if (!selectedAtomIds.includes(bond.from) || !selectedAtomIds.includes(bond.to)) {
        setSelectedAtomIds([bond.from, bond.to]);
      }
      setDragMove({ startX: x, startY: y, dx: 0, dy: 0 });
      return;
    }

    if (activeTool === 'erase') return void deleteBond(bond.id);
    if (activeTool === 'wedge') return void setBondStereo(bond.id, 'Wedge');
    if (activeTool === 'dash') return void setBondStereo(bond.id, 'Dash');
    if (activeTool === 'arrow2' || activeTool === 'arrow1') {
      const mid = getBondMidpoint(graph, bond);
      if (!mid) return;
      setDragArrow({
        source: { Bond: bond.id },
        start: mid,
        cursor: mid,
        electrons: activeTool === 'arrow2' ? 2 : 1,
      });
      return;
    }
    if (activeTool === 'bond') {
      void cycleBondOrder(bond.id);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (navMode === 'move' && !spacePressed && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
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
    if (moveRightRef.current?.active) {
      return;
    }
    if (panDragRef.current) {
      const pd = panDragRef.current;
      const dx = e.clientX - pd.startClientX;
      const dy = e.clientY - pd.startClientY;
      if (Math.hypot(dx, dy) > 4) {
        pd.moved = true;
      }
      setPan({ x: pd.startPanX + dx, y: pd.startPanY + dy });
      return;
    }
    const [x, y] = clientToSvg(e);
    if (marquee) {
      setMarquee({ ...marquee, x1: x, y1: y });
      return;
    }
    if (dragMove) {
      setDragMove({ ...dragMove, dx: x - dragMove.startX, dy: y - dragMove.startY });
      return;
    }
    if (dragChain) {
      const origin = dragChain.points[0];
      setDragChain({
        ...dragChain,
        points: computeChainPoints(origin[0], origin[1], x, y),
      });
      return;
    }
    if (dragBond) {
      const dist = Math.hypot(x - dragBond.x0, y - dragBond.y0);
      if (dist < 14) {
        setDragBond({ ...dragBond, x1: dragBond.x0, y1: dragBond.y0 });
      } else {
        const magTarget = magneticSnap
          ? graph.atoms.find((a) => {
              if (a.id === dragBond.fromAtomId) return false;
              const p = getAtomDisplayPos(a);
              return Math.hypot(p[0] - x, p[1] - y) < 20;
            })
          : undefined;
        if (magTarget) {
          const mp = getAtomDisplayPos(magTarget);
          setDragBond({ ...dragBond, x1: mp[0], y1: mp[1] });
        } else {
          const useAngleSnap = e.altKey ? !angleSnap15 : angleSnap15;
          if (useAngleSnap) {
            const [sx, sy] = snapToStepDeg(dragBond.x0, dragBond.y0, x, y, BOND_LEN, 15);
            setDragBond({ ...dragBond, x1: sx, y1: sy });
          } else {
            setDragBond({
              ...dragBond,
              x1: Math.round(x * 10) / 10,
              y1: Math.round(y * 10) / 10,
            });
          }
        }
      }
    } else if (dragArrow) {
      setDragArrow({ ...dragArrow, cursor: [x, y] });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (moveHoldRef.current.active) {
      stopMoveHold();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }
    if (moveRightRef.current?.active) {
      const mr = moveRightRef.current;
      moveRightRef.current = null;
      if (mr.timerId !== null) window.clearTimeout(mr.timerId);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const rect = svgRef.current?.getBoundingClientRect();
      if (mr.isOverview) {
        setMoveBirdseyeActive(false);
        if (rect) {
          const { pan: curPan, zoom: curZoom } = panZoomLatestRef.current;
          const wx = (e.clientX - rect.left - curPan.x) / curZoom;
          const wy = (e.clientY - rect.top - curPan.y) / curZoom;
          setZoom(mr.savedZoom);
          setPan({
            x: Math.round(rect.width / 2 - wx * mr.savedZoom),
            y: Math.round(rect.height / 2 - wy * mr.savedZoom),
          });
        } else {
          setZoom(mr.savedZoom);
          setPan(mr.savedPan);
        }
      } else if (rect) {
        const { pan: curPan, zoom: curZoom } = panZoomLatestRef.current;
        const wx = (e.clientX - rect.left - curPan.x) / curZoom;
        const wy = (e.clientY - rect.top - curPan.y) / curZoom;
        setPan({
          x: Math.round(rect.width / 2 - wx * curZoom),
          y: Math.round(rect.height / 2 - wy * curZoom),
        });
      }
      return;
    }
    if (panDragRef.current) {
      const pd = panDragRef.current;
      panDragRef.current = null;
      if (pd.isRightButton && pd.moved) {
        suppressNextCtxMenuRef.current = true;
      }
      try {
        e.currentTarget.releasePointerCapture(pd.pointerId);
      } catch {
        // ignore
      }
      return;
    }
    const [x, y] = clientToSvg(e);

    if (marquee) {
      const minX = Math.min(marquee.x0, marquee.x1);
      const maxX = Math.max(marquee.x0, marquee.x1);
      const minY = Math.min(marquee.y0, marquee.y1);
      const maxY = Math.max(marquee.y0, marquee.y1);
      const dragged = maxX - minX > 6 || maxY - minY > 6;
      if (dragged) {
        const hit = graph.atoms
          .filter((a) => {
            const p = getAtomDisplayPos(a);
            return p[0] >= minX && p[0] <= maxX && p[1] >= minY && p[1] <= maxY;
          })
          .map((a) => a.id);
        setSelectedAtomIds((prev) =>
          marquee.additive ? Array.from(new Set([...prev, ...hit])) : hit
        );
      } else if (!marquee.additive) {
        setSelectedAtomIds([]);
      }
      setMarquee(null);
      return;
    }

    if (dragMove) {
      const { dx, dy } = dragMove;
      setDragMove(null);
      if (Math.hypot(dx, dy) > 3 && selectedAtomIds.length > 0) {
        const selSet = new Set(selectedAtomIds);
        const useAngleSnap = e.altKey ? !angleSnap15 : angleSnap15;
        void commitActiveGraphEdit((draft) => {
          for (const a of draft.atoms) {
            if (selSet.has(a.id)) {
              a.pos_2d = [a.pos_2d[0] + dx, a.pos_2d[1] + dy];
              a.pos_3d = null;
            }
          }
          // 单个端基原子拖拽松手且开启角度吸附（或按住 Alt 临时开启）时，自动对正标准键长与 15° 步进键角
          if (useAngleSnap && selSet.size === 1) {
            const movedId = selectedAtomIds[0];
            const movedAtom = draft.atoms.find((a) => a.id === movedId);
            const incident = draft.bonds.filter((b) => b.from === movedId || b.to === movedId);
            if (movedAtom && incident.length === 1) {
              const nbId = incident[0].from === movedId ? incident[0].to : incident[0].from;
              const nb = draft.atoms.find((a) => a.id === nbId);
              if (nb) {
                movedAtom.pos_2d = snapToStepDeg(
                  nb.pos_2d[0],
                  nb.pos_2d[1],
                  movedAtom.pos_2d[0],
                  movedAtom.pos_2d[1],
                  BOND_LEN,
                  15
                );
              }
            }
          }
        }, `已移动选中的 ${selSet.size} 个原子`);
      }
      return;
    }

    if (dragChain) {
      const pts = dragChain.points;
      const startAtomId = dragChain.startAtomId;
      setDragChain(null);
      if (pts.length >= 2) {
        void commitActiveGraphEdit((draft) => {
          let nextAtomId = draft.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
          let nextBondId = draft.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;
          const chainIds: number[] = [];
          for (let i = 0; i < pts.length; i++) {
            if (i === 0 && startAtomId !== null) {
              chainIds.push(startAtomId);
              continue;
            }
            const [px, py] = pts[i];
            const hit = draft.atoms.find(
              (a) => Math.hypot(a.pos_2d[0] - px, a.pos_2d[1] - py) < 18
            );
            if (hit) {
              chainIds.push(hit.id);
            } else {
              const id = nextAtomId++;
              draft.atoms.push({
                id,
                atomic_num: 6,
                formal_charge: 0,
                lone_pairs: 0,
                radical_electrons: 0,
                implicit_h: 0,
                pos_2d: [px, py],
                pos_3d: null,
              });
              chainIds.push(id);
            }
          }
          for (let i = 0; i < chainIds.length - 1; i++) {
            const u = chainIds[i];
            const v = chainIds[i + 1];
            if (u === v) continue;
            const exists = draft.bonds.some(
              (b) => (b.from === u && b.to === v) || (b.from === v && b.to === u)
            );
            if (!exists) {
              draft.bonds.push({
                id: nextBondId++,
                from: u,
                to: v,
                order: 1,
                stereo: 'None',
              });
            }
          }
        }, `已拉出 C${pts.length} 锯齿碳链`);
      }
      return;
    }

    if (dragBond) {
      const moved = Math.hypot(dragBond.x1 - dragBond.x0, dragBond.y1 - dragBond.y0) > 10;
      const snapshot = dragBond;
      setDragBond(null);

      void commitActiveGraphEdit((draft) => {
        let nextAtomId = draft.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
        let nextBondId = draft.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;

        let startId = snapshot.fromAtomId;
        if (startId === null) {
          startId = nextAtomId++;
          draft.atoms.push({
            id: startId,
            atomic_num: activeElement,
            formal_charge: 0,
            lone_pairs: 0,
            radical_electrons: 0,
            implicit_h: 0,
            pos_2d: [snapshot.x0, snapshot.y0],
            pos_3d: null,
          });
        } else if (!moved) {
          const existing = draft.atoms.find((a) => a.id === startId);
          if (existing && existing.atomic_num !== activeElement) {
            existing.atomic_num = activeElement;
          }
          return;
        }
        if (!moved) return;

        const snapRadius = magneticSnap ? 20 : 8;
        const hitTarget = draft.atoms.find(
          (a) =>
            a.id !== startId &&
            Math.hypot(a.pos_2d[0] - snapshot.x1, a.pos_2d[1] - snapshot.y1) < snapRadius
        );
        const endId = hitTarget ? hitTarget.id : nextAtomId++;
        if (!hitTarget) {
          draft.atoms.push({
            id: endId,
            atomic_num: activeElement,
            formal_charge: 0,
            lone_pairs: 0,
            radical_electrons: 0,
            implicit_h: 0,
            pos_2d: [snapshot.x1, snapshot.y1],
            pos_3d: null,
          });
        }

        const existingBond = draft.bonds.find(
          (b) => (b.from === startId && b.to === endId) || (b.from === endId && b.to === startId)
        );
        if (existingBond) {
          existingBond.order = Math.min(3, existingBond.order + 1);
        } else {
          draft.bonds.push({
            id: nextBondId++,
            from: startId,
            to: endId,
            order: 1,
            stereo: 'None',
          });
        }
      }, '已绘制化学键');
      return;
    }

    if (dragArrow) {
      const arrow = dragArrow;
      setDragArrow(null);

      const targetAtom = graph.atoms.find(
        (a) => Math.hypot(a.pos_2d[0] - x, a.pos_2d[1] - y) < 26
      );
      const targetBond = !targetAtom
        ? graph.bonds.find((b) => {
            const m = getBondMidpoint(graph, b);
            return m ? Math.hypot(m[0] - x, m[1] - y) < 24 : false;
          })
        : undefined;

      let target: ElectronTarget | null = null;
      if (targetAtom) {
        if ('LonePair' in arrow.source || 'Radical' in arrow.source) {
          const srcAtomId =
            'LonePair' in arrow.source ? arrow.source.LonePair : arrow.source.Radical;
          if (srcAtomId !== targetAtom.id) target = { NewBond: [srcAtomId, targetAtom.id] };
        } else if ('Bond' in arrow.source) {
          const srcBondId = arrow.source.Bond;
          const srcBond = graph.bonds.find((b) => b.id === srcBondId);
          if (srcBond) {
            if (srcBond.from === targetAtom.id || srcBond.to === targetAtom.id) {
              target = { Atom: targetAtom.id };
            } else {
              const a1 = graph.atoms.find((a) => a.id === srcBond.from);
              const a2 = graph.atoms.find((a) => a.id === srcBond.to);
              if (a1 && a2) {
                const d1 = Math.hypot(a1.pos_2d[0] - targetAtom.pos_2d[0], a1.pos_2d[1] - targetAtom.pos_2d[1]);
                const d2 = Math.hypot(a2.pos_2d[0] - targetAtom.pos_2d[0], a2.pos_2d[1] - targetAtom.pos_2d[1]);
                target = { NewBond: [d1 <= d2 ? a1.id : a2.id, targetAtom.id] };
              }
            }
          }
        }
      } else if (targetBond) {
        target = { NewBond: [targetBond.from, targetBond.to] };
      }

      if (target) {
        addDraftArrow({ electrons: arrow.electrons, source: arrow.source, target });
      }
    }
  };

  const mergedHighlightedAtoms = useMemo(
    () => Array.from(new Set([...highlightedAtomIds, ...selectedAtomIds])),
    [highlightedAtomIds, selectedAtomIds]
  );

  const selectionBox = useMemo(() => {
    if (selectedAtomIds.length === 0) return null;
    const selSet = new Set(selectedAtomIds);
    const pts = graph.atoms
      .filter((a) => selSet.has(a.id))
      .map((a) => displayPosMap.get(a.id) ?? a.pos_2d);
    if (pts.length === 0) return null;
    const dx = dragMove?.dx ?? 0;
    const dy = dragMove?.dy ?? 0;
    const minX = Math.min(...pts.map((p) => p[0] + dx)) - 18;
    const maxX = Math.max(...pts.map((p) => p[0] + dx)) + 18;
    const minY = Math.min(...pts.map((p) => p[1] + dy)) - 18;
    const maxY = Math.max(...pts.map((p) => p[1] + dy)) + 18;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }, [graph.atoms, displayPosMap, selectedAtomIds, dragMove]);

  if (!activeNode) return null;

  return (
    <div
      ref={editorHostRef}
      className="relative flex-1 min-h-0 w-full h-full bg-[var(--cb-canvas)] overflow-hidden flex flex-col"
    >
      {/* 顶部编辑器工具栏（与主画布 TopToolbar 视觉完全统一） */}
      <div
        data-layer="toolbar"
        className="h-10 px-3 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-xs shrink-0 gap-2"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {/* 2D 骨架 / 3D 立体 视图切换（与主画布一致的扁平高亮风格） */}
          <div className="inline-flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => useWorkspaceStore.getState().setEditorViewMode('2d')}
              className="cb-major-active inline-flex items-center gap-1 h-8 px-2 text-xs font-semibold transition-colors"
              title="当前处于 2D 骨架编辑视图"
            >
              <PenTool className="w-3.5 h-3.5" />
              2D 骨架
            </button>
            <button
              type="button"
              onClick={() => useWorkspaceStore.getState().setEditorViewMode('3d')}
              className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-medium transition-colors"
              title="切换到 3D 立体构建与几何验证视图"
            >
              <Box className="w-3.5 h-3.5" />
              3D 立体
            </button>
          </div>

          <span className="h-4 w-px bg-slate-800 shrink-0" />

          <span
            className="font-semibold cb-text-accent truncate max-w-[200px] px-1"
            title={activeNode.title}
          >
            {activeNode.title}
          </span>

          <span className="h-4 w-px bg-slate-800 shrink-0" />

          {/* 动作按钮组（与主画布一致的扁平幽灵按钮） */}
          <div className="inline-flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => void cleanActive2DLayout()}
              disabled={graph.atoms.length < 2}
              className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 disabled:opacity-40 text-xs font-medium transition-colors"
              title="规范化 2D 构型（按连通分子独立规整、等键长/等内角、保手性并防重叠，可 Ctrl+Z 撤销）"
            >
              <Wand2 className="w-3.5 h-3.5" />
              规范化
            </button>
            <button
              type="button"
              onClick={() => {
                if (!graph || graph.atoms.length === 0) return;
                const { graph: nextGraph, addedCount } = saturateAllHydrogensInGraph(graph);
                if (addedCount === 0) {
                  useWorkspaceStore.getState().flashStatusLight('warning', '所有主族原子均已满足常规价态，无需补氢');
                  return;
                }
                void commitActiveGraphEdit((draft) => {
                  draft.atoms = nextGraph.atoms;
                  draft.bonds = nextGraph.bonds;
                });
                useWorkspaceStore.getState().flashStatusLight('success', `已手动补齐 ${addedCount} 个氢原子（可 Ctrl+Z 撤销）`);
              }}
              disabled={graph.atoms.length < 1}
              className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 disabled:opacity-40 text-xs font-medium transition-colors"
              title="手动将所有不饱和主族原子补齐显式氢原子与单键（可 Ctrl+Z 撤销）"
            >
              <Plus className="w-3.5 h-3.5" />
              全部补齐氢
            </button>
            <button
              type="button"
              onClick={() => void handleCopyImageToClipboard()}
              disabled={graph.atoms.length === 0}
              className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 disabled:opacity-40 text-xs font-medium transition-colors"
              title="复制 3x 高清白底结构图到系统剪贴板，可直接 Ctrl+V 粘贴至 Word / PPT"
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
              复制图
            </button>
          </div>

          <span className="h-4 w-px bg-slate-800 shrink-0" />

          {/* 原子与氢显示选项（与主画布外观面板同步） */}
          <EditorHydrogenBar />

          <span className="h-4 w-px bg-slate-800 shrink-0" />

          {/* 磁吸与 15° 角度吸附图标开关 */}
          <div className="inline-flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMagneticSnap((v) => {
                  const next = !v;
                  try { localStorage.setItem('carbene-editor2d-magnetic-snap', next ? '1' : '0'); } catch {}
                  return next;
                });
              }}
              className={`inline-flex items-center justify-center h-8 w-8 transition-colors ${
                magneticSnap ? 'cb-btn-ghost-active' : 'cb-btn-ghost opacity-55'
              }`}
              aria-label={magneticSnap ? '磁吸连接：已开启' : '磁吸连接：已关闭'}
              title={`磁吸连接：${magneticSnap ? '已开启' : '已关闭'}（画键靠近已有原子时自动磁吸闭合，点击切换）`}
            >
              <Magnet className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setAngleSnap15((v) => {
                  const next = !v;
                  try { localStorage.setItem('carbene-editor2d-angle-snap-15', next ? '1' : '0'); } catch {}
                  return next;
                });
              }}
              className={`inline-flex items-center justify-center h-8 w-8 transition-colors ${
                angleSnap15 ? 'cb-btn-ghost-active' : 'cb-btn-ghost opacity-55'
              }`}
              aria-label={angleSnap15 ? '15° 角度吸附：已开启' : '15° 角度吸附：已关闭'}
              title={`15° 角度吸附：${angleSnap15 ? '已开启' : '已关闭'}（按住 Alt 可临时切换 15° 步进吸附，点击切换常驻）`}
            >
              <Compass className="w-3.5 h-3.5" />
            </button>
          </div>
          {clipNotice && (
            <span className="cb-pill-success px-2 py-0.5 rounded-full text-[calc(0.6875rem*var(--cb-text-scale))] shrink-0">
              {clipNotice}
            </span>
          )}

          {selectedAtomIds.length > 0 && (
            <div className="flex items-center gap-1 pl-2 ml-1 border-l border-slate-700">
              <span className="cb-text-accent font-mono text-[calc(0.6875rem*var(--cb-text-scale))] mr-0.5">
                已选 {selectedAtomIds.length} 原子
              </span>
              <button
                type="button"
                onClick={() => {
                  const expanded = new Set<number>();
                  for (const id of selectedAtomIds) {
                    for (const cid of collectConnectedComponentAtomIds(id)) expanded.add(cid);
                  }
                  setSelectedAtomIds(Array.from(expanded));
                }}
                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 cb-text-accent text-[calc(0.6875rem*var(--cb-text-scale))]"
                title="扩展选中至所属整个连通分子（也可在选择模式下双击任意原子/化学键）"
              >
                选整分子
              </button>
              <button
                type="button"
                onClick={() => rotateSelected(-15)}
                className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                title="逆时针旋转 15°"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => rotateSelected(15)}
                className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                title="顺时针旋转 15°"
              >
                <RotateCw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => flipSelected('x')}
                className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                title="水平镜像翻转"
              >
                <FlipHorizontal2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => flipSelected('y')}
                className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                title="垂直镜像翻转"
              >
                <FlipVertical2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  copySelectedAtoms();
                  pasteClipboardAtoms();
                }}
                className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                title="复制并粘贴选中基团 (Ctrl+C / Ctrl+V)"
              >
                <Copy className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const selSet = new Set(selectedAtomIds);
                  void commitActiveGraphEdit((draft) => {
                    for (const a of draft.atoms) {
                      if (selSet.has(a.id)) a.formal_charge += 1;
                    }
                  }, '选中原子形式电荷 +1');
                }}
                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 cb-text-warn font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                title="选中原子电荷 +1"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => {
                  const selSet = new Set(selectedAtomIds);
                  void commitActiveGraphEdit((draft) => {
                    for (const a of draft.atoms) {
                      if (selSet.has(a.id)) a.formal_charge -= 1;
                    }
                  }, '选中原子形式电荷 -1');
                }}
                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 cb-text-accent font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                title="选中原子电荷 -1"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => {
                  const selSet = new Set(selectedAtomIds);
                  void commitActiveGraphEdit((draft) => {
                    for (const a of draft.atoms) {
                      if (selSet.has(a.id)) {
                        a.radical_electrons = a.radical_electrons > 0 ? 0 : 1;
                      }
                    }
                  }, '切换单电子自由基标记 •');
                }}
                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 cb-text-warn font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                title="切换自由基单电子 •"
              >
                •
              </button>
              <button
                type="button"
                onClick={deleteSelectedAtoms}
                className="p-1 rounded cb-bg-danger-soft hover:cb-bg-danger-soft-hover cb-text-danger"
                title="删除选中原子 (Delete)"
              >
                <Trash2 className="w-3 h-3" />
              </button>
              {(() => {
                const selSet = new Set(selectedAtomIds);
                const selBondCount = graph.bonds.filter((b) => selSet.has(b.from) && selSet.has(b.to)).length;
                if (selBondCount < 2 && !(graph.custom_pi_systems?.length)) return null;
                return (
                  <div className="inline-flex items-center gap-1 pl-1.5 ml-0.5 border-l border-slate-700">
                    {selBondCount >= 2 && (
                      <>
                        <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 font-mono">
                          πe
                        </span>
                        <input
                          type="number"
                          min={2}
                          max={64}
                          step={1}
                          value={customPiElectrons}
                          onChange={(e) => setCustomPiElectrons(e.target.value)}
                          className="w-10 px-1 py-0.5 rounded bg-slate-900 border border-slate-700 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-slate-100 text-center"
                          title="输入自定义大 π 键电子数（如苯环 6、环丙烯阳离子 2、烯丙基 4）"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const piVal = Math.max(2, parseInt(customPiElectrons, 10) || selectedAtomIds.length);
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
                            }, `一键芳香化/自定义大 π 键 ${sys.label}`);
                            if (!showDelocalizedPi) toggleDelocalizedPi();
                            setClipNotice(`已创建大 π 键 ${sys.label}`);
                          }}
                          className="px-1.5 py-0.5 rounded cb-bg-accent-soft hover:cb-bg-accent-soft-hover cb-text-accent font-medium text-[calc(0.6875rem*var(--cb-text-scale))] whitespace-nowrap"
                          title="将选中的多个键一键芳香化/设为自定义离域大 π 键"
                        >
                          一键芳香化(Π)
                        </button>
                      </>
                    )}
                    {(graph.custom_pi_systems?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          void commitActiveGraphEdit((draft) => {
                            draft.custom_pi_systems = [];
                          }, '清除自定义大 π 键');
                          setClipNotice('已清除自定义大 π 键');
                        }}
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[calc(0.625rem*var(--cb-text-scale))]"
                        title="清除手动创建的自定义大 π 键"
                      >
                        清除Π
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowShortcutHelp((v) => !v)}
            className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-mono"
            title="快捷键速查表 (?)"
          >
            ? 快捷键
          </button>
          <button
            type="button"
            onClick={() => closeNodeEditor()}
            className="cb-btn-primary inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
            完成并返回画布
          </button>
        </div>
      </div>

      <div className="relative flex-1 min-h-0 overflow-hidden">
        {/* 左侧元素栏（2 列紧凑网格，一次展示 18 种常用元素 + 118 周期表 + 模板，与 3D 编辑器完全一致） */}
        <div
          data-layer="toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="absolute left-3 top-3 bottom-16 z-20 flex flex-col items-start pointer-events-none"
        >
          <div className="cb-bauhaus-card pointer-events-auto max-h-full overflow-y-auto no-scrollbar p-1.5 bg-slate-900 space-y-1">
            <div className="grid grid-cols-2 gap-1">
              {QUICK_ELEMENTS.map((el) => (
                <button
                  key={el.z}
                  type="button"
                  onClick={() => {
                    setActiveElement(el.z);
                    setNavMode(null);
                    if (activeTool === 'erase' || activeTool === 'select') setActiveTool('bond');
                  }}
                  title={el.title}
                  className={`w-7 h-7 flex items-center justify-center text-[calc(0.6875rem*var(--cb-text-scale))] font-mono transition-colors ${
                    activeElement === el.z
                      ? 'cb-block-active font-bold'
                      : 'cb-btn-secondary'
                  }`}
                >
                  {el.symbol}
                </button>
              ))}
            </div>
            {!QUICK_ELEMENTS.some((e) => e.z === activeElement) && (
              <button
                type="button"
                onClick={() => setShowPeriodicModal(true)}
                className="w-full h-7 flex items-center justify-center text-[calc(0.6875rem*var(--cb-text-scale))] font-mono cb-pill-warn font-bold"
                title="当前已从周期表选用的元素（点击重新选择）"
              >
                {elementByNum(activeElement).symbol}
              </button>
            )}
            <div className="border-t border-slate-800 pt-1 space-y-1">
              <button
                type="button"
                onClick={() => setShowPeriodicModal(true)}
                className="w-full h-7 flex items-center justify-center text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 hover:bg-slate-800 font-mono"
                title="打开 118 元素周期表选定绘图元素"
              >
                118▾
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('build')}
                className="w-full h-7 flex items-center justify-center text-[calc(0.625rem*var(--cb-text-scale))] cb-pill-accent"
                title="打开 304+ 结构模板与多肽/核酸构建器"
              >
                模板
              </button>
            </div>
          </div>
        </div>

        {/* 左下角成键 / 环 / 机理箭头横向工具栏（与 3D 编辑器左下角成键栏对称统一） */}
        <div
          data-layer="toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="cb-bauhaus-card cb-dock-left absolute left-3 bottom-3 z-20 flex items-center gap-0.5 px-1.5 py-1 bg-slate-900 max-w-[calc(100vw-1.5rem)] overflow-x-auto no-scrollbar"
        >
          {BOND_TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setNavMode(null);
                setActiveTool(t.id);
              }}
              title={t.label}
              className={`h-7 w-7 flex items-center justify-center transition-colors ${
                navMode === null && activeTool === t.id
                  ? 'cb-block-active font-semibold'
                  : 'cb-btn-ghost'
              }`}
            >
              {t.icon}
            </button>
          ))}
          <span className="cb-divider-v" />
          {RING_TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setNavMode(null);
                setActiveTool(t.id);
              }}
              title={t.label}
              className={`h-7 w-7 flex items-center justify-center transition-colors ${
                navMode === null && activeTool === t.id
                  ? 'cb-block-active font-semibold'
                  : 'cb-btn-ghost'
              }`}
            >
              {t.icon}
            </button>
          ))}
          <span className="cb-divider-v" />
          {ARROW_TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setNavMode(null);
                setActiveTool(t.id);
              }}
              title={t.label}
              className={`h-7 w-7 flex items-center justify-center transition-colors ${
                navMode === null && activeTool === t.id
                  ? 'cb-block-active font-semibold'
                  : 'cb-btn-ghost'
              }`}
            >
              {t.icon}
            </button>
          ))}
        </div>

        {/* 右下角画布操控底栏（复刻无限画布视觉规范：选择/拖动/移动 + 刷新/撤销/重做/复制/全选/红色橡皮擦 + 居中/网格/缩放） */}
        <div
          data-layer="toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="cb-bauhaus-card cb-dock-right absolute right-3 bottom-3 z-20 flex items-center gap-0.5 px-1.5 py-1 text-xs max-w-[calc(100vw-1.5rem)] overflow-x-auto no-scrollbar"
        >
          <div className="inline-flex items-center bg-[var(--cb-surface-alt)] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setNavMode('select');
                setActiveTool('select');
              }}
              className={`inline-flex items-center gap-1 h-6 px-2 font-medium transition-colors ${
                navMode === 'select' || (navMode === null && activeTool === 'select')
                  ? 'cb-major-active font-semibold'
                  : 'cb-btn-ghost'
              }`}
              title="选择模式（V）：左键框选与拖动原子 · 右键拖动画布"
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
              title="拖动模式（H）：左键拖动画布 · 右键框选（任意模式下按住 Space / 中键亦可平移）"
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
              title="移动模式（M）：左键按住 8 象限平滑巡航 · 右键短按瞬移居中 · 右键长按全图鸟瞰着陆（↑↓←→ 方向键平移）"
            >
              <Move className="w-3.5 h-3.5" />
              <span>移动</span>
            </button>
          </div>

          <span className="cb-divider-v" />

          <button
            type="button"
            onClick={() => void cleanActive2DLayout()}
            disabled={graph.atoms.length < 2}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
            title="规范化 2D 构型（重整键长与内角）"
          >
            <RefreshCw className="w-3.5 h-3.5" />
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
              copySelectedAtoms();
              pasteClipboardAtoms();
            }}
            disabled={selectedAtomIds.length === 0}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
            title="复制选中原子/基团 (Ctrl+C / Ctrl+V)"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setNavMode('select');
              setActiveTool('select');
              setSelectedAtomIds(graph.atoms.map((a) => a.id));
            }}
            disabled={graph.atoms.length === 0}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
            title="全选全部原子 (Ctrl+A)"
          >
            <CheckSquare className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedAtomIds.length > 0 && activeTool !== 'erase') {
                deleteSelectedAtoms();
              } else {
                setNavMode(null);
                setActiveTool(activeTool === 'erase' ? 'bond' : 'erase');
              }
            }}
            className={`h-7 w-7 inline-flex items-center justify-center transition-colors ${
              navMode === null && activeTool === 'erase'
                ? 'cb-major-active'
                : 'cb-btn-ghost cb-text-danger hover:cb-text-danger'
            }`}
            title={
              selectedAtomIds.length > 0 && activeTool !== 'erase'
                ? `删除已选 ${selectedAtomIds.length} 个原子（再次点击切换橡皮擦工具）`
                : '橡皮擦工具（E）：点击原子或化学键擦除'
            }
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>

          <span className="cb-divider-v" />

          <button
            type="button"
            onClick={() => {
              if (selectedAtomIds.length > 0) {
                const selSet = new Set(selectedAtomIds);
                fitAtomsToViewport(graph.atoms.filter((a) => selSet.has(a.id)));
              } else {
                fitAtomsToViewport(graph.atoms);
              }
            }}
            disabled={graph.atoms.length === 0}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
            title="聚焦选中原子到视口居中（Shift+F）"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fitAtomsToViewport(graph.atoms)}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center"
            title="适应整个分子居中显示（F）"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center"
            title={showGrid ? '隐藏背景网格（G）' : '显示背景网格（G）'}
          >
            {showGrid ? <Grid3X3 className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
          </button>

          <span className="cb-divider-v" />

          <button
            type="button"
            onClick={() => applyZoomDelta(-0.15)}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center"
            title="缩小画布"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyZoomDelta(0.15)}
            className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center"
            title="放大画布"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fitAtomsToViewport(graph.atoms)}
            className="cb-btn-ghost h-7 px-1.5 font-mono text-[11px] tabular-nums"
            title="点击自适应居中"
          >
            {Math.round(zoom * 100)}%
          </button>
        </div>

        {showGrid && (
          <div
            className="pointer-events-none absolute inset-0 opacity-25"
            style={{
              backgroundImage: 'radial-gradient(#334155 1px, transparent 1px)',
              backgroundSize: `${Math.max(10, 24 * zoom)}px ${Math.max(10, 24 * zoom)}px`,
              backgroundPosition: `${pan.x}px ${pan.y}px`,
            }}
          />
        )}

        {moveBirdseyeActive && (
          <div
            data-layer="overlay"
            className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full cb-bg-accent-soft border cb-border-accent-soft cb-text-accent text-xs font-semibold shadow-lg backdrop-blur-md"
          >
            鸟瞰定位中 · 移动鼠标瞄准目标位置，松开右键立即着陆
          </div>
        )}

        <svg
          ref={svgRef}
          className={`relative w-full h-full touch-none ${
            spacePressed || navMode === 'pan'
              ? 'cursor-grab active:cursor-grabbing'
              : navMode === 'move'
                ? octantCursorClass(moveHoverDir)
                : activeTool === 'select' || navMode === 'select'
                  ? 'cursor-default'
                  : 'cursor-crosshair'
          }`}
          onWheel={handleSvgWheel}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (suppressNextCtxMenuRef.current) {
              suppressNextCtxMenuRef.current = false;
              return;
            }
            const [x, y] = clientToSvg(e);
            const hitAtom = graph.atoms.find((a) => {
              const p = getAtomDisplayPos(a);
              return Math.hypot(p[0] - x, p[1] - y) < 20;
            });
            const hitBond = !hitAtom
              ? displayGraph.bonds.find((b) => {
                  const m = getBondMidpoint(displayGraph, b);
                  return m ? Math.hypot(m[0] - x, m[1] - y) < 18 : false;
                })
              : undefined;
            setCtxMenu({
              x: e.clientX,
              y: e.clientY,
              atomId: hitAtom?.id ?? null,
              bondId: hitBond?.id ?? null,
            });
          }}
        >
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            <g transform={spacingTransform}>
            <MoleculeSvg
              graph={graph}
              typographyScale={spacingScale}
              draftArrows={draftArrows}
              showLonePairs={showLonePairs}
              showFormalCharges={showFormalCharges}
              showDelocalizedPi={showDelocalizedPi}
              showGasteigerHeatmap={heatmapMode !== 'none'}
              heatmapMode={heatmapMode}
              showHbdHbaBadges={showHbdHbaBadges}
              showAtomIds={showAtomIds}
              showCipLabels={showCipLabels}
              cipAtoms={activeOclAnalysis?.cipAtoms}
              cipBonds={activeOclAnalysis?.cipBonds}
              highlightedAtomIds={mergedHighlightedAtoms}
              hoveredAtomId={hoveredAtomId}
              hoveredBondId={hoveredBondId}
              interactive
              onAtomPointerDown={handleAtomPointerDown}
              onAtomPointerEnter={(a) => setHoveredAtomId(a.id)}
              onAtomPointerLeave={() => setHoveredAtomId(null)}
              onBondPointerDown={handleBondPointerDown}
              onBondPointerEnter={(b) => setHoveredBondId(b.id)}
              onBondPointerLeave={() => setHoveredBondId(null)}
            />

            {selectionBox && (
              <rect
                x={selectionBox.x}
                y={selectionBox.y}
                width={selectionBox.w}
                height={selectionBox.h}
                rx={6}
                fill="rgba(56, 189, 248, 0.08)"
                stroke="#38bdf8"
                strokeWidth={1.5 / zoom}
                strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                className="pointer-events-none"
              />
            )}

            {marquee && (
              <rect
                x={Math.min(marquee.x0, marquee.x1)}
                y={Math.min(marquee.y0, marquee.y1)}
                width={Math.abs(marquee.x1 - marquee.x0)}
                height={Math.abs(marquee.y1 - marquee.y0)}
                fill="rgba(56, 189, 248, 0.14)"
                stroke="#38bdf8"
                strokeWidth={1.5 / zoom}
                strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                className="pointer-events-none"
              />
            )}

            {dragBond && Math.hypot(dragBond.x1 - dragBond.x0, dragBond.y1 - dragBond.y0) > 10 && (
              <line
                x1={dragBond.x0}
                y1={dragBond.y0}
                x2={dragBond.x1}
                y2={dragBond.y1}
                stroke="#38bdf8"
                strokeWidth={2.4}
                strokeDasharray="5 3"
                className="pointer-events-none"
              />
            )}

          {dragChain && dragChain.points.length >= 2 && (() => {
            const pts = dragChain.points;
            const poly = pts.map((p) => p.join(',')).join(' ');
            const tip = pts[pts.length - 1];
            return (
              <g className="pointer-events-none">
                <polyline
                  points={poly}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                  strokeLinejoin="round"
                />
                {pts.map((p, i) => (
                  <circle key={i} cx={p[0]} cy={p[1]} r={3.2} fill="#10b981" />
                ))}
                <g transform={`translate(${tip[0] + 12}, ${tip[1] - 16})`}>
                  <rect x={0} y={-11} width={44} height={18} rx={6} fill="#059669" />
                  <text x={22} y={2} textAnchor="middle" fontSize={11} fontWeight={700} fill="#ffffff">
                    C{pts.length}
                  </text>
                </g>
              </g>
            );
          })()}

          {dragArrow && (() => {
            const { path, tipAngle, tipPoint } = computeCurvedArrowPath(
              dragArrow.start,
              dragArrow.cursor
            );
            const color = dragArrow.electrons === 2 ? '#f59e0b' : '#22d3ee';
            return (
              <g className="pointer-events-none" opacity={0.85}>
                <path d={path} fill="none" stroke={color} strokeWidth={2.2} strokeDasharray="5 3" />
                <g transform={`translate(${tipPoint[0]}, ${tipPoint[1]}) rotate(${(tipAngle * 180) / Math.PI})`}>
                  <polygon points="0,0 -10,-4 -7,0 -10,4" fill={color} />
                </g>
              </g>
            );
          })()}
            </g>
          </g>
        </svg>

        {ctxMenu && (
          <div
            className="fixed z-50 min-w-[168px] rounded-lg bg-slate-900 border border-slate-700 shadow-2xl py-1 text-xs text-slate-200"
            style={{ left: ctxMenu.x, top: ctxMenu.y }}
            onClick={() => setCtxMenu(null)}
          >
            <button
              type="button"
              onClick={() => setActiveTool(activeTool === 'select' ? 'bond' : 'select')}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
            >
              {activeTool === 'select' ? '切换为「绘键/原子」工具' : '切换为「框选/移动」工具'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedAtomIds(graph.atoms.map((a) => a.id))}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
            >
              全选分子原子 (Ctrl+A)
            </button>
            {selectedAtomIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    copySelectedAtoms();
                    pasteClipboardAtoms();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
                >
                  复制并粘贴选中基团
                </button>
                <button
                  type="button"
                  onClick={() => rotateSelected(30)}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
                >
                  顺时针旋转 30°
                </button>
                <button
                  type="button"
                  onClick={deleteSelectedAtoms}
                  className="w-full text-left px-3 py-1.5 hover:cb-bg-danger-soft-hover cb-text-danger"
                >
                  删除选中原子 ({selectedAtomIds.length})
                </button>
              </>
            )}
            {selectedAtomIds.length >= 2 && (
              <button
                type="button"
                onClick={() => {
                  void commitActiveGraphEdit((draft) => {
                    addPolymerSGroup(draft, selectedAtomIds, 'n', 'SRU');
                  }, `已为 ${selectedAtomIds.length} 个原子添加聚合物重复单元 [...]n`);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-800 cb-text-kinetics"
              >
                包装为聚合物 S-Group [...]n
              </button>
            )}
            {ctxMenu.atomId !== null && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const cur = graph.atoms.find((a) => a.id === ctxMenu.atomId);
                    setHotspotPrompt({
                      atomId: ctxMenu.atomId!,
                      value: cur?.superatom_label || cur?.r_group_label || '',
                      expandMode: true,
                    });
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800 cb-text-success border-t border-slate-800"
                >
                  超原子缩写 / R-group (Enter)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void commitActiveGraphEdit((draft) => {
                      const a = draft.atoms.find((x) => x.id === ctxMenu.atomId);
                      const curKind = a?.enhanced_stereo?.kind;
                      const nextKind = !curKind ? 'ABS' : curKind === 'ABS' ? 'OR' : curKind === 'OR' ? 'AND' : null;
                      assignEnhancedStereoGroup(draft, ctxMenu.atomId!, nextKind, 1);
                    }, '切换增强立体化学标注 (ABS / OR1 / AND1)');
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800 cb-text-warn"
                >
                  切换增强立体 (ABS / OR1 / AND1)
                </button>
                <button
                  type="button"
                  onClick={() => void deleteAtom(ctxMenu.atomId!)}
                  className="w-full text-left px-3 py-1.5 hover:cb-bg-danger-soft-hover cb-text-danger border-t border-slate-800"
                >
                  删除原子 #{ctxMenu.atomId}
                </button>
              </>
            )}
            {ctxMenu.bondId !== null && (
              <button
                type="button"
                onClick={() => void deleteBond(ctxMenu.bondId!)}
                className="w-full text-left px-3 py-1.5 hover:cb-bg-danger-soft-hover cb-text-danger border-t border-slate-800"
              >
                删除化学键 #{ctxMenu.bondId}
              </button>
            )}
            <button
              type="button"
              onClick={() => void cleanActive2DLayout()}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-800 border-t border-slate-800"
            >
              整理 2D 构型
            </button>
          </div>
        )}

        {/* ChemDraw 风格 Hotspot 超原子缩写 / R-group 快捷输入浮窗 */}
        {hotspotPrompt && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-16 left-1/2 -translate-x-1/2 z-40 w-[340px] rounded-xl bg-slate-900/95 border cb-border-success-soft shadow-2xl p-3 text-xs text-slate-200 space-y-2 backdrop-blur-md"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold cb-text-success">
                Hotspot 超原子 / R-group（原子 #{hotspotPrompt.atomId}）
              </span>
              <button
                type="button"
                onClick={() => setHotspotPrompt(null)}
                className="text-slate-400 hover:text-slate-100"
              >
                ✕
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = hotspotPrompt.value.trim();
                const aid = hotspotPrompt.atomId;
                const expand = hotspotPrompt.expandMode;
                setHotspotPrompt(null);
                if (!val) return;
                void commitActiveGraphEdit((draft) => {
                  if (expand && findSuperatomSpec(val)) {
                    expandSuperatomOnGraph(draft, aid, val);
                  } else {
                    setAtomFoldedSuperatom(draft, aid, val);
                  }
                }, `Hotspot 应用 ${val}`);
              }}
              className="space-y-2"
            >
              <input
                autoFocus
                value={hotspotPrompt.value}
                onChange={(e) => setHotspotPrompt({ ...hotspotPrompt, value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setHotspotPrompt(null);
                }}
                placeholder="输入 Boc / Ph / OTf / Ts / CO2Me / CF3 / R1..."
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100 font-mono text-xs focus:cb-border-accent focus:outline-none"
              />
              <div className="flex flex-wrap gap-1">
                {['Ph', 'Boc', 'OTf', 'CO2Me', 'CF3', 'Ts', 'TMS', 'R1'].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setHotspotPrompt({ ...hotspotPrompt, value: chip })}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 cb-text-success font-mono text-[calc(0.625rem*var(--cb-text-scale))]"
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between pt-1">
                <label className="inline-flex items-center gap-1.5 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hotspotPrompt.expandMode}
                    onChange={(e) => setHotspotPrompt({ ...hotspotPrompt, expandMode: e.target.checked })}
                    className="cb-accent-success"
                  />
                  <span>立即展开为完整原子图（不勾选则折叠缩写）</span>
                </label>
                <button
                  type="submit"
                  className="cb-btn-primary px-2.5 py-1 rounded font-semibold"
                >
                  应用
                </button>
              </div>
              <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                内置 {SUPERATOM_LIBRARY.length} 种超原子缩写；悬停原子按 E 可展开已折叠缩写，悬停键按 1/2/3/W/D 快速改键。
              </div>
            </form>
          </div>
        )}

        {(draftArrows.length > 0 || mechanismError) && (
          <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[92%]">
            {mechanismError && (
              <div className="px-3.5 py-1.5 rounded-lg cb-bg-danger-soft border cb-border-danger-soft text-xs cb-text-danger shadow-lg">
                {mechanismError}
              </div>
            )}
            {draftArrows.length > 0 && (
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900/95 border cb-border-warn-soft shadow-2xl text-xs backdrop-blur-md">
                <span className="cb-text-warn font-medium">
                  弯箭头草稿态：{draftArrows.length} 根并发箭头
                </span>
                <button
                  type="button"
                  onClick={removeLastDraftArrow}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 rounded"
                >
                  <RotateCcw className="w-3 h-3" />
                  撤回
                </button>
                <button
                  type="button"
                  onClick={clearDraftArrows}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 rounded"
                >
                  <Trash2 className="w-3 h-3" />
                  清空
                </button>
                <button
                  type="button"
                  onClick={() => void submitDraftArrows()}
                  className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  推演并生长产物节点 (Enter)
                </button>
              </div>
            )}
          </div>
        )}

        {showShortcutHelp && (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 backdrop-blur-[2px] p-4"
            onMouseDown={() => setShowShortcutHelp(false)}
          >
            <div
              className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-4 space-y-3 text-xs text-slate-200"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="font-semibold text-slate-100">2D 编辑器快捷键速查（ChemDraw 风格）</span>
                <button
                  type="button"
                  onClick={() => setShowShortcutHelp(false)}
                  className="cb-btn-secondary px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  Esc
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
                <div className="space-y-1">
                  <div className="text-slate-400 font-semibold">元素热键（悬停/切换）</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">C N O P S</kbd> 碳/氮/氧/磷/硫</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">F L R I</kbd> 氟/氯/溴/碘（Shift+R 标 R1）</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">B H</kbd> 硼 / 氢</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">+/−</kbd> 悬停增减形式电荷</div>
                </div>
                <div className="space-y-1">
                  <div className="text-slate-400 font-semibold">键/工具与编辑</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">1 / 2 / 3</kbd> 悬停键改单/双/三键</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">W / D</kbd> 悬停键设楔形/虚线键</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">V / H / M</kbd> 选择 / 拖动 / 移动（8 象限巡航·鸟瞰）</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">↑↓←→</kbd> 平移视图（Shift 加倍）· <kbd className="px-1 rounded bg-slate-800 font-mono">F</kbd> 居中</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">B/K/E/Z</kbd> 键 / 碳链 / 橡皮 / 苯环</div>
                  <div><kbd className="px-1 rounded bg-slate-800 font-mono">Ctrl+C / V</kbd> 复制SMILES/跨软件粘贴</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
