import { DEFAULT_ENABLED_SUPERATOMS } from '../editor2d/superatomDisplay';
import {
  deepCloneJson,
  deriveLegacyFavoriteSubstances,
  FAVORITES_V1_STORAGE_KEY,
  FAVORITES_V2_STORAGE_KEY,
  favoriteEntryDedupKey,
  loadPersistedFavoriteEntries,
  mergeFavoriteEntryLists,
  migrateV1ToV2Entries,
  parseFavoritesImportJson,
  savePersistedFavoriteEntries,
  serializeFavoritesExport,
  type FavoriteEntry,
  type LegacyFavoriteSubstanceItem,
} from './favoritesVault';
export type { FavoriteEntry, FavoriteEntryKind } from './favoritesVault';
import { enrichRuleProductBarrier } from '../kernel/barrierEnrichment';
import { getChemRuntime } from '../kernel/runtime/chemRuntime';
import { clampReactionHalfLifeThresholdSec, DEFAULT_REACTION_HALF_LIFE_THRESHOLD_SEC, decideReactionAutoMaterialization, eyringHalfLifeSecondsFromBarrier } from '../kernel/reactionTimePolicy';
import type { EnergyStationaryPoint } from '../kernel/mechanismKnowledgeBase';
import { resolveMediumState } from '../kernel/mediumState';
import {
  ALL_SLOT_IDS,
  ALL_WIDGET_IDS,
  DEFAULT_SLOT_DOCKED_SIZE,
  SLOT_SIZE_LIMITS,
  SLOT_WIDGET_IDS,
  WIDGET_HOME_SLOT,
  allocateFloatZ,
  applyDockWidgetBack,
  applyOpenWidget,
  applyRecallAllSlotWidgets,
  applySetLayoutMode,
  applySetSlotMode,
  applySetSlotOpen,
  applySetWidgetEnabled,
  applyTearOutWidget,
  createDefaultWorkspaceLayout,
  type DockSlotId,
  type InspectorWidgetId,
  type SlotMode,
  type StartupLayoutPref,
  type WidgetFloatRect,
  type WorkspaceLayoutMode,
  type WorkspaceLayoutSnapshot,
  type WorkspaceWidgetId,
} from './workspaceLayout';
import {
  buildElementCanvasNode,
  offsetNetworkWithoutOverlap,
} from '../kernel/canvasToolBridge';
import {
  buildMechanismPlan,
  buildReactionIntermediates,
  type MechanismStageSummary,
  type ReactionIntermediateBlueprint,
} from '../kernel/mechanismStageBuilder';
import {
  generateSystematicNameOffline,
  translateIupacEnToZh,
  verifyChineseTitleAgainstGraph,
} from '../kernel/iupacEngine';
import {
  buildMultiComponentReactionTrajectory,
  parseMultiFrameXyzToTrajectory,
  patchSdfWithCoords3D,
  sdfToAllAtomXyz,
  type ReactionTrajectory,
} from '../viewer3d/trajectoryBuilder';
import {
  applyAutoLayoutToNodes,
  computeReactionCanvasLayout,
  scoreProductMainness,
  setAutoLayoutSpacingScale,
  splitSharedReactantsInDocument,
  syncReagentSourceStoichiometry,
  type AutoLayoutResult,
  type AutoLayoutSpacingPreset,
} from '../canvas/canvasAutoLayout';
import {
  buildPresetGraph,
  deduceUniverseSandboxReaction,
  DEFAULT_SANDBOX_CONDITIONS,
  QUICK_SUBSTANCE_PRESETS,
  type CompetingPathwayNote,
  type SandboxReactionConditions,
  type SandboxSolvent,
  type Stage2VerificationReport,
} from '../kernel/universalReactionSandbox';
import {
  autoCompleteSmallByproducts,
  inspectSolventReagentConflicts,
  type CurvedArrowSuggestionLocal,
  type SolventConflictReport,
  type SolventRecommendation,
} from '../kernel/propertyReactivityEngine';
import { runStage2ReactionVerification } from '../kernel/stage2Verification';
import { partitionCatalystsContextual } from '../kernel/catalystRegistry';
import { detectL0CascadeDecomposition, lcm } from '../kernel/cascadeDecomposition';
import type { SpeciesCardMeta } from '../kernel/speciesRegistry';
import { splitMultiComponentSmilesIntoSpecies } from '../kernel/reactionConsensus';
import { importCdxmlToCanvasNodes } from '../kernel/cdxmlCodec';
import { computeAtomAtomMapping } from '../kernel/advancedChemFeatures';
import {
  sanitizeNodeSpinLabel,
  stripFormulaSuffixFromTitle,
} from '../kernel/physicalStateEngine';
import {
  formatNuclideLabel,
  getNuclideEnglishName,
  isEffectiveNuclearEdge,
  isPureNuclideOrParticleGraph,
  resolveSubatomicParticleInfo,
} from '../kernel/nuclearChemEngine';
import {
  DEFAULT_CUSTOM_ATOM_DISPLAY,
  type CustomAtomDisplayOptions,
  type HydrogenDisplayMode,
} from '../editor2d/geometry';
import { resolveCanonicalReactionName } from '../kernel/reactionNameRegistry';
import {
  alignGraph2DKabsch,
  createEditorSessionSnapshot,
  detectStepGeometryOrTopologyChange,
  evaluateEditorExitLayoutDecision,
  hasSpecialCoordinationLayer,
  hasSpecialDrawingFeatures,
  sanitizeInvalidStereoBonds,
  shiftGraphToAnchorAtom,
  type EditorSessionSnapshot,
} from '../editor2d/smartLayoutEngine';
export { hasSpecialCoordinationLayer };
export type OrbitalOverlay3D = 'none' | 'homo' | 'lumo';

let activeEditorSession: EditorSessionSnapshot | null = null;
export interface ActiveTrajectoryState { edgeId?: string; title: string; trajectory: ReactionTrajectory; energyProfile: EnergyStationaryPoint[]; }
export interface StatusHistoryEntry {
  id: number;
  timestamp: number;
  level: 'success' | 'warning' | 'error' | 'working' | 'info';
  message: string;
}
export interface BackgroundTaskEntry {
  id: string;
  label: string;
  detail?: string;
  progress?: number;
  startedAt: number;
}
import { create } from 'zustand';
import {
  balanceReactionEquation,
  exportV2000Molfile,
  extractSmartSvgMetadata,
  extractSmartPngLocal,
  inferSequentialReactionSplit,
  mergeDuplicateEdgeProducts,
  propagateDirtyEdgesDownstream,
  recomputeStoichDagLocal,
  speciesStructuralKey,
  topologicalSortEdgeIds,
} from '../kernel/dagAndExport';
import {
  DEFAULT_MODEL_DOWNLOAD_MIRRORS,
  type MirrorAccelMode,
  type NetworkProxyMode,
  setNetworkProxy as invokeSetNetworkProxy,
  openChemFile,
  analyzeGraph,
  cancelL3Compute,
  cancelScopedXtbCompute,
  clearComputeCache,
  dbSaveProject,
  getComputeCacheStats,
  getComputeHardwareInfo,
  getEngineCapabilities,
  getKbSqliteStats,
  getRuntimeInfo,
  parseMolfileV2000,
  parseSdfBatch,
  recomputeCanvasDag,
  runXtbReactionPath,
  setHardwareAccel,
  downloadReactionModel,
  exportReactionModelOnnx,
  downloadInt8Model,
  downloadGraphEditModel,
  installObabelEngine,
  listenXtbPathProgress,
  onDownloadProgress,
  installReactionDeps,
  downloadXtbBinary,
  enablePortableMode as invokeEnablePortableMode,
  downloadOnnxSuiteModel,
  downloadOnnxSuiteTier,
  getGraphEditModelStatus,
  getOnnxSuiteStatus,
  getPortableInfo,
  getReactionModelStatus,
  importConfigFile,
  isReactionModelReady,
  isTauriRuntime,
  loadAppConfigJson,
  loadFavoritesBackupFile,
  pickFolder,
  predictReactionOffline,
  runCurvedArrows,
  runXtbRefine,
  saveAppConfigJson,
  saveFavoritesBackupFile,
  saveTextFile,
  writeTextFileToPath,
  type ComputeCacheStats,
  type ComputeHardwareInfo,
  type GraphEditModelStatus,
  type KbSqliteStats,
  type OnnxSuiteStatus,
  type PortableInfo,
  type ReactionModelStatus,
  type ReactionPredictionResult,
} from '../kernel/kernelBridge';
import {
  buildXtbRunOptions,
  computeGraphChemFingerprint,
  DEFAULT_COMPUTE_ENGINE_SETTINGS,
  estimateTotalAtomCount,
  hasValidFukuiData,
  IDLE_COMPUTE_PROGRESS,
  isNodeAlreadyOptimized,
  resolveEffectiveMoleculeSolvent,
  sanitizeComputeEngineSettings,
  type ComputeEngineSettings,
  type ComputeQueueProgress,
  type ManualOptEngineId,
  type NodeOptimizationStatus,
} from '../kernel/computeEngineScheduler';
import { analyzeGraphLocal, cloneGraph, computeSummary } from '../kernel/localKernel';
import { runWebLiteXtbEstimate } from '../kernel/webLiteChemEngine';
import type { MultiStepRetroRoute, RetrosynthesisDisconnection } from '../kernel/retrosynthesisEngine';
import { MECHANISM_PRESETS } from '../kernel/mechanismPresets';
import type {
  BondStereo,
  CanvasAiChatMessage,
  CanvasDocument,
  CanvasNode,
  CanvasNodeKind,
  CanvasScratchpad,
  ChemGraph,
  CurvedArrowOp,
  EngineCapabilities,
  MissingSpeciesSnapshot,
  ReactionEdge,
  SdfBatchRow,
} from '../kernel/types';

let _isWritingCanvasProducts = false;

function buildFormulaMultisetKey(graphs: ChemGraph[]): string {
  return graphs
    .map((g) => computeSummary(g).formula || '')
    .filter(Boolean)
    .sort()
    .join(' + ');
}

function buildNodeIdSetKey(ids: string[]): string {
  return Array.from(new Set(ids)).sort().join(',');
}

/**
 * 优先在当前视图中央放置新物质卡片（280×244）；若视图中央已被已有卡片或反应卡片组占据，
 * 则自动贴近该卡片/卡片组的外侧（优先右侧、下方、左侧、上方）寻找最近且完全不重叠的落点。
 */
function findFreeCanvasPosition(
  nodes: CanvasNode[],
  edges: ReactionEdge[] = [],
  viewport?: TabViewport
): { x: number; y: number } {
  const CARD_W = 280;
  const CARD_H = 244;
  const NODE_PAD = 24;
  const GROUP_PAD = 36;

  const panX = viewport?.panX ?? 30;
  const panY = viewport?.panY ?? 20;
  const zoom = Math.max(0.2, viewport?.zoom ?? 0.95);
  const viewW =
    viewport?.viewW ??
    (typeof window !== 'undefined' && window.innerWidth > 320 ? Math.max(480, window.innerWidth - 360) : 960);
  const viewH =
    viewport?.viewH ??
    (typeof window !== 'undefined' && window.innerHeight > 240 ? Math.max(360, window.innerHeight - 130) : 640);

  const idealX = Math.round((viewW / 2 - panX) / zoom - CARD_W / 2);
  const idealY = Math.round((viewH / 2 - panY) / zoom - CARD_H / 2);

  type Rect = { x1: number; y1: number; x2: number; y2: number };
  const obstacles: Rect[] = nodes.map((n) => ({
    x1: n.x - NODE_PAD,
    y1: n.y - NODE_PAD,
    x2: n.x + CARD_W + NODE_PAD,
    y2: n.y + CARD_H + NODE_PAD,
  }));

  // 汇总每个连通反应卡片组（由反应边相连的 2 个及以上节点）的整体外包围盒，避免插进箭头或组内部
  if (edges.length > 0 && nodes.length >= 2) {
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const adj = new Map<string, Set<string>>();
    const link = (a: string, b: string) => {
      if (!nodeById.has(a) || !nodeById.has(b) || a === b) return;
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a)!.add(b);
      adj.get(b)!.add(a);
    };
    for (const e of edges) {
      const ids = [
        ...e.reactants.map((r) => r.node_id),
        ...e.products.map((p) => p.node_id),
        ...(e.catalysts ?? []).map((c) => c.node_id),
      ];
      for (let i = 1; i < ids.length; i++) link(ids[0], ids[i]);
    }
    const visited = new Set<string>();
    for (const id of adj.keys()) {
      if (visited.has(id)) continue;
      const comp: CanvasNode[] = [];
      const stack = [id];
      visited.add(id);
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const cn = nodeById.get(cur);
        if (cn) comp.push(cn);
        for (const nb of adj.get(cur) ?? []) {
          if (!visited.has(nb)) {
            visited.add(nb);
            stack.push(nb);
          }
        }
      }
      if (comp.length >= 2) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const n of comp) {
          if (n.x < minX) minX = n.x;
          if (n.y < minY) minY = n.y;
          if (n.x + CARD_W > maxX) maxX = n.x + CARD_W;
          if (n.y + CARD_H > maxY) maxY = n.y + CARD_H;
        }
        obstacles.push({
          x1: minX - GROUP_PAD,
          y1: minY - GROUP_PAD,
          x2: maxX + GROUP_PAD,
          y2: maxY + GROUP_PAD,
        });
      }
    }
  }

  const overlapsAny = (cx: number, cy: number): Rect | null => {
    const rx1 = cx;
    const ry1 = cy;
    const rx2 = cx + CARD_W;
    const ry2 = cy + CARD_H;
    for (const ob of obstacles) {
      if (rx1 < ob.x2 && rx2 > ob.x1 && ry1 < ob.y2 && ry2 > ob.y1) {
        return ob;
      }
    }
    return null;
  };

  // 1) 视图中央若空闲，直接放在视图中央
  const blocking = overlapsAny(idealX, idealY);
  if (!blocking) {
    return { x: idealX, y: idealY };
  }

  // 2) 若视图中央被卡片或卡片组占据，优先贴近所有碰撞障碍的外侧（右/下/左/上），按距视口中心最近排序
  const edgeCandidates: Array<{ x: number; y: number }> = [];
  for (const ob of obstacles) {
    if (idealX < ob.x2 && idealX + CARD_W > ob.x1 && idealY < ob.y2 && idealY + CARD_H > ob.y1) {
      edgeCandidates.push(
        { x: Math.round(ob.x2 + 12), y: idealY },
        { x: idealX, y: Math.round(ob.y2 + 12) },
        { x: Math.round(ob.x1 - CARD_W - 12), y: idealY },
        { x: idealX, y: Math.round(ob.y1 - CARD_H - 12) },
        { x: Math.round(ob.x2 + 12), y: Math.round(ob.y1 + GROUP_PAD) },
        { x: Math.round(ob.x1 - CARD_W - 12), y: Math.round(ob.y1 + GROUP_PAD) }
      );
    }
  }
  edgeCandidates.sort(
    (a, b) =>
      Math.hypot(a.x - idealX, a.y - idealY) - Math.hypot(b.x - idealX, b.y - idealY)
  );
  for (const cand of edgeCandidates) {
    if (!overlapsAny(cand.x, cand.y)) return cand;
  }

  // 3) 螺旋外扩搜索距视图中央最近的空闲槽位
  const STEP_X = CARD_W + 32;
  const STEP_Y = CARD_H + 32;
  for (let ring = 1; ring <= 14; ring++) {
    const ringPts: Array<{ x: number; y: number }> = [];
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
        ringPts.push({ x: idealX + dx * STEP_X, y: idealY + dy * STEP_Y });
      }
    }
    ringPts.sort(
      (a, b) =>
        Math.hypot(a.x - idealX, a.y - idealY) - Math.hypot(b.x - idealX, b.y - idealY)
    );
    for (const pt of ringPts) {
      if (!overlapsAny(pt.x, pt.y)) return pt;
    }
  }

  const maxX = obstacles.reduce((m, ob) => Math.max(m, ob.x2), idealX);
  return { x: Math.round(maxX + 16), y: idealY };
}

function snapshotMissingSpecies(node: CanvasNode, coeff?: number): MissingSpeciesSnapshot {
  return {
    title: node.title,
    formula: computeSummary(node.graph).formula || '',
    iupac_en: node.iupac_en,
    common_name: node.common_name,
    graph: cloneGraph(node.graph),
    coeff,
  };
}

function collectElementSet(graphs: ChemGraph[]): Set<string> {
  const elems = new Set<string>();
  for (const g of graphs) {
    const formula = computeSummary(g).formula || '';
    const matches = formula.match(/[A-Z][a-z]?/g);
    if (matches && matches.length > 0) {
      for (const sym of matches) elems.add(sym);
    } else {
      for (const a of g.atoms) {
        if (a.element) elems.add(a.element);
        if ((a.implicit_h ?? 0) > 0) elems.add('H');
      }
    }
  }
  return elems;
}

function diagnoseElementGap(rGraphs: ChemGraph[], pGraphs: ChemGraph[]): {
  missingOnReactantSide: string[];
  missingOnProductSide: string[];
} {
  const rElems = collectElementSet(rGraphs);
  const pElems = collectElementSet(pGraphs);
  const missingOnReactantSide = Array.from(pElems).filter((el) => !rElems.has(el)).sort();
  const missingOnProductSide = Array.from(rElems).filter((el) => !pElems.has(el)).sort();
  return { missingOnReactantSide, missingOnProductSide };
}

function mergeMissingSnapshots(
  existing: MissingSpeciesSnapshot[] | undefined,
  added: MissingSpeciesSnapshot[]
): MissingSpeciesSnapshot[] | undefined {
  if (added.length === 0) return existing;
  const base = existing ? [...existing] : [];
  for (const item of added) {
    const dup = base.some((x) => x.formula === item.formula && x.title === item.title);
    if (!dup) base.push(item);
  }
  return base.length > 0 ? base : undefined;
}
import { lookupStructureByName } from '../services/lookupService';
import {
  formatDistinctCommonName,
  isDatabaseRegistryId,
  looksLikeRawSmilesOrFormula,
  resolveStructureName,
  resolveStructureNameSync,
} from '../services/structureNamingService';
import {
  applyScaleToDocument,
  applyThemeToDocument,
  DEFAULT_THEME_ID,
  loadPersistedTheme,
  resolveTheme,
  savePersistedTheme,
  TEXT_SCALE_MAX,
  TEXT_SCALE_MIN,
  THEME_PRESETS,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  type CustomThemeColors,
  type StyleTone,
} from '../theme/themes';
import {
  analyzeChemWorker,
  clean2DGraphWorker,
  graphToSmilesWorker,
  molfileTo3DSdfWorker,
  sanitizeStereoGraphWorker,
  smilesTo2DMolfileWorker,
  type OclChemAnalysisResult,
} from '../services/oclWorkerClient';
import { applyCageLayoutToGraph } from '../editor2d/cageLayoutTemplates';

export type InspectorTab = '3d' | 'spec' | 'quantum' | 'tools';
export type QuickAddTab = 'substances' | 'templates' | 'peptide' | 'nucleic';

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
  | 'select'
  | 'bond'
  | 'chain'
  | 'arrow2'
  | 'arrow1'
  | 'benzene'
  | 'cyclohexane'
  | 'cyclopentane'
  | 'wedge'
  | 'dash'
  | 'erase';

export interface TabViewport {
  panX: number;
  panY: number;
  zoom: number;
  viewW?: number;
  viewH?: number;
}

export interface WorkspaceTabItem {
  id: string;
  title: string;
  doc: CanvasDocument;
  activeNodeId: string;
  editingNodeId: string | null;
  undoStack: CanvasDocument[];
  redoStack: CanvasDocument[];
  viewport?: TabViewport;
  /** 本地 .r2c 工程文件路径（首次保存或打开 .r2c 后记录，Ctrl+S 直接原地覆写） */
  filePath?: string | null;
}

const R2C_FORMAT_TAG = 'carbene-r2c';

function serializeR2cProject(doc: CanvasDocument): string {
  return JSON.stringify(
    {
      format: R2C_FORMAT_TAG,
      schemaVersion: 2,
      savedAt: new Date().toISOString(),
      doc,
    },
    null,
    2
  );
}

function parseR2cOrChemdoc(text: string): CanvasDocument | null {
  try {
    const cleaned = text.replace(/^\uFEFF/, '').trim();
    const raw = JSON.parse(cleaned) as Record<string, unknown>;
    if (!raw || typeof raw !== 'object') return null;
    if (raw.format === R2C_FORMAT_TAG && raw.doc && typeof raw.doc === 'object') {
      const d = raw.doc as Partial<CanvasDocument>;
      if (Array.isArray(d.nodes)) {
        return {
          id: typeof d.id === 'string' && d.id ? d.id : 'carbene-workspace',
          title: typeof d.title === 'string' && d.title ? d.title : '工作区',
          nodes: d.nodes,
          edges: Array.isArray(d.edges) ? d.edges : [],
          scratchpad: d.scratchpad,
        };
      }
    }
    const legacy = raw as unknown as Partial<CanvasDocument>;
    if (Array.isArray(legacy.nodes)) {
      return {
        id: typeof legacy.id === 'string' && legacy.id ? legacy.id : 'carbene-workspace',
        title: typeof legacy.title === 'string' && legacy.title ? legacy.title : '工作区',
        nodes: legacy.nodes,
        edges: Array.isArray(legacy.edges) ? legacy.edges : [],
        scratchpad: legacy.scratchpad,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export interface EdgeThermoEntry {
  deltaGKjMol: number | null;
  deltaGDaggerKjMol?: number | null;
  barrierSource?: 'GFN2-xTB-TS' | 'BEP-Est' | 'Kinetic-Rule';
  halfLifeLabel?: string;
  source: 'GFN2-xTB' | 'L1-BDE-Est' | 'E0-Redox' | 'Inorganic-GEM' | 'pKa-Eq' | 'Benson-GA-Est';
  tempK: number;
  pressureBar?: number;
  solvent?: SandboxSolvent;
  verdict: string;
  summary: string;
  loading?: boolean;
}

const TABS_STORAGE_KEY = 'carbene_workspace_tabs_v1';

function loadPersistedWorkspaceTabs(): { tabs: WorkspaceTabItem[]; activeTabId: string } | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { tabs?: unknown[]; activeTabId?: string };
    if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;
    const validTabs: WorkspaceTabItem[] = [];
    for (const item of parsed.tabs) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Partial<WorkspaceTabItem>;
      if (typeof t.id !== 'string' || !t.doc || !Array.isArray(t.doc.nodes) || !Array.isArray(t.doc.edges)) {
        continue;
      }
      let tabDoc = t.doc;
      let tabActiveNodeId =
        typeof t.activeNodeId === 'string' ? t.activeNodeId : (t.doc.nodes[0]?.id ?? '');
      // 迁移旧版卡宾教学关：移除旧版独立中间体卡片与带括号提示的非规范标题
      if (
        tabDoc.id === 'carbene-signature-route' &&
        (tabDoc.nodes.some((n) => n.kind === 'intermediate' || n.id.startsWith('carb-int-') || /[（(]/.test(n.title ?? '')) ||
          tabDoc.edges.some((e) => /点击展开|点击查看/.test(e.reagents_text ?? '')))
      ) {
        tabDoc = buildCarbeneTeachingRouteDoc();
        tabActiveNodeId = tabDoc.nodes[0]?.id ?? '';
      }
function isStaleUntitledFileBinding(title: string | null | undefined, filePath: string | null | undefined): boolean {
  const fp = typeof filePath === 'string' ? filePath.trim() : '';
  if (!fp) return true;
  const t = (title || '').trim();
  const base = fp.split(/[\\/]/).pop()?.replace(/\.(r2c|chemdoc|json)$/i, '').trim() || '';
  if (!t || /^(?:未命名化学画布|未命名|工作区(?:\s*\d+)?|Workspace(?:\s*\d+)?)$/i.test(t)) {
    return base.length === 0 || t !== base;
  }
  return false;
}

      const rawFilePath = typeof t.filePath === 'string' && t.filePath.trim() ? t.filePath.trim() : null;
      const isBlankCanvas = tabDoc.nodes.length === 0 && tabDoc.edges.length === 0;
      const resolvedTitle = typeof t.title === 'string' && t.title.trim() ? t.title : tabDoc.title || '工作区';
      const safeFilePath =
        isBlankCanvas || isStaleUntitledFileBinding(resolvedTitle, rawFilePath) ? null : rawFilePath;
      validTabs.push({
        id: t.id,
        title: resolvedTitle,
        doc: tabDoc,
        activeNodeId: tabActiveNodeId,
        editingNodeId: null,
        undoStack: [],
        redoStack: [],
        // 空白画布或默认未命名标题绝不沿用历史路径，确保首次点保存一定弹出「另存为」
        filePath: safeFilePath,
        viewport:
          t.viewport &&
          typeof t.viewport.panX === 'number' &&
          typeof t.viewport.panY === 'number' &&
          typeof t.viewport.zoom === 'number'
            ? t.viewport
            : undefined,
      });
    }
    if (validTabs.length === 0) return null;
    const activeTabId =
      typeof parsed.activeTabId === 'string' && validTabs.some((t) => t.id === parsed.activeTabId)
        ? parsed.activeTabId
        : validTabs[0].id;
    return { tabs: validTabs, activeTabId };
  } catch {
    return null;
  }
}

const TAB_FILE_PATHS_STORAGE_KEY = 'carbene_tab_file_paths_v1';

interface PersistedFilePathMap {
  byTabId: Record<string, string>;
  byDocId: Record<string, string>;
}

function readPersistedFilePathMap(): PersistedFilePathMap {
  try {
    if (typeof localStorage === 'undefined') return { byTabId: {}, byDocId: {} };
    const raw = localStorage.getItem(TAB_FILE_PATHS_STORAGE_KEY);
    if (!raw) return { byTabId: {}, byDocId: {} };
    const parsed = JSON.parse(raw) as Partial<PersistedFilePathMap>;
    return {
      byTabId: parsed.byTabId && typeof parsed.byTabId === 'object' ? parsed.byTabId : {},
      byDocId: parsed.byDocId && typeof parsed.byDocId === 'object' ? parsed.byDocId : {},
    };
  } catch {
    return { byTabId: {}, byDocId: {} };
  }
}

function rememberPersistedFilePath(tabId: string | null | undefined, docId: string | null | undefined, filePath: string | null | undefined) {
  const clean = typeof filePath === 'string' ? filePath.trim() : '';
  if (!clean || typeof localStorage === 'undefined') return;
  try {
    const map = readPersistedFilePathMap();
    if (tabId) map.byTabId[tabId] = clean;
    if (docId && docId !== 'carbene-workspace') map.byDocId[docId] = clean;
    localStorage.setItem(TAB_FILE_PATHS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function forgetPersistedFilePath(tabId: string | null | undefined, docId?: string | null | undefined) {
  if (typeof localStorage === 'undefined') return;
  try {
    const map = readPersistedFilePathMap();
    let changed = false;
    if (tabId && map.byTabId[tabId]) {
      delete map.byTabId[tabId];
      changed = true;
    }
    if (docId && docId !== 'carbene-workspace' && map.byDocId[docId]) {
      delete map.byDocId[docId];
      changed = true;
    }
    if (changed) localStorage.setItem(TAB_FILE_PATHS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function savePersistedWorkspaceTabs(
  tabs: WorkspaceTabItem[],
  activeTabId: string,
  activeDoc: CanvasDocument,
  activeNodeId: string
) {
  try {
    if (typeof localStorage === 'undefined') return;
    const compact = tabs.map((t) => {
      const docSnap = t.id === activeTabId ? activeDoc : t.doc;
      return {
        id: t.id,
        title: (t.id === activeTabId ? activeDoc.title : t.title) || t.title,
        doc: docSnap,
        activeNodeId: t.id === activeTabId ? activeNodeId : t.activeNodeId,
        viewport: t.viewport,
        filePath: t.filePath ?? null,
      };
    });
    let serialized = JSON.stringify({ tabs: compact, activeTabId });
    if (serialized.length > 2 * 1024 * 1024) {
      // 若多标签页含大量 xTB 3D SDF 缓存导致超限，自动剥离可重建的 sdf_3d 字段再持久化
      const lean = compact.map((t) => ({
        ...t,
        doc: {
          ...t.doc,
          nodes: t.doc.nodes.map((n) =>
            n.graph.sdf_3d ? { ...n, graph: { ...n.graph, sdf_3d: null } } : n
          ),
        },
      }));
      serialized = JSON.stringify({ tabs: lean, activeTabId });
    }
    if (serialized.length <= 2 * 1024 * 1024) {
      localStorage.setItem(TABS_STORAGE_KEY, serialized);
    }
  } catch {
    // ignore storage quota errors
  }
}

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
 * Carbene 品牌旗舰教学关卡：单线态二氯卡宾 (:CCl₂) vs 三线态亚甲基 (:CH₂ · Logo 133.7°) 自由基环丙烷化对比
 *
 * 完整检验多反应物「+」显式展示、中间体方括号 [⋯]、2e 弯箭头与 1e 单电子鱼钩、以及分层自动排版：
 * - 路线 A（上方 · 单线态 2e 极性协同）：CHCl₃ + HO⁻ ⇌ [Cl₃C⁻] → :CCl₂ + 顺-2-丁烯 → 顺-1,1-二氯-2,3-二甲基环丙烷（立体保持）
 * - 路线 B（下方 · 三线态 1e 自由基 Skell 对比）：:CH₂ (↑↑) + 顺-2-丁烯 → [1,3-双自由基 ↑↑] → 顺式 + 反式-1,2-二甲基环丙烷（构型混杂）
 */
function buildCarbeneTeachingRouteDoc(): CanvasDocument {
  const byPreset = (id: string) => QUICK_SUBSTANCE_PRESETS.find((p) => p.id === id)!;
  const pChcl3 = byPreset('org_chcl3');
  const pOh = byPreset('inorg_oh');
  const pCcl2 = byPreset('carbene_ccl2');
  const pButene = byPreset('org_cis_2_butene');
  const pCh2 = byPreset('carbene_ch2_triplet');

  const nChcl3: CanvasNode = {
    id: 'carb-chcl3',
    title: '氯仿',
    iupac_en: 'Chloroform',
    x: 0,
    y: 0,
    graph: buildPresetGraph('carb-chcl3', pChcl3.atoms, pChcl3.bonds, false),
    notes: '三个氯的吸电子效应使 α-H 显酸性，可被强碱 HO⁻ 夺取引发 α-消除',
  };
  const nOh: CanvasNode = {
    id: 'carb-oh',
    title: '氢氧根',
    iupac_en: 'Hydroxide ion',
    x: 0,
    y: 0,
    graph: buildPresetGraph('carb-oh', pOh.atoms, pOh.bonds, true),
    notes: '显式共反应物：用孤对电子夺取氯仿 α-H',
  };
  const nCcl2: CanvasNode = {
    id: 'carb-ccl2',
    title: '二氯卡宾',
    iupac_en: 'Dichlorocarbene',
    kind: 'intermediate',
    x: 0,
    y: 0,
    spin_label: '单线态 ↑↓ · 109.2°',
    graph: buildPresetGraph('carb-ccl2', pCcl2.atoms, pCcl2.bonds, true),
    notes: '不稳定活泼中间体（sp² 孤对电子 + 空 2p 轨道），由 CHCl₃ + HO⁻ 经 [Cl₃C⁻] α-消除生成，与烯烃一步协同环丙烷化',
  };
  const nWater: CanvasNode = {
    id: 'carb-h2o',
    title: '水',
    iupac_en: 'Water',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-h2o',
      [
        { id: 1, z: 8, x: 260, y: 158, implicit_h: 0, lone_pairs: 2 },
        { id: 2, z: 1, x: 224, y: 192, implicit_h: 0 },
        { id: 3, z: 1, x: 296, y: 192, implicit_h: 0 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
      ],
      true
    ),
    notes: 'α-消除质子转移副产物（HO⁻ 夺取 CHCl₃ 的 α-H 生成 H₂O）',
  };
  const nCl: CanvasNode = {
    id: 'carb-cl',
    title: '氯离子',
    iupac_en: 'Chloride ion',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-cl',
      [{ id: 1, z: 17, x: 260, y: 172, formal_charge: -1, implicit_h: 0, lone_pairs: 4 }],
      [],
      true
    ),
    notes: 'α-消除离去基团（[Cl₃C⁻] 离去一个 Cl⁻ 生成单线态 :CCl₂）',
  };
  const nButeneA: CanvasNode = {
    id: 'carb-butene-a',
    title: '顺-2-丁烯',
    iupac_en: '(Z)-But-2-ene',
    x: 0,
    y: 0,
    graph: buildPresetGraph('carb-butene-a', pButene.atoms, pButene.bonds, false),
    notes: 'Skell 立体化学探针：检验环丙烷化是否保持顺式构型',
  };
  const nCisCcl2Prod: CanvasNode = {
    id: 'carb-prod-cis-ccl2',
    title: '顺-1,1-二氯-2,3-二甲基环丙烷',
    iupac_en: 'cis-1,1-Dichloro-2,3-dimethylcyclopropane',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-prod-cis-ccl2',
      [
        { id: 1, z: 6, x: 260, y: 138 },
        { id: 2, z: 6, x: 222, y: 204 },
        { id: 3, z: 6, x: 298, y: 204 },
        { id: 4, z: 17, x: 214, y: 86 },
        { id: 5, z: 17, x: 306, y: 86 },
        { id: 6, z: 6, x: 158, y: 232 },
        { id: 7, z: 6, x: 362, y: 232 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 2, to: 3, order: 1 },
        { id: 4, from: 1, to: 4, order: 1 },
        { id: 5, from: 1, to: 5, order: 1 },
        { id: 6, from: 2, to: 6, order: 1, stereo: 'Wedge' },
        { id: 7, from: 3, to: 7, order: 1, stereo: 'Wedge' },
      ]
    ),
    notes: '单线态卡宾一步协同加成，原始 (Z)-顺式构型 100% 保持',
  };

  // === 路线 B：三线态卡宾 :CH2（Logo 133.7°）+ 顺-2-丁烯 -> (边内展开 [1,3-双自由基]) -> 顺 + 反混合产物 ===
  const nCh2Triplet: CanvasNode = {
    id: 'carb-ch2-triplet',
    title: '亚甲基',
    iupac_en: 'Methylene (triplet)',
    kind: 'intermediate',
    x: 0,
    y: 0,
    spin_label: '三线态 ↑↑ · 133.7°',
    graph: buildPresetGraph('carb-ch2-triplet', pCh2.atoms, pCh2.bonds, true),
    notes: '软件 Logo 本体！高活性三线态双自由基中间体，两个平行自旋未成对电子只能通过 1e 鱼钩分步反应（点击反应箭头可展开 [1,3-双自由基] 中间体）',
  };
  const nButeneB: CanvasNode = {
    id: 'carb-butene-b',
    title: '顺-2-丁烯',
    iupac_en: '(Z)-But-2-ene',
    x: 0,
    y: 0,
    graph: buildPresetGraph('carb-butene-b', pButene.atoms, pButene.bonds, false),
    notes: '与上方单线态路线采用完全相同的顺式烯烃底物对照',
  };
  const nCisProd: CanvasNode = {
    id: 'carb-prod-cis',
    title: '顺-1,2-二甲基环丙烷',
    iupac_en: 'cis-1,2-Dimethylcyclopropane',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-prod-cis',
      [
        { id: 1, z: 6, x: 260, y: 136 },
        { id: 2, z: 6, x: 222, y: 202 },
        { id: 3, z: 6, x: 298, y: 202 },
        { id: 4, z: 6, x: 158, y: 230 },
        { id: 5, z: 6, x: 362, y: 230 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 2, to: 3, order: 1 },
        { id: 4, from: 2, to: 4, order: 1, stereo: 'Wedge' },
        { id: 5, from: 3, to: 5, order: 1, stereo: 'Wedge' },
      ]
    ),
    notes: '三线态自由基关环产物之一（顺式）',
  };
  const nTransProd: CanvasNode = {
    id: 'carb-prod-trans',
    title: '反-1,2-二甲基环丙烷',
    iupac_en: 'trans-1,2-Dimethylcyclopropane',
    x: 0,
    y: 0,
    graph: buildPresetGraph(
      'carb-prod-trans',
      [
        { id: 1, z: 6, x: 260, y: 136 },
        { id: 2, z: 6, x: 222, y: 202 },
        { id: 3, z: 6, x: 298, y: 202 },
        { id: 4, z: 6, x: 158, y: 230 },
        { id: 5, z: 6, x: 362, y: 230 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 2, to: 3, order: 1 },
        { id: 4, from: 2, to: 4, order: 1, stereo: 'Wedge' },
        { id: 5, from: 3, to: 5, order: 1, stereo: 'Dash' },
      ]
    ),
    notes: '双自由基单键旋转后关环生成反式产物，直接印证 Skell 假说',
  };

  const raw: CanvasDocument = {
    id: 'carbene-signature-route',
    title: 'Carbene 旗舰教学关：单线态 :CCl₂ vs 三线态 :CH₂ 自由基环丙烷化',
    nodes: [
      nChcl3,
      nOh,
      nCcl2,
      nWater,
      nCl,
      nButeneA,
      nCisCcl2Prod,
      nCh2Triplet,
      nButeneB,
      nCisProd,
      nTransProd,
    ],
    edges: [
      {
        id: 'carb-e1',
        reactants: [
          { node_id: 'carb-chcl3', coeff: 1, equiv: 1, mass_g: 11.94, moles_mmol: 0, is_limiting: true },
          { node_id: 'carb-oh', coeff: 1, equiv: 1.2, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        products: [
          { node_id: 'carb-ccl2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          { node_id: 'carb-h2o', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          { node_id: 'carb-cl', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        yield_percent: 90,
        reagents_text: 'α-消除（生成 :CCl₂ + H₂O + Cl⁻）',
        step_label: '生成单线态卡宾',
        arrow_kind: 'forward',
        mechanism_atlas_id: 'carbene_ccl2_generation',
        mechanism_arrows: [],
      },
      {
        id: 'carb-e2',
        reactants: [
          { node_id: 'carb-ccl2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: true },
          { node_id: 'carb-butene-a', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        products: [
          { node_id: 'carb-prod-cis-ccl2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        yield_percent: 92,
        reagents_text: '2e 协同环加成',
        step_label: '单线态立体保持',
        arrow_kind: 'forward',
        mechanism_atlas_id: 'carbene_singlet_cyclopropanation',
        mechanism_arrows: [],
      },
      {
        id: 'carb-e3',
        reactants: [
          { node_id: 'carb-ch2-triplet', coeff: 2, equiv: 1, mass_g: 2.81, moles_mmol: 0, is_limiting: true },
          { node_id: 'carb-butene-b', coeff: 2, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        products: [
          { node_id: 'carb-prod-cis', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          { node_id: 'carb-prod-trans', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
        ],
        yield_percent: 85,
        reagents_text: '1e 自由基分步 + ISC 关环',
        step_label: '三线态 Skell 立体混杂',
        arrow_kind: 'forward',
        mechanism_atlas_id: 'carbene_triplet_skell',
        mechanism_arrows: [],
      },
    ],
  };

  raw.nodes = applyAutoLayoutToNodes(raw);
  return recomputeStoichDagLocal(raw);
}

/**
 * 经典教学示范合成路线（保留备用）：1-溴丁烷 —(t-BuOK, Δ / E2)→ 1-丁烯 —(mCPBA / 环氧化)→ 1,2-环氧丁烷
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
    title: '1-溴丁烷',
    x: 60,
    y: 110,
    graph: bromobutane,
    notes: '在底部投料栏修改克数观察整条合成路线实时级联重算；点击右侧箭头「机理 ▾」查看 E2 消除细节',
  };
  const n2: CanvasNode = {
    id: 'teach-node-2',
    title: '1-丁烯',
    x: 490,
    y: 110,
    graph: butene,
    notes: '大位阻强碱 t-BuOK 促使 1-溴丁烷经反式共平面 E2 消除高选择性生成端烯；右侧可查看 ¹H NMR 与 3D 构象',
  };
  const n3: CanvasNode = {
    id: 'teach-node-3',
    title: '1,2-环氧丁烷',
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
  canvasFocusRequest: { nodeId: string; seq: number } | null;
  selectedNodeIds: string[];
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
  showFormalCharges: boolean;
  showDelocalizedPi: boolean;
  /** 左侧原料汇总与分流线显示模式：off=关（分身但隐藏总源卡与分流线），repeated=重复（≥2反应显示总源卡与分流线），all=全部（所有初始反应物左侧统一连线） */
  reagentFeedDisplayMode: 'off' | 'repeated' | 'all';
  hydrogenDisplayMode: HydrogenDisplayMode;
  customAtomDisplay: CustomAtomDisplayOptions;
  /** 全局启用的 IUPAC GR-2.3 超原子缩写基团（默认全部 29 种） */
  enabledSuperatoms: string[];
  /** 按卡片 ID 记录用户通过小 +/- 按钮手动展开完整结构的卡片 */
  expandedSuperatomNodeIds: Record<string, boolean>;
  heatmapMode: HeatmapMode;
  showHbdHbaBadges: boolean;
  showAtomIds: boolean;
  showCipLabels: boolean;
  /** 界面布局方向（与 Android APK 协同）：auto 自动识别竖屏/横屏，portrait 强制竖屏移动布局，landscape 强制横屏桌面布局 */
  viewportLayoutMode: 'auto' | 'portrait' | 'landscape';
  /** 分子卡片默认化学式显示模式：condensed=结构简式（无机物按无机默认规则），molecular=分子式，empirical=实验式 */
  cardFormulaMode: 'condensed' | 'molecular' | 'empirical';
  /** 是否在分子卡片上额外显示 Hill 无顺序分子式（默认关闭） */
  cardShowHillFormula: boolean;
  /** 是否在分子卡片底部显示分子量 MW（默认开启） */
  cardShowMw: boolean;
  /** 物质卡片命名默认语言：zh=中文优先、en=英文优先；缺失时双向回退 */
  nameDisplayLocale: 'zh' | 'en';
  /** 2D 分子化学键与离域大Π键统一渲染线宽（CSS px，默认 1.0，范围 0.5–2.5） */
  bondStrokeWidth: number;
  /** 反应动力学观察窗（半衰期阈值，秒；默认 24 h，可在设置中选预设或自定义） */
  reactionHalfLifeThresholdSec: number;
  /** 顶栏状态指示灯在任务完成/成功/失败后的颜色持续时长（秒，默认 3s） */
  statusLightDurationSec: number;
  /** 顶栏状态指示灯瞬态提示（成功绿 / 警告黄 / 失败红） */
  statusLightFlash: { tone: 'success' | 'warning' | 'error'; text: string; id: number } | null;
  /** 当前正在后台进行的任务列表（始终置顶展示于状态指示灯的「全部」与「进行中」页签） */
  activeTasks: BackgroundTaskEntry[];
  /** 正在后台下载的单个 ONNX 模型 key 列表 */
  downloadingModelKeys: string[];
  /** 正在后台一键补齐的模型档位 */
  downloadingModelTier: string | null;
  /** 最近 100 条任务状态记录（最新在前） */
  statusHistory: StatusHistoryEntry[];
  /** 桌面端网络代理模式：none=无代理直连，system=系统代理（默认），manual=手动填写 */
  networkProxyMode: NetworkProxyMode;
  /** 手动代理地址（如 http://127.0.0.1:7890 或 socks5://127.0.0.1:7890） */
  networkProxyUrl: string;
  /** 模型下载镜像加速模式：auto=智能，manual=手动开启，off=关闭（仅直连/系统代理） */
  modelMirrorMode: MirrorAccelMode;
  /** 可编辑的 GitHub Release 镜像加速前缀列表 */
  modelMirrorUrls: string[];
  /** 是否在启动时自动检查新版本更新 */
  autoCheckUpdate: boolean;
  minimizeToTray: boolean;
  /** 启动时是否恢复上次启用的画布组件（多功能查看器 / 实验计算 / 草稿纸 / 批量表 / AI 助手） */
  rememberLastWidgets: boolean;
  /** 启动时是否恢复上次设置的「外观显示」选项 */
  rememberLastDisplay: boolean;
  /** 崩溃恢复自动保存间隔（秒；0 表示关闭自动保存） */
  autosaveIntervalSec: number;
  /** 自动保存历史快照保留数量（1–50 份） */
  autosaveMaxCount: number;
  /** 单位制偏好 */
  unitTemp: 'C' | 'K';
  unitPressure: 'atm' | 'kPa' | 'bar';
  unitAmount: 'mmol' | 'mol';
  unitMass: 'g' | 'mg';
  unitEnergy: 'kJ/mol' | 'kcal/mol';
  /** 画布与关闭行为 */
  closeBehavior: 'ask' | 'autosave_exit';
  undoLimit: 50 | 100 | 200;
  autoLayoutSpacing: AutoLayoutSpacingPreset;
  /** 2D 与导出默认规格 */
  defaultJournalPreset: 'acs' | 'rsc' | 'nature' | 'angewandte';
  defaultExportDpi: 150 | 300 | 600;
  defaultExportBg: 'transparent' | 'white' | 'theme';
  /** 3D 查看器低功耗模式（关闭抗锯齿） */
  viewer3dLowPower: boolean;
  highlightedAtomIds: number[];
  activeOclAnalysis: OclChemAnalysisResult | null;
  inspectorTab: InspectorTab;
  customCubeData: { name: string; content: string } | null;
  customCubeIsoval: number;
  show3DDrawer: boolean;
  showStoichBar: boolean;
  showScratchpad: boolean;
  showCopilotDrawer: boolean;
  showBatchDrawer: boolean;
  /** 统一 3 栏 × 10 独立可撕出子组件布局状态 */
  workspaceLayout: WorkspaceLayoutSnapshot;
  layoutMode: WorkspaceLayoutMode;
  startupLayoutPref: StartupLayoutPref;
  canvasMinWidthPx: number;
  autoComputeDeltaG: boolean;
  isomerBatchSize: 50 | 100 | 200;
  draggingFloatWidgetId: WorkspaceWidgetId | null;
  showExportModal: boolean;
  showEnginesModal: boolean;
  exportModalTab: 'export' | 'publication';
  showThemeModal: boolean;
  showQuickAddModal: boolean;
  quickAddInitialTab: QuickAddTab;
  favoriteEntries: FavoriteEntry[];
  favoriteSubstances: FavoriteSubstanceItem[];
  showEncyclopediaModal: boolean;
  encyclopediaModalTab: 'encyclopedia' | 'atlas';
  encyclopediaInitialQuery: string;
  encyclopediaAtlasId: string | null;
  showOcsrModal: boolean;
  /** 当前处于 2D 贴附/并环模式的模板（null 表示未激活） */
  activeTemplate: { id: string; nameZh: string; smiles: string } | null;
  showPredictModal: boolean;
  predictModalSeed: { reactantSmiles: string; reagentText: string } | null;
  edgeThermoById: Record<string, EdgeThermoEntry>;
  /** 画布上已展开内联中间体的反应边及展开时的节点位移动作记录（收起时精确复原坐标，不污染 doc.edges 计量） */
  expandedIntermediateShifts: Record<string, { shifts: Array<{ nodeId: string; dx: number; dy: number }>; intCount?: number }>;
  commandPaletteOpen: boolean;
  portableInfo: PortableInfo | null;
  reactionModelEnabled: boolean;
  reactionModelDir: string;
  pythonCustomPath: string;
  reactionModelStatus: ReactionModelStatus | null;
  graphEditModelStatus: GraphEditModelStatus | null;
  onnxSuiteStatus: OnnxSuiteStatus | null;
  isDownloadingModel: boolean;
  isInstallingReactionDeps: boolean;
  isDownloadingXtb: boolean;
  /** 当前下载进度：组件名 -> { downloaded, total, phase } */
  downloadProgress: Record<string, { downloaded: number; total: number; phase: string }>;
  isPredictingReaction: boolean;
  lastReactionPrediction: ReactionPredictionResult | null;
  themeId: string;
  /** 风格基调：鲜明构成派 / 朴素克制派 */
  styleTone: StyleTone;
  customColors: CustomThemeColors;
  /** 界面整体缩放倍率（含间距与图标） */
  uiScale: number;
  /** 纯文字缩放倍率 */
  textScale: number;

  // 3D 与 L3 xTB 状态
  active3DSdf: string;
  active3DSource: 'MMFF94s' | 'GFN2-xTB' | 'GFN-FF' | 'Web-UFF/EEQ' | null;
  active3DError: string | null;
  /** 当前在多功能查看器中查看的瞬态反应中间体（非画布持久节点） */
  inspectedIntermediate: {
    id: string;
    title: string;
    iupacEn?: string;
    graph: ChemGraph;
  } | null;
  /** 当前在多功能查看器中查看的光子/光波能量条件（光谱专显模式，非画布持久节点） */
  inspectedPhoton: {
    edgeId: string;
    nm: number | null;
    label?: string;
  } | null;
  showBondLengths3D: boolean;
  showSandboxModal: boolean;
  showQuantumModal: boolean;
  showPeriodicModal: boolean;
  showRetroModal: boolean;
  showAdcrModal: boolean;
  showPhaseModal: boolean;
  showMacroLabModal: boolean;
  showCrystalModal: boolean;
  showIsomerModal: boolean;
  showWorkbenchModal: boolean;
  showNuclearModal: boolean;
  nuclearModalContext: { atomicNum?: number; isotope?: number; nodeId?: string } | null;
  workbenchInitialTab: 'stoich' | 'titration';
  quantumLabInitialTab: 'mo' | 'hybrid' | 'schrodinger' | 'spectroscopy' | 'cft';
  macroLabNodeIds: string[] | null;
  pendingCifImport: { name: string; content: string } | null;
  pendingExpSpecImport: { name: string; content: string } | null;
  orbitalOverlay3D: OrbitalOverlay3D;
  selectedMoIndex3D: number | null;
  show2dFmoOverlay: boolean;
  activeTrajectory: ActiveTrajectoryState | null;
  is3DLoading: boolean;
  isXtbRunning: boolean;
  renderStyle3D: RenderStyle3D;
  surfaceMode3D: SurfaceMode3D;
  showHydrogens3D: boolean;
  xtbCustomPath: string;
  obabelCustomPath: string;
  computeSettings: ComputeEngineSettings;
  computeCacheStats: ComputeCacheStats | null;
  computeHardwareInfo: ComputeHardwareInfo | null;
  nodeOptStatusById: Record<string, NodeOptimizationStatus>;
  computeQueueProgress: ComputeQueueProgress;
  aiConfig: PersistedAiConfig | null;
  capabilities: EngineCapabilities | null;
  kbSqliteStats: KbSqliteStats | null;
  runtimePlatform: string;

  // 批量多分子 SDF 筛选表
  batchRows: SdfBatchRow[];
  batchSourceName: string;

  statusMessage: string;

  // Actions
  refreshCapabilities: () => Promise<void>;
  downloadXtbEngine: (mirrorPrefix?: string) => Promise<void>;
  setXtbCustomPath: (p: string) => void;
  setObabelCustomPath: (p: string) => void;
  updateComputeSettings: (patch: Partial<ComputeEngineSettings>) => void;
  toggleManualOptEngine: (engineId: ManualOptEngineId) => void;
  refreshComputeMeta: () => Promise<void>;
  clearLocalComputeCache: () => Promise<void>;
  enqueueNodesForOptimization: (
    nodeIds: string[],
    opts?: { kind?: 'optimize' | 'fukui'; force?: boolean; methodOverride?: 'gfn2' | 'gfnff' }
  ) => Promise<void>;
  cancelComputeQueue: () => void;
  setAiConfig: (cfg: PersistedAiConfig) => void;
  selectNode: (nodeId: string) => void;
  requestCanvasFocusNode: (nodeId: string) => void;
  inspectIntermediate: (
    inter: { id: string; title: string; iupacEn?: string; graph: ChemGraph } | null
  ) => void;
  inspectPhoton: (
    photon: { edgeId: string; nm: number | null; label?: string } | null
  ) => void;
  setSelectedNodeIds: (ids: string[]) => void;
  toggleNodeSelection: (nodeId: string, additive?: boolean) => void;
  openNodeEditor: (nodeId: string, preserveDraftArrows?: boolean) => void;
  closeNodeEditor: () => void;
  moveNode: (nodeId: string, x: number, y: number) => void;
  moveNodesBatch: (moves: Array<{ nodeId: string; x: number; y: number }>) => void;
  duplicateNodes: (nodeIds: string[]) => void;
  normalizeNodeRole: (nodeId: string) => void;
  normalizeNodeRolesBatch: (nodeIds: string[]) => void;
  switchEdgeToRecommendedOrNeatSolvent: (edgeId: string) => Promise<{ matched: boolean; atlasId?: string; focusNodeIds?: string[] }>;
  reDeduceReactionEdgeInPlace: (
    edgeId: string,
    overrideConditions?: Partial<SandboxReactionConditions>
  ) => Promise<{ matched: boolean; atlasId?: string; focusNodeIds?: string[] }>;
  deleteNodesBatch: (nodeIds: string[]) => Promise<void>;
  deleteReactionEdges: (edgeIds: string[]) => Promise<void>;
  addBlankNode: (x?: number, y?: number, title?: string, openIn3D?: boolean) => void;
  editorViewMode: '2d' | '3d';
  setEditorViewMode: (mode: '2d' | '3d') => void;
  renameNode: (nodeId: string, title: string) => void;
  addPresetSubstanceNode: (opts: {
    title: string;
    graph: ChemGraph;
    kind?: CanvasNodeKind;
    spinLabel?: string;
    notes?: string;
  }) => Promise<void>;
  loadTeachingCanvas: (variant?: 'carbene' | 'alkene') => void;
  autoLayoutCanvas: () => AutoLayoutResult;
  refreshAllCanvasCards: () => Promise<void>;
  addReactantToEdge: (edgeId: string, nodeId: string) => Promise<void>;
  removeReactantFromEdge: (edgeId: string, nodeId: string) => Promise<void>;
  sandboxConditions: SandboxReactionConditions;
  setSandboxConditions: (patch: Partial<SandboxReactionConditions>) => void;
  lastSandboxReport: {
    title: string;
    summary: string;
    safetyWarning?: string;
    writeError?: string;
    conditionFingerprint?: string;
    isStale?: boolean;
    stoichNotice?: string;
    stoichSummary?: string;
    confidenceTier?: 'high' | 'competing' | 'out_of_domain';
    stage1DeltaGKjMol?: number;
    kineticsSummary?: string;
    deltaGDaggerKjMol?: number;
    sigmaKjMol?: number;
    selectivityRangeLabel?: string;
    lowConfidenceAbstain?: boolean;
    refinementReason?: string | null;
    halfLifeLabel?: string;
    halfLifeSeconds?: number | null;
    barrierSource?: 'GFN2-xTB --path' | 'Barrier-GNN' | 'BEP-Eyring' | null;
    autoMaterializeDeferredReason?: string;
    curvedArrowSuggestions?: CurvedArrowSuggestionLocal[];
    mechanismName?: string;
    mechanismStages?: MechanismStageSummary[];
    intermediates?: ReactionIntermediateBlueprint[];
    recommendedSolvent?: SolventRecommendation;
    solventConflict?: SolventConflictReport;
    conditionsUsed?: SandboxReactionConditions;
    competingPathways?: CompetingPathwayNote[];
    stage1Products?: Array<{
      title: string;
      formula: string;
      notes: string;
      graph: ChemGraph;
      writtenNodeId?: string;
    }>;
    stage1ReactantIds?: string[];
    stage1ReagentsText?: string;
    stage1StepLabel?: string;
    /** 本次推演对应写入或同步的反应边 ID 列表（用于多反应画布精确绑定机理面板，杜绝串反应） */
    edgeIds?: string[];
    funnelStage?: 'Stage 1' | 'Stage 2A' | 'Stage 2B' | 'Stage 2C' | 'Stage 3' | 'Stage 4';
    stage1Blocked?: boolean;
    stage2Resolved?: boolean;
    stage2Report?: Stage2VerificationReport;
    isStage2Running?: boolean;
  } | null;
  edgeSandboxReports: Record<string, NonNullable<WorkspaceState['lastSandboxReport']>>;
  sandboxReportOpen: boolean;
  setSandboxReportOpen: (open: boolean) => void;
  writeStage1ProductToCanvas: (productIndex: number) => Promise<void>;
  writeAllStage1ProductsToCanvas: () => Promise<void>;
  clearLastSandboxReport: () => void;
  deduceSandboxReactionOnCanvas: (
    nodeIds: string[],
    overrideConditions?: Partial<SandboxReactionConditions>
  ) => Promise<{
    matched: boolean;
    title: string;
    summary: string;
    atlasId?: string;
    safetyWarning?: string;
    competingPathways?: CompetingPathwayNote[];
    focusNodeIds?: string[];
  }>;
  playEdge3DTrajectory: (edgeId: string) => Promise<void>;
  /** 在画布反应箭头中间原地展开或收起关键反应中间体（反应物 ──▶ [中间体] ──▶ 产物，自动腾挪下游产物与上方催化剂并精准复原，不污染计量与绿色指标） */
  toggleEdgeIntermediateExpansion: (edgeId: string, intCount?: number) => void;
  isRefiningTrajectoryXtb: boolean;
  xtbPathProgress: { percent: number; message: string; stage?: string } | null;
  refineActiveTrajectoryWithXtbPath: () => Promise<void>;
  computeEdgeThermodynamics: (
    edgeId: string,
    tempK?: number,
    solventOverride?: SandboxSolvent,
    pressureBar?: number
  ) => Promise<void>;
  clearCanvas: () => void;
  deleteNode: (nodeId: string) => Promise<void>;
  setNodeStoichRatio: (nodeId: string, ratio: number | null) => void;
  /** 设置计量模式：'stoichiometric'（足量/自动配平）或 'excess'（过量） */
  setNodeStoichMode: (nodeId: string, mode: 'stoichiometric' | 'excess') => void;
  resetAllStoichiometryToDefault: (targetNodeIds?: string[]) => void;
  /** 对画布中所有已绘制的反应边一键配平（未参与反应的独立物质卡片不动） */
  autoBalanceAllReactions: () => Promise<{ balancedCount: number; failedCount: number }>;
  connectNodesWithReaction: (fromNodeId: string, toNodeId: string) => Promise<void>;
  connectSelectedNodesSequentially: (orderedNodeIds: string[]) => Promise<void>;
  updateEdgeDetailNote: (
    edgeId: string,
    patch: {
      custom_title?: string;
      reagents_text?: string;
      custom_summary?: string;
      custom_mechanism_note?: string;
    }
  ) => void;
  resetEdgeDetailEdits: (edgeId: string) => void;
  spawnReactionStepFromNode: (nodeId: string) => Promise<void>;
  applyEdgeMechanismProduct: (edgeId: string, productGraph: ChemGraph, mechanismTitle: string) => Promise<void>;
  insertTemplateSmiles: (name: string, smiles: string, note?: string) => Promise<void>;
  updateEdgeYield: (edgeId: string, yieldPercent: number) => Promise<void>;
  updateEdgeReactantMass: (edgeId: string, nodeId: string, massG: number) => Promise<void>;
  updateEdgeStoichEntry: (
    edgeId: string,
    side: 'reactants' | 'products',
    nodeId: string,
    patch: { coeff?: number; equiv?: number; mass_g?: number; is_limiting?: boolean }
  ) => Promise<void>;
  reorderEdgeEntries: (edgeId: string, side: 'reactants' | 'products', fromIdx: number, toIdx: number) => void;
  reorderEdges: (fromIdx: number, toIdx: number) => void;
  autoBalanceEdge: (edgeId: string) => Promise<{ balanced: boolean; message: string }>;
  recalculateEdgeFromStoich: (edgeId: string) => Promise<void>;
  restoreMissingEdgeSpecies: (edgeId: string) => Promise<void>;
  recalculateAllDirtyEdges: () => Promise<{ recalculated: number; balanced: number }>;
  autoMapEdgeAtoms: (edgeId: string) => { mappedCount: number };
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
  toggleFormalCharges: () => void;
  toggleDelocalizedPi: () => void;
  setReagentFeedDisplayMode: (mode: 'off' | 'repeated' | 'all') => void;
  setHydrogenDisplayMode: (mode: HydrogenDisplayMode) => void;
  setCustomAtomDisplay: (patch: Partial<CustomAtomDisplayOptions>) => void;
  setEnabledSuperatoms: (abbrs: string[]) => void;
  toggleSuperatomAbbr: (abbr: string) => void;
  resetEnabledSuperatoms: () => void;
  toggleNodeSuperatomExpanded: (nodeId: string) => void;
  setHeatmapMode: (mode: HeatmapMode) => void;
  toggleHbdHbaBadges: () => void;
  toggleAtomIds: () => void;
  toggleCipLabels: () => void;
  setViewportLayoutMode: (mode: 'auto' | 'portrait' | 'landscape') => void;
  setCardFormulaMode: (mode: 'condensed' | 'molecular' | 'empirical') => void;
  setCardShowHillFormula: (show: boolean) => void;
  setCardShowMw: (show: boolean) => void;
  setNameDisplayLocale: (locale: 'zh' | 'en') => void;
  setBondStrokeWidth: (width: number) => void;
  setReactionHalfLifeThresholdSec: (seconds: number) => void;
  setStatusLightDurationSec: (sec: number) => void;
  flashStatusLight: (tone: 'success' | 'warning' | 'error', text: string) => void;
  pushStatusHistory: (level: StatusHistoryEntry['level'], message: string) => void;
  clearStatusHistory: () => void;
  startBackgroundTask: (id: string, label: string, detail?: string, progress?: number) => void;
  updateBackgroundTask: (id: string, patch: Partial<Pick<BackgroundTaskEntry, 'label' | 'detail' | 'progress'>>) => void;
  finishBackgroundTask: (id: string, outcome?: { tone: 'success' | 'warning' | 'error'; message: string }) => void;
  downloadOnnxModelInBackground: (modelKey: string, modelName: string, hfMirror?: string) => Promise<OnnxSuiteStatus | null>;
  downloadOnnxTierInBackground: (tier: 'lite' | 'standard' | 'extended', label: string) => Promise<OnnxSuiteStatus | null>;
  setDocAiChatHistory: (messages: CanvasAiChatMessage[]) => void;
  setNetworkProxyMode: (mode: NetworkProxyMode) => void;
  setNetworkProxyUrl: (url: string) => void;
  setModelMirrorMode: (mode: MirrorAccelMode) => void;
  setModelMirrorUrls: (urls: string[]) => void;
  resetModelMirrorUrls: () => void;
  setAutoCheckUpdate: (enabled: boolean) => void;
  setMinimizeToTray: (enabled: boolean) => void;
  setRememberLastWidgets: (enabled: boolean) => void;
  setRememberLastDisplay: (enabled: boolean) => void;
  setAutosaveIntervalSec: (sec: number) => void;
  setAutosaveMaxCount: (count: number) => void;
  setUnitTemp: (u: 'C' | 'K') => void;
  setUnitPressure: (u: 'atm' | 'kPa' | 'bar') => void;
  setUnitAmount: (u: 'mmol' | 'mol') => void;
  setUnitMass: (u: 'g' | 'mg') => void;
  setUnitEnergy: (u: 'kJ/mol' | 'kcal/mol') => void;
  setCloseBehavior: (mode: 'ask' | 'autosave_exit') => void;
  setUndoLimit: (limit: 50 | 100 | 200) => void;
  setAutoLayoutSpacing: (preset: AutoLayoutSpacingPreset) => void;
  setDefaultJournalPreset: (preset: 'acs' | 'rsc' | 'nature' | 'angewandte') => void;
  setDefaultExportDpi: (dpi: 150 | 300 | 600) => void;
  setDefaultExportBg: (bg: 'transparent' | 'white' | 'theme') => void;
  setViewer3dLowPower: (enabled: boolean) => void;
  resetAllSettings: () => void;
  /** 统一打开本地化学文件（顶栏「打开」与空白画布欢迎卡片共用同一套逻辑） */
  openLocalChemFileFromDialog: () => Promise<void>;
  setHighlightedAtomIds: (ids: number[]) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setCustomCubeData: (cube: { name: string; content: string } | null) => void;
  setCustomCubeIsoval: (v: number) => void;
  toggle3DDrawer: () => void;
  toggleStoichBar: () => void;
  toggleScratchpad: () => void;
  setShowScratchpad: (open: boolean) => void;
  updateDocScratchpad: (patch: Partial<CanvasScratchpad>) => void;
  toggleCopilotDrawer: () => void;
  toggleBatchDrawer: () => void;
  setSlotOpen: (slot: DockSlotId, open: boolean) => void;
  toggleSlot: (slot: DockSlotId) => void;
  setSlotMode: (slot: DockSlotId, mode: SlotMode) => void;
  updateSlotFloatRect: (slot: DockSlotId, rect: WidgetFloatRect) => void;
  focusSlotFloat: (slot: DockSlotId) => void;
  openWidget: (id: WorkspaceWidgetId) => void;
  closeWidget: (id: WorkspaceWidgetId) => void;
  toggleWidget: (id: WorkspaceWidgetId) => void;
  setWidgetEnabled: (id: WorkspaceWidgetId, enabled: boolean) => void;
  tearOutWidget: (id: WorkspaceWidgetId, initialRect?: Partial<WidgetFloatRect>) => void;
  dockWidgetBack: (id: WorkspaceWidgetId) => void;
  focusFloatWidget: (id: WorkspaceWidgetId) => void;
  updateWidgetFloatRect: (id: WorkspaceWidgetId, rect: WidgetFloatRect) => void;
  setSlotDockedSize: (slot: DockSlotId, size: number | null) => void;
  setSingleRightSplitRatio: (ratio: number) => void;
  setSingleBottomSplitRatio: (ratio: number) => void;
  reorderSlotTabs: (slot: DockSlotId, fromId: WorkspaceWidgetId, toId: WorkspaceWidgetId) => void;
  recallAllSlotWidgets: (slot: DockSlotId) => void;
  setLayoutMode: (mode: WorkspaceLayoutMode) => void;
  setStartupLayoutPref: (pref: StartupLayoutPref) => void;
  setCanvasMinWidthPx: (px: number) => void;
  setAutoComputeDeltaG: (enabled: boolean) => void;
  setIsomerBatchSize: (size: 50 | 100 | 200) => void;
  resetWorkspaceLayout: () => void;
  setDraggingFloatWidgetId: (id: WorkspaceWidgetId | null) => void;
  setShowExportModal: (open: boolean) => void;
  setShowEnginesModal: (open: boolean) => void;
  setExportModalTab: (t: 'export' | 'publication') => void;
  openEnginesModal: () => void;
  setPythonCustomPath: (p: string) => void;
  setReactionModelDir: (p: string) => void;
  installOfflineReactionDeps: (pipMirror?: string) => Promise<void>;
  setShowThemeModal: (open: boolean) => void;
  setShowQuickAddModal: (open: boolean) => void;
  openQuickAddModal: (tab?: QuickAddTab) => void;
  toggleFavoriteSubstance: (item: FavoriteSubstanceItem) => void;
  removeFavoriteSubstance: (key: string) => void;
  addFavoriteEntry: (entry: Omit<FavoriteEntry, 'id' | 'createdAt'>) => FavoriteEntry;
  removeFavoriteEntry: (id: string) => void;
  updateFavoriteEntryMeta: (
    id: string,
    patch: { title?: string; note?: string; folder?: string; pinned?: boolean }
  ) => void;
  clearAllFavorites: () => void;
  exportFavoritesJson: () => string;
  importFavoritesJson: (rawJson: string) => { ok: boolean; count: number; message: string };
  favoriteActiveSelection: () => { ok: boolean; message: string };
  favoriteNodeById: (nodeId: string) => { ok: boolean; message: string };
  favoriteEdgeById: (edgeId: string) => { ok: boolean; message: string };
  favoriteCurrentScratchpad: (customTitle?: string) => { ok: boolean; message: string };
  restoreFavoriteEntry: (id: string) => Promise<void>;
  exportUserConfigJson: () => string;
  importUserConfigJson: (rawJson: string) => { ok: boolean; message: string };
  setShowEncyclopediaModal: (open: boolean) => void;
  openEncyclopediaAtlasModal: (opts?: {
    tab?: 'encyclopedia' | 'atlas';
    query?: string;
    atlasId?: string | null;
  }) => void;
  setShowOcsrModal: (open: boolean) => void;
  setActiveTemplate: (tpl: { id: string; nameZh: string; smiles: string } | null) => void;
  setShowPredictModal: (open: boolean) => void;
  setPredictModalSeed: (seed: { reactantSmiles: string; reagentText: string } | null) => void;
  openPredictWithNodes: (nodeIds: string[]) => Promise<void>;
  setShowSandboxModal: (open: boolean) => void;
  setShowQuantumModal: (open: boolean) => void;
  openQuantumModal: (tab?: 'mo' | 'hybrid' | 'schrodinger' | 'spectroscopy' | 'cft') => void;
  setShowPeriodicModal: (open: boolean) => void;
  setShowRetroModal: (open: boolean) => void;
  setShowAdcrModal: (open: boolean) => void;
  setShowPhaseModal: (open: boolean) => void;
  setShowMacroLabModal: (open: boolean, nodeIds?: string[] | null) => void;
  setShowCrystalModal: (open: boolean) => void;
  setShowIsomerModal: (open: boolean) => void;
  setShowWorkbenchModal: (open: boolean) => void;
  openWorkbenchModal: (tab?: 'stoich' | 'titration') => void;
  setShowNuclearModal: (open: boolean) => void;
  openNuclearModal: (ctx?: { atomicNum?: number; isotope?: number; nodeId?: string } | null) => void;
  appendReactionNetworkToCanvas: (nodes: CanvasNode[], edges: ReactionEdge[], statusMsg?: string) => void;
  tagAtomIsotopeOnNode: (nodeId: string, atomId: number | 'all_matching', atomicNum: number, massNumber: number | null) => void;
  insertElementNodeToCanvas: (atomicNum: number, isotope?: number | null) => void;
  setPendingCifImport: (payload: { name: string; content: string } | null) => void;
  setPendingExpSpecImport: (payload: { name: string; content: string } | null) => void;
  replaceNodeGraph: (nodeId: string, graph: ChemGraph, newTitle?: string) => void;
  applyRetrosynthesisToCanvas: (targetNodeId: string, route: RetrosynthesisDisconnection, direction: 'retro' | 'forward') => Promise<void>;
  applyMultiStepRetrosynthesisToCanvas: (targetNodeId: string, multiRoute: MultiStepRetroRoute, direction: 'retro' | 'forward') => Promise<void>;
  setOrbitalOverlay3D: (mode: OrbitalOverlay3D) => void;
  setSelectedMoIndex3D: (idx: number | null) => void;
  setShow2dFmoOverlay: (v: boolean) => void;
  toggle2dFmoOverlay: () => void;
  setActiveTrajectory: (traj: ActiveTrajectoryState | null) => void;
  hydratePersistedConfig: () => Promise<void>;
  persistCurrentConfig: () => Promise<void>;
  exportAppConfig: () => Promise<void>;
  importAppConfig: () => Promise<void>;
  exportWorkspaceDocument: () => Promise<void>;
  activatePortableMode: () => Promise<void>;
  setReactionModelEnabled: (enabled: boolean) => void;
  refreshReactionModelStatus: () => Promise<void>;
  refreshGraphEditModelStatus: () => Promise<void>;
  refreshOnnxSuiteStatus: () => Promise<void>;
  downloadGraphEditModel: (opts?: { mirrorPrefix?: string; localPath?: string }) => Promise<void>;
  installObabelEngine: (opts?: { mirrorPrefix?: string }) => Promise<void>;
  downloadOfflineReactionModel: (hfEndpoint?: string) => Promise<void>;
  exportReactionModelOnnx: () => Promise<void>;
  downloadInt8Model: (mirrorPrefix?: string) => Promise<void>;
  runOfflineReactionPrediction: (reactantSmiles: string, reagentSmiles: string) => Promise<void>;
  materializePredictedProduct: (
    smiles: string,
    reagentsText: string,
    score: number,
    atomMismatchWarning?: string,
    opts?: {
      reactantIds?: string[];
      reactantCoeffs?: number[];
      catalystNodeIds?: string[];
      byproducts?: Array<{ formula: string; smiles: string; coeff: number }>;
      stepLabel?: string;
    }
  ) => Promise<void>;
  setThemePreset: (themeId: string) => void;
  setStyleTone: (tone: StyleTone) => void;
  updateCustomColor: (key: keyof CustomThemeColors, hex: string) => void;
  applyImportedCustomTheme: (colors: CustomThemeColors, name?: string, styleTone?: StyleTone) => void;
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
  reloadAllSubstancesOnStartup: () => Promise<void>;
  triggerXtbRefine: () => Promise<void>;

  // 确定性查库、导入导出与项目存取
  importByNameOrSmiles: (query: string) => Promise<boolean>;
  importGraphAsNewNode: (title: string, graph: ChemGraph, sourceLabel?: string, speciesMeta?: SpeciesCardMeta) => Promise<void>;
  importRawFile: (fileName: string, ext: string, text: string | null, binary?: Uint8Array, filePath?: string | null) => Promise<void>;
  saveCurrentProject: () => Promise<void>;
  saveCurrentProjectAs: () => Promise<void>;
  saveAllProjects: () => Promise<void>;
  saveAllProjectsAs: () => Promise<void>;
  projectName: string;
  setProjectName: (name: string) => void;
  newProject: (name?: string) => void;
  saveProjectBundle: () => Promise<void>;
  saveTabById: (tabId: string, opts?: { forceSaveAs?: boolean }) => Promise<boolean>;
  restoreCrashAutosaveSnapshot: (snapshotJson: string) => boolean;
  loadProjectDocument: (doc: CanvasDocument) => void;
  undo: () => void;
  redo: () => void;

  // 多文档标签页与中/英双语切换
  locale: 'zh' | 'en';
  setLocale: (locale: 'zh' | 'en') => void;
  tabs: WorkspaceTabItem[];
  activeTabId: string;
  newTab: (title?: string) => void;
  newTabWithPreset: (preset: 'blank' | 'carbene' | 'alkene') => void;
  switchTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  renameTab: (tabId: string, title: string) => void;
  duplicateTab: (tabId: string) => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;
  setTabViewport: (tabId: string, viewport: TabViewport) => void;
}

const persistedTabs = loadPersistedWorkspaceTabs();
const initialDoc = persistedTabs
  ? (persistedTabs.tabs.find((t) => t.id === persistedTabs.activeTabId)?.doc ?? buildEmptyCanvasDoc())
  : buildEmptyCanvasDoc();
const initialTabs: WorkspaceTabItem[] = persistedTabs
  ? persistedTabs.tabs
  : [
      {
        id: 'tab-1',
        title: initialDoc.title || '工作区 1',
        doc: initialDoc,
        activeNodeId: '',
        editingNodeId: null,
        undoStack: [],
        redoStack: [],
      },
    ];
const initialActiveTabId = persistedTabs ? persistedTabs.activeTabId : 'tab-1';
const initialActiveNodeId = persistedTabs
  ? (initialTabs.find((t) => t.id === initialActiveTabId)?.activeNodeId ?? initialDoc.nodes[0]?.id ?? '')
  : '';
const initialThemePersisted = loadPersistedTheme();
const initialResolvedTheme = resolveTheme(initialThemePersisted.themeId, initialThemePersisted.customColors);
const initialStyleTone: StyleTone = initialThemePersisted.styleTone ?? initialResolvedTheme.styleTone ?? 'vivid';
applyThemeToDocument(initialResolvedTheme, initialStyleTone);
applyScaleToDocument(initialThemePersisted.uiScale ?? 1, initialThemePersisted.textScale ?? 1);
// 窄屏（手机/分屏）首屏默认收起右侧检查器，避免挤压画布；桌面端保持打开。
const initialWideViewport = typeof window === 'undefined' ? true : window.innerWidth >= 1024;
void initialWideViewport;
let latest3DJobId = 0;
let latestAnalysisJobId = 0;
const xtbTrajectoryMemCache = new Map<string, ReactionTrajectory>();

function scheduleNodeNameEnrichment(
  nodeId: string,
  expectedTitle: string,
  graph: ChemGraph,
  set: (fn: (s: WorkspaceState) => Partial<WorkspaceState>) => void,
  forceUpdate = false
): void {
  if (graph.atoms.length === 0) return;
  void resolveStructureName(graph, { allowOnline: true })
    .then((resolved) => {
      set((s) => {
        let updatedTitle: string | null = null;
        const nextNodes = s.doc.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          const isInvalidTruncatedTitle = !verifyChineseTitleAgainstGraph(n.title, graph).valid;
          const isGenericPlaceholder =
            isInvalidTruncatedTitle ||
            isDatabaseRegistryId(n.title) ||
            looksLikeRawSmilesOrFormula(n.title) ||
            /^(?:未命名|新分子|未知|产物|副产物|推荐产物|预测产物|预测碎片|推演产物)/.test(n.title.trim()) ||
            /(?:前体|砌块|底物|可溶盐副产物|主产物|副产物|环加成产物|加成产物|取代产物|消除产物|氧化产物|还原产物|水解产物|缩合产物|偶联产物|脱羧产物|重排产物|热解产物|分解产物|产物)(?:\s*\(.*\))?$/.test(
              n.title.trim()
            );
          const hasMeaningfulZh =
            /[\u4e00-\u9fff]/.test(n.title) && !isGenericPlaceholder;
          const resolvedHasZh = Boolean(resolved.nameZh && /[\u4e00-\u9fff]/.test(resolved.nameZh));
          const resolvedCleanEn =
            resolved.nameEn &&
            resolved.nameEn !== 'Empty' &&
            resolved.nameEn !== 'inorganic species' &&
            !isDatabaseRegistryId(resolved.nameEn)
              ? resolved.nameEn
              : undefined;
          const fallbackFormula = computeSummary(graph).formula || undefined;
          const rawCommon = resolved.commonNameZh || resolved.commonNameEn;
          const allowTitleOverwrite =
            (forceUpdate || n.title === expectedTitle || isGenericPlaceholder) &&
            Boolean(resolved.nameZh || ((forceUpdate || isGenericPlaceholder) && (resolvedCleanEn || fallbackFormula))) &&
            resolved.nameEn !== 'Empty' &&
            (forceUpdate ||
              !hasMeaningfulZh ||
              (resolved.source !== 'iupac-rules' && resolvedHasZh));
          const nextTitle = allowTitleOverwrite
            ? (resolved.nameZh || resolvedCleanEn || fallbackFormula || n.title)
            : n.title;
          const nextIupacEn = resolvedCleanEn || n.iupac_en;
          const cleanCommon = formatDistinctCommonName(rawCommon, nextTitle, nextIupacEn);
          const existingCleanCommon = formatDistinctCommonName(n.common_name, nextTitle, nextIupacEn);
          if (nextTitle !== n.title) {
            updatedTitle = nextTitle;
          }
          return {
            ...n,
            title: nextTitle,
            iupac_en: nextIupacEn,
            common_name: cleanCommon || existingCleanCommon,
            inchikey: resolved.inchikey || n.inchikey,
          };
        });
        const nextSandboxReport =
          updatedTitle && s.lastSandboxReport?.stage1Products
            ? {
                ...s.lastSandboxReport,
                stage1Products: s.lastSandboxReport.stage1Products.map((p) =>
                  p.writtenNodeId === nodeId ? { ...p, title: updatedTitle! } : p
                ),
              }
            : s.lastSandboxReport;
        return {
          doc: {
            ...s.doc,
            nodes: nextNodes,
          },
          lastSandboxReport: nextSandboxReport,
        };
      });
    })
    .catch(() => undefined);
}

export type FavoriteSubstanceItem = LegacyFavoriteSubstanceItem;

const INITIAL_FAVORITE_ENTRIES: FavoriteEntry[] = loadPersistedFavoriteEntries();

function persistAndMirrorFavorites(entries: FavoriteEntry[]): void {
  savePersistedFavoriteEntries(entries);
  void saveFavoritesBackupFile(serializeFavoritesExport(entries));
}

export const favoriteSubstanceKey = (item: Pick<FavoriteSubstanceItem, 'smiles' | 'nameZh'>): string =>
  `${(item.smiles || '').trim()}|${(item.nameZh || '').trim().toLowerCase()}`;

const REMEMBER_WIDGETS_KEY = 'carbene.rememberLastWidgets.v1';
const REMEMBER_DISPLAY_KEY = 'carbene.rememberLastDisplay.v1';
const LAST_WIDGETS_KEY = 'carbene.lastWidgets.v1';
const LAST_DISPLAY_KEY = 'carbene.lastDisplay.v1';
const WORKSPACE_LAYOUT_KEY = 'carbene.workspaceLayout.v2';
const AUTOSAVE_INTERVAL_KEY = 'carbene.autosaveIntervalSec.v1';
const AUTOSAVE_MAX_COUNT_KEY = 'carbene.autosaveMaxCount.v1';
const ISOMER_BATCH_SIZE_KEY = 'carbene.isomerBatchSize.v1';
const EXT_PREFS_KEY = 'carbene.extPrefs.v1';

function loadIsomerBatchSizePref(): 50 | 100 | 200 {
  if (typeof localStorage === 'undefined') return 50;
  try {
    const raw = Number(localStorage.getItem(ISOMER_BATCH_SIZE_KEY));
    if (raw === 50 || raw === 100 || raw === 200) return raw;
  } catch {}
  return 50;
}

function loadInitialWorkspaceLayout(remember: boolean): WorkspaceLayoutSnapshot {
  const def = createDefaultWorkspaceLayout('remember');
  if (typeof localStorage === 'undefined') return def;
  try {
    const raw = localStorage.getItem(WORKSPACE_LAYOUT_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<WorkspaceLayoutSnapshot>;
    if (!parsed || typeof parsed !== 'object') return def;
    const pref: StartupLayoutPref =
      parsed.startupLayoutPref === 'fullscreen' ||
      parsed.startupLayoutPref === 'single' ||
      parsed.startupLayoutPref === 'multi' ||
      parsed.startupLayoutPref === 'remember'
        ? parsed.startupLayoutPref
        : 'remember';
    const minW =
      typeof parsed.canvasMinWidthPx === 'number' && Number.isFinite(parsed.canvasMinWidthPx)
        ? Math.max(300, Math.min(720, Math.round(parsed.canvasMinWidthPx)))
        : 300;
    const autoDg = typeof parsed.autoComputeDeltaG === 'boolean' ? parsed.autoComputeDeltaG : true;

    if (!remember || pref !== 'remember') {
      const fresh = createDefaultWorkspaceLayout(pref);
      fresh.canvasMinWidthPx = minW;
      fresh.autoComputeDeltaG = autoDg;
      return fresh;
    }

    const widgets = { ...def.widgets };
    if (parsed.widgets && typeof parsed.widgets === 'object') {
      for (const id of ALL_WIDGET_IDS) {
        const entry = parsed.widgets[id];
        if (!entry) continue;
        widgets[id] = {
          status:
            entry.status === 'in_slot' || entry.status === 'floating' || entry.status === 'disabled'
              ? entry.status
              : widgets[id].status,
          floatRect:
            entry.floatRect &&
            typeof entry.floatRect.x === 'number' &&
            typeof entry.floatRect.y === 'number' &&
            typeof entry.floatRect.w === 'number' &&
            typeof entry.floatRect.h === 'number'
              ? entry.floatRect
              : widgets[id].floatRect,
          zIndex:
            typeof entry.zIndex === 'number' && Number.isFinite(entry.zIndex)
              ? Math.min(48, Math.max(30, entry.zIndex))
              : widgets[id].zIndex,
        };
      }
    }

    const slots = { ...def.slots };
    if (parsed.slots && typeof parsed.slots === 'object') {
      for (const s of ALL_SLOT_IDS) {
        const ps = parsed.slots[s];
        if (!ps) continue;
        const lim = SLOT_SIZE_LIMITS[s];
        const tabOrder = Array.isArray(ps.tabOrder)
          ? ps.tabOrder.filter((id): id is WorkspaceWidgetId => SLOT_WIDGET_IDS[s].includes(id))
          : [...SLOT_WIDGET_IDS[s]];
        for (const id of SLOT_WIDGET_IDS[s]) {
          if (!tabOrder.includes(id)) {
            // 几何数据默认置于底栏最前面（最上方）
            if (s === 'bottom1' && id === 'geom_data') {
              tabOrder.unshift(id);
            } else {
              tabOrder.push(id);
            }
          }
        }
        const dockedSize =
          ps.dockedSize === null
            ? null
            : typeof ps.dockedSize === 'number' && Number.isFinite(ps.dockedSize)
              ? Math.max(lim.min, Math.min(lim.max, Math.round(ps.dockedSize)))
              : def.slots[s].dockedSize;
        slots[s] = {
          open: typeof ps.open === 'boolean' ? ps.open : def.slots[s].open,
          mode: ps.mode === 'floating' ? 'floating' : 'docked',
          dockedSize,
          floatRect:
            ps.floatRect &&
            typeof ps.floatRect.x === 'number' &&
            typeof ps.floatRect.y === 'number' &&
            typeof ps.floatRect.w === 'number' &&
            typeof ps.floatRect.h === 'number'
              ? ps.floatRect
              : def.slots[s].floatRect,
          zIndex:
            typeof ps.zIndex === 'number' && Number.isFinite(ps.zIndex)
              ? Math.min(48, Math.max(30, ps.zIndex))
              : def.slots[s].zIndex,
          activeWidget:
            ps.activeWidget && SLOT_WIDGET_IDS[s].includes(ps.activeWidget)
              ? ps.activeWidget
              : def.slots[s].activeWidget,
          tabOrder,
        };
      }
    }

    const needsSizeMig = (parsed.sizeMigration ?? 0) < 4;
    if (needsSizeMig) {
      if (
        slots.right1.dockedSize === 518 ||
        slots.right1.dockedSize === 430 ||
        slots.right1.dockedSize === 400 ||
        slots.right1.dockedSize === 368
      ) {
        slots.right1 = { ...slots.right1, dockedSize: def.slots.right1.dockedSize };
      }
      if (
        slots.right2.dockedSize === 368 ||
        slots.right2.dockedSize === 410 ||
        slots.right2.dockedSize === 380 ||
        slots.right2.dockedSize === 268
      ) {
        slots.right2 = { ...slots.right2, dockedSize: def.slots.right2.dockedSize };
      }
      slots.bottom1 = { ...slots.bottom1, dockedSize: null };
    }
    const migratedMinW = needsSizeMig && minW === 420 ? 300 : minW;
    if ((parsed.sizeMigration ?? 0) < 5) {
      const r1Order = slots.right1.tabOrder;
      if (r1Order[0] === 'reaction' && r1Order[1] === '3d') {
        slots.right1 = { ...slots.right1, tabOrder: ['3d', 'reaction', ...r1Order.slice(2)] };
      }
    }
    if ((parsed.sizeMigration ?? 0) < 9) {
      if (slots.right1.dockedSize === 351) {
        slots.right1 = { ...slots.right1, dockedSize: def.slots.right1.dockedSize };
      }
      if (
        slots.right2.dockedSize === 151 ||
        slots.right2.dockedSize === 201 ||
        slots.right2.dockedSize === 301
      ) {
        slots.right2 = { ...slots.right2, dockedSize: def.slots.right2.dockedSize };
      }
      slots.right2 = { ...slots.right2, tabOrder: [...SLOT_WIDGET_IDS.right2] };
      if (SLOT_WIDGET_IDS.bottom1.length === 0) {
        slots.bottom1 = { ...slots.bottom1, open: false, activeWidget: null, tabOrder: [] };
      }
    }

    const layoutMode: WorkspaceLayoutMode =
      parsed.layoutMode === 'fullscreen' || parsed.layoutMode === 'single' || parsed.layoutMode === 'multi'
        ? parsed.layoutMode
        : 'multi';

    const singleRightSplitRatio =
      typeof parsed.singleRightSplitRatio === 'number' && Number.isFinite(parsed.singleRightSplitRatio)
        ? Math.max(0.25, Math.min(0.78, parsed.singleRightSplitRatio))
        : 0.58;
    const singleBottomSplitRatio =
      typeof parsed.singleBottomSplitRatio === 'number' && Number.isFinite(parsed.singleBottomSplitRatio)
        ? Math.max(0.45, Math.min(0.78, parsed.singleBottomSplitRatio))
        : 0.65;

    return {
      layoutMode,
      startupLayoutPref: pref,
      canvasMinWidthPx: migratedMinW,
      autoComputeDeltaG: autoDg,
      sizeMigration: 9,
      singleRightSplitRatio,
      singleBottomSplitRatio,
      slots,
      widgets,
      preFullscreenSlots: parsed.preFullscreenSlots ?? null,
    };
  } catch {
    return def;
  }
}

function persistWorkspaceLayout(layout: WorkspaceLayoutSnapshot): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(WORKSPACE_LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // ignore
  }
}

function isWidgetVisible(layout: WorkspaceLayoutSnapshot, id: WorkspaceWidgetId): boolean {
  const st = layout.widgets[id]?.status;
  if (st === 'floating') return true;
  if (st === 'disabled') return false;
  const home = WIDGET_HOME_SLOT[id];
  const slot = layout.slots[home];
  if (!slot.open) return false;
  if (layout.layoutMode === 'fullscreen' && slot.mode === 'docked') return false;
  return true;
}

function deriveLegacyFlagsFromLayout(layout: WorkspaceLayoutSnapshot) {
  const r1Active = layout.slots.right1.activeWidget;
  const inspectorTab: InspectorTab =
    r1Active === '3d' || r1Active === 'tools' || r1Active === 'quantum' || r1Active === 'spec'
      ? r1Active
      : '3d';
  return {
    show3DDrawer: SLOT_WIDGET_IDS.right1.some((id) => isWidgetVisible(layout, id)),
    sandboxReportOpen: isWidgetVisible(layout, 'reaction'),
    showCopilotDrawer: isWidgetVisible(layout, 'copilot'),
    showScratchpad: isWidgetVisible(layout, 'scratchpad'),
    showStoichBar: isWidgetVisible(layout, 'stoich'),
    inspectorTab,
    workspaceLayout: layout,
    layoutMode: layout.layoutMode,
    startupLayoutPref: layout.startupLayoutPref,
    canvasMinWidthPx: layout.canvasMinWidthPx,
    autoComputeDeltaG: layout.autoComputeDeltaG,
  };
}

function currentViewportSize(): { w: number; h: number } {
  if (typeof window === 'undefined') return { w: 1440, h: 900 };
  return { w: window.innerWidth || 1440, h: window.innerHeight || 900 };
}

interface PersistedExtPrefs {
  unitTemp?: 'C' | 'K';
  unitPressure?: 'atm' | 'kPa' | 'bar';
  unitAmount?: 'mmol' | 'mol';
  unitMass?: 'g' | 'mg';
  unitEnergy?: 'kJ/mol' | 'kcal/mol';
  closeBehavior?: 'ask' | 'autosave_exit';
  undoLimit?: 50 | 100 | 200;
  autoLayoutSpacing?: AutoLayoutSpacingPreset;
  defaultJournalPreset?: 'acs' | 'rsc' | 'nature' | 'angewandte';
  defaultExportDpi?: 150 | 300 | 600;
  defaultExportBg?: 'transparent' | 'white' | 'theme';
  renderStyle3D?: RenderStyle3D;
  viewer3dLowPower?: boolean;
}

const initialExtPrefs: PersistedExtPrefs = (() => {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(EXT_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedExtPrefs;
      if (parsed && typeof parsed === 'object') {
        if (parsed.autoLayoutSpacing) {
          setAutoLayoutSpacingScale(parsed.autoLayoutSpacing);
        }
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return {};
})();

function saveExtPrefsPatch(patch: Partial<PersistedExtPrefs>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(EXT_PREFS_KEY);
    const prev = raw ? (JSON.parse(raw) as PersistedExtPrefs) : {};
    localStorage.setItem(EXT_PREFS_KEY, JSON.stringify({ ...(prev || {}), ...patch }));
  } catch {
    // ignore
  }
}

function loadNumericPref(key: string, fallback: number, min: number, max: number): number {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.max(min, Math.min(max, Math.round(n)));
    }
  } catch {
    // ignore
  }
  return fallback;
}

function loadRememberFlag(key: string, fallback = true): boolean {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore
  }
  return fallback;
}

interface PersistedDisplaySnapshot {
  showLonePairs?: boolean;
  showFormalCharges?: boolean;
  showDelocalizedPi?: boolean;
  showCipLabels?: boolean;
  showHbdHbaBadges?: boolean;
  hydrogenDisplayMode?: HydrogenDisplayMode;
  customAtomDisplay?: Partial<CustomAtomDisplayOptions>;
  enabledSuperatoms?: string[];
  heatmapMode?: HeatmapMode;
  reagentFeedDisplayMode?: 'off' | 'repeated' | 'all';
  viewportLayoutMode?: 'auto' | 'portrait' | 'landscape';
}

interface PersistedWidgetsSnapshot {
  show3DDrawer?: boolean;
  showStoichBar?: boolean;
  showScratchpad?: boolean;
  showCopilotDrawer?: boolean;
  showBatchDrawer?: boolean;
  inspectorTab?: InspectorTab;
}

const initialRememberLastWidgets = loadRememberFlag(REMEMBER_WIDGETS_KEY, true);
const initialRememberLastDisplay = loadRememberFlag(REMEMBER_DISPLAY_KEY, true);

const initialSavedDisplay: PersistedDisplaySnapshot = (() => {
  if (!initialRememberLastDisplay || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LAST_DISPLAY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedDisplaySnapshot;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
})();

const initialSavedWidgets: PersistedWidgetsSnapshot = (() => {
  if (!initialRememberLastWidgets || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LAST_WIDGETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedWidgetsSnapshot;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
})();

const initialWorkspaceLayout = loadInitialWorkspaceLayout(initialRememberLastWidgets);

function persistDisplaySnapshotIfEnabled(s: WorkspaceState): void {
  if (!s.rememberLastDisplay || typeof localStorage === 'undefined') return;
  try {
    const snap: PersistedDisplaySnapshot = {
      showLonePairs: s.showLonePairs,
      showFormalCharges: s.showFormalCharges,
      showDelocalizedPi: s.showDelocalizedPi,
      showCipLabels: s.showCipLabels,
      showHbdHbaBadges: s.showHbdHbaBadges,
      hydrogenDisplayMode: s.hydrogenDisplayMode,
      customAtomDisplay: s.customAtomDisplay,
      enabledSuperatoms: s.enabledSuperatoms,
      heatmapMode: s.heatmapMode,
      reagentFeedDisplayMode: s.reagentFeedDisplayMode,
      viewportLayoutMode: s.viewportLayoutMode,
    };
    localStorage.setItem(LAST_DISPLAY_KEY, JSON.stringify(snap));
  } catch {
    // ignore
  }
}

function persistWidgetsSnapshotIfEnabled(s: WorkspaceState): void {
  if (!s.rememberLastWidgets || typeof localStorage === 'undefined') return;
  try {
    const snap: PersistedWidgetsSnapshot = {
      show3DDrawer: s.show3DDrawer,
      showStoichBar: s.showStoichBar,
      showScratchpad: s.showScratchpad,
      showCopilotDrawer: s.showCopilotDrawer,
      showBatchDrawer: s.showBatchDrawer,
      inspectorTab: s.inspectorTab,
    };
    localStorage.setItem(LAST_WIDGETS_KEY, JSON.stringify(snap));
  } catch {
    // ignore
  }
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  locale: (() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_name_display_locale') : null;
      return saved === 'en' ? 'en' : 'zh';
    } catch {
      return 'zh';
    }
  })(),
  tabs: initialTabs,
  activeTabId: initialActiveTabId,
  doc: initialDoc,
  activeNodeId: initialActiveNodeId,
  canvasFocusRequest: null,
  selectedNodeIds: [],
  editingNodeId: null,
  undoStack: [],
  redoStack: [],

  activeTool: 'bond',
  activeElement: 6,
  draftArrows: [],
  mechanismError: null,

  showLonePairs:
    initialRememberLastDisplay && typeof initialSavedDisplay.showLonePairs === 'boolean'
      ? initialSavedDisplay.showLonePairs
      : true,
  showFormalCharges:
    initialRememberLastDisplay && typeof initialSavedDisplay.showFormalCharges === 'boolean'
      ? initialSavedDisplay.showFormalCharges
      : true,
  showDelocalizedPi:
    initialRememberLastDisplay && typeof initialSavedDisplay.showDelocalizedPi === 'boolean'
      ? initialSavedDisplay.showDelocalizedPi
      : false,
  reagentFeedDisplayMode: (() => {
    if (!initialRememberLastDisplay) return 'repeated';
    const d = initialSavedDisplay.reagentFeedDisplayMode;
    if (d === 'off' || d === 'repeated' || d === 'all') return d;
    try {
      const saved = localStorage.getItem('carbene.reagentFeedMode.v1');
      if (saved === 'off' || saved === 'repeated' || saved === 'all') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'repeated';
  })(),
  hydrogenDisplayMode: (() => {
    if (!initialRememberLastDisplay) return 'smart';
    const d = initialSavedDisplay.hydrogenDisplayMode;
    if (d === 'smart' || d === 'all' || d === 'hetero' || d === 'none' || d === 'custom') {
      return d;
    }
    try {
      const saved = localStorage.getItem('carbene.hDisplayMode.v1');
      if (
        saved === 'smart' ||
        saved === 'all' ||
        saved === 'hetero' ||
        saved === 'none' ||
        saved === 'custom'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'smart';
  })(),
  customAtomDisplay: (() => {
    if (!initialRememberLastDisplay) return { ...DEFAULT_CUSTOM_ATOM_DISPLAY };
    const fromSnap = initialSavedDisplay.customAtomDisplay;
    if (fromSnap && typeof fromSnap === 'object') {
      return {
        showSkeletonCarbon:
          typeof fromSnap.showSkeletonCarbon === 'boolean'
            ? fromSnap.showSkeletonCarbon
            : DEFAULT_CUSTOM_ATOM_DISPLAY.showSkeletonCarbon,
        expandCarbonH:
          typeof fromSnap.expandCarbonH === 'boolean'
            ? fromSnap.expandCarbonH
            : DEFAULT_CUSTOM_ATOM_DISPLAY.expandCarbonH,
        expandHeteroH:
          typeof fromSnap.expandHeteroH === 'boolean'
            ? fromSnap.expandHeteroH
            : DEFAULT_CUSTOM_ATOM_DISPLAY.expandHeteroH,
        showActiveSiteH:
          typeof fromSnap.showActiveSiteH === 'boolean'
            ? fromSnap.showActiveSiteH
            : DEFAULT_CUSTOM_ATOM_DISPLAY.showActiveSiteH,
        equiangularLayout:
          typeof fromSnap.equiangularLayout === 'boolean'
            ? fromSnap.equiangularLayout
            : DEFAULT_CUSTOM_ATOM_DISPLAY.equiangularLayout,
        showStereoProjection:
          typeof fromSnap.showStereoProjection === 'boolean'
            ? fromSnap.showStereoProjection
            : DEFAULT_CUSTOM_ATOM_DISPLAY.showStereoProjection,
        abbreviateSuperatoms:
          typeof fromSnap.abbreviateSuperatoms === 'boolean'
            ? fromSnap.abbreviateSuperatoms
            : DEFAULT_CUSTOM_ATOM_DISPLAY.abbreviateSuperatoms,
      };
    }
    try {
      const raw = localStorage.getItem('carbene.customAtomDisplay.v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CustomAtomDisplayOptions>;
        return {
          showSkeletonCarbon:
            typeof parsed.showSkeletonCarbon === 'boolean'
              ? parsed.showSkeletonCarbon
              : DEFAULT_CUSTOM_ATOM_DISPLAY.showSkeletonCarbon,
          expandCarbonH:
            typeof parsed.expandCarbonH === 'boolean'
              ? parsed.expandCarbonH
              : DEFAULT_CUSTOM_ATOM_DISPLAY.expandCarbonH,
          expandHeteroH:
            typeof parsed.expandHeteroH === 'boolean'
              ? parsed.expandHeteroH
              : DEFAULT_CUSTOM_ATOM_DISPLAY.expandHeteroH,
          showActiveSiteH:
            typeof parsed.showActiveSiteH === 'boolean'
              ? parsed.showActiveSiteH
              : DEFAULT_CUSTOM_ATOM_DISPLAY.showActiveSiteH,
          equiangularLayout:
            typeof parsed.equiangularLayout === 'boolean'
              ? parsed.equiangularLayout
              : DEFAULT_CUSTOM_ATOM_DISPLAY.equiangularLayout,
          showStereoProjection:
            typeof parsed.showStereoProjection === 'boolean'
              ? parsed.showStereoProjection
              : DEFAULT_CUSTOM_ATOM_DISPLAY.showStereoProjection,
          abbreviateSuperatoms:
            typeof parsed.abbreviateSuperatoms === 'boolean'
              ? parsed.abbreviateSuperatoms
              : DEFAULT_CUSTOM_ATOM_DISPLAY.abbreviateSuperatoms,
        };
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_CUSTOM_ATOM_DISPLAY };
  })(),
  enabledSuperatoms: (() => {
    try {
      const raw = localStorage.getItem('carbene.enabledSuperatoms.v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((x): x is string => typeof x === 'string');
        }
      }
    } catch {
      // ignore
    }
    return [...DEFAULT_ENABLED_SUPERATOMS];
  })(),
  expandedSuperatomNodeIds: {},
  heatmapMode: (() => {
    if (!initialRememberLastDisplay) return 'none';
    const hm = initialSavedDisplay.heatmapMode;
    if (hm === 'none' || hm === 'gasteiger' || hm === 'fukui-nuc' || hm === 'fukui-elec') return hm;
    return 'none';
  })(),
  showHbdHbaBadges:
    initialRememberLastDisplay && typeof initialSavedDisplay.showHbdHbaBadges === 'boolean'
      ? initialSavedDisplay.showHbdHbaBadges
      : false,
  showAtomIds: false,
  showCipLabels:
    initialRememberLastDisplay && typeof initialSavedDisplay.showCipLabels === 'boolean'
      ? initialSavedDisplay.showCipLabels
      : true,
  viewportLayoutMode: (() => {
    if (!initialRememberLastDisplay) return 'auto';
    const v = initialSavedDisplay.viewportLayoutMode;
    if (v === 'auto' || v === 'portrait' || v === 'landscape') return v;
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_viewport_layout_mode') : null;
      if (saved === 'auto' || saved === 'portrait' || saved === 'landscape') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  })(),
  cardFormulaMode: (() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_card_formula_mode') : null;
      if (saved === 'condensed' || saved === 'molecular' || saved === 'empirical') return saved;
    } catch {
      // ignore
    }
    return 'condensed';
  })(),
  cardShowHillFormula: (() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('carbene_card_show_hill') === '1';
    } catch {
      return false;
    }
  })(),
  cardShowMw: (() => {
    try {
      return typeof localStorage === 'undefined' || localStorage.getItem('carbene_card_show_mw') !== '0';
    } catch {
      return true;
    }
  })(),
  nameDisplayLocale: (() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_name_display_locale') : null;
      if (saved === 'zh' || saved === 'en') return saved;
    } catch {
      // ignore
    }
    return 'zh';
  })(),
  bondStrokeWidth: (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_bond_stroke_width_v2') : null;
      const n = raw !== null && raw !== '' ? Number(raw) : NaN;
      if (Number.isFinite(n)) return Math.round(Math.max(0.5, Math.min(2.0, n)) * 10) / 10;
    } catch {
      // ignore
    }
    return 1.0;
  })(),
  reactionHalfLifeThresholdSec: (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_reaction_half_life_threshold_sec') : null;
      if (raw !== null && raw !== '') {
        const n = Number(raw);
        if (Number.isFinite(n)) return clampReactionHalfLifeThresholdSec(n);
      }
    } catch {
      // ignore
    }
    return DEFAULT_REACTION_HALF_LIFE_THRESHOLD_SEC;
  })(),
  statusLightDurationSec: (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_status_light_duration_sec') : null;
      const n = raw ? Number(raw) : NaN;
      if (Number.isFinite(n) && n >= 1 && n <= 15) return Math.round(n);
    } catch {
      // ignore
    }
    return 3;
  })(),
  statusLightFlash: null,
  activeTasks: [],
  downloadingModelKeys: [],
  downloadingModelTier: null,
  statusHistory: [],
  networkProxyMode: (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_network_proxy_mode') : null;
      if (raw === 'none' || raw === 'system' || raw === 'manual') return raw;
    } catch {
      // ignore
    }
    return 'system';
  })(),
  networkProxyUrl: (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_network_proxy_url') : null;
      if (typeof raw === 'string') return raw.trim();
    } catch {
      // ignore
    }
    return '';
  })(),
  modelMirrorMode: (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_model_mirror_mode') : null;
      if (raw === 'auto' || raw === 'manual' || raw === 'off') return raw;
    } catch {
      // ignore
    }
    return 'auto';
  })(),
  modelMirrorUrls: (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_model_mirror_urls') : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
          if (cleaned.length > 0) return cleaned;
        }
      }
    } catch {
      // ignore
    }
    return [...DEFAULT_MODEL_DOWNLOAD_MIRRORS];
  })(),
  autoCheckUpdate: (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('carbene_auto_check_update') : null;
      if (raw === 'false') return false;
    } catch {
      // ignore
    }
    return true;
  })(),
  minimizeToTray: (() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('carbene_minimize_to_tray') === 'true';
    } catch {
      return false;
    }
  })(),
  rememberLastWidgets: initialRememberLastWidgets,
  rememberLastDisplay: initialRememberLastDisplay,
  autosaveIntervalSec: loadNumericPref(AUTOSAVE_INTERVAL_KEY, 30, 0, 3600),
  autosaveMaxCount: loadNumericPref(AUTOSAVE_MAX_COUNT_KEY, 5, 1, 50),
  unitTemp: initialExtPrefs.unitTemp ?? 'C',
  unitPressure: initialExtPrefs.unitPressure ?? 'bar',
  unitAmount: initialExtPrefs.unitAmount ?? 'mmol',
  unitMass: initialExtPrefs.unitMass ?? 'g',
  unitEnergy: initialExtPrefs.unitEnergy ?? 'kJ/mol',
  closeBehavior: initialExtPrefs.closeBehavior ?? 'ask',
  undoLimit: initialExtPrefs.undoLimit ?? 100,
  autoLayoutSpacing: initialExtPrefs.autoLayoutSpacing ?? 'standard',
  defaultJournalPreset: initialExtPrefs.defaultJournalPreset ?? 'acs',
  defaultExportDpi: initialExtPrefs.defaultExportDpi ?? 300,
  defaultExportBg: initialExtPrefs.defaultExportBg ?? 'white',
  viewer3dLowPower: initialExtPrefs.viewer3dLowPower ?? false,
  highlightedAtomIds: [],
  activeOclAnalysis: null,
  inspectorTab:
    initialRememberLastWidgets && initialSavedWidgets.inspectorTab
      ? initialSavedWidgets.inspectorTab
      : '3d',
  customCubeData: null,
  customCubeIsoval: 0.025,
  show3DDrawer: SLOT_WIDGET_IDS.right1.some((id) => isWidgetVisible(initialWorkspaceLayout, id)),
  showStoichBar: isWidgetVisible(initialWorkspaceLayout, 'stoich'),
  showScratchpad: isWidgetVisible(initialWorkspaceLayout, 'scratchpad'),
  isRefiningTrajectoryXtb: false,
  xtbPathProgress: null,
  expandedIntermediateShifts: {},
  showCopilotDrawer: isWidgetVisible(initialWorkspaceLayout, 'copilot'),
  showBatchDrawer: false,
  workspaceLayout: initialWorkspaceLayout,
  layoutMode: initialWorkspaceLayout.layoutMode,
  startupLayoutPref: initialWorkspaceLayout.startupLayoutPref,
  canvasMinWidthPx: initialWorkspaceLayout.canvasMinWidthPx,
  autoComputeDeltaG: initialWorkspaceLayout.autoComputeDeltaG,
  isomerBatchSize: loadIsomerBatchSizePref(),
  draggingFloatWidgetId: null,
  showExportModal: false,
  showEnginesModal: false,
  showThemeModal: false,
  showQuickAddModal: false,
  quickAddInitialTab: 'substances',
  favoriteEntries: INITIAL_FAVORITE_ENTRIES,
  favoriteSubstances: deriveLegacyFavoriteSubstances(INITIAL_FAVORITE_ENTRIES),
  showEncyclopediaModal: false,
  encyclopediaModalTab: 'encyclopedia',
  encyclopediaInitialQuery: '',
  encyclopediaAtlasId: null,
  showOcsrModal: false,
  activeTemplate: null,
  showPredictModal: false,
  predictModalSeed: null,
  edgeThermoById: {},
  showSandboxModal: false,
  showQuantumModal: false,
  showPeriodicModal: false,
  showRetroModal: false,
  showAdcrModal: false,
  showPhaseModal: false,
  showMacroLabModal: false,
  showCrystalModal: false,
  showIsomerModal: false,
  showWorkbenchModal: false,
  showNuclearModal: false,
  nuclearModalContext: null,
  workbenchInitialTab: 'stoich',
  quantumLabInitialTab: 'mo',
  macroLabNodeIds: null,
  pendingCifImport: null,
  pendingExpSpecImport: null,
  sandboxConditions: { ...DEFAULT_SANDBOX_CONDITIONS },
  lastSandboxReport: null,
  edgeSandboxReports: {},
  sandboxReportOpen: isWidgetVisible(initialWorkspaceLayout, 'reaction'),
  orbitalOverlay3D: 'none',
  selectedMoIndex3D: null,
  show2dFmoOverlay: false,
  activeTrajectory: null,
  commandPaletteOpen: false,
  portableInfo: null,
  reactionModelEnabled: false,
  reactionModelDir: '',
  pythonCustomPath: '',
  reactionModelStatus: null,
  graphEditModelStatus: null,
  onnxSuiteStatus: null,
  isDownloadingModel: false,
  isInstallingReactionDeps: false,
  exportModalTab: 'export',
  isDownloadingXtb: false,
  downloadProgress: {},
  isPredictingReaction: false,
  lastReactionPrediction: null,
  themeId: initialThemePersisted.themeId,
  styleTone: initialStyleTone,
  customColors: initialThemePersisted.customColors,
  uiScale: initialThemePersisted.uiScale ?? 1,
  textScale: initialThemePersisted.textScale ?? 1,

  active3DSdf: '',
  active3DSource: null,
  active3DError: null,
  inspectedIntermediate: null,
  inspectedPhoton: null,
  showBondLengths3D: false,
  is3DLoading: false,
  isXtbRunning: false,
  renderStyle3D: initialExtPrefs.renderStyle3D ?? 'ball-stick',
  surfaceMode3D: 'none',
  showHydrogens3D: true,
  xtbCustomPath: '',
  obabelCustomPath: '',
  computeSettings: { ...DEFAULT_COMPUTE_ENGINE_SETTINGS },
  computeCacheStats: null,
  computeHardwareInfo: null,
  nodeOptStatusById: {},
  computeQueueProgress: { ...IDLE_COMPUTE_PROGRESS },
  aiConfig: null,
  capabilities: null,
  kbSqliteStats: null,
  runtimePlatform: 'web-preview',

  batchRows: [],
  batchSourceName: '',

  statusMessage: '空白工作区就绪：可新建分子开始绘制、搜索导入结构，或加载教学示范画布',

  refreshCapabilities: async () => {
    const { xtbCustomPath, obabelCustomPath } = get();
    const [caps, kbStats, geStatus, suiteStatus, rtInfo] = await Promise.all([
      getEngineCapabilities(xtbCustomPath, obabelCustomPath),
      getKbSqliteStats().catch(() => null),
      isTauriRuntime() ? getGraphEditModelStatus().catch(() => null) : Promise.resolve(null),
      getOnnxSuiteStatus().catch(() => null),
      getRuntimeInfo().catch(() => null),
    ]);
    set((s) => ({
      capabilities: caps,
      kbSqliteStats: kbStats ?? s.kbSqliteStats,
      graphEditModelStatus: geStatus ?? s.graphEditModelStatus,
      onnxSuiteStatus: suiteStatus ?? s.onnxSuiteStatus,
      runtimePlatform: rtInfo?.platform ?? s.runtimePlatform,
    }));
  },

  downloadXtbEngine: async (mirrorPrefix) => {
    set({
      isDownloadingXtb: true,
      statusMessage: '正在从 GitHub Releases 下载并解压 GFN2-xTB (v6.8.0)…',
    });
    const stopXtbp = trackDownloadProgress();
    try {
      const xtbStatus = await downloadXtbBinary(mirrorPrefix);
      stopXtbp();
      set((s) => ({
        downloadProgress: { ...s.downloadProgress, xtb: { downloaded: 0, total: 0, phase: 'done' } },
      }));
      const { xtbCustomPath, obabelCustomPath } = get();
      const caps = await getEngineCapabilities(xtbCustomPath, obabelCustomPath);
      set({
        capabilities: caps,
        isDownloadingXtb: false,
        statusMessage: xtbStatus.available
          ? `GFN2-xTB 已安装就绪（${xtbStatus.binary_path ?? 'binaries/xtb'}）`
          : xtbStatus.message,
      });
    } catch (e) {
      set({
        isDownloadingXtb: false,
        statusMessage: e instanceof Error ? e.message : '下载安装 GFN2-xTB 失败',
      });
      throw e;
    }
  },

  setXtbCustomPath: (p) => { set({ xtbCustomPath: p }); void get().persistCurrentConfig(); },
  setObabelCustomPath: (p) => { set({ obabelCustomPath: p }); void get().persistCurrentConfig(); },
  updateComputeSettings: (patch) => {
    const next = sanitizeComputeEngineSettings({ ...get().computeSettings, ...patch });
    set({ computeSettings: next });
    if (typeof patch.hardwareAccel === 'boolean') {
      void setHardwareAccel(patch.hardwareAccel)
        .then((hw) => set({ computeHardwareInfo: hw }))
        .catch(() => {});
    }
    void get().persistCurrentConfig();
  },
  toggleManualOptEngine: (engineId) => {
    const cur = get().computeSettings.manualOptEngines;
    const exists = cur.includes(engineId);
    const nextEngines = exists
      ? cur.length > 1
        ? cur.filter((id) => id !== engineId)
        : cur
      : [...cur, engineId];
    get().updateComputeSettings({ manualOptEngines: nextEngines });
  },
  refreshComputeMeta: async () => {
    const [cacheStats, hwInfo] = await Promise.all([
      getComputeCacheStats().catch(() => null),
      getComputeHardwareInfo().catch(() => null),
    ]);
    set((s) => ({
      computeCacheStats: cacheStats ?? s.computeCacheStats,
      computeHardwareInfo: hwInfo ?? s.computeHardwareInfo,
    }));
  },
  clearLocalComputeCache: async () => {
    const stats = await clearComputeCache();
    set({
      computeCacheStats: stats,
      statusMessage: '已清空本地计算缓存',
    });
  },
  cancelComputeQueue: () => {
    cancelComputeBatchInternal();
    void cancelL3Compute();
    const cur = get();
    const nextStatus = { ...cur.nodeOptStatusById };
    for (const id of cur.computeQueueProgress.activeNodeIds) {
      const node = cur.doc.nodes.find((n) => n.id === id);
      if (node) {
        const solvent = resolveEffectiveMoleculeSolvent(
          cur.computeSettings,
          cur.sandboxConditions.solvent
        );
        const fp = computeGraphChemFingerprint(
          node.graph,
          solvent,
          cur.computeSettings.defaultTheoryLevel
        );
        cancelledAutoFingerprints.set(id, fp);
        nextStatus[id] = isNodeAlreadyOptimized(node) ? 'optimized' : 'unoptimized';
      }
    }
    set({
      isXtbRunning: false,
      nodeOptStatusById: nextStatus,
      computeQueueProgress: { ...IDLE_COMPUTE_PROGRESS },
      statusMessage: '已取消后台计算',
    });
  },
  enqueueNodesForOptimization: async (nodeIds, opts) => {
    await runNodesOptimizationQueue(nodeIds, opts);
  },
  setAiConfig: (cfg) => { set({ aiConfig: cfg }); void get().persistCurrentConfig(); },

  selectNode: (nodeId) => {
    const cur = get();
    if (
      !cur.inspectedIntermediate &&
      cur.activeNodeId === nodeId &&
      cur.selectedNodeIds.length === 1 &&
      cur.selectedNodeIds[0] === nodeId
    ) {
      return;
    }
    set({
      activeNodeId: nodeId,
      inspectedIntermediate: null,
      inspectedPhoton: null,
      activeTrajectory: null,
      selectedNodeIds: nodeId ? [nodeId] : [],
      draftArrows: [],
      mechanismError: null,
      highlightedAtomIds: [],
    });
    if ((cur.activeNodeId !== nodeId || cur.inspectedIntermediate) && nodeId) {
      void get().refreshActive3D();
    }
  },
  requestCanvasFocusNode: (nodeId) => {
    if (!nodeId) return;
    get().selectNode(nodeId);
    set({ canvasFocusRequest: { nodeId, seq: Date.now() } });
  },

  inspectIntermediate: (inter) => {
    const st = get();
    const nextLayout = inter ? applyOpenWidget(st.workspaceLayout, '3d') : st.workspaceLayout;
    if (inter) persistWorkspaceLayout(nextLayout);
    set({
      inspectedIntermediate: inter,
      inspectedPhoton: null,
      activeTrajectory: null,
      ...(inter ? deriveLegacyFlagsFromLayout(nextLayout) : {}),
      highlightedAtomIds: [],
      statusMessage: inter ? `已在扩展信息中载入反应中间体「${inter.title}」` : '已退出中间体检查',
    });
    void get().refreshActive3D();
  },

  inspectPhoton: (photon) => {
    const st = get();
    const nextLayout = photon ? applyOpenWidget(st.workspaceLayout, '3d') : st.workspaceLayout;
    if (photon) persistWorkspaceLayout(nextLayout);
    set({
      inspectedPhoton: photon,
      inspectedIntermediate: null,
      activeTrajectory: null,
      ...(photon ? deriveLegacyFlagsFromLayout(nextLayout) : {}),
      highlightedAtomIds: [],
      statusMessage: photon
        ? `已在扩展信息中打开光波/光谱视图${photon.nm ? `（${photon.nm} nm）` : ''}`
        : '已退出光波/光谱视图',
    });
  },

  setSelectedNodeIds: (ids) => {
    const unique = Array.from(new Set(ids));
    const cur = get();
    const nextActive =
      unique.length > 0
        ? unique.includes(cur.activeNodeId)
          ? cur.activeNodeId
          : unique[0]
        : '';
    set({
      selectedNodeIds: unique,
      activeNodeId: nextActive,
      ...(unique.length === 0
        ? {
            inspectedIntermediate: null,
            inspectedPhoton: null,
            activeTrajectory: null,
            highlightedAtomIds: [],
          }
        : {}),
    });
    if (nextActive && nextActive !== cur.activeNodeId) {
      void get().refreshActive3D();
    }
  },

  toggleNodeSelection: (nodeId, additive = true) => {
    const cur = get();
    if (!additive) {
      get().selectNode(nodeId);
      return;
    }
    const exists = cur.selectedNodeIds.includes(nodeId);
    const next = exists
      ? cur.selectedNodeIds.filter((id) => id !== nodeId)
      : [...cur.selectedNodeIds, nodeId];
    const nextActive =
      next.length > 0
        ? next.includes(cur.activeNodeId)
          ? cur.activeNodeId
          : next[0]
        : '';
    set({
      selectedNodeIds: next,
      activeNodeId: nextActive,
      ...(next.length === 0
        ? {
            inspectedIntermediate: null,
            inspectedPhoton: null,
            activeTrajectory: null,
            highlightedAtomIds: [],
          }
        : {}),
    });
  },

  openNodeEditor: (nodeId, preserveDraftArrows = false) => {
    const target = get().doc.nodes.find((n) => n.id === nodeId);
    if (!target) return;
    activeEditorSession = createEditorSessionSnapshot(
      nodeId,
      target.graph,
      target.graph.atoms.length <= 1
    );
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
    const { editingNodeId, doc } = get();
    const session = activeEditorSession;
    activeEditorSession = null;
    set({
      editingNodeId: null,
      draftArrows: [],
      mechanismError: null,
      statusMessage: '已返回可计算无限合成画布',
    });
    // 0. 若用户在单个 2D 编辑器中绘制了多个独立中性物质（非正负电荷中和的离子盐），退出回到画布时自动拆分为独立卡片
    if (editingNodeId) {
      const target = doc.nodes.find((n) => n.id === editingNodeId);
      if (target && target.graph.atoms.length >= 2) {
        const adj = new Map<number, number[]>();
        for (const a of target.graph.atoms) adj.set(a.id, []);
        for (const b of target.graph.bonds) {
          adj.get(b.from)?.push(b.to);
          adj.get(b.to)?.push(b.from);
        }
        const visited = new Set<number>();
        const comps: Array<ChemGraph['atoms']> = [];
        for (const a of target.graph.atoms) {
          if (visited.has(a.id)) continue;
          const comp: ChemGraph['atoms'] = [];
          const stack = [a.id];
          visited.add(a.id);
          while (stack.length > 0) {
            const u = stack.pop()!;
            const found = target.graph.atoms.find((x) => x.id === u);
            if (found) comp.push(found);
            for (const v of adj.get(u) ?? []) {
              if (!visited.has(v)) {
                visited.add(v);
                stack.push(v);
              }
            }
          }
          comps.push(comp);
        }
        const compCharges = comps.map((c) => c.reduce((s, a) => s + (a.formal_charge || 0), 0));
        const isIonicSaltPair = compCharges.some((q) => q > 0) && compCharges.some((q) => q < 0);
        if (comps.length >= 2 && !isIonicSaltPair && !hasSpecialDrawingFeatures(target.graph)) {
          // 按原图 X 质心从左到右排序，保留第一个在原节点，其余拆分为独立新节点
          comps.sort((a, b) => {
            const ax = a.reduce((s, x) => s + x.pos_2d[0], 0) / a.length;
            const bx = b.reduce((s, x) => s + x.pos_2d[0], 0) / b.length;
            return ax - bx;
          });
          const buildSubGraph = (compAtoms: ChemGraph['atoms'], gid: string): ChemGraph => {
            const idMap = new Map<number, number>();
            compAtoms.forEach((a, i) => idMap.set(a.id, i + 1));
            const idSet = new Set(compAtoms.map((a) => a.id));
            const subAtoms = compAtoms.map((a) => ({
              ...a,
              id: idMap.get(a.id)!,
              pos_2d: [a.pos_2d[0], a.pos_2d[1]] as [number, number],
              pos_3d: null,
            }));
            const subBonds = target.graph.bonds
              .filter((b) => idSet.has(b.from) && idSet.has(b.to))
              .map((b, i) => ({
                ...b,
                id: i + 1,
                from: idMap.get(b.from)!,
                to: idMap.get(b.to)!,
              }));
            const base: ChemGraph = {
              id: gid,
              revision: 1,
              atoms: subAtoms,
              bonds: subBonds,
              overlays: {
                partial_charges: subAtoms.map(() => 0),
                charge_source: 'GasteigerL1',
                fukui_nucleophilic: null,
                fukui_electrophilic: null,
                hbd_atoms: [],
                hba_atoms: [],
                diagnostics: [],
              },
              sdf_3d: null,
            };
            sanitizeInvalidStereoBonds(base);
            return analyzeGraphLocal(base, true).graph;
          };

          const nowTs = Date.now();
          const firstGraph = buildSubGraph(comps[0], target.graph.id);
          firstGraph.revision = target.graph.revision + 1;
          const firstFormula = computeSummary(firstGraph).formula || '未命名分子';
          const newNodes: CanvasNode[] = comps.slice(1).map((comp, idx) => {
            const nid = `node-split-${nowTs}-${idx + 1}`;
            const g = buildSubGraph(comp, nid);
            const f = computeSummary(g).formula || `物质 ${idx + 2}`;
            return {
              ...target,
              id: nid,
              title: f,
              iupac_en: undefined,
              common_name: undefined,
              inchikey: undefined,
              x: Math.round(target.x + (idx + 1) * 260),
              y: target.y,
              graph: g,
            };
          });
          const splitNodeIds = [target.id, ...newNodes.map((n) => n.id)];
          set((s) => ({
            undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
            redoStack: [],
            doc: {
              ...s.doc,
              nodes: [
                ...s.doc.nodes.map((n) =>
                  n.id === target.id
                    ? {
                        ...n,
                        title: firstFormula,
                        iupac_en: undefined,
                        common_name: undefined,
                        inchikey: undefined,
                        graph: firstGraph,
                      }
                    : n
                ),
                ...newNodes,
              ],
            },
            selectedNodeIds: splitNodeIds,
            statusMessage: `已自动将 ${comps.length} 个独立物质拆分为画布卡片（可 Ctrl+Z 撤销）`,
          }));

          // 逐一异步规整 2D 构型 + 命名
          const splitPairs: Array<{ id: string; graph: ChemGraph; formula: string }> = [
            { id: target.id, graph: firstGraph, formula: firstFormula },
            ...newNodes.map((n) => ({ id: n.id, graph: n.graph, formula: n.title })),
          ];
          for (const item of splitPairs) {
            scheduleNodeNameEnrichment(item.id, item.formula, item.graph, set, true);
            if (item.graph.atoms.length >= 3 && item.graph.bonds.length >= 2) {
              void clean2DGraphWorker(item.graph)
                .then((cleaned) => {
                  set((s) => ({
                    doc: {
                      ...s.doc,
                      nodes: s.doc.nodes.map((n) => {
                        if (n.id !== item.id) return n;
                        const nextG = cloneGraph(n.graph);
                        nextG.atoms.forEach((a) => {
                          if (cleaned[a.id]) a.pos_2d = cleaned[a.id];
                        });
                        applyCageLayoutToGraph(nextG);
                        nextG.revision += 1;
                        return { ...n, graph: nextG };
                      }),
                    },
                  }));
                })
                .catch(() => undefined);
            }
          }
          return;
        }
      }
    }

    // 按编辑意图（纯手绘强制规整 / 非手绘局部碰撞与环拓扑智能判定）+ Kabsch 2D 刚体对齐 + 保手性规整
    if (editingNodeId) {
      const target = doc.nodes.find((n) => n.id === editingNodeId);
      if (target && target.graph.atoms.length >= 3 && target.graph.bonds.length >= 2) {
        const decision = evaluateEditorExitLayoutDecision(
          session && session.nodeId === editingNodeId ? session : null,
          target.graph
        );
        if (decision.shouldRelayout) {
          const targetId = editingNodeId;
          const snapRev = target.graph.revision;
          const refGraph = cloneGraph(target.graph);
          sanitizeInvalidStereoBonds(refGraph);
          const hasChiralStereo = refGraph.bonds.some(
            (b) => b.stereo === 'Wedge' || b.stereo === 'Dash'
          );
          const origFormula = computeSummary(refGraph).formula;
          const regularizeTask = async () => {
            if (hasChiralStereo) {
              try {
                const smi = await graphToSmilesWorker(refGraph);
                if (smi && smi.trim()) {
                  const mol2d = await smilesTo2DMolfileWorker(smi);
                  const [, parsed] = await parseMolfileV2000(mol2d, refGraph.id);
                  if (parsed.atoms.length > 0) {
                    const analyzed = analyzeGraphLocal(parsed, true).graph;
                    if (computeSummary(analyzed).formula === origFormula) {
                      set((s) => ({
                        doc: {
                          ...s.doc,
                          nodes: s.doc.nodes.map((n) => {
                            if (n.id !== targetId || n.graph.revision !== snapRev) return n;
                            const nextG = cloneGraph(analyzed);
                            nextG.id = n.graph.id;
                            nextG.revision = n.graph.revision + 1;
                            const cageApplied = applyCageLayoutToGraph(nextG);
                            if (decision.useKabschAnchor && !cageApplied) {
                              alignGraph2DKabsch(nextG, refGraph);
                            }
                            return { ...n, graph: nextG };
                          }),
                        },
                      }));
                      return;
                    }
                  }
                }
              } catch {
                // 回退至 clean2DGraphWorker
              }
            }
            const cleaned = await clean2DGraphWorker(refGraph);
            set((s) => ({
              doc: {
                ...s.doc,
                nodes: s.doc.nodes.map((n) => {
                  if (n.id !== targetId || n.graph.revision !== snapRev) return n;
                  const nextG = cloneGraph(n.graph);
                  sanitizeInvalidStereoBonds(nextG);
                  nextG.atoms.forEach((a) => {
                    if (cleaned[a.id]) a.pos_2d = cleaned[a.id];
                  });
                  const cageApplied = applyCageLayoutToGraph(nextG);
                  if (decision.useKabschAnchor && !cageApplied) {
                    alignGraph2DKabsch(nextG, refGraph);
                  }
                  nextG.revision += 1;
                  return { ...n, graph: nextG };
                }),
              },
            }));
          };
          void regularizeTask().catch(() => {
            // 忽略后台 2D 规整异常
          });
        }
      }
    }
  },

  moveNode: (nodeId, x, y) => {
    set((s) => ({
      doc: {
        ...s.doc,
        nodes: s.doc.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
      },
    }));
  },

  moveNodesBatch: (moves) => {
    const moveMap = new Map(moves.map((m) => [m.nodeId, m]));
    set((s) => ({
      doc: {
        ...s.doc,
        nodes: s.doc.nodes.map((n) => {
          const mv = moveMap.get(n.id);
          return mv ? { ...n, x: mv.x, y: mv.y } : n;
        }),
      },
    }));
  },

  duplicateNodes: (nodeIds) => {
    const { doc, undoStack } = get();
    const idSet = new Set(nodeIds);
    const targets = doc.nodes.filter((n) => idSet.has(n.id));
    if (targets.length === 0) return;
    const nextUndo = [...undoStack.slice(-(get().undoLimit - 1)), doc];
    const now = Date.now();
    const clones: CanvasNode[] = targets.map((n, idx) => {
      const nid = `node-${now}-${idx}`;
      const g = cloneGraph(n.graph);
      g.id = nid;
      const wasSpecialRole = n.node_role === 'solvent_conflict' || n.node_role === 'ephemeral_catalyst';
      const cleanTitle = wasSpecialRole
        ? n.title.replace(/（溶剂）|\(溶剂\)|（催化剂）|\(催化剂\)/g, '').trim()
        : n.title;
      return {
        ...n,
        id: nid,
        title: cleanTitle,
        x: n.x + 36,
        y: n.y + 36,
        graph: g,
        // 类型与生命周期正常化：复制非标准卡片时自动转为常规反应物卡片（核素/亚原子粒子保持核反应着色）
        node_role: 'normal',
        kind: undefined,
        intermediate_of_edge_id: undefined,
        solvent_conflict_meta: undefined,
      };
    });
    const cloneIds = clones.map((c) => c.id);
    set({
      doc: { ...doc, nodes: [...doc.nodes, ...clones] },
      undoStack: nextUndo,
      redoStack: [],
      selectedNodeIds: cloneIds,
      activeNodeId: cloneIds[0] ?? get().activeNodeId,
      statusMessage: `已复制 ${clones.length} 个分子卡片（已自动转为常规反应物）`,
    });
  },

  normalizeNodeRole: (nodeId) => {
    get().normalizeNodeRolesBatch([nodeId]);
  },

  normalizeNodeRolesBatch: (nodeIds) => {
    const { doc, undoStack } = get();
    const idSet = new Set(nodeIds);
    const catalystNodeIdSet = new Set<string>();
    for (const e of doc.edges) {
      for (const c of e.catalysts ?? []) {
        catalystNodeIdSet.add(c.node_id);
      }
    }
    const isMarkedNode = (n: (typeof doc.nodes)[number]) =>
      // 核素 / 亚原子粒子卡片不是「待清除标记」的异常卡：它们保持核反应红，不提供转蓝入口
      !isPureNuclideOrParticleGraph(n.graph) &&
      Boolean(
        (n.node_role && n.node_role !== 'normal') ||
          catalystNodeIdSet.has(n.id) ||
          n.kind === 'intermediate' ||
          n.kind === 'transition_state'
      );
    const targets = doc.nodes.filter((n) => idSet.has(n.id) && isMarkedNode(n));
    if (targets.length === 0) return;
    const nextUndo = [...undoStack.slice(-(get().undoLimit - 1)), doc];
    const cleanTitleOf = (t: string) => t.replace(/（溶剂）|\(溶剂\)|（催化剂）|\(催化剂\)/g, '').trim();
    const nextNodes = doc.nodes.map((n) =>
      idSet.has(n.id) && isMarkedNode(n)
        ? {
            ...n,
            title: cleanTitleOf(n.title),
            node_role: 'normal' as const,
            kind: undefined,
            intermediate_of_edge_id: undefined,
            solvent_conflict_meta: undefined,
          }
        : n
    );
    const nextEdges = doc.edges.map((e) => {
      if (!e.catalysts || e.catalysts.length === 0) return e;
      const filtered = e.catalysts.filter((c) => !idSet.has(c.node_id));
      return filtered.length === e.catalysts.length ? e : { ...e, catalysts: filtered };
    });
    set({
      doc: { ...doc, nodes: nextNodes, edges: nextEdges },
      undoStack: nextUndo,
      redoStack: [],
      statusMessage:
        targets.length === 1
          ? `已清除「${cleanTitleOf(targets[0].title)}」的特殊标记，转为常规反应物卡片`
          : `已批量清除 ${targets.length} 张卡片的特殊标记，转为常规反应物卡片`,
    });
  },

  switchEdgeToRecommendedOrNeatSolvent: async (edgeId) => {
    const { doc } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge) return { matched: false };
    const conflictNode = edge.reactants
      .map((r) => doc.nodes.find((n) => n.id === r.node_id))
      .find((n) => n?.node_role === 'solvent_conflict');
    const rec = conflictNode?.solvent_conflict_meta?.recommendedSolvent?.trim();
    const targetSolvent = (rec || 'none') as SandboxReactionConditions['solvent'];
    get().setSandboxConditions({ solvent: targetSolvent });
    return get().reDeduceReactionEdgeInPlace(edgeId, { solvent: targetSolvent });
  },

  reDeduceReactionEdgeInPlace: async (edgeId, overrideConditions) => {
    const { doc, undoStack, sandboxConditions } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge) return { matched: false };
    const mergedCond: SandboxReactionConditions = {
      ...sandboxConditions,
      ...(overrideConditions || {}),
    };
    // 保留该反应的真实反应物（若切换了安全溶剂，排除旧的临时溶剂冲突节点）
    const reactantIds = edge.reactants
      .map((r) => r.node_id)
      .filter((id) => {
        const nd = doc.nodes.find((n) => n.id === id);
        if (!nd) return false;
        if (nd.node_role === 'solvent_conflict' && nd.solvent_conflict_meta?.solvent !== mergedCond.solvent) {
          return false;
        }
        return true;
      });
    if (reactantIds.length === 0) return { matched: false };

    // 找出仅属于该反应边的独占产物节点与临时溶剂冲突节点，直接原地替换
    const otherEdges = doc.edges.filter((e) => e.id !== edgeId);
    const usedElsewhere = new Set<string>();
    for (const oe of otherEdges) {
      for (const r of oe.reactants) usedElsewhere.add(r.node_id);
      for (const p of oe.products) usedElsewhere.add(p.node_id);
      for (const c of oe.catalysts ?? []) usedElsewhere.add(c.node_id);
    }
    const removeNodeIds = new Set<string>();
    for (const p of edge.products) {
      if (!usedElsewhere.has(p.node_id) && !reactantIds.includes(p.node_id)) {
        removeNodeIds.add(p.node_id);
      }
    }
    for (const r of edge.reactants) {
      const nd = doc.nodes.find((n) => n.id === r.node_id);
      if (nd?.node_role === 'solvent_conflict' && !reactantIds.includes(r.node_id) && !usedElsewhere.has(r.node_id)) {
        removeNodeIds.add(r.node_id);
      }
    }

    const nextUndo = [...undoStack.slice(-(get().undoLimit - 1)), doc];
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: doc.nodes.filter((n) => !removeNodeIds.has(n.id)),
      edges: otherEdges,
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    set({
      doc: recomputed,
      undoStack: nextUndo,
      redoStack: [],
      selectedNodeIds: reactantIds,
      activeNodeId: reactantIds[0] ?? get().activeNodeId,
    });
    return get().deduceSandboxReactionOnCanvas(reactantIds, mergedCond);
  },

  deleteNodesBatch: async (nodeIds) => {
    const { doc, undoStack, activeNodeId, editingNodeId } = get();
    const idSet = new Set(nodeIds);
    if (idSet.size === 0) return;
    const nextUndo = [...undoStack.slice(-(get().undoLimit - 1)), doc];
    const removedMap = new Map(doc.nodes.filter((n) => idSet.has(n.id)).map((n) => [n.id, n]));
    const remainingNodes = doc.nodes.filter((n) => !idSet.has(n.id));
    let removedReactantEdges = 0;
    let removedProductEdges = 0;
    const rawRemainingEdges = doc.edges
      .map((e) => {
        const removedR = e.reactants
          .filter((r) => idSet.has(r.node_id))
          .map((r) => {
            const nd = removedMap.get(r.node_id);
            return nd ? snapshotMissingSpecies(nd, r.coeff) : null;
          })
          .filter((x): x is MissingSpeciesSnapshot => Boolean(x));
        const removedP = e.products
          .filter((p) => idSet.has(p.node_id))
          .map((p) => {
            const nd = removedMap.get(p.node_id);
            return nd ? snapshotMissingSpecies(nd, p.coeff) : null;
          })
          .filter((x): x is MissingSpeciesSnapshot => Boolean(x));
        const nextR = e.reactants.filter((r) => !idSet.has(r.node_id));
        const nextP = e.products.filter((p) => !idSet.has(p.node_id));
        const touched = nextR.length !== e.reactants.length || nextP.length !== e.products.length;
        if (removedR.length > 0 && nextR.length > 0 && nextP.length > 0) removedReactantEdges += 1;
        if (removedP.length > 0 && nextR.length > 0 && nextP.length > 0) removedProductEdges += 1;
        const mergedMissingR = mergeMissingSnapshots(e.missing_reactants, removedR);
        const mergedMissingP = mergeMissingSnapshots(e.missing_products, removedP);
        const warningText =
          mergedMissingR && mergedMissingR.length > 0
            ? `反应物不全：缺少「${mergedMissingR.map((m) => m.title).join('、')}」，点击补齐`
            : mergedMissingP && mergedMissingP.length > 0
              ? `产物不全：缺少「${mergedMissingP.map((m) => m.title).join('、')}」，点击重算可补齐`
              : e.stoich_warning;
        return {
          ...e,
          reactants: nextR.map((r, i) => ({ ...r, is_limiting: nextR.some((x) => x.is_limiting) ? r.is_limiting : i === 0 })),
          products: nextP,
          ...(touched
            ? {
                stoich_dirty: true,
                missing_reactants: mergedMissingR,
                missing_products: mergedMissingP,
                stoich_warning: warningText,
              }
            : {}),
        };
      })
      .filter((e) => e.reactants.length > 0 && e.products.length > 0);
    const touchedIds = rawRemainingEdges.filter((e) => e.stoich_dirty).map((e) => e.id);
    const remainingEdges = propagateDirtyEdgesDownstream(rawRemainingEdges, [], touchedIds);
    const recomputed = await recomputeCanvasDag({
      ...doc,
      nodes: remainingNodes,
      edges: remainingEdges,
    });
    const nextActive = idSet.has(activeNodeId) ? recomputed.nodes[0]?.id ?? '' : activeNodeId;
    const deleteHint =
      removedReactantEdges > 0
        ? `已删除 ${idSet.size} 个分子节点（关联反应已标虚线：反应物不全，可点击箭头一键补齐）`
        : removedProductEdges > 0
          ? `已删除 ${idSet.size} 个分子节点（关联反应已标虚线：产物不全，可点击重算补齐）`
          : `已删除 ${idSet.size} 个分子节点`;
    set({
      doc: recomputed,
      undoStack: nextUndo,
      redoStack: [],
      activeNodeId: nextActive,
      selectedNodeIds: nextActive ? [nextActive] : [],
      editingNodeId: editingNodeId && idSet.has(editingNodeId) ? null : editingNodeId,
      statusMessage: deleteHint,
    });
    if (nextActive && nextActive !== activeNodeId) {
      void get().refreshActive3D();
    }
  },

  renameNode: (nodeId, title) => {
    const clean = title.trim();
    if (!clean) return;
    set((s) => ({
      doc: { ...s.doc, nodes: s.doc.nodes.map((n) => (n.id === nodeId ? { ...n, title: clean } : n)) },
      statusMessage: `已更新名称并记住俗名「${clean}」`,
    }));
  },

  editorViewMode: '2d',
  setEditorViewMode: (mode) =>
    set({
      editorViewMode: mode,
      statusMessage:
        mode === '3d'
          ? '已进入 3D 立体分子构筑视图（左侧选元素 · 右键旋转 · 拖动/移动与画布一致）'
          : '已进入共享 2D 分子编辑器（支持 30° 吸附绘键与协同弯箭头推演）',
    }),

  projectName: (() => {
    try {
      return window.localStorage.getItem('carbene.projectName.v1')?.trim() || '未命名项目';
    } catch {
      return '未命名项目';
    }
  })(),

  setProjectName: (name) => {
    const clean = name.trim() || '未命名项目';
    try {
      window.localStorage.setItem('carbene.projectName.v1', clean);
    } catch {}
    set({ projectName: clean, statusMessage: `项目已重命名为「${clean}」` });
  },

  newProject: (name) => {
    const nextName = name?.trim() || `新项目 ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const fresh = buildEmptyCanvasDoc();
    fresh.title = get().locale === 'en' ? 'Canvas 1' : '画布 1';
    const freshTab: WorkspaceTabItem = {
      id: `tab-${Date.now()}`,
      title: fresh.title,
      doc: fresh,
      activeNodeId: '',
      editingNodeId: null,
      undoStack: [],
      redoStack: [],
      viewport: { panX: 30, panY: 20, zoom: 0.95 },
    };
    try {
      window.localStorage.setItem('carbene.projectName.v1', nextName);
    } catch {}
    savePersistedWorkspaceTabs([freshTab], freshTab.id, fresh, '');
    set({
      projectName: nextName,
      tabs: [freshTab],
      activeTabId: freshTab.id,
      doc: fresh,
      activeNodeId: '',
      selectedNodeIds: [],
      editingNodeId: null,
      editorViewMode: '2d',
      undoStack: [],
      redoStack: [],
      lastSandboxReport: null,
      statusMessage: `已新建项目「${nextName}」`,
    });
  },

  saveProjectBundle: async () => {
    const s = get();
    const syncedTabs = s.tabs.map((t) =>
      t.id === s.activeTabId
        ? {
            ...t,
            title: s.doc.title || t.title,
            doc: s.doc,
            activeNodeId: s.activeNodeId,
            editingNodeId: s.editingNodeId,
          }
        : t
    );
    const bundle = {
      format: 'carbene-project-v1',
      version: 1,
      projectName: s.projectName || '未命名项目',
      activeTabId: s.activeTabId,
      updatedAt: new Date().toISOString(),
      canvases: syncedTabs.map((t) => ({
        id: t.id,
        title: t.doc?.title || t.title,
        activeNodeId: t.activeNodeId,
        viewport: t.viewport,
        doc: t.doc,
      })),
    };
    const safeName = (s.projectName || 'carbene_project').replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'carbene_project';
    const savedPath = await saveTextFile(
      `${safeName}.cproj`,
      'Carbene 完整项目 (.cproj)',
      ['cproj', 'json'],
      JSON.stringify(bundle, null, 2)
    );
    if (savedPath) {
      const base = savedPath.split(/[\\/]/).pop()?.replace(/\.(cproj|json)$/i, '').trim();
      if (base) {
        try { window.localStorage.setItem('carbene.projectName.v1', base); } catch {}
      }
      set({
        projectName: base || s.projectName,
        tabs: syncedTabs,
        statusMessage: `已保存完整项目「${base || s.projectName}」（含 ${syncedTabs.length} 个画布及全部草稿笔记）`,
      });
      get().flashStatusLight('success', '项目已保存');
    }
  },

  addBlankNode: (x, y, title, openIn3D = false) => {
    const { doc, tabs, activeTabId } = get();
    const activeViewport = tabs.find((t) => t.id === activeTabId)?.viewport;
    const id = `node-${Date.now()}`;
    const freePos =
      x === undefined || y === undefined ? findFreeCanvasPosition(doc.nodes, doc.edges, activeViewport) : null;
    const offsetX = x ?? freePos!.x;
    const offsetY = y ?? freePos!.y;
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
    activeEditorSession = createEditorSessionSnapshot(id, newNode.graph, true);
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: { ...s.doc, nodes: [...s.doc.nodes, newNode] },
      activeNodeId: id,
      editingNodeId: id,
      editorViewMode: openIn3D ? '3d' : '2d',
      statusMessage: openIn3D
        ? `已新建立体分子节点「${newNode.title}」（进入 3D 构筑视图）`
        : `已新建分子节点「${newNode.title}」`,
    }));
  },

  addPresetSubstanceNode: async (opts) => {
    const { doc, tabs, activeTabId } = get();
    const activeViewport = tabs.find((t) => t.id === activeTabId)?.viewport;
    const id = `node-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const sysPreset = generateSystematicNameOffline(opts.graph);
    const freePos = findFreeCanvasPosition(doc.nodes, doc.edges, activeViewport);
    const newNode: CanvasNode = {
      id,
      title: opts.title,
      x: freePos.x,
      y: freePos.y,
      graph: { ...opts.graph, id },
      notes: opts.notes || '',
      kind: opts.kind,
      spin_label: opts.spinLabel,
      iupac_en: sysPreset.nameEn && sysPreset.nameEn !== 'Empty' ? sysPreset.nameEn : undefined,
    };
    const needFocusPreset = (() => {
      if (!activeViewport) return true;
      const vw = activeViewport.viewW || (typeof window !== 'undefined' ? Math.max(480, window.innerWidth - 360) : 960);
      const vh = activeViewport.viewH || (typeof window !== 'undefined' ? Math.max(360, window.innerHeight - 130) : 640);
      const sx = freePos.x * activeViewport.zoom + activeViewport.panX;
      const sy = freePos.y * activeViewport.zoom + activeViewport.panY;
      return sx < 16 || sy < 16 || sx + 280 * activeViewport.zoom > vw - 16 || sy + 244 * activeViewport.zoom > vh - 16;
    })();
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: { ...s.doc, nodes: [...s.doc.nodes, newNode] },
      activeNodeId: id,
      ...(needFocusPreset ? { canvasFocusRequest: { nodeId: id, seq: Date.now() } } : {}),
      statusMessage: `已添加物质「${opts.title}」（${computeSummary(newNode.graph).formula}）`,
    }));
    void get().refreshActive3D();
  },

  loadTeachingCanvas: (variant = 'carbene') => {
    const teachingDoc =
      variant === 'alkene' ? buildTeachingRouteDoc() : buildCarbeneTeachingRouteDoc();
    set((s) => ({
      undoStack: s.doc.nodes.length > 0 ? [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc] : s.undoStack,
      redoStack: [],
      doc: teachingDoc,
      activeNodeId: teachingDoc.nodes[0]?.id ?? '',
      editingNodeId: null,
      draftArrows: [],
      mechanismError: null,
      highlightedAtomIds: [],
      statusMessage:
        variant === 'alkene'
          ? '已加载示例路线：1-溴丁烷 → 1-丁烯 → 1,2-环氧丁烷'
          : '已加载 Carbene 旗舰教学关：单线态 :CCl₂（2e 协同）vs 三线态 :CH₂（1e 自由基 Skell 对照），点击箭头「机理 ▾」查看分步图谱',
    }));
    void get().refreshActive3D();
  },

  autoLayoutCanvas: () => {
    const { doc, expandedIntermediateShifts } = get();
    const expandedEdgeHeights: Record<string, number> = {};
    const resetExpanded: Record<string, { shifts: Array<{ nodeId: string; dx: number; dy: number }>; intCount?: number }> = {};
    for (const [edgeId, info] of Object.entries(expandedIntermediateShifts)) {
      const cnt = info.intCount ?? 1;
      expandedEdgeHeights[edgeId] = cnt >= 2 ? 234 : 106;
      resetExpanded[edgeId] = { shifts: [], intCount: cnt };
    }
    const splitDoc = splitSharedReactantsInDocument(doc);
    const layout = computeReactionCanvasLayout(splitDoc, { expandedEdgeHeights });
    const nextNodes = splitDoc.nodes.map((n) => {
      const p = layout.positions[n.id];
      return p ? { ...n, x: p.x, y: p.y } : n;
    });
    const finalDoc = syncReagentSourceStoichiometry({
      ...splitDoc,
      nodes: nextNodes,
    });
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: finalDoc,
      expandedIntermediateShifts: resetExpanded,
      statusMessage: '已按反应步骤、催化剂与中间体自动排版画布',
    }));
    return layout;
  },

  deleteReactionEdges: async (edgeIds) => {
    const idSet = new Set(edgeIds.filter(Boolean));
    if (idSet.size === 0) return;
    const { doc, edgeSandboxReports, edgeThermoById, lastSandboxReport } = get();
    const removedCount = doc.edges.filter((e) => idSet.has(e.id)).length;
    if (removedCount === 0) return;
    const nextDoc: CanvasDocument = {
      ...doc,
      edges: doc.edges.filter((e) => !idSet.has(e.id)),
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    const nextReports = { ...edgeSandboxReports };
    const nextThermo = { ...edgeThermoById };
    for (const id of idSet) {
      delete nextReports[id];
      delete nextThermo[id];
    }
    const shouldClearReport =
      lastSandboxReport?.edgeIds?.some((id) => idSet.has(id)) ?? false;
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      edgeSandboxReports: nextReports,
      edgeThermoById: nextThermo,
      ...(shouldClearReport ? { lastSandboxReport: null, sandboxReportOpen: false } : {}),
      statusMessage: `已移除 ${removedCount} 条反应箭头（保留物质卡片，可 Ctrl+Z 撤销）`,
    }));
  },

  refreshAllCanvasCards: async () => {
    const { doc, heatmapMode } = get();
    if (doc.nodes.length === 0) {
      set({ statusMessage: '当前画布为空，无需刷新' });
      return;
    }

    const nodesToEnrichOnline: Array<{ id: string; title: string; graph: ChemGraph }> = [];
    const refreshedNodes: CanvasNode[] = await Promise.all(
      doc.nodes.map(async (node) => {
        const nextRev = (node.graph.revision ?? 1) + 1;
        if (node.graph.atoms.length === 0) {
          return {
            ...node,
            spin_label: sanitizeNodeSpinLabel(node.spin_label),
          };
        }

        // 清理该卡片的旧优化/福井缓存，确保全面刷新后不复用过时数据
        optimizedFingerprints.delete(node.id);
        fukuiAttemptedFingerprints.delete(node.id);
        cancelledAutoFingerprints.delete(node.id);

        const isNuclearParticleNode = node.graph.atoms.some((a) => a.atomic_num <= 0);
        const hasIsotopeLabel = node.graph.atoms.some((a) => a.isotope != null && a.isotope > 0);
        const isPureNuclideOrParticle =
          isNuclearParticleNode ||
          (node.graph.atoms.length === 1 && hasIsotopeLabel);

        const origFormula = computeSummary(node.graph).formula;
        const hasSpecialDrawingFeatures =
          isNuclearParticleNode ||
          hasIsotopeLabel ||
          node.graph.atoms.some((a) => Boolean(a.superatom_label) || Boolean(a.r_group_label)) ||
          node.graph.bonds.some(
            (b) =>
              b.bond_style === 'Dashed' ||
              b.bond_style === 'Dative' ||
              Boolean(b.query_type)
          ) ||
          hasSpecialCoordinationLayer(node.graph);

        let rebuiltGraph: ChemGraph | null = null;
        if (!hasSpecialDrawingFeatures) {
          try {
            const smi = await graphToSmilesWorker(node.graph);
            if (smi && smi.trim()) {
              const mol2d = await smilesTo2DMolfileWorker(smi);
              const [, parsed] = await parseMolfileV2000(mol2d, node.graph.id);
              if (parsed.atoms.length > 0) {
                const analyzed = analyzeGraphLocal(parsed, true).graph;
                // 严格化学式守恒校验，防止特殊配合物/自由基在 SMILES 往返中丢失原子或改变组成
                if (computeSummary(analyzed).formula === origFormula) {
                  rebuiltGraph = analyzed;
                }
              }
            }
          } catch {
            // 回退至局部重算
          }
        }

        let analyzedGraph: ChemGraph;
        if (rebuiltGraph) {
          analyzedGraph = rebuiltGraph;
        } else {
          const cloned = cloneGraph(node.graph);
          try {
            analyzedGraph = analyzeGraphLocal(cloned, false).graph;
          } catch {
            analyzedGraph = cloned;
          }
          if (!hasSpecialDrawingFeatures && analyzedGraph.atoms.length >= 2) {
            try {
              const cleaned = await clean2DGraphWorker(analyzedGraph);
              analyzedGraph.atoms.forEach((a) => {
                if (cleaned[a.id]) a.pos_2d = cleaned[a.id];
              });
            } catch {
              // 保留当前 2D 坐标
            }
          }
        }
        analyzedGraph.id = node.graph.id;
        analyzedGraph.revision = nextRev;
        analyzedGraph.sdf_3d = undefined;
        analyzedGraph.overlays = {
          ...analyzedGraph.overlays,
          fukui_nucleophilic: null,
          fukui_electrophilic: null,
        };
        applyCageLayoutToGraph(analyzedGraph);

        if (isPureNuclideOrParticle) {
          analyzedGraph.atoms = analyzedGraph.atoms.map((a) => {
            if (a.atomic_num <= 0) {
              const pInfo = resolveSubatomicParticleInfo(a, a.formal_charge, node.title);
              return {
                ...a,
                formal_charge: pInfo.formalCharge,
                implicit_h: 0,
                lone_pairs: 0,
                radical_electrons: 0,
                r_group_label: pInfo.symbol,
              };
            }
            return {
              ...a,
              implicit_h: 0,
              lone_pairs: 0,
              radical_electrons: 0,
            };
          });
          analyzedGraph.overlays = {
            ...analyzedGraph.overlays,
            diagnostics: [],
            hbd_atoms: [],
            hba_atoms: [],
            partial_charges: analyzedGraph.atoms.map(() => 0),
          };
          let repairedTitle = node.title;
          let repairedEn = node.iupac_en;
          if (isNuclearParticleNode && analyzedGraph.atoms.length === 1) {
            const pInfo = resolveSubatomicParticleInfo(analyzedGraph.atoms[0], analyzedGraph.atoms[0].formal_charge, node.title);
            repairedTitle = pInfo.nameZh;
            repairedEn = pInfo.nameEn;
          } else if (analyzedGraph.atoms.length === 1 && hasIsotopeLabel) {
            const a0 = analyzedGraph.atoms[0];
            repairedTitle = formatNuclideLabel(a0.atomic_num, a0.isotope!);
            repairedEn = getNuclideEnglishName(a0.atomic_num, a0.isotope!);
          }
          return {
            ...node,
            title: repairedTitle,
            iupac_en: repairedEn,
            spin_label: sanitizeNodeSpinLabel(node.spin_label),
            graph: analyzedGraph,
          };
        }

        // 全面刷新标题与规范命名（常用名优先，其次系统命名；自动纠正 CAS 号、裸 SMILES/分子式或占位标题）
        const baseTitle = stripFormulaSuffixFromTitle(node.title) || node.title;
        const isGenericOrRegistry =
          isDatabaseRegistryId(baseTitle) ||
          looksLikeRawSmilesOrFormula(baseTitle) ||
          !baseTitle.trim() ||
          /^(?:未命名|新分子|未知|产物|副产物|推荐产物|预测产物|预测碎片|推演产物)/.test(
            baseTitle.trim()
          ) ||
          /(?:前体|砌块|底物|可溶盐副产物|主产物|副产物|环加成产物|加成产物|取代产物|消除产物|氧化产物|还原产物|水解产物|缩合产物|偶联产物|脱羧产物|重排产物|热解产物|分解产物|产物)$/.test(
            baseTitle.trim()
          );
        const hasZhTitle = /[\u4e00-\u9fff]/.test(baseTitle) && !isGenericOrRegistry;
        let nextTitle = isGenericOrRegistry ? origFormula : baseTitle;
        if (!hasZhTitle && baseTitle.trim() && !isGenericOrRegistry) {
          const translatedBase = translateIupacEnToZh(baseTitle);
          if (/[\u4e00-\u9fff]/.test(translatedBase)) {
            nextTitle = translatedBase;
          }
        }
        let nextIupacEn = node.iupac_en;
        let nextCommon = node.common_name;
        let nextInchiKey = node.inchikey;
        let offlineSource: string | undefined;

        try {
          const sysOffline = generateSystematicNameOffline(analyzedGraph);
          if (
            sysOffline.nameEn &&
            sysOffline.nameEn !== 'Empty' &&
            sysOffline.nameEn !== 'inorganic species' &&
            sysOffline.nameEn !== origFormula
          ) {
            nextIupacEn = sysOffline.nameEn;
          }
          if (
            (isGenericOrRegistry || !/[\u4e00-\u9fff]/.test(nextTitle)) &&
            sysOffline.nameZh &&
            /[\u4e00-\u9fff]/.test(sysOffline.nameZh)
          ) {
            nextTitle = sysOffline.nameZh;
          }

          const offlineHit = await resolveStructureName(analyzedGraph, { allowOnline: false });
          offlineSource = offlineHit.source;
          const hitValid =
            Boolean(offlineHit.nameZh) &&
            offlineHit.nameEn !== 'inorganic species' &&
            offlineHit.nameEn !== 'Empty' &&
            !isDatabaseRegistryId(offlineHit.nameZh);
          if (
            hitValid &&
            (offlineHit.source === 'user-override' ||
              offlineHit.source === 'kb-tier0' ||
              offlineHit.source === 'kb-sqlite' ||
              isGenericOrRegistry ||
              !hasZhTitle)
          ) {
            nextTitle = offlineHit.nameZh;
          }
          if (
            offlineHit.nameEn &&
            offlineHit.nameEn !== 'Empty' &&
            offlineHit.nameEn !== 'inorganic species' &&
            offlineHit.nameEn !== origFormula
          ) {
            nextIupacEn = offlineHit.nameEn;
          }
          nextCommon =
            formatDistinctCommonName(
              offlineHit.commonNameZh || offlineHit.commonNameEn,
              nextTitle,
              nextIupacEn
            ) || formatDistinctCommonName(node.common_name, nextTitle, nextIupacEn);
          nextInchiKey = offlineHit.inchikey || node.inchikey;
        } catch {
          // 保留回退标题
        }

        const stillNeedsOnline =
          isDatabaseRegistryId(nextTitle) ||
          looksLikeRawSmilesOrFormula(nextTitle) ||
          !/[\u4e00-\u9fff]/.test(nextTitle) ||
          (offlineSource !== 'user-override' &&
            offlineSource !== 'kb-tier0' &&
            offlineSource !== 'kb-sqlite');
        if (stillNeedsOnline) {
          nodesToEnrichOnline.push({ id: node.id, title: nextTitle, graph: analyzedGraph });
        }

        const cleanSpin = sanitizeNodeSpinLabel(node.spin_label);
        return {
          ...node,
          title: nextTitle,
          iupac_en: nextIupacEn,
          common_name: nextCommon,
          inchikey: nextInchiKey,
          spin_label: cleanSpin,
          graph: analyzedGraph,
        };
      })
    );

    // 清理画布上因重复推演残留的完全相同沙盒反应组（按连通分量去重，保留最新一组）
    const nodeById = new Map(refreshedNodes.map((n) => [n.id, n]));
    const isSbEdge = (e: ReactionEdge) =>
      e.id.startsWith('sb-edge-') || e.id.startsWith('sb-casc-edge-');
    const isSbNodeId = (id: string) =>
      id.startsWith('sb-node-') || id.startsWith('sb-casc-');
    const sbEdges = doc.edges.filter(isSbEdge);
    const visitedSb = new Set<string>();
    const dupDropEdgeIds = new Set<string>();
    const dupDropNodeIds = new Set<string>();
    const components: Array<{
      edges: ReactionEdge[];
      genNodeIds: Set<string>;
      signature: string;
    }> = [];

    for (const seed of sbEdges) {
      if (visitedSb.has(seed.id)) continue;
      const compEdges: ReactionEdge[] = [];
      const genNodeIds = new Set<string>();
      const queue: ReactionEdge[] = [seed];
      visitedSb.add(seed.id);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        compEdges.push(cur);
        const touchedGen = [
          ...cur.reactants.map((r) => r.node_id),
          ...cur.products.map((p) => p.node_id),
          ...(cur.catalysts ?? []).map((c) => c.node_id),
        ].filter(isSbNodeId);
        for (const gid of touchedGen) genNodeIds.add(gid);
        for (const other of sbEdges) {
          if (visitedSb.has(other.id)) continue;
          const otherIds = [
            ...other.reactants.map((r) => r.node_id),
            ...other.products.map((p) => p.node_id),
            ...(other.catalysts ?? []).map((c) => c.node_id),
          ];
          if (otherIds.some((id) => genNodeIds.has(id))) {
            visitedSb.add(other.id);
            queue.push(other);
          }
        }
      }
      const extInputs = Array.from(
        new Set(
          compEdges.flatMap((e) =>
            [...e.reactants.map((r) => r.node_id), ...(e.catalysts ?? []).map((c) => c.node_id)].filter(
              (id) => !genNodeIds.has(id)
            )
          )
        )
      ).sort();
      const edgeSigs = compEdges
        .map((e) => {
          const prodFormulas = e.products
            .map((p) => {
              const g = nodeById.get(p.node_id)?.graph;
              return g ? computeSummary(g).formula : p.node_id;
            })
            .sort()
            .join('+');
          return `${e.step_label ?? ''}:${prodFormulas}`;
        })
        .sort();
      components.push({
        edges: compEdges,
        genNodeIds,
        signature: `${extInputs.join(',')}==>${edgeSigs.join('|')}`,
      });
    }

    const seenSig = new Map<string, number>();
    for (let i = components.length - 1; i >= 0; i--) {
      const comp = components[i];
      if (seenSig.has(comp.signature)) {
        const compEdgeIdSet = new Set(comp.edges.map((e) => e.id));
        const usedExternally = doc.edges.some(
          (other) =>
            !compEdgeIdSet.has(other.id) &&
            (other.reactants.some((r) => comp.genNodeIds.has(r.node_id)) ||
              other.products.some((p) => comp.genNodeIds.has(p.node_id)) ||
              (other.catalysts ?? []).some((c) => comp.genNodeIds.has(c.node_id)))
        );
        if (!usedExternally) {
          for (const e of comp.edges) dupDropEdgeIds.add(e.id);
          for (const nid of comp.genNodeIds) dupDropNodeIds.add(nid);
        }
      } else {
        seenSig.set(comp.signature, i);
      }
    }

    const dedupNodes =
      dupDropNodeIds.size > 0
        ? refreshedNodes.filter((n) => !dupDropNodeIds.has(n.id))
        : refreshedNodes;
    const dedupEdges =
      dupDropEdgeIds.size > 0
        ? doc.edges.filter((e) => !dupDropEdgeIds.has(e.id))
        : doc.edges;

    const refreshedDoc: CanvasDocument = {
      ...doc,
      nodes: dedupNodes,
      edges: dedupEdges,
    };
    if (refreshedDoc.edges.length > 0) {
      refreshedDoc.nodes = applyAutoLayoutToNodes(refreshedDoc);
    }
    const recomputed = await recomputeCanvasDag(refreshedDoc);
    set((s) => ({
      doc: recomputed,
      expandedIntermediateShifts: {},
      lastSandboxReport: s.lastSandboxReport ? { ...s.lastSandboxReport, isStale: false } : null,
      statusMessage:
        dupDropEdgeIds.size > 0
          ? `已全面刷新全部 ${recomputed.nodes.length} 张物质卡片，并清理 ${dupDropEdgeIds.size} 条重复推演边`
          : `已全面刷新全部 ${recomputed.nodes.length} 张物质卡片并重排画布`,
    }));
    for (const item of nodesToEnrichOnline) {
      scheduleNodeNameEnrichment(item.id, item.title, item.graph, set);
    }
    void get().refreshActive3D();
    if (heatmapMode === 'fukui-nuc' || heatmapMode === 'fukui-elec') {
      get().setHeatmapMode(heatmapMode);
    } else if (get().computeSettings.autoOptimizeOnCanvasUpdate) {
      const optIds = recomputed.nodes
        .filter((n) => n.graph.atoms.length > 0)
        .map((n) => n.id);
      if (optIds.length > 0) {
        void get().enqueueNodesForOptimization(optIds, { kind: 'optimize', force: false });
      }
    }
  },

  addReactantToEdge: async (edgeId, nodeId) => {
    const { doc } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    if (edge.reactants.some((r) => r.node_id === nodeId) || edge.products.some((p) => p.node_id === nodeId)) {
      return;
    }
    const nextDoc: CanvasDocument = {
      ...doc,
      edges: doc.edges.map((e) =>
        e.id === edgeId
          ? {
              ...e,
              reactants: [
                ...e.reactants,
                {
                  node_id: nodeId,
                  coeff: 1,
                  equiv: 1,
                  mass_g: null,
                  moles_mmol: 0,
                  is_limiting: false,
                },
              ],
            }
          : e
      ),
    };
    nextDoc.nodes = applyAutoLayoutToNodes(nextDoc);
    const recomputed = await recomputeCanvasDag(nextDoc);
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      statusMessage: '已将所选物质作为共反应物加入该反应步，并自动重排画布',
    }));
  },

  removeReactantFromEdge: async (edgeId, nodeId) => {
    const { doc } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge || edge.reactants.length <= 1) return;
    const remaining = edge.reactants.filter((r) => r.node_id !== nodeId);
    if (remaining.length === edge.reactants.length) return;
    const mappedEdges = doc.edges.map((e) =>
      e.id === edgeId
        ? {
            ...e,
            stoich_dirty: true,
            reactants: remaining.map((r, idx) => ({
              ...r,
              is_limiting: idx === 0,
            })),
          }
        : e
    );
    const nextDoc: CanvasDocument = {
      ...doc,
      edges: propagateDirtyEdgesDownstream(mappedEdges, [], [edgeId]),
    };
    nextDoc.nodes = applyAutoLayoutToNodes(nextDoc);
    const recomputed = await recomputeCanvasDag(nextDoc);
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      statusMessage: '已从该反应步移出该共反应物，并自动重排画布',
    }));
  },

  setSandboxConditions: (patch) =>
    set((s) => {
      const nextCond = {
        ...s.sandboxConditions,
        ...patch,
      };
      const prevUsed = s.lastSandboxReport?.conditionsUsed;
      const changed =
        prevUsed !== undefined &&
        (prevUsed.solvent !== nextCond.solvent ||
          prevUsed.tempK !== nextCond.tempK ||
          (prevUsed.pressureBar ?? 1.0) !== (nextCond.pressureBar ?? 1.0) ||
          prevUsed.equiv !== nextCond.equiv);
      const solventChanged = patch.solvent !== undefined && patch.solvent !== s.sandboxConditions.solvent;
      let nextDoc = s.doc;
      if (solventChanged) {
        const staleSolventNodeIds = new Set(
          s.doc.nodes
            .filter(
              (n) =>
                n.node_role === 'solvent_conflict' &&
                n.solvent_conflict_meta?.solvent !== nextCond.solvent
            )
            .map((n) => n.id)
        );
        if (staleSolventNodeIds.size > 0) {
          nextDoc = {
            ...s.doc,
            nodes: s.doc.nodes.filter((n) => !staleSolventNodeIds.has(n.id)),
            edges: s.doc.edges.filter(
              (e) =>
                !e.reactants.some((r) => staleSolventNodeIds.has(r.node_id)) &&
                !e.products.some((p) => staleSolventNodeIds.has(p.node_id))
            ),
          };
        }
      }
      return {
        doc: nextDoc,
        sandboxConditions: nextCond,
        lastSandboxReport:
          s.lastSandboxReport && changed
            ? {
                ...s.lastSandboxReport,
                isStale: true,
                // 条件变更后立即清空旧能垒、旧溶剂冲突卡片与旧二阶段报告，杜绝旧参数残留
                solventConflict:
                  patch.solvent !== undefined && patch.solvent !== prevUsed?.solvent
                    ? undefined
                    : s.lastSandboxReport.solventConflict,
                deltaGDaggerKjMol: undefined,
                halfLifeLabel: undefined,
                stage2Report: undefined,
              }
            : s.lastSandboxReport,
      };
    }),

  setSandboxReportOpen: (open) => {
    const st = get();
    const next = open
      ? applyOpenWidget(st.workspaceLayout, 'reaction')
      : applySetWidgetEnabled(st.workspaceLayout, 'reaction', false);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
  },
  clearLastSandboxReport: () => {
    const st = get();
    const next = applySetWidgetEnabled(st.workspaceLayout, 'reaction', false);
    persistWorkspaceLayout(next);
    set({ lastSandboxReport: null, ...deriveLegacyFlagsFromLayout(next) });
  },

  deduceSandboxReactionOnCanvas: async (nodeIds, overrideConditions) => {
    const state = get();
    const { doc, sandboxConditions } = state;
    const mergedCond: SandboxReactionConditions = {
      ...sandboxConditions,
      ...(overrideConditions || {}),
    };
    const selectedNodes = nodeIds
      .map((id) => doc.nodes.find((n) => n.id === id))
      .filter((n): n is CanvasNode => Boolean(n));

    // P0.1: 条件指纹（绑定排序后的反应物 ID + 计量比 + 溶剂/温度/压强/当量），防止旧异步回包污染新推演
    const runFingerprint = JSON.stringify({
      reactants: selectedNodes
        .map((n) => ({
          id: n.id,
          formula: computeSummary(n.graph).formula,
          mode: n.stoich_mode ?? 'stoichiometric',
          ratio: n.stoich_ratio ?? null,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      solvent: mergedCond.solvent,
      tempK: Number(mergedCond.tempK.toFixed(2)),
      pressureBar: Number((mergedCond.pressureBar ?? 1.0).toFixed(4)),
      equiv: mergedCond.equiv,
    });

    // P0.2: 确定性产物排序（主产物重原子数降序 -> 有机副产物 -> 无机盐/沉淀 -> 气体/水；同级按规范式字典序）
    const GAS_OR_WATER_SET = new Set([
      'H2O', 'CO2', 'H2', 'N2', 'O2', 'NH3', 'HCl', 'HBr', 'HI', 'H2S', 'SO2', 'NO', 'NO2', 'N2O', 'CO', 'CH4', 'HN3', 'HCN',
    ]);
    const productSortRank = (item: { formula: string; graph: ChemGraph }): [number, number, string] => {
      const f = item.formula || computeSummary(item.graph).formula;
      const summary = computeSummary(item.graph);
      if (GAS_OR_WATER_SET.has(f)) return [3, -summary.heavy_atoms, f];
      const hasCarbon = item.graph.atoms.some((a) => a.atomic_num === 6);
      if (hasCarbon) {
        return [summary.heavy_atoms >= 4 ? 0 : 1, -summary.heavy_atoms, f];
      }
      return [2, -summary.heavy_atoms, f];
    };
    const sortStage1Products = <T extends { formula: string; graph: ChemGraph }>(list: T[]): T[] =>
      [...list].sort((a, b) => {
        const [ra, ha, fa] = productSortRank(a);
        const [rb, hb, fb] = productSortRank(b);
        if (ra !== rb) return ra - rb;
        if (ha !== hb) return ha - hb;
        return fa.localeCompare(fb);
      });

    // 若用户选中的红框溶剂卡片本身就在画布上，把它当普通反应物处理：
    // 另选非冲突溶剂条件运行正常推演（例如 AsF₅ + DMSO → DMSO·AsF₅ 加合物），
    // 而不是把溶剂卡当作特殊箭头终点或直接阻断反应。
    const solventTitlePatterns: Partial<Record<SandboxSolvent, RegExp>> = {
      water: /水|h2o|water/i,
      protic_alcohol: /醇|alcohol/i,
      dmso: /dmso|二甲基亚砜/i,
      dmf: /dmf|二甲基甲酰胺/i,
      acetonitrile: /乙腈|acetonitrile|mecn/i,
      dcm: /二氯甲烷|dcm/i,
      anhydrous_thf: /四氢呋喃|thf/i,
      toluene: /甲苯|toluene/i,
      ccl4: /四氯化碳|ccl4/i,
      liquid_nh3: /液氨|ammonia|nh3/i,
    };
    const selectedSolventNode = selectedNodes.find(
      (n) =>
        (n.node_role === 'solvent_conflict' && n.solvent_conflict_meta?.solvent === mergedCond.solvent) ||
        solventTitlePatterns[mergedCond.solvent]?.test(n.title)
    );
    let engineConditions = mergedCond;
    if (selectedSolventNode) {
      const otherSelected = selectedNodes.filter((n) => n.id !== selectedSolventNode.id);
      if (otherSelected.length > 0) {
        const preConflict = inspectSolventReagentConflicts(otherSelected, mergedCond.solvent, mergedCond.tempK);
        if (preConflict && preConflict.severity === 'fatal') {
          engineConditions = { ...mergedCond, solvent: preConflict.recommendedSolvent };
        }
      }
    }
    // Tier 1 异步预热：桌面端走原生 Tauri Rust IPC 并写入共享 LRU 缓存，Web 端走同源 WASM
    const chemRt = getChemRuntime();
    await chemRt.warmUp();
    let v2Report: Awaited<ReturnType<typeof chemRt.runReactionEngineV2Async>> | null = null;
    if (selectedNodes.length >= 2) {
      await chemRt
        .generateGraphReactionsAsync({
          reactants: selectedNodes.map((n) => n.graph),
          tempK: engineConditions.tempK,
          solvent: engineConditions.solvent,
          maxCandidates: 8,
        })
        .catch(() => undefined);
      v2Report = await chemRt
        .runReactionSessionAsync({
          reactants: selectedNodes.map((n) => n.graph),
          tempK: engineConditions.tempK,
          solvent: engineConditions.solvent,
          observationWindowS: get().reactionHalfLifeThresholdSec ?? DEFAULT_REACTION_HALF_LIFE_THRESHOLD_SEC,
          maxCandidates: 6,
        })
        .catch(() => null);
    }
    let res = deduceUniverseSandboxReaction(selectedNodes, engineConditions);
    if (v2Report && v2Report.candidates.length > 0 && res.matched) {
      const topV2 = v2Report.candidates[0];
      res = {
        ...res,
        sigmaKjMol: res.sigmaKjMol ?? topV2.sigmaKjMol,
        selectivityRangeLabel:
          v2Report.candidates.length >= 2 &&
          typeof topV2.selectivityLowPct === 'number' &&
          typeof topV2.selectivityHighPct === 'number'
            ? `主路径选择性 ${topV2.selectivityPct.toFixed(1)}%（±1σ 区间 ${topV2.selectivityLowPct.toFixed(1)}%–${topV2.selectivityHighPct.toFixed(1)}%）`
            : undefined,
        lowConfidenceAbstain: Boolean(v2Report.lowConfidenceAbstain),
        refinementReason: v2Report.refinementReason ?? null,
      };
    }
    if (res.matched && res.newNodes.length > 0 && (res.barrierSource == null || res.barrierSource === 'BEP-Eyring')) {
      try {
        const enriched = await enrichRuleProductBarrier(
          res.newNodes.map((bp) => bp.graph),
          engineConditions.tempK,
          res.deltaGKjMol ?? null,
          res.reactionClass
        );
        if (enriched) {
          res = {
            ...res,
            deltaGDaggerKjMol: enriched.deltaGDaggerKjMol,
            barrierSource: enriched.barrierSource,
            halfLifeSeconds: enriched.halfLifeSeconds,
            halfLifeLabel: enriched.halfLifeLabel,
            kineticsSummary: enriched.kineticsSummary,
          };
        }
      } catch {
        // 保留规则原 BEP/Eyring 能垒
      }
    }
    if (!res.matched || res.newNodes.length === 0) {
      // 当检测到致命溶剂副反应冲突时，使用原生分子卡片（红框 + 溶剂标识）与原生反应连线展示溶剂参与反应，替代独立的悬浮红框
      let spawnedSolventFocusIds: string[] | undefined;
      if (res.solventConflict) {
        const sc = res.solventConflict;
        const SOLVENT_SMILES_MAP: Record<string, string> = {
          water: 'O',
          protic_alcohol: 'CCO',
          methanol: 'CO',
          ethanol: 'CCO',
          dmf: 'CN(C)C=O',
          dmso: 'CS(=O)C',
          acetonitrile: 'CC#N',
          dcm: 'ClCCl',
          toluene: 'Cc1ccccc1',
          ccl4: 'ClC(Cl)(Cl)Cl',
          anhydrous_thf: 'C1CCOC1',
          liquid_nh3: 'N',
        };
        const solventSmi = SOLVENT_SMILES_MAP[sc.solvent];
        const offendingNodes = sc.offendingNodeIds
          .map((id) => doc.nodes.find((n) => n.id === id))
          .filter((n): n is CanvasNode => Boolean(n));
        if (solventSmi && offendingNodes.length > 0) {
          try {
            const curDoc = get().doc;
            const existingSolventNode = curDoc.nodes.find(
              (n) =>
                n.node_role === 'solvent_conflict' &&
                n.solvent_conflict_meta?.solvent === sc.solvent
            );
            let solventNodeId = existingSolventNode?.id;
            const nextNodes = [...curDoc.nodes];
            if (!solventNodeId) {
              const mol2d = await smilesTo2DMolfileWorker(solventSmi);
              const [, parsedGraph] = await parseMolfileV2000(mol2d, `solv-${Date.now()}`);
              const rightEdge = Math.max(...offendingNodes.map((n) => n.x + 300));
              const topY = Math.min(...offendingNodes.map((n) => n.y));
              solventNodeId = `node-solv-${Date.now()}`;
              parsedGraph.id = solventNodeId;
              nextNodes.push({
                id: solventNodeId,
                title: `${sc.solventLabel}（溶剂）`,
                // 放到试剂卡片右侧，直接复用普通反应箭头（不新增专用箭头逻辑）
                x: Math.round(rightEdge + 64),
                y: Math.round(topY),
                graph: parsedGraph,
                notes: sc.shortReason,
                kind: 'reagent',
                node_role: 'solvent_conflict',
                solvent_conflict_meta: {
                  solvent: sc.solvent,
                  solventLabel: sc.solventLabel,
                  recommendedSolvent: sc.recommendedSolvent,
                  recommendedSolventLabel: sc.recommendedSolventLabel,
                  shortReason: sc.shortReason,
                },
              });
            }
            const recomputed = await recomputeCanvasDag({ ...curDoc, nodes: nextNodes });
            set({ doc: recomputed });
            if (solventNodeId) {
              // 红框溶剂卡片已落下：把它和冲突试剂一起当作普通反应物，换用推荐非冲突溶剂条件
              // 再走一次正常推演，生成真实的产物卡片与反应箭头（不再创建无产物的“终点”边）。
              const retryIds = Array.from(new Set([...offendingNodes.map((n) => n.id), solventNodeId]));
              const retried = await get().deduceSandboxReactionOnCanvas(retryIds, {
                ...mergedCond,
                solvent: sc.recommendedSolvent,
              });
              if (retried.matched) return retried;
              spawnedSolventFocusIds = [...offendingNodes.map((n) => n.id), solventNodeId];
            }
          } catch {
            // 若 2D 生成异常则回退仅报告展示
          }
        }
      }
      const canFallbackStage2 = mergedCond.enableStage2Verify !== false && selectedNodes.length > 0 && !res.stage1Blocked;
      set({
        statusMessage: res.safetyWarning ? `⚠️ ${res.safetyWarning}` : res.summary,
        ...deriveLegacyFlagsFromLayout(applyOpenWidget(get().workspaceLayout, 'reaction')),
        lastSandboxReport: {
          title: res.title,
          summary: res.summary,
          safetyWarning: res.safetyWarning,
          writeError: undefined,
          conditionFingerprint: runFingerprint,
          isStale: false,
          stoichNotice: res.stoichNotice,
          stoichSummary: res.stoichSummary,
          confidenceTier: res.confidenceTier,
          kineticsSummary: res.kineticsSummary,
          deltaGDaggerKjMol: res.deltaGDaggerKjMol,
          halfLifeLabel: res.halfLifeLabel,
          halfLifeSeconds: res.halfLifeSeconds,
          barrierSource: res.barrierSource,
          curvedArrowSuggestions: res.curvedArrowSuggestions,
          recommendedSolvent: res.recommendedSolvent,
          solventConflict: res.solventConflict,
          conditionsUsed: res.conditionsUsed ?? mergedCond,
          competingPathways: res.competingPathways,
          stage1Products: res.suggestedNodes
            ? sortStage1Products(
                res.suggestedNodes.map((bp) => ({
                  title: bp.title,
                  formula: computeSummary(bp.graph).formula,
                  notes: bp.notes,
                  graph: cloneGraph(bp.graph),
                }))
              )
            : undefined,
          stage1ReactantIds: selectedNodes.map((n) => n.id),
          stage1ReagentsText: res.title,
          stage1StepLabel: res.title,
          funnelStage: res.funnelStage,
          stage1Blocked: res.stage1Blocked,
          stage2Resolved: res.stage2Resolved,
          isStage2Running: canFallbackStage2,
        },
      });
      if (canFallbackStage2) {
        void (async () => {
          // 防止刚启动或刚安装完引擎时状态快照过期：若任一引擎状态未就绪则在桌面端实时探测一次
          if (
            isTauriRuntime() &&
            (!get().capabilities?.xtb?.available || !isReactionModelReady(get().reactionModelStatus))
          ) {
            await Promise.all([
              get().refreshCapabilities().catch(() => undefined),
              get().refreshReactionModelStatus().catch(() => undefined),
            ]);
          }
          const latest = get();
          const stage2Report = await runStage2ReactionVerification(selectedNodes, [], mergedCond, {
            mode: 'fallback_predict',
            stage1Blocked: res.stage1Blocked,
            stage2Resolved: res.stage2Resolved,
            funnelStage: res.funnelStage,
            enableReactionT5: true,
            enableXtbThermo: true,
            reactionModelEnabled: latest.reactionModelEnabled,
            reactionModelInstalled: Boolean(latest.reactionModelStatus?.installed),
            reactionModelReady: isReactionModelReady(latest.reactionModelStatus),
            reactionModelStatusMessage: latest.reactionModelStatus?.message,
            reactionModelDir: latest.reactionModelDir || undefined,
            pythonCustomPath: latest.pythonCustomPath || undefined,
            xtbAvailable: Boolean(latest.capabilities?.xtb?.available),
            xtbCustomPath: latest.xtbCustomPath || undefined,
          });
          set((s) => {
            if (!s.lastSandboxReport || s.lastSandboxReport.conditionFingerprint !== runFingerprint) {
              return {};
            }
            const aiCands = stage2Report.aiCandidates ?? [];
            const topValid = aiCands.find(
              (c) =>
                !c.atomMismatchWarning &&
                c.score >= 50 &&
                (c.deltaGKjMol === null || c.deltaGKjMol <= 20)
            );
            if (topValid) {
              const labelCore =
                topValid.reactionLabel || topValid.displayLabel || topValid.smiles;
              const nextTitle = resolveCanonicalReactionName(
                labelCore,
                topValid.deltaGSource === 'Inorganic-GEM' ? 'inorganic_gem' : undefined
              );
              const nextTier: 'high' | 'competing' =
                topValid.score >= 80 &&
                (topValid.deltaGKjMol === null || topValid.deltaGKjMol < 0)
                  ? 'high'
                  : 'competing';
              return {
                statusMessage: stage2Report.summary,
                lastSandboxReport: {
                  ...s.lastSandboxReport,
                  title: nextTitle,
                  summary: stage2Report.summary,
                  confidenceTier: nextTier,
                  stage2Report,
                  isStage2Running: false,
                },
              };
            }
            return {
              lastSandboxReport: { ...s.lastSandboxReport, stage2Report, isStage2Running: false },
            };
          });
        })().catch(() => {
          set((s) => ({
            lastSandboxReport:
              s.lastSandboxReport && s.lastSandboxReport.conditionFingerprint === runFingerprint
                ? { ...s.lastSandboxReport, isStage2Running: false }
                : s.lastSandboxReport,
          }));
        });
      }
      return {
        matched: false,
        title: res.title,
        summary: res.summary,
        atlasId: res.atlasId,
        safetyWarning: res.safetyWarning,
        competingPathways: res.competingPathways,
        focusNodeIds: spawnedSolventFocusIds,
      };
    }

    // 半衰期观察窗策略（覆盖所有规则结果）：优先用数值半衰期；只有 ΔG‡ 时按当前温度用 Eyring 反算；
    // 连能垒也没有的旧规则走“缺动力学证据 → 不自动写入、仅在扩展信息展示、手动确认”的保守路径。
    const derivedHalfLifeSeconds =
      res.halfLifeSeconds !== undefined && res.halfLifeSeconds !== null
        ? res.halfLifeSeconds
        : typeof res.deltaGDaggerKjMol === 'number' && Number.isFinite(res.deltaGDaggerKjMol)
          ? eyringHalfLifeSecondsFromBarrier(res.deltaGDaggerKjMol, mergedCond.tempK)
          : null;
    {
      const decision = decideReactionAutoMaterialization(
        derivedHalfLifeSeconds,
        get().reactionHalfLifeThresholdSec ?? DEFAULT_REACTION_HALF_LIFE_THRESHOLD_SEC
      );
      if (!decision.autoMaterialize) {
        set({
          lastSandboxReport: {
            title: res.title,
            summary: `${res.summary}\n${decision.reason}`,
            safetyWarning: res.safetyWarning,
            writeError: undefined,
            conditionFingerprint: runFingerprint,
            isStale: false,
            stoichNotice: res.stoichNotice,
            stoichSummary: res.stoichSummary,
            confidenceTier: res.confidenceTier,
            stage1DeltaGKjMol: res.deltaGKjMol,
            kineticsSummary: res.kineticsSummary,
            deltaGDaggerKjMol: res.deltaGDaggerKjMol,
            halfLifeLabel: res.halfLifeLabel,
            halfLifeSeconds: derivedHalfLifeSeconds,
            barrierSource: res.barrierSource,
            autoMaterializeDeferredReason: decision.reason,
            curvedArrowSuggestions: res.curvedArrowSuggestions,
            recommendedSolvent: res.recommendedSolvent,
            solventConflict: res.solventConflict,
            conditionsUsed: res.conditionsUsed ?? mergedCond,
            competingPathways: res.competingPathways,
            stage1Products: sortStage1Products(
              res.newNodes.map((bp) => ({
                title: bp.title,
                formula: computeSummary(bp.graph).formula,
                notes: bp.notes,
                graph: cloneGraph(bp.graph),
              }))
            ),
            stage1ReactantIds: selectedNodes.map((n) => n.id),
            stage1ReagentsText: res.title,
            stage1StepLabel: res.title,
            funnelStage: res.funnelStage,
            stage1Blocked: res.stage1Blocked,
            stage2Resolved: res.stage2Resolved,
            isStage2Running: false,
          },
          ...deriveLegacyFlagsFromLayout(applyOpenWidget(get().workspaceLayout, 'reaction')),
          statusMessage: `⏳ ${decision.reason}`,
        });
        return {
          matched: true,
          title: res.title,
          summary: res.summary,
          atlasId: res.atlasId,
          safetyWarning: res.safetyWarning,
          competingPathways: res.competingPathways,
          focusNodeIds: selectedNodes.map((n) => n.id),
        };
      }
    }

    // 预先计算上下文催化剂集合，确保幂等去重与产物公式比对同时覆盖：
    // 1) 催化反应（催化剂已剥离到 edge.catalysts 且右侧重复催化剂产物已移除）
    // 2) 含旁观组分或部分消耗反应物
    // 3) 同一组反应物/催化剂在修改条件后重新推演时的旧产物清理
    const ctxCatIdSet = new Set(
      partitionCatalystsContextual(selectedNodes)
        .filter((r) => r.role === 'catalyst')
        .map((r) => selectedNodes[r.index]?.id)
        .filter((id): id is string => Boolean(id))
    );
    const ctxCatFormulaSet = new Set(
      selectedNodes
        .filter((n) => ctxCatIdSet.has(n.id))
        .map((n) => computeSummary(n.graph).formula)
        .filter(Boolean)
    );
    const selectedReactantSetKey = buildNodeIdSetKey(selectedNodes.map((n) => n.id));
    const primaryEbPreview = res.newEdges[res.newEdges.length - 1];
    const primaryInputIds = primaryEbPreview
      ? [
          ...primaryEbPreview.reactantRefs
            .filter((r) => r.startsWith('existing:'))
            .map((r) => r.slice('existing:'.length)),
          ...Array.from(ctxCatIdSet),
        ]
      : selectedNodes.map((n) => n.id);
    const primaryInputSetKey = buildNodeIdSetKey(primaryInputIds);
    const primaryReactantOnlySetKey = primaryEbPreview
      ? buildNodeIdSetKey(
          primaryEbPreview.reactantRefs
            .filter((r) => r.startsWith('existing:'))
            .map((r) => r.slice('existing:'.length))
            .filter((id) => !ctxCatIdSet.has(id))
        )
      : selectedReactantSetKey;

    const rawProdGraphs = res.newNodes.map((bp) => bp.graph);
    const strippedProdGraphs =
      ctxCatFormulaSet.size > 0 && rawProdGraphs.length > 1
        ? rawProdGraphs.filter((g) => !ctxCatFormulaSet.has(computeSummary(g).formula))
        : rawProdGraphs;
    const expectedProductFormulaKey = buildFormulaMultisetKey(rawProdGraphs);
    const expectedStrippedProductFormulaKey = buildFormulaMultisetKey(
      strippedProdGraphs.length > 0 ? strippedProdGraphs : rawProdGraphs
    );

    const edgeMatchesSelectedInputs = (e: ReactionEdge): boolean => {
      const eReactantsKey = buildNodeIdSetKey(e.reactants.map((r) => r.node_id));
      const eFullKey = buildNodeIdSetKey([
        ...e.reactants.map((r) => r.node_id),
        ...(e.catalysts ?? []).map((c) => c.node_id),
      ]);
      if (eFullKey === selectedReactantSetKey || eFullKey === primaryInputSetKey) return true;
      if (eReactantsKey === selectedReactantSetKey) return true;
      if (
        ctxCatIdSet.size > 0 &&
        (e.catalysts?.length ?? 0) > 0 &&
        eReactantsKey === primaryReactantOnlySetKey &&
        buildNodeIdSetKey((e.catalysts ?? []).map((c) => c.node_id)) ===
          buildNodeIdSetKey(Array.from(ctxCatIdSet))
      ) {
        return true;
      }
      return false;
    };

    const existingSameReactionEdge = doc.edges.find((e) => {
      if (!edgeMatchesSelectedInputs(e)) return false;
      const existingProdGraphs = e.products
        .map((p) => doc.nodes.find((n) => n.id === p.node_id)?.graph)
        .filter((g): g is ChemGraph => Boolean(g));
      if (existingProdGraphs.length !== e.products.length) return false;
      const existKey = buildFormulaMultisetKey(existingProdGraphs);
      return existKey === expectedProductFormulaKey || existKey === expectedStrippedProductFormulaKey;
    });

    if (existingSameReactionEdge && res.newEdges.length > 0) {
      const primaryEb = res.newEdges[res.newEdges.length - 1];
      const existingProdIds = existingSameReactionEdge.products.map((p) => p.node_id);
      const rNodesForEdge = existingSameReactionEdge.reactants
        .map((r) => doc.nodes.find((n) => n.id === r.node_id))
        .filter((n): n is CanvasNode => Boolean(n));
      const pNodesForEdge = existingProdIds
        .map((pid) => doc.nodes.find((n) => n.id === pid))
        .filter((n): n is CanvasNode => Boolean(n));
      const balExisting =
        rNodesForEdge.length === existingSameReactionEdge.reactants.length &&
        pNodesForEdge.length === existingSameReactionEdge.products.length
          ? balanceReactionEquation(
              rNodesForEdge.map((n) => n.graph),
              pNodesForEdge.map((n) => n.graph)
            )
          : null;
      const rCoeffs = balExisting?.balanced
        ? balExisting.reactantCoeffs
        : existingSameReactionEdge.reactants.map((r, i) => primaryEb.reactantCoeffs?.[i] ?? r.coeff);
      const pCoeffs = balExisting?.balanced
        ? balExisting.productCoeffs
        : existingSameReactionEdge.products.map((p, i) => primaryEb.productCoeffs?.[i] ?? p.coeff);
      const coeffById = new Map<string, number>();
      existingSameReactionEdge.reactants.forEach((r, i) => coeffById.set(r.node_id, rCoeffs[i] ?? 1));
      existingSameReactionEdge.products.forEach((p, i) => coeffById.set(p.node_id, pCoeffs[i] ?? 1));

      const updatedDoc: CanvasDocument = {
        ...doc,
        nodes: doc.nodes.map((n) => {
          const c = coeffById.get(n.id);
          return c !== undefined ? { ...n, stoich_ratio: c, stoich_mode: 'stoichiometric' as const } : n;
        }),
        edges: doc.edges.map((e) =>
          e.id === existingSameReactionEdge.id
            ? {
                ...e,
                stoich_dirty: false,
                missing_reactants: undefined,
                missing_products: undefined,
                stoich_warning: undefined,
                yield_percent: primaryEb.yieldPercent,
                reagents_text: primaryEb.reagentsText,
                step_label: primaryEb.stepLabel,
                reactants: e.reactants.map((r, i) => ({ ...r, coeff: rCoeffs[i] ?? r.coeff })),
                products: e.products.map((p, i) => ({ ...p, coeff: pCoeffs[i] ?? p.coeff })),
              }
            : e
        ),
      };
      const recomputed = await recomputeCanvasDag(updatedDoc);
      const catIdSet = new Set(res.catalystNodeIds ?? []);
      const catalystNodes = selectedNodes.filter((n) => catIdSet.has(n.id));
      const reactantOnlyNodes = selectedNodes.filter((n) => !catIdSet.has(n.id));
      const mechPlanExisting = buildMechanismPlan({
        title: res.title,
        reactionClass: res.reactionClass,
        reactantNames: reactantOnlyNodes.map((n) => n.title),
        productNames: res.newNodes.map((bp) => bp.title),
        catalystNames: catalystNodes.map((n) => n.title),
      });
      const intermediatesExisting =
        res.intermediates ??
        buildReactionIntermediates({
          title: res.title,
          reactionClass: res.reactionClass,
          reactants: reactantOnlyNodes.map((n) => ({ title: n.title, graph: n.graph })),
          products: res.newNodes.map((bp) => ({ title: bp.title, graph: bp.graph })),
          catalysts: catalystNodes.map((n) => ({ title: n.title, graph: n.graph })),
        });
      set({
        doc: recomputed,
        activeNodeId: existingProdIds[existingProdIds.length - 1] ?? doc.nodes[0]?.id ?? '',
        ...deriveLegacyFlagsFromLayout(applyOpenWidget(get().workspaceLayout, 'reaction')),
        lastSandboxReport: {
          title: res.title,
          summary: res.summary,
          safetyWarning: res.safetyWarning,
          writeError: undefined,
          conditionFingerprint: runFingerprint,
          isStale: false,
          stoichNotice: res.stoichNotice,
          stoichSummary: selectedNodes
            .map((sn) => {
              if (catIdSet.has(sn.id)) return `${sn.title}(催化量)`;
              const c = coeffById.get(sn.id);
              const tag = c !== undefined ? `×${c}` : sn.stoich_mode === 'excess' ? '过量' : '足量';
              return `${sn.title}(${tag})`;
            })
            .join(' : '),
          confidenceTier: res.confidenceTier,
          stage1DeltaGKjMol: res.deltaGKjMol,
          kineticsSummary: res.kineticsSummary,
          deltaGDaggerKjMol: res.deltaGDaggerKjMol,
          sigmaKjMol: res.sigmaKjMol,
          selectivityRangeLabel: res.selectivityRangeLabel,
          lowConfidenceAbstain: res.lowConfidenceAbstain,
          refinementReason: res.refinementReason,
          halfLifeLabel: res.halfLifeLabel,
          curvedArrowSuggestions: res.curvedArrowSuggestions,
          mechanismName: res.mechanismName ?? mechPlanExisting.mechanismName,
          mechanismStages: res.mechanismStages ?? mechPlanExisting.stages,
          intermediates: intermediatesExisting,
          recommendedSolvent: res.recommendedSolvent,
          conditionsUsed: res.conditionsUsed ?? mergedCond,
          competingPathways: res.competingPathways,
          stage1Products: sortStage1Products(
            res.newNodes.map((bp, idx) => ({
              title: createdNodes[idx]?.title ?? bp.title,
              formula: computeSummary(bp.graph).formula,
              notes: bp.notes,
              graph: cloneGraph(bp.graph),
              writtenNodeId: existingProdIds[idx],
            }))
          ),
          stage1ReactantIds: selectedNodes.map((n) => n.id),
          stage1ReagentsText: primaryEb.reagentsText ?? res.title,
          stage1StepLabel: primaryEb.stepLabel ?? res.title,
          edgeIds: [existingSameReactionEdge.id],
          funnelStage: res.funnelStage,
          stage1Blocked: res.stage1Blocked,
          stage2Resolved: res.stage2Resolved,
          isStage2Running: false,
        },
        statusMessage: `该反应产物已在画布中，已就地同步计量比与条件（未重复生成）`,
      });
      void get().playEdge3DTrajectory(existingSameReactionEdge.id);
      return {
        matched: true,
        title: res.title,
        summary: res.summary,
        atlasId: res.atlasId,
        safetyWarning: res.safetyWarning,
        competingPathways: res.competingPathways,
        focusNodeIds: Array.from(
          new Set([...selectedNodes.map((n) => n.id), ...existingProdIds])
        ),
      };
    }

    const stamp = Date.now();
    const keyToId = new Map<string, string>();
    const createdNodes: CanvasNode[] = await Promise.all(
      res.newNodes.map(async (bp, idx) => {
        const id = `sb-node-${stamp}-${idx}`;
        keyToId.set(bp.tempKey, id);
        const g = cloneGraph(bp.graph);
        g.id = id;
        if (g.atoms.length >= 2) {
          try {
            const cleaned = await clean2DGraphWorker(g);
            g.atoms.forEach((a) => {
              if (cleaned[a.id]) {
                a.pos_2d = cleaned[a.id];
                a.pos_3d = null;
              }
            });
          } catch {
            // 保留原始 2D 坐标
          }
        }
        const sys = resolveStructureNameSync(g);
        let namingHit: Awaited<ReturnType<typeof resolveStructureName>> | null = null;
        try {
          namingHit = await resolveStructureName(g, { allowOnline: false });
        } catch {
          // 同步规则名兜底
        }
        const isGeneric =
          /^(?:开环单酯酸产物|酰胺产物|酯产物|羧酸产物|亚胺产物|醇产物|马氏加成产物|N-烷基胺|推演产物|预测产物|预测碎片|副产物)\s*\(/.test(
            bp.title
          ) ||
          /(?:可溶盐副产物|主产物|副产物|环加成产物|加成产物|取代产物|消除产物|氧化产物|还原产物|水解产物|缩合产物|偶联产物|脱羧产物|重排产物|热解产物|分解产物|产物)$/.test(
            bp.title.trim()
          );
        const formulaPlain = computeSummary(g).formula;
        const rawTitle = (bp.title || '').trim();
        const compactTitle = rawTitle.replace(/\s+/g, '');
        const formulaLikeTitle =
          !rawTitle ||
          compactTitle === formulaPlain ||
          (/^[A-Za-z0-9()[\]{}^+\-=·.]+$/.test(compactTitle) &&
            /\d/.test(compactTitle) &&
            !/[a-z]{3,}/.test(compactTitle) &&
            compactTitle.length <= 48);
        const hasValidHitZh =
          Boolean(namingHit?.nameZh) &&
          namingHit!.nameZh !== '空结构' &&
          namingHit!.nameZh !== '无机物种' &&
          !isDatabaseRegistryId(namingHit!.nameZh);
        const hasValidHitEn =
          Boolean(namingHit?.nameEn) &&
          namingHit!.nameEn !== 'Empty' &&
          namingHit!.nameEn !== 'inorganic species' &&
          namingHit!.nameEn !== formulaPlain;
        const hasValidSysZh =
          Boolean(sys.nameZh) &&
          sys.nameZh !== '空结构' &&
          sys.nameZh !== '无机物种' &&
          !isDatabaseRegistryId(sys.nameZh);
        const hasValidSysEn =
          Boolean(sys.nameEn) &&
          sys.nameEn !== 'Empty' &&
          sys.nameEn !== 'inorganic species' &&
          sys.nameEn !== formulaPlain;
        const resolvedTitle =
          (hasValidHitZh ? namingHit!.nameZh : '') ||
          (hasValidSysZh ? sys.nameZh : '') ||
          (hasValidHitEn ? namingHit!.nameEn : '') ||
          (hasValidSysEn ? sys.nameEn : '') ||
          formulaPlain ||
          rawTitle;
        const initialTitle = isGeneric || formulaLikeTitle ? resolvedTitle : rawTitle;
        const cleanTitle = stripFormulaSuffixFromTitle(initialTitle) || initialTitle;
        const iupacEn = hasValidHitEn ? namingHit!.nameEn : hasValidSysEn ? sys.nameEn : undefined;
        const commonName = formatDistinctCommonName(
          namingHit?.commonNameZh || namingHit?.commonNameEn,
          cleanTitle,
          iupacEn
        );
        const cleanSpin = sanitizeNodeSpinLabel(bp.spinLabel);
        return {
          id,
          title: cleanTitle,
          x: 0,
          y: 0,
          kind: bp.kind,
          spin_label: cleanSpin,
          notes: bp.notes,
          iupac_en: iupacEn,
          common_name: commonName,
          inchikey: namingHit?.inchikey,
          medium_state: resolveMediumState({ title: cleanTitle, graph: g }),
          graph: g,
        };
      })
    );

    const resolveRef = (ref: string): string => {
      if (ref.startsWith('existing:')) return ref.slice('existing:'.length);
      if (ref.startsWith('new:')) return keyToId.get(ref.slice('new:'.length)) ?? '';
      return ref;
    };

    const createdEdges: ReactionEdge[] = res.newEdges.map((eb, idx) => ({
      id: `sb-edge-${stamp}-${idx}`,
      reactants: eb.reactantRefs
        .map(resolveRef)
        .filter(Boolean)
        .map((nid, rIdx) => {
          // 若该反应物节点被标为「过量」（stoich_mode='excess'），
          // 在当量上体现为过量（2 equiv），并取消它的限量身份（过量不会成为限量试剂）。
          const n = selectedNodes.find((x) => x.id === nid);
          const isExcess = n?.stoich_mode === 'excess';
          return {
            node_id: nid,
            coeff: eb.reactantCoeffs?.[rIdx] ?? 1,
            equiv: isExcess ? 2 : (eb.reactantEquivs?.[rIdx] ?? 1),
            mass_g: rIdx === 0 && !isExcess ? 5.0 : null,
            moles_mmol: 0,
            is_limiting: rIdx === 0 && !isExcess,
          };
        }),
      products: eb.productRefs
        .map(resolveRef)
        .filter(Boolean)
        .map((nid, pIdx) => ({
          node_id: nid,
          coeff: eb.productCoeffs?.[pIdx] ?? 1,
          equiv: 1,
          mass_g: null,
          moles_mmol: 0,
          is_limiting: false,
        }))
        .sort((a, b) => {
          const isNuc = (eb.arrowKind ?? 'forward') === 'nuclear';
          const na = createdNodes.find((n) => n.id === a.node_id) ?? doc.nodes.find((n) => n.id === a.node_id);
          const nb = createdNodes.find((n) => n.id === b.node_id) ?? doc.nodes.find((n) => n.id === b.node_id);
          return scoreProductMainness(nb, isNuc, false) - scoreProductMainness(na, isNuc, false);
        }),
      ...(eb.catalystRefs && eb.catalystRefs.length > 0
        ? {
            catalysts: eb.catalystRefs
              .map(resolveRef)
              .filter(Boolean)
              .map((nid) => ({
                node_id: nid,
                coeff: 1,
                equiv: 0.1,
                mass_g: null,
                moles_mmol: 0,
                is_limiting: false,
              })),
          }
        : {}),
      yield_percent: eb.yieldPercent,
      reagents_text: eb.reagentsText,
      step_label: eb.stepLabel,
      arrow_kind: eb.arrowKind ?? 'forward',
      mechanism_atlas_id: eb.atlasId,
      mechanism_arrows: [],
    }));

    // 催化反应自动剥离：
    // 1) 若某选中的催化剂节点在产物中原样重现，或被选中参与推演但未进入消耗反应物列表，
    //    则移除右侧重复催化剂卡片，将其单独挂入 edge.catalysts（自动居中显示在反应箭头正上方）。
    const droppedDuplicateProductIds = new Set<string>();
    const createdNodeById = new Map(createdNodes.map((n) => [n.id, n]));
    const allEdgeReactantIds = new Set(createdEdges.flatMap((ce) => ce.reactants.map((r) => r.node_id)));
    const effectiveCatIdSet = new Set<string>([...ctxCatIdSet, ...(res.catalystNodeIds ?? [])]);
    for (const ce of createdEdges) {
      const edgeReactantIds = new Set(ce.reactants.map((r) => r.node_id));
      const catalystEntries: ReactionEdge['reactants'] = [...(ce.catalysts ?? [])];
      const existingCatIds = new Set(catalystEntries.map((c) => c.node_id));

      for (const sn of selectedNodes) {
        if (!effectiveCatIdSet.has(sn.id)) continue;
        const rFormula = computeSummary(sn.graph).formula;
        const dupProdEntry = ce.products.find((p) => {
          const pn = createdNodeById.get(p.node_id);
          return pn && computeSummary(pn.graph).formula === rFormula;
        });
        if (dupProdEntry && ce.reactants.length > 1 && ce.products.length > 1) {
          // 两侧都出现了同一个催化剂：从反应物和产物中剥离，单独放到箭头中间
          droppedDuplicateProductIds.add(dupProdEntry.node_id);
          ce.products = ce.products.filter((p) => p.node_id !== dupProdEntry.node_id);
          ce.reactants = ce.reactants.filter((r) => r.node_id !== sn.id);
          if (!existingCatIds.has(sn.id)) {
            existingCatIds.add(sn.id);
            catalystEntries.push({
              node_id: sn.id,
              coeff: 1,
              equiv: 0.1,
              mass_g: null,
              moles_mmol: 0,
              is_limiting: false,
            });
          }
        } else if (!edgeReactantIds.has(sn.id) && !allEdgeReactantIds.has(sn.id) && !existingCatIds.has(sn.id)) {
          // 用户同框选中了催化剂，但一阶段规则只取了参与计量的底物 → 自动挂到箭头中间作为催化剂
          existingCatIds.add(sn.id);
          catalystEntries.push({
            node_id: sn.id,
            coeff: 1,
            equiv: 0.1,
            mass_g: null,
            moles_mmol: 0,
            is_limiting: false,
          });
        }
      }
      if (catalystEntries.length > 0) {
        ce.catalysts = catalystEntries;
      }
    }
    const finalCreatedNodes =
      droppedDuplicateProductIds.size > 0
        ? createdNodes.filter((n) => !droppedDuplicateProductIds.has(n.id))
        : createdNodes;

    // L0 确定性亚稳态自发级联分解 + 局部 LCM 配平（保留枢纽产物卡片如 ClN₃ / H₂CO₃，自动连出分解箭头）
    const cascadeCreatedNodes: CanvasNode[] = [];
    const cascadeCreatedEdges: ReactionEdge[] = [];
    for (let hubIdx = 0; hubIdx < finalCreatedNodes.length; hubIdx++) {
      const hubNode = finalCreatedNodes[hubIdx];
      const casc = detectL0CascadeDecomposition(hubNode, selectedNodes, mergedCond.tempK, stamp + hubIdx);
      if (!casc) continue;
      const parentEdge = createdEdges.find((ce) => ce.products.some((p) => p.node_id === hubNode.id));
      if (!parentEdge) continue;
      const hubProdEntry = parentEdge.products.find((p) => p.node_id === hubNode.id);
      const cOut = hubProdEntry?.coeff ?? 1;
      const cIn = casc.hubCoeffIn;
      const target = lcm(cOut, cIn);
      const scale1 = target / cOut;
      const scale2 = target / cIn;

      // 仅对本次新建的这对级联边做局部 LCM 缩放，不干扰画布上原有上游边
      if (scale1 !== 1) {
        parentEdge.reactants = parentEdge.reactants.map((r) => ({ ...r, coeff: r.coeff * scale1 }));
        parentEdge.products = parentEdge.products.map((p) => ({ ...p, coeff: p.coeff * scale1 }));
      }
      const newCascNodes: CanvasNode[] = casc.products.map((cp, pIdx) => {
        const cid = `sb-casc-${stamp}-${hubIdx}-${pIdx}`;
        const g = cloneGraph(cp.graph);
        g.id = cid;
        const sys = resolveStructureNameSync(g);
        return {
          id: cid,
          title: cp.title,
          x: 0,
          y: 0,
          notes: cp.notes,
          iupac_en: sys.nameEn !== 'Empty' ? sys.nameEn : undefined,
          graph: g,
        };
      });
      cascadeCreatedNodes.push(...newCascNodes);
      cascadeCreatedEdges.push({
        id: `sb-casc-edge-${stamp}-${hubIdx}`,
        reactants: [
          {
            node_id: hubNode.id,
            coeff: target,
            equiv: 1,
            mass_g: null,
            moles_mmol: 0,
            is_limiting: true,
          },
        ],
        products: newCascNodes.map((cn, pIdx) => ({
          node_id: cn.id,
          coeff: casc.products[pIdx].coeff * scale2,
          equiv: 1,
          mass_g: null,
          moles_mmol: 0,
          is_limiting: false,
        })),
        yield_percent: casc.yieldPercent,
        reagents_text: casc.reagentsText,
        step_label: casc.stepLabel,
        arrow_kind: 'forward',
        mechanism_arrows: [],
      });
    }

    const allCreatedNodes = [...finalCreatedNodes, ...cascadeCreatedNodes];
    for (const cn of allCreatedNodes) {
      applyCageLayoutToGraph(cn.graph);
    }
    const allCreatedEdges = [...createdEdges, ...cascadeCreatedEdges];

    // 严格幂等清理：按沙盒连通分量（含串联两步反应如 Fe+Br2->FeBr3 + 苯+Br2-[FeBr3]->溴苯+HBr 及其级联分解）
    // 找出所有由当前 selectedNodes 驱动的旧沙盒边与专属生成节点，统一替换，杜绝多次点击「推演」产生重复反应组。
    const staleSandboxEdgeIds = new Set<string>();
    const staleSandboxNodeIds = new Set<string>();
    const selectedIdSet = new Set(selectedNodes.map((n) => n.id));
    const isSbEdge = (e: ReactionEdge) =>
      e.id.startsWith('sb-edge-') || e.id.startsWith('sb-casc-edge-');
    const isSbNodeId = (id: string) =>
      id.startsWith('sb-node-') || id.startsWith('sb-casc-');
    const newEdgeProdFormulaKeys = new Set(
      createdEdges.map((ce) =>
        ce.products
          .map((p) => {
            const cn = allCreatedNodes.find((n) => n.id === p.node_id);
            return cn ? computeSummary(cn.graph).formula : p.node_id;
          })
          .sort()
          .join('+')
      )
    );
    const existingSbEdges = doc.edges.filter(isSbEdge);
    const visitedOldSb = new Set<string>();
    for (const seed of existingSbEdges) {
      if (visitedOldSb.has(seed.id)) continue;
      const compEdges: ReactionEdge[] = [];
      const compGenNodeIds = new Set<string>();
      const queue: ReactionEdge[] = [seed];
      visitedOldSb.add(seed.id);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        compEdges.push(cur);
        for (const p of cur.products) {
          if (isSbNodeId(p.node_id)) compGenNodeIds.add(p.node_id);
        }
        for (const other of existingSbEdges) {
          if (visitedOldSb.has(other.id)) continue;
          const otherRefs = [
            ...other.reactants.map((r) => r.node_id),
            ...other.products.map((p) => p.node_id),
            ...(other.catalysts ?? []).map((c) => c.node_id),
          ];
          if (otherRefs.some((id) => compGenNodeIds.has(id))) {
            visitedOldSb.add(other.id);
            queue.push(other);
          }
        }
      }
      const compExtInputIds = new Set<string>();
      for (const ce of compEdges) {
        for (const r of ce.reactants) {
          if (!compGenNodeIds.has(r.node_id)) compExtInputIds.add(r.node_id);
        }
        for (const c of ce.catalysts ?? []) {
          if (!compGenNodeIds.has(c.node_id)) compExtInputIds.add(c.node_id);
        }
      }
      const extExactMatch =
        compExtInputIds.size === selectedIdSet.size &&
        Array.from(compExtInputIds).every((id) => selectedIdSet.has(id));
      const anyEdgeMatches = compEdges.some((ce) => edgeMatchesSelectedInputs(ce));
      const tandemPartialMatch =
        createdEdges.length > 1 &&
        compExtInputIds.size > 0 &&
        Array.from(compExtInputIds).every((id) => selectedIdSet.has(id)) &&
        compEdges.some((ce) => {
          const fk = ce.products
            .map((p) => {
              const nd = doc.nodes.find((n) => n.id === p.node_id);
              return nd ? computeSummary(nd.graph).formula : p.node_id;
            })
            .sort()
            .join('+');
          return newEdgeProdFormulaKeys.has(fk);
        });
      if (!extExactMatch && !anyEdgeMatches && !tandemPartialMatch) continue;

      const compEdgeIdSet = new Set(compEdges.map((e) => e.id));
      const referencedElsewhere = doc.edges.some(
        (other) =>
          !compEdgeIdSet.has(other.id) &&
          (other.reactants.some((r) => compGenNodeIds.has(r.node_id)) ||
            other.products.some((p) => compGenNodeIds.has(p.node_id)) ||
            (other.catalysts ?? []).some((c) => compGenNodeIds.has(c.node_id)))
      );
      if (!referencedElsewhere) {
        for (const ce of compEdges) staleSandboxEdgeIds.add(ce.id);
        for (const nid of compGenNodeIds) staleSandboxNodeIds.add(nid);
      }
    }

    const baseNodesForWrite =
      staleSandboxNodeIds.size > 0
        ? doc.nodes.filter((n) => !staleSandboxNodeIds.has(n.id))
        : doc.nodes;
    const baseEdgesForWrite =
      staleSandboxEdgeIds.size > 0
        ? doc.edges.filter((e) => !staleSandboxEdgeIds.has(e.id))
        : doc.edges;

    // 反应计算后的化学计量比直接覆盖物质卡片上方的用量/比例设置（不再在箭头处重复显示计量徽章）
    const calculatedNodeCoeff = new Map<string, number>();
    for (const ce of allCreatedEdges) {
      for (const r of ce.reactants) calculatedNodeCoeff.set(r.node_id, r.coeff);
      for (const p of ce.products) calculatedNodeCoeff.set(p.node_id, p.coeff);
    }
    const syncedNodes = [...baseNodesForWrite, ...allCreatedNodes].map((n) => {
      const c = calculatedNodeCoeff.get(n.id);
      if (c === undefined) return n;
      return { ...n, stoich_ratio: c, stoich_mode: 'stoichiometric' as const };
    });

    const rawNextDoc: CanvasDocument = {
      ...doc,
      nodes: syncedNodes,
      edges: [...baseEdgesForWrite, ...allCreatedEdges],
    };
    const nextDoc = mergeDuplicateEdgeProducts(
      rawNextDoc,
      new Set(allCreatedEdges.map((e) => e.id))
    );

    // 局部锚定排版：仅对本次推演涉及的反应物/催化剂/产物做无重叠相对排版，
    // 并锚定在原反应物当前画布位置附近，避免打乱画布其他区域或让物质飞到远处。
    const reactionFocusIdSet = new Set<string>(selectedNodes.map((n) => n.id));
    for (const ce of allCreatedEdges) {
      for (const r of ce.reactants) reactionFocusIdSet.add(r.node_id);
      for (const p of ce.products) reactionFocusIdSet.add(p.node_id);
      for (const c of ce.catalysts ?? []) reactionFocusIdSet.add(c.node_id);
    }
    const createdEdgeIdSet = new Set(allCreatedEdges.map((e) => e.id));
    const localFocusNodes = nextDoc.nodes.filter((n) => reactionFocusIdSet.has(n.id));
    const localFocusEdges = nextDoc.edges.filter((e) => createdEdgeIdSet.has(e.id));
    if (localFocusNodes.length > 0 && localFocusEdges.length > 0) {
      const localLayout = computeReactionCanvasLayout({
        ...nextDoc,
        nodes: localFocusNodes,
        edges: localFocusEdges,
      });
      const origReactantXs = selectedNodes.map((n) => n.x);
      const origReactantYs = selectedNodes.map((n) => n.y);
      const origAnchorX = origReactantXs.length > 0 ? Math.min(...origReactantXs) : 80;
      const origAnchorY =
        origReactantYs.length > 0
          ? (Math.min(...origReactantYs) + Math.max(...origReactantYs)) / 2
          : 120;
      const laidReactantPos = selectedNodes
        .map((n) => localLayout.positions[n.id])
        .filter((p): p is { x: number; y: number } => Boolean(p));
      const laidAnchorX =
        laidReactantPos.length > 0 ? Math.min(...laidReactantPos.map((p) => p.x)) : 80;
      const laidAnchorY =
        laidReactantPos.length > 0
          ? (Math.min(...laidReactantPos.map((p) => p.y)) +
              Math.max(...laidReactantPos.map((p) => p.y))) /
            2
          : 120;
      const dx = Math.round(origAnchorX - laidAnchorX);
      let dy = Math.round(origAnchorY - laidAnchorY);

      // 若局部排布后的产物区域与画布上其他无关卡片发生重叠，则温和向下平移避让（不破坏其他卡片）
      const otherNodes = nextDoc.nodes.filter((n) => !reactionFocusIdSet.has(n.id));
      const CARD_W_EST = 264;
      const CARD_H_EST = 250;
      if (otherNodes.length > 0) {
        const createdIds = new Set(allCreatedNodes.map((n) => n.id));
        const hasOverlap = (shiftY: number) =>
          localFocusNodes
            .filter((n) => createdIds.has(n.id))
            .some((n) => {
              const lp = localLayout.positions[n.id];
              if (!lp) return false;
              const nx = lp.x + dx;
              const ny = lp.y + shiftY;
              return otherNodes.some(
                (o) =>
                  nx < o.x + CARD_W_EST + 24 &&
                  nx + CARD_W_EST + 24 > o.x &&
                  ny < o.y + CARD_H_EST + 24 &&
                  ny + CARD_H_EST + 24 > o.y
              );
            });
        let tries = 0;
        while (hasOverlap(dy) && tries < 8) {
          dy += CARD_H_EST + 48;
          tries += 1;
        }
      }

      nextDoc.nodes = nextDoc.nodes.map((n) => {
        const p = localLayout.positions[n.id];
        if (!p || !reactionFocusIdSet.has(n.id)) return n;
        return { ...n, x: Math.round(p.x + dx), y: Math.round(p.y + dy) };
      });
    }
    const splitAfterDeduce = splitSharedReactantsInDocument(nextDoc);
    if (splitAfterDeduce !== nextDoc) {
      nextDoc.nodes = applyAutoLayoutToNodes(splitAfterDeduce);
      nextDoc.edges = splitAfterDeduce.edges;
    }
    const recomputed = syncReagentSourceStoichiometry(await recomputeCanvasDag(nextDoc));

    const primaryCreatedEdge = createdEdges[createdEdges.length - 1];
    const primaryEdgeCatIds = new Set((primaryCreatedEdge?.catalysts ?? []).map((c) => c.node_id));
    const catIdSet = new Set([...(res.catalystNodeIds ?? []), ...primaryEdgeCatIds]);
    const allPoolNodes = [...selectedNodes, ...allCreatedNodes];
    const catalystNodes = allPoolNodes.filter((n) => catIdSet.has(n.id));
    const reactantOnlyNodes = selectedNodes.filter((n) => !catIdSet.has(n.id));

    const mechPlan = buildMechanismPlan({
      title: res.title,
      reactionClass: res.reactionClass,
      reactantNames: reactantOnlyNodes.map((n) => n.title),
      productNames: res.newNodes.map((bp) => bp.title),
      catalystNames: catalystNodes.map((n) => n.title),
    });

    const intermediates =
      res.intermediates ??
      buildReactionIntermediates({
        title: res.title,
        reactionClass: res.reactionClass,
        reactants: reactantOnlyNodes.map((n) => ({ title: n.title, graph: n.graph })),
        products: res.newNodes.map((bp) => ({ title: bp.title, graph: bp.graph })),
        catalysts: catalystNodes.map((n) => ({ title: n.title, graph: n.graph })),
      });

    const computedStoichSummary =
      createdEdges.length > 0
        ? selectedNodes
            .map((sn) => {
              if (catIdSet.has(sn.id)) return `${sn.title}(催化量)`;
              const c = calculatedNodeCoeff.get(sn.id);
              const tag = c !== undefined ? `×${c}` : sn.stoich_mode === 'excess' ? '过量' : '足量';
              return `${sn.title}(${tag})`;
            })
            .join(' : ')
        : res.stoichSummary;

    const cleanedSummary =
      computedStoichSummary && /×\d+/.test(computedStoichSummary)
        ? res.summary.replace(/（提示：未指定分子比例，已默认按足量（自动配平）推演）$/g, '')
        : res.summary;

    const lastCreatedId = allCreatedNodes[allCreatedNodes.length - 1]?.id ?? doc.nodes[0]?.id ?? '';
    const shouldRunStage2 = mergedCond.enableStage2Verify !== false;
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      activeNodeId: lastCreatedId,
      ...deriveLegacyFlagsFromLayout(applyOpenWidget(s.workspaceLayout, 'reaction')),
      lastSandboxReport: {
        title: res.title,
        summary: cleanedSummary,
        safetyWarning: res.safetyWarning,
        writeError: undefined,
        conditionFingerprint: runFingerprint,
        isStale: false,
        stoichNotice: res.stoichNotice,
        stoichSummary: computedStoichSummary,
        confidenceTier: res.confidenceTier,
        stage1DeltaGKjMol: res.deltaGKjMol,
        kineticsSummary: res.kineticsSummary,
        deltaGDaggerKjMol: res.deltaGDaggerKjMol,
        sigmaKjMol: res.sigmaKjMol,
        selectivityRangeLabel: res.selectivityRangeLabel,
        lowConfidenceAbstain: res.lowConfidenceAbstain,
        refinementReason: res.refinementReason,
        halfLifeLabel: res.halfLifeLabel,
        curvedArrowSuggestions: res.curvedArrowSuggestions,
        mechanismName: res.mechanismName ?? mechPlan.mechanismName,
        mechanismStages: res.mechanismStages ?? mechPlan.stages,
        intermediates,
        recommendedSolvent: res.recommendedSolvent,
        conditionsUsed: res.conditionsUsed ?? mergedCond,
        competingPathways: res.competingPathways,
        stage1Products: sortStage1Products(
          res.newNodes.map((bp, idx) => ({
            title: createdNodes[idx]?.title ?? bp.title,
            formula: computeSummary(bp.graph).formula,
            notes: bp.notes,
            graph: cloneGraph(bp.graph),
            writtenNodeId: createdNodes[idx]?.id,
          }))
        ),
        stage1ReactantIds: selectedNodes.map((n) => n.id),
        stage1ReagentsText: primaryCreatedEdge?.reagents_text ?? res.newEdges[res.newEdges.length - 1]?.reagentsText ?? res.title,
        stage1StepLabel: primaryCreatedEdge?.step_label ?? res.newEdges[res.newEdges.length - 1]?.stepLabel ?? res.title,
        edgeIds: primaryCreatedEdge ? [primaryCreatedEdge.id] : allCreatedEdges.map((e) => e.id),
        funnelStage: res.funnelStage,
        stage1Blocked: res.stage1Blocked,
        stage2Resolved: res.stage2Resolved,
        isStage2Running: shouldRunStage2,
      },
      edgeSandboxReports: (() => {
        const nextMap = { ...s.edgeSandboxReports };
        const nodeLookup = new Map(recomputed.nodes.map((n) => [n.id, n]));
        const primaryEdgeId = primaryCreatedEdge?.id ?? allCreatedEdges[allCreatedEdges.length - 1]?.id;
        const primaryReportSnap: NonNullable<WorkspaceState['lastSandboxReport']> = {
          title: res.title,
          summary: cleanedSummary,
          safetyWarning: res.safetyWarning,
          writeError: undefined,
          conditionFingerprint: runFingerprint,
          isStale: false,
          stoichNotice: res.stoichNotice,
          stoichSummary: computedStoichSummary,
          confidenceTier: res.confidenceTier,
          stage1DeltaGKjMol: res.deltaGKjMol,
          kineticsSummary: res.kineticsSummary,
          deltaGDaggerKjMol: res.deltaGDaggerKjMol,
          sigmaKjMol: res.sigmaKjMol,
          selectivityRangeLabel: res.selectivityRangeLabel,
          lowConfidenceAbstain: res.lowConfidenceAbstain,
          refinementReason: res.refinementReason,
          halfLifeLabel: res.halfLifeLabel,
          curvedArrowSuggestions: res.curvedArrowSuggestions,
          mechanismName: res.mechanismName ?? mechPlan.mechanismName,
          mechanismStages: res.mechanismStages ?? mechPlan.stages,
          intermediates,
          recommendedSolvent: res.recommendedSolvent,
          conditionsUsed: res.conditionsUsed ?? mergedCond,
          competingPathways: res.competingPathways,
          stage1Products: sortStage1Products(
            res.newNodes.map((bp, idx) => ({
              title: createdNodes[idx]?.title ?? bp.title,
              formula: computeSummary(bp.graph).formula,
              notes: bp.notes,
              graph: cloneGraph(bp.graph),
              writtenNodeId: createdNodes[idx]?.id,
            }))
          ),
          stage1ReactantIds: selectedNodes.map((n) => n.id),
          stage1ReagentsText: primaryCreatedEdge?.reagents_text ?? res.newEdges[res.newEdges.length - 1]?.reagentsText ?? res.title,
          stage1StepLabel: primaryCreatedEdge?.step_label ?? res.newEdges[res.newEdges.length - 1]?.stepLabel ?? res.title,
          edgeIds: primaryEdgeId ? [primaryEdgeId] : allCreatedEdges.map((e) => e.id),
          funnelStage: res.funnelStage,
          stage1Blocked: res.stage1Blocked,
          stage2Resolved: res.stage2Resolved,
          isStage2Running: shouldRunStage2,
        };
        // 按边严格隔离报告与反应中间体生命周期：主边绑定主反应报告，次要/原位催化剂生成边/分流边各自独立构建机理与中间体，严禁跨边串味
        for (const e of allCreatedEdges) {
          if (e.id === primaryEdgeId) {
            nextMap[e.id] = primaryReportSnap;
            continue;
          }
          const eRNodes = e.reactants
            .map((r) => nodeLookup.get(r.node_id))
            .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0));
          const ePNodes = e.products
            .map((p) => nodeLookup.get(p.node_id))
            .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0));
          const eCNodes = (e.catalysts ?? [])
            .map((c) => nodeLookup.get(c.node_id))
            .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0));
          const eTitle =
            e.step_label ||
            e.reagents_text ||
            `${eRNodes.map((n) => n.title).join(' + ')} → ${ePNodes.map((n) => n.title).join(' + ')}`;
          const eMechPlan = buildMechanismPlan({
            title: eTitle,
            reactantNames: eRNodes.map((n) => n.title),
            productNames: ePNodes.map((n) => n.title),
            catalystNames: eCNodes.map((n) => n.title),
          });
          const eInts = buildReactionIntermediates({
            title: eTitle,
            reactants: eRNodes.map((n) => ({ title: n.title, graph: n.graph })),
            products: ePNodes.map((n) => ({ title: n.title, graph: n.graph })),
            catalysts: eCNodes.map((n) => ({ title: n.title, graph: n.graph })),
          });
          const eStoich = e.reactants
            .map((r) => `${nodeLookup.get(r.node_id)?.title ?? r.node_id}(×${r.coeff})`)
            .join(' : ');
          nextMap[e.id] = {
            title: eTitle,
            summary: `${eMechPlan.mechanismName}（${eRNodes.map((n) => n.title).join(' + ')} → ${ePNodes.map((n) => n.title).join(' + ')}）。`,
            writeError: undefined,
            conditionFingerprint: runFingerprint,
            isStale: false,
            stoichSummary: eStoich || undefined,
            mechanismName: eMechPlan.mechanismName,
            mechanismStages: eMechPlan.stages,
            intermediates: eInts,
            conditionsUsed: res.conditionsUsed ?? mergedCond,
            stage1Products: ePNodes.map((n) => ({
              title: n.title,
              formula: computeSummary(n.graph).formula,
              notes: n.notes,
              graph: cloneGraph(n.graph),
              writtenNodeId: n.id,
            })),
            stage1ReactantIds: e.reactants.map((r) => r.node_id),
            stage1ReagentsText: e.reagents_text || eTitle,
            stage1StepLabel: e.step_label || eTitle,
            edgeIds: [e.id],
            funnelStage: res.funnelStage,
            stage1Blocked: false,
          };
        }
        return nextMap;
      })(),
      statusMessage: res.safetyWarning
        ? `⚠️ ${res.title}：${res.safetyWarning}`
        : `沙盒推演完成：${res.title}`,
    }));
    void get().refreshActive3D();

    // 异步四级结构→命名丰富（L1 1万核心库 → L2 55万 SQLite → L3 PubChem InChIKey → L4 离线 IUPAC+CCS 中文）
    for (const cn of createdNodes) {
      if (cn.graph.atoms.length > 0 && !cn.kind?.includes('transition_state') && !cn.spin_label) {
        scheduleNodeNameEnrichment(cn.id, cn.title, cn.graph, set);
      }
    }

    // 自动构建 3D 反应路径动画（从首个反应物到最终产物）
    if (createdEdges.length > 0) {
      void get().playEdge3DTrajectory(createdEdges[createdEdges.length - 1].id);
    }

    // 默认可选的二阶段校验：异步执行 ReactionT5 交叉校验 + GFN2-xTB ΔG 热力学筛选（浏览器环境透明回退 L1 估算）
    if (shouldRunStage2) {
      const primaryEdge = res.newEdges[res.newEdges.length - 1];
      const participatingReactants = primaryEdge
        ? primaryEdge.reactantRefs
            .filter((r) => r.startsWith('existing:'))
            .map((r) => selectedNodes.find((n) => n.id === r.slice('existing:'.length)))
            .filter((n): n is CanvasNode => Boolean(n))
        : selectedNodes;
      const stage2Reactants = participatingReactants.length > 0 ? participatingReactants : selectedNodes;
      const primaryProductKeySet = new Set(
        (primaryEdge?.productRefs ?? [])
          .filter((r) => r.startsWith('new:'))
          .map((r) => r.slice('new:'.length))
      );
      const stage2Products =
        primaryProductKeySet.size > 0
          ? res.newNodes.filter((bp) => primaryProductKeySet.has(bp.tempKey))
          : res.newNodes;
      const stage2ReactantCoeffs = primaryEdge?.reactantCoeffs;
      const stage2ProductCoeffs = primaryEdge?.productCoeffs;
      const shouldAttemptT5 = !res.stage1Blocked && res.funnelStage !== 'Stage 2A';
      void (async () => {
        if (
          isTauriRuntime() &&
          (!get().capabilities?.xtb?.available || (shouldAttemptT5 && !isReactionModelReady(get().reactionModelStatus)))
        ) {
          await Promise.all([
            get().refreshCapabilities().catch(() => undefined),
            get().refreshReactionModelStatus().catch(() => undefined),
          ]);
        }
        const latest = get();
        const stage2Report = await runStage2ReactionVerification(stage2Reactants, stage2Products, mergedCond, {
          reactantCoeffs: stage2ReactantCoeffs,
          productCoeffs: stage2ProductCoeffs,
          stage1Blocked: res.stage1Blocked,
          stage2Resolved: res.stage2Resolved,
          stage1DeltaGKjMol: res.deltaGKjMol,
          stage1DeltaGDaggerKjMol: res.deltaGDaggerKjMol,
          stage1HalfLifeLabel: res.halfLifeLabel,
          stage1ReactionClass: res.reactionClass,
          funnelStage: res.funnelStage,
          enableReactionT5: shouldAttemptT5,
          enableXtbThermo: true,
          reactionModelEnabled: latest.reactionModelEnabled,
          reactionModelInstalled: Boolean(latest.reactionModelStatus?.installed),
          reactionModelReady: isReactionModelReady(latest.reactionModelStatus),
          reactionModelStatusMessage: latest.reactionModelStatus?.message,
          reactionModelDir: latest.reactionModelDir || undefined,
          pythonCustomPath: latest.pythonCustomPath || undefined,
          xtbAvailable: Boolean(latest.capabilities?.xtb?.available),
          xtbCustomPath: latest.xtbCustomPath || undefined,
        });
        set((s) => {
          if (!s.lastSandboxReport || s.lastSandboxReport.conditionFingerprint !== runFingerprint) {
            return {};
          }
          const nextConfidenceTier =
            stage2Report.status === 'diverged'
              ? 'competing'
              : s.lastSandboxReport.confidenceTier;
          const updatedReport = {
            ...s.lastSandboxReport,
            confidenceTier: nextConfidenceTier,
            stage2Report,
            isStage2Running: false,
          };
          const nextEdgeReports = { ...s.edgeSandboxReports };
          for (const eid of updatedReport.edgeIds ?? []) {
            nextEdgeReports[eid] = updatedReport;
          }
          return {
            lastSandboxReport: updatedReport,
            edgeSandboxReports: nextEdgeReports,
          };
        });
      })().catch(() => {
        set((s) => ({
          lastSandboxReport: s.lastSandboxReport
            ? { ...s.lastSandboxReport, isStage2Running: false }
            : null,
        }));
      });
    }

    return {
      matched: true,
      title: res.title,
      summary: res.summary,
      atlasId: res.atlasId,
      safetyWarning: res.safetyWarning,
      competingPathways: res.competingPathways,
      focusNodeIds: Array.from(reactionFocusIdSet),
    };
  },

  toggleEdgeIntermediateExpansion: (edgeId, intCount = 1) => {
    const { doc, expandedIntermediateShifts } = get();
    const existing = expandedIntermediateShifts[edgeId];
    if (existing) {
      const nextExpanded = { ...expandedIntermediateShifts };
      delete nextExpanded[edgeId];
      let nextNodes: CanvasNode[];
      if (existing.shifts.length > 0) {
        const shiftMap = new Map(existing.shifts.map((s) => [s.nodeId, s]));
        nextNodes = doc.nodes.map((n) => {
          const mv = shiftMap.get(n.id);
          return mv ? { ...n, x: n.x - mv.dx, y: n.y - mv.dy } : n;
        });
      } else {
        const remainingHeights: Record<string, number> = {};
        for (const [eid, info] of Object.entries(nextExpanded)) {
          remainingHeights[eid] = (info.intCount ?? 1) >= 2 ? 234 : 106;
        }
        const layout = computeReactionCanvasLayout(doc, { expandedEdgeHeights: remainingHeights });
        nextNodes = doc.nodes.map((n) => {
          const p = layout.positions[n.id];
          return p ? { ...n, x: p.x, y: p.y } : n;
        });
      }
      set({
        doc: { ...doc, nodes: nextNodes },
        expandedIntermediateShifts: nextExpanded,
        statusMessage: '已收起反应中间体并恢复原布局',
      });
      return;
    }

    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
    const rNodes = edge.reactants
      .map((r) => nodeMap.get(r.node_id))
      .filter((n): n is CanvasNode => Boolean(n));
    const pNodes = edge.products
      .map((p) => nodeMap.get(p.node_id))
      .filter((n): n is CanvasNode => Boolean(n));
    if (rNodes.length === 0 || pNodes.length === 0) return;

    const CARD_W = 280;
    const CARD_H = 244;
    const MIN_EXPANDED_GAP = 500;
    const rxMax = Math.max(...rNodes.map((n) => n.x + CARD_W));
    const pxMin = Math.min(...pNodes.map((n) => n.x));
    const ryMid = rNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / rNodes.length;
    const pyMid = pNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / pNodes.length;
    const arrowMidY = (ryMid + pyMid) / 2;
    const gap = pxMin - rxMax;
    const dx = Math.max(0, Math.round(MIN_EXPANDED_GAP - gap));

    // 中间体列半高（单卡 212px → 106；双卡纵向堆叠 212*2+44=468px → 234）
    const intHalfH = intCount >= 2 ? 234 : 106;
    const intTopY = arrowMidY - intHalfH;

    const shifts: Array<{ nodeId: string; dx: number; dy: number }> = [];
    const reactantSet = new Set(edge.reactants.map((r) => r.node_id));
    const downstreamSet = new Set<string>();
    if (dx > 0) {
      // BFS 收集该反应产物及其下游所有相连节点（避免把上游反应物拉动）
      const queue: string[] = [];
      for (const p of edge.products) {
        if (!reactantSet.has(p.node_id) && !downstreamSet.has(p.node_id)) {
          downstreamSet.add(p.node_id);
          queue.push(p.node_id);
        }
      }
      while (queue.length > 0) {
        const curId = queue.shift()!;
        for (const e of doc.edges) {
          if (e.id === edge.id) continue;
          if (e.reactants.some((r) => r.node_id === curId)) {
            for (const np of e.products) {
              if (!reactantSet.has(np.node_id) && !downstreamSet.has(np.node_id)) {
                downstreamSet.add(np.node_id);
                queue.push(np.node_id);
              }
            }
          }
        }
      }
      for (const nid of downstreamSet) {
        shifts.push({ nodeId: nid, dx, dy: 0 });
      }
    }

    // 催化剂卡片同步横向居中 + 纵向保持约 82px 正圆循环间距（展开中间体后亦维持正圆比例）
    const catDx = Math.round(dx / 2);
    for (const c of edge.catalysts ?? []) {
      if (downstreamSet.has(c.node_id) || reactantSet.has(c.node_id)) continue;
      const cn = nodeMap.get(c.node_id);
      if (!cn) continue;
      const desiredBottom = intTopY - 88;
      const currentBottom = cn.y + CARD_H;
      const catDy = Math.round(desiredBottom - currentBottom);
      if (catDx !== 0 || catDy !== 0) {
        shifts.push({ nodeId: c.node_id, dx: catDx, dy: catDy });
      }
    }

    const shiftMap = new Map(shifts.map((s) => [s.nodeId, s]));
    const nextNodes =
      shifts.length > 0
        ? doc.nodes.map((n) => {
            const mv = shiftMap.get(n.id);
            return mv ? { ...n, x: n.x + mv.dx, y: n.y + mv.dy } : n;
          })
        : doc.nodes;

    set({
      doc: { ...doc, nodes: nextNodes },
      expandedIntermediateShifts: {
        ...expandedIntermediateShifts,
        [edgeId]: { shifts, intCount },
      },
      statusMessage: '已在反应箭头中间展开关键中间体（点击 ^ 收起）',
    });
  },

  playEdge3DTrajectory: async (edgeId) => {
    const { doc } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
    const rNodes = edge.reactants
      .map((r) => nodeMap.get(r.node_id))
      .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0));
    const pNodes = edge.products
      .map((p) => nodeMap.get(p.node_id))
      .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0));
    if (rNodes.length === 0 || pNodes.length === 0) return;

    const expandedReactants: Array<{ node: CanvasNode; copyIdx: number }> = [];
    for (const r of edge.reactants) {
      const rn = nodeMap.get(r.node_id);
      if (!rn || rn.graph.atoms.length === 0) continue;
      const mult = Math.max(1, Math.min(3, Math.round(typeof r.coeff === 'number' && r.coeff > 0 ? r.coeff : 1)));
      for (let c = 0; c < mult; c++) expandedReactants.push({ node: rn, copyIdx: c });
    }
    const expandedProducts: Array<{ node: CanvasNode; copyIdx: number }> = [];
    for (const p of edge.products) {
      const pn = nodeMap.get(p.node_id);
      if (!pn || pn.graph.atoms.length === 0) continue;
      const mult = Math.max(1, Math.min(3, Math.round(typeof p.coeff === 'number' && p.coeff > 0 ? p.coeff : 1)));
      for (let c = 0; c < mult; c++) expandedProducts.push({ node: pn, copyIdx: c });
    }
    if (expandedReactants.length === 0 || expandedProducts.length === 0) return;

    const toSdf = async (node: CanvasNode): Promise<string> => {
      const mol2d = exportV2000Molfile(node.graph, node.title);
      try {
        return await molfileTo3DSdfWorker(mol2d);
      } catch {
        return mol2d;
      }
    };

    try {
      const sdfCache = new Map<string, string>();
      const getSdfCached = async (node: CanvasNode): Promise<string> => {
        const hit = sdfCache.get(node.id);
        if (hit) return hit;
        const val = await toSdf(node);
        sdfCache.set(node.id, val);
        return val;
      };
      const seenCatIds = new Set<string>();
      const cNodes = (edge.catalysts ?? [])
        .map((c) => nodeMap.get(c.node_id))
        .filter((n): n is CanvasNode => {
          if (!n || n.graph.atoms.length === 0 || seenCatIds.has(n.id)) return false;
          seenCatIds.add(n.id);
          return true;
        });
      const [rSdfs, pSdfs, cSdfs] = await Promise.all([
        Promise.all(expandedReactants.map((item) => getSdfCached(item.node))),
        Promise.all(expandedProducts.map((item) => getSdfCached(item.node))),
        Promise.all(cNodes.map((node) => getSdfCached(node))),
      ]);
      const catHint = cNodes.map((n) => n.title).join(' ');
      const mechPlan = buildMechanismPlan({
        title: `${edge.step_label ?? ''} ${edge.reagents_text ?? ''} ${catHint}`.trim(),
        reactantNames: rNodes.map((n) => n.title),
        productNames: pNodes.map((n) => n.title),
      });
      const traj = buildMultiComponentReactionTrajectory({
        reactants: expandedReactants.map((item, i) => ({ sdf: rSdfs[i], title: item.node.title })),
        products: expandedProducts.map((item, i) => ({ sdf: pSdfs[i], title: item.node.title })),
        catalysts: cNodes.map((node, i) => ({ sdf: cSdfs[i], title: node.title })),
        mechanismPlan: mechPlan,
        frameCount: 60,
      });
      if (!traj) return;
      const fullTitle = `${rNodes.map((n) => n.title).join(' + ')} → ${pNodes.map((n) => n.title).join(' + ')}`;
      const curLayout = get().workspaceLayout;
      const nextLayout = applyOpenWidget(curLayout, '3d');
      persistWorkspaceLayout(nextLayout);
      set({
        activeTrajectory: {
          edgeId,
          title: fullTitle,
          trajectory: traj,
          energyProfile: [],
        },
        ...deriveLegacyFlagsFromLayout(nextLayout),
        inspectorTab: '3d',
        statusMessage: `已生成全组分 3D 机理动画：${fullTitle}（${mechPlan.mechanismName}）`,
      });
    } catch {
      // 忽略异常
    }
  },

  refineActiveTrajectoryWithXtbPath: async () => {
    const { activeTrajectory, sandboxConditions, xtbCustomPath, isRefiningTrajectoryXtb } = get();
    if (!activeTrajectory || isRefiningTrajectoryXtb) return;
    const frames = activeTrajectory.trajectory.framesXyz;
    if (frames.length < 2) return;

    const solventMap: Record<string, string | null> = {
      water: 'water',
      anhydrous_thf: 'thf',
      dcm: 'ch2cl2',
      ccl4: 'chcl3',
      toluene: 'toluene',
      acetonitrile: 'acetonitrile',
      dmso: 'dmso',
      dmf: 'dmf',
      protic_alcohol: 'methanol',
      liquid_nh3: 'water',
      neat: null,
    };
    const alpbSolvent = solventMap[sandboxConditions.solvent] ?? null;
    const memKey = `${frames[0].trim()}__${frames[frames.length - 1].trim()}__${alpbSolvent ?? 'gas'}`;
    const cachedTraj = xtbTrajectoryMemCache.get(memKey);
    if (cachedTraj) {
      set({
        activeTrajectory: {
          ...activeTrajectory,
          trajectory: { ...cachedTraj, fromCache: true },
        },
        statusMessage: '命中本地 GFN2-xTB 路径缓存，零耗时切换真实轨迹',
      });
      return;
    }

    set({
      isRefiningTrajectoryXtb: true,
      xtbPathProgress: { percent: 5, message: '正在启动 GFN2-xTB --path 搜索真实 3D 反应路径…', stage: 'started' },
      statusMessage: '正在调用 GFN2-xTB --path 搜索真实 3D 反应路径…',
    });
    let unlisten: (() => void) | null = null;
    try {
      unlisten = await listenXtbPathProgress((ev) => {
        set({
          xtbPathProgress: {
            percent: ev.percent,
            message: ev.message,
            stage: ev.stage,
          },
        });
      });
      const xtbOpts = buildXtbRunOptions(get().computeSettings, 'path', 1);
      const res = await runXtbReactionPath(
        frames[0],
        frames[frames.length - 1],
        0,
        0,
        alpbSolvent,
        xtbCustomPath || undefined,
        xtbOpts
      );
      if (!res.path_xyz) {
        set({
          isRefiningTrajectoryXtb: false,
          xtbPathProgress: null,
          statusMessage: `${res.summary}（未返回 xtbpath 多帧轨迹文件）`,
        });
        return;
      }
      const upgraded = parseMultiFrameXyzToTrajectory(res.path_xyz, activeTrajectory.trajectory, {
        barrierKjMol: res.barrier_kj_mol,
        reactionEnergyKjMol: res.reaction_energy_kj_mol,
        fromCache: Boolean(res.from_cache),
        engineSource: isTauriRuntime() ? 'GFN2-xTB --path' : 'Web-UFF/NEB',
      });
      if (!upgraded) {
        set({
          isRefiningTrajectoryXtb: false,
          xtbPathProgress: null,
          statusMessage: '未能解析 xtbpath.xyz 多帧坐标',
        });
        return;
      }
      if (xtbTrajectoryMemCache.size >= 32) xtbTrajectoryMemCache.clear();
      xtbTrajectoryMemCache.set(memKey, upgraded);
      set({
        isRefiningTrajectoryXtb: false,
        xtbPathProgress: null,
        activeTrajectory: { ...activeTrajectory, trajectory: upgraded },
        statusMessage: upgraded.fromCache
          ? `已加载缓存 ${res.summary}`
          : `已切换至真实 ${res.summary}`,
      });
    } catch (e) {
      set({
        isRefiningTrajectoryXtb: false,
        xtbPathProgress: null,
        statusMessage: `xTB --path 路径搜索未完成：${e instanceof Error ? e.message : String(e)}`,
      });
    } finally {
      if (unlisten) unlisten();
    }
  },

  computeEdgeThermodynamics: async (edgeId, tempK = 298.15, solventOverride, pressureBar) => {
    const state = get();
    const edge = state.doc.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    const nodeMap = new Map(state.doc.nodes.map((n) => [n.id, n]));
    const rNodes = edge.reactants
      .map((r) => nodeMap.get(r.node_id))
      .filter((n): n is CanvasNode => Boolean(n));
    const pNodes = edge.products
      .map((p) => nodeMap.get(p.node_id))
      .filter((n): n is CanvasNode => Boolean(n));
    if (rNodes.length === 0 || pNodes.length === 0) return;

    const effectiveSolvent: SandboxSolvent =
      solventOverride ?? state.sandboxConditions.solvent ?? 'neat';
    const effectivePressure = pressureBar ?? state.sandboxConditions.pressureBar ?? 1.0;

    set((s) => ({
      edgeThermoById: {
        ...s.edgeThermoById,
        [edgeId]: {
          deltaGKjMol: s.edgeThermoById[edgeId]?.deltaGKjMol ?? null,
          deltaGDaggerKjMol: s.edgeThermoById[edgeId]?.deltaGDaggerKjMol ?? null,
          source: s.edgeThermoById[edgeId]?.source ?? 'L1-BDE-Est',
          tempK,
          pressureBar: effectivePressure,
          solvent: effectiveSolvent,
          verdict: '计算中…',
          summary: '正在计算反应热力学 ΔG…',
          loading: true,
        },
      },
    }));

    const productBps = pNodes.map((pn, idx) => ({
      tempKey: `p-${idx}`,
      title: pn.title,
      notes: pn.notes,
      graph: pn.graph,
    }));

    try {
      const report = await runStage2ReactionVerification(
        rNodes,
        productBps,
        {
          equiv: edge.reactants[0]?.equiv ?? 1,
          solvent: effectiveSolvent,
          tempK,
          pressureBar: effectivePressure,
          enableStage2Verify: true,
        },
        {
          mode: 'verify',
          reactantCoeffs: edge.reactants.map((r) => r.coeff),
          productCoeffs: edge.products.map((p) => p.coeff),
          enableReactionT5: false,
          reactionModelEnabled: false,
          reactionModelInstalled: false,
          enableXtbThermo: true,
          xtbAvailable: Boolean(state.capabilities?.xtb?.available),
          xtbCustomPath: state.xtbCustomPath || undefined,
        }
      );
      const dg = report.deltaGKjMol ?? null;
      const verdict =
        dg === null
          ? '未配平/跳过'
          : dg < -10
            ? '自发有利'
            : dg <= 15
              ? '近平衡'
              : '热力学不利';
      // 自由能垒 ΔG‡ 三级保底：优先 xTB-TS 实算 / 酸碱规则 → BEP 线性自由能关系估算（严格遵守 ΔG‡_fwd >= max(0, ΔrG)）
      let resolvedBarrier = report.deltaGDaggerKjMol ?? null;
      let resolvedBarrierSource: EdgeThermoEntry['barrierSource'] =
        resolvedBarrier !== null
          ? report.deltaGSource === 'pKa-Eq'
            ? 'Kinetic-Rule'
            : 'GFN2-xTB-TS'
          : undefined;
      if (resolvedBarrier === null && dg !== null) {
        const bpeRaw = Math.max(18, Math.min(185, 62 + 0.38 * dg));
        const physicalFloor = dg > 0 ? dg + 10 : 0;
        resolvedBarrier = Math.round(Math.max(bpeRaw, physicalFloor) * 10) / 10;
        resolvedBarrierSource = 'BEP-Est';
      } else if (resolvedBarrier !== null && dg !== null && dg > 0 && resolvedBarrier < dg) {
        resolvedBarrier = Math.round((dg + 5) * 10) / 10;
      }
      const computeEyringHalfLife = (dgDag: number | null, tK: number): string | undefined => {
        if (dgDag === null || !Number.isFinite(dgDag)) return undefined;
        const kB = 1.380649e-23;
        const h = 6.62607015e-34;
        const R = 8.314462618;
        const t = Math.max(150, tK);
        const kRate = ((kB * t) / h) * Math.exp(-(dgDag * 1000) / (R * t));
        if (!Number.isFinite(kRate) || kRate <= 0) return '> 10⁶ 年';
        const tHalf = Math.LN2 / kRate;
        if (tHalf < 1e-3) return '瞬时 (<1 ms)';
        if (tHalf < 1) return `${(tHalf * 1000).toFixed(0)} ms`;
        if (tHalf < 60) return `${tHalf.toFixed(1)} s`;
        if (tHalf < 3600) return `${(tHalf / 60).toFixed(1)} min`;
        if (tHalf < 86400) return `${(tHalf / 3600).toFixed(1)} h`;
        if (tHalf < 86400 * 365) return `${(tHalf / 86400).toFixed(1)} 天`;
        return '> 1 年 (极慢)';
      };
      const halfLifeLabel = computeEyringHalfLife(resolvedBarrier, tempK);
      set((s) => ({
        edgeThermoById: {
          ...s.edgeThermoById,
          [edgeId]: {
            deltaGKjMol: dg,
            deltaGDaggerKjMol: resolvedBarrier,
            barrierSource: resolvedBarrierSource,
            halfLifeLabel,
            source: report.deltaGSource ?? 'L1-BDE-Est',
            tempK,
            pressureBar: effectivePressure,
            solvent: effectiveSolvent,
            verdict,
            summary: report.summary,
            loading: false,
          },
        },
        statusMessage: report.summary,
      }));
    } catch (e) {
      set((s) => ({
        edgeThermoById: {
          ...s.edgeThermoById,
          [edgeId]: {
            deltaGKjMol: null,
            deltaGDaggerKjMol: null,
            source: 'L1-BDE-Est',
            tempK,
            pressureBar: effectivePressure,
            solvent: effectiveSolvent,
            verdict: '计算失败',
            summary: e instanceof Error ? e.message : String(e),
            loading: false,
          },
        },
      }));
    }
  },

  clearCanvas: () => {
    const emptyDoc = buildEmptyCanvasDoc();
    const cur = get();
    forgetPersistedFilePath(cur.activeTabId, cur.doc.id);
    const nextTabs = cur.tabs.map((t) =>
      t.id === cur.activeTabId
        ? { ...t, title: emptyDoc.title, doc: emptyDoc, activeNodeId: '', filePath: null }
        : t
    );
    savePersistedWorkspaceTabs(nextTabs, cur.activeTabId, emptyDoc, '');
    set((s) => ({
      undoStack: s.doc.nodes.length > 0 ? [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc] : s.undoStack,
      redoStack: [],
      doc: emptyDoc,
      tabs: nextTabs,
      activeNodeId: '',
      selectedNodeIds: [],
      lastSandboxReport: null,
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

  setNodeStoichRatio: (nodeId, ratio) => {
    const clean =
      typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0
        ? Math.round(ratio * 100) / 100
        : null;
    set((state) => {
      let targetTitle = '';
      const nodes = state.doc.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        targetTitle = n.title;
        return { ...n, stoich_ratio: clean, stoich_mode: 'stoichiometric' as const };
      });
      let markedDirty = 0;
      const edges = state.doc.edges.map((e) => {
        const linked =
          e.reactants.some((r) => r.node_id === nodeId) ||
          e.products.some((p) => p.node_id === nodeId);
        if (!linked) return e;
        markedDirty += 1;
        return { ...e, stoich_dirty: true };
      });
      return {
        doc: syncReagentSourceStoichiometry({ ...state.doc, nodes, edges }),
        statusMessage: clean !== null
          ? `已设置「${targetTitle}」分子数量比例为 ×${clean}${markedDirty > 0 ? '（关联反应箭头已变为虚线，可点击重算/配平）' : ''}`
          : `已将「${targetTitle}」恢复为默认足量（自动配平）${markedDirty > 0 ? '（关联反应箭头已变为虚线，可点击重算/配平）' : ''}`,
      };
    });
  },

  setNodeStoichMode: (nodeId, mode) => {
    set((state) => {
      let targetTitle = '';
      const nodes = state.doc.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        targetTitle = n.title;
        return { ...n, stoich_mode: mode, stoich_ratio: mode === 'excess' ? null : n.stoich_ratio };
      });
      let markedDirty = 0;
      const edges = state.doc.edges.map((e) => {
        const linked =
          e.reactants.some((r) => r.node_id === nodeId) ||
          e.products.some((p) => p.node_id === nodeId);
        if (!linked) return e;
        markedDirty += 1;
        return { ...e, stoich_dirty: true };
      });
      return {
        doc: syncReagentSourceStoichiometry({ ...state.doc, nodes, edges }),
        statusMessage:
          mode === 'excess'
            ? `已设置「${targetTitle}」为过量（excess）${markedDirty > 0 ? '（关联反应箭头已变为虚线，可点击重算/配平）' : ''}`
            : `已将「${targetTitle}」设为足量（按配平系数）${markedDirty > 0 ? '（关联反应箭头已变为虚线，可点击重算/配平）' : ''}`,
      };
    });
  },

  resetAllStoichiometryToDefault: (targetNodeIds) => {
    set((state) => {
      const targetSet =
        targetNodeIds && targetNodeIds.length > 0 ? new Set(targetNodeIds) : null;
      let changedCount = 0;
      const nodes = state.doc.nodes.map((n) => {
        if (targetSet && !targetSet.has(n.id)) return n;
        if (n.stoich_mode !== 'excess' && n.stoich_ratio == null) return n;
        changedCount += 1;
        return { ...n, stoich_mode: 'stoichiometric' as const, stoich_ratio: null };
      });
      if (changedCount === 0) {
        return { statusMessage: '当前所有物质已处于默认足量（自动配平）状态' };
      }
      const edges = state.doc.edges.map((e) => ({ ...e, stoich_dirty: true }));
      return {
        doc: syncReagentSourceStoichiometry({ ...state.doc, nodes, edges }),
        lastSandboxReport: state.lastSandboxReport
          ? { ...state.lastSandboxReport, isStale: true }
          : null,
        statusMessage: `已将 ${changedCount} 个物质恢复为默认足量（自动配平）`,
      };
    });
  },

  autoBalanceAllReactions: async () => {
    const { doc, undoStack } = get();
    const reactionEdges = doc.edges.filter(
      (e) => e.reactants.length > 0 && e.products.length > 0 && e.arrow_kind !== 'nuclear'
    );
    if (reactionEdges.length === 0) {
      set({ statusMessage: '当前画布中没有已绘制的反应，未作改动' });
      return { balancedCount: 0, failedCount: 0 };
    }
    const mergedDoc = mergeDuplicateEdgeProducts(
      doc,
      new Set(reactionEdges.map((e) => e.id))
    );
    const nodeMap = new Map(mergedDoc.nodes.map((n) => [n.id, n]));
    let balancedCount = 0;
    let failedCount = 0;
    const nodeCoeffUpdates = new Map<string, number>();

    const nextEdges = mergedDoc.edges.map((e) => {
      if (e.reactants.length === 0 || e.products.length === 0 || isEffectiveNuclearEdge(e, nodeMap)) return e;
      const rGraphs = e.reactants
        .map((r) => nodeMap.get(r.node_id)?.graph)
        .filter((g): g is ChemGraph => Boolean(g));
      const pGraphs = e.products
        .map((p) => nodeMap.get(p.node_id)?.graph)
        .filter((g): g is ChemGraph => Boolean(g));
      if (rGraphs.length !== e.reactants.length || pGraphs.length !== e.products.length) {
        failedCount += 1;
        return e;
      }
      const res = balanceReactionEquation(rGraphs, pGraphs);
      if (!res.balanced) {
        failedCount += 1;
        return e;
      }
      balancedCount += 1;
      const limIdx = Math.max(0, e.reactants.findIndex((r) => r.is_limiting));
      const limCoeff = res.reactantCoeffs[limIdx] || 1;
      const updatedReactants = e.reactants.map((r, i) => {
        const coeff = res.reactantCoeffs[i];
        nodeCoeffUpdates.set(r.node_id, coeff);
        return {
          ...r,
          coeff,
          equiv: Math.round((coeff / limCoeff) * 1000) / 1000,
        };
      });
      const updatedProducts = e.products.map((p, i) => {
        const coeff = res.productCoeffs[i];
        nodeCoeffUpdates.set(p.node_id, coeff);
        return {
          ...p,
          coeff,
        };
      });
      return {
        ...e,
        stoich_dirty: false,
        missing_reactants: undefined,
        missing_products: undefined,
        stoich_warning: undefined,
        reactants: updatedReactants,
        products: updatedProducts,
      };
    });

    if (balancedCount === 0) {
      set({
        statusMessage: `画布中 ${failedCount} 个反应均无法配平（请检查两端元素是否守恒）`,
      });
      return { balancedCount: 0, failedCount };
    }

    // 仅更新参与已配平反应的卡片计量数，未反应的独立卡片保持不动
    const nextNodes = mergedDoc.nodes.map((n) => {
      const c = nodeCoeffUpdates.get(n.id);
      return c !== undefined
        ? { ...n, stoich_ratio: c, stoich_mode: 'stoichiometric' as const }
        : n;
    });
    const nextDoc: CanvasDocument = {
      ...mergedDoc,
      nodes: nextNodes,
      edges: nextEdges,
    };
    const recomputed = syncReagentSourceStoichiometry(await recomputeCanvasDag(nextDoc));
    set({
      doc: recomputed,
      undoStack: [...undoStack.slice(-(get().undoLimit - 1)), doc],
      redoStack: [],
      statusMessage:
        failedCount === 0
          ? `已为画布中 ${balancedCount} 个反应一键配平（未反应物质保持不变）`
          : `已配平 ${balancedCount} 个反应，另有 ${failedCount} 个反应因元素不守恒未能配平`,
    });
    return { balancedCount, failedCount };
  },

  deleteNode: async (nodeId) => {
    const { doc, activeNodeId, editingNodeId } = get();
    const removedNode = doc.nodes.find((n) => n.id === nodeId);
    const nextNodes = doc.nodes.filter((n) => n.id !== nodeId);
    let removedReactantEdge = false;
    let removedProductEdge = false;
    const rawNextEdges = doc.edges
      .map((e) => {
        const removedR = removedNode
          ? e.reactants
              .filter((r) => r.node_id === nodeId)
              .map((r) => snapshotMissingSpecies(removedNode, r.coeff))
          : [];
        const removedP = removedNode
          ? e.products
              .filter((p) => p.node_id === nodeId)
              .map((p) => snapshotMissingSpecies(removedNode, p.coeff))
          : [];
        const nextR = e.reactants.filter((r) => r.node_id !== nodeId);
        const nextP = e.products.filter((p) => p.node_id !== nodeId);
        const touched = nextR.length !== e.reactants.length || nextP.length !== e.products.length;
        if (removedR.length > 0 && nextR.length > 0 && nextP.length > 0) removedReactantEdge = true;
        if (removedP.length > 0 && nextR.length > 0 && nextP.length > 0) removedProductEdge = true;
        const mergedMissingR = mergeMissingSnapshots(e.missing_reactants, removedR);
        const mergedMissingP = mergeMissingSnapshots(e.missing_products, removedP);
        const warningText =
          mergedMissingR && mergedMissingR.length > 0
            ? `反应物不全：缺少「${mergedMissingR.map((m) => m.title).join('、')}」，点击补齐`
            : mergedMissingP && mergedMissingP.length > 0
              ? `产物不全：缺少「${mergedMissingP.map((m) => m.title).join('、')}」，点击重算可补齐`
              : e.stoich_warning;
        return {
          ...e,
          reactants: nextR.map((r, i) => ({
            ...r,
            is_limiting: nextR.some((x) => x.is_limiting) ? r.is_limiting : i === 0,
          })),
          products: nextP,
          ...(touched
            ? {
                stoich_dirty: true,
                missing_reactants: mergedMissingR,
                missing_products: mergedMissingP,
                stoich_warning: warningText,
              }
            : {}),
        };
      })
      .filter((e) => e.reactants.length > 0 && e.products.length > 0);
    const touchedIds = rawNextEdges.filter((e) => e.stoich_dirty).map((e) => e.id);
    const nextEdges = propagateDirtyEdgesDownstream(rawNextEdges, [], touchedIds);
    const updated =
      nextNodes.length > 0
        ? await recomputeCanvasDag({ ...doc, nodes: nextNodes, edges: nextEdges })
        : { ...doc, nodes: [], edges: [] };
    const nextActive = activeNodeId === nodeId ? (nextNodes[0]?.id ?? '') : activeNodeId;
    const statusMsg =
      nextNodes.length === 0
        ? '已删除节点，当前为空白画布'
        : removedReactantEdge
          ? `已删除反应物「${removedNode?.title ?? ''}」，关联反应箭头已变虚线（反应物不全，可点击箭头一键补齐）`
          : removedProductEdge
            ? `已删除产物「${removedNode?.title ?? ''}」，关联反应箭头已变虚线（产物不全，点击重算可自动补齐）`
            : '已删除节点并刷新合成路线当量';
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: updated,
      activeNodeId: nextActive,
      selectedNodeIds: s.selectedNodeIds.filter((id) => id !== nodeId && nextNodes.some((n) => n.id === id)),
      editingNodeId: editingNodeId === nodeId ? null : editingNodeId,
      statusMessage: statusMsg,
    }));
    void get().refreshActive3D();
  },

  connectNodesWithReaction: async (fromNodeId, toNodeId) => {
    if (fromNodeId === toNodeId) return;
    const { doc, sandboxConditions } = get();
    const solventMap: Record<string, string> = {
      neat: '无溶剂',
      water: '水 H₂O',
      ccl4: 'CCl₄',
      dcm: 'DCM',
      anhydrous_thf: '无水 THF',
      toluene: '甲苯',
      acetonitrile: 'MeCN',
      dmso: 'DMSO',
      dmf: 'DMF',
      protic_alcohol: '醇相 ROH',
      liquid_nh3: '液氨 NH₃(l)',
    };
    const tempC = Math.round((sandboxConditions.tempK - 273.15) * 10) / 10;
    const lightLabel =
      sandboxConditions.lightMode && sandboxConditions.lightMode !== 'dark'
        ? sandboxConditions.wavelengthNm
          ? `光照 ${sandboxConditions.wavelengthNm} nm`
          : `光照 ${sandboxConditions.lightMode.toUpperCase()}`
        : null;
    const condParts = [
      solventMap[sandboxConditions.solvent] ?? sandboxConditions.solvent,
      `${tempC}°C`,
      ...(sandboxConditions.pressureBar && sandboxConditions.pressureBar !== 1
        ? [`${sandboxConditions.pressureBar} bar`]
        : []),
      ...(lightLabel ? [lightLabel] : []),
      ...(sandboxConditions.catalyst?.trim() ? [`催化: ${sandboxConditions.catalyst.trim()}`] : []),
    ];
    const autoConditionsText = condParts.join(' · ');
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
          reagents_text: autoConditionsText,
          mechanism_arrows: [],
        },
      ],
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      statusMessage: `已建立反应连线并自动记录条件（${autoConditionsText}）`,
    }));
  },

  connectSelectedNodesSequentially: async (orderedNodeIds) => {
    const { doc, sandboxConditions } = get();
    const seen = new Set<string>();
    const orderedNodes: CanvasNode[] = [];
    for (const id of orderedNodeIds) {
      if (seen.has(id)) continue;
      const node = doc.nodes.find((n) => n.id === id);
      if (node) {
        seen.add(id);
        orderedNodes.push(node);
      }
    }
    if (orderedNodes.length < 2) return;

    const split = inferSequentialReactionSplit(orderedNodes.map((n) => n.graph));
    const reactantNodes = orderedNodes.slice(0, split.splitIndex);
    const productNodes = orderedNodes.slice(split.splitIndex);

    const solventMap: Record<string, string> = {
      neat: '无溶剂',
      water: '水 H₂O',
      ccl4: 'CCl₄',
      dcm: 'DCM',
      anhydrous_thf: '无水 THF',
      toluene: '甲苯',
      acetonitrile: 'MeCN',
      dmso: 'DMSO',
      dmf: 'DMF',
      protic_alcohol: '醇相 ROH',
      liquid_nh3: '液氨 NH₃(l)',
    };
    const tempC = Math.round((sandboxConditions.tempK - 273.15) * 10) / 10;
    const lightLabel =
      sandboxConditions.lightMode && sandboxConditions.lightMode !== 'dark'
        ? sandboxConditions.wavelengthNm
          ? `光照 ${sandboxConditions.wavelengthNm} nm`
          : `光照 ${sandboxConditions.lightMode.toUpperCase()}`
        : null;
    const condParts = [
      solventMap[sandboxConditions.solvent] ?? sandboxConditions.solvent,
      `${tempC}°C`,
      ...(sandboxConditions.pressureBar && sandboxConditions.pressureBar !== 1
        ? [`${sandboxConditions.pressureBar} bar`]
        : []),
      ...(lightLabel ? [lightLabel] : []),
      ...(sandboxConditions.catalyst?.trim() ? [`催化: ${sandboxConditions.catalyst.trim()}`] : []),
    ];
    const autoConditionsText = condParts.join(' · ');

    // 尝试基于当前反应物与条件自动计算反应机理（算不出则不生成伪机理）
    let computedReport: NonNullable<WorkspaceState['lastSandboxReport']> | null = null;
    let computedAtlasId: string | undefined;
    try {
      const deduced = deduceUniverseSandboxReaction(reactantNodes, sandboxConditions);
      if (deduced.matched) {
        const plan = buildMechanismPlan({
          title: deduced.title,
          reactantNames: reactantNodes.map((n) => n.title),
          productNames: productNodes.map((n) => n.title),
        });
        const ints = buildReactionIntermediates({
          title: deduced.title,
          reactants: reactantNodes.map((n) => ({ title: n.title, graph: n.graph })),
          products: productNodes.map((n) => ({ title: n.title, graph: n.graph })),
        });
        const firstEdge = deduced.newEdges[0];
        computedAtlasId = deduced.atlasId || firstEdge?.atlasId;
        computedReport = {
          title: deduced.title,
          summary: deduced.summary,
          safetyWarning: deduced.safetyWarning,
          conditionsUsed: { ...sandboxConditions },
          mechanismName: plan.mechanismName,
          mechanismStages: plan.stages,
          intermediates: ints,
          competingPathways: deduced.competingPathways,
          stage1ReactantIds: reactantNodes.map((n) => n.id),
          stage1ReagentsText: firstEdge?.reagentsText || autoConditionsText,
          stage1StepLabel: firstEdge?.stepLabel || deduced.title,
          stage1Products: productNodes.map((n) => ({
            title: n.title,
            formula: computeSummary(n.graph).formula,
            notes: n.notes,
            graph: n.graph,
            writtenNodeId: n.id,
          })),
        };
      }
    } catch {
      computedReport = null;
      computedAtlasId = undefined;
    }

    const edgeId = `edge-${Date.now()}`;
    const finalReagentsText = computedReport?.stage1ReagentsText || autoConditionsText;
    const nextDoc: CanvasDocument = {
      ...doc,
      edges: [
        ...doc.edges,
        {
          id: edgeId,
          reactants: reactantNodes.map((n, i) => ({
            node_id: n.id,
            coeff: split.reactantCoeffs[i] ?? 1,
            equiv: split.reactantCoeffs[i] ?? 1,
            mass_g: i === 0 ? 5.0 : null,
            moles_mmol: 0,
            is_limiting: i === 0,
          })),
          products: productNodes.map((n, i) => ({
            node_id: n.id,
            coeff: split.productCoeffs[i] ?? 1,
            equiv: split.productCoeffs[i] ?? 1,
            mass_g: null,
            moles_mmol: 0,
            is_limiting: false,
          })),
          yield_percent: 80,
          reagents_text: finalReagentsText,
          ...(computedReport?.stage1StepLabel ? { step_label: computedReport.stage1StepLabel } : {}),
          ...(computedAtlasId ? { mechanism_atlas_id: computedAtlasId } : {}),
          mechanism_arrows: [],
        },
      ],
    };

    const recomputed = await recomputeCanvasDag(nextDoc);
    const leftNames = reactantNodes.map((n) => n.title).join(' + ');
    const rightNames = productNodes.map((n) => n.title).join(' + ');
    const mechTag = computedReport ? '（已自动识别机理）' : '';
    const summaryMsg = split.balanced
      ? `已顺序连接并记录条件${mechTag}：${leftNames} → ${rightNames}`
      : `已顺序连接并记录条件${mechTag}：${leftNames} → ${rightNames}`;

    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      edgeSandboxReports: computedReport
        ? { ...s.edgeSandboxReports, [edgeId]: { ...computedReport, edgeIds: [edgeId] } }
        : s.edgeSandboxReports,
      statusMessage: summaryMsg,
    }));
    get().flashStatusLight(
      split.balanced ? 'success' : 'warning',
      computedReport ? '已顺序连接并计算机理' : split.balanced ? '已顺序连接并配平' : '已顺序连接（已记录条件）'
    );
  },

  updateEdgeDetailNote: (edgeId, patch) => {
    set((s) => {
      const nextDoc: CanvasDocument = {
        ...s.doc,
        edges: s.doc.edges.map((e) => {
          if (e.id !== edgeId) return e;
          const nextReagents =
            typeof patch.reagents_text === 'string' ? patch.reagents_text.trim() : e.reagents_text;
          const nextTitle =
            typeof patch.custom_title === 'string' ? patch.custom_title.trim() : e.custom_title;
          const nextSummary =
            typeof patch.custom_summary === 'string' ? patch.custom_summary.trim() : e.custom_summary;
          const nextMech =
            typeof patch.custom_mechanism_note === 'string'
              ? patch.custom_mechanism_note.trim()
              : e.custom_mechanism_note;
          return {
            ...e,
            reagents_text: nextReagents,
            custom_title: nextTitle || undefined,
            custom_summary: nextSummary || undefined,
            custom_mechanism_note: nextMech || undefined,
            user_edited: true,
            user_edited_at: new Date().toISOString(),
          };
        }),
      };
      return {
        undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
        redoStack: [],
        doc: nextDoc,
        tabs: s.tabs.map((t) => (t.id === s.activeTabId ? { ...t, doc: nextDoc } : t)),
        statusMessage: '已保存反应详情的手动编辑（顶部已标注「已编辑」）',
      };
    });
    get().flashStatusLight('success', '已保存反应编辑');
  },

  resetEdgeDetailEdits: (edgeId) => {
    set((s) => {
      const nextDoc: CanvasDocument = {
        ...s.doc,
        edges: s.doc.edges.map((e) => {
          if (e.id !== edgeId) return e;
          return {
            ...e,
            custom_title: undefined,
            custom_summary: undefined,
            custom_mechanism_note: undefined,
            user_edited: false,
            user_edited_at: undefined,
          };
        }),
      };
      return {
        undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
        redoStack: [],
        doc: nextDoc,
        tabs: s.tabs.map((t) => (t.id === s.activeTabId ? { ...t, doc: nextDoc } : t)),
        statusMessage: '已清除手动编辑，恢复为自动计算内容',
      };
    });
    get().flashStatusLight('success', '已恢复自动计算内容');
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
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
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
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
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

  updateEdgeStoichEntry: async (edgeId, side, nodeId, patch) => {
    const { doc } = get();
    const coeffChanged = patch.coeff !== undefined || patch.equiv !== undefined;
    const syncedRatio =
      patch.coeff !== undefined
        ? Math.round(Math.max(0.01, patch.coeff) * 100) / 100
        : undefined;
    const mappedEdges = doc.edges.map((e) => {
      if (e.id !== edgeId) return e;
      const limEntry = e.reactants.find((r) => r.is_limiting) ?? e.reactants[0];
      const limCoeff = Math.max(1e-6, limEntry?.coeff || 1);
      if (side === 'reactants') {
        const nextReactants = e.reactants.map((r) => {
          if (patch.is_limiting) {
            if (r.node_id === nodeId) {
              return { ...r, is_limiting: true, equiv: 1.0 };
            }
            return { ...r, is_limiting: false };
          }
          if (r.node_id !== nodeId) return r;
          const nextCoeff = patch.coeff !== undefined ? Math.max(0.01, patch.coeff) : r.coeff;
          const nextEquiv =
            patch.equiv !== undefined
              ? Math.max(0.001, patch.equiv)
              : patch.coeff !== undefined && !r.is_limiting
                ? Math.round((nextCoeff / limCoeff) * 1000) / 1000
                : r.equiv;
          const nextMass = patch.mass_g !== undefined ? Math.max(0.0001, patch.mass_g) : r.mass_g;
          return { ...r, coeff: nextCoeff, equiv: nextEquiv, mass_g: nextMass };
        });
        return {
          ...e,
          reactants: nextReactants,
          ...(coeffChanged ? { stoich_dirty: true } : {}),
        };
      }
      const nextProducts = e.products.map((p) =>
        p.node_id === nodeId
          ? {
              ...p,
              coeff: patch.coeff !== undefined ? Math.max(0.01, patch.coeff) : p.coeff,
            }
          : p
      );
      return {
        ...e,
        products: nextProducts,
        ...(coeffChanged ? { stoich_dirty: true } : {}),
      };
    });
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes:
        syncedRatio !== undefined
          ? doc.nodes.map((n) =>
              n.id === nodeId ? { ...n, stoich_ratio: syncedRatio, stoich_mode: 'stoichiometric' as const } : n
            )
          : doc.nodes,
      edges: coeffChanged ? propagateDirtyEdgesDownstream(mappedEdges, [], [edgeId]) : mappedEdges,
    };
    const recomputed = await recomputeCanvasDag(nextDoc);
    set({
      doc: recomputed,
      statusMessage: '已更新反应化学计量比并实时级联重算投料与理论产量',
    });
  },

  reorderEdgeEntries: (edgeId, side, fromIdx, toIdx) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    set((s) => ({
      doc: {
        ...s.doc,
        edges: s.doc.edges.map((e) => {
          if (e.id !== edgeId) return e;
          const list = [...e[side]];
          if (fromIdx >= list.length || toIdx >= list.length) return e;
          const [item] = list.splice(fromIdx, 1);
          list.splice(toIdx, 0, item);
          return { ...e, [side]: list };
        }),
      },
      statusMessage: `已调整${side === 'reactants' ? '反应物' : '产物'}显示顺序`,
    }));
  },

  reorderEdges: (fromIdx, toIdx) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    set((s) => {
      const nextEdges = [...s.doc.edges];
      if (fromIdx >= nextEdges.length || toIdx >= nextEdges.length) return s;
      const [moved] = nextEdges.splice(fromIdx, 1);
      nextEdges.splice(toIdx, 0, moved);
      return {
        doc: { ...s.doc, edges: nextEdges },
        statusMessage: '已调整反应步骤排列顺序',
      };
    });
  },

  autoBalanceEdge: async (edgeId) => {
    const { doc } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge) return { balanced: false, message: '未找到反应边' };
    const docNodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
    if (isEffectiveNuclearEdge(edge, docNodeMap)) {
      return { balanced: false, message: '核反应边按核子数与电荷守恒，不走化学配平' };
    }
    const mergedDoc = mergeDuplicateEdgeProducts(doc, new Set([edgeId]));
    const mergedEdge = mergedDoc.edges.find((e) => e.id === edgeId);
    if (!mergedEdge) return { balanced: false, message: '未找到反应边' };
    const mergedNodeMap = new Map(mergedDoc.nodes.map((n) => [n.id, n]));
    const rGraphs = mergedEdge.reactants
      .map((r) => mergedNodeMap.get(r.node_id)?.graph)
      .filter((g): g is ChemGraph => Boolean(g));
    const pGraphs = mergedEdge.products
      .map((p) => mergedNodeMap.get(p.node_id)?.graph)
      .filter((g): g is ChemGraph => Boolean(g));
    if (rGraphs.length !== mergedEdge.reactants.length || pGraphs.length !== mergedEdge.products.length) {
      return { balanced: false, message: '部分节点结构缺失' };
    }
    const res = balanceReactionEquation(rGraphs, pGraphs);
    if (!res.balanced) {
      if (mergedDoc !== doc) {
        const recomputedMerged = await recomputeCanvasDag(mergedDoc);
        set({ doc: recomputedMerged, statusMessage: res.message });
      } else {
        set({ statusMessage: res.message });
      }
      return { balanced: false, message: res.message };
    }
    const limIdx = Math.max(0, mergedEdge.reactants.findIndex((r) => r.is_limiting));
    const limCoeff = res.reactantCoeffs[limIdx] || 1;
    const nextDoc: CanvasDocument = {
      ...mergedDoc,
      edges: mergedDoc.edges.map((e) =>
        e.id === edgeId
          ? {
              ...e,
              stoich_dirty: false,
              missing_reactants: undefined,
              missing_products: undefined,
              stoich_warning: undefined,
              reactants: e.reactants.map((r, i) => ({
                ...r,
                coeff: res.reactantCoeffs[i],
                equiv: Math.round((res.reactantCoeffs[i] / limCoeff) * 1000) / 1000,
              })),
              products: e.products.map((p, i) => ({
                ...p,
                coeff: res.productCoeffs[i],
              })),
            }
          : e
      ),
    };
    const balancedEdge = nextDoc.edges.find((e) => e.id === edgeId);
    if (balancedEdge) {
      const coeffMap = new Map<string, number>();
      balancedEdge.reactants.forEach((r) => coeffMap.set(r.node_id, r.coeff));
      balancedEdge.products.forEach((p) => coeffMap.set(p.node_id, p.coeff));
      nextDoc.nodes = nextDoc.nodes.map((n) => {
        const c = coeffMap.get(n.id);
        return c !== undefined ? { ...n, stoich_ratio: c, stoich_mode: 'stoichiometric' as const } : n;
      });
    }
    const recomputed = await recomputeCanvasDag(nextDoc);
    set({
      doc: recomputed,
      statusMessage: res.message,
    });
    return { balanced: true, message: res.message };
  },

  restoreMissingEdgeSpecies: async (edgeId) => {
    const { doc } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    const missingR = edge.missing_reactants ?? [];
    const missingP = edge.missing_products ?? [];
    if (missingR.length === 0 && missingP.length === 0) {
      await get().recalculateEdgeFromStoich(edgeId);
      return;
    }
    const stamp = Date.now();
    const restoredReactantNodes: CanvasNode[] = missingR.map((m, idx) => {
      const id = `node-restored-r-${stamp}-${idx}`;
      const g = cloneGraph(m.graph);
      g.id = id;
      return {
        id,
        title: m.title,
        x: 60,
        y: 120 + idx * 190,
        notes: '',
        iupac_en: m.iupac_en,
        common_name: m.common_name,
        stoich_ratio: m.coeff,
        stoich_mode: 'stoichiometric' as const,
        graph: g,
      };
    });
    const restoredProductNodes: CanvasNode[] = missingP.map((m, idx) => {
      const id = `node-restored-p-${stamp}-${idx}`;
      const g = cloneGraph(m.graph);
      g.id = id;
      return {
        id,
        title: m.title,
        x: 520,
        y: 120 + idx * 190,
        notes: '',
        iupac_en: m.iupac_en,
        common_name: m.common_name,
        stoich_ratio: m.coeff,
        stoich_mode: 'stoichiometric' as const,
        graph: g,
      };
    });
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: [...doc.nodes, ...restoredReactantNodes, ...restoredProductNodes],
      edges: doc.edges.map((e) =>
        e.id === edgeId
          ? {
              ...e,
              reactants: [
                ...e.reactants,
                ...restoredReactantNodes.map((n, idx) => ({
                  node_id: n.id,
                  coeff: missingR[idx]?.coeff ?? 1,
                  equiv: 1,
                  mass_g: null,
                  moles_mmol: 0,
                  is_limiting: false,
                })),
              ],
              products: [
                ...e.products,
                ...restoredProductNodes.map((n, idx) => ({
                  node_id: n.id,
                  coeff: missingP[idx]?.coeff ?? 1,
                  equiv: 1,
                  mass_g: null,
                  moles_mmol: 0,
                  is_limiting: false,
                })),
              ],
              missing_reactants: undefined,
              missing_products: undefined,
              stoich_warning: undefined,
            }
          : e
      ),
    };
    nextDoc.nodes = applyAutoLayoutToNodes(nextDoc);
    const recomputed = await recomputeCanvasDag(nextDoc);
    const restoredLabels = [...missingR, ...missingP].map((m) => m.title).join('、');
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      statusMessage: `已补齐缺失物质（${restoredLabels}），正在重新配平…`,
    }));
    const bal = await get().autoBalanceEdge(edgeId);
    if (bal.balanced) {
      set({
        statusMessage: `已补齐缺失物质（${restoredLabels}）并完成配平，实线已恢复`,
      });
      await get().computeEdgeThermodynamics(edgeId);
      void get().playEdge3DTrajectory(edgeId);
    } else {
      set((s) => ({
        doc: {
          ...s.doc,
          edges: s.doc.edges.map((e) =>
            e.id === edgeId ? { ...e, stoich_dirty: true, stoich_warning: bal.message } : e
          ),
        },
        statusMessage: `已补齐（${restoredLabels}），但仍无法配平：${bal.message}`,
      }));
    }
  },

  recalculateEdgeFromStoich: async (edgeId) => {
    const { doc, sandboxConditions } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge) return;

    // 0. 若该边缺少催化剂且画布上有孤立未连接的催化剂/前驱体（例如删掉原位生成的 FeBr3 后孤立的 Fe），
    //    主动探测 [...反应物, ...孤立节点] 是否构成串联/催化反应；若匹配则清理残缺边并完整重推演。
    if ((edge.catalysts?.length ?? 0) === 0) {
      const connectedIds = new Set<string>();
      for (const e of doc.edges) {
        for (const r of e.reactants) connectedIds.add(r.node_id);
        for (const p of e.products) connectedIds.add(p.node_id);
        for (const c of e.catalysts ?? []) connectedIds.add(c.node_id);
      }
      const orphanNodes = doc.nodes.filter(
        (n) => !connectedIds.has(n.id) && !n.id.startsWith('sb-int-')
      );
      const rNodes = edge.reactants
        .map((r) => doc.nodes.find((n) => n.id === r.node_id))
        .filter((n): n is CanvasNode => Boolean(n));
      if (orphanNodes.length > 0 && rNodes.length > 0) {
        const probe = deduceUniverseSandboxReaction([...rNodes, ...orphanNodes], sandboxConditions);
        if (probe && probe.matched && probe.newEdges.length > 0) {
          const usedOrphanIds = orphanNodes
            .map((o) => o.id)
            .filter(
              (oid) =>
                (probe.catalystNodeIds ?? []).includes(oid) ||
                probe.newEdges.some(
                  (eb) =>
                    eb.reactantRefs.includes(`existing:${oid}`) ||
                    (eb.catalystRefs ?? []).includes(`existing:${oid}`)
                )
            );
          if (usedOrphanIds.length > 0) {
            const dropNodeIds = new Set<string>();
            for (const p of edge.products) {
              if (!p.node_id.startsWith('sb-node-') && !p.node_id.startsWith('sb-casc-')) continue;
              const usedElsewhere = doc.edges.some(
                (other) =>
                  other.id !== edgeId &&
                  (other.reactants.some((r) => r.node_id === p.node_id) ||
                    other.products.some((pr) => pr.node_id === p.node_id) ||
                    (other.catalysts ?? []).some((c) => c.node_id === p.node_id))
              );
              if (!usedElsewhere) dropNodeIds.add(p.node_id);
            }
            const cleanedDoc: CanvasDocument = {
              ...doc,
              nodes: doc.nodes.filter((n) => !dropNodeIds.has(n.id)),
              edges: doc.edges.filter((e) => e.id !== edgeId),
            };
            set({
              doc: cleanedDoc,
              selectedNodeIds: [...rNodes.map((n) => n.id), ...usedOrphanIds],
              expandedIntermediateShifts: {},
            });
            await get().deduceSandboxReactionOnCanvas([...rNodes.map((n) => n.id), ...usedOrphanIds]);
            return;
          }
        }
      }
    }

    const bal = await get().autoBalanceEdge(edgeId);
    if (bal.balanced) {
      await get().computeEdgeThermodynamics(edgeId);
      void get().playEdge3DTrajectory(edgeId);
      return;
    }

    // 1. 若有记录被删掉的反应物：明确提示「反应物不全」，保持虚线不强行洗白，引导一键补齐
    if (edge.missing_reactants && edge.missing_reactants.length > 0) {
      const names = edge.missing_reactants
        .map((m) => (m.formula ? `${m.title}(${m.formula})` : m.title))
        .join('、');
      const warn = `反应物不全：缺少「${names}」，点击补齐`;
      set((state) => ({
        doc: {
          ...state.doc,
          edges: state.doc.edges.map((e) =>
            e.id === edgeId ? { ...e, stoich_dirty: true, stoich_warning: warn } : e
          ),
        },
        statusMessage: `⚠️ 反应物不全：缺少「${names}」，无法配平（点击虚线箭头上的「补齐反应物」可一键恢复并重算）`,
      }));
      return;
    }

    // 2. 若反应物完整但有被删掉的产物：自动补齐被删产物并重算恢复实线
    if (edge.missing_products && edge.missing_products.length > 0) {
      await get().restoreMissingEdgeSpecies(edgeId);
      return;
    }

    // 3. 无删除快照时，按元素守恒差值精准诊断反应物/产物缺失，并尝试自动补齐小分子副产物
    const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
    const rGraphs = edge.reactants
      .map((r) => nodeMap.get(r.node_id)?.graph)
      .filter((g): g is ChemGraph => Boolean(g));
    const pGraphs = edge.products
      .map((p) => nodeMap.get(p.node_id)?.graph)
      .filter((g): g is ChemGraph => Boolean(g));
    const { missingOnReactantSide, missingOnProductSide } = diagnoseElementGap(rGraphs, pGraphs);

    if (missingOnReactantSide.length > 0) {
      const warn = `反应物不全：缺少含 ${missingOnReactantSide.join('、')} 元素的反应物`;
      set((state) => ({
        doc: {
          ...state.doc,
          edges: state.doc.edges.map((e) =>
            e.id === edgeId ? { ...e, stoich_dirty: true, stoich_warning: warn } : e
          ),
        },
        statusMessage: `⚠️ ${warn}，请补齐反应物后再重算（已保留虚线）`,
      }));
      return;
    }

    if (missingOnProductSide.length > 0 && rGraphs.length > 0 && pGraphs.length > 0) {
      const combinedProd: ChemGraph = {
        ...pGraphs[0],
        atoms: pGraphs.flatMap((g, idx) => g.atoms.map((a) => ({ ...a, id: a.id + idx * 1000 }))),
        bonds: pGraphs.flatMap((g, idx) =>
          g.bonds.map((b) => ({
            ...b,
            id: b.id + idx * 1000,
            from: b.from + idx * 1000,
            to: b.to + idx * 1000,
          }))
        ),
      };
      const autoComp = autoCompleteSmallByproducts(rGraphs, combinedProd);
      if (autoComp.balanced && !autoComp.unreactedReactantDetected && autoComp.byproducts.length > 0) {
        const stamp = Date.now();
        const addedNodes: CanvasNode[] = [];
        for (let i = 0; i < autoComp.byproducts.length; i++) {
          const bp = autoComp.byproducts[i];
          try {
            const mol2d = await smilesTo2DMolfileWorker(bp.spec.smiles);
            const bpId = `node-autocomp-${stamp}-${i}`;
            const [, parsed] = await parseMolfileV2000(mol2d, bpId);
            const analyzed = await analyzeGraph(parsed, true);
            const bpGraph = cloneGraph(analyzed.graph);
            bpGraph.id = bpId;
            const sys = resolveStructureNameSync(bpGraph);
            addedNodes.push({
              id: bpId,
              title: sys.nameZh || bp.spec.formula,
              x: 520,
              y: 120 + (edge.products.length + i) * 190,
              iupac_en: sys.nameEn !== 'Empty' ? sys.nameEn : undefined,
              stoich_ratio: bp.coeff,
              stoich_mode: 'stoichiometric' as const,
              graph: bpGraph,
              notes: `重算自动补齐副产物（${bp.spec.formula}）`,
            });
          } catch {
            // 跳过无法解析的副产物
          }
        }
        if (addedNodes.length > 0) {
          const nextDoc: CanvasDocument = {
            ...doc,
            nodes: [...doc.nodes, ...addedNodes],
            edges: doc.edges.map((e) =>
              e.id === edgeId
                ? {
                    ...e,
                    products: [
                      ...e.products,
                      ...addedNodes.map((n, idx) => ({
                        node_id: n.id,
                        coeff: autoComp.byproducts[idx]?.coeff ?? 1,
                        equiv: 1,
                        mass_g: null,
                        moles_mmol: 0,
                        is_limiting: false,
                      })),
                    ],
                  }
                : e
            ),
          };
          nextDoc.nodes = applyAutoLayoutToNodes(nextDoc);
          const recomputed = await recomputeCanvasDag(nextDoc);
          set((s) => ({
            undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
            redoStack: [],
            doc: recomputed,
          }));
          const rebal = await get().autoBalanceEdge(edgeId);
          if (rebal.balanced) {
            set({
              statusMessage: `重算已自动补齐缺失副产物（${addedNodes.map((n) => n.title).join(' + ')}）并恢复实线`,
            });
            await get().computeEdgeThermodynamics(edgeId);
            void get().playEdge3DTrajectory(edgeId);
            return;
          }
        }
      }
      const warn = `产物不全：缺少含 ${missingOnProductSide.join('、')} 元素的产物`;
      set((state) => ({
        doc: {
          ...state.doc,
          edges: state.doc.edges.map((e) =>
            e.id === edgeId ? { ...e, stoich_dirty: true, stoich_warning: warn } : e
          ),
        },
        statusMessage: `⚠️ ${warn}，请补齐产物或重新推演（已保留虚线）`,
      }));
      return;
    }

    const fallbackWarn = `无法配平：${bal.message}`;
    set((state) => ({
      doc: {
        ...state.doc,
        edges: state.doc.edges.map((e) =>
          e.id === edgeId ? { ...e, stoich_dirty: true, stoich_warning: fallbackWarn } : e
        ),
      },
      statusMessage: `⚠️ ${fallbackWarn}，请检查反应物或产物是否完整（已保留虚线）`,
    }));
  },

  recalculateAllDirtyEdges: async () => {
    const { doc } = get();
    const dirtyIds = new Set(doc.edges.filter((e) => e.stoich_dirty).map((e) => e.id));
    if (dirtyIds.size === 0) return { recalculated: 0, balanced: 0 };
    const orderedIds = topologicalSortEdgeIds(doc.edges).filter((id) => dirtyIds.has(id));
    let balanced = 0;
    let incomplete = 0;
    for (const eid of orderedIds) {
      await get().recalculateEdgeFromStoich(eid);
      const afterEdge = get().doc.edges.find((e) => e.id === eid);
      if (afterEdge && !afterEdge.stoich_dirty) {
        balanced += 1;
      } else {
        incomplete += 1;
      }
    }
    const refreshed = await recomputeCanvasDag(get().doc);
    set({
      doc: refreshed,
      statusMessage:
        incomplete > 0
          ? `已完成 ${balanced}/${orderedIds.length} 步重算；另有 ${incomplete} 步因反应物或产物不全未能配平，已保留虚线提示补齐`
          : `已完成全路线 ${orderedIds.length} 步计量级联重算（自动配平 ${balanced} 步），实线已恢复`,
    });
    return { recalculated: orderedIds.length, balanced };
  },

  autoMapEdgeAtoms: (edgeId) => {
    const { doc } = get();
    const edge = doc.edges.find((e) => e.id === edgeId);
    if (!edge) return { mappedCount: 0 };
    const rNodes = edge.reactants
      .map((r) => doc.nodes.find((n) => n.id === r.node_id))
      .filter((n): n is CanvasNode => Boolean(n));
    const pNodes = edge.products
      .map((p) => doc.nodes.find((n) => n.id === p.node_id))
      .filter((n): n is CanvasNode => Boolean(n));
    if (rNodes.length === 0 || pNodes.length === 0) return { mappedCount: 0 };
    const res = computeAtomAtomMapping(
      rNodes.map((n) => n.graph),
      pNodes.map((n) => n.graph)
    );
    const updatedMap = new Map<string, ChemGraph>();
    rNodes.forEach((n, i) => updatedMap.set(n.id, res.reactantGraphs[i]));
    pNodes.forEach((n, i) => updatedMap.set(n.id, res.productGraphs[i]));
    set((st) => ({
      undoStack: [...st.undoStack.slice(-(get().undoLimit - 1)), st.doc],
      redoStack: [],
      doc: {
        ...st.doc,
        nodes: st.doc.nodes.map((n) => (updatedMap.has(n.id) ? { ...n, graph: updatedMap.get(n.id)! } : n)),
      },
      statusMessage: `已完成反应原子-原子映射 (AAM)：共映射 ${res.mappedCount} 对重原子`,
    }));
    return { mappedCount: res.mappedCount };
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
    const { doc, activeNodeId, editingNodeId, computeSettings } = get();
    const targetNode = doc.nodes.find((n) => n.id === activeNodeId);
    if (!targetNode) return;

    void cancelL3Compute();
    let nextGraph = cloneGraph(targetNode.graph);
    mutator(nextGraph);
    sanitizeInvalidStereoBonds(nextGraph);

    // 若设置开启「每步绘制均规范化」，对发生几何/拓扑变动的编辑步立即执行保立体规整 + Kabsch 保朝向 + 锚点原子屏幕锁死
    let stepAutoCleaned = false;
    if (
      computeSettings.autoRegularizeOnEveryEdit &&
      editingNodeId === activeNodeId &&
      nextGraph.atoms.length >= 3 &&
      nextGraph.bonds.length >= 2 &&
      !hasSpecialDrawingFeatures(nextGraph)
    ) {
      const stepChange = detectStepGeometryOrTopologyChange(targetNode.graph, nextGraph);
      if (stepChange.changed) {
        try {
          const refGraph = cloneGraph(nextGraph);
          const hasChiralStereo = refGraph.bonds.some(
            (b) => b.stereo === 'Wedge' || b.stereo === 'Dash'
          );
          const origFormula = computeSummary(refGraph).formula;
          let regularized: ChemGraph | null = null;
          if (hasChiralStereo) {
            try {
              const smi = await graphToSmilesWorker(refGraph);
              if (smi && smi.trim()) {
                const mol2d = await smilesTo2DMolfileWorker(smi);
                const [, parsed] = await parseMolfileV2000(mol2d, refGraph.id);
                if (parsed.atoms.length > 0) {
                  const rebuilt = analyzeGraphLocal(parsed, true).graph;
                  if (computeSummary(rebuilt).formula === origFormula) {
                    regularized = rebuilt;
                    regularized.id = refGraph.id;
                    regularized.sdf_3d = refGraph.sdf_3d;
                    regularized.overlays = refGraph.overlays;
                  }
                }
              }
            } catch {
              // 回退至 clean2DGraphWorker
            }
          }
          if (!regularized) {
            const cleaned = await clean2DGraphWorker(refGraph);
            regularized = cloneGraph(refGraph);
            regularized.atoms.forEach((a) => {
              if (cleaned[a.id]) a.pos_2d = cleaned[a.id];
            });
          }
          const cageApplied = applyCageLayoutToGraph(regularized);
          if (!cageApplied) {
            alignGraph2DKabsch(regularized, refGraph);
            if (stepChange.anchorAtomId !== null && stepChange.anchorPos) {
              shiftGraphToAnchorAtom(regularized, stepChange.anchorAtomId, stepChange.anchorPos);
            }
          }
          nextGraph = regularized;
          stepAutoCleaned = true;
        } catch {
          // 单步规整失败时保留当前编辑结果，不阻塞编辑
        }
      }
    }

    nextGraph.revision = targetNode.graph.revision + 1;
    if (stepAutoCleaned && activeEditorSession && activeEditorSession.nodeId === activeNodeId) {
      activeEditorSession.manualCleanRevision = nextGraph.revision;
    }

    const analyzed = await analyzeGraph(nextGraph, true);
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === activeNodeId ? { ...n, graph: analyzed.graph } : n
      ),
      edges: propagateDirtyEdgesDownstream(doc.edges, [activeNodeId]),
    };
    const recomputed = await recomputeCanvasDag(nextDoc);

    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      draftArrows: [],
      mechanismError: null,
      statusMessage: label || '结构已更新',
    }));
    // 200 ms 防抖同步至多功能查看器（3D 构象 / NMR / pKa / OCL），避免连续点击 2D 编辑时重复重算卡顿
    const win = globalThis as unknown as {
      __cbLiveSync3DTimer?: ReturnType<typeof setTimeout> | null;
      __cbAutoNameTimer?: ReturnType<typeof setTimeout> | null;
    };
    if (win.__cbLiveSync3DTimer) clearTimeout(win.__cbLiveSync3DTimer);
    win.__cbLiveSync3DTimer = setTimeout(() => {
      win.__cbLiveSync3DTimer = null;
      void get().refreshActive3D();
    }, 200);
    // 手绘/编辑分子后自动同步中英文名称（450 ms 防抖）：
    // 1. 占位标题（未命名/新分子/未知）自动回填；
    // 2. 分子式已发生实质变化（如把「乙烷」改画成环戊二烯）时自动刷新，避免残留旧名称。
    const prevFormula = computeSummary(targetNode.graph).formula;
    const nextFormula = computeSummary(analyzed.graph).formula;
    if (analyzed.graph.atoms.length === 0) {
      set((s) => ({
        doc: {
          ...s.doc,
          nodes: s.doc.nodes.map((n) =>
            n.id === activeNodeId
              ? { ...n, title: '未命名分子', iupac_en: undefined, common_name: undefined }
              : n
          ),
        },
      }));
    } else if (
      /^(?:未命名|新分子|未知)/.test(targetNode.title.trim()) ||
      prevFormula !== nextFormula ||
      targetNode.graph.bonds.length !== analyzed.graph.bonds.length
    ) {
      if (win.__cbAutoNameTimer) clearTimeout(win.__cbAutoNameTimer);
      const nid = activeNodeId;
      const expected = targetNode.title;
      const gSnap = analyzed.graph;
      win.__cbAutoNameTimer = setTimeout(() => {
        win.__cbAutoNameTimer = null;
        scheduleNodeNameEnrichment(nid, expected, gSnap, set, true);
      }, 450);
    }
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
      const refGraph = cloneGraph(node.graph);
      const cleanedGhost = sanitizeInvalidStereoBonds(refGraph);
      const hasSpecial = hasSpecialDrawingFeatures(refGraph);
      const hasChiralStereo = refGraph.bonds.some(
        (b) => b.stereo === 'Wedge' || b.stereo === 'Dash'
      );
      const origFormula = computeSummary(refGraph).formula;
      const shouldPreserveOrientation =
        !activeEditorSession ||
        activeEditorSession.nodeId !== activeNodeId ||
        !activeEditorSession.isHandDrawnNew;

      let nextGraph: ChemGraph | null = null;
      if (!hasSpecial && hasChiralStereo) {
        try {
          const smi = await graphToSmilesWorker(refGraph);
          if (smi && smi.trim()) {
            const mol2d = await smilesTo2DMolfileWorker(smi);
            const [, parsed] = await parseMolfileV2000(mol2d, refGraph.id);
            if (parsed.atoms.length > 0) {
              const analyzed = analyzeGraphLocal(parsed, true).graph;
              if (computeSummary(analyzed).formula === origFormula) {
                nextGraph = analyzed;
                nextGraph.id = refGraph.id;
                nextGraph.sdf_3d = refGraph.sdf_3d;
                nextGraph.overlays = refGraph.overlays;
              }
            }
          }
        } catch {
          // 回退至 clean2DGraphWorker
        }
      }

      if (!nextGraph) {
        const cleaned = await clean2DGraphWorker(refGraph);
        nextGraph = cloneGraph(refGraph);
        nextGraph.atoms.forEach((a) => {
          if (cleaned[a.id]) {
            a.pos_2d = cleaned[a.id];
          }
        });
      }

      const cageApplied = applyCageLayoutToGraph(nextGraph);
      if (shouldPreserveOrientation && !cageApplied) {
        alignGraph2DKabsch(nextGraph, refGraph);
      }
      nextGraph.revision = node.graph.revision + 1;
      if (activeEditorSession && activeEditorSession.nodeId === activeNodeId) {
        activeEditorSession.manualCleanRevision = nextGraph.revision;
      }

      set((s) => ({
        undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
        redoStack: [],
        doc: {
          ...s.doc,
          nodes: s.doc.nodes.map((n) =>
            n.id === activeNodeId ? { ...n, graph: nextGraph! } : n
          ),
        },
        statusMessage:
          cleanedGhost > 0
            ? `已立即重排 2D 构型并清理 ${cleanedGhost} 处失效楔/虚线键（可 Ctrl+Z 撤销）`
            : '已立即重排 2D 构型（等键长/等内角、保手性，可 Ctrl+Z 撤销）',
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
      const sysArrow = resolveStructureNameSync(productGraph);
      const arrowTitle =
        sysArrow.nameEn !== 'inorganic species' && sysArrow.nameEn !== 'Empty' && sysArrow.nameZh
          ? sysArrow.nameZh
          : `推演产物 (${res.summary.formula})`;
      const prodNode: CanvasNode = {
        id: prodNodeId,
        title: arrowTitle,
        x: srcNode.x + 360,
        y: srcNode.y + 30,
        iupac_en: sysArrow.nameEn !== 'Empty' ? sysArrow.nameEn : undefined,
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
        undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
        redoStack: [],
        doc: recomputed,
        activeNodeId: prodNodeId,
        editingNodeId: null, // 回到无限画布直观看到左侧反应物 -> 右侧生长出的产物节点与反应边！
        draftArrows: [],
        mechanismError: null,
        statusMessage: `BE 矩阵推演完成（${elapsed} ms）：已在画布右侧自动生长产物节点「${prodNode.title}」（断键 ${res.bonds_broken}，成键 ${res.bonds_formed}）`,
      }));
      void get().refreshActive3D();
      scheduleNodeNameEnrichment(prodNodeId, prodNode.title, productGraph, set);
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
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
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

  toggleLonePairs: () => {
    set((s) => ({ showLonePairs: !s.showLonePairs }));
    persistDisplaySnapshotIfEnabled(get());
  },
  toggleFormalCharges: () => {
    set((s) => ({ showFormalCharges: !s.showFormalCharges }));
    persistDisplaySnapshotIfEnabled(get());
  },
  toggleDelocalizedPi: () => {
    set((s) => ({ showDelocalizedPi: !s.showDelocalizedPi }));
    persistDisplaySnapshotIfEnabled(get());
  },
  setReagentFeedDisplayMode: (mode) => {
    try {
      localStorage.setItem('carbene.reagentFeedMode.v1', mode);
    } catch {
      // ignore
    }
    set({ reagentFeedDisplayMode: mode });
    persistDisplaySnapshotIfEnabled(get());
  },
  setHydrogenDisplayMode: (mode) => {
    try {
      localStorage.setItem('carbene.hDisplayMode.v1', mode);
    } catch {
      // ignore
    }
    set({ hydrogenDisplayMode: mode });
    persistDisplaySnapshotIfEnabled(get());
  },
  setCustomAtomDisplay: (patch) => {
    set((s) => {
      const next = { ...s.customAtomDisplay, ...patch };
      try {
        localStorage.setItem('carbene.customAtomDisplay.v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return { customAtomDisplay: next };
    });
    persistDisplaySnapshotIfEnabled(get());
  },
  setEnabledSuperatoms: (abbrs) => {
    const clean = Array.from(new Set(abbrs));
    try {
      localStorage.setItem('carbene.enabledSuperatoms.v1', JSON.stringify(clean));
    } catch {
      // ignore
    }
    set({ enabledSuperatoms: clean });
  },
  toggleSuperatomAbbr: (abbr) => {
    const cur = get().enabledSuperatoms;
    const next = cur.includes(abbr) ? cur.filter((x) => x !== abbr) : [...cur, abbr];
    try {
      localStorage.setItem('carbene.enabledSuperatoms.v1', JSON.stringify(next));
    } catch {
      // ignore
    }
    set({ enabledSuperatoms: next });
  },
  resetEnabledSuperatoms: () => {
    const next = [...DEFAULT_ENABLED_SUPERATOMS];
    try {
      localStorage.setItem('carbene.enabledSuperatoms.v1', JSON.stringify(next));
    } catch {
      // ignore
    }
    set({ enabledSuperatoms: next });
  },
  toggleNodeSuperatomExpanded: (nodeId) => {
    set((s) => ({
      expandedSuperatomNodeIds: {
        ...s.expandedSuperatomNodeIds,
        [nodeId]: !s.expandedSuperatomNodeIds[nodeId],
      },
    }));
  },
  setHeatmapMode: (mode) => {
    set({ heatmapMode: mode });
    persistDisplaySnapshotIfEnabled(get());
    if (mode === 'fukui-nuc' || mode === 'fukui-elec') {
      const s = get();
      const taskMethod = s.computeSettings.defaultTheoryLevel;
      const taskSolvent = resolveEffectiveMoleculeSolvent(
        s.computeSettings,
        s.sandboxConditions.solvent
      );
      const missingIds = s.doc.nodes
        .filter((n) => {
          if (n.graph.atoms.length === 0) return false;
          if (hasValidFukuiData(n.graph)) return false;
          const fp = computeGraphChemFingerprint(n.graph, taskSolvent, taskMethod);
          return fukuiAttemptedFingerprints.get(n.id) !== fp;
        })
        .map((n) => n.id);
      if (missingIds.length > 0) {
        const isDesktop = isTauriRuntime();
        const maxAuto = s.computeSettings.autoOptimizeMaxAtoms;
        const smallIds: string[] = [];
        const largeNodes: CanvasNode[] = [];
        for (const nid of missingIds) {
          const node = s.doc.nodes.find((n) => n.id === nid);
          if (!node) continue;
          if (!isDesktop || estimateTotalAtomCount(node.graph) <= maxAuto) {
            smallIds.push(nid);
          } else {
            largeNodes.push(node);
          }
        }
        // 大分子（如胆固醇 74 原子）在桌面端超出自动 xTB 上限时，立即用轻量化前线轨道模型补全福井热图，避免卡片长期空白
        if (largeNodes.length > 0) {
          const updatedMap = new Map<string, ChemGraph>();
          for (const node of largeNodes) {
            const nextGraph = cloneGraph(node.graph);
            const lite = runWebLiteXtbEstimate(nextGraph, taskSolvent);
            const nHeavy = nextGraph.atoms.length;
            nextGraph.overlays.fukui_nucleophilic = lite.fukui_nucleophilic.slice(0, nHeavy);
            nextGraph.overlays.fukui_electrophilic = lite.fukui_electrophilic.slice(0, nHeavy);
            updatedMap.set(node.id, nextGraph);
            const fp = computeGraphChemFingerprint(node.graph, taskSolvent, taskMethod);
            fukuiAttemptedFingerprints.set(node.id, fp);
          }
          set((st) => ({
            doc: {
              ...st.doc,
              nodes: st.doc.nodes.map((n) => (updatedMap.has(n.id) ? { ...n, graph: updatedMap.get(n.id)! } : n)),
            },
          }));
        }
        if (smallIds.length > 0) {
          // Web 端（轻量毫秒级近似）或满足上限的节点强制计算福井热图，避免被 autoOptimizeMaxAtoms 静默跳过
          void s.enqueueNodesForOptimization(smallIds, { kind: 'fukui', force: !isDesktop });
        }
      }
    }
  },
  toggleHbdHbaBadges: () => {
    set((s) => ({ showHbdHbaBadges: !s.showHbdHbaBadges }));
    persistDisplaySnapshotIfEnabled(get());
  },
  toggleAtomIds: () => set((s) => ({ showAtomIds: !s.showAtomIds })),
  toggleCipLabels: () => {
    set((s) => ({ showCipLabels: !s.showCipLabels }));
    persistDisplaySnapshotIfEnabled(get());
  },
  setViewportLayoutMode: (mode) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_viewport_layout_mode', mode);
      }
    } catch {
      // ignore
    }
    set({ viewportLayoutMode: mode });
    persistDisplaySnapshotIfEnabled(get());
  },
  setRememberLastWidgets: (enabled) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(REMEMBER_WIDGETS_KEY, enabled ? '1' : '0');
        if (!enabled) localStorage.removeItem(LAST_WIDGETS_KEY);
      }
    } catch {
      // ignore
    }
    set({ rememberLastWidgets: enabled });
    if (enabled) persistWidgetsSnapshotIfEnabled(get());
  },
  setRememberLastDisplay: (enabled) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(REMEMBER_DISPLAY_KEY, enabled ? '1' : '0');
        if (!enabled) localStorage.removeItem(LAST_DISPLAY_KEY);
      }
    } catch {
      // ignore
    }
    set({ rememberLastDisplay: enabled });
    if (enabled) persistDisplaySnapshotIfEnabled(get());
  },
  setAutosaveIntervalSec: (sec) => {
    const safe = Math.max(0, Math.min(3600, Math.round(Number.isFinite(sec) ? sec : 30)));
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(AUTOSAVE_INTERVAL_KEY, String(safe));
      }
    } catch {
      // ignore
    }
    set({ autosaveIntervalSec: safe });
  },
  setAutosaveMaxCount: (count) => {
    const safe = Math.max(1, Math.min(50, Math.round(Number.isFinite(count) ? count : 5)));
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(AUTOSAVE_MAX_COUNT_KEY, String(safe));
      }
    } catch {
      // ignore
    }
    set({ autosaveMaxCount: safe });
  },
  setUnitTemp: (u) => {
    saveExtPrefsPatch({ unitTemp: u });
    set({ unitTemp: u });
  },
  setUnitPressure: (u) => {
    saveExtPrefsPatch({ unitPressure: u });
    set({ unitPressure: u });
  },
  setUnitAmount: (u) => {
    saveExtPrefsPatch({ unitAmount: u });
    set({ unitAmount: u });
  },
  setUnitMass: (u) => {
    saveExtPrefsPatch({ unitMass: u });
    set({ unitMass: u });
  },
  setUnitEnergy: (u) => {
    saveExtPrefsPatch({ unitEnergy: u });
    set({ unitEnergy: u });
  },
  setCloseBehavior: (mode) => {
    saveExtPrefsPatch({ closeBehavior: mode });
    set({ closeBehavior: mode });
  },
  setUndoLimit: (limit) => {
    saveExtPrefsPatch({ undoLimit: limit });
    set((s) => ({
      undoLimit: limit,
      undoStack: s.undoStack.length > limit ? s.undoStack.slice(-limit) : s.undoStack,
    }));
  },
  setAutoLayoutSpacing: (preset) => {
    setAutoLayoutSpacingScale(preset);
    saveExtPrefsPatch({ autoLayoutSpacing: preset });
    set({ autoLayoutSpacing: preset });
  },
  setDefaultJournalPreset: (preset) => {
    saveExtPrefsPatch({ defaultJournalPreset: preset });
    set({ defaultJournalPreset: preset });
  },
  setDefaultExportDpi: (dpi) => {
    saveExtPrefsPatch({ defaultExportDpi: dpi });
    set({ defaultExportDpi: dpi });
  },
  setDefaultExportBg: (bg) => {
    saveExtPrefsPatch({ defaultExportBg: bg });
    set({ defaultExportBg: bg });
  },
  setViewer3dLowPower: (enabled) => {
    saveExtPrefsPatch({ viewer3dLowPower: enabled });
    set({ viewer3dLowPower: enabled });
  },
  resetAllSettings: () => {
    const st = get();
    st.setThemePreset(DEFAULT_THEME_ID);
    st.resetScale();
    st.setViewportLayoutMode('auto');
    st.setCardFormulaMode('condensed');
    st.setCardShowMw(true);
    st.setNameDisplayLocale('zh');
    st.setBondStrokeWidth(1.0);
    st.setCardShowHillFormula(false);
    st.setStatusLightDurationSec(4);
    st.setRememberLastWidgets(true);
    st.setRememberLastDisplay(true);
    st.setAutosaveIntervalSec(30);
    st.setAutosaveMaxCount(5);
    st.setAutoCheckUpdate(true);
    st.setUnitTemp('C');
    st.setUnitPressure('atm');
    st.setUnitAmount('mmol');
    st.setUnitMass('g');
    st.setUnitEnergy('kJ/mol');
    st.setCloseBehavior('ask');
    st.setUndoLimit(100);
    st.setAutoLayoutSpacing('standard');
    st.setDefaultJournalPreset('acs');
    st.setDefaultExportDpi(300);
    st.setDefaultExportBg('white');
    st.setRenderStyle3D('ball-stick');
    st.setViewer3dLowPower(false);
    st.setNetworkProxyMode('system');
    st.setNetworkProxyUrl('');
    st.setModelMirrorMode('auto');
    st.resetModelMirrorUrls();
    st.updateComputeSettings({
      ...DEFAULT_COMPUTE_ENGINE_SETTINGS,
      manualOptEngines: [...DEFAULT_COMPUTE_ENGINE_SETTINGS.manualOptEngines],
    });
  },
  setCardFormulaMode: (mode) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_card_formula_mode', mode);
      }
    } catch {
      // ignore
    }
    set({ cardFormulaMode: mode });
  },
  setCardShowHillFormula: (show) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_card_show_hill', show ? '1' : '0');
      }
    } catch {
      // ignore
    }
    set({ cardShowHillFormula: show });
  },
  setCardShowMw: (show) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_card_show_mw', show ? '1' : '0');
      }
    } catch {
      // ignore
    }
    set({ cardShowMw: show });
  },
  setNameDisplayLocale: (locale) => {
    const normalized: 'zh' | 'en' = locale === 'en' ? 'en' : 'zh';
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_name_display_locale', normalized);
      }
    } catch {
      // ignore
    }
    set({
      locale: normalized,
      nameDisplayLocale: normalized,
      statusMessage: normalized === 'en' ? 'Switched interface language to English' : '已切换界面语言为中文',
    });
  },
  setBondStrokeWidth: (width) => {
    const parsed = Number(width);
    const val = Number.isFinite(parsed) ? parsed : 1.0;
    const clamped = Math.max(0.5, Math.min(2.0, Math.round(val * 10) / 10));
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_bond_stroke_width_v2', String(clamped));
      }
    } catch {
      // ignore
    }
    set({ bondStrokeWidth: clamped });
  },
  setReactionHalfLifeThresholdSec: (seconds) => {
    const clamped = clampReactionHalfLifeThresholdSec(seconds);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_reaction_half_life_threshold_sec', String(clamped));
      }
    } catch {
      // ignore
    }
    set({ reactionHalfLifeThresholdSec: clamped });
  },
  setStatusLightDurationSec: (sec) => {
    const clamped = Math.max(1, Math.min(15, Math.round(Number(sec) || 3)));
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_status_light_duration_sec', String(clamped));
      }
    } catch {
      // ignore
    }
    set({ statusLightDurationSec: clamped });
  },
  flashStatusLight: (tone, text) => {
    const id = Date.now() + Math.random();
    const sec = Math.max(1, Math.min(15, get().statusLightDurationSec || 3));
    const entry: StatusHistoryEntry = { id, timestamp: Date.now(), level: tone, message: text };
    set((s) => ({
      statusLightFlash: { tone, text, id },
      statusHistory: [entry, ...s.statusHistory].slice(0, 100),
    }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        if (get().statusLightFlash?.id === id) {
          set({ statusLightFlash: null });
        }
      }, sec * 1000);
    }
  },
  pushStatusHistory: (level, message) => {
    const entry: StatusHistoryEntry = {
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      level,
      message,
    };
    set((s) => ({
      statusHistory: [entry, ...s.statusHistory].slice(0, 100),
    }));
  },
  clearStatusHistory: () => set({ statusHistory: [] }),
  startBackgroundTask: (id, label, detail, progress) =>
    set((s) => ({
      activeTasks: [
        { id, label, detail, progress, startedAt: Date.now() },
        ...s.activeTasks.filter((t) => t.id !== id),
      ],
    })),
  updateBackgroundTask: (id, patch) =>
    set((s) => ({
      activeTasks: s.activeTasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    })),
  finishBackgroundTask: (id, outcome) => {
    set((s) => ({
      activeTasks: s.activeTasks.filter((t) => t.id !== id),
    }));
    if (outcome) {
      get().flashStatusLight(outcome.tone, outcome.message);
    }
  },
  downloadOnnxModelInBackground: async (modelKey, modelName, hfMirror) => {
    const taskId = `model-dl:${modelKey}`;
    if (get().downloadingModelKeys.includes(modelKey)) return null;
    set((s) => ({
      downloadingModelKeys: [...s.downloadingModelKeys, modelKey],
    }));
    get().startBackgroundTask(taskId, `下载模型 ${modelName}`, '后台下载中，可关闭弹窗继续使用');
    try {
      let st: OnnxSuiteStatus;
      if (modelKey === 'reaction_t5') {
        await get().downloadInt8Model(hfMirror?.trim() || undefined);
        st = await getOnnxSuiteStatus();
      } else {
        const { modelMirrorMode, modelMirrorUrls } = get();
        st = await downloadOnnxSuiteModel(modelKey, {
          mirrorMode: modelMirrorMode,
          mirrorUrls: modelMirrorUrls,
        });
      }
      set({ onnxSuiteStatus: st });
      void Promise.all([get().refreshCapabilities(), get().refreshGraphEditModelStatus()]);
      get().finishBackgroundTask(taskId, { tone: 'success', message: `模型 ${modelName} 已就绪` });
      return st;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().finishBackgroundTask(taskId, { tone: 'error', message: `下载 ${modelName} 失败：${msg.slice(0, 48)}` });
      throw err;
    } finally {
      set((s) => ({
        downloadingModelKeys: s.downloadingModelKeys.filter((k) => k !== modelKey),
      }));
    }
  },
  downloadOnnxTierInBackground: async (tier, label) => {
    const taskId = `model-tier:${tier}`;
    if (get().downloadingModelTier) return null;
    set({ downloadingModelTier: tier });
    get().startBackgroundTask(taskId, `补齐 ${label}`, '后台下载中，关闭窗口不中断');
    try {
      const { modelMirrorMode, modelMirrorUrls } = get();
      const st = await downloadOnnxSuiteTier(tier, {
        mirrorMode: modelMirrorMode,
        mirrorUrls: modelMirrorUrls,
      });
      set({ onnxSuiteStatus: st });
      void Promise.all([get().refreshCapabilities(), get().refreshGraphEditModelStatus()]);
      get().finishBackgroundTask(taskId, {
        tone: 'success',
        message: `${label} 已补齐 (${st.installedCount}/${st.totalCount})`,
      });
      return st;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().finishBackgroundTask(taskId, { tone: 'error', message: `补齐 ${label} 失败：${msg.slice(0, 48)}` });
      throw err;
    } finally {
      set({ downloadingModelTier: null });
    }
  },
  setDocAiChatHistory: (messages) =>
    set((s) => {
      const nextDoc: CanvasDocument = { ...s.doc, aiChatHistory: messages.slice(-80) };
      return {
        doc: nextDoc,
        tabs: s.tabs.map((t) => (t.id === s.activeTabId ? { ...t, doc: nextDoc } : t)),
      };
    }),
  setNetworkProxyMode: (mode) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_network_proxy_mode', mode);
      }
    } catch {
      // ignore
    }
    set({ networkProxyMode: mode });
    void invokeSetNetworkProxy(mode, get().networkProxyUrl);
    void get().persistCurrentConfig();
  },
  setNetworkProxyUrl: (url) => {
    const cleaned = url.trim();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_network_proxy_url', cleaned);
      }
    } catch {
      // ignore
    }
    set({ networkProxyUrl: cleaned });
    void invokeSetNetworkProxy(get().networkProxyMode, cleaned);
    void get().persistCurrentConfig();
  },
  setModelMirrorMode: (mode) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_model_mirror_mode', mode);
      }
    } catch {
      // ignore
    }
    set({ modelMirrorMode: mode });
  },
  setModelMirrorUrls: (urls) => {
    const cleaned = urls.map((u) => u.trim()).filter((u) => u.length > 0);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_model_mirror_urls', JSON.stringify(cleaned));
      }
    } catch {
      // ignore
    }
    set({ modelMirrorUrls: cleaned });
  },
  resetModelMirrorUrls: () => {
    const defaults = [...DEFAULT_MODEL_DOWNLOAD_MIRRORS];
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_model_mirror_urls', JSON.stringify(defaults));
      }
    } catch {
      // ignore
    }
    set({ modelMirrorUrls: defaults });
    void get().persistCurrentConfig();
  },
  setAutoCheckUpdate: (enabled) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_auto_check_update', enabled ? 'true' : 'false');
      }
    } catch {
      // ignore
    }
    set({ autoCheckUpdate: enabled });
    void get().persistCurrentConfig();
  },
  setMinimizeToTray: (enabled) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_minimize_to_tray', enabled ? 'true' : 'false');
      }
    } catch {
      // ignore
    }
    set({ minimizeToTray: enabled });
    import('../services/desktopSystem')
      .then((m) => m.setMinimizeToTrayNative(enabled))
      .catch(() => {});
    void get().persistCurrentConfig();
  },
  openLocalChemFileFromDialog: async () => {
    try {
      const opened = await openChemFile();
      if (!opened) return;
      if (opened.smartGraphJson) {
        try {
          const parsed = JSON.parse(opened.smartGraphJson);
          await get().importGraphAsNewNode(
            opened.fileName.replace(/\.[^.]+$/, ''),
            parsed,
            'Smart-PNG'
          );
          get().flashStatusLight('success', '已打开');
          return;
        } catch {
          // fall through to importRawFile
        }
      }
      await get().importRawFile(
        opened.fileName,
        opened.extension,
        opened.textContent,
        undefined,
        opened.filePath
      );
    } catch (err) {
      console.error('[openLocalChemFileFromDialog] failed:', err);
      get().flashStatusLight('error', '打开失败');
    }
  },
  setHighlightedAtomIds: (ids) => set({ highlightedAtomIds: ids }),
  setInspectorTab: (tab) => {
    const st = get();
    const next = applyOpenWidget(st.workspaceLayout, tab as InspectorWidgetId);
    persistWorkspaceLayout(next);
    set({ ...deriveLegacyFlagsFromLayout(next), inspectorTab: tab });
    persistWidgetsSnapshotIfEnabled(get());
  },
  setCustomCubeData: (cube) => set({ customCubeData: cube }),
  setCustomCubeIsoval: (v) => set({ customCubeIsoval: Math.max(0.002, Math.min(0.2, v)) }),
  toggle3DDrawer: () => {
    get().toggleSlot('right1');
  },
  toggleStoichBar: () => {
    get().toggleWidget('stoich');
  },
  toggleScratchpad: () => {
    get().toggleWidget('scratchpad');
  },
  setShowScratchpad: (open) => {
    get().setWidgetEnabled('scratchpad', open);
  },
  updateDocScratchpad: (patch) =>
    set((s) => {
      const prev: CanvasScratchpad = s.doc.scratchpad ?? { text: '', images: [] };
      const nextPad: CanvasScratchpad = {
        ...prev,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      const nextDoc: CanvasDocument = { ...s.doc, scratchpad: nextPad };
      return {
        doc: nextDoc,
        tabs: s.tabs.map((t) => (t.id === s.activeTabId ? { ...t, doc: nextDoc } : t)),
      };
    }),
  toggleCopilotDrawer: () => {
    get().toggleWidget('copilot');
  },
  toggleBatchDrawer: () => {
    set((s) => ({ showBatchDrawer: !s.showBatchDrawer }));
  },
  setSlotOpen: (slot, open) => {
    const st = get();
    const next = applySetSlotOpen(st.workspaceLayout, slot, open);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
    persistWidgetsSnapshotIfEnabled(get());
  },
  toggleSlot: (slot) => {
    const st = get();
    const isOpen = st.workspaceLayout.slots[slot].open && st.workspaceLayout.layoutMode !== 'fullscreen';
    st.setSlotOpen(slot, !isOpen);
  },
  setSlotMode: (slot, mode) => {
    const st = get();
    const { w, h } = currentViewportSize();
    const next = applySetSlotMode(st.workspaceLayout, slot, mode, w, h);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
    persistWidgetsSnapshotIfEnabled(get());
  },
  updateSlotFloatRect: (slot, rect) => {
    const st = get();
    const next: WorkspaceLayoutSnapshot = {
      ...st.workspaceLayout,
      slots: {
        ...st.workspaceLayout.slots,
        [slot]: { ...st.workspaceLayout.slots[slot], floatRect: rect },
      },
    };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next });
  },
  focusSlotFloat: (slot) => {
    const st = get();
    const entry = st.workspaceLayout.slots[slot];
    if (!entry || entry.mode !== 'floating') return;
    const zIndex = allocateFloatZ(st.workspaceLayout);
    const next: WorkspaceLayoutSnapshot = {
      ...st.workspaceLayout,
      slots: {
        ...st.workspaceLayout.slots,
        [slot]: { ...entry, zIndex },
      },
    };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next });
  },
  openWidget: (id) => {
    const st = get();
    const next = applyOpenWidget(st.workspaceLayout, id);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
    persistWidgetsSnapshotIfEnabled(get());
  },
  closeWidget: (id) => {
    const st = get();
    const next = applySetWidgetEnabled(st.workspaceLayout, id, false);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
    persistWidgetsSnapshotIfEnabled(get());
  },
  toggleWidget: (id) => {
    const st = get();
    const home = WIDGET_HOME_SLOT[id];
    const entry = st.workspaceLayout.widgets[id];
    const isActiveHere =
      entry.status === 'in_slot' &&
      st.workspaceLayout.slots[home].open &&
      st.workspaceLayout.layoutMode !== 'fullscreen' &&
      st.workspaceLayout.slots[home].activeWidget === id;
    if (entry.status === 'floating') {
      st.focusFloatWidget(id);
    } else if (isActiveHere) {
      st.setWidgetEnabled(id, false);
    } else {
      st.openWidget(id);
    }
  },
  setWidgetEnabled: (id, enabled) => {
    const st = get();
    const next = applySetWidgetEnabled(st.workspaceLayout, id, enabled);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
    persistWidgetsSnapshotIfEnabled(get());
  },
  tearOutWidget: (id, initialRect) => {
    const st = get();
    const { w, h } = currentViewportSize();
    const next = applyTearOutWidget(st.workspaceLayout, id, initialRect, w, h);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
    persistWidgetsSnapshotIfEnabled(get());
  },
  dockWidgetBack: (id) => {
    const st = get();
    const next = applyDockWidgetBack(st.workspaceLayout, id);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
    persistWidgetsSnapshotIfEnabled(get());
  },
  focusFloatWidget: (id) => {
    const st = get();
    const entry = st.workspaceLayout.widgets[id];
    if (!entry || entry.status !== 'floating') return;
    const zIndex = allocateFloatZ(st.workspaceLayout);
    const next: WorkspaceLayoutSnapshot = {
      ...st.workspaceLayout,
      widgets: {
        ...st.workspaceLayout.widgets,
        [id]: { ...entry, zIndex },
      },
    };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next });
  },
  updateWidgetFloatRect: (id, rect) => {
    const st = get();
    const entry = st.workspaceLayout.widgets[id];
    if (!entry) return;
    const next: WorkspaceLayoutSnapshot = {
      ...st.workspaceLayout,
      widgets: {
        ...st.workspaceLayout.widgets,
        [id]: { ...entry, floatRect: rect },
      },
    };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next });
  },
  setSlotDockedSize: (slot, size) => {
    const st = get();
    const lim = SLOT_SIZE_LIMITS[slot];
    const nextSize = size === null ? null : Math.max(lim.min, Math.min(lim.max, Math.round(size)));
    const next: WorkspaceLayoutSnapshot = {
      ...st.workspaceLayout,
      slots: {
        ...st.workspaceLayout.slots,
        [slot]: { ...st.workspaceLayout.slots[slot], dockedSize: nextSize },
      },
    };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next });
  },
  setSingleRightSplitRatio: (ratio) => {
    const st = get();
    const clamped = Math.max(0.25, Math.min(0.78, Number.isFinite(ratio) ? ratio : 0.58));
    const next: WorkspaceLayoutSnapshot = { ...st.workspaceLayout, singleRightSplitRatio: clamped };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next });
  },
  setSingleBottomSplitRatio: (ratio) => {
    const st = get();
    const clamped = Math.max(0.45, Math.min(0.78, Number.isFinite(ratio) ? ratio : 0.65));
    const next: WorkspaceLayoutSnapshot = { ...st.workspaceLayout, singleBottomSplitRatio: clamped };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next });
  },
  reorderSlotTabs: (slot, fromId, toId) => {
    if (fromId === toId) return;
    const st = get();
    const prevOrder = [...(st.workspaceLayout.slots[slot].tabOrder ?? SLOT_WIDGET_IDS[slot])];
    const fromIdx = prevOrder.indexOf(fromId);
    const toIdx = prevOrder.indexOf(toId);
    if (fromIdx < 0 || toIdx < 0) return;
    prevOrder.splice(fromIdx, 1);
    prevOrder.splice(toIdx, 0, fromId);
    const next: WorkspaceLayoutSnapshot = {
      ...st.workspaceLayout,
      slots: {
        ...st.workspaceLayout.slots,
        [slot]: { ...st.workspaceLayout.slots[slot], tabOrder: prevOrder },
      },
    };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next });
  },
  recallAllSlotWidgets: (slot) => {
    const st = get();
    const next = applyRecallAllSlotWidgets(st.workspaceLayout, slot);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
    persistWidgetsSnapshotIfEnabled(get());
  },
  setLayoutMode: (mode) => {
    const st = get();
    const next = applySetLayoutMode(st.workspaceLayout, mode);
    persistWorkspaceLayout(next);
    set(deriveLegacyFlagsFromLayout(next));
    persistWidgetsSnapshotIfEnabled(get());
  },
  setStartupLayoutPref: (pref) => {
    const st = get();
    const next: WorkspaceLayoutSnapshot = { ...st.workspaceLayout, startupLayoutPref: pref };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next, startupLayoutPref: pref });
  },
  setCanvasMinWidthPx: (px) => {
    const st = get();
    const clamped = Math.max(300, Math.min(720, Math.round(px)));
    const next: WorkspaceLayoutSnapshot = { ...st.workspaceLayout, canvasMinWidthPx: clamped };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next, canvasMinWidthPx: clamped });
  },
  setAutoComputeDeltaG: (enabled) => {
    const st = get();
    const next: WorkspaceLayoutSnapshot = { ...st.workspaceLayout, autoComputeDeltaG: enabled };
    persistWorkspaceLayout(next);
    set({ workspaceLayout: next, autoComputeDeltaG: enabled });
  },
  setIsomerBatchSize: (size) => {
    const safe: 50 | 100 | 200 = size === 100 || size === 200 ? size : 50;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ISOMER_BATCH_SIZE_KEY, String(safe));
      }
    } catch {}
    set({ isomerBatchSize: safe });
  },
  resetWorkspaceLayout: () => {
    const st = get();
    const cur = st.workspaceLayout;
    const widgets = { ...cur.widgets };
    const slotTouched = new Set<DockSlotId>();
    for (const id of ALL_WIDGET_IDS) {
      if (widgets[id].status === 'floating') {
        widgets[id] = { ...widgets[id], status: 'in_slot' };
        slotTouched.add(WIDGET_HOME_SLOT[id]);
      }
    }
    const slots = { ...cur.slots };
    for (const s of ALL_SLOT_IDS) {
      const wasFloating = slots[s].open && slots[s].mode === 'floating';
      const nextOpen =
        cur.layoutMode === 'fullscreen'
          ? slots[s].open
          : slots[s].open || wasFloating || slotTouched.has(s);
      const inSlotTabs = SLOT_WIDGET_IDS[s].filter((id) => widgets[id].status === 'in_slot');
      const activeWidget =
        slots[s].activeWidget && inSlotTabs.includes(slots[s].activeWidget)
          ? slots[s].activeWidget
          : inSlotTabs[0] ?? null;
      slots[s] = {
        ...slots[s],
        open: nextOpen && inSlotTabs.length > 0,
        mode: 'docked',
        dockedSize: DEFAULT_SLOT_DOCKED_SIZE[s],
        activeWidget,
      };
    }
    const next: WorkspaceLayoutSnapshot = {
      ...cur,
      singleRightSplitRatio: 0.58,
      slots,
      widgets,
    };
    persistWorkspaceLayout(next);
    set({ ...deriveLegacyFlagsFromLayout(next), statusMessage: '已将所有浮窗固定归位并重置默认宽度' });
    persistWidgetsSnapshotIfEnabled(get());
  },
  setDraggingFloatWidgetId: (id) => set({ draggingFloatWidgetId: id }),
  setShowExportModal: (open) => set({ showExportModal: open }),
  setShowEnginesModal: (open) => set({ showEnginesModal: open }),
  setExportModalTab: (t) => set({ exportModalTab: t }),
  openEnginesModal: () => set({ showEnginesModal: true }),
  setPythonCustomPath: (p) => { set({ pythonCustomPath: p }); void get().persistCurrentConfig(); },
  setReactionModelDir: (p) => { set({ reactionModelDir: p }); void get().persistCurrentConfig(); },
  installOfflineReactionDeps: async (pipMirror) => {
    const { reactionModelDir, pythonCustomPath } = get();
    set({
      isInstallingReactionDeps: true,
      statusMessage: '正在安装 Python 依赖 (torch + transformers + sentencepiece)…',
    });
    try {
      const st = await installReactionDeps(reactionModelDir, pythonCustomPath, pipMirror);
      set({
        reactionModelStatus: st,
        isInstallingReactionDeps: false,
        statusMessage: st.depsOk
          ? 'ReactionT5 Python 依赖已安装就绪'
          : st.message,
      });
    } catch (e) {
      set({
        isInstallingReactionDeps: false,
        statusMessage: e instanceof Error ? e.message : '安装 Python 依赖失败',
      });
      throw e;
    }
  },
  setShowThemeModal: (open) => set({ showThemeModal: open }),
  setShowQuickAddModal: (open) =>
    set((s) => ({
      showQuickAddModal: open,
      quickAddInitialTab: open ? s.quickAddInitialTab : 'substances',
    })),
  openQuickAddModal: (tab = 'substances') =>
    set({
      showQuickAddModal: true,
      quickAddInitialTab: tab,
    }),
  toggleFavoriteSubstance: (item) => {
    const key = favoriteSubstanceKey(item);
    const curEntries = get().favoriteEntries;
    const existing = curEntries.find(
      (e) => e.kind === 'substance' && favoriteSubstanceKey(e.payload) === key
    );
    const nextEntries: FavoriteEntry[] = existing
      ? curEntries.filter((e) => e.id !== existing.id)
      : [
          {
            id: item.id || `fav-sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'substance',
            title: item.nameZh,
            subtitle: item.formula || item.nameEn || undefined,
            folder: item.category || undefined,
            createdAt: Date.now(),
            payload: deepCloneJson({
              nameZh: item.nameZh,
              nameEn: item.nameEn,
              smiles: item.smiles,
              formula: item.formula,
              cas: item.cas,
              mw: item.mw,
              category: item.category,
            }),
          },
          ...curEntries,
        ];
    persistAndMirrorFavorites(nextEntries);
    set({
      favoriteEntries: nextEntries,
      favoriteSubstances: deriveLegacyFavoriteSubstances(nextEntries),
      statusMessage: existing ? `已从收藏夹移除「${item.nameZh}」` : `已收藏常用物质「${item.nameZh}」`,
    });
  },
  removeFavoriteSubstance: (key) => {
    const nextEntries = get().favoriteEntries.filter(
      (e) => !(e.kind === 'substance' && favoriteSubstanceKey(e.payload) === key)
    );
    persistAndMirrorFavorites(nextEntries);
    set({
      favoriteEntries: nextEntries,
      favoriteSubstances: deriveLegacyFavoriteSubstances(nextEntries),
    });
  },
  addFavoriteEntry: (rawEntry) => {
    const entry: FavoriteEntry = {
      ...deepCloneJson(rawEntry),
      id: `fav-${rawEntry.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    } as FavoriteEntry;
    const dedupKey = favoriteEntryDedupKey(entry);
    const cur = get().favoriteEntries;
    const existsIdx = cur.findIndex((e) => favoriteEntryDedupKey(e) === dedupKey);
    let nextEntries: FavoriteEntry[];
    if (existsIdx >= 0 && rawEntry.kind !== 'scratchpad') {
      const kept = { ...cur[existsIdx], ...entry, id: cur[existsIdx].id, pinned: cur[existsIdx].pinned };
      nextEntries = [kept, ...cur.filter((_, i) => i !== existsIdx)];
    } else {
      nextEntries = [entry, ...cur];
    }
    persistAndMirrorFavorites(nextEntries);
    set({
      favoriteEntries: nextEntries,
      favoriteSubstances: deriveLegacyFavoriteSubstances(nextEntries),
      statusMessage: `已收藏「${entry.title}」（已同步保存至 data/favorites.json）`,
    });
    return nextEntries[0];
  },
  removeFavoriteEntry: (id) => {
    const nextEntries = get().favoriteEntries.filter((e) => e.id !== id);
    persistAndMirrorFavorites(nextEntries);
    set({
      favoriteEntries: nextEntries,
      favoriteSubstances: deriveLegacyFavoriteSubstances(nextEntries),
    });
  },
  updateFavoriteEntryMeta: (id, patch) => {
    const nextEntries = get().favoriteEntries.map((e) => {
      if (e.id !== id) return e;
      return {
        ...e,
        ...(patch.title !== undefined ? { title: patch.title.trim() || e.title } : {}),
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.folder !== undefined ? { folder: patch.folder } : {}),
        ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
      };
    });
    persistAndMirrorFavorites(nextEntries);
    set({
      favoriteEntries: nextEntries,
      favoriteSubstances: deriveLegacyFavoriteSubstances(nextEntries),
    });
  },
  clearAllFavorites: () => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(FAVORITES_V2_STORAGE_KEY);
        window.localStorage.removeItem(FAVORITES_V1_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
    void saveFavoritesBackupFile(serializeFavoritesExport([]));
    set({
      favoriteEntries: [],
      favoriteSubstances: [],
      statusMessage: '已清空全部收藏记录（含本地 data/favorites.json 备份）',
    });
  },
  exportFavoritesJson: () => serializeFavoritesExport(get().favoriteEntries),
  importFavoritesJson: (rawJson) => {
    const parsed = parseFavoritesImportJson(rawJson);
    if (!parsed.ok) {
      return { ok: false, count: 0, message: parsed.message };
    }
    const merged = mergeFavoriteEntryLists(parsed.entries, get().favoriteEntries);
    persistAndMirrorFavorites(merged);
    set({
      favoriteEntries: merged,
      favoriteSubstances: deriveLegacyFavoriteSubstances(merged),
      statusMessage: `已导入收藏夹，当前共 ${merged.length} 项`,
    });
    return { ok: true, count: parsed.entries.length, message: `成功导入 ${parsed.entries.length} 项，当前共 ${merged.length} 项收藏` };
  },
  favoriteNodeById: (nodeId) => {
    const s = get();
    const node = s.doc.nodes.find((n) => n.id === nodeId);
    if (!node) return { ok: false, message: '未找到指定物质卡片' };
    const summary = computeSummary(node.graph);
    const saved = s.addFavoriteEntry({
      kind: 'substance',
      title: node.title || summary.formula || '未命名物质',
      subtitle: summary.formula || node.iupac_en || undefined,
      folder: '画布收藏',
      payload: {
        nameZh: node.title || summary.formula || '未命名物质',
        nameEn: node.iupac_en,
        smiles: summary.formula || node.title || 'snapshot',
        formula: summary.formula,
        mw: summary.mol_weight,
        graphSnapshot: deepCloneJson(node.graph),
      },
    });
    void graphToSmilesWorker(node.graph)
      .then((smi) => {
        if (!smi) return;
        const cur = get().favoriteEntries;
        const next = cur.map((e) =>
          e.id === saved.id && e.kind === 'substance'
            ? { ...e, payload: { ...e.payload, smiles: smi } }
            : e
        );
        persistAndMirrorFavorites(next);
        set({
          favoriteEntries: next,
          favoriteSubstances: deriveLegacyFavoriteSubstances(next),
        });
      })
      .catch(() => {});
    return { ok: true, message: `已收藏物质「${node.title}」（含完整结构快照）` };
  },
  favoriteEdgeById: (edgeId) => {
    const s = get();
    const edge = s.doc.edges.find((e) => e.id === edgeId);
    if (!edge) return { ok: false, message: '未找到指定反应箭头' };
    const ids = new Set<string>();
    for (const r of edge.reactants) ids.add(r.node_id);
    for (const p of edge.products) ids.add(p.node_id);
    if (edge.catalysts) for (const c of edge.catalysts) ids.add(c.node_id);
    const nodesSnapshot = s.doc.nodes.filter((n) => ids.has(n.id)).map((n) => deepCloneJson(n));
    const rNames = edge.reactants.map((r) => nodesSnapshot.find((n) => n.id === r.node_id)?.title || '?').join(' + ');
    const pNames = edge.products.map((p) => nodesSnapshot.find((n) => n.id === p.node_id)?.title || '?').join(' + ');
    const eqText = `${rNames} → ${pNames}`;
    const title = edge.step_label?.trim() || eqText;
    s.addFavoriteEntry({
      kind: 'reaction',
      title,
      subtitle: eqText,
      folder: '反应收藏',
      payload: {
        equationText: eqText,
        solvent: s.sandboxConditions.solvent,
        tempK: s.sandboxConditions.tempK,
        nodesSnapshot,
        edgesSnapshot: [deepCloneJson(edge)],
      },
    });
    return { ok: true, message: `已收藏反应「${title}」（独立快照，删除原画布不丢失）` };
  },
  favoriteActiveSelection: () => {
    const s = get();
    if (s.selectedNodeIds.length >= 2) {
      const selSet = new Set(s.selectedNodeIds);
      const subEdges = s.doc.edges.filter(
        (e) =>
          e.reactants.some((r) => selSet.has(r.node_id)) &&
          e.products.some((p) => selSet.has(p.node_id))
      );
      if (subEdges.length > 0) {
        const nodesSnapshot = s.doc.nodes.filter((n) => selSet.has(n.id)).map((n) => deepCloneJson(n));
        const eqText = `${nodesSnapshot.length} 物质 · ${subEdges.length} 步反应`;
        s.addFavoriteEntry({
          kind: 'reaction',
          title: subEdges[0].step_label?.trim() || eqText,
          subtitle: eqText,
          folder: '反应路线',
          payload: {
            equationText: eqText,
            solvent: s.sandboxConditions.solvent,
            tempK: s.sandboxConditions.tempK,
            nodesSnapshot,
            edgesSnapshot: subEdges.map((e) => deepCloneJson(e)),
          },
        });
        return { ok: true, message: `已收藏选中反应片段（${nodesSnapshot.length} 物质 / ${subEdges.length} 步）` };
      }
    }
    const targetNodeId = s.activeNodeId || s.selectedNodeIds[0];
    if (targetNodeId) {
      return s.favoriteNodeById(targetNodeId);
    }
    const c = s.sandboxConditions;
    const tempC = (c.tempK - 273.15).toFixed(0);
    s.addFavoriteEntry({
      kind: 'condition',
      title: `${c.solvent} · ${tempC} °C · ${c.pressureBar ?? 1} bar`,
      subtitle: c.lightMode && c.lightMode !== 'dark' ? `光照 ${c.wavelengthNm ?? c.lightMode}` : '热反应条件',
      folder: '常用条件',
      payload: {
        solvent: c.solvent,
        tempK: c.tempK,
        pressureBar: c.pressureBar ?? 1,
        lightMode: c.lightMode ?? 'dark',
        wavelengthNm: c.wavelengthNm ?? null,
        catalyst: c.catalyst,
        equiv: c.equiv,
      },
    });
    return { ok: true, message: '已收藏当前反应条件预设' };
  },
  favoriteCurrentScratchpad: (customTitle) => {
    const s = get();
    const pad = s.doc.scratchpad;
    const notes = pad?.notes ?? [];
    const cards = pad?.cards ?? [];
    const images = pad?.images ?? [];
    const text = (pad?.text ?? '').trim();
    if (notes.length === 0 && cards.length === 0 && images.length === 0 && !text) {
      return { ok: false, message: '当前草稿纸为空，无需收藏' };
    }
    const firstText = (notes.find((n) => n.text?.trim())?.text ?? text).replace(/\s+/g, ' ').trim();
    const previewText = firstText.slice(0, 72) || `${cards.length} 张结构卡 / ${images.length} 张图片`;
    const title = customTitle?.trim() || `${s.doc.title || '草稿'} · ${previewText.slice(0, 18)}`;
    s.addFavoriteEntry({
      kind: 'scratchpad',
      title,
      subtitle: previewText,
      folder: '草稿收藏',
      payload: {
        scratchpadSnapshot: deepCloneJson(pad ?? { text: '', images: [] }),
        previewText,
        noteCount: notes.length,
        cardCount: cards.length,
        imageCount: images.length,
      },
    });
    return { ok: true, message: `已独立收藏草稿「${title}」（删除原项目也不丢失）` };
  },
  restoreFavoriteEntry: async (id) => {
    const s = get();
    const entry = s.favoriteEntries.find((e) => e.id === id);
    if (!entry) return;
    if (entry.kind === 'substance') {
      if (entry.payload.graphSnapshot) {
        const g = deepCloneJson(entry.payload.graphSnapshot);
        const nid = `node-fav-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        g.id = nid;
        const baseX = s.doc.nodes.length > 0 ? Math.max(...s.doc.nodes.map((n) => n.x)) + 340 : 120;
        const baseY = s.doc.nodes.length > 0 ? s.doc.nodes[0].y : 160;
        const newNode: CanvasNode = {
          id: nid,
          title: entry.payload.nameZh,
          notes: entry.note ?? '',
          iupac_en: entry.payload.nameEn,
          x: baseX,
          y: baseY,
          graph: g,
        };
        set((st) => ({
          doc: { ...st.doc, nodes: [...st.doc.nodes, newNode] },
          activeNodeId: nid,
          selectedNodeIds: [nid],
          statusMessage: `已从收藏夹恢复「${entry.payload.nameZh}」至画布`,
        }));
        return;
      }
      await s.insertTemplateSmiles(
        entry.payload.nameZh,
        entry.payload.smiles,
        `CAS ${entry.payload.cas || '—'} | ${entry.payload.formula || '—'}`
      );
      return;
    }
    if (entry.kind === 'reaction') {
      const ts = Date.now();
      const idMap = new Map<string, string>();
      const minX = Math.min(...entry.payload.nodesSnapshot.map((n) => n.x), 0);
      const minY = Math.min(...entry.payload.nodesSnapshot.map((n) => n.y), 0);
      const shiftX = (s.doc.nodes.length > 0 ? Math.max(...s.doc.nodes.map((n) => n.x)) + 360 : 120) - minX;
      const shiftY = (s.doc.nodes.length > 0 ? s.doc.nodes[0].y : 160) - minY;
      const newNodes = entry.payload.nodesSnapshot.map((n, idx) => {
        const cloned = deepCloneJson(n);
        const nid = `node-favr-${ts}-${idx}`;
        idMap.set(n.id, nid);
        cloned.id = nid;
        cloned.graph.id = nid;
        cloned.x = Math.round(n.x + shiftX);
        cloned.y = Math.round(n.y + shiftY);
        return cloned;
      });
      const newEdges = entry.payload.edgesSnapshot.map((e, idx) => {
        const cloned = deepCloneJson(e);
        cloned.id = `edge-favr-${ts}-${idx}`;
        cloned.reactants = cloned.reactants.map((r) => ({ ...r, node_id: idMap.get(r.node_id) ?? r.node_id }));
        cloned.products = cloned.products.map((p) => ({ ...p, node_id: idMap.get(p.node_id) ?? p.node_id }));
        if (cloned.catalysts) {
          cloned.catalysts = cloned.catalysts.map((c) => ({ ...c, node_id: idMap.get(c.node_id) ?? c.node_id }));
        }
        return cloned;
      });
      set((st) => ({
        doc: {
          ...st.doc,
          nodes: [...st.doc.nodes, ...newNodes],
          edges: [...st.doc.edges, ...newEdges],
        },
        selectedNodeIds: newNodes.map((n) => n.id),
        statusMessage: `已从收藏夹铺开反应「${entry.title}」（${newNodes.length} 物质 / ${newEdges.length} 箭头）`,
      }));
      return;
    }
    if (entry.kind === 'condition') {
      const lm = entry.payload.lightMode;
      s.setSandboxConditions({
        solvent: entry.payload.solvent as SandboxSolvent,
        tempK: entry.payload.tempK,
        pressureBar: entry.payload.pressureBar,
        lightMode:
          lm === 'none'
            ? 'dark'
            : lm === 'visible'
              ? 'vis'
              : lm,
        wavelengthNm: entry.payload.wavelengthNm,
        ...(entry.payload.catalyst !== undefined ? { catalyst: entry.payload.catalyst } : {}),
        ...(entry.payload.equiv !== undefined ? { equiv: entry.payload.equiv } : {}),
      });
      set({ statusMessage: `已应用收藏条件：${entry.title}` });
      return;
    }
    if (entry.kind === 'atlas') {
      s.openEncyclopediaAtlasModal({ tab: 'atlas', atlasId: entry.payload.atlasId });
      return;
    }
    if (entry.kind === 'scratchpad') {
      const snap = deepCloneJson(entry.payload.scratchpadSnapshot);
      const cur = s.doc.scratchpad ?? { text: '', images: [] };
      const mergedNotes = [...(cur.notes ?? []), ...(snap.notes ?? [])];
      const mergedCards = [...(cur.cards ?? []), ...(snap.cards ?? [])];
      const mergedImages = [...(cur.images ?? []), ...(snap.images ?? [])];
      const mergedText = [cur.text?.trim(), snap.text?.trim()].filter(Boolean).join('\n\n---\n\n');
      s.updateDocScratchpad({
        text: mergedText,
        notes: mergedNotes,
        cards: mergedCards,
        images: mergedImages,
      });
      s.setShowScratchpad(true);
      set({ statusMessage: `已从收藏夹恢复草稿「${entry.title}」至当前草稿纸` });
    }
  },
  exportUserConfigJson: () => {
    const s = get();
    let effectiveAiConfig = s.aiConfig;
    if (!effectiveAiConfig && typeof localStorage !== 'undefined') {
      try {
        const baseUrl = localStorage.getItem('carbene_ai_url') || '';
        const model = localStorage.getItem('carbene_ai_model') || '';
        const apiKey = localStorage.getItem('carbene_ai_key') || '';
        const presetId = localStorage.getItem('carbene_ai_preset_id') || 'gemini';
        const deployMode = localStorage.getItem('carbene_ai_deploy_mode') === 'local' ? 'local' : 'api';
        const useLocalOnly = localStorage.getItem('carbene_ai_local_only') === 'true';
        const rawCustom = localStorage.getItem('carbene_ai_custom_presets');
        const rawSavedModels = localStorage.getItem('carbene_ai_saved_models');
        const rawSavedEndpoints = localStorage.getItem('carbene_ai_saved_endpoints');
        if (baseUrl || model || apiKey || rawCustom || rawSavedModels || rawSavedEndpoints) {
          effectiveAiConfig = {
            presetId,
            deployMode,
            baseUrl,
            model,
            apiKey,
            useLocalOnly,
            customPresets: rawCustom ? JSON.parse(rawCustom) : undefined,
            savedModelsByPreset: rawSavedModels ? JSON.parse(rawSavedModels) : undefined,
            savedEndpointsByPreset: rawSavedEndpoints ? JSON.parse(rawSavedEndpoints) : undefined,
          };
        }
      } catch {
        // ignore
      }
    }
    const payload = {
      schema: 'carbene-user-config',
      version: 2,
      exportedAt: new Date().toISOString(),
      themeId: s.themeId,
      styleTone: s.styleTone,
      customColors: s.customColors,
      uiScale: s.uiScale,
      textScale: s.textScale,
      viewportLayoutMode: s.viewportLayoutMode,
      cardFormulaMode: s.cardFormulaMode,
      cardShowHillFormula: s.cardShowHillFormula,
      cardShowMw: s.cardShowMw,
      nameDisplayLocale: s.nameDisplayLocale,
      bondStrokeWidth: s.bondStrokeWidth,
      reactionHalfLifeThresholdSec: s.reactionHalfLifeThresholdSec,
      statusLightDurationSec: s.statusLightDurationSec,
      networkProxyMode: s.networkProxyMode,
      networkProxyUrl: s.networkProxyUrl,
      modelMirrorMode: s.modelMirrorMode,
      modelMirrorUrls: s.modelMirrorUrls,
      autoCheckUpdate: s.autoCheckUpdate,
      minimizeToTray: s.minimizeToTray,
      rememberLastWidgets: s.rememberLastWidgets,
      rememberLastDisplay: s.rememberLastDisplay,
      autosaveIntervalSec: s.autosaveIntervalSec,
      autosaveMaxCount: s.autosaveMaxCount,
      unitTemp: s.unitTemp,
      unitPressure: s.unitPressure,
      unitAmount: s.unitAmount,
      unitMass: s.unitMass,
      unitEnergy: s.unitEnergy,
      closeBehavior: s.closeBehavior,
      undoLimit: s.undoLimit,
      autoLayoutSpacing: s.autoLayoutSpacing,
      defaultJournalPreset: s.defaultJournalPreset,
      defaultExportDpi: s.defaultExportDpi,
      defaultExportBg: s.defaultExportBg,
      renderStyle3D: s.renderStyle3D,
      viewer3dLowPower: s.viewer3dLowPower,
      hydrogenDisplayMode: s.hydrogenDisplayMode,
      customAtomDisplay: s.customAtomDisplay,
      enabledSuperatoms: s.enabledSuperatoms,
      showLonePairs: s.showLonePairs,
      showFormalCharges: s.showFormalCharges,
      showDelocalizedPi: s.showDelocalizedPi,
      reagentFeedDisplayMode: s.reagentFeedDisplayMode,
      showCipLabels: s.showCipLabels,
      showHbdHbaBadges: s.showHbdHbaBadges,
      heatmapMode: s.heatmapMode,
      favoriteEntries: s.favoriteEntries,
      favoriteSubstances: s.favoriteSubstances,
      computeSettings: s.computeSettings,
      xtbCustomPath: s.xtbCustomPath,
      obabelCustomPath: s.obabelCustomPath,
      reactionModelEnabled: s.reactionModelEnabled,
      reactionModelDir: s.reactionModelDir,
      pythonCustomPath: s.pythonCustomPath,
      ...(effectiveAiConfig ? { aiConfig: effectiveAiConfig } : {}),
    };
    return JSON.stringify(payload, null, 2);
  },
  importUserConfigJson: (rawJson) => {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, message: '配置文件格式无效' };
      }
      const st = get();
      if (typeof parsed.styleTone === 'string' && (parsed.styleTone === 'vivid' || parsed.styleTone === 'plain')) {
        st.setStyleTone(parsed.styleTone);
      }
      if (parsed.customColors && typeof parsed.customColors === 'object') {
        for (const [k, v] of Object.entries(parsed.customColors as Record<string, unknown>)) {
          if (typeof v === 'string') {
            st.updateCustomColor(k as keyof CustomThemeColors, v);
          }
        }
      }
      if (typeof parsed.themeId === 'string') {
        st.setThemePreset(parsed.themeId);
      }
      if (typeof parsed.uiScale === 'number' && Number.isFinite(parsed.uiScale)) {
        st.setUiScale(parsed.uiScale);
      }
      if (typeof parsed.textScale === 'number' && Number.isFinite(parsed.textScale)) {
        st.setTextScale(parsed.textScale);
      }
      if (
        parsed.viewportLayoutMode === 'auto' ||
        parsed.viewportLayoutMode === 'portrait' ||
        parsed.viewportLayoutMode === 'landscape'
      ) {
        st.setViewportLayoutMode(parsed.viewportLayoutMode);
      }
      if (
        parsed.cardFormulaMode === 'condensed' ||
        parsed.cardFormulaMode === 'molecular' ||
        parsed.cardFormulaMode === 'empirical'
      ) {
        st.setCardFormulaMode(parsed.cardFormulaMode);
      }
      if (typeof parsed.cardShowHillFormula === 'boolean') {
        st.setCardShowHillFormula(parsed.cardShowHillFormula);
      }
      if (typeof parsed.cardShowMw === 'boolean') {
        st.setCardShowMw(parsed.cardShowMw);
      }
      if (parsed.nameDisplayLocale === 'zh' || parsed.nameDisplayLocale === 'en') {
        st.setNameDisplayLocale(parsed.nameDisplayLocale);
      }
      if (typeof parsed.bondStrokeWidth === 'number' && Number.isFinite(parsed.bondStrokeWidth)) {
        st.setBondStrokeWidth(parsed.bondStrokeWidth);
      }
      if (typeof parsed.reactionHalfLifeThresholdSec === 'number' && Number.isFinite(parsed.reactionHalfLifeThresholdSec)) {
        st.setReactionHalfLifeThresholdSec(parsed.reactionHalfLifeThresholdSec);
      }
      if (typeof parsed.statusLightDurationSec === 'number' && Number.isFinite(parsed.statusLightDurationSec)) {
        st.setStatusLightDurationSec(parsed.statusLightDurationSec);
      }
      if (parsed.networkProxyMode === 'none' || parsed.networkProxyMode === 'system' || parsed.networkProxyMode === 'manual') {
        st.setNetworkProxyMode(parsed.networkProxyMode);
      }
      if (typeof parsed.networkProxyUrl === 'string') {
        st.setNetworkProxyUrl(parsed.networkProxyUrl);
      }
      if (parsed.modelMirrorMode === 'auto' || parsed.modelMirrorMode === 'manual' || parsed.modelMirrorMode === 'off') {
        st.setModelMirrorMode(parsed.modelMirrorMode);
      }
      if (Array.isArray(parsed.modelMirrorUrls)) {
        const urls = parsed.modelMirrorUrls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
        if (urls.length > 0) st.setModelMirrorUrls(urls);
      }
      if (
        parsed.hydrogenDisplayMode === 'smart' ||
        parsed.hydrogenDisplayMode === 'all' ||
        parsed.hydrogenDisplayMode === 'hetero' ||
        parsed.hydrogenDisplayMode === 'none' ||
        parsed.hydrogenDisplayMode === 'custom'
      ) {
        st.setHydrogenDisplayMode(parsed.hydrogenDisplayMode);
      }
      if (parsed.customAtomDisplay && typeof parsed.customAtomDisplay === 'object') {
        st.setCustomAtomDisplay(parsed.customAtomDisplay as Partial<CustomAtomDisplayOptions>);
      }
      if (Array.isArray(parsed.enabledSuperatoms)) {
        const list = parsed.enabledSuperatoms.filter((x): x is string => typeof x === 'string');
        st.setEnabledSuperatoms(list);
      }
      const patch: Partial<WorkspaceState> = {};
      if (typeof parsed.showLonePairs === 'boolean') patch.showLonePairs = parsed.showLonePairs;
      if (typeof parsed.showFormalCharges === 'boolean') patch.showFormalCharges = parsed.showFormalCharges;
      if (typeof parsed.showDelocalizedPi === 'boolean') patch.showDelocalizedPi = parsed.showDelocalizedPi;
      if (
        parsed.reagentFeedDisplayMode === 'off' ||
        parsed.reagentFeedDisplayMode === 'repeated' ||
        parsed.reagentFeedDisplayMode === 'all'
      ) {
        st.setReagentFeedDisplayMode(parsed.reagentFeedDisplayMode);
      }
      if (typeof parsed.showCipLabels === 'boolean') patch.showCipLabels = parsed.showCipLabels;
      if (typeof parsed.showHbdHbaBadges === 'boolean') patch.showHbdHbaBadges = parsed.showHbdHbaBadges;
      if (typeof parsed.autoCheckUpdate === 'boolean') {
        st.setAutoCheckUpdate(parsed.autoCheckUpdate);
      }
      if (typeof parsed.minimizeToTray === 'boolean') {
        st.setMinimizeToTray(parsed.minimizeToTray);
      }
      if (typeof parsed.rememberLastWidgets === 'boolean') {
        st.setRememberLastWidgets(parsed.rememberLastWidgets);
      }
      if (typeof parsed.rememberLastDisplay === 'boolean') {
        st.setRememberLastDisplay(parsed.rememberLastDisplay);
      }
      if (typeof parsed.autosaveIntervalSec === 'number') {
        st.setAutosaveIntervalSec(parsed.autosaveIntervalSec);
      }
      if (typeof parsed.autosaveMaxCount === 'number') {
        st.setAutosaveMaxCount(parsed.autosaveMaxCount);
      }
      if (parsed.unitTemp === 'C' || parsed.unitTemp === 'K') st.setUnitTemp(parsed.unitTemp);
      if (parsed.unitPressure === 'atm' || parsed.unitPressure === 'kPa' || parsed.unitPressure === 'bar') {
        st.setUnitPressure(parsed.unitPressure);
      }
      if (parsed.unitAmount === 'mmol' || parsed.unitAmount === 'mol') st.setUnitAmount(parsed.unitAmount);
      if (parsed.unitMass === 'g' || parsed.unitMass === 'mg') st.setUnitMass(parsed.unitMass);
      if (parsed.unitEnergy === 'kJ/mol' || parsed.unitEnergy === 'kcal/mol') st.setUnitEnergy(parsed.unitEnergy);
      if (parsed.closeBehavior === 'ask' || parsed.closeBehavior === 'autosave_exit') {
        st.setCloseBehavior(parsed.closeBehavior);
      }
      if (parsed.undoLimit === 50 || parsed.undoLimit === 100 || parsed.undoLimit === 200) {
        st.setUndoLimit(parsed.undoLimit);
      }
      if (
        parsed.autoLayoutSpacing === 'compact' ||
        parsed.autoLayoutSpacing === 'standard' ||
        parsed.autoLayoutSpacing === 'relaxed'
      ) {
        st.setAutoLayoutSpacing(parsed.autoLayoutSpacing);
      }
      if (
        parsed.defaultJournalPreset === 'acs' ||
        parsed.defaultJournalPreset === 'rsc' ||
        parsed.defaultJournalPreset === 'nature' ||
        parsed.defaultJournalPreset === 'angewandte'
      ) {
        st.setDefaultJournalPreset(parsed.defaultJournalPreset);
      }
      if (parsed.defaultExportDpi === 150 || parsed.defaultExportDpi === 300 || parsed.defaultExportDpi === 600) {
        st.setDefaultExportDpi(parsed.defaultExportDpi);
      }
      if (
        parsed.defaultExportBg === 'transparent' ||
        parsed.defaultExportBg === 'white' ||
        parsed.defaultExportBg === 'theme'
      ) {
        st.setDefaultExportBg(parsed.defaultExportBg);
      }
      if (
        parsed.renderStyle3D === 'ball-stick' ||
        parsed.renderStyle3D === 'stick' ||
        parsed.renderStyle3D === 'sphere'
      ) {
        st.setRenderStyle3D(parsed.renderStyle3D);
      }
      if (typeof parsed.viewer3dLowPower === 'boolean') {
        st.setViewer3dLowPower(parsed.viewer3dLowPower);
      }
      if (parsed.computeSettings && typeof parsed.computeSettings === 'object') {
        const sanitized = sanitizeComputeEngineSettings(
          parsed.computeSettings as Partial<ComputeEngineSettings>
        );
        patch.computeSettings = sanitized;
        void setHardwareAccel(sanitized.hardwareAccel)
          .then((hw) => set({ computeHardwareInfo: hw }))
          .catch(() => {});
      }
      if (typeof parsed.xtbCustomPath === 'string') patch.xtbCustomPath = parsed.xtbCustomPath;
      if (typeof parsed.obabelCustomPath === 'string') patch.obabelCustomPath = parsed.obabelCustomPath;
      if (typeof parsed.reactionModelEnabled === 'boolean') patch.reactionModelEnabled = parsed.reactionModelEnabled;
      if (typeof parsed.reactionModelDir === 'string') patch.reactionModelDir = parsed.reactionModelDir;
      if (typeof parsed.pythonCustomPath === 'string') patch.pythonCustomPath = parsed.pythonCustomPath;
      if (parsed.aiConfig && typeof parsed.aiConfig === 'object') {
        const ac = parsed.aiConfig as PersistedAiConfig;
        patch.aiConfig = ac;
        try {
          const pid = ac.presetId || 'gemini';
          localStorage.setItem('carbene_ai_preset_id', pid);
          localStorage.setItem('carbene_ai_deploy_mode', ac.deployMode || 'api');
          localStorage.setItem('carbene_ai_url', ac.baseUrl || '');
          localStorage.setItem('carbene_ai_model', ac.model || '');
          localStorage.setItem('carbene_ai_key', ac.apiKey || '');
          localStorage.setItem('carbene_ai_local_only', ac.useLocalOnly ? 'true' : 'false');
          if (Array.isArray(ac.customPresets)) {
            localStorage.setItem('carbene_ai_custom_presets', JSON.stringify(ac.customPresets));
          }
          if (ac.savedModelsByPreset && typeof ac.savedModelsByPreset === 'object') {
            localStorage.setItem('carbene_ai_saved_models', JSON.stringify(ac.savedModelsByPreset));
          }
          if (ac.savedEndpointsByPreset && typeof ac.savedEndpointsByPreset === 'object') {
            localStorage.setItem('carbene_ai_saved_endpoints', JSON.stringify(ac.savedEndpointsByPreset));
          }
        } catch {
          // ignore
        }
      }
      if (Array.isArray(parsed.favoriteEntries)) {
        const res = parseFavoritesImportJson(JSON.stringify({ entries: parsed.favoriteEntries }));
        if (res.ok) {
          const merged = mergeFavoriteEntryLists(res.entries, get().favoriteEntries);
          persistAndMirrorFavorites(merged);
          patch.favoriteEntries = merged;
          patch.favoriteSubstances = deriveLegacyFavoriteSubstances(merged);
        }
      } else if (Array.isArray(parsed.favoriteSubstances)) {
        const mig = migrateV1ToV2Entries(parsed.favoriteSubstances as LegacyFavoriteSubstanceItem[]);
        const merged = mergeFavoriteEntryLists(mig, get().favoriteEntries);
        persistAndMirrorFavorites(merged);
        patch.favoriteEntries = merged;
        patch.favoriteSubstances = deriveLegacyFavoriteSubstances(merged);
      }
      set({
        ...patch,
        statusMessage: '已成功导入完整配置文件（含主题、缩放、计算加速、AI 模型源与收藏夹）',
      });
      void get().persistCurrentConfig();
      void get().refreshCapabilities();
      return { ok: true, message: '已成功导入完整配置文件' };
    } catch (e) {
      return {
        ok: false,
        message: `解析配置文件失败：${e instanceof Error ? e.message : String(e)}`,
      };
    }
  },
  setShowEncyclopediaModal: (open) => set({ showEncyclopediaModal: open }),
  openEncyclopediaAtlasModal: (opts) =>
    set({
      showEncyclopediaModal: true,
      encyclopediaModalTab: opts?.tab ?? 'encyclopedia',
      encyclopediaInitialQuery: opts?.query ?? '',
      encyclopediaAtlasId: opts?.atlasId ?? null,
    }),
  setShowOcsrModal: (open) => set({ showOcsrModal: open }),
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
  setShowPredictModal: (open) =>
    set(open ? { showPredictModal: true } : { showPredictModal: false, predictModalSeed: null }),
  setPredictModalSeed: (seed) => set({ predictModalSeed: seed }),
  openPredictWithNodes: async (nodeIds) => {
    const { doc } = get();
    const targetNodes = nodeIds
      .map((id) => doc.nodes.find((n) => n.id === id))
      .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0));
    const smiList: string[] = [];
    for (const n of targetNodes) {
      try {
        const s = await graphToSmilesWorker(n.graph);
        if (s) smiList.push(s);
      } catch {
        // skip unparseable graph
      }
    }
    set({
      predictModalSeed: {
        reactantSmiles: smiList.join('.'),
        reagentText: '',
      },
      showPredictModal: true,
    });
  },
  setShowSandboxModal: (open) => set({ showSandboxModal: open }),
  setShowQuantumModal: (open) => set({ showQuantumModal: open }),
  openQuantumModal: (tab) =>
    set({
      showQuantumModal: true,
      quantumLabInitialTab: tab ?? 'mo',
    }),
  setShowPeriodicModal: (open) => set({ showPeriodicModal: open }),
  setShowRetroModal: (open) => set({ showRetroModal: open }),
  setShowAdcrModal: (open) => set({ showAdcrModal: open }),
  setShowPhaseModal: (open) => set({ showPhaseModal: open }),
  setShowMacroLabModal: (open, nodeIds) =>
    set((st) => ({
      showMacroLabModal: open,
      macroLabNodeIds: open ? (nodeIds !== undefined ? nodeIds : st.macroLabNodeIds) : null,
    })),
  setShowCrystalModal: (open) => set({ showCrystalModal: open }),
  setShowIsomerModal: (open) => set({ showIsomerModal: open }),
  setShowWorkbenchModal: (open) => set({ showWorkbenchModal: open }),
  openWorkbenchModal: (tab) =>
    set({
      showWorkbenchModal: true,
      workbenchInitialTab: tab ?? 'stoich',
    }),
  setShowNuclearModal: (open) =>
    set((st) => ({
      showNuclearModal: open,
      nuclearModalContext: open ? st.nuclearModalContext : null,
    })),
  openNuclearModal: (ctx) =>
    set({
      showNuclearModal: true,
      nuclearModalContext: ctx ?? null,
    }),
  appendReactionNetworkToCanvas: (rawNodes, rawEdges, statusMsg) => {
    if (rawNodes.length === 0) return;
    const { doc, undoStack } = get();
    // 含反应边的写入网络（衰变链、核反应、滴定等）先自动排版，避免卡片重叠与间距不均
    const laidRawNodes =
      rawEdges.length > 0
        ? applyAutoLayoutToNodes({
            ...doc,
            nodes: rawNodes,
            edges: rawEdges,
          })
        : rawNodes;
    const placedNodes = offsetNetworkWithoutOverlap(doc.nodes, laidRawNodes);
    const nextNodes = [...doc.nodes, ...placedNodes];
    const nextEdges = [...doc.edges, ...rawEdges];
    const firstId = placedNodes[0]?.id ?? null;
    set({
      doc: { ...doc, nodes: nextNodes, edges: nextEdges },
      activeNodeId: firstId,
      selectedNodeIds: placedNodes.map((n) => n.id),
      undoStack: [...undoStack.slice(-29), doc],
      redoStack: [],
      statusMessage: statusMsg ?? `已写入 ${placedNodes.length} 个节点与 ${rawEdges.length} 条连线到画布`,
    });
  },
  tagAtomIsotopeOnNode: (nodeId, atomId, atomicNum, massNumber) => {
    const { doc, undoStack } = get();
    const target = doc.nodes.find((n) => n.id === nodeId);
    if (!target) return;
    const nextIso = massNumber != null && massNumber > 0 ? Math.round(massNumber) : null;
    const nextAtoms = target.graph.atoms.map((a) => {
      if (atomId === 'all_matching') {
        return a.atomic_num === atomicNum ? { ...a, isotope: nextIso } : a;
      }
      return a.id === atomId ? { ...a, isotope: nextIso } : a;
    });
    const nextGraph: ChemGraph = {
      ...target.graph,
      revision: (target.graph.revision || 0) + 1,
      atoms: nextAtoms,
    };
    const nextNodes = doc.nodes.map((n) => (n.id === nodeId ? { ...n, graph: nextGraph } : n));
    set({
      doc: { ...doc, nodes: nextNodes },
      undoStack: [...undoStack.slice(-29), doc],
      redoStack: [],
      statusMessage: nextIso
        ? `已将「${target.title}」指定原子标记为质量数 ${nextIso}`
        : `已清除「${target.title}」指定原子同位素标记`,
    });
  },
  insertElementNodeToCanvas: (atomicNum, isotope) => {
    const node = buildElementCanvasNode(atomicNum, isotope);
    get().appendReactionNetworkToCanvas([node], [], `已将 ${node.title} 加入画布`);
  },
  setPendingCifImport: (payload) => set({ pendingCifImport: payload }),
  setPendingExpSpecImport: (payload) => set({ pendingExpSpecImport: payload }),
  replaceNodeGraph: (nodeId, graph, newTitle) => {
    const { doc, undoStack, activeNodeId } = get();
    const target = doc.nodes.find((n) => n.id === nodeId);
    if (!target) return;
    const cloned = cloneGraph(graph);
    cloned.id = nodeId;
    const analyzed = analyzeGraphLocal(cloned, false).graph;
    const nextNodes = doc.nodes.map((n) =>
      n.id === nodeId
        ? {
            ...n,
            title: newTitle?.trim() ? newTitle.trim() : n.title,
            graph: analyzed,
          }
        : n
    );
    set({
      undoStack: [
        ...undoStack.slice(-(get().undoLimit - 1)),
        typeof structuredClone === 'function' ? structuredClone(doc) : (JSON.parse(JSON.stringify(doc)) as CanvasDocument),
      ],
      redoStack: [],
      doc: { ...doc, nodes: nextNodes },
      statusMessage: `已更新「${newTitle?.trim() || target.title}」的分子结构`,
    });
    if (activeNodeId === nodeId) {
      void get().refreshActive3D();
    }
  },
  applyRetrosynthesisToCanvas: async (targetNodeId, route, direction) => {
    const { doc, undoStack } = get();
    const targetNode = doc.nodes.find((n) => n.id === targetNodeId);
    if (!targetNode) return;
    const now = Date.now();
    const resolvePrecursorNode = async (
      nid: string,
      rawGraph: ChemGraph,
      roleHint: string,
      x: number,
      y: number,
      stepNote: string
    ): Promise<CanvasNode> => {
      const analyzed = await analyzeGraph(cloneGraph(rawGraph), true);
      const g = cloneGraph(analyzed.graph);
      g.id = nid;
      applyCageLayoutToGraph(g);
      const formulaPlain = computeSummary(g).formula;
      const sys = generateSystematicNameOffline(g);
      let resolvedTitle =
        (sys.nameZh && sys.nameEn !== 'inorganic species' && sys.nameEn !== 'Empty' ? sys.nameZh : '') ||
        formulaPlain;
      let resolvedIupacEn =
        sys.nameEn && sys.nameEn !== 'Empty' && sys.nameEn !== 'inorganic species' && sys.nameEn !== formulaPlain
          ? sys.nameEn
          : undefined;
      let resolvedCommon: string | undefined;
      let resolvedInchiKey: string | undefined;
      try {
        const hit = await resolveStructureName(g, { allowOnline: false });
        if (
          hit.nameZh &&
          hit.nameEn !== 'inorganic species' &&
          hit.nameEn !== 'Empty' &&
          !isDatabaseRegistryId(hit.nameZh)
        ) {
          resolvedTitle = hit.nameZh;
        }
        if (
          hit.nameEn &&
          hit.nameEn !== 'Empty' &&
          hit.nameEn !== 'inorganic species' &&
          hit.nameEn !== formulaPlain
        ) {
          resolvedIupacEn = hit.nameEn;
        }
        resolvedCommon = formatDistinctCommonName(
          hit.commonNameZh || hit.commonNameEn,
          resolvedTitle,
          resolvedIupacEn
        );
        resolvedInchiKey = hit.inchikey;
      } catch {
        // 回退离线规则名
      }
      return {
        id: nid,
        title: resolvedTitle,
        x: Math.round(x),
        y: Math.round(y),
        notes: `${stepNote}${roleHint ? ` · ${roleHint}` : ''}`,
        iupac_en: resolvedIupacEn,
        common_name: resolvedCommon,
        inchikey: resolvedInchiKey,
        medium_state: resolveMediumState({ title: resolvedTitle, graph: g }),
        graph: g,
      };
    };

    const createdNodes: CanvasNode[] = await Promise.all(
      route.precursors.map((bp, idx) => {
        const nid = `retro-${now}-${idx}`;
        const offsetX = direction === 'retro' ? 420 : -420;
        const offsetY = (idx - (route.precursors.length - 1) / 2) * 280;
        return resolvePrecursorNode(
          nid,
          bp.graph,
          bp.title,
          targetNode.x + offsetX,
          targetNode.y + offsetY,
          `${route.nameZh} (${route.reagents})`
        );
      })
    );
    const newEdge: ReactionEdge =
      direction === 'retro'
        ? {
            id: `edge-retro-${now}`,
            reactants: [{ node_id: targetNode.id, coeff: 1, equiv: 1, mass_g: 1.0, moles_mmol: 5, is_limiting: true }],
            products: createdNodes.map((n) => ({
              node_id: n.id,
              coeff: 1,
              equiv: 1,
              mass_g: null,
              moles_mmol: 5,
              is_limiting: false,
            })),
            yield_percent: route.estimatedYield,
            reagents_text: route.reagents,
            step_label: route.nameZh,
            arrow_kind: 'retrosynthesis',
            mechanism_arrows: [],
          }
        : {
            id: `edge-fwd-${now}`,
            reactants: createdNodes.map((n, idx) => ({
              node_id: n.id,
              coeff: 1,
              equiv: 1,
              mass_g: idx === 0 ? 1.0 : null,
              moles_mmol: 5,
              is_limiting: idx === 0,
            })),
            products: [
              {
                node_id: targetNode.id,
                coeff: 1,
                equiv: 1,
                mass_g: null,
                moles_mmol: 5,
                is_limiting: false,
              },
            ],
            yield_percent: route.estimatedYield,
            reagents_text: route.reagents,
            step_label: route.nameZh,
            arrow_kind: 'forward',
            mechanism_arrows: [],
          };
    const nextRaw: CanvasDocument = {
      ...doc,
      nodes: [...doc.nodes, ...createdNodes],
      edges: [...doc.edges, newEdge],
    };
    const recomputed = await recomputeCanvasDag(nextRaw);
    const positionedDoc: CanvasDocument = {
      ...recomputed,
      nodes: applyAutoLayoutToNodes(recomputed),
    };
    set({
      doc: positionedDoc,
      undoStack: [...undoStack.slice(-(get().undoLimit - 1)), doc],
      redoStack: [],
      statusMessage: `已铺开「${route.nameZh}」(${direction === 'retro' ? '逆合成 ⇒' : '正向合成 →'})，原子经济性 ${route.atomEconomyPct}%`,
    });
  },
  applyMultiStepRetrosynthesisToCanvas: async (targetNodeId, multiRoute, direction) => {
    const { doc, undoStack } = get();
    const targetNode = doc.nodes.find((n) => n.id === targetNodeId);
    if (!targetNode) return;
    const now = Date.now();
    const pendingNodes: Array<{
      nid: string;
      graph: ChemGraph;
      roleHint: string;
      x: number;
      y: number;
      stepNote: string;
    }> = [];
    const createdEdges: ReactionEdge[] = [];
    let seq = 0;

    const traverse = (treeNode: MultiStepRetroRoute['root'], canvasNodeId: string, depth: number) => {
      const step = treeNode.chosenStep;
      if (!step || treeNode.children.length === 0) return;

      const childCanvasIds: string[] = [];
      treeNode.children.forEach((ch, idx) => {
        const nid = `mretro-${now}-${seq++}`;
        const dirSign = direction === 'retro' ? 1 : -1;
        pendingNodes.push({
          nid,
          graph: ch.graph,
          roleHint: ch.title,
          x: Math.round(targetNode.x + dirSign * (depth + 1) * 420),
          y: Math.round(targetNode.y + (idx - (treeNode.children.length - 1) / 2) * 280),
          stepNote: `${step.nameZh} (${step.reagents})`,
        });
        childCanvasIds.push(nid);
      });

      const edgeId = `edge-mretro-${now}-${seq++}`;
      createdEdges.push(
        direction === 'retro'
          ? {
              id: edgeId,
              reactants: [{ node_id: canvasNodeId, coeff: 1, equiv: 1, mass_g: depth === 0 ? 1.0 : null, moles_mmol: 5, is_limiting: true }],
              products: childCanvasIds.map((id) => ({
                node_id: id,
                coeff: 1,
                equiv: 1,
                mass_g: null,
                moles_mmol: 5,
                is_limiting: false,
              })),
              yield_percent: step.estimatedYield,
              reagents_text: step.reagents,
              step_label: step.nameZh,
              arrow_kind: 'retrosynthesis',
              mechanism_arrows: [],
            }
          : {
              id: edgeId,
              reactants: childCanvasIds.map((id, idx) => ({
                node_id: id,
                coeff: 1,
                equiv: 1,
                mass_g: idx === 0 ? 1.0 : null,
                moles_mmol: 5,
                is_limiting: idx === 0,
              })),
              products: [{ node_id: canvasNodeId, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 5, is_limiting: false }],
              yield_percent: step.estimatedYield,
              reagents_text: step.reagents,
              step_label: step.nameZh,
              arrow_kind: 'forward',
              mechanism_arrows: [],
            }
      );

      treeNode.children.forEach((ch, idx) => {
        traverse(ch, childCanvasIds[idx], depth + 1);
      });
    };

    traverse(multiRoute.root, targetNode.id, 0);
    if (createdEdges.length === 0) return;

    const createdNodes: CanvasNode[] = await Promise.all(
      pendingNodes.map(async (item) => {
        const analyzed = await analyzeGraph(cloneGraph(item.graph), true);
        const g = cloneGraph(analyzed.graph);
        g.id = item.nid;
        applyCageLayoutToGraph(g);
        const formulaPlain = computeSummary(g).formula;
        const sys = generateSystematicNameOffline(g);
        let resolvedTitle =
          (sys.nameZh && sys.nameEn !== 'inorganic species' && sys.nameEn !== 'Empty' ? sys.nameZh : '') ||
          formulaPlain;
        let resolvedIupacEn =
          sys.nameEn && sys.nameEn !== 'Empty' && sys.nameEn !== 'inorganic species' && sys.nameEn !== formulaPlain
            ? sys.nameEn
            : undefined;
        let resolvedCommon: string | undefined;
        let resolvedInchiKey: string | undefined;
        try {
          const hit = await resolveStructureName(g, { allowOnline: false });
          if (
            hit.nameZh &&
            hit.nameEn !== 'inorganic species' &&
            hit.nameEn !== 'Empty' &&
            !isDatabaseRegistryId(hit.nameZh)
          ) {
            resolvedTitle = hit.nameZh;
          }
          if (
            hit.nameEn &&
            hit.nameEn !== 'Empty' &&
            hit.nameEn !== 'inorganic species' &&
            hit.nameEn !== formulaPlain
          ) {
            resolvedIupacEn = hit.nameEn;
          }
          resolvedCommon = formatDistinctCommonName(
            hit.commonNameZh || hit.commonNameEn,
            resolvedTitle,
            resolvedIupacEn
          );
          resolvedInchiKey = hit.inchikey;
        } catch {
          // 回退离线规则名
        }
        return {
          id: item.nid,
          title: resolvedTitle,
          x: item.x,
          y: item.y,
          notes: `${item.stepNote}${item.roleHint ? ` · ${item.roleHint}` : ''}`,
          iupac_en: resolvedIupacEn,
          common_name: resolvedCommon,
          inchikey: resolvedInchiKey,
          medium_state: resolveMediumState({ title: resolvedTitle, graph: g }),
          graph: g,
        };
      })
    );

    const nextRaw: CanvasDocument = {
      ...doc,
      nodes: [...doc.nodes, ...createdNodes],
      edges: [...doc.edges, ...createdEdges],
    };
    const recomputed = await recomputeCanvasDag(nextRaw);
    const positionedDoc: CanvasDocument = {
      ...recomputed,
      nodes: applyAutoLayoutToNodes(recomputed),
    };
    set({
      doc: positionedDoc,
      undoStack: [...undoStack.slice(-(get().undoLimit - 1)), doc],
      redoStack: [],
      statusMessage: `已铺开完整 ${createdEdges.length} 步${direction === 'retro' ? '逆合成树 (⇒)' : '正向合成路线 (→)'}，共生成 ${createdNodes.length} 个中间体/前体节点`,
    });
  },
  setOrbitalOverlay3D: (mode) => set({ orbitalOverlay3D: mode, selectedMoIndex3D: null }),
  setSelectedMoIndex3D: (idx) => set({ selectedMoIndex3D: idx }),
  setShow2dFmoOverlay: (v) => set({ show2dFmoOverlay: v }),
  toggle2dFmoOverlay: () => set((s) => ({ show2dFmoOverlay: !s.show2dFmoOverlay })),
  setActiveTrajectory: (traj) => {
    set((s) => ({
      activeTrajectory: traj,
      show3DDrawer: traj ? true : s.show3DDrawer,
      statusMessage: traj ? `已加载 3D 反应路径动画：${traj.title}` : '已退出 3D 反应动画',
    }));
    if (
      traj &&
      traj.trajectory.engineSource !== 'GFN2-xTB --path' &&
      get().computeSettings.trajectoryPathMode === 'auto' &&
      isTauriRuntime()
    ) {
      queueMicrotask(() => {
        const cur = get();
        if (cur.activeTrajectory === traj && !cur.isRefiningTrajectoryXtb) {
          void cur.refineActiveTrajectoryWithXtbPath();
        }
      });
    }
  },

  persistCurrentConfig: async () => {
    try {
      await saveAppConfigJson(get().exportUserConfigJson());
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
      const favBackupRaw = await loadFavoritesBackupFile();
      if (favBackupRaw) {
        const parsedFav = parseFavoritesImportJson(favBackupRaw);
        if (parsedFav.ok && parsedFav.entries.length > 0) {
          const mergedFav = mergeFavoriteEntryLists(get().favoriteEntries, parsedFav.entries);
          if (mergedFav.length !== get().favoriteEntries.length) {
            savePersistedFavoriteEntries(mergedFav);
            set({
              favoriteEntries: mergedFav,
              favoriteSubstances: deriveLegacyFavoriteSubstances(mergedFav),
            });
          }
        }
      }
    } catch {
      // ignore favorites backup load errors
    }
    try {
      const raw = await loadAppConfigJson();
      if (!raw) return;
      const cfg = JSON.parse(raw) as Partial<{
        themeId: string;
        styleTone: StyleTone;
        uiScale: number;
        textScale: number;
        customColors: CustomThemeColors;
        xtbCustomPath: string;
        obabelCustomPath: string;
        computeSettings: Partial<ComputeEngineSettings>;
        reactionModelEnabled: boolean;
        reactionModelDir: string;
        pythonCustomPath: string;
        aiConfig: PersistedAiConfig;
      }>;
      const nextThemeId = cfg.themeId || get().themeId;
      const nextCustom = { ...get().customColors, ...(cfg.customColors || {}) };
      const resolved = resolveTheme(nextThemeId, nextCustom);
      const nextStyleTone: StyleTone =
        cfg.styleTone === 'vivid' || cfg.styleTone === 'plain'
          ? cfg.styleTone
          : get().styleTone || resolved.styleTone || 'vivid';
      const nextUiScale = Math.min(
        UI_SCALE_MAX,
        Math.max(UI_SCALE_MIN, Number(cfg.uiScale ?? get().uiScale) || 1)
      );
      const nextTextScale = Math.min(
        TEXT_SCALE_MAX,
        Math.max(TEXT_SCALE_MIN, Number(cfg.textScale ?? get().textScale) || 1)
      );
      applyThemeToDocument(resolved, nextStyleTone);
      applyScaleToDocument(nextUiScale, nextTextScale);
      savePersistedTheme({
        themeId: nextThemeId,
        styleTone: nextStyleTone,
        customColors: nextCustom,
        uiScale: nextUiScale,
        textScale: nextTextScale,
      });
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
      const hydratedComputeSettings = sanitizeComputeEngineSettings(
        cfg.computeSettings ?? get().computeSettings
      );
      set({
        themeId: nextThemeId,
        styleTone: nextStyleTone,
        customColors: nextCustom,
        uiScale: nextUiScale,
        textScale: nextTextScale,
        xtbCustomPath: cfg.xtbCustomPath ?? get().xtbCustomPath,
        obabelCustomPath: cfg.obabelCustomPath ?? get().obabelCustomPath,
        computeSettings: hydratedComputeSettings,
        reactionModelEnabled: Boolean(cfg.reactionModelEnabled),
        reactionModelDir: cfg.reactionModelDir ?? '',
        pythonCustomPath: cfg.pythonCustomPath ?? '',
        aiConfig: hydratedAiConfig ?? get().aiConfig,
      });
      void setHardwareAccel(hydratedComputeSettings.hardwareAccel)
        .then((hw) => set({ computeHardwareInfo: hw }))
        .catch(() => {});
      void get().refreshComputeMeta();
    } catch {
      // ignore malformed config
    }
  },

  exportAppConfig: async () => {
    const payload = get().exportUserConfigJson();
    await saveTextFile('carbene-config.json', 'Carbene 完整配置文件', ['json'], payload);
    set({ statusMessage: '已导出完整配置文件 carbene-config.json（含外观、计算加速、AI 模型源与收藏夹）' });
  },

  importAppConfig: async () => {
    const raw = await importConfigFile();
    if (!raw) return;
    const res = get().importUserConfigJson(raw);
    set({ statusMessage: res.message });
  },

  exportWorkspaceDocument: async () => {
    await get().saveCurrentProjectAs();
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
      const [st, ge] = await Promise.all([
        getReactionModelStatus(reactionModelDir, pythonCustomPath),
        getGraphEditModelStatus().catch(() => null),
      ]);
      set((s) => ({
        reactionModelStatus: st,
        graphEditModelStatus: ge ?? s.graphEditModelStatus,
        reactionModelEnabled: st.installed ? true : s.reactionModelEnabled,
      }));
    } catch {
      // ignore
    }
  },
  refreshGraphEditModelStatus: async () => {
    try {
      const ge = await getGraphEditModelStatus();
      set({ graphEditModelStatus: ge });
    } catch {
      // ignore
    }
  },
  refreshOnnxSuiteStatus: async () => {
    try {
      const st = await getOnnxSuiteStatus();
      set({ onnxSuiteStatus: st });
    } catch {
      // ignore
    }
  },
  downloadGraphEditModel: async (opts) => {
    set({ statusMessage: '正在安装轻量化 GraphEdit-BE ONNX 图编辑扩展…' });
    const stopGe = trackDownloadProgress();
    try {
      const ge = await downloadGraphEditModel({
        mirrorPrefix: opts?.mirrorPrefix,
        localPath: opts?.localPath,
      });
      stopGe();
      set({
        graphEditModelStatus: ge,
        statusMessage: ge.onnxReady
          ? `GraphEdit-BE ONNX 扩展已就绪（${ge.modelPath}）`
          : ge.message,
      });
    } catch (err) {
      stopGe();
      set({
        statusMessage: `GraphEdit-BE ONNX 安装失败：${err instanceof Error ? err.message : String(err)}`,
      });
      throw err;
    }
  },
  installObabelEngine: async (opts) => {
    const { obabelCustomPath } = get();
    set({ statusMessage: '正在安装 OpenBabel…' });
    const stopOb = trackDownloadProgress();
    try {
      const res = await installObabelEngine({
        customPath: obabelCustomPath || undefined,
        mirrorPrefix: opts?.mirrorPrefix,
      });
      stopOb();
      await get().refreshCapabilities();
      set({
        statusMessage: res.available
          ? `OpenBabel 已就绪（${res.binary_path ?? 'obabel'}）`
          : res.message,
      });
    } catch (err) {
      stopOb();
      set({
        statusMessage: `OpenBabel 安装失败：${err instanceof Error ? err.message : String(err)}`,
      });
      throw err;
    }
  },

  downloadInt8Model: async (mirrorPrefix) => {
    const { reactionModelDir } = get();
    set({ statusMessage: '正在下载 ReactionT5 INT8 模型，约 152 MB…' });
    const stopT5p = trackDownloadProgress();
    try {
      const dir = await downloadInt8Model(reactionModelDir, mirrorPrefix);
      stopT5p();
      const st = await getReactionModelStatus(reactionModelDir, get().pythonCustomPath);
      set({
        reactionModelStatus: st,
        reactionModelEnabled: true,
        statusMessage: `ReactionT5 INT8 模型已就绪（${dir}），全程离线推理`,
      });
      void get().persistCurrentConfig();
      void get().refreshCapabilities();
    } catch (err) {
      stopT5p();
      set({
        statusMessage: `INT8 模型下载失败：${err instanceof Error ? err.message : String(err)}`,
      });
      throw err;
    }
  },
  exportReactionModelOnnx: async () => {
    const { reactionModelDir, pythonCustomPath } = get();
    set({ statusMessage: '正在导出 ONNX INT8 量化模型（首次约 1-2 分钟）…' });
    try {
      const dir = await exportReactionModelOnnx(reactionModelDir, pythonCustomPath);
      set({
        statusMessage: `ONNX INT8 模型已导出到 ${dir}，后续推理将自动使用（快约 6 倍）`,
      });
      void get().refreshCapabilities();
    } catch (err) {
      set({
        statusMessage: `ONNX 导出失败：${err instanceof Error ? err.message : String(err)}`,
      });
      throw err;
    }
  },
  downloadOfflineReactionModel: async (hfEndpoint) => {
    const { reactionModelDir, pythonCustomPath } = get();
    set({
      isDownloadingModel: true,
      statusMessage: '正在下载 ReactionT5v2-forward 模型（约 760 MB，仅首次）…',
    });
    try {
      const st = await downloadReactionModel(reactionModelDir, pythonCustomPath, hfEndpoint);
      set({
        reactionModelStatus: st,
        reactionModelEnabled: st.installed ? true : get().reactionModelEnabled,
        isDownloadingModel: false,
        statusMessage: 'ReactionT5v2-forward 权重已下载完成并自动启用，现可彻底断网离线预测',
      });
      void get().persistCurrentConfig();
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

  materializePredictedProduct: async (smiles, reagentsText, score, atomMismatchWarning, opts) => {
    if (_isWritingCanvasProducts) return;
    _isWritingCanvasProducts = true;
    try {
    const { doc, activeNodeId, lastSandboxReport } = get();
    const candidateIds =
      opts?.reactantIds && opts.reactantIds.length > 0
        ? opts.reactantIds
        : (lastSandboxReport?.stage1ReactantIds ?? []);
    const resolvedReactants = candidateIds
      .map((id) => doc.nodes.find((n) => n.id === id))
      .filter((n): n is CanvasNode => Boolean(n));
    const fallbackSrc = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
    const reactantNodes = resolvedReactants.length > 0 ? resolvedReactants : fallbackSrc ? [fallbackSrc] : [];
    const anchorSrc = reactantNodes[0];

    const normalizeCandidateSmiles = (raw: string): string => {
      const stripped = raw
        .trim()
        .replace(/^\d+(?:\.\d+)?\s+/, '')
        .replace(/[↑↓]/g, '')
        .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (ch) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(ch)))
        .trim();
      const formulaToSmiles: Record<string, string> = {
        H2O: 'O',
        O2: 'O=O',
        N2: 'N#N',
        H2: '[H][H]',
        CO2: 'O=C=O',
        CO: '[C-]#[O+]',
        NH3: 'N',
        H2O2: 'OO',
        KCl: '[K+].[Cl-]',
        ClK: '[K+].[Cl-]',
        NaCl: '[Na+].[Cl-]',
        ClNa: '[Na+].[Cl-]',
        KBr: '[K+].[Br-]',
        BrK: '[K+].[Br-]',
        NaBr: '[Na+].[Br-]',
        BrNa: '[Na+].[Br-]',
        KI: '[K+].[I-]',
        NaI: '[Na+].[I-]',
        MnO2: 'O=[Mn]=O',
        O2Mn: 'O=[Mn]=O',
        MnO: '[Mn]=O',
        Mn2O3: 'O=[Mn]O[Mn]=O',
        Mn3O4: 'O=[Mn]O[Mn]O[Mn]=O',
        KClO3: '[K+].[O-]Cl(=O)=O',
        ClKO3: '[K+].[O-]Cl(=O)=O',
        NaClO3: '[Na+].[O-]Cl(=O)=O',
        ClNaO3: '[Na+].[O-]Cl(=O)=O',
        KClO4: '[K+].[O-]Cl(=O)(=O)=O',
        ClKO4: '[K+].[O-]Cl(=O)(=O)=O',
        KNO3: '[K+].[O-][N+](=O)[O-]',
        NaNO3: '[Na+].[O-][N+](=O)[O-]',
        CaCO3: '[Ca+2].[O-]C(=O)[O-]',
        CaO: '[Ca+2].[O-2]',
        BHO2: 'O=BO',
        HBO2: 'O=BO',
        B2O3: 'O=BOB=O',
        BNaO2: '[Na+].[O-]B=O',
        NaBO2: '[Na+].[O-]B=O',
        BH3O3: 'OB(O)O',
        H3BO3: 'OB(O)O',
        B4Na2O7: '[Na+].[Na+].[O-]B1OB2OB([O-])OB(O1)O2',
        Na2B4O7: '[Na+].[Na+].[O-]B1OB2OB([O-])OB(O1)O2',
        ClHO4: 'O=Cl(=O)(=O)O',
        HClO4: 'O=Cl(=O)(=O)O',
        ClNaO4: '[Na+].[O-]Cl(=O)(=O)=O',
        NaClO4: '[Na+].[O-]Cl(=O)(=O)=O',
      };
      if (formulaToSmiles[stripped]) return formulaToSmiles[stripped];
      // 通用无机固体/复合氧化物分子式兜底：若形如纯化学式（如 AlKO2、Fe3O4、BaTiO3）且含非有机元素，
      // 自动转为合法带方括号 SMILES，避免 OpenChemLib SmilesParser 报 unknown element label
      if (/^([A-Z][a-z]?\d*)+$/.test(stripped) && !/[()=#[\].+-]/.test(stripped)) {
        const elems: Array<[string, number]> = [];
        const re = /([A-Z][a-z]?)(\d*)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(stripped)) !== null) {
          elems.push([m[1], m[2] ? parseInt(m[2], 10) : 1]);
        }
        const ORGANIC_SUBSET = new Set(['B', 'C', 'N', 'O', 'P', 'S', 'F', 'Cl', 'Br', 'I', 'H']);
        const hasNonOrganic = elems.some(([sym]) => !ORGANIC_SUBSET.has(sym));
        if (hasNonOrganic && elems.length > 0) {
          const cntMap = new Map<string, number>();
          for (const [sym, cnt] of elems) cntMap.set(sym, (cntMap.get(sym) ?? 0) + cnt);
          const alkali = ['Li', 'Na', 'K', 'Rb', 'Cs'].find((k) => cntMap.get(k) === 1);
          if (alkali && cntMap.get('Al') === 1 && cntMap.get('O') === 2 && cntMap.size === 3) {
            return `[${alkali}+].[O-][Al]=O`;
          }
          if (alkali && cntMap.get('B') === 1 && cntMap.get('O') === 2 && cntMap.size === 3) {
            return `[${alkali}+].[O-]B=O`;
          }
          const tokens: string[] = [];
          for (const [sym, cnt] of elems) {
            const safeCnt = Math.min(24, Math.max(1, cnt));
            for (let k = 0; k < safeCnt; k++) tokens.push(`[${sym}]`);
          }
          if (tokens.length > 0) return tokens.join('.');
        }
      }
      return stripped;
    };

    try {
      const stamp = Date.now();
      let cleanedInput = normalizeCandidateSmiles(smiles);
      if (!cleanedInput && opts?.byproducts && opts.byproducts.length > 0) {
        for (const bp of opts.byproducts) {
          const trySmi = normalizeCandidateSmiles(bp.smiles || bp.formula);
          if (trySmi) {
            cleanedInput = trySmi;
            break;
          }
        }
      }
      const speciesSmilesList = splitMultiComponentSmilesIntoSpecies(cleanedInput);
      const effectiveSpeciesSmiles = speciesSmilesList.length > 0 ? speciesSmilesList : [cleanedInput];

      const primaryNodes: CanvasNode[] = [];
      const failedSpecies: string[] = [];
      for (let sIdx = 0; sIdx < effectiveSpeciesSmiles.length; sIdx++) {
        const spSmiles = normalizeCandidateSmiles(effectiveSpeciesSmiles[sIdx]);
        let mol2d: string;
        try {
          mol2d = await smilesTo2DMolfileWorker(spSmiles);
        } catch (parseErr) {
          failedSpecies.push(`${effectiveSpeciesSmiles[sIdx]} (${parseErr instanceof Error ? parseErr.message : String(parseErr)})`);
          continue;
        }
        const nodeId = sIdx === 0 ? `node-pred-${stamp}` : `node-pred-${stamp}-sp${sIdx}`;
        const [, parsedGraph] = await parseMolfileV2000(mol2d, nodeId);
        const analyzed = await analyzeGraph(parsedGraph, true);
        const spGraph = cloneGraph(analyzed.graph);
        try {
          const cleaned = await clean2DGraphWorker(spGraph);
          spGraph.atoms.forEach((a) => {
            if (cleaned[a.id]) {
              a.pos_2d = cleaned[a.id];
              a.pos_3d = null;
            }
          });
        } catch {
          // 保留 OCL 初始 2D
        }
        const sysPred = resolveStructureNameSync(spGraph);
        let resolvedZh = sysPred.nameZh;
        if (resolvedZh && sysPred.nameEn !== 'inorganic species' && sysPred.nameEn !== 'Empty') {
          // 区分有机盐与游离酸（避免 [N-]=[N+]=NCC(=O)[O-].[Na+] 与 [N-]=[N+]=NCC(=O)O 重名）
          const metalMap: Record<number, string> = { 3: '锂', 11: '钠', 19: '钾', 12: '镁', 20: '钙' };
          const metalCation = spGraph.atoms.find((a) => a.formal_charge > 0 && metalMap[a.atomic_num]);
          const hasOrganicAnion = spGraph.atoms.some((a) => a.atomic_num === 6) && spGraph.atoms.some((a) => a.formal_charge < 0);
          if (metalCation && hasOrganicAnion) {
            const mZh = metalMap[metalCation.atomic_num];
            if (!resolvedZh.includes(mZh)) {
              resolvedZh = resolvedZh.endsWith('酸') ? `${resolvedZh}${mZh}` : `${resolvedZh}${mZh}盐`;
            }
          } else if (!metalCation) {
            const netChg = spGraph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
            if (netChg < 0 && !/离子|根|盐/.test(resolvedZh)) {
              resolvedZh = `${resolvedZh}阴离子`;
            } else if (netChg > 0 && !/离子|鎓|盐/.test(resolvedZh)) {
              resolvedZh = `${resolvedZh}阳离子`;
            }
          }
        }
        const predTitle =
          !atomMismatchWarning &&
          sysPred.nameEn !== 'inorganic species' &&
          sysPred.nameEn !== 'Empty' &&
          resolvedZh
            ? resolvedZh
            : atomMismatchWarning
              ? `预测碎片 (${analyzed.summary.formula})`
              : `预测产物 (${analyzed.summary.formula})`;
        primaryNodes.push({
          id: nodeId,
          title: predTitle,
          x: (anchorSrc?.x ?? 60) + 430,
          y: (anchorSrc?.y ?? 100) + 20 + sIdx * 195,
          iupac_en: sysPred.nameEn !== 'Empty' ? sysPred.nameEn : undefined,
          graph: { ...spGraph, id: nodeId },
          notes: atomMismatchWarning
            ? `${reagentsText} 离线预测（置信分 ${(score * 100).toFixed(1)}%，SMILES: ${spSmiles}）· ⚠ 原子不守恒参考碎片（${atomMismatchWarning}），仅供结构提示、非真实产物`
            : `${reagentsText} 离线预测（置信分 ${(score * 100).toFixed(1)}%，SMILES: ${spSmiles}）`,
        });
      }

      if (primaryNodes.length === 0) {
        const detail = failedSpecies.length > 0 ? failedSpecies.join('；') : `无法解析 ${smiles}`;
        const errMsg = `写入失败：候选结构「${smiles}」无法转换为合法分子图（${detail}）`;
        set((s) => ({
          statusMessage: errMsg,
          lastSandboxReport: s.lastSandboxReport
            ? {
                ...s.lastSandboxReport,
                writeError: errMsg,
              }
            : s.lastSandboxReport,
        }));
        return;
      }

      const prodNode = primaryNodes[0];
      const prodNodeId = prodNode.id;

      // 用完整多组分组合图校验是否仍需自动补齐缺失的轻量副产物（避免把已拆出的物种重复当作副产物）
      const combinedProductGraph: ChemGraph = {
        ...prodNode.graph,
        atoms: primaryNodes.flatMap((pn, pIdx) =>
          pn.graph.atoms.map((a) => ({ ...a, id: a.id + pIdx * 1000 }))
        ),
        bonds: primaryNodes.flatMap((pn, pIdx) =>
          pn.graph.bonds.map((b) => ({
            ...b,
            id: b.id + pIdx * 1000,
            from: b.from + pIdx * 1000,
            to: b.to + pIdx * 1000,
          }))
        ),
      };

      const existingFormulas = new Set(primaryNodes.map((pn) => computeSummary(pn.graph).formula));
      let resolvedByproducts = (opts?.byproducts ?? []).filter(
        (b) => !existingFormulas.has(b.formula)
      );
      if (resolvedByproducts.length === 0 && reactantNodes.length > 0 && !opts?.byproducts) {
        const autoBal = autoCompleteSmallByproducts(
          reactantNodes.map((n) => n.graph),
          combinedProductGraph,
          opts?.reactantCoeffs
        );
        if (autoBal.balanced && !autoBal.unreactedReactantDetected && autoBal.byproducts.length > 0) {
          resolvedByproducts = autoBal.byproducts
            .filter((b) => !existingFormulas.has(b.spec.formula))
            .map((b) => ({
              formula: b.spec.formula,
              smiles: b.spec.smiles,
              coeff: b.coeff,
            }));
        }
      }

      if (!atomMismatchWarning && resolvedByproducts.length > 0) {
        prodNode.notes += `\n自动配平副产物：${resolvedByproducts.map((b) => `${b.coeff > 1 ? `${b.coeff} ` : ''}${b.formula}`).join(' + ')}`;
      }

      const byproductEntries: Array<{ node: CanvasNode; coeff: number; formula: string }> = [];
      for (let bIdx = 0; bIdx < resolvedByproducts.length; bIdx++) {
        const bp = resolvedByproducts[bIdx];
        try {
          const bpNormSmiles = normalizeCandidateSmiles(bp.smiles || bp.formula);
          const bpMol = await smilesTo2DMolfileWorker(bpNormSmiles);
          const bpNodeId = `node-pred-bp-${stamp}-${bIdx}`;
          const [, bpParsed] = await parseMolfileV2000(bpMol, bpNodeId);
          const bpAnalyzed = await analyzeGraph(bpParsed, true);
          const bpGraph = cloneGraph(bpAnalyzed.graph);
          try {
            const bpClean = await clean2DGraphWorker(bpGraph);
            bpGraph.atoms.forEach((a) => {
              if (bpClean[a.id]) {
                a.pos_2d = bpClean[a.id];
                a.pos_3d = null;
              }
            });
          } catch {
            // 保留 OCL 初始 2D
          }
          const bpSys = resolveStructureNameSync(bpGraph);
          const bpTitle =
            bpSys.nameEn !== 'inorganic species' && bpSys.nameEn !== 'Empty' && bpSys.nameZh
              ? bpSys.nameZh
              : `副产物 (${bp.formula})`;
          byproductEntries.push({
            coeff: bp.coeff,
            formula: bp.formula,
            node: {
              id: bpNodeId,
              title: bpTitle,
              x: (anchorSrc?.x ?? 60) + 430,
              y: (anchorSrc?.y ?? 100) + 20 + (primaryNodes.length + bIdx) * 195,
              iupac_en: bpSys.nameEn !== 'Empty' ? bpSys.nameEn : undefined,
              graph: { ...bpGraph, id: bpNodeId },
              notes: `二阶段自动配平副产物（SMILES: ${bp.smiles}，化学计量系数 ${bp.coeff}）`,
            },
          });
        } catch {
          // 跳过个别无法解析的副产物节点，不阻断主产物写入
        }
      }

      // 催化反应剥离：若产物中出现与输入催化剂完全一致的分子，或 opts.catalystNodeIds 显式指定了催化剂，
      // 则不写入右侧重复催化剂卡片，而是将原催化剂节点单独挂入 edge.catalysts（居中显示在箭头正上方）。
      const ctxCatIdSet2 = new Set(
        partitionCatalystsContextual(reactantNodes)
          .filter((r) => r.role === 'catalyst')
          .map((r) => reactantNodes[r.index]?.id)
          .filter((id): id is string => Boolean(id))
      );
      const catalystIdSet = new Set<string>(opts?.catalystNodeIds ?? []);
      const filteredPrimaryNodes: CanvasNode[] = [];
      for (const pn of primaryNodes) {
        const pFormula = computeSummary(pn.graph).formula;
        const matchedCat = reactantNodes.find(
          (rn) =>
            computeSummary(rn.graph).formula === pFormula &&
            (catalystIdSet.has(rn.id) || ctxCatIdSet2.has(rn.id))
        );
        if (matchedCat && primaryNodes.length > 1) {
          catalystIdSet.add(matchedCat.id);
          continue;
        }
        filteredPrimaryNodes.push(pn);
      }
      const effectivePrimaryNodes = filteredPrimaryNodes.length > 0 ? filteredPrimaryNodes : primaryNodes;
      const catalystNodes = doc.nodes.filter((rn) => catalystIdSet.has(rn.id));
      const activeReactantNodes = reactantNodes.filter((rn) => !catalystIdSet.has(rn.id));

      const allNewNodes: CanvasNode[] = [...effectivePrimaryNodes, ...byproductEntries.map((b) => b.node)];
      // 幂等去重与同反应替换保护：
      // 1) 若画布上已存在相同反应物 + 相同产物分子式集合的反应边，则就地同步配平不再重复写入；
      // 2) 若画布上已存在同一组反应物由二阶段写入的旧候选边（edge-pred-*），则自动替换旧候选产物与边，防止点两个候选叠写出两条冲突反应。
      let baseNodes = doc.nodes;
      let baseEdges = doc.edges;
      let replacedOldPrediction = false;
      if (activeReactantNodes.length > 0 && allNewNodes.length > 0) {
        const targetRKey = buildNodeIdSetKey(activeReactantNodes.map((n) => n.id));
        const targetPKey = buildFormulaMultisetKey(allNewNodes.map((n) => n.graph));
        const dupEdge = doc.edges.find((e) => {
          if (buildNodeIdSetKey(e.reactants.map((r) => r.node_id)) !== targetRKey) return false;
          const pGraphs = e.products
            .map((p) => doc.nodes.find((n) => n.id === p.node_id)?.graph)
            .filter((g): g is ChemGraph => Boolean(g));
          return pGraphs.length === e.products.length && buildFormulaMultisetKey(pGraphs) === targetPKey;
        });
        if (dupEdge) {
          await get().autoBalanceEdge(dupEdge.id);
          set({
            activeNodeId: dupEdge.products[0]?.node_id ?? activeNodeId,
            statusMessage: `产物「${prodNode.title}」已在画布中，已就地同步配平（未重复写入）`,
          });
          return;
        }
        const existingPredEdges = doc.edges.filter(
          (e) => e.id.startsWith('edge-pred-') && buildNodeIdSetKey(e.reactants.map((r) => r.node_id)) === targetRKey
        );
        if (existingPredEdges.length > 0) {
          const removeEdgeIds = new Set(existingPredEdges.map((e) => e.id));
          const remainingEdges = doc.edges.filter((e) => !removeEdgeIds.has(e.id));
          const referencedElsewhere = new Set<string>();
          for (const e of remainingEdges) {
            e.reactants.forEach((r) => referencedElsewhere.add(r.node_id));
            e.products.forEach((p) => referencedElsewhere.add(p.node_id));
            (e.catalysts ?? []).forEach((c) => referencedElsewhere.add(c.node_id));
          }
          const activeReactantIdSet = new Set(activeReactantNodes.map((n) => n.id));
          const removableProdIds = new Set<string>();
          for (const oldEdge of existingPredEdges) {
            for (const p of oldEdge.products) {
              if (!activeReactantIdSet.has(p.node_id) && !referencedElsewhere.has(p.node_id)) {
                removableProdIds.add(p.node_id);
              }
            }
          }
          baseEdges = remainingEdges;
          baseNodes = doc.nodes.filter((n) => !removableProdIds.has(n.id));
          replacedOldPrediction = true;
        }
      }
      // 自动合并结构完全相同的重复产物（如多组分 SMILES 或主/副产物重复）并加和化学计量系数
      const rawProductList: Array<{ node: CanvasNode; coeff: number }> = [
        ...effectivePrimaryNodes.map((pn) => ({ node: pn, coeff: 1 })),
        ...byproductEntries.map((b) => ({ node: b.node, coeff: b.coeff })),
      ];
      const mergedProductList: Array<{ node: CanvasNode; coeff: number }> = [];
      const prodKeyToIdx = new Map<string, number>();
      for (const item of rawProductList) {
        const key = speciesStructuralKey(item.node.graph);
        const existingIdx = prodKeyToIdx.get(key);
        if (existingIdx !== undefined) {
          mergedProductList[existingIdx].coeff =
            Math.round((mergedProductList[existingIdx].coeff + item.coeff) * 1000) / 1000;
        } else {
          prodKeyToIdx.set(key, mergedProductList.length);
          mergedProductList.push({ node: item.node, coeff: item.coeff });
        }
      }
      mergedProductList.sort(
        (a, b) => scoreProductMainness(b.node, false, false) - scoreProductMainness(a.node, false, false)
      );
      const dedupedNewNodes: CanvasNode[] = mergedProductList.map((m) => m.node);
      const productStoichEntries = mergedProductList.map((m) => ({
        node_id: m.node.id,
        coeff: m.coeff,
        equiv: 1,
        mass_g: null,
        moles_mmol: 0,
        is_limiting: false,
      }));

      // 自动精确配平并把化学计量比写入参与反应物与产物卡片的 stoich_ratio（覆盖默认「足量」）
      let finalRCoeffs = activeReactantNodes.map((_, rIdx) => opts?.reactantCoeffs?.[rIdx] ?? 1);
      let finalPCoeffs = productStoichEntries.map((p) => p.coeff);
      if (activeReactantNodes.length > 0 && dedupedNewNodes.length > 0) {
        const balRes = balanceReactionEquation(
          activeReactantNodes.map((n) => n.graph),
          dedupedNewNodes.map((n) => n.graph)
        );
        if (balRes.balanced && balRes.reactantCoeffs.length === activeReactantNodes.length && balRes.productCoeffs.length === dedupedNewNodes.length) {
          finalRCoeffs = balRes.reactantCoeffs;
          finalPCoeffs = balRes.productCoeffs;
        }
      }
      const coeffByNodeId = new Map<string, number>();
      activeReactantNodes.forEach((rn, idx) => coeffByNodeId.set(rn.id, finalRCoeffs[idx] ?? 1));
      dedupedNewNodes.forEach((pn, idx) => coeffByNodeId.set(pn.id, finalPCoeffs[idx] ?? 1));

      const syncedMatNodes = [...baseNodes, ...dedupedNewNodes].map((n) => {
        const c = coeffByNodeId.get(n.id);
        if (c === undefined) return n;
        return { ...n, stoich_ratio: c, stoich_mode: 'stoichiometric' as const };
      });

      const nextDoc: CanvasDocument = {
        ...doc,
        nodes: syncedMatNodes,
        edges:
          activeReactantNodes.length > 0
            ? [
                ...baseEdges,
                {
                  id: `edge-pred-${stamp}`,
                  reactants: activeReactantNodes.map((rn, rIdx) => {
                    const isExcess = rn.stoich_mode === 'excess';
                    return {
                      node_id: rn.id,
                      coeff: finalRCoeffs[rIdx] ?? 1,
                      equiv: isExcess ? 2 : 1,
                      mass_g: rIdx === 0 && !isExcess ? 5.0 : null,
                      moles_mmol: 0,
                      is_limiting: rIdx === 0 && !isExcess,
                    };
                  }),
                  products: productStoichEntries.map((pe, pIdx) => ({
                    ...pe,
                    coeff: finalPCoeffs[pIdx] ?? pe.coeff,
                  })),
                  catalysts:
                    catalystNodes.length > 0
                      ? catalystNodes.map((cn) => ({
                          node_id: cn.id,
                          coeff: 1,
                          equiv: 0.1,
                          mass_g: null,
                          moles_mmol: 0,
                          is_limiting: false,
                        }))
                      : undefined,
                  yield_percent: Math.round(Math.max(10, Math.min(99, score * 100))),
                  reagents_text: reagentsText,
                  step_label: opts?.stepLabel || reagentsText,
                  arrow_kind: 'forward',
                  mechanism_arrows: [],
                },
              ]
            : doc.edges,
      };
      nextDoc.nodes = applyAutoLayoutToNodes(nextDoc);
      const recomputed = await recomputeCanvasDag(nextDoc);
      const bpSummary =
        byproductEntries.length > 0
          ? `（并补齐副产物 ${byproductEntries.map((b) => (b.coeff > 1 ? `${b.coeff} ` : '') + b.formula).join(' + ')}）`
          : '';
      set((s) => ({
        undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
        redoStack: [],
        doc: recomputed,
        activeNodeId: prodNodeId,
        editingNodeId: null,
        statusMessage: replacedOldPrediction
          ? `已将原预测产物替换为「${prodNode.title}」${bpSummary}（未重复叠加反应）`
          : `已生成预测产物节点「${prodNode.title}」${bpSummary}（已自动连接全部反应物与规范排版）`,
      }));
      void get().refreshActive3D();
      if (!atomMismatchWarning) {
        for (const pn of primaryNodes) {
          if (pn.graph.atoms.length > 0) {
            scheduleNodeNameEnrichment(pn.id, pn.title, pn.graph, set);
          }
        }
      }
      for (const bpEntry of byproductEntries) {
        scheduleNodeNameEnrichment(bpEntry.node.id, bpEntry.node.title, bpEntry.node.graph, set);
      }
    } catch (e) {
      const errMsg = `写入失败：预测 SMILES「${smiles}」解析异常（${e instanceof Error ? e.message : String(e)}）`;
      set((s) => ({
        statusMessage: errMsg,
        lastSandboxReport: s.lastSandboxReport
          ? {
              ...s.lastSandboxReport,
              writeError: errMsg,
            }
          : s.lastSandboxReport,
      }));
    }
    } finally {
      _isWritingCanvasProducts = false;
    }
  },

  writeAllStage1ProductsToCanvas: async () => {
    if (_isWritingCanvasProducts) return;
    _isWritingCanvasProducts = true;
    try {
    const { doc, activeNodeId, lastSandboxReport } = get();
    const items = lastSandboxReport?.stage1Products ?? [];
    if (items.length === 0) return;

    // 生命周期幂等保护 1：若全部产物均已在画布中存在，直接定位首个产物并同步配平，绝不重复写入
    const allExistingNodes = items
      .map((it) => (it.writtenNodeId ? doc.nodes.find((n) => n.id === it.writtenNodeId) : undefined))
      .filter((n): n is CanvasNode => Boolean(n));
    if (allExistingNodes.length === items.length && allExistingNodes.length > 0) {
      set({
        activeNodeId: allExistingNodes[0].id,
        selectedNodeIds: allExistingNodes.map((n) => n.id),
        statusMessage: `全套产物已在画布中，已定位「${allExistingNodes[0].title}」（未重复写入）`,
      });
      void get().refreshActive3D();
      return;
    }

    const stamp = Date.now();
    const validReactantIds = (lastSandboxReport?.stage1ReactantIds ?? []).filter((id) =>
      doc.nodes.some((n) => n.id === id)
    );
    const fallbackSrc = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
    const reactantIds = validReactantIds.length > 0 ? validReactantIds : fallbackSrc ? [fallbackSrc.id] : [];

    // 生命周期幂等保护 2：若同源反应物已存在同分子式产物边，直接回绑 writtenNodeId 并定位，绝不重复写入
    if (reactantIds.length > 0) {
      const targetRKey = buildNodeIdSetKey(reactantIds);
      const targetPKey = buildFormulaMultisetKey(items.map((it) => it.graph));
      const dupEdge = doc.edges.find((e) => {
        if (buildNodeIdSetKey(e.reactants.map((r) => r.node_id)) !== targetRKey) return false;
        const pGraphs = e.products
          .map((p) => doc.nodes.find((n) => n.id === p.node_id)?.graph)
          .filter((g): g is ChemGraph => Boolean(g));
        return pGraphs.length === e.products.length && buildFormulaMultisetKey(pGraphs) === targetPKey;
      });
      if (dupEdge) {
        await get().autoBalanceEdge(dupEdge.id);
        const matchedIds = dupEdge.products.map((p) => p.node_id);
        set((s) => ({
          activeNodeId: matchedIds[0] ?? activeNodeId,
          selectedNodeIds: matchedIds,
          lastSandboxReport: s.lastSandboxReport?.stage1Products
            ? {
                ...s.lastSandboxReport,
                stage1Products: s.lastSandboxReport.stage1Products.map((p, idx) => ({
                  ...p,
                  writtenNodeId: matchedIds[idx] ?? p.writtenNodeId,
                })),
              }
            : s.lastSandboxReport,
          statusMessage: '全套产物已在画布中，已就地同步配平并定位（未重复写入）',
        }));
        return;
      }
    }

    const finalProductNodes: CanvasNode[] = [];
    const newlyCreatedNodes: CanvasNode[] = [];
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const alreadyOnCanvas = item.writtenNodeId
        ? doc.nodes.find((n) => n.id === item.writtenNodeId)
        : undefined;
      if (alreadyOnCanvas) {
        finalProductNodes.push(alreadyOnCanvas);
        continue;
      }
      const prodNodeId = `sb-s1-${stamp}-${idx}`;
      const productGraph = cloneGraph(item.graph);
      productGraph.id = prodNodeId;
      try {
        const cleaned = await clean2DGraphWorker(productGraph);
        productGraph.atoms.forEach((a) => {
          if (cleaned[a.id]) {
            a.pos_2d = cleaned[a.id];
            a.pos_3d = null;
          }
        });
      } catch {
        // 保留原有 2D 坐标
      }
      const sysItem = resolveStructureNameSync(productGraph);
      const newNode: CanvasNode = {
        id: prodNodeId,
        title:
          item.title && !/^(?:推荐产物|预测产物)/.test(item.title)
            ? item.title
            : sysItem.nameZh || item.title,
        x: (fallbackSrc?.x ?? 60) + 430,
        y: (fallbackSrc?.y ?? 100) + 20 + idx * 180,
        iupac_en: sysItem.nameEn !== 'Empty' ? sysItem.nameEn : undefined,
        graph: productGraph,
        notes: item.notes,
      };
      finalProductNodes.push(newNode);
      newlyCreatedNodes.push(newNode);
    }

    // 自动合并相同产物节点并加和化学计量系数
    const mergedS1List: Array<{ node: CanvasNode; coeff: number }> = [];
    const s1KeyToIdx = new Map<string, number>();
    const newlyCreatedIdSet = new Set(newlyCreatedNodes.map((n) => n.id));
    const droppedS1NewIds = new Set<string>();
    for (const pn of finalProductNodes) {
      const key = speciesStructuralKey(pn.graph);
      const existingIdx = s1KeyToIdx.get(key);
      if (existingIdx !== undefined) {
        mergedS1List[existingIdx].coeff += 1;
        if (newlyCreatedIdSet.has(pn.id)) droppedS1NewIds.add(pn.id);
      } else {
        s1KeyToIdx.set(key, mergedS1List.length);
        mergedS1List.push({ node: pn, coeff: 1 });
      }
    }
    const createdNodes = mergedS1List.map((m) => m.node);
    const filteredNewlyCreatedNodes = newlyCreatedNodes.filter((n) => !droppedS1NewIds.has(n.id));
    const nextEdges: ReactionEdge[] =
      reactantIds.length > 0
        ? [
            ...doc.edges,
            {
              id: `edge-s1-all-${stamp}`,
              reactants: reactantIds.map((nid, idx) => ({
                node_id: nid,
                coeff: 1,
                equiv: 1,
                mass_g: idx === 0 ? 5.0 : null,
                moles_mmol: 0,
                is_limiting: idx === 0,
              })),
              products: mergedS1List.map((m) => ({
                node_id: m.node.id,
                coeff: m.coeff,
                equiv: 1,
                mass_g: null,
                moles_mmol: 0,
                is_limiting: false,
              })),
              yield_percent: 85,
              reagents_text: lastSandboxReport?.stage1ReagentsText || lastSandboxReport?.title || '一阶段推演',
              step_label: lastSandboxReport?.stage1StepLabel || lastSandboxReport?.title || '一阶段推演',
              arrow_kind: 'forward',
              mechanism_arrows: [],
            },
          ]
        : doc.edges;

    const s1AllCoeffMap = new Map<string, number>();
    if (reactantIds.length > 0 && createdNodes.length > 0) {
      const rGraphs = reactantIds.map((id) => doc.nodes.find((n) => n.id === id)?.graph).filter((g): g is ChemGraph => Boolean(g));
      const balS1 = rGraphs.length === reactantIds.length ? balanceReactionEquation(rGraphs, createdNodes.map((n) => n.graph)) : null;
      const rCoeffs = balS1?.balanced ? balS1.reactantCoeffs : reactantIds.map(() => 1);
      const pCoeffs = balS1?.balanced ? balS1.productCoeffs : mergedS1List.map((m) => m.coeff);
      reactantIds.forEach((id, i) => s1AllCoeffMap.set(id, rCoeffs[i] ?? 1));
      createdNodes.forEach((cn, i) => s1AllCoeffMap.set(cn.id, pCoeffs[i] ?? 1));
      const newEdge = nextEdges[nextEdges.length - 1];
      if (newEdge && balS1?.balanced) {
        newEdge.reactants = newEdge.reactants.map((r, i) => ({ ...r, coeff: rCoeffs[i] ?? r.coeff }));
        newEdge.products = newEdge.products.map((p, i) => ({ ...p, coeff: pCoeffs[i] ?? p.coeff }));
      }
    }
    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: [...doc.nodes, ...filteredNewlyCreatedNodes].map((n) => {
        const c = s1AllCoeffMap.get(n.id);
        return c !== undefined ? { ...n, stoich_ratio: c, stoich_mode: 'stoichiometric' as const } : n;
      }),
      edges: nextEdges,
    };
    nextDoc.nodes = applyAutoLayoutToNodes(nextDoc);
    const recomputed = await recomputeCanvasDag(nextDoc);
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      activeNodeId: createdNodes[0].id,
      editingNodeId: null,
      lastSandboxReport: s.lastSandboxReport?.stage1Products
        ? {
            ...s.lastSandboxReport,
            stage1Products: s.lastSandboxReport.stage1Products.map((p, idx) => ({
              ...p,
              writtenNodeId: createdNodes[idx]?.id ?? p.writtenNodeId,
            })),
          }
        : s.lastSandboxReport,
      statusMessage: `已写入全套产物（${createdNodes.map((n) => n.title).join(' + ')}）`,
    }));
    for (const cn of newlyCreatedNodes) {
      scheduleNodeNameEnrichment(cn.id, cn.title, cn.graph, set);
    }
    } finally {
      _isWritingCanvasProducts = false;
    }
  },

  writeStage1ProductToCanvas: async (productIndex) => {
    if (_isWritingCanvasProducts) return;
    _isWritingCanvasProducts = true;
    try {
    const { doc, activeNodeId, lastSandboxReport } = get();
    const item = lastSandboxReport?.stage1Products?.[productIndex];
    if (!item) return;

    // 生命周期幂等保护 1：若该产物已写入画布，直接定位聚焦原节点，绝不重复创建节点与反应边
    if (item.writtenNodeId) {
      const existingNode = doc.nodes.find((n) => n.id === item.writtenNodeId);
      if (existingNode) {
        set({
          activeNodeId: existingNode.id,
          selectedNodeIds: [existingNode.id],
          editingNodeId: null,
          statusMessage: `产物「${existingNode.title}」已在画布中，已定位聚焦（未重复写入）`,
        });
        void get().refreshActive3D();
        return;
      }
    }

    const validReactantIds = (lastSandboxReport?.stage1ReactantIds ?? []).filter((id) =>
      doc.nodes.some((n) => n.id === id)
    );
    const fallbackSrc = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
    const reactantIds = validReactantIds.length > 0 ? validReactantIds : fallbackSrc ? [fallbackSrc.id] : [];

    // 生命周期幂等保护 2：若同源反应物已连有相同分子式产物节点，直接回绑并定位
    const itemFormula = computeSummary(item.graph).formula || '';
    if (reactantIds.length > 0 && itemFormula) {
      const targetRKey = buildNodeIdSetKey(reactantIds);
      for (const e of doc.edges) {
        if (buildNodeIdSetKey(e.reactants.map((r) => r.node_id)) !== targetRKey) continue;
        const matchProd = e.products
          .map((p) => doc.nodes.find((n) => n.id === p.node_id))
          .find((n) => n && (computeSummary(n.graph).formula || '') === itemFormula);
        if (matchProd) {
          set((s) => ({
            activeNodeId: matchProd.id,
            selectedNodeIds: [matchProd.id],
            editingNodeId: null,
            lastSandboxReport: s.lastSandboxReport?.stage1Products
              ? {
                  ...s.lastSandboxReport,
                  stage1Products: s.lastSandboxReport.stage1Products.map((p, idx) =>
                    idx === productIndex ? { ...p, writtenNodeId: matchProd.id } : p
                  ),
                }
              : s.lastSandboxReport,
            statusMessage: `产物「${matchProd.title}」已在画布中，已定位聚焦（未重复写入）`,
          }));
          void get().refreshActive3D();
          return;
        }
      }
    }

    const stamp = Date.now();
    const prodNodeId = `sb-s1-${stamp}-${productIndex}`;
    const productGraph = cloneGraph(item.graph);
    productGraph.id = prodNodeId;
    try {
      const cleaned = await clean2DGraphWorker(productGraph);
      productGraph.atoms.forEach((a) => {
        if (cleaned[a.id]) {
          a.pos_2d = cleaned[a.id];
          a.pos_3d = null;
        }
      });
    } catch {
      // 保留原有 2D 坐标
    }

    const sysS1 = resolveStructureNameSync(productGraph);
    const prodNode: CanvasNode = {
      id: prodNodeId,
      title:
        item.title && !/^(?:推荐产物|预测产物)/.test(item.title)
          ? item.title
          : sysS1.nameZh || item.title,
      x: (fallbackSrc?.x ?? 60) + 430,
      y: (fallbackSrc?.y ?? 100) + 20,
      iupac_en: sysS1.nameEn !== 'Empty' ? sysS1.nameEn : undefined,
      graph: productGraph,
      notes: item.notes,
    };

    const nextEdges: ReactionEdge[] =
      reactantIds.length > 0
        ? [
            ...doc.edges,
            {
              id: `edge-s1-${stamp}-${productIndex}`,
              reactants: reactantIds.map((nid, idx) => ({
                node_id: nid,
                coeff: 1,
                equiv: 1,
                mass_g: idx === 0 ? 5.0 : null,
                moles_mmol: 0,
                is_limiting: idx === 0,
              })),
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
              yield_percent: 85,
              reagents_text: lastSandboxReport?.stage1ReagentsText || lastSandboxReport?.title || '一阶段推演',
              step_label: lastSandboxReport?.stage1StepLabel || lastSandboxReport?.title || '一阶段推演',
              arrow_kind: 'forward',
              mechanism_arrows: [],
            },
          ]
        : doc.edges;

    const nextDoc: CanvasDocument = {
      ...doc,
      nodes: [...doc.nodes, prodNode],
      edges: nextEdges,
    };
    nextDoc.nodes = applyAutoLayoutToNodes(nextDoc);
    const recomputed = await recomputeCanvasDag(nextDoc);
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: recomputed,
      activeNodeId: prodNodeId,
      editingNodeId: null,
      lastSandboxReport: s.lastSandboxReport?.stage1Products
        ? {
            ...s.lastSandboxReport,
            stage1Products: s.lastSandboxReport.stage1Products.map((p, idx) =>
              idx === productIndex ? { ...p, writtenNodeId: prodNodeId } : p
            ),
          }
        : s.lastSandboxReport,
      statusMessage: `已写入产物「${prodNode.title}」`,
    }));
    void get().refreshActive3D();
    scheduleNodeNameEnrichment(prodNodeId, prodNode.title, productGraph, set);
    } finally {
      _isWritingCanvasProducts = false;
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
          posterAccent: preset.posterAccent,
          accent: preset.accent,
          viewer3dBg: preset.viewer3dBg,
        }
      : get().customColors;
    const theme = resolveTheme(themeId, nextCustom);
    const nextTone: StyleTone = preset ? preset.styleTone : get().styleTone;
    applyThemeToDocument(theme, nextTone);
    savePersistedTheme({
      themeId,
      styleTone: nextTone,
      customColors: nextCustom,
      uiScale: get().uiScale,
      textScale: get().textScale,
    });
    window.setTimeout(() => void get().persistCurrentConfig(), 0);
    set({
      themeId,
      styleTone: nextTone,
      customColors: nextCustom,
      statusMessage: `已切换外观主题：${theme.name}（${nextTone === 'vivid' ? '鲜明构成' : '朴素克制'}）`,
    });
  },
  setStyleTone: (tone) => {
    const currentId = get().themeId;
    const currentPreset = THEME_PRESETS.find((t) => t.id === currentId);
    const targetPreset =
      currentId !== 'custom' && currentPreset && currentPreset.styleTone !== tone
        ? (THEME_PRESETS.find((t) => t.styleTone === tone) ?? currentPreset)
        : currentPreset;
    const nextThemeId = targetPreset ? targetPreset.id : currentId;
    const nextCustom: CustomThemeColors = targetPreset
      ? {
          canvasBg: targetPreset.canvasBg,
          surface: targetPreset.surface,
          ink: targetPreset.ink,
          border: targetPreset.border,
          posterAccent: targetPreset.posterAccent,
          accent: targetPreset.accent,
          viewer3dBg: targetPreset.viewer3dBg,
        }
      : get().customColors;
    const theme = resolveTheme(nextThemeId, nextCustom);
    applyThemeToDocument(theme, tone);
    savePersistedTheme({
      themeId: nextThemeId,
      styleTone: tone,
      customColors: nextCustom,
      uiScale: get().uiScale,
      textScale: get().textScale,
    });
    window.setTimeout(() => void get().persistCurrentConfig(), 0);
    set({
      themeId: nextThemeId,
      styleTone: tone,
      customColors: nextCustom,
      statusMessage: `已切换风格基调：${tone === 'vivid' ? '鲜明构成派' : '朴素克制派'} · ${theme.name}`,
    });
  },
  updateCustomColor: (key, hex) => {
    const activeTheme = resolveTheme(get().themeId, get().customColors);
    const baseColors: CustomThemeColors =
      get().themeId === 'custom'
        ? get().customColors
        : {
            canvasBg: activeTheme.canvasBg,
            surface: activeTheme.surface,
            ink: activeTheme.ink,
            border: activeTheme.border,
            posterAccent: activeTheme.posterAccent,
            accent: activeTheme.accent,
            viewer3dBg: activeTheme.viewer3dBg,
            nodeBorderNormal: activeTheme.nodeBorderNormal,
            nodeBorderCatalyst: activeTheme.nodeBorderCatalyst,
            nodeBorderSolventConflict: activeTheme.nodeBorderSolventConflict,
            nodeBorderIntermediate: activeTheme.nodeBorderIntermediate,
            nodeBorderTransitionState: activeTheme.nodeBorderTransitionState,
            nodeBorderPhoton: activeTheme.nodeBorderPhoton,
            arrowDefault: activeTheme.arrowDefault,
            arrowActive: activeTheme.arrowActive,
            arrowNuclear: activeTheme.arrowNuclear,
            semSuccess: activeTheme.semSuccess,
            semWarning: activeTheme.semWarning,
            semDanger: activeTheme.semDanger,
            semKinetics: activeTheme.semKinetics,
          };
    const nextCustom: CustomThemeColors = { ...baseColors, [key]: hex };
    if (key === 'arrowDefault') {
      nextCustom.nodeBorderNormal = hex;
    } else if (key === 'nodeBorderNormal') {
      nextCustom.arrowDefault = hex;
    }
    const theme = resolveTheme('custom', nextCustom);
    applyThemeToDocument(theme, get().styleTone);
    savePersistedTheme({
      themeId: 'custom',
      styleTone: get().styleTone,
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
  applyImportedCustomTheme: (colors, name, styleTone) => {
    const nextTone: StyleTone = styleTone ?? get().styleTone;
    const theme = resolveTheme('custom', colors);
    applyThemeToDocument(theme, nextTone);
    savePersistedTheme({
      themeId: 'custom',
      styleTone: nextTone,
      customColors: colors,
      uiScale: get().uiScale,
      textScale: get().textScale,
    });
    window.setTimeout(() => void get().persistCurrentConfig(), 0);
    set({
      themeId: 'custom',
      styleTone: nextTone,
      customColors: colors,
      statusMessage: `已导入自定义主题：${name || '自定义主题'}`,
    });
  },
  setUiScale: (value) => {
    const next = Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, Number(value) || 1));
    applyScaleToDocument(next, get().textScale);
    savePersistedTheme({
      themeId: get().themeId,
      styleTone: get().styleTone,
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
      styleTone: get().styleTone,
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
      styleTone: get().styleTone,
      customColors: get().customColors,
      uiScale: 1,
      textScale: 1,
    });
    window.setTimeout(() => void get().persistCurrentConfig(), 0);
    set({ uiScale: 1, textScale: 1, statusMessage: '已重置界面与文字缩放为标准' });
  },
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setRenderStyle3D: (style) => {
    saveExtPrefsPatch({ renderStyle3D: style });
    set({ renderStyle3D: style });
  },
  setSurfaceMode3D: (mode) => set({ surfaceMode3D: mode }),
  toggleHydrogens3D: () => set((s) => ({ showHydrogens3D: !s.showHydrogens3D })),
  toggleBondLengths3D: () => set((s) => ({ showBondLengths3D: !s.showBondLengths3D })),

  refreshActiveChemAnalysis: async () => {
    const { doc, activeNodeId, inspectedIntermediate } = get();
    const targetGraph = inspectedIntermediate?.graph ?? doc.nodes.find((n) => n.id === activeNodeId)?.graph;
    if (!targetGraph || targetGraph.atoms.length === 0) {
      set({ activeOclAnalysis: null });
      return;
    }
    const jobId = ++latestAnalysisJobId;
    try {
      const res = await analyzeChemWorker(targetGraph);
      if (jobId !== latestAnalysisJobId) return;
      set({ activeOclAnalysis: res });
    } catch {
      if (jobId !== latestAnalysisJobId) return;
      set({ activeOclAnalysis: null });
    }
  },

  refreshActive3D: async () => {
    void get().refreshActiveChemAnalysis();
    const jobId = ++latest3DJobId;
    const { doc, activeNodeId, inspectedIntermediate } = get();
    const targetKey = inspectedIntermediate ? `int:${inspectedIntermediate.id}` : `node:${activeNodeId ?? ''}`;
    const target = inspectedIntermediate
      ? { title: inspectedIntermediate.title, graph: inspectedIntermediate.graph }
      : doc.nodes.find((n) => n.id === activeNodeId);
    if (!target || target.graph.atoms.length === 0) {
      set({ active3DSdf: '', active3DSource: null, active3DError: null, is3DLoading: false });
      return;
    }

    // 亚原子粒子（中微子 νₑ/ν̄ₑ、电子 e⁻、正电子 e⁺、γ 光子、中子 n、质子 p⁺，atomic_num <= 0）：
    // 绝不导出伪碳 V2000 或送入 OCL 加氢生成 3D（防止中微子连出 4 个 H 原子），由 Mol3DViewer 渲染专属独立粒子球。
    if (target.graph.atoms.every((a) => a.atomic_num <= 0)) {
      set({
        active3DSdf: '',
        active3DSource: null,
        active3DError: null,
        is3DLoading: false,
      });
      return;
    }

    // 若该节点已存在完整含氢 3D SDF（L3 GFN2-xTB / Web-UFF 持久化），直接展示最高精度构象
    if (target.graph.sdf_3d && target.graph.sdf_3d.includes('V2000')) {
      set({
        active3DSdf: target.graph.sdf_3d,
        active3DSource: isTauriRuntime() ? 'GFN2-xTB' : 'Web-UFF/EEQ',
        active3DError: null,
        is3DLoading: false,
      });
      return;
    }

    // 仅当无隐式氢（全显式原子或纯无机重原子）且全原子具备 pos_3d 时才直接导出 V2000，避免 3D 视图丢失隐式氢
    const hasImplicitH = target.graph.atoms.some((a) => a.implicit_h > 0);
    if (!hasImplicitH && target.graph.atoms.every((a) => a.pos_3d !== null)) {
      set({
        active3DSdf: exportV2000Molfile(target.graph, target.title),
        active3DSource: isTauriRuntime() ? 'GFN2-xTB' : 'Web-UFF/EEQ',
        active3DError: null,
        is3DLoading: false,
      });
      return;
    }

    set({ active3DSdf: '', active3DSource: null, is3DLoading: true, active3DError: null });
    try {
      const mol2d = exportV2000Molfile(target.graph, target.title);
      const sdf3d = await molfileTo3DSdfWorker(mol2d);
      const latest = get();
      const latestKey = latest.inspectedIntermediate
        ? `int:${latest.inspectedIntermediate.id}`
        : `node:${latest.activeNodeId ?? ''}`;
      if (jobId !== latest3DJobId || latestKey !== targetKey) return;
      set({
        active3DSdf: sdf3d,
        active3DSource: 'MMFF94s',
        active3DError: null,
        is3DLoading: false,
      });
    } catch (err: unknown) {
      const latest = get();
      const latestKey = latest.inspectedIntermediate
        ? `int:${latest.inspectedIntermediate.id}`
        : `node:${latest.activeNodeId ?? ''}`;
      if (jobId !== latest3DJobId || latestKey !== targetKey) return;
      set({
        active3DSdf: '',
        active3DSource: null,
        active3DError: err instanceof Error ? err.message : String(err),
        is3DLoading: false,
      });
    }
  },

  triggerXtbRefine: async () => {
    const {
      doc,
      activeNodeId,
      inspectedIntermediate,
      xtbCustomPath,
      active3DSdf,
      computeSettings,
      sandboxConditions,
    } = get();
    const target = inspectedIntermediate
      ? { id: inspectedIntermediate.id, title: inspectedIntermediate.title, graph: inspectedIntermediate.graph }
      : doc.nodes.find((n) => n.id === activeNodeId);
    if (!target || target.graph.atoms.length === 0) return;

    const selectedEngines = computeSettings.manualOptEngines;
    const method: 'gfn2' | 'gfnff' = selectedEngines.includes('xtb-gfn2') ? 'gfn2' : 'gfnff';

    if (!inspectedIntermediate && activeNodeId) {
      await get().enqueueNodesForOptimization([activeNodeId], {
        kind: 'optimize',
        force: true,
        methodOverride: method,
      });
      return;
    }

    const isDesktop = isTauriRuntime();
    const effectiveSolvent = resolveEffectiveMoleculeSolvent(
      computeSettings,
      sandboxConditions.solvent
    );
    const xtbOpts = buildXtbRunOptions(computeSettings, 'opt', 1, method);
    set({
      isXtbRunning: true,
      computeQueueProgress: {
        active: true,
        kind: 'optimize',
        completed: 0,
        total: 1,
        activeNodeIds: [target.id],
      },
      statusMessage: isDesktop ? '正在调用计算引擎优化…' : '正在运行轻量 3D 优化…',
    });
    try {
      const allAtomXyz = sdfToAllAtomXyz(active3DSdf, target.title);
      const res = await runXtbRefine(
        target.graph,
        xtbCustomPath,
        allAtomXyz,
        effectiveSolvent,
        target.id,
        xtbOpts
      );
      const nextGraph = cloneGraph(target.graph);
      const nHeavy = nextGraph.atoms.length;
      if (res.optimized_coords_3d.length >= nHeavy) {
        nextGraph.atoms.forEach((a, i) => {
          a.pos_3d = res.optimized_coords_3d[i];
        });
      }
      if (res.partial_charges.length >= nHeavy) {
        nextGraph.overlays.partial_charges = res.partial_charges.slice(0, nHeavy);
        nextGraph.overlays.charge_source = isDesktop ? 'XtbL3' : 'GasteigerL1';
      }
      if (res.fukui_nucleophilic.length >= nHeavy) {
        nextGraph.overlays.fukui_nucleophilic = res.fukui_nucleophilic.slice(0, nHeavy);
      }
      if (res.fukui_electrophilic.length >= nHeavy) {
        nextGraph.overlays.fukui_electrophilic = res.fukui_electrophilic.slice(0, nHeavy);
      }

      const patchedSdf =
        patchSdfWithCoords3D(active3DSdf, res.optimized_coords_3d, true) ??
        exportV2000Molfile(nextGraph, target.title);
      nextGraph.sdf_3d = patchedSdf;

      const latestInt = get().inspectedIntermediate;
      const stillSameTarget = Boolean(latestInt && latestInt.id === target.id);
      set({
        ...(stillSameTarget
          ? {
              inspectedIntermediate: { ...latestInt!, graph: nextGraph },
              active3DSdf: patchedSdf,
              active3DSource: isDesktop ? (method === 'gfnff' ? 'GFN-FF' : 'GFN2-xTB') : 'Web-UFF/EEQ',
              active3DError: null,
            }
          : {}),
        isXtbRunning: false,
        computeQueueProgress: { ...IDLE_COMPUTE_PROGRESS },
        statusMessage: `优化完成，总能量 ${res.total_energy_hartree?.toFixed(4) ?? '—'} Eh`,
      });
    } catch (err: unknown) {
      set({
        isXtbRunning: false,
        computeQueueProgress: { ...IDLE_COMPUTE_PROGRESS },
        statusMessage: err instanceof Error ? err.message : '构象优化失败',
      });
    }
  },

  importByNameOrSmiles: async (query) => {
    const q = query.trim();
    if (!q) return false;
    set({ statusMessage: `正在查找「${q}」…` });
    try {
      let smiles = q;
      let title = q;
      let sourceLabel = 'SMILES';
      let speciesMeta: SpeciesCardMeta | undefined;

      // 先走确定性字典 -> OPSIN -> PubChem；若本身就是合法 SMILES 则直接进 Worker
      try {
        const hit = await lookupStructureByName(q);
        smiles = hit.smiles;
        title = hit.name;
        speciesMeta = hit.speciesMeta;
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
      await get().importGraphAsNewNode(title, graph, sourceLabel, speciesMeta);
      return true;
    } catch (err: unknown) {
      const isCas = /^\d{2,7}-\d{2}-\d$/.test(q);
      const rawMsg = err instanceof Error ? err.message : '';
      const msg = isCas
        ? `未检索到 CAS ${q} 的单一分子结构（可能为聚合物/混合物或离线库未收录）`
        : rawMsg
          ? `无法解析「${q}」：${rawMsg}`
          : `无法识别「${q}」（非有效 SMILES / CAS / 物质名称）`;
      set({ statusMessage: msg });
      get().flashStatusLight('error', '解析失败');
      return false;
    }
  },

  importGraphAsNewNode: async (title, graph, sourceLabel, speciesMeta) => {
    const { doc } = get();
    const id = `node-${Date.now()}`;
    const analyzed = await analyzeGraph(graph, true);
    const importedGraph = cloneGraph(analyzed.graph);
    applyCageLayoutToGraph(importedGraph);
    const sysImported = generateSystematicNameOffline(importedGraph);
    const hasZhTitle = /[\u4e00-\u9fff]/.test(title);
    const isRegistryOrRaw =
      isDatabaseRegistryId(title) || looksLikeRawSmilesOrFormula(title) || !title.trim();
    // 强制优先采用常用名/系统命名：若传入标题为 CAS 号、数据库编号、裸 SMILES/分子式或无中文名，自动解析规范名称
    const needsNameResolution = isRegistryOrRaw || !hasZhTitle;
    const speciesTitle = speciesMeta?.nameZh?.trim() || '';
    let resolvedTitle = speciesTitle || (isRegistryOrRaw ? (sysImported.nameZh || title) : title);
    const formulaPlain = computeSummary(importedGraph).formula;
    let resolvedIupacEn =
      sysImported.nameEn &&
      sysImported.nameEn !== 'Empty' &&
      sysImported.nameEn !== 'inorganic species' &&
      sysImported.nameEn !== formulaPlain
        ? sysImported.nameEn
        : undefined;
    let resolvedCommon: string | undefined;
    let resolvedInchiKey: string | undefined;
    let offlineSource: string | undefined;
    if (speciesMeta) {
      if (speciesMeta.nameEn && speciesMeta.nameEn !== formulaPlain) resolvedIupacEn = speciesMeta.nameEn;
      resolvedCommon = formatDistinctCommonName(speciesMeta.commonNameZh, resolvedTitle, resolvedIupacEn);
    }

    try {
      const offlineHit = await resolveStructureName(analyzed.graph, { allowOnline: false });
      offlineSource = offlineHit.source;
      const hitHasValidName =
        Boolean(offlineHit.nameZh) &&
        offlineHit.nameEn !== 'inorganic species' &&
        offlineHit.nameEn !== 'Empty' &&
        !isDatabaseRegistryId(offlineHit.nameZh);
      // 命中百科/词典常用名（kb-tier0 / kb-sqlite / user-override）时强制优先使用；否则仅在原标题缺失/为编号/非中文时替换
      if (
        !speciesMeta &&
        hitHasValidName &&
        (offlineHit.source === 'user-override' ||
          offlineHit.source === 'kb-tier0' ||
          offlineHit.source === 'kb-sqlite' ||
          needsNameResolution)
      ) {
        resolvedTitle = offlineHit.nameZh;
      }
      if (
        !speciesMeta &&
        offlineHit.nameEn &&
        offlineHit.nameEn !== 'Empty' &&
        offlineHit.nameEn !== 'inorganic species' &&
        offlineHit.nameEn !== formulaPlain
      ) {
        resolvedIupacEn = offlineHit.nameEn;
      }
      if (!speciesMeta) {
        resolvedCommon = formatDistinctCommonName(
          offlineHit.commonNameZh || offlineHit.commonNameEn,
          resolvedTitle,
          resolvedIupacEn
        );
      }
      resolvedInchiKey = offlineHit.inchikey;
    } catch {
      // 回退离线规则名
    }

    const { tabs: curTabs, activeTabId: curActiveTabId } = get();
    const activeViewport = curTabs.find((t) => t.id === curActiveTabId)?.viewport;
    const freePos = findFreeCanvasPosition(doc.nodes, doc.edges, activeViewport);
    const newNode: CanvasNode = {
      id,
      title: resolvedTitle,
      x: freePos.x,
      y: freePos.y,
      graph: { ...importedGraph, id },
      notes: sourceLabel ? `来源：${sourceLabel}` : '',
      iupac_en: resolvedIupacEn,
      common_name: resolvedCommon,
      inchikey: resolvedInchiKey,
      medium_state: resolveMediumState({ title: resolvedTitle, graph: importedGraph }),
      ...(speciesMeta
        ? {
            species_id: speciesMeta.speciesId,
            allotrope: speciesMeta.allotrope,
            structure_kind: speciesMeta.structureKind,
            cas: speciesMeta.cas,
            formula_unit: speciesMeta.formulaUnit,
            thermo_key: speciesMeta.thermoKey,
            phase_at_stp: speciesMeta.phaseAtSTP,
          }
        : {}),
    };
    const needFocusImported = (() => {
      if (!activeViewport) return true;
      const vw = activeViewport.viewW || (typeof window !== 'undefined' ? Math.max(480, window.innerWidth - 360) : 960);
      const vh = activeViewport.viewH || (typeof window !== 'undefined' ? Math.max(360, window.innerHeight - 130) : 640);
      const sx = freePos.x * activeViewport.zoom + activeViewport.panX;
      const sy = freePos.y * activeViewport.zoom + activeViewport.panY;
      return sx < 16 || sy < 16 || sx + 280 * activeViewport.zoom > vw - 16 || sy + 244 * activeViewport.zoom > vh - 16;
    })();
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(s.undoLimit - 1)), s.doc],
      redoStack: [],
      doc: { ...s.doc, nodes: [...s.doc.nodes, newNode] },
      activeNodeId: id,
      ...(needFocusImported ? { canvasFocusRequest: { nodeId: id, seq: Date.now() } } : {}),
      statusMessage: `已导入「${resolvedTitle}」（${computeSummary(analyzed.graph).formula}${sourceLabel ? ` · ${sourceLabel}` : ''}）`,
    }));
    void get().refreshActive3D();
    if (!speciesMeta && needsNameResolution && (!offlineSource || offlineSource === 'iupac-rules')) {
      scheduleNodeNameEnrichment(id, resolvedTitle, newNode.graph, set);
    }
  },

  importRawFile: async (fileName, ext, text, binary, filePath) => {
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

    // 2b. ChemDraw .cdxml 无损导入（多分子 + 反应箭头步骤）
    if (lower === 'cdxml' || text.includes('<CDXML')) {
      const parsed = importCdxmlToCanvasNodes(text);
      if (parsed.nodes.length > 0) {
        const curDoc = get().doc;
        const stamp = Date.now();
        const newEdges: ReactionEdge[] = parsed.reactions.map((rxn, idx) => ({
          id: `cdxml-edge-${stamp}-${idx}`,
          reactants: rxn.reactantIndices.map((ni, rIdx) => ({
            node_id: parsed.nodes[ni].id,
            coeff: 1,
            equiv: 1,
            mass_g: rIdx === 0 ? 1.0 : null,
            moles_mmol: 0,
            is_limiting: rIdx === 0,
          })),
          products: rxn.productIndices.map((ni) => ({
            node_id: parsed.nodes[ni].id,
            coeff: 1,
            equiv: 1,
            mass_g: null,
            moles_mmol: 0,
            is_limiting: false,
          })),
          yield_percent: rxn.yieldPercent,
          reagents_text: rxn.reagentsText,
          mechanism_arrows: [],
        }));
        const mergedDoc: CanvasDocument = {
          ...curDoc,
          nodes: [...curDoc.nodes, ...parsed.nodes],
          edges: [...curDoc.edges, ...newEdges],
        };
        mergedDoc.nodes = applyAutoLayoutToNodes(mergedDoc);
        const recomputed = await recomputeCanvasDag(mergedDoc);
        set((st) => ({
          undoStack: [...st.undoStack.slice(-(get().undoLimit - 1)), st.doc],
          redoStack: [],
          doc: recomputed,
          activeNodeId: parsed.nodes[0].id,
          statusMessage: `已导入 ChemDraw CDXML「${fileName}」：${parsed.nodes.length} 个分子、${newEdges.length} 步反应`,
        }));
        void get().refreshActive3D();
        return;
      }
    }

    // 2c. .cproj / carbene-project-v1 完整多画布项目包（含全部画布、笔记与草稿）
    if (lower === 'cproj' || lower === 'json') {
      try {
        const raw = JSON.parse(text) as {
          format?: string;
          projectName?: string;
          activeTabId?: string;
          canvases?: Array<{
            id?: string;
            title?: string;
            activeNodeId?: string;
            viewport?: TabViewport;
            doc?: CanvasDocument;
          }>;
        };
        if (raw && raw.format === 'carbene-project-v1' && Array.isArray(raw.canvases) && raw.canvases.length > 0) {
          const restoredTabs: WorkspaceTabItem[] = raw.canvases
            .filter((c) => c && c.doc && Array.isArray(c.doc.nodes))
            .map((c, idx) => {
              const d = c.doc!;
              return {
                id: c.id || `tab-${Date.now()}-${idx}`,
                title: c.title || d.title || `画布 ${idx + 1}`,
                doc: {
                  ...d,
                  title: c.title || d.title || `画布 ${idx + 1}`,
                  nodes: d.nodes.map((n) => ({ ...n, notes: typeof n.notes === 'string' ? n.notes : '' })),
                  edges: (d.edges ?? []).map((e) => ({
                    ...e,
                    reagents_text: typeof e.reagents_text === 'string' ? e.reagents_text : '',
                    mechanism_arrows: Array.isArray(e.mechanism_arrows) ? e.mechanism_arrows : [],
                  })),
                },
                activeNodeId: c.activeNodeId || d.nodes[0]?.id || '',
                editingNodeId: null,
                undoStack: [],
                redoStack: [],
                viewport: c.viewport,
              };
            });
          if (restoredTabs.length > 0) {
            const nextActiveTab = restoredTabs.find((t) => t.id === raw.activeTabId) ?? restoredTabs[0];
            const nextProjectName =
              raw.projectName?.trim() ||
              fileName.replace(/\.(cproj|json)$/i, '').trim() ||
              '未命名项目';
            try { window.localStorage.setItem('carbene.projectName.v1', nextProjectName); } catch {}
            savePersistedWorkspaceTabs(restoredTabs, nextActiveTab.id, nextActiveTab.doc, nextActiveTab.activeNodeId);
            set({
              projectName: nextProjectName,
              tabs: restoredTabs,
              activeTabId: nextActiveTab.id,
              doc: nextActiveTab.doc,
              activeNodeId: nextActiveTab.activeNodeId,
              selectedNodeIds: [],
              editingNodeId: null,
              editorViewMode: '2d',
              undoStack: [],
              redoStack: [],
              statusMessage: `已加载完整项目「${nextProjectName}」（${restoredTabs.length} 个画布及全部草稿笔记）`,
            });
            if (nextActiveTab.activeNodeId) void get().refreshActive3D();
            return;
          }
        }
      } catch {
        // 非项目包 JSON，继续尝试单画布解析
      }
    }

    // 3. .r2c / .chemdoc 工程文件（兼容 v2 封包与旧版裸 CanvasDocument）
    if (lower === 'r2c' || lower === 'chemdoc' || lower === 'json') {
      const parsedDoc = parseR2cOrChemdoc(text);
      if (parsedDoc && Array.isArray(parsedDoc.nodes)) {
        const normalizedDoc: CanvasDocument = {
          ...parsedDoc,
          nodes: parsedDoc.nodes.map((n) => ({
            ...n,
            notes: typeof n.notes === 'string' ? n.notes : '',
          })),
          edges: (parsedDoc.edges ?? []).map((e) => ({
            ...e,
            reagents_text: typeof e.reagents_text === 'string' ? e.reagents_text : '',
            mechanism_arrows: Array.isArray(e.mechanism_arrows) ? e.mechanism_arrows : [],
          })),
        };
        let recomputed = normalizedDoc;
        try {
          recomputed = await recomputeCanvasDag(normalizedDoc);
        } catch (err) {
          console.warn('[importRawFile] recomputeCanvasDag failed, falling back to normalized doc:', err);
          recomputed = normalizedDoc;
        }
        const resolvedPath = (lower === 'r2c' || lower === 'chemdoc') && filePath ? filePath : null;
        const fileBaseTitle = fileName.replace(/\.(r2c|chemdoc|json)$/i, '').trim();
        const tabTitle = fileBaseTitle || recomputed.title || '工作区';
        const titledDoc: CanvasDocument = { ...recomputed, title: tabTitle };
        if (resolvedPath) {
          rememberPersistedFilePath(get().activeTabId, titledDoc.id, resolvedPath);
        }
        set((st) => {
          const nextTabs = st.tabs.map((t) =>
            t.id === st.activeTabId
              ? {
                  ...t,
                  title: tabTitle,
                  doc: titledDoc,
                  activeNodeId: titledDoc.nodes[0]?.id ?? '',
                  filePath: resolvedPath,
                }
              : t
          );
          savePersistedWorkspaceTabs(nextTabs, st.activeTabId, titledDoc, titledDoc.nodes[0]?.id ?? '');
          return {
            doc: titledDoc,
            activeNodeId: titledDoc.nodes[0]?.id ?? '',
            editingNodeId: null,
            tabs: nextTabs,
            statusMessage:
              titledDoc.nodes.length === 0
                ? `已打开空白工程文件「${fileName}」${resolvedPath ? `（${resolvedPath}）` : ''}`
                : `已打开 Carbene 工程文件「${fileName}」（${titledDoc.nodes.length} 个分子）${resolvedPath ? ` · ${resolvedPath}` : ''}`,
          };
        });
        get().flashStatusLight('success', '已打开');
        void get().refreshActive3D();
        return;
      }
      set({ statusMessage: `无法解析「${fileName}」：文件格式不合法或缺少节点列表` });
      get().flashStatusLight('error', '打开失败');
      return;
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

    set({ statusMessage: `暂无法直接解析「${fileName}」（支持 .r2c / .chemdoc / Smart-PNG / Smart-SVG / .mol / .sdf）` });
  },

  saveCurrentProject: async () => {
    const { doc, tabs, activeTabId } = get();
    const activeTab = tabs.find((t) => t.id === activeTabId);
    // 严格以当前标签页已绑定的合法 filePath 为准；空白或默认未命名画布绝不静默覆写旧文件，必须弹出「另存为」
    const rawPath = activeTab?.filePath?.trim() || null;
    const baseName = rawPath ? (rawPath.split(/[\\/]/).pop()?.replace(/\.(r2c|chemdoc|json)$/i, '').trim() || '') : '';
    const tabTitle = (activeTab?.title || doc.title || '').trim();
    const isUntitledMismatch =
      !tabTitle ||
      (/^(?:未命名化学画布|未命名|工作区(?:\s*\d+)?|Workspace(?:\s*\d+)?)$/i.test(tabTitle) && tabTitle !== baseName);
    const existingPath = rawPath && !isUntitledMismatch ? rawPath : null;
    if (existingPath && isTauriRuntime()) {
      try {
        const writtenPath = await writeTextFileToPath(existingPath, serializeR2cProject(doc));
        const savedFileName = writtenPath.split(/[\\/]/).pop() || writtenPath;
        rememberPersistedFilePath(activeTabId, doc.id, writtenPath);
        void dbSaveProject(doc).catch(() => {});
        set((st) => {
          const nextTabs = st.tabs.map((t) =>
            t.id === activeTabId ? { ...t, doc, filePath: writtenPath } : t
          );
          savePersistedWorkspaceTabs(nextTabs, activeTabId, doc, st.activeNodeId);
          return {
            tabs: nextTabs,
            statusMessage: `已保存至 ${writtenPath}`,
          };
        });
        get().flashStatusLight('success', `已保存 ${savedFileName}`);
        return;
      } catch (err) {
        console.error('[saveCurrentProject] writeTextFileToPath failed:', err);
        set({
          statusMessage: `原路径静默保存失败（${String(err)}），请使用「另存为」选择新路径`,
        });
        get().flashStatusLight('error', '保存失败');
        return;
      }
    }
    await get().saveCurrentProjectAs();
  },

  saveCurrentProjectAs: async () => {
    const { doc, activeTabId } = get();
    const safeName = doc.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'workspace';
    const savedPath = await saveTextFile(
      `${safeName}.r2c`,
      'Carbene 工程文件 (.r2c)',
      ['r2c'],
      serializeR2cProject(doc)
    );
    if (!savedPath) {
      set({ statusMessage: '已取消保存' });
      return;
    }
    const savedBaseName = savedPath.split(/[\\/]/).pop()?.replace(/\.(r2c|chemdoc)$/i, '').trim() || doc.title;
    const titledDoc: CanvasDocument = { ...doc, title: savedBaseName };
    rememberPersistedFilePath(activeTabId, titledDoc.id, savedPath);
    void dbSaveProject(titledDoc).catch(() => {});
    set((st) => {
      const nextTabs = st.tabs.map((t) =>
        t.id === activeTabId ? { ...t, title: savedBaseName, doc: titledDoc, filePath: savedPath } : t
      );
      savePersistedWorkspaceTabs(nextTabs, activeTabId, titledDoc, st.activeNodeId);
      return {
        doc: titledDoc,
        tabs: nextTabs,
        statusMessage: `已保存工程文件：${savedPath}`,
      };
    });
    get().flashStatusLight('success', '已保存');
  },

  saveTabById: async (tabId, opts) => {
    const { tabs, activeTabId, doc } = get();
    const tab = tabs.find((t) => t.id === tabId);
    const targetDoc = tabId === activeTabId ? doc : tab?.doc;
    if (!targetDoc) return false;
    const existingPath = tab?.filePath?.trim() || null;
    if (!opts?.forceSaveAs && existingPath && isTauriRuntime()) {
      try {
        const writtenPath = await writeTextFileToPath(existingPath, serializeR2cProject(targetDoc));
        rememberPersistedFilePath(tabId, targetDoc.id, writtenPath);
        void dbSaveProject(targetDoc).catch(() => {});
        set((st) => {
          const nextTabs = st.tabs.map((t) => (t.id === tabId ? { ...t, doc: targetDoc, filePath: writtenPath } : t));
          savePersistedWorkspaceTabs(nextTabs, st.activeTabId, st.doc, st.activeNodeId);
          return { tabs: nextTabs };
        });
        return true;
      } catch (err) {
        console.error('[saveTabById] writeTextFileToPath failed:', err);
      }
    }
    const safeName = targetDoc.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'workspace';
    let savedPath: string | null = null;
    try {
      savedPath = await saveTextFile(
        `${safeName}.r2c`,
        'Carbene 工程文件 (.r2c)',
        ['r2c'],
        serializeR2cProject(targetDoc)
      );
    } catch (err) {
      console.error('[saveTabById] saveTextFile failed:', err);
      set({ statusMessage: '已取消保存' });
      return false;
    }
    const cleanSavedPath = typeof savedPath === 'string' ? savedPath.trim() : '';
    if (cleanSavedPath.length > 0) {
      const savedBaseName = cleanSavedPath.split(/[\\/]/).pop()?.replace(/\.(r2c|chemdoc)$/i, '').trim() || targetDoc.title;
      const titledDoc: CanvasDocument = { ...targetDoc, title: savedBaseName };
      rememberPersistedFilePath(tabId, titledDoc.id, cleanSavedPath);
      set((st) => {
        const nextDoc = tabId === activeTabId ? titledDoc : st.doc;
        const nextTabs = st.tabs.map((t) => (t.id === tabId ? { ...t, title: savedBaseName, doc: titledDoc, filePath: cleanSavedPath } : t));
        savePersistedWorkspaceTabs(nextTabs, st.activeTabId, nextDoc, st.activeNodeId);
        return {
          doc: nextDoc,
          tabs: nextTabs,
          statusMessage: `已保存工程文件：${cleanSavedPath}`,
        };
      });
      void dbSaveProject(titledDoc).catch(() => {});
      return true;
    }
    set({ statusMessage: '已取消保存' });
    return false;
  },

  saveAllProjects: async () => {
    const { tabs, activeTabId, doc } = get();
    if (tabs.length === 0) return;
    let savedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    for (const tab of tabs) {
      const latestState = get();
      const liveTab = latestState.tabs.find((t) => t.id === tab.id);
      const targetDoc = tab.id === activeTabId ? doc : liveTab?.doc ?? tab.doc;
      if (!targetDoc) continue;
      const existingPath = liveTab?.filePath?.trim() || null;
      if (existingPath && isTauriRuntime()) {
        try {
          const writtenPath = await writeTextFileToPath(existingPath, serializeR2cProject(targetDoc));
          rememberPersistedFilePath(tab.id, targetDoc.id, writtenPath);
          void dbSaveProject(targetDoc).catch(() => {});
          set((st) => ({
            tabs: st.tabs.map((t) => (t.id === tab.id ? { ...t, doc: targetDoc, filePath: writtenPath } : t)),
          }));
          savedCount += 1;
          continue;
        } catch (err) {
          console.error('[saveAllProjects] writeTextFileToPath failed:', existingPath, err);
          failedCount += 1;
          continue;
        }
      }
      const safeName = targetDoc.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'workspace';
      const savedPath = await saveTextFile(
        `${safeName}.r2c`,
        'Carbene 工程文件 (.r2c)',
        ['r2c'],
        serializeR2cProject(targetDoc)
      );
      if (savedPath) {
        const savedBaseName = savedPath.split(/[\\/]/).pop()?.replace(/\.(r2c|chemdoc)$/i, '').trim() || targetDoc.title;
        const titledDoc: CanvasDocument = { ...targetDoc, title: savedBaseName };
        rememberPersistedFilePath(tab.id, titledDoc.id, savedPath);
        set((st) => ({
          doc: tab.id === st.activeTabId ? titledDoc : st.doc,
          tabs: st.tabs.map((t) => (t.id === tab.id ? { ...t, title: savedBaseName, doc: titledDoc, filePath: savedPath } : t)),
        }));
        void dbSaveProject(titledDoc).catch(() => {});
        savedCount += 1;
      } else {
        skippedCount += 1;
      }
    }
    const finalState = get();
    savePersistedWorkspaceTabs(finalState.tabs, finalState.activeTabId, finalState.doc, finalState.activeNodeId);
    set({
      statusMessage:
        failedCount > 0
          ? `已保存 ${savedCount} 个画布，${failedCount} 个原路径写入失败${skippedCount > 0 ? `，跳过 ${skippedCount} 个` : ''}`
          : skippedCount > 0
            ? `已保存 ${savedCount} 个画布，跳过 ${skippedCount} 个`
            : `已全部保存 ${savedCount} 个画布`,
    });
    if (failedCount > 0) {
      get().flashStatusLight('error', '部分保存失败');
    } else if (savedCount > 0) {
      get().flashStatusLight('success', '已全部保存');
    }
  },

  saveAllProjectsAs: async () => {
    const { tabs, activeTabId, doc } = get();
    if (tabs.length === 0) return;
    if (isTauriRuntime()) {
      const folder = await pickFolder();
      if (!folder) {
        set({ statusMessage: '已取消全部另存为' });
        return;
      }
      const sep = folder.includes('\\') ? '\\' : '/';
      const cleanFolder = folder.replace(/[\\/]+$/, '');
      const usedNames = new Set<string>();
      const updatedPaths = new Map<string, string>();
      let savedCount = 0;
      for (let i = 0; i < tabs.length; i += 1) {
        const tab = tabs[i];
        const targetDoc = tab.id === activeTabId ? doc : tab.doc;
        if (!targetDoc) continue;
        const base =
          (targetDoc.title || tab.title || `canvas_${i + 1}`).replace(/[^\w\u4e00-\u9fa5-]+/g, '_') ||
          `canvas_${i + 1}`;
        let candidate = base;
        let suffix = 2;
        while (usedNames.has(candidate.toLowerCase())) {
          candidate = `${base}_${suffix}`;
          suffix += 1;
        }
        usedNames.add(candidate.toLowerCase());
        const targetPath = `${cleanFolder}${sep}${candidate}.r2c`;
        await writeTextFileToPath(targetPath, serializeR2cProject(targetDoc));
        rememberPersistedFilePath(tab.id, targetDoc.id, targetPath);
        void dbSaveProject(targetDoc).catch(() => {});
        updatedPaths.set(tab.id, targetPath);
        savedCount += 1;
      }
      set((st) => {
        const nextTabs = st.tabs.map((t) => {
          const nextPath = updatedPaths.get(t.id);
          return nextPath ? { ...t, filePath: nextPath } : t;
        });
        savePersistedWorkspaceTabs(nextTabs, st.activeTabId, st.doc, st.activeNodeId);
        return {
          tabs: nextTabs,
          statusMessage: `已全部另存为 ${savedCount} 个工程文件至 ${cleanFolder}`,
        };
      });
      return;
    }

    let savedCount = 0;
    for (let i = 0; i < tabs.length; i += 1) {
      const tab = tabs[i];
      const targetDoc = tab.id === activeTabId ? doc : tab.doc;
      if (!targetDoc) continue;
      const safeName =
        (targetDoc.title || tab.title || `canvas_${i + 1}`).replace(/[^\w\u4e00-\u9fa5-]+/g, '_') ||
        `canvas_${i + 1}`;
      const savedPath = await saveTextFile(
        `${safeName}.r2c`,
        'Carbene 工程文件 (.r2c)',
        ['r2c'],
        serializeR2cProject(targetDoc)
      );
      if (savedPath) {
        set((st) => ({
          tabs: st.tabs.map((t) => (t.id === tab.id ? { ...t, filePath: savedPath } : t)),
        }));
        void dbSaveProject(targetDoc).catch(() => {});
        savedCount += 1;
      }
    }
    set({ statusMessage: `已全部另存为 ${savedCount} 个工程文件` });
  },

  reloadAllSubstancesOnStartup: async () => {
    const { tabs, activeTabId, doc } = get();
    const refreshDocCageLayouts = (d: CanvasDocument): CanvasDocument => ({
      ...d,
      nodes: d.nodes.map((n) => {
        if (n.graph.atoms.length === 0) return n;
        const g = cloneGraph(n.graph);
        g.atoms.forEach((a) => {
          a.pos_3d = null;
        });
        g.sdf_3d = null;
        applyCageLayoutToGraph(g);
        return { ...n, graph: g };
      }),
    });
    const freshDoc = refreshDocCageLayouts(doc);
    const reanalyzedNodes = await Promise.all(
      freshDoc.nodes.map(async (n) => {
        if (n.graph.atoms.length === 0) return n;
        try {
          const analyzed = await analyzeGraph(n.graph, true);
          const nextGraph = { ...analyzed.graph, id: n.id };
          applyCageLayoutToGraph(nextGraph);
          const isGenericTitle =
            /(?:可溶盐副产物|主产物|副产物|环加成产物|加成产物|取代产物|消除产物|氧化产物|还原产物|水解产物|缩合产物|偶联产物|脱羧产物|重排产物|热解产物|分解产物|产物)(?:\s*\(.*\))?$/.test(
              n.title.trim()
            );
          if (isGenericTitle) {
            const sys = resolveStructureNameSync(nextGraph);
            const hasValidSys = sys.nameEn !== 'inorganic species' && sys.nameEn !== 'Empty';
            const upgradedTitle =
              (hasValidSys && sys.nameZh) ||
              (hasValidSys && sys.nameEn) ||
              n.iupac_en ||
              analyzed.summary.formula ||
              n.title;
            return { ...n, title: upgradedTitle, graph: nextGraph };
          }
          return { ...n, graph: nextGraph };
        } catch {
          return n;
        }
      })
    );
    const nextDoc: CanvasDocument = { ...freshDoc, nodes: reanalyzedNodes };
    const nextTabs = tabs.map((t) =>
      t.id === activeTabId ? { ...t, doc: nextDoc } : { ...t, doc: refreshDocCageLayouts(t.doc) }
    );
    savePersistedWorkspaceTabs(nextTabs, activeTabId, nextDoc, get().activeNodeId);
    set({
      doc: nextDoc,
      tabs: nextTabs,
      active3DSdf: '',
    });
    await get().refreshActive3D();
  },

  restoreCrashAutosaveSnapshot: (snapshotJson) => {
    try {
      const parsed = JSON.parse(snapshotJson) as {
        tabs?: WorkspaceTabItem[];
        activeTabId?: string;
      };
      if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return false;
      const validTabs = parsed.tabs
        .filter(
          (t): t is WorkspaceTabItem =>
            Boolean(t && typeof t.id === 'string' && t.doc && Array.isArray(t.doc.nodes) && Array.isArray(t.doc.edges))
        )
        .map((t) => ({
          ...t,
          filePath:
            t.doc.nodes.length === 0 && t.doc.edges.length === 0
              ? null
              : typeof t.filePath === 'string' && t.filePath.trim()
                ? t.filePath.trim()
                : null,
        }));
      if (validTabs.length === 0) return false;
      const target =
        validTabs.find((t) => t.id === parsed.activeTabId) ?? validTabs[0];
      set({
        tabs: validTabs,
        activeTabId: target.id,
        doc: target.doc,
        activeNodeId: target.activeNodeId || target.doc.nodes[0]?.id || '',
        editingNodeId: null,
        statusMessage: `检测到上次意外关闭，已从数据目录自动恢复 ${validTabs.length} 个画布`,
      });
      return true;
    } catch {
      return false;
    }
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
    set((s) => {
      const validIds = new Set(prev.nodes.map((n) => n.id));
      const nextSel = s.selectedNodeIds.filter((id) => validIds.has(id));
      const nextActive = validIds.has(s.activeNodeId) ? s.activeNodeId : (prev.nodes[0]?.id ?? '');
      return {
        doc: prev,
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack, doc],
        selectedNodeIds: nextSel,
        activeNodeId: nextActive,
        statusMessage: '已撤销上一步操作',
      };
    });
  },

  redo: () => {
    const { redoStack, doc } = get();
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    set((s) => {
      const validIds = new Set(next.nodes.map((n) => n.id));
      const nextSel = s.selectedNodeIds.filter((id) => validIds.has(id));
      const nextActive = validIds.has(s.activeNodeId) ? s.activeNodeId : (next.nodes[0]?.id ?? '');
      return {
        doc: next,
        undoStack: [...s.undoStack, doc],
        redoStack: s.redoStack.slice(0, -1),
        selectedNodeIds: nextSel,
        activeNodeId: nextActive,
        statusMessage: '已重做操作',
      };
    });
  },

  setLocale: (locale) => {
    const normalized: 'zh' | 'en' = locale === 'en' ? 'en' : 'zh';
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('carbene_name_display_locale', normalized);
      }
    } catch {
      // ignore storage failure
    }
    set({
      locale: normalized,
      nameDisplayLocale: normalized,
      statusMessage: normalized === 'en' ? 'Switched interface language to English' : '已切换界面语言为中文',
    });
  },

  newTab: (title) => {
    const s = get();
    const syncedTabs = s.tabs.map((t) =>
      t.id === s.activeTabId
        ? {
            ...t,
            title: s.doc.title || t.title,
            doc: s.doc,
            activeNodeId: s.activeNodeId,
            editingNodeId: s.editingNodeId,
            undoStack: s.undoStack,
            redoStack: s.redoStack,
          }
        : t
    );
    const nextNum = syncedTabs.length + 1;
    const newId = `tab-${Date.now()}-${nextNum}`;
    const blank = buildEmptyCanvasDoc();
    blank.id = `carbene-workspace-${nextNum}`;
    blank.title = title?.trim() || (s.locale === 'en' ? `Workspace ${nextNum}` : `工作区 ${nextNum}`);
    const nextTab: WorkspaceTabItem = {
      id: newId,
      title: blank.title,
      doc: blank,
      activeNodeId: '',
      editingNodeId: null,
      undoStack: [],
      redoStack: [],
    };
    const nextTabs = [...syncedTabs, nextTab];
    savePersistedWorkspaceTabs(nextTabs, newId, blank, '');
    set({
      tabs: nextTabs,
      activeTabId: newId,
      doc: blank,
      activeNodeId: '',
      selectedNodeIds: [],
      editingNodeId: null,
      undoStack: [],
      redoStack: [],
      statusMessage: s.locale === 'en' ? `Opened ${blank.title}` : `已新建画布标签页：${blank.title}`,
    });
  },

  newTabWithPreset: (preset) => {
    const s = get();
    const syncedTabs = s.tabs.map((t) =>
      t.id === s.activeTabId
        ? {
            ...t,
            title: s.doc.title || t.title,
            doc: s.doc,
            activeNodeId: s.activeNodeId,
            editingNodeId: s.editingNodeId,
            undoStack: s.undoStack,
            redoStack: s.redoStack,
          }
        : t
    );
    const nextNum = syncedTabs.length + 1;
    const newId = `tab-${Date.now()}-${nextNum}`;
    const doc =
      preset === 'carbene'
        ? buildCarbeneTeachingRouteDoc()
        : preset === 'alkene'
          ? buildTeachingRouteDoc()
          : buildEmptyCanvasDoc();
    if (preset === 'blank') {
      doc.id = `carbene-workspace-${nextNum}`;
      doc.title = s.locale === 'en' ? `Workspace ${nextNum}` : `工作区 ${nextNum}`;
    }
    const firstActiveId = doc.nodes[0]?.id ?? '';
    const nextTab: WorkspaceTabItem = {
      id: newId,
      title: doc.title,
      doc,
      activeNodeId: firstActiveId,
      editingNodeId: null,
      undoStack: [],
      redoStack: [],
    };
    const nextTabs = [...syncedTabs, nextTab];
    savePersistedWorkspaceTabs(nextTabs, newId, doc, firstActiveId);
    set({
      tabs: nextTabs,
      activeTabId: newId,
      doc,
      activeNodeId: firstActiveId,
      selectedNodeIds: [],
      editingNodeId: null,
      undoStack: [],
      redoStack: [],
      statusMessage: s.locale === 'en' ? `Opened tab: ${doc.title}` : `已在新标签页打开：${doc.title}`,
    });
    if (firstActiveId) void get().refreshActive3D();
  },

  switchTab: (tabId) => {
    const s = get();
    if (tabId === s.activeTabId) return;
    const target = s.tabs.find((t) => t.id === tabId);
    if (!target) return;
    const syncedTabs = s.tabs.map((t) =>
      t.id === s.activeTabId
        ? {
            ...t,
            title: s.doc.title || t.title,
            doc: s.doc,
            activeNodeId: s.activeNodeId,
            editingNodeId: s.editingNodeId,
            undoStack: s.undoStack,
            redoStack: s.redoStack,
          }
        : t
    );
    savePersistedWorkspaceTabs(syncedTabs, target.id, target.doc, target.activeNodeId);
    set({
      tabs: syncedTabs,
      activeTabId: target.id,
      doc: target.doc,
      activeNodeId: target.activeNodeId,
      selectedNodeIds: [],
      editingNodeId: target.editingNodeId,
      undoStack: target.undoStack,
      redoStack: target.redoStack,
      statusMessage: s.locale === 'en' ? `Switched to ${target.title}` : `已切换至画布：${target.title}`,
    });
    if (target.activeNodeId) void get().refreshActive3D();
  },

  closeTab: (tabId) => {
    const s = get();
    const closingTab = s.tabs.find((t) => t.id === tabId);
    if (closingTab) {
      forgetPersistedFilePath(closingTab.id, closingTab.doc.id);
    }
    if (s.tabs.length <= 1) {
      const fresh = buildEmptyCanvasDoc();
      const resetId = `tab-${Date.now()}`;
      const resetTabs: WorkspaceTabItem[] = [
        {
          id: resetId,
          title: fresh.title,
          doc: fresh,
          activeNodeId: '',
          editingNodeId: null,
          undoStack: [],
          redoStack: [],
          filePath: null,
          viewport: { panX: 30, panY: 20, zoom: 0.95 },
        },
      ];
      savePersistedWorkspaceTabs(resetTabs, resetId, fresh, '');
      set({
        tabs: resetTabs,
        activeTabId: resetId,
        doc: fresh,
        activeNodeId: '',
        selectedNodeIds: [],
        editingNodeId: null,
        undoStack: [],
        redoStack: [],
        lastSandboxReport: null,
        statusMessage: s.locale === 'en' ? 'Reset workspace to blank canvas' : '已重置为空白画布',
      });
      return;
    }
    const idx = s.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const remaining = s.tabs.filter((t) => t.id !== tabId);
    if (tabId !== s.activeTabId) {
      savePersistedWorkspaceTabs(remaining, s.activeTabId, s.doc, s.activeNodeId);
      set({ tabs: remaining });
      return;
    }
    const nextTarget = remaining[Math.min(idx, remaining.length - 1)];
    savePersistedWorkspaceTabs(remaining, nextTarget.id, nextTarget.doc, nextTarget.activeNodeId);
    set({
      tabs: remaining,
      activeTabId: nextTarget.id,
      doc: nextTarget.doc,
      activeNodeId: nextTarget.activeNodeId,
      selectedNodeIds: [],
      editingNodeId: nextTarget.editingNodeId,
      undoStack: nextTarget.undoStack,
      redoStack: nextTarget.redoStack,
      statusMessage: s.locale === 'en' ? `Closed tab, switched to ${nextTarget.title}` : `已关闭标签页，切换至：${nextTarget.title}`,
    });
    if (nextTarget.activeNodeId) void get().refreshActive3D();
  },

  closeOtherTabs: (tabId) => {
    const s = get();
    const keep = s.tabs.find((t) => t.id === tabId);
    if (!keep) return;
    const syncedKeep: WorkspaceTabItem =
      keep.id === s.activeTabId
        ? {
            ...keep,
            title: s.doc.title || keep.title,
            doc: s.doc,
            activeNodeId: s.activeNodeId,
            editingNodeId: s.editingNodeId,
            undoStack: s.undoStack,
            redoStack: s.redoStack,
          }
        : keep;
    savePersistedWorkspaceTabs([syncedKeep], syncedKeep.id, syncedKeep.doc, syncedKeep.activeNodeId);
    set({
      tabs: [syncedKeep],
      activeTabId: syncedKeep.id,
      doc: syncedKeep.doc,
      activeNodeId: syncedKeep.activeNodeId,
      selectedNodeIds: [],
      editingNodeId: syncedKeep.editingNodeId,
      undoStack: syncedKeep.undoStack,
      redoStack: syncedKeep.redoStack,
      statusMessage: s.locale === 'en' ? `Kept only ${syncedKeep.title}` : `已关闭其他标签页，保留：${syncedKeep.title}`,
    });
  },

  renameTab: (tabId, title) => {
    const clean = title.trim();
    if (!clean) return;
    set((s) => {
      const nextDoc = s.activeTabId === tabId ? { ...s.doc, title: clean } : s.doc;
      const nextTabs = s.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              title: clean,
              doc: s.activeTabId === tabId ? nextDoc : { ...t.doc, title: clean },
            }
          : t
      );
      savePersistedWorkspaceTabs(nextTabs, s.activeTabId, nextDoc, s.activeNodeId);
      return {
        tabs: nextTabs,
        doc: nextDoc,
        statusMessage: s.locale === 'en' ? `Renamed canvas to ${clean}` : `已重命名画布为「${clean}」`,
      };
    });
  },

  duplicateTab: (tabId) => {
    const s = get();
    const idx = s.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const src = s.tabs[idx];
    const srcDoc = src.id === s.activeTabId ? s.doc : src.doc;
    const clonedDoc = JSON.parse(JSON.stringify(srcDoc)) as CanvasDocument;
    const newId = `tab-${Date.now()}-${s.tabs.length + 1}`;
    const copyTitle = `${(src.id === s.activeTabId ? s.doc.title : src.title) || '画布'} (副本)`;
    clonedDoc.id = `${srcDoc.id}-copy-${Date.now()}`;
    clonedDoc.title = copyTitle;

    const syncedTabs = s.tabs.map((t) =>
      t.id === s.activeTabId
        ? {
            ...t,
            title: s.doc.title || t.title,
            doc: s.doc,
            activeNodeId: s.activeNodeId,
            editingNodeId: s.editingNodeId,
            undoStack: s.undoStack,
            redoStack: s.redoStack,
          }
        : t
    );
    const clonedTab: WorkspaceTabItem = {
      id: newId,
      title: copyTitle,
      doc: clonedDoc,
      activeNodeId: clonedDoc.nodes[0]?.id ?? '',
      editingNodeId: null,
      undoStack: [],
      redoStack: [],
      viewport: src.viewport,
    };
    const nextTabs = [
      ...syncedTabs.slice(0, idx + 1),
      clonedTab,
      ...syncedTabs.slice(idx + 1),
    ];
    savePersistedWorkspaceTabs(nextTabs, newId, clonedDoc, clonedTab.activeNodeId);
    set({
      tabs: nextTabs,
      activeTabId: newId,
      doc: clonedDoc,
      activeNodeId: clonedTab.activeNodeId,
      selectedNodeIds: [],
      editingNodeId: null,
      undoStack: [],
      redoStack: [],
      statusMessage: s.locale === 'en' ? `Duplicated tab: ${copyTitle}` : `已复制并打开新画布：${copyTitle}`,
    });
  },

  reorderTabs: (fromIndex, toIndex) => {
    set((s) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= s.tabs.length ||
        toIndex >= s.tabs.length
      ) {
        return {};
      }
      const next = [...s.tabs];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      savePersistedWorkspaceTabs(next, s.activeTabId, s.doc, s.activeNodeId);
      return { tabs: next };
    });
  },

  setTabViewport: (tabId, viewport) => {
    set((s) => {
      const target = s.tabs.find((t) => t.id === tabId);
      if (
        !target ||
        (target.viewport &&
          target.viewport.panX === viewport.panX &&
          target.viewport.panY === viewport.panY &&
          target.viewport.zoom === viewport.zoom &&
          target.viewport.viewW === viewport.viewW &&
          target.viewport.viewH === viewport.viewH)
      ) {
        return s;
      }
      const nextTabs = s.tabs.map((t) => (t.id === tabId ? { ...t, viewport } : t));
      return { tabs: nextTabs };
    });
  },
}));

let tabPersistTimer: ReturnType<typeof setTimeout> | null = null;
let autoOptDebounceTimer: ReturnType<typeof setTimeout> | null = null;
const lastObservedFingerprints = new Map<string, string>();
const optimizedFingerprints = new Map<string, string>();
const fukuiAttemptedFingerprints = new Map<string, string>();
const cancelledAutoFingerprints = new Map<string, string>();
let computeCancelGeneration = 0;

interface SharedOptTask {
  nodeId: string;
  force: boolean;
  methodOverride?: 'gfn2' | 'gfnff';
}

const sharedOptQueue: SharedOptTask[] = [];
const sharedOptActive = new Set<string>();
let sharedOptCompleted = 0;
let sharedOptTotal = 0;
let sharedOptWorkersRunning = 0;
let sharedOptKind: 'optimize' | 'fukui' = 'optimize';

function parseV2000AtomCount(sdf: string): number {
  if (!sdf || !sdf.includes('V2000')) return 0;
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 4) return 0;
  const n = parseInt(lines[3].slice(0, 3).trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function syncSharedOptProgress(): void {
  const active = sharedOptActive.size > 0 || sharedOptQueue.length > 0;
  useWorkspaceStore.setState({
    isXtbRunning: active,
    computeQueueProgress: active
      ? {
          active: true,
          kind: sharedOptKind,
          completed: sharedOptCompleted,
          total: Math.max(sharedOptTotal, sharedOptCompleted + sharedOptActive.size + sharedOptQueue.length),
          activeNodeIds: Array.from(sharedOptActive),
        }
      : { ...IDLE_COMPUTE_PROGRESS },
  });
}

function cancelComputeBatchInternal(): void {
  computeCancelGeneration += 1;
  sharedOptQueue.length = 0;
  sharedOptActive.clear();
  sharedOptCompleted = 0;
  sharedOptTotal = 0;
}

async function runNodesOptimizationQueue(
  nodeIds: string[],
  opts?: { kind?: 'optimize' | 'fukui'; force?: boolean; methodOverride?: 'gfn2' | 'gfnff' }
): Promise<void> {
  const uniqueIds = Array.from(new Set(nodeIds)).filter(Boolean);
  if (uniqueIds.length === 0) return;

  const initState = useWorkspaceStore.getState();
  const isDesktop = isTauriRuntime();
  if (isDesktop && initState.capabilities && !initState.capabilities.xtb.available) {
    return;
  }

  const kind = opts?.kind ?? 'optimize';
  const force = Boolean(opts?.force);
  const method = opts?.methodOverride ?? initState.computeSettings.defaultTheoryLevel;
  const effectiveSolvent = resolveEffectiveMoleculeSolvent(
    initState.computeSettings,
    initState.sandboxConditions.solvent
  );

  const queuedIds = new Set(sharedOptQueue.map((t) => t.nodeId));
  const validTargets = uniqueIds.filter((id) => {
    if (sharedOptActive.has(id) || queuedIds.has(id)) return false;
    const node = initState.doc.nodes.find((n) => n.id === id);
    if (!node || node.graph.atoms.length === 0) return false;
    // 亚原子粒子不进入 2D/3D 优化与 Molfile 导出队列
    if (node.graph.atoms.some((a) => a.atomic_num <= 0)) return false;
    if (!force) {
      const effectiveMaxAtoms = isTauriRuntime()
        ? initState.computeSettings.autoOptimizeMaxAtoms
        : Math.max(100, initState.computeSettings.autoOptimizeMaxAtoms);
      if (estimateTotalAtomCount(node.graph) > effectiveMaxAtoms) {
        return false;
      }
      const fp = computeGraphChemFingerprint(node.graph, effectiveSolvent, method);
      if (optimizedFingerprints.get(id) === fp) return false;
      if (cancelledAutoFingerprints.get(id) === fp) return false;
    }
    return true;
  });
  if (validTargets.length === 0) return;

  // 按总原子数升序排入队列（小分子优先秒出，避免被超大分子堵住队列进度）
  validTargets.sort((aId, bId) => {
    const na = initState.doc.nodes.find((n) => n.id === aId);
    const nb = initState.doc.nodes.find((n) => n.id === bId);
    const ca = na ? estimateTotalAtomCount(na.graph) : 9999;
    const cb = nb ? estimateTotalAtomCount(nb.graph) : 9999;
    return ca - cb;
  });

  if (sharedOptWorkersRunning === 0 && sharedOptQueue.length === 0 && sharedOptActive.size === 0) {
    sharedOptCompleted = 0;
    sharedOptTotal = 0;
  }
  sharedOptKind = kind;
  for (const id of validTargets) {
    sharedOptQueue.push({ nodeId: id, force, methodOverride: opts?.methodOverride });
  }
  sharedOptTotal += validTargets.length;

  useWorkspaceStore.setState((s) => {
    const nextStatus = { ...s.nodeOptStatusById };
    for (const id of validTargets) nextStatus[id] = 'optimizing';
    return {
      isXtbRunning: true,
      nodeOptStatusById: nextStatus,
      computeQueueProgress: {
        active: true,
        kind: sharedOptKind,
        completed: sharedOptCompleted,
        total: sharedOptTotal,
        activeNodeIds: Array.from(new Set([...Array.from(sharedOptActive), ...validTargets.slice(0, 2)])),
      },
    };
  });

  const cancelGen = computeCancelGeneration;
  const maxConc = Math.max(1, initState.computeSettings.maxConcurrency);
  const toSpawn = Math.max(0, Math.min(maxConc - sharedOptWorkersRunning, sharedOptQueue.length));

  const worker = async () => {
    sharedOptWorkersRunning += 1;
    try {
      while (sharedOptQueue.length > 0 && cancelGen === computeCancelGeneration) {
        const task = sharedOptQueue.shift();
        if (!task) break;
        const { nodeId, methodOverride } = task;
        const curState = useWorkspaceStore.getState();
        const target = curState.doc.nodes.find((n) => n.id === nodeId);
        if (!target || target.graph.atoms.length === 0) {
          sharedOptCompleted += 1;
          syncSharedOptProgress();
          continue;
        }
        const taskMethod = methodOverride ?? curState.computeSettings.defaultTheoryLevel;
        const taskSolvent = resolveEffectiveMoleculeSolvent(
          curState.computeSettings,
          curState.sandboxConditions.solvent
        );
        const fp = computeGraphChemFingerprint(target.graph, taskSolvent, taskMethod);
        sharedOptActive.add(nodeId);
        syncSharedOptProgress();

        let succeeded = false;
        try {
          const xtbOpts = buildXtbRunOptions(
            curState.computeSettings,
            'opt',
            Math.max(1, curState.computeSettings.maxConcurrency),
            taskMethod
          );
          if (target.graph.atoms.every((a) => a.atomic_num <= 0)) {
            continue;
          }
          const hasImplicitH = target.graph.atoms.some((a) => (a.implicit_h ?? 0) > 0);
          const expectedAtomCount =
            target.graph.atoms.length +
            target.graph.atoms.reduce((sum, a) => sum + (a.implicit_h ?? 0), 0);

          let seedSdf =
            target.graph.sdf_3d ||
            (curState.activeNodeId === nodeId ? curState.active3DSdf : '');
          const seedCount = parseV2000AtomCount(seedSdf);
          if (!seedSdf || !seedSdf.includes('V2000') || (hasImplicitH && seedCount < expectedAtomCount)) {
            try {
              const mol2d = exportV2000Molfile(target.graph, target.title);
              const generated = await molfileTo3DSdfWorker(mol2d);
              if (generated && generated.includes('V2000')) {
                seedSdf = generated;
              }
            } catch {
              // 3D 生成失败时回退到后端全原子 XYZ 构造
            }
          }
          if (cancelGen !== computeCancelGeneration) break;

          const allAtomXyz =
            seedSdf && (!hasImplicitH || parseV2000AtomCount(seedSdf) >= expectedAtomCount)
              ? sdfToAllAtomXyz(seedSdf, target.title)
              : null;
          const res = await runXtbRefine(
            target.graph,
            curState.xtbCustomPath,
            allAtomXyz,
            taskSolvent,
            nodeId,
            xtbOpts
          );
          if (cancelGen !== computeCancelGeneration) break;

          const latestState = useWorkspaceStore.getState();
          const latestNode = latestState.doc.nodes.find((n) => n.id === nodeId);
          if (!latestNode) continue;
          const latestFp = computeGraphChemFingerprint(latestNode.graph, taskSolvent, taskMethod);
          if (latestFp !== fp) continue;

          const nextGraph = cloneGraph(latestNode.graph);
          const nHeavy = nextGraph.atoms.length;
          if (res.optimized_coords_3d.length >= nHeavy) {
            nextGraph.atoms.forEach((a, i) => {
              a.pos_3d = res.optimized_coords_3d[i];
            });
          }
          if (res.partial_charges.length >= nHeavy) {
            nextGraph.overlays.partial_charges = res.partial_charges.slice(0, nHeavy);
            nextGraph.overlays.charge_source = isDesktop ? 'XtbL3' : 'GasteigerL1';
          }
          if (res.fukui_nucleophilic.length >= nHeavy) {
            nextGraph.overlays.fukui_nucleophilic = res.fukui_nucleophilic.slice(0, nHeavy);
          }
          if (res.fukui_electrophilic.length >= nHeavy) {
            nextGraph.overlays.fukui_electrophilic = res.fukui_electrophilic.slice(0, nHeavy);
          }
          // 若 xTB --vfukui 未产出非零值（如部分无机盐或自由基），自动回退轻量化福井指数并持久化，避免反复重算
          if (!hasValidFukuiData(nextGraph)) {
            const liteFukui = runWebLiteXtbEstimate(nextGraph, taskSolvent);
            nextGraph.overlays.fukui_nucleophilic = liteFukui.fukui_nucleophilic.slice(0, nHeavy);
            nextGraph.overlays.fukui_electrophilic = liteFukui.fukui_electrophilic.slice(0, nHeavy);
          }
          fukuiAttemptedFingerprints.set(nodeId, fp);

          const baseSdf =
            (seedSdf && seedSdf.includes('V2000') ? seedSdf : '') ||
            latestNode.graph.sdf_3d ||
            (latestState.activeNodeId === nodeId ? latestState.active3DSdf : '');
          const patchedFromSeed = baseSdf
            ? patchSdfWithCoords3D(baseSdf, res.optimized_coords_3d, true)
            : null;
          const patchedSdf =
            patchedFromSeed ??
            (!hasImplicitH ? exportV2000Molfile(nextGraph, latestNode.title) : null);
          if (patchedSdf) {
            nextGraph.sdf_3d = patchedSdf;
          }

          optimizedFingerprints.set(nodeId, fp);
          cancelledAutoFingerprints.delete(nodeId);
          succeeded = true;

          useWorkspaceStore.setState((s) => ({
            doc: {
              ...s.doc,
              nodes: s.doc.nodes.map((n) => (n.id === nodeId ? { ...n, graph: nextGraph } : n)),
            },
            nodeOptStatusById: {
              ...s.nodeOptStatusById,
              [nodeId]: 'optimized',
            },
            ...(s.activeNodeId === nodeId && !s.inspectedIntermediate && patchedSdf
              ? {
                  active3DSdf: patchedSdf,
                  active3DSource: isDesktop ? (taskMethod === 'gfnff' ? 'GFN-FF' : 'GFN2-xTB') : 'Web-UFF/EEQ',
                  active3DError: null,
                }
              : {}),
          }));
        } catch {
          // 失败时在 finally 中统一恢复状态
        } finally {
          sharedOptActive.delete(nodeId);
          sharedOptCompleted += 1;
          if (!succeeded) {
            useWorkspaceStore.setState((s) => {
              if (s.nodeOptStatusById[nodeId] !== 'optimizing') return {};
              const curNode = s.doc.nodes.find((n) => n.id === nodeId);
              return {
                nodeOptStatusById: {
                  ...s.nodeOptStatusById,
                  [nodeId]: curNode && isNodeAlreadyOptimized(curNode) ? 'optimized' : 'unoptimized',
                },
              };
            });
          }
          if (cancelGen === computeCancelGeneration) {
            syncSharedOptProgress();
          }
        }
      }
    } finally {
      sharedOptWorkersRunning = Math.max(0, sharedOptWorkersRunning - 1);
      if (sharedOptWorkersRunning === 0 && sharedOptQueue.length === 0) {
        sharedOptCompleted = 0;
        sharedOptTotal = 0;
        if (cancelGen === computeCancelGeneration) {
          useWorkspaceStore.setState({
            isXtbRunning: false,
            computeQueueProgress: { ...IDLE_COMPUTE_PROGRESS },
          });
          void useWorkspaceStore.getState().refreshComputeMeta();
        }
      }
    }
  };

  if (toSpawn > 0) {
    await Promise.all(Array.from({ length: toSpawn }, () => worker()));
  }
}

useWorkspaceStore.subscribe((state, prev) => {
  if (state.doc !== prev.doc || state.activeTabId !== prev.activeTabId || state.tabs !== prev.tabs) {
    if (tabPersistTimer) clearTimeout(tabPersistTimer);
    tabPersistTimer = setTimeout(() => {
      const cur = useWorkspaceStore.getState();
      savePersistedWorkspaceTabs(cur.tabs, cur.activeTabId, cur.doc, cur.activeNodeId);
    }, 600);
  }

  if (
    state.doc.nodes !== prev.doc.nodes ||
    state.sandboxConditions.solvent !== prev.sandboxConditions.solvent ||
    state.computeSettings.defaultMoleculeEnv !== prev.computeSettings.defaultMoleculeEnv ||
    state.computeSettings.defaultTheoryLevel !== prev.computeSettings.defaultTheoryLevel
  ) {
    if (autoOptDebounceTimer) clearTimeout(autoOptDebounceTimer);
    autoOptDebounceTimer = setTimeout(() => {
      const cur = useWorkspaceStore.getState();
      const solvent = resolveEffectiveMoleculeSolvent(
        cur.computeSettings,
        cur.sandboxConditions.solvent
      );
      const method = cur.computeSettings.defaultTheoryLevel;
      const currentIds = new Set(cur.doc.nodes.map((n) => n.id));

      for (const oldId of Array.from(lastObservedFingerprints.keys())) {
        if (!currentIds.has(oldId)) {
          lastObservedFingerprints.delete(oldId);
          optimizedFingerprints.delete(oldId);
          cancelledAutoFingerprints.delete(oldId);
          void cancelScopedXtbCompute(oldId);
        }
      }

      const changedIds: string[] = [];
      const statusUpdates: Record<string, NodeOptimizationStatus> = {};
      let hasStatusUpdates = false;

      for (const node of cur.doc.nodes) {
        if (node.graph.atoms.length === 0) continue;
        const fp = computeGraphChemFingerprint(node.graph, solvent, method);
        const prevFp = lastObservedFingerprints.get(node.id);
        if (prevFp !== fp) {
          lastObservedFingerprints.set(node.id, fp);
          if (isNodeAlreadyOptimized(node) && optimizedFingerprints.get(node.id) === fp) {
            if (cur.nodeOptStatusById[node.id] !== 'optimized') {
              statusUpdates[node.id] = 'optimized';
              hasStatusUpdates = true;
            }
          } else {
            if (cur.nodeOptStatusById[node.id] !== 'optimizing') {
              statusUpdates[node.id] = isNodeAlreadyOptimized(node) ? 'optimized' : 'unoptimized';
              hasStatusUpdates = true;
            }
            if (cur.computeSettings.autoOptimizeOnCanvasUpdate) {
              changedIds.push(node.id);
            }
          }
        }
      }

      if (hasStatusUpdates) {
        useWorkspaceStore.setState((s) => ({
          nodeOptStatusById: { ...s.nodeOptStatusById, ...statusUpdates },
        }));
      }

      if (changedIds.length > 0 && cur.computeSettings.autoOptimizeOnCanvasUpdate) {
        void cur.enqueueNodesForOptimization(changedIds, { kind: 'optimize' });
      }
    }, 320);
  }
});

/** 启动时将本地持久化的网络代理设置同步至 Rust 后端 */
{
  const initSt = useWorkspaceStore.getState();
  void invokeSetNetworkProxy(initSt.networkProxyMode, initSt.networkProxyUrl);
}

/** 供自动化视觉回归与调试读取 store 状态 */
if (typeof globalThis !== 'undefined') {
  (globalThis as unknown as { __CARBENE_STORE__?: typeof useWorkspaceStore }).__CARBENE_STORE__ = useWorkspaceStore;
}

/** 订阅下载进度事件，把进度写入 store；返回取消函数 */
function trackDownloadProgress() {
  return onDownloadProgress((e) => {
    useWorkspaceStore.setState((s) => ({
      downloadProgress: {
        ...s.downloadProgress,
        [e.component]: { downloaded: e.downloaded, total: e.total, phase: e.phase },
      },
    }));
  });
}
