/**
 * Thin TS bridge over pure-Rust `crates/chem-core/src/pka.rs` (Hammett / Taft pKa + microspecies).
 * Superatoms are materialized before invoking the WASM single source of truth.
 */
import { materializeSuperatomsForCompute } from '../editor2d/superatoms';
import {
  predictPkaMicrospeciesWasmSync,
  recommendReactionConditionsWasmSync,
} from './chemCoreWasm';
import type { ChemGraph } from './types';

export interface IonizableSite {
  atomId: number;
  kind: 'acidic' | 'basic';
  groupLabel: string;
  pka: number;
  basePka: number;
  substituentShift: number;
  rationale: string;
}

export interface MicrospeciesPoint {
  ph: number;
  fractions: number[];
  netCharge: number;
}

export interface PkaMicrospeciesReport {
  sites: IonizableSite[];
  acidicPkas: number[];
  basicPkas: number[];
  speciesLabels: string[];
  curve: MicrospeciesPoint[];
  dominantAtPh74: { label: string; fractionPct: number; netCharge: number };
  isoelectricPoint: number | null;
}

export interface ConditionRecommendation {
  goal: string;
  recommendedBaseOrReagent: string;
  solvent: string;
  tempRange: string;
  rationale: string;
  warnings: string[];
}

const EMPTY_PKA_REPORT: PkaMicrospeciesReport = {
  sites: [],
  acidicPkas: [],
  basicPkas: [],
  speciesLabels: ['中性分子 (0)'],
  curve: Array.from({ length: 15 }, (_, ph) => ({ ph, fractions: [1], netCharge: 0 })),
  dominantAtPh74: { label: '中性分子 (0)', fractionPct: 100, netCharge: 0 },
  isoelectricPoint: null,
};

export function predictPkaAndMicrospecies(rawGraph: ChemGraph): PkaMicrospeciesReport {
  const graph = materializeSuperatomsForCompute(rawGraph);
  const wasm = predictPkaMicrospeciesWasmSync(graph) as PkaMicrospeciesReport | null;
  return wasm ?? EMPTY_PKA_REPORT;
}

export function recommendReactionConditions(rawGraph: ChemGraph): ConditionRecommendation[] {
  const graph = materializeSuperatomsForCompute(rawGraph);
  const wasm = recommendReactionConditionsWasmSync(graph) as ConditionRecommendation[] | null;
  return wasm ?? [];
}
