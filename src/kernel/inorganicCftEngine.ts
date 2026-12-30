/**
 * Thin TS bridge over pure-Rust `crates/chem-core/src/cft.rs` (Crystal Field Theory).
 */
import { computeCftAnalysisWasmSync } from './chemCoreWasm';

export type ComplexGeometry = 'octahedral' | 'tetrahedral' | 'square_planar';

export interface MetalIonSpec {
  id: string;
  label: string;
  dElectrons: number;
  baseDeltaOCm1: number;
  pairingEnergyCm1: number;
}

export interface LigandSpec {
  id: string;
  formula: string;
  nameZh: string;
  fieldFactor: number;
  strength: '弱场' | '中场' | '强场';
}

export interface CftOrbitalLevel {
  label: string;
  orbitals: string[];
  energyRelDeltaO: number;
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

export function computeCftAnalysis(
  metal: MetalIonSpec,
  ligand: LigandSpec,
  geometry: ComplexGeometry
): CftResult {
  const res = computeCftAnalysisWasmSync({
    dElectrons: metal.dElectrons,
    baseDeltaOCm1: metal.baseDeltaOCm1,
    pairingEnergyCm1: metal.pairingEnergyCm1,
    fieldFactor: ligand.fieldFactor,
    geometry,
  }) as CftResult | null;
  if (res) return res;
  return {
    geometry,
    deltaCm1: Math.round(metal.baseDeltaOCm1 * ligand.fieldFactor),
    deltaKjMol: 0,
    pairingEnergyCm1: metal.pairingEnergyCm1,
    spinState: '唯一构型',
    spinForbidden: false,
    configNotation: `d^${metal.dElectrons}`,
    unpairedElectrons: 0,
    magneticMomentBM: 0,
    cfseDeltaUnits: 0,
    cfseKjMol: 0,
    pairingPenaltyCount: 0,
    netCfseWithPairingKjMol: 0,
    cfseFormulaText: '0 Δ_o',
    jahnTeller: '无',
    lambdaAbsNm: null,
    absorbedColor: '无 d–d 跃迁',
    observedColorName: '无色 / 白色',
    observedColorHex: '#e2e8f0',
    levels: [],
  };
}
