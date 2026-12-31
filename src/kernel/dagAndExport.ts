import {
  computeSummary,
  elementByNum,
} from './localKernel';
import {
  exportAcsSvgWasmSync,
  exportLatexChemfigWasmSync,
  parseMolfileV2000WasmSync,
  parseSdfBatchWasmSync,
  recomputeStoichDagWasmSync,
} from './chemCoreWasm';
import { canonicalTopologyHash } from './isomerAndMechanismLab';
import type {
  CanvasDocument,
  ChemGraph,
  ReactionEdge,
  SdfBatchRow,
} from './types';

const SMART_PNG_KEYWORD = 'CarbeneGraph';
const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function computeEdgeTopoOrder(edges: ReactionEdge[]): number[] {
  const producerEdge = new Map<string, number>();
  edges.forEach((edge, eIdx) => {
    for (const p of edge.products) {
      producerEdge.set(p.node_id, eIdx);
    }
  });

  const edgeInDeg = new Array<number>(edges.length).fill(0);
  const adj: number[][] = Array.from({ length: edges.length }, () => []);
  edges.forEach((edge, eIdx) => {
    for (const r of edge.reactants) {
      const prev = producerEdge.get(r.node_id);
      if (prev !== undefined && prev !== eIdx) {
        adj[prev].push(eIdx);
        edgeInDeg[eIdx]++;
      }
    }
  });

  const queue: number[] = [];
  edgeInDeg.forEach((d, idx) => {
    if (d === 0) queue.push(idx);
  });

  const order: number[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    order.push(u);
    for (const v of adj[u]) {
      edgeInDeg[v]--;
      if (edgeInDeg[v] === 0) queue.push(v);
    }
  }
  for (let i = 0; i < edges.length; i++) {
    if (!order.includes(i)) order.push(i);
  }
  return order;
}

/** 按化学路线有向无环图（上游产物 → 下游反应物）返回反应边 ID 的拓扑顺序 */
export function topologicalSortEdgeIds(edges: ReactionEdge[]): string[] {
  return computeEdgeTopoOrder(edges).map((idx) => edges[idx].id);
}

/**
 * 沿合成路线 DAG 向下游级联标记 `stoich_dirty: true`：
 * 凡与 seedNodeIds 相连（作为反应物或产物）或属于 seedEdgeIds 的反应边均标脏，并沿产物 → 下游反应物传播。
 */
export function propagateDirtyEdgesDownstream(
  edges: ReactionEdge[],
  seedNodeIds: string[],
  seedEdgeIds: string[] = []
): ReactionEdge[] {
  if (edges.length === 0) return edges;
  const seedNodeSet = new Set(seedNodeIds);
  const seedEdgeSet = new Set(seedEdgeIds);
  const consumerEdges = new Map<string, number[]>();
  edges.forEach((edge, idx) => {
    for (const r of edge.reactants) {
      const arr = consumerEdges.get(r.node_id) ?? [];
      arr.push(idx);
      consumerEdges.set(r.node_id, arr);
    }
  });

  const dirtySet = new Set<number>();
  const queue: number[] = [];
  edges.forEach((edge, idx) => {
    const touchesNode =
      edge.reactants.some((r) => seedNodeSet.has(r.node_id)) ||
      edge.products.some((p) => seedNodeSet.has(p.node_id));
    if (touchesNode || seedEdgeSet.has(edge.id)) {
      dirtySet.add(idx);
      queue.push(idx);
    }
  });

  while (queue.length > 0) {
    const eIdx = queue.shift()!;
    for (const p of edges[eIdx].products) {
      for (const nextIdx of consumerEdges.get(p.node_id) ?? []) {
        if (!dirtySet.has(nextIdx)) {
          dirtySet.add(nextIdx);
          queue.push(nextIdx);
        }
      }
    }
  }

  if (dirtySet.size === 0) return edges;
  return edges.map((edge, idx) => (dirtySet.has(idx) ? { ...edge, stoich_dirty: true } : edge));
}

/**
 * Single-source Rust WASM delegation (`crates/chem-core/src/stoich_dag.rs`).
 */
export function recomputeStoichDagLocal(input: CanvasDocument): CanvasDocument {
  const cloned = JSON.parse(JSON.stringify(input)) as CanvasDocument;
  const rustPayload = {
    ...cloned,
    nodes: cloned.nodes.map((n) => ({
      id: n.id,
      title: n.title,
      x: n.x ?? 0,
      y: n.y ?? 0,
      graph: n.graph,
      notes: n.notes ?? '',
      kind: n.kind,
      stoich_ratio: n.stoich_ratio,
      stoich_mode: n.stoich_mode,
    })),
  };
  const out = recomputeStoichDagWasmSync(rustPayload as unknown as CanvasDocument);
  if (!out) return cloned;
  // Copy computed stoichiometry back onto cloned TS doc so zero TS-only optional fields are dropped.
  const outEdgeById = new Map(out.edges.map((e) => [e.id, e]));
  for (const edge of cloned.edges) {
    const oe = outEdgeById.get(edge.id);
    if (!oe) continue;
    edge.reactants.forEach((r, idx) => {
      const or = oe.reactants[idx];
      if (!or) return;
      r.moles_mmol = or.moles_mmol;
      r.mass_g = or.mass_g;
      r.equiv = or.equiv;
      r.is_limiting = or.is_limiting;
    });
    edge.products.forEach((p, idx) => {
      const op = oe.products[idx];
      if (!op) return;
      p.moles_mmol = op.moles_mmol;
      p.mass_g = op.mass_g;
    });
  }
  return cloned;
}


export interface ReactionBalanceResult {
  balanced: boolean;
  reactantCoeffs: number[];
  productCoeffs: number[];
  missingOnRight: Record<string, number>;
  missingOnLeft: Record<string, number>;
  message: string;
}

interface Rational {
  n: number;
  d: number;
}

function gcdInt(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

function lcmInt(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return Math.abs(a * b) / gcdInt(a, b);
}

function makeRat(n: number, d = 1): Rational {
  if (n === 0) return { n: 0, d: 1 };
  const sign = d < 0 ? -1 : 1;
  const nn = n * sign;
  const dd = Math.abs(d);
  const g = gcdInt(nn, dd);
  return { n: nn / g, d: dd / g };
}

function subRat(a: Rational, b: Rational): Rational {
  return makeRat(a.n * b.d - b.n * a.d, a.d * b.d);
}

function mulRat(a: Rational, b: Rational): Rational {
  return makeRat(a.n * b.n, a.d * b.d);
}

function divRat(a: Rational, b: Rational): Rational {
  return makeRat(a.n * b.d, a.d * b.n);
}

function countGraphElements(graph: ChemGraph): { counts: Record<string, number>; charge: number } {
  const counts: Record<string, number> = {};
  let charge = 0;
  for (const a of graph.atoms) {
    const sym = elementByNum(a.atomic_num).symbol;
    counts[sym] = (counts[sym] ?? 0) + 1;
    if (a.implicit_h > 0) {
      counts.H = (counts.H ?? 0) + a.implicit_h;
    }
    charge += a.formal_charge;
  }
  return { counts, charge };
}

/**
 * 计算分子图的结构规范键（折叠显式氢至对应重原子的 implicit_h，区分结构异构体且统一显/隐式氢表示），
 * 用于识别同一反应边中的重复产物并自动合并加和化学计量系数。
 */
export function speciesStructuralKey(graph: ChemGraph): string {
  if (graph.atoms.length === 0) return 'empty';
  const netCharge = graph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
  if (graph.atoms.every((a) => a.atomic_num === 1)) {
    const totalH = graph.atoms.reduce((s, a) => s + 1 + (a.implicit_h || 0), 0);
    return `H:${totalH}:${graph.bonds.length}:${netCharge}`;
  }
  const atomById = new Map(graph.atoms.map((a) => [a.id, a]));
  const explicitHToHeavy = new Map<number, number>();
  const extraHByHeavy = new Map<number, number>();
  for (const b of graph.bonds) {
    const a1 = atomById.get(b.from);
    const a2 = atomById.get(b.to);
    if (!a1 || !a2) continue;
    if (a1.atomic_num === 1 && a2.atomic_num !== 1 && !explicitHToHeavy.has(a1.id)) {
      explicitHToHeavy.set(a1.id, a2.id);
      extraHByHeavy.set(a2.id, (extraHByHeavy.get(a2.id) ?? 0) + 1);
    } else if (a2.atomic_num === 1 && a1.atomic_num !== 1 && !explicitHToHeavy.has(a2.id)) {
      explicitHToHeavy.set(a2.id, a1.id);
      extraHByHeavy.set(a1.id, (extraHByHeavy.get(a1.id) ?? 0) + 1);
    }
  }
  const foldedAtoms = graph.atoms
    .filter((a) => !explicitHToHeavy.has(a.id))
    .map((a) => ({
      ...a,
      implicit_h: (a.implicit_h || 0) + (extraHByHeavy.get(a.id) ?? 0),
    }));
  const keptIds = new Set(foldedAtoms.map((a) => a.id));
  const foldedBonds = graph.bonds.filter((b) => keptIds.has(b.from) && keptIds.has(b.to));
  return canonicalTopologyHash({
    ...graph,
    atoms: foldedAtoms,
    bonds: foldedBonds,
  });
}

/**
 * 自动合并反应边中结构完全相同的重复产物节点，并加和其化学计量系数（coeff / equiv），
 * 同时清理不再被任何反应边引用的冗余产物卡片。
 */
export function mergeDuplicateEdgeProducts(
  doc: CanvasDocument,
  targetEdgeIds?: Set<string>
): CanvasDocument {
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const droppedCandidateIds = new Set<string>();
  const updatedStoichRatio = new Map<string, number>();
  let anyChanged = false;

  const nextEdges = doc.edges.map((edge) => {
    if (targetEdgeIds && !targetEdgeIds.has(edge.id)) return edge;
    if (edge.products.length <= 1) return edge;
    const merged: typeof edge.products = [];
    const keyToIdx = new Map<string, number>();
    let edgeMerged = false;

    for (const p of edge.products) {
      const node = nodeMap.get(p.node_id);
      const key = node ? speciesStructuralKey(node.graph) : `id:${p.node_id}`;
      const existingIdx = keyToIdx.get(key);
      if (existingIdx !== undefined) {
        const kept = merged[existingIdx];
        kept.coeff = Math.round((kept.coeff + p.coeff) * 1000) / 1000;
        kept.equiv = Math.round((kept.equiv + p.equiv) * 1000) / 1000;
        if (p.node_id !== kept.node_id) {
          droppedCandidateIds.add(p.node_id);
        }
        updatedStoichRatio.set(kept.node_id, kept.coeff);
        edgeMerged = true;
      } else {
        keyToIdx.set(key, merged.length);
        merged.push({ ...p });
      }
    }
    if (!edgeMerged) return edge;
    anyChanged = true;
    return { ...edge, products: merged };
  });

  if (!anyChanged) return doc;

  const stillReferenced = new Set<string>();
  for (const e of nextEdges) {
    for (const r of e.reactants) stillReferenced.add(r.node_id);
    for (const p of e.products) stillReferenced.add(p.node_id);
    for (const c of e.catalysts ?? []) stillReferenced.add(c.node_id);
    for (const s of e.solvents ?? []) stillReferenced.add(s.node_id);
  }

  const nextNodes = doc.nodes
    .filter((n) => !droppedCandidateIds.has(n.id) || stillReferenced.has(n.id))
    .map((n) => {
      const ratio = updatedStoichRatio.get(n.id);
      if (ratio !== undefined && n.stoich_mode !== 'excess') {
        return { ...n, stoich_ratio: ratio, stoich_mode: 'stoichiometric' as const };
      }
      return n;
    });

  return {
    ...doc,
    nodes: nextNodes,
    edges: nextEdges,
  };
}

/**
 * 精确有理数高斯消元化学方程式配平器（支持元素守恒 + 电荷守恒）
 */
export function balanceReactionEquation(
  reactants: ChemGraph[],
  products: ChemGraph[]
): ReactionBalanceResult {
  const nr = reactants.length;
  const np = products.length;
  const nCols = nr + np;
  if (nr === 0 || np === 0) {
    return {
      balanced: false,
      reactantCoeffs: reactants.map(() => 1),
      productCoeffs: products.map(() => 1),
      missingOnRight: {},
      missingOnLeft: {},
      message: '反应物与产物均不能为空',
    };
  }

  const rData = reactants.map(countGraphElements);
  const pData = products.map(countGraphElements);
  const elemSet = new Set<string>();
  const leftTotals: Record<string, number> = {};
  const rightTotals: Record<string, number> = {};

  for (const d of rData) {
    for (const [el, cnt] of Object.entries(d.counts)) {
      elemSet.add(el);
      leftTotals[el] = (leftTotals[el] ?? 0) + cnt;
    }
  }
  for (const d of pData) {
    for (const [el, cnt] of Object.entries(d.counts)) {
      elemSet.add(el);
      rightTotals[el] = (rightTotals[el] ?? 0) + cnt;
    }
  }

  const missingOnRight: Record<string, number> = {};
  const missingOnLeft: Record<string, number> = {};
  for (const el of elemSet) {
    const diff = (leftTotals[el] ?? 0) - (rightTotals[el] ?? 0);
    if (diff > 0) missingOnRight[el] = diff;
    else if (diff < 0) missingOnLeft[el] = -diff;
  }

  const rows: Rational[][] = [];
  for (const el of Array.from(elemSet).sort()) {
    const row: Rational[] = [];
    for (const d of rData) row.push(makeRat(d.counts[el] ?? 0));
    for (const d of pData) row.push(makeRat(-(d.counts[el] ?? 0)));
    rows.push(row);
  }
  // 电荷守恒行
  const chgRow: Rational[] = [];
  for (const d of rData) chgRow.push(makeRat(d.charge));
  for (const d of pData) chgRow.push(makeRat(-d.charge));
  if (chgRow.some((x) => x.n !== 0)) {
    rows.push(chgRow);
  }

  // RREF 高斯消元
  const nRows = rows.length;
  const pivotCols: number[] = [];
  let r = 0;
  for (let c = 0; c < nCols && r < nRows; c++) {
    let piv = r;
    while (piv < nRows && rows[piv][c].n === 0) piv++;
    if (piv === nRows) continue;
    [rows[r], rows[piv]] = [rows[piv], rows[r]];
    const inv = rows[r][c];
    for (let j = c; j < nCols; j++) {
      rows[r][j] = divRat(rows[r][j], inv);
    }
    for (let i = 0; i < nRows; i++) {
      if (i === r || rows[i][c].n === 0) continue;
      const factor = rows[i][c];
      for (let j = c; j < nCols; j++) {
        rows[i][j] = subRat(rows[i][j], mulRat(factor, rows[r][j]));
      }
    }
    pivotCols.push(c);
    r++;
  }

  const freeCols = Array.from({ length: nCols }, (_, i) => i).filter((c) => !pivotCols.includes(c));
  if (freeCols.length === 1) {
    const freeCol = freeCols[0];
    const vec: Rational[] = Array.from({ length: nCols }, () => makeRat(0));
    vec[freeCol] = makeRat(1);
    pivotCols.forEach((pc, pRow) => {
      vec[pc] = makeRat(-rows[pRow][freeCol].n, rows[pRow][freeCol].d);
    });

    let commonDen = 1;
    for (const v of vec) commonDen = lcmInt(commonDen, v.d);
    let ints = vec.map((v) => (v.n * commonDen) / v.d);
    if (ints[0] < 0) ints = ints.map((x) => -x);
    if (ints.every((x) => x > 0)) {
      let g = ints[0];
      for (let i = 1; i < ints.length; i++) g = gcdInt(g, ints[i]);
      ints = ints.map((x) => x / g);
      const rCoeffs = ints.slice(0, nr);
      const pCoeffs = ints.slice(nr);
      return {
        balanced: true,
        reactantCoeffs: rCoeffs,
        productCoeffs: pCoeffs,
        missingOnRight: {},
        missingOnLeft: {},
        message: `已自动配平为最小整数比：${rCoeffs.join(' : ')} → ${pCoeffs.join(' : ')}`,
      };
    }
  }

  const parts: string[] = [];
  if (Object.keys(missingOnRight).length > 0) {
    parts.push('右侧缺少 ' + Object.entries(missingOnRight).map(([k, v]) => `${v}×${k}`).join('、'));
  }
  if (Object.keys(missingOnLeft).length > 0) {
    parts.push('左侧缺少 ' + Object.entries(missingOnLeft).map(([k, v]) => `${v}×${k}`).join('、'));
  }
  return {
    balanced: false,
    reactantCoeffs: reactants.map(() => 1),
    productCoeffs: products.map(() => 1),
    missingOnRight,
    missingOnLeft,
    message: parts.length > 0 ? `原子不守恒：${parts.join('；')}` : '当前反应式存在多解或欠定，无法唯一配平',
  };
}

export interface SequentialReactionSplitResult {
  splitIndex: number;
  reactantCoeffs: number[];
  productCoeffs: number[];
  balanced: boolean;
  unmatchedElementTypes: number;
  missingAtomTotal: number;
  message: string;
}

/**
 * 顺序连接自动分组器：
 * 在严格保留用户选中先后顺序的前提下，遍历所有连续切分点 k ∈ [1, N-1]（前 k 个作反应物，后 N-k 个作产物），
 * 按「原子与电荷精确配平 > 元素种类完全匹配 > 原子差值最小 > 默认末项作产物」规则自动识别反应物与产物。
 */
export function inferSequentialReactionSplit(
  orderedGraphs: ChemGraph[]
): SequentialReactionSplitResult {
  const n = orderedGraphs.length;
  if (n < 2) {
    return {
      splitIndex: 1,
      reactantCoeffs: [1],
      productCoeffs: [],
      balanced: false,
      unmatchedElementTypes: 0,
      missingAtomTotal: 0,
      message: '至少需要选中 2 个分子才能顺序连接',
    };
  }

  const elemCounts = orderedGraphs.map(countGraphElements);
  let best: (SequentialReactionSplitResult & { coeffSum: number }) | null = null;

  for (let k = 1; k < n; k++) {
    const rGraphs = orderedGraphs.slice(0, k);
    const pGraphs = orderedGraphs.slice(k);
    const bal = balanceReactionEquation(rGraphs, pGraphs);

    const leftElems = new Set<string>();
    const rightElems = new Set<string>();
    for (let i = 0; i < k; i++) {
      for (const el of Object.keys(elemCounts[i].counts)) leftElems.add(el);
    }
    for (let i = k; i < n; i++) {
      for (const el of Object.keys(elemCounts[i].counts)) rightElems.add(el);
    }
    const allElems = new Set<string>([...leftElems, ...rightElems]);
    let unmatchedElementTypes = 0;
    for (const el of allElems) {
      if (!leftElems.has(el) || !rightElems.has(el)) unmatchedElementTypes++;
    }

    const missingAtomTotal =
      Object.values(bal.missingOnRight).reduce((a, b) => a + b, 0) +
      Object.values(bal.missingOnLeft).reduce((a, b) => a + b, 0);
    const coeffSum =
      bal.reactantCoeffs.reduce((a, b) => a + b, 0) +
      bal.productCoeffs.reduce((a, b) => a + b, 0);

    const cand = {
      splitIndex: k,
      reactantCoeffs: bal.reactantCoeffs,
      productCoeffs: bal.productCoeffs,
      balanced: bal.balanced,
      unmatchedElementTypes,
      missingAtomTotal,
      coeffSum,
      message: bal.message,
    };

    if (!best) {
      best = cand;
      continue;
    }

    let better = false;
    if (cand.balanced !== best.balanced) {
      better = cand.balanced;
    } else if (cand.balanced && best.balanced) {
      if (cand.coeffSum !== best.coeffSum) better = cand.coeffSum < best.coeffSum;
      else better = cand.splitIndex > best.splitIndex;
    } else {
      if (cand.unmatchedElementTypes !== best.unmatchedElementTypes) {
        better = cand.unmatchedElementTypes < best.unmatchedElementTypes;
      } else if (cand.missingAtomTotal !== best.missingAtomTotal) {
        better = cand.missingAtomTotal < best.missingAtomTotal;
      } else {
        better = cand.splitIndex > best.splitIndex;
      }
    }

    if (better) best = cand;
  }

  return {
    splitIndex: best!.splitIndex,
    reactantCoeffs: best!.reactantCoeffs,
    productCoeffs: best!.productCoeffs,
    balanced: best!.balanced,
    unmatchedElementTypes: best!.unmatchedElementTypes,
    missingAtomTotal: best!.missingAtomTotal,
    message: best!.message,
  };
}

export function exportAcsSvgLocal(graph: ChemGraph): string {
  const base =
    exportAcsSvgWasmSync(graph) ??
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"></svg>';
  const specialBonds = graph.bonds.filter((b) => b.bond_style === 'Dative' || b.bond_style === 'Dashed' || b.query_type);
  if (specialBonds.length === 0 || graph.atoms.length === 0) return base;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const a of graph.atoms) {
    minX = Math.min(minX, a.pos_2d[0]); maxX = Math.max(maxX, a.pos_2d[0]);
    minY = Math.min(minY, a.pos_2d[1]); maxY = Math.max(maxY, a.pos_2d[1]);
  }
  const spanX = maxX - minX, spanY = maxY - minY, pad = 42;
  const w = Math.max(60, spanX + pad * 2), h = Math.max(60, spanY + pad * 2);
  const ox = minX - (w - spanX) / 2, oy = minY - (h - spanY) / 2;
  const amap = new Map(graph.atoms.map((a) => [a.id, a]));
  let extra = '';
  for (const b of specialBonds) {
    const a1 = amap.get(b.from), a2 = amap.get(b.to);
    if (!a1 || !a2) continue;
    const x1 = a1.pos_2d[0] - ox, y1 = a1.pos_2d[1] - oy;
    const x2 = a2.pos_2d[0] - ox, y2 = a2.pos_2d[1] - oy;
    const len = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len, nx = -uy, ny = ux;
    if (b.bond_style === 'Dative') {
      const ah = 8, aw = 3.8, bx = x2 - ux * ah, by = y2 - uy * ah;
      extra += `<polygon points="${x2.toFixed(1)},${y2.toFixed(1)} ${(bx + nx * aw).toFixed(1)},${(by + ny * aw).toFixed(1)} ${(bx - nx * aw).toFixed(1)},${(by - ny * aw).toFixed(1)}" fill="#111827"/>`;
    } else {
      extra += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#111827" stroke-width="1.5" stroke-dasharray="3.5 2.8" stroke-linecap="round"/>`;
    }
  }
  return base.replace('</svg>', `${extra}</svg>`);
}

export function extractSmartSvgMetadata(svgText: string): ChemGraph | null {
  const m = svgText.match(/<metadata\s+id=["']carbene-graph["'][^>]*>([\s\S]*?)<\/metadata>/i);
  if (!m) return null;
  try {
    const decoded = m[1]
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    return JSON.parse(decoded) as ChemGraph;
  } catch {
    return null;
  }
}

export function exportLatexChemfigLocal(graph: ChemGraph): string {
  return exportLatexChemfigWasmSync(graph) ?? '% 空结构';
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let k = 0; k < 8; k++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function embedSmartPngLocal(pngBytes: Uint8Array, graphJson: string): Uint8Array {
  if (pngBytes.length < 20) throw new Error('无效 PNG 字节流');
  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  let offset = 8;
  let iendPos = -1;
  while (offset + 12 <= pngBytes.length) {
    const len = view.getUint32(offset, false);
    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );
    if (type === 'IEND') {
      iendPos = offset;
      break;
    }
    offset += 12 + len;
  }
  if (iendPos < 0) throw new Error('PNG 缺少 IEND 块');

  const enc = new TextEncoder();
  const kwBytes = enc.encode(SMART_PNG_KEYWORD);
  const jsonBytes = enc.encode(graphJson);
  const payload = new Uint8Array(kwBytes.length + 1 + jsonBytes.length);
  payload.set(kwBytes, 0);
  payload[kwBytes.length] = 0;
  payload.set(jsonBytes, kwBytes.length + 1);

  const typeBytes = enc.encode('tEXt');
  const crcInput = new Uint8Array(4 + payload.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(payload, 4);
  const crcVal = crc32(crcInput);

  const out = new Uint8Array(pngBytes.length + 12 + payload.length);
  out.set(pngBytes.subarray(0, iendPos), 0);
  const outView = new DataView(out.buffer);
  outView.setUint32(iendPos, payload.length, false);
  out.set(typeBytes, iendPos + 4);
  out.set(payload, iendPos + 8);
  outView.setUint32(iendPos + 8 + payload.length, crcVal, false);
  out.set(pngBytes.subarray(iendPos), iendPos + 12 + payload.length);
  return out;
}

export function extractSmartPngLocal(pngBytes: Uint8Array): ChemGraph | null {
  if (pngBytes.length < 20) return null;
  for (let i = 0; i < 8; i++) {
    if (pngBytes[i] !== PNG_SIG[i]) return null;
  }
  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  const dec = new TextDecoder();
  let offset = 8;
  while (offset + 12 <= pngBytes.length) {
    const len = view.getUint32(offset, false);
    if (offset + 12 + len > pngBytes.length) break;
    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );
    if (type === 'tEXt') {
      const data = pngBytes.subarray(offset + 8, offset + 8 + len);
      const nul = data.indexOf(0);
      if (nul > 0 && dec.decode(data.subarray(0, nul)) === SMART_PNG_KEYWORD) {
        try {
          return JSON.parse(dec.decode(data.subarray(nul + 1))) as ChemGraph;
        } catch {
          return null;
        }
      }
    }
    offset += 12 + len;
  }
  return null;
}

export function exportV2000Molfile(graph: ChemGraph, title = 'Carbene'): string {
  const nAtoms = graph.atoms.length;
  const nBonds = graph.bonds.length;
  const idTo1Based = new Map(graph.atoms.map((a, i) => [a.id, i + 1]));
  const lines: string[] = [
    title,
    '  Carbene',
    '',
    `${String(nAtoms).padStart(3)}${String(nBonds).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ];

  const bondOrderSumById = new Map<number, number>();
  const aromaticAtomIds = new Set<number>();
  for (const b of graph.bonds) {
    const ord = b.is_aromatic ? 1.5 : Math.max(1, b.order);
    bondOrderSumById.set(b.from, (bondOrderSumById.get(b.from) ?? 0) + ord);
    bondOrderSumById.set(b.to, (bondOrderSumById.get(b.to) ?? 0) + ord);
    if (b.is_aromatic) {
      aromaticAtomIds.add(b.from);
      aromaticAtomIds.add(b.to);
    }
  }
  const isSingletCarbeneAtom = (a: ChemGraph['atoms'][number]): boolean => {
    if (a.atomic_num !== 6 || a.formal_charge !== 0 || a.radical_electrons !== 0) return false;
    if (a.implicit_h !== 0 || a.lone_pairs < 1) return false;
    const sum = bondOrderSumById.get(a.id) ?? 0;
    return Math.abs(sum - 2) < 1e-3;
  };
  const computeV2000ValenceCode = (a: ChemGraph['atoms'][number]): number => {
    if (isSingletCarbeneAtom(a)) return 2;
    if (a.implicit_h !== 0 || a.radical_electrons !== 0) return 0;
    const sum = bondOrderSumById.get(a.id) ?? 0;
    // 裸单质/零价原子（如 Al、S、P、Fe 等 implicit_h=0 且无成键）：写 V2000 valence=15，避免 OCL 误补隐式氢（Al→AlH3, S→H2S）
    if (sum === 0 && a.formal_charge === 0) return 15;
    if (aromaticAtomIds.has(a.id) || sum <= 0) return 0;
    // 显式零氢但键级和低于 OCL 默认价态的欠配位原子（如未标自由基的 N+/O/C/P/S/卤素），显式锁死价态以阻止 OCL 凭空加氢
    const z = a.atomic_num;
    const fc = a.formal_charge;
    let minDefaultValence = 0;
    if (z === 5 || z === 13) minDefaultValence = Math.max(0, 3 - fc);
    else if (z === 6 || z === 14) minDefaultValence = Math.max(0, 4 - Math.abs(fc));
    else if (z === 7 || z === 15) minDefaultValence = Math.max(0, 3 + fc);
    else if (z === 8 || z === 16) minDefaultValence = Math.max(0, 2 + fc);
    else if (z === 9 || z === 17 || z === 35 || z === 53) minDefaultValence = Math.max(0, 1 + fc);
    if (minDefaultValence > 0 && sum < minDefaultValence - 1e-3) {
      return Math.max(1, Math.min(14, Math.round(sum)));
    }
    return 0;
  };

  for (const a of graph.atoms) {
    const isAnchor = a.atomic_num <= 0 && Boolean(a.r_group_label?.trimStart().startsWith('*'));
    const sym = (isAnchor ? '*' : elementByNum(a.atomic_num).symbol).padEnd(3, ' ');
    const x = a.pos_3d ? a.pos_3d[0] : (a.pos_2d[0] - 300) / 46;
    const y = a.pos_3d ? a.pos_3d[1] : -(a.pos_2d[1] - 240) / 46;
    const z = a.pos_3d ? a.pos_3d[2] : 0;
    const valCode = computeV2000ValenceCode(a);
    lines.push(
      `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${z.toFixed(4).padStart(10)} ${sym} 0  0  0  0  0${String(valCode).padStart(3)}  0  0  0  0  0  0`
    );
  }

  for (const b of graph.bonds) {
    const u = idTo1Based.get(b.from);
    const v = idTo1Based.get(b.to);
    if (!u || !v) continue;
    let molOrder = Math.max(1, Math.min(3, Math.round(b.order)));
    if (b.bond_style === 'Dative') molOrder = 9;
    else if (b.query_type === 'SingleDouble') molOrder = 5;
    else if (b.query_type === 'SingleAromatic') molOrder = 6;
    else if (b.query_type === 'DoubleAromatic') molOrder = 7;
    else if (b.query_type === 'Any') molOrder = 8;
    else if (b.is_aromatic) molOrder = 4;

    const stereo =
      b.stereo === 'Wedge'
        ? 1
        : b.stereo === 'Dash'
          ? 6
          : b.stereo === 'Wavy' || b.stereo === 'Either'
            ? 4
            : b.stereo === 'DoubleEither'
              ? 3
              : 0;
    lines.push(`${String(u).padStart(3)}${String(v).padStart(3)}${String(molOrder).padStart(3)}${String(stereo).padStart(3)}  0  0  0`);
  }

  const charged = graph.atoms
    .map((a, i) => ({ idx: i + 1, fc: a.formal_charge }))
    .filter((c) => c.fc !== 0);
  for (let i = 0; i < charged.length; i += 8) {
    const chunk = charged.slice(i, i + 8);
    const pairs = chunk.map((c) => `${String(c.idx).padStart(4)}${String(c.fc).padStart(4)}`).join('');
    lines.push(`M  CHG${String(chunk.length).padStart(3)}${pairs}`);
  }
  const radicals = graph.atoms
    .map((a, i) => ({
      idx: i + 1,
      radCode:
        a.radical_electrons === 1
          ? 2
          : a.radical_electrons >= 2
            ? 3
            : isSingletCarbeneAtom(a)
              ? 1
              : 0,
    }))
    .filter((r) => r.radCode > 0);
  for (let i = 0; i < radicals.length; i += 8) {
    const chunk = radicals.slice(i, i + 8);
    const pairs = chunk.map((r) => `${String(r.idx).padStart(4)}${String(r.radCode).padStart(4)}`).join('');
    lines.push(`M  RAD${String(chunk.length).padStart(3)}${pairs}`);
  }
  const isotopes = graph.atoms.map((a, i) => ({ idx: i + 1, iso: a.isotope ?? 0 })).filter((x) => x.iso > 0);
  for (let i = 0; i < isotopes.length; i += 8) {
    const chunk = isotopes.slice(i, i + 8);
    lines.push(`M  ISO${String(chunk.length).padStart(3)}${chunk.map((x) => `${String(x.idx).padStart(4)}${String(x.iso).padStart(4)}`).join('')}`);
  }
  lines.push('M  END');
  return lines.join('\n');
}

export function parseV2000MolfileLocal(content: string, id: string): [string, ChemGraph] {
  const res = parseMolfileV2000WasmSync(content, id);
  if (!res) throw new Error('WASM Molfile parser not initialized');
  const [title, graph] = res;
  // Preserve TS-only V2000 bond semantics (rawOrder 4..9: aromatic, query types, dative bonds).
  const lines = content.split(/\r?\n/);
  const countsIdx = lines.findIndex((l, i) => i >= 3 && l.includes('V2000'));
  if (countsIdx >= 0) {
    const nAtoms = parseInt(lines[countsIdx].slice(0, 3).trim(), 10) || 0;
    const nBonds = parseInt(lines[countsIdx].slice(3, 6).trim(), 10) || 0;
    const dativeBonds: Array<{ id: number; donor_atom_id: number; acceptor_atom_id: number; donated_electrons: number }> = [];
    for (let j = 0; j < nBonds; j++) {
      const line = lines[countsIdx + 1 + nAtoms + j] || '';
      const rawOrder = parseInt(line.slice(6, 9).trim(), 10) || 1;
      const bond = graph.bonds[j];
      if (!bond) continue;
      if (rawOrder === 4) {
        bond.is_aromatic = true;
      } else if (rawOrder === 5) {
        bond.query_type = 'SingleDouble';
      } else if (rawOrder === 6) {
        bond.query_type = 'SingleAromatic';
      } else if (rawOrder === 7) {
        bond.query_type = 'DoubleAromatic';
      } else if (rawOrder === 8) {
        bond.query_type = 'Any';
      } else if (rawOrder === 9) {
        bond.bond_style = 'Dative';
        dativeBonds.push({
          id: dativeBonds.length + 1,
          donor_atom_id: bond.from,
          acceptor_atom_id: bond.to,
          donated_electrons: 2,
        });
      }
    }
    if (dativeBonds.length > 0) {
      graph.coordination = { dative_bonds: dativeBonds, multicenter_groups: [] };
    }
  }
  return [title, graph];
}

export function parseMultiSdfLocal(content: string): SdfBatchRow[] {
  return parseSdfBatchWasmSync(content) ?? [];
}

export interface MultistepCascadeStep {
  stepIndex: number;
  edgeId: string;
  stepLabel: string;
  reagentsText: string;
  yieldPercent: number;
  limitingTitle: string;
  limitingMmol: number;
  limitingMassG: number;
  productTitle: string;
  productMmol: number;
  productMassG: number;
  estimatedSolventMl: number;
  cumulativeYieldPercent: number;
}

export interface MultistepCascadePlan {
  steps: MultistepCascadeStep[];
  overallYieldPercent: number;
  totalSolventMl: number;
  finalProductTitle: string;
  finalProductMassG: number;
  finalProductMmol: number;
}

/**
 * 多步合成链与 ELN 实验单物料联动级联换算：
 * 按拓扑顺序根据每步收率自动折算下游步骤的可用摩尔数、限制性试剂投料质量、理论产出与推荐溶剂体积（默认 0.25 M）。
 */
export function computeMultistepCascadePlan(
  doc: CanvasDocument,
  defaultMolarityM = 0.25
): MultistepCascadePlan {
  const recomputed = recomputeStoichDagLocal(doc);
  const nodeMap = new Map(recomputed.nodes.map((n) => [n.id, n]));
  const producedMmol = new Map<string, number>();
  const producedCumYield = new Map<string, number>();
  const steps: MultistepCascadeStep[] = [];
  let totalSolventMl = 0;

  for (let i = 0; i < recomputed.edges.length; i++) {
    const edge = recomputed.edges[i];
    const limEntry = edge.reactants.find((r) => r.is_limiting) ?? edge.reactants[0];
    if (!limEntry) continue;
    const limNode = nodeMap.get(limEntry.node_id);
    const limMw = limNode ? computeSummary(limNode.graph).mol_weight : 100;

    // 若该限制性试剂来自上一步产物，则自动沿用上游折算后的真实摩尔数与累计收率；独立反应不跨链路累乘
    const inheritedMmol = producedMmol.get(limEntry.node_id);
    const inheritedYield = edge.reactants
      .map((r) => producedCumYield.get(r.node_id))
      .find((y): y is number => y !== undefined);
    const limMmol =
      inheritedMmol !== undefined
        ? inheritedMmol
        : limEntry.moles_mmol > 0
          ? limEntry.moles_mmol
          : limEntry.mass_g && limMw > 0
            ? (limEntry.mass_g / limMw) * 1000
            : 10.0;
    const limMassG = Math.round(((limMmol * limMw) / 1000) * 1000) / 1000;

    const yieldFrac = Math.max(0.01, Math.min(1.0, (edge.yield_percent || 85) / 100));
    const stepCumYield = (inheritedYield ?? 1.0) * yieldFrac;

    const mainProd = edge.products[0];
    const prodNode = mainProd ? nodeMap.get(mainProd.node_id) : undefined;
    const prodMw = prodNode ? computeSummary(prodNode.graph).mol_weight : limMw;
    const stoichRatio = (mainProd?.coeff ?? 1) / Math.max(1e-6, limEntry.coeff || 1);
    const prodMmol = Math.round(limMmol * stoichRatio * yieldFrac * 1000) / 1000;
    const prodMassG = Math.round(((prodMmol * prodMw) / 1000) * 1000) / 1000;

    if (mainProd) {
      producedMmol.set(mainProd.node_id, prodMmol);
      producedCumYield.set(mainProd.node_id, stepCumYield);
    }

    // 推荐反应溶剂体积：n (mmol) / C (mol/L) = V (mL)
    const solventMl = Math.round((limMmol / Math.max(0.05, defaultMolarityM)) * 10) / 10;
    totalSolventMl += solventMl;

    steps.push({
      stepIndex: i + 1,
      edgeId: edge.id,
      stepLabel: edge.step_label || `Step ${i + 1}`,
      reagentsText: edge.reagents_text || '-',
      yieldPercent: Math.round(yieldFrac * 1000) / 10,
      limitingTitle: limNode?.title || limEntry.node_id,
      limitingMmol: Math.round(limMmol * 1000) / 1000,
      limitingMassG: limMassG,
      productTitle: prodNode?.title || mainProd?.node_id || '主产物',
      productMmol: prodMmol,
      productMassG: prodMassG,
      estimatedSolventMl: solventMl,
      cumulativeYieldPercent: Math.round(stepCumYield * 1000) / 10,
    });
  }

  const last = steps[steps.length - 1];
  return {
    steps,
    overallYieldPercent: last ? last.cumulativeYieldPercent : 0,
    totalSolventMl: Math.round(totalSolventMl * 10) / 10,
    finalProductTitle: last?.productTitle || '无产物',
    finalProductMassG: last?.productMassG || 0,
    finalProductMmol: last?.productMmol || 0,
  };
}

/** 一键导出多步连续合成 ELN 实验记录单（Markdown，含全链级联物料与溶剂总预算） */
export function generateMultistepElnMarkdown(doc: CanvasDocument, defaultMolarityM = 0.25): string {
  const plan = computeMultistepCascadePlan(doc, defaultMolarityM);
  const lines: string[] = [
    `# Carbene 多步连续合成 ELN 实验记录单 — ${doc.title || '未命名路线'}`,
    '',
    `- **路线总步数**：${plan.steps.length} 步`,
    `- **总收率（级联累乘）**：${plan.overallYieldPercent.toFixed(1)}%`,
    `- **最终产物预计产出**：${plan.finalProductTitle} — ${plan.finalProductMassG.toFixed(3)} g (${plan.finalProductMmol.toFixed(2)} mmol)`,
    `- **全链预估溶剂总用量（按 ${defaultMolarityM} M 计）**：${plan.totalSolventMl.toFixed(1)} mL`,
    '',
    '## 分步级联投料与收率折算表',
    '',
    '| 步骤 | 反应/试剂 | 限量底物 | 投料量 (g / mmol) | 目标主产物 | 预计产出 (g / mmol) | 单步收率 | 累计收率 | 推荐溶剂 (mL) |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | ---: | ---: | ---: |',
  ];
  for (const s of plan.steps) {
    lines.push(
      `| Step ${s.stepIndex} (${s.stepLabel}) | ${s.reagentsText} | ${s.limitingTitle} | ${s.limitingMassG.toFixed(3)} g / ${s.limitingMmol.toFixed(2)} mmol | ${s.productTitle} | ${s.productMassG.toFixed(3)} g / ${s.productMmol.toFixed(2)} mmol | ${s.yieldPercent.toFixed(1)}% | ${s.cumulativeYieldPercent.toFixed(1)}% | ${s.estimatedSolventMl.toFixed(1)} mL |`
    );
  }
  const ver = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0-rc.1';
  lines.push('', `> 由 Carbene v${ver} 多步合成级联引擎自动生成。`);
  return lines.join('\n');
}
