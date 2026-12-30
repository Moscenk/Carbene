import { exportAcsSvgLocal } from '../kernel/dagAndExport';
import { evaluateRouteGreenMetrics } from '../kernel/greenChemMetrics';
import { computeSummary } from '../kernel/localKernel';
import { predictSpectroscopy } from '../kernel/spectroscopyEngine';
import type { CanvasDocument, CanvasNode } from '../kernel/types';

export type JournalStylePreset = 'acs' | 'rsc' | 'nature' | 'angewandte';

export interface PublicationLayoutOptions {
  /** 纯黑白出版模式（符合 ACS/Angewandte 单色印刷要求） */
  monochrome?: boolean;
  /** 是否显示反应箭头下方收率标注 */
  showYields?: boolean;
  /** 是否显示反应箭头上方条件/试剂标注 */
  showConditions?: boolean;
  /** 是否在分子下方显示分子式与 MW */
  showFormulas?: boolean;
  /** 是否显示顶部标题栏 */
  showTitle?: boolean;
  /** 键线与箭头线宽（默认 1.8） */
  bondStrokeWidth?: number;
}

const JOURNAL_THEMES: Record<
  JournalStylePreset,
  { name: string; font: string; accent: string; ink: string; bg: string; arrowWidth: number }
> = {
  acs: {
    name: 'ACS 1996 (JACS / Org. Lett.)',
    font: 'Helvetica, Arial, sans-serif',
    accent: '#111827',
    ink: '#111827',
    bg: '#ffffff',
    arrowWidth: 1.8,
  },
  rsc: {
    name: 'RSC (Chem. Sci. / Org. Biomol. Chem.)',
    font: 'Arial, Helvetica, sans-serif',
    accent: '#0f4c81',
    ink: '#111827',
    bg: '#ffffff',
    arrowWidth: 1.7,
  },
  nature: {
    name: 'Nature Chemistry',
    font: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    accent: '#1e293b',
    ink: '#0f172a',
    bg: '#ffffff',
    arrowWidth: 1.6,
  },
  angewandte: {
    name: 'Angewandte Chemie (Wiley-VCH)',
    font: 'Arial, Helvetica, sans-serif',
    accent: '#1d4ed8',
    ink: '#000000',
    bg: '#ffffff',
    arrowWidth: 1.85,
  },
};

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 期刊出版级全画布多步反应式矢量图导出（内嵌完整 CanvasDocument JSON 元数据）
 */
export function exportPublicationSchemeSvg(
  doc: CanvasDocument,
  preset: JournalStylePreset = 'acs',
  options?: PublicationLayoutOptions
): string {
  const baseTheme = JOURNAL_THEMES[preset];
  const monochrome = Boolean(options?.monochrome);
  const showYields = options?.showYields ?? true;
  const showConditions = options?.showConditions ?? true;
  const showFormulas = options?.showFormulas ?? true;
  const showTitle = options?.showTitle ?? true;
  const strokeW = options?.bondStrokeWidth ?? baseTheme.arrowWidth;
  const theme = {
    ...baseTheme,
    accent: monochrome ? '#000000' : baseTheme.accent,
    ink: monochrome ? '#000000' : baseTheme.ink,
    subInk: monochrome ? '#111111' : '#475569',
  };
  if (doc.nodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160"><rect width="100%" height="100%" fill="#ffffff"/></svg>`;
  }

  const CARD_W = 240;
  const CARD_H = 190;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of doc.nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + CARD_W);
    maxY = Math.max(maxY, n.y + CARD_H);
  }
  const pad = 48;
  const width = Math.max(520, Math.round(maxX - minX + pad * 2));
  const height = Math.max(260, Math.round(maxY - minY + pad * 2 + 24));
  const ox = minX - pad;
  const oy = minY - pad;

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const nodeIndex = new Map(doc.nodes.map((n, i) => [n.id, i + 1]));

  let edgesSvg = '';
  for (const edge of doc.edges) {
    const rNodes = edge.reactants
      .map((r) => ({ entry: r, node: nodeMap.get(r.node_id) }))
      .filter((x): x is { entry: (typeof edge.reactants)[number]; node: CanvasNode } => Boolean(x.node));
    const pNodes = edge.products
      .map((p) => ({ entry: p, node: nodeMap.get(p.node_id) }))
      .filter((x): x is { entry: (typeof edge.products)[number]; node: CanvasNode } => Boolean(x.node));
    if (rNodes.length === 0 || pNodes.length === 0) continue;

    const x1 = Math.max(...rNodes.map((x) => x.node.x - ox + CARD_W));
    const y1 = rNodes.reduce((s, x) => s + (x.node.y - oy + CARD_H / 2), 0) / rNodes.length;
    const x2 = Math.min(...pNodes.map((x) => x.node.x - ox));
    const y2 = pNodes.reduce((s, x) => s + (x.node.y - oy + CARD_H / 2), 0) / pNodes.length;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;

    if (edge.arrow_kind === 'retrosynthesis') {
      edgesSvg += `<line x1="${(x1 + 10).toFixed(1)}" y1="${(y1 - 3.5).toFixed(1)}" x2="${(x2 - 16).toFixed(1)}" y2="${(y2 - 3.5).toFixed(1)}" stroke="${theme.accent}" stroke-width="${strokeW.toFixed(2)}"/>`;
      edgesSvg += `<line x1="${(x1 + 10).toFixed(1)}" y1="${(y1 + 3.5).toFixed(1)}" x2="${(x2 - 16).toFixed(1)}" y2="${(y2 + 3.5).toFixed(1)}" stroke="${theme.accent}" stroke-width="${strokeW.toFixed(2)}"/>`;
      edgesSvg += `<path d="M ${(x2 - 20).toFixed(1)} ${(y2 - 8).toFixed(1)} L ${(x2 - 8).toFixed(1)} ${y2.toFixed(1)} L ${(x2 - 20).toFixed(1)} ${(y2 + 8).toFixed(1)}" fill="none" stroke="${theme.accent}" stroke-width="${(strokeW + 0.1).toFixed(2)}"/>`;
    } else {
      edgesSvg += `<line x1="${(x1 + 10).toFixed(1)}" y1="${y1.toFixed(1)}" x2="${(x2 - 12).toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${theme.accent}" stroke-width="${strokeW.toFixed(2)}" marker-end="url(#pub-arrow)"/>`;
    }

    const cond = edge.reagents_text || edge.step_label || '';
    if (showConditions && cond) {
      edgesSvg += `<text x="${mx.toFixed(1)}" y="${(my - 10).toFixed(1)}" text-anchor="middle" font-family="${theme.font}" font-size="11" font-weight="600" fill="${theme.ink}">${escXml(cond)}</text>`;
    }
    if (showYields) {
      edgesSvg += `<text x="${mx.toFixed(1)}" y="${(my + 16).toFixed(1)}" text-anchor="middle" font-family="${theme.font}" font-size="10.5" fill="${theme.subInk}">${edge.yield_percent}% yield</text>`;
    }

    // Stoich coefficients next to cards
    for (const { entry, node } of rNodes) {
      if (entry.coeff !== 1) {
        edgesSvg += `<text x="${(node.x - ox - 12).toFixed(1)}" y="${(node.y - oy + CARD_H / 2 + 4).toFixed(1)}" text-anchor="end" font-family="${theme.font}" font-size="14" font-weight="700" fill="${theme.accent}">${entry.coeff}</text>`;
      }
    }
    for (const { entry, node } of pNodes) {
      if (entry.coeff !== 1) {
        edgesSvg += `<text x="${(node.x - ox - 8).toFixed(1)}" y="${(node.y - oy + CARD_H / 2 + 4).toFixed(1)}" text-anchor="end" font-family="${theme.font}" font-size="14" font-weight="700" fill="${theme.accent}">${entry.coeff}</text>`;
      }
    }
  }

  let nodesSvg = '';
  for (const node of doc.nodes) {
    const nx = node.x - ox;
    const ny = node.y - oy;
    const sum = computeSummary(node.graph);
    const num = nodeIndex.get(node.id) ?? 1;
    let innerSvg = exportAcsSvgLocal(node.graph)
      .replace(/^<svg[^>]*>/, '')
      .replace(/<\/svg>$/, '')
      .replace(/<metadata[\s\S]*?<\/metadata>/, '')
      .replace(/<rect width="100%" height="100%" fill="#ffffff"\/>/, '');
    if (monochrome) {
      innerSvg = innerSvg
        .replace(/fill="(?!none|#ffffff|#fff)[^"]+"/gi, 'fill="#000000"')
        .replace(/stroke="(?!none|#ffffff|#fff)[^"]+"/gi, 'stroke="#000000"');
    }
    if (options?.bondStrokeWidth !== undefined) {
      innerSvg = innerSvg.replace(/stroke-width="[\d.]+"/g, `stroke-width="${strokeW.toFixed(2)}"`);
    }
    const vbMatch = exportAcsSvgLocal(node.graph).match(/viewBox="([^"]+)"/);
    const vb = vbMatch ? vbMatch[1] : '0 0 220 150';

    nodesSvg += `<g transform="translate(${nx.toFixed(1)}, ${ny.toFixed(1)})">`;
    nodesSvg += `<svg x="8" y="4" width="${CARD_W - 16}" height="${CARD_H - 42}" viewBox="${vb}" preserveAspectRatio="xMidYMid meet">${innerSvg}</svg>`;
    nodesSvg += `<text x="${(CARD_W / 2).toFixed(1)}" y="${(CARD_H - 22).toFixed(1)}" text-anchor="middle" font-family="${theme.font}" font-size="11.5" font-weight="700" fill="${theme.ink}">${num} · ${escXml(node.title)}</text>`;
    if (showFormulas) {
      nodesSvg += `<text x="${(CARD_W / 2).toFixed(1)}" y="${(CARD_H - 7).toFixed(1)}" text-anchor="middle" font-family="${theme.font}" font-size="10" fill="${theme.subInk}">${escXml(sum.formula)} (MW ${sum.mol_weight.toFixed(2)})</text>`;
    }
    nodesSvg += `</g>`;
  }

  const meta = escXml(JSON.stringify(doc));
  const titleSvg = showTitle
    ? `<text x="20" y="24" font-family="${theme.font}" font-size="12" font-weight="700" fill="${theme.accent}">${escXml(doc.title || 'Reaction Scheme')} (${escXml(theme.name)})</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <metadata id="carbene-scheme">${meta}</metadata>
  <defs>
    <marker id="pub-arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
      <polygon points="0 0, 10 4, 0 8" fill="${theme.accent}"/>
    </marker>
  </defs>
  <rect width="100%" height="100%" fill="${theme.bg}"/>
  ${titleSvg}
  ${edgesSvg}
  ${nodesSvg}
</svg>`;
}

/**
 * 一键生成期刊 SI 论文实验部分 (English JACS/Org. Lett. 规范) 或中文实验室操作规程 SOP
 */
export function generateExperimentalProcedure(
  doc: CanvasDocument,
  lang: 'en-si' | 'zh-sop' = 'en-si'
): string {
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const green = evaluateRouteGreenMetrics(doc);
  const lines: string[] = [];

  if (lang === 'en-si') {
    lines.push(`# Supporting Information — Experimental Procedures (${doc.title || 'Carbene Synthesis'})`);
    lines.push('');
    if (green) {
      lines.push(
        `> Route Summary: ${green.stepCount} step(s) | Overall Yield: ${green.overallYieldPct}% | Atom Economy: ${green.atomEconomyPct}% | RME: ${green.rmePct}% | PMI: ${green.pmi} | E-Factor: ${green.eFactor} (Grade ${green.grade})`
      );
      lines.push('');
    }
    if (doc.edges.length === 0) {
      lines.push('No reaction steps on canvas yet. Characterization data for active molecules:');
    }
    doc.edges.forEach((edge, idx) => {
      const rDesc = edge.reactants
        .map((r) => {
          const n = nodeMap.get(r.node_id);
          const mass = r.mass_g !== null ? `${r.mass_g.toFixed(2)} g` : '—';
          return `${n?.title || r.node_id} (${mass}, ${r.moles_mmol.toFixed(2)} mmol, ${r.equiv.toFixed(2)} equiv, coeff ${r.coeff})`;
        })
        .join(' and ');
      const mainP = edge.products[0];
      const pNode = mainP ? nodeMap.get(mainP.node_id) : null;
      const pSum = pNode ? computeSummary(pNode.graph) : null;
      const spec = pNode ? predictSpectroscopy(pNode.graph) : null;

      lines.push(`## Step ${idx + 1}: Synthesis of ${pNode?.title || 'Target Product'}`);
      lines.push(
        `To an oven-dried round-bottom flask equipped with a magnetic stir bar were charged ${rDesc}. Conditions/Reagents: ${edge.reagents_text || 'standard conditions'}. The reaction mixture was stirred until full consumption of the limiting substrate (monitored by TLC/LC-MS). Upon completion, the reaction was quenched, extracted, dried over anhydrous Na₂SO₄, and concentrated in vacuo. Purification by flash column chromatography afforded **${pNode?.title || 'product'}** (${mainP?.mass_g?.toFixed(2) ?? '—'} g, ${mainP?.moles_mmol.toFixed(2) ?? '—'} mmol, ${edge.yield_percent}% yield).`
      );
      if (pSum) {
        const hrms = (pSum.exact_mass + 1.007276).toFixed(4);
        lines.push(
          `- **Formula / MW**: ${pSum.formula} (MW ${pSum.mol_weight.toFixed(2)}) | **HRMS (ESI+)** calcd for [M+H]⁺: ${hrms}.`
        );
      }
      if (spec && spec.hnmr.length > 0) {
        const hStr = spec.hnmr
          .filter((p) => !p.isSolvent)
          .slice(0, 6)
          .map((p) => `${p.shiftPpm.toFixed(2)} (${p.multiplicity}, ${p.protons}H)`)
          .join(', ');
        if (hStr) lines.push(`- **Predicted ¹H NMR** (CDCl₃): δ ${hStr} ppm.`);
      }
      if (spec && spec.cnmr.length > 0) {
        const cStr = spec.cnmr
          .filter((p) => !p.isSolvent)
          .slice(0, 8)
          .map((p) => p.shiftPpm.toFixed(1))
          .join(', ');
        if (cStr) lines.push(`- **Predicted ¹³C NMR** (CDCl₃): δ ${cStr} ppm.`);
      }
      lines.push('');
    });
    return lines.join('\n');
  }

  // Chinese Lab SOP
  lines.push(`# 实验室合成操作规程 (SOP) — ${doc.title || 'Carbene 合成路线'}`);
  lines.push('');
  if (green) {
    lines.push(
      `> 工艺总览：共 ${green.stepCount} 步 | 总收率 ${green.overallYieldPct}% | 原子经济性 ${green.atomEconomyPct}% | RME ${green.rmePct}% | PMI ${green.pmi} | E-因子 ${green.eFactor}（绿色评级 ${green.grade}）`
    );
    lines.push('');
  }
  doc.edges.forEach((edge, idx) => {
    const mainP = edge.products[0];
    const pNode = mainP ? nodeMap.get(mainP.node_id) : null;
    const pSum = pNode ? computeSummary(pNode.graph) : null;
    lines.push(`## 第 ${idx + 1} 步：制备「${pNode?.title || '目标产物'}」`);
    lines.push('**投料清单**：');
    for (const r of edge.reactants) {
      const n = nodeMap.get(r.node_id);
      const sum = n ? computeSummary(n.graph) : null;
      lines.push(
        `- ${n?.title || r.node_id}（${sum?.formula ?? ''}，系数 ${r.coeff}）：${r.mass_g?.toFixed(2) ?? '—'} g / ${r.moles_mmol.toFixed(2)} mmol（${r.is_limiting ? '限量试剂 1.00 eq' : `${r.equiv.toFixed(2)} eq`}）`
      );
    }
    lines.push(`**反应条件**：${edge.reagents_text || '按标准工艺条件执行'}。`);
    lines.push(
      `**预期产出**：${pNode?.title || '产物'}（${pSum?.formula ?? ''}，MW ${pSum?.mol_weight.toFixed(2) ?? '—'}）约 ${mainP?.mass_g?.toFixed(2) ?? '—'} g（${mainP?.moles_mmol.toFixed(2) ?? '—'} mmol，设定收率 ${edge.yield_percent}%）。`
    );
    lines.push('');
  });
  return lines.join('\n');
}
