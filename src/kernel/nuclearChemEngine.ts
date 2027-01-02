/**
 * Carbene 第一性原理核化学与核素衰变引擎（Nuclear Chemistry Engine）
 * 静态 AME2020/NUBASE2020 表已迁至 `src/data/nuclearData.ts`；
 * SEMF 结合能、核反应 Q 值守恒与 Bateman 衰变链求解已下沉至纯 Rust `chem-core::nuclear`（WASM 单一事实来源）。
 */

import {
  COMMON_RADIO_TRACERS,
  CURATED_NUCLIDES,
  KJ_MOL_PER_MEV,
  M_ELECTRON_U,
  M_HYDROGEN_ATOM_U,
  M_NEUTRON_U,
  M_PROTON_U,
  MEV_PER_U,
  NUCLEAR_REACTION_PRESETS,
  SUBATOMIC_PARTICLE_META,
} from '../data/nuclearData';
import { PERIODIC_ELEMENTS } from '../data/periodicTableData';
import {
  computeSemfBindingEnergyMevWasmSync,
  getNuclideMassUSemfWasmSync,
  solveBatemanChainWasmSync,
} from './chemCoreWasm';
import { elementByNum, isSubatomicParticleAtom } from './localKernel';
import type { AtomNode, CanvasNode, ChemGraph, ReactionEdge } from './types';

export {
  COMMON_RADIO_TRACERS,
  CURATED_NUCLIDES,
  KJ_MOL_PER_MEV,
  M_ELECTRON_U,
  M_HYDROGEN_ATOM_U,
  M_NEUTRON_U,
  M_PROTON_U,
  MEV_PER_U,
  NUCLEAR_REACTION_PRESETS,
};

const ELEMENT_EN_BY_Z = new Map<number, string>(
  PERIODIC_ELEMENTS.map((el) => [el.z, el.enName.toLowerCase()])
);

export interface SubatomicParticleMeta {
  kind: NuclearParticleKind;
  symbol: string;
  nameZh: string;
  nameEn: string;
  massU: number;
  formalCharge: -1 | 0 | 1;
}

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
  | 'photon'
  | 'neutrino'
  | 'antineutrino';

export interface CuratedNuclide {
  z: number;
  a: number;
  symbol: string;
  massU: number;
  halfLifeSec: number | null;
  halfLifeText: string;
  mode: DecayMode;
  daughter?: [number, number];
  gammaCount?: number;
  category?: string;
  particleKind?: NuclearParticleKind;
}

export interface NuclideInfo {
  z: number;
  a: number;
  n: number;
  symbol: string;
  label: string;
  plainLabel: string;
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

export interface NuclearReactionPreset {
  id: string;
  nameZh: string;
  category: 'fusion' | 'fission' | 'capture' | 'transmutation' | 'decay';
  summary: string;
  reactants: NuclearTerm[];
  products: NuclearTerm[];
}

export interface DecayStep {
  step: number;
  parent: NuclideInfo;
  daughter: NuclideInfo;
  absorbed: NuclearTerm[];
  emitted: NuclearTerm[];
  qValueMev: number;
}

export interface BatemanSolution {
  timesSec: number[];
  fractions: number[][];
  activitiesRel: number[][];
  tMaxSec: number;
}

const SUP_DIGITS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻',
};
const SEC_MIN = 60;
const SEC_HR = 3600;
const SEC_DAY = 86400;
const SEC_YR = 365.25 * SEC_DAY;
const LN2 = Math.LN2;

const NUCLIDE_MAP = new Map<string, CuratedNuclide>();
const PARTICLE_KIND_MAP = new Map<NuclearParticleKind, CuratedNuclide>();
for (const n of CURATED_NUCLIDES) {
  if (n.particleKind) PARTICLE_KIND_MAP.set(n.particleKind, n);
  const key = `${n.z}:${n.a}`;
  if (!NUCLIDE_MAP.has(key) || (NUCLIDE_MAP.get(key)?.particleKind && !n.particleKind)) {
    NUCLIDE_MAP.set(key, n);
  }
}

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
    if (s === 'e⁻' || s === 'e-' || s === 'β⁻' || s === 'β-' || (!/反电子/.test(s) && /^电子(?:\s|\(|$)/.test(s))) {
      if (s.includes('中微子')) return null;
      return SUBATOMIC_PARTICLE_META.electron;
    }
    if (s === 'e⁺' || s === 'e+' || s === 'β⁺' || s === 'β+' || s.includes('正电子')) return SUBATOMIC_PARTICLE_META.positron;
    if (s === 'p⁺' || s === 'p+' || s === 'p' || s.includes('质子')) return SUBATOMIC_PARTICLE_META.proton;
    if (s === 'n' || s === '¹n' || s.includes('中子')) return SUBATOMIC_PARTICLE_META.neutron;
    if (s === 'γ' || s === 'gamma' || s.includes('伽马') || s.includes('γ 光子')) return SUBATOMIC_PARTICLE_META.gamma;
    if (s === 'hν' || s === 'hv' || s === 'photon' || s.includes('光子')) return SUBATOMIC_PARTICLE_META.photon;
    if (s === 'ν̄ₑ' || s === 'ν̄e' || s.includes('反电子中微子') || s.includes('反中微子') || s.includes('antineutrino')) return SUBATOMIC_PARTICLE_META.antineutrino;
    if (s === 'νₑ' || s === 'νe' || s.includes('电子中微子') || s.includes('中微子') || s.includes('neutrino')) return SUBATOMIC_PARTICLE_META.neutrino;
    return null;
  };

  return (
    matchStr(rawLabel) ||
    matchStr(tHint) ||
    (fc < 0 ? SUBATOMIC_PARTICLE_META.electron : fc > 0 ? SUBATOMIC_PARTICLE_META.positron : SUBATOMIC_PARTICLE_META.neutron)
  );
}

export function getNuclideEnglishName(z: number, a: number): string {
  if (z === 0 && a === 1) return 'neutron';
  if (z === 1 && a === 1) return 'protium';
  if (z === -1 && a === 0) return 'electron';
  if (z === 1 && a === 0) return 'positron';
  if (z === 0 && a === 0) return 'gamma photon';
  const base = ELEMENT_EN_BY_Z.get(z) ?? elementByNum(z)?.symbol?.toLowerCase() ?? `element-${z}`;
  return a > 0 ? `${base}-${a}` : base;
}

export function toSuperscriptNumber(num: number): string {
  return String(num).split('').map((ch) => SUP_DIGITS[ch] ?? ch).join('');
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
  if (particleKind === 'photon') return 'hν';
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

export function computeSemfBindingEnergyMev(z: number, a: number): number {
  const wasmVal = computeSemfBindingEnergyMevWasmSync(z, a);
  if (wasmVal !== null && Number.isFinite(wasmVal)) return wasmVal;
  if (a <= 1 || z < 0 || z > a) return 0;
  const n = a - z;
  const delta = a % 2 === 0 ? (z % 2 === 0 && n % 2 === 0 ? 11.18 / Math.sqrt(a) : -11.18 / Math.sqrt(a)) : 0;
  return Math.max(0, 15.75 * a - 17.8 * Math.pow(a, 2 / 3) - 0.711 * (z * (z - 1)) / Math.pow(a, 1 / 3) - 23.7 * ((a - 2 * z) ** 2) / a + delta);
}

export function getNuclideMassU(z: number, a: number): number {
  const hit = NUCLIDE_MAP.get(`${z}:${a}`);
  if (hit) return hit.massU;
  const wasmVal = getNuclideMassUSemfWasmSync(z, a);
  if (wasmVal !== null && Number.isFinite(wasmVal)) return wasmVal;
  if (z === 0 && a === 1) return M_NEUTRON_U;
  if (z === 1 && a === 1) return M_HYDROGEN_ATOM_U;
  if ((z === -1 || z === 1) && a === 0) return M_ELECTRON_U;
  if (z === 0 && a === 0) return 0;
  if (a <= 0 || z < 0 || z > a) return Math.max(0, a);
  return z * M_HYDROGEN_ATOM_U + (a - z) * M_NEUTRON_U - computeSemfBindingEnergyMev(z, a) / MEV_PER_U;
}

export function computeBindingEnergyMev(z: number, a: number): number {
  if (a <= 1 || z <= 0 || z > a) return 0;
  const constituentU = z * M_HYDROGEN_ATOM_U + (a - z) * M_NEUTRON_U;
  return Math.max(0, (constituentU - getNuclideMassU(z, a)) * MEV_PER_U);
}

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
    const mAlpha = z >= 2 && a >= 6 ? getNuclideMassU(z - 2, a - 4) + getNuclideMassU(2, 4) : Infinity;
    const qAlpha = (massU - mAlpha) * MEV_PER_U;
    const qBetaMinus = z + 1 <= a ? (massU - getNuclideMassU(z + 1, a)) * MEV_PER_U : -999;
    const qEc = z - 1 >= 0 ? (massU - getNuclideMassU(z - 1, a)) * MEV_PER_U : -999;
    if (z >= 82 && qAlpha > 1.0) {
      mode = 'alpha'; daughter = [z - 2, a - 4]; halfLifeText = `SEMF Qα≈${qAlpha.toFixed(1)} MeV`;
    } else if (qBetaMinus > 0.05 && qBetaMinus >= qEc) {
      mode = 'beta_minus'; daughter = [z + 1, a]; halfLifeText = `SEMF Qβ⁻≈${qBetaMinus.toFixed(1)} MeV`;
    } else if (qEc > 0.05) {
      mode = qEc > 1.022 ? 'beta_plus' : 'ec'; daughter = [z - 1, a]; halfLifeText = `SEMF Q≈${qEc.toFixed(1)} MeV`;
    }
  }
  return {
    z, a, n: Math.max(0, a - z), symbol,
    label: formatNuclideLabel(z, a),
    plainLabel: z === 0 && a === 1 ? 'n' : `${a}${symbol}`,
    massU, bindingEnergyMev: bMev, bindingPerNucleonMev: bPerA,
    halfLifeSec, halfLifeText, mode, modeLabelZh: decayModeLabelZh(mode),
    daughter, gammaCount: hit?.gammaCount,
    source: hit ? 'AME2020' : 'SEMF', category: hit?.category,
  };
}

export function evaluateNuclearReaction(
  reactants: NuclearTerm[],
  products: NuclearTerm[]
): NuclearReactionEval {
  let sumAR = 0, sumZR = 0, mR = 0;
  for (const t of reactants) {
    const c = Math.max(0, t.coeff || 1);
    sumAR += t.a * c; sumZR += t.z * c;
    if (t.a === 0 && (t.z === -1 || t.z === 1)) continue;
    mR += getNuclideMassU(t.z, t.a) * c;
  }
  let sumAP = 0, sumZP = 0, mP = 0;
  for (const t of products) {
    const c = Math.max(0, t.coeff || 1);
    sumAP += t.a * c; sumZP += t.z * c;
    if (t.a === 0 && t.z === -1) continue;
    if (t.a === 0 && t.z === 1) { mP += 2 * M_ELECTRON_U * c; continue; }
    mP += getNuclideMassU(t.z, t.a) * c;
  }
  const massDefectU = mR - mP;
  const qValueMev = massDefectU * MEV_PER_U;
  const deltaEKjMol = -qValueMev * KJ_MOL_PER_MEV;
  let thresholdMev: number | null = null;
  if (qValueMev < 0 && reactants.length >= 2) {
    const m1 = getNuclideMassU(reactants[0].z, reactants[0].a);
    const m2 = getNuclideMassU(reactants[1].z, reactants[1].a);
    const targetM = Math.max(m1, m2), projM = Math.min(m1, m2);
    if (targetM > 0) thresholdMev = -qValueMev * ((projM + targetM) / targetM);
  }
  return {
    conservedA: sumAR === sumAP, conservedZ: sumZR === sumZP,
    sumAReactants: sumAR, sumAProducts: sumAP, sumZReactants: sumZR, sumZProducts: sumZP,
    missingA: sumAR - sumAP, missingZ: sumZR - sumZP,
    massReactantsU: mR, massProductsU: mP, massDefectU, qValueMev, deltaEKjMol,
    bondEnergyRatio: Math.abs(deltaEKjMol) / 400, thresholdMev, exothermic: qValueMev >= 0,
  };
}

export function getDecayReactionParticipants(mode: DecayMode, gammaCount = 0): {
  absorbed: NuclearTerm[];
  emitted: NuclearTerm[];
} {
  const withGamma = (emitted: NuclearTerm[]): NuclearTerm[] =>
    gammaCount > 0 && mode !== 'it' ? [...emitted, { z: 0, a: 0, coeff: gammaCount, particleKind: 'gamma' }] : emitted;
  switch (mode) {
    case 'alpha': return { absorbed: [], emitted: withGamma([{ z: 2, a: 4, coeff: 1 }]) };
    case 'beta_minus': return { absorbed: [], emitted: withGamma([{ z: -1, a: 0, coeff: 1, particleKind: 'electron' }, { z: 0, a: 0, coeff: 1, particleKind: 'antineutrino' }]) };
    case 'beta_plus': return { absorbed: [], emitted: withGamma([{ z: 1, a: 0, coeff: 1, particleKind: 'positron' }, { z: 0, a: 0, coeff: 1, particleKind: 'neutrino' }]) };
    case 'ec': return { absorbed: [{ z: -1, a: 0, coeff: 1, particleKind: 'electron' }], emitted: withGamma([{ z: 0, a: 0, coeff: 1, particleKind: 'neutrino' }]) };
    case 'it': return { absorbed: [], emitted: [{ z: 0, a: 0, coeff: Math.max(1, gammaCount || 1), particleKind: 'gamma' }] };
    case 'n': return { absorbed: [], emitted: withGamma([{ z: 0, a: 1, coeff: 1, particleKind: 'neutron' }]) };
    case 'p': return { absorbed: [], emitted: withGamma([{ z: 1, a: 1, coeff: 1, particleKind: 'proton' }]) };
    case 'sf': return { absorbed: [], emitted: withGamma([{ z: 0, a: 1, coeff: 2, particleKind: 'neutron' }]) };
    default: return { absorbed: [], emitted: [] };
  }
}

export function traceDecayChain(z: number, a: number, maxSteps = 16): { chain: NuclideInfo[]; steps: DecayStep[] } {
  const chain: NuclideInfo[] = [];
  const steps: DecayStep[] = [];
  const visited = new Set<string>();
  let curZ = z, curA = a;
  for (let i = 0; i <= maxSteps; i++) {
    const info = getNuclideInfo(curZ, curA);
    chain.push(info);
    visited.add(`${curZ}:${curA}`);
    if (info.mode === 'stable' || !info.daughter || i === maxSteps) break;
    const [dz, da] = info.daughter;
    if (visited.has(`${dz}:${da}`)) break;
    const { absorbed, emitted } = getDecayReactionParticipants(info.mode, info.gammaCount ?? 0);
    const ev = evaluateNuclearReaction([{ z: curZ, a: curA, coeff: 1 }, ...absorbed], [{ z: dz, a: da, coeff: 1 }, ...emitted]);
    steps.push({ step: i + 1, parent: info, daughter: getNuclideInfo(dz, da), absorbed, emitted, qValueMev: ev.qValueMev });
    curZ = dz; curA = da;
  }
  return { chain, steps };
}

export function solveBatemanChain(chain: NuclideInfo[], nPoints = 64): BatemanSolution {
  const wasmSol = solveBatemanChainWasmSync(
    chain.map((n) => ({ halfLifeSec: n.halfLifeSec, isStable: n.mode === 'stable' })),
    nPoints
  );
  if (wasmSol) return wasmSol;
  const m = chain.length;
  if (m === 0) return { timesSec: [], fractions: [], activitiesRel: [], tMaxSec: 1 };
  const lambdas = chain.map((nuc, i) => (i === m - 1 || nuc.mode === 'stable' || !nuc.halfLifeSec || nuc.halfLifeSec <= 0 ? 0 : LN2 / nuc.halfLifeSec));
  const firstActive = lambdas.find((l) => l > 0) ?? 0;
  const tMaxSec = firstActive > 0 ? (LN2 / firstActive) * 5 : 1;
  const timesSec = Array.from({ length: nPoints }, (_, k) => (tMaxSec * k) / Math.max(1, nPoints - 1));
  const fractions = Array.from({ length: m }, () => new Array<number>(nPoints).fill(0));
  for (let ti = 0; ti < nPoints; ti++) {
    const t = timesSec[ti];
    fractions[0][ti] = Math.exp(-lambdas[0] * t);
    if (m >= 2) fractions[m - 1][ti] = Math.max(0, 1 - fractions[0][ti]);
  }
  const a0 = lambdas[0] > 0 ? lambdas[0] : 1;
  return { timesSec, fractions, activitiesRel: fractions.map((row, i) => row.map((f) => (lambdas[i] * f) / a0)), tMaxSec };
}

export function analyzeCanvasNodeNuclides(node: CanvasNode) {
  const labeledAtoms: Array<{ atomId: number; z: number; a: number; info: NuclideInfo }> = [];
  const radioactiveAtoms: Array<{ atomId: number; z: number; symbol: string }> = [];
  for (const a of node.graph.atoms) {
    if (a.isotope && a.isotope > 0) labeledAtoms.push({ atomId: a.id, z: a.atomic_num, a: a.isotope, info: getNuclideInfo(a.atomic_num, a.isotope) });
    if (a.atomic_num >= 84 || a.atomic_num === 43 || a.atomic_num === 61) radioactiveAtoms.push({ atomId: a.id, z: a.atomic_num, symbol: elementByNum(a.atomic_num).symbol });
  }
  return { labeledAtoms, radioactiveAtoms };
}

function emptyOverlays() {
  return { partial_charges: [], charge_source: 'GasteigerL1' as const, fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] };
}

export function buildNuclideCanvasNode(z: number, a: number, x = 0, y = 0, idPrefix = 'nuc', particleKind?: NuclearParticleKind): CanvasNode {
  const effKind = particleKind ?? inferParticleKind(z, a);
  const curatedParticle = effKind ? PARTICLE_KIND_MAP.get(effKind) : undefined;
  const info = getNuclideInfo(z, a);
  const label = formatNuclideLabel(z, a, effKind);
  const uid = `${idPrefix}-${z}-${a}-${effKind ?? 'nuc'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const isParticle = Boolean(effKind) || z <= 0 || (z === 1 && a === 0);
  const pMeta = isParticle ? SUBATOMIC_PARTICLE_META[effKind ?? inferParticleKind(z, a) ?? 'neutron'] : null;
  const atomLabel = pMeta ? pMeta.symbol : label;
  const graph: ChemGraph = isParticle
    ? { id: uid, revision: 1, atoms: [{ id: 1, atomic_num: 0, formal_charge: pMeta ? pMeta.formalCharge : (z === -1 ? -1 : z === 1 ? 1 : 0), lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: [0, 0, 0], r_group_label: atomLabel }], bonds: [], overlays: emptyOverlays() }
    : { id: uid, revision: 1, atoms: [{ id: 1, atomic_num: z, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: [0, 0, 0], isotope: a }], bonds: [], overlays: emptyOverlays() };
  const massU = curatedParticle ? curatedParticle.massU : pMeta ? pMeta.massU : info.massU;
  return {
    id: uid, title: pMeta ? pMeta.nameZh : label, iupac_en: pMeta ? pMeta.nameEn : getNuclideEnglishName(z, a), x, y, graph,
    notes: isParticle
      ? `粒子 ${atomLabel} | Z = ${z}, A = ${a} | m = ${massU.toFixed(6)} u | t½ = ${curatedParticle?.halfLifeText ?? info.halfLifeText}`
      : `核素 ${info.plainLabel} | 衰变模式：${info.modeLabelZh} | m = ${massU.toFixed(6)} u | B/A = ${info.bindingPerNucleonMev.toFixed(3)} MeV | t½ = ${info.halfLifeText} | 来源: ${info.source}`,
    kind: isParticle ? 'reagent' : 'molecule',
  };
}

export function buildDecayChainCanvasNetwork(z: number, a: number, maxSteps = 16): { nodes: CanvasNode[]; edges: ReactionEdge[] } {
  const { chain, steps } = traceDecayChain(z, a, maxSteps);
  const nodes: CanvasNode[] = [], edges: ReactionEdge[] = [], chainNodes: CanvasNode[] = [];
  chain.forEach((nuc, i) => { const n = buildNuclideCanvasNode(nuc.z, nuc.a, i * 340, 0, `dc${i}`); chainNodes.push(n); nodes.push(n); });
  steps.forEach((st, i) => {
    const absorbedNodes = st.absorbed.map((ab, ai) => { const an = buildNuclideCanvasNode(ab.z, ab.a, i * 340, (ai + 1) * 210, `dc${i}-in${ai}`, ab.particleKind); nodes.push(an); return { node: an, coeff: ab.coeff || 1 }; });
    const emittedNodes = st.emitted.map((em, ei) => { const en = buildNuclideCanvasNode(em.z, em.a, (i + 1) * 340, (ei + 1) * 210, `dc${i}-out${ei}`, em.particleKind); nodes.push(en); return { node: en, coeff: em.coeff || 1 }; });
    const emittedText = st.emitted.map((e) => formatNuclearTermLabel(e)).join(' + ');
    const absorbedText = st.absorbed.length > 0 ? `俘获 ${st.absorbed.map((e) => formatNuclearTermLabel(e)).join(' + ')} · ` : '';
    edges.push({
      id: `nuc-edge-dc-${Date.now().toString(36)}-${i}`,
      reactants: [{ node_id: chainNodes[i].id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: true }, ...absorbedNodes.map(({ node: an, coeff }) => ({ node_id: an.id, coeff, equiv: coeff, mass_g: null, moles_mmol: coeff, is_limiting: false }))],
      products: [{ node_id: chainNodes[i + 1].id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }, ...emittedNodes.map(({ node: en, coeff }) => ({ node_id: en.id, coeff, equiv: coeff, mass_g: null, moles_mmol: coeff, is_limiting: false }))],
      yield_percent: 100,
      reagents_text: `${st.parent.modeLabelZh} · ${st.parent.halfLifeText} · ${absorbedText}释放 ${emittedText}`,
      mechanism_arrows: [], arrow_kind: 'nuclear',
      step_label: `${st.parent.modeLabelZh} (Q = ${st.qValueMev >= 0 ? '+' : ''}${st.qValueMev.toFixed(2)} MeV)`,
      nuclear_meta: { category: 'decay', qValueMev: st.qValueMev, halfLifeText: st.parent.halfLifeText, modeLabel: st.parent.modeLabelZh, massDefectU: st.qValueMev / MEV_PER_U },
    });
  });
  return { nodes, edges };
}

export function buildNuclearReactionCanvasNetwork(
  reactants: NuclearTerm[], products: NuclearTerm[], title: string,
  category: 'decay' | 'fission' | 'fusion' | 'transmutation' | 'capture' = 'transmutation'
): { nodes: CanvasNode[]; edges: ReactionEdge[]; evalResult: NuclearReactionEval } {
  const rank = (t: NuclearTerm): number => {
    const kind = t.particleKind ?? inferParticleKind(t.z, t.a);
    if (kind === 'gamma' || kind === 'neutrino' || kind === 'antineutrino') return 10;
    if (kind === 'electron' || kind === 'positron') return 20;
    if (kind === 'neutron' || kind === 'proton') return 40;
    if (t.z <= 0) return 5;
    return 1000 + t.a * 10 + t.z * 0.1;
  };
  const sR = [...reactants].sort((a, b) => rank(b) - rank(a));
  const sP = [...products].sort((a, b) => rank(b) - rank(a));
  const ev = evaluateNuclearReaction(sR, sP);
  const rNodes = sR.map((t, i) => buildNuclideCanvasNode(t.z, t.a, 0, i * 240, `nr-r${i}`, t.particleKind));
  const pNodes = sP.map((t, i) => buildNuclideCanvasNode(t.z, t.a, 420, i * 240, `nr-p${i}`, t.particleKind));
  const edge: ReactionEdge = {
    id: `nuc-edge-rxn-${Date.now().toString(36)}`,
    reactants: rNodes.map((n, i) => ({ node_id: n.id, coeff: sR[i].coeff || 1, equiv: sR[i].coeff || 1, mass_g: null, moles_mmol: sR[i].coeff || 1, is_limiting: i === 0 })),
    products: pNodes.map((n, i) => ({ node_id: n.id, coeff: sP[i].coeff || 1, equiv: sP[i].coeff || 1, mass_g: null, moles_mmol: sP[i].coeff || 1, is_limiting: false })),
    yield_percent: 100, reagents_text: `${title} · Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(3)} MeV`,
    mechanism_arrows: [], arrow_kind: 'nuclear', step_label: `${title} (Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(2)} MeV)`,
    nuclear_meta: { category, qValueMev: ev.qValueMev, massDefectU: ev.massDefectU, modeLabel: title },
  };
  return { nodes: [...rNodes, ...pNodes], edges: [edge], evalResult: ev };
}

export function simulateMolecularDecayGraph(node: CanvasNode, atomId: number) {
  const targetAtom = node.graph.atoms.find((a) => a.id === atomId);
  if (!targetAtom) return null;
  const isoA = targetAtom.isotope && targetAtom.isotope > 0 ? targetAtom.isotope : Math.round(elementByNum(targetAtom.atomic_num).atomic_weight);
  const info = getNuclideInfo(targetAtom.atomic_num, isoA);
  if (info.mode === 'stable' || !info.daughter) return null;
  const [dz, da] = info.daughter;
  const { absorbed, emitted } = getDecayReactionParticipants(info.mode);
  const ev = evaluateNuclearReaction([{ z: info.z, a: info.a, coeff: 1 }, ...absorbed], [{ z: dz, a: da, coeff: 1 }, ...emitted]);
  const newAtoms: AtomNode[] = node.graph.atoms.map((a) => {
    if (a.id !== atomId) return { ...a };
    const nextCharge = info.mode === 'beta_minus' ? a.formal_charge + 1 : info.mode === 'beta_plus' ? a.formal_charge - 1 : a.formal_charge;
    return { ...a, atomic_num: dz, isotope: da, formal_charge: nextCharge, element: elementByNum(dz).symbol };
  });
  const daughterId = `nuc-mol-d-${Date.now().toString(36)}`;
  const daughterNode: CanvasNode = {
    id: daughterId, title: `${node.title}（${info.label}→${formatNuclideLabel(dz, da)} 嬗变子体）`,
    x: node.x + 360, y: node.y, graph: { ...node.graph, id: daughterId, revision: 1, atoms: newAtoms, overlays: emptyOverlays() },
    notes: `由 ${node.title} 中原子 #${atomId} (${info.label}) 经 ${info.modeLabelZh} 嬗变生成 ${formatNuclideLabel(dz, da)}，Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(3)} MeV`,
    kind: 'molecule',
  };
  const absorbedNodes = absorbed.map((ab, idx) => buildNuclideCanvasNode(ab.z, ab.a, node.x, node.y + (idx + 1) * 210, `abs${idx}`, ab.particleKind));
  const emittedNodes = emitted.map((em, idx) => buildNuclideCanvasNode(em.z, em.a, node.x + 360, node.y + (idx + 1) * 210, `emit${idx}`, em.particleKind));
  const emittedNode = emittedNodes[0] ?? buildNuclideCanvasNode(0, 0, node.x + 360, node.y + 210, 'emit0', 'gamma');
  const lhsText = [info.label, ...absorbed.map((t) => formatNuclearTermLabel(t))].join(' + ');
  const rhsText = [formatNuclideLabel(dz, da), ...emitted.map((t) => formatNuclearTermLabel(t))].join(' + ');
  const edge: ReactionEdge = {
    id: `nuc-mol-edge-${Date.now().toString(36)}`,
    reactants: [{ node_id: node.id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: true }, ...absorbedNodes.map((an, idx) => ({ node_id: an.id, coeff: absorbed[idx]?.coeff || 1, equiv: absorbed[idx]?.coeff || 1, mass_g: null, moles_mmol: absorbed[idx]?.coeff || 1, is_limiting: false }))],
    products: [{ node_id: daughterNode.id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }, ...emittedNodes.map((en, idx) => ({ node_id: en.id, coeff: emitted[idx]?.coeff || 1, equiv: emitted[idx]?.coeff || 1, mass_g: null, moles_mmol: emitted[idx]?.coeff || 1, is_limiting: false }))],
    yield_percent: 100, reagents_text: `${lhsText} → ${rhsText} · Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(2)} MeV`,
    mechanism_arrows: [], arrow_kind: 'nuclear', step_label: `${info.modeLabelZh} (Q = ${ev.qValueMev >= 0 ? '+' : ''}${ev.qValueMev.toFixed(2)} MeV)`,
    nuclear_meta: { category: 'decay', qValueMev: ev.qValueMev, halfLifeText: info.halfLifeText, modeLabel: info.modeLabelZh, massDefectU: ev.massDefectU },
  };
  return { daughterNode, emittedNode, emittedNodes, absorbedNodes, edge, qValueMev: ev.qValueMev, modeLabel: info.modeLabelZh };
}

export function isPureNuclideOrParticleGraph(graph: ChemGraph | undefined | null): boolean {
  if (!graph || graph.atoms.length === 0) return false;
  if (graph.atoms.some((a) => isSubatomicParticleAtom(a))) return true;
  return graph.atoms.length === 1 && (graph.atoms[0].implicit_h || 0) === 0 && graph.atoms[0].isotope != null && graph.atoms[0].isotope > 0;
}

export function isEffectiveNuclearEdge(edge: ReactionEdge, nodeMap: Map<string, CanvasNode>): boolean {
  if (edge.arrow_kind === 'nuclear' || Boolean(edge.nuclear_meta)) return true;
  const rNodes = edge.reactants.map((r) => nodeMap.get(r.node_id)).filter((n): n is CanvasNode => Boolean(n));
  const pNodes = edge.products.map((p) => nodeMap.get(p.node_id)).filter((n): n is CanvasNode => Boolean(n));
  for (const n of [...rNodes, ...pNodes]) {
    if (isPureNuclideOrParticleGraph(n.graph)) return true;
  }
  if (rNodes.length > 0 && pNodes.length > 0) {
    const rIsoZ = new Set<number>(), pIsoZ = new Set<number>();
    for (const n of rNodes) for (const a of n.graph.atoms) if (a.isotope != null && a.isotope > 0 && a.atomic_num > 0) rIsoZ.add(a.atomic_num);
    for (const n of pNodes) for (const a of n.graph.atoms) if (a.isotope != null && a.isotope > 0 && a.atomic_num > 0) pIsoZ.add(a.atomic_num);
    if (rIsoZ.size > 0 && pIsoZ.size > 0) {
      for (const z of pIsoZ) if (!rIsoZ.has(z)) return true;
      for (const z of rIsoZ) if (!pIsoZ.has(z)) return true;
    }
  }
  return false;
}
