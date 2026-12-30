/**
 * 实验实测波谱导入解析（JCAMP-DX / CSV）、镜像比对、溶剂残余识别，
 * 以及 HRMS 高分辨质谱精确同位素分布与 m/z 反推分子式引擎。
 * 核心解析、匹配、卷积与反推算法已下沉至纯 Rust `chem-core::exp_spec`（WASM 单一事实来源）。
 */

import {
  compareSpectraWasmSync,
  computeHrmsIsotopeWasmSync,
  findFormulaByExactMassWasmSync,
  parseExpSpectrumWasmSync,
} from './chemCoreWasm';
import { elementByNum } from './localKernel';
import type { SpectroscopyResult } from './spectroscopyEngine';
import type { ChemGraph } from './types';

export type ExpSpecModality = 'hnmr' | 'cnmr' | 'ir';

export interface ExperimentalSpectrum {
  title: string;
  modality: ExpSpecModality;
  xUnit: string;
  yUnit: string;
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

export interface FormulaMassCandidate {
  formula: string;
  exactMz: number;
  ppmError: number;
  rdb: number;
}

export function parseExperimentalSpectrum(
  content: string,
  fileName = 'experimental.jdx'
): ExperimentalSpectrum {
  const res = parseExpSpectrumWasmSync(content, fileName) as ExperimentalSpectrum | null;
  if (!res) throw new Error('实验波谱解析失败（需先初始化 Rust chem-core WASM 内核）');
  return res;
}

export function compareSpectra(
  predicted: SpectroscopyResult,
  experimental: ExperimentalSpectrum,
  modality?: ExpSpecModality
): SpectrumComparisonResult {
  const mode = modality ?? experimental.modality;
  const predList =
    mode === 'hnmr'
      ? predicted.hnmr.filter((s) => !s.isSolvent).map((s) => ({ x: s.shiftPpm, label: s.environment }))
      : mode === 'cnmr'
        ? predicted.cnmr.filter((s) => !s.isSolvent).map((s) => ({ x: s.shiftPpm, label: s.environment }))
        : predicted.ir.peaks.map((p) => ({ x: p.wavenumber, label: p.assignment }));
  const res = compareSpectraWasmSync(predList, experimental.points, mode) as SpectrumComparisonResult | null;
  if (!res) throw new Error('波谱比对失败（需先初始化 Rust chem-core WASM 内核）');
  return res;
}

export function generateDemoExperimentalJdx(
  spec: SpectroscopyResult,
  modality: ExpSpecModality = 'hnmr',
  title = 'Demo Measured Spectrum'
): string {
  if (modality === 'ir') {
    const rows = spec.ir.curve
      .filter((_, i) => i % 2 === 0)
      .map((pt) => `${pt.cm1.toFixed(1)} ${Math.max(2, Math.min(99, pt.transmittance + Math.sin(pt.cm1 * 0.03) * 1.2)).toFixed(2)}`);
    return [`##TITLE=${title} (IR Demo)`, `##JCAMP-DX=5.00`, `##DATA TYPE=INFRARED SPECTRUM`, `##XUNITS=1/CM`, `##YUNITS=TRANSMITTANCE`, `##XYDATA=(XY..XY)`, ...rows, `##END=`].join('\n');
  }
  if (modality === 'cnmr') {
    const peaks = spec.cnmr
      .filter((c) => !c.isSolvent)
      .map((c, idx) => `${(c.shiftPpm + (idx % 2 === 0 ? 0.6 : -0.4)).toFixed(2)} ${(75 + (idx % 3) * 8).toFixed(1)}`);
    peaks.push(`77.16 55.0`);
    return [`##TITLE=${title} (13C NMR Demo + CDCl3)`, `##JCAMP-DX=5.00`, `##DATA TYPE=NMR SPECTRUM`, `##XUNITS=PPM`, `##YUNITS=ARBITRARY UNITS`, `##PEAK TABLE=(XY..XY)`, ...peaks, `##END=`].join('\n');
  }
  const rows = spec.hnmrCurve.map((pt) => {
    const cdcl3 = 28 / (1 + Math.pow((pt.ppm - 7.26) / 0.025, 2));
    const water = 18 / (1 + Math.pow((pt.ppm - 1.56) / 0.035, 2));
    return `${pt.ppm.toFixed(3)} ${Math.min(100, pt.intensity * 0.94 + cdcl3 + water).toFixed(2)}`;
  });
  return [
    `##TITLE=${title} (1H NMR Demo + CDCl3/H2O)`, `##JCAMP-DX=5.00`, `##DATA TYPE=NMR SPECTRUM`,
    `##XUNITS=PPM`, `##YUNITS=ARBITRARY UNITS`,
    `##FIRSTX=${spec.hnmrCurve[0]?.ppm.toFixed(3) ?? '12.500'}`,
    `##LASTX=${spec.hnmrCurve[spec.hnmrCurve.length - 1]?.ppm.toFixed(3) ?? '0.000'}`,
    `##NPOINTS=${spec.hnmrCurve.length}`, `##XYDATA=(XY..XY)`, ...rows, `##END=`,
  ].join('\n');
}

export function graphToElementCounts(graph: ChemGraph): Record<string, number> {
  const counts: Record<string, number> = {};
  let totalH = 0;
  for (const a of graph.atoms) {
    const el = elementByNum(a.atomic_num).symbol;
    if (el === 'H') totalH += 1;
    else {
      counts[el] = (counts[el] ?? 0) + 1;
      totalH += a.implicit_h;
    }
  }
  if (totalH > 0) counts.H = totalH;
  return counts;
}

export function computeRdb(counts: Record<string, number>): number {
  const c = counts.C ?? 0;
  const h = counts.H ?? 0;
  const hal = (counts.F ?? 0) + (counts.Cl ?? 0) + (counts.Br ?? 0) + (counts.I ?? 0);
  const n = (counts.N ?? 0) + (counts.P ?? 0);
  return c - (h + hal) / 2 + n / 2 + 1;
}

function isChemGraphInput(x: ChemGraph | Record<string, number>): x is ChemGraph {
  return 'atoms' in x && Array.isArray((x as ChemGraph).atoms);
}

export function computeHrmsIsotopePattern(
  graphOrCounts: ChemGraph | Record<string, number>,
  adductId = 'M+H'
): HrmsResult {
  const counts = isChemGraphInput(graphOrCounts) ? graphToElementCounts(graphOrCounts) : { ...graphOrCounts };
  const res = computeHrmsIsotopeWasmSync(counts, adductId) as HrmsResult | null;
  if (!res) throw new Error('HRMS 同位素分布计算失败（需先初始化 Rust chem-core WASM 内核）');
  return res;
}

export function findFormulaByExactMass(
  targetMz: number,
  adductId = 'M+H',
  ppmTolerance = 10,
  maxCounts: Partial<Record<'N' | 'O' | 'S' | 'F' | 'Cl' | 'Br', number>> = {}
): FormulaMassCandidate[] {
  const res = findFormulaByExactMassWasmSync(
    targetMz, adductId, ppmTolerance,
    maxCounts.N ?? 6, maxCounts.O ?? 8, maxCounts.S ?? 2,
    maxCounts.F ?? 3, maxCounts.Cl ?? 2, maxCounts.Br ?? 1
  ) as FormulaMassCandidate[] | null;
  if (!res) throw new Error('HRMS 分子式反推失败（需先初始化 Rust chem-core WASM 内核）');
  return res;
}
