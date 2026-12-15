/**
 * Carbene 500-Reaction Randomized Generalization & Multi-Reactant Benchmark
 *
 * Covers:
 *  - Group A (120): 2-reactant randomized combinations across 10 reaction families
 *  - Group B (120): 3–6 reactant partial reactions (reactive pair + 1–4 inert impurities/solvents)
 *  - Group C (80):  3–6 reactant tandem/acid-scavenger cascades (R-COCl + NuH + Base + 0–3 impurities)
 *  - Group D (60):  3–6 reactant catalyst-driven reactions (R-COOH + R'-OH + Acid catalyst + 0–3 impurities, 353 K)
 *  - Group E (120): 2–6 reactant completely inert mixtures (negative controls, expect matched=false)
 */

import OCL from 'openchemlib';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import { deduceUniverseSandboxReaction, type SandboxReactionConditions } from '../src/kernel/universalReactionSandbox';
import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from '../src/kernel/types';

interface Mol {
  title: string;
  smiles: string;
}

// Deterministic seeded PRNG (Mulberry32) for 100% reproducible random sampling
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

const rng = mulberry32(20261215);
const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
const pickDistinct = <T,>(arr: T[], count: number): T[] => {
  const copy = [...arr];
  const out: T[] = [];
  for (let i = 0; i < count && copy.length > 0; i++) {
    const idx = Math.floor(rng() * copy.length);
    out.push(copy.splice(idx, 1)[0]);
  }
  return out;
};
const shuffle = <T,>(arr: T[]): T[] => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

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
  const isBareBracketMetal = mol.getAllAtoms() === 1 && /^\[[A-Z][a-z]?\]$/.test(smiles.trim());
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    atoms.push({
      id: i + 1,
      atomic_num: mol.getAtomicNo(i),
      formal_charge: mol.getAtomCharge(i),
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: isBareBracketMetal ? 0 : mol.getImplicitHydrogens(i),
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
  const analyzed = analyzeGraphLocal(raw, false).graph;
  graphCache.set(smiles, analyzed);
  return analyzed;
}

function makeNode(id: string, title: string, smiles: string, x = 0): CanvasNode {
  return { id, title, pos_2d: [x, 0], graph: smilesToGraph(smiles, `g-${id}`) };
}

function atomCounts(g: ChemGraph): Record<string, number> {
  const Z_SYM: Record<number, string> = {
    1: 'H', 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 11: 'Na', 12: 'Mg', 13: 'Al',
    15: 'P', 16: 'S', 17: 'Cl', 19: 'K', 20: 'Ca', 25: 'Mn', 26: 'Fe', 29: 'Cu',
    30: 'Zn', 35: 'Br', 47: 'Ag', 53: 'I', 56: 'Ba', 82: 'Pb',
  };
  const counts: Record<string, number> = {};
  for (const a of g.atoms) {
    const sym = Z_SYM[a.atomic_num] ?? `Z${a.atomic_num}`;
    counts[sym] = (counts[sym] ?? 0) + 1;
    if (a.implicit_h > 0) counts['H'] = (counts['H'] ?? 0) + a.implicit_h;
  }
  return counts;
}

function formatHill(counts: Record<string, number>): string {
  const parts: string[] = [];
  const add = (el: string) => {
    const n = counts[el] ?? 0;
    if (n > 0) parts.push(n === 1 ? el : `${el}${n}`);
  };
  if ((counts['C'] ?? 0) > 0) {
    add('C');
    add('H');
    for (const el of Object.keys(counts).sort()) {
      if (el !== 'C' && el !== 'H') add(el);
    }
  } else {
    for (const el of Object.keys(counts).sort()) add(el);
  }
  return parts.join('');
}

function expectedCombinedFormula(mols: Mol[], subtract: Record<string, number> = {}): string {
  const total: Record<string, number> = {};
  for (const m of mols) {
    const c = atomCounts(makeNode('tmp', m.title, m.smiles).graph);
    for (const [k, v] of Object.entries(c)) total[k] = (total[k] ?? 0) + v;
  }
  for (const [k, v] of Object.entries(subtract)) total[k] = (total[k] ?? 0) - v;
  return formatHill(total);
}

// ===== Diverse Molecular Libraries =====
const ACYL_CHLORIDES: Mol[] = [
  { title: '乙酰氯', smiles: 'CC(=O)Cl' },
  { title: '丙酰氯', smiles: 'CCC(=O)Cl' },
  { title: '丁酰氯', smiles: 'CCCC(=O)Cl' },
  { title: '戊酰氯', smiles: 'CCCCC(=O)Cl' },
  { title: '异丁酰氯', smiles: 'CC(C)C(=O)Cl' },
  { title: '苯甲酰氯', smiles: 'O=C(Cl)c1ccccc1' },
  { title: '对甲基苯甲酰氯', smiles: 'Cc1ccc(C(=O)Cl)cc1' },
  { title: '对甲氧基苯甲酰氯', smiles: 'COc1ccc(C(=O)Cl)cc1' },
  { title: '环己甲酰氯', smiles: 'O=C(Cl)C1CCCCC1' },
  { title: '苯乙酰氯', smiles: 'O=C(Cl)Cc1ccccc1' },
];

const CYCLIC_ANHYDRIDES: Mol[] = [
  { title: '马来酸酐', smiles: 'O=C1OC(=O)C=C1' },
  { title: '丁二酸酐', smiles: 'O=C1CCC(=O)O1' },
  { title: '戊二酸酐', smiles: 'O=C1CCCC(=O)O1' },
  { title: '邻苯二甲酸酐', smiles: 'O=C1OC(=O)c2ccccc12' },
  { title: '柠康酸酐', smiles: 'CC1=CC(=O)OC1=O' },
];

const ALDEHYDES_KETONES: Mol[] = [
  { title: '乙醛', smiles: 'CC=O' },
  { title: '丙醛', smiles: 'CCC=O' },
  { title: '丁醛', smiles: 'CCCC=O' },
  { title: '异丁醛', smiles: 'CC(C)C=O' },
  { title: '苯甲醛', smiles: 'O=Cc1ccccc1' },
  { title: '对甲基苯甲醛', smiles: 'Cc1ccc(C=O)cc1' },
  { title: '糠醛', smiles: 'O=Cc1ccco1' },
  { title: '丙酮', smiles: 'CC(=O)C' },
  { title: '环戊酮', smiles: 'O=C1CCCC1' },
  { title: '环己酮', smiles: 'O=C1CCCCC1' },
];

const PRIMARY_AMINES: Mol[] = [
  { title: '甲胺', smiles: 'CN' },
  { title: '乙胺', smiles: 'CCN' },
  { title: '正丙胺', smiles: 'CCCN' },
  { title: '正丁胺', smiles: 'CCCCN' },
  { title: '异丙胺', smiles: 'CC(C)N' },
  { title: '环己胺', smiles: 'NC1CCCCC1' },
  { title: '苄胺', smiles: 'NCc1ccccc1' },
  { title: '苯胺', smiles: 'Nc1ccccc1' },
  { title: '对甲苯胺', smiles: 'Cc1ccc(N)cc1' },
  { title: '对甲氧基苯胺', smiles: 'COc1ccc(N)cc1' },
];

const ALCOHOLS: Mol[] = [
  { title: '甲醇', smiles: 'CO' },
  { title: '乙醇', smiles: 'CCO' },
  { title: '正丙醇', smiles: 'CCCO' },
  { title: '正丁醇', smiles: 'CCCCO' },
  { title: '异丙醇', smiles: 'CC(C)O' },
  { title: '苄醇', smiles: 'OCc1ccccc1' },
  { title: '环己醇', smiles: 'OC1CCCCC1' },
  { title: '乙二醇', smiles: 'OCCO' },
  { title: '1,3-丙二醇', smiles: 'OCCCO' },
  { title: '丙三醇', smiles: 'OCC(O)CO' },
];

const ALKYL_HALIDES: Mol[] = [
  { title: '碘甲烷', smiles: 'CI' },
  { title: '溴乙烷', smiles: 'CCBr' },
  { title: '1-溴丙烷', smiles: 'CCCBr' },
  { title: '1-溴丁烷', smiles: 'CCCCBr' },
  { title: '1-氯丁烷', smiles: 'CCCCCl' },
  { title: '1-碘丁烷', smiles: 'CCCCI' },
  { title: '苄基溴', smiles: 'BrCc1ccccc1' },
  { title: '苄基氯', smiles: 'ClCc1ccccc1' },
];

const ALKENES: Mol[] = [
  { title: '乙烯', smiles: 'C=C' },
  { title: '丙烯', smiles: 'CC=C' },
  { title: '1-丁烯', smiles: 'CCC=C' },
  { title: '2-甲基丙烯', smiles: 'CC(=C)C' },
  { title: '1-己烯', smiles: 'CCCCC=C' },
  { title: '环戊烯', smiles: 'C1=CCCC1' },
  { title: '环己烯', smiles: 'C1=CCCCC1' },
  { title: '苯乙烯', smiles: 'C=Cc1ccccc1' },
];

const CARBOXYLIC_ACIDS: Mol[] = [
  { title: '甲酸', smiles: 'O=CO' },
  { title: '乙酸', smiles: 'CC(=O)O' },
  { title: '丙酸', smiles: 'CCC(=O)O' },
  { title: '丁酸', smiles: 'CCCC(=O)O' },
  { title: '戊酸', smiles: 'CCCCC(=O)O' },
  { title: '苯甲酸', smiles: 'O=C(O)c1ccccc1' },
  { title: '苯乙酸', smiles: 'O=C(O)Cc1ccccc1' },
];

const SCAVENGER_BASES: Mol[] = [
  { title: '三乙胺', smiles: 'CCN(CC)CC' },
  { title: '吡啶', smiles: 'c1ccncc1' },
  { title: 'N,N-二异丙基乙胺', smiles: 'CCN(C(C)C)C(C)C' },
];

const ACID_CATALYSTS: Mol[] = [
  { title: '硫酸 (H2SO4)', smiles: 'OS(=O)(=O)O' },
  { title: '对甲苯磺酸 (TsOH)', smiles: 'Cc1ccc(S(=O)(=O)O)cc1' },
  { title: '磷酸 (H3PO4)', smiles: 'O=P(O)(O)O' },
];

const INERT_IMPURITIES: Mol[] = [
  { title: '正己烷', smiles: 'CCCCCC' },
  { title: '正庚烷', smiles: 'CCCCCCC' },
  { title: '正辛烷', smiles: 'CCCCCCCC' },
  { title: '环己烷', smiles: 'C1CCCCC1' },
  { title: '苯', smiles: 'c1ccccc1' },
  { title: '甲苯', smiles: 'Cc1ccccc1' },
  { title: '对二甲苯', smiles: 'Cc1ccc(C)cc1' },
  { title: '乙醚', smiles: 'CCOCC' },
  { title: '四氢呋喃', smiles: 'C1CCOC1' },
  { title: '乙酸乙酯', smiles: 'CCOC(=O)C' },
  { title: '氯苯', smiles: 'Clc1ccccc1' },
  { title: '联苯', smiles: 'c1ccc(-c2ccccc2)cc1' },
];

const INORGANIC_REDOX_PAIRS: Array<{ a: Mol; b: Mol; kw: string[] }> = [
  { a: { title: '锌 (Zn)', smiles: '[Zn]' }, b: { title: '盐酸 (HCl)', smiles: 'Cl' }, kw: ['H2', 'Zn', '置换', '氧化还原'] },
  { a: { title: '镁 (Mg)', smiles: '[Mg]' }, b: { title: '盐酸 (HCl)', smiles: 'Cl' }, kw: ['H2', 'Mg', '置换', '氧化还原'] },
  { a: { title: '铁 (Fe)', smiles: '[Fe]' }, b: { title: '盐酸 (HCl)', smiles: 'Cl' }, kw: ['H2', 'Fe', '置换', '氧化还原'] },
  { a: { title: '锌 (Zn)', smiles: '[Zn]' }, b: { title: '溴化氢 (HBr)', smiles: 'Br' }, kw: ['H2', 'Zn', '置换', '氧化还原'] },
  { a: { title: '铁 (Fe)', smiles: '[Fe]' }, b: { title: '硫酸铜 (CuSO4)', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }, kw: ['Cu', 'Fe', '置换', '氧化还原'] },
  { a: { title: '锌 (Zn)', smiles: '[Zn]' }, b: { title: '硫酸铜 (CuSO4)', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }, kw: ['Cu', 'Zn', '置换', '氧化还原'] },
  { a: { title: '铜 (Cu)', smiles: '[Cu]' }, b: { title: '硝酸银 (AgNO3)', smiles: '[Ag+].[O-][N+](=O)[O-]' }, kw: ['Ag', 'Cu', '置换', '氧化还原'] },
  { a: { title: '铝 (Al)', smiles: '[Al]' }, b: { title: '盐酸 (HCl)', smiles: 'Cl' }, kw: ['H2', 'Al', '置换', '氧化还原'] },
];

const INORGANIC_PPT_PAIRS: Array<{ a: Mol; b: Mol; kw: string[] }> = [
  { a: { title: '硝酸银 (AgNO3)', smiles: '[Ag+].[O-][N+](=O)[O-]' }, b: { title: '氯化钠 (NaCl)', smiles: '[Na+].[Cl-]' }, kw: ['AgCl', '沉淀'] },
  { a: { title: '氯化钡 (BaCl2)', smiles: '[Ba+2].[Cl-].[Cl-]' }, b: { title: '硫酸钠 (Na2SO4)', smiles: '[Na+].[Na+].[O-]S(=O)(=O)[O-]' }, kw: ['BaSO4', '沉淀'] },
  { a: { title: '硫酸铜 (CuSO4)', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }, b: { title: '氢氧化钠 (NaOH)', smiles: '[Na+].[OH-]' }, kw: ['Cu(OH)', '沉淀'] },
  { a: { title: '氯化铁 (FeCl3)', smiles: '[Fe+3].[Cl-].[Cl-].[Cl-]' }, b: { title: '氢氧化钠 (NaOH)', smiles: '[Na+].[OH-]' }, kw: ['Fe(OH)', '沉淀'] },
  { a: { title: '硝酸铅 (Pb(NO3)2)', smiles: '[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]' }, b: { title: '碘化钾 (KI)', smiles: '[K+].[I-]' }, kw: ['PbI2', '沉淀'] },
];

interface BenchCase {
  id: number;
  group: string;
  nReactants: number;
  name: string;
  mols: Mol[];
  conditions?: Partial<SandboxReactionConditions>;
  expectMatched: boolean;
  expectFormula?: string;
  expectKeywords?: string[];
  expectMinConsumed?: number;
  expectMaxConsumed?: number;
}

const CASES: BenchCase[] = [];
let nextId = 1;

function sampleReactivePair(idx: number): {
  a: Mol;
  b: Mol;
  label: string;
  expectFormula?: string;
  expectKeywords?: string[];
} {
  const family = idx % 10;
  if (family === 0) {
    const a = pick(ACYL_CHLORIDES);
    const b = pick(PRIMARY_AMINES);
    return { a, b, label: '酰氯胺解', expectFormula: expectedCombinedFormula([a, b], { H: 1, Cl: 1 }) };
  }
  if (family === 1) {
    const a = pick(ACYL_CHLORIDES);
    const b = pick(ALCOHOLS);
    return { a, b, label: '酰氯醇解', expectFormula: expectedCombinedFormula([a, b], { H: 1, Cl: 1 }) };
  }
  if (family === 2) {
    const a = pick(CYCLIC_ANHYDRIDES);
    const b = pick(ALCOHOLS);
    return { a, b, label: '酸酐开环', expectFormula: expectedCombinedFormula([a, b]) };
  }
  if (family === 3) {
    const a = pick(ALDEHYDES_KETONES);
    const b = pick(PRIMARY_AMINES);
    return { a, b, label: '席夫碱缩合', expectFormula: expectedCombinedFormula([a, b], { H: 2, O: 1 }) };
  }
  if (family === 4) {
    const a = pick(ALKYL_HALIDES);
    const b = pick(PRIMARY_AMINES);
    const hal = a.smiles.includes('Br') ? { H: 1, Br: 1 } : a.smiles.includes('I') ? { H: 1, I: 1 } : { H: 1, Cl: 1 };
    return { a, b, label: 'SN2烷基化', expectFormula: expectedCombinedFormula([a, b], hal) };
  }
  if (family === 5) {
    const a = pick(ALKENES);
    const b = rng() < 0.5 ? { title: '溴化氢 (HBr)', smiles: 'Br' } : { title: '氯化氢 (HCl)', smiles: 'Cl' };
    return { a, b, label: '烯烃HX加成', expectFormula: expectedCombinedFormula([a, b]) };
  }
  if (family === 6) {
    const a = pick(ALDEHYDES_KETONES);
    const b: Mol = { title: '硼氢化钠 (NaBH4)', smiles: '[Na+].[BH4-]' };
    return { a, b, label: 'NaBH4还原', expectKeywords: ['还原', '醇'] };
  }
  if (family === 7) {
    const a = pick(CARBOXYLIC_ACIDS);
    // 只抽取热力学有利（ΔpKa > 0.5）的脂肪胺/叔胺/强碱（排除苯胺 pKaH 4.6 + 脂肪羧酸 pKa 4.8 这类 ΔpKa < 0 弱平衡）
    const favorableBases = [...PRIMARY_AMINES.slice(0, 7), ...SCAVENGER_BASES];
    const b = pick(favorableBases);
    return { a, b, label: '酸碱质子转移', expectKeywords: ['质子', '中和', '盐'] };
  }
  if (family === 8) {
    const pair = pick(INORGANIC_REDOX_PAIRS);
    return { a: pair.a, b: pair.b, label: '无机氧化还原', expectKeywords: pair.kw };
  }
  const pair = pick(INORGANIC_PPT_PAIRS);
  return { a: pair.a, b: pair.b, label: '无机沉淀', expectKeywords: pair.kw };
}

// Group A (120): 2-reactant randomized combinations
for (let i = 0; i < 120; i++) {
  const p = sampleReactivePair(i);
  const mols = shuffle([p.a, p.b]);
  CASES.push({
    id: nextId++,
    group: 'A: 2反应物随机',
    nReactants: 2,
    name: `[${p.label}] ${mols.map((m) => m.title).join(' + ')}`,
    mols,
    expectMatched: true,
    expectFormula: p.expectFormula,
    expectKeywords: p.expectKeywords,
  });
}

// Group B (120): 3–6 reactant partial reactions (1 reactive pair + 1–4 inert impurities)
for (let i = 0; i < 120; i++) {
  const p = sampleReactivePair(i);
  const nInert = 1 + (i % 4); // 1..4 impurities -> total 3..6 reactants
  const inerts = pickDistinct(INERT_IMPURITIES, nInert);
  const mols = shuffle([p.a, p.b, ...inerts]);
  CASES.push({
    id: nextId++,
    group: 'B: 3-6反应物(含惰性杂质)',
    nReactants: mols.length,
    name: `[${p.label}+${nInert}杂质] ${p.a.title} + ${p.b.title} + (${inerts.map((x) => x.title).join(',')})`,
    mols,
    expectMatched: true,
    expectFormula: p.expectFormula,
    expectKeywords: p.expectKeywords,
    expectMaxConsumed: 2,
  });
}

// Group C (80): 3–6 reactant acid-scavenger tandem cascades (R-COCl + NuH + Tertiary Base + 0–3 impurities)
for (let i = 0; i < 80; i++) {
  const acyl = pick(ACYL_CHLORIDES);
  const nu = i % 2 === 0 ? pick(PRIMARY_AMINES) : pick(ALCOHOLS);
  const base = pick(SCAVENGER_BASES);
  const nInert = i % 4; // 0..3 impurities -> total 3..6 reactants
  const inerts = pickDistinct(INERT_IMPURITIES, nInert);
  const mols = shuffle([acyl, nu, base, ...inerts]);
  CASES.push({
    id: nextId++,
    group: 'C: 3-6反应物(缚酸串联)',
    nReactants: mols.length,
    name: `[缚酸串联+${nInert}杂质] ${acyl.title} + ${nu.title} + ${base.title}`,
    mols,
    expectMatched: true,
    expectFormula: expectedCombinedFormula([acyl, nu], { H: 1, Cl: 1 }),
    expectMinConsumed: 3,
    expectMaxConsumed: 3,
  });
}

// Group D (60): 3–6 reactant catalyst-driven Fischer esterification (R-COOH + R'-OH + Acid catalyst + 0–3 impurities, 353 K)
for (let i = 0; i < 60; i++) {
  const acid = pick(CARBOXYLIC_ACIDS);
  const alc = pick(ALCOHOLS.slice(0, 7)); // mono-alcohols
  const cat = pick(ACID_CATALYSTS);
  const nInert = i % 4; // 0..3 impurities -> total 3..6 reactants
  const inerts = pickDistinct(INERT_IMPURITIES, nInert);
  const mols = shuffle([acid, alc, cat, ...inerts]);
  CASES.push({
    id: nextId++,
    group: 'D: 3-6反应物(催化剂不消耗)',
    nReactants: mols.length,
    name: `[酸催化酯化+${nInert}杂质] ${acid.title} + ${alc.title} + cat:${cat.title}`,
    mols,
    conditions: { tempK: 353 },
    expectMatched: true,
    expectFormula: expectedCombinedFormula([acid, alc], { H: 2, O: 1 }),
    expectMaxConsumed: 2,
  });
}

// Group E (120): 2–6 reactant completely inert mixtures (negative controls)
const EXTRA_INERT_POOL: Mol[] = [
  ...INERT_IMPURITIES,
  { title: '甲烷', smiles: 'C' },
  { title: '乙烷', smiles: 'CC' },
  { title: '丙烷', smiles: 'CCC' },
  { title: '溴苯', smiles: 'Brc1ccccc1' },
  { title: '苯甲醚', smiles: 'COc1ccccc1' },
  { title: '二氧六环', smiles: 'C1COCCO1' },
];
for (let i = 0; i < 120; i++) {
  const n = 2 + (i % 5); // 2, 3, 4, 5, 6 reactants
  const mols = pickDistinct(EXTRA_INERT_POOL, n);
  CASES.push({
    id: nextId++,
    group: 'E: 2-6反应物(完全不反应对照)',
    nReactants: n,
    name: `[${n}惰性] ${mols.map((m) => m.title).join(' + ')}`,
    mols,
    expectMatched: false,
  });
}

// ===== Execute Benchmark =====
const groupStats: Record<string, { total: number; pass: number }> = {};
const failures: Array<{ id: number; group: string; name: string; reason: string }> = [];
let passed = 0;

for (const tc of CASES) {
  if (!groupStats[tc.group]) groupStats[tc.group] = { total: 0, pass: 0 };
  groupStats[tc.group].total++;
  try {
    const nodes = tc.mols.map((m, idx) => makeNode(`n-${tc.id}-${idx}`, m.title, m.smiles, idx * 180));
    const res = deduceUniverseSandboxReaction(nodes, tc.conditions);

    if (tc.expectMatched) {
      if (!res.matched) {
        failures.push({ id: tc.id, group: tc.group, name: tc.name, reason: `漏判 (matched=false): ${res.title} || ${res.summary.slice(0, 120)}` });
        continue;
      }
      const prodFormulas = res.newNodes.map((n) => computeSummary(n.graph).formula);
      const consumedCount = res.newEdges[0]?.reactantRefs.length ?? 0;
      const text = `${res.title} ${res.summary} ${res.newNodes.map((n) => n.title).join(' ')} ${prodFormulas.join(' ')}`;

      if (tc.expectFormula && !prodFormulas.includes(tc.expectFormula)) {
        failures.push({
          id: tc.id,
          group: tc.group,
          name: tc.name,
          reason: `主产物分子式不符: 期望 ${tc.expectFormula}, 实际 [${prodFormulas.join(', ')}] (title=${res.title})`,
        });
        continue;
      }
      if (tc.expectKeywords && !tc.expectKeywords.some((kw) => text.toLowerCase().includes(kw.toLowerCase()))) {
        failures.push({
          id: tc.id,
          group: tc.group,
          name: tc.name,
          reason: `产物关键词不符: got title="${res.title}", formulas=[${prodFormulas.join(', ')}]`,
        });
        continue;
      }
      if (tc.expectMinConsumed !== undefined && consumedCount < tc.expectMinConsumed) {
        failures.push({
          id: tc.id,
          group: tc.group,
          name: tc.name,
          reason: `参与反应物数量不足: 期望 >=${tc.expectMinConsumed}, 实际 ${consumedCount} (title=${res.title})`,
        });
        continue;
      }
      if (tc.expectMaxConsumed !== undefined && consumedCount > tc.expectMaxConsumed) {
        failures.push({
          id: tc.id,
          group: tc.group,
          name: tc.name,
          reason: `误将惰性杂质/催化剂计入消耗: 期望 <=${tc.expectMaxConsumed}, 实际 ${consumedCount} (title=${res.title})`,
        });
        continue;
      }
      passed++;
      groupStats[tc.group].pass++;
    } else {
      if (res.matched) {
        failures.push({
          id: tc.id,
          group: tc.group,
          name: tc.name,
          reason: `惰性误判为反应 (matched=true): ${res.title}`,
        });
        continue;
      }
      passed++;
      groupStats[tc.group].pass++;
    }
  } catch (err) {
    failures.push({
      id: tc.id,
      group: tc.group,
      name: tc.name,
      reason: `异常: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}

console.log(`===== CARBENE 500-REACTION RANDOMIZED BENCHMARK =====`);
console.log(`TOTAL: ${CASES.length} | PASS: ${passed} | FAIL: ${failures.length} | ACCURACY: ${((passed / CASES.length) * 100).toFixed(2)}%`);
console.log('\n--- BY GROUP ---');
for (const [g, st] of Object.entries(groupStats)) {
  console.log(`${g}: ${st.pass}/${st.total} (${((st.pass / st.total) * 100).toFixed(1)}%)`);
}
if (failures.length > 0) {
  console.log(`\n--- SAMPLE FAILURES (first 25 of ${failures.length}) ---`);
  for (const f of failures.slice(0, 25)) {
    console.log(`#${f.id} [${f.group}] ${f.name} -> ${f.reason}`);
  }
}
