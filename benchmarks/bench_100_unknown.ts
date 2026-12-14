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
  // === 1. 无机/有机氧化还原 (10) ===
  { id: 1, category: 'redox', name: 'HNO3 + PCl3', reactants: [{ title: '浓硝酸', smiles: 'O=[N+]([O-])O' }, { title: '三氯化磷', smiles: 'ClP(Cl)Cl' }] },
  { id: 2, category: 'redox', name: 'H2O2 + HI', reactants: [{ title: '过氧化氢', smiles: 'OO' }, { title: '碘化氢', smiles: 'I' }], solvent: 'water' },
  { id: 3, category: 'redox', name: 'Cl2 + KBr', reactants: [{ title: '氯气', smiles: 'ClCl' }, { title: '溴化钾', smiles: '[K+].[Br-]' }], solvent: 'water' },
  { id: 4, category: 'redox', name: 'Cl2 + KI', reactants: [{ title: '氯气', smiles: 'ClCl' }, { title: '碘化钾', smiles: '[K+].[I-]' }], solvent: 'water' },
  { id: 5, category: 'redox', name: 'Br2 + KI', reactants: [{ title: '液溴', smiles: 'BrBr' }, { title: '碘化钾', smiles: '[K+].[I-]' }], solvent: 'water' },
  { id: 6, category: 'redox', name: 'H2O2 + PCl3', reactants: [{ title: '过氧化氢', smiles: 'OO' }, { title: '三氯化磷', smiles: 'ClP(Cl)Cl' }] },
  { id: 7, category: 'redox', name: 'Br2 + Na2SO3', reactants: [{ title: '液溴', smiles: 'BrBr' }, { title: '亚硫酸钠', smiles: '[Na+].[Na+].[O-]S(=O)[O-]' }], solvent: 'water' },
  { id: 8, category: 'redox', name: 'I2 + Na2S2O3', reactants: [{ title: '单质碘', smiles: 'II' }, { title: '硫代硫酸钠', smiles: '[Na+].[Na+].[O-]S(=O)(=S)[O-]' }], solvent: 'water' },
  { id: 9, category: 'redox', name: 'KMnO4 + FeSO4', reactants: [{ title: '高锰酸钾', smiles: '[K+].[O-][Mn](=O)(=O)=O' }, { title: '硫酸亚铁', smiles: '[Fe+2].[O-]S(=O)(=O)[O-]' }], solvent: 'water' },
  { id: 10, category: 'redox', name: 'HNO3 + Cu', reactants: [{ title: '浓硝酸', smiles: 'O=[N+]([O-])O' }, { title: '金属铜', smiles: '[Cu]' }] },

  // === 2. Brønsted 酸碱质子转移 (10) ===
  { id: 11, category: 'acid_base', name: 'CH3COOH + NaOH', reactants: [{ title: '乙酸', smiles: 'CC(=O)O' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], solvent: 'water' },
  { id: 12, category: 'acid_base', name: 'HCl + NH3', reactants: [{ title: '氯化氢', smiles: 'Cl' }, { title: '氨气', smiles: 'N' }] },
  { id: 13, category: 'acid_base', name: 'H2SO4 + KOH', reactants: [{ title: '硫酸', smiles: 'OS(=O)(=O)O' }, { title: '氢氧化钾', smiles: '[K+].[OH-]' }], solvent: 'water' },
  { id: 14, category: 'acid_base', name: 'PhCOOH + Et3N', reactants: [{ title: '苯甲酸', smiles: 'O=C(O)c1ccccc1' }, { title: '三乙胺', smiles: 'CCN(CC)CC' }] },
  { id: 15, category: 'acid_base', name: 'HCl + Pyridine', reactants: [{ title: '氯化氢', smiles: 'Cl' }, { title: '吡啶', smiles: 'c1ccncc1' }] },
  { id: 16, category: 'acid_base', name: 'HCOOH + NaHCO3', reactants: [{ title: '甲酸', smiles: 'O=CO' }, { title: '碳酸氢钠', smiles: '[Na+].OC(=O)[O-]' }], solvent: 'water' },
  { id: 17, category: 'acid_base', name: 'Phenol + NaOH', reactants: [{ title: '苯酚', smiles: 'Oc1ccccc1' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], solvent: 'water' },
  { id: 18, category: 'acid_base', name: 'CF3COOH + DBU', reactants: [{ title: '三氟乙酸', smiles: 'FC(F)(F)C(=O)O' }, { title: 'DBU', smiles: 'C1CCC2=NCCCN2CC1' }] },
  { id: 19, category: 'acid_base', name: 'HBr + MeNH2', reactants: [{ title: '溴化氢', smiles: 'Br' }, { title: '甲胺', smiles: 'CN' }] },
  { id: 20, category: 'acid_base', name: 'HNO3 + LiOH', reactants: [{ title: '硝酸', smiles: 'O=[N+]([O-])O' }, { title: '氢氧化锂', smiles: '[Li+].[OH-]' }], solvent: 'water' },

  // === 3. 水敏卤化物/强氢负离子水解与淬灭 (10) ===
  { id: 21, category: 'hydrolysis_quench', name: 'PCl3 + H2O', reactants: [{ title: '三氯化磷', smiles: 'ClP(Cl)Cl' }, { title: '水', smiles: 'O' }] },
  { id: 22, category: 'hydrolysis_quench', name: 'POCl3 + H2O', reactants: [{ title: '三氯氧磷', smiles: 'O=P(Cl)(Cl)Cl' }, { title: '水', smiles: 'O' }] },
  { id: 23, category: 'hydrolysis_quench', name: 'SOCl2 + H2O', reactants: [{ title: '氯化亚砜', smiles: 'O=S(Cl)Cl' }, { title: '水', smiles: 'O' }] },
  { id: 24, category: 'hydrolysis_quench', name: 'PCl5 + H2O', reactants: [{ title: '五氯化磷', smiles: 'ClP(Cl)(Cl)(Cl)Cl' }, { title: '水', smiles: 'O' }] },
  { id: 25, category: 'hydrolysis_quench', name: 'SiCl4 + H2O', reactants: [{ title: '四氯化硅', smiles: 'Cl[Si](Cl)(Cl)Cl' }, { title: '水', smiles: 'O' }] },
  { id: 26, category: 'hydrolysis_quench', name: 'CH3COCl + H2O', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '水', smiles: 'O' }] },
  { id: 27, category: 'hydrolysis_quench', name: 'LiAlH4 + H2O', reactants: [{ title: '四氢铝锂', smiles: '[Li+].[AlH4-]' }, { title: '水', smiles: 'O' }] },
  { id: 28, category: 'hydrolysis_quench', name: 'NaH + H2O', reactants: [{ title: '氢化钠', smiles: '[Na+].[H-]' }, { title: '水', smiles: 'O' }] },
  { id: 29, category: 'hydrolysis_quench', name: 'NaH + MeOH', reactants: [{ title: '氢化钠', smiles: '[Na+].[H-]' }, { title: '甲醇', smiles: 'CO' }] },
  { id: 30, category: 'hydrolysis_quench', name: 'SOCl2 + EtOH', reactants: [{ title: '氯化亚砜', smiles: 'O=S(Cl)Cl' }, { title: '乙醇', smiles: 'CCO' }] },

  // === 4. 热力学有利但 298 K 动力学阻滞 (10) ===
  { id: 31, category: 'kinetically_blocked', name: 'CH4 + O2', reactants: [{ title: '甲烷', smiles: 'C' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 32, category: 'kinetically_blocked', name: 'C2H6 + O2', reactants: [{ title: '乙烷', smiles: 'CC' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 33, category: 'kinetically_blocked', name: 'C3H8 + O2', reactants: [{ title: '丙烷', smiles: 'CCC' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 34, category: 'kinetically_blocked', name: 'Hexane + O2', reactants: [{ title: '正己烷', smiles: 'CCCCCC' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 35, category: 'kinetically_blocked', name: 'Cyclohexane + O2', reactants: [{ title: '环己烷', smiles: 'C1CCCCC1' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 36, category: 'kinetically_blocked', name: 'Benzene + O2', reactants: [{ title: '苯', smiles: 'c1ccccc1' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 37, category: 'kinetically_blocked', name: 'Toluene + O2', reactants: [{ title: '甲苯', smiles: 'Cc1ccccc1' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 38, category: 'kinetically_blocked', name: 'H2 + O2', reactants: [{ title: '氢气', smiles: '[H][H]' }, { title: '氧气', smiles: 'O=O' }] },
  { id: 39, category: 'kinetically_blocked', name: 'N2 + H2', reactants: [{ title: '氮气', smiles: 'N#N' }, { title: '氢气', smiles: '[H][H]' }] },
  { id: 40, category: 'kinetically_blocked', name: 'C2H4 + H2 (uncat)', reactants: [{ title: '乙烯', smiles: 'C=C' }, { title: '氢气', smiles: '[H][H]' }] },

  // === 5. 常温惰性 / 不反应体系 (10) ===
  { id: 41, category: 'no_reaction', name: 'DBU + LiOH', reactants: [{ title: '1,8-二氮杂二环[5.4.0]十一碳-7-烯', smiles: 'C1CCC2=NCCCN2CC1' }, { title: '氢氧化锂', smiles: '[Li+].[OH-]' }] },
  { id: 42, category: 'no_reaction', name: 'NaOH + KOH', reactants: [{ title: '氢氧化钠', smiles: '[Na+].[OH-]' }, { title: '氢氧化钾', smiles: '[K+].[OH-]' }] },
  { id: 43, category: 'no_reaction', name: 'Benzene + NaCl', reactants: [{ title: '苯', smiles: 'c1ccccc1' }, { title: '氯化钠', smiles: '[Na+].[Cl-]' }] },
  { id: 44, category: 'no_reaction', name: 'CH4 + H2O', reactants: [{ title: '甲烷', smiles: 'C' }, { title: '水', smiles: 'O' }] },
  { id: 45, category: 'no_reaction', name: 'Hexane + NaOH', reactants: [{ title: '正己烷', smiles: 'CCCCCC' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }] },
  { id: 46, category: 'no_reaction', name: 'Toluene + H2O', reactants: [{ title: '甲苯', smiles: 'Cc1ccccc1' }, { title: '水', smiles: 'O' }] },
  { id: 47, category: 'no_reaction', name: 'N2 + H2O', reactants: [{ title: '氮气', smiles: 'N#N' }, { title: '水', smiles: 'O' }] },
  { id: 48, category: 'no_reaction', name: 'CCl4 + NaCl', reactants: [{ title: '四氯化碳', smiles: 'ClC(Cl)(Cl)Cl' }, { title: '氯化钠', smiles: '[Na+].[Cl-]' }] },
  { id: 49, category: 'no_reaction', name: 'Et3N + NaOH', reactants: [{ title: '三乙胺', smiles: 'CCN(CC)CC' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }] },
  { id: 50, category: 'no_reaction', name: 'Pyridine + KOH', reactants: [{ title: '吡啶', smiles: 'c1ccncc1' }, { title: '氢氧化钾', smiles: '[K+].[OH-]' }] },

  // === 6. 亲核酰基取代 (10) ===
  { id: 51, category: 'acyl_substitution', name: 'AcCl + MeOH', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '甲醇', smiles: 'CO' }] },
  { id: 52, category: 'acyl_substitution', name: 'AcCl + EtNH2', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '乙胺', smiles: 'CCN' }] },
  { id: 53, category: 'acyl_substitution', name: 'BzCl + Aniline', reactants: [{ title: '苯甲酰氯', smiles: 'O=C(Cl)c1ccccc1' }, { title: '苯胺', smiles: 'Nc1ccccc1' }] },
  { id: 54, category: 'acyl_substitution', name: 'BzCl + EtOH', reactants: [{ title: '苯甲酰氯', smiles: 'O=C(Cl)c1ccccc1' }, { title: '乙醇', smiles: 'CCO' }] },
  { id: 55, category: 'acyl_substitution', name: 'Ac2O + MeNH2', reactants: [{ title: '乙酸酐', smiles: 'CC(=O)OC(=O)C' }, { title: '甲胺', smiles: 'CN' }] },
  { id: 56, category: 'acyl_substitution', name: 'Ac2O + EtOH', reactants: [{ title: '乙酸酐', smiles: 'CC(=O)OC(=O)C' }, { title: '乙醇', smiles: 'CCO' }] },
  { id: 57, category: 'acyl_substitution', name: 'Ac2O + Phenol', reactants: [{ title: '乙酸酐', smiles: 'CC(=O)OC(=O)C' }, { title: '苯酚', smiles: 'Oc1ccccc1' }] },
  { id: 58, category: 'acyl_substitution', name: 'PrCOCl + Me2NH', reactants: [{ title: '丙酰氯', smiles: 'CCC(=O)Cl' }, { title: '二甲胺', smiles: 'CNC' }] },
  { id: 59, category: 'acyl_substitution', name: 'AcCl + PhSH', reactants: [{ title: '乙酰氯', smiles: 'CC(=O)Cl' }, { title: '苯硫酚', smiles: 'Sc1ccccc1' }] },
  { id: 60, category: 'acyl_substitution', name: 'Ac2O + Aniline', reactants: [{ title: '乙酸酐', smiles: 'CC(=O)OC(=O)C' }, { title: '苯胺', smiles: 'Nc1ccccc1' }] },

  // === 7. SN2 亲核取代 (10) ===
  { id: 61, category: 'sn2_substitution', name: 'CH3I + NaCN', reactants: [{ title: '碘甲烷', smiles: 'CI' }, { title: '氰化钠', smiles: '[Na+].[C-]#N' }] },
  { id: 62, category: 'sn2_substitution', name: 'CH3Br + NaOH', reactants: [{ title: '溴甲烷', smiles: 'CBr' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }] },
  { id: 63, category: 'sn2_substitution', name: 'EtBr + NaSH', reactants: [{ title: '溴乙烷', smiles: 'CCBr' }, { title: '硫氢化钠', smiles: '[Na+].[SH-]' }] },
  { id: 64, category: 'sn2_substitution', name: 'PrBr + NaN3', reactants: [{ title: '1-溴丙烷', smiles: 'CCCBr' }, { title: '叠氮化钠', smiles: '[Na+].[N-]=[N+]=[N-]' }] },
  { id: 65, category: 'sn2_substitution', name: 'BnCl + NaCN', reactants: [{ title: '苄氯', smiles: 'ClCc1ccccc1' }, { title: '氰化钠', smiles: '[Na+].[C-]#N' }] },
  { id: 66, category: 'sn2_substitution', name: 'BnBr + MeONa', reactants: [{ title: '苄溴', smiles: 'BrCc1ccccc1' }, { title: '甲醇钠', smiles: '[Na+].C[O-]' }] },
  { id: 67, category: 'sn2_substitution', name: 'BuBr + NaI', reactants: [{ title: '1-溴丁烷', smiles: 'CCCCBr' }, { title: '碘化钠', smiles: '[Na+].[I-]' }] },
  { id: 68, category: 'sn2_substitution', name: 'AllylBr + NaCN', reactants: [{ title: '烯丙基溴', smiles: 'C=CCBr' }, { title: '氰化钠', smiles: '[Na+].[C-]#N' }] },
  { id: 69, category: 'sn2_substitution', name: 'CH3I + Me3N', reactants: [{ title: '碘甲烷', smiles: 'CI' }, { title: '三甲胺', smiles: 'CN(C)C' }] },
  { id: 70, category: 'sn2_substitution', name: 'EtI + EtSNa', reactants: [{ title: '碘乙烷', smiles: 'CCI' }, { title: '乙硫醇钠', smiles: '[Na+].CC[S-]' }] },

  // === 8. 烯烃亲电加成 (10) ===
  { id: 71, category: 'alkene_addition', name: 'Ethene + Br2', reactants: [{ title: '乙烯', smiles: 'C=C' }, { title: '液溴', smiles: 'BrBr' }] },
  { id: 72, category: 'alkene_addition', name: 'Propene + HBr', reactants: [{ title: '丙烯', smiles: 'CC=C' }, { title: '溴化氢', smiles: 'Br' }] },
  { id: 73, category: 'alkene_addition', name: 'Cyclohexene + Br2', reactants: [{ title: '环己烯', smiles: 'C1=CCCCC1' }, { title: '液溴', smiles: 'BrBr' }] },
  { id: 74, category: 'alkene_addition', name: 'Styrene + HBr', reactants: [{ title: '苯乙烯', smiles: 'C=Cc1ccccc1' }, { title: '溴化氢', smiles: 'Br' }] },
  { id: 75, category: 'alkene_addition', name: '1-Butene + Cl2', reactants: [{ title: '1-丁烯', smiles: 'CCC=C' }, { title: '氯气', smiles: 'ClCl' }] },
  { id: 76, category: 'alkene_addition', name: '2-Butene + HCl', reactants: [{ title: '2-丁烯', smiles: 'CC=CC' }, { title: '氯化氢', smiles: 'Cl' }] },
  { id: 77, category: 'alkene_addition', name: 'Isobutene + HBr', reactants: [{ title: '异丁烯', smiles: 'CC(C)=C' }, { title: '溴化氢', smiles: 'Br' }] },
  { id: 78, category: 'alkene_addition', name: '1-Hexene + Br2', reactants: [{ title: '1-己烯', smiles: 'CCCCC=C' }, { title: '液溴', smiles: 'BrBr' }] },
  { id: 79, category: 'alkene_addition', name: 'Cyclopentene + Cl2', reactants: [{ title: '环戊烯', smiles: 'C1=CCCC1' }, { title: '氯气', smiles: 'ClCl' }] },
  { id: 80, category: 'alkene_addition', name: 'Styrene + Br2', reactants: [{ title: '苯乙烯', smiles: 'C=Cc1ccccc1' }, { title: '液溴', smiles: 'BrBr' }] },

  // === 9. 羰基亲核加成 / 还原 (10) ===
  { id: 81, category: 'carbonyl_addition_reduction', name: 'Acetone + NaBH4', reactants: [{ title: '丙酮', smiles: 'CC(=O)C' }, { title: '硼氢化钠', smiles: '[Na+].[BH4-]' }] },
  { id: 82, category: 'carbonyl_addition_reduction', name: 'Benzaldehyde + NaBH4', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '硼氢化钠', smiles: '[Na+].[BH4-]' }] },
  { id: 83, category: 'carbonyl_addition_reduction', name: 'Cyclohexanone + NaBH4', reactants: [{ title: '环己酮', smiles: 'O=C1CCCCC1' }, { title: '硼氢化钠', smiles: '[Na+].[BH4-]' }] },
  { id: 84, category: 'carbonyl_addition_reduction', name: 'Acetaldehyde + LiAlH4', reactants: [{ title: '乙醛', smiles: 'CC=O' }, { title: '四氢铝锂', smiles: '[Li+].[AlH4-]' }] },
  { id: 85, category: 'carbonyl_addition_reduction', name: 'Acetophenone + NaBH4', reactants: [{ title: '苯乙酮', smiles: 'CC(=O)c1ccccc1' }, { title: '硼氢化钠', smiles: '[Na+].[BH4-]' }] },
  { id: 86, category: 'carbonyl_addition_reduction', name: 'Acetone + HCN', reactants: [{ title: '丙酮', smiles: 'CC(=O)C' }, { title: '氢氰酸', smiles: 'C#N' }] },
  { id: 87, category: 'carbonyl_addition_reduction', name: 'Benzaldehyde + HCN', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '氢氰酸', smiles: 'C#N' }] },
  { id: 88, category: 'carbonyl_addition_reduction', name: 'Benzaldehyde + MeNH2', reactants: [{ title: '苯甲醛', smiles: 'O=Cc1ccccc1' }, { title: '甲胺', smiles: 'CN' }] },
  { id: 89, category: 'carbonyl_addition_reduction', name: 'Propanal + EtNH2', reactants: [{ title: '丙醛', smiles: 'CCC=O' }, { title: '乙胺', smiles: 'CCN' }] },
  { id: 90, category: 'carbonyl_addition_reduction', name: 'Butanone + LiAlH4', reactants: [{ title: '丁酮', smiles: 'CCC(=O)C' }, { title: '四氢铝锂', smiles: '[Li+].[AlH4-]' }] },

  // === 10. 无机离子沉淀反应 (10) ===
  { id: 91, category: 'ionic_precipitation', name: 'AgNO3 + NaCl', reactants: [{ title: '硝酸银', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '氯化钠', smiles: '[Na+].[Cl-]' }], solvent: 'water' },
  { id: 92, category: 'ionic_precipitation', name: 'AgNO3 + KBr', reactants: [{ title: '硝酸银', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '溴化钾', smiles: '[K+].[Br-]' }], solvent: 'water' },
  { id: 93, category: 'ionic_precipitation', name: 'AgNO3 + KI', reactants: [{ title: '硝酸银', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '碘化钾', smiles: '[K+].[I-]' }], solvent: 'water' },
  { id: 94, category: 'ionic_precipitation', name: 'BaCl2 + Na2SO4', reactants: [{ title: '氯化钡', smiles: '[Ba+2].[Cl-].[Cl-]' }, { title: '硫酸钠', smiles: '[Na+].[Na+].[O-]S(=O)(=O)[O-]' }], solvent: 'water' },
  { id: 95, category: 'ionic_precipitation', name: 'Pb(NO3)2 + KI', reactants: [{ title: '硝酸铅', smiles: '[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]' }, { title: '碘化钾', smiles: '[K+].[I-]' }], solvent: 'water' },
  { id: 96, category: 'ionic_precipitation', name: 'CaCl2 + Na2CO3', reactants: [{ title: '氯化钙', smiles: '[Ca+2].[Cl-].[Cl-]' }, { title: '碳酸钠', smiles: '[Na+].[Na+].[O-]C(=O)[O-]' }], solvent: 'water' },
  { id: 97, category: 'ionic_precipitation', name: 'CuSO4 + NaOH', reactants: [{ title: '硫酸铜', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], solvent: 'water' },
  { id: 98, category: 'ionic_precipitation', name: 'FeCl3 + NaOH', reactants: [{ title: '氯化铁', smiles: '[Fe+3].[Cl-].[Cl-].[Cl-]' }, { title: '氢氧化钠', smiles: '[Na+].[OH-]' }], solvent: 'water' },
  { id: 99, category: 'ionic_precipitation', name: 'Ba(NO3)2 + K2SO4', reactants: [{ title: '硝酸钡', smiles: '[Ba+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]' }, { title: '硫酸钾', smiles: '[K+].[K+].[O-]S(=O)(=O)[O-]' }], solvent: 'water' },
  { id: 100, category: 'ionic_precipitation', name: 'AgNO3 + Na2CO3', reactants: [{ title: '硝酸银', smiles: '[Ag+].[O-][N+](=O)[O-]' }, { title: '碳酸钠', smiles: '[Na+].[Na+].[O-]C(=O)[O-]' }], solvent: 'water' },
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

console.log(`\n=== 100-Reaction Unknown-Reaction Benchmark ===`);
console.log(`Total: ${totalPass}/${CASES.length} (${((totalPass / CASES.length) * 100).toFixed(1)}%)`);
for (const [cat, stat] of Object.entries(byCat)) {
  console.log(`\n[${cat}] ${stat.pass}/${stat.total}`);
  for (const f of stat.fails) {
    console.log(`  FAIL: ${f}`);
  }
}
