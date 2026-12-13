import React from 'react';
import { ArrowRight, Calculator } from 'lucide-react';
import { computeSummary } from '../kernel/localKernel';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

/**
 * 上下文自适应反应投料与收率计算条：
 * 仅当无限画布上存在反应边（ReactionEdge）时自动浮现，修改任意原料克数或单步收率，整条路线实时级联刷新。
 */
export const StoichBar: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const updateEdgeYield = useWorkspaceStore((s) => s.updateEdgeYield);
  const updateEdgeReactantMass = useWorkspaceStore((s) => s.updateEdgeReactantMass);
  const selectNode = useWorkspaceStore((s) => s.selectNode);

  if (doc.edges.length === 0) return null;

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const producedIds = new Set(doc.edges.flatMap((e) => e.products.map((p) => p.node_id)));

  return (
    <section className="shrink-0 bg-slate-900/95 border-t border-slate-800 px-3 py-2 text-xs">
      <div className="flex items-center gap-2 mb-1.5">
        <Calculator className="w-3.5 h-3.5 text-emerald-400" />
        <span className="font-semibold text-slate-200">
          响应式合成路线投料与收率级联表（{doc.edges.length} 步反应）
        </span>
        <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
          修改起始原料克数或任意单步收率，下游所有步骤的摩尔数与理论产量毫秒级自动重算
        </span>
      </div>

      <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
        {doc.edges.map((edge, idx) => {
          const r = edge.reactants[0];
          const p = edge.products[0];
          if (!r || !p) return null;
          const rNode = nodeMap.get(r.node_id);
          const pNode = nodeMap.get(p.node_id);
          const rSummary = rNode ? computeSummary(rNode.graph) : null;
          const pSummary = pNode ? computeSummary(pNode.graph) : null;
          const isUpstreamDerived = producedIds.has(r.node_id);

          return (
            <div
              key={edge.id}
              className="shrink-0 rounded-lg bg-slate-950/90 border border-slate-800 px-3 py-2 flex items-center gap-3"
            >
              <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                Step {idx + 1}
              </div>

              {/* 反应物 */}
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => selectNode(r.node_id)}
                  className="text-left font-medium text-slate-200 hover:text-sky-300 truncate max-w-[130px] block"
                >
                  {rNode?.title || r.node_id}
                </button>
                <div className="flex items-center gap-1.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-slate-400">
                  {isUpstreamDerived ? (
                    <span className="text-emerald-300">
                      承接 {r.mass_g?.toFixed(2) ?? '—'} g
                    </span>
                  ) : (
                    <label className="inline-flex items-center gap-1 text-amber-300">
                      投料
                      <input
                        type="number"
                        step="0.5"
                        min="0.01"
                        value={r.mass_g ?? 1}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isNaN(v) && v > 0) {
                            void updateEdgeReactantMass(edge.id, r.node_id, v);
                          }
                        }}
                        className="w-16 px-1 py-0.5 rounded bg-slate-900 border border-amber-500/40 text-amber-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))] focus:outline-none focus:border-amber-400"
                      />
                      g
                    </label>
                  )}
                  <span>· {r.moles_mmol.toFixed(1)} mmol</span>
                  {rSummary && <span className="text-slate-500">(MW {rSummary.mol_weight})</span>}
                </div>
              </div>

              {/* 收率调节 */}
              <div className="flex flex-col items-center px-1">
                <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 truncate max-w-[96px]">
                  {edge.reagents_text}
                </span>
                <ArrowRight className="w-4 h-4 text-sky-400 my-0.5" />
                <label className="inline-flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] text-sky-300">
                  收率
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={edge.yield_percent}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (!Number.isNaN(v)) void updateEdgeYield(edge.id, v);
                    }}
                    className="w-12 px-1 py-0.5 rounded bg-slate-900 border border-sky-500/40 text-sky-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))] focus:outline-none"
                  />
                  %
                </label>
              </div>

              {/* 理论产物 */}
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => selectNode(p.node_id)}
                  className="text-left font-medium text-emerald-300 hover:text-emerald-200 truncate max-w-[130px] block"
                >
                  {pNode?.title || p.node_id}
                </button>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-slate-300">
                  产出 <strong className="text-emerald-300">{p.mass_g?.toFixed(2) ?? '—'} g</strong> ·{' '}
                  {p.moles_mmol.toFixed(1)} mmol
                  {pSummary && <span className="text-slate-500 ml-1">(MW {pSummary.mol_weight})</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
