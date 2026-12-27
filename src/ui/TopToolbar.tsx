import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Atom,
  BookOpen,
  Box,
  Camera,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FlaskConical,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Globe,
  Grid3X3,
  Hexagon,
  Layers,
  LayoutGrid,
  MoveHorizontal,
  PenTool,
  Plus,
  Radiation,
  RotateCcw,
  Save,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Shuffle,
  Star,
  Terminal,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import { isTauriRuntime, saveTextFile } from '../kernel/kernelBridge';
import { useImeSearchQuery } from './useImeSearchQuery';
import { tr } from '../i18n/ui';
import {
  TOOLBOX_GROUPS,
  getToolboxGroupLabel,
  getToolboxToolDesc,
  getToolboxToolLabel,
  type ToolboxIconName,
  type ToolboxToolId,
} from './toolboxRegistry';
import { HealthCheckPanel } from './HealthCheckPanel';
import { exportV2000Molfile } from '../kernel/dagAndExport';
import {
  generateElnMarkdown,
  generateElnPrintableHtml,
  generateElnStoichCsv,
} from '../kernel/elnExport';
import { computeSummary } from '../kernel/localKernel';
import { formatDisplayFormulaSubscript } from '../kernel/physicalStateEngine';
import { computeRuntimeEdition, isMobileRuntime } from '../kernel/runtimeEdition';
import {
  ensureExtendedSubstancesLoaded,
  lookupPubChem,
  searchLocalSubstances,
  searchSqliteSubstances,
  type SubstanceEntryWithSource,
} from '../kernel/substanceEncyclopedia';
import { CarbeneLogo } from './CarbeneLogo';
import {
  favoriteSubstanceKey,
  useWorkspaceStore,
} from '../store/useWorkspaceStore';
import {
  DEFAULT_SLOT_DOCKED_SIZE,
  SLOT_WIDGET_IDS,
  getSlotLabel,
  getWidgetLabel,
  type WorkspaceWidgetId,
} from '../store/workspaceLayout';

export const TopToolbar: React.FC = () => {
  const locale = useWorkspaceStore((s) => s.locale);
  const doc = useWorkspaceStore((s) => s.doc);
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const closeNodeEditor = useWorkspaceStore((s) => s.closeNodeEditor);
  const newTab = useWorkspaceStore((s) => s.newTab);
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const newProject = useWorkspaceStore((s) => s.newProject);
  const saveProjectBundle = useWorkspaceStore((s) => s.saveProjectBundle);
  const activeEditingNode = editingNodeId
    ? doc.nodes.find((n) => n.id === editingNodeId) || doc.nodes[0]
    : null;
  const activeEditingSummary = activeEditingNode ? computeSummary(activeEditingNode.graph) : null;

  const computeQueueProgress = useWorkspaceStore((s) => s.computeQueueProgress);
  const cancelComputeQueue = useWorkspaceStore((s) => s.cancelComputeQueue);
  const isRefiningTrajectoryXtb = useWorkspaceStore((s) => s.isRefiningTrajectoryXtb);
  const statusLightFlash = useWorkspaceStore((s) => s.statusLightFlash);
  const activeTasks = useWorkspaceStore((s) => s.activeTasks);
  const flashStatusLight = useWorkspaceStore((s) => s.flashStatusLight);
  const statusHistory = useWorkspaceStore((s) => s.statusHistory);
  const clearStatusHistory = useWorkspaceStore((s) => s.clearStatusHistory);
  const [statusFilter, setStatusFilter] = useState<'all' | 'working' | 'success' | 'warning' | 'error'>('all');
  const [statusPopoverTab, setStatusPopoverTab] = useState<'tasks' | 'health'>('tasks');
  const [copiedLogs, setCopiedLogs] = useState(false);
  const wasWorkingRef = useRef(false);
  useEffect(() => {
    const working = Boolean(computeQueueProgress.active || isRefiningTrajectoryXtb);
    if (wasWorkingRef.current && !working) {
      flashStatusLight('success', '已完成');
    }
    wasWorkingRef.current = working;
  }, [computeQueueProgress.active, isRefiningTrajectoryXtb, flashStatusLight]);
  const workspaceLayout = useWorkspaceStore((s) => s.workspaceLayout);
  const toggleSlot = useWorkspaceStore((s) => s.toggleSlot);
  const setWidgetEnabled = useWorkspaceStore((s) => s.setWidgetEnabled);
  const setSlotDockedSize = useWorkspaceStore((s) => s.setSlotDockedSize);
  const resetWorkspaceLayout = useWorkspaceStore((s) => s.resetWorkspaceLayout);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const editorViewMode = useWorkspaceStore((s) => s.editorViewMode);
  const batchCount = useWorkspaceStore((s) => s.batchRows.length);
  const favoriteSubstances = useWorkspaceStore((s) => s.favoriteSubstances);
  const toggleFavoriteSubstance = useWorkspaceStore((s) => s.toggleFavoriteSubstance);
  const removeFavoriteSubstance = useWorkspaceStore((s) => s.removeFavoriteSubstance);
  const setShowQuickAddModal = useWorkspaceStore((s) => s.setShowQuickAddModal);
  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const kbSqliteStats = useWorkspaceStore((s) => s.kbSqliteStats);
  const runtimePlatform = useWorkspaceStore((s) => s.runtimePlatform);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const graphEditModelStatus = useWorkspaceStore((s) => s.graphEditModelStatus);
  const onnxSuiteStatus = useWorkspaceStore((s) => s.onnxSuiteStatus);

  const setShowExportModal = useWorkspaceStore((s) => s.setShowExportModal);
  const setExportModalTab = useWorkspaceStore((s) => s.setExportModalTab);
  const setShowThemeModal = useWorkspaceStore((s) => s.setShowThemeModal);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const openEncyclopediaAtlasModal = useWorkspaceStore((s) => s.openEncyclopediaAtlasModal);
  const setShowOcsrModal = useWorkspaceStore((s) => s.setShowOcsrModal);
  const setShowRetroModal = useWorkspaceStore((s) => s.setShowRetroModal);
  const toggleBatchDrawer = useWorkspaceStore((s) => s.toggleBatchDrawer);
  const openQuantumModal = useWorkspaceStore((s) => s.openQuantumModal);
  const setShowPhaseModal = useWorkspaceStore((s) => s.setShowPhaseModal);
  const setShowMacroLabModal = useWorkspaceStore((s) => s.setShowMacroLabModal);
  const setShowCrystalModal = useWorkspaceStore((s) => s.setShowCrystalModal);
  const setShowIsomerModal = useWorkspaceStore((s) => s.setShowIsomerModal);
  const openWorkbenchModal = useWorkspaceStore((s) => s.openWorkbenchModal);
  const openNuclearModal = useWorkspaceStore((s) => s.openNuclearModal);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);

  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);
  const saveCurrentProject = useWorkspaceStore((s) => s.saveCurrentProject);
  const saveCurrentProjectAs = useWorkspaceStore((s) => s.saveCurrentProjectAs);
  const saveAllProjects = useWorkspaceStore((s) => s.saveAllProjects);
  const saveAllProjectsAs = useWorkspaceStore((s) => s.saveAllProjectsAs);
  const activeTabFilePath = useWorkspaceStore(
    (s) => s.tabs.find((t) => t.id === s.activeTabId)?.filePath ?? null
  );

  const [openMenu, setOpenMenu] = useState<
    'new' | 'save' | 'export' | 'favorites' | 'components' | 'tools' | 'status' | null
  >(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const leftMenuRef = useRef<HTMLDivElement>(null);
  const portalMenuRef = useRef<HTMLDivElement>(null);
  const newBtnRef = useRef<HTMLButtonElement>(null);
  const saveBtnRef = useRef<HTMLButtonElement>(null);
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const favBtnRef = useRef<HTMLButtonElement>(null);
  const compBtnRef = useRef<HTMLButtonElement>(null);
  const toolsBtnRef = useRef<HTMLButtonElement>(null);
  const statusBtnRef = useRef<HTMLButtonElement>(null);
  const brandGroupRef = useRef<HTMLDivElement>(null);
  const fileOpsGroupRef = useRef<HTMLDivElement>(null);
  const toolOpsGroupRef = useRef<HTMLDivElement>(null);
  const [symmetricStatusWidth, setSymmetricStatusWidth] = useState<number>(108);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const computeMenuPos = (which: 'new' | 'save' | 'export' | 'favorites' | 'components' | 'tools' | 'status') => {
    const btn =
      which === 'new'
        ? newBtnRef.current
        : which === 'save'
          ? saveBtnRef.current
          : which === 'export'
            ? exportBtnRef.current
            : which === 'favorites'
              ? favBtnRef.current
              : which === 'components'
                ? compBtnRef.current
                : which === 'tools'
                  ? toolsBtnRef.current
                  : statusBtnRef.current;
    if (!btn) return null;
    const rect = btn.getBoundingClientRect();
    if (which === 'new' || which === 'save' || which === 'export') {
      return {
        top: Math.round(rect.bottom + 6),
        left: Math.max(8, Math.round(rect.left)),
      };
    }
    return {
      top: Math.round(rect.bottom + 6),
      right: Math.max(8, Math.round(window.innerWidth - rect.right)),
    };
  };

  const toggleHeaderMenu = (which: 'new' | 'save' | 'export' | 'favorites' | 'components' | 'tools' | 'status') => {
    if (openMenu === which) {
      setOpenMenu(null);
      setMenuPos(null);
      return;
    }
    setMenuPos(computeMenuPos(which));
    setOpenMenu(which);
  };

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        menuContainerRef.current?.contains(target) ||
        leftMenuRef.current?.contains(target) ||
        portalMenuRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
      setMenuPos(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setMenuPos(null);
      }
    };
    const onResize = () => {
      setMenuPos(computeMenuPos(openMenu));
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [openMenu]);

  const {
    inputValue: quickInput,
    query: quickQuery,
    setQuery: setQuickQuery,
    inputProps: quickInputProps,
  } = useImeSearchQuery('', 120);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeCandIdx, setActiveCandIdx] = useState(-1);
  const [sqliteCands, setSqliteCands] = useState<SubstanceEntryWithSource[]>([]);
  const [onlineCand, setOnlineCand] = useState<SubstanceEntryWithSource | null>(null);
  const [onlineSearching, setOnlineSearching] = useState(false);
  const [onlineNotice, setOnlineNotice] = useState<string | null>(null);
  const [kbLoadedRev, setKbLoadedRev] = useState(0);
  const [dropdownRect, setDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const searchFormRef = useRef<HTMLFormElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const isDesktop = isTauriRuntime();

  useEffect(() => {
    void ensureExtendedSubstancesLoaded().then(() => setKbLoadedRev((v) => v + 1));
  }, []);

  const favoriteKeySet = useMemo(
    () => new Set(favoriteSubstances.map((f) => favoriteSubstanceKey(f))),
    [favoriteSubstances]
  );

  const isSmilesLikeQuery = (raw: string): boolean => {
    const t = raw.trim();
    if (!t || /\s/.test(t) || /[\u4e00-\u9fff]/.test(t)) return false;
    // 排除纯 CAS 号（如 25067-58-7）
    if (/^\d{2,7}-\d{2}-\d$/.test(t)) return false;
    // 含明显 SMILES 语法符（方括号/双键/三键/手性/@）且全部为合法 SMILES 字符时，禁止模糊候选劫持
    return /^[A-Za-z0-9@+\-[\]()\\/#=%.]+$/.test(t) && /[=#[\]@\\/]/.test(t);
  };

  const localCands = useMemo<SubstanceEntryWithSource[]>(() => {
    if (quickQuery.length === 0) return [];
    const q = quickQuery.trim();
    void kbLoadedRev;
    // 输入纯空格时视作通配所有物质，展示全部候选前 20 条
    if (!q) {
      return searchLocalSubstances('', 'all', 20)
        .map((item) => ({ ...item, source: 'builtin' as const }));
    }
    if (isSmilesLikeQuery(q)) return [];
    return searchLocalSubstances(q, 'all', 8)
      .map((item) => ({ ...item, source: 'builtin' as const }));
  }, [quickQuery, kbLoadedRev]);

  useEffect(() => {
    const q = quickQuery.trim();
    if (!q || !dropdownOpen || isSmilesLikeQuery(q)) {
      setSqliteCands([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchSqliteSubstances(q, 'all', 6)
        .then((rows) => {
          if (!cancelled) setSqliteCands(rows);
        })
        .catch(() => {
          if (!cancelled) setSqliteCands([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [quickQuery, dropdownOpen]);

  useEffect(() => {
    setOnlineCand(null);
    setOnlineNotice(null);
  }, [quickQuery]);

  const handleTopOnlineSearch = async () => {
    const q = (quickInput || quickQuery).trim();
    if (!q) {
      setOnlineNotice('请先输入中文/英文名、CAS 号或 SMILES 再联网搜索');
      return;
    }
    setOnlineSearching(true);
    setOnlineNotice(null);
    try {
      const hit = await lookupPubChem(q);
      if (hit) {
        setOnlineCand(hit);
        setDropdownOpen(true);
        setActiveCandIdx(0);
      } else {
        setOnlineCand(null);
        setOnlineNotice(`PubChem / Wikidata 均未命中「${q}」，可尝试英文名、CAS 号或直接按 Enter 解析 SMILES`);
      }
    } catch {
      setOnlineCand(null);
      setOnlineNotice('联网检索失败（请检查网络连接）');
    } finally {
      setOnlineSearching(false);
    }
  };

  const mergedCandidates = useMemo<SubstanceEntryWithSource[]>(() => {
    const seen = new Set<string>();
    const out: SubstanceEntryWithSource[] = [];
    const limit = quickQuery.trim().length === 0 ? 20 : 10;
    const rawList = onlineCand ? [onlineCand, ...localCands, ...sqliteCands] : [...localCands, ...sqliteCands];
    for (const item of rawList) {
      const key = `${(item.smiles || '').trim().toLowerCase()}|${item.nameZh}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= limit) break;
    }
    return out;
  }, [onlineCand, localCands, sqliteCands, quickQuery]);

  const syncDropdownRect = () => {
    const el = searchFormRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setDropdownRect({
      top: Math.round(rect.bottom + 4),
      left: Math.round(rect.left),
      width: Math.round(rect.width),
    });
  };

  useEffect(() => {
    if (!dropdownOpen) return;
    syncDropdownRect();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (searchFormRef.current?.contains(target) || dropdownRef.current?.contains(target)) return;
      setDropdownOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', syncDropdownRect);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', syncDropdownRect);
    };
  }, [dropdownOpen]);

  const handleSelectCandidate = async (entry: SubstanceEntryWithSource) => {
    setDropdownOpen(false);
    setActiveCandIdx(-1);
    setLookupError(null);
    setSearching(true);
    try {
      if (entry.smiles) {
        await insertTemplateSmiles(
          entry.nameZh || entry.nameEn,
          entry.smiles,
          `CAS ${entry.cas || '—'} | ${entry.formula || '—'} | MW ${entry.mw > 0 ? entry.mw.toFixed(2) : '—'}`
        );
        setQuickQuery('');
      } else {
        const ok = await importByNameOrSmiles(entry.nameZh || entry.nameEn || entry.cas);
        if (ok) {
          setQuickQuery('');
        } else {
          setLookupError(useWorkspaceStore.getState().statusMessage || '解析失败');
          syncDropdownRect();
          setDropdownOpen(true);
        }
      }
    } finally {
      setSearching(false);
    }
  };

  const handleQuickLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dropdownOpen && activeCandIdx >= 0 && activeCandIdx < mergedCandidates.length) {
      await handleSelectCandidate(mergedCandidates[activeCandIdx]);
      return;
    }
    const q = (quickInput || quickQuery).trim();
    if (!q) return;
    setActiveCandIdx(-1);
    setLookupError(null);
    setSearching(true);
    try {
      const ok = await importByNameOrSmiles(q);
      if (ok) {
        setDropdownOpen(false);
        setQuickQuery('');
      } else {
        // 解析失败时保留用户输入并弹出清晰错误提示，绝不静默清空输入框
        setLookupError(useWorkspaceStore.getState().statusMessage || `无法解析「${q}」`);
        syncDropdownRect();
        setDropdownOpen(true);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleOpenFile = async () => {
    await useWorkspaceStore.getState().openLocalChemFileFromDialog();
  };

  const edition = computeRuntimeEdition({
    isDesktop,
    isMobile: isMobileRuntime(runtimePlatform),
    capabilities,
    kbSqliteStats,
    reactionModelStatus,
    graphEditModelStatus,
    onnxSuiteStatus,
  });

  // 精确对称顶栏计算：保证左右两栏「Logo/版本徽标 → 新建」与「控制台 → 状态指示器」间距在任意分辨率/横竖屏下严格相等
  useEffect(() => {
    const updateWidth = () => {
      if (editingNodeId) {
        setSymmetricStatusWidth((prev) => (prev === 108 ? prev : 108));
        return;
      }
      const brandEl = brandGroupRef.current;
      const fileEl = fileOpsGroupRef.current;
      const toolEl = toolOpsGroupRef.current;
      if (!brandEl || !fileEl || !toolEl) return;
      const wBrand = brandEl.getBoundingClientRect().width;
      const wFile = fileEl.getBoundingClientRect().width;
      const wTool = toolEl.getBoundingClientRect().width;
      if (wBrand <= 0 || wFile <= 0 || wTool <= 0) return;
      const colW = menuContainerRef.current?.getBoundingClientRect().width ?? 0;
      const exactW = Math.round(wBrand + wFile - wTool);
      const maxNoOverflow = colW > 0 ? Math.max(88, Math.floor(colW - wTool - 8)) : 200;
      const next = Math.max(88, Math.min(200, maxNoOverflow, exactW));
      setSymmetricStatusWidth((prev) => (prev === next ? prev : next));
    };

    updateWidth();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateWidth) : null;
    if (ro) {
      if (brandGroupRef.current) ro.observe(brandGroupRef.current);
      if (fileOpsGroupRef.current) ro.observe(fileOpsGroupRef.current);
      if (toolOpsGroupRef.current) ro.observe(toolOpsGroupRef.current);
      if (menuContainerRef.current) ro.observe(menuContainerRef.current);
    }
    window.addEventListener('resize', updateWidth);
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) updateWidth();
    });
    return () => {
      cancelled = true;
      ro?.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, [editingNodeId, favoriteSubstances.length, edition.id, workspaceLayout.layoutMode]);

  const editionPlatform = edition.id.startsWith('desktop')
    ? 'Desktop'
    : edition.id.startsWith('mobile')
      ? 'Mobile'
      : 'Web';
  const editionTier = edition.id === 'web-demo'
    ? 'Demo'
    : edition.id.endsWith('-extended')
      ? 'Extended'
      : edition.id.endsWith('-standard')
        ? 'Standard'
        : 'Lite';
  const editionTierClass =
    editionTier === 'Demo'
      ? 'cb-tier-demo'
      : editionTier === 'Extended'
        ? 'cb-tier-gold'
        : editionTier === 'Standard'
          ? 'cb-tier-silver'
          : 'cb-tier-bronze';

  return (
    <header className="cb-header-bar cb-topbar min-h-12 shrink-0 bg-slate-900/95 px-2 sm:px-3 pt-[env(safe-area-inset-top)] items-center select-none min-w-0 overflow-x-auto">
      {/* 左侧（1fr，justify-between）：品牌贴最左，文件操作贴搜索框左侧，与右侧到搜索框间距恒等 */}
      <div className="cb-topbar-left w-full flex items-center justify-between gap-2 min-w-0">
        <div ref={brandGroupRef} className="cb-poster-brand flex items-center gap-2 pl-1.5 pr-0 h-8 shrink-0">
          <CarbeneLogo size={22} className="shrink-0" />
          <div className="leading-none hidden sm:flex flex-col justify-center gap-0.5">
            <div className="cb-poster-title text-xs font-bold tracking-wider uppercase">Carbene</div>
            <div className="cb-poster-ver text-[calc(0.5625rem*var(--cb-text-scale))] font-mono">v{__APP_VERSION__}</div>
          </div>
          <button
            type="button"
            onClick={() => openEnginesModal()}
            title={edition.tooltip}
            data-runtime-edition={edition.id}
            className="cb-topbar-hide-mobile cb-edition-group shrink-0 hover:opacity-90 transition-opacity"
          >
            <span className="cb-edition-platform px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-bold uppercase tracking-wider">
              {editionPlatform}
            </span>
            <span className={`${editionTierClass} px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-bold tracking-tight`}>
              {editionTier}
            </span>
          </button>
        </div>

        <div ref={fileOpsGroupRef} className="flex items-center gap-1 shrink-0">

        {editingNodeId ? (
          <button
            type="button"
            onClick={closeNodeEditor}
            className="cb-btn-primary inline-flex items-center gap-1 h-8 px-2.5 text-xs"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回无限画布
          </button>
        ) : (
          <>
            <div className="inline-flex items-center gap-0.5" ref={leftMenuRef}>
              <button
                ref={newBtnRef}
                type="button"
                onClick={() => toggleHeaderMenu('new')}
                className={`inline-flex items-center gap-1 h-8 px-2 text-[calc(0.75rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
                  openMenu === 'new' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
                }`}
                title="新建节点（2D / 3D）、画布或项目"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr(locale, '新建', 'New')}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleOpenFile()}
                className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-[calc(0.75rem*var(--cb-text-scale))] font-sans font-medium"
                title={tr(locale, '打开 .cproj 项目 / .r2c / .chemdoc / .mol / .sdf / Smart-PNG / Smart-SVG', 'Open .cproj / .r2c / .mol / .sdf / Smart-PNG / Smart-SVG')}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span className="cb-topbar-label">{tr(locale, '打开', 'Open')}</span>
              </button>
              <button
                ref={saveBtnRef}
                type="button"
                onClick={() => toggleHeaderMenu('save')}
                className={`inline-flex items-center gap-1 h-8 px-2 text-[calc(0.75rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
                  openMenu === 'save' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                {tr(locale, '保存', 'Save')}
              </button>
              <button
                ref={exportBtnRef}
                type="button"
                onClick={() => toggleHeaderMenu('export')}
                className={`cb-topbar-hide-mobile inline-flex items-center gap-1 h-8 px-2 text-[calc(0.75rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
                  openMenu === 'export' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                {tr(locale, '导出', 'Export')}
              </button>
            </div>
            {openMenu === 'new' &&
              menuPos &&
              createPortal(
                <div
                  ref={portalMenuRef}
                  style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, zIndex: 120 }}
                  className="cb-bauhaus-card w-56 bg-slate-900 border border-slate-700 p-1.5 space-y-0.5 text-xs font-sans text-slate-200 shadow-2xl"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      addBlankNode(undefined, undefined, undefined, false);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <PenTool className="w-3.5 h-3.5 cb-text-accent" />
                      {tr(locale, '新建 2D 节点', 'New 2D Node')}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{tr(locale, '手绘', 'Draw')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      addBlankNode(undefined, undefined, undefined, true);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Box className="w-3.5 h-3.5 cb-text-success" />
                      {tr(locale, '新建 3D 立体节点', 'New 3D Node')}
                    </span>
                    <span className="font-mono text-[10px] cb-text-success">3D</span>
                  </button>
                  <div className="my-1 border-t border-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      newTab();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Layers className="w-3.5 h-3.5 cb-text-accent" />
                      {tr(locale, '新建画布', 'New Canvas')}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">Alt+N</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      newProject();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FolderPlus className="w-3.5 h-3.5 cb-text-warn" />
                      {tr(locale, '新建项目', 'New Project')}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{tr(locale, '多画布', 'Multi-tab')}</span>
                  </button>
                </div>,
                document.body
              )}
            {openMenu === 'save' &&
              menuPos &&
              createPortal(
                <div
                  ref={portalMenuRef}
                  style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, zIndex: 120 }}
                  className="cb-bauhaus-card w-56 bg-slate-900 border border-slate-700 p-1.5 space-y-0.5 text-xs font-sans text-slate-200 shadow-2xl"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      void saveProjectBundle();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left font-medium cb-text-accent"
                  >
                    <span>{tr(locale, '保存完整项目 (.cproj)', 'Save Project (.cproj)')}</span>
                    <span className="font-mono text-[10px] cb-text-accent">{tr(locale, '全部画布+草稿', 'All Tabs')}</span>
                  </button>
                  <div className="my-1 border-t border-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      void saveCurrentProject();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>{tr(locale, '保存当前画布', 'Save Canvas')}</span>
                    <span className="font-mono text-[10px] text-slate-400">Ctrl+S</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      void saveCurrentProjectAs();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>{tr(locale, '另存为…', 'Save As…')}</span>
                    <span className="font-mono text-[10px] text-slate-400">Ctrl+Shift+S</span>
                  </button>
                  <div className="my-1 border-t border-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      void saveAllProjects();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>{tr(locale, '全部保存', 'Save All')}</span>
                    <span className="font-mono text-[10px] text-slate-400">Ctrl+Alt+S</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      void saveAllProjectsAs();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>{tr(locale, '全部另存为…', 'Save All As…')}</span>
                  </button>
                  {activeTabFilePath && (
                    <div className="px-2.5 pt-1 text-[10px] text-slate-500 truncate border-t border-slate-800 mt-1">
                      {activeTabFilePath}
                    </div>
                  )}
                </div>,
                document.body
              )}
            {openMenu === 'export' &&
              menuPos &&
              createPortal(
                <div
                  ref={portalMenuRef}
                  style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, zIndex: 120 }}
                  className="cb-bauhaus-card w-56 bg-slate-900 border border-slate-700 p-1.5 space-y-0.5 text-xs font-sans text-slate-200 shadow-2xl"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setExportModalTab('export');
                      setShowExportModal(true);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>{tr(locale, '图片导出 (PNG / SVG)', 'Export Image (PNG / SVG)')}</span>
                    <span className="font-mono text-[10px] text-slate-400">{tr(locale, '图像', 'Image')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setExportModalTab('publication');
                      setShowExportModal(true);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>{tr(locale, '期刊出版级反应式', 'Publication Scheme')}</span>
                    <span className="font-mono text-[10px] text-slate-400">ACS/RSC</span>
                  </button>
                  <div className="my-1 border-t border-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      const activeNode =
                        doc.nodes.find((n) => n.id === activeNodeId) ?? doc.nodes[0];
                      if (!activeNode) return;
                      const safe = activeNode.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'molecule';
                      void saveTextFile(
                        `${safe}.mol`,
                        'MDL V2000 Molfile (.mol)',
                        ['mol'],
                        exportV2000Molfile(activeNode.graph, activeNode.title)
                      );
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>结构文件 V2000</span>
                    <span className="font-mono text-[10px] text-slate-400">.mol</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      const safe = (doc.title || 'carbene').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
                      void saveTextFile(
                        `${safe}_eln.md`,
                        'ELN 实验记录单 (.md)',
                        ['md'],
                        generateElnMarkdown(doc)
                      );
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>实验记录单 Markdown</span>
                    <span className="font-mono text-[10px] text-slate-400">.md</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      const safe = (doc.title || 'carbene').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
                      void saveTextFile(
                        `${safe}_eln.html`,
                        '可打印实验单 (.html)',
                        ['html'],
                        generateElnPrintableHtml(doc)
                      );
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>可打印实验单 HTML</span>
                    <span className="font-mono text-[10px] text-slate-400">.html</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      const safe = (doc.title || 'carbene').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
                      void saveTextFile(
                        `${safe}_stoich.csv`,
                        '化学计量投料表 (.csv)',
                        ['csv'],
                        generateElnStoichCsv(doc)
                      );
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>化学计量投料表</span>
                    <span className="font-mono text-[10px] text-slate-400">.csv</span>
                  </button>
                </div>,
                document.body
              )}
          </>
        )}
        </div>
      </div>

      {/* 中间区域：严格居中（0px 偏移） */}
      <div className="cb-topbar-center w-full min-w-0 flex items-center gap-1.5 justify-center">
        {editingNodeId ? (
          <div className="flex items-center gap-2 min-w-0 h-8 px-3 bg-slate-950 text-xs">
            <span className="text-slate-400 shrink-0 hidden sm:inline">
              {editorViewMode === '3d' ? '3D 立体' : '2D 编辑'}
            </span>
            <span className="font-semibold text-slate-100 truncate max-w-[200px]">
              {activeEditingNode?.title ?? '未命名分子'}
            </span>
            {activeEditingNode && activeEditingSummary && (
              <span className="cb-pill-accent px-1.5 py-0.5 font-mono text-[calc(0.625rem*var(--cb-text-scale))] shrink-0">
                {formatDisplayFormulaSubscript(activeEditingNode.graph)}
              </span>
            )}
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500 hidden lg:inline truncate">
              {editorViewMode === '3d'
                ? '左侧切换元素 · 点击原子生长/成键 · 右键旋转视角'
                : '左侧浮动工具栏切换绘键/元素 · Enter 推演弯箭头'}
            </span>
          </div>
        ) : (
          <form
            ref={searchFormRef}
            onSubmit={(e) => void handleQuickLookup(e)}
            className="relative flex items-stretch gap-0 flex-1 min-w-[7rem] max-w-xl h-8 bg-slate-950"
          >
            <div className="flex items-center gap-1.5 flex-1 min-w-0 px-2.5">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={quickInput}
                onCompositionStart={quickInputProps.onCompositionStart}
                onCompositionEnd={quickInputProps.onCompositionEnd}
                onFocus={() => {
                  syncDropdownRect();
                  if (quickInput.length > 0) setDropdownOpen(true);
                }}
                onChange={(e) => {
                  quickInputProps.onChange(e);
                  const v = e.target.value;
                  setActiveCandIdx(-1);
                  setLookupError(null);
                  if (v.length > 0) {
                    syncDropdownRect();
                    setDropdownOpen(true);
                  } else {
                    setDropdownOpen(false);
                  }
                }}
                onKeyDown={(e) => {
                  if (!dropdownOpen || mergedCandidates.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveCandIdx((prev) => (prev + 1) % mergedCandidates.length);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveCandIdx((prev) => (prev <= 0 ? mergedCandidates.length - 1 : prev - 1));
                  } else if (e.key === 'Escape') {
                    setDropdownOpen(false);
                    setActiveCandIdx(-1);
                  }
                }}
                placeholder={tr(locale, '搜索分子名、CAS、SMILES 或输入空格浏览…', 'Search molecule, CAS, SMILES or press Space…')}
                className="cb-search-input flex-1 min-w-0 !bg-transparent !border-0 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              {searching && (
                <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 shrink-0">
                  解析中…
                </span>
              )}
            </div>
            {dropdownOpen &&
              quickQuery.length > 0 &&
              dropdownRect &&
              createPortal(
                <div
                  ref={dropdownRef}
                  style={{
                    position: 'fixed',
                    top: dropdownRect.top,
                    left: dropdownRect.left,
                    width: dropdownRect.width,
                    zIndex: 9999,
                  }}
                  className="cb-bauhaus-card bg-[var(--cb-surface)] text-[var(--cb-ink)] max-h-[360px] flex flex-col overflow-hidden"
                >
                  <div className="overflow-y-auto flex-1">
                    {mergedCandidates.length > 0 ? (
                      <div className="divide-y divide-[var(--cb-border)]">
                        {mergedCandidates.map((item, idx) => {
                          const isActive = idx === activeCandIdx;
                          const isFav =
                            Boolean(item.smiles) &&
                            favoriteKeySet.has(
                              favoriteSubstanceKey({ smiles: item.smiles, nameZh: item.nameZh })
                            );
                          return (
                            <div
                              key={`${item.id}-${idx}`}
                              onMouseEnter={() => setActiveCandIdx(idx)}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                void handleSelectCandidate(item);
                              }}
                              className={`w-full text-left px-3 py-1.5 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                                isActive
                                  ? 'cb-block-active'
                                  : 'hover:bg-[var(--cb-surface-alt)]'
                              }`}
                            >
                              <div className="min-w-0 flex-1 flex items-center gap-2">
                                <span className="font-semibold truncate">{item.nameZh}</span>
                                {item.nameEn && item.nameEn !== item.nameZh && (
                                  <span
                                    className={`text-[11px] truncate ${
                                      isActive ? 'opacity-85' : 'text-[var(--cb-ink-muted)]'
                                    }`}
                                  >
                                    {item.nameEn}
                                  </span>
                                )}
                              </div>
                              <div className="shrink-0 flex items-center gap-1.5 font-mono text-[11px]">
                                {item.formula && (
                                  <span
                                    className={`px-1.5 py-0.5 ${
                                      isActive
                                        ? 'bg-white/20 text-white'
                                        : 'bg-[var(--cb-surface-alt)] text-[var(--cb-ink)]'
                                    }`}
                                  >
                                    {item.formula}
                                  </span>
                                )}
                                {item.cas && (
                                  <span className={isActive ? 'opacity-85' : 'text-[var(--cb-ink-muted)]'}>
                                    {item.cas}
                                  </span>
                                )}
                                {item.smiles && (
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                    }}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      toggleFavoriteSubstance({
                                        id: item.id,
                                        nameZh: item.nameZh,
                                        nameEn: item.nameEn,
                                        smiles: item.smiles,
                                        formula: item.formula,
                                        cas: item.cas,
                                        mw: item.mw,
                                        category: item.category,
                                      });
                                    }}
                                    title={isFav ? '取消收藏' : '加入收藏夹'}
                                    className={`p-0.5 rounded transition-colors ${
                                      isFav
                                        ? 'cb-text-warn'
                                        : isActive
                                          ? 'text-white/70 hover:cb-text-warn'
                                          : 'text-[var(--cb-ink-muted)] hover:cb-text-warn'
                                    }`}
                                  >
                                    <Star className="w-3.5 h-3.5" fill={isFav ? 'currentColor' : 'none'} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="px-3 py-2 text-xs text-[var(--cb-ink-muted)]">
                        离线库未命中「{quickQuery.trim()}」
                      </div>
                    )}
                    {lookupError && (
                      <div className="px-3 py-1.5 text-[11px] cb-text-danger cb-bg-danger-soft border-t cb-border-danger-soft font-medium">
                        {lookupError}
                      </div>
                    )}
                    {onlineNotice && (
                      <div className="px-3 py-1.5 text-[11px] cb-text-warn cb-bg-warn-soft border-t cb-border-warn-soft">
                        {onlineNotice}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 border-t border-[var(--cb-border)] bg-[var(--cb-surface-alt)] flex items-center justify-between gap-2 px-2 py-1 text-[11px] text-[var(--cb-ink-muted)]">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={onlineSearching}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void handleTopOnlineSearch()}
                        className="cb-btn-secondary shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium disabled:opacity-50"
                        title="联网检索 PubChem / Wikidata 并在下拉列表展示候选"
                      >
                        <Globe className={`w-3 h-3 ${onlineSearching ? 'animate-spin' : ''}`} />
                        {onlineSearching ? '检索中…' : '联网搜索'}
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setDropdownOpen(false);
                          setShowQuickAddModal(true);
                        }}
                        className="cb-btn-secondary shrink-0 px-2 py-0.5 text-[11px] font-medium"
                      >
                        查看分类
                      </button>
                    </div>
                    {quickQuery.trim().length > 0 ? (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setActiveCandIdx(-1);
                          void handleQuickLookup(e as unknown as React.FormEvent);
                        }}
                        className="min-w-0 flex-1 text-right hover:text-[var(--cb-ink)] flex items-center justify-end gap-1.5 px-1.5 py-0.5"
                      >
                        <span className="truncate">
                          按 Enter 直接解析「{quickQuery.trim()}」（SMILES / CAS / PubChem）
                        </span>
                        <span className="shrink-0 font-mono text-[10px] opacity-75">↵</span>
                      </button>
                    ) : (
                      <span className="truncate text-[10px] opacity-80 pr-1">
                        已展示全部候选 · 点击「查看分类」浏览完整物质库
                      </span>
                    )}
                  </div>
                </div>,
                document.body
              )}
          </form>
        )}
      </div>

      {/* 右侧（1fr，justify-between）：操作区紧邻搜索框右侧（与左侧等距），指示灯贴最右并可向左弹性延展 */}
      <div className="cb-topbar-right w-full flex items-center justify-between gap-2 min-w-0" ref={menuContainerRef}>
        <div ref={toolOpsGroupRef} className="flex items-center gap-0.5 shrink-0">
        {/* 收藏夹 */}
        <div className="relative">
          <button
            ref={favBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('favorites')}
            className={`inline-flex items-center gap-1 h-8 px-1.5 text-[calc(0.75rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
              openMenu === 'favorites' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
            }`}
            title="常用物质收藏夹（随配置文件保存）"
          >
            <Star
              className="w-3.5 h-3.5 shrink-0 cb-text-warn"
              fill={favoriteSubstances.length > 0 ? 'currentColor' : 'none'}
            />
            <span className="cb-topbar-label">{tr(locale, '收藏夹', 'Favs')}</span>
            {favoriteSubstances.length > 0 && (
              <span className="cb-pill-accent px-1 py-0 text-[10px] font-mono">
                {favoriteSubstances.length}
              </span>
            )}
          </button>

          {openMenu === 'favorites' &&
            menuPos &&
            createPortal(
              <div
                ref={portalMenuRef}
                style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 120 }}
                className="cb-bauhaus-card w-72 max-h-[70vh] flex flex-col bg-slate-900 border border-slate-700 p-1.5 text-xs font-sans shadow-2xl"
              >
                <div className="px-2 py-1 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                  <span>常用物质收藏夹</span>
                  <span className="font-mono text-[10px]">{favoriteSubstances.length} 项</span>
                </div>
                <div className="overflow-y-auto flex-1 space-y-0.5">
                  {favoriteSubstances.length === 0 ? (
                    <div className="px-2.5 py-4 text-center text-slate-400 text-[11px] space-y-1">
                      <div>暂无收藏物质</div>
                      <div className="text-[10px] text-slate-500">
                        在「添加物质」或搜索下拉框中点击星标 ★ 即可收藏
                      </div>
                    </div>
                  ) : (
                    favoriteSubstances.map((fav) => {
                      const fkey = favoriteSubstanceKey(fav);
                      return (
                        <div
                          key={fkey}
                          className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 group"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu(null);
                              void insertTemplateSmiles(
                                fav.nameZh,
                                fav.smiles,
                                `CAS ${fav.cas || '—'} | ${fav.formula || '—'}`
                              );
                            }}
                            className="flex-1 min-w-0 text-left flex items-center justify-between gap-2"
                          >
                            <span className="truncate font-medium">{fav.nameZh}</span>
                            {fav.formula && (
                              <span className="font-mono text-[10px] text-slate-400 shrink-0">
                                {fav.formula}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeFavoriteSubstance(fkey);
                            }}
                            title="移出收藏夹"
                            className="p-0.5 rounded text-slate-500 hover:cb-text-danger opacity-70 group-hover:opacity-100 shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
                <div className="mt-1 pt-1 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setShowQuickAddModal(true);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-800 cb-text-accent text-left text-[11px] font-medium"
                  >
                    打开「添加物质」管理更多收藏…
                  </button>
                </div>
              </div>,
              document.body
            )}
        </div>

        {/* 设置按键（移动至组件左侧，左右黄金对称） */}
        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            setShowThemeModal(true);
          }}
          className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-1.5 text-[calc(0.75rem*var(--cb-text-scale))] font-sans font-medium transition-colors"
          title="外观、画布、导出、计算、网络与系统设置"
        >
          <Settings className="w-3.5 h-3.5 shrink-0" />
          <span className="cb-topbar-label">{tr(locale, '设置', 'Settings')}</span>
        </button>

        {/* 组件开关菜单（无可见下拉图标、无括号说明；支持整栏一键切换 + 子页签单独开关） */}
        <div className="relative">
          <button
            ref={compBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('components')}
            className={`inline-flex items-center gap-1 h-8 px-1.5 text-[calc(0.75rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
              openMenu === 'components' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
            }`}
            title={tr(locale, '整栏与子组件开关', 'Toggle docks & panels')}
          >
            <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
            <span className="cb-topbar-label">{tr(locale, '组件', 'Panels')}</span>
          </button>

          {openMenu === 'components' &&
            menuPos &&
            createPortal(
              <div
                ref={portalMenuRef}
                style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 120 }}
                className="cb-bauhaus-card w-60 max-h-[calc(100dvh-56px)] overflow-y-auto bg-[var(--cb-surface)] text-[var(--cb-ink)] border border-[color:var(--cb-border)] p-2 space-y-1.5 text-xs font-sans shadow-2xl"
              >
                {(['right1', 'right2', 'bottom1'] as const)
                  .filter((slot) => SLOT_WIDGET_IDS[slot].length > 0)
                  .map((slot, si) => {
                  const slotOpen =
                    workspaceLayout.slots[slot].open && workspaceLayout.layoutMode !== 'fullscreen';
                  const isFloatingSlot = workspaceLayout.slots[slot].mode === 'floating';
                  return (
                  <div key={slot} className={si > 0 ? 'pt-1.5 border-t border-[color:var(--cb-border)] space-y-0.5' : 'space-y-0.5'}>
                    <button
                      type="button"
                      onClick={() => toggleSlot(slot)}
                      className="w-full flex items-center justify-between px-1.5 py-1 hover:bg-[var(--cb-surface-alt)] text-left"
                      title={slotOpen ? tr(locale, `点击收起「${getSlotLabel(slot, locale)}」整栏`, `Hide ${getSlotLabel(slot, locale)} dock`) : tr(locale, `点击开启「${getSlotLabel(slot, locale)}」整栏`, `Show ${getSlotLabel(slot, locale)} dock`)}
                    >
                      <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-[var(--cb-ink)]">
                        {getSlotLabel(slot, locale)}
                      </span>
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        {isFloatingSlot && slotOpen && (
                          <span className="px-1 py-0 cb-bg-accent-soft cb-text-accent text-[10px]">
                            {tr(locale, '整栏浮窗', 'Float')}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-semibold border transition-colors ${
                            slotOpen
                              ? 'cb-block-active'
                              : 'bg-[var(--cb-surface-alt)] border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]'
                          }`}
                        >
                          {slotOpen ? tr(locale, '开', 'ON') : tr(locale, '关', 'OFF')}
                        </span>
                      </span>
                    </button>
                    {SLOT_WIDGET_IDS[slot].map((wid: WorkspaceWidgetId) => {
                      const st = workspaceLayout.widgets[wid]?.status ?? 'disabled';
                      const active = st !== 'disabled';
                      return (
                        <button
                          key={wid}
                          type="button"
                          onClick={() => setWidgetEnabled(wid, !active)}
                          className="w-full flex items-center justify-between pl-4 pr-2 py-1 hover:bg-[var(--cb-surface-alt)] text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)] text-left"
                        >
                          <span className="truncate">{getWidgetLabel(wid, locale)}</span>
                          <span className="inline-flex items-center gap-1.5 shrink-0">
                            {st === 'floating' && (
                              <span className="px-1 py-0 cb-bg-accent-soft cb-text-accent text-[10px] font-medium">
                                浮窗
                              </span>
                            )}
                            <span
                              className={`w-3.5 h-3.5 rounded-[2px] border inline-flex items-center justify-center text-[10px] leading-none ${
                                active
                                  ? 'cb-bg-accent-solid cb-border-accent-soft text-white'
                                  : 'border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)]'
                              }`}
                            >
                              {active ? '✓' : ''}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  );
                })}

                <div className="pt-1.5 border-t border-[color:var(--cb-border)] flex gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      resetWorkspaceLayout();
                      setOpenMenu(null);
                    }}
                    className="cb-btn-crisp flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap"
                    title="将所有浮窗固定归位并重置默认宽度，保持当前分栏模式不变"
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    {tr(locale, '重置布局', 'Reset Layout')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSlotDockedSize('right1', DEFAULT_SLOT_DOCKED_SIZE.right1);
                      setSlotDockedSize('right2', DEFAULT_SLOT_DOCKED_SIZE.right2);
                      setSlotDockedSize('bottom1', null);
                      setOpenMenu(null);
                    }}
                    className="cb-btn-crisp flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap"
                    title="将右侧栏恢复 50px 等距默认宽度，底栏恢复自适应高度"
                  >
                    <MoveHorizontal className="w-3 h-3 shrink-0" />
                    {tr(locale, '重置宽度', 'Reset Width')}
                  </button>
                </div>
              </div>,
              document.body
            )}
        </div>

        {/* 工具箱分组菜单（基础参考 / 合成与实验 / 结构与理论计算 / 智能识别） */}
        <div className="relative">
          <button
            ref={toolsBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('tools')}
            className={`inline-flex items-center gap-1 h-8 px-1.5 text-[calc(0.75rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
              openMenu === 'tools' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
            }`}
            title="化学工具箱（周期表 · 百科 · 批量筛选 · 实验模拟 · 量子计算 · 识图）"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span className="cb-topbar-label">{tr(locale, '工具箱', 'Toolbox')}</span>
          </button>

          {openMenu === 'tools' &&
            menuPos &&
            createPortal(
              <div
                ref={portalMenuRef}
                style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 120 }}
                className="cb-bauhaus-card w-72 max-h-[calc(100dvh-56px)] overflow-y-auto bg-slate-900 border border-slate-700 p-1.5 space-y-0.5 text-xs font-sans shadow-2xl"
              >
                {(() => {
                  const iconMap: Record<ToolboxIconName, React.ComponentType<{ className?: string }>> = {
                    Grid3X3, BookOpen, Camera, GitBranch, FileSpreadsheet, FlaskConical, Scale, Radiation, TrendingUp, Hexagon, Shuffle, Atom,
                  };
                  const launchTool = (id: ToolboxToolId) => {
                    setOpenMenu(null);
                    switch (id) {
                      case 'periodic': setShowPeriodicModal(true); break;
                      case 'encyclopedia': openEncyclopediaAtlasModal({ tab: 'encyclopedia' }); break;
                      case 'ocsr': setShowOcsrModal(true); break;
                      case 'retro': setShowRetroModal(true); break;
                      case 'batch': toggleBatchDrawer(); break;
                      case 'macro_lab': setShowMacroLabModal(true, null); break;
                      case 'workbench': openWorkbenchModal('stoich'); break;
                      case 'nuclear': openNuclearModal(activeNodeId ? { nodeId: activeNodeId } : null); break;
                      case 'phase': setShowPhaseModal(true); break;
                      case 'crystal': setShowCrystalModal(true); break;
                      case 'isomer': setShowIsomerModal(true); break;
                      case 'quantum': openQuantumModal('mo'); break;
                    }
                  };
                  return TOOLBOX_GROUPS.map((grp, gi) => (
                    <React.Fragment key={grp.id}>
                      {gi > 0 && <div className="my-1 border-t border-slate-800" />}
                      <div className="px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                        {getToolboxGroupLabel(grp, locale)}
                      </div>
                      {grp.tools.map((tool) => {
                        const Icon = iconMap[tool.icon];
                        return (
                          <button
                            key={tool.id}
                            type="button"
                            onClick={() => launchTool(tool.id)}
                            title={getToolboxToolDesc(tool, locale)}
                            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <Icon className={`w-3.5 h-3.5 shrink-0 ${tool.accentClass}`} />
                              <span className="truncate">{getToolboxToolLabel(tool, locale)}</span>
                            </span>
                            {tool.id === 'batch' && batchCount > 0 && (
                              <span className="text-[10px] font-mono px-1 py-0.25 border border-slate-700 text-slate-400 shrink-0">
                                {batchCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </React.Fragment>
                  ));
                })()}
              </div>,
              document.body
            )}
        </div>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="cb-topbar-hide-mobile cb-btn-ghost inline-flex items-center gap-1 h-8 px-1.5 text-[calc(0.75rem*var(--cb-text-scale))] font-sans font-medium"
          title="打开控制台 (Ctrl/Cmd + K)"
        >
          <Terminal className="w-3.5 h-3.5 shrink-0" />
          {tr(locale, '控制台', 'Palette')}
        </button>
        </div>

        {/* 最右侧圆形状态指示灯（紧贴右缘，点击弹出最近 100 条任务状态记录） */}
        {(() => {
          const liveWorkingItems: Array<{
            id: string;
            label: string;
            detail?: string;
            progress?: number;
            cancellableQueue?: boolean;
          }> = [];
          if (computeQueueProgress.active) {
            liveWorkingItems.push({
              id: '__compute_queue__',
              label: `${computeQueueProgress.kind === 'fukui' ? '热图' : '优化'} ${computeQueueProgress.completed}/${computeQueueProgress.total}`,
              detail: '后台分子计算队列进行中',
              cancellableQueue: true,
            });
          }
          if (isRefiningTrajectoryXtb) {
            liveWorkingItems.push({
              id: '__xtb_traj__',
              label: '路径精修',
              detail: 'xTB 反应路径精修计算中',
            });
          }
          for (const t of activeTasks) {
            liveWorkingItems.push({
              id: t.id,
              label: t.label,
              detail: t.detail,
              progress: t.progress,
            });
          }

          const isWorking = liveWorkingItems.length > 0;
          let label = tr(locale, '已就绪', 'Ready');
          // 空闲态使用中性墨色 LED（实心点 + 细环），不再与「进行中」共用强调蓝
          let ledColor = 'var(--cb-ink-muted)';
          let tooltip = '工作台就绪（点击查看最近 100 条任务状态）';

          if (isWorking) {
            label = liveWorkingItems[0].label;
            ledColor = 'var(--cb-accent)';
            tooltip = `进行中 (${liveWorkingItems.length})：${label}（点击查看详情）`;
          } else if (statusLightFlash) {
            label = statusLightFlash.text;
            if (statusLightFlash.tone === 'success') {
              ledColor = 'var(--cb-sem-thermo)';
              tooltip = `成功：${statusLightFlash.text}（点击查看最近 100 条任务记录）`;
            } else if (statusLightFlash.tone === 'warning') {
              ledColor = 'var(--cb-sem-macro)';
              tooltip = `警告：${statusLightFlash.text}（点击查看最近 100 条任务记录）`;
            } else {
              ledColor = 'var(--cb-sem-danger)';
              tooltip = `失败：${statusLightFlash.text}（点击查看最近 100 条任务记录）`;
            }
          }

          const filteredHistory =
            statusFilter === 'all'
              ? statusHistory
              : statusFilter === 'working'
                ? statusHistory.filter((item) => item.level === 'working')
                : statusHistory.filter((item) => item.level === statusFilter);

          const formatTime = (ts: number) => {
            const d = new Date(ts);
            const pad = (n: number) => String(n).padStart(2, '0');
            return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
          };

          const formatRelative = (ts: number) => {
            const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
            if (diffSec < 5) return '刚刚';
            if (diffSec < 60) return `${diffSec}s 前`;
            if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m 前`;
            return formatTime(ts);
          };

          const levelMeta = (level: string): { text: string; cls: string; barCls: string } => {
            switch (level) {
              case 'success':
                return { text: '成功', cls: 'cb-text-success', barCls: 'cb-bg-success-solid' };
              case 'warning':
                return { text: '警告', cls: 'cb-text-warn', barCls: 'cb-bg-warn-solid' };
              case 'error':
                return { text: '失败', cls: 'cb-text-danger', barCls: 'cb-bg-danger-solid' };
              case 'working':
                return { text: '进行中', cls: 'cb-text-accent', barCls: 'cb-bg-accent-solid' };
              default:
                return { text: '信息', cls: 'text-[var(--cb-ink-muted)]', barCls: 'bg-[var(--cb-border)]' };
            }
          };

          // 计算顶栏按钮底部的细进度条百分比（保持按钮固定宽度不抖动）
          const primaryProgressPct = computeQueueProgress.active && computeQueueProgress.total > 0
            ? Math.min(100, Math.round((computeQueueProgress.completed / computeQueueProgress.total) * 100))
            : typeof liveWorkingItems[0]?.progress === 'number'
              ? Math.max(0, Math.min(100, Math.round(liveWorkingItems[0].progress)))
              : isWorking
                ? 42
                : 0;

          const handleCopyStatusLogs = () => {
            const lines = filteredHistory.map(
              (item) => `[${formatTime(item.timestamp)}] [${levelMeta(item.level).text}] ${item.message}`
            );
            const activeLines = liveWorkingItems.map(
              (t) => `[进行中] ${t.label}${t.detail ? ` — ${t.detail}` : ''}`
            );
            const out = [...activeLines, ...lines].join('\n');
            if (!out) return;
            void navigator.clipboard.writeText(out);
            setCopiedLogs(true);
            window.setTimeout(() => setCopiedLogs(false), 1200);
          };

          return (
            <>
              <button
                ref={statusBtnRef}
                type="button"
                onClick={() => toggleHeaderMenu('status')}
                title={tooltip}
                style={{
                  width: `${symmetricStatusWidth}px`,
                  ['--cb-status-progress' as string]: `${isWorking ? Math.max(8, Math.min(100, primaryProgressPct)) : 0}%`,
                }}
                className={`cb-topbar-hide-mobile relative shrink-0 h-7 px-2.5 inline-flex items-center justify-center text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium overflow-hidden cb-status-plate${
                  isWorking ? ' cb-status-plate-working' : ''
                }`}
              >
                <span className="w-full inline-flex items-center justify-center gap-2.5 min-w-0 leading-none">
                  <span
                    className={`cb-status-led shrink-0${isWorking ? ' cb-status-led-working' : ''}`}
                    style={{ ['--cb-led-color' as string]: ledColor }}
                  />
                  <span className="truncate tabular-nums translate-y-px">{label}</span>
                </span>
              </button>

              {openMenu === 'status' &&
                menuPos &&
                createPortal(
                  <div
                    ref={portalMenuRef}
                    style={{
                      top: menuPos.top,
                      right: menuPos.right,
                      backgroundColor: 'var(--cb-surface)',
                      borderColor: 'var(--cb-border)',
                      color: 'var(--cb-ink)',
                    }}
                    className="cb-bauhaus-card fixed w-[364px] max-w-[calc(100vw-16px)] max-h-[calc(100dvh-56px)] flex flex-col border shadow-2xl z-[1200] text-xs overflow-hidden"
                  >
                    <div
                      style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
                      className="px-2.5 py-2 border-b shrink-0 space-y-1.5"
                    >
                      <div className="cb-seg-group w-full flex" role="tablist" aria-label="状态与健康切换">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={statusPopoverTab === 'tasks'}
                          onClick={() => setStatusPopoverTab('tasks')}
                          className={`flex-1 py-1 text-[11px] font-semibold whitespace-nowrap ${
                            statusPopoverTab === 'tasks' ? 'cb-seg-active' : 'cb-seg-item'
                          }`}
                        >
                          任务状态 ({statusHistory.length}/100)
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={statusPopoverTab === 'health'}
                          onClick={() => setStatusPopoverTab('health')}
                          className={`flex-1 py-1 text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                            statusPopoverTab === 'health' ? 'cb-seg-active' : 'cb-seg-item'
                          }`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          健康检查
                        </button>
                      </div>
                      {statusPopoverTab === 'tasks' && (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={handleCopyStatusLogs}
                            disabled={filteredHistory.length === 0 && liveWorkingItems.length === 0}
                            className="cb-btn-crisp inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px]"
                          >
                            {copiedLogs ? <Check className="w-2.5 h-2.5 cb-text-success" /> : <Copy className="w-2.5 h-2.5" />}
                            {copiedLogs ? '已复制' : '复制日志'}
                          </button>
                          <button
                            type="button"
                            onClick={() => clearStatusHistory()}
                            disabled={statusHistory.length === 0}
                            className="cb-btn-crisp px-1.5 py-0.5 text-[10px]"
                          >
                            清空
                          </button>
                        </div>
                      )}
                    </div>

                    {statusPopoverTab === 'health' ? (
                      <div className="flex flex-col max-h-[min(420px,68vh)] overflow-hidden">
                        <HealthCheckPanel />
                      </div>
                    ) : (<>

                    <div
                      style={{ borderColor: 'var(--cb-border)' }}
                      className="px-2.5 py-1.5 border-b shrink-0"
                    >
                      <div className="cb-seg-group w-full flex" role="group" aria-label="任务状态筛选">
                        {([
                          ['all', '全部'],
                          ['working', `进行${liveWorkingItems.length > 0 ? ` ${liveWorkingItems.length}` : ''}`],
                          ['success', '成功'],
                          ['warning', '警告'],
                          ['error', '失败'],
                        ] as const).map(([key, txt]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setStatusFilter(key)}
                            className={`flex-1 py-0.5 text-[10.5px] whitespace-nowrap ${
                              statusFilter === key ? 'cb-seg-active' : 'cb-seg-item'
                            }`}
                          >
                            {txt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex-1 min-h-0 max-h-72 overflow-y-auto divide-y divide-[color:var(--cb-border)]/50">
                      {(statusFilter === 'all' || statusFilter === 'working') &&
                        liveWorkingItems.map((task) => {
                          const pct =
                            task.cancellableQueue && computeQueueProgress.total > 0
                              ? Math.min(100, Math.round((computeQueueProgress.completed / computeQueueProgress.total) * 100))
                              : typeof task.progress === 'number'
                                ? Math.max(0, Math.min(100, Math.round(task.progress)))
                                : null;
                          return (
                            <div
                              key={task.id}
                              style={{ backgroundColor: 'var(--cb-surface-alt)' }}
                              className="relative pl-3 pr-3 py-2 space-y-1"
                            >
                              <span
                                style={{ backgroundColor: 'var(--cb-accent)' }}
                                className="absolute left-0 top-0 bottom-0 w-[2px]"
                              />
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="cb-text-accent font-medium break-words leading-snug">
                                    {task.label}
                                  </div>
                                  {task.detail && (
                                    <div className="text-[10.5px] text-[var(--cb-ink-muted)] mt-0.5">
                                      {task.detail}
                                      {pct !== null ? ` · ${pct}%` : ''}
                                    </div>
                                  )}
                                </div>
                                {task.cancellableQueue ? (
                                  <button
                                    type="button"
                                    onClick={() => void cancelComputeQueue()}
                                    className="cb-btn-crisp cb-text-danger px-1.5 py-0.5 text-[10px] shrink-0"
                                  >
                                    取消
                                  </button>
                                ) : (
                                  <span className="font-semibold text-[10.5px] cb-text-accent shrink-0">
                                    进行中
                                  </span>
                                )}
                              </div>
                              <div
                                style={{ backgroundColor: 'var(--cb-border)' }}
                                className="h-1 w-full overflow-hidden"
                              >
                                <div
                                  style={{
                                    width: `${pct !== null ? Math.max(8, pct) : 45}%`,
                                    backgroundImage:
                                      'linear-gradient(90deg, var(--cb-sem-danger) 0%, var(--cb-sem-macro) 50%, var(--cb-sem-thermo) 100%)',
                                    backgroundSize: `${Math.round(10000 / (pct !== null ? Math.max(8, pct) : 45))}% 100%`,
                                    backgroundPosition: 'left center',
                                  }}
                                  className="h-full transition-all duration-200"
                                />
                              </div>
                            </div>
                          );
                        })}
                      {filteredHistory.length === 0 &&
                      !((statusFilter === 'all' || statusFilter === 'working') && liveWorkingItems.length > 0) ? (
                        <div className="px-3 py-6 text-center text-[var(--cb-ink-muted)] text-[11px]">
                          {statusFilter === 'working' ? '当前没有进行中的任务' : '暂无任务记录'}
                        </div>
                      ) : (
                        filteredHistory.map((item) => {
                          const meta = levelMeta(item.level);
                          return (
                            <div
                              key={item.id}
                              className="relative pl-3 pr-3 py-1.5 flex items-start justify-between gap-2 hover:bg-[var(--cb-surface-alt)]"
                            >
                              <span className={`absolute left-0 top-0 bottom-0 w-[2px] ${meta.barCls}`} />
                              <div className="min-w-0 flex-1">
                                <div className="text-[var(--cb-ink)] break-words leading-snug">
                                  {item.message}
                                </div>
                                <div
                                  title={formatTime(item.timestamp)}
                                  className="font-mono text-[10px] text-[var(--cb-ink-muted)] mt-0.5"
                                >
                                  {formatRelative(item.timestamp)}
                                </div>
                              </div>
                              <span className={`shrink-0 font-semibold text-[10.5px] ${meta.cls}`}>
                                {meta.text}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                    </>)}
                  </div>,
                  document.body
                )}
            </>
          );
        })()}
      </div>
    </header>
  );
};
