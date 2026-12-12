import type {
  AnalyzeGraphResponse,
  AtomNode,
  BondEdge,
  ChemGraph,
  CurvedArrowOp,
  ElementMeta,
  GraphSummary,
  MechanismResult,
  ValenceDiag,
} from './types';

export const ELEMENTS: ElementMeta[] = [
  { atomic_num: 1, symbol: 'H', valence_electrons: 1, default_valence: 1, max_octet_electrons: 2, period: 1, is_transition_metal: false, atomic_weight: 1.008, exact_mass: 1.007825, gasteiger_a: 7.17, gasteiger_b: 6.24, gasteiger_c: -0.56, color: '#cbd5e1' },
  { atomic_num: 5, symbol: 'B', valence_electrons: 3, default_valence: 3, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 10.81, exact_mass: 11.009305, gasteiger_a: 5.98, gasteiger_b: 6.82, gasteiger_c: 1.60, color: '#f472b6' },
  { atomic_num: 6, symbol: 'C', valence_electrons: 4, default_valence: 4, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 12.011, exact_mass: 12.0, gasteiger_a: 7.98, gasteiger_b: 9.18, gasteiger_c: 1.88, color: '#e2e8f0' },
  { atomic_num: 7, symbol: 'N', valence_electrons: 5, default_valence: 3, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 14.007, exact_mass: 14.003074, gasteiger_a: 11.54, gasteiger_b: 10.82, gasteiger_c: 1.36, color: '#60a5fa' },
  { atomic_num: 8, symbol: 'O', valence_electrons: 6, default_valence: 2, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 15.999, exact_mass: 15.994915, gasteiger_a: 14.18, gasteiger_b: 12.92, gasteiger_c: 1.39, color: '#f87171' },
  { atomic_num: 9, symbol: 'F', valence_electrons: 7, default_valence: 1, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 18.998, exact_mass: 18.998403, gasteiger_a: 14.66, gasteiger_b: 13.85, gasteiger_c: 2.31, color: '#4ade80' },
  { atomic_num: 14, symbol: 'Si', valence_electrons: 4, default_valence: 4, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 28.085, exact_mass: 27.976927, gasteiger_a: 7.30, gasteiger_b: 6.57, gasteiger_c: 0.66, color: '#facc15' },
  { atomic_num: 15, symbol: 'P', valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 30.974, exact_mass: 30.973762, gasteiger_a: 8.90, gasteiger_b: 8.24, gasteiger_c: 0.96, color: '#fb923c' },
  { atomic_num: 16, symbol: 'S', valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 32.06, exact_mass: 31.972071, gasteiger_a: 10.14, gasteiger_b: 9.13, gasteiger_c: 1.38, color: '#fde047' },
  { atomic_num: 17, symbol: 'Cl', valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 35.45, exact_mass: 34.968853, gasteiger_a: 11.00, gasteiger_b: 9.69, gasteiger_c: 1.35, color: '#34d399' },
  { atomic_num: 26, symbol: 'Fe', valence_electrons: 8, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 55.845, exact_mass: 55.934937, gasteiger_a: 4.06, gasteiger_b: 5.50, gasteiger_c: 1.20, color: '#f97316' },
  { atomic_num: 27, symbol: 'Co', valence_electrons: 9, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 58.933, exact_mass: 58.933195, gasteiger_a: 4.30, gasteiger_b: 5.60, gasteiger_c: 1.20, color: '#ec4899' },
  { atomic_num: 28, symbol: 'Ni', valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 58.693, exact_mass: 57.935343, gasteiger_a: 4.40, gasteiger_b: 5.70, gasteiger_c: 1.20, color: '#22c55e' },
  { atomic_num: 29, symbol: 'Cu', valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 63.546, exact_mass: 62.929597, gasteiger_a: 4.48, gasteiger_b: 5.70, gasteiger_c: 1.20, color: '#fb923c' },
  { atomic_num: 35, symbol: 'Br', valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 79.904, exact_mass: 78.918337, gasteiger_a: 10.08, gasteiger_b: 8.47, gasteiger_c: 1.16, color: '#b45309' },
  { atomic_num: 46, symbol: 'Pd', valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 106.42, exact_mass: 105.903486, gasteiger_a: 4.45, gasteiger_b: 5.80, gasteiger_c: 1.20, color: '#38bdf8' },
  { atomic_num: 53, symbol: 'I', valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 126.904, exact_mass: 126.904473, gasteiger_a: 9.90, gasteiger_b: 7.96, gasteiger_c: 0.96, color: '#c084fc' },
  { atomic_num: 78, symbol: 'Pt', valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 195.084, exact_mass: 194.964791, gasteiger_a: 5.60, gasteiger_b: 6.00, gasteiger_c: 1.20, color: '#94a3b8' },
  { atomic_num: 79, symbol: 'Au', valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 196.967, exact_mass: 196.966569, gasteiger_a: 5.77, gasteiger_b: 6.10, gasteiger_c: 1.20, color: '#fbbf24' },
];

export function elementByNum(atomicNum: number): ElementMeta {
  return ELEMENTS.find((e) => e.atomic_num === atomicNum) ?? ELEMENTS[2];
}

export function elementBySymbol(symbol: string): ElementMeta | undefined {
  const s = symbol.toLowerCase();
  return ELEMENTS.find((e) => e.symbol.toLowerCase() === s);
}

function gasteigerParams(atomicNum: number, maxBondOrder: number): [number, number, number] {
  if (atomicNum === 6 && maxBondOrder === 2) return [8.79, 9.32, 1.51];
  if (atomicNum === 6 && maxBondOrder === 3) return [10.39, 9.45, 0.73];
  if (atomicNum === 7 && maxBondOrder === 2) return [12.87, 11.15, 0.85];
  if (atomicNum === 7 && maxBondOrder === 3) return [15.68, 11.7, -0.27];
  if (atomicNum === 8 && maxBondOrder === 2) return [17.07, 13.79, 0.47];
  const e = elementByNum(atomicNum);
  return [e.gasteiger_a, e.gasteiger_b, e.gasteiger_c];
}

function explicitBondOrderSum(graph: ChemGraph, atomId: number): number {
  let sum = 0;
  for (const b of graph.bonds) {
    if (b.from === atomId || b.to === atomId) sum += b.order;
  }
  return sum;
}

function getNeighbors(graph: ChemGraph, atomId: number): Array<[number, number]> {
  const res: Array<[number, number]> = [];
  for (const b of graph.bonds) {
    if (b.from === atomId) res.push([b.to, b.order]);
    else if (b.to === atomId) res.push([b.from, b.order]);
  }
  return res;
}

export function cloneGraph(graph: ChemGraph): ChemGraph {
  return {
    id: graph.id,
    revision: graph.revision,
    atoms: graph.atoms.map((a) => ({
      ...a,
      pos_2d: [a.pos_2d[0], a.pos_2d[1]],
      pos_3d: a.pos_3d ? [a.pos_3d[0], a.pos_3d[1], a.pos_3d[2]] : null,
    })),
    bonds: graph.bonds.map((b) => ({ ...b })),
    overlays: {
      partial_charges: [...graph.overlays.partial_charges],
      charge_source: graph.overlays.charge_source,
      fukui_nucleophilic: graph.overlays.fukui_nucleophilic
        ? [...graph.overlays.fukui_nucleophilic]
        : null,
      fukui_electrophilic: graph.overlays.fukui_electrophilic
        ? [...graph.overlays.fukui_electrophilic]
        : null,
      hbd_atoms: [...graph.overlays.hbd_atoms],
      hba_atoms: [...graph.overlays.hba_atoms],
      diagnostics: graph.overlays.diagnostics.map((d) => ({ ...d })),
    },
  };
}

export function perceiveImplicitHAndLonePairs(graph: ChemGraph): void {
  for (const atom of graph.atoms) {
    const explicitSum = explicitBondOrderSum(graph, atom.id);
    const elem = elementByNum(atom.atomic_num);

    if (elem.is_transition_metal) {
      atom.implicit_h = 0;
      const nb = elem.valence_electrons - atom.formal_charge - explicitSum;
      atom.lone_pairs = nb > 0 ? Math.floor(nb / 2) : 0;
      continue;
    }

    let targetValence = elem.default_valence;
    switch (atom.atomic_num) {
      case 1:
        targetValence = 1 - Math.abs(atom.formal_charge);
        break;
      case 5:
        targetValence = 3 - atom.formal_charge;
        break;
      case 6:
        targetValence = 4 - Math.abs(atom.formal_charge) - atom.radical_electrons;
        break;
      case 7:
        targetValence = 3 + atom.formal_charge - atom.radical_electrons;
        break;
      case 8:
        targetValence = 2 + atom.formal_charge - atom.radical_electrons;
        break;
      case 9:
      case 17:
      case 35:
      case 53:
        targetValence = 1 + atom.formal_charge - atom.radical_electrons;
        break;
      case 15:
        targetValence = explicitSum > 3 ? 5 : 3 + atom.formal_charge;
        break;
      case 16:
        targetValence = explicitSum > 4 ? 6 : explicitSum > 2 ? 4 : 2 + atom.formal_charge;
        break;
      default:
        targetValence = elem.default_valence;
    }

    const impH = Math.max(0, targetValence - explicitSum);
    atom.implicit_h = impH;
    const totalBonds = explicitSum + impH;
    const nonBonding =
      elem.valence_electrons - atom.formal_charge - totalBonds - atom.radical_electrons;
    atom.lone_pairs = nonBonding >= 2 ? Math.floor(nonBonding / 2) : 0;
  }
}

export function runValenceDiagnostics(graph: ChemGraph): ValenceDiag[] {
  const diags: ValenceDiag[] = [];

  for (const atom of graph.atoms) {
    const elem = elementByNum(atom.atomic_num);
    const explicitSum = explicitBondOrderSum(graph, atom.id);
    const totalBonds = explicitSum + atom.implicit_h;
    const valenceShellE = totalBonds * 2 + atom.lone_pairs * 2 + atom.radical_electrons;

    if (elem.is_transition_metal) {
      const coordNum = getNeighbors(graph, atom.id).length;
      const dElectrons = elem.valence_electrons - atom.formal_charge;
      const total18e = dElectrons + explicitSum * 2;
      if (total18e > 18) {
        diags.push({
          atom_id: atom.id,
          severity: 'Warning',
          message: `${elem.symbol} 配合物参考价电子 ${total18e}e（配位数 ${coordNum}，超过 18 电子规则）`,
        });
      }
      continue;
    }

    if (elem.period <= 2 && valenceShellE > elem.max_octet_electrons) {
      diags.push({
        atom_id: atom.id,
        severity: 'Error',
        message: `${elem.symbol}#${atom.id} 超出八隅体限制（当前价层 ${valenceShellE} 电子，上限 ${elem.max_octet_electrons}）`,
      });
    } else if (elem.period >= 3 && valenceShellE > 12) {
      diags.push({
        atom_id: atom.id,
        severity: 'Warning',
        message: `${elem.symbol}#${atom.id} 超价态提示（当前价层 ${valenceShellE} 电子）`,
      });
    }
  }

  return diags;
}

export function detectHbdHba(graph: ChemGraph): { hbd: number[]; hba: number[] } {
  const hbd: number[] = [];
  const hba: number[] = [];

  for (const atom of graph.atoms) {
    if (atom.atomic_num !== 7 && atom.atomic_num !== 8 && atom.atomic_num !== 9) continue;
    if (atom.lone_pairs > 0 && atom.formal_charge <= 0) {
      hba.push(atom.id);
    }
    if (atom.atomic_num === 7 || atom.atomic_num === 8) {
      const hasExplicitH = getNeighbors(graph, atom.id).some(([nid]) => {
        const nb = graph.atoms.find((a) => a.id === nid);
        return nb?.atomic_num === 1;
      });
      if (atom.implicit_h > 0 || hasExplicitH) {
        hbd.push(atom.id);
      }
    }
  }

  return { hbd, hba };
}

export function computeGasteigerCharges(graph: ChemGraph): number[] {
  const nExplicit = graph.atoms.length;
  if (nExplicit === 0) return [];

  const atomicNums: number[] = [];
  const maxOrders: number[] = [];
  const charges: number[] = [];
  const adj: number[][] = [];
  const idToIdx = new Map<number, number>();

  graph.atoms.forEach((atom, idx) => {
    idToIdx.set(atom.id, idx);
    const maxOrd = getNeighbors(graph, atom.id).reduce((m, [, o]) => Math.max(m, o), 1);
    atomicNums.push(atom.atomic_num);
    maxOrders.push(maxOrd);
    charges.push(atom.formal_charge);
    adj.push([]);
  });

  for (const bond of graph.bonds) {
    const u = idToIdx.get(bond.from);
    const v = idToIdx.get(bond.to);
    if (u !== undefined && v !== undefined) {
      adj[u].push(v);
      adj[v].push(u);
    }
  }

  graph.atoms.forEach((atom, idx) => {
    for (let k = 0; k < atom.implicit_h; k++) {
      const hIdx = atomicNums.length;
      atomicNums.push(1);
      maxOrders.push(1);
      charges.push(0);
      adj.push([idx]);
      adj[idx].push(hIdx);
    }
  });

  const nTotal = atomicNums.length;
  const params = Array.from({ length: nTotal }, (_, i) =>
    gasteigerParams(atomicNums[i], maxOrders[i])
  );

  let damp = 1.0;
  for (let iter = 0; iter < 6; iter++) {
    damp *= 0.5;
    const chi = params.map(([a, b, c], i) => {
      const q = charges[i];
      return a + b * q + c * q * q;
    });

    const delta = new Array<number>(nTotal).fill(0);
    for (let i = 0; i < nTotal; i++) {
      for (const j of adj[i]) {
        if (j <= i) continue;
        const diff = chi[j] - chi[i];
        const denom =
          diff > 0
            ? atomicNums[i] === 1
              ? 20.02
              : Math.max(1.0, params[i][0] + params[i][1] + params[i][2])
            : atomicNums[j] === 1
              ? 20.02
              : Math.max(1.0, params[j][0] + params[j][1] + params[j][2]);
        const dq = (diff / denom) * damp;
        delta[i] += dq;
        delta[j] -= dq;
      }
    }

    for (let i = 0; i < nTotal; i++) {
      charges[i] += delta[i];
    }
  }

  return charges.slice(0, nExplicit).map((q) => Math.round(q * 1000) / 1000);
}

export function computeSummary(graph: ChemGraph): GraphSummary {
  const counts = new Map<string, number>();
  let exactMass = 0;
  let molWeight = 0;
  let heavyAtoms = 0;
  let netCharge = 0;
  const hInfo = elementByNum(1);

  for (const atom of graph.atoms) {
    const info = elementByNum(atom.atomic_num);
    counts.set(info.symbol, (counts.get(info.symbol) ?? 0) + 1);
    exactMass += info.exact_mass;
    molWeight += info.atomic_weight;
    if (atom.atomic_num !== 1) heavyAtoms++;
    netCharge += atom.formal_charge;

    if (atom.implicit_h > 0) {
      counts.set('H', (counts.get('H') ?? 0) + atom.implicit_h);
      exactMass += hInfo.exact_mass * atom.implicit_h;
      molWeight += hInfo.atomic_weight * atom.implicit_h;
    }
  }

  const parts: string[] = [];
  const pushSym = (sym: string, cnt: number) => {
    parts.push(cnt > 1 ? `${sym}${cnt}` : sym);
  };

  if (counts.has('C')) {
    pushSym('C', counts.get('C')!);
    if (counts.has('H')) pushSym('H', counts.get('H')!);
    [...counts.keys()]
      .filter((k) => k !== 'C' && k !== 'H')
      .sort()
      .forEach((k) => pushSym(k, counts.get(k)!));
  } else {
    [...counts.keys()].sort().forEach((k) => pushSym(k, counts.get(k)!));
  }

  const { hbd, hba } = detectHbdHba(graph);

  return {
    formula: parts.join(''),
    exact_mass: Math.round(exactMass * 10000) / 10000,
    mol_weight: Math.round(molWeight * 100) / 100,
    hbd_count: hbd.length,
    hba_count: hba.length,
    heavy_atoms: heavyAtoms,
    net_charge: netCharge,
  };
}

export function analyzeGraphLocal(
  input: ChemGraph,
  perceiveH: boolean
): AnalyzeGraphResponse {
  const graph = cloneGraph(input);
  if (perceiveH) {
    perceiveImplicitHAndLonePairs(graph);
  }
  const partial_charges = computeGasteigerCharges(graph);
  const { hbd, hba } = detectHbdHba(graph);
  const diagnostics = runValenceDiagnostics(graph);

  graph.overlays = {
    partial_charges,
    charge_source: 'GasteigerL1',
    fukui_nucleophilic: null,
    fukui_electrophilic: null,
    hbd_atoms: hbd,
    hba_atoms: hba,
    diagnostics,
  };

  const summary = computeSummary(graph);
  return { graph, summary };
}

/**
 * 与 crates/chem-core/src/be_matrix.rs 100% 数学同构的 BE 矩阵弯箭头求解器
 */
export function applyCurvedArrowsLocal(
  reactant: ChemGraph,
  arrows: CurvedArrowOp[]
): MechanismResult {
  if (arrows.length === 0) {
    throw new Error('弯箭头列表为空，无法推演');
  }

  const n = reactant.atoms.length;
  const idToIdx = new Map<number, number>();
  reactant.atoms.forEach((a, idx) => idToIdx.set(a.id, idx));

  const bondMap = new Map<number, [number, number, number]>();
  for (const b of reactant.bonds) {
    const u = idToIdx.get(b.from);
    const v = idToIdx.get(b.to);
    if (u === undefined || v === undefined) {
      throw new Error(`找不到化学键端点原子`);
    }
    bondMap.set(b.id, [u, v, b.order]);
  }

  const be: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  reactant.atoms.forEach((atom, i) => {
    be[i][i] = atom.lone_pairs * 2 + atom.radical_electrons;
  });
  for (const b of reactant.bonds) {
    const [u, v, order] = bondMap.get(b.id)!;
    const eCnt = order * 2;
    be[u][v] += eCnt;
    be[v][u] += eCnt;
  }

  const deltaBe: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const deltaOwnedHalfE = new Array<number>(n).fill(0);
  let totalElectronsMoved = 0;

  for (const arrow of arrows) {
    if (arrow.electrons !== 1 && arrow.electrons !== 2) {
      throw new Error(`无效的电子数 ${arrow.electrons}`);
    }
    const e = arrow.electrons;
    totalElectronsMoved += e;

    if ('LonePair' in arrow.source) {
      const i = idToIdx.get(arrow.source.LonePair);
      if (i === undefined) throw new Error(`找不到原子 ID: ${arrow.source.LonePair}`);
      deltaBe[i][i] -= e;
      deltaOwnedHalfE[i] -= e * 2;
    } else if ('Radical' in arrow.source) {
      const i = idToIdx.get(arrow.source.Radical);
      if (i === undefined) throw new Error(`找不到原子 ID: ${arrow.source.Radical}`);
      deltaBe[i][i] -= e;
      deltaOwnedHalfE[i] -= e * 2;
    } else {
      const bm = bondMap.get(arrow.source.Bond);
      if (!bm) throw new Error(`找不到化学键 ID: ${arrow.source.Bond}`);
      const [u, v] = bm;
      deltaBe[u][v] -= e;
      deltaBe[v][u] -= e;
      deltaOwnedHalfE[u] -= e;
      deltaOwnedHalfE[v] -= e;
    }

    if ('Atom' in arrow.target) {
      const i = idToIdx.get(arrow.target.Atom);
      if (i === undefined) throw new Error(`找不到原子 ID: ${arrow.target.Atom}`);
      deltaBe[i][i] += e;
      deltaOwnedHalfE[i] += e * 2;
    } else {
      const [aId, bId] = arrow.target.NewBond;
      const u = idToIdx.get(aId);
      const v = idToIdx.get(bId);
      if (u === undefined || v === undefined) throw new Error(`找不到目标成键原子`);
      deltaBe[u][v] += e;
      deltaBe[v][u] += e;
      deltaOwnedHalfE[u] += e;
      deltaOwnedHalfE[v] += e;
    }
  }

  const finalBe: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    const diag = be[i][i] + deltaBe[i][i];
    if (diag < 0) {
      throw new Error(
        `源原子 ${reactant.atoms[i].id} 非成键电子不足（需要 ${-deltaBe[i][i]}e，当前仅有 ${be[i][i]}e）`
      );
    }
    finalBe[i][i] = diag;

    for (let j = i + 1; j < n; j++) {
      const off = be[i][j] + deltaBe[i][j];
      if (off < 0) {
        throw new Error(`源化学键成键电子不足，无法移出 ${-deltaBe[i][j]}e`);
      }
      if (off % 2 !== 0) {
        throw new Error(
          `原子 ${reactant.atoms[i].id} 与 ${reactant.atoms[j].id} 之间残留奇数成键电子（${off}e），鱼钩箭头须成对结算`
        );
      }
      finalBe[i][j] = off;
      finalBe[j][i] = off;
    }
  }

  const product = cloneGraph(reactant);
  product.revision += 1;
  product.bonds = [];

  let nextBondId = reactant.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;
  let bondsBroken = 0;
  let bondsFormed = 0;

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const oldE = be[i][j];
      const newE = finalBe[i][j];
      if (oldE > 0 && newE === 0) bondsBroken++;
      else if (oldE === 0 && newE > 0) bondsFormed++;

      if (newE > 0) {
        const aId = reactant.atoms[i].id;
        const bId = reactant.atoms[j].id;
        const existing = reactant.bonds.find(
          (b) => (b.from === aId && b.to === bId) || (b.from === bId && b.to === aId)
        );
        const edge: BondEdge = {
          id: existing ? existing.id : nextBondId++,
          from: aId,
          to: bId,
          order: newE / 2,
          stereo: existing ? existing.stereo : 'None',
        };
        product.bonds.push(edge);
      }
    }
  }

  product.atoms.forEach((atom: AtomNode, i: number) => {
    const nonBonding = finalBe[i][i];
    atom.lone_pairs = Math.floor(nonBonding / 2);
    atom.radical_electrons = nonBonding % 2;

    const deltaFc = -(deltaOwnedHalfE[i] / 2);
    atom.formal_charge = reactant.atoms[i].formal_charge + deltaFc;

    const elem = elementByNum(atom.atomic_num);
    if (!elem.is_transition_metal) {
      const explicitSum = explicitBondOrderSum(product, atom.id);
      const totalBonds = explicitSum + atom.implicit_h;
      atom.formal_charge = elem.valence_electrons - nonBonding - totalBonds;
    }
  });

  const analyzed = analyzeGraphLocal(product, false);
  const octetErr = analyzed.graph.overlays.diagnostics.find((d) => d.severity === 'Error');
  if (octetErr) {
    throw new Error(`电子推演结果违反第二周期八隅体规则：${octetErr.message}`);
  }

  return {
    product: analyzed.graph,
    summary: analyzed.summary,
    total_electrons_moved: totalElectronsMoved,
    bonds_broken: bondsBroken,
    bonds_formed: bondsFormed,
  };
}
