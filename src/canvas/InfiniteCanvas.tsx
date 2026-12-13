import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Edit3,
  Flame,
  FlaskConical,
  FolderOpen,
  GraduationCap,
  LayoutGrid,
  Maximize2,
  Play,
  Plus,
  Sparkles,
  Square,
  Sun,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MoleculeSvg } from '../editor2d/MoleculeSvg';
import { openChemFile } from '../kernel/kernelBridge';
import { computeSummary } from '../kernel/localKernel';
import { matchVisualMechanismForEdge } from '../kernel/mechanismVisualAtlas';
import {
  analyzeReactionEdge,
  ensureExtendedReactionKbLoaded,
  getAllReactionKbEntries,
  subscribeReactionKbLoaded,
  type ReactionCategory,
  type ReactionConditionsInput,
} from '../kernel/reactionKnowledgeBase';
import type { CanvasNode } from '../kernel/types';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { QuickAddSubstanceModal } from '../ui/QuickAddSubstanceModal';
import { MechanismVisualViewer } from './MechanismVisualViewer';

const CARD_W = 280;
const CARD_H = 244;

/**
 * 计算分子卡片的 viewBox。
 *
 * SVG 默认 preserveAspectRatio="xMidYMid meet" 会按容器较紧的一边等比缩放，
 * 因此 viewBox 的宽高比必须与卡片可视区一致，否则分子会被缩成一小块、四周留大片空白。
 * 这里把 viewBox 撑到卡片宽高比，再让分子在其中居中。
 */
function computeGraphViewBox(node: CanvasNode): string {
  if (node.graph.atoms.length === 0) return '0 0 300 200';
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const a of node.graph.atoms) {
    minX = Math.min(minX, a.pos_2d[0]);
    maxX = Math.max(maxX, a.pos_2d[0]);
    minY = Math.min(minY, a.pos_2d[1]);
    maxY = Math.max(maxY, a.pos_2d[1]);
  }

  // 原子坐标之外，元素符号标签、隐式氢与电荷会溢出边界，留足内边距避免被裁。
  const pad = 52;
  const contentW = Math.max(120, maxX - minX + pad * 2);
  const contentH = Math.max(90, maxY - minY + pad * 2);

  // 卡片预览区宽高比（须与实际渲染容器一致，否则 meet 缩放会留大片空白）
  const RATIO = 1.52;
  let w = contentW;
  let h = contentH;
  if (w / h < RATIO) {
    w = h * RATIO;
  } else {
    h = w / RATIO;
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return `${(cx - w / 2).toFixed(0)} ${(cy - h / 2).toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}`;
}

/**
 * 可计算无限合成画布（性能隔离设计）：
 * - 未进入编辑态的所有分子节点均以零监听静态 SVG 卡片渲染，几十个节点依然 60fps 丝滑平移缩放
 * - 双击任意分子卡片立即进入单一共享 2D 编辑器与弯箭头推演态
 */
export const InfiniteCanvas: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const showLonePairs = useWorkspaceStore((s) => s.showLonePairs);
  const heatmapMode = useWorkspaceStore((s) => s.heatmapMode);
  const showHbdHbaBadges = useWorkspaceStore((s) => s.showHbdHbaBadges);
  const showCipLabels = useWorkspaceStore((s) => s.showCipLabels);
  const activeOclAnalysis = useWorkspaceStore((s) => s.activeOclAnalysis);
  const highlightedAtomIds = useWorkspaceStore((s) => s.highlightedAtomIds);

  const selectNode = useWorkspaceStore((s) => s.selectNode);
  const openNodeEditor = useWorkspaceStore((s) => s.openNodeEditor);
  const moveNode = useWorkspaceStore((s) => s.moveNode);
  const loadTeachingCanvas = useWorkspaceStore((s) => s.loadTeachingCanvas);
  const autoLayoutCanvas = useWorkspaceStore((s) => s.autoLayoutCanvas);
  const addReactantToEdge = useWorkspaceStore((s) => s.addReactantToEdge);
  const removeReactantFromEdge = useWorkspaceStore((s) => s.removeReactantFromEdge);
  const deduceSandboxReactionOnCanvas = useWorkspaceStore((s) => s.deduceSandboxReactionOnCanvas);
  const playEdge3DTrajectory = useWorkspaceStore((s) => s.playEdge3DTrajectory);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const importGraphAsNewNode = useWorkspaceStore((s) => s.importGraphAsNewNode);
  const deleteNode = useWorkspaceStore((s) => s.deleteNode);
  const connectNodesWithReaction = useWorkspaceStore((s) => s.connectNodesWithReaction);
  const spawnReactionStepFromNode = useWorkspaceStore((s) => s.spawnReactionStepFromNode);
  const updateEdgeReagents = useWorkspaceStore((s) => s.updateEdgeReagents);
  const applyEdgeMechanismProduct = useWorkspaceStore((s) => s.applyEdgeMechanismProduct);

  const [pan, setPan] = useState({ x: 30, y: 20 });
  const [zoom, setZoom] = useState(0.95);
  const [openEdgeId, setOpenEdgeId] = useState<string | null>(null);
  const [edgeConditions, setEdgeConditions] = useState<Record<string, ReactionConditionsInput>>({});
  const [expandedMechId, setExpandedMechId] = useState<string | null>(null);
  const [showAllKb, setShowAllKb] = useState(false);
  const [kbQuery, setKbQuery] = useState('');
  const [kbCategory, setKbCategory] = useState<ReactionCategory | 'all'>('all');
  const [kbRev, setKbRev] = useState(0);
  const [selectedSandboxIds, setSelectedSandboxIds] = useState<string[]>([]);
  const [showQuickAddModal, setShowQuickAddModal] = useState(false);
  const [atlasModalId, setAtlasModalId] = useState<string | null>(null);
  const [showAtlasModal, setShowAtlasModal] = useState(false);

  // 直接拖拽卡片碰撞混合 / 拖到箭头加入共反应物 / 从卡片端口拉线连线
  type DirectDropTarget =
    | { type: 'card'; nodeId: string; mode: 'mix' | 'connect' }
    | { type: 'edge'; edgeId: string };
  const [dropTarget, setDropTarget] = useState<DirectDropTarget | null>(null);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [wirePreview, setWirePreview] = useState<{
    fromNodeId: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [unmatchedMixPrompt, setUnmatchedMixPrompt] = useState<{
    fromId: string;
    toId: string;
    fromTitle: string;
    toTitle: string;
    summary: string;
  } | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void ensureExtendedReactionKbLoaded().then(() => setKbRev((v) => v + 1));
    return subscribeReactionKbLoaded(() => setKbRev((v) => v + 1));
  }, []);

  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const nodeDragRef = useRef<{
    nodeId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const portDragRef = useRef<{
    fromNodeId: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const dropTargetRef = useRef<DirectDropTarget | null>(null);

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));

  const defaultCond: ReactionConditionsInput = {
    tempK: 298,
    solvent: 'polar_aprotic',
    energyMode: 'thermal',
  };

  const openEdge = openEdgeId ? doc.edges.find((e) => e.id === openEdgeId) ?? null : null;
  const openEdgeReactant = openEdge?.reactants[0]?.node_id
    ? nodeMap.get(openEdge.reactants[0].node_id) ?? null
    : null;
  const openEdgeProduct = openEdge?.products[0]?.node_id
    ? nodeMap.get(openEdge.products[0].node_id) ?? null
    : null;
  const openEdgeCond: ReactionConditionsInput = openEdge
    ? edgeConditions[openEdge.id] ?? defaultCond
    : defaultCond;
  const openEdgeVisualMech = openEdge
    ? matchVisualMechanismForEdge(
        openEdge.reagents_text,
        openEdge.mechanism_atlas_id,
        openEdge.step_label
      )
    : null;

  const fitBoundsToViewport = (bounds: { minX: number; minY: number; maxX: number; maxY: number }) => {
    const el = canvasHostRef.current;
    if (!el || bounds.maxX <= bounds.minX) return;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    const bw = bounds.maxX - bounds.minX + 120;
    const bh = bounds.maxY - bounds.minY + 120;
    const nextZoom = Math.max(0.38, Math.min(0.96, Math.min(vw / bw, vh / bh)));
    const nextPanX = Math.round((vw - (bounds.maxX - bounds.minX) * nextZoom) / 2 - bounds.minX * nextZoom);
    const nextPanY = Math.round((vh - (bounds.maxY - bounds.minY) * nextZoom) / 2 - bounds.minY * nextZoom);
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({ x: nextPanX, y: nextPanY });
  };

  // 支持 URL 深链接（如 Web Demo ?showcase=carbene 或 ?showcase=atlas:carbene_triplet_skell）
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const showcase = params.get('showcase');
      if (!showcase) return;
      if (showcase === 'carbene' || showcase === 'alkene') {
        loadTeachingCanvas(showcase);
        window.setTimeout(() => {
          const laid = autoLayoutCanvas();
          fitBoundsToViewport(laid.bounds);
        }, 60);
      } else if (showcase.startsWith('atlas')) {
        const id = showcase.includes(':') ? showcase.split(':')[1] : 'carbene_triplet_skell';
        loadTeachingCanvas('carbene');
        window.setTimeout(() => {
          const laid = autoLayoutCanvas();
          fitBoundsToViewport(laid.bounds);
          setAtlasModalId(id);
          setShowAtlasModal(true);
        }, 60);
      }
    } catch {
      // ignore invalid URL params
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 计算每条反应边中心条件胶囊的世界坐标 */
  const getEdgePillCenters = () => {
    const out: Array<{ edgeId: string; mx: number; my: number }> = [];
    for (const edge of doc.edges) {
      const rNodes = edge.reactants
        .map((r) => nodeMap.get(r.node_id))
        .filter((n): n is CanvasNode => Boolean(n));
      const pNodes = edge.products
        .map((p) => nodeMap.get(p.node_id))
        .filter((n): n is CanvasNode => Boolean(n));
      if (rNodes.length === 0 || pNodes.length === 0) continue;
      const x1 = Math.max(...rNodes.map((n) => n.x + CARD_W));
      const y1 = rNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / rNodes.length;
      const x2 = Math.min(...pNodes.map((n) => n.x));
      const y2 = pNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / pNodes.length;
      out.push({ edgeId: edge.id, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 });
    }
    return out;
  };

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = canvasHostRef.current?.getBoundingClientRect();
    const ox = rect ? rect.left : 0;
    const oy = rect ? rect.top : 0;
    return {
      x: (clientX - ox - pan.x) / zoom,
      y: (clientY - oy - pan.y) / zoom,
    };
  };

  const detectHitTargetForNode = (
    sourceNodeId: string,
    wx: number,
    wy: number,
    mode: 'mix' | 'connect'
  ): DirectDropTarget | null => {
    // 1. 优先命中反应箭头条件胶囊 -> 加入为该步共反应物 (+)
    const edgePadX = mode === 'mix' ? 118 : 88;
    const edgePadY = mode === 'mix' ? 62 : 42;
    for (const ep of getEdgePillCenters()) {
      const edge = doc.edges.find((e) => e.id === ep.edgeId);
      if (!edge) continue;
      if (
        edge.reactants.some((r) => r.node_id === sourceNodeId) ||
        edge.products.some((p) => p.node_id === sourceNodeId)
      ) {
        continue;
      }
      if (Math.abs(wx - ep.mx) <= edgePadX && Math.abs(wy - ep.my) <= edgePadY) {
        return { type: 'edge', edgeId: ep.edgeId };
      }
    }
    // 2. 命中另一张分子卡片 -> 拖卡片碰撞则混合推演，拖端口连线则建立 A → B
    for (const other of doc.nodes) {
      if (other.id === sourceNodeId) continue;
      if (
        wx >= other.x - 10 &&
        wx <= other.x + CARD_W + 10 &&
        wy >= other.y - 10 &&
        wy <= other.y + CARD_H + 10
      ) {
        return { type: 'card', nodeId: other.id, mode };
      }
    }
    return null;
  };

  const handleAutoLayoutAndFit = () => {
    const res = autoLayoutCanvas();
    fitBoundsToViewport(res.bounds);
  };

  const toggleSandboxSelect = (nodeId: string) => {
    setSelectedSandboxIds((prev) =>
      prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId]
    );
  };

  const handleRunSandboxDeduction = async () => {
    if (selectedSandboxIds.length < 2) return;
    const res = await deduceSandboxReactionOnCanvas(selectedSandboxIds);
    setSelectedSandboxIds([]);
    window.setTimeout(() => {
      const laid = autoLayoutCanvas();
      fitBoundsToViewport(laid.bounds);
    }, 30);
    if (res.matched && res.atlasId) {
      setAtlasModalId(res.atlasId);
      setShowAtlasModal(true);
    }
  };

  const allKbEntries = useMemo(() => getAllReactionKbEntries(), [kbRev]);

  const edgeAnalysis = useMemo(() => {
    if (!openEdge || !openEdgeReactant) return null;
    return analyzeReactionEdge(
      openEdgeReactant.graph,
      openEdge.reagents_text,
      openEdgeCond
    );
  }, [openEdge, openEdgeReactant, openEdgeCond, kbRev]);

  const filteredKb = useMemo(() => {
    const q = kbQuery.trim().toLowerCase();
    return allKbEntries.filter((k) => {
      if (kbCategory !== 'all' && k.category !== kbCategory) return false;
      if (!q) return true;
      return (
        k.nameZh.toLowerCase().includes(q) ||
        k.nameEn.toLowerCase().includes(q) ||
        k.category.toLowerCase().includes(q) ||
        k.typicalReagents.toLowerCase().includes(q) ||
        k.conditionsNote.toLowerCase().includes(q)
      );
    });
  }, [allKbEntries, kbQuery, kbCategory]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setZoom((z) => Math.max(0.35, Math.min(2.2, Number((z * factor).toFixed(3)))));
  };

  const handleBgPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setUnmatchedMixPrompt(null);
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    // 1. 从卡片右侧端口拉出的实时连线
    if (portDragRef.current) {
      const p = portDragRef.current;
      if (!p.moved && Math.hypot(e.clientX - p.startClientX, e.clientY - p.startClientY) > 6) {
        p.moved = true;
      }
      if (p.moved) {
        const w = clientToWorld(e.clientX, e.clientY);
        const hit = detectHitTargetForNode(p.fromNodeId, w.x, w.y, 'connect');
        dropTargetRef.current = hit;
        setDropTarget(hit);
        setWirePreview({
          fromNodeId: p.fromNodeId,
          x1: p.startX,
          y1: p.startY,
          x2: w.x,
          y2: w.y,
        });
      }
      return;
    }

    // 2. 直接拖动分子卡片（拖到另一张卡片碰撞混合，或拖到箭头胶囊加入共反应物）
    if (nodeDragRef.current) {
      const d = nodeDragRef.current;
      const dx = (e.clientX - d.startX) / zoom;
      const dy = (e.clientY - d.startY) / zoom;
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6) {
        d.moved = true;
        setDraggingNodeId(d.nodeId);
      }
      const nextX = Math.round(d.origX + dx);
      const nextY = Math.round(d.origY + dy);
      moveNode(d.nodeId, nextX, nextY);
      if (d.moved) {
        const hit = detectHitTargetForNode(
          d.nodeId,
          nextX + CARD_W / 2,
          nextY + CARD_H / 2,
          'mix'
        );
        dropTargetRef.current = hit;
        setDropTarget(hit);
      }
      return;
    }

    // 3. 画布平移
    if (panDragRef.current) {
      const p = panDragRef.current;
      setPan({
        x: p.origX + (e.clientX - p.startX),
        y: p.origY + (e.clientY - p.startY),
      });
    }
  };

  const handlePointerUp = () => {
    const activeTarget = dropTargetRef.current;
    dropTargetRef.current = null;
    setDropTarget(null);

    if (portDragRef.current) {
      const p = portDragRef.current;
      portDragRef.current = null;
      setWirePreview(null);
      if (!p.moved) {
        // 单击卡片右侧端口：快捷延伸下一步反应
        void spawnReactionStepFromNode(p.fromNodeId);
      } else if (activeTarget?.type === 'edge') {
        void addReactantToEdge(activeTarget.edgeId, p.fromNodeId).then(() => {
          const laid = autoLayoutCanvas();
          fitBoundsToViewport(laid.bounds);
        });
      } else if (activeTarget?.type === 'card') {
        void connectNodesWithReaction(p.fromNodeId, activeTarget.nodeId);
      }
      return;
    }

    if (nodeDragRef.current) {
      const d = nodeDragRef.current;
      nodeDragRef.current = null;
      setDraggingNodeId(null);

      if (d.moved && activeTarget?.type === 'edge') {
        // 卡片直接拖放到反应箭头上 -> 加入为共反应物 (+) 并自动排版
        void addReactantToEdge(activeTarget.edgeId, d.nodeId).then(() => {
          const laid = autoLayoutCanvas();
          fitBoundsToViewport(laid.bounds);
        });
        return;
      }

      if (d.moved && activeTarget?.type === 'card') {
        const srcNode = nodeMap.get(d.nodeId);
        const dstNode = nodeMap.get(activeTarget.nodeId);
        // 卡片直接拖到另一张卡片上 -> 碰撞触发宇宙沙盒自动推演！
        void deduceSandboxReactionOnCanvas([d.nodeId, activeTarget.nodeId]).then((res) => {
          if (res.matched) {
            setUnmatchedMixPrompt(null);
            window.setTimeout(() => {
              const laid = autoLayoutCanvas();
              fitBoundsToViewport(laid.bounds);
            }, 30);
            if (res.atlasId) {
              setAtlasModalId(res.atlasId);
              setShowAtlasModal(true);
            }
          } else {
            // 未命中内置沙盒规则：把拖动的卡片优雅弹回原位，同时提供一键连线按钮
            moveNode(d.nodeId, d.origX, d.origY);
            if (srcNode && dstNode) {
              setUnmatchedMixPrompt({
                fromId: srcNode.id,
                toId: dstNode.id,
                fromTitle: srcNode.title,
                toTitle: dstNode.title,
                summary: res.safetyWarning || res.summary,
              });
            }
          }
        });
        return;
      }
    }

    panDragRef.current = null;
  };

  const handleQuickOpenFile = async () => {
    const opened = await openChemFile();
    if (!opened) return;
    if (opened.smartGraphJson) {
      try {
        const parsed = JSON.parse(opened.smartGraphJson);
        await importGraphAsNewNode(
          opened.fileName.replace(/\.[^.]+$/, ''),
          parsed,
          'Smart-PNG'
        );
        return;
      } catch {
        // fall through
      }
    }
    await importRawFile(opened.fileName, opened.extension, opened.textContent);
  };

  return (
    <div
      ref={canvasHostRef}
      className="relative flex-1 min-h-0 w-full h-full bg-[#080d1a] overflow-hidden cursor-grab active:cursor-grabbing"
      onWheel={handleWheel}
      onPointerDown={handleBgPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      {/* 无限网格背景 */}
      <div
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          backgroundImage: 'radial-gradient(var(--cb-dot) 1.1px, transparent 1.1px)',
          backgroundSize: `${Math.round(28 * zoom)}px ${Math.round(28 * zoom)}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      />

      {/* 变换层：反应连线 SVG + 分子节点卡片 */}
      <div
        className="absolute inset-0 origin-top-left"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        }}
      >
        {/* 多反应物/多产物超边（A + B ⟶ C + D）反应箭头与 "+" 徽标层 */}
        <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1}>
          <defs>
            <marker
              id="dag-arrow"
              markerWidth="10"
              markerHeight="8"
              refX="9"
              refY="4"
              orient="auto"
            >
              <polygon points="0 0, 10 4, 0 8" fill="var(--cb-accent)" />
            </marker>
            <marker
              id="dag-arrow-active"
              markerWidth="10"
              markerHeight="8"
              refX="9"
              refY="4"
              orient="auto"
            >
              <polygon points="0 0, 10 4, 0 8" fill="#f59e0b" />
            </marker>
            <marker
              id="dag-arrow-rev"
              markerWidth="10"
              markerHeight="8"
              refX="1"
              refY="4"
              orient="auto"
            >
              <polygon points="10 0, 0 4, 10 8" fill="var(--cb-accent)" />
            </marker>
          </defs>
          {doc.edges.map((edge) => {
            const rNodes = edge.reactants
              .map((r) => nodeMap.get(r.node_id))
              .filter((n): n is CanvasNode => Boolean(n));
            const pNodes = edge.products
              .map((p) => nodeMap.get(p.node_id))
              .filter((n): n is CanvasNode => Boolean(n));
            if (rNodes.length === 0 || pNodes.length === 0) return null;

            const sortedR = [...rNodes].sort((a, b) => a.y - b.y);
            const sortedP = [...pNodes].sort((a, b) => a.y - b.y);
            const rxMax = Math.max(...sortedR.map((n) => n.x + CARD_W));
            const ryMid =
              sortedR.reduce((s, n) => s + n.y + CARD_H / 2, 0) / sortedR.length;
            const pxMin = Math.min(...sortedP.map((n) => n.x));
            const pyMid =
              sortedP.reduce((s, n) => s + n.y + CARD_H / 2, 0) / sortedP.length;

            const span = Math.max(40, pxMin - rxMax);
            const leftJuncX = sortedR.length > 1 ? rxMax + Math.min(34, span * 0.22) : rxMax;
            const rightJuncX = sortedP.length > 1 ? pxMin - Math.min(34, span * 0.22) : pxMin - 6;
            const isEdgeOpen = openEdgeId === edge.id;
            const strokeCol = isEdgeOpen ? '#f59e0b' : 'var(--cb-accent)';
            const sw = isEdgeOpen ? 3.2 : 2.4;
            const markerEnd = isEdgeOpen ? 'url(#dag-arrow-active)' : 'url(#dag-arrow)';
            const arrowKind = edge.arrow_kind ?? 'forward';

            return (
              <g key={edge.id}>
                {/* 多反应物汇合支线 + 同列 "+" 号 */}
                {sortedR.length > 1 &&
                  sortedR.map((rn) => {
                    const x0 = rn.x + CARD_W;
                    const y0 = rn.y + CARD_H / 2;
                    return (
                      <path
                        key={`in-${rn.id}`}
                        d={`M ${x0} ${y0} C ${x0 + 20} ${y0}, ${leftJuncX - 10} ${ryMid}, ${leftJuncX} ${ryMid}`}
                        fill="none"
                        stroke={strokeCol}
                        strokeWidth={2}
                      />
                    );
                  })}
                {sortedR.length > 1 &&
                  sortedR.slice(0, -1).map((rn, idx) => {
                    const next = sortedR[idx + 1];
                    const px = (rn.x + next.x) / 2 + CARD_W / 2;
                    const py = (rn.y + CARD_H + next.y) / 2;
                    return (
                      <g key={`rplus-${rn.id}-${next.id}`}>
                        <circle cx={px} cy={py} r={14} fill="var(--cb-surface)" stroke={strokeCol} strokeWidth={1.6} />
                        <text x={px} y={py + 6} textAnchor="middle" fontSize="19" fontWeight={700} fill={strokeCol}>
                          +
                        </text>
                      </g>
                    );
                  })}

                {/* 主反应箭头干线（支持单向 / 可逆 ⇌ / 共振 ↔ / 逆合成 ⇒） */}
                {arrowKind === 'equilibrium' ? (
                  <g>
                    <line x1={leftJuncX} y1={ryMid - 4} x2={rightJuncX} y2={pyMid - 4} stroke={strokeCol} strokeWidth={2.1} markerEnd={markerEnd} />
                    <line x1={leftJuncX + 6} y1={ryMid + 4} x2={rightJuncX - 2} y2={pyMid + 4} stroke={strokeCol} strokeWidth={2.1} markerStart="url(#dag-arrow-rev)" />
                  </g>
                ) : arrowKind === 'retrosynthesis' ? (
                  <g>
                    <line x1={leftJuncX} y1={ryMid - 3.5} x2={rightJuncX - 6} y2={pyMid - 3.5} stroke={strokeCol} strokeWidth={2} />
                    <line x1={leftJuncX} y1={ryMid + 3.5} x2={rightJuncX - 6} y2={pyMid + 3.5} stroke={strokeCol} strokeWidth={2} />
                    <path d={`M ${rightJuncX - 10} ${pyMid - 9} L ${rightJuncX + 2} ${pyMid} L ${rightJuncX - 10} ${pyMid + 9}`} fill="none" stroke={strokeCol} strokeWidth={2.2} />
                  </g>
                ) : (
                  <path
                    d={`M ${leftJuncX} ${ryMid} C ${leftJuncX + 36} ${ryMid}, ${rightJuncX - 36} ${pyMid}, ${rightJuncX} ${pyMid}`}
                    fill="none"
                    stroke={strokeCol}
                    strokeWidth={sw}
                    markerEnd={sortedP.length === 1 ? markerEnd : undefined}
                    markerStart={arrowKind === 'resonance' ? 'url(#dag-arrow-rev)' : undefined}
                  />
                )}

                {/* 多产物分叉支线 + 同列 "+" 号 */}
                {sortedP.length > 1 &&
                  sortedP.map((pn) => {
                    const x1 = pn.x - 6;
                    const y1 = pn.y + CARD_H / 2;
                    return (
                      <path
                        key={`out-${pn.id}`}
                        d={`M ${rightJuncX} ${pyMid} C ${rightJuncX + 16} ${pyMid}, ${x1 - 18} ${y1}, ${x1} ${y1}`}
                        fill="none"
                        stroke={strokeCol}
                        strokeWidth={2.2}
                        markerEnd={markerEnd}
                      />
                    );
                  })}
                {sortedP.length > 1 &&
                  sortedP.slice(0, -1).map((pn, idx) => {
                    const next = sortedP[idx + 1];
                    const px = (pn.x + next.x) / 2 + CARD_W / 2;
                    const py = (pn.y + CARD_H + next.y) / 2;
                    return (
                      <g key={`pplus-${pn.id}-${next.id}`}>
                        <circle cx={px} cy={py} r={14} fill="var(--cb-surface)" stroke={strokeCol} strokeWidth={1.6} />
                        <text x={px} y={py + 6} textAnchor="middle" fontSize="19" fontWeight={700} fill={strokeCol}>
                          +
                        </text>
                      </g>
                    );
                  })}
              </g>
            );
          })}

          {/* 实时拖拽连线预览（从卡片右侧端口拉出） */}
          {wirePreview && (() => {
            const dx = Math.max(48, Math.abs(wirePreview.x2 - wirePreview.x1) * 0.45);
            const wireCol =
              dropTarget?.type === 'edge'
                ? '#f59e0b'
                : dropTarget?.type === 'card'
                  ? '#10b981'
                  : '#38bdf8';
            return (
              <path
                d={`M ${wirePreview.x1} ${wirePreview.y1} C ${wirePreview.x1 + dx} ${wirePreview.y1}, ${wirePreview.x2 - dx} ${wirePreview.y2}, ${wirePreview.x2} ${wirePreview.y2}`}
                fill="none"
                stroke={wireCol}
                strokeWidth={3}
                strokeDasharray="7 5"
                markerEnd="url(#dag-arrow-active)"
              />
            );
          })()}
        </svg>

        {/* 交互式反应边条件与机理下拉触发条（直接内嵌在主画布反应箭头上） */}
        {doc.edges.map((edge) => {
          const rNodes = edge.reactants
            .map((r) => nodeMap.get(r.node_id))
            .filter((n): n is CanvasNode => Boolean(n));
          const pNodes = edge.products
            .map((p) => nodeMap.get(p.node_id))
            .filter((n): n is CanvasNode => Boolean(n));
          if (rNodes.length === 0 || pNodes.length === 0) return null;

          const x1 = Math.max(...rNodes.map((n) => n.x + CARD_W));
          const y1 = rNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / rNodes.length;
          const x2 = Math.min(...pNodes.map((n) => n.x));
          const y2 = pNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / pNodes.length;
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const isEdgeOpen = openEdgeId === edge.id;
          const isEdgeDropHover = dropTarget?.type === 'edge' && dropTarget.edgeId === edge.id;
          const hasVisualAtlas = Boolean(
            matchVisualMechanismForEdge(edge.reagents_text, edge.mechanism_atlas_id, edge.step_label)
          );

          return (
            <div
              key={`edge-pill-${edge.id}`}
              style={{
                left: mx - 74,
                top: my - 30,
                width: 148,
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className={`absolute rounded-lg border shadow-lg px-2 py-1 text-center transition-all ${
                isEdgeDropHover
                  ? 'bg-amber-500/25 border-amber-400 ring-4 ring-amber-400/45 scale-105 z-30'
                  : isEdgeOpen
                    ? 'bg-slate-900 border-amber-400 ring-2 ring-amber-400/30'
                    : 'bg-slate-900/95 border-slate-700 hover:border-sky-400'
              }`}
            >
              {isEdgeDropHover && (
                <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-semibold text-[10px] shadow-lg">
                  松手加入共反应物 (+)
                </div>
              )}
              <div
                className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-100 truncate"
                title={edge.reagents_text || edge.step_label}
              >
                {edge.reagents_text || edge.step_label || '点击设置条件'}
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 whitespace-nowrap text-[calc(0.625rem*var(--cb-text-scale))]">
                <span className="font-mono text-sky-300 shrink-0">{edge.yield_percent}%</span>
                <button
                  type="button"
                  onClick={() => {
                    setOpenEdgeId(isEdgeOpen ? null : edge.id);
                    setShowAllKb(false);
                  }}
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isEdgeOpen
                      ? 'bg-amber-500 text-slate-950'
                      : hasVisualAtlas
                        ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300'
                        : 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-300'
                  }`}
                  title="查看分步机理图谱、条件与 3D 反应动画"
                >
                  <FlaskConical className="w-2.5 h-2.5" />
                  {hasVisualAtlas ? '图谱' : '机理'}
                  <ChevronDown className="w-2.5 h-2.5" />
                </button>
              </div>
            </div>
          );
        })}

        {/* 分子卡片节点层（支持直接拖卡碰撞混合、右侧端口拉线连线/加共反应物、中间体方括号与自旋标签） */}
        {doc.nodes.map((node) => {
          const isSelected = node.id === activeNodeId;
          const isSandboxPicked = selectedSandboxIds.includes(node.id);
          const isIntermediate = node.kind === 'intermediate';
          const isTs = node.kind === 'transition_state';
          const summary = computeSummary(node.graph);
          const isDraggingThis = draggingNodeId === node.id;
          const cardDrop =
            dropTarget?.type === 'card' && dropTarget.nodeId === node.id ? dropTarget : null;

          return (
            <div
              key={node.id}
              style={{
                left: node.x,
                top: node.y,
                width: CARD_W,
                height: CARD_H,
                zIndex: isDraggingThis ? 40 : cardDrop ? 30 : 10,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (e.shiftKey) {
                  toggleSandboxSelect(node.id);
                  return;
                }
                selectNode(node.id);
                setUnmatchedMixPrompt(null);
                nodeDragRef.current = {
                  nodeId: node.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: node.x,
                  origY: node.y,
                  moved: false,
                };
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                openNodeEditor(node.id);
              }}
              className={`group absolute rounded-xl bg-slate-900/95 shadow-xl flex flex-col overflow-visible cursor-grab active:cursor-grabbing transition-shadow ${
                isIntermediate || isTs ? 'border-2 border-dashed' : 'border'
              } ${
                cardDrop?.mode === 'mix'
                  ? 'border-emerald-400 ring-4 ring-emerald-400/45'
                  : cardDrop?.mode === 'connect'
                    ? 'border-sky-400 ring-4 ring-sky-400/45'
                    : isSandboxPicked
                      ? 'border-emerald-400 ring-2 ring-emerald-400/50'
                      : isSelected
                        ? isTs
                          ? 'border-rose-400 ring-2 ring-sky-500/35'
                          : isIntermediate
                            ? 'border-amber-400 ring-2 ring-sky-500/35'
                            : 'border-sky-400 ring-2 ring-sky-500/30'
                        : isTs
                          ? 'border-rose-500/85 hover:border-rose-400'
                          : isIntermediate
                            ? 'border-amber-500/85 hover:border-amber-400'
                            : 'border-slate-800 hover:border-slate-600'
              } ${isDraggingThis ? 'opacity-90 shadow-2xl' : ''}`}
            >
              {/* 碰撞混合 / 端口连线悬停浮标 */}
              {cardDrop && (
                <div
                  className={`pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-0.5 rounded-full font-semibold text-[11px] shadow-lg z-40 ${
                    cardDrop.mode === 'mix'
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-sky-400 text-slate-950'
                  }`}
                >
                  {cardDrop.mode === 'mix'
                    ? `松手碰撞混合推演：+ ${node.title}`
                    : `松手建立反应连线 → ${node.title}`}
                </div>
              )}

              {/* 右侧直接连线端口（拖到另一张卡片建连线；拖到反应箭头加共反应物；单击延伸下一步） */}
              <button
                type="button"
                title="拖到另一张卡片建立反应连线；拖到已有反应箭头加入共反应物 (+)；单击直接延伸下一步"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  selectNode(node.id);
                  setUnmatchedMixPrompt(null);
                  portDragRef.current = {
                    fromNodeId: node.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startX: node.x + CARD_W,
                    startY: node.y + CARD_H / 2,
                    moved: false,
                  };
                }}
                onClick={(e) => e.stopPropagation()}
                className="absolute -right-2.5 top-1/2 -translate-y-1/2 z-20 w-5 h-5 rounded-full bg-slate-900 border-2 border-sky-400/80 hover:border-amber-400 hover:bg-amber-400 hover:text-slate-950 text-sky-300 shadow-md flex items-center justify-center transition-all opacity-75 group-hover:opacity-100 hover:scale-115 cursor-crosshair"
              >
                <ArrowRight className="w-2.5 h-2.5" />
              </button>

              {/* 内部裁剪容器 */}
              <div className="flex-1 min-h-0 flex flex-col rounded-xl overflow-hidden">
                {/* 卡片头 */}
                <div className="h-8 px-2 border-b border-slate-800 flex items-center justify-between gap-1 bg-slate-950/80 shrink-0">
                  <div className="min-w-0 flex items-center gap-1">
                    <button
                      type="button"
                      title="选中加入沙盒多物质推演（或直接把一张卡片拖到另一张卡片上碰撞混合）"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSandboxSelect(node.id);
                      }}
                      className={`p-0.5 rounded shrink-0 ${
                        isSandboxPicked ? 'text-emerald-400' : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {isSandboxPicked ? <CheckSquare className="w-3 h-3" /> : <Square className="w-3 h-3" />}
                    </button>
                    <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-200 truncate">
                      {isIntermediate || isTs ? `[ ${node.title} ]${isTs ? '‡' : ''}` : node.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title="进入 2D 编辑与弯箭头推演"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        openNodeEditor(node.id);
                      }}
                      className="p-1 rounded text-slate-400 hover:text-emerald-300 hover:bg-slate-800"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="删除节点"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteNode(node.id);
                      }}
                      className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* 极简静态 SVG 预览（中间体/过渡态自动叠加教材方括号与自旋徽标） */}
                <div className="flex-1 bg-[#0b1120] relative overflow-hidden">
                  {(isIntermediate || isTs) && (
                    <>
                      <div className="pointer-events-none absolute left-2 top-2 bottom-2 w-2 border-l-2 border-t-2 border-b-2 border-amber-400/75" />
                      <div className="pointer-events-none absolute right-2 top-2 bottom-2 w-2 border-r-2 border-t-2 border-b-2 border-amber-400/75" />
                      {isTs && (
                        <span className="pointer-events-none absolute right-3.5 top-1 text-xs font-bold text-amber-400">
                          ‡
                        </span>
                      )}
                    </>
                  )}
                  {node.spin_label && (
                    <span className="pointer-events-none absolute left-3 top-1.5 z-10 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[calc(0.5625rem*var(--cb-text-scale))] font-medium text-amber-300">
                      {node.spin_label}
                    </span>
                  )}
                  {node.graph.atoms.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-500">
                      双击绘制结构
                    </div>
                  ) : (
                    <svg
                      viewBox={computeGraphViewBox(node)}
                      preserveAspectRatio="xMidYMid meet"
                      className="w-full h-full"
                    >
                      <MoleculeSvg
                        graph={node.graph}
                        showLonePairs={showLonePairs}
                        showGasteigerHeatmap={heatmapMode !== 'none'}
                        heatmapMode={heatmapMode}
                        showHbdHbaBadges={showHbdHbaBadges}
                        showCipLabels={isSelected && showCipLabels}
                        cipAtoms={isSelected ? activeOclAnalysis?.cipAtoms : undefined}
                        cipBonds={isSelected ? activeOclAnalysis?.cipBonds : undefined}
                        highlightedAtomIds={isSelected ? highlightedAtomIds : undefined}
                      />
                    </svg>
                  )}
                </div>

                {/* 底部理化摘要 */}
                <div className="h-6 px-2.5 border-t border-slate-800 bg-slate-950/70 flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-400 shrink-0">
                  <span className="text-sky-300">{summary.formula || '空'}</span>
                  <span>MW {summary.mol_weight.toFixed(2)}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 空白画布欢迎引导卡片（仅在画布无任何分子节点时居中呈现） */}
      {doc.nodes.length === 0 && (
        <div
          className="absolute inset-0 z-10 flex items-center justify-center p-6 pointer-events-none"
        >
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto w-full max-w-lg rounded-2xl bg-slate-900/95 border border-slate-800 shadow-2xl p-6 space-y-5 backdrop-blur-md"
          >
            <div className="space-y-1.5 text-center">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium text-sky-300">
                <Sparkles className="w-3 h-3" />
                空白化学工作画布
              </div>
              <h2 className="text-base font-semibold text-slate-100">
                从空白画布开始你的结构绘制或合成设计
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                可直接新建分子进入 2D 编辑器、在顶部查库栏输入分子名 / SMILES / 多肽序列，或拖入本地 <span className="font-mono">.chemdoc / .mol / .sdf / Smart-PNG</span> 文件。
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowQuickAddModal(true)}
                className="flex items-center gap-3 p-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-left transition-colors"
              >
                <div className="w-9 h-9 rounded-lg bg-sky-500/20 border border-sky-500/30 flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4 text-sky-300" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100">添加物质 / 沙盒拼装</div>
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5">无机 / 配合物 / 卡宾 / 有机 / 手绘</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleQuickOpenFile()}
                className="flex items-center gap-3 p-3 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-slate-800 text-left transition-colors"
              >
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                  <FolderOpen className="w-4 h-4 text-amber-300" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100">打开本地化学文件</div>
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5">.chemdoc / .mol / .sdf / Smart-PNG</div>
                </div>
              </button>
            </div>

            <div className="pt-1 border-t border-slate-800/80 space-y-2">
              <button
                type="button"
                onClick={() => {
                  loadTeachingCanvas('carbene');
                  window.setTimeout(() => {
                    const laid = autoLayoutCanvas();
                    fitBoundsToViewport(laid.bounds);
                  }, 30);
                }}
                className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 text-left transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-4 h-4 text-emerald-300" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-emerald-200">
                      加载 Carbene 旗舰教学关（单线态 vs 三线态卡宾）
                    </div>
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5 truncate">
                      :CCl₂ 协同 2e 环丙烷化 vs :CH₂ (133.7°) 1e 自由基 Skell 对照实验
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-emerald-300 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAtlasModalId('carbene_triplet_skell');
                  setShowAtlasModal(true);
                }}
                className="w-full py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-[calc(0.6875rem*var(--cb-text-scale))] text-sky-300 font-medium"
              >
                浏览 13 套教材级分步机理图谱（卡宾 / 自由基 / 有机 / 无机）
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 顶部悬浮：宇宙沙盒多物质自动推演条（勾选或 Shift+点击 >= 2 张卡片自动浮现） */}
      {selectedSandboxIds.length > 0 && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/95 border border-emerald-500/60 shadow-2xl text-xs backdrop-blur-md"
        >
          <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="text-slate-200">
            沙盒已选 <strong className="text-emerald-300">{selectedSandboxIds.length}</strong> 种物质
          </span>
          <button
            type="button"
            disabled={selectedSandboxIds.length < 2}
            onClick={() => void handleRunSandboxDeduction()}
            className="px-2.5 py-0.5 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold"
          >
            自动推演反应 + 机理
          </button>
          <button
            type="button"
            onClick={() => setSelectedSandboxIds([])}
            className="p-0.5 rounded text-slate-400 hover:text-slate-100"
            title="清空选择"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 右下角画布悬浮控件 */}
      <div
        className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5 bg-slate-900/95 border border-slate-800 rounded-lg p-1 shadow-xl text-xs"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setShowQuickAddModal(true)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-medium"
          title="添加无机、配合物、卡宾/自由基、有机或空白分子"
        >
          <Plus className="w-3.5 h-3.5" />
          添加物质
        </button>
        <button
          type="button"
          onClick={handleAutoLayoutAndFit}
          disabled={doc.nodes.length === 0}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 font-medium"
          title="按多反应物与反应步骤自动排版画布并适配视角"
        >
          <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
          自动排版
        </button>
        <button
          type="button"
          onClick={() => {
            setAtlasModalId(openEdgeVisualMech?.id ?? 'carbene_ccl2_generation');
            setShowAtlasModal(true);
          }}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium"
          title="打开 13 套教材级分步机理图谱（卡宾/自由基/有机/无机）"
        >
          <BookOpen className="w-3.5 h-3.5 text-amber-400" />
          机理图谱
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.12).toFixed(2))))}
          className="p-1 rounded hover:bg-slate-800 text-slate-300"
          title="缩小"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 w-10 text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.12).toFixed(2))))}
          className="p-1 rounded hover:bg-slate-800 text-slate-300"
          title="放大"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setPan({ x: 30, y: 20 });
            setZoom(0.95);
          }}
          className="p-1 rounded hover:bg-slate-800 text-slate-300"
          title="重置画布视角"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 主画布内联反应条件与机理知识库下拉面板 */}
      {openEdge && openEdgeReactant && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="absolute top-3 left-3 z-30 w-[400px] max-w-[calc(100%-24px)] max-h-[calc(100%-24px)] rounded-xl bg-slate-900/98 border border-amber-500/50 shadow-2xl flex flex-col overflow-hidden text-xs backdrop-blur-md"
        >
          {/* Header */}
          <div className="px-3 py-2 border-b border-slate-800 bg-slate-950/90 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0 flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-semibold text-slate-100 truncate">
                反应机理查表 · {openEdgeReactant.title}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowAllKb((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] border ${
                  showAllKb
                    ? 'bg-sky-500 text-slate-950 border-sky-400'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                }`}
              >
                <BookOpen className="w-3 h-3" />
                {showAllKb ? '返回当前匹配' : `全部知识库 (${allKbEntries.length})`}
              </button>
              <button
                type="button"
                onClick={() => setOpenEdgeId(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
            {/* 教材级可视化分步机理图谱 + 3D 动画快捷条 */}
            {openEdgeVisualMech && (
              <div className="p-2.5 rounded-lg bg-slate-950/90 border border-emerald-500/40 space-y-2">
                <MechanismVisualViewer compact initialAtlasId={openEdgeVisualMech.id} />
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setAtlasModalId(openEdgeVisualMech.id);
                      setShowAtlasModal(true);
                    }}
                    className="text-[calc(0.625rem*var(--cb-text-scale))] text-sky-300 hover:underline"
                  >
                    放大查看完整图谱 (13 套)
                  </button>
                  <button
                    type="button"
                    onClick={() => void playEdge3DTrajectory(openEdge.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[calc(0.625rem*var(--cb-text-scale))] font-medium"
                  >
                    <Play className="w-3 h-3" />
                    播放 3D 反应动画
                  </button>
                </div>
              </div>
            )}

            {/* 本步参与反应物标签（移除下拉菜单：直接拖卡片或端口到此箭头即可添加共反应物） */}
            <div className="p-2 rounded-lg bg-slate-950/75 border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[calc(0.625rem*var(--cb-text-scale))]">
                <span className="font-medium text-slate-300">
                  本步反应物（{openEdge.reactants.length}）
                </span>
                {!openEdgeVisualMech && (
                  <button
                    type="button"
                    onClick={() => void playEdge3DTrajectory(openEdge.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 shrink-0"
                  >
                    <Play className="w-2.5 h-2.5" />
                    3D 动画
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {openEdge.reactants.map((r, idx) => (
                  <React.Fragment key={r.node_id}>
                    {idx > 0 && <span className="text-amber-400 font-bold text-xs">+</span>}
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-200">
                      {nodeMap.get(r.node_id)?.title ?? r.node_id}
                      {openEdge.reactants.length > 1 && (
                        <button
                          type="button"
                          title="从本步移出该共反应物"
                          onClick={() => void removeReactantFromEdge(openEdge.id, r.node_id)}
                          className="text-slate-400 hover:text-rose-400"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </span>
                  </React.Fragment>
                ))}
              </div>
              <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-500">
                提示：直接将任意卡片或卡片右侧端口拖放到此反应箭头上即可合并为共反应物 (+)
              </div>
            </div>

            {/* 条件输入与实时温度/溶剂/热光控制 */}
            <div className="space-y-2 p-2.5 rounded-lg bg-slate-950/75 border border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-medium text-slate-300">反应试剂 / 条件</span>
                {openEdgeProduct && (
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 truncate max-w-[190px]">
                    目标：{openEdgeProduct.title}
                  </span>
                )}
              </div>
              <input
                value={openEdge.reagents_text}
                onChange={(e) => updateEdgeReagents(openEdge.id, e.target.value)}
                placeholder="输入试剂/条件（如 NaOH/DMSO、t-BuOK、NaBH4、PCC、mCPBA…）"
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
              />
              <div className="grid grid-cols-3 gap-1.5 pt-1 text-[calc(0.625rem*var(--cb-text-scale))]">
                <label className="space-y-0.5">
                  <span className="text-slate-400">温度 {openEdgeCond.tempK} K</span>
                  <input
                    type="range"
                    min={250}
                    max={500}
                    step={5}
                    value={openEdgeCond.tempK}
                    onChange={(e) =>
                      setEdgeConditions((prev) => ({
                        ...prev,
                        [openEdge.id]: { ...openEdgeCond, tempK: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-amber-400"
                  />
                </label>
                <select
                  value={openEdgeCond.solvent}
                  onChange={(e) =>
                    setEdgeConditions((prev) => ({
                      ...prev,
                      [openEdge.id]: {
                        ...openEdgeCond,
                        solvent: e.target.value as ReactionConditionsInput['solvent'],
                      },
                    }))
                  }
                  className="bg-slate-900 border border-slate-700 rounded px-1 py-1 text-slate-200"
                >
                  <option value="polar_aprotic">极性非质子</option>
                  <option value="polar_protic">极性质子</option>
                  <option value="nonpolar">非极性</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setEdgeConditions((prev) => ({
                      ...prev,
                      [openEdge.id]: {
                        ...openEdgeCond,
                        energyMode: openEdgeCond.energyMode === 'thermal' ? 'photochemical' : 'thermal',
                      },
                    }))
                  }
                  className={`inline-flex items-center justify-center gap-1 rounded border font-medium ${
                    openEdgeCond.energyMode === 'photochemical'
                      ? 'bg-violet-500/20 border-violet-400 text-violet-200'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  }`}
                >
                  {openEdgeCond.energyMode === 'photochemical' ? (
                    <>
                      <Sun className="w-3 h-3" /> 光照 hν
                    </>
                  ) : (
                    <>
                      <Flame className="w-3 h-3" /> 加热 Δ
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* 同锅试剂安全警报 */}
            {edgeAnalysis && edgeAnalysis.reagentConflicts.length > 0 && (
              <div className="space-y-1">
                {edgeAnalysis.reagentConflicts.map((c, idx) => (
                  <div
                    key={idx}
                    className={`p-2 rounded-lg border text-[calc(0.6875rem*var(--cb-text-scale))] flex items-start gap-1.5 ${
                      c.severity === 'error'
                        ? 'bg-rose-950/60 border-rose-500/60 text-rose-200'
                        : 'bg-amber-950/50 border-amber-500/50 text-amber-200'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">{c.title}</div>
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] opacity-90">{c.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {showAllKb ? (
              <div className="space-y-2">
                <input
                  value={kbQuery}
                  onChange={(e) => setKbQuery(e.target.value)}
                  placeholder={`检索全部 ${allKbEntries.length} 条本地机理（如 SN2, Suzuki, Click, 加氢裂解, 光催化, 吲哚）`}
                  className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100"
                />
                <div className="flex flex-wrap gap-1">
                  {(['all', '取代 (Substitution)', '消除 (Elimination)', '烯烃加成 (Alkene Addition)', '羰基/酰基 (Carbonyl & Acyl)', '芳环取代 (SEAr)', '氧化还原 (Redox)', '周环反应 (Pericyclic)', '偶联/重排 (Coupling & Rearrangement)'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setKbCategory(cat)}
                      className={`px-1.5 py-0.5 rounded text-[calc(0.5625rem*var(--cb-text-scale))] border ${
                        kbCategory === cat
                          ? 'bg-sky-500 text-slate-950 border-sky-400 font-semibold'
                          : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      {cat === 'all' ? `全部 (${allKbEntries.length})` : cat.split(' ')[0]}
                    </button>
                  ))}
                </div>
                {filteredKb.map((entry) => {
                  const isExp = expandedMechId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className="p-2 rounded-lg bg-slate-950/80 border border-slate-800 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">{entry.nameZh}</span>
                        <span className="text-[calc(0.5625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-slate-800 text-sky-300">
                          {entry.sourceRef}
                        </span>
                      </div>
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                        典型试剂：{entry.typicalReagents}
                      </div>
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-emerald-300/90">{entry.selectivity}</div>
                      <button
                        type="button"
                        onClick={() => setExpandedMechId(isExp ? null : entry.id)}
                        className="inline-flex items-center gap-0.5 text-[calc(0.625rem*var(--cb-text-scale))] text-sky-400 hover:underline"
                      >
                        {isExp ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        {isExp ? '收起分步机理' : `查看分步机理 (${entry.steps.length} 步)`}
                      </button>
                      {isExp && (
                        <div className="pt-1 space-y-1 border-t border-slate-800">
                          <div className="text-[calc(0.5625rem*var(--cb-text-scale))] font-mono text-slate-500 break-all">
                            SMIRKS: {entry.smirks}
                          </div>
                          {entry.steps.map((st, i) => (
                            <div key={i} className="p-1.5 rounded bg-slate-900 text-[calc(0.625rem*var(--cb-text-scale))]">
                              <div className="font-semibold text-amber-300">
                                {i + 1}. {st.title}（{st.arrowSummary}）
                              </div>
                              <div className="text-slate-300">{st.detail}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              edgeAnalysis && (
                <div className="space-y-2">
                  {/* 底物自动识别的官能团特征 */}
                  <div className="flex flex-wrap items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))]">
                    <span className="text-slate-400">底物检出位点:</span>
                    {edgeAnalysis.substrateFeatures.length === 0 ? (
                      <span className="text-slate-500">未检出常见反应官能团（可点右上角浏览全部知识库）</span>
                    ) : (
                      edgeAnalysis.substrateFeatures.map((f, i) => (
                        <span
                          key={i}
                          className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300"
                        >
                          {f}
                        </span>
                      ))
                    )}
                  </div>

                  {edgeAnalysis.matches.length === 0 ? (
                    <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                      当前底物与试剂组合暂无直接匹配路径。请尝试调整上方试剂关键字（如 NaOH / NaBH₄ / PCC / mCPBA），或点击右上角查看全部 {allKbEntries.length} 条本地机理知识库。
                    </div>
                  ) : (
                    edgeAnalysis.matches.map((m) => {
                      const isExp = expandedMechId === m.entry.id;
                      return (
                        <div
                          key={m.entry.id}
                          className="p-2.5 rounded-lg bg-slate-950/85 border border-slate-800 hover:border-sky-500/50 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-100">{m.entry.nameZh}</span>
                            <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">
                              {m.branchingPercent.toFixed(1)}%
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                            <span>{m.reason}</span>
                            <span className="font-mono">ΔG‡ ≈ {m.effectiveBarrierKj} kJ/mol</span>
                          </div>
                          <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-sky-300/90">{m.entry.selectivity}</div>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setExpandedMechId(isExp ? null : m.entry.id)}
                              className="inline-flex items-center gap-0.5 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 hover:text-sky-300"
                            >
                              {isExp ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              机理详情 ({m.entry.sourceRef})
                            </button>
                            {m.productGraph && (
                              <button
                                type="button"
                                onClick={() =>
                                  void applyEdgeMechanismProduct(
                                    openEdge.id,
                                    m.productGraph!,
                                    m.entry.nameZh
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-[calc(0.625rem*var(--cb-text-scale))]"
                              >
                                <Sparkles className="w-3 h-3" />
                                生成产物 ({m.productFormula})
                              </button>
                            )}
                          </div>
                          {isExp && (
                            <div className="pt-1.5 space-y-1 border-t border-slate-800">
                              <div className="text-[calc(0.5625rem*var(--cb-text-scale))] font-mono text-slate-500 break-all">
                                SMIRKS: {m.entry.smirks}
                              </div>
                              {m.entry.steps.map((st, i) => (
                                <div key={i} className="p-1.5 rounded bg-slate-900 text-[calc(0.625rem*var(--cb-text-scale))]">
                                  <div className="font-semibold text-amber-300">
                                    第 {i + 1} 步 · {st.title}（{st.arrowSummary}）
                                  </div>
                                  <div className="text-slate-300 mt-0.5">{st.detail}</div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* 未命中内置沙盒规则时的轻量快捷操作提示 */}
      {unmatchedMixPrompt && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/95 border border-sky-500/60 shadow-2xl text-xs backdrop-blur-md"
        >
          <span className="text-slate-200 max-w-[360px] truncate" title={unmatchedMixPrompt.summary}>
            「{unmatchedMixPrompt.fromTitle}」+「{unmatchedMixPrompt.toTitle}」未命中内置沙盒规则
          </span>
          <button
            type="button"
            onClick={() => {
              const { fromId, toId } = unmatchedMixPrompt;
              setUnmatchedMixPrompt(null);
              void connectNodesWithReaction(fromId, toId);
            }}
            className="px-2.5 py-0.5 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold shrink-0"
          >
            连成 A → B
          </button>
          <button
            type="button"
            onClick={() => setUnmatchedMixPrompt(null)}
            className="p-0.5 rounded text-slate-400 hover:text-slate-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {showQuickAddModal && (
        <QuickAddSubstanceModal onClose={() => setShowQuickAddModal(false)} />
      )}

      {showAtlasModal && (
        <MechanismVisualViewer
          initialAtlasId={atlasModalId}
          onClose={() => setShowAtlasModal(false)}
        />
      )}
    </div>
  );
};