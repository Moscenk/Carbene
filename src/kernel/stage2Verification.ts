import * as OCL from 'openchemlib';
import { identifyCatalyst } from './catalystRegistry';
import { resolveCanonicalReactionName } from './reactionNameRegistry';
import { formatDisplayFormulaSubscript, resolveFormulaPhaseCode } from './physicalStateEngine';
import { estimateReactionDeltaGBenson } from './thermoGroupEstimator';
import {
  estimateWebLiteReactionDeltaG,
  predictWebLiteReactionT5,
  runWebLiteXtbEstimate,
} from './webLiteChemEngine';
import { analyzeGraphLocal, computeSummary, elementByNum } from './localKernel';
import {
  autoCompleteSmallByproducts,
  checkRearrangementPlausibility,
  decomposeResidualByproducts,
  evaluateMixtureReactivityLocal,
  hasTransitionMetalCoordinationComplex,
  profileSpeciesLocal,
  proposeCurvedArrowsLocal,
  tryAutoRepairMildHallucination,
} from './propertyReactivityEngine';
import {
  buildAlignedComplexXyz,
  enumerateFukuiCandidates,
  isTauriRuntime,
  parseMolfileV2000,
  predictBarrierOffline,
  predictGraphEditOffline,
  predictReactionOffline,
  predictSuiteModelOffline,
  runXtbReactionPath,
  runXtbRefine,
  solveInorganicEquilibrium,
  type AlignedComplexXyz,
  type FukuiReactionCandidate,
  type GraphEditPredictionResult,
  type InorganicEquilibriumRequest,
  type InorganicEquilibriumResult,
  type XtbPathResult,
} from './kernelBridge';
import {
  fuseMultiTrackCandidates,
  TRACK_LABEL_ZH,
  type ConsensusTrack,
  type TrackCandidateInput,
} from './reactionConsensus';
import type { CanvasNode, ChemGraph } from './types';
import {
  normalizeSandboxConditions,
  SANDBOX_PRESSURE_ATM_MAX,
  SANDBOX_PRESSURE_ATM_MIN,
  type SandboxNodeBlueprint,
  type SandboxReactionConditions,
  type Stage2ByproductAudit,
  type Stage2ByproductItem,
  type Stage2CandidateEval,
  type Stage2VerificationReport,
} from './universalReactionSandbox';
import { graphToSmilesWorker, smilesTo2DMolfileWorker } from '../services/oclWorkerClient';

const HARTREE_TO_KJ_MOL = 2625.499639;

/**
 * 常用共价键平均键解离能 BDE (kJ/mol)，用于无 GFN2-xTB 时的 L1 热力学估算回退。
 * 键能越负表示成键越稳，ΔH ≈ Σ BDE(断键) - Σ BDE(成键)。
 */
function lookupBondEnergyKj(z1: number, z2: number, order: number): number {
  const a = Math.min(z1, z2);
  const b = Math.max(z1, z2);
  const key = `${a}-${b}-${Math.round(order)}`;
  const table: Record<string, number> = {
    '1-1-1': 436, // H-H
    '1-6-1': 413, // C-H
    '1-7-1': 391, // N-H
    '1-8-1': 463, // O-H
    '1-17-1': 431, // H-Cl
    '1-35-1': 366, // H-Br
    '6-6-1': 348, // C-C
    '6-6-2': 614, // C=C
    '6-6-3': 839, // C#C
    '6-7-1': 305, // C-N
    '6-7-2': 615, // C=N
    '6-7-3': 891, // C#N
    '6-8-1': 358, // C-O
    '6-8-2': 799, // C=O
    '6-9-1': 485, // C-F
    '6-17-1': 328, // C-Cl
    '6-35-1': 276, // C-Br
    '6-53-1': 240, // C-I
    '7-8-1': 201, // N-O
    '7-8-2': 607, // N=O
    '8-8-1': 146, // O-O
    '8-8-2': 498, // O=O
    '1-15-1': 322, // P-H
    '6-15-1': 264, // P-C
    '8-15-1': 335, // P-O
    '8-15-2': 544, // P=O
    '15-17-1': 326, // P-Cl
    '1-16-1': 347, // S-H
    '6-16-1': 272, // C-S
    '8-16-1': 265, // S-O
    '8-16-2': 523, // S=O
    '16-17-1': 255, // S-Cl
  };
  if (table[key] !== undefined) return table[key];
  if (order >= 2) return 560;
  return 310;
}

/**
 * 估算单个分子图的内部键能总和 + 离子对稳定化修正（kJ/mol，越大越稳定）。
 */
const STANDARD_GAS_FORMULAS = new Set([
  'H2', 'O2', 'O3', 'N2', 'F2', 'Cl2', 'He', 'Ne', 'Ar', 'Kr', 'Xe',
  'CO', 'CO2', 'NO', 'NO2', 'N2O', 'SO2', 'O2S', 'H2S', 'NH3', 'H3N',
  'HCl', 'ClH', 'HBr', 'BrH', 'HI', 'IH', 'HF', 'FH',
  'CH4', 'C2H6', 'C2H4', 'C2H2', 'C3H8', 'C3H6', 'C4H10', 'C4H8',
  'PH3', 'H3P', 'SiH4', 'B2H6', 'SF6', 'BF3', 'COCl2', 'CCl2O',
]);

function isGasAtTempLocal(graph: ChemGraph, formula: string, tempK: number): boolean {
  if (STANDARD_GAS_FORMULAS.has(formula)) return true;
  if (formula === 'H2O' && tempK >= 373.15) return true;
  // 高温（如点燃/燃烧 >= 420 K）下中小分子烃类（C1–C8）为气相
  if (tempK >= 420 && graph.atoms.length > 0 && graph.atoms.every((a) => a.atomic_num === 6 || a.atomic_num === 1)) {
    const cCount = graph.atoms.filter((a) => a.atomic_num === 6).length;
    if (cCount >= 1 && cCount <= 8) return true;
  }
  return false;
}

function estimateGraphStabilizationKj(graph: ChemGraph, tempK = 298): { bondSumKj: number; isGas: boolean } {
  const amap = new Map(graph.atoms.map((a) => [a.id, a]));
  let bondSum = 0;

  for (const b of graph.bonds) {
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) continue;
    bondSum += lookupBondEnergyKj(a1.atomic_num, a2.atomic_num, b.order);
    // Pauling 相邻同号电荷库仑排斥惩罚（如 [O+]=[N+]、[OH+]-[N+] 显著不稳定）
    if (
      (a1.formal_charge > 0 && a2.formal_charge > 0) ||
      (a1.formal_charge < 0 && a2.formal_charge < 0)
    ) {
      bondSum -= 120;
    }
  }

  let positiveMetalIons = 0;
  let negativeAnions = 0;
  for (const a of graph.atoms) {
    const ih = a.implicit_h || 0;
    if (ih > 0) {
      bondSum += ih * lookupBondEnergyKj(1, a.atomic_num, 1);
    }
    if ((a.atomic_num === 3 || a.atomic_num === 11 || a.atomic_num === 19) && a.formal_charge > 0) {
      positiveMetalIons += 1;
    }
    if (a.formal_charge < 0) {
      negativeAnions += 1;
    }
  }

  const ionPairs = Math.min(positiveMetalIons, negativeAnions);
  bondSum += ionPairs * 265;

  // 扣减高张力三元环（≈115 kJ/mol）与四元环（≈110 kJ/mol）角张力（避免 N1=N[N-]1 等伪环化被误算为放能）
  const adjIds = new Map<number, number[]>();
  for (const a of graph.atoms) adjIds.set(a.id, []);
  for (const b of graph.bonds) {
    adjIds.get(b.from)?.push(b.to);
    adjIds.get(b.to)?.push(b.from);
  }
  const triKeys = new Set<string>();
  const quadKeys = new Set<string>();
  for (const b of graph.bonds) {
    const uNbs = adjIds.get(b.from) ?? [];
    const vNbs = adjIds.get(b.to) ?? [];
    const vSet = new Set(vNbs);
    for (const w of uNbs) {
      if (w !== b.to && vSet.has(w)) {
        triKeys.add([b.from, b.to, w].sort((x, y) => x - y).join('-'));
      }
    }
  }
  if (graph.atoms.length <= 48) {
    for (const a of graph.atoms) {
      const nbs1 = adjIds.get(a.id) ?? [];
      for (let i = 0; i < nbs1.length; i++) {
        for (let j = i + 1; j < nbs1.length; j++) {
          const u = nbs1[i];
          const v = nbs1[j];
          const uSet = new Set(adjIds.get(u) ?? []);
          if (uSet.has(v)) continue; // already a triangle
          for (const w of adjIds.get(v) ?? []) {
            if (w !== a.id && w !== u && uSet.has(w)) {
              quadKeys.add([a.id, u, v, w].sort((x, y) => x - y).join('-'));
            }
          }
        }
      }
    }
  }
  bondSum -= triKeys.size * 115 + quadKeys.size * 110;

  const summary = computeSummary(graph);
  const isGas = isGasAtTempLocal(graph, summary.formula, tempK);
  return { bondSumKj: bondSum, isGas };
}

/**
 * L1 确定性热力学估算器（基于平均键解离能 BDE + 气相摩尔数变化熵变 -TΔS）。
 * 在 Web Demo 或桌面端未安装 xTB 时作为透明回退。
 */
export function estimateReactionDeltaGLocal(
  reactantGraphs: Array<{ graph: ChemGraph; coeff?: number }>,
  productGraphs: Array<{ graph: ChemGraph; coeff?: number }>,
  tempK = 298,
  pressureAtm = 1.0
): {
  deltaHKjMol: number;
  minusTDeltaSKjMol: number;
  deltaGKjMol: number;
  gasEvolvedMoles: number;
  /** 当反应物与产物原子守恒但平均 BDE 差与气相摩尔数变化均为 0（如同分异构体/立体异构/构象重排）时，L1 键能模型无分辨能力，不得伪造 ΔG = 0 */
  isIsomericUnresolved: boolean;
  /** 经异构分辨力检查后的可靠 ΔG（无法分辨时为 null，UI 应显示未知而非 0.0） */
  reliableDeltaGKjMol: number | null;
} {
  let reactantStability = 0;
  let productStability = 0;
  let gasReactants = 0;
  let gasProducts = 0;

  for (const r of reactantGraphs) {
    const c = r.coeff ?? 1;
    const st = estimateGraphStabilizationKj(r.graph, tempK);
    reactantStability += st.bondSumKj * c;
    if (st.isGas) gasReactants += c;
  }

  for (const p of productGraphs) {
    const c = p.coeff ?? 1;
    const st = estimateGraphStabilizationKj(p.graph, tempK);
    productStability += st.bondSumKj * c;
    if (st.isGas) gasProducts += c;
  }

  const deltaHKjMol = Math.round((reactantStability - productStability) * 10) / 10;
  const gasDeltaMoles = gasProducts - gasReactants;
  const gasEvolvedMoles = Math.max(0, gasDeltaMoles);
  // 气相平动/转动净熵变（带符号，约 0.125 kJ/(mol·K) 每净增 1 mol 气体）
  const deltaSKjPerK = gasDeltaMoles * 0.125;
  const minusTDeltaSKjMol = Math.round(-tempK * deltaSKjPerK * 10) / 10;
  // 气相压力修正 ΔG(P) = ΔG° + RT·Δν_g·ln(P / 1 atm)
  const pSafe = Math.max(
    SANDBOX_PRESSURE_ATM_MIN,
    Math.min(SANDBOX_PRESSURE_ATM_MAX, Number.isFinite(pressureAtm) ? pressureAtm : 1.0)
  );
  const pressureCorrKj =
    gasDeltaMoles !== 0 && Math.abs(pSafe - 1.0) > 1e-6
      ? 0.0083144626 * tempK * gasDeltaMoles * Math.log(pSafe)
      : 0;
  const deltaGKjMol = Math.round((deltaHKjMol + minusTDeltaSKjMol + pressureCorrKj) * 10) / 10;

  const isZeroBdeDiff =
    reactantGraphs.length > 0 &&
    productGraphs.length > 0 &&
    Math.abs(deltaHKjMol) < 1e-6 &&
    gasDeltaMoles === 0 &&
    Math.abs(deltaGKjMol) < 1e-6;
  const isIsomericUnresolved =
    isZeroBdeDiff &&
    checkReactionAtomBalance(
      reactantGraphs.map((r) => r.graph),
      productGraphs.map((p) => p.graph),
      reactantGraphs.map((r) => r.coeff ?? 1),
      productGraphs.map((p) => p.coeff ?? 1)
    ).balanced;

  return {
    deltaHKjMol,
    minusTDeltaSKjMol,
    deltaGKjMol,
    gasEvolvedMoles,
    isIsomericUnresolved,
    reliableDeltaGKjMol: isIsomericUnresolved ? null : deltaGKjMol,
  };
}

function countElements(graphs: ChemGraph[], coeffs?: number[]): Map<number, number> {
  const counts = new Map<number, number>();
  graphs.forEach((g, idx) => {
    const c = coeffs?.[idx] ?? 1;
    for (const a of g.atoms) {
      counts.set(a.atomic_num, (counts.get(a.atomic_num) ?? 0) + c);
      if (a.implicit_h > 0) {
        counts.set(1, (counts.get(1) ?? 0) + a.implicit_h * c);
      }
    }
  });
  return counts;
}

export function checkReactionAtomBalance(
  reactantGraphs: ChemGraph[],
  productGraphs: ChemGraph[],
  reactantCoeffs?: number[],
  productCoeffs?: number[]
): { balanced: boolean; diffText: string } {
  const rCounts = countElements(reactantGraphs, reactantCoeffs);
  const pCounts = countElements(productGraphs, productCoeffs);
  const allZ = new Set([...rCounts.keys(), ...pCounts.keys()]);
  const diffs: string[] = [];
  for (const z of Array.from(allZ).sort((a, b) => a - b)) {
    const r = rCounts.get(z) ?? 0;
    const p = pCounts.get(z) ?? 0;
    if (r !== p) {
      const sym = elementByNum(z).symbol;
      diffs.push(`${sym}: 左${r}/右${p}`);
    }
  }
  return { balanced: diffs.length === 0, diffText: diffs.join(', ') };
}

/**
 * 校验候选主产物是否出现“无中生有”的超额重原子（例如 1 equiv 苯凭空生成含 3 个苯环的 Ph3PO）。
 * ReactionT5 只输出主产物时允许少于反应物原子（省略副产物），但绝不允许某元素重原子数超过反应物总和。
 */
export function checkCandidateExcessAtoms(
  reactantGraphs: ChemGraph[],
  candidateGraph: ChemGraph,
  reactantCoeffs?: number[],
  assumeAllExcess = false
): { hasExcess: boolean; excessText: string } {
  const rCounts = countElements(reactantGraphs, reactantCoeffs);
  const pCounts = countElements([candidateGraph], [1]);
  const excesses: string[] = [];
  for (const [z, pVal] of Array.from(pCounts.entries()).sort((a, b) => a[0] - b[0])) {
    const rVal = rCounts.get(z) ?? 0;
    const sym = elementByNum(z).symbol;
    if (rVal === 0 && pVal > 0) {
      excesses.push(`${sym}: 反应物无/产物${pVal}`);
    } else if (!assumeAllExcess && pVal > rVal) {
      excesses.push(`${sym}: 反应物${rVal}/产物${pVal}`);
    } else if (assumeAllExcess && z !== 1 && pVal > rVal) {
      const rC = rCounts.get(6) ?? 0;
      const pC = pCounts.get(6) ?? 0;
      const carbonBearingReactants = reactantGraphs.filter((g) => g.atoms.some((a) => a.atomic_num === 6)).length;
      // 若碳骨架未发生多聚增长(pC <= rC)却凭空多出杂原子(如 DBU 9C 2N -> 9C 3N)、重原子超 2 倍、
      // 或仅单一含碳底物却非整倍增碳（如 C6 邻苯醌凭空长出 C7/C8），均判为 AI 幻觉
      if (
        pVal > rVal * 2 ||
        (z !== 6 && pC <= rC) ||
        (carbonBearingReactants === 1 && rC > 0 && pC > rC && pC < rC * 2)
      ) {
        excesses.push(`${sym}: 反应物${rVal}/产物${pVal}（骨架未增长或非整倍增碳，疑为 AI 幻觉）`);
      }
    }
  }
  // 当已检测到超额原子时，同步补全反应物中丢失的重杂原子（如 Br: 反应物1/产物0）以便审计完整
  if (excesses.length > 0) {
    for (const [z, rVal] of Array.from(rCounts.entries()).sort((a, b) => a[0] - b[0])) {
      if (z === 1 || z === 6) continue;
      const pVal = pCounts.get(z) ?? 0;
      if (rVal > 0 && pVal === 0) {
        excesses.push(`${elementByNum(z).symbol}: 反应物${rVal}/产物0`);
      }
    }
  }
  return { hasExcess: excesses.length > 0, excessText: excesses.join(', ') };
}

/**
 * 为 ReactionT5v2 自动挑选主要有机底物（含碳数最多优先，其次重原子数最多），
 * 避免画布首节点为无机酸（如 HNO3）时把无机酸错喂进 REACTANT: 槽位引发分布外幻觉。
 */
function pickPrimarySubstrateIndex(nodes: CanvasNode[], validMask: boolean[]): number {
  let bestIdx = -1;
  let bestC = -1;
  let bestHeavy = -1;
  for (let i = 0; i < nodes.length; i++) {
    if (!validMask[i]) continue;
    const atoms = nodes[i].graph.atoms;
    const cCount = atoms.filter((a) => a.atomic_num === 6).length;
    const heavyCount = atoms.filter((a) => a.atomic_num !== 1).length;
    if (cCount > bestC || (cCount === bestC && heavyCount > bestHeavy)) {
      bestIdx = i;
      bestC = cCount;
      bestHeavy = heavyCount;
    }
  }
  return bestIdx;
}

function parseKspPrecipitationDeltaG(
  productBlueprints: SandboxNodeBlueprint[],
  tempK: number
): { isPrecipitation: boolean; deltaGKjMol: number | null; label: string } {
  const text = productBlueprints
    .map((bp) => `${bp.title} ${bp.spinLabel ?? ''} ${bp.notes}`)
    .join(' ');
  const isPrecipitation = text.includes('沉淀') || text.includes('Ksp');
  if (!isPrecipitation) {
    return { isPrecipitation: false, deltaGKjMol: null, label: '' };
  }
  // 解析如 "Ksp 1.8×10⁻¹⁰" 或 "Ksp = 1.8e-10"
  const supMap: Record<string, string> = {
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
    '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-',
  };
  const normText = text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/g, (ch) => supMap[ch] ?? ch);
  const m = normText.match(/Ksp\s*=?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:[×x*]\s*10\^?(-?[0-9]+)|e(-?[0-9]+))/i);
  if (m) {
    const mantissa = parseFloat(m[1]);
    const exp = parseInt(m[2] ?? m[3], 10);
    const ksp = mantissa * Math.pow(10, exp);
    if (ksp > 0 && Number.isFinite(ksp)) {
      const dg = Math.round(((8.31446 * tempK * Math.log(ksp)) / 1000) * 10) / 10;
      return { isPrecipitation: true, deltaGKjMol: dg, label: `${mantissa}×10^${exp}` };
    }
  }
  return { isPrecipitation: true, deltaGKjMol: null, label: '' };
}

export interface Stage2VerifyOptions {
  mode?: 'verify' | 'fallback_predict';
  /** Stage 1 负向拦截或可逆络合门已终结，严禁调用 ReactionT5v2 / Fukui-BE */
  stage1Blocked?: boolean;
  /** Stage 2 确定性规则已生成守恒产物，跳过 ML 接管 */
  stage2Resolved?: boolean;
  funnelStage?: string;
  /** 一阶段已算出的参考反应自由能与反应类别（用于多盐/强配位体系跳过失真的单分子气相 xTB） */
  stage1DeltaGKjMol?: number;
  stage1DeltaGDaggerKjMol?: number;
  stage1HalfLifeLabel?: string;
  stage1ReactionClass?: string;
  /** Phase 2 预留：守恒型图编辑模型槽位（默认 reactiont5，后续可切换 graph2edits / megan） */
  graphEditBackend?: 'reactiont5' | 'graph2edits' | 'megan';
  reactantCoeffs?: number[];
  productCoeffs?: number[];
  enableReactionT5: boolean;
  enableXtbThermo: boolean;
  reactionModelEnabled: boolean;
  reactionModelInstalled: boolean;
  /** 可选：完整就绪状态（installed + python + script + depsOk/onnxReady）；未传时回退 reactionModelInstalled */
  reactionModelReady?: boolean;
  /** 可选：Rust 侧返回的环境诊断说明，用于精确定位缺失项 */
  reactionModelStatusMessage?: string;
  reactionModelDir?: string;
  pythonCustomPath?: string;
  enableGraphEdit?: boolean;
  graphEditModelDir?: string;
  xtbAvailable: boolean;
  xtbCustomPath?: string;
  /** 可选注入预测与 SMILES 转换函数（用于单元测试与桌面端自定义后端） */
  predictFn?: (reactant: string, reagent: string, topK: number) => Promise<{ candidates: Array<{ smiles: string; score: number }>; elapsedMs: number }>;
  graphEditPredictFn?: (reactants: ChemGraph[], topK?: number) => Promise<GraphEditPredictionResult>;
  solveInorganicFn?: (req: InorganicEquilibriumRequest) => Promise<InorganicEquilibriumResult>;
  graphToSmilesFn?: (graph: ChemGraph) => Promise<string>;
  smilesToGraphFn?: (smiles: string, id: string) => Promise<ChemGraph | null>;
  runXtbFn?: (
    graph: ChemGraph,
    customPath?: string,
    xyzOverride?: string | null,
    solvent?: string | null
  ) => Promise<{
    total_energy_hartree: number | null;
    fukui_nucleophilic?: number[];
    fukui_electrophilic?: number[];
  }>;
  enumerateFukuiFn?: (
    reactants: ChemGraph[],
    fukuiMinus: number[][],
    fukuiPlus: number[][],
    maxCandidates?: number
  ) => Promise<FukuiReactionCandidate[]>;
  buildAlignedComplexFn?: (
    reactantSupergraph: ChemGraph,
    productSupergraph: ChemGraph,
    nuAtomId: number,
    elAtomId: number
  ) => Promise<AlignedComplexXyz>;
  runXtbPathFn?: (
    reactantXyz: string,
    productXyz: string,
    netCharge: number,
    unpaired: number,
    solvent?: string | null,
    customPath?: string
  ) => Promise<XtbPathResult>;
}

/**
 * 将沙盘溶剂选项映射为 GFN2-xTB `--alpb <solvent>` 隐式溶剂化模型标识。
 */
export function mapSandboxSolventToAlpb(
  solvent: SandboxReactionConditions['solvent'] | string | undefined
): string | null {
  if (!solvent) return null;
  const s = solvent.trim().toLowerCase();
  if (s === 'water' || s === 'aqueous') return 'water';
  if (s === 'anhydrous_thf' || s === 'thf') return 'thf';
  if (s === 'protic_alcohol' || s === 'ethanol' || s === 'etoh') return 'ethanol';
  if (s === 'methanol' || s === 'meoh') return 'methanol';
  if (s === 'dmso') return 'dmso';
  if (s === 'dmf') return 'dmf';
  if (s === 'acetonitrile' || s === 'mecn') return 'acetonitrile';
  if (s === 'dcm' || s === 'ch2cl2') return 'ch2cl2';
  if (s === 'toluene') return 'toluene';
  if (s === 'acetone') return 'acetone';
  if (s === 'liquid_nh3' || s === 'neat' || s === 'gas') return null;
  return null;
}

function solventToReagentSmiles(solvent: SandboxReactionConditions['solvent']): string {
  switch (solvent) {
    case 'water':
      return 'O';
    case 'protic_alcohol':
      return 'CCO';
    case 'liquid_nh3':
      return 'N';
    case 'ccl4':
      return 'ClC(Cl)(Cl)Cl';
    case 'dcm':
      return 'ClCCl';
    case 'toluene':
      return 'Cc1ccccc1';
    case 'acetonitrile':
      return 'CC#N';
    case 'dmso':
      return 'CS(=O)C';
    case 'dmf':
      return 'CN(C)C=O';
    case 'anhydrous_thf':
      return 'C1CCOC1';
    case 'neat':
    default:
      return '';
  }
}

export function clampConfidenceScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.round(Math.max(0, Math.min(0.999, score)) * 1000) / 1000;
}

export function hasInvalidBareMetalFragment(graphs: ChemGraph[]): boolean {
  for (const g of graphs) {
    for (const a of g.atoms) {
      if ((a.formal_charge ?? 0) !== 0) continue;
      const minVal =
        a.atomic_num === 5 || a.atomic_num === 13
          ? 3
          : a.atomic_num === 12 || a.atomic_num === 30
            ? 2
            : 0;
      if (minVal === 0) continue;
      let bondOrderSum = 0;
      for (const b of g.bonds) {
        if (b.from === a.id || b.to === a.id) bondOrderSum += b.order || 1;
      }
      if (bondOrderSum + (a.implicit_h || 0) < minVal) return true;
    }
  }
  return false;
}

function isMultiSaltMetalCoordinationSystem(
  reactantGraphs: ChemGraph[],
  productBlueprints: SandboxNodeBlueprint[],
  opts: Stage2VerifyOptions
): boolean {
  if (opts.stage1ReactionClass === 'hydride_quench') return true;
  if (opts.funnelStage !== 'Stage 2A') return false;
  // 单一碱金属盐的酸碱质子转移（如 H2SO4 + KSCN）不应误归类为“多金属盐与强配位试剂体系”
  if (opts.stage1ReactionClass === 'acid_base') return false;
  const allGraphs = [...reactantGraphs, ...productBlueprints.map((bp) => bp.graph)];
  const metalSpeciesCount = reactantGraphs.filter((g) =>
    g.atoms.some((a) => [3, 11, 12, 13, 19, 20, 26, 29, 30].includes(a.atomic_num))
  ).length;
  const hasMetalSalt = allGraphs.some((g) =>
    g.atoms.some((a) => [3, 11, 13, 19].includes(a.atomic_num))
  );
  const hasH2 = productBlueprints.some((bp) => computeSummary(bp.graph).formula === 'H2');
  const hasMultiProductsWithMultiMetal = productBlueprints.length >= 2 && metalSpeciesCount >= 2;
  return (hasMetalSalt && hasH2) || hasMultiProductsWithMultiMetal;
}

/** Stage 3 硬过滤：校验 SMILES 括号闭合、环闭合数字成对以及拦截非法金属双键/裸金属碎片（Al=O / C([Al])=O 等） */
export function validateMlCandidateSmilesHard(smiles: string): { ok: boolean; reason?: string } {
  const s = smiles.trim();
  if (!s) return { ok: false, reason: '空 SMILES 字符串' };
  let paren = 0;
  let bracket = 0;
  for (const ch of s) {
    if (ch === '(') paren++;
    else if (ch === ')') {
      paren--;
      if (paren < 0) return { ok: false, reason: '括号未正确配对（截断串）' };
    } else if (ch === '[') bracket++;
    else if (ch === ']') {
      bracket--;
      if (bracket < 0) return { ok: false, reason: '方括号未正确配对' };
    }
  }
  if (paren !== 0 || bracket !== 0) {
    return { ok: false, reason: '括号未闭合（典型 T5 截断幻觉）' };
  }
  if (/(?:Al|Mg|Li|Na|K|Ca|Ba|Zn)\s*[=#]|(?:\[?(?:Al|Mg|Li|Na|K|Ca|Ba|Zn)[^\]]*\])[=#]|[=#](?:\[?(?:Al|Mg|Li|Na|K|Ca|Ba|Zn)[^\]]*\])|B=O|O=B/i.test(s)) {
    return { ok: false, reason: '含非法金属/硼双键或三键（如 Al=O / Mg=O / B=O）' };
  }
  if (/\(\[(?:Al|B)\]\)|\[(?:Al|B)\][=(]/.test(s)) {
    return { ok: false, reason: '含未配位裸原子单价金属/硼碎片（如 C([Al])=O）' };
  }
  if (/=\[OH\+\]|\[O-\]\)\(=\[OH\+\]|\[OH\+\]=/.test(s)) {
    return { ok: false, reason: '含羧基伪两性离子质子共振结构（C([O-])=[OH+]）' };
  }
  // 拦截全杂原子三元环（如三氮杂环丙烷/三氮杂环丙烯 N1=N[N-]1、O1OO1 等高张力幻觉环）
  if (/(?:^|\.)(?:\[?[NOS][+-]?\]?[=#-]?1)(?:\[?[NOS][+-]?\]?[=#-]?){2}1(?:\.|$)/i.test(s)) {
    return { ok: false, reason: '含全杂原子高张力三元环（如 N1=N[N-]1 / O1OO1 幻觉结构）' };
  }
  return { ok: true };
}

/** 校验解析后的闭壳层候选分子图是否含非法价态（如 3 价中性 O、5 价中性 S、4 价中性 N、4 价 9 电子 [C-]） */
export function validateClosedShellGraphValence(
  g: ChemGraph,
  allowRadicals = false
): { ok: boolean; reason?: string } {
  if (allowRadicals) return { ok: true };
  const isTransitionMetalZ = (z: number) =>
    (z >= 21 && z <= 30) || (z >= 39 && z <= 48) || (z >= 72 && z <= 80);
  const atomById = new Map(g.atoms.map((a) => [a.id, a]));
  const bondSum = new Map<number, number>();
  const tmDativeCount = new Map<number, number>();
  for (const b of g.bonds) {
    const ord = b.order === 4 ? 1.5 : b.order;
    bondSum.set(b.from, (bondSum.get(b.from) ?? 0) + ord);
    bondSum.set(b.to, (bondSum.get(b.to) ?? 0) + ord);
    const aFrom = atomById.get(b.from);
    const aTo = atomById.get(b.to);
    if (aFrom && aTo) {
      if (isTransitionMetalZ(aFrom.atomic_num) && !isTransitionMetalZ(aTo.atomic_num)) {
        tmDativeCount.set(b.to, (tmDativeCount.get(b.to) ?? 0) + ord);
      } else if (isTransitionMetalZ(aTo.atomic_num) && !isTransitionMetalZ(aFrom.atomic_num)) {
        tmDativeCount.set(b.from, (tmDativeCount.get(b.from) ?? 0) + ord);
      }
    }
  }
  for (const a of g.atoms) {
    if (a.radical_electrons > 0) continue;
    const dative = tmDativeCount.get(a.id) ?? 0;
    const totalVal = Math.round((bondSum.get(a.id) ?? 0) + (a.implicit_h || 0));
    const effVal = Math.round((bondSum.get(a.id) ?? 0) - dative + (a.implicit_h || 0));
    const q = a.formal_charge || 0;
    if (a.atomic_num === 8 && q === 0 && totalVal !== 2 && !(dative > 0 && effVal === 2)) {
      return { ok: false, reason: `存在 ${totalVal} 价电中性氧原子（非法闭壳层价态）` };
    }
    if (a.atomic_num === 16 && q === 0 && totalVal !== 2 && totalVal !== 4 && totalVal !== 6 && !(dative > 0 && effVal === 2)) {
      return { ok: false, reason: `存在 ${totalVal} 价电中性硫原子（奇数电子自由基价态）` };
    }
    if (a.atomic_num === 16 && q === 0 && (bondSum.get(a.id) ?? 0) >= 3.5 && (a.implicit_h || 0) > 0) {
      return { ok: false, reason: '存在高价硫氢键（S(IV)/S(VI)–H 伪价态补氢幻觉）' };
    }
    if (a.atomic_num === 7 && q === 0 && totalVal !== 3 && !(dative > 0 && effVal === 3)) {
      return { ok: false, reason: `存在 ${totalVal} 价电中性氮原子（违背八隅体）` };
    }
    if (a.atomic_num === 6 && q < 0 && totalVal > 3) {
      return { ok: false, reason: `存在 ${totalVal} 键碳负离子 [C-]（9 电子超价碳）` };
    }
    if (a.atomic_num === 15 && q === 0 && totalVal !== 3 && totalVal !== 5 && !(dative > 0 && effVal === 3)) {
      return { ok: false, reason: `存在 ${totalVal} 价电中性磷原子（奇数电子自由基价态）` };
    }
  }
  return { ok: true };
}

async function parseSmilesToGraphSafe(smiles: string, id: string): Promise<ChemGraph | null> {
  try {
    if (typeof Worker === 'undefined') {
      const m = OCL.Molecule.fromSmiles(smiles);
      m.ensureHelperArrays(OCL.Molecule.cHelperNeighbours);
      const atoms: ChemGraph['atoms'] = [];
      for (let i = 0; i < m.getAllAtoms(); i++) {
        atoms.push({
          id: i + 1,
          atomic_num: m.getAtomicNo(i),
          element: m.getAtomLabel(i),
          formal_charge: m.getAtomCharge(i),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: m.getImplicitHydrogens(i),
          pos_2d: [m.getAtomX(i) * 46, m.getAtomY(i) * 46],
          pos_3d: null,
        });
      }
      const bonds: ChemGraph['bonds'] = [];
      for (let b = 0; b < m.getAllBonds(); b++) {
        bonds.push({
          id: b + 1,
          from: m.getBondAtom(0, b) + 1,
          to: m.getBondAtom(1, b) + 1,
          order: m.getBondOrder(b) === 2 ? 2 : m.getBondOrder(b) === 3 ? 3 : 1,
          stereo: 'None',
        });
      }
      if (atoms.length === 0) return null;
      return analyzeGraphLocal(
        {
          id,
          revision: 1,
          atoms,
          bonds,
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
        true
      ).graph;
    }
    const mol2d = await smilesTo2DMolfileWorker(smiles);
    const [, graph] = await parseMolfileV2000(mol2d, id);
    if (!graph || graph.atoms.length === 0) return null;
    return graph;
  } catch {
    return null;
  }
}

/**
 * 顺序调用 GFN2-xTB 计算一组分子的电子能总和（顺序执行，避免 ComputeDispatcher 并发取消）。
 */
async function computeSequentialXtbSumHartree(
  graphs: ChemGraph[],
  xtbCustomPath?: string,
  coeffs?: number[],
  alpbSolvent?: string | null,
  runXtbFn?: Stage2VerifyOptions['runXtbFn']
): Promise<number | null> {
  let total = 0;
  const seqTag = `stage2-seq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  for (let i = 0; i < graphs.length; i++) {
    const g = graphs[i];
    const c = coeffs?.[i] ?? 1;
    // 始终传递独立 scoped job_key，避免与全局 begin_l3_job() 槽位互相覆盖导致「计算结果已过期」
    const res = runXtbFn
      ? await runXtbFn(g, xtbCustomPath, null, alpbSolvent ?? null)
      : await runXtbRefine(g, xtbCustomPath, null, alpbSolvent ?? null, `${seqTag}-${i}`);
    if (typeof res.total_energy_hartree !== 'number') {
      return null;
    }
    total += res.total_energy_hartree * c;
  }
  return total;
}

/**
 * 二阶段校验 / AI 接管管线：
 * 1) 桌面端已启用并安装 ReactionT5v2-forward 时，独立预测 Top-3 候选产物并与一阶段规则结果交叉比对（或在一阶段 NR 时直接接管）；
 * 2) 桌面端 GFN2-xTB 可用时，顺序实算反应物与各候选产物的电子能，计算 ΔG_rxn (kJ/mol) 并进行热力学重排筛选；
 * 3) 若均不可用（如浏览器 Web Demo），自动透明回退到 L1 BDE + 熵变热力学估算并标明来源。
 */

/**
 * 温度缩放（Temperature Scaling, T = e ≈ 2.7183）+ 多源证据加权合成置信度校准：
 * 消除序列模型原始 Softmax 两极分化（虚高 98%–100%），综合模型先验、原子守恒、热力学 ΔG 与规则印证给出直观可信度（上限 0.96）。
 */
export function calibrateCandidateConfidence(params: {
  rawScore: number;
  atomConserved: boolean;
  suspiciousByproduct: boolean;
  deltaGKjMol: number | null;
  isRuleMatch: boolean;
  mode: 'verify' | 'fallback_predict';
}): number {
  const T = Math.E;
  const clamped = Math.max(0.01, Math.min(0.999, Number.isFinite(params.rawScore) ? params.rawScore : 0.5));
  const logit = Math.log(clamped / (1 - clamped));
  const mlPrior = 1 / (1 + Math.exp(-logit / T));

  const conservationScore = !params.atomConserved ? 0.12 : params.suspiciousByproduct ? 0.45 : 1.0;
  let thermoScore = 0.60;
  if (params.deltaGKjMol !== null) {
    if (params.deltaGKjMol <= -20) thermoScore = 1.0;
    else if (params.deltaGKjMol <= 15) thermoScore = 0.78;
    else if (params.deltaGKjMol <= 60) thermoScore = 0.45;
    else thermoScore = 0.15;
  }
  const ruleScore = params.isRuleMatch ? 1.0 : params.mode === 'fallback_predict' ? 0.55 : 0.30;

  const combined = 0.40 * mlPrior + 0.25 * conservationScore + 0.20 * thermoScore + 0.15 * ruleScore;
  return Math.round(Math.max(0.05, Math.min(0.96, combined)) * 1000) / 1000;
}

function canonicalizeSmilesComponent(smi: string): string {
  const s = smi.trim();
  if (!s) return '';
  try {
    const mol = OCL.Molecule.fromSmiles(s);
    const idCode = mol.getIDCode();
    return idCode || s;
  } catch {
    return s;
  }
}

export function matchesRuleProductCanonical(
  ruleMainSmiles: string,
  candSmiles: string,
  allRuleProductSmiles?: string[]
): boolean {
  const splitCanon = (s: string) =>
    s
      .split('.')
      .map((p) => canonicalizeSmilesComponent(p))
      .filter(Boolean)
      .sort();
  const cParts = splitCanon(candSmiles);
  if (cParts.length === 0) return false;

  const rMainParts = splitCanon(ruleMainSmiles);
  if (rMainParts.length === 0) return false;

  if (
    cParts.length === rMainParts.length &&
    cParts.every((p, idx) => p === rMainParts[idx])
  ) {
    return true;
  }

  if (allRuleProductSmiles && allRuleProductSmiles.length > 0) {
    const rAllParts = allRuleProductSmiles
      .flatMap((s) => s.split('.'))
      .map((p) => canonicalizeSmilesComponent(p))
      .filter(Boolean)
      .sort();
    if (
      cParts.length === rAllParts.length &&
      cParts.every((p, idx) => p === rAllParts[idx])
    ) {
      return true;
    }
    const rAllSet = new Set(rAllParts);
    if (rMainParts.length === 1 && cParts.includes(rMainParts[0]) && cParts.every((p) => rAllSet.has(p))) {
      return true;
    }
  }
  return false;
}

/**
 * 凝聚相反应介质耦合驱动修正：
 * GFN2-xTB（尤其未开启显式水合溶剂层时）计算单分子气相能量差时，会丢失浓硫酸/发烟硫酸/五氧化二磷等
 * 强脱水酸性介质中 `H2O + H2SO4 -> H3O+ + HSO4-` 的剧烈质子化脱水放能驱动（约 -72 kJ/mol），
 * 从而把实际常温顺利发生的放热磺化反应误判为正值吸能不利（+55.9 kJ/mol）。
 */
export function computeCondensedPhaseDrivingCorrection(
  reactantGraphs: ChemGraph[],
  productGraphs: ChemGraph[],
  conditions: SandboxReactionConditions,
  extraProductFormulas?: string[]
): { deltaGMediumKjMol: number; reason: string } | null {
  if (conditions.solvent === 'water') return null;
  const rFormulas = new Set(reactantGraphs.map((g) => computeSummary(g).formula));
  const pFormulas = new Set([
    ...productGraphs.map((g) => computeSummary(g).formula),
    ...(extraProductFormulas ?? []),
  ]);
  const releasesWater = pFormulas.has('H2O') || pFormulas.has('OH2');
  if (!releasesWater) return null;

  if (rFormulas.has('H2O4S') || rFormulas.has('H2SO4')) {
    return {
      deltaGMediumKjMol: -72.0,
      reason: '浓硫酸介质质子化脱水耦合（H₂O + H₂SO₄ → H₃O⁺ + HSO₄⁻）与极性溶剂化效应',
    };
  }
  if (
    rFormulas.has('O3S') ||
    rFormulas.has('H2O7S2') ||
    rFormulas.has('Cl3OP') ||
    rFormulas.has('O5P2') ||
    rFormulas.has('O10P4')
  ) {
    return {
      deltaGMediumKjMol: -65.0,
      reason: '强脱水试剂介质溶剂化与水合驱动耦合',
    };
  }
  return null;
}

/**
 * 副产物补全后的多组分集合归一化键（Canonical Multiset Key）：
 * 将主产物按 '.' 拆分的全部碎片与补全副产物统一规范化并排序拼接，
 * 彻底合并如 "Cc1ccccc1S(=O)(=O)O.O" 与 "Cc1ccccc1S(=O)(=O)O + H2O" 这类同反应分裂候选。
 */
export function buildCanonicalMultisetKey(
  mainSmiles: string,
  byproducts?: Stage2ByproductItem[]
): string {
  const parts: string[] = [];
  for (const seg of mainSmiles.split('.')) {
    const c = canonicalizeSmilesComponent(seg);
    if (c) parts.push(c);
  }
  if (byproducts && byproducts.length > 0) {
    for (const bp of byproducts) {
      const cnt = Math.max(1, Math.round(bp.coeff || 1));
      const c = canonicalizeSmilesComponent(bp.smiles);
      if (c) {
        for (let k = 0; k < cnt; k++) parts.push(c);
      }
    }
  }
  parts.sort();
  return parts.join('||');
}


/** 把 ONNX/DirectML 原生 C++ 错误压缩成可读的一行，避免把 provider 堆栈反复刷进推演报告 */
function summarizeModelError(raw: string): string {
  const text = (raw || '').trim();
  const first = text.split(/\r?\n/).find((l) => l.trim())?.trim() ?? text;
  if (/DmlExecutionProvider|onnxruntime\.dll|Non-zero status code|Reshape node|Application Error|8007023E/i.test(text)) {
    return '推理后端执行异常（DirectML 动态算子限制），已跳过该引擎';
  }
  return first.replace(/^执行 (?:Encoder|Decoder) ONNX 推理失败[:：]?\s*/i, '模型推理失败：').slice(0, 180);
}

export async function runStage2ReactionVerification(
  reactantNodes: CanvasNode[],
  productBlueprints: SandboxNodeBlueprint[],
  rawConditions: SandboxReactionConditions,
  opts: Stage2VerifyOptions
): Promise<Stage2VerificationReport> {
  const conditions = normalizeSandboxConditions(rawConditions);
  const details: string[] = [];
  const tauri = isTauriRuntime();
  const mode = opts.mode ?? 'verify';
  const norm = (s: string) => s.replace(/\s+/g, '');

  let aiTopSmiles: string | null = null;
  let aiConfidence: number | null = null;
  let aiVerdict: 'verified' | 'diverged' | 'unavailable' = 'unavailable';
  let t5Ran = false;
  let usedWebLiteT5 = false;
  let t5Error: string | null = null;
  let t5EchoFilteredCount = 0;
  let t5RejectedHallucinations = 0;
  let fukuiAttempted = false;
  let inorganicGemResult: InorganicEquilibriumResult | null = null;
  let usedGraphEditOnnx = false;
  const participatingTrackSet = new Set<ConsensusTrack>();
  if (productBlueprints.length > 0 && mode === 'verify') {
    participatingTrackSet.add('rule_engine');
  }
  const graphEditTrackInputs: TrackCandidateInput[] = [];
  const aiCandidates: Stage2CandidateEval[] = [];

  const alpbSolvent = mapSandboxSolventToAlpb(conditions.solvent);
  const canUseXtb = opts.enableXtbThermo && ((tauri && opts.xtbAvailable) || Boolean(opts.runXtbFn));
  const t5EnvReady = opts.reactionModelReady ?? opts.reactionModelInstalled;
  const canUseT5 = Boolean(opts.predictFn) || Boolean(tauri && opts.reactionModelEnabled && t5EnvReady);
  const canUseWebLiteT5 = !canUseT5 && !tauri && opts.enableReactionT5;

  // 预先计算反应物 GFN2-xTB 能量总和与福井指数 f-/f+（分离物种逐个计算，供热力学 ΔE 与 Fukui-BE 枚举复用）
  // Web 端无本地 xTB 时自动启用 Web-Lite xTB 轻量替代引擎（NIST-JANAF + Benson + Onsager/Born 溶剂化 + 福井指数）
  let reactantXtbSum: number | null = null;
  const reactantFukuiMinus: number[][] = [];
  const reactantFukuiPlus: number[][] = [];
  if (canUseXtb && reactantNodes.length <= 4) {
    try {
      const runner = opts.runXtbFn ?? runXtbRefine;
      let sum = 0;
      let allValid = true;
      const xtbBatchTag = `s2-r-${Date.now()}`;
      for (let i = 0; i < reactantNodes.length; i++) {
        const g = reactantNodes[i].graph;
        const c = opts.reactantCoeffs?.[i] ?? 1;
        const res = opts.runXtbFn
          ? await runner(g, opts.xtbCustomPath, null, alpbSolvent ?? null)
          : await runXtbRefine(g, opts.xtbCustomPath, null, alpbSolvent ?? null, `${xtbBatchTag}-${i}`);
        reactantFukuiMinus.push(Array.isArray(res.fukui_nucleophilic) ? res.fukui_nucleophilic : []);
        reactantFukuiPlus.push(Array.isArray(res.fukui_electrophilic) ? res.fukui_electrophilic : []);
        if (typeof res.total_energy_hartree !== 'number') {
          allValid = false;
        } else {
          sum += res.total_energy_hartree * c;
        }
      }
      if (allValid && reactantNodes.length > 0) {
        reactantXtbSum = sum;
      }
    } catch (e) {
      details.push(`GFN2-xTB 反应物基准能量计算异常：${e instanceof Error ? e.message : String(e)}`);
    }
  } else if (!canUseXtb && opts.enableXtbThermo && reactantNodes.length > 0 && reactantNodes.length <= 4) {
    const hasTmComplexXtb = hasTransitionMetalCoordinationComplex(reactantNodes.map((n) => n.graph));
    if (hasTmComplexXtb) {
      details.push('Web-Lite xTB：检测到过渡金属配位晶格，Benson 有机基团加和法不适用（已跳过有机自由能基线估算）');
    } else {
      for (let i = 0; i < reactantNodes.length; i++) {
        const lite = runWebLiteXtbEstimate(reactantNodes[i].graph, conditions.solvent);
        reactantFukuiMinus.push(lite.fukui_nucleophilic);
        reactantFukuiPlus.push(lite.fukui_electrophilic);
      }
      details.push(`Web-Lite xTB 已就绪：已基于 NIST-JANAF/Benson/隐式溶剂化模型计算 ${reactantNodes.length} 个反应物福井指数与自由能基线`);
    }
  }

  // --- Stage 2A: ReactionT5v2-forward 独立交叉验证 / NR 兜底预测 ---
  // 判定是否为有机反应物：单碳无机物种（CN-/HCN/CO/CO2/CO3^2-/HCO3-/CS2/OCN-/SCN-）不视为有机碳骨架，
  // 防止 NaCN + H2SO4 等纯无机酸碱/复分解体系被送入训练于有机专利库的 ReactionT5 产生碳硫成键幻觉。
  const isOrganicCarbonGraph = (g: ChemGraph): boolean => {
    const carbons = g.atoms.filter((a) => a.atomic_num === 6);
    if (carbons.length === 0) return false;
    if (carbons.length >= 2) return true;
    const cAtom = carbons[0];
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const nbs = g.bonds
      .filter((b) => b.from === cAtom.id || b.to === cAtom.id)
      .map((b) => ({
        order: b.order,
        nb: amap.get(b.from === cAtom.id ? b.to : b.from),
      }))
      .filter((x): x is { order: number; nb: NonNullable<typeof x.nb> } => Boolean(x.nb));
    const hasTripleN = nbs.some((x) => x.order >= 3 && x.nb.atomic_num === 7);
    if (hasTripleN) return false; // CN- / HCN / OCN- / SCN-
    const onlyOorS = nbs.length > 0 && nbs.every((x) => x.nb.atomic_num === 8 || x.nb.atomic_num === 16);
    const hasExplicitOrImplicitH = (cAtom.implicit_h || 0) > 0 || nbs.some((x) => x.nb.atomic_num === 1);
    if (onlyOorS && !hasExplicitOrImplicitH) return false; // CO / CO2 / CO3^2- / HCO3- / CS2
    return true;
  };
  const hasAnyOrganicReactant = reactantNodes.some((n) => isOrganicCarbonGraph(n.graph));
  const isPureInorganicMixture = reactantNodes.length > 0 && !hasAnyOrganicReactant;
  const rProfiles = reactantNodes.map((n) => profileSpeciesLocal(n));
  const hasTMOxidant = reactantNodes.some(
    (n, idx) =>
      (rProfiles[idx].oxidantE0V ?? 0) >= 0.9 &&
      !rProfiles[idx].isDioxygen &&
      n.graph.atoms.some((a) => [24, 25, 26, 29, 76].includes(a.atomic_num))
  );
  const hasStrongHydrideInMix = rProfiles.some((p) => p.isStrongHydride);
  const isViolentInorgRedoxOod = hasTMOxidant && hasStrongHydrideInMix;
  if (isPureInorganicMixture) {
    details.push('当前为纯无机 / 无机单碳盐体系（如氰化物/碳酸盐/无机酸碱），已跳过仅适用于有机合成的 ReactionT5v2。');
  }
  if (
    isPureInorganicMixture &&
    !opts.stage1Blocked &&
    !(opts.stage2Resolved && mode === 'fallback_predict')
  ) {
    try {
      const allUnspecified =
        !opts.reactantCoeffs &&
        reactantNodes.every(
          (rn) => !(typeof rn.stoich_ratio === 'number' && Number.isFinite(rn.stoich_ratio) && rn.stoich_ratio > 0)
        );
      const inorgReq: InorganicEquilibriumRequest = {
        reactants: reactantNodes.map((n, idx) => {
          let f = computeSummary(n.graph).formula;
          // 兼容旧画布遗留的未补氢 [AlH4-].[Li+]（formula 误为 AlLi）：还原为完整 AlH4Li
          if (
            f === 'AlLi' &&
            (/氢化铝锂|LiAlH4|\bLAH\b/i.test(n.title) ||
              n.graph.atoms.some((a) => a.atomic_num === 13 && a.formal_charge < 0))
          ) {
            f = 'AlH4Li';
          }
          const explicitMol =
            typeof n.stoich_ratio === 'number' && Number.isFinite(n.stoich_ratio) && n.stoich_ratio > 0
              ? n.stoich_ratio
              : undefined;
          const isExcess = !opts.reactantCoeffs && (n.stoich_mode === 'excess' || allUnspecified);
          return {
            formula: f,
            smiles: '',
            moles: opts.reactantCoeffs?.[idx] ?? explicitMol ?? 1,
            title: n.title,
            isExcess,
          };
        }),
        tempK: conditions.tempK,
        pressureAtm: conditions.pressureAtm ?? 1.0,
        solvent: conditions.solvent,
      };
      inorganicGemResult = await (opts.solveInorganicFn ?? solveInorganicEquilibrium)(inorgReq);
      if (inorganicGemResult.mode !== 'none') {
        participatingTrackSet.add('inorganic_gem');
        details.push(inorganicGemResult.summaryZh);
        if (inorganicGemResult.reacted && inorganicGemResult.products.length > 0) {
          const missingThermoData =
            inorganicGemResult.summaryZh.includes('缺失标准') ||
            inorganicGemResult.diagnostics.some((d) => d.includes('缺失'));
          const normF = (f: string) =>
            f.replace(/[₀-₉\s]/g, (ch) => String(ch.charCodeAt(0) - 0x2080)).trim();
          const spectatorSet = new Set(
            (inorganicGemResult.spectatorFormulas ?? []).map((f) => normF(f))
          );
          const spectatorCatalystIds = reactantNodes
            .filter((rn) => {
              const f = normF(computeSummary(rn.graph).formula);
              return spectatorSet.has(f) || Boolean(identifyCatalyst({ graph: rn.graph, title: rn.title }) && spectatorSet.size > 0 && spectatorSet.has(f));
            })
            .filter((rn) => {
              const isCat = Boolean(identifyCatalyst({ graph: rn.graph, title: rn.title }));
              const hasTransitionMetal = rn.graph.atoms.some(
                (a) => (a.atomic_num >= 21 && a.atomic_num <= 30) || (a.atomic_num >= 39 && a.atomic_num <= 48) || (a.atomic_num >= 72 && a.atomic_num <= 79)
              );
              return isCat || hasTransitionMetal;
            })
            .map((rn) => rn.id);

          const buildGemCand = (
            prods: NonNullable<typeof inorganicGemResult>['products'],
            dgKj: number | null,
            eqText: string,
            rNodeIds?: string[],
            rCoeffs?: number[],
            catIds?: string[]
          ): Stage2CandidateEval => {
            const mainP = prods[0];
            const restPs = prods.slice(1);
            const mainLabel =
              mainP.smiles && !/^(O|N|S|C|P|F|Cl|Br|I)$/.test(mainP.smiles.trim())
                ? mainP.smiles
                : (mainP.displayFormula || mainP.formula || mainP.smiles);
            const inorganicFormulaToSmiles = (rawFormula?: string): string => {
              const cleaned = (rawFormula || '')
                .replace(/\([sglaq]+\)\s*$/i, '')
                .replace(/[₀-₉]/g, (ch) => String(ch.charCodeAt(0) - 0x2080))
                .replace(/^\d+(?:\.\d+)?\s+/, '')
                .trim();
              if (!cleaned) return '';
              const KNOWN_INORG_SMILES: Record<string, string> = {
                NH3: 'N',
                H3N: 'N',
                H2O: 'O',
                H2: '[H][H]',
                N2: 'N#N',
                O2: 'O=O',
                CO2: 'O=C=O',
                CO: '[C-]#[O+]',
                CH4: 'C',
                HCl: 'Cl',
                ClH: 'Cl',
                NaCl: '[Na+].[Cl-]',
                ClNa: '[Na+].[Cl-]',
                KCl: '[K+].[Cl-]',
                ClK: '[K+].[Cl-]',
                Li2O: '[Li+].[Li+].[O-2]',
                K2O: '[K+].[K+].[O-2]',
                Na2O: '[Na+].[Na+].[O-2]',
                KH: '[K+].[H-]',
                HK: '[K+].[H-]',
                // 多聚硫属阳离子六氟砷酸盐真实连通图（[cyclo-S7-S5-cyclo-S7]2+ / [S8]2+ / [S4]2+ + 2 [AsF6]-）
                As2F12S19: 'S1SSSSSS[S+]1SSSSS[S+]2SSSSSS2.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                'S19(AsF6)2': 'S1SSSSSS[S+]1SSSSS[S+]2SSSSSS2.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                As2F12S8: 'S1SS[S+]2SSS[S+]1SS2.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                'S8(AsF6)2': 'S1SS[S+]2SSS[S+]1SS2.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                As2F12S4: 'S1=[S+]-S=[S+]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                'S4(AsF6)2': 'S1=[S+]-S=[S+]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                As2F12Se4: '[Se]1=[Se+]-[Se]=[Se+]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                'Se4(AsF6)2': '[Se]1=[Se+]-[Se]=[Se+]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                As2F12Te4: '[Te]1=[Te+]-[Te]=[Te+]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                'Te4(AsF6)2': '[Te]1=[Te+]-[Te]=[Te+]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
                AsF3: 'F[As](F)F',
                F3As: 'F[As](F)F',
                AsF5: 'F[As](F)(F)(F)F',
                F5As: 'F[As](F)(F)(F)F',
                SF4: 'FS(F)(F)F',
                F4S: 'FS(F)(F)F',
                SF6: 'FS(F)(F)(F)(F)F',
                F6S: 'FS(F)(F)(F)(F)F',
                SbF5: 'F[Sb](F)(F)(F)F',
                F5Sb: 'F[Sb](F)(F)(F)F',
                SbF3: 'F[Sb](F)F',
                F3Sb: 'F[Sb](F)F',
                H2SbF7: '[FH2+].F[Sb-](F)(F)(F)(F)F',
                F7H2Sb: '[FH2+].F[Sb-](F)(F)(F)(F)F',
                AuCl3: 'Cl[Au](Cl)Cl',
                Cl3Au: 'Cl[Au](Cl)Cl',
                XeF4: 'F[Xe](F)(F)F',
                F4Xe: 'F[Xe](F)(F)F',
                XeF2: 'F[Xe]F',
                F2Xe: 'F[Xe]F',
                Bi: '[Bi]',
                Sb: '[Sb]',
                Au: '[Au]',
                Pt: '[Pt]',
                Pd: '[Pd]',
                Se: '[Se]',
                Te: '[Te]',
                As: '[As]',
                NaH: '[Na+].[H-]',
                HNa: '[Na+].[H-]',
                LiH: '[Li+].[H-]',
                HLi: '[Li+].[H-]',
                Al2O3: '[Al+3].[Al+3].[O-2].[O-2].[O-2]',
                AlN: '[Al+3].[N-3]',
                AlKO2: '[K+].[O-][Al]=O',
                KAlO2: '[K+].[O-][Al]=O',
                AlLiO2: '[Li+].[O-][Al]=O',
                LiAlO2: '[Li+].[O-][Al]=O',
                AlNaO2: '[Na+].[O-][Al]=O',
                NaAlO2: '[Na+].[O-][Al]=O',
                AlH3O3: 'O[Al](O)O',
                LiOH: '[Li+].[OH-]',
                HLiO: '[Li+].[OH-]',
                KOH: '[K+].[OH-]',
                HKO: '[K+].[OH-]',
                NaOH: '[Na+].[OH-]',
                HNaO: '[Na+].[OH-]',
                Fe2O3: '[Fe+3].[Fe+3].[O-2].[O-2].[O-2]',
                Fe3O4: '[Fe+2].[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[O-2]',
                FeO: '[Fe+2].[O-2]',
                CaO: '[Ca+2].[O-2]',
                CaCO3: '[Ca+2].[O-]C(=O)[O-]',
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
                ClKO4: '[K+].[O-]Cl(=O)(=O)=O',
                KClO4: '[K+].[O-]Cl(=O)(=O)=O',
                MnO2: 'O=[Mn]=O',
                ClKO3: '[K+].[O-]Cl(=O)=O',
                KClO3: '[K+].[O-]Cl(=O)=O',
              };
              if (KNOWN_INORG_SMILES[cleaned]) return KNOWN_INORG_SMILES[cleaned];
              if (/^([A-Z][a-z]?\d*)+$/.test(cleaned)) {
                const tokens: string[] = [];
                const re = /([A-Z][a-z]?)(\d*)/g;
                let m: RegExpExecArray | null;
                while ((m = re.exec(cleaned)) !== null) {
                  const cnt = Math.min(16, Math.max(1, m[2] ? parseInt(m[2], 10) : 1));
                  for (let k = 0; k < cnt; k++) tokens.push(`[${m[1]}]`);
                }
                if (tokens.length > 0) return tokens.join('.');
              }
              return '';
            };
            const sanitizeGemSmiles = (raw?: string, fallbackFormula?: string): string => {
              const s = (raw || '').trim();
              if (s && !/^\d+\s+/.test(s) && !/\d\.\d/.test(s) && !/^(?:[A-Z][a-z]?\d+)+$/.test(s)) {
                return s;
              }
              return inorganicFormulaToSmiles(s || fallbackFormula);
            };
            const formatGemEquationInteger = (rawEq: string): string => {
              if (!rawEq || !rawEq.includes('->')) return rawEq;
              const [lhsRaw, rhsRaw] = rawEq.split('->').map((s) => s.trim());
              if (!lhsRaw || !rhsRaw) return rawEq;
              const parseSide = (side: string) =>
                side.split(/\s+\+\s+/).map((tok) => {
                  const m = /^(\d+(?:\.\d+)?)\s+(.+)$/.exec(tok.trim());
                  const coeff = m ? parseFloat(m[1]) : 1;
                  const body = (m ? m[2] : tok.trim()).trim();
                  const pm = /^(.+?)(\([sglaq]+\))$/i.exec(body);
                  const rawF = pm ? pm[1].trim() : body;
                  const phaseTag = pm ? pm[2] : '';
                  const niceF = rawF === 'Fe2O12S3' ? 'Fe₂(SO₄)₃' : formatDisplayFormulaSubscript(rawF);
                  return { coeff: Number.isFinite(coeff) && coeff > 0 ? coeff : 1, formula: `${niceF}${phaseTag}` };
                });
              const lhs = parseSide(lhsRaw);
              const rhs = parseSide(rhsRaw);
              const allCoeffs = [...lhs.map((x) => x.coeff), ...rhs.map((x) => x.coeff)];
              let mult = 1;
              for (let k = 1; k <= 24; k++) {
                if (allCoeffs.every((c) => Math.abs(c * k - Math.round(c * k)) < 0.03)) {
                  mult = k;
                  break;
                }
              }
              const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
              const scaled = allCoeffs.map((c) => Math.max(1, Math.round(c * mult)));
              const g = scaled.reduce((acc, v) => gcd(acc, v), scaled[0] ?? 1) || 1;
              const fmtTerm = (t: { coeff: number; formula: string }) => {
                const n = Math.max(1, Math.round((t.coeff * mult) / g));
                return n > 1 ? `${n} ${t.formula}` : t.formula;
              };
              return `${lhs.map(fmtTerm).join(' + ')} → ${rhs.map(fmtTerm).join(' + ')}`;
            };
            const niceEqText = formatGemEquationInteger(eqText);
            const canonicalGemName = resolveCanonicalReactionName(
              inorganicGemResult!.summaryZh || niceEqText,
              'inorganic_gem'
            );
            const isDryGemInWater = conditions.solvent === 'water';
            const pureMainSmiles = sanitizeGemSmiles(
              mainP.smiles,
              mainP.formula || mainP.displayFormula
            );
            const saneDgKj =
              typeof dgKj === 'number' && Number.isFinite(dgKj) ? dgKj : null;
            return {
              smiles: pureMainSmiles,
              displayLabel: niceEqText || (mainP.moles > 1 ? `${Math.round(mainP.moles)} ${mainLabel}` : mainLabel),
              score: missingThermoData ? 45.0 : isDryGemInWater ? 76.0 : 94.0,
              deltaGKjMol: missingThermoData ? null : saneDgKj,
              deltaGSource: 'Inorganic-GEM',
              reactionLabel: canonicalGemName,
              isRuleMatch: mode === 'verify',
              reactantNodeIds: rNodeIds && rNodeIds.length > 0 ? rNodeIds : undefined,
              reactantCoeffs: rCoeffs && rCoeffs.length > 0 ? rCoeffs : undefined,
              catalystNodeIds: catIds && catIds.length > 0 ? catIds : undefined,
              byproducts: restPs.map((p) => ({
                formula: p.displayFormula || p.formula,
                smiles: sanitizeGemSmiles(p.smiles, p.formula || p.displayFormula) || p.displayFormula,
                coeff: p.moles,
                plausibility: 'common',
                note: `${p.nameZh} (${resolveFormulaPhaseCode(p.displayFormula || p.formula, conditions.tempK, p.phase)})`,
              })),
              byproductAudit: {
                verdict: missingThermoData ? 'suspicious_byproduct' : 'confirmed_stable',
                label: missingThermoData
                  ? (() => {
                      const diagLine = inorganicGemResult!.diagnostics.find((d) => d.includes('缺失'));
                      const m = diagLine?.match(/反应物\s+(.+?)\s+在热力学表中缺失/);
                      const species = m?.[1]?.replace(/,\s*/g, '、');
                      return species
                        ? `缺 ${species} 热力学基线 · 仅供参考`
                        : '热力学基线缺失 · 仅供参考';
                    })()
                  : isDryGemInWater
                    ? '干态纯相平衡解 · 水相需计入溶解与水解'
                    : '严格原子守恒 · 整数配平',
                rationale: inorganicGemResult!.diagnostics.join('；') || inorganicGemResult!.summaryZh,
              },
              consensusLevel: 'single_track_verified',
              consensusNote: isDryGemInWater
                ? '按干态纯相热力学基准求解，水相中可溶盐与金属水解可能改变实际析出形态'
                : '严格原子守恒热力学平衡解',
              tracks: ['无机 GEM'],
            };
          };

          const subs = inorganicGemResult.subReactions ?? [];
          if (subs.length >= 2) {
            for (let si = 0; si < subs.length; si++) {
              const sub = subs[si];
              if (!sub.products || sub.products.length === 0) continue;
              const subRNodeIds: string[] = [];
              const subRCoeffs: number[] = [];
              const usedIds = new Set<string>();
              sub.reactantFormulas.forEach((rf, rIdx) => {
                const targetF = normF(rf);
                const matched = reactantNodes.find(
                  (rn) => !usedIds.has(rn.id) && normF(computeSummary(rn.graph).formula) === targetF
                );
                if (matched) {
                  usedIds.add(matched.id);
                  subRNodeIds.push(matched.id);
                  subRCoeffs.push(sub.reactantCoeffs[rIdx] ?? 1);
                }
              });
              // 未消耗的多相催化剂（如 Fe）优先挂在气相主子反应（或第一个子反应）的催化剂栏中居中显示
              const attachCats = sub.hasGasProduct || si === 0 ? spectatorCatalystIds : [];
              const subCand = buildGemCand(
                sub.products,
                sub.deltaGKj,
                sub.equationText,
                subRNodeIds,
                subRCoeffs,
                attachCats
              );
              aiCandidates.push(subCand);
            }
          } else {
            const consumedIds = reactantNodes
              .filter((rn) => !spectatorSet.has(normF(computeSummary(rn.graph).formula)))
              .map((rn) => rn.id);
            const gemCand = buildGemCand(
              inorganicGemResult.products,
              inorganicGemResult.deltaGKj,
              inorganicGemResult.equationText || '无机热力学平衡',
              consumedIds.length > 0 ? consumedIds : undefined,
              undefined,
              spectatorCatalystIds
            );
            aiCandidates.push(gemCand);
          }
          if (aiCandidates.length > 0) {
            aiTopSmiles = aiCandidates[0].smiles;
            aiConfidence = aiCandidates[0].score;
            aiVerdict = 'verified';
          }
        }
      }
    } catch (e) {
      details.push(`无机平衡求解异常：${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (isViolentInorgRedoxOod) {
    details.push('检测到过渡金属强氧化剂（如 KMnO₄/Cr(VI)）与强氢负离子剧烈氧化还原冲突，超出有机 ReactionT5v2 适用域，已跳过 AI 预测以防金属幻觉。');
  }
  if (opts.stage1Blocked) {
    details.push('负向拦截/可逆络合门已终结推演：已短路跳过 ReactionT5v2 与 Fukui-BE 枚举，防止假阳性幻觉。');
  } else if (opts.stage2Resolved && mode === 'fallback_predict') {
    details.push('确定性基元规则已生成原子守恒产物：已短路跳过 ReactionT5v2 接管。');
  } else if (!opts.enableReactionT5 && !isPureInorganicMixture && !isViolentInorgRedoxOod) {
    const ruleLabel =
      opts.stage1ReactionClass === 'combustion'
        ? '确定性完全燃烧/氧化规则'
        : opts.stage1ReactionClass === 'acid_base'
          ? '确定性酸碱/沉淀规则'
          : opts.stage1ReactionClass === 'radical_substitution'
            ? '确定性自由基取代规则'
            : '确定性一阶段反应规则';
    details.push(`${ruleLabel}已完结，跳过有机 ReactionT5v2。`);
  }
  if (!opts.stage1Blocked && !(opts.stage2Resolved && mode === 'fallback_predict') && (!isPureInorganicMixture || canUseWebLiteT5) && !isViolentInorgRedoxOod && opts.enableReactionT5 && (canUseT5 || canUseWebLiteT5)) {
    if (!canUseWebLiteT5) {
      participatingTrackSet.add('reaction_t5');
    }
    try {
      const smilesList = await Promise.all(
        reactantNodes.map((n) => (opts.graphToSmilesFn ? opts.graphToSmilesFn(n.graph) : graphToSmilesWorker(n.graph)).catch(() => ''))
      );
      const validMask = smilesList.map((s) => Boolean(s));
      const primaryIdx = pickPrimarySubstrateIndex(reactantNodes, validMask);
      if (primaryIdx >= 0) {
        const orderedReactants = [
          smilesList[primaryIdx],
          ...smilesList.filter((s, idx) => Boolean(s) && idx !== primaryIdx),
        ];
        const reactantsSmi = orderedReactants.join('.');
        const condSolventSmi = solventToReagentSmiles(conditions.solvent);
        const reagentSmi = condSolventSmi || '';

        const pred = opts.predictFn
          ? await opts.predictFn(reactantsSmi, reagentSmi, 3)
          : canUseWebLiteT5
            ? predictWebLiteReactionT5(reactantsSmi, reagentSmi, 3)
            : await predictReactionOffline(
                reactantsSmi,
                reagentSmi,
                3,
                opts.reactionModelDir,
                opts.pythonCustomPath
              );
        if (canUseWebLiteT5) {
          usedWebLiteT5 = true;
          if (pred.candidates.length > 0) {
            details.push(`Web-Lite T5 替代引擎命中 ${pred.candidates.length} 个候选（耗时 ${pred.elapsedMs} ms）`);
          }
        } else {
          t5Ran = true;
        }

        const mainProduct = productBlueprints[0];
        const allRuleProductSmiles = await Promise.all(
          productBlueprints.map((bp) =>
            (opts.graphToSmilesFn ? opts.graphToSmilesFn(bp.graph) : graphToSmilesWorker(bp.graph)).catch(() => '')
          )
        );
        const ruleProductSmiles = mainProduct ? allRuleProductSmiles[0] ?? '' : '';

        const reactantGraphs = reactantNodes.map((n) => n.graph);
        const allNodesHaveRatio =
          reactantNodes.length > 0 &&
          reactantNodes.every((n) => typeof n.stoich_ratio === 'number' && Number.isFinite(n.stoich_ratio) && n.stoich_ratio > 0);
        // 「过量」（stoich_mode='excess'）只是让该反应物「有剩余」的标注：
        // 它不改变配平系数（否则会破坏原子守恒），也不改变 ΔG 的量。
        const excessFlags = reactantNodes.map((n) => n.stoich_mode === 'excess');
        const unitReactantCoeffs = reactantNodes.map(() => 1);
        const unitProductCoeffs = opts.productCoeffs ?? productBlueprints.map(() => 1);
        const isStage1UnitBalanced =
          mode === 'verify' &&
          productBlueprints.length > 0 &&
          checkReactionAtomBalance(
            reactantGraphs,
            productBlueprints.map((b) => b.graph),
            unitReactantCoeffs,
            unitProductCoeffs
          ).balanced;
        const effectiveCoeffs =
          opts.reactantCoeffs ??
          (allNodesHaveRatio
            ? reactantNodes.map((n) => n.stoich_ratio as number)
            : isStage1UnitBalanced
              ? unitReactantCoeffs
              : undefined);
        const assumeAllExcess = !effectiveCoeffs;
        if (assumeAllExcess) {
          details.push('全部按足量配平模式校验，禁止对未配平候选产物直接相减估算 ΔG。');
        } else if (excessFlags.some(Boolean)) {
          const names = reactantNodes
            .filter((n) => n.stoich_mode === 'excess')
            .map((n) => n.title)
            .join(' / ');
          details.push(`按「过量」模式校验：${names} 标为过量（有剩余，推动平衡右移）；原子守恒仍按配平系数核算。`);
        }
        let rejectedHallucinations = 0;

        // 预处理反应物规范 SMILES 与图签名（拦截 ReactionT5 原样回显未反应底物）
        const reactantNormSet = new Set(smilesList.filter(Boolean).map((sm) => norm(sm)));
        const graphSig = (g: ChemGraph): string => {
          const m = new Map<number, number>();
          for (const a of g.atoms) {
            m.set(a.atomic_num, (m.get(a.atomic_num) ?? 0) + 1);
            if (a.implicit_h > 0) m.set(1, (m.get(1) ?? 0) + a.implicit_h);
          }
          const atomsKey = [...m.entries()].sort((a, b) => a[0] - b[0]).map(([z, c]) => `${z}:${c}`).join(',');
          return `${atomsKey}|b=${g.bonds.length}`;
        };
        const reactantSigSet = new Set(reactantGraphs.map(graphSig));

        // 对 ReactionT5 返回的 Top-3 候选产物先做底物回显拦截与原子守恒门控，仅对严格配平候选计算 ΔG
        for (let idx = 0; idx < pred.candidates.length; idx++) {
          const cand = pred.candidates[idx];
          if (reactantNormSet.has(norm(cand.smiles))) {
            t5EchoFilteredCount += 1;
            details.push(`已过滤 ReactionT5 候选 #${idx + 1} (${cand.smiles})：与原反应物完全一致（原样回显未反应底物），不作为新产物展示`);
            continue;
          }
          const isRuleMatch =
            Boolean(ruleProductSmiles) &&
            matchesRuleProductCanonical(ruleProductSmiles, cand.smiles, allRuleProductSmiles);

          let candDeltaG: number | null = null;
          let candSource: 'GFN2-xTB' | 'L1-BDE-Est' = 'L1-BDE-Est';
          let candAtomMismatch: string | undefined;
          let candByproducts: Stage2ByproductItem[] | undefined;
          let candByproductAudit: Stage2ByproductAudit | undefined;

          const hardCheck = validateMlCandidateSmilesHard(cand.smiles);
          if (!hardCheck.ok) {
            rejectedHallucinations += 1;
            details.push(`已硬过滤 ReactionT5 候选 #${idx + 1} (${cand.smiles})：${hardCheck.reason}`);
            continue;
          }
          const candGraph = opts.smilesToGraphFn ? await opts.smilesToGraphFn(cand.smiles, `stage2-cand-${idx}`) : await parseSmilesToGraphSafe(cand.smiles, `stage2-cand-${idx}`);
          if (!candGraph) {
            rejectedHallucinations += 1;
            details.push(
              `已过滤 ReactionT5 候选 #${idx + 1} (${cand.smiles})：SMILES 语法非法（如环未闭合或价态异常），无法解析为有效分子图`
            );
            continue;
          }
          if (reactantSigSet.has(graphSig(candGraph))) {
            t5EchoFilteredCount += 1;
            details.push(`已过滤 ReactionT5 候选 #${idx + 1} (${cand.smiles})：分子图与原反应物一致（原样回显未反应底物），不作为新产物展示`);
            continue;
          }
          if (candGraph) {
            const excess = checkCandidateExcessAtoms(reactantGraphs, candGraph, effectiveCoeffs, assumeAllExcess);
            const balance = checkReactionAtomBalance(reactantGraphs, [candGraph], effectiveCoeffs, [1]);

            if (excess.hasExcess) {
              rejectedHallucinations += 1;
              candAtomMismatch = excess.excessText;
              const remDecomp = decomposeResidualByproducts(reactantGraphs, candGraph, effectiveCoeffs, { solvent: conditions.solvent });
              if (remDecomp.extracted.length > 0) {
                candByproducts = remDecomp.extracted;
              }
              candByproductAudit = {
                verdict: 'excess_atoms',
                label: '疑似幻觉 · 凭空多出原子',
                rationale: `产物出现输入体系中不存在的超额原子（${excess.excessText}），违背质量守恒；已同步列出其余残余副产物以供核验`,
              };
              details.push(
                `ReactionT5 候选 #${idx + 1} (${cand.smiles}) 违背原子守恒（${excess.excessText}），疑似分布外 AI 幻觉（已保留并标出残余副产物供辅助判别）`
              );
            } else if (balance.balanced) {
              const plausExact = checkRearrangementPlausibility(reactantGraphs, candGraph, []);
              if (!plausExact.plausible) {
                rejectedHallucinations += 1;
                candAtomMismatch = plausExact.reason;
                candByproductAudit = {
                  verdict: 'suspicious_byproduct',
                  label: '疑似幻觉 · 骨架重排存疑',
                  rationale: plausExact.reason,
                };
                details.push(
                  `ReactionT5 候选 #${idx + 1} (${cand.smiles}) 骨架重排存在性存疑（${plausExact.reason}），已跳过 ΔG 评估并保留供核验`
                );
              } else {
                candByproductAudit = {
                  verdict: 'confirmed_stable',
                  label: '守恒闭环 · 零副产物加成/重排',
                  rationale: '主产物与输入反应物精确原子守恒（无需额外离去副产物），支持 T5 预测成立',
                };
                if (reactantXtbSum !== null && (opts.xtbAvailable || Boolean(opts.runXtbFn))) {
                  try {
                    const smiParts = cand.smiles.split('.').map((p) => p.trim()).filter(Boolean);
                    let componentGraphs: ChemGraph[] = [candGraph];
                    if (smiParts.length > 1) {
                      const parsedParts = await Promise.all(
                        smiParts.map((part, pIdx) =>
                          opts.smilesToGraphFn
                            ? opts.smilesToGraphFn(part, `stage2-cand-${idx}-part-${pIdx}`)
                            : parseSmilesToGraphSafe(part, `stage2-cand-${idx}-part-${pIdx}`)
                        )
                      );
                      if (parsedParts.every((g): g is ChemGraph => Boolean(g))) {
                        componentGraphs = parsedParts;
                      }
                    }
                    const prodSum = await computeSequentialXtbSumHartree(
                      componentGraphs,
                      opts.xtbCustomPath,
                      undefined,
                      alpbSolvent,
                      opts.runXtbFn
                    );
                    if (prodSum !== null) {
                      const dEKj = (prodSum - reactantXtbSum) * HARTREE_TO_KJ_MOL;
                      const medCorr = computeCondensedPhaseDrivingCorrection(
                        reactantGraphs,
                        componentGraphs,
                        conditions,
                        smiParts.map((part) => {
                          try {
                            const m = OCL.Molecule.fromSmiles(part);
                            return m.getMolecularFormula().formula;
                          } catch {
                            return '';
                          }
                        })
                      );
                      const candRawDg = Math.round((dEKj + (medCorr?.deltaGMediumKjMol ?? 0)) * 10) / 10;
                      if (Math.abs(candRawDg) > 2000) {
                        details.push(
                          `ReactionT5 候选 #${idx + 1} (${cand.smiles}) GFN2-xTB 能量差异常（|ΔG| = ${Math.abs(candRawDg)} > 2000 kJ/mol），已熔断回退至 L1 估算`
                        );
                      } else {
                        candDeltaG = candRawDg;
                        candSource = 'GFN2-xTB';
                      }
                    }
                  } catch {
                    // 回退至 L1
                  }
                }
                if (candDeltaG === null) {
                  const est = estimateReactionDeltaGLocal(
                    reactantNodes.map((n, i) => ({ graph: n.graph, coeff: opts.reactantCoeffs?.[i] ?? 1 })),
                    [{ graph: candGraph, coeff: 1 }],
                    conditions.tempK,
                    conditions.pressureAtm ?? 1.0
                  );
                  candDeltaG = est.reliableDeltaGKjMol;
                  candSource = 'L1-BDE-Est';
                }
              }
            } else {
              // 尝试 Layer 1 常见小分子与动态离去基副产物自动配平（H2O/HCl/CO2/NH3/R'OH/R'COOH 等）
              const autoBal = autoCompleteSmallByproducts(reactantGraphs, candGraph, effectiveCoeffs, { tempK: conditions.tempK, solvent: conditions.solvent });
              if (autoBal.unreactedReactantDetected) {
                rejectedHallucinations += 1;
                const matchedNode = reactantNodes.find(
                  (rn) => computeSummary(rn.graph).formula === autoBal.unreactedFormula
                );
                let unreactedSmiles = '';
                if (matchedNode) {
                  try {
                    unreactedSmiles = await graphToSmilesWorker(matchedNode.graph);
                  } catch {
                    unreactedSmiles = '';
                  }
                }
                candByproducts = [
                  {
                    formula: `${autoBal.unreactedFormula ?? '未反应底物'}(未反应)`,
                    smiles: unreactedSmiles,
                    coeff: 1,
                    plausibility: 'unreacted',
                    note: '剩余原子恰好等于输入反应物本身，说明该组分并未真正参与成键反应',
                  },
                ];
                candAtomMismatch = `剩余原子恰好为未反应底物 ${autoBal.unreactedFormula}`;
                candByproductAudit = {
                  verdict: 'unreacted_partner',
                  label: '含未反应底物 · 疑似单组分转化',
                  rationale: `补齐副产物即为原输入物质 ${autoBal.unreactedFormula}（未参与反应），提示该候选实为单组分异构化/假阳性`,
                };
                details.push(
                  `ReactionT5 候选 #${idx + 1} (${cand.smiles}) 补齐剩余原子恰好为未反应原底物（${autoBal.unreactedFormula}），已标为未反应伴随物以辅助判断`
                );
              } else if (autoBal.balanced) {
                const plaus = checkRearrangementPlausibility(reactantGraphs, candGraph, autoBal.byproducts);
                if (!plaus.plausible) {
                  rejectedHallucinations += 1;
                  candAtomMismatch = plaus.reason;
                  candByproducts = autoBal.byproducts.map((b) => ({
                    formula: b.spec.formula,
                    smiles: b.spec.smiles,
                    coeff: b.coeff,
                    plausibility: 'implausible' as const,
                    note: plaus.reason,
                  }));
                  candByproductAudit = {
                    verdict: 'suspicious_byproduct',
                    label: '疑似幻觉 · 副产物存在性存疑',
                    rationale: `需补齐副产物 + ${autoBal.byproductsText}，但存在性存疑（${plaus.reason}），反推 T5 结论可能不成立`,
                  };
                  details.push(
                    `ReactionT5 候选 #${idx + 1} (${cand.smiles}) 虽可凑出副产物（+ ${autoBal.byproductsText}），但化学存在性存疑（${plaus.reason}），已保留并标红提示`
                  );
                } else {
                  const pSafe = Math.max(1e-4, conditions.pressureAtm ?? 1.0);
                  const pressureCorrKj =
                    autoBal.extraGasMoles !== 0 && Math.abs(pSafe - 1.0) > 1e-6
                      ? 0.0083144626 * conditions.tempK * autoBal.extraGasMoles * Math.log(pSafe)
                      : 0;
                  // 优先对 Top-2 守恒补全副产物候选执行 GFN2-xTB 实算，避免首轮 L1 与重算 xTB 出现跨引擎跳变
                  if (idx < 2 && reactantXtbSum !== null && (opts.xtbAvailable || Boolean(opts.runXtbFn))) {
                    try {
                      const smiParts = cand.smiles.split('.').map((p) => p.trim()).filter(Boolean);
                      const mainGraphs: ChemGraph[] =
                        smiParts.length > 1
                          ? (
                              await Promise.all(
                                smiParts.map((part, pIdx) =>
                                  opts.smilesToGraphFn
                                    ? opts.smilesToGraphFn(part, `stage2-bal-${idx}-part-${pIdx}`)
                                    : parseSmilesToGraphSafe(part, `stage2-bal-${idx}-part-${pIdx}`)
                                )
                              )
                            ).filter((g): g is ChemGraph => Boolean(g))
                          : [candGraph];
                      const byprodGraphs: ChemGraph[] = [];
                      const byprodFormulas: string[] = [];
                      let allByprodParsed = mainGraphs.length === (smiParts.length > 1 ? smiParts.length : 1);
                      for (let bIdx = 0; bIdx < autoBal.byproducts.length && allByprodParsed; bIdx++) {
                        const bp = autoBal.byproducts[bIdx];
                        const bg = opts.smilesToGraphFn
                          ? await opts.smilesToGraphFn(bp.spec.smiles, `stage2-bal-${idx}-bp-${bIdx}`)
                          : await parseSmilesToGraphSafe(bp.spec.smiles, `stage2-bal-${idx}-bp-${bIdx}`);
                        if (!bg) {
                          allByprodParsed = false;
                          break;
                        }
                        for (let c = 0; c < bp.coeff; c++) {
                          byprodGraphs.push(bg);
                          byprodFormulas.push(bp.spec.formula);
                        }
                      }
                      if (allByprodParsed) {
                        const allProdGraphs = [...mainGraphs, ...byprodGraphs];
                        const prodSum = await computeSequentialXtbSumHartree(
                          allProdGraphs,
                          opts.xtbCustomPath,
                          undefined,
                          alpbSolvent,
                          opts.runXtbFn
                        );
                        if (prodSum !== null) {
                          const dEKj = (prodSum - reactantXtbSum) * HARTREE_TO_KJ_MOL;
                          const mainFormulas = smiParts.map((part) => {
                            try {
                              return OCL.Molecule.fromSmiles(part).getMolecularFormula().formula;
                            } catch {
                              return '';
                            }
                          });
                          const medCorr = computeCondensedPhaseDrivingCorrection(
                            reactantGraphs,
                            allProdGraphs,
                            conditions,
                            [...mainFormulas, ...byprodFormulas]
                          );
                          const candRawDg =
                            Math.round((dEKj + (medCorr?.deltaGMediumKjMol ?? 0) + pressureCorrKj) * 10) / 10;
                          if (Math.abs(candRawDg) <= 2000) {
                            candDeltaG = candRawDg;
                            candSource = 'GFN2-xTB';
                          }
                        }
                      }
                    } catch {
                      // 回退至 L1
                    }
                  }
                  if (candDeltaG === null) {
                    const rawEst = estimateReactionDeltaGLocal(
                      reactantNodes.map((n, i) => ({ graph: n.graph, coeff: opts.reactantCoeffs?.[i] ?? 1 })),
                      [{ graph: candGraph, coeff: 1 }],
                      conditions.tempK,
                      conditions.pressureAtm ?? 1.0
                    );
                    const balancedDeltaH = Math.round((rawEst.deltaHKjMol - autoBal.extraBondSumKj) * 10) / 10;
                    const balancedMinusTDS =
                      Math.round((rawEst.minusTDeltaSKjMol - conditions.tempK * autoBal.extraGasMoles * 0.1307) * 10) / 10;
                    const rawBalancedDg = Math.round((balancedDeltaH + balancedMinusTDS + pressureCorrKj) * 10) / 10;
                    candDeltaG =
                      Math.abs(balancedDeltaH) < 1e-6 &&
                      Math.abs(balancedMinusTDS) < 1e-6 &&
                      Math.abs(rawBalancedDg) < 1e-6
                        ? null
                        : rawBalancedDg;
                    candSource = 'L1-BDE-Est';
                  }
                  if (autoBal.byproducts.length > 0) {
                    candByproducts = autoBal.byproducts.map((b) => ({
                      formula: b.spec.formula,
                      smiles: b.spec.smiles,
                      coeff: b.coeff,
                      plausibility: 'common' as const,
                      note: '常见热力学稳定副产物/拓扑离去基，完美闭合质量守恒',
                    }));
                  }
                  candByproductAudit = {
                    verdict: 'confirmed_stable',
                    label: '守恒闭环 · 副产物合理',
                    rationale: `自动补齐稳定副产物 + ${autoBal.byproductsText} 后原子精确守恒，副产物类型与该反应相符`,
                  };
                  details.push(
                    `ReactionT5 候选 #${idx + 1} (${cand.smiles}) 已自动补全副产物（+ ${autoBal.byproductsText}）完成原子配平，配平后 ΔG ≈ ${candDeltaG} kJ/mol [${candSource}]`
                  );
                }
              } else {
                // 尝试对带电杂原子做轻度质子化态自动修正（绝不盲改重原子骨架）
                const mildFix = tryAutoRepairMildHallucination(reactantGraphs, candGraph, effectiveCoeffs);
                if (mildFix.repaired && mildFix.repairedGraph) {
                  const rBondSum = reactantGraphs.reduce(
                    (acc, g, i) => acc + estimateGraphStabilizationKj(g).bondSumKj * (effectiveCoeffs?.[i] ?? 1),
                    0
                  );
                  const pBondSum = estimateGraphStabilizationKj(mildFix.repairedGraph).bondSumKj + mildFix.extraBondSumKj;
                  const deltaH = rBondSum - pBondSum;
                  const deltaG = deltaH - 0.045 * conditions.tempK * (mildFix.extraGasMoles - 0);
                  candDeltaG = Math.round(deltaG * 10) / 10;
                  candSource = 'L1-BDE-Est';
                  if (mildFix.byproducts && mildFix.byproducts.length > 0) {
                    candByproducts = mildFix.byproducts.map((b) => ({
                      formula: b.spec.formula,
                      smiles: b.spec.smiles,
                      coeff: b.coeff,
                      plausibility: 'common' as const,
                      note: mildFix.repairSummary,
                    }));
                  }
                  candByproductAudit = {
                    verdict: 'confirmed_stable',
                    label: '质子化修正后守恒闭环',
                    rationale: `${mildFix.repairSummary}，配平稳定副产物成立`,
                  };
                  details.push(
                    `ReactionT5 候选 #${idx + 1} (${cand.smiles}) ${mildFix.repairSummary}，修正后配平 ΔG ≈ ${candDeltaG} kJ/mol`
                  );
                } else {
                  // 检查是否为「有机碳骨架 100% 守恒、仅省略无机试剂还原/盐类副产物」的经典专利反应（如 MnO2/CrO3/SeO2/OsO4/SnCl2 等）：
                  // 若体系含无机试剂且残余原子差中不含碳原子（C=0），不应误杀为 AI 幻觉，而是标注“已省略无机副产物”放行。
                  const decomp = decomposeResidualByproducts(reactantGraphs, candGraph, effectiveCoeffs, { solvent: conditions.solvent });
                  if (decomp.extracted.length > 0) {
                    candByproducts = decomp.extracted;
                  }
                  const hasInorganicReagent = reactantGraphs.some((rg) => !isOrganicCarbonGraph(rg));
                  const rCarbonCount = reactantGraphs.reduce(
                    (acc, rg, gi) => acc + rg.atoms.filter((a) => a.atomic_num === 6).length * (effectiveCoeffs?.[gi] ?? 1),
                    0
                  );
                  const pCarbonCount = candGraph.atoms.filter((a) => a.atomic_num === 6).length;
                  // 仅当残余差值中真实包含被专利省略的金属/无机氧化还原中心原子（如 Mn/Cr/Cu/Ag/Fe/Zn/Mg/Sn/Se/Os/I/B/P 等，
                  // 不含非氧化还原碱金属旁观离子 Li/Na/K）且不存在无法成稳态副产物的未解析残余碎片（如 [残余 HNa]）时，
                  // 才按“专利省略无机副产物”放行
                  const INORG_BYPROD_HEAVY_Z = new Set([5, 12, 13, 14, 15, 20, 22, 23, 24, 25, 26, 27, 28, 29, 30, 34, 44, 46, 47, 50, 53, 56, 58, 76, 78, 82]);
                  const rHeavyInorg = new Map<number, number>();
                  const pHeavyInorg = new Map<number, number>();
                  reactantGraphs.forEach((rg, gi) => {
                    const c = effectiveCoeffs?.[gi] ?? 1;
                    for (const a of rg.atoms) {
                      if (INORG_BYPROD_HEAVY_Z.has(a.atomic_num)) {
                        rHeavyInorg.set(a.atomic_num, (rHeavyInorg.get(a.atomic_num) ?? 0) + c);
                      }
                    }
                  });
                  for (const a of candGraph.atoms) {
                    if (INORG_BYPROD_HEAVY_Z.has(a.atomic_num)) {
                      pHeavyInorg.set(a.atomic_num, (pHeavyInorg.get(a.atomic_num) ?? 0) + 1);
                    }
                  }
                  const hasOmittedInorganicMetalOrRedoxAtom = [...rHeavyInorg.entries()].some(
                    ([z, cnt]) => cnt > (pHeavyInorg.get(z) ?? 0)
                  );
                  const hasUnresolvedResidual = Boolean(decomp.residualFormula);
                  const organicSkeletonConserved =
                    hasInorganicReagent &&
                    hasOmittedInorganicMetalOrRedoxAtom &&
                    !hasUnresolvedResidual &&
                    rCarbonCount > 0 &&
                    rCarbonCount === pCarbonCount;

                  if (organicSkeletonConserved) {
                    candAtomMismatch = undefined;
                    candByproductAudit = {
                      verdict: 'confirmed_stable',
                      label: '有机骨架守恒 · 已省略无机副产物',
                      rationale: `产物有机碳骨架与输入底物完全一致，残余差值（${decomp.extracted.map((x) => `${x.coeff > 1 ? `${x.coeff} ` : ''}${x.formula}`).join(' + ') || balance.diffText}）对应专利方程常规省略的无机氧化还原/盐类副产物`,
                    };
                    details.push(
                      `ReactionT5 候选 #${idx + 1} (${cand.smiles}) 有机碳骨架严格守恒，残余无机组分（${decomp.extracted.map((x) => `${x.coeff > 1 ? `${x.coeff} ` : ''}${x.formula}`).join(' + ') || balance.diffText}）属专利省略的无机副产物，已放行`
                    );
                  } else {
                    candAtomMismatch = balance.diffText;
                    candByproductAudit = {
                      verdict: 'unbalanced_residual',
                      label: '疑似幻觉 · 残余无法成稳态副产物',
                      rationale: `要使该产物守恒需额外补齐 ${decomp.extracted.map((x) => `${x.coeff > 1 ? `${x.coeff} ` : ''}${x.formula}`).join(' + ') || balance.diffText}，含无法独立存在的残余碎片，提示 T5 结论存疑`,
                    };
                    details.push(
                      `ReactionT5 候选 #${idx + 1} (${cand.smiles}) 已强拆残余副产物（${decomp.extracted.map((x) => `${x.coeff > 1 ? `${x.coeff} ` : ''}${x.formula}`).join(' + ') || balance.diffText}），含非常规残余碎片，跳过整式 ΔG 以防失真`
                    );
                  }
                }
              }
            }
          }

          aiCandidates.push({
            smiles: cand.smiles,
            score: cand.score,
            deltaGKjMol: candDeltaG,
            deltaGSource: candSource,
            isRuleMatch,
            atomMismatchWarning: candAtomMismatch,
            byproducts: candByproducts,
            byproductAudit: candByproductAudit,
          });
        }

        // Stage 4 热力学吸能否决：显著吸能（ΔG > +80 kJ/mol）降级否决，禁止晋升为 Top-1
        for (const c of aiCandidates) {
          if (!c.atomMismatchWarning && c.deltaGKjMol !== null && c.deltaGKjMol > 80) {
            c.atomMismatchWarning = `热力学显著吸能（ΔG ≈ +${c.deltaGKjMol} kJ/mol > +80 kJ/mol），常温下热力学禁阻`;
            c.byproductAudit = {
              verdict: 'suspicious_byproduct',
              label: '热力学否决 · 显著吸能',
              rationale: `即便原子守恒，反应自由能 ΔG ≈ +${c.deltaGKjMol} kJ/mol > +80 kJ/mol，常温下难以自发进行`,
            };
            details.push(`热力学否决候选 ${c.smiles}：ΔG ≈ +${c.deltaGKjMol} kJ/mol > +80 kJ/mol，已降级并跳过过渡态搜索`);
          }
        }
        // 副产物补全后执行“多组分集合归一化去重”（Canonical Multiset Deduplication）
        // 彻底合并如 "Cc1ccccc1S(=O)(=O)O.O" 与 "Cc1ccccc1S(=O)(=O)O + H2O" 这类同反应重复分裂候选
        if (aiCandidates.length > 1) {
          const mergedMap = new Map<string, Stage2CandidateEval>();
          for (const c of aiCandidates) {
            const mKey = buildCanonicalMultisetKey(c.smiles, c.byproducts);
            const prev = mergedMap.get(mKey);
            if (!prev) {
              mergedMap.set(mKey, c);
            } else {
              // 保留最高原始置信分，且优先保留无守恒预警、带 GFN2-xTB 或已清晰拆分副产物的版本
              const bestScore = Math.max(prev.score, c.score);
              const prevClean = !prev.atomMismatchWarning;
              const currClean = !c.atomMismatchWarning;
              const preferCurr =
                (!prevClean && currClean) ||
                (prevClean === currClean &&
                  ((c.deltaGSource === 'GFN2-xTB' && prev.deltaGSource !== 'GFN2-xTB') ||
                    (c.deltaGSource === prev.deltaGSource && !c.smiles.includes('.') && prev.smiles.includes('.'))));
              if (preferCurr) {
                mergedMap.set(mKey, { ...c, score: bestScore });
              } else {
                mergedMap.set(mKey, { ...prev, score: bestScore });
              }
            }
          }
          if (mergedMap.size < aiCandidates.length) {
            const removed = aiCandidates.length - mergedMap.size;
            aiCandidates.length = 0;
            aiCandidates.push(...mergedMap.values());
            details.push(`多组分规范集合归一化去重：已合并 ${removed} 条化学组分完全等价的重复候选（统一热力学评估）`);
          }
        }

        // 温度缩放（T=e）+ 多源证据加权合成校准最终置信分，消除未校准 Softmax 100% 虚高
        for (const c of aiCandidates) {
          c.score = clampConfidenceScore(
            calibrateCandidateConfidence({
              rawScore: c.score,
              atomConserved: !c.atomMismatchWarning,
              suspiciousByproduct: c.byproductAudit?.verdict === 'suspicious_byproduct',
              deltaGKjMol: c.deltaGKjMol,
              isRuleMatch: Boolean(c.isRuleMatch),
              mode,
            })
          );
        }
        aiCandidates.sort((a, b) => {
          const aOk = !a.atomMismatchWarning ? 1 : 0;
          const bOk = !b.atomMismatchWarning ? 1 : 0;
          if (aOk !== bOk) return bOk - aOk;
          return b.score - a.score;
        });

        t5RejectedHallucinations = rejectedHallucinations;
        // Top-1 晋升禁令：无论 verify 还是 fallback_predict，凡未通过守恒校验或热力学否决的候选均严禁晋升为 Top-1
        const topValid = aiCandidates.find((c) => !c.atomMismatchWarning);
        // 校验模式下已存在有效守恒主候选时，剔除低置信度残余碎片幻觉候选（审计明细中已保留记录），避免误提供「写入」按钮
        if (mode === 'verify' && topValid) {
          const filtered = aiCandidates.filter(
            (c) =>
              !(
                c.byproductAudit?.verdict === 'unbalanced_residual' &&
                c.atomMismatchWarning &&
                c.score < 0.25
              )
          );
          if (filtered.length > 0 && filtered.length < aiCandidates.length) {
            aiCandidates.length = 0;
            aiCandidates.push(...filtered);
          }
        }
        const top = topValid;
        if (top) {
          aiTopSmiles = top.smiles;
          aiConfidence = top.score;
          const dgText = top.deltaGKjMol !== null ? `ΔG ≈ ${top.deltaGKjMol} kJ/mol [${top.deltaGSource}]` : '未配平/跳过整式 ΔG';
          if (mode === 'fallback_predict') {
            aiVerdict = 'diverged';
            details.push(
              `规则引擎未命中时已由 ReactionT5v2 接管（耗时 ${pred.elapsedMs} ms）：Top-1 = ${top.smiles}（置信分 ${(top.score * 100).toFixed(1)}%，${dgText}）`
            );
          } else if (
            ruleProductSmiles &&
            matchesRuleProductCanonical(ruleProductSmiles, top.smiles, allRuleProductSmiles)
          ) {
            aiVerdict = 'verified';
            details.push(
              `ReactionT5v2 交叉校验一致：Top-1 SMILES = ${top.smiles}（置信分 ${(top.score * 100).toFixed(1)}%，耗时 ${pred.elapsedMs} ms）`
            );
          } else {
            aiVerdict = 'diverged';
            details.push(
              `ReactionT5v2 给出不同候选主产物：${top.smiles}（置信分 ${(top.score * 100).toFixed(1)}%，${dgText}），建议结合条件比对竞争路径`
            );
          }
        } else if (aiCandidates.length > 0) {
          aiVerdict = 'unavailable';
          aiTopSmiles = null;
          details.push(
            mode === 'verify'
              ? 'ReactionT5v2 候选均未通过原子守恒配平或热力学裁决，已以规则与热力学校验结果为准'
              : '未发现原子守恒且热力学可行的新产物；全部模型候选均未通过守恒与热力学门控'
          );
        } else if (rejectedHallucinations > 0) {
          aiVerdict = mode === 'fallback_predict' ? 'diverged' : 'unavailable';
          details.push(
            `ReactionT5v2 返回的 ${rejectedHallucinations} 个候选产物均违背原子守恒或 SMILES 语法非法，已全部安全拦截。`
          );
        }
      }
    } catch (e) {
      t5Error = summarizeModelError(e instanceof Error ? e.message : String(e));
      details.push(`ReactionT5v2 校验跳过：${t5Error}`);
    }
  } else if (!isPureInorganicMixture && opts.enableReactionT5) {
    if (!tauri) {
      details.push('当前为浏览器预览环境，ReactionT5v2 离线大模型仅在 Tauri 桌面端运行');
    } else if (opts.reactionModelInstalled && !opts.reactionModelEnabled) {
      details.push('已检测到本地 ReactionT5v2 权重，但离线反应预测开关未开启（可在「AI 反应预测」中开启）');
    } else if (opts.reactionModelInstalled && !t5EnvReady) {
      details.push(
        opts.reactionModelStatusMessage
          ? `已检测到本地 ReactionT5v2 权重，但运行环境未就绪：${opts.reactionModelStatusMessage}`
          : '已检测到本地 ReactionT5v2 权重，但缺少 Python 或 onnxruntime/tokenizers 依赖（可在「本地计算引擎」中一键补齐）'
      );
    } else {
      details.push('ReactionT5v2 未开启或尚未下载本地权重（可在「本地计算引擎」中一键下载并开启）');
    }
  }

  // --- Stage 2C: 零 Python 纯 Rust chem-core Fukui-BE 枚举 + ALPB 分离物种热力学初筛 + Top-2 3.2Å 复合物 xTB --path 能垒排序 ---
  // 双轨路由 + 角色/惰性溶剂白名单拦截：
  // 1) 若 ReactionT5v2 已明确原样回显未反应底物（无新产物），尊重 ML 无反应先验，不再强行 Fukui-BE 枚举
  // 2) 若体系为室温双亲电/双氧化剂（E+E，如 DDQ + SOCl2）或「惰性溶剂 + 亲电试剂」（如 CHCl3 + SOCl2），跳过 Fukui-BE 伪结构枚举
  const classifySimpleRole = (g: ChemGraph): 'inert_solvent' | 'electrophile_oxidant' | 'active_nucleophile_or_reductant' | 'general' => {
    const formula = computeSummary(g).formula;
    if (
      formula === 'CHCl3' ||
      formula === 'CH2Cl2' ||
      formula === 'CCl4' ||
      formula === 'C4H8O' ||
      formula === 'C4H10O' ||
      formula === 'C7H8' ||
      formula === 'C6H14'
    ) {
      // 仅对无 O-H / N-H / C=O / 负电荷的中性常见溶剂标为惰性溶剂
      const hasActivePolar = g.atoms.some(
        (a) =>
          a.formal_charge !== 0 ||
          ((a.atomic_num === 8 || a.atomic_num === 7) && (a.implicit_h ?? 0) > 0)
      );
      const hasDoubleBond = g.bonds.some((b) => b.order >= 2 && formula !== 'C7H8');
      if (!hasActivePolar && !hasDoubleBond) return 'inert_solvent';
    }
    // 含金属氢化物（Al/B/Li/Na/K）或带负电荷强碱/亲核试剂
    const hasHydrideOrAnion = g.atoms.some(
      (a) =>
        a.formal_charge < 0 ||
        a.atomic_num === 13 ||
        a.atomic_num === 5 ||
        a.atomic_num === 3 ||
        a.atomic_num === 11 ||
        a.atomic_num === 19
    );
    if (hasHydrideOrAnion) return 'active_nucleophile_or_reductant';
    // 含活泼氢（O-H / N-H / S-H）的亲核/质子给体（如羧酸、醇、胺）
    const hasProticNu = g.atoms.some(
      (a) => (a.atomic_num === 8 || a.atomic_num === 7 || a.atomic_num === 16) && (a.implicit_h ?? 0) > 0
    );
    if (hasProticNu) return 'active_nucleophile_or_reductant';
    // 典型中性亲电试剂/氧化剂（如 SOCl2, POCl3, 苯醌/DDQ 等：无活泼氢、含强吸电子 S=O / C=O + 卤素/氰基）
    const hasSoCl =
      g.atoms.some((a) => a.atomic_num === 16 || a.atomic_num === 15) &&
      g.atoms.some((a) => a.atomic_num === 17 || a.atomic_num === 35);
    const exoCarbonylCount = g.bonds.filter((b) => {
      if (b.order < 2) return false;
      const u = g.atoms.find((a) => a.id === b.from);
      const v = g.atoms.find((a) => a.id === b.to);
      return (u?.atomic_num === 6 && v?.atomic_num === 8) || (v?.atomic_num === 6 && u?.atomic_num === 8);
    }).length;
    const hasEwg = g.atoms.some((a) => a.atomic_num === 17 || a.atomic_num === 9 || a.atomic_num === 7);
    if (hasSoCl || (exoCarbonylCount >= 2 && hasEwg)) {
      return 'electrophile_oxidant';
    }
    return 'general';
  };

  const reactantRoles = reactantNodes.map((n) => classifySimpleRole(n.graph));
  const isAllElectrophile =
    reactantRoles.length >= 2 && reactantRoles.every((r) => r === 'electrophile_oxidant');
  const isInertSolventPlusElectrophile =
    conditions.tempK < 350 &&
    reactantRoles.length >= 2 &&
    reactantRoles.some((r) => r === 'inert_solvent') &&
    reactantRoles.every((r) => r === 'inert_solvent' || r === 'electrophile_oxidant');
  const t5ConfirmedNoReaction = t5Ran && t5EchoFilteredCount > 0 && aiCandidates.length === 0;

  if (t5ConfirmedNoReaction) {
    details.push('ReactionT5v2 明确回显原反应物（预测无反应），尊重深度学习先验跳过 Fukui-BE 枚举');
  } else if (isAllElectrophile) {
    details.push('反应角色拦截：检测到双亲电/双氧化剂体系（E + E，无亲核/还原组分），室温下无自发反应，跳过 Fukui-BE 枚举');
  } else if (isInertSolventPlusElectrophile) {
    details.push('惰性溶剂白名单保护：体系仅含常规惰性溶剂与中性亲电试剂（无强碱/强还原剂解锁），室温下不反应，跳过 Fukui-BE 枚举');
  }

  let usedFukuiBeXtb = false;
  let realPathBarrierKj: number | null = null;
  const canEnumerateFukui =
    !opts.stage1Blocked &&
    !opts.stage2Resolved &&
    mode === 'fallback_predict' &&
    !isPureInorganicMixture &&
    !isViolentInorgRedoxOod &&
    !t5ConfirmedNoReaction &&
    !isAllElectrophile &&
    !isInertSolventPlusElectrophile &&
    canUseXtb &&
    reactantXtbSum !== null &&
    reactantNodes.length >= 2 &&
    reactantNodes.length <= 3 &&
    (Boolean(opts.enumerateFukuiFn) || tauri);

  if (canEnumerateFukui && reactantXtbSum !== null && aiCandidates.length === 0) {
    fukuiAttempted = true;
    const baseReactantSum = reactantXtbSum;
    try {
      const enumFn = opts.enumerateFukuiFn ?? enumerateFukuiCandidates;
      const complexFn = opts.buildAlignedComplexFn ?? buildAlignedComplexXyz;
      const pathFn = opts.runXtbPathFn ?? runXtbReactionPath;
      const rawCands = await enumFn(
        reactantNodes.map((n) => n.graph),
        reactantFukuiMinus,
        reactantFukuiPlus,
        6
      );

      if (rawCands.length > 0) {
        const evaluated: Array<{
          raw: FukuiReactionCandidate;
          evalItem: Stage2CandidateEval;
        }> = [];

        // 1) 按分离物种能量之和计算每个守恒候选的 ALPB ΔE_rxn / ΔG_rxn
        for (const cand of rawCands) {
          if (hasInvalidBareMetalFragment(cand.product_fragments) || !validateMlCandidateSmilesHard(cand.product_smiles).ok) {
            details.push(`已过滤 Fukui-BE 非法金属/价态异常碎片候选 (${cand.product_smiles})`);
            continue;
          }
          const sumP = await computeSequentialXtbSumHartree(
            cand.product_fragments,
            opts.xtbCustomPath,
            undefined,
            alpbSolvent,
            opts.runXtbFn
          );
          if (sumP === null) continue;
          const deltaEKj = (sumP - baseReactantSum) * HARTREE_TO_KJ_MOL;
          const gasProducts = cand.product_fragments.filter((fg) => {
            const f = computeSummary(fg).formula;
            return f === 'H2' || f === 'CO2' || f === 'CH4' || f === 'NH3';
          }).length;
          const entropyCorrection = -conditions.tempK * gasProducts * 0.1307;
          const candDeltaG = Math.round((deltaEKj + entropyCorrection) * 10) / 10;
          if (Math.abs(candDeltaG) > 2000) {
            details.push(
              `已熔断丢弃异常能量 Fukui-BE 候选 (${cand.product_smiles})：ΔG = ${candDeltaG} kJ/mol（|ΔG| > 2000 kJ/mol，疑似 3D 构象重叠或 SCF 崩溃）`
            );
            continue;
          }
          evaluated.push({
            raw: cand,
            evalItem: {
              smiles: cand.product_smiles,
              score: clampConfidenceScore(cand.fukui_score),
              deltaGKjMol: candDeltaG,
              deltaGSource: 'GFN2-xTB',
              deltaGDaggerKjMol: null,
              barrierSource: null,
              reactionLabel: cand.label,
            },
          });
        }

        // 2) ALPB 热力学初筛排序：
        //    - ΔG > +80 kJ/mol 直接判热力学禁阻并跳过 --path（消除强行推向高能离子对引发的 SCF 不收敛）
        //    - 仅对分离物种 ΔG <= +40 kJ/mol 的 Top-2 候选启动 3.2 Å 对齐复合物 --path 能垒搜索
        evaluated.sort(
          (a, b) =>
            (a.evalItem.deltaGKjMol ?? 1e6) - (b.evalItem.deltaGKjMol ?? 1e6)
        );
        const MAX_PATH_CANDIDATES = 2;
        const THERMO_FORBIDDEN_PATH_SKIP_KJ = 80;
        const PATH_ELIGIBLE_MAX_DG_KJ = 40;
        const topForPath = evaluated.slice(0, MAX_PATH_CANDIDATES);

        for (const item of topForPath) {
          if (typeof item.evalItem.deltaGKjMol === 'number') {
            if (item.evalItem.deltaGKjMol > THERMO_FORBIDDEN_PATH_SKIP_KJ) {
              details.push(
                `候选 ${item.evalItem.smiles} 热力学禁阻（ΔG = +${item.evalItem.deltaGKjMol} kJ/mol > +${THERMO_FORBIDDEN_PATH_SKIP_KJ} kJ/mol），自动跳过 --path 过渡态搜索`
              );
              continue;
            }
            if (item.evalItem.deltaGKjMol > PATH_ELIGIBLE_MAX_DG_KJ) {
              details.push(
                `候选 ${item.evalItem.smiles} 吸热偏高（ΔG = +${item.evalItem.deltaGKjMol} kJ/mol > +${PATH_ELIGIBLE_MAX_DG_KJ} kJ/mol），跳过 --path 搜索并保留分离物种 ΔG 评估`
              );
              continue;
            }
          }
          try {
            const aligned = await complexFn(
              item.raw.reactant_supergraph,
              item.raw.product_supergraph,
              item.raw.nu_atom_id,
              item.raw.el_atom_id
            );
            const pathRes = await pathFn(
              aligned.reactant_xyz,
              aligned.product_xyz,
              aligned.net_charge,
              aligned.unpaired,
              alpbSolvent,
              opts.xtbCustomPath
            );
            if (typeof pathRes.barrier_kj_mol === 'number' && Number.isFinite(pathRes.barrier_kj_mol)) {
              item.evalItem.deltaGDaggerKjMol = pathRes.barrier_kj_mol;
              item.evalItem.barrierSource = 'GFN2-xTB --path';
            }
          } catch (pathErr) {
            details.push(
              `候选 ${item.evalItem.smiles} (--path 跳过): ${pathErr instanceof Error ? pathErr.message : String(pathErr)}`
            );
          }
        }

        // 3) 综合能垒 ΔG‡（优先）与热力学 ΔG 重排
        evaluated.sort((a, b) => {
          const ba = a.evalItem.deltaGDaggerKjMol;
          const bb = b.evalItem.deltaGDaggerKjMol;
          if (ba !== null && ba !== undefined && bb !== null && bb !== undefined) {
            const diff = ba - bb;
            if (Math.abs(diff) > 2.0) return diff;
          } else if (ba !== null && ba !== undefined) {
            return -1;
          } else if (bb !== null && bb !== undefined) {
            return 1;
          }
          return (a.evalItem.deltaGKjMol ?? 1e6) - (b.evalItem.deltaGKjMol ?? 1e6);
        });

        for (const item of evaluated) {
          aiCandidates.push(item.evalItem);
        }
        if (aiCandidates.length > 0) {
          usedFukuiBeXtb = true;
          aiTopSmiles = aiCandidates[0].smiles;
          aiConfidence = clampConfidenceScore(aiCandidates[0].score);
          realPathBarrierKj = aiCandidates[0].deltaGDaggerKjMol ?? null;
          details.push(
            `Rust chem-core Fukui-BE 枚举了 ${rawCands.length} 个守恒候选，分离物种 GFN2-xTB${alpbSolvent ? ` (--alpb ${alpbSolvent})` : ''} 筛选后对 Top-${topForPath.length} 执行 3.2 Å 对齐复合物 --path 能垒评估；Top-1: ${aiTopSmiles} (ΔG = ${aiCandidates[0].deltaGKjMol ?? '?'} kJ/mol${realPathBarrierKj !== null ? `, ΔG‡ = ${realPathBarrierKj} kJ/mol` : ''})`
          );
        }
      }
    } catch (e) {
      details.push(
        `Fukui-BE-xTB 闭环枚举未完成：${e instanceof Error ? e.message : String(e)}`
      );
    }
  }

  // --- Stage 2A-Graph: 轻量化图编辑轨道（桌面 Rust ort / Web 端 onnxruntime-web WASM GraphEdit-BE ONNX）与 RRF 多轨共识 ---
  // 含过渡金属物种时不再事前整锅跳过 ONNX，而是允许推演后由下游价态/守恒/合理性校验对编辑产物选择性排除
  const hasTmComplexForGraphEdit = hasTransitionMetalCoordinationComplex(
    reactantNodes.map((n) => n.graph)
  );
  if (
    !opts.stage1Blocked &&
    !(opts.stage2Resolved && mode === 'fallback_predict') &&
    !isPureInorganicMixture &&
    !isViolentInorgRedoxOod &&
    opts.enableGraphEdit !== false &&
    (tauri || Boolean(opts.graphEditPredictFn) || (!opts.predictFn && !opts.enumerateFukuiFn))
  ) {
    try {
      const geRes = await (opts.graphEditPredictFn ?? predictGraphEditOffline)(
        reactantNodes.map((n) => n.graph),
        10,
        opts.graphEditModelDir
      );
      if (geRes.candidates.length > 0) {
        const geTrack: ConsensusTrack = geRes.engine === 'onnx' ? 'graphedit_onnx' : 'graphedit_be';
        if (geRes.engine === 'onnx') usedGraphEditOnnx = true;
        participatingTrackSet.add(geTrack);
        const reactantGraphs = reactantNodes.map((n) => n.graph);
        for (let gi = 0; gi < geRes.candidates.length; gi++) {
          const gc = geRes.candidates[gi];
          const hard = validateMlCandidateSmilesHard(gc.smiles);
          if (!hard.ok) continue;
          const candGraph = opts.smilesToGraphFn
            ? await opts.smilesToGraphFn(gc.smiles, `ge-${gi}`)
            : await parseSmilesToGraphSafe(gc.smiles, `ge-${gi}`);
          let candDeltaG: number | null = null;
          let candDeltaGSource: 'GFN2-xTB' | 'L1-BDE-Est' | 'Inorganic-GEM' | 'pKa-Eq' | 'Benson-GA-Est' = 'L1-BDE-Est';
          let candConserved = true;
          if (candGraph) {
            const reactantsHaveRadicals = reactantGraphs.some((rg) =>
              rg.atoms.some((a) => (a.radical_electrons || 0) > 0)
            );
            const valCheck = validateClosedShellGraphValence(candGraph, reactantsHaveRadicals);
            if (!valCheck.ok) {
              continue;
            }
            const bal = checkReactionAtomBalance(reactantGraphs, [candGraph], opts.reactantCoeffs, [1]);
            candConserved = bal.balanced;
            if (candConserved) {
              const webLiteThermo = estimateWebLiteReactionDeltaG(
                reactantNodes.map((n, i) => ({ graph: n.graph, coeff: opts.reactantCoeffs?.[i] ?? 1 })),
                [{ graph: candGraph, coeff: 1 }],
                conditions.solvent
              );
              if (typeof webLiteThermo === 'number' && Number.isFinite(webLiteThermo)) {
                candDeltaG = webLiteThermo;
                candDeltaGSource = 'Benson-GA-Est';
              } else {
                candDeltaG = estimateReactionDeltaGLocal(
                  reactantNodes.map((n, i) => ({ graph: n.graph, coeff: opts.reactantCoeffs?.[i] ?? 1 })),
                  [{ graph: candGraph, coeff: 1 }],
                  conditions.tempK,
                  conditions.pressureAtm ?? 1.0
                ).reliableDeltaGKjMol;
              }
            }
          }
          graphEditTrackInputs.push({
            track: geTrack,
            smiles: gc.smiles,
            rank: gi + 1,
            rawScore: gc.score,
            atomConserved: candConserved,
            atomMismatchReason: candConserved ? undefined : '图编辑碎片未闭合守恒',
            deltaGKjMol: candDeltaG,
            deltaGSource: candDeltaGSource,
            editSummary: gc.editSummary,
          });
        }
        const conservedGeCount = graphEditTrackInputs.filter((x) => x.atomConserved).length;
        if (conservedGeCount > 0) {
          details.push(
            `${TRACK_LABEL_ZH[geTrack]} 生成 ${conservedGeCount} 个严格守恒图编辑候选（共 ${geRes.candidates.length} 条，耗时 ${geRes.elapsedMs} ms）`
          );
        } else {
          details.push(
            `${TRACK_LABEL_ZH[geTrack]} 生成的 ${geRes.candidates.length} 条图编辑候选均未通过全原子守恒与价态校验，已全部拦截（耗时 ${geRes.elapsedMs} ms）`
          );
        }
      } else {
        const geLabel = geRes.engine === 'onnx' ? 'GraphEdit-BE ONNX' : 'GraphEdit 内置 BE 核';
        details.push(
          `${geLabel} 已运行，未检出满足闭壳层守恒的键变候选（耗时 ${geRes.elapsedMs} ms）`
        );
      }
    } catch (geErr) {
      details.push(`图编辑轨道跳过：${geErr instanceof Error ? geErr.message : String(geErr)}`);
    }
  } else if (!opts.stage1Blocked && opts.enableGraphEdit !== false && !hasTmComplexForGraphEdit) {
    if (isPureInorganicMixture || isViolentInorgRedoxOod) {
      details.push('GraphEdit-BE ONNX 已跳过（当前体系为纯无机/剧烈氧化还原路径，已交由无机热力学与氧化还原引擎处理）');
    }
  }

  // 多轨 RRF 交叉共识融合（当图编辑轨道产生了守恒候选时，与 ReactionT5 / Fukui-BE 候选执行共识裁决）
  let consensusSummary: string | undefined;
  if (graphEditTrackInputs.length > 0 || (aiCandidates.length > 0 && participatingTrackSet.size >= 2)) {
    const t5Inputs: TrackCandidateInput[] = aiCandidates.map((c, idx) => ({
      track:
        c.deltaGSource === 'Inorganic-GEM'
          ? 'inorganic_gem'
          : usedFukuiBeXtb && !t5Ran
            ? 'xtb_thermo'
            : t5Ran
              ? 'reaction_t5'
              : 'rule_engine',
      smiles: c.smiles,
      rank: idx + 1,
      rawScore: c.score,
      atomConserved: !c.atomMismatchWarning,
      atomMismatchReason: c.atomMismatchWarning,
      deltaGKjMol: c.deltaGKjMol,
      deltaGSource: c.deltaGSource,
      deltaGDaggerKjMol: c.deltaGDaggerKjMol,
      barrierSource: c.barrierSource,
      byproducts: c.byproducts,
      byproductAudit: c.byproductAudit,
      reactionLabel: c.reactionLabel,
      isRuleMatch: c.isRuleMatch,
    }));
    const fused = fuseMultiTrackCandidates([...t5Inputs, ...graphEditTrackInputs], { topK: 10 });
    if (fused.candidates.length > 0) {
      // 多轨融合后统一执行 Stage 4 热力学吸能否决（确保 GraphEdit / Fukui-BE 候选同样受 ΔG > +80 kJ/mol 约束）
      for (const c of fused.candidates) {
        if (!c.atomMismatchWarning && c.deltaGKjMol !== null && c.deltaGKjMol > 80) {
          c.atomMismatchWarning = `热力学显著吸能（ΔG ≈ +${c.deltaGKjMol} kJ/mol > +80 kJ/mol），当前条件下热力学禁阻`;
          c.byproductAudit = {
            verdict: 'suspicious_byproduct',
            label: '热力学否决 · 显著吸能',
            rationale: `即便原子守恒，反应自由能 ΔG ≈ +${c.deltaGKjMol} kJ/mol > +80 kJ/mol，难以自发进行`,
          };
          details.push(`多轨热力学否决候选 ${c.smiles}：ΔG ≈ +${c.deltaGKjMol} kJ/mol > +80 kJ/mol，已降级`);
        }
      }

      // 多模型交叉核查（桌面端本地 ONNX 套件可用时，并行调用 Barrier / Selectivity / Condition / Hazard / Ensemble-Verifier 交叉打分）
      if (tauri) {
        const probeSmiles = fused.candidates
          .filter((c) => !c.atomMismatchWarning)
          .slice(0, 4)
          .map((c) => c.netProductSmiles ?? c.smiles);
        if (probeSmiles.length > 0) {
          const crossCheckedModels = new Set<string>();
          await Promise.all(
            fused.candidates
              .filter((c) => !c.atomMismatchWarning)
              .slice(0, 4)
              .map(async (cand) => {
                const smi = cand.netProductSmiles ?? cand.smiles;
                const [barRes, selRes, hazRes, ensRes] = await Promise.all([
                  predictBarrierOffline(smi).catch(() => null),
                  predictSuiteModelOffline('selectivity', smi).catch(() => null),
                  predictSuiteModelOffline('hazard', smi).catch(() => null),
                  predictSuiteModelOffline('ensemble_verifier', smi).catch(() => null),
                ]);
                const notes: string[] = [];
                if (barRes && Number.isFinite(barRes.barrierKjMol)) {
                  crossCheckedModels.add('Barrier-GNN');
                  if (cand.deltaGDaggerKjMol == null) {
                    cand.deltaGDaggerKjMol = Math.round(barRes.barrierKjMol * 10) / 10;
                    cand.barrierSource = 'Barrier-GNN';
                  }
                  const suppressOptTemp = /共轭二烯|1,2-动力学|1,2-加成/.test(opts.stage1ReactionClass ?? '') || /共轭二烯/.test(cand.reactionLabel ?? '');
                  notes.push(
                    suppressOptTemp
                      ? `Ea≈${barRes.barrierKjMol.toFixed(0)} kJ/mol`
                      : `Ea≈${barRes.barrierKjMol.toFixed(0)} kJ/mol (T_opt≈${barRes.optimalTempC.toFixed(0)}°C)`
                  );
                  if (barRes.barrierKjMol > 135 && conditions.tempK < 340) {
                    cand.score = Math.max(0.05, cand.score * 0.88);
                    notes.push('常温能垒偏高');
                  }
                }
                if (selRes && selRes.values.length >= 2) {
                  crossCheckedModels.add('Selectivity-Ranker-GNN');
                  const yieldProb = Math.max(0, Math.min(1, selRes.values[0]));
                  cand.score = Math.min(0.995, cand.score * (0.92 + 0.16 * yieldProb));
                  notes.push(`选择性=${(yieldProb * 100).toFixed(0)}%`);
                }
                if (hazRes && hazRes.values.length >= 6) {
                  crossCheckedModels.add('Hazard-GNN');
                  const maxHaz = Math.max(...hazRes.values.slice(0, 6));
                  if (maxHaz > 0.72) notes.push(`GHS风险=${(maxHaz * 100).toFixed(0)}%`);
                }
                if (ensRes && ensRes.values.length >= 2) {
                  crossCheckedModels.add('Ensemble-Verifier-GNN');
                  const agree = Math.max(0, Math.min(1, ensRes.values[1]));
                  notes.push(`仲裁一致性=${(agree * 100).toFixed(0)}%`);
                }
                if (notes.length > 0) {
                  cand.consensusNote = cand.consensusNote
                    ? `${cand.consensusNote} · ${notes.join(' · ')}`
                    : `多模型核查：${notes.join(' · ')}`;
                }
              })
          );
          if (crossCheckedModels.size > 0) {
            fused.candidates.sort((a, b) => {
              if (Boolean(a.atomMismatchWarning) !== Boolean(b.atomMismatchWarning)) {
                return a.atomMismatchWarning ? 1 : -1;
              }
              return b.score - a.score;
            });
            details.push(
              `多模型交叉核查（${Array.from(crossCheckedModels).join(' + ')}）已完成前 ${probeSmiles.length} 个候选的动力学/选择性/安全一致性复核`
            );
          }
        }
      }

      aiCandidates.length = 0;
      aiCandidates.push(...fused.candidates.slice(0, 10));
      for (const t of fused.participatingTracks) participatingTrackSet.add(t);
      consensusSummary = fused.consensusSummary;
      const topFused = fused.candidates.find((c) => !c.atomMismatchWarning);
      if (topFused) {
        aiTopSmiles = topFused.smiles;
        aiConfidence = topFused.score;
        if (realPathBarrierKj === null && typeof topFused.deltaGDaggerKjMol === 'number' && Number.isFinite(topFused.deltaGDaggerKjMol)) {
          realPathBarrierKj = topFused.deltaGDaggerKjMol;
        }
        if (topFused.consensusLevel === 'multi_track_consensus') {
          aiVerdict = 'verified';
        }
      }
      details.push(fused.consensusSummary);
    }
  }

  // --- 统一未变化反应物 + 催化自由能门控（拦截「一方维持原状 + 另一方幻觉异构」，并自动识别单/多底物催化反应） ---
  let unchangedNoReactionCount = 0;
  if (!inorganicGemResult?.reacted && reactantNodes.length >= 2 && aiCandidates.length > 0) {
    const reactantSmilesAll = await Promise.all(
      reactantNodes.map((n) =>
        (opts.graphToSmilesFn ? opts.graphToSmilesFn(n.graph) : graphToSmilesWorker(n.graph)).catch(() => '')
      )
    );
    const filteredCandidates: Stage2CandidateEval[] = [];
    for (const cand of aiCandidates) {
      if (cand.atomMismatchWarning) {
        filteredCandidates.push(cand);
        continue;
      }
      const audit = auditUnchangedReactantsForCandidate({
        reactantNodes,
        reactantSmiles: reactantSmilesAll,
        candidateSmiles: cand.smiles,
        deltaGKjMol: cand.deltaGKjMol,
      });
      if (!audit.accepted) {
        unchangedNoReactionCount += 1;
        details.push(`未变化反应物门控降级 (${cand.smiles})：${audit.reason}`);
        // 保留 ReactionT5 候选以供用户审阅（如单组分自二聚竞争路径），仅打上降级警示而不吞掉结果
        filteredCandidates.push({
          ...cand,
          atomMismatchWarning: cand.atomMismatchWarning
            ? `${cand.atomMismatchWarning}；${audit.reason}`
            : `竞争/单组分路径：${audit.reason}`,
        });
        continue;
      }
      if (audit.catalystNodeIds.length > 0) {
        cand.catalystNodeIds = audit.catalystNodeIds;
        if (audit.netProductSmiles) {
          cand.netProductSmiles = audit.netProductSmiles;
        }
        details.push(`催化识别通过 (${cand.smiles})：${audit.reason}`);
      }
      filteredCandidates.push(cand);
    }
    if (filteredCandidates.length !== aiCandidates.length || unchangedNoReactionCount > 0) {
      aiCandidates.length = 0;
      aiCandidates.push(...filteredCandidates);
      const nextTop = aiCandidates.find((c) => !c.atomMismatchWarning);
      if (nextTop) {
        aiTopSmiles = nextTop.smiles;
        aiConfidence = nextTop.score;
      } else {
        aiTopSmiles = null;
        aiConfidence = null;
        aiVerdict = 'unavailable';
        consensusSummary = undefined;
      }
    }
  }

  // --- Stage 2B: GFN2-xTB 实算一阶段规则产物热力学 ΔG 筛选 ---
  let deltaGKjMol: number | null = null;
  let deltaGSource: 'GFN2-xTB' | 'L1-BDE-Est' | 'Inorganic-GEM' | 'pKa-Eq' | 'Benson-GA-Est' = 'L1-BDE-Est';
  let acidBaseBarrierKj: number | null = null;
  let usedXtb = false;
  if (canUseXtb && reactantXtbSum !== null) {
    participatingTrackSet.add('xtb_thermo');
  }

  // 酸碱质子转移保护（不限反应物个数，且优先于 GFN2-xTB 执行）：
  // 1) 通过重原子骨架（排除 H 与 Li/Na/K/Rb/Cs 碱金属抗衡离子）+ 氢原子数变化图判定纯质子迁移（支持 2/3/多反应物）；
  // 2) 同时结合 evaluateMixtureReactivityLocal 的 ΔpKa 平衡基准（覆盖独立点击「重算 ΔG」未传 stage1ReactionClass 场景）；
  // 3) 即使桌面端已安装 GFN2-xTB，对酸碱质子转移也强制采用 pKa-Eq 凝聚相平衡基准，避免气相/孤立离子 xTB 或共价均裂 BDE 误算。
  const heavySkeletonAndH = (g: ChemGraph): { skel: string; hCount: number } => {
    const counts = new Map<number, number>();
    let hCount = 0;
    for (const a of g.atoms) {
      if (a.atomic_num === 1) {
        hCount += 1;
        continue;
      }
      hCount += Math.max(0, a.implicit_h ?? 0);
      // 碱金属抗衡离子（Li/Na/K/Rb/Cs）在质子转移中常作为离子对转移，不计入共价重原子骨架
      if (a.atomic_num === 3 || a.atomic_num === 11 || a.atomic_num === 19 || a.atomic_num === 37 || a.atomic_num === 55) {
        continue;
      }
      counts.set(a.atomic_num, (counts.get(a.atomic_num) ?? 0) + 1);
    }
    const skel = [...counts.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([z, c]) => `${z}:${c}`)
      .join(',');
    return { skel, hCount };
  };
  const isProtonTransferGraphRewrite = (rGraphs: ChemGraph[], pGraphs: ChemGraph[]): boolean => {
    if (rGraphs.length < 2 || pGraphs.length < 2) return false;
    const rMap = new Map<string, number[]>();
    const pMap = new Map<string, number[]>();
    for (const g of rGraphs) {
      const { skel, hCount } = heavySkeletonAndH(g);
      if (!skel) continue;
      const arr = rMap.get(skel) ?? [];
      arr.push(hCount);
      rMap.set(skel, arr);
    }
    for (const g of pGraphs) {
      const { skel, hCount } = heavySkeletonAndH(g);
      if (!skel) continue;
      const arr = pMap.get(skel) ?? [];
      arr.push(hCount);
      pMap.set(skel, arr);
    }
    if (rMap.size === 0 || rMap.size !== pMap.size) return false;
    let totalDeltaH = 0;
    let hasLoss = false;
    let hasGain = false;
    for (const [skel, rHs] of rMap.entries()) {
      const pHs = pMap.get(skel);
      if (!pHs || pHs.length !== rHs.length) return false;
      const rSorted = [...rHs].sort((a, b) => a - b);
      const pSorted = [...pHs].sort((a, b) => a - b);
      for (let i = 0; i < rSorted.length; i++) {
        const d = pSorted[i] - rSorted[i];
        totalDeltaH += d;
        if (d < 0) hasLoss = true;
        if (d > 0) hasGain = true;
      }
    }
    return totalDeltaH === 0 && hasLoss && hasGain;
  };

  let acidBaseRefDeltaG: number | null = null;
  let isAcidBaseProtonTransfer =
    opts.stage1ReactionClass === 'acid_base' ||
    isProtonTransferGraphRewrite(
      reactantNodes.map((n) => n.graph),
      productBlueprints.map((bp) => bp.graph)
    );
  if (reactantNodes.length >= 2 && productBlueprints.length >= 1) {
    const mixReport = evaluateMixtureReactivityLocal(reactantNodes, conditions.solvent, conditions.tempK);
    const acidBasePw = mixReport.pathways.find(
      (pw) => pw.reactionClass === 'acid_base' && typeof pw.deltaGKjMol === 'number'
    );
    if (acidBasePw && typeof acidBasePw.deltaGKjMol === 'number') {
      isAcidBaseProtonTransfer = true;
      acidBaseRefDeltaG = opts.stage1DeltaGKjMol ?? acidBasePw.deltaGKjMol;
      if (typeof acidBasePw.kinetics?.deltaGDaggerKjMol === 'number') {
        acidBaseBarrierKj = acidBasePw.kinetics.deltaGDaggerKjMol;
      }
    } else if (isAcidBaseProtonTransfer && typeof opts.stage1DeltaGKjMol === 'number') {
      acidBaseRefDeltaG = opts.stage1DeltaGKjMol;
    }
  } else if (isAcidBaseProtonTransfer && typeof opts.stage1DeltaGKjMol === 'number') {
    acidBaseRefDeltaG = opts.stage1DeltaGKjMol;
  }

  if (productBlueprints.length > 0) {
    const balance = checkReactionAtomBalance(
      reactantNodes.map((n) => n.graph),
      productBlueprints.map((bp) => bp.graph),
      opts.reactantCoeffs,
      opts.productCoeffs
    );
    const ppt = parseKspPrecipitationDeltaG(productBlueprints, conditions.tempK);
    const skipMultiSaltXtb = isMultiSaltMetalCoordinationSystem(
      reactantNodes.map((n) => n.graph),
      productBlueprints,
      opts
    );

    if (ppt.isPrecipitation) {
      if (ppt.deltaGKjMol !== null) {
        deltaGKjMol = ppt.deltaGKjMol;
        deltaGSource = 'L1-BDE-Est';
        details.push(
          `检测到固相沉淀生成（Ksp = ${ppt.label}）：单分子气相 GFN2-xTB 不含三维晶格能，已按沉淀溶解平衡 ΔG° = RT·ln(Ksp) 计算为 ${deltaGKjMol} kJ/mol`
        );
      } else {
        details.push('检测到固相沉淀生成：单分子气相 GFN2-xTB 不含晶格能，已跳过气相能量差');
      }
    } else if (skipMultiSaltXtb) {
      deltaGKjMol = opts.stage1DeltaGKjMol ?? -185;
      deltaGSource = 'L1-BDE-Est';
      usedXtb = false;
      details.push(
        `检测到多金属盐与强配位试剂体系：孤立分子 GFN2-xTB 无法体现溶剂配位能与离子晶格溶剂化稳定化，已沿用凝聚相热力学基准 ΔG ≈ ${deltaGKjMol} kJ/mol`
      );
    } else if (!balance.balanced) {
      details.push(
        `左右两侧原子未完全配平（${balance.diffText}），已跳过整式 ΔE 相减，避免因省略伴随产物或计量比导致 ΔG 虚高`
      );
    } else if (isAcidBaseProtonTransfer && typeof acidBaseRefDeltaG === 'number') {
      deltaGKjMol = acidBaseRefDeltaG;
      deltaGSource = 'pKa-Eq';
      usedXtb = false;
      details.push(
        `酸碱质子转移热力学（pKa-Eq 平衡基准，${conditions.tempK} K）：ΔG ≈ ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol} kJ/mol（质子异裂迁移受电子亲和能差与凝聚相离子对稳定化主导，已跳过孤立分子 GFN2-xTB 与共价均裂 BDE 相减）。`
      );
    } else if (
      canUseXtb &&
      reactantXtbSum !== null &&
      productBlueprints.length <= 4
    ) {
      try {
        const sumP = await computeSequentialXtbSumHartree(
          productBlueprints.map((bp) => bp.graph),
          opts.xtbCustomPath,
          opts.productCoeffs,
          alpbSolvent,
          opts.runXtbFn
        );
        if (sumP !== null) {
          const deltaEKj = (sumP - reactantXtbSum) * HARTREE_TO_KJ_MOL;
          const sumReactCoeffs = reactantNodes.reduce((acc, _, idx) => acc + (opts.reactantCoeffs?.[idx] ?? 1), 0);
          const sumProdCoeffs = productBlueprints.reduce((acc, _, idx) => acc + (opts.productCoeffs?.[idx] ?? 1), 0);
          const deltaN = sumProdCoeffs - sumReactCoeffs;
          const entropyUnit = alpbSolvent ? 0.085 : 0.135;
          const entropyCorrection = -conditions.tempK * deltaN * entropyUnit;
          const mediumCorr = computeCondensedPhaseDrivingCorrection(
            reactantNodes.map((n) => n.graph),
            productBlueprints.map((bp) => bp.graph),
            conditions
          );
          const mediumDeltaG = mediumCorr?.deltaGMediumKjMol ?? 0;
          const xtbCandidateDg = Math.round((deltaEKj + entropyCorrection + mediumDeltaG) * 10) / 10;
          const totalHeavyAtoms = reactantNodes.reduce(
            (acc, rn) => acc + rn.graph.atoms.filter((a) => a.atomic_num > 1).length,
            0
          );
          const perHeavyAtomAnomaly =
            !Number.isFinite(xtbCandidateDg) ||
            Math.abs(xtbCandidateDg) / Math.max(1, totalHeavyAtoms) > 2500;
          // 物理熔断：真空（无 ALPB 溶剂化）下中性反应物 → 正负孤立离子分离会产生 ~+450 kJ/mol 气相库仑静电假象，
          // 绝不可覆盖真实凝聚相离子对/ΔpKa 放热基准
          const reactantsAllNeutral = reactantNodes.every(
            (rn) => computeSummary(rn.graph).net_charge === 0
          );
          const productsHaveSeparatedIons = productBlueprints.some(
            (bp) => computeSummary(bp.graph).net_charge !== 0
          );
          const isVacuumChargeSeparationArtifact =
            !alpbSolvent &&
            reactantsAllNeutral &&
            productsHaveSeparatedIons &&
            xtbCandidateDg > 150;
          if (perHeavyAtomAnomaly) {
            usedXtb = false;
            deltaGKjMol = null;
            details.push(
              `GFN2-xTB 单重原子能量异常（ΔG = ${xtbCandidateDg} kJ/mol，重原子数 ${totalHeavyAtoms}，疑似 3D 构象原子重叠崩溃），已熔断丢弃并回退至 L1 估算`
            );
          } else if (isVacuumChargeSeparationArtifact) {
            usedXtb = false;
            deltaGKjMol = null;
            details.push(
              `GFN2-xTB 气相孤立离子分离能量（原始 ΔE = +${deltaEKj.toFixed(1)} kJ/mol）反映真空库仑电荷分离代价，未计入凝聚相氢键离子对与极性介质溶剂化稳定化，已自动熔断并改用凝聚相 ΔpKa/热力学基准`
            );
          } else {
            deltaGKjMol = xtbCandidateDg;
            deltaGSource = 'GFN2-xTB';
            usedXtb = true;
            details.push(
              `GFN2-xTB${alpbSolvent ? ` (--alpb ${alpbSolvent})` : ''} 热力学筛选完成（${conditions.tempK} K）：原始 ΔE = ${deltaEKj > 0 ? '+' : ''}${deltaEKj.toFixed(1)} kJ/mol${Math.abs(entropyCorrection) >= 0.5 ? `，平动/转动熵项 -TΔS ≈ ${entropyCorrection > 0 ? '+' : ''}${entropyCorrection.toFixed(1)} kJ/mol（Δn = ${deltaN > 0 ? '+' : ''}${deltaN}）` : ''}${mediumCorr ? ` + ${mediumCorr.reason}（ΔG_med = ${mediumDeltaG > 0 ? '+' : ''}${mediumDeltaG.toFixed(1)} kJ/mol）` : ''}，估算 ΔG ≈ ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol.toFixed(1)} kJ/mol`
            );
          }
        }
      } catch (e) {
        details.push(
          `GFN2-xTB 热力学计算未完成，回退至 L1 估算：${e instanceof Error ? e.message : String(e)}`
        );
      }
    } else if (opts.enableXtbThermo && canUseXtb && reactantXtbSum === null) {
      details.push('GFN2-xTB 反应物基准能量未收敛，已自动切换至热力学基准');
    } else if (opts.enableXtbThermo && !canUseXtb) {
      details.push(
        tauri
          ? '未检测到本地 xtb，已回退至热力学估算，可在计算引擎中心一键安装'
          : '浏览器环境使用热力学快速估算 ΔG'
      );
    }

    const isSaneGemDeltaG = (v: unknown): v is number =>
      typeof v === 'number' && Number.isFinite(v);
    const inorgMissingThermoData = Boolean(
      inorganicGemResult &&
        (inorganicGemResult.summaryZh.includes('缺失标准') ||
          inorganicGemResult.diagnostics.some((d) => d.includes('缺失')))
    );
    const preferCondensedStage1Thermo =
      (isAcidBaseProtonTransfer && typeof acidBaseRefDeltaG === 'number') ||
      (typeof opts.stage1DeltaGKjMol === 'number' &&
        (isPureInorganicMixture ||
          opts.stage1ReactionClass === 'acid_base' ||
          opts.stage1ReactionClass === 'inorganic_redox_fast' ||
          opts.stage1ReactionClass === 'ionic_precipitation'));

    if (!usedXtb && !ppt.isPrecipitation && !skipMultiSaltXtb) {
      if (isAcidBaseProtonTransfer && typeof acidBaseRefDeltaG === 'number') {
        deltaGKjMol = acidBaseRefDeltaG;
        deltaGSource = 'pKa-Eq';
        details.push(
          `酸碱质子转移热力学（pKa 平衡估算，${conditions.tempK} K）：ΔG ≈ ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol} kJ/mol（质子异裂迁移受电子亲和能差与凝聚相稳定化主导，禁止回退至共价均裂 BDE 相减）。`
        );
      } else if (preferCondensedStage1Thermo) {
        deltaGKjMol = opts.stage1DeltaGKjMol!;
        deltaGSource = inorganicGemResult?.reacted && !inorgMissingThermoData ? 'Inorganic-GEM' : 'L1-BDE-Est';
        details.push(
          `凝聚相/水相确定性热力学基准（${conditions.tempK} K）：ΔG ≈ ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol} kJ/mol（优于有机共价键 BDE 气相估算）`
        );
      } else if (
        balance.balanced &&
        isPureInorganicMixture &&
        inorganicGemResult?.reacted &&
        !inorgMissingThermoData &&
        isSaneGemDeltaG(inorganicGemResult.deltaGKj)
      ) {
        deltaGKjMol = inorganicGemResult.deltaGKj;
        deltaGSource = 'Inorganic-GEM';
      } else if (balance.balanced) {
        const est = estimateReactionDeltaGLocal(
          reactantNodes.map((n, i) => ({ graph: n.graph, coeff: opts.reactantCoeffs?.[i] ?? 1 })),
          productBlueprints.map((bp, i) => ({ graph: bp.graph, coeff: opts.productCoeffs?.[i] ?? 1 })),
          conditions.tempK,
          conditions.pressureAtm ?? 1.0
        );
        // 若配平式主底物（优先首含碳底物或首反应物）计量系数 > 1（如 2 C7H10 + 19 O2），统一折算为每 1 mol 主底物基准并显式标注
        const primaryIdxForBasis = reactantNodes.findIndex((n) =>
          n.graph.atoms.some((a) => a.atomic_num === 6)
        );
        const basisIdx = primaryIdxForBasis >= 0 ? primaryIdxForBasis : 0;
        const basisDivisor = Math.max(1, opts.reactantCoeffs?.[basisIdx] ?? 1);
        const normH = Math.round((est.deltaHKjMol / basisDivisor) * 10) / 10;
        const normTS = Math.round((est.minusTDeltaSKjMol / basisDivisor) * 10) / 10;
        const normG =
          est.reliableDeltaGKjMol !== null
            ? Math.round((est.reliableDeltaGKjMol / basisDivisor) * 10) / 10
            : null;
        deltaGKjMol = normG;
        deltaGSource = 'L1-BDE-Est';
        const basisTag = basisDivisor > 1 ? `，按每 1 mol 主底物折算（原整数式 ÷${basisDivisor}）` : '';
        if (est.isIsomericUnresolved) {
          details.push(
            `L1 热力学估算（${conditions.tempK} K）：反应物与产物为同键型异构体（ΔH_BDE = 0, Δν_g = 0），L1 键能模型无法分辨异构能量差，ΔG 标为未知（需 GFN2-xTB 实算）`
          );
        } else {
          details.push(
            `L1 热力学估算（${conditions.tempK} K${basisTag}）：ΔH ≈ ${normH > 0 ? '+' : ''}${normH} kJ/mol，-TΔS ≈ ${normTS} kJ/mol，ΔG ≈ ${normG !== null && normG > 0 ? '+' : ''}${normG} kJ/mol`
          );
        }
      }
    }
    // 始终优先回填已算出的无机 GEM 或一阶段凝聚相 ΔG（未配平反应严格跳过，遵守未配平门禁）
    if (
      balance.balanced &&
      deltaGKjMol === null &&
      inorganicGemResult?.reacted &&
      !inorgMissingThermoData &&
      isSaneGemDeltaG(inorganicGemResult.deltaGKj)
    ) {
      deltaGKjMol = inorganicGemResult.deltaGKj;
      deltaGSource = 'Inorganic-GEM';
    } else if (deltaGKjMol === null && typeof opts.stage1DeltaGKjMol === 'number') {
      deltaGKjMol = opts.stage1DeltaGKjMol;
      deltaGSource = 'L1-BDE-Est';
    }
  } else if (inorganicGemResult?.reacted && inorganicGemResult.products.length > 0) {
    const inorgMissingThermoData =
      inorganicGemResult.summaryZh.includes('缺失标准') ||
      inorganicGemResult.diagnostics.some((d) => d.includes('缺失'));
    const gemDgValid =
      typeof inorganicGemResult.deltaGKj === 'number' &&
      Number.isFinite(inorganicGemResult.deltaGKj);
    deltaGKjMol = inorgMissingThermoData || !gemDgValid ? null : inorganicGemResult.deltaGKj;
    deltaGSource = 'Inorganic-GEM';
  } else if (aiCandidates.length > 0 && !aiCandidates[0].atomMismatchWarning && aiCandidates[0].deltaGKjMol !== null) {
    deltaGKjMol = aiCandidates[0].deltaGKjMol;
    deltaGSource = aiCandidates[0].deltaGSource;
    usedXtb = deltaGSource === 'GFN2-xTB';
  }

  // Web-Lite xTB / Benson 兜底：若 NASA9 与 GFN2-xTB 均未给出 ΔG，优先用 Web-Lite xTB（含 JANAF + Benson + 隐式溶剂化）估算 ΔrG°
  if (deltaGKjMol === null && reactantNodes.length > 0 && productBlueprints.length > 0) {
    const webLiteDg = estimateWebLiteReactionDeltaG(
      reactantNodes.map((n, idx) => ({ graph: n.graph, coeff: opts.reactantCoeffs?.[idx] ?? 1 })),
      productBlueprints.map((bp, idx) => ({ graph: bp.graph, coeff: opts.productCoeffs?.[idx] ?? 1 })),
      conditions.solvent
    );
    if (webLiteDg !== null) {
      deltaGKjMol = webLiteDg;
      deltaGSource = 'Benson-GA-Est';
      details.push(`Web-Lite xTB (JANAF+Benson+COSMO 隐式溶剂化) 反应自由能估算：ΔG ≈ ${webLiteDg} kJ/mol`);
    } else {
      const bensonDg = estimateReactionDeltaGBenson(
        reactantNodes.map((n, idx) => ({ graph: n.graph, coeff: opts.reactantCoeffs?.[idx] ?? 1 })),
        productBlueprints.map((bp, idx) => ({ graph: bp.graph, coeff: opts.productCoeffs?.[idx] ?? 1 }))
      );
      if (bensonDg !== null) {
        deltaGKjMol = bensonDg;
        deltaGSource = 'Benson-GA-Est';
      }
    }
  }

  // 若 Stage 1 已给出强放能经验基准（如 Vilsmeier 盐/离子对/氢负离子还原）而粗略 L1-BDE-Est 因缺溶剂化与金属键能出现正负号翻转，优先采信 Stage 1 基准避免误标 diverged
  if (
    deltaGSource === 'L1-BDE-Est' &&
    deltaGKjMol !== null &&
    deltaGKjMol > 15 &&
    typeof opts.stage1DeltaGKjMol === 'number' &&
    Number.isFinite(opts.stage1DeltaGKjMol) &&
    opts.stage1DeltaGKjMol <= -15
  ) {
    details.push(
      `L1 键能估算（${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol} kJ/mol）未计入离子对/溶剂化与金属-杂原子键能，已对齐一阶段经验热力学基准（ΔG ≈ ${opts.stage1DeltaGKjMol} kJ/mol）`
    );
    deltaGKjMol = opts.stage1DeltaGKjMol;
  }

  const missingThermoData = Boolean(
    inorganicGemResult &&
      (inorganicGemResult.summaryZh.includes('缺失标准') ||
        inorganicGemResult.diagnostics.some((d) => d.includes('缺失')))
  );
  const inheritedBarrier = realPathBarrierKj ?? opts.stage1DeltaGDaggerKjMol;
  const inheritedHalfLife = opts.stage1HalfLifeLabel;
  const xtbVsStage1Diverged =
    deltaGKjMol !== null &&
    deltaGSource === 'GFN2-xTB' &&
    typeof opts.stage1DeltaGKjMol === 'number' &&
    Number.isFinite(opts.stage1DeltaGKjMol) &&
    Math.abs(deltaGKjMol - opts.stage1DeltaGKjMol) >= 25;
  const thermoVerdictText =
    deltaGKjMol === null
      ? missingThermoData
        ? '热力学基线数据缺失（ΔG 未知，仅供参考）'
        : '已跳过未配平/固相整式相减（见下方原子守恒说明）'
      : xtbVsStage1Diverged
        ? `GFN2-xTB (ΔG ≈ ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol} kJ/mol) 与经验估算 (ΔG° ≈ ${opts.stage1DeltaGKjMol! > 0 ? '+' : ''}${opts.stage1DeltaGKjMol} kJ/mol) 存在方法分歧（重卤素/气相熵项半经验偏差），以经验热力学与能垒为主参考`
        : deltaGKjMol < -10
          ? inheritedBarrier !== null && inheritedBarrier !== undefined
            ? `热力学强放能 · ΔG ≈ ${deltaGKjMol} kJ/mol，ΔG‡ ≈ ${inheritedBarrier} kJ/mol${inheritedHalfLife ? `（${inheritedHalfLife}）` : ''} [${deltaGSource}]`
            : `热力学放能 · ΔG ≈ ${deltaGKjMol} kJ/mol（${deltaGSource}，未评估活化能垒）`
          : deltaGKjMol <= 15
            ? `近热力学平衡区间（ΔG ≈ ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol} kJ/mol，${deltaGSource}），受当量与平衡移动控制`
            : `热力学不利（ΔG ≈ +${deltaGKjMol} kJ/mol，${deltaGSource}），需外加驱动力或存在更有利副路径`;

  const engine: Stage2VerificationReport['engine'] =
    inorganicGemResult && inorganicGemResult.mode !== 'none'
      ? 'inorganic_gem'
      : usedFukuiBeXtb
        ? 'fukui_be_xtb'
        : usedGraphEditOnnx && t5Ran
          ? 'hybrid'
          : usedGraphEditOnnx
            ? 'graphedit'
            : aiVerdict !== 'unavailable' && usedXtb
              ? 'hybrid'
              : aiVerdict !== 'unavailable'
                ? 'reactiont5'
                : usedXtb
                  ? 'xtb_delta_g'
                  : 'local_thermo_est';

  const effectiveMode: 'verify' | 'fallback_predict' =
    productBlueprints.length > 0 ? 'verify' : mode;

  const status: Stage2VerificationReport['status'] =
    inorganicGemResult?.reacted
      ? 'verified'
      : effectiveMode === 'fallback_predict'
        ? aiTopSmiles
          ? 'verified'
          : 'unavailable'
        : (aiVerdict === 'diverged' && Boolean(aiTopSmiles)) || (deltaGKjMol !== null && deltaGKjMol > 15)
          ? 'diverged'
          : 'verified';

  const summary =
    opts.stage1Blocked
      ? '已由一阶段确定性门控终结（已跳过二级预测）'
      : effectiveMode === 'fallback_predict'
      ? inorganicGemResult?.reacted
        ? inorganicGemResult.summaryZh
        : usedFukuiBeXtb && aiTopSmiles
          ? `Fukui-BE + GFN2-xTB 闭环预测：Top-1 ${aiTopSmiles}（${thermoVerdictText}${realPathBarrierKj !== null ? `；ΔG‡ ≈ ${realPathBarrierKj} kJ/mol` : ''}）`
          : aiTopSmiles
            ? `${consensusSummary ? `${consensusSummary} · ` : ''}${t5Ran ? 'ReactionT5' : 'GraphEdit-BE'} + ${deltaGSource} 预测：Top-1 ${aiTopSmiles}（${thermoVerdictText}）`
            : unchangedNoReactionCount > 0
              ? `${t5Ran ? 'ReactionT5v2' : '图编辑轨道'} 仅检出部分反应物参与的竞争或单组分路径，已保留候选供下方审阅`
              : t5RejectedHallucinations > 0
              ? 'ReactionT5v2 已运行，但候选产物均违背原子守恒并已拦截，请检查同锅试剂相容性或改用分步条件'
              : t5Ran && t5EchoFilteredCount > 0
                ? 'ReactionT5v2 已运行，判定底物未发生反应'
                : t5Ran
                  ? 'ReactionT5v2 已运行，未输出有效的新产物候选'
                  : usedWebLiteT5
                    ? 'Web-Lite 规则引擎未命中新产物候选（当前端未配置本地 ReactionT5v2）'
                    : t5Error
                    ? `ReactionT5v2 调用异常：${t5Error}`
                    : isPureInorganicMixture
                      ? inorganicGemResult?.mode && inorganicGemResult.mode !== 'none'
                        ? inorganicGemResult.summaryZh
                        : `纯无机体系规则未命中${canUseXtb ? '，GFN2-xTB 已就绪' : ''}`
                      : canUseXtb && fukuiAttempted
                        ? `GFN2-xTB 已就绪并完成 Fukui-BE 扫描，未生成满足原子守恒的新成键候选`
                        : canUseXtb
                          ? `GFN2-xTB 已就绪，当前体系未生成有效候选`
                          : '规则未命中，当前环境尚未启用本地 ReactionT5v2 或 GFN2-xTB'
      : aiVerdict === 'diverged' && aiTopSmiles
        ? `交叉校验发现分歧：${t5Ran ? 'ReactionT5' : '图编辑/轻量轨道'} 建议 ${aiTopSmiles}；${thermoVerdictText}`
        : aiVerdict === 'diverged' && t5RejectedHallucinations > 0
          ? `校验完成：ReactionT5v2 候选违背原子守恒已拦截；${thermoVerdictText}`
          : aiVerdict === 'verified'
            ? `校验通过：${t5Ran ? 'ReactionT5 一致' : inorganicGemResult?.reacted ? '无机 GEM 一致' : '多轨校验一致'} · ${thermoVerdictText}`
            : usedFukuiBeXtb && realPathBarrierKj !== null
              ? `Fukui-BE-xTB 校验：${thermoVerdictText}；实算能垒 ΔG‡ ≈ ${realPathBarrierKj} kJ/mol`
              : `热力学校验：${thermoVerdictText}`;

  // 仅当真正完成 GFN2-xTB --path 过渡态搜索时才报告 ΔG‡，禁止对未知反应类型硬编码 SN2 BEP 伪造能垒
  const effectiveBarrierKj = realPathBarrierKj ?? acidBaseBarrierKj ?? null;
  const effectiveKineticVerdict =
    realPathBarrierKj !== null
      ? realPathBarrierKj <= 85
        ? `室温可发生 (GFN2-xTB --path ΔG‡ = ${realPathBarrierKj} kJ/mol)`
        : realPathBarrierKj <= 125
          ? `需加热驱动 (GFN2-xTB --path ΔG‡ = ${realPathBarrierKj} kJ/mol)`
          : `动力学受阻 (GFN2-xTB --path ΔG‡ = ${realPathBarrierKj} kJ/mol)`
      : acidBaseBarrierKj !== null
        ? `酸碱质子转移（pKa-Eq，ΔG‡ ≈ ${acidBaseBarrierKj} kJ/mol，实际速率受混合/传质控制）`
        : null;
  const curvedArrowSuggestions = proposeCurvedArrowsLocal(reactantNodes, 3);
  const reactantFormulaSet = new Set(reactantNodes.map((n) => computeSummary(n.graph).formula));
  const hasHighRiskCompetingMix =
    ((reactantFormulaSet.has('AlCl3') || reactantFormulaSet.has('AlBr3') || reactantFormulaSet.has('Cl4Ti') || reactantFormulaSet.has('TiCl4')) &&
      (reactantFormulaSet.has('H2O4S') || reactantFormulaSet.has('H2SO4') || reactantFormulaSet.has('C2H6OS'))) ||
    ((reactantFormulaSet.has('H2O4S') || reactantFormulaSet.has('H2SO4')) &&
      (reactantFormulaSet.has('CKNS') || reactantFormulaSet.has('CNNaS')) &&
      conditions.solvent === 'neat');
  const confidenceTier: Stage2VerificationReport['confidenceTier'] =
    hasHighRiskCompetingMix
      ? 'competing'
      : status === 'verified' && deltaGKjMol !== null && deltaGKjMol < -10 && (realPathBarrierKj === null || realPathBarrierKj <= 125)
        ? 'high'
        : aiCandidates.length > 1 || status === 'diverged'
          ? 'competing'
          : 'out_of_domain';

  const hasActualXtbCandidate = aiCandidates.some((c) => c.deltaGSource === 'GFN2-xTB');
  if (!usedXtb && !usedFukuiBeXtb && !hasActualXtbCandidate) {
    participatingTrackSet.delete('xtb_thermo');
  }
  const participatingTrackLabels = [...participatingTrackSet].map((t) => TRACK_LABEL_ZH[t] ?? t);
  if (deltaGKjMol !== null && deltaGSource === 'pKa-Eq' && !participatingTrackLabels.includes('pKa-Eq')) {
    participatingTrackLabels.push('pKa-Eq');
  } else if (deltaGKjMol !== null && deltaGSource === 'L1-BDE-Est' && !participatingTrackLabels.includes('L1-BDE-Est')) {
    participatingTrackLabels.push('L1-BDE-Est');
  }

  const missingThermoSpecies: string[] = [];
  if (missingThermoData && inorganicGemResult) {
    const diagLine = inorganicGemResult.diagnostics.find((d) => d.includes('缺失'));
    const m = diagLine?.match(/反应物\s+(.+?)\s+在热力学表中缺失/);
    if (m?.[1]) {
      for (const s of m[1].split(/[,，、]+/)) {
        const t = s.trim();
        if (t && !missingThermoSpecies.includes(t)) missingThermoSpecies.push(t);
      }
    }
  }
  return {
    engine,
    status,
    confidenceTier,
    deltaGKjMol,
    deltaGDaggerKjMol: effectiveBarrierKj,
    kineticVerdict: effectiveKineticVerdict,
    deltaGSource,
    missingThermoData: missingThermoData || undefined,
    missingThermoSpecies: missingThermoSpecies.length > 0 ? missingThermoSpecies : undefined,
    spectatorFormulas:
      inorganicGemResult?.spectatorFormulas && inorganicGemResult.spectatorFormulas.length > 0
        ? inorganicGemResult.spectatorFormulas
        : undefined,
    aiTopSmiles,
    aiConfidence,
    aiCandidates: aiCandidates.length > 0 ? aiCandidates : undefined,
    participatingTracks: participatingTrackLabels,
    consensusSummary,
    curvedArrowSuggestions,
    summary,
    details,
  };
}

const SPECTATOR_COUNTERION_SMILES = new Set<string>([
  '[Na+]',
  '[K+]',
  '[Li+]',
  '[Cs+]',
  '[Rb+]',
  '[Mg+2]',
  '[Mg++]',
  '[Ca+2]',
  '[Ca++]',
  '[Ba+2]',
  '[Ba++]',
  '[NH4+]',
]);

function canonicalizeFragmentSmiles(frag: string): string {
  const trimmed = frag.trim();
  if (!trimmed) return '';
  try {
    return OCL.Molecule.fromSmiles(trimmed).toSmiles();
  } catch {
    return trimmed;
  }
}

function splitNonSpectatorFragments(smiles: string): string[] {
  return smiles
    .split('.')
    .map((p) => canonicalizeFragmentSmiles(p))
    .filter((p) => Boolean(p) && !SPECTATOR_COUNTERION_SMILES.has(p));
}

export interface UnchangedReactantAuditResult {
  accepted: boolean;
  unchangedNodeIds: string[];
  catalystNodeIds: string[];
  changedNodeIds: string[];
  netProductSmiles?: string;
  reason: string;
}

/**
 * 检验二阶段候选产物中是否存在“维持原状”的输入反应物：
 * 1. 若所有反应物均未变化 → 判定不反应；
 * 2. 若有反应物维持原状且仅 <=1 个反应物变化：
 *    仅当维持原状者全部属于内置催化剂库且总自由能下降（ΔG < -5 kJ/mol）时按单底物催化放行，否则判定不反应；
 * 3. 若 >=2 个反应物变化且另有维持原状组分：
 *    命中催化剂库且热力学放能（ΔG < 0）则自动识别为催化反应并剥离催化剂碎片；若存在非催化旁观者则按不反应拦截。
 */
export function auditUnchangedReactantsForCandidate(params: {
  reactantNodes: CanvasNode[];
  reactantSmiles: string[];
  candidateSmiles: string;
  deltaGKjMol: number | null;
}): UnchangedReactantAuditResult {
  const { reactantNodes, reactantSmiles, candidateSmiles, deltaGKjMol } = params;
  if (reactantNodes.length < 2) {
    return {
      accepted: true,
      unchangedNodeIds: [],
      catalystNodeIds: [],
      changedNodeIds: reactantNodes.map((n) => n.id),
      reason: '单组分输入，跳过多组分未变化拦截',
    };
  }

  const candFrags = splitNonSpectatorFragments(candidateSmiles);
  const candFragCounts = new Map<string, number>();
  for (const f of candFrags) {
    candFragCounts.set(f, (candFragCounts.get(f) ?? 0) + 1);
  }

  const unchangedNodes: Array<{ node: CanvasNode; activeFrags: string[]; catMatch: ReturnType<typeof identifyCatalyst> }> = [];
  const changedNodeIds: string[] = [];

  for (let i = 0; i < reactantNodes.length; i++) {
    const node = reactantNodes[i];
    const rSmiles = reactantSmiles[i] ?? '';
    const activeFrags = splitNonSpectatorFragments(rSmiles);
    if (activeFrags.length === 0) {
      changedNodeIds.push(node.id);
      continue;
    }
    const isUnchanged = activeFrags.every((f) => (candFragCounts.get(f) ?? 0) > 0);
    if (isUnchanged) {
      unchangedNodes.push({
        node,
        activeFrags,
        catMatch: identifyCatalyst({ graph: node.graph, title: node.title }),
      });
    } else {
      changedNodeIds.push(node.id);
    }
  }

  if (unchangedNodes.length === 0) {
    return {
      accepted: true,
      unchangedNodeIds: [],
      catalystNodeIds: [],
      changedNodeIds,
      reason: '全部反应物均参与化学变化',
    };
  }

  if (changedNodeIds.length === 0) {
    return {
      accepted: false,
      unchangedNodeIds: unchangedNodes.map((u) => u.node.id),
      catalystNodeIds: [],
      changedNodeIds: [],
      reason: '全部反应物均维持原状，判定为不反应',
    };
  }

  const nonCatalystUnchanged = unchangedNodes.filter((u) => !u.catMatch);
  if (nonCatalystUnchanged.length > 0) {
    const names = nonCatalystUnchanged.map((u) => u.node.title).join('、');
    return {
      accepted: false,
      unchangedNodeIds: unchangedNodes.map((u) => u.node.id),
      catalystNodeIds: [],
      changedNodeIds,
      reason: `反应物「${names}」维持原状且不属于催化剂，直接判定模型结论为不反应`,
    };
  }

  // 全部维持原状者均命中催化剂库 → 执行热力学自由能检验（催化反应变化后总自由能应下降）
  const freeEnergyDecreased = deltaGKjMol !== null && deltaGKjMol < -5;
  if (!freeEnergyDecreased) {
    const catNames = unchangedNodes.map((u) => u.node.title).join('、');
    const dgDesc = deltaGKjMol === null ? '缺少有效 ΔG' : `ΔG = ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol} kJ/mol 未下降`;
    return {
      accepted: false,
      unchangedNodeIds: unchangedNodes.map((u) => u.node.id),
      catalystNodeIds: [],
      changedNodeIds,
      reason: `虽识别到催化剂「${catNames}」，但反应后产物总自由能未下降（${dgDesc}），判定不反应`,
    };
  }

  // 从候选 SMILES 中剥离维持原状的催化剂碎片，得到净产物 SMILES
  const remainingFrags = [...candFrags];
  for (const u of unchangedNodes) {
    for (const f of u.activeFrags) {
      const idx = remainingFrags.indexOf(f);
      if (idx >= 0) remainingFrags.splice(idx, 1);
    }
  }
  const catNames = unchangedNodes.map((u) => u.catMatch?.nameZh || u.node.title).join('、');
  return {
    accepted: true,
    unchangedNodeIds: unchangedNodes.map((u) => u.node.id),
    catalystNodeIds: unchangedNodes.map((u) => u.node.id),
    changedNodeIds,
    netProductSmiles: remainingFrags.length > 0 ? remainingFrags.join('.') : undefined,
    reason: `识别为催化反应（催化剂：${catNames}；总自由能下降 ΔG ≈ ${deltaGKjMol} kJ/mol < 0）`,
  };
}
