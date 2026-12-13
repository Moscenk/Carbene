import { materializeSuperatomsForCompute } from '../editor2d/superatoms';
import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import type { AtomNode, BondEdge, ChemGraph } from './types';

export interface RetroPrecursorBlueprint {
  title: string;
  role: 'starting_material' | 'reagent';
  graph: ChemGraph;
}

export interface RetrosynthesisDisconnection {
  id: string;
  nameZh: string;
  nameEn: string;
  category: 'C-N' | 'C-O' | 'C-C' | 'C=C' | 'C=N' | 'S-N' | 'Heterocycle' | 'FGI';
  disconnectionBondIds: number[];
  reagents: string;
  conditions: string;
  estimatedYield: number;
  atomEconomyPct: number;
  strategicScore: number; // 0-100
  rationale: string;
  precursors: RetroPrecursorBlueprint[];
}

function buildAdj(graph: ChemGraph): Map<number, Array<{ to: number; bond: BondEdge }>> {
  const adj = new Map<number, Array<{ to: number; bond: BondEdge }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ to: b.to, bond: b });
    adj.get(b.to)?.push({ to: b.from, bond: b });
  }
  return adj;
}

function findRingAtomIds(graph: ChemGraph): Set<number> {
  const adj = buildAdj(graph);
  const inRing = new Set<number>();
  for (const b of graph.bonds) {
    // BFS from b.from to b.to without using bond b
    const visited = new Set<number>([b.from]);
    const queue: number[] = [b.from];
    let found = false;
    while (queue.length > 0 && !found) {
      const u = queue.shift()!;
      for (const e of adj.get(u) ?? []) {
        if (e.bond.id === b.id) continue;
        if (e.to === b.to) {
          found = true;
          break;
        }
        if (!visited.has(e.to)) {
          visited.add(e.to);
          queue.push(e.to);
        }
      }
    }
    if (found) {
      inRing.add(b.from);
      inRing.add(b.to);
    }
  }
  return inRing;
}

function isBondInRing(graph: ChemGraph, bond: BondEdge): boolean {
  const adj = buildAdj(graph);
  const visited = new Set<number>([bond.from]);
  const queue: number[] = [bond.from];
  while (queue.length > 0) {
    const u = queue.shift()!;
    for (const e of adj.get(u) ?? []) {
      if (e.bond.id === bond.id) continue;
      if (e.to === bond.to) return true;
      if (!visited.has(e.to)) {
        visited.add(e.to);
        queue.push(e.to);
      }
    }
  }
  return false;
}

function splitGraphByRemovingBond(
  graph: ChemGraph,
  bondId: number
): [ChemGraph, ChemGraph, number, number] | null {
  const targetBond = graph.bonds.find((b) => b.id === bondId);
  if (!targetBond) return null;
  const remainingBonds = graph.bonds.filter((b) => b.id !== bondId);
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of remainingBonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }

  const compA = new Set<number>([targetBond.from]);
  const queue = [targetBond.from];
  while (queue.length > 0) {
    const u = queue.shift()!;
    for (const v of adj.get(u) ?? []) {
      if (!compA.has(v)) {
        compA.add(v);
        queue.push(v);
      }
    }
  }
  if (compA.has(targetBond.to)) return null; // still connected (in a ring)

  const buildSub = (idSet: Set<number>, suffix: string): ChemGraph => {
    const atoms = graph.atoms
      .filter((a) => idSet.has(a.id))
      .map((a) => ({ ...a, pos_2d: [...a.pos_2d] as [number, number] }));
    const bonds = remainingBonds
      .filter((b) => idSet.has(b.from) && idSet.has(b.to))
      .map((b) => ({ ...b }));
    const raw: ChemGraph = {
      id: `${graph.id}-retro-${suffix}`,
      revision: 1,
      atoms,
      bonds,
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
  };

  const compB = new Set<number>(graph.atoms.filter((a) => !compA.has(a.id)).map((a) => a.id));
  return [buildSub(compA, 'a'), buildSub(compB, 'b'), targetBond.from, targetBond.to];
}

function appendAtomToGraph(
  graph: ChemGraph,
  anchorAtomId: number,
  atomicNum: number,
  bondOrder = 1,
  dx = 44,
  dy = 0
): ChemGraph {
  const g = cloneGraph(graph);
  const anchor = g.atoms.find((a) => a.id === anchorAtomId);
  if (!anchor) return g;
  const nextAtomId = g.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
  const nextBondId = g.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;
  g.atoms.push({
    id: nextAtomId,
    atomic_num: atomicNum,
    formal_charge: 0,
    lone_pairs: 0,
    radical_electrons: 0,
    implicit_h: 0,
    pos_2d: [anchor.pos_2d[0] + dx, anchor.pos_2d[1] + dy],
    pos_3d: null,
  });
  g.bonds.push({
    id: nextBondId,
    from: anchorAtomId,
    to: nextAtomId,
    order: bondOrder,
    stereo: 'None',
  });
  return analyzeGraphLocal(g, true).graph;
}

function computeAtomEconomy(target: ChemGraph, precursors: ChemGraph[]): number {
  const targetMw = computeSummary(target).mol_weight;
  const totalPreMw = precursors.reduce((s, g) => s + computeSummary(g).mol_weight, 0);
  if (totalPreMw <= 0) return 100;
  return Math.min(100, Math.round((targetMw / totalPreMw) * 1000) / 10);
}

function hasCarbonylOxygen(atom: AtomNode, adj: Map<number, Array<{ to: number; bond: BondEdge }>>, atomMap: Map<number, AtomNode>): boolean {
  if (atom.atomic_num !== 6) return false;
  return (adj.get(atom.id) ?? []).some((e) => {
    const nbr = atomMap.get(e.to);
    return nbr?.atomic_num === 8 && e.bond.order === 2;
  });
}

/**
 * 确定性逆合成战略断键分析引擎：
 * 自动扫描目标分子拓扑图，给出可落地的 C-N / C-O / C-C / C=C / C=N 断键与 FGI 路线，
 * 并生成真实可用的合成等价物 ChemGraph、原子经济性与推荐条件。
 */

function isSulfonylSulfur(
  atom: AtomNode,
  adj: Map<number, Array<{ to: number; bond: BondEdge }>>,
  atomMap: Map<number, AtomNode>
): boolean {
  if (atom.atomic_num !== 16) return false;
  const doubleOs = (adj.get(atom.id) ?? []).filter(
    (e) => e.bond.order === 2 && atomMap.get(e.to)?.atomic_num === 8
  );
  return doubleOs.length >= 2;
}

function findSimpleRingsOfSize(
  graph: ChemGraph,
  adj: Map<number, Array<{ to: number; bond: BondEdge }>>,
  size: number
): number[][] {
  const rings: number[][] = [];
  const seen = new Set<string>();
  const ids = graph.atoms.map((a) => a.id);
  for (const start of ids) {
    const dfs = (cur: number, path: number[]) => {
      if (path.length === size) {
        if ((adj.get(cur) ?? []).some((e) => e.to === start)) {
          const key = [...path].sort((a, b) => a - b).join(',');
          if (!seen.has(key)) {
            seen.add(key);
            rings.push([...path]);
          }
        }
        return;
      }
      for (const e of adj.get(cur) ?? []) {
        if (e.to < start || path.includes(e.to)) continue;
        path.push(e.to);
        dfs(e.to, path);
        path.pop();
      }
    };
    dfs(start, [start]);
  }
  return rings;
}

function makeSimpleReagentGraph(id: string, atoms: Array<[number, number, number, number]>, bonds: Array<[number, number, number]>): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map(([aid, z, x, y]) => ({
      id: aid,
      atomic_num: z,
      formal_charge: 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: 0,
      pos_2d: [x, y],
      pos_3d: null,
    })),
    bonds: bonds.map(([u, v, order], idx) => ({
      id: idx + 1,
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

export function planRetrosynthesis(rawTargetGraph: ChemGraph): RetrosynthesisDisconnection[] {
  const targetGraph = materializeSuperatomsForCompute(rawTargetGraph);
  if (targetGraph.atoms.length < 2) return [];

  const results: RetrosynthesisDisconnection[] = [];
  const atomMap = new Map(targetGraph.atoms.map((a) => [a.id, a]));
  const adj = buildAdj(targetGraph);
  const ringAtoms = findRingAtomIds(targetGraph);
  const seenKeys = new Set<string>();

  for (const bond of targetGraph.bonds) {
    const u = atomMap.get(bond.from);
    const v = atomMap.get(bond.to);
    if (!u || !v) continue;
    const inRing = isBondInRing(targetGraph, bond);

    // 0a. Boc / Cbz 氨基甲酸酯保护基断键 (Protecting Group FGI)
    if (!inRing && bond.order === 1) {
      const uCarb = hasCarbonylOxygen(u, adj, atomMap);
      const vCarb = hasCarbonylOxygen(v, adj, atomMap);
      if ((uCarb && v.atomic_num === 7) || (vCarb && u.atomic_num === 7)) {
        const carbAtom = uCarb ? u : v;
        const esterOEdge = (adj.get(carbAtom.id) ?? []).find(
          (e) => e.bond.order === 1 && atomMap.get(e.to)?.atomic_num === 8
        );
        if (esterOEdge) {
          const oNbs = (adj.get(esterOEdge.to) ?? []).filter((e) => e.to !== carbAtom.id);
          const alkylC = oNbs.length === 1 ? atomMap.get(oNbs[0].to) : undefined;
          if (alkylC && alkylC.atomic_num === 6) {
            const alkylCNbs = (adj.get(alkylC.id) ?? []).filter((e) => e.to !== esterOEdge.to);
            const isTBu = alkylCNbs.length === 3 && alkylCNbs.every((e) => atomMap.get(e.to)?.atomic_num === 6);
            const isBenzyl = alkylCNbs.length === 1 && ringAtoms.has(alkylCNbs[0].to);
            if (isTBu || isBenzyl) {
              const split = splitGraphByRemovingBond(targetGraph, bond.id);
              if (split) {
                const [g1, g2, id1] = split;
                const amine = (uCarb && id1 === u.id) || (vCarb && id1 === v.id) ? g2 : g1;
                const pgName = isTBu ? 'Boc' : 'Cbz';
                const key = `pg-${pgName.toLowerCase()}-${bond.id}`;
                if (!seenKeys.has(key)) {
                  seenKeys.add(key);
                  results.push({
                    id: key,
                    nameZh: `${pgName} 氨基保护基引入/脱除 (FGI)`,
                    nameEn: `${pgName} Amine Protection / Deprotection`,
                    category: 'FGI',
                    disconnectionBondIds: [bond.id],
                    reagents: isTBu ? 'Boc₂O, Et₃N, CH₂Cl₂ (脱除: TFA/DCM)' : 'CbzCl, NaHCO₃, THF/H₂O (脱除: H₂, Pd/C)',
                    conditions: '0 °C → r.t., 2–6 h',
                    estimatedYield: 95,
                    atomEconomyPct: computeAtomEconomy(targetGraph, [amine]),
                    strategicScore: 96,
                    rationale: `识别到氨基甲酸酯 ${pgName} 保护基，优先回溯为游离胺前体以简化骨架组装并兼容后续偶联/氧化条件。`,
                    precursors: [
                      { title: `游离胺前体 (${computeSummary(amine).formula})`, role: 'starting_material', graph: amine },
                    ],
                  });
                }
                continue;
              }
            }
          }
        }
      }

      // 0b. 磺酰胺 S(=O)₂–N 断键 (Sulfonamide Coupling)
      const uSulf = isSulfonylSulfur(u, adj, atomMap);
      const vSulf = isSulfonylSulfur(v, adj, atomMap);
      if ((uSulf && v.atomic_num === 7) || (vSulf && u.atomic_num === 7)) {
        const split = splitGraphByRemovingBond(targetGraph, bond.id);
        if (split) {
          const [g1, g2, id1, id2] = split;
          const sulfIs1 = (uSulf && id1 === u.id) || (vSulf && id1 === v.id);
          const sulfCore = sulfIs1 ? g1 : g2;
          const sulfAnchor = sulfIs1 ? id1 : id2;
          const amine = sulfIs1 ? g2 : g1;
          const sulfCl = appendAtomToGraph(sulfCore, sulfAnchor, 17, 1, 42, 0);
          const key = `sulfonamide-${bond.id}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            results.push({
              id: key,
              nameZh: '磺酰胺 S–N 磺酰化断键',
              nameEn: 'Sulfonamide S–N Coupling Disconnection',
              category: 'S-N',
              disconnectionBondIds: [bond.id],
              reagents: 'Et₃N (或 Pyridine), CH₂Cl₂',
              conditions: '0 °C → r.t., 2 h',
              estimatedYield: 91,
              atomEconomyPct: computeAtomEconomy(targetGraph, [sulfCl, amine]),
              strategicScore: 94,
              rationale: '切断磺酰胺 S(=O)₂–N 键，拆分为商品化磺酰氯与胺，是药物化学构建磺酰胺药效团的黄金一步法。',
              precursors: [
                { title: `磺酰氯前体 (${computeSummary(sulfCl).formula})`, role: 'starting_material', graph: sulfCl },
                { title: `胺前体 (${computeSummary(amine).formula})`, role: 'reagent', graph: amine },
              ],
            });
          }
          continue;
        }
      }
    }

    // 1. 酰胺 C(=O)–N 断键 (Amide Coupling)
    if (!inRing && bond.order === 1) {
      const uCarb = hasCarbonylOxygen(u, adj, atomMap);
      const vCarb = hasCarbonylOxygen(v, adj, atomMap);
      if ((uCarb && v.atomic_num === 7) || (vCarb && u.atomic_num === 7)) {
        const split = splitGraphByRemovingBond(targetGraph, bond.id);
        if (split) {
          const [g1, g2, id1, id2] = split;
          const carbIs1 = uCarb && id1 === u.id;
          const acidCore = carbIs1 ? g1 : g2;
          const acidAnchor = carbIs1 ? id1 : id2;
          const amine = carbIs1 ? g2 : g1;
          const acid = appendAtomToGraph(acidCore, acidAnchor, 8, 1, 42, 18);
          const key = `amide-${bond.id}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            results.push({
              id: key,
              nameZh: '酰胺 C–N 缩合断键',
              nameEn: 'Amide Coupling Disconnection',
              category: 'C-N',
              disconnectionBondIds: [bond.id],
              reagents: 'HATU / DIPEA, DMF',
              conditions: 'r.t., 4–12 h',
              estimatedYield: 90,
              atomEconomyPct: computeAtomEconomy(targetGraph, [acid, amine]),
              strategicScore: 95,
              rationale: '切断酰胺 C(=O)–N 键可高效还原为羧酸与胺，官能团耐受性极佳，是药物化学最稳健的一步收敛组装。',
              precursors: [
                { title: `羧酸前体 (${computeSummary(acid).formula})`, role: 'starting_material', graph: acid },
                { title: `胺前体 (${computeSummary(amine).formula})`, role: 'reagent', graph: amine },
              ],
            });
          }
          continue;
        }
      }

      // 2. 酯 C(=O)–O 断键 (Esterification)
      if ((uCarb && v.atomic_num === 8) || (vCarb && u.atomic_num === 8)) {
        const oAtom = u.atomic_num === 8 ? u : v;
        if ((adj.get(oAtom.id)?.length ?? 0) >= 2) {
          const split = splitGraphByRemovingBond(targetGraph, bond.id);
          if (split) {
            const [g1, g2, id1, id2] = split;
            const carbIs1 = uCarb && id1 === u.id;
            const acidCore = carbIs1 ? g1 : g2;
            const acidAnchor = carbIs1 ? id1 : id2;
            const alcohol = carbIs1 ? g2 : g1;
            const acid = appendAtomToGraph(acidCore, acidAnchor, 8, 1, 42, 18);
            const key = `ester-${bond.id}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              results.push({
                id: key,
                nameZh: '酯键 C–O 酯化断键',
                nameEn: 'Esterification Disconnection',
                category: 'C-O',
                disconnectionBondIds: [bond.id],
                reagents: 'EDCI / DMAP, CH₂Cl₂ (或 H₂SO₄ cat.)',
                conditions: '0 °C → r.t.',
                estimatedYield: 88,
                atomEconomyPct: computeAtomEconomy(targetGraph, [acid, alcohol]),
                strategicScore: 92,
                rationale: '切断酯基酰氧键得到羧酸与醇，Steglich 条件温和无强酸脱水副反应。',
                precursors: [
                  { title: `羧酸前体 (${computeSummary(acid).formula})`, role: 'starting_material', graph: acid },
                  { title: `醇/酚前体 (${computeSummary(alcohol).formula})`, role: 'reagent', graph: alcohol },
                ],
              });
            }
            continue;
          }
        }
      }

      // 3. Williamson 醚 C–O 断键
      if ((u.atomic_num === 8 && v.atomic_num === 6 && !vCarb) || (v.atomic_num === 8 && u.atomic_num === 6 && !uCarb)) {
        const oAtom = u.atomic_num === 8 ? u : v;
        const cAtom = u.atomic_num === 6 ? u : v;
        if ((adj.get(oAtom.id)?.length ?? 0) === 2 && !ringAtoms.has(cAtom.id)) {
          const split = splitGraphByRemovingBond(targetGraph, bond.id);
          if (split) {
            const [g1, g2, id1, id2] = split;
            const cIs1 = id1 === cAtom.id;
            const alcohol = cIs1 ? g2 : g1;
            const halideCore = cIs1 ? g1 : g2;
            const halideAnchor = cIs1 ? id1 : id2;
            const halide = appendAtomToGraph(halideCore, halideAnchor, 35, 1, 42, 0);
            const key = `ether-${bond.id}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              results.push({
                id: key,
                nameZh: 'Williamson 醚合成断键',
                nameEn: 'Williamson Ether Disconnection',
                category: 'C-O',
                disconnectionBondIds: [bond.id],
                reagents: 'K₂CO₃ (或 NaH), DMF',
                conditions: 'r.t. – 60 °C',
                estimatedYield: 85,
                atomEconomyPct: computeAtomEconomy(targetGraph, [alcohol, halide]),
                strategicScore: 84,
                rationale: '优先切断非芳环侧 C–O 键，以醇/酚亲核体进攻伯/仲卤代烃（SN2），避免芳卤难以直接取代。',
                precursors: [
                  { title: `酚/醇前体 (${computeSummary(alcohol).formula})`, role: 'starting_material', graph: alcohol },
                  { title: `溴代烃前体 (${computeSummary(halide).formula})`, role: 'reagent', graph: halide },
                ],
              });
            }
            continue;
          }
        }
      }

      // 4. 联芳基 Suzuki–Miyaura C(sp2)–C(sp2) 偶联断键
      if (u.atomic_num === 6 && v.atomic_num === 6 && ringAtoms.has(u.id) && ringAtoms.has(v.id)) {
        const split = splitGraphByRemovingBond(targetGraph, bond.id);
        if (split) {
          const [g1, g2, id1, id2] = split;
          const arBr = appendAtomToGraph(g1, id1, 35, 1, 42, 0);
          const arB = appendAtomToGraph(g2, id2, 5, 1, -42, 0);
          const key = `suzuki-${bond.id}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            results.push({
              id: key,
              nameZh: '联芳基 Suzuki–Miyaura 偶联断键',
              nameEn: 'Suzuki–Miyaura Biaryl Coupling',
              category: 'C-C',
              disconnectionBondIds: [bond.id],
              reagents: 'Pd(PPh₃)₄ (5 mol%), K₂CO₃, THF/H₂O',
              conditions: '80 °C, N₂',
              estimatedYield: 86,
              atomEconomyPct: computeAtomEconomy(targetGraph, [arBr, arB]),
              strategicScore: 93,
              rationale: '在两个芳环连接键处高收敛切断，拆分为芳基溴与芳基硼酸衍生物，条件温和且区域专一。',
              precursors: [
                { title: `芳基溴前体 (${computeSummary(arBr).formula})`, role: 'starting_material', graph: arBr },
                { title: `芳基硼前体 (${computeSummary(arB).formula})`, role: 'reagent', graph: arB },
              ],
            });
          }
          continue;
        }
      }

      // 5. Friedel–Crafts 酰基化断键 (Ar–C(=O)R)
      if (u.atomic_num === 6 && v.atomic_num === 6) {
        const uArVCarb = ringAtoms.has(u.id) && !ringAtoms.has(v.id) && vCarb;
        const vArUCarb = ringAtoms.has(v.id) && !ringAtoms.has(u.id) && uCarb;
        if (uArVCarb || vArUCarb) {
          const split = splitGraphByRemovingBond(targetGraph, bond.id);
          if (split) {
            const [g1, g2, id1, id2] = split;
            const arIs1 = (uArVCarb && id1 === u.id) || (vArUCarb && id1 === v.id);
            const arene = arIs1 ? g1 : g2;
            const acylCore = arIs1 ? g2 : g1;
            const acylAnchor = arIs1 ? id2 : id1;
            const acylCl = appendAtomToGraph(acylCore, acylAnchor, 17, 1, -42, 0);
            const key = `fc-acyl-${bond.id}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              results.push({
                id: key,
                nameZh: 'Friedel–Crafts 酰基化断键',
                nameEn: 'Friedel–Crafts Acylation',
                category: 'C-C',
                disconnectionBondIds: [bond.id],
                reagents: 'AlCl₃ (1.2 eq), CH₂Cl₂',
                conditions: '0 °C → r.t.',
                estimatedYield: 82,
                atomEconomyPct: computeAtomEconomy(targetGraph, [arene, acylCl]),
                strategicScore: 85,
                rationale: '芳基酮可一步逆推为芳烃与酰氯，无碳正离子重排且不会发生多取代。',
                precursors: [
                  { title: `芳烃前体 (${computeSummary(arene).formula})`, role: 'starting_material', graph: arene },
                  { title: `酰氯前体 (${computeSummary(acylCl).formula})`, role: 'reagent', graph: acylCl },
                ],
              });
            }
            continue;
          }
        }
      }

      // 6. 醇 α-位格氏试剂 C–C 断键 (R–CH(OH)–R')
      if (u.atomic_num === 6 && v.atomic_num === 6) {
        const hasOH = (c: AtomNode) =>
          (adj.get(c.id) ?? []).some((e) => {
            const o = atomMap.get(e.to);
            return o?.atomic_num === 8 && e.bond.order === 1 && (adj.get(o.id)?.length ?? 0) === 1;
          });
        const uHasOH = hasOH(u);
        const vHasOH = hasOH(v);
        if (uHasOH !== vHasOH) {
          const split = splitGraphByRemovingBond(targetGraph, bond.id);
          if (split) {
            const [g1, g2, id1, id2] = split;
            const alcIs1 = (uHasOH && id1 === u.id) || (vHasOH && id1 === v.id);
            const carbRaw = cloneGraph(alcIs1 ? g1 : g2);
            const carbAnchor = alcIs1 ? id1 : id2;
            // Convert C-OH to C=O
            const ohBond = carbRaw.bonds.find((b) => {
              const otherId = b.from === carbAnchor ? b.to : b.to === carbAnchor ? b.from : -1;
              if (otherId < 0) return false;
              const oAtom = carbRaw.atoms.find((a) => a.id === otherId);
              return oAtom?.atomic_num === 8 && b.order === 1;
            });
            if (ohBond) ohBond.order = 2;
            const carbonyl = analyzeGraphLocal(carbRaw, true).graph;
            const rCore = alcIs1 ? g2 : g1;
            const rAnchor = alcIs1 ? id2 : id1;
            const grignard = appendAtomToGraph(rCore, rAnchor, 12, 1, 42, 0);
            const key = `grignard-${bond.id}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              results.push({
                id: key,
                nameZh: '格氏试剂亲核加成断键 (1,1-C–C)',
                nameEn: 'Grignard Addition Disconnection',
                category: 'C-C',
                disconnectionBondIds: [bond.id],
                reagents: '1) RMgBr, 无水 THF, 0 °C; 2) NH₄Cl(aq)',
                conditions: '无水惰性气氛',
                estimatedYield: 84,
                atomEconomyPct: computeAtomEconomy(targetGraph, [carbonyl, grignard]),
                strategicScore: 81,
                rationale: '切断醇 α-碳碳键，拆分为醛/酮与有机镁试剂，经典构建碳骨架。',
                precursors: [
                  { title: `醛/酮前体 (${computeSummary(carbonyl).formula})`, role: 'starting_material', graph: carbonyl },
                  { title: `格氏试剂 (${computeSummary(grignard).formula})`, role: 'reagent', graph: grignard },
                ],
              });
            }
          }
        }
      }
    }

    // 7. 烯烃 C=C Wittig 断键
    if (!inRing && bond.order === 2 && u.atomic_num === 6 && v.atomic_num === 6) {
      const split = splitGraphByRemovingBond(targetGraph, bond.id);
      if (split) {
        const [g1, g2, id1, id2] = split;
        const ald = appendAtomToGraph(g1, id1, 8, 2, 40, -14);
        const br = appendAtomToGraph(g2, id2, 35, 1, -40, 0);
        const key = `wittig-${bond.id}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          results.push({
            id: key,
            nameZh: 'Wittig 烯烃 C=C 断键',
            nameEn: 'Wittig Olefination Disconnection',
            category: 'C=C',
            disconnectionBondIds: [bond.id],
            reagents: 'PPh₃, n-BuLi (或 KOtBu), THF',
            conditions: '-78 °C → r.t.',
            estimatedYield: 83,
            atomEconomyPct: computeAtomEconomy(targetGraph, [ald, br]),
            strategicScore: 86,
            rationale: '精准定位 C=C 双键位置，避免消除反应的 Zaitsev/Hofmann 区域异构混合物。',
            precursors: [
              { title: `羰基前体 (${computeSummary(ald).formula})`, role: 'starting_material', graph: ald },
              { title: `磷叶立德卤代烃前体 (${computeSummary(br).formula})`, role: 'reagent', graph: br },
            ],
          });
        }
      }
    }

    // 8. 亚胺 / 席夫碱 C=N 断键
    if (!inRing && bond.order === 2 && ((u.atomic_num === 6 && v.atomic_num === 7) || (u.atomic_num === 7 && v.atomic_num === 6))) {
      const split = splitGraphByRemovingBond(targetGraph, bond.id);
      if (split) {
        const [g1, g2, id1, id2] = split;
        const cIs1 = u.atomic_num === 6 ? id1 === u.id : id1 === v.id;
        const carb = appendAtomToGraph(cIs1 ? g1 : g2, cIs1 ? id1 : id2, 8, 2, 40, -14);
        const amine = cIs1 ? g2 : g1;
        const key = `imine-${bond.id}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          results.push({
            id: key,
            nameZh: '亚胺 / 席夫碱 C=N 缩合断键',
            nameEn: 'Imine Condensation Disconnection',
            category: 'C=N',
            disconnectionBondIds: [bond.id],
            reagents: 'AcOH (cat.), 4 Å 分子筛, EtOH',
            conditions: '回流或室温',
            estimatedYield: 92,
            atomEconomyPct: computeAtomEconomy(targetGraph, [carb, amine]),
            strategicScore: 90,
            rationale: 'C=N 双键可一步逆推为醛/酮与伯胺缩合，唯一副产物为水，原子经济性高。',
            precursors: [
              { title: `醛/酮前体 (${computeSummary(carb).formula})`, role: 'starting_material', graph: carb },
              { title: `伯胺前体 (${computeSummary(amine).formula})`, role: 'reagent', graph: amine },
            ],
          });
        }
      }
    }
  }

  // 8b. 常见药物化学杂环骨架关环断键（吲哚 Fischer / 吡唑 Knorr / 嘧啶 Pinner）
  const rings5 = findSimpleRingsOfSize(targetGraph, adj, 5);
  const rings6 = findSimpleRingsOfSize(targetGraph, adj, 6);

  // 吲哚：六元苯环与含 1 个 N 的五元环稠合（共享 2 个碳）
  for (const r5 of rings5) {
    const nIn5 = r5.filter((id) => atomMap.get(id)?.atomic_num === 7);
    if (nIn5.length === 1) {
      const fusedBenzene = rings6.find((r6) => {
        const shared = r5.filter((id) => r6.includes(id));
        return shared.length === 2 && r6.every((id) => atomMap.get(id)?.atomic_num === 6);
      });
      if (fusedBenzene && !seenKeys.has('hetero-indole')) {
        seenKeys.add('hetero-indole');
        const phenylhydrazine = makeSimpleReagentGraph(
          'retro-phnhnh2',
          [[1,6,0,0],[2,6,40,-23],[3,6,80,0],[4,6,80,46],[5,6,40,69],[6,6,0,46],[7,7,120,0],[8,7,160,-23]],
          [[1,2,2],[2,3,1],[3,4,2],[4,5,1],[5,6,2],[6,1,1],[3,7,1],[7,8,1]]
        );
        const acetone = makeSimpleReagentGraph(
          'retro-ketone',
          [[1,6,0,0],[2,6,44,0],[3,6,88,0],[4,8,44,-44]],
          [[1,2,1],[2,3,1],[2,4,2]]
        );
        results.push({
          id: 'hetero-indole',
          nameZh: '吲哚骨架 Fischer 杂环关环断键',
          nameEn: 'Fischer Indole Synthesis Disconnection',
          category: 'Heterocycle',
          disconnectionBondIds: [],
          reagents: 'AcOH / H₂SO₄ (cat.) 或 ZnCl₂, EtOH',
          conditions: '80 °C 回流, 4 h',
          estimatedYield: 80,
          atomEconomyPct: computeAtomEconomy(targetGraph, [phenylhydrazine, acetone]),
          strategicScore: 87,
          rationale: '识别到吲哚稠合杂环骨架，可通过经典 Fischer 吲哚合成由芳基肼与醛/酮经 [3,3]-σ 重排一步关环构筑。',
          precursors: [
            { title: `芳基肼前体 (${computeSummary(phenylhydrazine).formula})`, role: 'starting_material', graph: phenylhydrazine },
            { title: `酮/醛前体 (${computeSummary(acetone).formula})`, role: 'reagent', graph: acetone },
          ],
        });
      }
    } else if (nIn5.length === 2) {
      // 吡唑：五元环含 2 个相邻 N
      const i0 = r5.indexOf(nIn5[0]);
      const i1 = r5.indexOf(nIn5[1]);
      const diff = Math.abs(i0 - i1);
      if ((diff === 1 || diff === 4) && !seenKeys.has('hetero-pyrazole')) {
        seenKeys.add('hetero-pyrazole');
        const dione = makeSimpleReagentGraph(
          'retro-13dione',
          [[1,6,0,0],[2,6,44,0],[3,8,44,-44],[4,6,88,0],[5,6,132,0],[6,8,132,-44],[7,6,176,0]],
          [[1,2,1],[2,3,2],[2,4,1],[4,5,1],[5,6,2],[5,7,1]]
        );
        const hydrazine = makeSimpleReagentGraph(
          'retro-n2h4',
          [[1,7,0,0],[2,7,44,0]],
          [[1,2,1]]
        );
        results.push({
          id: 'hetero-pyrazole',
          nameZh: '吡唑环 Knorr 缩合关环断键',
          nameEn: 'Knorr Pyrazole Condensation',
          category: 'Heterocycle',
          disconnectionBondIds: [],
          reagents: 'AcOH (cat.), EtOH',
          conditions: '回流, 3 h',
          estimatedYield: 88,
          atomEconomyPct: computeAtomEconomy(targetGraph, [dione, hydrazine]),
          strategicScore: 89,
          rationale: '识别到 1,2-二唑（吡唑）杂芳环，逆推为 1,3-二羰基化合物与肼的双缩合关环，副产物仅两分子水。',
          precursors: [
            { title: `1,3-二羰基前体 (${computeSummary(dione).formula})`, role: 'starting_material', graph: dione },
            { title: `肼/取代肼 (${computeSummary(hydrazine).formula})`, role: 'reagent', graph: hydrazine },
          ],
        });
      }
    }
  }

  // 嘧啶：六元环含 2 个间位 (1,3) N
  for (const r6 of rings6) {
    const nIn6 = r6.filter((id) => atomMap.get(id)?.atomic_num === 7);
    if (nIn6.length === 2) {
      const i0 = r6.indexOf(nIn6[0]);
      const i1 = r6.indexOf(nIn6[1]);
      const diff = Math.abs(i0 - i1);
      if ((diff === 2 || diff === 4) && !seenKeys.has('hetero-pyrimidine')) {
        seenKeys.add('hetero-pyrimidine');
        const amidine = makeSimpleReagentGraph(
          'retro-amidine',
          [[1,6,0,0],[2,6,44,0],[3,7,88,-24],[4,7,88,24]],
          [[1,2,1],[2,3,2],[2,4,1]]
        );
        const dione = makeSimpleReagentGraph(
          'retro-13dione-pyr',
          [[1,6,0,0],[2,6,44,0],[3,8,44,-44],[4,6,88,0],[5,6,132,0],[6,8,132,-44],[7,6,176,0]],
          [[1,2,1],[2,3,2],[2,4,1],[4,5,1],[5,6,2],[5,7,1]]
        );
        results.push({
          id: 'hetero-pyrimidine',
          nameZh: '嘧啶环 Pinner 缩合关环断键',
          nameEn: 'Pinner Pyrimidine Synthesis',
          category: 'Heterocycle',
          disconnectionBondIds: [],
          reagents: 'NaOEt (或 K₂CO₃), EtOH',
          conditions: '80 °C 回流, 6 h',
          estimatedYield: 84,
          atomEconomyPct: computeAtomEconomy(targetGraph, [amidine, dione]),
          strategicScore: 88,
          rationale: '识别到 1,3-二嗪（嘧啶）药物化学核心杂环，逆推为脒与 1,3-二羰基化合物的 Pinner 缩合关环。',
          precursors: [
            { title: `脒前体 (${computeSummary(amidine).formula})`, role: 'starting_material', graph: amidine },
            { title: `1,3-二羰基前体 (${computeSummary(dione).formula})`, role: 'reagent', graph: dione },
          ],
        });
      }
    }
  }

  // 9. FGI 官能团互变兜底（醇 <-> 酮/醛还原）
  if (results.length < 2) {
    for (const bond of targetGraph.bonds) {
      const u = atomMap.get(bond.from);
      const v = atomMap.get(bond.to);
      if (!u || !v) continue;
      if (bond.order === 1 && ((u.atomic_num === 6 && v.atomic_num === 8) || (u.atomic_num === 8 && v.atomic_num === 6))) {
        const oAtom = u.atomic_num === 8 ? u : v;
        if ((adj.get(oAtom.id)?.length ?? 0) === 1) {
          const gOx = cloneGraph(targetGraph);
          const bOx = gOx.bonds.find((b) => b.id === bond.id);
          if (bOx) bOx.order = 2;
          const ketone = analyzeGraphLocal(gOx, true).graph;
          const key = `fgi-red-${bond.id}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            results.push({
              id: key,
              nameZh: 'FGI：羰基还原制醇',
              nameEn: 'FGI: Carbonyl Reduction',
              category: 'FGI',
              disconnectionBondIds: [bond.id],
              reagents: 'NaBH₄, MeOH',
              conditions: '0 °C → r.t., 1 h',
              estimatedYield: 95,
              atomEconomyPct: computeAtomEconomy(targetGraph, [ketone]),
              strategicScore: 76,
              rationale: '将羟基通过官能团互变回溯为对应醛/酮，便于进一步进行酰基化或醇醛断键。',
              precursors: [
                { title: `醛/酮前体 (${computeSummary(ketone).formula})`, role: 'starting_material', graph: ketone },
              ],
            });
          }
          break;
        }
      }
    }
  }

  return results
    .sort((a, b) => b.strategicScore - a.strategicScore || b.atomEconomyPct - a.atomEconomyPct)
    .slice(0, 8);
}


// ===== SOTA #3: 本地可购基础砌块库 + 多步逆合成树搜索 (Beam / Best-First Tree Search) =====

export interface BuildingBlockEntry {
  formula: string;
  nameZh: string;
  priceUsdPerG: number;
  supplier: string;
}

/** 常见大宗廉价商用基础砌块目录（用于多步逆合成树搜索的叶节点截止判定） */
export const COMMERCIAL_BUILDING_BLOCKS: BuildingBlockEntry[] = [
  { formula: 'CH4O', nameZh: '甲醇', priceUsdPerG: 0.02, supplier: 'Bulk Commodity' },
  { formula: 'C2H6O', nameZh: '乙醇', priceUsdPerG: 0.02, supplier: 'Bulk Commodity' },
  { formula: 'C2H4O2', nameZh: '乙酸', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C2H3ClO', nameZh: '乙酰氯', priceUsdPerG: 0.08, supplier: 'Sigma / Macklin' },
  { formula: 'C3H6O', nameZh: '丙酮', priceUsdPerG: 0.02, supplier: 'Bulk Commodity' },
  { formula: 'C6H6', nameZh: '苯', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C7H8', nameZh: '甲苯', priceUsdPerG: 0.02, supplier: 'Bulk Commodity' },
  { formula: 'C6H6O', nameZh: '苯酚', priceUsdPerG: 0.05, supplier: 'Bulk Commodity' },
  { formula: 'C6H7N', nameZh: '苯胺', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C6H7NO', nameZh: '对氨基苯酚', priceUsdPerG: 0.12, supplier: 'Macklin / Aladdin' },
  { formula: 'C6H5Br', nameZh: '溴苯', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C6H5Cl', nameZh: '氯苯', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C6H7BO2', nameZh: '苯硼酸', priceUsdPerG: 0.25, supplier: 'Bidepharm / TCI' },
  { formula: 'C7H6O', nameZh: '苯甲醛', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C7H6O2', nameZh: '苯甲酸', priceUsdPerG: 0.05, supplier: 'Bulk Commodity' },
  { formula: 'C7H5ClO', nameZh: '苯甲酰氯', priceUsdPerG: 0.09, supplier: 'Macklin / TCI' },
  { formula: 'C7H6O3', nameZh: '水杨酸', priceUsdPerG: 0.07, supplier: 'Bulk Commodity' },
  { formula: 'C8H8O', nameZh: '苯乙酮', priceUsdPerG: 0.07, supplier: 'Macklin / TCI' },
  { formula: 'C7H7Br', nameZh: '苄基溴', priceUsdPerG: 0.14, supplier: 'Macklin / TCI' },
  { formula: 'C7H7Cl', nameZh: '苄基氯', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C4H8O2', nameZh: '乙酸乙酯', priceUsdPerG: 0.02, supplier: 'Bulk Commodity' },
  { formula: 'C5H5N', nameZh: '吡啶', priceUsdPerG: 0.05, supplier: 'Bulk Commodity' },
  { formula: 'C2H5NO2', nameZh: '甘氨酸', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'CH3I', nameZh: '碘甲烷', priceUsdPerG: 0.18, supplier: 'Macklin / TCI' },
  { formula: 'C2H5Br', nameZh: '溴乙烷', priceUsdPerG: 0.08, supplier: 'Macklin / TCI' },
  { formula: 'C3H7Br', nameZh: '1-溴丙烷', priceUsdPerG: 0.07, supplier: 'Macklin / Aladdin' },
  { formula: 'C4H9Br', nameZh: '1-溴丁烷', priceUsdPerG: 0.07, supplier: 'Macklin / Aladdin' },
  { formula: 'C4H10O', nameZh: '叔丁醇 / 丁醇', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C3H8O', nameZh: '异丙醇', priceUsdPerG: 0.02, supplier: 'Bulk Commodity' },
  { formula: 'C4H8O', nameZh: '四氢呋喃', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C3H7NO', nameZh: 'N,N-二甲基甲酰胺', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C2H3N', nameZh: '乙腈', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C6H5I', nameZh: '碘苯', priceUsdPerG: 0.16, supplier: 'Macklin / TCI' },
  { formula: 'C6H5F', nameZh: '氟苯', priceUsdPerG: 0.11, supplier: 'Macklin / TCI' },
  { formula: 'C6H4Br2', nameZh: '对二溴苯', priceUsdPerG: 0.14, supplier: 'Aladdin / TCI' },
  { formula: 'C6H4Cl2', nameZh: '邻/对二氯苯', priceUsdPerG: 0.05, supplier: 'Bulk Commodity' },
  { formula: 'C6H5NO2', nameZh: '硝基苯', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C6H5NO3', nameZh: '对硝基苯酚', priceUsdPerG: 0.10, supplier: 'Macklin / Aladdin' },
  { formula: 'C6H6N2O2', nameZh: '对硝基苯胺', priceUsdPerG: 0.11, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H8O', nameZh: '苯甲醚 / 苯甲醇', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C7H9N', nameZh: '苄胺 / 甲苯胺', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H7NO', nameZh: '苯甲酰胺', priceUsdPerG: 0.12, supplier: 'Macklin / TCI' },
  { formula: 'C7H7NO2', nameZh: '对氨基苯甲酸 / 硝基甲苯', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H5N', nameZh: '苯甲腈', priceUsdPerG: 0.08, supplier: 'Macklin / TCI' },
  { formula: 'C7H5F3', nameZh: '三氟甲苯', priceUsdPerG: 0.12, supplier: 'Macklin / TCI' },
  { formula: 'C8H8O2', nameZh: '苯乙酸 / 苯甲酸甲酯', priceUsdPerG: 0.07, supplier: 'Macklin / Aladdin' },
  { formula: 'C8H8O3', nameZh: '水杨酸甲酯 / 香兰素', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C8H10O', nameZh: '苯乙醇 / 苯乙醚', priceUsdPerG: 0.08, supplier: 'Macklin / TCI' },
  { formula: 'C8H11N', nameZh: '苯乙胺', priceUsdPerG: 0.12, supplier: 'Macklin / TCI' },
  { formula: 'C8H7N', nameZh: '吲哚', priceUsdPerG: 0.22, supplier: 'Bidepharm / TCI' },
  { formula: 'C3H4N2', nameZh: '咪唑 / 吡唑', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C4H4N2', nameZh: '嘧啶 / 吡嗪', priceUsdPerG: 0.28, supplier: 'Bidepharm / TCI' },
  { formula: 'C4H5N', nameZh: '吡咯', priceUsdPerG: 0.18, supplier: 'Macklin / TCI' },
  { formula: 'C4H4O', nameZh: '呋喃', priceUsdPerG: 0.14, supplier: 'Macklin / TCI' },
  { formula: 'C4H4S', nameZh: '噻吩', priceUsdPerG: 0.15, supplier: 'Macklin / TCI' },
  { formula: 'C5H4BrN', nameZh: '2-溴吡啶 / 3-溴吡啶', priceUsdPerG: 0.24, supplier: 'Bidepharm / TCI' },
  { formula: 'C5H4ClN', nameZh: '2-氯吡啶', priceUsdPerG: 0.16, supplier: 'Bidepharm / Macklin' },
  { formula: 'C5H6N2', nameZh: '2-氨基吡啶 / 4-氨基吡啶', priceUsdPerG: 0.18, supplier: 'Bidepharm / TCI' },
  { formula: 'C4H9NO', nameZh: '吗啉', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C5H11N', nameZh: '哌啶', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C4H10N2', nameZh: '哌嗪', priceUsdPerG: 0.10, supplier: 'Macklin / Aladdin' },
  { formula: 'C4H9N', nameZh: '吡咯烷', priceUsdPerG: 0.11, supplier: 'Macklin / TCI' },
  { formula: 'C6H15N', nameZh: '三乙胺', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C8H19N', nameZh: 'DIPEA (二异丙基乙胺)', priceUsdPerG: 0.12, supplier: 'Macklin / Aladdin' },
  { formula: 'C6H5ClO2S', nameZh: '苯磺酰氯', priceUsdPerG: 0.11, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H7ClO2S', nameZh: '对甲苯磺酰氯 (TsCl)', priceUsdPerG: 0.07, supplier: 'Bulk Commodity' },
  { formula: 'CH3ClO2S', nameZh: '甲磺酰氯 (MsCl)', priceUsdPerG: 0.08, supplier: 'Macklin / Aladdin' },
  { formula: 'C6H7NO2S', nameZh: '苯磺酰胺', priceUsdPerG: 0.15, supplier: 'Bidepharm / TCI' },
  { formula: 'C10H18O5', nameZh: '二碳酸二叔丁酯 (Boc₂O)', priceUsdPerG: 0.14, supplier: 'Bidepharm / Macklin' },
  { formula: 'C8H7ClO2', nameZh: '氯甲酸苄酯 (CbzCl)', priceUsdPerG: 0.18, supplier: 'Bidepharm / TCI' },
  { formula: 'C4H6O3', nameZh: '乙酸酐', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C5H8O2', nameZh: '乙酰丙酮', priceUsdPerG: 0.07, supplier: 'Bulk Commodity' },
  { formula: 'C6H10O3', nameZh: '乙酰乙酸乙酯', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C7H12O4', nameZh: '丙二酸二乙酯', priceUsdPerG: 0.07, supplier: 'Bulk Commodity' },
  { formula: 'C6H8N2', nameZh: '苯肼 / 邻苯二胺', priceUsdPerG: 0.14, supplier: 'Macklin / TCI' },
  { formula: 'C7H9BO2', nameZh: '对甲苯硼酸', priceUsdPerG: 0.30, supplier: 'Bidepharm / TCI' },
  { formula: 'C6H6BClO2', nameZh: '对氯苯硼酸', priceUsdPerG: 0.32, supplier: 'Bidepharm / TCI' },
  { formula: 'C6H6BFO2', nameZh: '对氟苯硼酸', priceUsdPerG: 0.34, supplier: 'Bidepharm / TCI' },
  { formula: 'C3H7NO2', nameZh: '丙氨酸 / 肌氨酸', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C5H9NO2', nameZh: 'L-脯氨酸', priceUsdPerG: 0.11, supplier: 'Bidepharm / Aladdin' },
  { formula: 'C9H11NO2', nameZh: 'L-苯丙氨酸', priceUsdPerG: 0.12, supplier: 'Bidepharm / Aladdin' },
  { formula: 'C4H5NO2', nameZh: '琥珀酰亚胺', priceUsdPerG: 0.12, supplier: 'Macklin / TCI' },
  { formula: 'C8H5NO2', nameZh: '邻苯二甲酰亚胺', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H4Cl2O3', nameZh: '3,6-二氯水杨酸', priceUsdPerG: 0.38, supplier: 'Bidepharm / TCI' },
  // --- 扩展药化/有机合成常用商用砌块 (85 ~ 164) ---
  { formula: 'CH2O', nameZh: '甲醛 (多聚甲醛)', priceUsdPerG: 0.02, supplier: 'Bulk Commodity' },
  { formula: 'CH2O2', nameZh: '甲酸', priceUsdPerG: 0.02, supplier: 'Bulk Commodity' },
  { formula: 'C2H4O', nameZh: '乙醛', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C2H2O4', nameZh: '草酸', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C2H3ClO2', nameZh: '氯乙酸', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C2H3F3O', nameZh: '三氟乙醇', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C2H6OS', nameZh: '二甲基亚砜 (DMSO)', priceUsdPerG: 0.02, supplier: 'Bulk Commodity' },
  { formula: 'C2H7NO', nameZh: '乙醇胺', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C2H8N2', nameZh: '乙二胺', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C3H4O2', nameZh: '丙烯酸', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C3H5Br', nameZh: '烯丙基溴', priceUsdPerG: 0.11, supplier: 'Macklin / TCI' },
  { formula: 'C3H5ClO', nameZh: '环氧氯丙烷 / 丙酰氯', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C3H6O2', nameZh: '丙酸 / 乙酸甲酯', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C3H7ClO', nameZh: '3-氯-1-丙醇', priceUsdPerG: 0.08, supplier: 'Macklin / Aladdin' },
  { formula: 'C3H9N', nameZh: '正丙胺 / 异丙胺', priceUsdPerG: 0.05, supplier: 'Bulk Commodity' },
  { formula: 'C4H4O4', nameZh: '马来酸 / 富马酸', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C4H4O3', nameZh: '琥珀酸酐', priceUsdPerG: 0.05, supplier: 'Bulk Commodity' },
  { formula: 'C4H6O2', nameZh: 'γ-丁内酯 / 甲基丙烯酸', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C4H7BrO2', nameZh: '2-溴乙酸乙酯', priceUsdPerG: 0.12, supplier: 'Macklin / TCI' },
  { formula: 'C4H8O3', nameZh: '2-甲氧基乙醇', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C4H11N', nameZh: '二乙胺 / 叔丁胺', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C5H4O2', nameZh: '糠醛', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C5H6O2', nameZh: '糠醇', priceUsdPerG: 0.05, supplier: 'Bulk Commodity' },
  { formula: 'C5H8O3', nameZh: '乙酰丙酸', priceUsdPerG: 0.07, supplier: 'Macklin / Aladdin' },
  { formula: 'C5H10O', nameZh: '环戊酮 / 2-甲基四氢呋喃', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C5H11NO', nameZh: 'N-甲基吗啉', priceUsdPerG: 0.08, supplier: 'Macklin / Aladdin' },
  { formula: 'C6H4BrF', nameZh: '1-溴-4-氟苯', priceUsdPerG: 0.12, supplier: 'Bidepharm / Macklin' },
  { formula: 'C6H4BrCl', nameZh: '1-溴-4-氯苯', priceUsdPerG: 0.11, supplier: 'Bidepharm / Macklin' },
  { formula: 'C6H4BrI', nameZh: '1-溴-4-碘苯', priceUsdPerG: 0.28, supplier: 'Bidepharm / TCI' },
  { formula: 'C6H4FNO2', nameZh: '对氟硝基苯', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C6H4ClNO2', nameZh: '对氯硝基苯', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C6H5BrO', nameZh: '对溴苯酚', priceUsdPerG: 0.12, supplier: 'Macklin / Aladdin' },
  { formula: 'C6H6BrN', nameZh: '对溴苯胺', priceUsdPerG: 0.13, supplier: 'Bidepharm / Macklin' },
  { formula: 'C6H6ClN', nameZh: '对氯苯胺', priceUsdPerG: 0.07, supplier: 'Bulk Commodity' },
  { formula: 'C6H6FN', nameZh: '对氟苯胺', priceUsdPerG: 0.11, supplier: 'Macklin / Aladdin' },
  { formula: 'C6H6O2', nameZh: '邻/间/对苯二酚', priceUsdPerG: 0.06, supplier: 'Bulk Commodity' },
  { formula: 'C6H6O3', nameZh: '间苯三酚 / 麦芽酚', priceUsdPerG: 0.15, supplier: 'Macklin / TCI' },
  { formula: 'C6H8O', nameZh: '2-环己烯酮', priceUsdPerG: 0.14, supplier: 'Macklin / TCI' },
  { formula: 'C6H10O', nameZh: '环己酮', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C6H12O', nameZh: '环己醇 / 甲基异丁基酮', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C6H13N', nameZh: '环己胺', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C6H12B2O4', nameZh: '联硼酸频那醇酯 (B₂pin₂)', priceUsdPerG: 0.29, supplier: 'Bidepharm / Energy' },
  { formula: 'C6H14O6', nameZh: 'D-山梨醇 / 甘露醇', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C7H4BrN', nameZh: '对溴苯甲腈', priceUsdPerG: 0.19, supplier: 'Bidepharm / TCI' },
  { formula: 'C7H4ClN', nameZh: '对氯苯甲腈', priceUsdPerG: 0.11, supplier: 'Bidepharm / Macklin' },
  { formula: 'C7H5BrO', nameZh: '对溴苯甲醛', priceUsdPerG: 0.18, supplier: 'Bidepharm / Macklin' },
  { formula: 'C7H5ClO2', nameZh: '对氯苯甲酸', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H5BrO2', nameZh: '对溴苯甲酸', priceUsdPerG: 0.16, supplier: 'Bidepharm / Macklin' },
  { formula: 'C7H5FO2', nameZh: '对氟苯甲酸', priceUsdPerG: 0.14, supplier: 'Bidepharm / Macklin' },
  { formula: 'C7H6BrF', nameZh: '对氟苄溴', priceUsdPerG: 0.21, supplier: 'Bidepharm / TCI' },
  { formula: 'C7H7BrO', nameZh: '对溴苯甲醚', priceUsdPerG: 0.14, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H7NO3', nameZh: '对硝基苯甲醚', priceUsdPerG: 0.11, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H8O2', nameZh: '愈创木酚 / 对甲氧基苯酚', priceUsdPerG: 0.08, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H9NO', nameZh: '对甲氧基苯胺', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C7H9BO3', nameZh: '对甲氧基苯硼酸', priceUsdPerG: 0.35, supplier: 'Bidepharm / TCI' },
  { formula: 'C7H6BF3O2', nameZh: '对三氟甲基苯硼酸', priceUsdPerG: 0.48, supplier: 'Bidepharm / TCI' },
  { formula: 'C8H6', nameZh: '苯乙炔', priceUsdPerG: 0.18, supplier: 'Bidepharm / TCI' },
  { formula: 'C8H7Br', nameZh: '对溴苯乙烯', priceUsdPerG: 0.24, supplier: 'Bidepharm / TCI' },
  { formula: 'C8H7BrO', nameZh: '对溴苯乙酮 / α-溴代苯乙酮', priceUsdPerG: 0.16, supplier: 'Bidepharm / Macklin' },
  { formula: 'C8H8', nameZh: '苯乙烯', priceUsdPerG: 0.03, supplier: 'Bulk Commodity' },
  { formula: 'C8H9NO', nameZh: '乙酰苯胺', priceUsdPerG: 0.08, supplier: 'Macklin / Aladdin' },
  { formula: 'C8H9NO2', nameZh: '对氨基苯乙酸', priceUsdPerG: 0.22, supplier: 'Bidepharm / TCI' },
  { formula: 'C8H10O2', nameZh: '对苯二甲醇 / 1,4-二甲氧基苯', priceUsdPerG: 0.10, supplier: 'Macklin / Aladdin' },
  { formula: 'C8H11NO', nameZh: '4-甲氧基苄胺', priceUsdPerG: 0.16, supplier: 'Bidepharm / TCI' },
  { formula: 'C9H7N', nameZh: '喹啉 / 异喹啉', priceUsdPerG: 0.15, supplier: 'Macklin / TCI' },
  { formula: 'C9H8O', nameZh: '肉桂醛', priceUsdPerG: 0.08, supplier: 'Bulk Commodity' },
  { formula: 'C9H8O2', nameZh: '肉桂酸', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C9H10O', nameZh: '苯丙酮 / 肉桂醇', priceUsdPerG: 0.11, supplier: 'Macklin / TCI' },
  { formula: 'C9H10O2', nameZh: '苯丙酸 / 苯乙酸甲酯', priceUsdPerG: 0.10, supplier: 'Macklin / Aladdin' },
  { formula: 'C10H8', nameZh: '萘', priceUsdPerG: 0.04, supplier: 'Bulk Commodity' },
  { formula: 'C10H7Br', nameZh: '1-溴萘', priceUsdPerG: 0.22, supplier: 'Bidepharm / TCI' },
  { formula: 'C10H8O', nameZh: '1-萘酚 / 2-萘酚', priceUsdPerG: 0.10, supplier: 'Bulk Commodity' },
  { formula: 'C10H9N', nameZh: '1-萘胺 / 2-甲基喹啉', priceUsdPerG: 0.18, supplier: 'Macklin / TCI' },
  { formula: 'C12H10', nameZh: '联苯', priceUsdPerG: 0.09, supplier: 'Macklin / Aladdin' },
  { formula: 'C12H9Br', nameZh: '4-溴联苯', priceUsdPerG: 0.26, supplier: 'Bidepharm / TCI' },
  { formula: 'C12H11BO2', nameZh: '4-联苯硼酸', priceUsdPerG: 0.45, supplier: 'Bidepharm / TCI' },
  { formula: 'C12H11N', nameZh: '二苯胺', priceUsdPerG: 0.08, supplier: 'Bulk Commodity' },
  { formula: 'C12H10O', nameZh: '二苯醚', priceUsdPerG: 0.05, supplier: 'Bulk Commodity' },
  { formula: 'C13H10O', nameZh: '二苯甲酮', priceUsdPerG: 0.08, supplier: 'Bulk Commodity' },
  { formula: 'C14H10', nameZh: '蒽 / 菲 / 二苯乙炔', priceUsdPerG: 0.18, supplier: 'Macklin / TCI' },
  { formula: 'C18H15P', nameZh: '三苯基膦 (PPh₃)', priceUsdPerG: 0.09, supplier: 'Bulk Commodity' },
  { formula: 'C19H15Cl', nameZh: '三苯甲基氯 (TrtCl)', priceUsdPerG: 0.22, supplier: 'Bidepharm / TCI' },
];

export interface BuildingBlockCheck {
  purchasable: boolean;
  priceUsdPerG?: number;
  catalogName?: string;
  supplier?: string;
}

export function checkCommercialAvailability(
  graph: ChemGraph,
  maxPriceUsdPerG = 1.0
): BuildingBlockCheck {
  const formula = computeSummary(graph).formula;
  const hit = COMMERCIAL_BUILDING_BLOCKS.find(
    (b) => b.formula === formula && b.priceUsdPerG <= maxPriceUsdPerG
  );
  if (hit) {
    return {
      purchasable: true,
      priceUsdPerG: hit.priceUsdPerG,
      catalogName: hit.nameZh,
      supplier: hit.supplier,
    };
  }
  const heavyAtoms = graph.atoms.filter((a) => a.atomic_num > 1).length;
  if (heavyAtoms <= 5) {
    return {
      purchasable: true,
      priceUsdPerG: 0.15,
      catalogName: `基础小分子砌块 (${formula})`,
      supplier: 'Generic Commodity',
    };
  }
  return { purchasable: false };
}

export interface MultiStepRetroNode {
  id: string;
  title: string;
  formula: string;
  depth: number;
  graph: ChemGraph;
  availability: BuildingBlockCheck;
  /** 本节点采用的逆合成断键方案（若为可购叶节点或无法继续拆解则为 null） */
  chosenStep: RetrosynthesisDisconnection | null;
  children: MultiStepRetroNode[];
}

export interface MultiStepRetroRoute {
  id: string;
  root: MultiStepRetroNode;
  totalSteps: number;
  allLeavesPurchasable: boolean;
  purchasableLeafRatio: number;
  overallYieldPct: number;
  avgAtomEconomyPct: number;
  routeScore: number;
  leafCount: number;
}

/**
 * 多步逆合成树搜索（Beam / Best-First Tree Search + 商用可购砌块库截止）：
 * 对目标分子最多向下拆解 `maxDepth` 层，遇到商用可购廉价起始原料自动截止，
 * 返回按综合评分（全可购覆盖率、步数收敛性、总收率与平均原子经济性）排序的多条完整多步合成树。
 */
export function searchMultiStepRetrosynthesis(
  targetGraph: ChemGraph,
  targetTitle = '目标分子',
  opts?: { maxDepth?: number; beamWidth?: number; maxPriceUsdPerG?: number }
): MultiStepRetroRoute[] {
  const maxDepth = Math.max(1, Math.min(4, opts?.maxDepth ?? 3));
  const beamWidth = Math.max(1, Math.min(5, opts?.beamWidth ?? 3));
  const maxPrice = opts?.maxPriceUsdPerG ?? 1.0;

  let uid = 1;
  const expandNode = (
    graph: ChemGraph,
    title: string,
    depth: number,
    visitedFormulas: Set<string>
  ): MultiStepRetroNode => {
    const formula = computeSummary(graph).formula;
    const avail = checkCommercialAvailability(graph, maxPrice);
    const nodeId = `rt-${uid++}`;

    // 叶节点截止：深度达上限、或（非根节点且已命中可购廉价砌块）
    if (depth >= maxDepth || (depth > 0 && avail.purchasable)) {
      return {
        id: nodeId,
        title: avail.catalogName ? `${avail.catalogName} (${formula})` : title,
        formula,
        depth,
        graph,
        availability: avail,
        chosenStep: null,
        children: [],
      };
    }

    const steps = planRetrosynthesis(graph);
    const best = steps[0] ?? null;
    if (!best) {
      return {
        id: nodeId,
        title,
        formula,
        depth,
        graph,
        availability: avail,
        chosenStep: null,
        children: [],
      };
    }

    const nextVisited = new Set(visitedFormulas);
    nextVisited.add(formula);
    const children = best.precursors.map((p) => {
      const pf = computeSummary(p.graph).formula;
      if (nextVisited.has(pf)) {
        return {
          id: `rt-${uid++}`,
          title: p.title,
          formula: pf,
          depth: depth + 1,
          graph: p.graph,
          availability: checkCommercialAvailability(p.graph, maxPrice),
          chosenStep: null,
          children: [],
        };
      }
      return expandNode(p.graph, p.title, depth + 1, nextVisited);
    });

    return {
      id: nodeId,
      title,
      formula,
      depth,
      graph,
      availability: avail,
      chosenStep: best,
      children,
    };
  };

  // 根节点按 Beam 宽度同时展开前 beamWidth 条不同首步断键策略，形成多条候选多步路线
  const rootSteps = planRetrosynthesis(targetGraph).slice(0, beamWidth);
  const rootFormula = computeSummary(targetGraph).formula;
  const routes: MultiStepRetroRoute[] = [];

  for (let i = 0; i < rootSteps.length; i++) {
    const firstStep = rootSteps[i];
    const visited = new Set<string>([rootFormula]);
    const children = firstStep.precursors.map((p) => expandNode(p.graph, p.title, 1, visited));
    const root: MultiStepRetroNode = {
      id: `rt-root-${i + 1}`,
      title: targetTitle,
      formula: rootFormula,
      depth: 0,
      graph: targetGraph,
      availability: checkCommercialAvailability(targetGraph, maxPrice),
      chosenStep: firstStep,
      children,
    };

    // 统计整棵树的步数、叶节点可购率、总收率与平均 AE
    let stepCount = 0;
    let yieldFactor = 1;
    let aeSum = 0;
    let leafCount = 0;
    let purchasableLeaves = 0;

    const walk = (n: MultiStepRetroNode) => {
      if (n.chosenStep && n.children.length > 0) {
        stepCount += 1;
        yieldFactor *= Math.max(0.1, Math.min(1, n.chosenStep.estimatedYield / 100));
        aeSum += n.chosenStep.atomEconomyPct;
        n.children.forEach(walk);
      } else {
        leafCount += 1;
        if (n.availability.purchasable) purchasableLeaves += 1;
      }
    };
    walk(root);

    const purchasableLeafRatio = leafCount > 0 ? Math.round((purchasableLeaves / leafCount) * 1000) / 10 : 0;
    const overallYieldPct = Math.round(yieldFactor * 1000) / 10;
    const avgAtomEconomyPct = stepCount > 0 ? Math.round((aeSum / stepCount) * 10) / 10 : 0;
    const routeScore = Math.round(
      purchasableLeafRatio * 0.45 +
        avgAtomEconomyPct * 0.25 +
        overallYieldPct * 0.2 +
        Math.max(0, 100 - (stepCount - 1) * 18) * 0.1
    );

    routes.push({
      id: `multi-route-${i + 1}`,
      root,
      totalSteps: stepCount,
      allLeavesPurchasable: leafCount > 0 && purchasableLeaves === leafCount,
      purchasableLeafRatio,
      overallYieldPct,
      avgAtomEconomyPct,
      routeScore,
      leafCount,
    });
  }

  return routes.sort((a, b) => b.routeScore - a.routeScore);
}
