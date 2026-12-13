import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Edit3,
  Flame,
  FlaskConical,
  FolderOpen,
  GraduationCap,
  Link2,
  Maximize2,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MoleculeSvg } from '../editor2d/MoleculeSvg';
import { openChemFile } from '../kernel/kernelBridge';
import { computeSummary } from '../kernel/localKernel';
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
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const loadTeachingCanvas = useWorkspaceStore((s) => s.loadTeachingCanvas);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const importGraphAsNewNode = useWorkspaceStore((s) => s.importGraphAsNewNode);
  const deleteNode = useWorkspaceStore((s) => s.deleteNode);
  const connectNodesWithReaction = useWorkspaceStore((s) => s.connectNodesWithReaction);
  const spawnReactionStepFromNode = useWorkspaceStore((s) => s.spawnReactionStepFromNode);
  const updateEdgeReagents = useWorkspaceStore((s) => s.updateEdgeReagents);
  const applyEdgeMechanismProduct = useWorkspaceStore((s) => s.applyEdgeMechanismProduct);

  const [pan, setPan] = useState({ x: 30, y: 20 });
  const [zoom, setZoom] = useState(0.95);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [openEdgeId, setOpenEdgeId] = useState<string | null>(null);
  const [edgeConditions, setEdgeConditions] = useState<Record<string, ReactionConditionsInput>>({});
  const [expandedMechId, setExpandedMechId] = useState<string | null>(null);
  const [showAllKb, setShowAllKb] = useState(false);
  const [kbQuery, setKbQuery] = useState('');
  const [kbCategory, setKbCategory] = useState<ReactionCategory | 'all'>('all');
  const [kbRev, setKbRev] = useState(0);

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
  } | null>(null);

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
    setConnectFromId(null);
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (nodeDragRef.current) {
      const d = nodeDragRef.current;
      const dx = (e.clientX - d.startX) / zoom;
      const dy = (e.clientY - d.startY) / zoom;
      moveNode(d.nodeId, Math.round(d.origX + dx), Math.round(d.origY + dy));
      return;
    }
    if (panDragRef.current) {
      const p = panDragRef.current;
      setPan({
        x: p.origX + (e.clientX - p.startX),
        y: p.origY + (e.clientY - p.startY),
      });
    }
  };

  const handlePointerUp = () => {
    panDragRef.current = null;
    nodeDragRef.current = null;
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
        {/* DAG 反应箭头连线层 */}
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
          </defs>
          {doc.edges.map((edge) => {
            const rId = edge.reactants[0]?.node_id;
            const pId = edge.products[0]?.node_id;
            const rNode = rId ? nodeMap.get(rId) : undefined;
            const pNode = pId ? nodeMap.get(pId) : undefined;
            if (!rNode || !pNode) return null;

            const x1 = rNode.x + CARD_W;
            const y1 = rNode.y + CARD_H / 2;
            const x2 = pNode.x;
            const y2 = pNode.y + CARD_H / 2;
            const path = `M ${x1} ${y1} C ${x1 + 50} ${y1}, ${x2 - 50} ${y2}, ${x2 - 6} ${y2}`;
            const isEdgeOpen = openEdgeId === edge.id;

            return (
              <g key={edge.id}>
                <path
                  d={path}
                  fill="none"
                  stroke={isEdgeOpen ? '#f59e0b' : 'var(--cb-accent)'}
                  strokeWidth={isEdgeOpen ? 3.2 : 2.4}
                  markerEnd="url(#dag-arrow)"
                />
              </g>
            );
          })}
        </svg>

        {/* 交互式反应边条件与机理下拉触发条（直接内嵌在主画布反应箭头上） */}
        {doc.edges.map((edge) => {
          const rId = edge.reactants[0]?.node_id;
          const pId = edge.products[0]?.node_id;
          const rNode = rId ? nodeMap.get(rId) : undefined;
          const pNode = pId ? nodeMap.get(pId) : undefined;
          if (!rNode || !pNode) return null;

          const x1 = rNode.x + CARD_W;
          const y1 = rNode.y + CARD_H / 2;
          const x2 = pNode.x;
          const y2 = pNode.y + CARD_H / 2;
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const isEdgeOpen = openEdgeId === edge.id;

          return (
            <div
              key={`edge-pill-${edge.id}`}
              style={{
                left: mx - 68,
                top: my - 28,
                width: 136,
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className={`absolute rounded-lg border shadow-lg px-2 py-1 text-center transition-colors ${
                isEdgeOpen
                  ? 'bg-slate-900 border-amber-400 ring-2 ring-amber-400/30'
                  : 'bg-slate-900/95 border-slate-700 hover:border-sky-400'
              }`}
            >
              <div
                className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-100 truncate"
                title={edge.reagents_text}
              >
                {edge.reagents_text || '点击设置条件'}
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
                      : 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-300'
                  }`}
                  title="展开该反应步的条件沙盒、机理查表与真实产物推演"
                >
                  <FlaskConical className="w-2.5 h-2.5" />
                  机理
                  <ChevronDown className="w-2.5 h-2.5" />
                </button>
              </div>
            </div>
          );
        })}

        {/* 分子卡片节点层 */}
        {doc.nodes.map((node) => {
          const isSelected = node.id === activeNodeId;
          const summary = computeSummary(node.graph);
          const isConnectSource = connectFromId === node.id;

          return (
            <div
              key={node.id}
              style={{
                left: node.x,
                top: node.y,
                width: CARD_W,
                height: CARD_H,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (connectFromId && connectFromId !== node.id) {
                  void connectNodesWithReaction(connectFromId, node.id);
                  setConnectFromId(null);
                  return;
                }
                selectNode(node.id);
                nodeDragRef.current = {
                  nodeId: node.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: node.x,
                  origY: node.y,
                };
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                openNodeEditor(node.id);
              }}
              className={`absolute rounded-xl bg-slate-900/95 border shadow-xl flex flex-col overflow-hidden cursor-default transition-shadow ${
                isConnectSource
                  ? 'border-amber-400 ring-2 ring-amber-400/40'
                  : isSelected
                    ? 'border-sky-400 ring-2 ring-sky-500/30'
                    : 'border-slate-800 hover:border-slate-600'
              }`}
            >
              {/* 卡片头 */}
              <div className="h-8 px-2.5 border-b border-slate-800 flex items-center justify-between gap-1 bg-slate-950/80 shrink-0">
                <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-200 truncate">
                  {node.title}
                </span>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title="从此分子直接延伸一步反应（生成反应箭头与可查机理的下游产物节点）"
                    onClick={(e) => {
                      e.stopPropagation();
                      void spawnReactionStepFromNode(node.id);
                    }}
                    className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] text-amber-300 hover:bg-slate-800"
                  >
                    <ArrowRight className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="建立反应连线（点击此按钮后再点目标产物卡片）"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConnectFromId(isConnectSource ? null : node.id);
                    }}
                    className={`p-1 rounded transition-colors ${
                      isConnectSource
                        ? 'bg-amber-500/30 text-amber-300'
                        : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800'
                    }`}
                  >
                    <Link2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="进入 2D 编辑与弯箭头推演"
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

              {/* 极简静态 SVG 预览（零事件监听，确保高帧率） */}
              <div className="flex-1 bg-[#0b1120] relative overflow-hidden">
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
                onClick={() => addBlankNode()}
                className="flex items-center gap-3 p-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-left transition-colors"
              >
                <div className="w-9 h-9 rounded-lg bg-sky-500/20 border border-sky-500/30 flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4 text-sky-300" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100">新建分子并绘制</div>
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5">进入 2D 骨架与弯箭头编辑器</div>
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

            <div className="pt-1 border-t border-slate-800/80">
              <button
                type="button"
                onClick={loadTeachingCanvas}
                className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 text-left transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-4 h-4 text-emerald-300" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-emerald-200">
                      加载示例合成路线
                    </div>
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5 truncate">
                      1-溴丁烷 → 1-丁烯 → 1,2-环氧丁烷 · 查看反应机理与收率计算
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-emerald-300 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 右下角画布悬浮控件 */}
      <div
        className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5 bg-slate-900/95 border border-slate-800 rounded-lg p-1 shadow-xl text-xs"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => addBlankNode()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-medium"
        >
          <Plus className="w-3.5 h-3.5" />
          新建分子节点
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

      {connectFromId && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-xs text-amber-200">
          请点击目标产物分子卡片以建立反应连线（点击空白处取消）
        </div>
      )}
    </div>
  );
};