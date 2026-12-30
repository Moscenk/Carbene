/**
 * Carbene 宏观实验过程仿真引擎（薄 WASM 桥接层）
 * 单一事实来源位于纯 Rust `crates/chem-core/src/macro_lab.rs`。
 */

import { computeSummary } from './localKernel';
import { resolvePhysicalState } from './physicalStateEngine';
import { SOLVENT_DESCRIPTORS } from '../data/solventDescriptors';
import { estimateWebLiteReactionDeltaG } from './webLiteChemEngine';
import { inspectSolventReagentConflicts } from './propertyReactivityEngine';
import { formatMacroTimeWasmSync, simulateMacroProcessWasmSync } from './chemCoreWasm';
import type { CanvasNode, ReactionEdge } from './types';
import {
  normalizeLightMode,
  type SandboxDeductionResult,
  type SandboxReactionConditions,
  type SandboxSolvent,
} from './universalReactionSandbox';

export type MacroApparatusId =
  | 'round_bottom'
  | 'reflux_condenser'
  | 'schlenk_line'
  | 'test_tube_dry'
  | 'gas_collector'
  | 'autoclave'
  | 'photoreactor';

export interface MacroPhotonInfo {
  wavelengthNm: number;
  bandLabel: string;
  beamHex: string;
  photonEnergyEv: number;
}

export interface MacroSolventConflictBanner {
  severity: 'fatal' | 'warning';
  title: string;
  shortReason: string;
  recommendedSolvent: SandboxSolvent;
  recommendedSolventLabel: string;
  exothermicSpikeC: number;
}

export type MacroAdditionOrder =
  | 'simultaneous'
  | 'dropwise_b_to_a'
  | 'dropwise_a_to_b'
  | 'ice_bath_quench';

export type MacroTimeScale = 'linear' | 'log';

export interface MacroApparatusSpec {
  id: MacroApparatusId;
  name: string;
  subtitle: string;
  recommended: boolean;
  reason: string;
}

export interface MacroColorSpec {
  hex: string;
  label: string;
  opacity: number;
}

export interface MacroGasSpec {
  formula: string;
  name: string;
  hazard: 'inert' | 'flammable' | 'toxic' | 'corrosive' | 'oxidizer';
  colorHex: string;
  vaporTint: string | null;
  stoichPerLimiting: number;
  note: string;
}

export interface MacroPrecipitateSpec {
  formula: string;
  name: string;
  colorHex: string;
  texture: 'crystalline' | 'flocculent' | 'powder';
  note: string;
}

export interface MacroSpeciesTrack {
  id: string;
  name: string;
  formula: string;
  role: 'reactant' | 'product' | 'catalyst';
  coeff: number;
  initialMmol: number;
  colorHex: string;
}

export interface MacroTimePoint {
  progress: number;
  timeSec: number;
  timeLabel: string;
  conversionPct: number;
  yieldPct: number;
  tempC: number;
  gasVolumeMl: number;
  gasRateMlPerSec: number;
  precipitateLoad: number;
  solutionHex: string;
  solutionLabel: string;
  ph: number | null;
  speciesMmol: Record<string, number>;
}

export interface MacroEventLogItem {
  timeSec: number;
  timeLabel: string;
  kind: 'start' | 'gas' | 'color' | 'precipitate' | 'thermal' | 'complete' | 'warning';
  text: string;
}

export interface MacroWorkupStep {
  step: number;
  title: string;
  detail: string;
  category: 'quench' | 'gas' | 'filtration' | 'extraction' | 'wash' | 'dry' | 'purify';
}

export interface MacroProcessSnapshot {
  reactionTitle: string;
  equationText: string;
  isSolidState: boolean;
  isAqueous: boolean;
  belowThresholdWarning: string | null;
  solventConflictWarning: MacroSolventConflictBanner | null;
  heterogeneousNote: string | null;
  photonInfo: MacroPhotonInfo | null;
  recommendedApparatus: MacroApparatusId;
  apparatusOptions: MacroApparatusSpec[];
  activeApparatus: MacroApparatusId;
  additionOrder: MacroAdditionOrder;
  solventName: string;
  solventBpC: number;
  targetTempC: number;
  pressureBar: number;
  scaleMmol: number;
  deltaGKjMol: number | null;
  deltaGDaggerKjMol: number;
  halfLifeSec: number;
  halfLifeLabel: string;
  totalDurationSec: number;
  timeUnit: 'ms' | 's' | 'min' | 'h';
  eqConversionPct: number;
  initialColor: MacroColorSpec;
  finalColor: MacroColorSpec;
  gasEvolution: MacroGasSpec | null;
  precipitate: MacroPrecipitateSpec | null;
  species: MacroSpeciesTrack[];
  timeline: MacroTimePoint[];
  eventLog: MacroEventLogItem[];
  phenomenaBullets: string[];
  hazardWarnings: string[];
  workupSteps: MacroWorkupStep[];
  elnMarkdown: string;
}

const SOLVENT_META: Record<string, { name: string; bpC: number; isAqueous: boolean; isDry: boolean }> = Object.fromEntries(
  Object.entries(SOLVENT_DESCRIPTORS).map(([key, d]) => [
    key,
    {
      name:
        key === 'neat'
          ? '无溶剂（固相/干法）'
          : key === 'protic_alcohol'
            ? '乙醇 (EtOH)'
            : d.nameZh,
      bpC: key === 'neat' ? 999 : Math.round(d.boilingPointK - 273.15),
      isAqueous: key === 'water',
      isDry: key === 'neat',
    },
  ])
);

export function formatMacroTime(sec: number): string {
  const fromWasm = formatMacroTimeWasmSync(sec);
  if (fromWasm !== null) return fromWasm;
  if (!Number.isFinite(sec) || sec <= 0) return '0 s';
  if (sec < 1) return `${Math.round(sec * 1000)} ms`;
  if (sec < 60) return `${Math.round(sec)} s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  return `${(sec / 3600).toFixed(1)} h`;
}

export interface SimulateMacroInput {
  reactants: CanvasNode[];
  products?: CanvasNode[];
  catalysts?: CanvasNode[];
  edge?: ReactionEdge | null;
  deduction?: SandboxDeductionResult | null;
  conditions: SandboxReactionConditions;
  scaleMmol?: number;
  apparatusOverride?: MacroApparatusId | null;
  additionOrder?: MacroAdditionOrder;
  timeScale?: MacroTimeScale;
}

export function simulateMacroProcess(input: SimulateMacroInput): MacroProcessSnapshot {
  const {
    reactants,
    products: explicitProducts = [],
    catalysts: explicitCatalysts = [],
    edge = null,
    deduction = null,
    conditions,
    scaleMmol = 10,
    apparatusOverride = null,
    additionOrder = 'simultaneous',
    timeScale = 'linear',
  } = input;

  const targetTempK = Math.max(195, Math.min(1800, conditions.tempK || 298.15));
  const pressureBar = Math.max(0.01, conditions.pressureBar || 1);
  const solventKey = conditions.solvent || 'neat';
  const solventInfo = SOLVENT_META[solventKey] ?? { name: solventKey, bpC: 100, isAqueous: false, isDry: false };

  const deducedCatIds = new Set<string>();
  const mainDeducedEdge = deduction?.newEdges?.[deduction.newEdges.length - 1];
  if (mainDeducedEdge?.catalystRefs) {
    for (const ref of mainDeducedEdge.catalystRefs) {
      if (ref.startsWith('existing:')) deducedCatIds.add(ref.slice('existing:'.length));
    }
  }

  const prodItems: Array<{ id: string; title: string; formula: string; coeff: number; notes: string; graph?: CanvasNode['graph'] }> = [];
  if (explicitProducts.length > 0) {
    explicitProducts.forEach((p) => {
      const coeff = edge?.products.find((e) => e.node_id === p.id)?.coeff ?? 1;
      prodItems.push({ id: p.id, title: p.title, formula: computeSummary(p.graph).formula, coeff, notes: p.notes || '', graph: p.graph });
    });
  } else if (deduction?.matched && !deduction.stage1Blocked && deduction.newNodes && deduction.newNodes.length > 0) {
    const prodTempKeys = mainDeducedEdge
      ? new Set(mainDeducedEdge.productRefs.filter((r) => r.startsWith('new:')).map((r) => r.slice('new:'.length)))
      : null;
    deduction.newNodes.forEach((bp, i) => {
      if (prodTempKeys && prodTempKeys.size > 0 && !prodTempKeys.has(bp.tempKey)) return;
      const pIdx = mainDeducedEdge ? mainDeducedEdge.productRefs.indexOf(`new:${bp.tempKey}`) : i;
      const coeff = (pIdx >= 0 ? mainDeducedEdge?.productCoeffs?.[pIdx] : undefined) ?? 1;
      prodItems.push({ id: bp.tempKey, title: bp.title, formula: computeSummary(bp.graph).formula, coeff, notes: bp.notes || '', graph: bp.graph });
    });
  }

  const hasHalateNode = reactants.some((r) => ['ClKO3', 'KClO3', 'ClNaO3', 'NaClO3'].includes(computeSummary(r.graph).formula));
  const autoCatNodes: CanvasNode[] = [];
  const activeReactants: CanvasNode[] = [];
  for (const r of reactants) {
    const f = computeSummary(r.graph).formula;
    const isAutoHalateCat =
      hasHalateNode && (f === 'MnO2' || f === 'O2Mn' || f === 'Fe2O3' || f === 'O3Fe2' || f === 'CuO' || f === 'OCu');
    if (deducedCatIds.has(r.id) || isAutoHalateCat) autoCatNodes.push(r);
    else activeReactants.push(r);
  }
  const effectiveReactants = activeReactants.length > 0 ? activeReactants : reactants;

  const reactItems = effectiveReactants.map((r, i) => {
    const rIdx = mainDeducedEdge ? mainDeducedEdge.reactantRefs.indexOf(`existing:${r.id}`) : i;
    const coeff =
      edge?.reactants.find((e) => e.node_id === r.id)?.coeff ??
      (rIdx >= 0 ? mainDeducedEdge?.reactantCoeffs?.[rIdx] : undefined) ??
      r.stoich_ratio ??
      1;
    return { id: r.id, title: r.title, formula: computeSummary(r.graph).formula, coeff: Math.max(0.1, coeff), notes: r.notes || '', graph: r.graph };
  });

  const mergedCatalysts = [...explicitCatalysts];
  for (const c of autoCatNodes) {
    if (!mergedCatalysts.some((x) => x.id === c.id)) mergedCatalysts.push(c);
  }
  const catItems = mergedCatalysts.map((c) => ({
    id: c.id,
    title: c.title,
    formula: computeSummary(c.graph).formula,
    coeff: 0.1,
    notes: '',
  }));

  const evalTempK = Math.max(50, targetTempK);
  const reactantPhases = reactants.map((n) => resolvePhysicalState(n.graph, evalTempK, solventKey as SandboxSolvent, n.title).state);
  const productPhases = prodItems.map((p) => (p.graph ? resolvePhysicalState(p.graph, evalTempK, solventKey as SandboxSolvent, p.title).state : 'l'));
  const rawConflict = deduction?.solventConflict ?? inspectSolventReagentConflicts(reactants, solventKey as SandboxSolvent);
  const fallbackDeltaG =
    deduction?.deltaGKjMol === undefined && reactItems.length > 0 && prodItems.length > 0
      ? estimateWebLiteReactionDeltaG(
          reactItems.map((r) => ({ graph: r.graph, coeff: r.coeff })),
          prodItems.filter((p) => p.graph).map((p) => ({ graph: p.graph!, coeff: p.coeff })),
          solventKey
        )
      : null;

  const snap = simulateMacroProcessWasmSync({
    reactItems: reactItems.map(({ graph: _g, ...rest }) => rest),
    prodItems: prodItems.map(({ graph: _g, ...rest }) => rest),
    catItems,
    solventKey,
    solventName: solventInfo.name,
    solventBpC: solventInfo.bpC,
    isAqueousSolvent: solventInfo.isAqueous,
    isDrySolvent: solventInfo.isDry,
    targetTempK,
    pressureBar,
    scaleMmol,
    apparatusOverride,
    additionOrder,
    timeScale,
    lightMode: normalizeLightMode(conditions.lightMode),
    wavelengthNm: conditions.wavelengthNm ?? null,
    stepLabel: edge?.step_label ?? '',
    deductionTitle: deduction?.title ?? null,
    deductionSummary: deduction?.summary ?? null,
    deductionSafetyWarning: deduction?.safetyWarning ?? null,
    deductionMatched: deduction ? deduction.matched : null,
    deductionStage1Blocked: deduction ? Boolean(deduction.stage1Blocked) : null,
    deductionDeltaG: deduction?.deltaGKjMol ?? null,
    deductionDeltaGDagger: deduction?.deltaGDaggerKjMol ?? null,
    fallbackDeltaG,
    reactantPhases,
    productPhases,
    solventConflict: rawConflict
      ? {
          severity: rawConflict.severity,
          title: rawConflict.title,
          shortReason: rawConflict.shortReason,
          recommendedSolvent: rawConflict.recommendedSolvent,
          recommendedSolventLabel: rawConflict.recommendedSolventLabel,
        }
      : null,
  }) as MacroProcessSnapshot | null;

  if (!snap) {
    throw new Error('WASM macro_lab engine not initialized');
  }
  return snap;
}
