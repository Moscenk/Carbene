import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import { predictPkaAndMicrospecies } from './pkaMicrospeciesEngine';
import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from './types';
import type { SandboxDeductionResult } from './universalReactionSandbox';

function buildAdj(graph: ChemGraph): {
  atomMap: Map<number, AtomNode>;
  adj: Map<number, Array<{ to: number; bond: BondEdge }>>;
} {
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; bond: BondEdge }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ to: b.to, bond: b });
    adj.get(b.to)?.push({ to: b.from, bond: b });
  }
  return { atomMap, adj };
}

function makeSmallByproduct(id: string, atoms: Array<[number, number, number, number, number?]>, bonds: Array<[number, number, number]>): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map(([aid, z, x, y, ih]) => ({
      id: aid,
      atomic_num: z,
      formal_charge: 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: ih ?? 0,
      pos_2d: [x, y],
      pos_3d: null,
    })),
    bonds: bonds.map(([u, v, order], i) => ({
      id: i + 1,
      from: u,
      to: v,
      order,
      stereo: 'None',
    })),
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
  return analyzeGraphLocal(raw, true).graph;
}

/**
 * 将两张真实分子图无损融合为一张新图（完整保留双侧所有重原子骨架，自动平移第二张图避免坐标重叠），
 * 可选删除离去基团原子并在两个锚点之间建立新键（键级 newBondOrder）。
 */
function fuseTwoGraphs(
  gA: ChemGraph,
  anchorA: number,
  removeAtomA: number | null,
  gB: ChemGraph,
  anchorB: number,
  newBondOrder: number
): ChemGraph {
  const aClone = cloneGraph(gA);
  const bClone = cloneGraph(gB);

  // 移除 A 上的离去基（如 -Cl 或 =O）
  const atomsA = removeAtomA !== null ? aClone.atoms.filter((a) => a.id !== removeAtomA) : aClone.atoms;
  const bondsA =
    removeAtomA !== null
      ? aClone.bonds.filter((b) => b.from !== removeAtomA && b.to !== removeAtomA)
      : aClone.bonds;

  const anchorAtomA = atomsA.find((a) => a.id === anchorA);
  const anchorAtomB = bClone.atoms.find((a) => a.id === anchorB);
  const maxX_A = Math.max(...atomsA.map((a) => a.pos_2d[0]), 0);
  const minX_B = Math.min(...bClone.atoms.map((a) => a.pos_2d[0]), 0);
  const shiftX = (anchorAtomA ? maxX_A + 52 : 80) - minX_B;
  const shiftY = anchorAtomA && anchorAtomB ? anchorAtomA.pos_2d[1] - anchorAtomB.pos_2d[1] : 0;

  const idOffset = atomsA.reduce((m, a) => Math.max(m, a.id), 0) + 1;
  const bondOffset = bondsA.reduce((m, b) => Math.max(m, b.id), 0) + 1;

  const bIdMap = new Map<number, number>();
  const shiftedAtomsB: AtomNode[] = bClone.atoms.map((a, idx) => {
    const newId = idOffset + idx;
    bIdMap.set(a.id, newId);
    return {
      ...a,
      id: newId,
      pos_2d: [Math.round((a.pos_2d[0] + shiftX) * 10) / 10, Math.round((a.pos_2d[1] + shiftY) * 10) / 10],
    };
  });

  const shiftedBondsB: BondEdge[] = bClone.bonds.map((b, idx) => ({
    ...b,
    id: bondOffset + idx,
    from: bIdMap.get(b.from) ?? b.from,
    to: bIdMap.get(b.to) ?? b.to,
  }));

  const newAnchorB = bIdMap.get(anchorB)!;
  const joinBond: BondEdge = {
    id: bondOffset + shiftedBondsB.length + 1,
    from: anchorA,
    to: newAnchorB,
    order: newBondOrder,
    stereo: 'None',
  };

  const merged: ChemGraph = {
    id: `fused-${Date.now()}`,
    revision: 1,
    atoms: [...atomsA, ...shiftedAtomsB],
    bonds: [...bondsA, ...shiftedBondsB, joinBond],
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
  return analyzeGraphLocal(merged, true).graph;
}

function findAcylChlorideSite(graph: ChemGraph): { cId: number; clId: number } | null {
  const { atomMap, adj } = buildAdj(graph);
  for (const a of graph.atoms) {
    if (a.atomic_num !== 6) continue;
    const nbs = adj.get(a.id) ?? [];
    const hasDblO = nbs.some((e) => e.bond.order === 2 && atomMap.get(e.to)?.atomic_num === 8);
    const clEdge = nbs.find((e) => e.bond.order === 1 && atomMap.get(e.to)?.atomic_num === 17);
    if (hasDblO && clEdge) return { cId: a.id, clId: clEdge.to };
  }
  return null;
}

function findNucleophilicAmineSite(graph: ChemGraph, requirePrimary = false): number | null {
  const { atomMap, adj } = buildAdj(graph);
  for (const a of graph.atoms) {
    if (a.atomic_num !== 7 || a.formal_charge !== 0) continue;
    const nbs = adj.get(a.id) ?? [];
    // 排除酰胺、腈、吡啶 sp2 氮
    if (nbs.some((e) => e.bond.order >= 2)) continue;
    const isAmide = nbs.some(
      (e) =>
        atomMap.get(e.to)?.atomic_num === 6 &&
        (adj.get(e.to) ?? []).some((x) => x.bond.order === 2 && atomMap.get(x.to)?.atomic_num === 8)
    );
    if (isAmide) continue;
    const hCount = (a.implicit_h || 0) + nbs.filter((e) => atomMap.get(e.to)?.atomic_num === 1).length;
    if (requirePrimary ? hCount >= 2 : hCount >= 1) return a.id;
  }
  return null;
}

function findHydroxylSite(graph: ChemGraph): number | null {
  const { atomMap, adj } = buildAdj(graph);
  for (const a of graph.atoms) {
    if (a.atomic_num !== 8 || a.formal_charge !== 0) continue;
    const nbs = adj.get(a.id) ?? [];
    const hCount = (a.implicit_h || 0) + nbs.filter((e) => atomMap.get(e.to)?.atomic_num === 1).length;
    if (hCount < 1) continue;
    const cEdge = nbs.find((e) => e.bond.order === 1 && atomMap.get(e.to)?.atomic_num === 6);
    if (!cEdge) continue;
    // 排除羧酸 -COOH 的羟基
    const isCarboxyl = (adj.get(cEdge.to) ?? []).some(
      (x) => x.bond.order === 2 && atomMap.get(x.to)?.atomic_num === 8
    );
    if (!isCarboxyl) return a.id;
  }
  return null;
}

function findAldehydeOrKetoneSite(graph: ChemGraph): { cId: number; oId: number } | null {
  const { atomMap, adj } = buildAdj(graph);
  for (const a of graph.atoms) {
    if (a.atomic_num !== 6) continue;
    const nbs = adj.get(a.id) ?? [];
    const oEdge = nbs.find((e) => e.bond.order === 2 && atomMap.get(e.to)?.atomic_num === 8);
    if (!oEdge) continue;
    const hasHeteroSingle = nbs.some((e) => {
      if (e.to === oEdge.to) return false;
      const z = atomMap.get(e.to)?.atomic_num ?? 0;
      return z === 7 || z === 8 || z === 17 || z === 35;
    });
    if (!hasHeteroSingle) return { cId: a.id, oId: oEdge.to };
  }
  return null;
}

function findMonoAlkylHalideSite(graph: ChemGraph): { cId: number; xId: number; xZ: number } | null {
  const { atomMap, adj } = buildAdj(graph);
  const isHal = (z: number) => z === 17 || z === 35 || z === 53;
  for (const a of graph.atoms) {
    if (a.atomic_num !== 6) continue;
    const nbs = adj.get(a.id) ?? [];
    if (nbs.some((e) => e.bond.order >= 2)) continue; // 排除芳环、烯基、羰基
    const halEdges = nbs.filter((e) => e.bond.order === 1 && isHal(atomMap.get(e.to)?.atomic_num ?? 0));
    // 严格要求单卤代烷（拒绝 CHCl3 / CH2Cl2 / CCl4）
    if (halEdges.length !== 1) continue;
    const cDeg = nbs.filter((e) => atomMap.get(e.to)?.atomic_num === 6).length;
    if (cDeg >= 3) continue; // 排除叔卤代烃（不走 SN2）
    return { cId: a.id, xId: halEdges[0].to, xZ: atomMap.get(halEdges[0].to)!.atomic_num };
  }
  return null;
}

/**
 * 真实双分子拓扑图融合引擎（100% 原子与碳骨架守恒）：
 * 涵盖酰氯+胺(酰胺化)、酰氯+醇/酚(酯化)、醛酮+伯胺(席夫碱)、单卤代烷+胺(N-烷基化)、
 * 以及基于 Hammett/Taft pKa 引擎的普适 Brønsted 酸碱质子转移（ΔpKa ≥ 2.0 自动成盐）。
 */
export function tryBimolecularGraphCoupling(
  nodeA: CanvasNode,
  nodeB: CanvasNode
): SandboxDeductionResult | null {
  const pairs: Array<[CanvasNode, CanvasNode]> = [
    [nodeA, nodeB],
    [nodeB, nodeA],
  ];

  // 1. 酰氯 + 胺 -> 真实融合酰胺 + HCl
  for (const [acylNode, amineNode] of pairs) {
    const acyl = findAcylChlorideSite(acylNode.graph);
    const amineN = findNucleophilicAmineSite(amineNode.graph, false);
    if (acyl && amineN !== null) {
      const amide = fuseTwoGraphs(acylNode.graph, acyl.cId, acyl.clId, amineNode.graph, amineN, 1);
      const hcl = makeSmallByproduct('bp-hcl', [[1, 17, 260, 190, 1]], []);
      return {
        matched: true,
        title: `酰氯胺解成酰胺（${computeSummary(amide).formula} + HCl）`,
        summary: `「${amineNode.title}」的亲核氮进攻「${acylNode.title}」的酰氯羰基碳，经四面体中间体消除 Cl⁻，完整保留双方碳骨架生成酰胺并释放 HCl。`,
        newNodes: [
          { tempKey: 'prod_amide', title: `酰胺产物 (${computeSummary(amide).formula})`, notes: '双分子真实骨架融合产物', graph: amide },
          { tempKey: 'prod_hcl', title: '氯化氢 (HCl)', notes: '消除副产物（实际常加 Et₃N 缚酸）', graph: hcl },
        ],
        newEdges: [
          {
            reactantRefs: [`existing:${acylNode.id}`, `existing:${amineNode.id}`],
            productRefs: ['new:prod_amide', 'new:prod_hcl'],
            reagentsText: '0 °C → r.t. (建议加 Et₃N 缚酸)',
            stepLabel: '酰氯胺解 (SₙAc)',
            yieldPercent: 92,
            arrowKind: 'forward',
          },
        ],
      };
    }
  }

  // 2. 酰氯 + 醇/酚 -> 真实融合酯 + HCl
  for (const [acylNode, alcNode] of pairs) {
    const acyl = findAcylChlorideSite(acylNode.graph);
    const alcO = findHydroxylSite(alcNode.graph);
    if (acyl && alcO !== null) {
      const ester = fuseTwoGraphs(acylNode.graph, acyl.cId, acyl.clId, alcNode.graph, alcO, 1);
      const hcl = makeSmallByproduct('bp-hcl-est', [[1, 17, 260, 190, 1]], []);
      return {
        matched: true,
        title: `酰氯醇解/酚解成酯（${computeSummary(ester).formula} + HCl）`,
        summary: `「${alcNode.title}」的羟基氧亲核进攻「${acylNode.title}」的酰氯羰基，完整融合双侧骨架生成酯并脱除 HCl。`,
        newNodes: [
          { tempKey: 'prod_ester', title: `酯产物 (${computeSummary(ester).formula})`, notes: '双分子真实骨架融合产物', graph: ester },
          { tempKey: 'prod_hcl', title: '氯化氢 (HCl)', notes: '脱酸副产物', graph: hcl },
        ],
        newEdges: [
          {
            reactantRefs: [`existing:${acylNode.id}`, `existing:${alcNode.id}`],
            productRefs: ['new:prod_ester', 'new:prod_hcl'],
            reagentsText: '吡啶 / Et₃N, CH₂Cl₂, 0 °C → r.t.',
            stepLabel: '酰氯酯化 (SₙAc)',
            yieldPercent: 90,
            arrowKind: 'forward',
          },
        ],
      };
    }
  }

  // 3. 醛/酮 + 伯胺 -> 真实融合亚胺/席夫碱 + H2O
  for (const [carbNode, amineNode] of pairs) {
    const carb = findAldehydeOrKetoneSite(carbNode.graph);
    const amineN = findNucleophilicAmineSite(amineNode.graph, true);
    if (carb && amineN !== null) {
      const imine = fuseTwoGraphs(carbNode.graph, carb.cId, carb.oId, amineNode.graph, amineN, 2);
      const h2o = makeSmallByproduct('bp-h2o', [[1, 8, 260, 190, 2]], []);
      return {
        matched: true,
        title: `亚胺 / 席夫碱缩合（${computeSummary(imine).formula} + H₂O）`,
        summary: `「${amineNode.title}」与「${carbNode.title}」经半胺缩醛脱水生成 C=N 亚胺，完整保留双方碳骨架，唯一副产物为水。`,
        newNodes: [
          { tempKey: 'prod_imine', title: `亚胺产物 (${computeSummary(imine).formula})`, notes: '双分子真实骨架融合产物', graph: imine },
          { tempKey: 'prod_h2o', title: '水 (H₂O)', notes: '缩合脱水副产物', graph: h2o },
        ],
        newEdges: [
          {
            reactantRefs: [`existing:${carbNode.id}`, `existing:${amineNode.id}`],
            productRefs: ['new:prod_imine', 'new:prod_h2o'],
            reagentsText: 'AcOH (cat.), 4 Å 分子筛',
            stepLabel: '亚胺缩合',
            yieldPercent: 89,
            arrowKind: 'forward',
          },
        ],
      };
    }
  }

  // 4. 伯/仲单卤代烷 + 胺 -> 真实融合 N-烷基化胺 + HX（严格禁止 CHCl3 等多卤甲烷）
  for (const [halNode, amineNode] of pairs) {
    const hal = findMonoAlkylHalideSite(halNode.graph);
    const amineN = findNucleophilicAmineSite(amineNode.graph, false);
    if (hal && amineN !== null) {
      const prod = fuseTwoGraphs(halNode.graph, hal.cId, hal.xId, amineNode.graph, amineN, 1);
      const hx = makeSmallByproduct('bp-hx', [[1, hal.xZ, 260, 190, 1]], []);
      const hxSym = hal.xZ === 35 ? 'HBr' : hal.xZ === 53 ? 'HI' : 'HCl';
      return {
        matched: true,
        title: `双分子亲核取代 N-烷基化（${computeSummary(prod).formula} + ${hxSym}）`,
        summary: `「${amineNode.title}」的氮孤对电子从背面 Sₙ2 进攻单卤代烷「${halNode.title}」的 C–X 键，完整保留双方骨架并脱除 ${hxSym}。`,
        newNodes: [
          { tempKey: 'prod_nalk', title: `N-烷基胺 (${computeSummary(prod).formula})`, notes: '双分子 Sₙ2 真实融合产物', graph: prod },
          { tempKey: 'prod_hx', title: `${hxSym}`, notes: '离去基副产物', graph: hx },
        ],
        newEdges: [
          {
            reactantRefs: [`existing:${halNode.id}`, `existing:${amineNode.id}`],
            productRefs: ['new:prod_nalk', 'new:prod_hx'],
            reagentsText: 'K₂CO₃, DMF / MeCN',
            stepLabel: '双分子 Sₙ2 烷基化',
            yieldPercent: 84,
            arrowKind: 'forward',
          },
        ],
      };
    }
  }

  // 5. 基于真实 pKa 引擎的普适 Brønsted 酸碱质子转移（只要 ΔpKa = pKa(BH⁺) - pKa(HA) ≥ 2.0 即可热力学自发成盐）
  const pkaA = predictPkaAndMicrospecies(nodeA.graph);
  const pkaB = predictPkaAndMicrospecies(nodeB.graph);
  const acidBasePairs: Array<{
    acidNode: CanvasNode;
    baseNode: CanvasNode;
    acidSite: (typeof pkaA.sites)[number];
    baseSite: (typeof pkaA.sites)[number];
  }> = [];

  const aAcid = pkaA.sites.find((s) => s.kind === 'acidic');
  const bBase = [...pkaB.sites].reverse().find((s) => s.kind === 'basic');
  if (aAcid && bBase && bBase.pka - aAcid.pka >= 2.0) {
    acidBasePairs.push({ acidNode: nodeA, baseNode: nodeB, acidSite: aAcid, baseSite: bBase });
  }
  const bAcid = pkaB.sites.find((s) => s.kind === 'acidic');
  const aBase = [...pkaA.sites].reverse().find((s) => s.kind === 'basic');
  if (bAcid && aBase && aBase.pka - bAcid.pka >= 2.0) {
    acidBasePairs.push({ acidNode: nodeB, baseNode: nodeA, acidSite: bAcid, baseSite: aBase });
  }

  if (acidBasePairs.length > 0) {
    acidBasePairs.sort((x, y) => (y.baseSite.pka - y.acidSite.pka) - (x.baseSite.pka - x.acidSite.pka));
    const best = acidBasePairs[0];
    const deltaPka = Math.round((best.baseSite.pka - best.acidSite.pka) * 100) / 100;
    const deltaGKj = Math.round(-5.708 * deltaPka * 10) / 10;

    const anionGraph = cloneGraph(best.acidNode.graph);
    const aAtom = anionGraph.atoms.find((a) => a.id === best.acidSite.atomId);
    if (aAtom) {
      aAtom.formal_charge -= 1;
      if (aAtom.implicit_h > 0) aAtom.implicit_h -= 1;
    }
    const anionAnalyzed = analyzeGraphLocal(anionGraph, false).graph;

    const cationGraph = cloneGraph(best.baseNode.graph);
    const bAtom = cationGraph.atoms.find((a) => a.id === best.baseSite.atomId);
    if (bAtom) {
      bAtom.formal_charge += 1;
      bAtom.implicit_h += 1;
    }
    const cationAnalyzed = analyzeGraphLocal(cationGraph, false).graph;

    return {
      matched: true,
      title: `Brønsted 酸碱质子转移成盐（ΔpKa = +${deltaPka}，ΔG° ≈ ${deltaGKj} kJ/mol）`,
      summary: `「${best.acidNode.title}」(${best.acidSite.groupLabel}, pKa ≈ ${best.acidSite.pka}) 向「${best.baseNode.title}」(${best.baseSite.groupLabel}, 共轭酸 pKa ≈ ${best.baseSite.pka}) 定量转移质子，100% 原子与电荷守恒。`,
      newNodes: [
        { tempKey: 'prod_anion', title: `${best.acidNode.title} 共轭碱阴离子 (${computeSummary(anionAnalyzed).formula})`, notes: '去质子化阴离子', graph: anionAnalyzed },
        { tempKey: 'prod_cation', title: `${best.baseNode.title} 共轭酸阳离子 (${computeSummary(cationAnalyzed).formula})`, notes: '质子化阳离子', graph: cationAnalyzed },
      ],
      newEdges: [
        {
          reactantRefs: [`existing:${best.acidNode.id}`, `existing:${best.baseNode.id}`],
          productRefs: ['new:prod_anion', 'new:prod_cation'],
          reagentsText: `室温快平衡 (K_eq ≈ 10^${deltaPka.toFixed(1)})`,
          stepLabel: 'pKa 驱动质子转移',
          yieldPercent: 99,
          arrowKind: 'equilibrium',
        },
      ],
    };
  }

  return null;
}

/**
 * 严格重原子/碳骨架守恒审查：防止单底物模板在双分子混合时静默丢弃第二反应物的碳骨架（例如把苯酚+氯仿硬变成 CHCl2OH）。
 */
export function passesCarbonConservationGate(
  reactants: CanvasNode[],
  productGraph: ChemGraph
): boolean {
  if (reactants.length < 2) return true;
  const countC = (g: ChemGraph) => g.atoms.filter((a) => a.atomic_num === 6).length;
  const totalInC = reactants.reduce((sum, n) => sum + countC(n.graph), 0);
  const outC = countC(productGraph);
  // 若参与混合的多个反应物总共含碳，产物不得丢失超过 0 个来自另一有机分子的碳骨架
  if (totalInC > 0 && outC < totalInC) {
    return false;
  }
  return true;
}
