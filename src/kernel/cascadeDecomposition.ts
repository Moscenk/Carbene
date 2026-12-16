import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import type { CanvasNode, ChemGraph } from './types';

export interface CascadeProductSpec {
  title: string;
  coeff: number;
  notes: string;
  graph: ChemGraph;
}

export interface L0CascadeDecompositionSpec {
  hubFormula: string;
  hubCoeffIn: number;
  stepLabel: string;
  reagentsText: string;
  yieldPercent: number;
  products: CascadeProductSpec[];
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function lcm(a: number, b: number): number {
  if (a <= 0 || b <= 0) return 1;
  return Math.round((a * b) / gcd(a, b));
}

function makeSimpleGraph(
  id: string,
  atoms: Array<{ id: number; z: number; x: number; y: number; charge?: number; lp?: number; h?: number }>,
  bonds: Array<{ id: number; from: number; to: number; order: 1 | 2 | 3 }>
): ChemGraph {
  return {
    id,
    revision: 1,
    atoms: atoms.map((a) => ({
      id: a.id,
      atomic_num: a.z,
      formal_charge: a.charge ?? 0,
      lone_pairs: a.lp ?? 0,
      radical_electrons: 0,
      implicit_h: a.h ?? 0,
      pos_2d: [a.x, a.y],
      pos_3d: null,
    })),
    bonds: bonds.map((b) => ({
      id: b.id,
      from: b.from,
      to: b.to,
      order: b.order,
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
}

function hasAlkeneOrAlkyneTrap(nodes: CanvasNode[]): boolean {
  return nodes.some((n) =>
    n.graph.bonds.some((b) => {
      if (b.order < 2) return false;
      const u = n.graph.atoms.find((a) => a.id === b.from);
      const v = n.graph.atoms.find((a) => a.id === b.to);
      return u?.atomic_num === 6 && v?.atomic_num === 6;
    })
  );
}

/**
 * L0 确定性亚稳态自发级联分解检测器（零误报指纹 + 温度/捕获剂门槛）：
 * - 卤化叠氮 ClN₃ / BrN₃ / IN₃（T >= 260 K 且无烯烃/炔烃捕获剂）：2 XN₃ -> X₂ + 3 N₂↑
 * - 碳酸 H₂CO₃（T >= 273 K）：H₂CO₃ -> H₂O + CO₂↑
 * - 亚硫酸 H₂SO₃（T >= 273 K）：H₂SO₃ -> H₂O + SO₂↑
 */
export function detectL0CascadeDecomposition(
  hubNode: CanvasNode,
  reactantContextNodes: CanvasNode[],
  tempK: number,
  stamp: number
): L0CascadeDecompositionSpec | null {
  const formula = computeSummary(hubNode.graph).formula;

  // 1. 卤化叠氮 XN₃（ClN₃ / BrN₃ / IN₃）
  if (formula === 'ClN3' || formula === 'BrN3' || formula === 'IN3') {
    if (tempK < 260 || hasAlkeneOrAlkyneTrap(reactantContextNodes)) return null;
    const halZ = formula === 'ClN3' ? 17 : formula === 'IN3' ? 53 : 35;
    const halName = halZ === 17 ? '氯气' : halZ === 53 ? '碘单质' : '溴单质';
    const halSym = halZ === 17 ? 'Cl₂' : halZ === 53 ? 'I₂' : 'Br₂';
    const xn3Sym = halZ === 17 ? 'ClN₃' : halZ === 53 ? 'IN₃' : 'BrN₃';
    return {
      hubFormula: formula,
      hubCoeffIn: 2,
      stepLabel: `自发歧化分解（2 ${xn3Sym} → ${halSym} + 3 N₂↑）`,
      reagentsText: `室温无捕获剂自发分解（${tempK} K；释放的 ${halSym} 可继续消耗过量叠氮盐）`,
      yieldPercent: 95,
      products: [
        {
          title: halName,
          coeff: 1,
          notes: `${xn3Sym} 歧化分解再生的 ${halName}（一锅中若叠氮盐过量将继续反应，净耗 1 当量 ${halSym}）`,
          graph: makeSimpleGraph(
            `casc-x2-${stamp}`,
            [
              { id: 1, z: halZ, x: 222, y: 190, lp: 3 },
              { id: 2, z: halZ, x: 298, y: 190, lp: 3 },
            ],
            [{ id: 1, from: 1, to: 2, order: 1 }]
          ),
        },
        {
          title: '氮气',
          coeff: 3,
          notes: `${xn3Sym} 剧烈歧化分解释放的大量氮气（ΔrG° 极负）`,
          graph: makeSimpleGraph(
            `casc-n2-${stamp}`,
            [
              { id: 1, z: 7, x: 224, y: 190, lp: 1 },
              { id: 2, z: 7, x: 296, y: 190, lp: 1 },
            ],
            [{ id: 1, from: 1, to: 2, order: 3 }]
          ),
        },
      ],
    };
  }

  // 2. 碳酸 H₂CO₃ -> H₂O + CO₂↑
  if (formula === 'CH2O3' && tempK >= 273) {
    return {
      hubFormula: formula,
      hubCoeffIn: 1,
      stepLabel: '自发分解（H₂CO₃ → H₂O + CO₂↑）',
      reagentsText: `亚稳态碳酸室温自发分解（${tempK} K）`,
      yieldPercent: 98,
      products: [
        {
          title: '水',
          coeff: 1,
          notes: '碳酸分解生成水',
          graph: makeSimpleGraph(`casc-h2o-${stamp}`, [{ id: 1, z: 8, x: 260, y: 190, lp: 2, h: 2 }], []),
        },
        {
          title: '二氧化碳',
          coeff: 1,
          notes: '碳酸分解逸出二氧化碳气体',
          graph: makeSimpleGraph(
            `casc-co2-${stamp}`,
            [
              { id: 1, z: 8, x: 190, y: 190, lp: 2 },
              { id: 2, z: 6, x: 260, y: 190, lp: 0 },
              { id: 3, z: 8, x: 330, y: 190, lp: 2 },
            ],
            [
              { id: 1, from: 1, to: 2, order: 2 },
              { id: 2, from: 2, to: 3, order: 2 },
            ]
          ),
        },
      ],
    };
  }

  // 3. 亚硫酸 H₂SO₃ -> H₂O + SO₂↑
  if (formula === 'H2O3S' && tempK >= 273) {
    return {
      hubFormula: formula,
      hubCoeffIn: 1,
      stepLabel: '自发分解（H₂SO₃ → H₂O + SO₂↑）',
      reagentsText: `亚稳态亚硫酸室温自发分解（${tempK} K）`,
      yieldPercent: 95,
      products: [
        {
          title: '水',
          coeff: 1,
          notes: '亚硫酸分解生成水',
          graph: makeSimpleGraph(`casc-h2o-s-${stamp}`, [{ id: 1, z: 8, x: 260, y: 190, lp: 2, h: 2 }], []),
        },
        {
          title: '二氧化硫',
          coeff: 1,
          notes: '亚硫酸分解逸出二氧化硫气体',
          graph: makeSimpleGraph(
            `casc-so2-${stamp}`,
            [
              { id: 1, z: 8, x: 196, y: 210, lp: 2 },
              { id: 2, z: 16, x: 260, y: 175, lp: 1 },
              { id: 3, z: 8, x: 324, y: 210, lp: 2 },
            ],
            [
              { id: 1, from: 1, to: 2, order: 2 },
              { id: 2, from: 2, to: 3, order: 2 },
            ]
          ),
        },
      ],
    };
  }

  // 4. 热敏脱羧级联：偕二羧酸（默认 T >= 405 K，α-强吸电子基时 >= 320 K）与 β-酮酸（T >= 380 K）→ 脱羧产物 + CO₂↑
  if (tempK >= 320) {
    const g = hubNode.graph;
    const amap = new Map(g.atoms.map((a) => [a.id, a]));
    const adj = new Map<number, Array<{ to: number; order: number }>>();
    for (const a of g.atoms) adj.set(a.id, []);
    for (const b of g.bonds) {
      adj.get(b.from)?.push({ to: b.to, order: b.order });
      adj.get(b.to)?.push({ to: b.from, order: b.order });
    }
    const findCarboxylGroup = (cid: number): { cId: number; dblOId: number; ohOId: number; alphaCId: number } | null => {
      const a = amap.get(cid);
      if (!a || a.atomic_num !== 6) return null;
      const nbs = adj.get(cid) ?? [];
      const dblO = nbs.find((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
      const ohO = nbs.find((e) => {
        const o = amap.get(e.to);
        return (
          e.order === 1 &&
          o?.atomic_num === 8 &&
          o.formal_charge === 0 &&
          ((o.implicit_h ?? 0) > 0 || (adj.get(o.id) ?? []).some((oe) => amap.get(oe.to)?.atomic_num === 1))
        );
      });
      const alphaC = nbs.find((e) => e.order === 1 && amap.get(e.to)?.atomic_num === 6);
      if (!dblO || !ohO || !alphaC) return null;
      return { cId: cid, dblOId: dblO.to, ohOId: ohO.to, alphaCId: alphaC.to };
    };

    const carboxyls = g.atoms
      .map((a) => findCarboxylGroup(a.id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    for (const cooh of carboxyls) {
      const alphaNbs = adj.get(cooh.alphaCId) ?? [];
      const otherCoohOnSameAlpha = carboxyls.some(
        (other) => other.cId !== cooh.cId && other.alphaCId === cooh.alphaCId
      );
      const hasBetaKeto = alphaNbs.some((e) => {
        if (e.to === cooh.cId || e.order !== 1) return false;
        const nb = amap.get(e.to);
        if (!nb || nb.atomic_num !== 6) return false;
        const nbEdges = adj.get(nb.id) ?? [];
        const hasDblO = nbEdges.some((ne) => ne.order === 2 && amap.get(ne.to)?.atomic_num === 8);
        const isAlsoCooh = carboxyls.some((c2) => c2.cId === nb.id);
        return hasDblO && !isAlsoCooh;
      });
      if (!otherCoohOnSameAlpha && !hasBetaKeto) continue;

      const hasAlphaEwg = alphaNbs.some((e) => {
        if (e.to === cooh.cId) return false;
        const nb = amap.get(e.to);
        if (!nb) return false;
        return nb.atomic_num === 9 || nb.atomic_num === 17 || nb.atomic_num === 7;
      });
      const tDecomp = otherCoohOnSameAlpha ? (hasAlphaEwg ? 320 : 405) : 380;
      if (tempK < tDecomp) continue;

      const dropIds = new Set<number>([cooh.cId, cooh.dblOId, cooh.ohOId]);
      for (const oe of adj.get(cooh.ohOId) ?? []) {
        if (amap.get(oe.to)?.atomic_num === 1) dropIds.add(oe.to);
      }
      const nextG = cloneGraph(g);
      nextG.id = `casc-decarbox-${stamp}`;
      nextG.atoms = nextG.atoms.filter((a) => !dropIds.has(a.id));
      nextG.bonds = nextG.bonds.filter((b) => !dropIds.has(b.from) && !dropIds.has(b.to));
      const alphaAtom = nextG.atoms.find((a) => a.id === cooh.alphaCId);
      if (alphaAtom) alphaAtom.implicit_h = (alphaAtom.implicit_h ?? 0) + 1;
      const analyzed = analyzeGraphLocal(nextG, false).graph;
      const kindZh = otherCoohOnSameAlpha ? '偕二羧酸' : 'β-酮酸';
      return {
        hubFormula: formula,
        hubCoeffIn: 1,
        stepLabel: `${kindZh}受热脱羧（T ≥ ${tDecomp} K → 脱羧产物 + CO₂↑）`,
        reagentsText: `经六元环过渡态受热脱羧（当前 ${tempK} K ≥ ${tDecomp} K）`,
        yieldPercent: 92,
        products: [
          {
            title: '脱羧产物',
            coeff: 1,
            notes: `${hubNode.title} 经${kindZh}热脱羧生成的主产物`,
            graph: analyzed,
          },
          {
            title: '二氧化碳',
            coeff: 1,
            notes: `${kindZh}受热脱羧逸出的 CO₂ 气体`,
            graph: makeSimpleGraph(
              `casc-co2-dec-${stamp}`,
              [
                { id: 1, z: 8, x: 190, y: 190, lp: 2 },
                { id: 2, z: 6, x: 260, y: 190, lp: 0 },
                { id: 3, z: 8, x: 330, y: 190, lp: 2 },
              ],
              [
                { id: 1, from: 1, to: 2, order: 2 },
                { id: 2, from: 2, to: 3, order: 2 },
              ]
            ),
          },
        ],
      };
    }
  }

  return null;
}
