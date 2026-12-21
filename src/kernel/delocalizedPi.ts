import type { AtomNode, BondEdge, ChemGraph } from './types';
import { classifyHuckelRings } from './bimolecularCoupling';

export interface AromaticRingVisual {
  atomIds: number[];
  bondIds: number[];
  size: number;
  piElectrons: number;
  formula: string;
  tooltip: string;
}

export interface AcyclicDelocalizedGroup {
  centerAtomId: number;
  atomIds: number[];
  bondIds: number[];
  centers: number;
  piElectrons: number;
  formula: string;
  tooltip: string;
}

export interface DelocalizedPiAnalysis {
  aromaticRings: AromaticRingVisual[];
  aromaticBondIds: Set<number>;
  acyclicGroups: AcyclicDelocalizedGroup[];
  acyclicBondMap: Map<number, AcyclicDelocalizedGroup>;
  bondTooltipMap: Map<number, string>;
}

const SUB_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];
const SUP_DIGITS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];

function toSub(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUB_DIGITS[Number(ch)] ?? ch)
    .join('');
}

function toSup(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUP_DIGITS[Number(ch)] ?? ch)
    .join('');
}

export function formatPiNotation(centers: number, piElectrons: number): string {
  return `Π${toSub(centers)}${toSup(piElectrons)}`;
}

/**
 * 通用大 π 键与芳香性离域体系分析器（纯图论，不硬编码具体分子）：
 * 1. 环状芳香性：复用 Hückel 4n+2 共轭环分类器，保留最小芳香环（自动去除已被较小芳环完全覆盖的稠环大外周，
 *    使萘/蒽/菲等稠环各自呈现独立纯虚线内环，而薁 10π 等无小芳环覆盖的体系仍完整保留）。
 * 2. 非环 / 多中心等价离域大 π 键：
 *    - 等价端基杂原子共轭（如 NO₂、O₃、RCOO⁻、CO₃²⁻、NO₃⁻、RSO₂⁻、ClO₂⁻、ClO₃⁻、PO₄³⁻、脒/胍正离子等）：
 *      同一中心原子同时以双键和单键连接多个同元素、同氢数的端基共轭原子（单键端带负电荷、自由基或与双键端等价的孤对供体）；
 *    - 烯丙基型共轭碳离子 / 自由基（CH₂=CH–CH₂⁺ / ⁻ / ·）。
 */
export function analyzeDelocalizedPiSystems(graph: ChemGraph): DelocalizedPiAnalysis {
  const atomMap = new Map<number, AtomNode>(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; bond: BondEdge }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    if (!atomMap.has(b.from) || !atomMap.has(b.to)) continue;
    adj.get(b.from)?.push({ to: b.to, bond: b });
    adj.get(b.to)?.push({ to: b.from, bond: b });
  }

  // 1. 环状芳香体系（Hückel 4n+2）
  const rawAromatic = classifyHuckelRings(graph)
    .filter((r) => r.classification === 'aromatic')
    .sort((a, b) => a.size - b.size);

  const selectedRings: typeof rawAromatic = [];
  const coveredAtoms = new Set<number>();
  for (const ring of rawAromatic) {
    // 若该大环的所有原子已被更小的芳香环完全覆盖（如萘的 10 元外周已被两个 6 元环覆盖），则跳过大外周
    if (ring.size > 7 && ring.atomIds.every((id) => coveredAtoms.has(id))) {
      continue;
    }
    // 真实立体化学约束：8–12 元单环轮烯（如 [10]轮烯 / 环癸五烯）因跨环 H–H 空间位阻或角张力无法共平面，
    // 除非存在内部桥联/稠合键（使环骨架刚性共平面，如薁、1,6-亚甲基[10]轮烯）或含 sp 炔键，否则不判为芳香环。
    if (ring.size >= 8 && ring.size <= 12) {
      const ringAtomSet = new Set(ring.atomIds);
      const ringBondSet = new Set(ring.bondIds);
      let hasInternalChordOrBridge = false;
      let hasTripleBond = false;
      for (const b of graph.bonds) {
        if (ringBondSet.has(b.id)) {
          if (b.order === 3) hasTripleBond = true;
          continue;
        }
        // 连接同一环内两个原子的内部稠合键或桥联键（如薁的 5+7 共有键）
        if (ringAtomSet.has(b.from) && ringAtomSet.has(b.to)) {
          hasInternalChordOrBridge = true;
          break;
        }
      }
      // 也检查通过 1 个桥原子（如亚甲基 -CH2- 或 -O- 桥）连接环内两个原子的刚性桥环体系
      if (!hasInternalChordOrBridge) {
        for (const a of graph.atoms) {
          if (ringAtomSet.has(a.id)) continue;
          let ringContacts = 0;
          for (const e of adj.get(a.id) ?? []) {
            if (ringAtomSet.has(e.to)) ringContacts += 1;
          }
          if (ringContacts >= 2) {
            hasInternalChordOrBridge = true;
            break;
          }
        }
      }
      if (!hasInternalChordOrBridge && !hasTripleBond) {
        continue;
      }
    }
    selectedRings.push(ring);
    for (const id of ring.atomIds) coveredAtoms.add(id);
  }

  const aromaticBondIds = new Set<number>();
  const bondTooltipMap = new Map<number, string>();
  const aromaticRings: AromaticRingVisual[] = selectedRings.map((r) => {
    const formula = formatPiNotation(r.size, r.piElectrons);
    const tooltip = `${formula} 芳香环（${r.size} 中心 ${r.piElectrons} 电子）`;
    for (const bid of r.bondIds) {
      aromaticBondIds.add(bid);
      if (!bondTooltipMap.has(bid)) {
        bondTooltipMap.set(bid, tooltip);
      }
    }
    return {
      atomIds: r.atomIds,
      bondIds: r.bondIds,
      size: r.size,
      piElectrons: r.piElectrons,
      formula,
      tooltip,
    };
  });

  // 2. 非环 / 多中心等价离域大 π 键
  const acyclicGroups: AcyclicDelocalizedGroup[] = [];
  const acyclicBondMap = new Map<number, AcyclicDelocalizedGroup>();

  const countTotalH = (atom: AtomNode): number => {
    const explicitH = (adj.get(atom.id) ?? []).filter(
      (e) => atomMap.get(e.to)?.atomic_num === 1
    ).length;
    return (atom.implicit_h ?? 0) + explicitH;
  };

  const countHeavyDegree = (atomId: number): number =>
    (adj.get(atomId) ?? []).filter((e) => (atomMap.get(e.to)?.atomic_num ?? 0) > 1).length;

  for (const center of graph.atoms) {
    if (center.atomic_num === 1) continue;
    const edges = (adj.get(center.id) ?? []).filter(
      (e) => !aromaticBondIds.has(e.bond.id) && (atomMap.get(e.to)?.atomic_num ?? 0) > 1
    );
    if (edges.length < 2) continue;
    // 跳过三键中心（非平面等价双/单共振）
    if (edges.some((e) => e.bond.order === 3)) continue;

    // 2a. 等价端基杂原子共轭（按 atomic_num + totalH 分桶）
    const terminalBuckets = new Map<
      string,
      {
        atomicNum: number;
        doubles: Array<{ atom: AtomNode; bond: BondEdge }>;
        singles: Array<{ atom: AtomNode; bond: BondEdge }>;
      }
    >();

    for (const e of edges) {
      if (e.bond.order !== 1 && e.bond.order !== 2) continue;
      const nb = atomMap.get(e.to);
      if (!nb) continue;
      // 仅针对端基杂原子（O=8, N=7, S=16, Se=34）
      if (nb.atomic_num !== 8 && nb.atomic_num !== 7 && nb.atomic_num !== 16 && nb.atomic_num !== 34) {
        continue;
      }
      if (countHeavyDegree(nb.id) !== 1) continue;
      const totalH = countTotalH(nb);
      const bucketKey = `${nb.atomic_num}:${totalH}`;
      let bucket = terminalBuckets.get(bucketKey);
      if (!bucket) {
        bucket = { atomicNum: nb.atomic_num, doubles: [], singles: [] };
        terminalBuckets.set(bucketKey, bucket);
      }
      if (e.bond.order === 2) {
        bucket.doubles.push({ atom: nb, bond: e.bond });
      } else {
        // 单键端须具备离域条件：负电荷、自由基，或作为中性孤对供体与带正电双键端（如胍/脒正离子）等价
        const isDelocSingle =
          nb.formal_charge < 0 ||
          (nb.radical_electrons ?? 0) > 0 ||
          (nb.atomic_num === 7 && nb.formal_charge === 0);
        if (isDelocSingle) {
          bucket.singles.push({ atom: nb, bond: e.bond });
        }
      }
    }

    let matchedCenter = false;
    for (const bucket of terminalBuckets.values()) {
      if (bucket.doubles.length === 0 || bucket.singles.length === 0) continue;
      // 若为中性 N 单键端，要求双键端带正电荷（如脒/胍正离子 C(=NH₂⁺)–NH₂），避免误把普通酰胺当作完全对称大 π 键
      if (
        bucket.atomicNum === 7 &&
        bucket.singles.every((s) => s.atom.formal_charge === 0 && (s.atom.radical_electrons ?? 0) === 0) &&
        !bucket.doubles.some((d) => d.atom.formal_charge > 0)
      ) {
        continue;
      }

      const members = [...bucket.doubles, ...bucket.singles];
      const centers = 1 + members.length;
      // 垂直平面 p 轨道 π 电子数：每条双键贡献 2e，每个等价单键杂原子端贡献 2e（一对孤对电子入离域 π 系）
      const piElectrons = bucket.doubles.length * 2 + bucket.singles.length * 2;
      const formula = formatPiNotation(centers, piElectrons);
      const tooltip = `${formula} 离域大π键（${centers} 中心 ${piElectrons} 电子）`;
      const group: AcyclicDelocalizedGroup = {
        centerAtomId: center.id,
        atomIds: [center.id, ...members.map((m) => m.atom.id)],
        bondIds: members.map((m) => m.bond.id),
        centers,
        piElectrons,
        formula,
        tooltip,
      };
      acyclicGroups.push(group);
      for (const bid of group.bondIds) {
        acyclicBondMap.set(bid, group);
        bondTooltipMap.set(bid, tooltip);
      }
      matchedCenter = true;
    }

    // 2b. 烯丙基型共轭碳离子 / 自由基（C=C–C⁺ / ⁻ / ·）
    if (!matchedCenter && center.atomic_num === 6 && center.formal_charge === 0) {
      const doubleC = edges.filter(
        (e) =>
          e.bond.order === 2 &&
          atomMap.get(e.to)?.atomic_num === 6 &&
          !acyclicBondMap.has(e.bond.id)
      );
      const activeSingleC = edges.filter((e) => {
        if (e.bond.order !== 1 || acyclicBondMap.has(e.bond.id)) return false;
        const nb = atomMap.get(e.to);
        if (!nb || nb.atomic_num !== 6) return false;
        return nb.formal_charge === 1 || nb.formal_charge === -1 || (nb.radical_electrons ?? 0) > 0;
      });
      if (doubleC.length === 1 && activeSingleC.length === 1) {
        const dEdge = doubleC[0];
        const sEdge = activeSingleC[0];
        const sAtom = atomMap.get(sEdge.to)!;
        const extraPi = sAtom.formal_charge === -1 ? 2 : (sAtom.radical_electrons ?? 0) > 0 ? 1 : 0;
        const piElectrons = 2 + extraPi;
        const formula = formatPiNotation(3, piElectrons);
        const tooltip = `${formula} 烯丙基离域大π键（3 中心 ${piElectrons} 电子）`;
        const group: AcyclicDelocalizedGroup = {
          centerAtomId: center.id,
          atomIds: [center.id, dEdge.to, sEdge.to],
          bondIds: [dEdge.bond.id, sEdge.bond.id],
          centers: 3,
          piElectrons,
          formula,
          tooltip,
        };
        acyclicGroups.push(group);
        for (const bid of group.bondIds) {
          acyclicBondMap.set(bid, group);
          bondTooltipMap.set(bid, tooltip);
        }
      }
    }
  }

  return {
    aromaticRings,
    aromaticBondIds,
    acyclicGroups,
    acyclicBondMap,
    bondTooltipMap,
  };
}
