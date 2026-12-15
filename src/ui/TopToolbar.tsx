import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Atom,
  BookOpen,
  Camera,
  CircleDot,
  Cpu,
  ChevronDown,
  Command,
  CornerUpRight,
  Download,
  Eraser,
  Eye,
  Flame,
  FlaskConical,
  FolderOpen,
  GitBranch,
  Grid3X3,
  Hexagon,
  Layers,
  MousePointer2,
  Palette,
  Pentagon,
  Plus,
  Redo2,
  Save,
  Search,
  Sparkles,
  Spline,
  Table2,
  Tag,
  Undo2,
  Wrench,
  Zap,
} from 'lucide-react';
import { isTauriRuntime, openChemFile } from '../kernel/kernelBridge';
import { elementByNum } from '../kernel/localKernel';
import { CarbeneLogo } from './CarbeneLogo';
import {
  useWorkspaceStore,
  type EditorTool,
  type HeatmapMode,
} from '../store/useWorkspaceStore';

const QUICK_ELEMENTS: Array<{ z: number; symbol: string; title: string }> = [
  { z: 6, symbol: 'C', title: '碳' },
  { z: 7, symbol: 'N', title: '氮' },
  { z: 8, symbol: 'O', title: '氧' },
  { z: 16, symbol: 'S', title: '硫' },
  { z: 15, symbol: 'P', title: '磷' },
  { z: 9, symbol: 'F', title: '氟' },
  { z: 17, symbol: 'Cl', title: '氯' },
  { z: 35, symbol: 'Br', title: '溴' },
];

const HEATMAP_CYCLE: HeatmapMode[] = ['none', 'gasteiger', 'fukui-nuc', 'fukui-elec'];
const HEATMAP_LABEL: Record<HeatmapMode, string> = {
  none: '热图: 关',
  gasteiger: '电荷热图',
  'fukui-nuc': '福井 f⁻',
  'fukui-elec': '福井 f⁺',
};

export const TopToolbar: React.FC = () => {
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const closeNodeEditor = useWorkspaceStore((s) => s.closeNodeEditor);
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const activeElement = useWorkspaceStore((s) => s.activeElement);
  const setActiveElement = useWorkspaceStore((s) => s.setActiveElement);

  const showLonePairs = useWorkspaceStore((s) => s.showLonePairs);
  const toggleLonePairs = useWorkspaceStore((s) => s.toggleLonePairs);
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
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const toggleFormulaAnnotations = useWorkspaceStore((s) => s.toggleFormulaAnnotations);
  const showFormulaAnnotations = useWorkspaceStore((s) => s.showFormulaAnnotations);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const locale = useWorkspaceStore((s) => s.locale);
  const setLocale = useWorkspaceStore((s) => s.setLocale);
  const isEn = locale === 'en';

  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const canUndo = useWorkspaceStore((s) => s.undoStack.length > 0);
  const canRedo = useWorkspaceStore((s) => s.redoStack.length > 0);

  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const saveCurrentProject = useWorkspaceStore((s) => s.saveCurrentProject);

  const [openMenu, setOpenMenu] = useState<'view' | 'tools' | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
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

  const toolButtons: Array<{ id: EditorTool; label: string; icon: React.ReactNode }> = [
    { id: 'select', label: '框选 (V)', icon: <MousePointer2 className="w-3.5 h-3.5" /> },
    { id: 'bond', label: '键/原子 (B)', icon: <Atom className="w-3.5 h-3.5" /> },
    { id: 'chain', label: '碳链 (K)', icon: <Spline className="w-3.5 h-3.5" /> },
    { id: 'arrow2', label: '2e弯箭头', icon: <CornerUpRight className="w-3.5 h-3.5" /> },
    { id: 'arrow1', label: '1e鱼钩', icon: <Zap className="w-3.5 h-3.5" /> },
    { id: 'benzene', label: '苯环', icon: <Hexagon className="w-3.5 h-3.5" /> },
    { id: 'cyclohexane', label: '六元环', icon: <Hexagon className="w-3.5 h-3.5 opacity-70" /> },
    { id: 'cyclopentane', label: '五元环', icon: <Pentagon className="w-3.5 h-3.5" /> },
    { id: 'wedge', label: '楔形键', icon: <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-bold">▲</span> },
    { id: 'dash', label: '虚线键', icon: <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-bold">≡</span> },
    { id: 'erase', label: '擦除', icon: <Eraser className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="h-12 shrink-0 bg-slate-900/95 border-b border-slate-800 px-3 flex items-center justify-between gap-2 select-none min-w-0">
      {/* 左侧品牌与上下文返回/新建 */}
      <div className="flex items-center gap-2 shrink min-w-0 flex-1">
        <div className="flex items-center gap-1.5 pr-2 border-r border-slate-800 shrink-0">
          <CarbeneLogo size={26} className="shrink-0" />
          <div className="leading-tight hidden sm:block">
            <div className="text-xs font-semibold text-slate-100">Carbene</div>
            <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">v{__APP_VERSION__}</div>
          </div>
        </div>

        {editingNodeId ? (
          <button
            type="button"
            onClick={closeNodeEditor}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-500/40 hover:bg-sky-500/30 text-xs font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回无限画布
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => addBlankNode()}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs border border-slate-700"
              title="新建空白分子节点"
            >
              <Plus className="w-3.5 h-3.5 text-sky-400" />
              {isEn ? 'New' : '新节点'}
            </button>
            <button
              type="button"
              onClick={() => void handleOpenFile()}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs border border-slate-700"
              title="打开 .mol / .sdf / .chemdoc / Smart-PNG / Smart-SVG"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              {isEn ? 'Open' : '打开'}
            </button>
            {isDesktop && (
              <button
                type="button"
                onClick={() => void saveCurrentProject()}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs border border-slate-700"
                title="保存到本地 SQLite 项目库 (.chemdoc)"
              >
                <Save className="w-3.5 h-3.5 text-emerald-400" />
                {isEn ? 'Save' : '保存'}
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

      {/* 中间区域：上下文自适应生长（2D 编辑器工具条 OR 无限画布快速查库） */}
      <div
        className={`flex-1 min-w-0 flex items-center gap-1.5 ${
          editingNodeId ? 'justify-start overflow-x-auto no-scrollbar' : 'justify-center'
        }`}
      >
        {editingNodeId ? (
          <>
            <div className="flex items-center gap-0.5 bg-slate-950/80 border border-slate-800 rounded-md p-0.5 shrink-0">
              {toolButtons.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTool(t.id)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                    activeTool === t.id
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                  title={t.label}
                >
                  {t.icon}
                  <span className="hidden 2xl:inline">{t.label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-0.5 bg-slate-950/80 border border-slate-800 rounded-md p-0.5 shrink-0">
              {QUICK_ELEMENTS.map((el) => (
                <button
                  key={el.z}
                  type="button"
                  onClick={() => {
                    setActiveElement(el.z);
                    if (activeTool === 'erase') setActiveTool('bond');
                  }}
                  className={`px-1.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-mono transition-colors ${
                    activeElement === el.z
                      ? 'bg-emerald-500 text-slate-950 font-bold'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                  title={el.title}
                >
                  {el.symbol}
                </button>
              ))}
              {!QUICK_ELEMENTS.some((e) => e.z === activeElement) && (
                <button
                  type="button"
                  onClick={() => setShowPeriodicModal(true)}
                  className="px-1.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-mono bg-amber-500 text-slate-950 font-bold"
                  title="当前已从周期表选用的元素（点击重新选择）"
                >
                  {elementByNum(activeElement).symbol}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPeriodicModal(true)}
                className="px-1.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] text-amber-300 hover:bg-slate-800 border-l border-slate-800 ml-0.5"
                title="打开 118 元素周期表选定绘图元素"
              >
                118▾
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('build')}
                className="px-1.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] text-sky-300 hover:bg-slate-800"
                title="打开 304+ 结构模板与多肽/核酸构建器"
              >
                模板
              </button>
            </div>
          </>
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
              placeholder="分子名 / SMILES / pep:AGFV / dna:ATGC / 2-溴丙烷"
              className="flex-1 min-w-0 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={searching}
              className="shrink-0 px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[calc(0.6875rem*var(--cb-text-scale))] disabled:opacity-50"
            >
              {searching ? '解析中' : '导入'}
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
              : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
          }`}
          title="分子分析面板（3D / 波谱 / 手性 / 模板 / 物化）"
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>检查器</span>
        </button>

        <button
          type="button"
          onClick={() => setShowRetroModal(true)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium bg-slate-800/60 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors"
          title="确定性逆合成战略断键规划器 (⇒)"
        >
          <GitBranch className="w-3.5 h-3.5 text-sky-400 shrink-0" />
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
              : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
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
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium bg-slate-800/60 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors"
          title="导出图片、期刊反应式、SI/SOP 与 LaTeX/CDXML"
        >
          <Download className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>导出</span>
        </button>

        {isDesktop && (
          <button
            type="button"
            onClick={openEnginesModal}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-sans font-medium bg-slate-800/60 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors"
            title="本地计算引擎与组件管理（GFN2-xTB / ReactionT5v2 / OpenBabel / 便携模式）"
          >
            <Cpu className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{isEn ? 'Engines' : '引擎'}</span>
          </button>
        )}

        <div className="w-px h-5 bg-slate-800 mx-0.5" />

        {/* 视图叠层分组菜单（孤对电子 / 电荷福井热图 / 一键标注） */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'view' ? null : 'view'))}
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
                : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
            title="画布叠层与标注选项（孤对电子 / 热图 / 一键标注）"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>{isEn ? 'View' : '视图'}</span>
            <ChevronDown className="w-3 h-3 opacity-75 shrink-0" />
          </button>

          {openMenu === 'view' && (
            <div className="absolute right-0 top-full mt-1.5 w-60 z-50 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-1.5 space-y-0.5 text-xs font-sans">
              <div className="px-2.5 py-1 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-500 uppercase tracking-wider">
                {isEn ? 'Canvas Overlays' : '画布叠层与标注'}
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
            </div>
          )}
        </div>

        {/* 工具箱分组菜单（元素表 / 百科 / 识图 / 批量 / 主题） */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'tools' ? null : 'tools'))}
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
                : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
            title="化学工具箱（元素周期表 / 物质百科 / OCSR 识图 / 批量筛选 / 主题）"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span>{isEn ? 'Tools' : '工具箱'}</span>
            {batchCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-sans font-medium">
                {batchCount}
              </span>
            )}
            <ChevronDown className="w-3 h-3 opacity-75 shrink-0" />
          </button>

          {openMenu === 'tools' && (
            <div className="absolute right-0 top-full mt-1.5 w-60 z-50 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-1.5 space-y-0.5 text-xs">
              <div className="px-2 py-0.5 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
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
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-mono">
                    {batchCount}
                  </span>
                )}
              </button>

              <div className="my-1 border-t border-slate-800" />
              <div className="px-2 py-0.5 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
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
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setLocale(isEn ? 'zh' : 'en')}
          className="inline-flex items-center px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-700 font-mono"
          title={isEn ? '切换为中文界面' : 'Switch to English UI'}
        >
          {isEn ? '中' : 'EN'}
        </button>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-700 font-mono"
          title={isEn ? 'Command Palette (Ctrl/Cmd + K)' : '打开全局命令面板 (Ctrl/Cmd + K)'}
        >
          <Command className="w-3 h-3" />K
        </button>
      </div>
    </header>
  );
};
