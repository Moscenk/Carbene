import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { AromaticityDisplayStyle } from '../editor2d/aromaticityStyle';
import {
  AlignCenterHorizontal,
  ArrowRight,
  BookOpen,
  CheckSquare,
  Copy,
  Crosshair,
  Droplets,
  Eraser,
  ChevronDown,
  ChevronUp,
  Edit3,
  Palette,
  Flame,
  FlaskConical,
  FolderOpen,
  GraduationCap,
  Grid3X3,
  Hand,
  HelpCircle,
  Infinity as InfinityIcon,
  ListOrdered,
  Loader2,
  Maximize2,
  Moon,
  MousePointer2,
  Move,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Square,
  Sun,
  Thermometer,
  Trash2,
  Undo2,
  Waves,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  MoleculeSvg,
  computeMoleculeVisualBounds,
  computeViewBoxRenderScale,
} from '../editor2d/MoleculeSvg';
import { ReactionDetailFrame } from '../ui/ReactionDetailFrame';
import { ReactionKineticsPanel } from '../ui/ReactionKineticsPanel';
import { ReactionFmoDiagram } from '../ui/ReactionFmoDiagram';
import { CbChip, CbDotText } from '../ui/CbChip';
import { subscribeWidgetPortalHost } from '../ui/widgetPortalHost';
import {
  expandGraphHydrogensForDisplay,
  type CustomAtomDisplayOptions,
  type HydrogenDisplayMode,
} from '../editor2d/geometry';
import { generateDynamicVisualMechanism } from '../kernel/dynamicMechanismGenerator';
import { isNodeAlreadyOptimized } from '../kernel/computeEngineScheduler';
import {
  buildMechanismPlan,
  buildReactionIntermediates,
  type ReactionIntermediateBlueprint,
} from '../kernel/mechanismStageBuilder';
import { isReactionModelReady, predictPhyschemOffline, saveTextFile } from '../kernel/kernelBridge';
import { resolveCardNames } from '../services/cardNaming';
import { analyzeChemWorker, graphToSmilesWorker } from '../services/oclWorkerClient';
import {
  formatDistinctCommonName,
  formatIupacDisplaySuperscripts,
} from '../services/structureNamingService';
import { computeSummary } from '../kernel/localKernel';
import { isEffectiveNuclearEdge, isPureNuclideOrParticleGraph } from '../kernel/nuclearChemEngine';
import { formatCardFormulaSubscript, type CardFormulaMode } from '../kernel/condensedFormula';
import { contractGraphForSuperatomsDisplay, detectSuperatomReportForDisplay } from '../editor2d/superatomDisplay';
import { resolveAtomDisplayFlags } from '../editor2d/geometry';
import {
  formatDisplayFormulaSubscript,
  getPhyschemGnnCacheKey,
  getPhyschemGnnVersion,
  isWithinPhyschemGnnAD,
  registerPhyschemGnnEstimate,
  resolvePhysicalState,
  stripFormulaSuffixFromTitle,
  subscribePhyschemGnnUpdates,
  sanitizeNodeSpinLabel,
} from '../kernel/physicalStateEngine';
import {
  evaluateContinuousEquilibrium,
  evaluateThermalPhaseBoundaries,
} from '../kernel/phaseDiagramEngine';
import {
  SANDBOX_PRESSURE_BAR_MAX,
  SANDBOX_PRESSURE_BAR_MIN,
  SANDBOX_TEMP_K_MAX,
  SANDBOX_TEMP_K_MIN,
  type SandboxSolvent,
} from '../kernel/universalReactionSandbox';
import {
  inspectSolventReagentConflicts,
  recommendOptimalSolvent,
} from '../kernel/propertyReactivityEngine';
import { resolveCanonicalReactionName } from '../kernel/reactionNameRegistry';
import { matchVisualMechanismForEdge } from '../kernel/mechanismVisualAtlas';
import {
  ensureExtendedReactionKbLoaded,
  subscribeReactionKbLoaded,
} from '../kernel/reactionKnowledgeBase';
import type { CanvasNode, ChemGraph } from '../kernel/types';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { QuickAddSubstanceModal } from '../ui/QuickAddSubstanceModal';
import {
  blurActiveElementOutsideCanvas,
  shouldCanvasHandleKeyboard,
  shouldCanvasHandleWheel,
} from '../ui/layerFocus';
import { MechanismVisualViewer } from './MechanismVisualViewer';

const CARD_W = 300; // 12U (U = 25px)
const CARD_H = 250; // 10U (U = 25px)

/**
 * 计算分子卡片的 viewBox。
 *
 * SVG 默认 preserveAspectRatio="xMidYMid meet" 会按容器较紧的一边等比缩放，
 * 因此 viewBox 的宽高比必须与卡片可视区一致，否则分子会被缩成一小块、四周留大片空白。
 * 这里把 viewBox 撑到卡片宽高比，再让分子在其中居中。
 */
const GRAPH_VIEWBOX_CACHE = new WeakMap<ChemGraph, Map<string, string>>();

function computeGraphViewBox(
  node: CanvasNode,
  hMode: HydrogenDisplayMode = 'smart',
  customAtomDisplay?: CustomAtomDisplayOptions,
  spacingScale = 1,
  piOpts?: {
    showDelocalizedPi?: boolean;
    aromaticityDisplayStyle?: AromaticityDisplayStyle;
    showLonePairs?: boolean;
    showFormalCharges?: boolean;
    showHbdHbaBadges?: boolean;
  }
): string {
  const g = node.graph;
  const a0 = g.atoms[0];
  const aN = g.atoms[g.atoms.length - 1];
  const key = [
    g.revision ?? 0,
    g.atoms.length,
    g.bonds.length,
    a0 ? `${a0.pos_2d[0].toFixed(1)},${a0.pos_2d[1].toFixed(1)}` : '',
    aN ? `${aN.pos_2d[0].toFixed(1)},${aN.pos_2d[1].toFixed(1)}` : '',
    node.kind ?? '',
    node.structure_kind ?? '',
    hMode,
    customAtomDisplay ? JSON.stringify(customAtomDisplay) : '',
    spacingScale.toFixed(2),
    piOpts?.showDelocalizedPi ? 1 : 0,
    piOpts?.aromaticityDisplayStyle ?? 'original',
    piOpts?.showLonePairs === false ? 0 : 1,
    piOpts?.showFormalCharges === false ? 0 : 1,
    piOpts?.showHbdHbaBadges === false ? 0 : 1,
  ].join('|');
  let bucket = GRAPH_VIEWBOX_CACHE.get(g);
  const hit = bucket?.get(key);
  if (hit) return hit;

  const result = computeGraphViewBoxUncached(node, hMode, customAtomDisplay, spacingScale, piOpts);
  if (!bucket) {
    bucket = new Map();
    GRAPH_VIEWBOX_CACHE.set(g, bucket);
  } else if (bucket.size >= 16) {
    bucket.clear();
  }
  bucket.set(key, result);
  return result;
}

function computeGraphViewBoxUncached(
  node: CanvasNode,
  hMode: HydrogenDisplayMode = 'smart',
  customAtomDisplay?: CustomAtomDisplayOptions,
  spacingScale = 1,
  piOpts?: {
    showDelocalizedPi?: boolean;
    aromaticityDisplayStyle?: AromaticityDisplayStyle;
    showLonePairs?: boolean;
    showFormalCharges?: boolean;
    showHbdHbaBadges?: boolean;
  }
): string {
  const displayGraph = expandGraphHydrogensForDisplay(node.graph, hMode, customAtomDisplay);
  if (displayGraph.atoms.length === 0) return '0 0 300 200';
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const a of displayGraph.atoms) {
    minX = Math.min(minX, a.pos_2d[0]);
    maxX = Math.max(maxX, a.pos_2d[0]);
    minY = Math.min(minY, a.pos_2d[1]);
    maxY = Math.max(maxY, a.pos_2d[1]);
  }
  const hasSubatomic = displayGraph.atoms.some((a) => a.atomic_num <= 0);
  const netCharge = displayGraph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
  const totalAtoms =
    displayGraph.atoms.length +
    displayGraph.atoms.reduce((s, a) => s + Math.max(0, a.implicit_h || 0), 0);
  const hasBrackets =
    !hasSubatomic &&
    (node.kind === 'intermediate' ||
      node.kind === 'transition_state' ||
      node.structure_kind === 'polymer' ||
      (netCharge !== 0 && totalAtoms >= 2));

  // Union exact visual bounds (including external 'below-system' Πₘⁿ, badges, lone pairs, and brackets)
  const visBracketMode =
    node.kind === 'transition_state'
      ? 'transition_state'
      : node.kind === 'intermediate'
        ? 'intermediate'
        : node.structure_kind === 'polymer'
          ? 'polymer'
          : 'auto';
  const vBounds = computeMoleculeVisualBounds(node.graph, {
    hydrogenDisplayMode: hMode,
    customAtomDisplay,
    bracketMode: visBracketMode,
    showDelocalizedPi: Boolean(piOpts?.showDelocalizedPi),
    aromaticityDisplayStyle: piOpts?.aromaticityDisplayStyle ?? 'original',
    showLonePairs: piOpts?.showLonePairs ?? true,
    showFormalCharges: piOpts?.showFormalCharges ?? true,
    showHbdHbaBadges: piOpts?.showHbdHbaBadges ?? true,
    typographyScale: spacingScale,
  });
  minX = Math.min(minX, vBounds.minX);
  maxX = Math.max(maxX, vBounds.maxX);
  minY = Math.min(minY, vBounds.minY);
  maxY = Math.max(maxY, vBounds.maxY);

  const pad = hasBrackets ? 40 : 34;
  const rightExtra =
    hasBrackets && (netCharge !== 0 || node.kind === 'transition_state' || node.structure_kind === 'polymer')
      ? 14
      : 0;
  const bottomPad = displayGraph.atoms.length >= 40 ? 22 : piOpts?.showDelocalizedPi ? 12 : 0;
  const contentW = Math.max(120, maxX - minX + pad * 2 + rightExtra);
  const contentH = Math.max(90, maxY - minY + pad * 2 + bottomPad);

  // 卡片预览区宽高比（须与实际渲染容器一致，否则 meet 缩放会留大片空白）
  const RATIO = 1.52;
  let w = contentW;
  let h = contentH;
  if (w / h < RATIO) {
    w = h * RATIO;
  } else {
    h = w / RATIO;
  }

  const cx = (minX + maxX) / 2 + rightExtra / 2;
  const cy = (minY + maxY) / 2 + bottomPad / 2;
  return `${(cx - w / 2).toFixed(0)} ${(cy - h / 2).toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}`;
}

/**
 * 可计算无限合成画布（性能隔离设计）：
 * - 未进入编辑态的所有分子节点均以零监听静态 SVG 卡片渲染，几十个节点依然 60fps 丝滑平移缩放
 * - 双击任意分子卡片立即进入单一共享 2D 编辑器与弯箭头推演态
 */
const SOLVENT_LABEL_ZH: Record<string, string> = {
  neat: '无溶剂',
  water: '水 H₂O',
  ccl4: '四氯化碳 CCl₄',
  dcm: '二氯甲烷 DCM',
  anhydrous_thf: '无水 THF',
  toluene: '甲苯 Toluene',
  acetonitrile: '乙腈 MeCN',
  dmso: 'DMSO',
  dmf: 'DMF',
  protic_alcohol: '醇相 ROH',
  liquid_nh3: '液氨 NH₃(l)',
};

function formatSolventLabelZh(solvent: string, reactionTitle?: string): string {
  if (solvent === 'neat' && reactionTitle && /燃烧/.test(reactionTitle)) {
    return '气相 / O₂ 气氛';
  }
  return SOLVENT_LABEL_ZH[solvent] ?? solvent;
}

function isCombustionOrRadicalTitle(title?: string): boolean {
  return Boolean(title && /燃烧|自由基取代|自由基卤代/.test(title));
}

export const InfiniteCanvas: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const canvasFocusRequest = useWorkspaceStore((s) => s.canvasFocusRequest);
  const selectedNodeIds = useWorkspaceStore((s) => s.selectedNodeIds);
  const setSelectedNodeIds = useWorkspaceStore((s) => s.setSelectedNodeIds);
  const toggleNodeSelection = useWorkspaceStore((s) => s.toggleNodeSelection);
  const moveNodesBatch = useWorkspaceStore((s) => s.moveNodesBatch);
  const duplicateNodes = useWorkspaceStore((s) => s.duplicateNodes);
  const normalizeNodeRole = useWorkspaceStore((s) => s.normalizeNodeRole);
  const normalizeNodeRolesBatch = useWorkspaceStore((s) => s.normalizeNodeRolesBatch);
  const switchEdgeToRecommendedOrNeatSolvent = useWorkspaceStore((s) => s.switchEdgeToRecommendedOrNeatSolvent);
  const reDeduceReactionEdgeInPlace = useWorkspaceStore((s) => s.reDeduceReactionEdgeInPlace);
  const deleteNodesBatch = useWorkspaceStore((s) => s.deleteNodesBatch);
  const updateEdgeStoichEntry = useWorkspaceStore((s) => s.updateEdgeStoichEntry);
  const recalculateEdgeFromStoich = useWorkspaceStore((s) => s.recalculateEdgeFromStoich);
  const addBlankNode = useWorkspaceStore((s) => s.addBlankNode);
  const setShowRetroModal = useWorkspaceStore((s) => s.setShowRetroModal);
  const showLonePairs = useWorkspaceStore((s) => s.showLonePairs);
  const showFormalCharges = useWorkspaceStore((s) => s.showFormalCharges);
  const showDelocalizedPi = useWorkspaceStore((s) => s.showDelocalizedPi);
  const aromaticityDisplayStyle = useWorkspaceStore((s) => s.aromaticityDisplayStyle);
  const reagentFeedDisplayMode = useWorkspaceStore((s) => s.reagentFeedDisplayMode);
  const hydrogenDisplayMode = useWorkspaceStore((s) => s.hydrogenDisplayMode);
  const customAtomDisplay = useWorkspaceStore((s) => s.customAtomDisplay);
  const enabledSuperatoms = useWorkspaceStore((s) => s.enabledSuperatoms);
  const expandedSuperatomNodeIds = useWorkspaceStore((s) => s.expandedSuperatomNodeIds);
  const toggleNodeSuperatomExpanded = useWorkspaceStore((s) => s.toggleNodeSuperatomExpanded);
  const heatmapMode = useWorkspaceStore((s) => s.heatmapMode);
  const nodeOptStatusById = useWorkspaceStore((s) => s.nodeOptStatusById);
  const computeQueueProgress = useWorkspaceStore((s) => s.computeQueueProgress);
  const cancelComputeQueue = useWorkspaceStore((s) => s.cancelComputeQueue);
  const showHbdHbaBadges = useWorkspaceStore((s) => s.showHbdHbaBadges);
  const showCipLabels = useWorkspaceStore((s) => s.showCipLabels);
  const bondStrokeWidth = useWorkspaceStore((s) => s.bondStrokeWidth);
  const canvasSpacingScale = Math.max(0.5, Math.min(2.0, bondStrokeWidth));
  const nameDisplayLocale = useWorkspaceStore((s) => s.nameDisplayLocale);
  const setBondStrokeWidth = useWorkspaceStore((s) => s.setBondStrokeWidth);
  const cardFormulaMode = useWorkspaceStore((s) => s.cardFormulaMode);
  const cardShowHillFormula = useWorkspaceStore((s) => s.cardShowHillFormula);
  const cardShowMw = useWorkspaceStore((s) => s.cardShowMw);
  const [expandedFormulaNodeId, setExpandedFormulaNodeId] = useState<string | null>(null);
  const [nodeFormulaModes, setNodeFormulaModes] = useState<Record<string, CardFormulaMode>>({});
  const physchemGnnVersion = useSyncExternalStore(
    subscribePhyschemGnnUpdates,
    getPhyschemGnnVersion,
    getPhyschemGnnVersion
  );
  const physchemQueriedRef = useRef<Set<string>>(new Set());
  const activeOclAnalysis = useWorkspaceStore((s) => s.activeOclAnalysis);
  const highlightedAtomIds = useWorkspaceStore((s) => s.highlightedAtomIds);
  // 开启手性标注时，为画布上所有卡片异步计算 CIP（R/S、E/Z）并缓存；不再只在选中/悬停单张卡片时显示。
  const [cardCipAnalyses, setCardCipAnalyses] = useState<
    Record<string, { cipAtoms: Array<{ atomId: number; label: 'R' | 'S' | 'r' | 's' }>; cipBonds: Array<{ bondId: number; label: 'E' | 'Z' }> }>
  >({});
  const cipNodeSignature = doc.nodes
    .map((n) => `${n.id}:${n.graph?.revision ?? 0}:${n.graph?.atoms?.length ?? 0}:${n.graph?.bonds?.length ?? 0}`)
    .join('|');
  useEffect(() => {
    if (!showCipLabels) return;
    let cancelled = false;
    const pending = doc.nodes.filter((n) => {
      if (!n.graph?.atoms?.length) return false;
      const key = `${n.id}:${n.graph.revision ?? 0}:${n.graph.atoms.length}:${n.graph.bonds.length}`;
      return !cardCipAnalyses[key];
    });
    if (pending.length === 0) return;
    void (async () => {
      for (const n of pending) {
        try {
          const res = await analyzeChemWorker(n.graph);
          if (cancelled) return;
          const key = `${n.id}:${n.graph.revision ?? 0}:${n.graph.atoms.length}:${n.graph.bonds.length}`;
          setCardCipAnalyses((prev) => ({
            ...prev,
            [key]: { cipAtoms: res.cipAtoms, cipBonds: res.cipBonds },
          }));
        } catch {
          // 单张卡片解析失败不影响其余卡片
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCipLabels, cipNodeSignature]);

  const selectNode = useWorkspaceStore((s) => s.selectNode);
  const openNodeEditor = useWorkspaceStore((s) => s.openNodeEditor);
  const moveNode = useWorkspaceStore((s) => s.moveNode);
  const loadTeachingCanvas = useWorkspaceStore((s) => s.loadTeachingCanvas);
  const autoLayoutCanvas = useWorkspaceStore((s) => s.autoLayoutCanvas);
  const refreshAllCanvasCards = useWorkspaceStore((s) => s.refreshAllCanvasCards);
  const addReactantToEdge = useWorkspaceStore((s) => s.addReactantToEdge);
  const deduceSandboxReactionOnCanvas = useWorkspaceStore((s) => s.deduceSandboxReactionOnCanvas);
  const sandboxConditions = useWorkspaceStore((s) => s.sandboxConditions);
  const setSandboxConditions = useWorkspaceStore((s) => s.setSandboxConditions);

  useEffect(() => {
    const candidates = doc.nodes.filter((n) => {
      if (!n.graph || n.graph.atoms.length === 0) return false;
      if (n.kind === 'intermediate' || n.kind === 'transition_state') return false;
      if (n.graph.atoms.some((a) => a.atomic_num <= 0)) return false;
      if (!isWithinPhyschemGnnAD(n.graph)) return false;
      const cur = resolvePhysicalState(n.graph, sandboxConditions.tempK, sandboxConditions.solvent, n.title);
      if (cur.source === 'measured' || cur.reason.includes('Physchem-GNN')) return false;
      const key = getPhyschemGnnCacheKey(n.graph);
      return !physchemQueriedRef.current.has(key);
    });
    if (candidates.length === 0) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        let updated = false;
        for (const n of candidates.slice(0, 6)) {
          if (cancelled) return;
          const key = getPhyschemGnnCacheKey(n.graph);
          if (physchemQueriedRef.current.has(key)) continue;
          physchemQueriedRef.current.add(key);
          try {
            const smiles = await graphToSmilesWorker(n.graph);
            if (!smiles || cancelled) continue;
            const pred = await predictPhyschemOffline(smiles);
            if (cancelled) return;
            registerPhyschemGnnEstimate(
              key,
              pred.mpC ?? null,
              Number.isFinite(pred.bpC) ? pred.bpC : null
            );
            updated = true;
          } catch {
            // 模型未安装（如 Lite/Web 无权重）或推理不可用时静默回退至 L3 第一性原理方程
          }
        }
        if (updated && !cancelled) {
          // Store notification via registerPhyschemGnnEstimate already triggers subscribers
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [doc.nodes, sandboxConditions.tempK, sandboxConditions.solvent]);
  const rawLastSandboxReport = useWorkspaceStore((s) => s.lastSandboxReport);
  const edgeSandboxReports = useWorkspaceStore((s) => s.edgeSandboxReports);
  const sandboxReportOpen = useWorkspaceStore((s) => s.sandboxReportOpen);
  const setSandboxReportOpen = useWorkspaceStore((s) => s.setSandboxReportOpen);
  const autoComputeDeltaG = useWorkspaceStore((s) => s.autoComputeDeltaG);
  const openWidget = useWorkspaceStore((s) => s.openWidget);
  const [reactionPortalEl, setReactionPortalEl] = useState<HTMLElement | null>(null);
  useEffect(() => subscribeWidgetPortalHost('reaction', setReactionPortalEl), []);
  const [canvasWidthPx, setCanvasWidthPx] = useState<number>(1200);
  const [canvasHeightPx, setCanvasHeightPx] = useState<number>(800);
  const autoDgRequestedRef = useRef<Set<string>>(new Set());
  const updateEdgeDetailNote = useWorkspaceStore((s) => s.updateEdgeDetailNote);
  const resetEdgeDetailEdits = useWorkspaceStore((s) => s.resetEdgeDetailEdits);
  const clearLastSandboxReport = useWorkspaceStore((s) => s.clearLastSandboxReport);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const reactionModelEnabled = useWorkspaceStore((s) => s.reactionModelEnabled);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const graphEditModelStatus = useWorkspaceStore((s) => s.graphEditModelStatus);
  const materializePredictedProduct = useWorkspaceStore((s) => s.materializePredictedProduct);
  const writeStage1ProductToCanvas = useWorkspaceStore((s) => s.writeStage1ProductToCanvas);
  const writeAllStage1ProductsToCanvas = useWorkspaceStore((s) => s.writeAllStage1ProductsToCanvas);
  const playEdge3DTrajectory = useWorkspaceStore((s) => s.playEdge3DTrajectory);
  const computeEdgeThermodynamics = useWorkspaceStore((s) => s.computeEdgeThermodynamics);
  const edgeThermoById = useWorkspaceStore((s) => s.edgeThermoById);
  const openPredictWithNodes = useWorkspaceStore((s) => s.openPredictWithNodes);
  const importByNameOrSmiles = useWorkspaceStore((s) => s.importByNameOrSmiles);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const setTabViewport = useWorkspaceStore((s) => s.setTabViewport);
  const importRawFile = useWorkspaceStore((s) => s.importRawFile);
  const deleteNode = useWorkspaceStore((s) => s.deleteNode);
  const setNodeStoichRatio = useWorkspaceStore((s) => s.setNodeStoichRatio);
  const setNodeStoichMode = useWorkspaceStore((s) => s.setNodeStoichMode);
  const resetAllStoichiometryToDefault = useWorkspaceStore((s) => s.resetAllStoichiometryToDefault);
  const autoBalanceAllReactions = useWorkspaceStore((s) => s.autoBalanceAllReactions);
  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const canUndo = useWorkspaceStore((s) => s.undoStack.length > 0);
  const canRedo = useWorkspaceStore((s) => s.redoStack.length > 0);
  const recalculateAllDirtyEdges = useWorkspaceStore((s) => s.recalculateAllDirtyEdges);
  const restoreMissingEdgeSpecies = useWorkspaceStore((s) => s.restoreMissingEdgeSpecies);
  const setShowMacroLabModal = useWorkspaceStore((s) => s.setShowMacroLabModal);
  const expandedIntermediateShifts = useWorkspaceStore((s) => s.expandedIntermediateShifts);
  const inspectedIntermediate = useWorkspaceStore((s) => s.inspectedIntermediate);
  const inspectIntermediate = useWorkspaceStore((s) => s.inspectIntermediate);
  const inspectPhoton = useWorkspaceStore((s) => s.inspectPhoton);
  const toggleEdgeIntermediateExpansion = useWorkspaceStore(
    (s) => s.toggleEdgeIntermediateExpansion
  );
  const [editingRatioNodeId, setEditingRatioNodeId] = useState<string | null>(null);
  const [reportViewMode, setReportViewMode] = useState<'simple' | 'audit'>('simple');
  const [showAllSimpleCandidates, setShowAllSimpleCandidates] = useState(false);
  const [showThermoCurve, setShowThermoCurve] = useState(false);
  const [showEnergyProfile, setShowEnergyProfile] = useState(false);
  const [showKineticsOde, setShowKineticsOde] = useState(false);
  const [showFmoDiagram, setShowFmoDiagram] = useState(false);
  const [canvasToolMode, setCanvasToolMode] = useState<'select' | 'move' | 'pan'>('select');
  type OctantDir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
  const [moveHoverDir, setMoveHoverDir] = useState<OctantDir | null>(null);
  const [moveBirdseyeActive, setMoveBirdseyeActive] = useState(false);
  const moveHoldRef = useRef<{
    active: boolean;
    clientX: number;
    clientY: number;
    rafId: number | null;
    lastTs: number;
  }>({ active: false, clientX: 0, clientY: 0, rafId: null, lastTs: 0 });
  const moveRightRef = useRef<{
    active: boolean;
    clientX: number;
    clientY: number;
    savedPan: { x: number; y: number };
    savedZoom: number;
    isOverview: boolean;
    timerId: number | null;
  } | null>(null);
  const panZoomLatestRef = useRef({ pan: { x: 30, y: 20 }, zoom: 0.95 });
  const [isRefreshingCards, setIsRefreshingCards] = useState(false);
  const [showCanvasGrid, setShowCanvasGrid] = useState(true);
  const [editingZoom, setEditingZoom] = useState(false);
  const [zoomDraft, setZoomDraft] = useState('95');
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [manualTab, setManualTab] = useState<'nav' | 'rendering' | 'reaction' | 'labs' | 'workspace' | 'shortcuts'>('nav');
  const [showDisplayMenu, setShowDisplayMenu] = useState(false);
  const [displayMenuPos, setDisplayMenuPos] = useState<{ bottom: number; left: number } | null>(null);
  const displayBtnRef = useRef<HTMLButtonElement>(null);
  const displayPortalRef = useRef<HTMLDivElement>(null);
  const toggleLonePairs = useWorkspaceStore((s) => s.toggleLonePairs);
  const toggleFormalCharges = useWorkspaceStore((s) => s.toggleFormalCharges);
  const toggleDelocalizedPi = useWorkspaceStore((s) => s.toggleDelocalizedPi);
  const setReagentFeedDisplayMode = useWorkspaceStore((s) => s.setReagentFeedDisplayMode);
  const toggleCipLabels = useWorkspaceStore((s) => s.toggleCipLabels);
  const toggleHbdHbaBadges = useWorkspaceStore((s) => s.toggleHbdHbaBadges);
  const setHydrogenDisplayMode = useWorkspaceStore((s) => s.setHydrogenDisplayMode);
  const setCustomAtomDisplay = useWorkspaceStore((s) => s.setCustomAtomDisplay);
  const setHeatmapMode = useWorkspaceStore((s) => s.setHeatmapMode);
  const unitTemp = useWorkspaceStore((s) => s.unitTemp);
  const unitPressure = useWorkspaceStore((s) => s.unitPressure);
  const viewportLayoutMode = useWorkspaceStore((s) => s.viewportLayoutMode);
  const setViewportLayoutMode = useWorkspaceStore((s) => s.setViewportLayoutMode);

  const handleToggleDisplayMenu = () => {
    if (showDisplayMenu) {
      setShowDisplayMenu(false);
      setDisplayMenuPos(null);
      return;
    }
    const btn = displayBtnRef.current;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const maxLeft = Math.max(8, window.innerWidth - 264);
      setDisplayMenuPos({
        bottom: Math.max(8, Math.round(window.innerHeight - rect.top + 8)),
        left: Math.min(maxLeft, Math.max(8, Math.round(rect.left))),
      });
    }
    setShowDisplayMenu(true);
  };

  useEffect(() => {
    if (!showDisplayMenu) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (displayBtnRef.current?.contains(target) || displayPortalRef.current?.contains(target)) {
        return;
      }
      setShowDisplayMenu(false);
      setDisplayMenuPos(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowDisplayMenu(false);
        setDisplayMenuPos(null);
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [showDisplayMenu]);

  const computeOctant = (
    clientX: number,
    clientY: number,
    rect: DOMRect
  ): { dir: OctantDir; ux: number; uy: number; intensity: number } | null => {
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
    const dist = Math.hypot(nx, ny);
    if (dist < 0.08) return null;
    const angle = Math.atan2(ny, nx); // -PI..PI, 0 = E, PI/2 = S
    const oct = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
    const OCT_DIRS: Array<{ dir: OctantDir; ux: number; uy: number }> = [
      { dir: 'e', ux: 1, uy: 0 },
      { dir: 'se', ux: Math.SQRT1_2, uy: Math.SQRT1_2 },
      { dir: 's', ux: 0, uy: 1 },
      { dir: 'sw', ux: -Math.SQRT1_2, uy: Math.SQRT1_2 },
      { dir: 'w', ux: -1, uy: 0 },
      { dir: 'nw', ux: -Math.SQRT1_2, uy: -Math.SQRT1_2 },
      { dir: 'n', ux: 0, uy: -1 },
      { dir: 'ne', ux: Math.SQRT1_2, uy: -Math.SQRT1_2 },
    ];
    return {
      ...OCT_DIRS[oct],
      intensity: Math.min(1, Math.max(0.15, (dist - 0.08) / 0.85)),
    };
  };

  const stopMoveHold = () => {
    const mh = moveHoldRef.current;
    mh.active = false;
    if (mh.rafId !== null) {
      window.cancelAnimationFrame(mh.rafId);
      mh.rafId = null;
    }
  };

  useEffect(() => {
    const onBlur = () => {
      stopMoveHold();
      if (moveRightRef.current?.timerId !== null && moveRightRef.current?.timerId !== undefined) {
        window.clearTimeout(moveRightRef.current.timerId);
      }
      if (moveRightRef.current?.isOverview) {
        setPan(moveRightRef.current.savedPan);
        setZoom(moveRightRef.current.savedZoom);
        setMoveBirdseyeActive(false);
      }
      moveRightRef.current = null;
    };
    window.addEventListener('blur', onBlur);
    return () => {
      stopMoveHold();
      window.removeEventListener('blur', onBlur);
    };
  }, []);
  const [ratioDraft, setRatioDraft] = useState<string>('');
  const [tempUnit, setTempUnit] = useState<'K' | 'C' | 'F'>(() => unitTemp);
  const [tempDraft, setTempDraft] = useState<string>(() => {
    const k = sandboxConditions.tempK;
    if (unitTemp === 'C') return String(Math.round((k - 273.15) * 100) / 100);
    return String(Math.round(k * 100) / 100);
  });
  const [isTempFocused, setIsTempFocused] = useState(false);
  const [pressureUnit, setPressureUnit] = useState<'atm' | 'bar' | 'kPa' | 'MPa'>(() => unitPressure);
  const [pressureDraft, setPressureDraft] = useState<string>(() => {
    const bar = sandboxConditions.pressureBar ?? 1.0;
    const raw = unitPressure === 'atm' ? bar / 1.01325 : unitPressure === 'kPa' ? bar * 100 : bar;
    return String(Math.round(raw * 10000) / 10000);
  });
  const [isPressureFocused, setIsPressureFocused] = useState(false);

  // 响应设置面板中的默认温度/压力单位制变更，立即同步框选悬浮条件条的显示单位与数值换算
  useEffect(() => {
    setTempUnit(unitTemp);
  }, [unitTemp]);

  useEffect(() => {
    setPressureUnit(unitPressure);
  }, [unitPressure]);

  // 内部压力基准一律是 bar；atm/kPa/MPa 仅在边界换算，默认显示 1 bar。
  const pressureBarToUnitValue = (bar: number, unit: 'atm' | 'bar' | 'kPa' | 'MPa'): number => {
    const raw =
      unit === 'atm'
        ? bar / 1.01325
        : unit === 'kPa'
          ? bar * 100
          : unit === 'MPa'
            ? bar / 10
            : bar;
    return Math.round(raw * 10000) / 10000;
  };
  const unitValueToPressureBar = (v: number, unit: 'atm' | 'bar' | 'kPa' | 'MPa'): number => {
    const rawBar =
      unit === 'atm'
        ? v * 1.01325
        : unit === 'kPa'
          ? v / 100
          : unit === 'MPa'
            ? v * 10
            : v;
    return Math.round(Math.max(SANDBOX_PRESSURE_BAR_MIN, Math.min(SANDBOX_PRESSURE_BAR_MAX, rawBar)) * 10000) / 10000;
  };
  const formatPressureDisplay = (bar: number, unit: 'atm' | 'bar' | 'kPa' | 'MPa'): string => {
    const val = pressureBarToUnitValue(bar, unit);
    return unit === 'bar' ? `${val} bar` : `${val} ${unit} (${Math.round(bar * 1000) / 1000} bar)`;
  };
  const toSciSuperscript = (exp: number): string =>
    String(exp).replace(/[-0-9]/g, (ch) =>
      ch === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(ch)] ?? ch
    );
  const formatCompactSci = (v: number): string => {
    if (!Number.isFinite(v) || v === 0) return '0';
    const sign = v < 0 ? '-' : '';
    const abs = Math.abs(v);
    let exp = Math.floor(Math.log10(abs));
    let mantissa = Math.round((abs / Math.pow(10, exp)) * 100) / 100;
    if (mantissa >= 10) {
      mantissa = Math.round((mantissa / 10) * 100) / 100;
      exp += 1;
    }
    if (Math.abs(mantissa - 1) < 1e-6) {
      return `${sign}10${toSciSuperscript(exp)}`;
    }
    return `${sign}${mantissa}×10${toSciSuperscript(exp)}`;
  };
  const PRESSURE_PRESET_BARS = [0.01, 0.1, 1, 10, 100, 1000, 10000] as const;
  const useSciPressure = PRESSURE_PRESET_BARS.some(
    (b) => Math.abs(pressureBarToUnitValue(b, pressureUnit)) >= 10000
  );
  const formatPressureBound = (bar: number): string => {
    const v = pressureBarToUnitValue(bar, pressureUnit);
    if (useSciPressure) return formatCompactSci(v);
    if (v >= 100) return String(Math.round(v));
    if (v >= 10) return String(Math.round(v * 10) / 10);
    if (v >= 0.1) return String(Math.round(v * 100) / 100);
    return String(Math.round(v * 10000) / 10000);
  };
  const commitPressureDraft = (raw: string, unit: 'atm' | 'bar' | 'kPa' | 'MPa') => {
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    if (trimmed !== '' && Number.isFinite(parsed) && parsed > 0) {
      const nextAtm = unitValueToPressureBar(parsed, unit);
      setSandboxConditions({ pressureBar: nextAtm });
      setPressureDraft(String(pressureBarToUnitValue(nextAtm, unit)));
    } else {
      setPressureDraft(String(pressureBarToUnitValue(sandboxConditions.pressureBar ?? 1.0, unit)));
    }
  };
  useEffect(() => {
    if (!isPressureFocused) {
      setPressureDraft(String(pressureBarToUnitValue(sandboxConditions.pressureBar ?? 1.0, pressureUnit)));
    }
  }, [sandboxConditions.pressureBar, pressureUnit, isPressureFocused]);

  const [lightUnit, setLightUnit] = useState<'nm' | 'eV' | 'kJ/mol'>('nm');
  const [openConditionPreset, setOpenConditionPreset] = useState<'temp' | 'pressure' | 'light' | null>(null);
  const conditionBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openConditionPreset) return;
    const onPointerDown = (e: PointerEvent) => {
      if (conditionBarRef.current && !conditionBarRef.current.contains(e.target as Node)) {
        setOpenConditionPreset(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenConditionPreset(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openConditionPreset]);

  const nmToLightUnitValue = (nm: number, unit: 'nm' | 'eV' | 'kJ/mol'): number => {
    if (unit === 'eV') return Math.round((1239.84193 / nm) * 1000) / 1000;
    if (unit === 'kJ/mol') return Math.round((119626.57 / nm) * 10) / 10;
    return Math.round(nm * 10) / 10;
  };
  const lightUnitValueToNm = (v: number, unit: 'nm' | 'eV' | 'kJ/mol'): number => {
    const rawNm = unit === 'eV' ? 1239.84193 / v : unit === 'kJ/mol' ? 119626.57 / v : v;
    return Math.round(Math.max(10, Math.min(100000, rawNm)) * 10) / 10;
  };

  const [wavelengthDraft, setWavelengthDraft] = useState<string>(() =>
    sandboxConditions.wavelengthNm ? String(nmToLightUnitValue(sandboxConditions.wavelengthNm, 'nm')) : ''
  );
  const [isWaveFocused, setIsWaveFocused] = useState(false);
  useEffect(() => {
    if (!isWaveFocused) {
      setWavelengthDraft(
        sandboxConditions.wavelengthNm ? String(nmToLightUnitValue(sandboxConditions.wavelengthNm, lightUnit)) : ''
      );
    }
  }, [sandboxConditions.wavelengthNm, lightUnit, isWaveFocused]);

  const commitWavelengthDraft = (raw: string, unit: 'nm' | 'eV' | 'kJ/mol' = lightUnit) => {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '0' || trimmed === '无') {
      setSandboxConditions({ wavelengthNm: null, lightMode: 'dark' });
      setWavelengthDraft('');
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) {
      const clampedNm = lightUnitValueToNm(parsed, unit);
      const band =
        clampedNm < 280 ? 'uvc' : clampedNm < 315 ? 'uvb' : clampedNm < 400 ? 'uva' : clampedNm <= 700 ? 'vis' : 'ir';
      setSandboxConditions({ wavelengthNm: clampedNm, lightMode: band });
      setWavelengthDraft(String(nmToLightUnitValue(clampedNm, unit)));
    } else {
      setWavelengthDraft(
        sandboxConditions.wavelengthNm ? String(nmToLightUnitValue(sandboxConditions.wavelengthNm, unit)) : ''
      );
    }
  };

  // ITS-90 规范化温度档位（Sn/Al/Cu 熔点等整数摄氏度预设）；档位边界取相邻预设的几何/算术中点。
  // 精确中点（°C → K）：-137 / -39 / 12.5 / 62.5 / 166 / 446 / 872.5 °C
  // 禁止先把 K 四舍五入到 1 位小数，否则换算回 °C 会出现 -136.95 这类 .05 误差
  const TEMP_TIER_BOUNDS_K = [136.15, 234.15, 285.65, 335.65, 439.15, 719.15, 1145.65];
  const getTempStatusMeta = (k: number) => {
    if (k < TEMP_TIER_BOUNDS_K[0]) return { label: '超低温', tone: 'cb-tier-temp0-soft cb-tier-temp0-border cb-tier-temp0', icon: 'snowflake' as const };
    if (k < TEMP_TIER_BOUNDS_K[1]) return { label: '低温', tone: 'cb-tier-temp1-soft cb-tier-temp1-border cb-tier-temp1', icon: 'snowflake' as const };
    if (k < TEMP_TIER_BOUNDS_K[2]) return { label: '中低温', tone: 'cb-tier-temp2-soft cb-tier-temp2-border cb-tier-temp2', icon: 'snowflake' as const };
    if (k < TEMP_TIER_BOUNDS_K[3]) return { label: '常温', tone: 'cb-tier-temp3-soft cb-tier-temp3-border cb-tier-temp3', icon: 'thermometer' as const };
    if (k < TEMP_TIER_BOUNDS_K[4]) return { label: '加热', tone: 'cb-tier-temp4-soft cb-tier-temp4-border cb-tier-temp4', icon: 'flame' as const };
    if (k < TEMP_TIER_BOUNDS_K[5]) return { label: '中高温', tone: 'cb-tier-temp5-soft cb-tier-temp5-border cb-tier-temp5', icon: 'flame' as const };
    if (k < TEMP_TIER_BOUNDS_K[6]) return { label: '高温', tone: 'cb-tier-temp6-soft cb-tier-temp6-border cb-tier-temp6', icon: 'flame' as const };
    return { label: '超高温', tone: 'cb-tier-temp7-soft cb-tier-temp7-border cb-tier-temp7', icon: 'flame' as const };
  };
  const getTempStatusLabel = (k: number): string => getTempStatusMeta(k).label;

  // 压力档位：相邻预设（0.01/0.1/1/10/100/1000 bar）的几何中点作为分界；指针方向沿用现有 -90°→-45°→0°→45°→90°→星芒 插值。
  // 压区边界直接采用整数 decade 阈值（bar）：0.1 / 1 / 10 / 100 / 1000 / 10000；
  // 不再使用 sqrt(100×1000)=316 这类几何中点，避免用户看到来源不明的 316 倍数。
  const PRESSURE_TIER_BOUNDS_BAR = [0.1, 1, 10, 100, 1000, 10000];
  const getPressureStatusMeta = (bar: number) => {
    if (bar < PRESSURE_TIER_BOUNDS_BAR[0]) return { label: '超低压', tone: 'cb-tier-pressure0-soft cb-tier-pressure0-border cb-tier-pressure0', angle: -90 as number | null };
    if (bar < PRESSURE_TIER_BOUNDS_BAR[1]) return { label: '低压', tone: 'cb-tier-pressure1-soft cb-tier-pressure1-border cb-tier-pressure1', angle: -45 as number | null };
    if (bar < PRESSURE_TIER_BOUNDS_BAR[2]) return { label: '常压', tone: 'cb-tier-pressure2-soft cb-tier-pressure2-border cb-tier-pressure2', angle: 0 as number | null };
    if (bar < PRESSURE_TIER_BOUNDS_BAR[3]) return { label: '中高压', tone: 'cb-tier-pressure3-soft cb-tier-pressure3-border cb-tier-pressure3', angle: 45 as number | null };
    if (bar < PRESSURE_TIER_BOUNDS_BAR[4]) return { label: '高压', tone: 'cb-tier-pressure4-soft cb-tier-pressure4-border cb-tier-pressure4', angle: 90 as number | null };
    if (bar < PRESSURE_TIER_BOUNDS_BAR[5]) return { label: '超高压', tone: 'cb-tier-pressure5-soft cb-tier-pressure5-border cb-tier-pressure5', angle: null as number | null };
    return { label: '超超高压', tone: 'cb-tier-pressure6-soft cb-tier-pressure6-border cb-tier-pressure6', angle: null as number | null };
  };
  const getPressureStatusLabel = (bar: number): string => getPressureStatusMeta(bar).label;

  const getWavelengthStatusMeta = (nm?: number | null) => {
    if (nm == null || !Number.isFinite(nm) || nm <= 0) {
      return { label: '暗态', tone: 'bg-slate-800/80 border-slate-600/70 text-slate-300', icon: 'moon' as const };
    }
    if (nm <= 10) return { label: 'X 射线', tone: 'cb-tier-light-xray-soft cb-tier-light-xray-border cb-tier-light-xray', icon: 'zap' as const };
    if (nm < 280) return { label: 'UVC', tone: 'cb-tier-light2-soft cb-tier-light2-border cb-tier-light2', icon: 'zap' as const };
    if (nm < 315) return { label: 'UVB', tone: 'cb-tier-light1-soft cb-tier-light1-border cb-tier-light1', icon: 'zap' as const };
    if (nm < 400) return { label: 'UVA', tone: 'cb-tier-light0-soft cb-tier-light0-border cb-tier-light0', icon: 'sparkles' as const };
    if (nm < 495) return { label: '可见光·蓝', tone: 'cb-tier-light3-soft cb-tier-light3-border cb-tier-light3', icon: 'sun' as const };
    if (nm < 570) return { label: '可见光·绿', tone: 'cb-tier-light4-soft cb-tier-light4-border cb-tier-light4', icon: 'sun' as const };
    if (nm < 620) return { label: '可见光·黄橙', tone: 'cb-tier-light5-soft cb-tier-light5-border cb-tier-light5', icon: 'sun' as const };
    if (nm <= 700) return { label: '可见光·红', tone: 'cb-tier-light6-soft cb-tier-light6-border cb-tier-light6', icon: 'sun' as const };
    return { label: '红外线', tone: 'cb-tier-light7-soft cb-tier-light7-border cb-tier-light7', icon: 'waves' as const };
  };
  const getWavelengthStatusLabel = (nm?: number | null): string => getWavelengthStatusMeta(nm).label;

  const renderPressureStatusIcon = (bar: number) => {
    const meta = getPressureStatusMeta(bar);
    if (meta.angle === null) {
      return (
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" aria-hidden="true">
          <path
            d="M12 2.2L14.3 7.6L19.9 5.1L16.9 10.3L22 12L16.9 13.7L19.9 18.9L14.3 16.4L12 21.8L9.7 16.4L4.1 18.9L7.1 13.7L2 12L7.1 10.3L4.1 5.1L9.7 7.6Z"
            fill="currentColor"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2.1" fill="currentColor" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" aria-hidden="true">
        <path
          d="M4.2 16.2A8.5 8.5 0 1 1 19.8 16.2"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          opacity="0.78"
        />
        <g transform={`rotate(${meta.angle} 12 14)`}>
          <line x1="12" y1="14" x2="12" y2="6.6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </g>
        <circle cx="12" cy="14" r="1.8" fill="currentColor" />
      </svg>
    );
  };

  const TEMP_PRESET_KS = [77.15, 136.15, 195.15, 234.15, 273.15, 285.65, 298.15, 335.65, 373.15, 439.15, 505.15, 719.15, 933.15, 1145.65, 1358.15] as const;
  const tempRawInUnit = (k: number): number =>
    tempUnit === 'C' ? k - 273.15 : tempUnit === 'F' ? ((k - 273.15) * 9) / 5 + 32 : k;
  const useSciTemp = TEMP_PRESET_KS.some((k) => Math.abs(tempRawInUnit(k)) >= 10000);
  const formatTempBound = (k: number): string => {
    const v = tempRawInUnit(k);
    if (useSciTemp) return formatCompactSci(v);
    return String(Math.round(v * 100) / 100);
  };
  const tempUnitSuffix = tempUnit === 'K' ? 'K' : tempUnit === 'C' ? '°C' : '°F';

  const LIGHT_PRESET_NMS = [10, 254, 280, 302, 315, 365, 400, 450, 500, 532, 700, 808] as const;
  const lightRawInUnit = (nm: number): number =>
    lightUnit === 'eV' ? 1239.84193 / nm : lightUnit === 'kJ/mol' ? 119626.57 / nm : nm;
  const useSciLight = LIGHT_PRESET_NMS.some((nm) => Math.abs(lightRawInUnit(nm)) >= 10000);
  const formatLightRange = (minNm: number | null, maxNm: number | null): string => {
    const fmt = (nm: number) => {
      const v = lightRawInUnit(nm);
      if (useSciLight) return formatCompactSci(v);
      if (lightUnit === 'eV') return v.toFixed(2);
      return String(Math.round(v));
    };
    if (minNm === null && maxNm !== null) {
      return lightUnit === 'nm' ? `< ${fmt(maxNm)} nm` : `> ${fmt(maxNm)} ${lightUnit}`;
    }
    if (minNm !== null && maxNm === null) {
      return lightUnit === 'nm' ? `> ${fmt(minNm)} nm` : `< ${fmt(minNm)} ${lightUnit}`;
    }
    if (minNm !== null && maxNm !== null) {
      return lightUnit === 'nm'
        ? `${fmt(minNm)}–${fmt(maxNm)} nm`
        : `${fmt(maxNm)}–${fmt(minNm)} ${lightUnit}`;
    }
    return '无光照';
  };

  const renderTempStatusIcon = (k: number) => {
    const icon = getTempStatusMeta(k).icon;
    if (icon === 'snowflake') return <Snowflake className="w-3.5 h-3.5" />;
    if (icon === 'flame') return <Flame className="w-3.5 h-3.5" />;
    return <Thermometer className="w-3.5 h-3.5" />;
  };

  const renderLightStatusIcon = (nm?: number | null) => {
    const icon = getWavelengthStatusMeta(nm).icon;
    if (icon === 'moon') return <Moon className="w-3.5 h-3.5" />;
    if (icon === 'zap') return <Zap className="w-3.5 h-3.5" />;
    if (icon === 'sparkles') return <Sparkles className="w-3.5 h-3.5" />;
    if (icon === 'sun') return <Sun className="w-3.5 h-3.5" />;
    return <Waves className="w-3.5 h-3.5" />;
  };

  const tempKToUnitValue = (k: number, unit: 'K' | 'C' | 'F'): number => {
    if (unit === 'C') return Math.round((k - 273.15) * 100) / 100;
    if (unit === 'F') return Math.round(((k - 273.15) * 9 / 5 + 32) * 100) / 100;
    return Math.round(k * 100) / 100;
  };
  const formatTempTarget = (k: number): string => {
    const val = tempKToUnitValue(k, tempUnit);
    const text = useSciTemp
      ? formatCompactSci(val)
      : Number.isInteger(val)
        ? String(val)
        : String(Math.round(val * 100) / 100);
    return `${text} ${tempUnit === 'K' ? 'K' : tempUnit === 'C' ? '°C' : '°F'}`;
  };
  const unitValueToTempK = (v: number, unit: 'K' | 'C' | 'F'): number => {
    const rawK = unit === 'C' ? v + 273.15 : unit === 'F' ? ((v - 32) * 5) / 9 + 273.15 : v;
    return Math.round(Math.max(SANDBOX_TEMP_K_MIN, Math.min(SANDBOX_TEMP_K_MAX, rawK)) * 100) / 100;
  };
  const formatTempDisplay = (k: number, unit: 'K' | 'C' | 'F'): string => {
    const val = tempKToUnitValue(k, unit);
    const label = unit === 'K' ? 'K' : unit === 'C' ? '°C' : '°F';
    const kText = Number.isInteger(k) ? String(k) : String(Math.round(k * 100) / 100);
    return unit === 'K' ? `${val} K` : `${val} ${label} (${kText} K)`;
  };
  const commitTempDraft = (raw: string, unit: 'K' | 'C' | 'F') => {
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    if (trimmed !== '' && Number.isFinite(parsed)) {
      const nextK = unitValueToTempK(parsed, unit);
      setSandboxConditions({ tempK: nextK });
      setTempDraft(String(tempKToUnitValue(nextK, unit)));
    } else {
      setTempDraft(String(tempKToUnitValue(sandboxConditions.tempK, unit)));
    }
  };
  useEffect(() => {
    if (!isTempFocused) {
      setTempDraft(String(tempKToUnitValue(sandboxConditions.tempK, tempUnit)));
    }
  }, [sandboxConditions.tempK, tempUnit, isTempFocused]);
  const solventRec = useMemo(() => {
    const picked = doc.nodes.filter((n) => selectedNodeIds.includes(n.id));
    return recommendOptimalSolvent(picked.length > 0 ? picked : doc.nodes.slice(0, 4), {
      tempK: sandboxConditions.tempK,
      pressureBar: sandboxConditions.pressureBar,
      wavelengthNm: sandboxConditions.wavelengthNm,
      lightMode: sandboxConditions.lightMode,
    });
  }, [
    doc.nodes,
    selectedNodeIds,
    sandboxConditions.tempK,
    sandboxConditions.pressureBar,
    sandboxConditions.wavelengthNm,
    sandboxConditions.lightMode,
  ]);
  // 第一遍实时溶剂相容性预检（多选阶段即可 <1ms 预警，不必等推演结束才发现溶剂冲突）
  const liveSolventConflict = useMemo(() => {
    const picked = doc.nodes.filter((n) => selectedNodeIds.includes(n.id));
    if (picked.length === 0) return null;
    return inspectSolventReagentConflicts(picked, sandboxConditions.solvent, sandboxConditions.tempK);
  }, [doc.nodes, selectedNodeIds, sandboxConditions.solvent, sandboxConditions.tempK]);
  const connectNodesWithReaction = useWorkspaceStore((s) => s.connectNodesWithReaction);
  const connectSelectedNodesSequentially = useWorkspaceStore((s) => s.connectSelectedNodesSequentially);
  const spawnReactionStepFromNode = useWorkspaceStore((s) => s.spawnReactionStepFromNode);

  const [pan, setPan] = useState({ x: 30, y: 20 });
  const [zoom, setZoom] = useState(0.95);
  panZoomLatestRef.current = { pan, zoom };
  const [openEdgeId, setOpenEdgeId] = useState<string | null>(null);
  const [isEditingReport, setIsEditingReport] = useState(false);
  const [editReportTitle, setEditReportTitle] = useState('');
  const [editReportReagents, setEditReportReagents] = useState('');
  const [editReportSummary, setEditReportSummary] = useState('');
  const [editReportMechNote, setEditReportMechNote] = useState('');
  const [, setKbRev] = useState(0);
  const showQuickAddModal = useWorkspaceStore((s) => s.showQuickAddModal);
  const setShowQuickAddModal = useWorkspaceStore((s) => s.setShowQuickAddModal);
  const openEncyclopediaAtlasModal = useWorkspaceStore((s) => s.openEncyclopediaAtlasModal);
  const [atlasModalId, setAtlasModalId] = useState<string | null>(null);
  const [showAtlasModal, setShowAtlasModal] = useState(false);

  // 直接拖拽卡片碰撞混合 / 拖到箭头加入共反应物 / 从卡片端口拉线连线
  type DirectDropTarget =
    | { type: 'card'; nodeId: string; mode: 'mix' | 'connect' }
    | { type: 'edge'; edgeId: string };
  const [dropTarget, setDropTarget] = useState<DirectDropTarget | null>(null);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [wirePreview, setWirePreview] = useState<{
    fromNodeId: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [unmatchedMixPrompt, setUnmatchedMixPrompt] = useState<{
    fromId: string;
    toId: string;
    fromTitle: string;
    toTitle: string;
    summary: string;
  } | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void ensureExtendedReactionKbLoaded().then(() => setKbRev((v) => v + 1));
    return subscribeReactionKbLoaded(() => setKbRev((v) => v + 1));
  }, []);

  // 多标签页切换时自动还原各自画布的平移与缩放视口
  const lastLoadedTabRef = useRef<string>(activeTabId);
  useEffect(() => {
    if (lastLoadedTabRef.current === activeTabId) return;
    lastLoadedTabRef.current = activeTabId;
    const targetTab = tabs.find((t) => t.id === activeTabId);
    if (targetTab?.viewport) {
      setPan({ x: targetTab.viewport.panX, y: targetTab.viewport.panY });
      setZoom(targetTab.viewport.zoom);
    } else {
      setPan({ x: 30, y: 20 });
      setZoom(0.95);
    }
    setOpenEdgeId(null);
    setUnmatchedMixPrompt(null);
  }, [activeTabId, tabs]);

  useEffect(() => {
    const syncViewport = () => {
      const el = canvasHostRef.current;
      setTabViewport(activeTabId, {
        panX: pan.x,
        panY: pan.y,
        zoom,
        viewW: el?.clientWidth || undefined,
        viewH: el?.clientHeight || undefined,
      });
    };
    syncViewport();
    const el = canvasHostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncViewport);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabId, pan.x, pan.y, zoom]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showShortcutsModal) {
        e.preventDefault();
        setShowShortcutsModal(false);
        return;
      }
      if (e.key === 'Escape' && showAtlasModal) {
        e.preventDefault();
        setShowAtlasModal(false);
        return;
      }
      if (
        !shouldCanvasHandleKeyboard({
          eventTarget: e.target,
          activeElement: document.activeElement,
          canvasHost: canvasHostRef.current,
          globalState: useWorkspaceStore.getState(),
          hasLocalModal: showQuickAddModal || showAtlasModal || showShortcutsModal,
        })
      ) {
        return;
      }
      if (e.code === 'Space') {
        setSpacePressed(true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault();
        redo();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === '?' || (e.shiftKey && e.key === '/')) {
          e.preventDefault();
          setShowShortcutsModal((prev) => !prev);
          return;
        }
        const lower = e.key.toLowerCase();
        if (lower === 'v') {
          setCanvasToolMode('select');
          return;
        }
        if (lower === 'm') {
          setCanvasToolMode('move');
          return;
        }
        if (lower === 'h') {
          setCanvasToolMode('pan');
          return;
        }
        if (lower === 'g') {
          setShowCanvasGrid((prev) => !prev);
          return;
        }
        if (lower === 'l') {
          e.preventDefault();
          const laid = autoLayoutCanvas();
          if (laid.bounds) fitBoundsToViewport(laid.bounds);
          return;
        }
        if (lower === 'f') {
          e.preventDefault();
          const targetList =
            e.shiftKey && selectedNodeIds.length > 0
              ? doc.nodes.filter((n) => selectedNodeIds.includes(n.id))
              : doc.nodes;
          if (targetList.length > 0) {
            const minX = Math.min(...targetList.map((n) => n.x));
            const maxX = Math.max(...targetList.map((n) => n.x + CARD_W));
            const minY = Math.min(...targetList.map((n) => n.y));
            const maxY = Math.max(...targetList.map((n) => n.y + CARD_H));
            fitBoundsToViewport({ minX, maxX, minY, maxY });
          } else {
            setPan({ x: 30, y: 20 });
            setZoom(0.95);
          }
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          setZoom(1.0);
          return;
        }
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          setZoom((z) => Math.min(2.2, Number((z + 0.12).toFixed(2))));
          return;
        }
        if (e.key === '-') {
          e.preventDefault();
          setZoom((z) => Math.max(0.35, Number((z - 0.12).toFixed(2))));
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedNodeIds(doc.nodes.map((n) => n.id));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        const targets = selectedNodeIds.length > 0 ? selectedNodeIds : activeNodeId ? [activeNodeId] : [];
        if (targets.length > 0) {
          e.preventDefault();
          duplicateNodes(targets);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        void navigator.clipboard?.readText().then((clip) => {
          const text = clip?.trim() ?? '';
          if (!text) return;
          if (text.includes('V2000') || text.includes('<CDXML')) {
            void importRawFile(
              text.includes('<CDXML') ? 'clipboard.cdxml' : 'clipboard.mol',
              text.includes('<CDXML') ? 'cdxml' : 'mol',
              text
            );
          } else if (!text.includes('\n') && text.length <= 320) {
            void importByNameOrSmiles(text);
          }
        }).catch(() => {});
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const targets = selectedNodeIds.length > 0 ? selectedNodeIds : activeNodeId ? [activeNodeId] : [];
        if (targets.length > 0) {
          e.preventDefault();
          void deleteNodesBatch(targets);
        }
        return;
      }
      if (e.key === 'Escape') {
        setCanvasCtxMenu(null);
        setEditingStoichBadge(null);
        if (selectedNodeIds.length > 0 || activeNodeId || openEdgeId) {
          setSelectedNodeIds([]);
          setOpenEdgeId(null);
          setOpenConditionPreset(null);
        }
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (canvasToolMode === 'move') {
          e.preventDefault();
          const panStep = e.shiftKey ? 180 : 90;
          setPan((prev) => ({
            x:
              e.key === 'ArrowLeft'
                ? prev.x + panStep
                : e.key === 'ArrowRight'
                  ? prev.x - panStep
                  : prev.x,
            y:
              e.key === 'ArrowUp'
                ? prev.y + panStep
                : e.key === 'ArrowDown'
                  ? prev.y - panStep
                  : prev.y,
          }));
          return;
        }
        const targets = selectedNodeIds.length > 0 ? selectedNodeIds : activeNodeId ? [activeNodeId] : [];
        if (targets.length > 0) {
          e.preventDefault();
          const step = e.shiftKey ? 24 : 6;
          const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
          const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
          const moves = doc.nodes
            .filter((n) => targets.includes(n.id))
            .map((n) => ({ nodeId: n.id, x: n.x + dx, y: n.y + dy }));
          moveNodesBatch(moves);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [doc.nodes, selectedNodeIds, activeNodeId, openEdgeId, setSelectedNodeIds, duplicateNodes, deleteNodesBatch, moveNodesBatch, showQuickAddModal, showAtlasModal, showShortcutsModal, undo, redo, autoLayoutCanvas, canvasToolMode]);

  const [spacePressed, setSpacePressed] = useState(false);
  const [marqueeBox, setMarqueeBox] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    additive: boolean;
  } | null>(null);

  // 框选期间全局禁止原生 DOM 文本选中，彻底杜绝拖框把卡片标题/SVG原子标签/底栏文字全选变蓝
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (marqueeBox) {
      document.body.classList.add('cb-marquee-selecting');
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // ignore
      }
    } else {
      document.body.classList.remove('cb-marquee-selecting');
    }
    return () => {
      document.body.classList.remove('cb-marquee-selecting');
    };
  }, [marqueeBox]);
  const [canvasCtxMenu, setCanvasCtxMenu] = useState<{
    clientX: number;
    clientY: number;
    worldX: number;
    worldY: number;
    nodeId: string | null;
    edgeId: string | null;
  } | null>(null);
  const [editingStoichBadge, setEditingStoichBadge] = useState<{
    edgeId: string;
    side: 'reactants' | 'products';
    nodeId: string;
    coeff: string;
    x: number;
    y: number;
  } | null>(null);

  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    button: number;
    moved: boolean;
  } | null>(null);
  /** 移动端触控双指捏合缩放与单指平移状态 */
  const activeTouchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    initDist: number;
    initZoom: number;
    initPanX: number;
    initPanY: number;
    initMidX: number;
    initMidY: number;
  } | null>(null);
  const marqueeRef = useRef<{
    startWx: number;
    startWy: number;
    additive: boolean;
    button: number;
  } | null>(null);
  const nodeDragRef = useRef<{
    nodeId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    batchOrig: Array<{ nodeId: string; x: number; y: number }>;
    moved: boolean;
  } | null>(null);
  const portDragRef = useRef<{
    fromNodeId: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const dropTargetRef = useRef<DirectDropTarget | null>(null);

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const edgeIntermediatesMap = useMemo(() => {
    const localNodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
    const map = new Map<string, ReactionIntermediateBlueprint[]>();
    for (const edge of doc.edges) {
      const cachedEdgeRep =
        edgeSandboxReports[edge.id] ??
        (rawLastSandboxReport?.edgeIds?.[0] === edge.id ? rawLastSandboxReport : null);
      if (cachedEdgeRep) {
        if (cachedEdgeRep.intermediates && cachedEdgeRep.intermediates.length > 0) {
          map.set(edge.id, cachedEdgeRep.intermediates);
        }
        continue;
      }
      const rObjs = edge.reactants
        .map((r) => localNodeMap.get(r.node_id))
        .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0))
        .map((n) => ({ title: n.title, graph: n.graph }));
      const pObjs = edge.products
        .map((p) => localNodeMap.get(p.node_id))
        .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0))
        .map((n) => ({ title: n.title, graph: n.graph }));
      const cObjs = (edge.catalysts ?? [])
        .map((c) => localNodeMap.get(c.node_id))
        .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0))
        .map((n) => ({ title: n.title, graph: n.graph }));
      if (rObjs.length > 0) {
        const ints = buildReactionIntermediates({
          title: edge.step_label || edge.reagents_text || rObjs[0].title,
          reactants: rObjs,
          products: pObjs,
          catalysts: cObjs,
        });
        if (ints.length > 0) {
          map.set(edge.id, ints);
        }
      }
    }
    return map;
  }, [doc.edges, doc.nodes, rawLastSandboxReport, edgeSandboxReports]);

  // 与分子页签（默认回退 doc.nodes[0]）保持一致：反应详情面板可默认预览第 1 条；
  // 而画布「显式选中反应边」selectedEdge 仅在 openEdgeId 非空时成立，确保点击空白处 / Esc 能彻底取消选中。
  const selectedEdge = openEdgeId
    ? doc.edges.find((e) => e.id === openEdgeId) ?? null
    : null;
  const openEdge = selectedEdge
    ? selectedEdge
    : openEdgeId
      ? doc.edges[0] ?? null
      : !rawLastSandboxReport && doc.edges.length > 0
        ? doc.edges[0]
        : null;
  const openEdgeThermo = openEdge ? edgeThermoById[openEdge.id] : undefined;

  // 合二为一：无论刚算完反应还是点击画布任意反应箭头的「详情」，都严格使用同一份统一报告视图模型
  const lastSandboxReport = useMemo<typeof rawLastSandboxReport>(() => {
    if (!openEdge) return rawLastSandboxReport;
    const directCached = edgeSandboxReports[openEdge.id];
    const matchesRaw = (() => {
      if (!rawLastSandboxReport) return false;
      if (rawLastSandboxReport.edgeIds && rawLastSandboxReport.edgeIds.length > 0) {
        return rawLastSandboxReport.edgeIds.includes(openEdge.id);
      }
      const reportReactants = rawLastSandboxReport.stage1ReactantIds ?? [];
      if (reportReactants.length === 0) return false;
      const edgeInputs = new Set([
        ...openEdge.reactants.map((r) => r.node_id),
        ...(openEdge.catalysts ?? []).map((c) => c.node_id),
      ]);
      return (
        reportReactants.length === edgeInputs.size &&
        reportReactants.every((id) => edgeInputs.has(id))
      );
    })();
    const base = directCached ?? (matchesRaw ? rawLastSandboxReport : null);
    if (base) {
      const mergedEdgeIds = base.edgeIds?.includes(openEdge.id)
        ? base.edgeIds
        : [openEdge.id, ...(base.edgeIds ?? [])];
      if (openEdgeThermo && !openEdgeThermo.loading && openEdgeThermo.deltaGKjMol !== null) {
        const mappedSource =
          openEdgeThermo.source === 'E0-Redox' ? 'Inorganic-GEM' : openEdgeThermo.source;
        const mappedEngine =
          openEdgeThermo.source === 'GFN2-xTB'
            ? ('xtb_delta_g' as const)
            : openEdgeThermo.source === 'Inorganic-GEM' || openEdgeThermo.source === 'E0-Redox'
              ? ('inorganic_gem' as const)
              : ('local_thermo_est' as const);
        const mergedS2: NonNullable<typeof rawLastSandboxReport>['stage2Report'] = base.stage2Report
          ? {
              ...base.stage2Report,
              deltaGKjMol: openEdgeThermo.deltaGKjMol,
              deltaGSource: mappedSource,
              deltaGDaggerKjMol: openEdgeThermo.deltaGDaggerKjMol ?? base.stage2Report.deltaGDaggerKjMol,
              summary: openEdgeThermo.summary || base.stage2Report.summary,
            }
          : {
              engine: mappedEngine,
              status: 'verified',
              summary: openEdgeThermo.summary,
              details: [],
              deltaGKjMol: openEdgeThermo.deltaGKjMol,
              deltaGSource: mappedSource,
              deltaGDaggerKjMol: openEdgeThermo.deltaGDaggerKjMol ?? undefined,
              participatingTracks: [openEdgeThermo.source],
            };
        return {
          ...base,
          edgeIds: mergedEdgeIds,
          deltaGDaggerKjMol: openEdgeThermo.deltaGDaggerKjMol ?? base.deltaGDaggerKjMol,
          stage2Report: mergedS2,
        };
      }
      return {
        ...base,
        ...(openEdge.custom_title ? { title: openEdge.custom_title } : {}),
        ...(openEdge.custom_summary ? { summary: openEdge.custom_summary } : {}),
        ...(openEdge.reagents_text ? { stage1ReagentsText: openEdge.reagents_text } : {}),
        edgeIds: mergedEdgeIds,
      };
    }
    // 重启软件后加载旧画布或手动连线边：现场基于该边实时合成同一结构的统一报告
    const rNodes = openEdge.reactants
      .map((r) => nodeMap.get(r.node_id))
      .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0));
    const pNodes = openEdge.products
      .map((p) => nodeMap.get(p.node_id))
      .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0));
    const cNodes = (openEdge.catalysts ?? [])
      .map((c) => nodeMap.get(c.node_id))
      .filter((n): n is CanvasNode => Boolean(n && n.graph.atoms.length > 0));
    const titleText =
      openEdge.custom_title ||
      openEdge.step_label ||
      openEdge.reagents_text ||
      `${rNodes.map((n) => n.title).join(' + ')} → ${pNodes.map((n) => n.title).join(' + ')}`;
    // 顺序连接/手动连线若未识别出明确反应机理，则不展示臆造分步机理
    const hasKnownAtlas = Boolean(openEdge.mechanism_atlas_id);
    const autoPlan = hasKnownAtlas
      ? buildMechanismPlan({
          title: titleText,
          reactantNames: rNodes.map((n) => n.title),
          productNames: pNodes.map((n) => n.title),
          catalystNames: cNodes.map((n) => n.title),
        })
      : null;
    const edgeInts = hasKnownAtlas
      ? buildReactionIntermediates({
          title: titleText,
          reactants: rNodes.map((n) => ({ title: n.title, graph: n.graph })),
          products: pNodes.map((n) => ({ title: n.title, graph: n.graph })),
          catalysts: cNodes.map((n) => ({ title: n.title, graph: n.graph })),
        })
      : [];
    const stoichParts = [
      ...openEdge.reactants.map((r) => `${nodeMap.get(r.node_id)?.title ?? r.node_id}(×${r.coeff})`),
      ...(openEdge.catalysts ?? []).map((c) => `${nodeMap.get(c.node_id)?.title ?? c.node_id}(cat.)`),
    ];
    return {
      title: titleText,
      summary:
        openEdge.custom_summary ||
        openEdgeThermo?.summary ||
        `${rNodes.map((n) => n.title).join(' + ')} → ${pNodes.map((n) => n.title).join(' + ')}。可点击「计算 ΔG」刷新实时热力学，或点击上方「编辑」补充反应说明与机理笔记。`,
      stoichSummary: stoichParts.join(' : ') || undefined,
      conditionsUsed: sandboxConditions,
      mechanismName: autoPlan?.mechanismName,
      mechanismStages: autoPlan?.stages ?? [],
      intermediates: edgeInts,
      stage1ReactantIds: openEdge.reactants.map((r) => r.node_id),
      stage1ReagentsText: openEdge.reagents_text || titleText,
      stage1StepLabel: openEdge.step_label || titleText,
      stage1Products: pNodes.map((n) => ({
        title: n.title,
        formula: computeSummary(n.graph).formula,
        notes: n.notes,
        graph: n.graph,
        writtenNodeId: n.id,
      })),
      edgeIds: [openEdge.id],
      deltaGDaggerKjMol: openEdgeThermo?.deltaGDaggerKjMol ?? undefined,
      stage2Report:
        openEdgeThermo && !openEdgeThermo.loading && openEdgeThermo.deltaGKjMol !== null
          ? {
              engine:
                openEdgeThermo.source === 'GFN2-xTB'
                  ? ('xtb_delta_g' as const)
                  : openEdgeThermo.source === 'Inorganic-GEM' || openEdgeThermo.source === 'E0-Redox'
                    ? ('inorganic_gem' as const)
                    : ('local_thermo_est' as const),
              status: 'verified',
              summary: openEdgeThermo.summary,
              details: [],
              deltaGKjMol: openEdgeThermo.deltaGKjMol,
              deltaGSource:
                openEdgeThermo.source === 'E0-Redox' ? 'Inorganic-GEM' : openEdgeThermo.source,
              deltaGDaggerKjMol: openEdgeThermo.deltaGDaggerKjMol ?? undefined,
              participatingTracks: [openEdgeThermo.source],
            }
          : undefined,
    };
  }, [openEdge, rawLastSandboxReport, edgeSandboxReports, openEdgeThermo, doc.nodes, sandboxConditions]);

  const activeReportEdge = openEdge
    ?? (lastSandboxReport?.edgeIds?.[0] ? doc.edges.find((e) => e.id === lastSandboxReport.edgeIds![0]) ?? null : null);
  const activeReportThermo = activeReportEdge ? edgeThermoById[activeReportEdge.id] : undefined;

  // 打开或切换反应边时自动静默计算 ΔG（避免用户每次手动点「计算 ΔG」；按边+温压溶剂去重）
  useEffect(() => {
    if (!autoComputeDeltaG || !sandboxReportOpen || !activeReportEdge) return;
    if (activeReportThermo?.loading) return;
    if (activeReportThermo && activeReportThermo.deltaGKjMol !== null) return;
    const cond = lastSandboxReport?.conditionsUsed ?? sandboxConditions;
    const tempK = cond.tempK ?? 298.15;
    const solvent = cond.solvent ?? 'neat';
    const pressureBar = cond.pressureBar ?? 1.0;
    const key = `${activeReportEdge.id}|${tempK}|${solvent}|${pressureBar}`;
    if (autoDgRequestedRef.current.has(key)) return;
    autoDgRequestedRef.current.add(key);
    void computeEdgeThermodynamics(activeReportEdge.id, tempK, solvent, pressureBar);
  }, [
    autoComputeDeltaG,
    sandboxReportOpen,
    activeReportEdge,
    activeReportThermo,
    lastSandboxReport?.conditionsUsed,
    sandboxConditions,
    computeEdgeThermodynamics,
  ]);
  const activeReportVisualMech = activeReportEdge
    ? matchVisualMechanismForEdge(
        activeReportEdge.reagents_text,
        activeReportEdge.mechanism_atlas_id,
        activeReportEdge.step_label
      )
    : null;
  const activeReportReactant = activeReportEdge?.reactants[0]?.node_id
    ? nodeMap.get(activeReportEdge.reactants[0].node_id) ?? null
    : null;
  const activeReportProduct = activeReportEdge?.products[0]?.node_id
    ? nodeMap.get(activeReportEdge.products[0].node_id) ?? null
    : null;
  const activeReportDynamicMech = useMemo(() => {
    if (!activeReportEdge || !activeReportReactant) return null;
    const allReactants = activeReportEdge.reactants.flatMap((r) => {
      const n = nodeMap.get(r.node_id);
      return n ? [{ graph: n.graph, title: n.title, coeff: r.coeff }] : [];
    });
    const allProducts = activeReportEdge.products.flatMap((p) => {
      const n = nodeMap.get(p.node_id);
      return n ? [{ graph: n.graph, title: n.title, coeff: p.coeff }] : [];
    });
    return generateDynamicVisualMechanism(
      activeReportReactant.graph,
      activeReportProduct?.graph ?? null,
      activeReportEdge.reagents_text,
      activeReportReactant.title,
      {
        reactants: allReactants,
        products: allProducts,
        stepLabel: activeReportEdge.step_label,
        reactionTitle: lastSandboxReport?.title,
        mechanismName: lastSandboxReport?.mechanismName,
      }
    );
  }, [activeReportEdge, activeReportReactant, activeReportProduct, nodeMap, lastSandboxReport]);

  const hasCalculatedMechanism = Boolean(
    (lastSandboxReport?.mechanismStages && lastSandboxReport.mechanismStages.length > 0) ||
      (lastSandboxReport?.intermediates && lastSandboxReport.intermediates.length > 0) ||
      activeReportDynamicMech ||
      activeReportVisualMech ||
      (activeReportEdge?.custom_mechanism_note && activeReportEdge.custom_mechanism_note.trim().length > 0)
  );
  const effectiveReportTitle = activeReportEdge?.custom_title || lastSandboxReport?.title || '';
  const effectiveReportSummary = activeReportEdge?.custom_summary || lastSandboxReport?.summary || '';

  const handleStartEditReport = () => {
    if (!activeReportEdge || !lastSandboxReport) return;
    setEditReportTitle(effectiveReportTitle);
    setEditReportReagents(activeReportEdge.reagents_text || lastSandboxReport.stage1ReagentsText || '');
    setEditReportSummary(effectiveReportSummary);
    setEditReportMechNote(activeReportEdge.custom_mechanism_note || '');
    setIsEditingReport(true);
  };

  const handleExportReactionNote = () => {
    if (!lastSandboxReport) return;
    const rList = activeReportEdge
      ? activeReportEdge.reactants
          .map((r) => {
            const n = doc.nodes.find((x) => x.id === r.node_id);
            return `${r.coeff > 1 ? `${r.coeff} ` : ''}${n?.title ?? r.node_id}`;
          })
          .join(' + ')
      : '';
    const pList = activeReportEdge
      ? activeReportEdge.products
          .map((p) => {
            const n = doc.nodes.find((x) => x.id === p.node_id);
            return `${p.coeff > 1 ? `${p.coeff} ` : ''}${n?.title ?? p.node_id}`;
          })
          .join(' + ')
      : '';
    const lines: string[] = [
      `# ${effectiveReportTitle || '反应记录'}`,
      '',
      `> **来源状态**：${activeReportEdge?.user_edited ? '已编辑（含人工修改）' : '自动推演'}`,
      ...(activeReportEdge?.user_edited_at ? [`> **最近编辑**：${activeReportEdge.user_edited_at}`] : []),
      '',
    ];
    if (rList || pList) {
      lines.push('## 反应方程式', '', `${rList || '(未指定)'} → ${pList || '(未指定)'}`, '');
    }
    if (activeReportEdge?.reagents_text || lastSandboxReport.stage1ReagentsText) {
      lines.push(
        '## 反应条件',
        '',
        `- 条件：${activeReportEdge?.reagents_text || lastSandboxReport.stage1ReagentsText}`,
        ...(activeReportEdge ? [`- 收率：${activeReportEdge.yield_percent}%`] : []),
        ''
      );
    }
    if (typeof lastSandboxReport.stage2Report?.deltaGKjMol === 'number') {
      lines.push(
        '## 热力学与动力学',
        '',
        `- ΔG：${lastSandboxReport.stage2Report.deltaGKjMol.toFixed(1)} kJ/mol（${lastSandboxReport.stage2Report.deltaGSource ?? '计算值'}）`,
        ...(typeof lastSandboxReport.deltaGDaggerKjMol === 'number'
          ? [`- 活化能垒 ΔG‡：${lastSandboxReport.deltaGDaggerKjMol.toFixed(1)} kJ/mol`]
          : []),
        ''
      );
    }
    if (effectiveReportSummary) {
      lines.push('## 反应说明', '', effectiveReportSummary, '');
    }
    if (activeReportEdge?.custom_mechanism_note) {
      lines.push('## 反应机理笔记（人工编辑）', '', activeReportEdge.custom_mechanism_note, '');
    }
    if (lastSandboxReport.mechanismStages && lastSandboxReport.mechanismStages.length > 0) {
      lines.push('## 分步反应机理', '');
      for (const st of lastSandboxReport.mechanismStages) {
        lines.push(`- **${st.label}** (ξ ≈ ${st.xi.toFixed(2)})：${st.description}`);
      }
      lines.push('');
    }
    const safeName = (effectiveReportTitle || 'reaction-note')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .slice(0, 48);
    void saveTextFile(`${safeName}.md`, '反应机理笔记 (.md)', ['md'], lines.join('\n'));
  };

  const fitBoundsToViewport = (bounds: { minX: number; minY: number; maxX: number; maxY: number }) => {
    const el = canvasHostRef.current;
    if (!el || bounds.maxX <= bounds.minX) return;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    // 若顶部存在「已框选/条件」悬浮操作栏，自动在视口上沿预留其高度，避免居中后挡住顶部卡片
    const topBarH = conditionBarRef.current ? conditionBarRef.current.offsetHeight : 0;
    const topReserve = topBarH > 0 ? Math.min(128, topBarH + 20) : 0;
    const availH = Math.max(180, vh - topReserve);
    const bw = bounds.maxX - bounds.minX + 120;
    const bh = bounds.maxY - bounds.minY + 120;
    const nextZoom = Math.max(0.38, Math.min(0.96, Math.min(vw / bw, availH / bh)));
    const nextPanX = Math.round((vw - (bounds.maxX - bounds.minX) * nextZoom) / 2 - bounds.minX * nextZoom);
    const nextPanY = Math.round(
      topReserve + (availH - (bounds.maxY - bounds.minY) * nextZoom) / 2 - bounds.minY * nextZoom
    );
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({ x: nextPanX, y: nextPanY });
  };

  // 支持 URL 深链接（如 Web Demo ?showcase=carbene 或 ?showcase=atlas:carbene_triplet_skell）
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const showcase = params.get('showcase');
      if (!showcase) return;
      if (showcase === 'carbene' || showcase === 'alkene') {
        loadTeachingCanvas(showcase);
        window.setTimeout(() => {
          const laid = autoLayoutCanvas();
          fitBoundsToViewport(laid.bounds);
        }, 60);
      } else if (showcase.startsWith('atlas')) {
        const id = showcase.includes(':') ? showcase.split(':')[1] : 'carbene_triplet_skell';
        loadTeachingCanvas('carbene');
        window.setTimeout(() => {
          const laid = autoLayoutCanvas();
          fitBoundsToViewport(laid.bounds);
          setAtlasModalId(id);
          setShowAtlasModal(true);
        }, 60);
      }
    } catch {
      // ignore invalid URL params
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 计算每条反应边中心条件胶囊的世界坐标 */
  const getEdgePillCenters = () => {
    const out: Array<{ edgeId: string; mx: number; my: number }> = [];
    for (const edge of doc.edges) {
      const rNodes = edge.reactants
        .map((r) => nodeMap.get(r.node_id))
        .filter((n): n is CanvasNode => Boolean(n));
      const pNodes = edge.products
        .map((p) => nodeMap.get(p.node_id))
        .filter((n): n is CanvasNode => Boolean(n));
      if (rNodes.length === 0 || pNodes.length === 0) continue;
      const x1 = Math.max(...rNodes.map((n) => n.x + CARD_W));
      const y1 = rNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / rNodes.length;
      const x2 = Math.min(...pNodes.map((n) => n.x));
      const y2 = pNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / pNodes.length;
      out.push({ edgeId: edge.id, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 });
    }
    return out;
  };

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = canvasHostRef.current?.getBoundingClientRect();
    const ox = rect ? rect.left : 0;
    const oy = rect ? rect.top : 0;
    return {
      x: (clientX - ox - pan.x) / zoom,
      y: (clientY - oy - pan.y) / zoom,
    };
  };

  const detectHitTargetForNode = (
    sourceNodeId: string,
    wx: number,
    wy: number,
    mode: 'mix' | 'connect'
  ): DirectDropTarget | null => {
    // 1. 优先命中反应箭头条件胶囊 -> 加入为该步共反应物 (+)
    const edgePadX = mode === 'mix' ? 118 : 88;
    const edgePadY = mode === 'mix' ? 62 : 42;
    for (const ep of getEdgePillCenters()) {
      const edge = doc.edges.find((e) => e.id === ep.edgeId);
      if (!edge) continue;
      if (
        edge.reactants.some((r) => r.node_id === sourceNodeId) ||
        edge.products.some((p) => p.node_id === sourceNodeId)
      ) {
        continue;
      }
      if (Math.abs(wx - ep.mx) <= edgePadX && Math.abs(wy - ep.my) <= edgePadY) {
        return { type: 'edge', edgeId: ep.edgeId };
      }
    }
    // 2. 命中另一张分子卡片 -> 拖卡片碰撞则混合推演，拖端口连线则建立 A → B
    for (const other of doc.nodes) {
      if (other.id === sourceNodeId) continue;
      if (
        wx >= other.x - 10 &&
        wx <= other.x + CARD_W + 10 &&
        wy >= other.y - 10 &&
        wy <= other.y + CARD_H + 10
      ) {
        return { type: 'card', nodeId: other.id, mode };
      }
    }
    return null;
  };

  const handleAutoLayoutAndFit = () => {
    const res = autoLayoutCanvas();
    fitBoundsToViewport(res.bounds);
  };

  // 响应外部「定位」请求（如健康检查面板）：平滑居中选中卡片
  useEffect(() => {
    if (!canvasFocusRequest) return;
    const node = doc.nodes.find((n) => n.id === canvasFocusRequest.nodeId);
    const host = canvasHostRef.current;
    if (!node || !host) return;
    const vw = host.clientWidth || 800;
    const vh = host.clientHeight || 560;
    const targetZoom = Math.max(0.75, Math.min(1.15, zoom));
    const cx = node.x + CARD_W / 2;
    const cy = node.y + CARD_H / 2;
    setZoom(targetZoom);
    setPan({
      x: Math.round(vw / 2 - cx * targetZoom),
      y: Math.round(vh / 2 - cy * targetZoom),
    });
  }, [canvasFocusRequest?.seq]);


  const wheelStateRef = useRef({ zoom, pan, showQuickAddModal, showAtlasModal });
  wheelStateRef.current = { zoom, pan, showQuickAddModal, showAtlasModal };

  // 兜底释放画布拖拽/平移状态：避免首次右键拖动或光标移出窗口/失焦后松开按键导致画布粘滞
  useEffect(() => {
    const clearStaleDrags = () => {
      if (panDragRef.current) panDragRef.current = null;
      if (marqueeRef.current) {
        marqueeRef.current = null;
        setMarqueeBox(null);
      }
      if (nodeDragRef.current) {
        nodeDragRef.current = null;
        setDraggingNodeId(null);
      }
      if (portDragRef.current) {
        portDragRef.current = null;
        setWirePreview(null);
      }
      if (moveRightRef.current?.active) {
        const mr = moveRightRef.current;
        if (mr.timerId !== null) window.clearTimeout(mr.timerId);
        moveRightRef.current = null;
        if (mr.isOverview) {
          setMoveBirdseyeActive(false);
          setZoom(mr.savedZoom);
          setPan(mr.savedPan);
        }
      }
    };
    const onWinPointerUp = () => {
      if (panDragRef.current) panDragRef.current = null;
    };
    window.addEventListener('blur', clearStaleDrags);
    window.addEventListener('pointerup', onWinPointerUp);
    window.addEventListener('mouseup', onWinPointerUp);
    return () => {
      window.removeEventListener('blur', clearStaleDrags);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('mouseup', onWinPointerUp);
    };
  }, []);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const updateSize = () => {
      setCanvasWidthPx(host.clientWidth || 1200);
      setCanvasHeightPx(host.clientHeight || 800);
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        setCanvasWidthPx((prev) => (prev === w ? prev : w));
        setCanvasHeightPx((prev) => (prev === h ? prev : h));
      }
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const onNativeWheel = (e: WheelEvent) => {
      const { zoom: curZoom, pan: curPan, showQuickAddModal: quickOpen, showAtlasModal: atlasOpen } =
        wheelStateRef.current;
      if (
        !shouldCanvasHandleWheel({
          target: e.target,
          canvasHost: host,
          globalState: useWorkspaceStore.getState(),
          hasLocalModal: quickOpen || atlasOpen,
        })
      ) {
        return;
      }
      e.preventDefault();
      const rect = host.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.09 : 0.915;
      const nextZoom = Math.max(0.32, Math.min(2.4, Number((curZoom * factor).toFixed(3))));
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const wx = (cx - curPan.x) / curZoom;
      const wy = (cy - curPan.y) / curZoom;
      setPan({
        x: Math.round(cx - wx * nextZoom),
        y: Math.round(cy - wy * nextZoom),
      });
      setZoom(nextZoom);
    };
    host.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => host.removeEventListener('wheel', onNativeWheel);
  }, []);

  const handleBgPointerDown = (e: React.PointerEvent) => {
    if (
      !shouldCanvasHandleWheel({
        target: e.target,
        canvasHost: canvasHostRef.current,
        globalState: useWorkspaceStore.getState(),
        hasLocalModal: showQuickAddModal || showAtlasModal,
      })
    ) {
      return;
    }
    blurActiveElementOutsideCanvas(canvasHostRef.current);
    setCanvasCtxMenu(null);
    setEditingStoichBadge(null);
    setUnmatchedMixPrompt(null);

    // 移动端触控：记录活点指针；双指时进入捏合缩放，单指触控空白处直接平移画布
    if (e.pointerType === 'touch') {
      activeTouchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchPointersRef.current.size === 2) {
        panDragRef.current = null;
        marqueeRef.current = null;
        setMarqueeBox(null);
        const pts = Array.from(activeTouchPointersRef.current.values());
        const rect = canvasHostRef.current?.getBoundingClientRect();
        const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
        const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
        pinchStateRef.current = {
          initDist: Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
          initZoom: zoom,
          initPanX: pan.x,
          initPanY: pan.y,
          initMidX: midX,
          initMidY: midY,
        };
        return;
      }
      if (canvasToolMode === 'select') {
        e.preventDefault();
        try {
          window.getSelection()?.removeAllRanges();
          canvasHostRef.current?.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        const w = clientToWorld(e.clientX, e.clientY);
        marqueeRef.current = {
          startWx: w.x,
          startWy: w.y,
          additive: false,
          button: 0,
        };
        setMarqueeBox({ x0: w.x, y0: w.y, x1: w.x, y1: w.y, additive: false });
        return;
      }
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
        button: 0,
        moved: false,
      };
      return;
    }

    // 三模式交互：
    // - 选择模式（select）：左键框选，右键/中键/Space+左键平移画布
    // - 拖动模式（pan）：左键/中键跟手拖动画布，右键框选（短按右键仍弹出右键菜单）
    // - 移动模式（move）：
    //   · 左键按住：以画布中心划分 8 个 45° 象限，画布向鼠标所在象限的反方向持续平滑移动（等价于视窗正向巡航）
    //   · 右键短按（<220ms）：瞬移居中到点击处
    //   · 右键长按（>=220ms）：进入全图鸟瞰，松开右键恢复原倍率并落点到光标位置
    if (canvasToolMode === 'move' && !spacePressed) {
      if (e.button === 0) {
        const mh = moveHoldRef.current;
        mh.active = true;
        mh.clientX = e.clientX;
        mh.clientY = e.clientY;
        mh.lastTs = performance.now();
        const step = (now: number) => {
          if (!mh.active || !canvasHostRef.current) return;
          const dt = Math.min(0.05, Math.max(0.004, (now - mh.lastTs) / 1000));
          mh.lastTs = now;
          const rect = canvasHostRef.current.getBoundingClientRect();
          const oct = computeOctant(mh.clientX, mh.clientY, rect);
          if (oct) {
            setMoveHoverDir(oct.dir);
            const speed = 300 + oct.intensity * 820; // px/s
            setPan((prev) => ({
              x: prev.x - oct.ux * speed * dt,
              y: prev.y - oct.uy * speed * dt,
            }));
          }
          mh.rafId = window.requestAnimationFrame(step);
        };
        if (mh.rafId !== null) window.cancelAnimationFrame(mh.rafId);
        mh.rafId = window.requestAnimationFrame(step);
        return;
      }
      if (e.button === 2) {
        const savedPan = { ...pan };
        const savedZoom = zoom;
        const timerId = window.setTimeout(() => {
          const mr = moveRightRef.current;
          if (!mr || !mr.active) return;
          mr.isOverview = true;
          setMoveBirdseyeActive(true);
          if (doc.nodes.length > 0) {
            const minX = Math.min(...doc.nodes.map((n) => n.x));
            const maxX = Math.max(...doc.nodes.map((n) => n.x + CARD_W));
            const minY = Math.min(...doc.nodes.map((n) => n.y));
            const maxY = Math.max(...doc.nodes.map((n) => n.y + CARD_H));
            fitBoundsToViewport({ minX, maxX, minY, maxY });
          } else {
            const rect = canvasHostRef.current?.getBoundingClientRect();
            const targetZoom = 0.38;
            if (rect) {
              const cxWorld = (rect.width / 2 - savedPan.x) / savedZoom;
              const cyWorld = (rect.height / 2 - savedPan.y) / savedZoom;
              setZoom(targetZoom);
              setPan({
                x: rect.width / 2 - cxWorld * targetZoom,
                y: rect.height / 2 - cyWorld * targetZoom,
              });
            }
          }
        }, 220);
        moveRightRef.current = {
          active: true,
          clientX: e.clientX,
          clientY: e.clientY,
          savedPan,
          savedZoom,
          isOverview: false,
          timerId,
        };
        return;
      }
    }

    const shouldPan =
      e.button === 1 ||
      (e.button === 0 && (spacePressed || canvasToolMode === 'pan')) ||
      (e.button === 2 && canvasToolMode === 'select');

    if (shouldPan) {
      try {
        canvasHostRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // 忽略无法捕获的合成指针事件
      }
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
        button: e.button,
        moved: false,
      };
      return;
    }

    const shouldMarquee =
      (e.button === 0 && !spacePressed && canvasToolMode === 'select') ||
      (e.button === 2 && canvasToolMode === 'pan');

    if (!shouldMarquee) return;
    e.preventDefault();
    try {
      window.getSelection()?.removeAllRanges();
      canvasHostRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const w = clientToWorld(e.clientX, e.clientY);
    marqueeRef.current = {
      startWx: w.x,
      startWy: w.y,
      additive: e.shiftKey,
      button: e.button,
    };
    setMarqueeBox({
      x0: w.x,
      y0: w.y,
      x1: w.x,
      y1: w.y,
      additive: e.shiftKey,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    // 0. 移动端双指捏合缩放 + 双指中心平移
    if (e.pointerType === 'touch' && activeTouchPointersRef.current.has(e.pointerId)) {
      activeTouchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchPointersRef.current.size === 2 && pinchStateRef.current) {
        const pts = Array.from(activeTouchPointersRef.current.values());
        const rect = canvasHostRef.current?.getBoundingClientRect();
        const curDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const curMidX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
        const curMidY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
        const ps = pinchStateRef.current;
        const nextZoom = Math.max(0.2, Math.min(2.6, ps.initZoom * (curDist / ps.initDist)));
        const worldMidX = (ps.initMidX - ps.initPanX) / ps.initZoom;
        const worldMidY = (ps.initMidY - ps.initPanY) / ps.initZoom;
        setZoom(nextZoom);
        setPan({
          x: curMidX - worldMidX * nextZoom,
          y: curMidY - worldMidY * nextZoom,
        });
        return;
      }
    }

    // 1. 从卡片右侧端口拉出的实时连线
    if (portDragRef.current) {
      const p = portDragRef.current;
      if (!p.moved && Math.hypot(e.clientX - p.startClientX, e.clientY - p.startClientY) > 6) {
        p.moved = true;
      }
      if (p.moved) {
        const w = clientToWorld(e.clientX, e.clientY);
        const hit = detectHitTargetForNode(p.fromNodeId, w.x, w.y, 'connect');
        dropTargetRef.current = hit;
        setDropTarget(hit);
        setWirePreview({
          fromNodeId: p.fromNodeId,
          x1: p.startX,
          y1: p.startY,
          x2: w.x,
          y2: w.y,
        });
      }
      return;
    }

    // 2. 拖动单个或整组已选中的分子卡片
    if (nodeDragRef.current) {
      const d = nodeDragRef.current;
      const dx = (e.clientX - d.startX) / zoom;
      const dy = (e.clientY - d.startY) / zoom;
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6) {
        d.moved = true;
        setDraggingNodeId(d.nodeId);
      }
      if (d.moved) {
        const spEl = document.querySelector<HTMLElement>('[data-scratchpad-dropzone="true"]');
        let overSp = false;
        if (spEl) {
          const sr = spEl.getBoundingClientRect();
          overSp =
            e.clientX >= sr.left &&
            e.clientX <= sr.right &&
            e.clientY >= sr.top &&
            e.clientY <= sr.bottom;
        }
        window.dispatchEvent(
          new CustomEvent('carbene-scratchpad-drag-hover', {
            detail: { active: overSp, count: d.batchOrig.length > 1 ? d.batchOrig.length : 1 },
          })
        );
      }
      if (d.batchOrig.length > 1) {
        moveNodesBatch(
          d.batchOrig.map((item) => ({
            nodeId: item.nodeId,
            x: Math.round(item.x + dx),
            y: Math.round(item.y + dy),
          }))
        );
      } else {
        const nextX = Math.round(d.origX + dx);
        const nextY = Math.round(d.origY + dy);
        moveNode(d.nodeId, nextX, nextY);
        if (d.moved) {
          const hit = detectHitTargetForNode(
            d.nodeId,
            nextX + CARD_W / 2,
            nextY + CARD_H / 2,
            'mix'
          );
          dropTargetRef.current = hit;
          setDropTarget(hit);
        }
      }
      return;
    }

    // 3. 矩形框选实时更新
    if (marqueeRef.current) {
      const w = clientToWorld(e.clientX, e.clientY);
      setMarqueeBox({
        x0: marqueeRef.current.startWx,
        y0: marqueeRef.current.startWy,
        x1: w.x,
        y1: w.y,
        additive: marqueeRef.current.additive,
      });
      return;
    }

    // 4. 画布平移
    if (panDragRef.current) {
      const p = panDragRef.current;
      const expectedMask = p.button === 0 ? 1 : p.button === 1 ? 4 : p.button === 2 ? 2 : 0;
      if (e.pointerType === 'mouse' && expectedMask !== 0 && (e.buttons & expectedMask) === 0) {
        panDragRef.current = null;
        return;
      }
      if (!p.moved && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 4) {
        p.moved = true;
      }
      if (p.moved || canvasToolMode !== 'move') {
        setPan({
          x: p.origX + (e.clientX - p.startX),
          y: p.origY + (e.clientY - p.startY),
        });
      }
      return;
    }

    // 4.5 移动模式：更新左键持续巡航坐标 / 右键鸟瞰落点坐标
    if (moveHoldRef.current.active) {
      moveHoldRef.current.clientX = e.clientX;
      moveHoldRef.current.clientY = e.clientY;
      if (canvasHostRef.current) {
        const oct = computeOctant(e.clientX, e.clientY, canvasHostRef.current.getBoundingClientRect());
        setMoveHoverDir(oct?.dir ?? null);
      }
      return;
    }
    if (moveRightRef.current?.active) {
      moveRightRef.current.clientX = e.clientX;
      moveRightRef.current.clientY = e.clientY;
      return;
    }

    // 5. 移动模式悬停 8 象限方向检测
    if (canvasToolMode === 'move' && canvasHostRef.current) {
      const oct = computeOctant(e.clientX, e.clientY, canvasHostRef.current.getBoundingClientRect());
      setMoveHoverDir(oct?.dir ?? null);
    } else if (moveHoverDir !== null) {
      setMoveHoverDir(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    try {
      if (canvasHostRef.current?.hasPointerCapture(e.pointerId)) {
        canvasHostRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (e.pointerType === 'touch') {
      activeTouchPointersRef.current.delete(e.pointerId);
      if (activeTouchPointersRef.current.size < 2) {
        pinchStateRef.current = null;
      }
    }
    const activeTarget = dropTargetRef.current;
    dropTargetRef.current = null;
    setDropTarget(null);

    if (portDragRef.current) {
      const p = portDragRef.current;
      portDragRef.current = null;
      setWirePreview(null);
      if (!p.moved) {
        // 单击卡片右侧端口：快捷延伸下一步反应
        void spawnReactionStepFromNode(p.fromNodeId);
      } else if (activeTarget?.type === 'edge') {
        void addReactantToEdge(activeTarget.edgeId, p.fromNodeId).then(() => {
          const laid = autoLayoutCanvas();
          fitBoundsToViewport(laid.bounds);
        });
      } else if (activeTarget?.type === 'card') {
        void connectNodesWithReaction(p.fromNodeId, activeTarget.nodeId);
      }
      return;
    }

    if (nodeDragRef.current) {
      const d = nodeDragRef.current;
      nodeDragRef.current = null;
      setDraggingNodeId(null);
      window.dispatchEvent(
        new CustomEvent('carbene-scratchpad-drag-hover', { detail: { active: false, count: 0 } })
      );

      // 如果松手位置落在打开的草稿纸窗口内：将物质卡片复制到草稿纸，并将画布原卡片优雅弹回原位
      if (d.moved) {
        const spEl = document.querySelector<HTMLElement>('[data-scratchpad-dropzone="true"]');
        if (spEl) {
          const sr = spEl.getBoundingClientRect();
          const overSp =
            e.clientX >= sr.left &&
            e.clientX <= sr.right &&
            e.clientY >= sr.top &&
            e.clientY <= sr.bottom;
          if (overSp) {
            if (d.batchOrig.length > 1) {
              moveNodesBatch(d.batchOrig.map((item) => ({ nodeId: item.nodeId, x: item.x, y: item.y })));
            } else {
              moveNode(d.nodeId, d.origX, d.origY);
            }
            const nodeIds =
              d.batchOrig.length > 1 ? d.batchOrig.map((item) => item.nodeId) : [d.nodeId];
            window.dispatchEvent(
              new CustomEvent('carbene-scratchpad-drop-nodes', { detail: { nodeIds } })
            );
            return;
          }
        }
      }

      if (d.moved && activeTarget?.type === 'edge') {
        // 卡片直接拖放到反应箭头上 -> 加入为共反应物 (+) 并自动排版
        void addReactantToEdge(activeTarget.edgeId, d.nodeId).then(() => {
          const laid = autoLayoutCanvas();
          fitBoundsToViewport(laid.bounds);
        });
        return;
      }

      if (d.moved && activeTarget?.type === 'card') {
        const srcNode = nodeMap.get(d.nodeId);
        const dstNode = nodeMap.get(activeTarget.nodeId);
        // 卡片直接拖到另一张卡片上 -> 碰撞触发宇宙沙盒自动推演！
        void deduceSandboxReactionOnCanvas([d.nodeId, activeTarget.nodeId]).then((res) => {
          if (res.matched) {
            setUnmatchedMixPrompt(null);
            window.setTimeout(() => {
              const laid = autoLayoutCanvas();
              fitBoundsToViewport(laid.bounds);
            }, 30);
            if (res.atlasId) {
              setAtlasModalId(res.atlasId);
              setShowAtlasModal(true);
            }
          } else {
            // 未命中内置沙盒规则：把拖动的卡片优雅弹回原位，同时提供一键连线按钮
            moveNode(d.nodeId, d.origX, d.origY);
            if (srcNode && dstNode) {
              setUnmatchedMixPrompt({
                fromId: srcNode.id,
                toId: dstNode.id,
                fromTitle: srcNode.title,
                toTitle: dstNode.title,
                summary: res.safetyWarning || res.summary,
              });
            }
          }
        });
        return;
      }
    }

    if (marqueeRef.current && marqueeBox) {
      const mRef = marqueeRef.current;
      const minX = Math.min(marqueeBox.x0, marqueeBox.x1);
      const maxX = Math.max(marqueeBox.x0, marqueeBox.x1);
      const minY = Math.min(marqueeBox.y0, marqueeBox.y1);
      const maxY = Math.max(marqueeBox.y0, marqueeBox.y1);
      const dragged = maxX - minX > 8 || maxY - minY > 8;
      if (dragged) {
        const hitIds = doc.nodes
          .filter(
            (n) =>
              n.x < maxX &&
              n.x + CARD_W > minX &&
              n.y < maxY &&
              n.y + CARD_H > minY
          )
          .map((n) => n.id);
        setSelectedNodeIds(
          mRef.additive
            ? Array.from(new Set([...selectedNodeIds, ...hitIds]))
            : hitIds
        );
        if (!mRef.additive && hitIds.length === 0) {
          setOpenEdgeId(null);
          setOpenConditionPreset(null);
        }
      } else if (mRef.button === 2) {
        // 拖动模式下短按右键（未拖出框选矩形）仍弹出画布右键菜单
        const w = clientToWorld(e.clientX, e.clientY);
        setCanvasCtxMenu({
          clientX: e.clientX,
          clientY: e.clientY,
          worldX: Math.round(w.x),
          worldY: Math.round(w.y),
          nodeId: null,
          edgeId: null,
        });
      } else if (!mRef.additive) {
        setSelectedNodeIds([]);
        setOpenEdgeId(null);
        setOpenConditionPreset(null);
      }
      marqueeRef.current = null;
      setMarqueeBox(null);
      return;
    }

    if (moveHoldRef.current.active) {
      stopMoveHold();
      return;
    }

    if (moveRightRef.current?.active) {
      const mr = moveRightRef.current;
      moveRightRef.current = null;
      if (mr.timerId !== null) window.clearTimeout(mr.timerId);
      const rect = canvasHostRef.current?.getBoundingClientRect();
      if (mr.isOverview) {
        setMoveBirdseyeActive(false);
        if (rect) {
          const { pan: curPan, zoom: curZoom } = panZoomLatestRef.current;
          const wx = (e.clientX - rect.left - curPan.x) / curZoom;
          const wy = (e.clientY - rect.top - curPan.y) / curZoom;
          setZoom(mr.savedZoom);
          setPan({
            x: Math.round(rect.width / 2 - wx * mr.savedZoom),
            y: Math.round(rect.height / 2 - wy * mr.savedZoom),
          });
        } else {
          setZoom(mr.savedZoom);
          setPan(mr.savedPan);
        }
      } else if (rect) {
        // 右键短按：视窗瞬移居中到点击处
        const { pan: curPan, zoom: curZoom } = panZoomLatestRef.current;
        const wx = (e.clientX - rect.left - curPan.x) / curZoom;
        const wy = (e.clientY - rect.top - curPan.y) / curZoom;
        setPan({
          x: Math.round(rect.width / 2 - wx * curZoom),
          y: Math.round(rect.height / 2 - wy * curZoom),
        });
      }
      return;
    }

    if (panDragRef.current) {
      const p = panDragRef.current;
      panDragRef.current = null;
      if (p.button === 2 && !p.moved) {
        const w = clientToWorld(e.clientX, e.clientY);
        setCanvasCtxMenu({
          clientX: e.clientX,
          clientY: e.clientY,
          worldX: Math.round(w.x),
          worldY: Math.round(w.y),
          nodeId: null,
          edgeId: null,
        });
      } else if (p.button === 0 && !p.moved) {
        setSelectedNodeIds([]);
        setOpenEdgeId(null);
        setOpenConditionPreset(null);
      }
      return;
    }
  };

  const handleQuickOpenFile = async () => {
    await useWorkspaceStore.getState().openLocalChemFileFromDialog();
  };

  const reactionDetailPanelEl = sandboxReportOpen && reactionPortalEl ? createPortal(
    <ReactionDetailFrame
      headerContent={
        <div className="min-w-0 flex items-center gap-1.5">
          <FlaskConical className="w-3.5 h-3.5 cb-text-accent shrink-0" />
          <span className="font-semibold text-[var(--cb-ink)] truncate">
            {lastSandboxReport ? effectiveReportTitle : '反应详情'}
          </span>
        </div>
      }
      headerActions={
        lastSandboxReport && activeReportEdge ? (
          <div className="flex items-center gap-1 shrink-0">
            {doc.edges.length > 1 && (() => {
              const edgeIdx = Math.max(0, doc.edges.findIndex((e) => e.id === activeReportEdge.id));
              return (
                <div className="inline-flex items-center gap-0.5 mr-0.5 border border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] text-[10px] font-mono">
                  <button
                    type="button"
                    onClick={() => {
                      const prev = doc.edges[(edgeIdx - 1 + doc.edges.length) % doc.edges.length];
                      if (prev) setOpenEdgeId(prev.id);
                    }}
                    className="px-1 py-0.5 hover:bg-[var(--cb-surface)] text-[var(--cb-ink)]"
                    title="上一条反应"
                  >
                    ‹
                  </button>
                  <span className="px-1 text-[var(--cb-ink-muted)]">
                    {edgeIdx + 1}/{doc.edges.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = doc.edges[(edgeIdx + 1) % doc.edges.length];
                      if (next) setOpenEdgeId(next.id);
                    }}
                    className="px-1 py-0.5 hover:bg-[var(--cb-surface)] text-[var(--cb-ink)]"
                    title="下一条反应"
                  >
                    ›
                  </button>
                </div>
              );
            })()}
            <button
              type="button"
              onClick={() => (isEditingReport ? setIsEditingReport(false) : handleStartEditReport())}
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] border transition-colors ${
                isEditingReport
                  ? 'cb-block-active font-semibold'
                  : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
              title="手动编辑反应标题、条件、说明与机理笔记"
            >
              <Edit3 className="w-3 h-3" />
              编辑
            </button>
          </div>
        ) : null
      }
      headerSubBar={
        lastSandboxReport ? (
          <div className="px-2.5 py-1.5 space-y-1.5 bg-[var(--cb-surface)]">
            {activeReportEdge?.user_edited && (
              <div className="rounded px-2 py-1 cb-tone-warn border flex items-center justify-between gap-2 text-[calc(0.625rem*var(--cb-text-scale))]">
                <CbDotText text="已编辑 · 含人工修改，请注意核验" className="font-semibold" />
                <button
                  type="button"
                  onClick={() => {
                    resetEdgeDetailEdits(activeReportEdge.id);
                    setIsEditingReport(false);
                  }}
                  className="shrink-0 px-1.5 py-0.5 rounded cb-btn-warn-soft border text-[calc(0.5625rem*var(--cb-text-scale))]"
                >
                  恢复自动
                </button>
              </div>
            )}

            {/* 独立结构化反应方程式条：始终展示反应物 → 产物，绝不被 reagents_text 吞掉 */}
            {(() => {
              const rEntries: Array<{ id?: string; label: string; coeff?: number }> = activeReportEdge
                ? activeReportEdge.reactants.map((r) => {
                    const n = doc.nodes.find((x) => x.id === r.node_id);
                    return {
                      id: r.node_id,
                      label: stripFormulaSuffixFromTitle(n?.title || r.node_id),
                      coeff: r.coeff,
                    };
                  })
                : (lastSandboxReport.stage1ReactantIds ?? []).map((rid) => {
                    const n = doc.nodes.find((x) => x.id === rid);
                    return {
                      id: rid,
                      label: stripFormulaSuffixFromTitle(n?.title || rid),
                    };
                  });
              const pEntries: Array<{ id?: string; label: string; coeff?: number }> =
                activeReportEdge && activeReportEdge.products.length > 0
                  ? activeReportEdge.products.map((p) => {
                      const n = doc.nodes.find((x) => x.id === p.node_id);
                      return {
                        id: p.node_id,
                        label: stripFormulaSuffixFromTitle(n?.title || p.node_id),
                        coeff: p.coeff,
                      };
                    })
                  : (lastSandboxReport.stage1Products ?? []).map((p) => {
                      const wn = p.writtenNodeId
                        ? doc.nodes.find((x) => x.id === p.writtenNodeId)
                        : undefined;
                      return {
                        id: wn?.id,
                        label: stripFormulaSuffixFromTitle(wn?.title || p.title),
                      };
                    });
              if (rEntries.length === 0 && pEntries.length === 0) return null;
              return (
                <div className="flex flex-wrap items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] px-2 py-1 rounded bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)]">
                  {rEntries.length > 0 ? (
                    rEntries.map((r, i) => (
                      <React.Fragment key={`${r.id ?? r.label}-${i}`}>
                        {i > 0 && <span className="text-[var(--cb-ink-muted)] font-mono">+</span>}
                        <button
                          type="button"
                          onClick={() => r.id && selectNode(r.id)}
                          disabled={!r.id}
                          className="px-1.5 py-0.5 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] text-[var(--cb-ink)] hover:cb-border-accent-soft font-medium truncate max-w-[140px] disabled:cursor-default"
                          title={r.id ? `点击定位画布中的「${r.label}」` : r.label}
                        >
                          {r.coeff && r.coeff !== 1 ? (
                            <span className="font-mono cb-text-accent mr-0.5">{r.coeff}</span>
                          ) : null}
                          {r.label}
                        </button>
                      </React.Fragment>
                    ))
                  ) : (
                    <span className="text-[var(--cb-ink-muted)]">未指定反应物</span>
                  )}
                  <ArrowRight className="w-3 h-3 cb-text-accent shrink-0 mx-0.5" />
                  {pEntries.length > 0 ? (
                    pEntries.map((p, i) => (
                      <React.Fragment key={`${p.id ?? p.label}-${i}`}>
                        {i > 0 && <span className="text-[var(--cb-ink-muted)] font-mono">+</span>}
                        <button
                          type="button"
                          onClick={() => p.id && selectNode(p.id)}
                          disabled={!p.id}
                          className="px-1.5 py-0.5 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] text-[var(--cb-ink)] hover:cb-border-accent-soft font-medium truncate max-w-[140px] disabled:cursor-default"
                          title={p.id ? `点击定位画布中的「${p.label}」` : p.label}
                        >
                          {p.coeff && p.coeff !== 1 ? (
                            <span className="font-mono cb-text-success mr-0.5">{p.coeff}</span>
                          ) : null}
                          {p.label}
                        </button>
                      </React.Fragment>
                    ))
                  ) : (
                    <span className="text-[var(--cb-ink-muted)]">待写入产物</span>
                  )}
                </div>
              );
            })()}

            {/* 独立物理条件条：试剂/触发 · 溶剂中文名 · 用户单位温度/压力 · 光照 */}
            {(() => {
              const usedCond = lastSandboxReport.conditionsUsed ?? sandboxConditions;
              const parts: string[] = [];
              const extraReagent = activeReportEdge?.reagents_text?.trim();
              if (extraReagent && extraReagent !== effectiveReportTitle) {
                parts.push(extraReagent);
              }
              parts.push(formatSolventLabelZh(usedCond.solvent, effectiveReportTitle));
              parts.push(formatTempDisplay(usedCond.tempK, tempUnit));
              parts.push(formatPressureDisplay(usedCond.pressureBar ?? 1.0, pressureUnit));
              if (usedCond.wavelengthNm) {
                parts.push(`hν ${usedCond.wavelengthNm} nm`);
              }
              return (
                <div className="flex flex-wrap items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] font-mono leading-snug">
                  <span className="font-sans font-semibold text-[var(--cb-ink)] mr-1">条件：</span>
                  {parts.map((part, partIdx) => (
                    <CbChip key={`${part}-${partIdx}`}>{part}</CbChip>
                  ))}
                </div>
              );
            })()}

            {/* 简洁/完整（最左侧高对比 L3 分段开关）+ 二级操作按钮 */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
              <div
                className="cb-seg-group text-[calc(0.625rem*var(--cb-text-scale))]"
                role="group"
                aria-label="报告详略模式"
              >
                <button
                  type="button"
                  onClick={() => setReportViewMode('simple')}
                  className={`px-2 py-0.5 ${
                    reportViewMode === 'simple' ? 'cb-seg-active' : 'cb-seg-item'
                  }`}
                  title="简洁模式：聚焦结论、主产物、ΔG/ΔG‡、机理步骤与关键警示"
                >
                  简洁
                </button>
                <button
                  type="button"
                  onClick={() => setReportViewMode('audit')}
                  className={`px-2 py-0.5 ${
                    reportViewMode === 'audit' ? 'cb-seg-active' : 'cb-seg-item'
                  }`}
                  title="完整模式：展开多引擎核算审计、竞争路径与来源说明"
                >
                  完整
                </button>
              </div>
              <div className="flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))]">
                <button
                  type="button"
                  onClick={handleExportReactionNote}
                  className="cb-btn-crisp inline-flex items-center gap-0.5 px-2 py-0.5"
                  title="将当前反应详情导出为 Markdown 笔记 (.md)"
                >
                  <BookOpen className="w-3 h-3" />
                  笔记
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const macroIds = activeReportEdge
                      ? [
                          ...activeReportEdge.reactants.map((r) => r.node_id),
                          ...(activeReportEdge.catalysts ?? []).map((c) => c.node_id),
                        ]
                      : lastSandboxReport.stage1ReactantIds ?? [];
                    setShowMacroLabModal(true, macroIds.length > 0 ? macroIds : null);
                  }}
                  className="cb-btn-crisp inline-flex items-center gap-0.5 px-2 py-0.5 font-medium"
                  title="带入当前反应的反应物与催化剂进入宏观实验模拟器"
                >
                  <FlaskConical className="w-3 h-3 shrink-0 cb-text-success" />
                  宏观实验
                </button>
              </div>
            </div>
          </div>
        ) : null
      }
      bodyClassName="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 text-xs text-[var(--cb-ink)]"
    >
      {!lastSandboxReport ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-3 px-4 text-[var(--cb-ink-muted)]">
          <FlaskConical className="w-8 h-8 cb-text-accent opacity-70" />
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[var(--cb-ink)]">暂无打开的反应详情</div>
            <div className="text-[calc(0.6875rem*var(--cb-text-scale))] leading-relaxed">
              在画布中点击任意反应箭头上的「详情」，或框选反应物后点击「推演反应」，报告将在此处展开。
            </div>
          </div>
          {doc.edges.length > 0 && (
            <button
              type="button"
              onClick={() => setOpenEdgeId(doc.edges[0].id)}
              className="cb-btn-primary px-3 py-1.5 text-xs font-semibold"
            >
              查看当前第一条反应
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 内联手动编辑表单（适用于自动推演与顺序连接） */}
          {isEditingReport && activeReportEdge && (
            <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] p-2.5 space-y-2 text-[calc(0.6875rem*var(--cb-text-scale))]">
              <div className="space-y-1">
                <label className="text-[var(--cb-ink-muted)] block">反应标题</label>
                <input
                  type="text"
                  value={editReportTitle}
                  onChange={(e) => setEditReportTitle(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] text-[var(--cb-ink)]"
                  placeholder="输入自定义反应名称…"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[var(--cb-ink-muted)] block">反应试剂 / 触发条件</label>
                <input
                  type="text"
                  value={editReportReagents}
                  onChange={(e) => setEditReportReagents(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] text-[var(--cb-ink)] font-mono"
                  placeholder="例如：点燃 / 浓酸催化"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[var(--cb-ink-muted)] block">反应说明 / 结论</label>
                <textarea
                  rows={2}
                  value={editReportSummary}
                  onChange={(e) => setEditReportSummary(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] text-[var(--cb-ink)] resize-y"
                  placeholder="记录实验现象、副产物或判断依据…"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[var(--cb-ink-muted)] block">反应机理笔记（选填）</label>
                <textarea
                  rows={3}
                  value={editReportMechNote}
                  onChange={(e) => setEditReportMechNote(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] text-[var(--cb-ink)] resize-y"
                  placeholder="补充决速步、过渡态、电子流向或文献备注…"
                />
              </div>
              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setIsEditingReport(false)}
                  className="cb-btn-secondary px-2.5 py-1 rounded"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateEdgeDetailNote(activeReportEdge.id, {
                      custom_title: editReportTitle,
                      reagents_text: editReportReagents,
                      custom_summary: editReportSummary,
                      custom_mechanism_note: editReportMechNote,
                    });
                    setIsEditingReport(false);
                  }}
                  className="cb-btn-primary px-2.5 py-1 rounded font-semibold"
                >
                  保存编辑
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2.5">
              {/* 顶部状态条：简洁模式仅展示面向化学的确定度；工程溯源层级与轨名仅在完整模式显示 */}
              {(lastSandboxReport.confidenceTier ||
                (reportViewMode === 'audit' && (lastSandboxReport.stage2Report?.participatingTracks?.length ?? 0) > 0)) && (
                <div className="flex flex-wrap items-center gap-1.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                  {(() => {
                    const s2 = lastSandboxReport.stage2Report;
                    const s2HasRealCalc = Boolean(
                      s2 &&
                        s2.deltaGKjMol !== null &&
                        s2.deltaGKjMol !== undefined &&
                        s2.deltaGSource &&
                        !/L1-BDE|规则/i.test(s2.deltaGSource)
                    );
                    const s1Dg = lastSandboxReport.stage1DeltaGKjMol;
                    const hasThermoDivergence = Boolean(
                      s2HasRealCalc &&
                        s2?.deltaGKjMol != null &&
                        s1Dg != null &&
                        ((s2.deltaGKjMol > 2 && s1Dg < -10) || Math.abs(s2.deltaGKjMol - s1Dg) > 35)
                    );
                    const isDeterministicBlock = Boolean(
                      lastSandboxReport.solventConflict || lastSandboxReport.stage1Blocked
                    );
                    const fellBackToL1Est = Boolean(
                      s2 &&
                        s2.deltaGSource === 'L1-BDE-Est' &&
                        s2.details?.some((d) => d.includes('回退至 L1 估算'))
                    );
                    const effectiveTier = isDeterministicBlock
                      ? 'blocked'
                      : hasThermoDivergence && lastSandboxReport.confidenceTier === 'high'
                        ? 'competing'
                        : fellBackToL1Est && lastSandboxReport.confidenceTier === 'high'
                          ? 'competing'
                          : lastSandboxReport.confidenceTier;
                    const provenanceTier = isDeterministicBlock
                      ? { label: 'L1 严格物理/守恒引擎', cls: 'cb-tone-danger border' }
                      : s2?.deltaGSource === 'GFN2-xTB' || activeReportThermo?.source === 'GFN2-xTB'
                        ? { label: 'L2 量子/实测基线', cls: 'cb-tone-success border' }
                        : fellBackToL1Est
                          ? { label: 'L1 键能估算（xTB 回退）', cls: 'cb-tone-warn border' }
                          : lastSandboxReport.confidenceTier === 'high' ||
                              s2?.deltaGSource === 'Inorganic-GEM' ||
                              s2?.deltaGSource === 'pKa-Eq'
                            ? { label: 'L1 严格物理/守恒引擎', cls: 'cb-tone-accent border' }
                            : s2 && (s2.participatingTracks?.length ?? 0) > 0
                              ? { label: 'L3 端侧轻模型估算', cls: 'cb-tone-warn border' }
                              : { label: 'OOD 超出适用域/已拦截', cls: 'bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]' };
                    return (
                      <>
                        {effectiveTier && (
                          <span
                            title={
                              hasThermoDivergence
                                ? `经验 ΔG° ≈ ${s1Dg} kJ/mol 与 ${s2?.deltaGSource} 计算值 ${s2?.deltaGKjMol} kJ/mol 存在显著分歧，已自动降级确定度`
                                : fellBackToL1Est
                                  ? 'GFN2-xTB 未完成并回退至 L1 键能估算，确定度已同步降级'
                                  : undefined
                            }
                            className={`px-2 py-0.5 rounded-full font-semibold border ${
                              effectiveTier === 'blocked'
                                ? 'cb-tone-danger'
                                : effectiveTier === 'high'
                                  ? 'cb-tone-success'
                                  : effectiveTier === 'competing'
                                    ? 'cb-tone-warn'
                                    : 'bg-[var(--cb-surface-alt)] border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]'
                            }`}
                          >
                            {effectiveTier === 'blocked'
                              ? '确定性拦截'
                              : hasThermoDivergence
                                ? <CbDotText text="方法分歧 · 谨慎参考" />
                                : fellBackToL1Est
                                  ? <CbDotText text="中确定度 · 估算" />
                                  : effectiveTier === 'high'
                                    ? '高确定度'
                                    : effectiveTier === 'competing'
                                      ? '多路径竞争'
                                      : <CbDotText text="低确定度 · 建议复核" />}
                          </span>
                        )}
                        {reportViewMode === 'audit' && (
                          <span className={`px-2 py-0.5 rounded-full font-medium ${provenanceTier.cls}`}>
                            {provenanceTier.label}
                          </span>
                        )}
                      </>
                    );
                  })()}
                  {reportViewMode === 'audit' &&
                    lastSandboxReport.stage2Report?.participatingTracks?.map((trackName) => (
                      <span
                        key={trackName}
                        className="px-1.5 py-0.5 rounded-full bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]"
                      >
                        {trackName}
                      </span>
                    ))}
                </div>
              )}

              {/* 反应说明：始终使用 effectiveReportSummary（保留人工编辑结果） */}
              {reportViewMode === 'audit' ? (
                <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] px-2.5 py-2 space-y-1.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-[var(--cb-ink)]">
                    反应结论与机理说明
                  </div>
                  <div className="text-[var(--cb-ink)] leading-relaxed">{effectiveReportSummary}</div>
                  {lastSandboxReport.stoichNotice && (
                    <div className="rounded cb-tone-accent border px-2 py-1 text-[calc(0.625rem*var(--cb-text-scale))] leading-relaxed">
                      {lastSandboxReport.stoichNotice}
                    </div>
                  )}
                </div>
              ) : (
                (() => {
                  const stripNestedDeltaG = (input: string): string => {
                    let out = '';
                    let i = 0;
                    while (i < input.length) {
                      const ch = input[i];
                      if (ch === '（' || ch === '(') {
                        let depth = 0;
                        let j = i;
                        while (j < input.length) {
                          if (input[j] === '（' || input[j] === '(') depth++;
                          else if (input[j] === '）' || input[j] === ')') {
                            depth--;
                            if (depth === 0) break;
                          }
                          j++;
                        }
                        if (depth === 0 && j < input.length) {
                          const seg = input.slice(i, j + 1);
                          if (/ΔG/.test(seg)) {
                            i = j + 1;
                            continue;
                          }
                        }
                      }
                      out += ch;
                      i++;
                    }
                    return out;
                  };
                  const cleanSimpleSummary = stripNestedDeltaG(
                    effectiveReportSummary.replace(
                      /（提示：未指定分子比例，已默认按足量（自动配平）推演）$/g,
                      ''
                    )
                  )
                    .replace(/。\s*$/g, '。')
                    .trim();
                  if (!cleanSimpleSummary) return null;
                  return (
                    <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] leading-relaxed">
                      {cleanSimpleSummary}
                    </div>
                  );
                })()
              )}

              {lastSandboxReport.isStale && (
                <div className="flex items-center justify-between gap-2 rounded-lg cb-tone-warn border px-2.5 py-1.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                  <span>反应条件或计量比已变更，当前报告已过期</span>
                  <button
                    type="button"
                    onClick={() => {
                      const ids =
                        selectedNodeIds.length > 0
                          ? selectedNodeIds
                          : lastSandboxReport.stage1ReactantIds ?? [];
                      if (ids.length > 0) void deduceSandboxReactionOnCanvas(ids);
                    }}
                    className="shrink-0 px-2 py-0.5 rounded cb-btn-warn-soft border font-medium"
                  >
                    立即重算
                  </button>
                </div>
              )}

              {lastSandboxReport.writeError && (
                <div className="rounded-lg cb-tone-danger border px-2.5 py-1.5 text-[calc(0.625rem*var(--cb-text-scale))] leading-relaxed">
                  {lastSandboxReport.writeError}
                </div>
              )}

              {lastSandboxReport.safetyWarning && (
                <div
                  id="cb-reaction-safety-warning"
                  className="cb-keep-border rounded-lg cb-tone-danger border px-3 py-2 text-[calc(0.6875rem*var(--cb-text-scale))] leading-relaxed flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-bold cb-text-danger text-[calc(0.6875rem*var(--cb-text-scale))] inline-flex items-center gap-1">
                      <svg
                        width="12"
                        height="11"
                        viewBox="0 0 12 11"
                        shapeRendering="geometricPrecision"
                        className="block shrink-0"
                        aria-hidden="true"
                      >
                        <polygon
                          points="6,0.8 11.4,10.2 0.6,10.2"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.25"
                          strokeLinejoin="round"
                        />
                        <line x1="6" y1="4.1" x2="6" y2="7.2" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
                        <circle cx="6" cy="8.75" r="0.7" fill="currentColor" />
                      </svg>
                      <span>{nameDisplayLocale === 'en' ? 'High-Hazard Reaction Warning' : '高危反应安全提醒'}</span>
                    </div>
                    <div>{lastSandboxReport.safetyWarning}</div>
                  </div>
                  {lastSandboxReport.solventConflict && activeReportEdge && (
                    <button
                      type="button"
                      onClick={() => {
                        void switchEdgeToRecommendedOrNeatSolvent(activeReportEdge.id).then(() => {
                          setOpenEdgeId(null);
                        });
                      }}
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded cb-btn-accent-soft border text-[calc(0.625rem*var(--cb-text-scale))] font-semibold whitespace-nowrap"
                      title="有推荐安全溶剂时一键换用推荐溶剂；无推荐溶剂时自动改为无溶剂（Neat）并原地重算"
                    >
                      <Droplets className="w-3 h-3" />
                      使用推荐溶剂
                    </button>
                  )}
                </div>
              )}

              {/* 统一热力学与动力学摘要条 + 可折叠自由能剖面/平衡曲线（不再抢占首屏，也不在机理页签重复占位） */}
              {(() => {
                const s2 = lastSandboxReport.stage2Report;
                const usedCond = lastSandboxReport.conditionsUsed ?? sandboxConditions;
                const liveDg =
                  activeReportThermo && activeReportThermo.deltaGKjMol !== null
                    ? activeReportThermo.deltaGKjMol
                    : null;
                const s2HasValidProduct = Boolean(
                  s2 && (s2.aiTopSmiles || (lastSandboxReport.stage1Products?.length ?? 0) > 0)
                );
                const s2Dg =
                  s2 && typeof s2.deltaGKjMol === 'number' && Number.isFinite(s2.deltaGKjMol)
                    ? s2.deltaGKjMol
                    : null;
                const s1Dg =
                  typeof lastSandboxReport.stage1DeltaGKjMol === 'number' &&
                  Number.isFinite(lastSandboxReport.stage1DeltaGKjMol)
                    ? lastSandboxReport.stage1DeltaGKjMol
                    : null;
                const hasSignDivergence = Boolean(s2Dg !== null && s1Dg !== null && s2Dg > 2 && s1Dg < -10);
                const primaryDg = liveDg ?? (hasSignDivergence ? s1Dg : s2Dg) ?? s1Dg;
                const primaryDgSource =
                  liveDg !== null
                    ? activeReportThermo?.source
                    : !hasSignDivergence && s2Dg !== null
                      ? s2?.deltaGSource
                      : '经验估算';
                const realBarrier = s2?.deltaGDaggerKjMol ?? null;
                const estBarrier = lastSandboxReport.deltaGDaggerKjMol ?? null;
                const hasAnyDg = primaryDg !== null;
                const hasThermoDivergence = Boolean(
                  s2Dg !== null &&
                    s1Dg !== null &&
                    ((s2Dg > 2 && s1Dg < -10) || Math.abs(s2Dg - s1Dg) > 35)
                );
                const compactKin = lastSandboxReport.kineticsSummary
                  ? lastSandboxReport.kineticsSummary.replace(/^一阶段经验估算\s*·\s*/, '')
                  : null;
                const phaseWarnings = evaluateThermalPhaseBoundaries({
                  tempK: usedCond.tempK ?? 298.15,
                  pressureBar: usedCond.pressureBar ?? 1.0,
                  solvent: usedCond.solvent ?? 'neat',
                  species: (lastSandboxReport.stage1ReactantIds ?? [])
                    .map((id) => doc.nodes.find((n) => n.id === id))
                    .filter((n): n is CanvasNode => Boolean(n))
                    .map((n) => ({ title: n.title, formula: computeSummary(n.graph).formula })),
                });
                const topCandBarrier = s2?.aiCandidates?.find(
                  (c) => !c.atomMismatchWarning && typeof c.deltaGDaggerKjMol === 'number' && Number.isFinite(c.deltaGDaggerKjMol)
                )?.deltaGDaggerKjMol;
                const explicitBarrier = realBarrier ?? topCandBarrier ?? estBarrier ?? null;
                const hasExplicitBarrier = explicitBarrier !== null;
                const profileDg = s2HasValidProduct || liveDg !== null || s1Dg !== null ? primaryDg : null;
                const rawBarrier =
                  explicitBarrier ??
                  (profileDg !== null ? Math.round(Math.max(45, Math.min(185, 68 + 0.25 * profileDg)) * 10) / 10 : null);
                const canDrawProfile = rawBarrier !== null || profileDg !== null;

                if (
                  !activeReportEdge &&
                  !hasAnyDg &&
                  !compactKin &&
                  !lastSandboxReport.isStage2Running &&
                  !s2 &&
                  phaseWarnings.length === 0
                ) {
                  return null;
                }

                return (
                  <div className="space-y-1.5">
                    <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] px-2.5 py-2 space-y-1.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-[var(--cb-ink)]">热力学与动力学</span>
                          <CbDotText
                            text={`${formatTempDisplay(usedCond.tempK, tempUnit)} · ${formatSolventLabelZh(usedCond.solvent, effectiveReportTitle)}`}
                            className="text-[var(--cb-ink-muted)] font-mono"
                          />
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {canDrawProfile && (
                            <button
                              type="button"
                              onClick={() => setShowEnergyProfile((v) => !v)}
                              className="cb-btn-secondary inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-medium"
                              title="展开或收起反应自由能剖面图与平衡转化率曲线"
                            >
                              {showEnergyProfile ? '收起曲线' : '能垒曲线'}
                              {showEnergyProfile ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                          )}
                          {(primaryDg !== null || estBarrier !== null || realBarrier !== null) && (
                            <button
                              type="button"
                              onClick={() => setShowKineticsOde((v) => !v)}
                              className={`border inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-medium ${
                                showKineticsOde ? 'cb-block-active' : 'cb-btn-secondary'
                              }`}
                              title="展开或收起纯 Rust 刚性动力学 ODE 浓度曲线与温度×时间选择性图谱"
                            >
                              动力学 ODE
                            </button>
                          )}
                          {(() => {
                            const rIds = activeReportEdge?.reactants ?? lastSandboxReport.stage1ReactantIds ?? [];
                            if (rIds.length < 2) return null;
                            return (
                              <button
                                type="button"
                                onClick={() => setShowFmoDiagram((v) => !v)}
                                className={`border inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-medium ${
                                  showFmoDiagram ? 'cb-block-active' : 'cb-btn-secondary'
                                }`}
                                title="展开或收起纯 Rust 双分子前线轨道 (FMO) 相互作用能级图"
                              >
                                前线轨道 FMO
                              </button>
                            );
                          })()}
                          {activeReportEdge && (
                            <button
                              type="button"
                              disabled={activeReportThermo?.loading}
                              onClick={() =>
                                void computeEdgeThermodynamics(
                                  activeReportEdge.id,
                                  usedCond.tempK,
                                  usedCond.solvent,
                                  usedCond.pressureBar ?? 1.0
                                )
                              }
                              className="cb-btn-accent-soft border inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium disabled:opacity-50"
                            >
                              <Zap className="w-3 h-3" />
                              {activeReportThermo?.loading ? '计算中…' : hasAnyDg ? '重算 ΔG' : '计算 ΔG'}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeReportThermo?.loading ? (
                          <span className="inline-flex items-center gap-1 cb-text-accent">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            正在实时核算 ΔG…
                          </span>
                        ) : s2?.missingThermoData && primaryDg === null ? (
                          <span className="px-2 py-0.5 rounded-full cb-tone-warn border font-mono">
                            {s2.missingThermoSpecies && s2.missingThermoSpecies.length > 0
                              ? `ΔG 未知（缺 ${s2.missingThermoSpecies.join('、')} 基线）`
                              : 'ΔG 未知（缺失基线）'}
                          </span>
                        ) : primaryDg !== null ? (
                          <>
                            <span
                              className={`px-2 py-0.5 rounded-full font-mono border ${
                                hasThermoDivergence ? 'cb-tone-warn' : 'cb-tone-success'
                              }`}
                            >
                              ΔG ≈ {primaryDg > 0 ? '+' : ''}
                              {primaryDg} kJ/mol
                            </span>
                            {primaryDgSource && reportViewMode === 'audit' ? <CbChip>{primaryDgSource}</CbChip> : null}
                          </>
                        ) : null}

                        {realBarrier !== null ? (
                          <>
                            <span
                              title={s2?.kineticVerdict || 'GFN2-xTB --path 过渡态实算活化自由能垒'}
                              className="px-2 py-0.5 rounded-full cb-tone-accent border font-mono"
                            >
                              ΔG‡ ≈ {realBarrier} kJ/mol
                            </span>
                            {reportViewMode === 'audit' ? <CbChip>GFN2-xTB</CbChip> : null}
                          </>
                        ) : estBarrier !== null ? (
                          <>
                            <span className="px-2 py-0.5 rounded-full cb-tone-kinetics border font-mono">
                              ΔG‡ ≈ {estBarrier}
                              {typeof lastSandboxReport.sigmaKjMol === 'number' && lastSandboxReport.sigmaKjMol > 0
                                ? ` ± ${lastSandboxReport.sigmaKjMol}`
                                : ''}{' '}
                              kJ/mol
                            </span>
                            {lastSandboxReport.halfLifeLabel
                              ? lastSandboxReport.halfLifeLabel
                                  .split('·')
                                  .map((part) => part.trim())
                                  .filter(Boolean)
                                  .map((part, partIdx) => (
                                    <span
                                      key={`half-life-chip-${partIdx}`}
                                      className="cb-keep-border px-1.5 py-0.5 rounded border cb-border-kinetics-soft font-mono text-[var(--cb-ink-muted)]"
                                    >
                                      {part}
                                    </span>
                                  ))
                              : null}
                          </>
                        ) : null}
                      </div>

                      {(lastSandboxReport.selectivityRangeLabel || lastSandboxReport.lowConfidenceAbstain) && (
                        <div
                          className={`rounded px-2 py-1 text-[calc(0.625rem*var(--cb-text-scale))] leading-relaxed border ${
                            lastSandboxReport.lowConfidenceAbstain ? 'cb-tone-warn' : 'cb-tone-accent'
                          }`}
                        >
                          {lastSandboxReport.selectivityRangeLabel && (
                            <div className="font-mono">{lastSandboxReport.selectivityRangeLabel}</div>
                          )}
                          {lastSandboxReport.lowConfidenceAbstain && (
                            <div>
                              {lastSandboxReport.refinementReason ||
                                '竞争路径能垒差落在 2σ 不确定区间内，不强行单点排序；建议显式触发外部 DFT（ORCA/PySCF）或实验复核。'}
                            </div>
                          )}
                        </div>
                      )}

                      {showEnergyProfile && canDrawProfile && (() => {
                        const dg = profileDg ?? 0;
                        const baseBarrier = rawBarrier ?? 65;
                        const barrier =
                          dg > 0 && baseBarrier < dg
                            ? Math.round((dg + Math.max(4, Math.min(18, baseBarrier))) * 10) / 10
                            : baseBarrier;
                        const yR = 34;
                        const yTS = Math.max(8, Math.min(24, yR - Math.min(24, barrier * 0.22)));
                        const yP =
                          dg < 0
                            ? Math.min(54, yR + Math.min(20, Math.max(4, Math.abs(dg) * 0.16)))
                            : dg > 0
                              ? Math.max(yTS + 5, yR - Math.min(18, Math.max(3, dg * 0.16)))
                              : yR;
                        const reactantFormulas = (lastSandboxReport.stage1ReactantIds ?? [])
                          .map((id) => doc.nodes.find((n) => n.id === id))
                          .filter((n): n is CanvasNode => Boolean(n))
                          .map((n) => computeSummary(n.graph).formula);
                        const productFormulas = (lastSandboxReport.stage1Products ?? []).map((p) =>
                          computeSummary(p.graph).formula
                        );
                        const eqSummary = evaluateContinuousEquilibrium({
                          deltaGKjMol: dg,
                          tempK: usedCond.tempK ?? 298.15,
                          pressureBar: usedCond.pressureBar ?? 1.0,
                          reactantFormulas,
                          productFormulas,
                          titleHint: effectiveReportTitle,
                        });
                        return (
                          <div className="pt-1.5 border-t border-[color:var(--cb-border)] space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--cb-ink-muted)]">反应坐标能垒剖面</span>
                              <button
                                type="button"
                                onClick={() => setShowThermoCurve((v) => !v)}
                                className="cb-btn-accent-soft border px-1.5 py-0.5 rounded font-medium"
                              >
                                {showThermoCurve ? '隐藏平衡曲线' : '平衡曲线'}
                              </button>
                            </div>
                            <svg viewBox="0 0 280 64" className="w-full h-16 overflow-visible" role="img" aria-label="反应自由能剖面图">
                              <line x1="16" y1={yR} x2="264" y2={yR} stroke="var(--cb-ink-muted)" strokeOpacity="0.32" strokeDasharray="3 3" />
                              <path
                                d={`M 20 ${yR} C 68 ${yR}, 96 ${yTS}, 140 ${yTS} C 184 ${yTS}, 212 ${yP}, 260 ${yP}`}
                                fill="none"
                                stroke="var(--cb-sem-kinetics)"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                              />
                              <line x1="140" y1={yTS} x2="140" y2={yR} stroke="var(--cb-sem-kinetics)" strokeWidth="1" strokeDasharray="2 2" />
                              <circle cx="24" cy={yR} r="3" fill="var(--cb-accent)" />
                              <circle cx="140" cy={yTS} r="3.2" fill="var(--cb-sem-kinetics)" />
                              <circle cx="256" cy={yP} r="3" fill={dg <= 0 ? 'var(--cb-sem-thermo)' : 'var(--cb-sem-danger)'} />
                              <text x="20" y={Math.min(60, yR + 13)} fontSize="9" fill="var(--cb-ink-muted)">R</text>
                              <text x="140" y={Math.max(8, yTS - 4)} textAnchor="middle" fontSize="9" fontWeight="600" fill="var(--cb-sem-kinetics)">
                                {hasExplicitBarrier ? `TS‡ (${barrier})` : 'TS‡ (未评估)'}
                              </text>
                              <text x="256" y={yP >= 48 ? yP - 6 : Math.min(60, yP + 13)} textAnchor="end" fontSize="9" fill="var(--cb-ink)">
                                P{profileDg !== null ? ` (ΔG ${profileDg > 0 ? '+' : ''}${profileDg})` : ''}
                              </text>
                            </svg>
                            {showThermoCurve && (() => {
                              const pts = eqSummary.curvePoints;
                              const minT = pts[0]?.tempK ?? 250;
                              const maxT = pts[pts.length - 1]?.tempK ?? 900;
                              const tSpan = Math.max(1, maxT - minT);
                              const dgs = pts.map((p) => p.deltaGKj);
                              const minG = Math.min(-20, ...dgs);
                              const maxG = Math.max(20, ...dgs);
                              const gSpan = Math.max(10, maxG - minG);
                              const xOf = (t: number) => 22 + ((t - minT) / tSpan) * 236;
                              const yConv = (c: number) => 66 - (c / 100) * 52;
                              const yDg = (g: number) => 66 - ((g - minG) / gSpan) * 52;
                              const convPath = pts
                                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.tempK).toFixed(1)} ${yConv(p.conversionPct).toFixed(1)}`)
                                .join(' ');
                              const dgPath = pts
                                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.tempK).toFixed(1)} ${yDg(p.deltaGKj).toFixed(1)}`)
                                .join(' ');
                              const curX = xOf(Math.max(minT, Math.min(maxT, eqSummary.tempK)));
                              const isVirtuallyIrreversible = eqSummary.conversionPct >= 99.9 && dg < -40;
                              return (
                                <div className="pt-1.5 border-t border-[color:var(--cb-border)] space-y-1">
                                  <div className="font-semibold cb-text-accent">{eqSummary.systemLabelZh}</div>
                                  <div className="flex items-center gap-2 flex-wrap font-mono text-[var(--cb-ink)]">
                                    <span>K = {eqSummary.kFormatted}</span>
                                    <span className="cb-sep-box" aria-hidden="true" />
                                    {isVirtuallyIrreversible ? (
                                      <span className="cb-text-success font-sans">热力学强倾向正向，近似完全转化</span>
                                    ) : (
                                      <span className="cb-text-success">平衡转化率 α ≈ {eqSummary.conversionPct}%</span>
                                    )}
                                    {eqSummary.inversionTempK !== null && (
                                      <>
                                        <span className="cb-sep-box" aria-hidden="true" />
                                        <span className="cb-text-warn">反转零点 T* ≈ {eqSummary.inversionTempK} K</span>
                                      </>
                                    )}
                                  </div>
                                  <svg viewBox="0 0 280 78" className="w-full h-20 overflow-visible" role="img" aria-label="反应速率与平衡曲线">
                                    <line x1="22" y1={yDg(0)} x2="258" y2={yDg(0)} stroke="var(--cb-ink-muted)" strokeOpacity="0.35" strokeDasharray="3 3" />
                                    <line x1={curX} y1="12" x2={curX} y2="66" stroke="var(--cb-sem-macro)" strokeOpacity="0.8" strokeDasharray="2 2" />
                                    <path d={dgPath} fill="none" stroke="var(--cb-accent)" strokeWidth="1.6" />
                                    <path d={convPath} fill="none" stroke="var(--cb-sem-thermo)" strokeWidth="1.8" />
                                    <text x="22" y="76" fontSize="8" fill="var(--cb-ink-muted)">{Math.round(minT)} K</text>
                                    <text x={curX} y="10" textAnchor="middle" fontSize="8" fill="var(--cb-sem-macro)">{Math.round(eqSummary.tempK)} K</text>
                                    <text x="258" y="76" textAnchor="end" fontSize="8" fill="var(--cb-ink-muted)">{Math.round(maxT)} K</text>
                                    <text x="258" y="20" textAnchor="end" fontSize="8" fill="var(--cb-sem-thermo)">α%</text>
                                    <text x="22" y="20" fontSize="8" fill="var(--cb-accent)">ΔG</text>
                                  </svg>
                                  {!isVirtuallyIrreversible && (
                                    <div className="flex items-center gap-1.5 flex-wrap text-[var(--cb-ink-muted)]">
                                      {eqSummary.equilibriumMoleFractions.map((mf) => (
                                        <span key={mf.label} className="px-1.5 py-0.5 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] font-mono">
                                          {mf.label}: {mf.fractionPct}%
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {eqSummary.catalyticWindowZh && (
                                    <div className="cb-text-warn leading-snug">{eqSummary.catalyticWindowZh}</div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })()}

                      {showKineticsOde && (primaryDg !== null || estBarrier !== null || realBarrier !== null) && (() => {
                        const mainDg = primaryDg ?? 0;
                        const mainDagger = realBarrier ?? estBarrier ?? Math.max(25, Math.min(110, 62 + Math.max(0, mainDg) * 0.6));
                        const odeChannels: Array<{ id: string; label: string; deltaGKjMol: number; deltaGDaggerKjMol: number }> = [
                          {
                            id: 'primary',
                            label: '主通道',
                            deltaGKjMol: mainDg,
                            deltaGDaggerKjMol: mainDagger,
                          },
                        ];
                        const alts = lastSandboxReport.stage2Report?.aiCandidates ?? [];
                        alts.slice(1, 4).forEach((alt, idx) => {
                          if (typeof alt.deltaGKjMol === 'number' || typeof alt.deltaGDaggerKjMol === 'number') {
                            odeChannels.push({
                              id: `alt-${idx}`,
                              label: (alt.reactionLabel || alt.displayLabel || `竞争 ${idx + 1}`).slice(0, 10),
                              deltaGKjMol: alt.deltaGKjMol ?? mainDg + 12,
                              deltaGDaggerKjMol: alt.deltaGDaggerKjMol ?? mainDagger + 14,
                            });
                          }
                        });
                        if (odeChannels.length === 1) {
                          odeChannels.push({
                            id: 'competing-ref',
                            label: '参考副路径',
                            deltaGKjMol: mainDg - 18,
                            deltaGDaggerKjMol: mainDagger + 15,
                          });
                        }
                        return (
                          <ReactionKineticsPanel
                            channels={odeChannels}
                            defaultTempK={usedCond.tempK ?? 298.15}
                            solventLabel={formatSolventLabelZh(usedCond.solvent, effectiveReportTitle)}
                          />
                        );
                      })()}

                      {showFmoDiagram && (() => {
                        const rIds = activeReportEdge?.reactants ?? lastSandboxReport.stage1ReactantIds ?? [];
                        const nodeA = rIds[0] ? doc.nodes.find((n) => n.id === rIds[0]) : undefined;
                        const nodeB = rIds[1] ? doc.nodes.find((n) => n.id === rIds[1]) : undefined;
                        if (!nodeA || !nodeB) return null;
                        return (
                          <ReactionFmoDiagram
                            reactantA={{ title: nodeA.title, graph: nodeA.graph }}
                            reactantB={{ title: nodeB.title, graph: nodeB.graph }}
                          />
                        );
                      })()}

                      {reportViewMode === 'audit' && (
                        <div className="space-y-1 pt-1 border-t border-[color:var(--cb-border)]">
                          {compactKin && (
                            <div className="text-[var(--cb-ink)] leading-relaxed">
                              <span className="font-semibold cb-text-kinetics mr-1.5">动力学估算：</span>
                              <span className="font-mono">{compactKin}</span>
                            </div>
                          )}
                          {lastSandboxReport.isStage2Running ? (
                            <div className="text-[var(--cb-ink-muted)]">多引擎核算：正在异步运行多轨交叉求解与量子化学精算…</div>
                          ) : lastSandboxReport.stage1Blocked || lastSandboxReport.solventConflict ? (
                            <div className="cb-text-danger leading-relaxed">
                              <span className="font-semibold mr-1.5">一阶段门控：</span>
                              <span>已由一阶段确定性物理/溶剂相容性门控终结（已跳过二级预测）</span>
                            </div>
                          ) : s2?.summary ? (
                            <div className="text-[var(--cb-ink)] leading-relaxed">
                              <span className="font-semibold cb-text-success mr-1.5">多引擎核算：</span>
                              <span>{s2.summary}</span>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>

                    {phaseWarnings.length > 0 && (
                      <div className="space-y-1">
                        {phaseWarnings.map((pw, idx) => (
                          <div
                            key={`${pw.kind}-${idx}`}
                            className={`rounded-lg px-2.5 py-1.5 border text-[calc(0.625rem*var(--cb-text-scale))] leading-relaxed ${
                              pw.severity === 'danger'
                                ? 'cb-tone-danger'
                                : pw.severity === 'warning'
                                  ? 'cb-tone-warn'
                                  : 'cb-tone-accent'
                            }`}
                          >
                            <div className="font-semibold">{pw.title}</div>
                            <div className="opacity-90 text-[var(--cb-ink)]">{pw.detail}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {lastSandboxReport.stage2Report?.spectatorFormulas &&
                lastSandboxReport.stage2Report.spectatorFormulas.length > 0 && (
                  <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] px-2.5 py-1 text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] font-mono">
                    未转化 / 旁观组分：
                    {lastSandboxReport.stage2Report.spectatorFormulas
                      .map((f) => formatDisplayFormulaSubscript(f))
                      .join('、')}
                  </div>
                )}

              {/* 置顶推演产物 */}
              {lastSandboxReport.stage1Products && lastSandboxReport.stage1Products.length > 0 && (
                <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] px-2.5 py-2 space-y-1.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold cb-text-accent">推演产物</span>
                    {lastSandboxReport.stage1Products.length > 1 && (() => {
                      const allWritten = lastSandboxReport.stage1Products.every((p) =>
                        Boolean(p.writtenNodeId && doc.nodes.some((n) => n.id === p.writtenNodeId))
                      );
                      return (
                        <button
                          type="button"
                          onClick={() => void writeAllStage1ProductsToCanvas()}
                          className="cb-pill-accent px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-medium"
                          title={
                            allWritten
                              ? '全套产物均已在画布中，点击直接定位（不会重复写入）'
                              : '将全部产物与副产物接入同一反应边写入画布'
                          }
                        >
                          {allWritten ? <CbDotText text="已写入 · 定位" /> : '写入全套产物'}
                        </button>
                      );
                    })()}
                  </div>
                  <div className="space-y-1">
                    {lastSandboxReport.stage1Products.map((prod, idx) => {
                      const writtenNode = prod.writtenNodeId
                        ? doc.nodes.find((n) => n.id === prod.writtenNodeId)
                        : undefined;
                      const writtenExists = Boolean(writtenNode);
                      const condTempK = lastSandboxReport.conditionsUsed?.tempK ?? sandboxConditions.tempK;
                      const condSolvent = lastSandboxReport.conditionsUsed?.solvent ?? sandboxConditions.solvent;
                      const prodPhase =
                        prod.graph?.atoms?.length > 0
                          ? resolvePhysicalState(prod.graph, condTempK, condSolvent, prod.title)
                          : null;
                      const cleanProdTitle = stripFormulaSuffixFromTitle(writtenNode?.title || prod.title);
                      return (
                        <div
                          key={`${cleanProdTitle}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] px-2 py-1.5 text-[calc(0.625rem*var(--cb-text-scale))]"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (writtenExists && prod.writtenNodeId) selectNode(prod.writtenNodeId);
                              }}
                              className={`text-left font-medium truncate block w-full ${
                                writtenExists
                                  ? 'text-[var(--cb-ink)] hover:cb-text-accent cursor-pointer'
                                  : 'text-[var(--cb-ink)] cursor-default'
                              }`}
                              title={prod.notes}
                            >
                              {cleanProdTitle}
                            </button>
                            <div className="text-[var(--cb-ink-muted)] font-mono flex flex-wrap items-center gap-1.5">
                              <span>{formatDisplayFormulaSubscript(prod.graph?.atoms?.length ? prod.graph : prod.formula)}</span>
                              {prodPhase && (
                                <span
                                  title={`${prodPhase.labelZh} · ${prodPhase.sourceLabel}（${prodPhase.reason}）`}
                                  className="px-1 py-0 rounded border border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] font-sans text-[calc(0.5625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]"
                                >
                                  {prodPhase.badge} {prodPhase.sourceLabel}
                                </span>
                              )}
                              {writtenExists && (
                                <span className="px-1 py-0 rounded border border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] text-[var(--cb-ink-muted)]">已写入</span>
                              )}
                            </div>
                            {reportViewMode === 'audit' && (() => {
                              const uniqueNote =
                                prod.notes && prod.notes.trim() !== effectiveReportSummary.trim()
                                  ? prod.notes.trim()
                                  : '';
                              if (!prodPhase?.reason && !uniqueNote) return null;
                              return (
                                <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] leading-snug">
                                  {prodPhase?.reason ? `相态依据：${prodPhase.reason}` : ''}
                                  {prodPhase?.reason && uniqueNote ? <span className="cb-sep-box mx-1" aria-hidden="true" /> : null}
                                  {uniqueNote}
                                </div>
                              );
                            })()}
                          </div>
                          <button
                            type="button"
                            onClick={() => void writeStage1ProductToCanvas(idx)}
                            className="shrink-0 px-2 py-0.5 rounded cb-btn-accent-soft border"
                          >
                            {writtenExists ? '定位/更新' : '写入'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 多引擎候选方案 */}
              {(lastSandboxReport.isStage2Running || lastSandboxReport.stage2Report) && (() => {
                const s2 = lastSandboxReport.stage2Report;
                const hasPrimaryProducts = Boolean(
                  lastSandboxReport.stage1Products && lastSandboxReport.stage1Products.length > 0
                );
                const shouldPinCandidatesAtTop = !hasPrimaryProducts || s2?.status === 'diverged';
                const isSimpleCompact =
                  reportViewMode === 'simple' &&
                  !lastSandboxReport.isStage2Running &&
                  Boolean(s2) &&
                  !shouldPinCandidatesAtTop;
                if (isSimpleCompact && s2) {
                  return (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] px-2.5 py-1.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                      <span className="font-semibold cb-text-success">✓ 已完成辅助核验</span>
                      <button
                        type="button"
                        onClick={() => setReportViewMode('audit')}
                        className="shrink-0 cb-text-accent hover:underline underline-offset-2"
                      >
                        查看详情
                      </button>
                    </div>
                  );
                }
                if (!shouldPinCandidatesAtTop && reportViewMode === 'audit') return null;
                const independentSubCands = (s2?.aiCandidates ?? []).filter(
                  (c) => !c.atomMismatchWarning && c.reactantNodeIds && c.reactantNodeIds.length > 0
                );
                const hasMultipleSubReactions =
                  independentSubCands.length >= 2 &&
                  new Set(independentSubCands.map((c) => [...(c.reactantNodeIds ?? [])].sort().join(','))).size >= 2;
                return (
                  <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] px-2.5 py-2 space-y-1.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-semibold cb-text-success">
                        {hasPrimaryProducts
                          ? '多引擎竞争候选与仲裁'
                          : hasMultipleSubReactions
                            ? `推演产物（已拆分为 ${independentSubCands.length} 组独立子反应）`
                            : '推演产物与候选方案'}
                      </span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {hasMultipleSubReactions && (
                          <button
                            type="button"
                            onClick={() => {
                              void (async () => {
                                for (const cand of independentSubCands) {
                                  await materializePredictedProduct(
                                    cand.netProductSmiles ?? cand.smiles,
                                    cand.tracks && cand.tracks.length > 0
                                      ? `${cand.tracks.join(' + ')} · ${cand.deltaGSource}`
                                      : `多引擎 · ${cand.deltaGSource}`,
                                    cand.score,
                                    cand.atomMismatchWarning,
                                    {
                                      reactantIds: cand.reactantNodeIds,
                                      reactantCoeffs: cand.reactantCoeffs,
                                      catalystNodeIds: cand.catalystNodeIds,
                                      byproducts: cand.byproducts,
                                      stepLabel: resolveCanonicalReactionName(cand.reactionLabel || effectiveReportTitle),
                                    }
                                  );
                                }
                              })();
                            }}
                            className="cb-pill-accent px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-medium"
                          >
                            拆分写入全部子反应
                          </button>
                        )}
                        {reportViewMode === 'audit' && s2?.deltaGSource && s2.deltaGKjMol !== null && s2.deltaGKjMol !== undefined && (
                          <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]">
                            {s2.deltaGSource}
                          </span>
                        )}
                      </div>
                    </div>
                    {lastSandboxReport.isStage2Running ? (
                      <div className="text-[var(--cb-ink-muted)]">正在运行热力学与多引擎交叉求解…</div>
                    ) : s2 ? (
                      <>
                        {(() => {
                          const allCands = (s2.aiCandidates ?? []).slice(0, 10);
                          const validSimpleCands = allCands.filter((cand) => !cand.atomMismatchWarning);
                          const visibleCands =
                            reportViewMode === 'audit'
                              ? allCands
                              : showAllSimpleCandidates
                                ? validSimpleCands
                                : validSimpleCands.slice(0, 1);
                          const hasMoreSimple = reportViewMode !== 'audit' && validSimpleCands.length > 1;
                          if (visibleCands.length > 0) {
                            return (
                              <div className="space-y-1 pt-0.5">
                                {visibleCands.map((cand, idx) => (
                                  <div
                                    key={`${cand.smiles}-${idx}`}
                                    className="flex items-start justify-between gap-2 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] px-2 py-1.5 text-[calc(0.625rem*var(--cb-text-scale))]"
                                  >
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      <div className="font-mono text-[var(--cb-ink)] flex flex-wrap items-center gap-1.5">
                                        <span className={cand.atomMismatchWarning ? 'text-[var(--cb-ink-muted)] break-words' : 'break-words'}>
                                          #{idx + 1} {cand.displayLabel ?? cand.smiles}
                                        </span>
                                        {cand.deltaGSource !== 'Inorganic-GEM' && cand.byproducts && cand.byproducts.length > 0 && (
                                          <span className="inline-flex flex-wrap items-center gap-1">
                                            {cand.byproducts.map((b, bi) => (
                                              <span
                                                key={`${b.formula}-${bi}`}
                                                title={b.note}
                                                className={
                                                  b.plausibility === 'residual' || b.plausibility === 'implausible'
                                                    ? 'cb-text-danger'
                                                    : b.plausibility === 'unreacted'
                                                      ? 'cb-text-warn'
                                                      : 'cb-text-accent'
                                                }
                                              >
                                                + {b.coeff > 1 ? `${b.coeff} ` : ''}
                                                {formatDisplayFormulaSubscript(b.formula)}
                                              </span>
                                            ))}
                                          </span>
                                        )}
                                        {cand.atomMismatchWarning && (
                                          <span className="px-1.5 py-0 rounded bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-[var(--cb-ink-muted)] font-sans">
                                            已拦截
                                          </span>
                                        )}
                                        {!cand.atomMismatchWarning && cand.consensusLevel === 'multi_track_consensus' && (
                                          <span title={cand.consensusNote} className="px-1.5 py-0 rounded cb-tone-success border font-sans">
                                            多轨共识
                                          </span>
                                        )}
                                        {!cand.atomMismatchWarning && cand.consensusLevel === 'disputed_xtb_arbitrated' && (
                                          <span title={cand.consensusNote} className="px-1.5 py-0 rounded cb-tone-warn border font-sans">
                                            {cand.deltaGSource === 'GFN2-xTB' ? 'xTB 仲裁' : '热力学排序'}
                                          </span>
                                        )}
                                        {cand.isRuleMatch && <span className="cb-text-success font-sans">[与规则一致]</span>}
                                      </div>
                                      <div className="text-[var(--cb-ink-muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                        {!cand.atomMismatchWarning && (
                                          <span>置信 {Math.min(99.9, Math.max(0, cand.score > 1 ? cand.score : cand.score * 100)).toFixed(1)}%</span>
                                        )}
                                        {reportViewMode === 'audit' && cand.consensusNote && <span>{cand.consensusNote}</span>}
                                        {cand.byproductAudit && (
                                          <span
                                            title={cand.byproductAudit.rationale}
                                            className={`px-1 py-0 rounded border font-medium ${
                                              cand.byproductAudit.verdict === 'confirmed_stable'
                                                ? 'cb-tone-success'
                                                : cand.byproductAudit.verdict === 'unreacted_partner'
                                                  ? 'cb-tone-warn'
                                                  : 'cb-tone-danger'
                                            }`}
                                          >
                                            {cand.byproductAudit.label}
                                          </span>
                                        )}
                                        {cand.deltaGKjMol !== null && (
                                          <span className="font-mono cb-text-accent">
                                            ΔG ≈ {cand.deltaGKjMol > 0 ? '+' : ''}
                                            {cand.deltaGKjMol} kJ/mol
                                            {reportViewMode === 'audit' ? <CbChip className="ml-1">{cand.deltaGSource}</CbChip> : null}
                                          </span>
                                        )}
                                        {!cand.atomMismatchWarning && (
                                          cand.deltaGDaggerKjMol != null && Number.isFinite(cand.deltaGDaggerKjMol) ? (
                                            <span className="font-mono cb-text-warn">
                                              ΔG‡ ≈ {cand.deltaGDaggerKjMol} kJ/mol
                                              {reportViewMode === 'audit' ? <CbChip className="ml-1">{cand.barrierSource || 'Barrier-GNN'}</CbChip> : null}
                                            </span>
                                          ) : (
                                            <span className="font-mono text-[var(--cb-ink-muted)]">ΔG‡ 未计算</span>
                                          )
                                        )}
                                        {cand.atomMismatchWarning && (
                                          <span className="font-mono cb-text-danger">
                                            {cand.byproductAudit ? '原始候选守恒差额：' : '守恒诊断：'}
                                            {cand.atomMismatchWarning}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    {cand.atomMismatchWarning ? (
                                      <span
                                        title={`该候选未通过原子守恒或价态校验（${cand.atomMismatchWarning}），已禁止写入画布`}
                                        className="shrink-0 px-2 py-0.5 rounded cb-tone-danger border text-[calc(0.625rem*var(--cb-text-scale))] cursor-not-allowed select-none"
                                      >
                                        <CbDotText text="已拦截 · 禁止写入" />
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void materializePredictedProduct(
                                            cand.netProductSmiles ?? cand.smiles,
                                            cand.tracks && cand.tracks.length > 0
                                              ? `${cand.tracks.join(' + ')} · ${cand.deltaGSource}`
                                              : `ReactionT5 + ${cand.deltaGSource}`,
                                            cand.score,
                                            cand.atomMismatchWarning,
                                            {
                                              reactantIds:
                                                cand.reactantNodeIds && cand.reactantNodeIds.length > 0
                                                  ? cand.reactantNodeIds
                                                  : lastSandboxReport.stage1ReactantIds,
                                              reactantCoeffs: cand.reactantCoeffs,
                                              catalystNodeIds: cand.catalystNodeIds,
                                              byproducts: cand.byproducts,
                                              stepLabel: resolveCanonicalReactionName(cand.reactionLabel || effectiveReportTitle),
                                            }
                                          )
                                        }
                                        className="shrink-0 px-2 py-0.5 rounded cb-btn-accent-soft border"
                                      >
                                        写入
                                      </button>
                                    )}
                                  </div>
                                ))}
                                {hasMoreSimple && (
                                  <button
                                    type="button"
                                    onClick={() => setShowAllSimpleCandidates((v) => !v)}
                                    className="w-full py-1 rounded bg-[var(--cb-surface)] hover:bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] cb-text-accent text-[calc(0.625rem*var(--cb-text-scale))] font-medium"
                                  >
                                    {showAllSimpleCandidates ? '收起更多' : '展开更多'}
                                  </button>
                                )}
                              </div>
                            );
                          }
                          if (!s2.aiTopSmiles) {
                            return (
                              <div className="flex items-center justify-between gap-2 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] px-2 py-1.5 text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                                <span className="min-w-0 flex-1 leading-relaxed">
                                  {lastSandboxReport.stage1Blocked || lastSandboxReport.solventConflict
                                    ? '已由一阶段确定性门控终结，未生成可写入画布的反应产物；请按上方建议调整条件。'
                                    : allCands.length > 0
                                      ? `已安全拦截 ${allCands.length} 条原子不守恒或热力学禁阻候选（切换至「完整」查看诊断）。`
                                      : s2.summary || '当前未生成可自动写入画布的守恒产物结构；可转交右侧 AI 助手定性分析。'}
                                </span>
                                {allCands.length > 0 && reportViewMode !== 'audit' && (
                                  <button
                                    type="button"
                                    onClick={() => setReportViewMode('audit')}
                                    className="shrink-0 cb-btn-secondary px-2 py-0.5 rounded"
                                  >
                                    查看详情
                                  </button>
                                )}
                              </div>
                            );
                          }
                          return null;
                        })()}
                        {!s2.aiCandidates?.length && s2.aiTopSmiles && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                void materializePredictedProduct(
                                  s2.aiTopSmiles!,
                                  '多引擎预测候选',
                                  s2.aiConfidence ?? 0.5,
                                  undefined,
                                  {
                                    reactantIds: lastSandboxReport.stage1ReactantIds,
                                    stepLabel: effectiveReportTitle,
                                  }
                                )
                              }
                              className="cb-btn-accent-soft border px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))]"
                            >
                              写入预测产物
                            </button>
                          </div>
                        )}
                      </>
                    ) : null}
                  </div>
                );
              })()}

              {/* 完整模式：多引擎求解审计明细（修复越权写入漏洞：严格拦截 atomMismatchWarning！） */}
              {reportViewMode === 'audit' && lastSandboxReport.stage2Report && (() => {
                const s2 = lastSandboxReport.stage2Report;
                const hasPrimaryProducts = Boolean(
                  lastSandboxReport.stage1Products && lastSandboxReport.stage1Products.length > 0
                );
                const showExtraCandidatesHere = hasPrimaryProducts && s2.status !== 'diverged' && (s2.aiCandidates?.length ?? 0) > 0;
                return (
                  <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] px-2.5 py-2 space-y-1.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                    <div className="font-semibold text-[var(--cb-ink)]">多引擎求解审计明细</div>
                    {s2.details.length > 0 && (
                      <ul className="space-y-0.5 text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] list-disc pl-3.5">
                        {s2.details.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    )}
                    {showExtraCandidatesHere && s2.aiCandidates && (
                      <div className="space-y-1 pt-1">
                        <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                          <CbDotText text={`多模型排序候选 · 前 ${Math.min(10, s2.aiCandidates.length)} 种`} />
                        </div>
                        {s2.aiCandidates.slice(0, 10).map((cand, idx) => (
                          <div
                            key={`${cand.smiles}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded bg-[var(--cb-surface)] border border-[color:var(--cb-border)] px-2 py-1 text-[calc(0.625rem*var(--cb-text-scale))]"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-mono text-[var(--cb-ink)] truncate">
                                #{idx + 1} {cand.displayLabel ?? cand.smiles}
                                {cand.isRuleMatch && <span className="ml-1.5 cb-text-success"> [与主结论一致]</span>}
                              </div>
                              <div className="text-[var(--cb-ink-muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                {!cand.atomMismatchWarning && (
                                  <span>置信 {Math.min(99.9, Math.max(0, cand.score > 1 ? cand.score : cand.score * 100)).toFixed(1)}%</span>
                                )}
                                {cand.deltaGKjMol !== null && (
                                  <span className="font-mono cb-text-accent">
                                    ΔG ≈ {cand.deltaGKjMol > 0 ? '+' : ''}
                                    {cand.deltaGKjMol} kJ/mol ({cand.deltaGSource})
                                  </span>
                                )}
                                {cand.deltaGDaggerKjMol != null && (
                                  <span className="font-mono cb-text-warn">
                                    ΔG‡ ≈ {cand.deltaGDaggerKjMol} kJ/mol ({cand.barrierSource || 'Barrier-GNN'})
                                  </span>
                                )}
                                {cand.tracks && cand.tracks.length > 0 && (
                                  <span className="cb-text-success">[{cand.tracks.join(' + ')}]</span>
                                )}
                                {cand.atomMismatchWarning && (
                                  <span className="font-mono cb-text-danger">守恒诊断：{cand.atomMismatchWarning}</span>
                                )}
                              </div>
                              {cand.consensusNote && (
                                <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] truncate" title={cand.consensusNote}>
                                  {cand.consensusNote}
                                </div>
                              )}
                            </div>
                            {cand.atomMismatchWarning ? (
                              <span
                                title={`该候选未通过原子守恒或价态校验（${cand.atomMismatchWarning}），已禁止写入画布`}
                                className="shrink-0 px-2 py-0.5 rounded cb-tone-danger border text-[calc(0.625rem*var(--cb-text-scale))] cursor-not-allowed select-none"
                              >
                                <CbDotText text="已拦截 · 禁止写入" />
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  void materializePredictedProduct(
                                    cand.netProductSmiles ?? cand.smiles,
                                    cand.tracks && cand.tracks.length > 0
                                      ? `${cand.tracks.join(' + ')} · ${cand.deltaGSource}`
                                      : `ReactionT5 + ${cand.deltaGSource}`,
                                    cand.score,
                                    cand.atomMismatchWarning,
                                    {
                                      reactantIds:
                                        cand.reactantNodeIds && cand.reactantNodeIds.length > 0
                                          ? cand.reactantNodeIds
                                          : lastSandboxReport.stage1ReactantIds,
                                      reactantCoeffs: cand.reactantCoeffs,
                                      catalystNodeIds: cand.catalystNodeIds,
                                      byproducts: cand.byproducts,
                                      stepLabel: resolveCanonicalReactionName(cand.reactionLabel || effectiveReportTitle),
                                    }
                                  )
                                }
                                className="shrink-0 px-2 py-0.5 rounded cb-btn-accent-soft border"
                              >
                                写入
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openEnginesModal()}
                        className={`px-2 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] ${
                          reactionModelEnabled && isReactionModelReady(reactionModelStatus)
                            ? 'cb-btn-success-soft'
                            : 'cb-btn-secondary'
                        }`}
                      >
                        {reactionModelEnabled && isReactionModelReady(reactionModelStatus) ? 'ReactionT5v2 已就绪' : '配置 ReactionT5'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEnginesModal()}
                        className={`px-2 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] ${
                          graphEditModelStatus?.onnxReady ? 'cb-btn-success-soft' : 'cb-btn-accent-soft'
                        }`}
                      >
                        {graphEditModelStatus?.onnxReady ? 'GraphEdit ONNX 已就绪' : 'GraphEdit BE 核已内置'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEnginesModal()}
                        className={`px-2 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] ${
                          capabilities?.xtb?.available ? 'cb-btn-success-soft' : 'cb-btn-secondary'
                        }`}
                      >
                        {capabilities?.xtb?.available ? 'GFN2-xTB 已就绪' : '配置 / 安装 xTB'}
                      </button>
                    </div>
                  </div>
                );
              })()}
              {/* 合并视图：直接在计算与产物下方呈现「机理与弯箭头」与「画布步骤速切」以消除底部空白 */}
              {hasCalculatedMechanism && (
                <div className="pt-2 border-t border-[color:var(--cb-border)] space-y-2">
                  {activeReportEdge?.custom_mechanism_note && (
                    <div className="rounded-lg cb-tone-warn border px-2.5 py-2 space-y-1">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold">人工机理笔记（已编辑）</div>
                      <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-[var(--cb-ink)] whitespace-pre-wrap leading-relaxed">
                        {activeReportEdge.custom_mechanism_note}
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] px-2.5 py-1.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                    <span className="font-semibold text-[var(--cb-ink)] truncate">
                      {isCombustionOrRadicalTitle(effectiveReportTitle) ? '自由基链式机理' : '机理与弯箭头'}
                      {lastSandboxReport.mechanismStages?.length ? `（${lastSandboxReport.mechanismStages.length} 步）` : ''}
                    </span>
                    <div className="flex items-center gap-1">
                      {(activeReportDynamicMech || activeReportVisualMech) && (
                        <button
                          type="button"
                          onClick={() =>
                            openEncyclopediaAtlasModal({
                              tab: 'atlas',
                              atlasId: activeReportDynamicMech?.id ?? activeReportVisualMech?.id ?? null,
                            })
                          }
                          className="cb-btn-crisp inline-flex items-center gap-1 px-1.5 py-0.5 font-medium"
                        >
                          放大图谱
                        </button>
                      )}
                      {activeReportEdge && (
                        <button
                          type="button"
                          onClick={() => void playEdge3DTrajectory(activeReportEdge.id)}
                          className="cb-btn-crisp inline-flex items-center gap-1 px-1.5 py-0.5 font-medium"
                        >
                          <Play className="w-2.5 h-2.5 cb-text-success" />
                          3D 动画
                        </button>
                      )}
                    </div>
                  </div>
                  {(activeReportDynamicMech || activeReportVisualMech) && (
                    <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] p-2">
                      <MechanismVisualViewer
                        compact
                        initialAtlasId={
                          activeReportDynamicMech ? activeReportDynamicMech.id : activeReportVisualMech?.id
                        }
                        dynamicEntry={activeReportDynamicMech}
                      />
                    </div>
                  )}
                  {lastSandboxReport.mechanismStages && lastSandboxReport.mechanismStages.length > 0 && (
                    <div className="space-y-1.5">
                      {lastSandboxReport.mechanismStages.map((st, idx) => (
                        <div
                          key={`${st.shortLabel}-${idx}`}
                          className={`rounded px-2 py-1.5 border text-[calc(0.625rem*var(--cb-text-scale))] leading-relaxed ${
                            st.kind === 'intermediate' ? 'cb-tone-success' : 'cb-tone-warn'
                          }`}
                        >
                          <div className="font-semibold flex items-center justify-between gap-2">
                            <span>{st.label}</span>
                            <span className="font-mono opacity-80">ξ ≈ {st.xi.toFixed(2)}</span>
                          </div>
                          <div className="opacity-90 mt-0.5 text-[var(--cb-ink)]">{st.description}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {lastSandboxReport.curvedArrowSuggestions && lastSandboxReport.curvedArrowSuggestions.length > 0 && (
                    <div className="rounded-lg bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] px-2.5 py-2 space-y-1">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold cb-text-accent">
                        守恒型电子流向建议（Top-{lastSandboxReport.curvedArrowSuggestions.length}）
                      </div>
                      {lastSandboxReport.curvedArrowSuggestions.map((arr, idx) => (
                        <div key={idx} className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink)] flex items-center justify-between gap-2">
                          <span className="truncate">{arr.rationale}</span>
                          <span className="cb-text-accent font-mono shrink-0">{Math.min(99.9, Math.max(0, Math.round(arr.score * 100)))}%</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 画布全部反应步骤速切列表 */}
              {doc.edges.length > 1 && (
                <div className="pt-2 border-t border-[color:var(--cb-border)] space-y-1">
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-[var(--cb-ink-muted)]">
                    当前画布全部反应（{doc.edges.length} 步）
                  </div>
                  <div className="space-y-1">
                    {doc.edges.map((ed, idx) => {
                      const isCur = ed.id === openEdgeId;
                      return (
                        <button
                          key={ed.id}
                          type="button"
                          onClick={() => setOpenEdgeId(ed.id)}
                          className={`w-full text-left px-2 py-1.5 border text-[11px] flex items-center justify-between gap-2 transition-colors ${
                            isCur
                              ? 'cb-seg-active border-transparent'
                              : 'bg-[var(--cb-surface-alt)] border-[color:var(--cb-border)] text-[var(--cb-ink)] hover:border-[color:var(--cb-ink)]/40'
                          }`}
                        >
                          <span className="truncate">
                            <span className="font-mono opacity-75 mr-1.5">{idx + 1}.</span>
                            {ed.custom_title || ed.step_label || `反应步骤 ${idx + 1}`}
                          </span>
                          <span className="font-mono text-[10px] opacity-80 shrink-0">
                            {ed.yield_percent ? `${ed.yield_percent}%` : '详情'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
          </div>
        </>
      )}
    </ReactionDetailFrame>,
    reactionPortalEl
  ) : null;

  return (
    <div className="flex flex-1 min-h-0 w-full h-full overflow-hidden relative">
      {reactionDetailPanelEl}
    <div
      ref={canvasHostRef}
      className={`relative flex-1 min-w-0 min-h-0 h-full bg-[var(--cb-canvas)] overflow-hidden touch-none ${
        spacePressed || canvasToolMode === 'pan'
          ? 'cursor-grab active:cursor-grabbing'
          : canvasToolMode === 'move'
            ? moveHoverDir === 'n'
              ? 'cursor-n-resize'
              : moveHoverDir === 'ne'
                ? 'cursor-ne-resize'
                : moveHoverDir === 'e'
                  ? 'cursor-e-resize'
                  : moveHoverDir === 'se'
                    ? 'cursor-se-resize'
                    : moveHoverDir === 's'
                      ? 'cursor-s-resize'
                      : moveHoverDir === 'sw'
                        ? 'cursor-sw-resize'
                        : moveHoverDir === 'w'
                          ? 'cursor-w-resize'
                          : moveHoverDir === 'nw'
                            ? 'cursor-nw-resize'
                            : 'cursor-move'
            : 'cursor-default'
      }`}
      onPointerDown={handleBgPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onContextMenu={(e) => {
        const target = e.target as HTMLElement | null;
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
        const selText = window.getSelection()?.toString().trim() ?? '';
        if (selText.length > 0) return;
        e.preventDefault();
      }}
    >
      {/* 无限网格背景（25px 模数点阵，与卡片及排版严格对齐） */}
      {showCanvasGrid && (
        <div
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            backgroundImage: 'radial-gradient(var(--cb-dot) 1.1px, transparent 1.1px)',
            backgroundSize: `${Math.round(25 * zoom)}px ${Math.round(25 * zoom)}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
        />
      )}

      {/* 变换层：反应连线 SVG + 分子节点卡片 */}
      <div
        className="absolute inset-0 origin-top-left"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        }}
      >
        {/* 多反应物/多产物超边（A + B ⟶ C + D）反应箭头与 "+" 徽标层 */}
        <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1}>
          <defs>
            <marker
              id="dag-arrow"
              markerWidth="10"
              markerHeight="8"
              refX="9"
              refY="4"
              orient="auto"
            >
              <polygon points="0 0, 10 4, 0 8" fill="var(--cb-arrow-default)" />
            </marker>
            <marker
              id="dag-arrow-active"
              markerWidth="10"
              markerHeight="8"
              refX="9"
              refY="4"
              orient="auto"
            >
              <polygon points="0 0, 10 4, 0 8" fill="var(--cb-arrow-active)" />
            </marker>
            <marker
              id="dag-arrow-rev"
              markerWidth="10"
              markerHeight="8"
              refX="1"
              refY="4"
              orient="auto"
            >
              <polygon points="10 0, 0 4, 10 8" fill="var(--cb-arrow-default)" />
            </marker>
            <marker
              id="dag-arrow-cat"
              markerWidth="8"
              markerHeight="6"
              refX="7"
              refY="3"
              orient="auto"
            >
              <polygon points="0 0, 8 3, 0 6" fill="var(--cb-node-border-catalyst)" />
            </marker>
          </defs>
          {/* 左侧物料分配正交通道虚线层（非反应箭头：空心圆点终点 + 区间装箱轨道防重叠 + 跨线 4px 白底桥接） */}
          {reagentFeedDisplayMode !== 'off' && (() => {
            const sourceNodes = doc.nodes.filter((n) => n.node_role === 'reagent_source');
            const buses: Array<{
              src: CanvasNode;
              clones: CanvasNode[];
              srcX: number;
              srcY: number;
              minY: number;
              maxY: number;
              minCloneX: number;
              tooltip: string;
            }> = [];

            for (const src of sourceNodes) {
              const clones = doc.nodes
                .filter((n) => n.split_source_id === src.id)
                .sort((a, b) => a.y - b.y);
              if (clones.length === 0) continue;
              const srcX = src.x + CARD_W;
              const srcY = src.y + CARD_H / 2;
              const cloneYs = clones.map((c) => c.y + CARD_H / 2);
              const minY = Math.min(srcY, ...cloneYs);
              const maxY = Math.max(srcY, ...cloneYs);
              const minCloneX = Math.min(...clones.map((c) => c.x));
              const parts = clones.map((c) => {
                if (c.stoich_mode === 'excess') return '过量';
                if (typeof c.stoich_ratio === 'number' && Number.isFinite(c.stoich_ratio)) return `×${c.stoich_ratio}`;
                const ec = doc.edges.flatMap((e) => e.reactants).find((r) => r.node_id === c.id)?.coeff;
                return ec ? `×${ec}` : '足量';
              });
              const totalLabel =
                src.stoich_mode === 'excess'
                  ? '过量'
                  : typeof src.stoich_ratio === 'number' && Number.isFinite(src.stoich_ratio)
                    ? `×${src.stoich_ratio}`
                    : '足量';
              buses.push({
                src,
                clones,
                srcX,
                srcY,
                minY,
                maxY,
                minCloneX,
                tooltip: `${src.title} 汇总 ${totalLabel}（分配至 ${clones.length} 个反应：${parts.join(' + ')}）`,
              });
            }

            // 区间装箱算法分配垂直 X 轨道，确保重叠 Y 区间的分流线绝不共线重合
            buses.sort((a, b) => a.minY - b.minY || (a.maxY - a.minY) - (b.maxY - b.minY));
            const trackMaxYs: number[] = [];
            const busTracks = buses.map((bus) => {
              let assigned = -1;
              for (let t = 0; t < trackMaxYs.length; t++) {
                if (trackMaxYs[t] + 12 < bus.minY) {
                  assigned = t;
                  trackMaxYs[t] = bus.maxY;
                  break;
                }
              }
              if (assigned < 0) {
                assigned = trackMaxYs.length;
                trackMaxYs.push(bus.maxY);
              }
              return { ...bus, trackIdx: assigned };
            });
            const numTracks = Math.max(1, trackMaxYs.length);

            // 「全部」模式：为未分身的独立初始反应物也在左侧补齐统一单根虚线进料线
            const singleFeedNodes: CanvasNode[] = [];
            if (reagentFeedDisplayMode === 'all') {
              const productIds = new Set<string>();
              const reactantIds = new Set<string>();
              for (const e of doc.edges) {
                for (const p of e.products) productIds.add(p.node_id);
                for (const r of e.reactants) reactantIds.add(r.node_id);
              }
              for (const n of doc.nodes) {
                if (
                  n.node_role !== 'reagent_source' &&
                  !n.split_source_id &&
                  reactantIds.has(n.id) &&
                  !productIds.has(n.id)
                ) {
                  singleFeedNodes.push(n);
                }
              }
            }

            return (
              <g className="reagent-feed-layer">
                {busTracks.map((bus) => {
                  const corridorMid = (bus.srcX + bus.minCloneX) / 2;
                  const rawTrackX = corridorMid + (bus.trackIdx - (numTracks - 1) / 2) * 14;
                  const trackX = Math.round(
                    Math.max(bus.srcX + 14, Math.min(bus.minCloneX - 14, rawTrackX))
                  );
                  const spineTop = Math.min(bus.srcY, ...bus.clones.map((c) => c.y + CARD_H / 2));
                  const spineBot = Math.max(bus.srcY, ...bus.clones.map((c) => c.y + CARD_H / 2));
                  return (
                    <g key={`feed-bus-${bus.src.id}`} style={{ pointerEvents: 'stroke' }}>
                      <title>{bus.tooltip}</title>
                      {/* 垂直汇总干线 */}
                      <path
                        d={`M ${trackX} ${spineTop} V ${spineBot}`}
                        fill="none"
                        stroke="var(--cb-ink-muted)"
                        strokeOpacity={0.55}
                        strokeWidth={1.6}
                        strokeDasharray="5 4"
                      />
                      {/* 源卡右侧出线（带 4px 跨线白底桥接） */}
                      <path
                        d={`M ${bus.srcX} ${bus.srcY} H ${trackX}`}
                        fill="none"
                        stroke="var(--cb-bg)"
                        strokeWidth={5}
                      />
                      <path
                        d={`M ${bus.srcX} ${bus.srcY} H ${trackX}`}
                        fill="none"
                        stroke="var(--cb-ink-muted)"
                        strokeOpacity={0.6}
                        strokeWidth={1.6}
                        strokeDasharray="5 4"
                      />
                      <circle cx={bus.srcX} cy={bus.srcY} r={2.8} fill="var(--cb-ink-muted)" fillOpacity={0.65} />
                      {/* 各分身卡左侧入线（4px 跨线桥接 + 空心圆点终点，不画反应箭头） */}
                      {bus.clones.map((clone) => {
                        const cy = clone.y + CARD_H / 2;
                        const endX = clone.x - 4;
                        return (
                          <g key={`feed-branch-${bus.src.id}-${clone.id}`}>
                            <path
                              d={`M ${trackX} ${cy} H ${endX}`}
                              fill="none"
                              stroke="var(--cb-bg)"
                              strokeWidth={5}
                            />
                            <path
                              d={`M ${trackX} ${cy} H ${endX}`}
                              fill="none"
                              stroke="var(--cb-ink-muted)"
                              strokeOpacity={0.6}
                              strokeWidth={1.6}
                              strokeDasharray="5 4"
                            />
                            <circle
                              cx={endX}
                              cy={cy}
                              r={3.5}
                              fill="var(--cb-surface)"
                              stroke="var(--cb-ink-muted)"
                              strokeOpacity={0.75}
                              strokeWidth={1.6}
                            />
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
                {singleFeedNodes.map((n) => {
                  const cy = n.y + CARD_H / 2;
                  const endX = n.x - 4;
                  const startX = n.x - 96;
                  return (
                    <g key={`feed-single-${n.id}`} style={{ pointerEvents: 'stroke' }}>
                      <title>{`${n.title}（原料汇总进料）`}</title>
                      <path
                        d={`M ${startX} ${cy} H ${endX}`}
                        fill="none"
                        stroke="var(--cb-ink-muted)"
                        strokeOpacity={0.55}
                        strokeWidth={1.6}
                        strokeDasharray="5 4"
                      />
                      <circle cx={startX} cy={cy} r={2.8} fill="var(--cb-ink-muted)" fillOpacity={0.65} />
                      <circle
                        cx={endX}
                        cy={cy}
                        r={3.5}
                        fill="var(--cb-surface)"
                        stroke="var(--cb-ink-muted)"
                        strokeOpacity={0.75}
                        strokeWidth={1.6}
                      />
                    </g>
                  );
                })}
              </g>
            );
          })()}

          {(() => {
            // 预先计算复合反应中“同一反应物参与多条出边”的扇出槽位与归一化分流权重
            const sharedOutEdges = new Map<string, Array<{ edgeId: string; targetY: number; weight: number; allocMode: string }>>();
            for (const e of doc.edges) {
              const pList = e.products.map((p) => nodeMap.get(p.node_id)).filter((n): n is CanvasNode => Boolean(n));
              const targetY =
                pList.length > 0
                  ? pList.reduce((s, n) => s + n.y + CARD_H / 2, 0) / pList.length
                  : 0;
              const weight =
                typeof e.branch_share === 'number' && Number.isFinite(e.branch_share) && e.branch_share > 0
                  ? e.branch_share
                  : 1;
              const allocMode = e.allocation_mode ?? 'split_ratio';
              for (const r of e.reactants) {
                const arr = sharedOutEdges.get(r.node_id) ?? [];
                arr.push({ edgeId: e.id, targetY, weight, allocMode });
                sharedOutEdges.set(r.node_id, arr);
              }
            }
            for (const arr of sharedOutEdges.values()) {
              arr.sort((a, b) => a.targetY - b.targetY);
            }

            return doc.edges.map((edge) => {
            const rNodes = edge.reactants
              .map((r) => nodeMap.get(r.node_id))
              .filter((n): n is CanvasNode => Boolean(n));
            const pNodes = edge.products
              .map((p) => nodeMap.get(p.node_id))
              .filter((n): n is CanvasNode => Boolean(n));
            if (rNodes.length === 0 || pNodes.length === 0) return null;
            const sortedR = [...rNodes].sort((a, b) => a.y - b.y);
            const sortedP = [...pNodes].sort((a, b) => a.y - b.y);
            const rxMax = Math.max(...sortedR.map((n) => n.x + CARD_W));
            const ryMid =
              sortedR.reduce((s, n) => s + n.y + CARD_H / 2, 0) / sortedR.length;
            const pxMin = Math.min(...sortedP.map((n) => n.x));
            const pyMid =
              sortedP.reduce((s, n) => s + n.y + CARD_H / 2, 0) / sortedP.length;

            // 单反应物复合分叉时同样留出扇出汇合段，避免多条箭头在出发点重叠
            const singleRShared =
              sortedR.length === 1 ? (sharedOutEdges.get(sortedR[0].id)?.length ?? 0) >= 2 : false;
            const span = Math.max(40, pxMin - rxMax);
            const leftJuncX =
              sortedR.length > 1 || singleRShared ? Math.round(rxMax + Math.min(25, span * 0.22)) : rxMax;
            const rightJuncX = sortedP.length > 1 ? Math.round(pxMin - Math.min(25, span * 0.22)) : pxMin;
            const arrowKind = edge.arrow_kind ?? 'forward';
            const isNuclearEdge = isEffectiveNuclearEdge(edge, nodeMap);
            const isEdgeOpen = openEdgeId === edge.id;
            const isDirty = Boolean(edge.stoich_dirty);
            const hasSolventConflictNode = [...rNodes, ...pNodes].some(
              (n) => n.node_role === 'solvent_conflict'
            );
            const semanticEdgeCol = isNuclearEdge
              ? 'var(--cb-arrow-nuclear)'
              : hasSolventConflictNode
                ? 'var(--cb-node-border-solvent-conflict)'
                : 'var(--cb-arrow-default)';
            const strokeCol = isDirty || isEdgeOpen ? 'var(--cb-arrow-active)' : semanticEdgeCol;
            const strokeDash = isDirty ? '6 4' : undefined;
            const sw = isEdgeOpen ? 3.0 : 2.2;
            const markerEnd = isDirty || isEdgeOpen ? 'url(#dag-arrow-active)' : 'url(#dag-arrow)';

            const fanOffsetFor = (nodeId: string): { offsetY: number; badgeText: string | null } => {
              const slots = sharedOutEdges.get(nodeId);
              if (!slots || slots.length < 2) return { offsetY: 0, badgeText: null };
              const idx = slots.findIndex((s) => s.edgeId === edge.id);
              if (idx < 0) return { offsetY: 0, badgeText: null };
              const step = Math.min(26, (CARD_H * 0.55) / Math.max(1, slots.length - 1));
              const offsetY = (idx - (slots.length - 1) / 2) * step;
              const slot = slots[idx];
              const node = nodeMap.get(nodeId);
              if (slot.allocMode === 'excess_independent' || node?.stoich_mode === 'excess') {
                const entry = edge.reactants.find((r) => r.node_id === nodeId);
                const c = entry?.coeff ?? 1;
                return { offsetY, badgeText: c !== 1 ? `×${c}` : '公共' };
              }
              if (slot.allocMode === 'priority_cascade') {
                return { offsetY, badgeText: `#${idx + 1}` };
              }
              const splitSlots = slots.filter((s) => s.allocMode === 'split_ratio');
              const hasExplicitSplit = splitSlots.some((s) => Math.abs(s.weight - 1) > 1e-6);
              if (!hasExplicitSplit) {
                return { offsetY, badgeText: null };
              }
              const totalW = splitSlots.reduce((acc, s) => acc + s.weight, 0);
              const pct = totalW > 1e-9 ? Math.round((slot.weight / totalW) * 100) : Math.round(100 / splitSlots.length);
              return { offsetY, badgeText: `${pct}%` };
            };
            const singleFan = singleRShared ? fanOffsetFor(sortedR[0].id) : { offsetY: 0, badgeText: null };
            const effectiveRyMid = singleRShared ? ryMid + singleFan.offsetY : ryMid;

            // 正交直线中点三角箭头：在每个有效线段中点放置 crisp 几何三角 ▸
            const renderSegMidArrow = (
              x0: number,
              y0: number,
              x1: number,
              y1: number,
              scale = 0.92,
              minLen = 22
            ) => {
              const dx = x1 - x0;
              const dy = y1 - y0;
              if (Math.hypot(dx, dy) < minLen) return null;
              const mx = (x0 + x1) / 2;
              const my = (y0 + y1) / 2;
              const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
              return (
                <polygon
                  points={`${-5.5 * scale},${-3.8 * scale} ${5.5 * scale},0 ${-5.5 * scale},${3.8 * scale}`}
                  fill={strokeCol}
                  transform={`translate(${mx.toFixed(1)},${my.toFixed(1)}) rotate(${deg.toFixed(1)})`}
                />
              );
            };

            // 构造两点之间的正交折线（同高时为纯水平直线，否则为 H-V-H 正交折线）并在每个线段中点加箭头
            const renderOrthoSegment = (
              x0: number,
              y0: number,
              x1: number,
              y1: number,
              strokeWidthVal: number,
              arrowScale = 0.95,
              reverseArrow = false
            ) => {
              if (Math.abs(y1 - y0) <= 1.5) {
                const midX = (x0 + x1) / 2;
                return (
                  <>
                    <path
                      d={`M ${x0} ${y0} H ${x1}`}
                      fill="none"
                      stroke={strokeCol}
                      strokeDasharray={strokeDash}
                      strokeWidth={strokeWidthVal}
                    />
                    {renderSegMidArrow(x0, y0, x1, y0, arrowScale, 20)}
                    {reverseArrow && renderSegMidArrow(midX, y0, x0, y0, arrowScale * 0.85, 28)}
                  </>
                );
              }
              const midX = Math.round((x0 + x1) / 2);
              return (
                <>
                  <path
                    d={`M ${x0} ${y0} H ${midX} V ${y1} H ${x1}`}
                    fill="none"
                    stroke={strokeCol}
                    strokeDasharray={strokeDash}
                    strokeWidth={strokeWidthVal}
                  />
                  {renderSegMidArrow(x0, y0, midX, y0, arrowScale * 0.88, 22)}
                  {renderSegMidArrow(midX, y0, midX, y1, arrowScale * 0.85, 34)}
                  {renderSegMidArrow(midX, y1, x1, y1, arrowScale * 0.88, 22)}
                </>
              );
            };

            return (
              <g key={edge.id}>
                {/* 多反应物正交汇合支线（每张反应物卡水平出线至汇合竖线，线段中点置箭头） */}
                {(sortedR.length > 1 || singleRShared) &&
                  sortedR.map((rn) => {
                    const fan = fanOffsetFor(rn.id);
                    const x0 = rn.x + CARD_W;
                    const y0 = rn.y + CARD_H / 2 + fan.offsetY;
                    const bx = (x0 + leftJuncX) / 2;
                    const by = y0;
                    return (
                      <g key={`in-${rn.id}`}>
                        <path
                          d={`M ${x0} ${y0} H ${leftJuncX} V ${effectiveRyMid}`}
                          fill="none"
                          stroke={strokeCol}
                          strokeDasharray={strokeDash}
                          strokeWidth={2}
                        />
                        {!fan.badgeText && renderSegMidArrow(x0, y0, leftJuncX, y0, 0.78, 18)}
                        {!fan.badgeText && renderSegMidArrow(leftJuncX, y0, leftJuncX, effectiveRyMid, 0.75, 42)}
                        {fan.badgeText && (
                          <g>
                            <rect
                              x={bx - 16}
                              y={by - 9}
                              width={32}
                              height={16}
                              rx={4}
                              fill="var(--cb-surface)"
                              stroke={strokeCol}
                              strokeWidth={1.1}
                            />
                            <text
                              x={bx}
                              y={by + 2.5}
                              textAnchor="middle"
                              fontSize="9.5"
                              fontWeight={600}
                              fill={strokeCol}
                            >
                              {fan.badgeText}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                {sortedR.length > 1 &&
                  sortedR.slice(0, -1).map((rn, idx) => {
                    const next = sortedR[idx + 1];
                    const px = (rn.x + next.x) / 2 + CARD_W / 2;
                    const py = (rn.y + CARD_H + next.y) / 2;
                    return (
                      <g key={`rplus-${rn.id}-${next.id}`}>
                        <circle cx={px} cy={py} r={14} fill="var(--cb-surface)" stroke={strokeCol} strokeWidth={1.6} />
                        <text x={px} y={py + 6} textAnchor="middle" fontSize="19" fontWeight={700} fill={strokeCol}>
                          +
                        </text>
                      </g>
                    );
                  })}

                {/* 主反应正交直线干线（展开中间体时拆分为「反应物 ──▸ [中间体] ──▸ 产物」两段正交线） */}
                {Boolean(expandedIntermediateShifts[edge.id]) &&
                (edgeIntermediatesMap.get(edge.id)?.length ?? 0) > 0 ? (() => {
                  const edgeIntsForLine = edgeIntermediatesMap.get(edge.id) ?? [];
                  const intCardCount = edgeIntsForLine[0]?.counterionGraph ? 2 : 1;
                  // 与中间体 DOM 卡片层严格使用同一中心坐标 (mx, my) 与卡片尺寸 (250×212, 双卡间距 44)
                  const cardMx = (rxMax + pxMin) / 2;
                  const cardMy = (ryMid + pyMid) / 2;
                  const intHalfW = 125;
                  const cardLeftX = cardMx - intHalfW;
                  const cardRightX = cardMx + intHalfW;
                  const tsLabelFill = isDirty || isEdgeOpen
                    ? 'var(--cb-arrow-active)'
                    : 'var(--cb-node-border-ts)';

                  if (intCardCount >= 2) {
                    const topCardCy = cardMy - 128;
                    const botCardCy = cardMy + 128;
                    const intLeftJuncX =
                      cardLeftX > leftJuncX + 24
                        ? Math.round(cardLeftX - Math.min(34, (cardLeftX - leftJuncX) * 0.28))
                        : Math.round((leftJuncX + cardLeftX) / 2);
                    const intRightJuncX =
                      rightJuncX > cardRightX + 24
                        ? Math.round(cardRightX + Math.min(34, (rightJuncX - cardRightX) * 0.28))
                        : Math.round((cardRightX + rightJuncX) / 2);
                    const ts1X = (leftJuncX + intLeftJuncX) / 2;
                    const ts1Y = (effectiveRyMid + cardMy) / 2 - 10;
                    const ts2X = (intRightJuncX + rightJuncX) / 2;
                    const ts2Y = (cardMy + pyMid) / 2 - 10;
                    return (
                      <g>
                        {renderOrthoSegment(leftJuncX, effectiveRyMid, intLeftJuncX, cardMy, sw, 0.92)}
                        {[topCardCy, botCardCy].map((cy, idx) => (
                          <g key={`int-in-${idx}`}>
                            <path
                              d={`M ${intLeftJuncX} ${cardMy} V ${cy} H ${cardLeftX}`}
                              fill="none"
                              stroke={strokeCol}
                              strokeDasharray={strokeDash}
                              strokeWidth={2.0}
                            />
                            {renderSegMidArrow(intLeftJuncX, cardMy, intLeftJuncX, cy, 0.78, 36)}
                            {renderSegMidArrow(intLeftJuncX, cy, cardLeftX, cy, 0.8, 16)}
                          </g>
                        ))}
                        <text
                          x={ts1X}
                          y={ts1Y}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight={600}
                          fill={tsLabelFill}
                        >
                          TS1‡
                        </text>
                        {[topCardCy, botCardCy].map((cy, idx) => (
                          <g key={`int-out-${idx}`}>
                            <path
                              d={`M ${cardRightX} ${cy} H ${intRightJuncX} V ${cardMy}`}
                              fill="none"
                              stroke={strokeCol}
                              strokeDasharray={strokeDash}
                              strokeWidth={2.0}
                            />
                            {renderSegMidArrow(cardRightX, cy, intRightJuncX, cy, 0.8, 16)}
                            {renderSegMidArrow(intRightJuncX, cy, intRightJuncX, cardMy, 0.78, 36)}
                          </g>
                        ))}
                        {renderOrthoSegment(intRightJuncX, cardMy, rightJuncX, pyMid, sw, 0.92)}
                        <text
                          x={ts2X}
                          y={ts2Y}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight={600}
                          fill={tsLabelFill}
                        >
                          TS2‡
                        </text>
                      </g>
                    );
                  }

                  const ts1X = (leftJuncX + cardLeftX) / 2;
                  const ts1Y = (effectiveRyMid + cardMy) / 2 - 10;
                  const ts2X = (cardRightX + rightJuncX) / 2;
                  const ts2Y = (cardMy + pyMid) / 2 - 10;
                  return (
                    <g>
                      {renderOrthoSegment(leftJuncX, effectiveRyMid, cardLeftX, cardMy, sw, 0.92)}
                      <text
                        x={ts1X}
                        y={ts1Y}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight={600}
                        fill={tsLabelFill}
                      >
                        TS1‡
                      </text>
                      {renderOrthoSegment(cardRightX, cardMy, rightJuncX, pyMid, sw, 0.92)}
                      <text
                        x={ts2X}
                        y={ts2Y}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight={600}
                        fill={tsLabelFill}
                      >
                        TS2‡
                      </text>
                    </g>
                  );
                })() : arrowKind === 'equilibrium' ? (() => {
                  const isHoriz = Math.abs(pyMid - effectiveRyMid) <= 1.5;
                  const midX = Math.round((leftJuncX + rightJuncX) / 2);
                  const dirShift = pyMid > effectiveRyMid ? 4 : -4;
                  const hitD = isHoriz
                    ? `M ${leftJuncX} ${effectiveRyMid} H ${rightJuncX}`
                    : `M ${leftJuncX} ${effectiveRyMid} H ${midX} V ${pyMid} H ${rightJuncX}`;
                  const topD = isHoriz
                    ? `M ${leftJuncX} ${effectiveRyMid - 4} H ${rightJuncX}`
                    : `M ${leftJuncX} ${effectiveRyMid - 4} H ${midX + dirShift} V ${pyMid - 4} H ${rightJuncX}`;
                  const botD = isHoriz
                    ? `M ${leftJuncX + 6} ${effectiveRyMid + 4} H ${rightJuncX - 2}`
                    : `M ${leftJuncX + 6} ${effectiveRyMid + 4} H ${midX - dirShift} V ${pyMid + 4} H ${rightJuncX - 2}`;
                  return (
                    <g
                      style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenEdgeId(edge.id);
                      }}
                    >
                      <path d={hitD} fill="none" stroke="transparent" strokeWidth={18} />
                      <path d={topD} fill="none" stroke={strokeCol} strokeDasharray={strokeDash} strokeWidth={2.1} markerEnd={markerEnd} />
                      <path d={botD} fill="none" stroke={strokeCol} strokeDasharray={strokeDash} strokeWidth={2.1} markerStart="url(#dag-arrow-rev)" />
                    </g>
                  );
                })() : arrowKind === 'retrosynthesis' ? (() => {
                  const isHoriz = Math.abs(pyMid - effectiveRyMid) <= 1.5;
                  const midX = Math.round((leftJuncX + rightJuncX) / 2);
                  const dirShift = pyMid > effectiveRyMid ? 3.5 : -3.5;
                  const hitD = isHoriz
                    ? `M ${leftJuncX} ${effectiveRyMid} H ${rightJuncX}`
                    : `M ${leftJuncX} ${effectiveRyMid} H ${midX} V ${pyMid} H ${rightJuncX}`;
                  const topD = isHoriz
                    ? `M ${leftJuncX} ${effectiveRyMid - 3.5} H ${rightJuncX - 6}`
                    : `M ${leftJuncX} ${effectiveRyMid - 3.5} H ${midX + dirShift} V ${pyMid - 3.5} H ${rightJuncX - 6}`;
                  const botD = isHoriz
                    ? `M ${leftJuncX} ${effectiveRyMid + 3.5} H ${rightJuncX - 6}`
                    : `M ${leftJuncX} ${effectiveRyMid + 3.5} H ${midX - dirShift} V ${pyMid + 3.5} H ${rightJuncX - 6}`;
                  return (
                    <g
                      style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenEdgeId(edge.id);
                      }}
                    >
                      <path d={hitD} fill="none" stroke="transparent" strokeWidth={18} />
                      <path d={topD} fill="none" stroke={strokeCol} strokeDasharray={strokeDash} strokeWidth={2} />
                      <path d={botD} fill="none" stroke={strokeCol} strokeDasharray={strokeDash} strokeWidth={2} />
                      <path d={`M ${rightJuncX - 10} ${pyMid - 9} L ${rightJuncX + 2} ${pyMid} L ${rightJuncX - 10} ${pyMid + 9}`} fill="none" stroke={strokeCol} strokeWidth={2.2} />
                    </g>
                  );
                })() : (
                  <g
                    style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenEdgeId(edge.id);
                    }}
                  >
                    <path
                      d={
                        Math.abs(pyMid - effectiveRyMid) <= 1.5
                          ? `M ${leftJuncX} ${effectiveRyMid} H ${rightJuncX}`
                          : `M ${leftJuncX} ${effectiveRyMid} H ${Math.round((leftJuncX + rightJuncX) / 2)} V ${pyMid} H ${rightJuncX}`
                      }
                      fill="none"
                      stroke="transparent"
                      strokeWidth={18}
                    />
                    {renderOrthoSegment(
                      leftJuncX,
                      effectiveRyMid,
                      rightJuncX,
                      pyMid,
                      sw,
                      1.05,
                      arrowKind === 'resonance'
                    )}
                  </g>
                )}

                {/* 多产物正交分叉支线 + 同列 "+" 号（每个线段中点放置方向三角箭头） */}
                {sortedP.length > 1 &&
                  sortedP.map((pn) => {
                    const x1 = pn.x;
                    const y1 = pn.y + CARD_H / 2;
                    return (
                      <g key={`out-${pn.id}`}>
                        <path
                          d={`M ${rightJuncX} ${pyMid} V ${y1} H ${x1}`}
                          fill="none"
                          stroke={strokeCol}
                          strokeDasharray={strokeDash}
                          strokeWidth={2.1}
                        />
                        {renderSegMidArrow(rightJuncX, pyMid, rightJuncX, y1, 0.78, 42)}
                        {renderSegMidArrow(rightJuncX, y1, x1, y1, 0.85, 18)}
                      </g>
                    );
                  })}
                {/* 催化剂循环通道：正交直线（左侧向下活化 ▼，右侧向上再生 ▲，箭头严格居中于线段中点） */}
                {(edge.catalysts ?? []).map((cat) => {
                  const cn = nodeMap.get(cat.node_id);
                  if (!cn) return null;
                  const mx = (rxMax + pxMin) / 2;
                  const my = (ryMid + pyMid) / 2;
                  const edgeIntsForCat = edgeIntermediatesMap.get(edge.id) ?? [];
                  const isExpInt =
                    Boolean(expandedIntermediateShifts[edge.id]) && edgeIntsForCat.length > 0;
                  const expHalfH = edgeIntsForCat[0]?.counterionGraph ? 234 : 106;
                  const anchorY = isExpInt ? my - expHalfH : my - 75;
                  const cx = cn.x + CARD_W / 2;
                  const cy = cn.y + CARD_H + 3;
                  const halfSpan = 22;
                  const midLoopY = Math.round((cy + anchorY) / 2);
                  const leftStartX = Math.round(cx - halfSpan);
                  const leftEndX = Math.round(mx - halfSpan);
                  const rightStartX = Math.round(mx + halfSpan);
                  const rightEndX = Math.round(cx + halfSpan);
                  const catColor =
                    isDirty || isEdgeOpen
                      ? 'var(--cb-arrow-active)'
                      : 'var(--cb-node-border-catalyst)';
                  const renderCatMidArrow = (x0: number, y0: number, x1: number, y1: number) => {
                    if (Math.hypot(x1 - x0, y1 - y0) < 18) return null;
                    const ax = (x0 + x1) / 2;
                    const ay = (y0 + y1) / 2;
                    const deg = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
                    return (
                      <polygon
                        points="-4.8,-3.4 4.8,0 -4.8,3.4"
                        fill={catColor}
                        transform={`translate(${ax.toFixed(1)},${ay.toFixed(1)}) rotate(${deg.toFixed(1)})`}
                      />
                    );
                  };
                  const alignedVert = Math.abs(leftStartX - leftEndX) <= 2;
                  const leftLabelX = Math.min(leftStartX, leftEndX) - 10;
                  const rightLabelX = Math.max(rightStartX, rightEndX) + 10;
                  return (
                    <g key={`cat-link-${edge.id}-${cn.id}`}>
                      {/* 左侧向下正交线：催化剂活化/配位进入反应 */}
                      {alignedVert ? (
                        <>
                          <path
                            d={`M ${leftStartX} ${cy} V ${anchorY}`}
                            fill="none"
                            stroke={catColor}
                            strokeWidth={1.9}
                          />
                          {renderCatMidArrow(leftStartX, cy, leftStartX, anchorY)}
                        </>
                      ) : (
                        <>
                          <path
                            d={`M ${leftStartX} ${cy} V ${midLoopY} H ${leftEndX} V ${anchorY}`}
                            fill="none"
                            stroke={catColor}
                            strokeWidth={1.9}
                          />
                          {renderCatMidArrow(leftStartX, cy, leftStartX, midLoopY)}
                          {renderCatMidArrow(leftStartX, midLoopY, leftEndX, midLoopY)}
                          {renderCatMidArrow(leftEndX, midLoopY, leftEndX, anchorY)}
                        </>
                      )}
                      {/* 右侧向上正交线：催化再生返回催化剂 */}
                      {alignedVert ? (
                        <>
                          <path
                            d={`M ${rightStartX} ${anchorY} V ${cy}`}
                            fill="none"
                            stroke={catColor}
                            strokeWidth={1.9}
                          />
                          {renderCatMidArrow(rightStartX, anchorY, rightStartX, cy)}
                        </>
                      ) : (
                        <>
                          <path
                            d={`M ${rightStartX} ${anchorY} V ${midLoopY} H ${rightEndX} V ${cy}`}
                            fill="none"
                            stroke={catColor}
                            strokeWidth={1.9}
                          />
                          {renderCatMidArrow(rightStartX, anchorY, rightStartX, midLoopY)}
                          {renderCatMidArrow(rightStartX, midLoopY, rightEndX, midLoopY)}
                          {renderCatMidArrow(rightEndX, midLoopY, rightEndX, cy)}
                        </>
                      )}
                      {isExpInt && (
                        <>
                          <text
                            x={leftLabelX}
                            y={midLoopY + 3}
                            textAnchor="end"
                            fontSize="10"
                            fontWeight={600}
                            fill={catColor}
                          >
                            活化
                          </text>
                          <text
                            x={rightLabelX}
                            y={midLoopY + 3}
                            textAnchor="start"
                            fontSize="10"
                            fontWeight={600}
                            fill={catColor}
                          >
                            再生
                          </text>
                        </>
                      )}
                    </g>
                  );
                })}
                {sortedP.length > 1 &&
                  sortedP.slice(0, -1).map((pn, idx) => {
                    const next = sortedP[idx + 1];
                    const px = (pn.x + next.x) / 2 + CARD_W / 2;
                    const py = (pn.y + CARD_H + next.y) / 2;
                    return (
                      <g key={`pplus-${pn.id}-${next.id}`}>
                        <circle cx={px} cy={py} r={14} fill="var(--cb-surface)" stroke={strokeCol} strokeWidth={1.6} />
                        <text x={px} y={py + 6} textAnchor="middle" fontSize="19" fontWeight={700} fill={strokeCol}>
                          +
                        </text>
                      </g>
                    );
                  })}
              </g>
            );
          });
          })()}

          {/* 实时拖拽连线预览（从卡片右侧端口拉出） */}
          {wirePreview && (() => {
            const dx = Math.max(48, Math.abs(wirePreview.x2 - wirePreview.x1) * 0.45);
            const wireCol =
              dropTarget?.type === 'edge'
                ? '#f59e0b'
                : dropTarget?.type === 'card'
                  ? '#10b981'
                  : '#38bdf8';
            return (
              <path
                d={`M ${wirePreview.x1} ${wirePreview.y1} C ${wirePreview.x1 + dx} ${wirePreview.y1}, ${wirePreview.x2 - dx} ${wirePreview.y2}, ${wirePreview.x2} ${wirePreview.y2}`}
                fill="none"
                stroke={wireCol}
                strokeWidth={3}
                strokeDasharray="7 5"
                markerEnd="url(#dag-arrow-active)"
              />
            );
          })()}
        </svg>

        {/* 化学计量比已直接同步覆盖至各物质卡片右上角（不再在箭头处重复叠加冗余计量徽章） */}

        {/* 交互式反应边条件与机理下拉触发条（直接内嵌在主画布反应箭头上） */}
        {doc.edges.map((edge) => {
          const rNodes = edge.reactants
            .map((r) => nodeMap.get(r.node_id))
            .filter((n): n is CanvasNode => Boolean(n));
          const pNodes = edge.products
            .map((p) => nodeMap.get(p.node_id))
            .filter((n): n is CanvasNode => Boolean(n));
          if (rNodes.length === 0 || pNodes.length === 0) return null;

          const x1 = Math.max(...rNodes.map((n) => n.x + CARD_W));
          const y1 = rNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / rNodes.length;
          const x2 = Math.min(...pNodes.map((n) => n.x));
          const y2 = pNodes.reduce((s, n) => s + n.y + CARD_H / 2, 0) / pNodes.length;
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const pillSpan = Math.max(40, x2 - x1);
          const pillLeftX = rNodes.length > 1 ? Math.round(x1 + Math.min(25, pillSpan * 0.22)) : x1;
          const pillRightX = pNodes.length > 1 ? Math.round(x2 - Math.min(25, pillSpan * 0.22)) : x2;
          const pillMx = (pillLeftX + pillRightX) / 2;
          const isEdgeOpen = openEdgeId === edge.id;
          const isEdgeDropHover = dropTarget?.type === 'edge' && dropTarget.edgeId === edge.id;
          const edgeHazardWarn = (
            edgeSandboxReports[edge.id] ??
            (rawLastSandboxReport?.edgeIds?.includes(edge.id) ? rawLastSandboxReport : null)
          )?.safetyWarning?.trim() || '';
          const edgeThermo = edgeThermoById[edge.id];
          const edgeInts = edgeIntermediatesMap.get(edge.id) ?? [];
          const hasIntermediates = edgeInts.length > 0;
          const hasSolventConflictNode = [...rNodes, ...pNodes].some(
            (n) => n.node_role === 'solvent_conflict'
          );
          const isExpandedInt = Boolean(expandedIntermediateShifts[edge.id]) && hasIntermediates;
          const primaryInt = edgeInts[0];
          const intCardCount = primaryInt?.counterionGraph ? 2 : 1;
          const intHalfH = intCardCount >= 2 ? 234 : 106;
          // 按反应物当前上下行顺序自动对齐中间体列（例如 苯在上、液溴在下 → 上 Wheland、下 [BrFeCl₃]⁻；反之则自动对调）
          const orderedIntCards = (() => {
            if (!primaryInt) return [];
            const mainCard = {
              key: 'main',
              title: primaryInt.title,
              iupacEn: primaryInt.iupacEn,
              graph: primaryInt.graph,
              hasCarbon: primaryInt.graph.atoms.some((a) => a.atomic_num === 6),
            };
            if (!primaryInt.counterionGraph) return [mainCard];
            const ciCard = {
              key: 'counterion',
              title: primaryInt.counterionTitle || primaryInt.counterionFormula || '配阴离子',
              iupacEn: primaryInt.counterionIupacEn,
              graph: primaryInt.counterionGraph,
              hasCarbon: primaryInt.counterionGraph.atoms.some((a) => a.atomic_num === 6),
            };
            const sortedRByY = [...rNodes].sort((a, b) => a.y - b.y);
            if (sortedRByY.length >= 2) {
              const topHasCarbon = sortedRByY[0].graph.atoms.some((a) => a.atomic_num === 6);
              const bottomHasCarbon = sortedRByY[sortedRByY.length - 1].graph.atoms.some((a) => a.atomic_num === 6);
              if (!topHasCarbon && bottomHasCarbon && mainCard.hasCarbon && !ciCard.hasCarbon) {
                return [ciCard, mainCard];
              }
            }
            return [mainCard, ciCard];
          })();
          // 计算与反应物对应的中间体化学计量比（优先取反应物中显式比例或配平系数的最小正值，避免误标为「足量」）
          const matchedReactantRatio = (() => {
            const ratios = edge.reactants
              .map((r) => {
                const rn = nodeMap.get(r.node_id);
                if (rn && typeof rn.stoich_ratio === 'number' && rn.stoich_ratio > 0) {
                  return rn.stoich_ratio;
                }
                return typeof r.coeff === 'number' && r.coeff > 0 ? r.coeff : 1;
              })
              .filter((v) => Number.isFinite(v) && v > 0);
            if (ratios.length === 0) return 1;
            return Math.min(...ratios);
          })();

          return (
            <React.Fragment key={`edge-pill-group-${edge.id}`}>
            <div
              key={`edge-pill-${edge.id}`}
              style={{
                left: (isExpandedInt ? mx : pillMx) - 100,
                top: isExpandedInt ? my + intHalfH + 12 : my - 12,
                width: 200,
                ...(isExpandedInt ? {} : { transform: 'translateY(-100%)' }),
                ...(isEdgeOpen && !isEdgeDropHover
                  ? {
                      borderColor: 'var(--cb-arrow-active)',
                      boxShadow: '0 0 0 2px color-mix(in srgb, var(--cb-arrow-active) 30%, transparent)',
                    }
                  : isEdgeDropHover
                    ? {}
                    : hasSolventConflictNode
                      ? { borderColor: 'var(--cb-node-border-solvent-conflict)' }
                      : isEffectiveNuclearEdge(edge, nodeMap)
                        ? { borderColor: 'var(--cb-arrow-nuclear)' }
                        : {}),
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                e.stopPropagation();
                setOpenEdgeId(edge.id);
              }}
              className={`absolute rounded-lg border shadow-lg px-2 py-1 text-center cursor-pointer transition-all ${
                isEdgeDropHover
                  ? 'cb-bg-warn-soft cb-border-warn-soft ring-4 cb-ring-accent scale-105 z-30'
                  : isEdgeOpen
                    ? 'bg-slate-900 z-20'
                    : 'bg-slate-900/95 border-slate-700 hover:cb-border-accent-soft z-10'
              }`}
            >
              {edgeThermo && edgeThermo.deltaGKjMol !== null && isExpandedInt && (
                <div
                  title={`${edgeThermo.summary}${edgeThermo.deltaGDaggerKjMol != null ? ` · ΔG‡ ≈ ${edgeThermo.deltaGDaggerKjMol} kJ/mol${edgeThermo.halfLifeLabel ? ` (t½ ${edgeThermo.halfLifeLabel})` : ''}` : ''}`}
                  className={`pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap px-1.5 py-0 rounded-full text-[calc(0.625rem*var(--cb-text-scale))] font-mono border shadow-sm ${
                    edgeThermo.deltaGKjMol < -10
                      ? 'cb-bg-success-soft cb-text-success cb-border-success-soft'
                      : edgeThermo.deltaGKjMol <= 15
                        ? 'cb-bg-warn-soft cb-text-warn cb-border-warn-soft'
                        : 'cb-bg-danger-soft cb-text-danger cb-border-danger-soft'
                  }`}
                >
                  ΔG {edgeThermo.deltaGKjMol > 0 ? '+' : ''}
                  {edgeThermo.deltaGKjMol.toFixed(1)}{' '}
                  kJ/mol ({edgeThermo.source})
                  {edgeThermo.deltaGDaggerKjMol != null && (
                    <>
                      <span className="cb-sep-box mx-1" aria-hidden="true" />
                      ΔG‡ {edgeThermo.deltaGDaggerKjMol.toFixed(0)}
                    </>
                  )}
                </div>
              )}
              {isEdgeDropHover && (
                <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-full cb-bg-warn-solid text-slate-950 font-semibold text-[calc(0.625rem*var(--cb-text-scale))] shadow-lg">
                  松手加入共反应物 (+)
                </div>
              )}
              {edge.stoich_dirty && !isEdgeDropHover && (() => {
                const isMissingReactant =
                  Boolean(edge.missing_reactants && edge.missing_reactants.length > 0) ||
                  Boolean(edge.stoich_warning && edge.stoich_warning.includes('反应物不全'));
                const missingNames = (edge.missing_reactants ?? []).map((m) => m.title).join(nameDisplayLocale === 'en' ? ', ' : '、');
                const pillText = edge.missing_reactants && edge.missing_reactants.length > 0
                  ? (nameDisplayLocale === 'en' ? `Missing reactant · Restore (${missingNames})` : `缺少反应物 · 补齐${missingNames ? `（${missingNames}）` : ''}`)
                  : edge.missing_products && edge.missing_products.length > 0
                    ? (nameDisplayLocale === 'en' ? 'Missing product · Restore' : '缺少产物 · 补齐重算')
                    : edge.stoich_warning
                      ? `${edge.stoich_warning} · ${nameDisplayLocale === 'en' ? 'Recalc' : '点击重算'}`
                      : (nameDisplayLocale === 'en' ? 'Outdated · Recalc' : '待重算 · 点击恢复');
                return (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (edge.missing_reactants && edge.missing_reactants.length > 0) {
                        void restoreMissingEdgeSpecies(edge.id);
                      } else {
                        void recalculateEdgeFromStoich(edge.id);
                      }
                    }}
                    className={`absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 rounded-full border font-medium text-[calc(0.625rem*var(--cb-text-scale))] leading-tight shadow-sm backdrop-blur-sm transition-colors ${
                      isMissingReactant
                        ? 'cb-bg-danger-soft cb-border-danger cb-text-danger hover:brightness-95'
                        : 'cb-bg-warn-soft cb-border-warn cb-text-warn hover:brightness-95'
                    }`}
                    title={
                      edge.stoich_warning ||
                      (nameDisplayLocale === 'en'
                        ? 'Linked species changed or removed — click to restore and re-balance'
                        : '关联物质已移除或化学计量数已变更，点击按最新体系重新配平并恢复实线')
                    }
                  >
                    <span>{pillText}</span>
                  </button>
                );
              })()}
              {(() => {
                const rawLabel = (edge.custom_title || edge.step_label || edge.reagents_text || '未设置条件')
                  .replace(/(?<![↑↓])[↑↓](?![↑↓])/g, '')
                  .trim();
                return (
                  <div
                    className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-slate-100 truncate flex items-center gap-1"
                    title={rawLabel}
                  >
                    <span className="truncate">{rawLabel}</span>
                    {edge.user_edited && (
                      <span className="shrink-0 px-1 py-0 rounded cb-bg-warn-soft border cb-border-warn-soft cb-text-warn text-[calc(0.5625rem*var(--cb-text-scale))] font-medium">
                        已编辑
                      </span>
                    )}
                  </div>
                );
              })()}
              {(() => {
                const textMatch = `${edge.reagents_text ?? ''} ${edge.step_label ?? ''}`.match(/(\d{3})\s*nm/i);
                const inferredNm =
                  isEdgeOpen && sandboxConditions.wavelengthNm
                    ? sandboxConditions.wavelengthNm
                    : textMatch
                      ? Number(textMatch[1])
                      : null;
                const hasPhoton =
                  inferredNm != null ||
                  /h[νv]|光照|光催化|紫外|\buv[abc]?\b/i.test(`${edge.reagents_text ?? ''} ${edge.step_label ?? ''}`);
                if (!hasPhoton) return null;
                const nmVal = inferredNm && inferredNm >= 100 && inferredNm <= 2000 ? inferredNm : null;
                const eV = nmVal ? (1239.84 / nmVal).toFixed(2) : null;
                const kJ = nmVal ? Math.round(119626.57 / nmVal) : null;
                const band = nmVal ? getWavelengthStatusLabel(nmVal) : '光照';
                return (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenEdgeId(edge.id);
                      inspectPhoton({
                        edgeId: edge.id,
                        nm: nmVal,
                        label: (edge.custom_title || edge.step_label || edge.reagents_text || '').trim() || undefined,
                      });
                    }}
                    title={
                      nmVal
                        ? `光化学 / 光催化能量输入：${nmVal} nm · ${band}\n单光子能量 ≈ ${eV} eV（${kJ} kJ/mol）\n点击在扩展信息中打开光谱与波长面板`
                        : '光化学 / 光催化能量输入（hν）· 点击在扩展信息中设置波长'
                    }
                    style={{ borderColor: 'var(--cb-node-border-photon)' }}
                    className="mt-1 w-full flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded-md bg-slate-950/90 border-2 text-[calc(0.6rem*var(--cb-text-scale))] hover:brightness-110 transition-all"
                  >
                    <span
                      className="inline-flex items-center gap-1 shrink-0 font-semibold"
                      style={{ color: 'var(--cb-node-border-photon)' }}
                    >
                      <svg width="20" height="10" viewBox="0 0 20 10" className="shrink-0" aria-hidden="true">
                        <path
                          d="M1 5 Q3.5 1, 6 5 T11 5 T16 5 T19 5"
                          fill="none"
                          stroke="var(--cb-node-border-photon)"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                      </svg>
                      <span>hν</span>
                    </span>
                    <span
                      className="font-mono truncate"
                      style={{ color: 'var(--cb-node-border-photon)' }}
                    >
                      {nmVal ? <CbDotText text={`${nmVal} nm · ${band}`} /> : '光照'}
                    </span>
                  </button>
                );
              })()}
              <div className="mt-0.5 flex items-center justify-between gap-1 whitespace-nowrap text-[calc(0.625rem*var(--cb-text-scale))]">
                <div className="flex items-center gap-1 shrink-0">
                  <span className="font-mono cb-text-accent shrink-0">{edge.yield_percent}%</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {edgeHazardWarn && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenEdgeId(edge.id);
                        openWidget('reaction');
                        setSandboxReportOpen(true);
                        window.setTimeout(() => {
                          document
                            .getElementById('cb-reaction-safety-warning')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }, 60);
                      }}
                      className="inline-flex items-center justify-center px-1 py-0.5 rounded cb-bg-danger-soft cb-text-danger hover:brightness-110 transition-all"
                      title={`高危反应安全提醒（点击跳转查看详情）：${edgeHazardWarn}`}
                      aria-label="高危反应安全提醒"
                    >
                      <svg
                        width="11"
                        height="10"
                        viewBox="0 0 12 11"
                        shapeRendering="geometricPrecision"
                        className="block shrink-0"
                        aria-hidden="true"
                      >
                        <polygon
                          points="6,0.8 11.4,10.2 0.6,10.2"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.25"
                          strokeLinejoin="round"
                        />
                        <line
                          x1="6"
                          y1="4.1"
                          x2="6"
                          y2="7.2"
                          stroke="currentColor"
                          strokeWidth="1.25"
                          strokeLinecap="round"
                        />
                        <circle cx="6" cy="8.75" r="0.7" fill="currentColor" />
                      </svg>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (isEdgeOpen && sandboxReportOpen) {
                        setOpenEdgeId(null);
                        setSandboxReportOpen(false);
                      } else {
                        setOpenEdgeId(edge.id);
                        openWidget('reaction');
                      }
                    }}
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isEdgeOpen ? 'cb-block-active' : 'cb-pill-accent'
                  }`}
                  title="查看反应详情、分步机理、可视化图谱与 3D 动画"
                >
                  <FlaskConical className="w-2.5 h-2.5" />
                  详情
                  <ChevronDown className="w-2.5 h-2.5" />
                </button>
                </div>
              </div>
              {hasIntermediates && (() => {
                const isConcertedEdge =
                  /diels.?alder|周环|协同|环加成|\bSN2\b|\bE2\b/i.test(
                    `${edge.step_label ?? ''} ${edge.reagents_text ?? ''}`
                  ) || edgeInts.every((it) => /过渡态|TS‡|协同/i.test(it.title));
                const intNoun = isConcertedEdge ? '协同过渡态' : '反应中间体';
                return (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleEdgeIntermediateExpansion(edge.id, intCardCount);
                  }}
                  title={
                    isExpandedInt
                      ? `收起${intNoun}并恢复原布局`
                      : `在反应箭头中间展开${intNoun}（反应物 ──▶ [${isConcertedEdge ? 'TS‡' : '中间体'}] ──▶ 产物）`
                  }
                  className="mt-1 w-full inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded cb-bg-warn-soft hover:cb-bg-warn-soft-hover border cb-border-warn-soft cb-text-warn text-[calc(0.6rem*var(--cb-text-scale))] font-medium transition-colors"
                >
                  <span>{isExpandedInt ? `收起${intNoun}` : `查看${intNoun}`}</span>
                  {isExpandedInt ? (
                    <ChevronUp className="w-3 h-3 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3 h-3 shrink-0" />
                  )}
                </button>
                );
              })()}
            </div>

            {/* 内联展开的反应中间体列：纵向堆叠并按行对齐左右反应物/产物（不遮挡上方催化剂） */}
            {isExpandedInt && orderedIntCards.length > 0 && (() => {
              const intW = 250;
              const intH = 212;
              return (
                <div
                  key={`edge-inline-int-${edge.id}`}
                  style={{
                    left: mx - intW / 2,
                    top: my - intHalfH,
                    width: intW,
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute z-20 flex flex-col items-center"
                >
                  {orderedIntCards.map((card, cardIdx) => {
                    const cardSummary = computeSummary(card.graph);
                    return (
                      <React.Fragment key={`${edge.id}-int-${card.key}`}>
                        {cardIdx > 0 && (
                          <div className="h-11 flex items-center justify-center shrink-0">
                            <span
                              style={{
                                borderColor: 'var(--cb-node-border-intermediate)',
                                color: 'var(--cb-node-border-intermediate)',
                              }}
                              className="w-7 h-7 rounded-full bg-slate-950 border font-bold text-base flex items-center justify-center shadow-sm"
                            >
                              +
                            </span>
                          </div>
                        )}
                        <div
                          style={{
                            width: intW,
                            height: intH,
                            ...(inspectedIntermediate?.id === `int-${edge.id}-${card.key}`
                              ? {
                                  borderColor: 'var(--cb-arrow-active)',
                                  boxShadow: '0 0 0 2px color-mix(in srgb, var(--cb-arrow-active) 55%, transparent)',
                                }
                              : { borderColor: 'var(--cb-node-border-intermediate)' }),
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            inspectIntermediate({
                              id: `int-${edge.id}-${card.key}`,
                              title: card.title,
                              iupacEn: card.iupacEn,
                              graph: card.graph,
                            });
                          }}
                          title="点击在右侧扩展信息中查看该中间体的 3D / 波谱 / 量子轨道 / 物化性质"
                          className={`rounded-xl bg-slate-900/95 border-2 border-dashed shadow-xl flex flex-col overflow-hidden cursor-pointer transition-all ${
                            inspectedIntermediate?.id === `int-${edge.id}-${card.key}`
                              ? ''
                              : 'hover:cb-border-accent-soft'
                          }`}
                        >
                          {/* 顶部标题 + 与反应物对应的化学计量比例 */}
                          <div className="h-7 px-2 border-b border-slate-800 bg-slate-950/85 flex items-center justify-between gap-1.5 shrink-0">
                            <span
                              title={card.title}
                              className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold cb-text-warn truncate select-text"
                            >
                              [ {card.title} ]
                            </span>
                            <span
                              title="与参与反应物匹配的化学计量比例（瞬态中间体不计入净物料消耗）"
                              className="px-1.5 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono font-medium border cb-bg-accent-soft cb-border-accent-soft cb-text-accent shrink-0"
                            >
                              ×{matchedReactantRatio}
                            </span>
                          </div>

                          {/* 2D 结构视口（由 MoleculeSvg 内部紧贴包围盒统一绘制 2px 方括号与括号外电荷/‡） */}
                          <div className="flex-1 min-h-0 bg-[#0b1120] relative overflow-hidden">
                            {(() => {
                              const isCardTs = /过渡态|TS‡|协同/i.test(card.title);
                              const intKind = isCardTs ? 'transition_state' : 'intermediate';
                              const intVb = computeGraphViewBox(
                                { graph: card.graph, kind: intKind } as CanvasNode,
                                hydrogenDisplayMode,
                                customAtomDisplay,
                                canvasSpacingScale
                              );
                              return (
                                <svg
                                  viewBox={intVb}
                                  preserveAspectRatio="xMidYMid meet"
                                  className="w-full h-full select-none"
                                >
                                  <MoleculeSvg
                                    graph={card.graph}
                                    renderScale={computeViewBoxRenderScale(intVb, 246, 138)}
                                    typographyScale={canvasSpacingScale}
                                    bracketMode={intKind}
                                    showLonePairs={showLonePairs}
                                    showFormalCharges={showFormalCharges}
                                    showDelocalizedPi={showDelocalizedPi}
                                    aromaticityDisplayStyle={aromaticityDisplayStyle}
                                  />
                                </svg>
                              );
                            })()}
                          </div>

                          {/* 副标题：规范英文系统学名（与反应物/产物卡片规则一致） */}
                          {card.iupacEn && (
                            <div
                              title={card.iupacEn}
                              className="px-2.5 py-0.5 border-t border-slate-800/70 bg-slate-950/60 text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400 truncate select-text shrink-0"
                            >
                              {card.iupacEn}
                            </div>
                          )}

                          {/* 底部分子式 + 分子量（不显示宏观估算相态徽标） */}
                          <div className="h-6 px-2.5 border-t border-slate-800 bg-slate-950/75 flex items-center justify-between gap-1.5 text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-400 shrink-0 select-text">
                            <span className="text-[var(--cb-ink)] font-medium truncate">
                              {formatDisplayFormulaSubscript(card.graph)}
                            </span>
                            <span className="shrink-0">MW {cardSummary.mol_weight.toFixed(2)}</span>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              );
            })()}
            {/* ΔG 热力学徽标（未展开中间体时悬于横向箭头正下方 12px，避免遮挡箭头） */}
            {edgeThermo && edgeThermo.deltaGKjMol !== null && !isExpandedInt && (
              <div
                style={{ left: pillMx, top: my + 12 }}
                title={`${edgeThermo.summary}${edgeThermo.deltaGDaggerKjMol != null ? ` · ΔG‡ ≈ ${edgeThermo.deltaGDaggerKjMol} kJ/mol${edgeThermo.halfLifeLabel ? ` (t½ ${edgeThermo.halfLifeLabel})` : ''}` : ''}`}
                className={`pointer-events-none absolute -translate-x-1/2 whitespace-nowrap px-1.5 py-0 rounded-full text-[calc(0.625rem*var(--cb-text-scale))] font-mono border shadow-sm z-10 ${
                  edgeThermo.deltaGKjMol < -10
                    ? 'cb-bg-success-soft cb-text-success cb-border-success-soft'
                    : edgeThermo.deltaGKjMol <= 15
                      ? 'cb-bg-warn-soft cb-text-warn cb-border-warn-soft'
                      : 'cb-bg-danger-soft cb-text-danger cb-border-danger-soft'
                }`}
              >
                ΔG {edgeThermo.deltaGKjMol > 0 ? '+' : ''}
                {edgeThermo.deltaGKjMol.toFixed(1)}{' '}
                kJ/mol ({edgeThermo.source})
                {edgeThermo.deltaGDaggerKjMol != null && (
                  <>
                    <span className="cb-sep-box mx-1" aria-hidden="true" />
                    ΔG‡ {edgeThermo.deltaGDaggerKjMol.toFixed(0)}
                  </>
                )}
              </div>
            )}
            </React.Fragment>
          );
        })}

        {/* 原料汇总「全部」模式：为独立初始反应物在左侧补齐原料汇总卡片（不污染 doc.nodes，切回「重复/关」即刻消失） */}
        {reagentFeedDisplayMode === 'all' && (() => {
          const productIds = new Set<string>();
          const reactantIds = new Set<string>();
          for (const e of doc.edges) {
            for (const p of e.products) productIds.add(p.node_id);
            for (const r of e.reactants) reactantIds.add(r.node_id);
          }
          const singleFeedCards = doc.nodes.filter(
            (n) =>
              n.node_role !== 'reagent_source' &&
              !n.split_source_id &&
              reactantIds.has(n.id) &&
              !productIds.has(n.id)
          );
          return singleFeedCards.map((n) => {
            const sum = computeSummary(n.graph);
            const stoichText =
              n.stoich_mode === 'excess'
                ? '过量'
                : typeof n.stoich_ratio === 'number' && Number.isFinite(n.stoich_ratio)
                  ? `×${n.stoich_ratio}`
                  : '足量';
            return (
              <div
                key={`virtual-feed-card-${n.id}`}
                style={{
                  left: n.x - CARD_W - 125,
                  top: n.y,
                  width: CARD_W,
                  height: CARD_H,
                  borderColor: 'var(--cb-border)',
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  selectNode(n.id);
                }}
                className="absolute z-10 rounded-xl bg-slate-900/95 border-[1.5px] border-dashed shadow-md flex flex-col overflow-hidden cursor-pointer opacity-95 hover:opacity-100 transition-opacity"
                title={`${n.title} · 原料汇总（点击定位到对应反应物）`}
              >
                <div className="h-8 px-2.5 border-b border-slate-800 bg-slate-950/85 flex items-center justify-between gap-1.5 shrink-0">
                  <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-100 truncate">
                    {n.title}
                  </span>
                  <span className="px-1.5 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono font-medium bg-slate-800 text-slate-300 shrink-0">
                    <CbDotText text={`原料汇总 · ${stoichText}`} />
                  </span>
                </div>
                <div className="flex-1 min-h-0 bg-[#0b1120] relative overflow-hidden">
                  {(() => {
                    const srcVb = computeGraphViewBox(
                      n,
                      hydrogenDisplayMode,
                      customAtomDisplay,
                      canvasSpacingScale
                    );
                    return (
                      <svg
                        viewBox={srcVb}
                        preserveAspectRatio="xMidYMid meet"
                        className="w-full h-full"
                      >
                        <MoleculeSvg
                          graph={n.graph}
                          renderScale={computeViewBoxRenderScale(srcVb, 297, 168)}
                          typographyScale={canvasSpacingScale}
                          showLonePairs={showLonePairs}
                          showFormalCharges={showFormalCharges}
                          showDelocalizedPi={showDelocalizedPi}
                          aromaticityDisplayStyle={aromaticityDisplayStyle}
                          showGasteigerHeatmap={heatmapMode !== 'none'}
                          heatmapMode={heatmapMode}
                        />
                      </svg>
                    );
                  })()}
                </div>
                <div className="h-6 px-2.5 border-t border-slate-800 bg-slate-950/75 flex items-center justify-between gap-1.5 text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-400 shrink-0">
                  <span className="text-[var(--cb-ink)] font-medium truncate">
                    {formatCardFormulaSubscript(n.graph, cardFormulaMode)}
                  </span>
                  <span className="shrink-0">MW {sum.mol_weight.toFixed(2)}</span>
                </div>
              </div>
            );
          });
        })()}

        {/* 分子卡片节点层（支持直接拖卡碰撞混合、右侧端口拉线连线/加共反应物、中间体方括号与自旋标签、视口外裁剪） */}
        {(() => {
          const nuclearNodeIds = new Set<string>();
          const chemicalNodeIds = new Set<string>();
          const catalystNodeIdSet = new Set<string>();
          for (const e of doc.edges) {
            const isNuclearEdge = isEffectiveNuclearEdge(e, nodeMap);
            const bucket = isNuclearEdge ? nuclearNodeIds : chemicalNodeIds;
            for (const r of e.reactants) bucket.add(r.node_id);
            for (const p of e.products) bucket.add(p.node_id);
            if (e.catalysts) {
              for (const c of e.catalysts) catalystNodeIdSet.add(c.node_id);
            }
          }
          // 视口裁剪（缓冲外框 = 桌面 1.5 卡 / 移动端 1.0 卡，容器尺寸未知时不做裁剪）
          const safeZoom = Math.max(0.05, zoom);
          const enableCull = canvasWidthPx > 0 && canvasHeightPx > 0;
          const padFactor = canvasWidthPx < 768 ? 1.0 : 1.5;
          const visMinX = -pan.x / safeZoom - CARD_W * padFactor;
          const visMinY = -pan.y / safeZoom - CARD_H * padFactor;
          const visMaxX = (canvasWidthPx - pan.x) / safeZoom + CARD_W * padFactor;
          const visMaxY = (canvasHeightPx - pan.y) / safeZoom + CARD_H * padFactor;

          return doc.nodes
            .filter((node) => !(reagentFeedDisplayMode === 'off' && node.node_role === 'reagent_source'))
            .map((node) => {
          const isSelected = node.id === activeNodeId || selectedNodeIds.includes(node.id);
          const isMultiPicked = selectedNodeIds.includes(node.id);
          const isIntermediate = node.kind === 'intermediate';
          const isTs = node.kind === 'transition_state';
          const isSolventConflict = node.node_role === 'solvent_conflict';
          const isCatalystNode =
            catalystNodeIdSet.has(node.id) ||
            node.node_role === 'ephemeral_catalyst';
          const isPureNuclideOrParticle = isPureNuclideOrParticleGraph(node.graph);
          const isNuclearNode = nuclearNodeIds.has(node.id) || isPureNuclideOrParticle;
          // 上下文着色：核素/粒子卡进入普通化学反应时临时跟随化学色（蓝），脱离后恢复核反应红；
          // 普通化学物质参与核反应时临时变为核反应红；特殊卡片（中间体/TS/催化剂/溶剂冲突）保留自身语义色。
          const inNuclearReaction = nuclearNodeIds.has(node.id);
          const inChemicalReaction = chemicalNodeIds.has(node.id);
          const isNuclearStyled = isPureNuclideOrParticle ? !inChemicalReaction : inNuclearReaction;
          const summary = computeSummary(node.graph);
          const isDraggingThis = draggingNodeId === node.id;
          const cardDrop =
            dropTarget?.type === 'card' && dropTarget.nodeId === node.id ? dropTarget : null;
          const isInViewport =
            !enableCull ||
            isSelected ||
            isDraggingThis ||
            Boolean(cardDrop) ||
            (node.x + CARD_W >= visMinX &&
              node.x <= visMaxX &&
              node.y + CARD_H >= visMinY &&
              node.y <= visMaxY);
    const isRadicalNode =
      !isIntermediate &&
      !isTs &&
      !node.graph.atoms.some((a) => a.atomic_num <= 0) &&
      node.graph.atoms.some((a) => (a.radical_electrons ?? 0) > 0);
    const semanticBorderColor = isSolventConflict
            ? 'var(--cb-node-border-solvent-conflict)'
            : isTs
              ? 'var(--cb-node-border-ts)'
              : isIntermediate || isRadicalNode
                ? 'var(--cb-node-border-intermediate)'
                : isCatalystNode
                  ? 'var(--cb-node-border-catalyst)'
                  : isNuclearStyled
                    ? 'var(--cb-arrow-nuclear)'
                    : 'var(--cb-node-border-normal)';
          const selectionShadow = cardDrop
            ? undefined
            : isMultiPicked && selectedNodeIds.length >= 2
              ? '0 0 0 2.5px var(--cb-arrow-active)'
              : isSelected
                ? '0 0 0 2px color-mix(in srgb, var(--cb-arrow-active) 55%, transparent)'
                : isSolventConflict
                  ? '0 0 0 1px color-mix(in srgb, var(--cb-node-border-solvent-conflict) 45%, transparent)'
                  : undefined;

          return (
            <div
              key={node.id}
              style={{
                left: node.x,
                top: node.y,
                width: CARD_W,
                height: CARD_H,
                contain: 'layout style',
                zIndex: isDraggingThis ? 40 : cardDrop ? 30 : 10,
                // 选中色对任何卡片类型都优先于语义边框色（催化剂/中间体/TS/溶剂冲突/核素均适用）
                borderColor: cardDrop
                  ? undefined
                  : isSelected
                    ? 'var(--cb-arrow-active)'
                    : semanticBorderColor,
                boxShadow: selectionShadow,
              }}
              onContextMenu={(e) => {
                const selText = window.getSelection()?.toString().trim() ?? '';
                if (selText.length > 0) return;
                e.preventDefault();
                e.stopPropagation();
                if (!selectedNodeIds.includes(node.id)) {
                  selectNode(node.id);
                }
                const w = clientToWorld(e.clientX, e.clientY);
                setCanvasCtxMenu({
                  clientX: e.clientX,
                  clientY: e.clientY,
                  worldX: Math.round(w.x),
                  worldY: Math.round(w.y),
                  nodeId: node.id,
                  edgeId: null,
                });
              }}
              onPointerDown={(e) => {
                if (e.button === 2) return;
                e.stopPropagation();
                setCanvasCtxMenu(null);
                if (e.shiftKey) {
                  toggleNodeSelection(node.id, true);
                  return;
                }
                const alreadyInMulti = selectedNodeIds.includes(node.id) && selectedNodeIds.length > 1;
                if (!alreadyInMulti) {
                  selectNode(node.id);
                }
                setUnmatchedMixPrompt(null);
                const batchOrig = alreadyInMulti
                  ? doc.nodes
                      .filter((n) => selectedNodeIds.includes(n.id))
                      .map((n) => ({ nodeId: n.id, x: n.x, y: n.y }))
                  : [{ nodeId: node.id, x: node.x, y: node.y }];
                nodeDragRef.current = {
                  nodeId: node.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: node.x,
                  origY: node.y,
                  batchOrig,
                  moved: false,
                };
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                openNodeEditor(node.id);
              }}
              className={`group absolute rounded-xl bg-slate-900/95 shadow-xl flex flex-col overflow-visible cursor-grab active:cursor-grabbing transition-shadow ${
                isIntermediate || isSolventConflict
                  ? 'border-2 border-dashed'
                  : isTs || isCatalystNode
                    ? 'border-2'
                    : 'border-[1.5px]'
              } ${
                cardDrop?.mode === 'mix'
                  ? 'cb-border-success-soft ring-4 cb-ring-accent'
                  : cardDrop?.mode === 'connect'
                    ? 'cb-border-accent-soft ring-4 cb-ring-accent'
                    : ''
              } ${isDraggingThis ? 'opacity-90 shadow-2xl' : ''}`}
            >
              {/* 碰撞混合 / 端口连线悬停浮标 */}
              {cardDrop && (
                <div
                  className={`pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-0.5 rounded-full font-semibold text-[calc(0.6875rem*var(--cb-text-scale))] shadow-lg z-40 ${
                    cardDrop.mode === 'mix'
                      ? 'cb-bg-success-solid text-slate-950'
                      : 'cb-bg-accent-solid text-slate-950'
                  }`}
                >
                  {cardDrop.mode === 'mix'
                    ? `松手碰撞自动推演：+ ${node.title}`
                    : `松手建立反应连线 → ${node.title}`}
                </div>
              )}

              {/* 右侧直接连线端口（拖到另一张卡片建连线；拖到反应箭头加共反应物；单击延伸下一步） */}
              <button
                type="button"
                title="拖到另一张卡片建立反应连线；拖到已有反应箭头加入共反应物 (+)；单击直接延伸下一步"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  selectNode(node.id);
                  setUnmatchedMixPrompt(null);
                  portDragRef.current = {
                    fromNodeId: node.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startX: node.x + CARD_W,
                    startY: node.y + CARD_H / 2,
                    moved: false,
                  };
                }}
                onClick={(e) => e.stopPropagation()}
                className="absolute -right-2.5 top-1/2 -translate-y-1/2 z-20 w-5 h-5 rounded-full bg-slate-900 border-2 cb-border-accent-soft hover:cb-border-warn-soft hover:cb-bg-warn-soft-hover hover:text-slate-950 cb-text-accent shadow-md flex items-center justify-center transition-all opacity-75 group-hover:opacity-100 hover:scale-115 cursor-crosshair"
              >
                <ArrowRight className="w-2.5 h-2.5" />
              </button>

              {/* 内部裁剪容器 */}
              <div className="flex-1 min-h-0 flex flex-col rounded-xl overflow-hidden">
                {/* 卡片头 */}
                <div className="h-8 px-2 border-b border-slate-800 flex items-center justify-between gap-1 bg-slate-950/80 shrink-0">
                  <div className="min-w-0 flex items-center gap-1">
                    <button
                      type="button"
                      title="多选加入反应推演/批量操作（或 Shift+点击 / 框选）"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleNodeSelection(node.id, true);
                      }}
                      className={`p-0.5 rounded shrink-0 ${
                        isMultiPicked ? 'cb-text-success' : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {isMultiPicked ? <CheckSquare className="w-3 h-3" /> : <Square className="w-3 h-3" />}
                    </button>
                      {(() => {
                        const resolvedCardName = resolveCardNames(node, nameDisplayLocale);
                        const cleanNodeTitle = resolvedCardName.title
                          .replace(/^(?:配阴离子|反应物|产物|副产物)\s+/u, '')
                          .replace(/\s*[（(](?:自由基|radical)[）)]\s*/giu, '')
                          .trim();
                        const alreadyBracketed = /^\[.+\][⁰¹²³⁴⁵⁶⁷⁸⁹+\-⁺⁻]*$/u.test(cleanNodeTitle);
                        const displayNodeTitle =
                          isIntermediate || isTs
                            ? `${alreadyBracketed ? cleanNodeTitle : `[ ${cleanNodeTitle} ]`}${isTs ? '‡' : ''}`
                            : cleanNodeTitle;
                        const distinctCommon = formatDistinctCommonName(
                          node.common_name,
                          cleanNodeTitle,
                          node.iupac_en
                        );
                        return (
                          <span
                            onPointerDown={(e) => e.stopPropagation()}
                            title={[
                              cleanNodeTitle,
                              distinctCommon ?? '',
                              node.iupac_en ?? '',
                              node.inchikey ? `InChIKey: ${node.inchikey}` : '',
                            ]
                              .filter(Boolean)
                              .join('\n')}
                            className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-200 truncate select-text cursor-text"
                          >
                            {displayNodeTitle}
                          </span>
                        );
                      })()}
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {isSolventConflict ? (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          normalizeNodeRole(node.id);
                        }}
                        title="溶剂副反应预警卡片（点击或复制后转为常规反应物卡片）"
                        className="px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-semibold border cb-bg-danger-soft hover:cb-bg-danger-soft-hover cb-border-danger-soft cb-text-danger"
                      >
                        溶剂
                      </button>
                    ) : isCatalystNode ? (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          normalizeNodeRole(node.id);
                        }}
                        title="催化反应催化剂（不参与化学计量消耗，单独显示在反应箭头正上方；选中后可通过「清除标记」或复制转为常规反应物）"
                        className="px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-semibold border cb-bg-success-soft cb-border-success-soft cb-text-success"
                      >
                        催化剂
                      </button>
                    ) : editingRatioNodeId === node.id ? (
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        autoFocus
                        value={ratioDraft}
                        placeholder="足量"
                        title="输入分子数量比例（留空回车恢复默认足量）"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setRatioDraft(e.target.value)}
                        onBlur={() => {
                          const v = parseFloat(ratioDraft.trim());
                          setNodeStoichRatio(node.id, Number.isFinite(v) && v > 0 ? v : null);
                          setEditingRatioNodeId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const v = parseFloat(ratioDraft.trim());
                            setNodeStoichRatio(node.id, Number.isFinite(v) && v > 0 ? v : null);
                            setEditingRatioNodeId(null);
                          } else if (e.key === 'Escape') {
                            setEditingRatioNodeId(null);
                          }
                        }}
                        className="w-12 px-1 py-0.5 rounded bg-slate-950 border cb-border-accent-soft text-[calc(0.625rem*var(--cb-text-scale))] cb-text-accent focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        title={
                          typeof node.stoich_ratio === 'number' && node.stoich_ratio > 0
                            ? `当前反应分子比例：×${node.stoich_ratio}，点击修改数字`
                            : node.stoich_mode === 'excess'
                              ? '过量：推动平衡向右，点击切换为足量'
                              : '足量：按配平系数恰好反应完，点击切换为过量'
                        }
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (typeof node.stoich_ratio === 'number' && node.stoich_ratio > 0) {
                            // 有具体比例：打开输入框修改
                            setRatioDraft(String(node.stoich_ratio));
                            setEditingRatioNodeId(node.id);
                            return;
                          }
                          // 足量 <-> 过量 循环
                          setNodeStoichMode(node.id, node.stoich_mode === 'excess' ? 'stoichiometric' : 'excess');
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          // 双击：输入具体比例
                          setRatioDraft(
                            typeof node.stoich_ratio === 'number' && node.stoich_ratio > 0
                              ? String(node.stoich_ratio)
                              : ''
                          );
                          setEditingRatioNodeId(node.id);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-medium border transition-colors ${
                          typeof node.stoich_ratio === 'number' && node.stoich_ratio > 0
                            ? 'cb-bg-accent-soft cb-border-accent-soft cb-text-accent hover:cb-bg-accent-soft-hover'
                            : node.stoich_mode === 'excess'
                              ? 'cb-bg-warn-soft cb-border-warn-soft cb-text-warn hover:cb-bg-warn-soft-hover'
                              : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:cb-text-warn hover:cb-border-warn-soft'
                        }`}
                      >
                        {typeof node.stoich_ratio === 'number' && node.stoich_ratio > 0
                          ? `×${node.stoich_ratio}`
                          : node.stoich_mode === 'excess'
                            ? (nameDisplayLocale === 'en' ? 'Excess' : '过量')
                            : (nameDisplayLocale === 'en' ? 'Auto' : '足量')}
                      </button>
                    )}
                    <button
                      type="button"
                      title="进入 2D 编辑与弯箭头推演"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        openNodeEditor(node.id);
                      }}
                      className="p-1 rounded text-slate-400 hover:cb-text-success hover:bg-slate-800"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="删除节点"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteNode(node.id);
                      }}
                      className="p-1 rounded text-slate-500 hover:cb-text-danger hover:bg-slate-800"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* 极简静态 SVG 预览（方括号与括号外电荷由 MoleculeSvg 按紧贴包围盒 2px 统一渲染） */}
                <div className="flex-1 bg-[#0b1120] relative overflow-hidden">
                  {(() => {
                    const cleanSpinLabel = sanitizeNodeSpinLabel(node.spin_label);
                    return cleanSpinLabel ? (
                      <span className="pointer-events-none absolute left-3 top-1.5 z-10 px-1.5 py-0.5 rounded cb-bg-warn-soft border cb-border-warn-soft text-[calc(0.5625rem*var(--cb-text-scale))] font-medium cb-text-warn">
                        {cleanSpinLabel}
                      </span>
                    ) : null;
                  })()}
                  {node.graph.atoms.length > 0 && (() => {
                    // 亚原子粒子 / 单核素无需 2D/3D 构象优化，直接视为已优化
                    const optStatus = isPureNuclideOrParticle
                      ? 'optimized'
                      : nodeOptStatusById[node.id] ??
                        (isNodeAlreadyOptimized(node) ? 'optimized' : 'unoptimized');
                    const optCls =
                      optStatus === 'optimizing'
                        ? 'cb-bg-warn-soft cb-border-warn-soft cb-text-warn'
                        : optStatus === 'optimized'
                          ? 'cb-bg-success-soft cb-border-success-soft cb-text-success'
                          : 'bg-slate-800/80 border-slate-700 text-slate-400';
                    const optLabel =
                      optStatus === 'optimizing'
                        ? (nameDisplayLocale === 'en' ? 'Opt…' : '优化中')
                        : optStatus === 'optimized'
                          ? (nameDisplayLocale === 'en' ? 'Opt' : '已优化')
                          : (nameDisplayLocale === 'en' ? 'Unopt' : '未优化');
                    return (
                      <span
                        className={`pointer-events-none absolute right-2 bottom-1.5 z-10 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[calc(0.5625rem*var(--cb-text-scale))] font-medium ${optCls}`}
                      >
                        {optStatus === 'optimizing' && (
                          <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
                        )}
                        {optLabel}
                      </span>
                    );
                  })()}
                  {node.graph.atoms.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-500">
                      双击绘制结构
                    </div>
                  ) : !isInViewport ? (
                    <div className="h-full flex items-center justify-center text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-600/80">
                      {summary.formula}
                    </div>
                  ) : (() => {
                    const effFlags = resolveAtomDisplayFlags(hydrogenDisplayMode, customAtomDisplay);
                    const superatomMode: 'smart' | 'aggressive' = hydrogenDisplayMode === 'none' ? 'aggressive' : 'smart';
                    const isSuperatomExpandedByUser = Boolean(expandedSuperatomNodeIds[node.id]);
                    const canAbbreviateGlobally = Boolean(effFlags.abbreviateSuperatoms);
                    const superatomPreview = canAbbreviateGlobally
                      ? detectSuperatomReportForDisplay(node.graph, {
                          enabled: true,
                          mode: superatomMode,
                          enabledAbbrs: enabledSuperatoms,
                          expandAromatic: showDelocalizedPi && superatomMode === 'smart',
                          expandAll: heatmapMode !== 'none' && superatomMode === 'smart',
                        })
                      : null;
                    const displayContractedGraph =
                      canAbbreviateGlobally && !isSuperatomExpandedByUser && superatomPreview && (superatomPreview.hits.length > 0 || superatomPreview.standaloneLabel)
                        ? contractGraphForSuperatomsDisplay(node.graph, {
                            enabled: true,
                            mode: superatomMode,
                            enabledAbbrs: enabledSuperatoms,
                            expandAromatic: showDelocalizedPi && superatomMode === 'smart',
                            expandAll: heatmapMode !== 'none' && superatomMode === 'smart',
                          }).graph
                        : node.graph;
                    const cardVb = computeGraphViewBox(
                      displayContractedGraph === node.graph ? node : { ...node, graph: displayContractedGraph },
                      hydrogenDisplayMode,
                      customAtomDisplay,
                      canvasSpacingScale,
                      {
                        showDelocalizedPi: showDelocalizedPi && heatmapMode === 'none' && !superatomPreview?.standaloneLabel,
                        aromaticityDisplayStyle,
                        showLonePairs,
                        showFormalCharges,
                        showHbdHbaBadges,
                      }
                    );
                    return (
                      <svg
                        viewBox={cardVb}
                        preserveAspectRatio="xMidYMid meet"
                        className="w-full h-full select-none"
                      >
                        <MoleculeSvg
                          graph={node.graph}
                          renderScale={computeViewBoxRenderScale(cardVb, 297, 168)}
                          typographyScale={canvasSpacingScale}
                          isNuclearContext={isNuclearNode}
                          forceExpandSuperatoms={isSuperatomExpandedByUser}
                          bracketMode={
                            isTs
                              ? 'transition_state'
                              : isIntermediate
                                ? 'intermediate'
                                : node.structure_kind === 'polymer'
                                  ? 'polymer'
                                  : 'auto'
                          }
                          showLonePairs={showLonePairs}
                          showFormalCharges={showFormalCharges}
                          showDelocalizedPi={showDelocalizedPi}
                          aromaticityDisplayStyle={aromaticityDisplayStyle}
                          showGasteigerHeatmap={heatmapMode !== 'none'}
                          heatmapMode={heatmapMode}
                          showHbdHbaBadges={showHbdHbaBadges}
                          showCipLabels={showCipLabels}
                          cipAtoms={
                            showCipLabels
                              ? (cardCipAnalyses[`${node.id}:${node.graph.revision ?? 0}:${node.graph.atoms.length}:${node.graph.bonds.length}`]?.cipAtoms ??
                                (isSelected ? activeOclAnalysis?.cipAtoms : undefined))
                              : undefined
                          }
                          cipBonds={
                            showCipLabels
                              ? (cardCipAnalyses[`${node.id}:${node.graph.revision ?? 0}:${node.graph.atoms.length}:${node.graph.bonds.length}`]?.cipBonds ??
                                (isSelected ? activeOclAnalysis?.cipBonds : undefined))
                              : undefined
                          }
                          highlightedAtomIds={isSelected ? highlightedAtomIds : undefined}
                        />
                      </svg>
                    );
                  })()}
                </div>

                {/* 卡片副标题（按默认语言优先常用/系统名；不再显示“俗称”前缀） */}
                {(() => {
                  const resolvedCardName = resolveCardNames(node, nameDisplayLocale);
                  const formattedSubtitle = resolvedCardName.subtitle
                    ? formatIupacDisplaySuperscripts(resolvedCardName.subtitle)
                    : undefined;
                  if (!formattedSubtitle) return null;
                  return (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      title={formattedSubtitle}
                      className="px-2.5 py-0.5 border-t border-slate-800/70 bg-slate-950/60 text-[calc(0.5625rem*var(--cb-text-scale))] leading-tight text-slate-400 break-words line-clamp-2 select-text cursor-text shrink-0"
                    >
                      {formattedSubtitle}
                    </div>
                  );
                })()}

                {/* 底部理化摘要 + 实时温度/溶剂相态（瞬态中间体、过渡态与亚原子粒子不显示宏观相态估算值） */}
                {(() => {
                  void physchemGnnVersion;
                  const isSubatomicParticle = node.graph.atoms.some((a) => a.atomic_num <= 0);
                  const physState =
                    !isIntermediate && !isTs && !isSubatomicParticle && node.graph.atoms.length > 0
                      ? resolvePhysicalState(node.graph, sandboxConditions.tempK, sandboxConditions.solvent, node.title)
                      : null;
                  const phaseCls =
                    physState?.state === 'g'
                      ? 'cb-bg-accent-soft cb-border-accent-soft cb-text-accent'
                      : physState?.state === 'aq'
                        ? 'cb-bg-success-soft cb-border-success-soft cb-text-success'
                        : physState?.state === 'l'
                          ? 'cb-bg-kinetics-soft cb-border-kinetics-soft cb-text-kinetics'
                          : 'cb-bg-warn-soft cb-border-warn-soft cb-text-warn';
                  const effectiveMode: CardFormulaMode = nodeFormulaModes[node.id] ?? cardFormulaMode;
                  const saFlags = resolveAtomDisplayFlags(hydrogenDisplayMode, customAtomDisplay);
                  const saMode: 'smart' | 'aggressive' = hydrogenDisplayMode === 'none' ? 'aggressive' : 'smart';
                  const saExpanded = Boolean(expandedSuperatomNodeIds[node.id]);
                  const saContracted = saFlags.abbreviateSuperatoms
                    ? contractGraphForSuperatomsDisplay(node.graph, {
                        enabled: true,
                        mode: saMode,
                        enabledAbbrs: enabledSuperatoms,
                        expandAromatic: showDelocalizedPi && saMode === 'smart',
                        expandAll: heatmapMode !== 'none' && saMode === 'smart',
                      })
                    : null;
                  const hasSaHits = Boolean(saContracted && (saContracted.contractedCount > 0 || saContracted.standaloneLabel));
                  const saOverride = (() => {
                    if (!hasSaHits || saExpanded || !saContracted || effectiveMode !== 'condensed') return null;
                    if (saContracted.standaloneLabel) return { standaloneLabel: saContracted.standaloneLabel };
                    return { contractedGraph: saContracted.graph };
                  })();
                  const formulaText =
                    node.structure_kind === 'polymer' && node.formula_unit
                      ? node.formula_unit
                      : formatCardFormulaSubscript(node.graph, effectiveMode, saOverride) || '空';
                  const isFormulaExpanded = expandedFormulaNodeId === node.id;
                  return (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      className={`relative px-2.5 border-t border-slate-800 bg-slate-950/70 flex ${
                        isFormulaExpanded ? 'flex-col py-1 gap-1' : 'h-6 items-center justify-between gap-1.5'
                      } text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-slate-400 shrink-0 select-text`}
                    >
                      <div className={`flex ${isFormulaExpanded ? 'items-start' : 'items-center'} gap-1 min-w-0 w-full`}>
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedFormulaNodeId((prev) => (prev === node.id ? null : node.id));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setExpandedFormulaNodeId((prev) => (prev === node.id ? null : node.id));
                            }
                          }}
                          title="单击展开完整结构简式并切换显示模式（结构简式 / 分子式 / 实验式），再次单击收回"
                          className={`text-[var(--cb-ink)] font-medium cursor-pointer hover:text-[var(--cb-accent)] transition-colors ${
                            isFormulaExpanded ? 'whitespace-normal break-all leading-snug' : 'truncate'
                          }`}
                        >
                          {formulaText}
                        </span>
                        {hasSaHits && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleNodeSuperatomExpanded(node.id);
                            }}
                            title={
                              saExpanded
                                ? (nameDisplayLocale === 'en' ? 'Collapse to abbreviated superatom labels' : '收起为超原子缩写')
                                : (nameDisplayLocale === 'en' ? 'Expand full atomic structure' : '展开完整原子结构')
                            }
                            style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
                            className="inline-flex items-center justify-center w-3.5 h-3.5 rounded border text-[10px] leading-none font-mono font-bold text-[var(--cb-ink)] hover:border-[var(--cb-accent)] hover:text-[var(--cb-accent)] shrink-0 transition-colors"
                          >
                            {saExpanded ? '−' : '+'}
                          </button>
                        )}
                        {cardShowHillFormula && summary.formula && (
                          <span className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-500 shrink-0">
                            [{summary.formula}]
                          </span>
                        )}
                        {!isFormulaExpanded && physState && (
                          <span
                            title={`${physState.labelZh} · ${physState.sourceLabel}（${physState.reason}）`}
                            className={`px-1 py-0 rounded border font-sans text-[calc(0.5625rem*var(--cb-text-scale))] font-medium shrink-0 ${phaseCls}`}
                          >
                            {physState.badge}{' '}
                            {nameDisplayLocale === 'en'
                              ? (physState.sourceLabel === '实测值' ? 'Exp.' : physState.sourceLabel === '估算值' ? 'Est.' : physState.sourceLabel)
                              : physState.sourceLabel}
                          </span>
                        )}
                      </div>
                      {!isFormulaExpanded && cardShowMw && (
                        <span className="shrink-0">MW {summary.mol_weight.toFixed(2)}</span>
                      )}
                      {isFormulaExpanded && (
                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-800/70 w-full font-sans">
                          <div className="inline-flex items-center gap-0.5">
                            {([
                              ['condensed', nameDisplayLocale === 'en' ? 'Condensed' : '结构简式'],
                              ['molecular', nameDisplayLocale === 'en' ? 'Formula' : '分子式'],
                              ['empirical', nameDisplayLocale === 'en' ? 'Empirical' : '实验式'],
                            ] as const).map(([mVal, mLabel]) => (
                              <button
                                key={mVal}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setNodeFormulaModes((prev) => ({ ...prev, [node.id]: mVal }));
                                }}
                                className={`px-1.5 py-0.5 text-[10px] rounded transition-colors ${
                                  effectiveMode === mVal
                                    ? 'bg-[var(--cb-accent)] text-white font-semibold'
                                    : 'bg-slate-800/70 text-slate-300 hover:bg-slate-700'
                                }`}
                              >
                                {mLabel}
                              </button>
                            ))}
                          </div>
                          {cardShowMw && (
                            <span className="font-mono text-[10px] text-slate-400 shrink-0">
                              MW {summary.mol_weight.toFixed(2)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        });
        })()}
        {/* 矩形框选区域 */}
        {marqueeBox && (
          <div
            className="pointer-events-none absolute border-2 cb-border-accent-soft rounded-sm z-50"
            style={{
              left: Math.min(marqueeBox.x0, marqueeBox.x1),
              top: Math.min(marqueeBox.y0, marqueeBox.y1),
              width: Math.abs(marqueeBox.x1 - marqueeBox.x0),
              height: Math.abs(marqueeBox.y1 - marqueeBox.y0),
              backgroundColor: 'color-mix(in srgb, var(--cb-accent) 10%, transparent)',
            }}
          />
        )}

        {/* 化学计量比原地行内编辑器 */}
        {editingStoichBadge && (
          <form
            data-layer="overlay"
            style={{ left: editingStoichBadge.x, top: editingStoichBadge.y }}
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const v = parseFloat(editingStoichBadge.coeff);
              if (!Number.isNaN(v) && v > 0) {
                void updateEdgeStoichEntry(
                  editingStoichBadge.edgeId,
                  editingStoichBadge.side,
                  editingStoichBadge.nodeId,
                  { coeff: v }
                );
              }
              setEditingStoichBadge(null);
            }}
            className="absolute z-50 flex items-center gap-1 p-1 rounded-lg bg-slate-900 border cb-border-accent-soft shadow-2xl text-xs"
          >
            <span className="text-slate-400 px-1">系数</span>
            <input
              autoFocus
              type="number"
              step="any"
              min="0.01"
              value={editingStoichBadge.coeff}
              onChange={(e) =>
                setEditingStoichBadge({ ...editingStoichBadge, coeff: e.target.value })
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') setEditingStoichBadge(null);
              }}
              className="w-14 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 cb-text-accent font-mono focus:outline-none"
            />
            <button
              type="submit"
              className="cb-btn-primary px-2 py-0.5 rounded font-semibold"
            >
              确定
            </button>
          </form>
        )}
      </div>

      {/* 选中悬浮快捷操作条（框选 ≥1 个物质，或选中反应边时均显示） */}
      {(() => {
        const validSelectedIds = selectedNodeIds.filter((id) => doc.nodes.some((n) => n.id === id));
        const isEdgeSelectionMode = Boolean(selectedEdge) && validSelectedIds.length === 0;
        const selectedNodesForBar = doc.nodes.filter((n) => validSelectedIds.includes(n.id));
        const catalystNodeIdSet = new Set<string>();
        for (const e of doc.edges) {
          for (const c of e.catalysts ?? []) {
            catalystNodeIdSet.add(c.node_id);
          }
        }
        const isMarkedNonStandard = (n: (typeof selectedNodesForBar)[number]) =>
          !isPureNuclideOrParticleGraph(n.graph) &&
          Boolean(
            (n.node_role && n.node_role !== 'normal') ||
              catalystNodeIdSet.has(n.id) ||
              n.kind === 'intermediate' ||
              n.kind === 'transition_state'
          );
        const allSelectedMarked =
          selectedNodesForBar.length > 0 && selectedNodesForBar.every(isMarkedNonStandard);
        const openEdgeConflictNode =
          isEdgeSelectionMode && selectedEdge
            ? selectedEdge.reactants
                .map((r) => doc.nodes.find((n) => n.id === r.node_id))
                .find((n) => n?.node_role === 'solvent_conflict')
            : undefined;
        const isSolventConflictEdge = Boolean(openEdgeConflictNode);
        if (validSelectedIds.length === 0 && !selectedEdge) return null;
        return (
        <div
          ref={conditionBarRef}
          data-layer="overlay"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="cb-bauhaus-card cb-selection-bar absolute top-3 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center max-w-[96vw] gap-1.5 px-3 py-1.5 bg-slate-900 text-xs"
        >
          {/* 第一行：多选/反应操作 + 当量 + 溶剂 + 恢复足量 + 清空 */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span className="cb-text-accent font-semibold px-1">
              {isEdgeSelectionMode ? '已选中反应' : `已框选 ${validSelectedIds.length} 项`}
            </span>
            <button
              type="button"
              onClick={() => {
                const targetIds = isEdgeSelectionMode && selectedEdge
                  ? selectedEdge.reactants.map((r) => r.node_id)
                  : validSelectedIds;
                if (targetIds.length === 0) return;
                void deduceSandboxReactionOnCanvas(targetIds).then((res) => {
                  window.setTimeout(() => {
                    const latestDoc = useWorkspaceStore.getState().doc;
                    const focusIds = new Set<string>(
                      res.focusNodeIds && res.focusNodeIds.length > 0
                        ? res.focusNodeIds
                        : targetIds
                    );
                    const focusNodes = latestDoc.nodes.filter((n) => focusIds.has(n.id));
                    if (focusNodes.length > 0) {
                      const minX = Math.min(...focusNodes.map((n) => n.x));
                      const maxX = Math.max(...focusNodes.map((n) => n.x + CARD_W));
                      const minY = Math.min(...focusNodes.map((n) => n.y));
                      const maxY = Math.max(...focusNodes.map((n) => n.y + CARD_H));
                      fitBoundsToViewport({ minX, maxX, minY, maxY });
                    }
                  }, 30);
                  if (res.matched && res.atlasId) {
                    setAtlasModalId(res.atlasId);
                  }
                });
              }}
              className="cb-btn-primary inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold"
              title="按当前条件推演并新生成一组反应与产物卡片（保留画布原有反应）"
            >
              <Sparkles className="w-3 h-3" />
              {nameDisplayLocale === 'en' ? 'Predict' : '自动推演'}
            </button>
            {/* 自适应蓝色主操作按钮（5 态合一）：溶剂冲突反应→更换溶剂；常规反应→更新条件；全为异常卡→清除标记；单物质→添加物质；多物质→顺序连接 */}
            {isEdgeSelectionMode && selectedEdge ? (
              isSolventConflictEdge ? (
                <button
                  type="button"
                  onClick={() => {
                    void switchEdgeToRecommendedOrNeatSolvent(selectedEdge.id).then((res) => {
                      setOpenEdgeId(null);
                      if (res.focusNodeIds && res.focusNodeIds.length > 0) {
                        window.setTimeout(() => {
                          const latestDoc = useWorkspaceStore.getState().doc;
                          const focusIds = new Set(res.focusNodeIds);
                          const focusNodes = latestDoc.nodes.filter((n) => focusIds.has(n.id));
                          if (focusNodes.length > 0) {
                            fitBoundsToViewport({
                              minX: Math.min(...focusNodes.map((n) => n.x)),
                              maxX: Math.max(...focusNodes.map((n) => n.x + CARD_W)),
                              minY: Math.min(...focusNodes.map((n) => n.y)),
                              maxY: Math.max(...focusNodes.map((n) => n.y + CARD_H)),
                            });
                          }
                        }, 30);
                      }
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full cb-bg-accent-soft hover:cb-bg-accent-soft-hover cb-text-accent border cb-border-accent-soft"
                  title={
                    openEdgeConflictNode?.solvent_conflict_meta?.recommendedSolventLabel
                      ? `一键换为推荐安全溶剂「${openEdgeConflictNode.solvent_conflict_meta.recommendedSolventLabel}」并原地重算`
                      : '当前无推荐溶剂，一键切换为无溶剂（Neat）并原地重算'
                  }
                >
                  <Droplets className="w-3 h-3" />
                  {nameDisplayLocale === 'en' ? 'Fix Solvent' : '更换溶剂'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void reDeduceReactionEdgeInPlace(selectedEdge.id).then((res) => {
                      setOpenEdgeId(null);
                      if (res.focusNodeIds && res.focusNodeIds.length > 0) {
                        window.setTimeout(() => {
                          const latestDoc = useWorkspaceStore.getState().doc;
                          const focusIds = new Set(res.focusNodeIds);
                          const focusNodes = latestDoc.nodes.filter((n) => focusIds.has(n.id));
                          if (focusNodes.length > 0) {
                            fitBoundsToViewport({
                              minX: Math.min(...focusNodes.map((n) => n.x)),
                              maxX: Math.max(...focusNodes.map((n) => n.x + CARD_W)),
                              minY: Math.min(...focusNodes.map((n) => n.y)),
                              maxY: Math.max(...focusNodes.map((n) => n.y + CARD_H)),
                            });
                          }
                        }, 30);
                      }
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full cb-bg-accent-soft hover:cb-bg-accent-soft-hover cb-text-accent border cb-border-accent-soft"
                  title="使用当前条件重新推算该反应并直接替换原有反应与产物卡片（自动推演则保留原有并新建）"
                >
                  <RefreshCw className="w-3 h-3" />
                  {nameDisplayLocale === 'en' ? 'Re-run' : '更新条件'}
                </button>
              )
            ) : allSelectedMarked ? (
              <button
                type="button"
                onClick={() => normalizeNodeRolesBatch(validSelectedIds)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full cb-bg-accent-soft hover:cb-bg-accent-soft-hover cb-text-accent border cb-border-accent-soft"
                title="清除选中异常/标记卡片的特殊状态，转为常规反应物卡片（保留选中态，按钮随即更新）"
              >
                <Eraser className="w-3 h-3" />
                {nameDisplayLocale === 'en' ? 'Clear Flag' : '清除标记'}
              </button>
            ) : validSelectedIds.length === 1 ? (
              <button
                type="button"
                onClick={() => setShowQuickAddModal(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full cb-bg-accent-soft hover:cb-bg-accent-soft-hover cb-text-accent border cb-border-accent-soft"
                title="打开添加物质页面，向画布添加共反应物或新物质"
              >
                <Plus className="w-3 h-3" />
                {nameDisplayLocale === 'en' ? 'Add Species' : '添加物质'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void connectSelectedNodesSequentially(validSelectedIds)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full cb-bg-accent-soft hover:cb-bg-accent-soft-hover cb-text-accent border cb-border-accent-soft"
                title="按选中先后顺序连接为反应物 → 产物，并自动依据原子配平与元素守恒识别分组"
              >
                <ArrowRight className="w-3 h-3" />
                {nameDisplayLocale === 'en' ? 'Connect' : '顺序连接'}
              </button>
            )}
            {validSelectedIds.length >= 2 && (
              <button
                type="button"
                onClick={() => {
                  const selected = doc.nodes.filter((n) => validSelectedIds.includes(n.id));
                  if (selected.length < 2) return;
                  const avgY = Math.round(selected.reduce((s, n) => s + n.y, 0) / selected.length);
                  // 按 (x, y) 排序并强制最小水平间距（276px），彻底防止垂直叠放的卡片水平对齐后重合消失
                  const sorted = [...selected].sort((a, b) => (a.x - b.x) || (a.y - b.y));
                  const MIN_GAP_X = 276;
                  let cursorX = sorted[0].x;
                  const moves = sorted.map((n, idx) => {
                    const targetX = idx === 0 ? n.x : Math.max(n.x, cursorX + MIN_GAP_X);
                    cursorX = targetX;
                    return { nodeId: n.id, x: Math.round(targetX), y: avgY };
                  });
                  moveNodesBatch(moves);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200"
                title="将已选卡片水平对齐并自动展开间距"
              >
                <AlignCenterHorizontal className="w-3 h-3" />
                {nameDisplayLocale === 'en' ? 'Align' : '对齐'}
              </button>
            )}
            <button
              type="button"
              disabled={validSelectedIds.length === 0}
              onClick={() => duplicateNodes(validSelectedIds)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-40"
              title="复制选中卡片 (Ctrl+D，溶剂/临时催化剂卡片复制后自动转为常规反应物)"
            >
              <Copy className="w-3 h-3" />
              {nameDisplayLocale === 'en' ? 'Duplicate' : '复制'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedNodeIds(doc.nodes.map((n) => n.id))}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="全选画布全部物质卡片 (Ctrl+A)"
            >
              <CheckSquare className="w-3 h-3" />
              {nameDisplayLocale === 'en' ? 'All' : '全选'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (isEdgeSelectionMode && selectedEdge) {
                  setOpenEdgeId(null);
                  void useWorkspaceStore.getState().deleteReactionEdges([selectedEdge.id]);
                } else {
                  void deleteNodesBatch(validSelectedIds);
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full cb-bg-danger-soft hover:cb-bg-danger-soft-hover cb-text-danger"
              title={isEdgeSelectionMode ? '删除选中反应连线（保留物质卡片）' : '批量删除 (Delete)'}
            >
              <Trash2 className="w-3 h-3" />
              {nameDisplayLocale === 'en' ? 'Delete' : '删除'}
            </button>
            <span className="h-3.5 w-px bg-slate-700 mx-0.5" />
            <label className="inline-flex items-center gap-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300" title="关键试剂相对底物的摩尔当量">
              <span>{nameDisplayLocale === 'en' ? 'Equiv' : '当量'}</span>
              <input
                type="number"
                min={0.1}
                max={20}
                step="any"
                value={sandboxConditions.equiv}
                onChange={(e) => setSandboxConditions({ equiv: Math.max(0.1, Number(e.target.value) || 1) })}
                className="w-12 px-1 py-0.5 rounded bg-slate-950 border border-slate-700 cb-text-accent font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
              />
            </label>
            <div className="inline-flex items-center gap-1">
              <select
                value={sandboxConditions.solvent}
                onChange={(e) => setSandboxConditions({ solvent: e.target.value as SandboxSolvent })}
                className={`px-1.5 py-0.5 rounded bg-slate-950 border text-slate-200 text-[calc(0.6875rem*var(--cb-text-scale))] ${
                  solventRec.avoidSolvents.includes(sandboxConditions.solvent)
                    ? 'cb-border-danger-soft cb-text-danger'
                    : 'border-slate-700'
                }`}
                title={`反应溶剂体系（推荐：${solventRec.label} — ${solventRec.reason}）`}
              >
                {(
                  [
                    ['neat', '无溶剂'],
                    ['water', '水 H₂O'],
                    ['ccl4', '四氯化碳 CCl₄'],
                    ['dcm', '二氯甲烷 DCM'],
                    ['anhydrous_thf', '无水 THF'],
                    ['toluene', '甲苯 Toluene'],
                    ['acetonitrile', '乙腈 MeCN'],
                    ['dmso', 'DMSO'],
                    ['dmf', 'DMF'],
                    ['protic_alcohol', '醇相 ROH'],
                    ['liquid_nh3', '液氨 NH₃(l)'],
                  ] as Array<[SandboxSolvent, string]>
                ).map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                    {solventRec.solvent === val ? ' ★ 推荐' : solventRec.avoidSolvents.includes(val) ? ' ⚠️ 慎用' : ''}
                  </option>
                ))}
              </select>
              {sandboxConditions.solvent !== solventRec.solvent && (
                <button
                  type="button"
                  onClick={() => setSandboxConditions({ solvent: solventRec.solvent })}
                  title={solventRec.reason}
                  className="px-1.5 py-0.5 rounded cb-bg-success-soft border cb-border-success-soft cb-text-success hover:cb-bg-success-soft-hover text-[calc(0.625rem*var(--cb-text-scale))] whitespace-nowrap"
                >
                  推荐:{solventRec.label}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => resetAllStoichiometryToDefault(selectedNodeIds)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[calc(0.625rem*var(--cb-text-scale))] whitespace-nowrap"
              title="将已选物质的反应计量数一键恢复为默认足量（自动配平）"
            >
              <RotateCcw className="w-3 h-3 cb-text-accent" />
              {nameDisplayLocale === 'en' ? 'Reset Stoich' : '恢复足量'}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedNodeIds([]);
                setOpenEdgeId(null);
                setOpenConditionPreset(null);
              }}
              className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 ml-0.5"
              title="清空多选"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 第二行：温度 · 压力 · 光照 严格同行排布（点击单位自动换算，点击彩色图标打开预设面板） */}
          <div className="cb-conditions-row flex flex-nowrap items-center justify-center gap-2 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
            {/* 温度 */}
            <div className="relative inline-flex items-center gap-1">
              <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 whitespace-nowrap">
                {nameDisplayLocale === 'en' ? 'Temp' : '温度'}
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={tempDraft}
                onFocus={() => setIsTempFocused(true)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setTempDraft(raw);
                  const trimmed = raw.trim();
                  if (trimmed !== '' && trimmed !== '-' && trimmed !== '.' && trimmed !== '-.') {
                    const parsed = Number(trimmed);
                    if (Number.isFinite(parsed)) {
                      setSandboxConditions({ tempK: unitValueToTempK(parsed, tempUnit) });
                    }
                  }
                }}
                onBlur={(e) => {
                  setIsTempFocused(false);
                  commitTempDraft(e.target.value, tempUnit);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitTempDraft(tempDraft, tempUnit);
                    (e.currentTarget as HTMLInputElement).blur();
                  } else if (e.key === 'Escape') {
                    setTempDraft(String(tempKToUnitValue(sandboxConditions.tempK, tempUnit)));
                    (e.currentTarget as HTMLInputElement).blur();
                  }
                }}
                title="反应温度（支持 0–9999 K，回车或失焦生效）"
                className="w-14 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 cb-text-warn font-mono text-[calc(0.6875rem*var(--cb-text-scale))] focus:outline-none focus:cb-border-accent"
              />
              <button
                type="button"
                onClick={() => {
                  const order: Array<'K' | 'C' | 'F'> = ['K', 'C', 'F'];
                  const nextUnit = order[(order.indexOf(tempUnit) + 1) % order.length];
                  setTempUnit(nextUnit);
                  setTempDraft(String(tempKToUnitValue(sandboxConditions.tempK, nextUnit)));
                }}
                aria-label="切换温度单位"
                title="点击循环切换温度单位（K → °C → °F，自动换算数值）"
                className="min-w-[26px] px-1 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-center whitespace-nowrap"
              >
                {tempUnit === 'K' ? 'K' : tempUnit === 'C' ? '°C' : '°F'}
              </button>
              <button
                type="button"
                onClick={() => setOpenConditionPreset((prev) => (prev === 'temp' ? null : 'temp'))}
                aria-label="温度状态与预设"
                title={`当前温区：${getTempStatusLabel(sandboxConditions.tempK)}（${formatTempDisplay(sandboxConditions.tempK, tempUnit)}）· 点击选择常用温区`}
                className={`inline-flex items-center justify-center w-6 h-6 rounded border transition-colors ${getTempStatusMeta(sandboxConditions.tempK).tone}`}
              >
                {renderTempStatusIcon(sandboxConditions.tempK)}
              </button>
              {openConditionPreset === 'temp' && (
                <div className="absolute top-full left-0 mt-1.5 z-50 w-max min-w-[288px] rounded-md border border-slate-700 bg-slate-900/95 shadow-xl p-1 text-left">
                  <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 border-b border-slate-800">
                    温区
                  </div>
                  {(
                    [
                      { k: 77.15, name: '超低温', range: `< ${formatTempBound(TEMP_TIER_BOUNDS_K[0])} ${tempUnitSuffix}`, ex: `${formatTempTarget(77.15)} 沸液氮`, dot: 'cb-tier-temp0' },
                      { k: 195.15, name: '低温', range: `${formatTempBound(TEMP_TIER_BOUNDS_K[0])}–${formatTempBound(TEMP_TIER_BOUNDS_K[1])} ${tempUnitSuffix}`, ex: `${formatTempTarget(195.15)} 干冰浴`, dot: 'cb-tier-temp1' },
                      { k: 273.15, name: '中低温', range: `${formatTempBound(TEMP_TIER_BOUNDS_K[1])}–${formatTempBound(TEMP_TIER_BOUNDS_K[2])} ${tempUnitSuffix}`, ex: `${formatTempTarget(273.15)} 冰水浴`, dot: 'cb-tier-temp2' },
                      { k: 298.15, name: '常温', range: `${formatTempBound(TEMP_TIER_BOUNDS_K[2])}–${formatTempBound(TEMP_TIER_BOUNDS_K[3])} ${tempUnitSuffix}`, ex: `${formatTempTarget(298.15)} 室温`, dot: 'cb-tier-temp3' },
                      { k: 373.15, name: '加热', range: `${formatTempBound(TEMP_TIER_BOUNDS_K[3])}–${formatTempBound(TEMP_TIER_BOUNDS_K[4])} ${tempUnitSuffix}`, ex: `${formatTempTarget(373.15)} 沸水浴`, dot: 'cb-tier-temp4' },
                      { k: 505.15, name: '中高温', range: `${formatTempBound(TEMP_TIER_BOUNDS_K[4])}–${formatTempBound(TEMP_TIER_BOUNDS_K[5])} ${tempUnitSuffix}`, ex: `${formatTempTarget(505.15)} 熔融锡`, dot: 'cb-tier-temp5' },
                      { k: 933.15, name: '高温', range: `${formatTempBound(TEMP_TIER_BOUNDS_K[5])}–${formatTempBound(TEMP_TIER_BOUNDS_K[6])} ${tempUnitSuffix}`, ex: `${formatTempTarget(933.15)} 熔融铝`, dot: 'cb-tier-temp6' },
                      { k: 1358.15, name: '超高温', range: `≥ ${formatTempBound(TEMP_TIER_BOUNDS_K[6])} ${tempUnitSuffix}`, ex: `${formatTempTarget(1358.15)} 熔融铜`, dot: 'cb-tier-temp7' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.k}
                      type="button"
                      onClick={() => {
                        setSandboxConditions({ tempK: item.k });
                        setTempDraft(String(tempKToUnitValue(item.k, tempUnit)));
                        setOpenConditionPreset(null);
                      }}
                      className="w-full flex items-center justify-between gap-2.5 px-2 py-1 rounded hover:bg-slate-800 text-[11px]"
                    >
                      <span className={`font-semibold whitespace-nowrap shrink-0 ${item.dot}`}>{item.name}</span>
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-slate-400 whitespace-nowrap">
                        <span>{item.range}</span>
                        <span className={`cb-keep-border px-1 py-0 border text-[9.5px] leading-tight whitespace-nowrap text-[var(--cb-ink-muted)] ${item.dot}-border`}>
                          {item.ex}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <span className="h-3.5 w-px bg-slate-700" />

            {/* 压力 */}
            <div className="relative inline-flex items-center gap-1">
              <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 whitespace-nowrap">
                {nameDisplayLocale === 'en' ? 'Press' : '压力'}
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={pressureDraft}
                onFocus={() => setIsPressureFocused(true)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setPressureDraft(raw);
                  const trimmed = raw.trim();
                  if (trimmed !== '' && trimmed !== '.') {
                    const parsed = Number(trimmed);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      setSandboxConditions({ pressureBar: unitValueToPressureBar(parsed, pressureUnit) });
                    }
                  }
                }}
                onBlur={(e) => {
                  setIsPressureFocused(false);
                  commitPressureDraft(e.target.value, pressureUnit);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitPressureDraft(pressureDraft, pressureUnit);
                    (e.currentTarget as HTMLInputElement).blur();
                  } else if (e.key === 'Escape') {
                    setPressureDraft(String(pressureBarToUnitValue(sandboxConditions.pressureBar ?? 1.0, pressureUnit)));
                    (e.currentTarget as HTMLInputElement).blur();
                  }
                }}
                title="反应压力（支持 0.0001–10000 bar，影响气相平衡与 ΔG）"
                className="w-14 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 cb-text-accent font-mono text-[calc(0.6875rem*var(--cb-text-scale))] focus:outline-none focus:cb-border-accent"
              />
              <button
                type="button"
                onClick={() => {
                  const order: Array<'atm' | 'bar' | 'kPa' | 'MPa'> = ['bar', 'atm', 'kPa', 'MPa'];
                  const nextUnit = order[(order.indexOf(pressureUnit) + 1) % order.length];
                  setPressureUnit(nextUnit);
                  setPressureDraft(String(pressureBarToUnitValue(sandboxConditions.pressureBar ?? 1.0, nextUnit)));
                }}
                aria-label="切换压力单位"
                title="点击循环切换压力单位（bar → bar → kPa → MPa，自动换算数值）"
                className="min-w-[30px] px-1 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-center whitespace-nowrap"
              >
                {pressureUnit}
              </button>
              <button
                type="button"
                onClick={() => setOpenConditionPreset((prev) => (prev === 'pressure' ? null : 'pressure'))}
                aria-label="压力状态与预设"
                title={`当前压区：${getPressureStatusLabel(sandboxConditions.pressureBar ?? 1.0)}（${formatPressureDisplay(sandboxConditions.pressureBar ?? 1.0, pressureUnit)}）· 点击选择常用压力`}
                className={`inline-flex items-center justify-center w-6 h-6 rounded border transition-colors ${getPressureStatusMeta(sandboxConditions.pressureBar ?? 1.0).tone}`}
              >
                {renderPressureStatusIcon(sandboxConditions.pressureBar ?? 1.0)}
              </button>
              {openConditionPreset === 'pressure' && (
                <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 z-50 w-max min-w-[240px] rounded-md border border-slate-700 bg-slate-900/95 shadow-xl p-1 text-left">
                  <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 border-b border-slate-800">
                    压区
                  </div>
                  {(
                    [
                      { bar: 0.01, name: '超低压', range: `< ${formatPressureBound(0.1)} ${pressureUnit}`, ex: `${formatPressureBound(0.01)} ${pressureUnit}`, dot: 'cb-tier-pressure0' },
                      { bar: 0.1, name: '低压', range: `${formatPressureBound(0.1)}–${formatPressureBound(1)} ${pressureUnit}`, ex: `${formatPressureBound(0.1)} ${pressureUnit}`, dot: 'cb-tier-pressure1' },
                      { bar: 1, name: '常压', range: `${formatPressureBound(1)}–${formatPressureBound(10)} ${pressureUnit}`, ex: `${formatPressureBound(1)} ${pressureUnit}`, dot: 'cb-tier-pressure2' },
                      { bar: 10, name: '中高压', range: `${formatPressureBound(10)}–${formatPressureBound(100)} ${pressureUnit}`, ex: `${formatPressureBound(10)} ${pressureUnit}`, dot: 'cb-tier-pressure3' },
                      { bar: 100, name: '高压', range: `${formatPressureBound(100)}–${formatPressureBound(1000)} ${pressureUnit}`, ex: `${formatPressureBound(100)} ${pressureUnit}`, dot: 'cb-tier-pressure4' },
                      { bar: 1000, name: '超高压', range: `${formatPressureBound(1000)}–${formatPressureBound(10000)} ${pressureUnit}`, ex: `${formatPressureBound(1000)} ${pressureUnit}`, dot: 'cb-tier-pressure5' },
                      { bar: 10000, name: '超超高压', range: `≥ ${formatPressureBound(10000)} ${pressureUnit}`, ex: `${formatPressureBound(10000)} ${pressureUnit}`, dot: 'cb-tier-pressure6' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.bar}
                      type="button"
                      onClick={() => {
                        setSandboxConditions({ pressureBar: item.bar });
                        setPressureDraft(String(pressureBarToUnitValue(item.bar, pressureUnit)));
                        setOpenConditionPreset(null);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2 py-1 rounded hover:bg-slate-800 text-[11px]"
                    >
                      <span className={`font-semibold whitespace-nowrap shrink-0 ${item.dot}`}>{item.name}</span>
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-slate-400 whitespace-nowrap">
                        <span>{item.range}</span>
                        {item.ex && (
                          <span className={`cb-keep-border px-1 py-0 border text-[9.5px] leading-tight whitespace-nowrap text-[var(--cb-ink-muted)] ${item.dot}-border`}>
                            {item.ex}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <span className="h-3.5 w-px bg-slate-700" />

            {/* 光照 */}
            <div className="relative inline-flex items-center gap-1">
              <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 whitespace-nowrap">
                {nameDisplayLocale === 'en' ? 'Light' : '光照'}
              </span>
              <input
                type="text"
                inputMode="decimal"
                placeholder={nameDisplayLocale === 'en' ? 'Dark' : '无'}
                value={wavelengthDraft}
                onFocus={() => setIsWaveFocused(true)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setWavelengthDraft(raw);
                  const trimmed = raw.trim();
                  if (trimmed === '' || trimmed === '0' || trimmed === '无') {
                    setSandboxConditions({ wavelengthNm: null, lightMode: 'dark' });
                  } else if (trimmed !== '.') {
                    const parsed = Number(trimmed);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      const clampedNm = lightUnitValueToNm(parsed, lightUnit);
                      const band =
                        clampedNm < 280 ? 'uvc' : clampedNm < 315 ? 'uvb' : clampedNm < 400 ? 'uva' : clampedNm <= 700 ? 'vis' : 'ir';
                      setSandboxConditions({ wavelengthNm: clampedNm, lightMode: band });
                    }
                  }
                }}
                onBlur={(e) => {
                  setIsWaveFocused(false);
                  commitWavelengthDraft(e.target.value, lightUnit);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitWavelengthDraft(wavelengthDraft, lightUnit);
                    (e.currentTarget as HTMLInputElement).blur();
                  } else if (e.key === 'Escape') {
                    setWavelengthDraft(
                      sandboxConditions.wavelengthNm ? String(nmToLightUnitValue(sandboxConditions.wavelengthNm, lightUnit)) : ''
                    );
                    (e.currentTarget as HTMLInputElement).blur();
                  }
                }}
                title="光照波长 / 光子能量（留空或 0 为暗态热反应；支持 10–100000 nm）"
                className={`w-14 px-1.5 py-0.5 rounded bg-slate-950 border font-mono text-[calc(0.6875rem*var(--cb-text-scale))] focus:outline-none ${
                  sandboxConditions.wavelengthNm
                    ? 'cb-border-kinetics-soft cb-text-kinetics focus:cb-border-accent'
                    : 'border-slate-700 text-slate-400 focus:cb-border-accent'
                }`}
              />
              <button
                type="button"
                onClick={() => {
                  const order: Array<'nm' | 'eV' | 'kJ/mol'> = ['nm', 'eV', 'kJ/mol'];
                  const nextUnit = order[(order.indexOf(lightUnit) + 1) % order.length];
                  setLightUnit(nextUnit);
                  setWavelengthDraft(
                    sandboxConditions.wavelengthNm ? String(nmToLightUnitValue(sandboxConditions.wavelengthNm, nextUnit)) : ''
                  );
                }}
                aria-label="切换光照单位"
                title="点击循环切换光照单位（nm → eV → kJ/mol，自动换算数值）"
                className="min-w-[30px] px-1 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-center whitespace-nowrap"
              >
                {lightUnit}
              </button>
              <button
                type="button"
                onClick={() => setOpenConditionPreset((prev) => (prev === 'light' ? null : 'light'))}
                aria-label="光照波段状态与预设"
                title={
                  sandboxConditions.wavelengthNm
                    ? `当前波段：${getWavelengthStatusLabel(sandboxConditions.wavelengthNm)}（${sandboxConditions.wavelengthNm} nm · ${nmToLightUnitValue(sandboxConditions.wavelengthNm, 'eV')} eV · ${Math.round(119626.57 / sandboxConditions.wavelengthNm)} kJ/mol）· 点击选择波段预设`
                    : '当前状态：暗态（无光照）· 点击选择光照波段预设'
                }
                className={`inline-flex items-center justify-center w-6 h-6 rounded border transition-colors ${getWavelengthStatusMeta(sandboxConditions.wavelengthNm).tone}`}
              >
                {renderLightStatusIcon(sandboxConditions.wavelengthNm)}
              </button>
              {openConditionPreset === 'light' && (
                <div className="absolute top-full right-0 mt-1.5 z-50 w-max min-w-[230px] rounded-md border border-slate-700 bg-slate-900/95 shadow-xl p-1 text-left">
                  <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 border-b border-slate-800">
                    波段
                  </div>
                  {(
                    [
                      { nm: null, name: '暗态', range: '无光照', ex: '', dot: 'text-slate-300' },
                      { nm: 10, name: 'X射线', range: formatLightRange(null, 10), ex: 'X-ray', dot: 'cb-tier-light-xray' },
                      { nm: 365, name: 'UVA', range: formatLightRange(315, 400), ex: 'LED', dot: 'cb-tier-light0' },
                      { nm: 302, name: 'UVB', range: formatLightRange(280, 315), ex: '', dot: 'cb-tier-light1' },
                      { nm: 254, name: 'UVC', range: formatLightRange(null, 280), ex: '汞灯', dot: 'cb-tier-light2' },
                      { nm: 450, name: '可见光 蓝', range: formatLightRange(400, 500), ex: '光催化', dot: 'cb-tier-light3' },
                      { nm: 532, name: '可见光 绿', range: formatLightRange(500, 700), ex: '', dot: 'cb-tier-light4' },
                      { nm: 808, name: '红外线', range: formatLightRange(700, null), ex: 'NIR', dot: 'cb-tier-light7' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => {
                        if (item.nm === null) {
                          setSandboxConditions({ wavelengthNm: null, lightMode: 'dark' });
                          setWavelengthDraft('');
                        } else {
                          const band =
                            item.nm < 280 ? 'uvc' : item.nm < 315 ? 'uvb' : item.nm < 400 ? 'uva' : item.nm <= 700 ? 'vis' : 'ir';
                          setSandboxConditions({ wavelengthNm: item.nm, lightMode: band });
                          setWavelengthDraft(String(nmToLightUnitValue(item.nm, lightUnit)));
                        }
                        setOpenConditionPreset(null);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2 py-1 rounded hover:bg-slate-800 text-[11px]"
                    >
                      <span className={`font-semibold whitespace-nowrap shrink-0 ${item.dot}`}>{item.name}</span>
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-slate-400 whitespace-nowrap">
                        <span>{item.range}</span>
                        {item.ex && (
                          <span className={`cb-keep-border px-1 py-0 border text-[9.5px] leading-tight whitespace-nowrap text-[var(--cb-ink-muted)] ${item.dot}-border`}>
                            {item.ex}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 第一遍实时溶剂冲突预检条（多选即预警，不必等推演结束） */}
          {liveSolventConflict && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg cb-bg-danger-soft border cb-border-danger-soft cb-text-danger text-[calc(0.6875rem*var(--cb-text-scale))]">
              <span className="truncate" title={liveSolventConflict.mechanism}>
                ⚠️ 溶剂冲突：{liveSolventConflict.shortReason}
              </span>
              <button
                type="button"
                onClick={() =>
                  setSandboxConditions({ solvent: liveSolventConflict.recommendedSolvent })
                }
                className="shrink-0 px-2 py-0.5 rounded cb-bg-success-soft hover:cb-bg-success-soft-hover border cb-border-success-soft cb-text-success font-semibold whitespace-nowrap"
              >
                一键换为 {liveSolventConflict.recommendedSolventLabel}
              </button>
            </div>
          )}
        </div>
        );
      })()}

      {/* 沙盒推演诊断与多引擎报告浮卡 */}
      {lastSandboxReport && !sandboxReportOpen && (
        <div
          data-layer="overlay"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="absolute bottom-14 left-3 z-30 inline-flex items-center gap-1 rounded-full bg-slate-900/95 border border-slate-700/90 shadow-lg px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => setSandboxReportOpen(true)}
            className="inline-flex items-center gap-1.5 text-slate-200 hover:cb-text-accent font-medium max-w-[280px] truncate"
            title="重新打开反应推演报告面板"
          >
            <FlaskConical className="w-3.5 h-3.5 cb-text-accent shrink-0" />
            <CbDotText text={`展开推演报告 · ${lastSandboxReport.title}`} className="truncate" />
          </button>
          <button
            type="button"
            onClick={clearLastSandboxReport}
            className="p-0.5 rounded-full hover:bg-slate-800 text-slate-400 hover:text-slate-100 shrink-0"
            title="清空本次推演报告"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* 画布自定义右键上下文菜单 */}
      {/* v1.6.0 画布选中上下文悬浮微工具条（90% 中性 + 品牌蓝主 CTA + 警示红删除） */}
      {!draggingNodeId && !marqueeBox && !canvasCtxMenu && (() => {
        const ids =
          selectedNodeIds.length > 0
            ? selectedNodeIds.filter((id) => doc.nodes.some((n) => n.id === id))
            : activeNodeId && doc.nodes.some((n) => n.id === activeNodeId)
              ? [activeNodeId]
              : [];
        if (ids.length === 0 || openEdgeId) return null;
        const nodes = doc.nodes.filter((n) => ids.includes(n.id));
        if (nodes.length === 0) return null;
        const minX = Math.min(...nodes.map((n) => n.x));
        const maxX = Math.max(...nodes.map((n) => n.x + CARD_W));
        const minY = Math.min(...nodes.map((n) => n.y));
        const screenX = Math.max(120, Math.min(window.innerWidth - 180, ((minX + maxX) * 0.5) * zoom + pan.x));
        const screenY = Math.max(58, minY * zoom + pan.y - 40);
        return (
          <div
            data-testid="canvas-context-micro-toolbar"
            className="pointer-events-auto absolute z-20 -translate-x-1/2 flex items-center gap-1 px-1.5 py-1 bg-[var(--cb-surface)] border border-[color:var(--cb-border)] shadow-md"
            style={{ left: screenX, top: screenY }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {nodes.length === 1 ? (
              <>
                <button
                  type="button"
                  onClick={() => openNodeEditor(nodes[0].id)}
                  className="cb-touch-target h-6 px-2 text-[11px] font-medium bg-[var(--cb-accent)] text-white inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Edit3 className="w-3 h-3" />
                  {nameDisplayLocale === 'en' ? 'Edit 2D' : '编辑 2D'}
                </button>
                <button
                  type="button"
                  onClick={() => duplicateNodes([nodes[0].id])}
                  className="cb-btn-ghost cb-touch-target h-6 px-2 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Copy className="w-3 h-3" />
                  {nameDisplayLocale === 'en' ? 'Copy' : '复制'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void useWorkspaceStore.getState().favoriteNodeById(nodes[0].id);
                  }}
                  className="cb-btn-ghost cb-touch-target h-6 px-2 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  {nameDisplayLocale === 'en' ? 'Save' : '收藏'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void openPredictWithNodes(ids)}
                  className="cb-touch-target h-6 px-2 text-[11px] font-medium bg-[var(--cb-accent)] text-white inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Play className="w-3 h-3" />
                  {nameDisplayLocale === 'en' ? 'Predict' : '自动推演'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowMacroLabModal(true, ids)}
                  className="cb-btn-ghost cb-touch-target h-6 px-2 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <FlaskConical className="w-3 h-3" />
                  {nameDisplayLocale === 'en' ? 'Macro' : '宏观实验'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const avgY = Math.round(nodes.reduce((s, n) => s + n.y, 0) / nodes.length);
                    const sorted = [...nodes].sort((a, b) => a.x - b.x || a.y - b.y);
                    let cursorX = sorted[0].x;
                    moveNodesBatch(
                      sorted.map((n, idx) => {
                        const targetX = idx === 0 ? n.x : Math.max(n.x, cursorX + 276);
                        cursorX = targetX;
                        return { nodeId: n.id, x: Math.round(targetX), y: avgY };
                      })
                    );
                  }}
                  className="cb-btn-ghost cb-touch-target h-6 px-2 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <AlignCenterHorizontal className="w-3 h-3" />
                  {nameDisplayLocale === 'en' ? 'Align' : '对齐'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void deleteNodesBatch(ids)}
              className="cb-btn-ghost cb-touch-target h-6 px-2 text-[11px] cb-text-danger inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" />
              {nameDisplayLocale === 'en' ? 'Delete' : '删除'}
            </button>
          </div>
        );
      })()}

      {canvasCtxMenu && (
        <div
          data-layer="overlay"
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          onClick={() => setCanvasCtxMenu(null)}
          style={{ left: canvasCtxMenu.clientX, top: canvasCtxMenu.clientY }}
          className="fixed z-50 min-w-[180px] rounded-lg bg-slate-900 border border-slate-700 shadow-2xl py-1 text-xs text-slate-200"
        >
          {canvasCtxMenu.nodeId ? (() => {
            const targetNode = nodeMap.get(canvasCtxMenu.nodeId);
            const sum = targetNode ? computeSummary(targetNode.graph) : null;
            return (
              <>
                <button
                  type="button"
                  onClick={() => openNodeEditor(canvasCtxMenu.nodeId!)}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800 font-medium cb-text-accent"
                >
                  编辑 2D 结构与弯箭头
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (targetNode) void navigator.clipboard?.writeText(targetNode.title);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
                >
                  复制物质名称
                </button>
                {sum?.formula && (
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard?.writeText(sum.formula)}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
                  >
                    复制分子式 ({sum.formula})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    useWorkspaceStore.getState().favoriteNodeById(canvasCtxMenu.nodeId!);
                    setCanvasCtxMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
                >
                  收藏此物质（独立快照）
                </button>
                <button
                  type="button"
                  onClick={() => duplicateNodes([canvasCtxMenu.nodeId!])}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800 border-t border-slate-800"
                >
                  复制分子卡片 (Ctrl+D)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectNode(canvasCtxMenu.nodeId!);
                    setShowRetroModal(true);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800 cb-text-kinetics font-medium"
                >
                  逆合成断键规划 (⇒)
                </button>
                <button
                  type="button"
                  onClick={() => void spawnReactionStepFromNode(canvasCtxMenu.nodeId!)}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
                >
                  延伸下一步反应
                </button>
                <button
                  type="button"
                  onClick={() => void deleteNode(canvasCtxMenu.nodeId!)}
                  className="w-full text-left px-3 py-1.5 hover:cb-bg-danger-soft-hover cb-text-danger border-t border-slate-800"
                >
                  删除节点
                </button>
              </>
            );
          })() : (
            <>
              <button
                type="button"
                onClick={() => addBlankNode(canvasCtxMenu.worldX, canvasCtxMenu.worldY)}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-800 cb-text-accent font-medium"
              >
                在此处新建分子节点
              </button>
              <button
                type="button"
                onClick={() => setSelectedNodeIds(doc.nodes.map((n) => n.id))}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-800"
              >
                全选画布节点 (Ctrl+A)
              </button>
              <button
                type="button"
                onClick={handleAutoLayoutAndFit}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-800 border-t border-slate-800"
              >
                一键自动排版并居中
              </button>
            </>
          )}
        </div>
      )}

      {/* 空白画布欢迎引导卡片（仅在画布无任何分子节点时居中呈现） */}
      {doc.nodes.length === 0 && (
        <div
          className="absolute inset-0 z-10 flex items-center justify-center p-6 pointer-events-none"
        >
          <div
            data-layer="overlay"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="cb-bauhaus-card pointer-events-auto w-full max-w-lg bg-[var(--cb-surface)] p-6 space-y-5"
          >
            <div className="space-y-1.5 text-center">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-[var(--cb-surface-alt)] text-[calc(0.6875rem*var(--cb-text-scale))] font-medium text-[var(--cb-ink-muted)]">
                <Sparkles className="w-3 h-3" />
                空白化学工作画布
              </div>
              <h2 className="text-base font-semibold text-[var(--cb-ink)]">
                从空白画布开始你的结构绘制或合成设计
              </h2>
              <p className="text-xs text-[var(--cb-ink-muted)] leading-relaxed">
                可直接新建分子进入 2D 编辑器、在顶部查库栏输入分子名 / SMILES / 多肽序列，或拖入本地 <span className="font-mono">.r2c / .chemdoc / .mol / .sdf / Smart-PNG</span> 文件。
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowQuickAddModal(true)}
                className="cb-btn-secondary flex items-center gap-3 p-3 text-left transition-colors"
              >
                <div className="cb-block-accent w-9 h-9 flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--cb-ink)]">添加物质 / 沙盒拼装</div>
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] mt-0.5">无机 / 配合物 / 卡宾 / 有机 / 手绘</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleQuickOpenFile()}
                className="cb-btn-secondary flex items-center gap-3 p-3 text-left transition-colors"
              >
                <div className="w-9 h-9 bg-[var(--cb-surface)] flex items-center justify-center shrink-0">
                  <FolderOpen className="w-4 h-4 text-[var(--cb-ink)]" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--cb-ink)]">打开本地化学文件</div>
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] mt-0.5">.r2c / .chemdoc / .mol / .sdf / Smart-PNG</div>
                </div>
              </button>
            </div>

            <div className="pt-2 border-t border-[var(--cb-border)] space-y-2">
              <button
                type="button"
                onClick={() => {
                  loadTeachingCanvas('carbene');
                  window.setTimeout(() => {
                    const laid = autoLayoutCanvas();
                    fitBoundsToViewport(laid.bounds);
                  }, 30);
                }}
                className="cb-btn-secondary w-full flex items-center justify-between gap-3 p-3 text-left transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="cb-block-active w-9 h-9 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--cb-ink)]">
                      加载 Carbene 旗舰教学关（单线态 vs 三线态卡宾）
                    </div>
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] mt-0.5 truncate">
                      :CCl₂ 协同 2e 环丙烷化 vs :CH₂ (133.7°) 1e 自由基 Skell 对照实验
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--cb-ink-muted)] shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAtlasModalId('carbene_triplet_skell');
                  setShowAtlasModal(true);
                }}
                className="cb-btn-ghost w-full py-1.5 text-[calc(0.6875rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] font-medium"
              >
                浏览 50 套精绘弯箭头图谱 + 189+ 反应机理库（卡宾/自由基/有机/无机）
              </button>
            </div>
          </div>
        </div>
      )}


      {/* 多步合成全路线待重算汇总入口（任意上游变动自动级联标脏） */}
      {(() => {
        const dirtyEdgeCount = doc.edges.filter((e) => e.stoich_dirty).length;
        if (dirtyEdgeCount === 0) return null;
        return (
          <div
            data-layer="overlay"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="absolute top-3 right-3 z-30"
          >
            <button
              type="button"
              onClick={() => void recalculateAllDirtyEdges()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full cb-bg-warn-soft hover:cb-bg-warn-soft-hover border cb-border-warn-soft cb-text-warn font-semibold text-[calc(0.6875rem*var(--cb-text-scale))] shadow-xl backdrop-blur-md transition-colors"
              title="上游物质结构或化学计量比已变更，点击按拓扑序一键级联重算全部受影响反应步并恢复实线"
            >
              <CbDotText text={`全路线待重算 (${dirtyEdgeCount} 步) · 点击同步`} />
            </button>
          </div>
        );
      })()}

      {/* 移动模式右键长按鸟瞰提示 */}
      {moveBirdseyeActive && (
        <div
          data-layer="overlay"
          className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full cb-bg-accent-soft border cb-border-accent-soft cb-text-accent text-xs font-semibold shadow-lg backdrop-blur-md"
        >
          <CbDotText text="鸟瞰定位中 · 移动鼠标瞄准目标位置，松开右键立即着陆" />
        </div>
      )}

      {/* 双区画布操作坞 — 左下角：宽画布图标+文字，窄画布自动折叠为纯图标（防止与右下操控坞重叠） */}
      {(() => {
        const compactDockLeft = canvasWidthPx < 1080;
        return (
      <div
        data-layer="overlay"
        data-compact-dock={compactDockLeft ? 'true' : 'false'}
        className="cb-canvas-dock cb-dock-left absolute bottom-4 left-4 z-20 flex items-center gap-0.5 p-1 text-xs"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setShowQuickAddModal(true)}
          className={`cb-btn-primary inline-flex items-center justify-center gap-1.5 h-7 ${
            compactDockLeft ? 'w-7 px-0' : 'px-3'
          } font-semibold tracking-wide`}
          title="添加无机、配合物、卡宾/自由基、有机或空白分子"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          {!compactDockLeft && <span>添加物质</span>}
        </button>
        <span className="cb-divider-v" />
        <button
          type="button"
          onClick={() =>
            openEncyclopediaAtlasModal({
              tab: 'atlas',
              atlasId: activeReportVisualMech?.id ?? 'carbene_ccl2_generation',
            })
          }
          className={`cb-btn-ghost inline-flex items-center justify-center gap-1.5 h-7 ${
            compactDockLeft ? 'w-7 px-0' : 'px-2.5'
          } font-medium`}
          title="打开百科图谱（56.7 万物质百科 + 50 套弯箭头图谱 + 189+ 反应机理库）"
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          {!compactDockLeft && <span>百科图谱</span>}
        </button>
        <button
          ref={displayBtnRef}
          type="button"
          onClick={handleToggleDisplayMenu}
          className={`inline-flex items-center justify-center gap-1.5 h-7 ${
            compactDockLeft ? 'w-7 px-0' : 'px-2.5'
          } font-medium transition-colors ${
            showDisplayMenu ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
          }`}
          title="绘图参数：2D 原子显示、孤对电子、手性 R/S、氢键、电子热图、粗细倍率"
        >
          <Palette className="w-3.5 h-3.5 shrink-0" />
          {!compactDockLeft && <span>绘图参数</span>}
        </button>
        {showDisplayMenu &&
          displayMenuPos &&
          createPortal(
            <div
              ref={displayPortalRef}
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                bottom: displayMenuPos.bottom,
                left: displayMenuPos.left,
                zIndex: 120,
              }}
              className="cb-bauhaus-card w-72 bg-[var(--cb-surface)] text-[var(--cb-ink)] p-2.5 shadow-2xl text-xs space-y-2.5"
            >
              <div className="space-y-1">
                <div className="text-[10px] font-semibold text-[var(--cb-ink-muted)] uppercase tracking-wider mb-1">
                  结构标注
                </div>
                {[
                  { label: '孤对电子', checked: showLonePairs, onToggle: toggleLonePairs },
                  { label: '形式电荷 (+/−)', checked: showFormalCharges, onToggle: toggleFormalCharges },
                  { label: '大 π 键与芳香性', checked: showDelocalizedPi, onToggle: toggleDelocalizedPi },
                  { label: '手性标注 (R/S & E/Z & P/M)', checked: showCipLabels, onToggle: toggleCipLabels },
                  { label: '氢键标注 (HBD/HBA)', checked: showHbdHbaBadges, onToggle: toggleHbdHbaBadges },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onToggle}
                    className="w-full px-2 py-1 text-left hover:bg-[var(--cb-surface-alt)] flex items-center justify-between gap-2 transition-colors"
                  >
                    <span>{item.label}</span>
                    <span
                      className={`w-3.5 h-3.5 rounded-[2px] border inline-flex items-center justify-center text-[10px] leading-none ${
                        item.checked
                          ? 'bg-[var(--cb-accent)] border-[var(--cb-accent)] text-white'
                          : 'border-[var(--cb-ink-muted)]/60 bg-[var(--cb-surface)]'
                      }`}
                    >
                      {item.checked ? '✓' : ''}
                    </span>
                  </button>
                ))}
              </div>

              <div className="border-t border-[var(--cb-border)] pt-2">
                <div className="text-[10px] font-semibold text-[var(--cb-ink-muted)] uppercase tracking-wider mb-1.5">
                  原子显示
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {(
                    [
                      { id: 'smart', label: '智能' },
                      { id: 'all', label: '全展开' },
                      { id: 'hetero', label: '杂原子' },
                      { id: 'none', label: '全合并' },
                      { id: 'custom', label: '自定义' },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setHydrogenDisplayMode(preset.id)}
                      className={`h-6 px-1 text-[11px] font-medium border whitespace-nowrap transition-colors ${
                        hydrogenDisplayMode === preset.id
                          ? 'bg-[var(--cb-accent)] border-[var(--cb-accent)] text-white font-semibold'
                          : 'bg-[var(--cb-surface-alt)] border-[var(--cb-border)] text-[var(--cb-ink)] hover:border-[var(--cb-accent)]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                {hydrogenDisplayMode === 'custom' && (
                  <div className="mt-1.5 grid grid-cols-2 gap-1 pt-1.5 border-t border-[var(--cb-border)]">
                    {(
                      [
                        { key: 'showSkeletonCarbon', label: '骨架碳 C' },
                        { key: 'expandCarbonH', label: '碳氢 C-H' },
                        { key: 'expandHeteroH', label: '杂氢 X-H' },
                        { key: 'showActiveSiteH', label: '活性位氢' },
                        { key: 'showStereoProjection', label: '立体投影' },
                        { key: 'abbreviateSuperatoms', label: '超原子缩写' },
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.key}
                        className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer select-none"
                      >
                        <input
                          type="checkbox"
                          checked={
                            opt.key === 'showStereoProjection'
                              ? customAtomDisplay[opt.key] !== false
                              : Boolean(customAtomDisplay[opt.key])
                          }
                          onChange={(e) =>
                            setCustomAtomDisplay({
                              ...customAtomDisplay,
                              [opt.key]: e.target.checked,
                            })
                          }
                          className="accent-[var(--cb-accent)]"
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--cb-border)] pt-2">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[10px] font-semibold text-[var(--cb-ink-muted)] uppercase tracking-wider">
                    电子密度
                  </span>
                  {computeQueueProgress.active && (
                    <button
                      type="button"
                      onClick={() => void cancelComputeQueue()}
                      title="点击取消计算任务"
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded cb-bg-warn-soft hover:cb-bg-warn-soft-hover border cb-border-warn-soft cb-text-warn text-[10px] font-mono transition-colors"
                    >
                      <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
                      {computeQueueProgress.completed}/{computeQueueProgress.total}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: 'none', label: '关' },
                      { id: 'gasteiger', label: '电荷热图' },
                      { id: 'fukui-nuc', label: '福井 f⁻' },
                      { id: 'fukui-elec', label: '福井 f⁺' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setHeatmapMode(mode.id)}
                      className={`h-6 px-2 text-[11px] font-medium border transition-colors ${
                        heatmapMode === mode.id
                          ? 'bg-[var(--cb-accent)] border-[var(--cb-accent)] text-white font-semibold'
                          : 'bg-[var(--cb-surface-alt)] border-[var(--cb-border)] text-[var(--cb-ink)] hover:border-[var(--cb-accent)]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[var(--cb-border)] pt-2">
                <div className="text-[10px] font-semibold text-[var(--cb-ink-muted)] uppercase tracking-wider mb-1.5">
                  原料汇总
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'off', label: '关' },
                      { id: 'repeated', label: '重复' },
                      { id: 'all', label: '全部' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setReagentFeedDisplayMode(mode.id)}
                      className={`h-6 px-2 text-[11px] font-medium border transition-colors ${
                        reagentFeedDisplayMode === mode.id
                          ? 'bg-[var(--cb-accent)] border-[var(--cb-accent)] text-white font-semibold'
                          : 'bg-[var(--cb-surface-alt)] border-[var(--cb-border)] text-[var(--cb-ink)] hover:border-[var(--cb-accent)]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[var(--cb-border)] pt-2">
                <div className="text-[10px] font-semibold text-[var(--cb-ink-muted)] uppercase tracking-wider mb-1.5">
                  屏幕布局
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'auto', label: '自动' },
                      { id: 'portrait', label: '竖屏' },
                      { id: 'landscape', label: '横屏' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setViewportLayoutMode(mode.id)}
                      className={`h-6 px-1 text-[11px] font-medium border transition-colors ${
                        viewportLayoutMode === mode.id
                          ? 'bg-[var(--cb-accent)] border-[var(--cb-accent)] text-white font-semibold'
                          : 'bg-[var(--cb-surface-alt)] border-[var(--cb-border)] text-[var(--cb-ink)] hover:border-[var(--cb-accent)]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 粗细倍率固定置底：纯滑块 0.5×–2.0×，默认标准 1.0×（= 1.0 px 键宽；同时等比缩放图面键距、字体/标注与键宽） */}
              <div className="border-t border-[var(--cb-border)] pt-2">
                <div className="flex items-center justify-between text-[10px] font-semibold text-[var(--cb-ink-muted)] uppercase tracking-wider mb-1.5">
                  <span>{nameDisplayLocale === 'en' ? 'Line Scale' : '粗细倍率'}</span>
                  <span className="font-mono text-[var(--cb-ink)] inline-flex items-center gap-1">
                    {Math.min(2.0, bondStrokeWidth).toFixed(1)}×
                    {Math.abs(bondStrokeWidth - 1.0) < 0.001 && <span className="px-1 rounded bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-[9px] font-sans font-normal">{nameDisplayLocale === 'en' ? 'Default' : '默认'}</span>}
                  </span>
                </div>
                <div className="relative pb-2.5">
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.1}
                    value={bondStrokeWidth}
                    onChange={(e) => setBondStrokeWidth(Number(e.target.value))}
                    className="w-full accent-[var(--cb-accent)] cursor-pointer"
                    aria-label={nameDisplayLocale === 'en' ? 'Line Thickness Scale (0.5x to 2.0x)' : '粗细倍率（0.5×–2.0×；1.0× 为标准 1.0 px 键宽，同时缩放图面键距、字体/标注与键宽）'}
                  />
                  <svg
                    width="10"
                    height="5"
                    viewBox="0 0 10 5"
                    shapeRendering="geometricPrecision"
                    className="pointer-events-none absolute bottom-0 -translate-x-1/2 block"
                    style={{ left: 'calc((100% - 14px) / 3 + 7px)' }}
                    aria-hidden="true"
                  >
                    <polygon points="0,5 5,0 10,5" fill="var(--cb-accent)" />
                  </svg>
                </div>
              </div>
            </div>,
            document.body
          )}
        <button
          type="button"
          onClick={() => setShowShortcutsModal(true)}
          className={`cb-btn-ghost inline-flex items-center justify-center gap-1 h-7 ${
            compactDockLeft ? 'w-7 px-0' : 'px-2.5'
          } font-medium`}
          title="画布快捷键与鼠标操作说明文档（快捷键 ?）"
        >
          <BookOpen className="w-3.5 h-3.5 shrink-0" />
          {!compactDockLeft && <span>说明文档</span>}
        </button>
      </div>
        );
      })()}

      {/* 双区画布操作坞 — 右下角：模式切换 + 撤销/重做/刷新/恢复足量 + 缩放与网格 */}
      <div
        data-layer="overlay"
        style={{
          maxWidth: canvasWidthPx < 1080 ? 'calc(100% - 10.5rem)' : 'calc(100% - 22rem)',
        }}
        className="cb-canvas-dock cb-dock-right absolute bottom-4 right-4 z-20 flex items-center gap-0.5 p-1 text-xs overflow-x-auto no-scrollbar whitespace-nowrap"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <div
          className="inline-flex items-center bg-slate-950 p-0.5 gap-0.5 shrink-0"
          role="group"
          aria-label="画布操控模式"
        >
          <button
            type="button"
            onClick={() => setCanvasToolMode('select')}
            className={`inline-flex items-center gap-1 h-6 px-2 font-medium whitespace-nowrap shrink-0 transition-colors ${
              canvasToolMode === 'select'
                ? 'cb-major-active font-semibold'
                : 'cb-btn-ghost'
            }`}
            title="选择模式（V）：左键框选 · 右键拖动画布"
          >
            <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
            <span>{nameDisplayLocale === 'en' ? 'Select' : '选择'}</span>
          </button>
          <button
            type="button"
            onClick={() => setCanvasToolMode('pan')}
            className={`inline-flex items-center gap-1 h-6 px-2 font-medium whitespace-nowrap shrink-0 transition-colors ${
              canvasToolMode === 'pan'
                ? 'cb-major-active font-semibold'
                : 'cb-btn-ghost'
            }`}
            title="拖动模式（H）：左键抓手拖动画布 · 右键框选（按住 Space 亦可临时拖动）"
          >
            <Hand className="w-3.5 h-3.5 shrink-0" />
            <span>{nameDisplayLocale === 'en' ? 'Pan' : '拖动'}</span>
          </button>
          <button
            type="button"
            onClick={() => setCanvasToolMode('move')}
            className={`inline-flex items-center gap-1 h-6 px-2 font-medium whitespace-nowrap shrink-0 transition-colors ${
              canvasToolMode === 'move'
                ? 'cb-major-active font-semibold'
                : 'cb-btn-ghost'
            }`}
            title="移动模式（M）：八象限按住左键持续漫游 · 右键短按瞬移居中 · 右键长按鸟瞰着陆 · 键盘 ↑↓←→"
          >
            <Move className="w-3.5 h-3.5 shrink-0" />
            <span>{nameDisplayLocale === 'en' ? 'Roam' : '移动'}</span>
          </button>
        </div>

        <span className="cb-divider-v" />

        <button
          type="button"
          onClick={() => {
            if (isRefreshingCards) return;
            setIsRefreshingCards(true);
            void refreshAllCanvasCards().finally(() => {
              window.setTimeout(() => setIsRefreshingCards(false), 320);
            });
          }}
          disabled={doc.nodes.length === 0}
          className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
          title="刷新并重载全部物质卡片（清除旧缓存、重新解析结构与反应连线）"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingCards ? 'animate-spin' : ''}`} />
        </button>
        <button
          type="button"
          onClick={undo}
          disabled={!canUndo}
          className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
          title="撤销（Ctrl+Z）"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={!canRedo}
          className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
          title="重做（Ctrl+Y）"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
        {(() => {
          const seedNodeIds = new Set<string>(
            selectedNodeIds.length > 0 ? selectedNodeIds : activeNodeId ? [activeNodeId] : []
          );
          const touchedEdgeIds = new Set<string>();
          if (openEdgeId && doc.edges.some((e) => e.id === openEdgeId)) {
            touchedEdgeIds.add(openEdgeId);
          }
          for (const e of doc.edges) {
            const participants = [
              ...e.reactants.map((r) => r.node_id),
              ...e.products.map((p) => p.node_id),
              ...(e.catalysts ?? []).map((c) => c.node_id),
            ];
            if (participants.some((id) => seedNodeIds.has(id))) {
              touchedEdgeIds.add(e.id);
            }
          }
          // 沿反应连通分量展开，确保多步/串联反应的全部箭头一起移除
          const visitedNodes = new Set<string>();
          let expanded = true;
          while (expanded) {
            expanded = false;
            for (const e of doc.edges) {
              if (!touchedEdgeIds.has(e.id)) continue;
              for (const id of [
                ...e.reactants.map((r) => r.node_id),
                ...e.products.map((p) => p.node_id),
                ...(e.catalysts ?? []).map((c) => c.node_id),
              ]) {
                if (!visitedNodes.has(id)) {
                  visitedNodes.add(id);
                  expanded = true;
                }
              }
            }
            for (const e of doc.edges) {
              if (touchedEdgeIds.has(e.id)) continue;
              const participants = [
                ...e.reactants.map((r) => r.node_id),
                ...e.products.map((p) => p.node_id),
                ...(e.catalysts ?? []).map((c) => c.node_id),
              ];
              if (participants.some((id) => visitedNodes.has(id))) {
                touchedEdgeIds.add(e.id);
                expanded = true;
              }
            }
          }
          const targetReactionEdgeIds = Array.from(touchedEdgeIds);
          const validBottomSelIds = selectedNodeIds.filter((id) => doc.nodes.some((n) => n.id === id));
          const isBottomEdgeMode = Boolean(selectedEdge) && validBottomSelIds.length === 0;
          const bottomSelNodes = doc.nodes.filter((n) => validBottomSelIds.includes(n.id));
          const bottomCatalystNodeIdSet = new Set<string>();
          for (const e of doc.edges) {
            for (const c of e.catalysts ?? []) {
              bottomCatalystNodeIdSet.add(c.node_id);
            }
          }
          const bottomAllMarked =
            bottomSelNodes.length > 0 &&
            bottomSelNodes.every((n) =>
              !isPureNuclideOrParticleGraph(n.graph) &&
              Boolean(
                (n.node_role && n.node_role !== 'normal') ||
                  bottomCatalystNodeIdSet.has(n.id) ||
                  n.kind === 'intermediate' ||
                  n.kind === 'transition_state'
              )
            );
          const bottomSolventConflictNode =
            isBottomEdgeMode && selectedEdge
              ? selectedEdge.reactants
                  .map((r) => doc.nodes.find((n) => n.id === r.node_id))
                  .find((n) => n?.node_role === 'solvent_conflict')
              : undefined;
          const bottomIsSolventConflictEdge = Boolean(bottomSolventConflictNode);
          return (
            <>
              {/* 与顶部操作条一致的自适应多功能图标按钮（5 态合一，无背景方框） */}
              <button
                type="button"
                onClick={() => {
                  if (isBottomEdgeMode && selectedEdge) {
                    if (bottomIsSolventConflictEdge) {
                      void switchEdgeToRecommendedOrNeatSolvent(selectedEdge.id).then(() => {
                        setOpenEdgeId(null);
                      });
                    } else {
                      void reDeduceReactionEdgeInPlace(selectedEdge.id).then(() => {
                        setOpenEdgeId(null);
                      });
                    }
                  } else if (bottomAllMarked) {
                    normalizeNodeRolesBatch(validBottomSelIds);
                  } else if (validBottomSelIds.length >= 2) {
                    void connectSelectedNodesSequentially(validBottomSelIds);
                  } else {
                    setShowQuickAddModal(true);
                  }
                }}
                className="cb-btn-ghost-accent cb-touch-target h-7 px-1.5 min-w-[28px] inline-flex items-center justify-center gap-1"
                aria-label={
                  isBottomEdgeMode
                    ? bottomIsSolventConflictEdge
                      ? '更换溶剂'
                      : '更新条件'
                    : bottomAllMarked
                      ? '清除标记'
                      : validBottomSelIds.length >= 2
                        ? '顺序连接'
                        : '添加物质'
                }
                title={
                  isBottomEdgeMode
                    ? bottomIsSolventConflictEdge
                      ? bottomSolventConflictNode?.solvent_conflict_meta?.recommendedSolventLabel
                        ? `更换溶剂：一键换为「${bottomSolventConflictNode.solvent_conflict_meta.recommendedSolventLabel}」并原地重算`
                        : '更换溶剂：无推荐溶剂时一键切换为无溶剂（Neat）并原地重算'
                      : '更新条件：使用当前条件重新推算选中反应并原地替换产物'
                    : bottomAllMarked
                      ? '清除标记：清除选中异常/催化剂卡片的标记并转为常规反应物'
                      : validBottomSelIds.length >= 2
                        ? '顺序连接：按选中先后顺序连接为反应物 → 产物'
                        : '添加物质：打开物质添加页面'
                }
              >
                {isBottomEdgeMode ? (
                  bottomIsSolventConflictEdge ? (
                    <Droplets className="w-3.5 h-3.5" />
                  ) : (
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  )
                ) : bottomAllMarked ? (
                  <Eraser className="w-3.5 h-3.5" />
                ) : validBottomSelIds.length >= 2 ? (
                  <ArrowRight className="w-3.5 h-3.5" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span className="cb-touch-state-label text-[10px] font-medium whitespace-nowrap">
                  {isBottomEdgeMode
                    ? bottomIsSolventConflictEdge
                      ? nameDisplayLocale === 'en' ? 'Solvent' : '换溶剂'
                      : nameDisplayLocale === 'en' ? 'Re-run' : '重算'
                    : bottomAllMarked
                      ? nameDisplayLocale === 'en' ? 'Clear' : '清标'
                      : validBottomSelIds.length >= 2
                        ? nameDisplayLocale === 'en' ? 'Link' : '连接'
                        : nameDisplayLocale === 'en' ? 'Add' : '添加'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => duplicateNodes(validBottomSelIds)}
                disabled={validBottomSelIds.length === 0}
                className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
                title="复制选中卡片 (Ctrl+D，溶剂/临时催化剂卡片复制后自动转为常规反应物)"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedNodeIds(doc.nodes.map((n) => n.id))}
                disabled={doc.nodes.length === 0}
                className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
                title="全选画布全部物质卡片 (Ctrl+A)"
              >
                <CheckSquare className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (targetReactionEdgeIds.length > 0) {
                    setOpenEdgeId(null);
                    void useWorkspaceStore.getState().deleteReactionEdges(targetReactionEdgeIds);
                  } else if (validBottomSelIds.length > 0) {
                    void deleteNodesBatch(validBottomSelIds);
                  }
                }}
                disabled={targetReactionEdgeIds.length === 0 && validBottomSelIds.length === 0}
                className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center cb-text-danger hover:cb-text-danger disabled:opacity-35"
                title={
                  targetReactionEdgeIds.length > 0
                    ? '删除选中反应的全部箭头（保留物质卡片，可 Ctrl+Z 撤销）'
                    : '删除选中的物质卡片 (Delete，可 Ctrl+Z 撤销)'
                }
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          );
        })()}

        <span className="cb-divider-v" />

        <button
          type="button"
          onClick={() => void autoBalanceAllReactions()}
          disabled={doc.edges.every((e) => e.reactants.length === 0 || e.products.length === 0)}
          className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
          title="一键配平：对画布中所有已绘制的反应自动配平计量数（未反应物质保持不变）"
        >
          <Scale className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => resetAllStoichiometryToDefault()}
          disabled={doc.nodes.length === 0}
          className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
          title="恢复足量：一键将画布中所有物质恢复为默认反应计量数（足量 / 自动配平）"
        >
          <InfinityIcon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (doc.nodes.length === 0) return;
            const laid = autoLayoutCanvas();
            fitBoundsToViewport(laid.bounds);
          }}
          disabled={doc.nodes.length === 0}
          className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
          title="自动排版画布并居中显示"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            const targetList =
              selectedNodeIds.length > 0
                ? doc.nodes.filter((n) => selectedNodeIds.includes(n.id))
                : activeNodeId
                  ? doc.nodes.filter((n) => n.id === activeNodeId)
                  : [];
            if (targetList.length > 0) {
              const minX = Math.min(...targetList.map((n) => n.x));
              const maxX = Math.max(...targetList.map((n) => n.x + CARD_W));
              const minY = Math.min(...targetList.map((n) => n.y));
              const maxY = Math.max(...targetList.map((n) => n.y + CARD_H));
              fitBoundsToViewport({ minX, maxX, minY, maxY });
            }
          }}
          disabled={selectedNodeIds.length === 0 && !activeNodeId}
          className="cb-btn-ghost cb-touch-target h-7 w-7 inline-flex items-center justify-center disabled:opacity-35"
          title="聚焦选中卡片到视口居中（快捷键 Shift+F）"
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (doc.nodes.length > 0) {
              const minX = Math.min(...doc.nodes.map((n) => n.x));
              const maxX = Math.max(...doc.nodes.map((n) => n.x + CARD_W));
              const minY = Math.min(...doc.nodes.map((n) => n.y));
              const maxY = Math.max(...doc.nodes.map((n) => n.y + CARD_H));
              fitBoundsToViewport({ minX, maxX, minY, maxY });
            } else {
              setPan({ x: 30, y: 20 });
              setZoom(0.95);
            }
          }}
          className="cb-btn-ghost cb-touch-target h-7 w-7 inline-flex items-center justify-center"
          title="适应全部卡片到视口居中（快捷键 F）"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setShowCanvasGrid((v) => !v)}
          className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center transition-colors"
          title={showCanvasGrid ? '隐藏背景网格（快捷键 G）' : '显示背景网格（快捷键 G）'}
        >
          {showCanvasGrid ? (
            <Grid3X3 className="w-3.5 h-3.5" />
          ) : (
            <Square className="w-3.5 h-3.5" />
          )}
        </button>

        <span className="cb-divider-v" />

        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.12).toFixed(2))))}
          className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center"
          title="缩小（快捷键 -）"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.12).toFixed(2))))}
          className="cb-btn-ghost h-7 w-7 inline-flex items-center justify-center"
          title="放大（快捷键 +）"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        {editingZoom ? (
          <input
            type="text"
            inputMode="numeric"
            autoFocus
            value={zoomDraft}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setZoomDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => {
              const cleaned = zoomDraft.replace(/%/g, '').trim();
              if (!cleaned) {
                setZoom(1.0);
              } else {
                const parsed = Number(cleaned);
                if (Number.isFinite(parsed) && parsed > 0) {
                  setZoom(Math.min(2.2, Math.max(0.35, Number((parsed / 100).toFixed(2)))));
                }
              }
              setEditingZoom(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const cleaned = zoomDraft.replace(/%/g, '').trim();
                if (!cleaned) {
                  setZoom(1.0);
                } else {
                  const parsed = Number(cleaned);
                  if (Number.isFinite(parsed) && parsed > 0) {
                    setZoom(Math.min(2.2, Math.max(0.35, Number((parsed / 100).toFixed(2)))));
                  }
                }
                setEditingZoom(false);
              } else if (e.key === 'Escape') {
                setEditingZoom(false);
              }
            }}
            aria-label="输入缩放百分比"
            title="输入缩放比例（35–220%），回车生效，留空回车重置为 100%"
            className="w-12 h-6 px-1 text-center font-mono font-medium text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-950 border cb-border-accent-soft cb-text-accent focus:outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setZoomDraft(String(Math.round(zoom * 100)));
              setEditingZoom(true);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setEditingZoom(false);
              setZoom(1.0);
            }}
            className="cb-btn-ghost font-mono font-medium text-[calc(0.6875rem*var(--cb-text-scale))] w-11 h-7 text-center"
            title="单击直接输入缩放比例（35–220%）；双击或按 0 重置为 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
        )}
      </div>

      {/* 原独立后备面板已彻底合并进统一反应卡片（绝不再出现第二套样式） */}

      {/* 未命中内置沙盒规则时的轻量快捷操作提示 */}
      {unmatchedMixPrompt && selectedNodeIds.filter((id) => doc.nodes.some((n) => n.id === id)).length < 2 && (
        <div
          data-layer="overlay"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="cb-bauhaus-card absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 bg-slate-900 text-xs"
        >
          <span className="text-slate-200 max-w-[360px] truncate" title={unmatchedMixPrompt.summary}>
            「{unmatchedMixPrompt.fromTitle}」+「{unmatchedMixPrompt.toTitle}」未命中内置沙盒规则
          </span>
          <button
            type="button"
            onClick={() => {
              const { fromId, toId } = unmatchedMixPrompt;
              setUnmatchedMixPrompt(null);
              void openPredictWithNodes([fromId, toId]);
            }}
            className="cb-btn-primary px-2.5 py-0.5 rounded-full font-semibold shrink-0"
            title="规则库未覆盖时，直接调用离线 ReactionT5 AI 预测产物"
          >
            ReactionT5 预测
          </button>
          <button
            type="button"
            onClick={() => {
              const { fromId, toId } = unmatchedMixPrompt;
              setUnmatchedMixPrompt(null);
              void connectNodesWithReaction(fromId, toId);
            }}
            className="cb-btn-secondary px-2.5 py-0.5 rounded-full font-semibold shrink-0"
          >
            连成 A → B
          </button>
          <button
            type="button"
            onClick={() => setUnmatchedMixPrompt(null)}
            className="p-0.5 rounded text-slate-400 hover:text-slate-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {showQuickAddModal && (
        <QuickAddSubstanceModal onClose={() => setShowQuickAddModal(false)} />
      )}

      {showAtlasModal && (
        <MechanismVisualViewer
          initialAtlasId={atlasModalId}
          dynamicEntry={activeReportDynamicMech}
          onClose={() => setShowAtlasModal(false)}
        />
      )}

      {showShortcutsModal && (
        <div
          data-layer="overlay"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          onClick={() => setShowShortcutsModal(false)}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700/90 shadow-2xl text-slate-200 overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5 shrink-0">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-4 h-4 cb-text-accent" />
                <h2 className="text-sm font-semibold text-slate-100">使用说明文档</h2>
                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                  v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-100"
                title="关闭（Esc）"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 分类目录栏 */}
            <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-slate-800 bg-slate-950/50 shrink-0 overflow-x-auto text-xs">
              {(
                [
                  { id: 'nav', label: '1. 画布导航与操控' },
                  { id: 'rendering', label: '2. 图面显示与渲染规则' },
                  { id: 'reaction', label: '3. 分子与反应推演' },
                  { id: 'labs', label: '4. 专业实验室与核化学' },
                  { id: 'workspace', label: '5. 组件、外观与多端' },
                  { id: 'shortcuts', label: '6. 快捷键速查' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setManualTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap ${
                    manualTab === tab.id
                      ? 'cb-bg-accent-soft cb-text-accent border cb-border-accent-soft'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-5 text-xs space-y-4">
              {manualTab === 'nav' && (
                <div className="space-y-4">
                  {/* 图解区：八象限漫游 + 右键瞬移/鸟瞰（浅色清晰图解） */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                      <div className="w-full text-[11px] font-semibold cb-text-accent mb-2">图解：移动模式（M）八象限持续漫游</div>
                      <svg viewBox="0 0 280 156" className="w-full max-w-[280px] h-auto" aria-label="八象限持续漫游示意图">
                        <rect x="6" y="6" width="268" height="144" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                        {/* 8 象限分割线 */}
                        <line x1="140" y1="10" x2="140" y2="146" stroke="#cbd5e1" strokeDasharray="3 3" strokeWidth="1" />
                        <line x1="12" y1="78" x2="268" y2="78" stroke="#cbd5e1" strokeDasharray="3 3" strokeWidth="1" />
                        <line x1="72" y1="10" x2="208" y2="146" stroke="#e2e8f0" strokeDasharray="3 3" strokeWidth="1" />
                        <line x1="208" y1="10" x2="72" y2="146" stroke="#e2e8f0" strokeDasharray="3 3" strokeWidth="1" />
                        {/* 速度外圈与中心静止死区 */}
                        <circle cx="140" cy="78" r="54" fill="none" stroke="#0284c7" strokeOpacity="0.3" strokeDasharray="4 3" />
                        <circle cx="140" cy="78" r="20" fill="#f1f5f9" stroke="#64748b" strokeWidth="1.2" />
                        <text x="140" y="81" textAnchor="middle" fill="#475569" fontSize="9" fontWeight="600">静止区</text>
                        {/* 8 个方向箭头 */}
                        <path d="M140 50 L140 24 M135 30 L140 23 L145 30" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M140 106 L140 132 M135 126 L140 133 L145 126" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M112 78 L80 78 M86 73 L79 78 L86 83" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M168 78 L200 78 M194 73 L201 78 L194 83" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M120 58 L98 36 M98 44 L97 35 L106 36" stroke="#ea580c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                        <path d="M160 58 L182 36 M174 36 L183 35 L182 44" stroke="#ea580c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                        <path d="M120 98 L98 120 M106 120 L97 121 L98 112" stroke="#ea580c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                        <path d="M160 98 L182 120 M182 112 L183 121 L174 120" stroke="#ea580c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                        {/* 高亮按住光标示例 */}
                        <circle cx="216" cy="40" r="5" fill="#d97706" />
                        <text x="216" y="28" textAnchor="middle" fill="#b45309" fontSize="9" fontWeight="600">按住左键</text>
                        <text x="234" y="56" textAnchor="middle" fill="#64748b" fontSize="8">越远越快</text>
                      </svg>
                    </div>

                    <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                      <div className="w-full text-[11px] font-semibold cb-text-success mb-2">图解：移动模式右键短按瞬移 / 长按鸟瞰</div>
                      <svg viewBox="0 0 280 156" className="w-full max-w-[280px] h-auto" aria-label="右键短按瞬移与长按鸟瞰示意图">
                        <rect x="6" y="6" width="268" height="144" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                        {/* 上半：短按瞬移 */}
                        <text x="18" y="25" fill="#047857" fontSize="9.5" fontWeight="600">短按右键 (&lt; 0.22s)：瞬移居中</text>
                        <rect x="18" y="32" width="76" height="36" rx="4" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1" />
                        <circle cx="76" cy="48" r="4" fill="#059669" />
                        <text x="44" y="54" fill="#475569" fontSize="8">点击目标</text>
                        <path d="M102 50 L146 50 M140 45 L147 50 L140 55" stroke="#059669" strokeWidth="1.6" fill="none" strokeLinecap="round" />
                        <rect x="156" y="32" width="106" height="36" rx="4" fill="#ecfdf5" stroke="#059669" strokeWidth="1.2" />
                        <circle cx="209" cy="50" r="4.5" fill="#059669" />
                        <line x1="199" y1="50" x2="219" y2="50" stroke="#059669" strokeOpacity="0.45" />
                        <line x1="209" y1="40" x2="209" y2="60" stroke="#059669" strokeOpacity="0.45" />
                        <text x="209" y="64" textAnchor="middle" fill="#065f46" fontSize="8" fontWeight="600">平滑居中</text>

                        {/* 下半：长按鸟瞰 */}
                        <line x1="18" y1="78" x2="262" y2="78" stroke="#e2e8f0" strokeWidth="1" />
                        <text x="18" y="95" fill="#b45309" fontSize="9.5" fontWeight="600">长按右键 (≥ 0.22s)：全局鸟瞰 → 松开着陆</text>
                        <rect x="18" y="102" width="66" height="38" rx="4" fill="#fffbeb" stroke="#d97706" strokeDasharray="3 2" strokeWidth="1.2" />
                        <rect x="26" y="110" width="14" height="9" rx="1.5" fill="#cbd5e1" />
                        <rect x="46" y="122" width="14" height="9" rx="1.5" fill="#cbd5e1" />
                        <rect x="58" y="108" width="14" height="9" rx="1.5" fill="#f59e0b" fillOpacity="0.3" stroke="#d97706" strokeWidth="0.9" />
                        <text x="51" y="137" textAnchor="middle" fill="#92400e" fontSize="7.5" fontWeight="600">缩小全景</text>
                        <path d="M90 121 L122 121 M116 116 L123 121 L116 126" stroke="#d97706" strokeWidth="1.5" fill="none" strokeLinecap="round" />
                        <rect x="128" y="102" width="56" height="38" rx="4" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1" />
                        <circle cx="156" cy="118" r="7" fill="none" stroke="#d97706" strokeWidth="1.2" />
                        <circle cx="156" cy="118" r="2" fill="#d97706" />
                        <text x="156" y="136" textAnchor="middle" fill="#334155" fontSize="7.5">移动瞄准</text>
                        <path d="M190 121 L212 121 M206 116 L213 121 L206 126" stroke="#0284c7" strokeWidth="1.5" fill="none" strokeLinecap="round" />
                        <rect x="218" y="102" width="44" height="38" rx="4" fill="#f0f9ff" stroke="#0284c7" strokeWidth="1.2" />
                        <rect x="228" y="112" width="24" height="14" rx="2" fill="#0284c7" fillOpacity="0.18" stroke="#0284c7" strokeWidth="1" />
                        <text x="240" y="136" textAnchor="middle" fill="#0369a1" fontSize="7.5" fontWeight="600">原倍着陆</text>
                      </svg>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">三种画布操控模式（右下角切换）</div>
                      <ul className="space-y-2 text-slate-300 leading-relaxed">
                        <li>
                          <span className="font-semibold text-slate-100">选择模式（V）：</span>
                          左键单击选中分子卡片或直接单击反应箭头/标签选中反应（Shift 加选），左键拖拽空白处矩形框选；右键或中键拖拽平移画布。
                        </li>
                        <li>
                          <span className="font-semibold text-slate-100">拖动模式（H）：</span>
                          左键像抓手一样直接拖动画布，右键拉框多选；在任意模式下按住 <kbd className="px-1 py-0.5 rounded bg-slate-800 font-mono">Space</kbd> 亦可临时抓手拖动。
                        </li>
                        <li>
                          <span className="font-semibold text-slate-100">移动模式（M）：</span>
                          以画布中心划分为上下左右与 4 个 45° 斜角共 8 个象限，鼠标移入任意象限并<strong>按住左键</strong>即可持续朝该方向漫游（离中心越远速度越快）。
                        </li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-success">移动模式右键专属定位（瞬移 + 鸟瞰）</div>
                      <ul className="space-y-2 text-slate-300 leading-relaxed">
                        <li>
                          <span className="font-semibold text-slate-100">右键短按（瞬移）：</span>
                          在移动模式下轻点鼠标右键，画布视口立刻平滑居中定位到所点击的位置。
                        </li>
                        <li>
                          <span className="font-semibold text-slate-100">右键长按（鸟瞰着陆）：</span>
                          按住鼠标右键约 0.22 秒进入全局鸟瞰缩放，移动光标瞄准任意目标区域，松开右键即恢复原缩放并精准着陆到光标所指位置。
                        </li>
                        <li>
                          <span className="font-semibold text-slate-100">缩放与视图辅助：</span>
                          滚轮以光标为中心缩放；右下角依次提供聚焦选中（Shift+F）、适应全部（F）、背景网格开关（G），以及缩小（-）、放大（+）与可单击直编的比例显示（双击或按 0 重置 100%）。
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'rendering' && (
                <div className="space-y-4">
                  {/* 图解区：大 π 键/锯齿链/Clar 与 无 Halo 断口/孤对避让 */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                      <div className="w-full text-[11px] font-semibold cb-text-accent mb-2">
                        图解：离域大 π 键、开放锯齿链直连与 Clar 规则
                      </div>
                      <svg viewBox="0 0 280 148" className="w-full max-w-[280px] h-auto" aria-label="大π键与Clar渲染规则示意图">
                        <rect x="4" y="4" width="272" height="140" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                        {/* 左上：萘 Clar 迁移箭头（1:1 虚实比） */}
                        <polygon points="32,36 52,24 72,36 72,58 52,70 32,58" fill="none" stroke="#181715" strokeWidth="2" strokeLinejoin="round" />
                        <polygon points="72,36 92,24 112,36 112,58 92,70 72,58" fill="none" stroke="#181715" strokeWidth="2" strokeLinejoin="round" />
                        <circle cx="52" cy="47" r="11.5" fill="none" stroke="#181715" strokeWidth="2" />
                        <line x1="65" y1="47" x2="90" y2="47" stroke="#181715" strokeWidth="2" strokeDasharray="3.6 3.6" strokeLinecap="butt" />
                        <polygon points="90,43.5 97,47 90,50.5" fill="#181715" />
                        <text x="72" y="86" textAnchor="middle" fill="#475569" fontSize="8.5" fontWeight="600">纯实线内切圆 + 1:1 Clar 迁移箭头</text>

                        {/* 右上：开壳自由基红点外向对称避键 */}
                        <line x1="178" y1="48" x2="156" y2="35" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <line x1="178" y1="48" x2="200" y2="35" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <line x1="178" y1="48" x2="178" y2="73" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <circle cx="178" cy="36" r="3.4" fill="#dc2626" />
                        <line x1="238" y1="48" x2="216" y2="61" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <line x1="238" y1="48" x2="260" y2="61" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <line x1="238" y1="48" x2="238" y2="23" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <circle cx="238" cy="60" r="3.4" fill="#dc2626" />
                        <text x="208" y="86" textAnchor="middle" fill="#b91c1c" fontSize="8.5" fontWeight="600">开壳双自由基 · 外向对称避键</text>

                        {/* 下半：开放锯齿链完整内切圆弧 + 直线段直连 */}
                        <line x1="14" y1="95" x2="266" y2="95" stroke="#e2e8f0" strokeWidth="1" />
                        <polyline points="32,126 62,109 92,126 122,109 152,126 182,109 212,126" fill="none" stroke="#181715" strokeWidth="2" strokeLinejoin="round" />
                        <path d="M 48 111 A 14 14 0 0 1 76 111 L 108 111 A 14 14 0 0 1 136 111 L 168 111 A 14 14 0 0 1 196 111" fill="none" stroke="#1446A0" strokeWidth="2" strokeLinecap="round" />
                        <text x="140" y="139" textAnchor="middle" fill="#1446A0" fontSize="8.5" fontWeight="600">开放锯齿离域链：完整内切圆弧 + 相邻弧端直线直连</text>
                      </svg>
                    </div>

                    <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                      <div className="w-full text-[11px] font-semibold cb-text-success mb-2">
                        图解：无 Halo 平行交叉断口、紧凑孤对与超价门控
                      </div>
                      <div className="w-full rounded-lg bg-white border border-slate-300 px-2 py-2 flex flex-col items-center">
                        <svg viewBox="0 0 280 94" className="w-full max-w-[280px] h-auto" aria-label="交叉断口与孤对电子规则示意图">
                          {/* 左：无 Halo 平行交叉断口 */}
                          <line x1="24" y1="68" x2="51" y2="47" stroke="#181715" strokeWidth="2.4" strokeLinecap="butt" />
                          <line x1="63" y1="38" x2="90" y2="17" stroke="#181715" strokeWidth="2.4" strokeLinecap="butt" />
                          <line x1="28" y1="20" x2="86" y2="66" stroke="#181715" strokeWidth="2.4" strokeLinecap="round" />
                          <text x="57" y="84" textAnchor="middle" fill="#047857" fontSize="8.5" fontWeight="600">无 Halo 平行断口 (s/2)</text>

                          {/* 中：35Cl- 8e 紧凑成对避让质量数 */}
                          <text x="131" y="34" fill="#181715" fontSize="8.5" fontWeight="700">35</text>
                          <text x="148" y="49" textAnchor="middle" fill="#059669" fontSize="15" fontWeight="700">Cl</text>
                          <circle cx="144" cy="27" r="1.8" fill="#1d4ed8" />
                          <circle cx="152" cy="27" r="1.8" fill="#1d4ed8" />
                          <circle cx="144" cy="59" r="1.8" fill="#1d4ed8" />
                          <circle cx="152" cy="59" r="1.8" fill="#1d4ed8" />
                          <circle cx="164" cy="40" r="1.8" fill="#1d4ed8" />
                          <circle cx="164" cy="48" r="1.8" fill="#1d4ed8" />
                          <circle cx="132" cy="48" r="1.8" fill="#1d4ed8" />
                          <circle cx="136" cy="54" r="1.8" fill="#1d4ed8" />
                          <text x="148" y="84" textAnchor="middle" fill="#1d4ed8" fontSize="8.5" fontWeight="600">8e 紧凑成对避质量数</text>

                          {/* 右：全维立体标注 R/S & E/Z & P/M */}
                          <rect x="196" y="20" width="66" height="48" rx="6" fill="#f8fafc" stroke="#cbd5e1" />
                          <text x="229" y="39" textAnchor="middle" fill="#b45309" fontSize="11" fontWeight="700">(R) · (E)</text>
                          <text x="229" y="57" textAnchor="middle" fill="#7c3aed" fontSize="11" fontWeight="700">(P) / (M)</text>
                          <text x="229" y="84" textAnchor="middle" fill="#6d28d9" fontSize="8.5" fontWeight="600">全维立体同步标注</text>
                        </svg>
                        <div className="mt-1.5 w-full border-t border-slate-200 pt-1.5 text-center space-y-0.5 text-[10px] leading-snug">
                          <div className="text-slate-900 font-semibold">
                            全分子平均显示键长基准 L̄：多键间距 = 0.10 L̄ · 内切圆半径 r = a − 0.10 L̄
                          </div>
                          <div className="text-slate-600">
                            富勒烯 C₆₀ 零短双键粘连 · 主族扩壳阈值（卤素 14e / 稀有气体 16e–18e）确保 IF₇ 零误报
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">离域大 π 键与 Clar 芳香性引擎</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>统一纯实线内切圆/圆弧</strong>：芳香环与离域体系采用与化学键等宽的纯实线内切圆（1.0 px 标准态半径 <span className="font-mono text-slate-100">r = a − 0.10L̄</span>，随线宽等比联动），并可通过底部「绘图参数」或设置中心 <strong>粗细倍率（0.5×–2.0×，默认标准 1.0× = 1.0 px）</strong> 联动缩放（同一倍率同时缩放图面键距、字体/标注与键宽）。</li>
                        <li>• <strong>开放锯齿离域链</strong>：如 <span className="font-mono text-slate-100">CH₂CH=CHCH=CHCH=CH₂⁺</span>，每个凹拐点保留完整内切圆弧，相邻圆弧端点直接以单条直线段连接，无延长切线与多余折角。</li>
                        <li>• <strong>Clar 迁移箭头与开壳双自由基</strong>：稠环多解迁移以严格 <strong>1:1 虚实比</strong>带箭头虚线表示；基于 Tarjan 桥边与苯系二分图第一性原理识别齐齐巴宾烃、并七苯（n ≥ 7）等开壳双自由基，红点沿相对分子质心最朝外的最大键角平分线对称放置，富勒烯零误报。</li>
                        <li>• <strong>2D / 3D 一键芳香化 (Π)</strong>：在 2D/3D 编辑器中框选多条共轭键并点击「一键芳香化(Π)」，可手动构建自定义大 π 键并自动同步至 3D 视口芳香圆环。</li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-success">几何排版、立体标注与价态诊断规则</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>平均显示键长基准（L̄）</strong>：所有双键/三键间距统一按全分子平均显示键长 <span className="font-mono text-slate-100">0.10L̄</span> 计算，确保富勒烯 Schlegel 投影内外圈双键均匀清晰、零粘连。</li>
                        <li>• <strong>无 Halo 平行交叉断口</strong>：三维立体交叉键与背景离域弧采用 SVG 平行裁剪遮罩，单侧垂直留白恒为 <span className="font-mono text-slate-100">baseStroke / 2</span>，彻底消除白边与斜切锯齿。</li>
                        <li>• <strong>紧凑孤对电子与金属 * 脚注</strong>：4e/6e/8e 孤对电子两两紧凑成对排布并自动避让左上角质量数角标；过渡金属配合物在开启孤对显示时以紧致 <span className="font-mono text-slate-100">*</span> 提示 d 电子与配位环境。</li>
                        <li>• <strong>全维立体标注与主族超价门控</strong>：无互斥同时标注四面体手性 <strong>R/S</strong>、双键几何 <strong>E/Z</strong> 与螺烯螺旋手性 <strong>P/M</strong>；第 3+ 周期主族超价阈值支持卤素 <strong>14e</strong>（如 <span className="font-mono text-slate-100">IF₇</span>）与稀有气体 <strong>16e/18e</strong>，消除闭壳超价误报。</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'reaction' && (
                <div className="space-y-4">
                  {/* 图解区：碰撞自动推演 vs 端口拉线建步骤（浅色清晰图解） */}
                  <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
                    <div className="text-[11px] font-semibold cb-text-accent mb-2">图解：两种核心反应推演方式</div>
                    <svg viewBox="0 0 580 124" className="w-full h-auto" aria-label="碰撞混合与端口拉线反应示意图">
                      <rect x="4" y="4" width="276" height="116" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                      <text x="16" y="22" fill="#0369a1" fontSize="10" fontWeight="600">方式 A：拖拽分子卡片碰撞 / 框选 → 自动推演</text>
                      <rect x="20" y="38" width="66" height="44" rx="5" fill="#f8fafc" stroke="#94a3b8" />
                      <text x="53" y="64" textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="600">苯 C₆H₆</text>
                      <path d="M92 60 L124 60 M118 55 L125 60 L118 65" stroke="#0284c7" strokeWidth="1.6" fill="none" strokeDasharray="3 2" />
                      <rect x="130" y="38" width="66" height="44" rx="5" fill="#f0f9ff" stroke="#0284c7" strokeWidth="1.4" />
                      <text x="163" y="64" textAnchor="middle" fill="#0369a1" fontSize="10" fontWeight="600">液溴 Br₂</text>
                      <path d="M202 60 L220 60 M215 56 L221 60 L215 64" stroke="#059669" strokeWidth="1.6" fill="none" />
                      <rect x="224" y="38" width="46" height="44" rx="5" fill="#ecfdf5" stroke="#059669" />
                      <text x="247" y="57" textAnchor="middle" fill="#065f46" fontSize="9" fontWeight="600">溴苯</text>
                      <text x="247" y="71" textAnchor="middle" fill="#047857" fontSize="8">+ HBr</text>
                      <text x="142" y="106" textAnchor="middle" fill="#475569" fontSize="8.5">亦支持框选 ≥2 张卡片后，点击顶部「自动推演」</text>

                      <rect x="300" y="4" width="276" height="116" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                      <text x="312" y="22" fill="#b45309" fontSize="10" fontWeight="600">方式 B：右侧端口拉线 → 建立显式合成步骤</text>
                      <rect x="316" y="44" width="68" height="42" rx="5" fill="#f8fafc" stroke="#94a3b8" />
                      <text x="350" y="69" textAnchor="middle" fill="#0f172a" fontSize="10">底物 A</text>
                      <circle cx="384" cy="65" r="4.5" fill="#d97706" />
                      <line x1="389" y1="65" x2="482" y2="65" stroke="#d97706" strokeWidth="1.8" />
                      <polygon points="482,60 492,65 482,70" fill="#d97706" />
                      <rect x="406" y="32" width="64" height="20" rx="4" fill="#fffbeb" stroke="#d97706" strokeWidth="0.9" />
                      <text x="438" y="45" textAnchor="middle" fill="#92400e" fontSize="8.5" fontWeight="600">催化剂 / Δ</text>
                      <text x="438" y="81" textAnchor="middle" fill="#475569" fontSize="8">ΔG · ΔG‡ · 配平</text>
                      <rect x="494" y="44" width="68" height="42" rx="5" fill="#ecfdf5" stroke="#059669" />
                      <text x="528" y="69" textAnchor="middle" fill="#065f46" fontSize="10">产物 B</text>
                      <text x="438" y="106" textAnchor="middle" fill="#475569" fontSize="8.5">单击反应箭头直接选中；拖物质到箭头可加共反应物</text>
                    </svg>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">分子编辑与反应连线</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>双击分子卡片</strong>：进入 2D 结构编辑器绘制或修改原子、键级、手性与电荷。</li>
                        <li>• <strong>拖拽碰撞 / 框选推演</strong>：将一个分子拖到另一卡片上，或框选 ≥2 张卡片点击「自动推演」，支持多步级联反应（如 Fe + Br₂ → FeBr₃ 催化苯溴代）。</li>
                        <li>• <strong>直接单击反应选中</strong>：点击反应箭头或条件标签直接打开反应详情面板，支持「简洁 / 完整」双模式切换与「重算 ΔG」。</li>
                        <li>• <strong>角标计量数与恢复足量</strong>：点击卡片角标切换 ×n / 过量 / 足量；右下角 <span className="font-mono text-slate-100">∞</span> 按钮一键恢复全部物质为足量，天平按钮一键配平已绘制反应。</li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-warn">机理步骤、热力学与条件沙盒</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>机理与弯箭头</strong>：反应详情页可展开逐基元步骤、弯箭头电子流及关键中间体（如 Wheland σ-络合物），点击中间体即可在多功能查看器中查看独立 2D/3D 构型。</li>
                        <li>• <strong>能垒剖面与实时热力学</strong>：自动按 ΔG 正负绘制反应坐标能垒剖面，结合无机 GEM / 键能 / 离线 xTB 估算 ΔG 与 ΔG‡，支持一键进入「宏观实验」仿真。</li>
                        <li>• <strong>级联重算</strong>：上游物质、浓度（如稀酸/浓酸）或计量数变化时，点击右上角「全路线待重算」按拓扑序同步全部下游产物。</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'labs' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">量子、波谱与结构实验室</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>量子与波谱计算</strong>：内置休克尔分子轨道（HMO/FMO）、杂化与 VSEPR 分析（自动识别单原子离子、端基原子及含氧酸根/羧酸根共振等价）、氢原子波函数、¹H/¹³C NMR 与 IR/HRMS 预测、无机晶体场（CFT）及热力学/酸碱滴定计算。</li>
                        <li>• <strong>多功能查看器（3D 与物性）</strong>：实时生成 MMFF94s 3D 构象、VdW/ESP 表面、分子轨道叠加；桌面端支持调用本地 GFN2-xTB / GFN-FF 几何优化与福井指数计算。</li>
                        <li>• <strong>核化学实验室</strong>：内置 AME2020/SEMF 核素库与解析 Bateman 动力学曲线，支持不限步数的完整多步衰变链（含 <strong>¹⁹²Ir</strong> 等工业/医学源与真实 <strong>γ 光子</strong> 产物卡片）、简洁红色单线核反应箭头，以及 <strong>e⁻ / ν̄ₑ / γ</strong> 无伪氢独立 3D 亚原子粒子球。</li>
                        <li>• <strong>晶体、相图与异构体</strong>：支持常见晶体晶胞 3D 浏览、单/双组分相图交互、同分异构体生成与逆合成多步路线规划。</li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-success">物质库、草稿纸与 AI 辅助</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>添加物质与物质百科</strong>：在「添加物质到画布」中单击任意卡片可展开完整物性、用途、GHS 警示与 SMILES；稀硫酸/浓硫酸、稀硝酸/浓硝酸、稀盐酸/浓盐酸均已独立收录以便精准推演。</li>
                        <li>• <strong>元素周期表与宏观实验</strong>：查看完整 118 种元素周期律与电子排布；在「宏观实验」中模拟试管/烧瓶色变、沉淀与气体产率曲线。</li>
                        <li>• <strong>自由草稿纸（单页融合）</strong>：同一草稿页内同时支持画笔/直线/贝塞尔曲线/箭头/形状/橡皮擦/取色器绘图、可拖拽文字便签、直接从画布拖入分子卡片副本，以及粘贴/导入截图贴图。</li>
                        <li>• <strong>OCSR 识图与 AI Copilot</strong>：支持拍照/截图识别结构式；AI 助手支持「安全模式」与「完全权限」（红色标识），可查阅或按指令编辑画布。</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'workspace' && (
                <div className="space-y-4">
                  {/* 图解区：工作台三区布局地图（浅色清晰图解） */}
                  <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
                    <div className="text-[11px] font-semibold cb-text-success mb-2">图解：工作台三区布局导览</div>
                    <svg viewBox="0 0 580 142" className="w-full h-auto" aria-label="工作台三区布局示意图">
                      <rect x="4" y="4" width="572" height="134" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                      {/* 顶栏 */}
                      <rect x="14" y="12" width="552" height="26" rx="4" fill="#f8fafc" stroke="#0284c7" strokeWidth="1" />
                      <text x="24" y="28" fill="#0f172a" fontSize="9" fontWeight="600">顶栏</text>
                      <rect x="54" y="17" width="118" height="16" rx="3" fill="#ffffff" stroke="#94a3b8" />
                      <text x="113" y="28" textAnchor="middle" fill="#64748b" fontSize="8">搜索（空格显示全部）</text>
                      <rect x="180" y="17" width="44" height="16" rx="3" fill="#fef3c7" stroke="#f59e0b" strokeWidth="0.6" />
                      <text x="202" y="28" textAnchor="middle" fill="#92400e" fontSize="8">收藏夹</text>
                      <rect x="230" y="17" width="38" height="16" rx="3" fill="#e0f2fe" stroke="#0284c7" strokeWidth="0.6" />
                      <text x="249" y="28" textAnchor="middle" fill="#0369a1" fontSize="8">组件</text>
                      <rect x="274" y="17" width="44" height="16" rx="3" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="0.6" />
                      <text x="296" y="28" textAnchor="middle" fill="#334155" fontSize="8">工具箱</text>
                      <rect x="410" y="17" width="40" height="16" rx="3" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="0.6" />
                      <text x="430" y="28" textAnchor="middle" fill="#334155" fontSize="8">保存</text>
                      <rect x="456" y="17" width="40" height="16" rx="3" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="0.6" />
                      <text x="476" y="28" textAnchor="middle" fill="#334155" fontSize="8">导出</text>
                      <rect x="502" y="17" width="56" height="16" rx="3" fill="#ccfbf1" stroke="#0d9488" strokeWidth="0.8" />
                      <text x="530" y="28" textAnchor="middle" fill="#115e59" fontSize="8" fontWeight="600">⚙ 设置</text>

                      {/* 中央无限画布 */}
                      <rect x="14" y="44" width="552" height="54" rx="4" fill="#fafaf9" stroke="#cbd5e1" strokeDasharray="4 3" />
                      <text x="290" y="74" textAnchor="middle" fill="#475569" fontSize="10">无限反应画布（分子卡片 · 反应箭头 · 计量配平 · 机理展开）</text>

                      {/* 左下角纯文字操作坞 */}
                      <rect x="14" y="104" width="232" height="26" rx="4" fill="#ecfdf5" stroke="#059669" strokeWidth="1" />
                      <text x="130" y="120" textAnchor="middle" fill="#065f46" fontSize="8.5" fontWeight="600">添加物质 │ 机理图谱 │ 绘图参数(含屏幕布局) │ 说明文档</text>

                      {/* 右下角操控坞 */}
                      <rect x="262" y="104" width="304" height="26" rx="4" fill="#fffbeb" stroke="#d97706" strokeWidth="1" />
                      <text x="414" y="120" textAnchor="middle" fill="#92400e" fontSize="8.5" fontWeight="600">选择·拖动·移动 │ 撤销·重做·刷新·≡ │ 聚焦·适应·网格 │ -·+·100%</text>
                    </svg>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">顶栏搜索、收藏夹、组件与外观</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>搜索、结构简式直译与收藏夹</strong>：顶栏输入中文名、CAS、SMILES 或带上下标与电荷的结构简式（如 <span className="font-mono text-slate-100">CH₂CH=CHCH=CHCH=CH₂⁺</span>）即可毫秒解析上画布（输入<strong>空格</strong>显示全部候选）；点击星标 ★ 收藏常用物质，随配置文件自动持久化。</li>
                        <li>• <strong>独立「组件」开关</strong>：随时显隐多功能查看器、实验计算、草稿纸、AI 助手与批量 SDF 表；顶栏「保存 / 导出」支持 `.r2c`、SVG、PNG、ELN 实验单与配置文件导入导出。</li>
                        <li>• <strong>左下角「绘图参数」</strong>：切换 2D 原子/氢显示（智能/全展开/杂原子/全合并/自定义）、大 π 键与芳香性、粗细倍率（0.5×–2.0×，默认标准 1.0× = 1.0 px，同时缩放图面键距、字体/标注与键宽）、孤对电子、全维立体标注（R/S &amp; E/Z &amp; P/M）、氢键标注、福井热图以及<strong>屏幕布局</strong>。</li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-success">桌面端、移动端与 Web 端差异</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>全端共享能力</strong>：无限画布、2D 编辑、全部规则与 WASM 反应推演、3D 构象、VSEPR/HMO/波谱/周期表/物质百科/宏观实验/草稿纸均在桌面、Android 与 Web 端一致可用。</li>
                        <li>• <strong>桌面端专属能力</strong>：本地 GFN2-xTB / GFN-FF / ORCA 量子化学引擎计算、大体积本地缓存与系统原生文件读写。</li>
                        <li>• <strong>Web 端增强</strong>：免安装即开即用，支持云端 56 万物质库毫秒检索与按需缓存轻量化 ONNX 化学模型。</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'shortcuts' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                    <div className="font-semibold cb-text-success">画布与视图快捷键</div>
                    <ul className="space-y-1.5 text-slate-300">
                      <li className="flex justify-between gap-2"><span>选择模式</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">V</kbd></li>
                      <li className="flex justify-between gap-2"><span>拖动模式（抓手）</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">H</kbd></li>
                      <li className="flex justify-between gap-2"><span>移动模式（八象限漫游）</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">M</kbd></li>
                      <li className="flex justify-between gap-2"><span>自动排版并适配视口</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">L</kbd></li>
                      <li className="flex justify-between gap-2"><span>适应全部 / 聚焦选中</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">F / Shift+F</kbd></li>
                      <li className="flex justify-between gap-2"><span>放大/缩小/100%</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">+ / - / 0</kbd></li>
                      <li className="flex justify-between gap-2"><span>显示/隐藏背景网格</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">G</kbd></li>
                      <li className="flex justify-between gap-2"><span>打开/关闭本说明文档</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">?</kbd></li>
                    </ul>
                  </div>

                  <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                    <div className="font-semibold cb-text-warn">编辑与全局快捷键</div>
                    <ul className="space-y-1.5 text-slate-300">
                      <li className="flex justify-between gap-2"><span>全局命令面板</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+K</kbd></li>
                      <li className="flex justify-between gap-2"><span>撤销 / 重做</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+Z / Ctrl+Y</kbd></li>
                      <li className="flex justify-between gap-2"><span>全选画布节点</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+A</kbd></li>
                      <li className="flex justify-between gap-2"><span>复制选中节点</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+D</kbd></li>
                      <li className="flex justify-between gap-2"><span>粘贴 SMILES / MOL / CDXML</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+V</kbd></li>
                      <li className="flex justify-between gap-2"><span>微调坐标或移动视口（Shift 加速）</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">↑ ↓ ← →</kbd></li>
                      <li className="flex justify-between gap-2"><span>关闭当前弹窗 / 取消选中</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Esc</kbd></li>
                      <li className="flex justify-between gap-2"><span>删除选中节点</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Delete</kbd></li>
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
    </div>
  );
};