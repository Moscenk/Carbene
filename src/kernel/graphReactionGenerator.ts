/**
 * 通用图反应候选生成器（原型）：
 * 不按分子式/名称查表，而是从图上的可转移氢、孤对电子碱位点等电子结构描述符出发，
 * 做原子/电子/电荷的图变换，再用元素+电荷守恒与热力学估算筛选候选。
 */
import { analyzeGraphLocal, cloneGraph } from './localKernel';
import { profileSpeciesLocal } from './propertyReactivityEngine';
import { estimateKineticBarrierBep } from './propertyReactivityEngine';
import { estimateReactionDeltaGLocal } from './thermoLite';
import type { CanvasNode, ChemGraph } from './types';

export interface GenericGraphCandidate {
  kind: 'proton_transfer';
  label: string;
  productGraph: ChemGraph;
  deltaGKjMol: number | null;
  deltaGDaggerKjMol: number | null;
  kinetic: 'instantaneous' | 'room_temp_feasible' | 'needs_heating_or_catalyst' | 'kinetically_blocked' | null;
}

function asNode(graph: ChemGraph, id: string): CanvasNode {
  return { id, title: id, x: 0, y: 0, notes: '', graph };
}

function mergedGraph(graphs: ChemGraph[]): ChemGraph {
  const base = cloneGraph(graphs[0]);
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
    for (const b of g.bonds) base.bonds.push({ ...b, id: nextBondId++, from: map.get(b.from)!, to: map.get(b.to)! });
  }
  return base;
}

/** 在供体分子上找可转移的 H（显式或隐式）与其携带原子，在受体分子上找孤对电子碱位点做质子转移图变换。 */
export function generateGenericGraphCandidates(reactantGraphs: ChemGraph[], tempK = 298.15): GenericGraphCandidate[] {
  const out: GenericGraphCandidate[] = [];
  for (let i = 0; i < reactantGraphs.length; i++) {
    for (let j = 0; j < reactantGraphs.length; j++) {
      if (i === j) continue;
      const donorG = reactantGraphs[i];
      const acceptorG = reactantGraphs[j];
      const acceptorProfile = profileSpeciesLocal(asNode(acceptorG, `acc-${j}`));
      const acceptorSite = acceptorProfile.donorSites.find((s) => [7, 8, 15, 16].includes(s.atomicNum));
      if (!acceptorSite) continue;
      for (const donorAtom of donorG.atoms) {
        if (![7, 8, 15, 16, 17, 35, 53].includes(donorAtom.atomic_num)) continue;
        if (!(donorAtom.implicit_h > 0)) continue;
        const donorNode = asNode(donorG, `don-${i}`);
        const donorProfile = profileSpeciesLocal(donorNode);
        // 供体氢需具备酸性特征（pKa 可用）或连有强吸电子卤素/氧的 O-H/N-H 位点
        const hasAcidicHint = (donorProfile.pkaAcid ?? null) !== null && (donorProfile.pkaAcid ?? 99) <= 12;
        const bondedToEwg = donorG.bonds.some((b) => {
          if (b.from !== donorAtom.id && b.to !== donorAtom.id) return false;
          const otherId = b.from === donorAtom.id ? b.to : b.from;
          const other = donorG.atoms.find((a) => a.id === otherId);
          return other ? [9, 17, 35, 53, 8].includes(other.atomic_num) : false;
        });
        if (!hasAcidicHint && !bondedToEwg) continue;
        const product = mergedGraph([cloneGraph(donorG), cloneGraph(acceptorG)]);
        const dAtom = product.atoms.find((a) => a.id === donorAtom.id);
        const donorMaxId = Math.max(0, ...donorG.atoms.map((a) => a.id));
        // mergedGraph 中 acceptor 原子 id 是顺序重映射；按顺序找到 acceptorSite 对应原子
        const sortedAcc = [...acceptorG.atoms];
        const accIdx = sortedAcc.findIndex((a) => a.id === acceptorSite.atomId);
        if (!dAtom || accIdx < 0) continue;
        const accAtom = product.atoms.find((a) => a.id === donorMaxId + 1 + accIdx);
        if (!accAtom) continue;
        dAtom.implicit_h -= 1;
        dAtom.formal_charge = (dAtom.formal_charge || 0) - 1;
        accAtom.implicit_h += 1;
        accAtom.formal_charge = (accAtom.formal_charge || 0) + 1;
        const analyzed = analyzeGraphLocal(product, false).graph;
        // 逐元素+电荷守恒门
        const rCounts = new Map<number, number>();
        const pCounts = new Map<number, number>();
        let rQ = 0; let pQ = 0;
        for (const g of [reactantGraphs[i], reactantGraphs[j]]) for (const a of g.atoms) {
          rCounts.set(a.atomic_num, (rCounts.get(a.atomic_num) ?? 0) + 1);
          if (a.implicit_h > 0) rCounts.set(1, (rCounts.get(1) ?? 0) + a.implicit_h);
          rQ += a.formal_charge || 0;
        }
        for (const a of analyzed.atoms) {
          pCounts.set(a.atomic_num, (pCounts.get(a.atomic_num) ?? 0) + 1);
          if (a.implicit_h > 0) pCounts.set(1, (pCounts.get(1) ?? 0) + a.implicit_h);
          pQ += a.formal_charge || 0;
        }
        const keys = new Set([...rCounts.keys(), ...pCounts.keys()]);
        let ok = rQ === pQ;
        for (const z of keys) if ((rCounts.get(z) ?? 0) !== (pCounts.get(z) ?? 0)) { ok = false; break; }
        if (!ok) continue;
        const dg = estimateReactionDeltaGLocal(
          reactantGraphs.map((g) => ({ graph: g, coeff: 1 })),
          [{ graph: analyzed, coeff: 1 }],
          tempK,
          1.0
        );
        const deltaG = dg.reliableDeltaGKjMol;
        const kin = deltaG !== null ? estimateKineticBarrierBep('acid_base', deltaG, tempK) : null;
        out.push({
          kind: 'proton_transfer',
          label: `质子转移（${donorG.id || 'donor'} → ${acceptorG.id || 'acceptor'}）`,
          productGraph: analyzed,
          deltaGKjMol: deltaG,
          deltaGDaggerKjMol: kin?.deltaGDaggerKjMol ?? null,
          kinetic: kin?.kineticVerdict ?? null,
        });
      }
    }
  }
  // 按热力学可行性排序（有数值优先，放能优先）
  out.sort((a, b) => (a.deltaGKjMol ?? 1e9) - (b.deltaGKjMol ?? 1e9));
  return out.slice(0, 8);
}
