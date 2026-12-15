import React, { useMemo, useState } from 'react';
import { ArrowRight, GitBranch, Sparkles, X } from 'lucide-react';
import { computeSummary } from '../kernel/localKernel';
import {
  planRetrosynthesis,
  searchMultiStepRetrosynthesis,
  type MultiStepRetroNode,
  type RetrosynthesisDisconnection,
} from '../kernel/retrosynthesisEngine';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export const RetrosynthesisModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.showRetroModal);
  const setOpen = useWorkspaceStore((s) => s.setShowRetroModal);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const applyRetrosynthesisToCanvas = useWorkspaceStore((s) => s.applyRetrosynthesisToCanvas);

  const activeNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];

  const [mode, setMode] = useState<'single' | 'multistep'>('single');
  const [maxDepth, setMaxDepth] = useState(3);

  const routes = useMemo(() => {
    if (!open || !activeNode) return [];
    return planRetrosynthesis(activeNode.graph);
  }, [open, activeNode]);

  const multiRoutes = useMemo(() => {
    if (!open || !activeNode || mode !== 'multistep') return [];
    return searchMultiStepRetrosynthesis(activeNode.graph, activeNode.title, { maxDepth, beamWidth: 3 });
  }, [open, activeNode, mode, maxDepth]);

  const renderTreeNode = (node: MultiStepRetroNode): React.ReactNode => (
    <div key={node.id} className="pl-3 border-l border-slate-800 space-y-1">
      <div className="flex items-center gap-2 flex-wrap text-xs">
        <span className="font-semibold text-slate-200">{node.title}</span>
        <span className="font-mono text-[10px] text-slate-400">{node.formula}</span>
        {node.depth > 0 && node.availability.purchasable && (
          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono text-[10px]">
            可购 · ~${node.availability.priceUsdPerG}/g
          </span>
        )}
        {node.chosenStep && (
          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 font-mono text-[10px]">
            ⇐ {node.chosenStep.nameZh} ({node.chosenStep.estimatedYield}%)
          </span>
        )}
      </div>
      {node.children.length > 0 && (
        <div className="space-y-1 pt-0.5">{node.children.map((ch) => renderTreeNode(ch))}</div>
      )}
    </div>
  );

  if (!open) return null;

  const summary = activeNode ? computeSummary(activeNode.graph) : null;

  const handleApply = async (route: RetrosynthesisDisconnection, direction: 'retro' | 'forward') => {
    if (!activeNode) return;
    await applyRetrosynthesisToCanvas(activeNode.id, route, direction);
    setOpen(false);
  };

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
            <GitBranch className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              确定性逆合成战略断键规划器 (Retrosynthesis)
            </h2>
            {activeNode && summary && (
              <span className="px-2 py-0.5 rounded-full text-xs font-mono bg-sky-500/15 text-sky-300 border border-sky-500/30">
                目标：{activeNode.title} ({summary.formula})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2 border-b border-slate-800 bg-slate-950/50 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`px-2.5 py-1 rounded-md font-medium ${mode === 'single' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
            >
              单步战略断键
            </button>
            <button
              type="button"
              onClick={() => setMode('multistep')}
              className={`px-2.5 py-1 rounded-md font-medium ${mode === 'multistep' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
            >
              多步树搜索 (Beam · 可购砌块截止)
            </button>
          </div>
          {mode === 'multistep' && (
            <label className="inline-flex items-center gap-1.5 text-slate-300">
              <span>最大深度</span>
              <select
                value={maxDepth}
                onChange={(e) => setMaxDepth(Number(e.target.value))}
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs text-sky-300"
              >
                <option value={2}>2 步</option>
                <option value={3}>3 步</option>
                <option value={4}>4 步</option>
              </select>
            </label>
          )}
        </div>

        <div className="p-4 overflow-y-auto space-y-3 flex-1">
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
                        <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 font-mono text-[11px] font-semibold">
                          路线 #{idx + 1} · {mr.totalSteps} 步
                        </span>
                        <span className={`px-1.5 py-0.5 rounded font-mono text-[11px] ${mr.allLeavesPurchasable ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                          叶节点可购率 {mr.purchasableLeafRatio}%
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">总收率 {mr.overallYieldPct}%</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">均 AE {mr.avgAtomEconomyPct}%</span>
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200">评分 {mr.routeScore}</span>
                      </div>
                    </div>
                    <div className="pt-1">{renderTreeNode(mr.root)}</div>
                    {mr.root.chosenStep && (
                      <div className="flex justify-end gap-2 pt-2 border-t border-slate-800/80">
                        <button
                          type="button"
                          onClick={() => void handleApply(mr.root.chosenStep!, 'retro')}
                          className="px-2.5 py-1 rounded bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 border border-violet-500/40 text-xs"
                        >
                          铺开首步逆合成 (⇒)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApply(mr.root.chosenStep!, 'forward')}
                          className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                        >
                          铺开正向合成路线 (→)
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
                className="rounded-xl bg-slate-950/90 border border-slate-800 hover:border-sky-500/40 p-3.5 space-y-2.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-mono text-[11px] font-semibold">
                        #{idx + 1} · {route.category}
                      </span>
                      <span className="text-sm font-semibold text-slate-100">{route.nameZh}</span>
                      <span className="text-xs text-slate-400">{route.nameEn}</span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{route.rationale}</p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-mono shrink-0">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      AE {route.atomEconomyPct}%
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      预估收率 {route.estimatedYield}%
                    </span>
                    <span className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                      战略分 {route.strategicScore}
                    </span>
                  </div>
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
                      <span className="font-mono text-sky-300">{route.reagents}</span>
                      <span className="text-slate-500 ml-2">({route.conditions})</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleApply(route, 'retro')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 border border-violet-500/40 text-xs font-medium"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      铺开逆合成树 (⇒)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleApply(route, 'forward')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-medium"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      生成正向路线
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            )))
          )}
        </div>
      </div>
    </div>
  );
};
