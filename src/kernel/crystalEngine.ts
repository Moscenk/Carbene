/**
 * 晶体学 CIF 解析、超胞/配位多面体构建与离线粉末 X 射线衍射 (XRD) 模拟引擎
 * 核心解析、对称群展开、凸包多面体与 XRD 计算已下沉至纯 Rust `chem-core::crystal`（WASM 单一事实来源）。
 */
import rawCrystalPresets from '../data/crystal_presets.json';
import {
  buildCrystalSupercellWasmSync,
  parseCifTextWasmSync,
  simulatePowderXrdWasmSync,
} from './chemCoreWasm';

export interface CifAsymmetricSite {
  label: string;
  element: string;
  fx: number;
  fy: number;
  fz: number;
  occupancy: number;
}

export interface ParsedCrystal {
  name: string;
  formula: string;
  spaceGroup: string;
  a: number;
  b: number;
  c: number;
  alpha: number;
  beta: number;
  gamma: number;
  volumeA3: number;
  densityGcm3: number;
  symOps: string[];
  asymmetricSites: CifAsymmetricSite[];
  unitCellAtoms: CrystalAtom[];
}

export interface CrystalAtom {
  index: number;
  element: string;
  label: string;
  fx: number;
  fy: number;
  fz: number;
  x: number;
  y: number;
  z: number;
  occupancy: number;
}

export interface CrystalBond {
  from: number;
  to: number;
  lengthA: number;
}

export interface CoordinationPolyhedron {
  centerIndex: number;
  centerElement: string;
  ligandIndices: number[];
  cn: number;
  meanBondLengthA: number;
  colorHex: string;
  faces: Array<[number, number, number]>;
}

export interface CrystalSupercell {
  crystal: ParsedCrystal;
  na: number;
  nb: number;
  nc: number;
  atoms: CrystalAtom[];
  bonds: CrystalBond[];
  polyhedra: CoordinationPolyhedron[];
  cellEdges: Array<{ start: [number, number, number]; end: [number, number, number] }>;
  axes: {
    origin: [number, number, number];
    aVec: [number, number, number];
    bVec: [number, number, number];
    cVec: [number, number, number];
  };
  coordinationStats: Array<{ element: string; cn: number; meanDistA: number }>;
}

export interface XrdReflection {
  h: number;
  k: number;
  l: number;
  hklLabel: string;
  twoTheta: number;
  dSpacingA: number;
  relIntensity: number;
  multiplicity: number;
}

export interface PowderXrdResult {
  wavelengthA: number;
  sourceLabel: string;
  reflections: XrdReflection[];
  curve: Array<{ twoTheta: number; intensity: number }>;
}

export const XRD_SOURCES: Array<{ id: string; label: string; wavelengthA: number }> = [
  { id: 'CuKa', label: 'Cu Kα (1.5406 Å)', wavelengthA: 1.5406 },
  { id: 'MoKa', label: 'Mo Kα (0.7107 Å)', wavelengthA: 0.7107 },
  { id: 'CoKa', label: 'Co Kα (1.7890 Å)', wavelengthA: 1.789 },
];

export function fracToCartMatrix(
  a: number,
  b: number,
  c: number,
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number
): [[number, number, number], [number, number, number], [number, number, number]] {
  const rad = Math.PI / 180;
  const cosA = Math.cos(alphaDeg * rad);
  const cosB = Math.cos(betaDeg * rad);
  const cosG = Math.cos(gammaDeg * rad);
  const sinG = Math.max(1e-6, Math.sin(gammaDeg * rad));
  const cx = c * cosB;
  const cy = (c * (cosA - cosB * cosG)) / sinG;
  const cz = Math.sqrt(Math.max(1e-8, c * c - cx * cx - cy * cy));
  return [
    [a, b * cosG, cx],
    [0, b * sinG, cy],
    [0, 0, cz],
  ];
}

export function parseCifText(cifText: string, fallbackName = 'Custom CIF'): ParsedCrystal {
  const res = parseCifTextWasmSync(cifText, fallbackName) as ParsedCrystal | null;
  if (!res) {
    throw new Error('CIF 解析失败（需先初始化 Rust chem-core WASM 内核）');
  }
  return res;
}

export function buildCrystalSupercell(
  crystal: ParsedCrystal,
  na = 1,
  nb = 1,
  nc = 1
): CrystalSupercell {
  const res = buildCrystalSupercellWasmSync(crystal, na, nb, nc) as CrystalSupercell | null;
  if (!res) {
    throw new Error('超胞构建失败（需先初始化 Rust chem-core WASM 内核）');
  }
  return res;
}

export function supercellToXyz(supercell: CrystalSupercell): string {
  const lines = [
    String(supercell.atoms.length),
    `${supercell.crystal.name} (${supercell.na}x${supercell.nb}x${supercell.nc})`,
  ];
  for (const at of supercell.atoms) {
    lines.push(`${at.element} ${at.x.toFixed(5)} ${at.y.toFixed(5)} ${at.z.toFixed(5)}`);
  }
  return lines.join('\n');
}

export function simulatePowderXrd(
  crystal: ParsedCrystal,
  options: {
    wavelengthA?: number;
    sourceLabel?: string;
    twoThetaMin?: number;
    twoThetaMax?: number;
    fwhmDeg?: number;
  } = {}
): PowderXrdResult {
  const wavelengthA = options.wavelengthA ?? 1.5406;
  const sourceLabel = options.sourceLabel ?? 'Cu Kα (1.5406 Å)';
  const ttMin = options.twoThetaMin ?? 10;
  const ttMax = options.twoThetaMax ?? 90;
  const fwhmDeg = options.fwhmDeg ?? 0.35;
  const res = simulatePowderXrdWasmSync(
    crystal,
    wavelengthA,
    sourceLabel,
    ttMin,
    ttMax,
    fwhmDeg
  ) as PowderXrdResult | null;
  if (!res) {
    throw new Error('XRD 模拟失败（需先初始化 Rust chem-core WASM 内核）');
  }
  return res;
}

export interface CrystalPreset {
  id: string;
  titleZh: string;
  categoryZh: string;
  descriptionZh: string;
  cifText: string;
}

export const CRYSTAL_PRESETS: CrystalPreset[] =
  rawCrystalPresets as unknown as CrystalPreset[];
