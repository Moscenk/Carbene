/**
 * Pure-Rust `chem-core::reaction_pipeline::stage2_scorer` WASM 同步桥接层。
 * 独立拆出以保持 `reactionPipelineWasm.ts` 精简。
 */
import {
  stage2_audit_unchanged_reactants_json,
  stage2_calibrate_confidence_num,
  stage2_canonical_multiset_key_str,
  stage2_check_atom_balance_json,
  stage2_check_excess_atoms_json,
  stage2_clamp_confidence_num,
  stage2_classify_simple_role_str,
  stage2_condensed_driving_json,
  stage2_format_gem_eq_str,
  stage2_has_invalid_bare_metal_bool,
  stage2_is_multi_salt_coord_bool,
  stage2_is_organic_carbon_bool,
  stage2_is_proton_transfer_rewrite_bool,
  stage2_map_solvent_alpb_str,
  stage2_matches_rule_canonical_bool,
  stage2_parse_ksp_delta_g_json,
  stage2_solvent_reagent_smiles_str,
  stage2_validate_ml_smiles_hard_json,
} from '../wasm/chem_core_wasm/chem_core_wasm.js';
import { isChemCoreWasmReady } from './chemCoreWasm';
import type { ChemGraph } from './types';

export function stage2CheckAtomBalanceWasmSync(
  reactants: ChemGraph[],
  products: ChemGraph[],
  rCoeffs?: number[],
  pCoeffs?: number[]
): { balanced: boolean; diffText: string } | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      stage2_check_atom_balance_json(
        JSON.stringify(reactants),
        JSON.stringify(products),
        JSON.stringify(rCoeffs ?? null),
        JSON.stringify(pCoeffs ?? null)
      )
    );
  } catch {
    return null;
  }
}

export function stage2CheckExcessAtomsWasmSync(
  reactants: ChemGraph[],
  candidate: ChemGraph,
  rCoeffs?: number[],
  assumeAllExcess = false
): { hasExcess: boolean; excessText: string } | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      stage2_check_excess_atoms_json(
        JSON.stringify(reactants),
        JSON.stringify(candidate),
        JSON.stringify(rCoeffs ?? null),
        assumeAllExcess
      )
    );
  } catch {
    return null;
  }
}

export function stage2ParseKspDeltaGWasmSync(
  text: string,
  tempK: number
): { isPrecipitation: boolean; deltaGKjMol: number | null; label: string } | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(stage2_parse_ksp_delta_g_json(text, tempK));
  } catch {
    return null;
  }
}

export function stage2MapSolventAlpbWasmSync(solvent: string): string | null | undefined {
  if (!isChemCoreWasmReady()) return undefined;
  const out = stage2_map_solvent_alpb_str(solvent);
  return out ? out : null;
}

export function stage2SolventReagentSmilesWasmSync(solvent: string): string | null {
  if (!isChemCoreWasmReady()) return null;
  return stage2_solvent_reagent_smiles_str(solvent);
}

export function stage2ClampConfidenceWasmSync(score: number): number | null {
  if (!isChemCoreWasmReady()) return null;
  return stage2_clamp_confidence_num(score);
}

export function stage2HasInvalidBareMetalWasmSync(graphs: ChemGraph[]): boolean | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return stage2_has_invalid_bare_metal_bool(JSON.stringify(graphs));
  } catch {
    return null;
  }
}

export function stage2IsMultiSaltCoordWasmSync(
  reactants: ChemGraph[],
  products: ChemGraph[],
  funnelStage: string,
  stage1ReactionClass: string
): boolean | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return stage2_is_multi_salt_coord_bool(
      JSON.stringify(reactants),
      JSON.stringify(products),
      funnelStage,
      stage1ReactionClass
    );
  } catch {
    return null;
  }
}

export function stage2ValidateMlSmilesHardWasmSync(
  smiles: string
): { ok: boolean; reason?: string } | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(stage2_validate_ml_smiles_hard_json(smiles));
  } catch {
    return null;
  }
}

export function stage2CalibrateConfidenceWasmSync(req: {
  rawScore: number;
  atomConserved: boolean;
  suspiciousByproduct: boolean;
  deltaGKjMol: number | null;
  isRuleMatch: boolean;
  mode: 'verify' | 'fallback_predict';
}): number | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return stage2_calibrate_confidence_num(JSON.stringify(req));
  } catch {
    return null;
  }
}

export function stage2MatchesRuleCanonicalWasmSync(
  ruleMainSmiles: string,
  candSmiles: string,
  allRuleSmiles: string[]
): boolean | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return stage2_matches_rule_canonical_bool(
      ruleMainSmiles,
      candSmiles,
      JSON.stringify(allRuleSmiles)
    );
  } catch {
    return null;
  }
}

export function stage2CondensedDrivingWasmSync(req: {
  reactants: ChemGraph[];
  products: ChemGraph[];
  solvent: string;
  extraProductFormulas: string[];
}): { deltaGMediumKjMol: number; reason: string } | null | undefined {
  if (!isChemCoreWasmReady()) return undefined;
  try {
    return JSON.parse(stage2_condensed_driving_json(JSON.stringify(req)));
  } catch {
    return undefined;
  }
}

export function stage2CanonicalMultisetKeyWasmSync(
  mainSmiles: string,
  byproducts: Array<[string, number]>
): string | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return stage2_canonical_multiset_key_str(mainSmiles, JSON.stringify(byproducts));
  } catch {
    return null;
  }
}

export function stage2IsOrganicCarbonWasmSync(graph: ChemGraph): boolean | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return stage2_is_organic_carbon_bool(JSON.stringify(graph));
  } catch {
    return null;
  }
}

export function stage2ClassifySimpleRoleWasmSync(
  graph: ChemGraph
): 'inert_solvent' | 'electrophile_oxidant' | 'active_nucleophile_or_reductant' | 'general' | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return stage2_classify_simple_role_str(JSON.stringify(graph)) as
      | 'inert_solvent'
      | 'electrophile_oxidant'
      | 'active_nucleophile_or_reductant'
      | 'general';
  } catch {
    return null;
  }
}

export function stage2IsProtonTransferRewriteWasmSync(
  reactants: ChemGraph[],
  products: ChemGraph[]
): boolean | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return stage2_is_proton_transfer_rewrite_bool(
      JSON.stringify(reactants),
      JSON.stringify(products)
    );
  } catch {
    return null;
  }
}

export function stage2FormatGemEqWasmSync(rawEq: string): string | null {
  if (!isChemCoreWasmReady()) return null;
  return stage2_format_gem_eq_str(rawEq);
}

export function stage2AuditUnchangedReactantsWasmSync<T>(req: {
  reactantIds: string[];
  reactantTitles: string[];
  reactantSmiles: string[];
  catalystLabels: Array<string | null>;
  candidateSmiles: string;
  deltaGKjMol: number | null;
}): T | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(stage2_audit_unchanged_reactants_json(JSON.stringify(req))) as T;
  } catch {
    return null;
  }
}
