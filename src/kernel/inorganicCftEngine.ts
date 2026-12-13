/**
 * 本科无机化学：晶体场理论 (CFT) 与过渡金属配合物电子结构/显色/磁矩模拟器（纯离线）
 * - 支持八面体 (O_h)、四面体 (T_d)、平面四方 (D_4h) 构型与完整 d 轨道能级分裂数据（含每轨道自旋箭头排布）
 * - 计算 Δ、高低自旋判定、CFSE 与成对能代价 (+mP)、仅自旋磁矩 μ_eff = √(n(n+2)) μ_B
 * - 基于可见光高斯吸收带透射谱积分合成真实溶液互补色，显式识别 d⁵ 高自旋禁阻极浅色与 Cu²⁺ 宽带红尾天蓝色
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

export interface CftOrbitalLevel {
  label: string;
  orbitals: string[];
  /** Relative energy in Δ_o units (for consistent barycenter diagram) */
  energyRelDeltaO: number;
  /** Number of electrons in each degenerate orbital slot (0, 1, or 2) */
  slotElectrons: number[];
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
  spinForbidden: boolean;
  configNotation: string;
  unpairedElectrons: number;
  magneticMomentBM: number;
  cfseDeltaUnits: number;
  cfseKjMol: number;
  pairingPenaltyCount: number;
  netCfseWithPairingKjMol: number;
  cfseFormulaText: string;
  jahnTeller: '强畸变' | '弱畸变' | '无';
  lambdaAbsNm: number | null;
  absorbedColor: string;
  observedColorName: string;
  observedColorHex: string;
  levels: CftOrbitalLevel[];
}

function fillDegenerateSlots(slotCount: number, electrons: number): number[] {
  const slots = new Array(slotCount).fill(0);
  let rem = electrons;
  // Hund's rule: first place 1 spin-up electron in each orbital, then pair
  for (let i = 0; i < slotCount && rem > 0; i++) {
    slots[i] += 1;
    rem -= 1;
  }
  for (let i = 0; i < slotCount && rem > 0; i++) {
    slots[i] += 1;
    rem -= 1;
  }
  return slots;
}

/**
 * 连续高斯吸收带可见光透射积分（380..760 nm）：
 * - 对强 Jahn–Teller 畸变（如 d⁹ Cu²⁺ 中心 794 nm），吸收带显著宽化（σ ≈ 105 nm），红光尾带吸收自然产生经典天蓝色；
 * - 对高自旋 d⁵（如 Mn²⁺、Fe³⁺），全部 d–d 跃迁均自旋禁阻（ε ≈ 0.01），呈极淡粉/几乎无色。
 */
function synthesizeSolutionColor(
  nm: number | null,
  dElectrons: number,
  spinForbidden: boolean,
  jahnTeller: CftResult['jahnTeller']
): {
  absorbed: string;
  observedName: string;
  hex: string;
} {
  if (dElectrons === 0 || dElectrons === 10 || nm === null) {
    return { absorbed: '无 d–d 跃迁', observedName: '无色 / 白色', hex: '#e2e8f0' };
  }
  if (spinForbidden) {
    return {
      absorbed: `自旋禁阻 (${nm.toFixed(0)} nm，极弱)`,
      observedName: '极浅粉 / 近无色（自旋禁阻）',
      hex: '#fce7f3',
    };
  }

  // 高斯吸收带半宽（nm）与峰值吸光度
  const sigmaNm = jahnTeller === '强畸变' ? 105 : 68;
  const peakAbs = jahnTeller === '强畸变' ? 1.15 : 1.05;

  // 简化平滑 CIE RGB 响应曲线（380..760 nm）
  let sumR = 0,
    sumG = 0,
    sumB = 0;
  let refR = 0,
    refG = 0,
    refB = 0;
  for (let lam = 380; lam <= 760; lam += 5) {
    const rResp =
      Math.exp(-0.5 * Math.pow((lam - 605) / 48, 2)) +
      0.22 * Math.exp(-0.5 * Math.pow((lam - 442) / 22, 2));
    const gResp = Math.exp(-0.5 * Math.pow((lam - 540) / 46, 2));
    const bResp = Math.exp(-0.5 * Math.pow((lam - 452) / 34, 2));

    const d = (lam - nm) / sigmaNm;
    const absorb = peakAbs * Math.exp(-0.5 * d * d);
    const trans = Math.pow(10, -absorb);

    sumR += rResp * trans;
    sumG += gResp * trans;
    sumB += bResp * trans;
    refR += rResp;
    refG += gResp;
    refB += bResp;
  }

  // 归一化透射率并轻度提亮以模拟稀溶液透光观感
  let r = Math.min(1, Math.max(0, sumR / refR));
  let g = Math.min(1, Math.max(0, sumG / refG));
  let b = Math.min(1, Math.max(0, sumB / refB));
  const maxC = Math.max(r, g, b, 0.01);
  // 保持适度亮度与饱和度
  const boost = 0.94 / maxC;
  r = Math.min(1, Math.pow(r * boost, 0.72));
  g = Math.min(1, Math.pow(g * boost, 0.72));
  b = Math.min(1, Math.pow(b * boost, 0.72));

  const toHex = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  const hex = `#${toHex(r)}${toHex(g)}${toHex(b)}`;

  // 吸收波段描述
  const absorbed =
    nm < 380
      ? `紫外 (${nm.toFixed(0)} nm)`
      : nm < 435
        ? `紫光 (${nm.toFixed(0)} nm)`
        : nm < 480
          ? `蓝光 (${nm.toFixed(0)} nm)`
          : nm < 495
            ? `青蓝光 (${nm.toFixed(0)} nm)`
            : nm < 560
              ? `绿光 (${nm.toFixed(0)} nm)`
              : nm < 580
                ? `黄绿光 (${nm.toFixed(0)} nm)`
                : nm < 605
                  ? `黄光 (${nm.toFixed(0)} nm)`
                  : nm < 650
                    ? `橙光 (${nm.toFixed(0)} nm)`
                    : nm <= 760
                      ? `红光 (${nm.toFixed(0)} nm)`
                      : jahnTeller === '强畸变'
                        ? `近红外–红光宽带 (${nm.toFixed(0)} nm)`
                        : `近红外 (${nm.toFixed(0)} nm)`;

  // 从合成 RGB 计算色相与饱和度命名
  const minC = Math.min(r, g, b);
  const sat = (Math.max(r, g, b) - minC) / Math.max(r, g, b, 1e-4);
  let observedName = '极浅色 / 近无色';
  if (sat >= 0.14) {
    let hue = 0;
    const delta = Math.max(r, g, b) - minC;
    if (r >= g && r >= b) hue = 60 * (((g - b) / delta + 6) % 6);
    else if (g >= r && g >= b) hue = 60 * ((b - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);

    if (hue < 25 || hue >= 335) observedName = '红橙色 / 玫瑰红';
    else if (hue < 52) observedName = '橙黄色';
    else if (hue < 78) observedName = '柠檬黄 / 黄绿色';
    else if (hue < 155) observedName = '翠绿色 / 浅绿色';
    else if (hue < 195) observedName = '蓝绿色 / 天蓝色';
    else if (hue < 245) observedName = '天蓝色 / 蔚蓝色';
    else if (hue < 290) observedName = '蓝紫色 / 紫色';
    else observedName = '紫红色 / 玫瑰紫';
  } else if (nm > 760 && jahnTeller === '强畸变') {
    observedName = '天蓝色';
  }

  return { absorbed, observedName, hex };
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
  const CM1_TO_KJ = 0.0119627;
  const deltaKjMol = deltaCm1 * CM1_TO_KJ;
  const pairingKjMol = metal.pairingEnergyCm1 * CM1_TO_KJ;

  let spinState: CftResult['spinState'] = '唯一构型';
  let unpaired = 0;
  let cfseUnits = 0;
  let pairingPenaltyCount = 0;
  let configNotation = '';
  let jahnTeller: CftResult['jahnTeller'] = '无';
  let levels: CftOrbitalLevel[] = [];

  // Free-ion Hund ground state pairs (for computing extra pairing penalty mP)
  const freeIonPairs = Math.max(0, d - 5);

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
    const t2gSlots = fillDegenerateSlots(3, t2g);
    const egSlots = fillDegenerateSlots(2, eg);
    const totalPairs =
      t2gSlots.filter((x) => x === 2).length + egSlots.filter((x) => x === 2).length;
    pairingPenaltyCount = Math.max(0, totalPairs - freeIonPairs);
    cfseUnits = -0.4 * t2g + 0.6 * eg;
    configNotation = `t₂g^${t2g} eg^${eg}`;
    if (eg === 1 || eg === 3) {
      jahnTeller = '强畸变';
    } else if (t2g === 1 || t2g === 2 || t2g === 4 || t2g === 5) {
      jahnTeller = '弱畸变';
    }
    levels = [
      { label: 'e_g', orbitals: ['dz²', 'dx²-y²'], energyRelDeltaO: 0.6, slotElectrons: egSlots },
      { label: 't₂g', orbitals: ['dxy', 'dxz', 'dyz'], energyRelDeltaO: -0.4, slotElectrons: t2gSlots },
    ];
  } else if (geometry === 'tetrahedral') {
    spinState = d >= 3 && d <= 6 ? '高自旋 (High-Spin)' : '唯一构型';
    const e = d <= 2 ? d : d <= 5 ? 2 : d <= 7 ? d - 3 : 4;
    const t2 = d - e;
    const eSlots = fillDegenerateSlots(2, e);
    const t2Slots = fillDegenerateSlots(3, t2);
    unpaired = d <= 5 ? d : 10 - d;
    cfseUnits = -0.6 * e + 0.4 * t2;
    configNotation = `e^${e} t₂^${t2}`;
    if (t2 === 1 || t2 === 2 || t2 === 4 || t2 === 5 || e === 1 || e === 3) {
      jahnTeller = '弱畸变';
    }
    levels = [
      { label: 't₂', orbitals: ['dxy', 'dxz', 'dyz'], energyRelDeltaO: (4 / 9) * 0.4, slotElectrons: t2Slots },
      { label: 'e', orbitals: ['dz²', 'dx²-y²'], energyRelDeltaO: -(4 / 9) * 0.6, slotElectrons: eSlots },
    ];
  } else {
    // Square planar (D4h, low-spin filling across orbital levels in Δ_o units):
    // (dxz, dyz): -0.514 Δ_o (deg 2), dz²: -0.428 Δ_o, dxy: +0.228 Δ_o, dx²-y²: +1.228 Δ_o
    spinState = d >= 4 && d <= 8 ? '低自旋 (Low-Spin)' : '唯一构型';
    const nXzYz = Math.min(4, d);
    const nZ2 = Math.min(2, Math.max(0, d - 4));
    const nXy = Math.min(2, Math.max(0, d - 6));
    const nX2Y2 = Math.min(2, Math.max(0, d - 8));
    const xzYzSlots = fillDegenerateSlots(2, nXzYz);
    const z2Slots = fillDegenerateSlots(1, nZ2);
    const xySlots = fillDegenerateSlots(1, nXy);
    const x2y2Slots = fillDegenerateSlots(1, nX2Y2);
    const allSlots = [...xzYzSlots, ...z2Slots, ...xySlots, ...x2y2Slots];
    unpaired = allSlots.filter((x) => x === 1).length;
    const totalPairs = allSlots.filter((x) => x === 2).length;
    pairingPenaltyCount = Math.max(0, totalPairs - freeIonPairs);
    const cfseInDeltaO =
      -0.514 * nXzYz - 0.428 * nZ2 + 0.228 * nXy + 1.228 * nX2Y2;
    cfseUnits = cfseInDeltaO / 1.3;
    configNotation = `(dxz,dyz)^${nXzYz} (dz²)^${nZ2} (dxy)^${nXy} (dx²-y²)^${nX2Y2}`;
    if (nXzYz === 1 || nXzYz === 3) {
      jahnTeller = '弱畸变';
    }
    levels = [
      { label: 'dx²-y²', orbitals: ['dx²-y²'], energyRelDeltaO: 1.228, slotElectrons: x2y2Slots },
      { label: 'dxy', orbitals: ['dxy'], energyRelDeltaO: 0.228, slotElectrons: xySlots },
      { label: 'dz²', orbitals: ['dz²'], energyRelDeltaO: -0.428, slotElectrons: z2Slots },
      { label: 'dxz,dyz', orbitals: ['dxz', 'dyz'], energyRelDeltaO: -0.514, slotElectrons: xzYzSlots },
    ];
  }

  const spinForbidden = d === 5 && unpaired === 5;
  const magneticMomentBM = Math.sqrt(unpaired * (unpaired + 2));
  const cfseKjMol = cfseUnits * deltaKjMol;
  const netCfseWithPairingKjMol = cfseKjMol + pairingPenaltyCount * pairingKjMol;
  const deltaSym = geometry === 'octahedral' ? 'Δ_o' : geometry === 'tetrahedral' ? 'Δ_t' : 'Δ_sp';
  const cfseFormulaText =
    pairingPenaltyCount > 0
      ? `${cfseUnits.toFixed(2)} ${deltaSym} + ${pairingPenaltyCount}P`
      : `${cfseUnits.toFixed(2)} ${deltaSym}`;

  const lambdaAbsNm = deltaCm1 > 0 && d > 0 && d < 10 ? 1e7 / deltaCm1 : null;
  const color = synthesizeSolutionColor(lambdaAbsNm, d, spinForbidden, jahnTeller);

  return {
    geometry,
    deltaCm1: Number(deltaCm1.toFixed(0)),
    deltaKjMol: Number(deltaKjMol.toFixed(1)),
    pairingEnergyCm1: metal.pairingEnergyCm1,
    spinState,
    spinForbidden,
    configNotation,
    unpairedElectrons: unpaired,
    magneticMomentBM: Number(magneticMomentBM.toFixed(2)),
    cfseDeltaUnits: Number(cfseUnits.toFixed(2)),
    cfseKjMol: Number(cfseKjMol.toFixed(1)),
    pairingPenaltyCount,
    netCfseWithPairingKjMol: Number(netCfseWithPairingKjMol.toFixed(1)),
    cfseFormulaText,
    jahnTeller,
    lambdaAbsNm: lambdaAbsNm ? Number(lambdaAbsNm.toFixed(0)) : null,
    absorbedColor: color.absorbed,
    observedColorName: color.observedName,
    observedColorHex: color.hex,
    levels,
  };
}
