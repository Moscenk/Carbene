import type { EnergyStationaryPoint } from '../kernel/mechanismKnowledgeBase';
import {
  patchSdfWithCoords3D,
  sdfToAllAtomXyz,
  type ReactionTrajectory,
} from '../viewer3d/trajectoryBuilder';
export type OrbitalOverlay3D = 'none' | 'homo' | 'lumo';
export interface ActiveTrajectoryState { title: string; trajectory: ReactionTrajectory; energyProfile: EnergyStationaryPoint[]; }
import { create } from 'zustand';
import {
  exportV2000Molfile,
  extractSmartSvgMetadata,
  extractSmartPngLocal,
  recomputeStoichDagLocal,
} from '../kernel/dagAndExport';
import {
  analyzeGraph,
  cancelL3Compute,
  dbSaveProject,
  getEngineCapabilities,
  parseMolfileV2000,
  parseSdfBatch,
  recomputeCanvasDag,
  downloadReactionModel,
  enablePortableMode as invokeEnablePortableMode,
  getPortableInfo,
  getReactionModelStatus,
  importConfigFile,
  loadAppConfigJson,
  predictReactionOffline,
  runCurvedArrows,
  runXtbRefine,
  saveAppConfigJson,
  saveTextFile,
  type PortableInfo,
  type ReactionModelStatus,
  type ReactionPredictionResult,
} from '../kernel/kernelBridge';
import { analyzeGraphLocal, cloneGraph, computeSummary } from '../kernel/localKernel';
import { MECHANISM_PRESETS } from '../kernel/mechanismPresets';
import type {
  BondStereo,
  CanvasDocument,
  CanvasNode,
  ChemGraph,
  CurvedArrowOp,
  EngineCapabilities,
  SdfBatchRow,
} from '../kernel/types';
import { lookupStructureByName } from '../services/lookupService';
import {
  applyScaleToDocument,
  applyThemeToDocument,
  loadPersistedTheme,
  resolveTheme,
  savePersistedTheme,
  TEXT_SCALE_MAX,
  TEXT_SCALE_MIN,
  THEME_PRESETS,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  type CustomThemeColors,
} from '../theme/themes';
import {
  analyzeChemWorker,
  clean2DGraphWorker,
  molfileTo3DSdfWorker,
  sanitizeStereoGraphWorker,
  smilesTo2DMolfileWorker,
  type OclChemAnalysisResult,
} from '../services/oclWorkerClient';

export type InspectorTab = '3d' | 'spec' | 'quantum' | 'build' | 'tools';

export interface CustomAiPresetItem {
  id: string;
  label: string;
  deployMode: 'api' | 'local';
  baseUrl: string;
  model: string;
}

export interface SavedEndpointSnapshot {
  baseUrl: string;
  model?: string;
  deployMode?: 'api' | 'local';
}

export interface PersistedAiConfig {
  presetId: string;
  deployMode: 'api' | 'local';
  baseUrl: string;
  model: string;
  apiKey: string;
  useLocalOnly: boolean;
  customPresets: CustomAiPresetItem[];
  savedModelsByPreset?: Record<string, string[]>;
  savedEndpointsByPreset?: Record<string, SavedEndpointSnapshot>;
}

export type EditorTool =
  | 'bond'
  | 'arrow2'
  | 'arrow1'
  | 'benzene'
  | 'cyclohexane'
  | 'cyclopentane'
  | 'wedge'
  | 'dash'
  | 'erase';

export type HeatmapMode = 'none' | 'gasteiger' | 'fukui-nuc' | 'fukui-elec';
export type RenderStyle3D = 'ball-stick' | 'sphere' | 'stick';
export type SurfaceMode3D = 'none' | 'vdw' | 'esp';

function buildEmptyCanvasDoc(): CanvasDocument {
  return {
    id: 'carbene-workspace',
    title: '未命名化学画布',
    nodes: [],
    edges: [],
  };
}

function makeTeachingGraph(
  id: string,
  atoms: Array<{ id: number; z: number; x: number; y: number }>,
  bonds: Array<{ id: number; from: number; to: number; order: number }>
): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map((a) => ({
      id: a.id,
      atomic_num: a.z,
      formal_charge: 0,
      radical_electrons: 0,
      isotope: null,
      pos_2d: [a.x, a.y],
      pos_3d: null,
      implicit_h: 0,
      lone_pairs: 0,
    })),
    bonds: bonds.map((b) => ({
      id: b.id,
      from: b.from,
      to: b.to,
      order: b.order,
      stereo: 'None',
    })),
    overlays: {
      partial_charges: [],
      charge_source: 'GasteigerL1',
      fukui_nucleophilic: null,
      fukui_electrophilic: null,
      hbd_atoms: [],
      hba_atoms: [],
      diagnostics: [],
    },
  };
  return analyzeGraphLocal(raw, true).graph;
}

/**
 * 专门的教学示范合成路线：1-溴丁烷 —(t-BuOK, Δ / E2)→ 1-丁烯 —(mCPBA, CH₂Cl₂ / 环氧化)→ 1,2-环氧丁烷
 * 每一步底物、试剂与产物均严格符合真实有机化学，且与反应箭头「机理 ▾」查表及底部收率级联完全联动。
 */
function buildTeachingRouteDoc(): CanvasDocument {
  const bromobutane = makeTeachingGraph(
    'teach-node-1',
    [
      { id: 1, z: 6, x: 100, y: 220 },
      { id: 2, z: 6, x: 162.4, y: 184 },
      { id: 3, z: 6, x: 224.7, y: 220 },
      { id: 4, z: 6, x: 287.1, y: 184 },
      { id: 5, z: 35, x: 349.4, y: 220 },
    ],
    [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 1 },
      { id: 3, from: 3, to: 4, order: 1 },
      { id: 4, from: 4, to: 5, order: 1 },
    ]
  );

  const butene = makeTeachingGraph(
    'teach-node-2',
    [
      { id: 1, z: 6, x: 120, y: 220 },
      { id: 2, z: 6, x: 182.4, y: 184 },
      { id: 3, z: 6, x: 244.7, y: 220 },
      { id: 4, z: 6, x: 307.1, y: 184 },
    ],
    [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 1 },
      { id: 3, from: 3, to: 4, order: 2 },
    ]
  );

  const epoxybutane = makeTeachingGraph(
    'teach-node-3',
    [
      { id: 1, z: 6, x: 120, y: 220 },
      { id: 2, z: 6, x: 182.4, y: 184 },
      { id: 3, z: 6, x: 244.7, y: 220 },
      { id: 4, z: 6, x: 316.7, y: 220 },
      { id: 5, z: 8, x: 280.7, y: 157.6 },
    ],
    [
      { id: 1, from: 1, to: 2, order: 1 },
      { id: 2, from: 2, to: 3, order: 1 },
      { id: 3, from: 3, to: 4, order: 1 },
      { id: 4, from: 3, to: 5, order: 1 },
      { id: 5, from: 4, to: 5, order: 1 },
    ]
  );

  const n1: CanvasNode = {
    id: 'teach-node-1',
    title: '步骤 1 · 1-溴丁烷（起始卤代烃）',
    x: 60,
    y: 110,
    graph: bromobutane,
    notes: '在底部投料栏修改克数观察整条合成路线实时级联重算；点击右侧箭头「机理 ▾」查看 E2 消除细节',
  };
  const n2: CanvasNode = {
    id: 'teach-node-2',
    title: '步骤 2 · 1-丁烯（E2 消除中间体）',
    x: 490,
    y: 110,
    graph: butene,
    notes: '大位阻强碱 t-BuOK 促使 1-溴丁烷经反式共平面 E2 消除高选择性生成端烯；右侧可查看 ¹H NMR 与 3D 构象',
  };
  const n3: CanvasNode = {
    id: 'teach-node-3',
    title: '步骤 3 · 1,2-环氧丁烷（目标环氧化物）',
    x: 920,
    y: 110,
    graph: epoxybutane,
    notes: 'mCPBA 经蝴蝶式协同过渡态完成环氧化；双击任意卡片即可进入 2D 结构与弯箭头编辑器',
  };

  const raw: CanvasDocument = {
    id: 'carbene-teaching-route',
    title: '教学示范：1-溴丁烷 → 1-丁烯 → 1,2-环氧丁烷',
    nodes: [n1, n2, n3],
    edges: [
      {
        id: 'teach-edge-1',
        reactants: [
          {
            node_id: 'teach-node-1',
            coeff: 1,
            equiv: 1,
            mass_g: 10.0,
            moles_mmol: 0,
            is_limiting: true,
          },
        ],
        products: [
          {
            node_id: 'teach-node-2',
            coeff: 1,
            equiv: 1,
            mass_g: null,
            moles_mmol: 0,
            is_limiting: false,
          },
        ],
        yield_percent: 85,
        reagents_text: 't-BuOK / Δ',
        mechanism_arrows: [],
      },
      {
        id: 'teach-edge-2',
        reactants: [
          {
            node_id: 'teach-node-2',
            coeff: 1,
            equiv: 1,
            mass_g: null,
            moles_mmol: 0,
            is_limiting: true,
          },
        ],
        products: [
          {
            node_id: 'teach-node-3',
            coeff: 1,
            equiv: 1,
            mass_g: null,
            moles_mmol: 0,
            is_limiting: false,
          },
        ],
        yield_percent: 90,
        reagents_text: 'mCPBA / CH₂Cl₂',
        mechanism_arrows: [],
      },
    ],
  };

  return recomputeStoichDagLocal(raw);
}

export interface WorkspaceState {
  doc: CanvasDocument;
  activeNodeId: string;
  editingNodeId: string | null; // null = 无限画布总览；非 null = 共享 2D 分子编辑态
  undoStack: CanvasDocument[];
  redoStack: CanvasDocument[];

  // 共享 2D 编辑器状态
  activeTool: EditorTool;
  activeElement: number;
  draftArrows: CurvedArrowOp[];
  mechanismError: string | null;

  // 视觉叠层与可折叠抽屉（统一工作区，永不锁死功能）
  showLonePairs: boolean;
  heatmapMode: HeatmapMode;
  showHbdHbaBadges: boolean;
  showAtomIds: boolean;
  showCipLabels: boolean;
  highlightedAtomIds: number[];
  activeOclAnalysis: OclChemAnalysisResult | null;
  inspectorTab: InspectorTab;
  customCubeData: { name: string; content: string } | null;
  customCubeIsoval: number;
  show3DDrawer: boolean;
  showCopilotDrawer: boolean;
  showBatchDrawer: boolean;
  showExportModal: boolean;
  showThemeModal: boolean;
  showEncyclopediaModal: boolean;
  showOcsrModal: boolean;
  showFormulaAnnotations: boolean;
  /** 当前处于 2D 贴附/并环模式的模板（null 表示未激活） */
  activeTemplate: { id: string; nameZh: string; smiles: string } | null;
  showPredictModal: boolean;
  commandPaletteOpen: boolean;
  portableInfo: PortableInfo | null;
  reactionModelEnabled: boolean;
  reactionModelDir: string;
  pythonCustomPath: string;
  reactionModelStatus: ReactionModelStatus | null;
  isDownloadingModel: boolean;
  isPredictingReaction: boolean;
  lastReactionPrediction: ReactionPredictionResult | null;
  themeId: string;
  customColors: CustomThemeColors;
  /** 界面整体缩放倍率（含间距与图标） */
  uiScale: number;
  /** 纯文字缩放倍率 */
  textScale: number;

  // 3D 与 L3 xTB 状态
  active3DSdf: string;
  active3DSource: 'MMFF94s' | 'GFN2-xTB' | null;
  active3DError: string | null;
  showBondLengths3D: boolean;
  showSandboxModal: boolean;
  showQuantumModal: boolean;
  showPeriodicModal: boolean;
  orbitalOverlay3D: OrbitalOverlay3D;
  activeTrajectory: ActiveTrajectoryState | null;
  is3DLoading: boolean;
  isXtbRunning: boolean;
  renderStyle3D: RenderStyle3D;
  surfaceMode3D: SurfaceMode3D;
  showHydrogens3D: boolean;
  xtbCustomPath: string;
  obabelCustomPath: string;
  aiConfig: PersistedAiConfig | null;
  capabilities: EngineCapabilities | null;

  // 批量多分子 SDF 筛选表
  batchRows: SdfBatchRow[];
  batchSourceName: string;

  statusMessage: string;

  // Actions
  refreshCapabilities: () => Promise<void>;
  setXtbCustomPath: (p: string) => void;
  setObabelCustomPath: (p: string) => void;
  setAiConfig: (cfg: PersistedAiConfig) => void;
  selectNode: (nodeId: string) => void;
  openNodeEditor: (nodeId: string, preserveDraftArrows?: boolean) => void;
  closeNodeEditor: () => void;
  moveNode: (nodeId: string, x: number, y: number) => void;
  addBlankNode: (x?: number, y?: number, title?: string) => void;
  loadTeachingCanvas: () => void;
  clearCanvas: () => void;
  deleteNode: (nodeId: string) => Promise<void>;
  connectNodesWithReaction: (fromNodeId: string, toNodeId: string) => Promise<void>;
  spawnReactionStepFromNode: (nodeId: string) => Promise<void>;
  applyEdgeMechanismProduct: (edgeId: string, productGraph: ChemGraph, mechanismTitle: string) => Promise<void>;
  insertTemplateSmiles: (name: string, smiles: string, note?: string) => Promise<void>;
  updateEdgeYield: (edgeId: string, yieldPercent: number) => Promise<void>;
  updateEdgeReactantMass: (edgeId: string, nodeId: string, massG: number) => Promise<void>;
  updateEdgeReagents: (edgeId: string, text: string) => void;

  // 2D 编辑动作（针对当前 activeNodeId）
  setActiveTool: (tool: EditorTool) => void;
  setActiveElement: (atomicNum: number) => void;
  commitActiveGraphEdit: (mutator: (draft: ChemGraph) => void, label?: string) => Promise<void>;
  cycleBondOrder: (bondId: number) => Promise<void>;
  setBondStereo: (bondId: number, stereo: BondStereo) => Promise<void>;
  setAtomElement: (atomId: number, atomicNum: number) => Promise<void>;
  adjustAtomCharge: (atomId: number, delta: number) => Promise<void>;
  deleteAtom: (atomId: number) => Promise<void>;
  deleteBond: (bondId: number) => Promise<void>;
  cleanActive2DLayout: () => Promise<void>;

  // 弯箭头草稿与生长新节点
  addDraftArrow: (op: CurvedArrowOp) => void;
  removeLastDraftArrow: () => void;
  clearDraftArrows: () => void;
  submitDraftArrows: () => Promise<void>;
  loadMechanismPreset: (presetId: string, withArrows?: boolean) => void;

  // 叠层、3D 与抽屉开关
  toggleLonePairs: () => void;
  setHeatmapMode: (mode: HeatmapMode) => void;
  toggleHbdHbaBadges: () => void;
  toggleAtomIds: () => void;
  toggleCipLabels: () => void;
  setHighlightedAtomIds: (ids: number[]) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setCustomCubeData: (cube: { name: string; content: string } | null) => void;
  setCustomCubeIsoval: (v: number) => void;
  toggle3DDrawer: () => void;
  toggleCopilotDrawer: () => void;
  toggleBatchDrawer: () => void;
  setShowExportModal: (open: boolean) => void;
  setShowThemeModal: (open: boolean) => void;
  setShowEncyclopediaModal: (open: boolean) => void;
  setShowOcsrModal: (open: boolean) => void;
  toggleFormulaAnnotations: () => void;
  setActiveTemplate: (tpl: { id: string; nameZh: string; smiles: string } | null) => void;
  setShowPredictModal: (open: boolean) => void;
  setShowSandboxModal: (open: boolean) => void;
  setShowQuantumModal: (open: boolean) => void;
  setShowPeriodicModal: (open: boolean) => void;
  setOrbitalOverlay3D: (mode: OrbitalOverlay3D) => void;
  setActiveTrajectory: (traj: ActiveTrajectoryState | null) => void;
  hydratePersistedConfig: () => Promise<void>;
  persistCurrentConfig: () => Promise<void>;
  exportAppConfig: () => Promise<void>;
  importAppConfig: () => Promise<void>;
  exportWorkspaceDocument: () => Promise<void>;
  activatePortableMode: () => Promise<void>;
  setReactionModelEnabled: (enabled: boolean) => void;
  refreshReactionModelStatus: () => Promise<void>;
  downloadOfflineReactionModel: (hfEndpoint?: string) => Promise<void>;
  runOfflineReactionPrediction: (reactantSmiles: string, reagentSmiles: string) => Promise<void>;
  materializePredictedProduct: (smiles: string, reagentsText: string, score: number) => Promise<void>;
  setThemePreset: (themeId: string) => void;
  updateCustomColor: (key: keyof CustomThemeColors, hex: string) => void;
  /** 设置界面整体缩放倍率（含间距与图标） */
  setUiScale: (value: number) => void;
  /** 设置纯文字缩放倍率 */
  setTextScale: (value: number) => void;
  /** 一键重置两项缩放到标准 */
  resetScale: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setRenderStyle3D: (style: RenderStyle3D) => void;
  setSurfaceMode3D: (mode: SurfaceMode3D) => void;
  toggleHydrogens3D: () => void;
  toggleBondLengths3D: () => void;

  // 3D L0 Worker & L3 xTB 调度
  refreshActive3D: () => Promise<void>;
  refreshActiveChemAnalysis: () => Promise<void>;
  triggerXtbRefine: () => Promise<void>;

  // 确定性查库、导入导出与项目存取
  importByNameOrSmiles: (query: string) => Promise<void>;
  importGraphAsNewNode: (title: string, graph: ChemGraph, sourceLabel?: string) => Promise<void>;
  importRawFile: (fileName: string, ext: string, text: string | null, binary?: Uint8Array) => Promise<void>;
  saveCurrentProject: () => Promise<void>;
  loadProjectDocument: (doc: CanvasDocument) => void;
  undo: () => void;
  redo: () => void;
}

const initialDoc = buildEmptyCanvasDoc();
const initialThemePersisted = loadPersistedTheme();
applyThemeToDocument(resolveTheme(initialThemePersisted.themeId, initialThemePersisted.customColors));
applyScaleToDocument(initialThemePersisted.uiScale ?? 1, initialThemePersisted.textScale ?? 1);
let latest3DJobId = 0;
let latestAnalysisJobId = 0;

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  doc: initialDoc,
  activeNodeId: '',
  editingNodeId: null,
  undoStack: [],
  redoStack: [],

  activeTool: 'bond',
  activeElement: 6,
  draftArrows: [],
  mechanismError: null,

  showLonePairs: true,
  heatmapMode: 'none',
  showHbdHbaBadges: true,
  showAtomIds: false,
  showCipLabels: true,
  highlightedAtomIds: [],
  activeOclAnalysis: null,
  inspectorTab: '3d',
  customCubeData: null,
  customCubeIsoval: 0.025,
  show3DDrawer: true,
  showCopilotDrawer: false,
  showBatchDrawer: false,
  showExportModal: false,
  showThemeModal: false,
  showEncyclopediaModal: false,
  showOcsrModal: false,
  showFormulaAnnotations: false,
  activeTemplate: null,
  showPredictModal: false,
  showSandboxModal: false,
  showQuantumModal: false,
  showPeriodicModal: false,
  orbitalOverlay3D: 'none',
  activeTrajectory: null,
  commandPaletteOpen: false,
  portableInfo: null,
  reactionModelEnabled: false,
  reactionModelDir: '',
  pythonCustomPath: '',
  reactionModelStatus: null,
  isDownloadingModel: false,
  isPredictingReaction: false,
  lastReactionPrediction: null,
  themeId: initialThemePersisted.themeId,
  customColors: initialThemePersisted.customColors,
  uiScale: initialThemePersisted.uiScale ?? 1,
  textScale: initialThemePersisted.textScale ?? 1,

  active3DSdf: '',
  active3DSource: null,
  active3DError: null,
  showBondLengths3D: false,
  is3DLoading: false,
  isXtbRunning: false,
  renderStyle3D: 'ball-stick',
  surfaceMode3D: 'none',
  showHydrogens3D: true,
  xtbCustomPath: '',
  obabelCustomPath: '',
  aiConfig: null,
  capabilities: null,

  batchRows: [],
  batchSourceName: '',

  statusMessage: '空白工作区就绪：可新建分子开始绘制、搜索导入结构，或加载教学示范画布',

  refreshCapabilities: async () => {
    const { xtbCustomPath, obabelCustomPath } = get();
    const caps = await getEngineCapabilities(xtbCustomPath, obabelCustomPath);
    set({ capabilities: caps });
  },

  setXtbCustomPath: (p) => { set({ xtbCustomPath: p }); void get().persistCurrentConfig(); },
  setObabelCustomPath: (p) => { set({ obabelCustomPath: p }); void get().persistCurrentConfig(); },
  setAiConfig: (cfg) => { set({ aiConfig: cfg }); void get().persistCurrentConfig(); },

  selectNode: (nodeId) => {
    if (get().activeNodeId === nodeId) return;
    set({ activeNodeId: nodeId, draftArrows: [], mechanismError: null, highlightedAtomIds: [] });
    void get().refreshActive3D();
  },

  openNodeEditor: (nodeId, preserveDraftArrows = false) => {
    const target = get().doc.nodes.find((n) => n.id === nodeId);
    if (!target) return;
    set((s) => ({
      activeNodeId: nodeId,
      editingNodeId: nodeId,
      draftArrows: preserveDraftArrows ? s.draftArrows : [],
      mechanismError: null,
      statusMessage: preserveDraftArrows && s.draftArrows.length > 0
        ? `已进入 2D 编辑器并保留 ${s.draftArrows.length} 根预置弯箭头，按 Enter 立即推演`
        : '已进入共享 2D 分子编辑器（支持 30° 吸附绘键与协同弯箭头推演）',
    }));
    void get().refreshActive3D();
  },

  closeNodeEditor: () => {
    set({
      editingNodeId: null,
      draftArrows: [],
      mechanismError: null,
      statusMessage: '已返回可计算无限合成画布',
    });
  },

  moveNode: (nodeId, x, y) => {
    set((s) => ({
      doc: {
        ...s.doc,
        nodes: s.doc.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
      },
    }));
  },

  addBlankNode: (x, y, title) => {
    const { doc } = get();
    const id = `node-${Date.now()}`;
    const offsetX = x ?? 120 + (doc.nodes.length % 4) * 320;
    const offsetY = y ?? 120 + Math.floor(doc.nodes.length / 4) * 240;
    const newNode: CanvasNode = {
      id,
      title: title || `新分子 #${doc.nodes.length + 1}`,
      x: offsetX,
      y: offsetY,
      graph: {
        id,
        revision: 1,
        atoms: [],
        bonds: [],
        overlays: {
          partial_charges: [],
          charge_source: 'GasteigerL1',
          fukui_nucleophilic: null,
          fukui_electrophilic: null,
          hbd_atoms: [],
          hba_atoms: [],
          diagnostics: [],
        },
      },
      notes: '',
    };
    set((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: { ...s.doc, nodes: [...s.doc.nodes, newNode] },
      activeNodeId: id,
      editingNodeId: id,
      statusMessage: `已新建分子节点「${newNode.title}」`,
    }));
  },

  loadTeachingCanvas: () => {
    const teachingDoc = buildTeachingRouteDoc();
    set((s) => ({
      undoStack: s.doc.nodes.length > 0 ? [...s.undoStack.slice(-29), s.doc] : s.undoStack,
      redoStack: [],
      doc: teachingDoc,
      activeNodeId: teachingDoc.nodes[0]?.id ?? '',
      editingNodeId: null,
      draftArrows: [],
      mechanismError: null,
      highlightedAtomIds: [],
      statusMessage: '已加载教学示范画布：1-溴丁烷 → 1-丁烯 → 1,2-环氧丁烷（可点击箭头「机理 ▾」或双击进入 2D 编辑）',
    }));
    void get().refreshActive3D();
  },

  clearCanvas: () => {
    const emptyDoc = buildEmptyCanvasDoc();
    set((s) => ({
      undoStack: s.doc.nodes.length > 0 ? [...s.undoStack.slice(-29), s.doc] : s.undoStack,
      redoStack: [],
      doc: emptyDoc,
      activeNodeId: '',
      editingNodeId: null,
      draftArrows: [],
      mechanismError: null,
      highlightedAtomIds: [],
      active3DSdf: '',
      active3DSource: null,
      active3DError: null,
      activeOclAnalysis: null,
      statusMessage: '已清空画布',
    }));
  },

  deleteNode: async (nodeId) => {
    const { doc, activeNodeId, editingNodeId } = get();
    const nextNodes = doc.nodes.filter((n) => n.id !== nodeId);
    const nextEdges = doc.edges.filter(
      (e) =>
        !e.reactants.some((r) => r.node_id === nodeId) &&
        !e.products.some((p) => p.node_id === nodeId)
    );
    const updated =
      nextNodes.length > 0
        ? await recomputeCanvasDag({ ...doc, nodes: nextNodes, edges: nextEdges })
        : { ...doc, nodes: [], edges: [] };
    const nextActive = activeNodeId === nodeId ? (nextNodes[0]?.id ?? '') : activeNodeId;
    set((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: updated,
      activeNodeId: nextActive,
      editingNodeId: editingNodeId === nodeId ? null : editingNodeId,
      statusMessage:
        nextNodes.length > 0
          ? '已删除节点并刷新合成路线当量'
          : '已删除节点，当前为空白画布',
    }));
    void get().refreshActive3D();
  },

  connectNodesWithReaction: async (fromNodeId, toNodeId) => {
    if (fromNodeId === toNodeId) return;
    const { doc } = get();
    const edgeId = `edge-${Date.now()}`;
    const nextDoc: CanvasDocument = {
      ...doc,
      edges: [
        ...doc.edges,
        {
          id: edgeId,
          reactants: [
            {
              node_id: fromNodeId,
              coeff: 1,
              equiv: 1,
              mass_g: 5.0,
              moles_mmol: 0,
              is_limiting: true,
            },
          ],
          products: [
            {
              node_id: toNodeId,
              coeff: 1,
              equiv: 1,
              mass_g: null,
              moles_mmol: 0,
              is_limiting: false,
            },
          ],
          yield_percent: 80,
          reagents_text: '',
          mechanism_arrows: [],
        },
      ],
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    set((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: recomputed,
      statusMessage: '已建立反应连线并自动计算投料当量',
    }));
  },

  spawnReactionStepFromNode: async (nodeId) => {
    const { doc } = get();
    const srcNode = doc.nodes.find((n) => n.id === nodeId);
    if (!srcNode) return;
    const prodId = `node-${Date.now()}`;
    const edgeId = `edge-${Date.now()}`;
    const prodGraph = cloneGraph(srcNode.graph);
    prodGraph.id = prodId;
    const prodNode: CanvasNode = {
      id: prodId,
      title: `${srcNode.title} → 下一步产物`,
      x: srcNode.x + 430,
      y: srcNode.y,
      graph: prodGraph,
      notes: '点击反应箭头上的「机理 ▾」可查阅条件机理并自动生成真实转化产物',
    };
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: [...doc.nodes, prodNode],
      edges: [
        ...doc.edges,
        {
          id: edgeId,
          reactants: [
            {
              node_id: srcNode.id,
              coeff: 1,
              equiv: 1,
              mass_g: 5.0,
              moles_mmol: 0,
              is_limiting: true,
            },
          ],
          products: [
            {
              node_id: prodId,
              coeff: 1,
              equiv: 1,
              mass_g: null,
              moles_mmol: 0,
              is_limiting: false,
            },
          ],
          yield_percent: 85,
          reagents_text: '',
          mechanism_arrows: [],
        },
      ],
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    set((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: recomputed,
      activeNodeId: srcNode.id,
      statusMessage: `已从「${srcNode.title}」延伸新反应步：点击箭头上的「机理 ▾」查阅知识库并应用产物`,
    }));
  },

  applyEdgeMechanismProduct: async (edgeId, productGraph, mechanismTitle) => {
    const { doc } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge || edge.products.length === 0) return;
    const targetNodeId = edge.products[0].node_id;
    const targetNode = doc.nodes.find((n) => n.id === targetNodeId);
    if (!targetNode) return;

    let cloned = cloneGraph(productGraph);
    cloned.id = targetNodeId;
    try {
      const cleaned = await clean2DGraphWorker(cloned);
      cloned.atoms.forEach((a) => {
        if (cleaned[a.id]) {
          a.pos_2d = cleaned[a.id];
          a.pos_3d = null;
        }
      });
    } catch {
      // keep transformed 2D coordinates
    }
    try {
      const sanitized = await sanitizeStereoGraphWorker(cloned, false);
      cloned = sanitized.graph;
    } catch {
      // fallback to local sanitizer already applied
    }
    const analyzed = await analyzeGraph(cloned, true);
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === targetNodeId
          ? {
              ...n,
              title: `${mechanismTitle} 产物 (${analyzed.summary.formula})`,
              graph: analyzed.graph,
              notes: `由反应机理「${mechanismTitle}」直接对底物拓扑图转化生成`,
            }
          : n
      ),
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    set((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: recomputed,
      activeNodeId: targetNodeId,
      highlightedAtomIds: [],
      statusMessage: `已应用机理「${mechanismTitle}」并生成真实转化产物（${analyzed.summary.formula}），全路线当量已级联重算`,
    }));
    void get().refreshActive3D();
  },

  insertTemplateSmiles: async (name, smiles, note) => {
    set({ statusMessage: `正在生成模板「${name}」的规范 2D 结构…` });
    try {
      const mol2d = await smilesTo2DMolfileWorker(smiles);
      const [, parsedGraph] = await parseMolfileV2000(mol2d, `tpl-${Date.now()}`);
      await get().importGraphAsNewNode(name, parsedGraph, note || '内置模板库');
    } catch (err: unknown) {
      set({
        statusMessage: `插入模板「${name}」失败：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },

  updateEdgeYield: async (edgeId, yieldPercent) => {
    const { doc } = get();
    const clamped = Math.max(0, Math.min(100, yieldPercent));
    const nextDoc: CanvasDocument = {
      ...doc,
      edges: doc.edges.map((e) => (e.id === edgeId ? { ...e, yield_percent: clamped } : e)),
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    set({
      doc: recomputed,
      statusMessage: `已更新单步收率为 ${clamped}%，整条合成路线已级联重算`,
    });
  },

  updateEdgeReactantMass: async (edgeId, nodeId, massG) => {
    const { doc } = get();
    const safeMass = Math.max(0.001, massG);
    const nextDoc: CanvasDocument = {
      ...doc,
      edges: doc.edges.map((e) =>
        e.id === edgeId
          ? {
              ...e,
              reactants: e.reactants.map((r) =>
                r.node_id === nodeId ? { ...r, mass_g: safeMass } : r
              ),
            }
          : e
      ),
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    set({
      doc: recomputed,
      statusMessage: `已更新起始投料为 ${safeMass} g，下游所有步骤已毫秒级联重算`,
    });
  },

  updateEdgeReagents: (edgeId, text) => {
    set((s) => ({
      doc: {
        ...s.doc,
        edges: s.doc.edges.map((e) => (e.id === edgeId ? { ...e, reagents_text: text } : e)),
      },
    }));
  },

  setActiveTool: (tool) => set({ activeTool: tool, activeTemplate: null }),
  setActiveElement: (atomicNum) => set({ activeElement: atomicNum }),

  commitActiveGraphEdit: async (mutator, label) => {
    const { doc, activeNodeId } = get();
    const targetNode = doc.nodes.find((n) => n.id === activeNodeId);
    if (!targetNode) return;

    void cancelL3Compute();
    const nextGraph = cloneGraph(targetNode.graph);
    mutator(nextGraph);
    nextGraph.revision += 1;

    const analyzed = await analyzeGraph(nextGraph, true);
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === activeNodeId ? { ...n, graph: analyzed.graph } : n
      ),
    };
    const recomputed = await recomputeCanvasDag(nextDoc);

    set((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: recomputed,
      draftArrows: [],
      mechanismError: null,
      statusMessage: label || '结构已更新',
    }));
    void get().refreshActive3D();
  },

  cycleBondOrder: async (bondId) => {
    await get().commitActiveGraphEdit((draft) => {
      const b = draft.bonds.find((x) => x.id === bondId);
      if (b) b.order = b.order >= 3 ? 1 : b.order + 1;
    }, '已切换化学键级');
  },

  setBondStereo: async (bondId, stereo) => {
    await get().commitActiveGraphEdit((draft) => {
      const b = draft.bonds.find((x) => x.id === bondId);
      if (b) b.stereo = b.stereo === stereo ? 'None' : stereo;
    }, '已切换立体键型');
  },

  setAtomElement: async (atomId, atomicNum) => {
    await get().commitActiveGraphEdit((draft) => {
      const a = draft.atoms.find((x) => x.id === atomId);
      if (a) a.atomic_num = atomicNum;
    }, '已修改原子元素');
  },

  adjustAtomCharge: async (atomId, delta) => {
    await get().commitActiveGraphEdit((draft) => {
      const a = draft.atoms.find((x) => x.id === atomId);
      if (a) a.formal_charge = Math.max(-4, Math.min(4, a.formal_charge + delta));
    }, '已调整形式电荷');
  },

  deleteAtom: async (atomId) => {
    await get().commitActiveGraphEdit((draft) => {
      draft.atoms = draft.atoms.filter((a) => a.id !== atomId);
      draft.bonds = draft.bonds.filter((b) => b.from !== atomId && b.to !== atomId);
    }, '已删除原子');
  },

  deleteBond: async (bondId) => {
    await get().commitActiveGraphEdit((draft) => {
      draft.bonds = draft.bonds.filter((b) => b.id !== bondId);
    }, '已删除化学键');
  },

  cleanActive2DLayout: async () => {
    const { doc, activeNodeId } = get();
    const node = doc.nodes.find((n) => n.id === activeNodeId);
    if (!node || node.graph.atoms.length === 0) return;
    try {
      const cleaned = await clean2DGraphWorker(node.graph);
      // 纯 2D 排版整理：仅更新 pos_2d，绝不重跑 analyzeGraph / refreshActive3D，
      // 完整保留已计算的 GFN2-xTB 电荷、福井热图与 3D 构象
      const nextGraph = cloneGraph(node.graph);
      nextGraph.atoms.forEach((a) => {
        if (cleaned[a.id]) {
          a.pos_2d = cleaned[a.id];
        }
      });
      nextGraph.revision += 1;
      set((s) => ({
        undoStack: [...s.undoStack.slice(-29), s.doc],
        redoStack: [],
        doc: {
          ...s.doc,
          nodes: s.doc.nodes.map((n) =>
            n.id === activeNodeId ? { ...n, graph: nextGraph } : n
          ),
        },
        statusMessage: '已整理 2D 结构排布（已保留电荷热图与 3D 构象）',
      }));
    } catch (err: unknown) {
      set({
        statusMessage: `2D 重排失败：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },

  addDraftArrow: (op) =>
    set((s) => ({
      draftArrows: [...s.draftArrows, op],
      mechanismError: null,
      statusMessage: `草稿态已添加 ${s.draftArrows.length + 1} 根弯箭头，按 Enter 推演并在画布右侧生长产物节点`,
    })),

  removeLastDraftArrow: () =>
    set((s) => ({ draftArrows: s.draftArrows.slice(0, -1), mechanismError: null })),

  clearDraftArrows: () =>
    set({ draftArrows: [], mechanismError: null, statusMessage: '已清空弯箭头草稿' }),

  submitDraftArrows: async () => {
    const { doc, activeNodeId, draftArrows } = get();
    const srcNode = doc.nodes.find((n) => n.id === activeNodeId);
    if (!srcNode || draftArrows.length === 0) return;

    try {
      const t0 = performance.now();
      const res = await runCurvedArrows(srcNode.graph, draftArrows);

      // 结算后自动按化学绘图规范重排 2D 骨架坐标（统一 72 px 键长与 120°/180° 标准键角，如 CO₂ 自动拉直）
      const productGraph = cloneGraph(res.product);
      try {
        const cleaned = await clean2DGraphWorker(productGraph);
        productGraph.atoms.forEach((a) => {
          if (cleaned[a.id]) {
            a.pos_2d = cleaned[a.id];
            a.pos_3d = null;
          }
        });
      } catch {
        // 极端拓扑无法自动规整时保留原坐标
      }
      const elapsed = (performance.now() - t0).toFixed(2);

      // 自动在无限画布右侧生长新产物节点 + 机理反应边！
      const prodNodeId = `node-${Date.now()}`;
      const prodNode: CanvasNode = {
        id: prodNodeId,
        title: `推演产物 (${res.summary.formula})`,
        x: srcNode.x + 360,
        y: srcNode.y + 30,
        graph: { ...productGraph, id: prodNodeId },
        notes: `由「${srcNode.title}」经 ${draftArrows.length} 根弯箭头推演生成（转移 ${res.total_electrons_moved}e，已自动 2D 规范重排）`,
      };

      const nextDoc: CanvasDocument = {
        ...doc,
        nodes: [...doc.nodes, prodNode],
        edges: [
          ...doc.edges,
          {
            id: `edge-${Date.now()}`,
            reactants: [
              {
                node_id: srcNode.id,
                coeff: 1,
                equiv: 1,
                mass_g: 5.0,
                moles_mmol: 0,
                is_limiting: true,
              },
            ],
            products: [
              {
                node_id: prodNodeId,
                coeff: 1,
                equiv: 1,
                mass_g: null,
                moles_mmol: 0,
                is_limiting: false,
              },
            ],
            yield_percent: 90,
            reagents_text: `弯箭头机理 (${res.total_electrons_moved}e)`,
            mechanism_arrows: [...draftArrows],
          },
        ],
      };

      const recomputed = await recomputeCanvasDag(nextDoc);
      set((s) => ({
        undoStack: [...s.undoStack.slice(-29), s.doc],
        redoStack: [],
        doc: recomputed,
        activeNodeId: prodNodeId,
        editingNodeId: null, // 回到无限画布直观看到左侧反应物 -> 右侧生长出的产物节点与反应边！
        draftArrows: [],
        mechanismError: null,
        statusMessage: `BE 矩阵推演完成（${elapsed} ms）：已在画布右侧自动生长产物节点「${prodNode.title}」（断键 ${res.bonds_broken}，成键 ${res.bonds_formed}）`,
      }));
      void get().refreshActive3D();
    } catch (err: unknown) {
      set({
        mechanismError: err instanceof Error ? err.message : String(err),
        statusMessage: '弯箭头推演未通过电子守恒或八隅体校验',
      });
    }
  },

  loadMechanismPreset: (presetId, withArrows = true) => {
    const preset = MECHANISM_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const { doc, activeNodeId } = get();
    const analyzed = analyzeGraphLocal(preset.graph, true);
    const hasTarget = doc.nodes.some((n) => n.id === activeNodeId);
    const targetId = hasTarget ? activeNodeId : `node-${Date.now()}`;
    const nextNodes = hasTarget
      ? doc.nodes.map((n) =>
          n.id === activeNodeId
            ? { ...n, title: preset.name, graph: analyzed.graph, notes: preset.subtitle }
            : n
        )
      : [
          ...doc.nodes,
          {
            id: targetId,
            title: preset.name,
            x: 120,
            y: 120,
            graph: { ...analyzed.graph, id: targetId },
            notes: preset.subtitle,
          },
        ];
    const nextDoc = recomputeStoichDagLocal({
      ...doc,
      nodes: nextNodes,
    });
    set((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: nextDoc,
      activeNodeId: targetId,
      editingNodeId: targetId,
      draftArrows: withArrows ? [...preset.suggestedArrows] : [],
      activeTool: withArrows && preset.suggestedArrows.length > 0 ? 'arrow2' : 'bond',
      mechanismError: null,
      statusMessage: `已加载机理模板「${preset.name}」— ${preset.hint}`,
    }));
    void get().refreshActive3D();
  },

  toggleLonePairs: () => set((s) => ({ showLonePairs: !s.showLonePairs })),
  setHeatmapMode: (mode) => set({ heatmapMode: mode }),
  toggleHbdHbaBadges: () => set((s) => ({ showHbdHbaBadges: !s.showHbdHbaBadges })),
  toggleAtomIds: () => set((s) => ({ showAtomIds: !s.showAtomIds })),
  toggleCipLabels: () => set((s) => ({ showCipLabels: !s.showCipLabels })),
  setHighlightedAtomIds: (ids) => set({ highlightedAtomIds: ids }),
  setInspectorTab: (tab) => set({ inspectorTab: tab, show3DDrawer: true }),
  setCustomCubeData: (cube) => set({ customCubeData: cube }),
  setCustomCubeIsoval: (v) => set({ customCubeIsoval: Math.max(0.002, Math.min(0.2, v)) }),
  toggle3DDrawer: () => set((s) => ({ show3DDrawer: !s.show3DDrawer })),
  toggleCopilotDrawer: () => set((s) => ({ showCopilotDrawer: !s.showCopilotDrawer })),
  toggleBatchDrawer: () => set((s) => ({ showBatchDrawer: !s.showBatchDrawer })),
  setShowExportModal: (open) => set({ showExportModal: open }),
  setShowThemeModal: (open) => set({ showThemeModal: open }),
  setShowEncyclopediaModal: (open) => set({ showEncyclopediaModal: open }),
  setShowOcsrModal: (open) => set({ showOcsrModal: open }),
  toggleFormulaAnnotations: () =>
    set((s) => ({ showFormulaAnnotations: !s.showFormulaAnnotations })),
  setActiveTemplate: (tpl) =>
    set((s) => {
      if (!tpl) return { activeTemplate: null };
      const targetId = s.editingNodeId || s.activeNodeId || s.doc.nodes[0]?.id || '';
      return {
        activeTemplate: tpl,
        editingNodeId: targetId || null,
        ...(targetId ? { activeNodeId: targetId } : {}),
        statusMessage: `已进入 2D 模板贴附/并环模式：${tpl.nameZh}（点击原子挂载、点击键并环融合）`,
      };
    }),
  setShowPredictModal: (open) => set({ showPredictModal: open }),
  setShowSandboxModal: (open) => set({ showSandboxModal: open }),
  setShowQuantumModal: (open) => set({ showQuantumModal: open }),
  setShowPeriodicModal: (open) => set({ showPeriodicModal: open }),
  setOrbitalOverlay3D: (mode) => set({ orbitalOverlay3D: mode }),
  setActiveTrajectory: (traj) => set((s) => ({
    activeTrajectory: traj,
    show3DDrawer: traj ? true : s.show3DDrawer,
    statusMessage: traj ? `已加载 3D 反应路径动画：${traj.title}` : '已退出 3D 反应动画',
  })),

  persistCurrentConfig: async () => {
    const s = get();
    const payload = {
      version: 1,
      themeId: s.themeId,
      customColors: s.customColors,
      xtbCustomPath: s.xtbCustomPath,
      obabelCustomPath: s.obabelCustomPath,
      reactionModelEnabled: s.reactionModelEnabled,
      reactionModelDir: s.reactionModelDir,
      pythonCustomPath: s.pythonCustomPath,
      ...(s.aiConfig ? { aiConfig: s.aiConfig } : {}),
    };
    try {
      await saveAppConfigJson(JSON.stringify(payload, null, 2));
    } catch {
      // 忽略只读环境写入失败
    }
  },

  hydratePersistedConfig: async () => {
    try {
      const pInfo = await getPortableInfo();
      set({ portableInfo: pInfo });
    } catch {
      // ignore
    }
    try {
      const raw = await loadAppConfigJson();
      if (!raw) return;
      const cfg = JSON.parse(raw) as Partial<{
        themeId: string;
        customColors: CustomThemeColors;
        xtbCustomPath: string;
        obabelCustomPath: string;
        reactionModelEnabled: boolean;
        reactionModelDir: string;
        pythonCustomPath: string;
        aiConfig: PersistedAiConfig;
      }>;
      const nextThemeId = cfg.themeId || get().themeId;
      const nextCustom = { ...get().customColors, ...(cfg.customColors || {}) };
      applyThemeToDocument(resolveTheme(nextThemeId, nextCustom));
      savePersistedTheme({ themeId: nextThemeId, customColors: nextCustom });
      let hydratedAiConfig: PersistedAiConfig | undefined = cfg.aiConfig;
      if (cfg.aiConfig) {
        const pid = cfg.aiConfig.presetId || 'gemini';
        const endpointsMap: Record<string, SavedEndpointSnapshot> = {
          ...(cfg.aiConfig.savedEndpointsByPreset || {}),
        };
        if (cfg.aiConfig.baseUrl && !endpointsMap[pid]) {
          endpointsMap[pid] = {
            baseUrl: cfg.aiConfig.baseUrl,
            model: cfg.aiConfig.model || '',
            deployMode: cfg.aiConfig.deployMode === 'local' ? 'local' : 'api',
          };
        }
        hydratedAiConfig = {
          ...cfg.aiConfig,
          savedEndpointsByPreset: endpointsMap,
        };
        try {
          localStorage.setItem('carbene_ai_preset_id', pid);
          localStorage.setItem('carbene_ai_deploy_mode', cfg.aiConfig.deployMode || 'api');
          localStorage.setItem('carbene_ai_url', cfg.aiConfig.baseUrl || '');
          localStorage.setItem('carbene_ai_model', cfg.aiConfig.model || '');
          localStorage.setItem('carbene_ai_key', cfg.aiConfig.apiKey || '');
          localStorage.setItem('carbene_ai_local_only', cfg.aiConfig.useLocalOnly ? 'true' : 'false');
          if (Array.isArray(cfg.aiConfig.customPresets)) {
            localStorage.setItem('carbene_ai_custom_presets', JSON.stringify(cfg.aiConfig.customPresets));
          }
          if (cfg.aiConfig.savedModelsByPreset && typeof cfg.aiConfig.savedModelsByPreset === 'object') {
            localStorage.setItem(
              'carbene_ai_saved_models',
              JSON.stringify(cfg.aiConfig.savedModelsByPreset)
            );
          }
          localStorage.setItem('carbene_ai_saved_endpoints', JSON.stringify(endpointsMap));
        } catch {
          // ignore storage errors
        }
      }
      set({
        themeId: nextThemeId,
        customColors: nextCustom,
        xtbCustomPath: cfg.xtbCustomPath ?? get().xtbCustomPath,
        obabelCustomPath: cfg.obabelCustomPath ?? get().obabelCustomPath,
        reactionModelEnabled: Boolean(cfg.reactionModelEnabled),
        reactionModelDir: cfg.reactionModelDir ?? '',
        pythonCustomPath: cfg.pythonCustomPath ?? '',
        aiConfig: hydratedAiConfig ?? get().aiConfig,
      });
    } catch {
      // ignore malformed config
    }
  },

  exportAppConfig: async () => {
    const s = get();
    const payload = JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        themeId: s.themeId,
        customColors: s.customColors,
        xtbCustomPath: s.xtbCustomPath,
        obabelCustomPath: s.obabelCustomPath,
        reactionModelEnabled: s.reactionModelEnabled,
        reactionModelDir: s.reactionModelDir,
        pythonCustomPath: s.pythonCustomPath,
      },
      null,
      2
    );
    await saveTextFile('carbene-config.json', 'Carbene 配置文件', ['json'], payload);
    set({ statusMessage: '已导出软件配置文件 carbene-config.json（可跨设备导入还原）' });
  },

  importAppConfig: async () => {
    const raw = await importConfigFile();
    if (!raw) return;
    try {
      const cfg = JSON.parse(raw) as Partial<{
        themeId: string;
        customColors: CustomThemeColors;
        xtbCustomPath: string;
        obabelCustomPath: string;
        reactionModelEnabled: boolean;
        reactionModelDir: string;
        pythonCustomPath: string;
      }>;
      const nextThemeId = cfg.themeId || get().themeId;
      const nextCustom = { ...get().customColors, ...(cfg.customColors || {}) };
      applyThemeToDocument(resolveTheme(nextThemeId, nextCustom));
      savePersistedTheme({ themeId: nextThemeId, customColors: nextCustom });
      set({
        themeId: nextThemeId,
        customColors: nextCustom,
        xtbCustomPath: cfg.xtbCustomPath ?? get().xtbCustomPath,
        obabelCustomPath: cfg.obabelCustomPath ?? get().obabelCustomPath,
        reactionModelEnabled: Boolean(cfg.reactionModelEnabled),
        reactionModelDir: cfg.reactionModelDir ?? '',
        pythonCustomPath: cfg.pythonCustomPath ?? '',
        statusMessage: '已导入并应用配置文件，同步更新本地设置',
      });
      await get().persistCurrentConfig();
      void get().refreshCapabilities();
    } catch {
      set({ statusMessage: '配置文件 JSON 格式无效，导入取消' });
    }
  },

  exportWorkspaceDocument: async () => {
    const { doc } = get();
    const safeName = doc.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'workspace';
    await saveTextFile(
      `${safeName}.chemdoc`,
      'Carbene 工作文档 (.chemdoc)',
      ['chemdoc', 'json'],
      JSON.stringify(doc, null, 2)
    );
    set({ statusMessage: `已导出完整工作文档 ${safeName}.chemdoc（含全部画布节点与合成路线）` });
  },

  activatePortableMode: async () => {
    try {
      const info = await invokeEnablePortableMode();
      set({
        portableInfo: info,
        statusMessage: `已开启便携模式（已生成 portable.flag 与同级 data/ 目录，重启后生效）`,
      });
      await get().persistCurrentConfig();
    } catch (e) {
      set({ statusMessage: e instanceof Error ? e.message : '开启便携模式失败' });
    }
  },

  setReactionModelEnabled: (enabled) => {
    set({
      reactionModelEnabled: enabled,
      statusMessage: enabled
        ? '已开启纯离线反应预测模块（需先确认本地权重已下载）'
        : '已关闭离线反应预测模块',
    });
    void get().persistCurrentConfig();
  },

  refreshReactionModelStatus: async () => {
    const { reactionModelDir, pythonCustomPath } = get();
    try {
      const st = await getReactionModelStatus(reactionModelDir, pythonCustomPath);
      set({ reactionModelStatus: st });
    } catch {
      // ignore
    }
  },

  downloadOfflineReactionModel: async (hfEndpoint) => {
    const { reactionModelDir, pythonCustomPath } = get();
    set({
      isDownloadingModel: true,
      statusMessage: '正在按需下载 ReactionT5v2-forward 开源权重到本地目录（首次下载约 900 MB）…',
    });
    try {
      const st = await downloadReactionModel(reactionModelDir, pythonCustomPath, hfEndpoint);
      set({
        reactionModelStatus: st,
        isDownloadingModel: false,
        statusMessage: 'ReactionT5v2-forward 权重已下载完成，现可彻底断网离线预测',
      });
    } catch (e) {
      set({
        isDownloadingModel: false,
        statusMessage: e instanceof Error ? e.message : '下载模型权重失败',
      });
      throw e;
    }
  },

  runOfflineReactionPrediction: async (reactantSmiles, reagentSmiles) => {
    const { reactionModelDir, pythonCustomPath } = get();
    set({
      isPredictingReaction: true,
      statusMessage: '正在纯离线运行 ReactionT5v2-forward 预测候选产物…',
    });
    try {
      const res = await predictReactionOffline(
        reactantSmiles,
        reagentSmiles,
        5,
        reactionModelDir,
        pythonCustomPath
      );
      set({
        lastReactionPrediction: res,
        isPredictingReaction: false,
        statusMessage: `离线预测完成（${res.elapsedMs} ms）：生成 ${res.candidates.length} 个候选产物`,
      });
    } catch (e) {
      set({
        isPredictingReaction: false,
        statusMessage: e instanceof Error ? e.message : '离线反应预测失败',
      });
      throw e;
    }
  },

  materializePredictedProduct: async (smiles, reagentsText, score) => {
    const { doc, activeNodeId } = get();
    const srcNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
    try {
      const mol2d = await smilesTo2DMolfileWorker(smiles);
      const prodNodeId = `node-pred-${Date.now()}`;
      const [, parsedGraph] = await parseMolfileV2000(mol2d, prodNodeId);
      const analyzed = await analyzeGraph(parsedGraph, true);
      const productGraph = cloneGraph(analyzed.graph);
      try {
        const cleaned = await clean2DGraphWorker(productGraph);
        productGraph.atoms.forEach((a) => {
          if (cleaned[a.id]) {
            a.pos_2d = cleaned[a.id];
            a.pos_3d = null;
          }
        });
      } catch {
        // 保留 OCL 初始 2D
      }

      const prodNode: CanvasNode = {
        id: prodNodeId,
        title: `预测产物 (${analyzed.summary.formula})`,
        x: (srcNode?.x ?? 60) + 430,
        y: (srcNode?.y ?? 100) + 20,
        graph: { ...productGraph, id: prodNodeId },
        notes: `ReactionT5v2-forward 离线预测（置信分 ${(score * 100).toFixed(1)}%，SMILES: ${smiles}）`,
      };

      const nextDoc: CanvasDocument = {
        ...doc,
        nodes: [...doc.nodes, prodNode],
        edges: srcNode
          ? [
              ...doc.edges,
              {
                id: `edge-pred-${Date.now()}`,
                reactants: [
                  {
                    node_id: srcNode.id,
                    coeff: 1,
                    equiv: 1,
                    mass_g: 5.0,
                    moles_mmol: 0,
                    is_limiting: true,
                  },
                ],
                products: [
                  {
                    node_id: prodNodeId,
                    coeff: 1,
                    equiv: 1,
                    mass_g: null,
                    moles_mmol: 0,
                    is_limiting: false,
                  },
                ],
                yield_percent: Math.round(Math.max(10, Math.min(99, score * 100))),
                reagents_text: reagentsText,
                mechanism_arrows: [],
              },
            ]
          : doc.edges,
      };
      const recomputed = await recomputeCanvasDag(nextDoc);
      set((s) => ({
        undoStack: [...s.undoStack.slice(-29), s.doc],
        redoStack: [],
        doc: recomputed,
        activeNodeId: prodNodeId,
        editingNodeId: null,
        statusMessage: `已生成预测产物节点「${prodNode.title}」（已自动规范 2D 并启动真实 3D 构象计算）`,
      }));
      void get().refreshActive3D();
    } catch (e) {
      set({
        statusMessage: `预测 SMILES 解析失败：${e instanceof Error ? e.message : String(e)}`,
      });
    }
  },
  setThemePreset: (themeId) => {
    const preset = THEME_PRESETS.find((t) => t.id === themeId);
    const nextCustom: CustomThemeColors = preset
      ? {
          canvasBg: preset.canvasBg,
          surface: preset.surface,
          ink: preset.ink,
          border: preset.border,
          accent: preset.accent,
          viewer3dBg: preset.viewer3dBg,
        }
      : get().customColors;
    const theme = resolveTheme(themeId, nextCustom);
    applyThemeToDocument(theme);
    savePersistedTheme({
      themeId,
      customColors: nextCustom,
      uiScale: get().uiScale,
      textScale: get().textScale,
    });
    window.setTimeout(() => void get().persistCurrentConfig(), 0);
    set({
      themeId,
      customColors: nextCustom,
      statusMessage: `已切换外观主题：${theme.name}`,
    });
  },
  updateCustomColor: (key, hex) => {
    const nextCustom: CustomThemeColors = { ...get().customColors, [key]: hex };
    const theme = resolveTheme('custom', nextCustom);
    applyThemeToDocument(theme);
    savePersistedTheme({
      themeId: 'custom',
      customColors: nextCustom,
      uiScale: get().uiScale,
      textScale: get().textScale,
    });
    window.setTimeout(() => void get().persistCurrentConfig(), 0);
    set({
      themeId: 'custom',
      customColors: nextCustom,
      statusMessage: '已应用自定义配色方案',
    });
  },
  setUiScale: (value) => {
    const next = Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, Number(value) || 1));
    applyScaleToDocument(next, get().textScale);
    savePersistedTheme({
      themeId: get().themeId,
      customColors: get().customColors,
      uiScale: next,
      textScale: get().textScale,
    });
    window.setTimeout(() => void get().persistCurrentConfig(), 0);
    set({ uiScale: next, statusMessage: `界面缩放：${Math.round(next * 100)}%` });
  },
  setTextScale: (value) => {
    const next = Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, Number(value) || 1));
    applyScaleToDocument(get().uiScale, next);
    savePersistedTheme({
      themeId: get().themeId,
      customColors: get().customColors,
      uiScale: get().uiScale,
      textScale: next,
    });
    window.setTimeout(() => void get().persistCurrentConfig(), 0);
    set({ textScale: next, statusMessage: `文字缩放：${Math.round(next * 100)}%` });
  },
  resetScale: () => {
    applyScaleToDocument(1, 1);
    savePersistedTheme({
      themeId: get().themeId,
      customColors: get().customColors,
      uiScale: 1,
      textScale: 1,
    });
    window.setTimeout(() => void get().persistCurrentConfig(), 0);
    set({ uiScale: 1, textScale: 1, statusMessage: '已重置界面与文字缩放为标准' });
  },
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setRenderStyle3D: (style) => set({ renderStyle3D: style }),
  setSurfaceMode3D: (mode) => set({ surfaceMode3D: mode }),
  toggleHydrogens3D: () => set((s) => ({ showHydrogens3D: !s.showHydrogens3D })),
  toggleBondLengths3D: () => set((s) => ({ showBondLengths3D: !s.showBondLengths3D })),

  refreshActiveChemAnalysis: async () => {
    const { doc, activeNodeId } = get();
    const node = doc.nodes.find((n) => n.id === activeNodeId);
    if (!node || node.graph.atoms.length === 0) {
      set({ activeOclAnalysis: null });
      return;
    }
    const jobId = ++latestAnalysisJobId;
    try {
      const res = await analyzeChemWorker(node.graph);
      if (jobId !== latestAnalysisJobId) return;
      set({ activeOclAnalysis: res });
    } catch {
      if (jobId !== latestAnalysisJobId) return;
      set({ activeOclAnalysis: null });
    }
  },

  refreshActive3D: async () => {
    void get().refreshActiveChemAnalysis();
    const { doc, activeNodeId } = get();
    const node = doc.nodes.find((n) => n.id === activeNodeId);
    if (!node || node.graph.atoms.length === 0) {
      set({ active3DSdf: '', active3DSource: null, active3DError: null, is3DLoading: false });
      return;
    }

    // 若该节点已存在 L3 GFN2-xTB 计算的精确 3D 坐标，直接展示最高精度构象
    if (node.graph.atoms.every((a) => a.pos_3d !== null)) {
      set({
        active3DSdf: exportV2000Molfile(node.graph, node.title),
        active3DSource: 'GFN2-xTB',
        active3DError: null,
        is3DLoading: false,
      });
      return;
    }

    const jobId = ++latest3DJobId;
    set({ is3DLoading: true, active3DError: null });
    try {
      const mol2d = exportV2000Molfile(node.graph, node.title);
      const sdf3d = await molfileTo3DSdfWorker(mol2d);
      if (jobId !== latest3DJobId) return;
      set({
        active3DSdf: sdf3d,
        active3DSource: 'MMFF94s',
        active3DError: null,
        is3DLoading: false,
      });
    } catch (err: unknown) {
      if (jobId !== latest3DJobId) return;
      // 绝不将 2D 平面坐标伪装成 3D：力场不支持（如过渡金属/自由基）时明确提示使用 GFN2-xTB 物理精修
      set({
        active3DSdf: '',
        active3DSource: null,
        active3DError: err instanceof Error ? err.message : String(err),
        is3DLoading: false,
      });
    }
  },

  triggerXtbRefine: async () => {
    const { doc, activeNodeId, xtbCustomPath, active3DSdf } = get();
    const node = doc.nodes.find((n) => n.id === activeNodeId);
    if (!node || node.graph.atoms.length === 0) return;

    set({ isXtbRunning: true, statusMessage: '正在运行 xTB 构象优化与福井指数计算…' });
    try {
      const allAtomXyz = sdfToAllAtomXyz(active3DSdf, node.title);
      const res = await runXtbRefine(node.graph, xtbCustomPath, allAtomXyz);
      const nextGraph = cloneGraph(node.graph);
      const nHeavy = nextGraph.atoms.length;
      if (res.optimized_coords_3d.length >= nHeavy) {
        nextGraph.atoms.forEach((a, i) => {
          a.pos_3d = res.optimized_coords_3d[i];
        });
      }
      if (res.partial_charges.length >= nHeavy) {
        nextGraph.overlays.partial_charges = res.partial_charges.slice(0, nHeavy);
        nextGraph.overlays.charge_source = 'XtbL3';
      }
      if (res.fukui_nucleophilic.length >= nHeavy) {
        nextGraph.overlays.fukui_nucleophilic = res.fukui_nucleophilic.slice(0, nHeavy);
      }
      if (res.fukui_electrophilic.length >= nHeavy) {
        nextGraph.overlays.fukui_electrophilic = res.fukui_electrophilic.slice(0, nHeavy);
      }

      const patchedSdf =
        patchSdfWithCoords3D(active3DSdf, res.optimized_coords_3d) ??
        exportV2000Molfile(nextGraph, node.title);

      set((s) => ({
        doc: {
          ...s.doc,
          nodes: s.doc.nodes.map((n) =>
            n.id === activeNodeId ? { ...n, graph: nextGraph } : n
          ),
        },
        active3DSdf: patchedSdf,
        active3DSource: 'GFN2-xTB',
        active3DError: null,
        heatmapMode: 'fukui-nuc',
        isXtbRunning: false,
        statusMessage: `xTB 优化完成（能量 ${res.total_energy_hartree?.toFixed(4) ?? '—'} Eh），已更新福井热图`,
      }));
    } catch (err: unknown) {
      set({
        isXtbRunning: false,
        statusMessage: err instanceof Error ? err.message : 'xTB 计算失败',
      });
    }
  },

  importByNameOrSmiles: async (query) => {
    const q = query.trim();
    if (!q) return;
    set({ statusMessage: `正在查找「${q}」…` });
    try {
      let smiles = q;
      let title = q;
      let sourceLabel = 'SMILES';

      // 先走确定性字典 -> OPSIN -> PubChem；若本身就是合法 SMILES 则直接进 Worker
      try {
        const hit = await lookupStructureByName(q);
        smiles = hit.smiles;
        title = hit.name;
        sourceLabel =
          hit.source === 'local-dict'
            ? '本地词库'
            : hit.source === 'sqlite-kb'
              ? '离线数据库'
              : hit.source === 'opsin'
                ? 'OPSIN'
                : 'PubChem';
      } catch {
        // 允许用户直接输入 SMILES
      }

      const mol2d = await smilesTo2DMolfileWorker(smiles);
      const [, graph] = await parseMolfileV2000(mol2d, `lookup-${Date.now()}`);
      await get().importGraphAsNewNode(title, graph, sourceLabel);
    } catch (err: unknown) {
      set({
        statusMessage: err instanceof Error ? err.message : `解析「${q}」失败`,
      });
    }
  },

  importGraphAsNewNode: async (title, graph, sourceLabel) => {
    const { doc } = get();
    const id = `node-${Date.now()}`;
    const analyzed = await analyzeGraph(graph, true);
    const newNode: CanvasNode = {
      id,
      title,
      x: 100 + (doc.nodes.length % 4) * 340,
      y: 380 + Math.floor(doc.nodes.length / 4) * 230,
      graph: { ...analyzed.graph, id },
      notes: sourceLabel ? `来源：${sourceLabel}` : '',
    };
    set((s) => ({
      undoStack: [...s.undoStack.slice(-29), s.doc],
      redoStack: [],
      doc: { ...s.doc, nodes: [...s.doc.nodes, newNode] },
      activeNodeId: id,
      statusMessage: `已导入「${title}」（${computeSummary(analyzed.graph).formula}${sourceLabel ? ` · ${sourceLabel}` : ''}）`,
    }));
    void get().refreshActive3D();
  },

  importRawFile: async (fileName, ext, text, binary) => {
    const lower = ext.toLowerCase();

    // 1. Smart-PNG 本地回溯
    if (lower === 'png') {
      let parsed: ChemGraph | null = null;
      if (text) {
        try {
          parsed = JSON.parse(text) as ChemGraph;
        } catch {
          parsed = null;
        }
      } else if (binary) {
        parsed = extractSmartPngLocal(binary);
      }
      if (!parsed) {
        set({ statusMessage: `「${fileName}」不含 Carbene Smart-PNG 元数据` });
        return;
      }
      await get().importGraphAsNewNode(fileName.replace(/\.png$/i, ''), parsed, 'Smart-PNG 100% 还原');
      return;
    }

    if (!text) return;

    // 2. Smart-SVG 本地回溯
    if (lower === 'svg') {
      const g = extractSmartSvgMetadata(text);
      if (g) {
        await get().importGraphAsNewNode(fileName.replace(/\.svg$/i, ''), g, 'Smart-SVG 100% 还原');
      } else {
        set({ statusMessage: `「${fileName}」不含 Carbene 元数据` });
      }
      return;
    }

    // 3. .chemdoc 项目文档
    if (lower === 'chemdoc' || lower === 'json') {
      try {
        const parsedDoc = JSON.parse(text) as CanvasDocument;
        if (Array.isArray(parsedDoc.nodes) && parsedDoc.nodes.length > 0) {
          const recomputed = await recomputeCanvasDag(parsedDoc);
          set({
            doc: recomputed,
            activeNodeId: recomputed.nodes[0].id,
            editingNodeId: null,
            statusMessage: `已打开合成路线项目「${recomputed.title}」`,
          });
          void get().refreshActive3D();
          return;
        }
      } catch {
        // 继续尝试其他格式
      }
    }

    // 4. 多分子 .sdf 上下文自动弹出底部筛选抽屉
    if ((lower === 'sdf' || lower === 'sd') && text.includes('$$$$')) {
      const rows = await parseSdfBatch(text);
      if (rows.length >= 2) {
        set({
          batchRows: rows,
          batchSourceName: fileName,
          showBatchDrawer: true,
          statusMessage: `已解析多分子 SDF（${rows.length} 条记录），底部高通量筛选表已自动展开`,
        });
        return;
      }
    }

    // 5. 单分子 V2000 .mol / .sdf
    if (text.includes('V2000')) {
      const [title, g] = await parseMolfileV2000(text, `file-${Date.now()}`);
      await get().importGraphAsNewNode(title || fileName, g, 'V2000 Molfile');
      return;
    }

    set({ statusMessage: `暂无法直接解析「${fileName}」（支持 .chemdoc / Smart-PNG / Smart-SVG / .mol / .sdf）` });
  },

  saveCurrentProject: async () => {
    const { doc } = get();
    await dbSaveProject(doc);
    set({ statusMessage: `已将「${doc.title}」保存到本地 SQLite 项目库` });
  },

  loadProjectDocument: (doc) => {
    const recomputed = recomputeStoichDagLocal(doc);
    set({
      doc: recomputed,
      activeNodeId: recomputed.nodes[0]?.id || '',
      editingNodeId: null,
      statusMessage: `已加载本地项目「${recomputed.title}」`,
    });
    void get().refreshActive3D();
  },

  undo: () => {
    const { undoStack, doc } = get();
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    set((s) => ({
      doc: prev,
      undoStack: s.undoStack.slice(0, -1),
      redoStack: [...s.redoStack, doc],
      statusMessage: '已撤销上一步操作',
    }));
  },

  redo: () => {
    const { redoStack, doc } = get();
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    set((s) => ({
      doc: next,
      undoStack: [...s.undoStack, doc],
      redoStack: s.redoStack.slice(0, -1),
      statusMessage: '已重做操作',
    }));
  },
}));
