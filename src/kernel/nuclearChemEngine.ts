/**
 * Carbene 第一性原理核化学与核素衰变引擎（Nuclear Chemistry Engine）
 *
 * 与化学反应引擎严格解耦：
 *  - 化学反应引擎维持严格逐元素原子守恒；
 *  - 核反应遵循核子数（质量数 A）守恒、电荷数（原子序数 Z）守恒及质能方程 Q = Δm·c²。
 *
 * 数据层次：
 *  - L1：精编 IAEA AME2020 / NUBASE2020 原子质量（u）与衰变链/半衰期表（~110 个关键核素 + 基本粒子）；
 *  - L2：任意核素 (Z, A) 的 Bethe–Weizsäcker 半经验质量公式（SEMF）连续外推与衰变模式热力学判定。
 */

import { elementByNum } from './localKernel';
import { PERIODIC_ELEMENTS } from '../data/periodicTableData';
import type { AtomNode, CanvasNode, ChemGraph, ReactionEdge } from './types';

const ELEMENT_EN_BY_Z = new Map<number, string>(
  PERIODIC_ELEMENTS.map((el) => [el.z, el.enName.toLowerCase()])
);

export interface SubatomicParticleMeta {
  kind: NuclearParticleKind;
  symbol: string;       // 卡片左下角/SVG 展示符号：e⁻, e⁺, p⁺, n, γ, νₑ, ν̄ₑ
  nameZh: string;       // 无括号简洁中文名：电子, 正电子, 质子, 中子, γ 光子, 电子中微子, 反电子中微子
  nameEn: string;       // 规范英文名：electron, positron, proton, neutron, gamma photon, ...
  massU: number;
  formalCharge: -1 | 0 | 1;
}

const SUBATOMIC_PARTICLE_META: Record<NuclearParticleKind, SubatomicParticleMeta> = {
  electron: { kind: 'electron', symbol: 'e⁻', nameZh: '电子', nameEn: 'electron', massU: 0.000549, formalCharge: -1 },
  positron: { kind: 'positron', symbol: 'e⁺', nameZh: '正电子', nameEn: 'positron', massU: 0.000549, formalCharge: 1 },
  proton: { kind: 'proton', symbol: 'p⁺', nameZh: '质子', nameEn: 'proton', massU: 1.007276, formalCharge: 1 },
  neutron: { kind: 'neutron', symbol: 'n', nameZh: '中子', nameEn: 'neutron', massU: 1.008665, formalCharge: 0 },
  gamma: { kind: 'gamma', symbol: 'γ', nameZh: 'γ 光子', nameEn: 'gamma photon', massU: 0, formalCharge: 0 },
  neutrino: { kind: 'neutrino', symbol: 'νₑ', nameZh: '电子中微子', nameEn: 'electron neutrino', massU: 0, formalCharge: 0 },
  antineutrino: { kind: 'antineutrino', symbol: 'ν̄ₑ', nameZh: '反电子中微子', nameEn: 'electron antineutrino', massU: 0, formalCharge: 0 },
};

/** 解析任意亚原子粒子标签/原子/旧标题为规范元数据（覆盖丢失 r_group_label 的历史画布节点） */
export function resolveSubatomicParticleInfo(
  labelOrAtom: string | Pick<AtomNode, 'r_group_label' | 'superatom_label' | 'formal_charge'> | undefined,
  formalCharge = 0,
  titleHint?: string
): SubatomicParticleMeta {
  const rawLabel =
    typeof labelOrAtom === 'string'
      ? labelOrAtom.trim()
      : (labelOrAtom?.r_group_label || labelOrAtom?.superatom_label || '').trim();
  const fc = typeof labelOrAtom === 'string' || !labelOrAtom ? formalCharge : (labelOrAtom.formal_charge ?? formalCharge);
  const tHint = (titleHint ?? '').trim();

  const matchStr = (s: string): SubatomicParticleMeta | null => {
    if (!s) return null;
    if (s === 'e⁻' || s === 'e-' || s === 'β⁻' || s === 'β-' || /反电子/.test(s) === false && /^电子(?:\s|\(|$)/.test(s)) {
      if (s.includes('中微子')) return null;
      return SUBATOMIC_PARTICLE_META.electron;
    }
    if (s === 'e⁺' || s === 'e+' || s === 'β⁺' || s === 'β+' || s.includes('正电子')) {
      return SUBATOMIC_PARTICLE_META.positron;
    }
    if (s === 'p⁺' || s === 'p+' || s === 'p' || s.includes('质子')) {
      return SUBATOMIC_PARTICLE_META.proton;
    }
    if (s === 'n' || s === '¹n' || s.includes('中子')) {
      return SUBATOMIC_PARTICLE_META.neutron;
    }
    if (s === 'γ' || s === 'gamma' || s.includes('光子') || s.includes('伽马')) {
      return SUBATOMIC_PARTICLE_META.gamma;
    }
    if (s === 'ν̄ₑ' || s === 'ν̄e' || s.includes('反电子中微子') || s.includes('反中微子') || s.includes('antineutrino')) {
      return SUBATOMIC_PARTICLE_META.antineutrino;
    }
    if (s === 'νₑ' || s === 'νe' || s.includes('电子中微子') || s.includes('中微子') || s.includes('neutrino')) {
      return SUBATOMIC_PARTICLE_META.neutrino;
    }
    return null;
  };

  return (
    matchStr(rawLabel) ||
    matchStr(tHint) ||
    (fc < 0 ? SUBATOMIC_PARTICLE_META.electron : fc > 0 ? SUBATOMIC_PARTICLE_META.positron : SUBATOMIC_PARTICLE_META.neutron)
  );
}

/** 返回核素规范英文名（如 uranium-239, neptunium-239, helium-4） */
export function getNuclideEnglishName(z: number, a: number): string {
  if (z === 0 && a === 1) return 'neutron';
  if (z === 1 && a === 1) return 'protium';
  if (z === -1 && a === 0) return 'electron';
  if (z === 1 && a === 0) return 'positron';
  if (z === 0 && a === 0) return 'gamma photon';
  const base = ELEMENT_EN_BY_Z.get(z) ?? elementByNum(z)?.symbol?.toLowerCase() ?? `element-${z}`;
  return a > 0 ? `${base}-${a}` : base;
}

export const MEV_PER_U = 931.49410242;
export const KJ_MOL_PER_MEV = 96485.33212e3; // 1 MeV/atom = 9.6485e7 kJ/mol
export const M_PROTON_U = 1.007276466621;
export const M_NEUTRON_U = 1.00866491595;
export const M_ELECTRON_U = 0.000548579909;
export const M_HYDROGEN_ATOM_U = 1.00782503223;
const LN2 = Math.LN2;

export type DecayMode =
  | 'stable'
  | 'alpha'
  | 'beta_minus'
  | 'beta_plus'
  | 'ec'
  | 'it'
  | 'sf'
  | 'n'
  | 'p';

export type NuclearParticleKind =
  | 'neutron'
  | 'proton'
  | 'electron'
  | 'positron'
  | 'gamma'
  | 'neutrino'
  | 'antineutrino';

export interface CuratedNuclide {
  z: number;
  a: number;
  symbol: string;
  massU: number;
  halfLifeSec: number | null; // null = 稳定
  halfLifeText: string;
  mode: DecayMode;
  daughter?: [number, number]; // [Z', A']
  /** 伴随该衰变道退激发射的特征 γ 光子数（如 ⁶⁰Co 释放 2γ，¹³⁷Cs / ¹⁹²Ir / ¹³¹I 释放 1γ） */
  gammaCount?: number;
  category?: string;
  particleKind?: NuclearParticleKind;
}

export interface NuclideInfo {
  z: number;
  a: number;
  n: number;
  symbol: string;
  label: string; // e.g. "²³⁵U"
  plainLabel: string; // e.g. "235U"
  massU: number;
  bindingEnergyMev: number;
  bindingPerNucleonMev: number;
  halfLifeSec: number | null;
  halfLifeText: string;
  mode: DecayMode;
  modeLabelZh: string;
  daughter: [number, number] | null;
  gammaCount?: number;
  source: 'AME2020' | 'SEMF';
  category?: string;
}

const SUP_DIGITS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻',
};

export function toSuperscriptNumber(num: number): string {
  return String(num)
    .split('')
    .map((ch) => SUP_DIGITS[ch] ?? ch)
    .join('');
}

export function inferParticleKind(z: number, a: number): NuclearParticleKind | undefined {
  if (z === 0 && a === 1) return 'neutron';
  if (z === -1 && a === 0) return 'electron';
  if (z === 1 && a === 0) return 'positron';
  if (z === 0 && a === 0) return 'gamma';
  return undefined;
}

export function formatNuclideLabel(z: number, a: number, particleKind?: NuclearParticleKind): string {
  if (particleKind === 'neutron') return 'n';
  if (particleKind === 'proton') return 'p';
  if (particleKind === 'electron') return 'e⁻';
  if (particleKind === 'positron') return 'e⁺';
  if (particleKind === 'gamma') return 'γ';
  if (particleKind === 'neutrino') return 'νₑ';
  if (particleKind === 'antineutrino') return 'ν̄ₑ';
  if (z === 0 && a === 1) return 'n';
  if (z === -1 && a === 0) return 'β⁻';
  if (z === 1 && a === 0) return 'β⁺';
  if (z === 0 && a === 0) return 'γ';
  const sym = z === 1 && a === 1 ? 'p' : elementByNum(z)?.symbol || `E${z}`;
  return `${toSuperscriptNumber(a)}${sym}`;
}

export function formatNuclearTermLabel(term: Pick<NuclearTerm, 'z' | 'a' | 'particleKind' | 'label'>): string {
  if (term.label) return term.label;
  return formatNuclideLabel(term.z, term.a, term.particleKind);
}

export function decayModeLabelZh(mode: DecayMode): string {
  switch (mode) {
    case 'stable': return '稳定';
    case 'alpha': return 'α 衰变';
    case 'beta_minus': return 'β⁻ 衰变';
    case 'beta_plus': return 'β⁺ 衰变';
    case 'ec': return '电子俘获 (EC)';
    case 'it': return 'γ 衰变 (同质异能跃迁 IT)';
    case 'sf': return '自发裂变 (SF)';
    case 'n': return '中子发射';
    case 'p': return '质子发射';
  }
}

const SEC_MIN = 60;
const SEC_HR = 3600;
const SEC_DAY = 86400;
const SEC_YR = 365.25 * SEC_DAY;

/** 精编 AME2020 / NUBASE2020 关键核素原子质量与主衰变道（覆盖经典衰变链、裂变、聚变、示踪与定年） */
export const CURATED_NUCLIDES: CuratedNuclide[] = [
  // 基本粒子（原子质量等效约定，确保核反应 Δm 严格自洽）
  { z: 0, a: 1, symbol: 'n', massU: M_NEUTRON_U, halfLifeSec: 611.0, halfLifeText: '10.2 min', mode: 'beta_minus', daughter: [1, 1], category: '粒子', particleKind: 'neutron' },
  { z: 1, a: 1, symbol: 'p', massU: M_HYDROGEN_ATOM_U, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '粒子', particleKind: 'proton' },
  { z: -1, a: 0, symbol: 'e⁻', massU: M_ELECTRON_U, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '粒子', particleKind: 'electron' },
  { z: 1, a: 0, symbol: 'e⁺', massU: M_ELECTRON_U, halfLifeSec: null, halfLifeText: '湮灭前稳定', mode: 'stable', category: '粒子', particleKind: 'positron' },
  { z: 0, a: 0, symbol: 'γ', massU: 0.0, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '粒子', particleKind: 'gamma' },
  { z: 0, a: 0, symbol: 'νₑ', massU: 0.0, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '粒子', particleKind: 'neutrino' },
  { z: 0, a: 0, symbol: 'ν̄ₑ', massU: 0.0, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '粒子', particleKind: 'antineutrino' },

  // 轻核与聚变核素
  { z: 1, a: 1, symbol: 'H', massU: 1.007825, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '轻核/聚变' },
  { z: 1, a: 2, symbol: 'H', massU: 2.014102, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '轻核/聚变' },
  { z: 1, a: 3, symbol: 'H', massU: 3.016049, halfLifeSec: 12.32 * SEC_YR, halfLifeText: '12.32 y', mode: 'beta_minus', daughter: [2, 3], category: '示踪/聚变' },
  { z: 2, a: 3, symbol: 'He', massU: 3.016029, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '轻核/聚变' },
  { z: 2, a: 4, symbol: 'He', massU: 4.002603, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '轻核/聚变' },
  { z: 3, a: 6, symbol: 'Li', massU: 6.015123, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '轻核/聚变' },
  { z: 3, a: 7, symbol: 'Li', massU: 7.016003, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '轻核/聚变' },
  { z: 4, a: 8, symbol: 'Be', massU: 8.005305, halfLifeSec: 8.19e-17, halfLifeText: '8.2×10⁻¹⁷ s', mode: 'alpha', daughter: [2, 4], category: '轻核' },
  { z: 4, a: 9, symbol: 'Be', massU: 9.012183, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '轻核' },
  { z: 4, a: 10, symbol: 'Be', massU: 10.013535, halfLifeSec: 1.51e6 * SEC_YR, halfLifeText: '1.51 My', mode: 'beta_minus', daughter: [5, 10], category: '定年' },
  { z: 5, a: 10, symbol: 'B', massU: 10.012937, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '中子吸收' },
  { z: 5, a: 11, symbol: 'B', massU: 11.009305, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '轻核' },
  { z: 6, a: 11, symbol: 'C', massU: 11.011433, halfLifeSec: 20.36 * SEC_MIN, halfLifeText: '20.4 min', mode: 'beta_plus', daughter: [5, 11], category: 'PET显像' },
  { z: 6, a: 12, symbol: 'C', massU: 12.000000, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '基准' },
  { z: 6, a: 13, symbol: 'C', massU: 13.003355, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: 'NMR/示踪' },
  { z: 6, a: 14, symbol: 'C', massU: 14.003242, halfLifeSec: 5730 * SEC_YR, halfLifeText: '5730 y', mode: 'beta_minus', daughter: [7, 14], category: '定年/示踪' },
  { z: 7, a: 13, symbol: 'N', massU: 13.005739, halfLifeSec: 9.965 * SEC_MIN, halfLifeText: '9.97 min', mode: 'beta_plus', daughter: [6, 13], category: 'PET显像' },
  { z: 7, a: 14, symbol: 'N', massU: 14.003074, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 7, a: 15, symbol: 'N', massU: 15.000109, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: 'NMR/示踪' },
  { z: 8, a: 15, symbol: 'O', massU: 15.003066, halfLifeSec: 122.24, halfLifeText: '2.04 min', mode: 'beta_plus', daughter: [7, 15], category: 'PET显像' },
  { z: 8, a: 16, symbol: 'O', massU: 15.994915, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 8, a: 17, symbol: 'O', massU: 16.999132, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 8, a: 18, symbol: 'O', massU: 17.999160, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '示踪' },
  { z: 9, a: 18, symbol: 'F', massU: 18.000938, halfLifeSec: 109.77 * SEC_MIN, halfLifeText: '109.8 min', mode: 'beta_plus', daughter: [8, 18], category: 'PET显像' },
  { z: 9, a: 19, symbol: 'F', massU: 18.998403, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 11, a: 22, symbol: 'Na', massU: 21.994437, halfLifeSec: 2.602 * SEC_YR, halfLifeText: '2.60 y', mode: 'beta_plus', daughter: [10, 22], gammaCount: 1, category: '正电子/γ源' },
  { z: 11, a: 23, symbol: 'Na', massU: 22.989769, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 11, a: 24, symbol: 'Na', massU: 23.990963, halfLifeSec: 14.96 * SEC_HR, halfLifeText: '15.0 h', mode: 'beta_minus', daughter: [12, 24], gammaCount: 2, category: '示踪/γ源' },
  { z: 12, a: 24, symbol: 'Mg', massU: 23.985042, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 10, a: 22, symbol: 'Ne', massU: 21.991385, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 13, a: 27, symbol: 'Al', massU: 26.981539, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 14, a: 28, symbol: 'Si', massU: 27.976927, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 15, a: 31, symbol: 'P', massU: 30.973762, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 15, a: 32, symbol: 'P', massU: 31.973907, halfLifeSec: 14.27 * SEC_DAY, halfLifeText: '14.3 d', mode: 'beta_minus', daughter: [16, 32], category: '生物示踪' },
  { z: 16, a: 32, symbol: 'S', massU: 31.972071, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 16, a: 35, symbol: 'S', massU: 34.969032, halfLifeSec: 87.37 * SEC_DAY, halfLifeText: '87.4 d', mode: 'beta_minus', daughter: [17, 35], category: '生物示踪' },
  { z: 17, a: 35, symbol: 'Cl', massU: 34.968853, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 17, a: 36, symbol: 'Cl', massU: 35.968307, halfLifeSec: 3.01e5 * SEC_YR, halfLifeText: '301 ky', mode: 'beta_minus', daughter: [18, 36], category: '定年' },
  { z: 18, a: 36, symbol: 'Ar', massU: 35.967545, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 18, a: 40, symbol: 'Ar', massU: 39.962383, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '定年' },
  { z: 19, a: 39, symbol: 'K', massU: 38.963707, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 19, a: 40, symbol: 'K', massU: 39.963998, halfLifeSec: 1.248e9 * SEC_YR, halfLifeText: '1.25 Gy', mode: 'beta_minus', daughter: [20, 40], category: '定年/天然' },
  { z: 20, a: 40, symbol: 'Ca', massU: 39.962591, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '幻数稳定' },
  { z: 26, a: 56, symbol: 'Fe', massU: 55.934936, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '结合能峰值' },
  { z: 27, a: 59, symbol: 'Co', massU: 58.933194, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 27, a: 60, symbol: 'Co', massU: 59.933816, halfLifeSec: 5.271 * SEC_YR, halfLifeText: '5.27 y', mode: 'beta_minus', daughter: [28, 60], gammaCount: 2, category: '工业/放疗 γ 源' },
  { z: 28, a: 60, symbol: 'Ni', massU: 59.930786, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 28, a: 62, symbol: 'Ni', massU: 61.928345, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '最高B/A' },
  { z: 29, a: 63, symbol: 'Cu', massU: 62.929598, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 30, a: 64, symbol: 'Zn', massU: 63.929142, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 31, a: 68, symbol: 'Ga', massU: 67.927980, halfLifeSec: 67.71 * SEC_MIN, halfLifeText: '67.7 min', mode: 'beta_plus', daughter: [30, 68], category: 'PET显像' },
  { z: 30, a: 68, symbol: 'Zn', massU: 67.924844, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },

  // 经典裂变产物与核医学同位素
  { z: 36, a: 92, symbol: 'Kr', massU: 91.926156, halfLifeSec: 1.84, halfLifeText: '1.84 s', mode: 'beta_minus', daughter: [37, 92], category: '裂变产物' },
  { z: 37, a: 92, symbol: 'Rb', massU: 91.919729, halfLifeSec: 4.49, halfLifeText: '4.49 s', mode: 'beta_minus', daughter: [38, 92], category: '裂变产物' },
  { z: 38, a: 90, symbol: 'Sr', massU: 89.907729, halfLifeSec: 28.79 * SEC_YR, halfLifeText: '28.8 y', mode: 'beta_minus', daughter: [39, 90], category: '裂变产物' },
  { z: 38, a: 92, symbol: 'Sr', massU: 91.911038, halfLifeSec: 2.66 * SEC_HR, halfLifeText: '2.66 h', mode: 'beta_minus', daughter: [39, 92], category: '裂变产物' },
  { z: 39, a: 90, symbol: 'Y', massU: 89.907142, halfLifeSec: 64.0 * SEC_HR, halfLifeText: '64.0 h', mode: 'beta_minus', daughter: [40, 90], category: '医疗/裂变' },
  { z: 39, a: 92, symbol: 'Y', massU: 91.908949, halfLifeSec: 3.54 * SEC_HR, halfLifeText: '3.54 h', mode: 'beta_minus', daughter: [40, 92], category: '裂变产物' },
  { z: 40, a: 90, symbol: 'Zr', massU: 89.904698, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '幻数稳定' },
  { z: 40, a: 92, symbol: 'Zr', massU: 91.905041, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 42, a: 99, symbol: 'Mo', massU: 98.907711, halfLifeSec: 65.94 * SEC_HR, halfLifeText: '65.9 h', mode: 'beta_minus', daughter: [43, 99], gammaCount: 1, category: '核医学母核' },
  { z: 43, a: 99, symbol: 'Tc', massU: 98.906254, halfLifeSec: 2.11e5 * SEC_YR, halfLifeText: '211 ky', mode: 'beta_minus', daughter: [44, 99], category: '核医学/裂变' },
  { z: 44, a: 99, symbol: 'Ru', massU: 98.905939, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 53, a: 125, symbol: 'I', massU: 124.904630, halfLifeSec: 59.4 * SEC_DAY, halfLifeText: '59.4 d', mode: 'ec', daughter: [52, 125], gammaCount: 1, category: '医疗/示踪' },
  { z: 52, a: 125, symbol: 'Te', massU: 124.904431, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 53, a: 127, symbol: 'I', massU: 126.904472, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 53, a: 131, symbol: 'I', massU: 130.906125, halfLifeSec: 8.025 * SEC_DAY, halfLifeText: '8.03 d', mode: 'beta_minus', daughter: [54, 131], gammaCount: 1, category: '核医学/裂变' },
  { z: 54, a: 131, symbol: 'Xe', massU: 130.905082, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 54, a: 135, symbol: 'Xe', massU: 134.907227, halfLifeSec: 9.14 * SEC_HR, halfLifeText: '9.14 h', mode: 'beta_minus', daughter: [55, 135], gammaCount: 1, category: '反应堆毒物' },
  { z: 55, a: 135, symbol: 'Cs', massU: 134.905977, halfLifeSec: 2.3e6 * SEC_YR, halfLifeText: '2.3 My', mode: 'beta_minus', daughter: [56, 135], category: '裂变产物' },
  { z: 56, a: 135, symbol: 'Ba', massU: 134.905689, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 55, a: 137, symbol: 'Cs', massU: 136.907090, halfLifeSec: 30.08 * SEC_YR, halfLifeText: '30.1 y', mode: 'beta_minus', daughter: [56, 137], gammaCount: 1, category: '裂变/γ 源' },
  { z: 56, a: 137, symbol: 'Ba', massU: 136.905827, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 56, a: 141, symbol: 'Ba', massU: 140.914411, halfLifeSec: 18.27 * SEC_MIN, halfLifeText: '18.3 min', mode: 'beta_minus', daughter: [57, 141], category: '裂变产物' },
  { z: 57, a: 141, symbol: 'La', massU: 140.910962, halfLifeSec: 3.92 * SEC_HR, halfLifeText: '3.92 h', mode: 'beta_minus', daughter: [58, 141], category: '裂变产物' },
  { z: 58, a: 141, symbol: 'Ce', massU: 140.908276, halfLifeSec: 32.51 * SEC_DAY, halfLifeText: '32.5 d', mode: 'beta_minus', daughter: [59, 141], gammaCount: 1, category: '裂变产物' },
  { z: 59, a: 141, symbol: 'Pr', massU: 140.907653, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 56, a: 144, symbol: 'Ba', massU: 143.922953, halfLifeSec: 11.5, halfLifeText: '11.5 s', mode: 'beta_minus', daughter: [57, 144], category: '裂变产物' },
  { z: 71, a: 177, symbol: 'Lu', massU: 176.943758, halfLifeSec: 6.647 * SEC_DAY, halfLifeText: '6.65 d', mode: 'beta_minus', daughter: [72, 177], gammaCount: 1, category: '核医学靶向治疗' },
  { z: 72, a: 177, symbol: 'Hf', massU: 176.943221, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 76, a: 192, symbol: 'Os', massU: 191.961481, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 77, a: 191, symbol: 'Ir', massU: 190.960594, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 77, a: 192, symbol: 'Ir', massU: 191.962605, halfLifeSec: 73.827 * SEC_DAY, halfLifeText: '73.8 d', mode: 'beta_minus', daughter: [78, 192], gammaCount: 1, category: '工业探伤/近距离放疗 γ 源' },
  { z: 77, a: 193, symbol: 'Ir', massU: 192.962926, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 78, a: 192, symbol: 'Pt', massU: 191.961038, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },
  { z: 79, a: 198, symbol: 'Au', massU: 197.968242, halfLifeSec: 2.694 * SEC_DAY, halfLifeText: '2.69 d', mode: 'beta_minus', daughter: [80, 198], gammaCount: 1, category: '示踪/医疗' },
  { z: 80, a: 198, symbol: 'Hg', massU: 197.966769, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '稳定' },

  // ²³⁸U → ²⁰⁶Pb 完整铀系衰变链（14 步）
  { z: 92, a: 238, symbol: 'U', massU: 238.050788, halfLifeSec: 4.468e9 * SEC_YR, halfLifeText: '4.47 Gy', mode: 'alpha', daughter: [90, 234], category: '铀系母核' },
  { z: 90, a: 234, symbol: 'Th', massU: 234.043601, halfLifeSec: 24.1 * SEC_DAY, halfLifeText: '24.1 d', mode: 'beta_minus', daughter: [91, 234], category: '铀系' },
  { z: 91, a: 234, symbol: 'Pa', massU: 234.043308, halfLifeSec: 6.7 * SEC_HR, halfLifeText: '6.70 h', mode: 'beta_minus', daughter: [92, 234], category: '铀系' },
  { z: 92, a: 234, symbol: 'U', massU: 234.040952, halfLifeSec: 2.455e5 * SEC_YR, halfLifeText: '245.5 ky', mode: 'alpha', daughter: [90, 230], category: '铀系' },
  { z: 90, a: 230, symbol: 'Th', massU: 230.033134, halfLifeSec: 7.538e4 * SEC_YR, halfLifeText: '75.4 ky', mode: 'alpha', daughter: [88, 226], category: '铀系' },
  { z: 88, a: 226, symbol: 'Ra', massU: 226.025410, halfLifeSec: 1600 * SEC_YR, halfLifeText: '1600 y', mode: 'alpha', daughter: [86, 222], category: '铀系/居里' },
  { z: 86, a: 222, symbol: 'Rn', massU: 222.017578, halfLifeSec: 3.8235 * SEC_DAY, halfLifeText: '3.82 d', mode: 'alpha', daughter: [84, 218], category: '铀系' },
  { z: 84, a: 218, symbol: 'Po', massU: 218.008973, halfLifeSec: 3.098 * SEC_MIN, halfLifeText: '3.10 min', mode: 'alpha', daughter: [82, 214], category: '铀系' },
  { z: 82, a: 214, symbol: 'Pb', massU: 213.999805, halfLifeSec: 27.06 * SEC_MIN, halfLifeText: '27.1 min', mode: 'beta_minus', daughter: [83, 214], category: '铀系' },
  { z: 83, a: 214, symbol: 'Bi', massU: 213.998712, halfLifeSec: 19.9 * SEC_MIN, halfLifeText: '19.9 min', mode: 'beta_minus', daughter: [84, 214], category: '铀系' },
  { z: 84, a: 214, symbol: 'Po', massU: 213.995201, halfLifeSec: 1.643e-4, halfLifeText: '164 μs', mode: 'alpha', daughter: [82, 210], category: '铀系' },
  { z: 82, a: 210, symbol: 'Pb', massU: 209.984189, halfLifeSec: 22.2 * SEC_YR, halfLifeText: '22.2 y', mode: 'beta_minus', daughter: [83, 210], category: '铀系' },
  { z: 83, a: 210, symbol: 'Bi', massU: 209.984120, halfLifeSec: 5.012 * SEC_DAY, halfLifeText: '5.01 d', mode: 'beta_minus', daughter: [84, 210], category: '铀系' },
  { z: 84, a: 210, symbol: 'Po', massU: 209.982874, halfLifeSec: 138.376 * SEC_DAY, halfLifeText: '138.4 d', mode: 'alpha', daughter: [82, 206], category: '铀系' },
  { z: 82, a: 206, symbol: 'Pb', massU: 205.974465, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '幻数稳定' },

  // ²³²Th → ²⁰⁸Pb 钍系主链
  { z: 90, a: 232, symbol: 'Th', massU: 232.038055, halfLifeSec: 1.405e10 * SEC_YR, halfLifeText: '14.1 Gy', mode: 'alpha', daughter: [88, 228], category: '钍系母核' },
  { z: 88, a: 228, symbol: 'Ra', massU: 228.031070, halfLifeSec: 5.75 * SEC_YR, halfLifeText: '5.75 y', mode: 'beta_minus', daughter: [89, 228], category: '钍系' },
  { z: 89, a: 228, symbol: 'Ac', massU: 228.031021, halfLifeSec: 6.15 * SEC_HR, halfLifeText: '6.15 h', mode: 'beta_minus', daughter: [90, 228], category: '钍系' },
  { z: 90, a: 228, symbol: 'Th', massU: 228.028741, halfLifeSec: 1.9116 * SEC_YR, halfLifeText: '1.91 y', mode: 'alpha', daughter: [88, 224], category: '钍系' },
  { z: 88, a: 224, symbol: 'Ra', massU: 224.020212, halfLifeSec: 3.6319 * SEC_DAY, halfLifeText: '3.63 d', mode: 'alpha', daughter: [86, 220], category: '钍系' },
  { z: 86, a: 220, symbol: 'Rn', massU: 220.011394, halfLifeSec: 55.6, halfLifeText: '55.6 s', mode: 'alpha', daughter: [84, 216], category: '钍系' },
  { z: 84, a: 216, symbol: 'Po', massU: 216.001915, halfLifeSec: 0.145, halfLifeText: '0.145 s', mode: 'alpha', daughter: [82, 212], category: '钍系' },
  { z: 82, a: 212, symbol: 'Pb', massU: 211.991898, halfLifeSec: 10.64 * SEC_HR, halfLifeText: '10.6 h', mode: 'beta_minus', daughter: [83, 212], category: '钍系' },
  { z: 83, a: 212, symbol: 'Bi', massU: 211.991286, halfLifeSec: 60.55 * SEC_MIN, halfLifeText: '60.6 min', mode: 'beta_minus', daughter: [84, 212], category: '钍系' },
  { z: 84, a: 212, symbol: 'Po', massU: 211.988868, halfLifeSec: 2.99e-7, halfLifeText: '0.30 μs', mode: 'alpha', daughter: [82, 208], category: '钍系' },
  { z: 82, a: 208, symbol: 'Pb', massU: 207.976652, halfLifeSec: null, halfLifeText: '稳定', mode: 'stable', category: '双幻数稳定' },
  { z: 83, a: 209, symbol: 'Bi', massU: 208.980399, halfLifeSec: null, halfLifeText: '准稳定 (>10¹⁹ y)', mode: 'stable', category: '基准' },

  // 重要锕系裂变/增殖/放射源核素
  { z: 92, a: 233, symbol: 'U', massU: 233.039635, halfLifeSec: 1.592e5 * SEC_YR, halfLifeText: '159.2 ky', mode: 'alpha', daughter: [90, 229], category: '易裂变核' },
  { z: 90, a: 229, symbol: 'Th', massU: 229.031762, halfLifeSec: 7340 * SEC_YR, halfLifeText: '7340 y', mode: 'alpha', daughter: [88, 225], category: '镎系' },
  { z: 92, a: 235, symbol: 'U', massU: 235.043930, halfLifeSec: 7.038e8 * SEC_YR, halfLifeText: '704 My', mode: 'alpha', daughter: [90, 231], category: '易裂变核' },
  { z: 90, a: 231, symbol: 'Th', massU: 231.036304, halfLifeSec: 25.52 * SEC_HR, halfLifeText: '25.5 h', mode: 'beta_minus', daughter: [91, 231], category: '锕系' },
  { z: 91, a: 231, symbol: 'Pa', massU: 231.035884, halfLifeSec: 3.276e4 * SEC_YR, halfLifeText: '32.8 ky', mode: 'alpha', daughter: [89, 227], category: '锕系' },
  { z: 92, a: 239, symbol: 'U', massU: 239.054293, halfLifeSec: 23.45 * SEC_MIN, halfLifeText: '23.5 min', mode: 'beta_minus', daughter: [93, 239], category: '增殖链' },
  { z: 93, a: 239, symbol: 'Np', massU: 239.052939, halfLifeSec: 2.356 * SEC_DAY, halfLifeText: '2.36 d', mode: 'beta_minus', daughter: [94, 239], category: '增殖链' },
  { z: 94, a: 238, symbol: 'Pu', massU: 238.049560, halfLifeSec: 87.7 * SEC_YR, halfLifeText: '87.7 y', mode: 'alpha', daughter: [92, 234], category: 'RTG热源' },
  { z: 94, a: 239, symbol: 'Pu', massU: 239.052163, halfLifeSec: 2.411e4 * SEC_YR, halfLifeText: '24.1 ky', mode: 'alpha', daughter: [92, 235], category: '易裂变核' },
  { z: 95, a: 241, symbol: 'Am', massU: 241.056829, halfLifeSec: 432.2 * SEC_YR, halfLifeText: '432 y', mode: 'alpha', daughter: [93, 237], gammaCount: 1, category: '烟感/α·γ源' },
  { z: 93, a: 237, symbol: 'Np', massU: 237.048173, halfLifeSec: 2.144e6 * SEC_YR, halfLifeText: '2.14 My', mode: 'alpha', daughter: [91, 233], category: '镎系' },
  { z: 98, a: 252, symbol: 'Cf', massU: 252.081626, halfLifeSec: 2.645 * SEC_YR, halfLifeText: '2.65 y', mode: 'alpha', daughter: [96, 248], category: '自发裂变源' },
];

const NUCLIDE_MAP = new Map<string, CuratedNuclide>();
const PARTICLE_KIND_MAP = new Map<NuclearParticleKind, CuratedNuclide>();
for (const n of CURATED_NUCLIDES) {
  if (n.particleKind) {
    PARTICLE_KIND_MAP.set(n.particleKind, n);
  }
  const key = `${n.z}:${n.a}`;
  // 同一 (Z, A) 下保留首条或非粒子核素优先（如 ¹H 优先于质子，γ 优先于中微子）
  if (!NUCLIDE_MAP.has(key) || (NUCLIDE_MAP.get(key)?.particleKind && !n.particleKind)) {
    NUCLIDE_MAP.set(key, n);
  }
}

export function formatHalfLife(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '稳定';
  if (sec < 1e-3) return `${(sec * 1e6).toFixed(2)} μs`;
  if (sec < 1) return `${(sec * 1e3).toFixed(1)} ms`;
  if (sec < SEC_MIN) return `${sec.toPrecision(3)} s`;
  if (sec < SEC_HR) return `${(sec / SEC_MIN).toPrecision(3)} min`;
  if (sec < SEC_DAY) return `${(sec / SEC_HR).toPrecision(3)} h`;
  if (sec < SEC_YR) return `${(sec / SEC_DAY).toPrecision(3)} d`;
  const yrs = sec / SEC_YR;
  if (yrs < 1e3) return `${yrs.toPrecision(3)} y`;
  if (yrs < 1e6) return `${(yrs / 1e3).toPrecision(3)} ky`;
  if (yrs < 1e9) return `${(yrs / 1e6).toPrecision(3)} My`;
  return `${(yrs / 1e9).toPrecision(3)} Gy`;
}

/**
 * Bethe–Weizsäcker 半经验质量公式（SEMF）计算任意核素 (Z, A) 的结合能 (MeV)
 */
export function computeSemfBindingEnergyMev(z: number, a: number): number {
  if (a <= 1 || z < 0 || z > a) return 0;
  const aV = 15.75;
  const aS = 17.8;
  const aC = 0.711;
  const aA = 23.7;
  const aP = 11.18;
  const n = a - z;
  let delta = 0;
  if (a % 2 === 0) {
    delta = z % 2 === 0 && n % 2 === 0 ? aP / Math.sqrt(a) : -aP / Math.sqrt(a);
  }
  const b =
    aV * a -
    aS * Math.pow(a, 2 / 3) -
    aC * (z * (z - 1)) / Math.pow(a, 1 / 3) -
    aA * ((a - 2 * z) * (a - 2 * z)) / a +
    delta;
  return Math.max(0, b);
}

/** 返回任意核素 (Z, A) 的精确原子质量（u），优先 AME2020，缺失时走 SEMF */
export function getNuclideMassU(z: number, a: number): number {
  const hit = NUCLIDE_MAP.get(`${z}:${a}`);
  if (hit) return hit.massU;
  if (z === 0 && a === 1) return M_NEUTRON_U;
  if (z === 1 && a === 1) return M_HYDROGEN_ATOM_U;
  if (z === -1 && a === 0) return M_ELECTRON_U;
  if (z === 1 && a === 0) return M_ELECTRON_U;
  if (z === 0 && a === 0) return 0;
  if (a <= 0 || z < 0 || z > a) return Math.max(0, a);
  const bMev = computeSemfBindingEnergyMev(z, a);
  return z * M_HYDROGEN_ATOM_U + (a - z) * M_NEUTRON_U - bMev / MEV_PER_U;
}

export function computeBindingEnergyMev(z: number, a: number): number {
  if (a <= 1 || z <= 0 || z > a) return 0;
  const massU = getNuclideMassU(z, a);
  const constituentU = z * M_HYDROGEN_ATOM_U + (a - z) * M_NEUTRON_U;
  return Math.max(0, (constituentU - massU) * MEV_PER_U);
}

/** 获取核素完整信息（含 SEMF 自动预测未收录核素的能量有利衰变道） */
export function getNuclideInfo(z: number, a: number): NuclideInfo {
  const hit = NUCLIDE_MAP.get(`${z}:${a}`);
  const massU = getNuclideMassU(z, a);
  const bMev = computeBindingEnergyMev(z, a);
  const bPerA = a > 0 ? bMev / a : 0;
  const symbol = hit?.symbol ?? (z === 0 && a === 1 ? 'n' : elementByNum(z)?.symbol || `E${z}`);

  let mode: DecayMode = hit?.mode ?? 'stable';
  let daughter: [number, number] | null = hit?.daughter ?? null;
  let halfLifeSec: number | null = hit ? hit.halfLifeSec : null;
  let halfLifeText = hit ? hit.halfLifeText : '稳定（SEMF 判据）';

  if (!hit && z > 0 && a >= 2) {
    // 基于 SEMF 质量差自动判定能量最有利衰变渠道
    const mParent = massU;
    const mAlpha = z >= 2 && a >= 6 ? getNuclideMassU(z - 2, a - 4) + getNuclideMassU(2, 4) : Infinity;
    const qAlpha = (mParent - mAlpha) * MEV_PER_U;
    const qBetaMinus = z + 1 <= a ? (mParent - getNuclideMassU(z + 1, a)) * MEV_PER_U : -999;
    const qEc = z - 1 >= 0 ? (mParent - getNuclideMassU(z - 1, a)) * MEV_PER_U : -999;
    if (z >= 82 && qAlpha > 1.0) {
      mode = 'alpha';
      daughter = [z - 2, a - 4];
      halfLifeSec = null;
      halfLifeText = `SEMF Qα≈${qAlpha.toFixed(1)} MeV`;
    } else if (qBetaMinus > 0.05 && qBetaMinus >= qEc) {
      mode = 'beta_minus';
      daughter = [z + 1, a];
      halfLifeSec = null;
      halfLifeText = `SEMF Qβ⁻≈${qBetaMinus.toFixed(1)} MeV`;
    } else if (qEc > 0.05) {
      mode = qEc > 1.022 ? 'beta_plus' : 'ec';
      daughter = [z - 1, a];
      halfLifeSec = null;
      halfLifeText = `SEMF Q≈${qEc.toFixed(1)} MeV`;
    }
  }

  return {
    z,
    a,
    n: Math.max(0, a - z),
    symbol,
    label: formatNuclideLabel(z, a),
    plainLabel: z === 0 && a === 1 ? 'n' : `${a}${symbol}`,
    massU,
    bindingEnergyMev: bMev,
    bindingPerNucleonMev: bPerA,
    halfLifeSec,
    halfLifeText,
    mode,
    modeLabelZh: decayModeLabelZh(mode),
    daughter,
    gammaCount: hit?.gammaCount,
    source: hit ? 'AME2020' : 'SEMF',
    category: hit?.category,
  };
}

export interface NuclearTerm {
  z: number;
  a: number;
  coeff: number;
  label?: string;
  particleKind?: NuclearParticleKind;
}

export interface NuclearReactionEval {
  conservedA: boolean;
  conservedZ: boolean;
  sumAReactants: number;
  sumAProducts: number;
  sumZReactants: number;
  sumZProducts: number;
  missingA: number;
  missingZ: number;
  massReactantsU: number;
  massProductsU: number;
  massDefectU: number;
  qValueMev: number;
  deltaEKjMol: number;
  bondEnergyRatio: number;
  thresholdMev: number | null;
  exothermic: boolean;
}

export function evaluateNuclearReaction(
  reactants: NuclearTerm[],
  products: NuclearTerm[]
): NuclearReactionEval {
  let sumAR = 0;
  let sumZR = 0;
  let mR = 0;
  for (const t of reactants) {
    const c = Math.max(0, t.coeff || 1);
    sumAR += t.a * c;
    sumZR += t.z * c;
    // β⁻/β⁺ 在原子质量记账中已隐含在子/母核电子数差里，避免双重计算电子质量
    if (t.a === 0 && (t.z === -1 || t.z === 1)) continue;
    mR += getNuclideMassU(t.z, t.a) * c;
  }

  let sumAP = 0;
  let sumZP = 0;
  let mP = 0;
  for (const t of products) {
    const c = Math.max(0, t.coeff || 1);
    sumAP += t.a * c;
    sumZP += t.z * c;
    if (t.a === 0 && t.z === -1) continue; // β⁻ 质量已包含在中性子核原子质量中
    if (t.a === 0 && t.z === 1) {
      // β⁺ 发射净多出 2 m_e（母核丢 1 e⁻ + 发射 1 e⁺）
      mP += 2 * M_ELECTRON_U * c;
      continue;
    }
    mP += getNuclideMassU(t.z, t.a) * c;
  }

  const massDefectU = mR - mP;
  const qValueMev = massDefectU * MEV_PER_U;
  const deltaEKjMol = -qValueMev * KJ_MOL_PER_MEV;
  const bondEnergyRatio = Math.abs(deltaEKjMol) / 400;

  let thresholdMev: number | null = null;
  if (qValueMev < 0 && reactants.length >= 2) {
    const m1 = getNuclideMassU(reactants[0].z, reactants[0].a);
    const m2 = getNuclideMassU(reactants[1].z, reactants[1].a);
    const targetM = Math.max(m1, m2);
    const projM = Math.min(m1, m2);
    if (targetM > 0) thresholdMev = -qValueMev * ((projM + targetM) / targetM);
  }

  return {
    conservedA: sumAR === sumAP,
    conservedZ: sumZR === sumZP,
    sumAReactants: sumAR,
    sumAProducts: sumAP,
    sumZReactants: sumZR,
    sumZProducts: sumZP,
    missingA: sumAR - sumAP,
    missingZ: sumZR - sumZP,
    massReactantsU: mR,
    massProductsU: mP,
    massDefectU,
    qValueMev,
    deltaEKjMol,
    bondEnergyRatio,
    thresholdMev,
    exothermic: qValueMev >= 0,
  };
}

export interface NuclearReactionPreset {
  id: string;
  nameZh: string;
  category: 'fusion' | 'fission' | 'capture' | 'transmutation' | 'decay';
  summary: string;
  reactants: NuclearTerm[];
  products: NuclearTerm[];
}

export const NUCLEAR_REACTION_PRESETS: NuclearReactionPreset[] = [
  {
    id: 'dt_fusion',
    nameZh: '氘–氚热核聚变 (D–T)',
    category: 'fusion',
    summary: 'ITER / 托卡马克核心放能反应，单位质量能量密度高于化学燃料约 10⁷ 倍。',
    reactants: [{ z: 1, a: 2, coeff: 1 }, { z: 1, a: 3, coeff: 1 }],
    products: [{ z: 2, a: 4, coeff: 1 }, { z: 0, a: 1, coeff: 1 }],
  },
  {
    id: 'dd_fusion',
    nameZh: '氘–氘聚变 (D–D → ³He + n)',
    category: 'fusion',
    summary: '天然海水中氘资源极其丰富，两条等概率分支之一。',
    reactants: [{ z: 1, a: 2, coeff: 2 }],
    products: [{ z: 2, a: 3, coeff: 1 }, { z: 0, a: 1, coeff: 1 }],
  },
  {
    id: 'u235_fission',
    nameZh: '²³⁵U 热中子裂变（典型通道）',
    category: 'fission',
    summary: '释放平均 ~2.4 个瞬发中子维持链式反应，单次裂变放能约 173–200 MeV。',
    reactants: [{ z: 92, a: 235, coeff: 1 }, { z: 0, a: 1, coeff: 1 }],
    products: [{ z: 56, a: 141, coeff: 1 }, { z: 36, a: 92, coeff: 1 }, { z: 0, a: 1, coeff: 3 }],
  },
  {
    id: 'u238_capture',
    nameZh: '²³⁸U 中子俘获增殖第一步',
    category: 'capture',
    summary: '快中子堆/压水堆中将非易裂变 ²³⁸U 转化为 ²³⁹U，经两次 β⁻ 衰变增殖 ²³⁹Pu。',
    reactants: [{ z: 92, a: 238, coeff: 1 }, { z: 0, a: 1, coeff: 1 }],
    products: [{ z: 92, a: 239, coeff: 1 }, { z: 0, a: 0, coeff: 1 }],
  },
  {
    id: 'n14_c14',
    nameZh: '大气宇宙射线产生 ¹⁴C',
    category: 'transmutation',
    summary: '高空热中子轰击 ¹⁴N 生成 ¹⁴C，是 ¹⁴C 放射性定年法（半衰期 5730 y）的天然源头。',
    reactants: [{ z: 7, a: 14, coeff: 1 }, { z: 0, a: 1, coeff: 1 }],
    products: [{ z: 6, a: 14, coeff: 1 }, { z: 1, a: 1, coeff: 1 }],
  },
  {
    id: 'rutherford_1919',
    nameZh: '卢瑟福人工核嬗变 (1919)',
    category: 'transmutation',
    summary: '人类历史上首次观测到的吸能人工核反应，验证质子作为原子核组分。',
    reactants: [{ z: 7, a: 14, coeff: 1 }, { z: 2, a: 4, coeff: 1 }],
    products: [{ z: 8, a: 17, coeff: 1 }, { z: 1, a: 1, coeff: 1 }],
  },
  {
    id: 'be9_neutron',
    nameZh: '查德威克发现中子反应 (1932)',
    category: 'transmutation',
    summary: 'α 粒子轰击 ⁹Be 产生高穿透中性粒子流（中子）。',
    reactants: [{ z: 4, a: 9, coeff: 1 }, { z: 2, a: 4, coeff: 1 }],
    products: [{ z: 6, a: 12, coeff: 1 }, { z: 0, a: 1, coeff: 1 }],
  },
  {
    id: 'b10_capture',
    nameZh: '¹⁰B 中子俘获 (BNCT 硼中子治疗)',
    category: 'capture',
    summary: '高热中子截面核反应，广泛用于反应堆控制棒与肿瘤靶向放疗。',
    reactants: [{ z: 5, a: 10, coeff: 1 }, { z: 0, a: 1, coeff: 1 }],
    products: [{ z: 3, a: 7, coeff: 1 }, { z: 2, a: 4, coeff: 1 }],
  },
  {
    id: 'li6_breed',
    nameZh: '⁶Li 增殖氚 (聚变包层)',
    category: 'transmutation',
    summary: '在聚变堆液态锂包层中利用裂变/聚变中子再生燃料氚。',
    reactants: [{ z: 3, a: 6, coeff: 1 }, { z: 0, a: 1, coeff: 1 }],
    products: [{ z: 1, a: 3, coeff: 1 }, { z: 2, a: 4, coeff: 1 }],
  },
  {
    id: 'tc99m_gamma',
    nameZh: '⁹⁹ᵐTc 伽马衰变 (同质异能跃迁 IT · 140.5 keV)',
    category: 'decay',
    summary: '临床 SPECT 核医学最核心的纯 γ 放射源（t½ = 6.01 h），激发态退激直接释放 140.5 keV γ 光子。',
    reactants: [{ z: 43, a: 99, coeff: 1, label: '⁹⁹ᵐTc' }],
    products: [{ z: 43, a: 99, coeff: 1 }, { z: 0, a: 0, coeff: 1, particleKind: 'gamma' }],
  },
  {
    id: 'ir192_decay',
    nameZh: '¹⁹²Ir β⁻/γ 衰变 (工业探伤 / 近距离放疗源)',
    category: 'decay',
    summary: '工业无损 γ 探伤与肿瘤近距离放疗主力核素（t½ = 73.8 d），β⁻ 衰变至 ¹⁹²Pt* 后退激发射特征 γ 光子。',
    reactants: [{ z: 77, a: 192, coeff: 1 }],
    products: [
      { z: 78, a: 192, coeff: 1 },
      { z: -1, a: 0, coeff: 1, particleKind: 'electron' },
      { z: 0, a: 0, coeff: 1, particleKind: 'antineutrino' },
      { z: 0, a: 0, coeff: 1, particleKind: 'gamma' },
    ],
  },
  {
    id: 'co60_decay',
    nameZh: '⁶⁰Co β⁻/2γ 衰变 (γ 刀 / 辐照源)',
    category: 'decay',
    summary: '经 β⁻ 衰变至激发态 ⁶⁰Ni*，级联释放 1.173 MeV 与 1.332 MeV 两颗特征 γ 光子。',
    reactants: [{ z: 27, a: 60, coeff: 1 }],
    products: [
      { z: 28, a: 60, coeff: 1 },
      { z: -1, a: 0, coeff: 1, particleKind: 'electron' },
      { z: 0, a: 0, coeff: 1, particleKind: 'antineutrino' },
      { z: 0, a: 0, coeff: 2, particleKind: 'gamma' },
    ],
  },
];

/** 统一根据衰变模式生成完整的反应物附加粒子（如 EC 轨道电子）与生成物发射粒子（含中子/质子/电子/正电子/γ 光子/中微子/反中微子） */
export function getDecayReactionParticipants(mode: DecayMode, gammaCount = 0): {
  absorbed: NuclearTerm[];
  emitted: NuclearTerm[];
} {
  const withGamma = (emitted: NuclearTerm[]): NuclearTerm[] =>
    gammaCount > 0 && mode !== 'it'
      ? [...emitted, { z: 0, a: 0, coeff: gammaCount, particleKind: 'gamma' }]
      : emitted;
  switch (mode) {
    case 'alpha':
      return {
        absorbed: [],
        emitted: withGamma([{ z: 2, a: 4, coeff: 1 }]),
      };
    case 'beta_minus':
      return {
        absorbed: [],
        emitted: withGamma([
          { z: -1, a: 0, coeff: 1, particleKind: 'electron' },
          { z: 0, a: 0, coeff: 1, particleKind: 'antineutrino' },
        ]),
      };
    case 'beta_plus':
      return {
        absorbed: [],
        emitted: withGamma([
          { z: 1, a: 0, coeff: 1, particleKind: 'positron' },
          { z: 0, a: 0, coeff: 1, particleKind: 'neutrino' },
        ]),
      };
    case 'ec':
      return {
        absorbed: [{ z: -1, a: 0, coeff: 1, particleKind: 'electron' }],
        emitted: withGamma([{ z: 0, a: 0, coeff: 1, particleKind: 'neutrino' }]),
      };
    case 'it':
      return {
        absorbed: [],
        emitted: [{ z: 0, a: 0, coeff: Math.max(1, gammaCount || 1), particleKind: 'gamma' }],
      };
    case 'n':
      return {
        absorbed: [],
        emitted: withGamma([{ z: 0, a: 1, coeff: 1, particleKind: 'neutron' }]),
      };
    case 'p':
      return {
        absorbed: [],
        emitted: withGamma([{ z: 1, a: 1, coeff: 1, particleKind: 'proton' }]),
      };
    case 'sf':
      return {
        absorbed: [],
        emitted: withGamma([{ z: 0, a: 1, coeff: 2, particleKind: 'neutron' }]),
      };
    case 'stable':
    default:
      return { absorbed: [], emitted: [] };
  }
}

export interface DecayStep {
  step: number;
  parent: NuclideInfo;
  daughter: NuclideInfo;
  absorbed: NuclearTerm[];
  emitted: NuclearTerm[];
  qValueMev: number;
}

export function traceDecayChain(z: number, a: number, maxSteps = 16): { chain: NuclideInfo[]; steps: DecayStep[] } {
  const chain: NuclideInfo[] = [];
  const steps: DecayStep[] = [];
  const visited = new Set<string>();
  let curZ = z;
  let curA = a;

  for (let i = 0; i <= maxSteps; i++) {
    const info = getNuclideInfo(curZ, curA);
    chain.push(info);
    visited.add(`${curZ}:${curA}`);
    if (info.mode === 'stable' || !info.daughter || i === maxSteps) break;
    const [dz, da] = info.daughter;
    if (visited.has(`${dz}:${da}`)) break;
    const { absorbed, emitted } = getDecayReactionParticipants(info.mode, info.gammaCount ?? 0);
    const daughterInfo = getNuclideInfo(dz, da);
    const ev = evaluateNuclearReaction(
      [{ z: curZ, a: curA, coeff: 1 }, ...absorbed],
      [{ z: dz, a: da, coeff: 1 }, ...emitted]
    );
    steps.push({ step: i + 1, parent: info, daughter: daughterInfo, absorbed, emitted, qValueMev: ev.qValueMev });
    curZ = dz;
    curA = da;
  }
  return { chain, steps };
}

export interface BatemanSolution {
  timesSec: number[];
  fractions: number[][]; // fractions[nuclideIdx][timeIdx], Σ_i fractions[i][t] = 1
  activitiesRel: number[][]; // λ_i * N_i(t) normalized to initial parent activity or max
  tMaxSec: number;
}

/** 精确解析 Bateman 方程求解任意串联衰变链 N_k(t)（保证总核数严格守恒） */
export function solveBatemanChain(chain: NuclideInfo[], nPoints = 64): BatemanSolution {
  const m = chain.length;
  if (m === 0) return { timesSec: [], fractions: [], activitiesRel: [], tMaxSec: 1 };

  const lambdas = chain.map((nuc, i) => {
    if (i === m - 1 || nuc.mode === 'stable' || nuc.halfLifeSec === null || nuc.halfLifeSec <= 0) return 0;
    return LN2 / nuc.halfLifeSec;
  });
  // 处理简并 λ_i ≈ λ_j，施加极小相对扰动避免除零
  for (let i = 0; i < m; i++) {
    if (lambdas[i] === 0) continue;
    for (let j = 0; j < i; j++) {
      if (lambdas[j] > 0 && Math.abs(lambdas[i] - lambdas[j]) / Math.max(lambdas[i], lambdas[j]) < 1e-6) {
        lambdas[i] *= 1 + 1e-4 * (i + 1);
      }
    }
  }

  const firstActive = lambdas.find((l) => l > 0) ?? 0;
  const maxActive = Math.max(...lambdas, 0);
  const tHalfRef = firstActive > 0 ? LN2 / firstActive : 1;
  // 自适应观察窗口：兼顾母核与短寿命子核的瞬态平衡
  const tMaxSec = firstActive > 0 ? Math.min(tHalfRef * 5, (LN2 / Math.max(firstActive, maxActive * 1e-4)) * 6) : 1;
  const timesSec: number[] = [];
  for (let k = 0; k < nPoints; k++) {
    timesSec.push((tMaxSec * k) / Math.max(1, nPoints - 1));
  }

  const fractions: number[][] = Array.from({ length: m }, () => new Array(nPoints).fill(0));
  for (let tIdx = 0; tIdx < nPoints; tIdx++) {
    const t = timesSec[tIdx];
    let sumActive = 0;
    for (let n = 0; n < m; n++) {
      if (n === m - 1 && lambdas[n] === 0) continue;
      if (n === 0) {
        fractions[n][tIdx] = Math.exp(-lambdas[0] * t);
      } else {
        let prodLam = 1;
        for (let i = 0; i < n; i++) prodLam *= lambdas[i];
        let s = 0;
        for (let j = 0; j <= n; j++) {
          let denom = 1;
          for (let i = 0; i <= n; i++) {
            if (i === j) continue;
            denom *= lambdas[i] - lambdas[j];
          }
          s += Math.exp(-lambdas[j] * t) / denom;
        }
        fractions[n][tIdx] = Math.max(0, prodLam * s);
      }
      sumActive += fractions[n][tIdx];
    }
    if (m >= 2 && lambdas[m - 1] === 0) {
      fractions[m - 1][tIdx] = Math.max(0, 1 - sumActive);
    }
  }

  const a0 = lambdas[0] > 0 ? lambdas[0] : 1;
  const activitiesRel = fractions.map((row, i) => row.map((f) => (lambdas[i] * f) / a0));
  return { timesSec, fractions, activitiesRel, tMaxSec };
}

export const COMMON_RADIO_TRACERS: Array<{ z: number; a: number; label: string; note: string }> = [
  { z: 6, a: 14, label: '¹⁴C', note: 'β⁻ · 5730 y · 有机示踪/定年' },
  { z: 1, a: 2, label: '²H (D)', note: '稳定 · 动力学同位素效应' },
  { z: 1, a: 3, label: '³H (T)', note: 'β⁻ · 12.3 y · 标记/聚变' },
  { z: 8, a: 18, label: '¹⁸O', note: '稳定 · 酯水解断键示踪' },
  { z: 7, a: 15, label: '¹⁵N', note: '稳定 · 生物与 NMR 标记' },
  { z: 9, a: 18, label: '¹⁸F', note: 'β⁺ · 110 min · FDG PET 显像' },
  { z: 15, a: 32, label: '³²P', note: 'β⁻ · 14.3 d · DNA/ATP 标记' },
  { z: 16, a: 35, label: '³⁵S', note: 'β⁻ · 87.4 d · 蛋白半胱氨酸标记' },
  { z: 53, a: 131, label: '¹³¹I', note: 'β⁻ · 8.03 d · 甲状腺核医学' },
  { z: 92, a: 235, label: '²³⁵U', note: 'α · 704 My · 易裂变核燃料' },
];

export function analyzeCanvasNodeNuclides(node: CanvasNode): {
  labeledAtoms: Array<{ atomId: number; z: number; a: number; info: NuclideInfo }>;
  radioactiveAtoms: Array<{ atomId: number; z: number; symbol: string }>;
} {
  const labeledAtoms: Array<{ atomId: number; z: number; a: number; info: NuclideInfo }> = [];
  const radioactiveAtoms: Array<{ atomId: number; z: number; symbol: string }> = [];
  for (const a of node.graph.atoms) {
    if (a.isotope && a.isotope > 0) {
      labeledAtoms.push({ atomId: a.id, z: a.atomic_num, a: a.isotope, info: getNuclideInfo(a.atomic_num, a.isotope) });
    }
    if (a.atomic_num >= 84 || a.atomic_num === 43 || a.atomic_num === 61) {
      radioactiveAtoms.push({ atomId: a.id, z: a.atomic_num, symbol: elementByNum(a.atomic_num).symbol });
    }
  }
  return { labeledAtoms, radioactiveAtoms };
}

function emptyOverlays() {
  return {
    partial_charges: [],
    charge_source: 'GasteigerL1' as const,
    fukui_nucleophilic: null,
    fukui_electrophilic: null,
    hbd_atoms: [],
    hba_atoms: [],
    diagnostics: [],
  };
}

/** 构造画布核素/粒子节点卡片（零化学隐式氢污染；基本粒子采用 atomic_num=0 占位以避免化学价态误报） */
export function buildNuclideCanvasNode(
  z: number,
  a: number,
  x = 0,
  y = 0,
  idPrefix = 'nuc',
  particleKind?: NuclearParticleKind
): CanvasNode {
  const effKind = particleKind ?? inferParticleKind(z, a);
  const curatedParticle = effKind ? PARTICLE_KIND_MAP.get(effKind) : undefined;
  const info = getNuclideInfo(z, a);
  const label = formatNuclideLabel(z, a, effKind);
  const uid = `${idPrefix}-${z}-${a}-${effKind ?? 'nuc'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const isParticle = Boolean(effKind) || z <= 0 || (z === 1 && a === 0);
  const pMeta = isParticle ? SUBATOMIC_PARTICLE_META[effKind ?? inferParticleKind(z, a) ?? 'neutron'] : null;
  const atomLabel = pMeta ? pMeta.symbol : label;
  const graph: ChemGraph = isParticle
    ? {
        id: uid,
        revision: 1,
        atoms: [{
          id: 1,
          atomic_num: 0,
          formal_charge: pMeta ? pMeta.formalCharge : (z === -1 ? -1 : z === 1 ? 1 : 0),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: 0,
          pos_2d: [0, 0],
          pos_3d: [0, 0, 0],
          r_group_label: atomLabel,
        }],
        bonds: [],
        overlays: emptyOverlays(),
      }
    : {
        id: uid,
        revision: 1,
        atoms: [{ id: 1, atomic_num: z, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: [0, 0, 0], isotope: a }],
        bonds: [],
        overlays: emptyOverlays(),
      };
  // 精简无括号标题：粒子直接显示中文名（如“电子”“反电子中微子”），核素直接显示核素符号（如“²³⁹Np”）
  const title = pMeta ? pMeta.nameZh : label;
  const iupacEn = pMeta ? pMeta.nameEn : getNuclideEnglishName(z, a);
  const massU = curatedParticle ? curatedParticle.massU : pMeta ? pMeta.massU : info.massU;
  return {
    id: uid,
    title,
    iupac_en: iupacEn,
    x,
    y,
    graph,
    notes: isParticle
      ? `粒子 ${atomLabel} | Z = ${z}, A = ${a} | m = ${massU.toFixed(6)} u | t½ = ${curatedParticle?.halfLifeText ?? info.halfLifeText}`
      : `核素 ${info.plainLabel} | 衰变模式：${info.modeLabelZh} | m = ${massU.toFixed(6)} u | B/A = ${info.bindingPerNucleonMev.toFixed(3)} MeV | t½ = ${info.halfLifeText} | 来源: ${info.source}`,
    kind: isParticle ? 'reagent' : 'molecule',
  };
}

/** 生成衰变链画布网络（含完整反应物/生成物粒子与 γ 光子节点、核反应箭头与 Q 值元数据） */
export function buildDecayChainCanvasNetwork(z: number, a: number, maxSteps = 16): { nodes: CanvasNode[]; edges: ReactionEdge[] } {
  const { chain, steps } = traceDecayChain(z, a, maxSteps);
  const nodes: CanvasNode[] = [];
  const edges: ReactionEdge[] = [];
  const dx = 340;
  const dy = 210;
  const chainNodes: CanvasNode[] = [];
  chain.forEach((nuc, i) => {
    const n = buildNuclideCanvasNode(nuc.z, nuc.a, i * dx, 0, `dc${i}`);
    chainNodes.push(n);
    nodes.push(n);
  });
  steps.forEach((st, i) => {
    const absorbedNodes = st.absorbed.map((ab, ai) => {
      const an = buildNuclideCanvasNode(ab.z, ab.a, i * dx, (ai + 1) * dy, `dc${i}-in${ai}`, ab.particleKind);
      nodes.push(an);
      return { node: an, coeff: ab.coeff || 1 };
    });
    const emittedNodes = st.emitted.map((em, ei) => {
      const en = buildNuclideCanvasNode(em.z, em.a, (i + 1) * dx, (ei + 1) * dy, `dc${i}-out${ei}`, em.particleKind);
      nodes.push(en);
      return { node: en, coeff: em.coeff || 1 };
    });
    const emittedText = st.emitted.map((e) => formatNuclearTermLabel(e)).join(' + ');
    const absorbedText = st.absorbed.length > 0 ? `俘获 ${st.absorbed.map((e) => formatNuclearTermLabel(e)).join(' + ')} · ` : '';
    edges.push({
      id: `nuc-edge-dc-${Date.now().toString(36)}-${i}`,
      reactants: [
        { node_id: chainNodes[i].id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: true },
        ...absorbedNodes.map(({ node: an, coeff }) => ({
          node_id: an.id,
          coeff,
          equiv: coeff,
          mass_g: null,
          moles_mmol: coeff,
          is_limiting: false,
        })),
      ],
      products: [
        { node_id: chainNodes[i + 1].id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false },
        ...emittedNodes.map(({ node: en, coeff }) => ({
          node_id: en.id,
          coeff,
          equiv: coeff,
          mass_g: null,
          moles_mmol: coeff,
          is_limiting: false,
        })),
      ],
      yield_percent: 100,
      reagents_text: `${st.parent.modeLabelZh} · ${st.parent.halfLifeText} · ${absorbedText}释放 ${emittedText}`,
      mechanism_arrows: [],
      arrow_kind: 'nuclear',
      step_label: `${st.parent.modeLabelZh} (Q = ${st.qValueMev >= 0 ? '+' : ''}${st.qValueMev.toFixed(2)} MeV)`,
      nuclear_meta: {
        category: 'decay',
        qValueMev: st.qValueMev,
        halfLifeText: st.parent.halfLifeText,
        modeLabel: st.parent.modeLabelZh,
        massDefectU: st.qValueMev / MEV_PER_U,
      },
    });
  });
  return { nodes, edges };
}

/** 生成核反应方程式画布网络 */
export function buildNuclearReactionCanvasNetwork(
  reactants: NuclearTerm[],
  products: NuclearTerm[],
  title: string,
  category: 'decay' | 'fission' | 'fusion' | 'transmutation' | 'capture' = 'transmutation'
): { nodes: CanvasNode[]; edges: ReactionEdge[]; evalResult: NuclearReactionEval } {
  const rankNuclearTerm = (t: NuclearTerm): number => {
    const kind = t.particleKind ?? inferParticleKind(t.z, t.a);
    if (kind === 'gamma' || kind === 'neutrino' || kind === 'antineutrino') return 10;
    if (kind === 'electron' || kind === 'positron') return 20;
    if (kind === 'neutron' || kind === 'proton') return 40;
    if (t.z <= 0) return 5;
    return 1000 + t.a * 10 + t.z * 0.1;
  };
  const sortedReactants = [...reactants].sort((a, b) => rankNuclearTerm(b) - rankNuclearTerm(a));
  const sortedProducts = [...products].sort((a, b) => rankNuclearTerm(b) - rankNuclearTerm(a));
  const ev = evaluateNuclearReaction(sortedReactants, sortedProducts);
  const rNodes = sortedReactants.map((t, i) => buildNuclideCanvasNode(t.z, t.a, 0, i * 240, `nr-r${i}`, t.particleKind));
  const pNodes = sortedProducts.map((t, i) => buildNuclideCanvasNode(t.z, t.a, 420, i * 240, `nr-p${i}`, t.particleKind));
  const edge: ReactionEdge = {
    id: `nuc-edge-rxn-${Date.now().toString(36)}`,
    reactants: rNodes.map((n, i) => ({
      node_id: n.id,
      coeff: sortedReactants[i].coeff || 1,
      equiv: sortedReactants[i].coeff || 1,
      mass_g: null,
      moles_mmol: sortedReactants[i].coeff || 1,
      is_limiting: i === 0,
    })),
    products: pNodes.map((n, i) => ({
      node_id: n.id,
      coeff: sortedProducts[i].coeff || 1,
      equiv: sortedProducts[i].coeff || 1,
      mass_g: null,
      moles_mmol: sortedProducts[i].coeff || 1,
      is_limiting: false,
    })),
    yield_percent: 100,
    reagents_text: `${title} · Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(3)} MeV`,
    mechanism_arrows: [],
    arrow_kind: 'nuclear',
    step_label: `${title} (Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(2)} MeV)`,
    nuclear_meta: {
      category,
      qValueMev: ev.qValueMev,
      massDefectU: ev.massDefectU,
      modeLabel: title,
    },
  };
  return { nodes: [...rNodes, ...pNodes], edges: [edge], evalResult: ev };
}

/** 模拟画布分子内指定标记原子的放射性嬗变（如 ¹⁴C → ¹⁴N + e⁻ + ν̄ₑ，完整包含吸收/发射粒子） */
export function simulateMolecularDecayGraph(
  node: CanvasNode,
  atomId: number
): {
  daughterNode: CanvasNode;
  emittedNode: CanvasNode;
  emittedNodes: CanvasNode[];
  absorbedNodes: CanvasNode[];
  edge: ReactionEdge;
  qValueMev: number;
  modeLabel: string;
} | null {
  const targetAtom = node.graph.atoms.find((a) => a.id === atomId);
  if (!targetAtom) return null;
  const isoA = targetAtom.isotope && targetAtom.isotope > 0 ? targetAtom.isotope : Math.round(elementByNum(targetAtom.atomic_num).atomic_weight);
  const info = getNuclideInfo(targetAtom.atomic_num, isoA);
  if (info.mode === 'stable' || !info.daughter) return null;
  const [dz, da] = info.daughter;
  const { absorbed, emitted } = getDecayReactionParticipants(info.mode);
  const ev = evaluateNuclearReaction(
    [{ z: info.z, a: info.a, coeff: 1 }, ...absorbed],
    [{ z: dz, a: da, coeff: 1 }, ...emitted]
  );

  const newAtoms: AtomNode[] = node.graph.atoms.map((a) => {
    if (a.id !== atomId) return { ...a };
    const nextCharge = info.mode === 'beta_minus' ? a.formal_charge + 1 : info.mode === 'beta_plus' ? a.formal_charge - 1 : a.formal_charge;
    return { ...a, atomic_num: dz, isotope: da, formal_charge: nextCharge, element: elementByNum(dz).symbol };
  });
  const daughterId = `nuc-mol-d-${Date.now().toString(36)}`;
  const daughterNode: CanvasNode = {
    id: daughterId,
    title: `${node.title}（${info.label}→${formatNuclideLabel(dz, da)} 嬗变子体）`,
    x: node.x + 360,
    y: node.y,
    graph: {
      ...node.graph,
      id: daughterId,
      revision: 1,
      atoms: newAtoms,
      overlays: emptyOverlays(),
    },
    notes: `由 ${node.title} 中原子 #${atomId} (${info.label}) 经 ${info.modeLabelZh} 嬗变生成 ${formatNuclideLabel(dz, da)}，Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(3)} MeV`,
    kind: 'molecule',
  };
  const absorbedNodes = absorbed.map((ab, idx) =>
    buildNuclideCanvasNode(ab.z, ab.a, node.x, node.y + (idx + 1) * 210, `abs${idx}`, ab.particleKind)
  );
  const emittedNodes = emitted.map((em, idx) =>
    buildNuclideCanvasNode(em.z, em.a, node.x + 360, node.y + (idx + 1) * 210, `emit${idx}`, em.particleKind)
  );
  const emittedNode = emittedNodes[0] ?? buildNuclideCanvasNode(0, 0, node.x + 360, node.y + 210, 'emit0', 'gamma');
  const lhsText = [info.label, ...absorbed.map((t) => formatNuclearTermLabel(t))].join(' + ');
  const rhsText = [formatNuclideLabel(dz, da), ...emitted.map((t) => formatNuclearTermLabel(t))].join(' + ');
  const edge: ReactionEdge = {
    id: `nuc-mol-edge-${Date.now().toString(36)}`,
    reactants: [
      { node_id: node.id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: true },
      ...absorbedNodes.map((an, idx) => ({
        node_id: an.id,
        coeff: absorbed[idx]?.coeff || 1,
        equiv: absorbed[idx]?.coeff || 1,
        mass_g: null,
        moles_mmol: absorbed[idx]?.coeff || 1,
        is_limiting: false,
      })),
    ],
    products: [
      { node_id: daughterNode.id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false },
      ...emittedNodes.map((en, idx) => ({
        node_id: en.id,
        coeff: emitted[idx]?.coeff || 1,
        equiv: emitted[idx]?.coeff || 1,
        mass_g: null,
        moles_mmol: emitted[idx]?.coeff || 1,
        is_limiting: false,
      })),
    ],
    yield_percent: 100,
    reagents_text: `${lhsText} → ${rhsText} · Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(2)} MeV`,
    mechanism_arrows: [],
    arrow_kind: 'nuclear',
    step_label: `${info.modeLabelZh} (Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(2)} MeV)`,
    nuclear_meta: {
      category: 'decay',
      qValueMev: ev.qValueMev,
      halfLifeText: info.halfLifeText,
      modeLabel: info.modeLabelZh,
      massDefectU: ev.massDefectU,
    },
  };
  return { daughterNode, emittedNode, emittedNodes, absorbedNodes, edge, qValueMev: ev.qValueMev, modeLabel: info.modeLabelZh };
}

/** 判定单个分子图是否为纯亚原子粒子（含 atomic_num <= 0）或裸单核素卡片（单原子、无隐式氢且带显式质量数 isotope > 0） */
export function isPureNuclideOrParticleGraph(graph: ChemGraph | undefined | null): boolean {
  if (!graph || graph.atoms.length === 0) return false;
  if (graph.atoms.some((a) => a.atomic_num <= 0)) return true;
  return (
    graph.atoms.length === 1 &&
    (graph.atoms[0].implicit_h || 0) === 0 &&
    graph.atoms[0].isotope != null &&
    graph.atoms[0].isotope > 0
  );
}

/**
 * 统一「有核即核」判定：识别纯核反应边以及化学/核混合反应边。
 * 满足任一条件即视为核反应边（使用红色箭头、红边框，并跳过化学元素守恒配平）：
 *  1. 显式标记 arrow_kind === 'nuclear' 或携带 nuclear_meta；
 *  2. 反应物或产物中存在亚原子粒子（atomic_num <= 0）或单核素卡片；
 *  3. 反应物或产物含显式同位素标记（isotope > 0），且两侧标记原子的元素种类集合发生核嬗变。
 * 注意：绝不把普通未配平的化学反应误判为核反应。
 */
export function isEffectiveNuclearEdge(
  edge: ReactionEdge,
  nodeMap: Map<string, CanvasNode>
): boolean {
  if (edge.arrow_kind === 'nuclear' || Boolean(edge.nuclear_meta)) return true;
  const rNodes = edge.reactants
    .map((r) => nodeMap.get(r.node_id))
    .filter((n): n is CanvasNode => Boolean(n));
  const pNodes = edge.products
    .map((p) => nodeMap.get(p.node_id))
    .filter((n): n is CanvasNode => Boolean(n));
  for (const n of [...rNodes, ...pNodes]) {
    if (isPureNuclideOrParticleGraph(n.graph)) return true;
  }
  if (rNodes.length > 0 && pNodes.length > 0) {
    const rIsoZ = new Set<number>();
    const pIsoZ = new Set<number>();
    for (const n of rNodes) {
      for (const a of n.graph.atoms) {
        if (a.isotope != null && a.isotope > 0 && a.atomic_num > 0) rIsoZ.add(a.atomic_num);
      }
    }
    for (const n of pNodes) {
      for (const a of n.graph.atoms) {
        if (a.isotope != null && a.isotope > 0 && a.atomic_num > 0) pIsoZ.add(a.atomic_num);
      }
    }
    if (rIsoZ.size > 0 && pIsoZ.size > 0) {
      for (const z of pIsoZ) {
        if (!rIsoZ.has(z)) return true;
      }
      for (const z of rIsoZ) {
        if (!pIsoZ.has(z)) return true;
      }
    }
  }
  return false;
}
