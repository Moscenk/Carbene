import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Atom,
  Box,
  ChevronDown,
  Command,
  CornerUpRight,
  Download,
  Eraser,
  FlaskConical,
  Grid3X3,
  Orbit,
  TestTubes,
  FolderOpen,
  Hexagon,
  Palette,
  Pentagon,
  Plus,
  Redo2,
  Save,
  Search,
  Sparkles,
  Table2,
  Undo2,
  Zap,
} from 'lucide-react';
import { openChemFile } from '../kernel/kernelBridge';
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
  { z: 79, symbol: 'Au', title: '金 (过渡金属)' },
  { z: 27, symbol: 'Co', title: '钴 (过渡金属)' },
  { z: 46, symbol: 'Pd', title: '钯 (过渡金属)' },
];

const HEATMAP_CYCLE: HeatmapMode[] = ['none', 'gasteiger', 'fukui-nuc', 'fukui-elec'];
const HEATMAP_LABEL: Record<HeatmapMode, string> = {
  none: '热图: 关',
  gasteiger: '热图: Gasteiger',
  'fukui-nuc': '热图: Fukui f⁻',
  'fukui-elec': '热图: Fukui f⁺',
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

  const setShowExportModal = useWorkspaceStore((s) => s.setShowExportModal);
  const setShowThemeModal = useWorkspaceStore((s) => s.setShowThemeModal);
  const setShowPredictModal = useWorkspaceStore((s) => s.setShowPredictModal);
  const setShowSandboxModal = useWorkspaceStore((s) => s.setShowSandboxModal);
  const setShowQuantumModal = useWorkspaceStore((s) => s.setShowQuantumModal);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const reactionModelEnabled = useWorkspaceStore((s) => s.reactionModelEnabled);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);

  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const canUndo = useWorkspaceStore((s) => s.undoStack.length > 0);
  const canRedo = useWorkspaceStore((s) => s.redoStack.length > 0);

  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const saveCurrentProject = useWorkspaceStore((s) => s.saveCurrentProject);

  const [quickQuery, setQuickQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [labMenuOpen, setLabMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const labMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!labMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (labMenuRef.current && !labMenuRef.current.contains(e.target as Node)) {
        setLabMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLabMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [labMenuOpen]);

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
    { id: 'bond', label: '键/原子', icon: <Atom className="w-3.5 h-3.5" /> },
    { id: 'arrow2', label: '2e弯箭头', icon: <CornerUpRight className="w-3.5 h-3.5" /> },
    { id: 'arrow1', label: '1e鱼钩', icon: <Zap className="w-3.5 h-3.5" /> },
    { id: 'benzene', label: '苯环', icon: <Hexagon className="w-3.5 h-3.5" /> },
    { id: 'cyclohexane', label: '六元环', icon: <Hexagon className="w-3.5 h-3.5 opacity-70" /> },
    { id: 'cyclopentane', label: '五元环', icon: <Pentagon className="w-3.5 h-3.5" /> },
    { id: 'wedge', label: '楔形键', icon: <span className="text-[11px] font-bold">▲</span> },
    { id: 'dash', label: '虚线键', icon: <span className="text-[11px] font-bold">≡</span> },
    { id: 'erase', label: '擦除', icon: <Eraser className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="h-12 shrink-0 bg-slate-900/95 border-b border-slate-800 px-3 flex items-center justify-between gap-2 select-none">
      {/* 左侧品牌与上下文返回/新建 */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center gap-1.5 pr-2 border-r border-slate-800">
          <CarbeneLogo size={26} className="shrink-0" />
          <div className="leading-tight hidden sm:block">
            <div className="text-xs font-semibold text-slate-100">Carbene</div>
            <div className="text-[9px] text-slate-400">v{__APP_VERSION__}</div>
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
            <button
              type="button"
              onClick={() => void saveCurrentProject()}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs border border-slate-700"
              title="保存到本地 SQLite 项目库 (.chemdoc)"
            >
              <Save className="w-3.5 h-3.5 text-emerald-400" />
              保存
            </button>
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
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] transition-colors ${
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
                  className={`px-1.5 py-0.5 rounded text-[11px] font-mono transition-colors ${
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
                  className="px-1.5 py-0.5 rounded text-[11px] font-mono bg-amber-500 text-slate-950 font-bold"
                  title="当前已从周期表选用的元素（点击重新选择）"
                >
                  {elementByNum(activeElement).symbol}
                </button>
              )}
            </div>
          </>
        ) : (
          <form
            onSubmit={(e) => void handleQuickLookup(e)}
            className="flex items-center gap-1.5 w-full max-w-md min-w-[180px] bg-slate-950 border border-slate-800 focus-within:border-sky-500/60 rounded-md px-2.5 py-1"
          >
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="输入分子名 / SMILES（如：咖啡因、CNC(=O)C、c1ccccc1）"
              className="flex-1 min-w-0 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={searching}
              className="shrink-0 px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[11px] disabled:opacity-50"
            >
              {searching ? '解析中' : '导入'}
            </button>
          </form>
        )}
      </div>

      {/* 右侧统一抽屉开关、叠层与命令面板 */}
      <div className="flex items-center gap-1 shrink-0">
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
          className={`px-2 py-1 rounded text-[11px] border ${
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
          className={`px-2 py-1 rounded text-[11px] border ${
            heatmapMode !== 'none'
              ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
              : 'bg-slate-800/60 text-slate-400 border-slate-700 hover:text-slate-200'
          }`}
          title="循环切换 Gasteiger 电荷 / Fukui 亲核 / Fukui 亲电热图"
        >
          {HEATMAP_LABEL[heatmapMode]}
        </button>

        <div className="w-px h-5 bg-slate-800 mx-0.5" />

        <button
          type="button"
          onClick={toggle3DDrawer}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border ${
            show3DDrawer
              ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
              : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
          }`}
          title="展开/折叠右侧 3D 实时构象与 xTB 面板"
        >
          <Box className="w-3.5 h-3.5" />
          3D
        </button>

        <button
          type="button"
          onClick={toggleBatchDrawer}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border ${
            showBatchDrawer
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
              : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
          }`}
          title="展开/折叠多分子 SDF 高通量筛选表"
        >
          <Table2 className="w-3.5 h-3.5" />
          批量
          {batchCount > 0 && (
            <span className="px-1 rounded bg-emerald-500/30 text-emerald-200 text-[10px] font-mono">
              {batchCount}
            </span>
          )}
        </button>

        {/* 实验室功能收纳菜单（释放顶栏空间，同步支持 Ctrl+K 直达） */}
        <div ref={labMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setLabMenuOpen((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border ${
              labMenuOpen
                ? 'bg-sky-500/25 text-sky-200 border-sky-400'
                : 'bg-sky-500/15 text-sky-300 border-sky-500/40 hover:bg-sky-500/25'
            }`}
            title="打开化学实验室工具集（反应沙盒 / 全栈实验室 / 118 元素周期表 / 离线反应预测）"
          >
            <Orbit className="w-3.5 h-3.5" />
            实验室
            {reactionModelEnabled && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="离线反应预测模型已启用" />
            )}
            <ChevronDown className="w-3 h-3 opacity-80" />
          </button>

          {labMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-64 rounded-lg bg-slate-900 border border-slate-700 shadow-2xl py-1 z-50">
              <button
                type="button"
                onClick={() => {
                  setLabMenuOpen(false);
                  setShowSandboxModal(true);
                }}
                className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-start gap-2.5"
              >
                <TestTubes className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-medium text-slate-100">反应沙盒与闯关</div>
                  <div className="text-[10px] text-slate-400">Eyring 动力学竞争 · 光/热切换 · 3D 轨迹</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLabMenuOpen(false);
                  setShowQuantumModal(true);
                }}
                className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-start gap-2.5"
              >
                <Orbit className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-medium text-slate-100">全栈化学实验室</div>
                  <div className="text-[10px] text-slate-400">HMO · 波谱 IR/NMR · 晶体场 CFT · 滴定</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLabMenuOpen(false);
                  setShowPeriodicModal(true);
                }}
                className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-start gap-2.5"
              >
                <Grid3X3 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-medium text-slate-100">元素周期表 (118 元素)</div>
                  <div className="text-[10px] text-slate-400">含镧系/锕系 · 一键设为 2D 绘图元素</div>
                </div>
              </button>
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                onClick={() => {
                  setLabMenuOpen(false);
                  setShowPredictModal(true);
                }}
                className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-start gap-2.5"
              >
                <FlaskConical
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    reactionModelEnabled ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <div>
                  <div className="text-xs font-medium text-slate-100">
                    离线反应预测 (L2){reactionModelEnabled ? ' · 已启用' : ''}
                  </div>
                  <div className="text-[10px] text-slate-400">ReactionT5v2-forward · 默认关闭按需下载</div>
                </div>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleCopilotDrawer}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border ${
            showCopilotDrawer
              ? 'bg-violet-500/20 text-violet-300 border-violet-500/40'
              : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:bg-slate-800'
          }`}
          title="展开/折叠确定性查库与 AI 化学副驾驶"
        >
          <Sparkles className="w-3.5 h-3.5" />
          AI/查库
        </button>

        <button
          type="button"
          onClick={() => setShowThemeModal(true)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
          title="切换电纸书 / 纯黑白灰 / 暗夜预设或自定义配色"
        >
          <Palette className="w-3.5 h-3.5 text-sky-400" />
          主题
        </button>

        <button
          type="button"
          onClick={() => setShowExportModal(true)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
          title="ACS SVG / Smart-PNG / LaTeX chemfig 导出与本地引擎体检"
        >
          <Download className="w-3.5 h-3.5 text-sky-400" />
          导出
        </button>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-700 font-mono"
          title="打开全局命令面板 (Ctrl/Cmd + K)"
        >
          <Command className="w-3 h-3" />K
        </button>
      </div>
    </header>
  );
};