/**
 * 通用有机反应图重写引擎（零分子式/SMILES 硬编码）：
 * 基于分子图拓扑子结构识别（官能团、杂化、芳香环、α-H、邻对位 EWG、路易斯酸/碱/金属催化中心），
 * 执行真实断键/成键图重写，并调用 Rust WASM 键能/熵变与 BEP 动力学估算 ΔG / ΔG‡。
 */
import { refineLocal2DGeometry } from '../editor2d/geometry';
import { generateSystematicNameOffline } from './iupacEngine';
import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import { estimateKineticBarrierBep } from './propertyReactivityEngine';
import { estimateReactionDeltaGLocal } from './thermoLite';
import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from './types';
import type { SandboxDeductionResult, SandboxReactionConditions } from './universalReactionSandbox';

type Adj = Map<number, Array<{ to: number; bond: BondEdge }>>;

function buildAdj(g: ChemGraph): { atomMap: Map<number, AtomNode>; adj: Adj } {
  const atomMap = new Map(g.atoms.map((a) => [a.id, a]));
  const adj: Adj = new Map();
  for (const a of g.atoms) adj.set(a.id, []);
  for (const b of g.bonds) {
    adj.get(b.from)?.push({ to: b.to, bond: b });
    adj.get(b.to)?.push({ to: b.from, bond: b });
  }
  return { atomMap, adj };
}

function getAromaticAtomIds(g: ChemGraph, atomMap: Map<number, AtomNode>, adj: Adj): Set<number> {
  const out = new Set<number>();
  for (const a of g.atoms) {
    if (a.is_aromatic || (adj.get(a.id) ?? []).some((e) => e.bond.is_aromatic)) out.add(a.id);
  }
  // 兼容 Kekulé 苯环（6 元交替单双键碳环，即使 is_aromatic 未置位）
  const isSp2C = (id: number) => {
    const a = atomMap.get(id);
    return a?.atomic_num === 6 && (adj.get(id) ?? []).some((e) => e.bond.order === 2 && atomMap.get(e.to)?.atomic_num === 6);
  };
  for (const a of g.atoms) {
    if (out.has(a.id) || !isSp2C(a.id)) continue;
    const stack: Array<{ id: number; path: number[] }> = [{ id: a.id, path: [a.id] }];
    while (stack.length) {
      const { id, path } = stack.pop()!;
      for (const nb of adj.get(id) ?? []) {
        if (nb.to === a.id && path.length === 6) {
          for (const pid of path) out.add(pid);
          break;
        }
        if (path.length < 6 && !path.includes(nb.to) && isSp2C(nb.to)) {
          stack.push({ id: nb.to, path: [...path, nb.to] });
        }
      }
      if (out.has(a.id)) break;
    }
  }
  return out;
}

function sysTitle(g: ChemGraph, fallback: string): string {
  try {
    const s = generateSystematicNameOffline(g);
    if (s.nameEn && s.nameEn !== 'inorganic species' && s.nameEn !== 'Empty' && s.nameZh) return s.nameZh;
  } catch { /* fallback */ }
  return fallback;
}

function finalizeGraph(g: ChemGraph): ChemGraph {
  const analyzed = analyzeGraphLocal(g, false).graph;
  try { refineLocal2DGeometry(analyzed); } catch { /* keep coords */ }
  return analyzed;
}

const EMPTY_OVERLAYS = { partial_charges: [], charge_source: 'GasteigerL1' as const, fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] };

function makeMol(id: string, atoms: Array<[number, number, number, number, number?, number?]>, bonds: Array<[number, number, number]>): ChemGraph {
  return analyzeGraphLocal({
    id, revision: 1,
    atoms: atoms.map(([aid, z, x, y, ih = 0, fc = 0]) => ({ id: aid, atomic_num: z, formal_charge: fc, lone_pairs: 0, radical_electrons: 0, implicit_h: ih, pos_2d: [x, y], pos_3d: null })),
    bonds: bonds.map(([u, v, order], i) => ({ id: i + 1, from: u, to: v, order, stereo: 'None' })),
    overlays: { ...EMPTY_OVERLAYS },
  }, false).graph;
}

function splitComponents(g: ChemGraph): ChemGraph[] {
  const { atomMap, adj } = buildAdj(g);
  const visited = new Set<number>();
  const out: ChemGraph[] = [];
  for (const a of g.atoms) {
    if (visited.has(a.id)) continue;
    const compIds = new Set<number>();
    const q = [a.id];
    visited.add(a.id);
    while (q.length) {
      const cur = q.shift()!;
      compIds.add(cur);
      for (const nb of adj.get(cur) ?? []) {
        if (!visited.has(nb.to)) { visited.add(nb.to); q.push(nb.to); }
      }
    }
    const subAtoms = [...compIds].map((id) => ({ ...atomMap.get(id)! }));
    const subBonds = g.bonds.filter((b) => compIds.has(b.from) && compIds.has(b.to)).map((b) => ({ ...b }));
    out.push(finalizeGraph({ id: `${g.id}_c${out.length}`, revision: 1, atoms: subAtoms, bonds: subBonds, overlays: { ...EMPTY_OVERLAYS } }));
  }
  return out;
}

function mergeTwo(g1: ChemGraph, g2: ChemGraph, dx = 180) {
  const merged = cloneGraph(g1);
  let nextAtomId = Math.max(0, ...merged.atoms.map((a) => a.id)) + 1;
  let nextBondId = Math.max(0, ...merged.bonds.map((b) => b.id)) + 1;
  const map2 = new Map<number, number>();
  for (const a of g2.atoms) {
    const nid = nextAtomId++;
    map2.set(a.id, nid);
    merged.atoms.push({ ...a, id: nid, pos_2d: [a.pos_2d[0] + dx, a.pos_2d[1]] });
  }
  for (const b of g2.bonds) merged.bonds.push({ ...b, id: nextBondId++, from: map2.get(b.from)!, to: map2.get(b.to)! });
  return { merged, map2, nextAtomId, nextBondId };
}

function isHeavyAtomConserved(rSpecs: Array<{ graph: ChemGraph; coeff: number }>, pSpecs: Array<{ graph: ChemGraph; coeff: number }>): boolean {
  const cnt = (specs: Array<{ graph: ChemGraph; coeff: number }>) => {
    const m = new Map<number, number>();
    for (const s of specs) for (const a of s.graph.atoms) m.set(a.atomic_num, (m.get(a.atomic_num) ?? 0) + s.coeff);
    return m;
  };
  const rm = cnt(rSpecs), pm = cnt(pSpecs);
  if (rm.size !== pm.size) return false;
  for (const [z, v] of rm) if (pm.get(z) !== v) return false;
  return true;
}

function buildResult(opts: {
  reactants: CanvasNode[];
  catalysts?: CanvasNode[];
  products: Array<{ key: string; title: string; notes: string; graph: ChemGraph }>;
  title: string;
  summary: string;
  reactionClass: string;
  stepLabel: string;
  reagentsText: string;
  yieldPercent: number;
  cond: SandboxReactionConditions;
  fallbackDeltaG: number;
  reactantCoeffs?: number[];
}): SandboxDeductionResult {
  const rSpecs = opts.reactants.map((n, i) => ({ graph: n.graph, coeff: opts.reactantCoeffs?.[i] ?? 1 }));
  const pSpecs = opts.products.map((p) => ({ graph: p.graph, coeff: 1 }));
  const conserved = isHeavyAtomConserved(rSpecs, pSpecs);
  const thermo = conserved ? estimateReactionDeltaGLocal(rSpecs, pSpecs, opts.cond.tempK, opts.cond.pressureBar) : null;
  const rawDg = thermo?.reliableDeltaGKjMol ?? null;
  const deltaG = rawDg !== null && Math.abs(rawDg) < 400 ? rawDg : opts.fallbackDeltaG;
  const kin = estimateKineticBarrierBep(opts.reactionClass, deltaG, opts.cond.tempK);
  const catRefs = (opts.catalysts ?? []).map((c) => `existing:${c.id}`);
  return {
    matched: true, stage2Resolved: true, funnelStage: 'Stage 2C',
    reactionClass: opts.reactionClass, title: opts.title, summary: opts.summary,
    deltaGKjMol: Math.round(deltaG * 10) / 10, deltaGDaggerKjMol: Math.round(kin.deltaGDaggerKjMol * 10) / 10,
    halfLifeLabel: kin.halfLifeLabel, conditionsUsed: opts.cond,
    newNodes: opts.products.map((p) => ({ tempKey: p.key, title: p.title, notes: p.notes, graph: p.graph })),
    newEdges: [{
      reactantRefs: opts.reactants.map((n) => `existing:${n.id}`), productRefs: opts.products.map((p) => `new:${p.key}`),
      catalystRefs: catRefs.length > 0 ? catRefs : undefined, reactantCoeffs: opts.reactantCoeffs,
      reagentsText: opts.reagentsText, stepLabel: opts.stepLabel, yieldPercent: opts.yieldPercent, arrowKind: 'forward',
    }],
  };
}

// --- 通用官能团图探测器 ---

function findKetoneOrAldehyde(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  for (const a of g.atoms) {
    if (a.atomic_num !== 6) continue;
    const nbs = adj.get(a.id) ?? [];
    const oEdge = nbs.find((nb) => nb.bond.order === 2 && atomMap.get(nb.to)?.atomic_num === 8);
    if (!oEdge) continue;
    const others = nbs.filter((nb) => nb.to !== oEdge.to);
    if (others.some((nb) => atomMap.get(nb.to)?.atomic_num !== 6)) continue;
    const alphaCIds = others.filter((nb) => nb.bond.order === 1 && atomMap.get(nb.to)?.atomic_num === 6).map((nb) => nb.to);
    return { cId: a.id, oId: oEdge.to, oBondId: oEdge.bond.id, alphaCIds };
  }
  return null;
}

function findEsterSite(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  for (const a of g.atoms) {
    if (a.atomic_num !== 6) continue;
    const nbs = adj.get(a.id) ?? [];
    const oCarb = nbs.find((nb) => nb.bond.order === 2 && atomMap.get(nb.to)?.atomic_num === 8);
    const oEster = nbs.find((nb) => {
      if (nb.bond.order !== 1) return false;
      const o = atomMap.get(nb.to);
      return o?.atomic_num === 8 && (o.implicit_h ?? 0) === 0 && (adj.get(o.id) ?? []).some((x) => x.to !== a.id && atomMap.get(x.to)?.atomic_num === 6);
    });
    if (!oCarb || !oEster) continue;
    const alphaCIds = nbs.filter((nb) => nb.to !== oCarb.to && nb.to !== oEster.to && nb.bond.order === 1 && atomMap.get(nb.to)?.atomic_num === 6).map((nb) => nb.to);
    return { cId: a.id, oCarbId: oCarb.to, oEsterId: oEster.to, esterBondId: oEster.bond.id, alphaCIds };
  }
  return null;
}

function findAcylHalide(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  for (const a of g.atoms) {
    if (a.atomic_num !== 6) continue;
    const nbs = adj.get(a.id) ?? [];
    const hasO = nbs.some((nb) => nb.bond.order === 2 && atomMap.get(nb.to)?.atomic_num === 8);
    const xEdge = nbs.find((nb) => nb.bond.order === 1 && [17, 35].includes(atomMap.get(nb.to)?.atomic_num ?? 0));
    if (hasO && xEdge) return { cId: a.id, xId: xEdge.to, xZ: atomMap.get(xEdge.to)!.atomic_num, xBondId: xEdge.bond.id };
  }
  return null;
}

function isLewisAcidMX3(g: ChemGraph): boolean {
  return g.atoms.length === 4 && g.atoms.some((a) => a.atomic_num === 13 || a.atomic_num === 26) && g.atoms.filter((a) => [17, 35].includes(a.atomic_num)).length === 3;
}

function isBronstedAcidCatalyst(g: ChemGraph): boolean {
  return g.atoms.some((a) => (a.implicit_h ?? 0) > 0) && g.atoms.some((a) => [15, 16, 17].includes(a.atomic_num)) && (g.atoms.some((a) => a.atomic_num === 8) || g.atoms.length === 1);
}

function isCarboxylicAcidGraph(g: ChemGraph): boolean {
  const { atomMap, adj } = buildAdj(g);
  return g.atoms.some((a) => {
    if (a.atomic_num !== 6) return false;
    const nbs = adj.get(a.id) ?? [];
    return nbs.some((nb) => nb.bond.order === 2 && atomMap.get(nb.to)?.atomic_num === 8) &&
      nbs.some((nb) => nb.bond.order === 1 && atomMap.get(nb.to)?.atomic_num === 8 && (atomMap.get(nb.to)?.implicit_h ?? 0) === 1);
  });
}

function isAlkoxideOrHydroxideBase(g: ChemGraph): { oId: number; metalZ: number | null; isHydroxide: boolean; isStrongBase: boolean } | null {
  const metal = g.atoms.find((a) => [3, 11, 19].includes(a.atomic_num));
  const oAtom = g.atoms.find((a) => a.atomic_num === 8 && a.formal_charge === -1);
  if (!oAtom) return null;
  const { adj, atomMap } = buildAdj(g);
  const nbs = adj.get(oAtom.id) ?? [];
  const isHydroxide = nbs.length === 0 && (oAtom.implicit_h ?? 0) === 1;
  const nb = nbs.length === 1 ? atomMap.get(nbs[0].to) : undefined;
  const isStrongBase = isHydroxide || Boolean(nb && nb.atomic_num === 6 && !(adj.get(nb.id) ?? []).some((e) => e.bond.order >= 2 && [7, 8, 16].includes(atomMap.get(e.to)?.atomic_num ?? 0)));
  return { oId: oAtom.id, metalZ: metal?.atomic_num ?? null, isHydroxide, isStrongBase };
}

function findPhosphorusYlide(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  const arom = getAromaticAtomIds(g, atomMap, adj);
  for (const a of g.atoms) {
    if (a.atomic_num !== 15) continue;
    const nbs = adj.get(a.id) ?? [];
    if (nbs.length < 4) continue;
    const yl = nbs.find((nb) => {
      const c = atomMap.get(nb.to);
      return c && c.atomic_num === 6 && !arom.has(c.id) && (nb.bond.order === 2 || (a.formal_charge === 1 && c.formal_charge === -1));
    });
    if (yl) return { pId: a.id, cId: yl.to, pcBondId: yl.bond.id };
  }
  return null;
}

function findPeroxyAcid(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  const isCarb = (id: number) => atomMap.get(id)?.atomic_num === 6 && (adj.get(id) ?? []).some((nb) => nb.bond.order === 2 && atomMap.get(nb.to)?.atomic_num === 8);
  for (const b of g.bonds) {
    if (b.order !== 1) continue;
    const a1 = atomMap.get(b.from), a2 = atomMap.get(b.to);
    if (a1?.atomic_num !== 8 || a2?.atomic_num !== 8) continue;
    if ((adj.get(a1.id) ?? []).length === 1 && (a1.implicit_h ?? 0) >= 1 && (adj.get(a2.id) ?? []).some((nb) => isCarb(nb.to))) return { oTermId: a1.id, oInnerId: a2.id, ooBondId: b.id };
    if ((adj.get(a2.id) ?? []).length === 1 && (a2.implicit_h ?? 0) >= 1 && (adj.get(a1.id) ?? []).some((nb) => isCarb(nb.to))) return { oTermId: a2.id, oInnerId: a1.id, ooBondId: b.id };
  }
  return null;
}

function findAlkeneCC(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  const arom = getAromaticAtomIds(g, atomMap, adj);
  for (const b of g.bonds) {
    if (b.order !== 2 || b.is_aromatic) continue;
    const c1 = atomMap.get(b.from), c2 = atomMap.get(b.to);
    if (!c1 || !c2 || c1.atomic_num !== 6 || c2.atomic_num !== 6 || arom.has(c1.id) || arom.has(c2.id)) continue;
    const deg1 = (adj.get(c1.id) ?? []).filter((nb) => atomMap.get(nb.to)?.atomic_num === 6).length;
    const deg2 = (adj.get(c2.id) ?? []).filter((nb) => atomMap.get(nb.to)?.atomic_num === 6).length;
    return { c1, c2, bond: b, deg1, deg2 };
  }
  return null;
}

function findEnoneBeta(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  const arom = getAromaticAtomIds(g, atomMap, adj);
  for (const a of g.atoms) {
    if (a.atomic_num !== 6 || arom.has(a.id)) continue;
    const nbs = adj.get(a.id) ?? [];
    if (!nbs.some((nb) => nb.bond.order === 2 && atomMap.get(nb.to)?.atomic_num === 8)) continue;
    for (const nb of nbs) {
      if (nb.bond.order !== 1) continue;
      const cA = atomMap.get(nb.to);
      if (!cA || cA.atomic_num !== 6 || arom.has(cA.id)) continue;
      const db = (adj.get(cA.id) ?? []).find((x) => x.bond.order === 2 && !x.bond.is_aromatic && atomMap.get(x.to)?.atomic_num === 6 && !arom.has(x.to));
      if (db) return { cAlpha: cA.id, cBeta: db.to, ccBondId: db.bond.id };
    }
  }
  return null;
}

function findActiveMethylene(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  const arom = getAromaticAtomIds(g, atomMap, adj);
  for (const a of g.atoms) {
    if (a.atomic_num !== 6 || arom.has(a.id) || (a.implicit_h ?? 0) < 1) continue;
    let ewg = 0;
    for (const nb of adj.get(a.id) ?? []) {
      const t = atomMap.get(nb.to);
      if (!t) continue;
      const tNbs = adj.get(t.id) ?? [];
      if (t.atomic_num === 6 && tNbs.some((x) => (x.bond.order === 2 && atomMap.get(x.to)?.atomic_num === 8) || (x.bond.order === 3 && atomMap.get(x.to)?.atomic_num === 7))) ewg++;
      else if (t.atomic_num === 7 && tNbs.some((x) => atomMap.get(x.to)?.atomic_num === 8)) ewg++;
    }
    if (ewg >= 2) return { cId: a.id };
  }
  return null;
}

function findActivatedArylHalideSNAr(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  const arom = getAromaticAtomIds(g, atomMap, adj);
  for (const a of g.atoms) {
    if (a.atomic_num !== 6 || !arom.has(a.id)) continue;
    const xEdge = (adj.get(a.id) ?? []).find((nb) => nb.bond.order === 1 && [9, 17, 35].includes(atomMap.get(nb.to)?.atomic_num ?? 0));
    if (!xEdge) continue;
    const dist = new Map<number, number>([[a.id, 0]]);
    const q = [a.id];
    let hasEwg = false;
    while (q.length) {
      const cur = q.shift()!;
      const d = dist.get(cur)!;
      if (d > 3) continue;
      for (const nb of adj.get(cur) ?? []) {
        const t = atomMap.get(nb.to);
        if (!t) continue;
        if (arom.has(t.id) && t.atomic_num === 6 && !dist.has(t.id)) { dist.set(t.id, d + 1); q.push(t.id); }
        else if ((d === 1 || d === 3) && !arom.has(t.id)) {
          const tNbs = adj.get(t.id) ?? [];
          if ((t.atomic_num === 7 && tNbs.filter((x) => atomMap.get(x.to)?.atomic_num === 8).length >= 2) ||
              (t.atomic_num === 6 && tNbs.some((x) => (x.bond.order === 3 && atomMap.get(x.to)?.atomic_num === 7) || (x.bond.order === 2 && atomMap.get(x.to)?.atomic_num === 8)))) {
            hasEwg = true;
          }
        }
      }
    }
    if (hasEwg) return { cId: a.id, xId: xEdge.to, xZ: atomMap.get(xEdge.to)!.atomic_num, xBondId: xEdge.bond.id };
  }
  return null;
}

function findArylOrVinylHalide(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  const arom = getAromaticAtomIds(g, atomMap, adj);
  for (const a of g.atoms) {
    if (a.atomic_num !== 6) continue;
    const nbs = adj.get(a.id) ?? [];
    const isSp2 = arom.has(a.id) || nbs.some((nb) => nb.bond.order === 2 && atomMap.get(nb.to)?.atomic_num === 6);
    if (!isSp2) continue;
    const xEdge = nbs.find((nb) => nb.bond.order === 1 && [17, 35, 53].includes(atomMap.get(nb.to)?.atomic_num ?? 0));
    if (xEdge) return { cId: a.id, xId: xEdge.to, xZ: atomMap.get(xEdge.to)!.atomic_num, xBondId: xEdge.bond.id };
  }
  return null;
}

function findBoronicAcid(g: ChemGraph) {
  const { atomMap, adj } = buildAdj(g);
  for (const a of g.atoms) {
    if (a.atomic_num !== 5) continue;
    const nbs = adj.get(a.id) ?? [];
    const oCount = nbs.filter((nb) => atomMap.get(nb.to)?.atomic_num === 8).length;
    const cEdge = nbs.find((nb) => atomMap.get(nb.to)?.atomic_num === 6);
    if (oCount >= 2 && cEdge) return { cId: cEdge.to, bId: a.id, cbBondId: cEdge.bond.id };
  }
  return null;
}

// --- 主分发函数 ---

export function tryOrganicGraphReactionRules(
  nodes: CanvasNode[],
  cond: SandboxReactionConditions
): SandboxDeductionResult | null {
  if (nodes.length < 2 || nodes.length > 4) return null;
  const catStr = (cond.catalyst ?? '').toLowerCase();

  // 1. Suzuki-Miyaura 交叉偶联（芳基/烯基卤代物 + 硼酸/酯 + Pd + 碱）
  {
    const pdNode = nodes.find((n) => n.graph.atoms.some((a) => a.atomic_num === 46));
    const hasPd = Boolean(pdNode) || /\bpd\b|钯/.test(catStr);
    const baseNode = nodes.find((n) => isAlkoxideOrHydroxideBase(n.graph) !== null);
    const halNode = nodes.find((n) => n !== pdNode && n !== baseNode && findArylOrVinylHalide(n.graph) !== null);
    const borNode = nodes.find((n) => n !== pdNode && n !== baseNode && n !== halNode && findBoronicAcid(n.graph) !== null);
    if (hasPd && halNode && borNode) {
      const hal = findArylOrVinylHalide(halNode.graph)!;
      const bor = findBoronicAcid(borNode.graph)!;
      const { merged, map2, nextBondId } = mergeTwo(halNode.graph, borNode.graph);
      const c2 = map2.get(bor.cId)!, b2 = map2.get(bor.bId)!;
      merged.bonds = merged.bonds.filter((b) => b.id !== hal.xBondId && !((b.from === c2 && b.to === b2) || (b.from === b2 && b.to === c2)));
      merged.bonds.push({ id: nextBondId, from: hal.cId, to: c2, order: 1, stereo: 'None' });
      const coupled = splitComponents(merged).find((c) => c.atoms.some((a) => a.atomic_num === 6));
      if (!coupled) return null;
      const f = computeSummary(coupled).formula;
      const boric = makeMol('boric_by', [[1, 5, 0, 0, 0], [2, 8, 30, 0, 1], [3, 8, -15, 26, 1], [4, 8, -15, -26, 1]], [[1, 2, 1], [1, 3, 1], [1, 4, 1]]);
      return buildResult({
        reactants: baseNode ? [halNode, borNode, baseNode] : [halNode, borNode],
        catalysts: pdNode ? [pdNode] : [],
        products: [
          { key: 'prod_suzuki', title: `${sysTitle(coupled, 'Suzuki 偶联产物')} (${f})`, notes: 'Pd(0) 催化交叉偶联产物', graph: coupled },
          { key: 'prod_borate', title: '硼酸/卤盐副产物 (H₃BO₃)', notes: '硼酸基团经碱活化转金属副产物', graph: boric },
        ],
        title: `Suzuki–Miyaura 交叉偶联（${halNode.title} + ${borNode.title} → ${f}）`,
        summary: `在钯催化与碱促进下，「${halNode.title}」的 sp² C–X 键经氧化加成、转金属与还原消除，与「${borNode.title}」构建 C–C 键得到「${sysTitle(coupled, f)}」。`,
        reactionClass: 'suzuki_cross_coupling', stepLabel: 'Suzuki 交叉偶联', reagentsText: 'Pd(0) 催化, 碱, Δ', yieldPercent: 88, cond, fallbackDeltaG: -82.0,
      });
    }
  }

  // 2. Friedel-Crafts 酰基化（芳烃 + 酰氯/酰溴 + AlCl3/FeCl3）
  {
    const laNode = nodes.find((n) => isLewisAcidMX3(n.graph));
    const hasLa = Boolean(laNode) || /alcl|fecl|febr|三氯化铝|三氯化铁|三溴化铁/.test(catStr);
    const acylNode = nodes.find((n) => n !== laNode && findAcylHalide(n.graph) !== null);
    const areneNode = nodes.find((n) => {
      if (n === laNode || n === acylNode) return false;
      const { atomMap, adj } = buildAdj(n.graph);
      const arom = getAromaticAtomIds(n.graph, atomMap, adj);
      return n.graph.atoms.some((a) => arom.has(a.id) && a.atomic_num === 6 && (a.implicit_h ?? 0) >= 1);
    });
    if (hasLa && acylNode && areneNode) {
      const acyl = findAcylHalide(acylNode.graph)!;
      const { atomMap, adj } = buildAdj(areneNode.graph);
      const arom = getAromaticAtomIds(areneNode.graph, atomMap, adj);
      const arC = areneNode.graph.atoms.find((a) => arom.has(a.id) && a.atomic_num === 6 && (a.implicit_h ?? 0) >= 1)!;
      const { merged, map2, nextBondId } = mergeTwo(areneNode.graph, acylNode.graph);
      const acylC = map2.get(acyl.cId)!, acylX = map2.get(acyl.xId)!;
      merged.bonds = merged.bonds.filter((b) => !((b.from === acylC && b.to === acylX) || (b.from === acylX && b.to === acylC)));
      merged.atoms = merged.atoms.filter((a) => a.id !== acylX);
      const arAtom = merged.atoms.find((a) => a.id === arC.id)!;
      arAtom.implicit_h = Math.max(0, (arAtom.implicit_h ?? 1) - 1);
      merged.bonds.push({ id: nextBondId, from: arC.id, to: acylC, order: 1, stereo: 'None' });
      const ketone = finalizeGraph(merged);
      const hx = makeMol('hx_fc', [[1, acyl.xZ, 0, 0, 1]], []);
      const f = computeSummary(ketone).formula, hxF = computeSummary(hx).formula;
      return buildResult({
        reactants: [areneNode, acylNode], catalysts: laNode ? [laNode] : [],
        products: [
          { key: 'prod_fc', title: `${sysTitle(ketone, '芳酮')} (${f})`, notes: 'Friedel–Crafts 亲电芳香酰基化产物', graph: ketone },
          { key: 'prod_hx', title: `${acyl.xZ === 17 ? '氯化氢' : '溴化氢'} (${hxF})`, notes: '芳环脱质子恢复芳香性放出卤化氢', graph: hx },
        ],
        title: `Friedel–Crafts 酰基化（${areneNode.title} + ${acylNode.title} → ${f} + ${hxF}）`,
        summary: `路易斯酸「${laNode?.title ?? cond.catalyst}」活化「${acylNode.title}」生成酰基正离子 (R–C≡O⁺)，对「${areneNode.title}」发生亲电芳香取代（SEAr），得芳酮（${f}）与 ${hxF}。`,
        reactionClass: 'friedel_crafts_acylation', stepLabel: 'Friedel–Crafts 酰基化', reagentsText: `${laNode?.title ?? 'AlCl₃'} 催化`, yieldPercent: 86, cond, fallbackDeltaG: -58.0,
      });
    }
  }

  // 3. Michael 1,4-共轭加成（α,β-不饱和羰基 + 活泼亚甲基 + 可选碱催化）
  {
    const baseNode = nodes.find((n) => isAlkoxideOrHydroxideBase(n.graph) !== null);
    const enoneNode = nodes.find((n) => n !== baseNode && findEnoneBeta(n.graph) !== null);
    const donorNode = nodes.find((n) => n !== baseNode && n !== enoneNode && findActiveMethylene(n.graph) !== null);
    if (enoneNode && donorNode) {
      const en = findEnoneBeta(enoneNode.graph)!, dn = findActiveMethylene(donorNode.graph)!;
      const { merged, map2, nextBondId } = mergeTwo(enoneNode.graph, donorNode.graph);
      merged.bonds.find((b) => b.id === en.ccBondId)!.order = 1;
      const cAlpha = merged.atoms.find((a) => a.id === en.cAlpha)!;
      cAlpha.implicit_h = (cAlpha.implicit_h ?? 0) + 1;
      const cActive = merged.atoms.find((a) => a.id === map2.get(dn.cId)!)!;
      cActive.implicit_h = Math.max(0, (cActive.implicit_h ?? 1) - 1);
      merged.bonds.push({ id: nextBondId, from: en.cBeta, to: cActive.id, order: 1, stereo: 'None' });
      const prod = finalizeGraph(merged);
      const f = computeSummary(prod).formula;
      return buildResult({
        reactants: [enoneNode, donorNode], catalysts: baseNode ? [baseNode] : [],
        products: [{ key: 'prod_michael', title: `${sysTitle(prod, 'Michael 1,4-加成产物')} (${f})`, notes: '软碳亲核试剂共轭 1,4-加成产物', graph: prod }],
        title: `Michael 1,4-共轭加成（${enoneNode.title} + ${donorNode.title} → ${f}）`,
        summary: `在碱催化下，「${donorNode.title}」去质子化生成稳定烯醇负离子，选择性进攻「${enoneNode.title}」的共轭 β-碳完成 1,4-加成，得到 1,5-二羰基加成产物（${f}）。`,
        reactionClass: 'michael_conjugate_addition', stepLabel: 'Michael 1,4-共轭加成', reagentsText: baseNode ? `${baseNode.title} 催化` : '碱催化, 醇相', yieldPercent: 85, cond, fallbackDeltaG: -64.0,
      });
    }
  }

  // 4. 酸催化环状缩醛 / 缩酮保护（醛/酮 + 1,2-/1,3-二醇 + 酸催化）
  {
    const acidNode = nodes.find((n) => isBronstedAcidCatalyst(n.graph));
    const hasAcid = Boolean(acidNode) || catStr === 'acid' || /硫酸|磷酸|tsoh|酸/.test(catStr);
    const carbNode = nodes.find((n) => n !== acidNode && findKetoneOrAldehyde(n.graph) !== null);
    const diolNode = nodes.find((n) => n !== acidNode && n !== carbNode && n.graph.atoms.filter((a) => a.atomic_num === 8 && (a.implicit_h ?? 0) === 1).length >= 2 && n.graph.atoms.filter((a) => a.atomic_num === 6).length >= 2);
    if (hasAcid && carbNode && diolNode) {
      const carb = findKetoneOrAldehyde(carbNode.graph)!;
      const ohs = diolNode.graph.atoms.filter((a) => a.atomic_num === 8 && (a.implicit_h ?? 0) === 1);
      const { merged, map2, nextBondId } = mergeTwo(carbNode.graph, diolNode.graph);
      merged.bonds = merged.bonds.filter((b) => b.id !== carb.oBondId);
      merged.atoms = merged.atoms.filter((a) => a.id !== carb.oId);
      const o1 = merged.atoms.find((a) => a.id === map2.get(ohs[0].id)!)!, o2 = merged.atoms.find((a) => a.id === map2.get(ohs[1].id)!)!;
      o1.implicit_h = Math.max(0, (o1.implicit_h ?? 1) - 1);
      o2.implicit_h = Math.max(0, (o2.implicit_h ?? 1) - 1);
      merged.bonds.push({ id: nextBondId, from: carb.cId, to: o1.id, order: 1, stereo: 'None' }, { id: nextBondId + 1, from: carb.cId, to: o2.id, order: 1, stereo: 'None' });
      const ketal = finalizeGraph(merged), water = makeMol('h2o_ketal', [[1, 8, 0, 0, 2]], []);
      const f = computeSummary(ketal).formula;
      return buildResult({
        reactants: [carbNode, diolNode], catalysts: acidNode ? [acidNode] : [],
        products: [
          { key: 'prod_ketal', title: `${sysTitle(ketal, '环状缩酮/缩醛')} (${f})`, notes: '酸催化羰基环状缩酮保护产物', graph: ketal },
          { key: 'prod_h2o', title: '水 (H₂O)', notes: '缩合脱水副产物', graph: water },
        ],
        title: `酸催化缩酮/缩醛保护（${carbNode.title} + ${diolNode.title} → ${f} + H₂O）`,
        summary: `在酸催化下，「${diolNode.title}」的两个羟基相继对质子化「${carbNode.title}」亲核加成并脱水关环，生成环状缩酮/缩醛（${f}）与 H₂O。`,
        reactionClass: 'acetal_ketal_protection', stepLabel: '酸催化缩酮保护', reagentsText: `${acidNode?.title ?? 'H⁺'} 催化, 分水回流`, yieldPercent: 84, cond, fallbackDeltaG: -18.0,
      });
    }
  }

  // 5. 酸催化醛/酮 α-卤代（含 α-H 羰基 + Br₂/Cl₂ + 质子酸或羧酸催化/介质，如乙酸/甲酸/HCl/H₂SO₄）
  {
    const acidNode = nodes.find((n) => isBronstedAcidCatalyst(n.graph) || isCarboxylicAcidGraph(n.graph));
    const hasAcid = Boolean(acidNode) || catStr === 'acid' || /硫酸|磷酸|乙酸|甲酸|醋酸|tsoh|酸/.test(catStr);
    const halNode = nodes.find((n) => n !== acidNode && n.graph.atoms.length === 2 && n.graph.bonds.length === 1 && [17, 35].includes(n.graph.atoms[0].atomic_num) && n.graph.atoms[0].atomic_num === n.graph.atoms[1].atomic_num);
    const carbNode = nodes.find((n) => n !== acidNode && n !== halNode && findKetoneOrAldehyde(n.graph) !== null);
    if (hasAcid && halNode && carbNode) {
      const carb = findKetoneOrAldehyde(carbNode.graph)!;
      const { atomMap, adj } = buildAdj(carbNode.graph);
      const alphaCandidates = carb.alphaCIds
        .map((id) => atomMap.get(id)!)
        .filter((a) => a && (a.implicit_h ?? 0) >= 1 && (adj.get(a.id) ?? []).every((nb) => nb.bond.order === 1))
        .sort((a, b) => (a.implicit_h ?? 0) - (b.implicit_h ?? 0)); // 酸催化优先热力学更稳定的多取代烯醇 α-位
      if (alphaCandidates.length > 0) {
        const xZ = halNode.graph.atoms[0].atomic_num;
        const targetAlpha = alphaCandidates[0];
        const cloned = cloneGraph(carbNode.graph);
        const aAtom = cloned.atoms.find((a) => a.id === targetAlpha.id)!;
        aAtom.implicit_h = Math.max(0, (aAtom.implicit_h ?? 1) - 1);
        const nextAtomId = Math.max(0, ...cloned.atoms.map((a) => a.id)) + 1;
        const nextBondId = Math.max(0, ...cloned.bonds.map((b) => b.id)) + 1;
        cloned.atoms.push({ id: nextAtomId, atomic_num: xZ, pos_2d: [aAtom.pos_2d[0] + 1.2, aAtom.pos_2d[1] + 0.8], pos_3d: null, formal_charge: 0, implicit_h: 0, lone_pairs: 3, radical_electrons: 0 });
        cloned.bonds.push({ id: nextBondId, from: aAtom.id, to: nextAtomId, order: 1, stereo: 'None' });
        const haloProd = finalizeGraph(cloned);
        const hx = makeMol('hx_alpha_hal', [[1, xZ, 0, 0, 1]], []);
        const f = computeSummary(haloProd).formula, hxF = computeSummary(hx).formula;
        const xName = xZ === 35 ? '溴' : '氯';
        const hxName = xZ === 35 ? '溴化氢' : '氯化氢';
        return buildResult({
          reactants: [carbNode, halNode], catalysts: acidNode ? [acidNode] : [],
          products: [
            { key: 'prod_alpha_hal', title: `${sysTitle(haloProd, `α-${xName}代羰基化合物`)} (${f})`, notes: `酸催化烯醇化选择性单${xName}代主产物`, graph: haloProd },
            { key: 'prod_hx_alpha', title: `${hxName} (${hxF})`, notes: '亲电卤代脱质子副产物', graph: hx },
          ],
          title: `酸催化羰基 α-${xName}代（${carbNode.title} + ${halNode.title} → ${f} + ${hxF}）`,
          summary: `在质子酸「${acidNode?.title ?? 'H⁺'}」催化下，「${carbNode.title}」先互变为烯醇，再与「${halNode.title}」发生亲电 α-${xName}代，停留在单${xName}代主产物（${f}）并放出 ${hxF}。`,
          reactionClass: 'acid_catalyzed_alpha_halogenation', stepLabel: `酸催化 α-${xName}代`, reagentsText: `${acidNode?.title ?? 'H⁺'} 催化/介质`, yieldPercent: 86, cond, fallbackDeltaG: xZ === 35 ? -36.0 : -88.0,
        });
      }
    }
  }

  if (nodes.length !== 2) return null;
  const pairs: Array<[CanvasNode, CanvasNode]> = [[nodes[0], nodes[1]], [nodes[1], nodes[0]]];

  // 5. 酯 + LiAlH₄ 还原为伯醇 + 离去醇
  for (const [estNode, lahNode] of pairs) {
    const est = findEsterSite(estNode.graph);
    if (est && lahNode.graph.atoms.some((a) => a.atomic_num === 13 && ((a.implicit_h ?? 0) >= 4 || a.formal_charge === -1))) {
      const g = cloneGraph(estNode.graph);
      g.bonds = g.bonds.filter((b) => b.id !== est.esterBondId);
      const cCarb = g.atoms.find((a) => a.id === est.cId)!, oCarb = g.atoms.find((a) => a.id === est.oCarbId)!, oEst = g.atoms.find((a) => a.id === est.oEsterId)!;
      g.bonds.find((b) => (b.from === cCarb.id && b.to === oCarb.id) || (b.from === oCarb.id && b.to === cCarb.id))!.order = 1;
      cCarb.implicit_h = (cCarb.implicit_h ?? 0) + 2; oCarb.implicit_h = (oCarb.implicit_h ?? 0) + 1; oEst.implicit_h = (oEst.implicit_h ?? 0) + 1;
      const comps = splitComponents(g);
      const primaryAlc = comps.find((c) => c.atoms.some((a) => a.id === cCarb.id)) ?? comps[0];
      const leavingAlc = comps.find((c) => c !== primaryAlc);
      const f1 = computeSummary(primaryAlc).formula;
      const prods = [{ key: 'prod_alc1', title: `${sysTitle(primaryAlc, '伯醇')} (${f1})`, notes: '酯酰基经 LiAlH₄ 还原并水解所得伯醇', graph: primaryAlc }];
      if (leavingAlc) prods.push({ key: 'prod_alc2', title: `${sysTitle(leavingAlc, '醇')} (${computeSummary(leavingAlc).formula})`, notes: '酯烷氧基离去并质子化所得醇', graph: leavingAlc });
      return buildResult({
        reactants: [estNode, lahNode], products: prods,
        title: `LiAlH₄ 酯还原成醇（${estNode.title} → ${f1}）`,
        summary: `强氢负离子还原剂 LiAlH₄ 将「${estNode.title}」经两步氢负离子还原并水相淬灭，得伯醇（${f1}）与对应离去醇。`,
        reactionClass: 'ester_lialh4_reduction', stepLabel: 'LiAlH₄ 酯还原', reagentsText: '1) LiAlH₄, 无水 THF  2) H₂O/H⁺', yieldPercent: 92, cond, fallbackDeltaG: -148.0,
      });
    }
  }

  // 6. Wittig 烯化
  for (const [carbNode, ylNode] of pairs) {
    const carb = findKetoneOrAldehyde(carbNode.graph), yl = findPhosphorusYlide(ylNode.graph);
    if (carb && yl) {
      const { merged, map2, nextBondId } = mergeTwo(carbNode.graph, ylNode.graph);
      const p2 = map2.get(yl.pId)!, c2 = map2.get(yl.cId)!;
      merged.bonds = merged.bonds.filter((b) => b.id !== carb.oBondId && !((b.from === p2 && b.to === c2) || (b.from === c2 && b.to === p2)));
      merged.atoms.find((a) => a.id === p2)!.formal_charge = 0;
      merged.atoms.find((a) => a.id === c2)!.formal_charge = 0;
      merged.bonds.push({ id: nextBondId, from: carb.cId, to: c2, order: 2, stereo: 'None' }, { id: nextBondId + 1, from: p2, to: carb.oId, order: 2, stereo: 'None' });
      const comps = splitComponents(merged);
      const alkene = comps.find((c) => !c.atoms.some((a) => a.atomic_num === 15)), pOx = comps.find((c) => c.atoms.some((a) => a.atomic_num === 15));
      if (!alkene || !pOx) continue;
      const f = computeSummary(alkene).formula;
      return buildResult({
        reactants: [carbNode, ylNode],
        products: [
          { key: 'prod_alkene', title: `${sysTitle(alkene, '烯烃')} (${f})`, notes: 'Wittig 烯化目标烯烃', graph: alkene },
          { key: 'prod_po', title: `氧化三苯基膦 (${computeSummary(pOx).formula})`, notes: '热力学驱动副产物（强 P=O 键）', graph: pOx },
        ],
        title: `Wittig 烯化反应（${carbNode.title} + ${ylNode.title} → ${f}）`,
        summary: `磷叶立德「${ylNode.title}」与「${carbNode.title}」经四元环氧磷杂环丁烷中间体协同裂解生成烯烃（${f}）与氧化三苯基膦。`,
        reactionClass: 'wittig_olefination', stepLabel: 'Wittig 烯化', reagentsText: '无水 THF / Et₂O', yieldPercent: 88, cond, fallbackDeltaG: -96.0,
      });
    }
  }

  // 7. 烯胺合成（含 α-H 醛/酮 + 仲胺）
  for (const [carbNode, amineNode] of pairs) {
    const carb = findKetoneOrAldehyde(carbNode.graph);
    if (!carb) continue;
    const { atomMap: cMap } = buildAdj(carbNode.graph);
    const alphaWithH = carb.alphaCIds.find((id) => (cMap.get(id)?.implicit_h ?? 0) >= 1);
    if (alphaWithH === undefined) continue;
    const { atomMap: aMap, adj: aAdj } = buildAdj(amineNode.graph);
    const secN = amineNode.graph.atoms.find((a) => a.atomic_num === 7 && a.formal_charge === 0 && (a.implicit_h ?? 0) === 1 && (aAdj.get(a.id) ?? []).length === 2 && (aAdj.get(a.id) ?? []).every((nb) => nb.bond.order === 1 && aMap.get(nb.to)?.atomic_num === 6));
    if (secN) {
      const { merged, map2, nextBondId } = mergeTwo(carbNode.graph, amineNode.graph);
      merged.bonds = merged.bonds.filter((b) => b.id !== carb.oBondId);
      merged.atoms = merged.atoms.filter((a) => a.id !== carb.oId);
      const n2 = merged.atoms.find((a) => a.id === map2.get(secN.id)!)!;
      n2.implicit_h = 0;
      const alphaAtom = merged.atoms.find((a) => a.id === alphaWithH)!;
      alphaAtom.implicit_h = Math.max(0, (alphaAtom.implicit_h ?? 1) - 1);
      merged.bonds.find((b) => (b.from === carb.cId && b.to === alphaWithH) || (b.from === alphaWithH && b.to === carb.cId))!.order = 2;
      merged.bonds.push({ id: nextBondId, from: carb.cId, to: n2.id, order: 1, stereo: 'None' });
      const enamine = finalizeGraph(merged), water = makeMol('h2o_enamine', [[1, 8, 0, 0, 2]], []);
      const f = computeSummary(enamine).formula;
      return buildResult({
        reactants: [carbNode, amineNode],
        products: [
          { key: 'prod_enamine', title: `${sysTitle(enamine, '烯胺')} (${f})`, notes: '仲胺与含 α-H 羰基缩合脱水所得烯胺', graph: enamine },
          { key: 'prod_h2o', title: '水 (H₂O)', notes: '缩合脱水副产物', graph: water },
        ],
        title: `烯胺缩合合成（${carbNode.title} + ${amineNode.title} → ${f} + H₂O）`,
        summary: `仲胺「${amineNode.title}」进攻「${carbNode.title}」形成亚胺正离子后脱去 α-质子，生成共轭烯胺（${f}）与水。`,
        reactionClass: 'enamine_synthesis', stepLabel: '烯胺缩合', reagentsText: '弱酸催化, 除水回流', yieldPercent: 85, cond, fallbackDeltaG: -16.0,
      });
    }
  }

  // 8. SN1 溶剂解（3°/苄基/烯丙基卤代烃 + 中性水/醇）
  for (const [halNode, nuNode] of pairs) {
    const { atomMap, adj } = buildAdj(halNode.graph);
    const arom = getAromaticAtomIds(halNode.graph, atomMap, adj);
    const halSite = (() => {
      for (const a of halNode.graph.atoms) {
        if (a.atomic_num !== 6 || arom.has(a.id)) continue;
        const nbs = adj.get(a.id) ?? [];
        const xEdge = nbs.find((nb) => nb.bond.order === 1 && [17, 35, 53].includes(atomMap.get(nb.to)?.atomic_num ?? 0));
        if (!xEdge) continue;
        const cNbs = nbs.filter((nb) => atomMap.get(nb.to)?.atomic_num === 6);
        if (cNbs.length >= 3 || cNbs.some((nb) => arom.has(nb.to) || (adj.get(nb.to) ?? []).some((e) => e.bond.order === 2 && atomMap.get(e.to)?.atomic_num === 6))) {
          return { cId: a.id, xId: xEdge.to, xZ: atomMap.get(xEdge.to)!.atomic_num, xBondId: xEdge.bond.id };
        }
      }
      return null;
    })();
    const nuO = nuNode.graph.atoms.find((a) => a.atomic_num === 8 && a.formal_charge === 0 && (a.implicit_h ?? 0) >= 1 && nuNode.graph.atoms.every((x) => [6, 8].includes(x.atomic_num)));
    if (halSite && nuO) {
      const { merged, map2, nextBondId } = mergeTwo(halNode.graph, nuNode.graph);
      merged.bonds = merged.bonds.filter((b) => b.id !== halSite.xBondId);
      merged.atoms = merged.atoms.filter((a) => a.id !== halSite.xId);
      const o2 = merged.atoms.find((a) => a.id === map2.get(nuO.id)!)!;
      o2.implicit_h = Math.max(0, (o2.implicit_h ?? 1) - 1);
      merged.bonds.push({ id: nextBondId, from: halSite.cId, to: o2.id, order: 1, stereo: 'None' });
      const prod = finalizeGraph(merged), hx = makeMol('hx_sn1', [[1, halSite.xZ, 0, 0, 1]], []);
      const f = computeSummary(prod).formula, hxF = computeSummary(hx).formula;
      return buildResult({
        reactants: [halNode, nuNode],
        products: [
          { key: 'prod_sn1', title: `${sysTitle(prod, '醇/醚')} (${f})`, notes: 'SN1 碳正离子单分子溶剂解产物', graph: prod },
          { key: 'prod_hx', title: `卤化氢 (${hxF})`, notes: '离去卤离子与质子结合副产物', graph: hx },
        ],
        title: `Sₙ1 单分子溶剂解（${halNode.title} + ${nuNode.title} → ${f} + ${hxF}）`,
        summary: `「${halNode.title}」在极性质子介质中先异裂离去卤离子形成稳定碳正离子，随后被「${nuNode.title}」快速捕获并脱质子得「${sysTitle(prod, f)}」。`,
        reactionClass: 'sn1_solvolysis', stepLabel: 'Sₙ1 单分子溶剂解', reagentsText: `${nuNode.title} 溶剂解`, yieldPercent: 86, cond, fallbackDeltaG: -24.0,
      });
    }
  }

  // 9. 烯烃反马氏硼氢化（烯烃 + BH₃）
  for (const [alkNode, bNode] of pairs) {
    const alk = findAlkeneCC(alkNode.graph);
    if (alk && bNode.graph.atoms.length === 1 && bNode.graph.atoms[0].atomic_num === 5 && bNode.graph.atoms[0].formal_charge === 0) {
      const { merged, map2, nextBondId } = mergeTwo(alkNode.graph, bNode.graph);
      const bAtom = merged.atoms.find((a) => a.id === map2.get(bNode.graph.atoms[0].id)!)!;
      const lessSubId = alk.deg1 <= alk.deg2 ? alk.c1.id : alk.c2.id;
      const moreSubId = lessSubId === alk.c1.id ? alk.c2.id : alk.c1.id;
      merged.bonds.find((b) => b.id === alk.bond.id)!.order = 1;
      const moreAtom = merged.atoms.find((a) => a.id === moreSubId)!;
      moreAtom.implicit_h = (moreAtom.implicit_h ?? 0) + 1;
      bAtom.implicit_h = 2;
      merged.bonds.push({ id: nextBondId, from: lessSubId, to: bAtom.id, order: 1, stereo: 'None' });
      const organoborane = finalizeGraph(merged), f = computeSummary(organoborane).formula;
      return buildResult({
        reactants: [alkNode, bNode],
        products: [{ key: 'prod_bh', title: `${sysTitle(organoborane, '烷基硼烷')} (${f})`, notes: '反马氏协同顺式硼氢化产物', graph: organoborane }],
        title: `烯烃反马氏硼氢化（${alkNode.title} + BH₃ → ${f}）`,
        summary: `BH₃ 通过四元环过渡态对「${alkNode.title}」协同顺式加成，硼原子优先加在位阻更小端位碳（反马氏），生成烷基硼烷（${f}）。`,
        reactionClass: 'hydroboration', stepLabel: '烯烃硼氢化', reagentsText: 'BH₃·THF', yieldPercent: 90, cond, fallbackDeltaG: -78.0,
      });
    }
  }

  // 10. 烯烃 OsO₄ 顺式二羟基化
  for (const [alkNode, osNode] of pairs) {
    const alk = findAlkeneCC(alkNode.graph);
    if (alk && osNode.graph.atoms.some((a) => a.atomic_num === 76) && osNode.graph.atoms.filter((a) => a.atomic_num === 8).length >= 4) {
      const g = cloneGraph(alkNode.graph);
      g.bonds.find((b) => b.id === alk.bond.id)!.order = 1;
      let nextA = Math.max(0, ...g.atoms.map((a) => a.id)) + 1, nextB = Math.max(0, ...g.bonds.map((b) => b.id)) + 1;
      const c1 = g.atoms.find((a) => a.id === alk.c1.id)!, c2 = g.atoms.find((a) => a.id === alk.c2.id)!;
      const o1: AtomNode = { id: nextA++, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: [c1.pos_2d[0], c1.pos_2d[1] - 42], pos_3d: null };
      const o2: AtomNode = { id: nextA++, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: [c2.pos_2d[0], c2.pos_2d[1] - 42], pos_3d: null };
      g.atoms.push(o1, o2);
      g.bonds.push({ id: nextB++, from: c1.id, to: o1.id, order: 1, stereo: 'None' }, { id: nextB++, from: c2.id, to: o2.id, order: 1, stereo: 'None' });
      const diol = finalizeGraph(g), f = computeSummary(diol).formula;
      return buildResult({
        reactants: [alkNode, osNode],
        products: [{ key: 'prod_diol', title: `${sysTitle(diol, '顺-1,2-二醇')} (${f})`, notes: 'OsO₄ 协同 [3+2] 环加成及水解所得顺式邻二醇', graph: diol }],
        title: `OsO₄ 顺式二羟基化（${alkNode.title} → ${f}）`,
        summary: `四氧化锇与「${alkNode.title}」协同 [3+2] 环加成生成环状锇酸酯，经水相还原水解得顺式 1,2-二醇（${f}）。`,
        reactionClass: 'syn_dihydroxylation', stepLabel: 'OsO₄ 顺式二羟基化', reagentsText: 'OsO₄ (催化) / NMO, H₂O', yieldPercent: 90, cond, fallbackDeltaG: -112.0,
      });
    }
  }

  // 11. 芳香亲核取代 SNAr
  for (const [arNode, nuNode] of pairs) {
    const ar = findActivatedArylHalideSNAr(arNode.graph), base = isAlkoxideOrHydroxideBase(nuNode.graph);
    if (ar && base?.isStrongBase) {
      const { merged, map2, nextBondId } = mergeTwo(arNode.graph, nuNode.graph);
      merged.bonds = merged.bonds.filter((b) => b.id !== ar.xBondId);
      merged.atoms = merged.atoms.filter((a) => a.id !== ar.xId && !(base.metalZ && a.atomic_num === base.metalZ));
      merged.atoms.find((a) => a.id === map2.get(base.oId)!)!.formal_charge = 0;
      merged.bonds.push({ id: nextBondId, from: ar.cId, to: map2.get(base.oId)!, order: 1, stereo: 'None' });
      const prod = finalizeGraph(merged);
      const salt = base.metalZ ? makeMol('salt_snar', [[1, base.metalZ, 0, 0, 0, 1], [2, ar.xZ, 38, 0, 0, -1]], []) : makeMol('x_snar', [[1, ar.xZ, 0, 0, 0, -1]], []);
      const f = computeSummary(prod).formula, sf = computeSummary(salt).formula;
      return buildResult({
        reactants: [arNode, nuNode],
        products: [
          { key: 'prod_snar', title: `${sysTitle(prod, '芳香亲核取代产物')} (${f})`, notes: '经 Meisenheimer 中间体加成–消除所得芳醚/酚', graph: prod },
          { key: 'prod_salt', title: `卤化盐 (${sf})`, notes: '离去卤离子副产物', graph: salt },
        ],
        title: `芳香亲核取代 SₙAr（${arNode.title} + ${nuNode.title} → ${f} + ${sf}）`,
        summary: `「${arNode.title}」邻/对位强吸电子基稳定 Meisenheimer 负离子中间体，亲核试剂「${nuNode.title}」加成并消除卤离子得「${sysTitle(prod, f)}」。`,
        reactionClass: 'snar_substitution', stepLabel: 'SₙAr 芳香亲核取代', reagentsText: `${nuNode.title}, 醇相`, yieldPercent: 91, cond, fallbackDeltaG: -72.0,
      });
    }
  }

  // 12. Baeyer-Villiger 氧化重排
  for (const [ketNode, perNode] of pairs) {
    const ket = findKetoneOrAldehyde(ketNode.graph), per = findPeroxyAcid(perNode.graph);
    if (ket && per && ket.alphaCIds.length >= 1) {
      const { adj: kAdj, atomMap: kMap } = buildAdj(ketNode.graph);
      const arom = getAromaticAtomIds(ketNode.graph, kMap, kAdj);
      const migScore = (cid: number) => (arom.has(cid) ? 3.5 : (kAdj.get(cid) ?? []).filter((nb) => kMap.get(nb.to)?.atomic_num === 6).length);
      const migCId = [...ket.alphaCIds].sort((a, b) => migScore(b) - migScore(a))[0];
      const g = cloneGraph(ketNode.graph);
      g.bonds = g.bonds.filter((b) => !((b.from === ket.cId && b.to === migCId) || (b.from === migCId && b.to === ket.cId)));
      const cA = g.atoms.find((a) => a.id === ket.cId)!, mA = g.atoms.find((a) => a.id === migCId)!;
      const insO: AtomNode = { id: Math.max(0, ...g.atoms.map((a) => a.id)) + 1, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [(cA.pos_2d[0] + mA.pos_2d[0]) / 2, (cA.pos_2d[1] + mA.pos_2d[1]) / 2], pos_3d: null };
      const nb = Math.max(0, ...g.bonds.map((b) => b.id)) + 1;
      g.atoms.push(insO);
      g.bonds.push({ id: nb, from: ket.cId, to: insO.id, order: 1, stereo: 'None' }, { id: nb + 1, from: insO.id, to: migCId, order: 1, stereo: 'None' });
      const esterProd = finalizeGraph(g);
      const acidG = cloneGraph(perNode.graph);
      acidG.bonds = acidG.bonds.filter((b) => b.id !== per.ooBondId);
      acidG.atoms = acidG.atoms.filter((a) => a.id !== per.oTermId);
      const innerO = acidG.atoms.find((a) => a.id === per.oInnerId)!;
      innerO.implicit_h = (innerO.implicit_h ?? 0) + 1;
      const acidProd = finalizeGraph(acidG), f = computeSummary(esterProd).formula;
      return buildResult({
        reactants: [ketNode, perNode],
        products: [
          { key: 'prod_bv', title: `${sysTitle(esterProd, '酯/内酯')} (${f})`, notes: 'Baeyer–Villiger 氧化插氧重排产物', graph: esterProd },
          { key: 'prod_acid', title: `${sysTitle(acidProd, '羧酸')} (${computeSummary(acidProd).formula})`, notes: '过氧酸还原生成的对应羧酸', graph: acidProd },
        ],
        title: `Baeyer–Villiger 氧化重排（${ketNode.title} + ${perNode.title} → ${f}）`,
        summary: `过氧酸「${perNode.title}」亲核加成到「${ketNode.title}」形成 Criegee 中间体，迁移能力更强的 α-碳向缺电子氧迁移插氧得酯/内酯（${f}）。`,
        reactionClass: 'baeyer_villiger', stepLabel: 'Baeyer–Villiger 重排', reagentsText: `${perNode.title}, DCM`, yieldPercent: 86, cond, fallbackDeltaG: -152.0,
      });
    }
  }

  // 13. Aldol 羟醛自缩合
  for (const [carbNode, baseNode] of pairs) {
    const carb = findKetoneOrAldehyde(carbNode.graph), base = isAlkoxideOrHydroxideBase(baseNode.graph);
    if (!carb || !base?.isStrongBase) continue;
    const { atomMap } = buildAdj(carbNode.graph);
    const alphaId = carb.alphaCIds.find((id) => (atomMap.get(id)?.implicit_h ?? 0) >= 1);
    if (alphaId === undefined) continue;
    const { merged, map2, nextBondId } = mergeTwo(carbNode.graph, carbNode.graph);
    const cCarb1 = merged.atoms.find((a) => a.id === carb.cId)!, oCarb1 = merged.atoms.find((a) => a.id === carb.oId)!, cAlpha2 = merged.atoms.find((a) => a.id === map2.get(alphaId)!)!;
    cAlpha2.implicit_h = Math.max(0, (cAlpha2.implicit_h ?? 1) - 1);
    const dehydrate = cond.tempK >= 340 && (cAlpha2.implicit_h ?? 0) >= 1;
    if (dehydrate) {
      merged.bonds = merged.bonds.filter((b) => b.id !== carb.oBondId);
      merged.atoms = merged.atoms.filter((a) => a.id !== carb.oId);
      cAlpha2.implicit_h = Math.max(0, (cAlpha2.implicit_h ?? 1) - 1);
      merged.bonds.push({ id: nextBondId, from: cCarb1.id, to: cAlpha2.id, order: 2, stereo: 'None' });
    } else {
      merged.bonds.find((b) => b.id === carb.oBondId)!.order = 1;
      oCarb1.implicit_h = (oCarb1.implicit_h ?? 0) + 1;
      merged.bonds.push({ id: nextBondId, from: cCarb1.id, to: cAlpha2.id, order: 1, stereo: 'None' });
    }
    const prod = finalizeGraph(merged), f = computeSummary(prod).formula;
    const prods = [{ key: 'prod_aldol', title: `${sysTitle(prod, dehydrate ? 'α,β-不饱和羰基' : 'β-羟基醛酮')} (${f})`, notes: 'Aldol 羟醛缩合产物', graph: prod }];
    if (dehydrate) prods.push({ key: 'prod_h2o', title: '水 (H₂O)', notes: 'E1cb 脱水副产物', graph: makeMol('h2o_aldol', [[1, 8, 0, 0, 2]], []) });
    return buildResult({
      reactants: [carbNode], catalysts: [baseNode], reactantCoeffs: [2], products: prods,
      title: `Aldol 羟醛缩合（2 ${carbNode.title} → ${f}${dehydrate ? ' + H₂O' : ''}）`,
      summary: `在碱「${baseNode.title}」催化下，「${carbNode.title}」脱 α-质子生成烯醇负离子并进攻另一分子羰基碳，得${dehydrate ? '脱水 α,β-不饱和羰基' : ' β-羟基醛酮'}（${f}）。`,
      reactionClass: 'aldol_condensation', stepLabel: 'Aldol 羟醛缩合', reagentsText: `${baseNode.title}, ${dehydrate ? 'Δ' : 'r.t.'}`, yieldPercent: 82, cond, fallbackDeltaG: dehydrate ? -28.0 : -14.0,
    });
  }

  // 14. Claisen 酯自缩合（排除氢氧根以免抢夺皂化水解）
  for (const [estNode, baseNode] of pairs) {
    const est = findEsterSite(estNode.graph), base = isAlkoxideOrHydroxideBase(baseNode.graph);
    if (!est || !base?.isStrongBase || base.isHydroxide) continue;
    const { atomMap } = buildAdj(estNode.graph);
    const alphaId = est.alphaCIds.find((id) => (atomMap.get(id)?.implicit_h ?? 0) >= 1);
    if (alphaId === undefined) continue;
    const { merged, map2, nextBondId } = mergeTwo(estNode.graph, estNode.graph);
    merged.bonds = merged.bonds.filter((b) => b.id !== est.esterBondId);
    merged.atoms.find((a) => a.id === est.oEsterId)!.implicit_h = (merged.atoms.find((a) => a.id === est.oEsterId)!.implicit_h ?? 0) + 1;
    const cAlpha2 = merged.atoms.find((a) => a.id === map2.get(alphaId)!)!;
    cAlpha2.implicit_h = Math.max(0, (cAlpha2.implicit_h ?? 1) - 1);
    merged.bonds.push({ id: nextBondId, from: est.cId, to: cAlpha2.id, order: 1, stereo: 'None' });
    const comps = splitComponents(merged);
    const betaKeto = comps.find((c) => c.atoms.some((a) => a.id === est.cId)), alcBy = comps.find((c) => c !== betaKeto);
    if (!betaKeto || !alcBy) continue;
    const f = computeSummary(betaKeto).formula, af = computeSummary(alcBy).formula;
    return buildResult({
      reactants: [estNode], catalysts: [baseNode], reactantCoeffs: [2],
      products: [
        { key: 'prod_claisen', title: `${sysTitle(betaKeto, 'β-酮酸酯')} (${f})`, notes: 'Claisen 酯缩合生成的 β-酮酸酯', graph: betaKeto },
        { key: 'prod_alc', title: `${sysTitle(alcBy, '醇')} (${af})`, notes: '酰基取代离去烷氧基副产物', graph: alcBy },
      ],
      title: `Claisen 酯缩合（2 ${estNode.title} → ${f} + ${af}）`,
      summary: `在醇钠「${baseNode.title}」作用下，「${estNode.title}」生成酯烯醇负离子并对另一分子酯发生亲核酰基取代，酸化得 β-酮酸酯（${f}）与醇（${af}）。`,
      reactionClass: 'claisen_condensation', stepLabel: 'Claisen 酯缩合', reagentsText: `1) ${baseNode.title}, Δ  2) H₃O⁺`, yieldPercent: 80, cond, fallbackDeltaG: -22.0,
    });
  }

  return null;
}
