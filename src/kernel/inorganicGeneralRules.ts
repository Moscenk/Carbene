/**
 * 通用无机反应通则与有机通用图重写引擎（薄 WASM 桥接层）
 * 单一事实来源位于纯 Rust `crates/chem-core/src/reaction_pipeline/{inorganic_general,organic_general_rewriter}.rs`。
 * 仅做 medium_state 序列化与 SandboxDeductionResult DTO 映射，不含任何化学规则逻辑。
 */

import { isAnhydrousNeat, isAqueousMedium, resolveMediumState } from './mediumState';
import {
  deduceGeneralInorganicAndOrganicRulesWasmSync,
  deduceSingleReactantThermalDecompWasmSync,
} from './reactionPipelineWasm';
import type { CanvasNode, ChemGraph } from './types';
import type {
  SandboxDeductionResult,
  SandboxEdgeBlueprint,
  SandboxNodeBlueprint,
  SandboxReactionConditions,
} from './universalReactionSandbox';

interface RuleNodeInput {
  id: string;
  title: string;
  graph: ChemGraph;
  mediumPhase: string;
  waterActivity: number;
  molarity?: number;
  isAqueous: boolean;
  isAnhydrousNeat: boolean;
}

interface RuleDeductionOutput {
  matched: boolean;
  reactantNodeIds: string[];
  catalystNodeIds: string[];
  products: Array<{
    title: string;
    graph: ChemGraph;
    notes?: string;
    spinLabel?: string;
  }>;
  reactantCoeffs: number[];
  productCoeffs: number[];
  title: string;
  summary: string;
  stepLabel: string;
  reagentsText: string;
  reactionClass: string;
  deltaGKjMol?: number;
  deltaGDaggerKjMol?: number;
  halfLifeLabel?: string;
  halfLifeSeconds?: number | null;
  kineticsSummary?: string;
  barrierSource?: 'GFN2-xTB --path' | 'Barrier-GNN' | 'BEP-Eyring' | null;
  confidenceTier: 'high' | 'competing' | 'out_of_domain';
  safetyWarning?: string;
}

function toRuleNode(node: CanvasNode, solvent?: string): RuleNodeInput {
  const ms = resolveMediumState(node, solvent);
  return {
    id: node.id,
    title: node.title,
    graph: node.graph,
    mediumPhase: ms.phase,
    waterActivity: ms.waterActivity,
    molarity: ms.molarity,
    isAqueous: isAqueousMedium(ms),
    isAnhydrousNeat: isAnhydrousNeat(ms),
  };
}

function toRuleCond(cond: SandboxReactionConditions) {
  return {
    tempK: cond.tempK,
    pressureBar: cond.pressureBar ?? 1.0,
    solvent: cond.solvent ?? 'neat',
    catalyst: cond.catalyst ?? '',
  };
}

function toSandboxResult(
  out: RuleDeductionOutput | null,
  cond: SandboxReactionConditions
): SandboxDeductionResult | null {
  if (!out) return null;
  if (!out.matched) {
    return {
      matched: false,
      title: out.title,
      summary: out.summary,
      newNodes: [],
      newEdges: [],
    };
  }
  const newNodes: SandboxNodeBlueprint[] = out.products.map((p, i) => ({
    tempKey: `gen_p_${i}`,
    title: p.title,
    notes: p.notes ?? out.summary,
    graph: p.graph,
    spinLabel: p.spinLabel,
  }));
  const newEdges: SandboxEdgeBlueprint[] = [
    {
      reactantRefs: out.reactantNodeIds.map((id) => `existing:${id}`),
      productRefs: newNodes.map((n) => `new:${n.tempKey}`),
      reactantCoeffs: out.reactantCoeffs,
      productCoeffs: out.productCoeffs,
      reagentsText: out.reagentsText,
      stepLabel: out.stepLabel,
      yieldPercent: 95,
      arrowKind: 'forward',
    },
  ];
  return {
    matched: true,
    layer0ProductsComplete: true,
    stage2Resolved: true,
    funnelStage: 'Stage 2A',
    reactionClass: out.reactionClass,
    deltaGKjMol: out.deltaGKjMol,
    deltaGDaggerKjMol: out.deltaGDaggerKjMol,
    halfLifeLabel: out.halfLifeLabel,
    halfLifeSeconds: out.halfLifeSeconds,
    kineticsSummary: out.kineticsSummary,
    barrierSource: out.barrierSource,
    confidenceTier: out.confidenceTier,
    title: out.title,
    summary: out.summary,
    conditionsUsed: cond,
    newNodes,
    newEdges,
    ...(out.catalystNodeIds.length > 0 ? { catalystNodeIds: out.catalystNodeIds } : {}),
    ...(out.safetyWarning ? { safetyWarning: out.safetyWarning } : {}),
  };
}

/**
 * 单物质热分解通则（碳酸氢盐 >= 380 K、碳酸盐 >= 550–900 K、丙二酸 >= 410 K、氯酸钾 >= 640 K）
 */
export function deduceSingleReactantThermalDecomposition(
  node: CanvasNode,
  cond: SandboxReactionConditions
): SandboxDeductionResult | null {
  const out = deduceSingleReactantThermalDecompWasmSync<RuleDeductionOutput>({
    node: toRuleNode(node, cond.solvent),
    cond: toRuleCond(cond),
  });
  return toSandboxResult(out, cond);
}

/**
 * 通用无机反应通则 + 有机催化加氢与酯皂化图重写
 */
export function deduceGeneralInorganicAndOrganicRules(
  selectedNodes: CanvasNode[],
  cond: SandboxReactionConditions
): SandboxDeductionResult | null {
  const out = deduceGeneralInorganicAndOrganicRulesWasmSync<RuleDeductionOutput>({
    nodes: selectedNodes.map((n) => toRuleNode(n, cond.solvent)),
    cond: toRuleCond(cond),
  });
  return toSandboxResult(out, cond);
}
