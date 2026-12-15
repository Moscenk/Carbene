/**
 * Carbene Layer 0 确定性产物图重写引擎（Product Graph Rewriter）
 *
 * 为全部 12 类高确定度基元反应直接生成原子守恒、电荷守恒、价态合法的产物与副产物分子图
 * （零外部依赖，同步纯图重写，可直接落地为画布产物/副产物卡片并通过有理数配平器校验）。
 */

import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import type { AtomNode, BondEdge, ChemGraph } from './types';
import type { PathwayProductSpec } from './propertyReactivityEngine';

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
  for (const a of analyzed.atoms) {
    if ((a.implicit_h ?? 0) < 0) return null;
    const totalVal = (boSum.get(a.id) ?? 0) + (a.implicit_h ?? 0);
    if (a.atomic_num === 6 && totalVal > 4.6) return null; // 禁止五价碳
    if (a.atomic_num === 7 && totalVal > 4.6) return null;
    if (a.atomic_num === 8 && totalVal > 3.6) return null;
    if ([9, 17, 35, 53].includes(a.atomic_num) && totalVal > 1.5 && a.formal_charge === 0) return null;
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

/** 识别离子盐图中的旁观阳离子与阴离子片段 */
function splitSaltSpectatorCations(g: ChemGraph): {
  cations: ChemGraph[];
  anions: ChemGraph[];
} {
  const comps = splitConnectedComponents(g);
  const cations: ChemGraph[] = [];
  const anions: ChemGraph[] = [];
  for (const c of comps) {
    const q = c.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
    if (q > 0 && c.atoms.length === 1 && METAL_CATION_Z.has(c.atoms[0].atomic_num)) {
      cations.push(c);
    } else if (q < 0) {
      anions.push(c);
    }
  }
  return { cations, anions };
}

/** 1b. 完整离子复分解沉淀产物构造器（沉淀物 + 旁观可溶盐副产物，保证整式精确配平） */
export function buildIonicPrecipitationProducts(
  g1: ChemGraph,
  g2: ChemGraph,
  catLabel: string,
  anLabel: string,
  pptTitle: string
): PathwayProductSpec[] | null {
  const pptGraph = buildFullIonPairGraph(catLabel, anLabel, `${catLabel}-${anLabel}`);
  if (!pptGraph) return null;

  // 提取两反应物的旁观离子以构造可溶副产物盐（如 AgNO3 + NaCl -> AgCl↓ + NaNO3）
  const s1 = splitSaltSpectatorCations(g1);
  const s2 = splitSaltSpectatorCations(g2);
  const spectatorCation = s2.cations[0] ?? null; // 来自提供阴离子的反应物
  const spectatorAnion = s1.anions[0] ?? null;   // 来自提供阳离子的反应物

  const products: PathwayProductSpec[] = [
    {
      graph: pptGraph,
      title: pptTitle,
      coeff: 1,
      notes: '难溶离子化合物沉淀',
    },
  ];

  if (spectatorCation && spectatorAnion) {
    const cCharge = spectatorCation.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
    const aCharge = spectatorAnion.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
    if (cCharge > 0 && aCharge < 0) {
      const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
      const d = gcd(cCharge, -aCharge);
      const nCat = -aCharge / d;
      const nAn = cCharge / d;
      const frags: ChemGraph[] = [];
      for (let i = 0; i < nCat; i++) frags.push(cloneGraph(spectatorCation));
      for (let i = 0; i < nAn; i++) frags.push(cloneGraph(spectatorAnion));
      const specSalt = combineFragmentsAsSalt(frags, `spec-${catLabel}-${anLabel}`);
      if (specSalt) {
        const sum = computeSummary(specSalt);
        products.push({
          graph: specSalt,
          title: `可溶盐副产物（${sum.formula}）`,
          coeff: 1,
          isByproduct: true,
          notes: '复分解反应生成的旁观可溶盐',
        });
      }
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
        acid.atoms.push({ ...cat, id: maxId + 1 + i, pos_2d: [maxX + 65 + i * 35, 15] });
      });
      movedSalt = true;
    }
  }

  const acidFinal = finalizeAndValidateGraph(acid, 'pt-acid');
  const baseFinal = finalizeAndValidateGraph(base, 'pt-base');
  if (!acidFinal || !baseFinal) return null;

  const qBefore =
    acidGraph.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0) +
    baseGraph.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
  const qAfter =
    acidFinal.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0) +
    baseFinal.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
  if (qBefore !== qAfter) return null;

  const acidSum = computeSummary(acidFinal);
  const baseSum = computeSummary(baseFinal);

  // 碳酸（CH2O3）在常温下自发分解为 H2O + CO2↑
  if (baseSum.formula === 'CH2O3' && baseFinal.atoms.every((a) => (a.formal_charge ?? 0) === 0)) {
    const h2o = buildStandardSmallGraph('H2O', 'pt-h2o');
    const co2 = buildStandardSmallGraph('CO2', 'pt-co2');
    if (h2o && co2) {
      return [
        {
          graph: acidFinal,
          title: movedSalt ? `${acidTitle} 盐（${acidSum.formula}）` : `${acidTitle} 共轭碱（${acidSum.formula}）`,
          coeff: 1,
          notes: '质子转移后生成的共轭碱盐',
        },
        { graph: h2o, title: '水（H₂O）', coeff: 1, isByproduct: true, notes: '碳酸分解副产物' },
        { graph: co2, title: '二氧化碳（CO₂↑）', coeff: 1, isByproduct: true, notes: '碳酸自发分解逸出 CO₂ 气体' },
      ];
    }
  }

  const baseIsWater = baseSum.formula === 'H2O';
  return [
    {
      graph: acidFinal,
      title: movedSalt ? `${acidTitle} 盐（${acidSum.formula}）` : `${acidTitle} 共轭碱（${acidSum.formula}）`,
      coeff: 1,
      isByproduct: false,
      notes: movedSalt ? '质子转移后酸阴离子与金属阳离子成盐' : '质子转移后酸的共轭碱',
    },
    {
      graph: baseFinal,
      title: baseIsWater ? '水（H₂O）' : `${baseTitle} 质子化产物（${baseSum.formula}）`,
      coeff: 1,
      isByproduct: baseIsWater,
      notes: baseIsWater ? '酸碱中和生成的水' : '质子转移后碱的共轭酸',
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

  // 断开 C(=O)-X 键，拆成酰基片段 + 离去基团片段
  elec.bonds = elec.bonds.filter(
    (b) => !((b.from === acylCId && b.to === lgAtomId) || (b.from === lgAtomId && b.to === acylCId))
  );
  const comps = splitConnectedComponents(elec);
  const acylFrag = comps.find((c) => c.atoms.some((a) => a.id === acylCId));
  const lgFrag = comps.find((c) => c.atoms.some((a) => a.id === lgAtomId));
  if (!acylFrag || !lgFrag) return null;

  // 在亲核体上定位亲核进攻原子（优先带负电 O-/S-，其次中性 N-H > S-H > O-H）
  const { cations: nuCations, anions: nuMainComps } = splitSaltSpectatorCations(cloneGraph(nuGraph));
  const nuWork = nuMainComps[0];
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

  const mainSum = computeSummary(mainProduct);
  const bpSum = computeSummary(byproductGraph);
  const kindLabel = nuAtom.atomic_num === 7 ? '酰胺' : nuAtom.atomic_num === 16 ? '硫酯' : '酯';
  return [
    {
      graph: mainProduct,
      title: `酰基取代${kindLabel}产物（${mainSum.formula}）`,
      coeff: 1,
      notes: `${nuTitle} 进攻 ${elecTitle} 酰基碳生成的${kindLabel}`,
    },
    {
      graph: byproductGraph,
      title: `离去基团副产物（${bpSum.formula}）`,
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

  const { cations: nuCations, anions: nuMainComps } = splitSaltSpectatorCations(cloneGraph(nuGraph));
  const nuWork = nuMainComps[0];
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

  const mainSum = computeSummary(mainProduct);
  const bpSum = computeSummary(bpGraph);
  return [
    {
      graph: mainProduct,
      title: `SN2 取代产物（${mainSum.formula}）`,
      coeff: 1,
      notes: `${nuTitle} 背面进攻 ${subTitle} 生成的构型翻转取代产物`,
    },
    {
      graph: bpGraph,
      title: `离去卤化物副产物（${bpSum.formula}）`,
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
  const pSum = computeSummary(finalProd);
  return [
    {
      graph: finalProd,
      title: `烯烃加成产物（${pSum.formula}）`,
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
  const pSum = computeSummary(prod);
  return [
    {
      graph: prod,
      title: `还原醇产物（${pSum.formula}）`,
      coeff: 1,
      notes: `${carbTitle} 经氢负离子还原及质子化后处理得到的醇`,
    },
  ];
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

  const { anions: nuMainComps } = splitSaltSpectatorCations(cloneGraph(nuGraph));
  const nuWork = nuMainComps[0];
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
    const pSum = computeSummary(prod);
    return [
      {
        graph: prod,
        title: `氰醇加成产物（${pSum.formula}）`,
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
    const iSum = computeSummary(imine);
    return [
      {
        graph: imine,
        title: `亚胺缩合产物（${iSum.formula}）`,
        coeff: 1,
        notes: `${carbTitle} 与伯胺 ${nuTitle} 缩合生成的希夫碱/亚胺`,
      },
      { graph: h2o, title: '水（H₂O）', coeff: 1, isByproduct: true, notes: '亚胺缩合脱去的水分子' },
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
  const merged = finalizeAndValidateGraph(
    makeRawGraph(
      'da-adduct',
      [...d.atoms, ...shiftedAtoms],
      [...d.bonds, ...shiftedBonds, { from: c1, to: c5, order: 1 }, { from: c4, to: c6, order: 1 }]
    ),
    'diels-alder'
  );
  if (!merged) return null;
  const sum = computeSummary(merged);
  return [
    {
      graph: merged,
      title: `Diels–Alder [4+2] 环加成产物（${sum.formula}）`,
      coeff: 1,
      notes: `${dieneTitle} 与 ${dienophileTitle} 协同 [4+2] 环加成生成的六元环己烯骨架`,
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

  const { anions: nuMainComps } = splitSaltSpectatorCations(cloneGraph(nuGraph));
  const nuWork = nuMainComps[0];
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
  const pSum = computeSummary(prod);
  return [
    {
      graph: prod,
      title: `Michael 1,4-共轭加成产物（${pSum.formula}）`,
      coeff: 1,
      notes: `${nuTitle} 进攻 ${enoneTitle} β-碳生成的 1,4-加合物`,
    },
  ];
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
      return {
        products: [
          { graph: m2hpo3, title: `亚磷酸盐（${baseAlkaliSymbol}₂HPO₃）`, coeff: 1, notes: 'PCl₃ 在足量强碱下中和生成的亚磷酸盐' },
          { graph: mcl, title: `氯化物盐（${baseAlkaliSymbol}Cl）`, coeff: 3, isByproduct: true, notes: '氯离子被强碱中和为盐' },
          { graph: h2o, title: '水（H₂O）', coeff: 2, isByproduct: true, notes: '中和副产物水' },
        ],
      };
    }
    const h3po3 = buildStandardSmallGraph('H3PO3', 'hyd-h3po3');
    const hcl = buildStandardSmallGraph('HCl', 'hyd-hcl');
    if (!h3po3 || !hcl) return null;
    return {
      products: [
        { graph: h3po3, title: '亚磷酸（H₃PO₃）', coeff: 1, notes: 'PCl₃ 水解主产物' },
        { graph: hcl, title: '氯化氢（HCl↑）', coeff: 3, isByproduct: true, notes: '水解释放的 HCl 酸雾' },
      ],
    };
  }
  if (halideFormula === 'Cl3OP' || halideFormula === 'POCl3') {
    if (baseAlkaliSymbol) {
      const m3po4 = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'PO4^3-', `hyd-${baseAlkaliSymbol}3po4`);
      const mcl = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'Cl-', `hyd-${baseAlkaliSymbol}cl`);
      const h2o = buildStandardSmallGraph('H2O', 'hyd-h2o');
      if (!m3po4 || !mcl || !h2o) return null;
      return {
        products: [
          { graph: m3po4, title: `磷酸盐（${baseAlkaliSymbol}₃PO₄）`, coeff: 1, notes: 'POCl₃ 在足量强碱下中和生成的磷酸盐' },
          { graph: mcl, title: `氯化物盐（${baseAlkaliSymbol}Cl）`, coeff: 3, isByproduct: true, notes: '氯离子被强碱中和为盐（不逸出 HCl 酸雾）' },
          { graph: h2o, title: '水（H₂O）', coeff: 3, isByproduct: true, notes: '中和副产物水' },
        ],
      };
    }
    const h3po4 = buildStandardSmallGraph('H3PO4', 'hyd-h3po4');
    const hcl = buildStandardSmallGraph('HCl', 'hyd-hcl');
    if (!h3po4 || !hcl) return null;
    return {
      products: [
        { graph: h3po4, title: '磷酸（H₃PO₄）', coeff: 1, notes: 'POCl₃ 水解主产物' },
        { graph: hcl, title: '氯化氢（HCl↑）', coeff: 3, isByproduct: true, notes: '水解副产物 HCl' },
      ],
    };
  }
  if (halideFormula === 'Cl2OS' || halideFormula === 'SOCl2') {
    if (baseAlkaliSymbol) {
      const m2so3 = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'SO3^2-', `hyd-${baseAlkaliSymbol}2so3`);
      const mcl = buildFullIonPairGraph(`${baseAlkaliSymbol}+`, 'Cl-', `hyd-${baseAlkaliSymbol}cl-s`);
      const h2o = buildStandardSmallGraph('H2O', 'hyd-h2o-s');
      if (!m2so3 || !mcl || !h2o) return null;
      return {
        products: [
          { graph: m2so3, title: `亚硫酸盐（${baseAlkaliSymbol}₂SO₃）`, coeff: 1, notes: 'SOCl₂ 在足量强碱下中和生成的亚硫酸盐' },
          { graph: mcl, title: `氯化物盐（${baseAlkaliSymbol}Cl）`, coeff: 2, isByproduct: true, notes: '氯离子被强碱中和为盐' },
          { graph: h2o, title: '水（H₂O）', coeff: 2, isByproduct: true, notes: '中和副产物水' },
        ],
      };
    }
    const so2 = buildStandardSmallGraph('SO2', 'hyd-so2');
    const hcl = buildStandardSmallGraph('HCl', 'hyd-hcl');
    if (!so2 || !hcl) return null;
    return {
      products: [
        { graph: so2, title: '二氧化硫（SO₂↑）', coeff: 1, notes: 'SOCl₂ 水解释放 SO₂ 气体' },
        { graph: hcl, title: '氯化氢（HCl↑）', coeff: 2, isByproduct: true, notes: '水解释放 HCl 酸雾' },
      ],
    };
  }
  return null;
}

/** 11. 强氢负离子淬灭产物构造器（NaH/LiAlH4 + H2O/ROH/RCOOH -> 醇盐/氢氧化物/羧酸盐 + H2↑） */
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

  const ohAtom = pCopy.atoms.find((a) => (a.atomic_num === 8 || a.atomic_num === 16) && a.formal_charge === 0 && hasH(a));
  if (!ohAtom || !stripOneH(pCopy, ohAtom.id)) return null;
  ohAtom.formal_charge = -1;

  const h2 = buildStandardSmallGraph('H2', 'quench-h2');
  if (!h2) return null;

  // NaH / KH / LiH: 1:1 脱质子生成 M+ R-O- + H2↑
  const alkali = hydrideGraph.atoms.find((a) => ALKALI_Z.has(a.atomic_num));
  const hasAl = hydrideGraph.atoms.some((a) => a.atomic_num === 13);

  if (alkali && !hasAl) {
    const catFrag = makeRawGraph('q-cat', [makeAtom(1, alkali.atomic_num, 1, 0, 0, 0)], []);
    const salt = combineFragmentsAsSalt([catFrag, pCopy], 'quench-salt');
    if (!salt) return null;
    const sSum = computeSummary(salt);
    return [
      { graph: salt, title: `去质子化盐（${sSum.formula}）`, coeff: 1, notes: `${proticTitle} 被强氢负离子脱质子生成的盐` },
      { graph: h2, title: '氢气（H₂↑）', coeff: 1, isByproduct: true, notes: '剧烈放热析出易燃氢气' },
    ];
  }

  // LiAlH4 + 4 H2O -> LiOH + Al(OH)3↓ + 4 H2↑
  if (hasAl && computeSummary(proticGraph).formula === 'H2O') {
    const lioh = buildFullIonPairGraph('Li+', 'OH-', 'quench-lioh');
    const aloh3 = buildStandardSmallGraph('Al(OH)3', 'quench-aloh3');
    if (!lioh || !aloh3) return null;
    return [
      { graph: lioh, title: '氢氧化锂（LiOH）', coeff: 1, notes: 'LiAlH₄ 水解产物' },
      { graph: aloh3, title: '氢氧化铝（Al(OH)₃↓）', coeff: 1, notes: 'LiAlH₄ 水解沉淀产物' },
      { graph: h2, title: '氢气（H₂↑）', coeff: 4, isByproduct: true, notes: '剧烈放热析出 4 equiv 氢气' },
    ];
  }

  // LiAlH4 + 4 ROH -> LiOR + Al(OR)3 + 4 H2↑（严格原子与电荷守恒）
  if (hasAl && alkali) {
    const liCat = makeRawGraph('q-li', [makeAtom(1, alkali.atomic_num, 1, 0, 0, 0)], []);
    const liSalt = combineFragmentsAsSalt([liCat, cloneGraph(pCopy)], 'quench-lior');
    const alCat = makeRawGraph('q-al', [makeAtom(1, 13, 3, 0, 0, 0)], []);
    const alSalt = combineFragmentsAsSalt([alCat, cloneGraph(pCopy), cloneGraph(pCopy), cloneGraph(pCopy)], 'quench-alor3');
    if (liSalt && alSalt) {
      const liSum = computeSummary(liSalt);
      const alSum = computeSummary(alSalt);
      return [
        { graph: liSalt, title: `锂醇盐/酚盐（${liSum.formula}）`, coeff: 1, notes: 'LiAlH₄ 与质子试剂淬灭生成的锂盐' },
        { graph: alSalt, title: `铝醇盐/酚盐（${alSum.formula}）`, coeff: 1, notes: 'LiAlH₄ 与质子试剂淬灭生成的铝盐' },
        { graph: h2, title: '氢气（H₂↑）', coeff: 4, isByproduct: true, notes: '剧烈放热析出 4 equiv 氢气' },
      ];
    }
  }
  if (hSum.formula) {
    const deprot = finalizeAndValidateGraph(pCopy, 'quench-deprot');
    if (!deprot) return null;
    const dSum = computeSummary(deprot);
    return [
      { graph: deprot, title: `${proticTitle} 去质子化产物（${dSum.formula}）`, coeff: 1, notes: '强氢负离子淬灭产物' },
      { graph: h2, title: '氢气（H₂↑）', coeff: 1, isByproduct: true, notes: '剧烈放热析出氢气' },
    ];
  }
  return null;
}

/** 12. 常见自发无机氧化还原产物构造器（Cl2/Br2 + KI -> I2 + KCl/KBr；I2/Br2 + Na2S2O3 -> Na2S4O6 + NaI/NaBr） */
export function buildInorganicRedoxProducts(
  oxGraph: ChemGraph,
  redGraph: ChemGraph
): PathwayProductSpec[] | null {
  const oxF = computeSummary(oxGraph).formula;
  const redF = computeSummary(redGraph).formula;
  const redAlkali = redGraph.atoms.find((a) => ALKALI_Z.has(a.atomic_num));
  const mSym = redAlkali ? (Z_TO_SYMBOL[redAlkali.atomic_num] ?? 'Na') : 'Na';

  // 卤素置换：Cl2 + 2 MBr -> Br2 + 2 MCl
  if (oxF === 'Cl2' && (redF === 'BrNa' || redF === 'NaBr' || redF === 'BrK' || redF === 'KBr')) {
    const br2 = buildStandardSmallGraph('Br2', 'redox-br2');
    const mCl = buildFullIonPairGraph(`${mSym}+`, 'Cl-', `redox-${mSym}cl`);
    if (!br2 || !mCl) return null;
    return [
      { graph: br2, title: '单质溴（Br₂）', coeff: 1, notes: '氯气氧化溴离子析出液溴' },
      { graph: mCl, title: `氯化物盐（${mSym}Cl）`, coeff: 2, isByproduct: true, notes: '还原生成的氯化物盐' },
    ];
  }

  // 卤素置换：Cl2/Br2 + 2 MI -> I2 + 2 MCl/MBr
  if ((oxF === 'Cl2' || oxF === 'Br2') && (redF === 'IK' || redF === 'KI' || redF === 'INa' || redF === 'NaI')) {
    const i2 = buildStandardSmallGraph('I2', 'redox-i2');
    const halAn = oxF === 'Cl2' ? 'Cl-' : 'Br-';
    const mHal = buildFullIonPairGraph(`${mSym}+`, halAn, `redox-${mSym}${halAn}`);
    if (!i2 || !mHal) return null;
    return [
      { graph: i2, title: '单质碘（I₂）', coeff: 1, notes: '卤素氧化碘离子析出单质碘' },
      { graph: mHal, title: `卤化盐（${mSym}${oxF === 'Cl2' ? 'Cl' : 'Br'}）`, coeff: 2, isByproduct: true, notes: '还原生成的卤化盐' },
    ];
  }

  // 硫代硫酸盐滴定：I2/Br2 + 2 M2S2O3 -> M2S4O6 + 2 MI/MBr
  if ((oxF === 'I2' || oxF === 'Br2') && (redF === 'Na2O3S2' || redF === 'K2O3S2')) {
    const m2s4o6 = buildFullIonPairGraph(`${mSym}+`, 'S4O6^2-', `redox-${mSym}2s4o6`);
    const halAn = oxF === 'I2' ? 'I-' : 'Br-';
    const mHal = buildFullIonPairGraph(`${mSym}+`, halAn, `redox-${mSym}${halAn}`);
    if (!m2s4o6 || !mHal) return null;
    return [
      { graph: m2s4o6, title: `连四硫酸盐（${mSym}₂S₄O₆）`, coeff: 1, notes: '硫代硫酸盐氧化耦联产物' },
      { graph: mHal, title: `卤化盐（${mSym}${oxF === 'I2' ? 'I' : 'Br'}）`, coeff: 2, isByproduct: true, notes: '卤素还原副产物' },
    ];
  }

  // KMnO4 氧化 KI（中性/弱碱水相：2 KMnO4 + 6 KI + 4 H2O -> 3 I2 + 2 MnO2↓ + 8 KOH）
  if (oxF === 'KMnO4' && (redF === 'IK' || redF === 'KI' || redF === 'INa' || redF === 'NaI')) {
    const i2 = buildStandardSmallGraph('I2', 'redox-kmno4-i2');
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-kmno4-mno2');
    const koh = buildFullIonPairGraph(`${mSym}+`, 'OH-', `redox-kmno4-${mSym}oh`);
    if (!i2 || !mno2 || !koh) return null;
    return [
      { graph: i2, title: '单质碘（I₂）', coeff: 3, notes: '高锰酸钾氧化碘离子生成单质碘' },
      { graph: mno2, title: '二氧化锰（MnO₂↓）', coeff: 2, isByproduct: true, notes: '中性/弱碱介质高锰酸钾还原产物' },
      { graph: koh, title: `氢氧化物（${mSym}OH）`, coeff: 8, isByproduct: true, notes: '水相中和/碱化副产物' },
    ];
  }
  if (oxF === 'KMnO4' && (redF === 'Na2O3S2' || redF === 'K2O3S2')) {
    const m2so4 = buildFullIonPairGraph(`${mSym}+`, 'SO4^2-', `redox-kmno4-${mSym}2so4`);
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-kmno4-mno2-2');
    if (!m2so4 || !mno2) return null;
    return [
      { graph: m2so4, title: `硫酸盐（${mSym}₂SO₄）`, coeff: 1, notes: '高锰酸钾强氧化硫代硫酸盐至硫酸盐' },
      { graph: mno2, title: '二氧化锰（MnO₂↓）', coeff: 2, isByproduct: true, notes: '高锰酸钾还原产物' },
    ];
  }

  // 注：金属单质与酸/盐的置换反应（如 Zn+HCl, Fe+CuSO4, Cu+AgNO3, Al+HCl 等）
  // 已由 inorganicRedoxEngine.ts 的通用旁观离子自动配对机制统一处理，无需在此按分子式硬编码。

  // 高锰酸根 / 高锰酸钾氧化过氧化氢：
  // 2 MnO4- + 3 H2O2 -> 2 MnO2↓ + 3 O2↑ + 2 OH- + 2 H2O（或 KMnO4 -> 2 KOH）
  if ((oxF === 'MnO4' || oxF === 'KMnO4') && (redF === 'H2O2' || redF === 'O2H2')) {
    const mno2 = buildStandardSmallGraph('MnO2', 'redox-h2o2-mno2');
    const o2 = buildStandardSmallGraph('O2', 'redox-h2o2-o2');
    const h2o = buildStandardSmallGraph('H2O', 'redox-h2o2-h2o');
    const baseProd =
      oxF === 'KMnO4'
        ? buildFullIonPairGraph('K+', 'OH-', 'redox-h2o2-koh')
        : buildStandardSmallGraph('OH-', 'redox-h2o2-oh');
    if (mno2 && o2 && h2o && baseProd) {
      return [
        { graph: o2, title: '氧气（O₂↑）', coeff: 3, notes: 'H₂O₂ 被高锰酸根氧化剧烈放出氧气' },
        { graph: mno2, title: '二氧化锰（MnO₂↓）', coeff: 2, isByproduct: true, notes: 'Mn(VII) 还原产物（强酸足量时可进一步还原为 Mn²⁺）' },
        { graph: baseProd, title: oxF === 'KMnO4' ? '氢氧化钾（KOH）' : '氢氧根（OH⁻）', coeff: 2, isByproduct: true, notes: '水相电荷守恒平衡产物' },
        { graph: h2o, title: '水（H₂O）', coeff: 2, isByproduct: true, notes: '氧化还原伴生水分子' },
      ];
    }
  }

  return null;
}
