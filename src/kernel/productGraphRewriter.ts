/**
 * 确定性守恒产物图重写器（薄 WASM 桥接层）
 * 单一事实来源位于纯 Rust `crates/chem-core/src/reaction_pipeline/{product_rewriter,product_rewriter_ops}.rs`。
 * 本文件仅保留原有导出签名与薄转发，不含任何化学图变换逻辑。
 */
import type { ChemGraph } from './types';
import type { SandboxSolvent } from './universalReactionSandbox';
import type { PathwayProductSpec } from './propertyReactivityEngine';
import {
  buildFullIonPairGraphWasmSync,
  buildStandardSmallGraphWasmSync,
  finalizeAndValidateGraphWasmSync,
  hasIsocyanateGroupWasmSync,
  runProductRewriterOpWasmSync,
} from './reactionPipelineWasm';

export function finalizeAndValidateGraph(g: ChemGraph, idSuffix: string): ChemGraph | null {
  return finalizeAndValidateGraphWasmSync(g, idSuffix);
}

export function buildStandardSmallGraph(key: string, suffix = key): ChemGraph | null {
  return buildStandardSmallGraphWasmSync(key, suffix);
}

export function buildFullIonPairGraph(
  cation: string,
  anion: string,
  suffix: string
): ChemGraph | null {
  return buildFullIonPairGraphWasmSync(cation, anion, suffix);
}

export function buildIonicPrecipitationProducts(
  g1: ChemGraph,
  g2: ChemGraph,
  catLabel: string,
  anLabel: string,
  pptTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'ionicPrecipitation',
    g1,
    g2,
    catLabel,
    anLabel,
    pptTitle,
  });
}

export function buildEnhancedProtonTransferProducts(
  acidGraph: ChemGraph,
  acidProtonAtomId: number,
  acidTitle: string,
  baseGraph: ChemGraph,
  baseAcceptorAtomId: number,
  baseTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'enhancedProtonTransfer',
    acidGraph,
    acidProtonAtomId,
    acidTitle,
    baseGraph,
    baseAcceptorAtomId,
    baseTitle,
  });
}

export function buildAcylSubstitutionProducts(
  elecGraph: ChemGraph,
  nuGraph: ChemGraph,
  elecTitle: string,
  nuTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'acylSubstitution',
    elecGraph,
    nuGraph,
    elecTitle,
    nuTitle,
  });
}

export function buildSn2Products(
  subGraph: ChemGraph,
  nuGraph: ChemGraph,
  subTitle: string,
  nuTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'sn2',
    subGraph,
    nuGraph,
    subTitle,
    nuTitle,
  });
}

export function buildAlkeneAdditionProducts(
  alkGraph: ChemGraph,
  elecGraph: ChemGraph,
  alkTitle: string,
  elecTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'alkeneAddition',
    alkGraph,
    elecGraph,
    alkTitle,
    elecTitle,
  });
}

export function buildCarbonylReductionProducts(
  carbGraph: ChemGraph,
  carbTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'carbonylReduction',
    carbGraph,
    carbTitle,
  });
}

export function buildSelectiveAlcoholOxidationProducts(
  alcGraph: ChemGraph,
  alcTitle: string,
  oxTitle: string,
  opts?: { requireActivated?: boolean; oxidantKind?: 'mno2' | 'generic' }
): {
  products: PathwayProductSpec[];
  isAldehyde: boolean;
  siteKind: 'benzylic' | 'allylic' | 'aliphatic';
} | null {
  return runProductRewriterOpWasmSync({
    op: 'selectiveAlcoholOxidation',
    alcGraph,
    alcTitle,
    oxTitle,
    requireActivated: opts?.requireActivated ?? false,
    oxKind: opts?.oxidantKind ?? 'generic',
  });
}

export function buildCarbonylAdditionProducts(
  carbGraph: ChemGraph,
  nuGraph: ChemGraph,
  carbTitle: string,
  nuTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'carbonylAddition',
    carbGraph,
    nuGraph,
    carbTitle,
    nuTitle,
  });
}

export function buildDielsAlderProducts(
  dieneGraph: ChemGraph,
  dienophileGraph: ChemGraph,
  dieneTitle: string,
  dienophileTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'dielsAlder',
    dieneGraph,
    dienophileGraph,
    dieneTitle,
    dienophileTitle,
  });
}

export function buildMichaelAdditionProducts(
  enoneGraph: ChemGraph,
  nuGraph: ChemGraph,
  enoneTitle: string,
  nuTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'michaelAddition',
    enoneGraph,
    nuGraph,
    enoneTitle,
    nuTitle,
  });
}

export function hasIsocyanateGroup(graph: ChemGraph): boolean {
  return hasIsocyanateGroupWasmSync(graph) ?? false;
}

export function buildVilsmeierAmideActivationProducts(
  electrophileFormula: string
): {
  title: string;
  summary: string;
  deltaGKjMol: number;
  safetyWarning: string;
  products: PathwayProductSpec[];
} | null {
  return runProductRewriterOpWasmSync({
    op: 'vilsmeierAmideActivation',
    electrophileFormula,
  });
}

export function buildIsocyanateAdditionProducts(
  isoGraph: ChemGraph,
  nuGraph: ChemGraph,
  isoTitle: string,
  nuTitle: string
): { products: PathwayProductSpec[]; kind: 'urea' | 'carbamate' } | null {
  return runProductRewriterOpWasmSync({
    op: 'isocyanateAddition',
    isoGraph,
    nuGraph,
    isoTitle,
    nuTitle,
  });
}

export function buildInorganicHalideHydrolysisProducts(
  halideFormula: string,
  baseAlkaliSymbol: string | null
): { products: PathwayProductSpec[]; reactantCoeffs?: number[] } | null {
  return runProductRewriterOpWasmSync({
    op: 'inorganicHalideHydrolysis',
    halideFormula,
    baseAlkaliSymbol,
  });
}

export function buildHydrideQuenchProducts(
  hydrideGraph: ChemGraph,
  proticGraph: ChemGraph,
  proticTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'hydrideQuench',
    hydrideGraph,
    proticGraph,
    proticTitle,
  });
}

export function buildInorganicRedoxProducts(
  oxGraph: ChemGraph,
  redGraph: ChemGraph,
  opts?: { solvent?: SandboxSolvent; hasStrongAcid?: boolean; acidFormula?: string }
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'inorganicRedox',
    oxGraph,
    redGraph,
    solvent: opts?.solvent ?? null,
    hasStrongAcid: opts?.hasStrongAcid ?? false,
    acidFormula: opts?.acidFormula ?? null,
  });
}

export function buildAlkeneEpoxidationProducts(
  alkeneGraph: ChemGraph,
  peroxyacidGraph: ChemGraph,
  alkeneTitle: string,
  peroxyacidTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'alkeneEpoxidation',
    alkeneGraph,
    peroxyacidGraph,
    alkeneTitle,
    peroxyacidTitle,
  });
}

export function buildGrignardAdditionProducts(
  carbGraph: ChemGraph,
  grignardGraph: ChemGraph,
  carbTitle: string,
  grignardTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'grignardAddition',
    carbGraph,
    grignardGraph,
    carbTitle,
    grignardTitle,
  });
}

export function buildComplexHydrideReductionProducts(
  carbGraph: ChemGraph,
  hydrideGraph: ChemGraph,
  carbTitle: string,
  hydrideTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'complexHydrideReduction',
    carbGraph,
    hydrideGraph,
    carbTitle,
    hydrideTitle,
  });
}

export function buildAromaticSulfonationProducts(
  areneGraph: ChemGraph,
  areneTitle: string,
  acidGraph: ChemGraph
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'aromaticSulfonation',
    areneGraph,
    areneTitle,
    acidGraph,
  });
}

export function buildAromaticHalogenationProducts(
  areneGraph: ChemGraph,
  areneTitle: string,
  halogenGraph: ChemGraph,
  catalystTitle?: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'aromaticHalogenation',
    areneGraph,
    areneTitle,
    halogenGraph,
    catalystTitle: catalystTitle ?? null,
  });
}

export function buildHalogenAzideProducts(
  halogenGraph: ChemGraph,
  azideGraph: ChemGraph,
  halogenTitle: string,
  azideTitle: string
): PathwayProductSpec[] | null {
  return runProductRewriterOpWasmSync<PathwayProductSpec[]>({
    op: 'halogenAzide',
    halogenGraph,
    azideGraph,
    halogenTitle,
    azideTitle,
  });
}

export function buildThermalDecarboxylationProducts(
  acidGraph: ChemGraph,
  acidTitle: string
): { kind: 'malonic' | 'beta_keto'; products: PathwayProductSpec[] } | null {
  return runProductRewriterOpWasmSync({
    op: 'thermalDecarboxylation',
    acidGraph,
    acidTitle,
  });
}
