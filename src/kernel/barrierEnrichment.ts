/**
 * 规则产物能垒异步增强：优先保留真实 xTB --path；否则调用已安装的 Barrier-GNN ONNX（桌面/Web 同模型）
 * 对主要有机产物（无有机产物时取最大重原子产物）估算 ΔG‡，并把数值半衰期回填到统一观察窗字段。
 * 模型未安装/推理失败时返回 null，调用方保留原 BEP/Eyring 或“未计算”，禁止伪造数值。
 */
import { graphToSmilesWorker } from '../services/oclWorkerClient';
import { predictBarrierOffline } from './kernelBridge';
import { buildKineticFromBarrier } from './propertyReactivityEngine';
import { computeSummary } from './localKernel';
import type { ChemGraph } from './types';

export interface RuleBarrierEnrichment {
  deltaGDaggerKjMol: number;
  barrierSource: 'Barrier-GNN';
  halfLifeSeconds: number | null;
  halfLifeLabel: string;
  kineticsSummary: string;
  productSmiles: string;
}

const BARRIER_GNN_AD_ELEMENTS = new Set([1, 6, 7, 8, 9, 15, 16, 17, 35, 53]);

export async function enrichRuleProductBarrier(
  productGraphs: ChemGraph[],
  tempK = 298.15,
  deltaGKjMol: number | null = null,
  reactionClass?: string | null
): Promise<RuleBarrierEnrichment | null> {
  if (!productGraphs || productGraphs.length === 0) return null;
  // 纯无断键路易斯配位与酸碱质子转移不在有机共价断键 Barrier-GNN 适用域内，保留物理扩散/BEP 能垒
  if (reactionClass === 'lewis_adduct' || reactionClass === 'proton_transfer' || reactionClass === 'acid_base') {
    return null;
  }
  const sorted = [...productGraphs].sort((a, b) => {
    const aOrg = a.atoms.some((x) => x.atomic_num === 6) ? 1 : 0;
    const bOrg = b.atoms.some((x) => x.atomic_num === 6) ? 1 : 0;
    if (aOrg !== bOrg) return bOrg - aOrg;
    return b.atoms.length - a.atoms.length;
  });
  const pick = sorted[0];
  // 适用域（AD）门控：含金属/类金属元素（如 Al/B/Fe/Mn/Cu 等）的有机金属/无机产物直接跳过有机小分子 Barrier-GNN
  if (!pick.atoms.some((x) => x.atomic_num === 6) || !pick.atoms.every((x) => BARRIER_GNN_AD_ELEMENTS.has(x.atomic_num))) {
    return null;
  }
  let smiles = '';
  try {
    smiles = (await graphToSmilesWorker(pick)).trim();
  } catch {
    return null;
  }
  if (!smiles) return null;
  try {
    const pred = await predictBarrierOffline(smiles);
    const barrier = Number(pred.barrierKjMol);
    if (!Number.isFinite(barrier) || barrier <= 0 || barrier > 2000) return null;
    const dg = deltaGKjMol !== null && Number.isFinite(deltaGKjMol) ? deltaGKjMol : -50;
    const kin = buildKineticFromBarrier('rule_product', dg, barrier, tempK);
    return {
      deltaGDaggerKjMol: Math.round(barrier * 10) / 10,
      barrierSource: 'Barrier-GNN',
      halfLifeSeconds: kin.halfLifeSeconds ?? null,
      halfLifeLabel: kin.halfLifeLabel,
      kineticsSummary: `Barrier-GNN 估算 ΔG‡ ≈ ${Math.round(barrier * 10) / 10} kJ/mol（产物 ${computeSummary(pick).formula}；半衰期 ${kin.halfLifeLabel}，T=${tempK} K）`,
      productSmiles: smiles,
    };
  } catch {
    return null;
  }
}
