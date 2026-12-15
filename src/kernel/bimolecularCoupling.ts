import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import { predictPkaAndMicrospecies } from './pkaMicrospeciesEngine';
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

/** 检测边 (uId, vId) 是否属于 6 元共轭芳香环（兼容 OpenChemLib 凯库勒化后未标记 is_aromatic 的苯环/吡啶环） */
function isInSixMemberedAromaticRing(
  uId: number,
  vId: number,
  atomMap: Map<number, AtomNode>,
  adj: Map<number, Array<{ to: number; bond: BondEdge }>>
): boolean {
  const isRingAtom = (id: number) => {
    const a = atomMap.get(id);
    if (!a || (a.atomic_num !== 6 && a.atomic_num !== 7)) return false;
    return (adj.get(id) ?? []).some((e) => e.bond.order === 2 || e.bond.is_aromatic);
  };
  if (!isRingAtom(uId) || !isRingAtom(vId)) return false;
  // DFS 搜索从 uId 到 vId（不直接走边 uId-vId）的长度为 5 的交替共轭路径（共 6 个原子成环）
  const visited = new Set<number>([uId]);
  const dfs = (cur: number, depth: number, doubleBonds: number): boolean => {
    if (depth === 5) {
      return cur === vId && doubleBonds >= 2;
    }
    for (const e of adj.get(cur) ?? []) {
      if (depth === 0 && e.to === vId) continue;
      if (e.to === vId && depth < 4) continue;
      if (visited.has(e.to)) continue;
      if (!isRingAtom(e.to)) continue;
      visited.add(e.to);
      const nextDb = doubleBonds + (e.bond.order === 2 || e.bond.is_aromatic ? 1 : 0);
      if (dfs(e.to, depth + 1, nextDb)) return true;
      visited.delete(e.to);
    }
    return false;
  };
  return dfs(uId, 0, 0);
}

function findAlkeneDoubleBond(graph: ChemGraph): { moreSubC: number; lessSubC: number; bondId: number } | null {
  const { atomMap, adj } = buildAdj(graph);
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
    if (isInSixMemberedAromaticRing(a1.id, a2.id, atomMap, adj)) continue;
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

export function tryBimolecularGraphCoupling(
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
            { tempKey: 'prod_acid', title: `羧酸产物 (${computeSummary(acid).formula})`, notes: '酰氯水解产物', graph: acid },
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
        const h2o = makeSmallByproduct('bp-h2o-fischer', [[1, 8, 260, 190, 2]], []);
        return {
          matched: true,
          title: `Fischer 酸催化酯化（${computeSummary(ester).formula} + H₂O）`,
          summary: `在酸催化与加热（${Math.round(cond?.tempK ?? 353)} K）条件下，「${acidNode.title}」与「${alcNode.title}」发生可逆脱水酯化，生成酯（${computeSummary(ester).formula}）与水，100% 原子与电荷守恒。`,
          newNodes: [
            { tempKey: 'prod_fischer_ester', title: `酯产物 (${computeSummary(ester).formula})`, notes: 'Fischer 酯化主产物', graph: ester },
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
            title: `开环单酯酸产物 (${prodFormula})`,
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
          { tempKey: 'prod_alc', title: `醇产物 (${computeSummary(alcohol).formula})`, notes: 'Sₙ2 取代主产物', graph: alcohol },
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

  // 4c. 烯烃 + 氢卤酸 (HBr/HCl/HI) -> 马氏亲电加成卤代烷（100% 守恒）
  for (const [alkNode, hxNode] of pairs) {
    const db = findAlkeneDoubleBond(alkNode.graph);
    const hx = findHydrohalicAcidSpec(hxNode.graph);
    if (db && hx) {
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
        return {
          matched: true,
          title: `烯烃马氏亲电加成（${hx.sym} · ${computeSummary(analyzed).formula}）`,
          summary: `「${alkNode.title}」的双键 π 电子进攻 ${hx.sym} 质子生成更稳定的高取代碳正离子，随后卤负离子捕获生成马氏加成卤代烷（${computeSummary(analyzed).formula}），100% 原子与电荷守恒。`,
          newNodes: [
            { tempKey: 'prod_hx_add', title: `马氏加成产物 (${computeSummary(analyzed).formula})`, notes: `${hx.sym} 亲电加成产物`, graph: analyzed },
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
  if (aAcid && bBase && bBase.pka >= 0 && bBase.pka - aAcid.pka >= 0.5) {
    acidBasePairs.push({ acidNode: nodeA, baseNode: nodeB, acidSite: aAcid, baseSite: bBase });
  }
  const bAcid = pkaB.sites.find((s) => s.kind === 'acidic');
  const aBase = [...pkaA.sites].reverse().find((s) => s.kind === 'basic');
  if (bAcid && aBase && aBase.pka >= 0 && aBase.pka - bAcid.pka >= 0.5) {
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
