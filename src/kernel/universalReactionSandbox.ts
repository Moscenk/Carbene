import quickSubstancePresetsData from '../data/quick_substance_presets.json';
import { buildInorganicRedoxProducts } from './productGraphRewriter';
import {
  deduceGeneralInorganicAndOrganicRules,
  deduceSingleReactantThermalDecomposition,
} from './inorganicGeneralRules';
import { passesCarbonConservationGate, tryBimolecularGraphCoupling } from './bimolecularCoupling';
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
import { evaluateSolventInterference } from '../data/solventDescriptors';
import type { RedoxEvidenceSummary } from './redoxEvidence';
import {
  evaluatePolymerReactionWasmSync,
  parseSmilesWasmSync,
} from './chemCoreWasm';
import { analyzeGraphLocal, computeSummary, cloneGraph, elementByNum, isPolymerGraph } from './localKernel';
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
  profileSpeciesLocal,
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
}

export type CanonicalLightMode = 'dark' | 'ir' | 'vis' | 'uva' | 'uvb' | 'uvc';

export function wavelengthToLightMode(nm?: number | null): CanonicalLightMode {
  if (nm == null || !Number.isFinite(nm) || nm <= 0) return 'dark';
  if (nm < 280) return 'uvc';
  if (nm < 315) return 'uvb';
  if (nm < 400) return 'uva';
  if (nm <= 700) return 'vis';
  return 'ir';
}

export function lightModeToDefaultWavelength(mode?: SandboxReactionConditions['lightMode'] | null): number | null {
  if (mode === 'uvc') return 254;
  if (mode === 'uvb') return 302;
  if (mode === 'uva' || mode === 'uv') return 365;
  if (mode === 'vis') return 450;
  if (mode === 'ir') return 808;
  return null;
}

export function normalizeLightMode(raw?: SandboxReactionConditions['lightMode'] | null): CanonicalLightMode {
  if (raw === 'ir' || raw === 'vis' || raw === 'uva' || raw === 'uvb' || raw === 'uvc') return raw;
  if (raw === 'uv') return 'uva';
  return 'dark';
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
  enableStage2Verify: true,
};

/** Stage 1 与 Stage 2 强制共用的唯一条件归一化入口（温度 0–9999 K，压力 1e-4–1e4 bar） */
export function normalizeSandboxConditions(
  raw?: Partial<SandboxReactionConditions>
): SandboxReactionConditions {
  const rawTemp = Number(raw?.tempK ?? DEFAULT_SANDBOX_CONDITIONS.tempK);
  const rawP = Number(raw?.pressureBar ?? DEFAULT_SANDBOX_CONDITIONS.pressureBar ?? 1.0);
  const rawWave = raw?.wavelengthNm;
  const hasExplicitWave = rawWave !== undefined;
  const cleanWave =
    rawWave != null && Number.isFinite(Number(rawWave)) && Number(rawWave) > 0
      ? Math.round(Math.max(10, Math.min(100000, Number(rawWave))) * 10) / 10
      : null;
  const resolvedLightMode: CanonicalLightMode = hasExplicitWave
    ? wavelengthToLightMode(cleanWave)
    : normalizeLightMode(raw?.lightMode ?? DEFAULT_SANDBOX_CONDITIONS.lightMode);
  const resolvedWave = hasExplicitWave ? cleanWave : lightModeToDefaultWavelength(resolvedLightMode);
  return {
    equiv: Math.max(0.1, Number(raw?.equiv ?? DEFAULT_SANDBOX_CONDITIONS.equiv) || 1.0),
    solvent: raw?.solvent ?? DEFAULT_SANDBOX_CONDITIONS.solvent,
    tempK: Number.isFinite(rawTemp)
      ? Math.round(Math.max(SANDBOX_TEMP_K_MIN, Math.min(SANDBOX_TEMP_K_MAX, rawTemp)) * 100) / 100
      : DEFAULT_SANDBOX_CONDITIONS.tempK,
    pressureBar: Number.isFinite(rawP)
      ? Math.round(Math.max(SANDBOX_PRESSURE_BAR_MIN, Math.min(SANDBOX_PRESSURE_BAR_MAX, rawP)) * 10000) / 10000
      : DEFAULT_SANDBOX_CONDITIONS.pressureBar ?? 1.0,
    catalyst: raw?.catalyst ?? DEFAULT_SANDBOX_CONDITIONS.catalyst,
    lightMode: resolvedLightMode,
    wavelengthNm: resolvedWave,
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
  /** 实际参与该基元步骤但以溶剂形式存在未占画布节点的分子图（用于全局原子守恒校验） */
  implicitSolventGraphs?: ChemGraph[];
  newNodes: SandboxNodeBlueprint[];
  newEdges: SandboxEdgeBlueprint[];
}

function nodeSig(n: CanvasNode): string {
  const s = computeSummary(n.graph);
  return `${n.title} ${s.formula} ${n.spin_label || ''}`.toLowerCase();
}

function hasAny(sig: string, kws: string[]): boolean {
  return kws.some((k) => sig.includes(k));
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

function sumSideElementsAndCharge(
  graphs: ChemGraph[],
  coeffs: number[]
): { counts: Map<number, number>; netCharge: number } {
  const counts = new Map<number, number>();
  let netCharge = 0;
  graphs.forEach((g, idx) => {
    const c = coeffs[idx] ?? 1;
    for (const a of g.atoms) {
      counts.set(a.atomic_num, (counts.get(a.atomic_num) ?? 0) + c);
      if (a.implicit_h > 0) {
        counts.set(1, (counts.get(1) ?? 0) + a.implicit_h * c);
      }
      netCharge += a.formal_charge * c;
    }
  });
  return { counts, netCharge };
}

function checkEdgeConservation(
  rGraphs: ChemGraph[],
  pGraphs: ChemGraph[],
  rCoeffs: number[],
  pCoeffs: number[]
): { ok: boolean; reason: string } {
  const left = sumSideElementsAndCharge(rGraphs, rCoeffs);
  const right = sumSideElementsAndCharge(pGraphs, pCoeffs);
  const diffs: string[] = [];
  const allZ = new Set([...left.counts.keys(), ...right.counts.keys()]);
  for (const z of Array.from(allZ).sort((a, b) => a - b)) {
    const l = left.counts.get(z) ?? 0;
    const r = right.counts.get(z) ?? 0;
    if (l !== r) {
      const sym = elementByNum(z).symbol;
      diffs.push(`${sym}: 左${l}/右${r}`);
    }
  }
  if (left.netCharge !== right.netCharge) {
    diffs.push(`电荷: 左${left.netCharge}/右${right.netCharge}`);
  }
  return { ok: diffs.length === 0, reason: diffs.join(', ') };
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
    if (!check.ok && (!edge.reactantCoeffs || !edge.productCoeffs)) {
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
  if (/活泼金属|金属.*遇.*水|醇钠|醇钾|醇锂|剧烈/.test(text)) return 100;
  if (/强酸强碱中和|酸碱中和产气|碳酸.*分解|CO₂|CO2/.test(text)) return 95;
  if (/酰氯|环状酸酐|离子复分解沉淀|氧化还原自发置换|自发氧化还原/.test(text)) return 90;
  if (/硼氢化钠|氢化铝锂/.test(text)) return 82;
  if (/Brønsted|质子转移|酸碱/.test(text)) return 78;
  if (/双卤代|马氏亲电加成|亚胺|席夫碱|Sₙ2|烷基化/.test(text)) return 72;
  if (/Fischer|酯化/.test(text)) return 62;
  return 50;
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

  // 多相催化合成氨（Haber-Bosch）：N2 + 3 H2 ⇌ 2 NH3（Fe/Ru/Os 催化剂 + 可选 Al2O3/K2O/CaO 助催化剂，T >= 473 K）
  {
    const n2Node = selectedNodes.find((n) => computeSummary(n.graph).formula === 'N2');
    const h2Node = selectedNodes.find((n) => computeSummary(n.graph).formula === 'H2');
    const catMetalNodes = selectedNodes.filter((n) => {
      const f = computeSummary(n.graph).formula;
      return f === 'Fe' || f === 'Ru' || f === 'Os';
    });
    const hasHaberCat =
      catMetalNodes.length > 0 ||
      /fe|铁|ru|钌|os|haber|哈伯/i.test(cond.catalyst || inferredCat || '');
    if (n2Node && h2Node && hasHaberCat && cond.tempK >= 473) {
      const promoterNodes = selectedNodes.filter((n) => {
        const f = computeSummary(n.graph).formula;
        return f === 'Al2O3' || f === 'K2O' || f === 'CaO' || f === 'MgO';
      });
      const hasK2O = promoterNodes.some((n) => computeSummary(n.graph).formula === 'K2O');
      const hasAl2O3 = promoterNodes.some((n) => computeSummary(n.graph).formula === 'Al2O3');
      const allCatNodes = [...catMetalNodes, ...promoterNodes];
      const allCatIds = Array.from(new Set(allCatNodes.map((n) => n.id)));
      const pAtm = Math.max(0.01, cond.pressureBar ?? 1.0);
      // 标准热力学（N2 + 3 H2 ⇌ 2 NH3）：ΔH° = -92.4 kJ/mol, ΔS° = -198.8 J/(mol·K), Δn = -2
      const dgStd = -92.4 + 0.1988 * cond.tempK;
      const dgPress = -2 * 0.008314 * cond.tempK * Math.log(pAtm);
      const dgTotal = Math.round((dgStd + dgPress) * 10) / 10;
      const dgBarrier = hasK2O ? 72 : 84;
      const nh3Graph = analyzeGraphLocal(
        {
          id: 'haber-nh3',
          revision: 1,
          atoms: [
            {
              id: 1,
              atomic_num: 7,
              formal_charge: 0,
              lone_pairs: 1,
              radical_electrons: 0,
              implicit_h: 3,
              pos_2d: [260, 190],
              pos_3d: null,
            },
          ],
          bonds: [],
          overlays: {
            partial_charges: [0],
            charge_source: 'GasteigerL1',
            fukui_nucleophilic: null,
            fukui_electrophilic: null,
            hbd_atoms: [],
            hba_atoms: [],
            diagnostics: [],
          },
        },
        true
      ).graph;
      const hasLiAlH4 = selectedNodes.some((n) => {
        const f = computeSummary(n.graph).formula;
        return f === 'AlH4Li' || (f === 'AlLi' && /氢化铝锂|LiAlH4|LAH/i.test(n.title));
      });
      const promoterDesc =
        promoterNodes.length > 0
          ? `（含助催化剂 ${promoterNodes.map((n) => n.title).join(' + ')}：${hasAl2O3 ? 'Al₂O₃ 防烧结结构助剂' : ''}${hasAl2O3 && hasK2O ? '，' : ''}${hasK2O ? 'K₂O 供电子降低 N≡N 解离能垒' : ''}）`
          : '';
      const haberCandidate: SandboxDeductionResult = {
        matched: true,
        layer0ProductsComplete: true,
        stage2Resolved: true,
        funnelStage: 'Stage 2B',
        reactionClass: 'catalytic_hydrogenation',
        deltaGKjMol: dgTotal,
        deltaGDaggerKjMol: dgBarrier,
        halfLifeLabel: cond.tempK >= 573 ? '秒级（表面催化）' : '分钟级（表面催化）',
        kineticsSummary: `ΔG(${cond.tempK} K, ${pAtm} bar) ≈ ${dgTotal > 0 ? '+' : ''}${dgTotal} kJ/mol · ΔG‡ ≈ ${dgBarrier} kJ/mol（多相铁基催化）`,
        confidenceTier: 'high',
        catalystNodeIds: allCatIds,
        title: `哈伯-博施催化合成氨（N₂ + 3 H₂ ⇌ 2 NH₃）`,
        summary: `在 ${cond.tempK} K、${pAtm} bar 与铁基催化剂${promoterDesc}表面上，N₂ 发生解离化学吸附（决速步 ΔG‡ ≈ ${dgBarrier} kJ/mol），随后与吸附态 *H 逐步加氢生成 NH₃（N₂ + 3 H₂ ⇌ 2 NH₃，ΔG ≈ ${dgTotal > 0 ? '+' : ''}${dgTotal} kJ/mol）。加压（Δn = -2）显著推动平衡向合成氨方向移动。`,
        safetyWarning: hasLiAlH4
          ? '⚠ 检测到同锅含氢化铝锂（LiAlH₄）：LiAlH₄ 在 > 423 K（150 °C）即发生剧烈热分解（放 H₂），不可与高温高压哈伯法合成氨体系同锅共存，已将其标记为非催化旁观/失活组分。'
          : undefined,
        conditionsUsed: cond,
        mechanismName: 'Haber–Bosch 多相表面解离加氢机理',
        mechanismStages: [
          {
            kind: 'ts',
            shortLabel: 'TS₁ (N≡N 解离)',
            label: 'TS₁：N₂ 在 Fe/K₂O 表面解离化学吸附（决速步）',
            xi: 0.35,
            description: `K₂O 电子助剂向 Fe d 带供电子，反键 π* 反馈削弱 N≡N 三键，活化能垒降至 ΔG‡ ≈ ${dgBarrier} kJ/mol。`,
          },
          {
            kind: 'intermediate',
            shortLabel: 'Int (*NH / *NH₂)',
            label: '表面吸附中间体：*N + *H → *NH → *NH₂',
            xi: 0.65,
            description: 'H₂ 在 Fe 表面无垒解离为 *H，逐步迁移加氢形成表面 *NH 与 *NH₂ 中间体。',
          },
          {
            kind: 'ts',
            shortLabel: 'TS₂ (NH₃ 脱附)',
            label: 'TS₂：*NH₃ 表面脱附释放气相氨',
            xi: 0.88,
            description: '最终加氢生成 *NH₃ 并从铁表面脱附，催化剂活性位点再生进入下一循环。',
          },
        ],
        newNodes: [
          {
            tempKey: 'haber_nh3',
            title: '氨 (NH₃)',
            notes: `哈伯-博施法主产物（${cond.tempK} K, ${pAtm} bar, ΔG ≈ ${dgTotal > 0 ? '+' : ''}${dgTotal} kJ/mol）`,
            graph: nh3Graph,
            spinLabel: '主产物',
          },
        ],
        newEdges: [
          {
            reactantRefs: [`existing:${n2Node.id}`, `existing:${h2Node.id}`],
            productRefs: ['new:haber_nh3'],
            reactantCoeffs: [1, 3],
            productCoeffs: [2],
            reagentsText: `Fe${hasAl2O3 ? '/Al₂O₃' : ''}${hasK2O ? '/K₂O' : ''} · ${cond.tempK} K · ${pAtm} bar`,
            stepLabel: 'Haber-Bosch 合成氨',
            yieldPercent: pAtm >= 30 ? 32 : 12,
            arrowKind: 'equilibrium',
          },
        ],
      };
      const verifiedHaber = enforceGlobalConservationGate(selectedNodes, haberCandidate, {
        strictBlock: true,
      });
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
      { equiv: cond.equiv, lightMode: cond.lightMode, wavelengthNm: cond.wavelengthNm }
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

  // 优先让纯 Rust 通用多反应物图引擎评估完整反应物池（如 3 组分酸促外层氧化还原滴定、浓脱水酸+高价金属酸盐+还原剂高危组合），
  // 避免拆分成双分子对时丢失第 3 方酸碱助剂或同锅高危上下文。
  const multiRustCands = generateGenericGraphCandidates(
    selectedNodes.map((n) => n.graph),
    cond.tempK,
    cond.solvent
  );
  const bestMultiRust = multiRustCands.find(
    (c) =>
      c.productGraphs.length > 0 &&
      c.deltaGKjMol !== null &&
      c.deltaGKjMol < -5 &&
      c.kinetic !== 'kinetically_blocked' &&
      ((c.catalystIndices && c.catalystIndices.length > 0) ||
        c.kind === 'electron_transfer_redox' ||
        c.kind === 'acid_dehydration_redox')
  );
  if (bestMultiRust) {
    const [ri, rj] = bestMultiRust.reactantIndices;
    const rNodeA = selectedNodes[ri];
    const rNodeB = selectedNodes[rj];
    if (rNodeA && rNodeB) {
      const catNodeIds = (bestMultiRust.catalystIndices ?? [])
        .map((ci) => selectedNodes[ci]?.id)
        .filter((id): id is string => Boolean(id));
      // 催化型通道（如催化加氢、路易斯酸/混酸 SEAr）中的催化剂按非消耗 catalystNodeIds 保留；
      // 化学计量酸促氧化还原（如 K4[Fe(CN)6] + KMnO4 + 稀H2SO4）中酸作为反应物参与配平。
      const isTrueCatalystKind =
        bestMultiRust.kind === 'catalytic_hydrogenation' ||
        bestMultiRust.kind === 'sear_substitution';
      const participatingRefs = Array.from(
        new Set([
          `existing:${rNodeA.id}`,
          `existing:${rNodeB.id}`,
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
    const g = n.graph;
    const hasOrganomet = g.bonds.some((b) => {
      const a1 = g.atoms.find((a) => a.id === b.from);
      const a2 = g.atoms.find((a) => a.id === b.to);
      return (a1?.atomic_num === 6 && [3, 12].includes(a2?.atomic_num ?? 0)) || (a2?.atomic_num === 6 && [3, 12].includes(a1?.atomic_num ?? 0));
    });
    const hasMgHalide = g.bonds.some((b) => {
      const a1 = g.atoms.find((a) => a.id === b.from);
      const a2 = g.atoms.find((a) => a.id === b.to);
      return ([5, 13, 15, 33].includes(a1?.atomic_num ?? 0) && [9, 17, 35, 53].includes(a2?.atomic_num ?? 0)) ||
        ([5, 13, 15, 33].includes(a2?.atomic_num ?? 0) && [9, 17, 35, 53].includes(a1?.atomic_num ?? 0));
    });
    const hasNX = g.bonds.some((b) => {
      const a1 = g.atoms.find((a) => a.id === b.from);
      const a2 = g.atoms.find((a) => a.id === b.to);
      return (a1?.atomic_num === 7 && [17, 35].includes(a2?.atomic_num ?? 0)) || (a2?.atomic_num === 7 && [17, 35].includes(a1?.atomic_num ?? 0));
    });
    return hasOrganomet || hasMgHalide || hasNX;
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
  // 通用表面钝化动力学门控（General Surface Passivation Gate）：
  // 1) 块状单质 Si + 非氧化性 HF/HF(aq) 形成 Si–H 疏水钝化层（仅剥离天然 SiO₂），且提示 HF+DMSO 透皮剧毒叠加
  // 2) 常温冷浓 HNO₃ / 浓 H₂SO₄ 遇块状 Al / Fe 形成致密氧化钝化膜（T < 320 K）
  if (rawSelectedNodes.length === 2) {
    const f0 = computeSummary(rawSelectedNodes[0].graph).formula;
    const f1 = computeSummary(rawSelectedNodes[1].graph).formula;
    const t0 = rawSelectedNodes[0].title;
    const t1 = rawSelectedNodes[1].title;
    const isSi = f0 === 'Si' || f1 === 'Si' || (f0 === 'H4Si' && /^硅$/i.test(t0)) || (f1 === 'H4Si' && /^硅$/i.test(t1));
    const isHf = /^(FH|HF|FH3O|H3OF)$/.test(f0) || /^(FH|HF|FH3O|H3OF)$/.test(f1) || /氢氟酸/.test(t0 + t1);
    if (isSi && isHf && condNorm.tempK < 350) {
      const dmsoWarn = condNorm.solvent === 'dmso'
        ? '；⚠ 一级安全警告：HF + DMSO 透皮剧毒叠加！DMSO 极强促渗作用会成倍放大 HF 致低钙血症与深层组织坏死风险，必须双层丁基橡胶手套+通风橱+葡萄糖酸钙凝胶急救。'
        : '';
      return {
        matched: false,
        title: 'Si–H 表面钝化受阻（无强氧化剂下纯 HF 几乎不腐蚀单质硅）',
        summary: `常温（${condNorm.tempK.toFixed(1)} K）下纯 HF 仅能脱除硅表面天然 SiO₂ 氧化膜（SiO₂ + 6 HF → H₂SiF₆ + 2 H₂O）；裸露硅随即形成稳定疏水 Si–H 钝化层导致反应停滞（需外加 HNO₃/H₂O₂ 或阳极偏压才能持续刻蚀）${dmsoWarn}`,
        safetyWarning: dmsoWarn ? dmsoWarn.replace(/^；⚠\s*/, '') : '氢氟酸剧毒强腐蚀，严禁使用玻璃器皿，须备 2.5% 葡萄糖酸钙急救凝胶。',
        reactionClass: 'passivation_blocked',
        newNodes: [],
        newEdges: [],
        conditionsUsed: condNorm,
      };
    }
    const hasPassivMetal = (f0 === 'Al' || f0 === 'Fe' || f1 === 'Al' || f1 === 'Fe');
    const hasColdConcOxAcid =
      condNorm.tempK < 320 &&
      rawSelectedNodes.some((n) => {
        const nf = computeSummary(n.graph).formula;
        return (nf === 'HNO3' || nf === 'H2O4S') && /浓|conc|发烟/i.test(n.title);
      });
    if (hasPassivMetal && hasColdConcOxAcid) {
      return {
        matched: false,
        title: '致密氧化膜钝化（冷浓氧化性酸）',
        summary: `常温（${condNorm.tempK.toFixed(1)} K）下块状 Al / Fe 遇冷浓 HNO₃ 或冷浓 H₂SO₄ 迅速形成致密氧化钝化膜，反应停止（加热或稀释后方可剧烈溶解并放出 NO₂ / NO / SO₂）。`,
        reactionClass: 'passivation_blocked',
        newNodes: [],
        newEdges: [],
        conditionsUsed: condNorm,
      };
    }
  }
  const mixPrep = preprocessMixtureNodes(rawSelectedNodes, condNorm);
  const effectiveCond: SandboxReactionConditions = {
    ...condNorm,
    solvent: mixPrep.effectiveSolvent,
  };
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
  let gated = enforceGlobalConservationGate(
    selectedNodes,
    deduceUniverseSandboxReactionInner(selectedNodes, effectiveCond)
  );
  // 若常规路径未命中、或被守恒门控拦截、或三组分仅触发了局部双分子副反应、或碳酸盐/亚硫酸盐+强酸仅停留在单步酸式盐阶段，则尝试通用无机/有机通则并再次过守恒门控
  const isPartialMultiMatch =
    gated.matched &&
    selectedNodes.length >= 3 &&
    (gated.newEdges[0]?.reactantRefs?.length ?? 0) < selectedNodes.length;
  const shouldTryGeneral =
    !gated.matched ||
    isPartialMultiMatch ||
    (selectedNodes.length === 2 &&
      rawConditions?.solvent === 'protic_alcohol' &&
      (rawConditions?.tempK ?? 298.15) >= 330 &&
      selectedNodes.some((n) => {
        const f = computeSummary(n.graph).formula;
        return f === 'HNaO' || f === 'HKO';
      })) ||
    (selectedNodes.length === 2 &&
      gated.title.includes('酸碱质子转移成盐') &&
      selectedNodes.some((n) => {
        const f = computeSummary(n.graph).formula;
        return f === 'CCaO3' || f === 'Na2O3S' || f === 'CNa2O3' || f === 'CK2O3' || f === 'Na2S' || f === 'K2S';
      })) ||
    (selectedNodes.length === 2 &&
      (!rawConditions?.solvent || rawConditions.solvent === 'water' || rawConditions.solvent === 'neat') &&
      selectedNodes.some((n) => computeSummary(n.graph).formula === 'C6H6O') &&
      selectedNodes.some((n) => computeSummary(n.graph).formula === 'Br2')) ||
    (selectedNodes.length === 2 &&
      selectedNodes.some((n) => computeSummary(n.graph).formula === 'Fe') &&
      selectedNodes.some((n) => computeSummary(n.graph).formula === 'Cl2')) ||
    (selectedNodes.length === 2 &&
      (/主族亲核取代|质子转移（|酸碱质子转移成盐/.test(gated.title) ||
        (/沉淀/.test(gated.title) && selectedNodes.some((n) => /^(Al2O3|AlH3O3|OZn|H2O2Zn)$/.test(computeSummary(n.graph).formula)))) &&
      selectedNodes.some((n) =>
        /^(AlCl3|Cl3Fe|FeCl3|Na2O3Si|ClKO3|ClNaO3|Al2O3|AlH3O3|OZn|H2O2Zn|FeH2O2|CNa2O3|CK2O3|CHNaO3|CHKO3)$/.test(computeSummary(n.graph).formula)
      ));
  if (shouldTryGeneral && selectedNodes.length >= 2) {
    const generalRes = deduceGeneralInorganicAndOrganicRules(selectedNodes, effectiveCond);
    if (generalRes) {
      const checked = enforceGlobalConservationGate(selectedNodes, generalRes);
      if (
        checked.matched &&
        (!isPartialMultiMatch ||
          (checked.newEdges[0]?.reactantRefs?.length ?? 0) > (gated.newEdges[0]?.reactantRefs?.length ?? 0))
      ) {
        gated = checked;
      }
    }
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
    const GAS_FORMULAS = new Set([
      'H2', 'N2', 'O2', 'F2', 'Cl2', 'CO', 'CO2', 'CH4', 'NH3', 'HCl', 'ClH',
      'HBr', 'BrH', 'H2S', 'O2S', 'SO2', 'NO', 'NO2', 'HN3', 'N3H', 'C2H2', 'C2H4',
    ]);
    const gasIn = selectedNodes.filter((n) => GAS_FORMULAS.has(computeSummary(n.graph).formula)).length;
    const gasOut = gated.newNodes.filter((n) => GAS_FORMULAS.has(computeSummary(n.graph).formula)).length;
    const deltaNuG = gasOut - gasIn;
    if (deltaNuG !== 0) {
      const pCorr = 0.0083144626 * Math.max(0, tUsed) * deltaNuG * Math.log(Math.max(SANDBOX_PRESSURE_BAR_MIN, pUsed));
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

  if (selectedNodes.length < 2) {
    if (selectedNodes.length === 1) {
      // 1) 单组分热分解 / 自发分解（如 KClO₃ 加热分解、H₂O₂ 分解、NH₄HCO₃ 分解等）
      const thermal = deduceSingleReactantThermalDecomposition(selectedNodes[0], cond);
      if (thermal) return thermal;
      // 2) 单组分 × 溶剂副反应预检（如 Tf₂O 在 DMSO/DMF/H₂O 中剧烈成盐或水解、NaH 在水/醇中淬灭）
      const singleSolventConflict = inspectSolventReagentConflicts(
        selectedNodes,
        cond.solvent,
        cond.tempK
      );
      if (singleSolventConflict && singleSolventConflict.severity === 'fatal') {
        const notesBlock =
          singleSolventConflict.safetyNotes.length > 0
            ? ` ${singleSolventConflict.safetyNotes.join(' ')}`
            : '';
        return {
          matched: false,
          title: singleSolventConflict.title,
          summary: `${singleSolventConflict.mechanism}${notesBlock} 建议改用「${singleSolventConflict.recommendedSolventLabel}」后重新推演。`,
          safetyWarning: singleSolventConflict.shortReason,
          confidenceTier: 'out_of_domain',
          curvedArrowSuggestions: [],
          solventConflict: singleSolventConflict,
          recommendedSolvent: {
            solvent: singleSolventConflict.recommendedSolvent,
            label: singleSolventConflict.recommendedSolventLabel,
            reason: singleSolventConflict.shortReason,
            avoidSolvents: [cond.solvent],
          },
          conditionsUsed: cond,
          stage1Blocked: true,
          funnelStage: 'Stage 1',
          newNodes: [],
          newEdges: [],
        };
      }
      return {
        matched: false,
        title: '单组分当前条件稳定（未发生分解或溶剂反应）',
        summary: `「${selectedNodes[0].title}」在 ${cond.tempK} K · ${cond.solvent} 下未触发单组分热分解或致命溶剂副反应；可提高温度测试热分解，或按住 Shift 选中 2 种及以上物质推演混合反应。`,
        confidenceTier: 'out_of_domain',
        curvedArrowSuggestions: [],
        conditionsUsed: cond,
        stage1Blocked: true,
        funnelStage: 'Stage 1',
        newNodes: [],
        newEdges: [],
      };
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
  const sigs = selectedNodes.map((n) => ({
    node: n,
    sig: nodeSig(n),
    formula: computeSummary(n.graph).formula,
  }));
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
    ...sigs.map((x) => x.formula),
    solventCompatTag,
  ]
    .filter(Boolean)
    .join(' + ');
  const conflicts = checkReagentCompatibility(compatInput);

  const findBy = (kws: string[]) => sigs.find((x) => hasAny(x.sig, kws))?.node ?? null;
  const findByFormula = (formulas: string[]) =>
    sigs.find((x) => formulas.includes(x.formula))?.node ?? null;

  // 辅助拓扑校验：是否存在真实 C=C 双键（避免被名称含“烯”但非目标烯烃的分子误触发）
  const hasCCDoubleBond = (g: ChemGraph): boolean => {
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    return g.bonds.some(
      (b) => b.order === 2 && amap.get(b.from)?.atomic_num === 6 && amap.get(b.to)?.atomic_num === 6
    );
  };

  // 辅助拓扑校验：按酸性排序返回所有活泼羟基氧 (-COOH > 酚 Ar-OH > 醇 R-OH)
  type AcidicOhSite = { atomId: number; kind: 'carboxylic' | 'phenolic' | 'alcohol'; rank: number };
  const findAllAcidicOhSites = (g: ChemGraph): AcidicOhSite[] => {
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const adj = new Map<number, Array<{ to: number; order: number }>>();
    for (const a of g.atoms) adj.set(a.id, []);
    for (const b of g.bonds) {
      adj.get(b.from)?.push({ to: b.to, order: b.order });
      adj.get(b.to)?.push({ to: b.from, order: b.order });
    }
    const sites: AcidicOhSite[] = [];
    for (const a of g.atoms) {
      if (a.atomic_num !== 8 || a.formal_charge !== 0) continue;
      const nbs = adj.get(a.id) ?? [];
      const hasExplicitH = nbs.some((e) => amap.get(e.to)?.atomic_num === 1);
      const hasH = (a.implicit_h || 0) >= 1 || hasExplicitH;
      if (!hasH) continue;
      const cEdge = nbs.find((e) => e.order === 1 && amap.get(e.to)?.atomic_num === 6);
      if (!cEdge) continue;
      const cNbs = adj.get(cEdge.to) ?? [];
      const isCarboxylic = cNbs.some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
      const isPhenolic = !isCarboxylic && cNbs.some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 6);
      const kind = isCarboxylic ? 'carboxylic' : isPhenolic ? 'phenolic' : 'alcohol';
      const rank = isCarboxylic ? 3 : isPhenolic ? 2 : 1;
      sites.push({ atomId: a.id, kind, rank });
    }
    return sites.sort((a, b) => b.rank - a.rank);
  };

  // 辅助拓扑校验：检测芳环或 sp2 碳上的可还原脱卤位点 (Ar-Cl / Ar-Br / Ar-I)
  type ArylHalideSite = { cId: number; xId: number; xZ: number; bondId: number; sym: string };
  const findArylHalideSites = (g: ChemGraph): ArylHalideSite[] => {
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const adj = new Map<number, Array<{ to: number; order: number; bondId: number }>>();
    for (const a of g.atoms) adj.set(a.id, []);
    for (const b of g.bonds) {
      adj.get(b.from)?.push({ to: b.to, order: b.order, bondId: b.id });
      adj.get(b.to)?.push({ to: b.from, order: b.order, bondId: b.id });
    }
    const halos: ArylHalideSite[] = [];
    for (const b of g.bonds) {
      if (b.order !== 1) continue;
      const a1 = amap.get(b.from);
      const a2 = amap.get(b.to);
      if (!a1 || !a2) continue;
      const pair =
        a1.atomic_num === 6 && (a2.atomic_num === 17 || a2.atomic_num === 35 || a2.atomic_num === 53)
          ? { c: a1, x: a2 }
          : a2.atomic_num === 6 && (a1.atomic_num === 17 || a1.atomic_num === 35 || a1.atomic_num === 53)
            ? { c: a2, x: a1 }
            : null;
      if (!pair) continue;
      const cNbs = adj.get(pair.c.id) ?? [];
      const isSp2Carbon = cNbs.some((e) => e.order >= 2 && amap.get(e.to)?.atomic_num === 6);
      if (!isSp2Carbon) continue;
      const sym = pair.x.atomic_num === 17 ? 'Cl' : pair.x.atomic_num === 35 ? 'Br' : 'I';
      halos.push({ cId: pair.c.id, xId: pair.x.id, xZ: pair.x.atomic_num, bondId: b.id, sym });
    }
    return halos;
  };

  // 原位去质子化指定的一组 -OH 位点并在旁配对金属阳离子 M+
  const deprotonateOhSites = (baseGraph: ChemGraph, targetIds: number[], metalZ: number, suffix: string): ChemGraph => {
    const saltGraph: ChemGraph = JSON.parse(JSON.stringify(baseGraph)) as ChemGraph;
    saltGraph.id = `sb-salt-${suffix}-${Date.now()}`;
    saltGraph.revision += 1;
    let nextAtomId = Math.max(0, ...saltGraph.atoms.map((a) => a.id)) + 1;
    for (let idx = 0; idx < targetIds.length; idx++) {
      const targetO = saltGraph.atoms.find((a) => a.id === targetIds[idx]);
      if (!targetO) continue;
      if ((targetO.implicit_h || 0) > 0) {
        targetO.implicit_h -= 1;
      } else {
        const hBondIdx = saltGraph.bonds.findIndex((b) => {
          const otherId = b.from === targetO.id ? b.to : b.to === targetO.id ? b.from : null;
          return otherId !== null && saltGraph.atoms.find((a) => a.id === otherId)?.atomic_num === 1;
        });
        if (hBondIdx >= 0) {
          const hb = saltGraph.bonds[hBondIdx];
          const hId = hb.from === targetO.id ? hb.to : hb.from;
          saltGraph.bonds.splice(hBondIdx, 1);
          saltGraph.atoms = saltGraph.atoms.filter((a) => a.id !== hId);
        }
      }
      targetO.formal_charge = -1;
      targetO.lone_pairs = 3;
      const dx = idx % 2 === 0 ? -48 : 48;
      const dy = idx % 2 === 0 ? 0 : -24;
      saltGraph.atoms.push({
        id: nextAtomId++,
        atomic_num: metalZ,
        formal_charge: 1,
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: 0,
        pos_2d: [targetO.pos_2d[0] + dx, targetO.pos_2d[1] + dy],
        pos_3d: null,
      });
    }
    return analyzeGraphLocal(saltGraph, false).graph;
  };

  // 原位执行一次芳环单电子还原脱卤 (Ar-X -> Ar-H)
  const dehalogenateFirstSite = (baseGraph: ChemGraph, site: ArylHalideSite): ChemGraph => {
    const g: ChemGraph = JSON.parse(JSON.stringify(baseGraph)) as ChemGraph;
    g.id = `sb-dehalo-${Date.now()}`;
    g.revision += 1;
    g.bonds = g.bonds.filter((b) => b.id !== site.bondId);
    g.atoms = g.atoms.filter((a) => a.id !== site.xId);
    const cAtom = g.atoms.find((a) => a.id === site.cId);
    if (cAtom) {
      cAtom.implicit_h = (cAtom.implicit_h || 0) + 1;
    }
    return analyzeGraphLocal(g, false).graph;
  };

  // 0. 通用路易斯酸碱配位引擎：高给体位点 × 缺电子主族路易斯酸中心，
  // 不按分子式/名称硬编码具体反应；按电子结构描述符打分生成 Dative 键加合物。
  {
    const profiles = selectedNodes.map((node) => profileSpeciesLocal(node));
    type PairChoice = {
      donorNode: CanvasNode;
      acceptorNode: CanvasNode;
      donorSite: (typeof profiles)[number]['donorSites'][number];
      acceptorSite: (typeof profiles)[number]['acceptorSites'][number];
      score: number;
    };
    let bestPair: PairChoice | null = null;
    const pairCount = selectedNodes.length === 2 ? selectedNodes.length : 0;
    for (let i = 0; i < pairCount; i++) {
      for (let j = 0; j < pairCount; j++) {
        if (i === j) continue;
        const donorNode = selectedNodes[i];
        const acceptorNode = selectedNodes[j];
        const donorProfile = profiles[i];
        const acceptorProfile = profiles[j];
        if (donorProfile.donorSites.length === 0) continue;
        // 仅限中性给体 + 中性缺电子路易斯酸：排除离子盐/氰化物/叠氮/强酸等已有专属酸碱或氧化还原路径的体系
        if (
          donorProfile.isIonicSalt || donorProfile.isCyanideOrSulfide || donorProfile.isAzide || donorProfile.isStrongAcid ||
          acceptorProfile.isIonicSalt || acceptorProfile.isStrongAcid || acceptorProfile.containsProticOrWater ||
          acceptorProfile.isOrganicSubstrate || acceptorProfile.waterSensitiveHalide ||
          acceptorProfile.isAcylHalide || acceptorProfile.isAnhydride
        ) {
          continue;
        }
        const donorNetCharge = donorNode.graph.atoms.reduce((sum, a) => sum + (a.formal_charge || 0), 0);
        const acceptorNetCharge = acceptorNode.graph.atoms.reduce((sum, a) => sum + (a.formal_charge || 0), 0);
        if (donorNetCharge !== 0 || acceptorNetCharge !== 0) continue;
        // 受体不得含质子/氢（H2SO4、HCl 等质子酸不走配位加合；BF3/AlCl3/AsF5/SO3 等无 H 路易斯酸才进入）
        if (acceptorNode.graph.atoms.some((a) => a.atomic_num === 1 || (a.implicit_h ?? 0) > 0)) continue;
        const acceptorCandidates = acceptorProfile.acceptorSites.filter((site) => site.role === 'lewis_acid_center');
        if (acceptorCandidates.length === 0) continue;
        for (const donorSite of donorProfile.donorSites) {
          if (donorSite.score < 0.75) continue;
          if ((donorNode.graph.atoms.find((a) => a.id === donorSite.atomId)?.formal_charge ?? 0) !== 0) continue;
          for (const acceptorSite of acceptorCandidates) {
            if (acceptorSite.score < 0.80) continue;
            const score = donorSite.score * acceptorSite.score;
            if (!bestPair || score > bestPair.score) {
              bestPair = {
                donorNode: selectedNodes[i],
                acceptorNode: selectedNodes[j],
                donorSite,
                acceptorSite,
                score,
              };
            }
          }
        }
      }
    }
    if (bestPair) {
      try {
        const acceptorGraph = cloneGraph(bestPair.acceptorNode.graph);
        const donorGraph = cloneGraph(bestPair.donorNode.graph);
        const acceptorAtom = acceptorGraph.atoms.find((a) => a.id === bestPair!.acceptorSite.atomId);
        const donorAtomSource = donorGraph.atoms.find((a) => a.id === bestPair!.donorSite.atomId);
        if (acceptorAtom && donorAtomSource) {
          const donorImplicitH = donorAtomSource.implicit_h ?? 0;
          const acceptorImplicitH = acceptorAtom.implicit_h ?? 0;
          const donorChargeWasZero = (donorAtomSource.formal_charge ?? 0) === 0;
          const acceptorChargeWasZero = (acceptorAtom.formal_charge ?? 0) === 0;
          let nextId = Math.max(0, ...acceptorGraph.atoms.map((a) => a.id), ...acceptorGraph.bonds.map((b) => b.id)) + 1;
          const idMap = new Map<number, number>();
          // 把给体靠近受体空轨道中心（保持合理键长 ~1.6 倍平均键长）
          const dist = 72;
          const donorCenter = donorAtomSource.pos_2d;
          const acceptorCenter = acceptorAtom.pos_2d;
          const dx = acceptorCenter[0] + dist - donorCenter[0];
          const dy = acceptorCenter[1] - donorCenter[1];
          for (const atom of donorGraph.atoms) {
            const nid = nextId++;
            idMap.set(atom.id, nid);
            acceptorGraph.atoms.push({
              ...atom,
              id: nid,
              pos_2d: [atom.pos_2d[0] + dx, atom.pos_2d[1] + dy],
              pos_3d: null,
            });
          }
          for (const bond of donorGraph.bonds) {
            acceptorGraph.bonds.push({
              ...bond,
              id: nextId++,
              from: idMap.get(bond.from)!,
              to: idMap.get(bond.to)!,
            });
          }
          const donorAtom = acceptorGraph.atoms.find((a) => a.id === idMap.get(donorAtomSource.id))!;
          if (donorChargeWasZero && acceptorChargeWasZero) {
            donorAtom.formal_charge = 1;
            acceptorAtom.formal_charge = -1;
          }
          acceptorGraph.bonds.push({
            id: nextId++,
            from: donorAtom.id,
            to: acceptorAtom.id,
            order: 1,
            stereo: 'None',
            bond_style: 'Dative',
          });
          const analyzed = analyzeGraphLocal(acceptorGraph, true).graph;
          const analyzedAcceptor = analyzed.atoms.find((a) => a.id === acceptorAtom.id);
          const analyzedDonor = analyzed.atoms.find((a) => a.id === donorAtom.id);
          if (analyzedAcceptor) {
            analyzedAcceptor.implicit_h = acceptorImplicitH;
            if (acceptorImplicitH === 0) analyzedAcceptor.explicit_zero_h = true;
          }
          if (analyzedDonor) {
            analyzedDonor.implicit_h = donorImplicitH;
            if (donorImplicitH === 0) analyzedDonor.explicit_zero_h = true;
          }
          const formula = computeSummary(analyzed).formula;
          // 机理图谱按关键词组成匹配（数据驱动，不是反应对硬编码）：关键词若表示与给体/受体相同的元素组成则绑定 atlasId
          const ELEMENT_SYMBOLS = new Set('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' '));
          const compositionVariantsOfToken = (token: string): Array<Map<string, number>> => {
            const t = token.trim().replace(/[₀-₉]/g, (d) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(d)));
            if (!t || !/^[A-Za-z0-9]+$/.test(t)) return [];
            const out: Array<Map<string, number>> = [];
            const walk = (pos: number, counts: Map<string, number>) => {
              if (pos >= t.length) {
                out.push(new Map(counts));
                return;
              }
              for (const len of [2, 1]) {
                if (pos + len > t.length) continue;
                const raw = t.slice(pos, pos + len);
                if (!/^[A-Za-z]+$/.test(raw)) continue;
                const sym = raw[0].toUpperCase() + raw.slice(1).toLowerCase();
                if (!ELEMENT_SYMBOLS.has(sym)) continue;
                let p = pos + len;
                let digits = '';
                while (p < t.length && /\d/.test(t[p])) {
                  digits += t[p];
                  p += 1;
                }
                const n = digits ? Number(digits) : 1;
                if (!Number.isFinite(n) || n <= 0) continue;
                counts.set(sym, (counts.get(sym) ?? 0) + n);
                walk(p, counts);
                const prev = (counts.get(sym) ?? 0) - n;
                if (prev <= 0) counts.delete(sym);
                else counts.set(sym, prev);
              }
            };
            walk(0, new Map());
            return out;
          };
          const graphComposition = (g: ChemGraph): Map<string, number> => {
            const counts = new Map<string, number>();
            for (const atom of g.atoms) {
              const sym = atom.atomic_num === 1 ? 'H' : atom.atomic_num === 6 ? 'C' : atom.atomic_num === 7 ? 'N' : atom.atomic_num === 8 ? 'O' : atom.atomic_num === 9 ? 'F' : atom.atomic_num === 5 ? 'B' : atom.atomic_num === 15 ? 'P' : atom.atomic_num === 16 ? 'S' : atom.atomic_num === 17 ? 'Cl' : atom.atomic_num === 35 ? 'Br' : atom.atomic_num === 53 ? 'I' : atom.atomic_num === 33 ? 'As' : atom.atomic_num === 13 ? 'Al' : atom.atomic_num === 14 ? 'Si' : atom.atomic_num === 51 ? 'Sb' : atom.atomic_num === 31 ? 'Ga' : '';
              if (!sym) continue;
              const hCount = (atom.implicit_h ?? 0) + (atom.atomic_num === 1 ? 1 : 0);
              if (hCount > 0) counts.set('H', (counts.get('H') ?? 0) + hCount);
              if (atom.atomic_num !== 1) counts.set(sym, (counts.get(sym) ?? 0) + 1);
            }
            return counts;
          };
          const sameComposition = (a: Map<string, number>, b: Map<string, number>): boolean => {
            if (a.size !== b.size) return false;
            for (const [k, v] of a) if ((b.get(k) ?? 0) !== v) return false;
            return true;
          };
          const donorComposition = graphComposition(bestPair.donorNode.graph);
          const acceptorComposition = graphComposition(bestPair.acceptorNode.graph);
          const atlasMatch = MECHANISM_VISUAL_ATLAS.find((entry) => {
            const kws = entry.keywords ?? [];
            const parsed = kws.flatMap(compositionVariantsOfToken);
            return parsed.some((c) => sameComposition(c, donorComposition)) && parsed.some((c) => sameComposition(c, acceptorComposition));
          });
          analyzed.id = `sb-lewis-adduct-${Date.now()}`;
          const donorTitle = bestPair.donorNode.title;
          const acceptorTitle = bestPair.acceptorNode.title;
          return {
            matched: true,
            ...(atlasMatch ? { atlasId: atlasMatch.id } : {}),
            title: `路易斯酸碱配位加合（${donorTitle} + ${acceptorTitle}）`,
            summary: `${donorTitle} 的给体位点（${bestPair.donorSite.rationale}）向 ${acceptorTitle} 的缺电子中心（${bestPair.acceptorSite.rationale}）提供孤对电子，形成 O/N/S→E Dative 配位键加合物；按电子与原子守恒生成 1:1 加合产物。`,
            confidenceTier: 'high',
            newNodes: [
              {
                tempKey: 'prod_adduct',
                title: formula,
                spinLabel: '路易斯酸碱配位加合物',
                notes: `由通用给体-受体配位引擎生成：给体 ${donorTitle} / 受体 ${acceptorTitle}；${bestPair.donorSite.rationale}；${bestPair.acceptorSite.rationale}`,
                graph: analyzed,
              },
            ],
            newEdges: [
              {
                reactantRefs: [`existing:${bestPair.donorNode.id}`, `existing:${bestPair.acceptorNode.id}`],
                productRefs: ['new:prod_adduct'],
                reactantCoeffs: [1, 1],
                productCoeffs: [1],
                reagentsText: '路易斯酸碱配位（孤对电子 → 空轨道/缺电子中心）',
                stepLabel: '路易斯酸碱配位加合',
                yieldPercent: 96,
                arrowKind: 'forward',
              },
            ],
          };
        }
      } catch {
        // 配位引擎失败时继续走后续通用图重写/知识库路径
      }
    }
  }

  // 1. 氯仿 + 强碱 HO- -> [Cl3C-] -> :CCl2 + Cl- + H2O（严格按分子式校验）
  const chcl3 = findByFormula(['CHCl3']);
  const oh = findByFormula(['HO', 'HNaO', 'HKO', 'HLiO']);
  // 10b. Reimer–Tiemann 反应精确条件分支（苯酚 + 氯仿 CHCl₃）
  const phenolNode = findByFormula(['C6H6O']);
  const chloroformNode = findByFormula(['CHCl3']);
  if (phenolNode && chloroformNode) {
    const strongBaseNode =
      oh ||
      findByFormula(['HNaO', 'HKO', 'NaOH', 'KOH']) ||
      sigs.find((x) => /naoh|koh|氢氧化钠|氢氧化钾/i.test(x.sig))?.node;

    if (!strongBaseNode) {
      if (selectedNodes.length === 2) {
        return {
          matched: false,
          title: '无自发反应：苯酚与氯仿仅互溶（缺少强碱）',
          summary:
            '苯酚与氯仿（CHCl₃）直接混合不发生 Sₙ2 取代（CHCl₃ 多氯位阻大且不走 Sₙ2），氯仿仅作有机溶剂溶解苯酚。若需触发经典的 Reimer–Tiemann 反应生成水杨醛，请加入强碱（如 HO⁻ / NaOH / KOH）并在水相加热至 65–70 °C，先使 CHCl₃ 经 α-消除生成二氯卡宾 (:CCl₂)。',
          conditionsUsed: cond,
          newNodes: [],
          newEdges: [],
        };
      }
      // 若同锅还有其他第 3+ 种活性试剂（如酰氯/酸酐），让氯仿作为惰性溶剂交由下方多组分调度器处理
    } else {

    // 有强碱存在 -> 真实 Reimer–Tiemann 反应生成水杨醛 (2-羟基苯甲醛, C7H6O2) + Cl⁻ + H₂O
    const salicylaldehyde = buildPresetGraph(
      'sb-salicylaldehyde',
      [
        { id: 1, z: 6, x: 260, y: 140, implicit_h: 0 },
        { id: 2, z: 6, x: 300, y: 163, implicit_h: 0 },
        { id: 3, z: 6, x: 300, y: 209, implicit_h: 1 },
        { id: 4, z: 6, x: 260, y: 232, implicit_h: 1 },
        { id: 5, z: 6, x: 220, y: 209, implicit_h: 1 },
        { id: 6, z: 6, x: 220, y: 163, implicit_h: 1 },
        { id: 7, z: 8, x: 260, y: 94, implicit_h: 1, lone_pairs: 2 },
        { id: 8, z: 6, x: 340, y: 140, implicit_h: 1 },
        { id: 9, z: 8, x: 340, y: 94, implicit_h: 0, lone_pairs: 2 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 },
        { id: 6, from: 6, to: 1, order: 1 },
        { id: 7, from: 1, to: 7, order: 1 },
        { id: 8, from: 2, to: 8, order: 1 },
        { id: 9, from: 8, to: 9, order: 2 },
      ],
      true
    );
    const clIon = buildPresetGraph('sb-rt-cl', [{ id: 1, z: 17, x: 260, y: 190, formal_charge: -1, lone_pairs: 4 }], [], true);
    const h2oP = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'inorg_h2o')!;
    return {
      matched: true,
      title: 'Reimer–Tiemann 邻位甲酰化反应（苯酚 + CHCl₃ + 强碱 → 水杨醛）',
      summary:
        '强碱先使 CHCl₃ 经 α-消除生成亲电单线态二氯卡宾 (:CCl₂)，随后进攻酚氧负离子的邻位并经水相水解、酸化得主产物水杨醛（2-羟基苯甲醛）。',
      conditionsUsed: cond,
      competingPathways: [
        {
          label: '对位甲酰化副产物（对羟基苯甲醛）',
          severity: 'info',
          estimatedShare: '10–15%',
          mechanism: '二氯卡宾 (:CCl₂) 进攻酚氧负离子对位碳',
          sideProducts: '4-羟基苯甲醛 (C₇H₆O₂)',
        },
      ],
      newNodes: [
        {
          tempKey: 'prod_salicylaldehyde',
          title: '水杨醛 (2-羟基苯甲醛, C7H6O2)',
          notes: 'Reimer–Tiemann 主产物（分子内氢键稳定邻位）',
          graph: salicylaldehyde,
        },
        {
          tempKey: 'prod_rt_cl',
          title: '氯离子 (Cl⁻ / NaCl)',
          notes: '三当量 Cl⁻ 离去副产物',
          graph: clIon,
        },
        {
          tempKey: 'prod_rt_h2o',
          title: '水 (H₂O)',
          notes: '酸碱中和及水解副产物',
          graph: buildPresetGraph('sb-rt-h2o', h2oP.atoms, h2oP.bonds, true),
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${phenolNode.id}`, `existing:${chloroformNode.id}`, `existing:${strongBaseNode.id}`],
          productRefs: ['new:prod_salicylaldehyde', 'new:prod_rt_cl', 'new:prod_rt_h2o'],
          reagentsText: '1) 强碱水溶液, 65–70 °C (:CCl₂); 2) H₃O⁺',
          stepLabel: 'Reimer–Tiemann 反应',
          yieldPercent: 62,
          arrowKind: 'forward',
        },
      ],
    };
    }
  }

  // 通用多组分（N >= 3）反应调度器（置于原生三组分名反应如 Reimer–Tiemann 之后）：
  // 自动识别催化物种、遍历 C(N,2) 反应对按化学活性排序、
  // 支持副产物（如 HCl/HBr）被同锅缚酸碱二次中和（3 反应物串联），并显式标注未反应的杂质/旁观物或催化剂。
  if (selectedNodes.length >= 3) {
    return deduceMultiReactantMixture(selectedNodes, cond);
  }

  if (chcl3 && oh) {
    const interGraph = buildPresetGraph(
      'sb-cl3c',
      [
        { id: 1, z: 6, x: 260, y: 190, formal_charge: -1, implicit_h: 0, lone_pairs: 1 },
        { id: 2, z: 17, x: 260, y: 122, implicit_h: 0, lone_pairs: 3 },
        { id: 3, z: 17, x: 202, y: 224, implicit_h: 0, lone_pairs: 3 },
        { id: 4, z: 17, x: 318, y: 224, implicit_h: 0, lone_pairs: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 1, to: 4, order: 1 },
      ],
      true
    );
    const ccl2Preset = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'carbene_ccl2')!;
    const h2oPreset = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'inorg_h2o')!;
    const clIonGraph = buildPresetGraph(
      'sb-ccl2-cl',
      [{ id: 1, z: 17, x: 260, y: 190, formal_charge: -1, implicit_h: 0, lone_pairs: 4 }],
      [],
      true
    );
    return {
      matched: true,
      title: '氯仿 α-消除生成单线态二氯卡宾 (:CCl₂)',
      summary: 'CHCl₃ + HO⁻ 先经质子转移生成 [Cl₃C⁻] 碳负离子中间体并释放 H₂O，随后发生 α-消除离去 Cl⁻ 得到单线态二氯卡宾 :CCl₂。',
      atlasId: 'carbene_ccl2_generation',
      newNodes: [
        {
          tempKey: 'inter_cl3c',
          title: '[三氯甲基负离子 Cl₃C⁻]',
          kind: 'intermediate',
          spinLabel: '碳负离子中间体',
          notes: 'HO⁻ 夺取 CHCl₃ 酸性 α-H 生成的活性中间体',
          graph: interGraph,
        },
        {
          tempKey: 'prod_h2o',
          title: '水 (H₂O)',
          notes: '质子转移伴生副产物',
          graph: buildPresetGraph('sb-h2o', h2oPreset.atoms, h2oPreset.bonds, true),
        },
        {
          tempKey: 'prod_ccl2',
          title: '单线态二氯卡宾 (:CCl₂)',
          spinLabel: '单线态 ↑↓',
          notes: 'α-消除产物：可继续与烯烃发生协同环丙烷化',
          graph: buildPresetGraph('sb-ccl2', ccl2Preset.atoms, ccl2Preset.bonds, true),
        },
        {
          tempKey: 'prod_cl',
          title: '氯离子 (Cl⁻)',
          notes: 'α-消除离去基副产物',
          graph: clIonGraph,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${chcl3.id}`, `existing:${oh.id}`],
          productRefs: ['new:inter_cl3c', 'new:prod_h2o'],
          reactantCoeffs: [1, 1],
          productCoeffs: [1, 1],
          reagentsText: '质子转移 (H₂O 离去)',
          stepLabel: '质子转移',
          yieldPercent: 95,
          arrowKind: 'equilibrium',
          atlasId: 'carbene_ccl2_generation',
        },
        {
          reactantRefs: ['new:inter_cl3c'],
          productRefs: ['new:prod_ccl2', 'new:prod_cl'],
          reactantCoeffs: [1],
          productCoeffs: [1, 1],
          reagentsText: 'α-消除 (−Cl⁻)',
          stepLabel: 'α-消除生成卡宾',
          yieldPercent: 90,
          arrowKind: 'forward',
          atlasId: 'carbene_ccl2_generation',
        },
      ],
    };
  }

  // 2. 单线态 :CCl2 + 烯烃 -> 顺式协同环丙烷化
  const ccl2 = findByFormula(['CCl2']);
  const alkene = sigs.find((x) => x.formula !== 'CCl2' && x.formula !== 'CH2' && hasCCDoubleBond(x.node.graph) && (hasAny(x.sig, ['丁烯', 'butene', '烯', 'c4h8', 'c6h10']) || x.node.graph.atoms.length <= 10))?.node ?? null;
  if (ccl2 && alkene) {
    const prod = buildPresetGraph(
      'sb-cis-ccl2-cyc',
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
    );
    return {
      matched: true,
      title: '单线态 :CCl₂ 协同环丙烷化（顺式立体保持）',
      summary: '烯烃 π 键向卡宾空 2p 轨道给电子、卡宾孤对反馈给 π*，一步协同生成顺式二氯环丙烷。',
      atlasId: 'carbene_singlet_cyclopropanation',
      newNodes: [
        {
          tempKey: 'prod_cis_ccl2',
          title: '顺-1,1-二氯-2,3-二甲基环丙烷',
          spinLabel: '100% 顺式保持',
          notes: '单线态卡宾协同环加成产物，原始烯烃顺式构型完全锁定',
          graph: prod,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${ccl2.id}`, `existing:${alkene.id}`],
          productRefs: ['new:prod_cis_ccl2'],
          reagentsText: '2e 协同环加成',
          stepLabel: '单线态协同环丙烷化',
          yieldPercent: 92,
          arrowKind: 'forward',
          atlasId: 'carbene_singlet_cyclopropanation',
        },
      ],
    };
  }

  // 3. 三线态 :CH2 + 烯烃 -> [1,3-双自由基] -> 顺式 + 反式环丙烷（Skell 假说）
  const ch2 = findByFormula(['CH2']);
  if (ch2 && alkene) {
    const dirad = buildPresetGraph(
      'sb-dirad',
      [
        { id: 1, z: 6, x: 224, y: 122, implicit_h: 2, radical_electrons: 1 },
        { id: 2, z: 6, x: 224, y: 194, implicit_h: 1 },
        { id: 3, z: 6, x: 296, y: 194, implicit_h: 1, radical_electrons: 1 },
        { id: 4, z: 6, x: 160, y: 224, implicit_h: 3 },
        { id: 5, z: 6, x: 360, y: 166, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 2, to: 4, order: 1, stereo: 'Wedge' },
        { id: 4, from: 3, to: 5, order: 1, stereo: 'Dash' },
      ],
      true
    );
    const cisProd = buildPresetGraph(
      'sb-cis-cyc',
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
    );
    const transProd = buildPresetGraph(
      'sb-trans-cyc',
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
    );
    return {
      matched: true,
      title: '三线态 :CH₂ 自由基分步环丙烷化（Skell 假说）',
      summary: '三线态卡宾经 1e 单电子鱼钩先形成 [1,3-双自由基] 中间体，C–C 单键自由旋转并自旋翻转（ISC）后关环，生成顺式 + 反式混合物。',
      atlasId: 'carbene_triplet_skell',
      newNodes: [
        {
          tempKey: 'inter_dirad',
          title: '[1,3-双自由基中间体]',
          kind: 'intermediate',
          spinLabel: '双自由基 ↑↑',
          notes: 'C2–C3 单键自由旋转速度大于自旋翻转速率，导致立体构型混杂',
          graph: dirad,
        },
        {
          tempKey: 'prod_cis',
          title: '顺-1,2-二甲基环丙烷',
          spinLabel: '顺式异构体',
          notes: 'Skell 自由基路线产物之一',
          graph: cisProd,
        },
        {
          tempKey: 'prod_trans',
          title: '反-1,2-二甲基环丙烷',
          spinLabel: '反式异构体（键旋转产物）',
          notes: '证明三线态卡宾经过分步双自由基中间体！',
          graph: transProd,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${ch2.id}`, `existing:${alkene.id}`],
          productRefs: ['new:inter_dirad'],
          reagentsText: '1e 鱼钩自由基加合',
          stepLabel: '生成 1,3-双自由基',
          yieldPercent: 95,
          arrowKind: 'forward',
          atlasId: 'carbene_triplet_skell',
        },
        {
          reactantRefs: ['new:inter_dirad'],
          productRefs: ['new:prod_cis'],
          reactantCoeffs: [1],
          productCoeffs: [1],
          reagentsText: '自旋翻转 (ISC) 关环（顺式）',
          stepLabel: '关环生成顺式环丙烷',
          yieldPercent: 45,
          arrowKind: 'forward',
          atlasId: 'carbene_triplet_skell',
        },
        {
          reactantRefs: ['new:inter_dirad'],
          productRefs: ['new:prod_trans'],
          reactantCoeffs: [1],
          productCoeffs: [1],
          reagentsText: 'C–C 键旋转 + ISC 关环（反式）',
          stepLabel: '旋转关环生成反式环丙烷',
          yieldPercent: 45,
          arrowKind: 'forward',
          atlasId: 'carbene_triplet_skell',
        },
      ],
    };
  }

  // 5. 无机配合物：[Co(NH3)5Cl]2+ + H2O -> [Co(NH3)5]3+ -> [Co(NH3)5(H2O)]3+ + Cl-
  const coCl = findBy(['co(nh3)5cl', '氯五氨合钴']);
  const h2o = findByFormula(['H2O']);
  if (coCl && h2o) {
    const inter5 = buildPresetGraph(
      'sb-co5',
      [
        { id: 1, z: 27, x: 260, y: 190, formal_charge: 3, implicit_h: 0 },
        { id: 2, z: 7, x: 260, y: 120, implicit_h: 3 },
        { id: 3, z: 7, x: 260, y: 260, implicit_h: 3 },
        { id: 4, z: 7, x: 190, y: 190, implicit_h: 3 },
        { id: 5, z: 7, x: 214, y: 148, implicit_h: 3 },
        { id: 6, z: 7, x: 214, y: 232, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 1, to: 4, order: 1 },
        { id: 4, from: 1, to: 5, order: 1, stereo: 'Dash' },
        { id: 5, from: 1, to: 6, order: 1, stereo: 'Wedge' },
      ],
      true
    );
    const prodCoW = buildPresetGraph(
      'sb-co-h2o',
      [
        { id: 1, z: 27, x: 260, y: 190, formal_charge: 3, implicit_h: 0 },
        { id: 2, z: 7, x: 260, y: 120, implicit_h: 3 },
        { id: 3, z: 7, x: 260, y: 260, implicit_h: 3 },
        { id: 4, z: 7, x: 190, y: 190, implicit_h: 3 },
        { id: 5, z: 7, x: 214, y: 148, implicit_h: 3 },
        { id: 6, z: 7, x: 214, y: 232, implicit_h: 3 },
        { id: 7, z: 8, x: 334, y: 190, implicit_h: 2 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 1, to: 4, order: 1 },
        { id: 4, from: 1, to: 5, order: 1, stereo: 'Dash' },
        { id: 5, from: 1, to: 6, order: 1, stereo: 'Wedge' },
        { id: 6, from: 1, to: 7, order: 1 },
      ],
      true
    );
    const clIon = buildPresetGraph('sb-cl', [{ id: 1, z: 17, x: 260, y: 190, formal_charge: -1, lone_pairs: 4 }], [], true);
    return {
      matched: true,
      title: '八面体配合物解离取代（D 机理）',
      summary: '[Co(NH₃)₅Cl]²⁺ 先解离脱 Cl⁻ 形成五配位四方锥中间体 [Co(NH₃)₅]³⁺，随后被 H₂O 快速捕获生成水合配离子。',
      atlasId: 'inorg_octahedral_d_sub',
      newNodes: [
        {
          tempKey: 'inter_co5',
          title: '[Co(NH₃)₅]³⁺（五配位中间体）',
          kind: 'intermediate',
          spinLabel: '五配位四方锥',
          notes: '决速步 Co–Cl 解离产生的缺配位活性中间体',
          graph: inter5,
        },
        {
          tempKey: 'prod_co_h2o',
          title: '[Co(NH₃)₅(H₂O)]³⁺',
          spinLabel: '八面体水合产物',
          notes: 'H₂O 孤对电子捕获五配位空位形成',
          graph: prodCoW,
        },
        {
          tempKey: 'prod_cl',
          title: '氯离子 (Cl⁻)',
          notes: '离去配体',
          graph: clIon,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${coCl.id}`],
          productRefs: ['new:inter_co5', 'new:prod_cl'],
          reagentsText: '慢步 Co–Cl 异裂解离',
          stepLabel: '解离决速步',
          yieldPercent: 95,
          arrowKind: 'forward',
          atlasId: 'inorg_octahedral_d_sub',
        },
        {
          reactantRefs: ['new:inter_co5', `existing:${h2o.id}`],
          productRefs: ['new:prod_co_h2o'],
          reagentsText: '快步 H₂O 配位捕获',
          stepLabel: '配体结合',
          yieldPercent: 96,
          arrowKind: 'forward',
          atlasId: 'inorg_octahedral_d_sub',
        },
      ],
    };
  }

  // 5.5 高危无机氧化还原：浓硝酸 (HNO3) + 三氯化磷 (PCl3) -> POCl3 + 2 NO2↑ + H2O（剧烈放热，优先于苯环亲电取代）
  const hno3Node = findByFormula(['HNO3', 'NO3H']) ?? findBy(['硝酸', 'hno3']);
  const pcl3Node = findByFormula(['Cl3P', 'PCl3']) ?? findBy(['三氯化磷', 'pcl3']);
  if (hno3Node && pcl3Node && hno3Node.id !== pcl3Node.id) {
    const pocl3Graph = buildPresetGraph(
      'sb-pocl3',
      [
        { id: 1, z: 15, x: 260, y: 190 },
        { id: 2, z: 8, x: 260, y: 120, lone_pairs: 2 },
        { id: 3, z: 17, x: 200, y: 225, lone_pairs: 3 },
        { id: 4, z: 17, x: 320, y: 225, lone_pairs: 3 },
        { id: 5, z: 17, x: 260, y: 260, lone_pairs: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 1, to: 4, order: 1 },
        { id: 4, from: 1, to: 5, order: 1 },
      ],
      true
    );
    const no2Graph = buildPresetGraph(
      'sb-no2',
      [
        { id: 1, z: 7, x: 260, y: 190, radical_electrons: 1 },
        { id: 2, z: 8, x: 200, y: 155, lone_pairs: 2 },
        { id: 3, z: 8, x: 320, y: 155, lone_pairs: 2 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 1, to: 3, order: 2 },
      ],
      true
    );
    const h2oGraph = buildPresetGraph(
      'sb-h2o-redox',
      [
        { id: 1, z: 8, x: 260, y: 190, lone_pairs: 2 },
        { id: 2, z: 1, x: 215, y: 225 },
        { id: 3, z: 1, x: 305, y: 225 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
      ],
      true
    );

    const hasBenzene = Boolean(findByFormula(['C6H6']) ?? findBy(['苯', 'benzene']));
    const thfWarn =
      cond.solvent === 'anhydrous_thf'
        ? ' 当前溶剂为无水 THF：浓硝酸与醚类混合存在剧烈氧化开环与失控放热风险，请勿在实验中使用。'
        : '';
    const benzeneNote = hasBenzene
      ? ' 体系中的苯（C₆H₆）在常温下基本作为旁观者（仅极微量副反应硝化）；若目标为合成硝基苯，请移除 PCl₃ 与 THF，改用浓 H₂SO₄ + 浓 HNO₃ 混酸体系。'
      : '';

    const competingPathways: CompetingPathwayNote[] = [
      {
        label: '浓硝酸含水相引发的剧烈水解与进一步氧化',
        severity: 'danger',
        estimatedShare: '主竞争路径',
        mechanism: '浓硝酸中约 30–35% 水分会使 PCl₃ / POCl₃ 剧烈水解并放热，放出大量刺激性 HCl 酸雾',
        sideProducts: 'H₃PO₃ / H₃PO₄ + 3 HCl↑',
      },
    ];
    if (cond.solvent === 'anhydrous_thf') {
      competingPathways.push({
        label: '浓 HNO₃ + THF 溶剂氧化开环（高危）',
        severity: 'danger',
        estimatedShare: '安全红牌',
        mechanism: '强氧化性硝酸进攻 THF α-C-H 引发放热氧化开环与过氧化风险',
        sideProducts: '丁二酸/氧化降解碎片 + NOₓ↑',
      });
    }
    if (hasBenzene) {
      competingPathways.push({
        label: '苯环硝化（需改用浓 H₂SO₄ + 浓 HNO₃）',
        severity: 'info',
        estimatedShare: '微量 / 需换条件',
        mechanism: '常温下缺少强质子酸脱水生成高浓度 NO₂⁺，PCl₃ 先被硝酸氧化消耗',
        sideProducts: '硝基苯 (C₆H₅NO₂) 痕量',
      });
    }

    return {
      matched: true,
      title: '高危无机氧化还原：PCl₃ + 2 HNO₃ → POCl₃ + 2 NO₂ + H₂O',
      summary: `P(III) 强还原剂三氯化磷与强氧化剂浓硝酸优先发生剧烈放热氧化还原（P⁺³ → P⁺⁵，N⁺⁵ → N⁺⁴），生成三氯氧磷并放出有毒红棕色 NO₂ 气体。${benzeneNote}${thfWarn}`,
      safetyWarning:
        conflicts.length > 0
          ? conflicts.map((c) => `${c.title}：${c.detail}`).join('；')
          : '高危放热氧化还原：PCl₃ 与浓 HNO₃ 混合会剧烈放热并释放有毒 NO₂ 与 HCl 气体，严禁在 THF 等醚类溶剂中操作。',
      conditionsUsed: cond,
      competingPathways,
      newNodes: [
        {
          tempKey: 'prod_pocl3',
          title: '三氯氧磷 (POCl₃)',
          notes: 'P(III) 被浓硝酸氧化至 P(V) 的主无机产物；遇水继续剧烈水解为 H₃PO₄ + 3 HCl↑',
          graph: pocl3Graph,
        },
        {
          tempKey: 'prod_no2',
          title: '二氧化氮',
          spinLabel: '红棕色有毒自由基气体',
          notes: '浓硝酸还原产物（2 equiv）',
          graph: no2Graph,
        },
        {
          tempKey: 'prod_h2o',
          title: '水 (H₂O)',
          notes: '氧化还原伴随产物，并会进一步触发 PCl₃/POCl₃ 水解',
          graph: h2oGraph,
        },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${pcl3Node.id}`, `existing:${hno3Node.id}`],
          productRefs: ['new:prod_pocl3', 'new:prod_no2', 'new:prod_h2o'],
          reactantCoeffs: [1, 2],
          productCoeffs: [1, 2, 1],
          reagentsText: '剧烈放热氧化还原（安全红牌）',
          stepLabel: '氧化还原',
          yieldPercent: 85,
          arrowKind: 'forward',
        },
      ],
    };
  }

  // [已迁移至纯 Rust 通用引擎] 原硬编码分支 6 (AgNO₃+NaCl)、7 (HCl+NaHCO₃)、8 (HCl+MOH)
  // 现由 crates/chem-core/src/graph_rxn.rs 的通用 Channel A（布朗斯特酸碱质子转移）与
  // Channel M（水相离子沉淀与产气酸解，零分子式查表）统一推演。

  // 9. 活泼金属遇纯水（严格 H2O）：2 Na + 2 H2O -> 2 NaOH (Na+ OH- 离子对) + H2↑
  const alkaliMetal = findByFormula(['Na', 'K', 'Li']);
  if (alkaliMetal && h2o) {
    const metalAtom = alkaliMetal.graph.atoms[0];
    const metalZ = metalAtom?.atomic_num ?? 11;
    const metalSym = metalZ === 19 ? 'K' : metalZ === 3 ? 'Li' : 'Na';
    const metalName = metalZ === 19 ? '钾' : metalZ === 3 ? '锂' : '钠';
    const h2 = buildPresetGraph(
      'sb-h2',
      [
        { id: 1, z: 1, x: 224, y: 190 },
        { id: 2, z: 1, x: 296, y: 190 },
      ],
      [{ id: 1, from: 1, to: 2, order: 1 }],
      true
    );
    // 真实离子对结构 [M+] + [OH-]（完整包含金属阳离子，保证分子式与 3D 结构准确）
    const mohGraph = buildPresetGraph(
      `sb-${metalSym.toLowerCase()}oh`,
      [
        { id: 1, z: metalZ, x: 215, y: 190, formal_charge: 1, implicit_h: 0, lone_pairs: 0 },
        { id: 2, z: 8, x: 295, y: 190, formal_charge: -1, implicit_h: 1, lone_pairs: 3 },
      ],
      [],
      true
    );
    return {
      matched: true,
      title: `金属${metalName}遇水剧烈单电子氧化还原（2 ${metalSym} + 2 H₂O → 2 ${metalSym}OH + H₂）`,
      summary: `${metalSym} 的外层单电子迅速还原水分子中的 H⁺，生成 ${metalSym}⁺ OH⁻ 强碱离子对并剧烈释放易燃 H₂ 气体！`,
      safetyWarning: `高危剧烈放热反应：金属${metalName}遇水可能引燃释放出的氢气并发生飞溅爆炸！`,
      atlasId: 'inorg_redox_set',
      newNodes: [
        { tempKey: 'prod_moh', title: `氢氧化${metalName} (${metalSym}OH)`, notes: `${metalSym}⁺ / OH⁻ 强碱离子对`, graph: mohGraph },
        { tempKey: 'prod_h2', title: '氢气', spinLabel: '易燃气体', notes: '单电子还原产氢', graph: h2 },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${alkaliMetal.id}`, `existing:${h2o.id}`],
          productRefs: ['new:prod_moh', 'new:prod_h2'],
          reagentsText: '剧烈放热 SET',
          stepLabel: '金属置换',
          yieldPercent: 99,
          arrowKind: 'forward',
          atlasId: 'inorg_redox_set',
        },
      ],
    };
  }

  // 9b. 活泼金属 (Na/K/Li) + 含活泼质子或芳基卤代位点的有机底物（如 3,6-二氯水杨酸）
  //     完整支持：当量比 (1 equiv 一盐 vs ≥2 equiv 二盐) + 溶剂 (无水THF/无溶剂钝化/水相/醇/液氨) + 温度 + 芳环还原脱氯竞争分支
  if (alkaliMetal) {
    const organicCand = sigs
      .filter((x) => x.node.id !== alkaliMetal.id && x.formula !== 'H2O')
      .map((x) => ({
        node: x.node,
        ohSites: findAllAcidicOhSites(x.node.graph),
        haloSites: findArylHalideSites(x.node.graph),
        heavyCount: x.node.graph.atoms.filter((a) => a.atomic_num > 1).length,
      }))
      .find((x) => x.ohSites.length > 0 || x.haloSites.length > 0);

    if (organicCand) {
      const metalZ = alkaliMetal.graph.atoms[0]?.atomic_num ?? 11;
      const metalSym = metalZ === 19 ? 'K' : metalZ === 3 ? 'Li' : 'Na';
      const metalName = metalZ === 19 ? '钾' : metalZ === 3 ? '锂' : '钠';
      const solventLabelMap: Record<SandboxSolvent, string> = {
        neat: '无溶剂',
        water: '水相 (H₂O)',
        ccl4: '四氯化碳 (CCl₄)',
        dcm: '二氯甲烷 (DCM)',
        anhydrous_thf: '无水 THF / 乙醚',
        toluene: '甲苯 (Toluene)',
        acetonitrile: '乙腈 (MeCN)',
        dmso: 'DMSO',
        dmf: 'DMF',
        protic_alcohol: '醇相 (MeOH/EtOH)',
        liquid_nh3: '液氨 (NH₃(l))',
      };
      const solventLabel = solventLabelMap[cond.solvent];
      const tempC = Math.round(cond.tempK - 273.15);
      const h2 = buildPresetGraph(
        'sb-h2-org',
        [
          { id: 1, z: 1, x: 224, y: 190 },
          { id: 2, z: 1, x: 296, y: 190 },
        ],
        [{ id: 1, from: 1, to: 2, order: 1 }],
        true
      );
      const competingPathways: CompetingPathwayNote[] = [];

      // Case 9b-I: 含至少 1 个活泼羟基质子 (-COOH / Ar-OH / R-OH)
      if (organicCand.ohSites.length > 0) {
        const primarySite = organicCand.ohSites[0];
        const secondarySite = organicCand.ohSites.length >= 2 ? organicCand.ohSites[1] : null;
        const labelOf = (k: AcidicOhSite['kind']) =>
          k === 'carboxylic' ? '羧基 (-COOH)' : k === 'phenolic' ? '酚羟基 (Ar-OH)' : '醇羟基 (R-OH)';

        const isNeatSolidPassivated =
          cond.solvent === 'neat' && organicCand.heavyCount >= 8 && cond.tempK < 450;
        const doDiDeprotonation =
          Boolean(secondarySite) && cond.equiv >= 1.9 && !isNeatSolidPassivated;
        const targetSites = doDiDeprotonation && secondarySite ? [primarySite, secondarySite] : [primarySite];
        const saltGraph = deprotonateOhSites(
          organicCand.node.graph,
          targetSites.map((s) => s.atomId),
          metalZ,
          doDiDeprotonation ? 'di' : 'mono'
        );

        // 判定是否触发显著的芳环单电子还原脱卤竞争副反应 (Ar-Cl/Br/I -> Ar-H + MX)
        const hasArylHalide = organicCand.haloSites.length > 0;
        const strongReductiveDehalo =
          hasArylHalide &&
          (cond.solvent === 'liquid_nh3' ||
            (cond.equiv >= 2.5 && cond.tempK >= 373) ||
            (cond.solvent === 'neat' && cond.tempK >= 450) ||
            (cond.solvent === 'protic_alcohol' && cond.equiv >= 2.2));
        const mildDehaloRisk =
          hasArylHalide && !strongReductiveDehalo && (cond.tempK >= 333 || cond.equiv >= 2.0);

        const saltLabel = doDiDeprotonation
          ? `${organicCand.node.title}二${metalName}盐 (2 ${metalSym}⁺)`
          : isNeatSolidPassivated
            ? `${organicCand.node.title}表层一${metalName}盐（钝化受阻）`
            : `${organicCand.node.title}一${metalName}盐 (${metalSym}⁺)`;

        const newNodes: SandboxNodeBlueprint[] = [
          {
            tempKey: 'prod_org_salt',
            title: saltLabel,
            notes: doDiDeprotonation
              ? `${labelOf(primarySite.kind)} + ${labelOf(secondarySite!.kind)} 双去质子化二${metalName}盐（${cond.equiv} equiv ${metalSym}, ${solventLabel}, ${cond.tempK} K）`
              : `${labelOf(primarySite.kind)} 优先去质子化一${metalName}盐（${cond.equiv} equiv ${metalSym}, ${solventLabel}, ${cond.tempK} K）`,
            graph: saltGraph,
          },
          {
            tempKey: 'prod_h2_org',
            title: '氢气',
            spinLabel: '易燃气体',
            notes: '活泼质子被金属单电子还原释放 H₂',
            graph: h2,
          },
        ];

        const metalCoeff = doDiDeprotonation ? 2 : 2;
        const subCoeff = doDiDeprotonation ? 1 : 2;
        const saltCoeff = doDiDeprotonation ? 1 : 2;
        const h2Coeff = 1;

        let mainYield = doDiDeprotonation ? 88 : 94;
        if (isNeatSolidPassivated) mainYield = 15;
        else if (strongReductiveDehalo) mainYield = cond.solvent === 'liquid_nh3' ? 42 : 58;

        const newEdges: SandboxEdgeBlueprint[] = [
          {
            reactantRefs: [`existing:${alkaliMetal.id}`, `existing:${organicCand.node.id}`],
            productRefs: ['new:prod_org_salt', 'new:prod_h2_org'],
            reactantCoeffs: [metalCoeff, subCoeff],
            reactantEquivs: [cond.equiv, 1.0],
            productCoeffs: [saltCoeff, h2Coeff],
            reagentsText: `${cond.equiv} equiv ${metalSym} · ${solventLabel} · ${cond.tempK} K (${tempC} °C)`,
            stepLabel: isNeatSolidPassivated
              ? '固相表层钝化受阻'
              : doDiDeprotonation
                ? `双去质子化二${metalName}盐`
                : `优先${labelOf(primarySite.kind)}成盐`,
            yieldPercent: mainYield,
            arrowKind: 'forward',
          },
        ];

        // 竞争路径 1：二去质子化提示（当前 1 equiv 但分子还有第二个酸性位点）
        if (secondarySite && !doDiDeprotonation) {
          competingPathways.push({
            label: `二去质子化竞争（${labelOf(secondarySite.kind)}）`,
            severity: 'info',
            estimatedShare: cond.equiv >= 1.4 ? '15–35%' : '< 5%',
            mechanism: `当 ${metalSym} 投料提升至 ≥ 2.0 equiv 并适当加热时，次酸性位点 ${labelOf(secondarySite.kind)} 也会被继续去质子化`,
            sideProducts: `${organicCand.node.title}二${metalName}盐 + H₂↑`,
          });
        }

        // 竞争路径 2：固-固表层钝化警告
        let safetyWarning = `放热产氢反应：金属${metalName}与酸性羟基反应放出易燃 H₂ 气体，需严格控温并在通风橱中操作。`;
        if (isNeatSolidPassivated) {
          competingPathways.push({
            label: '固-固界面包覆钝化（反应停滞）',
            severity: 'warning',
            estimatedShare: '主控瓶颈 (~85% 原料未转化)',
            mechanism: `高熔点固态底物与金属${metalName}在无溶剂低温（${cond.tempK} K）下仅在接触面微弱反应，生成的不溶${metalName}盐壳迅速阻断传质`,
            sideProducts: '未反应固体原料 + 局部过热热点',
          });
          safetyWarning = `固相干混钝化与失控风险：${cond.tempK} K 下无溶剂混合极易表层钝化（转化率低），若强行加热至熔融（≥ 450 K）将瞬间剧烈放热并诱发脱氯/焦化。`;
        }

        // 竞争路径 3：水相溶剂优先剧烈产氢
        if (cond.solvent === 'water') {
          competingPathways.push({
            label: `水相主导竞争：2 ${metalSym} + 2 H₂O → 2 ${metalSym}OH + H₂↑`,
            severity: 'danger',
            estimatedShare: '动力学绝对主导 (> 95% 初期消耗)',
            mechanism: `过量水溶剂与金属${metalName}瞬间发生剧烈单电子放氢生成 ${metalSym}OH，随后由 ${metalSym}OH 在水相中与底物发生酸碱中和成盐`,
            sideProducts: `${metalSym}OH 强碱溶液 + 大量易燃 H₂↑（飞溅/燃爆风险）`,
          });
          safetyWarning = `高危遇水爆炸风险：当前溶剂为水相，金属${metalName}将先与水剧烈反应放热并引燃 H₂↑，严禁直接向水溶液中投入大块金属${metalName}！`;
        }

        // 竞争路径 4：芳环单电子还原脱卤 (Ar-Cl/Br/I -> Ar-H + MX)
        if (strongReductiveDehalo) {
          const firstHalo = organicCand.haloSites[0];
          const dehaloGraph = dehalogenateFirstSite(saltGraph, firstHalo);
          const mxGraph = buildPresetGraph(
            `sb-${metalSym.toLowerCase()}${firstHalo.sym.toLowerCase()}`,
            [
              { id: 1, z: metalZ, x: 215, y: 190, formal_charge: 1, implicit_h: 0, lone_pairs: 0 },
              { id: 2, z: firstHalo.xZ, x: 295, y: 190, formal_charge: -1, implicit_h: 0, lone_pairs: 4 },
            ],
            [],
            true
          );
          newNodes.push(
            {
              tempKey: 'prod_dehalo',
              title: `还原脱${firstHalo.sym}副产物 (${computeSummary(dehaloGraph).formula})`,
              notes: `SET 单电子进攻芳环 C–${firstHalo.sym} σ* 轨道发生还原脱卤的竞争副产物`,
              graph: dehaloGraph,
            },
            {
              tempKey: 'prod_mx',
              title: `${metalSym}${firstHalo.sym}（脱卤副产盐）`,
              notes: `芳环还原脱${firstHalo.sym}释放的卤化${metalName}离子对`,
              graph: mxGraph,
            }
          );
          newEdges.push(
            doDiDeprotonation
              ? {
                  reactantRefs: [`existing:${alkaliMetal.id}`, `existing:${organicCand.node.id}`],
                  productRefs: ['new:prod_dehalo', 'new:prod_mx', 'new:prod_h2_org'],
                  reactantCoeffs: [6, 2],
                  reactantEquivs: [cond.equiv, 1.0],
                  productCoeffs: [2, 2, 1],
                  reagentsText: `竞争副路径：SET 还原脱${firstHalo.sym} (${solventLabel}, ${cond.tempK} K)`,
                  stepLabel: `竞争：芳环还原脱${firstHalo.sym}`,
                  yieldPercent: cond.solvent === 'liquid_nh3' ? 52 : 34,
                  arrowKind: 'forward',
                }
              : {
                  reactantRefs: [`existing:${alkaliMetal.id}`, `existing:${organicCand.node.id}`],
                  productRefs: ['new:prod_dehalo', 'new:prod_mx'],
                  reactantCoeffs: [2, 1],
                  reactantEquivs: [cond.equiv, 1.0],
                  productCoeffs: [1, 1],
                  reagentsText: `竞争副路径：SET 还原脱${firstHalo.sym} (${solventLabel}, ${cond.tempK} K)`,
                  stepLabel: `竞争：芳环还原脱${firstHalo.sym}`,
                  yieldPercent: cond.solvent === 'liquid_nh3' ? 52 : 34,
                  arrowKind: 'forward',
                }
          );
          competingPathways.push({
            label: `芳环单电子还原脱${firstHalo.sym}（强竞争副路径）`,
            severity: 'danger',
            estimatedShare: cond.solvent === 'liquid_nh3' ? '45–70%' : '25–45%',
            mechanism: `在 ${solventLabel} / ${cond.tempK} K / ${cond.equiv} equiv 过量 ${metalSym} 下，溶剂化电子或金属表面单电子注入芳环 C–${firstHalo.sym} 反键轨道，裂解为芳基自由基并进一步还原质子化（亦可伴随 Wurtz–Fittig 芳基偶联）`,
            sideProducts: `单脱${firstHalo.sym}盐 + ${metalSym}${firstHalo.sym}（过量时可进一步全脱卤）`,
          });
          safetyWarning = `⚠️ 强还原脱卤竞争警告：当前条件（${cond.equiv} equiv ${metalSym}, ${solventLabel}, ${cond.tempK} K）下不仅会去质子化成盐，还会触发芳环 C–${firstHalo.sym} 还原脱卤副反应，生成 ${metalSym}${firstHalo.sym} 与脱卤混合物！`;
        } else if (mildDehaloRisk) {
          const firstHalo = organicCand.haloSites[0];
          competingPathways.push({
            label: `潜在芳环还原脱${firstHalo.sym}风险`,
            severity: 'warning',
            estimatedShare: '5–15%',
            mechanism: `底物含有 ${organicCand.haloSites.length} 个芳基卤代位点 (Ar–${firstHalo.sym})，继续升温（≥ 373 K）或加大 ${metalSym} 过量（≥ 2.5 equiv）将显著诱发 SET 还原脱卤`,
            sideProducts: `脱${firstHalo.sym}副产物 + ${metalSym}${firstHalo.sym}`,
          });
        }

        const title = isNeatSolidPassivated
          ? `金属${metalName}与${organicCand.node.title}（无溶剂固相钝化受阻）`
          : strongReductiveDehalo
            ? `金属${metalName}与${organicCand.node.title}：成盐放氢 ⇄ 芳环还原脱卤竞争`
            : doDiDeprotonation
              ? `金属${metalName}与${organicCand.node.title}的双去质子化二${metalName}盐反应`
              : `金属${metalName}与${organicCand.node.title}的${labelOf(primarySite.kind)}置换放氢反应`;

        const summary = isNeatSolidPassivated
          ? `无溶剂 ${cond.tempK} K 条件下高熔点固体底物与金属 ${metalSym} 仅发生表层微弱反应并被不溶盐壳钝化（预估转化率 ~15%）；建议改用无水 THF 溶剂或控制熔融风险。`
          : strongReductiveDehalo
            ? `在 ${cond.equiv} equiv ${metalSym} / ${solventLabel} / ${cond.tempK} K 条件下，除去质子化生成${doDiDeprotonation ? '二' : '一'}${metalName}盐与 H₂↑ 外，还显式触发了芳环 C–${organicCand.haloSites[0].sym} 单电子还原脱卤竞争路径（生成 ${metalSym}${organicCand.haloSites[0].sym} 与脱卤产物）。`
            : doDiDeprotonation
              ? `在 ${cond.equiv} equiv 过量 ${metalSym}（${solventLabel}, ${cond.tempK} K）下，${labelOf(primarySite.kind)} 与 ${labelOf(secondarySite!.kind)} 依次去质子化，生成对应二${metalName}盐并释放 H₂↑。`
              : `在 ${cond.equiv} equiv ${metalSym}（${solventLabel}, ${cond.tempK} K）下，优先还原酸性最强的 ${labelOf(primarySite.kind)} 生成一${metalName}盐并放出 H₂↑。`;

        return {
          matched: true,
          title,
          summary,
          safetyWarning,
          conditionsUsed: cond,
          competingPathways,
          newNodes,
          newEdges,
        };
      }

      // Case 9b-II: 无活泼羟基、但含芳基卤代位点 (如氯苯 + Na -> 还原脱卤 / Wurtz-Fittig 竞争)
      if (organicCand.haloSites.length > 0) {
        const firstHalo = organicCand.haloSites[0];
        const dehaloGraph = dehalogenateFirstSite(organicCand.node.graph, firstHalo);
        const mxGraph = buildPresetGraph(
          `sb-${metalSym.toLowerCase()}${firstHalo.sym.toLowerCase()}`,
          [
            { id: 1, z: metalZ, x: 215, y: 190, formal_charge: 1, implicit_h: 0, lone_pairs: 0 },
            { id: 2, z: firstHalo.xZ, x: 295, y: 190, formal_charge: -1, implicit_h: 0, lone_pairs: 4 },
          ],
          [],
          true
        );
        competingPathways.push({
          label: 'Wurtz–Fittig 芳基自由基偶联竞争',
          severity: 'warning',
          estimatedShare: cond.solvent === 'anhydrous_thf' ? '30–50%' : '10–25%',
          mechanism: `无质子源时芳基钠/芳基自由基易发生自偶联生成联芳基副产物`,
          sideProducts: `联芳基二聚体 + ${metalSym}${firstHalo.sym}`,
        });
        return {
          matched: true,
          title: `金属${metalName}介导芳基卤化物还原脱${firstHalo.sym}（含偶联竞争）`,
          summary: `在 ${cond.equiv} equiv ${metalSym} / ${solventLabel} / ${cond.tempK} K 条件下，金属 ${metalSym} 通过单电子转移裂解 Ar–${firstHalo.sym} 键生成脱卤产物与 ${metalSym}${firstHalo.sym}。`,
          safetyWarning: `强还原脱卤反应：注意控制放热与自由基自偶联副产物。`,
          conditionsUsed: cond,
          competingPathways,
          newNodes: [
            {
              tempKey: 'prod_dehalo_only',
              title: `还原脱${firstHalo.sym}产物 (${computeSummary(dehaloGraph).formula})`,
              notes: `Ar–${firstHalo.sym} 还原脱卤主产物`,
              graph: dehaloGraph,
            },
            {
              tempKey: 'prod_mx_only',
              title: `${metalSym}${firstHalo.sym}`,
              notes: `脱卤生成的卤化${metalName}`,
              graph: mxGraph,
            },
          ],
          newEdges: [
            {
              reactantRefs: [`existing:${alkaliMetal.id}`, `existing:${organicCand.node.id}`],
              productRefs: ['new:prod_dehalo_only', 'new:prod_mx_only'],
              reactantCoeffs: [2, 1],
              reactantEquivs: [cond.equiv, 1.0],
              productCoeffs: [1, 1],
              reagentsText: `${cond.equiv} equiv ${metalSym} · ${solventLabel} · ${cond.tempK} K`,
              stepLabel: `SET 还原脱${firstHalo.sym}`,
              yieldPercent: cond.tempK >= 350 ? 72 : 45,
              arrowKind: 'forward',
            },
          ],
        };
      }
    }
  }

  // 10. 无机氧化还原：[Fe(H2O)6]2+ + [Fe(CN)6]3-（严格校验双节点独立且拓扑匹配，杜绝「亚铁氰化钾」同时匹配“亚铁”和“铁氰”而自指误触发）
  if (selectedNodes.length === 2) {
    const isAquaFe2 = (n: CanvasNode) =>
      n.graph.atoms.some((a) => a.atomic_num === 26) &&
      n.graph.atoms.some((a) => a.atomic_num === 8) &&
      !n.graph.atoms.some((a) => a.atomic_num === 6 || a.atomic_num === 7);
    const isFerricyanide = (n: CanvasNode) =>
      n.graph.atoms.some((a) => a.atomic_num === 26) &&
      n.graph.atoms.filter((a) => a.atomic_num === 6).length >= 4 &&
      n.graph.atoms.filter((a) => a.atomic_num === 7).length >= 4 &&
      !n.title.includes('亚铁');
    const fe2 = selectedNodes.find(isAquaFe2) ?? null;
    const fe3 = selectedNodes.find((n) => n.id !== fe2?.id && isFerricyanide(n)) ?? null;
    if (fe2 && fe3 && fe2.id !== fe3.id) {
      const fe3w = buildPresetGraph('sb-fe3w', QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'coord_fe2')!.atoms.map((a, i) => (i === 0 ? { ...a, formal_charge: 3 } : a)), QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'coord_fe2')!.bonds, true);
      const fe2cn = buildPresetGraph('sb-fe2cn', QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'coord_ferricyanide')!.atoms.map((a, i) => (i === 0 ? { ...a, formal_charge: -4 } : a)), QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'coord_ferricyanide')!.bonds, true);
      return {
        matched: true,
        title: '外层单电子氧化还原（Fe²⁺ + [Fe(CN)₆]³⁻）',
        summary: 'Marcus 外层单电子隧穿：Fe(II) 失去 1e 变为 Fe(III)，[Fe(CN)₆]³⁻ 得 1e 变为亚铁氰根 [Fe(CN)₆]⁴⁻。',
        atlasId: 'inorg_redox_set',
        newNodes: [
          { tempKey: 'prod_fe3', title: '[Fe(H₂O)₆]³⁺', spinLabel: 'Fe(III) · d⁵', notes: '被氧化产物', graph: fe3w },
          { tempKey: 'prod_fe2cn', title: '[Fe(CN)₆]⁴⁻', spinLabel: 'Fe(II) · 低自旋 d⁶', notes: '被还原产物', graph: fe2cn },
        ],
        newEdges: [
          {
            reactantRefs: [`existing:${fe2.id}`, `existing:${fe3.id}`],
            productRefs: ['new:prod_fe3', 'new:prod_fe2cn'],
            reagentsText: '1e 外层电子转移',
            stepLabel: '氧化还原',
            yieldPercent: 95,
            arrowKind: 'forward',
            atlasId: 'inorg_redox_set',
          },
        ],
      };
    }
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

  // Layer 0 物种物性漏斗预评估（零查表：Stage 0 画像 -> Stage 1 负向拦截/可逆络合门 -> 动力学阻滞与守恒产物图重写）
  // 在 KB 正则兜底之前先判 Stage 1 与常温动力学阻滞，杜绝「C=C + H₂」因反应物顺序触发未催化氢化幻觉！
  const layer0 = evaluateMixtureReactivityLocal(selectedNodes, cond.solvent, cond.tempK, cond.catalyst ?? '', {
    equiv: cond.equiv,
    lightMode: cond.lightMode,
    wavelengthNm: cond.wavelengthNm ?? null,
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
      const genericCands = generateGenericGraphCandidates(
        selectedNodes.map((n) => n.graph),
        cond.tempK,
        cond.solvent
      );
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

  // 通用图级重写：任意硫代亚磺酸酯（R¹–S(=O)–S–R²）+ 任意强碱（M⁺OH⁻）碱促亲核裂解与 3:2 歧化
  // 直接从输入分子图提取真实 R¹/R² 子图与阳离子 M⁺，动态构造严格原子/电荷守恒的二硫化物 + 亚磺酸盐 + 水
  const thiosulfinateMatch = (() => {
    for (const n of selectedNodes) {
      const g = n.graph;
      const atomById = new Map(g.atoms.map((a) => [a.id, a]));
      for (const a of g.atoms) {
        if (a.atomic_num !== 16) continue;
        const nbs = g.bonds
          .filter((b) => b.from === a.id || b.to === a.id)
          .map((b) => ({ bond: b, nb: atomById.get(b.from === a.id ? b.to : b.from) }));
        const oxPair = nbs.find((x) => x.nb?.atomic_num === 8 && (x.bond.order === 2 || (x.nb.formal_charge ?? 0) < 0));
        const sPair = nbs.find((x) => x.nb?.atomic_num === 16 && x.bond.order === 1);
        if (oxPair?.nb && sPair?.nb) {
          return { node: n, sOxId: a.id, oOxId: oxPair.nb.id, sThioId: sPair.nb.id, ssBondId: sPair.bond.id };
        }
      }
    }
    return null;
  })();
  const strongHydroxideNode = selectedNodes.find((n) => {
    const f = computeSummary(n.graph).formula;
    return f === 'HLiO' || f === 'HNaO' || f === 'HKO' || f === 'HRbO' || f === 'HCsO' || f === 'HO-' || /氢氧化(锂|钠|钾|铷|铯)|LiOH|NaOH|KOH|RbOH|CsOH/i.test(n.title);
  });
  if (thiosulfinateMatch && strongHydroxideNode && thiosulfinateMatch.node.id !== strongHydroxideNode.id) {
    const { node: tsNode, sOxId, oOxId, sThioId, ssBondId } = thiosulfinateMatch;
    const gTs = tsNode.graph;
    // BFS 提取切断 S(=O)–S 键后的两个半片子图：frag1 含 R¹–S(=O)，frag2 含 R²–S
    const collectSide = (startId: number): Set<number> => {
      const visited = new Set<number>([startId]);
      const queue = [startId];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const b of gTs.bonds) {
          if (b.id === ssBondId) continue;
          const nxt = b.from === cur ? b.to : b.to === cur ? b.from : -1;
          if (nxt !== -1 && !visited.has(nxt)) {
            visited.add(nxt);
            queue.push(nxt);
          }
        }
      }
      return visited;
    };
    const side1 = collectSide(sOxId);
    const side2 = collectSide(sThioId);
    // 仅当 S–S 键非环内键（两侧不连通）时执行通用开链图重写
    if (!side1.has(sThioId)) {
      const cloneSubgraph = (
        src: ChemGraph,
        keepIds: Set<number>,
        idOffset: number,
        dx: number,
        dy: number,
        mirrorX = false
      ) => {
        const idMap = new Map<number, number>();
        let nextAtomId = idOffset;
        const pivot = src.atoms.find((a) => keepIds.has(a.id));
        const px = pivot?.pos_2d[0] ?? 0;
        const atoms = src.atoms
          .filter((a) => keepIds.has(a.id))
          .map((a) => {
            const nid = nextAtomId++;
            idMap.set(a.id, nid);
            const x = mirrorX ? px - (a.pos_2d[0] - px) + dx : a.pos_2d[0] + dx;
            return { ...a, id: nid, pos_2d: [x, a.pos_2d[1] + dy] as [number, number], pos_3d: null };
          });
        let nextBondId = idOffset * 10;
        const bonds = src.bonds
          .filter((b) => keepIds.has(b.from) && keepIds.has(b.to))
          .map((b) => ({
            ...b,
            id: nextBondId++,
            from: idMap.get(b.from)!,
            to: idMap.get(b.to)!,
          }));
        return { atoms, bonds, idMap };
      };

      // 提取强碱中的金属阳离子（若为裸 OH- 则无阳离子）
      const metalAtom = strongHydroxideNode.graph.atoms.find((a) =>
        [3, 11, 19, 37, 55].includes(a.atomic_num)
      );
      const metalSym = metalAtom ? elementByNum(metalAtom.atomic_num).symbol : '';
      const metalZhMap: Record<number, string> = { 3: '锂', 11: '钠', 19: '钾', 37: '铷', 55: '铯' };
      const metalZh = metalAtom ? (metalZhMap[metalAtom.atomic_num] ?? metalSym) : '';

      const blankOverlays = () => ({
        ...gTs.overlays,
        partial_charges: [],
        fukui_nucleophilic: [],
        fukui_electrophilic: [],
        hbd_atoms: [],
        hba_atoms: [],
      });

      // 构造二硫化物 R²–S–S–R²
      const makeDisulfide = (id: string, leftIds: Set<number>, leftSId: number, rightIds: Set<number>, rightSId: number): ChemGraph => {
        const p1 = cloneSubgraph(gTs, leftIds, 1, 0, 0, false);
        const s1New = p1.idMap.get(leftSId)!;
        const s1Pos = p1.atoms.find((a) => a.id === s1New)!.pos_2d;
        const rSOrig = gTs.atoms.find((a) => a.id === rightSId)!.pos_2d;
        const p2 = cloneSubgraph(gTs, rightIds, 100, s1Pos[0] + 1.55 - rSOrig[0], s1Pos[1] - rSOrig[1], true);
        const s2New = p2.idMap.get(rightSId)!;
        const raw: ChemGraph = {
          id,
          revision: 1,
          atoms: [...p1.atoms, ...p2.atoms],
          bonds: [...p1.bonds, ...p2.bonds, { id: 9999, from: s1New, to: s2New, order: 1, stereo: 'None' }],
          overlays: blankOverlays(),
        };
        return analyzeGraphLocal(raw, false).graph;
      };

      // 构造亚磺酸盐 R¹–S(=O)–O⁻ M⁺
      const makeSulfinate = (id: string): ChemGraph => {
        const p1 = cloneSubgraph(gTs, side1, 1, 0, 0, false);
        const sNew = p1.idMap.get(sOxId)!;
        const sPos = p1.atoms.find((a) => a.id === sNew)!.pos_2d;
        const oNewId = 200;
        const atoms = [
          ...p1.atoms,
          {
            id: oNewId,
            atomic_num: 8,
            formal_charge: -1,
            radical_electrons: 0,
            pos_2d: [sPos[0] + 1.4, sPos[1] - 0.6] as [number, number],
            pos_3d: null,
            implicit_h: 0,
            lone_pairs: 3,
          },
          ...(metalAtom
            ? [
                {
                  id: 201,
                  atomic_num: metalAtom.atomic_num,
                  formal_charge: 1,
                  radical_electrons: 0,
                  pos_2d: [sPos[0] + 2.8, sPos[1] - 0.6] as [number, number],
                  pos_3d: null,
                  implicit_h: 0,
                  lone_pairs: 0,
                },
              ]
            : []),
        ];
        const raw: ChemGraph = {
          id,
          revision: 1,
          atoms,
          bonds: [...p1.bonds, { id: 9998, from: sNew, to: oNewId, order: 1, stereo: 'None' }],
          overlays: blankOverlays(),
        };
        return analyzeGraphLocal(raw, false).graph;
      };

      // 构造水 H₂O
      const waterGraph = analyzeGraphLocal(
        {
          id: 'ts_h2o',
          revision: 1,
          atoms: [
            {
              id: 1,
              atomic_num: 8,
              formal_charge: 0,
              radical_electrons: 0,
              pos_2d: [0, 0],
              pos_3d: null,
              implicit_h: 2,
              lone_pairs: 2,
            },
          ],
          bonds: [],
          overlays: blankOverlays(),
        },
        false
      ).graph;

      // 判断 R¹ 与 R² 是否对称（对比去掉 O 后的原子式）
      const side1NoO = new Set([...side1].filter((id) => id !== oOxId));
      const f1 = computeSummary(analyzeGraphLocal({ id: 'tmp1', revision: 1, ...cloneSubgraph(gTs, side1NoO, 1, 0, 0), overlays: blankOverlays() }, false).graph).formula;
      const f2 = computeSummary(analyzeGraphLocal({ id: 'tmp2', revision: 1, ...cloneSubgraph(gTs, side2, 1, 0, 0), overlays: blankOverlays() }, false).graph).formula;
      const isSymmetric = f1 === f2;

      const disulfideMain = makeDisulfide('ts_disulfide_22', side2, sThioId, side2, sThioId);
      const sulfinateGraph = makeSulfinate('ts_sulfinate');

      const newNodes: SandboxDeductionResult['newNodes'] = [];
      const productRefs: string[] = [];
      const productCoeffs: number[] = [];

      if (isSymmetric) {
        newNodes.push({
          tempKey: 'ts_disulfide',
          title: '二硫化物产物',
          notes: '由硫代亚磺酸酯碱促歧化生成的对称二硫醚（R–S–S–R）',
          graph: disulfideMain,
        });
        productRefs.push('new:ts_disulfide');
        productCoeffs.push(2);
      } else {
        const disulfideCross = makeDisulfide('ts_disulfide_12', side1NoO, sOxId, side2, sThioId);
        newNodes.push(
          {
            tempKey: 'ts_disulfide_sym',
            title: '对称二硫化物产物',
            notes: '由 R²–S⁻ 歧化偶联生成的对称二硫醚（R²–S–S–R²）',
            graph: disulfideMain,
          },
          {
            tempKey: 'ts_disulfide_cross',
            title: '不对称二硫化物产物',
            notes: '由 R¹–S 与 R²–S 交叉偶联生成的二硫醚（R¹–S–S–R²）',
            graph: disulfideCross,
          }
        );
        productRefs.push('new:ts_disulfide_sym', 'new:ts_disulfide_cross');
        productCoeffs.push(1, 1);
      }

      newNodes.push(
        {
          tempKey: 'ts_sulfinate',
          title: metalZh ? `亚磺酸${metalZh}` : '亚磺酸根阴离子',
          notes: `由 OH⁻ 进攻亚磺酰硫（S=O）裂解并氧化生成的亚磺酸盐（R¹–SO₂⁻${metalSym ? ` ${metalSym}⁺` : ''}）`,
          graph: sulfinateGraph,
        },
        {
          tempKey: 'ts_water',
          title: '水',
          notes: '碱促歧化质子转移副产物 H₂O',
          graph: waterGraph,
        }
      );
      productRefs.push('new:ts_sulfinate', 'new:ts_water');
      productCoeffs.push(2, 1);

      const isLiOHInAprotic =
        (computeSummary(strongHydroxideNode.graph).formula === 'HLiO' || /氢氧化锂|LiOH/i.test(strongHydroxideNode.title)) &&
        (cond.solvent === 'dmf' || cond.solvent === 'dmso' || cond.solvent === 'acetonitrile' || cond.solvent === 'anhydrous_thf' || cond.solvent === 'dcm');
      const heteroNote = isLiOHInAprotic
        ? `注意：无水 LiOH 在极性非质子溶剂（${cond.solvent.toUpperCase()}）中溶解度极低，通常以悬浮固体形式存在，表观反应速率受固–液界面传质与痕量水分显著影响（若含微量水或加热，OH⁻ 还将缓慢碱解溶剂）。`
        : '';

      return {
        matched: true,
        stage2Resolved: true,
        title: '硫代亚磺酸酯碱促裂解与歧化',
        summary: `硫代亚磺酸酯（${tsNode.title}，R–S(=O)–S–R）与强碱（${strongHydroxideNode.title}）在 ${cond.tempK} K 下按 3:2 发生碱促亲核裂解与歧化：OH⁻ 进攻亚磺酰硫（S=O）断裂 S–S 键，氧原子固定为亚磺酸盐（R–SO₂⁻），另一侧生成二硫化物（R–S–S–R）与水（3 R–S(=O)–S–R + 2 MOH → 2 R–S–S–R + 2 R–SO₂M + H₂O，严格原子与电荷守恒）。${heteroNote}`,
        confidenceTier: 'competing',
        curvedArrowSuggestions: hasTmComplex ? [] : layer0.curvedArrowSuggestions,
        recommendedSolvent: layer0.recommendedSolvent,
        conditionsUsed: cond,
        competingPathways: [
          {
            label: '碱促亲核裂解与歧化（主路径，已生成配平产物）',
            estimatedShare: '主产物家族',
            mechanism: 'OH⁻ 进攻亚磺酰硫（S=O）发生亲核裂解并伴随质子转移与歧化，氧原子固定在亚磺酸盐（R–SO₂⁻）而非游离氧逸出。',
            sideProducts: `二硫化物 + 亚磺酸${metalZh || '盐'} + H₂O`,
            severity: 'info',
          },
          {
            label: 'α-去质子 β-消除与烯丙基双键异构化',
            estimatedShare: '竞争副路径',
            mechanism: '若 α-C 上存在活化氢（如烯丙基），强碱还可诱发 β-消除生成硫代羰基中间体并二聚或双键异构化。',
            sideProducts: '乙烯基二噻英类、双键异构体',
            severity: 'warning',
          },
          ...(isLiOHInAprotic
            ? [
                {
                  label: '非均相溶解度受限与溶剂碱解风险',
                  estimatedShare: '相态/传质限制',
                  mechanism: '无水 LiOH 在非质子溶剂中主要呈悬浮固体，反应高度依赖痕量水分或升温；湿 DMF 中 OH⁻ 还可缓慢碱解 DMF 生成甲酸锂与二甲胺。',
                  sideProducts: 'HCOOLi + Me₂NH（含水/加热时）',
                  severity: 'warning' as const,
                },
              ]
            : []),
        ],
        newNodes,
        newEdges: [
          {
            reactantRefs: [`existing:${tsNode.id}`, `existing:${strongHydroxideNode.id}`],
            reactantCoeffs: [3, 2],
            productRefs,
            productCoeffs,
            stepLabel: formatShortReactionLabel('硫代亚磺酸酯碱促裂解与歧化'),
            reagentsText: `${cond.tempK} K · ${cond.solvent}`,
            yieldPercent: 78,
            arrowKind: 'forward',
          },
        ],
      };
    }
  }

  // 通用纯 Rust 图变换引擎（支持多反应物/酸碱助剂/催化剂/高温燃烧/配合物氧化还原/高危酸酐生成，高危反应照常产出并附带红框安全提醒）
  const isNonpolarSolvent = cond.solvent === 'toluene' || cond.solvent === 'ccl4' || cond.solvent === 'dcm';
  if (selectedNodes.length >= 2) {
    const graphCands = generateGenericGraphCandidates(
      selectedNodes.map((n) => n.graph),
      cond.tempK,
      cond.solvent
    );
    const bestGraphCand = graphCands.find(
      (c) =>
        c.productGraphs.length > 0 &&
        !(isNonpolarSolvent && c.kind === 'proton_transfer') &&
        c.deltaGKjMol !== null &&
        c.deltaGKjMol < -5 &&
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
        const catNodeIds = (bestGraphCand.catalystIndices ?? [])
          .map((ci) => selectedNodes[ci]?.id)
          .filter((id): id is string => Boolean(id));
        const participatingRefs = Array.from(
          new Set([
            `existing:${rNodeA.id}`,
            `existing:${rNodeB.id}`,
            ...catNodeIds.map((cid) => `existing:${cid}`),
          ])
        );
        const combinedWarn = [bestGraphCand.hazardWarning, conflictBanner, ...layer0.warnings]
          .filter(Boolean)
          .join('；') || undefined;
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
              reactantRefs: participatingRefs,
              reactantCoeffs: participatingRefs.map(() => 1),
              productRefs: newNodes.map((n) => `new:${n.tempKey}`),
              productCoeffs: newNodes.map(() => 1),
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
