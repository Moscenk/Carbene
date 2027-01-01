import { refineLocal2DGeometry } from '../editor2d/geometry';
import { generateSystematicNameOffline } from './iupacEngine';
import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import { estimateKineticBarrierBep } from './propertyReactivityEngine';
import { estimateReactionDeltaGLocal } from './thermoLite';

function systematicNodeTitle(graph: ChemGraph, fallback: string): string {
  try {
    const sys = generateSystematicNameOffline(graph);
    if (sys.nameEn && sys.nameEn !== 'inorganic species' && sys.nameEn !== 'Empty' && sys.nameZh) {
      return sys.nameZh;
    }
  } catch {
    // 异常回退占位标题
  }
  return fallback;
}
import { predictPkaAndMicrospecies } from './pkaMicrospeciesEngine';
import { getSolventDescriptor } from '../data/solventDescriptors';
import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from './types';
import type { SandboxDeductionResult, SandboxReactionConditions } from './universalReactionSandbox';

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
/**
 * 将片段 B 刚性旋转并平移，使 anchorB 精准落在 anchorA 外露方向 46 px 处，
 * 且 B 的其余骨架向外延伸、无原子穿模重叠，彻底消除跨分子超长畸形键。
 */
function alignFragmentBToAnchorA(
  atomsA: AtomNode[],
  bondsA: BondEdge[],
  anchorAId: number,
  atomsB: AtomNode[],
  bondsB: BondEdge[],
  anchorBId: number,
  bondLen = 46
): AtomNode[] {
  const aMap = new Map(atomsA.map((a) => [a.id, a]));
  const bMap = new Map(atomsB.map((a) => [a.id, a]));
  const anchorA = aMap.get(anchorAId);
  const anchorB = bMap.get(anchorBId);
  if (!anchorA || !anchorB) {
    return atomsB.map((a) => ({ ...a, pos_3d: null }));
  }

  // 计算 A 上 anchorA 的外露方向（背离其邻居与 A 质心）
  const nbsA = bondsA
    .map((b) => (b.from === anchorAId ? b.to : b.to === anchorAId ? b.from : null))
    .filter((id): id is number => id !== null)
    .map((id) => aMap.get(id))
    .filter((a): a is AtomNode => Boolean(a));
  let outAx = 0;
  let outAy = 0;
  for (const nb of nbsA) {
    outAx += anchorA.pos_2d[0] - nb.pos_2d[0];
    outAy += anchorA.pos_2d[1] - nb.pos_2d[1];
  }
  if (Math.hypot(outAx, outAy) < 1e-3 && atomsA.length > 1) {
    const cxA = atomsA.reduce((s, a) => s + a.pos_2d[0], 0) / atomsA.length;
    const cyA = atomsA.reduce((s, a) => s + a.pos_2d[1], 0) / atomsA.length;
    outAx = anchorA.pos_2d[0] - cxA;
    outAy = anchorA.pos_2d[1] - cyA;
  }
  const normA = Math.hypot(outAx, outAy);
  const baseDirA: [number, number] = normA > 1e-3 ? [outAx / normA, outAy / normA] : [1, 0];

  // 计算 B 从 anchorB 指向自身骨架主体的方向
  const nbsB = bondsB
    .map((b) => (b.from === anchorBId ? b.to : b.to === anchorBId ? b.from : null))
    .filter((id): id is number => id !== null)
    .map((id) => bMap.get(id))
    .filter((a): a is AtomNode => Boolean(a));
  let bodyBx = 0;
  let bodyBy = 0;
  for (const nb of nbsB) {
    bodyBx += nb.pos_2d[0] - anchorB.pos_2d[0];
    bodyBy += nb.pos_2d[1] - anchorB.pos_2d[1];
  }
  if (Math.hypot(bodyBx, bodyBy) < 1e-3 && atomsB.length > 1) {
    const cxB = atomsB.reduce((s, a) => s + a.pos_2d[0], 0) / atomsB.length;
    const cyB = atomsB.reduce((s, a) => s + a.pos_2d[1], 0) / atomsB.length;
    bodyBx = cxB - anchorB.pos_2d[0];
    bodyBy = cyB - anchorB.pos_2d[1];
  }
  const normB = Math.hypot(bodyBx, bodyBy);
  const baseDirB: [number, number] = normB > 1e-3 ? [bodyBx / normB, bodyBy / normB] : [1, 0];

  // 在多个候选角偏移（0°, ±30°, ±60°, ±90°, 180°）中挑选最小间距最大、零重叠的最佳摆放
  const candidateOffsets = [0, 0.52, -0.52, 1.05, -1.05, 1.57, -1.57, Math.PI];
  let bestCoords: Array<[number, number]> | null = null;
  let bestMinDist = -1;

  for (const deltaAngle of candidateOffsets) {
    const dirA: [number, number] = [
      baseDirA[0] * Math.cos(deltaAngle) - baseDirA[1] * Math.sin(deltaAngle),
      baseDirA[0] * Math.sin(deltaAngle) + baseDirA[1] * Math.cos(deltaAngle),
    ];
    const targetBx = anchorA.pos_2d[0] + dirA[0] * bondLen;
    const targetBy = anchorA.pos_2d[1] + dirA[1] * bondLen;
    const rot = Math.atan2(dirA[1], dirA[0]) - Math.atan2(baseDirB[1], baseDirB[0]);
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);

    const coords: Array<[number, number]> = atomsB.map((a) => {
      const rx = a.pos_2d[0] - anchorB.pos_2d[0];
      const ry = a.pos_2d[1] - anchorB.pos_2d[1];
      return [
        Math.round((targetBx + rx * cosR - ry * sinR) * 10) / 10,
        Math.round((targetBy + rx * sinR + ry * cosR) * 10) / 10,
      ];
    });

    let minDist = Infinity;
    for (const aa of atomsA) {
      for (const [bx, by] of coords) {
        const d = Math.hypot(aa.pos_2d[0] - bx, aa.pos_2d[1] - by);
        if (d < minDist) minDist = d;
      }
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      bestCoords = coords;
    }
  }

  return atomsB.map((a, idx) => ({
    ...a,
    pos_2d: bestCoords ? bestCoords[idx] : a.pos_2d,
    pos_3d: null,
  }));
}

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
  const atomsA: AtomNode[] = (removeAtomA !== null ? aClone.atoms.filter((a) => a.id !== removeAtomA) : aClone.atoms).map((a) => ({
    ...a,
    pos_3d: null,
  }));
  const bondsA =
    removeAtomA !== null
      ? aClone.bonds.filter((b) => b.from !== removeAtomA && b.to !== removeAtomA)
      : aClone.bonds;

  const alignedAtomsB = alignFragmentBToAnchorA(atomsA, bondsA, anchorA, bClone.atoms, bClone.bonds, anchorB, 46);

  const idOffset = atomsA.reduce((m, a) => Math.max(m, a.id), 0) + 1;
  const bondOffset = bondsA.reduce((m, b) => Math.max(m, b.id), 0) + 1;

  const bIdMap = new Map<number, number>();
  const shiftedAtomsB: AtomNode[] = alignedAtomsB.map((a, idx) => {
    const newId = idOffset + idx;
    bIdMap.set(a.id, newId);
    return {
      ...a,
      id: newId,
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
  refineLocal2DGeometry(merged);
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
    // 排除酰胺、硫代酰胺、磺酰胺、磷酰胺、腈、吡啶 sp2 氮，以及吡咯/吲哚/咔唑等 6π 芳环 NH（孤对电子参与共轭，室温无亲核性）
    if (nbs.some((e) => e.bond.order >= 1.5)) continue;
    const isDeactivatedAmideLike = nbs.some((e) => {
      const nb = atomMap.get(e.to);
      if (!nb) return false;
      const nbEdges = adj.get(e.to) ?? [];
      // 酰胺 -C(=O)-NH- / 硫代酰胺 -C(=S)-NH-
      if (
        nb.atomic_num === 6 &&
        nbEdges.some(
          (x) => x.bond.order === 2 && (atomMap.get(x.to)?.atomic_num === 8 || atomMap.get(x.to)?.atomic_num === 16)
        )
      ) {
        return true;
      }
      // 磺酰胺 -SO2-NH- / 亚磺酰胺 -SO-NH-
      if (nb.atomic_num === 16 && nbEdges.some((x) => x.bond.order === 2 && atomMap.get(x.to)?.atomic_num === 8)) {
        return true;
      }
      // 磷酰胺 -P(=O)-NH-
      if (nb.atomic_num === 15 && nbEdges.some((x) => x.bond.order === 2 && atomMap.get(x.to)?.atomic_num === 8)) {
        return true;
      }
      return false;
    });
    if (isDeactivatedAmideLike) continue;
    // 排除吡咯/吲哚/咔唑/吡唑/吲唑/咪唑/三唑/四唑/嘌呤等孤对电子参与 6π 芳香共轭的环内 NH（至少连接 2 个 sp2/芳香 C 或 N）
    const sp2OrAromaticRingNeighbors = nbs.filter((e) => {
      const z = atomMap.get(e.to)?.atomic_num;
      if (z !== 6 && z !== 7) return false;
      return (adj.get(e.to) ?? []).some((x) => x.to !== a.id && x.bond.order >= 1.5);
    }).length;
    if (sp2OrAromaticRingNeighbors >= 2) continue;
    const hCount = (a.implicit_h || 0) + nbs.filter((e) => atomMap.get(e.to)?.atomic_num === 1).length;
    if (requirePrimary ? hCount >= 2 : hCount >= 1) return a.id;
  }
  return null;
}

function findHydroxylSite(graph: ChemGraph): number | null {
  const sites = findAlcoholHydroxylSites(graph);
  return sites.length > 0 ? sites[0].oId : null;
}

function findAlcoholHydroxylSites(
  graph: ChemGraph
): Array<{ oId: number; kind: 'primary' | 'secondary' | 'tertiary_or_phenol'; rank: number }> {
  const { atomMap, adj } = buildAdj(graph);
  const sites: Array<{ oId: number; kind: 'primary' | 'secondary' | 'tertiary_or_phenol'; rank: number }> = [];
  for (const a of graph.atoms) {
    if (a.atomic_num !== 8 || a.formal_charge !== 0) continue;
    const nbs = adj.get(a.id) ?? [];
    const hCount = (a.implicit_h || 0) + nbs.filter((e) => atomMap.get(e.to)?.atomic_num === 1).length;
    if (hCount < 1) continue;
    const cEdge = nbs.find((e) => e.bond.order === 1 && atomMap.get(e.to)?.atomic_num === 6);
    if (!cEdge) continue;
    const cNbs = adj.get(cEdge.to) ?? [];
    // 排除羧酸 -COOH 的羟基
    const isCarboxyl = cNbs.some((x) => x.bond.order === 2 && atomMap.get(x.to)?.atomic_num === 8);
    if (isCarboxyl) continue;
    const hasMultipleBondOnC = cNbs.some((x) => x.bond.order >= 2);
    const heavyNeighborsOnC = cNbs.filter((x) => x.to !== a.id && (atomMap.get(x.to)?.atomic_num ?? 0) !== 1).length;
    if (hasMultipleBondOnC || heavyNeighborsOnC >= 3) {
      sites.push({ oId: a.id, kind: 'tertiary_or_phenol', rank: 3 });
    } else if (heavyNeighborsOnC === 2) {
      sites.push({ oId: a.id, kind: 'secondary', rank: 2 });
    } else {
      sites.push({ oId: a.id, kind: 'primary', rank: 1 });
    }
  }
  sites.sort((x, y) => x.rank - y.rank);
  return sites;
}

function findCyclicAnhydrideSite(
  graph: ChemGraph
): { c1Id: number; c2Id: number; oBridgeId: number } | null {
  const { atomMap, adj } = buildAdj(graph);
  for (const oBridge of graph.atoms) {
    if (oBridge.atomic_num !== 8 || oBridge.formal_charge !== 0) continue;
    const heavyNbs = (adj.get(oBridge.id) ?? []).filter(
      (e) => e.bond.order === 1 && atomMap.get(e.to)?.atomic_num === 6
    );
    if (heavyNbs.length !== 2) continue;
    const c1Id = heavyNbs[0].to;
    const c2Id = heavyNbs[1].to;
    const hasCarbonyl = (cid: number) =>
      (adj.get(cid) ?? []).some(
        (e) => e.bond.order === 2 && atomMap.get(e.to)?.atomic_num === 8
      );
    if (!hasCarbonyl(c1Id) || !hasCarbonyl(c2Id)) continue;

    // 验证 c1 与 c2 在不经过 oBridge 时仍连通（即确认为环状酸酐）
    const visited = new Set<number>([c1Id]);
    const queue = [c1Id];
    let isCyclic = false;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === c2Id) {
        isCyclic = true;
        break;
      }
      for (const edge of adj.get(cur) ?? []) {
        if (edge.to === oBridge.id || visited.has(edge.to)) continue;
        visited.add(edge.to);
        queue.push(edge.to);
      }
    }
    if (isCyclic) {
      return { c1Id, c2Id, oBridgeId: oBridge.id };
    }
  }
  return null;
}

function ringOpenAnhydrideWithAlcohol(
  anhydrideGraph: ChemGraph,
  site: { c1Id: number; c2Id: number; oBridgeId: number },
  alcoholGraph: ChemGraph,
  alcOId: number
): ChemGraph {
  const aClone = cloneGraph(anhydrideGraph);
  const bClone = cloneGraph(alcoholGraph);

  // 1. 断开环状酸酐中 c1 - oBridge 单键，并把醇羟基氢转移到 oBridge 上形成 -COOH
  aClone.bonds = aClone.bonds.filter(
    (b) => !((b.from === site.c1Id && b.to === site.oBridgeId) || (b.from === site.oBridgeId && b.to === site.c1Id))
  );
  const oBridgeAtom = aClone.atoms.find((a) => a.id === site.oBridgeId);
  if (oBridgeAtom) {
    oBridgeAtom.implicit_h = (oBridgeAtom.implicit_h || 0) + 1;
  }

  // 2. 醇羟基 O 脱去 1 个 H（兼容隐式氢与显式氢）
  const bAtomMap = new Map(bClone.atoms.map((a) => [a.id, a]));
  const alcOAtom = bAtomMap.get(alcOId);
  let removedExplicitHId: number | null = null;
  if (alcOAtom && alcOAtom.implicit_h > 0) {
    alcOAtom.implicit_h -= 1;
  } else {
    const hBond = bClone.bonds.find((b) => {
      const otherId = b.from === alcOId ? b.to : b.to === alcOId ? b.from : null;
      return otherId !== null && bAtomMap.get(otherId)?.atomic_num === 1;
    });
    if (hBond) {
      removedExplicitHId = hBond.from === alcOId ? hBond.to : hBond.from;
    }
  }
  const atomsB =
    removedExplicitHId !== null
      ? bClone.atoms.filter((a) => a.id !== removedExplicitHId)
      : bClone.atoms;
  const bondsB =
    removedExplicitHId !== null
      ? bClone.bonds.filter((b) => b.from !== removedExplicitHId && b.to !== removedExplicitHId)
      : bClone.bonds;

  // 3. 合并两张图并在 c1 与 alcO 之间形成新酯键（刚性旋转对齐，消除跨分子超长键）
  const cleanAtomsA: AtomNode[] = aClone.atoms.map((a) => ({ ...a, pos_3d: null }));
  const alignedAtomsB = alignFragmentBToAnchorA(cleanAtomsA, aClone.bonds, site.c1Id, atomsB, bondsB, alcOId, 46);

  const idOffset = cleanAtomsA.reduce((m, a) => Math.max(m, a.id), 0) + 1;
  const bondOffset = aClone.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;
  const bIdMap = new Map<number, number>();
  const shiftedAtomsB: AtomNode[] = alignedAtomsB.map((a, idx) => {
    const newId = idOffset + idx;
    bIdMap.set(a.id, newId);
    return {
      ...a,
      id: newId,
    };
  });
  const shiftedBondsB: BondEdge[] = bondsB.map((b, idx) => ({
    ...b,
    id: bondOffset + idx,
    from: bIdMap.get(b.from) ?? b.from,
    to: bIdMap.get(b.to) ?? b.to,
  }));
  const newAlcOId = bIdMap.get(alcOId)!;
  const joinBond: BondEdge = {
    id: bondOffset + shiftedBondsB.length + 1,
    from: site.c1Id,
    to: newAlcOId,
    order: 1,
    stereo: 'None',
  };

  const merged: ChemGraph = {
    id: `ring-open-ester-${Date.now()}`,
    revision: 1,
    atoms: [...cleanAtomsA, ...shiftedAtomsB],
    bonds: [...aClone.bonds, ...shiftedBondsB, joinBond],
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
  refineLocal2DGeometry(merged);
  return analyzeGraphLocal(merged, true).graph;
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
function isWaterGraph(graph: ChemGraph): boolean {
  return computeSummary(graph).formula === 'H2O';
}

function findCarboxylicAcidSite(graph: ChemGraph): { cId: number; ohId: number } | null {
  const { atomMap, adj } = buildAdj(graph);
  for (const a of graph.atoms) {
    if (a.atomic_num !== 6) continue;
    const nbs = adj.get(a.id) ?? [];
    const hasCeqO = nbs.some((e) => e.bond.order === 2 && atomMap.get(e.to)?.atomic_num === 8);
    if (!hasCeqO) continue;
    const ohEdge = nbs.find((e) => {
      if (e.bond.order !== 1) return false;
      const o = atomMap.get(e.to);
      if (!o || o.atomic_num !== 8) return false;
      const oNbs = adj.get(o.id) ?? [];
      const hasExplicitH = oNbs.some((ne) => atomMap.get(ne.to)?.atomic_num === 1);
      return oNbs.length === 1 ? (o.implicit_h ?? 0) >= 1 : hasExplicitH && oNbs.length === 2;
    });
    if (ohEdge) return { cId: a.id, ohId: ohEdge.to };
  }
  return null;
}

function findHydrohalicAcidSpec(graph: ChemGraph): { xZ: number; sym: string } | null {
  const f = computeSummary(graph).formula;
  if (f === 'HBr' || f === 'BrH') return { xZ: 35, sym: 'HBr' };
  if (f === 'HCl' || f === 'ClH') return { xZ: 17, sym: 'HCl' };
  if (f === 'HI' || f === 'IH') return { xZ: 53, sym: 'HI' };
  return null;
}

export type HuckelRingClass = 'aromatic' | 'antiaromatic' | 'nonaromatic';

export interface HuckelRingInfo {
  atomIds: number[];
  bondIds: number[];
  size: number;
  piElectrons: number;
  classification: HuckelRingClass;
}

/**
 * 通用休克尔（Hückel）芳香性 / 反芳香性 / 非芳香性分类器：
 * - 搜索分子中 3–14 元基本共轭环（支持单环、五元杂芳环、带电环与稠环外周，如苯/吡啶/吡咯/呋喃/噻吩/Cp⁻/䓬正离子/萘/蒽/环丁二烯/环辛四烯）
 * - 逐原子核算连续 p 轨道共轭与 π 电子贡献：
 *   * 环内双键/芳香键原子（C, N, N+, P, O+, S+）：贡献 1 个 π 电子
 *   * 环外双键羰基/亚胺碳（C=O / C=S / C=N，如环庚三烯酮、吡啶酮）：极化提供空 p 轨道，贡献 0 个 π 电子
 *   * 带正电碳（C+）或中性硼（B）：空 p 轨道，贡献 0 个 π 电子
 *   * 带负电碳（C-，如 Cp⁻）：孤对电子入环，贡献 2 个 π 电子
 *   * 环内单键杂原子（N/O/S/P/Se，中性且非季铵/非砜）：一对孤对电子入环，贡献 2 个 π 电子
 *   * 饱和 sp³ 碳或断共轭杂原子：打断连续 p 轨道，直接判为 nonaromatic
 * - 休克尔规则正反判定：
 *   * 4n + 2（2, 6, 10, 14...）且满足平面共轭 -> 'aromatic'（芳香性，热力学稳定，保护不走普通烯烃亲电加成）
 *   * 4n（4, 8, 12...）且为小平面环（size <= 7，如环丁二烯 4π、环戊二烯正离子 4π）-> 'antiaromatic'（反芳香性，极不稳定，允许按高活性烯烃反应）
 *   * 4n 且大环易扭曲离面（size >= 8，如环辛四烯 8π 盆式构象）或未闭环共轭 -> 'nonaromatic'（非芳香性，按普通多烯反应）
 */
export function classifyHuckelRings(graph: ChemGraph): HuckelRingInfo[] {
  const { atomMap, adj } = buildAdj(graph);
  const bondByPair = new Map<string, BondEdge>();
  for (const b of graph.bonds) {
    bondByPair.set(`${b.from}-${b.to}`, b);
    bondByPair.set(`${b.to}-${b.from}`, b);
  }

  // 预计算所有属于 3–8 元环的化学键集合，使稠环芳烃（六螺烯/菲/芘/晕苯/三亚苯等）在任意 Kekulé 共振式下
  // 都能正确识别属于相邻稠环的 C=C 共享/延伸双键，不再误把 sp² 稠环碳判为打断共轭。
  const ringBondIds = new Set<number>();
  for (const b of graph.bonds) {
    const aFrom = atomMap.get(b.from);
    const aTo = atomMap.get(b.to);
    if (!aFrom || !aTo || aFrom.atomic_num === 1 || aTo.atomic_num === 1) continue;
    const dist = new Map<number, number>([[b.from, 0]]);
    const queue: number[] = [b.from];
    let foundShortCycle = false;
    while (queue.length > 0 && !foundShortCycle) {
      const cur = queue.shift()!;
      const d = dist.get(cur)!;
      if (d >= 7) continue;
      for (const e of adj.get(cur) ?? []) {
        if (e.bond.id === b.id) continue;
        if (e.to === b.to) {
          foundShortCycle = true;
          break;
        }
        if (!dist.has(e.to)) {
          dist.set(e.to, d + 1);
          queue.push(e.to);
        }
      }
    }
    if (foundShortCycle) ringBondIds.add(b.id);
  }

  // 判断原子在指定环中是否可参与连续 p 轨道共轭，并返回其 π 电子贡献（null 表示打断共轭）
  const atomPiContribution = (atomId: number, ringSet: Set<number>): number | null => {
    const a = atomMap.get(atomId);
    if (!a) return null;
    const nbs = adj.get(atomId) ?? [];
    const inRingEdges = nbs.filter((e) => ringSet.has(e.to));
    const exoEdges = nbs.filter((e) => !ringSet.has(e.to));

    // 三键（sp 杂化）不属于常规平面 sp² 芳环
    if (nbs.some((e) => e.bond.order === 3)) return null;

    const hasInRingPi = inRingEdges.some((e) => e.bond.order === 2 || e.bond.is_aromatic);
    const hasExplicitInRingDouble = inRingEdges.some((e) => e.bond.order === 2);
    if (hasInRingPi) {
      // 环内已有双键/芳香键参与 π 键
      if (a.atomic_num === 6) {
        if (a.formal_charge === 0) return 1;
        // 环键已标记 is_aromatic 时的芳香碳负离子（如 Cp⁻）与碳正离子（如䓬正离子/环丙烯正离子）
        if (!hasExplicitInRingDouble && a.formal_charge === -1) return 2;
        if (!hasExplicitInRingDouble && a.formal_charge === 1) return 0;
        return null;
      }
      if (a.atomic_num === 7) {
        if (a.formal_charge === 1) return 1;
        if (a.formal_charge === 0) {
          if (!hasExplicitInRingDouble) {
            const totalValence = nbs.reduce((s, e) => s + e.bond.order, 0) + (a.implicit_h ?? 0);
            if (totalValence === 3) return 2; // 吡咯/吲哚型芳香 -NH-/-NR-
          }
          return 1;
        }
        return null;
      }
      if (a.atomic_num === 15 && a.formal_charge === 0) return 1;
      if ((a.atomic_num === 8 || a.atomic_num === 16 || a.atomic_num === 34) && a.formal_charge === 0 && !hasExplicitInRingDouble) {
        return 2; // 呋喃/噻吩/硒吩环键已标 is_aromatic 时仍贡献 2π 孤对
      }
      if ((a.atomic_num === 8 || a.atomic_num === 16) && a.formal_charge === 1) return 1;
      if (a.atomic_num === 5 && a.formal_charge === -1) return 1;
      return null;
    }

    // 环内全单键：检查环外双键、电荷或杂原子孤对电子
    const exoDouble = exoEdges.find((e) => e.bond.order === 2 || e.bond.is_aromatic);
    if (exoDouble) {
      const exoAtom = atomMap.get(exoDouble.to);
      // 稠环芳烃/杂芳烃中属于相邻环的共享/延伸 C=C / C=N 双键：该原子本身是 sp² 共轭中心，贡献 1 π 电子
      if (
        ringBondIds.has(exoDouble.bond.id) &&
        exoAtom &&
        (exoAtom.atomic_num === 6 || exoAtom.atomic_num === 7)
      ) {
        if (a.atomic_num === 6 && a.formal_charge === 0) return 1;
        if (a.atomic_num === 7 && (a.formal_charge === 0 || a.formal_charge === 1)) return 1;
      }
      // 环外 C=O / C=S / C=N 极化（如吡啶酮、环庚三烯酮）贡献 0 π 电子
      if (a.atomic_num === 6 && exoAtom && (exoAtom.atomic_num === 8 || exoAtom.atomic_num === 16 || exoAtom.atomic_num === 7)) {
        return 0;
      }
      // 环外端基 =CH2 或 S=O / P=O 砜/亚砜打断共轭
      return null;
    }

    if (a.atomic_num === 6) {
      if (a.formal_charge === 1) return 0; // 碳正离子空 p 轨道（环丙烯正离子/䓬正离子/Cp+）
      if (a.formal_charge === -1) return 2; // 碳负离子孤对电子（Cp-）
      return null; // 中性 sp³ 碳（如 CH2）打断共轭
    }
    if (a.atomic_num === 5 && a.formal_charge === 0) return 0; // 中性硼空 p 轨道
    if (a.atomic_num === 7 && a.formal_charge === 0) {
      const totalValence = nbs.reduce((s, e) => s + e.bond.order, 0) + (a.implicit_h ?? 0);
      return totalValence <= 3 ? 2 : null; // 吡咯/吲哚类 -NH- / -NR-
    }
    if ((a.atomic_num === 8 || a.atomic_num === 16 || a.atomic_num === 34) && a.formal_charge === 0) {
      const totalValence = nbs.reduce((s, e) => s + e.bond.order, 0) + (a.implicit_h ?? 0);
      return totalValence <= 2 ? 2 : null; // 呋喃/噻吩/硒吩
    }
    if (a.atomic_num === 15 && a.formal_charge === 0) {
      const totalValence = nbs.reduce((s, e) => s + e.bond.order, 0) + (a.implicit_h ?? 0);
      return totalValence <= 3 ? 2 : null;
    }
    return null;
  };

  // 搜索所有 3–14 元简单环（去重：按规范化节点集合键去重，限制每起点搜索深度避免稠环组合爆炸）
  const seenRingKeys = new Set<string>();
  const rings: HuckelRingInfo[] = [];
  const sortedIds = graph.atoms.map((a) => a.id).sort((a, b) => a - b);

  // 快速筛选：只从度 >= 2 的重原子出发搜索环
  const ringCandidateIds = sortedIds.filter((id) => {
    const a = atomMap.get(id);
    if (!a || a.atomic_num === 1) return false;
    return (adj.get(id)?.length ?? 0) >= 2;
  });

  // 两阶段DFS搜索3-10元简单环 + 第3阶段O(V+E) 2-core最短大环BFS（11-26元：轮烯/卟啉/酞菁等）
  const evaluateRingPath = (path: number[]) => {
    const key = [...path].sort((a, b) => a - b).join(',');
    if (seenRingKeys.has(key)) return;
    seenRingKeys.add(key);
    const ringSet = new Set(path);
    let piTotal = 0, conjugated = true, exoDoubleCount = 0, hasEmptyPOrbital = false;
    for (const aid of path) {
      const contrib = atomPiContribution(aid, ringSet);
      if (contrib === null) { conjugated = false; break; }
      if (contrib === 0) hasEmptyPOrbital = true;
      piTotal += contrib;
      const hasCrossConjExoDouble = (adj.get(aid) ?? []).some((ne) => {
        if (ringSet.has(ne.to) || ne.bond.order < 2) return false;
        const exoAtom = atomMap.get(ne.to);
        if (!exoAtom) return false;
        return exoAtom.atomic_num !== 6 ? true : (adj.get(ne.to)?.length ?? 0) <= 1;
      });
      if (hasCrossConjExoDouble) exoDoubleCount += 1;
    }
    const bondIds: number[] = [];
    let hasInRingPiBond = false;
    for (let i = 0; i < path.length; i++) {
      const bd = bondByPair.get(`${path[i]}-${path[(i + 1) % path.length]}`);
      if (bd) {
        bondIds.push(bd.id);
        if (bd.order >= 2 || bd.is_aromatic) hasInRingPiBond = true;
      }
    }
    const hasFusedRingPiBond = hasInRingPiBond || path.some((aid) => (adj.get(aid) ?? []).some((e) => !ringSet.has(e.to) && (e.bond.order >= 2 || e.bond.is_aromatic) && ringBondIds.has(e.bond.id)));
    if (!hasFusedRingPiBond && !hasEmptyPOrbital) conjugated = false;
    let classification: HuckelRingClass = 'nonaromatic';
    if (conjugated && piTotal >= 2) {
      if ((piTotal - 2) % 4 === 0 && exoDoubleCount <= 1) classification = 'aromatic';
      else if (piTotal % 4 === 0 && exoDoubleCount === 0) classification = path.length <= 7 ? 'antiaromatic' : 'nonaromatic';
    }
    rings.push({ atomIds: [...path], bondIds, size: path.length, piElectrons: conjugated ? piTotal : 0, classification });
  };
  const runRingDfsPass = (minLen: number, maxLen: number, maxSteps: number) => {
    let dfsSteps = 0;
    for (const startId of ringCandidateIds) {
      if (dfsSteps >= maxSteps) break;
      const path: number[] = [startId];
      const inPath = new Set<number>([startId]);
      const dfs = (cur: number) => {
        if (++dfsSteps > maxSteps) return;
        for (const e of adj.get(cur) ?? []) {
          const nxt = e.to;
          if (nxt === startId && path.length >= minLen) { evaluateRingPath(path); continue; }
          if (nxt <= startId || inPath.has(nxt) || path.length >= maxLen || (adj.get(nxt)?.length ?? 0) < 2) continue;
          path.push(nxt); inPath.add(nxt); dfs(nxt); path.pop(); inPath.delete(nxt);
        }
      };
      dfs(startId);
    }
  };
  runRingDfsPass(3, 7, 12000);
  runRingDfsPass(8, 10, 4000);
  // 阶段3：2-core中不属于3-8元小环的共价键（如[18]轮烯键、卟啉/酞菁C_α-C_meso桥键）求最短大环（11-26元）
  const coreDeg = new Map<number, number>();
  const inCore = new Set<number>();
  const pruneQ: number[] = [];
  for (const a of graph.atoms) {
    if (a.atomic_num <= 1 || a.atomic_num > 18) continue;
    const d = (adj.get(a.id) ?? []).filter((e) => { const z = atomMap.get(e.to)?.atomic_num ?? 0; return z > 1 && z <= 18; }).length;
    coreDeg.set(a.id, d); inCore.add(a.id);
    if (d <= 1) pruneQ.push(a.id);
  }
  while (pruneQ.length > 0) {
    const u = pruneQ.pop()!;
    if (!inCore.delete(u)) continue;
    for (const e of adj.get(u) ?? []) {
      if (!inCore.has(e.to)) continue;
      const nd = (coreDeg.get(e.to) ?? 1) - 1;
      coreDeg.set(e.to, nd);
      if (nd <= 1) pruneQ.push(e.to);
    }
  }
  const macroPaths: number[][] = [];
  for (const b of graph.bonds) {
    if (ringBondIds.has(b.id) || !inCore.has(b.from) || !inCore.has(b.to)) continue;
    const prev = new Map<number, number>([[b.from, -1]]);
    const dist = new Map<number, number>([[b.from, 0]]);
    const bfsQ: number[] = [b.from];
    let found = false;
    while (bfsQ.length > 0 && !found) {
      const cur = bfsQ.shift()!;
      const cd = dist.get(cur)!;
      if (cd >= 25) continue;
      for (const e of adj.get(cur) ?? []) {
        if (e.bond.id === b.id || !inCore.has(e.to) || dist.has(e.to)) continue;
        dist.set(e.to, cd + 1); prev.set(e.to, cur);
        if (e.to === b.to) { found = true; break; }
        bfsQ.push(e.to);
      }
    }
    if (found) {
      const cyc: number[] = [];
      let cur = b.to;
      while (cur !== -1) { cyc.push(cur); cur = prev.get(cur) ?? -1; }
      if (cyc.length >= 11 && cyc.length <= 26) {
        macroPaths.push(cyc);
        for (let i = 0; i < cyc.length; i++) {
          const bd = bondByPair.get(`${cyc[i]}-${cyc[(i + 1) % cyc.length]}`);
          if (bd) ringBondIds.add(bd.id);
        }
      }
    }
  }
  for (const cyc of macroPaths) evaluateRingPath(cyc);
  return rings;
}

/** 返回所有被 Hückel 4n+2 芳香环保护的键 ID 集合（反芳香 4n 环与非芳香环不在此列，允许按烯烃反应） */
function getHuckelAromaticBondIds(graph: ChemGraph): Set<number> {
  const aromaticBonds = new Set<number>();
  for (const r of classifyHuckelRings(graph)) {
    if (r.classification === 'aromatic') {
      for (const bid of r.bondIds) aromaticBonds.add(bid);
    }
  }
  return aromaticBonds;
}

function findAlkeneDoubleBond(graph: ChemGraph): { moreSubC: number; lessSubC: number; bondId: number } | null {
  const { atomMap, adj } = buildAdj(graph);
  const huckelAromaticBonds = getHuckelAromaticBondIds(graph);
  const totalH = (a: AtomNode): number => {
    const expH = (adj.get(a.id) ?? []).filter((e) => atomMap.get(e.to)?.atomic_num === 1).length;
    return (a.implicit_h ?? 0) + expH;
  };
  for (const b of graph.bonds) {
    if (b.order !== 2 || b.is_aromatic) continue;
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (!a1 || !a2 || a1.atomic_num !== 6 || a2.atomic_num !== 6) continue;
    if (a1.is_aromatic || a2.is_aromatic) continue;
    // 基于 Hückel 4n+2 规则保护芳香环双键；反芳香环（4n，如环丁二烯）与非芳香环（如环辛四烯、环己烯）照常放行
    if (huckelAromaticBonds.has(b.id)) continue;
    const h1 = totalH(a1);
    const h2 = totalH(a2);
    return h1 <= h2
      ? { moreSubC: a1.id, lessSubC: a2.id, bondId: b.id }
      : { moreSubC: a2.id, lessSubC: a1.id, bondId: b.id };
  }
  return null;
}

function findAlkaliHydroxideSpec(graph: ChemGraph): { metalZ: number; metalSym: string } | null {
  const f = computeSummary(graph).formula;
  if (f === 'HNaO' || f === 'NaOH' || f === 'NaHO') return { metalZ: 11, metalSym: 'Na' };
  if (f === 'HKO' || f === 'KOH' || f === 'KHO') return { metalZ: 19, metalSym: 'K' };
  if (f === 'HLiO' || f === 'LiOH' || f === 'LiHO') return { metalZ: 3, metalSym: 'Li' };
  return null;
}

function isNaBH4Graph(graph: ChemGraph): boolean {
  const f = computeSummary(graph).formula;
  return f === 'BH4Na' || f === 'NaBH4' || f === 'H4BNa';
}

function findNeutralAlHydrideSite(graph: ChemGraph): { alId: number; explicitHId?: number } | null {
  const { atomMap, adj } = buildAdj(graph);
  for (const a of graph.atoms) {
    if (a.atomic_num !== 13 || a.formal_charge !== 0) continue;
    const hEdge = (adj.get(a.id) ?? []).find(
      (e) => e.bond.order === 1 && atomMap.get(e.to)?.atomic_num === 1
    );
    if (hEdge) {
      return { alId: a.id, explicitHId: hEdge.to };
    }
    if ((a.implicit_h ?? 0) >= 1) {
      return { alId: a.id };
    }
  }
  return null;
}

function countCarbonylSites(graph: ChemGraph): number {
  const { atomMap, adj } = buildAdj(graph);
  let count = 0;
  for (const a of graph.atoms) {
    if (a.atomic_num !== 6) continue;
    const hasCO = (adj.get(a.id) ?? []).some(
      (e) => e.bond.order === 2 && atomMap.get(e.to)?.atomic_num === 8
    );
    if (hasCO) count += 1;
  }
  return count;
}

export function tryBimolecularGraphCoupling(
  nodeA: CanvasNode,
  nodeB: CanvasNode,
  cond?: SandboxReactionConditions
): SandboxDeductionResult | null {
  const res = tryBimolecularGraphCouplingCore(nodeA, nodeB, cond);
  if (!res || !res.matched || res.newNodes.length === 0) return res;
  if (typeof res.deltaGKjMol === 'number' && typeof res.deltaGDaggerKjMol === 'number') return res;
  const tempK = cond?.tempK ?? 298.15;
  const pBar = cond?.pressureBar ?? 1.0;
  const thermo = estimateReactionDeltaGLocal(
    [{ graph: nodeA.graph, coeff: 1 }, { graph: nodeB.graph, coeff: 1 }],
    res.newNodes.map((n) => ({ graph: n.graph, coeff: 1 })),
    tempK,
    pBar
  );
  const deltaG = typeof res.deltaGKjMol === 'number' ? res.deltaGKjMol : (thermo.reliableDeltaGKjMol ?? thermo.deltaGKjMol ?? -35.0);
  const kin = estimateKineticBarrierBep(res.reactionClass ?? 'bimolecular_organic', deltaG, tempK);
  return {
    ...res,
    deltaGKjMol: Math.round(deltaG * 10) / 10,
    deltaGDaggerKjMol: typeof res.deltaGDaggerKjMol === 'number' ? res.deltaGDaggerKjMol : Math.round(kin.deltaGDaggerKjMol * 10) / 10,
    halfLifeLabel: res.halfLifeLabel ?? kin.halfLifeLabel,
  };
}

function tryBimolecularGraphCouplingCore(
  nodeA: CanvasNode,
  nodeB: CanvasNode,
  cond?: SandboxReactionConditions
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
          { tempKey: 'prod_amide', title: systematicNodeTitle(amide, `酰胺产物 (${computeSummary(amide).formula})`), notes: '双分子真实骨架融合产物', graph: amide },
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
          { tempKey: 'prod_ester', title: systematicNodeTitle(ester, `酯产物 (${computeSummary(ester).formula})`), notes: '双分子真实骨架融合产物', graph: ester },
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

  // 2a. 酰氯 + 水 -> 羧酸 + HCl（100% 守恒水解）
  for (const [acylNode, waterNode] of pairs) {
    const acyl = findAcylChlorideSite(acylNode.graph);
    if (acyl && isWaterGraph(waterNode.graph)) {
      const oAtom = waterNode.graph.atoms.find((a) => a.atomic_num === 8);
      if (oAtom) {
        const acid = fuseTwoGraphs(acylNode.graph, acyl.cId, acyl.clId, waterNode.graph, oAtom.id, 1);
        const hcl = makeSmallByproduct('bp-hcl-hyd', [[1, 17, 260, 190, 1]], []);
        return {
          matched: true,
          title: `酰氯水解成羧酸（${computeSummary(acid).formula} + HCl）`,
          summary: `水分子亲核进攻「${acylNode.title}」的酰氯羰基碳，经四面体中间体迅速消除 HCl，定量生成羧酸（${computeSummary(acid).formula}），100% 原子与电荷守恒。`,
          newNodes: [
            { tempKey: 'prod_acid', title: systematicNodeTitle(acid, `羧酸产物 (${computeSummary(acid).formula})`), notes: '酰氯水解产物', graph: acid },
            { tempKey: 'prod_hcl', title: '氯化氢 (HCl)', notes: '水解副产物', graph: hcl },
          ],
          newEdges: [
            {
              reactantRefs: [`existing:${acylNode.id}`, `existing:${waterNode.id}`],
              productRefs: ['new:prod_acid', 'new:prod_hcl'],
              reagentsText: '室温剧烈放热水解',
              stepLabel: '酰氯水解 (SₙAc)',
              yieldPercent: 98,
              arrowKind: 'forward',
            },
          ],
        };
      }
    }
  }

  // 2c. 费歇尔酯化（羧酸 + 醇，需酸催化且加热 ≥ 330 K）-> 酯 + H2O（100% 守恒）
  const isAcidCat = Boolean(cond?.catalyst && /acid|h2so4|hcl|tsoh|酸/i.test(cond.catalyst));
  if (isAcidCat && (cond?.tempK ?? 298) >= 330) {
    for (const [acidNode, alcNode] of pairs) {
      const acidSite = findCarboxylicAcidSite(acidNode.graph);
      const alcSites = findAlcoholHydroxylSites(alcNode.graph);
      if (acidSite && alcSites.length > 0) {
        const ester = fuseTwoGraphs(acidNode.graph, acidSite.cId, acidSite.ohId, alcNode.graph, alcSites[0].oId, 1);
        const esterFormula = computeSummary(ester).formula;
        const esterTitle = systematicNodeTitle(ester, `酯产物 (${esterFormula})`);
        const h2o = makeSmallByproduct('bp-h2o-fischer', [[1, 8, 260, 190, 2]], []);
        return {
          matched: true,
          title: `Fischer 酸催化酯化（${esterTitle} + H₂O）`,
          summary: `在酸催化与加热（${Math.round(cond?.tempK ?? 353)} K）条件下，「${acidNode.title}」与「${alcNode.title}」发生可逆脱水酯化，生成 ${esterTitle} 与水（ΔG ≈ -4 kJ/mol，ΔG‡ ≈ 82 kJ/mol，100% 原子与电荷守恒）。`,
          deltaGKjMol: -4,
          deltaGDaggerKjMol: 82,
          newNodes: [
            { tempKey: 'prod_fischer_ester', title: esterTitle, notes: 'Fischer 酯化主产物', graph: ester },
            { tempKey: 'prod_h2o', title: '水 (H₂O)', notes: '酯化脱水副产物', graph: h2o },
          ],
          newEdges: [
            {
              reactantRefs: [`existing:${acidNode.id}`, `existing:${alcNode.id}`],
              productRefs: ['new:prod_fischer_ester', 'new:prod_h2o'],
              reagentsText: 'H⁺ (cat.), Δ 回流分水',
              stepLabel: 'Fischer 酯化',
              yieldPercent: 85,
              arrowKind: 'equilibrium',
            },
          ],
        };
      }
    }
  }

  // 2b. 环状酸酐 + 醇/多元醇 -> 真实开环酯化单酯产物（100% 原子与电荷守恒，无小分子副产物）
  for (const [anhNode, alcNode] of pairs) {
    const anhSite = findCyclicAnhydrideSite(anhNode.graph);
    const alcSites = findAlcoholHydroxylSites(alcNode.graph);
    if (anhSite && alcSites.length > 0) {
      const primarySite = alcSites[0];
      const esterAcid = ringOpenAnhydrideWithAlcohol(anhNode.graph, anhSite, alcNode.graph, primarySite.oId);
      const prodFormula = computeSummary(esterAcid).formula;
      const hasSecondary = alcSites.some((s) => s.kind === 'secondary');
      const siteDesc =
        primarySite.kind === 'primary'
          ? '伯羟基 (-CH₂OH)'
          : primarySite.kind === 'secondary'
            ? '仲羟基 (-CH(R)OH)'
            : '羟基';
      return {
        matched: true,
        title: `环状酸酐开环酯化（${prodFormula}）`,
        summary: `「${alcNode.title}」的${siteDesc}亲核进攻环状酸酐「${anhNode.title}」的羰基碳，发生开环酰基转移，1:1 生成同时含酯基与游离羧基（-COOH）的开环单酯（${prodFormula}），原子与电荷 100% 守恒。${
          hasSecondary ? '（多元醇中伯羟基位阻更小为动力学主产物，仲羟基存在竞争开环路径）' : ''
        }`,
        competingPathways: hasSecondary
          ? [
              {
                label: '仲羟基竞争开环酯化 / 过量缩聚',
                severity: 'info',
                estimatedShare: '10%–25%（随温度与酸酐当量升高）',
                mechanism: '多元醇仲羟基位阻高于伯羟基，常温 1:1 优先生成伯醇单酯；高温或过量酸酐下可继续生成二酯/聚酯。',
                sideProducts: '同分异构单酯或缩聚寡聚物',
              },
            ]
          : undefined,
        newNodes: [
          {
            tempKey: 'prod_ring_open_ester',
            title: systematicNodeTitle(esterAcid, `开环单酯酸产物 (${prodFormula})`),
            notes: '环状酸酐开环酯化真实拓扑产物（含酯基与 -COOH）',
            graph: esterAcid,
          },
        ],
        newEdges: [
          {
            reactantRefs: [`existing:${anhNode.id}`, `existing:${alcNode.id}`],
            productRefs: ['new:prod_ring_open_ester'],
            reactantCoeffs: [1, 1],
            productCoeffs: [1],
            reagentsText: '60–110 °C（或 DMAP / 对甲苯磺酸催化）',
            stepLabel: '环状酸酐开环酯化',
            yieldPercent: 91,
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
        deltaGKjMol: -22,
        newNodes: [
          { tempKey: 'prod_imine', title: systematicNodeTitle(imine, `亚胺产物 (${computeSummary(imine).formula})`), notes: '双分子真实骨架融合产物', graph: imine },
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
          { tempKey: 'prod_nalk', title: systematicNodeTitle(prod, `N-烷基胺 (${computeSummary(prod).formula})`), notes: '双分子 Sₙ2 真实融合产物', graph: prod },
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

  // 4b. 伯/仲单卤代烷 + 碱金属氢氧化物 (NaOH/KOH) -> Sₙ2 醇 + 卤化钠/钾（100% 守恒）
  for (const [halNode, baseNode] of pairs) {
    const hal = findMonoAlkylHalideSite(halNode.graph);
    const alkBase = findAlkaliHydroxideSpec(baseNode.graph);
    if (hal && alkBase) {
      const ohOnly = makeSmallByproduct('tmp-oh', [[1, 8, 260, 190, 2]], []);
      const alcohol = fuseTwoGraphs(halNode.graph, hal.cId, hal.xId, ohOnly, 1, 1);
      const mxRaw: ChemGraph = {
        id: `bp-mx-${Date.now()}`,
        revision: 1,
        atoms: [
          { id: 1, atomic_num: alkBase.metalZ, formal_charge: 1, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [220, 190], pos_3d: null },
          { id: 2, atomic_num: hal.xZ, formal_charge: -1, lone_pairs: 4, radical_electrons: 0, implicit_h: 0, pos_2d: [290, 190], pos_3d: null },
        ],
        bonds: [],
        overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
      };
      const mx = analyzeGraphLocal(mxRaw, false).graph;
      const xSym = hal.xZ === 35 ? 'Br' : hal.xZ === 53 ? 'I' : 'Cl';
      return {
        matched: true,
        title: `卤代烷双分子亲核取代水解（Sₙ2 · ${computeSummary(alcohol).formula} + ${alkBase.metalSym}${xSym}）`,
        summary: `OH⁻ 背面 Sₙ2 进攻「${halNode.title}」的 C–${xSym} 键，生成醇（${computeSummary(alcohol).formula}）与 ${alkBase.metalSym}${xSym}，100% 原子与电荷守恒（高温/强碱醇溶液存在 E2 消除竞争）。`,
        newNodes: [
          { tempKey: 'prod_alc', title: systematicNodeTitle(alcohol, `醇产物 (${computeSummary(alcohol).formula})`), notes: 'Sₙ2 取代主产物', graph: alcohol },
          { tempKey: 'prod_mx', title: `${alkBase.metalSym}${xSym}`, notes: '卤化盐副产物', graph: mx },
        ],
        newEdges: [
          {
            reactantRefs: [`existing:${halNode.id}`, `existing:${baseNode.id}`],
            productRefs: ['new:prod_alc', 'new:prod_mx'],
            reagentsText: `${alkBase.metalSym}OH (aq), Sₙ2`,
            stepLabel: 'Sₙ2 亲核取代',
            yieldPercent: 86,
            arrowKind: 'forward',
          },
        ],
      };
    }
  }

  // 4c. 烯烃 / 共轭二烯 + 氢卤酸 (HBr/HCl/HI) -> 亲电加成（区分共轭二烯 1,2- vs 1,4-竞争与孤立烯烃马氏加成，100% 守恒）
  for (const [alkNode, hxNode] of pairs) {
    const db = findAlkeneDoubleBond(alkNode.graph);
    const hx = findHydrohalicAcidSpec(hxNode.graph);
    if (db && hx) {
      // 检测是否为共轭 1,3-二烯（C1=C2-C3=C4）：与孤立烯烃区分 1,2-动力学控制 vs 1,4-热力学控制
      const findConjugatedDiene = (g: ChemGraph): { c1: number; c2: number; c3: number; c4: number; b12Id: number; b23Id: number; b34Id: number } | null => {
        const doubleBonds = g.bonds.filter((b) => b.order === 2);
        const atomById = new Map(g.atoms.map((a) => [a.id, a]));
        for (let i = 0; i < doubleBonds.length; i++) {
          const db1 = doubleBonds[i];
          const a1 = atomById.get(db1.from);
          const a2 = atomById.get(db1.to);
          if (!a1 || !a2 || a1.atomic_num !== 6 || a2.atomic_num !== 6) continue;
          for (let j = i + 1; j < doubleBonds.length; j++) {
            const db2 = doubleBonds[j];
            const a3 = atomById.get(db2.from);
            const a4 = atomById.get(db2.to);
            if (!a3 || !a4 || a3.atomic_num !== 6 || a4.atomic_num !== 6) continue;
            const pairsEnd: Array<[number, number, number, number]> = [
              [db1.from, db1.to, db2.from, db2.to],
              [db1.from, db1.to, db2.to, db2.from],
              [db1.to, db1.from, db2.from, db2.to],
              [db1.to, db1.from, db2.to, db2.from],
            ];
            for (const [c1, c2, c3, c4] of pairsEnd) {
              if (c2 === c3 || c1 === c4) continue;
              const link = g.bonds.find(
                (b) => b.order === 1 && ((b.from === c2 && b.to === c3) || (b.from === c3 && b.to === c2))
              );
              if (link) {
                return { c1, c2, c3, c4, b12Id: db1.id, b23Id: link.id, b34Id: db2.id };
              }
            }
          }
        }
        return null;
      };

      const diene = findConjugatedDiene(alkNode.graph);
      const tempK = cond?.tempK ?? 298.15;
      const isPolarSolvent =
        cond?.solvent === 'water' ||
        cond?.solvent === 'protic_alcohol' ||
        cond?.solvent === 'dmso' ||
        cond?.solvent === 'dmf' ||
        cond?.solvent === 'acetonitrile';

      if (diene) {
        const prod = cloneGraph(alkNode.graph);
        const b12 = prod.bonds.find((b) => b.id === diene.b12Id);
        const b23 = prod.bonds.find((b) => b.id === diene.b23Id);
        const b34 = prod.bonds.find((b) => b.id === diene.b34Id);
        const c1Atom = prod.atoms.find((a) => a.id === diene.c1);
        const c2Atom = prod.atoms.find((a) => a.id === diene.c2);
        const c4Atom = prod.atoms.find((a) => a.id === diene.c4);
        if (b12 && b23 && b34 && c1Atom && c2Atom && c4Atom) {
          const prefer14 = tempK > 310 || isPolarSolvent;
          c1Atom.implicit_h = (c1Atom.implicit_h ?? 0) + 1;
          const targetC = prefer14 ? c4Atom : c2Atom;
          const refC = prefer14 ? c2Atom : c1Atom;
          if (prefer14) {
            b12.order = 1;
            b23.order = 2;
            b34.order = 1;
          } else {
            b12.order = 1;
          }
          const maxAtomId = prod.atoms.reduce((m, a) => Math.max(m, a.id), 0);
          const maxBondId = prod.bonds.reduce((m, b) => Math.max(m, b.id), 0);
          const dx = targetC.pos_2d[0] - refC.pos_2d[0];
          const dy = targetC.pos_2d[1] - refC.pos_2d[1];
          const len = Math.hypot(dx, dy) || 1;
          const xAtom: AtomNode = {
            id: maxAtomId + 1,
            atomic_num: hx.xZ,
            formal_charge: 0,
            lone_pairs: 3,
            radical_electrons: 0,
            implicit_h: 0,
            pos_2d: [targetC.pos_2d[0] - (dy / len) * 46, targetC.pos_2d[1] + (dx / len) * 46],
            pos_3d: null,
          };
          prod.atoms.forEach((a) => { a.pos_3d = null; });
          prod.atoms.push(xAtom);
          prod.bonds.push({ id: maxBondId + 1, from: targetC.id, to: xAtom.id, order: 1, stereo: 'None' });
          const analyzed = analyzeGraphLocal(prod, true).graph;
          const pFormula = computeSummary(analyzed).formula;
          const prodTitle = systematicNodeTitle(analyzed, prefer14 ? `1,4-共轭加成产物 (${pFormula})` : `1,2-加成产物 (${pFormula})`);
          const summaryText = prefer14
            ? `「${alkNode.title}」为共轭二烯，质子化先生成共振稳定的烯丙基碳正离子；当前升温/极性介质下趋向热力学控制，以 1,4-共轭加成生成内烯丙基卤化物（${prodTitle}，以 (E)-构型为主），并伴随 1,2-加成动力学产物竞争。注意：若存在过氧化物或光照可切入自由基反马氏路径，强酸高浓度下亦有阳离子二聚风险。`
            : `「${alkNode.title}」为共轭二烯，质子化先生成共振稳定的烯丙基碳正离子；当前低温/非极性条件下趋向动力学控制（邻近离子对效应），优先生成 1,2-加成外消旋 (±)-烯丙基卤化物（${prodTitle}），并伴随热力学更稳定的 1,4-加成产物（如 (E)-1-溴丁-2-烯）竞争；升高温度或延长反应时间将发生烯丙基重排向 1,4-产物转化。注意：痕量过氧化物/光照易引发自由基反马氏加成。`;
          return {
            matched: true,
            title: `共轭二烯亲电加成（${prefer14 ? '1,4-热力学控制' : '1,2-动力学控制'} · ${hx.sym}）`,
            summary: summaryText,
            newNodes: [
              { tempKey: 'prod_hx_add', title: prodTitle, notes: `${hx.sym} 共轭二烯${prefer14 ? ' 1,4-热力学' : ' 1,2-动力学'}亲电加成产物（烯丙基卤化物）`, graph: analyzed },
            ],
            newEdges: [
              {
                reactantRefs: [`existing:${alkNode.id}`, `existing:${hxNode.id}`],
                productRefs: ['new:prod_hx_add'],
                reagentsText: `${hx.sym}，${prefer14 ? '1,4-共轭加成' : '1,2-亲电加成'}`,
                stepLabel: '亲电加成',
                yieldPercent: prefer14 ? 80 : 78,
                arrowKind: 'forward',
              },
            ],
          };
        }
      }

      const prod = cloneGraph(alkNode.graph);
      const bond = prod.bonds.find((b) => b.id === db.bondId);
      const cMore = prod.atoms.find((a) => a.id === db.moreSubC);
      const cLess = prod.atoms.find((a) => a.id === db.lessSubC);
      if (bond && cMore && cLess) {
        bond.order = 1;
        cLess.implicit_h = (cLess.implicit_h ?? 0) + 1;
        const maxAtomId = prod.atoms.reduce((m, a) => Math.max(m, a.id), 0);
        const maxBondId = prod.bonds.reduce((m, b) => Math.max(m, b.id), 0);
        const dx = cMore.pos_2d[0] - cLess.pos_2d[0];
        const dy = cMore.pos_2d[1] - cLess.pos_2d[1];
        const len = Math.hypot(dx, dy) || 1;
        const xAtom: AtomNode = {
          id: maxAtomId + 1,
          atomic_num: hx.xZ,
          formal_charge: 0,
          lone_pairs: 3,
          radical_electrons: 0,
          implicit_h: 0,
          pos_2d: [cMore.pos_2d[0] - (dy / len) * 46, cMore.pos_2d[1] + (dx / len) * 46],
          pos_3d: null,
        };
        prod.atoms.forEach((a) => { a.pos_3d = null; });
        prod.atoms.push(xAtom);
        prod.bonds.push({ id: maxBondId + 1, from: cMore.id, to: xAtom.id, order: 1, stereo: 'None' });
        const analyzed = analyzeGraphLocal(prod, true).graph;
        const isNonpolar =
          cond?.solvent === 'toluene' ||
          cond?.solvent === 'ccl4' ||
          cond?.solvent === 'dcm' ||
          cond?.solvent === 'neat';
        const nonpolarNote =
          isNonpolar
            ? '在非极性溶剂中更倾向紧离子对或协同极性路径；若混入痕量过氧化物/光照可切换为自由基反马氏加成，高浓度强酸下亦可能发生烯烃阳离子二聚。'
            : '若混入痕量过氧化物或光照可切换为自由基反马氏加成。';
        return {
          matched: true,
          title: `烯烃马氏亲电加成（${hx.sym} · ${computeSummary(analyzed).formula}）`,
          summary: `「${alkNode.title}」的双键 π 电子进攻 ${hx.sym} 质子生成高取代碳正离子/紧离子对中间体，随后卤负离子捕获生成马氏加成卤代烷（${computeSummary(analyzed).formula}），100% 原子与电荷守恒。${nonpolarNote}`,
          newNodes: [
            { tempKey: 'prod_hx_add', title: systematicNodeTitle(analyzed, `马氏加成产物 (${computeSummary(analyzed).formula})`), notes: `${hx.sym} 亲电加成产物`, graph: analyzed },
          ],
          newEdges: [
            {
              reactantRefs: [`existing:${alkNode.id}`, `existing:${hxNode.id}`],
              productRefs: ['new:prod_hx_add'],
              reagentsText: `${hx.sym}，室温亲电加成`,
              stepLabel: '马氏亲电加成',
              yieldPercent: 92,
              arrowKind: 'forward',
            },
          ],
        };
      }
    }
  }

  // 4d. 醛/酮 + NaBH4 -> 氢负离子加成生成烷氧硼氢盐中间体 [R2CH-O-BH3]- Na+（后处理质子化得醇，100% 原子与电荷守恒）
  for (const [carbNode, bhNode] of pairs) {
    const carb = findAldehydeOrKetoneSite(carbNode.graph);
    if (carb && isNaBH4Graph(bhNode.graph)) {
      const prod = cloneGraph(carbNode.graph);
      const cAtom = prod.atoms.find((a) => a.id === carb.cId);
      const oAtom = prod.atoms.find((a) => a.id === carb.oId);
      const coBond = prod.bonds.find((b) => (b.from === carb.cId && b.to === carb.oId) || (b.from === carb.oId && b.to === carb.cId));
      if (cAtom && oAtom && coBond) {
        coBond.order = 1;
        cAtom.implicit_h = (cAtom.implicit_h ?? 0) + 1;
        const isProticWorkup = cond?.solvent === 'protic_alcohol' || cond?.solvent === 'water';
        if (isProticWorkup) {
          oAtom.implicit_h = (oAtom.implicit_h ?? 0) + 1;
          prod.atoms.forEach((a) => { a.pos_3d = null; });
          const alcAnalyzed = analyzeGraphLocal(prod, false).graph;
          const alcF = computeSummary(alcAnalyzed).formula;
          const borate = makeSmallByproduct('bp-borate', [[1, 5, 220, 180, 0], [2, 8, 255, 180, 1], [3, 8, 202, 210, 1], [4, 8, 202, 150, 1]], [[1, 2, 1], [1, 3, 1], [1, 4, 1]]);
          return {
            matched: true,
            reactionClass: 'nabh4_carbonyl_reduction',
            deltaGKjMol: -88.0,
            title: `硼氢化钠羰基还原（${carbNode.title} → ${alcF}）`,
            summary: `在质子溶剂中，NaBH₄ 的氢负离子 (H⁻) 沿 Bürgi–Dunitz 角进攻「${carbNode.title}」羰基碳并经原位质子化，生成对应醇（${alcF}）与硼酸副产物。`,
            newNodes: [
              { tempKey: 'prod_alc', title: `${systematicNodeTitle(alcAnalyzed, '醇')} (${alcF})`, notes: 'NaBH₄ 质子相还原所得醇产物', graph: alcAnalyzed },
              { tempKey: 'prod_borate', title: '硼酸/硼酸盐副产物 (H₃BO₃)', notes: '硼氢化钠还原并质子解后生成的含硼副产物', graph: borate },
            ],
            newEdges: [
              {
                reactantRefs: [`existing:${carbNode.id}`, `existing:${bhNode.id}`],
                productRefs: ['new:prod_alc', 'new:prod_borate'],
                reagentsText: 'NaBH₄, MeOH / EtOH, 0 °C → r.t.',
                stepLabel: 'NaBH₄ 羰基还原',
                yieldPercent: 95,
                arrowKind: 'forward',
              },
            ],
          };
        }
        const maxAtomId = prod.atoms.reduce((m, a) => Math.max(m, a.id), 0);
        const maxBondId = prod.bonds.reduce((m, b) => Math.max(m, b.id), 0);
        const dx = oAtom.pos_2d[0] - cAtom.pos_2d[0];
        const dy = oAtom.pos_2d[1] - cAtom.pos_2d[1];
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        prod.atoms.forEach((a) => { a.pos_3d = null; });
        const bAtom: AtomNode = {
          id: maxAtomId + 1,
          atomic_num: 5,
          formal_charge: -1,
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: 3,
          pos_2d: [oAtom.pos_2d[0] + ux * 46, oAtom.pos_2d[1] + uy * 46],
          pos_3d: null,
        };
        const naAtom: AtomNode = {
          id: maxAtomId + 2,
          atomic_num: 11,
          formal_charge: 1,
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: 0,
          pos_2d: [bAtom.pos_2d[0] + ux * 42, bAtom.pos_2d[1] + uy * 42],
          pos_3d: null,
        };
        prod.atoms.push(bAtom, naAtom);
        prod.bonds.push({ id: maxBondId + 1, from: oAtom.id, to: bAtom.id, order: 1, stereo: 'None' });
        const analyzed = analyzeGraphLocal(prod, false).graph;
        return {
          matched: true,
          title: `硼氢化钠羰基还原（生成烷氧硼氢中间体，水解淬灭得醇）`,
          summary: `NaBH₄ 的氢负离子 (H⁻) 沿 Bürgi–Dunitz 角进攻「${carbNode.title}」羰基碳，生成 1:1 守恒的烷氧硼氢钠中间体（${computeSummary(analyzed).formula}）；随后经水/甲醇后处理质子化即得对应伯醇或仲醇。`,
          newNodes: [
            { tempKey: 'prod_borate', title: `烷氧硼氢钠还原中间体（淬灭得醇 · ${computeSummary(analyzed).formula}）`, notes: 'NaBH₄ 亲核氢负离子加成中间体，水解后得对应醇', graph: analyzed },
          ],
          newEdges: [
            {
              reactantRefs: [`existing:${carbNode.id}`, `existing:${bhNode.id}`],
              productRefs: ['new:prod_borate'],
              reagentsText: 'NaBH₄, MeOH / EtOH, 0 °C → r.t. (后处理 H₂O)',
              stepLabel: 'NaBH₄ 羰基还原',
              yieldPercent: 95,
              arrowKind: 'forward',
            },
          ],
        };
      }
    }
  }

  // 4e. 醛/酮/醌 + 中性有机铝氢化物（如 DIBAL-H）-> 1,2-氢负离子加成生成烷氧铝中间体（100% 原子与电荷守恒）
  for (const [carbNode, alNode] of pairs) {
    const carb = findAldehydeOrKetoneSite(carbNode.graph);
    const alSite = findNeutralAlHydrideSite(alNode.graph);
    if (carb && alSite) {
      const carbPrep = cloneGraph(carbNode.graph);
      const cAtom = carbPrep.atoms.find((a) => a.id === carb.cId);
      const oAtom = carbPrep.atoms.find((a) => a.id === carb.oId);
      const coBond = carbPrep.bonds.find(
        (b) => (b.from === carb.cId && b.to === carb.oId) || (b.from === carb.oId && b.to === carb.cId)
      );
      if (cAtom && oAtom && coBond) {
        coBond.order = 1;
        cAtom.implicit_h = (cAtom.implicit_h ?? 0) + 1;

        const alPrep = cloneGraph(alNode.graph);
        if (alSite.explicitHId !== undefined) {
          alPrep.atoms = alPrep.atoms.filter((a) => a.id !== alSite.explicitHId);
          alPrep.bonds = alPrep.bonds.filter(
            (b) => b.from !== alSite.explicitHId && b.to !== alSite.explicitHId
          );
        } else {
          const alAtom = alPrep.atoms.find((a) => a.id === alSite.alId);
          if (alAtom) {
            alAtom.implicit_h = Math.max(0, (alAtom.implicit_h ?? 0) - 1);
          }
        }

        const fused = fuseTwoGraphs(carbPrep, oAtom.id, null, alPrep, alSite.alId, 1);
        const fusedFormula = computeSummary(fused).formula;
        const isQuinone =
          countCarbonylSites(carbNode.graph) >= 2 ||
          /醌|quinone/i.test(carbNode.title);
        const neatWarning =
          cond?.solvent === 'neat'
            ? `⚠️ ${alNode.title} 为自燃性有机铝强还原剂，298 K 无溶剂直接混合放热极剧烈；实际实验需在无水甲苯/DCM/THF 中于 -78 °C → 0 °C 稀释滴加。`
            : undefined;
        const competingPathways = isQuinone
          ? [
              {
                label: '单电子/共轭 1,4-还原路径（生成对/邻苯二酚或萘氢醌）',
                severity: 'warning' as const,
                estimatedShare: '25–45%',
                mechanism: '醌环共轭体系在单电子转移或过量还原剂条件下可发生芳构化还原，淬灭后得二酚产物（如 1,4-萘二酚）。',
                sideProducts: '淬灭后产生成对二酚 / 1-萘酚（酸性后处理脱水）及 Al(OH)₃ 胶体沉淀',
              },
            ]
          : undefined;
        return {
          matched: true,
          layer0ProductsComplete: true,
          title: `有机铝氢化物羰基 1,2-还原（${alNode.title} · 生成烷氧铝中间体）`,
          summary: `${alNode.title} 的 Al–H 氢负离子对「${carbNode.title}」的亲电羰基发生 1,2-加成，生成 1:1 原子守恒的烷氧铝中间体（${fusedFormula}）；经酒石酸钾钠/稀酸水淬灭后即得对应醇${isQuinone ? '（醌类底物伴随 1,4-还原为氢醌及脱水芳构化竞争）' : ''}。`,
          safetyWarning: neatWarning,
          confidenceTier: isQuinone ? 'competing' : 'high',
          competingPathways,
          newNodes: [
            {
              tempKey: 'prod_al_alkoxide',
              title: `烷氧铝还原中间体（淬灭得醇 · ${fusedFormula}）`,
              notes: `${alNode.title} 亲核 1,2-氢负离子加成中间体，水/酒石酸钾钠淬灭得对应羟基产物`,
              graph: fused,
            },
          ],
          newEdges: [
            {
              reactantRefs: [`existing:${carbNode.id}`, `existing:${alNode.id}`],
              productRefs: ['new:prod_al_alkoxide'],
              reactantCoeffs: [1, 1],
              productCoeffs: [1],
              reagentsText: `${alNode.title}, ${cond?.solvent === 'neat' ? '建议无水甲苯/DCM' : cond?.solvent ?? '无水溶剂'}, -78 °C → 0 °C (后处理 罗谢尔盐/H₂O)`,
              stepLabel: `${alNode.title} 1,2-羰基还原`,
              yieldPercent: isQuinone ? 78 : 92,
              arrowKind: 'forward',
            },
          ],
        };
      }
    }
  }

  // 5. 基于真实 pKa 引擎的普适 Brønsted 酸碱质子转移：
  //    按溶剂介电常数分级：极性溶剂（ε ≥ 15，如水/醇/DMSO/DMF/MeCN）用 ΔpKa ≥ 2.0 触发；
  //    低极性/非极性/无溶剂（ε < 15，如 DCM/甲苯/THF/无溶剂）按成盐经验法则 Rule of 3 用 ΔpKa ≥ 3.0 触发。
  const solventDesc = getSolventDescriptor(cond?.solvent);
  const isPolarSolvent = solventDesc.dielectricEps >= 15;
  const minDeltaPka = isPolarSolvent ? 2.0 : 3.0;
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
  if (aAcid && bBase && bBase.pka >= 0 && bBase.pka - aAcid.pka >= minDeltaPka) {
    acidBasePairs.push({ acidNode: nodeA, baseNode: nodeB, acidSite: aAcid, baseSite: bBase });
  }
  const bAcid = pkaB.sites.find((s) => s.kind === 'acidic');
  const aBase = [...pkaA.sites].reverse().find((s) => s.kind === 'basic');
  if (bAcid && aBase && aBase.pka >= 0 && aBase.pka - bAcid.pka >= minDeltaPka) {
    acidBasePairs.push({ acidNode: nodeB, baseNode: nodeA, acidSite: bAcid, baseSite: aBase });
  }

  if (acidBasePairs.length > 0) {
    acidBasePairs.sort((x, y) => (y.baseSite.pka - y.acidSite.pka) - (x.baseSite.pka - x.acidSite.pka));
    const best = acidBasePairs[0];
    // Hand off organic carboxylic acid + primary/secondary amine to Rust graph_rxn amide condensation
    const acidHasCooh = best.acidNode.graph.atoms.length >= 5 && best.acidNode.graph.atoms.some((c) => {
      if (c.atomic_num !== 6) return false;
      const nbs = best.acidNode.graph.bonds
        .filter((b) => b.from === c.id || b.to === c.id)
        .map((b) => ({ order: b.order, other: best.acidNode.graph.atoms.find((a) => a.id === (b.from === c.id ? b.to : b.from)) }));
      const hasDoubleO = nbs.some((x) => x.order === 2 && x.other?.atomic_num === 8);
      const hasSingleOh = nbs.some((x) => x.order === 1 && x.other?.atomic_num === 8 && x.other.formal_charge === 0 && x.other.implicit_h === 1);
      return hasDoubleO && hasSingleOh;
    });
    const baseHasAmineNh = (best.baseNode.graph.atoms.length >= 2 || best.acidNode.graph.atoms.length >= 7) &&
      best.baseNode.graph.atoms.some((n) =>
        n.atomic_num === 7 && n.formal_charge === 0 && n.implicit_h >= 1 &&
        !best.baseNode.graph.bonds.some((b) => b.order >= 2 && (b.from === n.id || b.to === n.id))
      );
    if (acidHasCooh && baseHasAmineNh) {
      return null;
    }
    const deltaPka = Math.round((best.baseSite.pka - best.acidSite.pka) * 100) / 100;
    const deltaGKj = Math.round(-5.708 * deltaPka * 10) / 10;
    const sqrtK = Math.pow(10, deltaPka / 2);
    const eqConversionPct = Math.min(99, Math.max(50, Math.round((sqrtK / (1 + sqrtK)) * 100)));
    const isNearQuantitative = deltaPka >= 3.0;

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
      reactionClass: 'bronsted_acid_base',
      deltaGKjMol: deltaGKj,
      deltaGDaggerKjMol: 2.0,
      halfLifeLabel: '< 1 ms（瞬时）',
      title: `Brønsted 酸碱质子转移${isNearQuantitative ? '成盐' : '平衡'}（ΔpKa = +${deltaPka}，ΔG° ≈ ${deltaGKj} kJ/mol）`,
      summary: isNearQuantitative
        ? `「${best.acidNode.title}」(${best.acidSite.groupLabel}, pKa ≈ ${best.acidSite.pka}) 向「${best.baseNode.title}」(${best.baseSite.groupLabel}, 共轭酸 pKa ≈ ${best.baseSite.pka}) 近定量转移质子（1:1 理论转化率 ≈ ${eqConversionPct}%），100% 原子与电荷守恒。`
        : `在极性介质（${solventDesc.nameZh}）中，「${best.acidNode.title}」(${best.acidSite.groupLabel}, pKa ≈ ${best.acidSite.pka}) 与「${best.baseNode.title}」(${best.baseSite.groupLabel}, 共轭酸 pKa ≈ ${best.baseSite.pka}) 发生正向主导的酸碱质子转移平衡（1:1 理论转化率 ≈ ${eqConversionPct}%），100% 原子与电荷守恒。`,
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
          yieldPercent: eqConversionPct,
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
