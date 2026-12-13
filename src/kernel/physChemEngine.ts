/**
 * 本科物理化学与分析化学精确数值求解器（纯离线）
 * 1. 热力学与动力学：ΔG°(T) = ΔH° - TΔS°、平衡常数 K_eq(T)、Arrhenius k(T)、Eyring 过渡态速率常数
 * 2. 酸碱滴定与缓冲曲线：基于严格电荷守恒方程的二分法精确求解（支持强酸、一元弱酸、多元弱酸如 H3PO4）
 */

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
