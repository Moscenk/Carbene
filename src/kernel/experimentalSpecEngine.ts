/**
 * 实验实测波谱导入解析（JCAMP-DX / CSV）、镜像比对、溶剂残余识别，
 * 以及 HRMS 高分辨质谱精确同位素分布与 m/z 反推分子式引擎
 */

import { ELEMENTS, elementByNum } from './localKernel';
import type { SpectroscopyResult } from './spectroscopyEngine';
import type { ChemGraph } from './types';

export type ExpSpecModality = 'hnmr' | 'cnmr' | 'ir';

export interface ExperimentalSpectrum {
  title: string;
  modality: ExpSpecModality;
  xUnit: string;
  yUnit: string;
  /** Normalized intensity in [0, 100] (for IR: absorption intensity 100 - %T, or raw absorbance scaled 0..100) */
  points: Array<{ x: number; y: number }>;
  rawFormat: 'jcamp-dx' | 'csv';
}

export interface SpectrumMatchPair {
  expX: number;
  predX: number;
  delta: number;
  assignment: string;
}

export interface SolventImpurityHit {
  expX: number;
  solventName: string;
  delta: number;
}

export interface SpectrumComparisonResult {
  modality: ExpSpecModality;
  matchScorePct: number;
  matched: SpectrumMatchPair[];
  unmatchedPredX: number[];
  unmatchedExpX: number[];
  solventResidues: SolventImpurityHit[];
  summaryZh: string;
}

const NMR_SOLVENT_IMPURITIES: Array<{
  name: string;
  hPpm: number[];
  cPpm: number[];
}> = [
  { name: 'CDCl₃ 残余 CHCl₃', hPpm: [7.26], cPpm: [77.16] },
  { name: 'H₂O 痕量水 (CDCl₃ / DMSO)', hPpm: [1.56, 3.33], cPpm: [] },
  { name: 'DMSO-d₆ 残余峰', hPpm: [2.50], cPpm: [39.52] },
  { name: '乙酸乙酯 (EtOAc)', hPpm: [4.12, 2.05, 1.26], cPpm: [171.36, 60.49, 21.04, 14.19] },
  { name: '二氯甲烷 (DCM)', hPpm: [5.30], cPpm: [53.52] },
  { name: '丙酮 (Acetone)', hPpm: [2.17], cPpm: [207.07, 30.92] },
  { name: '甲醇 (MeOH)', hPpm: [3.49, 1.09], cPpm: [50.41] },
  { name: 'THF', hPpm: [3.76, 1.85], cPpm: [67.97, 25.62] },
  { name: '硅油真空脂 (Grease)', hPpm: [0.07], cPpm: [1.04] },
];

export function parseExperimentalSpectrum(
  content: string,
  fileName = 'experimental.jdx'
): ExperimentalSpectrum {
  const trimmed = content.trim();
  const isJcamp = /^##[A-Z0-9\s/-]+=/m.test(trimmed);

  if (isJcamp) {
    let title = fileName;
    let dataType = '';
    let xUnits = '';
    let yUnits = '';
    let firstX = NaN;
    let lastX = NaN;
    let nPoints = NaN;
    let xFactor = 1;
    let yFactor = 1;
    let mode: 'none' | 'xydata' | 'peaktable' = 'none';
    const pts: Array<{ x: number; y: number }> = [];

    const lines = trimmed.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('$$')) continue;
      if (line.startsWith('##')) {
        const eq = line.indexOf('=');
        const key = (eq >= 0 ? line.slice(2, eq) : line.slice(2)).trim().toUpperCase();
        const val = eq >= 0 ? line.slice(eq + 1).trim() : '';
        if (key === 'END') break;
        if (key === 'TITLE' && val) title = val;
        else if (key === 'DATA TYPE') dataType = val.toUpperCase();
        else if (key === 'XUNITS') xUnits = val.toUpperCase();
        else if (key === 'YUNITS') yUnits = val.toUpperCase();
        else if (key === 'FIRSTX') firstX = Number(val);
        else if (key === 'LASTX') lastX = Number(val);
        else if (key === 'NPOINTS') nPoints = Number(val);
        else if (key === 'XFACTOR') {
          const xf = Number(val);
          if (Number.isFinite(xf) && xf !== 0) xFactor = xf;
        } else if (key === 'YFACTOR') {
          const yf = Number(val);
          if (Number.isFinite(yf) && yf !== 0) yFactor = yf;
        } else if (key === 'XYDATA') {
          mode = 'xydata';
        } else if (key === 'PEAK TABLE') {
          mode = 'peaktable';
        } else {
          mode = 'none';
        }
        continue;
      }

      if (mode === 'peaktable') {
        const chunks = line.split(/[;\t]+/).filter(Boolean);
        for (const ch of chunks) {
          const nums = ch
            .trim()
            .split(/[\s,]+/)
            .map(Number)
            .filter(Number.isFinite);
          if (nums.length >= 2) {
            pts.push({ x: nums[0] * xFactor, y: nums[1] * yFactor });
          }
        }
      } else if (mode === 'xydata') {
        const nums = line
          .split(/[\s,;]+/)
          .map(Number)
          .filter(Number.isFinite);
        if (nums.length >= 2) {
          const startX = nums[0] * xFactor;
          const yCount = nums.length - 1;
          const stepX =
            Number.isFinite(firstX) && Number.isFinite(lastX) && Number.isFinite(nPoints) && nPoints > 1
              ? (lastX - firstX) / (nPoints - 1)
              : -0.02;
          for (let k = 0; k < yCount; k++) {
            pts.push({
              x: startX + k * stepX,
              y: nums[1 + k] * yFactor,
            });
          }
        }
      }
    }

    const xs = pts.map((p) => p.x);
    const maxX = xs.length > 0 ? Math.max(...xs) : 10;
    const modality: ExpSpecModality =
      dataType.includes('INFRARED') || xUnits.includes('1/CM') || maxX > 350
        ? 'ir'
        : maxX > 25
          ? 'cnmr'
          : 'hnmr';

    const normalized = normalizePoints(pts, modality, yUnits);
    return {
      title,
      modality,
      xUnit: modality === 'ir' ? 'cm⁻¹' : 'ppm',
      yUnit: modality === 'ir' ? 'Absorbance %' : 'Rel. Intensity',
      points: normalized,
      rawFormat: 'jcamp-dx',
    };
  }

  // CSV / TSV fallback
  const pts: Array<{ x: number; y: number }> = [];
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/[\s,;]+/).map(Number);
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      pts.push({ x: parts[0], y: parts[1] });
    }
  }
  const maxX = pts.length > 0 ? Math.max(...pts.map((p) => p.x)) : 10;
  const modality: ExpSpecModality = maxX > 350 ? 'ir' : maxX > 25 ? 'cnmr' : 'hnmr';
  return {
    title: fileName,
    modality,
    xUnit: modality === 'ir' ? 'cm⁻¹' : 'ppm',
    yUnit: 'Rel. Intensity',
    points: normalizePoints(pts, modality, ''),
    rawFormat: 'csv',
  };
}

function normalizePoints(
  pts: Array<{ x: number; y: number }>,
  modality: ExpSpecModality,
  yUnits: string
): Array<{ x: number; y: number }> {
  if (pts.length === 0) return [];
  const sorted = [...pts].sort((a, b) => b.x - a.x); // IUPAC high-to-low
  let ys = sorted.map((p) => p.y);
  const maxY = Math.max(...ys);
  const minY = Math.min(...ys);
  // If IR is given in Transmittance (baseline near 100 or 1.0, dips down to 0)
  if (modality === 'ir' && (yUnits.includes('TRANSMITTANCE') || (maxY > 50 && minY < 40 && ys[0] > 70))) {
    const top = maxY <= 1.2 ? 1.0 : 100.0;
    ys = ys.map((v) => Math.max(0, top - v));
  }
  const hi = Math.max(1e-9, ...ys);
  const lo = Math.min(0, ...ys);
  const span = Math.max(1e-9, hi - lo);
  return sorted.map((p, idx) => ({
    x: Math.round(p.x * 1000) / 1000,
    y: Math.round(((ys[idx] - lo) / span) * 1000) / 10,
  }));
}

function pickLocalPeaks(points: Array<{ x: number; y: number }>, threshold = 12): number[] {
  if (points.length === 0) return [];
  if (points.length <= 3) return points.filter((p) => p.y >= threshold).map((p) => p.x);
  const peaks: number[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    if (points[i].y >= threshold && points[i].y >= points[i - 1].y && points[i].y >= points[i + 1].y) {
      const prev = peaks[peaks.length - 1];
      if (prev === undefined || Math.abs(prev - points[i].x) > 0.08) {
        peaks.push(points[i].x);
      }
    }
  }
  // If sparse stick data where adjacent points are zero/different
  if (peaks.length === 0) {
    for (const p of points) {
      if (p.y >= threshold) peaks.push(p.x);
    }
  }
  return peaks;
}

export function compareSpectra(
  predicted: SpectroscopyResult,
  experimental: ExperimentalSpectrum,
  modality?: ExpSpecModality
): SpectrumComparisonResult {
  const mode = modality ?? experimental.modality;
  const tol = mode === 'hnmr' ? 0.35 : mode === 'cnmr' ? 5.0 : 40;
  const predList: Array<{ x: number; label: string }> =
    mode === 'hnmr'
      ? predicted.hnmr.filter((s) => !s.isSolvent).map((s) => ({ x: s.shiftPpm, label: s.environment }))
      : mode === 'cnmr'
        ? predicted.cnmr.filter((s) => !s.isSolvent).map((s) => ({ x: s.shiftPpm, label: s.environment }))
        : predicted.ir.peaks.map((p) => ({ x: p.wavenumber, label: p.assignment }));

  const expPeaks = pickLocalPeaks(experimental.points, 10);
  const matched: SpectrumMatchPair[] = [];
  const usedExp = new Set<number>();
  const unmatchedPredX: number[] = [];

  for (const pred of predList) {
    let bestIdx = -1;
    let bestDelta = Infinity;
    for (let i = 0; i < expPeaks.length; i++) {
      if (usedExp.has(i)) continue;
      const d = Math.abs(expPeaks[i] - pred.x);
      if (d <= tol && d < bestDelta) {
        bestDelta = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      usedExp.add(bestIdx);
      matched.push({
        expX: expPeaks[bestIdx],
        predX: pred.x,
        delta: Math.round((expPeaks[bestIdx] - pred.x) * 100) / 100,
        assignment: pred.label,
      });
    } else {
      unmatchedPredX.push(pred.x);
    }
  }

  const unmatchedExpX: number[] = [];
  const solventResidues: SolventImpurityHit[] = [];
  for (let i = 0; i < expPeaks.length; i++) {
    if (usedExp.has(i)) continue;
    const xVal = expPeaks[i];
    let hitSolvent: SolventImpurityHit | null = null;
    if (mode === 'hnmr' || mode === 'cnmr') {
      for (const solv of NMR_SOLVENT_IMPURITIES) {
        const refList = mode === 'hnmr' ? solv.hPpm : solv.cPpm;
        const solvTol = mode === 'hnmr' ? 0.12 : 1.5;
        for (const r of refList) {
          if (Math.abs(xVal - r) <= solvTol) {
            hitSolvent = {
              expX: xVal,
              solventName: solv.name,
              delta: Math.round((xVal - r) * 100) / 100,
            };
            break;
          }
        }
        if (hitSolvent) break;
      }
    }
    if (hitSolvent) {
      solventResidues.push(hitSolvent);
    } else {
      unmatchedExpX.push(xVal);
    }
  }

  const predRecall = predList.length > 0 ? matched.length / predList.length : 0;
  const cleanExpCount = Math.max(1, expPeaks.length - solventResidues.length);
  const expPrecision = matched.length / cleanExpCount;
  const f1 = predRecall + expPrecision > 0 ? (2 * predRecall * expPrecision) / (predRecall + expPrecision) : 0;
  const matchScorePct = Math.round(Math.min(100, f1 * 100));

  const summaryZh =
    `共识别 ${expPeaks.length} 个实测峰，匹配 ${matched.length}/${predList.length} 个预测信号（综合匹配度 ${matchScorePct}%）` +
    (solventResidues.length > 0 ? `；自动检出 ${solventResidues.length} 个溶剂/水痕峰` : '');

  return {
    modality: mode,
    matchScorePct,
    matched,
    unmatchedPredX,
    unmatchedExpX,
    solventResidues,
    summaryZh,
  };
}

export function generateDemoExperimentalJdx(
  spec: SpectroscopyResult,
  modality: ExpSpecModality = 'hnmr',
  title = 'Demo Measured Spectrum'
): string {
  if (modality === 'ir') {
    const rows = spec.ir.curve
      .filter((_, i) => i % 2 === 0)
      .map((pt) => {
        const jitter = Math.sin(pt.cm1 * 0.03) * 1.2;
        const t = Math.max(2, Math.min(99, pt.transmittance + jitter));
        return `${pt.cm1.toFixed(1)} ${t.toFixed(2)}`;
      });
    return [
      `##TITLE=${title} (IR Demo)`,
      `##JCAMP-DX=5.00`,
      `##DATA TYPE=INFRARED SPECTRUM`,
      `##XUNITS=1/CM`,
      `##YUNITS=TRANSMITTANCE`,
      `##XYDATA=(XY..XY)`,
      ...rows,
      `##END=`,
    ].join('\n');
  }

  if (modality === 'cnmr') {
    const peaks = spec.cnmr
      .filter((c) => !c.isSolvent)
      .map((c, idx) => `${(c.shiftPpm + (idx % 2 === 0 ? 0.6 : -0.4)).toFixed(2)} ${(75 + (idx % 3) * 8).toFixed(1)}`);
    peaks.push(`77.16 55.0`); // CDCl3 residual triplet center
    return [
      `##TITLE=${title} (13C NMR Demo + CDCl3)`,
      `##JCAMP-DX=5.00`,
      `##DATA TYPE=NMR SPECTRUM`,
      `##XUNITS=PPM`,
      `##YUNITS=ARBITRARY UNITS`,
      `##PEAK TABLE=(XY..XY)`,
      ...peaks,
      `##END=`,
    ].join('\n');
  }

  // 1H NMR continuous curve with slight experimental chemical-shift drift + CDCl3 (7.26) & H2O (1.56) residue peaks
  const rows = spec.hnmrCurve.map((pt) => {
    const cdcl3 = 28 / (1 + Math.pow((pt.ppm - 7.26) / 0.025, 2));
    const water = 18 / (1 + Math.pow((pt.ppm - 1.56) / 0.035, 2));
    const y = Math.min(100, pt.intensity * 0.94 + cdcl3 + water);
    return `${pt.ppm.toFixed(3)} ${y.toFixed(2)}`;
  });
  return [
    `##TITLE=${title} (1H NMR Demo + CDCl3/H2O)`,
    `##JCAMP-DX=5.00`,
    `##DATA TYPE=NMR SPECTRUM`,
    `##XUNITS=PPM`,
    `##YUNITS=ARBITRARY UNITS`,
    `##FIRSTX=${spec.hnmrCurve[0]?.ppm.toFixed(3) ?? '12.500'}`,
    `##LASTX=${spec.hnmrCurve[spec.hnmrCurve.length - 1]?.ppm.toFixed(3) ?? '0.000'}`,
    `##NPOINTS=${spec.hnmrCurve.length}`,
    `##XYDATA=(XY..XY)`,
    ...rows,
    `##END=`,
  ].join('\n');
}

// ============================================================
// HRMS Fine Isotope Pattern & Reverse m/z Formula Solver
// ============================================================

export interface HrmsAdductSpec {
  id: string;
  label: string;
  polarity: '+' | '-';
  charge: number;
  massOffsetDa: number;
  extraAtoms: Record<string, number>;
}

const ELECTRON_MASS = 0.00054858;

export const HRMS_ADDUCTS: HrmsAdductSpec[] = [
  { id: 'M+H', label: '[M+H]⁺', polarity: '+', charge: 1, massOffsetDa: 1.007825032 - ELECTRON_MASS, extraAtoms: { H: 1 } },
  { id: 'M+Na', label: '[M+Na]⁺', polarity: '+', charge: 1, massOffsetDa: 22.98976928 - ELECTRON_MASS, extraAtoms: { Na: 1 } },
  { id: 'M+K', label: '[M+K]⁺', polarity: '+', charge: 1, massOffsetDa: 38.96370649 - ELECTRON_MASS, extraAtoms: { K: 1 } },
  { id: 'M+NH4', label: '[M+NH₄]⁺', polarity: '+', charge: 1, massOffsetDa: 18.034374 - ELECTRON_MASS, extraAtoms: { N: 1, H: 4 } },
  { id: 'M+', label: '[M]⁺• (EI/APCI)', polarity: '+', charge: 1, massOffsetDa: -ELECTRON_MASS, extraAtoms: {} },
  { id: 'M-H', label: '[M-H]⁻', polarity: '-', charge: 1, massOffsetDa: -1.007825032 + ELECTRON_MASS, extraAtoms: {} },
  { id: 'M+Cl', label: '[M+Cl]⁻', polarity: '-', charge: 1, massOffsetDa: 34.96885268 + ELECTRON_MASS, extraAtoms: { Cl: 1 } },
  { id: 'M+HCOO', label: '[M+HCOO]⁻', polarity: '-', charge: 1, massOffsetDa: 44.997654 + ELECTRON_MASS, extraAtoms: { C: 1, H: 1, O: 2 } },
  { id: 'M+2H', label: '[M+2H]²⁺', polarity: '+', charge: 2, massOffsetDa: 2 * (1.007825032 - ELECTRON_MASS), extraAtoms: { H: 2 } },
];

interface IsotopeEntry {
  massOffset: number; // integer shift ΔM from monoisotopic (0, +1, +2...)
  exactMass: number;
  prob: number;
}

const ELEMENT_ISOTOPES: Record<string, IsotopeEntry[]> = {
  H: [
    { massOffset: 0, exactMass: 1.007825032, prob: 0.999885 },
    { massOffset: 1, exactMass: 2.014101778, prob: 0.000115 },
  ],
  B: [
    { massOffset: 0, exactMass: 10.0129369, prob: 0.199 },
    { massOffset: 1, exactMass: 11.0093054, prob: 0.801 },
  ],
  C: [
    { massOffset: 0, exactMass: 12.0, prob: 0.9893 },
    { massOffset: 1, exactMass: 13.003354835, prob: 0.0107 },
  ],
  N: [
    { massOffset: 0, exactMass: 14.003074004, prob: 0.99636 },
    { massOffset: 1, exactMass: 15.000108899, prob: 0.00364 },
  ],
  O: [
    { massOffset: 0, exactMass: 15.99491462, prob: 0.99757 },
    { massOffset: 1, exactMass: 16.999131757, prob: 0.00038 },
    { massOffset: 2, exactMass: 17.999159613, prob: 0.00205 },
  ],
  F: [{ massOffset: 0, exactMass: 18.998403163, prob: 1.0 }],
  Na: [{ massOffset: 0, exactMass: 22.989769282, prob: 1.0 }],
  Si: [
    { massOffset: 0, exactMass: 27.976926535, prob: 0.92223 },
    { massOffset: 1, exactMass: 28.976494665, prob: 0.04685 },
    { massOffset: 2, exactMass: 29.973770136, prob: 0.03092 },
  ],
  P: [{ massOffset: 0, exactMass: 30.973761998, prob: 1.0 }],
  S: [
    { massOffset: 0, exactMass: 31.972071174, prob: 0.9499 },
    { massOffset: 1, exactMass: 32.97145891, prob: 0.0075 },
    { massOffset: 2, exactMass: 33.96786701, prob: 0.0425 },
  ],
  Cl: [
    { massOffset: 0, exactMass: 34.968852682, prob: 0.7576 },
    { massOffset: 2, exactMass: 36.965902602, prob: 0.2424 },
  ],
  K: [
    { massOffset: 0, exactMass: 38.963706486, prob: 0.93258 },
    { massOffset: 2, exactMass: 40.961825258, prob: 0.06730 },
  ],
  Fe: [
    { massOffset: 0, exactMass: 53.939609, prob: 0.05845 },
    { massOffset: 2, exactMass: 55.9349363, prob: 0.91754 },
    { massOffset: 3, exactMass: 56.9353928, prob: 0.02119 },
  ],
  Cu: [
    { massOffset: 0, exactMass: 62.9295977, prob: 0.6915 },
    { massOffset: 2, exactMass: 64.9277897, prob: 0.3085 },
  ],
  Br: [
    { massOffset: 0, exactMass: 78.9183376, prob: 0.5069 },
    { massOffset: 2, exactMass: 80.9162897, prob: 0.4931 },
  ],
  Pd: [
    { massOffset: 0, exactMass: 103.90403, prob: 0.1114 },
    { massOffset: 1, exactMass: 104.90508, prob: 0.2233 },
    { massOffset: 2, exactMass: 105.90348, prob: 0.2733 },
    { massOffset: 4, exactMass: 107.90389, prob: 0.2646 },
    { massOffset: 6, exactMass: 109.90517, prob: 0.1172 },
  ],
  I: [{ massOffset: 0, exactMass: 126.9044719, prob: 1.0 }],
  Pt: [
    { massOffset: 0, exactMass: 193.96268, prob: 0.3286 },
    { massOffset: 1, exactMass: 194.96479, prob: 0.3378 },
    { massOffset: 2, exactMass: 195.96495, prob: 0.2521 },
    { massOffset: 4, exactMass: 197.96789, prob: 0.0736 },
  ],
};

export interface IsotopePeak {
  nominalOffset: number;
  label: string;
  mz: number;
  relIntensityPct: number;
  absProbPct: number;
}

export interface HrmsResult {
  formula: string;
  adductLabel: string;
  monoisotopicNeutralMass: number;
  monoisotopicMz: number;
  basePeakMz: number;
  rdb: number;
  peaks: IsotopePeak[];
}

export function graphToElementCounts(graph: ChemGraph): Record<string, number> {
  const counts: Record<string, number> = {};
  let totalExplicitH = 0;
  let totalImplicitH = 0;
  for (const a of graph.atoms) {
    const el = elementByNum(a.atomic_num).symbol;
    if (el === 'H') {
      totalExplicitH += 1;
    } else {
      counts[el] = (counts[el] ?? 0) + 1;
      totalImplicitH += a.implicit_h;
    }
  }
  if (totalExplicitH + totalImplicitH > 0) {
    counts.H = totalExplicitH + totalImplicitH;
  }
  return counts;
}

function formatHillFormula(counts: Record<string, number>): string {
  const parts: string[] = [];
  if (counts.C) {
    parts.push(counts.C === 1 ? 'C' : `C${counts.C}`);
    if (counts.H) parts.push(counts.H === 1 ? 'H' : `H${counts.H}`);
  }
  for (const sym of Object.keys(counts).sort()) {
    if (counts.C && (sym === 'C' || sym === 'H')) continue;
    const n = counts[sym];
    if (n > 0) parts.push(n === 1 ? sym : `${sym}${n}`);
  }
  return parts.join('');
}

export function computeRdb(counts: Record<string, number>): number {
  const c = counts.C ?? 0;
  const h = counts.H ?? 0;
  const hal = (counts.F ?? 0) + (counts.Cl ?? 0) + (counts.Br ?? 0) + (counts.I ?? 0);
  const n = (counts.N ?? 0) + (counts.P ?? 0);
  return c - (h + hal) / 2 + n / 2 + 1;
}

function convolveIsotopes(counts: Record<string, number>, maxOffset = 10): Array<{ offset: number; mass: number; prob: number }> {
  // Distribution keyed by nominal integer offset
  let dist = new Map<number, { weightedMass: number; prob: number }>();
  dist.set(0, { weightedMass: 0, prob: 1.0 });

  for (const [sym, count] of Object.entries(counts)) {
    if (count <= 0) continue;
    const fallbackMeta = ELEMENTS.find((e) => e.symbol === sym);
    const isoList = ELEMENT_ISOTOPES[sym] ?? [
      { massOffset: 0, exactMass: fallbackMeta?.exact_mass || 12, prob: 1.0 },
    ];
    // Monoisotopic shortcut when element has single isotope
    if (isoList.length === 1) {
      const mTotal = isoList[0].exactMass * count;
      const next = new Map<number, { weightedMass: number; prob: number }>();
      for (const [off, val] of dist.entries()) {
        next.set(off, {
          weightedMass: val.weightedMass + val.prob * mTotal,
          prob: val.prob,
        });
      }
      dist = next;
      continue;
    }

    // Binary exponentiation of element polynomial of size count
    const single = new Map<number, { weightedMass: number; prob: number }>();
    for (const iso of isoList) {
      single.set(iso.massOffset, {
        weightedMass: iso.prob * iso.exactMass,
        prob: iso.prob,
      });
    }

    const multiplyDist = (
      a: Map<number, { weightedMass: number; prob: number }>,
      b: Map<number, { weightedMass: number; prob: number }>
    ) => {
      const res = new Map<number, { weightedMass: number; prob: number }>();
      for (const [oa, va] of a.entries()) {
        for (const [ob, vb] of b.entries()) {
          const o = oa + ob;
          if (o > maxOffset) continue;
          const p = va.prob * vb.prob;
          if (p < 1e-7) continue;
          const avgMa = va.weightedMass / va.prob;
          const avgMb = vb.weightedMass / vb.prob;
          const prev = res.get(o);
          if (prev) {
            prev.prob += p;
            prev.weightedMass += p * (avgMa + avgMb);
          } else {
            res.set(o, { prob: p, weightedMass: p * (avgMa + avgMb) });
          }
        }
      }
      return res;
    };

    let powDist = new Map<number, { weightedMass: number; prob: number }>();
    powDist.set(0, { weightedMass: 0, prob: 1.0 });
    let base = single;
    let rem = count;
    while (rem > 0) {
      if (rem & 1) powDist = multiplyDist(powDist, base);
      rem >>= 1;
      if (rem > 0) base = multiplyDist(base, base);
    }

    dist = multiplyDist(dist, powDist);
  }

  return Array.from(dist.entries())
    .sort((a, b) => a[0] - b[0])
    .filter(([, v]) => v.prob >= 1e-4)
    .map(([offset, v]) => ({
      offset,
      mass: v.weightedMass / v.prob,
      prob: v.prob,
    }));
}

function isChemGraphInput(x: ChemGraph | Record<string, number>): x is ChemGraph {
  return 'atoms' in x && Array.isArray((x as ChemGraph).atoms);
}

export function computeHrmsIsotopePattern(
  graphOrCounts: ChemGraph | Record<string, number>,
  adductId = 'M+H'
): HrmsResult {
  const counts = isChemGraphInput(graphOrCounts)
    ? graphToElementCounts(graphOrCounts)
    : { ...graphOrCounts };
  const adduct = HRMS_ADDUCTS.find((a) => a.id === adductId) ?? HRMS_ADDUCTS[0];

  const neutralDist = convolveIsotopes(counts, 10);
  // Monoisotopic neutral mass using lightest stable / primary isotope (offset 0, or max prob for Fe/B)
  const monoisotopicNeutralMass = neutralDist[0]?.mass ?? 0;

  // Add adduct extra atoms into isotopic convolution (except electron / removed H)
  const ionCounts: Record<string, number> = { ...counts };
  if (adduct.id === 'M-H' && (ionCounts.H ?? 0) > 0) {
    ionCounts.H -= 1;
  } else {
    for (const [el, cnt] of Object.entries(adduct.extraAtoms)) {
      ionCounts[el] = (ionCounts[el] ?? 0) + cnt;
    }
  }
  const ionDist = convolveIsotopes(ionCounts, 10);
  const chargeMassAdj =
    adduct.id === 'M-H'
      ? ELECTRON_MASS
      : -adduct.charge * ELECTRON_MASS;

  const maxProb = Math.max(1e-9, ...ionDist.map((p) => p.prob));
  const peaks: IsotopePeak[] = ionDist.map((p) => {
    const mz = (p.mass + chargeMassAdj) / adduct.charge;
    return {
      nominalOffset: p.offset,
      label: p.offset === 0 ? 'M' : `M+${p.offset}`,
      mz: Math.round(mz * 100000) / 100000,
      relIntensityPct: Math.round(((p.prob / maxProb) * 100) * 10) / 10,
      absProbPct: Math.round(p.prob * 10000) / 100,
    };
  });

  const basePeak = peaks.reduce((best, p) => (p.relIntensityPct > best.relIntensityPct ? p : best), peaks[0]);

  return {
    formula: formatHillFormula(counts) || '—',
    adductLabel: adduct.label,
    monoisotopicNeutralMass: Math.round(monoisotopicNeutralMass * 100000) / 100000,
    monoisotopicMz: peaks[0]?.mz ?? 0,
    basePeakMz: basePeak?.mz ?? 0,
    rdb: Math.round(computeRdb(counts) * 10) / 10,
    peaks,
  };
}

export interface FormulaMassCandidate {
  formula: string;
  exactMz: number;
  ppmError: number;
  rdb: number;
}

const EXACT_MASS_MAP: Record<string, number> = {
  C: 12.0,
  H: 1.007825032,
  N: 14.003074004,
  O: 15.99491462,
  F: 18.998403163,
  S: 31.972071174,
  Cl: 34.968852682,
  Br: 78.9183376,
};

export function findFormulaByExactMass(
  targetMz: number,
  adductId = 'M+H',
  ppmTolerance = 10,
  maxCounts: Partial<Record<'N' | 'O' | 'S' | 'F' | 'Cl' | 'Br', number>> = {}
): FormulaMassCandidate[] {
  if (!Number.isFinite(targetMz) || targetMz <= 1) return [];
  const adduct = HRMS_ADDUCTS.find((a) => a.id === adductId) ?? HRMS_ADDUCTS[0];
  const neutralTarget = targetMz * adduct.charge - adduct.massOffsetDa;
  if (neutralTarget < 12 || neutralTarget > 650) return [];

  const tolDa = Math.max(0.001, (targetMz * ppmTolerance) / 1e6) * adduct.charge;
  const lim = {
    N: maxCounts.N ?? 6,
    O: maxCounts.O ?? 8,
    S: maxCounts.S ?? 2,
    F: maxCounts.F ?? 3,
    Cl: maxCounts.Cl ?? 2,
    Br: maxCounts.Br ?? 1,
  };

  const results: FormulaMassCandidate[] = [];
  const maxBr = Math.min(lim.Br, Math.floor(neutralTarget / EXACT_MASS_MAP.Br));
  const maxCl = Math.min(lim.Cl, Math.floor(neutralTarget / EXACT_MASS_MAP.Cl));
  const maxS = Math.min(lim.S, Math.floor(neutralTarget / EXACT_MASS_MAP.S));

  for (let br = 0; br <= maxBr; br++) {
    for (let cl = 0; cl <= maxCl; cl++) {
      for (let s = 0; s <= maxS; s++) {
        const mHeavy = br * EXACT_MASS_MAP.Br + cl * EXACT_MASS_MAP.Cl + s * EXACT_MASS_MAP.S;
        if (mHeavy > neutralTarget + tolDa) continue;
        for (let f = 0; f <= lim.F; f++) {
          const m1 = mHeavy + f * EXACT_MASS_MAP.F;
          if (m1 > neutralTarget + tolDa) continue;
          for (let n = 0; n <= lim.N; n++) {
            const m2 = m1 + n * EXACT_MASS_MAP.N;
            if (m2 > neutralTarget + tolDa) continue;
            for (let o = 0; o <= lim.O; o++) {
              const m3 = m2 + o * EXACT_MASS_MAP.O;
              if (m3 > neutralTarget + tolDa) continue;
              const remCH = neutralTarget - m3;
              const maxC = Math.min(40, Math.floor((remCH + tolDa) / 12.0));
              for (let c = 1; c <= maxC; c++) {
                const remH = remCH - c * 12.0;
                if (remH < -tolDa) continue;
                const hApprox = Math.round(remH / EXACT_MASS_MAP.H);
                if (hApprox < 0 || hApprox > 2 * c + 2 + n) continue;
                const neutralMass = m3 + c * 12.0 + hApprox * EXACT_MASS_MAP.H;
                if (Math.abs(neutralMass - neutralTarget) > tolDa) continue;
                // Valence / Nitrogen-rule check (2*RDB must be even integer for closed-shell neutral)
                const twoRdb = 2 * c - (hApprox + f + cl + br) + n + 2;
                if (twoRdb < -1 || twoRdb % 2 !== 0) continue;

                const counts: Record<string, number> = { C: c, H: hApprox, N: n, O: o, S: s, F: f, Cl: cl, Br: br };
                const exactMz = (neutralMass + adduct.massOffsetDa) / adduct.charge;
                const ppmError = ((exactMz - targetMz) / targetMz) * 1e6;
                if (Math.abs(ppmError) <= ppmTolerance) {
                  results.push({
                    formula: formatHillFormula(counts),
                    exactMz: Math.round(exactMz * 100000) / 100000,
                    ppmError: Math.round(ppmError * 100) / 100,
                    rdb: twoRdb / 2,
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  return results
    .sort((a, b) => Math.abs(a.ppmError) - Math.abs(b.ppmError))
    .slice(0, 20);
}
