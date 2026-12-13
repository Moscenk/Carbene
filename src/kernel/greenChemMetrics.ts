import { computeSummary } from './localKernel';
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
  overallYieldPct: number;
  atomEconomyPct: number;
  rmePct: number;
  pmi: number;
  eFactor: number;
  grade: 'A+' | 'A' | 'B' | 'C';
  steps: StepGreenMetrics[];
  summaryNote: string;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * 实时全路线绿色化学与工艺评估仪：
 * 计算总收率 (Overall Yield)、原子经济性 (AE)、反应质量效率 (RME)、过程质量强度 (PMI) 与 E-因子。
 */
export function evaluateRouteGreenMetrics(doc: CanvasDocument): RouteGreenMetrics | null {
  if (doc.edges.length === 0) return null;

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const mwMap = new Map<string, number>();
  for (const n of doc.nodes) {
    mwMap.set(n.id, Math.max(1, computeSummary(n.graph).mol_weight));
  }

  const producedIds = new Set(doc.edges.flatMap((e) => e.products.map((p) => p.node_id)));
  const consumedIds = new Set(doc.edges.flatMap((e) => e.reactants.map((r) => r.node_id)));

  const steps: StepGreenMetrics[] = [];
  let overallYield = 1.0;

  let totalExternalInputMass = 0;
  let totalFinalProductMass = 0;
  let totalExternalStoichMw = 0;
  let totalFinalStoichMw = 0;

  doc.edges.forEach((edge, idx) => {
    const rStoichMw = edge.reactants.reduce(
      (s, r) => s + (mwMap.get(r.node_id) ?? 100) * Math.max(0.01, r.coeff),
      0
    );
    const mainProd = edge.products[0];
    const pStoichMw = mainProd
      ? (mwMap.get(mainProd.node_id) ?? 100) * Math.max(0.01, mainProd.coeff)
      : 0;
    const ae = rStoichMw > 0 ? Math.min(100, (pStoichMw / rStoichMw) * 100) : 0;

    const rMass = edge.reactants.reduce((s, r) => s + (r.mass_g ?? 0), 0);
    const pMass = mainProd?.mass_g ?? 0;
    const rme = rMass > 0 ? Math.min(100, (pMass / rMass) * 100) : 0;
    const pmi = pMass > 0 ? rMass / pMass : 0;
    const eFactor = Math.max(0, pmi - 1);

    overallYield *= Math.max(0, Math.min(100, edge.yield_percent)) / 100;

    for (const r of edge.reactants) {
      if (!producedIds.has(r.node_id)) {
        totalExternalInputMass += r.mass_g ?? 0;
        totalExternalStoichMw += (mwMap.get(r.node_id) ?? 100) * Math.max(0.01, r.coeff);
      }
    }
    for (const p of edge.products) {
      if (!consumedIds.has(p.node_id) && p.node_id === mainProd?.node_id) {
        totalFinalProductMass += p.mass_g ?? 0;
        totalFinalStoichMw += (mwMap.get(p.node_id) ?? 100) * Math.max(0.01, p.coeff);
      }
    }

    steps.push({
      edgeId: edge.id,
      stepIndex: idx + 1,
      atomEconomyPct: round1(ae),
      rmePct: round1(rme),
      pmi: round2(pmi),
      eFactor: round2(eFactor),
      yieldPct: edge.yield_percent,
    });
  });

  if (totalFinalProductMass <= 0) {
    const lastMain = doc.edges[doc.edges.length - 1]?.products[0];
    totalFinalProductMass = lastMain?.mass_g ?? 0;
    totalFinalStoichMw = lastMain
      ? (mwMap.get(lastMain.node_id) ?? 100) * Math.max(0.01, lastMain.coeff)
      : 0;
  }

  const routeAe =
    totalExternalStoichMw > 0
      ? Math.min(100, (totalFinalStoichMw / totalExternalStoichMw) * 100)
      : steps[0]?.atomEconomyPct ?? 0;
  const routeRme =
    totalExternalInputMass > 0
      ? Math.min(100, (totalFinalProductMass / totalExternalInputMass) * 100)
      : steps[0]?.rmePct ?? 0;
  const routePmi =
    totalFinalProductMass > 0 ? totalExternalInputMass / totalFinalProductMass : steps[0]?.pmi ?? 1;
  const routeEFactor = Math.max(0, routePmi - 1);
  const overallYieldPct = round1(overallYield * 100);

  let grade: 'A+' | 'A' | 'B' | 'C' = 'C';
  if (routeAe >= 80 && routeRme >= 65 && routeEFactor <= 1.2) grade = 'A+';
  else if (routeAe >= 65 && routeRme >= 45 && routeEFactor <= 3.0) grade = 'A';
  else if (routeAe >= 45 && routeRme >= 25) grade = 'B';

  const summaryNote =
    grade === 'A+'
      ? '高原子经济性与低废料排放，接近理想绿色工艺'
      : grade === 'A'
        ? '绿色指标优良，收率与质量效率均衡'
        : grade === 'B'
          ? '存在一定副产物或过量投料，可优化当量或改用催化体系'
          : 'E-因子偏高或收率损失较大，建议排查过量试剂与副产物回收';

  void nodeMap;
  return {
    stepCount: doc.edges.length,
    overallYieldPct,
    atomEconomyPct: round1(routeAe),
    rmePct: round1(routeRme),
    pmi: round2(routePmi),
    eFactor: round2(routeEFactor),
    grade,
    steps,
    summaryNote,
  };
}
