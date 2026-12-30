import { evaluateRouteGreenMetrics } from '../kernel/greenChemMetrics';
import { computeSummary } from '../kernel/localKernel';
import { exportPublicationSchemeSvg } from '../kernel/publicationExport';
import { checkReagentCompatibility } from '../kernel/reagentSafety';
import { getAllSubstances, type SubstanceEntry } from '../data/substanceEncyclopedia';
import type { CanvasDocument, CanvasNode } from '../kernel/types';

export interface ElnStoichRow {
  stepIndex: number;
  role: '限量原料' | '共反应物' | '产物' | '副产物';
  title: string;
  formula: string;
  mw: number;
  coeff: number;
  equiv: number;
  molesMmol: number;
  massG: number | null;
  densityGPerMl: number | null;
  volumeLabel: string;
  yieldPercent: number;
  ghsHazards: string[];
  safetyTips: string;
}

export interface ElnStepSummary {
  stepNumber: number;
  reagentsText: string;
  yieldPercent: number;
  rows: ElnStoichRow[];
  conflicts: Array<{ severity: 'error' | 'warning'; title: string; detail: string; suggestion: string }>;
}

export interface ElnSheetData {
  docTitle: string;
  generatedAt: string;
  steps: ElnStepSummary[];
  greenMetrics: ReturnType<typeof evaluateRouteGreenMetrics>;
  uniqueSafetyCards: Array<{
    title: string;
    formula: string;
    cas: string;
    ghsHazards: string[];
    safetyTips: string;
  }>;
}

const FALLBACK_LIQUID_DENSITY_G_ML: Record<string, number> = {
  CHCl3: 1.489,
  CH2Cl2: 1.326,
  C4H8O: 0.889,
  C2H6OS: 1.1,
  C3H7NO: 0.944,
  CH4O: 0.792,
  C2H6O: 0.789,
  C3H6O: 0.784,
  C4H8O2: 0.902,
  C2H3N: 0.786,
  C6H6: 0.876,
  C7H8: 0.867,
  H2O: 0.998,
  Br2: 3.119,
  C4H9Br: 1.276,
  C4H10O: 0.713,
  C6H14: 0.659,
  C6H12: 0.779,
  C6H10: 0.811,
};

function parseDensityNumeric(rawDensity?: string): number | null {
  if (!rawDensity) return null;
  const m = rawDensity.match(/([0-9]+(?:\.[0-9]+)?)\s*g\/(?:mL|cm3|cm³)/i);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function normalizeTextForMatch(s: string): string {
  return s
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (ch) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(ch)))
    .replace(/\s+/g, '')
    .toLowerCase();
}

function lookupSubstanceInfo(node: CanvasNode, formula: string): {
  entry: SubstanceEntry | null;
  densityGPerMl: number | null;
  ghsHazards: string[];
  safetyTips: string;
  cas: string;
} {
  const all = getAllSubstances();
  const normFormula = normalizeTextForMatch(formula);
  const normTitle = normalizeTextForMatch(node.title);

  const hit =
    all.find((s) => {
      const nZh = normalizeTextForMatch(s.nameZh);
      const nEn = normalizeTextForMatch(s.nameEn);
      return (
        (nZh && (normTitle === nZh || normTitle.includes(nZh))) ||
        (nEn && normTitle.includes(nEn)) ||
        s.aliases.some((al) => {
          const nal = normalizeTextForMatch(al);
          return nal.length >= 2 && normTitle.includes(nal);
        })
      );
    }) ||
    all.find((s) => normalizeTextForMatch(s.formula) === normFormula) ||
    null;

  const densityGPerMl =
    parseDensityNumeric(hit?.density) ?? FALLBACK_LIQUID_DENSITY_G_ML[formula] ?? null;

  return {
    entry: hit,
    densityGPerMl,
    ghsHazards: hit?.ghsHazards ?? [],
    safetyTips: hit?.safetyTips ?? '',
    cas: hit?.cas ?? '—',
  };
}

function formatVolumeFromMass(massG: number | null, density: number | null): string {
  if (massG === null || massG <= 0 || density === null || density <= 0) return '—';
  const ml = massG / density;
  if (ml >= 1) return `${ml.toFixed(2)} mL`;
  return `${(ml * 1000).toFixed(0)} μL`;
}

export function computeElnSheetData(doc: CanvasDocument): ElnSheetData {
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const greenMetrics = evaluateRouteGreenMetrics(doc);
  const safetySeen = new Set<string>();
  const uniqueSafetyCards: ElnSheetData['uniqueSafetyCards'] = [];

  const registerSafety = (node: CanvasNode, formula: string) => {
    const info = lookupSubstanceInfo(node, formula);
    const key = `${node.title}|${formula}`;
    if (!safetySeen.has(key) && (info.ghsHazards.length > 0 || info.safetyTips || info.cas !== '—')) {
      safetySeen.add(key);
      uniqueSafetyCards.push({
        title: node.title,
        formula,
        cas: info.cas,
        ghsHazards: info.ghsHazards,
        safetyTips: info.safetyTips || '按标准通风橱与个人防护规范操作。',
      });
    }
    return info;
  };

  const steps: ElnStepSummary[] = doc.edges.map((edge, idx) => {
    const rows: ElnStoichRow[] = [];

    for (const r of edge.reactants) {
      const node = nodeMap.get(r.node_id);
      if (!node) continue;
      const sum = computeSummary(node.graph);
      const info = registerSafety(node, sum.formula);
      const massG = r.mass_g ?? (r.moles_mmol > 0 ? (r.moles_mmol / 1000) * sum.mol_weight : null);
      rows.push({
        stepIndex: idx + 1,
        role: r.is_limiting ? '限量原料' : '共反应物',
        title: node.title,
        formula: sum.formula || '—',
        mw: Number(sum.mol_weight.toFixed(2)),
        coeff: r.coeff,
        equiv: r.equiv,
        molesMmol: Number(r.moles_mmol.toFixed(2)),
        massG: massG !== null ? Number(massG.toFixed(3)) : null,
        densityGPerMl: info.densityGPerMl,
        volumeLabel: formatVolumeFromMass(massG, info.densityGPerMl),
        yieldPercent: edge.yield_percent,
        ghsHazards: info.ghsHazards,
        safetyTips: info.safetyTips,
      });
    }

    edge.products.forEach((p, pIdx) => {
      const node = nodeMap.get(p.node_id);
      if (!node) return;
      const sum = computeSummary(node.graph);
      const info = registerSafety(node, sum.formula);
      const massG = p.mass_g ?? (p.moles_mmol > 0 ? (p.moles_mmol / 1000) * sum.mol_weight : null);
      rows.push({
        stepIndex: idx + 1,
        role: pIdx === 0 ? '产物' : '副产物',
        title: node.title,
        formula: sum.formula || '—',
        mw: Number(sum.mol_weight.toFixed(2)),
        coeff: p.coeff,
        equiv: p.equiv,
        molesMmol: Number(p.moles_mmol.toFixed(2)),
        massG: massG !== null ? Number(massG.toFixed(3)) : null,
        densityGPerMl: info.densityGPerMl,
        volumeLabel: formatVolumeFromMass(massG, info.densityGPerMl),
        yieldPercent: edge.yield_percent,
        ghsHazards: info.ghsHazards,
        safetyTips: info.safetyTips,
      });
    });

    const conflicts = checkReagentCompatibility(
      `${edge.reagents_text}, ${edge.reactants.map((r) => nodeMap.get(r.node_id)?.title ?? '').join(', ')}`
    );

    return {
      stepNumber: idx + 1,
      reagentsText: edge.reagents_text || '未标注条件',
      yieldPercent: edge.yield_percent,
      rows,
      conflicts,
    };
  });

  const now = new Date();
  const generatedAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  return {
    docTitle: doc.title || '未命名化学实验',
    generatedAt,
    steps,
    greenMetrics,
    uniqueSafetyCards,
  };
}

export function generateElnMarkdown(doc: CanvasDocument): string {
  const data = computeElnSheetData(doc);
  const lines: string[] = [
    `# 🧪 ELN 实验记录单：${data.docTitle}`,
    '',
    `- **生成时间**：${data.generatedAt} · **工具**：Carbene 桌面化学工作台`,
    `- **实验编号 / 批号**：\`EXP-${Date.now().toString().slice(-6)}\`  ·  **实验现象记录**：________________`,
    '',
  ];

  if (data.greenMetrics) {
    const gm = data.greenMetrics;
    lines.push(
      `> **路线绿色化学与收率总评**：评级 **${gm.grade}** · 总收率 **${gm.overallYieldPct}%** · 原子经济性 AE **${gm.atomEconomyPct}%** · RME **${gm.rmePct}%** · PMI **${gm.pmi}** · E-Factor **${gm.eFactor}**`,
      ''
    );
  }

  for (const step of data.steps) {
    lines.push(`## Step ${step.stepNumber}（条件：${step.reagentsText} · 预估收率 ${step.yieldPercent}%）`, '');
    lines.push('| 角色 | 物质名称 | 分子式 | MW (g/mol) | 系数 | 当量 | 摩尔数 (mmol) | 质量 (g) | 密度 (g/mL) | 液体体积 | GHS 风险 |');
    lines.push('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|');
    for (const r of step.rows) {
      lines.push(
        `| ${r.role} | ${r.title} | ${r.formula} | ${r.mw.toFixed(2)} | ${r.coeff} | ${r.equiv.toFixed(2)} | ${r.molesMmol.toFixed(2)} | ${r.massG !== null ? r.massG.toFixed(3) : '—'} | ${r.densityGPerMl !== null ? r.densityGPerMl.toFixed(3) : '—'} | ${r.volumeLabel} | ${r.ghsHazards.join(' / ') || '—'} |`
      );
    }
    lines.push('');
    if (step.conflicts.length > 0) {
      lines.push('**⚠️ 同锅安全警示：**');
      for (const c of step.conflicts) {
        lines.push(`- **${c.title}**：${c.detail}（建议：${c.suggestion}）`);
      }
      lines.push('');
    }
  }

  if (data.uniqueSafetyCards.length > 0) {
    lines.push('## 试剂 GHS 安全与储存卡', '');
    for (const card of data.uniqueSafetyCards) {
      lines.push(
        `- **${card.title}**（${card.formula}，CAS \`${card.cas}\`）${card.ghsHazards.length > 0 ? ` [${card.ghsHazards.join('、')}]` : ''}：${card.safetyTips}`
      );
    }
    lines.push('');
  }

  lines.push('## 实验步骤与后处理实测记录', '');
  lines.push('- 实际称量与投料时间：');
  lines.push('- TLC / HPLC 监控与反应终点：');
  lines.push('- 实际分离质量 / 实测产率：______ g（______ %）', '');

  return lines.join('\n');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function generateElnPrintableHtml(doc: CanvasDocument): string {
  const data = computeElnSheetData(doc);
  const schemeSvg = exportPublicationSchemeSvg(doc, 'acs');

  const stepsHtml = data.steps
    .map(
      (step) => `
      <section class="step-card">
        <h3>Step ${step.stepNumber} — 条件：${escapeHtml(step.reagentsText)} <span class="badge">收率 ${step.yieldPercent}%</span></h3>
        <table>
          <thead>
            <tr>
              <th>角色</th><th>物质名称</th><th>分子式</th><th>MW</th><th>系数</th><th>当量</th><th>摩尔数 (mmol)</th><th>质量 (g)</th><th>密度</th><th>体积</th><th>GHS</th>
            </tr>
          </thead>
          <tbody>
            ${step.rows
              .map(
                (r) => `
              <tr>
                <td>${escapeHtml(r.role)}</td>
                <td><strong>${escapeHtml(r.title)}</strong></td>
                <td class="mono">${escapeHtml(r.formula)}</td>
                <td class="num">${r.mw.toFixed(2)}</td>
                <td class="num">${r.coeff}</td>
                <td class="num">${r.equiv.toFixed(2)}</td>
                <td class="num">${r.molesMmol.toFixed(2)}</td>
                <td class="num"><strong>${r.massG !== null ? r.massG.toFixed(3) : '—'}</strong></td>
                <td class="num">${r.densityGPerMl !== null ? r.densityGPerMl.toFixed(3) : '—'}</td>
                <td class="num"><strong>${escapeHtml(r.volumeLabel)}</strong></td>
                <td>${escapeHtml(r.ghsHazards.join(', ') || '—')}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
        ${
          step.conflicts.length > 0
            ? `<div class="warn">${step.conflicts.map((c) => `<div><strong>⚠️ ${escapeHtml(c.title)}：</strong>${escapeHtml(c.detail)}</div>`).join('')}</div>`
            : ''
        }
      </section>`
    )
    .join('\n');

  const safetyHtml = data.uniqueSafetyCards
    .map(
      (c) => `<li><strong>${escapeHtml(c.title)}</strong> (${escapeHtml(c.formula)}, CAS ${escapeHtml(c.cas)}) ${
        c.ghsHazards.length > 0 ? `<span class="ghs">${escapeHtml(c.ghsHazards.join(' · '))}</span>` : ''
      }：${escapeHtml(c.safetyTips)}</li>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>ELN 实验记录单 — ${escapeHtml(data.docTitle)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", sans-serif; color: #1c1b18; max-width: 1020px; margin: 24px auto; padding: 0 20px; line-height: 1.5; }
    h1 { font-size: 20px; margin: 0 0 6px; border-bottom: 2px solid #275680; padding-bottom: 6px; }
    .meta { font-size: 12px; color: #5c574c; margin-bottom: 14px; display: flex; gap: 18px; flex-wrap: wrap; }
    .metrics { background: #eef6f1; border: 1px solid #b5dec4; padding: 8px 12px; border-radius: 6px; font-size: 12px; margin-bottom: 16px; }
    .scheme { border: 1px solid #d6d1c4; border-radius: 8px; padding: 10px; background: #ffffff; margin-bottom: 16px; text-align: center; overflow-x: auto; }
    .step-card { margin-bottom: 18px; }
    h3 { font-size: 14px; margin: 0 0 8px; color: #174978; }
    .badge { display: inline-block; padding: 1px 8px; border-radius: 999px; background: #e8eff6; color: #174978; font-size: 11px; margin-left: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #d6d1c4; padding: 5px 7px; text-align: left; }
    th { background: #f3efe6; font-weight: 600; }
    .num, .mono { font-family: ui-monospace, Consolas, monospace; }
    .num { text-align: right; }
    .warn { margin-top: 8px; padding: 8px 10px; border-radius: 6px; background: #fdecec; border: 1px solid #f5b5b5; color: #8c1b1b; font-size: 12px; }
    .ghs { display: inline-block; padding: 0 6px; border-radius: 4px; background: #fdf3dc; color: #8a4b00; font-size: 11px; font-weight: 600; }
    .notes-box { border: 1px dashed #bfb9aa; border-radius: 8px; padding: 12px; min-height: 70px; font-size: 12px; color: #5c574c; margin-top: 12px; }
    @media print { body { margin: 8mm; } .step-card { break-inside: avoid; } }
  </style>
</head>
<body>
  <h1>ELN 实验记录单：${escapeHtml(data.docTitle)}</h1>
  <div class="meta">
    <span>生成时间：${escapeHtml(data.generatedAt)}</span>
    <span>实验编号：__________________</span>
    <span>实验人：__________________</span>
    <span>实测产率：________ g (______ %)</span>
  </div>
  ${
    data.greenMetrics
      ? `<div class="metrics"><strong>绿色化学与总收率：</strong>评级 ${escapeHtml(data.greenMetrics.grade)} · 总收率 ${data.greenMetrics.overallYieldPct}% · AE ${data.greenMetrics.atomEconomyPct}% · RME ${data.greenMetrics.rmePct}% · PMI ${data.greenMetrics.pmi} · E-Factor ${data.greenMetrics.eFactor}</div>`
      : ''
  }
  <div class="scheme">${schemeSvg}</div>
  ${stepsHtml}
  ${safetyHtml ? `<h3>GHS 安全与操作注意事项</h3><ul style="font-size:12px;">${safetyHtml}</ul>` : ''}
  <div class="notes-box"><strong>实验现象、TLC/HPLC 监控与后处理记录：</strong></div>
</body>
</html>`;
}

export function generateElnStoichCsv(doc: CanvasDocument): string {
  const data = computeElnSheetData(doc);
  const escCsv = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = [
    '步骤',
    '角色',
    '物质名称',
    '分子式',
    'MW(g/mol)',
    '化学计量系数',
    '当量(equiv)',
    '摩尔数(mmol)',
    '质量(g)',
    '密度(g/mL)',
    '液体加样体积',
    '单步收率(%)',
    '条件/试剂',
    'GHS危害',
  ];
  const rows: string[] = [header.map(escCsv).join(',')];
  for (const step of data.steps) {
    for (const r of step.rows) {
      rows.push(
        [
          `Step ${step.stepNumber}`,
          r.role,
          r.title,
          r.formula,
          r.mw.toFixed(2),
          r.coeff,
          r.equiv.toFixed(2),
          r.molesMmol.toFixed(2),
          r.massG !== null ? r.massG.toFixed(3) : '',
          r.densityGPerMl !== null ? r.densityGPerMl.toFixed(3) : '',
          r.volumeLabel === '—' ? '' : r.volumeLabel,
          step.yieldPercent,
          step.reagentsText,
          r.ghsHazards.join('; '),
        ]
          .map(escCsv)
          .join(',')
      );
    }
  }
  return '\uFEFF' + rows.join('\n');
}
