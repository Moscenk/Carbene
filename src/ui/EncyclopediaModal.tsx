import React, { useEffect, useMemo, useState } from 'react';
import { Atom, BookOpen, Copy, Database, FlaskConical, FolderOpen, Globe, Layers, Loader2, Plus, Search, ShieldAlert, Star, X } from 'lucide-react';
import { isTauriRuntime, pickAndInstallTier1Kb, type KbSqliteStats } from '../kernel/kernelBridge';
import {
  ensureExtendedSubstancesLoaded,
  getSqliteKbStats,
  isAutoImportedSubstanceStub,
  lookupPubChem,
  searchLocalSubstances,
  searchSqliteSubstances,
  subscribeSubstancesLoaded,
  type SubstanceEntryWithSource,
} from '../data/substanceEncyclopedia';
import {
  computeDynamicSubcategories,
  isFilterEmpty,
  matchesFullTaxonomyFilter,
  matchesPrimaryTaxonomyFilter,
  type SubstanceFilterState,
} from '../kernel/substanceTaxonomy';
import { SubstanceFilterBar } from './SubstanceFilterBar';
import { MoleculeSvg, computeViewBoxRenderScale } from '../editor2d/MoleculeSvg';
import { MechanismVisualViewer } from '../canvas/MechanismVisualViewer';
import { ReactionTypesViewer } from './ReactionTypesViewer';
import { parseMolfileV2000 } from '../kernel/kernelBridge';
import { parseV2000MolfileLocal } from '../kernel/dagAndExport';
import { stripFormulaSuffixFromTitle } from '../kernel/physicalStateEngine';
import { getSubstanceCardProfiles } from '../services/substanceCards';
import type { ChemGraph } from '../kernel/types';
import { smilesTo2DMolfileWorker } from '../services/oclWorkerClient';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { useUiLocale } from '../i18n/ui';
import { SubstanceMacroVisual } from './SubstanceMacroVisual';
import { useImeSearchQuery } from './useImeSearchQuery';

function computePreviewViewBox(graph: ChemGraph): string {
  if (!graph.atoms || graph.atoms.length === 0) return '0 0 220 150';
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const a of graph.atoms) {
    const [x, y] = a.pos_2d;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const pad = 42;
  const rawW = maxX - minX + pad * 2;
  const rawH = maxY - minY + pad * 2;
  const w = Math.max(160, rawW);
  const h = Math.max(120, rawH);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
}

export const EncyclopediaModal: React.FC = () => {
  const uiLocale = useUiLocale();
  const setShowEncyclopediaModal = useWorkspaceStore((s) => s.setShowEncyclopediaModal);
  const openEncyclopediaAtlasModal = useWorkspaceStore((s) => s.openEncyclopediaAtlasModal);
  const setShowQuickAddModal = useWorkspaceStore((s) => s.setShowQuickAddModal);
  const encyclopediaModalTab = useWorkspaceStore((s) => s.encyclopediaModalTab);
  const encyclopediaInitialQuery = useWorkspaceStore((s) => s.encyclopediaInitialQuery);
  const encyclopediaAtlasId = useWorkspaceStore((s) => s.encyclopediaAtlasId);
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);
  const favoriteSubstances = useWorkspaceStore((s) => s.favoriteSubstances);
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const activeCanvasNode = useMemo(
    () => (activeNodeId ? doc.nodes.find((n) => n.id === activeNodeId) ?? null : null),
    [doc.nodes, activeNodeId]
  );

  const [modeTab, setModeTab] = useState<'encyclopedia' | 'atlas' | 'reaction_types'>(encyclopediaModalTab || 'encyclopedia');
  const { query, setQuery, inputProps: searchInputProps } = useImeSearchQuery(encyclopediaInitialQuery || '');

  useEffect(() => {
    setModeTab(encyclopediaModalTab || 'encyclopedia');
    if (encyclopediaInitialQuery) setQuery(encyclopediaInitialQuery);
  }, [encyclopediaModalTab, encyclopediaInitialQuery, setQuery]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [filter, setFilter] = useState<SubstanceFilterState>({
    domains: [],
    roles: [],
    states: [],
    subcategories: [],
  });
  const [selected, setSelected] = useState<SubstanceEntryWithSource | null>(null);
  const [copiedCas, setCopiedCas] = useState(false);
  const [cardView, setCardView] = useState<'dual' | 'macro' | 'micro'>('dual');
  const [previewGraph, setPreviewGraph] = useState<ChemGraph | null>(null);
  const [subRev, setSubRev] = useState(0);
  const [sqliteStats, setSqliteStats] = useState<KbSqliteStats | null>(null);
  const [sqliteList, setSqliteList] = useState<SubstanceEntryWithSource[]>([]);
  const [sqliteLoading, setSqliteLoading] = useState(false);
  const [expandedTier1Query, setExpandedTier1Query] = useState<string | null>(null);
  const [tier1Importing, setTier1Importing] = useState(false);
  const [tier1ImportError, setTier1ImportError] = useState<string | null>(null);
  const tauriDesktop = isTauriRuntime();

  useEffect(() => {
    void ensureExtendedSubstancesLoaded().then(() => setSubRev((v) => v + 1));
    void getSqliteKbStats().then(setSqliteStats);
    return subscribeSubstancesLoaded(() => setSubRev((v) => v + 1));
  }, []);

  // PubChem 在线补全
  const [onlineHit, setOnlineHit] = useState<SubstanceEntryWithSource | null>(null);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineTried, setOnlineTried] = useState('');

  const totalLocalCount = useMemo(() => searchLocalSubstances('', 'all').length, [subRev]);
  const baseLocalList = useMemo(() => {
    if (favoritesOnly) {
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
          category: (f.category as SubstanceEntryWithSource['category']) || '有机原料',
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
    return searchLocalSubstances(query, 'all');
  }, [query, favoritesOnly, subRev, favoriteSubstances]);

  const primaryMatchedLocalList = useMemo(
    () =>
      isFilterEmpty(filter)
        ? baseLocalList
        : baseLocalList.filter((item) => matchesPrimaryTaxonomyFilter(item, filter)),
    [baseLocalList, filter]
  );

  const dynamicSubcategories = useMemo(
    () => computeDynamicSubcategories(primaryMatchedLocalList, filter),
    [primaryMatchedLocalList, filter]
  );

  const localList = useMemo(
    () =>
      filter.subcategories.length === 0
        ? primaryMatchedLocalList
        : primaryMatchedLocalList.filter((item) => matchesFullTaxonomyFilter(item, filter)),
    [primaryMatchedLocalList, filter]
  );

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

  // 严格 Tier 0 优先短路：空查询或强命中 Tier 0（1 万条）时不自动打 55 万级 SQLite，仅未强命中或手动点击展开时再查 Tier 1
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
      void searchSqliteSubstances(qTrim, 'all', 120, tierMode).then((rows) => {
        if (cancelled) return;
        const filtered = isFilterEmpty(filter)
          ? rows
          : rows.filter((item) => matchesFullTaxonomyFilter(item, filter));
        setSqliteList(filtered.slice(0, 60));
        setSqliteLoading(false);
      });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shouldQueryTier1, qTrim, filter, hasTier1Db]);

  // 合并 Tier 0 内存库与 Tier 1 SQLite 扩充库（按 id / CAS 去重，Tier 0 始终置顶）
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

  // 本地精选与 SQLite 离线库均无命中且输入非空时，自动向 PubChem 检索（覆盖 1.19 亿化合物 + GHS）
  useEffect(() => {
    if (!qTrim || sqliteLoading || mergedOfflineList.length > 0) {
      setOnlineHit(null);
      setOnlineTried('');
      setOnlineLoading(false);
      return;
    }
    let cancelled = false;
    setOnlineLoading(true);
    const timer = setTimeout(() => {
      void lookupPubChem(qTrim).then((hit) => {
        if (cancelled) return;
        setOnlineHit(hit);
        setOnlineTried(qTrim);
        setOnlineLoading(false);
      });
    }, 350); // 防抖，避免逐字符打网络
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [qTrim, sqliteLoading, mergedOfflineList.length]);

  const list: SubstanceEntryWithSource[] = useMemo(() => {
    if (mergedOfflineList.length > 0) return mergedOfflineList;
    if (onlineHit) return [onlineHit];
    return [];
  }, [mergedOfflineList, onlineHit]);

  const active = selected && list.some((x) => x.id === selected.id) ? selected : list[0] ?? null;
  const cardProfiles = useMemo(() => (active ? getSubstanceCardProfiles(active) : null), [active]);

  useEffect(() => {
    if (!active?.smiles) {
      setPreviewGraph(null);
      return;
    }
    let cancelled = false;
    void smilesTo2DMolfileWorker(active.smiles)
      .then((mol) =>
        parseMolfileV2000(mol, `enc-${active.id}`).catch(() =>
          parseV2000MolfileLocal(mol, `enc-${active.id}`)
        )
      )
      .then(([, g]) => {
        if (!cancelled) setPreviewGraph(g);
      })
      .catch(() => {
        if (!cancelled) setPreviewGraph(null);
      });
    return () => {
      cancelled = true;
    };
  }, [active?.id, active?.smiles]);

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-5xl h-[85vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs">
        <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <BookOpen className="w-4 h-4 cb-text-accent shrink-0" />
            <span className="font-semibold text-sm text-slate-100">百科图谱</span>
            <div className="cb-seg-group" role="group" aria-label="百科图谱切换">
              <button
                type="button"
                onClick={() => setModeTab('encyclopedia')}
                className={`px-2.5 py-0.5 text-[11px] ${
                  modeTab === 'encyclopedia' ? 'cb-seg-active' : 'cb-seg-item'
                }`}
              >
                物质百科
              </button>
              <button
                type="button"
                onClick={() => setModeTab('atlas')}
                className={`px-2.5 py-0.5 text-[11px] ${
                  modeTab === 'atlas' ? 'cb-seg-active' : 'cb-seg-item'
                }`}
              >
                机理图谱 (50 + 189)
              </button>
              <button
                type="button"
                onClick={() => setModeTab('reaction_types')}
                className={`px-2.5 py-0.5 text-[11px] ${
                  modeTab === 'reaction_types' ? 'cb-seg-active' : 'cb-seg-item'
                }`}
              >
                反应类型表
              </button>
            </div>
            {modeTab === 'encyclopedia' && (
              <span className="cb-pill-accent px-2 py-0.5 rounded font-mono text-[calc(0.625rem*var(--cb-text-scale))]">
                {sqliteStats?.exists && sqliteStats.tier1Count > 0
                  ? `精选 10k+ · 离线 ${sqliteStats.tier1Count.toLocaleString()} · PubChem`
                  : sqliteStats?.exists && sqliteStats.totalCount > 0
                    ? `精选 ${totalLocalCount.toLocaleString()} · 离线 ${sqliteStats.totalCount.toLocaleString()} · PubChem`
                    : `精选 ${totalLocalCount.toLocaleString()} · PubChem`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowEncyclopediaModal(false);
                setShowQuickAddModal(true);
              }}
              className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-1 text-[11px]"
              title="切换至添加物质界面批量挑选入画布"
            >
              <Plus className="w-3 h-3" />
              添加物质
            </button>
            {tauriDesktop && modeTab === 'encyclopedia' && (!sqliteStats?.exists || sqliteStats.tier1Count === 0) && (
              <button
                type="button"
                disabled={tier1Importing}
                onClick={async () => {
                  setTier1Importing(true);
                  setTier1ImportError(null);
                  try {
                    const nextStats = await pickAndInstallTier1Kb();
                    setSqliteStats(nextStats);
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    if (!msg.includes('未选择')) setTier1ImportError(msg);
                  } finally {
                    setTier1Importing(false);
                  }
                }}
                className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] disabled:opacity-50"
                title="选择本地 carbene-tier1-core-v2.0.0.zip 或 carbene_core.sqlite 导入"
              >
                {tier1Importing ? <Loader2 className="w-3 h-3 animate-spin" /> : <FolderOpen className="w-3 h-3" />}
                {tier1Importing ? '正在导入完整离线库…' : '导入完整离线物质库'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowEncyclopediaModal(false)}
              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {tier1ImportError && (
          <div className="px-4 py-1.5 cb-bg-danger-soft border-b cb-border-danger-soft cb-text-danger text-[calc(0.6875rem*var(--cb-text-scale))]">
            导入完整离线库失败：{tier1ImportError}
          </div>
        )}

        {modeTab === 'atlas' ? (
          <MechanismVisualViewer
            embedded
            initialAtlasId={encyclopediaAtlasId}
            onClose={() => setShowEncyclopediaModal(false)}
          />
        ) : modeTab === 'reaction_types' ? (
          <ReactionTypesViewer
            initialQuery={encyclopediaInitialQuery}
            onOpenAtlas={(atlasId) => {
              openEncyclopediaAtlasModal({ tab: 'atlas', atlasId });
            }}
          />
        ) : (
        <>
        <div className="p-3 border-b border-slate-800 space-y-2 bg-slate-950/50">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                {...searchInputProps}
                placeholder="按中英文名、缩写、CAS 号、分子式或用途搜索（如 DMSO、67-68-5、mCPBA）"
                className="cb-search-input w-full pl-8 pr-3 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:cb-border-accent"
              />
            </div>
            {activeCanvasNode && (
              <button
                type="button"
                onClick={() => setQuery(stripFormulaSuffixFromTitle(activeCanvasNode.title))}
                className="cb-btn-secondary px-2.5 py-1.5 inline-flex items-center gap-1 shrink-0 max-w-[160px]"
                title={`检索当前画布选中物质：${activeCanvasNode.title}`}
              >
                <Atom className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">定位：{stripFormulaSuffixFromTitle(activeCanvasNode.title)}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setFavoritesOnly((v) => !v)}
              aria-pressed={favoritesOnly}
              className={`px-2.5 py-1.5 border inline-flex items-center gap-1 shrink-0 transition-colors ${
                favoritesOnly
                  ? 'cb-bg-warn-solid text-white cb-border-warn-soft font-semibold'
                  : 'cb-btn-secondary'
              }`}
              title={favoritesOnly ? '点击取消仅看收藏夹' : '只看收藏夹'}
            >
              <Star className="w-3.5 h-3.5" fill={favoritesOnly || favoriteSubstances.length > 0 ? 'currentColor' : 'none'} />
              {favoriteSubstances.length > 0 && (
                <span className="font-mono text-[10px]">{favoriteSubstances.length}</span>
              )}
            </button>
          </div>
          <SubstanceFilterBar
            filter={filter}
            onChange={setFilter}
            dynamicSubcategories={dynamicSubcategories}
          />
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* 左侧词条列表 (移动端上下堆叠，桌面端 1:2 = 4:8 分栏) */}
          <div className="md:col-span-4 max-h-[34vh] md:max-h-none border-b md:border-b-0 md:border-r border-slate-800 overflow-y-auto divide-y divide-slate-800/70">
            {sqliteLoading && list.length === 0 && (
              <div className="px-3 py-3 flex items-center gap-2 text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                正在检索本地扩展物质库…
              </div>
            )}
            {onlineLoading && (
              <div className="px-3 py-3 flex items-center gap-2 text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                正在检索 PubChem（1.19 亿化合物 + GHS 安全摘要）…
              </div>
            )}
            {!sqliteLoading && !onlineLoading && list.length === 0 && (
              <div className="px-3 py-3 space-y-1 text-slate-400">
                <div>离线库未收录「{query.trim()}」。</div>
                {onlineTried && !onlineHit && (
                  <div className="cb-text-warn">
                    PubChem 也未命中（可能拼写有误、或当前无网络连接）。可改用英文名、CAS 号或直接输入 SMILES。
                  </div>
                )}
                {!onlineTried && <div>输入后会自动联网检索 PubChem。</div>}
              </div>
            )}
            {list.map((item) => {
              const isCur = active?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelected(item)}
                  className={`w-full text-left px-3 py-2.5 transition-colors ${
                    isCur ? 'cb-bg-accent-soft border-l-2 cb-border-accent-soft' : 'hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100 truncate flex items-center gap-1">
                      {item.source === 'pubchem' ? (
                        <Globe className="w-3 h-3 shrink-0 cb-text-accent" />
                      ) : item.source === 'sqlite' && (item.tier ?? 1) > 0 ? (
                        <>
                          <Database className="w-3 h-3 shrink-0 cb-text-accent" />
                          <span className="cb-pill-accent px-1 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] shrink-0">扩展</span>
                        </>
                      ) : isAutoImportedSubstanceStub(item) ? (
                        <span className="cb-pill-accent px-1 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] shrink-0">收录</span>
                      ) : (
                        <span className="cb-pill-success px-1 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] shrink-0">精选</span>
                      )}
                      <span className="truncate" data-i18n-skip={uiLocale === 'en' && !item.nameEn ? 'true' : undefined}>
                        {uiLocale === 'en' ? (item.nameEn || item.nameZh) : item.nameZh}
                      </span>
                    </span>
                    <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] cb-text-accent shrink-0">{item.formula}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 mt-0.5">
                    <span className="truncate">{uiLocale === 'en' ? (item.category || item.formula) : item.nameEn}</span>
                    <span className="font-mono shrink-0">{item.cas ? `CAS ${item.cas}` : '—'}</span>
                  </div>
                </button>
              );
            })}
            {hasStrongTier0Hit && qTrim && hasTier1Db && expandedTier1Query !== qTrim && (
              <div className="p-2.5 bg-slate-950/40">
                <button
                  type="button"
                  onClick={() => setExpandedTier1Query(qTrim)}
                  className="cb-btn-secondary w-full px-2.5 py-1.5 rounded-md text-[calc(0.6875rem*var(--cb-text-scale))] flex items-center justify-center gap-1.5"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>
                    已优先命中核心精选库（{localList.length} 条）· 展开检索离线全库（+
                    {(sqliteStats?.tier1Count ?? 0).toLocaleString()} 条）
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* 右侧物性与安全详情 */}
          <div className="md:col-span-8 overflow-y-auto p-4 space-y-3 bg-slate-950/35">
            {active ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-100" data-i18n-skip={uiLocale === 'en' && !active.nameEn ? 'true' : undefined}>
                      {uiLocale === 'en' ? (active.nameEn || active.nameZh) : active.nameZh}
                    </h3>
                    <div className="text-slate-400 text-xs" data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>
                      {uiLocale === 'en' ? (active.formula || active.nameEn) : active.nameEn}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                      <span className="px-2 py-0.5 rounded bg-slate-800 cb-text-accent">
                        CAS: {active.cas || '未收录'}
                      </span>
                      {active.cas && (
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(active.cas);
                            setCopiedCas(true);
                            window.setTimeout(() => setCopiedCas(false), 1200);
                          }}
                          className="cb-btn-secondary inline-flex items-center gap-1 px-1.5 py-0.5 rounded"
                        >
                          <Copy className="w-3 h-3" />
                          {copiedCas ? '已复制' : '复制 CAS'}
                        </button>
                      )}
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {active.category}
                      </span>
                      {active.dataSource && (
                        <span className="cb-pill-success px-2 py-0.5 rounded">
                          {active.dataSource}
                        </span>
                      )}
                      {typeof active.xlogp === 'number' && (
                        <span className="cb-pill-warn px-2 py-0.5 rounded">
                          XLogP {active.xlogp}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void insertTemplateSmiles(
                        active.nameZh,
                        active.smiles,
                        `CAS ${active.cas} | ${active.formula} | MW ${active.mw}\n用途：${active.typicalUses}\n安全：${active.safetyTips}`
                      );
                      setShowEncyclopediaModal(false);
                    }}
                    className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    加入画布
                  </button>
                </div>

                {/* 微观卡片 / 宏观卡片 双视图切换 */}
                {cardProfiles && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-300">物质双维度视图</span>
                      <div className="inline-flex rounded-md border border-slate-800 bg-slate-900 p-0.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                        {(
                          [
                            { id: 'dual', label: '双卡对比', icon: Layers },
                            { id: 'macro', label: '宏观卡片', icon: FlaskConical },
                            { id: 'micro', label: '微观卡片', icon: Atom },
                          ] as const
                        ).map((tab) => {
                          const Icon = tab.icon;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setCardView(tab.id)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded transition-colors ${
                                cardView === tab.id
                                  ? 'cb-block-active font-semibold'
                                  : 'text-slate-300 hover:text-slate-100'
                              }`}
                            >
                              <Icon className="w-3 h-3" />
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className={`grid gap-2.5 ${cardView === 'dual' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                      {(cardView === 'dual' || cardView === 'macro') && (
                        <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-2">
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold cb-text-warn">
                              <FlaskConical className="w-3.5 h-3.5" />
                              {uiLocale === 'en' ? 'Macro Card · Lab Appearance' : '宏观卡片 · 实验室形态'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-200" data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>
                              {cardProfiles.macro.stateLabel}
                            </span>
                          </div>
                          <SubstanceMacroVisual macro={cardProfiles.macro} formula={active.formula} />
                          <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-200 leading-relaxed" data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>
                            {cardProfiles.macro.sceneCaption}
                          </div>
                          <div className="space-y-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 border-t border-slate-800 pt-1.5" data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>
                            <div><span className="text-slate-400">气味：</span>{cardProfiles.macro.odor}</div>
                            <div><span className="text-slate-400">空气/水行为：</span>{cardProfiles.macro.airWaterBehavior}</div>
                            <div><span className="text-slate-400">储存规范：</span>{cardProfiles.macro.storage}</div>
                            {cardProfiles.macro.extraPhysical && (
                              <div><span className="text-slate-400">补充物性：</span>{cardProfiles.macro.extraPhysical}</div>
                            )}
                          </div>
                        </div>
                      )}

                      {(cardView === 'dual' || cardView === 'micro') && (
                        <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-2">
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold cb-text-accent">
                              <Atom className="w-3.5 h-3.5" />
                              {uiLocale === 'en' ? 'Micro Card · Molecular & Electronic' : '微观卡片 · 分子与电子结构'}
                            </span>
                            <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300">
                              MW {active.mw}
                            </span>
                          </div>
                          <div className="w-full h-40 rounded-lg border border-slate-800 bg-slate-950/80 flex items-center justify-center overflow-hidden p-2.5">
                            {previewGraph ? (() => {
                              const previewVb = computePreviewViewBox(previewGraph);
                              return (
                                <svg
                                  viewBox={previewVb}
                                  preserveAspectRatio="xMidYMid meet"
                                  className="w-full h-full"
                                  role="img"
                                  aria-label={`${active.nameZh} 2D 结构式`}
                                >
                                  <MoleculeSvg
                                    graph={previewGraph}
                                    renderScale={computeViewBoxRenderScale(previewVb, 280, 180)}
                                    forceExpandSuperatoms
                                    showLonePairs={false}
                                    showHbdHbaBadges={false}
                                    interactive={false}
                                  />
                                </svg>
                              );
                            })() : (
                              <div className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 px-3 text-center break-all">
                                {active.smiles}
                              </div>
                            )}
                          </div>
                          <div className="space-y-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 border-t border-slate-800 pt-1.5" data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>
                            <div><span className="text-slate-400">空间构型：</span>{cardProfiles.micro.geometry}</div>
                            <div><span className="text-slate-400">轨道杂化：</span>{cardProfiles.micro.hybridization}</div>
                            <div><span className="text-slate-400">极性特征：</span>{cardProfiles.micro.polarity}</div>
                            <div><span className="text-slate-400">电子结构：</span>{cardProfiles.micro.electronicFeature}</div>
                            <div><span className="text-slate-400">反应位点：</span>{cardProfiles.micro.reactiveSites}</div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono">
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">{uiLocale === 'en' ? 'Formula / MW' : '分子式 / MW'}</div>
                    <div className="text-slate-100 mt-0.5">
                      {active.formula} · {active.mw}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">{uiLocale === 'en' ? 'MP / BP' : '熔点 / 沸点'}</div>
                    <div className="text-slate-100 mt-0.5">
                      {active.mpC} / {active.bpC}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">{uiLocale === 'en' ? 'Density / pKa' : '密度 / pKa'}</div>
                    <div className="text-slate-100 mt-0.5">
                      {active.density}
                      {active.pka && active.pka.trim() !== '—' ? ` · pKa ${active.pka}` : ''}
                    </div>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-200">溶解性与 SMILES</div>
                  <div className="text-slate-300">{active.solubility}</div>
                  <div className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] cb-text-accent break-all">
                    SMILES: {active.smiles}
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-200">{uiLocale === 'en' ? 'Typical Chemical Uses' : '典型化学用途'}</div>
                  <div className="text-slate-300 leading-relaxed" data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>{active.typicalUses}</div>
                </div>

                <div className="p-2.5 rounded-lg cb-bg-danger-soft border cb-border-danger-soft space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold cb-text-danger">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    GHS 危害与实验安全要点
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {active.ghsHazards.map((h) => (
                      <span
                        key={h}
                        className="cb-pill-danger px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
                      >
                        {h}
                      </span>
                    ))}
                    {(active.ghsCodes ?? []).map((code) => (
                      <span
                        key={code}
                        className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 cb-text-warn font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                      >
                        {code}
                      </span>
                    ))}
                  </div>
                  <div className="text-slate-200 leading-relaxed" data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>{active.safetyTips}</div>
                </div>
              </>
            ) : null}
          </div>
        </div>
        </>
        )}
      </div>
    </div>
  );
};
