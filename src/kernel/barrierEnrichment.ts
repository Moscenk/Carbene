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

export async function enrichRuleProductBarrier(
  productGraphs: ChemGraph[],
  tempK = 298.15,
  deltaGKjMol: number | null = null
): Promise<RuleBarrierEnrichment | null> {
  if (!productGraphs || productGraphs.length === 0) return null;
  const sorted = [...productGraphs].sort((a, b) => {
    const aOrg = a.atoms.some((x) => x.atomic_num === 6) ? 1 : 0;
    const bOrg = b.atoms.some((x) => x.atomic_num === 6) ? 1 : 0;
    if (aOrg !== bOrg) return bOrg - aOrg;
    return b.atoms.length - a.atoms.length;
  });
  const pick = sorted[0];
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
