/**
 * Pure-Rust `chem-core::reaction_pipeline` & `huckel` WebAssembly 同步桥接层。
 * 独立拆出以保持 `chemCoreWasm.ts` 精简；仅做 JSON 序列化 / 类型安全透传，不含任何化学算法。
 */
import {
  analyze_huckel_rings_and_fmo_json,
  auto_complete_small_byproducts_json,
  build_full_ion_pair_graph_json,
  build_kinetic_from_barrier_json,
  build_proton_transfer_products_json,
  build_standard_small_graph_json,
  check_rearrangement_plausibility_json,
  decompose_residual_byproducts_json,
  deduce_general_inorganic_and_organic_rules_json,
  deduce_single_reactant_thermal_decomp_json,
  estimate_kinetic_barrier_bep_json,
  evaluate_mixture_reactivity_full_json,
  finalize_and_validate_graph_json,
  has_isocyanate_group_bool,
  has_transition_metal_coordination_complex_bool,
  inspect_solvent_reagent_conflicts_json,
  is_inert_unstrained_alkane_bool,
  profile_species_full_json,
  propose_curved_arrows_full_json,
  recommend_optimal_solvent_json,
  run_product_rewriter_op_json,
  try_auto_repair_mild_hallucination_json,
} from '../wasm/chem_core_wasm/chem_core_wasm.js';
import { isChemCoreWasmReady } from './chemCoreWasm';
import type { ChemGraph } from './types';

export interface ProfilerNodeInputWasm {
  id: string;
  title: string;
  graph: ChemGraph;
  mediumHint?: string;
}

export function analyzeHuckelRingsAndFmoWasmSync<T>(graph: ChemGraph): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(analyze_huckel_rings_and_fmo_json(JSON.stringify(graph))) as T;
  } catch {
    return null;
  }
}

export function estimateKineticBarrierBepWasmSync<T>(
  reactionClass: string,
  deltaGKjMol: number,
  tempK: number
): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(estimate_kinetic_barrier_bep_json(reactionClass, deltaGKjMol, tempK)) as T;
  } catch {
    return null;
  }
}

export function buildKineticFromBarrierWasmSync<T>(
  reactionClass: string,
  deltaGKjMol: number,
  deltaGDaggerKjMol: number,
  tempK: number
): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      build_kinetic_from_barrier_json(reactionClass, deltaGKjMol, deltaGDaggerKjMol, tempK)
    ) as T;
  } catch {
    return null;
  }
}

export function profileSpeciesFullWasmSync<T>(input: ProfilerNodeInputWasm): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(profile_species_full_json(JSON.stringify(input))) as T;
  } catch {
    return null;
  }
}

export function buildProtonTransferProductsWasmSync(req: {
  acidGraph: ChemGraph;
  acidProtonAtomId: number;
  baseGraph: ChemGraph;
  baseAcceptorAtomId: number;
  pairSpectatorCationsWithAcid: boolean;
}): [ChemGraph, ChemGraph] | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(build_proton_transfer_products_json(JSON.stringify(req))) as
      | [ChemGraph, ChemGraph]
      | null;
  } catch {
    return null;
  }
}

export function proposeCurvedArrowsWasmSync<T>(
  nodes: ProfilerNodeInputWasm[],
  topK: number
): T[] | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(propose_curved_arrows_full_json(JSON.stringify(nodes), topK)) as T[];
  } catch {
    return null;
  }
}

export function recommendOptimalSolventFullWasmSync<T>(req: {
  titles: string[];
  graphs: ChemGraph[];
  tempK: number;
  pressureBar: number;
  wavelengthNm?: number | null;
  lightMode?: string;
  ids: string[];
  mediumHints: Array<string | null>;
}): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(recommend_optimal_solvent_json(JSON.stringify(req))) as T;
  } catch {
    return null;
  }
}

export function evaluateMixtureReactivityWasmSync<T>(req: {
  nodes: ProfilerNodeInputWasm[];
  solvent: string;
  tempK: number;
  catalyst: string;
  equiv?: number;
  pressureBar?: number;
  lightMode?: string;
  wavelengthNm?: number | null;
  voltageV?: number | null;
}): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(evaluate_mixture_reactivity_full_json(JSON.stringify(req))) as T;
  } catch {
    return null;
  }
}

export function inspectSolventReagentConflictsWasmSync<T>(req: {
  nodes: ProfilerNodeInputWasm[];
  solvent: string;
  tempK: number;
}): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(inspect_solvent_reagent_conflicts_json(JSON.stringify(req))) as T | null;
  } catch {
    return null;
  }
}

export function autoCompleteSmallByproductsWasmSync<T>(req: {
  reactants: ChemGraph[];
  candidate: ChemGraph;
  reactantCoeffs?: number[] | null;
  allowH2?: boolean;
  tempK?: number;
  solvent?: string;
}): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(auto_complete_small_byproducts_json(JSON.stringify(req))) as T;
  } catch {
    return null;
  }
}

export function decomposeResidualByproductsWasmSync<T>(
  reactants: ChemGraph[],
  candidate: ChemGraph,
  reactantCoeffs?: number[] | null,
  solvent?: string
): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      decompose_residual_byproducts_json(
        JSON.stringify(reactants),
        JSON.stringify(candidate),
        JSON.stringify(reactantCoeffs ?? null),
        solvent ?? ''
      )
    ) as T;
  } catch {
    return null;
  }
}

export function tryAutoRepairMildHallucinationWasmSync<T>(
  reactants: ChemGraph[],
  candidate: ChemGraph,
  reactantCoeffs?: number[] | null
): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      try_auto_repair_mild_hallucination_json(
        JSON.stringify(reactants),
        JSON.stringify(candidate),
        JSON.stringify(reactantCoeffs ?? null)
      )
    ) as T;
  } catch {
    return null;
  }
}

export function isInertUnstrainedAlkaneWasmSync(graph: ChemGraph): boolean | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return is_inert_unstrained_alkane_bool(JSON.stringify(graph));
  } catch {
    return null;
  }
}

export function checkRearrangementPlausibilityWasmSync<T>(req: {
  reactants: ChemGraph[];
  candidate: ChemGraph;
  byproducts: unknown[];
}): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(check_rearrangement_plausibility_json(JSON.stringify(req))) as T;
  } catch {
    return null;
  }
}

export function hasTransitionMetalCoordinationComplexWasmSync(
  graphs: ChemGraph[]
): boolean | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return has_transition_metal_coordination_complex_bool(JSON.stringify(graphs));
  } catch {
    return null;
  }
}

export function finalizeAndValidateGraphWasmSync(
  graph: ChemGraph,
  idSuffix: string
): ChemGraph | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(finalize_and_validate_graph_json(JSON.stringify(graph), idSuffix)) as ChemGraph | null;
  } catch {
    return null;
  }
}

export function buildStandardSmallGraphWasmSync(
  key: string,
  suffix: string
): ChemGraph | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(build_standard_small_graph_json(key, suffix)) as ChemGraph | null;
  } catch {
    return null;
  }
}

export function buildFullIonPairGraphWasmSync(
  cation: string,
  anion: string,
  suffix: string
): ChemGraph | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(build_full_ion_pair_graph_json(cation, anion, suffix)) as ChemGraph | null;
  } catch {
    return null;
  }
}

export function hasIsocyanateGroupWasmSync(graph: ChemGraph): boolean | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return has_isocyanate_group_bool(JSON.stringify(graph));
  } catch {
    return null;
  }
}

export function runProductRewriterOpWasmSync<T>(req: Record<string, unknown>): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(run_product_rewriter_op_json(JSON.stringify(req))) as T | null;
  } catch {
    return null;
  }
}

export function deduceSingleReactantThermalDecompWasmSync<T>(req: unknown): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(deduce_single_reactant_thermal_decomp_json(JSON.stringify(req))) as T | null;
  } catch {
    return null;
  }
}

export function deduceGeneralInorganicAndOrganicRulesWasmSync<T>(req: unknown): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      deduce_general_inorganic_and_organic_rules_json(JSON.stringify(req))
    ) as T | null;
  } catch {
    return null;
  }
}
