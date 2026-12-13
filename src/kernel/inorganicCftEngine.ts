/**
 * 本科无机化学：晶体场理论 (CFT) 与过渡金属配合物电子结构/颜色/磁矩模拟器（纯离线）
 * 计算 Δ_o / Δ_t、高低自旋判定、CFSE 晶体场稳定化能、仅自旋磁矩 μ_eff = √(n(n+2)) μ_B、
 * 吸收波长 λ_abs 与互补显色、以及 Jahn–Teller 畸变预测。
 */

export type ComplexGeometry = 'octahedral' | 'tetrahedral' | 'square_planar';

export interface MetalIonSpec {
  id: string;
  label: string;
  dElectrons: number;
  baseDeltaOCm1: number; // aqua complex [M(H2O)6]^n+ baseline Δ_o (cm^-1)
  pairingEnergyCm1: number; // typical electron pairing energy P (cm^-1)
}

export interface LigandSpec {
  id: string;
  formula: string;
  nameZh: string;
  fieldFactor: number; // relative to H2O = 1.00 in spectrochemical series
  strength: '弱场' | '中场' | '强场';
}

export const METAL_IONS: MetalIonSpec[] = [
  { id: 'ti3', label: 'Ti³⁺ (d¹)', dElectrons: 1, baseDeltaOCm1: 20300, pairingEnergyCm1: 16000 },
  { id: 'v3', label: 'V³⁺ (d²)', dElectrons: 2, baseDeltaOCm1: 17850, pairingEnergyCm1: 18000 },
  { id: 'cr3', label: 'Cr³⁺ (d³)', dElectrons: 3, baseDeltaOCm1: 17400, pairingEnergyCm1: 20400 },
  { id: 'mn2', label: 'Mn²⁺ (d⁵)', dElectrons: 5, baseDeltaOCm1: 8500, pairingEnergyCm1: 25500 },
  { id: 'fe2', label: 'Fe²⁺ (d⁶)', dElectrons: 6, baseDeltaOCm1: 10400, pairingEnergyCm1: 17600 },
  { id: 'fe3', label: 'Fe³⁺ (d⁵)', dElectrons: 5, baseDeltaOCm1: 13700, pairingEnergyCm1: 30000 },
  { id: 'co2', label: 'Co²⁺ (d⁷)', dElectrons: 7, baseDeltaOCm1: 9300, pairingEnergyCm1: 22500 },
  { id: 'co3', label: 'Co³⁺ (d⁶)', dElectrons: 6, baseDeltaOCm1: 18200, pairingEnergyCm1: 21000 },
  { id: 'ni2', label: 'Ni²⁺ (d⁸)', dElectrons: 8, baseDeltaOCm1: 8500, pairingEnergyCm1: 19000 },
  { id: 'cu2', label: 'Cu²⁺ (d⁹)', dElectrons: 9, baseDeltaOCm1: 12600, pairingEnergyCm1: 20000 },
];

export const SPECTROCHEMICAL_LIGANDS: LigandSpec[] = [
  { id: 'i', formula: 'I⁻', nameZh: '碘离子', fieldFactor: 0.72, strength: '弱场' },
  { id: 'br', formula: 'Br⁻', nameZh: '溴离子', fieldFactor: 0.76, strength: '弱场' },
  { id: 'cl', formula: 'Cl⁻', nameZh: '氯离子', fieldFactor: 0.80, strength: '弱场' },
  { id: 'f', formula: 'F⁻', nameZh: '氟离子', fieldFactor: 0.90, strength: '弱场' },
  { id: 'h2o', formula: 'H₂O', nameZh: '水', fieldFactor: 1.00, strength: '中场' },
  { id: 'nh3', formula: 'NH₃', nameZh: '氨', fieldFactor: 1.25, strength: '中场' },
  { id: 'en', formula: 'en', nameZh: '乙二胺', fieldFactor: 1.32, strength: '强场' },
  { id: 'no2', formula: 'NO₂⁻', nameZh: '硝基', fieldFactor: 1.50, strength: '强场' },
  { id: 'cn', formula: 'CN⁻', nameZh: '氰根', fieldFactor: 1.90, strength: '强场' },
  { id: 'co', formula: 'CO', nameZh: '一氧化碳', fieldFactor: 2.15, strength: '强场' },
];

export interface CftResult {
  geometry: ComplexGeometry;
  deltaCm1: number;
  deltaKjMol: number;
  pairingEnergyCm1: number;
  spinState: '高自旋 (High-Spin)' | '低自旋 (Low-Spin)' | '唯一构型';
  configNotation: string;
  unpairedElectrons: number;
  magneticMomentBM: number;
  cfseDeltaUnits: number;
  cfseKjMol: number;
  jahnTeller: '强畸变' | '弱畸变' | '无';
  lambdaAbsNm: number | null;
  absorbedColor: string;
  observedColorName: string;
  observedColorHex: string;
}

function wavelengthToComplementaryColor(nm: number | null, dElectrons: number): {
  absorbed: string;
  observedName: string;
  hex: string;
} {
  if (dElectrons === 0 || dElectrons === 10 || nm === null) {
    return { absorbed: '无 d–d 跃迁', observedName: '无色 / 白色', hex: '#e2e8f0' };
  }
  if (nm < 380) {
    return { absorbed: `紫外 (${nm.toFixed(0)} nm)`, observedName: '无色 / 极浅黄', hex: '#fef9c3' };
  }
  if (nm < 435) {
    return { absorbed: `紫光 (${nm.toFixed(0)} nm)`, observedName: '黄绿色 / 柠檬黄', hex: '#bef264' };
  }
  if (nm < 480) {
    return { absorbed: `蓝光 (${nm.toFixed(0)} nm)`, observedName: '橙黄色', hex: '#fb923c' };
  }
  if (nm < 495) {
    return { absorbed: `青蓝光 (${nm.toFixed(0)} nm)`, observedName: '红橙色', hex: '#f87171' };
  }
  if (nm < 560) {
    return { absorbed: `绿光 (${nm.toFixed(0)} nm)`, observedName: '紫红色 / 玫瑰红', hex: '#e879f9' };
  }
  if (nm < 580) {
    return { absorbed: `黄绿光 (${nm.toFixed(0)} nm)`, observedName: '紫色', hex: '#a78bfa' };
  }
  if (nm < 605) {
    return { absorbed: `黄光 (${nm.toFixed(0)} nm)`, observedName: '深蓝色', hex: '#3b82f6' };
  }
  if (nm < 650) {
    return { absorbed: `橙光 (${nm.toFixed(0)} nm)`, observedName: '天蓝色 / 蓝绿色', hex: '#38bdf8' };
  }
  if (nm <= 760) {
    return { absorbed: `红光 (${nm.toFixed(0)} nm)`, observedName: '翠绿色', hex: '#34d399' };
  }
  return { absorbed: `近红外 (${nm.toFixed(0)} nm)`, observedName: '极浅色 / 淡绿', hex: '#d1fae5' };
}

export function computeCftAnalysis(
  metal: MetalIonSpec,
  ligand: LigandSpec,
  geometry: ComplexGeometry
): CftResult {
  const d = metal.dElectrons;
  const deltaO = metal.baseDeltaOCm1 * ligand.fieldFactor;
  const deltaCm1 =
    geometry === 'octahedral'
      ? deltaO
      : geometry === 'tetrahedral'
        ? (4 / 9) * deltaO
        : 1.3 * deltaO;
  // 1 cm^-1 ≈ 0.0119627 kJ/mol
  const deltaKjMol = deltaCm1 * 0.0119627;

  let spinState: CftResult['spinState'] = '唯一构型';
  let unpaired = 0;
  let cfseUnits = 0;
  let configNotation = '';
  let jahnTeller: CftResult['jahnTeller'] = '无';

  if (geometry === 'octahedral') {
    const isLowSpin = d >= 4 && d <= 7 && deltaCm1 > metal.pairingEnergyCm1;
    if (d >= 4 && d <= 7) {
      spinState = isLowSpin ? '低自旋 (Low-Spin)' : '高自旋 (High-Spin)';
    }
    let t2g = 0;
    let eg = 0;
    if (d <= 3) {
      t2g = d;
      unpaired = d;
    } else if (d >= 8) {
      t2g = 6;
      eg = d - 6;
      unpaired = 10 - d;
    } else if (isLowSpin) {
      t2g = Math.min(6, d);
      eg = Math.max(0, d - 6);
      unpaired = t2g < 6 ? 6 - t2g : eg;
    } else {
      t2g = d <= 5 ? 3 : d - 2;
      eg = d <= 5 ? d - 3 : 2;
      unpaired = d <= 5 ? d : 10 - d;
    }
    cfseUnits = -0.4 * t2g + 0.6 * eg;
    configNotation = `t₂g^${t2g} eg^${eg}`;
    if (eg === 1 || eg === 3) {
      jahnTeller = '强畸变';
    } else if (t2g === 1 || t2g === 2 || t2g === 4 || t2g === 5) {
      jahnTeller = '弱畸变';
    }
  } else if (geometry === 'tetrahedral') {
    // Tetrahedral Δ_t = 4/9 Δ_o is almost always < P -> High-spin
    spinState = d >= 3 && d <= 6 ? '高自旋 (High-Spin)' : '唯一构型';
    const e = d <= 2 ? d : d <= 5 ? 2 : d <= 7 ? d - 3 : 4;
    const t2 = d - e;
    unpaired = d <= 5 ? d : 10 - d;
    cfseUnits = -0.6 * e + 0.4 * t2;
    configNotation = `e^${e} t₂^${t2}`;
    if (t2 === 1 || t2 === 2 || t2 === 4 || t2 === 5) {
      jahnTeller = '弱畸变';
    } else if (e === 1 || e === 3) {
      jahnTeller = '弱畸变';
    }
  } else {
    // Square planar (D4h, low-spin filling across orbital levels in Δ_o units):
    // (dxz, dyz): -0.514 Δ_o (deg 2), dz²: -0.428 Δ_o, dxy: +0.228 Δ_o, dx²-y²: +1.228 Δ_o
    // Note: deltaCm1 = 1.3 * Δ_o, so we express cfseUnits in Δ_sp (= Δ / 1.3) so cfseUnits * deltaKjMol == exact CFSE in kJ/mol.
    spinState = d >= 4 && d <= 8 ? '低自旋 (Low-Spin)' : '唯一构型';
    const nXzYz = Math.min(4, d);
    const nZ2 = Math.min(2, Math.max(0, d - 4));
    const nXy = Math.min(2, Math.max(0, d - 6));
    const nX2Y2 = Math.min(2, Math.max(0, d - 8));
    // Hund's rule within degenerate (dxz, dyz) pair
    const unpairedXzYz = nXzYz <= 2 ? nXzYz : 4 - nXzYz;
    const unpairedZ2 = nZ2 === 1 ? 1 : 0;
    const unpairedXy = nXy === 1 ? 1 : 0;
    const unpairedX2Y2 = nX2Y2 === 1 ? 1 : 0;
    unpaired = unpairedXzYz + unpairedZ2 + unpairedXy + unpairedX2Y2;
    const cfseInDeltaO =
      -0.514 * nXzYz - 0.428 * nZ2 + 0.228 * nXy + 1.228 * nX2Y2;
    cfseUnits = cfseInDeltaO / 1.3;
    configNotation = `(dxz,dyz)^${nXzYz} (dz²)^${nZ2} (dxy)^${nXy} (dx²-y²)^${nX2Y2}`;
    if (nXzYz === 1 || nXzYz === 3) {
      jahnTeller = '弱畸变';
    }
  }

  const magneticMomentBM = Math.sqrt(unpaired * (unpaired + 2));
  const cfseKjMol = cfseUnits * deltaKjMol;
  const lambdaAbsNm = deltaCm1 > 0 && d > 0 && d < 10 ? 1e7 / deltaCm1 : null;
  const color = wavelengthToComplementaryColor(lambdaAbsNm, d);

  return {
    geometry,
    deltaCm1: Number(deltaCm1.toFixed(0)),
    deltaKjMol: Number(deltaKjMol.toFixed(1)),
    pairingEnergyCm1: metal.pairingEnergyCm1,
    spinState,
    configNotation,
    unpairedElectrons: unpaired,
    magneticMomentBM: Number(magneticMomentBM.toFixed(2)),
    cfseDeltaUnits: Number(cfseUnits.toFixed(2)),
    cfseKjMol: Number(cfseKjMol.toFixed(1)),
    jahnTeller,
    lambdaAbsNm: lambdaAbsNm ? Number(lambdaAbsNm.toFixed(0)) : null,
    absorbedColor: color.absorbed,
    observedColorName: color.observedName,
    observedColorHex: color.hex,
  };
}
