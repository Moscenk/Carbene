import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSpreadsheet,
  FlaskConical,
  GripVertical,
  Scale,
  X,
} from 'lucide-react';
import {
  generateElnMarkdown,
  generateElnPrintableHtml,
  generateElnStoichCsv,
} from '../services/elnExport';
import { buildReactionSopCard, evaluateRouteGreenMetrics } from '../kernel/greenChemMetrics';
import { formatCatalystDisplayName } from '../data/catalystRegistry';
import { copyTextToClipboard, saveTextFile } from '../kernel/kernelBridge';
import { formatDisplayFormulaSubscript } from '../kernel/physicalStateEngine';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

/**
 * 上下文自适应反应投料、化学计量比与收率计算条：
 * - 完整渲染每一步的全部反应物与全部产物（含副产物）
 * - 支持原地编辑计量系数 (coeff)、当量 (equiv)、投料克数 (g)、限量试剂标记与一键自动配平
 * - 支持拖拽调整反应步骤顺序与单步内反应物/产物显示顺序
 */
export const StoichBar: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const lastSandboxReport = useWorkspaceStore((s) => s.lastSandboxReport);
  const sandboxConditions = useWorkspaceStore((s) => s.sandboxConditions);
  const updateEdgeYield = useWorkspaceStore((s) => s.updateEdgeYield);
  const updateEdgeStoichEntry = useWorkspaceStore((s) => s.updateEdgeStoichEntry);
  const reorderEdgeEntries = useWorkspaceStore((s) => s.reorderEdgeEntries);
  const reorderEdges = useWorkspaceStore((s) => s.reorderEdges);
  const autoBalanceEdge = useWorkspaceStore((s) => s.autoBalanceEdge);
  const selectNode = useWorkspaceStore((s) => s.selectNode);
  const locale = useWorkspaceStore((s) => s.locale);
  const openWorkbenchModal = useWorkspaceStore((s) => s.openWorkbenchModal);
  const setShowMacroLabModal = useWorkspaceStore((s) => s.setShowMacroLabModal);
  const unitAmount = useWorkspaceStore((s) => s.unitAmount);
  const unitMass = useWorkspaceStore((s) => s.unitMass);
  const formatAmount = (mmol: number) =>
    unitAmount === 'mol' ? `${(mmol / 1000).toFixed(4)}mol` : `${mmol.toFixed(1)}mmol`;
  const formatMass = (massG: number | null | undefined) => {
    if (massG == null || !Number.isFinite(massG)) return '—';
    return unitMass === 'mg' ? `${(massG * 1000).toFixed(1)}mg` : `${massG.toFixed(2)}g`;
  };
  const showStoichBar = useWorkspaceStore((s) => s.showStoichBar);
  const toggleStoichBar = useWorkspaceStore((s) => s.toggleStoichBar);

  const [expanded, setExpanded] = useState(embedded);
  const [showSopCard, setShowSopCard] = useState(false);
  const [sopDismissed, setSopDismissed] = useState(false);
  const [showElnMenu, setShowElnMenu] = useState(false);
  const [elnFeedback, setElnFeedback] = useState<string | null>(null);
  const [panelHeight, setPanelHeight] = useState(180);
  const [panelWidth, setPanelWidth] = useState(320);
  const rootRef = useRef<HTMLElement>(null);
  const stepsScrollRef = useRef<HTMLDivElement>(null);
  const elnMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!embedded || !rootRef.current || typeof ResizeObserver === 'undefined') return;
    const el = rootRef.current;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const h = Math.round(rect.height);
      const w = Math.round(rect.width);
      if (h > 0) setPanelHeight(h);
      if (w > 0) setPanelWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [embedded]);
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

  if (!embedded && (doc.edges.length === 0 || !showStoichBar)) return null;

  if (embedded && doc.edges.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-4 text-center text-xs text-[var(--cb-ink-muted)] gap-2.5 bg-[var(--cb-surface)]">
        <Calculator className="w-6 h-6 opacity-60 cb-text-accent" />
        <div className="font-medium text-[var(--cb-ink)]">
          {locale === 'en' ? 'No reaction steps yet' : '暂无反应步骤可计算'}
        </div>
        <div className="text-[calc(0.6875rem*var(--cb-text-scale))] leading-relaxed">
          {locale === 'en'
            ? 'Select reactants on the canvas or draw reaction arrows to compute stoichiometry, equivalents, green metrics, and ELN exports.'
            : '在画布中框选反应物推演或连接反应箭头后，这里将自动展开投料计量、当量比、绿色指标与 ELN 导出。'}
        </div>
        <button
          type="button"
          onClick={() => setShowMacroLabModal(true, null)}
          className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold"
        >
          <FlaskConical className="w-3.5 h-3.5" />
          {locale === 'en' ? 'Open Macro Lab Simulator' : '进入宏观实验模拟器'}
        </button>
      </div>
    );
  }

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const focusEdgeId =
    lastSandboxReport?.edgeIds?.[0] ??
    doc.edges.find(
      (e) =>
        e.reactants.some((r) => r.node_id === activeNodeId) ||
        e.products.some((p) => p.node_id === activeNodeId) ||
        (e.catalysts ?? []).some((c) => c.node_id === activeNodeId) ||
        (e.solvents ?? []).some((s) => s.node_id === activeNodeId)
    )?.id ??
    doc.edges[0]?.id;
  const greenMetrics = evaluateRouteGreenMetrics(doc, focusEdgeId);
  const sopCard = buildReactionSopCard(doc, focusEdgeId, {
    tempK: sandboxConditions.tempK,
    pressureBar: sandboxConditions.pressureBar,
    solvent: sandboxConditions.solvent,
  });
  const producedIds = new Set(doc.edges.flatMap((e) => e.products.map((p) => p.node_id)));

  const isNarrow = embedded && panelWidth < 420;
  const wrapSteps = embedded && (isNarrow || panelHeight >= 175);
  const autoShowSop = embedded && expanded && Boolean(sopCard) && panelHeight >= 460 && doc.edges.length <= 2;
  const effectiveShowSop = Boolean(sopCard) && (showSopCard || (autoShowSop && !sopDismissed));
  const toggleSop = () => {
    if (!expanded) setExpanded(true);
    if (effectiveShowSop) { setShowSopCard(false); setSopDismissed(true); }
    else { setShowSopCard(true); setSopDismissed(false); }
  };

  return (
    <section
      ref={rootRef}
      className={`cb-stoich-bar px-2.5 ${expanded ? 'py-1.5' : 'py-1'} text-xs select-text ${
        embedded ? 'flex-1 min-h-0 flex flex-col overflow-hidden border-0' : 'shrink-0'
      }`}
    >
      <div className={`flex items-center gap-2 flex-wrap shrink-0 ${expanded ? 'mb-1.5' : ''}`}>
        {!embedded && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 text-left hover:text-[var(--cb-accent)] transition-colors"
            title={expanded ? '收起投料与计量明细（保持单行摘要条）' : '展开逐物质计量比/当量/收率编辑明细'}
          >
            {expanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--cb-ink-muted)]" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5 text-[var(--cb-ink-muted)]" />
            )}
            <Calculator className="w-3.5 h-3.5 text-[var(--cb-accent)]" />
            <span className="font-semibold text-[var(--cb-ink)]">实验计算</span>
            <span className="cb-stoich-chip px-1.5 py-0.5 rounded font-mono text-[calc(0.625rem*var(--cb-text-scale))] font-medium leading-none">
              {doc.edges.length} 步
            </span>
          </button>
        )}
        {greenMetrics && (
          <div
            className={`${embedded ? '' : 'ml-auto'} flex items-center gap-1.5 flex-wrap font-mono text-[calc(0.625rem*var(--cb-text-scale))]`}
            title={greenMetrics.summaryNote}
          >
            <span
              className={`px-1.5 py-0.5 rounded font-semibold ${
                greenMetrics.grade === 'A+' || greenMetrics.grade === 'A'
                  ? 'cb-pill-success'
                  : greenMetrics.grade === 'B'
                    ? 'cb-pill-warn'
                    : 'cb-tone-danger border'
              }`}
            >
              绿色评级 {greenMetrics.grade}
            </span>
            {greenMetrics.independentRouteCount > 1 && (
              <span className="cb-stoich-chip px-1.5 py-0.5 rounded font-medium">
                当前链路 · {greenMetrics.stepCount} 步
              </span>
            )}
            <span className="cb-stoich-chip px-1.5 py-0.5 rounded font-medium">
              {greenMetrics.stepCount > 1 ? '链路收率' : '单步收率'} {greenMetrics.overallYieldPct}%
            </span>
            <span className="cb-stoich-chip px-1.5 py-0.5 rounded font-medium">
              AE {greenMetrics.atomEconomyPct}%
            </span>
            {expanded && (
              <span className="cb-stoich-chip px-1.5 py-0.5">
                RME {greenMetrics.rmePct}% · PMI {greenMetrics.pmi} · E={greenMetrics.eFactor}
              </span>
            )}
            {expanded && doc.edges.length > 1 && !wrapSteps && (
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
            {sopCard && (
              <button
                type="button"
                onClick={toggleSop}
                className={`inline-flex items-center gap-1 px-2 py-0.5 font-sans font-medium ${
                  effectiveShowSop ? 'cb-seg-active' : 'cb-btn-crisp'
                }`}
                title="展开/收起实验室工艺操作卡片 (投料顺序、控温气氛、尾气吸收与淬灭方案)"
              >
                SOP 实操卡
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowMacroLabModal(true, null)}
              className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-0.5 font-sans font-medium"
              title="打开宏观实验过程模拟器（7 种装置 · 动力学/产气/温升/后处理）"
            >
              <FlaskConical className="w-3 h-3 text-amber-400" />
              {locale === 'en' ? 'Macro Lab' : '宏观实验'}
            </button>
            <button
              type="button"
              onClick={() => openWorkbenchModal('stoich')}
              className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-0.5 font-sans font-medium"
              title="打开全路线实战称量配料与投料克重/体积计算表"
            >
              <Scale className="w-3 h-3 text-[var(--cb-accent)]" />
              称量配料单
            </button>
            <div className="relative font-sans" ref={elnMenuRef}>
              <button
                type="button"
                onClick={() => setShowElnMenu((v) => !v)}
                className="cb-btn-primary inline-flex items-center gap-1 px-2 py-0.5 font-semibold"
                title="一键导出带液体加样体积 (mL/μL)、GHS 危险卡与绿色指标的 ELN 实验记录单"
              >
                <FileSpreadsheet className="w-3 h-3" />
                {elnFeedback ?? '导出实验单'}
                <ChevronDown className="w-3 h-3" />
              </button>
              {showElnMenu && (
                <div
                  className={`cb-bauhaus-card absolute ${
                    embedded ? (isNarrow ? 'left-0 top-full mt-1' : 'right-0 top-full mt-1') : 'right-0 bottom-full mb-1'
                  } z-50 w-52 py-1 text-xs text-[var(--cb-ink)] bg-[var(--cb-surface)]`}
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
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--cb-surface-alt)]"
                  >
                    复制 ELN Markdown 实验单
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowElnMenu(false);
                      void saveTextFile('carbene_eln_report.md', 'ELN 实验记录单 (.md)', ['md'], generateElnMarkdown(doc));
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--cb-surface-alt)]"
                  >
                    导出 Markdown 记录 (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowElnMenu(false);
                      void saveTextFile('carbene_eln_printable.html', '可打印实验报告 (.html / PDF)', ['html'], generateElnPrintableHtml(doc));
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--cb-surface-alt)] text-[var(--cb-accent)] font-medium"
                  >
                    导出打印版实验单 (.html/PDF)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowElnMenu(false);
                      void saveTextFile('carbene_stoichiometry.csv', 'Excel 投料表 (.csv)', ['csv'], generateElnStoichCsv(doc));
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--cb-surface-alt)]"
                  >
                    导出 Excel 投料表 (.csv)
                  </button>
                </div>
              )}
            </div>
            {!embedded && (
              <>
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-0.5 font-sans font-medium"
                  title={expanded ? '收起投料明细' : '展开投料明细'}
                >
                  {expanded ? '收起明细' : '展开明细'}
                </button>
                <button
                  type="button"
                  onClick={toggleStoichBar}
                  className="cb-btn-ghost p-0.5 text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]"
                  title="隐藏实验计算条（可从顶部「组件」菜单重新开启）"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {expanded && (
      <div
        ref={stepsScrollRef}
        className={
          isNarrow
            ? 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col items-stretch gap-2 pr-0.5 pb-1'
            : wrapSteps
              ? 'flex-1 min-h-0 overflow-y-auto flex flex-wrap content-start items-stretch gap-2 pr-1 pb-1'
              : 'flex-1 min-h-0 flex flex-nowrap items-center gap-2 overflow-x-auto pb-1'
        }
      >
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
              className={`cb-stoich-step shrink-0 ${
                isNarrow ? 'px-2 py-2 flex flex-col items-stretch gap-1.5 min-w-0 overflow-x-hidden' : 'px-3 py-2 flex items-center gap-2.5'
              } transition-colors ${
                dragEdgeIdx === idx ? 'cb-stoich-step-drag' : ''
              }`}
            >
              {/* 步骤标签与配平按钮 */}
              <div
                className={
                  isNarrow
                    ? 'flex items-center justify-between gap-1.5 pb-1 border-b border-[color:var(--cb-border)]'
                    : 'flex flex-col items-center gap-1 self-stretch justify-between pr-1 border-r border-[color:var(--cb-border)]'
                }
              >
                <div
                  className="cb-stoich-chip inline-flex items-center gap-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-mono px-1.5 py-0.5 cursor-grab active:cursor-grabbing"
                  title="拖动调整步骤顺序"
                >
                  <GripVertical className="w-2.5 h-2.5 opacity-70" />
                  <span>Step {idx + 1}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void autoBalanceEdge(edge.id)}
                  className="cb-btn-secondary inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))]"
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
                  const isAllEquimolar =
                    edge.reactants.length > 1 &&
                    edge.reactants.every((item) => Math.abs((item.equiv ?? 1) - 1) < 0.02);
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
                      className={`cb-stoich-row text-[calc(0.6875rem*var(--cb-text-scale))] font-mono ${isNarrow ? 'flex flex-col gap-1 min-w-0 px-1.5 py-1' : 'flex items-center gap-1.5 px-1.5 py-0.5'}`}
                    >
                      {isNarrow ? (
                        <>
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="cursor-grab text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)] shrink-0" title="拖动调整反应物顺序"><GripVertical className="w-3 h-3" /></span>
                            <button type="button" onClick={() => selectNode(r.node_id)} className="flex-1 min-w-0 truncate text-left font-sans font-medium text-[var(--cb-ink)] hover:text-[var(--cb-accent)]" title={rNode?.title || r.node_id}>{rNode?.title || r.node_id}</button>
                            <button type="button" onClick={() => void updateEdgeStoichEntry(edge.id, 'reactants', r.node_id, { is_limiting: true })} className={`shrink-0 whitespace-nowrap px-1 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] ${isAllEquimolar ? 'cb-stoich-chip' : r.is_limiting ? 'cb-pill-warn' : 'cb-btn-secondary'}`} title={isAllEquimolar ? '各反应物恰好等当量 (1:1)，点击可手动指定限量试剂' : '点击设为限量试剂'}>
                              {isAllEquimolar ? '等当量' : r.is_limiting ? '限量' : r.equiv === 1 ? '足量' : `${r.equiv.toFixed(2)}eq`}
                            </button>
                          </div>
                          <div className="flex items-center gap-1 min-w-0 flex-wrap">
                            <input type="number" step="any" min="0.01" value={r.coeff} title="化学计量系数" onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v) && v > 0) void updateEdgeStoichEntry(edge.id, 'reactants', r.node_id, { coeff: v }); }} className="w-10 px-1 py-0.5 text-center" />
                            <span className="text-[var(--cb-ink-muted)]">×</span>
                            {isUpstreamDerived ? (
                              <span className="text-[var(--cb-ink-muted)]">承接 {r.mass_g?.toFixed(2) ?? '—'}g</span>
                            ) : (
                              <label className="inline-flex items-center gap-0.5 text-[var(--cb-ink-muted)]">
                                <input type="number" step="any" min="0.01" value={unitMass === 'mg' ? Math.round(((r.mass_g ?? 1) * 1000) * 100) / 100 : (r.mass_g ?? 1)} onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v) && v > 0) void updateEdgeStoichEntry(edge.id, 'reactants', r.node_id, { mass_g: unitMass === 'mg' ? v / 1000 : v }); }} className="w-14 px-1 py-0.5" />
                                {unitMass}
                              </label>
                            )}
                            <span className="ml-auto whitespace-nowrap text-[var(--cb-ink-muted)]">{formatAmount(r.moles_mmol)}</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="cursor-grab text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]" title="拖动调整反应物顺序"><GripVertical className="w-3 h-3" /></span>
                          <input type="number" step="any" min="0.01" value={r.coeff} title="化学计量系数" onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v) && v > 0) void updateEdgeStoichEntry(edge.id, 'reactants', r.node_id, { coeff: v }); }} className="w-10 px-1 py-0.5 text-center" />
                          <span className="text-[var(--cb-ink-muted)]">×</span>
                          <button type="button" onClick={() => selectNode(r.node_id)} className="text-left font-sans font-medium text-[var(--cb-ink)] hover:text-[var(--cb-accent)] truncate max-w-[110px]" title={rNode?.title || r.node_id}>{rNode?.title || r.node_id}</button>
                          <button type="button" onClick={() => void updateEdgeStoichEntry(edge.id, 'reactants', r.node_id, { is_limiting: true })} className={`shrink-0 whitespace-nowrap px-1 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] ${isAllEquimolar ? 'cb-stoich-chip' : r.is_limiting ? 'cb-pill-warn' : 'cb-btn-secondary'}`} title={isAllEquimolar ? '各反应物恰好等当量 (1:1)，点击可手动指定限量试剂' : '点击设为限量试剂'}>
                            {isAllEquimolar ? '等当量' : r.is_limiting ? '限量' : r.equiv === 1 ? '足量' : `${r.equiv.toFixed(2)}eq`}
                          </button>
                          {isUpstreamDerived ? (
                            <span className="text-[var(--cb-ink-muted)]">承接 {r.mass_g?.toFixed(2) ?? '—'}g</span>
                          ) : (
                            <label className="inline-flex items-center gap-0.5 text-[var(--cb-ink-muted)]">
                              <input type="number" step="any" min="0.01" value={unitMass === 'mg' ? Math.round(((r.mass_g ?? 1) * 1000) * 100) / 100 : (r.mass_g ?? 1)} onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v) && v > 0) void updateEdgeStoichEntry(edge.id, 'reactants', r.node_id, { mass_g: unitMass === 'mg' ? v / 1000 : v }); }} className="w-14 px-1 py-0.5" />
                              {unitMass}
                            </label>
                          )}
                          <span className="text-[var(--cb-ink-muted)]">{formatAmount(r.moles_mmol)}</span>
                          {rNode && <span className="text-[var(--cb-ink-muted)] hidden xl:inline">({formatDisplayFormulaSubscript(rNode.graph)})</span>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 收率调节 */}
              <div className="flex flex-col items-center px-1">
                <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] truncate max-w-[116px]">
                  {formatCatalystDisplayName(edge.reagents_text)}
                  {(edge.catalysts?.length ?? 0) > 0 && !/cat\./i.test(edge.reagents_text || '') ? ' (cat.)' : ''}
                </span>
                <ArrowRight className="w-4 h-4 text-[var(--cb-ink-muted)] my-0.5" />
                <label className="inline-flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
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
                    className="w-11 px-1 py-0.5 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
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
                      className={`cb-stoich-row text-[calc(0.6875rem*var(--cb-text-scale))] font-mono ${isNarrow ? 'flex flex-col gap-1 min-w-0 px-1.5 py-1' : 'flex items-center gap-1.5 px-1.5 py-0.5'}`}
                    >
                      {isNarrow ? (
                        <>
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="cursor-grab text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)] shrink-0" title="拖动调整产物顺序"><GripVertical className="w-3 h-3" /></span>
                            <button type="button" onClick={() => selectNode(p.node_id)} className="flex-1 min-w-0 truncate text-left font-sans font-medium text-[var(--cb-ink)] hover:text-[var(--cb-accent)]" title={pNode?.title || p.node_id}>{pNode?.title || p.node_id}</button>
                            {pNode && <span className="shrink-0 whitespace-nowrap text-[var(--cb-ink-muted)]">{formatDisplayFormulaSubscript(pNode.graph)}</span>}
                          </div>
                          <div className="flex items-center gap-1 min-w-0">
                            <input type="number" step="any" min="0.01" value={p.coeff} title="产物化学计量系数" onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v) && v > 0) void updateEdgeStoichEntry(edge.id, 'products', p.node_id, { coeff: v }); }} className="w-10 px-1 py-0.5 text-center" />
                            <span className="text-[var(--cb-ink-muted)]">×</span>
                            <span className="text-[var(--cb-ink)] font-semibold whitespace-nowrap">{formatMass(p.mass_g)}</span>
                            <span className="ml-auto whitespace-nowrap text-[var(--cb-ink-muted)]">{formatAmount(p.moles_mmol)}</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="cursor-grab text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]" title="拖动调整产物顺序"><GripVertical className="w-3 h-3" /></span>
                          <input type="number" step="any" min="0.01" value={p.coeff} title="产物化学计量系数" onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v) && v > 0) void updateEdgeStoichEntry(edge.id, 'products', p.node_id, { coeff: v }); }} className="w-10 px-1 py-0.5 text-center" />
                          <span className="text-[var(--cb-ink-muted)]">×</span>
                          <button type="button" onClick={() => selectNode(p.node_id)} className="text-left font-sans font-medium text-[var(--cb-ink)] hover:text-[var(--cb-accent)] truncate max-w-[110px]" title={pNode?.title || p.node_id}>{pNode?.title || p.node_id}</button>
                          <span className="text-[var(--cb-ink)] font-semibold">{formatMass(p.mass_g)}</span>
                          <span className="text-[var(--cb-ink-muted)]">{formatAmount(p.moles_mmol)}</span>
                          {pNode && <span className="text-[var(--cb-ink-muted)] hidden xl:inline">({formatDisplayFormulaSubscript(pNode.graph)})</span>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {effectiveShowSop && sopCard && (
          <div className={`${isNarrow ? 'w-full' : 'flex-1 min-w-[260px]'} rounded-lg border border-[color:var(--cb-border)] bg-[var(--cb-surface)] px-2.5 py-2 text-[calc(0.6875rem*var(--cb-text-scale))] space-y-1.5 min-w-0`}>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-semibold text-[var(--cb-ink)]">实验室工艺操作要点 (SOP)</span>
              <button type="button" onClick={toggleSop} className="text-[10px] text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]">收起</button>
            </div>
            {sopCard.ehsAlerts.length > 0 && (
              <div className="px-1.5 py-1 rounded cb-tone-danger border font-medium text-[calc(0.625rem*var(--cb-text-scale))] break-words">EHS 警示：{sopCard.ehsAlerts.join(' · ')}</div>
            )}
            <div className={`grid ${isNarrow ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-3'} gap-1.5 text-[var(--cb-ink-muted)] leading-relaxed`}>
              <div className="rounded border border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] px-2 py-1.5 break-words"><div className="font-semibold text-[var(--cb-ink)] mb-0.5">1. 投料顺序与滴加控制</div><div>{sopCard.chargingOrder}</div></div>
              <div className="rounded border border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] px-2 py-1.5 break-words"><div className="font-semibold text-[var(--cb-ink)] mb-0.5">2. 控温 / 回流 / 气氛要求</div><div>{sopCard.tempAtmosphere}</div></div>
              <div className="rounded border border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] px-2 py-1.5 break-words"><div className="font-semibold text-[var(--cb-ink)] mb-0.5">3. 尾气吸收与淬灭方案</div><div>{sopCard.quenchAndScrubber}</div></div>
            </div>
            {greenMetrics?.summaryNote && <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] leading-relaxed border-t border-[color:var(--cb-border)] pt-1 break-words">{greenMetrics.summaryNote}</div>}
          </div>
        )}
      </div>
      )}
    </section>
  );
};
