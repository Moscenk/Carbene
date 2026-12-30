/**
 * Thin WASM bridge for `crates/chem-core/src/thermo_group.rs` (Benson Group Additivity).
 * Pure-Rust single source of truth — zero duplicated parameters in TypeScript.
 */
import {
  estimateOrganicThermoBensonWasmSync,
  estimateReactionDeltaGBensonWasmSync,
} from './chemCoreWasm';
import type { ChemGraph } from './types';

export interface BensonThermoEstimate {
  hf298KjMol: number;
  s298JMolK: number;
  gf298KjMol: number;
  coverage: number;
  method: 'Benson-GA';
}

export function estimateOrganicThermoBenson(graph: ChemGraph): BensonThermoEstimate | null {
  return estimateOrganicThermoBensonWasmSync(graph);
}

export function estimateReactionDeltaGBenson(
  reactants: Array<{ graph: ChemGraph; coeff?: number }>,
  products: Array<{ graph: ChemGraph; coeff?: number }>
): number | null {
  return estimateReactionDeltaGBensonWasmSync(reactants, products);
}
