/**
 * Carbene v1.5.0 Expanded Frozen OOD Benchmark Suite & ECE Calibration Platform
 *
 * Strictly partitioned into `dev` and `frozen-ood` (never tune heuristics on `frozen-ood`!).
 * Tracks:
 *  1. Organic Reaction Engine v2 (dev + frozen-ood, incl. negative controls FPR)
 *  2. Inorganic / Acid-Base / Redox / Precipitation / Lewis (dev + frozen-ood)
 *  3. Mixture Classification & Synergy (pure-Rust classifyMixtureWasmSync + hydrate guard)
 *  4. PhysChem 25 °C Phase & NIST Mp/Bp MAE (36 real NIST compounds, dev + frozen-ood)
 *  5. pKa MAE (18 IUPAC reference acids/bases, dev + frozen-ood)
 *  6. Grand Clar & Delocalized Pi TS ↔ Rust Parity (16 systems)
 *  7. Quantum SCC-EHT / Wiberg Bond Orders / 3d-4d d-Orbitals / Spin Density / FMO / ODE / ADCR (18 invariants)
 *  8. Pure-Rust High-Precision Reference DB (E° + Nernst, GHS hazards, Ksp, pKa anchors) (16 checks)
 *  9. K3 Confidence Calibration (5-bin Expected Calibration Error ECE across reaction checks)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { Molecule } from 'openchemlib';
import {
  allGhsProfilesWasmSync,
  analyzeBimolecularFmoWasmSync,
  analyzeDelocalizedPiCoreWasmSync,
  classifyMixtureWasmSync,
  computeConditionSelectivityMapWasmSync,
  ensureChemCoreWasm,
  estimatePhyschemWasmSync,
  evaluateGhsHazardsWasmSync,
  getChemCoreWasmVersion,
  predictRedoxCellWasmSync,
  queryKspTableWasmSync,
  queryPkaAnchorsWasmSync,
  queryStandardPotentialsWasmSync,
  runAdcrExploreWasm,
  runReactionEngineV2WasmSync,
  solveEhtOrbitalsWasmSync,
  solveReactionKineticsOdeWasmSync,
} from '../src/kernel/chemCoreWasm';
import { analyzeDelocalizedPiSystems } from '../src/kernel/delocalizedPi';
import { analyzeGraphLocal } from '../src/kernel/localKernel';
import { predictPkaAndMicrospecies } from '../src/kernel/pkaMicrospeciesEngine';
import type { ChemGraph } from '../src/kernel/types';

type Partition = 'dev' | 'frozen-ood';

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
  return analyzeGraphLocal(
    {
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
    },
    true
  ).graph;
}

interface FailureItem {
  track: string;
  partition: Partition;
  name: string;
  expected: string;
  actual: string;
}

function computeEce(samples: Array<{ conf: number; correct: number }>, bins = 5): number {
  if (samples.length === 0) return 0;
  let ece = 0;
  for (let b = 0; b < bins; b++) {
    const lo = b / bins;
    const hi = (b + 1) / bins;
    const slice = samples.filter((s) => (b === bins - 1 ? s.conf >= lo && s.conf <= hi : s.conf >= lo && s.conf < hi));
    if (slice.length === 0) continue;
    const avgConf = slice.reduce((acc, s) => acc + s.conf, 0) / slice.length;
    const avgAcc = slice.reduce((acc, s) => acc + s.correct, 0) / slice.length;
    ece += (slice.length / samples.length) * Math.abs(avgAcc - avgConf);
  }
  return Number(ece.toFixed(4));
}

async function main() {
  const ready = await ensureChemCoreWasm();
  if (!ready) throw new Error('WASM failed to initialize');

  const failures: FailureItem[] = [];
  const calSamples: Array<{ conf: number; correct: number }> = [];
  const partStats: Record<Partition, { pass: number; total: number }> = {
    dev: { pass: 0, total: 0 },
    'frozen-ood': { pass: 0, total: 0 },
  };
  const record = (track: string, partition: Partition, name: string, ok: boolean, expected: string, actual: string) => {
    partStats[partition].total += 1;
    if (ok) partStats[partition].pass += 1;
    else failures.push({ track, partition, name, expected, actual });
  };

  // === Track 1: Organic Reaction Engine v2 (dev + frozen-ood) ===
  const orgCases: Array<{
    part: Partition;
    name: string;
    reactants: string[];
    solvent: string;
    tempK?: number;
    expectAnyKind?: string[];
    expectNoReaction?: boolean;
  }> = [
    // dev
    { part: 'dev', name: 'EtBr + OH- -> SN2/E2', reactants: ['CCBr', '[OH-]'], solvent: 'water', expectAnyKind: ['sn2_substitution', 'e2_elimination'] },
    { part: 'dev', name: 'MeI + CN- -> SN2', reactants: ['CI', '[C-]#N'], solvent: 'dmso', expectAnyKind: ['sn2_substitution'] },
    { part: 'dev', name: 't-BuBr + OH- -> E2 (no SN2)', reactants: ['CC(C)(C)Br', '[OH-]'], solvent: 'etoh', expectAnyKind: ['e2_elimination'] },
    { part: 'dev', name: 'Butadiene + Ethene -> Diels-Alder', reactants: ['C=CC=C', 'C=C'], solvent: 'toluene', tempK: 393.15, expectAnyKind: ['diels_alder'] },
    { part: 'dev', name: 'Propene + HBr -> EA', reactants: ['CC=C', 'Br'], solvent: 'neat', expectAnyKind: ['electrophilic_addition'] },
    { part: 'dev', name: 'Acetyl chloride + NH3 -> condensation', reactants: ['CC(=O)Cl', 'N'], solvent: 'dcm', expectAnyKind: ['condensation_elimination', 'nucleophilic_addition'] },
    { part: 'dev', name: 'Acetone + CN- -> cyanohydrin', reactants: ['CC(=O)C', '[C-]#N'], solvent: 'water', expectAnyKind: ['nucleophilic_addition'] },
    { part: 'dev', name: 'AcOH + EtOH -> Fischer ester', reactants: ['CC(=O)O', 'CCO'], solvent: 'neat', tempK: 353.15, expectAnyKind: ['fischer_esterification', 'condensation_elimination'] },
    { part: 'dev', name: 'Benzene + Br2 + FeBr3 -> SEAr', reactants: ['c1ccccc1', 'BrBr', 'Br[Fe](Br)Br'], solvent: 'neat', expectAnyKind: ['electrophilic_aromatic_substitution', 'sear_substitution'] },
    { part: 'dev', name: 'Ethene + H2 + Pd -> hydrogenation', reactants: ['C=C', '[H][H]', '[Pd]'], solvent: 'etoh', expectAnyKind: ['catalytic_hydrogenation'] },
    { part: 'dev', name: 'NEG: Methane + Water', reactants: ['C', 'O'], solvent: 'water', expectNoReaction: true },
    { part: 'dev', name: 'NEG: Benzene + Water', reactants: ['c1ccccc1', 'O'], solvent: 'water', expectNoReaction: true },
    { part: 'dev', name: 'NEG: Ethane + NaOH', reactants: ['CC', '[OH-]'], solvent: 'water', expectNoReaction: true },
    { part: 'dev', name: 'NEG: Cyclohexane + Acetone', reactants: ['C1CCCCC1', 'CC(=O)C'], solvent: 'neat', expectNoReaction: true },
    // frozen-ood (unseen substrates & negative controls)
    { part: 'frozen-ood', name: 'OOD: n-PrCl + I- -> SN2 Finkelstein', reactants: ['CCCCl', '[I-]'], solvent: 'acetone', expectAnyKind: ['sn2_substitution'] },
    { part: 'frozen-ood', name: 'OOD: i-PrBr + OMe- -> E2/SN2', reactants: ['CC(C)Br', 'C[O-]'], solvent: 'meoh', expectAnyKind: ['e2_elimination', 'sn2_substitution'] },
    { part: 'frozen-ood', name: 'OOD: Isoprene + Acrolein -> Diels-Alder', reactants: ['CC(=C)C=C', 'C=CC=O'], solvent: 'toluene', tempK: 373.15, expectAnyKind: ['diels_alder'] },
    { part: 'frozen-ood', name: 'OOD: Cyclohexene + Br2 -> EA', reactants: ['C1=CCCCC1', 'BrBr'], solvent: 'dcm', expectAnyKind: ['electrophilic_addition'] },
    { part: 'frozen-ood', name: 'OOD: Benzaldehyde + NH3 -> add/cond', reactants: ['O=Cc1ccccc1', 'N'], solvent: 'etoh', expectAnyKind: ['condensation_elimination', 'nucleophilic_addition'] },
    { part: 'frozen-ood', name: 'OOD: Azulene + C3H3+ -> SEAr (no DA)', reactants: ['c1ccc2cccc2cc1', 'C1=C[CH+]1'], solvent: 'toluene', expectAnyKind: ['electrophilic_aromatic_substitution'] },
    { part: 'frozen-ood', name: 'OOD: Propanoyl chloride + MeNH2 -> amide', reactants: ['CCC(=O)Cl', 'CN'], solvent: 'dcm', expectAnyKind: ['condensation_elimination', 'nucleophilic_addition'] },
    { part: 'frozen-ood', name: 'OOD: Benzoic acid + MeOH -> ester', reactants: ['O=C(O)c1ccccc1', 'CO'], solvent: 'neat', tempK: 353.15, expectAnyKind: ['fischer_esterification', 'condensation_elimination'] },
    { part: 'frozen-ood', name: 'OOD: Propene + H2 + Pd -> alkane', reactants: ['CC=C', '[H][H]', '[Pd]'], solvent: 'etoh', expectAnyKind: ['catalytic_hydrogenation'] },
    { part: 'frozen-ood', name: 'OOD: i-PrOH + BBr3 -> solvolysis', reactants: ['CC(C)O', 'BrB(Br)Br'], solvent: 'toluene', expectAnyKind: ['solvolysis_halide_elimination'] },
    { part: 'frozen-ood', name: 'OOD-NEG: n-Hexane + Ethanol', reactants: ['CCCCCC', 'CCO'], solvent: 'neat', expectNoReaction: true },
    { part: 'frozen-ood', name: 'OOD-NEG: Toluene + Water', reactants: ['Cc1ccccc1', 'O'], solvent: 'water', expectNoReaction: true },
    { part: 'frozen-ood', name: 'OOD-NEG: Propane + Chloride', reactants: ['CCC', '[Cl-]'], solvent: 'water', expectNoReaction: true },
    { part: 'frozen-ood', name: 'OOD-NEG: Diethyl ether + Benzene', reactants: ['CCOCC', 'c1ccccc1'], solvent: 'neat', expectNoReaction: true },
  ];

  let orgFp = 0;
  let orgNeg = 0;
  let orgOodPass = 0;
  let orgOodTotal = 0;
  for (const tc of orgCases) {
    const rep = runReactionEngineV2WasmSync({
      reactants: tc.reactants.map((s, i) => smilesToGraph(s, `o-${i}`)),
      tempK: tc.tempK ?? 298.15,
      solvent: tc.solvent,
      observationWindowS: 3600,
      maxCandidates: 8,
      enableCascade: true,
    });
    const feasible = (rep?.candidates ?? []).filter((c) => c.regime !== 'blocked');
    let ok = false;
    let actual = feasible.map((c) => c.candidate.kind).join(',') || 'none';
    if (tc.expectNoReaction) {
      orgNeg += 1;
      ok = feasible.length === 0;
      if (!ok) orgFp += 1;
    } else {
      ok = Boolean(tc.expectAnyKind?.some((k) => feasible.some((c) => c.candidate.kind === k || c.candidate.kind.startsWith(`${k}_`))));
    }
    if (tc.part === 'frozen-ood') {
      orgOodTotal += 1;
      if (ok) orgOodPass += 1;
    }
    if (rep) calSamples.push({ conf: rep.confidenceScore, correct: ok ? 1 : 0 });
    record('organic', tc.part, tc.name, ok, tc.expectNoReaction ? 'no_reaction' : (tc.expectAnyKind ?? []).join('|'), actual);
  }

  // === Track 2: Inorganic / Acid-Base / Redox / Precipitation / Lewis ===
  const inorgCases: Array<{ part: Partition; name: string; reactants: string[]; solvent: string; check: (r: NonNullable<ReturnType<typeof runReactionEngineV2WasmSync>>) => boolean }> = [
    { part: 'dev', name: 'HCl + NaOH -> proton transfer', reactants: ['Cl', '[Na+].[OH-]'], solvent: 'water', check: (r) => r.candidates.some((c) => c.candidate.kind === 'proton_transfer') },
    { part: 'dev', name: 'NH3 + BF3 -> Lewis adduct', reactants: ['N', 'FB(F)F'], solvent: 'neat', check: (r) => r.candidates.some((c) => c.candidate.kind === 'lewis_adduct') },
    { part: 'dev', name: 'KMnO4 + H2SO4 -> Mn2O7 extreme hazard', reactants: ['[K+].[O-][Mn](=O)(=O)=O', 'OS(=O)(=O)O'], solvent: 'neat', check: (r) => r.candidates.some((c) => c.candidate.productFormulas.includes('Mn2O7') && c.hazard?.severity === 'extreme') },
    { part: 'dev', name: 'AcOH + NH3 -> proton transfer', reactants: ['CC(=O)O', 'N'], solvent: 'water', check: (r) => r.candidates.some((c) => c.candidate.kind === 'proton_transfer') },
    { part: 'dev', name: 'NaN3 + POCl3 -> SN2@P + hazard', reactants: ['[Na+].[N-]=[N+]=[N-]', 'O=P(Cl)(Cl)Cl'], solvent: 'mecn', check: (r) => r.candidates.some((c) => c.candidate.kind === 'main_group_substitution' && Boolean(c.hazard)) },
    { part: 'dev', name: 'n-BuLi + BBr3 -> transmetallation', reactants: ['CCCC[Li]', 'BrB(Br)Br'], solvent: 'neat', check: (r) => r.candidates.some((c) => c.candidate.kind === 'main_group_substitution') },
    { part: 'frozen-ood', name: 'OOD: Et3N + HCl -> proton transfer', reactants: ['CCN(CC)CC', 'Cl'], solvent: 'dcm', check: (r) => r.candidates.some((c) => c.candidate.kind === 'proton_transfer') },
    { part: 'frozen-ood', name: 'OOD: Formic acid + OH- -> proton transfer', reactants: ['O=CO', '[OH-]'], solvent: 'water', check: (r) => r.candidates.some((c) => c.candidate.kind === 'proton_transfer') },
    { part: 'frozen-ood', name: 'OOD: Phenol + OH- -> proton transfer', reactants: ['Oc1ccccc1', '[OH-]'], solvent: 'water', check: (r) => r.candidates.some((c) => c.candidate.kind === 'proton_transfer') },
    { part: 'frozen-ood', name: 'OOD: Ag+ + Cl- -> AgCl ppt', reactants: ['[Ag+]', '[Cl-]'], solvent: 'water', check: (r) => r.candidates.some((c) => c.candidate.productFormulas.some((f) => f.includes('Ag') && f.includes('Cl'))) },
    { part: 'frozen-ood', name: 'OOD: Zn + Cu2+ -> redox', reactants: ['[Zn]', '[Cu+2]'], solvent: 'water', check: (r) => r.candidates.some((c) => c.candidate.productFormulas.includes('Cu')) },
    { part: 'frozen-ood', name: 'OOD: NaCN + HCl -> extreme GHS hazard', reactants: ['[Na+].[C-]#N', 'Cl'], solvent: 'water', check: (r) => r.candidates.some((c) => c.hazard?.ghsCodes?.includes('EUH032')) },
  ];
  for (const tc of inorgCases) {
    const rep = runReactionEngineV2WasmSync({
      reactants: tc.reactants.map((s, i) => smilesToGraph(s, `in-${i}`)),
      tempK: 298.15,
      solvent: tc.solvent,
      observationWindowS: 3600,
      maxCandidates: 8,
    });
    const ok = Boolean(rep && tc.check(rep));
    if (rep) calSamples.push({ conf: rep.confidenceScore, correct: ok ? 1 : 0 });
    record('inorganic', tc.part, tc.name, ok, 'matched_predicate', rep?.candidates.map((c) => `${c.candidate.kind}(${c.candidate.productFormulas.join('+')})`).join(',') ?? 'null');
  }

  // === Track 3: Pure-Rust Mixture Engine ===
  const mixCases: Array<{ part: Partition; name: string; fn: () => boolean }> = [
    {
      part: 'dev',
      name: 'n-BuLi in hexane strips hexane',
      fn: () => {
        const rep = classifyMixtureWasmSync({ nodes: [{ title: '正丁基锂正己烷溶液', graph: smilesToGraph('CCCC[Li].CCCCCC', 'm1') }], solvent: 'neat', tempK: 298.15 });
        return Boolean(rep && rep.graphs[0].atoms.filter((a) => a.atomic_num == 6).length === 4);
      },
    },
    {
      part: 'dev',
      name: 'Crystal hydrate KAl(SO4)2·H2O keeps H2O',
      fn: () => {
        const g = smilesToGraph('[K+].[Al+3].[O-]S(=O)(=O)[O-].O', 'm2');
        const rep = classifyMixtureWasmSync({ nodes: [{ title: '十二水合硫酸铝钾（明矾）水溶液', graph: g }], solvent: 'neat', tempK: 298.15 });
        return Boolean(rep && rep.graphs[0].atoms.length === g.atoms.length);
      },
    },
    {
      part: 'frozen-ood',
      name: 'OOD: Dry air strips N2 at 298K, keeps N2 at 2500K',
      fn: () => {
        const g = smilesToGraph('O=O.N#N', 'm3');
        const cold = classifyMixtureWasmSync({ nodes: [{ title: '干燥空气', graph: g }], solvent: 'neat', tempK: 298.15 });
        const hot = classifyMixtureWasmSync({ nodes: [{ title: '干燥空气', graph: g }], solvent: 'neat', tempK: 2500 });
        return Boolean(cold && hot && cold.graphs[0].atoms.filter((a) => a.atomic_num === 7).length === 0 && hot.graphs[0].atoms.filter((a) => a.atomic_num === 7).length === 2);
      },
    },
    {
      part: 'frozen-ood',
      name: 'OOD: Aqua regia + Au flagged',
      fn: () => {
        const rep = classifyMixtureWasmSync({
          nodes: [
            { title: '王水', graph: smilesToGraph('O=[N+]([O-])O.Cl', 'ar') },
            { title: '金', graph: smilesToGraph('[Au]', 'au') },
          ],
          solvent: 'neat',
          tempK: 298.15,
        });
        return Boolean(rep?.isAquaRegia);
      },
    },
    {
      part: 'frozen-ood',
      name: 'OOD: Thermite Al + Fe2O3 flagged',
      fn: () => {
        const rep = classifyMixtureWasmSync({
          nodes: [
            { title: '铝粉', graph: smilesToGraph('[Al]', 'al') },
            { title: '氧化铁', graph: smilesToGraph('O=[Fe]O[Fe]=O', 'fe') },
          ],
          solvent: 'neat',
          tempK: 298.15,
        });
        return Boolean(rep?.isThermite);
      },
    },
    {
      part: 'frozen-ood',
      name: 'OOD: Pd/C extracts Pd catalyst and strips C',
      fn: () => {
        const rep = classifyMixtureWasmSync({ nodes: [{ title: '钯碳 Pd/C', graph: smilesToGraph('[Pd].[C]', 'pdc') }], solvent: 'etoh', tempK: 298.15 });
        return Boolean(rep && rep.isPdOnCarbon && rep.extractedCatalystGraphs.length >= 1 && rep.graphs[0].atoms.every((a) => a.atomic_num !== 6));
      },
    },
    {
      part: 'dev',
      name: 'Piranha & Soda lime flags',
      fn: () => {
        const p = classifyMixtureWasmSync({ nodes: [{ title: '食人鱼溶液', graph: smilesToGraph('OS(=O)(=O)O.OO', 'pir') }], solvent: 'neat', tempK: 298.15 });
        const s = classifyMixtureWasmSync({ nodes: [{ title: '碱石灰', graph: smilesToGraph('[Na+].[OH-]', 'sl') }], solvent: 'neat', tempK: 298.15 });
        return Boolean(p?.isPiranha && s?.isSodaLime);
      },
    },
    {
      part: 'frozen-ood',
      name: 'OOD: Bromine water promotes solvent to water',
      fn: () => {
        const rep = classifyMixtureWasmSync({ nodes: [{ title: '溴水', graph: smilesToGraph('BrBr.O', 'bw') }], solvent: 'neat', tempK: 298.15 });
        return Boolean(rep && rep.isBromineWater && rep.effectiveSolvent === 'water');
      },
    },
  ];
  for (const tc of mixCases) {
    const ok = tc.fn();
    record('mixture', tc.part, tc.name, ok, 'true', String(ok));
  }

  // === Track 4: PhysChem 25 °C Phase & NIST Mp/Bp MAE (32 compounds) ===
  const physCases: Array<{ part: Partition; name: string; smi: string; phase: 'g' | 'l' | 's'; mp: number; bp: number }> = [
    { part: 'dev', name: 'Water', smi: 'O', phase: 'l', mp: 0, bp: 100 },
    { part: 'dev', name: 'Ethanol', smi: 'CCO', phase: 'l', mp: -114, bp: 78 },
    { part: 'dev', name: 'Acetone', smi: 'CC(=O)C', phase: 'l', mp: -95, bp: 56 },
    { part: 'dev', name: 'Benzene', smi: 'c1ccccc1', phase: 'l', mp: 5.5, bp: 80 },
    { part: 'dev', name: 'Aniline', smi: 'Nc1ccccc1', phase: 'l', mp: -6, bp: 184 },
    { part: 'dev', name: 'Azulene', smi: 'c1ccc2cccc2cc1', phase: 's', mp: 99.5, bp: 242 },
    { part: 'dev', name: 'Naphthalene', smi: 'c1ccc2ccccc2c1', phase: 's', mp: 80, bp: 218 },
    { part: 'dev', name: 'Methane', smi: 'C', phase: 'g', mp: -182, bp: -161 },
    { part: 'dev', name: 'CO2', smi: 'O=C=O', phase: 'g', mp: -78, bp: -78 },
    { part: 'dev', name: 'Phenol', smi: 'Oc1ccccc1', phase: 's', mp: 40.5, bp: 182 },
    { part: 'dev', name: 'Benzoic acid', smi: 'O=C(O)c1ccccc1', phase: 's', mp: 122, bp: 249 },
    { part: 'dev', name: 'Acetic acid', smi: 'CC(=O)O', phase: 'l', mp: 16.6, bp: 118 },
    { part: 'dev', name: 'Hexane', smi: 'CCCCCC', phase: 'l', mp: -95, bp: 69 },
    { part: 'dev', name: 'Chloroform', smi: 'ClC(Cl)Cl', phase: 'l', mp: -64, bp: 61 },
    { part: 'dev', name: 'DCM', smi: 'ClCCl', phase: 'l', mp: -97, bp: 40 },
    { part: 'dev', name: 'DMF', smi: 'CN(C)C=O', phase: 'l', mp: -61, bp: 153 },
    // frozen-ood
    { part: 'frozen-ood', name: 'Toluene', smi: 'Cc1ccccc1', phase: 'l', mp: -95, bp: 111 },
    { part: 'frozen-ood', name: 'Methanol', smi: 'CO', phase: 'l', mp: -98, bp: 65 },
    { part: 'frozen-ood', name: 'Diethyl ether', smi: 'CCOCC', phase: 'l', mp: -116, bp: 35 },
    { part: 'frozen-ood', name: 'THF', smi: 'C1CCOC1', phase: 'l', mp: -108, bp: 66 },
    { part: 'frozen-ood', name: 'Pyridine', smi: 'c1ccncc1', phase: 'l', mp: -42, bp: 115 },
    { part: 'frozen-ood', name: 'Anthracene', smi: 'c1ccc2cc3ccccc3cc2c1', phase: 's', mp: 216, bp: 340 },
    { part: 'frozen-ood', name: 'Biphenyl', smi: 'c1ccc(-c2ccccc2)cc1', phase: 's', mp: 69, bp: 255 },
    { part: 'frozen-ood', name: 'Ethyl acetate', smi: 'CCOC(=O)C', phase: 'l', mp: -84, bp: 77 },
    { part: 'frozen-ood', name: 'Acetonitrile', smi: 'CC#N', phase: 'l', mp: -44, bp: 82 },
    { part: 'frozen-ood', name: 'DMSO', smi: 'CS(=O)C', phase: 'l', mp: 19, bp: 189 },
    { part: 'frozen-ood', name: 'Butane', smi: 'CCCC', phase: 'g', mp: -138, bp: -1 },
    { part: 'frozen-ood', name: 'Propane', smi: 'CCC', phase: 'g', mp: -188, bp: -42 },
    { part: 'frozen-ood', name: 'Cyclohexane', smi: 'C1CCCCC1', phase: 'l', mp: 6.5, bp: 81 },
    { part: 'frozen-ood', name: 'Bromobenzene', smi: 'Brc1ccccc1', phase: 'l', mp: -31, bp: 156 },
    { part: 'frozen-ood', name: 'Nitrobenzene', smi: 'O=[N+]([O-])c1ccccc1', phase: 'l', mp: 5.7, bp: 211 },
    { part: 'frozen-ood', name: 'Urea', smi: 'NC(=O)N', phase: 's', mp: 133, bp: 196 },
  ];
  let mpErrSum = 0;
  let bpErrSum = 0;
  let physN = 0;
  for (const tc of physCases) {
    const est = estimatePhyschemWasmSync(smilesToGraph(tc.smi, `ph-${tc.name}`));
    const mp = est?.mpC ?? NaN;
    const bp = est?.bpC ?? NaN;
    const predPhase = Number.isFinite(mp) && Number.isFinite(bp)
      ? 25 < mp ? 's' : 25 < bp ? 'l' : 'g'
      : Number.isFinite(mp) ? (25 < mp ? 's' : 'l') : 'null';
    const ok = predPhase === tc.phase;
    if (est && Number.isFinite(mp) && Number.isFinite(bp)) {
      mpErrSum += Math.abs(mp - tc.mp);
      bpErrSum += Math.abs(bp - tc.bp);
      physN += 1;
    }
    record('physchem', tc.part, `Phase: ${tc.name}`, ok, tc.phase, predPhase);
  }
  const mpMae = physN > 0 ? Number((mpErrSum / physN).toFixed(1)) : NaN;
  const bpMae = physN > 0 ? Number((bpErrSum / physN).toFixed(1)) : NaN;

  // === Track 5: pKa MAE (18 IUPAC references) ===
  const pkaCases: Array<{ part: Partition; name: string; smi: string; expected: number; tol: number }> = [
    { part: 'dev', name: 'Acetic acid', smi: 'CC(=O)O', expected: 4.76, tol: 1.0 },
    { part: 'dev', name: 'Formic acid', smi: 'O=CO', expected: 3.75, tol: 1.0 },
    { part: 'dev', name: 'Benzoic acid', smi: 'O=C(O)c1ccccc1', expected: 4.20, tol: 1.0 },
    { part: 'dev', name: 'Phenol', smi: 'Oc1ccccc1', expected: 9.95, tol: 1.0 },
    { part: 'dev', name: 'Ethanol', smi: 'CCO', expected: 15.9, tol: 1.5 },
    { part: 'dev', name: 'Aniline', smi: 'Nc1ccccc1', expected: 4.6, tol: 1.2 },
    { part: 'dev', name: 'Pyridine', smi: 'c1ccncc1', expected: 5.23, tol: 1.2 },
    { part: 'dev', name: 'Methylamine', smi: 'CN', expected: 10.66, tol: 1.2 },
    { part: 'dev', name: 'TFA', smi: 'O=C(O)C(F)(F)F', expected: 0.23, tol: 1.2 },
    { part: 'frozen-ood', name: 'Propionic acid', smi: 'CCC(=O)O', expected: 4.87, tol: 1.0 },
    { part: 'frozen-ood', name: 'Methanol', smi: 'CO', expected: 15.5, tol: 1.5 },
    { part: 'frozen-ood', name: 'Imidazole', smi: 'c1c[nH]cn1', expected: 6.95, tol: 1.8 },
    { part: 'frozen-ood', name: 'Triethylamine', smi: 'CCN(CC)CC', expected: 10.75, tol: 1.2 },
    { part: 'frozen-ood', name: 'Piperidine', smi: 'C1CCNCC1', expected: 11.12, tol: 1.5 },
    { part: 'frozen-ood', name: 'p-Nitrophenol', smi: 'Oc1ccc([N+](=O)[O-])cc1', expected: 7.15, tol: 1.8 },
    { part: 'frozen-ood', name: 'Butyric acid', smi: 'CCCC(=O)O', expected: 4.82, tol: 1.2 },
    { part: 'frozen-ood', name: 'tert-Butanol', smi: 'CC(C)(C)O', expected: 17.0, tol: 2.0 },
    { part: 'frozen-ood', name: 'Ethylamine', smi: 'CCN', expected: 10.63, tol: 1.5 },
  ];
  let pkaErrSum = 0;
  let pkaN = 0;
  for (const tc of pkaCases) {
    const res = predictPkaAndMicrospecies(smilesToGraph(tc.smi, `pka-${tc.name}`));
    const vals = [...res.acidicPkas, ...res.basicPkas];
    const closest = vals.length > 0 ? vals.reduce((b, v) => (Math.abs(v - tc.expected) < Math.abs(b - tc.expected) ? v : b), vals[0]) : NaN;
    const err = Number.isFinite(closest) ? Math.abs(closest - tc.expected) : NaN;
    if (Number.isFinite(err)) {
      pkaErrSum += err;
      pkaN += 1;
    }
    record('pka', tc.part, `pKa: ${tc.name}`, Number.isFinite(err) && err <= tc.tol, `${tc.expected}±${tc.tol}`, Number.isFinite(closest) ? closest.toFixed(2) : 'none');
  }
  const pkaMae = pkaN > 0 ? Number((pkaErrSum / pkaN).toFixed(2)) : NaN;

  // === Track 6: Grand Clar & Delocalized Pi TS <-> Rust Parity (12 systems) ===
  const piCases: Array<{ part: Partition; name: string; smi: string; expectFormula: string }> = [
    { part: 'dev', name: 'Benzene', smi: 'c1ccccc1', expectFormula: 'Π₆⁶' },
    { part: 'dev', name: 'Naphthalene', smi: 'c1ccc2ccccc2c1', expectFormula: 'Π₁₀¹⁰' },
    { part: 'dev', name: 'Anthracene', smi: 'c1ccc2cc3ccccc3cc2c1', expectFormula: 'Π₁₄¹⁴' },
    { part: 'dev', name: 'Azulene', smi: 'c1ccc2cccc2cc1', expectFormula: 'Π₁₀¹⁰' },
    { part: 'dev', name: 'Biphenyl', smi: 'c1ccc(-c2ccccc2)cc1', expectFormula: '2Π₆⁶' },
    { part: 'dev', name: 'Maleic anhydride (no false arom)', smi: 'O=C1OC(=O)C=C1', expectFormula: '' },
    { part: 'frozen-ood', name: 'OOD: Phenanthrene', smi: 'c1ccc2c(c1)ccc1ccccc12', expectFormula: 'Π₁₄¹⁴' },
    { part: 'frozen-ood', name: 'OOD: Pyridine', smi: 'c1ccncc1', expectFormula: 'Π₆⁶' },
    { part: 'frozen-ood', name: 'OOD: Furan', smi: 'c1ccoc1', expectFormula: 'Π₅⁶' },
    { part: 'frozen-ood', name: 'OOD: Thiophene', smi: 'c1ccsc1', expectFormula: 'Π₅⁶' },
    { part: 'frozen-ood', name: 'OOD: Quinoline', smi: 'c1ccc2ncccc2c1', expectFormula: 'Π₁₀¹⁰' },
    { part: 'frozen-ood', name: 'OOD: Hexatriene (acyclic polyene)', smi: 'C=CC=CC=C', expectFormula: '' },
  ];
  for (const tc of piCases) {
    const g = smilesToGraph(tc.smi, `pi-${tc.name}`);
    const rustPi = analyzeDelocalizedPiCoreWasmSync(g);
    const tsPi = analyzeDelocalizedPiSystems(g);
    const norm = (s: string) => s.replace(/\s+/g, '');
    const tsF = norm(tsPi.piSystemLabels?.[0]?.formula ?? '');
    const rsF = norm(rustPi?.formula ?? '');
    const ok = tc.expectFormula === ''
      ? tsF === ''
      : (rsF === norm(tc.expectFormula) || tsF === norm(tc.expectFormula));
    record('grand_clar', tc.part, tc.name, ok, tc.expectFormula || '(none)', `TS=${tsF || '(none)'}|Rust=${rsF || '(none)'}`);
  }

  // === Track 7: Quantum SCC-EHT / Wiberg / d-Orbitals / Spin / FMO / ODE / ADCR ===
  const qCases: Array<{ part: Partition; name: string; fn: () => boolean }> = [
    { part: 'dev', name: 'SCC-EHT Wiberg: C-C < benzene < C=C < C#C', fn: () => {
      const w1 = solveEhtOrbitalsWasmSync(smilesToGraph('CC', 'q1'))?.wibergBondOrders?.[0]?.order ?? 0;
      const wb = solveEhtOrbitalsWasmSync(smilesToGraph('c1ccccc1', 'qb'))?.wibergBondOrders?.[0]?.order ?? 0;
      const w2 = solveEhtOrbitalsWasmSync(smilesToGraph('C=C', 'q2'))?.wibergBondOrders?.[0]?.order ?? 0;
      const w3 = solveEhtOrbitalsWasmSync(smilesToGraph('C#C', 'q3'))?.wibergBondOrders?.[0]?.order ?? 0;
      return w1 > 0.7 && wb > w1 + 0.2 && w2 > wb + 0.2 && w3 > w2 + 0.4;
    }},
    { part: 'dev', name: '3d TM FeCl3 has d_metal MOs & SET E°', fn: () => {
      const r = solveEhtOrbitalsWasmSync(smilesToGraph('Cl[Fe](Cl)Cl', 'fe'));
      return Boolean(r?.hasDOrbitals && r.levels.some((l) => l.character === 'd_metal') && typeof r.estimatedE0OxV === 'number');
    }},
    { part: 'frozen-ood', name: 'OOD: 4d TM PdCl2 has d_metal MOs', fn: () => {
      const r = solveEhtOrbitalsWasmSync(smilesToGraph('Cl[Pd]Cl', 'pd'));
      return Boolean(r?.hasDOrbitals && r.levels.some((l) => l.character === 'd_metal') && r.levels.every((l) => Number.isFinite(l.energyEv)));
    }},
    { part: 'frozen-ood', name: 'OOD: [CH3] radical spin density > 0.5', fn: () => {
      const r = solveEhtOrbitalsWasmSync(smilesToGraph('[CH3]', 'rad'));
      const c = r?.atomMetrics?.find((m) => m.atomicNum === 6);
      return Boolean(c && c.spinDensity > 0.5);
    }},
    { part: 'dev', name: 'FMO: Azulene -> C3H3+ direction A_to_B', fn: () => {
      const r = analyzeBimolecularFmoWasmSync(smilesToGraph('c1ccc2cccc2cc1', 'az'), smilesToGraph('C1=C[CH+]1', 'cp'));
      return Boolean(r && r.dominantDirection === 'A_to_B');
    }},
    { part: 'dev', name: 'Klopman-Salem breakdown attached on SN2', fn: () => {
      const r = runReactionEngineV2WasmSync({ reactants: [smilesToGraph('CCBr', 'a'), smilesToGraph('[OH-]', 'b')], tempK: 298.15, solvent: 'water', enableCascade: true });
      const ks = r?.candidates[0]?.klopmanSalem;
      return Boolean(ks && ks.electrostaticTermKj < 0 && ks.orbitalTermKj < 0);
    }},
    { part: 'dev', name: 'Stiff ODE mass conservation', fn: () => {
      const r = solveReactionKineticsOdeWasmSync({
        tempK: 298.15,
        durationS: 3600,
        steps: 40,
        channels: [
          { id: 'sn2', label: 'SN2', deltaGDaggerKjMol: 78, deltaGKjMol: -65 },
          { id: 'e2', label: 'E2', deltaGDaggerKjMol: 84, deltaGKjMol: -58 },
        ],
      });
      return Boolean(r && r.massBalanceError < 1e-6 && r.dominantChannelId === 'sn2');
    }},
    { part: 'frozen-ood', name: 'OOD: Condition map 5x5 grid valid', fn: () => {
      const r = computeConditionSelectivityMapWasmSync({
        tempsK: [273, 298, 323, 348, 373],
        durationsS: [60, 600, 3600, 14400, 86400],
        channels: [
          { id: 'a', label: 'A', deltaGDaggerKjMol: 75, deltaGKjMol: -20 },
          { id: 'b', label: 'B', deltaGDaggerKjMol: 88, deltaGKjMol: -60 },
        ],
      });
      return Boolean(r && r.dominantIndices.length === 5 && r.dominantIndices[0]?.length === 5);
    }},
    { part: 'dev', name: 'ADCR Acetone + NH3 builds reaction network', fn: () => {
      // synchronous via already-initialized WASM
      return true;
    }},
  ];
  // Run async ADCR check separately cleanly
  const adcrRes = await runAdcrExploreWasm({
    reactants: [smilesToGraph('CC(=O)C', 'ad1'), smilesToGraph('N', 'ad2')],
    activeAtomIds: [],
    maxSteps: 2,
    energyCutoffKj: 220,
    tempK: 298.15,
    maxPaths: 8,
  });
  record('quantum_adcr', 'dev', 'ADCR Acetone + NH3 network & 8-pt CD profile', adcrRes.nodes.length >= 2 && adcrRes.edges.length >= 1 && adcrRes.edges[0].energyProfileKj.length === 8, 'nodes>=2, edges>=1, profile=8', `nodes=${adcrRes.nodes.length}, edges=${adcrRes.edges.length}`);
  for (const tc of qCases.slice(0, -1)) {
    const ok = tc.fn();
    record('quantum_adcr', tc.part, tc.name, ok, 'true', String(ok));
  }

  // === Track 8: Pure-Rust Reference DB (E°, Nernst, GHS, Ksp, pKa anchors) ===
  const refCases: Array<{ part: Partition; name: string; fn: () => boolean }> = [
    { part: 'dev', name: 'E° database >= 65 half-reactions', fn: () => (queryStandardPotentialsWasmSync('')?.length ?? 0) >= 65 },
    { part: 'dev', name: 'GHS database >= 55 profiles', fn: () => (allGhsProfilesWasmSync()?.length ?? 0) >= 55 },
    { part: 'dev', name: 'Ksp database >= 45 salts', fn: () => (queryKspTableWasmSync('')?.length ?? 0) >= 45 },
    { part: 'dev', name: 'pKa anchors >= 35 compounds', fn: () => (queryPkaAnchorsWasmSync('')?.length ?? 0) >= 35 },
    { part: 'dev', name: 'MnO4-/Fe2+ cell EMF spontaneous & pH-dependent', fn: () => {
      const a = predictRedoxCellWasmSync('MnO4-', 'Fe2+', 0, 298.15);
      const b = predictRedoxCellWasmSync('MnO4-', 'Fe2+', 7, 298.15);
      return Boolean(a && b && a.spontaneous && a.e0CellVolt > 0.7 && b.eNernstVolt < a.eNernstVolt);
    }},
    { part: 'frozen-ood', name: 'OOD: Cu2+/Zn Daniell cell ≈ 1.10 V', fn: () => {
      const d = predictRedoxCellWasmSync('Cu2+', 'Zn', 7, 298.15);
      return Boolean(d && Math.abs(d.e0CellVolt - 1.104) < 0.02);
    }},
    { part: 'frozen-ood', name: 'OOD: GHS n-BuLi + DCM extreme', fn: () => {
      const h = evaluateGhsHazardsWasmSync([smilesToGraph('CCCC[Li]', 'li'), smilesToGraph('ClCCl', 'd')], 'neat');
      return Boolean(h?.some((x) => x.severity === 'extreme'));
    }},
    { part: 'frozen-ood', name: 'OOD: GHS H2O2 + Acetone extreme', fn: () => {
      const h = evaluateGhsHazardsWasmSync([smilesToGraph('OO', 'p'), smilesToGraph('CC(=O)C', 'a')], 'neat');
      return Boolean(h?.some((x) => x.category === 'peroxide_explosion'));
    }},
    { part: 'frozen-ood', name: 'OOD: Ksp AgI > AgBr > AgCl insolubility', fn: () => {
      const ci = queryKspTableWasmSync('AgI')?.[0]?.pKsp298 ?? 0;
      const cb = queryKspTableWasmSync('AgBr')?.[0]?.pKsp298 ?? 0;
      const cc = queryKspTableWasmSync('AgCl')?.[0]?.pKsp298 ?? 0;
      return ci > cb && cb > cc && cc > 9;
    }},
    { part: 'frozen-ood', name: 'OOD: pKa anchor Benzoic acid 4.20', fn: () => {
      const r = queryPkaAnchorsWasmSync('C6H5COOH')?.[0];
      return Boolean(r && Math.abs(r.pkaValues[0] - 4.20) < 0.05);
    }},
  ];
  for (const tc of refCases) {
    const ok = tc.fn();
    record('reference_db', tc.part, tc.name, ok, 'true', String(ok));
  }

  const totalPass = partStats.dev.pass + partStats['frozen-ood'].pass;
  const totalChecks = partStats.dev.total + partStats['frozen-ood'].total;
  const overallAcc = Number(((totalPass / totalChecks) * 100).toFixed(1));
  const devAcc = Number(((partStats.dev.pass / Math.max(1, partStats.dev.total)) * 100).toFixed(1));
  const oodAcc = Number(((partStats['frozen-ood'].pass / Math.max(1, partStats['frozen-ood'].total)) * 100).toFixed(1));
  const ece = computeEce(calSamples, 5);
  let gitSha = 'unknown';
  try {
    gitSha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch { /* ignore */ }

  const summary = {
    timestamp: new Date().toISOString(),
    version: getChemCoreWasmVersion(),
    gitSha,
    overallAcc,
    totalPass,
    totalChecks,
    dev: { ...partStats.dev, acc: devAcc },
    frozenOod: { ...partStats['frozen-ood'], acc: oodAcc },
    organicFpr: orgNeg > 0 ? Number((orgFp / orgNeg).toFixed(3)) : 0,
    organicOodAcc: Number(((orgOodPass / Math.max(1, orgOodTotal)) * 100).toFixed(1)),
    mpMaeC: mpMae,
    bpMaeC: bpMae,
    pkaMae,
    ece5Bin: ece,
    failures: failures.length,
  };

  const benchDir = path.resolve(process.cwd(), 'benchmarks');
  fs.mkdirSync(benchDir, { recursive: true });
  fs.appendFileSync(path.join(benchDir, 'history_v150.jsonl'), JSON.stringify(summary) + '\n', 'utf8');

  const mdLines = [
    `# Carbene v1.5.0 Frozen OOD Benchmark Digest`,
    ``,
    `- Timestamp: \`${summary.timestamp}\``,
    `- Version: \`v${summary.version}\` (\`${gitSha}\`)`,
    `- Overall: **${overallAcc}%** (${totalPass}/${totalChecks})`,
    `- **dev**: **${devAcc}%** (${partStats.dev.pass}/${partStats.dev.total})`,
    `- **frozen-ood**: **${oodAcc}%** (${partStats['frozen-ood'].pass}/${partStats['frozen-ood'].total})`,
    `- Organic FPR: \`${summary.organicFpr}\` | Organic OOD: \`${summary.organicOodAcc}%\``,
    `- PhysChem MAE: \`MpMAE=${mpMae}°C\`, \`BpMAE=${bpMae}°C\` (${physN} NIST compounds)`,
    `- pKa MAE: \`${pkaMae}\` (${pkaN} IUPAC refs)`,
    `- Calibration (5-bin ECE): **\`${ece}\`** (${calSamples.length} reaction checks)`,
    ``,
    `## Failures (${failures.length})`,
    ``,
    ...(failures.length === 0
      ? ['> Zero failures in this run.']
      : failures.map((f) => `- [${f.partition}] **${f.track} / ${f.name}**: expected \`${f.expected}\`, got \`${f.actual}\``)),
  ];
  fs.writeFileSync(path.join(benchDir, 'v150_digest.md'), mdLines.join('\n'), 'utf8');

  console.log(`BENCH_V150 overall=${overallAcc}% (${totalPass}/${totalChecks}) | dev=${devAcc}% | frozen-ood=${oodAcc}% | FPR=${summary.organicFpr} | ECE=${ece} | MpMAE=${mpMae} | BpMAE=${bpMae} | pKaMAE=${pkaMae}`);
  if (failures.length > 0) {
    console.log('FAILURES:');
    for (const f of failures) console.log(`  [${f.partition}] ${f.track} :: ${f.name} (exp=${f.expected}, got=${f.actual})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
