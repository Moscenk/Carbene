/**
 * 通用图反应候选生成器：
 * 不按分子式/名称查表，而是从图上的可转移氢（显式 H 或隐式 H）、孤对电子碱位点、
 * 缺电子路易斯酸位点等电子结构描述符出发，执行原子/键/形式电荷图变换，
 * 按连通分量拆分为独立产物，再用逐元素+电荷守恒与精确配对热力学/BEP 动力学筛选排序。
 */
import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import { getChemRuntime } from './runtime/chemRuntime';
import { estimateKineticBarrierBep, profileSpeciesLocal } from './propertyReactivityEngine';
import { estimateReactionDeltaGLocal } from './thermoLite';
import type { CanvasNode, ChemGraph } from './types';

export interface GenericGraphCandidate {
  kind:
    | 'proton_transfer'
    | 'lewis_adduct'
    | 'nucleophilic_addition'
    | 'sn2_substitution'
    | 'e2_elimination'
    | 'electrophilic_addition'
    | 'diels_alder'
    | 'condensation_elimination'
    | 'redox_hydride_oxidant'
    | 'thermal_oxidation'
    | 'electron_transfer_redox'
    | 'acid_dehydration_redox';
  label: string;
  /** 参与本次基元图变换的两个反应物在输入数组中的下标 */
  reactantIndices: [number, number];
  catalystIndices?: number[];
  hazardWarning?: string | null;
  /** 合并产物超图（兼容旧测试断言） */
  productGraph: ChemGraph;
  /** 按连通分量拆分的独立产物图列表（直接用于写入画布独立卡片） */
  productGraphs: ChemGraph[];
  deltaGKjMol: number | null;
  deltaGDaggerKjMol: number | null;
  kinetic: 'instantaneous' | 'room_temp_feasible' | 'needs_heating_or_catalyst' | 'kinetically_blocked' | null;
}

function asNode(graph: ChemGraph, id: string): CanvasNode {
  return { id, title: id, x: 0, y: 0, notes: '', graph };
}

function mergedGraphWithMaps(graphs: ChemGraph[]): {
  merged: ChemGraph;
  atomMaps: Array<Map<number, number>>;
} {
  const base = cloneGraph(graphs[0]);
  const map0 = new Map<number, number>();
  for (const a of base.atoms) map0.set(a.id, a.id);
  const atomMaps: Array<Map<number, number>> = [map0];
  let nextAtomId = Math.max(0, ...base.atoms.map((a) => a.id)) + 1;
  let nextBondId = Math.max(0, ...base.bonds.map((b) => b.id)) + 1;
  for (let gi = 1; gi < graphs.length; gi++) {
    const g = graphs[gi];
    const map = new Map<number, number>();
    for (const a of g.atoms) {
      const nid = nextAtomId++;
      map.set(a.id, nid);
      base.atoms.push({ ...a, id: nid, pos_2d: [a.pos_2d[0] + gi * 120, a.pos_2d[1]] });
    }
    for (const b of g.bonds) {
      base.bonds.push({ ...b, id: nextBondId++, from: map.get(b.from)!, to: map.get(b.to)! });
    }
    atomMaps.push(map);
  }
  return { merged: base, atomMaps };
}

function splitConnectedComponents(graph: ChemGraph): ChemGraph[] {
  if (graph.atoms.length === 0) return [];
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const visited = new Set<number>();
  const comps: ChemGraph[] = [];
  let compIdx = 0;
  for (const a of graph.atoms) {
    if (visited.has(a.id)) continue;
    const queue = [a.id];
    visited.add(a.id);
    const idSet = new Set<number>([a.id]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nb of adj.get(cur) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          idSet.add(nb);
          queue.push(nb);
        }
      }
    }
    const subAtoms = graph.atoms.filter((x) => idSet.has(x.id)).map((x) => ({ ...x, pos_2d: [...x.pos_2d] as [number, number] }));
    const subBonds = graph.bonds.filter((b) => idSet.has(b.from) && idSet.has(b.to)).map((b) => ({ ...b }));
    const rawSub: ChemGraph = {
      id: `${graph.id || 'prod'}-c${compIdx++}`,
      revision: 0,
      atoms: subAtoms,
      bonds: subBonds,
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
    comps.push(analyzeGraphLocal(rawSub, false).graph);
  }
  return comps;
}

function checkElementAndChargeConservation(reactants: ChemGraph[], products: ChemGraph[]): boolean {
  const rCounts = new Map<number, number>();
  const pCounts = new Map<number, number>();
  let rQ = 0;
  let pQ = 0;
  for (const g of reactants) {
    for (const a of g.atoms) {
      rCounts.set(a.atomic_num, (rCounts.get(a.atomic_num) ?? 0) + 1);
      if (a.implicit_h > 0) rCounts.set(1, (rCounts.get(1) ?? 0) + a.implicit_h);
      rQ += a.formal_charge || 0;
    }
  }
  for (const g of products) {
    for (const a of g.atoms) {
      pCounts.set(a.atomic_num, (pCounts.get(a.atomic_num) ?? 0) + 1);
      if (a.implicit_h > 0) pCounts.set(1, (pCounts.get(1) ?? 0) + a.implicit_h);
      pQ += a.formal_charge || 0;
    }
  }
  if (rQ !== pQ) return false;
  const keys = new Set([...rCounts.keys(), ...pCounts.keys()]);
  for (const z of keys) {
    if ((rCounts.get(z) ?? 0) !== (pCounts.get(z) ?? 0)) return false;
  }
  return true;
}

/**
 * 从电子结构描述符出发生成通用图反应候选：
 * - 优先调用纯 Rust `chem-core` WASM 内核（`graph_rxn.rs`，支持质子转移 / 路易斯酸碱配位 / 极性 π 键亲核加成）；
 * - 仅在 WASM 尚未初始化的同步早期路径回退轻量 TS 实现。
 */
export function generateGenericGraphCandidates(
  reactantGraphs: ChemGraph[],
  tempK = 298.15,
  solvent = 'water'
): GenericGraphCandidate[] {
  const wasmRes = getChemRuntime().generateGraphReactionsSync({
    reactants: reactantGraphs,
    tempK,
    solvent,
    maxCandidates: 8,
  });
  if (wasmRes !== null) {
    return wasmRes.map((c) => ({
      kind: c.kind,
      label: c.label,
      reactantIndices: c.reactantIndices,
      catalystIndices: c.catalystIndices ?? [],
      hazardWarning: c.hazardWarning ?? null,
      productGraph: c.productGraph,
      productGraphs: c.productGraphs,
      deltaGKjMol: c.deltaGKjMol,
      deltaGDaggerKjMol: c.deltaGDaggerKjMol,
      kinetic: c.kinetic,
    }));
  }

  const out: GenericGraphCandidate[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < reactantGraphs.length; i++) {
    for (let j = 0; j < reactantGraphs.length; j++) {
      if (i === j) continue;
      const donorG = reactantGraphs[i];
      const acceptorG = reactantGraphs[j];
      const donorProfile = profileSpeciesLocal(asNode(donorG, `don-${i}`));
      const acceptorProfile = profileSpeciesLocal(asNode(acceptorG, `acc-${j}`));

      // --- 通道 A：质子转移（遍历受体全部孤对电子碱位点 + 供体隐式/显式可转移氢） ---
      const basicSites = acceptorProfile.donorSites.filter((s) => [7, 8, 15, 16].includes(s.atomicNum));
      const donorPka = donorProfile.pkaAcid ?? null;
      const acceptorConjPka = acceptorProfile.pkaConjAcid ?? null;
      // 严格 pKa 驱动门控：要求双方 pKa 均已识别且 ΔpKa = pKa(BH+) - pKa(HA) >= 1.5，防止弱碱/芳香氮/酯氧被羧酸假阳性质子化
      const pkaAllowsProtonTransfer =
        donorPka !== null && acceptorConjPka !== null && acceptorConjPka - donorPka >= 1.5;
      if (pkaAllowsProtonTransfer) for (const acceptorSite of basicSites) {
        for (const donorAtom of donorG.atoms) {
          if (![7, 8, 15, 16, 17, 35, 53].includes(donorAtom.atomic_num)) continue;
          const explicitHBond = donorG.bonds.find((b) => {
            if (b.order !== 1) return false;
            if (b.from !== donorAtom.id && b.to !== donorAtom.id) return false;
            const otherId = b.from === donorAtom.id ? b.to : b.from;
            return donorG.atoms.some((a) => a.id === otherId && a.atomic_num === 1);
          });
          const hasImplicitH = (donorAtom.implicit_h ?? 0) > 0;
          if (!hasImplicitH && !explicitHBond) continue;

          const hasAcidicHint = (donorProfile.pkaAcid ?? null) !== null && (donorProfile.pkaAcid ?? 99) <= 12;
          const isHalideAcid = [17, 35, 53].includes(donorAtom.atomic_num);
          const bondedToEwg = donorG.bonds.some((b) => {
            if (b.from !== donorAtom.id && b.to !== donorAtom.id) return false;
            const otherId = b.from === donorAtom.id ? b.to : b.from;
            const other = donorG.atoms.find((a) => a.id === otherId);
            return other ? [9, 17, 35, 53, 8].includes(other.atomic_num) : false;
          });
          if (!hasAcidicHint && !isHalideAcid && !bondedToEwg) continue;

          const { merged: product, atomMaps } = mergedGraphWithMaps([cloneGraph(donorG), cloneGraph(acceptorG)]);
          const dAtomId = atomMaps[0].get(donorAtom.id);
          const accAtomId = atomMaps[1].get(acceptorSite.atomId);
          if (dAtomId === undefined || accAtomId === undefined) continue;
          const dAtom = product.atoms.find((a) => a.id === dAtomId);
          const accAtom = product.atoms.find((a) => a.id === accAtomId);
          if (!dAtom || !accAtom) continue;

          if (hasImplicitH) {
            dAtom.implicit_h -= 1;
            dAtom.formal_charge = (dAtom.formal_charge || 0) - 1;
            accAtom.implicit_h = (accAtom.implicit_h || 0) + 1;
            accAtom.formal_charge = (accAtom.formal_charge || 0) + 1;
          } else if (explicitHBond) {
            const hOrigId = explicitHBond.from === donorAtom.id ? explicitHBond.to : explicitHBond.from;
            const hNewId = atomMaps[0].get(hOrigId);
            const targetBond = product.bonds.find(
              (b) => (b.from === dAtomId && b.to === hNewId) || (b.to === dAtomId && b.from === hNewId)
            );
            if (!targetBond || hNewId === undefined) continue;
            // 将显式 H 的共价键从供体迁移至受体
            targetBond.from = accAtomId;
            targetBond.to = hNewId;
            dAtom.formal_charge = (dAtom.formal_charge || 0) - 1;
            accAtom.formal_charge = (accAtom.formal_charge || 0) + 1;
          }

          const analyzed = analyzeGraphLocal(product, false).graph;
          const components = splitConnectedComponents(analyzed);
          if (!checkElementAndChargeConservation([donorG, acceptorG], components)) continue;

          const dedupKey = `pt:${components.map((c) => computeSummary(c).formula).sort().join('+')}`;
          if (seenKeys.has(dedupKey)) continue;
          seenKeys.add(dedupKey);

          // 严格只对实际参与反应的 (donorG, acceptorG) 配对计算 ΔG，避免多反应物物料错配
          const dg = estimateReactionDeltaGLocal(
            [
              { graph: donorG, coeff: 1 },
              { graph: acceptorG, coeff: 1 },
            ],
            components.map((c) => ({ graph: c, coeff: 1 })),
            tempK,
            1.0
          );
          const deltaG = dg.reliableDeltaGKjMol;
          const kin = deltaG !== null ? estimateKineticBarrierBep('acid_base', deltaG, tempK) : null;
          out.push({
            kind: 'proton_transfer',
            label: `质子转移（${computeSummary(donorG).formula} → ${computeSummary(acceptorG).formula}）`,
            reactantIndices: [i, j],
            productGraph: analyzed,
            productGraphs: components,
            deltaGKjMol: deltaG,
            deltaGDaggerKjMol: kin?.deltaGDaggerKjMol ?? null,
            kinetic: kin?.kineticVerdict ?? null,
          });
        }
      }

      // --- 通道 B：路易斯酸碱配位加合（孤对电子供体 N/O/P/S → 缺电子 B/Al/Be 三配位或碳正离子） ---
      // 排除含碱金属/碱土金属（Na/K/Li/Ca/Mg 等）的无机强碱离子对，避免抢夺两性氧化物/氢氧化物规则并析出游离金属原子
      const hasAlkaliOrAlkalineEarth = (g: ChemGraph) =>
        g.atoms.some((a) => [3, 11, 12, 19, 20, 37, 38, 55, 56].includes(a.atomic_num));
      const lewisAcceptorAtoms =
        hasAlkaliOrAlkalineEarth(donorG) || hasAlkaliOrAlkalineEarth(acceptorG)
          ? []
          : acceptorG.atoms.filter((a) => {
        const bondOrderSum = acceptorG.bonds.reduce(
          (s, b) => (b.from === a.id || b.to === a.id ? s + b.order : s),
          0
        ) + (a.implicit_h ?? 0);
        if ((a.atomic_num === 5 || a.atomic_num === 13) && bondOrderSum === 3 && (a.formal_charge || 0) === 0) {
          return true;
        }
        if (a.atomic_num === 6 && bondOrderSum === 3 && (a.formal_charge || 0) === 1) {
          return true;
        }
        return false;
      });
      if (lewisAcceptorAtoms.length > 0) {
        const donorBasicSites = donorProfile.donorSites.filter((s) => [7, 8, 15, 16].includes(s.atomicNum));
        for (const dSite of donorBasicSites) {
          for (const laAtom of lewisAcceptorAtoms) {
            const { merged: product, atomMaps } = mergedGraphWithMaps([cloneGraph(donorG), cloneGraph(acceptorG)]);
            const dAtomId = atomMaps[0].get(dSite.atomId);
            const laAtomId = atomMaps[1].get(laAtom.id);
            if (dAtomId === undefined || laAtomId === undefined) continue;
            const dAtom = product.atoms.find((a) => a.id === dAtomId);
            const aAtom = product.atoms.find((a) => a.id === laAtomId);
            if (!dAtom || !aAtom) continue;

            const nextBondId = Math.max(0, ...product.bonds.map((b) => b.id)) + 1;
            product.bonds.push({
              id: nextBondId,
              from: dAtomId,
              to: laAtomId,
              order: 1,
              stereo: 'None',
            });
            dAtom.formal_charge = (dAtom.formal_charge || 0) + 1;
            aAtom.formal_charge = (aAtom.formal_charge || 0) - 1;

            const analyzed = analyzeGraphLocal(product, false).graph;
            const components = splitConnectedComponents(analyzed);
            if (!checkElementAndChargeConservation([donorG, acceptorG], components)) continue;

            const dedupKey = `la:${components.map((c) => computeSummary(c).formula).sort().join('+')}`;
            if (seenKeys.has(dedupKey)) continue;
            seenKeys.add(dedupKey);

            const dg = estimateReactionDeltaGLocal(
              [
                { graph: donorG, coeff: 1 },
                { graph: acceptorG, coeff: 1 },
              ],
              components.map((c) => ({ graph: c, coeff: 1 })),
              tempK,
              1.0
            );
            const deltaG = dg.reliableDeltaGKjMol;
            const kin = deltaG !== null ? estimateKineticBarrierBep('addition', deltaG, tempK) : null;
            out.push({
              kind: 'lewis_adduct',
              label: `路易斯酸碱配位加合（${computeSummary(donorG).formula} → ${computeSummary(acceptorG).formula}）`,
              reactantIndices: [i, j],
              productGraph: analyzed,
              productGraphs: components,
              deltaGKjMol: deltaG,
              deltaGDaggerKjMol: kin?.deltaGDaggerKjMol ?? null,
              kinetic: kin?.kineticVerdict ?? null,
            });
          }
        }
      }
    }
  }
  // 按热力学可行性排序（有数值优先，放能优先）
  out.sort((a, b) => (a.deltaGKjMol ?? 1e9) - (b.deltaGKjMol ?? 1e9));
  return out.slice(0, 8);
}
