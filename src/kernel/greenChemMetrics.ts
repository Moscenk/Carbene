/**
 * Thin TS bridge over pure-Rust `crates/chem-core/src/green_chem.rs`
 * (AE / RME / PMI / E-factor / EHS capping & Lab SOP card generator).
 */
import {
  buildReactionSopCardWasmSync,
  evaluateRouteGreenMetricsWasmSync,
} from './chemCoreWasm';
import type { CanvasDocument } from './types';

export interface StepGreenMetrics {
  edgeId: string;
  stepIndex: number;
  atomEconomyPct: number;
  rmePct: number;
  pmi: number;
  eFactor: number;
  yieldPct: number;
}

export interface RouteGreenMetrics {
  stepCount: number;
  independentRouteCount: number;
  overallYieldPct: number;
  atomEconomyPct: number;
  rmePct: number;
  pmi: number;
  eFactor: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D';
  hazardPenalties: string[];
  steps: StepGreenMetrics[];
  summaryNote: string;
}

export interface ReactionSopCard {
  chargingOrder: string;
  tempAtmosphere: string;
  quenchAndScrubber: string;
  ehsAlerts: string[];
}

export function evaluateRouteGreenMetrics(
  doc: CanvasDocument,
  focusEdgeId?: string | null
): RouteGreenMetrics | null {
  if (doc.edges.length === 0) return null;
  return evaluateRouteGreenMetricsWasmSync(doc, focusEdgeId) as RouteGreenMetrics | null;
}

export function buildReactionSopCard(
  doc: CanvasDocument,
  focusEdgeId?: string | null,
  conditions?: { tempK?: number; pressureBar?: number; solvent?: string }
): ReactionSopCard | null {
  if (doc.edges.length === 0) return null;
  return buildReactionSopCardWasmSync(
    doc,
    focusEdgeId,
    conditions?.tempK ?? 298.15,
    conditions?.pressureBar ?? 1.0,
    conditions?.solvent ?? 'neat'
  ) as ReactionSopCard | null;
}
