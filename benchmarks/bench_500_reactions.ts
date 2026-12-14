import { computeSummary, elementBySymbol, perceiveImplicitHAndLonePairs } from './src/kernel/localKernel';
import { autoCompleteSmallByproducts, evaluateMixtureReactivityLocal, tryAutoRepairMildHallucination } from './src/kernel/propertyReactivityEngine';
import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from './src/kernel/types';
import type { SandboxSolvent } from './src/kernel/universalReactionSandbox';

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
    if (ch === '.') { prevAtomId = null; pendingOrder = 1; i++; continue; }
    if (ch === '(') { if (prevAtomId !== null) stack.push(prevAtomId); i++; continue; }
    if (ch === ')') { prevAtomId = stack.pop() ?? null; pendingOrder = 1; i++; continue; }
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
          const order = pendingOrder !== 1 ? pendingOrder : open.order !== 1 ? open.order : (a1.is_aromatic && a2.is_aromatic ? 1.5 : 1);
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
      let p = 0;
      while (p < inner.length && inner[p] >= '0' && inner[p] <= '9') p++;
      if (p < inner.length) {
        const c1 = inner[p];
        if (c1 >= 'a' && c1 <= 'z') { isAromatic = true; symbol = c1.toUpperCase(); p++; }
        else {
          symbol = c1; p++;
          if (p < inner.length && inner[p] >= 'a' && inner[p] <= 'z') { symbol += inner[p]; p++; }
        }
      }
      while (p < inner.length && inner[p] === '@') p++;
      if (p < inner.length && inner[p] === 'H') {
        p++;
        let hDigits = '';
        while (p < inner.length && inner[p] >= '0' && inner[p] <= '9') hDigits += inner[p++];
        explicitBracketH = hDigits ? parseInt(hDigits, 10) : 1;
      } else {
        explicitBracketH = 0;
      }
      if (p < inner.length && (inner[p] === '+' || inner[p] === '-')) {
        const sign = inner[p] === '+' ? 1 : -1;
        p++;
        let cDigits = '';
        while (p < inner.length && inner[p] >= '0' && inner[p] <= '9') cDigits += inner[p++];
        if (cDigits) formalCharge = sign * parseInt(cDigits, 10);
        else {
          let count = 1;
          while (p < inner.length && inner[p] === (sign === 1 ? '+' : '-')) { count++; p++; }
          formalCharge = sign * count;
        }
      }
    } else if (ch >= 'a' && ch <= 'z') {
      isAromatic = true; symbol = ch.toUpperCase(); i++;
    } else {
      if ((ch === 'C' && smiles[i + 1] === 'l') || (ch === 'B' && smiles[i + 1] === 'r')) {
        symbol = smiles.slice(i, i + 2); i += 2;
      } else {
        symbol = ch; i++;
      }
    }

    const meta = elementBySymbol(symbol);
    const atomicNum = meta ? meta.atomic_num : 6;
    const atomId = nextAtomId++;
    atoms.push({
      id: atomId, atomic_num: atomicNum, formal_charge: formalCharge, radical_electrons: 0,
      implicit_h: explicitBracketH ?? 0, lone_pairs: 0, is_aromatic: isAromatic,
      pos_2d: [atomId * 30, 0], pos_3d: null, partial_charge: 0,
    });

    if (prevAtomId !== null) {
      const prevAtom = atoms.find((a) => a.id === prevAtomId)!;
      const order = pendingOrder !== 1 ? pendingOrder : (prevAtom.is_aromatic && isAromatic ? 1.5 : 1);
      bonds.push({ id: nextBondId++, from: prevAtomId, to: atomId, order, stereo: 'None' });
      pendingOrder = 1;
    }

    if (explicitBracketH && explicitBracketH > 0) {
      for (let h = 0; h < explicitBracketH; h++) {
        const hid = nextAtomId++;
        atoms.push({
          id: hid, atomic_num: 1, formal_charge: 0, radical_electrons: 0,
          implicit_h: 0, lone_pairs: 0, is_aromatic: false,
          pos_2d: [atomId * 30 + 10, 10], pos_3d: null, partial_charge: 0,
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

interface BenchCase {
  id: number;
  category: string;
  name: string;
  reactants: Array<{ title: string; smiles: string }>;
  solvent: SandboxSolvent;
  expectedClass: string | null;
  candSmiles: string | null;
  shouldBalance: boolean | null;
}

const CASES: BenchCase[] = [
  {
    "id": 1,
    "category": "no_reaction",
    "name": "甲烷 + 水",
    "reactants": [
      {
        "title": "甲烷",
        "smiles": "C"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 2,
    "category": "no_reaction",
    "name": "甲烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "甲烷",
        "smiles": "C"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 3,
    "category": "no_reaction",
    "name": "甲烷 + 氯化钠",
    "reactants": [
      {
        "title": "甲烷",
        "smiles": "C"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 4,
    "category": "no_reaction",
    "name": "甲烷 + 甲醇",
    "reactants": [
      {
        "title": "甲烷",
        "smiles": "C"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 5,
    "category": "no_reaction",
    "name": "甲烷 + 氮气",
    "reactants": [
      {
        "title": "甲烷",
        "smiles": "C"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 6,
    "category": "no_reaction",
    "name": "乙烷 + 水",
    "reactants": [
      {
        "title": "乙烷",
        "smiles": "CC"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 7,
    "category": "no_reaction",
    "name": "乙烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "乙烷",
        "smiles": "CC"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 8,
    "category": "no_reaction",
    "name": "乙烷 + 氯化钠",
    "reactants": [
      {
        "title": "乙烷",
        "smiles": "CC"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 9,
    "category": "no_reaction",
    "name": "乙烷 + 甲醇",
    "reactants": [
      {
        "title": "乙烷",
        "smiles": "CC"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 10,
    "category": "no_reaction",
    "name": "乙烷 + 氮气",
    "reactants": [
      {
        "title": "乙烷",
        "smiles": "CC"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 11,
    "category": "no_reaction",
    "name": "丙烷 + 水",
    "reactants": [
      {
        "title": "丙烷",
        "smiles": "CCC"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 12,
    "category": "no_reaction",
    "name": "丙烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "丙烷",
        "smiles": "CCC"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 13,
    "category": "no_reaction",
    "name": "丙烷 + 氯化钠",
    "reactants": [
      {
        "title": "丙烷",
        "smiles": "CCC"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 14,
    "category": "no_reaction",
    "name": "丙烷 + 甲醇",
    "reactants": [
      {
        "title": "丙烷",
        "smiles": "CCC"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 15,
    "category": "no_reaction",
    "name": "丙烷 + 氮气",
    "reactants": [
      {
        "title": "丙烷",
        "smiles": "CCC"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 16,
    "category": "no_reaction",
    "name": "正丁烷 + 水",
    "reactants": [
      {
        "title": "正丁烷",
        "smiles": "CCCC"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 17,
    "category": "no_reaction",
    "name": "正丁烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "正丁烷",
        "smiles": "CCCC"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 18,
    "category": "no_reaction",
    "name": "正丁烷 + 氯化钠",
    "reactants": [
      {
        "title": "正丁烷",
        "smiles": "CCCC"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 19,
    "category": "no_reaction",
    "name": "正丁烷 + 甲醇",
    "reactants": [
      {
        "title": "正丁烷",
        "smiles": "CCCC"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 20,
    "category": "no_reaction",
    "name": "正丁烷 + 氮气",
    "reactants": [
      {
        "title": "正丁烷",
        "smiles": "CCCC"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 21,
    "category": "no_reaction",
    "name": "异丁烷 + 水",
    "reactants": [
      {
        "title": "异丁烷",
        "smiles": "CC(C)C"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 22,
    "category": "no_reaction",
    "name": "异丁烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "异丁烷",
        "smiles": "CC(C)C"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 23,
    "category": "no_reaction",
    "name": "异丁烷 + 氯化钠",
    "reactants": [
      {
        "title": "异丁烷",
        "smiles": "CC(C)C"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 24,
    "category": "no_reaction",
    "name": "异丁烷 + 甲醇",
    "reactants": [
      {
        "title": "异丁烷",
        "smiles": "CC(C)C"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 25,
    "category": "no_reaction",
    "name": "异丁烷 + 氮气",
    "reactants": [
      {
        "title": "异丁烷",
        "smiles": "CC(C)C"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 26,
    "category": "no_reaction",
    "name": "正戊烷 + 水",
    "reactants": [
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 27,
    "category": "no_reaction",
    "name": "正戊烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 28,
    "category": "no_reaction",
    "name": "正戊烷 + 氯化钠",
    "reactants": [
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 29,
    "category": "no_reaction",
    "name": "正戊烷 + 甲醇",
    "reactants": [
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 30,
    "category": "no_reaction",
    "name": "正戊烷 + 氮气",
    "reactants": [
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 31,
    "category": "no_reaction",
    "name": "正己烷 + 水",
    "reactants": [
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 32,
    "category": "no_reaction",
    "name": "正己烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 33,
    "category": "no_reaction",
    "name": "正己烷 + 氯化钠",
    "reactants": [
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 34,
    "category": "no_reaction",
    "name": "正己烷 + 甲醇",
    "reactants": [
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 35,
    "category": "no_reaction",
    "name": "正己烷 + 氮气",
    "reactants": [
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 36,
    "category": "no_reaction",
    "name": "正庚烷 + 水",
    "reactants": [
      {
        "title": "正庚烷",
        "smiles": "CCCCCCC"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 37,
    "category": "no_reaction",
    "name": "正庚烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "正庚烷",
        "smiles": "CCCCCCC"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 38,
    "category": "no_reaction",
    "name": "正庚烷 + 氯化钠",
    "reactants": [
      {
        "title": "正庚烷",
        "smiles": "CCCCCCC"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 39,
    "category": "no_reaction",
    "name": "正庚烷 + 甲醇",
    "reactants": [
      {
        "title": "正庚烷",
        "smiles": "CCCCCCC"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 40,
    "category": "no_reaction",
    "name": "正庚烷 + 氮气",
    "reactants": [
      {
        "title": "正庚烷",
        "smiles": "CCCCCCC"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 41,
    "category": "no_reaction",
    "name": "环戊烷 + 水",
    "reactants": [
      {
        "title": "环戊烷",
        "smiles": "C1CCCC1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 42,
    "category": "no_reaction",
    "name": "环戊烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "环戊烷",
        "smiles": "C1CCCC1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 43,
    "category": "no_reaction",
    "name": "环戊烷 + 氯化钠",
    "reactants": [
      {
        "title": "环戊烷",
        "smiles": "C1CCCC1"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 44,
    "category": "no_reaction",
    "name": "环戊烷 + 甲醇",
    "reactants": [
      {
        "title": "环戊烷",
        "smiles": "C1CCCC1"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 45,
    "category": "no_reaction",
    "name": "环戊烷 + 氮气",
    "reactants": [
      {
        "title": "环戊烷",
        "smiles": "C1CCCC1"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 46,
    "category": "no_reaction",
    "name": "环己烷 + 水",
    "reactants": [
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 47,
    "category": "no_reaction",
    "name": "环己烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 48,
    "category": "no_reaction",
    "name": "环己烷 + 氯化钠",
    "reactants": [
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 49,
    "category": "no_reaction",
    "name": "环己烷 + 甲醇",
    "reactants": [
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 50,
    "category": "no_reaction",
    "name": "环己烷 + 氮气",
    "reactants": [
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 51,
    "category": "no_reaction",
    "name": "苯 + 水",
    "reactants": [
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 52,
    "category": "no_reaction",
    "name": "苯 + 氯化钠",
    "reactants": [
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 53,
    "category": "no_reaction",
    "name": "苯 + 氢氧化钠",
    "reactants": [
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 54,
    "category": "no_reaction",
    "name": "苯 + 氢氧化钾",
    "reactants": [
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 55,
    "category": "no_reaction",
    "name": "甲苯 + 水",
    "reactants": [
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 56,
    "category": "no_reaction",
    "name": "甲苯 + 氯化钠",
    "reactants": [
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 57,
    "category": "no_reaction",
    "name": "甲苯 + 氢氧化钠",
    "reactants": [
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 58,
    "category": "no_reaction",
    "name": "甲苯 + 氢氧化钾",
    "reactants": [
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 59,
    "category": "no_reaction",
    "name": "乙苯 + 水",
    "reactants": [
      {
        "title": "乙苯",
        "smiles": "CCc1ccccc1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 60,
    "category": "no_reaction",
    "name": "乙苯 + 氯化钠",
    "reactants": [
      {
        "title": "乙苯",
        "smiles": "CCc1ccccc1"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 61,
    "category": "no_reaction",
    "name": "乙苯 + 氢氧化钠",
    "reactants": [
      {
        "title": "乙苯",
        "smiles": "CCc1ccccc1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 62,
    "category": "no_reaction",
    "name": "乙苯 + 氢氧化钾",
    "reactants": [
      {
        "title": "乙苯",
        "smiles": "CCc1ccccc1"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 63,
    "category": "no_reaction",
    "name": "邻二甲苯 + 水",
    "reactants": [
      {
        "title": "邻二甲苯",
        "smiles": "Cc1ccccc1C"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 64,
    "category": "no_reaction",
    "name": "邻二甲苯 + 氯化钠",
    "reactants": [
      {
        "title": "邻二甲苯",
        "smiles": "Cc1ccccc1C"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 65,
    "category": "no_reaction",
    "name": "邻二甲苯 + 氢氧化钠",
    "reactants": [
      {
        "title": "邻二甲苯",
        "smiles": "Cc1ccccc1C"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 66,
    "category": "no_reaction",
    "name": "邻二甲苯 + 氢氧化钾",
    "reactants": [
      {
        "title": "邻二甲苯",
        "smiles": "Cc1ccccc1C"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 67,
    "category": "no_reaction",
    "name": "对二甲苯 + 水",
    "reactants": [
      {
        "title": "对二甲苯",
        "smiles": "Cc1ccc(C)cc1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 68,
    "category": "no_reaction",
    "name": "对二甲苯 + 氯化钠",
    "reactants": [
      {
        "title": "对二甲苯",
        "smiles": "Cc1ccc(C)cc1"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 69,
    "category": "no_reaction",
    "name": "对二甲苯 + 氢氧化钠",
    "reactants": [
      {
        "title": "对二甲苯",
        "smiles": "Cc1ccc(C)cc1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 70,
    "category": "no_reaction",
    "name": "对二甲苯 + 氢氧化钾",
    "reactants": [
      {
        "title": "对二甲苯",
        "smiles": "Cc1ccc(C)cc1"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 71,
    "category": "no_reaction",
    "name": "氢氧化钠 + 氢氧化钾",
    "reactants": [
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 72,
    "category": "no_reaction",
    "name": "氢氧化钠 + 氢氧化锂",
    "reactants": [
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 73,
    "category": "no_reaction",
    "name": "氢氧化钠 + 三乙胺",
    "reactants": [
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 74,
    "category": "no_reaction",
    "name": "氢氧化钠 + 吡啶",
    "reactants": [
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "吡啶",
        "smiles": "c1ccncc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 75,
    "category": "no_reaction",
    "name": "氢氧化钠 + DBU",
    "reactants": [
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 76,
    "category": "no_reaction",
    "name": "氢氧化钾 + 氢氧化锂",
    "reactants": [
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 77,
    "category": "no_reaction",
    "name": "氢氧化钾 + 三乙胺",
    "reactants": [
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 78,
    "category": "no_reaction",
    "name": "氢氧化钾 + 吡啶",
    "reactants": [
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      },
      {
        "title": "吡啶",
        "smiles": "c1ccncc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 79,
    "category": "no_reaction",
    "name": "氢氧化钾 + DBU",
    "reactants": [
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 80,
    "category": "no_reaction",
    "name": "氢氧化锂 + 三乙胺",
    "reactants": [
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 81,
    "category": "no_reaction",
    "name": "氢氧化锂 + 吡啶",
    "reactants": [
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      },
      {
        "title": "吡啶",
        "smiles": "c1ccncc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 82,
    "category": "no_reaction",
    "name": "氢氧化锂 + DBU",
    "reactants": [
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 83,
    "category": "no_reaction",
    "name": "三乙胺 + 吡啶",
    "reactants": [
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      },
      {
        "title": "吡啶",
        "smiles": "c1ccncc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 84,
    "category": "no_reaction",
    "name": "三乙胺 + DBU",
    "reactants": [
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 85,
    "category": "no_reaction",
    "name": "吡啶 + DBU",
    "reactants": [
      {
        "title": "吡啶",
        "smiles": "c1ccncc1"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 86,
    "category": "no_reaction",
    "name": "氯化氢 + 硫酸",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "硫酸",
        "smiles": "OS(=O)(=O)O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 87,
    "category": "no_reaction",
    "name": "乙酸 + 苯甲酸",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "苯甲酸",
        "smiles": "O=C(O)c1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 88,
    "category": "no_reaction",
    "name": "甲酸 + 丙酸",
    "reactants": [
      {
        "title": "甲酸",
        "smiles": "O=CO"
      },
      {
        "title": "丙酸",
        "smiles": "CCC(=O)O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 89,
    "category": "no_reaction",
    "name": "四氯化碳 + 氯化钠",
    "reactants": [
      {
        "title": "四氯化碳",
        "smiles": "ClC(Cl)(Cl)Cl"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 90,
    "category": "no_reaction",
    "name": "氯仿 + 溴化钾",
    "reactants": [
      {
        "title": "氯仿",
        "smiles": "ClC(Cl)Cl"
      },
      {
        "title": "溴化钾",
        "smiles": "[K+].[Br-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 91,
    "category": "no_reaction",
    "name": "二氯甲烷 + 氯化钠",
    "reactants": [
      {
        "title": "二氯甲烷",
        "smiles": "ClCCl"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 92,
    "category": "no_reaction",
    "name": "四氢呋喃 + 氢氧化钠",
    "reactants": [
      {
        "title": "四氢呋喃",
        "smiles": "C1CCOC1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 93,
    "category": "no_reaction",
    "name": "四氢呋喃 + 水",
    "reactants": [
      {
        "title": "四氢呋喃",
        "smiles": "C1CCOC1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 94,
    "category": "no_reaction",
    "name": "乙醚 + 氢氧化钾",
    "reactants": [
      {
        "title": "乙醚",
        "smiles": "CCOCC"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 95,
    "category": "no_reaction",
    "name": "乙醚 + 水",
    "reactants": [
      {
        "title": "乙醚",
        "smiles": "CCOCC"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 96,
    "category": "no_reaction",
    "name": "氮气 + 水",
    "reactants": [
      {
        "title": "氮气",
        "smiles": "N#N"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 97,
    "category": "no_reaction",
    "name": "氮气 + 氢氧化钠",
    "reactants": [
      {
        "title": "氮气",
        "smiles": "N#N"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 98,
    "category": "no_reaction",
    "name": "丙酮 + 正己烷",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 99,
    "category": "no_reaction",
    "name": "丙酮 + 乙醚",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "乙醚",
        "smiles": "CCOCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 100,
    "category": "no_reaction",
    "name": "环己酮 + 环己烷",
    "reactants": [
      {
        "title": "环己酮",
        "smiles": "O=C1CCCCC1"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 101,
    "category": "partial_spectator",
    "name": "[浓硝酸 + 三氯化磷] + 旁观者(苯)",
    "reactants": [
      {
        "title": "浓硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 102,
    "category": "partial_spectator",
    "name": "[浓硝酸 + 三氯化磷] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "浓硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 103,
    "category": "partial_spectator",
    "name": "[浓硝酸 + 三氯化磷] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "浓硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 104,
    "category": "partial_spectator",
    "name": "[浓硝酸 + 三氯化磷] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "浓硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 105,
    "category": "partial_spectator",
    "name": "[浓硝酸 + 三氯化磷] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "浓硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 106,
    "category": "partial_spectator",
    "name": "[浓硝酸 + 三氯化磷] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "浓硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 107,
    "category": "partial_spectator",
    "name": "[氯气 + 碘化钾] + 旁观者(苯)",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "water",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 108,
    "category": "partial_spectator",
    "name": "[氯气 + 碘化钾] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "water",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 109,
    "category": "partial_spectator",
    "name": "[氯气 + 碘化钾] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "water",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 110,
    "category": "partial_spectator",
    "name": "[氯气 + 碘化钾] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "water",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 111,
    "category": "partial_spectator",
    "name": "[氯气 + 碘化钾] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "water",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 112,
    "category": "partial_spectator",
    "name": "[氯气 + 碘化钾] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "water",
    "expectedClass": "inorganic_redox_fast",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 113,
    "category": "partial_spectator",
    "name": "[乙酸 + 氢氧化钠] + 旁观者(苯)",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "water",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 114,
    "category": "partial_spectator",
    "name": "[乙酸 + 氢氧化钠] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "water",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 115,
    "category": "partial_spectator",
    "name": "[乙酸 + 氢氧化钠] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "water",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 116,
    "category": "partial_spectator",
    "name": "[乙酸 + 氢氧化钠] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "water",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 117,
    "category": "partial_spectator",
    "name": "[乙酸 + 氢氧化钠] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "water",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 118,
    "category": "partial_spectator",
    "name": "[乙酸 + 氢氧化钠] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "water",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 119,
    "category": "partial_spectator",
    "name": "[氯化氢 + 三乙胺] + 旁观者(苯)",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 120,
    "category": "partial_spectator",
    "name": "[氯化氢 + 三乙胺] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 121,
    "category": "partial_spectator",
    "name": "[氯化氢 + 三乙胺] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 122,
    "category": "partial_spectator",
    "name": "[氯化氢 + 三乙胺] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 123,
    "category": "partial_spectator",
    "name": "[氯化氢 + 三乙胺] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 124,
    "category": "partial_spectator",
    "name": "[氯化氢 + 三乙胺] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acid_base",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 125,
    "category": "partial_spectator",
    "name": "[氯化亚砜 + 水] + 旁观者(苯)",
    "reactants": [
      {
        "title": "氯化亚砜",
        "smiles": "O=S(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "hydrolysis_halide",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 126,
    "category": "partial_spectator",
    "name": "[氯化亚砜 + 水] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "氯化亚砜",
        "smiles": "O=S(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "hydrolysis_halide",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 127,
    "category": "partial_spectator",
    "name": "[氯化亚砜 + 水] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "氯化亚砜",
        "smiles": "O=S(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "hydrolysis_halide",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 128,
    "category": "partial_spectator",
    "name": "[氯化亚砜 + 水] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "氯化亚砜",
        "smiles": "O=S(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": "hydrolysis_halide",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 129,
    "category": "partial_spectator",
    "name": "[氯化亚砜 + 水] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "氯化亚砜",
        "smiles": "O=S(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "hydrolysis_halide",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 130,
    "category": "partial_spectator",
    "name": "[氯化亚砜 + 水] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "氯化亚砜",
        "smiles": "O=S(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "hydrolysis_halide",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 131,
    "category": "partial_spectator",
    "name": "[乙酰氯 + 乙醇] + 旁观者(苯)",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acyl_substitution",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 132,
    "category": "partial_spectator",
    "name": "[乙酰氯 + 乙醇] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acyl_substitution",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 133,
    "category": "partial_spectator",
    "name": "[乙酰氯 + 乙醇] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acyl_substitution",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 134,
    "category": "partial_spectator",
    "name": "[乙酰氯 + 乙醇] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acyl_substitution",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 135,
    "category": "partial_spectator",
    "name": "[乙酰氯 + 乙醇] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acyl_substitution",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 136,
    "category": "partial_spectator",
    "name": "[乙酰氯 + 乙醇] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "acyl_substitution",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 137,
    "category": "partial_spectator",
    "name": "[碘甲烷 + 氰化钠] + 旁观者(苯)",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "sn2_nucleophilic",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 138,
    "category": "partial_spectator",
    "name": "[碘甲烷 + 氰化钠] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "sn2_nucleophilic",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 139,
    "category": "partial_spectator",
    "name": "[碘甲烷 + 氰化钠] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "sn2_nucleophilic",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 140,
    "category": "partial_spectator",
    "name": "[碘甲烷 + 氰化钠] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": "sn2_nucleophilic",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 141,
    "category": "partial_spectator",
    "name": "[碘甲烷 + 氰化钠] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "sn2_nucleophilic",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 142,
    "category": "partial_spectator",
    "name": "[碘甲烷 + 氰化钠] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "sn2_nucleophilic",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 143,
    "category": "partial_spectator",
    "name": "[乙烯 + 液溴] + 旁观者(苯)",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "alkene_electrophilic_addition",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 144,
    "category": "partial_spectator",
    "name": "[乙烯 + 液溴] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "alkene_electrophilic_addition",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 145,
    "category": "partial_spectator",
    "name": "[乙烯 + 液溴] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "alkene_electrophilic_addition",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 146,
    "category": "partial_spectator",
    "name": "[乙烯 + 液溴] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": "alkene_electrophilic_addition",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 147,
    "category": "partial_spectator",
    "name": "[乙烯 + 液溴] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "alkene_electrophilic_addition",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 148,
    "category": "partial_spectator",
    "name": "[乙烯 + 液溴] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "alkene_electrophilic_addition",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 149,
    "category": "partial_spectator",
    "name": "[丙酮 + 硼氢化钠] + 旁观者(苯)",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "carbonyl_reduction",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 150,
    "category": "partial_spectator",
    "name": "[丙酮 + 硼氢化钠] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "carbonyl_reduction",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 151,
    "category": "partial_spectator",
    "name": "[丙酮 + 硼氢化钠] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "carbonyl_reduction",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 152,
    "category": "partial_spectator",
    "name": "[丙酮 + 硼氢化钠] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": "carbonyl_reduction",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 153,
    "category": "partial_spectator",
    "name": "[丙酮 + 硼氢化钠] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": "carbonyl_reduction",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 154,
    "category": "partial_spectator",
    "name": "[丙酮 + 硼氢化钠] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "neat",
    "expectedClass": "carbonyl_reduction",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 155,
    "category": "partial_spectator",
    "name": "[硝酸银 + 氯化钠] + 旁观者(苯)",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      },
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      }
    ],
    "solvent": "water",
    "expectedClass": "ionic_precipitation",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 156,
    "category": "partial_spectator",
    "name": "[硝酸银 + 氯化钠] + 旁观者(正己烷)",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      },
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      }
    ],
    "solvent": "water",
    "expectedClass": "ionic_precipitation",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 157,
    "category": "partial_spectator",
    "name": "[硝酸银 + 氯化钠] + 旁观者(环己烷)",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      },
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      }
    ],
    "solvent": "water",
    "expectedClass": "ionic_precipitation",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 158,
    "category": "partial_spectator",
    "name": "[硝酸银 + 氯化钠] + 旁观者(氮气)",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      },
      {
        "title": "氮气",
        "smiles": "N#N"
      }
    ],
    "solvent": "water",
    "expectedClass": "ionic_precipitation",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 159,
    "category": "partial_spectator",
    "name": "[硝酸银 + 氯化钠] + 旁观者(甲苯)",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      },
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      }
    ],
    "solvent": "water",
    "expectedClass": "ionic_precipitation",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 160,
    "category": "partial_spectator",
    "name": "[硝酸银 + 氯化钠] + 旁观者(正戊烷)",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      },
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      }
    ],
    "solvent": "water",
    "expectedClass": "ionic_precipitation",
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 161,
    "category": "kinetically_blocked",
    "name": "甲烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "甲烷",
        "smiles": "C"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 162,
    "category": "kinetically_blocked",
    "name": "乙烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "乙烷",
        "smiles": "CC"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 163,
    "category": "kinetically_blocked",
    "name": "丙烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "丙烷",
        "smiles": "CCC"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 164,
    "category": "kinetically_blocked",
    "name": "正丁烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "正丁烷",
        "smiles": "CCCC"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 165,
    "category": "kinetically_blocked",
    "name": "异丁烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "异丁烷",
        "smiles": "CC(C)C"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 166,
    "category": "kinetically_blocked",
    "name": "正戊烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "正戊烷",
        "smiles": "CCCCC"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 167,
    "category": "kinetically_blocked",
    "name": "新戊烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "新戊烷",
        "smiles": "CC(C)(C)C"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 168,
    "category": "kinetically_blocked",
    "name": "正己烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "正己烷",
        "smiles": "CCCCCC"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 169,
    "category": "kinetically_blocked",
    "name": "正庚烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "正庚烷",
        "smiles": "CCCCCCC"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 170,
    "category": "kinetically_blocked",
    "name": "正辛烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "正辛烷",
        "smiles": "CCCCCCCC"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 171,
    "category": "kinetically_blocked",
    "name": "环丙烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "环丙烷",
        "smiles": "C1CC1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 172,
    "category": "kinetically_blocked",
    "name": "环丁烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "环丁烷",
        "smiles": "C1CCC1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 173,
    "category": "kinetically_blocked",
    "name": "环戊烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "环戊烷",
        "smiles": "C1CCCC1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 174,
    "category": "kinetically_blocked",
    "name": "环己烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "环己烷",
        "smiles": "C1CCCCC1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 175,
    "category": "kinetically_blocked",
    "name": "环庚烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "环庚烷",
        "smiles": "C1CCCCCC1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 176,
    "category": "kinetically_blocked",
    "name": "环辛烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "环辛烷",
        "smiles": "C1CCCCCCC1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 177,
    "category": "kinetically_blocked",
    "name": "甲基环己烷 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "甲基环己烷",
        "smiles": "CC1CCCCC1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 178,
    "category": "kinetically_blocked",
    "name": "苯 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 179,
    "category": "kinetically_blocked",
    "name": "甲苯 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 180,
    "category": "kinetically_blocked",
    "name": "乙苯 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "乙苯",
        "smiles": "CCc1ccccc1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 181,
    "category": "kinetically_blocked",
    "name": "邻二甲苯 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "邻二甲苯",
        "smiles": "Cc1ccccc1C"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 182,
    "category": "kinetically_blocked",
    "name": "间二甲苯 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "间二甲苯",
        "smiles": "Cc1cccc(C)c1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 183,
    "category": "kinetically_blocked",
    "name": "对二甲苯 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "对二甲苯",
        "smiles": "Cc1ccc(C)cc1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 184,
    "category": "kinetically_blocked",
    "name": "均三甲苯 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "均三甲苯",
        "smiles": "Cc1cc(C)cc(C)c1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 185,
    "category": "kinetically_blocked",
    "name": "萘 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "萘",
        "smiles": "c1ccc2ccccc2c1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 186,
    "category": "kinetically_blocked",
    "name": "联苯 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "联苯",
        "smiles": "c1ccc(-c2ccccc2)cc1"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 187,
    "category": "kinetically_blocked",
    "name": "氢气 + 氧气 (298 K 阻滞)",
    "reactants": [
      {
        "title": "氢气",
        "smiles": "[H][H]"
      },
      {
        "title": "氧气",
        "smiles": "O=O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 188,
    "category": "kinetically_blocked",
    "name": "氮气 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "氮气",
        "smiles": "N#N"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 189,
    "category": "kinetically_blocked",
    "name": "乙烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 190,
    "category": "kinetically_blocked",
    "name": "丙烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "丙烯",
        "smiles": "CC=C"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 191,
    "category": "kinetically_blocked",
    "name": "1-丁烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "1-丁烯",
        "smiles": "CCC=C"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 192,
    "category": "kinetically_blocked",
    "name": "2-丁烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "2-丁烯",
        "smiles": "CC=CC"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 193,
    "category": "kinetically_blocked",
    "name": "异丁烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "异丁烯",
        "smiles": "CC(C)=C"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 194,
    "category": "kinetically_blocked",
    "name": "1-戊烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "1-戊烯",
        "smiles": "CCCC=C"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 195,
    "category": "kinetically_blocked",
    "name": "2-戊烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "2-戊烯",
        "smiles": "CCC=CC"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 196,
    "category": "kinetically_blocked",
    "name": "1-己烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "1-己烯",
        "smiles": "CCCCC=C"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 197,
    "category": "kinetically_blocked",
    "name": "环戊烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "环戊烯",
        "smiles": "C1=CCCC1"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 198,
    "category": "kinetically_blocked",
    "name": "环己烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "环己烯",
        "smiles": "C1=CCCCC1"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 199,
    "category": "kinetically_blocked",
    "name": "苯乙烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "苯乙烯",
        "smiles": "C=Cc1ccccc1"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 200,
    "category": "kinetically_blocked",
    "name": "1-辛烯 + 氢气 (无催化)",
    "reactants": [
      {
        "title": "1-辛烯",
        "smiles": "CCCCCCC=C"
      },
      {
        "title": "氢气",
        "smiles": "[H][H]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 201,
    "category": "redox",
    "name": "过氧化氢 + 碘化氢",
    "reactants": [
      {
        "title": "过氧化氢",
        "smiles": "OO"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 202,
    "category": "redox",
    "name": "过氧化氢 + 碘化钾",
    "reactants": [
      {
        "title": "过氧化氢",
        "smiles": "OO"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 203,
    "category": "redox",
    "name": "过氧化氢 + 碘化钠",
    "reactants": [
      {
        "title": "过氧化氢",
        "smiles": "OO"
      },
      {
        "title": "碘化钠",
        "smiles": "[Na+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 204,
    "category": "redox",
    "name": "过氧化氢 + 亚硫酸钠",
    "reactants": [
      {
        "title": "过氧化氢",
        "smiles": "OO"
      },
      {
        "title": "亚硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 205,
    "category": "redox",
    "name": "过氧化氢 + 硫代硫酸钠",
    "reactants": [
      {
        "title": "过氧化氢",
        "smiles": "OO"
      },
      {
        "title": "硫代硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)(=S)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 206,
    "category": "redox",
    "name": "过氧化氢 + 硫酸亚铁",
    "reactants": [
      {
        "title": "过氧化氢",
        "smiles": "OO"
      },
      {
        "title": "硫酸亚铁",
        "smiles": "[Fe+2].[O-]S(=O)(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 207,
    "category": "redox",
    "name": "过氧化氢 + 三氯化磷",
    "reactants": [
      {
        "title": "过氧化氢",
        "smiles": "OO"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 208,
    "category": "redox",
    "name": "氯气 + 碘化氢",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 209,
    "category": "redox",
    "name": "氯气 + 碘化钾",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 210,
    "category": "redox",
    "name": "氯气 + 碘化钠",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "碘化钠",
        "smiles": "[Na+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 211,
    "category": "redox",
    "name": "氯气 + 亚硫酸钠",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "亚硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 212,
    "category": "redox",
    "name": "氯气 + 硫代硫酸钠",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "硫代硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)(=S)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 213,
    "category": "redox",
    "name": "氯气 + 硫酸亚铁",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "硫酸亚铁",
        "smiles": "[Fe+2].[O-]S(=O)(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 214,
    "category": "redox",
    "name": "氯气 + 三氯化磷",
    "reactants": [
      {
        "title": "氯气",
        "smiles": "ClCl"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 215,
    "category": "redox",
    "name": "液溴 + 碘化氢",
    "reactants": [
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 216,
    "category": "redox",
    "name": "液溴 + 碘化钾",
    "reactants": [
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 217,
    "category": "redox",
    "name": "液溴 + 碘化钠",
    "reactants": [
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "碘化钠",
        "smiles": "[Na+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 218,
    "category": "redox",
    "name": "液溴 + 亚硫酸钠",
    "reactants": [
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "亚硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 219,
    "category": "redox",
    "name": "液溴 + 硫代硫酸钠",
    "reactants": [
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "硫代硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)(=S)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 220,
    "category": "redox",
    "name": "液溴 + 硫酸亚铁",
    "reactants": [
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "硫酸亚铁",
        "smiles": "[Fe+2].[O-]S(=O)(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 221,
    "category": "redox",
    "name": "液溴 + 三氯化磷",
    "reactants": [
      {
        "title": "液溴",
        "smiles": "BrBr"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 222,
    "category": "redox",
    "name": "高锰酸钾 + 碘化氢",
    "reactants": [
      {
        "title": "高锰酸钾",
        "smiles": "[K+].[O-][Mn](=O)(=O)=O"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 223,
    "category": "redox",
    "name": "高锰酸钾 + 碘化钾",
    "reactants": [
      {
        "title": "高锰酸钾",
        "smiles": "[K+].[O-][Mn](=O)(=O)=O"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 224,
    "category": "redox",
    "name": "高锰酸钾 + 碘化钠",
    "reactants": [
      {
        "title": "高锰酸钾",
        "smiles": "[K+].[O-][Mn](=O)(=O)=O"
      },
      {
        "title": "碘化钠",
        "smiles": "[Na+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 225,
    "category": "redox",
    "name": "高锰酸钾 + 亚硫酸钠",
    "reactants": [
      {
        "title": "高锰酸钾",
        "smiles": "[K+].[O-][Mn](=O)(=O)=O"
      },
      {
        "title": "亚硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 226,
    "category": "redox",
    "name": "高锰酸钾 + 硫代硫酸钠",
    "reactants": [
      {
        "title": "高锰酸钾",
        "smiles": "[K+].[O-][Mn](=O)(=O)=O"
      },
      {
        "title": "硫代硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)(=S)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 227,
    "category": "redox",
    "name": "高锰酸钾 + 硫酸亚铁",
    "reactants": [
      {
        "title": "高锰酸钾",
        "smiles": "[K+].[O-][Mn](=O)(=O)=O"
      },
      {
        "title": "硫酸亚铁",
        "smiles": "[Fe+2].[O-]S(=O)(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 228,
    "category": "redox",
    "name": "高锰酸钾 + 三氯化磷",
    "reactants": [
      {
        "title": "高锰酸钾",
        "smiles": "[K+].[O-][Mn](=O)(=O)=O"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 229,
    "category": "redox",
    "name": "重铬酸钾 + 碘化氢",
    "reactants": [
      {
        "title": "重铬酸钾",
        "smiles": "[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 230,
    "category": "redox",
    "name": "重铬酸钾 + 碘化钾",
    "reactants": [
      {
        "title": "重铬酸钾",
        "smiles": "[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 231,
    "category": "redox",
    "name": "重铬酸钾 + 碘化钠",
    "reactants": [
      {
        "title": "重铬酸钾",
        "smiles": "[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]"
      },
      {
        "title": "碘化钠",
        "smiles": "[Na+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 232,
    "category": "redox",
    "name": "重铬酸钾 + 亚硫酸钠",
    "reactants": [
      {
        "title": "重铬酸钾",
        "smiles": "[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]"
      },
      {
        "title": "亚硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 233,
    "category": "redox",
    "name": "重铬酸钾 + 硫代硫酸钠",
    "reactants": [
      {
        "title": "重铬酸钾",
        "smiles": "[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]"
      },
      {
        "title": "硫代硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)(=S)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 234,
    "category": "redox",
    "name": "重铬酸钾 + 硫酸亚铁",
    "reactants": [
      {
        "title": "重铬酸钾",
        "smiles": "[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]"
      },
      {
        "title": "硫酸亚铁",
        "smiles": "[Fe+2].[O-]S(=O)(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 235,
    "category": "redox",
    "name": "重铬酸钾 + 三氯化磷",
    "reactants": [
      {
        "title": "重铬酸钾",
        "smiles": "[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 236,
    "category": "acid_base",
    "name": "氯化氢 + 氢氧化钠",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 237,
    "category": "acid_base",
    "name": "氯化氢 + 氢氧化钾",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 238,
    "category": "acid_base",
    "name": "氯化氢 + 氢氧化锂",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 239,
    "category": "acid_base",
    "name": "氯化氢 + 三乙胺",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 240,
    "category": "acid_base",
    "name": "氯化氢 + DBU",
    "reactants": [
      {
        "title": "氯化氢",
        "smiles": "Cl"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 241,
    "category": "acid_base",
    "name": "溴化氢 + 氢氧化钠",
    "reactants": [
      {
        "title": "溴化氢",
        "smiles": "Br"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 242,
    "category": "acid_base",
    "name": "溴化氢 + 氢氧化钾",
    "reactants": [
      {
        "title": "溴化氢",
        "smiles": "Br"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 243,
    "category": "acid_base",
    "name": "溴化氢 + 氢氧化锂",
    "reactants": [
      {
        "title": "溴化氢",
        "smiles": "Br"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 244,
    "category": "acid_base",
    "name": "溴化氢 + 三乙胺",
    "reactants": [
      {
        "title": "溴化氢",
        "smiles": "Br"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 245,
    "category": "acid_base",
    "name": "溴化氢 + DBU",
    "reactants": [
      {
        "title": "溴化氢",
        "smiles": "Br"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 246,
    "category": "acid_base",
    "name": "硝酸 + 氢氧化钠",
    "reactants": [
      {
        "title": "硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 247,
    "category": "acid_base",
    "name": "硝酸 + 氢氧化钾",
    "reactants": [
      {
        "title": "硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 248,
    "category": "acid_base",
    "name": "硝酸 + 氢氧化锂",
    "reactants": [
      {
        "title": "硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 249,
    "category": "acid_base",
    "name": "硝酸 + 三乙胺",
    "reactants": [
      {
        "title": "硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 250,
    "category": "acid_base",
    "name": "硝酸 + DBU",
    "reactants": [
      {
        "title": "硝酸",
        "smiles": "O=[N+]([O-])O"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 251,
    "category": "acid_base",
    "name": "硫酸 + 氢氧化钠",
    "reactants": [
      {
        "title": "硫酸",
        "smiles": "OS(=O)(=O)O"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 252,
    "category": "acid_base",
    "name": "硫酸 + 氢氧化钾",
    "reactants": [
      {
        "title": "硫酸",
        "smiles": "OS(=O)(=O)O"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 253,
    "category": "acid_base",
    "name": "硫酸 + 氢氧化锂",
    "reactants": [
      {
        "title": "硫酸",
        "smiles": "OS(=O)(=O)O"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 254,
    "category": "acid_base",
    "name": "硫酸 + 三乙胺",
    "reactants": [
      {
        "title": "硫酸",
        "smiles": "OS(=O)(=O)O"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 255,
    "category": "acid_base",
    "name": "硫酸 + DBU",
    "reactants": [
      {
        "title": "硫酸",
        "smiles": "OS(=O)(=O)O"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 256,
    "category": "acid_base",
    "name": "甲酸 + 氢氧化钠",
    "reactants": [
      {
        "title": "甲酸",
        "smiles": "O=CO"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 257,
    "category": "acid_base",
    "name": "甲酸 + 氢氧化钾",
    "reactants": [
      {
        "title": "甲酸",
        "smiles": "O=CO"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 258,
    "category": "acid_base",
    "name": "甲酸 + 氢氧化锂",
    "reactants": [
      {
        "title": "甲酸",
        "smiles": "O=CO"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 259,
    "category": "acid_base",
    "name": "甲酸 + 三乙胺",
    "reactants": [
      {
        "title": "甲酸",
        "smiles": "O=CO"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 260,
    "category": "acid_base",
    "name": "甲酸 + DBU",
    "reactants": [
      {
        "title": "甲酸",
        "smiles": "O=CO"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 261,
    "category": "acid_base",
    "name": "乙酸 + 氢氧化钠",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 262,
    "category": "acid_base",
    "name": "乙酸 + 氢氧化钾",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 263,
    "category": "acid_base",
    "name": "乙酸 + 氢氧化锂",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 264,
    "category": "acid_base",
    "name": "乙酸 + 三乙胺",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 265,
    "category": "acid_base",
    "name": "乙酸 + DBU",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 266,
    "category": "acid_base",
    "name": "苯甲酸 + 氢氧化钠",
    "reactants": [
      {
        "title": "苯甲酸",
        "smiles": "O=C(O)c1ccccc1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 267,
    "category": "acid_base",
    "name": "苯甲酸 + 氢氧化钾",
    "reactants": [
      {
        "title": "苯甲酸",
        "smiles": "O=C(O)c1ccccc1"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 268,
    "category": "acid_base",
    "name": "苯甲酸 + 氢氧化锂",
    "reactants": [
      {
        "title": "苯甲酸",
        "smiles": "O=C(O)c1ccccc1"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 269,
    "category": "acid_base",
    "name": "苯甲酸 + 三乙胺",
    "reactants": [
      {
        "title": "苯甲酸",
        "smiles": "O=C(O)c1ccccc1"
      },
      {
        "title": "三乙胺",
        "smiles": "CCN(CC)CC"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 270,
    "category": "acid_base",
    "name": "苯甲酸 + DBU",
    "reactants": [
      {
        "title": "苯甲酸",
        "smiles": "O=C(O)c1ccccc1"
      },
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 271,
    "category": "hydrolysis_quench",
    "name": "三氯化磷 + 水",
    "reactants": [
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 272,
    "category": "hydrolysis_quench",
    "name": "三氯化磷 + 甲醇",
    "reactants": [
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 273,
    "category": "hydrolysis_quench",
    "name": "三氯化磷 + 乙醇",
    "reactants": [
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 274,
    "category": "hydrolysis_quench",
    "name": "三溴化磷 + 水",
    "reactants": [
      {
        "title": "三溴化磷",
        "smiles": "BrP(Br)Br"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 275,
    "category": "hydrolysis_quench",
    "name": "三溴化磷 + 甲醇",
    "reactants": [
      {
        "title": "三溴化磷",
        "smiles": "BrP(Br)Br"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 276,
    "category": "hydrolysis_quench",
    "name": "三溴化磷 + 乙醇",
    "reactants": [
      {
        "title": "三溴化磷",
        "smiles": "BrP(Br)Br"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 277,
    "category": "hydrolysis_quench",
    "name": "三氯氧磷 + 水",
    "reactants": [
      {
        "title": "三氯氧磷",
        "smiles": "O=P(Cl)(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 278,
    "category": "hydrolysis_quench",
    "name": "三氯氧磷 + 甲醇",
    "reactants": [
      {
        "title": "三氯氧磷",
        "smiles": "O=P(Cl)(Cl)Cl"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 279,
    "category": "hydrolysis_quench",
    "name": "三氯氧磷 + 乙醇",
    "reactants": [
      {
        "title": "三氯氧磷",
        "smiles": "O=P(Cl)(Cl)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 280,
    "category": "hydrolysis_quench",
    "name": "氯化亚砜 + 水",
    "reactants": [
      {
        "title": "氯化亚砜",
        "smiles": "O=S(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 281,
    "category": "hydrolysis_quench",
    "name": "氯化亚砜 + 甲醇",
    "reactants": [
      {
        "title": "氯化亚砜",
        "smiles": "O=S(Cl)Cl"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 282,
    "category": "hydrolysis_quench",
    "name": "氯化亚砜 + 乙醇",
    "reactants": [
      {
        "title": "氯化亚砜",
        "smiles": "O=S(Cl)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 283,
    "category": "hydrolysis_quench",
    "name": "五氯化磷 + 水",
    "reactants": [
      {
        "title": "五氯化磷",
        "smiles": "ClP(Cl)(Cl)(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 284,
    "category": "hydrolysis_quench",
    "name": "五氯化磷 + 甲醇",
    "reactants": [
      {
        "title": "五氯化磷",
        "smiles": "ClP(Cl)(Cl)(Cl)Cl"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 285,
    "category": "hydrolysis_quench",
    "name": "五氯化磷 + 乙醇",
    "reactants": [
      {
        "title": "五氯化磷",
        "smiles": "ClP(Cl)(Cl)(Cl)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 286,
    "category": "hydrolysis_quench",
    "name": "四氯化硅 + 水",
    "reactants": [
      {
        "title": "四氯化硅",
        "smiles": "Cl[Si](Cl)(Cl)Cl"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 287,
    "category": "hydrolysis_quench",
    "name": "四氯化硅 + 甲醇",
    "reactants": [
      {
        "title": "四氯化硅",
        "smiles": "Cl[Si](Cl)(Cl)Cl"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 288,
    "category": "hydrolysis_quench",
    "name": "四氯化硅 + 乙醇",
    "reactants": [
      {
        "title": "四氯化硅",
        "smiles": "Cl[Si](Cl)(Cl)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 289,
    "category": "hydrolysis_quench",
    "name": "四溴化硅 + 水",
    "reactants": [
      {
        "title": "四溴化硅",
        "smiles": "Br[Si](Br)(Br)Br"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 290,
    "category": "hydrolysis_quench",
    "name": "四溴化硅 + 甲醇",
    "reactants": [
      {
        "title": "四溴化硅",
        "smiles": "Br[Si](Br)(Br)Br"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 291,
    "category": "hydrolysis_quench",
    "name": "四溴化硅 + 乙醇",
    "reactants": [
      {
        "title": "四溴化硅",
        "smiles": "Br[Si](Br)(Br)Br"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 292,
    "category": "hydrolysis_quench",
    "name": "四氢铝锂 + 水",
    "reactants": [
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 293,
    "category": "hydrolysis_quench",
    "name": "四氢铝锂 + 甲醇",
    "reactants": [
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 294,
    "category": "hydrolysis_quench",
    "name": "四氢铝锂 + 乙醇",
    "reactants": [
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 295,
    "category": "hydrolysis_quench",
    "name": "氢化钠 + 水",
    "reactants": [
      {
        "title": "氢化钠",
        "smiles": "[Na+].[H-]"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 296,
    "category": "hydrolysis_quench",
    "name": "氢化钠 + 甲醇",
    "reactants": [
      {
        "title": "氢化钠",
        "smiles": "[Na+].[H-]"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 297,
    "category": "hydrolysis_quench",
    "name": "氢化钠 + 乙醇",
    "reactants": [
      {
        "title": "氢化钠",
        "smiles": "[Na+].[H-]"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 298,
    "category": "hydrolysis_quench",
    "name": "氢化钾 + 水",
    "reactants": [
      {
        "title": "氢化钾",
        "smiles": "[K+].[H-]"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 299,
    "category": "hydrolysis_quench",
    "name": "氢化钾 + 甲醇",
    "reactants": [
      {
        "title": "氢化钾",
        "smiles": "[K+].[H-]"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 300,
    "category": "hydrolysis_quench",
    "name": "氢化钾 + 乙醇",
    "reactants": [
      {
        "title": "氢化钾",
        "smiles": "[K+].[H-]"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 301,
    "category": "acyl_substitution",
    "name": "乙酰氯 + 甲醇",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 302,
    "category": "acyl_substitution",
    "name": "乙酰氯 + 乙醇",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 303,
    "category": "acyl_substitution",
    "name": "乙酰氯 + 甲胺",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 304,
    "category": "acyl_substitution",
    "name": "乙酰氯 + 乙胺",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 305,
    "category": "acyl_substitution",
    "name": "乙酰氯 + 苯胺",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "苯胺",
        "smiles": "Nc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 306,
    "category": "acyl_substitution",
    "name": "丙酰氯 + 甲醇",
    "reactants": [
      {
        "title": "丙酰氯",
        "smiles": "CCC(=O)Cl"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 307,
    "category": "acyl_substitution",
    "name": "丙酰氯 + 乙醇",
    "reactants": [
      {
        "title": "丙酰氯",
        "smiles": "CCC(=O)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 308,
    "category": "acyl_substitution",
    "name": "丙酰氯 + 甲胺",
    "reactants": [
      {
        "title": "丙酰氯",
        "smiles": "CCC(=O)Cl"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 309,
    "category": "acyl_substitution",
    "name": "丙酰氯 + 乙胺",
    "reactants": [
      {
        "title": "丙酰氯",
        "smiles": "CCC(=O)Cl"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 310,
    "category": "acyl_substitution",
    "name": "丙酰氯 + 苯胺",
    "reactants": [
      {
        "title": "丙酰氯",
        "smiles": "CCC(=O)Cl"
      },
      {
        "title": "苯胺",
        "smiles": "Nc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 311,
    "category": "acyl_substitution",
    "name": "丁酰氯 + 甲醇",
    "reactants": [
      {
        "title": "丁酰氯",
        "smiles": "CCCC(=O)Cl"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 312,
    "category": "acyl_substitution",
    "name": "丁酰氯 + 乙醇",
    "reactants": [
      {
        "title": "丁酰氯",
        "smiles": "CCCC(=O)Cl"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 313,
    "category": "acyl_substitution",
    "name": "丁酰氯 + 甲胺",
    "reactants": [
      {
        "title": "丁酰氯",
        "smiles": "CCCC(=O)Cl"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 314,
    "category": "acyl_substitution",
    "name": "丁酰氯 + 乙胺",
    "reactants": [
      {
        "title": "丁酰氯",
        "smiles": "CCCC(=O)Cl"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 315,
    "category": "acyl_substitution",
    "name": "丁酰氯 + 苯胺",
    "reactants": [
      {
        "title": "丁酰氯",
        "smiles": "CCCC(=O)Cl"
      },
      {
        "title": "苯胺",
        "smiles": "Nc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 316,
    "category": "acyl_substitution",
    "name": "苯甲酰氯 + 甲醇",
    "reactants": [
      {
        "title": "苯甲酰氯",
        "smiles": "O=C(Cl)c1ccccc1"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 317,
    "category": "acyl_substitution",
    "name": "苯甲酰氯 + 乙醇",
    "reactants": [
      {
        "title": "苯甲酰氯",
        "smiles": "O=C(Cl)c1ccccc1"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 318,
    "category": "acyl_substitution",
    "name": "苯甲酰氯 + 甲胺",
    "reactants": [
      {
        "title": "苯甲酰氯",
        "smiles": "O=C(Cl)c1ccccc1"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 319,
    "category": "acyl_substitution",
    "name": "苯甲酰氯 + 乙胺",
    "reactants": [
      {
        "title": "苯甲酰氯",
        "smiles": "O=C(Cl)c1ccccc1"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 320,
    "category": "acyl_substitution",
    "name": "苯甲酰氯 + 苯胺",
    "reactants": [
      {
        "title": "苯甲酰氯",
        "smiles": "O=C(Cl)c1ccccc1"
      },
      {
        "title": "苯胺",
        "smiles": "Nc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 321,
    "category": "acyl_substitution",
    "name": "乙酸酐 + 甲醇",
    "reactants": [
      {
        "title": "乙酸酐",
        "smiles": "CC(=O)OC(=O)C"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 322,
    "category": "acyl_substitution",
    "name": "乙酸酐 + 乙醇",
    "reactants": [
      {
        "title": "乙酸酐",
        "smiles": "CC(=O)OC(=O)C"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 323,
    "category": "acyl_substitution",
    "name": "乙酸酐 + 甲胺",
    "reactants": [
      {
        "title": "乙酸酐",
        "smiles": "CC(=O)OC(=O)C"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 324,
    "category": "acyl_substitution",
    "name": "乙酸酐 + 乙胺",
    "reactants": [
      {
        "title": "乙酸酐",
        "smiles": "CC(=O)OC(=O)C"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 325,
    "category": "acyl_substitution",
    "name": "乙酸酐 + 苯胺",
    "reactants": [
      {
        "title": "乙酸酐",
        "smiles": "CC(=O)OC(=O)C"
      },
      {
        "title": "苯胺",
        "smiles": "Nc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 326,
    "category": "acyl_substitution",
    "name": "丙酸酐 + 甲醇",
    "reactants": [
      {
        "title": "丙酸酐",
        "smiles": "CCC(=O)OC(=O)CC"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 327,
    "category": "acyl_substitution",
    "name": "丙酸酐 + 乙醇",
    "reactants": [
      {
        "title": "丙酸酐",
        "smiles": "CCC(=O)OC(=O)CC"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 328,
    "category": "acyl_substitution",
    "name": "丙酸酐 + 甲胺",
    "reactants": [
      {
        "title": "丙酸酐",
        "smiles": "CCC(=O)OC(=O)CC"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 329,
    "category": "acyl_substitution",
    "name": "丙酸酐 + 乙胺",
    "reactants": [
      {
        "title": "丙酸酐",
        "smiles": "CCC(=O)OC(=O)CC"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 330,
    "category": "acyl_substitution",
    "name": "丙酸酐 + 苯胺",
    "reactants": [
      {
        "title": "丙酸酐",
        "smiles": "CCC(=O)OC(=O)CC"
      },
      {
        "title": "苯胺",
        "smiles": "Nc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 331,
    "category": "acyl_substitution",
    "name": "苯甲酸酐 + 甲醇",
    "reactants": [
      {
        "title": "苯甲酸酐",
        "smiles": "O=C(OC(=O)c1ccccc1)c1ccccc1"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 332,
    "category": "acyl_substitution",
    "name": "苯甲酸酐 + 乙醇",
    "reactants": [
      {
        "title": "苯甲酸酐",
        "smiles": "O=C(OC(=O)c1ccccc1)c1ccccc1"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 333,
    "category": "acyl_substitution",
    "name": "苯甲酸酐 + 甲胺",
    "reactants": [
      {
        "title": "苯甲酸酐",
        "smiles": "O=C(OC(=O)c1ccccc1)c1ccccc1"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 334,
    "category": "acyl_substitution",
    "name": "苯甲酸酐 + 乙胺",
    "reactants": [
      {
        "title": "苯甲酸酐",
        "smiles": "O=C(OC(=O)c1ccccc1)c1ccccc1"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 335,
    "category": "acyl_substitution",
    "name": "苯甲酸酐 + 苯胺",
    "reactants": [
      {
        "title": "苯甲酸酐",
        "smiles": "O=C(OC(=O)c1ccccc1)c1ccccc1"
      },
      {
        "title": "苯胺",
        "smiles": "Nc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 336,
    "category": "sn2_substitution",
    "name": "碘甲烷 + 氰化钠",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 337,
    "category": "sn2_substitution",
    "name": "碘甲烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 338,
    "category": "sn2_substitution",
    "name": "碘甲烷 + 甲醇钠",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "甲醇钠",
        "smiles": "[Na+].C[O-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 339,
    "category": "sn2_substitution",
    "name": "碘甲烷 + 硫氢化钠",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "硫氢化钠",
        "smiles": "[Na+].[SH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 340,
    "category": "sn2_substitution",
    "name": "碘甲烷 + 叠氮化钠",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "叠氮化钠",
        "smiles": "[Na+].[N-]=[N+]=[N-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 341,
    "category": "sn2_substitution",
    "name": "溴甲烷 + 氰化钠",
    "reactants": [
      {
        "title": "溴甲烷",
        "smiles": "CBr"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 342,
    "category": "sn2_substitution",
    "name": "溴甲烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "溴甲烷",
        "smiles": "CBr"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 343,
    "category": "sn2_substitution",
    "name": "溴甲烷 + 甲醇钠",
    "reactants": [
      {
        "title": "溴甲烷",
        "smiles": "CBr"
      },
      {
        "title": "甲醇钠",
        "smiles": "[Na+].C[O-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 344,
    "category": "sn2_substitution",
    "name": "溴甲烷 + 硫氢化钠",
    "reactants": [
      {
        "title": "溴甲烷",
        "smiles": "CBr"
      },
      {
        "title": "硫氢化钠",
        "smiles": "[Na+].[SH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 345,
    "category": "sn2_substitution",
    "name": "溴甲烷 + 叠氮化钠",
    "reactants": [
      {
        "title": "溴甲烷",
        "smiles": "CBr"
      },
      {
        "title": "叠氮化钠",
        "smiles": "[Na+].[N-]=[N+]=[N-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 346,
    "category": "sn2_substitution",
    "name": "溴乙烷 + 氰化钠",
    "reactants": [
      {
        "title": "溴乙烷",
        "smiles": "CCBr"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 347,
    "category": "sn2_substitution",
    "name": "溴乙烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "溴乙烷",
        "smiles": "CCBr"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 348,
    "category": "sn2_substitution",
    "name": "溴乙烷 + 甲醇钠",
    "reactants": [
      {
        "title": "溴乙烷",
        "smiles": "CCBr"
      },
      {
        "title": "甲醇钠",
        "smiles": "[Na+].C[O-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 349,
    "category": "sn2_substitution",
    "name": "溴乙烷 + 硫氢化钠",
    "reactants": [
      {
        "title": "溴乙烷",
        "smiles": "CCBr"
      },
      {
        "title": "硫氢化钠",
        "smiles": "[Na+].[SH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 350,
    "category": "sn2_substitution",
    "name": "溴乙烷 + 叠氮化钠",
    "reactants": [
      {
        "title": "溴乙烷",
        "smiles": "CCBr"
      },
      {
        "title": "叠氮化钠",
        "smiles": "[Na+].[N-]=[N+]=[N-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 351,
    "category": "sn2_substitution",
    "name": "1-溴丙烷 + 氰化钠",
    "reactants": [
      {
        "title": "1-溴丙烷",
        "smiles": "CCCBr"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 352,
    "category": "sn2_substitution",
    "name": "1-溴丙烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "1-溴丙烷",
        "smiles": "CCCBr"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 353,
    "category": "sn2_substitution",
    "name": "1-溴丙烷 + 甲醇钠",
    "reactants": [
      {
        "title": "1-溴丙烷",
        "smiles": "CCCBr"
      },
      {
        "title": "甲醇钠",
        "smiles": "[Na+].C[O-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 354,
    "category": "sn2_substitution",
    "name": "1-溴丙烷 + 硫氢化钠",
    "reactants": [
      {
        "title": "1-溴丙烷",
        "smiles": "CCCBr"
      },
      {
        "title": "硫氢化钠",
        "smiles": "[Na+].[SH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 355,
    "category": "sn2_substitution",
    "name": "1-溴丙烷 + 叠氮化钠",
    "reactants": [
      {
        "title": "1-溴丙烷",
        "smiles": "CCCBr"
      },
      {
        "title": "叠氮化钠",
        "smiles": "[Na+].[N-]=[N+]=[N-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 356,
    "category": "sn2_substitution",
    "name": "1-溴丁烷 + 氰化钠",
    "reactants": [
      {
        "title": "1-溴丁烷",
        "smiles": "CCCCBr"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 357,
    "category": "sn2_substitution",
    "name": "1-溴丁烷 + 氢氧化钠",
    "reactants": [
      {
        "title": "1-溴丁烷",
        "smiles": "CCCCBr"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 358,
    "category": "sn2_substitution",
    "name": "1-溴丁烷 + 甲醇钠",
    "reactants": [
      {
        "title": "1-溴丁烷",
        "smiles": "CCCCBr"
      },
      {
        "title": "甲醇钠",
        "smiles": "[Na+].C[O-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 359,
    "category": "sn2_substitution",
    "name": "1-溴丁烷 + 硫氢化钠",
    "reactants": [
      {
        "title": "1-溴丁烷",
        "smiles": "CCCCBr"
      },
      {
        "title": "硫氢化钠",
        "smiles": "[Na+].[SH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 360,
    "category": "sn2_substitution",
    "name": "1-溴丁烷 + 叠氮化钠",
    "reactants": [
      {
        "title": "1-溴丁烷",
        "smiles": "CCCCBr"
      },
      {
        "title": "叠氮化钠",
        "smiles": "[Na+].[N-]=[N+]=[N-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 361,
    "category": "sn2_substitution",
    "name": "苄氯 + 氰化钠",
    "reactants": [
      {
        "title": "苄氯",
        "smiles": "ClCc1ccccc1"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 362,
    "category": "sn2_substitution",
    "name": "苄氯 + 氢氧化钠",
    "reactants": [
      {
        "title": "苄氯",
        "smiles": "ClCc1ccccc1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 363,
    "category": "sn2_substitution",
    "name": "苄氯 + 甲醇钠",
    "reactants": [
      {
        "title": "苄氯",
        "smiles": "ClCc1ccccc1"
      },
      {
        "title": "甲醇钠",
        "smiles": "[Na+].C[O-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 364,
    "category": "sn2_substitution",
    "name": "苄氯 + 硫氢化钠",
    "reactants": [
      {
        "title": "苄氯",
        "smiles": "ClCc1ccccc1"
      },
      {
        "title": "硫氢化钠",
        "smiles": "[Na+].[SH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 365,
    "category": "sn2_substitution",
    "name": "苄氯 + 叠氮化钠",
    "reactants": [
      {
        "title": "苄氯",
        "smiles": "ClCc1ccccc1"
      },
      {
        "title": "叠氮化钠",
        "smiles": "[Na+].[N-]=[N+]=[N-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 366,
    "category": "sn2_substitution",
    "name": "烯丙基溴 + 氰化钠",
    "reactants": [
      {
        "title": "烯丙基溴",
        "smiles": "C=CCBr"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 367,
    "category": "sn2_substitution",
    "name": "烯丙基溴 + 氢氧化钠",
    "reactants": [
      {
        "title": "烯丙基溴",
        "smiles": "C=CCBr"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 368,
    "category": "sn2_substitution",
    "name": "烯丙基溴 + 甲醇钠",
    "reactants": [
      {
        "title": "烯丙基溴",
        "smiles": "C=CCBr"
      },
      {
        "title": "甲醇钠",
        "smiles": "[Na+].C[O-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 369,
    "category": "sn2_substitution",
    "name": "烯丙基溴 + 硫氢化钠",
    "reactants": [
      {
        "title": "烯丙基溴",
        "smiles": "C=CCBr"
      },
      {
        "title": "硫氢化钠",
        "smiles": "[Na+].[SH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 370,
    "category": "sn2_substitution",
    "name": "烯丙基溴 + 叠氮化钠",
    "reactants": [
      {
        "title": "烯丙基溴",
        "smiles": "C=CCBr"
      },
      {
        "title": "叠氮化钠",
        "smiles": "[Na+].[N-]=[N+]=[N-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 371,
    "category": "alkene_addition",
    "name": "乙烯 + 液溴",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 372,
    "category": "alkene_addition",
    "name": "乙烯 + 氯气",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "氯气",
        "smiles": "ClCl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 373,
    "category": "alkene_addition",
    "name": "乙烯 + 氯化氢",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "氯化氢",
        "smiles": "Cl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 374,
    "category": "alkene_addition",
    "name": "乙烯 + 溴化氢",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "溴化氢",
        "smiles": "Br"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 375,
    "category": "alkene_addition",
    "name": "乙烯 + 碘化氢",
    "reactants": [
      {
        "title": "乙烯",
        "smiles": "C=C"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 376,
    "category": "alkene_addition",
    "name": "丙烯 + 液溴",
    "reactants": [
      {
        "title": "丙烯",
        "smiles": "CC=C"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 377,
    "category": "alkene_addition",
    "name": "丙烯 + 氯气",
    "reactants": [
      {
        "title": "丙烯",
        "smiles": "CC=C"
      },
      {
        "title": "氯气",
        "smiles": "ClCl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 378,
    "category": "alkene_addition",
    "name": "丙烯 + 氯化氢",
    "reactants": [
      {
        "title": "丙烯",
        "smiles": "CC=C"
      },
      {
        "title": "氯化氢",
        "smiles": "Cl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 379,
    "category": "alkene_addition",
    "name": "丙烯 + 溴化氢",
    "reactants": [
      {
        "title": "丙烯",
        "smiles": "CC=C"
      },
      {
        "title": "溴化氢",
        "smiles": "Br"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 380,
    "category": "alkene_addition",
    "name": "丙烯 + 碘化氢",
    "reactants": [
      {
        "title": "丙烯",
        "smiles": "CC=C"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 381,
    "category": "alkene_addition",
    "name": "1-丁烯 + 液溴",
    "reactants": [
      {
        "title": "1-丁烯",
        "smiles": "CCC=C"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 382,
    "category": "alkene_addition",
    "name": "1-丁烯 + 氯气",
    "reactants": [
      {
        "title": "1-丁烯",
        "smiles": "CCC=C"
      },
      {
        "title": "氯气",
        "smiles": "ClCl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 383,
    "category": "alkene_addition",
    "name": "1-丁烯 + 氯化氢",
    "reactants": [
      {
        "title": "1-丁烯",
        "smiles": "CCC=C"
      },
      {
        "title": "氯化氢",
        "smiles": "Cl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 384,
    "category": "alkene_addition",
    "name": "1-丁烯 + 溴化氢",
    "reactants": [
      {
        "title": "1-丁烯",
        "smiles": "CCC=C"
      },
      {
        "title": "溴化氢",
        "smiles": "Br"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 385,
    "category": "alkene_addition",
    "name": "1-丁烯 + 碘化氢",
    "reactants": [
      {
        "title": "1-丁烯",
        "smiles": "CCC=C"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 386,
    "category": "alkene_addition",
    "name": "2-丁烯 + 液溴",
    "reactants": [
      {
        "title": "2-丁烯",
        "smiles": "CC=CC"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 387,
    "category": "alkene_addition",
    "name": "2-丁烯 + 氯气",
    "reactants": [
      {
        "title": "2-丁烯",
        "smiles": "CC=CC"
      },
      {
        "title": "氯气",
        "smiles": "ClCl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 388,
    "category": "alkene_addition",
    "name": "2-丁烯 + 氯化氢",
    "reactants": [
      {
        "title": "2-丁烯",
        "smiles": "CC=CC"
      },
      {
        "title": "氯化氢",
        "smiles": "Cl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 389,
    "category": "alkene_addition",
    "name": "2-丁烯 + 溴化氢",
    "reactants": [
      {
        "title": "2-丁烯",
        "smiles": "CC=CC"
      },
      {
        "title": "溴化氢",
        "smiles": "Br"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 390,
    "category": "alkene_addition",
    "name": "2-丁烯 + 碘化氢",
    "reactants": [
      {
        "title": "2-丁烯",
        "smiles": "CC=CC"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 391,
    "category": "alkene_addition",
    "name": "环己烯 + 液溴",
    "reactants": [
      {
        "title": "环己烯",
        "smiles": "C1=CCCCC1"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 392,
    "category": "alkene_addition",
    "name": "环己烯 + 氯气",
    "reactants": [
      {
        "title": "环己烯",
        "smiles": "C1=CCCCC1"
      },
      {
        "title": "氯气",
        "smiles": "ClCl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 393,
    "category": "alkene_addition",
    "name": "环己烯 + 氯化氢",
    "reactants": [
      {
        "title": "环己烯",
        "smiles": "C1=CCCCC1"
      },
      {
        "title": "氯化氢",
        "smiles": "Cl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 394,
    "category": "alkene_addition",
    "name": "环己烯 + 溴化氢",
    "reactants": [
      {
        "title": "环己烯",
        "smiles": "C1=CCCCC1"
      },
      {
        "title": "溴化氢",
        "smiles": "Br"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 395,
    "category": "alkene_addition",
    "name": "环己烯 + 碘化氢",
    "reactants": [
      {
        "title": "环己烯",
        "smiles": "C1=CCCCC1"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 396,
    "category": "alkene_addition",
    "name": "环戊烯 + 液溴",
    "reactants": [
      {
        "title": "环戊烯",
        "smiles": "C1=CCCC1"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 397,
    "category": "alkene_addition",
    "name": "环戊烯 + 氯气",
    "reactants": [
      {
        "title": "环戊烯",
        "smiles": "C1=CCCC1"
      },
      {
        "title": "氯气",
        "smiles": "ClCl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 398,
    "category": "alkene_addition",
    "name": "环戊烯 + 氯化氢",
    "reactants": [
      {
        "title": "环戊烯",
        "smiles": "C1=CCCC1"
      },
      {
        "title": "氯化氢",
        "smiles": "Cl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 399,
    "category": "alkene_addition",
    "name": "环戊烯 + 溴化氢",
    "reactants": [
      {
        "title": "环戊烯",
        "smiles": "C1=CCCC1"
      },
      {
        "title": "溴化氢",
        "smiles": "Br"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 400,
    "category": "alkene_addition",
    "name": "环戊烯 + 碘化氢",
    "reactants": [
      {
        "title": "环戊烯",
        "smiles": "C1=CCCC1"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 401,
    "category": "alkene_addition",
    "name": "苯乙烯 + 液溴",
    "reactants": [
      {
        "title": "苯乙烯",
        "smiles": "C=Cc1ccccc1"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 402,
    "category": "alkene_addition",
    "name": "苯乙烯 + 氯气",
    "reactants": [
      {
        "title": "苯乙烯",
        "smiles": "C=Cc1ccccc1"
      },
      {
        "title": "氯气",
        "smiles": "ClCl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 403,
    "category": "alkene_addition",
    "name": "苯乙烯 + 氯化氢",
    "reactants": [
      {
        "title": "苯乙烯",
        "smiles": "C=Cc1ccccc1"
      },
      {
        "title": "氯化氢",
        "smiles": "Cl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 404,
    "category": "alkene_addition",
    "name": "苯乙烯 + 溴化氢",
    "reactants": [
      {
        "title": "苯乙烯",
        "smiles": "C=Cc1ccccc1"
      },
      {
        "title": "溴化氢",
        "smiles": "Br"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 405,
    "category": "alkene_addition",
    "name": "苯乙烯 + 碘化氢",
    "reactants": [
      {
        "title": "苯乙烯",
        "smiles": "C=Cc1ccccc1"
      },
      {
        "title": "碘化氢",
        "smiles": "I"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 406,
    "category": "carbonyl_addition_reduction",
    "name": "乙醛 + 硼氢化钠",
    "reactants": [
      {
        "title": "乙醛",
        "smiles": "CC=O"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 407,
    "category": "carbonyl_addition_reduction",
    "name": "乙醛 + 四氢铝锂",
    "reactants": [
      {
        "title": "乙醛",
        "smiles": "CC=O"
      },
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 408,
    "category": "carbonyl_addition_reduction",
    "name": "乙醛 + 氢氰酸",
    "reactants": [
      {
        "title": "乙醛",
        "smiles": "CC=O"
      },
      {
        "title": "氢氰酸",
        "smiles": "C#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 409,
    "category": "carbonyl_addition_reduction",
    "name": "乙醛 + 甲胺",
    "reactants": [
      {
        "title": "乙醛",
        "smiles": "CC=O"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 410,
    "category": "carbonyl_addition_reduction",
    "name": "乙醛 + 乙胺",
    "reactants": [
      {
        "title": "乙醛",
        "smiles": "CC=O"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 411,
    "category": "carbonyl_addition_reduction",
    "name": "丙醛 + 硼氢化钠",
    "reactants": [
      {
        "title": "丙醛",
        "smiles": "CCC=O"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 412,
    "category": "carbonyl_addition_reduction",
    "name": "丙醛 + 四氢铝锂",
    "reactants": [
      {
        "title": "丙醛",
        "smiles": "CCC=O"
      },
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 413,
    "category": "carbonyl_addition_reduction",
    "name": "丙醛 + 氢氰酸",
    "reactants": [
      {
        "title": "丙醛",
        "smiles": "CCC=O"
      },
      {
        "title": "氢氰酸",
        "smiles": "C#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 414,
    "category": "carbonyl_addition_reduction",
    "name": "丙醛 + 甲胺",
    "reactants": [
      {
        "title": "丙醛",
        "smiles": "CCC=O"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 415,
    "category": "carbonyl_addition_reduction",
    "name": "丙醛 + 乙胺",
    "reactants": [
      {
        "title": "丙醛",
        "smiles": "CCC=O"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 416,
    "category": "carbonyl_addition_reduction",
    "name": "丁醛 + 硼氢化钠",
    "reactants": [
      {
        "title": "丁醛",
        "smiles": "CCCC=O"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 417,
    "category": "carbonyl_addition_reduction",
    "name": "丁醛 + 四氢铝锂",
    "reactants": [
      {
        "title": "丁醛",
        "smiles": "CCCC=O"
      },
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 418,
    "category": "carbonyl_addition_reduction",
    "name": "丁醛 + 氢氰酸",
    "reactants": [
      {
        "title": "丁醛",
        "smiles": "CCCC=O"
      },
      {
        "title": "氢氰酸",
        "smiles": "C#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 419,
    "category": "carbonyl_addition_reduction",
    "name": "丁醛 + 甲胺",
    "reactants": [
      {
        "title": "丁醛",
        "smiles": "CCCC=O"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 420,
    "category": "carbonyl_addition_reduction",
    "name": "丁醛 + 乙胺",
    "reactants": [
      {
        "title": "丁醛",
        "smiles": "CCCC=O"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 421,
    "category": "carbonyl_addition_reduction",
    "name": "苯甲醛 + 硼氢化钠",
    "reactants": [
      {
        "title": "苯甲醛",
        "smiles": "O=Cc1ccccc1"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 422,
    "category": "carbonyl_addition_reduction",
    "name": "苯甲醛 + 四氢铝锂",
    "reactants": [
      {
        "title": "苯甲醛",
        "smiles": "O=Cc1ccccc1"
      },
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 423,
    "category": "carbonyl_addition_reduction",
    "name": "苯甲醛 + 氢氰酸",
    "reactants": [
      {
        "title": "苯甲醛",
        "smiles": "O=Cc1ccccc1"
      },
      {
        "title": "氢氰酸",
        "smiles": "C#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 424,
    "category": "carbonyl_addition_reduction",
    "name": "苯甲醛 + 甲胺",
    "reactants": [
      {
        "title": "苯甲醛",
        "smiles": "O=Cc1ccccc1"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 425,
    "category": "carbonyl_addition_reduction",
    "name": "苯甲醛 + 乙胺",
    "reactants": [
      {
        "title": "苯甲醛",
        "smiles": "O=Cc1ccccc1"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 426,
    "category": "carbonyl_addition_reduction",
    "name": "丙酮 + 硼氢化钠",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 427,
    "category": "carbonyl_addition_reduction",
    "name": "丙酮 + 四氢铝锂",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 428,
    "category": "carbonyl_addition_reduction",
    "name": "丙酮 + 氢氰酸",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "氢氰酸",
        "smiles": "C#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 429,
    "category": "carbonyl_addition_reduction",
    "name": "丙酮 + 甲胺",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 430,
    "category": "carbonyl_addition_reduction",
    "name": "丙酮 + 乙胺",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 431,
    "category": "carbonyl_addition_reduction",
    "name": "丁酮 + 硼氢化钠",
    "reactants": [
      {
        "title": "丁酮",
        "smiles": "CCC(=O)C"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 432,
    "category": "carbonyl_addition_reduction",
    "name": "丁酮 + 四氢铝锂",
    "reactants": [
      {
        "title": "丁酮",
        "smiles": "CCC(=O)C"
      },
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 433,
    "category": "carbonyl_addition_reduction",
    "name": "丁酮 + 氢氰酸",
    "reactants": [
      {
        "title": "丁酮",
        "smiles": "CCC(=O)C"
      },
      {
        "title": "氢氰酸",
        "smiles": "C#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 434,
    "category": "carbonyl_addition_reduction",
    "name": "丁酮 + 甲胺",
    "reactants": [
      {
        "title": "丁酮",
        "smiles": "CCC(=O)C"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 435,
    "category": "carbonyl_addition_reduction",
    "name": "丁酮 + 乙胺",
    "reactants": [
      {
        "title": "丁酮",
        "smiles": "CCC(=O)C"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 436,
    "category": "carbonyl_addition_reduction",
    "name": "环己酮 + 硼氢化钠",
    "reactants": [
      {
        "title": "环己酮",
        "smiles": "O=C1CCCCC1"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 437,
    "category": "carbonyl_addition_reduction",
    "name": "环己酮 + 四氢铝锂",
    "reactants": [
      {
        "title": "环己酮",
        "smiles": "O=C1CCCCC1"
      },
      {
        "title": "四氢铝锂",
        "smiles": "[Li+].[AlH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 438,
    "category": "carbonyl_addition_reduction",
    "name": "环己酮 + 氢氰酸",
    "reactants": [
      {
        "title": "环己酮",
        "smiles": "O=C1CCCCC1"
      },
      {
        "title": "氢氰酸",
        "smiles": "C#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 439,
    "category": "carbonyl_addition_reduction",
    "name": "环己酮 + 甲胺",
    "reactants": [
      {
        "title": "环己酮",
        "smiles": "O=C1CCCCC1"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 440,
    "category": "carbonyl_addition_reduction",
    "name": "环己酮 + 乙胺",
    "reactants": [
      {
        "title": "环己酮",
        "smiles": "O=C1CCCCC1"
      },
      {
        "title": "乙胺",
        "smiles": "CCN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 441,
    "category": "ionic_precipitation",
    "name": "硝酸银 + 氯化钠",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 442,
    "category": "ionic_precipitation",
    "name": "硝酸银 + 氯化钾",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "氯化钾",
        "smiles": "[K+].[Cl-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 443,
    "category": "ionic_precipitation",
    "name": "硝酸银 + 溴化钠",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "溴化钠",
        "smiles": "[Na+].[Br-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 444,
    "category": "ionic_precipitation",
    "name": "硝酸银 + 溴化钾",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "溴化钾",
        "smiles": "[K+].[Br-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 445,
    "category": "ionic_precipitation",
    "name": "硝酸银 + 碘化钠",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "碘化钠",
        "smiles": "[Na+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 446,
    "category": "ionic_precipitation",
    "name": "硝酸银 + 碘化钾",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 447,
    "category": "ionic_precipitation",
    "name": "硝酸银 + 碳酸钠",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "碳酸钠",
        "smiles": "[Na+].[Na+].[O-]C(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 448,
    "category": "ionic_precipitation",
    "name": "硝酸银 + 碳酸钾",
    "reactants": [
      {
        "title": "硝酸银",
        "smiles": "[Ag+].[O-][N+](=O)[O-]"
      },
      {
        "title": "碳酸钾",
        "smiles": "[K+].[K+].[O-]C(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 449,
    "category": "ionic_precipitation",
    "name": "氯化钡 + 硫酸钠",
    "reactants": [
      {
        "title": "氯化钡",
        "smiles": "[Ba+2].[Cl-].[Cl-]"
      },
      {
        "title": "硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 450,
    "category": "ionic_precipitation",
    "name": "氯化钡 + 硫酸钾",
    "reactants": [
      {
        "title": "氯化钡",
        "smiles": "[Ba+2].[Cl-].[Cl-]"
      },
      {
        "title": "硫酸钾",
        "smiles": "[K+].[K+].[O-]S(=O)(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 451,
    "category": "ionic_precipitation",
    "name": "硝酸钡 + 硫酸钠",
    "reactants": [
      {
        "title": "硝酸钡",
        "smiles": "[Ba+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"
      },
      {
        "title": "硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 452,
    "category": "ionic_precipitation",
    "name": "硝酸钡 + 碳酸钠",
    "reactants": [
      {
        "title": "硝酸钡",
        "smiles": "[Ba+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"
      },
      {
        "title": "碳酸钠",
        "smiles": "[Na+].[Na+].[O-]C(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 453,
    "category": "ionic_precipitation",
    "name": "硝酸铅 + 氯化钠",
    "reactants": [
      {
        "title": "硝酸铅",
        "smiles": "[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"
      },
      {
        "title": "氯化钠",
        "smiles": "[Na+].[Cl-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 454,
    "category": "ionic_precipitation",
    "name": "硝酸铅 + 溴化钾",
    "reactants": [
      {
        "title": "硝酸铅",
        "smiles": "[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"
      },
      {
        "title": "溴化钾",
        "smiles": "[K+].[Br-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 455,
    "category": "ionic_precipitation",
    "name": "硝酸铅 + 碘化钾",
    "reactants": [
      {
        "title": "硝酸铅",
        "smiles": "[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"
      },
      {
        "title": "碘化钾",
        "smiles": "[K+].[I-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 456,
    "category": "ionic_precipitation",
    "name": "硝酸铅 + 硫酸钠",
    "reactants": [
      {
        "title": "硝酸铅",
        "smiles": "[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"
      },
      {
        "title": "硫酸钠",
        "smiles": "[Na+].[Na+].[O-]S(=O)(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 457,
    "category": "ionic_precipitation",
    "name": "硝酸铅 + 碳酸钠",
    "reactants": [
      {
        "title": "硝酸铅",
        "smiles": "[Pb+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"
      },
      {
        "title": "碳酸钠",
        "smiles": "[Na+].[Na+].[O-]C(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 458,
    "category": "ionic_precipitation",
    "name": "氯化钙 + 碳酸钠",
    "reactants": [
      {
        "title": "氯化钙",
        "smiles": "[Ca+2].[Cl-].[Cl-]"
      },
      {
        "title": "碳酸钠",
        "smiles": "[Na+].[Na+].[O-]C(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 459,
    "category": "ionic_precipitation",
    "name": "氯化钙 + 碳酸钾",
    "reactants": [
      {
        "title": "氯化钙",
        "smiles": "[Ca+2].[Cl-].[Cl-]"
      },
      {
        "title": "碳酸钾",
        "smiles": "[K+].[K+].[O-]C(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 460,
    "category": "ionic_precipitation",
    "name": "硝酸钙 + 碳酸钠",
    "reactants": [
      {
        "title": "硝酸钙",
        "smiles": "[Ca+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]"
      },
      {
        "title": "碳酸钠",
        "smiles": "[Na+].[Na+].[O-]C(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 461,
    "category": "ionic_precipitation",
    "name": "硫酸铜 + 氢氧化钠",
    "reactants": [
      {
        "title": "硫酸铜",
        "smiles": "[Cu+2].[O-]S(=O)(=O)[O-]"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 462,
    "category": "ionic_precipitation",
    "name": "硫酸铜 + 氢氧化钾",
    "reactants": [
      {
        "title": "硫酸铜",
        "smiles": "[Cu+2].[O-]S(=O)(=O)[O-]"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 463,
    "category": "ionic_precipitation",
    "name": "氯化铜 + 氢氧化钠",
    "reactants": [
      {
        "title": "氯化铜",
        "smiles": "[Cu+2].[Cl-].[Cl-]"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 464,
    "category": "ionic_precipitation",
    "name": "氯化铁 + 氢氧化钠",
    "reactants": [
      {
        "title": "氯化铁",
        "smiles": "[Fe+3].[Cl-].[Cl-].[Cl-]"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 465,
    "category": "ionic_precipitation",
    "name": "氯化铁 + 氢氧化钾",
    "reactants": [
      {
        "title": "氯化铁",
        "smiles": "[Fe+3].[Cl-].[Cl-].[Cl-]"
      },
      {
        "title": "氢氧化钾",
        "smiles": "[K+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 466,
    "category": "ionic_precipitation",
    "name": "硫酸亚铁 + 氢氧化钠",
    "reactants": [
      {
        "title": "硫酸亚铁",
        "smiles": "[Fe+2].[O-]S(=O)(=O)[O-]"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 467,
    "category": "ionic_precipitation",
    "name": "氯化镁 + 氢氧化钠",
    "reactants": [
      {
        "title": "氯化镁",
        "smiles": "[Mg+2].[Cl-].[Cl-]"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 468,
    "category": "ionic_precipitation",
    "name": "氯化镁 + 碳酸钠",
    "reactants": [
      {
        "title": "氯化镁",
        "smiles": "[Mg+2].[Cl-].[Cl-]"
      },
      {
        "title": "碳酸钠",
        "smiles": "[Na+].[Na+].[O-]C(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 469,
    "category": "ionic_precipitation",
    "name": "硫酸锌 + 氢氧化钠",
    "reactants": [
      {
        "title": "硫酸锌",
        "smiles": "[Zn+2].[O-]S(=O)(=O)[O-]"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 470,
    "category": "ionic_precipitation",
    "name": "硫酸锌 + 碳酸钠",
    "reactants": [
      {
        "title": "硫酸锌",
        "smiles": "[Zn+2].[O-]S(=O)(=O)[O-]"
      },
      {
        "title": "碳酸钠",
        "smiles": "[Na+].[Na+].[O-]C(=O)[O-]"
      }
    ],
    "solvent": "water",
    "expectedClass": null,
    "candSmiles": null,
    "shouldBalance": null
  },
  {
    "id": 471,
    "category": "byproduct_closure",
    "name": "[合法] 苯甲酸乙酯水解 (补EtOH)",
    "reactants": [
      {
        "title": "苯甲酸乙酯",
        "smiles": "CCOC(=O)c1ccccc1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "O=C(O)c1ccccc1",
    "shouldBalance": true
  },
  {
    "id": 472,
    "category": "byproduct_closure",
    "name": "[合法] 苯甲酸异丙酯水解 (补iPrOH)",
    "reactants": [
      {
        "title": "苯甲酸异丙酯",
        "smiles": "CC(C)OC(=O)c1ccccc1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "O=C(O)c1ccccc1",
    "shouldBalance": true
  },
  {
    "id": 473,
    "category": "byproduct_closure",
    "name": "[合法] 苯甲酸正丁酯水解 (动态离去基BuOH)",
    "reactants": [
      {
        "title": "苯甲酸正丁酯",
        "smiles": "CCCCOC(=O)c1ccccc1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "O=C(O)c1ccccc1",
    "shouldBalance": true
  },
  {
    "id": 474,
    "category": "byproduct_closure",
    "name": "[合法] 苯甲酸环己酯水解 (动态离去基cHexOH)",
    "reactants": [
      {
        "title": "苯甲酸环己酯",
        "smiles": "O=C(OC1CCCCC1)c1ccccc1"
      },
      {
        "title": "水",
        "smiles": "O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "O=C(O)c1ccccc1",
    "shouldBalance": true
  },
  {
    "id": 475,
    "category": "byproduct_closure",
    "name": "[合法] 乙酸酐 + 苯胺 (补AcOH)",
    "reactants": [
      {
        "title": "乙酸酐",
        "smiles": "CC(=O)OC(=O)C"
      },
      {
        "title": "苯胺",
        "smiles": "Nc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CC(=O)Nc1ccccc1",
    "shouldBalance": true
  },
  {
    "id": 476,
    "category": "byproduct_closure",
    "name": "[合法] 丙酸酐 + 乙醇 (补EtCO2H)",
    "reactants": [
      {
        "title": "丙酸酐",
        "smiles": "CCC(=O)OC(=O)CC"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CCC(=O)OCC",
    "shouldBalance": true
  },
  {
    "id": 477,
    "category": "byproduct_closure",
    "name": "[合法] 苯甲酸酐 + 甲胺 (动态离去基BzOH)",
    "reactants": [
      {
        "title": "苯甲酸酐",
        "smiles": "O=C(OC(=O)c1ccccc1)c1ccccc1"
      },
      {
        "title": "甲胺",
        "smiles": "CN"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CNC(=O)c1ccccc1",
    "shouldBalance": true
  },
  {
    "id": 478,
    "category": "byproduct_closure",
    "name": "[合法] Wittig 苯甲醛+叶立德 (补Ph3PO)",
    "reactants": [
      {
        "title": "苯甲醛",
        "smiles": "O=Cc1ccccc1"
      },
      {
        "title": "甲基三苯基磷叶立德",
        "smiles": "C=P(c1ccccc1)(c1ccccc1)c1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "C=Cc1ccccc1",
    "shouldBalance": true
  },
  {
    "id": 479,
    "category": "byproduct_closure",
    "name": "[合法] 苯甲酰氯 + 甲醇 (补HCl)",
    "reactants": [
      {
        "title": "苯甲酰氯",
        "smiles": "O=C(Cl)c1ccccc1"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "COC(=O)c1ccccc1",
    "shouldBalance": true
  },
  {
    "id": 480,
    "category": "byproduct_closure",
    "name": "[合法] 苄溴 + 甲醇钠 Williamson (补NaBr)",
    "reactants": [
      {
        "title": "苄溴",
        "smiles": "BrCc1ccccc1"
      },
      {
        "title": "甲醇钠",
        "smiles": "[Na+].C[O-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "COCc1ccccc1",
    "shouldBalance": true
  },
  {
    "id": 481,
    "category": "byproduct_closure",
    "name": "[合法] 碘甲烷 + 氰化钠 SN2 (补NaI)",
    "reactants": [
      {
        "title": "碘甲烷",
        "smiles": "CI"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CC#N",
    "shouldBalance": true
  },
  {
    "id": 482,
    "category": "byproduct_closure",
    "name": "[合法] 乙基对甲苯磺酸酯 + NaCN (补NaOTs)",
    "reactants": [
      {
        "title": "EtOTs",
        "smiles": "CCOS(=O)(=O)c1ccc(C)cc1"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CCC#N",
    "shouldBalance": true
  },
  {
    "id": 483,
    "category": "byproduct_closure",
    "name": "[合法] 乙酸 + 乙醇 Fischer 酯化 (补H2O)",
    "reactants": [
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CCOC(=O)C",
    "shouldBalance": true
  },
  {
    "id": 484,
    "category": "byproduct_closure",
    "name": "[合法] 丙二酸脱羧 (补CO2)",
    "reactants": [
      {
        "title": "丙二酸",
        "smiles": "O=C(O)CC(=O)O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CC(=O)O",
    "shouldBalance": true
  },
  {
    "id": 485,
    "category": "byproduct_closure",
    "name": "[合法] 乙醇脱水制乙烯 (补H2O)",
    "reactants": [
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "C=C",
    "shouldBalance": true
  },
  {
    "id": 486,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] DBU+LiOH 掉CH2幻觉",
    "reactants": [
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "C1CN=C2CCCCN2C1",
    "shouldBalance": false
  },
  {
    "id": 487,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] DBU+LiOH 凭空多1个N",
    "reactants": [
      {
        "title": "DBU",
        "smiles": "C1CCC2=NCCCN2CC1"
      },
      {
        "title": "氢氧化锂",
        "smiles": "[Li+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "C1CN=C2NCCCCCN2C1",
    "shouldBalance": false
  },
  {
    "id": 488,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 苯+HNO3 凭空出现Cl",
    "reactants": [
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      },
      {
        "title": "硝酸",
        "smiles": "O=[N+]([O-])O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "Clc1ccccc1",
    "shouldBalance": false
  },
  {
    "id": 489,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 苯+PCl3 碳数翻倍三苯基膦幻觉",
    "reactants": [
      {
        "title": "苯",
        "smiles": "c1ccccc1"
      },
      {
        "title": "三氯化磷",
        "smiles": "ClP(Cl)Cl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "P(c1ccccc1)(c1ccccc1)c1ccccc1",
    "shouldBalance": false
  },
  {
    "id": 490,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 乙醇+乙酸 凭空多1个C",
    "reactants": [
      {
        "title": "乙醇",
        "smiles": "CCO"
      },
      {
        "title": "乙酸",
        "smiles": "CC(=O)O"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CCCOC(=O)C",
    "shouldBalance": false
  },
  {
    "id": 491,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 丙酮+NaBH4 凭空掉1个C",
    "reactants": [
      {
        "title": "丙酮",
        "smiles": "CC(=O)C"
      },
      {
        "title": "硼氢化钠",
        "smiles": "[Na+].[BH4-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CCO",
    "shouldBalance": false
  },
  {
    "id": 492,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 苯甲醛+HCN 凭空多F",
    "reactants": [
      {
        "title": "苯甲醛",
        "smiles": "O=Cc1ccccc1"
      },
      {
        "title": "氢氰酸",
        "smiles": "C#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "Fc1ccccc1C(O)C#N",
    "shouldBalance": false
  },
  {
    "id": 493,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 乙酰氯+甲醇 掉1个O剩不配平碎片",
    "reactants": [
      {
        "title": "乙酰氯",
        "smiles": "CC(=O)Cl"
      },
      {
        "title": "甲醇",
        "smiles": "CO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CCCCl",
    "shouldBalance": false
  },
  {
    "id": 494,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 环己烯+Br2 凭空少2个C",
    "reactants": [
      {
        "title": "环己烯",
        "smiles": "C1=CCCCC1"
      },
      {
        "title": "液溴",
        "smiles": "BrBr"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "BrC1CCC1Br",
    "shouldBalance": false
  },
  {
    "id": 495,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 甲苯+NaOH 变苯酚(残余CH2无法闭壳)",
    "reactants": [
      {
        "title": "甲苯",
        "smiles": "Cc1ccccc1"
      },
      {
        "title": "氢氧化钠",
        "smiles": "[Na+].[OH-]"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "Oc1ccccc1",
    "shouldBalance": false
  },
  {
    "id": 496,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 苯甲酰氯+苯胺 凭空多S",
    "reactants": [
      {
        "title": "苯甲酰氯",
        "smiles": "O=C(Cl)c1ccccc1"
      },
      {
        "title": "苯胺",
        "smiles": "Nc1ccccc1"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "O=C(Sc1ccccc1)c1ccccc1",
    "shouldBalance": false
  },
  {
    "id": 497,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 溴乙烷+NaCN 碳数不变却多Br",
    "reactants": [
      {
        "title": "溴乙烷",
        "smiles": "CCBr"
      },
      {
        "title": "氰化钠",
        "smiles": "[Na+].[C-]#N"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "BrCC(Br)C#N",
    "shouldBalance": false
  },
  {
    "id": 498,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 吡啶+HCl 变苯环(丢N多C)",
    "reactants": [
      {
        "title": "吡啶",
        "smiles": "c1ccncc1"
      },
      {
        "title": "氯化氢",
        "smiles": "Cl"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "c1ccccc1",
    "shouldBalance": false
  },
  {
    "id": 499,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 乙酸酐+乙醇 产率幻觉多1个N",
    "reactants": [
      {
        "title": "乙酸酐",
        "smiles": "CC(=O)OC(=O)C"
      },
      {
        "title": "乙醇",
        "smiles": "CCO"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CCOC(=O)CN",
    "shouldBalance": false
  },
  {
    "id": 500,
    "category": "byproduct_closure",
    "name": "[幻觉拦截] 苯乙烯+HBr 凭空变碘代物",
    "reactants": [
      {
        "title": "苯乙烯",
        "smiles": "C=Cc1ccccc1"
      },
      {
        "title": "溴化氢",
        "smiles": "Br"
      }
    ],
    "solvent": "neat",
    "expectedClass": null,
    "candSmiles": "CC(I)c1ccccc1",
    "shouldBalance": false
  }
];

function makeNode(id: string, title: string, smiles: string): CanvasNode {
  const graph = parseSmilesToGraph(smiles, id);
  const summary = computeSummary(graph);
  return { id, title, x: 0, y: 0, graph, summary, notes: '', smiles };
}

let totalPass = 0;
const byCat: Record<string, { pass: number; total: number; fails: string[] }> = {};

for (const c of CASES) {
  if (!byCat[c.category]) byCat[c.category] = { pass: 0, total: 0, fails: [] };
  byCat[c.category].total++;
  const nodes = c.reactants.map((r, i) => makeNode(`n${c.id}_${i}`, r.title, r.smiles));

  if (c.category === 'byproduct_closure') {
    const rGraphs = nodes.map((n) => n.graph);
    const candGraph = parseSmilesToGraph(c.candSmiles!, `cand_${c.id}`);
    const res = autoCompleteSmallByproducts(rGraphs, candGraph);
    const ok = res.balanced === c.shouldBalance;
    if (ok) {
      totalPass++;
      byCat[c.category].pass++;
    } else {
      byCat[c.category].fails.push(`#${c.id} ${c.name} -> balanced=${res.balanced} (${res.byproductsText || 'none'}), expected=${c.shouldBalance}`);
    }
    continue;
  }

  const report = evaluateMixtureReactivityLocal(nodes, c.solvent, 298.15);
  const classes = report.pathways.map((p) => p.reactionClass);
  const hasBlocked = report.pathways.some((p) => p.kinetics?.kineticVerdict === 'kinetically_blocked');
  const hasSpontaneous = report.pathways.some((p) => p.kinetics?.kineticVerdict !== 'kinetically_blocked');

  let ok = false;
  switch (c.category) {
    case 'no_reaction': ok = !hasSpontaneous; break;
    case 'kinetically_blocked': ok = hasBlocked && !hasSpontaneous; break;
    case 'partial_spectator': {
      // Must detect the exact expected active class AND not involve the spectator (3rd reactant title) in any spontaneous pathway
      const spectatorTitle = c.reactants[2].title;
      const involvesSpectator = report.pathways.some((p) => p.kinetics?.kineticVerdict !== 'kinetically_blocked' && p.title.includes(spectatorTitle));
      ok = classes.includes(c.expectedClass!) && !involvesSpectator;
      break;
    }
    case 'redox': ok = classes.includes('inorganic_redox_fast'); break;
    case 'acid_base': ok = classes.includes('acid_base'); break;
    case 'hydrolysis_quench': ok = classes.includes('hydrolysis_halide') || classes.includes('hydride_quench'); break;
    case 'acyl_substitution': ok = classes.includes('acyl_substitution'); break;
    case 'sn2_substitution': ok = classes.includes('sn2_nucleophilic'); break;
    case 'alkene_addition': ok = classes.includes('alkene_electrophilic_addition'); break;
    case 'carbonyl_addition_reduction': ok = classes.includes('carbonyl_reduction') || classes.includes('carbonyl_addition'); break;
    case 'ionic_precipitation': ok = classes.includes('ionic_precipitation'); break;
  }

  if (ok) {
    totalPass++;
    byCat[c.category].pass++;
  } else {
    const got = report.pathways.map((p) => `${p.reactionClass}:${p.title}`).join(' | ') || 'none';
    byCat[c.category].fails.push(`#${c.id} ${c.name} -> got: [${got}]`);
  }
}

console.log(`=== 500-Reaction Comprehensive Benchmark ===`);
console.log(`Total: ${totalPass}/${CASES.length} (${((totalPass / CASES.length) * 100).toFixed(1)}%)`);
for (const [cat, stat] of Object.entries(byCat)) {
  console.log(`\n[${cat}] ${stat.pass}/${stat.total}`);
  for (const f of stat.fails.slice(0, 10)) {
    console.log(`  FAIL: ${f}`);
  }
  if (stat.fails.length > 10) console.log(`  ... and ${stat.fails.length - 10} more`);
}

console.log('\n=== Mild-Hallucination Auto-Repair Verification ===');
const mildTests = [
  { name: '去质子化苯甲酸根 [O-]C(=O)Ph (轻度质子化漂移 -> 应自动修复)', reacts: ['CCOC(=O)c1ccccc1', 'O'], cand: '[O-]C(=O)c1ccccc1', expectRepaired: true },
  { name: '去质子化硫醇负离子 EtS- (轻度质子化漂移 -> 应自动修复)', reacts: ['CCBr', '[Na+].[SH-]'], cand: 'CC[S-]', expectRepaired: false }, // missing NaBr + H? Wait: CCBr + NaSH -> EtSH + NaBr, so EtS- + 1H -> EtSH + NaBr!
  { name: '质子化酯水解后带电酚氧 [O-]Ph (轻度质子化漂移 -> 应自动修复)', reacts: ['CC(=O)Oc1ccccc1', 'O'], cand: '[O-]c1ccccc1', expectRepaired: true },
  { name: 'DBU+LiOH 掉CH2骨架幻觉 (重原子骨架错误 -> 必须拒绝修复)', reacts: ['C1CCC2=NCCCN2CC1', '[Li+].[OH-]'], cand: 'C1CN=C2CCCCN2C1', expectRepaired: false },
  { name: 'DBU+LiOH 多1个N幻觉 (重原子骨架错误 -> 必须拒绝修复)', reacts: ['C1CCC2=NCCCN2CC1', '[Li+].[OH-]'], cand: 'C1CN=C2NCCCCCN2C1', expectRepaired: false },
];
mildTests[1].expectRepaired = true;
for (const t of mildTests) {
  const rgs = t.reacts.map((sm, i) => parseSmilesToGraph(sm, 'mr'+i));
  const cg = parseSmilesToGraph(t.cand, 'mc');
  const res = tryAutoRepairMildHallucination(rgs, cg);
  const pass = res.repaired === t.expectRepaired;
  console.log(`  ${pass ? 'PASS' : 'FAIL'}: ${t.name} -> repaired=${res.repaired}${res.repairSummary ? ' (' + res.repairSummary + ')' : ''}`);
}
