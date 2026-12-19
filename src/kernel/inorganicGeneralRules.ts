/**
 * 通用无机反应通则（氧化物水合/酸碱中和、过氧化物、卤素/氮/硫非金属氧化还原与歧化、
 * 弱酸/铵盐/碳酸盐/硫代硫酸盐复分解、单物质热分解）与有机通用图重写（催化加氢、酯皂化）。
 * 所有产物均经化学计量配平并构造完整 ChemGraph，严格通过全局元素与电荷守恒门控。
 */

import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import { balanceReactionEquation } from './dagAndExport';
import type { CanvasNode, ChemGraph } from './types';
import type {
  SandboxDeductionResult,
  SandboxEdgeBlueprint,
  SandboxNodeBlueprint,
  SandboxReactionConditions,
} from './universalReactionSandbox';

interface AtomInit {
  id: number;
  z: number;
  x: number;
  y: number;
  fc?: number;
  ih?: number;
  lp?: number;
  rad?: number;
}
interface BondInit {
  from: number;
  to: number;
  order: number;
}

function mkGraph(id: string, atoms: AtomInit[], bonds: BondInit[], explicitH = true): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map((a) => ({
      id: a.id,
      atomic_num: a.z,
      formal_charge: a.fc ?? 0,
      radical_electrons: a.rad ?? 0,
      implicit_h: a.ih ?? 0,
      lone_pairs: a.lp ?? 0,
      pos_2d: [a.x, a.y],
      pos_3d: null,
    })),
    bonds: bonds.map((b, i) => ({
      id: i + 1,
      from: b.from,
      to: b.to,
      order: b.order,
      stereo: 'None',
      is_aromatic: false,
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
  return analyzeGraphLocal(raw, !explicitH).graph;
}

// ===== 通用小分子/无机物种图构造器 =====
const gH2O = () => mkGraph('gr-h2o', [{ id: 1, z: 8, x: 0, y: 0, ih: 2, lp: 2 }], []);
const gO2 = () => mkGraph('gr-o2', [{ id: 1, z: 8, x: -24, y: 0, lp: 2 }, { id: 2, z: 8, x: 24, y: 0, lp: 2 }], [{ from: 1, to: 2, order: 2 }]);
const gCO2 = () => mkGraph('gr-co2', [{ id: 1, z: 6, x: 0, y: 0 }, { id: 2, z: 8, x: -42, y: 0, lp: 2 }, { id: 3, z: 8, x: 42, y: 0, lp: 2 }], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 2 }]);
const gSO2 = () => mkGraph('gr-so2', [{ id: 1, z: 16, x: 0, y: 0, lp: 1 }, { id: 2, z: 8, x: -38, y: 22, lp: 2 }, { id: 3, z: 8, x: 38, y: 22, lp: 2 }], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 2 }]);
const gNH3 = () => mkGraph('gr-nh3', [{ id: 1, z: 7, x: 0, y: 0, ih: 3, lp: 1 }], []);
const gNO = () => mkGraph('gr-no', [{ id: 1, z: 7, x: -22, y: 0, lp: 1, rad: 1 }, { id: 2, z: 8, x: 22, y: 0, lp: 2 }], [{ from: 1, to: 2, order: 2 }]);
const gNO2 = () => mkGraph('gr-no2', [{ id: 1, z: 7, x: 0, y: 0, fc: 1 }, { id: 2, z: 8, x: -38, y: 20, lp: 2 }, { id: 3, z: 8, x: 38, y: 20, fc: -1, lp: 3 }], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }]);
const gSulfur = () => mkGraph('gr-s', [{ id: 1, z: 16, x: 0, y: 0, lp: 2 }], []);
const gHX = (halZ: number) => mkGraph(`gr-hx-${halZ}`, [{ id: 1, z: halZ, x: 0, y: 0, ih: 1, lp: 3 }], []);
const gHXO = (halZ: number) => mkGraph(`gr-hxo-${halZ}`, [{ id: 1, z: 8, x: -24, y: 0, ih: 1, lp: 2 }, { id: 2, z: halZ, x: 24, y: 0, lp: 3 }], [{ from: 1, to: 2, order: 1 }]);
const gH2SO3 = () => mkGraph('gr-h2so3', [{ id: 1, z: 16, x: 0, y: 0, lp: 1 }, { id: 2, z: 8, x: 0, y: -44, lp: 2 }, { id: 3, z: 8, x: -40, y: 24, ih: 1, lp: 2 }, { id: 4, z: 8, x: 40, y: 24, ih: 1, lp: 2 }], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]);
const gH2SO4 = () => mkGraph('gr-h2so4', [{ id: 1, z: 16, x: 0, y: 0 }, { id: 2, z: 8, x: -32, y: -32, lp: 2 }, { id: 3, z: 8, x: 32, y: -32, lp: 2 }, { id: 4, z: 8, x: -32, y: 32, ih: 1, lp: 2 }, { id: 5, z: 8, x: 32, y: 32, ih: 1, lp: 2 }], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 2 }, { from: 1, to: 4, order: 1 }, { from: 1, to: 5, order: 1 }]);
const gHNO3 = () => mkGraph('gr-hno3', [{ id: 1, z: 7, x: 0, y: 0, fc: 1 }, { id: 2, z: 8, x: -40, y: 0, ih: 1, lp: 2 }, { id: 3, z: 8, x: 34, y: -28, lp: 2 }, { id: 4, z: 8, x: 34, y: 28, fc: -1, lp: 3 }], [{ from: 1, to: 2, order: 1 }, { from: 1, to: 3, order: 2 }, { from: 1, to: 4, order: 1 }]);
const gH3PO4 = () => mkGraph('gr-h3po4', [{ id: 1, z: 15, x: 0, y: 0 }, { id: 2, z: 8, x: 0, y: -44, lp: 2 }, { id: 3, z: 8, x: -42, y: 18, ih: 1, lp: 2 }, { id: 4, z: 8, x: 42, y: 18, ih: 1, lp: 2 }, { id: 5, z: 8, x: 0, y: 46, ih: 1, lp: 2 }], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }, { from: 1, to: 5, order: 1 }]);
const gH2SiO3 = () => mkGraph('gr-h2sio3', [{ id: 1, z: 14, x: 0, y: 0 }, { id: 2, z: 8, x: 0, y: -44, lp: 2 }, { id: 3, z: 8, x: -40, y: 24, ih: 1, lp: 2 }, { id: 4, z: 8, x: 40, y: 24, ih: 1, lp: 2 }], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]);
const gSiF4 = () => mkGraph('gr-sif4', [{ id: 1, z: 14, x: 0, y: 0 }, { id: 2, z: 9, x: 0, y: -44, lp: 3 }, { id: 3, z: 9, x: 44, y: 0, lp: 3 }, { id: 4, z: 9, x: 0, y: 44, lp: 3 }, { id: 5, z: 9, x: -44, y: 0, lp: 3 }], [{ from: 1, to: 2, order: 1 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }, { from: 1, to: 5, order: 1 }]);

function gMetalHydroxide(metalZ: number, valence: number): ChemGraph {
  if (valence === 1) {
    return mkGraph(`gr-moh-${metalZ}`, [{ id: 1, z: metalZ, x: -34, y: 0, fc: 1 }, { id: 2, z: 8, x: 34, y: 0, fc: -1, ih: 1, lp: 3 }], []);
  }
  if (valence === 2) {
    return mkGraph(`gr-moh2-${metalZ}`, [
      { id: 1, z: metalZ, x: 0, y: 0, fc: 2 },
      { id: 2, z: 8, x: -48, y: 0, fc: -1, ih: 1, lp: 3 },
      { id: 3, z: 8, x: 48, y: 0, fc: -1, ih: 1, lp: 3 },
    ], []);
  }
  // 三价氢氧化物（如 Al(OH)3, Fe(OH)3）用共价配位表示
  return mkGraph(`gr-moh3-${metalZ}`, [
    { id: 1, z: metalZ, x: 0, y: 0 },
    { id: 2, z: 8, x: 0, y: -44, ih: 1, lp: 2 },
    { id: 3, z: 8, x: -40, y: 24, ih: 1, lp: 2 },
    { id: 4, z: 8, x: 40, y: 24, ih: 1, lp: 2 },
  ], [{ from: 1, to: 2, order: 1 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]);
}

function gMetalOxide(metalZ: number, valence: number): ChemGraph {
  if (valence === 2) {
    return mkGraph(`gr-mo-${metalZ}`, [{ id: 1, z: metalZ, x: -32, y: 0, fc: 2 }, { id: 2, z: 8, x: 32, y: 0, fc: -2, lp: 4 }], []);
  }
  return mkGraph(`gr-m2o-${metalZ}`, [{ id: 1, z: metalZ, x: -48, y: 0, fc: 1 }, { id: 2, z: 8, x: 0, y: 0, fc: -2, lp: 4 }, { id: 3, z: metalZ, x: 48, y: 0, fc: 1 }], []);
}

function gMetalHalide(metalZ: number, valence: number, halZ: number): ChemGraph {
  if (valence === 1) {
    return mkGraph(`gr-mx-${metalZ}-${halZ}`, [{ id: 1, z: metalZ, x: -34, y: 0, fc: 1 }, { id: 2, z: halZ, x: 34, y: 0, fc: -1, lp: 4 }], []);
  }
  if (valence === 2) {
    return mkGraph(`gr-mx2-${metalZ}-${halZ}`, [
      { id: 1, z: metalZ, x: 0, y: 0, fc: 2 },
      { id: 2, z: halZ, x: -48, y: 0, fc: -1, lp: 4 },
      { id: 3, z: halZ, x: 48, y: 0, fc: -1, lp: 4 },
    ], []);
  }
  return mkGraph(`gr-mx3-${metalZ}-${halZ}`, [
    { id: 1, z: metalZ, x: 0, y: 0 },
    { id: 2, z: halZ, x: 0, y: -44, lp: 3 },
    { id: 3, z: halZ, x: -40, y: 24, lp: 3 },
    { id: 4, z: halZ, x: 40, y: 24, lp: 3 },
  ], [{ from: 1, to: 2, order: 1 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]);
}

function gMetalHypohalite(metalZ: number, halZ: number): ChemGraph {
  return mkGraph(`gr-mxo-${metalZ}-${halZ}`, [
    { id: 1, z: metalZ, x: -56, y: 0, fc: 1 },
    { id: 2, z: 8, x: 0, y: 0, fc: -1, lp: 3 },
    { id: 3, z: halZ, x: 44, y: 0, lp: 3 },
  ], [{ from: 2, to: 3, order: 1 }]);
}

function gMetalCarbonate(metalZ: number, valence: number): ChemGraph {
  const base: AtomInit[] = [
    { id: 1, z: 6, x: 0, y: 0 },
    { id: 2, z: 8, x: 0, y: -42, lp: 2 },
    { id: 3, z: 8, x: -38, y: 22, fc: -1, lp: 3 },
    { id: 4, z: 8, x: 38, y: 22, fc: -1, lp: 3 },
  ];
  const bonds: BondInit[] = [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }];
  if (valence === 1) {
    base.push({ id: 5, z: metalZ, x: -72, y: 40, fc: 1 }, { id: 6, z: metalZ, x: 72, y: 40, fc: 1 });
  } else {
    base.push({ id: 5, z: metalZ, x: 0, y: 66, fc: 2 });
  }
  return mkGraph(`gr-mco3-${metalZ}`, base, bonds);
}

function gMetalSulfate(metalZ: number, valence: number): ChemGraph {
  const base: AtomInit[] = [
    { id: 1, z: 16, x: 0, y: 0 },
    { id: 2, z: 8, x: -32, y: -32, lp: 2 },
    { id: 3, z: 8, x: 32, y: -32, lp: 2 },
    { id: 4, z: 8, x: -32, y: 32, fc: -1, lp: 3 },
    { id: 5, z: 8, x: 32, y: 32, fc: -1, lp: 3 },
  ];
  const bonds: BondInit[] = [
    { from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 2 },
    { from: 1, to: 4, order: 1 }, { from: 1, to: 5, order: 1 },
  ];
  if (valence === 1) {
    base.push({ id: 6, z: metalZ, x: -72, y: 44, fc: 1 }, { id: 7, z: metalZ, x: 72, y: 44, fc: 1 });
  } else {
    base.push({ id: 6, z: metalZ, x: 0, y: 74, fc: 2 });
  }
  return mkGraph(`gr-mso4-${metalZ}`, base, bonds);
}

function gMetalNitrate(metalZ: number, valence: number): ChemGraph {
  const atoms: AtomInit[] = [{ id: 1, z: metalZ, x: 0, y: 0, fc: valence }];
  const bonds: BondInit[] = [];
  let nextId = 2;
  for (let k = 0; k < valence; k++) {
    const ox = valence === 1 ? 66 : (k === 0 ? -74 : 74);
    const nId = nextId++;
    const o1 = nextId++;
    const o2 = nextId++;
    const o3 = nextId++;
    atoms.push(
      { id: nId, z: 7, x: ox, y: 0, fc: 1 },
      { id: o1, z: 8, x: ox, y: -38, lp: 2 },
      { id: o2, z: 8, x: ox - 32, y: 22, fc: -1, lp: 3 },
      { id: o3, z: 8, x: ox + 32, y: 22, fc: -1, lp: 3 }
    );
    bonds.push({ from: nId, to: o1, order: 2 }, { from: nId, to: o2, order: 1 }, { from: nId, to: o3, order: 1 });
  }
  return mkGraph(`gr-mno3-${metalZ}`, atoms, bonds);
}

function buildBalancedResult(opts: {
  reactantNodes: CanvasNode[];
  catalystNodes?: CanvasNode[];
  products: Array<{ title: string; graph: ChemGraph; notes?: string; spinLabel?: string }>;
  explicitCoeffs?: { reactantCoeffs: number[]; productCoeffs: number[] };
  title: string;
  summary: string;
  stepLabel: string;
  reagentsText: string;
  reactionClass: string;
  deltaGKjMol?: number;
  cond: SandboxReactionConditions;
}): SandboxDeductionResult | null {
  const bal = balanceReactionEquation(
    opts.reactantNodes.map((n) => n.graph),
    opts.products.map((p) => p.graph)
  );
  const coeffs =
    bal && bal.balanced
      ? { reactantCoeffs: bal.reactantCoeffs, productCoeffs: bal.productCoeffs }
      : opts.explicitCoeffs ?? null;
  if (!coeffs) return null;

  const newNodes: SandboxNodeBlueprint[] = opts.products.map((p, i) => ({
    tempKey: `gen_p_${i}`,
    title: p.title,
    notes: p.notes ?? opts.summary,
    graph: p.graph,
    spinLabel: p.spinLabel,
  }));
  const newEdges: SandboxEdgeBlueprint[] = [
    {
      reactantRefs: opts.reactantNodes.map((n) => `existing:${n.id}`),
      productRefs: newNodes.map((n) => `new:${n.tempKey}`),
      reactantCoeffs: coeffs.reactantCoeffs,
      productCoeffs: coeffs.productCoeffs,
      reagentsText: opts.reagentsText,
      stepLabel: opts.stepLabel,
      yieldPercent: 95,
      arrowKind: 'forward',
    },
  ];
  return {
    matched: true,
    layer0ProductsComplete: true,
    stage2Resolved: true,
    funnelStage: 'Stage 2A',
    reactionClass: opts.reactionClass,
    deltaGKjMol: opts.deltaGKjMol,
    confidenceTier: 'high',
    title: opts.title,
    summary: opts.summary,
    conditionsUsed: opts.cond,
    newNodes,
    newEdges,
    ...(opts.catalystNodes && opts.catalystNodes.length > 0
      ? { catalystNodeIds: opts.catalystNodes.map((c) => c.id) }
      : {}),
  };
}

/**
 * 单物质热分解通则（碳酸氢盐 >= 380 K、碳酸盐 >= 900 K、氯酸钾 >= 650 K）
 */
export function deduceSingleReactantThermalDecomposition(
  node: CanvasNode,
  cond: SandboxReactionConditions
): SandboxDeductionResult | null {
  const f = computeSummary(node.graph).formula;
  // 1. 碳酸氢盐热分解：2 MHCO3 -> M2CO3 + CO2↑ + H2O
  if ((f === 'CHNaO3' || f === 'CHKO3') && cond.tempK >= 380) {
    const mz = f === 'CHNaO3' ? 11 : 19;
    const mSym = mz === 11 ? 'Na' : 'K';
    return buildBalancedResult({
      reactantNodes: [node],
      products: [
        { title: `${mz === 11 ? '碳酸钠' : '碳酸钾'} (${mSym}₂CO₃)`, graph: gMetalCarbonate(mz, 1) },
        { title: '二氧化碳 (CO₂↑)', graph: gCO2(), spinLabel: '气体 ↑' },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `碳酸氢盐热分解（2 ${mSym}HCO₃ —[Δ]→ ${mSym}₂CO₃ + CO₂↑ + H₂O）`,
      summary: `在 ${cond.tempK} K 加热条件下，碳酸氢盐发生热分解生成碳酸正盐、二氧化碳气体与水。`,
      stepLabel: '热分解 (Δ)',
      reagentsText: `${cond.tempK} K 加热`,
      reactionClass: 'thermal_decomposition',
      deltaGKjMol: -15,
      cond,
    });
  }
  // 2. 难溶碳酸盐高温煅烧分解：MCO3 -> MO + CO2↑
  const carbMap: Record<string, { z: number; name: string; oxName: string; minT: number }> = {
    CCaO3: { z: 20, name: '碳酸钙', oxName: '氧化钙 (CaO)', minT: 900 },
    CMgO3: { z: 12, name: '碳酸镁', oxName: '氧化镁 (MgO)', minT: 700 },
    CCuO3: { z: 29, name: '碳酸铜', oxName: '氧化铜 (CuO)', minT: 550 },
    CO3Zn: { z: 30, name: '碳酸锌', oxName: '氧化锌 (ZnO)', minT: 550 },
  };
  const carb = carbMap[f];
  if (carb && cond.tempK >= carb.minT) {
    return buildBalancedResult({
      reactantNodes: [node],
      products: [
        { title: carb.oxName, graph: gMetalOxide(carb.z, 2) },
        { title: '二氧化碳 (CO₂↑)', graph: gCO2(), spinLabel: '气体 ↑' },
      ],
      title: `${carb.name}高温热分解（${f} —[${cond.tempK} K]→ ${carb.oxName} + CO₂↑）`,
      summary: `在 ${cond.tempK} K 高温下，${carb.name}脱羧分解为金属氧化物与 CO₂ 气体。`,
      stepLabel: '高温热分解',
      reagentsText: `${cond.tempK} K`,
      reactionClass: 'thermal_decomposition',
      deltaGKjMol: -10,
      cond,
    });
  }
  return null;
}

/**
 * 通用无机反应通则 + 有机催化加氢与酯皂化图重写
 */
export function deduceGeneralInorganicAndOrganicRules(
  selectedNodes: CanvasNode[],
  cond: SandboxReactionConditions
): SandboxDeductionResult | null {
  const byFormula = new Map<string, CanvasNode>();
  for (const n of selectedNodes) {
    const f = computeSummary(n.graph).formula;
    if (!byFormula.has(f)) byFormula.set(f, n);
  }
  const get = (...fs: string[]) => fs.map((f) => byFormula.get(f)).find(Boolean) ?? null;

  const h2o = get('H2O');
  const co2 = get('CO2');
  const so2 = get('O2S');
  const so3 = get('O3S');
  const cl2 = get('Cl2');
  const br2 = get('Br2');
  const i2 = get('I2');
  const h2s = get('H2S');
  const hcl = get('ClH');
  const h2so4 = get('H2O4S');
  const hno3 = get('HNO3');
  const hf = get('FH');
  const naoh = get('HNaO');
  const koh = get('HKO');
  const caoh2 = get('CaH2O2');
  const baoh2 = get('BaH2O2');
  const baseNode = naoh ?? koh ?? caoh2 ?? baoh2;

  // === 1. 三组分：Cl2 + SO2 + H2O -> H2SO4 + 2 HCl ===
  if (cl2 && so2 && h2o && selectedNodes.length === 3) {
    return buildBalancedResult({
      reactantNodes: [cl2, so2, h2o],
      products: [
        { title: '硫酸 (H₂SO₄)', graph: gH2SO4() },
        { title: '氯化氢 / 盐酸 (HCl)', graph: gHX(17) },
      ],
      title: '氯气氧化二氧化硫水溶液（Cl₂ + SO₂ + 2 H₂O → H₂SO₄ + 2 HCl）',
      summary: '水溶液中 Cl₂ 将 S(+4) 氧化为 S(+6)（硫酸），自身还原为 Cl⁻（盐酸），ΔE° ≈ +1.19 V。',
      stepLabel: '水溶液氧化还原',
      reagentsText: '水相氧化还原',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -230,
      cond,
    });
  }

  // === 2. 有机催化加氢：烯烃 C=C 或 醛/酮 C=O + H2 (Pd / Pt / Ni 催化) ===
  const h2Node = get('H2');
  const catMetal = selectedNodes.find((n) => {
    const f = computeSummary(n.graph).formula;
    return f === 'Pd' || f === 'Pt' || f === 'Ni';
  });
  if (h2Node && catMetal && selectedNodes.length === 3) {
    const subNode = selectedNodes.find((n) => n.id !== h2Node.id && n.id !== catMetal.id);
    if (subNode && subNode.graph.atoms.some((a) => a.atomic_num === 6)) {
      const g = cloneGraph(subNode.graph);
      const amap = new Map(g.atoms.map((a) => [a.id, a]));
      // 优先还原非芳环 C=C，其次还原醛/酮 C=O
      const targetBond =
        g.bonds.find((b) => !b.is_aromatic && b.order === 2 && amap.get(b.from)?.atomic_num === 6 && amap.get(b.to)?.atomic_num === 6) ??
        g.bonds.find((b) => !b.is_aromatic && b.order === 2 && ((amap.get(b.from)?.atomic_num === 6 && amap.get(b.to)?.atomic_num === 8) || (amap.get(b.from)?.atomic_num === 8 && amap.get(b.to)?.atomic_num === 6)));
      if (targetBond) {
        targetBond.order = 1;
        const a1 = amap.get(targetBond.from)!;
        const a2 = amap.get(targetBond.to)!;
        a1.implicit_h = (a1.implicit_h ?? 0) + 1;
        a2.implicit_h = (a2.implicit_h ?? 0) + 1;
        g.atoms.forEach((a) => { a.pos_3d = null; });
        g.sdf_3d = null;
        const prodGraph = analyzeGraphLocal(g, false).graph;
        const prodFormula = computeSummary(prodGraph).formula;
        return buildBalancedResult({
          reactantNodes: [subNode, h2Node],
          catalystNodes: [catMetal],
          products: [{ title: `催化加氢产物 (${prodFormula})`, graph: prodGraph }],
          title: `多相催化加氢（${subNode.title} + H₂ —[${catMetal.title}]→ ${prodFormula}）`,
          summary: `在 ${catMetal.title} 金属表面 H₂ 解离吸附，向不饱和双键发生顺式催化加氢还原。`,
          stepLabel: `${catMetal.title} 催化加氢`,
          reagentsText: `H₂ / ${catMetal.title}`,
          reactionClass: 'catalytic_hydrogenation',
          deltaGKjMol: -120,
          cond,
        });
      }
    }
  }

  // === 3. 有机酯碱催化皂化：R-C(=O)-O-R' + NaOH/KOH -> R-COOM + R'-OH ===
  if ((naoh || koh) && selectedNodes.length === 2) {
    const alk = (naoh ?? koh)!;
    const metalZ = naoh ? 11 : 19;
    const esterNode = selectedNodes.find((n) => n.id !== alk.id);
    if (esterNode) {
      const g = cloneGraph(esterNode.graph);
      const amap = new Map(g.atoms.map((a) => [a.id, a]));
      const adj = new Map<number, Array<{ to: number; order: number; bondId: number }>>();
      for (const a of g.atoms) adj.set(a.id, []);
      for (const b of g.bonds) {
        adj.get(b.from)?.push({ to: b.to, order: b.order, bondId: b.id });
        adj.get(b.to)?.push({ to: b.from, order: b.order, bondId: b.id });
      }
      // 寻找酯基：C(=O)-O-C（其中单键 O 不带 H 且连向另一个碳原子）
      let cleaveBondId: number | null = null;
      let acylCId = -1;
      let alkoxyOId = -1;
      for (const a of g.atoms) {
        if (a.atomic_num !== 6) continue;
        const nbs = adj.get(a.id) ?? [];
        const hasCarbO = nbs.some((e) => e.order === 2 && amap.get(e.to)?.atomic_num === 8);
        if (!hasCarbO) continue;
        for (const e of nbs) {
          if (e.order !== 1) continue;
          const oAtom = amap.get(e.to);
          if (!oAtom || oAtom.atomic_num !== 8 || (oAtom.implicit_h ?? 0) > 0) continue;
          const oNbs = adj.get(oAtom.id) ?? [];
          if (oNbs.some((oe) => oe.to !== a.id && amap.get(oe.to)?.atomic_num === 6)) {
            cleaveBondId = e.bondId;
            acylCId = a.id;
            alkoxyOId = oAtom.id;
            break;
          }
        }
        if (cleaveBondId !== null) break;
      }
      if (cleaveBondId !== null) {
        // 断开 C(=O)-O 键并按连通分量拆分为羧酸根与醇
        const remBonds = g.bonds.filter((b) => b.id !== cleaveBondId);
        const compAdj = new Map<number, number[]>();
        for (const a of g.atoms) compAdj.set(a.id, []);
        for (const b of remBonds) {
          compAdj.get(b.from)?.push(b.to);
          compAdj.get(b.to)?.push(b.from);
        }
        const collectComp = (start: number) => {
          const seen = new Set<number>([start]);
          const q = [start];
          while (q.length) {
            const u = q.shift()!;
            for (const v of compAdj.get(u) ?? []) {
              if (!seen.has(v)) { seen.add(v); q.push(v); }
            }
          }
          return seen;
        };
        const acylSet = collectComp(acylCId);
        const alkSet = collectComp(alkoxyOId);
        if (!acylSet.has(alkoxyOId)) {
          // 构造羧酸盐：给 acylC 接上 [O-] 并配 [Na+]/[K+]
          const maxId = Math.max(...g.atoms.map((a) => a.id), 10);
          const acylC = amap.get(acylCId)!;
          const saltAtoms = g.atoms.filter((a) => acylSet.has(a.id)).map((a) => ({ ...a, pos_3d: null }));
          const oNegId = maxId + 1;
          const mPosId = maxId + 2;
          saltAtoms.push(
            { id: oNegId, atomic_num: 8, formal_charge: -1, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [acylC.pos_2d[0] + 44, acylC.pos_2d[1] + 24], pos_3d: null },
            { id: mPosId, atomic_num: metalZ, formal_charge: 1, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [acylC.pos_2d[0] + 92, acylC.pos_2d[1] + 24], pos_3d: null }
          );
          const saltBonds = remBonds.filter((b) => acylSet.has(b.from) && acylSet.has(b.to)).map((b) => ({ ...b }));
          saltBonds.push({ id: saltBonds.length + 100, from: acylCId, to: oNegId, order: 1, stereo: 'None', is_aromatic: false });
          const saltGraph = analyzeGraphLocal({ ...g, id: 'gr-sapon-salt', atoms: saltAtoms, bonds: saltBonds, sdf_3d: null }, false).graph;

          // 构造醇：给 alkoxyO 补 1 个隐式 H
          const alcAtoms = g.atoms.filter((a) => alkSet.has(a.id)).map((a) => ({
            ...a,
            implicit_h: a.id === alkoxyOId ? (a.implicit_h ?? 0) + 1 : a.implicit_h,
            pos_3d: null,
          }));
          const alcBonds = remBonds.filter((b) => alkSet.has(b.from) && alkSet.has(b.to)).map((b) => ({ ...b }));
          const alcGraph = analyzeGraphLocal({ ...g, id: 'gr-sapon-alc', atoms: alcAtoms, bonds: alcBonds, sdf_3d: null }, false).graph;

          return buildBalancedResult({
            reactantNodes: [esterNode, alk],
            products: [
              { title: `羧酸盐 (${computeSummary(saltGraph).formula})`, graph: saltGraph },
              { title: `醇 (${computeSummary(alcGraph).formula})`, graph: alcGraph },
            ],
            title: `酯碱催化皂化水解（${esterNode.title} + ${alk.title} → 羧酸盐 + 醇）`,
            summary: 'HO⁻ 亲核进攻酯羰基经四面体中间体脱去烷氧负离子，随后不可逆酸碱中和生成羧酸盐与醇。',
            stepLabel: '酯皂化水解',
            reagentsText: `${alk.title} / Δ`,
            reactionClass: 'acyl_substitution',
            deltaGKjMol: -45,
            cond,
          });
        }
      }
    }
  }

  if (selectedNodes.length !== 2) return null;

  // === 4. 碱性金属氧化物 + H2O -> 金属氢氧化物 ===
  const basicOxides: Record<string, { z: number; val: number; name: string }> = {
    Na2O: { z: 11, val: 1, name: '氢氧化钠 (NaOH)' },
    K2O: { z: 19, val: 1, name: '氢氧化钾 (KOH)' },
    Li2O: { z: 3, val: 1, name: '氢氧化锂 (LiOH)' },
    CaO: { z: 20, val: 2, name: '氢氧化钙 (Ca(OH)₂)' },
    BaO: { z: 56, val: 2, name: '氢氧化钡 (Ba(OH)₂)' },
  };
  if (h2o) {
    for (const [oxF, info] of Object.entries(basicOxides)) {
      const oxNode = get(oxF);
      if (oxNode) {
        return buildBalancedResult({
          reactantNodes: [oxNode, h2o],
          products: [{ title: info.name, graph: gMetalHydroxide(info.z, info.val) }],
          title: `碱性氧化物水合（${oxNode.title} + H₂O → ${info.name}）`,
          summary: `强碱性氧化物与水发生强烈放热水合反应，定量生成对应金属氢氧化物。`,
          stepLabel: '氧化物水合',
          reagentsText: '放热水合',
          reactionClass: 'acid_base',
          deltaGKjMol: -110,
          cond,
        });
      }
    }
  }

  // === 5. 金属过氧化物 + H2O 或 CO2 ===
  const peroxides: Record<string, { z: number; val: number; sym: string }> = {
    Na2O2: { z: 11, val: 1, sym: 'Na' },
    K2O2: { z: 19, val: 1, sym: 'K' },
    BaO2: { z: 56, val: 2, sym: 'Ba' },
  };
  for (const [pxF, info] of Object.entries(peroxides)) {
    const pxNode = get(pxF);
    if (!pxNode) continue;
    if (h2o) {
      return buildBalancedResult({
        reactantNodes: [pxNode, h2o],
        products: [
          { title: `${info.sym === 'Na' ? '氢氧化钠' : info.sym === 'K' ? '氢氧化钾' : '氢氧化钡'}`, graph: gMetalHydroxide(info.z, info.val) },
          { title: '氧气 (O₂↑)', graph: gO2(), spinLabel: '气体 ↑' },
        ],
        title: `金属过氧化物与水反应（${pxF} + H₂O → 氢氧化物 + O₂↑）`,
        summary: '过氧根 O₂²⁻ 水解并发生歧化放氧，生成强碱溶液与 O₂ 气体。',
        stepLabel: '过氧化物水解歧化',
        reagentsText: '歧化放氧',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -180,
        cond,
      });
    }
    if (co2) {
      return buildBalancedResult({
        reactantNodes: [pxNode, co2],
        products: [
          { title: `${info.sym === 'Na' ? '碳酸钠' : info.sym === 'K' ? '碳酸钾' : '碳酸钡'}`, graph: gMetalCarbonate(info.z, info.val) },
          { title: '氧气 (O₂↑)', graph: gO2(), spinLabel: '气体 ↑' },
        ],
        title: `金属过氧化物吸收 CO₂ 供氧（2 ${pxF} + 2 CO₂ → 碳酸盐 + O₂↑）`,
        summary: '过氧化物与 CO₂ 发生氧化还原反应生成碳酸盐并释放 O₂（呼吸面具供氧原理）。',
        stepLabel: '供氧反应',
        reagentsText: '自发放氧',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -220,
        cond,
      });
    }
  }

  // === 6. 酸性非金属氧化物 + H2O ===
  if (h2o && so2) {
    return buildBalancedResult({
      reactantNodes: [so2, h2o],
      products: [{ title: '亚硫酸 (H₂SO₃)', graph: gH2SO3() }],
      title: '二氧化硫水合（SO₂ + H₂O ⇌ H₂SO₃）',
      summary: '酸性氧化物 SO₂ 溶于水部分水合生成弱酸亚硫酸（H₂SO₃）。',
      stepLabel: '酸性氧化物水合',
      reagentsText: '水相可逆水合',
      reactionClass: 'acid_base',
      deltaGKjMol: -12,
      cond,
    });
  }
  if (h2o && so3) {
    return buildBalancedResult({
      reactantNodes: [so3, h2o],
      products: [{ title: '硫酸 (H₂SO₄)', graph: gH2SO4() }],
      title: '三氧化硫水合制硫酸（SO₃ + H₂O → H₂SO₄）',
      summary: 'SO₃ 与水剧烈放热化合生成硫酸。',
      stepLabel: '强放热水合',
      reagentsText: '剧烈放热',
      reactionClass: 'acid_base',
      deltaGKjMol: -130,
      cond,
    });
  }
  const pOx = get('O10P4', 'O5P2');
  if (h2o && pOx) {
    return buildBalancedResult({
      reactantNodes: [pOx, h2o],
      products: [{ title: '磷酸 (H₃PO₄)', graph: gH3PO4() }],
      title: '五氧化二磷水合制磷酸（P₄O₁₀ + 6 H₂O → 4 H₃PO₄）',
      summary: 'P₄O₁₀ 强烈吸水发生 P–O–P 键水解，生成正磷酸（H₃PO₄）。',
      stepLabel: '强烈吸水水解',
      reagentsText: '水解生成磷酸',
      reactionClass: 'acid_base',
      deltaGKjMol: -290,
      cond,
    });
  }

  // === 7. 酸性氧化物 (CO2) + 强碱 -> 碳酸盐 + H2O ===
  if (co2 && baseNode) {
    const bf = computeSummary(baseNode.graph).formula;
    const bMap: Record<string, { z: number; val: number; name: string }> = {
      HNaO: { z: 11, val: 1, name: '碳酸钠 (Na₂CO₃)' },
      HKO: { z: 19, val: 1, name: '碳酸钾 (K₂CO₃)' },
      CaH2O2: { z: 20, val: 2, name: '碳酸钙 (CaCO₃↓)' },
      BaH2O2: { z: 56, val: 2, name: '碳酸钡 (BaCO₃↓)' },
    };
    const bi = bMap[bf];
    if (bi) {
      return buildBalancedResult({
        reactantNodes: [co2, baseNode],
        products: [
          { title: bi.name, graph: gMetalCarbonate(bi.z, bi.val) },
          { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
        ],
        title: `酸性氧化物被强碱吸收（CO₂ + ${baseNode.title} → ${bi.name} + H₂O）`,
        summary: 'CO₂ 与强碱发生中和反应生成对应碳酸盐与水（钙/钡盐生成白色沉淀）。',
        stepLabel: '碱吸收 CO₂',
        reagentsText: '酸碱中和',
        reactionClass: 'acid_base',
        deltaGKjMol: -85,
        cond,
      });
    }
  }

  // === 8. 金属氧化物 + 强酸 -> 金属盐 + H2O ===
  const metalOxAcidMap: Record<string, { z: number; val: number; sym: string }> = {
    Al2O3: { z: 13, val: 3, sym: 'Al' },
    Fe2O3: { z: 26, val: 3, sym: 'Fe' },
    CuO: { z: 29, val: 2, sym: 'Cu' },
    MgO: { z: 12, val: 2, sym: 'Mg' },
    CaO: { z: 20, val: 2, sym: 'Ca' },
    OZn: { z: 30, val: 2, sym: 'Zn' },
    Na2O: { z: 11, val: 1, sym: 'Na' },
  };
  for (const [moxF, mi] of Object.entries(metalOxAcidMap)) {
    const moxNode = get(moxF);
    if (!moxNode) continue;
    if (hcl) {
      return buildBalancedResult({
        reactantNodes: [moxNode, hcl],
        products: [
          { title: `${mi.sym} 氯化物`, graph: gMetalHalide(mi.z, mi.val, 17) },
          { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
        ],
        title: `金属氧化物酸溶（${moxNode.title} + HCl → 金属氯化物 + H₂O）`,
        summary: '金属氧化物中 O²⁻ 结合质子生成 H₂O，金属阳离子与 Cl⁻ 形成可溶性氯化物。',
        stepLabel: '氧化物酸溶',
        reagentsText: '酸碱中和',
        reactionClass: 'acid_base',
        deltaGKjMol: -70,
        cond,
      });
    }
    if (h2so4 && mi.val <= 2) {
      return buildBalancedResult({
        reactantNodes: [moxNode, h2so4],
        products: [
          { title: `${mi.sym} 硫酸盐`, graph: gMetalSulfate(mi.z, mi.val) },
          { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
        ],
        title: `金属氧化物酸溶（${moxNode.title} + H₂SO₄ → 金属硫酸盐 + H₂O）`,
        summary: '金属氧化物与稀硫酸中和生成对应金属硫酸盐与水。',
        stepLabel: '氧化物酸溶',
        reagentsText: '酸碱中和',
        reactionClass: 'acid_base',
        deltaGKjMol: -75,
        cond,
      });
    }
  }

  // === 9. 共价/离子态金属氯化物 + 强碱 -> 难溶氢氧化物沉淀 ===
  if (naoh || koh) {
    const alk = (naoh ?? koh)!;
    const alkZ = naoh ? 11 : 19;
    const mHalMap: Record<string, { z: number; val: number; name: string }> = {
      AlCl3: { z: 13, val: 3, name: '氢氧化铝沉淀 (Al(OH)₃↓)' },
      Cl3Fe: { z: 26, val: 3, name: '氢氧化铁红褐色沉淀 (Fe(OH)₃↓)' },
      Cl2Cu: { z: 29, val: 2, name: '氢氧化铜蓝色沉淀 (Cu(OH)₂↓)' },
      Cl2Fe: { z: 26, val: 2, name: '氢氧化亚铁白色沉淀 (Fe(OH)₂↓)' },
      Cl2Mg: { z: 12, val: 2, name: '氢氧化镁白色沉淀 (Mg(OH)₂↓)' },
    };
    for (const [hfKey, mi] of Object.entries(mHalMap)) {
      const mhNode = get(hfKey);
      if (mhNode) {
        return buildBalancedResult({
          reactantNodes: [mhNode, alk],
          products: [
            { title: mi.name, graph: gMetalHydroxide(mi.z, mi.val), spinLabel: '沉淀 ↓' },
            { title: alkZ === 11 ? '氯化钠 (NaCl)' : '氯化钾 (KCl)', graph: gMetalHalide(alkZ, 1, 17), spinLabel: '副产物' },
          ],
          title: `金属盐与强碱复分解沉淀（${mhNode.title} + ${alk.title} → ${mi.name}）`,
          summary: `水溶液中金属阳离子与 OH⁻ 结合生成难溶氢氧化物沉淀（Ksp 极小）。`,
          stepLabel: '氢氧化物沉淀',
          reagentsText: '水相复分解',
          reactionClass: 'ionic_precipitation',
          deltaGKjMol: -90,
          cond,
        });
      }
    }
  }

  // === 10. 活泼金属 + 卤素单质化合 / FeCl2 + Cl2 -> FeCl3 ===
  if (cl2) {
    const naNode = get('Na');
    const kNode = get('K');
    const fecl2 = get('Cl2Fe');
    if (naNode || kNode) {
      const mn = (naNode ?? kNode)!;
      const mz = naNode ? 11 : 19;
      return buildBalancedResult({
        reactantNodes: [mn, cl2],
        products: [{ title: mz === 11 ? '氯化钠 (NaCl)' : '氯化钾 (KCl)', graph: gMetalHalide(mz, 1, 17) }],
        title: `碱金属与氯气剧烈化合（2 ${mn.title} + Cl₂ → 2 ${mz === 11 ? 'NaCl' : 'KCl'}）`,
        summary: '强还原性碱金属与强氧化性 Cl₂ 剧烈放热化合生成离子型氯化物（ΔE° ≈ +4.07 V）。',
        stepLabel: '金属卤化',
        reagentsText: '剧烈氧化还原',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -768,
        cond,
      });
    }
    if (fecl2) {
      return buildBalancedResult({
        reactantNodes: [fecl2, cl2],
        products: [{ title: '氯化铁 (FeCl₃)', graph: gMetalHalide(26, 3, 17) }],
        title: '氯气氧化氯化亚铁（2 FeCl₂ + Cl₂ → 2 FeCl₃）',
        summary: 'Cl₂（E° = +1.36 V）将 Fe²⁺（E° = +0.77 V）定量氧化为 Fe³⁺，溶液由浅绿转为棕黄。',
        stepLabel: 'Fe(II)→Fe(III) 氧化',
        reagentsText: 'ΔE° = +0.59 V',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -114,
        cond,
      });
    }
  }

  // === 11. 铜 + 浓硝酸 -> Cu(NO3)2 + 2 NO2↑ + 2 H2O ===
  const cuNode = get('Cu');
  if (cuNode && hno3) {
    return buildBalancedResult({
      reactantNodes: [cuNode, hno3],
      products: [
        { title: '硝酸铜 (Cu(NO₃)₂)', graph: gMetalNitrate(29, 2) },
        { title: '二氧化氮 (NO₂↑)', graph: gNO2(), spinLabel: '红棕色气体 ↑' },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '铜与浓硝酸氧化还原（Cu + 4 HNO₃(浓) → Cu(NO₃)₂ + 2 NO₂↑ + 2 H₂O）',
      summary: '浓硝酸作为强氧化剂将 Cu 氧化为蓝色 Cu²⁺，自身还原为红棕色 NO₂ 气体（ΔE° ≈ +0.62 V）。',
      stepLabel: '浓硝酸氧化',
      reagentsText: '氧化还原 · 红棕色 NO₂↑',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -120,
      cond,
    });
  }

  // === 12. 卤素歧化、非金属氧化还原 (Cl2+NaOH, Cl2+H2O, H2S+Cl2, SO2+H2S, NO+O2, NO2+H2O) ===
  if (cl2 && (naoh || koh)) {
    const alk = (naoh ?? koh)!;
    const mz = naoh ? 11 : 19;
    return buildBalancedResult({
      reactantNodes: [cl2, alk],
      products: [
        { title: mz === 11 ? '氯化钠 (NaCl)' : '氯化钾 (KCl)', graph: gMetalHalide(mz, 1, 17) },
        { title: mz === 11 ? '次氯酸钠 (NaClO)' : '次氯酸钾 (KClO)', graph: gMetalHypohalite(mz, 17) },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `氯气碱液歧化（Cl₂ + 2 ${alk.title} → 氯化物 + 次氯酸盐 + H₂O）`,
      summary: '常温下 Cl₂ 在强碱水溶液中歧化为 Cl⁻（−1 价）与 ClO⁻（+1 价，漂白液主成分）。',
      stepLabel: '卤素碱液歧化',
      reagentsText: '歧化反应',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -96,
      cond,
    });
  }
  if (cl2 && h2o) {
    return buildBalancedResult({
      reactantNodes: [cl2, h2o],
      products: [
        { title: '氯化氢 / 盐酸 (HCl)', graph: gHX(17) },
        { title: '次氯酸 (HClO)', graph: gHXO(17) },
      ],
      title: '氯气与水歧化（Cl₂ + H₂O ⇌ HCl + HClO）',
      summary: '氯气溶于水发生可逆歧化，生成强酸 HCl 与弱酸强氧化剂 HClO（氯水）。',
      stepLabel: '氯水歧化',
      reagentsText: '可逆歧化',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -10,
      cond,
    });
  }
  if (h2s && (cl2 || br2 || i2)) {
    const hal = (cl2 ?? br2 ?? i2)!;
    const hz = cl2 ? 17 : br2 ? 35 : 53;
    return buildBalancedResult({
      reactantNodes: [h2s, hal],
      products: [
        { title: hz === 17 ? '氯化氢 (HCl)' : hz === 35 ? '溴化氢 (HBr)' : '碘化氢 (HI)', graph: gHX(hz) },
        { title: '单质硫 (S↓)', graph: gSulfur(), spinLabel: '淡黄色沉淀 ↓' },
      ],
      title: `卤素氧化硫化氢（H₂S + ${hal.title} → 2 HX + S↓）`,
      summary: '卤素单质将 H₂S 中 S(−2) 氧化为单质硫淡黄色沉淀，自身还原为卤化氢。',
      stepLabel: '非金属置换氧化',
      reagentsText: '氧化还原',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -160,
      cond,
    });
  }
  if (so2 && h2s) {
    return buildBalancedResult({
      reactantNodes: [so2, h2s],
      products: [
        { title: '单质硫 (S↓)', graph: gSulfur(), spinLabel: '淡黄色固体 ↓' },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '二氧化硫与硫化氢归中反应（SO₂ + 2 H₂S → 3 S↓ + 2 H₂O）',
      summary: 'S(+4) 与 S(−2) 发生经典归中氧化还原，析出淡黄色单质硫与水（Claus 脱硫原理）。',
      stepLabel: '硫归中反应',
      reagentsText: 'Claus 归中',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -90,
      cond,
    });
  }
  const noNode = get('NO');
  const o2Node = get('O2');
  const no2Node = get('NO2');
  if (noNode && o2Node) {
    return buildBalancedResult({
      reactantNodes: [noNode, o2Node],
      products: [{ title: '二氧化氮 (NO₂)', graph: gNO2(), spinLabel: '红棕色气体' }],
      title: '一氧化氮空气氧化（2 NO + O₂ → 2 NO₂）',
      summary: '无色 NO 遇 O₂ 无需加热即自发迅速氧化为红棕色 NO₂ 气体。',
      stepLabel: 'NO 自发氧化',
      reagentsText: '常温自发',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -70,
      cond,
    });
  }
  if (no2Node && h2o) {
    return buildBalancedResult({
      reactantNodes: [no2Node, h2o],
      products: [
        { title: '硝酸 (HNO₃)', graph: gHNO3() },
        { title: '一氧化氮 (NO↑)', graph: gNO(), spinLabel: '气体 ↑' },
      ],
      title: '二氧化氮与水歧化（3 NO₂ + H₂O → 2 HNO₃ + NO↑）',
      summary: 'N(+4) 发生歧化生成 N(+5) 硝酸与 N(+2) 一氧化氮（工业吸收制硝酸步骤）。',
      stepLabel: 'NO₂ 水相歧化',
      reagentsText: '歧化制硝酸',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -40,
      cond,
    });
  }

  // === 13. 铵盐 + 强碱 -> NH3↑ + H2O + 盐 ===
  const nh4cl = get('ClH4N');
  if (nh4cl && (naoh || koh)) {
    const alk = (naoh ?? koh)!;
    const mz = naoh ? 11 : 19;
    return buildBalancedResult({
      reactantNodes: [nh4cl, alk],
      products: [
        { title: '氨气 (NH₃↑)', graph: gNH3(), spinLabel: '气体 ↑' },
        { title: mz === 11 ? '氯化钠 (NaCl)' : '氯化钾 (KCl)', graph: gMetalHalide(mz, 1, 17) },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `铵盐与强碱制氨（NH₄Cl + ${alk.title} → NH₃↑ + H₂O + 氯化物）`,
      summary: 'OH⁻ 夺取 NH₄⁺ 质子生成弱碱一水合氨，加热下逸出刺激性 NH₃ 气体。',
      stepLabel: '铵盐脱质子制氨',
      reagentsText: cond.tempK >= 330 ? '加热逸出 NH₃↑' : '酸碱质子转移',
      reactionClass: 'acid_base',
      deltaGKjMol: -28,
      cond,
    });
  }

  // === 14. 硅酸盐 + 强酸 / SiO2 + HF ===
  const sio2 = get('O2Si');
  if (sio2 && hf) {
    return buildBalancedResult({
      reactantNodes: [sio2, hf],
      products: [
        { title: '四氟化硅 (SiF₄↑)', graph: gSiF4(), spinLabel: '气体 ↑' },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '氢氟酸刻蚀二氧化硅（SiO₂ + 4 HF → SiF₄↑ + 2 H₂O）',
      summary: '高键能 Si–F 键驱动 HF 选择性溶解玻璃/石英，生成挥发性 SiF₄ 与水。',
      stepLabel: 'HF 刻蚀 SiO₂',
      reagentsText: 'Si–F 键热力学驱动',
      reactionClass: 'acid_base',
      deltaGKjMol: -105,
      cond,
    });
  }
  const na2sio3 = get('Na2O3Si');
  if (na2sio3 && hcl) {
    return buildBalancedResult({
      reactantNodes: [na2sio3, hcl],
      products: [
        { title: '硅酸凝胶 (H₂SiO₃↓)', graph: gH2SiO3(), spinLabel: '白色胶状沉淀 ↓' },
        { title: '氯化钠 (NaCl)', graph: gMetalHalide(11, 1, 17), spinLabel: '副产物' },
      ],
      title: '强酸制弱酸：硅酸钠与盐酸（Na₂SiO₃ + 2 HCl → H₂SiO₃↓ + 2 NaCl）',
      summary: '强酸 HCl 将弱酸硅酸从硅酸钠溶液中置换出来，形成白色胶状 H₂SiO₃ 沉淀。',
      stepLabel: '强酸制硅酸',
      reagentsText: '水相复分解',
      reactionClass: 'ionic_precipitation',
      deltaGKjMol: -60,
      cond,
    });
  }

  // === 15. 碳酸盐 / 亚硫酸盐 / 硫代硫酸盐 + 强酸完全酸化放气 ===
  const caco3 = get('CCaO3');
  if (caco3 && hcl) {
    return buildBalancedResult({
      reactantNodes: [caco3, hcl],
      products: [
        { title: '氯化钙 (CaCl₂)', graph: gMetalHalide(20, 2, 17) },
        { title: '二氧化碳 (CO₂↑)', graph: gCO2(), spinLabel: '气体 ↑' },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '碳酸钙与盐酸完全酸化放气（CaCO₃ + 2 HCl → CaCl₂ + CO₂↑ + H₂O）',
      summary: '足量盐酸将碳酸钙完全质子化，碳酸迅速分解放出 CO₂ 气体。',
      stepLabel: '酸化放出 CO₂↑',
      reagentsText: '强酸制弱酸',
      reactionClass: 'acid_base',
      deltaGKjMol: -42,
      cond,
    });
  }
  const na2so3 = get('Na2O3S');
  if (na2so3 && h2so4) {
    return buildBalancedResult({
      reactantNodes: [na2so3, h2so4],
      products: [
        { title: '硫酸钠 (Na₂SO₄)', graph: gMetalSulfate(11, 1) },
        { title: '二氧化硫 (SO₂↑)', graph: gSO2(), spinLabel: '气体 ↑' },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '亚硫酸钠与硫酸制 SO₂（Na₂SO₃ + H₂SO₄ → Na₂SO₄ + SO₂↑ + H₂O）',
      summary: '强酸制弱酸生成不稳定的亚硫酸，随即分解放出 SO₂ 气体。',
      stepLabel: '酸化放出 SO₂↑',
      reagentsText: '强酸制弱酸',
      reactionClass: 'acid_base',
      deltaGKjMol: -38,
      cond,
    });
  }
  const na2s2o3 = get('Na2O3S2');
  if (na2s2o3 && (h2so4 || hcl)) {
    const acid = (h2so4 ?? hcl)!;
    const saltProd = h2so4
      ? { title: '硫酸钠 (Na₂SO₄)', graph: gMetalSulfate(11, 1) }
      : { title: '氯化钠 (NaCl)', graph: gMetalHalide(11, 1, 17) };
    return buildBalancedResult({
      reactantNodes: [na2s2o3, acid],
      products: [
        saltProd,
        { title: '单质硫 (S↓)', graph: gSulfur(), spinLabel: '淡黄色浑浊 ↓' },
        { title: '二氧化硫 (SO₂↑)', graph: gSO2(), spinLabel: '气体 ↑' },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      explicitCoeffs: h2so4
        ? { reactantCoeffs: [1, 1], productCoeffs: [1, 1, 1, 1] }
        : { reactantCoeffs: [1, 2], productCoeffs: [2, 1, 1, 1] },
      title: `硫代硫酸钠酸化歧化（Na₂S₂O₃ + ${acid.title} → 盐 + S↓ + SO₂↑ + H₂O）`,
      summary: '酸性介质下硫代硫酸根（S₂O₃²⁻）迅速歧化析出淡黄色单质硫浑浊并放出刺激性 SO₂ 气体。',
      stepLabel: '酸性歧化',
      reagentsText: 'S₂O₃²⁻ + 2 H⁺ → S↓ + SO₂↑ + H₂O',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -48,
      cond,
    });
  }

  return null;
}
