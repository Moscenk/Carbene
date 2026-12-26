import React, { useEffect, useMemo } from 'react';
import { Command, Search, X } from 'lucide-react';
import { isTauriRuntime } from '../kernel/kernelBridge';
import { MECHANISM_PRESETS } from '../kernel/mechanismPresets';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { useImeSearchQuery } from './useImeSearchQuery';

interface PaletteAction {
  id: string;
  category: string;
  label: string;
  keywords: string;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const open = useWorkspaceStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);

  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const editingNodeId = useWorkspaceStore((s) => s.editingNodeId);
  const openNodeEditor = useWorkspaceStore((s) => s.openNodeEditor);
  const closeNodeEditor = useWorkspaceStore((s) => s.closeNodeEditor);
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const loadTeachingCanvas = useWorkspaceStore((s) => s.loadTeachingCanvas);
  const clearCanvas = useWorkspaceStore((s) => s.clearCanvas);
  const loadMechanismPreset = useWorkspaceStore((s) => s.loadMechanismPreset);
  const toggleLonePairs = useWorkspaceStore((s) => s.toggleLonePairs);
  const setHeatmapMode = useWorkspaceStore((s) => s.setHeatmapMode);
  const toggleHbdHbaBadges = useWorkspaceStore((s) => s.toggleHbdHbaBadges);
  const toggleAtomIds = useWorkspaceStore((s) => s.toggleAtomIds);
  const toggleCipLabels = useWorkspaceStore((s) => s.toggleCipLabels);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const openQuickAddModal = useWorkspaceStore((s) => s.openQuickAddModal);
  const toggle3DDrawer = useWorkspaceStore((s) => s.toggle3DDrawer);
  const toggleCopilotDrawer = useWorkspaceStore((s) => s.toggleCopilotDrawer);
  const toggleBatchDrawer = useWorkspaceStore((s) => s.toggleBatchDrawer);
  const setShowExportModal = useWorkspaceStore((s) => s.setShowExportModal);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const setShowThemeModal = useWorkspaceStore((s) => s.setShowThemeModal);
  const setShowQuantumModal = useWorkspaceStore((s) => s.setShowQuantumModal);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const setShowPredictModal = useWorkspaceStore((s) => s.setShowPredictModal);
  const setShowPhaseModal = useWorkspaceStore((s) => s.setShowPhaseModal);
  const setShowMacroLabModal = useWorkspaceStore((s) => s.setShowMacroLabModal);
  const setShowCrystalModal = useWorkspaceStore((s) => s.setShowCrystalModal);
  const setShowIsomerModal = useWorkspaceStore((s) => s.setShowIsomerModal);
  const openWorkbenchModal = useWorkspaceStore((s) => s.openWorkbenchModal);
  const openNuclearModal = useWorkspaceStore((s) => s.openNuclearModal);
  const setThemePreset = useWorkspaceStore((s) => s.setThemePreset);
  const triggerXtbRefine = useWorkspaceStore((s) => s.triggerXtbRefine);
  const saveCurrentProject = useWorkspaceStore((s) => s.saveCurrentProject);

  const { query, setQuery, inputProps: searchInputProps } = useImeSearchQuery('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  const actions = useMemo<PaletteAction[]>(() => {
    const isDesktop = isTauriRuntime();
    const base: PaletteAction[] = [
      {
        id: 'toggle-view',
        category: '画布与编辑',
        label: editingNodeId
          ? '返回无限合成画布总览'
          : activeNodeId
            ? '进入当前选中节点的 2D 分子编辑器'
            : '新建分子并进入 2D 编辑器',
        keywords: 'canvas editor 2d 返回 画布 编辑',
        run: () =>
          editingNodeId
            ? closeNodeEditor()
            : activeNodeId
              ? openNodeEditor(activeNodeId)
              : addBlankNode(),
      },
      {
        id: 'new-node',
        category: '画布与编辑',
        label: '新建空白分子节点',
        keywords: 'new node blank 新建 节点',
        run: () => addBlankNode(),
      },
      {
        id: 'load-teaching-canvas',
        category: '画布与编辑',
        label: '加载专门教学示范画布（1-溴丁烷 → 1-丁烯 → 1,2-环氧丁烷）',
        keywords: 'teaching tutorial demo 教学 示范 示例 路线',
        run: () => loadTeachingCanvas(),
      },
      {
        id: 'clear-canvas',
        category: '画布与编辑',
        label: '清空当前画布恢复空白工作区',
        keywords: 'clear reset empty blank 清空 空白 画布',
        run: () => clearCanvas(),
      },
      {
        id: 'save-r2c',
        category: '文件与项目',
        label: '保存 Carbene 工程文件 (.r2c)',
        keywords: 'save r2c chemdoc 保存 工程 项目',
        run: () => void saveCurrentProject(),
      },
      {
        id: 'save-as-r2c',
        category: '文件与项目',
        label: '另存为 Carbene 工程文件 (.r2c)',
        keywords: 'save as r2c 另存为 工程 导出',
        run: () => void useWorkspaceStore.getState().saveCurrentProjectAs(),
      },
      {
        id: 'save-all-r2c',
        category: '文件与项目',
        label: '全部保存所有打开的画布到各自原文件 (.r2c)',
        keywords: 'save all r2c 全部保存 批量保存 工程',
        run: () => void useWorkspaceStore.getState().saveAllProjects(),
      },
      {
        id: 'save-all-as-r2c',
        category: '文件与项目',
        label: '全部另存为所有打开的画布 (.r2c)',
        keywords: 'save all as r2c 全部另存为 批量另存为 工程',
        run: () => void useWorkspaceStore.getState().saveAllProjectsAs(),
      },
      {
        id: 'inspector-spec',
        category: '多功能查看器',
        label: '打开波谱分析（HOSE NMR / IR + 2D 原子高亮联动）',
        keywords: 'nmr ir spectroscopy hose spectrum 波谱 核磁 红外',
        run: () => setInspectorTab('spec'),
      },
      {
        id: 'inspector-quantum',
        category: '多功能查看器',
        label: '打开立体分析（异构/共振 · CIP (R)/(S) · 杂化 VSEPR）',
        keywords: 'cip r s e z stereo isomer tautomer resonance vsepr 手性 立体 异构 共振',
        run: () => setInspectorTab('quantum'),
      },
      {
        id: 'inspector-build',
        category: '添加物质与构建',
        label: '打开结构模板与多肽 / DNA / RNA 序列构建器',
        keywords: 'template peptide dna rna biopolymer 模板 多肽 核酸 大分子',
        run: () => openQuickAddModal('templates'),
      },
      {
        id: 'inspector-tools',
        category: '多功能查看器',
        label: '打开物化分析（命名/描述符/pKa · HMO 分子轨道 · 配位分析）',
        keywords: 'pka clogp tpsa hmo homo lumo coord cft 物化 量化 轨道 配位',
        run: () => setInspectorTab('tools'),
      },
      {
        id: 'toggle-cip',
        category: '原子叠层',
        label: '切换 2D CIP 手性 R/S 与 E/Z 标注',
        keywords: 'cip r s e z stereo 手性 立体',
        run: toggleCipLabels,
      },
      {
        id: 'open-quantum-lab',
        category: '化学实验室',
        label: '打开量子计算器（MO / VSEPR / 氢轨道 / 波谱 / CFT）',
        keywords: 'quantum huckel homo lumo ir nmr spectroscopy cft 量子 计算器 波谱 红外 核磁 晶体场 实验室',
        run: () => setShowQuantumModal(true),
      },
      {
        id: 'open-periodic-table',
        category: '化学实验室',
        label: '打开完整 118 元素交互式周期表',
        keywords: 'periodic table elements 118 周期表 元素',
        run: () => setShowPeriodicModal(true),
      },
      {
        id: 'open-macro-lab',
        category: '化学实验室',
        label: '打开宏观实验过程模拟器（装置 · 液液分层/析晶/产气 · 动力学演进 · 萃取后处理）',
        keywords: 'macro lab experiment flask reflux phase separation workup kinetics sop 宏观 实验 装置 分层 后处理 萃取 动力学',
        run: () => setShowMacroLabModal(true),
      },
      {
        id: 'open-nuclear-lab',
        category: '化学实验室',
        label: '打开核化学实验室（衰变链/Bateman · Q 值 · 核素图 · 画布同位素标记）',
        keywords: 'nuclear decay bateman fission fusion isotope q-value segre 核化学 核反应 衰变 同位素 裂变 聚变',
        run: () => openNuclearModal(null),
      },
      {
        id: 'open-phase-diagram',
        category: '化学实验室',
        label: '打开热力学与相图（T–x/P–x · Pourbaix · ΔG/动力学）',
        keywords: 'phase pourbaix nasa9 gem thermo kinetics arrhenius eyring sweep 相图 腐蚀 钝化 热力学 动力学',
        run: () => setShowPhaseModal(true),
      },
      {
        id: 'open-crystal-lab',
        category: '化学实验室',
        label: '打开晶体与结构实验室（.cif · 3D 晶胞/配位多面体 · 粉末 XRD）',
        keywords: 'crystal cif xrd polyhedra supercell 晶体 晶胞 衍射',
        run: () => setShowCrystalModal(true),
      },
      {
        id: 'open-isomer-explorer',
        category: '化学实验室',
        label: '打开立体异构体 / 互变异构 / 共振极限式全景展开器',
        keywords: 'isomer stereoisomer tautomer resonance 异构 互变 共振',
        run: () => setShowIsomerModal(true),
      },
      {
        id: 'open-weighing-workbench',
        category: '实验工作台',
        label: '打开全路线称量配料与实验投料单工作台',
        keywords: 'weighing stoichiometry prep sheet 称量 配料 投料单',
        run: () => openWorkbenchModal('stoich'),
      },
      {
        id: 'open-titration-beaker',
        category: '实验工作台',
        label: '打开可视化滴定管与指示剂变色烧杯实验室',
        keywords: 'titration beaker indicator buffer pka 滴定 烧杯 指示剂 缓冲',
        run: () => openWorkbenchModal('titration'),
      },
      ...(isDesktop
        ? [
            {
              id: 'open-reaction-predict',
              category: '化学实验室',
              label: '离线反应预测 · ReactionT5',
              keywords: 'predict reaction t5 ml 预测',
              run: () => setShowPredictModal(true),
            },
          ]
        : []),
      {
        id: 'open-theme',
        category: '外观与配色',
        label: '外观与配色',
        keywords: 'theme color palette 主题 配色 暖白 冷白 暗夜 温馨 护眼 灰阶',
        run: () => setShowThemeModal(true),
      },
      {
        id: 'theme-warm-white',
        category: '外观与配色',
        label: '切换主题：暖白',
        keywords: 'warm white 暖白 默认',
        run: () => setThemePreset('bauhaus-studio'),
      },
      {
        id: 'theme-epaper',
        category: '外观与配色',
        label: '切换主题：温馨',
        keywords: 'epaper warm 温馨 暖纸',
        run: () => setThemePreset('epaper-warm'),
      },
      {
        id: 'theme-mono',
        category: '外观与配色',
        label: '切换主题：灰阶',
        keywords: 'mono black white 灰阶 黑白',
        run: () => setThemePreset('mono-high-contrast'),
      },
      {
        id: 'theme-dark',
        category: '外观与配色',
        label: '切换主题：暗夜',
        keywords: 'dark night 暗夜 深色',
        run: () => setThemePreset('dark-slate'),
      },
      {
        id: 'open-export',
        category: '科研导出',
        label: '打开期刊反应式 / SI & SOP / Smart-PNG / LaTeX chemfig 导出',
        keywords: 'export svg png chemfig latex acs cdxml si sop 导出 期刊',
        run: () => setShowExportModal(true),
      },
      ...(isDesktop
        ? [
            {
              id: 'open-engines',
              category: '引擎与组件',
              label: '打开引擎与组件（GFN2-xTB / ReactionT5v2 / OpenBabel）',
              keywords: 'engine xtb reactiont5 t5 obabel python onnx portable 引擎 便携',
              run: () => openEnginesModal(),
            },
          ]
        : []),
      ...(isDesktop
        ? [
            {
              id: 'xtb-refine',
              category: '量子化学计算',
              label: '运行 xTB 3D 构象优化与福井热图',
              keywords: 'xtb gfn2 fukui quantum 3d 优化 量化',
              run: () => void triggerXtbRefine(),
            },
          ]
        : []),
      {
        id: 'toggle-3d',
        category: '工作区抽屉',
        label: '展开 / 折叠右侧 3D 实时构象视窗',
        keywords: '3d 3dmol conformer drawer 抽屉',
        run: toggle3DDrawer,
      },
      {
        id: 'toggle-batch',
        category: '工作区抽屉',
        label: '展开 / 折叠底部多分子 SDF 高通量筛选表',
        keywords: 'sdf batch lipinski table 批量 筛选',
        run: toggleBatchDrawer,
      },
      {
        id: 'toggle-copilot',
        category: '工作区抽屉',
        label: '打开 / 关闭 AI 助手',
        keywords: 'ai copilot assistant 助手 副驾驶',
        run: toggleCopilotDrawer,
      },
      {
        id: 'heatmap-gasteiger',
        category: '原子叠层',
        label: '开启 Gasteiger 部分电荷热图',
        keywords: 'gasteiger charge heatmap 电荷 热图',
        run: () => setHeatmapMode('gasteiger'),
      },
      {
        id: 'heatmap-fukui-nuc',
        category: '原子叠层',
        label: '开启 Fukui f⁻ 亲核反应位点热图',
        keywords: 'fukui nuc 亲核 热图',
        run: () => setHeatmapMode('fukui-nuc'),
      },
      {
        id: 'heatmap-fukui-elec',
        category: '原子叠层',
        label: '开启 Fukui f⁺ 亲电反应位点热图',
        keywords: 'fukui elec 亲电 热图',
        run: () => setHeatmapMode('fukui-elec'),
      },
      {
        id: 'heatmap-off',
        category: '原子叠层',
        label: '关闭原子热图叠层',
        keywords: 'heatmap off 关闭 热图',
        run: () => setHeatmapMode('none'),
      },
      {
        id: 'toggle-lp',
        category: '原子叠层',
        label: '切换孤对电子显示',
        keywords: 'lone pair 孤对电子',
        run: toggleLonePairs,
      },
      {
        id: 'toggle-hbd',
        category: '原子叠层',
        label: '切换氢键给体/受体 (HBD/HBA) 徽章',
        keywords: 'hbd hba hydrogen bond 氢键',
        run: toggleHbdHbaBadges,
      },
      {
        id: 'toggle-atom-ids',
        category: '原子叠层',
        label: '切换原子编号显示',
        keywords: 'atom id number 编号',
        run: toggleAtomIds,
      },
    ];

    const presetActions: PaletteAction[] = MECHANISM_PRESETS.map((preset) => ({
      id: `preset-${preset.id}`,
      category: '弯箭头机理预设（进入 2D 编辑器）',
      label: `加载机理：${preset.name}`,
      keywords: `${preset.name} ${preset.subtitle} mechanism preset 机理 弯箭头`,
      run: () => {
        loadMechanismPreset(preset.id, true);
        openNodeEditor(useWorkspaceStore.getState().activeNodeId, true);
      },
    }));

    return [...base, ...presetActions];
  }, [
    activeNodeId,
    addBlankNode,
    clearCanvas,
    closeNodeEditor,
    editingNodeId,
    loadMechanismPreset,
    loadTeachingCanvas,
    openNodeEditor,
    saveCurrentProject,
    setHeatmapMode,
    setShowExportModal,
    openEnginesModal,
    setShowThemeModal,
    setShowQuantumModal,
    setShowPeriodicModal,
    setShowPredictModal,
    setThemePreset,
    toggle3DDrawer,
    toggleAtomIds,
    toggleCipLabels,
    setInspectorTab,
    toggleBatchDrawer,
    toggleCopilotDrawer,
    toggleHbdHbaBadges,
    toggleLonePairs,
    triggerXtbRefine,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q),
    );
  }, [actions, query]);

  if (!open) return null;

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-start justify-center pt-20 p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-slate-800">
          <Search className="w-4 h-4 cb-text-accent" />
          <input
            autoFocus
            type="text"
            {...searchInputProps}
            placeholder="输入命令直达任何功能（如：导出 chemfig、xTB、咖啡因、Diels-Alder、氢键）..."
            className="cb-search-input flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              未找到匹配命令。按 Esc 关闭，或直接在顶部查库栏输入分子名称/SMILES。
            </div>
          ) : (
            filtered.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  a.run();
                  setOpen(false);
                  setQuery('');
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-800 flex items-center justify-between gap-2 transition-colors"
              >
                <span className="text-xs text-slate-100">{a.label}</span>
                <span className="text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                  {a.category}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Command className="w-3 h-3" />
            统一工作区 · 无模式隔离 · 所有功能全局直达
          </span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  );
};
