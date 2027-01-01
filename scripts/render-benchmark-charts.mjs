#!/usr/bin/env node
/**
 * Render Carbene benchmark accuracy trend line charts (SVG + optional PNG via Edge headless).
 * Usage:
 *   node scripts/render-benchmark-charts.mjs
 * Outputs:
 *   D:\Carbene\Carbene_Benchmark_Trends.svg
 *   D:\Carbene\Carbene_Benchmark_Trends.png (if msedge.exe is accessible)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ledgerPath = path.join(root, 'docs', 'audits', 'wave_progress_ledger.json');
const outDir = path.resolve(root, '..', '..'); // D:\Carbene
const svgOut = path.join(outDir, 'Carbene_Benchmark_Trends.svg');
const pngOut = path.join(outDir, 'Carbene_Benchmark_Trends.png');

const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
const entries = ledger.entries || [];

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function drawPanel({ x, y, w, h, title, subtitle, points, series, targetPct = null }) {
  const padL = 68, padR = 28, padT = 58, padB = 64;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const parts = [];

  // Card background
  parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#FFFFFF" stroke="#D5DDE5" stroke-width="1.2"/>`);
  parts.push(`<text x="${x + 20}" y="${y + 28}" font-size="16" font-weight="700" fill="#1B365D">${esc(title)}</text>`);
  parts.push(`<text x="${x + 20}" y="${y + 46}" font-size="11.5" fill="#4A5568">${esc(subtitle)}</text>`);

  // Horizontal grid + Y ticks (0%..100%)
  for (let pct = 0; pct <= 100; pct += 20) {
    const gy = y + padT + ph * (1 - pct / 100);
    parts.push(`<line x1="${x + padL}" y1="${gy}" x2="${x + padL + pw}" y2="${gy}" stroke="#E8EEF4" stroke-width="1"/>`);
    parts.push(`<text x="${x + padL - 10}" y="${gy + 4}" text-anchor="end" font-size="11" fill="#64748B">${pct}%</text>`);
  }

  // Optional target line (e.g. 90%)
  if (targetPct !== null) {
    const ty = y + padT + ph * (1 - targetPct / 100);
    parts.push(`<line x1="${x + padL}" y1="${ty}" x2="${x + padL + pw}" y2="${ty}" stroke="#DC2626" stroke-width="1.8" stroke-dasharray="7,5"/>`);
    parts.push(`<rect x="${x + padL + pw - 96}" y="${ty - 19}" width="92" height="17" rx="4" fill="#FEF2F2" stroke="#FCA5A5"/>`);
    parts.push(`<text x="${x + padL + pw - 50}" y="${ty - 7}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#DC2626">目标线 ${targetPct}%</text>`);
  }

  // Axes
  parts.push(`<line x1="${x + padL}" y1="${y + padT}" x2="${x + padL}" y2="${y + padT + ph}" stroke="#94A3B8" stroke-width="1.2"/>`);
  parts.push(`<line x1="${x + padL}" y1="${y + padT + ph}" x2="${x + padL + pw}" y2="${y + padT + ph}" stroke="#94A3B8" stroke-width="1.2"/>`);

  const n = points.length;
  const xAt = (i) => (n <= 1 ? x + padL + pw / 2 : x + padL + (pw * i) / (n - 1));
  const yAt = (v) => y + padT + ph * (1 - Math.max(0, Math.min(100, v)) / 100);

  // X labels
  points.forEach((pt, i) => {
    const px = xAt(i);
    parts.push(`<text x="${px}" y="${y + padT + ph + 18}" text-anchor="middle" font-size="11" font-weight="600" fill="#1E293B">${esc(pt.label)}</text>`);
    if (pt.seed) {
      parts.push(`<text x="${px}" y="${y + padT + ph + 33}" text-anchor="middle" font-size="9.5" fill="#64748B">seed:${esc(pt.seed)}</text>`);
    }
  });

  // Series polylines + markers + last-point value labels
  series.forEach((s) => {
    const coords = points.map((pt, i) => [xAt(i), yAt(pt[s.key]), pt[s.key]]);
    const d = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
    parts.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`);
    coords.forEach(([cx, cy, val], idx) => {
      parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.2" fill="#FFFFFF" stroke="${s.color}" stroke-width="2.3"/>`);
      if (idx === coords.length - 1 || coords.length <= 5) {
        parts.push(`<text x="${cx.toFixed(1)}" y="${(cy - 9).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="${s.color}">${val.toFixed(1)}%</text>`);
      }
    });
  });

  // Legend
  let lx = x + padL;
  const ly = y + h - 14;
  series.forEach((s) => {
    parts.push(`<line x1="${lx}" y1="${ly - 4}" x2="${lx + 18}" y2="${ly - 4}" stroke="${s.color}" stroke-width="2.8"/>`);
    parts.push(`<circle cx="${lx + 9}" cy="${ly - 4}" r="3.2" fill="#FFFFFF" stroke="${s.color}" stroke-width="2"/>`);
    parts.push(`<text x="${lx + 24}" y="${ly}" font-size="11" fill="#334155">${esc(s.name)}</text>`);
    lx += 24 + s.name.length * 10 + 22;
  });

  return parts.join('\n');
}

const multiPts = entries
  .filter((e) => e.track === 'Multi-1000' || e.track === 'Multi-Dataset')
  .map((e) => ({
    label: e.wave.replace(' (Multi)', ' (198)'),
    seed: e.seed,
    matched: e.matched_pct,
    formula: e.formula_hit_pct,
    exact: e.exact_smiles_pct,
    conserved: e.conserved_pct,
  }));

const usptoPts = entries
  .filter((e) => e.track === 'USPTO-200')
  .map((e) => ({
    label: e.wave,
    seed: e.seed,
    matched: e.matched_pct,
    formula: e.formula_hit_pct,
    exact: e.exact_smiles_pct,
    conserved: e.conserved_pct,
  }));

const realPts = entries
  .filter((e) => e.track === 'Real-CChO-IChO')
  .map((e) => ({
    label: e.wave.replace('Real CChO/IChO 69 ', ''),
    seed: `N=${e.n}`,
    matched: e.matched_pct,
    formula: e.formula_hit_pct,
    exact: e.exact_smiles_pct,
    conserved: e.conserved_pct,
  }));

const STD_SERIES = [
  { key: 'matched', name: 'Matched 覆盖率', color: '#1B4965' },
  { key: 'formula', name: 'FormulaHit 命中率', color: '#2E86AB' },
  { key: 'exact', name: 'ExactSMILES 精确率', color: '#0E7C7B' },
  { key: 'conserved', name: '原子/电荷守恒率', color: '#D97706' },
];

const W = 1520, H = 980;
const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="font-family: 'Microsoft YaHei', 'PingFang SC', 'Segoe UI', sans-serif;">
  <rect width="${W}" height="${H}" fill="#F1F5F9"/>
  <rect x="0" y="0" width="${W}" height="74" fill="#1B365D"/>
  <text x="28" y="34" font-size="22" font-weight="700" fill="#FFFFFF">Carbene 化学反应引擎正确率趋势看板（零断线纯折线图）</text>
  <text x="28" y="58" font-size="13" fill="#CBD5E1">核心主线：Multi-1000 多来源盲测（目标 90%+，后续每轮强制新种子） · 数据源：docs/audits/wave_progress_ledger.json</text>

  ${drawPanel({
    x: 24, y: 92, w: 1472, h: 430,
    title: '① 核心主线：Multi-1000 多来源盲测正确率趋势（目标：稳定 ≥ 90%）',
    subtitle: '当前来源：USPTO + FlowER + ORDerly + RxnINSIGHT（待扩充无机/竞赛/生物催化等多源多样性，Wave 7 起强制每轮独立新种子）',
    points: multiPts,
    series: STD_SERIES,
    targetPct: 90,
  })}

  ${drawPanel({
    x: 24, y: 540, w: 726, h: 416,
    title: '② USPTO-200 专利盲测演进（Wave 7 已切换全新种子 20270999）',
    subtitle: '50K / MIT / STEREO / FULL 等权抽样 200 题',
    points: usptoPts,
    series: STD_SERIES,
    targetPct: 90,
  })}

  ${drawPanel({
    x: 770, y: 540, w: 726, h: 416,
    title: '③ 官方历年真题（Real CChO/IChO，当前仅 9 份 PDF / 69 题，待大扩充）',
    subtitle: 'Wave 5 → Wave 7 连续演进（计划扩充至 500–1000+ 官方历年真题）',
    points: realPts,
    series: STD_SERIES,
    targetPct: 90,
  })}
</svg>`;

fs.writeFileSync(svgOut, svg, 'utf8');
console.log(`Saved SVG: ${svgOut}`);

// Optional PNG conversion when Microsoft Edge is available locally
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
if (fs.existsSync(edgePath)) {
  try {
    const fileUrl = 'file:///' + svgOut.replace(/\\/g, '/');
    execFileSync(edgePath, [
      '--headless',
      '--disable-gpu',
      `--window-size=${W},${H}`,
      `--screenshot=${pngOut}`,
      fileUrl,
    ], { stdio: 'ignore', timeout: 15000 });
    console.log(`Saved PNG: ${pngOut}`);
  } catch (err) {
    console.warn(`Edge PNG render skipped (${err.message}); SVG is ready at ${svgOut}`);
  }
}
