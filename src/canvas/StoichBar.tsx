import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSpreadsheet,
  GripVertical,
  Scale,
} from 'lucide-react';
import {
  generateElnMarkdown,
  generateElnPrintableHtml,
  generateElnStoichCsv,
} from '../kernel/elnExport';
import { evaluateRouteGreenMetrics } from '../kernel/greenChemMetrics';
import { copyTextToClipboard, saveTextFile } from '../kernel/kernelBridge';
import { formatDisplayFormulaSubscript } from '../kernel/physicalStateEngine';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

/**
 * 上下文自适应反应投料、化学计量比与收率计算条：
 * - 完整渲染每一步的全部反应物与全部产物（含副产物）
 * - 支持原地编辑计量系数 (coeff)、当量 (equiv)、投料克数 (g)、限量试剂标记与一键自动配平
 * - 支持拖拽调整反应步骤顺序与单步内反应物/产物显示顺序
 */
export const StoichBar: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const updateEdgeYield = useWorkspaceStore((s) => s.updateEdgeYield);
  const updateEdgeStoichEntry = useWorkspaceStore((s) => s.updateEdgeStoichEntry);
  const reorderEdgeEntries = useWorkspaceStore((s) => s.reorderEdgeEntries);
  const reorderEdges = useWorkspaceStore((s) => s.reorderEdges);
  const autoBalanceEdge = useWorkspaceStore((s) => s.autoBalanceEdge);
  const selectNode = useWorkspaceStore((s) => s.selectNode);
  const openWorkbenchModal = useWorkspaceStore((s) => s.openWorkbenchModal);

  const [collapsed, setCollapsed] = useState(false);
  const [showElnMenu, setShowElnMenu] = useState(false);
  const [elnFeedback, setElnFeedback] = useState<string | null>(null);
  const stepsScrollRef = useRef<HTMLDivElement>(null);
  const elnMenuRef = useRef<HTMLDivElement>(null);
  const [dragEdgeIdx, setDragEdgeIdx] = useState<number | null>(null);
  const [dragEntry, setDragEntry] = useState<{
    edgeId: string;
    side: 'reactants' | 'products';
    index: number;
  } | null>(null);

  useEffect(() => {
    if (!showElnMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (elnMenuRef.current && !elnMenuRef.current.contains(e.target as Node)) {
        setShowElnMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowElnMenu(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showElnMenu]);

  if (doc.edges.length === 0) return null;

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const greenMetrics = evaluateRouteGreenMetrics(doc);
  const producedIds = new Set(doc.edges.flatMap((e) => e.products.map((p) => p.node_id)));

  return (
    <section className="shrink-0 bg-slate-900/95 border-t border-slate-800 px-3 py-1.5 text-xs select-text">
      <div className={`flex items-center gap-2 flex-wrap ${collapsed ? '' : 'mb-1.5'}`}>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex items-center gap-1.5 text-left hover:text-sky-300 transition-colors"
          title={collapsed ? '展开反应投料与化学计量计算条' : '折叠反应投料计算条以释放画布空间'}
        >
          {collapsed ? <ChevronUp className="w-3.5 h-3.5 text-slate-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
          <Calculator className="w-3.5 h-3.5 text-emerald-400" />
          <span className="font-semibold text-slate-200">
            化学计量与收率计算（{doc.edges.length} 步）
          </span>
        </button>
        {!collapsed && (
          <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 hidden sm:inline">
            可原地编辑系数/当量/收率或拖拽调整顺序
          </span>
        )}
        {greenMetrics && (
          <div
            className="ml-auto flex items-center gap-1.5 flex-wrap font-mono text-[calc(0.625rem*var(--cb-text-scale))]"
            title={greenMetrics.summaryNote}
          >
            <span className="cb-pill-success px-1.5 py-0.5 rounded font-semibold">
              绿色评级 {greenMetrics.grade}
            </span>
            <span className="cb-pill-accent px-1.5 py-0.5 rounded">
              总收率 {greenMetrics.overallYieldPct}%
            </span>
            <span className="cb-pill-ai px-1.5 py-0.5 rounded">
              AE {greenMetrics.atomEconomyPct}%
            </span>
            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
              RME {greenMetrics.rmePct}% · PMI {greenMetrics.pmi} · E={greenMetrics.eFactor}
            </span>
            {!collapsed && doc.edges.length > 1 && (
              <div className="inline-flex items-center gap-0.5 font-sans">
                <button
                  type="button"
                  onClick={() => stepsScrollRef.current?.scrollBy({ left: -260, behavior: 'smooth' })}
                  className="cb-btn-secondary p-0.5 rounded"
                  title="向左滚动反应步骤"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepsScrollRef.current?.scrollBy({ left: 260, behavior: 'smooth' })}
                  className="cb-btn-secondary p-0.5 rounded"
                  title="向右滚动反应步骤"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => openWorkbenchModal('stoich')}
              className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 rounded font-sans font-medium"
              title="打开全路线实战称量配料与投料克重/体积计算表"
            >
              <Scale className="w-3 h-3 text-emerald-400" />
              称量配料单
            </button>
            <div className="relative font-sans" ref={elnMenuRef}>
              <button
                type="button"
                onClick={() => setShowElnMenu((v) => !v)}
                className="cb-pill-accent inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold"
                title="一键导出带液体加样体积 (mL/μL)、GHS 危险卡与绿色指标的 ELN 实验记录单"
              >
                <FileSpreadsheet className="w-3 h-3" />
                {elnFeedback ?? '导出实验单'}
                <ChevronDown className="w-3 h-3" />
              </button>
              {showElnMenu && (
                <div
                  className="absolute right-0 bottom-full mb-1 z-50 w-52 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl py-1 text-xs text-slate-200"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setShowElnMenu(false);
                      void copyTextToClipboard(generateElnMarkdown(doc)).then(() => {
                        setElnFeedback('已复制 Markdown');
                        window.setTimeout(() => setElnFeedback(null), 2000);
                      });
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
                  >
                    复制 ELN Markdown 实验单
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowElnMenu(false);
                      void saveTextFile('carbene_eln_report.md', 'ELN 实验记录单 (.md)', ['md'], generateElnMarkdown(doc));
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
                  >
                    导出 Markdown 记录 (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowElnMenu(false);
                      void saveTextFile('carbene_eln_printable.html', '可打印实验报告 (.html / PDF)', ['html'], generateElnPrintableHtml(doc));
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800 text-emerald-300 font-medium"
                  >
                    导出打印版实验单 (.html/PDF)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowElnMenu(false);
                      void saveTextFile('carbene_stoichiometry.csv', 'Excel 投料表 (.csv)', ['csv'], generateElnStoichCsv(doc));
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
                  >
                    导出 Excel 投料表 (.csv)
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {!collapsed && (
      <div ref={stepsScrollRef} className="flex items-stretch gap-2 overflow-x-auto pb-1">
        {doc.edges.map((edge, idx) => {
          if (edge.reactants.length === 0 && edge.products.length === 0) return null;

          return (
            <div
              key={edge.id}
              draggable
              onDragStart={(e) => {
                if (dragEntry) return;
                setDragEdgeIdx(idx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', `edge:${idx}`);
              }}
              onDragOver={(e) => {
                if (dragEdgeIdx !== null && dragEdgeIdx !== idx) {
                  e.preventDefault();
                }
              }}
              onDrop={(e) => {
                if (dragEdgeIdx !== null && dragEdgeIdx !== idx) {
                  e.preventDefault();
                  reorderEdges(dragEdgeIdx, idx);
                }
                setDragEdgeIdx(null);
              }}
              onDragEnd={() => setDragEdgeIdx(null)}
              className={`shrink-0 rounded-lg bg-slate-950/90 border px-3 py-2 flex items-center gap-2.5 transition-colors ${
                dragEdgeIdx === idx ? 'border-sky-400 opacity-75' : 'border-slate-800'
              }`}
            >
              {/* 步骤标签与配平按钮 */}
              <div className="flex flex-col items-center gap-1 self-stretch justify-between pr-1 border-r border-slate-800/80">
                <div
                  className="inline-flex items-center gap-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 cursor-grab active:cursor-grabbing"
                  title="拖动调整步骤顺序"
                >
                  <GripVertical className="w-2.5 h-2.5 opacity-70" />
                  <span>Step {idx + 1}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void autoBalanceEdge(edge.id)}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] bg-violet-500/15 text-violet-300 border border-violet-500/30 hover:bg-violet-500/25"
                  title="线性代数自动配平化学方程式"
                >
                  <Scale className="w-2.5 h-2.5" />
                  <span>配平</span>
                </button>
              </div>

              {/* 全部反应物 */}
              <div className="space-y-1">
                {edge.reactants.map((r, rIdx) => {
                  const rNode = nodeMap.get(r.node_id);
                  const isUpstreamDerived = producedIds.has(r.node_id);
                  return (
                    <div
                      key={r.node_id}
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDragEntry({ edgeId: edge.id, side: 'reactants', index: rIdx });
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        if (dragEntry && dragEntry.edgeId === edge.id && dragEntry.side === 'reactants') {
                          e.preventDefault();
                        }
                      }}
                      onDrop={(e) => {
                        e.stopPropagation();
                        if (
                          dragEntry &&
                          dragEntry.edgeId === edge.id &&
                          dragEntry.side === 'reactants' &&
                          dragEntry.index !== rIdx
                        ) {
                          e.preventDefault();
                          reorderEdgeEntries(edge.id, 'reactants', dragEntry.index, rIdx);
                        }
                        setDragEntry(null);
                      }}
                      onDragEnd={() => setDragEntry(null)}
                      className="flex items-center gap-1.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono bg-slate-900/70 rounded px-1.5 py-0.5 border border-slate-800/80"
                    >
                      <span className="cursor-grab text-slate-500 hover:text-slate-300" title="拖动调整反应物顺序">
                        <GripVertical className="w-3 h-3" />
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={r.coeff}
                        title="化学计量系数"
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isNaN(v) && v > 0) {
                            void updateEdgeStoichEntry(edge.id, 'reactants', r.node_id, { coeff: v });
                          }
                        }}
                        className="w-10 px-1 py-0.5 rounded bg-slate-950 border border-slate-700 text-sky-300 text-center focus:outline-none focus:border-sky-400"
                      />
                      <span className="text-slate-500">×</span>
                      <button
                        type="button"
                        onClick={() => selectNode(r.node_id)}
                        className="text-left font-sans font-medium text-slate-200 hover:text-sky-300 truncate max-w-[110px]"
                        title={rNode?.title || r.node_id}
                      >
                        {rNode?.title || r.node_id}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateEdgeStoichEntry(edge.id, 'reactants', r.node_id, { is_limiting: true })
                        }
                        className={`px-1 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] border ${
                          r.is_limiting
                            ? 'cb-pill-warn'
                            : 'bg-slate-900 text-slate-500 border-slate-700 hover:text-slate-300'
                        }`}
                        title="点击设为限量试剂"
                      >
                        {r.is_limiting ? '限量' : r.equiv === 1 ? '足量' : `${r.equiv.toFixed(2)}eq`}
                      </button>
                      {isUpstreamDerived ? (
                        <span className="text-emerald-300">承接 {r.mass_g?.toFixed(2) ?? '—'}g</span>
                      ) : (
                        <label className="inline-flex items-center gap-0.5 text-amber-300">
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            value={r.mass_g ?? 1}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (!Number.isNaN(v) && v > 0) {
                                void updateEdgeStoichEntry(edge.id, 'reactants', r.node_id, { mass_g: v });
                              }
                            }}
                            className="w-14 px-1 py-0.5 rounded bg-slate-950 border border-amber-500/40 text-amber-200 focus:outline-none focus:border-amber-400"
                          />
                          g
                        </label>
                      )}
                      <span className="text-slate-400">{r.moles_mmol.toFixed(1)}mmol</span>
                      {rNode && <span className="text-slate-500 hidden xl:inline">({formatDisplayFormulaSubscript(rNode.graph)})</span>}
                    </div>
                  );
                })}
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
                    className="w-11 px-1 py-0.5 rounded bg-slate-900 border border-sky-500/40 text-sky-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))] focus:outline-none"
                  />
                  %
                </label>
              </div>

              {/* 全部产物 */}
              <div className="space-y-1">
                {edge.products.map((p, pIdx) => {
                  const pNode = nodeMap.get(p.node_id);
                  return (
                    <div
                      key={p.node_id}
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDragEntry({ edgeId: edge.id, side: 'products', index: pIdx });
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        if (dragEntry && dragEntry.edgeId === edge.id && dragEntry.side === 'products') {
                          e.preventDefault();
                        }
                      }}
                      onDrop={(e) => {
                        e.stopPropagation();
                        if (
                          dragEntry &&
                          dragEntry.edgeId === edge.id &&
                          dragEntry.side === 'products' &&
                          dragEntry.index !== pIdx
                        ) {
                          e.preventDefault();
                          reorderEdgeEntries(edge.id, 'products', dragEntry.index, pIdx);
                        }
                        setDragEntry(null);
                      }}
                      onDragEnd={() => setDragEntry(null)}
                      className="flex items-center gap-1.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono bg-slate-900/70 rounded px-1.5 py-0.5 border border-slate-800/80"
                    >
                      <span className="cursor-grab text-slate-500 hover:text-slate-300" title="拖动调整产物顺序">
                        <GripVertical className="w-3 h-3" />
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={p.coeff}
                        title="产物化学计量系数"
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isNaN(v) && v > 0) {
                            void updateEdgeStoichEntry(edge.id, 'products', p.node_id, { coeff: v });
                          }
                        }}
                        className="w-10 px-1 py-0.5 rounded bg-slate-950 border border-emerald-500/40 text-emerald-300 text-center focus:outline-none"
                      />
                      <span className="text-slate-500">×</span>
                      <button
                        type="button"
                        onClick={() => selectNode(p.node_id)}
                        className="text-left font-sans font-medium text-emerald-300 hover:text-emerald-200 truncate max-w-[110px]"
                        title={pNode?.title || p.node_id}
                      >
                        {pNode?.title || p.node_id}
                      </button>
                      <span className="text-slate-200 font-semibold">{p.mass_g?.toFixed(2) ?? '—'}g</span>
                      <span className="text-slate-400">{p.moles_mmol.toFixed(1)}mmol</span>
                      {pNode && <span className="text-slate-500 hidden xl:inline">({formatDisplayFormulaSubscript(pNode.graph)})</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      )}
    </section>
  );
};
