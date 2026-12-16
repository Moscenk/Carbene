/**
 * 实战称量配料工作台（Stoichiometry Prep & Weighing Sheet）
 * 根据画布反应路线与目标投料量（目标产物克数或起始限量 mmol），结合物质密度/纯度/溶液浓度，
 * 自动推演每一步的限量试剂、各投料质量 (mg/g)、体积 (mL)、当量 (equiv) 与预期产率，支持导出投料单。
 */

import { evaluateRouteGreenMetrics } from './greenChemMetrics';
import { computeSummary } from './localKernel';
import { formatDisplayFormulaSubscript } from './physicalStateEngine';
import type { CanvasDocument } from './types';

export interface WeighingOverride {
  purityPct?: number;
  densityGMl?: number;
  molarityM?: number;
  equiv?: number;
}

export interface WeighingPlanOptions {
  scaleMode: 'product_mass_g' | 'limiting_mmol';
  targetValue: number; // grams of final product OR mmol of first step limiting reagent
  overrides?: Record<string, WeighingOverride>; // key: `${edgeId}:${nodeId}`
}

export interface WeighingRow {
  key: string;
  nodeId: string;
  role: 'reactant' | 'product';
  title: string;
  formula: string;
  mw: number;
  coeff: number;
  equiv: number;
  isLimiting: boolean;
  mmol: number;
  purityPct: number;
  densityGMl: number | null;
  molarityM: number | null;
  pureMassG: number;
  grossMassG: number;
  grossMassMg: number;
  volumeMl: number | null;
}

export interface WeighingStepPlan {
  stepNumber: number;
  edgeId: string;
  conditions: string;
  yieldPct: number;
  limitingNodeId: string;
  limitingMmol: number;
  reactants: WeighingRow[];
  products: WeighingRow[];
}

export interface RouteWeighingPlan {
  scaleMode: 'product_mass_g' | 'limiting_mmol';
  targetValue: number;
  overallYieldPct: number;
  atomEconomyPct: number;
  steps: WeighingStepPlan[];
}

const KNOWN_LIQUID_DENSITIES: Array<{ pattern: RegExp; density: number }> = [
  { pattern: /^水$|^H2O$|^H₂O$/i, density: 1.0 },
  { pattern: /乙醇|ethanol|EtOH/i, density: 0.789 },
  { pattern: /甲醇|methanol|MeOH/i, density: 0.792 },
  { pattern: /四氢呋喃|THF/i, density: 0.889 },
  { pattern: /二氯甲烷|DCM|CH2Cl2/i, density: 1.325 },
  { pattern: /氯仿|CHCl3/i, density: 1.489 },
  { pattern: /甲苯|toluene/i, density: 0.867 },
  { pattern: /苯(?!甲|磺|乙)|benzene/i, density: 0.876 },
  { pattern: /浓硫酸|硫酸|H2SO4|H₂SO₄/i, density: 1.84 },
  { pattern: /浓硝酸|硝酸|HNO3/i, density: 1.41 },
  { pattern: /乙酸乙酯|EtOAc/i, density: 0.902 },
  { pattern: /乙酸|醋酸|AcOH|CH3COOH/i, density: 1.049 },
  { pattern: /三乙胺|Et3N|TEA/i, density: 0.726 },
  { pattern: /DMF|二甲基甲酰胺/i, density: 0.944 },
  { pattern: /DMSO|二甲基亚砜/i, density: 1.10 },
  { pattern: /丙酮|acetone/i, density: 0.784 },
  { pattern: /液溴|溴素|Br2/i, density: 3.12 },
  { pattern: /吡啶|pyridine/i, density: 0.982 },
  { pattern: /乙腈|MeCN|acetonitrile/i, density: 0.786 },
  { pattern: /正己烷|hexane/i, density: 0.659 },
  { pattern: /苯胺|aniline/i, density: 1.022 },
  { pattern: /1-溴丁烷|溴丁烷/i, density: 1.276 },
];

export function guessDensityGMl(title: string, formula: string): number | null {
  for (const item of KNOWN_LIQUID_DENSITIES) {
    if (item.pattern.test(title) || item.pattern.test(formula)) {
      return item.density;
    }
  }
  return null;
}

export function buildRouteWeighingPlan(
  doc: CanvasDocument,
  options: WeighingPlanOptions
): RouteWeighingPlan {
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const overrides = options.overrides ?? {};
  const green = evaluateRouteGreenMetrics(doc);
  const overallYieldPct = green?.overallYieldPct ?? 100;
  const atomEconomyPct = green?.atomEconomyPct ?? 100;

  if (doc.edges.length === 0) {
    return {
      scaleMode: options.scaleMode,
      targetValue: options.targetValue,
      overallYieldPct,
      atomEconomyPct,
      steps: [],
    };
  }

  // Forward pass computes base limiting mmol for step 1; if scaling by final product_mass_g, scale back linearly.
  const targetVal = Math.max(1e-4, Number.isFinite(options.targetValue) ? options.targetValue : 10);

  let step1LimitingMmol = targetVal;
  if (options.scaleMode === 'product_mass_g') {
    const lastEdge = doc.edges[doc.edges.length - 1];
    const mainProdEntry = lastEdge.products[0];
    const prodNode = mainProdEntry ? nodeMap.get(mainProdEntry.node_id) : null;
    const prodMw = prodNode ? Math.max(1, computeSummary(prodNode.graph).exact_mass) : 100;
    const targetProdMmol = (targetVal * 1000) / prodMw;
    // Propagate backwards through reaction yields & product/reactant coeff ratios
    let neededProdMmol = targetProdMmol;
    for (let i = doc.edges.length - 1; i >= 0; i--) {
      const e = doc.edges[i];
      const y = Math.max(0.05, (e.yield_percent ?? 85) / 100);
      const limReactant = e.reactants.find((r) => r.is_limiting) ?? e.reactants[0];
      const rCoeff = Math.max(1e-3, limReactant?.coeff ?? 1);
      const pCoeff = Math.max(1e-3, e.products[0]?.coeff ?? 1);
      neededProdMmol = (neededProdMmol / y) * (rCoeff / pCoeff);
    }
    step1LimitingMmol = neededProdMmol;
  }

  const steps: WeighingStepPlan[] = [];
  let carriedMmolByNode = new Map<string, number>();

  doc.edges.forEach((edge, idx) => {
    const yieldPct = Math.max(1, Math.min(100, edge.yield_percent ?? 85));
    const limEntry = edge.reactants.find((r) => r.is_limiting) ?? edge.reactants[0];
    const limNodeId = limEntry?.node_id ?? '';
    const limCoeff = Math.max(1e-3, limEntry?.coeff ?? 1);

    let limMmol = idx === 0 ? step1LimitingMmol : carriedMmolByNode.get(limNodeId) ?? step1LimitingMmol;
    if (limMmol <= 0) limMmol = step1LimitingMmol;

    const buildRow = (
      entry: { node_id: string; coeff: number; equiv?: number; is_limiting?: boolean },
      role: 'reactant' | 'product'
    ): WeighingRow => {
      const node = nodeMap.get(entry.node_id);
      const sum = node ? computeSummary(node.graph) : null;
      const mw = Math.max(1, sum?.exact_mass ?? 100);
      const formula = node ? formatDisplayFormulaSubscript(node.graph) : '—';
      const title = node?.title ?? entry.node_id;
      const key = `${edge.id}:${entry.node_id}`;
      const ov = overrides[key] ?? {};
      const coeff = Math.max(1e-3, entry.coeff || 1);
      const isLimiting = role === 'reactant' && entry.node_id === limNodeId;
      const defaultEquiv = entry.equiv ?? coeff / limCoeff;
      const equiv = role === 'reactant' ? Math.max(0.01, ov.equiv ?? defaultEquiv) : coeff / limCoeff;

      const mmol =
        role === 'reactant'
          ? (isLimiting ? limMmol : limMmol * equiv)
          : limMmol * (coeff / limCoeff) * (yieldPct / 100);

      const purityPct = Math.max(1, Math.min(100, ov.purityPct ?? 100));
      const pureMassG = (mmol * mw) / 1000;
      const grossMassG = pureMassG / (purityPct / 100);
      const grossMassMg = grossMassG * 1000;
      const densityGMl = ov.densityGMl ?? guessDensityGMl(title, sum?.formula ?? '');
      const molarityM = ov.molarityM && ov.molarityM > 0 ? ov.molarityM : null;

      let volumeMl: number | null = null;
      if (molarityM) {
        volumeMl = mmol / molarityM;
      } else if (densityGMl && densityGMl > 0) {
        volumeMl = grossMassG / densityGMl;
      }

      return {
        key,
        nodeId: entry.node_id,
        role,
        title,
        formula,
        mw: Math.round(mw * 100) / 100,
        coeff,
        equiv: Math.round(equiv * 1000) / 1000,
        isLimiting,
        mmol: Math.round(mmol * 1000) / 1000,
        purityPct,
        densityGMl,
        molarityM,
        pureMassG: Math.round(pureMassG * 10000) / 10000,
        grossMassG: Math.round(grossMassG * 10000) / 10000,
        grossMassMg: Math.round(grossMassMg * 10) / 10,
        volumeMl: volumeMl !== null ? Math.round(volumeMl * 1000) / 1000 : null,
      };
    };

    const reactants = edge.reactants.map((r) => buildRow(r, 'reactant'));
    const products = edge.products.map((p) => buildRow(p, 'product'));

    const nextCarried = new Map<string, number>();
    for (const p of products) {
      nextCarried.set(p.nodeId, p.mmol);
    }
    carriedMmolByNode = nextCarried;

    steps.push({
      stepNumber: idx + 1,
      edgeId: edge.id,
      conditions: edge.reagents_text || '常规条件',
      yieldPct,
      limitingNodeId: limNodeId,
      limitingMmol: Math.round(limMmol * 1000) / 1000,
      reactants,
      products,
    });
  });

  return {
    scaleMode: options.scaleMode,
    targetValue: targetVal,
    overallYieldPct,
    atomEconomyPct,
    steps,
  };
}

export function exportWeighingPlanMarkdown(plan: RouteWeighingPlan): string {
  const lines: string[] = [
    `# Carbene 实验投料与称量计划单`,
    ``,
    `- 基准规模：${plan.scaleMode === 'product_mass_g' ? `目标终产物 ${plan.targetValue} g` : `起始限量试剂 ${plan.targetValue} mmol`}`,
    `- 全路线总收率：${plan.overallYieldPct}% · 原子经济性：${plan.atomEconomyPct}%`,
    ``,
  ];
  for (const st of plan.steps) {
    lines.push(`## 步骤 ${st.stepNumber}（${st.conditions} · 预估收率 ${st.yieldPct}%）`);
    lines.push(``);
    lines.push(`| 角色 | 物质 | 分子式 | MW | 当量 | 物质的量 (mmol) | 纯度 (%) | 称量质量 (g / mg) | 体积 (mL) |`);
    lines.push(`| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |`);
    for (const r of [...st.reactants, ...st.products]) {
      const roleTag = r.role === 'reactant' ? (r.isLimiting ? '底物(限量)' : '试剂') : '产物';
      const volStr = r.volumeMl !== null ? r.volumeMl.toFixed(2) : '—';
      lines.push(
        `| ${roleTag} | ${r.title} | ${r.formula} | ${r.mw.toFixed(2)} | ${r.equiv.toFixed(2)} | ${r.mmol.toFixed(2)} | ${r.purityPct}% | ${r.grossMassG.toFixed(3)} g (${r.grossMassMg.toFixed(1)} mg) | ${volStr} |`
      );
    }
    lines.push(``);
  }
  return lines.join('\n');
}

export function exportWeighingPlanCsv(plan: RouteWeighingPlan): string {
  const rows = [
    'step,role,limiting,title,formula,mw,coeff,equiv,mmol,purity_pct,gross_mass_g,gross_mass_mg,volume_ml,conditions,yield_pct',
  ];
  for (const st of plan.steps) {
    for (const r of [...st.reactants, ...st.products]) {
      rows.push(
        [
          st.stepNumber,
          r.role,
          r.isLimiting ? 'yes' : 'no',
          `"${r.title.replace(/"/g, '""')}"`,
          `"${r.formula}"`,
          r.mw,
          r.coeff,
          r.equiv,
          r.mmol,
          r.purityPct,
          r.grossMassG,
          r.grossMassMg,
          r.volumeMl ?? '',
          `"${st.conditions.replace(/"/g, '""')}"`,
          st.yieldPct,
        ].join(',')
      );
    }
  }
  return rows.join('\n');
}

export function exportWeighingPlanPrintableHtml(plan: RouteWeighingPlan): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sections = plan.steps
    .map((st) => {
      const trs = [...st.reactants, ...st.products]
        .map(
          (r) => `<tr>
            <td>${r.role === 'reactant' ? (r.isLimiting ? '<b>限量底物</b>' : '反应物/试剂') : '<b>预期产物</b>'}</td>
            <td>${esc(r.title)}</td>
            <td>${esc(r.formula)}</td>
            <td>${r.mw.toFixed(2)}</td>
            <td>${r.equiv.toFixed(2)}</td>
            <td>${r.mmol.toFixed(2)}</td>
            <td>${r.purityPct}%</td>
            <td><b>${r.grossMassG.toFixed(3)} g</b> (${r.grossMassMg.toFixed(1)} mg)</td>
            <td>${r.volumeMl !== null ? `${r.volumeMl.toFixed(2)} mL` : '—'}</td>
          </tr>`
        )
        .join('\n');
      return `<section>
        <h2>步骤 ${st.stepNumber}：${esc(st.conditions)}（收率 ${st.yieldPct}%）</h2>
        <table>
          <thead><tr><th>角色</th><th>物质</th><th>分子式</th><th>MW</th><th>当量</th><th>mmol</th><th>纯度</th><th>称量质量</th><th>体积</th></tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </section>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Carbene 实验投料称量单</title>
<style>
  body { font-family: system-ui, sans-serif; color: #111827; padding: 24px; max-width: 960px; margin: 0 auto; }
  h1 { font-size: 20px; margin-bottom: 4px; }
  .meta { color: #4b5563; font-size: 13px; margin-bottom: 18px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px; }
  th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; }
  th { background: #f3f4f6; }
</style>
</head>
<body>
  <h1>Carbene 实验投料与称量单</h1>
  <div class="meta">总收率 ${plan.overallYieldPct}% · 原子经济性 ${plan.atomEconomyPct}% · 生成时间 ${new Date().toLocaleString()}</div>
  ${sections}
</body>
</html>`;
}
