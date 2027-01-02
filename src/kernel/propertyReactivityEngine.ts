/**
 * 四层反应漏斗前端薄 WASM 桥接层（Layer 0–3）。
 * 单一事实来源位于纯 Rust `crates/chem-core/src/reaction_pipeline/` 与 `crates/chem-core/src/huckel.rs`。
 * 本文件仅保留 TypeScript 导出接口、有界 LRU 缓存与轻量未就绪兜底，不包含任何化学算法。
 */

import { BoundedLruCache, computeMolWlHash } from './molHashCache';
import {
  analyzeHuckelRingsAndFmoWasmSync,
  autoCompleteSmallByproductsWasmSync,
  buildKineticFromBarrierWasmSync,
  buildProtonTransferProductsWasmSync,
  checkRearrangementPlausibilityWasmSync,
  decomposeResidualByproductsWasmSync,
  estimateKineticBarrierBepWasmSync,
  evaluateMixtureReactivityWasmSync,
  hasTransitionMetalCoordinationComplexWasmSync,
  inspectSolventReagentConflictsWasmSync,
  isInertUnstrainedAlkaneWasmSync,
  profileSpeciesFullWasmSync,
  proposeCurvedArrowsWasmSync,
  recommendOptimalSolventFullWasmSync,
  tryAutoRepairMildHallucinationWasmSync,
  type ProfilerNodeInputWasm,
} from './reactionPipelineWasm';
import type { CanvasNode, ChemGraph } from './types';
import type { SandboxSolvent } from './universalReactionSandbox';

export interface ReactiveSiteLocal {
  atomId: number;
  atomicNum: number;
  role: string;
  score: number;
  rationale: string;
  displayLabel?: string;
}

export interface HuckelRingReport {
  atomIds: number[];
  ringSize: number;
  piElectrons: number;
  classification: 'aromatic' | 'antiaromatic' | 'nonaromatic';
  ruleLabel: string;
}

export interface HmoFmoReport {
  piAtomIds: number[];
  piElectrons: number;
  homoEnergyBeta: number;
  lumoEnergyBeta: number;
  homoLumoGapBeta: number;
  homoCoeffsSq: Record<number, number>;
  lumoCoeffsSq: Record<number, number>;
  topHomoAtomId: number | null;
  topLumoAtomId: number | null;
}

export interface SpeciesReactivityProfileLocal {
  id: string;
  title: string;
  formula: string;
  heavyAtoms: number;
  carbonCount: number;
  oxidantE0V: number | null;
  reductantE0V: number | null;
  pkaAcid: number | null;
  pkaConjAcid: number | null;
  waterSensitiveHalide: boolean;
  containsProticOrWater: boolean;
  isWater: boolean;
  isStrongHydride: boolean;
  isHydrideDonor: boolean;
  isRadical: boolean;
  isEtherSolvent: boolean;
  isInertSolvent: boolean;
  isStandardSolvent: boolean;
  isStericallyHinderedBase: boolean;
  isCarbodiimide: boolean;
  isLewisAcid: boolean;
  isLewisBase: boolean;
  isStrongOxidant: boolean;
  isStrainedAnhydride: boolean;
  isFlammableHydrocarbon: boolean;
  isDioxygen: boolean;
  isDihydrogen: boolean;
  isDinitrogen: boolean;
  isIonicSalt: boolean;
  isAzide: boolean;
  isCyanideOrSulfide: boolean;
  isPolarizableHalogenElectrophile: boolean;
  isPseudohalideNucleophile: boolean;
  isStrongAcid: boolean;
  isOrganicSubstrate: boolean;
  isAcylHalide: boolean;
  isAnhydride: boolean;
  isAcylNucleophile: boolean;
  hasAlcoholOh: boolean;
  acylNucleophileStrength: 'strong' | 'alcohol' | 'phenol_aniline' | null;
  isAcylationCatalyst: boolean;
  hasSn2AlkylHalide: boolean;
  sn2LeavingHalogenZ: number | null;
  isSn2Nucleophile: boolean;
  sn2NuHalogenZ: number | null;
  hasNonAromaticAlkene: boolean;
  isAlkeneElectrophile: boolean;
  isPeroxyacid: boolean;
  hasAldehydeOrKetone: boolean;
  isCarbonylNucleophile: boolean;
  isGrignardReagent: boolean;
  cations: string[];
  anions: string[];
  huckelRings: HuckelRingReport[];
  hasAromaticRing: boolean;
  hasAntiaromaticRing: boolean;
  hasConjugatedDiene: boolean;
  hasEnoneDienophile: boolean;
  isSoftConjugateNucleophile: boolean;
  fmo: HmoFmoReport | null;
  donorSites: ReactiveSiteLocal[];
  acceptorSites: ReactiveSiteLocal[];
}

export interface KineticAssessmentLocal {
  reactionClass: string;
  deltaGKjMol: number;
  deltaGDaggerKjMol: number;
  halfLifeSeconds?: number | null;
  tempK: number;
  halfLifeLabel: string;
  kineticVerdict:
    | 'instantaneous'
    | 'room_temp_feasible'
    | 'needs_heating_or_catalyst'
    | 'kinetically_blocked';
}

export interface CurvedArrowSuggestionLocal {
  fromTitle: string;
  fromAtomId: number;
  toTitle: string;
  toAtomId: number;
  arrowKind: 'lone_pair_attack' | 'pi_attack' | 'proton_transfer';
  score: number;
  atomConserved: true;
  rationale: string;
}

export interface PathwayProductSpec {
  smiles?: string;
  graph?: ChemGraph;
  title: string;
  coeff: number;
  isByproduct?: boolean;
  notes?: string;
  spinLabel?: string;
}

export interface PropertyPathwayLocal {
  title: string;
  reactionClass: string;
  severity: 'info' | 'warning' | 'danger';
  confidenceTier: 'high' | 'competing' | 'out_of_domain';
  summary: string;
  deltaGKjMol: number | null;
  kinetics: KineticAssessmentLocal | null;
  products?: PathwayProductSpec[];
  reactantCoeffs?: number[];
  balancedEquation?: string;
  participatingNodeIds?: string[];
  catalystIds?: string[];
  precatalystStep?: {
    title: string;
    stepLabel: string;
    reagentsText: string;
    reactantNodeIds: string[];
    reactantCoeffs: number[];
    product: PathwayProductSpec;
    productCoeff: number;
  };
  implicitSolventGraphs?: ChemGraph[];
}

export interface SolventRecommendation {
  solvent: SandboxSolvent;
  label: string;
  reason: string;
  avoidSolvents: SandboxSolvent[];
  alternatives?: Array<{ solvent: SandboxSolvent; label: string }>;
  safetyWarnings?: string[];
}

export interface Stage1GateVerdict {
  kind:
    | 'inert_solvent_mix'
    | 'polarity_mismatch'
    | 'sterically_blocked'
    | 'reversible_lewis_adduct';
  title: string;
  summary: string;
  deltaGKjMol?: number;
  deltaGDaggerKjMol?: number;
  halfLifeLabel?: string;
}

export interface ReactionContextInput {
  equiv?: number;
  pressureBar?: number;
  lightMode?: 'dark' | 'ir' | 'vis' | 'uva' | 'uvb' | 'uvc' | 'uv';
  wavelengthNm?: number | null;
  voltageV?: number | null;
}

export interface MixtureReactivityLocalReport {
  confidenceTier: 'high' | 'competing' | 'out_of_domain';
  profiles: SpeciesReactivityProfileLocal[];
  pathways: PropertyPathwayLocal[];
  curvedArrowSuggestions: CurvedArrowSuggestionLocal[];
  warnings: string[];
  recommendedSolvent: SolventRecommendation;
  stage1Verdict?: Stage1GateVerdict;
}

export interface SmallByproductSpec {
  formula: string;
  smiles: string;
  atoms: Record<number, number>;
  bondSumKj: number;
  isGas: boolean;
}

export interface SolventRecommendationOptions {
  tempK?: number;
  pressureBar?: number;
  wavelengthNm?: number | null;
  lightMode?: 'dark' | 'ir' | 'vis' | 'uva' | 'uvb' | 'uvc' | 'uv';
}

export interface SolventConflictReport {
  severity: 'fatal' | 'warning';
  kind:
    | 'electrophile_amide_sulfoxide'
    | 'hydride_protic_quench'
    | 'anhydride_halide_hydrolysis'
    | 'oxidant_ether_peroxide'
    | 'organolithium_halomethane_carbene'
    | 'hypervalent_fluoride_arene'
    | 'haloimide_anhydrous_thf';
  solvent: SandboxSolvent;
  solventLabel: string;
  title: string;
  shortReason: string;
  mechanism: string;
  safetyNotes: string[];
  offendingNodeIds: string[];
  offendingTitles: string[];
  recommendedSolvent: SandboxSolvent;
  recommendedSolventLabel: string;
}

const profileCache = new BoundedLruCache<SpeciesReactivityProfileLocal>(512);

function toProfilerInput(node: CanvasNode): ProfilerNodeInputWasm {
  return {
    id: node.id,
    title: node.title,
    graph: node.graph,
    mediumHint: node.medium_state?.phase,
  };
}

function emptyProfile(node: CanvasNode): SpeciesReactivityProfileLocal {
  return {
    id: node.id,
    title: node.title,
    formula: '',
    heavyAtoms: 0,
    carbonCount: 0,
    oxidantE0V: null,
    reductantE0V: null,
    pkaAcid: null,
    pkaConjAcid: null,
    waterSensitiveHalide: false,
    containsProticOrWater: false,
    isWater: false,
    isStrongHydride: false,
    isHydrideDonor: false,
    isRadical: false,
    isEtherSolvent: false,
    isInertSolvent: false,
    isStandardSolvent: false,
    isStericallyHinderedBase: false,
    isCarbodiimide: false,
    isLewisAcid: false,
    isLewisBase: false,
    isStrongOxidant: false,
    isStrainedAnhydride: false,
    isFlammableHydrocarbon: false,
    isDioxygen: false,
    isDihydrogen: false,
    isDinitrogen: false,
    isIonicSalt: false,
    isAzide: false,
    isCyanideOrSulfide: false,
    isPolarizableHalogenElectrophile: false,
    isPseudohalideNucleophile: false,
    isStrongAcid: false,
    isOrganicSubstrate: false,
    isAcylHalide: false,
    isAnhydride: false,
    isAcylNucleophile: false,
    hasAlcoholOh: false,
    acylNucleophileStrength: null,
    isAcylationCatalyst: false,
    hasSn2AlkylHalide: false,
    sn2LeavingHalogenZ: null,
    isSn2Nucleophile: false,
    sn2NuHalogenZ: null,
    hasNonAromaticAlkene: false,
    isAlkeneElectrophile: false,
    isPeroxyacid: false,
    hasAldehydeOrKetone: false,
    isCarbonylNucleophile: false,
    isGrignardReagent: false,
    cations: [],
    anions: [],
    huckelRings: [],
    hasAromaticRing: false,
    hasAntiaromaticRing: false,
    hasConjugatedDiene: false,
    hasEnoneDienophile: false,
    isSoftConjugateNucleophile: false,
    fmo: null,
    donorSites: [],
    acceptorSites: [],
  };
}

export function estimateKineticBarrierBep(
  reactionClass: string,
  deltaGKjMol: number,
  tempK = 298.15
): KineticAssessmentLocal {
  return (
    estimateKineticBarrierBepWasmSync<KineticAssessmentLocal>(
      reactionClass,
      deltaGKjMol,
      tempK
    ) ?? {
      reactionClass,
      deltaGKjMol,
      deltaGDaggerKjMol: Math.max(20, 85 + 0.4 * deltaGKjMol),
      halfLifeSeconds: null,
      tempK,
      halfLifeLabel: 'WASM 未就绪',
      kineticVerdict: 'needs_heating_or_catalyst',
    }
  );
}

export function buildKineticFromBarrier(
  reactionClass: string,
  deltaGKjMol: number,
  deltaGDaggerKjMol: number,
  tempK = 298.15
): KineticAssessmentLocal {
  return (
    buildKineticFromBarrierWasmSync<KineticAssessmentLocal>(
      reactionClass,
      deltaGKjMol,
      deltaGDaggerKjMol,
      tempK
    ) ?? {
      reactionClass,
      deltaGKjMol,
      deltaGDaggerKjMol,
      halfLifeSeconds: null,
      tempK,
      halfLifeLabel: 'WASM 未就绪',
      kineticVerdict: 'needs_heating_or_catalyst',
    }
  );
}

export function analyzeHuckelRings(graph: ChemGraph): HuckelRingReport[] {
  const res = analyzeHuckelRingsAndFmoWasmSync<{ rings: HuckelRingReport[] }>(graph);
  return res?.rings ?? [];
}

export function computeHeteroatomHmoFmo(graph: ChemGraph): HmoFmoReport | null {
  const res = analyzeHuckelRingsAndFmoWasmSync<{ fmo: HmoFmoReport | null }>(graph);
  return res?.fmo ?? null;
}

export function profileSpeciesLocal(node: CanvasNode): SpeciesReactivityProfileLocal {
  const wlKey = `${computeMolWlHash(node.graph)}|${node.title}|${node.medium_state?.phase ?? ''}`;
  const cached = profileCache.get(wlKey);
  if (cached) {
    return { ...cached, id: node.id, title: node.title };
  }
  const res = profileSpeciesFullWasmSync<SpeciesReactivityProfileLocal>(toProfilerInput(node));
  if (!res) return emptyProfile(node);
  profileCache.set(wlKey, res);
  return { ...res, id: node.id, title: node.title };
}

export function buildProtonTransferProductsLocal(
  acidGraph: ChemGraph,
  acidProtonAtomId: number,
  baseGraph: ChemGraph,
  baseAcceptorAtomId: number,
  pairSpectatorCationsWithAcid = true
): [ChemGraph, ChemGraph] | null {
  return buildProtonTransferProductsWasmSync({
    acidGraph,
    acidProtonAtomId,
    baseGraph,
    baseAcceptorAtomId,
    pairSpectatorCationsWithAcid,
  });
}

export function recommendOptimalSolvent(
  nodes: CanvasNode[],
  tempKOrOpts?: number | SolventRecommendationOptions
): SolventRecommendation {
  if (nodes.length === 0) {
    return {
      solvent: 'neat',
      label: '无溶剂',
      reason: '未选中反应物，默认无溶剂体系',
      avoidSolvents: [],
      alternatives: [],
    };
  }
  const opts: SolventRecommendationOptions =
    typeof tempKOrOpts === 'number' ? { tempK: tempKOrOpts } : (tempKOrOpts ?? {});
  const res = recommendOptimalSolventFullWasmSync<SolventRecommendation>({
    titles: nodes.map((n) => n.title),
    graphs: nodes.map((n) => n.graph),
    tempK: opts.tempK ?? 298.15,
    pressureBar: opts.pressureBar ?? 1.0,
    wavelengthNm: opts.wavelengthNm ?? null,
    lightMode: opts.lightMode,
    ids: nodes.map((n) => n.id),
    mediumHints: nodes.map((n) => n.medium_state?.phase ?? null),
  });
  return (
    res ?? {
      solvent: 'neat',
      label: '无溶剂',
      reason: 'WASM 内核未就绪，暂按无溶剂处理',
      avoidSolvents: [],
      alternatives: [],
    }
  );
}

export function proposeCurvedArrowsLocal(
  nodes: CanvasNode[],
  topK = 3
): CurvedArrowSuggestionLocal[] {
  return proposeCurvedArrowsWasmSync<CurvedArrowSuggestionLocal>(nodes.map(toProfilerInput), topK) ?? [];
}

export function evaluateMixtureReactivityLocal(
  nodes: CanvasNode[],
  solvent: SandboxSolvent | Record<string, unknown>,
  tempK = 298.15,
  catalyst = '',
  context?: ReactionContextInput
): MixtureReactivityLocalReport {
  let effSolvent: SandboxSolvent = 'neat';
  let effTempK = tempK;
  let effCatalyst = catalyst;
  let effCtx: ReactionContextInput | undefined = context;
  if (typeof solvent === 'object' && solvent !== null) {
    const o = solvent as Record<string, unknown>;
    effSolvent = (typeof o.solvent === 'string' ? o.solvent : 'neat') as SandboxSolvent;
    if (typeof o.tempK === 'number') effTempK = o.tempK;
    else if (typeof o.temperatureK === 'number') effTempK = o.temperatureK;
    if (typeof o.catalyst === 'string') effCatalyst = o.catalyst;
    effCtx = {
      equiv: typeof o.equiv === 'number' ? o.equiv : context?.equiv,
      pressureBar: typeof o.pressureBar === 'number' ? o.pressureBar : context?.pressureBar,
      lightMode: (typeof o.lightMode === 'string' ? o.lightMode : context?.lightMode) as ReactionContextInput['lightMode'],
      wavelengthNm: typeof o.wavelengthNm === 'number' ? o.wavelengthNm : (context?.wavelengthNm ?? null),
      voltageV: typeof o.voltageV === 'number' ? o.voltageV : (context?.voltageV ?? null),
    };
  } else {
    effSolvent = solvent;
  }
  const res = evaluateMixtureReactivityWasmSync<MixtureReactivityLocalReport>({
    nodes: nodes.map(toProfilerInput),
    solvent: effSolvent,
    tempK: effTempK,
    catalyst: effCatalyst,
    equiv: effCtx?.equiv,
    pressureBar: effCtx?.pressureBar,
    lightMode: effCtx?.lightMode,
    wavelengthNm: effCtx?.wavelengthNm ?? null,
    voltageV: effCtx?.voltageV ?? null,
  });
  return (
    res ?? {
      confidenceTier: 'out_of_domain',
      profiles: nodes.map(profileSpeciesLocal),
      pathways: [],
      curvedArrowSuggestions: [],
      warnings: ['Rust WASM 反应管线未就绪'],
      recommendedSolvent: recommendOptimalSolvent(nodes, { tempK: effTempK }),
    }
  );
}

export function autoCompleteSmallByproducts(
  reactantGraphs: ChemGraph[],
  candidateGraph: ChemGraph,
  reactantCoeffs?: number[],
  opts?: { allowH2?: boolean; tempK?: number; solvent?: SandboxSolvent }
): {
  balanced: boolean;
  byproducts: Array<{ spec: SmallByproductSpec; coeff: number }>;
  byproductsText: string;
  extraBondSumKj: number;
  extraGasMoles: number;
  unreactedReactantDetected?: boolean;
  unreactedFormula?: string;
} {
  return (
    autoCompleteSmallByproductsWasmSync({
      reactants: reactantGraphs,
      candidate: candidateGraph,
      reactantCoeffs: reactantCoeffs ?? null,
      allowH2: opts?.allowH2,
      tempK: opts?.tempK,
      solvent: opts?.solvent,
    }) ?? {
      balanced: false,
      byproducts: [],
      byproductsText: '',
      extraBondSumKj: 0,
      extraGasMoles: 0,
    }
  );
}

export function decomposeResidualByproducts(
  reactantGraphs: ChemGraph[],
  candidateGraph: ChemGraph,
  reactantCoeffs?: number[],
  opts?: { solvent?: SandboxSolvent }
): {
  extracted: Array<{
    formula: string;
    smiles: string;
    coeff: number;
    plausibility: 'common' | 'implausible' | 'residual';
    note: string;
  }>;
  residualFormula: string | null;
} {
  return (
    decomposeResidualByproductsWasmSync(
      reactantGraphs,
      candidateGraph,
      reactantCoeffs ?? null,
      opts?.solvent
    ) ?? {
      extracted: [],
      residualFormula: null,
    }
  );
}

export function tryAutoRepairMildHallucination(
  reactantGraphs: ChemGraph[],
  candidateGraph: ChemGraph,
  reactantCoeffs?: number[]
): {
  repaired: boolean;
  repairedGraph: ChemGraph | null;
  repairSummary: string;
  byproducts?: Array<{ spec: SmallByproductSpec; coeff: number }>;
  byproductsText: string;
  extraBondSumKj: number;
  extraGasMoles: number;
} {
  return (
    tryAutoRepairMildHallucinationWasmSync(
      reactantGraphs,
      candidateGraph,
      reactantCoeffs ?? null
    ) ?? {
      repaired: false,
      repairedGraph: null,
      repairSummary: '',
      byproductsText: '',
      extraBondSumKj: 0,
      extraGasMoles: 0,
    }
  );
}

export function isInertUnstrainedAlkaneGraph(g: ChemGraph): boolean {
  return isInertUnstrainedAlkaneWasmSync(g) ?? false;
}

export function checkRearrangementPlausibility(
  reactantGraphs: ChemGraph[],
  candidateGraph: ChemGraph,
  byproducts: Array<{ spec: SmallByproductSpec; coeff: number }> = []
): { plausible: boolean; bondEditDistance: number; reason: string } {
  return (
    checkRearrangementPlausibilityWasmSync({
      reactants: reactantGraphs,
      candidate: candidateGraph,
      byproducts,
    }) ?? {
      plausible: true,
      bondEditDistance: 0,
      reason: '',
    }
  );
}

export function hasTransitionMetalCoordinationComplex(graphs: ChemGraph[]): boolean {
  return hasTransitionMetalCoordinationComplexWasmSync(graphs) ?? false;
}

export function inspectSolventReagentConflicts(
  nodes: CanvasNode[],
  solvent: SandboxSolvent,
  tempK = 298
): SolventConflictReport | null {
  if (nodes.length === 0 || solvent === 'neat') return null;
  return inspectSolventReagentConflictsWasmSync<SolventConflictReport>({
    nodes: nodes.map(toProfilerInput),
    solvent,
    tempK,
  });
}
