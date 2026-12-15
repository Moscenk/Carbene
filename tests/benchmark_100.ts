import OCL from 'openchemlib';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import { deduceUniverseSandboxReaction, type SandboxReactionConditions } from '../src/kernel/universalReactionSandbox';
import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from '../src/kernel/types';

function smilesToGraph(smiles: string, id: string): ChemGraph {
  const mol = OCL.Molecule.fromSmiles(smiles);
  mol.inventCoordinates();
  const atoms: AtomNode[] = [];
  const bonds: BondEdge[] = [];
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    atoms.push({
      id: i + 1,
      atomic_num: mol.getAtomicNo(i),
      formal_charge: mol.getAtomCharge(i),
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: mol.getImplicitHydrogens(i),
      pos_2d: [mol.getAtomX(i) * 44 + 260, mol.getAtomY(i) * 44 + 200],
    });
  }
  for (let b = 0; b < mol.getAllBonds(); b++) {
    const order = Math.max(1, Math.min(3, mol.getBondOrder(b))) as 1 | 2 | 3;
    bonds.push({
      id: b + 1,
      from: mol.getBondAtom(0, b) + 1,
      to: mol.getBondAtom(1, b) + 1,
      order,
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
  return analyzeGraphLocal(raw, false).graph;
}

function makeNode(id: string, title: string, smiles: string, x = 0): CanvasNode {
  return {
    id,
    title,
    x,
    y: 0,
    graph: smilesToGraph(smiles, id),
  };
}

interface BenchmarkCase {
  id: number;
  category: string;
  name: string;
  reactants: Array<{ title: string; smiles: string }>;
  conditions?: Partial<SandboxReactionConditions>;
  expectMatched: boolean;
  /** Expected product formula (at least one product node must match, or any of the list) */
  expectProductFormula?: string[];
  /** Optional keyword check in title/summary when formula varies by salt form */
  expectKeywords?: string[];
}

const CASES: BenchmarkCase[] = [
  // 1. 环状酸酐开环酯化 / 胺解 (10)
  { id: 1, category: '环状酸酐开环', name: '马来酸酐 + 丙三醇', reactants: [{ title: '马来酸酐', smiles: 'O=C1OC(=O)C=C1' }, { title: '丙三醇', smiles: 'OCC(O)CO' }], expectMatched: true, expectProductFormula: ['C7H10O6'] },
  { id: 2, category: '环状酸酐开环', name: '马来酸酐 + 甲醇', reactants: [{ title: '马来酸酐', smiles: 'O=C1OC(=O)C=C1' }, { title: '甲醇', smiles: 'CO' }], expectMatched: true, expectProductFormula: ['C5H6O4'] },
  { id: 3, category: '环状酸酐开环', name: '马来酸酐 + 乙醇', reactants: [{ title: '马来酸酐', smiles: 'O=C1OC(=O)C=C1' }, { title: '乙醇', smiles: 'CCO' }], expectMatched: true, expectProductFormula: ['C6H8O4'] },
  { id: 4, category: '环状酸酐开环', name: '马来酸酐 + 异丙醇', reactants: [{ title: '马来酸酐', smiles: 'O=C1OC(=O)C=C1' }, { title: '异丙醇', smiles: 'CC(C)O' }], expectMatched: true, expectProductFormula: ['C7H10O4'] },
  { id: 5, category: '环状酸酐开环', name: '马来酸酐 + 正丁醇', reactants: [{ title: '马来酸酐', smiles: 'O=C1OC(=O)C=C1' }, { title: '正丁醇', smiles: 'CCCCO' }], expectMatched: true, expectProductFormula: ['C8H12O4'] },
  { id: 6, category: '环状酸酐开环', name: '马来酸酐 + 苯甲醇', reactants: [{ title: '马来酸酐', smiles: 'O=C1OC(=O)C=C1' }, { title: '苯甲醇', smiles: 'OCc1ccccc1' }], expectMatched: true, expectProductFormula: ['C11H10O4'] },
  { id: 7, category: '环状酸酐开环', name: '丁二酸酐 + 甲醇', reactants: [{ title: '丁二酸酐', smiles: 'O=C1CCC(=O)O1' }, { title: '甲醇', smiles: 'CO' }], expectMatched: true, expectProductFormula: ['C5H8O4'] },
  { id: 8, category: '环状酸酐开环', name: '丁二酸酐 + 乙醇', reactants: [{ title: '丁二酸酐', smiles: 'O=C1CCC(=O)O1' }, { title: '乙醇', smiles: 'CCO' }], expectMatched: true, expectProductFormula: ['C6H10O4'] },
  { id: 9, category: '环状酸酐开环', name: '邻苯二甲酸酐 + 甲醇', reactants: [{ title: '邻苯二甲酸酐', smiles: 'O=C1OC(=O)c2ccccc12' }, { title: '甲醇', smiles: 'CO' }], expectMatched: true, expectProductFormula: ['C9H8O4'] },
  { id: 10, category: '环状酸酐开环', name: '戊二酸酐 + 乙醇', reactants: [{ title: '戊二酸酐', smiles: 'O=C1CCCC(=O)O1' }, { title: '乙醇', smiles: 'CCO' }], expectMatched: true, expectProductFormula: ['C7H12O4'] },

  // 2. 酰氯胺解与醇解/酚解 (15)
  { id: 11, category: '酰氯酰化', name: '乙酰氯 + 乙醇', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '乙醇', smiles: 'CCO' }], expectMatched: true, expectProductFormula: ['C4H8O2'] },
  { id: 12, category: '酰氯酰化', name: '乙酰氯 + 甲醇', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '甲醇', smiles: 'CO' }], expectMatched: true, expectProductFormula: ['C3H6O2'] },
  { id: 13, category: '酰氯酰化', name: '乙酰氯 + 苯酚', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '苯酚', smiles: 'Oc1ccccc1' }], expectMatched: true, expectProductFormula: ['C8H8O2'] },
  { id: 14, category: '酰氯酰化', name: '乙酰氯 + 苯胺', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C8H9NO'] },
  { id: 15, category: '酰氯酰化', name: '乙酰氯 + 乙胺', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C4H9NO'] },
  { id: 16, category: '酰氯酰化', name: '乙酰氯 + 苄胺', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '苄胺', smiles: 'NCc1ccccc1' }], expectMatched: true, expectProductFormula: ['C9H11NO'] },
  { id: 17, category: '酰氯酰化', name: '乙酰氯 + 二乙胺', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '二乙胺', smiles: 'CCNCC' }], expectMatched: true, expectProductFormula: ['C6H13NO'] },
  { id: 18, category: '酰氯酰化', name: '苯甲酰氯 + 乙醇', reactants: [{ title: '苯甲酰氯', smiles: 'O=C(Cl)c1ccccc1' }, { title: '乙醇', smiles: 'CCO' }], expectMatched: true, expectProductFormula: ['C9H10O2'] },
  { id: 19, category: '酰氯酰化', name: '苯甲酰氯 + 甲醇', reactants: [{ title: '苯甲酰氯', smiles: 'O=C(Cl)c1ccccc1' }, { title: '甲醇', smiles: 'CO' }], expectMatched: true, expectProductFormula: ['C8H8O2'] },
  { id: 20, category: '酰氯酰化', name: '苯甲酰氯 + 苯胺', reactants: [{ title: '苯甲酰氯', smiles: 'O=C(Cl)c1ccccc1' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C13H11NO'] },
  { id: 21, category: '酰氯酰化', name: '苯甲酰氯 + 乙胺', reactants: [{ title: '苯甲酰氯', smiles: 'O=C(Cl)c1ccccc1' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C9H11NO'] },
  { id: 22, category: '酰氯酰化', name: '丙酰氯 + 甲醇', reactants: [{ title: '丙酰氯', smiles: 'CCC(=O)Cl' }, { title: '甲醇', smiles: 'CO' }], expectMatched: true, expectProductFormula: ['C4H8O2'] },
  { id: 23, category: '酰氯酰化', name: '丙酰氯 + 异丙醇', reactants: [{ title: '丙酰氯', smiles: 'CCC(=O)Cl' }, { title: '异丙醇', smiles: 'CC(C)O' }], expectMatched: true, expectProductFormula: ['C6H12O2'] },
  { id: 24, category: '酰氯酰化', name: '丙酰氯 + 苯胺', reactants: [{ title: '丙酰氯', smiles: 'CCC(=O)Cl' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C9H11NO'] },
  { id: 25, category: '酰氯酰化', name: '丁酰氯 + 正丙胺', reactants: [{ title: '丁酰氯', smiles: 'CCCC(=O)Cl' }, { title: '正丙胺', smiles: 'CCCN' }], expectMatched: true, expectProductFormula: ['C7H15NO'] },

  // 3. 醛酮 + 伯胺 席夫碱缩合 (12)
  { id: 26, category: '席夫碱缩合', name: '苯甲醛 + 苯胺', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C13H11N'] },
  { id: 27, category: '席夫碱缩合', name: '苯甲醛 + 乙胺', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C9H11N'] },
  { id: 28, category: '席夫碱缩合', name: '苯甲醛 + 甲胺', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '甲胺', smiles: 'CN' }], expectMatched: true, expectProductFormula: ['C8H9N'] },
  { id: 29, category: '席夫碱缩合', name: '苯甲醛 + 正丙胺', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '正丙胺', smiles: 'CCCN' }], expectMatched: true, expectProductFormula: ['C10H13N'] },
  { id: 30, category: '席夫碱缩合', name: '苯甲醛 + 苄胺', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '苄胺', smiles: 'NCc1ccccc1' }], expectMatched: true, expectProductFormula: ['C14H13N'] },
  { id: 31, category: '席夫碱缩合', name: '乙醛 + 苯胺', reactants: [{ title: '乙醛', smiles: 'CC=O' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C8H9N'] },
  { id: 32, category: '席夫碱缩合', name: '乙醛 + 乙胺', reactants: [{ title: '乙醛', smiles: 'CC=O' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C4H9N'] },
  { id: 33, category: '席夫碱缩合', name: '丙醛 + 苯胺', reactants: [{ title: '丙醛', smiles: 'CCC=O' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C9H11N'] },
  { id: 34, category: '席夫碱缩合', name: '丙酮 + 乙胺', reactants: [{ title: '丙酮', smiles: 'CC(=O)C' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C5H11N'] },
  { id: 35, category: '席夫碱缩合', name: '丙酮 + 苯胺', reactants: [{ title: '丙酮', smiles: 'CC(=O)C' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C9H11N'] },
  { id: 36, category: '席夫碱缩合', name: '环己酮 + 苯胺', reactants: [{ title: '环己酮', smiles: 'O=C1CCCCC1' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C12H15N'] },
  { id: 37, category: '席夫碱缩合', name: '糠醛 + 苯胺', reactants: [{ title: '糠醛', smiles: 'O=Cc1ccco1' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C11H9NO'] },

  // 4. 单卤代烷 SN2 烷基化 (12)
  { id: 38, category: 'SN2 取代', name: '溴乙烷 + 乙胺', reactants: [{ title: '溴乙烷', smiles: 'CCBr' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C4H11N'] },
  { id: 39, category: 'SN2 取代', name: '溴乙烷 + 甲胺', reactants: [{ title: '溴乙烷', smiles: 'CCBr' }, { title: '甲胺', smiles: 'CN' }], expectMatched: true, expectProductFormula: ['C3H9N'] },
  { id: 40, category: 'SN2 取代', name: '溴乙烷 + 苯胺', reactants: [{ title: '溴乙烷', smiles: 'CCBr' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C8H11N'] },
  { id: 41, category: 'SN2 取代', name: '1-溴丙烷 + 乙胺', reactants: [{ title: '1-溴丙烷', smiles: 'CCCBr' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C5H13N'] },
  { id: 42, category: 'SN2 取代', name: '碘甲烷 + 乙胺', reactants: [{ title: '碘甲烷', smiles: 'CI' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C3H9N'] },
  { id: 43, category: 'SN2 取代', name: '碘甲烷 + 苯胺', reactants: [{ title: '碘甲烷', smiles: 'CI' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C7H9N'] },
  { id: 44, category: 'SN2 取代', name: '1-氯丁烷 + 乙胺', reactants: [{ title: '1-氯丁烷', smiles: 'CCCCCl' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C6H15N'] },
  { id: 45, category: 'SN2 取代', name: '苄基溴 + 乙胺', reactants: [{ title: '苄基溴', smiles: 'BrCc1ccccc1' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectProductFormula: ['C9H13N'] },
  { id: 46, category: 'SN2 取代', name: '苄基溴 + 苯胺', reactants: [{ title: '苄基溴', smiles: 'BrCc1ccccc1' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectProductFormula: ['C13H13N'] },
  { id: 47, category: 'SN2 取代', name: '溴乙烷 + 氢氧化钠', reactants: [{ title: '溴乙烷', smiles: 'CCBr' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: true, expectProductFormula: ['C2H6O', 'C2H4'] },
  { id: 48, category: 'SN2 取代', name: '碘甲烷 + 氢氧化钠', reactants: [{ title: '碘甲烷', smiles: 'CI' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: true, expectProductFormula: ['CH4O'] },
  { id: 49, category: 'SN2 取代', name: '1-溴丁烷 + 氢氧化钠', reactants: [{ title: '1-溴丁烷', smiles: 'CCCCBr' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: true, expectProductFormula: ['C4H10O'] },

  // 5. Brønsted 酸碱质子转移 (15)
  { id: 50, category: '酸碱中和', name: '乙酸 + 氢氧化钠', reactants: [{ title: '乙酸', smiles: 'CC(=O)O' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: true, expectKeywords: ['中和', '质子', '乙酸', '盐'] },
  { id: 51, category: '酸碱中和', name: '乙酸 + 氨', reactants: [{ title: '乙酸', smiles: 'CC(=O)O' }, { title: '氨', smiles: 'N' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐', '铵'] },
  { id: 52, category: '酸碱中和', name: '乙酸 + 三乙胺', reactants: [{ title: '乙酸', smiles: 'CC(=O)O' }, { title: '三乙胺', smiles: 'CCN(CC)CC' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },
  { id: 53, category: '酸碱中和', name: '乙酸 + 乙胺', reactants: [{ title: '乙酸', smiles: 'CC(=O)O' }, { title: '乙胺', smiles: 'CCN' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },
  { id: 54, category: '酸碱中和', name: '苯甲酸 + 氢氧化钠', reactants: [{ title: '苯甲酸', smiles: 'O=C(O)c1ccccc1' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },
  { id: 55, category: '酸碱中和', name: '苯甲酸 + 三乙胺', reactants: [{ title: '苯甲酸', smiles: 'O=C(O)c1ccccc1' }, { title: '三乙胺', smiles: 'CCN(CC)CC' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },
  { id: 56, category: '酸碱中和', name: '甲酸 + 氢氧化钠', reactants: [{ title: '甲酸', smiles: 'O=CO' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },
  { id: 57, category: '酸碱中和', name: '甲酸 + 氨', reactants: [{ title: '甲酸', smiles: 'O=CO' }, { title: '氨', smiles: 'N' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },
  { id: 58, category: '酸碱中和', name: '盐酸 + 氢氧化钠', reactants: [{ title: '盐酸', smiles: 'Cl' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: true, expectKeywords: ['中和', '质子', 'NaCl', 'H2O', '盐'] },
  { id: 59, category: '酸碱中和', name: '盐酸 + 氨', reactants: [{ title: '盐酸', smiles: 'Cl' }, { title: '氨', smiles: 'N' }], expectMatched: true, expectKeywords: ['质子', '中和', '铵', '盐'] },
  { id: 60, category: '酸碱中和', name: '盐酸 + 三乙胺', reactants: [{ title: '盐酸', smiles: 'Cl' }, { title: '三乙胺', smiles: 'CCN(CC)CC' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },
  { id: 61, category: '酸碱中和', name: '盐酸 + 吡啶', reactants: [{ title: '盐酸', smiles: 'Cl' }, { title: '吡啶', smiles: 'c1ccncc1' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },
  { id: 62, category: '酸碱中和', name: '盐酸 + 苯胺', reactants: [{ title: '盐酸', smiles: 'Cl' }, { title: '苯胺', smiles: 'Nc1ccccc1' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },
  { id: 63, category: '酸碱中和', name: '苯酚 + 氢氧化钠', reactants: [{ title: '苯酚', smiles: 'Oc1ccccc1' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐', '酚钠'] },
  { id: 64, category: '酸碱中和', name: '丙酸 + 氢氧化钾', reactants: [{ title: '丙酸', smiles: 'CCC(=O)O' }, { title: '氢氧化钾', smiles: '[K+].[OH-]' }], expectMatched: true, expectKeywords: ['质子', '中和', '盐'] },

  // 6. 无机沉淀 / 复分解 / 氧化还原 (12)
  { id: 65, category: '无机沉淀/氧化还原', name: 'AgNO3 + NaCl', reactants: [{ title: '硝酸银 (AgNO3)', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '氯化钠 (NaCl)', smiles: '[Na+].[Cl-]' }], expectMatched: true, expectKeywords: ['AgCl', '沉淀'] },
  { id: 66, category: '无机沉淀/氧化还原', name: 'BaCl2 + Na2SO4', reactants: [{ title: '氯化钡 (BaCl2)', smiles: '[Ba+2].[Cl-].[Cl-]' }, { title: '硫酸钠 (Na2SO4)', smiles: '[Na+].[Na+].[O-]S(=O)(=O)[O-]' }], expectMatched: true, expectKeywords: ['BaSO4', '沉淀'] },
  { id: 67, category: '无机沉淀/氧化还原', name: 'CuSO4 + NaOH', reactants: [{ title: '硫酸铜 (CuSO4)', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }, { title: '氢氧化钠 (NaOH)', smiles: '[Na+].[OH-]' }], expectMatched: true, expectKeywords: ['Cu(OH)', '沉淀'] },
  { id: 68, category: '无机沉淀/氧化还原', name: 'FeCl3 + NaOH', reactants: [{ title: '氯化铁 (FeCl3)', smiles: '[Fe+3].[Cl-].[Cl-].[Cl-]' }, { title: '氢氧化钠 (NaOH)', smiles: '[Na+].[OH-]' }], expectMatched: true, expectKeywords: ['Fe(OH)', '沉淀'] },
  { id: 69, category: '无机沉淀/氧化还原', name: 'Zn + HCl', reactants: [{ title: '锌 (Zn)', smiles: '[Zn]' }, { title: '盐酸 (HCl)', smiles: 'Cl' }], expectMatched: true, expectKeywords: ['H2', '氢', '置换', '氧化还原'] },
  { id: 70, category: '无机沉淀/氧化还原', name: 'Na + H2O', reactants: [{ title: '钠 (Na)', smiles: '[Na]' }, { title: '水 (H2O)', smiles: 'O' }], expectMatched: true, expectKeywords: ['H2', '氢', 'NaOH'] },
  { id: 71, category: '无机沉淀/氧化还原', name: 'Fe + CuSO4', reactants: [{ title: '铁 (Fe)', smiles: '[Fe]' }, { title: '硫酸铜 (CuSO4)', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }], expectMatched: true, expectKeywords: ['Cu', '置换', '氧化还原'] },
  { id: 72, category: '无机沉淀/氧化还原', name: 'HCl + Na2CO3', reactants: [{ title: '盐酸 (HCl)', smiles: 'Cl' }, { title: '碳酸钠 (Na2CO3)', smiles: '[Na+].[Na+].[O-]C(=O)[O-]' }], expectMatched: true, expectKeywords: ['CO2', '碳酸', '中和'] },
  { id: 73, category: '无机沉淀/氧化还原', name: 'KMnO4 + H2O2 (酸性)', reactants: [{ title: '高锰酸根 (MnO4-)', smiles: '[O-][Mn](=O)(=O)=O' }, { title: '过氧化氢 (H2O2)', smiles: 'OO' }], expectMatched: true, expectKeywords: ['O2', 'Mn', '氧化还原'] },
  { id: 74, category: '无机沉淀/氧化还原', name: 'Pb(NO3)2 + KI', reactants: [{ title: '硝酸铅 (Pb(NO3)2)', smiles: '[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]' }, { title: '碘化钾 (KI)', smiles: '[K+].[I-]' }], expectMatched: true, expectKeywords: ['PbI2', '沉淀'] },
  { id: 75, category: '无机沉淀/氧化还原', name: 'CaCO3 + HCl', reactants: [{ title: '碳酸钙 (CaCO3)', smiles: '[Ca+2].[O-]C(=O)[O-]' }, { title: '盐酸 (HCl)', smiles: 'Cl' }], expectMatched: true, expectKeywords: ['CO2', '碳酸'] },
  { id: 76, category: '无机沉淀/氧化还原', name: 'K + H2O', reactants: [{ title: '钾 (K)', smiles: '[K]' }, { title: '水 (H2O)', smiles: 'O' }], expectMatched: true, expectKeywords: ['H2', 'KOH', '氢'] },

  // 7. 烯烃加成 / 醇钠 / 还原 / 酯化 / 水解 (12)
  { id: 77, category: '加成/还原/水解', name: '环己烯 + Br2', reactants: [{ title: '环己烯', smiles: 'C1=CCCCC1' }, { title: '溴 (Br2)', smiles: 'BrBr' }], expectMatched: true, expectProductFormula: ['C6H10Br2'] },
  { id: 78, category: '加成/还原/水解', name: '乙烯 + Br2', reactants: [{ title: '乙烯', smiles: 'C=C' }, { title: '溴 (Br2)', smiles: 'BrBr' }], expectMatched: true, expectProductFormula: ['C2H4Br2'] },
  { id: 79, category: '加成/还原/水解', name: '苯乙烯 + Br2', reactants: [{ title: '苯乙烯', smiles: 'C=Cc1ccccc1' }, { title: '溴 (Br2)', smiles: 'BrBr' }], expectMatched: true, expectProductFormula: ['C8H8Br2'] },
  { id: 80, category: '加成/还原/水解', name: '丙烯 + HBr', reactants: [{ title: '丙烯', smiles: 'CC=C' }, { title: '溴化氢 (HBr)', smiles: 'Br' }], expectMatched: true, expectProductFormula: ['C3H7Br'] },
  { id: 81, category: '加成/还原/水解', name: '环己烯 + HBr', reactants: [{ title: '环己烯', smiles: 'C1=CCCCC1' }, { title: '溴化氢 (HBr)', smiles: 'Br' }], expectMatched: true, expectProductFormula: ['C6H11Br'] },
  { id: 82, category: '加成/还原/水解', name: '乙醇 + Na', reactants: [{ title: '乙醇', smiles: 'CCO' }, { title: '钠 (Na)', smiles: '[Na]' }], expectMatched: true, expectKeywords: ['H2', '乙醇钠', '氢'] },
  { id: 83, category: '加成/还原/水解', name: '甲醇 + Na', reactants: [{ title: '甲醇', smiles: 'CO' }, { title: '钠 (Na)', smiles: '[Na]' }], expectMatched: true, expectKeywords: ['H2', '甲醇钠', '氢'] },
  { id: 84, category: '加成/还原/水解', name: '乙酰氯 + 水', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '水 (H2O)', smiles: 'O' }], expectMatched: true, expectProductFormula: ['C2H4O2'] },
  { id: 85, category: '加成/还原/水解', name: '丙酮 + NaBH4', reactants: [{ title: '丙酮', smiles: 'CC(=O)C' }, { title: '硼氢化钠 (NaBH4)', smiles: '[Na+].[BH4-]' }], expectMatched: true, expectKeywords: ['还原', '醇', '异丙醇', 'C3H8O'] },
  { id: 86, category: '加成/还原/水解', name: '苯甲醛 + NaBH4', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '硼氢化钠 (NaBH4)', smiles: '[Na+].[BH4-]' }], expectMatched: true, expectKeywords: ['还原', '苯甲醇', '醇', 'C7H8O'] },
  { id: 87, category: '加成/还原/水解', name: '环己酮 + NaBH4', reactants: [{ title: '环己酮', smiles: 'O=C1CCCCC1' }, { title: '硼氢化钠 (NaBH4)', smiles: '[Na+].[BH4-]' }], expectMatched: true, expectKeywords: ['还原', '环己醇', '醇', 'C6H12O'] },
  { id: 88, category: '加成/还原/水解', name: '乙酸 + 乙醇 (酸催化加热)', reactants: [{ title: '乙酸', smiles: 'CC(=O)O' }, { title: '乙醇', smiles: 'CCO' }], conditions: { catalyst: 'acid', tempK: 353 }, expectMatched: true, expectProductFormula: ['C4H8O2'] },

  // 8. 常温惰性 / 不反应阴性对照 (12)
  { id: 89, category: '惰性阴性对照', name: '正己烷 + 水', reactants: [{ title: '正己烷', smiles: 'CCCCCC' }, { title: '水', smiles: 'O' }], expectMatched: false },
  { id: 90, category: '惰性阴性对照', name: '苯 + 水', reactants: [{ title: '苯', smiles: 'c1ccccc1' }, { title: '水', smiles: 'O' }], expectMatched: false },
  { id: 91, category: '惰性阴性对照', name: '甲苯 + 氯化钠', reactants: [{ title: '甲苯', smiles: 'Cc1ccccc1' }, { title: '氯化钠', smiles: '[Na+].[Cl-]' }], expectMatched: false },
  { id: 92, category: '惰性阴性对照', name: '甲烷 + 氢氧化钠', reactants: [{ title: '甲烷', smiles: 'C' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: false },
  { id: 93, category: '惰性阴性对照', name: '环己烷 + 乙醇', reactants: [{ title: '环己烷', smiles: 'C1CCCCC1' }, { title: '乙醇', smiles: 'CCO' }], expectMatched: false },
  { id: 94, category: '惰性阴性对照', name: '乙酸乙酯 + 正己烷', reactants: [{ title: '乙酸乙酯', smiles: 'CCOC(=O)C' }, { title: '正己烷', smiles: 'CCCCCC' }], expectMatched: false },
  { id: 95, category: '惰性阴性对照', name: '乙醚 + 水', reactants: [{ title: '乙醚', smiles: 'CCOCC' }, { title: '水', smiles: 'O' }], expectMatched: false },
  { id: 96, category: '惰性阴性对照', name: '丙酮 + 正己烷', reactants: [{ title: '丙酮', smiles: 'CC(=O)C' }, { title: '正己烷', smiles: 'CCCCCC' }], expectMatched: false },
  { id: 97, category: '惰性阴性对照', name: 'Hünig 碱 + 正己烷', reactants: [{ title: 'N,N-二异丙基乙胺', smiles: 'CCN(C(C)C)C(C)C' }, { title: '正己烷', smiles: 'CCCCCC' }], expectMatched: false },
  { id: 98, category: '惰性阴性对照', name: '甲醇 + 甲苯', reactants: [{ title: '甲醇', smiles: 'CO' }, { title: '甲苯', smiles: 'Cc1ccccc1' }], expectMatched: false },
  { id: 99, category: '惰性阴性对照', name: '氯苯 + 氢氧化钠 (298 K)', reactants: [{ title: '氯苯', smiles: 'Clc1ccccc1' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: false },
  { id: 100, category: '惰性阴性对照', name: '苯 + 氢氧化钠', reactants: [{ title: '苯', smiles: 'c1ccccc1' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], expectMatched: false },
];

let passed = 0;
const failures: Array<{ id: number; category: string; name: string; reason: string }> = [];

for (const tc of CASES) {
  try {
    const nodes = tc.reactants.map((r, i) => makeNode(`r-${tc.id}-${i}`, r.title, r.smiles, i * 200));
    const res = deduceUniverseSandboxReaction(nodes, tc.conditions);

    if (tc.expectMatched) {
      if (!res.matched) {
        failures.push({ id: tc.id, category: tc.category, name: tc.name, reason: `漏判 (matched=false): ${res.title} || ${res.summary}` });
        continue;
      }
      const prodFormulas = res.newNodes.map((n) => computeSummary(n.graph).formula);
      const text = `${res.title} ${res.summary} ${res.newNodes.map((n) => n.title).join(' ')} ${prodFormulas.join(' ')}`;

      let ok = true;
      if (tc.expectProductFormula && tc.expectProductFormula.length > 0) {
        ok = tc.expectProductFormula.some((f) => prodFormulas.includes(f));
      }
      if (ok && tc.expectKeywords && tc.expectKeywords.length > 0) {
        ok = tc.expectKeywords.some((kw) => text.toLowerCase().includes(kw.toLowerCase()));
      }
      if (!ok) {
        failures.push({
          id: tc.id,
          category: tc.category,
          name: tc.name,
          reason: `产物不符: got title="${res.title}", formulas=[${prodFormulas.join(', ')}]`,
        });
        continue;
      }
      passed++;
    } else {
      if (res.matched) {
        failures.push({
          id: tc.id,
          category: tc.category,
          name: tc.name,
          reason: `误判为反应 (matched=true): ${res.title}`,
        });
        continue;
      }
      passed++;
    }
  } catch (err) {
    failures.push({
      id: tc.id,
      category: tc.category,
      name: tc.name,
      reason: `异常: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}

const rate = ((passed / CASES.length) * 100).toFixed(1);
console.log(`===== CARBENE 100-REACTION BENCHMARK =====`);
console.log(`TOTAL: ${CASES.length} | PASS: ${passed} | FAIL: ${failures.length} | ACCURACY: ${rate}%`);
if (failures.length > 0) {
  console.log('\n--- FAILURES ---');
  for (const f of failures) {
    console.log(`#${f.id} [${f.category}] ${f.name} -> ${f.reason}`);
  }
}
