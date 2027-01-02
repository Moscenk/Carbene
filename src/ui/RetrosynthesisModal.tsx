import React, { useMemo, useState } from 'react';
import { ArrowRight, GitBranch, Sparkles, X } from 'lucide-react';
import { MoleculeSvg, computeViewBoxRenderScale } from '../editor2d/MoleculeSvg';
import { computeSummary } from '../kernel/localKernel';
import { formatDisplayFormulaSubscript } from '../kernel/physicalStateEngine';
import {
  planRetrosynthesis,
  searchMultiStepRetrosynthesis,
  type MultiStepRetroNode,
  type MultiStepRetroRoute,
  type RetrosynthesisDisconnection,
} from '../kernel/retrosynthesisEngine';
import type { ChemGraph } from '../kernel/types';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

const MiniMolPreview: React.FC<{ graph: ChemGraph; label: string }> = ({ graph, label }) => {
  const vb = useMemo(() => {
    if (!graph.atoms || graph.atoms.length === 0) return '0 0 120 80';
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const a of graph.atoms) {
      const [x, y] = a.pos_2d;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const pad = 28;
    const w = Math.max(96, maxX - minX + pad * 2);
    const h = Math.max(64, maxY - minY + pad * 2);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
  }, [graph]);
  return (
    <div className="flex flex-col items-center rounded-lg bg-slate-900/90 border border-slate-800 px-2 py-1.5 w-32 shrink-0">
      <svg viewBox={vb} preserveAspectRatio="xMidYMid meet" className="w-28 h-16" role="img" aria-label={label}>
        <MoleculeSvg
          graph={graph}
          renderScale={computeViewBoxRenderScale(vb, 112, 64)}
          forceExpandSuperatoms
          showLonePairs={false}
          interactive={false}
        />
      </svg>
      <span className="text-[10px] text-slate-300 truncate max-w-full mt-0.5" title={label}>
        {label}
      </span>
    </div>
  );
};

export const RetrosynthesisContent: React.FC<{ onApplied?: () => void }> = ({ onApplied }) => {
  const locale = useWorkspaceStore((s) => s.locale);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const applyRetrosynthesisToCanvas = useWorkspaceStore((s) => s.applyRetrosynthesisToCanvas);
  const applyMultiStepRetrosynthesisToCanvas = useWorkspaceStore((s) => s.applyMultiStepRetrosynthesisToCanvas);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  const [mode, setMode] = useState<'single' | 'multistep'>('single');
  const [maxDepth, setMaxDepth] = useState(3);

  const routes = useMemo(() => {
    if (!activeNode) return [];
    return planRetrosynthesis(activeNode.graph);
  }, [activeNode]);

  const multiRoutes = useMemo(() => {
    if (!activeNode || mode !== 'multistep') return [];
    return searchMultiStepRetrosynthesis(activeNode.graph, activeNode.title, { maxDepth, beamWidth: 3 });
  }, [activeNode, mode, maxDepth]);

  const renderTreeNode = (node: MultiStepRetroNode): React.ReactNode => (
    <div key={node.id} className="pl-3 border-l border-slate-800 space-y-1">
      <div className="flex items-center gap-2 flex-wrap text-xs">
        <span className="font-semibold text-slate-200">{node.title}</span>
        <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">{node.formula}</span>
        {node.depth > 0 && node.availability.purchasable && (
          <span className="px-1.5 py-0.5 rounded cb-bg-success-soft cb-text-success border cb-border-success-soft font-mono text-[calc(0.625rem*var(--cb-text-scale))]">
            可购 · ~${node.availability.priceUsdPerG}/g
          </span>
        )}
        {node.chosenStep && (
          <span className="px-1.5 py-0.5 rounded cb-bg-accent-soft cb-text-accent font-mono text-[calc(0.625rem*var(--cb-text-scale))]">
            ⇐ {node.chosenStep.nameZh} ({node.chosenStep.estimatedYield}%)
          </span>
        )}
      </div>
      {node.children.length > 0 && (
        <div className="space-y-1 pt-0.5">{node.children.map((ch) => renderTreeNode(ch))}</div>
      )}
    </div>
  );

  const summary = activeNode ? computeSummary(activeNode.graph) : null;

  const handleApply = async (route: RetrosynthesisDisconnection, direction: 'retro' | 'forward') => {
    if (!activeNode) return;
    await applyRetrosynthesisToCanvas(activeNode.id, route, direction);
    onApplied?.();
  };

  const handleApplyMultiStep = async (mr: MultiStepRetroRoute, direction: 'retro' | 'forward') => {
    if (!activeNode) return;
    await applyMultiStepRetrosynthesisToCanvas(activeNode.id, mr, direction);
    onApplied?.();
  };

  return (
    <div className="flex flex-col h-full min-h-0 text-slate-100 select-text">
      <div className="px-3 py-1.5 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between gap-2 flex-wrap text-xs shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`px-2 py-0.5 rounded font-medium ${mode === 'single' ? 'cb-block-active' : 'cb-btn-secondary'}`}
            >
              单步战略断键
            </button>
            <button
              type="button"
              onClick={() => setMode('multistep')}
              className={`px-2 py-0.5 rounded font-medium ${mode === 'multistep' ? 'cb-block-active' : 'cb-btn-secondary'}`}
            >
              多步树搜索
            </button>
          </div>
          {activeNode && summary && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono cb-bg-accent-soft cb-text-accent border cb-border-accent-soft">
              目标：{activeNode.title} ({formatDisplayFormulaSubscript(activeNode.graph)})
            </span>
          )}
        </div>
        {mode === 'multistep' && (
          <label className="inline-flex items-center gap-1.5 text-slate-300">
            <span>最大深度</span>
            <select
              value={maxDepth}
              onChange={(e) => setMaxDepth(Number(e.target.value))}
              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs cb-text-accent"
            >
              <option value={2}>2 步</option>
              <option value={3}>3 步</option>
              <option value={4}>4 步</option>
              <option value={6}>6 步</option>
              <option value={8}>8 步</option>
              <option value={10}>10 步</option>
            </select>
          </label>
        )}
      </div>

      <div className="p-3 overflow-y-auto space-y-2.5 flex-1 min-h-0">
          {mode === 'multistep' && activeNode && (
            <div className="space-y-3">
              {multiRoutes.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  当前分子已是廉价可购基础砌块，或未找到可继续展开的多步断键树。
                </div>
              ) : (
                multiRoutes.map((mr, idx) => (
                  <div key={mr.id} className="rounded-xl bg-slate-950/90 border border-slate-800 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="cb-pill-ai px-1.5 py-0.5 rounded font-mono text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold">
                          路线 #{idx + 1} · {mr.totalSteps} 步
                        </span>
                        <span className={`px-1.5 py-0.5 rounded font-mono text-[calc(0.6875rem*var(--cb-text-scale))] ${mr.allLeavesPurchasable ? 'cb-pill-success' : 'cb-pill-warn'}`}>
                          叶节点可购率 {mr.purchasableLeafRatio}%
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                        <span className="cb-pill-accent px-2 py-0.5 rounded">总收率 {mr.overallYieldPct}%</span>
                        <span className="cb-pill-success px-2 py-0.5 rounded">均 AE {mr.avgAtomEconomyPct}%</span>
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200">评分 {mr.routeScore}</span>
                      </div>
                    </div>
                    <div className="pt-1">{renderTreeNode(mr.root)}</div>
                    {mr.root.chosenStep && (
                      <div className="flex justify-end gap-2 pt-2 border-t border-slate-800/80">
                        <button
                          type="button"
                          onClick={() => void handleApplyMultiStep(mr, 'retro')}
                          className="cb-pill-ai px-2.5 py-1 rounded text-xs font-medium"
                        >
                          铺开完整 {mr.totalSteps} 步逆合成树 (⇒)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApplyMultiStep(mr, 'forward')}
                          className="cb-btn-primary px-2.5 py-1 rounded font-semibold text-xs"
                        >
                          铺开完整 {mr.totalSteps} 步正向路线 (→)
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
          {mode === 'single' && (!activeNode ? (
            <div className="text-center py-10 text-xs text-slate-400">
              请先在画布上选中一个目标分子节点。
            </div>
          ) : routes.length === 0 ? (
            <div className="text-center py-10 space-y-2">
              <div className="text-sm font-medium text-slate-300">
                未检测到可进一步拆分的经典战略断键（该分子可能已是基础商业砌块或简单单环）。
              </div>
              <div className="text-xs text-slate-400">
                可尝试选中含酰胺、酯、醚、联芳基、芳基酮、烯烃、亚胺或仲/叔醇的目标分子。
              </div>
            </div>
          ) : (
            routes.map((route, idx) => (
              <div
                key={route.id}
                className="rounded-xl bg-slate-950/90 border border-slate-800 hover:cb-border-accent-soft p-3.5 space-y-2.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded cb-bg-accent-soft cb-text-accent font-mono text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold">
                        #{idx + 1} · {route.category}
                      </span>
                      <span className="text-sm font-semibold text-slate-100">{route.nameZh}</span>
                      <span className="text-xs text-slate-400">{route.nameEn}</span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{route.rationale}</p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono shrink-0">
                    <span className="px-2 py-0.5 rounded cb-bg-success-soft cb-text-success border cb-border-success-soft">
                      AE {route.atomEconomyPct}%
                    </span>
                    <span className="px-2 py-0.5 rounded cb-bg-warn-soft cb-text-warn border cb-border-warn-soft">
                      预估收率 {route.estimatedYield}%
                    </span>
                    <span className="px-2 py-0.5 rounded cb-bg-kinetics-soft cb-text-kinetics border cb-border-kinetics-soft">
                      战略分 {route.strategicScore}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto py-1">
                  {route.precursors.map((p, pIdx) => (
                    <React.Fragment key={`${route.id}-pre-${pIdx}`}>
                      {pIdx > 0 && <span className="text-slate-500 font-bold text-xs shrink-0">+</span>}
                      <MiniMolPreview graph={p.graph} label={p.title} />
                    </React.Fragment>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80 flex-wrap">
                  <div className="text-xs text-slate-400 space-y-0.5">
                    <div>
                      <span className="text-slate-500">拆分前体：</span>
                      <span className="text-slate-200 font-medium">
                        {route.precursors.map((p) => p.title).join('  +  ')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">推荐条件：</span>
                      <span className="font-mono cb-text-accent">{route.reagents}</span>
                      <span className="text-slate-500 ml-2">({route.conditions})</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleApply(route, 'retro')}
                      className="cb-pill-ai inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      {locale === 'en' ? 'Expand Retro Tree (⇒)' : '铺开逆合成树 (⇒)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleApply(route, 'forward')}
                      className="cb-btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {locale === 'en' ? 'Forward Route' : '生成正向路线'}
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            )))
          )}
      </div>
    </div>
  );
};

export const RetrosynthesisModal: React.FC = () => {
  const locale = useWorkspaceStore((s) => s.locale);
  const open = useWorkspaceStore((s) => s.showRetroModal);
  const setOpen = useWorkspaceStore((s) => s.setShowRetroModal);
  if (!open) return null;
  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-[2px] p-4"
      onMouseDown={() => setOpen(false)}
    >
      <div
        className="w-full max-w-3xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl text-slate-100 overflow-hidden flex flex-col max-h-[86vh] select-text"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 cb-text-accent" />
            <h2 className="text-sm font-semibold text-slate-100">
              {locale === 'en' ? 'Retrosynthesis Planner' : '逆合成规划'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <RetrosynthesisContent onApplied={() => setOpen(false)} />
      </div>
    </div>
  );
};
