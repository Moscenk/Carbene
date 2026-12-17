import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Atom,
  BookOpen,
  Box,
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
  Tag,
  TrendingUp,
  Undo2,
  Wrench,
} from 'lucide-react';
import { isTauriRuntime, openChemFile } from '../kernel/kernelBridge';
import { computeSummary } from '../kernel/localKernel';
import { formatDisplayFormulaSubscript } from '../kernel/physicalStateEngine';
import { computeRuntimeEdition, isMobileRuntime } from '../kernel/runtimeEdition';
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
  const hydrogenDisplayMode = useWorkspaceStore((s) => s.hydrogenDisplayMode);
  const setHydrogenDisplayMode = useWorkspaceStore((s) => s.setHydrogenDisplayMode);
  const heatmapMode = useWorkspaceStore((s) => s.heatmapMode);
  const setHeatmapMode = useWorkspaceStore((s) => s.setHeatmapMode);

  const show3DDrawer = useWorkspaceStore((s) => s.show3DDrawer);
  const toggle3DDrawer = useWorkspaceStore((s) => s.toggle3DDrawer);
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
  const setShowSandboxModal = useWorkspaceStore((s) => s.setShowSandboxModal);
  const setShowQuantumModal = useWorkspaceStore((s) => s.setShowQuantumModal);
  const setShowPredictModal = useWorkspaceStore((s) => s.setShowPredictModal);
  const setShowPhaseModal = useWorkspaceStore((s) => s.setShowPhaseModal);
  const setShowMacroLabModal = useWorkspaceStore((s) => s.setShowMacroLabModal);
  const setShowCrystalModal = useWorkspaceStore((s) => s.setShowCrystalModal);
  const setShowIsomerModal = useWorkspaceStore((s) => s.setShowIsomerModal);
  const openWorkbenchModal = useWorkspaceStore((s) => s.openWorkbenchModal);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const toggleFormulaAnnotations = useWorkspaceStore((s) => s.toggleFormulaAnnotations);
  const showFormulaAnnotations = useWorkspaceStore((s) => s.showFormulaAnnotations);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);

  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const canUndo = useWorkspaceStore((s) => s.undoStack.length > 0);
  const canRedo = useWorkspaceStore((s) => s.redoStack.length > 0);

  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const saveCurrentProject = useWorkspaceStore((s) => s.saveCurrentProject);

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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isDesktop = isTauriRuntime();

  const handleQuickLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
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
      await importRawFile(opened.fileName, opened.extension, opened.textContent);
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
  const editionTier = edition.id.endsWith('-extended')
    ? 'Extended'
    : edition.id.endsWith('-standard')
      ? 'Standard'
      : 'Lite';
  const editionTierClass =
    editionTier === 'Extended'
      ? 'cb-tier-gold'
      : editionTier === 'Standard'
        ? 'cb-tier-silver'
        : 'cb-tier-bronze';

  return (
    <header className="cb-header-bar min-h-12 shrink-0 bg-slate-900/95 border-b border-slate-800 px-2 sm:px-3 pt-[env(safe-area-inset-top)] flex items-center justify-between gap-1.5 sm:gap-2 select-none min-w-0 overflow-x-auto">
      {/* 左侧品牌、运行模式双框标识（平台框 + 铜/银/金三档框）与上下文返回/新建 */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
        <div className="flex items-center gap-1.5 pr-1.5 sm:pr-2 border-r border-slate-800 shrink-0">
          <CarbeneLogo size={26} className="shrink-0" />
          <div className="leading-tight hidden sm:block">
            <div className="text-xs font-semibold text-slate-100">Carbene</div>
            <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">v{__APP_VERSION__}</div>
          </div>
          <button
            type="button"
            onClick={() => openEnginesModal()}
            title={edition.tooltip}
            data-runtime-edition={edition.id}
            className="cb-edition-group shrink-0 hover:opacity-90 transition-opacity"
          >
            <span className="cb-edition-platform px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-semibold tracking-tight">
              {editionPlatform}
            </span>
            <span className={`${editionTierClass} px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-semibold tracking-tight`}>
              {editionTier}
            </span>
          </button>
        </div>

        {editingNodeId ? (
          <button
            type="button"
            onClick={closeNodeEditor}
            className="cb-pill-accent inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回无限画布
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => addBlankNode()}
              className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs"
              title="新建空白分子节点"
            >
              <Plus className="w-3.5 h-3.5 text-slate-400" />
              新节点
            </button>
            <button
              type="button"
              onClick={() => void handleOpenFile()}
              className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs"
              title="打开 .mol / .sdf / .chemdoc / Smart-PNG / Smart-SVG"
            >
              <FolderOpen className="w-3.5 h-3.5 text-slate-400" />
              打开
            </button>
            {isDesktop && (
              <button
                type="button"
                onClick={() => void saveCurrentProject()}
                className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs"
                title="保存到本地 SQLite 项目库 (.chemdoc)"
              >
                <Save className="w-3.5 h-3.5 text-slate-400" />
                保存
              </button>
            )}
          </>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".mol,.sdf,.svg,.png,.chemdoc,.json"
          className="hidden"
          onChange={(e) => void handleWebFileChange(e)}
        />
      </div>

      {/* 中间区域：上下文自适应（2D 编辑状态条 OR 无限画布快速查库） */}
      <div className="flex-1 min-w-0 flex items-center gap-1.5 justify-center">
        {editingNodeId ? (
          <div className="flex items-center gap-2 min-w-0 px-3 py-1 rounded-md bg-slate-950/80 border border-slate-800 text-xs">
            <span className="text-slate-400 shrink-0 hidden sm:inline">2D 编辑</span>
            <span className="font-semibold text-slate-100 truncate max-w-[200px]">
              {activeEditingNode?.title ?? '未命名分子'}
            </span>
            {activeEditingNode && activeEditingSummary && (
              <span className="cb-pill-accent px-1.5 py-0.5 rounded font-mono text-[calc(0.625rem*var(--cb-text-scale))] shrink-0">
                {formatDisplayFormulaSubscript(activeEditingNode.graph)}
              </span>
            )}
            <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500 hidden lg:inline truncate">
              左侧浮动工具栏切换绘键/元素 · Enter 推演弯箭头
            </span>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleQuickLookup(e)}
            className="flex items-center gap-1.5 flex-1 min-w-[7rem] max-w-xl bg-slate-950 border border-slate-800 focus-within:border-sky-500/60 rounded-md px-2.5 py-1"
          >
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="搜索分子名、CAS、SMILES 或序列…"
              className="flex-1 min-w-0 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={searching}
              className="cb-pill-accent shrink-0 px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-medium disabled:opacity-50"
            >
              {searching ? '解析中' : '加入画布'}
            </button>
          </form>
        )}
      </div>

      {/* 右侧三层精简功能区：历史 + 核心高频操作 + 视图/工具箱分组菜单 + ⌘K */}
      <div className="flex items-center gap-1 shrink-0" ref={menuContainerRef}>
        <button
          type="button"
          onClick={undo}
          disabled={!canUndo}
          className="p-1.5 rounded text-slate-300 hover:bg-slate-800 disabled:opacity-30"
          title="撤销 (Ctrl+Z)"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={!canRedo}
          className="p-1.5 rounded text-slate-300 hover:bg-slate-800 disabled:opacity-30"
          title="重做 (Ctrl+Y)"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-slate-800 mx-0.5" />

        <button
          type="button"
          onClick={toggle3DDrawer}
          style={
            show3DDrawer
              ? {
                  backgroundColor: 'var(--cb-toggle-on-bg)',
                  borderColor: 'var(--cb-toggle-on-border)',
                  color: 'var(--cb-toggle-on-fg)',
                }
              : undefined
          }
          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium border transition-colors ${
            show3DDrawer
              ? ''
              : 'cb-btn-secondary'
          }`}
          title="分子分析面板（3D / 波谱 / 手性 / 模板 / 物化）"
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>检查器</span>
        </button>

        <button
          type="button"
          onClick={() => setShowRetroModal(true)}
          className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium"
          title="确定性逆合成战略断键规划器 (⇒)"
        >
          <GitBranch className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>逆合成</span>
        </button>

        <button
          type="button"
          onClick={toggleCopilotDrawer}
          style={
            showCopilotDrawer
              ? {
                  backgroundColor: 'var(--cb-toggle-on-bg)',
                  borderColor: 'var(--cb-toggle-on-border)',
                  color: 'var(--cb-toggle-on-fg)',
                }
              : undefined
          }
          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium border transition-colors ${
            showCopilotDrawer
              ? ''
              : 'cb-btn-secondary'
          }`}
          title={
            isAiModelActive
              ? `AI 副驾驶已启用：${aiConfig?.model}`
              : '切换 AI 副驾驶与查库面板'
          }
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>AI/查库</span>
          {isAiModelActive && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
              aria-label="模型已启用"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowExportModal(true)}
          className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium"
          title="导出图片、期刊反应式、SI/SOP 与 LaTeX/CDXML"
        >
          <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>导出</span>
        </button>

        {isDesktop && (
          <button
            type="button"
            onClick={openEnginesModal}
            className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium"
            title="本地计算引擎与组件管理（GFN2-xTB / ReactionT5v2 / OpenBabel / 便携模式）"
          >
            <Cpu className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>引擎</span>
          </button>
        )}

        <div className="w-px h-5 bg-slate-800 mx-0.5" />

        {/* 视图叠层分组菜单（孤对电子 / 2D 氢显示 / 电荷福井热图 / 一键标注） */}
        <div className="relative">
          <button
            ref={viewBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('view')}
            style={
              openMenu === 'view' || showLonePairs || heatmapMode !== 'none' || showFormulaAnnotations
                ? {
                    backgroundColor: 'var(--cb-toggle-on-bg)',
                    borderColor: 'var(--cb-toggle-on-border)',
                    color: 'var(--cb-toggle-on-fg)',
                  }
                : undefined
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium border transition-colors ${
              openMenu === 'view' || showLonePairs || heatmapMode !== 'none' || showFormulaAnnotations
                ? ''
                : 'cb-btn-secondary'
            }`}
            title="画布叠层与标注选项（孤对电子 / 热图 / 一键标注）"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>视图</span>
            <ChevronDown className="w-3 h-3 opacity-75 shrink-0" />
          </button>

          {openMenu === 'view' &&
            menuPos &&
            createPortal(
              <div
                ref={portalMenuRef}
                style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 120 }}
                className="cb-bauhaus-card w-64 bg-slate-900 border border-slate-700 p-1.5 space-y-0.5 text-xs font-sans"
              >
              <div className="px-2.5 py-1 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                画布叠层与标注
              </div>
              <button
                type="button"
                onClick={toggleLonePairs}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <CircleDot className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="truncate font-normal">孤对电子显示</span>
                </span>
                <span
                  style={
                    showLonePairs
                      ? {
                          backgroundColor: 'var(--cb-toggle-on-bg)',
                          borderColor: 'var(--cb-toggle-on-border)',
                          color: 'var(--cb-toggle-on-fg)',
                        }
                      : undefined
                  }
                  className={`px-2 py-0.5 rounded text-[calc(0.65rem*var(--cb-text-scale))] font-sans font-medium border shrink-0 ${
                    showLonePairs ? '' : 'bg-slate-800/70 text-slate-400 border-slate-700/70'
                  }`}
                >
                  {showLonePairs ? '开' : '关'}
                </span>
              </button>

              <div className="px-2.5 py-1.5 space-y-1">
                <div className="flex items-center justify-between text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                  <span>2D 氢原子显示</span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                    {hydrogenDisplayMode === 'smart'
                      ? '无机展开'
                      : hydrogenDisplayMode === 'all'
                        ? '全显式键'
                        : hydrogenDisplayMode === 'hetero'
                          ? '杂原子键'
                          : '骨骼合并'}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-0.5 rounded bg-slate-950/70 border border-slate-700 p-0.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                  {(
                    [
                      { id: 'smart', label: '智能' },
                      { id: 'all', label: '全展开' },
                      { id: 'hetero', label: '杂原子' },
                      { id: 'none', label: '全合并' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setHydrogenDisplayMode(opt.id)}
                      style={
                        hydrogenDisplayMode === opt.id
                          ? {
                              backgroundColor: 'var(--cb-toggle-on-bg)',
                              borderColor: 'var(--cb-toggle-on-border)',
                              color: 'var(--cb-toggle-on-fg)',
                            }
                          : undefined
                      }
                      className={`px-1 py-0.5 rounded border text-center transition-colors ${
                        hydrogenDisplayMode === opt.id
                          ? 'font-semibold'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={cycleHeatmap}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Flame className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="truncate font-normal">电子热图模式</span>
                </span>
                <span
                  style={
                    heatmapMode !== 'none'
                      ? {
                          backgroundColor: 'var(--cb-toggle-on-bg)',
                          borderColor: 'var(--cb-toggle-on-border)',
                          color: 'var(--cb-toggle-on-fg)',
                        }
                      : undefined
                  }
                  className={`px-2 py-0.5 rounded text-[calc(0.65rem*var(--cb-text-scale))] font-sans font-medium border shrink-0 ${
                    heatmapMode !== 'none' ? '' : 'bg-slate-800/70 text-slate-400 border-slate-700/70'
                  }`}
                >
                  {HEATMAP_LABEL[heatmapMode].replace('热图: ', '')}
                </span>
              </button>

              <button
                type="button"
                onClick={toggleFormulaAnnotations}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Tag className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="truncate font-normal">一键标注分子式/MW</span>
                </span>
                <span
                  style={
                    showFormulaAnnotations
                      ? {
                          backgroundColor: 'var(--cb-toggle-on-bg)',
                          borderColor: 'var(--cb-toggle-on-border)',
                          color: 'var(--cb-toggle-on-fg)',
                        }
                      : undefined
                  }
                  className={`px-2 py-0.5 rounded text-[calc(0.65rem*var(--cb-text-scale))] font-sans font-medium border shrink-0 ${
                    showFormulaAnnotations ? '' : 'bg-slate-800/70 text-slate-400 border-slate-700/70'
                  }`}
                >
                  {showFormulaAnnotations ? '开' : '关'}
                </span>
              </button>
              </div>,
              document.body
            )}
        </div>

        {/* 工具箱分组菜单（元素表 / 百科 / 识图 / 批量 / 主题） */}
        <div className="relative">
          <button
            ref={toolsBtnRef}
            type="button"
            onClick={() => toggleHeaderMenu('tools')}
            style={
              openMenu === 'tools' || showBatchDrawer
                ? {
                    backgroundColor: 'var(--cb-toggle-on-bg)',
                    borderColor: 'var(--cb-toggle-on-border)',
                    color: 'var(--cb-toggle-on-fg)',
                  }
                : undefined
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium border transition-colors ${
              openMenu === 'tools' || showBatchDrawer
                ? ''
                : 'cb-btn-secondary'
            }`}
            title="化学工具箱（元素周期表 / 物质百科 / OCSR 识图 / 批量筛选 / 主题）"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span>工具箱</span>
            {batchCount > 0 && (
              <span className="cb-pill-accent px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-sans font-medium">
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
                  setShowSandboxModal(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
              >
                <FlaskConical className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>反应沙盒与互动闯关</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  setShowQuantumModal(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
              >
                <Atom className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <span>量子 / 波谱 / CFT 实验室</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  setShowMacroLabModal(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
              >
                <FlaskConical className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>宏观实验过程 (装置 / 分层 / 后处理)</span>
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
                <span>热力学相图 (T-x / Pourbaix)</span>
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
                <span>晶体 3D / CIF / 粉末 XRD</span>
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
                <span>称量配料与滴定烧杯工作台</span>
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
                <span>异构体 / 互变 / 共振展开</span>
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
                  <span>AI 反应预测 (ReactionT5)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  openEnginesModal();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
              >
                <Cpu className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>计算引擎中心 (T5 / xTB)</span>
              </button>

              <div className="my-1 border-t border-slate-800" />

              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  setShowThemeModal(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 text-left"
              >
                <Palette className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>主题与配色</span>
              </button>
              </div>,
              document.body
            )}
        </div>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-mono"
          title="打开全局命令面板 (Ctrl/Cmd + K)"
        >
          <Command className="w-3 h-3" />K
        </button>
      </div>
    </header>
  );
};
