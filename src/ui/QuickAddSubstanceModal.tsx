import React, { useEffect, useMemo, useState } from 'react';
import { Atom, Database, FlaskConical, Globe, Loader2, Plus, Search, Sparkles, X } from 'lucide-react';
import type { KbSqliteStats } from '../kernel/kernelBridge';
import {
  ensureExtendedSubstancesLoaded,
  getSqliteKbStats,
  searchLocalSubstances,
  searchSqliteSubstances,
  subscribeSubstancesLoaded,
  SUBSTANCE_CATEGORIES,
  type SubstanceCategory,
  type SubstanceEntryWithSource,
} from '../kernel/substanceEncyclopedia';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { parseSimpleIupacOffline } from '../kernel/iupacEngine';
import { useImeSearchQuery } from './useImeSearchQuery';

interface QuickAddSubstanceModalProps {
  onClose: () => void;
}

export const QuickAddSubstanceModal: React.FC<QuickAddSubstanceModalProps> = ({ onClose }) => {
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);

  const [category, setCategory] = useState<SubstanceCategory | 'all'>('all');
  const { query, inputProps: searchInputProps } = useImeSearchQuery('');
  const [pageSize, setPageSize] = useState(60);
  const [busy, setBusy] = useState(false);
  const [addedCount, setAddedCount] = useState(0);
  const [lastAddedLabel, setLastAddedLabel] = useState('');
  const [subRev, setSubRev] = useState(0);
  const [sqliteStats, setSqliteStats] = useState<KbSqliteStats | null>(null);
  const [sqliteList, setSqliteList] = useState<SubstanceEntryWithSource[]>([]);
  const [sqliteLoading, setSqliteLoading] = useState(false);
  const [expandedTier1Query, setExpandedTier1Query] = useState<string | null>(null);

  useEffect(() => {
    void ensureExtendedSubstancesLoaded().then(() => setSubRev((v) => v + 1));
    void getSqliteKbStats().then(setSqliteStats);
    return subscribeSubstancesLoaded(() => setSubRev((v) => v + 1));
  }, []);

  const totalLocalCount = useMemo(() => searchLocalSubstances('', 'all').length, [subRev]);
  const localList = useMemo(() => searchLocalSubstances(query, category), [query, category, subRev]);

  const qTrim = query.trim();
  const qLower = qTrim.toLowerCase();

  const hasExactTier0 = useMemo(
    () =>
      Boolean(
        qLower &&
          localList.some(
            (s) =>
              s.nameZh.toLowerCase() === qLower ||
              s.nameEn.toLowerCase() === qLower ||
              (s.cas && s.cas.toLowerCase() === qLower) ||
              s.aliases.some((a) => a.toLowerCase() === qLower)
          )
      ),
    [localList, qLower]
  );
  const hasStrongTier0Hit = !qTrim || hasExactTier0 || localList.length >= 10;
  const hasTier1Db = Boolean(sqliteStats?.exists && sqliteStats.tier1Count > 0);
  const shouldQueryTier1 =
    Boolean(sqliteStats?.exists && sqliteStats.totalCount > 0 && qTrim) &&
    (!hasStrongTier0Hit || expandedTier1Query === qTrim);

  useEffect(() => {
    if (!shouldQueryTier1) {
      setSqliteList([]);
      setSqliteLoading(false);
      return;
    }
    let cancelled = false;
    setSqliteLoading(true);
    const tierMode = hasTier1Db ? 'tier1_only' : 'tier0_first';
    const timer = setTimeout(() => {
      void searchSqliteSubstances(qTrim, category, 60, tierMode).then((rows) => {
        if (cancelled) return;
        setSqliteList(rows);
        setSqliteLoading(false);
      });
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shouldQueryTier1, qTrim, category, hasTier1Db]);

  useEffect(() => {
    setPageSize(60);
  }, [query, category]);

  const mergedOfflineList: SubstanceEntryWithSource[] = useMemo(() => {
    if (sqliteList.length === 0) return localList;
    const seenIds = new Set(localList.map((x) => x.id));
    const seenCas = new Set(
      localList.map((x) => x.cas.trim().toLowerCase()).filter((c) => c.length > 0)
    );
    const merged = [...localList];
    for (const row of sqliteList) {
      const casKey = row.cas.trim().toLowerCase();
      if (seenIds.has(row.id) || (casKey && seenCas.has(casKey))) continue;
      seenIds.add(row.id);
      if (casKey) seenCas.add(casKey);
      merged.push(row);
    }
    return merged;
  }, [localList, sqliteList]);

  const visibleKbItems = useMemo(
    () => mergedOfflineList.slice(0, pageSize),
    [mergedOfflineList, pageSize]
  );

  const offlineIupacHit = useMemo(() => {
    if (!qTrim || qTrim.length < 2) return null;
    return parseSimpleIupacOffline(qTrim);
  }, [qTrim]);

  const handleInsertSubstance = async (entry: SubstanceEntryWithSource) => {
    if (!entry.smiles) return;
    await insertTemplateSmiles(
      entry.nameZh,
      entry.smiles,
      `CAS ${entry.cas || '—'} | ${entry.formula} | MW ${entry.mw}\n用途：${entry.typicalUses}\n安全：${entry.safetyTips}`
    );
    setAddedCount((c) => c + 1);
    setLastAddedLabel(entry.nameZh);
  };

  const handleDirectResolve = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!qTrim) return;
    setBusy(true);
    try {
      await importByNameOrSmiles(qTrim);
      const st = useWorkspaceStore.getState();
      const latestNode = st.doc.nodes.find((n) => n.id === st.activeNodeId);
      setAddedCount((c) => c + 1);
      setLastAddedLabel(latestNode?.title || qTrim);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl h-[84vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FlaskConical className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="font-semibold text-sm text-slate-100 truncate">
              添加物质到画布
            </span>
            <span className="cb-pill-accent px-2 py-0.5 rounded font-mono text-[calc(0.6875rem*var(--cb-text-scale))] shrink-0">
              {hasTier1Db
                ? `核心精选 ${totalLocalCount.toLocaleString()} · 离线全库 ${sqliteStats!.tier1Count.toLocaleString()} · PubChem`
                : `核心精选 ${totalLocalCount.toLocaleString()} · PubChem`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                addBlankNode();
                onClose();
              }}
              className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded"
            >
              <Atom className="w-3.5 h-3.5 text-sky-400" />
              新建空白手绘节点
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 统一搜索与解析导入栏 */}
        <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-950/50 space-y-2">
          <form onSubmit={(e) => void handleDirectResolve(e)} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                {...searchInputProps}
                placeholder="搜索中文/英文名、CAS、SMILES，或 pep:/dna: 序列"
                className="w-full pl-8 pr-3 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={busy || !qTrim}
              className="cb-btn-primary inline-flex items-center gap-1 px-3 py-1.5 rounded-md font-semibold disabled:opacity-50 shrink-0"
              title="按 SMILES、IUPAC 名称、多肽/核酸序列或 PubChem 直接解析导入到画布"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
              {busy ? '解析中…' : '解析导入'}
            </button>
          </form>

          {/* 细分分类筛选栏 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCategory('all')}
              className={`px-2.5 py-1 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                category === 'all'
                  ? 'cb-btn-primary font-semibold'
                  : 'cb-btn-secondary'
              }`}
            >
              全部分类
            </button>
            {SUBSTANCE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                  category === cat
                    ? 'cb-btn-primary font-semibold'
                    : 'cb-btn-secondary'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <div className="space-y-3">
            {offlineIupacHit && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-200 truncate">
                    离线 IUPAC 逆向解析：{offlineIupacHit.name}
                  </div>
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-emerald-300 truncate">
                    SMILES: {offlineIupacHit.smiles}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void insertTemplateSmiles(
                      offlineIupacHit.name,
                      offlineIupacHit.smiles,
                      '离线中英文 IUPAC 系统名逆向解析生成'
                    ).then(() => {
                      setAddedCount((c) => c + 1);
                      setLastAddedLabel(offlineIupacHit.name);
                    });
                  }}
                  className="shrink-0 px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-200 text-xs font-medium"
                >
                  直接上画布
                </button>
              </div>
            )}
            {sqliteLoading && visibleKbItems.length === 0 && (
                <div className="py-6 flex items-center justify-center gap-2 text-slate-300">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                  <span>正在检索本地扩展物质库…</span>
                </div>
              )}

              {!sqliteLoading && visibleKbItems.length === 0 && (
                <div className="py-8 text-center space-y-2.5 text-slate-400">
                  <div>离线物质库未检索到「{qTrim}」。</div>
                  {qTrim && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDirectResolve()}
                      className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold disabled:opacity-50"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      联网查 PubChem / 直接按 SMILES 解析导入「{qTrim}」
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {visibleKbItems.map((entry) => {
                  const isTier1 = entry.source === 'sqlite' && (entry.tier ?? 1) > 0;
                  return (
                    <div
                      key={entry.id}
                      className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 hover:border-sky-500/50 transition-colors flex flex-col justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-semibold text-slate-100 truncate flex items-center gap-1">
                            <span
                              title={isTier1 ? '离线全库扩展词条' : '核心精选词条'}
                              className={`px-1 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] shrink-0 ${
                                isTier1 ? 'cb-pill-accent' : 'cb-pill-success'
                              }`}
                            >
                              {isTier1 ? '扩展' : '精选'}
                            </span>
                            <span className="truncate" title={entry.nameZh}>
                              {entry.nameZh}
                            </span>
                          </span>
                          <span className="cb-pill-accent font-mono text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded shrink-0">
                            {entry.formula || '—'}
                          </span>
                        </div>
                        <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 truncate mt-0.5" title={entry.nameEn}>
                          {entry.nameEn}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                          <span>{entry.cas ? `CAS ${entry.cas}` : 'CAS —'}</span>
                          <span>· MW {entry.mw > 0 ? entry.mw.toFixed(2) : '—'}</span>
                        </div>
                        {entry.ghsHazards.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {entry.ghsHazards.slice(0, 2).map((h) => (
                              <span
                                key={h}
                                className="cb-pill-danger px-1.5 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))]"
                              >
                                {h}
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 mt-1 line-clamp-1" title={entry.typicalUses}>
                          {entry.typicalUses}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                        <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500 truncate">{entry.category}</span>
                        <button
                          type="button"
                          onClick={() => void handleInsertSubstance(entry)}
                          className="cb-pill-accent inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium shrink-0"
                        >
                          <Plus className="w-3 h-3" />
                          加入画布
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {mergedOfflineList.length > visibleKbItems.length && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setPageSize((n) => n + 60)}
                    className="cb-btn-secondary px-3 py-1.5 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    加载更多（已显示 {visibleKbItems.length} / {mergedOfflineList.length.toLocaleString()} 条）
                  </button>
                </div>
              )}

            {hasStrongTier0Hit && qTrim && hasTier1Db && expandedTier1Query !== qTrim && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setExpandedTier1Query(qTrim)}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>
                    已优先命中核心精选库（{localList.length} 条）· 点击展开检索离线全库（+
                    {(sqliteStats?.tier1Count ?? 0).toLocaleString()} 条）
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-3 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
          <span className="inline-flex items-center gap-1.5 truncate">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            {addedCount > 0 ? (
              <span className="text-emerald-300 font-medium truncate">
                已加入画布 {addedCount} 个物质（最近：{lastAddedLabel}）
              </span>
            ) : (
              <span className="truncate">
                沙盒推荐组合：氯仿 + HO⁻、:CCl₂ + 顺-2-丁烯、:CH₂ + 顺-2-丁烯、BF₃ + :NH₃、[Co(NH₃)₅Cl]²⁺ + H₂O、Na + H₂O
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="cb-btn-secondary px-3 py-1 rounded shrink-0"
          >
            {addedCount > 0 ? `完成 (${addedCount})` : '完成'}
          </button>
        </div>
      </div>
    </div>
  );
};
