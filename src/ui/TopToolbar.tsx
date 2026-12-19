import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Atom,
  BookOpen,
  Box,
  Calculator,
  Camera,
  CircleDot,
  Cpu,
  ChevronDown,
  Command,
  Download,
  Eye,
  Flame,
  FlaskConical,
  FolderOpen,
  GitBranch,
  GitFork,
  Grid3X3,
  Layers,
  Palette,
  Plus,
  Redo2,
  Save,
  Scale,
  Search,
  Sparkles,
  Table2,
  TrendingUp,
  Undo2,
  Wrench,
} from 'lucide-react';
import { isTauriRuntime, openChemFile } from '../kernel/kernelBridge';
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
  useWorkspaceStore,
  type HeatmapMode,
} from '../store/useWorkspaceStore';

const HEATMAP_CYCLE: HeatmapMode[] = ['none', 'gasteiger', 'fukui-nuc', 'fukui-elec'];
const HEATMAP_LABEL: Record<HeatmapMode, string> = {
  none: '热图: 关',
  gasteiger: '电荷热图',
  'fukui-nuc': '福井 f⁻',
  'fukui-elec': '福井 f⁺',
};

const ATOM_DISPLAY_PRESETS = [
  {
    id: 'smart',
    label: '智能',
    tip: '智能：单独基团与无机含氧酸完整展开；杂原子基团连在碳骨架上时简化，常规碳氢折叠',
  },
  {
    id: 'all',
    label: '全展开',
    tip: '全展开：显式标出所有骨架碳 C，并展开全部 C–H 与杂原子 X–H 键',
  },
  {
    id: 'hetero',
    label: '杂原子',
    tip: '杂原子：仅展开非碳原子上的 X–H 键，碳骨架与 C–H 保持键线式',
  },
  {
    id: 'none',
    label: '全简化',
    tip: '全简化：紧凑键线式，隐藏骨架碳并折叠所有常规单键氢',
  },
  {
    id: 'custom',
    label: '自定义',
    tip: '自定义：在下方独立勾选骨架碳、碳氢、杂氢三项显示开关',
  },
] as const;

export const TopToolbar: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const closeNodeEditor = useWorkspaceStore((s) => s.closeNodeEditor);
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const activeEditingNode = editingNodeId
    ? doc.nodes.find((n) => n.id === editingNodeId) || doc.nodes[0]
    : null;
  const activeEditingSummary = activeEditingNode ? computeSummary(activeEditingNode.graph) : null;

  const showLonePairs = useWorkspaceStore((s) => s.showLonePairs);
  const toggleLonePairs = useWorkspaceStore((s) => s.toggleLonePairs);
  const showHbdHbaBadges = useWorkspaceStore((s) => s.showHbdHbaBadges);
  const toggleHbdHbaBadges = useWorkspaceStore((s) => s.toggleHbdHbaBadges);
  const showCipLabels = useWorkspaceStore((s) => s.showCipLabels);
  const toggleCipLabels = useWorkspaceStore((s) => s.toggleCipLabels);
  const viewportLayoutMode = useWorkspaceStore((s) => s.viewportLayoutMode);
  const setViewportLayoutMode = useWorkspaceStore((s) => s.setViewportLayoutMode);
  const hydrogenDisplayMode = useWorkspaceStore((s) => s.hydrogenDisplayMode);
  const setHydrogenDisplayMode = useWorkspaceStore((s) => s.setHydrogenDisplayMode);
  const customAtomDisplay = useWorkspaceStore((s) => s.customAtomDisplay);
  const setCustomAtomDisplay = useWorkspaceStore((s) => s.setCustomAtomDisplay);
  const heatmapMode = useWorkspaceStore((s) => s.heatmapMode);
  const setHeatmapMode = useWorkspaceStore((s) => s.setHeatmapMode);

  const show3DDrawer = useWorkspaceStore((s) => s.show3DDrawer);
  const toggle3DDrawer = useWorkspaceStore((s) => s.toggle3DDrawer);
  const showStoichBar = useWorkspaceStore((s) => s.showStoichBar);
  const toggleStoichBar = useWorkspaceStore((s) => s.toggleStoichBar);
  const edgeCount = useWorkspaceStore((s) => s.doc.edges.length);
  const showCopilotDrawer = useWorkspaceStore((s) => s.showCopilotDrawer);
  const toggleCopilotDrawer = useWorkspaceStore((s) => s.toggleCopilotDrawer);
  const showBatchDrawer = useWorkspaceStore((s) => s.showBatchDrawer);
  const toggleBatchDrawer = useWorkspaceStore((s) => s.toggleBatchDrawer);
  const batchCount = useWorkspaceStore((s) => s.batchRows.length);
  const aiConfig = useWorkspaceStore((s) => s.aiConfig);
  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const kbSqliteStats = useWorkspaceStore((s) => s.kbSqliteStats);
  const runtimePlatform = useWorkspaceStore((s) => s.runtimePlatform);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const graphEditModelStatus = useWorkspaceStore((s) => s.graphEditModelStatus);

  const isAiModelActive = Boolean(
    aiConfig &&
      !aiConfig.useLocalOnly &&
      aiConfig.baseUrl?.trim() &&
      aiConfig.model?.trim() &&
      (aiConfig.apiKey?.trim() ||
        aiConfig.deployMode === 'local' ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(aiConfig.baseUrl.trim()))
  );

  const setShowExportModal = useWorkspaceStore((s) => s.setShowExportModal);
  const setShowThemeModal = useWorkspaceStore((s) => s.setShowThemeModal);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const setShowEncyclopediaModal = useWorkspaceStore((s) => s.setShowEncyclopediaModal);
  const setShowOcsrModal = useWorkspaceStore((s) => s.setShowOcsrModal);
  const setShowRetroModal = useWorkspaceStore((s) => s.setShowRetroModal);
  const openQuantumModal = useWorkspaceStore((s) => s.openQuantumModal);
  const setShowPredictModal = useWorkspaceStore((s) => s.setShowPredictModal);
  const setShowPhaseModal = useWorkspaceStore((s) => s.setShowPhaseModal);
  const setShowMacroLabModal = useWorkspaceStore((s) => s.setShowMacroLabModal);
  const setShowCrystalModal = useWorkspaceStore((s) => s.setShowCrystalModal);
  const setShowIsomerModal = useWorkspaceStore((s) => s.setShowIsomerModal);
  const openWorkbenchModal = useWorkspaceStore((s) => s.openWorkbenchModal);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);

  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const canUndo = useWorkspaceStore((s) => s.undoStack.length > 0);
  const canRedo = useWorkspaceStore((s) => s.redoStack.length > 0);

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

  const [openMenu, setOpenMenu] = useState<'view' | 'tools' | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const portalMenuRef = useRef<HTMLDivElement>(null);
  const viewBtnRef = useRef<HTMLButtonElement>(null);
  const toolsBtnRef = useRef<HTMLButtonElement>(null);

  const toggleHeaderMenu = (which: 'view' | 'tools') => {
    if (openMenu === which) {
      setOpenMenu(null);
      setMenuPos(null);
      return;
    }
    const btn = which === 'view' ? viewBtnRef.current : toolsBtnRef.current;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      setMenuPos({
        top: Math.round(rect.bottom + 6),
        right: Math.max(8, Math.round(window.innerWidth - rect.right)),
      });
    }
    setOpenMenu(which);
  };

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        menuContainerRef.current?.contains(target) ||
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
      const btn = openMenu === 'view' ? viewBtnRef.current : toolsBtnRef.current;
      if (btn) {
        const rect = btn.getBoundingClientRect();
        setMenuPos({
          top: Math.round(rect.bottom + 6),
          right: Math.max(8, Math.round(window.innerWidth - rect.right)),
        });
      }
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

  const localCands = useMemo<SubstanceEntryWithSource[]>(() => {
    const q = quickQuery.trim();
    if (!q) return [];
    void kbLoadedRev;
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
    for (const item of [...localCands, ...sqliteCands]) {
      const key = `${(item.smiles || '').trim().toLowerCase()}|${item.nameZh}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= 10) break;
    }
    return out;
  }, [localCands, sqliteCands]);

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

  const cycleHeatmap = () => {
    const idx = HEATMAP_CYCLE.indexOf(heatmapMode);
    setHeatmapMode(HEATMAP_CYCLE[(idx + 1) % HEATMAP_CYCLE.length]);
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
    <header className="cb-header-bar cb-topbar min-h-12 shrink-0 bg-slate-900/95 px-2 sm:px-3 pt-[env(safe-area-inset-top)] flex items-center justify-between gap-2 select-none min-w-0 overflow-x-auto">
      {/* 左侧：构成主义海报品牌大色块 + 完整文档文件流（新节点 / 打开 / 保存 / 导出） */}
      <div className="cb-topbar-left flex items-center gap-1 shrink-0 min-w-0">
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
            <button
              type="button"
              onClick={() => void saveCurrentProject()}
              className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-medium"
              title={
                activeTabFilePath
                  ? `保存工程文件 (Ctrl+S)：${activeTabFilePath}`
                  : '保存为 Carbene 工程文件 (.r2c, Ctrl+S)'
              }
            >
              <Save className="w-3.5 h-3.5" />
              保存
            </button>
            <button
              type="button"
              onClick={() => void saveCurrentProjectAs()}
              className="cb-topbar-hide-mobile cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-medium"
              title="另存为 Carbene 工程文件 (.r2c, Ctrl+Shift+S)"
            >
              另存为
            </button>
            <button
              type="button"
              onClick={() => void saveAllProjects()}
              className="cb-topbar-hide-mobile cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-medium"
              title="全部保存所有打开的画布到各自原文件 (Ctrl+Alt+S)"
            >
              全部保存
            </button>
            <button
              type="button"
              onClick={() => void saveAllProjectsAs()}
              className="cb-topbar-hide-mobile cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-medium"
              title="选择目录并将所有打开的画布批量另存为 .r2c"
            >
              全部另存为
            </button>
            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="cb-topbar-hide-mobile cb-btn-ghost inline-flex items-center gap-1 h-8 px-2 text-xs font-medium"
              title="导出图片、期刊反应式、SI/SOP 与 LaTeX/CDXML"
            >
              <Download className="w-3.5 h-3.5" />
              导出
            </button>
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

      {/* 中间区域：上下文自适应（2D 编辑状态色块 OR 无限画布快速查库大色块） */}
      <div className="cb-topbar-center flex-1 min-w-0 flex items-center gap-1.5 justify-center">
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
                  if (quickQuery.trim()) setDropdownOpen(true);
                }}
                onChange={(e) => {
                  const v = e.target.value;
                  setQuickQuery(v);
                  setActiveCandIdx(-1);
                  if (v.trim()) {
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
                placeholder="搜索分子名、CAS、SMILES 或序列…"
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
              quickQuery.trim().length > 0 &&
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
                  className="cb-bauhaus-card bg-[var(--cb-surface)] text-[var(--cb-ink)] max-h-[340px] overflow-y-auto"
                >
                  {mergedCandidates.length > 0 ? (
                    <div className="divide-y divide-[var(--cb-border)]">
                      {mergedCandidates.map((item, idx) => {
                        const isActive = idx === activeCandIdx;
                        return (
                          <button
                            key={`${item.id}-${idx}`}
                            type="button"
                            onMouseEnter={() => setActiveCandIdx(idx)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              void handleSelectCandidate(item);
                            }}
                            className={`w-full text-left px-3 py-1.5 flex items-center justify-between gap-2 text-xs transition-colors ${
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
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="px-3 py-2 text-xs text-[var(--cb-ink-muted)]">
                      离线库未命中「{quickQuery.trim()}」
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setActiveCandIdx(-1);
                      void handleQuickLookup(e as unknown as React.FormEvent);
                    }}
                    className="w-full text-left px-3 py-1.5 border-t border-[var(--cb-border)] bg-[var(--cb-surface-alt)] hover:bg-[var(--cb-border)]/40 text-[11px] text-[var(--cb-ink-muted)] flex items-center justify-between"
                  >
                    <span className="truncate">
                      按 Enter 或点击直接解析「{quickQuery.trim()}」（SMILES / CAS / PubChem / 序列）
                    </span>
                    <span className="shrink-0 font-mono text-[10px] opacity-75">↵</span>
                  </button>
                </div>,
                document.body
              )}
          </form>
        )}
      </div>

      {/* 右侧：历史 · 面板（仅打开态亮蓝） · 菜单 · 命令 */}
      <div className="cb-topbar-right flex items-center gap-0.5 shrink-0" ref={menuContainerRef}>
        <div className="cb-topbar-hide-mobile inline-flex items-center">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            className="cb-btn-ghost h-8 w-8 inline-flex items-center justify-center disabled:opacity-35"
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            className="cb-btn-ghost h-8 w-8 inline-flex items-center justify-center disabled:opacity-35"
            title="重做 (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <span className="cb-divider-v" />

        <button
          type="button"
          onClick={toggle3DDrawer}
          className={`inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
            show3DDrawer ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
          }`}
          title="分子分析面板（3D / 波谱 / 手性 / 模板 / 物化）"
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span className="cb-topbar-label">检查器</span>
        </button>

        {edgeCount > 0 && (
          <button
            type="button"
            onClick={toggleStoichBar}
            className={`inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
              showStoichBar ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
            }`}
            title="化学实验计算条（收率 · 化学计量 · 绿色评级 · SOP · 导出实验单）"
          >
            <Calculator className="w-3.5 h-3.5 shrink-0" />
            <span className="cb-topbar-label">实验计算</span>
            <span className="font-mono text-[10px] opacity-80">{edgeCount}</span>
          </button>
        )}

        <button
          type="button"
          onClick={toggleCopilotDrawer}
          className={`inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
            showCopilotDrawer ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
          }`}
          title={
            isAiModelActive
              ? `AI 副驾驶已启用：${aiConfig?.model}`
              : '切换 AI 副驾驶与查库面板'
          }
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span className="cb-topbar-label">AI/查库</span>
        </button>

        <button
          type="button"
          onClick={() => setShowRetroModal(true)}
          className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium"
          title="确定性逆合成战略断键规划器 (⇒)"
        >
          <GitBranch className="w-3.5 h-3.5 shrink-0" />
          <span className="cb-topbar-label">逆合成</span>
        </button>

        <span className="cb-divider-v" />

        {/* 视图分组菜单（仅展开时高亮，不常驻） */}
        <div className="relative">
          <button
            ref={viewBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('view')}
            className={`inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
              openMenu === 'view' ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
            }`}
            title="视图与外观"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span className="cb-topbar-label">视图</span>
            <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
          </button>

          {openMenu === 'view' &&
            menuPos &&
            createPortal(
              <div
                ref={portalMenuRef}
                style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 120 }}
                className="cb-bauhaus-card w-72 bg-slate-900 p-1.5 space-y-1 text-xs font-sans"
              >
              <div className="px-2.5 py-1 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                画布叠层与标注
              </div>

              <div className="px-2.5 py-1.5 space-y-1.5">
                <div className="flex items-center gap-2 text-slate-200">
                  <Atom className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="font-normal">2D 原子显示</span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {ATOM_DISPLAY_PRESETS.map((preset) => {
                    const active = hydrogenDisplayMode === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setHydrogenDisplayMode(preset.id)}
                        title={preset.tip}
                        className={`px-1 py-1 text-[calc(0.625rem*var(--cb-text-scale))] font-sans text-center transition-colors ${
                          active ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                {hydrogenDisplayMode === 'custom' && (
                  <div className="grid grid-cols-2 gap-1 pt-1 border-t border-slate-800">
                    <label
                      className="flex items-center gap-1.5 px-1.5 py-1 cursor-pointer hover:bg-slate-800 text-[calc(0.65rem*var(--cb-text-scale))] text-slate-200 select-none"
                      title="显式标出所有碳原子符号 C（勾选骨架碳且不勾选碳氢即为示性式 CH₃–CH₂–OH）"
                    >
                      <input
                        type="checkbox"
                        checked={customAtomDisplay.showSkeletonCarbon}
                        onChange={(e) =>
                          setCustomAtomDisplay({ showSkeletonCarbon: e.target.checked })
                        }
                        className="accent-[var(--cb-accent)]"
                      />
                      <span>骨架碳</span>
                    </label>
                    <label
                      className="flex items-center gap-1.5 px-1.5 py-1 cursor-pointer hover:bg-slate-800 text-[calc(0.65rem*var(--cb-text-scale))] text-slate-200 select-none"
                      title="展开碳原子上的隐式氢为显式 C–H 单键"
                    >
                      <input
                        type="checkbox"
                        checked={customAtomDisplay.expandCarbonH}
                        onChange={(e) =>
                          setCustomAtomDisplay({ expandCarbonH: e.target.checked })
                        }
                        className="accent-[var(--cb-accent)]"
                      />
                      <span>碳氢</span>
                    </label>
                    <label
                      className="flex items-center gap-1.5 px-1.5 py-1 cursor-pointer hover:bg-slate-800 text-[calc(0.65rem*var(--cb-text-scale))] text-slate-200 select-none"
                      title="展开杂原子（O/N/S/P/...）上的隐式氢为显式 X–H 单键；取消勾选则合并为 –OH / –NH₂"
                    >
                      <input
                        type="checkbox"
                        checked={customAtomDisplay.expandHeteroH}
                        onChange={(e) =>
                          setCustomAtomDisplay({ expandHeteroH: e.target.checked })
                        }
                        className="accent-[var(--cb-accent)]"
                      />
                      <span>杂氢</span>
                    </label>
                    <label
                      className="flex items-center gap-1.5 px-1.5 py-1 cursor-pointer hover:bg-slate-800 text-[calc(0.65rem*var(--cb-text-scale))] text-slate-200 select-none"
                      title="在反应中间体上显式保留参与成键或去质子的活性位氢（如 Wheland σ-络合物的 ipso-H）"
                    >
                      <input
                        type="checkbox"
                        checked={customAtomDisplay.showActiveSiteH}
                        onChange={(e) =>
                          setCustomAtomDisplay({ showActiveSiteH: e.target.checked })
                        }
                        className="accent-[var(--cb-accent)]"
                      />
                      <span>活性位氢</span>
                    </label>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggleLonePairs}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-800 text-slate-200 text-left transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <CircleDot className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="truncate font-normal">孤对电子显示</span>
                </span>
                <span
                  className={`px-2 py-0.5 text-[calc(0.65rem*var(--cb-text-scale))] font-sans font-semibold shrink-0 ${
                    showLonePairs ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {showLonePairs ? '开' : '关'}
                </span>
              </button>

              <button
                type="button"
                onClick={toggleCipLabels}
                title="在 2D 画布上直接显示手性中心 (R)/(S) 与双键 (E)/(Z) CIP 立体标注"
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-800 text-slate-200 text-left transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="truncate font-normal">手性标注 (R/S · E/Z)</span>
                </span>
                <span
                  className={`px-2 py-0.5 text-[calc(0.65rem*var(--cb-text-scale))] font-sans font-semibold shrink-0 ${
                    showCipLabels ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {showCipLabels ? '开' : '关'}
                </span>
              </button>

              <button
                type="button"
                onClick={toggleHbdHbaBadges}
                title="显示或隐藏 2D 氢键标注：HBD = 氢键供体，HBA = 氢键受体，D/A = 兼具供受体"
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-800 text-slate-200 text-left transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="truncate font-normal">氢键标注 (HBD/HBA · D/A)</span>
                </span>
                <span
                  className={`px-2 py-0.5 text-[calc(0.65rem*var(--cb-text-scale))] font-sans font-semibold shrink-0 ${
                    showHbdHbaBadges ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {showHbdHbaBadges ? '开' : '关'}
                </span>
              </button>

              <button
                type="button"
                onClick={cycleHeatmap}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-800 text-slate-200 text-left transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Flame className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="truncate font-normal">电子热图模式</span>
                </span>
                <span
                  className={`px-2 py-0.5 text-[calc(0.65rem*var(--cb-text-scale))] font-sans font-semibold shrink-0 ${
                    heatmapMode !== 'none' ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {HEATMAP_LABEL[heatmapMode].replace('热图: ', '')}
                </span>
              </button>

              <div className="my-1 border-t border-slate-800" />
              <div className="px-2.5 py-1.5 space-y-1.5">
                <div className="flex items-center justify-between text-slate-200">
                  <span className="font-normal">屏幕布局</span>
                  <span className="text-[calc(0.6rem*var(--cb-text-scale))] text-slate-400">
                    {viewportLayoutMode === 'auto' ? '自动识别' : viewportLayoutMode === 'portrait' ? '竖屏' : '横屏'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {([
                    ['auto', '自动', '随屏幕方向与宽度自动切换竖屏/横屏排版（与 Android APK 协同）'],
                    ['portrait', '竖屏', '强制采用移动竖屏紧凑排版（顶栏折行、抽屉覆盖、底栏防重叠）'],
                    ['landscape', '横屏', '强制采用横屏桌面排版（单行顶栏、侧栏并排）'],
                  ] as const).map(([val, lbl, tip]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setViewportLayoutMode(val)}
                      title={tip}
                      className={`px-1 py-1 text-[calc(0.625rem*var(--cb-text-scale))] font-sans text-center transition-colors ${
                        viewportLayoutMode === val ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  setShowThemeModal(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 hover:bg-slate-800 text-slate-200 text-left transition-colors"
              >
                <Palette className="w-3.5 h-3.5 text-[var(--cb-bauhaus-red)] shrink-0" />
                <span>外观与配色</span>
              </button>
              </div>,
              document.body
            )}
        </div>

        {/* 宏观实验过程模拟器醒目主入口 */}
        <button
          type="button"
          onClick={() => setShowMacroLabModal(true, null)}
          className="inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium cb-btn-ghost transition-colors"
          title="打开宏观实验过程模拟器（装置 · 现象演化 · 后处理 · ELN SOP）"
        >
          <FlaskConical className="w-3.5 h-3.5 shrink-0" />
          <span className="cb-topbar-label">宏观实验</span>
        </button>

        {/* 工具箱分组菜单（元素表 / 百科 / 识图 / 批量 / 独立计算工具） */}
        <div className="relative">
          <button
            ref={toolsBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('tools')}
            className={`inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium transition-colors ${
              openMenu === 'tools' || showBatchDrawer
                ? 'cb-major-active font-semibold'
                : 'cb-btn-ghost'
            }`}
            title="化学工具箱（元素周期表 / 物质百科 / OCSR 识图 / 批量筛选 / 实验室模块）"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span className="cb-topbar-label">工具箱</span>
            {batchCount > 0 && (
              <span className="cb-pill-accent px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-sans font-medium">
                {batchCount}
              </span>
            )}
            <ChevronDown className="w-3 h-3 opacity-75 shrink-0" />
          </button>

          {openMenu === 'tools' &&
            menuPos &&
            createPortal(
              <div
                ref={portalMenuRef}
                style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 120 }}
                className="cb-bauhaus-card w-64 max-h-[80vh] overflow-y-auto bg-slate-900 border border-slate-700 p-1.5 space-y-0.5 text-xs font-sans"
              >
              <div className="px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                参考与识别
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

              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  toggleBatchDrawer();
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
              >
                <span className="inline-flex items-center gap-2">
                  <Table2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>批量筛选表 (SDF)</span>
                </span>
                {batchCount > 0 && (
                  <span className="cb-pill-success px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono">
                    {batchCount}
                  </span>
                )}
              </button>

              <div className="my-1 border-t border-slate-800" />
              <div className="px-2 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                反应与计算引擎
              </div>

              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  openQuantumModal('cft');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
              >
                <Atom className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>晶体场 CFT 独立计算器</span>
              </button>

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
                  openWorkbenchModal('stoich');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
              >
                <Scale className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>称量与滴定</span>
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

              {isDesktop && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setShowPredictModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
                >
                  <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>AI 反应预测</span>
                </button>
              )}

              {!isDesktop && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    openEnginesModal();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 hover:bg-slate-800 text-slate-200 text-left"
                >
                  <Cpu className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>计算引擎中心</span>
                </button>
              )}
              </div>,
              document.body
            )}
        </div>

        {isDesktop && (
          <button
            type="button"
            onClick={openEnginesModal}
            className="cb-btn-ghost inline-flex items-center gap-1 h-8 px-2.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium"
            title="本地计算引擎与组件管理"
          >
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            <span>引擎</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="cb-topbar-hide-mobile cb-btn-secondary inline-flex items-center gap-1 h-7 px-2 ml-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono font-medium"
          title="打开全局命令面板 (Ctrl/Cmd + K)"
        >
          <Command className="w-3 h-3" />K
        </button>
      </div>
    </header>
  );
};
