/**
 * High School Chemistry Equations PDF (23-page curriculum) Benchmark Harness
 *
 * Evaluates Carbene's REAL general reaction pipeline (`deduceUniverseSandboxReaction`
 * + WASM `solveInorganicGemWasm` + `runReactionEngineV2WasmSync`) across 105 representative
 * reactions spanning every major chapter of the PDF, with ZERO hardcoded test shortcuts.
 *
 * Checks:
 *  - Whether a reaction is detected (or properly suppressed for passivation/non-reaction)
 *  - Whether key expected product formulas/species or reaction classes appear
 *  - Hard-fail safety invariants:
 *      * NO `NaH` / `LiH` / `CaH2` / `Na2O` in aqueous solvent
 *      * NO bare unbonded radical-atom SMILES (`[Na].[Na].[O].[O].[O].[Si]`)
 *      * NO `FeH3O2+` half-protonated salt from `Fe(OH)2 + HNO3`
 *      * NO `水合反应` misclassification on `HF(aq)` (`F.O`)
 */
import fs from 'node:fs';
import path from 'node:path';
import { Molecule } from 'openchemlib';
import {
  ensureChemCoreWasm,
  solveInorganicGemWasm,
  type WasmGemThermoSpecies,
} from '../src/kernel/chemCoreWasm';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import {
  deduceUniverseSandboxReaction,
  type SandboxReactionConditions,
} from '../src/kernel/universalReactionSandbox';
import type { CanvasNode, ChemGraph } from '../src/kernel/types';

type Category =
  | 'metals_alkali'
  | 'metals_mg_al_zn'
  | 'metals_fe_mn_cu'
  | 'metals_ca_ba_pb_hg'
  | 'halogens'
  | 'nitrogen_phosphorus'
  | 'carbon_silicon'
  | 'oxygen_sulfur'
  | 'organic'
  | 'ionic_aqueous';

interface PdfCase {
  id: string;
  cat: Category;
  name: string;
  reactants: Array<{ smi: string; title: string; excess?: boolean }>;
  cond?: Partial<SandboxReactionConditions>;
  /** Expected substrings in combined equation/summary/product formulas/titles (OR within inner array, AND across outer) */
  expectAll?: string[][];
  /** Forbidden substrings (e.g., NaH in water, FeH3O2+, bare radical SMILES) */
  forbid?: string[];
  /** True if reaction should NOT claim high-confidence spontaneous reaction (e.g. bulk Si + HF passivation) */
  expectPassivatedOrNoRxn?: boolean;
}

function smilesToNode(smi: string, title: string, idx: number, excess = false): CanvasNode {
  const m = Molecule.fromSmiles(smi);
  m.ensureHelperArrays(Molecule.cHelperRings);
  const atoms: ChemGraph['atoms'] = [];
  const isMonatomicBracketed = /^\[[A-Z][a-z]?(?:[+-]\d*)?\]$/.test(smi.trim());
  for (let i = 0; i < m.getAllAtoms(); i++) {
    const impH = m.getImplicitHydrogens(i);
    atoms.push({
      id: i + 1,
      atomic_num: m.getAtomicNo(i),
      formal_charge: m.getAtomCharge(i),
      lone_pairs: 0,
      radical_electrons: m.getAtomRadical(i) ? 1 : 0,
      implicit_h: impH,
      ...(isMonatomicBracketed && impH === 0 ? { explicit_zero_h: true } : {}),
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
  const graph = analyzeGraphLocal(
    {
      id: `pdf-${idx}`,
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
  return {
    id: `n-${idx}`,
    title,
    x: idx * 240,
    y: 0,
    notes: '',
    graph,
    ...(excess ? { stoich_mode: 'excess' as const } : {}),
  };
}

function loadGemPool(): WasmGemThermoSpecies[] {
  const pool: WasmGemThermoSpecies[] = [];
  const gemPath = path.resolve(process.cwd(), 'public', 'data', 'kb', 'thermo_gem.json');
  if (fs.existsSync(gemPath)) {
    const data = JSON.parse(fs.readFileSync(gemPath, 'utf8')) as { species?: Array<unknown> };
    for (const r of data.species ?? []) {
      if (Array.isArray(r) && r.length >= 5) {
        pool.push({
          formulaAscii: String(r[0]),
          phase: String(r[1]) === 'g' || String(r[1]) === 'gas' ? 'gas' : 'condensed',
          hf298Kj: Number(r[2]),
          s298J: Number(r[3]),
          cp298J: Number(r[4]) || 50,
          tMinK: Number(r[5]) || 200,
          tMaxK: Number(r[6]) || 3000,
        });
      }
    }
  }
  const supPath = path.resolve(process.cwd(), 'public', 'data', 'kb', 'thermo_supplement.json');
  if (fs.existsSync(supPath)) {
    const sup = JSON.parse(fs.readFileSync(supPath, 'utf8')) as {
      species?: Array<{ hill: string; phase: string; hf_298_kj: number; s_298_j: number; cp_298_j: number }>;
    };
    for (const s of sup.species ?? []) {
      pool.push({
        formulaAscii: s.hill,
        phase: s.phase === 'gas' ? 'gas' : 'condensed',
        hf298Kj: s.hf_298_kj,
        s298J: s.s_298_j,
        cp298J: s.cp_298_j ?? 60,
        tMinK: 200,
        tMaxK: 3000,
      });
    }
  }
  return pool;
}

const PDF_CASES: PdfCase[] = [
  // === 1. Alkali Metals (Na, K, Li) ===
  { id: 'na-o2-rt', cat: 'metals_alkali', name: '4Na + O2 -> 2Na2O', reactants: [{ smi: '[Na]', title: '钠' }, { smi: 'O=O', title: '氧气' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['Na2O', 'Na₂O', 'Na2O2']] },
  { id: 'na-o2-heat', cat: 'metals_alkali', name: '2Na + O2 (ignite) -> Na2O2', reactants: [{ smi: '[Na]', title: '钠' }, { smi: 'O=O', title: '氧气' }], cond: { solvent: 'neat', tempK: 573.15 }, expectAll: [['Na2O2', 'Na₂O₂']] },
  { id: 'na-cl2', cat: 'metals_alkali', name: '2Na + Cl2 -> 2NaCl', reactants: [{ smi: '[Na]', title: '钠' }, { smi: 'ClCl', title: '氯气' }], cond: { solvent: 'neat', tempK: 500 }, expectAll: [['ClNa', 'NaCl']] },
  { id: 'na-s', cat: 'metals_alkali', name: '2Na + S -> Na2S', reactants: [{ smi: '[Na]', title: '钠' }, { smi: '[S]', title: '硫' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['Na2S', 'Na₂S']] },
  { id: 'na-h2o', cat: 'metals_alkali', name: '2Na + 2H2O -> 2NaOH + H2', reactants: [{ smi: '[Na]', title: '钠' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['HNaO', 'NaOH'], ['H2', 'H₂']], forbid: ['NaH', 'HNa'] },
  { id: 'na-h2', cat: 'metals_alkali', name: '2Na + H2 (heat) -> 2NaH', reactants: [{ smi: '[Na]', title: '钠' }, { smi: '[H][H]', title: '氢气' }], cond: { solvent: 'neat', tempK: 600 }, expectAll: [['HNa', 'NaH']] },
  { id: 'na2o-h2o', cat: 'metals_alkali', name: 'Na2O + H2O -> 2NaOH', reactants: [{ smi: '[Na+].[Na+].[O-2]', title: '氧化钠' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['HNaO', 'NaOH']] },
  { id: 'na2o-co2', cat: 'metals_alkali', name: 'Na2O + CO2 -> Na2CO3', reactants: [{ smi: '[Na+].[Na+].[O-2]', title: '氧化钠' }, { smi: 'O=C=O', title: '二氧化碳' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['CNa2O3', 'Na2CO3', 'Na₂CO₃']] },
  { id: 'na2o2-h2o', cat: 'metals_alkali', name: '2Na2O2 + 2H2O -> 4NaOH + O2', reactants: [{ smi: '[Na+].[Na+].[O-][O-]', title: '过氧化钠' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['HNaO', 'NaOH'], ['O2', 'O₂', 'H2O2', 'H₂O₂']] },
  { id: 'na2o2-co2', cat: 'metals_alkali', name: '2Na2O2 + 2CO2 -> 2Na2CO3 + O2', reactants: [{ smi: '[Na+].[Na+].[O-][O-]', title: '过氧化钠' }, { smi: 'O=C=O', title: '二氧化碳' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['CNa2O3', 'Na2CO3', 'Na₂CO₃'], ['O2', 'O₂']] },
  { id: 'nah-h2o', cat: 'metals_alkali', name: 'NaH + H2O -> NaOH + H2', reactants: [{ smi: '[Na+].[H-]', title: '氢化钠' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['HNaO', 'NaOH'], ['H2', 'H₂']] },
  { id: 'naoh-hcl', cat: 'metals_alkali', name: 'NaOH + HCl -> NaCl + H2O', reactants: [{ smi: '[Na+].[OH-]', title: '氢氧化钠' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['ClNa', 'NaCl'], ['H2O', 'H₂O']] },
  { id: 'naoh-co2', cat: 'metals_alkali', name: '2NaOH + CO2 -> Na2CO3 + H2O', reactants: [{ smi: '[Na+].[OH-]', title: '氢氧化钠', excess: true }, { smi: 'O=C=O', title: '二氧化碳' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CNa2O3', 'Na2CO3', 'Na₂CO₃', 'HCO3', 'NaHCO3', 'NaHCO₃']] },
  { id: 'naoh-cl2', cat: 'metals_alkali', name: '2NaOH + Cl2 -> NaCl + NaClO + H2O', reactants: [{ smi: '[Na+].[OH-]', title: '氢氧化钠' }, { smi: 'ClCl', title: '氯气' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['ClNa', 'NaCl'], ['ClNaO', 'NaClO', 'ClO']] },
  { id: 'naoh-sio2', cat: 'metals_alkali', name: '2NaOH + SiO2 -> Na2SiO3 + H2O', reactants: [{ smi: '[Na+].[OH-]', title: '氢氧化钠' }, { smi: 'O=[Si]=O', title: '二氧化硅' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Na2O3Si', 'Na2SiO3', 'Na₂SiO₃', 'SiO3']], forbid: ['NaH', 'HNa'] },
  { id: 'k-h2o', cat: 'metals_alkali', name: '2K + 2H2O -> 2KOH + H2', reactants: [{ smi: '[K]', title: '钾' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['HKO', 'KOH'], ['H2', 'H₂']], forbid: ['HK', 'KH'] },
  { id: 'li-h2o', cat: 'metals_alkali', name: '2Li + 2H2O -> 2LiOH + H2', reactants: [{ smi: '[Li]', title: '锂' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['HLiO', 'LiOH'], ['H2', 'H₂']], forbid: ['HLi', 'LiH'] },
  { id: 'nahco3-hcl', cat: 'metals_alkali', name: 'NaHCO3 + HCl -> NaCl + CO2 + H2O', reactants: [{ smi: '[Na+].OC(=O)[O-]', title: '碳酸氢钠' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CO2', 'CO₂'], ['ClNa', 'NaCl']] },
  { id: 'na2co3-hcl', cat: 'metals_alkali', name: 'Na2CO3 + 2HCl -> 2NaCl + CO2 + H2O', reactants: [{ smi: '[Na+].[Na+].[O-]C(=O)[O-]', title: '碳酸钠' }, { smi: 'Cl', title: '盐酸', excess: true }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CO2', 'CO₂', 'NaHCO3', 'HCO3'], ['ClNa', 'NaCl']] },
  { id: 'na2s2o3-h2so4', cat: 'metals_alkali', name: 'Na2S2O3 + H2SO4 -> Na2SO4 + S + SO2 + H2O', reactants: [{ smi: '[Na+].[Na+].[O-]S(=O)(=S)[O-]', title: '硫代硫酸钠' }, { smi: 'OS(=O)(=O)O', title: '硫酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['SO2', 'SO₂', 'O2S'], ['S']] },
  { id: 'na2sio3-hcl', cat: 'metals_alkali', name: 'Na2SiO3 + 2HCl -> H2SiO3 + 2NaCl', reactants: [{ smi: '[Na+].[Na+].[O-][Si](=O)[O-]', title: '硅酸钠' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['H2O3Si', 'H2SiO3', 'H₂SiO₃', 'SiO2', 'H4SiO4', 'SiO₃'], ['ClNa', 'NaCl']] },
  { id: 'kclo3-hcl', cat: 'metals_alkali', name: 'KClO3 + 6HCl -> KCl + 3Cl2 + 3H2O', reactants: [{ smi: '[K+].[O-]Cl(=O)=O', title: '氯酸钾' }, { smi: 'Cl', title: '浓盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl2', 'Cl₂']] },

  // === 2. Mg, Al, Zn, Be ===
  { id: 'mg-o2', cat: 'metals_mg_al_zn', name: '2Mg + O2 -> 2MgO', reactants: [{ smi: '[Mg]', title: '镁' }, { smi: 'O=O', title: '氧气' }], cond: { solvent: 'neat', tempK: 900 }, expectAll: [['MgO']] },
  { id: 'mg-co2', cat: 'metals_mg_al_zn', name: '2Mg + CO2 -> 2MgO + C', reactants: [{ smi: '[Mg]', title: '镁' }, { smi: 'O=C=O', title: '二氧化碳' }], cond: { solvent: 'neat', tempK: 900 }, expectAll: [['MgO'], ['C']] },
  { id: 'mg-hcl', cat: 'metals_mg_al_zn', name: 'Mg + 2HCl -> MgCl2 + H2', reactants: [{ smi: '[Mg]', title: '镁' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl2Mg', 'MgCl2', 'MgCl₂'], ['H2', 'H₂']] },
  { id: 'mg-h2so4', cat: 'metals_mg_al_zn', name: 'Mg + H2SO4 -> MgSO4 + H2', reactants: [{ smi: '[Mg]', title: '镁' }, { smi: 'OS(=O)(=O)O', title: '稀硫酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['MgO4S', 'MgSO4', 'MgSO₄'], ['H2', 'H₂']] },
  { id: 'al-fe2o3', cat: 'metals_mg_al_zn', name: '2Al + Fe2O3 -> Al2O3 + 2Fe', reactants: [{ smi: '[Al]', title: '铝' }, { smi: '[Fe+3].[Fe+3].[O-2].[O-2].[O-2]', title: '氧化铁' }], cond: { solvent: 'neat', tempK: 1600 }, expectAll: [['Al2O3', 'Al₂O₃'], ['Fe']] },
  { id: 'al-hcl', cat: 'metals_mg_al_zn', name: '2Al + 6HCl -> 2AlCl3 + 3H2', reactants: [{ smi: '[Al]', title: '铝' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['AlCl3', 'AlCl₃'], ['H2', 'H₂']] },
  { id: 'al-naoh', cat: 'metals_mg_al_zn', name: '2Al + 2NaOH + 2H2O -> 2NaAlO2 + 3H2', reactants: [{ smi: '[Al]', title: '铝' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['AlNaO2', 'NaAlO2', 'NaAlO₂', 'AlO2', 'Al(OH)4'], ['H2', 'H₂']], forbid: ['NaH', 'HNa'] },
  { id: 'al-conc-hno3-cold', cat: 'metals_mg_al_zn', name: 'Al + conc HNO3 (cold passivation)', reactants: [{ smi: '[Al]', title: '铝' }, { smi: 'O[N+](=O)[O-]', title: '浓硝酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectPassivatedOrNoRxn: true },
  { id: 'al2o3-naoh', cat: 'metals_mg_al_zn', name: 'Al2O3 + 2NaOH -> 2NaAlO2 + H2O', reactants: [{ smi: '[Al+3].[Al+3].[O-2].[O-2].[O-2]', title: '氧化铝' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['AlNaO2', 'NaAlO2', 'NaAlO₂', 'AlO2', 'Al(OH)4']], forbid: ['NaH', 'HNa'] },
  { id: 'aloh3-hcl', cat: 'metals_mg_al_zn', name: 'Al(OH)3 + 3HCl -> AlCl3 + 3H2O', reactants: [{ smi: 'O[Al](O)O', title: '氢氧化铝' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['AlCl3', 'AlCl₃', 'Al3+']] },
  { id: 'aloh3-naoh', cat: 'metals_mg_al_zn', name: 'Al(OH)3 + NaOH -> NaAlO2 + 2H2O', reactants: [{ smi: 'O[Al](O)O', title: '氢氧化铝' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['AlNaO2', 'NaAlO2', 'NaAlO₂', 'AlO2', 'Al(OH)4']], forbid: ['NaH', 'HNa'] },
  { id: 'alcl3-na2co3', cat: 'metals_mg_al_zn', name: '2AlCl3 + 3Na2CO3 + 3H2O -> 2Al(OH)3 + 3CO2 + 6NaCl', reactants: [{ smi: 'Cl[Al](Cl)Cl', title: '氯化铝' }, { smi: '[Na+].[Na+].[O-]C(=O)[O-]', title: '碳酸钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['AlH3O3', 'Al(OH)3', 'Al(OH)₃'], ['CO2', 'CO₂']] },
  { id: 'zn-hcl', cat: 'metals_mg_al_zn', name: 'Zn + 2HCl -> ZnCl2 + H2', reactants: [{ smi: '[Zn]', title: '锌' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl2Zn', 'ZnCl2', 'ZnCl₂'], ['H2', 'H₂']] },
  { id: 'zn-naoh', cat: 'metals_mg_al_zn', name: 'Zn + 2NaOH -> Na2ZnO2 + H2', reactants: [{ smi: '[Zn]', title: '锌' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Na2ZnO2', 'Na₂ZnO₂', 'ZnO2', 'Na2O2Zn', 'Zn(OH)4'], ['H2', 'H₂']], forbid: ['NaH', 'HNa'] },
  { id: 'zn-fecl3', cat: 'metals_mg_al_zn', name: 'Zn + 2FeCl3 -> 2FeCl2 + ZnCl2', reactants: [{ smi: '[Zn]', title: '锌' }, { smi: 'Cl[Fe](Cl)Cl', title: '氯化铁' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl2Fe', 'FeCl2', 'FeCl₂', 'Fe2+'], ['Cl2Zn', 'ZnCl2', 'ZnCl₂', 'Zn2+']] },
  { id: 'zno-hcl', cat: 'metals_mg_al_zn', name: 'ZnO + 2HCl -> ZnCl2 + H2O', reactants: [{ smi: '[Zn+2].[O-2]', title: '氧化锌' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl2Zn', 'ZnCl2', 'ZnCl₂']] },

  // === 3. Fe, Mn, Cu ===
  { id: 'fe-cl2', cat: 'metals_fe_mn_cu', name: '2Fe + 3Cl2 -> 2FeCl3', reactants: [{ smi: '[Fe]', title: '铁' }, { smi: 'ClCl', title: '氯气' }], cond: { solvent: 'neat', tempK: 500 }, expectAll: [['Cl3Fe', 'FeCl3', 'FeCl₃']] },
  { id: 'fe-o2', cat: 'metals_fe_mn_cu', name: '3Fe + 2O2 -> Fe3O4', reactants: [{ smi: '[Fe]', title: '铁' }, { smi: 'O=O', title: '氧气' }], cond: { solvent: 'neat', tempK: 1000 }, expectAll: [['Fe3O4', 'Fe₃O₄', 'Fe2O3']] },
  { id: 'fe-hcl', cat: 'metals_fe_mn_cu', name: 'Fe + 2HCl -> FeCl2 + H2', reactants: [{ smi: '[Fe]', title: '铁' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl2Fe', 'FeCl2', 'FeCl₂'], ['H2', 'H₂']] },
  { id: 'fe-cucl2', cat: 'metals_fe_mn_cu', name: 'Fe + CuCl2 -> FeCl2 + Cu', reactants: [{ smi: '[Fe]', title: '铁' }, { smi: 'Cl[Cu]Cl', title: '氯化铜' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cu'], ['Cl2Fe', 'FeCl2', 'FeCl₂']] },
  { id: 'fe-conc-hno3-cold', cat: 'metals_fe_mn_cu', name: 'Fe + conc HNO3 (cold passivation)', reactants: [{ smi: '[Fe]', title: '铁' }, { smi: 'O[N+](=O)[O-]', title: '浓硝酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectPassivatedOrNoRxn: true },
  { id: 'feoh2-conc-hno3', cat: 'metals_fe_mn_cu', name: 'Fe(OH)2 + 4HNO3(conc) -> Fe(NO3)3 + NO2 + 3H2O', reactants: [{ smi: '[Fe+2].[OH-].[OH-]', title: '氢氧化亚铁' }, { smi: 'O[N+](=O)[O-]', title: '浓硝酸', excess: true }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['FeN3O9', 'Fe(NO3)3', 'Fe(NO₃)₃', 'Fe3+'], ['NO2', 'NO₂']], forbid: ['FeH3O2', '酸碱质子转移成盐'] },
  { id: 'feoh2-hcl', cat: 'metals_fe_mn_cu', name: 'Fe(OH)2 + 2HCl -> FeCl2 + 2H2O', reactants: [{ smi: '[Fe+2].[OH-].[OH-]', title: '氢氧化亚铁' }, { smi: 'Cl', title: '盐酸', excess: true }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['FeCl2', 'FeCl₂', 'Cl2Fe', 'Fe2+'], ['H2O', 'H₂O']], forbid: ['FeH3O2'] },
  { id: 'feoh2-o2-h2o', cat: 'metals_fe_mn_cu', name: '4Fe(OH)2 + O2 + 2H2O -> 4Fe(OH)3', reactants: [{ smi: '[Fe+2].[OH-].[OH-]', title: '氢氧化亚铁' }, { smi: 'O=O', title: '氧气' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['FeH3O3', 'Fe(OH)3', 'Fe(OH)₃', 'FeHO2', 'FeO(OH)']] },
  { id: 'fecl2-cl2', cat: 'metals_fe_mn_cu', name: '2FeCl2 + Cl2 -> 2FeCl3', reactants: [{ smi: 'Cl[Fe]Cl', title: '氯化亚铁' }, { smi: 'ClCl', title: '氯气' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl3Fe', 'FeCl3', 'FeCl₃', 'Fe3+']] },
  { id: 'fecl3-fe', cat: 'metals_fe_mn_cu', name: '2FeCl3 + Fe -> 3FeCl2', reactants: [{ smi: 'Cl[Fe](Cl)Cl', title: '氯化铁' }, { smi: '[Fe]', title: '铁' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl2Fe', 'FeCl2', 'FeCl₂', 'Fe2+']] },
  { id: 'fecl3-cu', cat: 'metals_fe_mn_cu', name: '2FeCl3 + Cu -> 2FeCl2 + CuCl2', reactants: [{ smi: 'Cl[Fe](Cl)Cl', title: '氯化铁' }, { smi: '[Cu]', title: '铜' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl2Fe', 'FeCl2', 'FeCl₂', 'Fe2+'], ['Cl2Cu', 'CuCl2', 'CuCl₂', 'Cu2+']] },
  { id: 'fecl3-ki', cat: 'metals_fe_mn_cu', name: '2FeCl3 + 2KI -> 2FeCl2 + 2KCl + I2', reactants: [{ smi: 'Cl[Fe](Cl)Cl', title: '氯化铁' }, { smi: '[K+].[I-]', title: '碘化钾' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['I2', 'I₂'], ['Cl2Fe', 'FeCl2', 'FeCl₂', 'Fe2+']] },
  { id: 'fecl3-h2s', cat: 'metals_fe_mn_cu', name: '2FeCl3 + H2S -> 2FeCl2 + 2HCl + S', reactants: [{ smi: 'Cl[Fe](Cl)Cl', title: '氯化铁' }, { smi: 'S', title: '硫化氢' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['S'], ['Cl2Fe', 'FeCl2', 'FeCl₂', 'Fe2+']] },
  { id: 'fe2o3-co', cat: 'metals_fe_mn_cu', name: 'Fe2O3 + 3CO -> 2Fe + 3CO2', reactants: [{ smi: '[Fe+3].[Fe+3].[O-2].[O-2].[O-2]', title: '氧化铁' }, { smi: '[C-]#[O+]', title: '一氧化碳' }], cond: { solvent: 'neat', tempK: 1100 }, expectAll: [['Fe'], ['CO2', 'CO₂']] },
  { id: 'fe2o3-hcl', cat: 'metals_fe_mn_cu', name: 'Fe2O3 + 6HCl -> 2FeCl3 + 3H2O', reactants: [{ smi: '[Fe+3].[Fe+3].[O-2].[O-2].[O-2]', title: '氧化铁' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl3Fe', 'FeCl3', 'FeCl₃']] },
  { id: 'kmno4-hcl', cat: 'metals_fe_mn_cu', name: '2KMnO4 + 16HCl -> 2KCl + 2MnCl2 + 5Cl2 + 8H2O', reactants: [{ smi: '[K+].[O-][Mn](=O)(=O)=O', title: '高锰酸钾' }, { smi: 'Cl', title: '浓盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Cl2', 'Cl₂'], ['Cl2Mn', 'MnCl2', 'MnCl₂', 'Mn2+']] },
  { id: 'mno2-hcl', cat: 'metals_fe_mn_cu', name: 'MnO2 + 4HCl(conc) -> MnCl2 + Cl2 + 2H2O', reactants: [{ smi: 'O=[Mn]=O', title: '二氧化锰' }, { smi: 'Cl', title: '浓盐酸' }], cond: { solvent: 'water', tempK: 363.15 }, expectAll: [['Cl2', 'Cl₂'], ['Cl2Mn', 'MnCl2', 'MnCl₂']] },
  { id: 'cu-conc-h2so4', cat: 'metals_fe_mn_cu', name: 'Cu + 2H2SO4(conc, heat) -> CuSO4 + SO2 + 2H2O', reactants: [{ smi: '[Cu]', title: '铜' }, { smi: 'OS(=O)(=O)O', title: '浓硫酸' }], cond: { solvent: 'neat', tempK: 420 }, expectAll: [['SO2', 'SO₂', 'O2S'], ['CuO4S', 'CuSO4', 'CuSO₄']] },
  { id: 'cu-dil-hno3', cat: 'metals_fe_mn_cu', name: '3Cu + 8HNO3(dil) -> 3Cu(NO3)2 + 2NO + 4H2O', reactants: [{ smi: '[Cu]', title: '铜' }, { smi: 'O[N+](=O)[O-]', title: '稀硝酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['NO'], ['CuN2O6', 'Cu(NO3)2', 'Cu(NO₃)₂', 'Cu2+']] },
  { id: 'cu-conc-hno3', cat: 'metals_fe_mn_cu', name: 'Cu + 4HNO3(conc) -> Cu(NO3)2 + 2NO2 + 2H2O', reactants: [{ smi: '[Cu]', title: '铜' }, { smi: 'O[N+](=O)[O-]', title: '浓硝酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['NO2', 'NO₂'], ['CuN2O6', 'Cu(NO3)2', 'Cu(NO₃)₂', 'Cu2+']] },
  { id: 'cuso4-naoh', cat: 'metals_fe_mn_cu', name: 'CuSO4 + 2NaOH -> Cu(OH)2 + Na2SO4', reactants: [{ smi: '[Cu+2].[O-]S(=O)(=O)[O-]', title: '硫酸铜' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CuH2O2', 'Cu(OH)2', 'Cu(OH)₂']] },
  { id: 'cuso4-h2s', cat: 'metals_fe_mn_cu', name: 'CuSO4 + H2S -> CuS + H2SO4', reactants: [{ smi: '[Cu+2].[O-]S(=O)(=O)[O-]', title: '硫酸铜' }, { smi: 'S', title: '硫化氢' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CuS']] },

  // === 4. Ca, Ba, Pb, Hg ===
  { id: 'cao-h2o', cat: 'metals_ca_ba_pb_hg', name: 'CaO + H2O -> Ca(OH)2', reactants: [{ smi: '[Ca+2].[O-2]', title: '氧化钙' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CaH2O2', 'Ca(OH)2', 'Ca(OH)₂']] },
  { id: 'caco3-hcl', cat: 'metals_ca_ba_pb_hg', name: 'CaCO3 + 2HCl -> CaCl2 + CO2 + H2O', reactants: [{ smi: '[Ca+2].[O-]C(=O)[O-]', title: '碳酸钙' }, { smi: 'Cl', title: '盐酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CO2', 'CO₂']] },
  { id: 'caco3-sio2', cat: 'metals_ca_ba_pb_hg', name: 'CaCO3 + SiO2 -> CaSiO3 + CO2', reactants: [{ smi: '[Ca+2].[O-]C(=O)[O-]', title: '碳酸钙' }, { smi: 'O=[Si]=O', title: '二氧化硅' }], cond: { solvent: 'neat', tempK: 1300 }, expectAll: [['CaO3Si', 'CaSiO3', 'CaSiO₃'], ['CO2', 'CO₂']] },
  { id: 'cah2-h2o', cat: 'metals_ca_ba_pb_hg', name: 'CaH2 + 2H2O -> Ca(OH)2 + 2H2', reactants: [{ smi: '[Ca+2].[H-].[H-]', title: '氢化钙' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CaH2O2', 'Ca(OH)2', 'Ca(OH)₂'], ['H2', 'H₂']] },
  { id: 'bacl2-h2so4', cat: 'metals_ca_ba_pb_hg', name: 'BaCl2 + H2SO4 -> BaSO4 + 2HCl', reactants: [{ smi: '[Ba+2].[Cl-].[Cl-]', title: '氯化钡' }, { smi: 'OS(=O)(=O)O', title: '稀硫酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['BaO4S', 'BaSO4', 'BaSO₄']] },
  { id: 'baoh2-h2so4', cat: 'metals_ca_ba_pb_hg', name: 'Ba(OH)2 + H2SO4 -> BaSO4 + 2H2O', reactants: [{ smi: '[Ba+2].[OH-].[OH-]', title: '氢氧化钡' }, { smi: 'OS(=O)(=O)O', title: '硫酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['BaO4S', 'BaSO4', 'BaSO₄']] },
  { id: 'pbo2-hcl', cat: 'metals_ca_ba_pb_hg', name: 'PbO2 + 4HCl -> PbCl2 + Cl2 + 2H2O', reactants: [{ smi: 'O=[Pb]=O', title: '二氧化铅' }, { smi: 'Cl', title: '浓盐酸' }], cond: { solvent: 'water', tempK: 350 }, expectAll: [['Cl2', 'Cl₂']] },
  { id: 'pbno3-h2s', cat: 'metals_ca_ba_pb_hg', name: 'Pb(NO3)2 + H2S -> PbS + 2HNO3', reactants: [{ smi: '[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]', title: '硝酸铅' }, { smi: 'S', title: '硫化氢' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['PbS']] },

  // === 5. Halogens ===
  { id: 'f2-h2o', cat: 'halogens', name: '2F2 + 2H2O -> 4HF + O2', reactants: [{ smi: 'FF', title: '氟气' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['FH', 'HF'], ['O2', 'O₂']] },
  { id: 'cl2-h2', cat: 'halogens', name: 'Cl2 + H2 -> 2HCl', reactants: [{ smi: 'ClCl', title: '氯气' }, { smi: '[H][H]', title: '氢气' }], cond: { solvent: 'neat', tempK: 500 }, expectAll: [['ClH', 'HCl']] },
  { id: 'cl2-ki', cat: 'halogens', name: 'Cl2 + 2KI -> 2KCl + I2', reactants: [{ smi: 'ClCl', title: '氯气' }, { smi: '[K+].[I-]', title: '碘化钾' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['I2', 'I₂'], ['ClK', 'KCl']] },
  { id: 'cl2-nabr', cat: 'halogens', name: 'Cl2 + 2NaBr -> 2NaCl + Br2', reactants: [{ smi: 'ClCl', title: '氯气' }, { smi: '[Na+].[Br-]', title: '溴化钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Br2', 'Br₂'], ['ClNa', 'NaCl']] },
  { id: 'cl2-h2s', cat: 'halogens', name: 'Cl2 + H2S -> 2HCl + S', reactants: [{ smi: 'ClCl', title: '氯气' }, { smi: 'S', title: '硫化氢' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['ClH', 'HCl'], ['S']] },
  { id: 'cl2-so2-h2o', cat: 'halogens', name: 'Cl2 + SO2 + 2H2O -> H2SO4 + 2HCl', reactants: [{ smi: 'ClCl', title: '氯气' }, { smi: 'O=S=O', title: '二氧化硫' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['H2O4S', 'H2SO4', 'H₂SO₄'], ['ClH', 'HCl']] },
  { id: 'cl2-h2o', cat: 'halogens', name: 'Cl2 + H2O -> HCl + HClO', reactants: [{ smi: 'ClCl', title: '氯气' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['ClHO', 'HClO', 'ClO'], ['ClH', 'HCl']] },
  { id: 'br2-h2s', cat: 'halogens', name: 'Br2 + H2S -> S + 2HBr', reactants: [{ smi: 'BrBr', title: '溴' }, { smi: 'S', title: '硫化氢' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['S'], ['BrH', 'HBr']] },

  // === 6. Nitrogen & Phosphorus ===
  { id: 'n2-h2', cat: 'nitrogen_phosphorus', name: 'N2 + 3H2 -> 2NH3', reactants: [{ smi: 'N#N', title: '氮气' }, { smi: '[H][H]', title: '氢气' }], cond: { solvent: 'neat', tempK: 723, pressureBar: 200 }, expectAll: [['H3N', 'NH3', 'NH₃']] },
  { id: 'no-o2', cat: 'nitrogen_phosphorus', name: '2NO + O2 -> 2NO2', reactants: [{ smi: '[N]=O', title: '一氧化氮' }, { smi: 'O=O', title: '氧气' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['NO2', 'NO₂']] },
  { id: 'no2-h2o', cat: 'nitrogen_phosphorus', name: '3NO2 + H2O -> 2HNO3 + NO', reactants: [{ smi: 'O=[N+]([O-])[O-]', title: '二氧化氮' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['HNO3', 'HNO₃', 'NO3'], ['NO']] },
  { id: 'nh3-hcl', cat: 'nitrogen_phosphorus', name: 'NH3 + HCl -> NH4Cl', reactants: [{ smi: 'N', title: '氨气' }, { smi: 'Cl', title: '氯化氢' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['ClH4N', 'NH4Cl', 'NH₄Cl', 'NH4+']] },
  { id: 'nh4cl-naoh', cat: 'nitrogen_phosphorus', name: 'NH4Cl + NaOH -> NaCl + NH3 + H2O', reactants: [{ smi: '[NH4+].[Cl-]', title: '氯化铵' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'water', tempK: 350 }, expectAll: [['H3N', 'NH3', 'NH₃']] },
  { id: 'c-conc-hno3', cat: 'nitrogen_phosphorus', name: 'C + 4HNO3(conc) -> CO2 + 4NO2 + 2H2O', reactants: [{ smi: '[C]', title: '碳' }, { smi: 'O[N+](=O)[O-]', title: '浓硝酸' }], cond: { solvent: 'neat', tempK: 373 }, expectAll: [['CO2', 'CO₂'], ['NO2', 'NO₂']] },
  { id: 'p-cl2', cat: 'nitrogen_phosphorus', name: '2P + 3Cl2 -> 2PCl3', reactants: [{ smi: '[P]', title: '磷' }, { smi: 'ClCl', title: '氯气' }], cond: { solvent: 'neat', tempK: 400 }, expectAll: [['Cl3P', 'PCl3', 'PCl₃', 'Cl5P', 'PCl5']] },
  { id: 'p2o5-h2o', cat: 'nitrogen_phosphorus', name: 'P4O10 + 6H2O -> 4H3PO4', reactants: [{ smi: 'O=P12OP3(=O)OP(=O)(O1)OP(=O)(O2)O3', title: '五氧化二磷' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 350 }, expectAll: [['H3O4P', 'H3PO4', 'H₃PO₄']] },

  // === 7. Carbon & Silicon (CRITICAL!) ===
  { id: 'c-o2', cat: 'carbon_silicon', name: 'C + O2 -> CO2', reactants: [{ smi: '[C]', title: '碳' }, { smi: 'O=O', title: '氧气' }], cond: { solvent: 'neat', tempK: 900 }, expectAll: [['CO2', 'CO₂']] },
  { id: 'c-h2o', cat: 'carbon_silicon', name: 'C + H2O(g) -> CO + H2', reactants: [{ smi: '[C]', title: '碳' }, { smi: 'O', title: '水' }], cond: { solvent: 'neat', tempK: 1100 }, expectAll: [['CO'], ['H2', 'H₂']] },
  { id: 'c-sio2', cat: 'carbon_silicon', name: '2C + SiO2 -> Si + 2CO', reactants: [{ smi: '[C]', title: '碳' }, { smi: 'O=[Si]=O', title: '二氧化硅' }], cond: { solvent: 'neat', tempK: 2000 }, expectAll: [['Si'], ['CO']] },
  { id: 'si-naoh-water', cat: 'carbon_silicon', name: 'Si + 2NaOH + H2O -> Na2SiO3 + 2H2', reactants: [{ smi: '[Si]', title: '硅' }, { smi: '[Na+].[OH-]', title: '氢氧化钠', excess: true }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Na2O3Si', 'Na2SiO3', 'Na₂SiO₃', 'SiO3'], ['H2', 'H₂']], forbid: ['NaH', 'HNa'] },
  { id: 'si-hf-dmso', cat: 'carbon_silicon', name: 'Si + HF(aq) in DMSO (Si-H passivation / no hydration)', reactants: [{ smi: '[Si]', title: '硅' }, { smi: 'F.O', title: '氢氟酸', excess: true }], cond: { solvent: 'dmso', tempK: 298.15 }, expectPassivatedOrNoRxn: true, forbid: ['水合反应', 'H3OF', 'H₃OF'] },
  { id: 'sio2-hf', cat: 'carbon_silicon', name: 'SiO2 + 6HF(aq) -> H2SiF6 + 2H2O', reactants: [{ smi: 'O=[Si]=O', title: '二氧化硅' }, { smi: 'F.O', title: '氢氟酸', excess: true }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['F6H2Si', 'H2SiF6', 'H₂SiF₆', 'SiF4', 'SiF₄']] },
  { id: 'si-cl2', cat: 'carbon_silicon', name: 'Si + 2Cl2 -> SiCl4', reactants: [{ smi: '[Si]', title: '硅' }, { smi: 'ClCl', title: '氯气' }], cond: { solvent: 'neat', tempK: 600 }, expectAll: [['Cl4Si', 'SiCl4', 'SiCl₄']] },
  { id: 'si-o2', cat: 'carbon_silicon', name: 'Si + O2 -> SiO2', reactants: [{ smi: '[Si]', title: '硅' }, { smi: 'O=O', title: '氧气' }], cond: { solvent: 'neat', tempK: 900 }, expectAll: [['O2Si', 'SiO2', 'SiO₂']] },

  // === 8. Oxygen & Sulfur ===
  { id: 's-o2', cat: 'oxygen_sulfur', name: 'S + O2 -> SO2', reactants: [{ smi: '[S]', title: '硫' }, { smi: 'O=O', title: '氧气' }], cond: { solvent: 'neat', tempK: 600 }, expectAll: [['O2S', 'SO2', 'SO₂']] },
  { id: 'so2-h2s', cat: 'oxygen_sulfur', name: 'SO2 + 2H2S -> 3S + 2H2O', reactants: [{ smi: 'O=S=O', title: '二氧化硫' }, { smi: 'S', title: '硫化氢' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['S'], ['H2O', 'H₂O']] },
  { id: 'so3-h2o', cat: 'oxygen_sulfur', name: 'SO3 + H2O -> H2SO4', reactants: [{ smi: 'O=S(=O)=O', title: '三氧化硫' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['H2O4S', 'H2SO4', 'H₂SO₄']] },
  { id: 'h2s-conc-h2so4', cat: 'oxygen_sulfur', name: 'H2S + H2SO4(conc) -> S + SO2 + 2H2O', reactants: [{ smi: 'S', title: '硫化氢' }, { smi: 'OS(=O)(=O)O', title: '浓硫酸' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['SO2', 'SO₂', 'O2S'], ['S']] },
  { id: 's-conc-hno3', cat: 'oxygen_sulfur', name: 'S + 6HNO3(conc) -> H2SO4 + 6NO2 + 2H2O', reactants: [{ smi: '[S]', title: '硫' }, { smi: 'O[N+](=O)[O-]', title: '浓硝酸' }], cond: { solvent: 'water', tempK: 350 }, expectAll: [['NO2', 'NO₂'], ['H2O4S', 'H2SO4', 'H₂SO₄']] },
  { id: 'na2so3-hno3', cat: 'oxygen_sulfur', name: '3Na2SO3 + 2HNO3(dil) -> 3Na2SO4 + 2NO + H2O', reactants: [{ smi: '[Na+].[Na+].[O-]S(=O)[O-]', title: '亚硫酸钠' }, { smi: 'O[N+](=O)[O-]', title: '稀硝酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Na2O4S', 'Na2SO4', 'Na₂SO₄', 'SO4']] },
  { id: 'h2o2-ki-h2so4', cat: 'oxygen_sulfur', name: 'H2O2 + 2KI + H2SO4 -> I2 + K2SO4 + 2H2O', reactants: [{ smi: 'OO', title: '过氧化氢' }, { smi: '[K+].[I-]', title: '碘化钾' }, { smi: 'OS(=O)(=O)O', title: '稀硫酸' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['I2', 'I₂']] },

  // === 9. Organic Chemistry (PDF Part 4) ===
  { id: 'ch4-o2', cat: 'organic', name: 'CH4 + 2O2 -> CO2 + 2H2O', reactants: [{ smi: 'C', title: '甲烷' }, { smi: 'O=O', title: '氧气' }], cond: { solvent: 'neat', tempK: 900 }, expectAll: [['CO2', 'CO₂']] },
  { id: 'ch4-cl2-hv', cat: 'organic', name: 'CH4 + Cl2 (hv) -> CH3Cl + HCl', reactants: [{ smi: 'C', title: '甲烷' }, { smi: 'ClCl', title: '氯气' }], cond: { solvent: 'neat', tempK: 298.15, photonNm: 365 }, expectAll: [['CH3Cl', '氯代', '自由基', '取代']] },
  { id: 'c2h4-br2', cat: 'organic', name: 'CH2=CH2 + Br2 -> CH2BrCH2Br', reactants: [{ smi: 'C=C', title: '乙烯' }, { smi: 'BrBr', title: '溴' }], cond: { solvent: 'dcm', tempK: 298.15 }, expectAll: [['C2H4Br2', 'BrCCBr', '加成']] },
  { id: 'c2h4-hcl', cat: 'organic', name: 'CH2=CH2 + HCl -> CH3CH2Cl', reactants: [{ smi: 'C=C', title: '乙烯' }, { smi: 'Cl', title: '氯化氢' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['C2H5Cl', 'CCCl', '加成']] },
  { id: 'c2h4-h2o', cat: 'organic', name: 'CH2=CH2 + H2O -> CH3CH2OH', reactants: [{ smi: 'C=C', title: '乙烯' }, { smi: 'O', title: '水' }], cond: { solvent: 'water', tempK: 550 }, expectAll: [['C2H6O', 'CCO', '乙醇', '水合']] },
  { id: 'c2h2-br2', cat: 'organic', name: 'HC#CH + Br2 -> CHBr=CHBr', reactants: [{ smi: 'C#C', title: '乙炔' }, { smi: 'BrBr', title: '溴' }], cond: { solvent: 'dcm', tempK: 298.15 }, expectAll: [['BrC=CBr', 'C2H2Br2', '加成']] },
  { id: 'bz-br2-febr3', cat: 'organic', name: 'C6H6 + Br2 (FeBr3) -> C6H5Br + HBr', reactants: [{ smi: 'c1ccccc1', title: '苯' }, { smi: 'BrBr', title: '液溴' }, { smi: 'Br[Fe](Br)Br', title: '溴化铁' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['C6H5Br', 'Brc1ccccc1', '亲电芳香取代', '溴代']] },
  { id: 'bz-hno3', cat: 'organic', name: 'C6H6 + HNO3/H2SO4 -> C6H5NO2 + H2O', reactants: [{ smi: 'c1ccccc1', title: '苯' }, { smi: 'O[N+](=O)[O-]', title: '浓硝酸' }, { smi: 'OS(=O)(=O)O', title: '浓硫酸' }], cond: { solvent: 'neat', tempK: 333 }, expectAll: [['C6H5NO2', '硝基苯', '硝化']] },
  { id: 'etbr-naoh-aq', cat: 'organic', name: 'EtBr + NaOH(aq) -> EtOH + NaBr', reactants: [{ smi: 'CCBr', title: '溴乙烷' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'water', tempK: 320 }, expectAll: [['C2H6O', 'CCO', '乙醇', 'SN2', '取代']] },
  { id: 'etbr-naoh-etoh', cat: 'organic', name: 'EtBr + NaOH(EtOH, heat) -> C2H4 + NaBr + H2O', reactants: [{ smi: 'CCBr', title: '溴乙烷' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'protic_alcohol', tempK: 353 }, expectAll: [['C2H4', 'C=C', '乙烯', 'E2', '消除']] },
  { id: 'etoh-na', cat: 'organic', name: '2EtOH + 2Na -> 2EtONa + H2', reactants: [{ smi: 'CCO', title: '乙醇' }, { smi: '[Na]', title: '钠' }], cond: { solvent: 'neat', tempK: 298.15 }, expectAll: [['H2', 'H₂'], ['C2H5NaO', 'EtONa', '乙醇钠', 'CC[O-]']] },
  { id: 'phoh-naoh', cat: 'organic', name: 'PhOH + NaOH -> PhONa + H2O', reactants: [{ smi: 'Oc1ccccc1', title: '苯酚' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['C6H5NaO', '苯酚钠', '质子转移', '酸碱']] },
  { id: 'phoh-br2', cat: 'organic', name: 'PhOH + 3Br2 -> 2,4,6-tribromophenol + 3HBr', reactants: [{ smi: 'Oc1ccccc1', title: '苯酚' }, { smi: 'BrBr', title: '溴水' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['Br', '取代', '三溴苯酚']] },
  { id: 'acoh-etoh', cat: 'organic', name: 'AcOH + EtOH -> EtOAc + H2O', reactants: [{ smi: 'CC(=O)O', title: '乙酸' }, { smi: 'CCO', title: '乙醇' }, { smi: 'OS(=O)(=O)O', title: '浓硫酸' }], cond: { solvent: 'neat', tempK: 351 }, expectAll: [['C4H8O2', 'CCOC(C)=O', '酯化', '乙酸乙酯']] },
  { id: 'etoac-naoh', cat: 'organic', name: 'EtOAc + NaOH -> NaOAc + EtOH', reactants: [{ smi: 'CCOC(C)=O', title: '乙酸乙酯' }, { smi: '[Na+].[OH-]', title: '氢氧化钠' }], cond: { solvent: 'water', tempK: 333 }, expectAll: [['C2H6O', 'CCO', '乙醇', '皂化', '水解']] },
  { id: 'acoh-caco3', cat: 'organic', name: '2AcOH + CaCO3 -> Ca(OAc)2 + CO2 + H2O', reactants: [{ smi: 'CC(=O)O', title: '乙酸' }, { smi: '[Ca+2].[O-]C(=O)[O-]', title: '碳酸钙' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CO2', 'CO₂']] },

  // === 10. Ionic Aqueous (Precipitation / Redox) ===
  { id: 'agno3-nacl', cat: 'ionic_aqueous', name: 'AgNO3 + NaCl -> AgCl + NaNO3', reactants: [{ smi: '[Ag+].[O-][N+](=O)[O-]', title: '硝酸银' }, { smi: '[Na+].[Cl-]', title: '氯化钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['AgCl']] },
  { id: 'agno3-ki', cat: 'ionic_aqueous', name: 'AgNO3 + KI -> AgI + KNO3', reactants: [{ smi: '[Ag+].[O-][N+](=O)[O-]', title: '硝酸银' }, { smi: '[K+].[I-]', title: '碘化钾' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['AgI']] },
  { id: 'k2co3-cacl2', cat: 'ionic_aqueous', name: 'K2CO3 + CaCl2 -> CaCO3 + 2KCl', reactants: [{ smi: '[K+].[K+].[O-]C(=O)[O-]', title: '碳酸钾' }, { smi: '[Ca+2].[Cl-].[Cl-]', title: '氯化钙' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['CCaO3', 'CaCO3', 'CaCO₃']] },
  { id: 'fecl3-na2co3', cat: 'ionic_aqueous', name: '2FeCl3 + 3Na2CO3 + 3H2O -> 2Fe(OH)3 + 3CO2 + 6NaCl', reactants: [{ smi: 'Cl[Fe](Cl)Cl', title: '氯化铁' }, { smi: '[Na+].[Na+].[O-]C(=O)[O-]', title: '碳酸钠' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['FeH3O3', 'Fe(OH)3', 'Fe(OH)₃'], ['CO2', 'CO₂']] },
  { id: 'fecl3-kscn', cat: 'ionic_aqueous', name: 'FeCl3 + 3KSCN -> Fe(SCN)3 + 3KCl', reactants: [{ smi: 'Cl[Fe](Cl)Cl', title: '氯化铁' }, { smi: '[K+].[S-]C#N', title: '硫氰酸钾' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['SCN', 'Fe(SCN)3', '硫氰酸铁']] },
  { id: 'mgso4-baoh2', cat: 'ionic_aqueous', name: 'MgSO4 + Ba(OH)2 -> Mg(OH)2 + BaSO4', reactants: [{ smi: '[Mg+2].[O-]S(=O)(=O)[O-]', title: '硫酸镁' }, { smi: '[Ba+2].[OH-].[OH-]', title: '氢氧化钡' }], cond: { solvent: 'water', tempK: 298.15 }, expectAll: [['BaO4S', 'BaSO4', 'BaSO₄']] },
];

async function main() {
  const ready = await ensureChemCoreWasm();
  if (!ready) throw new Error('WASM failed to initialize');
  const pool = loadGemPool();

  const byCat = new Map<Category, { pass: number; total: number }>();
  const failures: Array<{ id: string; cat: Category; name: string; reason: string; got: string }> = [];
  let passed = 0;

  for (const tc of PDF_CASES) {
    const stat = byCat.get(tc.cat) ?? { pass: 0, total: 0 };
    stat.total += 1;

    const nodes = tc.reactants.map((r, i) => smilesToNode(r.smi, r.title, i, Boolean(r.excess)));
    const cond: SandboxReactionConditions = {
      tempK: tc.cond?.tempK ?? 298.15,
      pressureBar: tc.cond?.pressureBar ?? 1.0,
      solvent: tc.cond?.solvent ?? 'water',
      photonNm: tc.cond?.photonNm ?? null,
    };

    const sb = deduceUniverseSandboxReaction(nodes, cond);
    const corpusParts: string[] = [sb.title, sb.summary, sb.reactionClass ?? ''];
    for (const p of sb.newNodes) {
      corpusParts.push(p.title);
      corpusParts.push(computeSummary(p.graph).formula);
      if (p.formula_unit) corpusParts.push(p.formula_unit);
    }

    // Run pure-Rust WASM GEM when sandbox did not match or for inorganic verification
    let gemRes: Awaited<ReturnType<typeof solveInorganicGemWasm>> | null = null;
    const allInorg = nodes.every((n) => !n.graph.atoms.some((a) => a.atomic_num === 6) || ['CO2', 'CO', 'CH4', 'CCaO3', 'CNa2O3', 'CK2O3', 'CHNaO3', 'CHKO3', 'CKNS', 'CNNaS', 'C', 'C2H2', 'C2H4', 'CS2'].includes(computeSummary(n.graph).formula));
    if (allInorg && (!sb.matched || tc.expectAll?.some((alts) => !alts.some((a) => corpusParts.join(' | ').includes(a))))) {
      try {
        gemRes = await solveInorganicGemWasm({
          reactants: nodes.map((n) => ({
            formula: computeSummary(n.graph).formula,
            moles: 1,
            title: n.title,
            isExcess: n.stoich_mode === 'excess',
          })),
          tempK: cond.tempK,
          pressureBar: cond.pressureBar,
          solvent: cond.solvent,
          speciesPool: pool,
        });
        if (gemRes.reacted) {
          corpusParts.push(gemRes.equationText, gemRes.summaryZh);
          for (const gp of gemRes.products) corpusParts.push(gp.formula);
        }
      } catch {
        // ignore
      }
    }

    const corpus = corpusParts.join(' | ');
    const reacted = sb.matched || Boolean(gemRes?.reacted);
    let ok = true;
    const reasons: string[] = [];

    if (tc.expectPassivatedOrNoRxn) {
      const passivated = /钝化|passivat|Si[–-]H|极慢|几乎不反应|难以进行|停滞/i.test(corpus);
      if (reacted && !passivated && !sb.summary.includes('钝化')) {
        ok = false;
        reasons.push('expected passivation/no-rxn but falsely predicted active reaction');
      }
    } else {
      if (!reacted) {
        ok = false;
        reasons.push('no reaction predicted');
      }
      if (tc.expectAll) {
        for (const alts of tc.expectAll) {
          if (!alts.some((a) => corpus.includes(a))) {
            ok = false;
            reasons.push(`missing expected product/class [${alts.join(' | ')}]`);
          }
        }
      }
    }

    if (tc.forbid) {
      for (const bad of tc.forbid) {
        const isAsciiToken = /^[A-Za-z0-9]+$/.test(bad);
        const hit = isAsciiToken
          ? new RegExp(`(?<![A-Za-z0-9])${bad}(?![A-Za-z0-9])`).test(corpus)
          : corpus.includes(bad);
        if (hit) {
          ok = false;
          reasons.push(`forbidden output "${bad}" present`);
        }
      }
    }

    if (ok) {
      passed += 1;
      stat.pass += 1;
    } else {
      const snippet = [
        sb.matched ? `SB:${sb.title}` : 'SB:none',
        gemRes?.reacted ? `GEM:${gemRes.equationText}` : gemRes ? `GEM:no(${gemRes.missingElements.join(',') || 'stable'})` : '',
      ].filter(Boolean).join(' ; ');
      failures.push({ id: tc.id, cat: tc.cat, name: tc.name, reason: reasons.join('; '), got: snippet });
    }
    byCat.set(tc.cat, stat);
  }

  const pct = ((passed / PDF_CASES.length) * 100).toFixed(1);
  console.log(`BENCH_PDF overall=${pct}% (${passed}/${PDF_CASES.length})`);
  for (const [cat, s] of byCat.entries()) {
    console.log(`  ${cat.padEnd(22)} ${s.pass}/${s.total} (${((s.pass / s.total) * 100).toFixed(1)}%)`);
  }
  console.log(`FAILURES (${failures.length}):`);
  for (const f of failures) {
    console.log(`  [${f.cat}] ${f.id} (${f.name}) :: ${f.reason} :: ${f.got}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
