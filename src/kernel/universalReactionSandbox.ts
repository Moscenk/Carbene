import quickSubstancePresetsData from '../data/quick_substance_presets.json';
import { buildInorganicRedoxProducts } from './productGraphRewriter';
import {
  deduceGeneralInorganicAndOrganicRules,
  deduceSingleReactantThermalDecomposition,
} from './inorganicGeneralRules';
import { passesCarbonConservationGate, tryBimolecularGraphCoupling } from './bimolecularCoupling';
import { tryOrganicGraphReactionRules } from './organicReactionRules';
import { generateGenericGraphCandidates } from './graphReactionGenerator';
import { evaluateRedoxPair } from './inorganicRedoxEngine';
import { balanceReactionEquation } from './dagAndExport';
import { identifyCatalyst, partitionCatalystsContextual } from '../data/catalystRegistry';
import { MECHANISM_VISUAL_ATLAS } from '../data/mechanismVisualAtlas';
import {
  formatCanonicalStepLabel,
  resolveCanonicalReactionName,
} from '../data/reactionNameRegistry';

/**
 * 严格从统一反应名称库映射标准反应名称（禁止自由文本、方程式或非标准命名）。
 */
function formatShortReactionLabel(rawTitle: string, reactionClass?: string): string {
  return resolveCanonicalReactionName(rawTitle, reactionClass);
}
import { collectSpectatorSolventIds, evaluateSolventInterference, resolveEffectiveSolventWithNodes } from '../data/solventDescriptors';
import type { RedoxEvidenceSummary } from './redoxEvidence';
import {
  evaluatePolymerReactionWasmSync,
  parseSmilesWasmSync,
} from './chemCoreWasm';
import {
  sandboxCheckEdgeConservationWasmSync,
  sandboxCheckSurfacePassivationWasmSync,
  sandboxHasHyperReactiveWasmSync,
  sandboxLightModeToWavelengthWasmSync,
  sandboxNormalizeConditionsWasmSync,
  sandboxNormalizeLightModeWasmSync,
  sandboxPressureDgCorrWasmSync,
  sandboxScoreMultiPairWasmSync,
  sandboxTryClassicChannelWasmSync,
  sandboxTryHaberBoschWasmSync,
  sandboxTryLewisAdductWasmSync,
  sandboxTryThiosulfinateWasmSync,
  sandboxWavelengthToLightModeWasmSync,
  type SandboxChannelWireResult,
} from './sandboxCoreWasm';
import { analyzeGraphLocal, computeSummary, cloneGraph, isPolymerGraph } from './localKernel';
import { analyzeReactionEdge } from '../data/reactionKnowledgeBase';
import { checkReagentCompatibility } from './reagentSafety';
import {
  evaluateSynergisticMixtureReaction,
  preprocessMixtureNodes,
} from './mixtureEngine';
import {
  evaluateMixtureReactivityLocal,
  hasTransitionMetalCoordinationComplex,
  inspectSolventReagentConflicts,
  type CurvedArrowSuggestionLocal,
  type SolventConflictReport,
  type SolventRecommendation,
} from './propertyReactivityEngine';
import type {
  BondStereo,
  CanvasNode,
  CanvasNodeKind,
  ChemGraph,
  ReactionArrowKind,
} from './types';

export type QuickSubstanceDomain = 'inorganic' | 'coordination' | 'carbene_radical' | 'organic';

export interface PresetAtomSpec {
  id: number;
  z: number;
  x: number;
  y: number;
  formal_charge?: number;
  radical_electrons?: number;
  implicit_h?: number;
  lone_pairs?: number;
}

export interface PresetBondSpec {
  id: number;
  from: number;
  to: number;
  order: number;
  stereo?: BondStereo;
}

export interface QuickSubstancePreset {
  id: string;
  title: string;
  formulaHint: string;
  domain: QuickSubstanceDomain;
  tag: string;
  kind?: CanvasNodeKind;
  spinLabel?: string;
  notes: string;
  /** 若设 explicitH=true，则保留精确的 implicit_h / lone_pairs / radical_electrons（卡宾/自由基/配合物必须为 true） */
  explicitH?: boolean;
  atoms: PresetAtomSpec[];
  bonds: PresetBondSpec[];
}

export function buildPresetGraph(
  id: string,
  atoms: PresetAtomSpec[],
  bonds: PresetBondSpec[],
  explicitH = false
): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map((a) => ({
      id: a.id,
      atomic_num: a.z,
      formal_charge: a.formal_charge ?? 0,
      radical_electrons: a.radical_electrons ?? 0,
      isotope: null,
      pos_2d: [a.x, a.y],
      pos_3d: null,
      implicit_h: a.implicit_h ?? 0,
      lone_pairs: a.lone_pairs ?? 0,
    })),
    bonds: bonds.map((b) => ({
      id: b.id,
      from: b.from,
      to: b.to,
      order: b.order,
      stereo: b.stereo ?? 'None',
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
  return analyzeGraphLocal(raw, !explicitH).graph;
}

/**
 * 覆盖无机 / 配合物 / 卡宾与自由基 / 经典有机四大板块的快捷物质库
 * 用于「新建物质」与「宇宙沙盒自由拼装推演」
 */
export const QUICK_SUBSTANCE_PRESETS: QuickSubstancePreset[] = quickSubstancePresetsData as QuickSubstancePreset[];

export interface SandboxNodeBlueprint {
  tempKey: string;
  title: string;
  kind?: CanvasNodeKind;
  spinLabel?: string;
  notes: string;
  graph: ChemGraph;
}

export type SandboxSolvent =
  | 'neat'
  | 'water'
  | 'ccl4'
  | 'dcm'
  | 'anhydrous_thf'
  | 'toluene'
  | 'acetonitrile'
  | 'dmso'
  | 'dmf'
  | 'protic_alcohol'
  | 'liquid_nh3';

export interface SandboxReactionConditions {
  /** 关键试剂相对底物的摩尔当量（默认 1.0） */
  equiv: number;
  /** 溶剂体系（默认 neat 无溶剂） */
  solvent: SandboxSolvent;
  /** 反应温度 K（默认 298 K / 25 °C） */
  tempK: number;
  /** 反应压力 bar（默认 1.0 bar / 标准大气压） */
  pressureBar?: number;
  /** 是否自动执行二阶段校验（ReactionT5 + GFN2-xTB ΔG 筛选） */
  enableStage2Verify?: boolean;
  /** 催化剂（可选，如 DMAP / 吡啶 / 强酸），影响能垒估算 */
  catalyst?: string;
  /** 光照波段：dark（暗态）、ir（红外 >700 nm）、vis（可见光 400–700 nm）、uva（315–400 nm）、uvb（280–315 nm）、uvc（<280 nm），兼容旧值 uv */
  lightMode?: 'dark' | 'ir' | 'vis' | 'uva' | 'uvb' | 'uvc' | 'uv';
  /** 光照波长（nm，null/0 表示暗态无光照；支持 10–100000 nm） */
  wavelengthNm?: number | null;
  /** 外加电压 / 电极电位（V vs SHE，null/0 表示未通电；负值为阴极还原，正值为阳极氧化/电解，支持 -10 至 +10 V） */
  voltageV?: number | null;
}

export type CanonicalLightMode = 'dark' | 'ir' | 'vis' | 'uva' | 'uvb' | 'uvc';

export function wavelengthToLightMode(nm?: number | null): CanonicalLightMode {
  return sandboxWavelengthToLightModeWasmSync(nm) ?? (
    nm == null || !Number.isFinite(nm) || nm <= 0 ? 'dark'
      : nm < 280 ? 'uvc' : nm < 315 ? 'uvb' : nm < 400 ? 'uva' : nm <= 700 ? 'vis' : 'ir'
  );
}

export function lightModeToDefaultWavelength(mode?: SandboxReactionConditions['lightMode'] | null): number | null {
  const r = sandboxLightModeToWavelengthWasmSync(mode);
  if (r !== null || sandboxNormalizeLightModeWasmSync(mode) !== null) return r;
  return mode === 'uvc' ? 254 : mode === 'uvb' ? 302 : mode === 'uva' || mode === 'uv' ? 365 : mode === 'vis' ? 450 : mode === 'ir' ? 808 : null;
}

export function normalizeLightMode(raw?: SandboxReactionConditions['lightMode'] | null): CanonicalLightMode {
  return sandboxNormalizeLightModeWasmSync(raw) ?? (raw === 'ir' || raw === 'vis' || raw === 'uva' || raw === 'uvb' || raw === 'uvc' ? raw : raw === 'uv' ? 'uva' : 'dark');
}

export const SANDBOX_TEMP_K_MIN = 0;
export const SANDBOX_TEMP_K_MAX = 9999;
export const SANDBOX_PRESSURE_BAR_MIN = 1e-4;
export const SANDBOX_PRESSURE_BAR_MAX = 1e4;

export const DEFAULT_SANDBOX_CONDITIONS: SandboxReactionConditions = {
  equiv: 1.0,
  solvent: 'neat',
  tempK: 298.15,
  pressureBar: 1.0,
  lightMode: 'dark',
  voltageV: null,
  enableStage2Verify: true,
};

/** Stage 1 与 Stage 2 强制共用的唯一条件归一化入口（委托纯 Rust `sandbox_core`） */
export function normalizeSandboxConditions(
  raw?: Partial<SandboxReactionConditions>
): SandboxReactionConditions {
  const input: Record<string, unknown> = {
    equiv: Number(raw?.equiv ?? DEFAULT_SANDBOX_CONDITIONS.equiv) || 1.0,
    solvent: raw?.solvent ?? DEFAULT_SANDBOX_CONDITIONS.solvent,
    tempK: Number(raw?.tempK ?? DEFAULT_SANDBOX_CONDITIONS.tempK),
    pressureBar: Number(raw?.pressureBar ?? DEFAULT_SANDBOX_CONDITIONS.pressureBar ?? 1.0),
    catalyst: raw?.catalyst ?? DEFAULT_SANDBOX_CONDITIONS.catalyst,
    lightMode: raw?.lightMode ?? DEFAULT_SANDBOX_CONDITIONS.lightMode,
    wavelengthNm: raw?.wavelengthNm === undefined ? null : raw.wavelengthNm,
    voltageV: raw?.voltageV === undefined ? null : raw.voltageV,
    enableStage2Verify: raw?.enableStage2Verify ?? DEFAULT_SANDBOX_CONDITIONS.enableStage2Verify,
  };
  if (raw?.wavelengthNm === undefined) delete input.wavelengthNm;
  const wasmRes = sandboxNormalizeConditionsWasmSync(input as Partial<SandboxReactionConditions>);
  if (wasmRes) {
    return {
      ...wasmRes,
      catalyst: wasmRes.catalyst ?? undefined,
    };
  }
  const rawTemp = Number(raw?.tempK ?? DEFAULT_SANDBOX_CONDITIONS.tempK);
  const rawP = Number(raw?.pressureBar ?? DEFAULT_SANDBOX_CONDITIONS.pressureBar ?? 1.0);
  const resolvedLightMode = normalizeLightMode(raw?.lightMode ?? DEFAULT_SANDBOX_CONDITIONS.lightMode);
  return {
    equiv: Math.max(0.1, Number(raw?.equiv ?? DEFAULT_SANDBOX_CONDITIONS.equiv) || 1.0),
    solvent: raw?.solvent ?? DEFAULT_SANDBOX_CONDITIONS.solvent,
    tempK: Number.isFinite(rawTemp) ? Math.max(SANDBOX_TEMP_K_MIN, Math.min(SANDBOX_TEMP_K_MAX, rawTemp)) : 298.15,
    pressureBar: Number.isFinite(rawP) ? Math.max(SANDBOX_PRESSURE_BAR_MIN, Math.min(SANDBOX_PRESSURE_BAR_MAX, rawP)) : 1.0,
    catalyst: raw?.catalyst ?? DEFAULT_SANDBOX_CONDITIONS.catalyst,
    lightMode: resolvedLightMode,
    wavelengthNm: lightModeToDefaultWavelength(resolvedLightMode),
    voltageV: typeof raw?.voltageV === 'number' && Number.isFinite(raw.voltageV) && Math.abs(raw.voltageV) >= 1e-4 ? Math.round(Math.max(-10, Math.min(10, raw.voltageV)) * 1000) / 1000 : null,
    enableStage2Verify: raw?.enableStage2Verify ?? DEFAULT_SANDBOX_CONDITIONS.enableStage2Verify,
  };
}

export interface CompetingPathwayNote {
  label: string;
  severity: 'info' | 'warning' | 'danger';
  estimatedShare: string;
  mechanism: string;
  sideProducts: string;
}

import type { MechanismArchetype, MechanismStageSummary } from './mechanismStageBuilder';

export interface Stage2ByproductItem {
  formula: string;
  smiles: string;
  coeff: number;
  /** 副产物物理存在性评级，用于反推 ReactionT5 结论可信度 */
  plausibility?: 'common' | 'unreacted' | 'implausible' | 'residual';
  note?: string;
}

export interface Stage2ByproductAudit {
  verdict:
    | 'confirmed_stable'
    | 'unreacted_partner'
    | 'suspicious_byproduct'
    | 'unbalanced_residual'
    | 'excess_atoms';
  label: string;
  rationale: string;
}

export type ConsensusLevel =
  | 'multi_track_consensus'
  | 'single_track_verified'
  | 'disputed_xtb_arbitrated'
  | 'hallucination_rejected';

export interface Stage2CandidateEval {
  smiles: string;
  score: number;
  deltaGKjMol: number | null;
  deltaGSource: 'GFN2-xTB' | 'L1-BDE-Est' | 'Inorganic-GEM' | 'pKa-Eq' | 'Benson-GA-Est';
  deltaGDaggerKjMol?: number | null;
  barrierSource?: 'GFN2-xTB --path' | 'Barrier-GNN' | 'BEP-Eyring' | null;
  redoxEvidence?: RedoxEvidenceSummary;
  reactionLabel?: string;
  isRuleMatch?: boolean;
  atomMismatchWarning?: string;
  byproducts?: Stage2ByproductItem[];
  byproductAudit?: Stage2ByproductAudit;
  consensusLevel?: ConsensusLevel;
  consensusNote?: string;
  tracks?: string[];
  /** 仅用于前端展示的带计量系数/标准分子式标签（与机器可解析的纯 smiles 解耦） */
  displayLabel?: string;
  /** 反应中维持原状且被识别为催化剂的输入节点 ID 列表 */
  catalystNodeIds?: string[];
  /** 若该候选仅消耗输入体系中的部分反应物（如元素互不交叉的独立子反应），精确记录其参与的反应物节点 ID 与系数 */
  reactantNodeIds?: string[];
  reactantCoeffs?: number[];
  /** 去除原样未变催化剂碎片后的净产物 SMILES（便于画布只写入产物并把催化剂居中挂在箭头上） */
  netProductSmiles?: string;
}

export interface Stage2VerificationReport {
  engine: 'reactiont5' | 'xtb_delta_g' | 'fukui_be_xtb' | 'inorganic_gem' | 'graphedit' | 'hybrid' | 'local_thermo_est';
  status: 'verified' | 'diverged' | 'unavailable' | 'skipped';
  confidenceTier?: 'high' | 'competing' | 'out_of_domain';
  deltaGKjMol?: number | null;
  deltaGDaggerKjMol?: number | null;
  kineticVerdict?: string | null;
  deltaGSource?: 'GFN2-xTB' | 'L1-BDE-Est' | 'Inorganic-GEM' | 'pKa-Eq' | 'Benson-GA-Est';
  missingThermoData?: boolean;
  /** 缺失标准 ΔGf° 热力学基线的具体物种分子式列表（用于向用户说明 ΔG 未知的原因） */
  missingThermoSpecies?: string[];
  spectatorFormulas?: string[];
  curvedArrowSuggestions?: CurvedArrowSuggestionLocal[];
  aiTopSmiles?: string | null;
  aiConfidence?: number | null;
  aiCandidates?: Stage2CandidateEval[];
  participatingTracks?: string[];
  consensusSummary?: string;
  summary: string;
  details: string[];
}

export interface SandboxEdgeBlueprint {
  /** 'existing:<nodeId>' 或 'new:<tempKey>' */
  reactantRefs: string[];
  productRefs: string[];
  /** 可选催化剂引用（'existing:<nodeId>' 或 'new:<tempKey>'） */
  catalystRefs?: string[];
  /** 可选溶剂引用（'existing:<nodeId>' 或 'new:<tempKey>'） */
  solventRefs?: string[];
  /** 可选化学计量系数与当量（与 reactantRefs / productRefs 一一对应） */
  reactantCoeffs?: number[];
  reactantEquivs?: number[];
  productCoeffs?: number[];
  reagentsText: string;
  stepLabel: string;
  yieldPercent: number;
  arrowKind?: ReactionArrowKind;
  atlasId?: string;
}

export interface SandboxDeductionResult {
  matched: boolean;
  title: string;
  summary: string;
  atlasId?: string;
  solventConflict?: SolventConflictReport;
  safetyWarning?: string;
  /** 分子数量比例提示（未指定时默认全部过量并提示用户） */
  stoichNotice?: string;
  /** 计量模式摘要（如 "dmso(足量) : h2so4(过量)"），供顶部条件栏显示 */
  stoichSummary?: string;
  /**
   * 一阶段（Layer 0）是否已给出完整的守恒产物（含副产物与配平系数）。
   * 为 true 时画布已能落盘产物，不再需要调用 ReactionT5 兜底。
   */
  layer0ProductsComplete?: boolean;
  /** 四阶段单向漏斗命中层级 */
  funnelStage?: 'Stage 1' | 'Stage 2A' | 'Stage 2B' | 'Stage 2C' | 'Stage 3' | 'Stage 4';
  /** Stage 1 负向拦截或可逆络合门已终结（短路跳过 ReactionT5v2） */
  stage1Blocked?: boolean;
  /** Stage 2 确定性基元规则已生成守恒产物（短路跳过 ReactionT5v2 接管） */
  stage2Resolved?: boolean;
  /** 一阶段推演主路径的反应自由能 ΔG（kJ/mol）与反应类型标识 */
  deltaGKjMol?: number;
  reactionClass?: string;
  /** 三级确定度分级：high(高确定度) / competing(多路径竞争) / out_of_domain(超域提示) */
  confidenceTier?: 'high' | 'competing' | 'out_of_domain';
  /** 动力学能垒 ΔG‡ 摘要 */
  kineticsSummary?: string;
  deltaGDaggerKjMol?: number;
  /** P2 不确定度传播：能垒标准差 σ (kJ/mol)、竞争选择性区间与 2σ 低置信拒答标记 */
  sigmaKjMol?: number;
  selectivityRangeLabel?: string;
  lowConfidenceAbstain?: boolean;
  refinementReason?: string | null;
  halfLifeLabel?: string;
  halfLifeSeconds?: number | null;
  /** 能垒数据来源：物理实算 / GNN 估算 / BEP-Eyring 经验模型 / 未计算；UI 不得混淆来源 */
  barrierSource?: 'GFN2-xTB --path' | 'Barrier-GNN' | 'BEP-Eyring' | null;
  /** 守恒型 Top-K 弯箭头建议 */
  curvedArrowSuggestions?: CurvedArrowSuggestionLocal[];
  /** 分步反应机理名称、骨架类型与关键中间体/过渡态清单 */
  mechanismName?: string;
  mechanismArchetype?: MechanismArchetype;
  mechanismStages?: MechanismStageSummary[];
  /** 可展开展示的 2D 关键反应中间体（如 Wheland σ-络合物、四面体中间体等） */
  intermediates?: import('./mechanismStageBuilder').ReactionIntermediateBlueprint[];
  /** 当前反应物体系的最佳推荐溶剂 */
  recommendedSolvent?: SolventRecommendation;
  conditionsUsed?: SandboxReactionConditions;
  competingPathways?: CompetingPathwayNote[];
  stage2Report?: Stage2VerificationReport;
  /** 一阶段识别出反应类型但未自动写入画布时，供诊断浮卡提供手动「写入」按钮的参考产物 */
  suggestedNodes?: SandboxNodeBlueprint[];
  /** 仅起催化作用（反应前后不被消耗）的节点 ID */
  catalystNodeIds?: string[];
  /** 仅起溶剂介质作用（反应前后不被消耗）的节点 ID */
  solventNodeIds?: string[];
  /** 实际参与该基元步骤但以溶剂形式存在未占画布节点的分子图（用于全局原子守恒校验） */
  implicitSolventGraphs?: ChemGraph[];
  newNodes: SandboxNodeBlueprint[];
  newEdges: SandboxEdgeBlueprint[];
}

/**
 * 宇宙沙盒式多物质自动反应推演引擎：
 * 用户在画布上随意拼装任意 2 种及以上物质（无机、配合物、卡宾/自由基、有机），
 * 自动识别反应类型、校验安全冲突、生成显式中间体 [⋯] 与全部产物节点（含副产物），
 * 并关联教材级 2D 分步弯箭头/鱼钩图谱与 3D 动画！
 */
function buildStoichNotice(
  selectedNodes: CanvasNode[],
  catalystNodeIds?: string[]
): {
  notice: string;
  allUnspecified: boolean;
  ratioSummary: string;
} {
  const catSet = new Set(catalystNodeIds ?? []);
  const specify = (n: CanvasNode) =>
    !catSet.has(n.id) &&
    typeof n.stoich_ratio === 'number' &&
    Number.isFinite(n.stoich_ratio) &&
    n.stoich_ratio > 0;
  const parts = selectedNodes.map((n) =>
    catSet.has(n.id)
      ? `${n.title}(催化)`
      : specify(n)
        ? `${n.title}(×${n.stoich_ratio})`
        : n.stoich_mode === 'excess'
          ? `${n.title}(过量)`
          : `${n.title}(足量)`
  );
  const nonCatNodes = selectedNodes.filter((n) => !catSet.has(n.id));
  const specifiedCount = nonCatNodes.filter(specify).length;
  const excessCount = nonCatNodes.filter((n) => !specify(n) && n.stoich_mode === 'excess').length;
  const ratioSummary = parts.join(' : ');
  if (specifiedCount === 0 && excessCount === 0) {
    return {
      allUnspecified: true,
      ratioSummary,
      notice: `按自动配平足量推演（${ratioSummary}），点击卡片右上角可切换过量或指定比例。`,
    };
  }
  if (specifiedCount === 0) {
    return {
      allUnspecified: false,
      ratioSummary,
      notice: `按过量模式推演（${ratioSummary}）：过量项不改变配平系数，推动平衡右移。`,
    };
  }
  if (specifiedCount < nonCatNodes.length) {
    return {
      allUnspecified: false,
      ratioSummary,
      notice: `部分指定比例，其余按自动配平处理（${ratioSummary}）。`,
    };
  }
  return {
    allUnspecified: false,
    ratioSummary,
    notice: `按指定分子比例推演（${ratioSummary}）。`,
  };
}

function checkEdgeConservation(
  rGraphs: ChemGraph[],
  pGraphs: ChemGraph[],
  rCoeffs: number[],
  pCoeffs: number[]
): { ok: boolean; reason: string } {
  const r = sandboxCheckEdgeConservationWasmSync(rGraphs, pGraphs, rCoeffs, pCoeffs);
  return r ?? { ok: true, reason: '' };
}

function enforceGlobalConservationGate(
  selectedNodes: CanvasNode[],
  res: SandboxDeductionResult,
  options?: { strictBlock?: boolean }
): SandboxDeductionResult {
  if (!res.matched || res.newEdges.length === 0) return res;
  const strictBlock = options?.strictBlock === true;
  const catRefSet = new Set((res.catalystNodeIds ?? []).map((id) => `existing:${id}`));

  const graphByRef = new Map<string, ChemGraph>();
  for (const n of selectedNodes) {
    graphByRef.set(`existing:${n.id}`, n.graph);
  }
  for (const bp of res.newNodes) {
    graphByRef.set(`new:${bp.tempKey}`, bp.graph);
  }

  for (const edge of res.newEdges) {
    const activeReactantRefs = edge.reactantRefs.filter((ref) => !catRefSet.has(ref));
    const rGraphs = activeReactantRefs.map((ref) => graphByRef.get(ref)).filter((g): g is ChemGraph => Boolean(g));
    const pGraphs = edge.productRefs.map((ref) => graphByRef.get(ref)).filter((g): g is ChemGraph => Boolean(g));
    if (rGraphs.length !== activeReactantRefs.length || pGraphs.length !== edge.productRefs.length) {
      return {
        matched: false,
        title: '全局守恒门控拦截：产物引用缺失',
        summary: `推演结果「${res.title}」存在无法解析的反应物/产物图引用，已拦截上画布。`,
        safetyWarning: res.safetyWarning,
        conditionsUsed: res.conditionsUsed,
        newNodes: [],
        newEdges: [],
      };
    }

    const extraSolvGraphs = res.implicitSolventGraphs ?? [];
    const rGraphsWithSolv = extraSolvGraphs.length > 0 ? [...rGraphs, ...extraSolvGraphs] : rGraphs;
    const rCoeffs =
      edge.reactantCoeffs && edge.reactantCoeffs.length === rGraphs.length
        ? edge.reactantCoeffs
        : rGraphs.map(() => 1);
    const rCoeffsWithSolv =
      extraSolvGraphs.length > 0 ? [...rCoeffs, ...extraSolvGraphs.map(() => 1)] : rCoeffs;
    const pCoeffs =
      edge.productCoeffs && edge.productCoeffs.length === pGraphs.length
        ? edge.productCoeffs
        : pGraphs.map(() => 1);

    let check = checkEdgeConservation(rGraphsWithSolv, pGraphs, rCoeffsWithSolv, pCoeffs);
    if (!check.ok && extraSolvGraphs.length > 0) {
      // Search small integer solvent stoichiometry (e.g. 1..4 eq H2O/EtOH in hydrolysis/quench)
      for (let sc = 1; sc <= 6 && !check.ok; sc++) {
        for (let rc0 = 1; rc0 <= 4 && !check.ok; rc0++) {
          const tryRC = rGraphs.length === 1 ? [rc0] : rCoeffs;
          const retry = checkEdgeConservation(
            rGraphsWithSolv,
            pGraphs,
            [...tryRC, ...extraSolvGraphs.map(() => sc)],
            pCoeffs
          );
          if (retry.ok) {
            edge.reactantCoeffs = tryRC;
            check = retry;
          }
        }
      }
    }
    const allUnitCoeffs = rCoeffs.every((c) => c === 1) && pCoeffs.every((c) => c === 1);
    if (!check.ok && (!edge.reactantCoeffs || !edge.productCoeffs || allUnitCoeffs)) {
      try {
        const bal = balanceReactionEquation(rGraphsWithSolv, pGraphs);
        if (
          bal.balanced &&
          bal.reactantCoeffs.length === rGraphsWithSolv.length &&
          bal.productCoeffs.length === pGraphs.length
        ) {
          const retry = checkEdgeConservation(rGraphsWithSolv, pGraphs, bal.reactantCoeffs, bal.productCoeffs);
          if (retry.ok) {
            edge.reactantCoeffs = bal.reactantCoeffs.slice(0, rGraphs.length);
            edge.productCoeffs = bal.productCoeffs;
            check = retry;
          }
        }
      } catch {
        // ignore solver error and fall through to small-integer search
      }
      // 单反应物歧化/分解（如 2 H2O2 -> 2 H2O + O2）或双反应物歧化子空间，搜索最小正整数反应物系数
      if (!check.ok && rGraphs.length === 1 && extraSolvGraphs.length === 0) {
        for (let c0 = 1; c0 <= 8; c0++) {
          const retry = checkEdgeConservation(rGraphs, pGraphs, [c0], pCoeffs);
          if (retry.ok) {
            edge.reactantCoeffs = [c0];
            edge.productCoeffs = pCoeffs;
            check = retry;
            break;
          }
        }
      } else if (!check.ok && !edge.reactantCoeffs && rGraphs.length === 2 && extraSolvGraphs.length === 0) {
        outer: for (let c0 = 1; c0 <= 8; c0++) {
          for (let c1 = 1; c1 <= 8; c1++) {
            const retry = checkEdgeConservation(rGraphs, pGraphs, [c0, c1], pCoeffs);
            if (retry.ok) {
              edge.reactantCoeffs = [c0, c1];
              edge.productCoeffs = pCoeffs;
              check = retry;
              break outer;
            }
          }
        }
      }
    }

    // 仅在内部候选优选（如老版 KB vs Layer 0）或明确要求守恒配平的无机氧化还原引擎中严格拦截，
    // 防止丢弃旁观离子（如 FeCl3 中的 Cl 蒸发）或电荷严重不守恒的裸离子被写入画布。
    const isStrictInorganicRedox =
      res.reactionClass === 'inorganic_redox' || res.reactionClass === 'inorganic_redox_fast';
    if (!check.ok && (strictBlock || isStrictInorganicRedox)) {
      return {
        matched: false,
        title: '全局元素与电荷守恒门控拦截',
        summary: `原候选推演「${res.title}」未通过全局元素/电荷守恒校验（${check.reason}），已自动拦截以防止缺原子或电荷不守恒的产物写入。`,
        safetyWarning: res.safetyWarning ?? `守恒校验失败：${check.reason}`,
        conditionsUsed: res.conditionsUsed,
        newNodes: [],
        newEdges: [],
      };
    }

    // 强制所有反应边步骤名称严格来自统一反应名称库
    const rawStep = edge.stepLabel || res.title;
    const stepPrefixMatch = /^步骤\s*(\d+)\s*[：:]/.exec(rawStep);
    const stepIdx = stepPrefixMatch ? Number(stepPrefixMatch[1]) : undefined;
    edge.stepLabel = formatCanonicalStepLabel(rawStep, res.reactionClass, stepIdx);
  }

  return res;
}

function inferCatalystFromNodes(nodes: CanvasNode[]): { catalyst: string; catalystIds: Set<string> } {
  const catalystIds = new Set<string>();
  let hasAcidCat = false;
  let hasBaseCat = false;
  let otherCatId = '';
  const assignments = partitionCatalystsContextual(
    nodes.map((n) => ({ graph: n.graph, title: n.title }))
  );
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const role = assignments[i];
    if (role.role !== 'catalyst' && role.role !== 'ligand') continue;
    const f = computeSummary(n.graph).formula;
    const t = (n.title || '').toLowerCase();
    if (
      f === 'H2O4S' ||
      f === 'H2SO4' ||
      f === 'H3O4P' ||
      f === 'H3PO4' ||
      f === 'C7H8O3S' ||
      /硫酸|磷酸|对甲苯磺酸|tsoh|h2so4|h3po4|酸催化/.test(t)
    ) {
      hasAcidCat = true;
      catalystIds.add(n.id);
    } else if (f === 'C7H10N2' || /dmap/.test(t)) {
      hasBaseCat = true;
      catalystIds.add(n.id);
    } else {
      const hit = identifyCatalyst({ graph: n.graph, formula: f, title: n.title });
      if (hit) {
        catalystIds.add(n.id);
        if (!otherCatId) otherCatId = (n.title && n.title.trim()) || hit.nameZh;
      }
    }
  }
  const catalyst = hasAcidCat ? 'acid' : hasBaseCat ? 'dmap' : otherCatId;
  return { catalyst, catalystIds };
}

function scoreMultiPairResult(res: SandboxDeductionResult): number {
  const text = `${res.title} ${res.summary}`;
  return sandboxScoreMultiPairWasmSync(text) ?? 50;
}

function finalizeChannelWireResult(
  wire: SandboxChannelWireResult,
  selectedNodes: CanvasNode[],
  cond: SandboxReactionConditions
): SandboxDeductionResult {
  const res: SandboxDeductionResult = { ...wire, conditionsUsed: wire.conditionsUsed ?? cond };
  if (wire.dativeBondHint && res.newNodes[0]) {
    const h = wire.dativeBondHint;
    const g = res.newNodes[0].graph;
    const b = g.bonds.find((x) => x.id === h.dativeBondId);
    if (b) b.bond_style = 'Dative';
    const aa = g.atoms.find((a) => a.id === h.acceptorAtomId);
    const da = g.atoms.find((a) => a.id === h.donorAtomId);
    if (aa) { aa.implicit_h = h.acceptorImplicitH; if (h.acceptorImplicitH === 0) aa.explicit_zero_h = true; }
    if (da) { da.implicit_h = h.donorImplicitH; if (h.donorImplicitH === 0) da.explicit_zero_h = true; }
    const donorNode = selectedNodes.find((n) => n.id === h.donorNodeId);
    const acceptorNode = selectedNodes.find((n) => n.id === h.acceptorNodeId);
    if (donorNode && acceptorNode) {
      const ELEMENT_SYMBOLS = new Set('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' '));
      const variants = (token: string): Array<Map<string, number>> => {
        const t = token.trim().replace(/[₀-₉]/g, (d) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(d)));
        if (!t || !/^[A-Za-z0-9]+$/.test(t)) return [];
        const out: Array<Map<string, number>> = [];
        const walk = (pos: number, counts: Map<string, number>) => {
          if (pos >= t.length) { out.push(new Map(counts)); return; }
          for (const len of [2, 1]) {
            if (pos + len > t.length) continue;
            const raw = t.slice(pos, pos + len);
            if (!/^[A-Za-z]+$/.test(raw)) continue;
            const sym = raw[0].toUpperCase() + raw.slice(1).toLowerCase();
            if (!ELEMENT_SYMBOLS.has(sym)) continue;
            let p = pos + len; let digits = '';
            while (p < t.length && /\d/.test(t[p])) { digits += t[p]; p += 1; }
            const n = digits ? Number(digits) : 1;
            if (!Number.isFinite(n) || n <= 0) continue;
            counts.set(sym, (counts.get(sym) ?? 0) + n);
            walk(p, counts);
            const prev = (counts.get(sym) ?? 0) - n;
            if (prev <= 0) counts.delete(sym); else counts.set(sym, prev);
          }
        };
        walk(0, new Map());
        return out;
      };
      const comp = (cg: ChemGraph): Map<string, number> => {
        const m = new Map<string, number>();
        for (const atom of cg.atoms) {
          const sym = ({ 1: 'H', 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 13: 'Al', 14: 'Si', 15: 'P', 16: 'S', 17: 'Cl', 31: 'Ga', 33: 'As', 35: 'Br', 51: 'Sb', 53: 'I' } as Record<number, string>)[atom.atomic_num] ?? '';
          if (!sym) continue;
          const hCount = (atom.implicit_h ?? 0) + (atom.atomic_num === 1 ? 1 : 0);
          if (hCount > 0) m.set('H', (m.get('H') ?? 0) + hCount);
          if (atom.atomic_num !== 1) m.set(sym, (m.get(sym) ?? 0) + 1);
        }
        return m;
      };
      const eq = (a: Map<string, number>, b: Map<string, number>) => a.size === b.size && [...a].every(([k, v]) => (b.get(k) ?? 0) === v);
      const dc = comp(donorNode.graph); const ac = comp(acceptorNode.graph);
      const atlasMatch = MECHANISM_VISUAL_ATLAS.find((entry) => {
        const parsed = (entry.keywords ?? []).flatMap(variants);
        return parsed.some((c) => eq(c, dc)) && parsed.some((c) => eq(c, ac));
      });
      if (atlasMatch) res.atlasId = atlasMatch.id;
    }
  }
  if (wire.channelTag === 'pcl3_hno3') {
    const hasBenzene = selectedNodes.some((n) => computeSummary(n.graph).formula === 'C6H6' || /苯|benzene/i.test(n.title));
    if (hasBenzene) {
      res.summary += ' 体系中的苯（C₆H₆）在常温下基本作为旁观者（仅极微量副反应硝化）；若目标为合成硝基苯，请移除 PCl₃ 与 THF，改用浓 H₂SO₄ + 浓 HNO₃ 混酸体系。';
      res.competingPathways = [
        ...(res.competingPathways ?? []),
        {
          label: '苯环硝化（需改用浓 H₂SO₄ + 浓 HNO₃）',
          severity: 'info',
          estimatedShare: '微量 / 需换条件',
          mechanism: '常温下缺少强质子酸脱水生成高浓度 NO₂⁺，PCl₃ 先被硝酸氧化消耗',
          sideProducts: '硝基苯 (C₆H₅NO₂) 痕量',
        },
      ];
    }
  }
  return res;
}

function deduceMultiReactantMixture(
  selectedNodes: CanvasNode[],
  cond: SandboxReactionConditions
): SandboxDeductionResult {
  // 三组分酸性高锰酸盐 + 过氧化氢 + 硫酸化学计量氧化还原优先拦截（避免硫酸被误剥离成旁观酸催化剂）
  if (selectedNodes.length >= 3) {
    const countNodeZ = (g: ChemGraph) => {
      const m = new Map<number, number>();
      for (const a of g.atoms) {
        m.set(a.atomic_num, (m.get(a.atomic_num) ?? 0) + 1);
        if ((a.implicit_h ?? 0) > 0) m.set(1, (m.get(1) ?? 0) + a.implicit_h);
      }
      return m;
    };
    const oxNode = selectedNodes.find((n) => {
      const c = countNodeZ(n.graph);
      return c.get(25) === 1 && c.get(8) === 4 && ((c.get(19) ?? 0) === 1 || (c.get(11) ?? 0) === 1) && n.graph.atoms.length <= 6;
    });
    const redNode = selectedNodes.find((n) => {
      const c = countNodeZ(n.graph);
      return c.get(1) === 2 && c.get(8) === 2 && n.graph.atoms.length <= 4;
    });
    const acidNode = selectedNodes.find((n) => computeSummary(n.graph).formula === 'H2O4S');
    if (oxNode && redNode && acidNode) {
      const prods = buildInorganicRedoxProducts(oxNode.graph, redNode.graph, {
        solvent: cond.solvent,
        hasStrongAcid: true,
        acidFormula: 'H2O4S',
      });
      if (prods && prods.length > 0) {
        const coeffByNodeId = new Map<string, number>([
          [oxNode.id, 2],
          [redNode.id, 5],
          [acidNode.id, 3],
        ]);
        const participating = selectedNodes.filter((n) => coeffByNodeId.has(n.id));
        const validProds = prods.filter(
          (prod): prod is typeof prod & { graph: ChemGraph } => Boolean(prod.graph)
        );
        const newNodesTriad: SandboxNodeBlueprint[] = validProds.map((prod, idx) => ({
          tempKey: `acid_redox_${idx}`,
          title: prod.title,
          notes: prod.notes || '酸性条件高锰酸根完全氧化还原产物',
          graph: cloneGraph(prod.graph),
          spinLabel: prod.isByproduct ? '副产物' : '主产物',
        }));
        const triadCandidate: SandboxDeductionResult = {
          matched: true,
          layer0ProductsComplete: true,
          stage2Resolved: true,
          funnelStage: 'Stage 2B',
          reactionClass: 'inorganic_redox_fast',
          deltaGKjMol: -160,
          confidenceTier: 'high',
          title: `酸性自发氧化还原褪色（${oxNode.title} + ${redNode.title} + ${acidNode.title}）`,
          summary: `强酸（H₂SO₄）介质下高锰酸根（Mn(VII)）定性还原褪色为 Mn²⁺ 硫酸盐，同时定量氧化 H₂O₂ 析出 O₂↑（2 KMnO₄ + 5 H₂O₂ + 3 H₂SO₄ ⟶ 2 MnSO₄ + 5 O₂↑ + K₂SO₄ + 8 H₂O），严格遵守电子、元素与电荷守恒。`,
          conditionsUsed: cond,
          newNodes: newNodesTriad,
          newEdges: [
            {
              reactantRefs: participating.map((n) => `existing:${n.id}`),
              productRefs: newNodesTriad.map((n) => `new:${n.tempKey}`),
              reactantCoeffs: participating.map((n) => coeffByNodeId.get(n.id)!),
              productCoeffs: validProds.map((p) => p.coeff),
              reagentsText: '酸性氧化还原 · 298 K',
              stepLabel: '氧化还原',
              yieldPercent: 95,
              arrowKind: 'forward',
            },
          ],
        };
        const verifiedTriad = enforceGlobalConservationGate(selectedNodes, triadCandidate, { strictBlock: true });
        if (verifiedTriad.matched) {
          return verifiedTriad;
        }
      }
    }
  }
  const { catalyst: inferredCat, catalystIds } = inferCatalystFromNodes(selectedNodes);

  // 多相催化合成氨（Haber-Bosch）：委托纯 Rust `sandbox_core`
  {
    const haberWire = sandboxTryHaberBoschWasmSync(selectedNodes, cond, inferredCat);
    if (haberWire) {
      const verifiedHaber = enforceGlobalConservationGate(
        selectedNodes,
        finalizeChannelWireResult(haberWire, selectedNodes, cond),
        { strictBlock: true }
      );
      if (verifiedHaber.matched) {
        return verifiedHaber;
      }
    }
  }

  // 全局原位催化剂活化串联复合反应（例如 2 Fe + 3 Br₂ → 2 FeBr₃，随后 ArH + Br₂ —[FeBr₃]→ ArBr + HBr）：
  // 只要多组分混合体系中存在任意 precatalystStep，均拆分为「次要活化边 → 催化剂槽位」+「共享反应物主催化边」
  if (selectedNodes.length >= 3) {
    const layer0Tandem = evaluateMixtureReactivityLocal(
      selectedNodes,
      cond.solvent,
      cond.tempK,
      cond.catalyst,
      { equiv: cond.equiv, lightMode: cond.lightMode, wavelengthNm: cond.wavelengthNm, voltageV: cond.voltageV ?? null }
    );
    const tandemPw = layer0Tandem.pathways.find(
      (pw) => pw.precatalystStep && pw.products && pw.products.length > 0
    );
    if (tandemPw && tandemPw.precatalystStep && tandemPw.products) {
      const ps = tandemPw.precatalystStep;
      const precatBp: SandboxNodeBlueprint = {
        tempKey: 'precat_auto',
        title: ps.product.title,
        notes: ps.product.notes || ps.title,
        graph: cloneGraph(ps.product.graph!),
        spinLabel: '原位催化剂',
      };
      const prodBps: SandboxNodeBlueprint[] = tandemPw.products
        .filter((p) => Boolean(p.graph))
        .map((prod, idx) => ({
          tempKey: idx === 0 ? 'prod_auto' : `prod_auto_${idx}`,
          title: prod.title || computeSummary(prod.graph!).formula,
          notes: prod.notes || `${tandemPw.reactionClass} 推演产物`,
          graph: cloneGraph(prod.graph!),
          spinLabel: prod.spinLabel ?? (prod.isByproduct ? '副产物' : undefined),
        }));
      const reactingNodes = tandemPw.participatingNodeIds
        ? selectedNodes.filter((n) => tandemPw.participatingNodeIds!.includes(n.id))
        : selectedNodes;
      let balanced = {
        reactantCoeffs: tandemPw.reactantCoeffs ?? reactingNodes.map(() => 1),
        productCoeffs: tandemPw.products.map((p) => p.coeff),
      };
      try {
        const bal = balanceReactionEquation(
          reactingNodes.map((n) => n.graph),
          prodBps.map((n) => n.graph)
        );
        if (bal.balanced && bal.reactantCoeffs.length === reactingNodes.length && bal.productCoeffs.length === prodBps.length) {
          balanced = { reactantCoeffs: bal.reactantCoeffs, productCoeffs: bal.productCoeffs };
        }
      } catch { /* 保持默认系数 */ }
      const kinStr = tandemPw.kinetics
        ? `ΔG ≈ ${tandemPw.kinetics.deltaGKjMol} kJ/mol · 活化能垒 ΔG‡ ≈ ${tandemPw.kinetics.deltaGDaggerKjMol} kJ/mol · ${tandemPw.kinetics.halfLifeLabel}`
        : undefined;
      const tandemCandidate: SandboxDeductionResult = {
        matched: true,
        layer0ProductsComplete: true,
        stage2Resolved: true,
        funnelStage: 'Stage 2C',
        reactionClass: tandemPw.reactionClass,
        deltaGKjMol: tandemPw.deltaGKjMol ?? undefined,
        confidenceTier: tandemPw.confidenceTier,
        title: tandemPw.title,
        summary: tandemPw.summary,
        safetyWarning: layer0Tandem.warnings.join('；') || undefined,
        kineticsSummary: kinStr,
        deltaGDaggerKjMol: tandemPw.kinetics?.deltaGDaggerKjMol,
        halfLifeLabel: tandemPw.kinetics?.halfLifeLabel,
        curvedArrowSuggestions: layer0Tandem.curvedArrowSuggestions,
        recommendedSolvent: layer0Tandem.recommendedSolvent,
        conditionsUsed: cond,
        newNodes: [precatBp, ...prodBps],
        newEdges: [
          {
            reactantRefs: ps.reactantNodeIds.map((id) => `existing:${id}`),
            productRefs: ['new:precat_auto'],
            reactantCoeffs: ps.reactantCoeffs,
            productCoeffs: [ps.productCoeff],
            reagentsText: ps.reagentsText,
            stepLabel: ps.stepLabel,
            yieldPercent: 95,
            arrowKind: 'forward',
          },
          {
            reactantRefs: reactingNodes.map((n) => `existing:${n.id}`),
            productRefs: prodBps.map((n) => `new:${n.tempKey}`),
            catalystRefs: ['new:precat_auto'],
            reactantCoeffs: balanced.reactantCoeffs,
            productCoeffs: balanced.productCoeffs,
            reagentsText: `${ps.product.title} 催化 · SEAr`,
            stepLabel: `步骤 2：${formatShortReactionLabel(tandemPw.title, tandemPw.reactionClass)}`,
            yieldPercent: 85,
            arrowKind: 'forward',
          },
        ],
      };
      const verifiedTandem = enforceGlobalConservationGate(selectedNodes, tandemCandidate, {
        strictBlock: true,
      });
      if (verifiedTandem.matched) {
        return verifiedTandem;
      }
    }
  }

  // 优先让纯 Rust 通用多反应物图引擎评估完整反应物池（并按单次推演缓存结果，避免同一次反应重复调用 2–3 次）
  let cachedGenericCands: ReturnType<typeof generateGenericGraphCandidates> | null = null;
  const getGenericCands = () => (cachedGenericCands ??= generateGenericGraphCandidates(selectedNodes.map((n) => n.graph), cond.tempK, cond.solvent));
  const multiRustCands = getGenericCands();
  const multiCovalentKinds = new Set(['electron_transfer_redox', 'acid_dehydration_redox', 'pd_cross_coupling', 'sulfonylation', 'thionyl_chlorination', 'epoxide_ring_opening', 'isocyanate_addition', 'hydride_reduction', 'nitro_reduction', 'ester_saponification', 'acyl_substitution', 'base_promoted_alkylation', 'alcohol_oxidation', 'deprotection']);
  const bestMultiRust = multiRustCands.find((c) => c.productGraphs.length > 0 && c.deltaGKjMol !== null && c.deltaGKjMol < -5 && c.kinetic !== 'kinetically_blocked' && ((c.catalystIndices && c.catalystIndices.length > 0) || multiCovalentKinds.has(c.kind)));
  if (bestMultiRust) {
    const [ri, rj] = bestMultiRust.reactantIndices;
    const rNodeA = selectedNodes[ri];
    const rNodeB = selectedNodes[rj];
    if (rNodeA && rNodeB) {
      const catNodeIds = (bestMultiRust.catalystIndices ?? []).map((ci) => selectedNodes[ci]?.id).filter((id): id is string => Boolean(id));
      const isTrueCatalystKind = bestMultiRust.kind === 'catalytic_hydrogenation' || bestMultiRust.kind === 'pd_cross_coupling' || bestMultiRust.kind === 'sear_substitution' || bestMultiRust.kind === 'sulfonylation' || bestMultiRust.kind === 'acyl_substitution' || bestMultiRust.kind === 'base_promoted_alkylation' || bestMultiRust.kind === 'nitro_reduction' || bestMultiRust.kind === 'deprotection' || bestMultiRust.kind === 'hydride_reduction';
      const catIdSet = new Set(catNodeIds);
      const participatingRefs = Array.from(
        new Set([
          ...(!isTrueCatalystKind || !catIdSet.has(rNodeA.id) ? [`existing:${rNodeA.id}`] : []),
          ...(!isTrueCatalystKind || !catIdSet.has(rNodeB.id) ? [`existing:${rNodeB.id}`] : []),
          ...(!isTrueCatalystKind ? catNodeIds.map((cid) => `existing:${cid}`) : []),
        ])
      );
      const newNodes = bestMultiRust.productGraphs.map((pg, idx) => ({
        tempKey: `gg_multi_prod_${idx}`,
        title: computeSummary(pg).formula,
        notes: `纯 Rust 多组分通用图引擎推演（${bestMultiRust.kind}）`,
        graph: pg,
      }));
      const kindTitleMap: Record<string, string> = {
        electron_transfer_redox: '多组分外层电子转移氧化还原',
        acid_dehydration_redox: '强酸脱水/酸解反应',
        catalytic_hydrogenation: '金属催化加氢',
        sear_substitution: '芳香亲电取代',
      };
      const stepTitle = bestMultiRust.label || kindTitleMap[bestMultiRust.kind] || '多组分通用图变换反应';
      return {
        matched: true,
        title: stepTitle,
        summary: `纯 Rust 多组分通用图变换引擎推演：在 ${cond.tempK} K · ${cond.solvent} 下发生${kindTitleMap[bestMultiRust.kind] ?? '多组分反应'}（热力学与动力学数值以下方统一核算卡片为准）。`,
        reactionClass: bestMultiRust.kind,
        safetyWarning: bestMultiRust.hazardWarning ?? undefined,
        confidenceTier: 'high',
        catalystNodeIds: isTrueCatalystKind && catNodeIds.length > 0 ? catNodeIds : undefined,
        deltaGKjMol: bestMultiRust.deltaGKjMol ?? undefined,
        deltaGDaggerKjMol: bestMultiRust.deltaGDaggerKjMol ?? undefined,
        conditionsUsed: cond,
        newNodes,
        newEdges: [
          {
            reactantRefs: participatingRefs,
            reactantCoeffs: participatingRefs.map(() => 1),
            productRefs: newNodes.map((n) => `new:${n.tempKey}`),
            productCoeffs: newNodes.map(() => 1),
            catalystRefs: isTrueCatalystKind && catNodeIds.length > 0 ? catNodeIds.map((cid) => `existing:${cid}`) : undefined,
            stepLabel: formatShortReactionLabel(kindTitleMap[bestMultiRust.kind] ?? stepTitle, isTrueCatalystKind ? 'addition' : 'redox'),
            reagentsText: `${cond.tempK} K · ${cond.solvent}`,
            yieldPercent: 92,
            arrowKind: 'forward',
          },
        ],
      };
    }
  }

  const candidates: Array<{
    i: number;
    j: number;
    score: number;
    res: SandboxDeductionResult;
  }> = [];

  for (let i = 0; i < selectedNodes.length; i++) {
    for (let j = i + 1; j < selectedNodes.length; j++) {
      const a = selectedNodes[i];
      const b = selectedNodes[j];
      // 若同锅其余节点含催化剂且当前未显式指定催化剂，自动将该催化环境传递给正在评估的反应对
      const otherHasCatalyst = selectedNodes.some(
        (n, idx) => idx !== i && idx !== j && catalystIds.has(n.id)
      );
      const pairCond: SandboxReactionConditions = {
        ...cond,
        catalyst: cond.catalyst || (otherHasCatalyst ? inferredCat : undefined),
      };
      const pairRes = deduceUniverseSandboxReaction([a, b], pairCond);
      if (pairRes.matched && pairRes.newEdges.length > 0) {
        candidates.push({
          i,
          j,
          score: scoreMultiPairResult(pairRes),
          res: pairRes,
        });
      }
    }
  }

  if (candidates.length === 0) {
    const generalMulti = deduceGeneralInorganicAndOrganicRules(selectedNodes, cond);
    if (generalMulti) return generalMulti;
    const poolCand = generateGenericGraphCandidates(selectedNodes.map((n) => n.graph), cond.tempK, cond.solvent)
      .find((c) => c.productGraphs.length > 0 && c.deltaGKjMol !== null && c.deltaGKjMol <= -3.5 && c.kinetic !== 'kinetically_blocked');
    if (poolCand) {
      const rA = selectedNodes[poolCand.reactantIndices[0]], rB = selectedNodes[poolCand.reactantIndices[1]];
      if (rA && rB) {
        const pNodes: SandboxNodeBlueprint[] = poolCand.productGraphs.map((pg, idx) => ({ tempKey: `mp_${idx}`, title: computeSummary(pg).formula, notes: poolCand.label, graph: pg }));
        const cIds = (poolCand.catalystIndices ?? []).map((ci) => selectedNodes[ci]?.id).filter((id): id is string => Boolean(id) && id !== rA.id && id !== rB.id);
        return { matched: true, title: poolCand.label, reactionClass: poolCand.kind, deltaGKjMol: poolCand.deltaGKjMol ?? undefined, deltaGDaggerKjMol: poolCand.deltaGDaggerKjMol ?? undefined, summary: poolCand.label, confidenceTier: 'high', curvedArrowSuggestions: [], conditionsUsed: cond, newNodes: pNodes, newEdges: [{ reactantRefs: [`existing:${rA.id}`, `existing:${rB.id}`], catalystRefs: cIds.length ? cIds.map((id) => `existing:${id}`) : undefined, productRefs: pNodes.map((n) => `new:${n.tempKey}`), stepLabel: poolCand.label, reagentsText: `${cond.tempK} K`, yieldPercent: 85, arrowKind: 'forward' }] };
      }
    }
    const names = selectedNodes.map((n) => n.title).join(' + ');
    return {
      matched: false,
      title: '未命中确定基元反应（超出适用域）',
      summary: `在当前条件（${cond.tempK} K）下，同锅 ${selectedNodes.length} 种物质（${names}）未命中当前规则库的确定基元反应路径（超出规则适用域，不代表化学上惰性共存；若含强还原剂、强氧化剂或强亲电试剂，实际可能发生剧烈放热或副反应，建议结合 AI 或本地模型复核）。`,
      confidenceTier: 'out_of_domain',
      conditionsUsed: cond,
      newNodes: [],
      newEdges: [],
    };
  }

  // 严格排列不变的确定性排序（避免同分候选因反应物输入顺序不同而翻转，保证 A+B+C === C+B+A 对称性）
  const canonicalPairKey = (c: (typeof candidates)[number]): string => {
    const rFmls = [selectedNodes[c.i], selectedNodes[c.j]]
      .map((n) => computeSummary(n.graph).formula)
      .sort()
      .join('+');
    const pFmls = c.res.newNodes
      .map((n) => computeSummary(n.graph).formula)
      .sort()
      .join('+');
    return `${c.res.reactionClass ?? ''}|${pFmls}|${rFmls}`;
  };
  candidates.sort((x, y) => {
    if (y.score !== x.score) return y.score - x.score;
    const dgX = typeof x.res.deltaGKjMol === 'number' && Number.isFinite(x.res.deltaGKjMol) ? x.res.deltaGKjMol : 1e9;
    const dgY = typeof y.res.deltaGKjMol === 'number' && Number.isFinite(y.res.deltaGKjMol) ? y.res.deltaGKjMol : 1e9;
    if (Math.abs(dgX - dgY) > 1e-6) return dgX - dgY;
    return canonicalPairKey(x).localeCompare(canonicalPairKey(y));
  });
  const winner = candidates[0];
  let best = winner.res;
  const usedIds = new Set<string>([selectedNodes[winner.i].id, selectedNodes[winner.j].id]);

  // 二次串联捕获（通用 3 反应物缚酸/中和耦合）：
  // 若主反应生成了强酸副产物（HCl/HBr/HI），且同锅其余物质中存在可中和该副产物的碱（如 Et3N/吡啶/NaOH/NH3），
  // 自动串联为守恒的三反应物总式（如 R-COCl + R'-NH2 + Et3N -> 酰胺 + Et3NH+Cl-）
  if (best.newEdges.length === 1) {
    const acidByproductIdx = best.newNodes.findIndex((bp) => {
      const f = computeSummary(bp.graph).formula;
      return f === 'ClH' || f === 'HCl' || f === 'BrH' || f === 'HBr' || f === 'IH' || f === 'HI';
    });
    if (acidByproductIdx >= 0) {
      const byBp = best.newNodes[acidByproductIdx];
      const byNode: CanvasNode = {
        id: `__tmp_by_${byBp.tempKey}`,
        title: byBp.title,
        x: 0,
        y: 0,
        notes: '',
        graph: cloneGraph(byBp.graph),
      };
      for (const extra of selectedNodes) {
        if (usedIds.has(extra.id)) continue;
        const sec = deduceUniverseSandboxReaction([byNode, extra], cond);
        if (sec.matched && sec.newEdges.length === 1 && sec.newNodes.length > 0) {
          // 仅接受 1:1 酸碱中和/成盐缚酸捕获，避免意外串联非中和反应
          const secText = `${sec.title} ${sec.summary}`;
          if (!/中和|质子|酸碱|盐/.test(secText)) continue;

          const baseEdge = best.newEdges[0];
          const secNodesRenamed: SandboxNodeBlueprint[] = sec.newNodes.map((sn, idx) => ({
            ...sn,
            tempKey: `cascade_${idx}_${sn.tempKey}`,
          }));
          const mergedNodes = [
            ...best.newNodes.filter((_, idx) => idx !== acidByproductIdx),
            ...secNodesRenamed,
          ];
          const mergedProductRefs = [
            ...baseEdge.productRefs.filter((ref) => ref !== `new:${byBp.tempKey}`),
            ...secNodesRenamed.map((sn) => `new:${sn.tempKey}`),
          ];
          const mergedCandidate: SandboxDeductionResult = {
            ...best,
            title: `${best.title}（含 ${extra.title} 缚酸中和）`,
            summary: `${best.summary} 释放的 ${byBp.title} 立即被同锅「${extra.title}」中和成盐（三组分协同，100% 原子与电荷守恒）。`,
            newNodes: mergedNodes,
            newEdges: [
              {
                ...baseEdge,
                reactantRefs: [...baseEdge.reactantRefs, `existing:${extra.id}`],
                productRefs: mergedProductRefs,
                reactantCoeffs: undefined,
                productCoeffs: undefined,
                stepLabel: `${baseEdge.stepLabel} + 缚酸中和`,
              },
            ],
          };
          const verified = enforceGlobalConservationGate(selectedNodes, mergedCandidate, { strictBlock: true });
          if (verified.matched) {
            best = verified;
            usedIds.add(extra.id);
            break;
          }
        }
      }
    }
  }

  // 先提取同锅次级可反应对，避免将具有真实竞争活性的底物（如四氢萘）误贴为「惰性旁观物」
  const otherPairs = candidates
    .slice(1)
    .filter((c) => !(usedIds.has(selectedNodes[c.i].id) && usedIds.has(selectedNodes[c.j].id)))
    .slice(0, 2);
  const competingNodeIds = new Set<string>();
  for (const c of otherPairs) {
    competingNodeIds.add(selectedNodes[c.i].id);
    competingNodeIds.add(selectedNodes[c.j].id);
  }

  // 强亲氧/可酸解路易斯酸（AlCl3 / TiCl4 / SnCl4）同锅遇浓硫酸或 DMSO 剧烈酸解/络合失活：
  // 必须归入竞争活性组分并写入危险级 competingPathways，禁止标为「未参与反应的旁观组分」
  const lewisFormulaSet = new Set(selectedNodes.map((n) => computeSummary(n.graph).formula));
  const hasH2SO4InMix = lewisFormulaSet.has('H2O4S') || lewisFormulaSet.has('H2SO4');
  const hasDmsoInMix = lewisFormulaSet.has('C2H6OS');
  const reactiveLewisNodes = (hasH2SO4InMix || hasDmsoInMix)
    ? selectedNodes.filter((n) => {
        const f = computeSummary(n.graph).formula;
        return f === 'AlCl3' || f === 'AlBr3' || f === 'Cl4Ti' || f === 'TiCl4' || f === 'Cl4Sn' || f === 'SnCl4';
      })
    : [];
  for (const ln of reactiveLewisNodes) {
    competingNodeIds.add(ln.id);
    catalystIds.delete(ln.id);
  }
  // 强活性有机金属 (C-Li/C-Mg)、主族卤化物 (BX3/AlX3/PX3/POX3/AsF5) 与 N-X 卤代酰亚胺严禁标为「未参与反应的旁观组分」
  const hyperReactiveNodes = selectedNodes.filter((n) => {
    if (usedIds.has(n.id)) return false;
    return sandboxHasHyperReactiveWasmSync(n.graph) ?? false;
  });
  for (const hn of hyperReactiveNodes) {
    competingNodeIds.add(hn.id);
    catalystIds.delete(hn.id);
  }

  // 显式区分未参与主反应的催化剂、次级竞争活性组分与真正惰性旁观物
  const unreacted = selectedNodes.filter((n) => !usedIds.has(n.id));
  if (unreacted.length > 0) {
    const catRemaining = unreacted.filter((n) => catalystIds.has(n.id));
    const competingRemaining = unreacted.filter(
      (n) => !catalystIds.has(n.id) && competingNodeIds.has(n.id)
    );
    const inertRemaining = unreacted.filter(
      (n) => !catalystIds.has(n.id) && !competingNodeIds.has(n.id)
    );
    const notes: string[] = [];
    if (catRemaining.length > 0) {
      notes.push(`催化组分（反应前后不消耗）：${catRemaining.map((n) => n.title).join('、')}`);
      const existingCatIds = new Set(best.catalystNodeIds ?? []);
      for (const cn of catRemaining) existingCatIds.add(cn.id);
      const updatedEdges = best.newEdges.map((edge, idx) => {
        if (idx !== 0) return edge;
        const refSet = new Set(edge.catalystRefs ?? []);
        for (const cn of catRemaining) refSet.add(`existing:${cn.id}`);
        return { ...edge, catalystRefs: [...refSet] };
      });
      best = {
        ...best,
        catalystNodeIds: [...existingCatIds],
        newEdges: updatedEdges,
      };
    }
    if (competingRemaining.length > 0) {
      notes.push(`强竞争/高风险活性组分（不可视为旁观物）：${competingRemaining.map((n) => n.title).join('、')}`);
    }
    if (inertRemaining.length > 0) {
      notes.push(`未参与反应的旁观组分（${inertRemaining.length} 种）：${inertRemaining.map((n) => n.title).join('、')}`);
    }
    if (notes.length > 0) {
      best = {
        ...best,
        summary: `${best.summary}（${notes.join('；')}）`,
      };
    }
  }

  if (otherPairs.length > 0) {
    const extraCompeting: CompetingPathwayNote[] = otherPairs.map((c) => {
      const prodNames = c.res.newNodes.map((n) => n.title);
      return {
        label: `同锅次级竞争：${selectedNodes[c.i].title} + ${selectedNodes[c.j].title}`,
        severity: 'warning',
        estimatedShare: '次级竞争路径',
        mechanism: c.res.title,
        sideProducts: prodNames.join(' + ') || '副产物',
      };
    });
    best = {
      ...best,
      competingPathways: [...(best.competingPathways ?? []), ...extraCompeting],
    };
  }

  // 强亲氧/可酸解路易斯酸（AlCl3 / TiCl4 / SnCl4）同锅遇浓硫酸或 DMSO 剧烈酸解/络合失活预警与竞争路径
  if (reactiveLewisNodes.length > 0) {
    const lewisNames = reactiveLewisNodes.map((n) => n.title).join('、');
    const parts: string[] = [];
    const lewisPathways: CompetingPathwayNote[] = [];
    if (hasH2SO4InMix) {
      parts.push('与浓硫酸发生化学计量酸解并剧烈释放有毒腐蚀性 HCl↑');
      lewisPathways.push({
        label: `路易斯酸酸解副反应（${lewisNames} + H₂SO₄）`,
        severity: 'danger',
        estimatedShare: '化学计量竞争路径（剧烈产气）',
        mechanism: '无水 AlCl₃ 等强亲氧卤化物与质子酸发生氯-硫酸氢根交换并不可逆消耗，严禁作为催化剂干混',
        sideProducts: 'AlCl₂(HSO₄) / 混合硫酸氢铝盐 + HCl↑（有毒腐蚀性气体）',
      });
    }
    if (hasDmsoInMix) {
      parts.push('与强氧给体 DMSO 剧烈放热生成 AlCl₃·nDMSO 络合物并失活');
      lewisPathways.push({
        label: `路易斯酸强配位络合失活（${lewisNames} + nDMSO）`,
        severity: 'danger',
        estimatedShare: '强放热竞争络合（催化剂失活）',
        mechanism: '硬酸中心与 DMSO 亚砜氧强烈配位并剧烈放热，同时可能诱发 Pummerer 型副分解',
        sideProducts: 'AlCl₃·nDMSO 固体/粘稠络合物（剧烈放热）',
      });
    }
    const warn = `⚠ 路易斯酸剧烈消耗/产气预警：${lewisNames}${parts.join('，同时')}，切勿视为惰性催化剂或旁观物直接干混！`;
    best = {
      ...best,
      competingPathways: [...(best.competingPathways ?? []), ...lewisPathways],
      safetyWarning: best.safetyWarning
        ? (best.safetyWarning.includes('AlCl₃') ? best.safetyWarning : `${best.safetyWarning}；${warn}`)
        : warn,
    };
  }

  return best;
}

export function deduceUniverseSandboxReaction(
  rawSelectedNodes: CanvasNode[],
  rawConditions?: Partial<SandboxReactionConditions>
): SandboxDeductionResult {
  const condNorm = normalizeSandboxConditions(rawConditions);
  // 通用表面钝化动力学门控（委托纯 Rust `sandbox_core`）
  const passiv = sandboxCheckSurfacePassivationWasmSync(rawSelectedNodes, condNorm);
  if (passiv) {
    return finalizeChannelWireResult(passiv, rawSelectedNodes, condNorm);
  }
  const mixPrep = preprocessMixtureNodes(rawSelectedNodes, condNorm);
  const { effectiveSolvent, solventIds: inferredSolventIds } = resolveEffectiveSolventWithNodes(
    mixPrep.nodes,
    mixPrep.effectiveSolvent,
    (nonSolv, cand) => Boolean(inspectSolventReagentConflicts(nonSolv, cand as SandboxSolvent, condNorm.tempK))
  );
  const effectiveCond: SandboxReactionConditions = { ...condNorm, solvent: effectiveSolvent as SandboxSolvent };
  const synMix = evaluateSynergisticMixtureReaction(mixPrep, rawSelectedNodes, effectiveCond);
  if (synMix) {
    if (mixPrep.mixtureNotes.length > 0 && !synMix.summary.includes(mixPrep.mixtureNotes[0])) {
      synMix.summary = `${synMix.summary}（${mixPrep.mixtureNotes.join('；')}）`;
    }
    return synMix;
  }
  const selectedNodes = mixPrep.nodes;
  // Pure-Rust polymer SRU reaction channel (polyolefin inertness, combustion/mineralization,
  // polyester/polyamide hydrolysis, PVC dehydrohalogenation, side-chain reactions, monomer polymerization)
  if (
    selectedNodes.some((n) => isPolymerGraph(n.graph)) ||
    (selectedNodes.length === 1 && effectiveCond.tempK >= 340)
  ) {
    const polyRep = evaluatePolymerReactionWasmSync(
      selectedNodes.map((n) => n.graph),
      effectiveCond.tempK,
      effectiveCond.solvent
    );
    if (polyRep) {
      const polyNodes = polyRep.products.map((p, idx) => {
        const g =
          parseSmilesWasmSync(p.smiles, `poly-p-${idx}`, true) ??
          cloneGraph(selectedNodes[0].graph);
        return {
          tempKey: `poly_p_${idx}`,
          title: p.nameZh,
          graph: g,
          spinLabel: p.isPolymer ? '高聚物' : p.stoichLabel !== '1' ? `计量 ${p.stoichLabel}` : undefined,
          notes: `${p.nameEn} · ${p.formulaDisplay} · 化学计量 ${p.stoichLabel}`,
        };
      });
      return {
        matched: !polyRep.isInert,
        stage2Resolved: true,
        funnelStage: 'Stage 2A',
        reactionClass: polyRep.isInert ? 'no_reaction' : 'polymer_reaction',
        deltaGKjMol: polyRep.deltaGKjPerUnit ?? undefined,
        deltaGDaggerKjMol: polyRep.activationKj ?? undefined,
        title: polyRep.titleZh,
        summary: polyRep.mechanismSummaryZh,
        ...(polyRep.safetyWarning ? { safetyWarning: polyRep.safetyWarning } : {}),
        conditionsUsed: effectiveCond,
        newNodes: polyNodes,
        newEdges: polyNodes.length > 0
          ? [{
              reactantRefs: selectedNodes.map((n) => `existing:${n.id}`),
              productRefs: polyNodes.map((pn) => `new:${pn.tempKey}`),
              reagentsText: polyRep.titleZh,
              stepLabel: polyRep.channel,
              yieldPercent: 90,
              arrowKind: 'forward',
            }]
          : [],
      };
    }
  }
  const activeNodes = selectedNodes;
  const spectatorSolventIds = new Set<string>();

  let gated = enforceGlobalConservationGate(
    activeNodes,
    deduceUniverseSandboxReactionInner(activeNodes, effectiveCond)
  );
  // 若常规路径未命中、或被守恒门控拦截、或三组分仅触发了局部双分子副反应、或碳酸盐/亚硫酸盐+强酸仅停留在单步酸式盐阶段，则尝试通用无机/有机通则并再次过守恒门控
  const isPartialMultiMatch =
    gated.matched &&
    activeNodes.length >= 3 &&
    (gated.newEdges[0]?.reactantRefs?.length ?? 0) < activeNodes.length;
  const shouldTryGeneral =
    !gated.matched ||
    isPartialMultiMatch ||
    (activeNodes.length === 2 &&
      effectiveCond.solvent === 'protic_alcohol' &&
      (rawConditions?.tempK ?? 298.15) >= 330 &&
      activeNodes.some((n) => {
        const f = computeSummary(n.graph).formula;
        return f === 'HNaO' || f === 'HKO';
      })) ||
    (activeNodes.length === 2 &&
      gated.title.includes('酸碱质子转移成盐') &&
      activeNodes.some((n) => {
        const f = computeSummary(n.graph).formula;
        return f === 'CCaO3' || f === 'Na2O3S' || f === 'CNa2O3' || f === 'CK2O3' || f === 'Na2S' || f === 'K2S';
      })) ||
    (activeNodes.length === 2 &&
      (!effectiveCond.solvent || effectiveCond.solvent === 'water' || effectiveCond.solvent === 'neat') &&
      activeNodes.some((n) => computeSummary(n.graph).formula === 'C6H6O') &&
      activeNodes.some((n) => computeSummary(n.graph).formula === 'Br2')) ||
    (activeNodes.length === 2 &&
      activeNodes.some((n) => computeSummary(n.graph).formula === 'Fe') &&
      activeNodes.some((n) => computeSummary(n.graph).formula === 'Cl2')) ||
    (activeNodes.length === 2 &&
      (/主族亲核取代|质子转移（|酸碱质子转移成盐/.test(gated.title) ||
        (/沉淀/.test(gated.title) && activeNodes.some((n) => /^(Al2O3|AlH3O3|OZn|H2O2Zn)$/.test(computeSummary(n.graph).formula)))) &&
      activeNodes.some((n) =>
        /^(AlCl3|Cl3Fe|FeCl3|Na2O3Si|ClKO3|ClNaO3|Al2O3|AlH3O3|OZn|H2O2Zn|FeH2O2|CNa2O3|CK2O3|CHNaO3|CHKO3)$/.test(computeSummary(n.graph).formula)
      ));
  if (shouldTryGeneral && activeNodes.length >= 2) {
    const generalRes = deduceGeneralInorganicAndOrganicRules(activeNodes, effectiveCond);
    if (generalRes) {
      const checked = enforceGlobalConservationGate(activeNodes, generalRes);
      if (
        checked.matched &&
        (!isPartialMultiMatch ||
          (checked.newEdges[0]?.reactantRefs?.length ?? 0) > (gated.newEdges[0]?.reactantRefs?.length ?? 0))
      ) {
        gated = checked;
      }
    }
  }
  if (inferredSolventIds.size > 0 && selectedNodes.length >= 3) {
    const nonAnySolv = selectedNodes.filter((n) => !inferredSolventIds.has(n.id));
    if (!gated.matched && nonAnySolv.length >= 2) {
      let retry = enforceGlobalConservationGate(nonAnySolv, deduceUniverseSandboxReactionInner(nonAnySolv, effectiveCond));
      if (!retry.matched) {
        const rg = deduceGeneralInorganicAndOrganicRules(nonAnySolv, effectiveCond);
        if (rg) { const c = enforceGlobalConservationGate(nonAnySolv, rg); if (c.matched) retry = c; }
      }
      if (retry.matched) { gated = retry; inferredSolventIds.forEach((sid) => spectatorSolventIds.add(sid)); }
    } else if (gated.matched) {
      collectSpectatorSolventIds(inferredSolventIds, gated.newEdges, gated.catalystNodeIds).forEach((sid) => spectatorSolventIds.add(sid));
    }
  }
  if (spectatorSolventIds.size > 0) {
    gated.solventNodeIds = Array.from(new Set([...(gated.solventNodeIds ?? []), ...spectatorSolventIds]));
    gated.conditionsUsed = { ...(gated.conditionsUsed ?? effectiveCond), solvent: effectiveCond.solvent };
  }
  if (selectedNodes.length >= 2) {
    if (mixPrep.mixtureNotes.length > 0 && !gated.summary.includes(mixPrep.mixtureNotes[0])) {
      gated.summary = `${gated.summary}（${mixPrep.mixtureNotes.join('；')}）`;
    }
    // 始终按顶层全部选中节点刷新计量比说明，避免子反应对残留「未指定分子比例」与顶部条件栏矛盾
    const stoich = buildStoichNotice(selectedNodes, gated.catalystNodeIds);
    gated.stoichNotice = stoich.notice;
    gated.stoichSummary = stoich.ratioSummary;
    // 计量比说明已在报告独立提示行展示，不再向 summary 末尾重复拼接括号提示
    gated.summary = gated.summary.replace(
      /（提示：未指定分子比例，已默认按足量（自动配平）推演）/g,
      ''
    );
  }
  if (selectedNodes.length >= 2) {
    const solventEval = evaluateSolventInterference(
      selectedNodes,
      gated.conditionsUsed?.solvent ?? rawConditions?.solvent ?? DEFAULT_SANDBOX_CONDITIONS.solvent,
      gated.conditionsUsed?.tempK ?? rawConditions?.tempK ?? DEFAULT_SANDBOX_CONDITIONS.tempK
    );
    if (solventEval.hazardWarnings.length > 0) {
      const joined = solventEval.hazardWarnings.join('；');
      gated.safetyWarning = gated.safetyWarning
        ? (gated.safetyWarning.includes(solventEval.hazardWarnings[0]) ? gated.safetyWarning : `${gated.safetyWarning}；${joined}`)
        : joined;
    }
  }
  // 若一阶段给出了定量 ΔG 且压力偏离 1 bar，按理想气体化学势修正 ΔG(P) = ΔG° + RT·Δν_g·ln(P / 1 bar)
  const pUsed = gated.conditionsUsed?.pressureBar ?? rawConditions?.pressureBar ?? 1.0;
  const tUsed = gated.conditionsUsed?.tempK ?? rawConditions?.tempK ?? DEFAULT_SANDBOX_CONDITIONS.tempK;
  if (typeof gated.deltaGKjMol === 'number' && Math.abs(pUsed - 1.0) > 1e-6 && gated.newNodes.length > 0) {
    const pCorr = sandboxPressureDgCorrWasmSync(
      selectedNodes.map((n) => computeSummary(n.graph).formula),
      gated.newNodes.map((n) => computeSummary(n.graph).formula),
      tUsed,
      pUsed
    );
    if (pCorr && pCorr !== 0) {
      gated.deltaGKjMol = Math.round((gated.deltaGKjMol + pCorr) * 10) / 10;
    }
  }
  return gated;
}

function deduceUniverseSandboxReactionInner(
  selectedNodes: CanvasNode[],
  rawConditions?: Partial<SandboxReactionConditions>
): SandboxDeductionResult {
  const cond: SandboxReactionConditions = normalizeSandboxConditions(rawConditions);
  let cachedGenericCands: ReturnType<typeof generateGenericGraphCandidates> | null = null;
  const getGenericCands = () => (cachedGenericCands ??= generateGenericGraphCandidates(selectedNodes.map((n) => n.graph), cond.tempK, cond.solvent));

  if (selectedNodes.length < 2) {
    if (selectedNodes.length === 1) {
      // 0) 外加电压驱动的单组分电化学半反应 / 水电解（由纯 Rust Nernst 标准电极电势引擎求解）
      if (typeof cond.voltageV === 'number' && Math.abs(cond.voltageV) >= 1e-3) {
        const elecReport = evaluateMixtureReactivityLocal(selectedNodes, cond.solvent, cond.tempK, cond.catalyst ?? '', { equiv: cond.equiv, pressureBar: cond.pressureBar, lightMode: cond.lightMode, wavelengthNm: cond.wavelengthNm ?? null, voltageV: cond.voltageV });
        const elecPw = elecReport.pathways.find((pw) => pw.products && pw.products.length > 0);
        if (elecPw?.products) {
          const prodBps: SandboxNodeBlueprint[] = elecPw.products.filter((p) => Boolean(p.graph)).map((p, idx) => ({ tempKey: idx === 0 ? 'elec_prod' : `elec_prod_${idx}`, title: p.title || computeSummary(p.graph!).formula, notes: p.notes || elecPw.summary, graph: cloneGraph(p.graph!) }));
          if (prodBps.length > 0) {
            const vText = `通电 ${cond.voltageV > 0 ? '+' : ''}${cond.voltageV} V`;
            return { matched: true, title: elecPw.title, reactionClass: elecPw.reactionClass, deltaGKjMol: elecPw.deltaGKjMol ?? undefined, deltaGDaggerKjMol: elecPw.kinetics?.deltaGDaggerKjMol ?? undefined, halfLifeLabel: elecPw.kinetics?.halfLifeLabel ?? undefined, summary: elecPw.summary, confidenceTier: 'high', curvedArrowSuggestions: [], recommendedSolvent: elecReport.recommendedSolvent, conditionsUsed: cond, newNodes: prodBps, newEdges: [{ reactantRefs: [`existing:${selectedNodes[0].id}`], reactantCoeffs: elecPw.reactantCoeffs, productRefs: prodBps.map((n) => `new:${n.tempKey}`), productCoeffs: elecPw.products.map((p) => p.coeff ?? 1), stepLabel: elecPw.title, reagentsText: vText, yieldPercent: 92 }] };
          }
        }
      }
      // 0b) 光照驱动的单组分光解反应（由纯 Rust 光子能量 Eγ vs BDE 引擎求解，如 O₃/H₂O₂/X₂/NO₂ 光解）
      const isLightActive =
        (typeof cond.wavelengthNm === 'number' && Number.isFinite(cond.wavelengthNm) && cond.wavelengthNm > 0 && cond.wavelengthNm <= 700) ||
        Boolean(cond.lightMode && cond.lightMode !== 'dark' && cond.lightMode !== 'ir');
      if (isLightActive) {
        const photoReport = evaluateMixtureReactivityLocal(selectedNodes, cond.solvent, cond.tempK, cond.catalyst ?? '', { equiv: cond.equiv, pressureBar: cond.pressureBar, lightMode: cond.lightMode, wavelengthNm: cond.wavelengthNm ?? null, voltageV: cond.voltageV ?? null });
        const photoPw = photoReport.pathways.find((pw) => pw.products && pw.products.length > 0);
        if (photoPw?.products) {
          const prodBps: SandboxNodeBlueprint[] = photoPw.products.filter((p) => Boolean(p.graph)).map((p, idx) => ({ tempKey: idx === 0 ? 'photo_prod' : `photo_prod_${idx}`, title: p.title || computeSummary(p.graph!).formula, notes: p.notes || photoPw.summary, graph: cloneGraph(p.graph!) }));
          if (prodBps.length > 0) {
            const hvText = typeof cond.wavelengthNm === 'number' && Number.isFinite(cond.wavelengthNm) ? `hν (${Math.round(cond.wavelengthNm)} nm)` : 'hν';
            return { matched: true, title: photoPw.title, reactionClass: photoPw.reactionClass, deltaGKjMol: photoPw.deltaGKjMol ?? undefined, deltaGDaggerKjMol: photoPw.kinetics?.deltaGDaggerKjMol ?? undefined, halfLifeLabel: photoPw.kinetics?.halfLifeLabel ?? undefined, summary: photoPw.summary, confidenceTier: 'high', curvedArrowSuggestions: [], recommendedSolvent: photoReport.recommendedSolvent, conditionsUsed: cond, newNodes: prodBps, newEdges: [{ reactantRefs: [`existing:${selectedNodes[0].id}`], reactantCoeffs: photoPw.reactantCoeffs, productRefs: prodBps.map((n) => `new:${n.tempKey}`), productCoeffs: photoPw.products.map((p) => p.coeff ?? 1), stepLabel: photoPw.title, reagentsText: hvText, yieldPercent: 90 }] };
          }
        }
      }
      // 1) 单组分热分解 / 自发分解（如 KClO₃ 加热分解、H₂O₂ 分解、NH₄HCO₃ 分解等）
      const thermal = deduceSingleReactantThermalDecomposition(selectedNodes[0], cond);
      if (thermal) return thermal;
      // 1b) 单组分周环/重排（Rust graph_rxn）
      const bestUni = getGenericCands().find((c) => c.productGraphs.length > 0 && c.kinetic !== 'kinetically_blocked');
      if (bestUni) {
        const uniNodes: SandboxNodeBlueprint[] = bestUni.productGraphs.map((pg, idx) => ({ tempKey: `uni_prod_${idx}`, title: computeSummary(pg).formula, notes: `纯 Rust 单分子重排推演（${bestUni.label}）`, graph: pg }));
        return { matched: true, title: bestUni.label, reactionClass: bestUni.kind, deltaGKjMol: bestUni.deltaGKjMol ?? undefined, deltaGDaggerKjMol: bestUni.deltaGDaggerKjMol ?? undefined, summary: `${bestUni.label}（ΔG ≈ ${bestUni.deltaGKjMol?.toFixed(1) ?? '—'} kJ/mol）。`, confidenceTier: 'high', curvedArrowSuggestions: [], conditionsUsed: cond, newNodes: uniNodes, newEdges: [{ reactantRefs: [`existing:${selectedNodes[0].id}`], productRefs: uniNodes.map((n) => `new:${n.tempKey}`), stepLabel: bestUni.label, reagentsText: `${cond.tempK} K`, yieldPercent: 88 }] };
      }
      // 2) 单组分 × 溶剂副反应预检（如 Tf₂O 在 DMSO/DMF/H₂O 中剧烈成盐或水解、NaH 在水/醇中淬灭）
      const singleSolventConflict = inspectSolventReagentConflicts(selectedNodes, cond.solvent, cond.tempK);
      if (singleSolventConflict && singleSolventConflict.severity === 'fatal') {
        const notesBlock = singleSolventConflict.safetyNotes.length > 0 ? ` ${singleSolventConflict.safetyNotes.join(' ')}` : '';
        return { matched: false, title: singleSolventConflict.title, summary: `${singleSolventConflict.mechanism}${notesBlock} 建议改用「${singleSolventConflict.recommendedSolventLabel}」后重新推演。`, safetyWarning: singleSolventConflict.shortReason, confidenceTier: 'out_of_domain', curvedArrowSuggestions: [], solventConflict: singleSolventConflict, recommendedSolvent: { solvent: singleSolventConflict.recommendedSolvent, label: singleSolventConflict.recommendedSolventLabel, reason: singleSolventConflict.shortReason, avoidSolvents: [cond.solvent] }, conditionsUsed: cond, stage1Blocked: true, funnelStage: 'Stage 1', newNodes: [], newEdges: [] };
      }
      return { matched: false, title: '单组分当前条件稳定（未发生分解或溶剂反应）', summary: `「${selectedNodes[0].title}」在 ${cond.tempK} K · ${cond.solvent} 下未触发单组分热分解或致命溶剂副反应；可提高温度测试热分解，或按住 Shift 选中 2 种及以上物质推演混合反应。`, confidenceTier: 'out_of_domain', curvedArrowSuggestions: [], conditionsUsed: cond, stage1Blocked: true, funnelStage: 'Stage 1', newNodes: [], newEdges: [] };
    }
    return {
      matched: false,
      title: '请至少选中 1 种物质',
      summary: '点击画布上的 1 张物质卡片可测试单组分分解/溶剂相容性，按住 Shift 选中 2 张及以上物质卡片可推演混合反应过程与机理。',
      conditionsUsed: cond,
      stage1Blocked: true,
      newNodes: [],
      newEdges: [],
    };
  }

  // 两遍法前置门控（多组分）：若选定溶剂与强亲电试剂/氢负离子存在致命冲突，优先提示；
  // 但若用户显式选中了水/醇作为反应物之一（例如主动推演 LiAlH4 + H2O 淬灭），则绝不拦截，照常放行给淬灭引擎生成产物并附红框高危提醒！
  const hasExplicitProticReactantMatchingSolvent =
    (cond.solvent === 'water' && selectedNodes.some((n) => computeSummary(n.graph).formula === 'H2O')) ||
    (cond.solvent === 'protic_alcohol' &&
      selectedNodes.some((n) => {
        const f = computeSummary(n.graph).formula;
        return f === 'CH4O' || f === 'C2H6O' || f === 'C3H8O';
      }));
  const hasExplicitStrongOxidizerOrPeroxide = selectedNodes.some((n) => {
    const f = computeSummary(n.graph).formula;
    const hasPeroxideOO = n.graph.bonds.some((b) => {
      const a1 = n.graph.atoms.find((a) => a.id === b.from);
      const a2 = n.graph.atoms.find((a) => a.id === b.to);
      return b.order === 1 && a1?.atomic_num === 8 && a2?.atomic_num === 8;
    });
    return (
      hasPeroxideOO ||
      f === 'KMnO4' ||
      f === 'CrO3' ||
      f === 'Cr2K2O7' ||
      /KMnO4|CrO3|PCC|K2Cr2O7|m-?CPBA|高锰酸钾|重铬酸钾|氯铬酸吡啶/i.test(n.title)
    );
  });
  const earlySolventConflict =
    hasExplicitStrongOxidizerOrPeroxide || hasExplicitProticReactantMatchingSolvent
      ? null
      : inspectSolventReagentConflicts(selectedNodes, cond.solvent, cond.tempK);
  if (earlySolventConflict && earlySolventConflict.severity === 'fatal') {
    const notesBlock =
      earlySolventConflict.safetyNotes.length > 0
        ? ` ${earlySolventConflict.safetyNotes.join(' ')}`
        : '';
    return {
      matched: false,
      title: earlySolventConflict.title,
      summary: `${earlySolventConflict.mechanism}${notesBlock} 建议改用「${earlySolventConflict.recommendedSolventLabel}」后重新推演。`,
      safetyWarning: earlySolventConflict.shortReason,
      confidenceTier: 'out_of_domain',
      curvedArrowSuggestions: [],
      solventConflict: earlySolventConflict,
      recommendedSolvent: {
        solvent: earlySolventConflict.recommendedSolvent,
        label: earlySolventConflict.recommendedSolventLabel,
        reason: earlySolventConflict.shortReason,
        avoidSolvents: [cond.solvent],
      },
      conditionsUsed: cond,
      stage1Blocked: true,
      funnelStage: 'Stage 1',
      newNodes: [],
      newEdges: [],
    };
  }

  const combinedText = selectedNodes.map((n) => n.title).join(' + ');
  const solventCompatTag =
    cond.solvent === 'anhydrous_thf'
      ? 'THF'
      : cond.solvent === 'water'
        ? 'H2O'
        : cond.solvent === 'protic_alcohol'
          ? 'EtOH'
          : '';
  const compatInput = [
    combinedText,
    ...selectedNodes.map((n) => computeSummary(n.graph).formula),
    solventCompatTag,
  ]
    .filter(Boolean)
    .join(' + ');
  const conflicts = checkReagentCompatibility(compatInput);

  // 0. 通用路易斯酸碱配位引擎（委托纯 Rust `sandbox_core::try_lewis_adduct_core`）
  {
    const lewisWire = sandboxTryLewisAdductWasmSync(selectedNodes, cond);
    if (lewisWire) {
      return finalizeChannelWireResult(lewisWire, selectedNodes, cond);
    }
  }

  // 1–10. 经典通道（Reimer-Tiemann、CHCl₃ α-消除、卡宾环丙烷化、八面体配合物解离取代、
  //       PCl₃+HNO₃、活泼金属 Na/K/Li + 水/醇/羧酸/芳基卤、Fe²⁺+[Fe(CN)₆]³⁻）
  //       全部委托纯 Rust `sandbox_core::try_classic_sandbox_channel_core`
  const conflictStrForClassic =
    conflicts.length > 0 ? conflicts.map((c) => `${c.title}：${c.detail}`).join('；') : undefined;
  const rtCheck =
    selectedNodes.some((n) => computeSummary(n.graph).formula === 'C6H6O') &&
    selectedNodes.some((n) => computeSummary(n.graph).formula === 'CHCl3');
  if (rtCheck) {
    const rtWire = sandboxTryClassicChannelWasmSync(selectedNodes, cond, conflictStrForClassic);
    if (rtWire) return finalizeChannelWireResult(rtWire, selectedNodes, cond);
  }

  // 通用多组分（N >= 3）反应调度器（置于原生三组分名反应如 Reimer–Tiemann 之后）
  if (selectedNodes.length >= 3) {
    const orgMulti = tryOrganicGraphReactionRules(selectedNodes, cond);
    return orgMulti ?? deduceMultiReactantMixture(selectedNodes, cond);
  }

  {
    const classicWire = sandboxTryClassicChannelWasmSync(selectedNodes, cond, conflictStrForClassic);
    if (classicWire) return finalizeChannelWireResult(classicWire, selectedNodes, cond);
  }

  // 10b. 通用无机氧化还原半反应 + 标准电极电势 (ΔE° / ΔG°) 自动配平引擎
  // 若电极电势判据表明氧化还原不自发（如 Ag+ + Br-），不可提前拦截，必须放行给后续沉淀/酸碱引擎！
  // 水相电化学置换（E°）需要离子化介质（水/醇/极性溶剂或含水反应物）；非极性非质子有机溶剂（DCM/甲苯/CCl4/无水THF）下干燥金属与无水盐不发生常温水相置换。
  const isNonIonizingRedoxSolvent =
    cond.solvent === 'dcm' ||
    cond.solvent === 'toluene' ||
    cond.solvent === 'ccl4' ||
    cond.solvent === 'anhydrous_thf';
  let nonSpontRedoxFallback: SandboxDeductionResult | null = null;
  let spontaneousRedoxDeduction: SandboxDeductionResult | null = null;
  if (selectedNodes.length === 2 && !isNonIonizingRedoxSolvent) {
    const redox = evaluateRedoxPair(selectedNodes[0], selectedNodes[1], cond);
    if (redox) {
      if (redox.deduction.matched) {
        // 旧的半反应引擎只给「氧化产物 + 还原产物」两个节点，不含配对盐（如 I2 + Cl- 而非 I2 + KCl）。
        // 若 Layer 0 的精确产物图重写器（buildInorganicRedoxProducts）能给出更完整的产物，
        // 让位给 Layer 0；否则才直接用旧引擎的结果。
        spontaneousRedoxDeduction = redox.deduction;
      } else {
        nonSpontRedoxFallback = redox.deduction;
      }
    }
  }

  // 10c. 真实双分子拓扑图融合引擎（酰氯胺解/酯化/水解、费歇尔酯化、醛酮亚胺缩合/硼氢化钠还原、烯烃马氏加成、单卤代烷 N-烷基化/水解、pKa 驱动酸碱质子转移）
  if (selectedNodes.length === 2) {
    const fused = tryBimolecularGraphCoupling(selectedNodes[0], selectedNodes[1], cond);
    if (fused) {
      const isRedoxOrHydride = /还原|氢负离子|氧化/.test(fused.title);
      const isAcidBase = /质子转移|中和/.test(fused.title);
      return {
        ...fused,
        stage2Resolved: fused.matched && fused.newNodes.length > 0,
        funnelStage: isAcidBase ? 'Stage 2A' : isRedoxOrHydride ? 'Stage 2B' : 'Stage 2C',
      };
    }
  }
  const organicRule = tryOrganicGraphReactionRules(selectedNodes, cond);
  if (organicRule) return organicRule;

  // Layer 0 物种物性漏斗预评估（零查表：Stage 0 画像 -> Stage 1 负向拦截/可逆络合门 -> 动力学阻滞与守恒产物图重写）
  // 在 KB 正则兜底之前先判 Stage 1 与常温动力学阻滞，杜绝「C=C + H₂」因反应物顺序触发未催化氢化幻觉！
  const layer0 = evaluateMixtureReactivityLocal(selectedNodes, cond.solvent, cond.tempK, cond.catalyst ?? '', {
    equiv: cond.equiv,
    pressureBar: cond.pressureBar,
    lightMode: cond.lightMode,
    wavelengthNm: cond.wavelengthNm ?? null,
    voltageV: cond.voltageV ?? null,
  });
  const conflictBanner =
    conflicts.length > 0
      ? conflicts.map((c) => `[${c.hazardClassLabel}] ${c.title}：${c.detail}`).join('；')
      : undefined;

  if (layer0.stage1Verdict) {
    return {
      matched: false,
      funnelStage: 'Stage 1',
      stage1Blocked: true,
      title: layer0.stage1Verdict.title,
      summary: layer0.stage1Verdict.summary,
      deltaGKjMol: layer0.stage1Verdict.deltaGKjMol,
      deltaGDaggerKjMol: layer0.stage1Verdict.deltaGDaggerKjMol,
      halfLifeLabel: layer0.stage1Verdict.halfLifeLabel,
      safetyWarning: conflictBanner,
      confidenceTier: 'high',
      curvedArrowSuggestions: [],
      recommendedSolvent: layer0.recommendedSolvent,
      conditionsUsed: cond,
      newNodes: [],
      newEdges: [],
    };
  }

  const layer0HasKineticBlock = layer0.pathways.some(
    (pw) => pw.reactionClass === 'kinetically_blocked_gas' || pw.reactionClass === 'combustion_alkane'
  );
  const layer0HasConservedProducts = layer0.pathways.some((pw) => pw.products && pw.products.length > 0);

  // 11. 通用有机底物 + 试剂自动桥接（调用现有 189+ 反应机理知识库，并强制通过碳骨架守恒门禁！）
  // 若 Layer 0 已判定常温动力学阻滞或已由序无关基元图重写器给出守恒产物，跳过对顺序敏感的 KB 正则兜底
  const primary = selectedNodes[0];
  const reagentStr = selectedNodes.slice(1).map((n) => n.title).join(' + ');
  const kbSolvent =
    cond.solvent === 'water' || cond.solvent === 'protic_alcohol'
      ? 'polar_protic'
      : cond.solvent === 'neat' || cond.solvent === 'ccl4' || cond.solvent === 'toluene'
        ? 'nonpolar'
        : 'polar_aprotic';
  const analysis =
    !layer0HasKineticBlock && !layer0HasConservedProducts
      ? analyzeReactionEdge(primary.graph, reagentStr, {
          tempK: cond.tempK,
          solvent: kbSolvent,
          energyMode: 'thermal',
        })
      : { matches: [] as ReturnType<typeof analyzeReactionEdge>['matches'] };
  const top = analysis.matches[0];
  if (top?.productGraph && passesCarbonConservationGate(selectedNodes, top.productGraph)) {
    const competingPathways: CompetingPathwayNote[] = analysis.matches.slice(1, 3).map((m) => ({
      label: m.entry.nameZh,
      severity: m.branchingPercent >= 25 ? 'warning' : 'info',
      estimatedShare: `${Math.round(m.branchingPercent)}%`,
      mechanism: m.reason,
      sideProducts: m.productFormula ? `候选副产物 (${m.productFormula})` : '竞争机理路径',
    }));
    const kbCandidate: SandboxDeductionResult = {
      matched: true,
      title: `${top.entry.nameZh}（自动推演）`,
      summary: `${top.reason}（预估分支比 ${top.branchingPercent}% · ${cond.tempK} K）`,
      safetyWarning: conflicts.length > 0 ? conflicts.map((c) => `${c.title}：${c.detail}`).join('；') : undefined,
      conditionsUsed: cond,
      competingPathways,
      newNodes: [
        {
          tempKey: 'prod_auto',
          title: `${top.entry.nameZh} 产物 (${top.productFormula ?? ''})`.trim(),
          notes: `由「${combinedText}」自动推演生成`,
          graph: top.productGraph,
        },
      ],
      newEdges: [
        {
          reactantRefs: selectedNodes.map((n) => `existing:${n.id}`),
          productRefs: ['new:prod_auto'],
          reactantCoeffs: selectedNodes.map(() => 1),
          productCoeffs: [1],
          reagentsText: top.entry.typicalReagents || reagentStr,
          stepLabel: top.entry.nameZh,
          yieldPercent: Math.max(50, Math.min(96, Math.round(top.branchingPercent))),
          arrowKind: 'forward',
        },
      ],
    };
    // 若老版 KB 模板缺副产物未通过全局元素/电荷守恒门控，不提前拦截，直接落入 Layer 0 守恒图重写器
    const kbVerified = enforceGlobalConservationGate(selectedNodes, kbCandidate, { strictBlock: true });
    if (kbVerified.matched) {
      return kbVerified;
    }
  }

  // Layer 0 物种物性漏斗兜底（复用上方无序评估结果，输出 Stage 2A/2B/2C 守恒产物图）
  // 危险性提示不阻止任何反应计算：若下方氧化还原引擎或 Layer 0 有正常反应路径，照常计算并透传 safetyWarning
  if (layer0.pathways.length === 0 && !spontaneousRedoxDeduction && nonSpontRedoxFallback) {
    return conflictBanner
      ? { ...nonSpontRedoxFallback, safetyWarning: nonSpontRedoxFallback.safetyWarning ?? conflictBanner }
      : nonSpontRedoxFallback;
  }
  // 旧半反应引擎的产物只有「氧化产物 + 还原产物」，缺配对盐（如 Cl2+KI 给出 I2 + Cl- 而不是 I2 + KCl）。
  // 若 Layer 0 能给出更完整的氧化还原产物（buildInorganicRedoxProducts 含配对盐），以 Layer 0 为准；
  // 否则才用旧引擎的自发氧化还原结果。
  const layer0HasCompleteInorganic = layer0.pathways.some(
    (pw) =>
      (pw.reactionClass === 'inorganic_redox_fast' || pw.reactionClass === 'ionic_precipitation') &&
      pw.products &&
      pw.products.length > 0
  );
  if (!layer0HasKineticBlock && !layer0HasCompleteInorganic && spontaneousRedoxDeduction) {
    // 优先尝试含旁观离子的完整无机氧化还原产物构造器（如 Zn + 2 HCl -> ZnCl2 + H2, Fe + CuSO4 -> FeSO4 + Cu）
    if (selectedNodes.length === 2) {
      const fullRedoxProds =
        buildInorganicRedoxProducts(selectedNodes[0].graph, selectedNodes[1].graph) ??
        buildInorganicRedoxProducts(selectedNodes[1].graph, selectedNodes[0].graph);
      if (fullRedoxProds && fullRedoxProds.length > 0) {
        const newNodesRedox: SandboxNodeBlueprint[] = fullRedoxProds
          .filter((prod): prod is typeof prod & { graph: ChemGraph } => Boolean(prod.graph))
          .map((prod, idx) => ({
            tempKey: idx === 0 ? 'redox_full_0' : `redox_full_${idx}`,
            title: prod.title,
            notes: prod.notes || spontaneousRedoxDeduction!.summary,
            graph: cloneGraph(prod.graph),
            spinLabel: prod.isByproduct ? '副产物' : '主产物',
          }));
        return {
          ...spontaneousRedoxDeduction,
          stage2Resolved: spontaneousRedoxDeduction.matched && newNodesRedox.length > 0,
          layer0ProductsComplete: spontaneousRedoxDeduction.matched && newNodesRedox.length > 0,
          funnelStage: spontaneousRedoxDeduction.funnelStage ?? 'Stage 2B',
          reactionClass: spontaneousRedoxDeduction.reactionClass ?? 'inorganic_redox_fast',
          newNodes: newNodesRedox,
          newEdges: [
            {
              reactantRefs: selectedNodes.map((n) => `existing:${n.id}`),
              productRefs: newNodesRedox.map((n) => `new:${n.tempKey}`),
              reagentsText: spontaneousRedoxDeduction.newEdges[0]?.reagentsText ?? '自发氧化还原',
              stepLabel: spontaneousRedoxDeduction.newEdges[0]?.stepLabel ?? '氧化还原',
              yieldPercent: spontaneousRedoxDeduction.newEdges[0]?.yieldPercent ?? 95,
              arrowKind: 'forward',
            },
          ],
        };
      }
    }
    return {
      ...spontaneousRedoxDeduction,
      stage2Resolved: spontaneousRedoxDeduction.matched && spontaneousRedoxDeduction.newNodes.length > 0,
      funnelStage: spontaneousRedoxDeduction.funnelStage ?? 'Stage 2B',
      reactionClass: spontaneousRedoxDeduction.reactionClass ?? 'inorganic_redox_fast',
    };
  }
  if (layer0.pathways.length > 0) {
    const primaryPw = layer0.pathways.find((pw) => pw.products && pw.products.length > 0) ?? layer0.pathways[0];
    const kinStr = primaryPw.kinetics
      ? `一阶段经验估算 · ΔG ≈ ${primaryPw.kinetics.deltaGKjMol} kJ/mol · 活化能垒 ΔG‡ ≈ ${primaryPw.kinetics.deltaGDaggerKjMol} kJ/mol（${primaryPw.kinetics.halfLifeLabel}）`
      : undefined;

    // 一阶段能给出守恒的产物结构时，直接落成画布节点并建边（不再需要 ReactionT5）
    if (primaryPw.products && primaryPw.products.length > 0) {
      const productNodes = primaryPw.products;
      const newNodesL0: SandboxNodeBlueprint[] = productNodes.map((prod, idx) => {
        const g = prod.graph ? cloneGraph(prod.graph) : null;
        const summary = g ? computeSummary(g) : null;
        return {
          tempKey: idx === 0 ? 'prod_auto' : `prod_auto_${idx}`,
          title: summary && !prod.title
            ? `${summary.formula}`
            : prod.title,
          notes: prod.notes || `一阶段（Layer 0）${primaryPw.reactionClass} 推演产物`,
          graph: g as ChemGraph,
          spinLabel: prod.spinLabel ?? (prod.isByproduct ? '副产物' : undefined),
        };
      }).filter((n) => n.graph !== null && n.graph !== undefined) as SandboxNodeBlueprint[];

      if (newNodesL0.length > 0) {
        const reactingNodes = primaryPw.participatingNodeIds
          ? selectedNodes.filter((n) => primaryPw.participatingNodeIds!.includes(n.id))
          : selectedNodes;
        const activeReactingNodes = reactingNodes.length > 0 ? reactingNodes : selectedNodes;
        const extraSolv = primaryPw.implicitSolventGraphs ?? [];
        const leftGraphs = [...activeReactingNodes.map((n) => n.graph), ...extraSolv];
        // 用精确有理数配平器算最简整数系数（一阶段自带「足量」比例）
        let balanced = { reactantCoeffs: primaryPw.reactantCoeffs, productCoeffs: productNodes.map((p) => p.coeff) };
        try {
          const bal = balanceReactionEquation(
            leftGraphs,
            newNodesL0.map((n) => n.graph)
          );
          if (bal.balanced && bal.reactantCoeffs.length === leftGraphs.length && bal.productCoeffs.length === newNodesL0.length) {
            balanced = { reactantCoeffs: bal.reactantCoeffs.slice(0, activeReactingNodes.length), productCoeffs: bal.productCoeffs };
          }
        } catch { /* 保持默认系数 */ }

        const newEdgesL0: SandboxEdgeBlueprint[] = [
          {
            reactantRefs: activeReactingNodes.map((n) => `existing:${n.id}`),
            productRefs: newNodesL0.map((n) => `new:${n.tempKey}`),
            ...(primaryPw.catalystIds && primaryPw.catalystIds.length > 0
              ? { catalystRefs: primaryPw.catalystIds.map((id) => `existing:${id}`) }
              : {}),
            reactantCoeffs: balanced.reactantCoeffs,
            productCoeffs: balanced.productCoeffs,
            reagentsText: primaryPw.title,
            stepLabel: formatShortReactionLabel(primaryPw.title, primaryPw.reactionClass),
            yieldPercent: 85,
            arrowKind: 'forward',
          },
        ];
        const stage2Tag: 'Stage 2A' | 'Stage 2B' | 'Stage 2C' =
          ['acid_base', 'hydride_quench', 'ionic_precipitation', 'hydrolysis_halide'].includes(primaryPw.reactionClass)
            ? 'Stage 2A'
            : ['inorganic_redox_fast', 'carbonyl_reduction'].includes(primaryPw.reactionClass)
              ? 'Stage 2B'
              : 'Stage 2C';
        return {
          matched: true,
          layer0ProductsComplete: true,
          stage2Resolved: true,
          deltaGKjMol: primaryPw.deltaGKjMol ?? undefined,
          reactionClass: primaryPw.reactionClass,
          funnelStage: stage2Tag,
          title: primaryPw.title,
          summary: primaryPw.summary,
          safetyWarning: [conflictBanner, ...layer0.warnings].filter(Boolean).join('；') || undefined,
          confidenceTier: primaryPw.confidenceTier,
          kineticsSummary: kinStr,
          deltaGDaggerKjMol: primaryPw.kinetics?.deltaGDaggerKjMol,
          halfLifeSeconds: primaryPw.kinetics?.halfLifeSeconds,
          halfLifeLabel: primaryPw.kinetics?.halfLifeLabel,
          curvedArrowSuggestions: layer0.curvedArrowSuggestions,
          recommendedSolvent: layer0.recommendedSolvent,
          conditionsUsed: cond,
          competingPathways: layer0.pathways.slice(1).map((pw) => ({
            label: pw.title,
            severity: pw.severity,
            estimatedShare: pw.kinetics ? `ΔG‡ ≈ ${pw.kinetics.deltaGDaggerKjMol} kJ/mol` : pw.reactionClass,
            mechanism: pw.summary,
            sideProducts: pw.reactionClass === 'hydrolysis_halide' ? '含氧酸/盐 + 卤化氢或卤化盐' : pw.reactionClass === 'hydride_quench' ? 'H₂↑ + 金属氢氧化物/醇盐' : '按化学计量比守恒配平',
          })),
          newNodes: newNodesL0,
          newEdges: newEdgesL0,
          ...(primaryPw.catalystIds && primaryPw.catalystIds.length > 0 ? { catalystNodeIds: primaryPw.catalystIds } : {}),
          ...(extraSolv.length > 0 ? { implicitSolventGraphs: extraSolv } : {}),
        };
      }
    }

    // 若 Layer 0 识别出反应通道但未构建产物图（如强氢负离子 + 氧化性自由基/过氧化物），优先委托纯 Rust 通用图变换引擎生成守恒产物
    if (selectedNodes.length >= 2 && primaryPw.reactionClass !== 'kinetically_blocked_gas') {
      const genericCands = getGenericCands();
      const bestGen = genericCands.find(
        (c) =>
          c.productGraphs.length > 0 &&
          c.deltaGKjMol !== null &&
          c.deltaGKjMol < -5 &&
          c.kinetic !== 'kinetically_blocked'
      );
      if (bestGen) {
        const [ri, rj] = bestGen.reactantIndices;
        const rNodeA = selectedNodes[ri];
        const rNodeB = selectedNodes[rj];
        if (rNodeA && rNodeB) {
          const genNodes: SandboxNodeBlueprint[] = bestGen.productGraphs.map((pg, idx) => ({
            tempKey: `gg_l0_prod_${idx}`,
            title: computeSummary(pg).formula,
            notes: `纯 Rust 通用图变换推演（${bestGen.label}）`,
            graph: pg,
          }));
          return {
            matched: true,
            title: primaryPw.title,
            reactionClass: primaryPw.reactionClass,
            deltaGKjMol: bestGen.deltaGKjMol ?? primaryPw.deltaGKjMol ?? undefined,
            deltaGDaggerKjMol: bestGen.deltaGDaggerKjMol ?? primaryPw.kinetics?.deltaGDaggerKjMol,
            halfLifeSeconds: primaryPw.kinetics?.halfLifeSeconds,
            halfLifeLabel: primaryPw.kinetics?.halfLifeLabel,
            summary: `${primaryPw.summary} 已由纯 Rust 通用图变换引擎按元素与电荷守恒计算生成产物（ΔG ≈ ${bestGen.deltaGKjMol?.toFixed(1)} kJ/mol）。`,
            safetyWarning:
              bestGen.hazardWarning ??
              (primaryPw.severity === 'danger'
                ? `高危剧烈放热氧化还原警告：${primaryPw.title}`
                : ([conflictBanner, ...layer0.warnings].filter(Boolean).join('；') || undefined)),
            confidenceTier: layer0.confidenceTier,
            kineticsSummary: kinStr,
            curvedArrowSuggestions: layer0.curvedArrowSuggestions,
            recommendedSolvent: layer0.recommendedSolvent,
            conditionsUsed: cond,
            newNodes: genNodes,
            newEdges: [
              {
                reactantRefs: [`existing:${rNodeA.id}`, `existing:${rNodeB.id}`],
                reactantCoeffs: [1, 1],
                productRefs: genNodes.map((n) => `new:${n.tempKey}`),
                productCoeffs: genNodes.map(() => 1),
                stepLabel: formatShortReactionLabel(primaryPw.title, primaryPw.reactionClass),
                reagentsText: `${cond.tempK} K · ${cond.solvent}`,
                yieldPercent: 90,
                arrowKind: 'forward',
              },
            ],
          };
        }
      }
    }

    return {
      matched: false,
      title: primaryPw.title,
      reactionClass: primaryPw.reactionClass,
      deltaGKjMol: primaryPw.deltaGKjMol ?? undefined,
      summary: primaryPw.summary,
      safetyWarning: [conflictBanner, ...layer0.warnings].filter(Boolean).join('；') || undefined,
      confidenceTier: layer0.confidenceTier,
      kineticsSummary: kinStr,
      deltaGDaggerKjMol: primaryPw.kinetics?.deltaGDaggerKjMol,
      halfLifeSeconds: primaryPw.kinetics?.halfLifeSeconds,
      halfLifeLabel: primaryPw.kinetics?.halfLifeLabel,
      curvedArrowSuggestions: layer0.curvedArrowSuggestions,
      recommendedSolvent: layer0.recommendedSolvent,
      conditionsUsed: cond,
      competingPathways: layer0.pathways.slice(1).map((pw) => ({
        label: pw.title,
        severity: pw.severity,
        estimatedShare: pw.kinetics ? `ΔG‡ ≈ ${pw.kinetics.deltaGDaggerKjMol} kJ/mol` : pw.reactionClass,
        mechanism: pw.summary,
        sideProducts: pw.reactionClass === 'hydrolysis_halide' ? '含氧酸/盐 + 卤化氢或卤化盐' : pw.reactionClass === 'hydride_quench' ? 'H₂↑ + 金属氢氧化物/醇盐' : pw.reactionClass === 'ionic_precipitation' ? '难溶无机沉淀 + 旁观离子' : pw.reactionClass === 'acyl_substitution' ? '羧酸 / 卤化氢 / 醇（离去基团）' : '按化学计量比守恒配平',
      })),
      newNodes: [],
      newEdges: [],
    };
  }

  const solventConflict = inspectSolventReagentConflicts(selectedNodes, cond.solvent, cond.tempK);
  if (solventConflict && solventConflict.severity === 'fatal') {
    const notesBlock =
      solventConflict.safetyNotes.length > 0
        ? ` ${solventConflict.safetyNotes.join(' ')}`
        : '';
    return {
      matched: false,
      title: solventConflict.title,
      summary: `${solventConflict.mechanism}${notesBlock} 建议改用「${solventConflict.recommendedSolventLabel}」后重新推演。`,
      safetyWarning: solventConflict.shortReason,
      confidenceTier: 'out_of_domain',
      curvedArrowSuggestions: [],
      solventConflict,
      recommendedSolvent: {
        solvent: solventConflict.recommendedSolvent,
        label: solventConflict.recommendedSolventLabel,
        reason: solventConflict.shortReason,
        avoidSolvents: [cond.solvent],
      },
      conditionsUsed: cond,
      stage1Blocked: true,
      funnelStage: 'Stage 1',
      newNodes: [],
      newEdges: [],
    };
  }

  const hasTmComplex = hasTransitionMetalCoordinationComplex(selectedNodes.map((n) => n.graph));
  const hasOrganicCarbon = selectedNodes.some((n) =>
    n.graph.atoms.some((a) => a.atomic_num === 6)
  );

  // 通用图级重写：硫代亚磺酸酯碱促裂解与 3:2 歧化（委托纯 Rust `sandbox_core`）
  const tsWire = sandboxTryThiosulfinateWasmSync(selectedNodes, cond);
  if (tsWire) {
    const res = finalizeChannelWireResult(tsWire, selectedNodes, cond);
    res.curvedArrowSuggestions = hasTmComplex ? [] : layer0.curvedArrowSuggestions;
    res.recommendedSolvent = layer0.recommendedSolvent;
    return res;
  }

  // 通用纯 Rust 图变换引擎（支持多反应物/酸碱助剂/催化剂/高温燃烧/配合物氧化还原/高危酸酐生成，高危反应照常产出并附带红框安全提醒）
  const isNonpolarSolvent = cond.solvent === 'toluene' || cond.solvent === 'ccl4' || cond.solvent === 'dcm';
  if (selectedNodes.length >= 2) {
    const graphCands = getGenericCands();
    const bestGraphCand = graphCands.find(
      (c) =>
        c.productGraphs.length > 0 &&
        !(isNonpolarSolvent && c.kind === 'proton_transfer') &&
        c.deltaGKjMol !== null &&
        c.deltaGKjMol <= -3.5 &&
        c.kinetic !== 'kinetically_blocked'
    );
    if (bestGraphCand) {
      const [ri, rj] = bestGraphCand.reactantIndices;
      const rNodeA = selectedNodes[ri];
      const rNodeB = selectedNodes[rj];
      if (rNodeA && rNodeB) {
        const kindTitleMap: Record<string, string> = {
          proton_transfer: '酸碱质子转移',
          lewis_adduct: '路易斯酸碱配位加合',
          nucleophilic_addition: '极性 π 键亲核加成',
          sn2_substitution: 'SN2 亲核取代',
          e2_elimination: 'E2 β-消除',
          electrophilic_addition: '亲电加成',
          diels_alder: 'Diels–Alder [4+2] 环加成',
          condensation_elimination: '加成-消除缩合反应',
          redox_hydride_oxidant: '强还原剂–强氧化剂不可逆氧化还原',
          thermal_oxidation: '高温氧化燃烧',
          electron_transfer_redox: '多组分外层电子转移氧化还原',
          acid_dehydration_redox: '强酸脱水/酸解反应',
          hydride_reduction_quench: '氢负离子还原裂解/淬灭',
          catalytic_hydrogenation: '金属催化加氢',
          pd_cross_coupling: 'Pd/Ni 催化交叉偶联',
          carbocation_capture: '碳正离子亲核捕获',
          tetrahedral_collapse: '四面体氧负离子塌缩消除',
          sear_substitution: '芳香亲电取代',
          ionic_metathesis: '水相离子复分解',
          metal_redox: '金属/卤素氧化还原',
        };
        const stepTitle = bestGraphCand.label || kindTitleMap[bestGraphCand.kind] || '通用图变换反应';
        const newNodes = bestGraphCand.productGraphs.map((pg, idx) => ({
          tempKey: `gg_prod_${idx}`,
          title: computeSummary(pg).formula,
          notes: `纯 Rust 通用图引擎推演（${kindTitleMap[bestGraphCand.kind] ?? bestGraphCand.kind}）`,
          graph: pg,
        }));
        const catNodeIds = (bestGraphCand.catalystIndices ?? []).map((ci) => selectedNodes[ci]?.id).filter((id): id is string => Boolean(id));
        const acidConsumed = bestGraphCand.kind === 'electron_transfer_redox' && catNodeIds.length > 0;
        const rNodeIds = Array.from(new Set([rNodeA.id, rNodeB.id, ...(acidConsumed ? catNodeIds : [])]));
        const pureCatIds = acidConsumed ? [] : catNodeIds.filter((id) => !rNodeIds.includes(id));
        const rGraphsForBal = rNodeIds.map((id) => selectedNodes.find((n) => n.id === id)!.graph);
        const bal = balanceReactionEquation(rGraphsForBal, bestGraphCand.productGraphs);
        const rCoeffs = bal.balanced && bal.reactantCoeffs.length === rNodeIds.length ? bal.reactantCoeffs : rNodeIds.map(() => 1);
        const pCoeffs = bal.balanced && bal.productCoeffs.length === newNodes.length ? bal.productCoeffs : newNodes.map(() => 1);
        const combinedWarn = [bestGraphCand.hazardWarning, conflictBanner, ...layer0.warnings].filter(Boolean).join('；') || undefined;
        return {
          matched: true,
          title: stepTitle,
          reactionClass: bestGraphCand.kind,
          summary: `纯 Rust 通用图变换引擎推演：${rNodeA.title} 与 ${rNodeB.title} 在 ${cond.tempK} K · ${cond.solvent} 下发生${kindTitleMap[bestGraphCand.kind] ?? '反应'}（热力学 ΔG 与动力学 ΔG‡ 以下方统一核算卡片为准）。`,
          safetyWarning: combinedWarn,
          confidenceTier: 'high',
          deltaGKjMol: bestGraphCand.deltaGKjMol ?? undefined,
          deltaGDaggerKjMol: bestGraphCand.deltaGDaggerKjMol ?? undefined,
          curvedArrowSuggestions: layer0.curvedArrowSuggestions,
          recommendedSolvent: layer0.recommendedSolvent,
          conditionsUsed: cond,
          newNodes,
          newEdges: [
            {
              reactantRefs: rNodeIds.map((id) => `existing:${id}`),
              reactantCoeffs: rCoeffs,
              catalystRefs: pureCatIds.length > 0 ? pureCatIds.map((id) => `existing:${id}`) : undefined,
              productRefs: newNodes.map((n) => `new:${n.tempKey}`),
              productCoeffs: pCoeffs,
              stepLabel: formatShortReactionLabel(kindTitleMap[bestGraphCand.kind] ?? stepTitle, bestGraphCand.kind === 'proton_transfer' ? 'acid_base' : 'addition'),
              reagentsText: `${cond.tempK} K · ${cond.solvent}`,
              yieldPercent: 88,
              arrowKind: 'forward',
            },
          ],
        };
      }
    }
  }

  const effectiveArrows = hasTmComplex ? [] : layer0.curvedArrowSuggestions;
  const thresholdHint = layer0.warnings.length > 0 ? layer0.warnings.join('；') : '';
  return {
    matched: false,
    title: thresholdHint ? '当前条件未达反应阈值' : '未命中高确定度自发路径',
    summary: thresholdHint
      ? `${thresholdHint}。`
      : hasOrganicCarbon && effectiveArrows.length > 0
        ? `「${combinedText}」在 ${cond.tempK} K 下未触发高确定度自发路径；可参考下方 2D 弯箭头电子流向手动推演，或转交右侧 AI 副驾驶定性分析。`
        : `「${combinedText}」在 ${cond.tempK} K 下未触发高确定度自发路径（可能受溶解度、相态或动力学能垒限制）；可调整温度/溶剂/催化剂后重试，或转交右侧 AI 副驾驶定性分析。`,
    confidenceTier: 'out_of_domain',
    curvedArrowSuggestions: effectiveArrows,
    recommendedSolvent: layer0.recommendedSolvent,
    conditionsUsed: cond,
    newNodes: [],
    newEdges: [],
  };
}
