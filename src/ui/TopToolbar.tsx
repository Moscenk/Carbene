import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Atom,
  BookOpen,
  Box,
  Calculator,
  Camera,
  Download,
  FlaskConical,
  FileText,
  FolderOpen,
  GitBranch,
  GitFork,
  Grid3X3,
  Layers,
  LayoutGrid,
  Loader2,
  Plus,
  Save,
  Scale,
  Search,
  Settings,
  Sparkles,
  Star,
  Table2,
  Terminal,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import { isTauriRuntime, openChemFile, saveTextFile } from '../kernel/kernelBridge';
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
  searchLocalSubstances,
  searchSqliteSubstances,
  type SubstanceEntryWithSource,
} from '../kernel/substanceEncyclopedia';
import { CarbeneLogo } from './CarbeneLogo';
import {
  favoriteSubstanceKey,
  useWorkspaceStore,
} from '../store/useWorkspaceStore';

export const TopToolbar: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const closeNodeEditor = useWorkspaceStore((s) => s.closeNodeEditor);
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const activeEditingNode = editingNodeId
    ? doc.nodes.find((n) => n.id === editingNodeId) || doc.nodes[0]
    : null;
  const activeEditingSummary = activeEditingNode ? computeSummary(activeEditingNode.graph) : null;

  const computeQueueProgress = useWorkspaceStore((s) => s.computeQueueProgress);
  const cancelComputeQueue = useWorkspaceStore((s) => s.cancelComputeQueue);
  const isRefiningTrajectoryXtb = useWorkspaceStore((s) => s.isRefiningTrajectoryXtb);
  const nodeCount = useWorkspaceStore((s) => s.doc.nodes.length);
  const show3DDrawer = useWorkspaceStore((s) => s.show3DDrawer);
  const toggle3DDrawer = useWorkspaceStore((s) => s.toggle3DDrawer);
  const showStoichBar = useWorkspaceStore((s) => s.showStoichBar);
  const toggleStoichBar = useWorkspaceStore((s) => s.toggleStoichBar);
  const showScratchpad = useWorkspaceStore((s) => s.showScratchpad);
  const toggleScratchpad = useWorkspaceStore((s) => s.toggleScratchpad);
  const edgeCount = useWorkspaceStore((s) => s.doc.edges.length);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const showCopilotDrawer = useWorkspaceStore((s) => s.showCopilotDrawer);
  const toggleCopilotDrawer = useWorkspaceStore((s) => s.toggleCopilotDrawer);
  const showBatchDrawer = useWorkspaceStore((s) => s.showBatchDrawer);
  const toggleBatchDrawer = useWorkspaceStore((s) => s.toggleBatchDrawer);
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

  const setShowExportModal = useWorkspaceStore((s) => s.setShowExportModal);
  const setExportModalTab = useWorkspaceStore((s) => s.setExportModalTab);
  const setShowThemeModal = useWorkspaceStore((s) => s.setShowThemeModal);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const setShowEncyclopediaModal = useWorkspaceStore((s) => s.setShowEncyclopediaModal);
  const setShowOcsrModal = useWorkspaceStore((s) => s.setShowOcsrModal);
  const setShowRetroModal = useWorkspaceStore((s) => s.setShowRetroModal);
  const openQuantumModal = useWorkspaceStore((s) => s.openQuantumModal);
  const setShowPhaseModal = useWorkspaceStore((s) => s.setShowPhaseModal);
  const setShowMacroLabModal = useWorkspaceStore((s) => s.setShowMacroLabModal);
  const setShowCrystalModal = useWorkspaceStore((s) => s.setShowCrystalModal);
  const setShowIsomerModal = useWorkspaceStore((s) => s.setShowIsomerModal);
  const openWorkbenchModal = useWorkspaceStore((s) => s.openWorkbenchModal);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);

  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const saveCurrentProject = useWorkspaceStore((s) => s.saveCurrentProject);
  const saveCurrentProjectAs = useWorkspaceStore((s) => s.saveCurrentProjectAs);
  const saveAllProjects = useWorkspaceStore((s) => s.saveAllProjects);
  const saveAllProjectsAs = useWorkspaceStore((s) => s.saveAllProjectsAs);
  const activeTabFilePath = useWorkspaceStore(
    (s) => s.tabs.find((t) => t.id === s.activeTabId)?.filePath ?? null
  );

  const [openMenu, setOpenMenu] = useState<
    'save' | 'export' | 'favorites' | 'components' | 'tools' | null
  >(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const leftMenuRef = useRef<HTMLDivElement>(null);
  const portalMenuRef = useRef<HTMLDivElement>(null);
  const saveBtnRef = useRef<HTMLButtonElement>(null);
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const favBtnRef = useRef<HTMLButtonElement>(null);
  const compBtnRef = useRef<HTMLButtonElement>(null);
  const toolsBtnRef = useRef<HTMLButtonElement>(null);

  const computeMenuPos = (which: 'save' | 'export' | 'favorites' | 'components' | 'tools') => {
    const btn =
      which === 'save'
        ? saveBtnRef.current
        : which === 'export'
          ? exportBtnRef.current
          : which === 'favorites'
            ? favBtnRef.current
            : which === 'components'
              ? compBtnRef.current
              : toolsBtnRef.current;
    if (!btn) return null;
    const rect = btn.getBoundingClientRect();
    if (which === 'save' || which === 'export') {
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

  const toggleHeaderMenu = (which: 'save' | 'export' | 'favorites' | 'components' | 'tools') => {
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

  const [quickQuery, setQuickQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeCandIdx, setActiveCandIdx] = useState(-1);
  const [sqliteCands, setSqliteCands] = useState<SubstanceEntryWithSource[]>([]);
  const [kbLoadedRev, setKbLoadedRev] = useState(0);
  const [dropdownRect, setDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const searchFormRef = useRef<HTMLFormElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isDesktop = isTauriRuntime();

  useEffect(() => {
    void ensureExtendedSubstancesLoaded().then(() => setKbLoadedRev((v) => v + 1));
  }, []);

  const favoriteKeySet = useMemo(
    () => new Set(favoriteSubstances.map((f) => favoriteSubstanceKey(f))),
    [favoriteSubstances]
  );

  const localCands = useMemo<SubstanceEntryWithSource[]>(() => {
    if (quickQuery.length === 0) return [];
    const q = quickQuery.trim();
    void kbLoadedRev;
    // 输入纯空格时视作通配所有物质，展示全部候选前 20 条
    if (!q) {
      return searchLocalSubstances('', 'all')
        .slice(0, 20)
        .map((item) => ({ ...item, source: 'builtin' as const }));
    }
    return searchLocalSubstances(q, 'all')
      .slice(0, 8)
      .map((item) => ({ ...item, source: 'builtin' as const }));
  }, [quickQuery, kbLoadedRev]);

  useEffect(() => {
    const q = quickQuery.trim();
    if (!q || !dropdownOpen) {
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
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [quickQuery, dropdownOpen]);

  const mergedCandidates = useMemo<SubstanceEntryWithSource[]>(() => {
    const seen = new Set<string>();
    const out: SubstanceEntryWithSource[] = [];
    const limit = quickQuery.trim().length === 0 ? 20 : 10;
    for (const item of [...localCands, ...sqliteCands]) {
      const key = `${(item.smiles || '').trim().toLowerCase()}|${item.nameZh}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= limit) break;
    }
    return out;
  }, [localCands, sqliteCands, quickQuery]);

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
    setSearching(true);
    try {
      if (entry.smiles) {
        await insertTemplateSmiles(
          entry.nameZh || entry.nameEn,
          entry.smiles,
          `CAS ${entry.cas || '—'} | ${entry.formula || '—'} | MW ${entry.mw > 0 ? entry.mw.toFixed(2) : '—'}`
        );
      } else {
        await importByNameOrSmiles(entry.nameZh || entry.nameEn || entry.cas);
      }
      setQuickQuery('');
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
    const q = quickQuery.trim();
    if (!q) return;
    setDropdownOpen(false);
    setActiveCandIdx(-1);
    setSearching(true);
    try {
      await importByNameOrSmiles(q);
      setQuickQuery('');
    } finally {
      setSearching(false);
    }
  };

  const handleOpenFile = async () => {
    // Tauri 桌面端优先调用原生打开对话框；Web 环境回退到 <input type="file">
    const opened = await openChemFile();
    if (opened) {
      if (opened.smartGraphJson) {
        try {
          const parsed = JSON.parse(opened.smartGraphJson);
          await useWorkspaceStore.getState().importGraphAsNewNode(
            opened.fileName.replace(/\.[^.]+$/, ''),
            parsed,
            'Smart-PNG'
          );
          return;
        } catch {
          // fall through
        }
      }
      await importRawFile(opened.fileName, opened.extension, opened.textContent, undefined, opened.filePath);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleWebFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'png') {
      const buf = new Uint8Array(await file.arrayBuffer());
      await importRawFile(file.name, ext, null, buf);
    } else {
      const text = await file.text();
      await importRawFile(file.name, ext, text);
    }
    e.target.value = '';
  };

  const edition = computeRuntimeEdition({
    isDesktop,
    isMobile: isMobileRuntime(runtimePlatform),
    capabilities,
    kbSqliteStats,
    reactionModelStatus,
    graphEditModelStatus,
  });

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
    <header className="cb-header-bar cb-topbar min-h-12 shrink-0 bg-slate-900/95 px-2 sm:px-3 pt-[env(safe-area-inset-top)] items-center gap-2 select-none min-w-0 overflow-x-auto">
      {/* 左侧：构成主义海报品牌大色块 + 完整文档文件流（新节点 / 打开 / 保存 / 导出） */}
      <div className="cb-topbar-left justify-self-start flex items-center gap-1 shrink-0 min-w-0">
        <div className="cb-poster-brand flex items-center gap-2 px-2.5 h-8 shrink-0 mr-1">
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

        <span className="cb-divider-v" />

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
            <button
              type="button"
              onClick={() => addBlankNode()}
              className="cb-topbar-hide-mobile cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-medium"
              title="新建空白分子节点"
            >
              <Plus className="w-3.5 h-3.5" />
              新节点
            </button>
            <button
              type="button"
              onClick={() => void handleOpenFile()}
              className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-medium"
              title="打开 .r2c / .chemdoc / .mol / .sdf / Smart-PNG / Smart-SVG"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="cb-topbar-label">打开</span>
            </button>
            <div className="inline-flex items-center gap-0.5" ref={leftMenuRef}>
              <button
                ref={saveBtnRef}
                type="button"
                onClick={() => toggleHeaderMenu('save')}
                className={`inline-flex items-center gap-1 h-8 px-2 text-xs font-medium transition-colors ${
                  openMenu === 'save' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                保存
              </button>
              <button
                ref={exportBtnRef}
                type="button"
                onClick={() => toggleHeaderMenu('export')}
                className={`cb-topbar-hide-mobile inline-flex items-center gap-1 h-8 px-2 text-xs font-medium transition-colors ${
                  openMenu === 'export' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                导出
              </button>
            </div>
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
                      void saveCurrentProject();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left"
                  >
                    <span>保存</span>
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
                    <span>另存为…</span>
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
                    <span>全部保存</span>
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
                    <span>全部另存为…</span>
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
                    <span>图片导出 (PNG / SVG)</span>
                    <span className="font-mono text-[10px] text-slate-400">图像</span>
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
                    <span>期刊出版级反应式</span>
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

        <input
          ref={fileInputRef}
          type="file"
          accept=".r2c,.chemdoc,.mol,.sdf,.svg,.png,.json"
          className="hidden"
          onChange={(e) => void handleWebFileChange(e)}
        />
      </div>

      {/* 中间区域：严格居中（0px 偏移） */}
      <div className="cb-topbar-center w-full min-w-0 flex items-center gap-1.5 justify-center">
        {editingNodeId ? (
          <div className="flex items-center gap-2 min-w-0 h-8 px-3 bg-slate-950 text-xs">
            <span className="text-slate-400 shrink-0 hidden sm:inline">2D 编辑</span>
            <span className="font-semibold text-slate-100 truncate max-w-[200px]">
              {activeEditingNode?.title ?? '未命名分子'}
            </span>
            {activeEditingNode && activeEditingSummary && (
              <span className="cb-pill-accent px-1.5 py-0.5 font-mono text-[calc(0.625rem*var(--cb-text-scale))] shrink-0">
                {formatDisplayFormulaSubscript(activeEditingNode.graph)}
              </span>
            )}
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500 hidden lg:inline truncate">
              左侧浮动工具栏切换绘键/元素 · Enter 推演弯箭头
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
                value={quickQuery}
                onFocus={() => {
                  syncDropdownRect();
                  if (quickQuery.length > 0) setDropdownOpen(true);
                }}
                onChange={(e) => {
                  const v = e.target.value;
                  setQuickQuery(v);
                  setActiveCandIdx(-1);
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
                placeholder="搜索分子名、CAS、SMILES 或输入空格浏览…"
                className="cb-search-input flex-1 min-w-0 !bg-transparent !border-0 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="cb-btn-topbar-add shrink-0 h-8 px-3 text-[calc(0.6875rem*var(--cb-text-scale))] disabled:opacity-50"
            >
              {searching ? '解析中' : '加入画布'}
            </button>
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
                                        ? 'text-amber-400'
                                        : isActive
                                          ? 'text-white/70 hover:text-amber-300'
                                          : 'text-[var(--cb-ink-muted)] hover:text-amber-400'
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
                  </div>
                  <div className="shrink-0 border-t border-[var(--cb-border)] bg-[var(--cb-surface-alt)] flex items-center justify-between gap-2 px-2 py-1 text-[11px] text-[var(--cb-ink-muted)]">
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

      {/* 右侧：收藏夹 · 设置 · 组件 · 工具箱 · 控制台 · 固定宽度状态指示器 */}
      <div className="cb-topbar-right justify-self-end flex items-center gap-0.5 shrink-0" ref={menuContainerRef}>
        {/* 收藏夹 */}
        <div className="relative">
          <button
            ref={favBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('favorites')}
            className={`inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
              openMenu === 'favorites' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
            }`}
            title="常用物质收藏夹（随配置文件保存）"
          >
            <Star
              className="w-3.5 h-3.5 shrink-0 text-amber-400"
              fill={favoriteSubstances.length > 0 ? 'currentColor' : 'none'}
            />
            <span className="cb-topbar-label">收藏夹</span>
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
                            className="p-0.5 rounded text-slate-500 hover:text-rose-400 opacity-70 group-hover:opacity-100 shrink-0"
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
                    className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-sky-400 text-left text-[11px] font-medium"
                  >
                    打开「添加物质」管理更多收藏…
                  </button>
                </div>
              </div>,
              document.body
            )}
        </div>

        {/* 设置（位于收藏夹右侧） */}
        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            setShowThemeModal(true);
          }}
          className="cb-btn-ghost h-8 px-2.5 inline-flex items-center gap-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium transition-colors"
          title="主题配色、界面缩放、引擎与组件及配置文件"
        >
          <Settings className="w-3.5 h-3.5 shrink-0" />
          <span className="cb-topbar-label">设置</span>
        </button>

        {/* 组件独立开关菜单（原“视图”位置，无下拉箭头） */}
        <div className="relative">
          <button
            ref={compBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('components')}
            className={`inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
              openMenu === 'components' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
            }`}
            title="画布附加组件开关（分子检查器 · 实验计算 · 草稿纸 · AI/查库 · 批量表）"
          >
            <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
            <span className="cb-topbar-label">组件</span>
          </button>

          {openMenu === 'components' &&
            menuPos &&
            createPortal(
              <div
                ref={portalMenuRef}
                style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 120 }}
                className="cb-bauhaus-card w-60 bg-slate-900 border border-slate-700 p-1.5 space-y-0.5 text-xs font-sans shadow-2xl"
              >
                <div className="px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                  画布组件
                </div>
                {[
                  { label: '分子检查器', icon: <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />, active: show3DDrawer, onToggle: toggle3DDrawer, badge: undefined as string | undefined },
                  { label: '实验计算', icon: <Calculator className="w-3.5 h-3.5 text-emerald-400 shrink-0" />, active: showStoichBar, onToggle: toggleStoichBar, badge: edgeCount > 0 ? `${edgeCount}步` : undefined },
                  { label: '草稿纸', icon: <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0" />, active: showScratchpad, onToggle: toggleScratchpad, badge: undefined as string | undefined },
                  { label: 'AI / 查库', icon: <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />, active: showCopilotDrawer, onToggle: toggleCopilotDrawer, badge: undefined as string | undefined },
                  { label: '批量筛选表 (SDF)', icon: <Table2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />, active: showBatchDrawer, onToggle: toggleBatchDrawer, badge: batchCount > 0 ? String(batchCount) : undefined },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onToggle}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      {item.badge && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-mono">
                          {item.badge}
                        </span>
                      )}
                      <span
                        className={`w-3.5 h-3.5 rounded-[2px] border inline-flex items-center justify-center text-[10px] leading-none ${
                          item.active
                            ? 'bg-sky-600 border-sky-500 text-white'
                            : 'border-slate-600 bg-slate-950'
                        }`}
                      >
                        {item.active ? '✓' : ''}
                      </span>
                    </span>
                  </button>
                ))}
              </div>,
              document.body
            )}
        </div>

        {/* 工具箱分组菜单（合成与实验 / 结构与理论计算 / 参考与系统；无下拉箭头） */}
        <div className="relative">
          <button
            ref={toolsBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('tools')}
            className={`inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
              openMenu === 'tools' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
            }`}
            title="化学工具箱（逆合成 · 宏观实验 · 量子波谱 · 周期表 · 百科）"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span className="cb-topbar-label">工具箱</span>
          </button>

          {openMenu === 'tools' &&
            menuPos &&
            createPortal(
              <div
                ref={portalMenuRef}
                style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 120 }}
                className="cb-bauhaus-card w-64 max-h-[80vh] overflow-y-auto bg-slate-900 border border-slate-700 p-1.5 space-y-0.5 text-xs font-sans shadow-2xl"
              >
                <div className="px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                  合成与实验
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setShowRetroModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <GitBranch className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>逆合成规划器</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setShowMacroLabModal(true, null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>宏观实验模拟器</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    openWorkbenchModal('stoich');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <Scale className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>称量与滴定</span>
                </button>

                <div className="my-1 border-t border-slate-800" />
                <div className="px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                  结构与理论计算
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    openQuantumModal('mo');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <Atom className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  <span>量子 / 波谱 / 氢轨道实验室</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    openQuantumModal('cft');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <Atom className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>晶体场 CFT 计算器</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setShowPhaseModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <TrendingUp className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>热力学相图</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setShowCrystalModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <Box className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>晶体与 XRD</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setShowIsomerModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <GitFork className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  <span>异构与共振</span>
                </button>

                <div className="my-1 border-t border-slate-800" />
                <div className="px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                  参考与系统
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setShowPeriodicModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <Grid3X3 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>118 元素周期表</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setShowEncyclopediaModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <BookOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>化学物质百科</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setShowOcsrModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <Camera className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>图片识图 (OCSR)</span>
                </button>
              </div>,
              document.body
            )}
        </div>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="cb-topbar-hide-mobile cb-btn-ghost inline-flex items-center gap-1 h-7 px-2 text-[calc(0.75rem*var(--cb-text-scale))] font-medium"
          title="打开控制台 (Ctrl/Cmd + K)"
        >
          <Terminal className="w-3.5 h-3.5" />
          控制台
        </button>

        {/* 最右侧固定宽度多功能状态指示器（严格定宽，不随状态消失或抖动） */}
        {computeQueueProgress.active ? (
          <button
            type="button"
            onClick={() => void cancelComputeQueue()}
            title="点击取消当前计算任务"
            className="cb-topbar-hide-mobile w-[104px] shrink-0 h-7 px-2 inline-flex items-center justify-center gap-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors"
          >
            <Loader2 className="w-3 h-3 animate-spin shrink-0 text-amber-300" />
            <span className="truncate">
              {computeQueueProgress.kind === 'fukui' ? '热图' : '优化'}{' '}
              {computeQueueProgress.completed}/{computeQueueProgress.total}
            </span>
          </button>
        ) : isRefiningTrajectoryXtb ? (
          <div
            title="正在使用 GFN2-xTB 精修 3D 反应路径"
            className="cb-topbar-hide-mobile w-[104px] shrink-0 h-7 px-2 inline-flex items-center justify-center gap-1 rounded bg-sky-500/15 border border-sky-500/35 text-sky-200 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium"
          >
            <Loader2 className="w-3 h-3 animate-spin shrink-0 text-sky-300" />
            <span className="truncate">路径精修</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => openEnginesModal()}
            title={`引擎状态：${capabilities?.xtb?.available ? 'GFN2-xTB 就绪' : '本地快速内核'} · 当前画布 ${nodeCount} 个物质 · ${edgeCount} 步反应（点击打开引擎与组件）`}
            className="cb-topbar-hide-mobile w-[104px] shrink-0 h-7 px-2 inline-flex items-center justify-center gap-1.5 rounded bg-slate-800/70 hover:bg-slate-800 border border-slate-700/70 text-slate-300 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                capabilities?.xtb?.available ? 'bg-emerald-400' : 'bg-sky-400'
              }`}
            />
            <span className="truncate">
              {capabilities?.xtb?.available ? 'xTB 就绪' : '内核就绪'}
            </span>
          </button>
        )}
      </div>
    </header>
  );
};
