/**
 * Thin TS bridge over pure-Rust `crates/chem-core/src/stoich.rs`
 * plus Markdown / CSV / Printable HTML formatters.
 */
import { buildRouteWeighingPlanWasmSync } from './chemCoreWasm';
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
  targetValue: number;
  overrides?: Record<string, WeighingOverride>;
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

export function guessDensityGMl(_title: string, _formula: string): number | null {
  return null;
}

export function buildRouteWeighingPlan(
  doc: CanvasDocument,
  options: WeighingPlanOptions
): RouteWeighingPlan {
  const res = buildRouteWeighingPlanWasmSync(doc, options) as RouteWeighingPlan | null;
  if (!res) {
    return {
      scaleMode: options.scaleMode,
      targetValue: options.targetValue,
      overallYieldPct: 100,
      atomEconomyPct: 100,
      steps: [],
    };
  }
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  for (const st of res.steps) {
    for (const row of [...st.reactants, ...st.products]) {
      const node = nodeMap.get(row.nodeId);
      if (node) row.formula = formatDisplayFormulaSubscript(node.graph);
    }
  }
  return res;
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
