/**
 * Carbene v1.4.0 Multi-Track Automated Quiz & Regression Benchmark Platform
 *
 * Tracks (88 curated real checks):
 *  1. Organic Reaction Engine v2 (14 positive mechanisms + 6 negative controls FPR)
 *  2. Inorganic / Acid-Base / Redox / Precipitation / Lewis (8 positive + 4 negative controls)
 *  3. PhysChem 25 °C Phase & Mp/Bp MAE (24 real NIST compounds)
 *  4. pKa MAE (12 IUPAC reference compounds, acidic + basic)
 *  5. Grand Clar & Delocalized Pi (12 systems: TS vs pure-Rust parity + canonical formulas)
 *  6. Pure-Rust EHT Molecular Orbitals, Zero-Copy Float32Array Grid & Stiff Kinetics ODE (8 invariants)
 *
 * Outputs:
 *  - appends JSON line to `benchmarks/history.jsonl` (tagged with `mode: "full" | "random"`)
 *  - writes clustered failure digest to `benchmarks/wrong_cases_digest.md`
 *
 * Supports: `--seed <N>` (deterministic PRNG), `--random <K>` (stratified quiz subset)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { Molecule } from 'openchemlib';
import {
  analyzeBimolecularFmoWasmSync,
  analyzeDelocalizedPiCoreWasmSync,
  computeConditionSelectivityMapWasmSync,
  computeEhtMoGridF32WasmSync,
  ensureChemCoreWasm,
  estimatePhyschemWasmSync,
  getChemCoreWasmVersion,
  runReactionEngineV2WasmSync,
  solveEhtOrbitalsWasmSync,
  solveReactionKineticsOdeWasmSync,
} from '../src/kernel/chemCoreWasm';
import { analyzeDelocalizedPiSystems } from '../src/kernel/delocalizedPi';
import { analyzeGraphLocal } from '../src/kernel/localKernel';
import { predictPkaAndMicrospecies } from '../src/kernel/pkaMicrospeciesEngine';
import type { ChemGraph } from '../src/kernel/types';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smilesToGraph(smi: string, id: string): ChemGraph {
  const m = Molecule.fromSmiles(smi);
  m.ensureHelperArrays(Molecule.cHelperRings);
  const atoms: ChemGraph['atoms'] = [];
  for (let i = 0; i < m.getAllAtoms(); i++) {
    atoms.push({
      id: i + 1,
      atomic_num: m.getAtomicNo(i),
      formal_charge: m.getAtomCharge(i),
      lone_pairs: 0,
      radical_electrons: m.getAtomRadical(i) ? 1 : 0,
      implicit_h: m.getImplicitHydrogens(i),
      isotope: null,
      pos_2d: [m.getAtomX(i) * 40, m.getAtomY(i) * 40],
      pos_3d: null,
    });
  }
  const bonds: ChemGraph['bonds'] = [];
  for (let i = 0; i < m.getAllBonds(); i++) {
    const order = m.getBondOrder(i);
    bonds.push({
      id: i + 1,
      from: m.getBondAtom(0, i) + 1,
      to: m.getBondAtom(1, i) + 1,
      order: (order === 3 ? 3 : order === 2 ? 2 : 1) as 1 | 2 | 3,
      stereo: 'None',
    });
  }
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms,
    bonds,
    overlays: {
      partial_charges: [],
      charge_source: 'GasteigerL1',
      fukui_nucleophilic: null,
      fukui_electrophilic: null,
      hbd_atoms: [],
      hba_atoms: [],
      diagnostics: [],
    },
  };
  return analyzeGraphLocal(raw, true).graph;
}

interface WrongCase {
  track: string;
  cluster: string;
  caseName: string;
  expected: string;
  actual: string;
}

const args = process.argv.slice(2);
const seedIdx = args.indexOf('--seed');
const seed = seedIdx >= 0 && args[seedIdx + 1] ? Number(args[seedIdx + 1]) || 140 : 140;
const rng = mulberry32(seed);
const randIdx = args.indexOf('--random');
const sampleCount = randIdx >= 0 && args[randIdx + 1] ? Math.max(2, Number(args[randIdx + 1]) || 0) : 0;
const mode: 'full' | 'random' = sampleCount > 0 ? 'random' : 'full';

function pickSample<T>(arr: T[]): T[] {
  if (!sampleCount || sampleCount >= arr.length) return arr;
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, sampleCount);
}

async function main() {
  const ok = await ensureChemCoreWasm();
  if (!ok) {
    throw new Error('Failed to initialize chem-core WASM');
  }

  const wrongCases: WrongCase[] = [];

  // Track 1: Organic reactions (14 positive) & negative controls (6)
  const orgCases = pickSample([
    { name: 'SN2: EtBr + OH-', reactants: ['CCBr', '[OH-]'], solvent: 'water', expectRxn: true, cluster: 'sn2_substitution' },
    { name: 'SN2: MeI + CN-', reactants: ['CI', '[C-]#N'], solvent: 'dmso', expectRxn: true, cluster: 'sn2_substitution' },
    { name: 'SN2: BnBr + N3-', reactants: ['BrCc1ccccc1', '[N-]=[N+]=[N-]'], solvent: 'dmso', expectRxn: true, cluster: 'sn2_substitution' },
    { name: 'Acyl Sub: AcCl + EtOH', reactants: ['CC(=O)Cl', 'CCO'], solvent: 'dcm', expectRxn: true, cluster: 'acyl_substitution' },
    { name: 'Acyl Sub: AcCl + NH3', reactants: ['CC(=O)Cl', 'N'], solvent: 'dcm', expectRxn: true, cluster: 'acyl_substitution' },
    { name: 'Diels-Alder: Butadiene + Acrolein', reactants: ['C=CC=C', 'C=CC=O'], solvent: 'toluene', expectRxn: true, cluster: 'pericyclic' },
    { name: 'Diels-Alder: Cyclopentadiene + Maleic Anhydride', reactants: ['C1=CC=CC1', 'O=C1C=CC(=O)O1'], solvent: 'toluene', expectRxn: true, cluster: 'pericyclic' },
    { name: 'Carbonyl Add: Acetone + CN-', reactants: ['CC(=O)C', '[C-]#N'], solvent: 'water', expectRxn: true, cluster: 'carbonyl_addition' },
    { name: 'Carbonyl Red: PhCHO + BH4-', reactants: ['O=Cc1ccccc1', '[BH4-]'], solvent: 'methanol', expectRxn: true, cluster: 'carbonyl_reduction' },
    { name: 'Electrophilic Add: Propene + HBr', reactants: ['CC=C', 'Br'], solvent: 'dcm', expectRxn: true, cluster: 'electrophilic_addition' },
    { name: 'Electrophilic Add: Cyclohexene + Br2', reactants: ['C1=CCCCC1', 'BrBr'], solvent: 'dcm', expectRxn: true, cluster: 'electrophilic_addition' },
    { name: 'Acid-Base: AcOH + OH-', reactants: ['CC(=O)O', '[OH-]'], solvent: 'water', expectRxn: true, cluster: 'proton_transfer' },
    { name: 'Acid-Base: PhOH + OH-', reactants: ['Oc1ccccc1', '[OH-]'], solvent: 'water', expectRxn: true, cluster: 'proton_transfer' },
    { name: 'Lewis Adduct: BF3 + NH3', reactants: ['FB(F)F', 'N'], solvent: 'ether', expectRxn: true, cluster: 'lewis_adduct' },
    { name: 'NegCtrl: Ethane + Propane', reactants: ['CC', 'CCC'], solvent: 'none', expectRxn: false, cluster: 'negative_control_fp' },
    { name: 'NegCtrl: Methane + Water', reactants: ['C', 'O'], solvent: 'water', expectRxn: false, cluster: 'negative_control_fp' },
    { name: 'NegCtrl: Benzene + Methane', reactants: ['c1ccccc1', 'C'], solvent: 'none', expectRxn: false, cluster: 'negative_control_fp' },
    { name: 'NegCtrl: Hexane + EtOH', reactants: ['CCCCCC', 'CCO'], solvent: 'none', expectRxn: false, cluster: 'negative_control_fp' },
    { name: 'NegCtrl: Toluene + H2O', reactants: ['Cc1ccccc1', 'O'], solvent: 'water', expectRxn: false, cluster: 'negative_control_fp' },
    { name: 'NegCtrl: Cyclohexane + Acetone', reactants: ['C1CCCCC1', 'CC(=O)C'], solvent: 'none', expectRxn: false, cluster: 'negative_control_fp' },
  ]);
  let orgPass = 0;
  let orgFp = 0;
  let orgNegTotal = 0;
  for (const tc of orgCases) {
    const rep = runReactionEngineV2WasmSync({
      reactants: tc.reactants.map((s, i) => smilesToGraph(s, `r${i}`)),
      tempK: 298.15,
      solvent: tc.solvent,
      observationWindowS: 3600,
      maxCandidates: 6,
    });
    const top = rep?.candidates[0];
    const barrier = top?.candidate?.deltaGDaggerKjMol ?? 999;
    const hasRxn = Boolean(rep && top && top.regime !== 'blocked' && (barrier < 150 || (Number.isFinite(barrier) && top.conversionPct > 1.0)));
    if (!tc.expectRxn) orgNegTotal += 1;
    if (hasRxn === tc.expectRxn) {
      orgPass += 1;
    } else {
      if (!tc.expectRxn) orgFp += 1;
      wrongCases.push({
        track: 'organic_rxn',
        cluster: tc.cluster,
        caseName: tc.name,
        expected: tc.expectRxn ? 'reactive' : 'inert',
        actual: rep
          ? hasRxn
            ? `reactive(${top?.candidate?.label ?? '?'}, dG‡=${top?.candidate?.deltaGDaggerKjMol})`
            : `inert(candidates=${rep.candidates.length}, dG‡=${top?.candidate?.deltaGDaggerKjMol ?? 'none'}, regime=${top?.regime ?? '?'})`
          : 'null',
      });
    }
  }

  // Track 2: Inorganic acid-base / precipitation / redox / Lewis (8 positive + 4 negative controls)
  const inorgCases = pickSample([
    { name: 'HCl + NH3', reactants: ['Cl', 'N'], solvent: 'water', expectRxn: true, cluster: 'inorg_proton_transfer' },
    { name: 'H2SO4 + OH-', reactants: ['OS(=O)(=O)O', '[OH-]'], solvent: 'water', expectRxn: true, cluster: 'inorg_proton_transfer' },
    { name: 'HCl + OH-', reactants: ['Cl', '[OH-]'], solvent: 'water', expectRxn: true, cluster: 'inorg_proton_transfer' },
    { name: 'BH3 + NH3', reactants: ['B', 'N'], solvent: 'ether', expectRxn: true, cluster: 'inorg_lewis' },
    { name: 'Ag+ + Cl-', reactants: ['[Ag+]', '[Cl-]'], solvent: 'water', expectRxn: true, cluster: 'inorg_precipitation' },
    { name: 'Ba2+ + SO4^2-', reactants: ['[Ba+2]', '[O-]S(=O)(=O)[O-]'], solvent: 'water', expectRxn: true, cluster: 'inorg_precipitation' },
    { name: 'Cu2+ + OH-', reactants: ['[Cu+2]', '[OH-]'], solvent: 'water', expectRxn: true, cluster: 'inorg_precipitation' },
    { name: 'Fe + Cu2+', reactants: ['[Fe]', '[Cu+2]'], solvent: 'water', expectRxn: true, cluster: 'inorg_redox' },
    { name: 'Na+ + Cl- (no redox)', reactants: ['[Na+]', '[Cl-]'], solvent: 'water', expectRxn: false, cluster: 'inorg_negative_fp' },
    { name: 'NH4+ + Cl- (no reverse)', reactants: ['[NH4+]', '[Cl-]'], solvent: 'water', expectRxn: false, cluster: 'inorg_negative_fp' },
    { name: 'K+ + NO3- (no ppt)', reactants: ['[K+]', '[O-][N+](=O)[O-]'], solvent: 'water', expectRxn: false, cluster: 'inorg_negative_fp' },
    { name: 'Na+ + SO4^2- (no ppt)', reactants: ['[Na+]', '[O-]S(=O)(=O)[O-]'], solvent: 'water', expectRxn: false, cluster: 'inorg_negative_fp' },
  ]);
  let inorgPass = 0;
  for (const tc of inorgCases) {
    const rep = runReactionEngineV2WasmSync({
      reactants: tc.reactants.map((s, i) => smilesToGraph(s, `ir${i}`)),
      tempK: 298.15,
      solvent: tc.solvent,
      observationWindowS: 3600,
      maxCandidates: 6,
    });
    const top = rep?.candidates[0];
    const barrier = top?.candidate?.deltaGDaggerKjMol ?? 999;
    const hasRxn = Boolean(rep && top && top.regime !== 'blocked' && (barrier < 140 || (Number.isFinite(barrier) && top.conversionPct > 1.0)));
    if (hasRxn === tc.expectRxn) {
      inorgPass += 1;
    } else {
      wrongCases.push({
        track: 'inorganic',
        cluster: tc.cluster,
        caseName: tc.name,
        expected: tc.expectRxn ? 'reactive' : 'inert',
        actual: rep
          ? hasRxn
            ? `reactive(${top?.candidate?.label ?? '?'}, dG‡=${top?.candidate?.deltaGDaggerKjMol})`
            : `inert(candidates=${rep.candidates.length}, dG‡=${top?.candidate?.deltaGDaggerKjMol ?? 'none'}, regime=${top?.regime ?? '?'})`
          : 'null',
      });
    }
  }

  // Track 3: PhysChem 25 °C phase & Mp/Bp MAE (24 real NIST compounds)
  const physCases = pickSample([
    { name: 'Methane', smi: 'C', mp: -182.5, bp: -161.5, phase: 'g' },
    { name: 'Propane', smi: 'CCC', mp: -187.7, bp: -42.1, phase: 'g' },
    { name: 'Ammonia', smi: 'N', mp: -77.7, bp: -33.3, phase: 'g' },
    { name: 'Carbon dioxide', smi: 'O=C=O', mp: -56.6, bp: -78.5, phase: 'g' },
    { name: 'Hydrogen chloride', smi: 'Cl', mp: -114.2, bp: -85.1, phase: 'g' },
    { name: 'Water', smi: 'O', mp: 0.0, bp: 100.0, phase: 'l' },
    { name: 'Ethanol', smi: 'CCO', mp: -114.1, bp: 78.4, phase: 'l' },
    { name: 'Methanol', smi: 'CO', mp: -97.6, bp: 64.7, phase: 'l' },
    { name: 'Acetone', smi: 'CC(=O)C', mp: -94.7, bp: 56.1, phase: 'l' },
    { name: 'Benzene', smi: 'c1ccccc1', mp: 5.5, bp: 80.1, phase: 'l' },
    { name: 'Toluene', smi: 'Cc1ccccc1', mp: -95.0, bp: 110.6, phase: 'l' },
    { name: 'Hexane', smi: 'CCCCCC', mp: -95.3, bp: 68.7, phase: 'l' },
    { name: 'Acetic acid', smi: 'CC(=O)O', mp: 16.6, bp: 117.9, phase: 'l' },
    { name: 'Chloroform', smi: 'ClC(Cl)Cl', mp: -63.5, bp: 61.2, phase: 'l' },
    { name: 'Diethyl ether', smi: 'CCOCC', mp: -116.3, bp: 34.6, phase: 'l' },
    { name: 'Aniline', smi: 'Nc1ccccc1', mp: -6.0, bp: 184.1, phase: 'l' },
    { name: 'Bromobenzene', smi: 'Brc1ccccc1', mp: -30.8, bp: 156.0, phase: 'l' },
    { name: 'Naphthalene', smi: 'c1ccc2ccccc2c1', mp: 80.3, bp: 218.0, phase: 's' },
    { name: 'Azulene', smi: 'c1ccc2cccc2cc1', mp: 99.0, bp: 242.0, phase: 's' },
    { name: 'Benzoic acid', smi: 'O=C(O)c1ccccc1', mp: 122.4, bp: 249.2, phase: 's' },
    { name: 'Phenol', smi: 'Oc1ccccc1', mp: 40.5, bp: 181.7, phase: 's' },
    { name: 'Anthracene', smi: 'c1ccc2cc3ccccc3cc2c1', mp: 215.8, bp: 340.0, phase: 's' },
    { name: 'Urea', smi: 'NC(=O)N', mp: 133.0, bp: 196.6, phase: 's' },
    { name: 'Biphenyl', smi: 'c1ccc(-c2ccccc2)cc1', mp: 69.2, bp: 255.0, phase: 's' },
  ]);
  let phasePass = 0;
  let mpErrSum = 0;
  let bpErrSum = 0;
  let mpValid = 0;
  let bpValid = 0;
  for (const tc of physCases) {
    const res = estimatePhyschemWasmSync(smilesToGraph(tc.smi, tc.name));
    const mp = res?.mpC ?? NaN;
    const bp = res?.bpC ?? NaN;
    const predPhase = Number.isFinite(mp) && Number.isFinite(bp)
      ? 25 < mp ? 's' : 25 < bp ? 'l' : 'g'
      : Number.isFinite(mp)
        ? 25 < mp ? 's' : 'l'
        : '?';
    if (Number.isFinite(mp)) {
      mpErrSum += Math.abs(mp - tc.mp);
      mpValid += 1;
    }
    if (Number.isFinite(bp)) {
      bpErrSum += Math.abs(bp - tc.bp);
      bpValid += 1;
    }
    if (predPhase === tc.phase) {
      phasePass += 1;
    } else {
      wrongCases.push({
        track: 'physchem',
        cluster: res ? 'phase_25c_mismatch' : 'wasm_null',
        caseName: tc.name,
        expected: `${tc.phase} (mp=${tc.mp}, bp=${tc.bp})`,
        actual: `${predPhase} (mp=${mp}, bp=${bp})`,
      });
    }
  }
  const mpMae = mpValid > 0 ? mpErrSum / mpValid : NaN;
  const bpMae = bpValid > 0 ? bpErrSum / bpValid : NaN;

  // Track 4: IUPAC pKa MAE (12 reference compounds)
  const pkaCases: Array<{ name: string; smi: string; pka: number; kind: 'acid' | 'base' }> = pickSample([
    { name: 'Acetic acid', smi: 'CC(=O)O', pka: 4.76, kind: 'acid' },
    { name: 'Formic acid', smi: 'C(=O)O', pka: 3.75, kind: 'acid' },
    { name: 'Benzoic acid', smi: 'O=C(O)c1ccccc1', pka: 4.20, kind: 'acid' },
    { name: 'Chloroacetic acid', smi: 'ClCC(=O)O', pka: 2.86, kind: 'acid' },
    { name: 'Trifluoroacetic acid', smi: 'O=C(O)C(F)(F)F', pka: 0.23, kind: 'acid' },
    { name: 'Phenol', smi: 'Oc1ccccc1', pka: 9.95, kind: 'acid' },
    { name: '4-Nitrophenol', smi: 'Oc1ccc([N+](=O)[O-])cc1', pka: 7.15, kind: 'acid' },
    { name: 'Ethanol', smi: 'CCO', pka: 15.9, kind: 'acid' },
    { name: 'Methanol', smi: 'CO', pka: 15.5, kind: 'acid' },
    { name: 'Acetylacetone', smi: 'CC(=O)CC(=O)C', pka: 9.0, kind: 'acid' },
    { name: 'Aniline (pKaH)', smi: 'Nc1ccccc1', pka: 4.60, kind: 'base' },
    { name: 'Malonic acid', smi: 'O=C(O)CC(=O)O', pka: 2.83, kind: 'acid' },
  ]);
  let pkaErrSum = 0;
  let pkaValid = 0;
  let pkaPass = 0;
  for (const tc of pkaCases) {
    const res = predictPkaAndMicrospecies(smilesToGraph(tc.smi, tc.name));
    const arr = tc.kind === 'acid' ? res.acidicPkas : res.basicPkas;
    const pred = tc.kind === 'acid' ? arr[0] : arr[arr.length - 1];
    if (typeof pred === 'number' && Number.isFinite(pred)) {
      const err = Math.abs(pred - tc.pka);
      pkaErrSum += err;
      pkaValid += 1;
      if (err <= 1.5) pkaPass += 1;
      else {
        wrongCases.push({
          track: 'pka',
          cluster: 'pka_deviation',
          caseName: tc.name,
          expected: `${tc.pka}`,
          actual: `${pred.toFixed(2)} (err=${err.toFixed(2)})`,
        });
      }
    } else {
      wrongCases.push({
        track: 'pka',
        cluster: 'pka_missing',
        caseName: tc.name,
        expected: `${tc.pka} (${tc.kind})`,
        actual: 'missing',
      });
    }
  }
  const pkaMae = pkaValid > 0 ? pkaErrSum / pkaValid : NaN;

  // Track 5: Grand Clar & TS↔Rust parity (12 systems)
  const piCases = pickSample([
    { name: 'Benzene', smi: 'c1ccccc1', formula: 'Π₆⁶', placement: 'inside-ring' },
    { name: 'Cyclopropenyl cation', smi: 'C1=C[CH+]1', formula: 'Π₃²', placement: 'inside-ring' },
    { name: 'Cyclopentadienyl anion', smi: '[cH-]1cccc1', formula: 'Π₅⁶', placement: 'inside-ring' },
    { name: 'Tropylium cation', smi: '[cH+]1cccccc1', formula: 'Π₇⁶', placement: 'inside-ring' },
    { name: 'Naphthalene', smi: 'c1ccc2ccccc2c1', formula: 'Π₁₀¹⁰', placement: 'below-system' },
    { name: 'Anthracene', smi: 'c1ccc2cc3ccccc3cc2c1', formula: 'Π₁₄¹⁴', placement: 'below-system' },
    { name: 'Phenanthrene', smi: 'c1ccc2c(c1)ccc3ccccc23', formula: 'Π₁₄¹⁴', placement: 'below-system' },
    { name: 'Biphenylene', smi: 'c1ccc2c(c1)c3ccccc32', formula: '2Π₆⁶', placement: 'below-system' },
    { name: 'Azulene', smi: 'c1ccc2cccc2cc1', formula: 'Π₁₀¹⁰', placement: 'below-system' },
    { name: 'Thieno[3,2-b]thiophene', smi: 'c1csc2ccsc12', formula: 'Π₈¹⁰', placement: 'below-system' },
    { name: 'Azide N3-', smi: '[N-]=[N+]=[N-]', formula: '2Π₃⁴', placement: 'below-system' },
    { name: 'Allyl anion', smi: 'C=C[CH2-]', formula: 'Π₃⁴', placement: 'below-system' },
  ]);
  let piPass = 0;
  for (const tc of piCases) {
    const g = smilesToGraph(tc.smi, tc.name);
    const tsRep = analyzeDelocalizedPiSystems(g);
    const rsRep = analyzeDelocalizedPiCoreWasmSync(g);
    const tsF = tsRep.piSystemLabels[0]?.formula ?? '?';
    const rsF = rsRep?.formula ?? '?';
    if (tsF === tc.formula && rsF === tc.formula && rsRep?.placement === tc.placement) {
      piPass += 1;
    } else {
      wrongCases.push({
        track: 'grand_clar_pi',
        cluster: !rsRep ? 'wasm_null' : tsF !== rsF ? 'ts_rust_drift' : 'formula_mismatch',
        caseName: tc.name,
        expected: `${tc.formula} (${tc.placement})`,
        actual: `TS=${tsF} | Rust=${rsF} (${rsRep?.placement ?? '?'})`,
      });
    }
  }

  // Track 6: Pure-Rust EHT Orbitals, Zero-Copy Grid & Stiff Kinetics ODE (8 physics invariants)
  const qCases = [
    {
      name: 'EHT: H2 gap > 10 eV',
      fn: () => {
        const r = solveEhtOrbitalsWasmSync(smilesToGraph('[H][H]', 'h2'));
        return { ok: Boolean(r && (r.homoLumoGapEv ?? 0) > 10), actual: `${r?.homoLumoGapEv}` };
      },
    },
    {
      name: 'EHT: Ethene gap > 2 eV',
      fn: () => {
        const r = solveEhtOrbitalsWasmSync(smilesToGraph('C=C', 'ethene'));
        return { ok: Boolean(r && (r.homoLumoGapEv ?? 0) > 2), actual: `${r?.homoLumoGapEv}` };
      },
    },
    {
      name: 'EHT: Benzene degenerate HOMO/LUMO & 3<gap<9 eV',
      fn: () => {
        const r = solveEhtOrbitalsWasmSync(smilesToGraph('c1ccccc1', 'bz'));
        const h = r?.homoIndex ?? -1;
        const l = r?.lumoIndex ?? -1;
        const gap = r?.homoLumoGapEv ?? 0;
        const dh = h >= 1 && r ? Math.abs(r.levels[h].energyEv - r.levels[h - 1].energyEv) : 99;
        const dl = l >= 0 && r && l + 1 < r.levels.length ? Math.abs(r.levels[l + 1].energyEv - r.levels[l].energyEv) : 99;
        return { ok: dh < 0.25 && dl < 0.25 && gap > 3 && gap < 9, actual: `gap=${gap.toFixed(2)}, dH=${dh.toFixed(3)}, dL=${dl.toFixed(3)}` };
      },
    },
    {
      name: 'EHT: Water HOMO O-dominant',
      fn: () => {
        const r = solveEhtOrbitalsWasmSync(smilesToGraph('O', 'h2o'));
        const h = r?.homoIndex ?? -1;
        const w = h >= 0 && r ? r.levels[h].atomContribs.find((c) => c.atomicNum === 8)?.weight ?? 0 : 0;
        return { ok: w > 0.7, actual: `O_weight=${w.toFixed(3)}` };
      },
    },
    {
      name: 'EHT: Bromoethane zero-copy Float32Array grid',
      fn: () => {
        const g = smilesToGraph('CCBr', 'ccbr');
        const rep = solveEhtOrbitalsWasmSync(g);
        const h = rep?.homoIndex ?? -1;
        const grid = h >= 0 ? computeEhtMoGridF32WasmSync(g, h, 14) : null;
        const finite = Boolean(grid && grid.values.length === 14 * 14 * 14 && grid.values.every((v) => Number.isFinite(v)));
        let maxAbs = 0;
        if (grid) for (let i = 0; i < grid.values.length; i++) maxAbs = Math.max(maxAbs, Math.abs(grid.values[i]));
        return { ok: finite && maxAbs > 0.01, actual: `len=${grid?.values.length ?? 0}, maxAbs=${maxAbs.toFixed(4)}` };
      },
    },
    {
      name: 'ODE: Kinetic vs Thermo flip',
      fn: () => {
        const channels = [
          { id: 'kin', label: '1,2', deltaGKjMol: -20, deltaGDaggerKjMol: 62 },
          { id: 'thermo', label: '1,4', deltaGKjMol: -48, deltaGDaggerKjMol: 80 },
        ];
        const cold = solveReactionKineticsOdeWasmSync({ channels, tempK: 250, durationS: 60 });
        const hot = solveReactionKineticsOdeWasmSync({ channels, tempK: 360, durationS: 3600 });
        const okRes =
          cold?.dominantChannelId === 'kin' &&
          hot?.dominantChannelId === 'thermo' &&
          (cold?.massBalanceError ?? 1) < 1e-8 &&
          (hot?.massBalanceError ?? 1) < 1e-8;
        return { ok: okRes, actual: `cold=${cold?.dominantChannelId}, hot=${hot?.dominantChannelId}` };
      },
    },
    {
      name: 'ODE: High-barrier inert regime',
      fn: () => {
        const r = solveReactionKineticsOdeWasmSync({
          channels: [{ id: 'slow', label: 'slow', deltaGKjMol: -10, deltaGDaggerKjMol: 180 }],
          tempK: 298.15,
          durationS: 3600,
        });
        return { ok: Boolean(r && r.conversionPct < 1 && r.regime === 'inert'), actual: `conv=${r?.conversionPct}, regime=${r?.regime}` };
      },
    },
    {
      name: 'ODE: Condition Selectivity Map switch',
      fn: () => {
        const channels = [
          { id: 'kin', label: '1,2', deltaGKjMol: -20, deltaGDaggerKjMol: 62 },
          { id: 'thermo', label: '1,4', deltaGKjMol: -48, deltaGDaggerKjMol: 80 },
        ];
        const cm = computeConditionSelectivityMapWasmSync({
          channels,
          tempsK: [240, 300, 380],
          timesS: [60, 600, 3600],
        });
        const okMap = Boolean(
          cm &&
            cm.dominantIndices.length === 3 &&
            cm.dominantIndices[0][0] === 0 &&
            cm.dominantIndices[2][2] === 1
        );
        return { ok: okMap, actual: `rows=${cm?.dominantIndices.length ?? 0}, [0][0]=${cm?.dominantIndices[0]?.[0]}, [2][2]=${cm?.dominantIndices[2]?.[2]}` };
      },
    },
    {
      name: 'FMO: Azulene(HOMO) -> C3H3+(LUMO) & no Diels-Alder',
      fn: () => {
        const az = smilesToGraph('c1ccc2cccc2cc1', 'az');
        const cp = smilesToGraph('C1=C[CH+]1', 'cp');
        const fmo = analyzeBimolecularFmoWasmSync(az, cp);
        const rxn = runReactionEngineV2WasmSync({
          reactants: [az, cp],
          tempK: 298.15,
          solvent: 'toluene',
          observationWindowS: 3600,
          maxCandidates: 6,
        });
        const hasDA = Boolean(rxn?.candidates.some((c) => c.candidate.kind === 'diels_alder'));
        const hasSear = Boolean(rxn?.candidates.some((c) => c.candidate.kind === 'electrophilic_aromatic_substitution'));
        return {
          ok: Boolean(fmo && fmo.dominantDirection === 'A_to_B' && !hasDA && hasSear),
          actual: `dir=${fmo?.dominantDirection}, DA=${hasDA}, SEAr=${hasSear}`,
        };
      },
    },
    {
      name: 'Audit: 2-Propanol + BBr3 -> solvolysis (not bare adduct)',
      fn: () => {
        const rxn = runReactionEngineV2WasmSync({
          reactants: [smilesToGraph('CC(C)O', 'ipoh'), smilesToGraph('BrB(Br)Br', 'bbr3')],
          tempK: 298.15,
          solvent: 'toluene',
          observationWindowS: 3600,
          maxCandidates: 6,
        });
        const okRes = Boolean(rxn?.candidates.some((c) => c.candidate.kind === 'solvolysis_halide_elimination'));
        return { ok: okRes, actual: rxn?.candidates.map((c) => c.candidate.kind).join(',') ?? 'null' };
      },
    },
    {
      name: 'Audit: n-BuLi + BBr3 -> transmetallation',
      fn: () => {
        const rxn = runReactionEngineV2WasmSync({
          reactants: [smilesToGraph('CCCC[Li]', 'buli'), smilesToGraph('BrB(Br)Br', 'bbr3')],
          tempK: 298.15,
          solvent: 'neat',
          observationWindowS: 3600,
          maxCandidates: 6,
        });
        const okRes = Boolean(rxn?.candidates.some((c) => c.candidate.kind === 'main_group_substitution'));
        return { ok: okRes, actual: rxn?.candidates.map((c) => c.candidate.kind).join(',') ?? 'null' };
      },
    },
    {
      name: 'Audit: NaN3 + POCl3 (MeCN, 298K) -> SN2@P + hazard warning',
      fn: () => {
        const rxn = runReactionEngineV2WasmSync({
          reactants: [smilesToGraph('[Na+].[N-]=[N+]=[N-]', 'nan3'), smilesToGraph('O=P(Cl)(Cl)Cl', 'pocl3')],
          tempK: 298.15,
          solvent: 'acetonitrile',
          observationWindowS: 3600,
          maxCandidates: 6,
        });
        const hit = rxn?.candidates.find((c) => c.candidate.kind === 'main_group_substitution');
        const okRes = Boolean(hit && (hit.candidate.deltaGDaggerKjMol ?? 999) < 80 && hit.candidate.hazardWarning);
        return { ok: okRes, actual: `kind=${hit?.candidate.kind ?? 'none'}, dG‡=${hit?.candidate.deltaGDaggerKjMol ?? 'none'}` };
      },
    },
  ];
  let qPass = 0;
  for (const tc of qCases) {
    const res = tc.fn();
    if (res.ok) qPass += 1;
    else {
      wrongCases.push({
        track: 'quantum_ode',
        cluster: 'physics_invariant',
        caseName: tc.name,
        expected: 'pass',
        actual: res.actual,
      });
    }
  }

  const totalChecks = orgCases.length + inorgCases.length + physCases.length + pkaCases.length + piCases.length + qCases.length;
  const totalPass = orgPass + inorgPass + phasePass + pkaPass + piPass + qPass;
  const overallAcc = Number(((totalPass / totalChecks) * 100).toFixed(1));

  let gitSha = 'unknown';
  try {
    gitSha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    // ignore
  }

  const record = {
    timestamp: new Date().toISOString(),
    version: getChemCoreWasmVersion(),
    gitSha,
    mode,
    seed,
    overallAcc,
    totalPass,
    totalChecks,
    tracks: {
      organic: { pass: orgPass, total: orgCases.length, fpr: orgNegTotal > 0 ? Number((orgFp / orgNegTotal).toFixed(3)) : 0 },
      inorganic: { pass: inorgPass, total: inorgCases.length },
      physchem: {
        phasePass,
        total: physCases.length,
        mpMae: Number.isFinite(mpMae) ? Number(mpMae.toFixed(1)) : null,
        bpMae: Number.isFinite(bpMae) ? Number(bpMae.toFixed(1)) : null,
      },
      pka: {
        pass: pkaPass,
        total: pkaCases.length,
        mae: Number.isFinite(pkaMae) ? Number(pkaMae.toFixed(2)) : null,
      },
      grandClarPi: { pass: piPass, total: piCases.length },
      quantumOde: { pass: qPass, total: qCases.length },
    },
    wrongCount: wrongCases.length,
  };

  const benchDir = path.resolve(process.cwd(), 'benchmarks');
  fs.mkdirSync(benchDir, { recursive: true });
  fs.appendFileSync(path.join(benchDir, 'history.jsonl'), JSON.stringify(record) + '\n', 'utf8');

  if (mode === 'full') {
    const clusters = new Map<string, WrongCase[]>();
    for (const wc of wrongCases) {
      const k = `${wc.track} :: ${wc.cluster}`;
      const arr = clusters.get(k) ?? [];
      arr.push(wc);
      clusters.set(k, arr);
    }
    const mdLines = [
      `# Carbene v1.4.0 Benchmark Wrong-Case Digest`,
      ``,
      `- Timestamp: \`${record.timestamp}\``,
      `- Version: \`v${record.version}\` (\`${gitSha}\`)`,
      `- Mode: \`${mode}\` | Seed: \`${seed}\``,
      `- Overall Accuracy: **${overallAcc}%** (${totalPass}/${totalChecks})`,
      ``,
      `## Track Summary`,
      ``,
      `| Track | Result | Detail |`,
      `| --- | --- | --- |`,
      `| Organic Rxn | ${orgPass}/${orgCases.length} | FPR=${record.tracks.organic.fpr} |`,
      `| Inorganic | ${inorgPass}/${inorgCases.length} | GEM / proton transfer / redox / ppt / Lewis |`,
      `| PhysChem 25 °C | ${phasePass}/${physCases.length} | MpMAE=${record.tracks.physchem.mpMae ?? 'NaN'} °C, BpMAE=${record.tracks.physchem.bpMae ?? 'NaN'} °C |`,
      `| pKa | ${pkaPass}/${pkaCases.length} | MAE=${record.tracks.pka.mae ?? 'NaN'} |`,
      `| Grand Clar / Pi | ${piPass}/${piCases.length} | TS ↔ Rust parity |`,
      `| Rust EHT & ODE | ${qPass}/${qCases.length} | Orbitals + Grid + Stiff ODE |`,
      ``,
      `## Clustered Wrong Cases (${wrongCases.length})`,
      ``,
    ];
    if (wrongCases.length === 0) {
      mdLines.push(`> Zero wrong cases in this run.`);
    } else {
      for (const [key, items] of clusters.entries()) {
        mdLines.push(`### ${key} (${items.length})`);
        for (const it of items) {
          mdLines.push(`- **${it.caseName}**: expected \`${it.expected}\`, got \`${it.actual}\``);
        }
        mdLines.push('');
      }
    }
    fs.writeFileSync(path.join(benchDir, 'wrong_cases_digest.md'), mdLines.join('\n'), 'utf8');
  }

  console.log(`BENCH_V140 [${mode}] overall=${overallAcc}% (${totalPass}/${totalChecks}) wrong=${wrongCases.length}`);
  console.log(JSON.stringify(record.tracks, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
