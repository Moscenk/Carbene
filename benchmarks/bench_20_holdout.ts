import { computeSummary, elementBySymbol, perceiveImplicitHAndLonePairs } from './src/kernel/localKernel';
import { evaluateMixtureReactivityLocal } from './src/kernel/propertyReactivityEngine';
import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from './src/kernel/types';
import type { SandboxSolvent } from './src/kernel/universalReactionSandbox';

/** Minimal faithful SMILES -> ChemGraph parser for benchmark harness, delegating H perception to localKernel.ts */
function parseSmilesToGraph(smiles: string, id = 'bench'): ChemGraph {
  const atoms: AtomNode[] = [];
  const bonds: BondEdge[] = [];
  const stack: number[] = [];
  const rings = new Map<string, { atomId: number; order: number }>();
  let nextAtomId = 1;
  let nextBondId = 1;
  let prevAtomId: number | null = null;
  let pendingOrder = 1;
  let i = 0;

  while (i < smiles.length) {
    const ch = smiles[i];
    if (ch === '.') {
      prevAtomId = null;
      pendingOrder = 1;
      i++;
      continue;
    }
    if (ch === '(') {
      if (prevAtomId !== null) stack.push(prevAtomId);
      i++;
      continue;
    }
    if (ch === ')') {
      prevAtomId = stack.pop() ?? null;
      pendingOrder = 1;
      i++;
      continue;
    }
    if (ch === '-') { pendingOrder = 1; i++; continue; }
    if (ch === '=') { pendingOrder = 2; i++; continue; }
    if (ch === '#') { pendingOrder = 3; i++; continue; }
    if (ch === ':') { pendingOrder = 4; i++; continue; }
    if (ch === '/' || ch === '\\') { i++; continue; }

    if (ch >= '0' && ch <= '9') {
      if (prevAtomId !== null) {
        const open = rings.get(ch);
        if (open) {
          const a1 = atoms.find((a) => a.id === open.atomId)!;
          const a2 = atoms.find((a) => a.id === prevAtomId)!;
          const order = pendingOrder !== 1 ? pendingOrder : open.order !== 1 ? open.order : (a1.is_aromatic && a2.is_aromatic ? 4 : 1);
          bonds.push({ id: nextBondId++, from: open.atomId, to: prevAtomId, order, stereo: 'None' });
          rings.delete(ch);
        } else {
          rings.set(ch, { atomId: prevAtomId, order: pendingOrder });
        }
        pendingOrder = 1;
      }
      i++;
      continue;
    }

    let symbol = '';
    let isAromatic = false;
    let formalCharge = 0;
    let explicitBracketH: number | null = null;

    if (ch === '[') {
      const end = smiles.indexOf(']', i);
      const inner = smiles.slice(i + 1, end);
      i = end + 1;
      // Parse optional isotope, element, H count, charge
      let p = 0;
      while (p < inner.length && inner[p] >= '0' && inner[p] <= '9') p++;
      if (p < inner.length) {
        const c1 = inner[p];
        if (c1 >= 'a' && c1 <= 'z') {
          isAromatic = true;
          symbol = c1.toUpperCase();
          p++;
        } else {
          symbol = c1;
          p++;
          if (p < inner.length && inner[p] >= 'a' && inner[p] <= 'z') {
            symbol += inner[p];
            p++;
          }
        }
      }
      // skip chirality @
      while (p < inner.length && inner[p] === '@') p++;
      if (p < inner.length && inner[p] === 'H') {
        p++;
        let hDigits = '';
        while (p < inner.length && inner[p] >= '0' && inner[p] <= '9') {
          hDigits += inner[p++];
        }
        explicitBracketH = hDigits ? parseInt(hDigits, 10) : 1;
      } else {
        explicitBracketH = 0;
      }
      if (p < inner.length && (inner[p] === '+' || inner[p] === '-')) {
        const sign = inner[p] === '+' ? 1 : -1;
        p++;
        let cDigits = '';
        while (p < inner.length && inner[p] >= '0' && inner[p] <= '9') {
          cDigits += inner[p++];
        }
        if (cDigits) {
          formalCharge = sign * parseInt(cDigits, 10);
        } else {
          let count = 1;
          while (p < inner.length && inner[p] === (sign === 1 ? '+' : '-')) {
            count++;
            p++;
          }
          formalCharge = sign * count;
        }
      }
    } else if (ch >= 'a' && ch <= 'z') {
      isAromatic = true;
      symbol = ch.toUpperCase();
      i++;
    } else {
      if ((ch === 'C' && smiles[i + 1] === 'l') || (ch === 'B' && smiles[i + 1] === 'r')) {
        symbol = smiles.slice(i, i + 2);
        i += 2;
      } else {
        symbol = ch;
        i++;
      }
    }

    const meta = elementBySymbol(symbol);
    const atomicNum = meta ? meta.atomic_num : 6;
    const atomId = nextAtomId++;
    atoms.push({
      id: atomId,
      atomic_num: atomicNum,
      formal_charge: formalCharge,
      radical_electrons: 0,
      implicit_h: explicitBracketH ?? 0,
      lone_pairs: 0,
      is_aromatic: isAromatic,
      pos_2d: [atomId * 30, 0],
      pos_3d: null,
      partial_charge: 0,
    });

    if (prevAtomId !== null) {
      const prevAtom = atoms.find((a) => a.id === prevAtomId)!;
      const order = pendingOrder !== 1 ? pendingOrder : (prevAtom.is_aromatic && isAromatic ? 4 : 1);
      bonds.push({ id: nextBondId++, from: prevAtomId, to: atomId, order, stereo: 'None' });
      pendingOrder = 1;
    }

    // Add explicit H atoms for bracket atoms that specified H (e.g., [OH-], [BH4-], [AlH4-], [SH-])
    if (explicitBracketH && explicitBracketH > 0) {
      for (let h = 0; h < explicitBracketH; h++) {
        const hid = nextAtomId++;
        atoms.push({
          id: hid,
          atomic_num: 1,
          formal_charge: 0,
          radical_electrons: 0,
          implicit_h: 0,
          lone_pairs: 0,
          is_aromatic: false,
          pos_2d: [atomId * 30 + 10, 10],
          pos_3d: null,
          partial_charge: 0,
        });
        bonds.push({ id: nextBondId++, from: atomId, to: hid, order: 1, stereo: 'None' });
      }
    }

    prevAtomId = atomId;
  }

  const graph: ChemGraph = { id, name: id, atoms, bonds };
  perceiveImplicitHAndLonePairs(graph);
  return graph;
}

type ExpectedOutcome =
  | 'redox'
  | 'acid_base'
  | 'hydrolysis_quench'
  | 'kinetically_blocked'
  | 'no_reaction'
  | 'acyl_substitution'
  | 'sn2_substitution'
  | 'alkene_addition'
  | 'carbonyl_addition_reduction'
  | 'ionic_precipitation';

interface BenchCase {
  id: number;
  category: ExpectedOutcome;
  name: string;
  reactants: Array<{ title: string; smiles: string }>;
  solvent?: SandboxSolvent;
  tempK?: number;
}

const CASES: BenchCase[] = [
  { id: 101, category: 'redox', name: 'K2Cr2O7 + HI', reactants: [{ title: '重铬酸钾', smiles: '[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]' }, { title: '碘化氢', smiles: 'I' }], solvent: 'water' },
  { id: 102, category: 'redox', name: 'H2O2 + Na2SO3', reactants: [{ title: '过氧化氢', smiles: 'OO' }, { title: '亚硫酸钠', smiles: '[Na+].[Na+].[O-]S(=O)[O-]' }], solvent: 'water' },
  { id: 103, category: 'acid_base', name: 'Propanoic acid + KOH', reactants: [{ title: '丙酸', smiles: 'CCC(=O)O' }, { title: '氢氧化钾', smiles: '[K+].[OH-]' }], solvent: 'water' },
  { id: 104, category: 'acid_base', name: 'H2SO4 + Et3N', reactants: [{ title: '硫酸', smiles: 'OS(=O)(=O)O' }, { title: '三乙胺', smiles: 'CCN(CC)CC' }] },
  { id: 105, category: 'hydrolysis_quench', name: 'SiBr4 + H2O', reactants: [{ title: '四溴化硅', smiles: 'Br[Si](Br)(Br)Br' }, { title: '水', smiles: 'O' }] },
  { id: 106, category: 'hydrolysis_quench', name: 'SOCl2 + MeOH', reactants: [{ title: '氯化亚砜', smiles: 'O=S(Cl)Cl' }, { title: '甲醇', smiles: 'CO' }] },
  { id: 107, category: 'kinetically_blocked', name: 'Pentane + O2', reactants: [{ title: '正戊烷', smiles: 'CCCCC' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 108, category: 'kinetically_blocked', name: 'Cyclooctane + O2', reactants: [{ title: '环辛烷', smiles: 'C1CCCCCCC1' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 109, category: 'no_reaction', name: 'THF + NaOH', reactants: [{ title: '四氢呋喃', smiles: 'C1CCOC1' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }] },
  { id: 110, category: 'no_reaction', name: 'Benzene + KOH', reactants: [{ title: '苯', smiles: 'c1ccccc1' }, { title: '氢氧化钾', smiles: '[K+].[OH-]' }] },
  { id: 111, category: 'acyl_substitution', name: 'PhCOCl + Me2NH', reactants: [{ title: '苯甲酰氯', smiles: 'O=C(Cl)c1ccccc1' }, { title: '二甲胺', smiles: 'CNC' }] },
  { id: 112, category: 'acyl_substitution', name: 'Ac2O + MeOH', reactants: [{ title: '乙酸酐', smiles: 'CC(=O)OC(=O)C' }, { title: '甲醇', smiles: 'CO' }] },
  { id: 113, category: 'sn2_substitution', name: 'MeI + PhSNa', reactants: [{ title: '碘甲烷', smiles: 'CI' }, { title: '苯硫酚钠', smiles: '[Na+].[S-]c1ccccc1' }] },
  { id: 114, category: 'sn2_substitution', name: 'EtBr + NaCN', reactants: [{ title: '溴乙烷', smiles: 'CCBr' }, { title: '氰化钠', smiles: '[Na+].[C-]#N' }] },
  { id: 115, category: 'alkene_addition', name: '2-Pentene + Br2', reactants: [{ title: '2-戊烯', smiles: 'CCC=CC' }, { title: '液溴', smiles: 'BrBr' }] },
  { id: 116, category: 'alkene_addition', name: '1-Pentene + HCl', reactants: [{ title: '1-戊烯', smiles: 'CCCC=C' }, { title: '氯化氢', smiles: 'Cl' }] },
  { id: 117, category: 'carbonyl_addition_reduction', name: 'Propanal + NaBH4', reactants: [{ title: '丙醛', smiles: 'CCC=O' }, { title: '硼氢化钠', smiles: '[Na+].[BH4-]' }] },
  { id: 118, category: 'carbonyl_addition_reduction', name: 'Butanal + HCN', reactants: [{ title: '丁醛', smiles: 'CCCC=O' }, { title: '氢氰酸', smiles: 'C#N' }] },
  { id: 119, category: 'ionic_precipitation', name: 'Pb(NO3)2 + Na2SO4', reactants: [{ title: '硝酸铅', smiles: '[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]' }, { title: '硫酸钠', smiles: '[Na+].[Na+].[O-]S(=O)(=O)[O-]' }], solvent: 'water' },
  { id: 120, category: 'ionic_precipitation', name: 'AgNO3 + KCl', reactants: [{ title: '硝酸银', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '氯化钾', smiles: '[K+].[Cl-]' }], solvent: 'water' },
];

function makeNode(id: string, title: string, smiles: string): CanvasNode {
  const graph = parseSmilesToGraph(smiles, id);
  const summary = computeSummary(graph);
  return {
    id,
    title,
    x: 0,
    y: 0,
    graph,
    summary,
    notes: '',
    smiles,
  };
}

// Sanity check LiOH metal cation implicit_h fix
const liohNode = makeNode('lioh-check', '氢氧化锂', '[Li+].[OH-]');
console.log(`[Sanity] LiOH formula=${liohNode.summary.formula}, MW=${liohNode.summary.mol_weight?.toFixed(2) ?? JSON.stringify(liohNode.summary)}, Li implicit_h=${liohNode.graph.atoms[0].implicit_h}`);

function matchesExpected(expected: ExpectedOutcome, report: ReturnType<typeof evaluateMixtureReactivityLocal>): boolean {
  const classes = report.pathways.map((p) => p.reactionClass);
  const hasBlocked = report.pathways.some((p) => p.kinetics?.kineticVerdict === 'kinetically_blocked');
  const hasSpontaneous = report.pathways.some((p) => p.kinetics?.kineticVerdict !== 'kinetically_blocked');

  switch (expected) {
    case 'redox':
      return classes.includes('inorganic_redox_fast');
    case 'acid_base':
      return classes.includes('acid_base');
    case 'hydrolysis_quench':
      return classes.includes('hydrolysis_halide') || classes.includes('hydride_quench');
    case 'kinetically_blocked':
      return hasBlocked && !hasSpontaneous;
    case 'no_reaction':
      return !hasSpontaneous;
    case 'acyl_substitution':
      return classes.includes('acyl_substitution');
    case 'sn2_substitution':
      return classes.includes('sn2_nucleophilic');
    case 'alkene_addition':
      return classes.includes('alkene_electrophilic_addition');
    case 'carbonyl_addition_reduction':
      return classes.includes('carbonyl_reduction') || classes.includes('carbonyl_addition');
    case 'ionic_precipitation':
      return classes.includes('ionic_precipitation');
  }
}

let totalPass = 0;
const byCat: Record<string, { pass: number; total: number; fails: string[] }> = {};

for (const c of CASES) {
  if (!byCat[c.category]) byCat[c.category] = { pass: 0, total: 0, fails: [] };
  byCat[c.category].total++;
  const nodes = c.reactants.map((r, i) => makeNode(`n${c.id}_${i}`, r.title, r.smiles));
  const report = evaluateMixtureReactivityLocal(nodes, c.solvent ?? 'neat', c.tempK ?? 298.15);
  const ok = matchesExpected(c.category, report);
  if (ok) {
    totalPass++;
    byCat[c.category].pass++;
  } else {
    const got = report.pathways.map((p) => `${p.reactionClass}(${p.kinetics?.kineticVerdict ?? '?'})`).join(', ') || 'none';
    byCat[c.category].fails.push(`#${c.id} ${c.name} -> got: [${got}]`);
  }
}

console.log(`\n=== 20-Reaction Blind Holdout Generalization Test ===`);
console.log(`Total: ${totalPass}/${CASES.length} (${((totalPass / CASES.length) * 100).toFixed(1)}%)`);
for (const [cat, stat] of Object.entries(byCat)) {
  console.log(`\n[${cat}] ${stat.pass}/${stat.total}`);
  for (const f of stat.fails) {
    console.log(`  FAIL: ${f}`);
  }
}
