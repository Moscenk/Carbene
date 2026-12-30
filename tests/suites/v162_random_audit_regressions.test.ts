/**
 * Regressions locking in systemic pure-Rust root-cause fixes discovered by the
 * v1.6.2 stratified randomized multi-reactant (k=2..10) 100-reaction audit.
 */
import { Molecule } from 'openchemlib';
import {
  ensureChemCoreWasm,
  runReactionEngineV2WasmSync,
} from '../../src/kernel/chemCoreWasm';
import { analyzeGraphLocal } from '../../src/kernel/localKernel';
import type { ChemGraph } from '../../src/kernel/types';

function smiToGraph(smi: string, id: string): ChemGraph {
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

async function main() {
  const ok = await ensureChemCoreWasm();
  if (!ok) throw new Error('WASM failed to initialize');
  let pass = 0;
  let fail = 0;
  const check = (name: string, fn: () => string) => {
    try {
      console.log(`PASS  ${name} :: ${fn()}`);
      pass++;
    } catch (e) {
      console.error(`FAIL  ${name} :: ${e instanceof Error ? e.message : String(e)}`);
      fail++;
    }
  };

  check('audit-reg: no bogus halide-salt / halogen / alkene FMO zwitterions', () => {
    const pairs: Array<[string, string, number, string, string]> = [
      ['[NH4+].[Cl-]', 'O=S=O', 723.15, 'water', 'NH4Cl+SO2'],
      ['[NH4+].[Cl-]', 'CC(=O)N', 323.15, 'dcm', 'NH4Cl+acetamide'],
      ['[NH4+].[Cl-]', 'NC(=O)N', 573.15, 'dmso', 'NH4Cl+urea'],
      ['Oc1ccccc1', 'C=C', 273.15, 'dcm', 'phenol+ethylene'],
      ['Nc1ccccc1', 'C=CC=C', 723.15, 'toluene', 'aniline+butadiene'],
      ['ClCl', '[C-]#[O+]', 298.15, 'acetonitrile', 'Cl2+CO'],
    ];
    for (const [a, b, tempK, solvent, lbl] of pairs) {
      const rep = runReactionEngineV2WasmSync({
        reactants: [smiToGraph(a, 'a'), smiToGraph(b, 'b')],
        tempK,
        solvent,
        maxCandidates: 5,
      });
      const bad = rep?.candidates.find((c) => c.candidate.kind === 'fmo_polar_bond_formation');
      if (bad) {
        throw new Error(`${lbl} emitted bogus fmo_polar_bond_formation: ${bad.candidate.productSmiles.join('+')}`);
      }
    }
    return `6/6 pairs clean`;
  });

  check('audit-reg: Ag + Br2 forms Ag(+1)Br (never impossible AgBr2)', () => {
    const rep = runReactionEngineV2WasmSync({
      reactants: [smiToGraph('[Ag]', 'ag'), smiToGraph('BrBr', 'br2')],
      tempK: 723.15,
      solvent: 'acetonitrile',
    });
    const top = rep?.candidates[0]?.candidate;
    if (!top) throw new Error('Expected AgBr candidate');
    if (top.productFormulas.join('+') !== 'AgBr' && !top.productSmiles.some((s) => s === '[Ag+].[Br-]' || s === '[Br-].[Ag+]')) {
      throw new Error(`Expected AgBr ([Ag+].[Br-]), got ${top.productFormulas.join('+')} (${top.productSmiles.join('+')})`);
    }
    return `prod=${top.productFormulas.join('+')} (${top.productSmiles.join('+')})`;
  });

  check('audit-reg: NH3 + AlCl3 forms Lewis adduct (not mislabeled solvolysis)', () => {
    const rep = runReactionEngineV2WasmSync({
      reactants: [smiToGraph('N', 'nh3'), smiToGraph('Cl[Al](Cl)Cl', 'alcl3')],
      tempK: 353.15,
      solvent: 'acetonitrile',
    });
    const bad = rep?.candidates.find((c) => c.candidate.kind === 'solvolysis_halide_elimination');
    if (bad) throw new Error(`NH3+AlCl3 wrongly emitted solvolysis: ${bad.candidate.label}`);
    const adduct = rep?.candidates.find((c) => c.candidate.kind === 'lewis_adduct');
    if (!adduct) throw new Error(`Expected lewis_adduct for NH3+AlCl3`);
    return adduct.candidate.label;
  });

  check('audit-reg: endergonic nucleophilic_addition filtered (no conf=0.92 fake Top-1)', () => {
    const pairs: Array<[string, string, number, string]> = [
      ['Oc1ccccc1', 'O=Cc1ccccc1', 423.15, 'toluene'],
      ['CC(=O)C', 'O=P(O)(O)O', 573.15, 'dmso'],
      ['OS(=O)(=O)O', 'c1ccncc1', 723.15, 'toluene'],
    ];
    for (const [a, b, tempK, solvent] of pairs) {
      const rep = runReactionEngineV2WasmSync({
        reactants: [smiToGraph(a, 'a'), smiToGraph(b, 'b')],
        tempK,
        solvent,
      });
      const bad = rep?.candidates.find(
        (c) =>
          c.candidate.kind === 'nucleophilic_addition' &&
          (c.candidate.deltaGKjMol ?? 0) > 25 &&
          (c.candidate.deltaGDaggerKjMol ?? 0) > 85
      );
      if (bad) throw new Error(`Unfiltered endergonic nuc_add: ${bad.candidate.label} ΔG=${bad.candidate.deltaGKjMol}`);
    }
    return '3/3 endergonic dead-ends filtered';
  });

  check('audit-reg: NaBH4 chemoselectivity (does NOT reduce urea, still reduces benzaldehyde)', () => {
    const ureaRep = runReactionEngineV2WasmSync({
      reactants: [smiToGraph('[Na+].[BH4-]', 'bh4'), smiToGraph('NC(=O)N', 'urea')],
      tempK: 353.15,
      solvent: 'acetonitrile',
    });
    if (ureaRep?.candidates.some((c) => c.candidate.kind === 'hydride_reduction_quench')) {
      throw new Error('NaBH4 must NOT reduce urea');
    }
    const aldRep = runReactionEngineV2WasmSync({
      reactants: [smiToGraph('[Na+].[BH4-]', 'bh4'), smiToGraph('O=Cc1ccccc1', 'ald')],
      tempK: 298.15,
      solvent: 'protic_alcohol',
    });
    if (!aldRep?.candidates.some((c) => c.candidate.kind === 'hydride_reduction_quench')) {
      throw new Error('NaBH4 must still reduce benzaldehyde');
    }
    return 'urea=inert | benzaldehyde=reduced';
  });

  check('audit-reg: Mg + HNO3 includes nitrate salt; H2S + O2 includes H2O', () => {
    const mgRep = runReactionEngineV2WasmSync({
      reactants: [smiToGraph('[Mg]', 'mg'), smiToGraph('O=[N+]([O-])O', 'hno3')],
      tempK: 473.15,
      solvent: 'dmso',
    });
    const mgTop = mgRep?.candidates.find((c) => c.candidate.kind === 'metal_redox')?.candidate;
    if (!mgTop || !mgTop.productSmiles.some((s) => s.includes('Mg'))) {
      throw new Error(`Mg+HNO3 missing Mg salt product: ${mgTop?.productSmiles?.join('+')}`);
    }
    const h2sRep = runReactionEngineV2WasmSync({
      reactants: [smiToGraph('S', 'h2s'), smiToGraph('O=O', 'o2')],
      tempK: 723.15,
      solvent: 'neat',
    });
    const h2sTop = h2sRep?.candidates.find((c) => c.candidate.kind === 'thermal_oxidation')?.candidate;
    if (!h2sTop || !h2sTop.productSmiles.includes('O')) {
      throw new Error(`H2S+O2 missing H2O byproduct: ${h2sTop?.productSmiles?.join('+')}`);
    }
    return `Mg+HNO3=${mgTop.productSmiles.length} species | H2S+O2=${h2sTop.productSmiles.join('+')}`;
  });

  check('audit-reg: maleic anhydride + O2 + Ag does not emit ethylene hazard text', () => {
    const rep = runReactionEngineV2WasmSync({
      reactants: [
        smiToGraph('O=C1C=CC(=O)O1', 'ma'),
        smiToGraph('O=O', 'o2'),
        smiToGraph('[Ag]', 'ag'),
      ],
      tempK: 573.15,
      solvent: 'dcm',
    });
    const hit = rep?.candidates.find((c) => (c.candidate.hazardWarning ?? '').includes('乙烯/O₂'));
    if (hit) throw new Error(`Hardcoded ethylene warning leaked: ${hit.candidate.hazardWarning}`);
    return 'no ethylene hazard leakage';
  });

  console.log(`\nV162_RANDOM_AUDIT_REG: ${pass}/${pass + fail} PASS`);
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
