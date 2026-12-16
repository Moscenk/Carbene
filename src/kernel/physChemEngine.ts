/**
 * 本科物理化学与分析化学精确数值求解器（纯离线）
 * 1. 热力学与动力学：ΔG°(T) = ΔH° - TΔS°、平衡常数 K_eq(T)、Arrhenius k(T)、Eyring 过渡态速率常数
 * 2. 酸碱滴定与缓冲曲线：基于严格电荷守恒方程的二分法精确求解（支持强酸、一元弱酸、多元弱酸如 H3PO4）
 */

import { computeSummary } from './localKernel';
import { predictPkaAndMicrospecies } from './pkaMicrospeciesEngine';
import type { ChemGraph } from './types';

export const R_GAS = 8.314462618; // J / (mol·K)
export const KB_OVER_H = 2.083661912e10; // k_B / h in s^-1 K^-1

export interface ThermoKineticsInput {
  deltaHKj: number; // ΔH° (kJ/mol)
  deltaSJ: number; // ΔS° (J/(mol·K))
  eaKj: number; // 活化能 Ea (kJ/mol)
  preExpA: number; // 指前因子 A (s^-1)
  tempK: number; // 当前温度 T (K)
}

export interface ThermoKineticsPoint {
  tempK: number;
  deltaGKj: number;
  log10Keq: number;
  kArrhenius: number;
  log10k: number;
}

export interface ThermoKineticsResult {
  tempK: number;
  deltaGKj: number;
  kEq: number;
  log10Keq: number;
  kArrhenius: number;
  kEyring: number;
  halfLifeSec: number;
  spontaneous: boolean;
  crossoverTempK: number | null;
  curve: ThermoKineticsPoint[];
}

export function computeThermoKinetics(input: ThermoKineticsInput): ThermoKineticsResult {
  const { deltaHKj, deltaSJ, eaKj, preExpA, tempK } = input;
  const T = Math.max(50, tempK);
  const deltaGKj = deltaHKj - (T * deltaSJ) / 1000;
  const lnK = (-deltaGKj * 1000) / (R_GAS * T);
  const log10Keq = lnK / Math.LN10;
  const kEq = Math.exp(Math.max(-700, Math.min(700, lnK)));

  const kArrhenius = preExpA * Math.exp((-eaKj * 1000) / (R_GAS * T));
  const kEyring = KB_OVER_H * T * Math.exp((-eaKj * 1000) / (R_GAS * T));
  const halfLifeSec = kArrhenius > 0 ? Math.LN2 / kArrhenius : Infinity;

  const crossoverTempK =
    Math.abs(deltaSJ) > 1e-6 && (deltaHKj * 1000) / deltaSJ > 0
      ? (deltaHKj * 1000) / deltaSJ
      : null;

  const curve: ThermoKineticsPoint[] = [];
  for (let t = 200; t <= 600; t += 10) {
    const dg = deltaHKj - (t * deltaSJ) / 1000;
    const lgK = (-dg * 1000) / (R_GAS * t * Math.LN10);
    const kA = preExpA * Math.exp((-eaKj * 1000) / (R_GAS * t));
    curve.push({
      tempK: t,
      deltaGKj: dg,
      log10Keq: lgK,
      kArrhenius: kA,
      log10k: kA > 0 ? Math.log10(kA) : -300,
    });
  }

  return {
    tempK: T,
    deltaGKj,
    kEq,
    log10Keq,
    kArrhenius,
    kEyring,
    halfLifeSec,
    spontaneous: deltaGKj < 0,
    crossoverTempK,
    curve,
  };
}

// ============================================================
// Exact Polyprotic Acid-Base Titration Curve Solver
// ============================================================

export interface AcidPreset {
  id: string;
  name: string;
  formula: string;
  strong: boolean;
  pKas: number[]; // ascending pKa values; empty for strong monoprotic acid
}

export const ACID_PRESETS: AcidPreset[] = [
  { id: 'hcl', name: '盐酸 (强酸)', formula: 'HCl', strong: true, pKas: [] },
  { id: 'acoh', name: '乙酸 (一元弱酸)', formula: 'CH₃COOH', strong: false, pKas: [4.76] },
  { id: 'h2co3', name: '碳酸 (二元弱酸)', formula: 'H₂CO₃', strong: false, pKas: [6.35, 10.33] },
  { id: 'h3po4', name: '磷酸 (三元弱酸)', formula: 'H₃PO₄', strong: false, pKas: [2.15, 7.20, 12.35] },
  { id: 'glycine', name: '甘氨酸盐酸盐 (氨基酸)', formula: '⁺H₃NCH₂COOH', strong: false, pKas: [2.34, 9.60] },
];

export interface TitrationPoint {
  volumeMl: number;
  pH: number;
}

export interface TitrationResult {
  preset: AcidPreset;
  points: TitrationPoint[];
  equivalencePoints: Array<{ volumeMl: number; pH: number; label: string }>;
  bufferZones: Array<{ volumeMl: number; pH: number; label: string }>;
}

/**
 * 严格电荷守恒求解：[H+] + [Na+] = [OH-] + C_a * Σ_{k=1..n} k * α_k([H+])
 */
function solvePhExact(
  cAcidDil: number,
  cBaseDil: number,
  strong: boolean,
  kas: number[]
): number {
  const Kw = 1e-14;
  const chargeBalance = (pH: number): number => {
    const h = Math.pow(10, -pH);
    const oh = Kw / h;
    let anionCharge = 0;
    if (strong) {
      anionCharge = cAcidDil;
    } else {
      const n = kas.length;
      // Compute denominator D = [H+]^n + K1 [H+]^(n-1) + K1 K2 [H+]^(n-2) + ...
      const terms: number[] = [Math.pow(h, n)];
      let prodK = 1;
      for (let k = 1; k <= n; k++) {
        prodK *= kas[k - 1];
        terms.push(prodK * Math.pow(h, n - k));
      }
      const denom = terms.reduce((s, x) => s + x, 0);
      let avgCharge = 0;
      for (let k = 1; k <= n; k++) {
        avgCharge += (k * terms[k]) / denom;
      }
      anionCharge = cAcidDil * avgCharge;
    }
    // Positive - Negative: monotonically DECREASING as pH increases
    return h + cBaseDil - oh - anionCharge;
  };

  let lo = -1.0;
  let hi = 15.0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) * 0.5;
    if (chargeBalance(mid) > 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) * 0.5;
}

export function simulateTitrationCurve(
  preset: AcidPreset,
  acidConcM = 0.1,
  acidVolMl = 25.0,
  baseConcM = 0.1
): TitrationResult {
  const kas = preset.pKas.map((p) => Math.pow(10, -p));
  const numProtons = preset.strong ? 1 : Math.max(1, preset.pKas.length);
  const vEq1 = (acidConcM * acidVolMl) / Math.max(1e-6, baseConcM);
  const vMax = vEq1 * (numProtons + 0.5);

  const steps = 180;
  const points: TitrationPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const vBase = (vMax * i) / steps;
    const vTot = acidVolMl + vBase;
    const pH = solvePhExact(
      (acidConcM * acidVolMl) / vTot,
      (baseConcM * vBase) / vTot,
      preset.strong,
      kas
    );
    points.push({ volumeMl: vBase, pH });
  }

  const equivalencePoints: TitrationResult['equivalencePoints'] = [];
  for (let k = 1; k <= numProtons; k++) {
    const vEq = vEq1 * k;
    const vTot = acidVolMl + vEq;
    const pH = solvePhExact(
      (acidConcM * acidVolMl) / vTot,
      (baseConcM * vEq) / vTot,
      preset.strong,
      kas
    );
    equivalencePoints.push({
      volumeMl: vEq,
      pH,
      label: numProtons === 1 ? '化学计量点 (EP)' : `第 ${k} 计量点 (EP${k})`,
    });
  }

  const bufferZones: TitrationResult['bufferZones'] = [];
  if (!preset.strong) {
    preset.pKas.forEach((pka, idx) => {
      const vHalf = vEq1 * (idx + 0.5);
      bufferZones.push({
        volumeMl: vHalf,
        pH: pka,
        label: `半计量缓冲点 pH ≈ pKₐ${idx + 1} (${pka.toFixed(2)})`,
      });
    });
  }

  return { preset, points, equivalencePoints, bufferZones };
}

// ============================================================
// Visual Titration Beaker & Indicator & Buffer Capacity Engine
// ============================================================

export interface IndicatorColorStop {
  phLow: number;
  phHigh: number;
  lowHex: string;
  midHex: string;
  highHex: string;
  labelLowZh: string;
  labelMidZh: string;
  labelHighZh: string;
}

export interface TitrationIndicatorSpec {
  id: string;
  nameZh: string;
  rangeText: string;
  stops: IndicatorColorStop;
}

export const TITRATION_INDICATORS: TitrationIndicatorSpec[] = [
  {
    id: 'phenolphthalein',
    nameZh: '酚酞 (Phenolphthalein)',
    rangeText: 'pH 8.2–10.0（无色 → 粉红 → 紫红）',
    stops: {
      phLow: 8.2,
      phHigh: 10.0,
      lowHex: '#e2e8f0',
      midHex: '#f9a8d4',
      highHex: '#db2777',
      labelLowZh: '无色透明',
      labelMidZh: '微粉红（终点前兆）',
      labelHighZh: '紫红色（碱性）',
    },
  },
  {
    id: 'methyl_orange',
    nameZh: '甲基橙 (Methyl Orange)',
    rangeText: 'pH 3.1–4.4（红 → 橙 → 黄）',
    stops: {
      phLow: 3.1,
      phHigh: 4.4,
      lowHex: '#ef4444',
      midHex: '#f97316',
      highHex: '#facc15',
      labelLowZh: '红色（强酸）',
      labelMidZh: '橙色（变色过渡区）',
      labelHighZh: '黄色',
    },
  },
  {
    id: 'bromothymol_blue',
    nameZh: '溴百里酚蓝 (BTB)',
    rangeText: 'pH 6.0–7.6（黄 → 绿 → 蓝）',
    stops: {
      phLow: 6.0,
      phHigh: 7.6,
      lowHex: '#facc15',
      midHex: '#22c55e',
      highHex: '#2563eb',
      labelLowZh: '黄色（酸性）',
      labelMidZh: '翠绿色（中性终点）',
      labelHighZh: '深蓝色（碱性）',
    },
  },
  {
    id: 'methyl_red',
    nameZh: '甲基红 (Methyl Red)',
    rangeText: 'pH 4.4–6.2（红 → 橙 → 黄）',
    stops: {
      phLow: 4.4,
      phHigh: 6.2,
      lowHex: '#dc2626',
      midHex: '#fb923c',
      highHex: '#eab308',
      labelLowZh: '红色',
      labelMidZh: '橙红色',
      labelHighZh: '黄色',
    },
  },
  {
    id: 'thymol_blue',
    nameZh: '百里酚蓝 (Thymol Blue)',
    rangeText: 'pH 8.0–9.6（黄 → 绿 → 蓝）',
    stops: {
      phLow: 8.0,
      phHigh: 9.6,
      lowHex: '#facc15',
      midHex: '#10b981',
      highHex: '#1d4ed8',
      labelLowZh: '黄色',
      labelMidZh: '青绿色',
      labelHighZh: '钴蓝色',
    },
  },
  {
    id: 'litmus',
    nameZh: '石蕊 (Litmus)',
    rangeText: 'pH 5.0–8.0（红 → 紫 → 蓝）',
    stops: {
      phLow: 5.0,
      phHigh: 8.0,
      lowHex: '#ef4444',
      midHex: '#a855f7',
      highHex: '#3b82f6',
      labelLowZh: '红色（酸性）',
      labelMidZh: '紫色（中性过渡）',
      labelHighZh: '蓝色（碱性）',
    },
  },
  {
    id: 'universal',
    nameZh: '广范 pH 通用指示剂',
    rangeText: 'pH 1–13 全域彩虹渐变',
    stops: {
      phLow: 4.0,
      phHigh: 10.0,
      lowHex: '#ef4444',
      midHex: '#22c55e',
      highHex: '#7c3aed',
      labelLowZh: '红/橙酸性色',
      labelMidZh: '绿色中性色',
      labelHighZh: '蓝/紫碱性色',
    },
  },
];

function lerpHexColor(a: string, b: string, t: number): string {
  const clampT = Math.max(0, Math.min(1, t));
  const parse = (h: string) => {
    const clean = h.replace('#', '');
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  };
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  const r = Math.round(r1 + (r2 - r1) * clampT);
  const g = Math.round(g1 + (g2 - g1) * clampT);
  const bl = Math.round(b1 + (b2 - b1) * clampT);
  return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function evalIndicatorColor(
  indicatorId: string,
  pH: number
): { hex: string; labelZh: string } {
  const spec =
    TITRATION_INDICATORS.find((i) => i.id === indicatorId) ?? TITRATION_INDICATORS[0];
  if (spec.id === 'universal') {
    const stops: Array<{ ph: number; hex: string; label: string }> = [
      { ph: 1, hex: '#dc2626', label: '强酸深红' },
      { ph: 3, hex: '#f97316', label: '酸性橙红' },
      { ph: 5, hex: '#facc15', label: '弱酸明黄' },
      { ph: 7, hex: '#22c55e', label: '中性翠绿' },
      { ph: 9, hex: '#06b6d4', label: '弱碱青蓝' },
      { ph: 11, hex: '#2563eb', label: '碱性深蓝' },
      { ph: 13, hex: '#7c3aed', label: '强碱深紫' },
    ];
    if (pH <= stops[0].ph) return { hex: stops[0].hex, labelZh: stops[0].label };
    if (pH >= stops[stops.length - 1].ph) {
      const last = stops[stops.length - 1];
      return { hex: last.hex, labelZh: last.label };
    }
    for (let i = 0; i < stops.length - 1; i++) {
      if (pH >= stops[i].ph && pH <= stops[i + 1].ph) {
        const f = (pH - stops[i].ph) / (stops[i + 1].ph - stops[i].ph);
        return {
          hex: lerpHexColor(stops[i].hex, stops[i + 1].hex, f),
          labelZh: f < 0.5 ? stops[i].label : stops[i + 1].label,
        };
      }
    }
  }

  const { phLow, phHigh, lowHex, midHex, highHex, labelLowZh, labelMidZh, labelHighZh } =
    spec.stops;
  if (pH <= phLow) return { hex: lowHex, labelZh: labelLowZh };
  if (pH >= phHigh) return { hex: highHex, labelZh: labelHighZh };
  const mid = 0.5 * (phLow + phHigh);
  if (pH < mid) {
    return {
      hex: lerpHexColor(lowHex, midHex, (pH - phLow) / Math.max(0.05, mid - phLow)),
      labelZh: labelMidZh,
    };
  }
  return {
    hex: lerpHexColor(midHex, highHex, (pH - mid) / Math.max(0.05, phHigh - mid)),
    labelZh: labelMidZh,
  };
}

export interface TitrationSnapshot {
  vBaseMl: number;
  pH: number;
  dpHdV: number;
  bufferCapacityBeta: number;
  alphaFractions: number[];
  indicatorHex: string;
  indicatorLabelZh: string;
  phaseNoteZh: string;
}

export function computeTitrationSnapshot(
  preset: AcidPreset,
  vBaseMl: number,
  acidConcM = 0.1,
  acidVolMl = 25.0,
  baseConcM = 0.1,
  indicatorId = 'phenolphthalein'
): TitrationSnapshot {
  const kas = preset.pKas.map((p) => Math.pow(10, -p));
  const evalAtV = (v: number) => {
    const vTot = Math.max(1e-3, acidVolMl + Math.max(0, v));
    return solvePhExact(
      (acidConcM * acidVolMl) / vTot,
      (baseConcM * Math.max(0, v)) / vTot,
      preset.strong,
      kas
    );
  };

  const pH = evalAtV(vBaseMl);
  const dv = 0.05;
  const phPlus = evalAtV(vBaseMl + dv);
  const phMinus = evalAtV(Math.max(0, vBaseMl - dv));
  const dpHdV =
    vBaseMl >= dv ? (phPlus - phMinus) / (2 * dv) : (phPlus - pH) / dv;

  // Van Slyke buffer capacity β = dC_b / d(pH) ≈ C_b * V / ((vTot) * dpH/dV * ...) ~ base added per unit ΔpH
  const vTot = acidVolMl + Math.max(0, vBaseMl);
  const bufferCapacityBeta =
    dpHdV > 1e-4 ? (baseConcM / vTot) / dpHdV : 10.0;

  // Alpha distribution fractions α_0..α_n at current pH
  const h = Math.pow(10, -pH);
  let alphaFractions: number[];
  if (preset.strong || kas.length === 0) {
    alphaFractions = [0, 1];
  } else {
    const n = kas.length;
    const rawTerms: number[] = [Math.pow(h, n)];
    let prod = 1;
    for (let k = 1; k <= n; k++) {
      prod *= kas[k - 1];
      rawTerms.push(prod * Math.pow(h, n - k));
    }
    const denom = rawTerms.reduce((s, x) => s + x, 0) || 1;
    alphaFractions = rawTerms.map((x) => Math.round((x / denom) * 1000) / 1000);
  }

  const { hex: indicatorHex, labelZh: indicatorLabelZh } = evalIndicatorColor(
    indicatorId,
    pH
  );

  const vEq1 = (acidConcM * acidVolMl) / Math.max(1e-6, baseConcM);
  const numProtons = preset.strong ? 1 : Math.max(1, preset.pKas.length);
  let phaseNoteZh = '滴定前初始弱/强酸体系';
  if (vBaseMl < 0.05) {
    phaseNoteZh = '滴定起点（未滴加 NaOH 标准液）';
  } else if (dpHdV > 1.8) {
    phaseNoteZh = '滴定突跃期 / 接近化学计量点（极微量碱即可引发 pH 剧变）';
  } else if (!preset.strong && vBaseMl < vEq1 * numProtons) {
    phaseNoteZh = '缓冲平台区（共轭酸碱对共存，pH 变化平缓）';
  } else if (vBaseMl > vEq1 * numProtons + 1.0) {
    phaseNoteZh = '强碱过量区（溶液 pH 由过量 OH⁻ 主导）';
  } else {
    phaseNoteZh = '中间过渡区';
  }

  return {
    vBaseMl: Math.round(vBaseMl * 100) / 100,
    pH: Math.round(pH * 100) / 100,
    dpHdV: Math.round(dpHdV * 100) / 100,
    bufferCapacityBeta: Math.round(Math.min(2.0, bufferCapacityBeta) * 10000) / 10000,
    alphaFractions,
    indicatorHex,
    indicatorLabelZh,
    phaseNoteZh,
  };
}

export function buildAcidPresetFromGraph(
  graph: ChemGraph,
  title = '当前画布分子'
): AcidPreset | null {
  if (!graph || graph.atoms.length === 0) return null;
  const rep = predictPkaAndMicrospecies(graph);
  const pkas = [...rep.acidicPkas, ...rep.basicPkas]
    .filter((v) => Number.isFinite(v) && v >= -2 && v <= 15)
    .sort((a, b) => a - b)
    .slice(0, 3);
  if (pkas.length === 0) return null;
  const sum = computeSummary(graph);
  return {
    id: `canvas-${sum.formula}`,
    name: `${title} (${pkas.length} 级解离)`,
    formula: sum.formula,
    strong: pkas[0] < 0,
    pKas: pkas[0] < 0 ? [] : pkas,
  };
}
