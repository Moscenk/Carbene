import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, GitFork, Loader2, Play, PlusCircle, Replace, Sparkles, X } from 'lucide-react';
import { MoleculeSvg, computeViewBoxRenderScale } from '../editor2d/MoleculeSvg';
import {
  createConstitutionalIsomerSession,
  type ConstitutionalIsomerEntry,
  type ConstitutionalIsomerSession,
} from '../kernel/constitutionalIsomers';
import {
  canonicalTopologyHash,
  enumerateResonanceStructures,
  enumerateStereoisomers,
  enumerateTautomers,
} from '../kernel/isomerAndMechanismLab';
import { parseMolfileV2000 } from '../kernel/kernelBridge';
import { computeSummary } from '../kernel/localKernel';
import { formatDisplayFormulaSubscript } from '../kernel/physicalStateEngine';
import type { ChemGraph } from '../kernel/types';
import { smilesTo2DMolfileWorker } from '../services/oclWorkerClient';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

interface VerifiedConstitutionalCard {
  entry: ConstitutionalIsomerEntry;
  graph: ChemGraph;
  formula: string;
  hash: string;
  isCurrent: boolean;
}

function computeGraphBox(graph: ChemGraph): string {
  if (graph.atoms.length === 0) return '-50 -50 100 100';
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const a of graph.atoms) {
    const [x, y] = a.pos_2d;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const pad = 42;
  const w = Math.max(90, maxX - minX + pad * 2);
  const h = Math.max(80, maxY - minY + pad * 2);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
}

export const IsomerExplorerModal: React.FC = () => {
  const showIsomerModal = useWorkspaceStore((s) => s.showIsomerModal);
  const setShowIsomerModal = useWorkspaceStore((s) => s.setShowIsomerModal);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const inspectedIntermediate = useWorkspaceStore((s) => s.inspectedIntermediate);
  const importGraphAsNewNode = useWorkspaceStore((s) => s.importGraphAsNewNode);
  const replaceNodeGraph = useWorkspaceStore((s) => s.replaceNodeGraph);
  const isomerBatchSize = useWorkspaceStore((s) => s.isomerBatchSize);

  const [tab, setTab] = useState<'stereo' | 'tautomer' | 'resonance' | 'constitutional'>('stereo');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [constCards, setConstCards] = useState<VerifiedConstitutionalCard[]>([]);
  const [constLoading, setConstLoading] = useState(false);
  const [constLoadingMore, setConstLoadingMore] = useState(false);
  const [constExhausted, setConstExhausted] = useState(false);
  const [constSource, setConstSource] = useState<'curated-table' | 'general-enumerator' | 'mixed' | 'unsupported'>('general-enumerator');
  const [constNote, setConstNote] = useState('');
  const sessionRef = useRef<ConstitutionalIsomerSession | null>(null);
  const seenHashesRef = useRef<Set<string>>(new Set());
  const activeRunIdRef = useRef(0);

  useEffect(() => {
    if (!showIsomerModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowIsomerModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showIsomerModal, setShowIsomerModal]);

  const canvasActiveNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
  const activeNode = inspectedIntermediate
    ? {
        id: inspectedIntermediate.id,
        title: inspectedIntermediate.title,
        iupac_en: inspectedIntermediate.iupacEn,
        graph: inspectedIntermediate.graph,
        x: 0,
        y: 0,
        notes: '',
      }
    : canvasActiveNode;
  const isIntermediate = Boolean(inspectedIntermediate);

  const currentSummary = useMemo(
    () => (activeNode ? computeSummary(activeNode.graph) : null),
    [activeNode]
  );
  const currentHash = useMemo(
    () => (activeNode ? canonicalTopologyHash(activeNode.graph) : ''),
    [activeNode]
  );

  const runConstitutionalBatch = useCallback(
    async (isFirst: boolean) => {
      const formula = currentSummary?.formula;
      if (!formula) return;
      const runId = ++activeRunIdRef.current;

      if (isFirst) {
        sessionRef.current = createConstitutionalIsomerSession(formula);
        seenHashesRef.current = new Set();
        setConstCards([]);
        setConstExhausted(false);
        setConstLoading(true);
      } else {
        if (!sessionRef.current || sessionRef.current.isExhausted()) return;
        setConstLoadingMore(true);
      }

      const session = sessionRef.current;
      if (!session) return;

      const batch = await session.nextBatchAsync(isomerBatchSize);
      if (runId !== activeRunIdRef.current) return;

      setConstSource(batch.source);
      setConstExhausted(batch.exhausted);
      setConstNote(batch.noteZh);

      const newCards: VerifiedConstitutionalCard[] = [];
      const CHUNK = 6;
      for (let i = 0; i < batch.entries.length; i += CHUNK) {
        if (runId !== activeRunIdRef.current) return;
        const slice = batch.entries.slice(i, i + CHUNK);
        const results = await Promise.all(
          slice.map(async (entry) => {
            try {
              const mol2d = await smilesTo2DMolfileWorker(entry.smiles);
              const [, graph] = await parseMolfileV2000(mol2d, entry.nameZh);
              const sum = computeSummary(graph);
              if (sum.formula !== formula) return null;
              const hash = canonicalTopologyHash(graph);
              return { entry, graph, formula: sum.formula, hash, isCurrent: hash === currentHash };
            } catch {
              return null;
            }
          })
        );
        if (runId !== activeRunIdRef.current) return;
        for (const card of results) {
          if (!card || seenHashesRef.current.has(card.hash)) continue;
          seenHashesRef.current.add(card.hash);
          newCards.push(card);
        }
      }

      if (runId !== activeRunIdRef.current) return;
      setConstCards((prev) => (isFirst ? newCards : [...prev, ...newCards]));
      setConstLoading(false);
      setConstLoadingMore(false);
    },
    [currentSummary?.formula, currentHash, isomerBatchSize]
  );

  useEffect(() => {
    if (!showIsomerModal || tab !== 'constitutional' || !currentSummary?.formula) {
      return;
    }
    void runConstitutionalBatch(true);
    return () => {
      activeRunIdRef.current++;
    };
  }, [showIsomerModal, tab, currentSummary?.formula, runConstitutionalBatch]);

  const stereoisomers = useMemo(
    () => (activeNode ? enumerateStereoisomers(activeNode.graph) : []),
    [activeNode]
  );
  const tautomers = useMemo(
    () => (activeNode ? enumerateTautomers(activeNode.graph) : []),
    [activeNode]
  );
  const resonanceForms = useMemo(
    () => (activeNode ? enumerateResonanceStructures(activeNode.graph) : []),
    [activeNode]
  );

  if (!showIsomerModal) return null;

  const handleApplyReplace = (graph: ChemGraph, title: string) => {
    if (!activeNode) return;
    replaceNodeGraph(activeNode.id, graph, title);
    setFeedback(`已替换当前节点为「${title}」`);
  };

  const handleAddNew = async (graph: ChemGraph, title: string) => {
    await importGraphAsNewNode(title, graph, 'IsomerExplorer');
    setFeedback(`已将「${title}」作为新节点加入画布`);
  };

  return (
    <div
      data-modal-overlay="true"
      className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
      onClick={() => setShowIsomerModal(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <GitFork className="w-5 h-5 cb-text-kinetics shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                异构与共振
              </h2>
              <p className="text-xs text-slate-400">
                当前分子：<span className="text-slate-200 font-medium">{activeNode?.title ?? '未选中节点'}</span>
                {isIntermediate && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded cb-bg-warn-soft cb-text-warn text-[calc(0.625rem*var(--cb-text-scale))]">
                    中间体
                  </span>
                )}
                {activeNode && (
                  <span className="ml-2 font-mono cb-text-accent">
                    {formatDisplayFormulaSubscript(activeNode.graph)}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab('stereo')}
                className={`px-3 py-1 rounded-md font-medium ${
                  tab === 'stereo' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                立体异构 ({stereoisomers.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('tautomer')}
                className={`px-3 py-1 rounded-md font-medium ${
                  tab === 'tautomer' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                互变异构 ({tautomers.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('resonance')}
                className={`px-3 py-1 rounded-md font-medium ${
                  tab === 'resonance' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                共振极限式 ({resonanceForms.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('constitutional')}
                className={`px-3 py-1 rounded-md font-medium ${
                  tab === 'constitutional' ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                构造异构{constCards.length > 0 ? ` (${constCards.length}${constExhausted ? '' : '+'})` : ''}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowIsomerModal(false)}
              className="cb-btn-secondary p-1.5 rounded-lg"
              aria-label="关闭异构体展开器"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {feedback && (
            <div className="cb-pill-success px-3 py-2 rounded-lg text-xs flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {!activeNode ? (
            <div className="py-12 text-center text-xs text-slate-400">
              请先在画布选中或添加一个有机分子，再展开其立体异构体、互变异构体或共振极限式。
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {tab === 'stereo' &&
                stereoisomers.map((item) => {
                  const sum = computeSummary(item.graph);
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex flex-col gap-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100 truncate">{item.label}</span>
                        <span className="cb-pill-ai px-1.5 py-0.5 rounded font-mono shrink-0">
                          ΔE +{item.relEnergyKj} kJ
                        </span>
                      </div>
                      <div className="text-[calc(0.6875rem*var(--cb-text-scale))] cb-text-accent">
                        {item.relationshipZh} · {item.descriptorsText}
                      </div>
                      <div className="h-36 rounded-lg bg-slate-900 border border-slate-800 overflow-hidden">
                        {(() => {
                          const vb = computeGraphBox(item.graph);
                          return (
                            <svg viewBox={vb} className="w-full h-full">
                              <MoleculeSvg
                                graph={item.graph}
                                renderScale={computeViewBoxRenderScale(vb, 220, 144)}
                                forceExpandSuperatoms
                                showLonePairs={false}
                              />
                            </svg>
                          );
                        })()}
                      </div>
                      <div className="flex items-center justify-between gap-1.5 pt-1">
                        <span className="font-mono text-slate-400">{sum.formula}</span>
                        <div className="flex items-center gap-1.5">
                          {!isIntermediate && (
                            <button
                              type="button"
                              onClick={() => handleApplyReplace(item.graph, `${activeNode.title} (${item.descriptorsText})`)}
                              className="cb-btn-secondary px-2 py-1 rounded inline-flex items-center gap-1"
                            >
                              <Replace className="w-3 h-3" />
                              替换当前
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleAddNew(item.graph, `${activeNode.title} (${item.descriptorsText})`)}
                            className="cb-pill-accent px-2 py-1 rounded inline-flex items-center gap-1"
                          >
                            <PlusCircle className="w-3 h-3" />
                            新增节点
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

              {tab === 'tautomer' &&
                tautomers.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex flex-col gap-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100 truncate">{item.titleZh}</span>
                      <span className="cb-pill-success px-1.5 py-0.5 rounded font-mono shrink-0">
                        {item.boltzmannPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                      {item.ruleZh} · ΔG_taut = {item.deltaGKj >= 0 ? '+' : ''}{item.deltaGKj} kJ/mol
                    </div>
                    <div className="h-36 rounded-lg bg-slate-900 border border-slate-800 overflow-hidden">
                      {(() => {
                        const vb = computeGraphBox(item.graph);
                        return (
                          <svg viewBox={vb} className="w-full h-full">
                            <MoleculeSvg
                              graph={item.graph}
                              renderScale={computeViewBoxRenderScale(vb, 220, 144)}
                              forceExpandSuperatoms
                              showLonePairs
                            />
                          </svg>
                        );
                      })()}
                    </div>
                    <div className="flex items-center justify-between gap-1.5 pt-1">
                      <span className="font-mono text-slate-400">{item.formula}</span>
                      <div className="flex items-center gap-1.5">
                        {!isIntermediate && (
                          <button
                            type="button"
                            onClick={() => handleApplyReplace(item.graph, `${activeNode.title} · ${item.titleZh}`)}
                            className="cb-btn-secondary px-2 py-1 rounded inline-flex items-center gap-1"
                          >
                            <Replace className="w-3 h-3" />
                            替换当前
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleAddNew(item.graph, `${activeNode.title} · ${item.titleZh}`)}
                          className="cb-pill-accent px-2 py-1 rounded inline-flex items-center gap-1"
                        >
                          <PlusCircle className="w-3 h-3" />
                          新增节点
                        </button>
                      </div>
                    </div>
                  </div>
                ))}

              {tab === 'resonance' &&
                resonanceForms.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex flex-col gap-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100 truncate">{item.titleZh}</span>
                      <span className="cb-pill-accent px-1.5 py-0.5 rounded font-mono shrink-0">
                        权重 {item.weightPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                      {item.octetComplete ? '八隅体完整' : '缺电子电荷分离'} · {item.noteZh}
                    </div>
                    <div className="h-36 rounded-lg bg-slate-900 border border-slate-800 overflow-hidden">
                      {(() => {
                        const vb = computeGraphBox(item.graph);
                        return (
                          <svg viewBox={vb} className="w-full h-full">
                            <MoleculeSvg
                              graph={item.graph}
                              renderScale={computeViewBoxRenderScale(vb, 220, 144)}
                              forceExpandSuperatoms
                              showLonePairs
                            />
                          </svg>
                        );
                      })()}
                    </div>
                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleAddNew(item.graph, `${activeNode.title} (${item.titleZh})`)}
                        className="cb-pill-accent px-2 py-1 rounded inline-flex items-center gap-1"
                      >
                        <PlusCircle className="w-3 h-3" />
                        保存此共振式到画布
                      </button>
                    </div>
                  </div>
                ))}

              {tab === 'constitutional' && (
                <>
                  <div className="col-span-full rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="cb-pill-accent px-2 py-0.5 rounded font-medium">
                        {constSource === 'curated-table'
                          ? '精编异构表'
                          : constSource === 'mixed'
                            ? '精编 + 图论实时枚举'
                            : constSource === 'general-enumerator'
                              ? '图论实时枚举'
                              : '暂不支持'}
                      </span>
                      <span className="text-slate-300">
                        {constNote || '按中性闭壳层价态自动枚举唯一构造异构体'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                      <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                        每批 {isomerBatchSize} 个
                      </span>
                      {!constLoading && constCards.length > 0 && (
                        <span className="inline-flex items-center gap-1 cb-text-success">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          已校验 {constCards.length} 种
                        </span>
                      )}
                    </div>
                  </div>

                  {constLoading ? (
                    <div className="col-span-full py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin cb-text-accent" />
                      正在分批枚举并生成 2D 结构与拓扑哈希校验（每批 {isomerBatchSize} 个）...
                    </div>
                  ) : constCards.length === 0 ? (
                    <div className="col-span-full py-10 text-center text-xs text-slate-400">
                      {constNote || '当前分子式暂无可枚举的构造异构体。'}
                    </div>
                  ) : (
                    <>
                      {constCards.map((card) => (
                        <div
                          key={card.hash}
                          className={`rounded-xl bg-slate-950 border p-3 flex flex-col gap-2 text-xs ${
                            card.isCurrent ? 'cb-border-success-soft' : 'border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-100 truncate">{card.entry.nameZh}</span>
                            {card.isCurrent ? (
                              <span className="cb-pill-success px-1.5 py-0.5 rounded shrink-0">当前结构</span>
                            ) : (
                              <span className="cb-pill-ai px-1.5 py-0.5 rounded shrink-0 truncate max-w-[9rem]">
                                {card.entry.categoryZh}
                              </span>
                            )}
                          </div>
                          <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 truncate">
                            {card.entry.noteZh || card.entry.categoryZh}
                          </div>
                          <div className="h-36 rounded-lg bg-slate-900 border border-slate-800 overflow-hidden">
                            {(() => {
                              const vb = computeGraphBox(card.graph);
                              return (
                                <svg viewBox={vb} className="w-full h-full">
                                  <MoleculeSvg
                                    graph={card.graph}
                                    renderScale={computeViewBoxRenderScale(vb, 220, 144)}
                                    forceExpandSuperatoms
                                    showLonePairs={false}
                                  />
                                </svg>
                              );
                            })()}
                          </div>
                          <div className="flex items-center justify-between gap-1.5 pt-1">
                            <span className="font-mono text-slate-400 truncate" title={card.entry.smiles}>
                              {card.formula} · {card.entry.smiles}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {!isIntermediate && !card.isCurrent && (
                                <button
                                  type="button"
                                  onClick={() => handleApplyReplace(card.graph, card.entry.nameZh)}
                                  className="cb-btn-secondary px-2 py-1 rounded inline-flex items-center gap-1"
                                >
                                  <Replace className="w-3 h-3" />
                                  替换当前
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleAddNew(card.graph, card.entry.nameZh)}
                                className="cb-pill-accent px-2 py-1 rounded inline-flex items-center gap-1"
                              >
                                <PlusCircle className="w-3 h-3" />
                                新增节点
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}

                      <div className="col-span-full pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 text-xs">
                        {!constExhausted ? (
                          <>
                            <span className="text-slate-400">
                              可在「设置 → 计算 → 构造异构体枚举设置」调整每批数量（50 / 100 / 200 个）
                            </span>
                            <button
                              type="button"
                              disabled={constLoadingMore}
                              onClick={() => void runConstitutionalBatch(false)}
                              className="cb-pill-accent px-3.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 font-medium disabled:opacity-60"
                            >
                              {constLoadingMore ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Play className="w-3.5 h-3.5" />
                              )}
                              {constLoadingMore ? '正在继续枚举...' : `继续枚举下一批 (+${isomerBatchSize})`}
                            </button>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 cb-text-success font-medium">
                            <CheckCircle2 className="w-4 h-4" />
                            已穷举全部 {constCards.length} 种唯一构造异构体
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
