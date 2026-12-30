/**
 * Thin WASM bridge for `crates/chem-core/src/retrosynthesis.rs`.
 * Pure-Rust single source of truth — zero duplicated disconnection algorithms in TypeScript.
 */
import { materializeSuperatomsForCompute } from '../editor2d/superatoms';
import { computeSummary } from './localKernel';
import {
  planRetrosynthesisWasmSync,
  searchMultiStepRetrosynthesisWasmSync,
} from './chemCoreWasm';
import type { ChemGraph } from './types';
import rawCommercialBuildingBlocks from '../data/commercial_building_blocks.json';

export interface RetroPrecursorBlueprint {
  title: string;
  role: 'starting_material' | 'reagent';
  graph: ChemGraph;
}

export interface RetrosynthesisDisconnection {
  id: string;
  nameZh: string;
  nameEn: string;
  category: 'C-N' | 'C-O' | 'C-C' | 'C=C' | 'C=N' | 'S-N' | 'Heterocycle' | 'FGI';
  disconnectionBondIds: number[];
  reagents: string;
  conditions: string;
  estimatedYield: number;
  atomEconomyPct: number;
  strategicScore: number;
  rationale: string;
  precursors: RetroPrecursorBlueprint[];
}

export interface BuildingBlockEntry {
  formula: string;
  nameZh: string;
  priceUsdPerG: number;
  supplier: string;
}

export const COMMERCIAL_BUILDING_BLOCKS: BuildingBlockEntry[] =
  rawCommercialBuildingBlocks as unknown as BuildingBlockEntry[];

export interface BuildingBlockCheck {
  purchasable: boolean;
  priceUsdPerG?: number;
  catalogName?: string;
  supplier?: string;
}

export interface MultiStepRetroNode {
  id: string;
  title: string;
  formula: string;
  depth: number;
  graph: ChemGraph;
  availability: BuildingBlockCheck;
  chosenStep: RetrosynthesisDisconnection | null;
  children: MultiStepRetroNode[];
}

export interface MultiStepRetroRoute {
  id: string;
  root: MultiStepRetroNode;
  totalSteps: number;
  allLeavesPurchasable: boolean;
  purchasableLeafRatio: number;
  overallYieldPct: number;
  avgAtomEconomyPct: number;
  routeScore: number;
  leafCount: number;
}

export function planRetrosynthesis(rawTargetGraph: ChemGraph): RetrosynthesisDisconnection[] {
  const targetGraph = materializeSuperatomsForCompute(rawTargetGraph);
  if (targetGraph.atoms.length < 2) return [];
  return (planRetrosynthesisWasmSync(targetGraph) as RetrosynthesisDisconnection[] | null) ?? [];
}

export function checkCommercialAvailability(
  graph: ChemGraph,
  maxPriceUsdPerG = 1.0
): BuildingBlockCheck {
  const formula = computeSummary(graph).formula;
  const hit = COMMERCIAL_BUILDING_BLOCKS.find(
    (b) => b.formula === formula && b.priceUsdPerG <= maxPriceUsdPerG
  );
  if (hit) {
    return {
      purchasable: true,
      priceUsdPerG: hit.priceUsdPerG,
      catalogName: hit.nameZh,
      supplier: hit.supplier,
    };
  }
  const heavyAtoms = graph.atoms.filter((a) => a.atomic_num > 1).length;
  if (heavyAtoms <= 5) {
    return {
      purchasable: true,
      priceUsdPerG: 0.15,
      catalogName: `基础小分子砌块 (${formula})`,
      supplier: 'Generic Commodity',
    };
  }
  return { purchasable: false };
}

export function searchMultiStepRetrosynthesis(
  targetGraph: ChemGraph,
  targetTitle = '目标分子',
  opts?: { maxDepth?: number; beamWidth?: number; maxPriceUsdPerG?: number }
): MultiStepRetroRoute[] {
  const mat = materializeSuperatomsForCompute(targetGraph);
  return (
    (searchMultiStepRetrosynthesisWasmSync({
      targetGraph: mat,
      targetTitle,
      buildingBlocks: COMMERCIAL_BUILDING_BLOCKS,
      maxDepth: opts?.maxDepth ?? 3,
      beamWidth: opts?.beamWidth ?? 3,
      maxPriceUsdPerG: opts?.maxPriceUsdPerG ?? 1.0,
    }) as MultiStepRetroRoute[] | null) ?? []
  );
}
