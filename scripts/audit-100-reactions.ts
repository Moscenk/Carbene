/**
 * Carbene v0.9.4 — 100-Reaction Automated Chemistry & UI-Contract Audit
 * 运行：npx tsx scripts/audit-100-reactions.ts
 */
import * as OCL from 'openchemlib';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import {
  deduceUniverseSandboxReaction,
  type SandboxReactionConditions,
} from '../src/kernel/universalReactionSandbox';
import { CANONICAL_REACTION_NAMES } from '../src/kernel/reactionNameRegistry';
import { resolvePhysicalState } from '../src/kernel/physicalStateEngine';
import { evaluateContinuousEquilibrium } from '../src/kernel/phaseDiagramEngine';
import type { CanvasNode, ChemGraph } from '../src/kernel/types';

const CANONICAL_SET = new Set<string>(CANONICAL_REACTION_NAMES);

function isValidStepLabel(label: string): boolean {
  const s = label.trim();
  if (!s) return false;
  if (/->|→|\d\.\d|热力学平衡推演|原位生成/.test(s)) return false;
  const stripped = s.replace(/^步骤\s*\d+\s*[：:]\s*/, '').trim();
  return CANONICAL_SET.has(stripped);
}

function smilesToGraph(smiles: string, id: string): ChemGraph {
  const mol = OCL.Molecule.fromSmiles(smiles);
  mol.inventCoordinates();
  const atoms = [];
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    atoms.push({
      id: i + 1,
      atomic_num: mol.getAtomicNo(i),
      formal_charge: mol.getAtomCharge(i),
      lone_pairs: 0,
      radical_electrons: mol.getAtomRadical(i) ? 1 : 0,
      implicit_h: mol.getImplicitHydrogens(i),
      pos_2d: [mol.getAtomX(i) * 40, mol.getAtomY(i) * 40] as [number, number],
      pos_3d: null,
    });
  }
  const bonds = [];
  for (let i = 0; i < mol.getAllBonds(); i++) {
    const bt = mol.getBondType(i);
    const order = bt === 2 ? 2 : bt === 4 ? 3 : 1;
    bonds.push({
      id: i + 1,
      from: mol.getBondAtom(0, i) + 1,
      to: mol.getBondAtom(1, i) + 1,
      order: order as 1 | 2 | 3,
      stereo: 'None' as const,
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
  return analyzeGraphLocal(raw, false).graph;
}

function mkNode(id: string, title: string, smiles: string): CanvasNode {
  return {
    id,
    title,
    x: 0,
    y: 0,
    graph: smilesToGraph(smiles, id),
    notes: '',
  };
}

function countAtoms(graphs: ChemGraph[], coeffs: number[]): Map<number, number> {
  const m = new Map<number, number>();
  graphs.forEach((g, idx) => {
    const c = coeffs[idx] ?? 1;
    for (const a of g.atoms) {
      m.set(a.atomic_num, (m.get(a.atomic_num) ?? 0) + c);
      if ((a.implicit_h ?? 0) > 0) {
        m.set(1, (m.get(1) ?? 0) + (a.implicit_h ?? 0) * c);
      }
    }
  });
  return m;
}

interface TestCase {
  name: string;
  reactants: Array<[string, string]>; // [title, smiles]
  cond?: Partial<SandboxReactionConditions>;
}

const DEFAULT_COND: SandboxReactionConditions = {
  tempK: 298.15,
  pressureAtm: 1.0,
  solvent: 'water',
  atmosphere: 'air',
  irradiation: 'none',
};

const CASES: TestCase[] = [
  // 1-15: 烯烃/共轭二烯亲电加成与卤化
  { name: '1,3-丁二烯 + HBr (甲苯 298K 1,2-动力学)', reactants: [['1,3-丁二烯', 'C=CC=C'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar', tempK: 298.15 } },
  { name: '1,3-丁二烯 + HBr (甲苯 350K 1,4-热力学)', reactants: [['1,3-丁二烯', 'C=CC=C'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar', tempK: 350 } },
  { name: '1,3-丁二烯 + HCl (298K)', reactants: [['1,3-丁二烯', 'C=CC=C'], ['氯化氢', 'Cl']], cond: { solvent: 'nonpolar' } },
  { name: '1,3-丁二烯 + HCl (360K)', reactants: [['1,3-丁二烯', 'C=CC=C'], ['氯化氢', 'Cl']], cond: { solvent: 'nonpolar', tempK: 360 } },
  { name: '异丁烯 + HBr (甲苯 298K)', reactants: [['异丁烯', 'CC(=C)C'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar' } },
  { name: '异丁烯 + HCl', reactants: [['异丁烯', 'CC(=C)C'], ['氯化氢', 'Cl']], cond: { solvent: 'nonpolar' } },
  { name: '异丁烯 + HI', reactants: [['异丁烯', 'CC(=C)C'], ['碘化氢', 'I']], cond: { solvent: 'nonpolar' } },
  { name: '丙烯 + HBr', reactants: [['丙烯', 'CC=C'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar' } },
  { name: '丙烯 + HCl', reactants: [['丙烯', 'CC=C'], ['氯化氢', 'Cl']], cond: { solvent: 'nonpolar' } },
  { name: '乙烯 + HBr', reactants: [['乙烯', 'C=C'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar' } },
  { name: '1-丁烯 + HBr', reactants: [['1-丁烯', 'CCC=C'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar' } },
  { name: '苯乙烯 + HBr', reactants: [['苯乙烯', 'C=Cc1ccccc1'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar' } },
  { name: '异戊二烯 + HBr (298K)', reactants: [['异戊二烯', 'CC(=C)C=C'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar' } },
  { name: '异戊二烯 + HBr (340K)', reactants: [['异戊二烯', 'CC(=C)C=C'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar', tempK: 340 } },
  { name: '环己烯 + Br2', reactants: [['环己烯', 'C1=CCCCC1'], ['溴', 'BrBr']], cond: { solvent: 'nonpolar' } },
  // 16-30: 芳香亲电取代与催化
  { name: '苯 + Br2 + Fe (原位催化)', reactants: [['苯', 'c1ccccc1'], ['溴', 'BrBr'], ['铁', '[Fe]']], cond: { solvent: 'neat' } },
  { name: '苯 + Br2 + FeBr3', reactants: [['苯', 'c1ccccc1'], ['溴', 'BrBr'], ['三溴化铁', 'Br[Fe](Br)Br']], cond: { solvent: 'neat' } },
  { name: '苯 + Cl2 + FeCl3', reactants: [['苯', 'c1ccccc1'], ['氯气', 'ClCl'], ['三氯化铁', 'Cl[Fe](Cl)Cl']], cond: { solvent: 'neat' } },
  { name: '苯 + HNO3 + H2SO4', reactants: [['苯', 'c1ccccc1'], ['硝酸', 'O=[N+]([O-])O'], ['硫酸', 'OS(=O)(=O)O']], cond: { solvent: 'neat', tempK: 333 } },
  { name: '甲苯 + HNO3 + H2SO4', reactants: [['甲苯', 'Cc1ccccc1'], ['硝酸', 'O=[N+]([O-])O'], ['硫酸', 'OS(=O)(=O)O']], cond: { solvent: 'neat', tempK: 320 } },
  { name: '甲苯 + Br2 + FeBr3', reactants: [['甲苯', 'Cc1ccccc1'], ['溴', 'BrBr'], ['三溴化铁', 'Br[Fe](Br)Br']], cond: { solvent: 'neat' } },
  { name: '苯 + 乙酰氯 + AlCl3', reactants: [['苯', 'c1ccccc1'], ['乙酰氯', 'CC(=O)Cl'], ['三氯化铝', 'Cl[Al](Cl)Cl']], cond: { solvent: 'nonpolar' } },
  { name: '苯酚 + Br2', reactants: [['苯酚', 'Oc1ccccc1'], ['溴', 'BrBr']], cond: { solvent: 'water' } },
  { name: '苯胺 + 乙酰氯', reactants: [['苯胺', 'Nc1ccccc1'], ['乙酰氯', 'CC(=O)Cl']], cond: { solvent: 'nonpolar' } },
  { name: '氯苯 + HNO3 + H2SO4', reactants: [['氯苯', 'Clc1ccccc1'], ['硝酸', 'O=[N+]([O-])O'], ['硫酸', 'OS(=O)(=O)O']], cond: { solvent: 'neat', tempK: 340 } },
  { name: '乙烯 + Br2', reactants: [['乙烯', 'C=C'], ['溴', 'BrBr']], cond: { solvent: 'nonpolar' } },
  { name: '丙烯 + Br2', reactants: [['丙烯', 'CC=C'], ['溴', 'BrBr']], cond: { solvent: 'nonpolar' } },
  { name: '乙烯 + Cl2', reactants: [['乙烯', 'C=C'], ['氯气', 'ClCl']], cond: { solvent: 'nonpolar' } },
  { name: '环戊烯 + Br2', reactants: [['环戊烯', 'C1=CCCC1'], ['溴', 'BrBr']], cond: { solvent: 'nonpolar' } },
  { name: '1,3-丁二烯 + 顺丁烯二酸酐', reactants: [['1,3-丁二烯', 'C=CC=C'], ['顺丁烯二酸酐', 'O=C1OC(=O)C=C1']], cond: { solvent: 'nonpolar', tempK: 350 } },
  // 31-50: 亲核取代、消除、酯化、还原
  { name: '1-溴丁烷 + NaOH (水相 SN2)', reactants: [['1-溴丁烷', 'CCCCBr'], ['氢氧化钠', '[Na+].[OH-]']], cond: { solvent: 'water' } },
  { name: '1-溴丁烷 + KOH (醇相 E2)', reactants: [['1-溴丁烷', 'CCCCBr'], ['氢氧化钾', '[K+].[OH-]']], cond: { solvent: 'protic_alcohol', tempK: 355 } },
  { name: '溴乙烷 + NaOH (水相)', reactants: [['溴乙烷', 'CCBr'], ['氢氧化钠', '[Na+].[OH-]']], cond: { solvent: 'water' } },
  { name: '氯乙烷 + KOH (水相)', reactants: [['氯乙烷', 'CCCl'], ['氢氧化钾', '[K+].[OH-]']], cond: { solvent: 'water' } },
  { name: '碘甲烷 + NaOH', reactants: [['碘甲烷', 'CI'], ['氢氧化钠', '[Na+].[OH-]']], cond: { solvent: 'water' } },
  { name: '1-溴丙烷 + NaOH', reactants: [['1-溴丙烷', 'CCCBr'], ['氢氧化钠', '[Na+].[OH-]']], cond: { solvent: 'water' } },
  { name: '溴乙烷 + NH3', reactants: [['溴乙烷', 'CCBr'], ['氨', 'N']], cond: { solvent: 'polar_aprotic' } },
  { name: '1-溴丁烷 + NH3', reactants: [['1-溴丁烷', 'CCCCBr'], ['氨', 'N']], cond: { solvent: 'polar_aprotic' } },
  { name: '乙醇 + H2SO4 (443K 脱水)', reactants: [['乙醇', 'CCO'], ['硫酸', 'OS(=O)(=O)O']], cond: { solvent: 'neat', tempK: 443 } },
  { name: '1-丙醇 + H2SO4 (440K)', reactants: [['1-丙醇', 'CCCO'], ['硫酸', 'OS(=O)(=O)O']], cond: { solvent: 'neat', tempK: 440 } },
  { name: '丙酮 + NaBH4', reactants: [['丙酮', 'CC(=O)C'], ['硼氢化钠', '[Na+].[BH4-]']], cond: { solvent: 'protic_alcohol' } },
  { name: '乙醛 + NaBH4', reactants: [['乙醛', 'CC=O'], ['硼氢化钠', '[Na+].[BH4-]']], cond: { solvent: 'protic_alcohol' } },
  { name: '苯甲醛 + NaBH4', reactants: [['苯甲醛', 'O=Cc1ccccc1'], ['硼氢化钠', '[Na+].[BH4-]']], cond: { solvent: 'protic_alcohol' } },
  { name: '环己酮 + NaBH4', reactants: [['环己酮', 'O=C1CCCCC1'], ['硼氢化钠', '[Na+].[BH4-]']], cond: { solvent: 'protic_alcohol' } },
  { name: '丁酮 + NaBH4', reactants: [['丁酮', 'CCC(=O)C'], ['硼氢化钠', '[Na+].[BH4-]']], cond: { solvent: 'protic_alcohol' } },
  { name: '乙酸 + 乙醇', reactants: [['乙酸', 'CC(=O)O'], ['乙醇', 'CCO']], cond: { solvent: 'neat', tempK: 350 } },
  { name: '乙酸 + 甲醇', reactants: [['乙酸', 'CC(=O)O'], ['甲醇', 'CO']], cond: { solvent: 'neat', tempK: 340 } },
  { name: '苯甲酸 + 甲醇', reactants: [['苯甲酸', 'O=C(O)c1ccccc1'], ['甲醇', 'CO']], cond: { solvent: 'neat', tempK: 345 } },
  { name: '乙酰氯 + 乙醇', reactants: [['乙酰氯', 'CC(=O)Cl'], ['乙醇', 'CCO']], cond: { solvent: 'nonpolar' } },
  { name: '乙酰氯 + 水', reactants: [['乙酰氯', 'CC(=O)Cl'], ['水', 'O']], cond: { solvent: 'water' } },
  // 51-75: 无机酸碱、沉淀、Fenton、氧化还原
  { name: 'FeSO4 + H2O2 (水相 Fenton)', reactants: [['硫酸亚铁', '[Fe+2].[O-]S(=O)(=O)[O-]'], ['过氧化氢', 'OO']], cond: { solvent: 'water' } },
  { name: 'FeSO4 + H2O2 + H2SO4 (酸性 Fenton)', reactants: [['硫酸亚铁', '[Fe+2].[O-]S(=O)(=O)[O-]'], ['过氧化氢', 'OO'], ['硫酸', 'OS(=O)(=O)O']], cond: { solvent: 'water' } },
  { name: 'KMnO4 + H2O2 + H2SO4', reactants: [['高锰酸钾', '[K+].[O-][Mn](=O)(=O)=O'], ['过氧化氢', 'OO'], ['硫酸', 'OS(=O)(=O)O']], cond: { solvent: 'water' } },
  { name: 'Cl2 + SO2 + H2O', reactants: [['氯气', 'ClCl'], ['二氧化硫', 'O=S=O'], ['水', 'O']], cond: { solvent: 'water' } },
  { name: 'Al + NaOH + H2O', reactants: [['铝', '[Al]'], ['氢氧化钠', '[Na+].[OH-]'], ['水', 'O']], cond: { solvent: 'water' } },
  { name: 'Al + KOH + H2O', reactants: [['铝', '[Al]'], ['氢氧化钾', '[K+].[OH-]'], ['水', 'O']], cond: { solvent: 'water' } },
  { name: 'NaOH + HCl', reactants: [['氢氧化钠', '[Na+].[OH-]'], ['氯化氢', 'Cl']], cond: { solvent: 'water' } },
  { name: 'KOH + HCl', reactants: [['氢氧化钾', '[K+].[OH-]'], ['氯化氢', 'Cl']], cond: { solvent: 'water' } },
  { name: 'NaOH + H2SO4', reactants: [['氢氧化钠', '[Na+].[OH-]'], ['硫酸', 'OS(=O)(=O)O']], cond: { solvent: 'water' } },
  { name: 'NaOH + HNO3', reactants: [['氢氧化钠', '[Na+].[OH-]'], ['硝酸', 'O=[N+]([O-])O']], cond: { solvent: 'water' } },
  { name: 'NH3 + HCl', reactants: [['氨', 'N'], ['氯化氢', 'Cl']], cond: { solvent: 'water' } },
  { name: 'NH3 + HBr', reactants: [['氨', 'N'], ['溴化氢', 'Br']], cond: { solvent: 'water' } },
  { name: 'NaOH + 乙酸', reactants: [['氢氧化钠', '[Na+].[OH-]'], ['乙酸', 'CC(=O)O']], cond: { solvent: 'water' } },
  { name: 'KOH + 苯甲酸', reactants: [['氢氧化钾', '[K+].[OH-]'], ['苯甲酸', 'O=C(O)c1ccccc1']], cond: { solvent: 'water' } },
  { name: 'AgNO3 + NaCl', reactants: [['硝酸银', '[Ag+].[O-][N+](=O)[O-]'], ['氯化钠', '[Na+].[Cl-]']], cond: { solvent: 'water' } },
  { name: 'AgNO3 + KBr', reactants: [['硝酸银', '[Ag+].[O-][N+](=O)[O-]'], ['溴化钾', '[K+].[Br-]']], cond: { solvent: 'water' } },
  { name: 'AgNO3 + KI', reactants: [['硝酸银', '[Ag+].[O-][N+](=O)[O-]'], ['碘化钾', '[K+].[I-]']], cond: { solvent: 'water' } },
  { name: 'BaCl2 + Na2SO4', reactants: [['氯化钡', '[Ba+2].[Cl-].[Cl-]'], ['硫酸钠', '[Na+].[Na+].[O-]S(=O)(=O)[O-]']], cond: { solvent: 'water' } },
  { name: 'Zn + HCl', reactants: [['锌', '[Zn]'], ['氯化氢', 'Cl']], cond: { solvent: 'water' } },
  { name: 'Zn + H2SO4', reactants: [['锌', '[Zn]'], ['硫酸', 'OS(=O)(=O)O']], cond: { solvent: 'water' } },
  { name: 'Mg + HCl', reactants: [['镁', '[Mg]'], ['氯化氢', 'Cl']], cond: { solvent: 'water' } },
  { name: 'Fe + HCl', reactants: [['铁', '[Fe]'], ['氯化氢', 'Cl']], cond: { solvent: 'water' } },
  { name: 'Fe + CuSO4', reactants: [['铁', '[Fe]'], ['硫酸铜', '[Cu+2].[O-]S(=O)(=O)[O-]']], cond: { solvent: 'water' } },
  { name: 'Zn + CuSO4', reactants: [['锌', '[Zn]'], ['硫酸铜', '[Cu+2].[O-]S(=O)(=O)[O-]']], cond: { solvent: 'water' } },
  { name: 'Na + H2O', reactants: [['钠', '[Na]'], ['水', 'O']], cond: { solvent: 'water' } },
  // 76-100: 分解、催化加氢、炔烃加成、燃烧、卤素置换与多组分体系
  { name: 'K + H2O', reactants: [['钾', '[K]'], ['水', 'O']], cond: { solvent: 'water' } },
  { name: 'H2O2 + MnO2', reactants: [['过氧化氢', 'OO'], ['二氧化锰', 'O=[Mn]=O']], cond: { solvent: 'water' } },
  { name: 'H2O2 高温分解 (430K)', reactants: [['过氧化氢', 'OO']], cond: { solvent: 'neat', tempK: 430 } },
  { name: 'Cl2 + H2O2', reactants: [['氯气', 'ClCl'], ['过氧化氢', 'OO']], cond: { solvent: 'water' } },
  { name: 'Br2 + H2O2', reactants: [['溴', 'BrBr'], ['过氧化氢', 'OO']], cond: { solvent: 'water' } },
  { name: 'Cl2 + KBr', reactants: [['氯气', 'ClCl'], ['溴化钾', '[K+].[Br-]']], cond: { solvent: 'water' } },
  { name: 'Cl2 + KI', reactants: [['氯气', 'ClCl'], ['碘化钾', '[K+].[I-]']], cond: { solvent: 'water' } },
  { name: 'Br2 + KI', reactants: [['溴', 'BrBr'], ['碘化钾', '[K+].[I-]']], cond: { solvent: 'water' } },
  { name: 'Fe + Br2', reactants: [['铁', '[Fe]'], ['溴', 'BrBr']], cond: { solvent: 'neat' } },
  { name: 'Fe + Cl2', reactants: [['铁', '[Fe]'], ['氯气', 'ClCl']], cond: { solvent: 'neat' } },
  { name: 'Na + Cl2', reactants: [['钠', '[Na]'], ['氯气', 'ClCl']], cond: { solvent: 'neat' } },
  { name: '乙烯 + H2 + Pd', reactants: [['乙烯', 'C=C'], ['氢气', '[H][H]'], ['钯', '[Pd]']], cond: { solvent: 'protic_alcohol' } },
  { name: '环己烯 + H2 + Pd', reactants: [['环己烯', 'C1=CCCCC1'], ['氢气', '[H][H]'], ['钯', '[Pd]']], cond: { solvent: 'protic_alcohol' } },
  { name: '丙烯 + H2 + Pt', reactants: [['丙烯', 'CC=C'], ['氢气', '[H][H]'], ['铂', '[Pt]']], cond: { solvent: 'protic_alcohol' } },
  { name: '乙炔 + Br2', reactants: [['乙炔', 'C#C'], ['溴', 'BrBr']], cond: { solvent: 'nonpolar' } },
  { name: '乙炔 + HCl', reactants: [['乙炔', 'C#C'], ['氯化氢', 'Cl']], cond: { solvent: 'nonpolar' } },
  { name: '1-丁炔 + HBr', reactants: [['1-丁炔', 'CCC#C'], ['溴化氢', 'Br']], cond: { solvent: 'nonpolar' } },
  { name: '甲烷 + O2 (燃烧 900K)', reactants: [['甲烷', 'C'], ['氧气', 'O=O']], cond: { solvent: 'neat', tempK: 900 } },
  { name: '乙醇 + O2 (燃烧 800K)', reactants: [['乙醇', 'CCO'], ['氧气', 'O=O']], cond: { solvent: 'neat', tempK: 800 } },
  { name: 'CaCO3 煅烧 (1200K)', reactants: [['碳酸钙', '[Ca+2].[O-]C(=O)[O-]']], cond: { solvent: 'neat', tempK: 1200 } },
  { name: 'Na2CO3 + HCl', reactants: [['碳酸钠', '[Na+].[Na+].[O-]C(=O)[O-]'], ['氯化氢', 'Cl']], cond: { solvent: 'water' } },
  { name: 'NaHCO3 + HCl', reactants: [['碳酸氢钠', '[Na+].OC(=O)[O-]'], ['氯化氢', 'Cl']], cond: { solvent: 'water' } },
  { name: 'N2 + H2 (合成氨 723K 150atm)', reactants: [['氮气', 'N#N'], ['氢气', '[H][H]']], cond: { solvent: 'neat', tempK: 723, pressureAtm: 150 } },
  { name: 'NaOH + CO2', reactants: [['氢氧化钠', '[Na+].[OH-]'], ['二氧化碳', 'O=C=O']], cond: { solvent: 'water' } },
  { name: 'CaO + H2O', reactants: [['氧化钙', '[Ca+2].[O-2]'], ['水', 'O']], cond: { solvent: 'water' } },
];

let passed = 0;
const failures: string[] = [];

console.log(`=== Running ${CASES.length}-Reaction Automated Audit ===`);

for (let i = 0; i < CASES.length; i++) {
  const tc = CASES[i];
  const nodes = tc.reactants.map(([title, smi], idx) => mkNode(`r-${i}-${idx}`, title, smi));
  const cond: SandboxReactionConditions = { ...DEFAULT_COND, ...(tc.cond ?? {}) };
  const res = deduceUniverseSandboxReaction(nodes, cond);
  const errs: string[] = [];

  // 1. Check no Stage 1/2/3/4 leaks in title or summary
  if (/(Stage\s*[1-4]|一阶段|二阶段)/i.test(`${res.title} ${res.summary}`)) {
    errs.push(`Stage leak in title/summary: ${res.title}`);
  }

  // 2. Check no decimal stoichiometric coefficients in title/edge (exclude voltage/temp units like +0.76 V)
  if (/\b0\.\d+\s+(?!V\b|K\b|C\b|M\b|J\b)[A-Z][a-z]?\d*/.test(res.title)) {
    errs.push(`Decimal coeff in title: ${res.title}`);
  }

  // 3. Check all edge stepLabels strictly belong to CANONICAL_REACTION_NAMES
  for (const edge of res.newEdges) {
    if (!isValidStepLabel(edge.stepLabel)) {
      errs.push(`Non-canonical stepLabel: "${edge.stepLabel}"`);
    }
  }

  // 4. If matched and single-step without missing stoichiometry, check atom & charge conservation on edges
  if (res.matched && res.newEdges.length === 1 && res.newNodes.length > 0) {
    const edge = res.newEdges[0];
    const rGraphs: ChemGraph[] = [];
    const rCoeffs: number[] = [];
    edge.reactantRefs.forEach((ref, idx) => {
      const nid = ref.replace(/^existing:/, '');
      const n = nodes.find((x) => x.id === nid);
      if (n) {
        rGraphs.push(n.graph);
        rCoeffs.push(edge.reactantCoeffs?.[idx] ?? 1);
      }
    });
    const pGraphs: ChemGraph[] = [];
    const pCoeffs: number[] = [];
    edge.productRefs.forEach((ref, idx) => {
      const key = ref.replace(/^new:/, '');
      const bp = res.newNodes.find((x) => x.tempKey === key);
      if (bp) {
        pGraphs.push(bp.graph);
        pCoeffs.push(edge.productCoeffs?.[idx] ?? 1);
      }
    });
    if (rGraphs.length > 0 && pGraphs.length > 0) {
      const rAtoms = countAtoms(rGraphs, rCoeffs);
      const pAtoms = countAtoms(pGraphs, pCoeffs);
      const allZ = new Set([...rAtoms.keys(), ...pAtoms.keys()]);
      const diffs: string[] = [];
      for (const z of allZ) {
        const rv = rAtoms.get(z) ?? 0;
        const pv = pAtoms.get(z) ?? 0;
        if (rv !== pv) diffs.push(`Z${z}:${rv}->${pv}`);
      }
      if (diffs.length > 0) {
        errs.push(`Atom imbalance (${diffs.join(', ')})`);
      }
      const rQ = rGraphs.reduce((s, g, idx) => s + computeSummary(g).net_charge * (rCoeffs[idx] ?? 1), 0);
      const pQ = pGraphs.reduce((s, g, idx) => s + computeSummary(g).net_charge * (pCoeffs[idx] ?? 1), 0);
      if (rQ !== pQ) {
        errs.push(`Charge imbalance (${rQ}->${pQ})`);
      }
    }
  }

  if (errs.length === 0) {
    passed++;
  } else {
    failures.push(`[#${i + 1} ${tc.name}] ${errs.join(' | ')}`);
  }
}

// 5. Physical state & isomer lookup regression checks
const physChecks: Array<{ name: string; smiles: string; expectState: string; minBp: number; maxBp: number }> = [
  { name: '2-溴-2-甲基丙烷', smiles: 'CC(C)(C)Br', expectState: 'l', minBp: 65, maxBp: 80 },
  { name: '1-溴丁烷', smiles: 'CCCCBr', expectState: 'l', minBp: 95, maxBp: 108 },
  { name: '3-溴丁-1-烯', smiles: 'C=CC(C)Br', expectState: 'l', minBp: 80, maxBp: 105 },
  { name: '1-溴丁-2-烯', smiles: 'CC=CCBr', expectState: 'l', minBp: 95, maxBp: 115 },
];
for (const pc of physChecks) {
  const g = smilesToGraph(pc.smiles, `phys-${pc.name}`);
  const st = resolvePhysicalState(g, 298.15, 'nonpolar', pc.name);
  if (st.state !== pc.expectState || st.bpC === null || st.bpC < pc.minBp || st.bpC > pc.maxBp) {
    failures.push(`[PhysState ${pc.name}] got state=${st.state}, mp=${st.mpC}, bp=${st.bpC} (expected ${pc.expectState}, bp ${pc.minBp}..${pc.maxBp})`);
  }
}

// 6. Equilibrium panel title & entropy check
const eqTest = evaluateContinuousEquilibrium({
  deltaGKjMol: -42,
  tempK: 298.15,
  pressureAtm: 1,
  reactantFormulas: ['C4H8', 'BrH'],
  productFormulas: ['C4H9Br'],
  titleHint: '马氏亲电加成',
});
if (eqTest.systemLabelZh === '通用可逆化学平衡') {
  failures.push(`[EqPanel] still using old label 通用可逆化学平衡`);
}
if (eqTest.deltaSJMolK >= -50) {
  failures.push(`[EqPanel] 2->1 association deltaS too small: ${eqTest.deltaSJMolK}`);
}

console.log(`Passed: ${passed}/${CASES.length} reactions`);
if (failures.length > 0) {
  console.error(`FAILURES (${failures.length}):`);
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}
console.log('ALL 100 REACTIONS + PHYSICAL STATE + EQUILIBRIUM AUDITS PASSED!');
