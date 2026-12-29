/**
 * 通用无机反应通则（氧化物水合/酸碱中和、过氧化物、卤素/氮/硫非金属氧化还原与歧化、
 * 弱酸/铵盐/碳酸盐/硫代硫酸盐复分解、单物质热分解）与有机通用图重写（催化加氢、酯皂化）。
 * 所有产物均经化学计量配平并构造完整 ChemGraph，严格通过全局元素与电荷守恒门控。
 */

import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import { balanceReactionEquation } from './dagAndExport';
import { isAnhydrousNeat, isAqueousMedium, resolveMediumState } from './mediumState';
import { evaluateNernstAcidRedox } from './inorganicRedoxEngine';
import { estimateKineticBarrierBep } from './propertyReactivityEngine';
import { estimateReactionDeltaGLocal } from './thermoLite';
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
const gN2 = () => mkGraph('gr-n2', [{ id: 1, z: 7, x: -20, y: 0, lp: 1 }, { id: 2, z: 7, x: 20, y: 0, lp: 1 }], [{ from: 1, to: 2, order: 3 }]);
const gX2 = (halZ: number) => mkGraph(`gr-x2-${halZ}`, [{ id: 1, z: halZ, x: -18, y: 0, lp: 3 }, { id: 2, z: halZ, x: 18, y: 0, lp: 3 }], [{ from: 1, to: 2, order: 1 }]);
const gSO2 = () => mkGraph('gr-so2', [{ id: 1, z: 16, x: 0, y: 0, lp: 1 }, { id: 2, z: 8, x: -38, y: 22, lp: 2 }, { id: 3, z: 8, x: 38, y: 22, lp: 2 }], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 2 }]);
const gNH3 = () => mkGraph('gr-nh3', [{ id: 1, z: 7, x: 0, y: 0, ih: 3, lp: 1 }], []);
const gNO = () => mkGraph('gr-no', [{ id: 1, z: 7, x: -22, y: 0, lp: 1, rad: 1 }, { id: 2, z: 8, x: 22, y: 0, lp: 2 }], [{ from: 1, to: 2, order: 2 }]);
const gNO2 = () => mkGraph('gr-no2', [{ id: 1, z: 7, x: 0, y: 0, fc: 1, rad: 1 }, { id: 2, z: 8, x: -38, y: 20, lp: 2 }, { id: 3, z: 8, x: 38, y: 20, fc: -1, lp: 3 }], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }]);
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

function gTrivalentMetalSulfate(metalZ: number): ChemGraph {
  // M2(SO4)3: 2 M3+ + 3 SO4^2- (电中性离子簇，100% 原子与电荷守恒)
  const atoms: AtomInit[] = [
    { id: 1, z: metalZ, x: -120, y: 0, fc: 3 },
    { id: 2, z: metalZ, x: 120, y: 0, fc: 3 },
  ];
  const bonds: BondInit[] = [];
  let nextId = 3;
  const xs = [-80, 0, 80];
  for (let k = 0; k < 3; k++) {
    const cx = xs[k];
    const cy = k === 1 ? -72 : 72;
    const sId = nextId++;
    const o1 = nextId++;
    const o2 = nextId++;
    const o3 = nextId++;
    const o4 = nextId++;
    atoms.push(
      { id: sId, z: 16, x: cx, y: cy },
      { id: o1, z: 8, x: cx - 26, y: cy - 26, lp: 2 },
      { id: o2, z: 8, x: cx + 26, y: cy - 26, lp: 2 },
      { id: o3, z: 8, x: cx - 26, y: cy + 26, fc: -1, lp: 3 },
      { id: o4, z: 8, x: cx + 26, y: cy + 26, fc: -1, lp: 3 }
    );
    bonds.push(
      { from: sId, to: o1, order: 2 },
      { from: sId, to: o2, order: 2 },
      { from: sId, to: o3, order: 1 },
      { from: sId, to: o4, order: 1 }
    );
  }
  return mkGraph(`gr-m2so43-${metalZ}`, atoms, bonds);
}

function gTrivalentMetalHydroxide(metalZ: number): ChemGraph {
  return mkGraph(
    `gr-moh3-${metalZ}`,
    [
      { id: 1, z: metalZ, x: 0, y: 0 },
      { id: 2, z: 8, x: 0, y: -44, ih: 1, lp: 2 },
      { id: 3, z: 8, x: -38, y: 24, ih: 1, lp: 2 },
      { id: 4, z: 8, x: 38, y: 24, ih: 1, lp: 2 },
    ],
    [
      { from: 1, to: 2, order: 1 },
      { from: 1, to: 3, order: 1 },
      { from: 1, to: 4, order: 1 },
    ]
  );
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
  deltaGDaggerKjMol?: number;
  halfLifeLabel?: string;
  halfLifeSeconds?: number | null;
  kineticsSummary?: string;
  barrierSource?: 'GFN2-xTB --path' | 'Barrier-GNN' | 'BEP-Eyring' | null;
  confidenceTier?: 'high' | 'competing' | 'out_of_domain';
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
    deltaGDaggerKjMol: opts.deltaGDaggerKjMol,
    halfLifeLabel: opts.halfLifeLabel,
    halfLifeSeconds: opts.halfLifeSeconds,
    kineticsSummary: opts.kineticsSummary,
    barrierSource: opts.barrierSource,
    confidenceTier: opts.confidenceTier ?? 'high',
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
  // 1. 碳酸氢盐热分解：2 MHCO3 -> M2CO3 + CO2 + H2O；NH4HCO3 -> NH3 + CO2 + H2O
  if (f === 'CH5NO3' && cond.tempK >= 333) {
    return buildBalancedResult({
      reactantNodes: [node],
      products: [
        { title: '氨气 (NH₃)', graph: mkGraph('gr-nh3-td', [{ id: 1, z: 7, x: 0, y: 0, ih: 3, lp: 1 }], []) },
        { title: '二氧化碳', graph: gCO2() },
        { title: '水 (H₂O)', graph: gH2O() },
      ],
      title: '碳酸氢铵受热分解（NH₄HCO₃ —[Δ]→ NH₃↑ + CO₂↑ + H₂O）',
      summary: `在 ${cond.tempK} K 加热条件下，碳酸氢铵彻底分解为氨气、二氧化碳与水蒸气。`,
      stepLabel: '热分解',
      reagentsText: `${cond.tempK} K 加热`,
      reactionClass: 'thermal_decomposition',
      deltaGKjMol: -18,
      cond,
    });
  }
  if ((f === 'CHNaO3' || f === 'CHKO3') && cond.tempK >= 380) {
    const mz = f === 'CHNaO3' ? 11 : 19;
    const mSym = mz === 11 ? 'Na' : 'K';
    return buildBalancedResult({
      reactantNodes: [node],
      products: [
        { title: `${mz === 11 ? '碳酸钠' : '碳酸钾'} (${mSym}₂CO₃)`, graph: gMetalCarbonate(mz, 1) },
        { title: '二氧化碳', graph: gCO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `碳酸氢盐热分解（2 ${mSym}HCO₃ —[Δ]→ ${mSym}₂CO₃ + CO₂ + H₂O）`,
      summary: `在 ${cond.tempK} K 加热条件下，碳酸氢盐发生热分解生成碳酸正盐、二氧化碳气体与水。`,
      stepLabel: '热分解',
      reagentsText: `${cond.tempK} K 加热`,
      reactionClass: 'thermal_decomposition',
      deltaGKjMol: -15,
      cond,
    });
  }
  // 2. 难溶碳酸盐高温煅烧分解：MCO3 -> MO + CO2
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
        { title: '二氧化碳', graph: gCO2() },
      ],
      title: `${carb.name}高温热分解（${f} —[${cond.tempK} K]→ ${carb.oxName} + CO₂）`,
      summary: `在 ${cond.tempK} K 高温下，${carb.name}脱羧分解为金属氧化物与 CO₂ 气体。`,
      stepLabel: '热分解',
      reagentsText: `${cond.tempK} K`,
      reactionClass: 'thermal_decomposition',
      deltaGKjMol: -10,
      cond,
    });
  }
  // 3. 丙二酸加热脱羧：HOOC-CH2-COOH —[>=410 K]→ CH3COOH + CO2
  if (f === 'C3H4O4' && cond.tempK >= 410) {
    const acGraph = mkGraph(
      'gr-acoh-td',
      [
        { id: 1, z: 6, x: 0, y: 0, ih: 3 },
        { id: 2, z: 6, x: 46, y: 0, ih: 0 },
        { id: 3, z: 8, x: 69, y: -40, ih: 0, lp: 2 },
        { id: 4, z: 8, x: 69, y: 40, ih: 1, lp: 2 },
      ],
      [
        { from: 1, to: 2, order: 1 },
        { from: 2, to: 3, order: 2 },
        { from: 2, to: 4, order: 1 },
      ]
    );
    return buildBalancedResult({
      reactantNodes: [node],
      products: [
        { title: '乙酸', graph: acGraph },
        { title: '二氧化碳', graph: gCO2() },
      ],
      title: '丙二酸加热脱羧（HOOC–CH₂–COOH —[Δ]→ CH₃COOH + CO₂）',
      summary: `在 ${cond.tempK} K 加热条件下，丙二酸经六元环过渡态脱去 CO₂ 生成乙酸。`,
      stepLabel: '热脱羧',
      reagentsText: `${cond.tempK} K 加热`,
      reactionClass: 'thermal_decomposition',
      deltaGKjMol: -35,
      cond,
    });
  }
  // 4. 氯酸钾高温热分解：2 KClO3 —[>=640 K]→ 2 KCl + 3 O2
  if ((f === 'ClKO3' || f === 'KClO3') && cond.tempK >= 640) {
    const kclGraph = mkGraph(
      'gr-kcl-td',
      [
        { id: 1, z: 19, x: 0, y: 0, fc: 1 },
        { id: 2, z: 17, x: 52, y: 0, fc: -1, lp: 4 },
      ],
      []
    );
    const o2Graph = mkGraph(
      'gr-o2-td',
      [
        { id: 1, z: 8, x: 0, y: 0, lp: 2 },
        { id: 2, z: 8, x: 46, y: 0, lp: 2 },
      ],
      [{ from: 1, to: 2, order: 2 }]
    );
    return buildBalancedResult({
      reactantNodes: [node],
      products: [
        { title: '氯化钾 (KCl)', graph: kclGraph },
        { title: '氧气 (O₂)', graph: o2Graph },
      ],
      title: '氯酸钾高温热分解（2 KClO₃ —[Δ]→ 2 KCl + 3 O₂）',
      summary: `在 ${cond.tempK} K 高温条件下，氯酸钾热分解生成氯化钾并释放氧气（加入 MnO₂ 催化剂可降至 ~473 K）。`,
      stepLabel: '热分解',
      reagentsText: `${cond.tempK} K 加热`,
      reactionClass: 'thermal_decomposition',
      deltaGKjMol: -105,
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
  // 水溶液混合物卡片（如「双氧水 (30% 过氧化氢溶液)」smiles = OO.O）：剥离独立水分子组分，提取有效溶质分子式
  const extractAqueousSoluteFormula = (g: ChemGraph): string | null => {
    if (g.atoms.length < 2) return null;
    const adj = new Map<number, number[]>();
    for (const a of g.atoms) adj.set(a.id, []);
    for (const b of g.bonds) {
      adj.get(b.from)?.push(b.to);
      adj.get(b.to)?.push(b.from);
    }
    const visited = new Set<number>();
    const comps: ChemGraph['atoms'][] = [];
    for (const a of g.atoms) {
      if (visited.has(a.id)) continue;
      const stack = [a.id];
      const comp: ChemGraph['atoms'] = [];
      visited.add(a.id);
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const node = g.atoms.find((x) => x.id === cur);
        if (node) comp.push(node);
        for (const nxt of adj.get(cur) ?? []) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            stack.push(nxt);
          }
        }
      }
      comps.push(comp);
    }
    if (comps.length < 2) return null;
    const nonWater: ChemGraph['atoms'][] = [];
    let waterCount = 0;
    for (const comp of comps) {
      const idSet = new Set(comp.map((a) => a.id));
      const subGraph: ChemGraph = {
        ...g,
        atoms: comp,
        bonds: g.bonds.filter((b) => idSet.has(b.from) && idSet.has(b.to)),
      };
      const sf = computeSummary(subGraph).formula;
      if (sf === 'H2O') waterCount++;
      else nonWater.push(comp);
    }
    if (waterCount > 0 && nonWater.length === 1) {
      const idSet = new Set(nonWater[0].map((a) => a.id));
      return computeSummary({
        ...g,
        atoms: nonWater[0],
        bonds: g.bonds.filter((b) => idSet.has(b.from) && idSet.has(b.to)),
      }).formula;
    }
    return null;
  };

  const byFormula = new Map<string, CanvasNode>();
  for (const n of selectedNodes) {
    const f = computeSummary(n.graph).formula;
    if (!byFormula.has(f)) byFormula.set(f, n);
    const soluteF = extractAqueousSoluteFormula(n.graph);
    if (soluteF && !byFormula.has(soluteF)) byFormula.set(soluteF, n);
  }
  const get = (...fs: string[]) => fs.map((f) => byFormula.get(f)).find(Boolean) ?? null;

  const h2o = get('H2O');
  const co2 = get('CO2');
  const so2 = get('O2S');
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
  const baoh2 = get('BaH2O2');

  // === 1. 三组分：Al + NaOH/KOH + H2O；Cl2 + SO2 + H2O -> H2SO4 + 2 HCl；KMnO4 + H2O2 + H2SO4 ===
  if (get('Al') && (naoh || koh) && h2o && selectedNodes.length === 3) {
    const alk = (naoh ?? koh)!;
    const alkZ = naoh ? 11 : 19;
    const alkSym = naoh ? 'Na' : 'K';
    const gAlum = mkGraph(
      `gr-malo2-3c-${alkZ}`,
      [
        { id: 1, z: alkZ, x: -72, y: 0, fc: 1 },
        { id: 2, z: 13, x: 0, y: 0 },
        { id: 3, z: 8, x: 42, y: -24, lp: 2 },
        { id: 4, z: 8, x: 42, y: 24, fc: -1, lp: 3 },
      ],
      [
        { from: 2, to: 3, order: 2 },
        { from: 2, to: 4, order: 1 },
      ]
    );
    const gH2Local = mkGraph(
      'gr-h2-3c',
      [
        { id: 1, z: 1, x: -16, y: 0 },
        { id: 2, z: 1, x: 16, y: 0 },
      ],
      [{ from: 1, to: 2, order: 1 }]
    );
    return buildBalancedResult({
      reactantNodes: [get('Al')!, alk, h2o],
      products: [
        { title: `偏铝酸${alkSym === 'Na' ? '钠' : '钾'} (${alkSym}AlO₂)`, graph: gAlum },
        { title: '氢气 (H₂)', graph: gH2Local },
      ],
      explicitCoeffs: { reactantCoeffs: [2, 2, 2], productCoeffs: [2, 3] },
      title: `铝与强碱溶液反应（2 Al + 2 ${alkSym}OH + 2 H₂O → 2 ${alkSym}AlO₂ + 3 H₂↑）`,
      summary: '铝为两性金属，与强碱水溶液反应生成偏铝酸盐（四羟基合铝酸盐）并放出氢气。',
      stepLabel: '两性金属溶碱',
      reagentsText: '水相强碱',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -420,
      cond,
    });
  }
  // Fenton 反应：FeSO4 + H2O2（含酸 2 FeSO4 + H2O2 + H2SO4 -> Fe2(SO4)3 + 2 H2O；无外加酸水相 6 FeSO4 + 3 H2O2 -> 2 Fe2(SO4)3 + 2 Fe(OH)3↓）
  const feSO4Node = get('FeO4S') ?? get('FeSO4');
  const h2o2Fenton = get('H2O2');
  if (feSO4Node && h2o2Fenton && h2so4 && selectedNodes.length === 3) {
    return buildBalancedResult({
      reactantNodes: [feSO4Node, h2o2Fenton, h2so4],
      products: [
        { title: '硫酸铁 (Fe₂(SO₄)₃)', graph: gTrivalentMetalSulfate(26), notes: '水溶性三价铁盐' },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      explicitCoeffs: { reactantCoeffs: [2, 1, 1], productCoeffs: [1, 2] },
      title: 'Fenton 反应',
      summary: '酸性水溶液中 Fe²⁺ 与 H₂O₂ 发生经典 Fenton 自由基链式氧化（2 FeSO₄ + H₂O₂ + H₂SO₄ → Fe₂(SO₄)₃ + 2 H₂O，经高活性羟基自由基 ·OH，最优 pH 2.5–4.0；起始步 ΔG‡ ≈ 63 kJ/mol，k ≈ 50–76 M⁻¹s⁻¹）。若 H₂O₂ 过量，生成的 Fe³⁺ 将进一步催化过量 H₂O₂ 缓慢分解放出 O₂↑（ΔG‡ ≈ 85 kJ/mol），高浓度双氧水存在剧烈冒气与放热风险。',
      stepLabel: 'Fenton 反应',
      reagentsText: 'H₂O₂ / H₂SO₄ (pH 2.5–4.0)',
      reactionClass: 'fenton_redox',
      deltaGKjMol: -194.9,
      cond,
    });
  }
  if (feSO4Node && h2o2Fenton && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [feSO4Node, h2o2Fenton],
      products: [
        { title: '硫酸铁 (Fe₂(SO₄)₃)', graph: gTrivalentMetalSulfate(26), notes: '水相 Fe³⁺ 主盐' },
        { title: '氢氧化铁 (Fe(OH)₃)', graph: gTrivalentMetalHydroxide(26), notes: '无外加酸缺酸水解生成的红褐色无定形 Fe(OH)₃/FeOOH 沉淀' },
      ],
      explicitCoeffs: { reactantCoeffs: [6, 3], productCoeffs: [2, 2] },
      title: 'Fenton 反应',
      summary: '中性/未加酸水相中 FeSO₄ 与 H₂O₂ 发生 Fenton 氧化（6 FeSO₄ + 3 H₂O₂ → 2 Fe₂(SO₄)₃ + 2 Fe(OH)₃↓，经 ·OH 自由基，起始步 ΔG‡ ≈ 63 kJ/mol）：由于缺乏外加硫酸，Fe³⁺ 发生剧烈水解生成红褐色无定形 Fe(OH)₃/FeOOH 及碱式硫酸铁沉淀。若 H₂O₂ 过量（超过 0.5 equiv），Fe²⁺/Fe³⁺ 循环还将平行催化过量 H₂O₂ 分解放出 O₂↑（2 H₂O₂ → 2 H₂O + O₂↑，ΔG‡ ≈ 85 kJ/mol）；建议调至 pH 2.5–4.0 抑制铁水解，并防范高浓度 H₂O₂ 放热冒气。',
      stepLabel: 'Fenton 反应',
      reagentsText: 'H₂O₂ (aq) · Fenton 氧化',
      reactionClass: 'fenton_redox',
      deltaGKjMol: -194.9,
      cond,
    });
  }
  if (get('KMnO4') && get('H2O2') && h2so4 && selectedNodes.length === 3) {
    return buildBalancedResult({
      reactantNodes: [get('KMnO4')!, get('H2O2')!, h2so4],
      products: [
        { title: '硫酸钾 (K₂SO₄)', graph: gMetalSulfate(19, 1) },
        { title: '硫酸锰 (MnSO₄)', graph: gMetalSulfate(25, 2) },
        { title: '氧气', graph: gO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '酸性高锰酸钾氧化过氧化氢（2 KMnO₄ + 5 H₂O₂ + 3 H₂SO₄ → K₂SO₄ + 2 MnSO₄ + 5 O₂↑ + 8 H₂O）',
      summary: '酸性条件下 KMnO₄ 将 H₂O₂ 氧化放出 O₂，紫红色褪去生成无色 Mn²⁺。',
      stepLabel: '氧化还原',
      reagentsText: '酸性氧化还原',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -460,
      cond,
    });
  }
  if (cl2 && so2 && h2o && selectedNodes.length === 3) {
    return buildBalancedResult({
      reactantNodes: [cl2, so2, h2o],
      products: [
        { title: '硫酸 (H₂SO₄)', graph: gH2SO4() },
        { title: '氯化氢 / 盐酸 (HCl)', graph: gHX(17) },
      ],
      title: '氯气氧化二氧化硫水溶液（Cl₂ + SO₂ + 2 H₂O → H₂SO₄ + 2 HCl）',
      summary: '水溶液中 Cl₂ 将 S(+4) 氧化为 S(+6)（硫酸），自身还原为 Cl⁻（盐酸），ΔE° ≈ +1.19 V。',
      stepLabel: '氧化还原',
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
      // 识别苯环（既兼容 is_aromatic 标记，也兼容 Kekulé 交替单双键六元碳环）
      const findAromRingBonds = () => {
        const flagged = g.bonds.filter((b) => b.is_aromatic && amap.get(b.from)?.atomic_num === 6 && amap.get(b.to)?.atomic_num === 6);
        if (flagged.length >= 6) return flagged;
        const cBonds = g.bonds.filter((b) => amap.get(b.from)?.atomic_num === 6 && amap.get(b.to)?.atomic_num === 6);
        const dblC = cBonds.filter((b) => b.order === 2);
        if (cBonds.length >= 6 && dblC.length === 3 && g.atoms.filter((a) => a.atomic_num === 6).length >= 6) {
          // 简捷检查是否构成 6 元交替环
          const deg = new Map<number, number>();
          for (const b of cBonds) { deg.set(b.from, (deg.get(b.from) ?? 0) + 1); deg.set(b.to, (deg.get(b.to) ?? 0) + 1); }
          const ringC = new Set(Array.from(deg.entries()).filter(([, d]) => d >= 2).map(([id]) => id));
          const ringBonds = cBonds.filter((b) => ringC.has(b.from) && ringC.has(b.to));
          if (ringC.size >= 6 && ringBonds.filter((b) => b.order === 2).length === 3) return ringBonds;
        }
        return [] as typeof g.bonds;
      };
      const aromBonds = findAromRingBonds();
      const aromBondIds = new Set(aromBonds.map((b) => b.id));
      // 优先还原非芳环 C≡C / C=C，其次还原醛/酮 C=O，高温下还原芳环
      const targetTriple = g.bonds.find((b) => !aromBondIds.has(b.id) && !b.is_aromatic && b.order === 3 && amap.get(b.from)?.atomic_num === 6 && amap.get(b.to)?.atomic_num === 6);
      const targetBond =
        targetTriple ??
        g.bonds.find((b) => !aromBondIds.has(b.id) && !b.is_aromatic && b.order === 2 && amap.get(b.from)?.atomic_num === 6 && amap.get(b.to)?.atomic_num === 6) ??
        g.bonds.find((b) => !b.is_aromatic && b.order === 2 && ((amap.get(b.from)?.atomic_num === 6 && amap.get(b.to)?.atomic_num === 8) || (amap.get(b.from)?.atomic_num === 8 && amap.get(b.to)?.atomic_num === 6)));
      if (targetBond) {
        const dropOrder = targetBond.order === 3 ? 2 : 1;
        targetBond.order = 1;
        const a1 = amap.get(targetBond.from)!;
        const a2 = amap.get(targetBond.to)!;
        a1.implicit_h = (a1.implicit_h ?? 0) + dropOrder;
        a2.implicit_h = (a2.implicit_h ?? 0) + dropOrder;
        g.atoms.forEach((a) => { a.pos_3d = null; });
        g.sdf_3d = null;
        const prodGraph = analyzeGraphLocal(g, false).graph;
        const prodFormula = computeSummary(prodGraph).formula;
        return buildBalancedResult({
          reactantNodes: [subNode, h2Node],
          catalystNodes: [catMetal],
          products: [{ title: `催化加氢产物 (${prodFormula})`, graph: prodGraph }],
          title: `多相催化加氢（${subNode.title} + H₂ —[${catMetal.title}]→ ${prodFormula}）`,
          summary: `在 ${catMetal.title} 金属表面 H₂ 解离吸附，向不饱和键发生顺式催化加氢还原。`,
          stepLabel: `${catMetal.title} 催化加氢`,
          reagentsText: `H₂ / ${catMetal.title}`,
          reactionClass: 'catalytic_hydrogenation',
          deltaGKjMol: targetBond.order === 3 ? -240 : -120,
          cond,
        });
      }
      if (aromBonds.length >= 6 && (cond?.tempK ?? 298.15) >= 400) {
        for (const b of aromBonds) {
          b.is_aromatic = false;
          b.order = 1;
        }
        const aromCIds = new Set<number>();
        for (const b of aromBonds) {
          aromCIds.add(b.from);
          aromCIds.add(b.to);
        }
        for (const cid of aromCIds) {
          const a = amap.get(cid);
          if (a) a.implicit_h = (a.implicit_h ?? 0) + 1;
        }
        g.atoms.forEach((a) => { a.pos_3d = null; });
        g.sdf_3d = null;
        const prodGraph = analyzeGraphLocal(g, false).graph;
        const prodFormula = computeSummary(prodGraph).formula;
        return buildBalancedResult({
          reactantNodes: [subNode, h2Node],
          catalystNodes: [catMetal],
          products: [{ title: `芳环完全加氢产物 (${prodFormula})`, graph: prodGraph }],
          title: `芳环催化加氢（${subNode.title} + 3 H₂ —[${catMetal.title}, Δ]→ ${prodFormula}）`,
          summary: `在 ${catMetal.title} 催化与加热条件下，芳环发生完全催化加氢生成饱和环烷烃。`,
          stepLabel: `${catMetal.title} 芳环加氢`,
          reagentsText: `H₂ / ${catMetal.title} · 加热`,
          reactionClass: 'catalytic_hydrogenation',
          deltaGKjMol: -206,
          cond,
        });
      }
    }
  }

  // === 2b. 通用有机图重写（炔烃加成、烯烃水合、醇脱水/催化氧化、醛氧化、卤代烃醇碱消去、芳烃混酸硝化、苯酚三溴代、酯酸水解、烷烃卤代、有机物燃烧） ===
  {
    const orgNode = selectedNodes.find((n) => n.graph.atoms.some((a) => a.atomic_num === 6) && !['C', 'CO2', 'CO', 'CH2O3', 'CNa2O3', 'CHNaO3', 'CCaO3', 'CK2O3', 'CH5NO3'].includes(computeSummary(n.graph).formula));
    if (orgNode) {
      // (a0) 苯酚 + 溴水（水相/无溶剂）：直接邻对位三溴代生成 2,4,6-三溴苯酚白色沉淀 + 3 HBr
      if (computeSummary(orgNode.graph).formula === 'C6H6O' && selectedNodes.length === 2 && get('Br2') && (!cond.solvent || cond.solvent === 'water' || cond.solvent === 'neat')) {
        const br2N = get('Br2')!;
        const gTriBr = mkGraph(
          'gr-tribromophenol',
          [
            { id: 1, z: 6, x: 0, y: -44 },
            { id: 2, z: 6, x: 38, y: -22 },
            { id: 3, z: 6, x: 38, y: 22, ih: 1 },
            { id: 4, z: 6, x: 0, y: 44 },
            { id: 5, z: 6, x: -38, y: 22, ih: 1 },
            { id: 6, z: 6, x: -38, y: -22 },
            { id: 7, z: 8, x: 0, y: -88, ih: 1, lp: 2 },
            { id: 8, z: 35, x: 76, y: -44, lp: 3 },
            { id: 9, z: 35, x: 0, y: 88, lp: 3 },
            { id: 10, z: 35, x: -76, y: -44, lp: 3 },
          ],
          [
            { from: 1, to: 2, order: 4 },
            { from: 2, to: 3, order: 4 },
            { from: 3, to: 4, order: 4 },
            { from: 4, to: 5, order: 4 },
            { from: 5, to: 6, order: 4 },
            { from: 6, to: 1, order: 4 },
            { from: 1, to: 7, order: 1 },
            { from: 2, to: 8, order: 1 },
            { from: 4, to: 9, order: 1 },
            { from: 6, to: 10, order: 1 },
          ]
        );
        return buildBalancedResult({
          reactantNodes: [orgNode, br2N],
          products: [
            { title: '2,4,6-三溴苯酚 (白色沉淀)', graph: gTriBr },
            { title: '溴化氢 (HBr)', graph: gHX(35), spinLabel: '副产物' },
          ],
          title: '苯酚与浓溴水取代（C₆H₅OH + 3 Br₂ → 2,4,6-三溴苯酚↓ + 3 HBr）',
          summary: '酚羟基强烈活化苯环邻、对位，无需催化剂即可与溴水迅速生成白色 2,4,6-三溴苯酚沉淀。',
          stepLabel: '芳环三溴代',
          reagentsText: '浓溴水',
          reactionClass: 'organic_sear',
          deltaGKjMol: -145,
          cond,
        });
      }
      const orgG = orgNode.graph;
      const orgMap = new Map(orgG.atoms.map((a) => [a.id, a]));
      const orgAdj = new Map<number, Array<{ to: number; order: number; bondId: number; isArom: boolean }>>();
      for (const a of orgG.atoms) orgAdj.set(a.id, []);
      for (const b of orgG.bonds) {
        orgAdj.get(b.from)?.push({ to: b.to, order: b.order, bondId: b.id, isArom: !!b.is_aromatic });
        orgAdj.get(b.to)?.push({ to: b.from, order: b.order, bondId: b.id, isArom: !!b.is_aromatic });
      }
      const nextAtomId = () => Math.max(...orgG.atoms.map((a) => a.id), 10) + 1;

      // (a) 炔烃亲电加成：C≡C + Br2/Cl2 -> 1,2-二卤代烯烃；C≡C + HCl/HBr -> 卤代烯烃
      const tripleBond = orgG.bonds.find((b) => !b.is_aromatic && b.order === 3 && orgMap.get(b.from)?.atomic_num === 6 && orgMap.get(b.to)?.atomic_num === 6);
      if (tripleBond && selectedNodes.length === 2) {
        const halMol = get('Br2') ?? get('Cl2');
        const hxMol = get('ClH') ?? get('BrH');
        if (halMol) {
          const halZ = computeSummary(halMol.graph).formula === 'Br2' ? 35 : 17;
          const g = cloneGraph(orgG);
          const b = g.bonds.find((x) => x.id === tripleBond.id)!;
          b.order = 2;
          const baseId = nextAtomId();
          const a1 = g.atoms.find((x) => x.id === b.from)!;
          const a2 = g.atoms.find((x) => x.id === b.to)!;
          g.atoms.push(
            { id: baseId, atomic_num: halZ, formal_charge: 0, radical_electrons: 0, implicit_h: 0, lone_pairs: 3, pos_2d: [a1.pos_2d[0], a1.pos_2d[1] - 42], pos_3d: null },
            { id: baseId + 1, atomic_num: halZ, formal_charge: 0, radical_electrons: 0, implicit_h: 0, lone_pairs: 3, pos_2d: [a2.pos_2d[0], a2.pos_2d[1] + 42], pos_3d: null },
          );
          const nextBId = Math.max(...g.bonds.map((x) => x.id), 10) + 1;
          g.bonds.push(
            { id: nextBId, from: a1.id, to: baseId, order: 1, stereo: 'None', is_aromatic: false },
            { id: nextBId + 1, from: a2.id, to: baseId + 1, order: 1, stereo: 'None', is_aromatic: false },
          );
          g.atoms.forEach((a) => { a.pos_3d = null; });
          g.sdf_3d = null;
          const prodG = analyzeGraphLocal(g, false).graph;
          const pf = computeSummary(prodG).formula;
          return buildBalancedResult({
            reactantNodes: [orgNode, halMol],
            products: [{ title: `炔烃加成产物 (${pf})`, graph: prodG }],
            title: `炔烃亲电卤化加成（${orgNode.title} + ${halMol.title} → ${pf}）`,
            summary: '三键与卤素发生反式亲电加成生成 1,2-二卤代烯烃（卤素过量可继续加成至四卤代烷）。',
            stepLabel: '炔烃亲电加成',
            reagentsText: `${halMol.title} · 亲电加成`,
            reactionClass: 'electrophilic_addition',
            deltaGKjMol: -115,
            cond,
          });
        }
        if (hxMol) {
          const halZ = computeSummary(hxMol.graph).formula === 'ClH' ? 17 : 35;
          const g = cloneGraph(orgG);
          const b = g.bonds.find((x) => x.id === tripleBond.id)!;
          b.order = 2;
          const a1 = g.atoms.find((x) => x.id === b.from)!;
          const a2 = g.atoms.find((x) => x.id === b.to)!;
          const [hTarget, xTarget] = (a1.implicit_h ?? 0) >= (a2.implicit_h ?? 0) ? [a1, a2] : [a2, a1];
          hTarget.implicit_h = (hTarget.implicit_h ?? 0) + 1;
          const xId = nextAtomId();
          g.atoms.push({ id: xId, atomic_num: halZ, formal_charge: 0, radical_electrons: 0, implicit_h: 0, lone_pairs: 3, pos_2d: [xTarget.pos_2d[0], xTarget.pos_2d[1] - 42], pos_3d: null });
          g.bonds.push({ id: Math.max(...g.bonds.map((x) => x.id), 10) + 1, from: xTarget.id, to: xId, order: 1, stereo: 'None', is_aromatic: false });
          g.atoms.forEach((a) => { a.pos_3d = null; });
          g.sdf_3d = null;
          const prodG = analyzeGraphLocal(g, false).graph;
          const pf = computeSummary(prodG).formula;
          return buildBalancedResult({
            reactantNodes: [orgNode, hxMol],
            products: [{ title: `卤代烯烃 (${pf})`, graph: prodG }],
            title: `炔烃氢卤化加成（${orgNode.title} + ${hxMol.title} → ${pf}）`,
            summary: '三键与卤化氢遵循马氏规则发生亲电加成生成卤代烯烃。',
            stepLabel: '炔烃氢卤化',
            reagentsText: `${hxMol.title} · 亲电加成`,
            reactionClass: 'electrophilic_addition',
            deltaGKjMol: -92,
            cond,
          });
        }
      }

      // (b) 烯烃酸催化水合：C=C + H2O + H2SO4 -> 醇
      const alkeneBond = orgG.bonds.find((b) => !b.is_aromatic && b.order === 2 && orgMap.get(b.from)?.atomic_num === 6 && orgMap.get(b.to)?.atomic_num === 6);
      if (alkeneBond && h2o && h2so4 && selectedNodes.length === 3) {
        const g = cloneGraph(orgG);
        const b = g.bonds.find((x) => x.id === alkeneBond.id)!;
        b.order = 1;
        const a1 = g.atoms.find((x) => x.id === b.from)!;
        const a2 = g.atoms.find((x) => x.id === b.to)!;
        const [hTarget, ohTarget] = (a1.implicit_h ?? 0) >= (a2.implicit_h ?? 0) ? [a1, a2] : [a2, a1];
        hTarget.implicit_h = (hTarget.implicit_h ?? 0) + 1;
        const oId = nextAtomId();
        g.atoms.push({ id: oId, atomic_num: 8, formal_charge: 0, radical_electrons: 0, implicit_h: 1, lone_pairs: 2, pos_2d: [ohTarget.pos_2d[0], ohTarget.pos_2d[1] - 42], pos_3d: null });
        g.bonds.push({ id: Math.max(...g.bonds.map((x) => x.id), 10) + 1, from: ohTarget.id, to: oId, order: 1, stereo: 'None', is_aromatic: false });
        g.atoms.forEach((a) => { a.pos_3d = null; });
        g.sdf_3d = null;
        const prodG = analyzeGraphLocal(g, false).graph;
        const pf = computeSummary(prodG).formula;
        return buildBalancedResult({
          reactantNodes: [orgNode, h2o],
          catalystNodes: [h2so4],
          products: [{ title: `水合醇产物 (${pf})`, graph: prodG }],
          title: `烯烃酸催化水合（${orgNode.title} + H₂O —[H⁺]→ ${pf}）`,
          summary: '烯烃在酸催化下与水发生马氏亲电水合生成醇。',
          stepLabel: '酸催化水合',
          reagentsText: 'H₂O / H₂SO₄',
          reactionClass: 'electrophilic_addition',
          deltaGKjMol: -46,
          cond,
        });
      }

      // (c) 芳烃混酸硝化：Ar-H + HNO3 + H2SO4 -> Ar-NO2 + H2O（兼容 is_aromatic 与 Kekulé 交替双键苯环）
      const cBondsOrg = orgG.bonds.filter((b) => orgMap.get(b.from)?.atomic_num === 6 && orgMap.get(b.to)?.atomic_num === 6);
      const isKekuleArene = cBondsOrg.length >= 6 && cBondsOrg.filter((b) => b.order === 2).length >= 3;
      const aromC = orgG.atoms.find((a) => {
        if (a.atomic_num !== 6 || (a.implicit_h ?? 0) < 1) return false;
        const nbs = orgAdj.get(a.id) ?? [];
        if (nbs.some((e) => e.isArom)) return true;
        return isKekuleArene && nbs.some((e) => e.order === 2 && orgMap.get(e.to)?.atomic_num === 6);
      });
      if (aromC && hno3 && h2so4 && selectedNodes.length === 3) {
        const g = cloneGraph(orgG);
        const cTarget = g.atoms.find((x) => x.id === aromC.id)!;
        cTarget.implicit_h = Math.max(0, (cTarget.implicit_h ?? 1) - 1);
        const nId = nextAtomId();
        const o1Id = nId + 1;
        const o2Id = nId + 2;
        g.atoms.push(
          { id: nId, atomic_num: 7, formal_charge: 1, radical_electrons: 0, implicit_h: 0, lone_pairs: 0, pos_2d: [cTarget.pos_2d[0] + 42, cTarget.pos_2d[1]], pos_3d: null },
          { id: o1Id, atomic_num: 8, formal_charge: 0, radical_electrons: 0, implicit_h: 0, lone_pairs: 2, pos_2d: [cTarget.pos_2d[0] + 76, cTarget.pos_2d[1] - 24], pos_3d: null },
          { id: o2Id, atomic_num: 8, formal_charge: -1, radical_electrons: 0, implicit_h: 0, lone_pairs: 3, pos_2d: [cTarget.pos_2d[0] + 76, cTarget.pos_2d[1] + 24], pos_3d: null },
        );
        const nb = Math.max(...g.bonds.map((x) => x.id), 10) + 1;
        g.bonds.push(
          { id: nb, from: cTarget.id, to: nId, order: 1, stereo: 'None', is_aromatic: false },
          { id: nb + 1, from: nId, to: o1Id, order: 2, stereo: 'None', is_aromatic: false },
          { id: nb + 2, from: nId, to: o2Id, order: 1, stereo: 'None', is_aromatic: false },
        );
        g.atoms.forEach((a) => { a.pos_3d = null; });
        g.sdf_3d = null;
        const prodG = analyzeGraphLocal(g, false).graph;
        const pf = computeSummary(prodG).formula;
        return buildBalancedResult({
          reactantNodes: [orgNode, hno3],
          catalystNodes: [h2so4],
          products: [
            { title: `硝基芳烃 (${pf})`, graph: prodG },
            { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
          ],
          title: `芳烃混酸硝化（${orgNode.title} + HNO₃ —[浓 H₂SO₄]→ ${pf} + H₂O）`,
          summary: '浓硫酸质子化硝酸产生强亲电试剂硝酰阳离子（NO₂⁺），进攻芳环完成亲电取代（SₑAr）。',
          stepLabel: 'SₑAr 混酸硝化',
          reagentsText: 'HNO₃ / 浓 H₂SO₄',
          reactionClass: 'aromatic_nitration',
          deltaGKjMol: -118,
          cond,
        });
      }

      // (d) 卤代烃醇碱消去（E2）：R-CH2-CH2-X + NaOH/KOH (protic_alcohol) -> 烯烃 + NaX + H2O
      if ((naoh || koh) && selectedNodes.length === 2 && cond?.solvent === 'protic_alcohol') {
        const alk = (naoh ?? koh)!;
        const metalZ = naoh ? 11 : 19;
        const halAtom = orgG.atoms.find((a) => a.atomic_num === 17 || a.atomic_num === 35 || a.atomic_num === 53);
        if (halAtom) {
          const cxEdge = (orgAdj.get(halAtom.id) ?? []).find((e) => e.order === 1 && orgMap.get(e.to)?.atomic_num === 6);
          if (cxEdge) {
            const alphaC = orgMap.get(cxEdge.to)!;
            const betaEdge = (orgAdj.get(alphaC.id) ?? []).find((e) => !e.isArom && e.order === 1 && e.to !== halAtom.id && orgMap.get(e.to)?.atomic_num === 6 && (orgMap.get(e.to)?.implicit_h ?? 0) >= 1);
            if (betaEdge) {
              const g = cloneGraph(orgG);
              g.atoms = g.atoms.filter((a) => a.id !== halAtom.id);
              g.bonds = g.bonds.filter((b) => b.from !== halAtom.id && b.to !== halAtom.id);
              const ccBond = g.bonds.find((b) => b.id === betaEdge.bondId)!;
              ccBond.order = 2;
              const betaC = g.atoms.find((a) => a.id === betaEdge.to)!;
              betaC.implicit_h = Math.max(0, (betaC.implicit_h ?? 1) - 1);
              g.atoms.forEach((a) => { a.pos_3d = null; });
              g.sdf_3d = null;
              const prodG = analyzeGraphLocal(g, false).graph;
              const pf = computeSummary(prodG).formula;
              const halSym = halAtom.atomic_num === 17 ? 'Cl' : halAtom.atomic_num === 35 ? 'Br' : 'I';
              const mSym = metalZ === 11 ? 'Na' : 'K';
              return buildBalancedResult({
                reactantNodes: [orgNode, alk],
                products: [
                  { title: `消去烯烃 (${pf})`, graph: prodG },
                  { title: `${mSym}${halSym}`, graph: gMetalHalide(metalZ, 1, halAtom.atomic_num) },
                  { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
                ],
                title: `卤代烃醇碱消去（${orgNode.title} + ${alk.title} —[醇, Δ]→ ${pf} + ${mSym}${halSym} + H₂O）`,
                summary: '强碱在醇溶剂加热条件下夺取 β-H 与离去卤素协同发生 E2 消去生成烯烃。',
                stepLabel: 'E2 碱促消去',
                reagentsText: `${alk.title} / 醇 · 加热`,
                reactionClass: 'elimination_e2',
                deltaGKjMol: -54,
                cond,
              });
            }
          }
        }
      }

      // (e) 醇酸催化分子内脱水消去：R-CH2-CH2-OH + 浓 H2SO4 (T >= 420 K) -> 烯烃 + H2O
      if (h2so4 && selectedNodes.length === 2 && (cond?.tempK ?? 298.15) >= 420) {
        const ohAtom = orgG.atoms.find((a) => a.atomic_num === 8 && (a.implicit_h ?? 0) === 1 && (orgAdj.get(a.id) ?? []).length === 1);
        if (ohAtom) {
          const coEdge = (orgAdj.get(ohAtom.id) ?? [])[0];
          const alphaC = orgMap.get(coEdge.to);
          if (alphaC && alphaC.atomic_num === 6) {
            const betaEdge = (orgAdj.get(alphaC.id) ?? []).find((e) => !e.isArom && e.order === 1 && e.to !== ohAtom.id && orgMap.get(e.to)?.atomic_num === 6 && (orgMap.get(e.to)?.implicit_h ?? 0) >= 1);
            if (betaEdge) {
              const g = cloneGraph(orgG);
              g.atoms = g.atoms.filter((a) => a.id !== ohAtom.id);
              g.bonds = g.bonds.filter((b) => b.from !== ohAtom.id && b.to !== ohAtom.id);
              const ccBond = g.bonds.find((b) => b.id === betaEdge.bondId)!;
              ccBond.order = 2;
              const betaC = g.atoms.find((a) => a.id === betaEdge.to)!;
              betaC.implicit_h = Math.max(0, (betaC.implicit_h ?? 1) - 1);
              g.atoms.forEach((a) => { a.pos_3d = null; });
              g.sdf_3d = null;
              const prodG = analyzeGraphLocal(g, false).graph;
              const pf = computeSummary(prodG).formula;
              return buildBalancedResult({
                reactantNodes: [orgNode],
                catalystNodes: [h2so4],
                products: [
                  { title: `脱水烯烃 (${pf})`, graph: prodG },
                  { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
                ],
                title: `醇酸催化分子内脱水（${orgNode.title} —[浓 H₂SO₄, 170°C]→ ${pf} + H₂O）`,
                summary: '浓硫酸在高温下催化醇羟基质子化离去并脱去 β-H 生成烯烃与水。',
                stepLabel: '醇分子内脱水',
                reagentsText: '浓 H₂SO₄ · 170°C',
                reactionClass: 'elimination_e1',
                deltaGKjMol: -28,
                cond,
              });
            }
          }
        }
      }

      // (f) 醇铜/银催化氧化：R-CH2-OH + O2 + Cu/Ag -> R-CHO/R2C=O + H2O；醛催化氧化：R-CHO + O2 -> R-COOH
      const o2Node = get('O2');
      const cuAgCat = selectedNodes.find((n) => {
        const f = computeSummary(n.graph).formula;
        return f === 'Cu' || f === 'Ag';
      });
      if (o2Node && cuAgCat && selectedNodes.length === 3) {
        const ohAtom = orgG.atoms.find((a) => a.atomic_num === 8 && (a.implicit_h ?? 0) === 1 && (orgAdj.get(a.id) ?? []).length === 1);
        if (ohAtom) {
          const coEdge = (orgAdj.get(ohAtom.id) ?? [])[0];
          const alphaC = orgMap.get(coEdge.to);
          if (alphaC && alphaC.atomic_num === 6 && (alphaC.implicit_h ?? 0) >= 1) {
            const g = cloneGraph(orgG);
            const cA = g.atoms.find((a) => a.id === alphaC.id)!;
            const oA = g.atoms.find((a) => a.id === ohAtom.id)!;
            cA.implicit_h = Math.max(0, (cA.implicit_h ?? 1) - 1);
            oA.implicit_h = 0;
            const b = g.bonds.find((x) => x.id === coEdge.bondId)!;
            b.order = 2;
            g.atoms.forEach((a) => { a.pos_3d = null; });
            g.sdf_3d = null;
            const prodG = analyzeGraphLocal(g, false).graph;
            const pf = computeSummary(prodG).formula;
            return buildBalancedResult({
              reactantNodes: [orgNode, o2Node],
              catalystNodes: [cuAgCat],
              products: [
                { title: `氧化羰基产物 (${pf})`, graph: prodG },
                { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
              ],
              title: `醇催化氧化（2 ${orgNode.title} + O₂ —[${cuAgCat.title}, Δ]→ 2 ${pf} + 2 H₂O）`,
              summary: `在 ${cuAgCat.title} 催化加热下，醇的羟基氢与 α-C–H 脱氢氧化生成醛/酮与水。`,
              stepLabel: `${cuAgCat.title} 催化氧化`,
              reagentsText: `O₂ / ${cuAgCat.title} · 加热`,
              reactionClass: 'catalytic_oxidation',
              deltaGKjMol: -185,
              cond,
            });
          }
        }
      }
      if (o2Node && selectedNodes.length === 2 && (cond?.tempK ?? 298.15) < 600) {
        const aldC = orgG.atoms.find((a) => a.atomic_num === 6 && (a.implicit_h ?? 0) >= 1 && (orgAdj.get(a.id) ?? []).some((e) => e.order === 2 && orgMap.get(e.to)?.atomic_num === 8) && !(orgAdj.get(a.id) ?? []).some((e) => e.order === 1 && orgMap.get(e.to)?.atomic_num === 8));
        if (aldC) {
          const g = cloneGraph(orgG);
          const cA = g.atoms.find((a) => a.id === aldC.id)!;
          cA.implicit_h = Math.max(0, (cA.implicit_h ?? 1) - 1);
          const oId = nextAtomId();
          g.atoms.push({ id: oId, atomic_num: 8, formal_charge: 0, radical_electrons: 0, implicit_h: 1, lone_pairs: 2, pos_2d: [cA.pos_2d[0] + 42, cA.pos_2d[1] + 24], pos_3d: null });
          g.bonds.push({ id: Math.max(...g.bonds.map((x) => x.id), 10) + 1, from: cA.id, to: oId, order: 1, stereo: 'None', is_aromatic: false });
          g.atoms.forEach((a) => { a.pos_3d = null; });
          g.sdf_3d = null;
          const prodG = analyzeGraphLocal(g, false).graph;
          const pf = computeSummary(prodG).formula;
          return buildBalancedResult({
            reactantNodes: [orgNode, o2Node],
            products: [{ title: `羧酸产物 (${pf})`, graph: prodG }],
            title: `醛催化氧化成羧酸（2 ${orgNode.title} + O₂ → 2 ${pf}）`,
            summary: '醛基 C–H 键易被氧气氧化插入氧原子转化为对应羧酸。',
            stepLabel: '醛氧化成酸',
            reagentsText: 'O₂ · 催化氧化',
            reactionClass: 'catalytic_oxidation',
            deltaGKjMol: -260,
            cond,
          });
        }
      }

      // (g) 酯的酸催化水解：R-C(=O)-O-R' + H2O + H2SO4 -> R-COOH + R'-OH
      if (h2o && h2so4 && selectedNodes.length === 3) {
        let cleaveId: number | null = null;
        let acylCId = -1;
        let alkOId = -1;
        for (const a of orgG.atoms) {
          if (a.atomic_num !== 6) continue;
          const nbs = orgAdj.get(a.id) ?? [];
          if (!nbs.some((e) => e.order === 2 && orgMap.get(e.to)?.atomic_num === 8)) continue;
          for (const e of nbs) {
            if (e.order !== 1) continue;
            const oA = orgMap.get(e.to);
            if (!oA || oA.atomic_num !== 8 || (oA.implicit_h ?? 0) > 0) continue;
            if ((orgAdj.get(oA.id) ?? []).some((oe) => oe.to !== a.id && orgMap.get(oe.to)?.atomic_num === 6)) {
              cleaveId = e.bondId;
              acylCId = a.id;
              alkOId = oA.id;
              break;
            }
          }
          if (cleaveId !== null) break;
        }
        if (cleaveId !== null) {
          const g = cloneGraph(orgG);
          const remBonds = g.bonds.filter((b) => b.id !== cleaveId);
          const cAdj = new Map<number, number[]>();
          for (const a of g.atoms) cAdj.set(a.id, []);
          for (const b of remBonds) { cAdj.get(b.from)?.push(b.to); cAdj.get(b.to)?.push(b.from); }
          const comp = (start: number) => {
            const s = new Set<number>([start]);
            const q = [start];
            while (q.length) { const u = q.shift()!; for (const v of cAdj.get(u) ?? []) if (!s.has(v)) { s.add(v); q.push(v); } }
            return s;
          };
          const acylSet = comp(acylCId);
          const alkSet = comp(alkOId);
          if (!acylSet.has(alkOId)) {
            const oNewId = nextAtomId();
            const acylC = g.atoms.find((a) => a.id === acylCId)!;
            const acidAtoms = g.atoms.filter((a) => acylSet.has(a.id)).map((a) => ({ ...a, pos_3d: null }));
            acidAtoms.push({ id: oNewId, atomic_num: 8, formal_charge: 0, radical_electrons: 0, implicit_h: 1, lone_pairs: 2, pos_2d: [acylC.pos_2d[0] + 42, acylC.pos_2d[1] + 20], pos_3d: null });
            const acidBonds = remBonds.filter((b) => acylSet.has(b.from) && acylSet.has(b.to)).map((b) => ({ ...b }));
            acidBonds.push({ id: Math.max(...g.bonds.map((x) => x.id), 10) + 1, from: acylCId, to: oNewId, order: 1, stereo: 'None', is_aromatic: false });
            const acidG = analyzeGraphLocal({ ...g, id: 'gr-acid-hyd', atoms: acidAtoms, bonds: acidBonds, sdf_3d: null }, false).graph;

            const alcAtoms = g.atoms.filter((a) => alkSet.has(a.id)).map((a) => ({ ...a, pos_3d: null, implicit_h: a.id === alkOId ? (a.implicit_h ?? 0) + 1 : a.implicit_h }));
            const alcBonds = remBonds.filter((b) => alkSet.has(b.from) && alkSet.has(b.to)).map((b) => ({ ...b }));
            const alcG = analyzeGraphLocal({ ...g, id: 'gr-alc-hyd', atoms: alcAtoms, bonds: alcBonds, sdf_3d: null }, false).graph;
            return buildBalancedResult({
              reactantNodes: [orgNode, h2o],
              catalystNodes: [h2so4],
              products: [
                { title: `羧酸 (${computeSummary(acidG).formula})`, graph: acidG },
                { title: `醇 (${computeSummary(alcG).formula})`, graph: alcG },
              ],
              title: `酯酸催化水解（${orgNode.title} + H₂O ⇌ 羧酸 + 醇）`,
              summary: '在稀硫酸催化加热下，酯与水发生可逆水解生成对应羧酸和醇。',
              stepLabel: '酯酸催化水解',
              reagentsText: 'H₂O / H₂SO₄ · Δ',
              reactionClass: 'ester_hydrolysis',
              deltaGKjMol: -6,
              cond,
            });
          }
        }
      }

      // (h) 烷烃自由基卤代：C_nH_{2n+2} + Cl2/Br2 -> 卤代烷 + HX
      const halGas = get('Cl2') ?? get('Br2');
      if (halGas && selectedNodes.length === 2 && orgG.atoms.every((a) => a.atomic_num === 6 || a.atomic_num === 1) && orgG.bonds.every((b) => !b.is_aromatic && b.order === 1)) {
        const cTarget = orgG.atoms.find((a) => a.atomic_num === 6 && (a.implicit_h ?? 0) >= 1);
        if (cTarget) {
          const halZ = computeSummary(halGas.graph).formula === 'Cl2' ? 17 : 35;
          const g = cloneGraph(orgG);
          const cA = g.atoms.find((a) => a.id === cTarget.id)!;
          cA.implicit_h = Math.max(0, (cA.implicit_h ?? 1) - 1);
          const xId = nextAtomId();
          g.atoms.push({ id: xId, atomic_num: halZ, formal_charge: 0, radical_electrons: 0, implicit_h: 0, lone_pairs: 3, pos_2d: [cA.pos_2d[0] + 42, cA.pos_2d[1]], pos_3d: null });
          g.bonds.push({ id: Math.max(...g.bonds.map((x) => x.id), 10) + 1, from: cA.id, to: xId, order: 1, stereo: 'None', is_aromatic: false });
          g.atoms.forEach((a) => { a.pos_3d = null; });
          g.sdf_3d = null;
          const prodG = analyzeGraphLocal(g, false).graph;
          const pf = computeSummary(prodG).formula;
          const hxSym = halZ === 17 ? 'HCl' : 'HBr';
          return buildBalancedResult({
            reactantNodes: [orgNode, halGas],
            products: [
              { title: `一卤代烷 (${pf})`, graph: prodG },
              { title: `${hxSym}`, graph: gHX(halZ) },
            ],
            title: `烷烃自由基卤代（${orgNode.title} + ${halGas.title} → ${pf} + ${hxSym}）`,
            summary: '光照或加热下卤素均裂引发自由基链式取代反应，生成卤代烷与卤化氢。',
            stepLabel: '自由基取代',
            reagentsText: `${halGas.title} · hν / Δ`,
            reactionClass: 'radical_substitution',
            deltaGKjMol: -102,
            cond,
          });
        }
      }

      // (i) 通用有机氧化/燃烧：只按元素去向和可用氧化剂生成产物，不按具体分子式分支。
      //     温度不设硬性上限/下限门槛；温度只进入 ΔG‡ 与 Eyring 动力学判定。
      const ORG_OXIDATION_ELEMENTS = new Set([6, 1, 8, 7, 16, 9, 17, 35, 53]);
      const oxZs = new Set(orgG.atoms.map((a) => a.atomic_num));
      const isOxidizableOrganic = oxZs.has(6) && [...oxZs].every((z) => ORG_OXIDATION_ELEMENTS.has(z));
      // 若条件中已指定/继承催化剂，优先交给对应催化规则（例如 Cu/Ag 醇氧化）；无催化剂的均相氧化/燃烧才在此按通用元素去向生成。
      if (o2Node && selectedNodes.length === 2 && isOxidizableOrganic && !cond.catalyst) {
        const oxidationProducts: Array<{ title: string; graph: ChemGraph; spinLabel?: string }> = [
          { title: '二氧化碳', graph: gCO2() },
        ];
        const hydrogenCount = orgG.atoms.reduce((sum, a) => sum + (a.atomic_num === 1 ? 1 : 0) + (a.atomic_num === 1 ? 0 : (a.implicit_h ?? 0)), 0);
        const hasN = oxZs.has(7);
        const hasS = oxZs.has(16);
        const halZList = [9, 17, 35, 53].filter((z) => oxZs.has(z));
        if (hydrogenCount > 0) oxidationProducts.push({ title: '水 (H₂O)', graph: gH2O(), spinLabel: '产物' });
        if (hasN) oxidationProducts.push({ title: '氮气 (N₂)', graph: gN2(), spinLabel: '产物' });
        if (hasS) oxidationProducts.push({ title: '二氧化硫 (SO₂)', graph: gSO2(), spinLabel: '产物' });
        const HAL_SYM: Record<number, string> = { 9: 'F', 17: 'Cl', 35: 'Br', 53: 'I' };
        for (const hz of halZList) {
          if (hydrogenCount > 0) {
            oxidationProducts.push({ title: `${HAL_SYM[hz] === 'Cl' ? '氯化氢' : HAL_SYM[hz] === 'Br' ? '溴化氢' : HAL_SYM[hz] === 'F' ? '氟化氢' : '碘化氢'} (H${HAL_SYM[hz]})`, graph: gHX(hz), spinLabel: '产物' });
          } else {
            oxidationProducts.push({ title: `${HAL_SYM[hz]}₂`, graph: gX2(hz), spinLabel: '产物' });
          }
        }
        const balanceProbe = balanceReactionEquation(
          [orgNode.graph, o2Node.graph],
          oxidationProducts.map((p) => p.graph)
        );
        let estimatedDeltaG: number | null = null;
        let kinetic: ReturnType<typeof estimateKineticBarrierBep> | null = null;
        if (balanceProbe && balanceProbe.balanced) {
          const dgRes = estimateReactionDeltaGLocal(
            [
              { graph: orgNode.graph, coeff: balanceProbe.reactantCoeffs[0] },
              { graph: o2Node.graph, coeff: balanceProbe.reactantCoeffs[1] },
            ],
            oxidationProducts.map((p, i) => ({ graph: p.graph, coeff: balanceProbe.productCoeffs[i] })),
            cond.tempK,
            cond.pressureBar ?? 1
          );
          estimatedDeltaG = dgRes.reliableDeltaGKjMol;
          if (estimatedDeltaG !== null) {
            kinetic = estimateKineticBarrierBep('combustion_alkane', estimatedDeltaG, cond.tempK);
          }
        }
        const productNames = oxidationProducts.map((p) => p.title.replace(/\s*\([^)]*\)/, '')).join(' + ');
        const confidenceTier: 'high' | 'competing' | 'out_of_domain' = kinetic
          ? kinetic.kineticVerdict === 'kinetically_blocked'
            ? 'out_of_domain'
            : 'high'
          : 'out_of_domain';
        const kineticSummary = kinetic
          ? `${kinetic.kineticVerdict === 'kinetically_blocked' ? '动力学受阻' : kinetic.kineticVerdict === 'needs_heating_or_catalyst' ? '需加热/催化剂或点火' : kinetic.kineticVerdict === 'room_temp_feasible' ? '室温时间尺度可行' : '快速'}（BEP/Eyring 模型估算：ΔG‡ ≈ ${kinetic.deltaGDaggerKjMol} kJ/mol，半衰期 ${kinetic.halfLifeLabel}，T=${cond.tempK} K）`
          : 'ΔG/ΔG‡ 未能估算（热力学/动力学数据缺失），不能判定当前温度下的反应速率';
        const summary =
          `在 ${cond.tempK} K、${cond.pressureBar ?? 1} bar、${cond.solvent ?? 'neat'} 条件下，有机底物的 C/H/O/N/S/卤素按完全氧化去向（C→CO₂、H→H₂O、N→N₂、S→SO₂、卤素→HX 或 X₂）被 O₂ 氧化的守恒路径。` +
          (estimatedDeltaG !== null ? `ΔG ≈ ${estimatedDeltaG} kJ/mol；` : 'ΔG 未知；') +
          (kinetic
            ? kinetic.kineticVerdict === 'kinetically_blocked'
              ? `按 BEP/Eyring 模型估算（ΔG‡ ≈ ${kinetic.deltaGDaggerKjMol} kJ/mol，半衰期 ${kinetic.halfLifeLabel}）：热力学上有利但当前温度下动力学受阻，需要点火、高温或催化；不是“低于固定温度就不燃烧”的规则判定。`
              : `按 BEP/Eyring 模型估算：ΔG‡ ≈ ${kinetic.deltaGDaggerKjMol} kJ/mol，半衰期 ${kinetic.halfLifeLabel}（模型估算，非实验实测）。`
            : '由于缺少可用的热力学/能垒估算，无法判断当前温度下的动力学可行性（应显示 ΔG‡ 未计算）。');
        return buildBalancedResult({
          reactantNodes: [orgNode, o2Node],
          products: oxidationProducts,
          title: `有机物氧化/燃烧路径（${orgNode.title} + O₂ → ${productNames}）`,
          summary,
          stepLabel: '氧化 / 燃烧',
          reagentsText: '点燃',
          reactionClass: 'combustion',
          deltaGKjMol: estimatedDeltaG ?? undefined,
          deltaGDaggerKjMol: kinetic?.deltaGDaggerKjMol,
          halfLifeLabel: kinetic?.halfLifeLabel,
          halfLifeSeconds: kinetic?.halfLifeSeconds,
          kineticsSummary: kineticSummary,
          barrierSource: kinetic ? 'BEP-Eyring' : null,
          confidenceTier,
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

  // 碳酸氢铵受热分解（NH4HCO3 (Δ) -> NH3↑ + CO2↑ + H2O）
  const nh4hco3Single = get('CH5NO3');
  if (nh4hco3Single && selectedNodes.length === 1 && cond.tempK >= 333) {
    return buildBalancedResult({
      reactantNodes: [nh4hco3Single],
      products: [
        { title: '氨气 (NH₃)', graph: gNH3() },
        { title: '二氧化碳 (CO₂)', graph: gCO2() },
        { title: '水 (H₂O)', graph: gH2O() },
      ],
      title: '碳酸氢铵受热分解（NH₄HCO₃ → NH₃↑ + CO₂↑ + H₂O）',
      summary: '碳铵热稳定性差，受热直接分解为氨气、二氧化碳和水蒸气，无固体残渣。',
      stepLabel: '热分解',
      reagentsText: '加热分解',
      reactionClass: 'thermal_decomp',
      deltaGKjMol: -18,
      cond,
    });
  }

  if (selectedNodes.length !== 2) return null;

  // === 4. 通用碱性氧化物水合：由金属价态/氧计量自动识别 s-block 碱性氧化物并生成对应氢氧化物（不再维护具体氧化物白名单） ===
  const BASIC_METAL_ZS = new Set([3, 11, 19, 37, 55, 12, 20, 38, 56]);
  if (h2o) {
    const oxideNode = selectedNodes.find((n) => {
      if (n.id === h2o.id) return false;
      const atoms = n.graph.atoms;
      if (atoms.length === 0) return false;
      const metal = atoms.filter((a) => BASIC_METAL_ZS.has(a.atomic_num));
      const oxy = atoms.filter((a) => a.atomic_num === 8);
      if (metal.length === 0 || oxy.length === 0 || metal.length + oxy.length !== atoms.length) return false;
      if (!atoms.every((a) => a.atomic_num === 8 || BASIC_METAL_ZS.has(a.atomic_num))) return false;
      // 排除过氧化物/超氧化物：存在 O–O 键时不是普通碱性氧化物 M2O/MO 水合路径
      const oxyIds = new Set(oxy.map((a) => a.id));
      if (n.graph.bonds.some((b) => oxyIds.has(b.from) && oxyIds.has(b.to))) return false;
      return true;
    });
    if (oxideNode) {
      const metalAtom = oxideNode.graph.atoms.find((a) => BASIC_METAL_ZS.has(a.atomic_num));
      const metalCount = oxideNode.graph.atoms.filter((a) => BASIC_METAL_ZS.has(a.atomic_num)).length;
      const oxyCount = oxideNode.graph.atoms.filter((a) => a.atomic_num === 8).length;
      if (metalAtom && metalCount > 0 && oxyCount > 0) {
        const valence = Math.round((2 * oxyCount) / metalCount);
        if (valence >= 1 && valence <= 2 && Math.abs((2 * oxyCount) / metalCount - valence) < 1e-6) {
          const productGraph = gMetalHydroxide(metalAtom.atomic_num, valence);
          const productFormula = computeSummary(productGraph).formula;
          return buildBalancedResult({
            reactantNodes: [oxideNode, h2o],
            products: [{ title: `金属氢氧化物 (${productFormula})`, graph: productGraph }],
            title: `碱性氧化物水合（${oxideNode.title} + H₂O → ${productFormula}）`,
            summary: '由金属价态与氧化物氧计量自动识别强碱性氧化物；与水发生放热水合，按元素与电荷守恒生成对应金属氢氧化物。',
            stepLabel: '水合反应',
            reagentsText: '放热水合',
            reactionClass: 'acid_base',
            deltaGKjMol: -110,
            cond,
          });
        }
      }
    }
  }

  // === 5. 通用金属过氧化物水解/吸收 CO₂：由 O–O 键 + 金属价态识别，不再维护氧化物白名单 ===
  {
    const peroxideNode = selectedNodes.find((n) => {
      if (n.id === h2o?.id || n.id === co2?.id) return false;
      const atoms = n.graph.atoms;
      const oxy = atoms.filter((a) => a.atomic_num === 8);
      const metal = atoms.filter((a) => BASIC_METAL_ZS.has(a.atomic_num));
      if (oxy.length < 2 || metal.length === 0 || oxy.length + metal.length !== atoms.length) return false;
      const oxyIds = new Set(oxy.map((a) => a.id));
      return n.graph.bonds.some((b) => oxyIds.has(b.from) && oxyIds.has(b.to));
    });
    if (peroxideNode) {
      const metalAtoms = peroxideNode.graph.atoms.filter((a) => BASIC_METAL_ZS.has(a.atomic_num));
      const oxyCount = peroxideNode.graph.atoms.filter((a) => a.atomic_num === 8).length;
      const metalZ = metalAtoms[0]?.atomic_num;
      const metalCount = metalAtoms.length;
      const valence = metalCount > 0 ? Math.round((2 * (oxyCount - 1)) / metalCount) : 0;
      if (metalZ && valence >= 1 && valence <= 2) {
        const hydroxide = gMetalHydroxide(metalZ, valence);
        const carbonate = gMetalCarbonate(metalZ, valence);
        if (h2o) {
          return buildBalancedResult({
            reactantNodes: [peroxideNode, h2o],
            products: [
              { title: `金属氢氧化物 (${computeSummary(hydroxide).formula})`, graph: hydroxide },
              { title: '氧气', graph: gO2() },
            ],
            title: `金属过氧化物与水反应（${peroxideNode.title} + H₂O → 氢氧化物 + O₂）`,
            summary: '过氧根 O₂²⁻ 被识别后按金属价态自动生成对应氢氧化物；水解歧化放出 O₂。',
            stepLabel: '水解歧化',
            reagentsText: '歧化放氧',
            reactionClass: 'inorganic_redox_fast',
            deltaGKjMol: -180,
            cond,
          });
        }
        if (co2) {
          return buildBalancedResult({
            reactantNodes: [peroxideNode, co2],
            products: [
              { title: `金属碳酸盐 (${computeSummary(carbonate).formula})`, graph: carbonate },
              { title: '氧气', graph: gO2() },
            ],
            title: `金属过氧化物吸收 CO₂ 供氧（${peroxideNode.title} + CO₂ → 碳酸盐 + O₂）`,
            summary: '过氧根 O₂²⁻ 与 CO₂ 发生氧化还原，按金属价态生成对应碳酸盐并释放 O₂。',
            stepLabel: '氧化还原',
            reagentsText: '自发放氧',
            reactionClass: 'inorganic_redox_fast',
            deltaGKjMol: -220,
            cond,
          });
        }
      }
    }
  }

  // === 6. 酸性硫氧化物 + H2O：由 S/O 计量与氧化态识别 SO₂/SO₃，不再用 formula 分支 ===
  if (h2o) {
    const sulfurOxide = selectedNodes.find((n) => {
      if (n.id === h2o.id) return false;
      const atoms = n.graph.atoms;
      const sCount = atoms.filter((a) => a.atomic_num === 16).length;
      const oCount = atoms.filter((a) => a.atomic_num === 8).length;
      if (sCount === 0 || oCount === 0 || sCount + oCount !== atoms.length) return false;
      const netQ = atoms.reduce((sum, a) => sum + (a.formal_charge || 0), 0);
      return netQ === 0;
    });
    if (sulfurOxide) {
      const sCount = sulfurOxide.graph.atoms.filter((a) => a.atomic_num === 16).length;
      const oCount = sulfurOxide.graph.atoms.filter((a) => a.atomic_num === 8).length;
      const valence = Math.round((2 * oCount) / sCount);
      if (valence === 4) {
        return buildBalancedResult({
          reactantNodes: [sulfurOxide, h2o],
          products: [{ title: '亚硫酸 (H₂SO₃)', graph: gH2SO3() }],
          title: `酸性硫氧化物水合（${sulfurOxide.title} + H₂O ⇌ H₂SO₃）`,
          summary: '由 S/O 计量与氧化态自动识别 +4 价硫氧化物；与水可逆水合生成亚硫酸（H₂SO₃）。',
          stepLabel: '水合反应', reagentsText: '水相可逆水合', reactionClass: 'acid_base', deltaGKjMol: -12, cond,
        });
      }
      if (valence === 6) {
        return buildBalancedResult({
          reactantNodes: [sulfurOxide, h2o],
          products: [{ title: '硫酸 (H₂SO₄)', graph: gH2SO4() }],
          title: `酸性硫氧化物水合（${sulfurOxide.title} + H₂O → H₂SO₄）`,
          summary: '由 S/O 计量与氧化态自动识别 +6 价硫氧化物；与水剧烈放热化合生成硫酸。',
          stepLabel: '水合反应', reagentsText: '剧烈放热', reactionClass: 'acid_base', deltaGKjMol: -130, cond,
        });
      }
    }
  }
  // 通用磷氧化物水合：由 P/O 二元组成识别 P₄O₁₀ / P₄O₆ 等磷氧化物，不再维护 formula 白名单
  const pOxNode = h2o
    ? selectedNodes.find((n) => {
        if (n.id === h2o.id) return false;
        const atoms = n.graph.atoms;
        const pCount = atoms.filter((a) => a.atomic_num === 15).length;
        const oCount = atoms.filter((a) => a.atomic_num === 8).length;
        return pCount > 0 && oCount > 0 && pCount + oCount === atoms.length;
      })
    : null;
  if (h2o && pOxNode) {
    return buildBalancedResult({
      reactantNodes: [pOxNode, h2o],
      products: [{ title: '磷酸 (H₃PO₄)', graph: gH3PO4() }],
      title: `磷氧化物水合制磷酸（${pOxNode.title} + H₂O → H₃PO₄）`,
      summary: '由 P/O 二元组成识别酸性磷氧化物；P–O–P 键水解生成正磷酸（H₃PO₄）。',
      stepLabel: '水解反应', reagentsText: '水解生成磷酸', reactionClass: 'acid_base', deltaGKjMol: -290, cond,
    });
  }

  // === 7. CO₂ + 强碱氢氧化物：由金属/O/H 计量与 O–H 结构识别 M(OH)n，不再维护 NaOH/KOH/Ca(OH)₂/Ba(OH)₂ 白名单 ===
  if (co2) {
    const baseNode = selectedNodes.find((n) => {
      if (n.id === co2.id) return false;
      const atoms = n.graph.atoms;
      if (atoms.length < 3) return false;
      const metal = atoms.filter((a) => BASIC_METAL_ZS.has(a.atomic_num));
      const oxy = atoms.filter((a) => a.atomic_num === 8);
      const hyd = atoms.filter((a) => a.atomic_num === 1 || (a.implicit_h ?? 0) > 0);
      if (metal.length !== 1 || oxy.length === 0 || hyd.length === 0) return false;
      if (!atoms.every((a) => BASIC_METAL_ZS.has(a.atomic_num) || a.atomic_num === 8 || a.atomic_num === 1)) return false;
      const oCount = oxy.length;
      const hCount = atoms.reduce((sum, a) => sum + (a.atomic_num === 1 ? 0 : (a.implicit_h ?? 0)) + (a.atomic_num === 1 ? 1 : 0), 0);
      if (hCount !== oCount) return false; // M(OH)n：H 数 = O 数
      const oxyIds = new Set(oxy.map((a) => a.id));
      if (n.graph.bonds.some((b) => oxyIds.has(b.from) && oxyIds.has(b.to))) return false; // 排除过氧化物
      return oCount % metal.length === 0;
    });
    if (baseNode) {
      const metalAtom = baseNode.graph.atoms.find((a) => BASIC_METAL_ZS.has(a.atomic_num));
      const metalCount = baseNode.graph.atoms.filter((a) => BASIC_METAL_ZS.has(a.atomic_num)).length;
      const oCount = baseNode.graph.atoms.filter((a) => a.atomic_num === 8).length;
      const valence = metalCount > 0 ? Math.round(oCount / metalCount) : 0;
      if (metalAtom && valence >= 1 && valence <= 2) {
        const carbonate = gMetalCarbonate(metalAtom.atomic_num, valence);
        return buildBalancedResult({
          reactantNodes: [co2, baseNode],
          products: [
            { title: `金属碳酸盐 (${computeSummary(carbonate).formula})`, graph: carbonate },
            { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
          ],
          title: `酸性氧化物被强碱吸收（CO₂ + ${baseNode.title} → 碳酸盐 + H₂O）`,
          summary: '由金属/O/H 计量与 O–H 结构自动识别 M(OH)n 强碱；CO₂ 与强碱发生中和生成对应碳酸盐与水（钙/钡盐为白色沉淀）。',
          stepLabel: '酸碱中和', reagentsText: '酸碱中和', reactionClass: 'acid_base', deltaGKjMol: -85, cond,
        });
      }
    }
  }

  // === 8a. 通用金属氧化物酸溶（HCl）：由金属/O 计量自动识别 MxOy，按价态生成金属氯化物 ===
  if (hcl) {
    const ACID_SOLUBLE_METAL_ZS = new Set([...BASIC_METAL_ZS, 13, 26, 29, 30]);
    const metalOxideNode = selectedNodes.find((n) => {
      if (n.id === hcl.id) return false;
      const atoms = n.graph.atoms;
      const metal = atoms.filter((a) => ACID_SOLUBLE_METAL_ZS.has(a.atomic_num));
      const oxy = atoms.filter((a) => a.atomic_num === 8);
      if (metal.length === 0 || oxy.length === 0 || metal.length + oxy.length !== atoms.length) return false;
      const oxyIds = new Set(oxy.map((a) => a.id));
      return !n.graph.bonds.some((b) => oxyIds.has(b.from) && oxyIds.has(b.to));
    });
    if (metalOxideNode) {
      const metalAtom = metalOxideNode.graph.atoms.find((a) => ACID_SOLUBLE_METAL_ZS.has(a.atomic_num));
      const mCount = metalOxideNode.graph.atoms.filter((a) => ACID_SOLUBLE_METAL_ZS.has(a.atomic_num)).length;
      const oCount = metalOxideNode.graph.atoms.filter((a) => a.atomic_num === 8).length;
      const valence = mCount > 0 ? Math.round((2 * oCount) / mCount) : 0;
      if (metalAtom && valence >= 1 && valence <= 4 && Math.abs((2 * oCount) / mCount - valence) < 1e-6) {
        const halide = gMetalHalide(metalAtom.atomic_num, valence, 17);
        return buildBalancedResult({
          reactantNodes: [metalOxideNode, hcl],
          products: [
            { title: `金属氯化物 (${computeSummary(halide).formula})`, graph: halide },
            { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
          ],
          title: `金属氧化物酸溶（${metalOxideNode.title} + HCl → 金属氯化物 + H₂O）`,
          summary: '由金属/O 计量自动识别金属氧化物并按金属价态生成对应金属氯化物；O²⁻ 结合质子生成 H₂O。',
          stepLabel: '酸碱中和', reagentsText: '酸碱中和', reactionClass: 'acid_base', deltaGKjMol: -70, cond,
        });
      }
    }
  }

  // === 8a2. 通用金属氧化物 + H₂SO₄ / HNO₃：按 MxOy 价态生成硫酸盐/硝酸盐，不再查 formula 表 ===
  if (h2so4 || hno3) {
    const ACID_SOLUBLE_METAL_ZS = new Set([...BASIC_METAL_ZS, 13, 26, 29, 30]);
    const metalOxideNode = selectedNodes.find((n) => {
      if (n.id === h2so4?.id || n.id === hno3?.id || n.id === hcl?.id) return false;
      const atoms = n.graph.atoms;
      const metal = atoms.filter((a) => ACID_SOLUBLE_METAL_ZS.has(a.atomic_num));
      const oxy = atoms.filter((a) => a.atomic_num === 8);
      if (metal.length === 0 || oxy.length === 0 || metal.length + oxy.length !== atoms.length) return false;
      const oxyIds = new Set(oxy.map((a) => a.id));
      return !n.graph.bonds.some((b) => oxyIds.has(b.from) && oxyIds.has(b.to));
    });
    if (metalOxideNode) {
      const metalAtom = metalOxideNode.graph.atoms.find((a) => ACID_SOLUBLE_METAL_ZS.has(a.atomic_num));
      const mCount = metalOxideNode.graph.atoms.filter((a) => ACID_SOLUBLE_METAL_ZS.has(a.atomic_num)).length;
      const oCount = metalOxideNode.graph.atoms.filter((a) => a.atomic_num === 8).length;
      const valence = mCount > 0 ? Math.round((2 * oCount) / mCount) : 0;
      if (metalAtom && valence >= 1 && valence <= 4 && Math.abs((2 * oCount) / mCount - valence) < 1e-6) {
        if (h2so4 && valence <= 2) {
          const salt = gMetalSulfate(metalAtom.atomic_num, valence);
          return buildBalancedResult({
            reactantNodes: [metalOxideNode, h2so4],
            products: [{ title: `金属硫酸盐 (${computeSummary(salt).formula})`, graph: salt }, { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' }],
            title: `金属氧化物酸溶（${metalOxideNode.title} + H₂SO₄ → 金属硫酸盐 + H₂O）`,
            summary: '由 MxOy 计量与价态自动识别金属氧化物；与稀硫酸中和生成对应金属硫酸盐与水。',
            stepLabel: '酸碱中和', reagentsText: '酸碱中和', reactionClass: 'acid_base', deltaGKjMol: -75, cond,
          });
        }
        if (hno3) {
          const salt = gMetalNitrate(metalAtom.atomic_num, valence);
          return buildBalancedResult({
            reactantNodes: [metalOxideNode, hno3],
            products: [{ title: `金属硝酸盐 (${computeSummary(salt).formula})`, graph: salt }, { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' }],
            title: `金属氧化物酸溶（${metalOxideNode.title} + HNO₃ → 金属硝酸盐 + H₂O）`,
            summary: '由 MxOy 计量与价态自动识别金属氧化物；与硝酸中和生成对应金属硝酸盐与水。',
            stepLabel: '酸碱中和', reagentsText: '酸碱中和', reactionClass: 'acid_base', deltaGKjMol: -65, cond,
          });
        }
      }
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
        stepLabel: '酸碱中和',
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
        stepLabel: '酸碱中和',
        reagentsText: '酸碱中和',
        reactionClass: 'acid_base',
        deltaGKjMol: -75,
        cond,
      });
    }
  }

  // === 9. 通用金属氯化物 + 强碱复分解：由金属/Cl 计量与价态识别，不再维护 AlCl₃/FeCl₃/CuCl₂/FeCl₂/MgCl₂ 表 ===
  if (naoh || koh) {
    const alk = (naoh ?? koh)!;
    const alkZ = naoh ? 11 : 19;
    const PRECIP_METAL_ZS = new Set([13, 26, 29, 12, 30, 24, 25, 28]);
    const mhNode = selectedNodes.find((n) => {
      if (n.id === alk.id) return false;
      const atoms = n.graph.atoms;
      const metal = atoms.filter((a) => PRECIP_METAL_ZS.has(a.atomic_num));
      const cl = atoms.filter((a) => a.atomic_num === 17);
      return metal.length === 1 && cl.length > 0 && metal.length + cl.length === atoms.length;
    });
    if (mhNode) {
      const metalAtom = mhNode.graph.atoms.find((a) => PRECIP_METAL_ZS.has(a.atomic_num))!;
      const clCount = mhNode.graph.atoms.filter((a) => a.atomic_num === 17).length;
      const valence = Math.round(clCount / 1);
      if (valence >= 2 && valence <= 3) {
        const hydroxide = gMetalHydroxide(metalAtom.atomic_num, valence);
        const hf = computeSummary(hydroxide).formula;
        const HYDROXIDE_NAME_ZH: Record<string, string> = {
          '13:3': '氢氧化铝',
          '26:3': '氢氧化铁',
          '26:2': '氢氧化亚铁',
          '29:2': '氢氧化铜',
          '12:2': '氢氧化镁',
          '30:2': '氢氧化锌',
          '24:3': '氢氧化铬',
          '25:2': '氢氧化锰',
          '28:2': '氢氧化镍',
        };
        const hydroxideTitle = HYDROXIDE_NAME_ZH[`${metalAtom.atomic_num}:${valence}`] ?? hf;
        return buildBalancedResult({
          reactantNodes: [mhNode, alk],
          products: [
            { title: hydroxideTitle, graph: hydroxide },
            { title: alkZ === 11 ? '氯化钠' : '氯化钾', graph: gMetalHalide(alkZ, 1, 17), spinLabel: '副产物' },
          ],
          title: `金属氯化物与强碱复分解沉淀（${mhNode.title} + ${alk.title} → ${hydroxideTitle}）`,
          summary: '由金属/Cl 计量自动识别金属氯化物与价态；水相中金属阳离子与 OH⁻ 复分解生成难溶氢氧化物沉淀。',
          stepLabel: '复分解沉淀', reagentsText: '水相复分解', reactionClass: 'ionic_precipitation', deltaGKjMol: -90, cond,
        });
      }
    }
  }

  // === 9b. 通用金属氢氧化物 + 强酸完全中和 (M(OH)n + n HCl -> MCln + n H2O) ===
  if (hcl) {
    const OH_METALS = new Set([3, 4, 11, 12, 13, 19, 20, 24, 25, 26, 27, 28, 29, 30, 38, 56]);
    const mohNode = selectedNodes.find((n) => {
      if (n.id === hcl.id) return false;
      const ms = n.graph.atoms.filter((a) => OH_METALS.has(a.atomic_num));
      const os = n.graph.atoms.filter((a) => a.atomic_num === 8);
      return ms.length === 1 && os.length >= 2 && os.length <= 3 && ms.length + os.length === n.graph.atoms.length;
    });
    if (mohNode) {
      const mZ = mohNode.graph.atoms.find((a) => OH_METALS.has(a.atomic_num))!.atomic_num;
      const val = mohNode.graph.atoms.filter((a) => a.atomic_num === 8).length;
      const salt = gMetalHalide(mZ, val, 17);
      const sf = computeSummary(salt).formula;
      return buildBalancedResult({
        reactantNodes: [mohNode, hcl],
        products: [{ title: sf, graph: salt }, { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' }],
        title: `氢氧化物强酸中和（${mohNode.title} + HCl → ${sf} + H₂O）`,
        summary: '金属氢氧化物与强酸完全中和生成水溶性金属氯化物与水（不驻留半质子化中间体）。',
        stepLabel: '酸碱中和', reagentsText: '强酸中和', reactionClass: 'acid_base', deltaGKjMol: -68, cond,
      });
    }
  }

  // === 9c. 通用过渡金属离子 + 硫氰酸根 (SCN-) 配位显色 ===
  const scnNode = selectedNodes.find((n) => /^(CKNS|CNNaS)$/.test(computeSummary(n.graph).formula));
  const tmNode = scnNode ? selectedNodes.find((n) => n.id !== scnNode.id && n.graph.atoms.some((a) => a.atomic_num === 26 || a.atomic_num === 27) && n.graph.atoms.filter((a) => a.atomic_num === 17).length >= 2) : undefined;
  if (scnNode && tmNode && (cond.solvent === 'water' || isAqueousMedium(resolveMediumState(tmNode)))) {
    const mZ = tmNode.graph.atoms.find((a) => a.atomic_num === 26 || a.atomic_num === 27)!.atomic_num;
    const val = tmNode.graph.atoms.filter((a) => a.atomic_num === 17).length;
    const atoms: AtomInit[] = [{ id: 1, z: mZ, x: 0, y: 0, fc: val }];
    const bonds: BondInit[] = [];
    for (let i = 0; i < val; i++) {
      const ang = (i * 2 * Math.PI) / val - Math.PI / 2;
      const b = 2 + i * 3;
      atoms.push(
        { id: b, z: 16, x: Math.cos(ang) * 44, y: Math.sin(ang) * 44, fc: -1, lp: 3 },
        { id: b + 1, z: 6, x: Math.cos(ang) * 78, y: Math.sin(ang) * 78 },
        { id: b + 2, z: 7, x: Math.cos(ang) * 112, y: Math.sin(ang) * 112, lp: 1 },
      );
      bonds.push({ from: b, to: b + 1, order: 1 }, { from: b + 1, to: b + 2, order: 3 });
    }
    const prod = mkGraph(`gr-tm-scn-${mZ}-${val}`, atoms, bonds);
    const alkZ = computeSummary(scnNode.graph).formula === 'CKNS' ? 19 : 11;
    const pf = mZ === 26 && val === 3 ? '硫氰酸铁 (Fe(SCN)₃)' : `${computeSummary(prod).formula}`;
    return buildBalancedResult({
      reactantNodes: [tmNode, scnNode],
      products: [{ title: pf, graph: prod }, { title: alkZ === 19 ? '氯化钾' : '氯化钠', graph: gMetalHalide(alkZ, 1, 17), spinLabel: '副产物' }],
      title: `过渡金属配位显色（${tmNode.title} + ${scnNode.title} → ${pf}）`,
      summary: '水相中过渡金属阳离子与拟卤素配体 SCN⁻ 快速配位结合生成特征硫氰酸配合物。',
      stepLabel: '配位络合', reagentsText: '水相配位', reactionClass: 'complexation', deltaGKjMol: -18, cond,
    });
  }

  // === 10. 活泼金属 + 卤素单质化合  // === 10. 活泼金属 + 卤素单质化合 / FeCl2 + Cl2 -> FeCl3 ===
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
        stepLabel: '直接卤化',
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
        stepLabel: '氧化还原',
        reagentsText: 'ΔE° = +0.59 V',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -114,
        cond,
      });
    }
  }

  // === 11. 铜 + 浓/稀硝酸（由 Nernst 方程按实际 [H+]/[NO3-] 浓度与水活度分流 NO₂ vs NO） ===
  const cuNode = get('Cu');
  if (cuNode && hno3 && selectedNodes.length === 2) {
    const nernst = evaluateNernstAcidRedox('hno3_metal', hno3, cond.tempK, cond.solvent);
    const isDil = nernst.preferredProduct === 'NO';
    return buildBalancedResult({
      reactantNodes: [cuNode, hno3],
      products: [
        { title: '硝酸铜 (Cu(NO₃)₂)', graph: gMetalNitrate(29, 2) },
        isDil ? { title: '一氧化氮 (NO)', graph: gNO() } : { title: '二氧化氮 (NO₂)', graph: gNO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: isDil
        ? '铜与稀硝酸氧化还原（3 Cu + 8 HNO₃(稀) → 3 Cu(NO₃)₂ + 2 NO↑ + 4 H₂O）'
        : '铜与浓硝酸氧化还原（Cu + 4 HNO₃(浓) → Cu(NO₃)₂ + 2 NO₂↑ + 2 H₂O）',
      summary: isDil
        ? `${nernst.detail}。稀硝酸将 Cu 氧化为蓝色 Cu²⁺，自身还原为无色 NO 气体（遇空气迅速氧化为红棕色 NO₂）。`
        : `${nernst.detail}。浓硝酸作为强氧化剂将 Cu 氧化为蓝色 Cu²⁺，自身还原为红棕色 NO₂ 气体。`,
      stepLabel: '氧化还原',
      reagentsText: isDil ? '稀硝酸氧化还原' : '浓硝酸氧化还原',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: isDil ? -145 : -120,
      cond,
    });
  }

  // === 11b. 浓/稀硝酸氧化非金属单质及共价磷硫化物（P4S3 / P4 / P / S / C） ===
  if (hno3) {
    const isDiluteHno3 = /稀|dilute/i.test(hno3.title) && !/浓|conc|发烟/i.test(hno3.title);
    const p4s3Node = get('P4S3');
    const pNode = get('P4') ?? get('P');
    const sNode = get('S') ?? get('S8');
    const cNode = get('C');
    if (p4s3Node) {
      if (isDiluteHno3 && h2o) {
        return buildBalancedResult({
          reactantNodes: [p4s3Node, hno3, h2o],
          products: [
            { title: '磷酸 (H₃PO₄)', graph: gH3PO4() },
            { title: '硫酸 (H₂SO₄)', graph: gH2SO4() },
            { title: '一氧化氮', graph: gNO() },
          ],
          title: '稀硝酸氧化三硫化四磷（3 P₄S₃ + 38 HNO₃(稀) + 8 H₂O → 12 H₃PO₄ + 9 H₂SO₄ + 38 NO）',
          summary: '稀硝酸将三硫化四磷（P₄S₃）完全氧化为磷酸（H₃PO₄）与硫酸（H₂SO₄），自身还原为无色 NO 气体（遇空气迅速氧化为红棕色 NO₂）。',
          stepLabel: '氧化还原',
          reagentsText: '稀硝酸氧化还原',
          reactionClass: 'inorganic_redox_fast',
          deltaGKjMol: -3950,
          cond,
        });
      }
      return buildBalancedResult({
        reactantNodes: [p4s3Node, hno3],
        products: [
          { title: '磷酸 (H₃PO₄)', graph: gH3PO4() },
          { title: '硫酸 (H₂SO₄)', graph: gH2SO4() },
          { title: '二氧化氮', graph: gNO2() },
          { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
        ],
        title: '浓硝酸氧化三硫化四磷（P₄S₃ + 38 HNO₃(浓) → 4 H₃PO₄ + 3 H₂SO₄ + 38 NO₂ + 10 H₂O）',
        summary: '浓硝酸作为强氧化性酸将 P₄S₃ 中 P 与 S 彻底氧化至最高价含氧酸（H₃PO₄ + H₂SO₄，每摩尔 P₄S₃ 失 38e⁻），自身还原为大量红棕色 NO₂ 气体并伴随强烈放热。',
        stepLabel: '氧化还原',
        reagentsText: '浓硝酸氧化还原',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -4013,
        cond,
      });
    }
    if (pNode) {
      return buildBalancedResult({
        reactantNodes: [pNode, hno3],
        products: [
          { title: '磷酸 (H₃PO₄)', graph: gH3PO4() },
          { title: '二氧化氮', graph: gNO2() },
          { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
        ],
        title: `浓硝酸氧化单质磷（${computeSummary(pNode.graph).formula === 'P4' ? 'P₄ + 20 HNO₃(浓) → 4 H₃PO₄ + 20 NO₂ + 4 H₂O' : 'P + 5 HNO₃(浓) → H₃PO₄ + 5 NO₂ + H₂O'}）`,
        summary: '浓硝酸将单质磷彻底氧化为磷酸（H₃PO₄），自身还原为红棕色 NO₂ 气体。',
        stepLabel: '氧化还原',
        reagentsText: '浓硝酸氧化还原',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -640,
        cond,
      });
    }
    if (sNode) {
      return buildBalancedResult({
        reactantNodes: [sNode, hno3],
        products: [
          { title: '硫酸 (H₂SO₄)', graph: gH2SO4() },
          { title: '二氧化氮', graph: gNO2() },
          { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
        ],
        title: '浓硝酸氧化单质硫（S + 6 HNO₃(浓) → H₂SO₄ + 6 NO₂ + 2 H₂O）',
        summary: '浓硝酸加热下将单质硫氧化至 +6 价硫酸，自身还原为红棕色 NO₂ 气体。',
        stepLabel: '氧化还原',
        reagentsText: '浓硝酸氧化还原',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -510,
        cond,
      });
    }
    if (cNode) {
      return buildBalancedResult({
        reactantNodes: [cNode, hno3],
        products: [
          { title: '二氧化碳', graph: gCO2() },
          { title: '二氧化氮', graph: gNO2() },
          { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
        ],
        title: '浓硝酸氧化碳单质（C + 4 HNO₃(浓) → CO₂ + 4 NO₂ + 2 H₂O）',
        summary: '热浓硝酸将碳单质氧化为 CO₂，自身还原为红棕色 NO₂ 气体。',
        stepLabel: '氧化还原',
        reagentsText: '热浓硝酸氧化还原',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -390,
        cond,
      });
    }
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
      stepLabel: '歧化反应',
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
      stepLabel: '歧化反应',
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
        { title: '单质硫', graph: gSulfur() },
      ],
      title: `卤素氧化硫化氢（H₂S + ${hal.title} → 2 HX + S）`,
      summary: '卤素单质将 H₂S 中 S(−2) 氧化为单质硫淡黄色沉淀，自身还原为卤化氢。',
      stepLabel: '非金属置换',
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
        { title: '单质硫', graph: gSulfur() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '二氧化硫与硫化氢归中反应（SO₂ + 2 H₂S → 3 S + 2 H₂O）',
      summary: 'S(+4) 与 S(−2) 发生经典归中氧化还原，析出淡黄色单质硫与水（Claus 脱硫原理）。',
      stepLabel: '归中反应',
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
      stepLabel: '直接氧化',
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
        { title: '一氧化氮', graph: gNO() },
      ],
      title: '二氧化氮与水歧化（3 NO₂ + H₂O → 2 HNO₃ + NO）',
      summary: 'N(+4) 发生歧化生成 N(+5) 硝酸与 N(+2) 一氧化氮（工业吸收制硝酸步骤）。',
      stepLabel: '歧化反应',
      reagentsText: '歧化制硝酸',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -40,
      cond,
    });
  }

  // === 13. 铵盐 + 强碱 -> NH3 + H2O + 盐 ===
  const nh4cl = get('ClH4N');
  if (nh4cl && (naoh || koh)) {
    const alk = (naoh ?? koh)!;
    const mz = naoh ? 11 : 19;
    return buildBalancedResult({
      reactantNodes: [nh4cl, alk],
      products: [
        { title: '氨气', graph: gNH3() },
        { title: mz === 11 ? '氯化钠 (NaCl)' : '氯化钾 (KCl)', graph: gMetalHalide(mz, 1, 17) },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `铵盐与强碱制氨（NH₄Cl + ${alk.title} → NH₃ + H₂O + 氯化物）`,
      summary: 'OH⁻ 夺取 NH₄⁺ 质子生成弱碱一水合氨，加热下逸出刺激性 NH₃ 气体。',
      stepLabel: '复分解反应',
      reagentsText: cond.tempK >= 330 ? '加热脱质子制氨' : '酸碱质子转移',
      reactionClass: 'acid_base',
      deltaGKjMol: -28,
      cond,
    });
  }

  // === 14. 硅酸盐 + 强酸 / SiO2 + 无水 HF vs HF 水溶液 / 无水 HF + SbF5 超强酸 / Fe + HF ===
  const sio2 = get('O2Si');
  const gH2SiF6 = () =>
    mkGraph(
      'gr-h2sif6',
      [
        { id: 1, z: 14, x: 0, y: 0, fc: -2 },
        { id: 2, z: 9, x: 0, y: -44, lp: 3 },
        { id: 3, z: 9, x: 38, y: -22, lp: 3 },
        { id: 4, z: 9, x: 38, y: 22, lp: 3 },
        { id: 5, z: 9, x: 0, y: 44, lp: 3 },
        { id: 6, z: 9, x: -38, y: 22, lp: 3 },
        { id: 7, z: 9, x: -38, y: -22, lp: 3 },
        { id: 8, z: 1, x: -76, y: -24, fc: 1 },
        { id: 9, z: 1, x: 76, y: -24, fc: 1 },
      ],
      [
        { from: 1, to: 2, order: 1 },
        { from: 1, to: 3, order: 1 },
        { from: 1, to: 4, order: 1 },
        { from: 1, to: 5, order: 1 },
        { from: 1, to: 6, order: 1 },
        { from: 1, to: 7, order: 1 },
      ]
    );
  if (sio2 && hf) {
    const hfMs = resolveMediumState(hf, cond.solvent);
    const useAqComplex = isAqueousMedium(hfMs);
    if (useAqComplex) {
      return buildBalancedResult({
        reactantNodes: [sio2, hf],
        products: [
          { title: '氟硅酸 (H₂SiF₆)', graph: gH2SiF6() },
          { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
        ],
        explicitCoeffs: { reactantCoeffs: [1, 6], productCoeffs: [1, 2] },
        title: '氢氟酸水溶液刻蚀二氧化硅（SiO₂ + 6 HF(aq) → H₂SiF₆ + 2 H₂O）',
        summary: '在氢氟酸水溶液中，高键能 Si–F 键驱动玻璃/石英溶解，初生 SiF₄ 迅速与过量 HF 络合生成水溶性强酸氟硅酸（H₂SiF₆）。',
        stepLabel: '酸碱络合',
        reagentsText: 'HF 水溶液刻蚀',
        reactionClass: 'acid_base',
        deltaGKjMol: -138,
        cond,
      });
    }
    return buildBalancedResult({
      reactantNodes: [sio2, hf],
      products: [
        { title: '四氟化硅 (SiF₄)', graph: gSiF4() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '无水氟化氢刻蚀二氧化硅（SiO₂ + 4 HF(无水) → SiF₄↑ + 2 H₂O）',
      summary: '无水/气态 HF（H₀ ≈ -11）中缺少液态水络合介质，高键能 Si–F 键驱动生成挥发性四氟化硅气体 SiF₄↑ 与水。',
      stepLabel: '无水刻蚀',
      reagentsText: '无水 HF 气相/液相刻蚀',
      reactionClass: 'acid_base',
      deltaGKjMol: -105,
      cond,
    });
  }
  const sbf5 = get('F5Sb');
  if (sbf5 && hf && selectedNodes.length === 2) {
    const hfMs = resolveMediumState(hf, cond.solvent);
    if (isAnhydrousNeat(hfMs)) {
      const gFluoroantimonic = mkGraph(
        'gr-hsbf6',
        [
          { id: 1, z: 51, x: 26, y: 0, fc: -1 },
          { id: 2, z: 9, x: 26, y: -44, lp: 3 },
          { id: 3, z: 9, x: 64, y: -22, lp: 3 },
          { id: 4, z: 9, x: 64, y: 22, lp: 3 },
          { id: 5, z: 9, x: 26, y: 44, lp: 3 },
          { id: 6, z: 9, x: -12, y: 22, lp: 3 },
          { id: 7, z: 9, x: -12, y: -22, lp: 3 },
          { id: 8, z: 9, x: -64, y: 0, fc: 1, ih: 2, lp: 2 },
        ],
        [
          { from: 1, to: 2, order: 1 },
          { from: 1, to: 3, order: 1 },
          { from: 1, to: 4, order: 1 },
          { from: 1, to: 5, order: 1 },
          { from: 1, to: 6, order: 1 },
          { from: 1, to: 7, order: 1 },
        ]
      );
      return buildBalancedResult({
        reactantNodes: [hf, sbf5],
        products: [{ title: '氟锑酸 ([H₂F]⁺[SbF₆]⁻)', graph: gFluoroantimonic, spinLabel: '超强酸 H₀ ≈ -28' }],
        explicitCoeffs: { reactantCoeffs: [2, 1], productCoeffs: [1] },
        title: '无水 HF 与五氟化锑构筑氟锑酸超强酸（2 HF(无水) + SbF₅ → [H₂F]⁺[SbF₆]⁻）',
        summary: '强路易斯酸 SbF₅ 夺取无水 HF（H₀ ≈ -11）中的 F⁻ 形成极弱配位阴离子 [SbF₆]⁻，使体系 Hammett 酸度飙升至 H₀ ≈ -28（可质子化烷烃）。',
        stepLabel: '超强酸络合',
        reagentsText: '无水 HF / SbF₅',
        reactionClass: 'acid_base',
        deltaGKjMol: -92,
        cond,
      });
    }
  }
  const feForHf = get('Fe');
  if (feForHf && hf && selectedNodes.length === 2) {
    const hfMs = resolveMediumState(hf, cond.solvent);
    if (isAnhydrousNeat(hfMs) && cond.tempK < 338) {
      return {
        matched: false,
        title: '无水 HF 对铁/碳钢表面钝化（无体相溶解）',
        summary: '常温无水氟化氢（a_w = 0, H₀ ≈ -11）在铁/碳钢表面迅速形成致密不溶的 FeF₂/FeF₃ 钝化膜，因此工业上可用碳钢储罐储运无水 HF（一旦混水变为氢氟酸水溶液则立即发生剧烈腐蚀并放出 H₂↑）。',
        newNodes: [],
        newEdges: [],
      };
    }
    const gFeF2 = mkGraph(
      'gr-fef2',
      [
        { id: 1, z: 26, x: 0, y: 0, fc: 2 },
        { id: 2, z: 9, x: -56, y: 0, fc: -1, lp: 4 },
        { id: 3, z: 9, x: 56, y: 0, fc: -1, lp: 4 },
      ],
      []
    );
    const gH2Gas = mkGraph(
      'gr-h2-hf',
      [
        { id: 1, z: 1, x: -16, y: 0 },
        { id: 2, z: 1, x: 16, y: 0 },
      ],
      [{ from: 1, to: 2, order: 1 }]
    );
    return buildBalancedResult({
      reactantNodes: [feForHf, hf],
      products: [
        { title: '氟化亚铁 (FeF₂)', graph: gFeF2 },
        { title: '氢气 (H₂)', graph: gH2Gas },
      ],
      explicitCoeffs: { reactantCoeffs: [1, 2], productCoeffs: [1, 1] },
      title: '铁与氢氟酸水溶液腐蚀置换（Fe + 2 HF(aq) → FeF₂ + H₂↑）',
      summary: '水相氢氟酸破坏金属表面氟化物钝化膜，与单质铁发生置换腐蚀生成 FeF₂ 并放出氢气。',
      stepLabel: '水相酸蚀',
      reagentsText: 'HF(aq) 置换',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -85,
      cond,
    });
  }
  const na2sio3 = get('Na2O3Si');
  if (na2sio3 && hcl) {
    return buildBalancedResult({
      reactantNodes: [na2sio3, hcl],
      products: [
        { title: '硅酸凝胶', graph: gH2SiO3() },
        { title: '氯化钠 (NaCl)', graph: gMetalHalide(11, 1, 17), spinLabel: '副产物' },
      ],
      title: '强酸制弱酸：硅酸钠与盐酸（Na₂SiO₃ + 2 HCl → H₂SiO₃ + 2 NaCl）',
      summary: '强酸 HCl 将弱酸硅酸从硅酸钠溶液中置换出来，形成白色胶状 H₂SiO₃ 沉淀。',
      stepLabel: '复分解沉淀',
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
        { title: '二氧化碳', graph: gCO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '碳酸钙与盐酸完全酸化放气（CaCO₃ + 2 HCl → CaCl₂ + CO₂ + H₂O）',
      summary: '足量盐酸将碳酸钙完全质子化，碳酸迅速分解放出 CO₂ 气体。',
      stepLabel: '复分解反应',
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
        { title: '二氧化硫', graph: gSO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '亚硫酸钠与硫酸制 SO₂（Na₂SO₃ + H₂SO₄ → Na₂SO₄ + SO₂ + H₂O）',
      summary: '强酸制弱酸生成不稳定的亚硫酸，随即分解放出 SO₂ 气体。',
      stepLabel: '复分解反应',
      reagentsText: '强酸制弱酸',
      reactionClass: 'acid_base',
      deltaGKjMol: -38,
      cond,
    });
  }
  // 金属硫化物正盐（Na2S / K2S 等）+ 强酸（HCl / H2SO4）→ 金属盐 + 剧毒 H2S↑（足量完全质子化，不拦截并附剧毒提醒）
  const sulfideSalt = selectedNodes.find((n) => {
    const f = computeSummary(n.graph).formula;
    return f === 'Na2S' || f === 'K2S';
  });
  if (sulfideSalt && (hcl || h2so4) && selectedNodes.length === 2) {
    const acid = (hcl ?? h2so4)!;
    const sf = computeSummary(sulfideSalt.graph).formula;
    const mz = sf === 'K2S' ? 19 : 11;
    const mZh = mz === 19 ? '钾' : '钠';
    const mSym = mz === 19 ? 'K' : 'Na';
    const gH2sProd = mkGraph('gr-h2s-acid', [{ id: 1, z: 16, x: 0, y: 0, ih: 2, lp: 2 }], []);
    const saltProd = hcl
      ? { title: `氯化${mZh} (${mSym}Cl)`, graph: gMetalHalide(mz, 1, 17) }
      : { title: `硫酸${mZh} (${mSym}₂SO₄)`, graph: gMetalSulfate(mz, 1) };
    const resSulfide = buildBalancedResult({
      reactantNodes: [sulfideSalt, acid],
      products: [
        saltProd,
        { title: '硫化氢 (H₂S)', graph: gH2sProd },
      ],
      title: hcl
        ? `硫化物与强酸复分解（${mSym}₂S + 2 HCl → 2 ${mSym}Cl + H₂S↑）`
        : `硫化物与强酸复分解（${mSym}₂S + H₂SO₄ → ${mSym}₂SO₄ + H₂S↑）`,
      summary: `强酸将二元弱酸根 S²⁻ 完全质子化生成剧毒、有臭鸡蛋气味的硫化氢气体（H₂S↑）及相应${mZh}盐。`,
      stepLabel: '强酸制弱酸',
      reagentsText: '完全质子化产气',
      reactionClass: 'acid_base',
      deltaGKjMol: -56,
      cond,
    });
    if (resSulfide) {
      resSulfide.safetyWarning =
        '极高危剧毒气体警告：硫化物正盐遇强酸会迅速逸出剧毒且易燃的硫化氢气体（H₂S↑，高浓度可瞬间麻痹嗅觉并致人窒息死亡），必须在高效通风橱中操作并配备碱液吸收装置！';
      return resSulfide;
    }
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
        { title: '单质硫', graph: gSulfur() },
        { title: '二氧化硫', graph: gSO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      explicitCoeffs: h2so4
        ? { reactantCoeffs: [1, 1], productCoeffs: [1, 1, 1, 1] }
        : { reactantCoeffs: [1, 2], productCoeffs: [2, 1, 1, 1] },
      title: `硫代硫酸钠酸化歧化（Na₂S₂O₃ + ${acid.title} → 盐 + S + SO₂ + H₂O）`,
      summary: '酸性介质下硫代硫酸根（S₂O₃²⁻）迅速歧化析出淡黄色单质硫浑浊并放出刺激性 SO₂ 气体。',
      stepLabel: '歧化反应',
      reagentsText: '酸性歧化',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -48,
      cond,
    });
  }

  // === 12b. 补齐高中/大学常见无机通则：CO2+H2O、SO2+强碱、H2S+强氧化酸、两性金属Zn+强碱、Br2+H2O ===
  const co2Node = get('CO2');
  const so2Node = get('O2S');
  const h2sNode = get('H2S');
  const br2Node = get('Br2');
  const znNode = get('Zn');
  if (co2Node && h2o && selectedNodes.length === 2) {
    const gH2CO3 = mkGraph('gr-h2co3', [
      { id: 1, z: 6, x: 0, y: 0 },
      { id: 2, z: 8, x: 0, y: -42, lp: 2 },
      { id: 3, z: 8, x: -38, y: 24, ih: 1, lp: 2 },
      { id: 4, z: 8, x: 38, y: 24, ih: 1, lp: 2 },
    ], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }]);
    return buildBalancedResult({
      reactantNodes: [co2Node, h2o],
      products: [{ title: '碳酸 (H₂CO₃)', graph: gH2CO3 }],
      title: '二氧化碳水合（CO₂ + H₂O ⇌ H₂CO₃）',
      summary: 'CO₂ 溶于水部分水合生成弱酸碳酸（H₂CO₃），呈可逆平衡。',
      stepLabel: '水合反应',
      reagentsText: '可逆水合',
      reactionClass: 'acid_base',
      deltaGKjMol: -2,
      cond,
    });
  }
  if (so2Node && (naoh || koh) && selectedNodes.length === 2) {
    const alk = (naoh ?? koh)!;
    const mZ = naoh ? 11 : 19;
    const mSym = naoh ? 'Na' : 'K';
    const gSulfite = mkGraph(`gr-m2so3-${mZ}`, [
      { id: 1, z: mZ, x: -80, y: 0, fc: 1 },
      { id: 2, z: mZ, x: 80, y: 0, fc: 1 },
      { id: 3, z: 16, x: 0, y: 0, lp: 1 },
      { id: 4, z: 8, x: 0, y: -42, lp: 2 },
      { id: 5, z: 8, x: -36, y: 24, fc: -1, lp: 3 },
      { id: 6, z: 8, x: 36, y: 24, fc: -1, lp: 3 },
    ], [{ from: 3, to: 4, order: 2 }, { from: 3, to: 5, order: 1 }, { from: 3, to: 6, order: 1 }]);
    return buildBalancedResult({
      reactantNodes: [so2Node, alk],
      products: [
        { title: `亚硫酸${naoh ? '钠' : '钾'} (${mSym}₂SO₃)`, graph: gSulfite },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `二氧化硫与强碱中和（SO₂ + 2 ${mSym}OH → ${mSym}₂SO₃ + H₂O）`,
      summary: '酸性氧化物 SO₂ 被强碱吸收生成亚硫酸盐与水（SO₂ 过量则进一步生成亚硫酸氢盐）。',
      stepLabel: '酸碱中和',
      reagentsText: '酸碱中和',
      reactionClass: 'acid_base',
      deltaGKjMol: -88,
      cond,
    });
  }
  if (h2sNode && h2so4 && /浓|conc|发烟/i.test(h2so4.title) && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [h2sNode, h2so4],
      products: [
        { title: '单质硫', graph: gSulfur() },
        { title: '二氧化硫', graph: gSO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      explicitCoeffs: { reactantCoeffs: [1, 1], productCoeffs: [1, 1, 2] },
      title: '浓硫酸氧化硫化氢（H₂S + H₂SO₄(浓) → S + SO₂ + 2 H₂O）',
      summary: '浓硫酸将强还原性 H₂S 氧化为单质硫，自身还原为 SO₂（因此不能用浓硫酸干燥 H₂S）。',
      stepLabel: '氧化还原',
      reagentsText: '浓硫酸氧化还原',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -112,
      cond,
    });
  }
  if (h2sNode && hno3 && selectedNodes.length === 2) {
    const isDil = /稀|dilute/i.test(hno3.title) && !/浓|conc/i.test(hno3.title);
    return buildBalancedResult({
      reactantNodes: [h2sNode, hno3],
      products: [
        { title: '单质硫', graph: gSulfur() },
        isDil
          ? { title: '一氧化氮', graph: gNO() }
          : { title: '二氧化氮', graph: gNO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: isDil
        ? '稀硝酸氧化硫化氢（3 H₂S + 2 HNO₃(稀) → 3 S + 2 NO + 4 H₂O）'
        : '浓硝酸氧化硫化氢（H₂S + 2 HNO₃(浓) → S + 2 NO₂ + 2 H₂O）',
      summary: '硝酸将 H₂S 氧化析出单质硫，自身还原为氮氧化物气体。',
      stepLabel: '氧化还原',
      reagentsText: isDil ? '稀硝酸氧化还原' : '浓硝酸氧化还原',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -210,
      cond,
    });
  }
  if (znNode && (naoh || koh) && selectedNodes.length === 2) {
    const alk = (naoh ?? koh)!;
    const mZ = naoh ? 11 : 19;
    const mSym = naoh ? 'Na' : 'K';
    const gZincate = mkGraph(`gr-m2zno2-${mZ}`, [
      { id: 1, z: mZ, x: -72, y: 0, fc: 1 },
      { id: 2, z: mZ, x: 72, y: 0, fc: 1 },
      { id: 3, z: 30, x: 0, y: 0 },
      { id: 4, z: 8, x: -34, y: 0, fc: -1, lp: 3 },
      { id: 5, z: 8, x: 34, y: 0, fc: -1, lp: 3 },
    ], [{ from: 3, to: 4, order: 1 }, { from: 3, to: 5, order: 1 }]);
    const gH2 = mkGraph('gr-h2-zn', [{ id: 1, z: 1, x: -16, y: 0 }, { id: 2, z: 1, x: 16, y: 0 }], [{ from: 1, to: 2, order: 1 }]);
    return buildBalancedResult({
      reactantNodes: [znNode, alk],
      products: [
        { title: `锌酸${naoh ? '钠' : '钾'} (${mSym}₂ZnO₂)`, graph: gZincate },
        { title: '氢气', graph: gH2 },
      ],
      title: `两性金属锌与强碱反应（Zn + 2 ${mSym}OH → ${mSym}₂ZnO₂ + H₂）`,
      summary: '两性金属锌溶于强碱溶液（水相生成四羟基合锌酸盐 [Zn(OH)₄]²⁻）并放出氢气。',
      stepLabel: '氧化还原',
      reagentsText: '两性金属碱溶',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -78,
      cond,
    });
  }
  if (br2Node && h2o && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [br2Node, h2o],
      products: [
        { title: '氢溴酸 (HBr)', graph: gHX(35) },
        { title: '次溴酸 (HBrO)', graph: gHXO(35) },
      ],
      title: '溴水歧化反应（Br₂ + H₂O ⇌ HBr + HBrO）',
      summary: '液溴溶于水发生可逆歧化，生成氢溴酸与次溴酸。',
      stepLabel: '歧化反应',
      reagentsText: 'Br₂(aq) 歧化',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -12,
      cond,
    });
  }

  // === 12c. 高频高中无机核心反应：硫化物/碳化物氧化还原、Fe3O4 酸溶与铝热、完全水解、明矾/双水解、铁盐/高锰酸钾氧化还原 ===
  const gH2 = () => mkGraph('gr-h2-hs', [{ id: 1, z: 1, x: -16, y: 0 }, { id: 2, z: 1, x: 16, y: 0 }], [{ from: 1, to: 2, order: 1 }]);
  const gCl2 = () => mkGraph('gr-cl2-hs', [{ id: 1, z: 17, x: -24, y: 0, lp: 3 }, { id: 2, z: 17, x: 24, y: 0, lp: 3 }], [{ from: 1, to: 2, order: 1 }]);
  const gI2 = () => mkGraph('gr-i2-hs', [{ id: 1, z: 53, x: -26, y: 0, lp: 3 }, { id: 2, z: 53, x: 26, y: 0, lp: 3 }], [{ from: 1, to: 2, order: 1 }]);
  const gH2S = () => mkGraph('gr-h2s-hs', [{ id: 1, z: 16, x: 0, y: 0, ih: 2, lp: 2 }], []);
  const gCH4 = () => mkGraph('gr-ch4-hs', [{ id: 1, z: 6, x: 0, y: 0, ih: 4 }], []);
  const gMetal = (z: number) => mkGraph(`gr-metal-${z}`, [{ id: 1, z, x: 0, y: 0 }], []);
  const gH3AsO4 = () => mkGraph('gr-h3aso4', [
    { id: 1, z: 33, x: 0, y: 0 },
    { id: 2, z: 8, x: 0, y: -44, lp: 2 },
    { id: 3, z: 8, x: -42, y: 18, ih: 1, lp: 2 },
    { id: 4, z: 8, x: 42, y: 18, ih: 1, lp: 2 },
    { id: 5, z: 8, x: 0, y: 46, ih: 1, lp: 2 },
  ], [{ from: 1, to: 2, order: 2 }, { from: 1, to: 3, order: 1 }, { from: 1, to: 4, order: 1 }, { from: 1, to: 5, order: 1 }]);
  const gSesquioxide = (z: number) => mkGraph(`gr-m2o3-${z}`, [
    { id: 1, z, x: -42, y: 0 },
    { id: 2, z, x: 42, y: 0 },
    { id: 3, z: 8, x: 0, y: 0, lp: 2 },
    { id: 4, z: 8, x: -78, y: -22, lp: 2 },
    { id: 5, z: 8, x: 78, y: -22, lp: 2 },
  ], [
    { from: 1, to: 3, order: 1 }, { from: 2, to: 3, order: 1 },
    { from: 1, to: 4, order: 2 }, { from: 2, to: 5, order: 2 },
  ]);
  const gFe2SO4_3 = () => mkGraph('gr-fe2so4-3', [
    { id: 1, z: 26, x: -90, y: -40, fc: 3 },
    { id: 2, z: 26, x: 90, y: -40, fc: 3 },
    // 3x SO4^2-
    { id: 3, z: 16, x: -80, y: 40 }, { id: 4, z: 8, x: -104, y: 16, lp: 2 }, { id: 5, z: 8, x: -56, y: 16, lp: 2 }, { id: 6, z: 8, x: -104, y: 64, fc: -1, lp: 3 }, { id: 7, z: 8, x: -56, y: 64, fc: -1, lp: 3 },
    { id: 8, z: 16, x: 0, y: 40 }, { id: 9, z: 8, x: -24, y: 16, lp: 2 }, { id: 10, z: 8, x: 24, y: 16, lp: 2 }, { id: 11, z: 8, x: -24, y: 64, fc: -1, lp: 3 }, { id: 12, z: 8, x: 24, y: 64, fc: -1, lp: 3 },
    { id: 13, z: 16, x: 80, y: 40 }, { id: 14, z: 8, x: 56, y: 16, lp: 2 }, { id: 15, z: 8, x: 104, y: 16, lp: 2 }, { id: 16, z: 8, x: 56, y: 64, fc: -1, lp: 3 }, { id: 17, z: 8, x: 104, y: 64, fc: -1, lp: 3 },
  ], [
    { from: 3, to: 4, order: 2 }, { from: 3, to: 5, order: 2 }, { from: 3, to: 6, order: 1 }, { from: 3, to: 7, order: 1 },
    { from: 8, to: 9, order: 2 }, { from: 8, to: 10, order: 2 }, { from: 8, to: 11, order: 1 }, { from: 8, to: 12, order: 1 },
    { from: 13, to: 14, order: 2 }, { from: 13, to: 15, order: 2 }, { from: 13, to: 16, order: 1 }, { from: 13, to: 17, order: 1 },
  ]);

  const as2s3Node = get('As2S3');
  const cu2sNode = get('Cu2S');
  const fes2Node = get('FeS2');
  const fe3cNode = get('CFe3');
  const fe3o4Node = get('Fe3O4');
  const fe2o3Node = get('Fe2O3');
  const mno2Node = get('MnO2');
  const cr2o3Node = get('Cr2O3');
  const alNode = get('Al');
  const o2HsNode = get('O2');
  const mg3n2Node = get('Mg3N2');
  const al2s3Node = get('Al2S3');
  const al4c3Node = get('C3Al4', 'Al4C3');
  const nahNode = get('HNa');
  const khNode = get('HK');
  const cah2Node = get('CaH2');
  const alumNode = get('AlKO8S2');
  const alcl3Node = get('AlCl3');
  const fecl3Node = get('Cl3Fe');
  const na2co3Node = get('CNa2O3');
  const nahco3Node = get('CHNaO3');
  const naalo2Node = get('AlNaO2');
  const na2sNode = get('Na2S');
  const cuHsNode = get('Cu');
  const feNode = get('Fe');
  const kiNode = get('IK');
  const kmno4Node = get('KMnO4');
  const k2cr2o7Node = get('Cr2K2O7');

  // 12c-1: As2S3 + 浓/稀 HNO3
  if (as2s3Node && hno3 && selectedNodes.length === 2) {
    const isDil = /稀|dilute/i.test(hno3.title) && !/浓|conc/i.test(hno3.title);
    return buildBalancedResult({
      reactantNodes: [as2s3Node, hno3],
      products: [
        { title: '砷酸 (H₃AsO₄)', graph: gH3AsO4() },
        { title: '硫酸 (H₂SO₄)', graph: gH2SO4() },
        isDil ? { title: '一氧化氮', graph: gNO() } : { title: '二氧化氮', graph: gNO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: isDil
        ? '稀硝酸氧化三硫化二砷（3 As₂S₃ + 28 HNO₃ + 4 H₂O → 6 H₃AsO₄ + 9 H₂SO₄ + 28 NO）'
        : '浓硝酸氧化三硫化二砷（As₂S₃ + 28 HNO₃(浓) → 2 H₃AsO₄ + 3 H₂SO₄ + 28 NO₂ + 8 H₂O）',
      summary: '强氧化性硝酸将 As₂S₃ 中的 As(+3) 与 S(-2) 彻底氧化为最高价含氧酸 H₃AsO₄ 与 H₂SO₄。',
      stepLabel: '氧化还原',
      reagentsText: isDil ? '稀硝酸氧化' : '浓硝酸氧化',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -380,
      cond,
    });
  }

  // 12c-2: Cu2S + 浓/稀 HNO3
  if (cu2sNode && hno3 && selectedNodes.length === 2) {
    const isDil = /稀|dilute/i.test(hno3.title) && !/浓|conc/i.test(hno3.title);
    return buildBalancedResult({
      reactantNodes: [cu2sNode, hno3],
      products: [
        { title: '硝酸铜 (Cu(NO₃)₂)', graph: gMetalNitrate(29, 2) },
        { title: '硫酸 (H₂SO₄)', graph: gH2SO4() },
        isDil ? { title: '一氧化氮', graph: gNO() } : { title: '二氧化氮', graph: gNO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: isDil
        ? '稀硝酸氧化硫化亚铜（3 Cu₂S + 22 HNO₃(稀) → 6 Cu(NO₃)₂ + 3 H₂SO₄ + 10 NO + 8 H₂O）'
        : '浓硝酸氧化硫化亚铜（Cu₂S + 14 HNO₃(浓) → 2 Cu(NO₃)₂ + H₂SO₄ + 10 NO₂ + 6 H₂O）',
      summary: '硝酸将 Cu₂S 中的 Cu(+1) 与 S(-2) 同步氧化为 Cu²⁺ 与 SO₄²⁻，自身还原为氮氧化物。',
      stepLabel: '氧化还原',
      reagentsText: isDil ? '稀硝酸氧化' : '浓硝酸氧化',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -320,
      cond,
    });
  }

  // 12c-3: FeS2 + O2 工业焙烧制硫酸
  if (fes2Node && o2HsNode && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [fes2Node, o2HsNode],
      products: [
        { title: '氧化铁 (Fe₂O₃)', graph: gSesquioxide(26) },
        { title: '二氧化硫', graph: gSO2() },
      ],
      title: '黄铁矿高温焙烧（4 FeS₂ + 11 O₂ → 2 Fe₂O₃ + 8 SO₂）',
      summary: '接触法制硫酸第一步：二硫化亚铁在空气中高温煅烧生成氧化铁红渣与 SO₂。',
      stepLabel: '焙烧氧化',
      reagentsText: '高温煅烧',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -828,
      cond,
    });
  }

  // 12c-4: Fe3C + 浓/稀 HNO3
  if (fe3cNode && hno3 && selectedNodes.length === 2) {
    const isDil = /稀|dilute/i.test(hno3.title) && !/浓|conc/i.test(hno3.title);
    return buildBalancedResult({
      reactantNodes: [fe3cNode, hno3],
      products: [
        { title: '硝酸铁 (Fe(NO₃)₃)', graph: gMetalNitrate(26, 3) },
        { title: '二氧化碳', graph: gCO2() },
        isDil ? { title: '一氧化氮', graph: gNO() } : { title: '二氧化氮', graph: gNO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: isDil
        ? '稀硝酸氧化碳化铁（3 Fe₃C + 40 HNO₃(稀) → 9 Fe(NO₃)₃ + 3 CO₂ + 13 NO + 20 H₂O）'
        : '浓硝酸氧化碳化铁（Fe₃C + 22 HNO₃(浓) → 3 Fe(NO₃)₃ + CO₂ + 13 NO₂ + 11 H₂O）',
      summary: '硝酸将碳化铁（渗碳体 Fe₃C）彻底氧化为 Fe³⁺ 与 CO₂ 气体。',
      stepLabel: '氧化还原',
      reagentsText: isDil ? '稀硝酸氧化' : '浓硝酸氧化',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -410,
      cond,
    });
  }

  // 12c-5: Fe3O4 + HCl / H2SO4（非氧化性酸溶解生成 Fe2+ + Fe3+）
  if (fe3o4Node && hcl && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [fe3o4Node, hcl],
      products: [
        { title: '氯化铁 (FeCl₃)', graph: gMetalHalide(26, 3, 17) },
        { title: '氯化亚铁 (FeCl₂)', graph: gMetalHalide(26, 2, 17) },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '四氧化三铁酸溶（Fe₃O₄ + 8 HCl → 2 FeCl₃ + FeCl₂ + 4 H₂O）',
      summary: '混合价态氧化物 Fe₃O₄（FeO·Fe₂O₃）溶于盐酸生成 2:1 的 FeCl₃ 与 FeCl₂ 混合溶液。',
      stepLabel: '酸碱中和',
      reagentsText: '酸溶反应',
      reactionClass: 'acid_base',
      deltaGKjMol: -118,
      cond,
    });
  }
  if (fe3o4Node && h2so4 && !/浓|conc|发烟/i.test(h2so4.title) && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [fe3o4Node, h2so4],
      products: [
        { title: '硫酸铁 (Fe₂(SO₄)₃)', graph: gFe2SO4_3() },
        { title: '硫酸亚铁 (FeSO₄)', graph: gMetalSulfate(26, 2) },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '四氧化三铁与稀硫酸反应（Fe₃O₄ + 4 H₂SO₄ → Fe₂(SO₄)₃ + FeSO₄ + 4 H₂O）',
      summary: 'Fe₃O₄ 溶于稀硫酸同时生成硫酸铁与硫酸亚铁。',
      stepLabel: '酸碱中和',
      reagentsText: '稀硫酸酸溶',
      reactionClass: 'acid_base',
      deltaGKjMol: -125,
      cond,
    });
  }

  // 12c-6: 经典铝热反应（Fe3O4 / Fe2O3 / MnO2 / Cr2O3 + Al）
  if (alNode && selectedNodes.length === 2) {
    const thermiteTarget =
      fe3o4Node ? { node: fe3o4Node, mZ: 26, mName: '铁', eq: '3 Fe₃O₄ + 8 Al → 9 Fe + 4 Al₂O₃' } :
      fe2o3Node ? { node: fe2o3Node, mZ: 26, mName: '铁', eq: 'Fe₂O₃ + 2 Al → 2 Fe + Al₂O₃' } :
      mno2Node ? { node: mno2Node, mZ: 25, mName: '锰', eq: '3 MnO₂ + 4 Al → 3 Mn + 2 Al₂O₃' } :
      cr2o3Node ? { node: cr2o3Node, mZ: 24, mName: '铬', eq: 'Cr₂O₃ + 2 Al → 2 Cr + Al₂O₃' } :
      null;
    if (thermiteTarget) {
      return buildBalancedResult({
        reactantNodes: [thermiteTarget.node, alNode],
        products: [
          { title: thermiteTarget.mName, graph: gMetal(thermiteTarget.mZ) },
          { title: '氧化铝 (Al₂O₃)', graph: gSesquioxide(13) },
        ],
        title: `铝热反应（${thermiteTarget.eq}）`,
        summary: '铝粉高温还原高熔点金属氧化物，剧烈放热冶炼单质金属。',
        stepLabel: '铝热反应',
        reagentsText: '高温引发',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -852,
        cond,
      });
    }
  }

  // 12c-7: 完全水解（Mg3N2 / Al2S3 / Al4C3 / NaH / KH / CaH2 + H2O）
  if (h2o && selectedNodes.length === 2) {
    if (mg3n2Node) {
      return buildBalancedResult({
        reactantNodes: [mg3n2Node, h2o],
        products: [
          { title: '氢氧化镁 (Mg(OH)₂)', graph: gMetalHydroxide(12, 2) },
          { title: '氨气', graph: gNH3() },
        ],
        title: '氮化镁完全水解（Mg₃N₂ + 6 H₂O → 3 Mg(OH)₂↓ + 2 NH₃↑）',
        summary: '离子型氮化物 Mg₃N₂ 遇水彻底水解生成 Mg(OH)₂ 沉淀与氨气。',
        stepLabel: '水解反应',
        reagentsText: '彻底水解',
        reactionClass: 'acid_base',
        deltaGKjMol: -320,
        cond,
      });
    }
    if (al2s3Node) {
      return buildBalancedResult({
        reactantNodes: [al2s3Node, h2o],
        products: [
          { title: '氢氧化铝 (Al(OH)₃)', graph: gMetalHydroxide(13, 3) },
          { title: '硫化氢', graph: gH2S() },
        ],
        title: '硫化铝完全水解（Al₂S₃ + 6 H₂O → 2 Al(OH)₃↓ + 3 H₂S↑）',
        summary: '硫化铝在水中不可逆双水解生成 Al(OH)₃ 胶体沉淀与 H₂S 气体（无法由湿法制得）。',
        stepLabel: '水解反应',
        reagentsText: '彻底水解',
        reactionClass: 'acid_base',
        deltaGKjMol: -260,
        cond,
      });
    }
    if (al4c3Node) {
      return buildBalancedResult({
        reactantNodes: [al4c3Node, h2o],
        products: [
          { title: '氢氧化铝 (Al(OH)₃)', graph: gMetalHydroxide(13, 3) },
          { title: '甲烷', graph: gCH4() },
        ],
        title: '碳化铝完全水解（Al₄C₃ + 12 H₂O → 4 Al(OH)₃↓ + 3 CH₄↑）',
        summary: '碳化铝遇水彻底水解生成氢氧化铝沉淀与甲烷气体。',
        stepLabel: '水解反应',
        reagentsText: '彻底水解',
        reactionClass: 'acid_base',
        deltaGKjMol: -410,
        cond,
      });
    }
    if (nahNode || khNode || cah2Node) {
      const hyd = (nahNode ?? khNode ?? cah2Node)!;
      const mZ = nahNode ? 11 : khNode ? 19 : 20;
      const val = cah2Node ? 2 : 1;
      const mName = nahNode ? '氢氧化钠 (NaOH)' : khNode ? '氢氧化钾 (KOH)' : '氢氧化钙 (Ca(OH)₂)';
      return buildBalancedResult({
        reactantNodes: [hyd, h2o],
        products: [
          { title: mName, graph: gMetalHydroxide(mZ, val) },
          { title: '氢气', graph: gH2() },
        ],
        title: `金属氢化物水解（${hyd.title} + H₂O → ${mName} + H₂↑）`,
        summary: '强还原性氢负离子 H⁻ 与水发生归中氧化还原，剧烈放出 H₂ 并生成强碱。',
        stepLabel: '氧化还原',
        reagentsText: '遇水剧烈放氢',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -145,
        cond,
      });
    }
  }

  // 12c-8: 明矾 KAl(SO4)2 + NaOH / Ba(OH)2
  if (alumNode && baoh2 && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [alumNode, baoh2],
      products: [
        { title: '硫酸钡 (BaSO₄)', graph: gMetalSulfate(56, 2) },
        { title: '氢氧化铝 (Al(OH)₃)', graph: gMetalHydroxide(13, 3) },
        { title: '硫酸钾 (K₂SO₄)', graph: gMetalSulfate(19, 1) },
      ],
      title: '明矾与氢氧化钡反应（2 KAl(SO₄)₂ + 3 Ba(OH)₂ → 3 BaSO₄↓ + 2 Al(OH)₃↓ + K₂SO₄）',
      summary: '按沉淀最大量（3:2 摩尔比）生成 BaSO₄ 与 Al(OH)₃ 双沉淀。',
      stepLabel: '复分解',
      reagentsText: '沉淀反应',
      reactionClass: 'acid_base',
      deltaGKjMol: -180,
      cond,
    });
  }
  if (alumNode && naoh && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [alumNode, naoh],
      products: [
        { title: '氢氧化铝 (Al(OH)₃)', graph: gMetalHydroxide(13, 3) },
        { title: '硫酸钠 (Na₂SO₄)', graph: gMetalSulfate(11, 1) },
        { title: '硫酸钾 (K₂SO₄)', graph: gMetalSulfate(19, 1) },
      ],
      title: '明矾与氢氧化钠反应（2 KAl(SO₄)₂ + 6 NaOH → 2 Al(OH)₃↓ + 3 Na₂SO₄ + K₂SO₄）',
      summary: '明矾溶液中的 Al³⁺ 与 OH⁻ 结合生成白色 Al(OH)₃ 胶状沉淀（过量 NaOH 时沉淀溶解为 NaAlO₂）。',
      stepLabel: '复分解',
      reagentsText: '碱沉淀',
      reactionClass: 'acid_base',
      deltaGKjMol: -135,
      cond,
    });
  }

  // 12c-9: 经典双水解（AlCl3 / FeCl3 + Na2CO3 / NaHCO3 / NaAlO2 / Na2S）
  if ((alcl3Node || fecl3Node) && selectedNodes.length === 2) {
    const mNode = (alcl3Node ?? fecl3Node)!;
    const mZ = alcl3Node ? 13 : 26;
    const mOhTitle = alcl3Node ? '氢氧化铝 (Al(OH)₃)' : '氢氧化铁 (Fe(OH)₃)';
    if (na2co3Node) {
      return buildBalancedResult({
        reactantNodes: [mNode, na2co3Node, { ...mNode, id: 'virtual-h2o', title: '水', graph: gH2O() }].slice(0, 2),
        products: [
          { title: mOhTitle, graph: gMetalHydroxide(mZ, 3) },
          { title: '二氧化碳', graph: gCO2() },
          { title: '氯化钠 (NaCl)', graph: gMetalHalide(11, 1, 17) },
        ],
        explicitCoeffs: { reactantCoeffs: [2, 3], productCoeffs: [2, 3, 6] },
        title: `${mNode.title}与碳酸钠双水解（2 MCl₃ + 3 Na₂CO₃ + 3 H₂O → 2 M(OH)₃↓ + 3 CO₂↑ + 6 NaCl）`,
        summary: '弱碱阳离子与 CO₃²⁻ 相互促进彻底双水解，析出氢氧化物沉淀并放出 CO₂。',
        stepLabel: '双水解',
        reagentsText: '水相双水解',
        reactionClass: 'acid_base',
        deltaGKjMol: -92,
        cond,
      });
    }
    if (nahco3Node) {
      return buildBalancedResult({
        reactantNodes: [mNode, nahco3Node],
        products: [
          { title: mOhTitle, graph: gMetalHydroxide(mZ, 3) },
          { title: '二氧化碳', graph: gCO2() },
          { title: '氯化钠 (NaCl)', graph: gMetalHalide(11, 1, 17) },
        ],
        title: `${mNode.title}与碳酸氢钠双水解（MCl₃ + 3 NaHCO₃ → M(OH)₃↓ + 3 CO₂↑ + 3 NaCl）`,
        summary: '泡沫灭火器核心原理：Al³⁺/Fe³⁺ 与 HCO₃⁻ 彻底双水解生成沉淀与大量 CO₂。',
        stepLabel: '双水解',
        reagentsText: '彻底双水解',
        reactionClass: 'acid_base',
        deltaGKjMol: -96,
        cond,
      });
    }
    if (alcl3Node && naalo2Node) {
      return buildBalancedResult({
        reactantNodes: [alcl3Node, naalo2Node],
        products: [
          { title: '氢氧化铝 (Al(OH)₃)', graph: gMetalHydroxide(13, 3) },
          { title: '氯化钠 (NaCl)', graph: gMetalHalide(11, 1, 17) },
        ],
        explicitCoeffs: { reactantCoeffs: [1, 3], productCoeffs: [4, 3] },
        title: '氯化铝与偏铝酸钠双水解（AlCl₃ + 3 NaAlO₂ + 6 H₂O → 4 Al(OH)₃↓ + 3 NaCl）',
        summary: 'Al³⁺ 与 AlO₂⁻ 发生归中双水解生成白色 Al(OH)₃ 沉淀。',
        stepLabel: '双水解',
        reagentsText: '水相双水解',
        reactionClass: 'acid_base',
        deltaGKjMol: -104,
        cond,
      });
    }
    if (alcl3Node && na2sNode) {
      return buildBalancedResult({
        reactantNodes: [alcl3Node, na2sNode],
        products: [
          { title: '氢氧化铝 (Al(OH)₃)', graph: gMetalHydroxide(13, 3) },
          { title: '硫化氢', graph: gH2S() },
          { title: '氯化钠 (NaCl)', graph: gMetalHalide(11, 1, 17) },
        ],
        explicitCoeffs: { reactantCoeffs: [2, 3], productCoeffs: [2, 3, 6] },
        title: '氯化铝与硫化钠双水解（2 AlCl₃ + 3 Na₂S + 6 H₂O → 2 Al(OH)₃↓ + 3 H₂S↑ + 6 NaCl）',
        summary: 'Al³⁺ 与 S²⁻ 在水溶液中彻底双水解生成氢氧化铝沉淀与 H₂S 气体。',
        stepLabel: '双水解',
        reagentsText: '水相双水解',
        reactionClass: 'acid_base',
        deltaGKjMol: -110,
        cond,
      });
    }
  }

  // 12c-10: FeCl3 氧化还原（+ Cu / Fe / KI / H2S）
  if (fecl3Node && selectedNodes.length === 2) {
    if (cuHsNode) {
      return buildBalancedResult({
        reactantNodes: [fecl3Node, cuHsNode],
        products: [
          { title: '氯化亚铁 (FeCl₂)', graph: gMetalHalide(26, 2, 17) },
          { title: '氯化铜 (CuCl₂)', graph: gMetalHalide(29, 2, 17) },
        ],
        title: '氯化铁腐蚀铜板（2 FeCl₃ + Cu → 2 FeCl₂ + CuCl₂）',
        summary: '印制电路板蚀刻反应：Fe³⁺ 将单质铜氧化为 Cu²⁺，自身还原为 Fe²⁺。',
        stepLabel: '氧化还原',
        reagentsText: '水相蚀刻',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -84,
        cond,
      });
    }
    if (feNode) {
      return buildBalancedResult({
        reactantNodes: [fecl3Node, feNode],
        products: [
          { title: '氯化亚铁 (FeCl₂)', graph: gMetalHalide(26, 2, 17) },
        ],
        title: '铁还原氯化铁（2 FeCl₃ + Fe → 3 FeCl₂）',
        summary: 'Fe³⁺ 与单质铁发生归中反应生成浅绿色 FeCl₂ 溶液。',
        stepLabel: '归中反应',
        reagentsText: '水相归中',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -115,
        cond,
      });
    }
    if (kiNode) {
      return buildBalancedResult({
        reactantNodes: [fecl3Node, kiNode],
        products: [
          { title: '氯化亚铁 (FeCl₂)', graph: gMetalHalide(26, 2, 17) },
          { title: '碘单质 (I₂)', graph: gI2() },
          { title: '氯化钾 (KCl)', graph: gMetalHalide(19, 1, 17) },
        ],
        title: '氯化铁氧化碘化钾（2 FeCl₃ + 2 KI → 2 FeCl₂ + I₂ + 2 KCl）',
        summary: '氧化性 Fe³⁺ > I₂，FeCl₃ 将 I⁻ 氧化析出碘单质。',
        stepLabel: '氧化还原',
        reagentsText: '水相氧化还原',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -46,
        cond,
      });
    }
    if (h2sNode) {
      return buildBalancedResult({
        reactantNodes: [fecl3Node, h2sNode],
        products: [
          { title: '氯化亚铁 (FeCl₂)', graph: gMetalHalide(26, 2, 17) },
          { title: '单质硫', graph: gSulfur() },
          { title: '氯化氢 (HCl)', graph: gHX(17) },
        ],
        title: '氯化铁氧化硫化氢（2 FeCl₃ + H₂S → 2 FeCl₂ + S↓ + 2 HCl）',
        summary: 'Fe³⁺ 将 H₂S 氧化析出淡黄色硫沉淀，自身还原为 Fe²⁺。',
        stepLabel: '氧化还原',
        reagentsText: '水相氧化还原',
        reactionClass: 'inorganic_redox_fast',
        deltaGKjMol: -120,
        cond,
      });
    }
  }

  // 12c-11: KMnO4 / K2Cr2O7 + 浓 HCl（实验室制 Cl2）
  if (kmno4Node && hcl && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [kmno4Node, hcl],
      products: [
        { title: '氯化钾 (KCl)', graph: gMetalHalide(19, 1, 17) },
        { title: '氯化锰 (MnCl₂)', graph: gMetalHalide(25, 2, 17) },
        { title: '氯气', graph: gCl2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '高锰酸钾与浓盐酸制氯气（2 KMnO₄ + 16 HCl(浓) → 2 KCl + 2 MnCl₂ + 5 Cl₂↑ + 8 H₂O）',
      summary: '常温下高锰酸钾强氧化浓盐酸即刻生成黄绿色氯气。',
      stepLabel: '氧化还原',
      reagentsText: '常温制氯气',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -290,
      cond,
    });
  }
  if (k2cr2o7Node && hcl && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [k2cr2o7Node, hcl],
      products: [
        { title: '氯化钾 (KCl)', graph: gMetalHalide(19, 1, 17) },
        { title: '氯化铬 (CrCl₃)', graph: gMetalHalide(24, 3, 17) },
        { title: '氯气', graph: gCl2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '重铬酸钾与浓盐酸制氯气（K₂Cr₂O₇ + 14 HCl(浓) → 2 KCl + 2 CrCl₃ + 3 Cl₂↑ + 7 H₂O）',
      summary: '重铬酸钾氧化浓盐酸生成氯气与绿色 CrCl₃ 溶液。',
      stepLabel: '氧化还原',
      reagentsText: '浓盐酸氧化',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -220,
      cond,
    });
  }

  // === 12d. 高中化学全册通用无机通则补全（两性铝碱、金属/卤素置换、浓酸氧化铜碳、漂白粉、铵盐制氨与分解、SiO2 碱溶、Mg+CO2）===
  const gAluminate = (alkaliZ: number) =>
    mkGraph(
      `gr-malo2-${alkaliZ}`,
      [
        { id: 1, z: alkaliZ, x: -72, y: 0, fc: 1 },
        { id: 2, z: 13, x: 0, y: 0 },
        { id: 3, z: 8, x: 42, y: -24, lp: 2 },
        { id: 4, z: 8, x: 42, y: 24, fc: -1, lp: 3 },
      ],
      [
        { from: 2, to: 3, order: 2 },
        { from: 2, to: 4, order: 1 },
      ]
    );
  const gSilicate = (alkaliZ: number) =>
    mkGraph(
      `gr-m2sio3-${alkaliZ}`,
      [
        { id: 1, z: alkaliZ, x: -84, y: -24, fc: 1 },
        { id: 2, z: alkaliZ, x: -84, y: 24, fc: 1 },
        { id: 3, z: 14, x: 0, y: 0 },
        { id: 4, z: 8, x: 42, y: 0, lp: 2 },
        { id: 5, z: 8, x: -24, y: -38, fc: -1, lp: 3 },
        { id: 6, z: 8, x: -24, y: 38, fc: -1, lp: 3 },
      ],
      [
        { from: 3, to: 4, order: 2 },
        { from: 3, to: 5, order: 1 },
        { from: 3, to: 6, order: 1 },
      ]
    );
  const gSulfateSalt = (metalZ: number, valence: 1 | 2) =>
    valence === 2
      ? mkGraph(
          `gr-mso4-${metalZ}`,
          [
            { id: 1, z: metalZ, x: -84, y: 0, fc: 2 },
            { id: 2, z: 16, x: 10, y: 0 },
            { id: 3, z: 8, x: 10, y: -42, lp: 2 },
            { id: 4, z: 8, x: 10, y: 42, lp: 2 },
            { id: 5, z: 8, x: -32, y: 0, fc: -1, lp: 3 },
            { id: 6, z: 8, x: 52, y: 0, fc: -1, lp: 3 },
          ],
          [
            { from: 2, to: 3, order: 2 },
            { from: 2, to: 4, order: 2 },
            { from: 2, to: 5, order: 1 },
            { from: 2, to: 6, order: 1 },
          ]
        )
      : mkGraph(
          `gr-m2so4-${metalZ}`,
          [
            { id: 1, z: metalZ, x: -90, y: -28, fc: 1 },
            { id: 2, z: metalZ, x: -90, y: 28, fc: 1 },
            { id: 3, z: 16, x: 10, y: 0 },
            { id: 4, z: 8, x: 10, y: -42, lp: 2 },
            { id: 5, z: 8, x: 10, y: 42, lp: 2 },
            { id: 6, z: 8, x: -32, y: 0, fc: -1, lp: 3 },
            { id: 7, z: 8, x: 52, y: 0, fc: -1, lp: 3 },
          ],
          [
            { from: 3, to: 4, order: 2 },
            { from: 3, to: 5, order: 2 },
            { from: 3, to: 6, order: 1 },
            { from: 3, to: 7, order: 1 },
          ]
        );
  const gMetalOxide = (metalZ: number) =>
    mkGraph(
      `gr-mo-${metalZ}`,
      [
        { id: 1, z: metalZ, x: -24, y: 0, fc: 2 },
        { id: 2, z: 8, x: 24, y: 0, fc: -2, lp: 4 },
      ],
      []
    );
  const gCaClO2 = () =>
    mkGraph(
      'gr-caclo2',
      [
        { id: 1, z: 20, x: 0, y: -36, fc: 2 },
        { id: 2, z: 8, x: -48, y: 18, fc: -1, lp: 3 },
        { id: 3, z: 17, x: -90, y: 18, lp: 3 },
        { id: 4, z: 8, x: 48, y: 18, fc: -1, lp: 3 },
        { id: 5, z: 17, x: 90, y: 18, lp: 3 },
      ],
      [
        { from: 2, to: 3, order: 1 },
        { from: 4, to: 5, order: 1 },
      ]
    );
  const gCarbon = () => mkGraph('gr-c-hs', [{ id: 1, z: 6, x: 0, y: 0 }], []);

  const naohNode = get('HNaO');
  const kohNode = get('HKO');
  const alkaliNode = naohNode ?? kohNode;
  const alkaliZ = naohNode ? 11 : 19;
  const alkaliSym = naohNode ? 'Na' : 'K';
  const caoh2Node = get('CaH2O2');
  const al2o3Node = get('Al2O3');
  const aloh3Node = get('AlH3O3');
  const cuso4Node = get('CuO4S');
  const mgNode = get('Mg');
  const co2HsNode = get('CO2');
  const cl2HsNode = get('Cl2');
  const br2HsNode = get('Br2');
  const nh4clNode = get('ClH4N');
  const cElemNode = get('C');
  const sio2Node = get('O2Si');
  const h2so4Node = get('H2O4S');

  // 12d-1: 两性铝/氧化铝/氢氧化铝 + 强碱 (NaOH/KOH)
  if (alNode && alkaliNode && (selectedNodes.length === 2 || (selectedNodes.length === 3 && h2o))) {
    const rNodes = h2o ? [alNode, alkaliNode, h2o] : [alNode, alkaliNode];
    return buildBalancedResult({
      reactantNodes: rNodes,
      products: [
        { title: `偏铝酸${alkaliSym === 'Na' ? '钠' : '钾'} (${alkaliSym}AlO₂)`, graph: gAluminate(alkaliZ) },
        { title: '氢气 (H₂)', graph: gH2() },
      ],
      explicitCoeffs: h2o
        ? { reactantCoeffs: [2, 2, 2], productCoeffs: [2, 3] }
        : { reactantCoeffs: [2, 2], productCoeffs: [2, 3] },
      title: `铝与强碱溶液反应（2 Al + 2 ${alkaliSym}OH + 2 H₂O → 2 ${alkaliSym}AlO₂ + 3 H₂↑）`,
      summary: '铝为两性金属，与强碱水溶液反应生成偏铝酸盐（四羟基合铝酸盐）并放出氢气。',
      stepLabel: '两性金属溶碱',
      reagentsText: '水相强碱',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -420,
      cond,
    });
  }
  if (al2o3Node && alkaliNode && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [al2o3Node, alkaliNode],
      products: [
        { title: `偏铝酸${alkaliSym === 'Na' ? '钠' : '钾'} (${alkaliSym}AlO₂)`, graph: gAluminate(alkaliZ) },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `两性氧化物氧化铝溶碱（Al₂O₃ + 2 ${alkaliSym}OH → 2 ${alkaliSym}AlO₂ + H₂O）`,
      summary: '两性氧化物 Al₂O₃ 溶于强碱溶液生成偏铝酸盐和水。',
      stepLabel: '两性酸碱反应',
      reagentsText: '强碱溶解',
      reactionClass: 'acid_base',
      deltaGKjMol: -64,
      cond,
    });
  }
  if (aloh3Node && alkaliNode && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [aloh3Node, alkaliNode],
      products: [
        { title: `偏铝酸${alkaliSym === 'Na' ? '钠' : '钾'} (${alkaliSym}AlO₂)`, graph: gAluminate(alkaliZ) },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `氢氧化铝溶于强碱（Al(OH)₃ + ${alkaliSym}OH → ${alkaliSym}AlO₂ + 2 H₂O）`,
      summary: '两性氢氧化物 Al(OH)₃ 与强碱中和生成可溶性偏铝酸盐。',
      stepLabel: '两性中和',
      reagentsText: '强碱溶解',
      reactionClass: 'acid_base',
      deltaGKjMol: -48,
      cond,
    });
  }

  // 12d-2: 湿法炼铜 / 金属置换盐溶液（Fe/Zn/Mg + CuSO4 -> MSO4 + Cu）
  const activeMetalForCu = feNode ?? get('Zn') ?? mgNode;
  if (activeMetalForCu && cuso4Node && selectedNodes.length === 2) {
    const mZ = activeMetalForCu === feNode ? 26 : activeMetalForCu === mgNode ? 12 : 30;
    const mName = mZ === 26 ? '硫酸亚铁 (FeSO₄)' : mZ === 12 ? '硫酸镁 (MgSO₄)' : '硫酸锌 (ZnSO₄)';
    const mSym = mZ === 26 ? 'Fe' : mZ === 12 ? 'Mg' : 'Zn';
    return buildBalancedResult({
      reactantNodes: [activeMetalForCu, cuso4Node],
      products: [
        { title: mName, graph: gSulfateSalt(mZ, 2) },
        { title: '单质铜 (Cu)', graph: gMetal(29) },
      ],
      title: `湿法金属置换（${mSym} + CuSO₄ → ${mSym}SO₄ + Cu）`,
      summary: `金属活动性 ${mSym} > Cu，单质 ${mSym} 从硫酸铜溶液中置换出红色单质铜。`,
      stepLabel: '金属置换',
      reagentsText: '水相置换',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -152,
      cond,
    });
  }

  // 12d-3: 铁与氯气化合（2 Fe + 3 Cl2 -> 2 FeCl3）
  if (feNode && cl2HsNode && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [feNode, cl2HsNode],
      products: [{ title: '氯化铁 (FeCl₃)', graph: gMetalHalide(26, 3, 17) }],
      title: '铁在氯气中燃烧（2 Fe + 3 Cl₂ → 2 FeCl₃）',
      summary: '氯气具有强氧化性，直接将变价金属铁氧化至最高价 +3 价生成棕褐色烟 FeCl₃。',
      stepLabel: '化合氧化',
      reagentsText: '加热/点燃',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -668,
      cond,
    });
  }

  // 12d-4: 铜 / 碳 + 浓硫酸 / 浓硝酸（由 Nernst 方程按实际 [H+] 与水活度 a_w 分流；稀硫酸 ΔE < 0 不反应）
  if (cuHsNode && h2so4Node && selectedNodes.length === 2 && cond.tempK >= 350) {
    const nernst = evaluateNernstAcidRedox('h2so4_metal', h2so4Node, cond.tempK, cond.solvent);
    if (nernst.spontaneous) {
      return buildBalancedResult({
        reactantNodes: [cuHsNode, h2so4Node],
        products: [
          { title: '硫酸铜 (CuSO₄)', graph: gSulfateSalt(29, 2) },
          { title: '二氧化硫 (SO₂)', graph: gSO2() },
          { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
        ],
        title: '铜与浓硫酸加热反应（Cu + 2 H₂SO₄(浓) → CuSO₄ + SO₂↑ + 2 H₂O）',
        summary: `${nernst.detail}。加热且极低水活度条件下浓硫酸电势抬升至氧化铜阈值以上，将铜氧化为 CuSO₄ 并放出 SO₂。`,
        stepLabel: '浓酸氧化',
        reagentsText: '浓 H₂SO₄ 加热',
        reactionClass: 'inorganic_redox_heated',
        deltaGKjMol: -42,
        cond,
      });
    }
  }
  if (cElemNode && h2so4Node && selectedNodes.length === 2 && cond.tempK >= 350) {
    const nernst = evaluateNernstAcidRedox('h2so4_metal', h2so4Node, cond.tempK, cond.solvent);
    if (nernst.spontaneous) {
    return buildBalancedResult({
      reactantNodes: [cElemNode, h2so4Node],
      products: [
        { title: '二氧化碳 (CO₂)', graph: gCO2() },
        { title: '二氧化硫 (SO₂)', graph: gSO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '木炭与浓硫酸共热（C + 2 H₂SO₄(浓) → CO₂↑ + 2 SO₂↑ + 2 H₂O）',
      summary: '加热下浓硫酸将单质碳氧化为 CO₂，自身还原为 SO₂。',
      stepLabel: '浓酸氧化',
      reagentsText: '浓 H₂SO₄ 加热',
      reactionClass: 'inorganic_redox_heated',
      deltaGKjMol: -55,
      cond,
    });
    }
  }
  if (cElemNode && hno3 && selectedNodes.length === 2 && cond.tempK >= 330) {
    return buildBalancedResult({
      reactantNodes: [cElemNode, hno3],
      products: [
        { title: '二氧化碳 (CO₂)', graph: gCO2() },
        { title: '二氧化氮 (NO₂)', graph: gNO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '木炭与浓硝酸共热（C + 4 HNO₃(浓) → CO₂↑ + 4 NO₂↑ + 2 H₂O）',
      summary: '加热下浓硝酸将单质碳氧化为 CO₂，同时放出红棕色 NO₂ 气体。',
      stepLabel: '浓酸氧化',
      reagentsText: '浓 HNO₃ 加热',
      reactionClass: 'inorganic_redox_heated',
      deltaGKjMol: -118,
      cond,
    });
  }

  // 12d-5: 镁在二氧化碳中燃烧（2 Mg + CO2 -> 2 MgO + C）
  if (mgNode && co2HsNode && selectedNodes.length === 2 && cond.tempK >= 500) {
    return buildBalancedResult({
      reactantNodes: [mgNode, co2HsNode],
      products: [
        { title: '氧化镁 (MgO)', graph: gMetalOxide(12) },
        { title: '单质碳 (C)', graph: gCarbon() },
      ],
      title: '镁在二氧化碳中燃烧（2 Mg + CO₂ → 2 MgO + C）',
      summary: '点燃条件下活泼金属镁夺取 CO₂ 中的氧，生成白色 MgO 与黑色碳颗粒（故镁着火不可用 CO₂ 灭火）。',
      stepLabel: '高温还原',
      reagentsText: '点燃',
      reactionClass: 'inorganic_redox_heated',
      deltaGKjMol: -744,
      cond,
    });
  }

  // 12d-6: 氯气与石灰乳制漂白粉（2 Cl2 + 2 Ca(OH)2 -> CaCl2 + Ca(ClO)2 + 2 H2O）
  if (cl2HsNode && caoh2Node && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [cl2HsNode, caoh2Node],
      products: [
        { title: '氯化钙 (CaCl₂)', graph: gMetalHalide(20, 2, 17) },
        { title: '次氯酸钙 (Ca(ClO)₂)', graph: gCaClO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: '工业制漂白粉（2 Cl₂ + 2 Ca(OH)₂ → CaCl₂ + Ca(ClO)₂ + 2 H₂O）',
      summary: '氯气与冷石灰乳发生歧化反应，生成以次氯酸钙为有效成分的漂白粉。',
      stepLabel: '卤素歧化',
      reagentsText: '冷石灰乳',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: -190,
      cond,
    });
  }

  // 12d-7: 卤素单质置换（Cl2 + KI/NaI -> KCl/NaCl + I2; Br2 + KI -> KBr + I2）
  const iodideSalt = kiNode ?? get('INa');
  if ((cl2HsNode || br2HsNode) && iodideSalt && selectedNodes.length === 2) {
    const halNode = (cl2HsNode ?? br2HsNode)!;
    const halZ = cl2HsNode ? 17 : 35;
    const catZ = kiNode ? 19 : 11;
    const catSym = kiNode ? 'K' : 'Na';
    const halSym = cl2HsNode ? 'Cl' : 'Br';
    return buildBalancedResult({
      reactantNodes: [halNode, iodideSalt],
      products: [
        { title: `${halZ === 17 ? '氯化' : '溴化'}${catZ === 19 ? '钾' : '钠'} (${catSym}${halSym})`, graph: gMetalHalide(catZ, 1, halZ) },
        { title: '碘单质 (I₂)', graph: gI2() },
      ],
      title: `卤素置换反应（${halSym}₂ + 2 ${catSym}I → 2 ${catSym}${halSym} + I₂）`,
      summary: `氧化性 ${halSym}₂ > I₂，${halSym}₂ 将 I⁻ 氧化置换出单质碘（遇淀粉变蓝）。`,
      stepLabel: '卤素置换',
      reagentsText: '水相置换',
      reactionClass: 'inorganic_redox_fast',
      deltaGKjMol: cl2HsNode ? -160 : -106,
      cond,
    });
  }

  // 12d-8: 实验室制氨气（2 NH4Cl + Ca(OH)2 (Δ) -> CaCl2 + 2 NH3↑ + 2 H2O）
  if (nh4clNode && (caoh2Node || alkaliNode) && selectedNodes.length === 2) {
    const baseN = (caoh2Node ?? alkaliNode)!;
    const isCa = Boolean(caoh2Node);
    return buildBalancedResult({
      reactantNodes: [nh4clNode, baseN],
      products: [
        {
          title: isCa ? '氯化钙 (CaCl₂)' : `氯化${alkaliSym === 'Na' ? '钠' : '钾'} (${alkaliSym}Cl)`,
          graph: isCa ? gMetalHalide(20, 2, 17) : gMetalHalide(alkaliZ, 1, 17),
        },
        { title: '氨气 (NH₃)', graph: gNH3() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: isCa
        ? '实验室制氨气（2 NH₄Cl + Ca(OH)₂ → CaCl₂ + 2 NH₃↑ + 2 H₂O）'
        : `铵盐与强碱共热制氨（NH₄Cl + ${alkaliSym}OH → ${alkaliSym}Cl + NH₃↑ + H₂O）`,
      summary: '铵盐与强碱共热发生复分解并逸出刺激性碱性气体 NH₃。',
      stepLabel: '铵盐制氨',
      reagentsText: '固相/水相加热',
      reactionClass: 'acid_base',
      deltaGKjMol: -36,
      cond,
    });
  }

  // 12d-10: 二氧化硅与强碱溶液反应（SiO2 + 2 NaOH -> Na2SiO3 + H2O）
  if (sio2Node && alkaliNode && selectedNodes.length === 2) {
    return buildBalancedResult({
      reactantNodes: [sio2Node, alkaliNode],
      products: [
        { title: `硅酸${alkaliSym === 'Na' ? '钠' : '钾'} (${alkaliSym}₂SiO₃)`, graph: gSilicate(alkaliZ) },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `酸性氧化物二氧化硅溶碱（SiO₂ + 2 ${alkaliSym}OH → ${alkaliSym}₂SiO₃ + H₂O）`,
      summary: 'SiO₂ 为酸性氧化物，与强碱反应生成水玻璃（硅酸钠）并粘结玻璃瓶塞。',
      stepLabel: '酸碱反应',
      reagentsText: '强碱反应',
      reactionClass: 'acid_base',
      deltaGKjMol: -52,
      cond,
    });
  }

  // 12d-11: 碱金属碳酸盐 + 强酸（足量酸完全放出 CO2：Na2CO3/K2CO3 + 2 HCl -> 2 MCl + CO2↑ + H2O）
  const alkaliCarbNode = get('CNa2O3', 'CK2O3');
  if (alkaliCarbNode && hcl && selectedNodes.length === 2) {
    const isNa = computeSummary(alkaliCarbNode.graph).formula === 'CNa2O3';
    const mZ = isNa ? 11 : 19;
    const mSym = isNa ? 'Na' : 'K';
    return buildBalancedResult({
      reactantNodes: [alkaliCarbNode, hcl],
      products: [
        { title: `氯化${isNa ? '钠' : '钾'} (${mSym}Cl)`, graph: gMetalHalide(mZ, 1, 17) },
        { title: '二氧化碳 (CO₂)', graph: gCO2() },
        { title: '水 (H₂O)', graph: gH2O(), spinLabel: '副产物' },
      ],
      title: `碳酸盐与强酸复分解（${mSym}₂CO₃ + 2 HCl → 2 ${mSym}Cl + CO₂↑ + H₂O）`,
      summary: `强酸制弱酸，${mSym}₂CO₃ 与足量盐酸反应生成碳酸并迅速分解放出二氧化碳气体。`,
      stepLabel: '复分解放气',
      reagentsText: '足量强酸',
      reactionClass: 'acid_base',
      deltaGKjMol: -42,
      cond,
    });
  }

  return null;
}
