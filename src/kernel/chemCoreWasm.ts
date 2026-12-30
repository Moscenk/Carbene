/**
 * Rust `chem-core` WebAssembly 单一事实来源桥接层（Web Demo 与 Node 测试共用）
 * 桌面端通过 Tauri IPC 直接调用原生 Rust `chem-core`；
 * Web 端通过本模块调用同一份 Rust 代码编译出的 `chem_core_wasm_bg.wasm`，消除双内核行为漂移。
 */
import initWasm, {
  initSync,
  analyze_graph_json,
  chem_core_version,
  evaluate_18e_rule_json,
  export_acs_svg_json,
  export_latex_chemfig_json,
  parse_molfile_v2000_json,
  parse_sdf_batch_json,
  recompute_stoich_dag_json,
  run_curved_arrows_json,
  solve_inorganic_gem_json,
  estimate_vbt_salt_thermo_json,
  run_adcr_explore_json,
  generate_graph_reactions_json,
  generate_iupac_name_json,
  run_reaction_engine_v2_json,
  estimate_physchem_json,
  create_reaction_session_json,
  step_reaction_session_json,
  solve_eht_orbitals_json,
  compute_eht_mo_grid_f32,
  compute_eht_mo_cube_json,
  solve_reaction_kinetics_ode_json,
  compute_condition_selectivity_map_json,
  analyze_delocalized_pi_core_json,
  analyze_bimolecular_fmo_json,
  classify_mixture_json,
  query_standard_potentials_json,
  predict_redox_cell_json,
  all_ghs_profiles_json,
  evaluate_ghs_hazards_json,
  query_ksp_table_json,
  query_pka_anchors_json,
  detect_contractible_groups_v2_json,
  synthesize_inorganic_smiles_str,
  open_cyclic_hemiacetal_json,
  analyze_polymer_sru_json,
  expand_polymer_to_oligomer_json,
  evaluate_polymer_reaction_json,
  enumerate_constitutional_isomers_batch_json,
  parse_smiles_json,
} from '../wasm/chem_core_wasm/chem_core_wasm.js';
import type {
  AnalyzeGraphResponse,
  CanvasDocument,
  ChemGraph,
  CurvedArrowOp,
  ElectronCountReport,
  MechanismResult,
  SdfBatchRow,
} from './types';

let wasmReady = false;
let wasmInitPromise: Promise<boolean> | null = null;
let wasmInitError: string | null = null;

export function isChemCoreWasmReady(): boolean {
  return wasmReady;
}

export function getChemCoreWasmError(): string | null {
  return wasmInitError;
}

/**
 * 幂等初始化 Rust `chem-core` WASM 模块：
 * - 浏览器环境：使用 Vite 打包后的 `.wasm` 资源 URL 异步流式实例化
 * - Node 测试环境：直接同步读取本地 `.wasm` 字节并调用 `initSync`
 */
export async function ensureChemCoreWasm(): Promise<boolean> {
  if (wasmReady) return true;
  if (wasmInitPromise) return wasmInitPromise;

  wasmInitPromise = (async () => {
    try {
      const proc = (globalThis as { process?: { versions?: { node?: string }; cwd?: () => string } }).process;
      const isNode = Boolean(proc?.versions?.node) && typeof window === 'undefined';

      if (isNode && proc?.cwd) {
        // Node 自动化测试环境：动态加载 node:fs 并同步实例化编译产物，避免污染浏览器构建
        const fsSpec = 'node:' + 'fs';
        const pathSpec = 'node:' + 'path';
        const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
          readFileSync: (p: string) => Uint8Array;
        };
        const pathMod = (await import(/* @vite-ignore */ pathSpec)) as {
          resolve: (...segs: string[]) => string;
        };
        const wasmPath = pathMod.resolve(
          proc.cwd(),
          'src',
          'wasm',
          'chem_core_wasm',
          'chem_core_wasm_bg.wasm'
        );
        const bytes = fsMod.readFileSync(wasmPath);
        initSync({ module: bytes });
      } else {
        const wasmUrl = new URL(
          '../wasm/chem_core_wasm/chem_core_wasm_bg.wasm',
          import.meta.url
        );
        await initWasm({ module_or_path: wasmUrl });
      }
      wasmReady = true;
      wasmInitError = null;
      return true;
    } catch (err) {
      wasmInitError = err instanceof Error ? err.message : String(err);
      wasmReady = false;
      return false;
    }
  })();

  return wasmInitPromise;
}

export function getChemCoreWasmVersion(): string {
  if (!wasmReady) return 'uninitialized';
  return chem_core_version();
}

/** 同步 L1 感知与诊断（Rust chem-core 单一事实源，WASM 就绪时供 localKernel.ts 直接委托，消除 TS/Rust 双写漂移） */
export function analyzeGraphWasmSync(
  graph: ChemGraph,
  perceiveH: boolean
): AnalyzeGraphResponse | null {
  if (!wasmReady) return null;
  try {
    const out = analyze_graph_json(JSON.stringify(graph), perceiveH);
    return JSON.parse(out) as AnalyzeGraphResponse;
  } catch {
    return null;
  }
}

export async function analyzeGraphWasm(
  graph: ChemGraph,
  perceiveH: boolean
): Promise<AnalyzeGraphResponse> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = analyze_graph_json(JSON.stringify(graph), perceiveH);
  return JSON.parse(out) as AnalyzeGraphResponse;
}

export async function runCurvedArrowsWasm(
  reactant: ChemGraph,
  arrows: CurvedArrowOp[]
): Promise<MechanismResult> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = run_curved_arrows_json(JSON.stringify(reactant), JSON.stringify(arrows));
  return JSON.parse(out) as MechanismResult;
}

export async function recomputeStoichDagWasm(
  doc: CanvasDocument
): Promise<CanvasDocument> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = recompute_stoich_dag_json(JSON.stringify(doc));
  return JSON.parse(out) as CanvasDocument;
}

export async function exportAcsSvgWasm(graph: ChemGraph): Promise<string> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  return export_acs_svg_json(JSON.stringify(graph));
}

export async function exportLatexChemfigWasm(graph: ChemGraph): Promise<string> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  return export_latex_chemfig_json(JSON.stringify(graph));
}

export async function parseMolfileV2000Wasm(
  content: string,
  id: string
): Promise<[string, ChemGraph]> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = parse_molfile_v2000_json(content, id);
  return JSON.parse(out) as [string, ChemGraph];
}

export async function parseSdfBatchWasm(content: string): Promise<SdfBatchRow[]> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = parse_sdf_batch_json(content);
  return JSON.parse(out) as SdfBatchRow[];
}

export async function evaluate18eRuleWasm(
  graph: ChemGraph,
  metalAtomId: number
): Promise<ElectronCountReport | null> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = evaluate_18e_rule_json(JSON.stringify(graph), metalAtomId);
  return JSON.parse(out) as ElectronCountReport | null;
}

export interface WasmGemThermoSpecies {
  formulaAscii: string;
  phase: string;
  hf298Kj: number;
  s298J: number;
  cp298J?: number;
  tMinK?: number;
  tMaxK?: number;
}

export interface WasmGemSolveRequest {
  reactants: Array<{ formula: string; moles?: number; title?: string; isExcess?: boolean }>;
  tempK?: number;
  pressureBar?: number;
  solvent?: string;
  speciesPool: WasmGemThermoSpecies[];
}

export interface WasmGemSolveResult {
  mode: string;
  reacted: boolean;
  deltaGKj: number;
  deltaHKj: number;
  tempK: number;
  summaryZh: string;
  equationText: string;
  products: Array<{ formula: string; phase: string; moles: number; deltaGfKj: number }>;
  spectatorFormulas: string[];
  missingElements: string[];
  diagnostics: string[];
}

/** 纯 Rust WASM 无机吉布斯自由能最小化（GEM）求解，与桌面端同源两阶段单纯形算法 */
export async function solveInorganicGemWasm(
  req: WasmGemSolveRequest
): Promise<WasmGemSolveResult> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = solve_inorganic_gem_json(JSON.stringify(req));
  return JSON.parse(out) as WasmGemSolveResult;
}

export interface WasmVbtIonSpec {
  formula: string;
  charge: number;
  count: number;
  volumeNm3?: number;
  gasHfKj?: number;
}

export interface WasmVbtSaltRequest {
  saltFormula: string;
  ions: WasmVbtIonSpec[];
  tempK?: number;
}

export interface WasmVbtSaltEstimate {
  formulaAscii: string;
  formulaUnitVolumeNm3: number;
  ionicStrengthFactor: number;
  uPotKj: number;
  latticeEnthalpyKj: number;
  s298J: number;
  cp298J: number;
  hf298Kj: number | null;
  gf298Kj: number | null;
  gemSpecies: WasmGemThermoSpecies | null;
}

/** Jenkins–Glasser 体积热力学（VBT）晶格势能与固态标准熵 WASM 估算，可直接输出 GEM 候选物种 */
export async function estimateVbtSaltThermoWasm(
  req: WasmVbtSaltRequest
): Promise<WasmVbtSaltEstimate> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = estimate_vbt_salt_thermo_json(JSON.stringify(req));
  return JSON.parse(out) as WasmVbtSaltEstimate;
}

export interface WasmAdcrExploreRequest {
  reactants: ChemGraph[];
  activeAtomIds?: number[];
  maxSteps?: number;
  energyCutoffKj?: number;
  tempK?: number;
  maxPaths?: number;
}

export interface WasmAdcrActiveAtom {
  atomId: number;
  element: string;
  score: number;
  reason: string;
}

export interface WasmAdcrNetworkNode {
  id: string;
  label: string;
  smiles: string;
  depth: number;
  relEnergyKj: number;
  kind: 'reactant' | 'intermediate' | 'product';
  graph: ChemGraph;
}

export interface WasmAdcrNetworkEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  channelKind: string;
  label: string;
  barrierKj: number;
  deltaEKj: number;
  drivenAtomPairs: Array<[number, number]>;
  energyProfileKj: number[];
}

export interface WasmAdcrExploreResult {
  activeAtoms: WasmAdcrActiveAtom[];
  nodes: WasmAdcrNetworkNode[];
  edges: WasmAdcrNetworkEdge[];
  tempK: number;
  mdPerturbationsApplied: number;
  summaryZh: string;
  parametricFamilyNote: string | null;
}

/** 简化版 ADCR (MD/CD 反应路径与网络自动探索) WASM 入口 */
export async function runAdcrExploreWasm(
  req: WasmAdcrExploreRequest
): Promise<WasmAdcrExploreResult> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = run_adcr_explore_json(JSON.stringify(req));
  return JSON.parse(out) as WasmAdcrExploreResult;
}

export interface WasmGraphRxnRequest {
  reactants: ChemGraph[];
  tempK?: number;
  solvent?: string;
  maxCandidates?: number;
}

export interface WasmGraphRxnCandidate {
  kind:
    | 'proton_transfer'
    | 'lewis_adduct'
    | 'nucleophilic_addition'
    | 'sn2_substitution'
    | 'e2_elimination'
    | 'electrophilic_addition'
    | 'diels_alder'
    | 'condensation_elimination'
    | 'redox_hydride_oxidant'
    | 'thermal_oxidation'
    | 'electron_transfer_redox'
    | 'acid_dehydration_redox'
    | 'catalytic_hydrogenation'
    | 'sear_substitution'
    | 'ionic_metathesis'
    | 'metal_redox'
    | 'hydride_reduction_quench'
    | 'thermal_decomposition'
    | 'esterification'
    | 'epoxidation'
    | 'halide_hydrolysis'
    | 'oxide_acidolysis'
    | 'amphoteric_redox';
  label: string;
  reactantIndices: [number, number];
  catalystIndices?: number[];
  hazardWarning?: string | null;
  productGraph: ChemGraph;
  productGraphs: ChemGraph[];
  productFormulas: string[];
  productSmiles: string[];
  deltaGKjMol: number | null;
  deltaGDaggerKjMol: number | null;
  kinetic: 'instantaneous' | 'room_temp_feasible' | 'needs_heating_or_catalyst' | 'kinetically_blocked' | null;
}

/** 纯 Rust 通用图反应候选生成器（WASM 同步调用，已初始化时零延迟） */
export function generateGraphReactionsWasmSync(
  req: WasmGraphRxnRequest
): WasmGraphRxnCandidate[] | null {
  if (!wasmReady) return null;
  try {
    const out = generate_graph_reactions_json(JSON.stringify(req));
    return JSON.parse(out) as WasmGraphRxnCandidate[];
  } catch {
    return null;
  }
}

/** 纯 Rust 通用图反应候选生成器（异步确保 WASM 初始化后调用） */
export async function generateGraphReactionsWasm(
  req: WasmGraphRxnRequest
): Promise<WasmGraphRxnCandidate[]> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = generate_graph_reactions_json(JSON.stringify(req));
  return JSON.parse(out) as WasmGraphRxnCandidate[];
}

export interface WasmIupacNameResult {
  nameEn: string;
  category: string;
}

/** 纯 Rust 确定性 IUPAC 2013 命名器（WASM 同步调用） */
export function generateIupacNameWasmSync(graph: ChemGraph): WasmIupacNameResult | null {
  if (!wasmReady) return null;
  try {
    const out = generate_iupac_name_json(JSON.stringify(graph));
    return JSON.parse(out) as WasmIupacNameResult;
  } catch {
    return null;
  }
}

export interface WasmSpeciesState {
  index: number;
  id: string;
  formula: string;
  isDissociated: boolean;
  isStrongAcid: boolean;
  isStrongBase: boolean;
  isDehydratingAcid: boolean;
  isCatalystPrecursor: boolean;
  isOxidizingRadical: boolean;
  maxOxidationState: number;
  roleSummary: string;
}

export interface WasmCatalystActivationEvent {
  catalystIndices: number[];
  activeSpecies: string;
  mechanismClass: string;
  note: string;
}

export interface WasmSpeciationReport {
  solvent: string;
  tempK: number;
  dielectricEps?: number;
  waterActivity: number;
  isProtic: boolean;
  isNonpolarAprotic: boolean;
  isAnhydrousOrNeat: boolean;
  isDehydratingMedium: boolean;
  estimatedPh: number | null;
  species: WasmSpeciesState[];
  l0bCatalysts?: WasmCatalystActivationEvent[];
  notes: string[];
}

export interface WasmHazardAssessment {
  severity: 'none' | 'caution' | 'high' | 'extreme';
  category: string;
  message: string;
  estimatedExothermKjMol: number | null;
  ghsCodes?: string[];
  nfpaInstability?: number | null;
  nfpaSpecial?: string | null;
}

export interface WasmKlopmanSalemBreakdown {
  electrostaticTermKj: number;
  orbitalTermKj: number;
  stericTermKj: number;
  totalScoreKj: number;
  hardSoftRegime: 'electrostatic_hard' | 'orbital_soft' | 'mixed';
}

export interface WasmRankedEngineCandidate {
  candidate: WasmGraphRxnCandidate;
  rateConstantS: number;
  halfLifeSeconds?: number | null;
  sigmaKjMol?: number;
  selectivityPct: number;
  selectivityLowPct?: number;
  selectivityHighPct?: number;
  conversionPct: number;
  regime: 'kinetic_control' | 'thermodynamic_control' | 'blocked';
  hazard: WasmHazardAssessment | null;
  klopmanSalem?: WasmKlopmanSalemBreakdown | null;
}

export interface WasmEngineReactionRequest {
  reactants: ChemGraph[];
  tempK?: number;
  solvent?: string;
  observationWindowS?: number;
  maxCandidates?: number;
  enableCascade?: boolean;
}

export interface WasmEngineReactionReport {
  engineVersion: string;
  scorersUsed?: string[];
  speciation: WasmSpeciationReport;
  candidates: WasmRankedEngineCandidate[];
  confidenceScore: number;
  lowConfidenceAbstain?: boolean;
  needsQuantumRefinement: boolean;
  refinementReason: string | null;
  fmoAnalysis?: WasmBimolecularFmoReport | null;
}

/** 纯 Rust v1.2.4 多保真度引擎（WASM 同步调用，Tier 0 快路径） */
export function runReactionEngineV2WasmSync(
  req: WasmEngineReactionRequest
): WasmEngineReactionReport | null {
  if (!wasmReady) return null;
  try {
    const out = run_reaction_engine_v2_json(JSON.stringify(req));
    return JSON.parse(out) as WasmEngineReactionReport;
  } catch {
    return null;
  }
}

/** 纯 Rust v1.2.4 多保真度引擎（WASM 异步调用） */
export async function runReactionEngineV2Wasm(
  req: WasmEngineReactionRequest
): Promise<WasmEngineReactionReport> {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error(wasmInitError || 'chem-core WASM 不可用');
  const out = run_reaction_engine_v2_json(JSON.stringify(req));
  return JSON.parse(out) as WasmEngineReactionReport;
}

export interface WasmPhyschemEstimateResult {
  withinGnnAd: boolean;
  wlCacheKey: string;
  kind: 'bare_carbocation' | 'ion_pair' | 'ionic_salt' | 'covalent';
  isTrueIonicSalt: boolean;
  isOrganoAlkaliHydrocarbon: boolean;
  isPureAdjacentDativeDipole: boolean;
  hasSeparatedOppositeIonPair: boolean;
  isBareCarbocation: boolean;
  covalentLatticeScale: number;
  waterSolEst: boolean;
  mpC: number | null;
  bpC: number | null;
  tdC: number | null;
  decompC: number | null;
  decompMotif: string | null;
  mpDecomposesBeforeMelt?: boolean;
  uLatticeKj: number | null;
  groups: number;
  phi: number;
  sigma: number;
  heavyCount: number;
  ringCount: number;
  components: number;
  mw: number;
  hbdCount: number;
  netCharge: number;
  reasonMethod: string;
}

/** 纯 Rust 第一性原理熔沸点/相态与 WL-3 缓存键估算器（WASM 同步调用） */
export function estimatePhyschemWasmSync(graph: ChemGraph): WasmPhyschemEstimateResult | null {
  if (!wasmReady) return null;
  try {
    const out = estimate_physchem_json(JSON.stringify(graph));
    return JSON.parse(out) as WasmPhyschemEstimateResult;
  } catch {
    return null;
  }
}

export interface WasmEvidencePatch {
  sourceName: string;
  candidateIndex: number;
  deltaGDaggerKjMol?: number | null;
  sigmaKjMol?: number | null;
  deltaGKjMol?: number | null;
}

export type WasmStepDirective =
  | { kind: 'runFastEngine' }
  | { kind: 'runNeuralBarrier'; candidateIndices: number[]; reason: string }
  | { kind: 'offerExternalDft'; candidateIndices: number[]; reason: string }
  | { kind: 'complete' };

export interface WasmReactionSession {
  req: WasmEngineReactionRequest;
  phase: 'init' | 'fastReady' | 'neuralRefined' | 'quantumRefined' | 'done';
  report: WasmEngineReactionReport | null;
}

export interface WasmReactionSessionStepResult {
  session: WasmReactionSession;
  directive: WasmStepDirective;
}

export function createReactionSessionWasmSync(
  req: WasmEngineReactionRequest
): WasmReactionSession | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(create_reaction_session_json(JSON.stringify(req))) as WasmReactionSession;
  } catch {
    return null;
  }
}

export function stepReactionSessionWasmSync(
  session: WasmReactionSession,
  patches: WasmEvidencePatch[] = []
): WasmReactionSessionStepResult | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(
      step_reaction_session_json(JSON.stringify(session), JSON.stringify(patches))
    ) as WasmReactionSessionStepResult;
  } catch {
    return null;
  }
}

// === v1.4.0 Pure-Rust EHT Orbitals, Zero-Copy MO Grid, Kinetics ODE, Condition Map & Grand Clar Core ===

export interface WasmMoAtomContrib {
  atomId: number;
  atomicNum: number;
  weight: number;
  dominantPhase: 1 | -1;
  pWeight: number;
  sWeight: number;
  dWeight?: number;
}

export interface WasmAtomOrbitalMetric {
  atomId: number;
  atomicNum: number;
  mullikenCharge: number;
  fukuiElectrophilic: number;
  fukuiNucleophilic: number;
  spinDensity: number;
}

export interface WasmWibergBondOrder {
  atomA: number;
  atomB: number;
  order: number;
}

export interface WasmMoLevelSummary {
  index: number;
  label: string;
  energyEv: number;
  occupancy: number;
  character: string;
  atomContribs: WasmMoAtomContrib[];
}

export interface WasmEhtMoReport {
  basisSize: number;
  totalElectrons: number;
  homoIndex: number | null;
  lumoIndex: number | null;
  homoEnergyEv: number | null;
  lumoEnergyEv: number | null;
  homoLumoGapEv: number | null;
  levels: WasmMoLevelSummary[];
  sccConverged?: boolean;
  sccIterations?: number;
  hasDOrbitals?: boolean;
  atomMetrics?: WasmAtomOrbitalMetric[];
  wibergBondOrders?: WasmWibergBondOrder[];
  estimatedE0OxV?: number | null;
  estimatedE0RedV?: number | null;
}

export function solveEhtOrbitalsWasmSync(graph: ChemGraph): WasmEhtMoReport | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(solve_eht_orbitals_json(JSON.stringify(graph))) as WasmEhtMoReport;
  } catch {
    return null;
  }
}

export interface WasmMoGridPacked {
  nx: number;
  ny: number;
  nz: number;
  originBohr: [number, number, number];
  stepBohr: [number, number, number];
  suggestedIsovalue: number;
  values: Float32Array;
}

/** Zero-copy Float32Array 3D molecular orbital grid (10-float header + nx*ny*nz voxels) */
export function computeEhtMoGridF32WasmSync(
  graph: ChemGraph,
  orbitalIndex: number,
  gridN = 22
): WasmMoGridPacked | null {
  if (!wasmReady) return null;
  try {
    const raw = compute_eht_mo_grid_f32(JSON.stringify(graph), orbitalIndex, gridN);
    if (!raw || raw.length < 11) return null;
    const nx = Math.round(raw[0]);
    const ny = Math.round(raw[1]);
    const nz = Math.round(raw[2]);
    const expected = 10 + nx * ny * nz;
    if (raw.length !== expected) return null;
    return {
      nx,
      ny,
      nz,
      originBohr: [raw[3], raw[4], raw[5]],
      stepBohr: [raw[6], raw[7], raw[8]],
      suggestedIsovalue: raw[9],
      values: raw.subarray(10),
    };
  } catch {
    return null;
  }
}

export function computeEhtMoCubeWasmSync(
  graph: ChemGraph,
  orbitalIndex: number,
  gridN = 22
): string | null {
  if (!wasmReady) return null;
  try {
    return compute_eht_mo_cube_json(JSON.stringify(graph), orbitalIndex, gridN);
  } catch {
    return null;
  }
}

export interface WasmKineticsChannelInput {
  id: string;
  label: string;
  deltaGKjMol: number;
  deltaGDaggerKjMol: number;
  solventSensitivityKj?: number;
}

export interface WasmKineticsOdeRequest {
  channels: WasmKineticsChannelInput[];
  tempK?: number;
  durationS?: number;
  initialConcM?: number;
  steps?: number;
}

export interface WasmKineticsProductCurve {
  id: string;
  label: string;
  kForwardS: number;
  kReverseS: number;
  concentrationsM: number[];
  finalYieldPct: number;
  finalSelectivityPct: number;
}

export interface WasmKineticsOdeResult {
  tempK: number;
  durationS: number;
  timesS: number[];
  reactantCurve: number[];
  productCurves: WasmKineticsProductCurve[];
  conversionPct: number;
  halfLifeS: number | null;
  dominantChannelId: string | null;
  regime: 'kinetic' | 'thermodynamic' | 'equilibrium' | 'inert';
  massBalanceError: number;
}

export function solveReactionKineticsOdeWasmSync(
  req: WasmKineticsOdeRequest
): WasmKineticsOdeResult | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(solve_reaction_kinetics_ode_json(JSON.stringify(req))) as WasmKineticsOdeResult;
  } catch {
    return null;
  }
}

export interface WasmConditionMapRequest {
  channels: WasmKineticsChannelInput[];
  tempsK: number[];
  timesS: number[];
}

export interface WasmConditionMapResult {
  tempsK: number[];
  timesS: number[];
  channelIds: string[];
  channelLabels: string[];
  dominantIndices: number[][];
  majorYieldPct: number[][];
  conversionPct: number[][];
}

export function computeConditionSelectivityMapWasmSync(
  req: WasmConditionMapRequest
): WasmConditionMapResult | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(compute_condition_selectivity_map_json(JSON.stringify(req))) as WasmConditionMapResult;
  } catch {
    return null;
  }
}

export interface WasmDelocalizedPiCoreReport {
  aromaticRings: Array<{
    atomIds: number[];
    bondIds: number[];
    size: number;
    piElectrons: number;
    formula: string;
  }>;
  migrationArrowCount: number;
  linearCumulenes: Array<{
    centerAtomId: number;
    atomIds: number[];
    bondIds: number[];
    orthogonalPiCount: number;
    centers: number;
    piElectrons: number;
    formula: string;
  }>;
  openShellClar: {
    radicalAtomIds: number[];
    unpairedElectrons: number;
    clarSextets: number;
  } | null;
  formula: string;
  terms: Array<{ count: number; centers: number; piElectrons: number }>;
  placement: 'inside-ring' | 'below-system';
}

export function analyzeDelocalizedPiCoreWasmSync(
  graph: ChemGraph
): WasmDelocalizedPiCoreReport | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(analyze_delocalized_pi_core_json(JSON.stringify(graph))) as WasmDelocalizedPiCoreReport;
  } catch {
    return null;
  }
}

export interface WasmPolymerMeta {
  isPolymer: boolean;
  repeatFormula: string;
  displayFormula: string;
  repeatUnitMw: number;
  polymerClass: string;
  anchorIds: number[];
  headAtomId: number;
  tailAtomId: number;
  hasEsterBackbone: boolean;
  hasAmideBackbone: boolean;
  hasHalideSide: boolean;
  hasHydroxylSide: boolean;
  hasPhenylSide: boolean;
  hasConjugatedBackbone: boolean;
  estimatedTgC: number | null;
  estimatedTmC: number | null;
  estimatedTdC: number | null;
}

export interface WasmPolymerOligomerExpansion {
  units: number;
  graph: ChemGraph;
  smiles: string;
  unitAtomIds: number[][];
  middleUnitAtomIds: number[];
}

export interface WasmPolymerProductSpec {
  smiles: string;
  nameZh: string;
  nameEn: string;
  formulaDisplay: string;
  stoichLabel: string;
  isPolymer: boolean;
  mw: number;
}

export interface WasmPolymerReactionReport {
  channel: string;
  titleZh: string;
  titleEn: string;
  mechanismSummaryZh: string;
  mechanismSummaryEn: string;
  isInert: boolean;
  deltaGKjPerUnit: number | null;
  activationKj: number | null;
  safetyWarning: string | null;
  products: WasmPolymerProductSpec[];
}

export function analyzePolymerSruWasmSync(graph: ChemGraph): WasmPolymerMeta | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(analyze_polymer_sru_json(JSON.stringify(graph))) as WasmPolymerMeta;
  } catch {
    return null;
  }
}

export function expandPolymerToOligomerWasmSync(
  graph: ChemGraph,
  nUnits: number
): WasmPolymerOligomerExpansion | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(expand_polymer_to_oligomer_json(JSON.stringify(graph), nUnits)) as WasmPolymerOligomerExpansion;
  } catch {
    return null;
  }
}

export function evaluatePolymerReactionWasmSync(
  reactants: ChemGraph[],
  tempK: number,
  solvent: string
): WasmPolymerReactionReport | null {
  if (!wasmReady) return null;
  try {
    const raw = evaluate_polymer_reaction_json(JSON.stringify(reactants), tempK, solvent);
    return raw ? (JSON.parse(raw) as WasmPolymerReactionReport | null) : null;
  } catch {
    return null;
  }
}

export interface WasmIsomerBatchResponse {
  formula: string;
  entries: Array<{
    smiles: string;
    nameZh: string;
    categoryZh: string;
    noteZh?: string;
  }>;
  exhausted: boolean;
  pausedByStepBudget: boolean;
  noteZh: string;
  totalSeen: number;
}

export function enumerateConstitutionalIsomersWasmSync(
  formula: string,
  skipCount: number,
  limit: number
): WasmIsomerBatchResponse | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(
      enumerate_constitutional_isomers_batch_json(formula, skipCount, limit)
    ) as WasmIsomerBatchResponse;
  } catch {
    return null;
  }
}

export function parseSmilesWasmSync(
  smiles: string,
  id: string,
  autoLayout2d = true
): ChemGraph | null {
  if (!wasmReady) return null;
  try {
    const parsed = JSON.parse(parse_smiles_json(smiles, id, autoLayout2d)) as
      | AnalyzeGraphResponse
      | ChemGraph;
    if ('graph' in parsed && parsed.graph && Array.isArray(parsed.graph.atoms)) {
      return parsed.graph;
    }
    return parsed as ChemGraph;
  } catch {
    return null;
  }
}

export interface WasmFmoFrontierSite {
  atomId: number;
  atomicNum: number;
  weight: number;
  phase: 1 | -1;
}

export interface WasmBimolecularFmoReport {
  reactantAHomoEv: number | null;
  reactantALumoEv: number | null;
  reactantBHomoEv: number | null;
  reactantBLumoEv: number | null;
  gapAToBEv: number | null;
  gapBToAEv: number | null;
  dominantDirection: 'A_to_B' | 'B_to_A' | 'ambiphilic' | 'none';
  dominantGapEv: number | null;
  interactionRegime: 'set_oxidation' | 'strong_orbital_control' | 'moderate_fmo' | 'charge_controlled' | 'weak';
  donorTopSites: WasmFmoFrontierSite[];
  acceptorTopSites: WasmFmoFrontierSite[];
  summaryZh: string;
}

export function analyzeBimolecularFmoWasmSync(
  graphA: ChemGraph,
  graphB: ChemGraph
): WasmBimolecularFmoReport | null {
  if (!wasmReady) return null;
  try {
    return JSON.parse(
      analyze_bimolecular_fmo_json(JSON.stringify(graphA), JSON.stringify(graphB))
    ) as WasmBimolecularFmoReport;
  } catch {
    return null;
  }
}

// === v1.5.0 Pure-Rust Mixture Classifier & High-Precision Reference DB ===

export interface WasmMixtureClassifyRequest {
  nodes: Array<{ title: string; graph: ChemGraph }>;
  solvent?: string;
  tempK?: number;
}

export interface WasmMixtureClassifyReport {
  graphs: ChemGraph[];
  effectiveSolvent: string;
  mixtureNotes: string[];
  extractedCatalystGraphs: ChemGraph[];
  componentRoles: Array<{ nodeIndex: number; role: string; note: string }>;
  hasBareCalciumOxide: boolean;
  isAquaRegia: boolean;
  isThermite: boolean;
  isPiranha: boolean;
  isSodaLime: boolean;
  isFehling: boolean;
  isTollens: boolean;
  isNitratingMix: boolean;
  isPdOnCarbon: boolean;
  isDryAir: boolean;
  isBromineWater: boolean;
}

export function classifyMixtureWasmSync(req: WasmMixtureClassifyRequest): WasmMixtureClassifyReport | null {
  if (!wasmReady) return null;
  try { return JSON.parse(classify_mixture_json(JSON.stringify(req))) as WasmMixtureClassifyReport; } catch { return null; }
}

export interface WasmStandardPotentialEntry {
  id: string; oxSpecies: string; redSpecies: string; halfEquation: string; electrons: number;
  hPlusCoeff: number; ohMinusCoeff: number; e0Volt: number; medium: string; noteZh: string;
}

export interface WasmRedoxCellPrediction {
  cathode: WasmStandardPotentialEntry; anode: WasmStandardPotentialEntry;
  electronLcm: number; cathodeMult: number; anodeMult: number;
  e0CellVolt: number; eNernstVolt: number; deltaGKjMol: number;
  ph: number; tempK: number; spontaneous: boolean; summaryZh: string;
}

export interface WasmGhsProfileEntry {
  id: string; formula: string; nameZh: string; nameEn: string; signalWord: string; ghsCodes: string[];
  nfpaHealth: number; nfpaFlammability: number; nfpaInstability: number; nfpaSpecial: string | null;
  tags: string[]; hazardZh: string;
}

export interface WasmGhsHazardHit {
  severity: 'caution' | 'high' | 'extreme'; signalWord: string; category: string; ghsCodes: string[];
  nfpaInstability: number; nfpaSpecial: string | null; messageZh: string; messageEn: string;
}

export interface WasmKspEntry {
  formula: string; cation: string; anion: string; pKsp298: number; ksp298: number; colorZh: string; colorEn: string;
}

export interface WasmPkaAnchorEntry {
  formula: string; smiles: string; nameZh: string; nameEn: string; pkaValues: number[]; kind: string;
}

export function queryStandardPotentialsWasmSync(query = ''): WasmStandardPotentialEntry[] | null {
  if (!wasmReady) return null;
  try { return JSON.parse(query_standard_potentials_json(query)) as WasmStandardPotentialEntry[]; } catch { return null; }
}
export function predictRedoxCellWasmSync(oxQuery: string, redQuery: string, ph = 0, tempK = 298.15): WasmRedoxCellPrediction | null {
  if (!wasmReady) return null;
  try { return JSON.parse(predict_redox_cell_json(oxQuery, redQuery, ph, tempK)) as WasmRedoxCellPrediction | null; } catch { return null; }
}
export function allGhsProfilesWasmSync(): WasmGhsProfileEntry[] | null {
  if (!wasmReady) return null;
  try { return JSON.parse(all_ghs_profiles_json()) as WasmGhsProfileEntry[]; } catch { return null; }
}
export function evaluateGhsHazardsWasmSync(reactants: ChemGraph[], solvent = 'neat'): WasmGhsHazardHit[] | null {
  if (!wasmReady) return null;
  try { return JSON.parse(evaluate_ghs_hazards_json(JSON.stringify(reactants), solvent)) as WasmGhsHazardHit[]; } catch { return null; }
}
export function queryKspTableWasmSync(query = ''): WasmKspEntry[] | null {
  if (!wasmReady) return null;
  try { return JSON.parse(query_ksp_table_json(query)) as WasmKspEntry[]; } catch { return null; }
}
export function queryPkaAnchorsWasmSync(query = ''): WasmPkaAnchorEntry[] | null {
  if (!wasmReady) return null;
  try { return JSON.parse(query_pka_anchors_json(query)) as WasmPkaAnchorEntry[]; } catch { return null; }
}

export interface WasmContractibleGroupHit {
  abbr: string; displayLabel: string; leftLabel: string; anchorAtomId: number; rootAtomId: number;
  groupAtomIds: number[]; isAromatic: boolean; elementCollision: boolean;
}
export interface WasmSuperatomContractOptions {
  mode?: 'smart' | 'aggressive'; enabledAbbrs?: string[]; excludeAtomIds?: number[];
  expandAromatic?: boolean; expandAll?: boolean;
}
export interface WasmSuperatomContractReport {
  hits: WasmContractibleGroupHit[]; standaloneLabel: string | null; suppressedCollisions: string[];
}
export function detectContractibleGroupsV2WasmSync(
  graph: ChemGraph, opts: WasmSuperatomContractOptions = {}
): WasmSuperatomContractReport | null {
  if (!wasmReady) return null;
  try { return JSON.parse(detect_contractible_groups_v2_json(JSON.stringify(graph), JSON.stringify(opts))) as WasmSuperatomContractReport; } catch { return null; }
}
export function synthesizeInorganicSmilesWasmSync(formula: string): string | null {
  if (!wasmReady) return null;
  try { const out = synthesize_inorganic_smiles_str(formula); return out ? out : null; } catch { return null; }
}
export function openCyclicHemiacetalWasmSync(graph: ChemGraph): ChemGraph | null {
  if (!wasmReady) return null;
  try { const out = open_cyclic_hemiacetal_json(JSON.stringify(graph)); return out ? (JSON.parse(out) as ChemGraph) : null; } catch { return null; }
}
