import React, { useEffect, useMemo, useState } from 'react';
import { Atom, Check, Copy, Database, FlaskConical, Globe, Loader2, Plus, Search, ShieldAlert, Sparkles, Star, X } from 'lucide-react';
import type { KbSqliteStats } from '../kernel/kernelBridge';
import { CbChip, CbDotText } from './CbChip';
import {
  ensureExtendedSubstancesLoaded,
  formulaToAsciiPlain,
  getSqliteKbStats,
  isAutoImportedSubstanceStub,
  lookupPubChem,
  searchLocalSubstances,
  searchSqliteSubstances,
  subscribeSubstancesLoaded,
  type SubstanceCategory,
  type SubstanceEntryWithSource,
} from '../kernel/substanceEncyclopedia';
import {
  classifySubstance,
  computeDynamicSubcategories,
  isFilterEmpty,
  matchesFullTaxonomyFilter,
  matchesPrimaryTaxonomyFilter,
  type SubstanceFilterState,
} from '../kernel/substanceTaxonomy';
import { SubstanceFilterBar } from './SubstanceFilterBar';
import { favoriteSubstanceKey, useWorkspaceStore, type QuickAddTab } from '../store/useWorkspaceStore';
import { useUiLocale } from '../i18n/ui';
import {
  buildNucleicFromSequence,
  buildPeptideFromSequence,
} from '../kernel/biopolymerEngine';
import {
  ensureExtendedTemplatesLoaded,
  getAllStructureTemplates,
  subscribeTemplatesLoaded,
  TEMPLATE_CATEGORIES,
  type TemplateCategory,
} from '../kernel/templateLibrary';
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
  const uiLocale = useUiLocale();
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);
  const setActiveTemplate = useWorkspaceStore((s) => s.setActiveTemplate);
  const quickAddInitialTab = useWorkspaceStore((s) => s.quickAddInitialTab);
  const favoriteSubstances = useWorkspaceStore((s) => s.favoriteSubstances);
  const toggleFavoriteSubstance = useWorkspaceStore((s) => s.toggleFavoriteSubstance);
  const openEncyclopediaAtlasModal = useWorkspaceStore((s) => s.openEncyclopediaAtlasModal);

  const [modalTab, setModalTab] = useState<QuickAddTab>(quickAddInitialTab);
  const [tplCategory, setTplCategory] = useState<TemplateCategory | 'all'>('all');
  const [tplQuery, setTplQuery] = useState('');
  const [tplRev, setTplRev] = useState(0);
  const [pepSeq, setPepSeq] = useState('');
  const [pepNAcetyl, setPepNAcetyl] = useState(false);
  const [pepCAmide, setPepCAmide] = useState(false);
  const [nucSeq, setNucSeq] = useState('');
  const [nucKind, setNucKind] = useState<'DNA' | 'RNA'>('DNA');

  useEffect(() => {
    setModalTab(quickAddInitialTab);
  }, [quickAddInitialTab]);

  useEffect(() => {
    void ensureExtendedTemplatesLoaded().then(() => setTplRev((v) => v + 1));
    return subscribeTemplatesLoaded(() => setTplRev((v) => v + 1));
  }, []);

  const allTemplates = useMemo(() => getAllStructureTemplates(), [tplRev]);
  const filteredTemplates = useMemo(() => {
    const q = tplQuery.trim().toLowerCase();
    return allTemplates.filter((t) => {
      if (tplCategory !== 'all' && t.category !== tplCategory) return false;
      if (!q) return true;
      return (
        t.nameZh.toLowerCase().includes(q) ||
        t.nameEn.toLowerCase().includes(q) ||
        t.smiles.toLowerCase().includes(q) ||
        t.formulaHint.toLowerCase().includes(q)
      );
    });
  }, [allTemplates, tplCategory, tplQuery]);

  const peptidePreview = useMemo(() => {
    if (!pepSeq.trim()) return { ok: false as const, empty: true as const, error: '' };
    try {
      return {
        ok: true as const,
        empty: false as const,
        data: buildPeptideFromSequence(pepSeq, {
          nTermCap: pepNAcetyl ? 'Ac' : 'H',
          cTermCap: pepCAmide ? 'NH2' : 'OH',
        }),
      };
    } catch (e) {
      return { ok: false as const, empty: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [pepSeq, pepNAcetyl, pepCAmide]);

  const nucleicPreview = useMemo(() => {
    if (!nucSeq.trim()) return { ok: false as const, empty: true as const, error: '' };
    try {
      return {
        ok: true as const,
        empty: false as const,
        data: buildNucleicFromSequence(nucSeq, nucKind),
      };
    } catch (e) {
      return { ok: false as const, empty: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [nucSeq, nucKind]);

  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [filter, setFilter] = useState<SubstanceFilterState>({
    domains: [],
    roles: [],
    states: [],
    subcategories: [],
  });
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
  const [selectedEntry, setSelectedEntry] = useState<SubstanceEntryWithSource | null>(null);
  const [copiedSmiles, setCopiedSmiles] = useState(false);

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
        if (selectedEntry) {
          setSelectedEntry(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, selectedEntry]);

  const favoriteKeySet = useMemo(
    () => new Set(favoriteSubstances.map((f) => favoriteSubstanceKey(f))),
    [favoriteSubstances]
  );

  const totalLocalCount = useMemo(() => searchLocalSubstances('', 'all').length, [subRev]);
  const baseLocalList = useMemo<SubstanceEntryWithSource[]>(() => {
    if (favoritesOnly) {
      const q = formulaToAsciiPlain(query.trim()).toLowerCase();
      return favoriteSubstances
        .filter((f) => {
          if (!q) return true;
          return (
            f.nameZh.toLowerCase().includes(q) ||
            (f.nameEn || '').toLowerCase().includes(q) ||
            (f.cas || '').toLowerCase().includes(q) ||
            (f.formula || '').toLowerCase().includes(q) ||
            formulaToAsciiPlain(f.formula || '').toLowerCase().includes(q) ||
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
  const isManualExpanded = Boolean(qTrim && expandedTier1Query === qTrim);
  const shouldQueryTier1 =
    !favoritesOnly &&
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
      void searchSqliteSubstances(qTrim, 'all', fetchLimit, tierMode).then((rows) => {
        if (cancelled) return;
        const filtered = isFilterEmpty(filter)
          ? rows
          : rows.filter((item) => matchesFullTaxonomyFilter(item, filter));
        setSqliteList(filtered);
        setSqliteLoading(false);
      });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shouldQueryTier1, qTrim, filter, hasTier1Db, gridCols]);

  useEffect(() => {
    setPagesLoaded(1);
    setOnlineCandidates([]);
    setOnlineTriedQuery('');
    setOnlineNotice('');
  }, [query, favoritesOnly, filter]);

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
    if (entry.id.startsWith('species:')) {
      // 物种注册表条目必须走 lookup/import 链路，才能把 speciesId、晶型、CAS、相态写入卡片
      await useWorkspaceStore.getState().importByNameOrSmiles(entry.nameZh);
      setAddedCount((c) => c + 1);
      setLastAddedLabel(entry.nameZh);
      return;
    }
    const distinctZhAlias = entry.aliases?.find((a) => /[\u3400-\u9fff]/.test(a) && a.trim() !== entry.nameZh.trim());
    await insertTemplateSmiles(
      entry.nameZh,
      entry.smiles,
      `CAS ${entry.cas || '—'} | ${entry.formula || '—'} | MW ${entry.mw > 0 ? entry.mw.toFixed(2) : '—'}\n用途：${entry.typicalUses}\n安全：${entry.safetyTips}`,
      {
        speciesId: entry.id,
        nameZh: entry.nameZh,
        nameEn: entry.nameEn || entry.nameZh,
        commonNameZh: distinctZhAlias,
      }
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
    const isStub = !isOnline && !isTier1 && isAutoImportedSubstanceStub(entry);
    const badgeText = badgeOverride || (isOnline ? (entry.dataSource || 'PubChem') : isTier1 ? '扩展' : isStub ? '收录' : '精选');
    const isSelected = selectedEntry?.id === entry.id;
    return (
      <div
        key={entry.id}
        role="button"
        tabIndex={0}
        onClick={() => {
          setCopiedSmiles(false);
          setSelectedEntry((prev) => (prev?.id === entry.id ? null : entry));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setCopiedSmiles(false);
            setSelectedEntry((prev) => (prev?.id === entry.id ? null : entry));
          }
        }}
        className={`p-2 rounded-lg border transition-colors flex flex-col justify-between gap-1.5 min-w-0 cursor-pointer select-none ${
          isSelected
            ? 'bg-slate-900 cb-border-accent-soft ring-1 cb-ring-accent'
            : 'bg-slate-950/80 border-slate-800 hover:cb-border-accent-soft'
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="font-semibold text-slate-100 truncate flex items-center gap-1 min-w-0">
              <span
                title={isOnline ? '在线/解析候选' : isTier1 ? '离线全库扩展词条' : isStub ? '自动收录基础词条' : '核心精选词条'}
                className={`px-1 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] shrink-0 ${
                  isOnline || isTier1 || isStub ? 'cb-pill-accent' : 'cb-pill-success'
                }`}
              >
                {badgeText}
              </span>
              <span className="truncate" title={uiLocale === 'en' ? (entry.nameEn || entry.nameZh) : entry.nameZh} data-i18n-skip={uiLocale === 'en' && !entry.nameEn ? 'true' : undefined}>
                {uiLocale === 'en' ? (entry.nameEn || entry.nameZh) : entry.nameZh}
              </span>
            </span>
            <span className="cb-pill-accent font-mono text-[calc(0.625rem*var(--cb-text-scale))] px-1 py-0.5 rounded shrink-0 max-w-[42%] truncate">
              {entry.formula || '—'}
            </span>
          </div>
          <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 truncate mt-0.5" title={uiLocale === 'en' ? entry.nameZh : entry.nameEn} data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>
            {uiLocale === 'en' ? (entry.cas ? `Formula: ${entry.formula || '—'}` : entry.nameEn) : entry.nameEn}
          </div>
          <div className="flex flex-wrap items-center gap-1 mt-0.5 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
            <span className="truncate">{entry.cas ? `CAS ${entry.cas}` : 'CAS —'}</span>
            <CbChip>MW {entry.mw > 0 ? entry.mw.toFixed(1) : '—'}</CbChip>
          </div>
          {isOnline && entry.smiles && (
            <div className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] cb-text-success truncate mt-0.5" title={entry.smiles}>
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
          <p
            className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-1 line-clamp-1"
            title={uiLocale === 'en' ? `${entry.formula || '—'} · ${entry.category}` : entry.typicalUses}
            data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}
          >
            {uiLocale === 'en' ? `${entry.formula || '—'}${entry.cas ? ` · ${entry.cas}` : ''}` : entry.typicalUses}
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
                    ? 'cb-text-warn hover:cb-text-warn'
                    : 'text-slate-500 hover:cb-text-warn'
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
              onClick={(e) => {
                e.stopPropagation();
                void handleInsertSubstance(entry);
              }}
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
            <FlaskConical className="w-4 h-4 cb-text-accent shrink-0" />
            <span className="font-semibold text-sm text-slate-100 truncate">
              添加物质到画布
            </span>
            <div className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-xs shrink-0">
              {(
                [
                  { id: 'substances', label: '物质库' },
                  { id: 'templates', label: `结构模板 (${allTemplates.length})` },
                  { id: 'peptide', label: '多肽' },
                  { id: 'nucleic', label: 'DNA / RNA' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setModalTab(t.id)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    modalTab === t.id ? 'cb-pill-accent' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {modalTab === 'substances' && (
              <span className="cb-pill-accent px-2 py-0.5 rounded font-mono text-[calc(0.6875rem*var(--cb-text-scale))] shrink-0 hidden lg:inline">
                <CbDotText
                  text={
                    hasTier1Db
                      ? `核心精选 ${totalLocalCount >= 10000 ? '10,000+' : totalLocalCount.toLocaleString()} · 离线全库 ${sqliteStats!.tier1Count.toLocaleString()} · PubChem`
                      : `核心精选 ${totalLocalCount >= 10000 ? '10,000+' : totalLocalCount.toLocaleString()} · PubChem`
                  }
                />
              </span>
            )}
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
              <Atom className="w-3.5 h-3.5 cb-text-accent" />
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

        {modalTab === 'templates' && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-4 space-y-3">
            <div className="relative shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={tplQuery}
                onChange={(e) => setTplQuery(e.target.value)}
                placeholder="搜索杂环 / 保护基 / 配体 / 药物骨架（如 Boc、吲哚、BINAP）"
                className="cb-search-input w-full pl-8 pr-3 py-1.5 rounded-md bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:cb-border-accent"
                autoFocus
              />
            </div>
            <div className="flex flex-wrap gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setTplCategory('all')}
                className={`px-2.5 py-1 rounded text-xs ${tplCategory === 'all' ? 'cb-block-active font-semibold' : 'cb-btn-secondary'}`}
              >
                全部 ({allTemplates.length})
              </button>
              {TEMPLATE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTplCategory(cat)}
                  className={`px-2.5 py-1 rounded text-xs ${tplCategory === cat ? 'cb-block-active font-semibold' : 'cb-btn-secondary'}`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 pr-1 content-start">
              {filteredTemplates.map((tpl) => (
                <div key={tpl.id} className="rounded-lg bg-slate-950/80 border border-slate-800 p-2.5 space-y-1.5 flex flex-col justify-between">
                  <div>
                    <div className="font-semibold text-slate-100 text-xs truncate">{tpl.nameZh}</div>
                    <div className="text-[11px] text-slate-400 truncate"><CbDotText text={`${tpl.nameEn} · ${tpl.formulaHint}`} /></div>
                    <div className="text-[10px] font-mono cb-text-accent truncate mt-0.5">{tpl.smiles}</div>
                  </div>
                  <div className="flex gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        void insertTemplateSmiles(`${tpl.nameZh} (${tpl.nameEn})`, tpl.smiles, `模板库 · ${tpl.category}`);
                        setAddedCount((c) => c + 1);
                        setLastAddedLabel(tpl.nameZh);
                      }}
                      className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 transition-colors"
                    >
                      插入节点
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTemplate({ id: tpl.id, nameZh: tpl.nameZh, smiles: tpl.smiles });
                        onClose();
                      }}
                      className="flex-1 py-1 rounded border text-[11px] transition-colors"
                      style={{
                        background: 'var(--cb-toggle-on-bg)',
                        borderColor: 'var(--cb-toggle-on-border)',
                        color: 'var(--cb-toggle-on-fg)',
                      }}
                      title="进入 2D 编辑器贴附/并环模式"
                    >
                      贴附/并环
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {modalTab === 'peptide' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-5 max-w-2xl space-y-4">
            <div className="text-xs text-slate-400">
              支持 20 种天然 L-氨基酸单字母（如 <span className="font-mono cb-text-accent">AGFV</span>、<span className="font-mono cb-text-accent">RGD</span>、<span className="font-mono cb-text-accent">YGGFL</span>）或三字母连字符写法（<span className="font-mono cb-text-accent">Ala-Gly-Phe-Val</span>）。
            </div>
            <div className="space-y-2">
              <label className="text-xs text-slate-300 font-medium">肽链序列 (N → C)</label>
              <input
                value={pepSeq}
                onChange={(e) => setPepSeq(e.target.value)}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 font-mono text-xs text-slate-100 focus:outline-none focus:cb-border-accent"
                placeholder="例如 AGFV 或 Ala-Gly-Phe-Val"
                autoFocus
              />
              <div className="flex items-center gap-4 pt-1 text-xs text-slate-300">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={pepNAcetyl} onChange={(e) => setPepNAcetyl(e.target.checked)} />
                  N-端乙酰化 (Ac-)
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={pepCAmide} onChange={(e) => setPepCAmide(e.target.checked)} />
                  C-端酰胺化 (-NH₂)
                </label>
              </div>
            </div>
            {peptidePreview.ok ? (
              <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-3">
                <div className="font-mono text-xs cb-text-accent">{peptidePreview.data.sequence3}</div>
                <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                  <div className="p-2 rounded bg-slate-900"><div className="text-[10px] text-slate-400">MW</div><div>{peptidePreview.data.approxMw.toFixed(1)}</div></div>
                  <div className="p-2 rounded bg-slate-900"><div className="text-[10px] text-slate-400">等电点 pI</div><div className="cb-text-success">{peptidePreview.data.isoelectricPoint}</div></div>
                  <div className="p-2 rounded bg-slate-900"><div className="text-[10px] text-slate-400">净电荷 pH7.4</div><div className="cb-text-warn">{peptidePreview.data.netChargePh74 >= 0 ? '+' : ''}{peptidePreview.data.netChargePh74}</div></div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void insertTemplateSmiles(
                      `多肽 ${peptidePreview.data.sequence3}`,
                      peptidePreview.data.smiles,
                      `多肽构建器 (MW=${peptidePreview.data.approxMw.toFixed(1)}, pI=${peptidePreview.data.isoelectricPoint})`
                    );
                    onClose();
                  }}
                  className="w-full py-2 rounded-md cb-btn-primary font-semibold"
                >
                  生成多肽 2D/3D 结构到画布
                </button>
              </div>
            ) : peptidePreview.empty ? (
              <div className="p-3 rounded bg-slate-950/60 border border-slate-800 text-slate-400 text-xs">
                输入 1 字母或 3 字母氨基酸序列后，此处将实时显示分子量、等电点 pI 与生成按钮。
              </div>
            ) : (
              <div className="p-2.5 rounded cb-bg-danger-soft border cb-border-danger-soft cb-text-danger text-xs">
                {peptidePreview.error}
              </div>
            )}
          </div>
        )}

        {modalTab === 'nucleic' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-5 max-w-2xl space-y-4">
            <div className="text-xs text-slate-400">
              自动按 5&apos;→3&apos; 磷酸二酯键构建 DNA / RNA 寡核苷酸骨架与手性核糖，同时估算 GC% 与 Wallace 解链温度 Tₘ。
            </div>
            <div className="flex gap-2">
              {(['DNA', 'RNA'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setNucKind(k);
                    if (k === 'RNA') setNucSeq((s) => s.replace(/T/gi, 'U'));
                    else setNucSeq((s) => s.replace(/U/gi, 'T'));
                  }}
                  className={`flex-1 py-1.5 rounded text-xs font-semibold ${nucKind === k ? 'cb-block-active' : 'bg-slate-800 text-slate-300'}`}
                >
                  {k}
                </button>
              ))}
            </div>
            <input
              value={nucSeq}
              onChange={(e) => setNucSeq(e.target.value.toUpperCase())}
              className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 font-mono text-xs text-slate-100 focus:outline-none focus:cb-border-accent"
              placeholder={nucKind === 'DNA' ? '例如 ATGC' : '例如 AUGC'}
              autoFocus
            />
            {nucleicPreview.ok ? (
              <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-3">
                <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                  <div className="p-2 rounded bg-slate-900"><div className="text-[10px] text-slate-400">MW</div><div>{nucleicPreview.data.approxMw.toFixed(1)}</div></div>
                  <div className="p-2 rounded bg-slate-900"><div className="text-[10px] text-slate-400">GC 含量</div><div className="cb-text-accent">{nucleicPreview.data.gcPercent}%</div></div>
                  <div className="p-2 rounded bg-slate-900"><div className="text-[10px] text-slate-400">估算 Tₘ</div><div className="cb-text-warn">{nucleicPreview.data.tmCelsius} °C</div></div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void insertTemplateSmiles(
                      `${nucleicPreview.data.kind} 5'-${nucleicPreview.data.sequence}-3'`,
                      nucleicPreview.data.smiles,
                      `核酸构建器 (${nucleicPreview.data.kind}, GC=${nucleicPreview.data.gcPercent}%)`
                    );
                    onClose();
                  }}
                  className="w-full py-2 rounded-md cb-btn-primary font-semibold"
                >
                  生成寡核苷酸 2D/3D 结构到画布
                </button>
              </div>
            ) : nucleicPreview.empty ? (
              <div className="p-3 rounded bg-slate-950/60 border border-slate-800 text-slate-400 text-xs">
                输入 5&apos;→3&apos; 碱基序列后，此处将实时计算 MW、GC% 与估算 Tₘ。
              </div>
            ) : (
              <div className="p-2.5 rounded cb-bg-danger-soft border cb-border-danger-soft cb-text-danger text-xs">
                {nucleicPreview.error}
              </div>
            )}
          </div>
        )}

        {modalTab === 'substances' && (<>
        {/* 统一搜索与联网候选检索栏 */}
        <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-950/50 space-y-2">
          <form onSubmit={(e) => void handleOnlineSearchCandidates(e)} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                {...searchInputProps}
                placeholder="搜索中文/英文名、CAS、SMILES，回车可联网检索候选"
                className="cb-search-input w-full pl-8 pr-3 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:cb-border-accent"
                autoFocus
              />
            </div>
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

          {/* 正交多选筛选栏：红组本体 | 蓝组角色 | 黑组相态 + 动态交集二级行 */}
          <SubstanceFilterBar
            filter={filter}
            onChange={setFilter}
            dynamicSubcategories={dynamicSubcategories}
          />
        </div>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 min-w-0">
          <div className="space-y-3">
            {/* 1. 离线 IUPAC 逆向解析候选 */}
            {offlineIupacHit && (
              <div className="rounded-lg border cb-border-success-soft cb-bg-success-soft px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold cb-text-success truncate">
                    离线 IUPAC 逆向解析候选：{offlineIupacHit.name}
                  </div>
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono cb-text-success truncate">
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
                  className="shrink-0 px-2.5 py-1 rounded cb-bg-success-soft hover:cb-bg-success-soft-hover border cb-border-success-soft cb-text-success text-xs font-medium"
                >
                  加入画布
                </button>
              </div>
            )}

            {/* 2. 联网 / 结构解析候选栏（绝不静默直接加入画布） */}
            {(onlineLoading || onlineCandidates.length > 0 || onlineNotice) && (
              <div className="rounded-lg border cb-border-accent-soft cb-bg-accent-soft p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  <span className="font-semibold cb-text-accent inline-flex items-center gap-1.5">
                    {onlineLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin cb-text-accent" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 cb-text-accent" />
                    )}
                    {onlineLoading
                      ? `正在联网检索 PubChem / OPSIN 解析「${qTrim}」…`
                      : <CbDotText text={`在线 / 结构解析候选（${onlineCandidates.length} 条 · 请核对后手动加入画布）`} />}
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
                      <Loader2 className="w-3.5 h-3.5 animate-spin cb-text-accent" />
                      <span>正在检索离线全库（+{(sqliteStats?.tier1Count ?? 0).toLocaleString()} 条）…</span>
                    </>
                  ) : isManualExpanded || !hasStrongTier0Hit ? (
                    <>
                      <Database className="w-3.5 h-3.5 cb-text-accent" />
                      <span>
                        已检索离线全库：核心精选 {localList.length} 条
                        {extraTier1Items.length > 0
                          ? ` + 扩展全库新增 ${extraTier1Items.length} 条（已置顶显示）`
                          : <CbChip className="ml-1">扩展全库无更多匹配</CbChip>}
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
                <Loader2 className="w-4 h-4 animate-spin cb-text-accent" />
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
                  <CbDotText text={`加载更多（已显示 ${visibleKbItems.length} / ${mergedOfflineList.length.toLocaleString()} 条 · 每次 +${gridCols * ROWS_PER_PAGE} 条）`} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 单击卡片展开的物质完整详情面板 */}
        {selectedEntry && (() => {
          const isFav = Boolean(
            selectedEntry.smiles &&
              favoriteKeySet.has(favoriteSubstanceKey({ smiles: selectedEntry.smiles, nameZh: selectedEntry.nameZh }))
          );
          const isOnline = selectedEntry.source === 'pubchem';
          const isTier1 = selectedEntry.source === 'sqlite' && (selectedEntry.tier ?? 1) > 0;
          const isStub = !isOnline && !isTier1 && isAutoImportedSubstanceStub(selectedEntry);
          const srcTag = isOnline ? (selectedEntry.dataSource || 'PubChem') : isTier1 ? '扩展' : isStub ? '收录' : '精选';
          const hasValue = (v?: string) => Boolean(v && v.trim() && v.trim() !== '—' && v.trim() !== '-');
          return (
            <aside className="w-full md:w-[340px] lg:w-[380px] max-h-[46%] md:max-h-none shrink-0 border-t md:border-t-0 md:border-l border-slate-800 bg-slate-950/90 flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${isOnline || isTier1 || isStub ? 'cb-pill-accent' : 'cb-pill-success'}`}>
                      {srcTag}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {(() => {
                        const m = classifySubstance(selectedEntry);
                        return [m.domain, m.domainSub, m.state298K ? `(${m.state298K})` : ''].filter(Boolean).join(' · ');
                      })()}
                    </span>
                    {hasValue(selectedEntry.formula) && (
                      <span className="cb-pill-accent font-mono text-[11px] px-1.5 py-0.5 rounded">
                        {selectedEntry.formula}
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100 leading-snug break-words">
                    {selectedEntry.nameZh}
                  </h3>
                  {hasValue(selectedEntry.nameEn) && selectedEntry.nameEn !== selectedEntry.nameZh && (
                    <div className="text-xs text-slate-400 break-words leading-snug">
                      {selectedEntry.nameEn}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEntry(null)}
                  title="收起详情"
                  className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-xs">
                {/* 别名 */}
                {selectedEntry.aliases && selectedEntry.aliases.length > 0 && (
                  <div>
                    <div className="text-[11px] text-slate-500 mb-1">别名</div>
                    <div className="flex flex-wrap gap-1">
                      {selectedEntry.aliases.map((al) => (
                        <span
                          key={al}
                          className="px-1.5 py-0.5 rounded bg-slate-800/80 border border-slate-700/70 text-slate-300 text-[11px]"
                        >
                          {al}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* 基础理化参数 */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                    <div className="text-[10px] text-slate-500">CAS 号</div>
                    <div className="font-mono text-slate-200 mt-0.5 break-all">{selectedEntry.cas || '—'}</div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                    <div className="text-[10px] text-slate-500">分子量 (MW)</div>
                    <div className="font-mono text-slate-200 mt-0.5">
                      {selectedEntry.mw > 0 ? `${selectedEntry.mw.toFixed(2)} g/mol` : '—'}
                    </div>
                  </div>
                  {hasValue(selectedEntry.mpC) && (
                    <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                      <div className="text-[10px] text-slate-500">熔点</div>
                      <div className="text-slate-200 mt-0.5 break-words">{selectedEntry.mpC}</div>
                    </div>
                  )}
                  {hasValue(selectedEntry.bpC) && (
                    <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                      <div className="text-[10px] text-slate-500">沸点</div>
                      <div className="text-slate-200 mt-0.5 break-words">{selectedEntry.bpC}</div>
                    </div>
                  )}
                  {hasValue(selectedEntry.density) && (
                    <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                      <div className="text-[10px] text-slate-500">密度</div>
                      <div className="text-slate-200 mt-0.5 break-words">{selectedEntry.density}</div>
                    </div>
                  )}
                  {hasValue(selectedEntry.pka) && (
                    <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                      <div className="text-[10px] text-slate-500">pKa</div>
                      <div className="text-slate-200 mt-0.5 break-words">{selectedEntry.pka}</div>
                    </div>
                  )}
                </div>

                {/* 溶解性 */}
                {hasValue(selectedEntry.solubility) && (
                  <div className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800">
                    <div className="text-[11px] text-slate-500 mb-1">溶解性</div>
                    <div className="text-slate-200 leading-relaxed break-words">{selectedEntry.solubility}</div>
                  </div>
                )}

                {/* SMILES */}
                {hasValue(selectedEntry.smiles) && (
                  <div className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-[11px] text-slate-500">SMILES</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof navigator !== 'undefined' && navigator.clipboard) {
                            void navigator.clipboard.writeText(selectedEntry.smiles);
                            setCopiedSmiles(true);
                            setTimeout(() => setCopiedSmiles(false), 1500);
                          }
                        }}
                        className="inline-flex items-center gap-1 text-[11px] cb-text-accent hover:cb-text-accent"
                      >
                        {copiedSmiles ? <Check className="w-3 h-3 cb-text-success" /> : <Copy className="w-3 h-3" />}
                        {copiedSmiles ? '已复制' : '复制'}
                      </button>
                    </div>
                    <div className="font-mono text-[11px] cb-text-success break-all select-text">
                      {selectedEntry.smiles}
                    </div>
                  </div>
                )}

                {/* 典型用途 */}
                {hasValue(selectedEntry.typicalUses) && (
                  <div className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800">
                    <div className="text-[11px] text-slate-500 mb-1">{uiLocale === 'en' ? 'Typical Uses & Properties' : '典型用途与性质'}</div>
                    <p className="text-slate-200 leading-relaxed whitespace-pre-wrap break-words" data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>
                      {selectedEntry.typicalUses}
                    </p>
                  </div>
                )}

                {/* GHS 危害与安全提示 */}
                {(selectedEntry.ghsHazards.length > 0 || hasValue(selectedEntry.safetyTips)) && (
                  <div className="p-2.5 rounded-lg cb-bg-danger-soft border cb-border-danger-soft space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium cb-text-danger">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>{uiLocale === 'en' ? 'Hazards & Safety Notes' : '危害与安全提示'}</span>
                    </div>
                    {selectedEntry.ghsHazards.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {selectedEntry.ghsHazards.map((h) => (
                          <span key={h} className="cb-pill-danger px-1.5 py-0.5 rounded text-[11px]">
                            {h}
                          </span>
                        ))}
                      </div>
                    )}
                    {hasValue(selectedEntry.safetyTips) && (
                      <p className="text-slate-200 leading-relaxed whitespace-pre-wrap break-words" data-i18n-skip={uiLocale === 'en' ? 'true' : undefined}>
                        {selectedEntry.safetyTips}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-950 flex items-center gap-2">
                {selectedEntry.smiles && (
                  <button
                    type="button"
                    onClick={() =>
                      toggleFavoriteSubstance({
                        id: selectedEntry.id,
                        nameZh: selectedEntry.nameZh,
                        nameEn: selectedEntry.nameEn,
                        smiles: selectedEntry.smiles,
                        formula: selectedEntry.formula,
                        cas: selectedEntry.cas,
                        mw: selectedEntry.mw,
                        category: selectedEntry.category,
                      })
                    }
                    className={`cb-btn-secondary inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md ${
                      isFav ? 'cb-text-warn' : ''
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" fill={isFav ? 'currentColor' : 'none'} />
                    {isFav ? '已收藏' : '收藏'}
                  </button>
                )}
                {selectedEntry.smiles && (
                  <button
                    type="button"
                    onClick={() => {
                      const q = selectedEntry.nameZh || selectedEntry.cas || selectedEntry.nameEn || query;
                      onClose();
                      openEncyclopediaAtlasModal({ tab: 'encyclopedia', query: q });
                    }}
                    className="cb-btn-crisp inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md"
                    title="在百科图谱中查看完整档案与机理关联"
                  >
                    百科图谱
                  </button>
                )}
                <button
                  type="button"
                  disabled={!selectedEntry.smiles}
                  onClick={() => void handleInsertSubstance(selectedEntry)}
                  className="cb-btn-primary flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md font-semibold disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  加入画布
                </button>
              </div>
            </aside>
          );
        })()}
        </div>
        </>)}

        <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-3 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
          <span className="inline-flex items-center gap-1.5 truncate">
            <Sparkles className="w-3.5 h-3.5 cb-text-warn shrink-0" />
            {addedCount > 0 ? (
              <span className="cb-text-success font-medium truncate">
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
