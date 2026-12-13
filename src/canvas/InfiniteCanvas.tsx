import React, { useRef, useState } from 'react';
import {
  Edit3,
  Link2,
  Maximize2,
  Plus,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MoleculeSvg } from '../editor2d/MoleculeSvg';
import { computeSummary } from '../kernel/localKernel';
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

  const selectNode = useWorkspaceStore((s) => s.selectNode);
  const openNodeEditor = useWorkspaceStore((s) => s.openNodeEditor);
  const moveNode = useWorkspaceStore((s) => s.moveNode);
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const deleteNode = useWorkspaceStore((s) => s.deleteNode);
  const connectNodesWithReaction = useWorkspaceStore((s) => s.connectNodesWithReaction);

  const [pan, setPan] = useState({ x: 30, y: 20 });
  const [zoom, setZoom] = useState(0.95);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);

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
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            const path = `M ${x1} ${y1} C ${x1 + 50} ${y1}, ${x2 - 50} ${y2}, ${x2 - 6} ${y2}`;

            return (
              <g key={edge.id}>
                <path
                  d={path}
                  fill="none"
                  stroke="var(--cb-accent)"
                  strokeWidth={2.4}
                  markerEnd="url(#dag-arrow)"
                />
                <rect
                  x={mx - 58}
                  y={my - 22}
                  width={116}
                  height={38}
                  rx={6}
                  fill="var(--cb-surface)"
                  stroke="var(--cb-border)"
                />
                <text
                  x={mx}
                  y={my - 6}
                  textAnchor="middle"
                  fill="var(--cb-ink)"
                  fontSize={10}
                  fontWeight={600}
                >
                  {edge.reagents_text.slice(0, 16)}
                </text>
                <text
                  x={mx}
                  y={my + 9}
                  textAnchor="middle"
                  fill="var(--cb-accent)"
                  fontSize={10}
                  fontFamily="ui-monospace, monospace"
                >
                  收率 {edge.yield_percent}%
                </text>
              </g>
            );
          })}
        </svg>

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
                <span className="text-[11px] font-semibold text-slate-200 truncate">
                  {node.title}
                </span>
                <div className="flex items-center gap-0.5 shrink-0">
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
                  <div className="h-full flex items-center justify-center text-[11px] text-slate-500">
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
                      showHbdHbaBadges={showHbdHbaBadges}
                    />
                  </svg>
                )}
              </div>

              {/* 底部理化摘要 */}
              <div className="h-6 px-2.5 border-t border-slate-800 bg-slate-950/70 flex items-center justify-between text-[10px] font-mono text-slate-400 shrink-0">
                <span className="text-sky-300">{summary.formula || '空'}</span>
                <span>MW {summary.mol_weight.toFixed(2)}</span>
              </div>
            </div>
          );
        })}
      </div>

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
        <span className="font-mono text-[11px] text-slate-400 w-10 text-center">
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

      {connectFromId && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-xs text-amber-200">
          请点击目标产物分子卡片以建立反应连线（点击空白处取消）
        </div>
      )}
    </div>
  );
};