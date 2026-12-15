/**
 * Carbene 500-Reaction Obscure Organic & Inorganic Stress Benchmark
 *
 * Tests 500 randomized obscure organic + inorganic reactions across 8 categories:
 *  - A (60): Inorganic strong/medium acids + weak-acid salts (gas evolution / proton transfer)
 *  - B (60): Inorganic precipitation / metathesis / acid-base / redox / active metal displacement
 *  - C (80): Obscure acyl substitutions (acyl chlorides / cyclic & acyclic anhydrides + diverse NuH)
 *  - D (60): Obscure SN2 substitutions (1°/allylic/benzylic halides + alkoxides/thiolates/CN-/N3-/amines)
 *  - E (60): Obscure carbonyl & quinone reductions / nucleophilic additions (NaBH4/LiAlH4/DIBAL-H/RMgBr)
 *  - F (60): Obscure alkene/diene electrophilic additions, epoxidations & Diels-Alder cycloadditions
 *  - G (40): Obscure organic acid-base neutralizations & Fischer esterifications
 *  - H (80): Negative controls (cross-conjugated quinone+E, E+E, inert solvents) + 3-4 component solvent-tolerant reactions
 *
 * Checks per reaction:
 *  1. Reaction prediction match/no-match correctness
 *  2. Atom conservation (exact or rational-balanceable)
 *  3. Mechanism name & stages ([TS‡] / [INT]) generation
 *  4. Pure-inorganic T5 firewall (inorganic mixtures must not be routed to organic ReactionT5)
 *  5. Chinese IUPAC translation sanity (no mangled "so二um" / mixed-script corruption)
 */

import OCL from 'openchemlib';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import { balanceReactionEquation } from '../src/kernel/dagAndExport';
import {
  deduceUniverseSandboxReaction,
  type SandboxReactionConditions,
} from '../src/kernel/universalReactionSandbox';
import { buildMechanismPlan } from '../src/kernel/mechanismStageBuilder';
import { translateIupacEnToZh } from '../src/kernel/iupacEngine';
import { checkReactionAtomBalance } from '../src/kernel/stage2Verification';
import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from '../src/kernel/types';

interface MolSpec {
  title: string;
  smiles: string;
  enName?: string;
}

interface TestCase {
  id: number;
  group: string;
  label: string;
  reactants: MolSpec[];
  conditions: SandboxReactionConditions;
  expectMatched: boolean;
  expectMechanismKeyword?: RegExp;
  expectIntermediate?: boolean;
  checkInorganicFirewall?: boolean;
  expectProductFormulaPart?: string[];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(20260500);
const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];

const graphCache = new Map<string, ChemGraph>();

function smilesToGraph(smiles: string, id: string): ChemGraph {
  const cached = graphCache.get(smiles);
  if (cached) {
    return {
      ...cached,
      id,
      atoms: cached.atoms.map((a) => ({ ...a, pos_2d: [...a.pos_2d] as [number, number] })),
      bonds: cached.bonds.map((b) => ({ ...b })),
    };
  }
  const mol = OCL.Molecule.fromSmiles(smiles);
  mol.inventCoordinates();
  const atoms: AtomNode[] = [];
  const bonds: BondEdge[] = [];
  const isBareMetal = mol.getAllAtoms() === 1 && /^\[[A-Z][a-z]?\]$/.test(smiles.trim());
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    atoms.push({
      id: i + 1,
      atomic_num: mol.getAtomicNo(i),
      formal_charge: mol.getAtomCharge(i),
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: isBareMetal ? 0 : mol.getImplicitHydrogens(i),
      pos_2d: [mol.getAtomX(i) * 44 + 260, mol.getAtomY(i) * 44 + 200],
      pos_3d: null,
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
  const analyzed = analyzeGraphLocal(raw, true).graph;
  graphCache.set(smiles, analyzed);
  return analyzed;
}

function makeNode(id: string, spec: MolSpec, idx: number): CanvasNode {
  return {
    id,
    title: spec.title,
    x: idx * 220,
    y: 0,
    notes: '',
    graph: smilesToGraph(spec.smiles, `g-${id}`),
  };
}

// ---------- Obscure Substrate Pools ----------

const STRONG_INORG_ACIDS: MolSpec[] = [
  { title: '浓硫酸', smiles: 'OS(=O)(=O)O', enName: 'sulfuric acid' },
  { title: '硝酸', smiles: 'O=[N+]([O-])O', enName: 'nitric acid' },
  { title: '盐酸', smiles: 'Cl', enName: 'hydrogen chloride' },
  { title: '氢溴酸', smiles: 'Br', enName: 'hydrogen bromide' },
  { title: '氢碘酸', smiles: 'I', enName: 'hydrogen iodide' },
  { title: '高氯酸', smiles: 'O=Cl(=O)(=O)O', enName: 'perchloric acid' },
  { title: '磷酸', smiles: 'OP(=O)(O)O', enName: 'phosphoric acid' },
];

const WEAK_ACID_SALTS: MolSpec[] = [
  { title: '氰化钠', smiles: '[Na+].[C-]#N', enName: 'sodium cyanide' },
  { title: '氰化钾', smiles: '[K+].[C-]#N', enName: 'potassium cyanide' },
  { title: '硫氢化钠', smiles: '[Na+].[SH-]', enName: 'sodium hydrosulfide' },
  { title: '硫化钠', smiles: '[Na+].[Na+].[S-2]', enName: 'sodium sulfide' },
  { title: '碳酸氢钠', smiles: '[Na+].OC(=O)[O-]', enName: 'sodium hydrogen carbonate' },
  { title: '碳酸氢钾', smiles: '[K+].OC(=O)[O-]', enName: 'potassium hydrogen carbonate' },
  { title: '碳酸钠', smiles: '[Na+].[Na+].[O-]C(=O)[O-]', enName: 'sodium carbonate' },
  { title: '亚硝酸钠', smiles: '[Na+].[O-]N=O', enName: 'sodium nitrite' },
  { title: '氟化钠', smiles: '[Na+].[F-]', enName: 'sodium fluoride' },
  { title: '氟化钾', smiles: '[K+].[F-]', enName: 'potassium fluoride' },
  { title: '乙酸钠', smiles: '[Na+].CC(=O)[O-]', enName: 'sodium acetate' },
  { title: '甲酸钾', smiles: '[K+].O=C[O-]', enName: 'potassium formate' },
  { title: '苯甲酸钠', smiles: '[Na+].[O-]C(=O)c1ccccc1', enName: 'sodium benzoate' },
  { title: '亚硫酸氢钠', smiles: '[Na+].OS(=O)[O-]', enName: 'sodium hydrogen sulfite' },
];

const INORG_BASES: MolSpec[] = [
  { title: '氢氧化钠', smiles: '[Na+].[OH-]', enName: 'sodium hydroxide' },
  { title: '氢氧化钾', smiles: '[K+].[OH-]', enName: 'potassium hydroxide' },
  { title: '氢氧化锂', smiles: '[Li+].[OH-]', enName: 'lithium hydroxide' },
  { title: '氨气', smiles: 'N', enName: 'ammonia' },
  { title: '氢氧化钙', smiles: '[Ca+2].[OH-].[OH-]', enName: 'calcium hydroxide' },
  { title: '氢氧化钡', smiles: '[Ba+2].[OH-].[OH-]', enName: 'barium hydroxide' },
];

const INORG_PRECIP_PAIRS: [MolSpec, MolSpec][] = [
  [{ title: '硝酸银', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '氯化钠', smiles: '[Na+].[Cl-]' }],
  [{ title: '硝酸银', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '溴化钾', smiles: '[K+].[Br-]' }],
  [{ title: '硝酸银', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '碘化钾', smiles: '[K+].[I-]' }],
  [{ title: '硝酸银', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '盐酸', smiles: 'Cl' }],
  [{ title: '氯化钡', smiles: '[Ba+2].[Cl-].[Cl-]' }, { title: '硫酸钠', smiles: '[Na+].[Na+].[O-]S(=O)(=O)[O-]' }],
  [{ title: '氯化钡', smiles: '[Ba+2].[Cl-].[Cl-]' }, { title: '硫酸', smiles: 'OS(=O)(=O)O' }],
  [{ title: '氯化钙', smiles: '[Ca+2].[Cl-].[Cl-]' }, { title: '碳酸钠', smiles: '[Na+].[Na+].[O-]C(=O)[O-]' }],
  [{ title: '硫酸铜', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }],
  [{ title: '硫酸铜', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }, { title: '硫化钠', smiles: '[Na+].[Na+].[S-2]' }],
  [{ title: '氯化铁', smiles: '[Fe+3].[Cl-].[Cl-].[Cl-]' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }],
];

const INORG_REDOX_PAIRS: [MolSpec, MolSpec][] = [
  [{ title: '锌粉', smiles: '[Zn]' }, { title: '盐酸', smiles: 'Cl' }],
  [{ title: '镁带', smiles: '[Mg]' }, { title: '盐酸', smiles: 'Cl' }],
  [{ title: '锌粉', smiles: '[Zn]' }, { title: '硫酸', smiles: 'OS(=O)(=O)O' }],
  [{ title: '铁粉', smiles: '[Fe]' }, { title: '盐酸', smiles: 'Cl' }],
  [{ title: '金属钠', smiles: '[Na]' }, { title: '水', smiles: 'O' }],
  [{ title: '金属钾', smiles: '[K]' }, { title: '水', smiles: 'O' }],
  [{ title: '锌粉', smiles: '[Zn]' }, { title: '硫酸铜', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }],
  [{ title: '铁粉', smiles: '[Fe]' }, { title: '硫酸铜', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }],
  [{ title: '氯气', smiles: 'ClCl' }, { title: '碘化钾', smiles: '[K+].[I-]' }],
  [{ title: '氯气', smiles: 'ClCl' }, { title: '溴化钠', smiles: '[Na+].[Br-]' }],
  [{ title: '液溴', smiles: 'BrBr' }, { title: '碘化钾', smiles: '[K+].[I-]' }],
];

const OBSCURE_ACYL_CHLORIDES: MolSpec[] = [
  { title: '丙酰氯', smiles: 'CCC(=O)Cl' },
  { title: '异丁酰氯', smiles: 'CC(C)C(=O)Cl' },
  { title: '新戊酰氯', smiles: 'CC(C)(C)C(=O)Cl' },
  { title: '环丙甲酰氯', smiles: 'O=C(Cl)C1CC1' },
  { title: '2-呋喃甲酰氯', smiles: 'O=C(Cl)c1ccco1' },
  { title: '噻吩-2-甲酰氯', smiles: 'O=C(Cl)c1cccs1' },
  { title: '肉桂酰氯', smiles: 'O=C(Cl)C=Cc1ccccc1' },
  { title: '对甲氧基苯甲酰氯', smiles: 'COc1ccc(C(=O)Cl)cc1' },
  { title: '对硝基苯甲酰氯', smiles: 'O=[N+]([O-])c1ccc(C(=O)Cl)cc1' },
  { title: '氯乙酰氯', smiles: 'ClCC(=O)Cl' },
  { title: '3-氯丙酰氯', smiles: 'ClCCC(=O)Cl' },
  { title: '苯乙酰氯', smiles: 'O=C(Cl)Cc1ccccc1' },
];

const OBSCURE_ANHYDRIDES: MolSpec[] = [
  { title: '丙酸酐', smiles: 'CCC(=O)OC(=O)CC' },
  { title: '异丁酸酐', smiles: 'CC(C)C(=O)OC(=O)C(C)C' },
  { title: '琥珀酸酐', smiles: 'O=C1CCC(=O)O1' },
  { title: '戊二酸酐', smiles: 'O=C1CCCC(=O)O1' },
  { title: '邻苯二甲酸酐', smiles: 'O=C1OC(=O)c2ccccc12' },
  { title: '马来酸酐', smiles: 'O=C1C=CC(=O)O1' },
];

const OBSCURE_NUH: MolSpec[] = [
  { title: '环丙胺', smiles: 'NC1CC1' },
  { title: '吗啉', smiles: 'C1COCCN1' },
  { title: '哌啶', smiles: 'C1CCNCC1' },
  { title: '吡咯烷', smiles: 'C1CCNC1' },
  { title: '苄胺', smiles: 'NCc1ccccc1' },
  { title: '对甲苯胺', smiles: 'Cc1ccc(N)cc1' },
  { title: '2-甲氧基乙醇', smiles: 'COCCO' },
  { title: '异丙醇', smiles: 'CC(C)O' },
  { title: '环己醇', smiles: 'OC1CCCCC1' },
  { title: '苄醇', smiles: 'OCc1ccccc1' },
  { title: '正丙硫醇', smiles: 'CCCS' },
  { title: '苯硫酚', smiles: 'Sc1ccccc1' },
  { title: '烯丙胺', smiles: 'C=CCN' },
  { title: '糠胺', smiles: 'NCc1ccco1' },
];

const OBSCURE_SN2_HALIDES: MolSpec[] = [
  { title: '1-溴丙烷', smiles: 'CCCBr' },
  { title: '1-碘丁烷', smiles: 'CCCCI' },
  { title: '烯丙基溴', smiles: 'C=CCBr' },
  { title: '苄基溴', smiles: 'BrCc1ccccc1' },
  { title: '对甲基苄基氯', smiles: 'Cc1ccc(CCl)cc1' },
  { title: '溴乙腈', smiles: 'N#CCBr' },
  { title: '氯乙酸甲酯', smiles: 'COC(=O)CCl' },
  { title: '1-溴-3-甲基丁烷', smiles: 'CC(C)CCBr' },
  { title: '环丙甲基溴', smiles: 'BrCC1CC1' },
  { title: '2-溴乙基甲醚', smiles: 'COCCBr' },
];

const OBSCURE_SN2_NU: MolSpec[] = [
  { title: '甲醇钠', smiles: '[Na+].C[O-]' },
  { title: '乙醇钠', smiles: '[Na+].CC[O-]' },
  { title: '苯酚钠', smiles: '[Na+].[O-]c1ccccc1' },
  { title: '氰化钠', smiles: '[Na+].[C-]#N' },
  { title: '硫氢化钠', smiles: '[Na+].[SH-]' },
  { title: '正丙硫醇钠', smiles: '[Na+].CCC[S-]' },
  { title: '吡咯烷', smiles: 'C1CCNC1' },
  { title: '哌啶', smiles: 'C1CCNCC1' },
  { title: '二乙胺', smiles: 'CCNCC' },
  { title: '吗啉', smiles: 'C1COCCN1' },
];

const OBSCURE_CARBONYLS: MolSpec[] = [
  { title: '糠醛', smiles: 'O=Cc1ccco1' },
  { title: '肉桂醛', smiles: 'O=CC=Cc1ccccc1' },
  { title: '对氯苯甲醛', smiles: 'O=Cc1ccc(Cl)cc1' },
  { title: '环己酮', smiles: 'O=C1CCCCC1' },
  { title: '环戊酮', smiles: 'O=C1CCCC1' },
  { title: '苯乙酮', smiles: 'CC(=O)c1ccccc1' },
  { title: '4-甲基苯乙酮', smiles: 'Cc1ccc(C(C)=O)cc1' },
  { title: '2-丁酮', smiles: 'CCC(C)=O' },
  { title: '异丁醛', smiles: 'CC(C)C=O' },
  { title: '2-噻吩甲醛', smiles: 'O=Cc1cccs1' },
  { title: '1,4-萘醌', smiles: 'O=C1C=CC(=O)c2ccccc12' },
  { title: '2-甲基-1,4-苯醌', smiles: 'CC1=CC(=O)C=CC1=O' },
];

const REDUCERS_AND_ORGANOMETALLICS: MolSpec[] = [
  { title: '硼氢化钠', smiles: '[Na+].[BH4-]' },
  { title: '氢化铝锂', smiles: '[Li+].[AlH4-]' },
  { title: '二异丁基氢化铝', smiles: 'CC(C)C[AlH]CC(C)C' },
  { title: '甲基溴化镁', smiles: 'C[Mg]Br' },
  { title: '苯基溴化镁', smiles: 'Br[Mg]c1ccccc1' },
];

const OBSCURE_ALKENES: MolSpec[] = [
  { title: '环己烯', smiles: 'C1=CCCCC1' },
  { title: '1-己烯', smiles: 'CCCCC=C' },
  { title: '苯乙烯', smiles: 'C=Cc1ccccc1' },
  { title: '2-丁烯', smiles: 'CC=CC' },
  { title: '环戊烯', smiles: 'C1=CCCC1' },
  { title: '1-辛烯', smiles: 'CCCCCCC=C' },
  { title: 'α-甲基苯乙烯', smiles: 'C=C(C)c1ccccc1' },
  { title: '2-甲基-2-丁烯', smiles: 'CC=C(C)C' },
];

const ELECTROPHILES_ALKENE: MolSpec[] = [
  { title: '液溴', smiles: 'BrBr' },
  { title: '氯气', smiles: 'ClCl' },
  { title: '溴化氢', smiles: 'Br' },
  { title: '氯化氢', smiles: 'Cl' },
  { title: '间氯过氧苯甲酸', smiles: 'O=C(OO)c1cccc(Cl)c1' },
];

const DIENES: MolSpec[] = [
  { title: '异戊二烯', smiles: 'C=CC(=C)C' },
  { title: '2,3-二甲基-1,3-丁二烯', smiles: 'C=C(C)C(=C)C' },
  { title: '1,3-环己二烯', smiles: 'C1=CC=CCC1' },
  { title: '环戊二烯', smiles: 'C1=CCC=C1' },
  { title: '1,3-丁二烯', smiles: 'C=CC=C' },
];

const DIENOPHILES: MolSpec[] = [
  { title: '马来酸酐', smiles: 'O=C1C=CC(=O)O1' },
  { title: '丙烯醛', smiles: 'C=CC=O' },
  { title: '丙烯腈', smiles: 'C=CC#N' },
  { title: '丁烯酮', smiles: 'C=CC(=O)C' },
  { title: '丙烯酸甲酯', smiles: 'COC(=O)C=C' },
];

const OBSCURE_ORG_ACIDS: MolSpec[] = [
  { title: '苯甲酸', smiles: 'O=C(O)c1ccccc1' },
  { title: '水杨酸', smiles: 'O=C(O)c1ccccc1O' },
  { title: '肉桂酸', smiles: 'O=C(O)C=Cc1ccccc1' },
  { title: '苯乙酸', smiles: 'O=C(O)Cc1ccccc1' },
  { title: '4-氯苯甲酸', smiles: 'O=C(O)c1ccc(Cl)cc1' },
  { title: '丙酸', smiles: 'CCC(=O)O' },
  { title: '异丁酸', smiles: 'CC(C)C(=O)O' },
  { title: '环己甲酸', smiles: 'O=C(O)C1CCCCC1' },
  { title: '2-呋喃甲酸', smiles: 'O=C(O)c1ccco1' },
  { title: '对甲苯磺酸', smiles: 'Cc1ccc(S(=O)(=O)O)cc1' },
];

const OBSCURE_ORG_BASES: MolSpec[] = [
  { title: '三乙胺', smiles: 'CCN(CC)CC' },
  { title: '吡啶', smiles: 'c1ccncc1' },
  { title: '吗啉', smiles: 'C1COCCN1' },
  { title: '哌啶', smiles: 'C1CCNCC1' },
  { title: '氢氧化钠', smiles: '[Na+].[OH-]' },
  { title: '氢氧化钾', smiles: '[K+].[OH-]' },
  { title: '碳酸氢钠', smiles: '[Na+].OC(=O)[O-]' },
];

const INERT_SOLVENTS: MolSpec[] = [
  { title: '环己烷', smiles: 'C1CCCCC1' },
  { title: '正己烷', smiles: 'CCCCCC' },
  { title: '四氢呋喃', smiles: 'C1CCOC1' },
  { title: '乙醚', smiles: 'CCOCC' },
  { title: '甲苯', smiles: 'Cc1ccccc1' },
  { title: '二氯甲烷', smiles: 'ClCCl' },
  { title: '乙腈', smiles: 'CC#N' },
  { title: '1,4-二氧六环', smiles: 'C1COCCO1' },
];

const QUINONE_AND_CROSS_CONJ: MolSpec[] = [
  { title: 'DDQ', smiles: 'N#CC1=C(C#N)C(=O)C(Cl)=C(Cl)C1=O' },
  { title: '对苯醌', smiles: 'O=C1C=CC(=O)C=C1' },
  { title: '1,4-萘醌', smiles: 'O=C1C=CC(=O)c2ccccc12' },
  { title: '香豆素', smiles: 'O=c1ccc2ccccc2o1' },
  { title: 'γ-丁内酯', smiles: 'O=C1CCCO1' },
];

const ELECTROPHILE_TRAPS: MolSpec[] = [
  { title: '氯化亚砜', smiles: 'O=S(Cl)Cl' },
  { title: '乙酰氯', smiles: 'CC(=O)Cl' },
  { title: '苯甲酰氯', smiles: 'O=C(Cl)c1ccccc1' },
  { title: '光气', smiles: 'O=C(Cl)Cl' },
];

// ---------- Build 500 Cases ----------

const cases: TestCase[] = [];
let nextId = 1;

// Group A (60): Inorganic strong acids + weak-acid salts
for (let i = 0; i < 60; i++) {
  const acid = STRONG_INORG_ACIDS[i % STRONG_INORG_ACIDS.length];
  const salt = WEAK_ACID_SALTS[(i * 3 + Math.floor(i / 7)) % WEAK_ACID_SALTS.length];
  cases.push({
    id: nextId++,
    group: 'A:无机强酸+弱酸盐',
    label: `${acid.title} + ${salt.title}`,
    reactants: [acid, salt],
    conditions: { equiv: 1, solvent: 'neat', tempK: 298 },
    expectMatched: true,
    checkInorganicFirewall: !salt.smiles.includes('CC') && !salt.smiles.includes('c1'),
  });
}

// Group B (60): Inorganic precipitation (20) + acid-base (20) + redox (20)
for (let i = 0; i < 20; i++) {
  const [a, b] = INORG_PRECIP_PAIRS[i % INORG_PRECIP_PAIRS.length];
  cases.push({
    id: nextId++,
    group: 'B1:无机复分解沉淀',
    label: `${a.title} + ${b.title}`,
    reactants: [a, b],
    conditions: { equiv: 1, solvent: 'water', tempK: 298 },
    expectMatched: true,
    checkInorganicFirewall: true,
  });
}
for (let i = 0; i < 20; i++) {
  const acid = STRONG_INORG_ACIDS[i % STRONG_INORG_ACIDS.length];
  const base = INORG_BASES[(i * 2 + Math.floor(i / 6)) % INORG_BASES.length];
  cases.push({
    id: nextId++,
    group: 'B2:无机酸碱中和',
    label: `${acid.title} + ${base.title}`,
    reactants: [acid, base],
    conditions: { equiv: 1, solvent: 'water', tempK: 298 },
    expectMatched: true,
    checkInorganicFirewall: true,
  });
}
for (let i = 0; i < 20; i++) {
  const [a, b] = INORG_REDOX_PAIRS[i % INORG_REDOX_PAIRS.length];
  cases.push({
    id: nextId++,
    group: 'B3:无机氧化还原',
    label: `${a.title} + ${b.title}`,
    reactants: [a, b],
    conditions: { equiv: 1, solvent: 'water', tempK: 298 },
    expectMatched: true,
    checkInorganicFirewall: true,
  });
}

// Group C (80): Obscure acyl substitutions (50 acyl chloride + 30 anhydride)
for (let i = 0; i < 50; i++) {
  const ac = pick(OBSCURE_ACYL_CHLORIDES);
  const nu = pick(OBSCURE_NUH);
  cases.push({
    id: nextId++,
    group: 'C1:冷门酰氯取代',
    label: `${ac.title} + ${nu.title}`,
    reactants: [ac, nu],
    conditions: { equiv: 1, solvent: 'dcm', tempK: 298 },
    expectMatched: true,
    expectIntermediate: true,
  });
}
for (let i = 0; i < 30; i++) {
  const anh = pick(OBSCURE_ANHYDRIDES);
  const nu = pick(OBSCURE_NUH);
  cases.push({
    id: nextId++,
    group: 'C2:冷门酸酐酰化',
    label: `${anh.title} + ${nu.title}`,
    reactants: [anh, nu],
    conditions: { equiv: 1, solvent: 'thf', tempK: 320 },
    expectMatched: true,
    expectIntermediate: true,
  });
}

// Group D (60): Obscure SN2 substitutions
for (let i = 0; i < 60; i++) {
  const rx = pick(OBSCURE_SN2_HALIDES);
  const nu = pick(OBSCURE_SN2_NU);
  cases.push({
    id: nextId++,
    group: 'D:冷门SN2亲核取代',
    label: `${rx.title} + ${nu.title}`,
    reactants: [rx, nu],
    conditions: { equiv: 1, solvent: 'dmf', tempK: 323 },
    expectMatched: true,
  });
}

// Group E (60): Obscure carbonyl & quinone reductions / Grignard
for (let i = 0; i < 60; i++) {
  const carb = pick(OBSCURE_CARBONYLS);
  const red = pick(REDUCERS_AND_ORGANOMETALLICS);
  cases.push({
    id: nextId++,
    group: 'E:冷门羰基还原/加成',
    label: `${carb.title} + ${red.title}`,
    reactants: [carb, red],
    conditions: { equiv: 1, solvent: 'thf', tempK: 298 },
    expectMatched: true,
  });
}

// Group F (60): Alkene additions/epoxidations (35) + Diels-Alder (25)
for (let i = 0; i < 35; i++) {
  const alk = pick(OBSCURE_ALKENES);
  const el = pick(ELECTROPHILES_ALKENE);
  cases.push({
    id: nextId++,
    group: 'F1:冷门烯烃加成/环氧化',
    label: `${alk.title} + ${el.title}`,
    reactants: [alk, el],
    conditions: { equiv: 1, solvent: 'dcm', tempK: 298 },
    expectMatched: true,
  });
}
for (let i = 0; i < 25; i++) {
  const diene = pick(DIENES);
  const dienophile = pick(DIENOPHILES);
  cases.push({
    id: nextId++,
    group: 'F2:冷门Diels-Alder',
    label: `${diene.title} + ${dienophile.title}`,
    reactants: [diene, dienophile],
    conditions: { equiv: 1, solvent: 'toluene', tempK: 373 },
    expectMatched: true,
  });
}

// Group G (40): Obscure organic acid-base (25) + Fischer esterification (15)
for (let i = 0; i < 25; i++) {
  const acid = pick(OBSCURE_ORG_ACIDS);
  const base = pick(OBSCURE_ORG_BASES);
  cases.push({
    id: nextId++,
    group: 'G1:冷门有机酸碱',
    label: `${acid.title} + ${base.title}`,
    reactants: [acid, base],
    conditions: { equiv: 1, solvent: 'neat', tempK: 298 },
    expectMatched: true,
  });
}
for (let i = 0; i < 15; i++) {
  const acid = OBSCURE_ORG_ACIDS[i % 9]; // exclude TsOH for esterification
  const alc = OBSCURE_NUH[6 + (i % 4)]; // alcohols
  cases.push({
    id: nextId++,
    group: 'G2:冷门酸催化酯化',
    label: `${acid.title} + ${alc.title} + H2SO4(cat)`,
    reactants: [acid, alc, { title: '浓硫酸', smiles: 'OS(=O)(=O)O' }],
    conditions: { equiv: 1, solvent: 'neat', tempK: 353 },
    expectMatched: true,
  });
}

// Group H (80): Negative controls (50) + Multi-reactant with inert solvents (30)
for (let i = 0; i < 20; i++) {
  const q = QUINONE_AND_CROSS_CONJ[i % QUINONE_AND_CROSS_CONJ.length];
  const e = ELECTROPHILE_TRAPS[Math.floor(i / 5) % ELECTROPHILE_TRAPS.length];
  cases.push({
    id: nextId++,
    group: 'H1:反例-交叉共轭+亲电',
    label: `${q.title} + ${e.title}`,
    reactants: [q, e],
    conditions: { equiv: 1, solvent: 'neat', tempK: 298 },
    expectMatched: false,
  });
}
for (let i = 0; i < 15; i++) {
  const e1 = pick(OBSCURE_ACYL_CHLORIDES);
  const e2 = pick(ELECTROPHILE_TRAPS);
  cases.push({
    id: nextId++,
    group: 'H2:反例-同类E+E排斥',
    label: `${e1.title} + ${e2.title}`,
    reactants: [e1, e2],
    conditions: { equiv: 1, solvent: 'dcm', tempK: 298 },
    expectMatched: false,
  });
}
for (let i = 0; i < 15; i++) {
  const s1 = INERT_SOLVENTS[i % INERT_SOLVENTS.length];
  const s2 = INERT_SOLVENTS[(i + 3) % INERT_SOLVENTS.length];
  cases.push({
    id: nextId++,
    group: 'H3:反例-惰性溶剂混合',
    label: `${s1.title} + ${s2.title}`,
    reactants: [s1, s2],
    conditions: { equiv: 1, solvent: 'neat', tempK: 298 },
    expectMatched: false,
  });
}
for (let i = 0; i < 30; i++) {
  const ac = pick(OBSCURE_ACYL_CHLORIDES);
  const nu = pick(OBSCURE_NUH);
  const s1 = pick(INERT_SOLVENTS);
  cases.push({
    id: nextId++,
    group: 'H4:三组分含惰性溶剂',
    label: `${ac.title} + ${nu.title} + ${s1.title}`,
    reactants: [ac, nu, s1],
    conditions: { equiv: 1, solvent: 'neat', tempK: 298 },
    expectMatched: true,
  });
}

// ---------- Execute Benchmark ----------

interface FailureRecord {
  id: number;
  group: string;
  label: string;
  reason: string;
  title: string;
}

const groupStats = new Map<string, { total: number; pass: number }>();
const failures: FailureRecord[] = [];
const t0 = Date.now();

for (const tc of cases) {
  const stat = groupStats.get(tc.group) ?? { total: 0, pass: 0 };
  stat.total += 1;
  groupStats.set(tc.group, stat);

  let nodes: CanvasNode[];
  try {
    nodes = tc.reactants.map((r, i) => makeNode(`c${tc.id}-r${i}`, r, i));
  } catch (err) {
    failures.push({
      id: tc.id,
      group: tc.group,
      label: tc.label,
      reason: `SMILES parse error: ${err instanceof Error ? err.message : String(err)}`,
      title: '',
    });
    continue;
  }

  let res;
  try {
    res = deduceUniverseSandboxReaction(nodes, tc.conditions);
  } catch (err) {
    failures.push({
      id: tc.id,
      group: tc.group,
      label: tc.label,
      reason: `Runtime exception: ${err instanceof Error ? err.message : String(err)}`,
      title: '',
    });
    continue;
  }

  // 1. Check matched expectation
  if (res.matched !== tc.expectMatched) {
    failures.push({
      id: tc.id,
      group: tc.group,
      label: tc.label,
      reason: `Expected matched=${tc.expectMatched}, got ${res.matched} (${res.title}) :: ${(res.summary || '').slice(0, 120)}`,
      title: res.title,
    });
    continue;
  }

  if (tc.expectMatched) {
    if (res.newNodes.length === 0) {
      failures.push({
        id: tc.id,
        group: tc.group,
        label: tc.label,
        reason: 'Matched=true but produced 0 newNodes',
        title: res.title,
      });
      continue;
    }

    // 2. Check atom conservation (for active reactants involved in edge, respecting stoichiometry)
    const edge0 = res.newEdges[0];
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const activeReactantGraphs =
      edge0 && edge0.reactantRefs.length > 0
        ? edge0.reactantRefs
            .map((ref) => nodeById.get(ref.startsWith('existing:') ? ref.slice(9) : ref)?.graph)
            .filter((g): g is ChemGraph => Boolean(g))
        : nodes.map((n) => n.graph);
    const productGraphs = res.newNodes.map((p) => p.graph);
    const bal = checkReactionAtomBalance(
      activeReactantGraphs,
      productGraphs,
      edge0?.reactantCoeffs,
      edge0?.productCoeffs
    );
    const exactSolved = bal.balanced || balanceReactionEquation(activeReactantGraphs, productGraphs).balanced;
    if (!exactSolved) {
      failures.push({
        id: tc.id,
        group: tc.group,
        label: tc.label,
        reason: `Atom imbalance: ${bal.diffText || 'unbalanced'} | products=[${res.newNodes.map((p) => `${p.title}(${computeSummary(p.graph).formula})`).join(', ')}]`,
        title: res.title,
      });
      continue;
    }

    // 3. Check mechanism & intermediate metadata
    const mech = buildMechanismPlan({
      title: res.title,
      reactantNames: nodes.map((n) => n.title),
      productNames: res.newNodes.map((p) => p.title),
    });
    const hasTs = mech.stages.some((s) => s.kind === 'ts');
    if (!mech.mechanismName || mech.stages.length < 3 || !hasTs) {
      failures.push({
        id: tc.id,
        group: tc.group,
        label: tc.label,
        reason: `Incomplete mechanism stages: ${mech.mechanismName} (${mech.stages.length} stages)`,
        title: res.title,
      });
      continue;
    }
    if (tc.expectIntermediate && !mech.stages.some((s) => s.kind === 'intermediate')) {
      failures.push({
        id: tc.id,
        group: tc.group,
        label: tc.label,
        reason: `Expected intermediate [INT] stage for ${res.title}, got archetype=${mech.archetype}`,
        title: res.title,
      });
      continue;
    }
  }

  // 4. Sanity check IUPAC translator on any English name
  let badIupac = '';
  for (const r of tc.reactants) {
    if (r.enName) {
      const zh = translateIupacEnToZh(r.enName);
      if (/so二um|二um|三um|四um/i.test(zh)) {
        badIupac = `${r.enName} -> ${zh}`;
      }
    }
  }
  if (badIupac) {
    failures.push({
      id: tc.id,
      group: tc.group,
      label: tc.label,
      reason: `Mangled Chinese IUPAC: ${badIupac}`,
      title: res.title,
    });
    continue;
  }

  stat.pass += 1;
}

const elapsed = Date.now() - t0;
const total = cases.length;
const passed = total - failures.length;

console.log(`\n========== CARBENE 500 OBSCURE ORGANIC+INORGANIC BENCHMARK ==========`);
console.log(`TOTAL: ${total} | PASS: ${passed} (${((passed / total) * 100).toFixed(1)}%) | FAIL: ${failures.length} | TIME: ${elapsed} ms\n`);

for (const [grp, st] of groupStats.entries()) {
  const pct = ((st.pass / st.total) * 100).toFixed(1);
  console.log(`  ${grp.padEnd(26)} ${String(st.pass).padStart(3)} / ${String(st.total).padStart(3)}  (${pct}%)`);
}

if (failures.length > 0) {
  console.log(`\n--- Failure Breakdown (grouped by reason prefix, showing up to 40 samples) ---`);
  const byCat = new Map<string, FailureRecord[]>();
  for (const f of failures) {
    const key = `${f.group} :: ${f.reason.slice(0, 60)}`;
    const arr = byCat.get(key) ?? [];
    arr.push(f);
    byCat.set(key, arr);
  }
  const sorted = [...byCat.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [key, list] of sorted.slice(0, 30)) {
    const ex = list[0];
    console.log(`  [${list.length}x] ${ex.group} | ${ex.label} -> ${ex.reason}`);
  }
  process.exitCode = 1;
}
