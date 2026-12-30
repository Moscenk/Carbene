/**
 * Thin WASM bridge for `crates/chem-core/src/thermo_group.rs` (BDE + gas-phase entropy ΔrG estimator).
 * Pure-Rust single source of truth — zero duplicated parameters in TypeScript.
 */
import {
  estimateGraphStabilizationKjWasmSync,
  estimateReactionDeltaGLocalWasmSync,
  lookupBondEnergyKjWasmSync,
} from './chemCoreWasm';
import type { ChemGraph } from './types';

export function lookupBondEnergyKj(z1: number, z2: number, order: number): number {
  return lookupBondEnergyKjWasmSync(z1, z2, order) ?? (order >= 2 ? 560 : 310);
}

export function estimateGraphStabilizationKj(
  graph: ChemGraph,
  tempK = 298
): { bondSumKj: number; isGas: boolean } {
  return estimateGraphStabilizationKjWasmSync(graph, tempK) ?? { bondSumKj: 0, isGas: false };
}

export function estimateReactionDeltaGLocal(
  reactantGraphs: Array<{ graph: ChemGraph; coeff?: number }>,
  productGraphs: Array<{ graph: ChemGraph; coeff?: number }>,
  tempK = 298,
  pressureBar = 1.0
): {
  deltaHKjMol: number;
  minusTDeltaSKjMol: number;
  deltaGKjMol: number;
  gasEvolvedMoles: number;
  isIsomericUnresolved: boolean;
  reliableDeltaGKjMol: number | null;
} {
  return (
    estimateReactionDeltaGLocalWasmSync(reactantGraphs, productGraphs, tempK, pressureBar) ?? {
      deltaHKjMol: 0,
      minusTDeltaSKjMol: 0,
      deltaGKjMol: 0,
      gasEvolvedMoles: 0,
      isIsomericUnresolved: false,
      reliableDeltaGKjMol: null,
    }
  );
}
