import React, { useEffect, useMemo, useState } from 'react';
import { Atom, Database, FlaskConical, Globe, Loader2, Plus, Search, Sparkles, Star, X } from 'lucide-react';
import type { KbSqliteStats } from '../kernel/kernelBridge';
import {
  ensureExtendedSubstancesLoaded,
  getSqliteKbStats,
  lookupPubChem,
  searchLocalSubstances,
  searchSqliteSubstances,
  subscribeSubstancesLoaded,
  SUBSTANCE_CATEGORIES,
  type SubstanceCategory,
  type SubstanceEntryWithSource,
} from '../kernel/substanceEncyclopedia';
import { favoriteSubstanceKey, useWorkspaceStore } from '../store/useWorkspaceStore';
import { parseSimpleIupacOffline } from '../kernel/iupacEngine';
import { lookupStructureByName } from '../services/lookupService';
import { smilesTo2DMolfileWorker } from '../services/oclWorkerClient';
import { useImeSearchQuery } from './useImeSearchQuery';

interface QuickAddSubstanceModalProps {
  onClose: () => void;
}

const ROWS_PER_PAGE = 20;

function computeResponsiveCols(width: number): number {
  if (width >= 1180) return 5; // 桌面默认 5×20
  if (width >= 900) return 4;  // 缩放/中屏缩为 4×20
  if (width >= 640) return 3;  // 平板/横屏 3×20
  return 2;                    // 手机竖屏默认 2×20
}

export const QuickAddSubstanceModal: React.FC<QuickAddSubstanceModalProps> = ({ onClose }) => {
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);
  const favoriteSubstances = useWorkspaceStore((s) => s.favoriteSubstances);
  const toggleFavoriteSubstance = useWorkspaceStore((s) => s.toggleFavoriteSubstance);

  const [category, setCategory] = useState<SubstanceCategory | 'all' | 'favorites'>('all');
  const { query, inputProps: searchInputProps } = useImeSearchQuery('');
  const [gridCols, setGridCols] = useState<number>(() =>
    typeof window !== 'undefined' ? computeResponsiveCols(window.innerWidth) : 5
  );
  const [pagesLoaded, setPagesLoaded] = useState(1);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineCandidates, setOnlineCandidates] = useState<SubstanceEntryWithSource[]>([]);
  const [onlineTriedQuery, setOnlineTriedQuery] = useState('');
  const [onlineNotice, setOnlineNotice] = useState('');
  const [addedCount, setAddedCount] = useState(0);
  const [lastAddedLabel, setLastAddedLabel] = useState('');
  const [subRev, setSubRev] = useState(0);
  const [sqliteStats, setSqliteStats] = useState<KbSqliteStats | null>(null);
  const [sqliteList, setSqliteList] = useState<SubstanceEntryWithSource[]>([]);
  const [sqliteLoading, setSqliteLoading] = useState(false);
  const [expandedTier1Query, setExpandedTier1Query] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setGridCols(computeResponsiveCols(window.innerWidth));
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    void ensureExtendedSubstancesLoaded().then(() => setSubRev((v) => v + 1));
    void getSqliteKbStats().then(setSqliteStats);
    return subscribeSubstancesLoaded(() => setSubRev((v) => v + 1));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const favoriteKeySet = useMemo(
    () => new Set(favoriteSubstances.map((f) => favoriteSubstanceKey(f))),
    [favoriteSubstances]
  );

  const totalLocalCount = useMemo(() => searchLocalSubstances('', 'all').length, [subRev]);
  const localList = useMemo<SubstanceEntryWithSource[]>(() => {
    if (category === 'favorites') {
      const q = query.trim().toLowerCase();
      return favoriteSubstances
        .filter((f) => {
          if (!q) return true;
          return (
            f.nameZh.toLowerCase().includes(q) ||
            (f.nameEn || '').toLowerCase().includes(q) ||
            (f.cas || '').toLowerCase().includes(q) ||
            (f.formula || '').toLowerCase().includes(q) ||
            f.smiles.toLowerCase().includes(q)
          );
        })
        .map((f) => ({
          id: f.id,
          nameZh: f.nameZh,
          nameEn: f.nameEn || f.nameZh,
          aliases: [],
          cas: f.cas || '',
          category: (f.category as SubstanceCategory) || '有机原料',
          formula: f.formula || '',
          mw: f.mw || 0,
          smiles: f.smiles,
          mpC: '—',
          bpC: '—',
          density: '—',
          solubility: '—',
          ghsHazards: [],
          safetyTips: '',
          typicalUses: '已收藏常用物质',
          source: 'custom' as const,
        }));
    }
    return searchLocalSubstances(query, category);
  }, [query, category, subRev, favoriteSubstances]);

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
  const isManualExpanded = Boolean(qTrim && expandedTier1Query === qTrim);
  const shouldQueryTier1 =
    category !== 'favorites' &&
    Boolean(sqliteStats?.exists && sqliteStats.totalCount > 0 && qTrim) &&
    (!hasStrongTier0Hit || isManualExpanded);

  useEffect(() => {
    if (!shouldQueryTier1) {
      setSqliteList([]);
      setSqliteLoading(false);
      return;
    }
    let cancelled = false;
    setSqliteLoading(true);
    const tierMode = hasTier1Db ? 'tier1_only' : 'tier0_first';
    const fetchLimit = Math.max(100, gridCols * ROWS_PER_PAGE);
    const timer = setTimeout(() => {
      void searchSqliteSubstances(qTrim, category, fetchLimit, tierMode).then((rows) => {
        if (cancelled) return;
        setSqliteList(rows);
        setSqliteLoading(false);
      });
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shouldQueryTier1, qTrim, category, hasTier1Db, gridCols]);

  useEffect(() => {
    setPagesLoaded(1);
    setOnlineCandidates([]);
    setOnlineTriedQuery('');
    setOnlineNotice('');
  }, [query, category]);

  const extraTier1Items: SubstanceEntryWithSource[] = useMemo(() => {
    if (sqliteList.length === 0) return [];
    const seenIds = new Set(localList.map((x) => x.id));
    const seenCas = new Set(
      localList.map((x) => x.cas.trim().toLowerCase()).filter((c) => c.length > 0)
    );
    const out: SubstanceEntryWithSource[] = [];
    for (const row of sqliteList) {
      const casKey = row.cas.trim().toLowerCase();
      if (seenIds.has(row.id) || (casKey && seenCas.has(casKey))) continue;
      seenIds.add(row.id);
      if (casKey) seenCas.add(casKey);
      out.push(row);
    }
    return out;
  }, [localList, sqliteList]);

  const mergedOfflineList: SubstanceEntryWithSource[] = useMemo(() => {
    if (extraTier1Items.length === 0) return localList;
    // 用户手动点击「展开检索离线全库」时，将扩展全库候选前置，避免被前 100 条核心精选遮挡
    if (isManualExpanded && localList.length > 0) {
      return [...extraTier1Items, ...localList];
    }
    return [...localList, ...extraTier1Items];
  }, [localList, extraTier1Items, isManualExpanded]);

  const pageSize = gridCols * ROWS_PER_PAGE * pagesLoaded;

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
      `CAS ${entry.cas || '—'} | ${entry.formula || '—'} | MW ${entry.mw > 0 ? entry.mw.toFixed(2) : '—'}\n用途：${entry.typicalUses}\n安全：${entry.safetyTips}`
    );
    setAddedCount((c) => c + 1);
    setLastAddedLabel(entry.nameZh);
  };

  /**
   * 进一步联网/结构解析检索：绝不静默加入画布，而是先展示候选卡片供用户核对后点击加入。
   */
  const handleOnlineSearchCandidates = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!qTrim) return;
    if (hasTier1Db && expandedTier1Query !== qTrim) {
      setExpandedTier1Query(qTrim);
    }
    setOnlineLoading(true);
    setOnlineNotice('');
    try {
      const found: SubstanceEntryWithSource[] = [];
      const seenSmiles = new Set<string>();
      const pushCand = (cand: SubstanceEntryWithSource) => {
        const key = (cand.smiles || '').trim();
        if (!key || seenSmiles.has(key)) return;
        seenSmiles.add(key);
        found.push(cand);
      };

      const pcHit = await lookupPubChem(qTrim);
      if (pcHit && pcHit.smiles) {
        pushCand(pcHit);
      }

      try {
        const res = await lookupStructureByName(qTrim);
        if (res?.smiles) {
          const srcLabel =
            res.source === 'opsin'
              ? 'OPSIN'
              : res.source === 'pubchem'
                ? 'PubChem'
                : res.source === 'sqlite-kb'
                  ? '离线全库'
                  : '本地词库';
          pushCand({
            id: `resolve-${res.source}-${encodeURIComponent(res.smiles)}`,
            nameZh: res.name || qTrim,
            nameEn: res.name || qTrim,
            aliases: [],
            cas: '',
            category: '有机原料',
            formula: '',
            mw: 0,
            smiles: res.smiles,
            mpC: '—',
            bpC: '—',
            density: '—',
            solubility: '—',
            ghsHazards: [],
            safetyTips: `${srcLabel} 解析候选，请核对结构后再加入画布。`,
            typicalUses: `${srcLabel} 名称/结构解析结果`,
            source: 'pubchem',
            dataSource: srcLabel,
          });
        }
      } catch {
        // 允许下方尝试直接按 SMILES 验证
      }

      if (found.length === 0 && !/[\u4e00-\u9fff]/.test(qTrim)) {
        try {
          const mol2d = await smilesTo2DMolfileWorker(qTrim);
          if (mol2d && mol2d.trim().length > 20) {
            pushCand({
              id: `smiles-direct-${encodeURIComponent(qTrim)}`,
              nameZh: qTrim,
              nameEn: 'SMILES Direct Parse',
              aliases: [],
              cas: '',
              category: '有机原料',
              formula: '',
              mw: 0,
              smiles: qTrim,
              mpC: '—',
              bpC: '—',
              density: '—',
              solubility: '—',
              ghsHazards: [],
              safetyTips: '直接按 SMILES 字符串解析，请核对价态与电荷。',
              typicalUses: '用户输入 SMILES 结构解析候选',
              source: 'pubchem',
              dataSource: 'SMILES',
            });
          }
        } catch {
          // 非合法 SMILES
        }
      }

      setOnlineCandidates(found);
      setOnlineTriedQuery(qTrim);
      if (found.length === 0) {
        setOnlineNotice(`PubChem / OPSIN / SMILES 均未解析到「${qTrim}」，请尝试英文名、CAS 号或标准 SMILES。`);
      }
    } finally {
      setOnlineLoading(false);
    }
  };

  const renderSubstanceCard = (entry: SubstanceEntryWithSource, badgeOverride?: string) => {
    const isOnline = entry.source === 'pubchem';
    const isTier1 = entry.source === 'sqlite' && (entry.tier ?? 1) > 0;
    const badgeText = badgeOverride || (isOnline ? (entry.dataSource || 'PubChem') : isTier1 ? '扩展' : '精选');
    return (
      <div
        key={entry.id}
        className="p-2 rounded-lg bg-slate-950/80 border border-slate-800 hover:border-sky-500/50 transition-colors flex flex-col justify-between gap-1.5 min-w-0"
      >
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="font-semibold text-slate-100 truncate flex items-center gap-1 min-w-0">
              <span
                title={isOnline ? '在线/解析候选' : isTier1 ? '离线全库扩展词条' : '核心精选词条'}
                className={`px-1 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] shrink-0 ${
                  isOnline || isTier1 ? 'cb-pill-accent' : 'cb-pill-success'
                }`}
              >
                {badgeText}
              </span>
              <span className="truncate" title={entry.nameZh}>
                {entry.nameZh}
              </span>
            </span>
            <span className="cb-pill-accent font-mono text-[calc(0.625rem*var(--cb-text-scale))] px-1 py-0.5 rounded shrink-0 max-w-[42%] truncate">
              {entry.formula || '—'}
            </span>
          </div>
          <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 truncate mt-0.5" title={entry.nameEn}>
            {entry.nameEn}
          </div>
          <div className="flex flex-wrap items-center gap-1 mt-0.5 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
            <span className="truncate">{entry.cas ? `CAS ${entry.cas}` : 'CAS —'}</span>
            <span>· MW {entry.mw > 0 ? entry.mw.toFixed(1) : '—'}</span>
          </div>
          {isOnline && entry.smiles && (
            <div className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-emerald-300 truncate mt-0.5" title={entry.smiles}>
              {entry.smiles}
            </div>
          )}
          {entry.ghsHazards.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {entry.ghsHazards.slice(0, 2).map((h) => (
                <span
                  key={h}
                  className="cb-pill-danger px-1 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] truncate max-w-full"
                >
                  {h}
                </span>
              ))}
            </div>
          )}
          <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-1 line-clamp-1" title={entry.typicalUses}>
            {entry.typicalUses}
          </p>
        </div>
        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-800/70">
          <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500 truncate">{entry.category}</span>
          <div className="flex items-center gap-1 shrink-0">
            {entry.smiles && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFavoriteSubstance({
                    id: entry.id,
                    nameZh: entry.nameZh,
                    nameEn: entry.nameEn,
                    smiles: entry.smiles,
                    formula: entry.formula,
                    cas: entry.cas,
                    mw: entry.mw,
                    category: entry.category,
                  });
                }}
                title={
                  favoriteKeySet.has(favoriteSubstanceKey({ smiles: entry.smiles, nameZh: entry.nameZh }))
                    ? '取消收藏'
                    : '加入收藏夹'
                }
                className={`p-0.5 rounded transition-colors ${
                  favoriteKeySet.has(favoriteSubstanceKey({ smiles: entry.smiles, nameZh: entry.nameZh }))
                    ? 'text-amber-400 hover:text-amber-300'
                    : 'text-slate-500 hover:text-amber-400'
                }`}
              >
                <Star
                  className="w-3.5 h-3.5"
                  fill={
                    favoriteKeySet.has(favoriteSubstanceKey({ smiles: entry.smiles, nameZh: entry.nameZh }))
                      ? 'currentColor'
                      : 'none'
                  }
                />
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleInsertSubstance(entry)}
              className="cb-pill-accent inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-medium shrink-0"
            >
              <Plus className="w-3 h-3" />
              加入
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
    >
      <div className="w-full max-w-6xl h-[86vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FlaskConical className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="font-semibold text-sm text-slate-100 truncate">
              添加物质到画布
            </span>
            <span className="cb-pill-accent px-2 py-0.5 rounded font-mono text-[calc(0.6875rem*var(--cb-text-scale))] shrink-0 hidden sm:inline">
              {hasTier1Db
                ? `核心精选 ${totalLocalCount >= 10000 ? '10,000+' : totalLocalCount.toLocaleString()} · 离线全库 ${sqliteStats!.tier1Count.toLocaleString()} · PubChem`
                : `核心精选 ${totalLocalCount >= 10000 ? '10,000+' : totalLocalCount.toLocaleString()} · PubChem`}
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

        {/* 统一搜索与联网候选检索栏 */}
        <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-950/50 space-y-2">
          <form onSubmit={(e) => void handleOnlineSearchCandidates(e)} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                {...searchInputProps}
                placeholder="搜索中文/英文名、CAS、SMILES，回车可联网检索候选"
                className="cb-search-input w-full pl-8 pr-3 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={onlineLoading || !qTrim}
              className="cb-btn-primary inline-flex items-center gap-1 px-3 py-1.5 rounded-md font-semibold disabled:opacity-50 shrink-0"
              title="联网检索 PubChem / OPSIN 或按 SMILES 解析，先在候选栏展示再手动加入画布"
            >
              {onlineLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
              {onlineLoading ? '检索中…' : '联网检索候选'}
            </button>
          </form>

          {/* 细分分类筛选栏 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCategory('all')}
              className={`px-2.5 py-1 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                category === 'all'
                  ? 'cb-block-active font-semibold'
                  : 'cb-btn-secondary'
              }`}
            >
              全部分类
            </button>
            <button
              type="button"
              onClick={() => setCategory('favorites')}
              className={`px-2.5 py-1 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))] inline-flex items-center gap-1 transition-colors ${
                category === 'favorites'
                  ? 'cb-block-active font-semibold'
                  : 'cb-btn-secondary'
              }`}
            >
              <Star className="w-3 h-3 text-amber-400" fill={favoriteSubstances.length > 0 ? 'currentColor' : 'none'} />
              收藏夹
              {favoriteSubstances.length > 0 && (
                <span className="font-mono text-[10px] opacity-80">({favoriteSubstances.length})</span>
              )}
            </button>
            {SUBSTANCE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                  category === cat
                    ? 'cb-block-active font-semibold'
                    : 'cb-btn-secondary'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          <div className="space-y-3">
            {/* 1. 离线 IUPAC 逆向解析候选 */}
            {offlineIupacHit && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-200 truncate">
                    离线 IUPAC 逆向解析候选：{offlineIupacHit.name}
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
                  加入画布
                </button>
              </div>
            )}

            {/* 2. 联网 / 结构解析候选栏（绝不静默直接加入画布） */}
            {(onlineLoading || onlineCandidates.length > 0 || onlineNotice) && (
              <div className="rounded-lg border border-sky-500/35 bg-sky-500/10 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  <span className="font-semibold text-sky-200 inline-flex items-center gap-1.5">
                    {onlineLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-sky-300" />
                    )}
                    {onlineLoading
                      ? `正在联网检索 PubChem / OPSIN 解析「${qTrim}」…`
                      : `在线 / 结构解析候选（${onlineCandidates.length} 条 · 请核对后手动加入画布）`}
                  </span>
                </div>
                {!onlineLoading && onlineCandidates.length > 0 && (
                  <div
                    className="grid gap-2"
                    style={{ gridTemplateColumns: `repeat(${Math.min(gridCols, Math.max(2, onlineCandidates.length))}, minmax(0, 1fr))` }}
                  >
                    {onlineCandidates.map((cand) => renderSubstanceCard(cand))}
                  </div>
                )}
                {!onlineLoading && onlineNotice && (
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                    {onlineNotice}
                  </div>
                )}
              </div>
            )}

            {/* 3. 54 万离线全库展开检索状态栏（始终可见，不再被 1 万条精选列表遮挡） */}
            {qTrim && hasTier1Db && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  {sqliteLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                      <span>正在检索离线全库（+{(sqliteStats?.tier1Count ?? 0).toLocaleString()} 条）…</span>
                    </>
                  ) : isManualExpanded || !hasStrongTier0Hit ? (
                    <>
                      <Database className="w-3.5 h-3.5 text-sky-400" />
                      <span>
                        已检索离线全库：核心精选 {localList.length} 条
                        {extraTier1Items.length > 0
                          ? ` + 扩展全库新增 ${extraTier1Items.length} 条（已置顶显示）`
                          : ' · 扩展全库无更多匹配'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Database className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        当前优先展示核心精选库（{localList.length} 条），布局 {gridCols}×{ROWS_PER_PAGE}
                      </span>
                    </>
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  {hasStrongTier0Hit && !isManualExpanded && (
                    <button
                      type="button"
                      onClick={() => setExpandedTier1Query(qTrim)}
                      className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
                    >
                      <Database className="w-3 h-3" />
                      展开查 56.7 万离线全库
                    </button>
                  )}
                  {onlineTriedQuery !== qTrim && (
                    <button
                      type="button"
                      disabled={onlineLoading}
                      onClick={() => void handleOnlineSearchCandidates()}
                      className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] disabled:opacity-50"
                    >
                      <Globe className="w-3 h-3" />
                      联网查 PubChem 候选
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 4. 离线库空态引导（点击同样展示候选栏，绝不静默加入） */}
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
                    disabled={onlineLoading}
                    onClick={() => void handleOnlineSearchCandidates()}
                    className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold disabled:opacity-50"
                  >
                    {onlineLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                    联网查 PubChem / 解析候选「{qTrim}」
                  </button>
                )}
              </div>
            )}

            {/* 5. 主物质网格（响应式列数 × 固定 20 行） */}
            <div
              className="grid gap-2"
              style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}
            >
              {visibleKbItems.map((entry) => renderSubstanceCard(entry))}
            </div>

            {mergedOfflineList.length > visibleKbItems.length && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setPagesLoaded((p) => p + 1)}
                  className="cb-btn-secondary px-3 py-1.5 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  加载更多（已显示 {visibleKbItems.length} / {mergedOfflineList.length.toLocaleString()} 条 · 每次 +{gridCols * ROWS_PER_PAGE} 条）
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
                布局 {gridCols}列×{ROWS_PER_PAGE}行（每页 {gridCols * ROWS_PER_PAGE} 条）· 沙盒推荐：氯仿 + HO⁻、BF₃ + :NH₃、Na + H₂O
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
