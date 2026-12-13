import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Atom,
  BookOpen,
  Camera,
  Command,
  CornerUpRight,
  Download,
  Eraser,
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
  Table2,
  Tag,
  Undo2,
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
  const toggleFormulaAnnotations = useWorkspaceStore((s) => s.toggleFormulaAnnotations);
  const showFormulaAnnotations = useWorkspaceStore((s) => s.showFormulaAnnotations);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);

  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const canUndo = useWorkspaceStore((s) => s.undoStack.length > 0);
  const canRedo = useWorkspaceStore((s) => s.redoStack.length > 0);

  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const saveCurrentProject = useWorkspaceStore((s) => s.saveCurrentProject);

  const DEFAULT_RIGHT_ORDER = [
    'inspector',
    'periodic',
    'retro',
    'encyclopedia',
    'ocsr',
    'annotate',
    'batch',
    'copilot',
    'theme',
    'export',
    'cmd',
  ] as const;
  type ToolbarRightId = (typeof DEFAULT_RIGHT_ORDER)[number];

  const [rightOrder, setRightOrder] = useState<ToolbarRightId[]>(() => {
    try {
      const saved = localStorage.getItem('carbene.toolbarOrder.v1');
      if (saved) {
        const parsed = JSON.parse(saved) as string[];
        const valid = parsed.filter((id): id is ToolbarRightId =>
          (DEFAULT_RIGHT_ORDER as readonly string[]).includes(id)
        );
        for (const id of DEFAULT_RIGHT_ORDER) {
          if (!valid.includes(id)) valid.push(id);
        }
        return valid;
      }
    } catch {
      // ignore
    }
    return [...DEFAULT_RIGHT_ORDER];
  });
  const [dragToolbarId, setDragToolbarId] = useState<ToolbarRightId | null>(null);

  const reorderToolbarItem = (fromId: ToolbarRightId, toId: ToolbarRightId) => {
    if (fromId === toId) return;
    setRightOrder((prev) => {
      const next = [...prev];
      const fi = next.indexOf(fromId);
      const ti = next.indexOf(toId);
      if (fi < 0 || ti < 0) return prev;
      const [item] = next.splice(fi, 1);
      next.splice(ti, 0, item);
      try {
        localStorage.setItem('carbene.toolbarOrder.v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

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
    { id: 'select', label: '框选', icon: <MousePointer2 className="w-3.5 h-3.5" /> },
    { id: 'bond', label: '键/原子', icon: <Atom className="w-3.5 h-3.5" /> },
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
              新节点
            </button>
            <button
              type="button"
              onClick={() => void handleOpenFile()}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs border border-slate-700"
              title="打开 .mol / .sdf / .chemdoc / Smart-PNG / Smart-SVG"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              打开
            </button>
            {isDesktop && (
              <button
                type="button"
                onClick={() => void saveCurrentProject()}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs border border-slate-700"
                title="保存到本地 SQLite 项目库 (.chemdoc)"
              >
                <Save className="w-3.5 h-3.5 text-emerald-400" />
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
                title="打开 170+ 结构模板与多肽/核酸构建器"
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

      {/* 右侧统一抽屉开关、叠层与命令面板 */}
      <div className="flex items-center gap-1 shrink-0 overflow-x-auto no-scrollbar">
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
          onClick={toggleLonePairs}
          className={`px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
            showLonePairs
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
              : 'bg-slate-800/60 text-slate-400 border-slate-700 hover:text-slate-200'
          }`}
          title="显示/隐藏孤对电子"
        >
          孤对
        </button>

        <button
          type="button"
          onClick={cycleHeatmap}
          className={`px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
            heatmapMode !== 'none'
              ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
              : 'bg-slate-800/60 text-slate-400 border-slate-700 hover:text-slate-200'
          }`}
          title="切换电荷 / 福井指数热图"
        >
          {HEATMAP_LABEL[heatmapMode]}
        </button>

        <div className="w-px h-5 bg-slate-800 mx-0.5" />

        {(() => {
          const rightButtonMap: Record<ToolbarRightId, React.ReactNode> = {
            inspector: (
              <button
                type="button"
                onClick={toggle3DDrawer}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
                  show3DDrawer
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                    : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
                title="分子分析面板（3D / 波谱 / 手性 / 模板 / 物化） · 可拖拽调整顺序"
              >
                <Layers className="w-3.5 h-3.5" />
                检查器
              </button>
            ),
            periodic: (
              <button
                type="button"
                onClick={() => setShowPeriodicModal(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-800/60 hover:bg-slate-800 text-slate-300 border border-slate-700"
                title="打开完整 118 元素交互式周期表 · 可拖拽调整顺序"
              >
                <Grid3X3 className="w-3.5 h-3.5 text-amber-400" />
                元素表
              </button>
            ),
            retro: (
              <button
                type="button"
                onClick={() => setShowRetroModal(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-800/60 hover:bg-slate-800 text-slate-300 border border-slate-700"
                title="确定性逆合成战略断键规划器 (⇒) · 可拖拽调整顺序"
              >
                <GitBranch className="w-3.5 h-3.5 text-violet-400" />
                逆合成
              </button>
            ),
            encyclopedia: (
              <button
                type="button"
                onClick={() => setShowEncyclopediaModal(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-800/60 hover:bg-slate-800 text-slate-300 border border-slate-700"
                title="打开化学物质百科（CAS / 熔沸点 / pKa / GHS 安全 / 一键插入） · 可拖拽调整顺序"
              >
                <BookOpen className="w-3.5 h-3.5 text-sky-400" />
                百科
              </button>
            ),
            ocsr: (
              <button
                type="button"
                onClick={() => setShowOcsrModal(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-800/60 hover:bg-slate-800 text-slate-300 border border-slate-700"
                title="图片识别转 2D 结构式 (OCSR · 支持拖图/粘贴截图) · 可拖拽调整顺序"
              >
                <Camera className="w-3.5 h-3.5 text-emerald-400" />
                识图
              </button>
            ),
            annotate: (
              <button
                type="button"
                onClick={toggleFormulaAnnotations}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border"
                style={
                  showFormulaAnnotations
                    ? { background: 'var(--cb-toggle-on-bg)', borderColor: 'var(--cb-toggle-on-border)', color: 'var(--cb-toggle-on-fg)' }
                    : { background: 'var(--cb-toggle-off-bg)', borderColor: 'var(--cb-toggle-off-border)', color: 'var(--cb-toggle-off-fg)' }
                }
                title="一键在画布节点下方标注结构简式、分子式、分子量与精确质量 · 可拖拽调整顺序"
              >
                <Tag className="w-3.5 h-3.5" />
                一键标注
              </button>
            ),
            batch: (
              <button
                type="button"
                onClick={toggleBatchDrawer}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
                  showBatchDrawer
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
                title="展开/折叠多分子 SDF 高通量筛选表 · 可拖拽调整顺序"
              >
                <Table2 className="w-3.5 h-3.5" />
                批量
                {batchCount > 0 && (
                  <span className="px-1 rounded bg-emerald-500/30 text-emerald-200 text-[calc(0.625rem*var(--cb-text-scale))] font-mono">
                    {batchCount}
                  </span>
                )}
              </button>
            ),
            copilot: (
              <button
                type="button"
                onClick={toggleCopilotDrawer}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border ${
                  showCopilotDrawer
                    ? 'bg-violet-500/20 text-violet-300 border-violet-500/40'
                    : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
                title={
                  isAiModelActive
                    ? `AI 副驾驶已启用：${aiConfig?.model} · 可拖拽调整顺序`
                    : '打开 / 关闭 AI 副驾驶与查库 · 可拖拽调整顺序'
                }
              >
                <Sparkles className="w-3.5 h-3.5" />
                AI/查库
                {isAiModelActive && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                    aria-label="模型已启用"
                  />
                )}
              </button>
            ),
            theme: (
              <button
                type="button"
                onClick={() => setShowThemeModal(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                title="切换电纸书 / 纯黑白灰 / 暗夜预设或自定义配色 · 可拖拽调整顺序"
              >
                <Palette className="w-3.5 h-3.5 text-sky-400" />
                主题
              </button>
            ),
            export: (
              <button
                type="button"
                onClick={() => setShowExportModal(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                title="导出图片、LaTeX 代码与本地引擎设置 · 可拖拽调整顺序"
              >
                <Download className="w-3.5 h-3.5 text-sky-400" />
                导出
              </button>
            ),
            cmd: (
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-700 font-mono"
                title="打开全局命令面板 (Ctrl/Cmd + K) · 可拖拽调整顺序"
              >
                <Command className="w-3 h-3" />K
              </button>
            ),
          };
          return rightOrder.map((id) => (
            <div
              key={id}
              draggable
              onDragStart={(e) => {
                setDragToolbarId(id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', id);
              }}
              onDragOver={(e) => {
                if (dragToolbarId && dragToolbarId !== id) {
                  e.preventDefault();
                }
              }}
              onDrop={(e) => {
                if (dragToolbarId && dragToolbarId !== id) {
                  e.preventDefault();
                  reorderToolbarItem(dragToolbarId, id);
                }
                setDragToolbarId(null);
              }}
              onDragEnd={() => setDragToolbarId(null)}
              className={`shrink-0 transition-opacity ${dragToolbarId === id ? 'opacity-50' : ''}`}
            >
              {rightButtonMap[id]}
            </div>
          ));
        })()}
      </div>
    </header>
  );
};