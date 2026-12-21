/**
 * Carbene Layer 0 确定性产物图重写引擎（Product Graph Rewriter）
 *
 * 为全部 12 类高确定度基元反应直接生成原子守恒、电荷守恒、价态合法的产物与副产物分子图
 * （零外部依赖，同步纯图重写，可直接落地为画布产物/副产物卡片并通过有理数配平器校验）。
 */

import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import { INSOLUBLE_ION_PAIRS } from './ionicSolubilityRules';
import { formatDisplayFormulaSubscript } from './physicalStateEngine';
import type { AtomNode, BondEdge, ChemGraph } from './types';
import type { PathwayProductSpec } from './propertyReactivityEngine';
import type { SandboxSolvent } from './universalReactionSandbox';

const ALKALI_Z = new Set([3, 11, 19, 37, 55]);
const METAL_CATION_Z = new Set([3, 4, 11, 12, 13, 19, 20, 24, 25, 26, 27, 28, 29, 30, 37, 38, 47, 55, 56, 82]);

const Z_TO_SYMBOL: Record<number, string> = {
  1: 'H', 3: 'Li', 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 11: 'Na', 12: 'Mg',
  13: 'Al', 14: 'Si', 15: 'P', 16: 'S', 17: 'Cl', 19: 'K', 20: 'Ca', 24: 'Cr',
  25: 'Mn', 26: 'Fe', 29: 'Cu', 30: 'Zn', 35: 'Br', 47: 'Ag', 53: 'I', 56: 'Ba', 82: 'Pb',
};

const SYMBOL_TO_Z: Record<string, number> = Object.fromEntries(
  Object.entries(Z_TO_SYMBOL).map(([z, s]) => [s, Number(z)])
);

function alkaliSymbolToZh(sym: string): string {
  switch (sym) {
    case 'Li':
      return '锂';
    case 'Na':
      return '钠';
    case 'K':
      return '钾';
    case 'Rb':
      return '铷';
    case 'Cs':
      return '铯';
    default:
      return sym;
  }
}

function makeAtom(
  id: number,
  z: number,
  charge = 0,
  implicitH = 0,
  x = 0,
  y = 0,
  isAromatic = false
): AtomNode {
  return {
    id,
    element: Z_TO_SYMBOL[z] ?? 'C',
    atomic_num: z,
    formal_charge: charge,
    lone_pairs: 0,
    radical_electrons: 0,
    implicit_h: implicitH,
    is_aromatic: isAromatic,
    pos_2d: [x, y],
    pos_3d: null,
  };
}

/** 宽松 bond 字面量：缺 id/stereo 时由 makeRawGraph 自动补齐 */
type LooseBond = { from: number; to: number; order: number; id?: number; stereo?: BondEdge['stereo']; is_aromatic?: boolean };

/** 把宽松 bond 归一化成完整的 BondEdge（补 id 与 stereo） */
function normalizeBonds(bonds: LooseBond[]): BondEdge[] {
  return bonds.map((b, idx) => ({
    id: b.id ?? idx + 1,
    from: b.from,
    to: b.to,
    order: b.order,
    stereo: b.stereo ?? 'None',
    ...(b.is_aromatic !== undefined ? { is_aromatic: b.is_aromatic } : {}),
  }));
}

function makeRawGraph(id: string, atoms: AtomNode[], bonds: LooseBond[]): ChemGraph {
  return {
    id,
    revision: 1,
    atoms,
    bonds: normalizeBonds(bonds),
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
}

function buildAdj(g: ChemGraph): Map<number, Array<{ to: number; order: number; is_aromatic?: boolean }>> {
  const adj = new Map<number, Array<{ to: number; order: number; is_aromatic?: boolean }>>();
  for (const a of g.atoms) adj.set(a.id, []);
  for (const b of g.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order, is_aromatic: b.is_aromatic });
    adj.get(b.to)?.push({ to: b.from, order: b.order, is_aromatic: b.is_aromatic });
  }
  return adj;
}

/** 重新连续编号原子 1..N、清理悬空键、运行本地价层感知并验证有机重原子价态合法性 */
export function finalizeAndValidateGraph(g: ChemGraph, idSuffix: string): ChemGraph | null {
  if (g.atoms.length === 0) return null;
  const idMap = new Map<number, number>();
  const newAtoms: AtomNode[] = g.atoms.map((a, idx) => {
    const nid = idx + 1;
    idMap.set(a.id, nid);
    return {
      ...a,
      id: nid,
      element: a.element || Z_TO_SYMBOL[a.atomic_num] || 'C',
      implicit_h: Math.max(0, a.implicit_h ?? 0),
      formal_charge: a.formal_charge ?? 0,
    };
  });
  const newBonds: BondEdge[] = [];
  const seen = new Set<string>();
  for (const b of g.bonds) {
    const f = idMap.get(b.from);
    const t = idMap.get(b.to);
    if (!f || !t || f === t) continue;
    const key = f < t ? `${f}-${t}` : `${t}-${f}`;
    if (seen.has(key)) continue;
    seen.add(key);
    newBonds.push({ ...b, from: f, to: t });
  }

  const raw = makeRawGraph(`l0-prod-${idSuffix}`, newAtoms, newBonds);
  const analyzed = analyzeGraphLocal(raw, false).graph;

  // 严格价态守卫：禁止五价碳、负隐式氢或超价卤素/氧
  const boSum = new Map<number, number>();
  for (const b of analyzed.bonds) {
    const ord = b.is_aromatic ? 1.5 : b.order;
    boSum.set(b.from, (boSum.get(b.from) ?? 0) + ord);
    boSum.set(b.to, (boSum.get(b.to) ?? 0) + ord);
  }
  const adjVal = buildAdj(analyzed);
  const aMapVal = new Map(analyzed.atoms.map((a) => [a.id, a]));
  for (const a of analyzed.atoms) {
    if ((a.implicit_h ?? 0) < 0) return null;
    const totalVal = (boSum.get(a.id) ?? 0) + (a.implicit_h ?? 0);
    if (a.atomic_num === 6 && totalVal > 4.6) return null; // 禁止五价碳
    if (a.atomic_num === 7 && totalVal > 4.6) return null;
    if (a.atomic_num === 8 && totalVal > 3.6) return null;
    if (a.atomic_num === 9 && totalVal > 1.5 && a.formal_charge === 0) return null;
    if ([17, 35, 53].includes(a.atomic_num)) {
      const bondedToOxOrF = (adjVal.get(a.id) ?? []).some((e) => {
        const z = aMapVal.get(e.to)?.atomic_num ?? 0;
        return z === 8 || z === 9;
      });
      if (bondedToOxOrF) {
        if (totalVal > 7.5) return null; // 含氧卤酸/高价卤素最高 7 价（如 ClO4-、IO4-）
      } else if (totalVal > 1.5 && a.formal_charge === 0) {
        return null;
      }
    }
  }
  return analyzed;
}

/** 按连通分量拆分子图 */
function splitConnectedComponents(g: ChemGraph): ChemGraph[] {
  const adj = buildAdj(g);
  const visited = new Set<number>();
  const comps: ChemGraph[] = [];
  for (const a of g.atoms) {
    if (visited.has(a.id)) continue;
    const ids = new Set<number>();
    const queue = [a.id];
    visited.add(a.id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      ids.add(cur);
      for (const e of adj.get(cur) ?? []) {
        if (!visited.has(e.to)) {
          visited.add(e.to);
          queue.push(e.to);
        }
      }
    }
    const subAtoms = g.atoms.filter((x) => ids.has(x.id)).map((x) => ({ ...x }));
    const subBonds = g.bonds.filter((b) => ids.has(b.from) && ids.has(b.to)).map((b) => ({ ...b }));
    comps.push(makeRawGraph(`${g.id}-c${comps.length}`, subAtoms, subBonds));
  }
  return comps;
}

/** 从指定原子剥离 1 个氢（显式 H 或隐式 H） */
function stripOneH(g: ChemGraph, atomId: number): boolean {
  const atom = g.atoms.find((a) => a.id === atomId);
  if (!atom) return false;
  const hBond = g.bonds.find((b) => {
    const otherId = b.from === atomId ? b.to : b.to === atomId ? b.from : null;
    if (otherId === null) return false;
    return g.atoms.find((a) => a.id === otherId)?.atomic_num === 1;
  });
  if (hBond) {
    const hId = hBond.from === atomId ? hBond.to : hBond.from;
    g.bonds = g.bonds.filter((b) => b.from !== hId && b.to !== hId);
    g.atoms = g.atoms.filter((a) => a.id !== hId);
    return true;
  }
  if ((atom.implicit_h ?? 0) > 0) {
    atom.implicit_h -= 1;
    return true;
  }
  return false;
}

/** 合并两张图并在 (atomA, atomB) 之间建立指定阶数共价键 */
function mergeAndBond(
  gA: ChemGraph,
  atomA: number,
  gB: ChemGraph,
  atomB: number,
  order: number,
  idSuffix: string
): ChemGraph | null {
  const aCopy = cloneGraph(gA);
  const bCopy = cloneGraph(gB);
  const maxIdA = aCopy.atoms.reduce((m, a) => Math.max(m, a.id), 0);
  const maxXA = aCopy.atoms.reduce((m, a) => Math.max(m, a.pos_2d?.[0] ?? 0), 0);
  const minXB = bCopy.atoms.reduce((m, a) => Math.min(m, a.pos_2d?.[0] ?? 0), 0);
  const shiftX = maxXA - minXB + 95;

  const shiftedBAtoms = bCopy.atoms.map((a) => ({
    ...a,
    id: a.id + maxIdA,
    pos_2d: [(a.pos_2d?.[0] ?? 0) + shiftX, a.pos_2d?.[1] ?? 0] as [number, number],
  }));
  const shiftedBBonds = bCopy.bonds.map((b) => ({
    ...b,
    from: b.from + maxIdA,
    to: b.to + maxIdA,
  }));
  const merged = makeRawGraph(
    `merged-${idSuffix}`,
    [...aCopy.atoms, ...shiftedBAtoms],
    [...aCopy.bonds, ...shiftedBBonds, { from: atomA, to: atomB + maxIdA, order, is_aromatic: false }]
  );
  return finalizeAndValidateGraph(merged, idSuffix);
}

/** 将两个孤立片段（如阳离子 + 阴离子）合在同一张离子盐图中 */
function combineFragmentsAsSalt(frags: ChemGraph[], idSuffix: string): ChemGraph | null {
  const atoms: AtomNode[] = [];
  const bonds: BondEdge[] = [];
  let idOffset = 0;
  let xOffset = 0;
  for (const f of frags) {
    const minX = f.atoms.reduce((m, a) => Math.min(m, a.pos_2d?.[0] ?? 0), 0);
    const maxX = f.atoms.reduce((m, a) => Math.max(m, a.pos_2d?.[0] ?? 0), 0);
    for (const a of f.atoms) {
      atoms.push({
        ...a,
        id: a.id + idOffset,
        pos_2d: [(a.pos_2d?.[0] ?? 0) - minX + xOffset, a.pos_2d?.[1] ?? 0],
      });
    }
    for (const b of f.bonds) {
      bonds.push({ ...b, from: b.from + idOffset, to: b.to + idOffset });
    }
    idOffset += f.atoms.reduce((m, a) => Math.max(m, a.id), 0);
    xOffset += Math.max(70, maxX - minX + 70);
  }
  return finalizeAndValidateGraph(makeRawGraph(`salt-${idSuffix}`, atoms, bonds), idSuffix);
}

/** 构造常用小分子/无机离子的精确标准图 */
export function buildStandardSmallGraph(key: string, suffix = key): ChemGraph | null {
  const mk = (atoms: AtomNode[], bonds: LooseBond[] = []) =>
    finalizeAndValidateGraph(makeRawGraph(`std-${suffix}`, atoms, bonds), suffix);

  switch (key) {
    case 'H2O':
      return mk([makeAtom(1, 8, 0, 2, 0, 0)]);
    case 'CO2':
      return mk(
        [makeAtom(1, 8, 0, 0, -55, 0), makeAtom(2, 6, 0, 0, 0, 0), makeAtom(3, 8, 0, 0, 55, 0)],
        [{ from: 1, to: 2, order: 2 }, { from: 2, to: 3, order: 2 }]
      );
    case 'H2':
      return mk([makeAtom(1, 1, 0, 0, -25, 0), makeAtom(2, 1, 0, 0, 25, 0)], [{ from: 1, to: 2, order: 1 }]);
    case 'O2':
      return mk([makeAtom(1, 8, 0, 0, -30, 0), makeAtom(2, 8, 0, 0, 30, 0)], [{ from: 1, to: 2, order: 2 }]);
    case 'KCl':
      return mk([makeAtom(1, 19, 1, 0, -35, 0), makeAtom(2, 17, -1, 0, 35, 0)]);
    case 'NaCl':
      return mk([makeAtom(1, 11, 1, 0, -35, 0), makeAtom(2, 17, -1, 0, 35, 0)]);
    case 'SO2':
      return mk(
        [makeAtom(1, 8, 0, 0, -50, 25), makeAtom(2, 16, 0, 0, 0, 0), makeAtom(3, 8, 0, 0, 50, 25)],
        [{ from: 1, to: 2, order: 2 }, { from: 2, to: 3, order: 2 }]
      );
    case 'HCl':
      return mk([makeAtom(1, 17, 0, 1, 0, 0)]);
    case 'HBr':
      return mk([makeAtom(1, 35, 0, 1, 0, 0)]);
    case 'HI':
      return mk([makeAtom(1, 53, 0, 1, 0, 0)]);
    case 'I2':
      return mk([makeAtom(1, 53, 0, 0, -35, 0), makeAtom(2, 53, 0, 0, 35, 0)], [{ from: 1, to: 2, order: 1 }]);
    case 'Br2':
      return mk([makeAtom(1, 35, 0, 0, -35, 0), makeAtom(2, 35, 0, 0, 35, 0)], [{ from: 1, to: 2, order: 1 }]);
    case 'HPO3^2-':
      return mk(
        [
          makeAtom(1, 15, 0, 1, 0, 0),
          makeAtom(2, 8, 0, 0, 0, -55),
          makeAtom(3, 8, -1, 0, -50, 35),
          makeAtom(4, 8, -1, 0, 50, 35),
        ],
        [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]
      );
    case 'SO3^2-':
      return mk(
        [
          makeAtom(1, 16, 0, 0, 0, 0),
          makeAtom(2, 8, 0, 0, 0, -55),
          makeAtom(3, 8, -1, 0, -50, 35),
          makeAtom(4, 8, -1, 0, 50, 35),
        ],
        [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]
      );
    case 'Cl2':
      return mk([makeAtom(1, 17, 0, 0, -35, 0), makeAtom(2, 17, 0, 0, 35, 0)], [{ from: 1, to: 2, order: 1 }]);
    case 'H3PO3': // 亚磷酸 H-P(=O)(OH)2
      return mk(
        [
          makeAtom(1, 15, 0, 1, 0, 0),
          makeAtom(2, 8, 0, 0, 0, -55),
          makeAtom(3, 8, 0, 1, -50, 40),
          makeAtom(4, 8, 0, 1, 50, 40),
        ],
        [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]
      );
    case 'H3PO4': // 磷酸 O=P(OH)3
      return mk(
        [
          makeAtom(1, 15, 0, 0, 0, 0),
          makeAtom(2, 8, 0, 0, 0, -55),
          makeAtom(3, 8, 0, 1, -55, 0),
          makeAtom(4, 8, 0, 1, 55, 0),
          makeAtom(5, 8, 0, 1, 0, 55),
        ],
        [
          { from: 1, to: 2, order: 2 },
          { from: 1, to: 3, order: 1 },
          { from: 1, to: 4, order: 1 },
          { from: 1, to: 5, order: 1 },
        ]
      );
    case 'PO4^3-':
      return mk(
        [
          makeAtom(1, 15, 0, 0, 0, 0),
          makeAtom(2, 8, 0, 0, 0, -55),
          makeAtom(3, 8, -1, 0, -55, 0),
          makeAtom(4, 8, -1, 0, 55, 0),
          makeAtom(5, 8, -1, 0, 0, 55),
        ],
        [
          { from: 1, to: 2, order: 2 },
          { from: 1, to: 3, order: 1 },
          { from: 1, to: 4, order: 1 },
          { from: 1, to: 5, order: 1 },
        ]
      );
    case 'SO4^2-':
      return mk(
        [
          makeAtom(1, 16, 0, 0, 0, 0),
          makeAtom(2, 8, 0, 0, 0, -55),
          makeAtom(3, 8, 0, 0, 0, 55),
          makeAtom(4, 8, -1, 0, -55, 0),
          makeAtom(5, 8, -1, 0, 55, 0),
        ],
        [
          { from: 1, to: 2, order: 2 },
          { from: 1, to: 3, order: 2 },
          { from: 1, to: 4, order: 1 },
          { from: 1, to: 5, order: 1 },
        ]
      );
    case 'CO3^2-':
      return mk(
        [
          makeAtom(1, 6, 0, 0, 0, 0),
          makeAtom(2, 8, 0, 0, 0, -55),
          makeAtom(3, 8, -1, 0, -50, 35),
          makeAtom(4, 8, -1, 0, 50, 35),
        ],
        [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]
      );
    case 'NO3-':
      return mk(
        [
          makeAtom(1, 7, 1, 0, 0, 0),
          makeAtom(2, 8, 0, 0, 0, -55),
          makeAtom(3, 8, -1, 0, -50, 35),
          makeAtom(4, 8, -1, 0, 50, 35),
        ],
        [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]
      );
    case 'OH-':
      return mk([makeAtom(1, 8, -1, 1, 0, 0)]);
    case 'S4O6^2-': // 连四硫酸根 [O-]S(=O)(=O)-S-S-S(=O)(=O)[O-]
      return mk(
        [
          makeAtom(1, 8, -1, 0, -140, 0),
          makeAtom(2, 16, 0, 0, -90, 0),
          makeAtom(3, 8, 0, 0, -90, -50),
          makeAtom(4, 8, 0, 0, -90, 50),
          makeAtom(5, 16, 0, 0, -30, 0),
          makeAtom(6, 16, 0, 0, 30, 0),
          makeAtom(7, 16, 0, 0, 90, 0),
          makeAtom(8, 8, 0, 0, 90, -50),
          makeAtom(9, 8, 0, 0, 90, 50),
          makeAtom(10, 8, -1, 0, 140, 0),
        ],
        [
          { from: 1, to: 2, order: 1 },
          { from: 2, to: 3, order: 2 },
          { from: 2, to: 4, order: 2 },
          { from: 2, to: 5, order: 1 },
          { from: 5, to: 6, order: 1 },
          { from: 6, to: 7, order: 1 },
          { from: 7, to: 8, order: 2 },
          { from: 7, to: 9, order: 2 },
          { from: 7, to: 10, order: 1 },
        ]
      );
    case 'MnO2':
      return mk(
        [makeAtom(1, 8, 0, 0, -50, 0), makeAtom(2, 25, 0, 0, 0, 0), makeAtom(3, 8, 0, 0, 50, 0)],
        [{ from: 1, to: 2, order: 2 }, { from: 2, to: 3, order: 2 }]
      );
    case 'Cr2O3':
      return mk(
        [
          makeAtom(1, 8, 0, 0, -90, 0),
          makeAtom(2, 24, 0, 0, -45, 0),
          makeAtom(3, 8, 0, 0, 0, 0),
          makeAtom(4, 24, 0, 0, 45, 0),
          makeAtom(5, 8, 0, 0, 90, 0),
        ],
        [
          { from: 1, to: 2, order: 2 },
          { from: 2, to: 3, order: 1 },
          { from: 3, to: 4, order: 1 },
          { from: 4, to: 5, order: 2 },
        ]
      );
    case 'AlO2-':
      return mk(
        [makeAtom(1, 8, -1, 0, -45, 0), makeAtom(2, 13, 0, 0, 0, 0), makeAtom(3, 8, 0, 0, 45, 0)],
        [{ from: 1, to: 2, order: 1 }, { from: 2, to: 3, order: 2 }]
      );
    case 'BO2-':
      return mk(
        [makeAtom(1, 8, -1, 0, -45, 0), makeAtom(2, 5, 0, 0, 0, 0), makeAtom(3, 8, 0, 0, 45, 0)],
        [{ from: 1, to: 2, order: 1 }, { from: 2, to: 3, order: 2 }]
      );
    case 'Al2O3':
      return mk(
        [
          makeAtom(1, 8, 0, 0, -90, 0),
          makeAtom(2, 13, 0, 0, -45, 0),
          makeAtom(3, 8, 0, 0, 0, 0),
          makeAtom(4, 13, 0, 0, 45, 0),
          makeAtom(5, 8, 0, 0, 90, 0),
        ],
        [
          { from: 1, to: 2, order: 2 },
          { from: 2, to: 3, order: 1 },
          { from: 3, to: 4, order: 1 },
          { from: 4, to: 5, order: 2 },
        ]
      );
    case 'i-C4H10':
      return mk(
        [
          makeAtom(1, 6, 0, 1, 0, 0),
          makeAtom(2, 6, 0, 3, 0, -52),
          makeAtom(3, 6, 0, 3, -45, 26),
          makeAtom(4, 6, 0, 3, 45, 26),
        ],
        [{ from: 1, to: 2, order: 1 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]
      );
    case 'i-C4H8':
      return mk(
        [
          makeAtom(1, 6, 0, 0, 0, 0),
          makeAtom(2, 6, 0, 2, 0, -52),
          makeAtom(3, 6, 0, 3, -45, 26),
          makeAtom(4, 6, 0, 3, 45, 26),
        ],
        [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]
      );
    case 'Al(OH)3':
      return mk(
        [
          makeAtom(1, 13, 0, 0, 0, 0),
          makeAtom(2, 8, 0, 1, 0, -55),
          makeAtom(3, 8, 0, 1, -50, 35),
          makeAtom(4, 8, 0, 1, 50, 35),
        ],
        [{ from: 1, to: 2, order: 1 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]
      );
    case 'EtOH':
      return mk(
        [
          makeAtom(1, 6, 0, 3, -55, 0),
          makeAtom(2, 6, 0, 2, 0, 0),
          makeAtom(3, 8, 0, 1, 55, 0),
        ],
        [{ from: 1, to: 2, order: 1 }, { from: 2, to: 3, order: 1 }]
      );
    default:
      return null;
  }
}

/** 解析离子标签（支持单原子与常见多原子阴离子如 SO4^2- / CO3^2- / OH- / NO3- / PO4^3-） */
function parseIonSpec(label: string): { graph: ChemGraph; charge: number } | null {
  const polyMap: Record<string, { key: string; charge: number }> = {
    'SO4^2-': { key: 'SO4^2-', charge: -2 },
    'CO3^2-': { key: 'CO3^2-', charge: -2 },
    'NO3-': { key: 'NO3-', charge: -1 },
    'OH-': { key: 'OH-', charge: -1 },
    'PO4^3-': { key: 'PO4^3-', charge: -3 },
    'S4O6^2-': { key: 'S4O6^2-', charge: -2 },
    'HPO3^2-': { key: 'HPO3^2-', charge: -2 },
    'SO3^2-': { key: 'SO3^2-', charge: -2 },
    'AlO2-': { key: 'AlO2-', charge: -1 },
    'BO2-': { key: 'BO2-', charge: -1 },
  };
  if (polyMap[label]) {
    const g = buildStandardSmallGraph(polyMap[label].key, label.replace(/[^a-zA-Z0-9]/g, ''));
    return g ? { graph: g, charge: polyMap[label].charge } : null;
  }
  const m = /^([A-Z][a-z]?)(\d*)\^?(\d*)([+-])$/.exec(label);
  if (!m) return null;
  const z = SYMBOL_TO_Z[m[1]];
  if (!z) return null;
  const mag = (m[2] ? Number(m[2]) : 0) || (m[3] ? Number(m[3]) : 0) || 1;
  const charge = m[4] === '+' ? mag : -mag;
  const g = finalizeAndValidateGraph(makeRawGraph(`ion-${m[1]}`, [makeAtom(1, z, charge, 0, 0, 0)], []), m[1]);
  return g ? { graph: g, charge } : null;
}

/** 将离子片段（原子计数 + 电荷）映射回沉淀/Ksp 表使用的标准离子标签 */
const POLY_ANION_BY_KEY: Record<string, string> = {
  HO: 'OH-',
  O4S: 'SO4^2-',
  CO3: 'CO3^2-',
  NO3: 'NO3-',
  O4P: 'PO4^3-',
  O3S: 'SO3^2-',
  AlO2: 'AlO2-',
  BO2: 'BO2-',
  HO3P: 'HPO3^2-',
};

/** 1. 通用离子对构图器（同时支持单原子与多原子阴离子：AgCl, BaSO4, CaCO3, Cu(OH)2, NaNO3, Li3PO4 等） */
export function buildFullIonPairGraph(cation: string, anion: string, suffix: string): ChemGraph | null {
  const c = parseIonSpec(cation);
  const a = parseIonSpec(anion);
  if (!c || !a || c.charge <= 0 || a.charge >= 0) return null;
  const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
  const g = gcd(c.charge, -a.charge);
  const nCat = -a.charge / g;
  const nAn = c.charge / g;
  const frags: ChemGraph[] = [];
  for (let i = 0; i < nCat; i++) frags.push(cloneGraph(c.graph));
  for (let i = 0; i < nAn; i++) frags.push(cloneGraph(a.graph));
  return combineFragmentsAsSalt(frags, suffix);
}

/** 识别离子盐图中的旁观阳离子、阴离子与中性分子片段 */
function splitSaltSpectatorCations(g: ChemGraph): {
  cations: ChemGraph[];
  anions: ChemGraph[];
  neutrals: ChemGraph[];
} {
  const comps = splitConnectedComponents(g);
  const cations: ChemGraph[] = [];
  const anions: ChemGraph[] = [];
  const neutrals: ChemGraph[] = [];
  for (const c of comps) {
    const q = c.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
    if (q > 0 && c.atoms.length === 1 && METAL_CATION_Z.has(c.atoms[0].atomic_num)) {
      cations.push(c);
    } else if (q < 0) {
      anions.push(c);
    } else {
      neutrals.push(c);
    }
  }
  return { cations, anions, neutrals };
}

/** 1b. 完整离子复分解沉淀产物构造器（全部难溶物 + 旁观可溶盐 + 水合水，保证整式可精确配平）
 * 支持多阳离子/多阴离子盐（如 KAl(SO4)2·12H2O + Ba(OH)2 → BaSO4↓ + Al(OH)3↓ + K2SO4 + H2O），
 * 不再简单取第一个旁观阳离子/阴离子配对而把 Al(OH)3 等难溶物错当“可溶盐副产物”。 */
export function buildIonicPrecipitationProducts(
  g1: ChemGraph,
  g2: ChemGraph,
  catLabel: string,
  anLabel: string,
  pptTitle: string
): PathwayProductSpec[] | null {
  interface IonUnit { label: string; graph: ChemGraph; src: 1 | 2; }
  const collectIons = (g: ChemGraph, src: 1 | 2) => {
    const cations: IonUnit[] = [];
    const anions: IonUnit[] = [];
    let waterCount = 0;
    for (const c of splitConnectedComponents(g)) {
      const q = c.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
      if (q === 0) {
        if (computeSummary(c).formula === 'H2O') waterCount += 1;
        continue;
      }
      if (q > 0) {
        if (c.atoms.length === 1 && METAL_CATION_Z.has(c.atoms[0].atomic_num)) {
          const z = c.atoms[0].atomic_num;
          const sym = Z_TO_SYMBOL[z];
          if (sym) cations.push({ label: sym + (q > 1 ? String(q) : '') + '+', graph: c, src });
        }
        continue;
      }
      // 先统计包含隐式氢的总原子数以识别 [OH-] 这类"单原子 + 隐式 H"的阴离子片段：
      // OH- 在图中常表示为带 implicit_h=1 的单个 O，不能误标成 O- 而漏掉 Al(OH)3 沉淀与 K2SO4 旁观盐。
      const counts: Record<string, number> = {};
      for (const a of c.atoms) {
        const s = Z_TO_SYMBOL[a.atomic_num];
        if (!s) continue;
        counts[s] = (counts[s] ?? 0) + 1;
        if ((a.implicit_h ?? 0) > 0) counts.H = (counts.H ?? 0) + (a.implicit_h ?? 0);
      }
      const totalAtoms = Object.values(counts).reduce((sum, n) => sum + n, 0);
      let label: string | null = null;
      if (totalAtoms === 1) {
        const z = c.atoms[0].atomic_num;
        const sym = Z_TO_SYMBOL[z];
        if (sym) label = q < -1 ? sym + '^' + String(-q) + '-' : sym + '-';
      } else {
        const key = Object.keys(counts).sort().map((s) => s + (counts[s] > 1 ? String(counts[s]) : '')).join('');
        const polyLabel = POLY_ANION_BY_KEY[key];
        if (polyLabel) label = polyLabel;
      }
      if (label) anions.push({ label, graph: c, src });
    }
    return { cations, anions, waterCount };
  };
  const inv1 = collectIons(g1, 1);
  const inv2 = collectIons(g2, 2);
  const uniq = (units: IonUnit[]): IonUnit[] => {
    const seen = new Set<string>();
    return units.filter((u) => {
      if (seen.has(u.label)) return false;
      seen.add(u.label);
      return true;
    });
  };
  const allCations = uniq([...inv1.cations, ...inv2.cations]);
  const allAnions = uniq([...inv1.anions, ...inv2.anions]);

  // 沉淀集合 = 入口检测到的难溶对 + 混合物中其余全部不溶离子对（如 Al3+ + OH- → Al(OH)3↓）
  const precipitates = new Map<string, { cat: string; an: string; title: string }>();
  const addPrecipitate = (cat: string, an: string, title: string) => {
    const key = cat + '|' + an;
    if (!precipitates.has(key)) precipitates.set(key, { cat, an, title });
  };
  addPrecipitate(catLabel, anLabel, pptTitle);
  for (const c of allCations) {
    const row = INSOLUBLE_ION_PAIRS[c.label];
    if (!row) continue;
    for (const a of allAnions) {
      const t = row[a.label];
      if (t) addPrecipitate(c.label, a.label, t);
    }
  }

  const products: PathwayProductSpec[] = [];
  for (const p of precipitates.values()) {
    const graph = buildFullIonPairGraph(p.cat, p.an, p.cat + '-' + p.an);
    if (!graph) continue;
    products.push({ graph, title: p.title, coeff: 1, notes: '难溶离子化合物沉淀' });
  }
  if (products.length === 0) return null;

  const precipCats = new Set(Array.from(precipitates.values()).map((p) => p.cat));
  const precipAns = new Set(Array.from(precipitates.values()).map((p) => p.an));
  const spectatorCations = allCations.filter((c) => !precipCats.has(c.label));
  const spectatorAnions = allAnions.filter((a) => !precipAns.has(a.label));

  const CATION_ZH: Record<string, string> = {
    'K+': '钾', 'Na+': '钠', 'Li+': '锂', 'NH4+': '铵', 'H+': '氢',
    'Ag+': '银', 'Cu+': '亚铜', 'Cu2+': '铜', 'Fe2+': '亚铁', 'Fe3+': '铁',
    'Ca2+': '钙', 'Mg2+': '镁', 'Ba2+': '钡', 'Sr2+': '锶', 'Zn2+': '锌',
    'Pb2+': '铅', 'Mn2+': '锰', 'Al3+': '铝', 'Cr3+': '铬', 'Ni2+': '镍',
    'Co2+': '钴', 'Hg2+': '汞', 'Cd2+': '镉', 'Sn2+': '亚锡',
  };
  const ANION_ZH: Record<string, string> = {
    'SO4^2-': '硫酸', 'SO42-': '硫酸', 'HSO4-': '硫酸氢',
    'NO3-': '硝酸', 'NO2-': '亚硝酸',
    'Cl-': '氯化', 'Br-': '溴化', 'I-': '碘化', 'F-': '氟化', 'S2-': '硫化', 'S^2-': '硫化',
    'CN-': '氰化', 'SCN-': '硫氰酸',
    'CO3^2-': '碳酸', 'CO32-': '碳酸', 'HCO3-': '碳酸氢',
    'PO4^3-': '磷酸', 'PO43-': '磷酸', 'HPO4^2-': '磷酸氢', 'H2PO4-': '磷酸二氢',
    'SO3^2-': '亚硫酸', 'SO32-': '亚硫酸', 'HSO3-': '亚硫酸氢',
    'S2O3^2-': '硫代硫酸', 'SiO3^2-': '硅酸',
    'OH-': '氢氧化', 'ClO-': '次氯酸', 'ClO3-': '氯酸', 'ClO4-': '高氯酸',
    'MnO4-': '高锰酸', 'CrO4^2-': '铬酸', 'Cr2O7^2-': '重铬酸',
    'CH3COO-': '乙酸', 'AcO-': '乙酸', 'C2O4^2-': '草酸', 'AlO2-': '偏铝酸',
  };
  const formatSaltTitleZh = (cat: string, an: string, g: ChemGraph): string => {
    const cName = CATION_ZH[cat];
    const aName = ANION_ZH[an];
    if (cName && aName) {
      if (cat === 'H+') {
        if (aName.endsWith('化')) return `氢${aName.slice(0, -1)}酸`;
        if (aName === '氢氧化') return '水';
        return aName;
      }
      if (aName.endsWith('化') || aName === '氢氧化') return `${aName}${cName}`;
      return `${aName}${cName}`;
    }
    return formatDisplayFormulaSubscript(g) || `${cat}${an}`;
  };

  const addedSaltKeys = new Set<string>();
  const pushSalt = (cat: string, an: string) => {
    const key = cat + '|' + an;
    if (addedSaltKeys.has(key)) return;
    const graph = buildFullIonPairGraph(cat, an, 'spec-' + cat + '-' + an);
    if (!graph) return;
    addedSaltKeys.add(key);
    products.push({
      graph,
      title: formatSaltTitleZh(cat, an, graph),
      coeff: 1,
      isByproduct: true,
      notes: '复分解反应生成的旁观可溶盐',
    });
  };

  if (spectatorCations.length > 0 && spectatorAnions.length > 0) {
    for (const c of spectatorCations) {
      // 交叉配对：阳离子提供方中的旁观阳离子与阴离子提供方的旁观阴离子成盐（AgNO3+NaCl → NaNO3）
      const partner = spectatorAnions.find((a) => a.src !== c.src) ?? spectatorAnions[0];
      if (partner) pushSalt(c.label, partner.label);
    }
  } else if (spectatorCations.length > 0) {
    // 无旁观阴离子（如 KAl(SO4)2 中 SO4 既参与 BaSO4 沉淀又有剩余）：与阳离子同源盐中的阴离子配对 → K2SO4
    for (const c of spectatorCations) {
      const srcInv = c.src === 1 ? inv1 : inv2;
      const partner = srcInv.anions[0];
      if (partner) pushSalt(c.label, partner.label);
    }
  } else if (spectatorAnions.length > 0) {
    // 酸作为阴离子源（如 BaCl2 + H2SO4 → BaSO4↓ + 2 HCl）：给旁观阴离子补质子成酸
    for (const a of spectatorAnions) {
      const protonated = cloneGraph(a.graph);
      const negAtom = protonated.atoms.find((x) => (x.formal_charge ?? 0) < 0);
      if (!negAtom) continue;
      const addH = Math.abs(negAtom.formal_charge ?? 0);
      negAtom.formal_charge = 0;
      negAtom.implicit_h = (negAtom.implicit_h ?? 0) + addH;
      const acidBp = finalizeAndValidateGraph(protonated, 'spec-acid-' + a.label);
      if (acidBp) {
        products.push({
          graph: acidBp,
          title: '游离酸副产物',
          coeff: 1,
          isByproduct: true,
          notes: '复分解沉淀释放的游离酸副产物',
        });
      }
    }
  }

  // 释放反应物中的结晶水/水合水，保持整式原子守恒（例如十二水硫酸铝钾 → 12 H2O）
  const waterCount = inv1.waterCount + inv2.waterCount;
  if (waterCount > 0) {
    const h2o = buildStandardSmallGraph('H2O', 'spec-hydrate-water');
    if (h2o) {
      products.push({
        graph: h2o,
        title: '水',
        coeff: 1,
        isByproduct: true,
        notes: '反应物中的水合水/结晶水（' + waterCount + ' 分子）',
      });
    }
  }
  return products;
}

/** 2. 增强版酸碱质子转移产物构造器（修复显式 H 脱质子、多阳离子精准 1:1 转移、碳酸自动分解 H2O + CO2↑） */
export function buildEnhancedProtonTransferProducts(
  acidGraph: ChemGraph,
  acidProtonAtomId: number,
  acidTitle: string,
  baseGraph: ChemGraph,
  baseAcceptorAtomId: number,
  baseTitle: string
): PathwayProductSpec[] | null {
  const acid = cloneGraph(acidGraph);
  const base = cloneGraph(baseGraph);

  let acidHeavyAtom = acid.atoms.find((a) => a.id === acidProtonAtomId);
  if (!acidHeavyAtom) return null;

  if (acidHeavyAtom.atomic_num === 1) {
    // 传入的是显式 H 原子：找到它所连的重原子，删除该 H 并将重原子电荷 -1
    const bond = acid.bonds.find((b) => b.from === acidHeavyAtom!.id || b.to === acidHeavyAtom!.id);
    if (!bond) return null;
    const carrierId = bond.from === acidHeavyAtom.id ? bond.to : bond.from;
    const carrier = acid.atoms.find((a) => a.id === carrierId);
    if (!carrier) return null;
    acid.bonds = acid.bonds.filter((b) => b.from !== acidHeavyAtom!.id && b.to !== acidHeavyAtom!.id);
    acid.atoms = acid.atoms.filter((a) => a.id !== acidHeavyAtom!.id);
    carrier.formal_charge = (carrier.formal_charge ?? 0) - 1;
    acidHeavyAtom = carrier;
  } else {
    if (!stripOneH(acid, acidHeavyAtom.id)) return null;
    acidHeavyAtom.formal_charge = (acidHeavyAtom.formal_charge ?? 0) - 1;
  }

  const baseAtom = base.atoms.find((a) => a.id === baseAcceptorAtomId);
  if (!baseAtom) return null;
  baseAtom.implicit_h = (baseAtom.implicit_h ?? 0) + 1;
  baseAtom.formal_charge = (baseAtom.formal_charge ?? 0) + 1;

  // 特判：二价碱土金属氢氧化物 M(OH)2（Ca(OH)2 / Ba(OH)2 / Mg(OH)2）与一元酸 HA 反应 -> M(A)2 + 2 H2O
  const divalentCat = base.atoms.find(
    (a) => [12, 20, 38, 56].includes(a.atomic_num) && (a.formal_charge ?? 0) === 2
  );
  const baseOhAtoms = base.atoms.filter(
    (a) => a.atomic_num === 8 && (a.formal_charge ?? 0) === -1 && ((a.implicit_h ?? 0) === 1)
  );
  if (divalentCat && baseOhAtoms.length === 2 && (acidHeavyAtom.formal_charge ?? 0) === -1) {
    const catFrag = makeRawGraph('div-cat', [{ ...divalentCat, id: 1, pos_2d: [0, 0] }], []);
    const saltGraph = combineFragmentsAsSalt([catFrag, cloneGraph(acid), cloneGraph(acid)], 'pt-div-salt');
    const h2o = buildStandardSmallGraph('H2O', 'pt-div-h2o');
    if (saltGraph && h2o) {
      return [
        {
          graph: saltGraph,
          title: `${acidTitle}盐`,
          coeff: 1,
          notes: '二价碱土氢氧化物完全中和生成的盐',
        },
        {
          graph: h2o,
          title: '水',
          coeff: 2,
          isByproduct: true,
          notes: '酸碱中和生成的水',
        },
      ];
    }
  }

  // 精准搬运 1 个电荷当量的碱金属旁观阳离子给共轭碱成盐（修复 Na2CO3 把两个 Na+ 全搬走的 Bug）
  let movedSalt = false;
  if ((acidHeavyAtom.formal_charge ?? 0) < 0) {
    const neededCharge = Math.abs(acidHeavyAtom.formal_charge);
    const freeAlkali = base.atoms.filter(
      (a) => ALKALI_Z.has(a.atomic_num) && (a.formal_charge ?? 0) > 0
    );
    let movedCharge = 0;
    const toMove: AtomNode[] = [];
    for (const cat of freeAlkali) {
      if (movedCharge + (cat.formal_charge ?? 0) <= neededCharge) {
        toMove.push(cat);
        movedCharge += cat.formal_charge ?? 0;
      }
    }
    if (toMove.length > 0) {
      const moveIds = new Set(toMove.map((a) => a.id));
      base.atoms = base.atoms.filter((a) => !moveIds.has(a.id));
      const maxId = acid.atoms.reduce((m, a) => Math.max(m, a.id), 0);
      const maxX = acid.atoms.reduce((m, a) => Math.max(m, a.pos_2d?.[0] ?? 0), 0);
      toMove.forEach((cat, i) => {
        // 强制清零金属阳离子的隐式氢，杜绝从原盐图带入残余 implicit_h 造成 KH₂SO₄ 等多氢违例
        acid.atoms.push({
          ...cat,
          implicit_h: 0,
          id: maxId + 1 + i,
          pos_2d: [maxX + 65 + i * 35, 15],
        });
      });
      movedSalt = true;
    }
  }

  // 防御性清理：所有带正电主族碱金属离子隐式氢必须为 0
  for (const a of acid.atoms) {
    if (ALKALI_Z.has(a.atomic_num) && (a.formal_charge ?? 0) > 0) a.implicit_h = 0;
  }
  for (const a of base.atoms) {
    if (ALKALI_Z.has(a.atomic_num) && (a.formal_charge ?? 0) > 0) a.implicit_h = 0;
  }

  const acidFinal = finalizeAndValidateGraph(acid, 'pt-acid');
  let baseFinal = finalizeAndValidateGraph(base, 'pt-base');
  if (!acidFinal || !baseFinal) return null;

  const qBefore =
    acidGraph.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0) +
    baseGraph.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
  const qAfter =
    acidFinal.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0) +
    baseFinal.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
  if (qBefore !== qAfter) return null;

  // 严格原子守恒核查（含显式 H 与隐式 H），彻底杜绝 KH₂SO₄ 等凭空多出/少掉氢原子
  const countElems = (graphs: ChemGraph[]): Map<number, number> => {
    const m = new Map<number, number>();
    for (const g of graphs) {
      for (const a of g.atoms) {
        m.set(a.atomic_num, (m.get(a.atomic_num) ?? 0) + 1);
        if ((a.implicit_h ?? 0) > 0) {
          m.set(1, (m.get(1) ?? 0) + (a.implicit_h ?? 0));
        }
      }
    }
    return m;
  };
  const beforeElems = countElems([acidGraph, baseGraph]);
  const afterElems = countElems([acidFinal, baseFinal]);
  if (beforeElems.size !== afterElems.size) return null;
  for (const [z, cnt] of beforeElems.entries()) {
    if (afterElems.get(z) !== cnt) return null;
  }

  let baseSum = computeSummary(baseFinal);

  // 硫氰酸根质子化主导互变异构体为异硫氰酸 HNCS（H–N=C=S），气相与低温凝聚相比 HSCN 稳定约 50–60 kJ/mol
  let isIsothiocyanicAcid = false;
  if (baseSum.formula === 'CHNS' && baseFinal.atoms.every((a) => (a.formal_charge ?? 0) === 0)) {
    const hncsRaw = makeRawGraph(
      'pt-hncs',
      [
        makeAtom(1, 7, 0, 1, 0, 0),
        makeAtom(2, 6, 0, 0, 52, 0),
        makeAtom(3, 16, 0, 0, 104, 0),
      ],
      [
        { from: 1, to: 2, order: 2 },
        { from: 2, to: 3, order: 2 },
      ]
    );
    const hncsChecked = finalizeAndValidateGraph(hncsRaw, 'pt-hncs');
    if (hncsChecked) {
      baseFinal = hncsChecked;
      baseSum = computeSummary(baseFinal);
      isIsothiocyanicAcid = true;
    }
  }

  const formatConjugateSaltTitle = (): string => {
    const cleanAcid = acidTitle.replace(/^(?:浓|稀|无水|发烟|冰)+/, '').trim() || acidTitle;
    const f = computeSummary(acidFinal).formula;
    const metalName = acidFinal.atoms.some((a) => a.atomic_num === 19)
      ? '钾'
      : acidFinal.atoms.some((a) => a.atomic_num === 11)
        ? '钠'
        : acidFinal.atoms.some((a) => a.atomic_num === 3)
          ? '锂'
          : '';
    if (f === 'HKO4S') return '硫酸氢钾';
    if (f === 'HNaO4S') return '硫酸氢钠';
    if (f === 'HLiO4S') return '硫酸氢锂';
    if (f === 'HO4S' && acidFinal.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0) === -1) return '硫酸氢根';
    if (f === 'K2O4S') return '硫酸钾';
    if (f === 'Na2O4S') return '硫酸钠';
    if (f === 'H2KO4P') return '磷酸二氢钾';
    if (f === 'H2NaO4P') return '磷酸二氢钠';
    if (f === 'H2LiO4P') return '磷酸二氢锂';
    if (f === 'HK2O4P') return '磷酸氢二钾';
    if (f === 'HNa2O4P') return '磷酸氢二钠';
    if (f === 'CHKO3') return '碳酸氢钾';
    if (f === 'CHNaO3') return '碳酸氢钠';
    if (f === 'CHLiO3') return '碳酸氢锂';
    if (f === 'CK2O3') return '碳酸钾';
    if (f === 'CNa2O3') return '碳酸钠';
    if (f === 'HKO3S') return '亚硫酸氢钾';
    if (f === 'HNaO3S') return '亚硫酸氢钠';
    if (f === 'HLiO3S') return '亚硫酸氢锂';
    if (f === 'HKS') return '硫氢化钾';
    if (f === 'HNaS') return '硫氢化钠';
    if (f === 'HLiS') return '硫氢化锂';
    if (f === 'C2HKO4') return '草酸氢钾';
    if (f === 'C2HNaO4') return '草酸氢钠';
    if (f === 'ClK') return '氯化钾';
    if (f === 'ClNa') return '氯化钠';
    if (f === 'ClLi') return '氯化锂';
    if (f === 'BrK') return '溴化钾';
    if (f === 'BrNa') return '溴化钠';
    if (f === 'BrLi') return '溴化锂';
    if (f === 'IK') return '碘化钾';
    if (f === 'INa') return '碘化钠';
    if (f === 'ILi') return '碘化锂';
    if (f === 'FK') return '氟化钾';
    if (f === 'FNa') return '氟化钠';
    if (f === 'FLi') return '氟化锂';
    if (f === 'KNO3') return '硝酸钾';
    if (f === 'NNaO3') return '硝酸钠';
    if (f === 'LiNO3') return '硝酸锂';
    if (movedSalt && metalName) {
      return cleanAcid.endsWith('酸') ? `${cleanAcid}${metalName}` : `${cleanAcid}${metalName}盐`;
    }
    return movedSalt ? `${cleanAcid}盐` : `${cleanAcid}共轭碱`;
  };
  const conjugateAcidSaltTitle = formatConjugateSaltTitle();

  // 碳酸（CH2O3）在常温下自发分解为 H2O + CO2↑；亚硫酸（H2O3S）自发分解为 H2O + SO2↑
  if (baseSum.formula === 'CH2O3' && baseFinal.atoms.every((a) => (a.formal_charge ?? 0) === 0)) {
    const h2o = buildStandardSmallGraph('H2O', 'pt-h2o');
    const co2 = buildStandardSmallGraph('CO2', 'pt-co2');
    if (h2o && co2) {
      return [
        {
          graph: acidFinal,
          title: movedSalt ? `${acidTitle}盐` : `${acidTitle}共轭碱`,
          coeff: 1,
          notes: '质子转移后生成的共轭碱盐',
        },
        { graph: h2o, title: '水', coeff: 1, isByproduct: true, notes: '碳酸分解副产物' },
        { graph: co2, title: '二氧化碳', coeff: 1, isByproduct: true, notes: '碳酸自发分解逸出 CO₂ 气体' },
      ];
    }
  }
  if (baseSum.formula === 'H2O3S' && baseFinal.atoms.every((a) => (a.formal_charge ?? 0) === 0)) {
    const h2o = buildStandardSmallGraph('H2O', 'pt-h2o-so2');
    const so2 = buildStandardSmallGraph('SO2', 'pt-so2');
    if (h2o && so2) {
      return [
        {
          graph: acidFinal,
          title: movedSalt ? `${acidTitle}盐` : `${acidTitle}共轭碱`,
          coeff: 1,
          notes: '质子转移后生成的共轭碱盐',
        },
        { graph: h2o, title: '水', coeff: 1, isByproduct: true, notes: '亚硫酸分解副产物' },
        { graph: so2, title: '二氧化硫', coeff: 1, isByproduct: true, notes: '亚硫酸自发分解逸出刺激性 SO₂ 气体' },
      ];
    }
  }

  const baseIsWater = baseSum.formula === 'H2O';
  return [
    {
      graph: acidFinal,
      title: conjugateAcidSaltTitle,
      coeff: 1,
      isByproduct: false,
      notes: movedSalt ? '质子转移后酸阴离子与金属阳离子成盐' : '质子转移后酸的共轭碱',
    },
    {
      graph: baseFinal,
      title: baseIsWater
        ? '水'
        : isIsothiocyanicAcid
          ? '异硫氰酸'
          : `${baseTitle}质子化产物`,
      coeff: 1,
      isByproduct: baseIsWater,
      notes: baseIsWater
        ? '酸碱中和生成的水'
        : isIsothiocyanicAcid
          ? '质子转移后碱的共轭酸（主导互变异构体 HNCS，H–N=C=S，比硫醇式 HSCN 更稳定）'
          : '质子转移后碱的共轭酸',
    },
  ];
}

/** 3. 亲核酰基取代产物图重写器（酰卤/酸酐 + 醇/酚/硫醇/胺/醇盐/硫醇盐 -> 精确酯/酰胺/硫酯 + 离去基团副产物） */
export function buildAcylSubstitutionProducts(
  elecGraph: ChemGraph,
  nuGraph: ChemGraph,
  elecTitle: string,
  nuTitle: string
): PathwayProductSpec[] | null {
  const elec = cloneGraph(elecGraph);
  const eAdj = buildAdj(elec);
  const eMap = new Map(elec.atoms.map((a) => [a.id, a]));

  // 定位酰基碳 C(=O)-X 及其离去基团单键
  let acylCId: number | null = null;
  let lgAtomId: number | null = null;
  for (const a of elec.atoms) {
    if (a.atomic_num !== 6) continue;
    const nbs = eAdj.get(a.id) ?? [];
    const hasDblO = nbs.some((e) => e.order === 2 && eMap.get(e.to)?.atomic_num === 8);
    if (!hasDblO) continue;
    // 优先找酰卤 Cl/Br
    const halNb = nbs.find((e) => e.order === 1 && [17, 35].includes(eMap.get(e.to)?.atomic_num ?? 0));
    if (halNb) {
      acylCId = a.id;
      lgAtomId = halNb.to;
      break;
    }
    // 其次找酸酐桥氧 O-C(=O)
    const anhNb = nbs.find((e) => {
      if (e.order !== 1 || eMap.get(e.to)?.atomic_num !== 8) return false;
      return (eAdj.get(e.to) ?? []).some(
        (oe) =>
          oe.to !== a.id &&
          eMap.get(oe.to)?.atomic_num === 6 &&
          (eAdj.get(oe.to) ?? []).some((ce) => ce.order === 2 && eMap.get(ce.to)?.atomic_num === 8)
      );
    });
    if (anhNb) {
      acylCId = a.id;
      lgAtomId = anhNb.to;
      break;
    }
  }
  if (acylCId === null || lgAtomId === null) return null;

  // 断开 C(=O)-X 键；环状酸酐断开后仍为 1 个连通分量（开环加成，无独立副产物）
  elec.bonds = elec.bonds.filter(
    (b) => !((b.from === acylCId && b.to === lgAtomId) || (b.from === lgAtomId && b.to === acylCId))
  );
  const comps = splitConnectedComponents(elec);
  const acylFrag = comps.find((c) => c.atoms.some((a) => a.id === acylCId));
  const lgFrag = comps.find((c) => c.atoms.some((a) => a.id === lgAtomId));
  if (!acylFrag || !lgFrag) return null;
  const isCyclicAnhydrideRingOpening = acylFrag === lgFrag;

  // 在亲核体上定位亲核进攻原子（优先带负电 O-/S-，其次中性 N-H > S-H > O-H）
  const { cations: nuCations, anions: nuMainComps, neutrals: nuNeutrals } = splitSaltSpectatorCations(cloneGraph(nuGraph));
  const nuWork = nuMainComps[0] ?? nuNeutrals[0];
  if (!nuWork) return null;
  const nAdj = buildAdj(nuWork);
  const nMap = new Map(nuWork.atoms.map((a) => [a.id, a]));
  const hasH = (a: AtomNode) => (a.implicit_h ?? 0) > 0 || (nAdj.get(a.id) ?? []).some((e) => nMap.get(e.to)?.atomic_num === 1);

  let nuAtom: AtomNode | undefined = nuWork.atoms.find((a) => a.formal_charge < 0 && [7, 8, 16].includes(a.atomic_num));
  const isAnionicNu = Boolean(nuAtom);
  if (!nuAtom) {
    nuAtom =
      nuWork.atoms.find((a) => a.atomic_num === 7 && a.formal_charge === 0 && hasH(a)) ??
      nuWork.atoms.find((a) => a.atomic_num === 16 && a.formal_charge === 0 && hasH(a)) ??
      nuWork.atoms.find((a) => a.atomic_num === 8 && a.formal_charge === 0 && hasH(a));
  }
  if (!nuAtom) return null;

  const lgAtom = lgFrag.atoms.find((a) => a.id === lgAtomId)!;
  const kindLabel = nuAtom.atomic_num === 7 ? '酰胺' : nuAtom.atomic_num === 16 ? '硫酯' : '酯';

  if (isCyclicAnhydrideRingOpening) {
    // 环状酸酐开环：亲核体直接接在酰基碳上，剥离的质子移至同分子羧酸氧（100% 原子经济单产物）
    if (isAnionicNu) {
      nuAtom.formal_charge = 0;
      lgAtom.formal_charge = (lgAtom.formal_charge ?? 0) - 1;
    } else {
      if (!stripOneH(nuWork, nuAtom.id)) return null;
      lgAtom.implicit_h = (lgAtom.implicit_h ?? 0) + 1;
    }
    let opened = mergeAndBond(acylFrag, acylCId, nuWork, nuAtom.id, 1, 'cyclic-anh-open');
    if (!opened) return null;
    if (isAnionicNu && nuCations.length > 0) {
      opened = combineFragmentsAsSalt([nuCations[0], opened], 'cyclic-anh-salt');
      if (!opened) return null;
    }
    return [
      {
        graph: opened,
        title: `环状酸酐开环${kindLabel}酸`,
        coeff: 1,
        notes: `${nuTitle} 亲核开环 ${elecTitle} 生成的单${kindLabel}单羧酸（100% 原子经济）`,
      },
    ];
  }

  let byproductGraph: ChemGraph | null = null;
  if (isAnionicNu) {
    nuAtom.formal_charge = 0;
    lgAtom.formal_charge = (lgAtom.formal_charge ?? 0) - 1;
    if (nuCations.length > 0) {
      byproductGraph = combineFragmentsAsSalt([nuCations[0], lgFrag], 'acyl-lg-salt');
    } else {
      byproductGraph = finalizeAndValidateGraph(lgFrag, 'acyl-lg-an');
    }
  } else {
    if (!stripOneH(nuWork, nuAtom.id)) return null;
    lgAtom.implicit_h = (lgAtom.implicit_h ?? 0) + 1;
    byproductGraph = finalizeAndValidateGraph(lgFrag, 'acyl-lg');
  }

  const mainProduct = mergeAndBond(acylFrag, acylCId, nuWork, nuAtom.id, 1, 'acyl-main');
  if (!mainProduct || !byproductGraph) return null;

  return [
    {
      graph: mainProduct,
      title: `酰基取代${kindLabel}产物`,
      coeff: 1,
      notes: `${nuTitle} 进攻 ${elecTitle} 酰基碳生成的${kindLabel}`,
    },
    {
      graph: byproductGraph,
      title: '离去基团副产物',
      coeff: 1,
      isByproduct: true,
      notes: '亲核酰基取代消除的离去基团',
    },
  ];
}

/** 4. SN2 双分子亲核取代产物图重写器（sp3 C-X + CN-/RO-/RS-/N3-/RNH2/I- -> 取代产物 + 卤化盐/HX） */
export function buildSn2Products(
  subGraph: ChemGraph,
  nuGraph: ChemGraph,
  subTitle: string,
  nuTitle: string
): PathwayProductSpec[] | null {
  const sub = cloneGraph(subGraph);
  const sAdj = buildAdj(sub);
  const sMap = new Map(sub.atoms.map((a) => [a.id, a]));

  let rxnCId: number | null = null;
  let halId: number | null = null;
  for (const a of sub.atoms) {
    if (a.atomic_num !== 6 || a.is_aromatic) continue;
    const nbs = sAdj.get(a.id) ?? [];
    if (!nbs.every((e) => e.order === 1)) continue;
    const halNb = nbs.find((e) => [17, 35, 53].includes(sMap.get(e.to)?.atomic_num ?? 0));
    if (halNb) {
      rxnCId = a.id;
      halId = halNb.to;
      break;
    }
  }
  if (rxnCId === null || halId === null) return null;

  sub.bonds = sub.bonds.filter(
    (b) => !((b.from === rxnCId && b.to === halId) || (b.from === halId && b.to === rxnCId))
  );
  const sComps = splitConnectedComponents(sub);
  const subFrag = sComps.find((c) => c.atoms.some((a) => a.id === rxnCId));
  const halFrag = sComps.find((c) => c.atoms.some((a) => a.id === halId));
  if (!subFrag || !halFrag) return null;

  const { cations: nuCations, anions: nuMainComps, neutrals: nuNeutrals } = splitSaltSpectatorCations(cloneGraph(nuGraph));
  const nuWork = nuMainComps[0] ?? nuNeutrals[0];
  if (!nuWork) return null;
  const nAdj = buildAdj(nuWork);
  const nMap = new Map(nuWork.atoms.map((a) => [a.id, a]));
  const hasH = (a: AtomNode) => (a.implicit_h ?? 0) > 0 || (nAdj.get(a.id) ?? []).some((e) => nMap.get(e.to)?.atomic_num === 1);

  let nuAtom: AtomNode | undefined = nuWork.atoms.find((a) => a.formal_charge < 0 && [6, 7, 8, 16, 35, 53].includes(a.atomic_num));
  const isAnionic = Boolean(nuAtom);
  if (!nuAtom) {
    nuAtom = nuWork.atoms.find((a) => a.atomic_num === 7 && a.formal_charge === 0 && hasH(a));
  }
  if (!nuAtom) return null;

  const halAtom = halFrag.atoms.find((a) => a.id === halId)!;
  let bpGraph: ChemGraph | null = null;
  if (isAnionic) {
    nuAtom.formal_charge = (nuAtom.formal_charge ?? 0) + 1;
    halAtom.formal_charge = -1;
    bpGraph = nuCations.length > 0
      ? combineFragmentsAsSalt([nuCations[0], halFrag], 'sn2-hal-salt')
      : finalizeAndValidateGraph(halFrag, 'sn2-hal');
  } else {
    if (!stripOneH(nuWork, nuAtom.id)) return null;
    halAtom.implicit_h = (halAtom.implicit_h ?? 0) + 1;
    bpGraph = finalizeAndValidateGraph(halFrag, 'sn2-hx');
  }

  const mainProduct = mergeAndBond(subFrag, rxnCId, nuWork, nuAtom.id, 1, 'sn2-main');
  if (!mainProduct || !bpGraph) return null;

  return [
    {
      graph: mainProduct,
      title: 'SN2 取代产物',
      coeff: 1,
      notes: `${nuTitle} 背面进攻 ${subTitle} 生成的构型翻转取代产物`,
    },
    {
      graph: bpGraph,
      title: '离去卤化物副产物',
      coeff: 1,
      isByproduct: true,
      notes: 'SN2 反应离去的卤素盐/卤化氢',
    },
  ];
}

/** 5. 烯烃亲电加成产物图重写器（C=C + Br2/Cl2 -> 邻二卤代烷；C=C + HCl/HBr/HI -> 马氏规则卤代烷） */
export function buildAlkeneAdditionProducts(
  alkGraph: ChemGraph,
  elecGraph: ChemGraph,
  alkTitle: string,
  elecTitle: string
): PathwayProductSpec[] | null {
  const alk = cloneGraph(alkGraph);
  const adj = buildAdj(alk);
  const amap = new Map(alk.atoms.map((a) => [a.id, a]));

  const dblBond = alk.bonds.find((b) => {
    if (b.order !== 2 || b.is_aromatic) return false;
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    return a1?.atomic_num === 6 && a2?.atomic_num === 6 && !a1.is_aromatic && !a2.is_aromatic;
  });
  if (!dblBond) return null;

  const c1 = amap.get(dblBond.from)!;
  const c2 = amap.get(dblBond.to)!;
  dblBond.order = 1;

  const elecSum = computeSummary(elecGraph);
  const maxId = alk.atoms.reduce((m, a) => Math.max(m, a.id), 0);

  if (elecSum.formula === 'Br2' || elecSum.formula === 'Cl2') {
    const halZ = elecSum.formula === 'Br2' ? 35 : 17;
    alk.atoms.push(
      makeAtom(maxId + 1, halZ, 0, 0, (c1.pos_2d?.[0] ?? 0) + 40, (c1.pos_2d?.[1] ?? 0) - 45),
      makeAtom(maxId + 2, halZ, 0, 0, (c2.pos_2d?.[0] ?? 0) + 40, (c2.pos_2d?.[1] ?? 0) + 45)
    );
    alk.bonds.push(
      { id: alk.bonds.length + 1, from: c1.id, to: maxId + 1, order: 1, stereo: 'None' },
      { id: alk.bonds.length + 2, from: c2.id, to: maxId + 2, order: 1, stereo: 'None' }
    );
  } else if (['ClH', 'HCl', 'BrH', 'HBr', 'HI', 'IH'].includes(elecSum.formula)) {
    const halZ = elecSum.formula.includes('Br') ? 35 : elecSum.formula.includes('I') ? 53 : 17;
    // 马氏规则：比较 c1 与 c2 的重原子取代数及苄位共轭稳定性，卤素加在碳正离子更稳定的碳上
    const stabScore = (cid: number) => {
      const nbs = (adj.get(cid) ?? []).filter((e) => amap.get(e.to)?.atomic_num !== 1);
      const hasAromNb = nbs.some((e) => amap.get(e.to)?.is_aromatic);
      return nbs.length + (hasAromNb ? 1.5 : 0);
    };
    const [moreSub, lessSub] = stabScore(c1.id) >= stabScore(c2.id) ? [c1, c2] : [c2, c1];
    lessSub.implicit_h = (lessSub.implicit_h ?? 0) + 1;
    alk.atoms.push(
      makeAtom(maxId + 1, halZ, 0, 0, (moreSub.pos_2d?.[0] ?? 0) + 40, (moreSub.pos_2d?.[1] ?? 0) - 45)
    );
    alk.bonds.push({ id: alk.bonds.length + 1, from: moreSub.id, to: maxId + 1, order: 1, stereo: 'None' });
  } else {
    return null;
  }

  const finalProd = finalizeAndValidateGraph(alk, 'alkene-add');
  if (!finalProd) return null;
  return [
    {
      graph: finalProd,
      title: '烯烃加成产物',
      coeff: 1,
      notes: `${alkTitle} 与 ${elecTitle} 发生亲电加成生成的卤代烷`,
    },
  ];
}

/** 6. 羰基氢负离子还原产物图重写器（醛/酮 C=O + NaBH4/LiAlH4 -> 一级/二级醇 CH-OH） */
export function buildCarbonylReductionProducts(
  carbGraph: ChemGraph,
  carbTitle: string
): PathwayProductSpec[] | null {
  const g = cloneGraph(carbGraph);
  const adj = buildAdj(g);
  const amap = new Map(g.atoms.map((a) => [a.id, a]));

  const coBond = g.bonds.find((b) => {
    if (b.order !== 2) return false;
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) return false;
    const [c, o] = a1.atomic_num === 6 && a2.atomic_num === 8 ? [a1, a2] : a2.atomic_num === 6 && a1.atomic_num === 8 ? [a2, a1] : [null, null];
    if (!c || !o) return false;
    // 确保是醛/酮（羰基碳除 =O 外仅连 C/H，排除酯/酰胺/羧酸）
    const otherHeavy = (adj.get(c.id) ?? []).filter((e) => e.to !== o.id && amap.get(e.to)?.atomic_num !== 1);
    return otherHeavy.every((e) => amap.get(e.to)?.atomic_num === 6);
  });
  if (!coBond) return null;

  const a1 = amap.get(coBond.from)!;
  const a2 = amap.get(coBond.to)!;
  const [c, o] = a1.atomic_num === 6 ? [a1, a2] : [a2, a1];
  coBond.order = 1;
  c.implicit_h = (c.implicit_h ?? 0) + 1;
  o.implicit_h = (o.implicit_h ?? 0) + 1;

  const prod = finalizeAndValidateGraph(g, 'carb-red');
  if (!prod) return null;
  return [
    {
      graph: prod,
      title: '还原醇产物',
      coeff: 1,
      notes: `${carbTitle} 经氢负离子还原及质子化后处理得到的醇`,
    },
  ];
}

/** 6b. 温和选择性醇氧化产物图重写器（活性 MnO2 专一氧化苄位/烯丙位伯/仲醇 → 醛/酮 + MnO + H2O） */
export function buildSelectiveAlcoholOxidationProducts(
  alcGraph: ChemGraph,
  alcTitle: string,
  oxTitle: string,
  opts?: { requireActivated?: boolean; oxidantKind?: 'mno2' | 'generic' }
): { products: PathwayProductSpec[]; isAldehyde: boolean; siteKind: 'benzylic' | 'allylic' | 'aliphatic' } | null {
  const g = cloneGraph(alcGraph);
  const adj = buildAdj(g);
  const amap = new Map(g.atoms.map((a) => [a.id, a]));
  const requireActivated = opts?.requireActivated ?? true;
  const oxKind = opts?.oxidantKind ?? 'mno2';

  // 识别芳环原子（借助 is_aromatic 标记或 6 元共轭环启发式）
  const isAromaticCarbon = (cid: number): boolean => {
    const atom = amap.get(cid);
    if (!atom || atom.atomic_num !== 6) return false;
    if (atom.is_aromatic) return true;
    const cNbs = adj.get(cid) ?? [];
    const hasDblC = cNbs.some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 6);
    const cHeavyCount = cNbs.filter((e) => amap.get(e.to)?.atomic_num === 6).length;
    return hasDblC && cHeavyCount >= 2;
  };

  type CandidateSite = {
    bond: BondEdge;
    cAtom: AtomNode;
    oAtom: AtomNode;
    explicitHOnC?: number;
    explicitHOnO?: number;
    isAldehyde: boolean;
    siteKind: 'benzylic' | 'allylic' | 'aliphatic';
    priority: number;
  };

  const candidates: CandidateSite[] = [];
  for (const b of g.bonds) {
    if (b.order !== 1) continue;
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) continue;
    const [c, o] =
      a1.atomic_num === 6 && a2.atomic_num === 8
        ? [a1, a2]
        : a2.atomic_num === 6 && a1.atomic_num === 8
          ? [a2, a1]
          : [null, null];
    if (!c || !o) continue;
    if (o.formal_charge !== 0 || c.formal_charge !== 0) continue;

    // 确认 O 是羟基 -OH（单键连 C 且带至少 1 个 H）
    const oNbs = adj.get(o.id) ?? [];
    const oHeavy = oNbs.filter((e) => amap.get(e.to)?.atomic_num !== 1);
    if (oHeavy.length !== 1) continue;
    const explicitHOnO = oNbs.find((e) => amap.get(e.to)?.atomic_num === 1)?.to;
    if ((o.implicit_h ?? 0) < 1 && explicitHOnO === undefined) continue;

    // 确认 C 是 sp3 碳且无双键（排除酚羟基、烯醇、羧酸）且至少有 1 个 α-H（伯醇/仲醇）
    const cNbs = adj.get(c.id) ?? [];
    if (c.is_aromatic || cNbs.some((e) => e.order >= 2)) continue;
    const explicitHOnC = cNbs.find((e) => amap.get(e.to)?.atomic_num === 1)?.to;
    const totalCH = (c.implicit_h ?? 0) + cNbs.filter((e) => amap.get(e.to)?.atomic_num === 1).length;
    if (totalCH < 1) continue; // 叔醇不可氧化为醛/酮
    const cOtherHeavy = cNbs.filter((e) => e.to !== o.id && amap.get(e.to)?.atomic_num !== 1);
    // 排除半缩醛/水合醛（同碳连多个 O/N）
    if (cOtherHeavy.some((e) => amap.get(e.to)?.atomic_num !== 6)) continue;

    const isBenzylic = cOtherHeavy.some((e) => isAromaticCarbon(e.to));
    const isAllylic = !isBenzylic && cOtherHeavy.some((e) => {
      const nbNbs = adj.get(e.to) ?? [];
      return nbNbs.some((ne) => ne.order >= 2 && amap.get(ne.to)?.atomic_num === 6);
    });
    const siteKind: 'benzylic' | 'allylic' | 'aliphatic' = isBenzylic ? 'benzylic' : isAllylic ? 'allylic' : 'aliphatic';
    if (requireActivated && siteKind === 'aliphatic') continue;

    candidates.push({
      bond: b,
      cAtom: c,
      oAtom: o,
      explicitHOnC,
      explicitHOnO,
      isAldehyde: totalCH >= 2,
      siteKind,
      priority: siteKind === 'benzylic' ? 3 : siteKind === 'allylic' ? 2 : 1,
    });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.priority - a.priority);
  const picked = candidates[0];

  picked.bond.order = 2;
  if ((picked.cAtom.implicit_h ?? 0) > 0) {
    picked.cAtom.implicit_h -= 1;
  } else if (picked.explicitHOnC !== undefined) {
    g.atoms = g.atoms.filter((a) => a.id !== picked.explicitHOnC);
    g.bonds = g.bonds.filter((b) => b.from !== picked.explicitHOnC && b.to !== picked.explicitHOnC);
  }
  if ((picked.oAtom.implicit_h ?? 0) > 0) {
    picked.oAtom.implicit_h -= 1;
  } else if (picked.explicitHOnO !== undefined) {
    g.atoms = g.atoms.filter((a) => a.id !== picked.explicitHOnO);
    g.bonds = g.bonds.filter((b) => b.from !== picked.explicitHOnO && b.to !== picked.explicitHOnO);
  }
  picked.cAtom.lone_pairs = 0;
  picked.oAtom.lone_pairs = 2;

  const prod = finalizeAndValidateGraph(g, 'alc-ox');
  if (!prod) return null;

  const carbonylKindZh = picked.isAldehyde ? '醛' : '酮';
  const siteZh = picked.siteKind === 'benzylic' ? '苄位' : picked.siteKind === 'allylic' ? '烯丙位' : '脂肪';
  const products: PathwayProductSpec[] = [
    {
      graph: prod,
      title: `氧化${carbonylKindZh}产物`,
      coeff: 1,
      notes: `${alcTitle} 的${siteZh}羟基经 ${oxTitle} 温和选择性氧化生成的${carbonylKindZh}（不发生过氧化）`,
    },
  ];

  if (oxKind === 'mno2') {
    const mnoGraph = finalizeAndValidateGraph(
      {
        id: 'byprod-mno',
        revision: 1,
        atoms: [
          { ...makeAtom(1, 25, 0, 0, 0, 0), lone_pairs: 0 },
          { ...makeAtom(2, 8, 0, 0, 56, 0), lone_pairs: 2 },
        ],
        bonds: [{ id: 1, from: 1, to: 2, order: 2, stereo: 'None' }],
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
      'byprod-mno'
    );
    const h2oGraph = buildStandardSmallGraph('H2O');
    if (mnoGraph) {
      products.push({
        graph: mnoGraph,
        title: '氧化锰(II)',
        coeff: 1,
        notes: '活性 MnO₂ 作为化学计量氧化剂被还原生成的固相 MnO 副产物',
      });
    }
    if (h2oGraph) {
      products.push({
        graph: h2oGraph,
        title: '水',
        coeff: 1,
        notes: '醇脱氢氧化生成的副产物水',
      });
    }
  }

  return { products, isAldehyde: picked.isAldehyde, siteKind: picked.siteKind };
}

/** 7. 羰基亲核加成/缩合产物图重写器（+ CN- -> 氰醇；+ RNH2 -> 亚胺 + H2O） */
export function buildCarbonylAdditionProducts(
  carbGraph: ChemGraph,
  nuGraph: ChemGraph,
  carbTitle: string,
  nuTitle: string
): PathwayProductSpec[] | null {
  const g = cloneGraph(carbGraph);
  const adj = buildAdj(g);
  const amap = new Map(g.atoms.map((a) => [a.id, a]));

  const coBond = g.bonds.find((b) => {
    if (b.order !== 2) return false;
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) return false;
    const [c, o] = a1.atomic_num === 6 && a2.atomic_num === 8 ? [a1, a2] : a2.atomic_num === 6 && a1.atomic_num === 8 ? [a2, a1] : [null, null];
    if (!c || !o) return false;
    const otherHeavy = (adj.get(c.id) ?? []).filter((e) => e.to !== o.id && amap.get(e.to)?.atomic_num !== 1);
    return otherHeavy.every((e) => amap.get(e.to)?.atomic_num === 6);
  });
  if (!coBond) return null;

  const a1 = amap.get(coBond.from)!;
  const a2 = amap.get(coBond.to)!;
  const [c, o] = a1.atomic_num === 6 ? [a1, a2] : [a2, a1];

  const { anions: nuMainComps, neutrals: nuNeutrals } = splitSaltSpectatorCations(cloneGraph(nuGraph));
  const nuWork = nuMainComps[0] ?? nuNeutrals[0];
  if (!nuWork) return null;
  const nAdj = buildAdj(nuWork);

  // 分支 A：氰根 CN- -> 氰醇 C(OH)(CN)
  const cnC = nuWork.atoms.find(
    (a) => a.atomic_num === 6 && (nAdj.get(a.id) ?? []).some((e) => e.order === 3 && nuWork.atoms.find((x) => x.id === e.to)?.atomic_num === 7)
  );
  if (cnC) {
    coBond.order = 1;
    o.implicit_h = (o.implicit_h ?? 0) + 1;
    cnC.formal_charge = 0;
    const prod = mergeAndBond(g, c.id, nuWork, cnC.id, 1, 'cyanohydrin');
    if (!prod) return null;
    return [
      {
        graph: prod,
        title: '氰醇加成产物',
        coeff: 1,
        notes: `${carbTitle} 与 ${nuTitle} 生成的 α-羟基腈（氰醇）`,
      },
    ];
  }

  // 分支 B：伯胺 R-NH2 -> 亚胺 R2C=N-R' + H2O
  const primN = nuWork.atoms.find((a) => a.atomic_num === 7 && a.formal_charge === 0 && (a.implicit_h ?? 0) >= 2);
  if (primN) {
    // 移除羰基氧，将伯胺去 2H 后以双键连到羰基碳
    g.bonds = g.bonds.filter((b) => b.from !== o.id && b.to !== o.id);
    g.atoms = g.atoms.filter((a) => a.id !== o.id);
    primN.implicit_h = (primN.implicit_h ?? 0) - 2;
    const imine = mergeAndBond(g, c.id, nuWork, primN.id, 2, 'imine');
    const h2o = buildStandardSmallGraph('H2O', 'imine-h2o');
    if (!imine || !h2o) return null;
    return [
      {
        graph: imine,
        title: '亚胺缩合产物',
        coeff: 1,
        notes: `${carbTitle} 与伯胺 ${nuTitle} 缩合生成的希夫碱/亚胺`,
      },
      { graph: h2o, title: '水', coeff: 1, isByproduct: true, notes: '亚胺缩合脱去的水分子' },
    ];
  }
  return null;
}

/** 8. Diels–Alder [4+2] 环加成产物图重写器（共轭二烯 C1=C2-C3=C4 + 亲双烯体 C5=C6 -> 环己烯加合物） */
export function buildDielsAlderProducts(
  dieneGraph: ChemGraph,
  dienophileGraph: ChemGraph,
  dieneTitle: string,
  dienophileTitle: string
): PathwayProductSpec[] | null {
  const d = cloneGraph(dieneGraph);
  const dp = cloneGraph(dienophileGraph);
  const dAdj = buildAdj(d);
  const dMap = new Map(d.atoms.map((a) => [a.id, a]));

  // 找 C1=C2-C3=C4 共轭二烯四原子链
  let chain: [number, number, number, number] | null = null;
  for (const b of d.bonds) {
    if (b.order !== 1 || b.is_aromatic) continue;
    const c2 = dMap.get(b.from);
    const c3 = dMap.get(b.to);
    if (!c2 || !c3 || c2.atomic_num !== 6 || c3.atomic_num !== 6 || c2.is_aromatic || c3.is_aromatic) continue;
    const c1Edge = (dAdj.get(c2.id) ?? []).find((e) => e.order === 2 && e.to !== c3.id && dMap.get(e.to)?.atomic_num === 6 && !dMap.get(e.to)?.is_aromatic);
    const c4Edge = (dAdj.get(c3.id) ?? []).find((e) => e.order === 2 && e.to !== c2.id && dMap.get(e.to)?.atomic_num === 6 && !dMap.get(e.to)?.is_aromatic);
    if (c1Edge && c4Edge && c1Edge.to !== c4Edge.to) {
      chain = [c1Edge.to, c2.id, c3.id, c4Edge.to];
      break;
    }
  }
  if (!chain) return null;

  // 在亲双烯体上找 C5=C6 非芳香双键
  const dpMap = new Map(dp.atoms.map((a) => [a.id, a]));
  const dpBond = dp.bonds.find((b) => {
    if (b.order !== 2 || b.is_aromatic) return false;
    const a1 = dpMap.get(b.from);
    const a2 = dpMap.get(b.to);
    return a1?.atomic_num === 6 && a2?.atomic_num === 6 && !a1.is_aromatic && !a2.is_aromatic;
  });
  if (!dpBond) return null;

  const [c1, c2, c3, c4] = chain;
  const setBondOrder = (g: ChemGraph, u: number, v: number, ord: number) => {
    const b = g.bonds.find((x) => (x.from === u && x.to === v) || (x.from === v && x.to === u));
    if (b) b.order = ord;
  };
  setBondOrder(d, c1, c2, 1);
  setBondOrder(d, c2, c3, 2);
  setBondOrder(d, c3, c4, 1);
  dpBond.order = 1;

  // 合并两图并建立两条新 σ 键：c1-c5 与 c4-c6
  const maxIdD = d.atoms.reduce((m, a) => Math.max(m, a.id), 0);
  const maxXD = d.atoms.reduce((m, a) => Math.max(m, a.pos_2d?.[0] ?? 0), 0);
  const minXDP = dp.atoms.reduce((m, a) => Math.min(m, a.pos_2d?.[0] ?? 0), 0);
  const shiftX = maxXD - minXDP + 95;
  const shiftedAtoms = dp.atoms.map((a) => ({
    ...a,
    id: a.id + maxIdD,
    pos_2d: [(a.pos_2d?.[0] ?? 0) + shiftX, a.pos_2d?.[1] ?? 0] as [number, number],
  }));
  const shiftedBonds = dp.bonds.map((b) => ({
    ...b,
    from: b.from + maxIdD,
    to: b.to + maxIdD,
  }));
  const c5 = dpBond.from + maxIdD;
  const c6 = dpBond.to + maxIdD;

  // 识别环状共轭二烯的桥原子（例如环戊二烯中同时连接 c1 与 c4 的 -CH2- 桥碳）
  const c1Nbs = new Set((dAdj.get(c1) ?? []).map((e) => e.to));
  const c4Nbs = new Set((dAdj.get(c4) ?? []).map((e) => e.to));
  let bridgeAtomId: number | null = null;
  for (const nb of c1Nbs) {
    if (nb !== c2 && nb !== c3 && c4Nbs.has(nb)) {
      bridgeAtomId = nb;
      break;
    }
  }
  const dpHeavyCount = dp.atoms.filter((a) => a.atomic_num > 1).length;
  const dHeavyCount = d.atoms.filter((a) => a.atomic_num > 1).length;
  const isCyclicDienophile = dp.bonds.length >= dpHeavyCount && dpHeavyCount >= 5;
  const isNadicAnhydride =
    bridgeAtomId !== null &&
    dHeavyCount === 5 &&
    dpHeavyCount === 7 &&
    dp.atoms.filter((a) => a.atomic_num === 8).length === 3;
  const isPlainCyclohexene =
    bridgeAtomId === null &&
    dHeavyCount === 4 &&
    dpHeavyCount === 2 &&
    d.atoms.every((a) => a.atomic_num === 6 || a.atomic_num === 1) &&
    dp.atoms.every((a) => a.atomic_num === 6 || a.atomic_num === 1);

  const rawAtoms = [...d.atoms, ...shiftedAtoms];
  const rawBonds = [
    ...d.bonds,
    ...shiftedBonds,
    {
      from: c1,
      to: c5,
      order: 1,
      stereo: (bridgeAtomId !== null && isCyclicDienophile ? 'Dash' : 'None') as 'None' | 'Wedge' | 'Dash',
    },
    {
      from: c4,
      to: c6,
      order: 1,
      stereo: (bridgeAtomId !== null && isCyclicDienophile ? 'Dash' : 'None') as 'None' | 'Wedge' | 'Dash',
    },
  ];
  // 若为环状二烯形成桥环（如降冰片烯骨架），将桥头至桥碳的键标记为 Wedge（抬出纸面），与下方 endo 环加成键形成清晰立体构型
  if (bridgeAtomId !== null && isCyclicDienophile) {
    for (const b of rawBonds) {
      if (
        (b.from === c1 && b.to === bridgeAtomId) ||
        (b.from === c4 && b.to === bridgeAtomId)
      ) {
        b.stereo = 'Wedge';
      } else if (
        (b.to === c1 && b.from === bridgeAtomId) ||
        (b.to === c4 && b.from === bridgeAtomId)
      ) {
        const tmp = b.from;
        b.from = b.to;
        b.to = tmp;
        b.stereo = 'Wedge';
      }
    }
  }

  const merged = finalizeAndValidateGraph(
    makeRawGraph('da-adduct', rawAtoms, rawBonds),
    'diels-alder'
  );
  if (!merged) return null;

  // 为 [2.2.1] 降冰片烯-酸酐（纳迪克酸酐）施加无重叠透视 2D 坐标，彻底消除桥碳与酸酐环键线交叉
  if (isNadicAnhydride && bridgeAtomId !== null) {
    const atomById = new Map(merged.atoms.map((a) => [a.id, a]));
    const mAdj = buildAdj(merged);
    const setPos = (id: number, x: number, y: number) => {
      const a = atomById.get(id);
      if (a) a.pos_2d = [x, y];
    };
    // 左侧降冰片烯 6 元船式骨架 + 上方抬起的 -CH2- 桥
    setPos(c2, -72, -32);
    setPos(c3, -72, 32);
    setPos(c1, -22, -56);
    setPos(c4, -22, 56);
    setPos(bridgeAtomId, 8, 0);
    // 右侧顺式 endo 酸酐五元环（远离 -CH2- 桥碳，零重叠）
    setPos(c5, 42, -36);
    setPos(c6, 42, 36);
    const findCarbonylFrom = (cid: number, exclude: Set<number>) =>
      (mAdj.get(cid) ?? []).find((e) => !exclude.has(e.to) && atomById.get(e.to)?.atomic_num === 6)?.to ?? null;
    const excl = new Set([c1, c2, c3, c4, c5, c6, bridgeAtomId]);
    const co5 = findCarbonylFrom(c5, excl);
    const co6 = findCarbonylFrom(c6, excl);
    if (co5 !== null) {
      setPos(co5, 96, -42);
      const oDbl5 = (mAdj.get(co5) ?? []).find((e) => e.order === 2 && atomById.get(e.to)?.atomic_num === 8)?.to;
      if (oDbl5 !== undefined) setPos(oDbl5, 118, -86);
    }
    if (co6 !== null) {
      setPos(co6, 96, 42);
      const oDbl6 = (mAdj.get(co6) ?? []).find((e) => e.order === 2 && atomById.get(e.to)?.atomic_num === 8)?.to;
      if (oDbl6 !== undefined) setPos(oDbl6, 118, 86);
    }
    if (co5 !== null && co6 !== null) {
      const oBridge = (mAdj.get(co5) ?? []).find(
        (e) => e.order === 1 && atomById.get(e.to)?.atomic_num === 8 && (mAdj.get(co6) ?? []).some((x) => x.to === e.to)
      )?.to;
      if (oBridge !== undefined) setPos(oBridge, 128, 0);
    }
  } else if (isPlainCyclohexene) {
    const atomById = new Map(merged.atoms.map((a) => [a.id, a]));
    const ringOrder = [c2, c3, c4, c6, c5, c1];
    const R = 48;
    ringOrder.forEach((id, idx) => {
      const a = atomById.get(id);
      if (!a) return;
      const ang = -Math.PI / 2 + (idx * Math.PI) / 3;
      a.pos_2d = [Math.round(Math.cos(ang) * R * 10) / 10, Math.round(Math.sin(ang) * R * 10) / 10];
    });
  }

  const mergedFormula = computeSummary(merged).formula;
  const adductTitle = isNadicAnhydride
    ? '纳迪克酸酐（顺式-5-降冰片烯-2,3-二甲酸酐）'
    : isPlainCyclohexene
      ? '环己烯'
      : mergedFormula || '环加成产物';
  const adductNotes = isNadicAnhydride
    ? `${dieneTitle} 与 ${dienophileTitle} 一步协同 [4+2] 环加成，受次级轨道相互作用控制高选择性生成动力学主产物 endo-纳迪克酸酐（楔形/虚线键已标示桥碳与内型顺式构型）`
    : isPlainCyclohexene
      ? `${dieneTitle} 与 ${dienophileTitle} 经高温加压协同 [4+2] 环加成生成环己烯（高温下伴随 1,3-丁二烯自二聚生成 4-乙烯基环己烯的竞争路径）`
      : `${dieneTitle} 与 ${dienophileTitle} 协同 [4+2] 环加成生成的六元环己烯骨架`;

  return [
    {
      graph: merged,
      title: adductTitle,
      coeff: 1,
      notes: adductNotes,
    },
  ];
}

/** 9. Michael 1,4-共轭加成产物图重写器（α,β-不饱和受体 Cβ=Cα-EWG + 软亲核体 -> 1,4-加合物） */
export function buildMichaelAdditionProducts(
  enoneGraph: ChemGraph,
  nuGraph: ChemGraph,
  enoneTitle: string,
  nuTitle: string
): PathwayProductSpec[] | null {
  const en = cloneGraph(enoneGraph);
  const eAdj = buildAdj(en);
  const eMap = new Map(en.atoms.map((a) => [a.id, a]));

  const isEwgCarbon = (cid: number) =>
    (eAdj.get(cid) ?? []).some(
      (e) =>
        (e.order === 2 && eMap.get(e.to)?.atomic_num === 8) ||
        (e.order === 3 && eMap.get(e.to)?.atomic_num === 7)
    );

  let cAlphaId: number | null = null;
  let cBetaId: number | null = null;
  for (const b of en.bonds) {
    if (b.order !== 2 || b.is_aromatic) continue;
    const a1 = eMap.get(b.from);
    const a2 = eMap.get(b.to);
    if (!a1 || !a2 || a1.atomic_num !== 6 || a2.atomic_num !== 6) continue;
    const a1AdjEwg = (eAdj.get(a1.id) ?? []).some((e) => e.to !== a2.id && e.order === 1 && isEwgCarbon(e.to));
    const a2AdjEwg = (eAdj.get(a2.id) ?? []).some((e) => e.to !== a1.id && e.order === 1 && isEwgCarbon(e.to));
    if (a1AdjEwg && !a2AdjEwg) {
      cAlphaId = a1.id;
      cBetaId = a2.id;
      b.order = 1;
      break;
    } else if (a2AdjEwg && !a1AdjEwg) {
      cAlphaId = a2.id;
      cBetaId = a1.id;
      b.order = 1;
      break;
    }
  }
  if (cAlphaId === null || cBetaId === null) return null;

  const { anions: nuMainComps, neutrals: nuNeutrals } = splitSaltSpectatorCations(cloneGraph(nuGraph));
  const nuWork = nuMainComps[0] ?? nuNeutrals[0];
  if (!nuWork) return null;
  const nAdj = buildAdj(nuWork);
  const nMap = new Map(nuWork.atoms.map((a) => [a.id, a]));
  const hasH = (a: AtomNode) => (a.implicit_h ?? 0) > 0 || (nAdj.get(a.id) ?? []).some((e) => nMap.get(e.to)?.atomic_num === 1);

  let nuAtom = nuWork.atoms.find((a) => a.formal_charge < 0 && [6, 16, 7].includes(a.atomic_num));
  if (nuAtom) {
    nuAtom.formal_charge = 0;
  } else {
    nuAtom = nuWork.atoms.find((a) => (a.atomic_num === 16 || a.atomic_num === 7) && a.formal_charge === 0 && hasH(a));
    if (!nuAtom || !stripOneH(nuWork, nuAtom.id)) return null;
  }

  const cAlpha = eMap.get(cAlphaId)!;
  cAlpha.implicit_h = (cAlpha.implicit_h ?? 0) + 1;
  const prod = mergeAndBond(en, cBetaId, nuWork, nuAtom.id, 1, 'michael-14');
  if (!prod) return null;
  return [
    {
      graph: prod,
      title: 'Michael 1,4-共轭加成产物',
      coeff: 1,
      notes: `${nuTitle} 进攻 ${enoneTitle} β-碳生成的 1,4-加合物`,
    },
  ];
}

/** 检测分子图是否含异氰酸酯基团（R–N=C=O 或 HN=C=O） */
export function hasIsocyanateGroup(graph: ChemGraph): boolean {
  const adj = buildAdj(graph);
  const aMap = new Map(graph.atoms.map((a) => [a.id, a]));
  for (const c of graph.atoms) {
    if (c.atomic_num !== 6 || c.formal_charge !== 0) continue;
    const nbs = adj.get(c.id) ?? [];
    if (nbs.length !== 2) continue;
    const oEdge = nbs.find((e) => {
      if (e.order !== 2 || e.is_aromatic) return false;
      const o = aMap.get(e.to);
      return o && o.atomic_num === 8 && o.formal_charge === 0 && (adj.get(o.id)?.length ?? 0) === 1;
    });
    const nEdge = nbs.find((e) => {
      if (e.order !== 2 || e.is_aromatic) return false;
      const n = aMap.get(e.to);
      if (!n || n.atomic_num !== 7 || n.formal_charge !== 0) return false;
      const nNbs = adj.get(n.id) ?? [];
      return nNbs.length <= 2 && nNbs.every((ne) => ne.to === c.id || (ne.order === 1 && aMap.get(ne.to)?.atomic_num !== 8));
    });
    if (oEdge && nEdge) return true;
  }
  return false;
}

/** 9c. 酰胺 Vilsmeier 型亲电活化成盐（DMF + Tf₂O / POCl₃ / SOCl₂ / (COCl)₂ → 亚胺鎓盐 + 离去阴离子/气体） */
export function buildVilsmeierAmideActivationProducts(
  electrophileFormula: string
): {
  title: string;
  summary: string;
  deltaGKjMol: number;
  safetyWarning: string;
  products: PathwayProductSpec[];
} | null {
  const mkGraph = (
    id: string,
    atomsSpec: Array<{ id: number; z: number; x: number; y: number; q?: number; h?: number }>,
    bondsSpec: Array<[number, number, 1 | 2 | 3]>
  ): ChemGraph => {
    const atoms: AtomNode[] = atomsSpec.map((a) => ({
      id: a.id,
      atomic_num: a.z,
      element: Z_TO_SYMBOL[a.z] ?? 'C',
      formal_charge: a.q ?? 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: a.h ?? 0,
      pos_2d: [a.x, a.y],
      pos_3d: null,
    }));
    const bonds: BondEdge[] = bondsSpec.map(([from, to, order], idx) => ({
      id: idx + 1,
      from,
      to,
      order,
      stereo: 'None',
    }));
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
      false
    ).graph;
  };

  // [Me₂N=CH–OTf]⁺ (C4H7F3NO3S⁺) + [TfO]⁻ (CF3O3S⁻) => C5H7F6NO6S2 (100% 原子与电荷守恒)
  if (electrophileFormula === 'C2F6O5S2') {
    const iminiumTriflateCation = mkGraph(
      'vilsmeier-iminium-otf',
      [
        { id: 1, z: 6, x: 40, y: 60, h: 3 },   // Me
        { id: 2, z: 7, x: 86, y: 90, q: 1, h: 0 }, // N+
        { id: 3, z: 6, x: 40, y: 120, h: 3 },  // Me
        { id: 4, z: 6, x: 138, y: 90, h: 1 },  // =CH-
        { id: 5, z: 8, x: 184, y: 90, h: 0 },  // -O-
        { id: 6, z: 16, x: 230, y: 90, h: 0 }, // -S(=O)2-
        { id: 7, z: 8, x: 230, y: 44, h: 0 },  // =O
        { id: 8, z: 8, x: 230, y: 136, h: 0 }, // =O
        { id: 9, z: 6, x: 278, y: 90, h: 0 },  // -CF3
        { id: 10, z: 9, x: 318, y: 62, h: 0 }, // F
        { id: 11, z: 9, x: 324, y: 90, h: 0 }, // F
        { id: 12, z: 9, x: 318, y: 118, h: 0 },// F
      ],
      [
        [1, 2, 1], [3, 2, 1], [2, 4, 2], [4, 5, 1], [5, 6, 1],
        [6, 7, 2], [6, 8, 2], [6, 9, 1], [9, 10, 1], [9, 11, 1], [9, 12, 1],
      ]
    );
    const triflateAnion = mkGraph(
      'vilsmeier-tfo-anion',
      [
        { id: 1, z: 8, x: 60, y: 90, q: -1, h: 0 }, // [O-]
        { id: 2, z: 16, x: 108, y: 90, h: 0 },      // S
        { id: 3, z: 8, x: 108, y: 44, h: 0 },       // =O
        { id: 4, z: 8, x: 108, y: 136, h: 0 },      // =O
        { id: 5, z: 6, x: 158, y: 90, h: 0 },       // CF3
        { id: 6, z: 9, x: 198, y: 62, h: 0 },       // F
        { id: 7, z: 9, x: 204, y: 90, h: 0 },       // F
        { id: 8, z: 9, x: 198, y: 118, h: 0 },      // F
      ],
      [
        [1, 2, 1], [2, 3, 2], [2, 4, 2], [2, 5, 1], [5, 6, 1], [5, 7, 1], [5, 8, 1],
      ]
    );
    return {
      title: 'Vilsmeier 型亚胺鎓盐活化（DMF + Tf₂O）',
      summary:
        'DMF 酰胺氮孤对电子向羰基离域，由亲核酰胺氧原子进攻三氟甲磺酸酐（Tf₂O）磺酰硫中心并离去 TfO⁻，直接生成共振稳定的 Vilsmeier 型亚胺鎓三氟甲磺酸盐 [Me₂N=CH–OTf]⁺ [TfO]⁻（ΔG ≈ -95 kJ/mol，强放热、遇水剧烈水解）。',
      deltaGKjMol: -95,
      safetyWarning:
        '强放热且产物对湿气极敏感（遇微量水即水解生成超强酸 TfOH），常规实验建议在 0 °C 以下于无水 DCM 中滴加控温。',
      products: [
        {
          title: 'Vilsmeier 亚胺鎓三氟甲磺酸阳离子',
          coeff: 1,
          graph: iminiumTriflateCation,
          notes: '[Me₂N=CH–OTf]⁺（酰胺氧亲核进攻 Tf₂O 形成的共振稳定亚胺鎓活性阳离子）',
          isByproduct: false,
        },
        {
          title: '三氟甲磺酸根阴离子',
          coeff: 1,
          graph: triflateAnion,
          notes: 'TfO⁻（极佳离去基，与 [Me₂N=CH–OTf]⁺ 形成紧密离子对）',
          isByproduct: true,
        },
      ],
    };
  }

  // [Me₂N=CH–Cl]⁺ (C3H7ClN⁺) 氯亚胺鎓阳离子（Vilsmeier 试剂核心）
  const chloroIminium = mkGraph(
    'vilsmeier-chloroiminium',
    [
      { id: 1, z: 6, x: 48, y: 60, h: 3 },
      { id: 2, z: 7, x: 96, y: 90, q: 1, h: 0 },
      { id: 3, z: 6, x: 48, y: 120, h: 3 },
      { id: 4, z: 6, x: 148, y: 90, h: 1 },
      { id: 5, z: 17, x: 196, y: 90, h: 0 },
    ],
    [
      [1, 2, 1], [3, 2, 1], [2, 4, 2], [4, 5, 1],
    ]
  );

  // DMF + POCl₃ -> [Me₂N=CH–Cl]⁺ + [OPOCl₂]⁻ (C3H7Cl3NO2P)
  if (electrophileFormula === 'Cl3OP') {
    const opocl2Anion = mkGraph(
      'vilsmeier-opocl2-anion',
      [
        { id: 1, z: 8, x: 64, y: 90, q: -1, h: 0 },
        { id: 2, z: 15, x: 112, y: 90, h: 0 },
        { id: 3, z: 8, x: 112, y: 44, h: 0 },
        { id: 4, z: 17, x: 156, y: 64, h: 0 },
        { id: 5, z: 17, x: 156, y: 116, h: 0 },
      ],
      [
        [1, 2, 1], [2, 3, 2], [2, 4, 1], [2, 5, 1],
      ]
    );
    return {
      title: 'Vilsmeier 试剂生成（DMF + POCl₃）',
      summary:
        'DMF 酰胺氧进攻 POCl₃ 生成二氯磷酸氧亚胺鎓中间体，经氯离子取代重排形成经典 Vilsmeier 氯亚胺鎓盐 [Me₂N=CH–Cl]⁺ [OPOCl₂]⁻（ΔG ≈ -82 kJ/mol）。',
      deltaGKjMol: -82,
      safetyWarning: '放热反应且对湿气敏感，常规操作需冰浴（0–5 °C）缓慢滴加 POCl₃。',
      products: [
        {
          title: '氯亚胺鎓阳离子（Vilsmeier 试剂）',
          coeff: 1,
          graph: chloroIminium,
          notes: '[Me₂N=CH–Cl]⁺（经典 Vilsmeier–Haack 甲酰化亲电活性物种）',
          isByproduct: false,
        },
        {
          title: '二氯磷酸根阴离子',
          coeff: 1,
          graph: opocl2Anion,
          notes: '[OPOCl₂]⁻ 对阴离子',
          isByproduct: true,
        },
      ],
    };
  }

  // DMF + SOCl₂ -> [Me₂N=CH–Cl]⁺ + Cl⁻ + SO₂ (C3H7Cl2NO2S)
  if (electrophileFormula === 'Cl2OS') {
    const clAnion = mkGraph('vilsmeier-cl-anion', [{ id: 1, z: 17, x: 100, y: 90, q: -1, h: 0 }], []);
    const so2 = mkGraph(
      'vilsmeier-so2',
      [
        { id: 1, z: 8, x: 64, y: 102, h: 0 },
        { id: 2, z: 16, x: 108, y: 78, h: 0 },
        { id: 3, z: 8, x: 152, y: 102, h: 0 },
      ],
      [[1, 2, 2], [2, 3, 2]]
    );
    return {
      title: 'Vilsmeier 氯亚胺鎓盐生成（DMF + SOCl₂）',
      summary:
        'DMF 酰胺氧进攻氯化亚砜（SOCl₂）并释放 SO₂，生成 Vilsmeier 氯亚胺鎓氯化物 [Me₂N=CH–Cl]⁺ Cl⁻ 与二氧化硫（ΔG ≈ -76 kJ/mol）。',
      deltaGKjMol: -76,
      safetyWarning: '反应放热并逸出刺激性 SO₂ 气体，需在通风橱内低温控温操作。',
      products: [
        {
          title: '氯亚胺鎓阳离子（Vilsmeier 试剂）',
          coeff: 1,
          graph: chloroIminium,
          notes: '[Me₂N=CH–Cl]⁺',
          isByproduct: false,
        },
        {
          title: '氯离子',
          coeff: 1,
          graph: clAnion,
          notes: 'Cl⁻ 对阴离子',
          isByproduct: true,
        },
        {
          title: '二氧化硫',
          coeff: 1,
          graph: so2,
          notes: '副产物 SO₂ 气体',
          isByproduct: true,
        },
      ],
    };
  }

  // DMF + (COCl)₂ -> [Me₂N=CH–Cl]⁺ + Cl⁻ + CO + CO₂ (C5H7Cl2NO3)
  if (electrophileFormula === 'C2Cl2O2') {
    const clAnion = mkGraph('vilsmeier-ox-cl', [{ id: 1, z: 17, x: 100, y: 90, q: -1, h: 0 }], []);
    const co = mkGraph(
      'vilsmeier-co',
      [
        { id: 1, z: 6, x: 84, y: 90, q: -1, h: 0 },
        { id: 2, z: 8, x: 132, y: 90, q: 1, h: 0 },
      ],
      [[1, 2, 3]]
    );
    const co2 = mkGraph(
      'vilsmeier-co2',
      [
        { id: 1, z: 8, x: 64, y: 90, h: 0 },
        { id: 2, z: 6, x: 108, y: 90, h: 0 },
        { id: 3, z: 8, x: 152, y: 90, h: 0 },
      ],
      [[1, 2, 2], [2, 3, 2]]
    );
    return {
      title: 'Vilsmeier 氯亚胺鎓盐生成（DMF + 草酰氯）',
      summary:
        'DMF 酰胺氧进攻草酰氯（(COCl)₂）并迅速脱除 CO 与 CO₂，定量生成 Vilsmeier 氯亚胺鎓氯化物 [Me₂N=CH–Cl]⁺ Cl⁻（ΔG ≈ -118 kJ/mol）。',
      deltaGKjMol: -118,
      safetyWarning: '反应迅速放热并大量逸出剧毒 CO 与 CO₂ 气体，严禁密闭容器操作，须在通风橱 0 °C 滴加。',
      products: [
        {
          title: '氯亚胺鎓阳离子（Vilsmeier 试剂）',
          coeff: 1,
          graph: chloroIminium,
          notes: '[Me₂N=CH–Cl]⁺',
          isByproduct: false,
        },
        {
          title: '氯离子',
          coeff: 1,
          graph: clAnion,
          notes: 'Cl⁻ 对阴离子',
          isByproduct: true,
        },
        {
          title: '一氧化碳',
          coeff: 1,
          graph: co,
          notes: '副产物 CO 气体（剧毒）',
          isByproduct: true,
        },
        {
          title: '二氧化碳',
          coeff: 1,
          graph: co2,
          notes: '副产物 CO₂ 气体',
          isByproduct: true,
        },
      ],
    };
  }

  return null;
}

/** 9b. 异氰酸酯亲核加成产物图重写器（R–N=C=O + 伯/仲胺 → 取代脲；+ 醇/酚 → 氨基甲酸酯） */
export function buildIsocyanateAdditionProducts(
  isoGraph: ChemGraph,
  nuGraph: ChemGraph,
  isoTitle: string,
  nuTitle: string
): { products: PathwayProductSpec[]; kind: 'urea' | 'carbamate' } | null {
  const iso = cloneGraph(isoGraph);
  const iAdj = buildAdj(iso);
  const iMap = new Map(iso.atoms.map((a) => [a.id, a]));

  let cId: number | null = null;
  let nId: number | null = null;
  let ncBond: ChemGraph['bonds'][number] | null = null;
  for (const c of iso.atoms) {
    if (c.atomic_num !== 6 || c.formal_charge !== 0) continue;
    const nbs = iAdj.get(c.id) ?? [];
    if (nbs.length !== 2) continue;
    const oEdge = nbs.find((e) => {
      if (e.order !== 2 || e.is_aromatic) return false;
      const o = iMap.get(e.to);
      return o && o.atomic_num === 8 && o.formal_charge === 0 && (iAdj.get(o.id)?.length ?? 0) === 1;
    });
    const nEdge = nbs.find((e) => {
      if (e.order !== 2 || e.is_aromatic) return false;
      const n = iMap.get(e.to);
      if (!n || n.atomic_num !== 7 || n.formal_charge !== 0) return false;
      const nNbs = iAdj.get(n.id) ?? [];
      return nNbs.length <= 2 && nNbs.every((ne) => ne.to === c.id || (ne.order === 1 && iMap.get(ne.to)?.atomic_num !== 8));
    });
    if (oEdge && nEdge) {
      cId = c.id;
      nId = nEdge.to;
      ncBond = iso.bonds.find(
        (b) => (b.from === c.id && b.to === nEdge.to) || (b.to === c.id && b.from === nEdge.to)
      ) ?? null;
      break;
    }
  }
  if (cId === null || nId === null || !ncBond) return null;

  const { anions: nuMainComps, neutrals: nuNeutrals } = splitSaltSpectatorCations(cloneGraph(nuGraph));
  const nuWork = nuMainComps[0] ?? nuNeutrals[0];
  if (!nuWork) return null;
  const nAdj = buildAdj(nuWork);
  const nMap = new Map(nuWork.atoms.map((a) => [a.id, a]));
  const hasH = (a: AtomNode) =>
    (a.implicit_h ?? 0) > 0 || (nAdj.get(a.id) ?? []).some((e) => nMap.get(e.to)?.atomic_num === 1);

  const isElectronWithdrawingCenter = (aid: number) => {
    const a = nMap.get(aid);
    if (!a) return false;
    const nbs = nAdj.get(aid) ?? [];
    if (a.atomic_num === 6) {
      return nbs.some((e) => e.order === 2 && !e.is_aromatic && (nMap.get(e.to)?.atomic_num === 8 || nMap.get(e.to)?.atomic_num === 16));
    }
    if (a.atomic_num === 16 || a.atomic_num === 15) {
      return nbs.some((e) => e.order === 2 && nMap.get(e.to)?.atomic_num === 8);
    }
    if (a.atomic_num === 7) {
      return nbs.some((e) => e.order >= 2 && nMap.get(e.to)?.atomic_num === 8);
    }
    return false;
  };

  // Priority 1: primary / secondary amine N-H (aliphatic > aryl/heteroaryl; exclude amides, sulfonamides, aromatic ring nH)
  let nuAtom: AtomNode | null = null;
  let kind: 'urea' | 'carbamate' = 'urea';
  let bestScore = -1;
  for (const a of nuWork.atoms) {
    if (a.atomic_num !== 7 || a.formal_charge !== 0 || !hasH(a)) continue;
    const nbs = nAdj.get(a.id) ?? [];
    const heavyNbs = nbs.filter((e) => nMap.get(e.to)?.atomic_num !== 1);
    if (heavyNbs.length > 2) continue;
    if (!nbs.every((e) => e.order === 1 && !e.is_aromatic)) continue;
    if (heavyNbs.some((e) => isElectronWithdrawingCenter(e.to) || nMap.get(e.to)?.atomic_num === 8)) continue;
    const attachedToAromatic = heavyNbs.some((e) => (nAdj.get(e.to) ?? []).some((ne) => ne.is_aromatic));
    const score = (attachedToAromatic ? 20 : 40) + (heavyNbs.length <= 1 ? 5 : 0);
    if (score > bestScore) {
      bestScore = score;
      nuAtom = a;
      kind = 'urea';
    }
  }

  // Priority 2: alcohol / phenol O-H (exclude carboxylic/sulfonic acids, peroxides, water)
  if (!nuAtom) {
    for (const a of nuWork.atoms) {
      if (a.atomic_num !== 8 || a.formal_charge !== 0 || !hasH(a)) continue;
      const nbs = nAdj.get(a.id) ?? [];
      const heavyNbs = nbs.filter((e) => nMap.get(e.to)?.atomic_num !== 1);
      if (heavyNbs.length !== 1) continue;
      const target = nMap.get(heavyNbs[0].to);
      if (!target || target.atomic_num !== 6 || heavyNbs[0].order !== 1) continue;
      if (isElectronWithdrawingCenter(target.id)) continue;
      const isPhenol = (nAdj.get(target.id) ?? []).some((ne) => ne.is_aromatic);
      const score = isPhenol ? 10 : 15;
      if (score > bestScore) {
        bestScore = score;
        nuAtom = a;
        kind = 'carbamate';
      }
    }
  }

  if (!nuAtom || !stripOneH(nuWork, nuAtom.id)) return null;

  ncBond.order = 1;
  const nAtom = iMap.get(nId)!;
  nAtom.implicit_h = (nAtom.implicit_h ?? 0) + 1;
  const prod = mergeAndBond(iso, cId, nuWork, nuAtom.id, 1, 'isocyanate-add');
  if (!prod) return null;
  return {
    kind,
    products: [
      {
        graph: prod,
        title: kind === 'urea' ? '取代脲' : '氨基甲酸酯',
        coeff: 1,
        notes:
          kind === 'urea'
            ? `${nuTitle} 亲核进攻异氰酸酯 ${isoTitle} 的 sp 羰基碳生成的取代脲（100% 原子经济性）`
            : `${nuTitle} 亲核进攻异氰酸酯 ${isoTitle} 的 sp 羰基碳生成的氨基甲酸酯（100% 原子经济性）`,
      },
    ],
  };
}

/** 10. 无机水敏卤化物水解/碱解产物构造器（PCl3, POCl3, SOCl2） */
export function buildInorganicHalideHydrolysisProducts(
  halideFormula: string,
  baseAlkaliSymbol: string | null // 非空表示过量强碱 MOH（如 Li/Na/K）中和成盐
): { products: PathwayProductSpec[]; reactantCoeffs?: number[] } | null {
  if (halideFormula === 'Cl3P' || halideFormula === 'PCl3') {
    if (baseAlkaliSymbol) {
      const m2hpo3 = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'HPO3^2-', `hyd-${baseAlkaliSymbol}2hpo3`);
      const mcl = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'Cl-', `hyd-${baseAlkaliSymbol}cl`);
      const h2o = buildStandardSmallGraph('H2O', 'hyd-h2o-p3');
      if (!m2hpo3 || !mcl || !h2o) return null;
      const mZh = alkaliSymbolToZh(baseAlkaliSymbol);
      return {
        products: [
          { graph: m2hpo3, title: `亚磷酸${mZh}`, coeff: 1, notes: 'PCl₃ 在足量强碱下中和生成的亚磷酸盐' },
          { graph: mcl, title: `氯化${mZh}`, coeff: 3, isByproduct: true, notes: '氯离子被强碱中和为盐' },
          { graph: h2o, title: '水', coeff: 2, isByproduct: true, notes: '中和副产物水' },
        ],
      };
    }
    const h3po3 = buildStandardSmallGraph('H3PO3', 'hyd-h3po3');
    const hcl = buildStandardSmallGraph('HCl', 'hyd-hcl');
    if (!h3po3 || !hcl) return null;
    return {
      products: [
        { graph: h3po3, title: '亚磷酸', coeff: 1, notes: 'PCl₃ 水解主产物' },
        { graph: hcl, title: '氯化氢', coeff: 3, isByproduct: true, notes: '水解释放的 HCl 酸雾' },
      ],
    };
  }
  if (halideFormula === 'Cl3OP' || halideFormula === 'POCl3') {
    if (baseAlkaliSymbol) {
      const m3po4 = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'PO4^3-', `hyd-${baseAlkaliSymbol}3po4`);
      const mcl = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'Cl-', `hyd-${baseAlkaliSymbol}cl`);
      const h2o = buildStandardSmallGraph('H2O', 'hyd-h2o');
      if (!m3po4 || !mcl || !h2o) return null;
      const mZh = alkaliSymbolToZh(baseAlkaliSymbol);
      return {
        products: [
          { graph: m3po4, title: `磷酸${mZh}`, coeff: 1, notes: 'POCl₃ 在足量强碱下中和生成的磷酸盐' },
          { graph: mcl, title: `氯化${mZh}`, coeff: 3, isByproduct: true, notes: '氯离子被强碱中和为盐（不逸出 HCl 酸雾）' },
          { graph: h2o, title: '水', coeff: 3, isByproduct: true, notes: '中和副产物水' },
        ],
      };
    }
    const h3po4 = buildStandardSmallGraph('H3PO4', 'hyd-h3po4');
    const hcl = buildStandardSmallGraph('HCl', 'hyd-hcl');
    if (!h3po4 || !hcl) return null;
    return {
      products: [
        { graph: h3po4, title: '磷酸', coeff: 1, notes: 'POCl₃ 水解主产物' },
        { graph: hcl, title: '氯化氢', coeff: 3, isByproduct: true, notes: '水解副产物 HCl' },
      ],
    };
  }
  if (halideFormula === 'Cl2OS' || halideFormula === 'SOCl2') {
    if (baseAlkaliSymbol) {
      const m2so3 = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'SO3^2-', `hyd-${baseAlkaliSymbol}2so3`);
      const mcl = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'Cl-', `hyd-${baseAlkaliSymbol}cl-s`);
      const h2o = buildStandardSmallGraph('H2O', 'hyd-h2o-s');
      if (!m2so3 || !mcl || !h2o) return null;
      const mZh = alkaliSymbolToZh(baseAlkaliSymbol);
      return {
        products: [
          { graph: m2so3, title: `亚硫酸${mZh}`, coeff: 1, notes: 'SOCl₂ 在足量强碱下中和生成的亚硫酸盐' },
          { graph: mcl, title: `氯化${mZh}`, coeff: 2, isByproduct: true, notes: '氯离子被强碱中和为盐' },
          { graph: h2o, title: '水', coeff: 2, isByproduct: true, notes: '中和副产物水' },
        ],
      };
    }
    const so2 = buildStandardSmallGraph('SO2', 'hyd-so2');
    const hcl = buildStandardSmallGraph('HCl', 'hyd-hcl');
    if (!so2 || !hcl) return null;
    return {
      products: [
        { graph: so2, title: '二氧化硫', coeff: 1, notes: 'SOCl₂ 水解释放 SO₂ 气体' },
        { graph: hcl, title: '氯化氢', coeff: 2, isByproduct: true, notes: '水解释放 HCl 酸雾' },
      ],
    };
  }
  return null;
}

function classifyOxyanionSaltName(
  deprotGraph: ChemGraph,
  deprotAtomId: number,
  proticTitle: string,
  metalZh: string
): string {
  const amap = new Map(deprotGraph.atoms.map((a) => [a.id, a]));
  const adj = buildAdj(deprotGraph);
  const cleanTitle = proticTitle.replace(/（[^）]*）|\([^)]*\)/g, '').trim();
  const isAcidTitle = /酸$/.test(cleanTitle) && !/[A-Za-z0-9]/.test(cleanTitle);
  const heavyNbrs = (id: number) =>
    (adj.get(id) ?? []).filter((e) => amap.get(e.to)?.atomic_num !== 1);
  const isCarbonylCarbon = (cid: number): boolean => {
    const ca = amap.get(cid);
    if (!ca || ca.atomic_num !== 6) return false;
    return heavyNbrs(cid).some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
  };

  const oNbrs = heavyNbrs(deprotAtomId);
  // 1) 过氧羧酸盐（[O-]–O–C(=O)–）
  for (const e of oNbrs) {
    const nb = amap.get(e.to);
    if (nb && nb.atomic_num === 8 && e.order === 1) {
      const nextNbrs = heavyNbrs(nb.id).filter((x) => x.to !== deprotAtomId);
      if (nextNbrs.some((x) => isCarbonylCarbon(x.to))) {
        return isAcidTitle ? `${cleanTitle}${metalZh}` : `过氧羧酸${metalZh}盐`;
      }
    }
  }
  // 2) 羧酸盐（[O-]–C(=O)–）
  if (oNbrs.some((e) => isCarbonylCarbon(e.to))) {
    return isAcidTitle ? `${cleanTitle}${metalZh}` : `羧酸${metalZh}盐`;
  }
  // 3) 酚盐（[O-] 直接连在芳环/双键交替环碳上）
  for (const e of oNbrs) {
    const cAtom = amap.get(e.to);
    if (cAtom && cAtom.atomic_num === 6) {
      const cNbrs = heavyNbrs(cAtom.id);
      if (cNbrs.some((x) => x.order >= 1.5 && amap.get(x.to)?.atomic_num === 6)) {
        return `${metalZh}酚盐`;
      }
    }
  }
  // 4) 醇盐
  return `${metalZh}醇盐`;
}

/** 11. 强氢负离子淬灭产物构造器（NaH/LiAlH4 + H2O/ROH/RCOOH -> 醇盐/过氧羧酸盐/羧酸盐 + H2↑） */
export function buildHydrideQuenchProducts(
  hydrideGraph: ChemGraph,
  proticGraph: ChemGraph,
  proticTitle: string
): PathwayProductSpec[] | null {
  const hSum = computeSummary(hydrideGraph);
  const pCopy = cloneGraph(proticGraph);
  const pAdj = buildAdj(pCopy);
  const pMap = new Map(pCopy.atoms.map((a) => [a.id, a]));
  const hasH = (a: AtomNode) => (a.implicit_h ?? 0) > 0 || (pAdj.get(a.id) ?? []).some((e) => pMap.get(e.to)?.atomic_num === 1);

  const ohAtom = pCopy.atoms.find(
    (a) => (a.atomic_num === 8 || a.atomic_num === 16 || a.atomic_num === 9 || a.atomic_num === 17 || a.atomic_num === 35 || a.atomic_num === 53) && a.formal_charge === 0 && hasH(a)
  );
  if (!ohAtom || !stripOneH(pCopy, ohAtom.id)) return null;
  ohAtom.formal_charge = -1;

  const h2 = buildStandardSmallGraph('H2', 'quench-h2');
  if (!h2) return null;

  // NaH / KH / LiH: 1:1 脱质子生成 M+ R-O- + H2↑
  const alkali = hydrideGraph.atoms.find((a) => ALKALI_Z.has(a.atomic_num));
  const hasAl = hydrideGraph.atoms.some((a) => a.atomic_num === 13);
  const hasB = hydrideGraph.atoms.some((a) => a.atomic_num === 5);

  // 中性有机金属氢化物（如 DIBAL-H: R2Al-H、BH3）+ 质子酸 H-A
  if (!alkali && (hasAl || hasB)) {
    const hydCopy = cloneGraph(hydrideGraph);
    const center = hydCopy.atoms.find((a) => (a.atomic_num === 13 || a.atomic_num === 5) && a.formal_charge === 0);
    if (center && stripOneH(hydCopy, center.id)) {
      const pFormula = computeSummary(proticGraph).formula;
      const isInorganicProtic = !proticGraph.atoms.some((a) => a.atomic_num === 6);
      const STRONG_MONOPROTIC_MINERAL_ACIDS: Record<string, string> = {
        HNO3: '硝酸铝',
        ClHO4: '高氯酸铝',
        HClO4: '高氯酸铝',
        ClH: '氯化铝',
        HCl: '氯化铝',
        BrH: '溴化铝',
        HBr: '溴化铝',
        HI: '碘化铝',
      };
      // 烷基铝氢化物（如 DIBAL-H: i-Bu2AlH）遇强无机酸（HNO3 / HCl / HBr / HI / HClO4）：
      // Al–H 与两条 Al–C 键全部彻底质子解断裂，生成无机铝盐 AlX3 + 2 RH↑ + H2↑（严禁残留 R2Al-ONO2）
      if (center.atomic_num === 13 && isInorganicProtic && STRONG_MONOPROTIC_MINERAL_ACIDS[pFormula]) {
        const hydAdj = buildAdj(hydCopy);
        const hydMap = new Map(hydCopy.atoms.map((a) => [a.id, a]));
        const alkylRoots = (hydAdj.get(center.id) ?? [])
          .map((e) => e.to)
          .filter((id) => hydMap.get(id)?.atomic_num === 6);
        if (alkylRoots.length === 2) {
          const alCat = makeRawGraph('q-al-min', [makeAtom(1, 13, 3, 0, 0, 0)], []);
          const alSalt = combineFragmentsAsSalt(
            [alCat, cloneGraph(pCopy), cloneGraph(pCopy), cloneGraph(pCopy)],
            'quench-al-mineral-salt'
          );
          const extractAlkaneFromRoot = (rootId: number, suffix: string): ChemGraph | null => {
            const visited = new Set<number>([rootId]);
            const queue = [rootId];
            while (queue.length > 0) {
              const cur = queue.shift()!;
              for (const edge of hydAdj.get(cur) ?? []) {
                if (edge.to === center.id || visited.has(edge.to)) continue;
                visited.add(edge.to);
                queue.push(edge.to);
              }
            }
            const idMap = new Map<number, number>();
            const atoms: AtomNode[] = [];
            for (const a of hydCopy.atoms) {
              if (!visited.has(a.id)) continue;
              const nid = atoms.length + 1;
              idMap.set(a.id, nid);
              atoms.push({
                ...a,
                id: nid,
                implicit_h: (a.implicit_h ?? 0) + (a.id === rootId ? 1 : 0),
              });
            }
            const bonds = hydCopy.bonds
              .filter((b) => visited.has(b.from) && visited.has(b.to))
              .map((b, idx) => ({
                ...b,
                id: idx + 1,
                from: idMap.get(b.from)!,
                to: idMap.get(b.to)!,
              }));
            return atoms.length > 0 ? makeRawGraph(`quench-alkane-${suffix}`, atoms, bonds) : null;
          };
          const alk1 = extractAlkaneFromRoot(alkylRoots[0], '1');
          const alk2 = extractAlkaneFromRoot(alkylRoots[1], '2');
          if (alSalt && alk1 && alk2) {
            const f1 = computeSummary(alk1).formula;
            const f2 = computeSummary(alk2).formula;
            const alkaneName = (f: string) =>
              f === 'C4H10' ? '异丁烷' : f === 'C2H6' ? '乙烷' : f === 'CH4' ? '甲烷' : `烷烃 (${f})`;
            const saltName = STRONG_MONOPROTIC_MINERAL_ACIDS[pFormula];
            const isNitric = pFormula === 'HNO3';
            const results: PathwayProductSpec[] = [
              {
                graph: alSalt,
                title: saltName,
                coeff: 1,
                notes: isNitric
                  ? `强酸彻底断裂 Al–H 与两条 Al–C 键生成无机铝盐 ${saltName}（浓硝酸体系剧烈放热，伴随 NO₂ 氧化副反应）`
                  : `强无机酸彻底断裂 Al–H 与两条 Al–C 键生成无机铝盐 ${saltName}`,
              },
            ];
            if (f1 === f2) {
              results.push({
                graph: alk1,
                title: alkaneName(f1),
                coeff: 2,
                isByproduct: true,
                notes: '两条 Al–C 烷基键质子解断裂释放的烷烃气体',
              });
            } else {
              results.push(
                { graph: alk1, title: alkaneName(f1), coeff: 1, isByproduct: true, notes: 'Al–C 键质子解断裂产物' },
                { graph: alk2, title: alkaneName(f2), coeff: 1, isByproduct: true, notes: 'Al–C 键质子解断裂产物' }
              );
            }
            results.push({
              graph: h2,
              title: '氢气',
              coeff: 1,
              isByproduct: true,
              notes: isNitric
                ? 'Al–H 键质子解剧烈放热析出易燃氢气（浓硝酸中可进一步被氧化）'
                : 'Al–H 键质子解剧烈放热析出易燃氢气（NFPA 易燃 4 / 反应性 3）',
            });
            return results;
          }
        }
      }

      ohAtom.formal_charge = 0;
      const alSalt = mergeAndBond(hydCopy, center.id, pCopy, ohAtom.id, 1, 'quench-orgal-salt');
      if (alSalt) {
        const cleanProtic = proticTitle.replace(/\s*\([^)]*\)\s*/g, '').trim() || proticTitle;
        const cCount = hydrideGraph.atoms.filter((a) => a.atomic_num === 6).length;
        const metalLabel =
          center.atomic_num === 13
            ? cCount === 8
              ? '二异丁基铝'
              : cCount === 4
                ? '二乙基铝'
                : cCount === 2
                  ? '二甲基铝'
                  : '有机铝'
            : '有机硼盐/酯';
        const isCarboxylOh = (pAdj.get(ohAtom.id) ?? []).some((e) => {
          const cAtom = pMap.get(e.to);
          if (!cAtom || cAtom.atomic_num !== 6) return false;
          return (pAdj.get(cAtom.id) ?? []).some(
            (ce) => ce.to !== ohAtom.id && ce.order >= 2 && pMap.get(ce.to)?.atomic_num === 8
          );
        });
        const isPhenolicOh = !isCarboxylOh && (pAdj.get(ohAtom.id) ?? []).some((e) => {
          const cAtom = pMap.get(e.to);
          if (!cAtom || cAtom.atomic_num !== 6) return false;
          if (cAtom.is_aromatic) return true;
          // Fallback: check alternating 6-membered conjugated ring around cAtom
          let foundRing6 = false;
          const dfsRing = (curr: number, path: number[]) => {
            if (foundRing6) return;
            for (const edge of pAdj.get(curr) ?? []) {
              if (edge.to === cAtom.id && path.length === 6) {
                let dbl = 0;
                for (let idx = 0; idx < 6; idx++) {
                  const be = (pAdj.get(path[idx]) ?? []).find((x) => x.to === path[(idx + 1) % 6]);
                  if (be && (be.order === 2 || be.is_aromatic)) dbl++;
                }
                if (dbl >= 3) { foundRing6 = true; return; }
              }
              if (path.length < 6 && !path.includes(edge.to) && pMap.get(edge.to)?.atomic_num === 6) {
                dfsRing(edge.to, [...path, edge.to]);
              }
            }
          };
          dfsRing(cAtom.id, [cAtom.id]);
          return foundRing6;
        });
        const alkylPrefix =
          center.atomic_num === 13 && cCount === 8
            ? '二异丁基'
            : center.atomic_num === 13 && cCount === 4
              ? '二乙基'
              : center.atomic_num === 13 && cCount === 2
                ? '二甲基'
                : '';
        const phenoxyStem =
          cleanProtic === '苯酚' || cleanProtic === '酚'
            ? '苯氧基'
            : cleanProtic.endsWith('酚')
              ? cleanProtic.replace(/酚$/, '苯氧基')
              : `${cleanProtic}氧基`;
        const productTitle =
          center.atomic_num === 13 && isCarboxylOh
            ? `${cleanProtic}${metalLabel}`
            : center.atomic_num === 13 && isPhenolicOh
              ? (alkylPrefix ? `${alkylPrefix}${phenoxyStem}铝` : `${phenoxyStem}有机铝`)
              : center.atomic_num === 13 && metalLabel !== '有机铝'
                ? `${cleanProtic}淬灭${metalLabel}盐`
                : `${cleanProtic}淬灭${metalLabel === '有机铝' ? '有机铝盐/醇盐' : metalLabel}`;
        return [
          {
            graph: alSalt,
            title: productTitle,
            coeff: 1,
            notes: isPhenolicOh
              ? `切断 Al–H 与芳酚 O–H 生成的 1:1 芳氧基铝 Lewis 酸物种 ${productTitle}（可作大位阻温和路易斯酸催化剂）`
              : `切断金属–氢键与 ${cleanProtic} 质子键生成的 1:1 守恒产物 ${productTitle}（高危剧烈放热淬灭）`,
            ...(isPhenolicOh && center.atomic_num === 13 ? { spinLabel: 'LewisAcid' } : {}),
          },
          {
            graph: h2,
            title: '氢气',
            coeff: 1,
            isByproduct: true,
            notes: '剧烈放热析出易燃氢气（NFPA 易燃 4 / 反应性 3）',
          },
        ];
      }
    }
  }

  const alkaliZh = alkali?.atomic_num === 3 ? '锂' : alkali?.atomic_num === 11 ? '钠' : '钾';

  if (alkali && !hasAl) {
    const catFrag = makeRawGraph('q-cat', [makeAtom(1, alkali.atomic_num, 1, 0, 0, 0)], []);
    const salt = combineFragmentsAsSalt([catFrag, pCopy], 'quench-salt');
    if (!salt) return null;
    const saltLabel =
      ohAtom.atomic_num === 8
        ? classifyOxyanionSaltName(pCopy, ohAtom.id, proticTitle, alkaliZh)
        : `去质子化${alkaliZh}盐`;
    return [
      { graph: salt, title: saltLabel, coeff: 1, notes: `${proticTitle} 被强氢负离子脱质子生成的盐` },
      { graph: h2, title: '氢气', coeff: 1, isByproduct: true, notes: '剧烈放热析出易燃氢气' },
    ];
  }

  // LiAlH4 + 4 H2O -> LiOH + Al(OH)3↓ + 4 H2↑
  if (hasAl && computeSummary(proticGraph).formula === 'H2O') {
    const lioh = buildFullIonPairGraph('Li+', 'OH-', 'quench-lioh');
    const aloh3 = buildStandardSmallGraph('Al(OH)3', 'quench-aloh3');
    if (!lioh || !aloh3) return null;
    return [
      { graph: lioh, title: '氢氧化锂', coeff: 1, notes: 'LiAlH₄ 水解产物' },
      { graph: aloh3, title: '氢氧化铝', coeff: 1, notes: 'LiAlH₄ 水解沉淀产物' },
      { graph: h2, title: '氢气', coeff: 4, isByproduct: true, notes: '剧烈放热析出 4 equiv 氢气' },
    ];
  }

  // LiAlH4 + 4 ROH -> LiOR + Al(OR)3 + 4 H2↑（严格原子与电荷守恒）
  if (hasAl && alkali) {
    const liCat = makeRawGraph('q-li', [makeAtom(1, alkali.atomic_num, 1, 0, 0, 0)], []);
    const liSalt = combineFragmentsAsSalt([liCat, cloneGraph(pCopy)], 'quench-lior');
    const alCat = makeRawGraph('q-al', [makeAtom(1, 13, 3, 0, 0, 0)], []);
    const alSalt = combineFragmentsAsSalt([alCat, cloneGraph(pCopy), cloneGraph(pCopy), cloneGraph(pCopy)], 'quench-alor3');
    if (liSalt && alSalt) {
      const liSaltName =
        ohAtom.atomic_num === 8
          ? classifyOxyanionSaltName(pCopy, ohAtom.id, proticTitle, alkaliZh)
          : `${alkaliZh}盐`;
      const alSaltName =
        ohAtom.atomic_num === 8
          ? classifyOxyanionSaltName(pCopy, ohAtom.id, proticTitle, '铝')
          : '铝盐';
      return [
        { graph: liSalt, title: liSaltName, coeff: 1, notes: 'LiAlH₄ 与质子试剂淬灭生成的锂盐' },
        { graph: alSalt, title: alSaltName, coeff: 1, notes: 'LiAlH₄ 与质子试剂淬灭生成的铝盐' },
        { graph: h2, title: '氢气', coeff: 4, isByproduct: true, notes: '剧烈放热析出 4 equiv 氢气' },
      ];
    }
  }
  if (hSum.formula) {
    const deprot = finalizeAndValidateGraph(pCopy, 'quench-deprot');
    if (!deprot) return null;
    return [
      { graph: deprot, title: `${proticTitle}去质子化产物`, coeff: 1, notes: '强氢负离子淬灭产物' },
      { graph: h2, title: '氢气', coeff: 1, isByproduct: true, notes: '剧烈放热析出氢气' },
    ];
  }
  return null;
}

/** 12. 常见自发无机与过渡金属氧化还原产物构造器（电子半反应 + 溶剂/酸碱分叉配平） */
export function buildInorganicRedoxProducts(
  oxGraph: ChemGraph,
  redGraph: ChemGraph,
  opts?: { solvent?: SandboxSolvent; hasStrongAcid?: boolean; acidFormula?: string }
): PathwayProductSpec[] | null {
  const oxF = computeSummary(oxGraph).formula;
  const redF = computeSummary(redGraph).formula;
  const redAlkali = redGraph.atoms.find((a) => ALKALI_Z.has(a.atomic_num));
  const mSym = redAlkali ? (Z_TO_SYMBOL[redAlkali.atomic_num] ?? 'Na') : 'Na';

  const countZ = (g: ChemGraph): Map<number, number> => {
    const c = new Map<number, number>();
    for (const a of g.atoms) {
      c.set(a.atomic_num, (c.get(a.atomic_num) ?? 0) + 1);
      if ((a.implicit_h ?? 0) > 0) c.set(1, (c.get(1) ?? 0) + a.implicit_h);
    }
    return c;
  };
  const oxZ = countZ(oxGraph);
  const redZ = countZ(redGraph);
  const oxAlkali = oxGraph.atoms.find((a) => ALKALI_Z.has(a.atomic_num));
  const oxMSym = oxAlkali ? (Z_TO_SYMBOL[oxAlkali.atomic_num] ?? 'K') : null;
  const isPermanganateSalt = oxZ.get(25) === 1 && oxZ.get(8) === 4 && oxGraph.atoms.length <= 6;
  const isChromateOxide = oxZ.get(24) === 1 && oxZ.get(8) === 3 && oxGraph.atoms.length === 4;
  const isDichromateSalt = oxZ.get(24) === 2 && oxZ.get(8) === 7 && Boolean(oxMSym);
  const oxComps = splitConnectedComponents(cloneGraph(oxGraph));
  const pyridiniumComp =
    oxZ.get(24) === 1 && oxZ.get(8) === 3 && oxZ.get(17) === 1
      ? oxComps.find((c) => !c.atoms.some((a) => a.atomic_num === 24) && c.atoms.some((a) => a.atomic_num === 7))
      : undefined;
  const isPccLike = Boolean(pyridiniumComp);
  const buildPyHClGraph = (suffix: string): ChemGraph | null => {
    if (!pyridiniumComp) return null;
    const clFrag = makeRawGraph(`pcc-cl-${suffix}`, [makeAtom(1, 17, -1, 0, 0, 0)], []);
    return combineFragmentsAsSalt([pyridiniumComp, clFrag], `py-hcl-${suffix}`);
  };
  const isDibal = redZ.get(13) === 1 && redZ.get(6) === 8 && (redZ.get(1) ?? 0) === 19 && !redAlkali;
  const isLiAlH4 = redZ.get(13) === 1 && redZ.get(3) === 1 && (redZ.get(1) ?? 0) === 4;
  const isBorohydride = redZ.get(5) === 1 && (redZ.get(1) ?? 0) === 4 && Boolean(redAlkali);
  const isAlkaliHydride = redGraph.atoms.length === 2 && Boolean(redAlkali) && (redZ.get(1) ?? 0) === 1;
  const isPeroxide = redZ.get(1) === 2 && redZ.get(8) === 2 && redGraph.atoms.length <= 4;
  const isSulfiteSalt = redZ.get(16) === 1 && redZ.get(8) === 3 && Boolean(redAlkali);
  const isAproticSolvent = opts?.solvent !== 'water' && opts?.solvent !== 'protic_alcohol';

  // 过渡金属强氧化剂：无水非质子体系下 PCC + DIBAL-H / LiAlH4 / MBH4 / MH
  if (isPccLike && isDibal && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-pcc-dibal-cr2o3');
    const al2o3 = buildStandardSmallGraph('Al2O3', 'redox-pcc-dibal-al2o3');
    const pyHcl = buildPyHClGraph('dibal');
    const isobutane = buildStandardSmallGraph('i-C4H10', 'redox-pcc-dibal-c4h10');
    const isobutene = buildStandardSmallGraph('i-C4H8', 'redox-pcc-dibal-c4h8');
    if (cr2o3 && al2o3 && pyHcl && isobutane && isobutene) {
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 1, notes: 'Cr(VI) 氯铬酸根被 DIBAL-H 强还原生成暗绿色 Cr₂O₃ 沉淀' },
        { graph: al2o3, title: '氧化铝', coeff: 1, isByproduct: true, notes: 'DIBAL-H 氧化形成的无水 Al₂O₃ 胶体/固相氧化物' },
        { graph: pyHcl, title: '吡啶盐酸盐', coeff: 2, isByproduct: true, notes: 'PCC 中的吡啶鎓阳离子与氯离子结合为 Py·HCl 副产物' },
        { graph: isobutane, title: '异丁烷', coeff: 3, isByproduct: true, notes: 'Al–H 与部分异丁基质子化断裂释放异丁烷气体' },
        { graph: isobutene, title: '异丁烯', coeff: 1, isByproduct: true, notes: 'β-氢消除伴生异丁烯气体' },
      ];
    }
  }
  if (isPccLike && isLiAlH4 && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-pcc-lah-cr2o3');
    const lialo2 = buildFullIonPairGraph('Li+', 'AlO2-', 'redox-pcc-lah-lialo2');
    const pyHcl = buildPyHClGraph('lah');
    const h2 = buildStandardSmallGraph('H2', 'redox-pcc-lah-h2');
    if (cr2o3 && lialo2 && pyHcl && h2) {
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 2, notes: 'Cr(VI) 被 LiAlH₄ 还原生成暗绿色 Cr₂O₃ 沉淀' },
        { graph: lialo2, title: '偏铝酸锂', coeff: 3, isByproduct: true, notes: '铝锂氧化生成的混合氧化物盐' },
        { graph: pyHcl, title: '吡啶盐酸盐', coeff: 4, isByproduct: true, notes: 'PCC 伴生吡啶盐酸盐' },
        { graph: h2, title: '氢气', coeff: 6, isByproduct: true, notes: '强氢负离子氧化剧烈放热析氢' },
      ];
    }
  }
  if (isPccLike && isBorohydride && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-pcc-bh4-cr2o3');
    const mbo2 = buildFullIonPairGraph(`${mSym}+`, 'BO2-', `redox-pcc-${mSym}bo2`);
    const pyHcl = buildPyHClGraph('bh4');
    const h2 = buildStandardSmallGraph('H2', 'redox-pcc-bh4-h2');
    if (cr2o3 && mbo2 && pyHcl && h2) {
      const mZh = alkaliSymbolToZh(mSym);
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 2, notes: 'Cr(VI) 被硼氢化物还原为 Cr₂O₃' },
        { graph: mbo2, title: `偏硼酸${mZh}`, coeff: 3, isByproduct: true, notes: '硼氢根氧化产物' },
        { graph: pyHcl, title: '吡啶盐酸盐', coeff: 4, isByproduct: true, notes: 'PCC 伴生吡啶盐酸盐' },
        { graph: h2, title: '氢气', coeff: 6, isByproduct: true, notes: '剧烈氧化析氢' },
      ];
    }
  }
  if (isPccLike && isAlkaliHydride && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-pcc-mh-cr2o3');
    const m2o = buildFullIonPairGraph(`${mSym}+`, 'O^2-', `redox-pcc-${mSym}2o`);
    const pyHcl = buildPyHClGraph('mh');
    const h2 = buildStandardSmallGraph('H2', 'redox-pcc-mh-h2');
    if (cr2o3 && m2o && pyHcl && h2) {
      const mZh = alkaliSymbolToZh(mSym);
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 1, notes: 'Cr(VI) 被碱金属氢化物还原为 Cr₂O₃' },
        { graph: m2o, title: `氧化${mZh}`, coeff: 3, isByproduct: true, notes: '无水氧化副产物' },
        { graph: pyHcl, title: '吡啶盐酸盐', coeff: 2, isByproduct: true, notes: 'PCC 伴生吡啶盐酸盐' },
        { graph: h2, title: '氢气', coeff: 3, isByproduct: true, notes: '氢负离子氧化析氢' },
      ];
    }
  }

  // 无水 CrO3 + DIBAL-H / MBH4 / MH
  if (isChromateOxide && isDibal && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-cro3-dibal-cr2o3');
    const al2o3 = buildStandardSmallGraph('Al2O3', 'redox-cro3-dibal-al2o3');
    const isobutane = buildStandardSmallGraph('i-C4H10', 'redox-cro3-dibal-c4h10');
    const isobutene = buildStandardSmallGraph('i-C4H8', 'redox-cro3-dibal-c4h8');
    if (cr2o3 && al2o3 && isobutane && isobutene) {
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 1, notes: 'Cr(VI) 还原为绿色 Cr₂O₃' },
        { graph: al2o3, title: '氧化铝', coeff: 1, isByproduct: true, notes: 'DIBAL-H 无水氧化产物 Al₂O₃' },
        { graph: isobutane, title: '异丁烷', coeff: 3, isByproduct: true, notes: '异丁基质子化裂解产物' },
        { graph: isobutene, title: '异丁烯', coeff: 1, isByproduct: true, notes: 'β-氢消除伴生异丁烯' },
      ];
    }
  }
  if (isChromateOxide && isBorohydride && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-cro3-bh4-cr2o3');
    const mbo2 = buildFullIonPairGraph(`${mSym}+`, 'BO2-', `redox-cro3-${mSym}bo2`);
    const h2 = buildStandardSmallGraph('H2', 'redox-cro3-bh4-h2');
    if (cr2o3 && mbo2 && h2) {
      const mZh = alkaliSymbolToZh(mSym);
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 2, notes: 'Cr(VI) 被硼氢化物还原为 Cr₂O₃' },
        { graph: mbo2, title: `偏硼酸${mZh}`, coeff: 3, isByproduct: true, notes: '硼氢根氧化产物' },
        { graph: h2, title: '氢气', coeff: 6, isByproduct: true, notes: '剧烈氧化析氢' },
      ];
    }
  }
  if (isChromateOxide && isAlkaliHydride && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-cro3-mh-cr2o3');
    const m2o = buildFullIonPairGraph(`${mSym}+`, 'O^2-', `redox-cro3-${mSym}2o`);
    const h2 = buildStandardSmallGraph('H2', 'redox-cro3-mh-h2');
    if (cr2o3 && m2o && h2) {
      const mZh = alkaliSymbolToZh(mSym);
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 1, notes: 'Cr(VI) 还原为 Cr₂O₃' },
        { graph: m2o, title: `氧化${mZh}`, coeff: 3, isByproduct: true, notes: '无水氧化副产物' },
        { graph: h2, title: '氢气', coeff: 3, isByproduct: true, notes: '剧烈氧化析氢' },
      ];
    }
  }

  // 无水重铬酸盐 K2Cr2O7/Na2Cr2O7 + DIBAL-H / LiAlH4 / MBH4
  if (isDichromateSalt && oxMSym && isDibal && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-cr2o7-dibal-cr2o3');
    const malo2 = buildFullIonPairGraph(`${oxMSym}+`, 'AlO2-', `redox-cr2o7-${oxMSym}alo2`);
    const isobutane = buildStandardSmallGraph('i-C4H10', 'redox-cr2o7-c4h10');
    const isobutene = buildStandardSmallGraph('i-C4H8', 'redox-cr2o7-c4h8');
    if (cr2o3 && malo2 && isobutane && isobutene) {
      const oxZh = alkaliSymbolToZh(oxMSym);
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 1, notes: '重铬酸根 Cr(VI) 还原为绿色 Cr₂O₃' },
        { graph: malo2, title: `偏铝酸${oxZh}`, coeff: 2, isByproduct: true, notes: 'Al(III) 与碱金属形成混合偏铝酸盐' },
        { graph: isobutane, title: '异丁烷', coeff: 3, isByproduct: true, notes: '异丁基断裂释放异丁烷' },
        { graph: isobutene, title: '异丁烯', coeff: 1, isByproduct: true, notes: 'β-氢消除伴生异丁烯' },
      ];
    }
  }
  if (isDichromateSalt && oxMSym && isLiAlH4 && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-cr2o7-lah-cr2o3');
    const lialo2 = buildFullIonPairGraph('Li+', 'AlO2-', 'redox-cr2o7-lialo2');
    const m2o = buildFullIonPairGraph(`${oxMSym}+`, 'O^2-', `redox-cr2o7-${oxMSym}2o`);
    const h2 = buildStandardSmallGraph('H2', 'redox-cr2o7-lah-h2');
    if (cr2o3 && lialo2 && m2o && h2) {
      const oxZh = alkaliSymbolToZh(oxMSym);
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 2, notes: 'Cr(VI) 被 LiAlH₄ 还原为绿色 Cr₂O₃' },
        { graph: lialo2, title: '偏铝酸锂', coeff: 3, isByproduct: true, notes: '铝锂氧化产物' },
        { graph: m2o, title: `氧化${oxZh}`, coeff: 2, isByproduct: true, notes: '无水碱金属氧化物副产物' },
        { graph: h2, title: '氢气', coeff: 6, isByproduct: true, notes: '剧烈氧化析氢' },
      ];
    }
  }
  if (isDichromateSalt && oxMSym && isBorohydride && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-cr2o7-bh4-cr2o3');
    const mbo2 = buildFullIonPairGraph(`${mSym}+`, 'BO2-', `redox-cr2o7-${mSym}bo2`);
    const m2o = buildFullIonPairGraph(`${oxMSym}+`, 'O^2-', `redox-cr2o7-bh4-${oxMSym}2o`);
    const h2 = buildStandardSmallGraph('H2', 'redox-cr2o7-bh4-h2');
    if (cr2o3 && mbo2 && m2o && h2) {
      const mZh = alkaliSymbolToZh(mSym);
      const oxZh = alkaliSymbolToZh(oxMSym);
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 2, notes: 'Cr(VI) 还原为 Cr₂O₃' },
        { graph: mbo2, title: `偏硼酸${mZh}`, coeff: 3, isByproduct: true, notes: '硼氢根氧化产物' },
        { graph: m2o, title: `氧化${oxZh}`, coeff: 2, isByproduct: true, notes: '碱金属氧化物副产物' },
        { graph: h2, title: '氢气', coeff: 6, isByproduct: true, notes: '剧烈氧化析氢' },
      ];
    }
  }

  // 无水 KMnO4/NaMnO4 + NaBH4/LiBH4：4 MMnO4 + 3 M'BH4 -> 4 MnO2↓ + 3 M'BO2 + 2 M2O + 6 H2↑
  if (isPermanganateSalt && oxMSym && isBorohydride && isAproticSolvent) {
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-bh4-mno2');
    const mbo2 = buildFullIonPairGraph(`${mSym}+`, 'BO2-', `redox-bh4-${mSym}bo2`);
    const m2o = buildFullIonPairGraph(`${oxMSym}+`, 'O^2-', `redox-bh4-${oxMSym}2o`);
    const h2 = buildStandardSmallGraph('H2', 'redox-bh4-h2');
    if (mno2 && mbo2 && m2o && h2) {
      const mZh = alkaliSymbolToZh(mSym);
      const oxZh = alkaliSymbolToZh(oxMSym);
      return [
        { graph: mno2, title: '二氧化锰', coeff: 4, notes: '无水介质 Mn(VII) 3e⁻ 还原生成 MnO₂ 沉淀' },
        { graph: mbo2, title: `偏硼酸${mZh}`, coeff: 3, isByproduct: true, notes: '硼氢根氧化产物' },
        { graph: m2o, title: `氧化${oxZh}`, coeff: 2, isByproduct: true, notes: '无水碱金属氧化物副产物' },
        { graph: h2, title: '氢气', coeff: 6, isByproduct: true, notes: '剧烈氧化析氢' },
      ];
    }
  }

  // 过渡金属强氧化剂：无水非质子体系下 KMnO4/NaMnO4 + DIBAL-H
  // 2 M MnO4 + 2 (i-Bu)2AlH -> 2 MnO2↓ + 2 MAlO2 + 3 i-C4H10 + i-C4H8
  if (isPermanganateSalt && oxMSym && isDibal && isAproticSolvent) {
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-dibal-mno2');
    const malo2 = buildFullIonPairGraph(`${oxMSym}+`, 'AlO2-', `redox-dibal-${oxMSym}alo2`);
    const isobutane = buildStandardSmallGraph('i-C4H10', 'redox-dibal-c4h10');
    const isobutene = buildStandardSmallGraph('i-C4H8', 'redox-dibal-c4h8');
    if (mno2 && malo2 && isobutane && isobutene) {
      const oxZh = alkaliSymbolToZh(oxMSym);
      return [
        { graph: mno2, title: '二氧化锰', coeff: 2, notes: '无水非质子介质下 Mn(VII) 于固-液界面还原为 MnO₂ 棕黑色沉淀' },
        { graph: malo2, title: `偏铝酸${oxZh}`, coeff: 2, isByproduct: true, notes: 'DIBAL-H 氧化水解/烷氧铝与钾离子缩合氧化物' },
        { graph: isobutane, title: '异丁烷', coeff: 3, isByproduct: true, notes: 'Al–H 与部分异丁基质子化断裂生成异丁烷' },
        { graph: isobutene, title: '异丁烯', coeff: 1, isByproduct: true, notes: 'β-氢消除伴生异丁烯' },
      ];
    }
  }

  // 无水 KMnO4/NaMnO4 + LiAlH4：4 M MnO4 + 3 LiAlH4 -> 4 MnO2↓ + 3 LiAlO2 + 2 M2O + 6 H2↑
  if (isPermanganateSalt && oxMSym && isLiAlH4 && isAproticSolvent) {
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-lah-mno2');
    const lialo2 = buildFullIonPairGraph('Li+', 'AlO2-', 'redox-lah-lialo2');
    const m2o = buildFullIonPairGraph(`${oxMSym}+`, 'O^2-', `redox-lah-${oxMSym}2o`);
    const h2 = buildStandardSmallGraph('H2', 'redox-lah-h2');
    if (mno2 && lialo2 && m2o && h2) {
      const oxZh = alkaliSymbolToZh(oxMSym);
      return [
        { graph: mno2, title: '二氧化锰', coeff: 4, notes: '无水介质 Mn(VII) 3e⁻ 还原产物' },
        { graph: lialo2, title: '偏铝酸锂', coeff: 3, isByproduct: true, notes: 'Al(III) 氧化生成的混合氧化物盐' },
        { graph: m2o, title: `氧化${oxZh}`, coeff: 2, isByproduct: true, notes: '无水碱金属氧化物副产物' },
        { graph: h2, title: '氢气', coeff: 6, isByproduct: true, notes: '氢负离子氧化剧烈析氢' },
      ];
    }
  }

  // 无水 CrO3 + LiAlH4：4 CrO3 + 3 LiAlH4 -> 2 Cr2O3↓ + 3 LiAlO2 + 6 H2↑
  if (isChromateOxide && isLiAlH4 && isAproticSolvent) {
    const cr2o3 = buildStandardSmallGraph('Cr2O3', 'redox-cro3-cr2o3');
    const lialo2 = buildFullIonPairGraph('Li+', 'AlO2-', 'redox-cro3-lialo2');
    const h2 = buildStandardSmallGraph('H2', 'redox-cro3-h2');
    if (cr2o3 && lialo2 && h2) {
      return [
        { graph: cr2o3, title: '三氧化二铬', coeff: 2, notes: 'Cr(VI) 被 LiAlH₄ 还原为绿色 Cr₂O₃' },
        { graph: lialo2, title: '偏铝酸锂', coeff: 3, isByproduct: true, notes: '铝锂氧化产物' },
        { graph: h2, title: '氢气', coeff: 6, isByproduct: true, notes: '氢负离子氧化剧烈析氢' },
      ];
    }
  }

  // KMnO4/NaMnO4 + Na2SO3/K2SO3：2 M MnO4 + 3 M'2SO3 -> 2 MnO2↓ + 3 M'2SO4 + M2O
  if (isPermanganateSalt && oxMSym && isSulfiteSalt) {
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-so3-mno2');
    const m2so4 = buildFullIonPairGraph(`${mSym}+`, 'SO4^2-', `redox-so3-${mSym}2so4`);
    const ox2o = buildFullIonPairGraph(`${oxMSym}+`, 'O^2-', `redox-so3-${oxMSym}2o`);
    if (mno2 && m2so4 && ox2o) {
      const mZh = alkaliSymbolToZh(mSym);
      const oxZh = alkaliSymbolToZh(oxMSym);
      return [
        { graph: mno2, title: '二氧化锰', coeff: 2, notes: 'Mn(VII) 还原生成棕黑色 MnO₂ 沉淀' },
        { graph: m2so4, title: `硫酸${mZh}`, coeff: 3, isByproduct: true, notes: '亚硫酸盐被氧化至 +6 价硫酸盐' },
        { graph: ox2o, title: `氧化${oxZh}`, coeff: 1, isByproduct: true, notes: '氧与电荷守恒伴生产物' },
      ];
    }
  }

  // 卤素置换：Cl2 + 2 MBr -> Br2 + 2 MCl
  if (oxF === 'Cl2' && (redF === 'BrNa' || redF === 'NaBr' || redF === 'BrK' || redF === 'KBr')) {
    const br2 = buildStandardSmallGraph('Br2', 'redox-br2');
    const mCl = buildFullIonPairGraph(`${mSym}+`, 'Cl-', `redox-${mSym}cl`);
    if (!br2 || !mCl) return null;
    const mZh = alkaliSymbolToZh(mSym);
    return [
      { graph: br2, title: '单质溴', coeff: 1, notes: '氯气氧化溴离子析出液溴' },
      { graph: mCl, title: `氯化${mZh}`, coeff: 2, isByproduct: true, notes: '还原生成的氯化物盐' },
    ];
  }

  // 卤素置换：Cl2/Br2 + 2 MI -> I2 + 2 MCl/MBr
  if ((oxF === 'Cl2' || oxF === 'Br2') && (redF === 'IK' || redF === 'KI' || redF === 'INa' || redF === 'NaI')) {
    const i2 = buildStandardSmallGraph('I2', 'redox-i2');
    const halAn = oxF === 'Cl2' ? 'Cl-' : 'Br-';
    const mHal = buildFullIonPairGraph(`${mSym}+`, halAn, `redox-${mSym}${halAn}`);
    if (!i2 || !mHal) return null;
    const mZh = alkaliSymbolToZh(mSym);
    return [
      { graph: i2, title: '单质碘', coeff: 1, notes: '卤素氧化碘离子析出单质碘' },
      { graph: mHal, title: `${oxF === 'Cl2' ? '氯化' : '溴化'}${mZh}`, coeff: 2, isByproduct: true, notes: '还原生成的卤化盐' },
    ];
  }

  // 硫代硫酸盐滴定：I2/Br2 + 2 M2S2O3 -> M2S4O6 + 2 MI/MBr
  if ((oxF === 'I2' || oxF === 'Br2') && (redF === 'Na2O3S2' || redF === 'K2O3S2')) {
    const m2s4o6 = buildFullIonPairGraph(`${mSym}+`, 'S4O6^2-', `redox-${mSym}2s4o6`);
    const halAn = oxF === 'I2' ? 'I-' : 'Br-';
    const mHal = buildFullIonPairGraph(`${mSym}+`, halAn, `redox-${mSym}${halAn}`);
    if (!m2s4o6 || !mHal) return null;
    const mZh = alkaliSymbolToZh(mSym);
    return [
      { graph: m2s4o6, title: `连四硫酸${mZh}`, coeff: 1, notes: '硫代硫酸盐氧化耦联产物' },
      { graph: mHal, title: `${oxF === 'I2' ? '碘化' : '溴化'}${mZh}`, coeff: 2, isByproduct: true, notes: '卤素还原副产物' },
    ];
  }

  // KMnO4 氧化 KI（中性/弱碱水相：2 KMnO4 + 6 KI + 4 H2O -> 3 I2 + 2 MnO2↓ + 8 KOH）
  if (oxF === 'KMnO4' && (redF === 'IK' || redF === 'KI' || redF === 'INa' || redF === 'NaI')) {
    const i2 = buildStandardSmallGraph('I2', 'redox-kmno4-i2');
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-kmno4-mno2');
    const koh = buildFullIonPairGraph(`${mSym}+`, 'OH-', `redox-kmno4-${mSym}oh`);
    if (!i2 || !mno2 || !koh) return null;
    const mZh = alkaliSymbolToZh(mSym);
    return [
      { graph: i2, title: '单质碘', coeff: 3, notes: '高锰酸钾氧化碘离子生成单质碘' },
      { graph: mno2, title: '二氧化锰', coeff: 2, isByproduct: true, notes: '中性/弱碱介质高锰酸钾还原产物' },
      { graph: koh, title: `氢氧化${mZh}`, coeff: 8, isByproduct: true, notes: '水相中和/碱化副产物' },
    ];
  }
  if (oxF === 'KMnO4' && (redF === 'Na2O3S2' || redF === 'K2O3S2')) {
    const m2so4 = buildFullIonPairGraph(`${mSym}+`, 'SO4^2-', `redox-kmno4-${mSym}2so4`);
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-kmno4-mno2-2');
    if (!m2so4 || !mno2) return null;
    const mZh = alkaliSymbolToZh(mSym);
    return [
      { graph: m2so4, title: `硫酸${mZh}`, coeff: 1, notes: '高锰酸钾强氧化硫代硫酸盐至硫酸盐' },
      { graph: mno2, title: '二氧化锰', coeff: 2, isByproduct: true, notes: '高锰酸钾还原产物' },
    ];
  }

  // 注：金属单质与酸/盐的置换反应（如 Zn+HCl, Fe+CuSO4, Cu+AgNO3, Al+HCl 等）
  // 已由 inorganicRedoxEngine.ts 的通用旁观离子自动配对机制统一处理，无需在此按分子式硬编码。

  // 高锰酸根 / 高锰酸钾氧化过氧化氢：
  // 1) 强酸硫酸介质（H2SO4）：2 KMnO4 + 5 H2O2 + 3 H2SO4 -> 2 MnSO4 + 5 O2↑ + K2SO4 + 8 H2O
  // 2) 中性/弱碱介质：2 MnO4- + 3 H2O2 -> 2 MnO2↓ + 3 O2↑ + 2 OH- + 2 H2O（或 KMnO4 -> 2 KOH）
  if ((isPermanganateSalt || oxF === 'MnO4') && isPeroxide) {
    const o2 = buildStandardSmallGraph('O2', 'redox-h2o2-o2');
    const h2o = buildStandardSmallGraph('H2O', 'redox-h2o2-h2o');
    if (opts?.hasStrongAcid && opts.acidFormula === 'H2O4S' && oxMSym && o2 && h2o) {
      const mnso4 = buildFullIonPairGraph('Mn2+', 'SO4^2-', 'redox-h2o2-mnso4');
      const m2so4 = buildFullIonPairGraph(`${oxMSym}+`, 'SO4^2-', `redox-h2o2-${oxMSym}2so4`);
      if (mnso4 && m2so4) {
        const oxZh = alkaliSymbolToZh(oxMSym);
        return [
          { graph: mnso4, title: '硫酸锰', coeff: 2, notes: '强酸性条件下 MnO₄⁻ 完全还原褪色为 Mn²⁺' },
          { graph: o2, title: '氧气', coeff: 5, isByproduct: true, notes: 'H₂O₂ 被定量氧化析出氧气' },
          { graph: m2so4, title: `硫酸${oxZh}`, coeff: 1, isByproduct: true, notes: '旁观阳离子与硫酸根盐' },
          { graph: h2o, title: '水', coeff: 8, isByproduct: true, notes: '酸性氧化还原生成水' },
        ];
      }
    }
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-h2o2-mno2');
    const baseProd =
      oxF === 'KMnO4'
        ? buildFullIonPairGraph('K+', 'OH-', 'redox-h2o2-koh')
        : buildStandardSmallGraph('OH-', 'redox-h2o2-oh');
    if (mno2 && o2 && h2o && baseProd) {
      return [
        { graph: o2, title: '氧气', coeff: 3, notes: 'H₂O₂ 被高锰酸根氧化剧烈放出氧气' },
        { graph: mno2, title: '二氧化锰', coeff: 2, isByproduct: true, notes: 'Mn(VII) 还原产物（强酸足量时可进一步还原为 Mn²⁺）' },
        { graph: baseProd, title: oxF === 'KMnO4' ? '氢氧化钾' : '氢氧根', coeff: 2, isByproduct: true, notes: '水相电荷守恒平衡产物' },
        { graph: h2o, title: '水', coeff: 2, isByproduct: true, notes: '氧化还原伴生水分子' },
      ];
    }
  }

  return null;
}

/** 11. 通用过氧酸（mCPBA 等 R-C(=O)O-OH）烯烃 Prilezhaev 环氧化产物图重写器（严格原子守恒） */
export function buildAlkeneEpoxidationProducts(
  alkeneGraph: ChemGraph,
  peroxyacidGraph: ChemGraph,
  alkeneTitle: string,
  peroxyacidTitle: string
): PathwayProductSpec[] | null {
  const alk = cloneGraph(alkeneGraph);
  const per = cloneGraph(peroxyacidGraph);
  const aMap = new Map(alk.atoms.map((a) => [a.id, a]));
  const ccBond = alk.bonds.find((b) => {
    if (b.order !== 2 || b.is_aromatic) return false;
    const u = aMap.get(b.from);
    const v = aMap.get(b.to);
    return u?.atomic_num === 6 && v?.atomic_num === 6 && !u.is_aromatic && !v.is_aromatic;
  });
  if (!ccBond) return null;

  // 在过氧酸中找 O-O 过氧键（一端连 C=O，另一端带 H）
  const pAdj = buildAdj(per);
  const pMap = new Map(per.atoms.map((a) => [a.id, a]));
  let innerOId: number | null = null;
  let outerOId: number | null = null;
  for (const b of per.bonds) {
    if (b.order !== 1) continue;
    const o1 = pMap.get(b.from);
    const o2 = pMap.get(b.to);
    if (!o1 || !o2 || o1.atomic_num !== 8 || o2.atomic_num !== 8) continue;
    const isAcylO = (oid: number) =>
      (pAdj.get(oid) ?? []).some(
        (e) =>
          pMap.get(e.to)?.atomic_num === 6 &&
          (pAdj.get(e.to) ?? []).some((ce) => ce.order === 2 && pMap.get(ce.to)?.atomic_num === 8)
      );
    if (isAcylO(o1.id) && !isAcylO(o2.id)) {
      innerOId = o1.id;
      outerOId = o2.id;
      break;
    } else if (isAcylO(o2.id) && !isAcylO(o1.id)) {
      innerOId = o2.id;
      outerOId = o1.id;
      break;
    }
  }
  if (innerOId === null || outerOId === null) return null;

  // 剥离 outerO（及其相连显式 H 如果有）并将 H 归还 innerO -> 精确还原为对应羧酸
  const outerO = pMap.get(outerOId)!;
  const innerO = pMap.get(innerOId)!;
  const hMoved = stripOneH(per, outerOId);
  if (!hMoved && (outerO.implicit_h ?? 0) === 0) return null;
  per.bonds = per.bonds.filter((b) => b.from !== outerOId && b.to !== outerOId);
  per.atoms = per.atoms.filter((a) => a.id !== outerOId);
  innerO.implicit_h = (innerO.implicit_h ?? 0) + 1;
  const acidByproduct = finalizeAndValidateGraph(per, 'epox-acid');
  if (!acidByproduct) return null;

  // 烯烃 C=C 降为单键并桥接氧原子成三元环氧化物
  ccBond.order = 1;
  const uAtom = aMap.get(ccBond.from)!;
  const vAtom = aMap.get(ccBond.to)!;
  const maxId = alk.atoms.reduce((m, a) => Math.max(m, a.id), 0);
  const mx = ((uAtom.pos_2d?.[0] ?? 0) + (vAtom.pos_2d?.[0] ?? 0)) / 2;
  const my = ((uAtom.pos_2d?.[1] ?? 0) + (vAtom.pos_2d?.[1] ?? 0)) / 2 - 36;
  const oxId = maxId + 1;
  alk.atoms.push(makeAtom(oxId, 8, 0, 0, mx, my));
  alk.bonds.push(
    { id: alk.bonds.length + 1, from: uAtom.id, to: oxId, order: 1, stereo: 'None' },
    { id: alk.bonds.length + 2, from: vAtom.id, to: oxId, order: 1, stereo: 'None' }
  );
  const epoxide = finalizeAndValidateGraph(alk, 'epoxide');
  if (!epoxide) return null;

  return [
    {
      graph: epoxide,
      title: '环氧化合物',
      coeff: 1,
      notes: `${alkeneTitle} 经 ${peroxyacidTitle} 协同蝶形过渡态环氧化生成`,
    },
    {
      graph: acidByproduct,
      title: '羧酸副产物',
      coeff: 1,
      isByproduct: true,
      notes: `${peroxyacidTitle} 转移活性氧后还原生成的羧酸`,
    },
  ];
}

/** 12. 通用格氏试剂（R-Mg-X）对醛/酮/醌 1,2-亲核加成产物图重写器（严格 1:1 原子守恒） */
export function buildGrignardAdditionProducts(
  carbGraph: ChemGraph,
  grignardGraph: ChemGraph,
  carbTitle: string,
  grignardTitle: string
): PathwayProductSpec[] | null {
  const carb = cloneGraph(carbGraph);
  const grig = cloneGraph(grignardGraph);
  const cAdj = buildAdj(carb);
  const cMap = new Map(carb.atoms.map((a) => [a.id, a]));

  // 找醛/酮/醌的 C=O（排除羧酸/酯/酰胺/酰卤中的酰基碳，优先醛酮）
  let cId: number | null = null;
  let oId: number | null = null;
  let coBond: BondEdge | null = null;
  for (const b of carb.bonds) {
    if (b.order !== 2 || b.is_aromatic) continue;
    const a1 = cMap.get(b.from);
    const a2 = cMap.get(b.to);
    if (!a1 || !a2) continue;
    const cAtom = a1.atomic_num === 6 && a2.atomic_num === 8 ? a1 : a2.atomic_num === 6 && a1.atomic_num === 8 ? a2 : null;
    const oAtom = cAtom === a1 ? a2 : cAtom === a2 ? a1 : null;
    if (!cAtom || !oAtom) continue;
    const otherHeavy = (cAdj.get(cAtom.id) ?? []).filter((e) => e.to !== oAtom.id && cMap.get(e.to)?.atomic_num !== 1);
    if (otherHeavy.some((e) => [7, 8, 17, 35, 53].includes(cMap.get(e.to)?.atomic_num ?? 0))) continue;
    cId = cAtom.id;
    oId = oAtom.id;
    coBond = b;
    break;
  }
  if (cId === null || oId === null || !coBond) return null;

  // 在格氏试剂中找 C-Mg 键并断开，拆成 R 亲核碳片段 + MgX 片段
  const gMap = new Map(grig.atoms.map((a) => [a.id, a]));
  const cMgBond = grig.bonds.find((b) => {
    const u = gMap.get(b.from);
    const v = gMap.get(b.to);
    return (u?.atomic_num === 6 && v?.atomic_num === 12) || (u?.atomic_num === 12 && v?.atomic_num === 6);
  });
  if (!cMgBond) return null;
  const rCId = gMap.get(cMgBond.from)?.atomic_num === 6 ? cMgBond.from : cMgBond.to;
  const mgId = rCId === cMgBond.from ? cMgBond.to : cMgBond.from;
  grig.bonds = grig.bonds.filter((b) => b !== cMgBond);
  const gComps = splitConnectedComponents(grig);
  const rFrag = gComps.find((c) => c.atoms.some((a) => a.id === rCId));
  const mgFrag = gComps.find((c) => c.atoms.some((a) => a.id === mgId));
  if (!rFrag || !mgFrag || rFrag === mgFrag) return null;

  // C=O -> C-O，R 连到 C，MgX 连到 O（严格 1:1 原子+电荷守恒）
  coBond.order = 1;
  const step1 = mergeAndBond(carb, cId, rFrag, rCId, 1, 'grig-step1');
  if (!step1) return null;
  const oIndex = carb.atoms.findIndex((a) => a.id === oId);
  if (oIndex < 0) return null;
  const newOId = oIndex + 1;
  const adduct = mergeAndBond(step1, newOId, mgFrag, mgId, 1, 'grig-adduct');
  if (!adduct) return null;

  return [
    {
      graph: adduct,
      title: '格氏 1,2-加成醇镁盐中间体',
      coeff: 1,
      notes: `${grignardTitle} 对 ${carbTitle} 羰基碳 1,2-亲核加成生成的醇镁盐（酸水淬灭得相应醇）`,
    },
  ];
}

/** 13. 通用复合氢化物（NaBH4 / LiAlH4）对醛/酮/醌 1,2-氢负离子加成还原产物图重写器（严格 1:1 守恒） */
export function buildComplexHydrideReductionProducts(
  carbGraph: ChemGraph,
  hydrideGraph: ChemGraph,
  carbTitle: string,
  hydrideTitle: string
): PathwayProductSpec[] | null {
  const carb = cloneGraph(carbGraph);
  const hyd = cloneGraph(hydrideGraph);
  const cAdj = buildAdj(carb);
  const cMap = new Map(carb.atoms.map((a) => [a.id, a]));

  // 定位醛/酮/醌 C=O
  let cAtom: AtomNode | null = null;
  let oAtom: AtomNode | null = null;
  let coBond: BondEdge | null = null;
  for (const b of carb.bonds) {
    if (b.order !== 2 || b.is_aromatic) continue;
    const a1 = cMap.get(b.from);
    const a2 = cMap.get(b.to);
    if (!a1 || !a2) continue;
    const ca = a1.atomic_num === 6 && a2.atomic_num === 8 ? a1 : a2.atomic_num === 6 && a1.atomic_num === 8 ? a2 : null;
    const oa = ca === a1 ? a2 : ca === a2 ? a1 : null;
    if (!ca || !oa) continue;
    const otherHeavy = (cAdj.get(ca.id) ?? []).filter((e) => e.to !== oa.id && cMap.get(e.to)?.atomic_num !== 1);
    if (otherHeavy.some((e) => [7, 8, 17, 35, 53].includes(cMap.get(e.to)?.atomic_num ?? 0))) continue;
    cAtom = ca;
    oAtom = oa;
    coBond = b;
    break;
  }
  if (!cAtom || !oAtom || !coBond) return null;

  // 在 NaBH4 / LiAlH4 或中性 Al-H / B-H（如 DIBAL-H / BH3）中拆出氢负离子载体
  const { cations, anions, neutrals } = splitSaltSpectatorCations(hyd);
  const hydFragment =
    anions.find((an) => an.atoms.some((a) => (a.atomic_num === 5 || a.atomic_num === 13) && a.formal_charge === -1)) ??
    neutrals.find((nu) => nu.atoms.some((a) => (a.atomic_num === 5 || a.atomic_num === 13) && a.formal_charge === 0));
  if (!hydFragment) return null;
  const centerAtom = hydFragment.atoms.find((a) => a.atomic_num === 5 || a.atomic_num === 13)!;
  if (!stripOneH(hydFragment, centerAtom.id)) return null;

  // H- 转移至羰基碳（C=O -> CH-O），O 与 B/Al 成键形成 [R2CH-O-EH3]- 或中性 R2CH-O-AlR2，配抗衡阳离子 M+
  coBond.order = 1;
  cAtom.implicit_h = (cAtom.implicit_h ?? 0) + 1;
  const mergedAnion = mergeAndBond(carb, oAtom.id, hydFragment, centerAtom.id, 1, 'hyd-red-an');
  if (!mergedAnion) return null;
  const finalGraph = cations.length > 0
    ? combineFragmentsAsSalt([cations[0], mergedAnion], 'hyd-red-salt')
    : mergedAnion;
  if (!finalGraph) return null;

  const metalLabel = centerAtom.atomic_num === 13 ? '烷氧铝氢盐' : '烷氧硼氢盐';
  return [
    {
      graph: finalGraph,
      title: `氢负离子 1,2-还原${metalLabel}中间体`,
      coeff: 1,
      notes: `${hydrideTitle} 向 ${carbTitle} 羰基碳转移 H⁻ 生成的守恒${metalLabel}（水相淬灭即得对应醇）`,
    },
  ];
}

/**
 * 芳环亲电磺化（SEAr）：活化芳环（甲苯、二甲苯、苯甲醚、苯酚等，或加热下的苯）+ 浓硫酸 H2SO4
 * 在真实分子图上按给电子基（EDG）邻/对位定位规则选取优先带 H 芳碳（对位优先、次选邻位），
 * 真实断 C-H 键并接入 -S(=O)(=O)OH，同时脱去 H2O（严格原子守恒）。
 */
export function buildAromaticSulfonationProducts(
  areneGraph: ChemGraph,
  areneTitle: string,
  acidGraph: ChemGraph
): PathwayProductSpec[] | null {
  const arene = cloneGraph(areneGraph);
  const acid = cloneGraph(acidGraph);
  const amap = new Map(arene.atoms.map((a) => [a.id, a]));
  const adj = buildAdj(arene);

  // 1) 定位 6 元全碳芳香环（带交替重键）
  const cIds = arene.atoms.filter((a) => a.atomic_num === 6).map((a) => a.id);
  let ring6: number[] | null = null;
  outer: for (const start of cIds) {
    const dfs = (curr: number, path: number[]) => {
      if (ring6) return;
      for (const e of adj.get(curr) ?? []) {
        if (e.to === start && path.length === 6) {
          // 确认环内有 3 条双键（经典苯环 Kekule 结构）
          let dbl = 0;
          for (let i = 0; i < 6; i++) {
            const u = path[i];
            const v = path[(i + 1) % 6];
            const be = (adj.get(u) ?? []).find((x) => x.to === v);
            if (be && be.order === 2) dbl++;
          }
          if (dbl === 3) {
            ring6 = [...path];
            return;
          }
        }
        if (path.length < 6 && !path.includes(e.to) && amap.get(e.to)?.atomic_num === 6) {
          dfs(e.to, [...path, e.to]);
        }
      }
    };
    dfs(start, [start]);
    if (ring6) break outer;
  }
  if (!ring6) return null;

  const ringSet = new Set(ring6);
  // 2) 判断环上取代基的给电子/吸电子性质
  const edgIndices: number[] = [];
  const ewgIndices: number[] = [];
  for (let i = 0; i < 6; i++) {
    const cid = ring6[i];
    const exts = (adj.get(cid) ?? []).filter((e) => !ringSet.has(e.to) && amap.get(e.to)?.atomic_num !== 1);
    for (const ext of exts) {
      const nb = amap.get(ext.to);
      if (!nb) continue;
      const nbEdges = adj.get(nb.id) ?? [];
      const hasDblHetero = nbEdges.some((e) => e.to !== cid && e.order >= 2 && (amap.get(e.to)?.atomic_num === 8 || amap.get(e.to)?.atomic_num === 7));
      if (nb.atomic_num === 6 && !hasDblHetero && !nbEdges.some((e) => e.order === 3)) {
        // 烷基给电子基（如 -CH3, -C2H5）
        edgIndices.push(i);
      } else if ((nb.atomic_num === 8 || nb.atomic_num === 7) && !hasDblHetero && nb.formal_charge <= 0) {
        // -OH / -OR / -NH2 / -NR2 强给电子基
        edgIndices.push(i);
      } else if (hasDblHetero || nb.atomic_num === 16 || (nb.atomic_num === 7 && nb.formal_charge > 0)) {
        ewgIndices.push(i);
      }
    }
  }

  // 若含强吸电子基且无给电子基（如硝基苯），不走温和 SEAr 磺化
  if (ewgIndices.length > 0 && edgIndices.length === 0) return null;

  // 3) 给每个带可用 H 的芳碳打分：对位（距离 3）> 邻位（距离 1）> 间位（距离 2）
  const candidates: Array<{ idx: number; atomId: number; score: number; posLabel: string }> = [];
  for (let i = 0; i < 6; i++) {
    const cid = ring6[i];
    const atom = amap.get(cid)!;
    const hasH = (atom.implicit_h ?? 0) > 0 || (adj.get(cid) ?? []).some((e) => amap.get(e.to)?.atomic_num === 1);
    if (!hasH) continue;
    let score = 0;
    let posLabel = '芳环';
    for (const edg of edgIndices) {
      const dist = Math.min((i - edg + 6) % 6, (edg - i + 6) % 6);
      if (dist === 3) {
        score += 30;
        posLabel = '对位';
      } else if (dist === 1) {
        score += 20;
        if (posLabel === '芳环') posLabel = '邻位';
      } else if (dist === 2) {
        score -= 10;
      }
    }
    candidates.push({ idx: i, atomId: cid, score, posLabel });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const target = candidates[0];

  // 4) 从 H2SO4 中找到 S(=O)(=O)(OH)OH，剥离一个 -OH（留下 -SO3H）并与被剥离的芳环 H 组成 H2O
  const acidMap = new Map(acid.atoms.map((a) => [a.id, a]));
  const acidAdj = buildAdj(acid);
  const sAtom = acid.atoms.find((a) => a.atomic_num === 16);
  if (!sAtom) return null;
  const sOhEdge = (acidAdj.get(sAtom.id) ?? []).find((e) => {
    const o = acidMap.get(e.to);
    if (!o || o.atomic_num !== 8 || e.order !== 1) return false;
    return (o.implicit_h ?? 0) > 0 || (acidAdj.get(o.id) ?? []).some((oe) => acidMap.get(oe.to)?.atomic_num === 1);
  });
  if (!sOhEdge) return null;

  // 剥离芳碳上的 1 个 H
  if (!stripOneH(arene, target.atomId)) return null;

  // 从硫酸图中切除该 -OH（及连在其上的显式 H），保留 -SO3H 片段
  const ohOId = sOhEdge.to;
  const removeIds = new Set<number>([ohOId]);
  for (const oe of acidAdj.get(ohOId) ?? []) {
    if (acidMap.get(oe.to)?.atomic_num === 1) removeIds.add(oe.to);
  }
  const so3hGraph: ChemGraph = {
    ...acid,
    atoms: acid.atoms.filter((a) => !removeIds.has(a.id)),
    bonds: acid.bonds.filter((b) => !removeIds.has(b.from) && !removeIds.has(b.to)),
  };

  // 将芳碳与 -SO3H 的 S 原子成单键
  const sulfonicGraph = mergeAndBond(arene, target.atomId, so3hGraph, sAtom.id, 1, 'sear-sulfonation');
  if (!sulfonicGraph) return null;

  // 构造副产物 H2O
  const waterGraph = buildStandardSmallGraph('H2O', 'sear-h2o');
  if (!waterGraph) return null;

  const isToluene = computeSummary(areneGraph).formula === 'C7H8';
  const mainTitle = isToluene
    ? (target.posLabel === '对位' ? '对甲苯磺酸' : '邻甲苯磺酸')
    : `${areneTitle}${target.posLabel}磺化产物`;

  return [
    {
      graph: sulfonicGraph,
      title: mainTitle,
      coeff: 1,
      notes: `SEAr 亲电芳香磺化主产物（${target.posLabel}优先；浓硫酸中过量 H₂SO₄ 质子化副产物 H₂O 生成 H₃O⁺ + HSO₄⁻ 推动可逆平衡右移）`,
    },
    {
      graph: waterGraph,
      title: '水',
      coeff: 1,
      isByproduct: true,
      notes: '磺化缩合脱出的副产物水（在浓硫酸介质中被质子化为 H₃O⁺）',
    },
  ];
}

/**
 * 芳环亲电卤代（SEAr）：芳环 + X2（Br2 / Cl2）在路易斯酸催化或强活化芳环条件下
 * 按给电子基（EDG）邻/对位定位规则选取优先带 H 芳碳，真实断 C–H 键并接入 –Br/–Cl，同时脱去 HBr/HCl（严格原子守恒）。
 */
export function buildAromaticHalogenationProducts(
  areneGraph: ChemGraph,
  areneTitle: string,
  halogenGraph: ChemGraph,
  catalystTitle?: string
): PathwayProductSpec[] | null {
  const halAtoms = halogenGraph.atoms.filter((a) => a.atomic_num === 17 || a.atomic_num === 35);
  if (halAtoms.length !== 2 || halogenGraph.atoms.length !== 2) return null;
  const halZ = halAtoms[0].atomic_num;
  if (halAtoms[1].atomic_num !== halZ) return null;
  const halSym = halZ === 17 ? 'Cl' : 'Br';
  const halZh = halZ === 17 ? '氯' : '溴';

  const arene = cloneGraph(areneGraph);
  const amap = new Map(arene.atoms.map((a) => [a.id, a]));
  const adj = buildAdj(arene);

  const cIds = arene.atoms.filter((a) => a.atomic_num === 6).map((a) => a.id);
  let ring6: number[] | null = null;
  outer: for (const start of cIds) {
    const dfs = (curr: number, path: number[]) => {
      if (ring6) return;
      for (const e of adj.get(curr) ?? []) {
        if (e.to === start && path.length === 6) {
          let dbl = 0;
          for (let i = 0; i < 6; i++) {
            const u = path[i];
            const v = path[(i + 1) % 6];
            const be = (adj.get(u) ?? []).find((x) => x.to === v);
            if (be && be.order === 2) dbl++;
          }
          if (dbl === 3) {
            ring6 = [...path];
            return;
          }
        }
        if (path.length < 6 && !path.includes(e.to) && amap.get(e.to)?.atomic_num === 6) {
          dfs(e.to, [...path, e.to]);
        }
      }
    };
    dfs(start, [start]);
    if (ring6) break outer;
  }
  if (!ring6) return null;

  const ringSet = new Set(ring6);
  const edgIndices: number[] = [];
  const ewgIndices: number[] = [];
  for (let i = 0; i < 6; i++) {
    const cid = ring6[i];
    const exts = (adj.get(cid) ?? []).filter((e) => !ringSet.has(e.to) && amap.get(e.to)?.atomic_num !== 1);
    for (const ext of exts) {
      const nb = amap.get(ext.to);
      if (!nb) continue;
      const nbEdges = adj.get(nb.id) ?? [];
      const hasDblHetero = nbEdges.some(
        (e) => e.to !== cid && e.order >= 2 && (amap.get(e.to)?.atomic_num === 8 || amap.get(e.to)?.atomic_num === 7)
      );
      if (nb.atomic_num === 6 && !hasDblHetero && !nbEdges.some((e) => e.order === 3)) {
        edgIndices.push(i);
      } else if ((nb.atomic_num === 8 || nb.atomic_num === 7) && !hasDblHetero && nb.formal_charge <= 0) {
        edgIndices.push(i);
      } else if (hasDblHetero || nb.atomic_num === 16 || (nb.atomic_num === 7 && nb.formal_charge > 0)) {
        ewgIndices.push(i);
      }
    }
  }

  const candidates: Array<{ idx: number; atomId: number; score: number; posLabel: string }> = [];
  for (let i = 0; i < 6; i++) {
    const cid = ring6[i];
    const atom = amap.get(cid)!;
    const hasH = (atom.implicit_h ?? 0) > 0 || (adj.get(cid) ?? []).some((e) => amap.get(e.to)?.atomic_num === 1);
    if (!hasH) continue;
    let score = 0;
    let posLabel = '芳环';
    for (const edg of edgIndices) {
      const dist = Math.min((i - edg + 6) % 6, (edg - i + 6) % 6);
      if (dist === 3) {
        score += 30;
        posLabel = '对位';
      } else if (dist === 1) {
        score += 20;
        if (posLabel === '芳环') posLabel = '邻位';
      } else if (dist === 2) {
        score -= 10;
      }
    }
    for (const ewg of ewgIndices) {
      const dist = Math.min((i - ewg + 6) % 6, (ewg - i + 6) % 6);
      if (dist === 2) {
        score += 15;
        if (posLabel === '芳环') posLabel = '间位';
      } else {
        score -= 10;
      }
    }
    candidates.push({ idx: i, atomId: cid, score, posLabel });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const target = candidates[0];

  if (!stripOneH(arene, target.atomId)) return null;

  const halFrag: ChemGraph = {
    ...arene,
    id: `sear-hal-${halSym.toLowerCase()}`,
    atoms: [
      {
        id: 1,
        atomic_num: halZ,
        formal_charge: 0,
        lone_pairs: 3,
        radical_electrons: 0,
        implicit_h: 0,
        pos_2d: [0, 0],
        pos_3d: null,
      },
    ],
    bonds: [],
  };
  const haloArene = mergeAndBond(arene, target.atomId, halFrag, 1, 1, `sear-hal-${halSym.toLowerCase()}`);
  if (!haloArene) return null;

  const hxKey = halZ === 17 ? 'HCl' : 'HBr';
  const hxGraph = buildStandardSmallGraph(hxKey, `sear-${hxKey.toLowerCase()}`);
  if (!hxGraph) return null;

  const isPlainBenzene = computeSummary(areneGraph).formula === 'C6H6';
  const mainTitle = isPlainBenzene
    ? `${halZh}苯`
    : `${areneTitle}${target.posLabel}${halZh}代产物`;
  const catNote = catalystTitle
    ? `（${catalystTitle} 路易斯酸极化 ${halSym}₂ 形成亲电配合物 ${halSym}δ⁺–${halSym}δ⁻–${catalystTitle}）`
    : '（强给电子基活化芳环）';

  return [
    {
      graph: haloArene,
      title: mainTitle,
      coeff: 1,
      notes: `SEAr 亲电芳香${halZh}代主产物${catNote}`,
    },
    {
      graph: hxGraph,
      title: halZ === 17 ? '氯化氢 (HCl)' : '溴化氢 (HBr)',
      coeff: 1,
      isByproduct: true,
      notes: `SEAr 芳环脱质子与卤负离子结合生成的副产物 ${hxKey}`,
    },
  ];
}

/** 13. 可极化卤素 + 叠氮盐（如 Br2 + NaN3 -> BrN3 + NaBr↓，Hassner 原位试剂制备） */
export function buildHalogenAzideProducts(
  halogenGraph: ChemGraph,
  azideGraph: ChemGraph,
  halogenTitle: string,
  azideTitle: string
): PathwayProductSpec[] | null {
  const halWork = cloneGraph(halogenGraph);
  const halAtoms = halWork.atoms.filter((a) => [17, 35, 53].includes(a.atomic_num));
  if (halAtoms.length !== 2 || halWork.atoms.length !== 2) return null;

  // Attach heavier/less-electronegative halogen onto terminal azide N; lighter halogen becomes halide salt leaving group
  const sorted = [...halAtoms].sort((a, b) => b.atomic_num - a.atomic_num);
  const transferHal = sorted[0];
  const leavingHal = sorted[1];

  const { cations, anions, neutrals } = splitSaltSpectatorCations(cloneGraph(azideGraph));
  const azFrag = cloneGraph(anions[0] ?? neutrals[0]);
  if (!azFrag) return null;
  const azAdj = buildAdj(azFrag);
  const azNAtoms = azFrag.atoms.filter((a) => a.atomic_num === 7);
  if (azNAtoms.length !== 3) return null;

  // Prefer negatively charged terminal N (degree 1 among heavy atoms)
  const termNs = azNAtoms.filter((n) => (azAdj.get(n.id) ?? []).filter((e) => e.order >= 1).length === 1);
  const attackN = termNs.find((n) => n.formal_charge < 0) ?? termNs[0];
  const centralN = azNAtoms.find((n) => n.id !== attackN?.id && (azAdj.get(n.id) ?? []).length === 2);
  const distalN = azNAtoms.find((n) => n.id !== attackN?.id && n.id !== centralN?.id);
  if (!attackN || !centralN || !distalN) return null;

  // Normalize azide resonance into canonical X-N=[N+]=[N-] and synchronize lone_pairs
  attackN.formal_charge = 0;
  attackN.lone_pairs = 1;
  attackN.implicit_h = 0;
  centralN.formal_charge = 1;
  centralN.lone_pairs = 0;
  centralN.implicit_h = 0;
  distalN.formal_charge = -1;
  distalN.lone_pairs = 2;
  distalN.implicit_h = 0;
  azFrag.bonds = azFrag.bonds.map((b) =>
    (b.from === attackN.id || b.to === attackN.id || b.from === distalN.id || b.to === distalN.id)
      ? { ...b, order: 2 }
      : b
  );

  const transferFrag: ChemGraph = {
    ...halWork,
    atoms: [{ ...transferHal, formal_charge: 0, lone_pairs: 3, implicit_h: 0 }],
    bonds: [],
  };
  const xn3Graph = mergeAndBond(azFrag, attackN.id, transferFrag, transferHal.id, 1, 'hassner-xn3');
  if (!xn3Graph) return null;

  const leavingFrag: ChemGraph = {
    ...halWork,
    atoms: [{ ...leavingHal, formal_charge: -1, lone_pairs: 4, implicit_h: 0 }],
    bonds: [],
  };
  const saltGraph = cations.length > 0
    ? combineFragmentsAsSalt([cations[0], leavingFrag], 'hassner-mx')
    : finalizeAndValidateGraph(leavingFrag, 'hassner-x');
  if (!saltGraph) return null;

  const halName = transferHal.atomic_num === 17 ? '氯化叠氮' : transferHal.atomic_num === 53 ? '碘化叠氮' : '溴化叠氮';
  const catZ = cations[0]?.atoms[0]?.atomic_num ?? 0;
  const catZh = catZ === 19 ? '钾' : catZ === 3 ? '锂' : '钠';
  const leaveHalZh = leavingHal.atomic_num === 17 ? '氯化' : leavingHal.atomic_num === 53 ? '碘化' : '溴化';
  const saltTitle = cations.length > 0 ? `${leaveHalZh}${catZh}` : '卤化氢/卤离子';

  return [
    {
      graph: xn3Graph,
      title: halName,
      coeff: 1,
      spinLabel: '极易爆 · 仅限原位',
      notes: `${halogenTitle} 与 ${azideTitle} 原位亲核卤代生成的高张力${halName}（严禁分离浓缩）`,
    },
    {
      graph: saltGraph,
      title: saltTitle,
      coeff: 1,
      isByproduct: true,
      notes: `伴生难溶于乙腈等有机介质的 ${saltTitle} 沉淀推动平衡右移`,
    },
  ];
}

/** 14. β-二羧酸（丙二酸类）与 β-酮酸热脱羧（经六元环协同过渡态释放 CO2↑） */
export function buildThermalDecarboxylationProducts(
  acidGraph: ChemGraph,
  acidTitle: string
): { kind: 'malonic' | 'beta_keto'; products: PathwayProductSpec[] } | null {
  const work = cloneGraph(acidGraph);
  const amap = new Map(work.atoms.map((a) => [a.id, a]));
  const adj = buildAdj(work);

  const findCoohInfo = (cId: number): { cId: number; dblOId: number; ohOId: number } | null => {
    const c = amap.get(cId);
    if (!c || c.atomic_num !== 6) return null;
    const nbs = adj.get(cId) ?? [];
    const dblO = nbs.find((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
    if (!dblO) return null;
    const ohO = nbs.find((e) => {
      if (e.order !== 1 || e.to === dblO.to) return false;
      const o = amap.get(e.to);
      if (!o || o.atomic_num !== 8 || (o.formal_charge ?? 0) !== 0) return false;
      const oNbs = adj.get(o.id) ?? [];
      const heavyONbs = oNbs.filter((oe) => amap.get(oe.to)?.atomic_num !== 1);
      if (heavyONbs.length !== 1) return false;
      return (o.implicit_h ?? 0) > 0 || oNbs.some((oe) => amap.get(oe.to)?.atomic_num === 1);
    });
    if (!ohO) return null;
    return { cId, dblOId: dblO.to, ohOId: ohO.to };
  };

  const isCarbonylC = (cId: number): boolean => {
    const c = amap.get(cId);
    if (!c || c.atomic_num !== 6) return false;
    return (adj.get(cId) ?? []).some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
  };

  let targetAlphaId: number | null = null;
  let leaveCooh: { cId: number; dblOId: number; ohOId: number } | null = null;
  let kind: 'malonic' | 'beta_keto' = 'malonic';

  for (const a of work.atoms) {
    if (a.atomic_num !== 6 || (a.formal_charge ?? 0) !== 0) continue;
    const nbs = adj.get(a.id) ?? [];
    // α-碳必须为 sp3 饱和碳（所有键均为单键）
    if (nbs.some((e) => e.order !== 1)) continue;
    const coohs: Array<{ cId: number; dblOId: number; ohOId: number }> = [];
    let otherCarbonylCount = 0;
    for (const e of nbs) {
      const info = findCoohInfo(e.to);
      if (info) coohs.push(info);
      else if (isCarbonylC(e.to)) otherCarbonylCount++;
    }
    if (coohs.length >= 2) {
      targetAlphaId = a.id;
      leaveCooh = coohs[coohs.length - 1];
      kind = 'malonic';
      break;
    }
    if (coohs.length >= 1 && otherCarbonylCount >= 1) {
      targetAlphaId = a.id;
      leaveCooh = coohs[0];
      kind = 'beta_keto';
      break;
    }
  }

  if (targetAlphaId === null || !leaveCooh) return null;

  const removeIds = new Set<number>([leaveCooh.cId, leaveCooh.dblOId, leaveCooh.ohOId]);
  // 同时移除该羟基氧上的显式氢（质子已转移至 α-碳）
  for (const e of adj.get(leaveCooh.ohOId) ?? []) {
    if (amap.get(e.to)?.atomic_num === 1) removeIds.add(e.to);
  }

  const alphaAtom = amap.get(targetAlphaId)!;
  alphaAtom.implicit_h = (alphaAtom.implicit_h ?? 0) + 1;
  work.atoms = work.atoms.filter((a) => !removeIds.has(a.id));
  work.bonds = work.bonds.filter((b) => !removeIds.has(b.from) && !removeIds.has(b.to));

  const mainGraph = finalizeAndValidateGraph(work, 'decarb-main');
  const co2Graph = buildStandardSmallGraph('CO2', 'decarb-co2');
  if (!mainGraph || !co2Graph) return null;

  const mainSummary = computeSummary(mainGraph);
  const mainTitle =
    mainSummary.formula === 'C2H4O2'
      ? '乙酸'
      : mainSummary.formula === 'C3H6O'
        ? '丙酮'
        : `${acidTitle}脱羧产物`;

  return {
    kind,
    products: [
      {
        graph: mainGraph,
        title: mainTitle,
        coeff: 1,
        notes: `${acidTitle} 经六元环协同过渡态热脱羧生成的主产物`,
      },
      {
        graph: co2Graph,
        title: '二氧化碳',
        coeff: 1,
        isByproduct: true,
        notes: '热脱羧定量逸出的 CO₂(g)（熵增驱动反应不可逆右移）',
      },
    ],
  };
}
