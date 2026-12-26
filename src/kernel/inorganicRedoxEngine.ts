import { analyzeGraphLocal, cloneGraph, computeSummary } from './localKernel';
import { estimateKineticBarrierBep } from './propertyReactivityEngine';
import { resolveMediumState } from './mediumState';
import type { AtomNode, BondEdge, CanvasNode, ChemGraph } from './types';
import type { SandboxDeductionResult, SandboxReactionConditions } from './universalReactionSandbox';
import rawRedoxHalfReactions from '../data/redox_half_reactions.json';

export interface HalfReactionSpec {
  id: string;
  /** 标准还原电势 E° (V vs SHE, 298 K) */
  e0Volt: number;
  /** 该半反应转移电子数 */
  electrons: number;
  /** 氧化态物种显示名 / 化学式 / 化学计量系数 */
  oxLabel: string;
  oxFormula: string;
  oxCoeffInHalf: number;
  /** 还原态物种显示名 / 化学式 / 化学计量系数 */
  redLabel: string;
  redFormula: string;
  redCoeffInHalf: number;
  /** 实验现象 / 颜色提示 */
  phenomenon: string;
  /** 生成氧化态 / 还原态节点图 */
  buildOxGraph: () => ChemGraph;
  buildRedGraph: () => ChemGraph;
}

function makeSpeciesGraph(
  id: string,
  atoms: Array<{
    id: number;
    z: number;
    x: number;
    y: number;
    formal_charge?: number;
    lone_pairs?: number;
    radical_electrons?: number;
    implicit_h?: number;
  }>,
  bonds: Array<{ id: number; from: number; to: number; order: number }> = [],
  explicitH = true
): ChemGraph {
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map((a) => ({
      id: a.id,
      atomic_num: a.z,
      formal_charge: a.formal_charge ?? 0,
      lone_pairs: a.lone_pairs ?? 0,
      radical_electrons: a.radical_electrons ?? 0,
      implicit_h: a.implicit_h ?? 0,
      isotope: null,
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
  return analyzeGraphLocal(raw, !explicitH).graph;
}

/**
 * 常用标准电极电势半反应表（298 K, 1 M, vs SHE）
 * 支持学生与科研人员直接拖放金属/非金属/离子卡片自动配平并计算 ΔE° 与 ΔG°。
 */
type SerializedHalfReactionSpec = Omit<HalfReactionSpec, 'buildOxGraph' | 'buildRedGraph'> & {
  oxGraph: ChemGraph;
  redGraph: ChemGraph;
};

export const STANDARD_HALF_REACTIONS: HalfReactionSpec[] = (
  rawRedoxHalfReactions as unknown as SerializedHalfReactionSpec[]
).map(({ oxGraph, redGraph, ...rest }) => ({
  ...rest,
  buildOxGraph: () => JSON.parse(JSON.stringify(oxGraph)) as ChemGraph,
  buildRedGraph: () => JSON.parse(JSON.stringify(redGraph)) as ChemGraph,
}));

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return Math.max(1, x);
}

function lcm(a: number, b: number): number {
  return Math.round((a * b) / gcd(a, b));
}

function countGraphSignature(graph: ChemGraph): {
  counts: Map<number, number>;
  netCharge: number;
  signature: string;
} {
  const counts = new Map<number, number>();
  let netCharge = 0;
  for (const a of graph.atoms) {
    counts.set(a.atomic_num, (counts.get(a.atomic_num) ?? 0) + 1);
    if (a.implicit_h > 0) {
      counts.set(1, (counts.get(1) ?? 0) + a.implicit_h);
    }
    netCharge += a.formal_charge;
  }
  const parts = Array.from(counts.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([z, n]) => `${z}:${n}`);
  return { counts, netCharge, signature: `${parts.join('|')}@q=${netCharge}` };
}

export function matchHalfSpecies(node: CanvasNode): {
  spec: HalfReactionSpec;
  role: 'ox' | 'red';
} | null {
  const g = node.graph;
  if (!g.atoms || g.atoms.length === 0) return null;

  const { counts, netCharge, signature } = countGraphSignature(g);

  // 严格拒绝含碳有机物（防止马来酸酐 C4H2O3 等含氢有机分子被误判为 H2 或无机离子）
  if ((counts.get(6) ?? 0) > 0) {
    return null;
  }

  const byId = (id: string) => STANDARD_HALF_REACTIONS.find((s) => s.id === id)!;

  // 1. 精确单原子离子 / 单质金属
  if (g.atoms.length === 1 && (counts.get(1) ?? 0) === 0) {
    const a = g.atoms[0];
    const zToHalfId: Record<number, string> = {
      12: 'mg2_mg',
      13: 'al3_al',
      17: 'cl2_cl',
      24: 'cr2o7_cr3',
      25: 'mno4_mn2',
      26: 'fe2_fe',
      28: 'ni2_ni',
      29: 'cu2_cu',
      30: 'zn2_zn',
      35: 'br2_br',
      47: 'ag_plus_ag',
      53: 'i2_i',
      82: 'pb2_pb',
    };
    if (a.atomic_num === 26 && a.formal_charge === 3) {
      return { spec: byId('fe3_fe2'), role: 'ox' };
    }
    if (a.atomic_num === 26 && a.formal_charge === 2) {
      return { spec: byId('fe2_fe'), role: 'ox' };
    }
    if (a.atomic_num === 17 && a.formal_charge === -1) {
      return { spec: byId('cl2_cl'), role: 'red' };
    }
    if (a.atomic_num === 35 && a.formal_charge === -1) {
      return { spec: byId('br2_br'), role: 'red' };
    }
    if (a.atomic_num === 53 && a.formal_charge === -1) {
      return { spec: byId('i2_i'), role: 'red' };
    }
    const hid = zToHalfId[a.atomic_num];
    if (hid) {
      const spec = byId(hid);
      if (a.formal_charge > 0) return { spec, role: 'ox' };
      if (a.formal_charge === 0) return { spec, role: 'red' };
    }
  }

  // 2. 质子 H+ 与单原子 H
  if (g.atoms.length === 1 && g.atoms[0].atomic_num === 1) {
    const h = g.atoms[0];
    if (h.formal_charge === 1 && h.implicit_h === 0) {
      return { spec: byId('h_plus_h2'), role: 'ox' };
    }
    if (h.formal_charge === 0 && h.implicit_h === 1) {
      return { spec: byId('h_plus_h2'), role: 'red' };
    }
  }

  // 3. 精确元素计数 + 净电荷图签名匹配（零文本/分子式子串匹配）
  const exactGraphSignatures: Array<[string, string, 'ox' | 'red']> = [
    ['1:2@q=0', 'h_plus_h2', 'red'],       // H2
    ['1:1|17:1@q=0', 'h_plus_h2', 'ox'],   // HCl
    ['1:1|35:1@q=0', 'h_plus_h2', 'ox'],   // HBr
    ['1:2|8:4|16:1@q=0', 'h_plus_h2', 'ox'], // H2SO4
    ['17:2@q=0', 'cl2_cl', 'ox'],          // Cl2
    ['35:2@q=0', 'br2_br', 'ox'],          // Br2
    ['53:2@q=0', 'i2_i', 'ox'],            // I2
    ['8:4|25:1@q=-1', 'mno4_mn2', 'ox'],   // MnO4-
    ['8:4|19:1|25:1@q=0', 'mno4_mn2', 'ox'], // KMnO4
    ['8:7|24:2@q=-2', 'cr2o7_cr3', 'ox'],  // Cr2O7^2-
    ['8:7|19:2|24:2@q=0', 'cr2o7_cr3', 'ox'], // K2Cr2O7
    ['8:7|11:2|24:2@q=0', 'cr2o7_cr3', 'ox'], // Na2Cr2O7
    ['8:1|17:1@q=-1', 'clo_cl', 'ox'],     // ClO-
    ['8:1|11:1|17:1@q=0', 'clo_cl', 'ox'], // NaClO
    ['8:6|16:4@q=-2', 's4o6_s2o3', 'ox'],  // S4O6^2-
    ['8:3|16:2@q=-2', 's4o6_s2o3', 'red'], // S2O3^2-
    ['8:3|11:2|16:2@q=0', 's4o6_s2o3', 'red'], // Na2S2O3
    ['17:3|26:1@q=0', 'fe3_fe2', 'ox'],    // FeCl3
    ['8:4|16:1|26:1@q=0', 'fe2_fe', 'ox'], // FeSO4
    ['17:2|26:1@q=0', 'fe2_fe', 'ox'],     // FeCl2
    ['8:4|16:1|29:1@q=0', 'cu2_cu', 'ox'], // CuSO4
    ['17:2|29:1@q=0', 'cu2_cu', 'ox'],     // CuCl2
    ['7:1|8:3|47:1@q=0', 'ag_plus_ag', 'ox'], // AgNO3
    ['8:4|16:1|30:1@q=0', 'zn2_zn', 'ox'], // ZnSO4
    ['17:2|30:1@q=0', 'zn2_zn', 'ox'],     // ZnCl2
    ['11:1|17:1@q=0', 'cl2_cl', 'red'],    // NaCl
    ['17:1|19:1@q=0', 'cl2_cl', 'red'],    // KCl
    ['11:1|35:1@q=0', 'br2_br', 'red'],    // NaBr
    ['19:1|35:1@q=0', 'br2_br', 'red'],    // KBr
    ['19:1|53:1@q=0', 'i2_i', 'red'],      // KI
    ['11:1|53:1@q=0', 'i2_i', 'red'],      // NaI
  ];

  for (const [sig, hid, role] of exactGraphSignatures) {
    if (signature === sig) {
      return { spec: byId(hid), role };
    }
  }

  void netCharge;
  return null;
}

const GAS_CONSTANT_R = 8.3144626;
const FARADAY_F = 96485.332;

export interface NernstAcidRedoxEvaluation {
  system: 'mno2_hcl' | 'hno3_metal' | 'h2so4_metal';
  eCathodeV: number;
  eAnodeV: number;
  deltaEV: number;
  spontaneous: boolean;
  /** HNO3 分流产物：浓硝酸高电位/高 [H+] 切向 NO₂，稀硝酸切向 NO */
  preferredProduct?: 'NO2' | 'NO';
  detail: string;
}

/**
 * 基于 Nernst 方程 E = E° - (RT / nF) ln Q 与卡片 MediumState（浓度 molarity、水活度 waterActivity、温度 T）
 * 计算真实电极电势，取代硬编码标题正则来分流浓/稀酸氧化还原反应：
 * - mno2_hcl: MnO₂/Mn²⁺ (E°=+1.23 V, 4 H⁺, 2e⁻) vs Cl₂/Cl⁻ (E°=+1.36 V, 2 Cl⁻, 2e⁻)
 * - hno3_metal: NO₃⁻/NO₂ (E°=+0.80 V, 2 H⁺, 1e⁻) vs NO₃⁻/NO (E°=+0.96 V, 4 H⁺, 3e⁻)
 * - h2so4_metal: H₂SO₄/SO₂ (E°=+0.17 V, 2 H⁺, 2e⁻) vs Cu²⁺/Cu (E°=+0.34 V)
 */
export function evaluateNernstAcidRedox(
  system: 'mno2_hcl' | 'hno3_metal' | 'h2so4_metal',
  acidNode: Pick<CanvasNode, 'title' | 'graph' | 'medium_state'> | null | undefined,
  tempK = 298.15,
  fallbackSolvent?: string | null
): NernstAcidRedoxEvaluation {
  const T = Math.max(200, Number.isFinite(tempK) ? tempK : 298.15);
  const rtOverF = (GAS_CONSTANT_R * T) / FARADAY_F;
  const ms = resolveMediumState(acidNode, fallbackSolvent);
  const cAcid = Math.max(1e-3, ms.molarity ?? (ms.phase === 'neat' ? 18.0 : 1.0));
  const aw = Math.max(0.01, Math.min(1.0, ms.waterActivity > 0 ? ms.waterActivity : 0.01));

  if (system === 'mno2_hcl') {
    // MnO2(s) + 4 H+ + 2 e- -> Mn2+ + 2 H2O (E° = 1.23 V); Cl2(g) + 2 e- -> 2 Cl- (E° = 1.36 V)
    const mnOnset = 1e-3;
    const pCl2Onset = 0.01;
    const eMn = 1.23 - (rtOverF / 2) * Math.log((mnOnset * aw * aw) / Math.pow(cAcid, 4));
    const eCl = 1.36 - (rtOverF / 2) * Math.log((cAcid * cAcid) / pCl2Onset);
    const deltaE = Math.round((eMn - eCl) * 1000) / 1000;
    const spontaneous = deltaE > 0.01;
    return {
      system,
      eCathodeV: Math.round(eMn * 1000) / 1000,
      eAnodeV: Math.round(eCl * 1000) / 1000,
      deltaEV: deltaE,
      spontaneous,
      detail: `Nernst (T=${Math.round(T)} K, c≈${cAcid.toFixed(1)} M, a_w=${aw.toFixed(2)}): E(MnO₂/Mn²⁺)=+${eMn.toFixed(2)} V vs E(Cl₂/Cl⁻)=+${eCl.toFixed(2)} V → ΔE=${deltaE >= 0 ? '+' : ''}${deltaE.toFixed(2)} V`,
    };
  }

  if (system === 'hno3_metal') {
    // NO3- + 2 H+ + e- -> NO2(g) + H2O (E° = 0.80 V) vs NO3- + 4 H+ + 3 e- -> NO(g) + 2 H2O (E° = 0.96 V)
    const pGas = 0.1;
    const eNo2 = 0.80 - rtOverF * Math.log((pGas * aw) / Math.pow(cAcid, 3));
    const eNo = 0.96 - (rtOverF / 3) * Math.log((pGas * aw * aw) / Math.pow(cAcid, 5));
    // 当 c(HNO3) 升高时 NO3-/NO2 的 3·(RT/F)ln(c) 陡峭斜率反超 NO3-/NO（约 6–8 M 发生产物切换）
    const preferredProduct: 'NO2' | 'NO' = eNo2 >= eNo - 0.02 || cAcid >= 8.0 ? 'NO2' : 'NO';
    const eCat = preferredProduct === 'NO2' ? eNo2 : eNo;
    const eCu = 0.34;
    const deltaE = Math.round((eCat - eCu) * 1000) / 1000;
    return {
      system,
      eCathodeV: Math.round(eCat * 1000) / 1000,
      eAnodeV: eCu,
      deltaEV: deltaE,
      spontaneous: deltaE > 0.01,
      preferredProduct,
      detail: `Nernst (c≈${cAcid.toFixed(1)} M, a_w=${aw.toFixed(2)}): E(NO₃⁻/NO₂)=+${eNo2.toFixed(2)} V, E(NO₃⁻/NO)=+${eNo.toFixed(2)} V → 主导 ${preferredProduct}（ΔE=+${deltaE.toFixed(2)} V）`,
    };
  }

  // h2so4_metal: H2SO4 + 2 H+ + 2 e- -> SO2(g) + 2 H2O (E° = 0.17 V) vs Cu2+/Cu (E° = 0.34 V)
  const pSo2 = 0.01;
  const eH2so4 = 0.17 - (rtOverF / 2) * Math.log((pSo2 * aw * aw) / Math.pow(cAcid, 3));
  const eCu = 0.34;
  const deltaE = Math.round((eH2so4 - eCu) * 1000) / 1000;
  const spontaneous = deltaE > 0.01 && aw <= 0.25;
  return {
    system,
    eCathodeV: Math.round(eH2so4 * 1000) / 1000,
    eAnodeV: eCu,
    deltaEV: deltaE,
    spontaneous,
    detail: `Nernst (T=${Math.round(T)} K, c≈${cAcid.toFixed(1)} M, a_w=${aw.toFixed(2)}): E(H₂SO₄/SO₂)=+${eH2so4.toFixed(2)} V vs E°(Cu²⁺/Cu)=+0.34 V → ΔE=${deltaE >= 0 ? '+' : ''}${deltaE.toFixed(2)} V`,
  };
}

export interface RedoxPairEvaluation {
  matched: boolean;
  spontaneous: boolean;
  cathode: HalfReactionSpec;
  anode: HalfReactionSpec;
  deltaE0Volt: number;
  deltaG0KjMol: number;
  electronsTransferred: number;
  balancedEquation: string;
  cathodeNodeRoleIndex: 0 | 1;
  anodeNodeRoleIndex: 0 | 1;
  cathodeReactantCoeff: number;
  anodeReactantCoeff: number;
  cathodeProductCoeff: number;
  anodeProductCoeff: number;
  verdictSummary: string;
  deduction: SandboxDeductionResult;
}

/**
 * 标准电极电势与半反应法氧化还原推演引擎：
 * - 自动匹配两侧半反应（氧化态物种 + 还原态物种）
 * - 用最小公倍数精确配平转移电子数与离子方程式系数
 * - 计算标准电动势 ΔE° = E°(正极/还原) - E°(负极/氧化) 与 ΔG° = -n·F·ΔE°
 */
export function evaluateRedoxPair(
  nodeA: CanvasNode,
  nodeB: CanvasNode,
  cond?: Partial<SandboxReactionConditions>
): RedoxPairEvaluation | null {
  const mA = matchHalfSpecies(nodeA);
  const mB = matchHalfSpecies(nodeB);
  if (!mA || !mB) return null;
  if (mA.spec.id === mB.spec.id) return null;

  // 必须一个作为氧化剂(ox，得电子被还原)，另一个作为还原剂(red，失电子被氧化)
  let oxSide: { node: CanvasNode; spec: HalfReactionSpec; idx: 0 | 1 } | null = null;
  let redSide: { node: CanvasNode; spec: HalfReactionSpec; idx: 0 | 1 } | null = null;

  if (mA.role === 'ox' && mB.role === 'red') {
    oxSide = { node: nodeA, spec: mA.spec, idx: 0 };
    redSide = { node: nodeB, spec: mB.spec, idx: 1 };
  } else if (mA.role === 'red' && mB.role === 'ox') {
    oxSide = { node: nodeB, spec: mB.spec, idx: 1 };
    redSide = { node: nodeA, spec: mA.spec, idx: 0 };
  } else if (mA.role === 'ox' && mB.role === 'ox') {
    // 特例：如 Fe2+ 与 Cr2O7^2-/MnO4-，Fe²⁺ 可切换为 Fe²⁺/Fe³⁺ 还原剂半反应
    const fe32 = STANDARD_HALF_REACTIONS.find((s) => s.id === 'fe3_fe2')!;
    if (mA.spec.id === 'fe2_fe' && mB.spec.e0Volt > fe32.e0Volt) {
      redSide = { node: nodeA, spec: fe32, idx: 0 };
      oxSide = { node: nodeB, spec: mB.spec, idx: 1 };
    } else if (mB.spec.id === 'fe2_fe' && mA.spec.e0Volt > fe32.e0Volt) {
      redSide = { node: nodeB, spec: fe32, idx: 1 };
      oxSide = { node: nodeA, spec: mA.spec, idx: 0 };
    } else {
      return null;
    }
  } else {
    return null;
  }

  const cathode = oxSide.spec; // 得电子被还原
  const anode = redSide.spec; // 失电子被氧化
  const tempK = cond?.tempK ?? 298.15;
  const rtOverF = (GAS_CONSTANT_R * tempK) / FARADAY_F;
  const oxMs = resolveMediumState(oxSide.node, cond?.solvent);
  const redMs = resolveMediumState(redSide.node, cond?.solvent);
  const nernstShift = (spec: HalfReactionSpec, ms: ReturnType<typeof resolveMediumState>): number => {
    const c = ms.molarity;
    if (!c || Math.abs(c - 1.0) < 0.15) return 0;
    const aw = Math.max(0.01, Math.min(1.0, ms.waterActivity > 0 ? ms.waterActivity : 1.0));
    if (spec.id === 'h_plus_h2') return rtOverF * Math.log(c);
    if (spec.id === 'cl2_cl') return -(rtOverF / 2) * Math.log(c * c);
    if (spec.id === 'mno4_mn2') return (rtOverF / 5) * (8 * Math.log(c) - 4 * Math.log(aw));
    if (spec.id === 'cr2o7_cr3') return (rtOverF / 6) * (14 * Math.log(c) - 7 * Math.log(aw));
    return 0;
  };
  const eCatEff = cathode.e0Volt + nernstShift(cathode, oxMs);
  const eAnEff = anode.e0Volt + nernstShift(anode, redMs);
  const deltaE0Volt = Math.round((eCatEff - eAnEff) * 1000) / 1000;
  const nTransferred = lcm(cathode.electrons, anode.electrons);
  const cMult = Math.round(nTransferred / cathode.electrons);
  const aMult = Math.round(nTransferred / anode.electrons);
  const deltaG0KjMol = Math.round(-nTransferred * 96.485 * deltaE0Volt * 10) / 10;
  const spontaneous = deltaE0Volt > 0.01;

  const cReactCoeff = cMult * cathode.oxCoeffInHalf;
  const aReactCoeff = aMult * anode.redCoeffInHalf;
  const cProdCoeff = cMult * cathode.redCoeffInHalf;
  const aProdCoeff = aMult * anode.oxCoeffInHalf;

  const fmtC = (c: number) => (c > 1 ? `${c} ` : '');
  const balancedEquation = `${fmtC(aReactCoeff)}${anode.redFormula} + ${fmtC(cReactCoeff)}${cathode.oxFormula} ${
    spontaneous ? '⟶' : '⇸'
  } ${fmtC(aProdCoeff)}${anode.oxFormula} + ${fmtC(cProdCoeff)}${cathode.redFormula}`;

  const e0Sign = deltaE0Volt >= 0 ? '+' : '';
  const dgSign = deltaG0KjMol >= 0 ? '+' : '';
  const verdictSummary = spontaneous
    ? `热力学自发（ΔE° = ${e0Sign}${deltaE0Volt.toFixed(2)} V > 0，n = ${nTransferred}e⁻，ΔG° = ${dgSign}${deltaG0KjMol.toFixed(1)} kJ/mol）`
    : `常温标态不自发（ΔE° = ${e0Sign}${deltaE0Volt.toFixed(2)} V ≤ 0，ΔG° = ${dgSign}${deltaG0KjMol.toFixed(1)} kJ/mol）：${anode.redFormula} 还原性不足以还原 ${cathode.oxFormula}`;

  if (!spontaneous) {
    return {
      matched: true,
      spontaneous: false,
      cathode,
      anode,
      deltaE0Volt,
      deltaG0KjMol,
      electronsTransferred: nTransferred,
      balancedEquation,
      cathodeNodeRoleIndex: oxSide.idx,
      anodeNodeRoleIndex: redSide.idx,
      cathodeReactantCoeff: cReactCoeff,
      anodeReactantCoeff: aReactCoeff,
      cathodeProductCoeff: cProdCoeff,
      anodeProductCoeff: aProdCoeff,
      verdictSummary,
      deduction: {
        matched: false,
        title: `电极电势判据：常温不自发（ΔE° = ${e0Sign}${deltaE0Volt.toFixed(2)} V）`,
        summary: `${balancedEquation}。${verdictSummary}（E°(${cathode.oxFormula}/${cathode.redFormula})=${cathode.e0Volt.toFixed(2)} V vs E°(${anode.oxFormula}/${anode.redFormula})=${anode.e0Volt.toFixed(2)} V）。`,
        newNodes: [],
        newEdges: [],
      },
    };
  }

  const solvent = cond?.solvent;
  const catalystText = (cond?.catalyst ?? '').trim();
  const lightMode = cond?.lightMode ?? 'dark';

  // 通用动力学阻滞门控 1：H₂ 作为还原剂时（H–H 键能 436 kJ/mol），常温无贵金属加氢催化剂（Pt/Pd/Ni/Rh/Ru）
  // 且非高温（< 523 K）、非光解卤化（UV + Cl₂）时，即便 ΔE° > 0 也属动力学受阻，不可判定为常温自发反应。
  if (anode.id === 'h_plus_h2') {
    const hasHydrogenationCat = /pt|pd|ni|rh|ru|ir|raney|铂|钯|镍|铑|钌|兰尼/i.test(catalystText);
    const isHighTemp = tempK >= 523;
    const isPhotoChlorination = lightMode !== 'dark' && lightMode !== 'ir' && cathode.id === 'cl2_cl';
    if (!hasHydrogenationCat && !isHighTemp && !isPhotoChlorination) {
      const kinBlocked = estimateKineticBarrierBep('kinetically_blocked_gas', deltaG0KjMol, tempK);
      return {
        matched: true,
        spontaneous: false,
        cathode,
        anode,
        deltaE0Volt,
        deltaG0KjMol,
        electronsTransferred: nTransferred,
        balancedEquation,
        cathodeNodeRoleIndex: oxSide.idx,
        anodeNodeRoleIndex: redSide.idx,
        cathodeReactantCoeff: cReactCoeff,
        anodeReactantCoeff: aReactCoeff,
        cathodeProductCoeff: cProdCoeff,
        anodeProductCoeff: aProdCoeff,
        verdictSummary: `热力学有利但动力学受阻（ΔE° = +${deltaE0Volt.toFixed(2)} V，ΔG‡ ≈ ${kinBlocked.deltaGDaggerKjMol} kJ/mol）`,
        deduction: {
          matched: false,
          reactionClass: 'kinetically_blocked_gas',
          deltaGKjMol: deltaG0KjMol,
          deltaGDaggerKjMol: kinBlocked.deltaGDaggerKjMol,
          halfLifeLabel: kinBlocked.halfLifeLabel,
          title: `热力学有利但动力学受阻（${anode.redFormula} + ${cathode.oxFormula}，无催化活化）`,
          summary: `虽然水相标态电势差 ΔE° = +${deltaE0Volt.toFixed(2)} V（ΔG° = ${deltaG0KjMol.toFixed(1)} kJ/mol）在热力学上有利，但 H₂ 的 H–H 共价键能高达 436 kJ/mol，在 ${Math.round(tempK)} K、无 Pt/Pd/Ni 等贵金属催化剂（或高温还原条件）下活化能垒极高（ΔG‡ ≈ ${kinBlocked.deltaGDaggerKjMol} kJ/mol，${kinBlocked.halfLifeLabel}），动力学受阻、不会自发反应。`,
          newNodes: [],
          newEdges: [],
        },
      };
    }
  }

  // 通用介质门控 2：水相标准电极电势（E°）要求离子化介质；在无溶剂（neat）或干燥非水有机溶剂、常温（< 473 K）下，
  // 固态无机盐与金属/气体的水相离子电子转移受传质与晶格能阻滞，不可直接按 1 M 水溶液标态判为秒级自发反应。
  if (solvent && solvent !== 'water' && solvent !== 'protic_alcohol' && tempK < 473) {
    const fA = computeSummary(nodeA.graph).formula;
    const fB = computeSummary(nodeB.graph).formula;
    const hasLiquidProticAcid = [fA, fB].some((f) => ['HCl', 'ClH', 'HBr', 'BrH', 'HI', 'IH', 'H2SO4', 'H2O4S', 'HNO3', 'HO3N'].includes(f));
    const isHalogenWithBareMetal =
      (cathode.id === 'cl2_cl' || cathode.id === 'br2_br') &&
      redSide.node.graph.atoms.length === 1 &&
      redSide.node.graph.atoms[0].formal_charge === 0;
    if (!hasLiquidProticAcid && !isHalogenWithBareMetal) {
      const kinDry = estimateKineticBarrierBep('kinetically_blocked_gas', deltaG0KjMol, tempK);
      const mediumLabel = solvent === 'neat' ? '无溶剂（neat）' : `无水非质子介质（${solvent}）`;
      return {
        matched: true,
        spontaneous: false,
        cathode,
        anode,
        deltaE0Volt,
        deltaG0KjMol,
        electronsTransferred: nTransferred,
        balancedEquation,
        cathodeNodeRoleIndex: oxSide.idx,
        anodeNodeRoleIndex: redSide.idx,
        cathodeReactantCoeff: cReactCoeff,
        anodeReactantCoeff: aReactCoeff,
        cathodeProductCoeff: cProdCoeff,
        anodeProductCoeff: aProdCoeff,
        verdictSummary: `无水相介质动力学受阻（${mediumLabel}，${Math.round(tempK)} K）`,
        deduction: {
          matched: false,
          reactionClass: 'kinetically_blocked_gas',
          deltaGKjMol: deltaG0KjMol,
          deltaGDaggerKjMol: kinDry.deltaGDaggerKjMol,
          halfLifeLabel: kinDry.halfLifeLabel,
          title: `无水相介质动力学受阻（需水相溶剂或高温）`,
          summary: `水相标态电势差 ΔE° = +${deltaE0Volt.toFixed(2)} V 仅适用于水相/离子化介质；当前为${mediumLabel}、${Math.round(tempK)} K，缺少离子解离与水合驱动力，固-固/固-气界面电子转移动力学受阻（ΔG‡ ≈ ${kinDry.deltaGDaggerKjMol} kJ/mol，${kinDry.halfLifeLabel}）。请切换至水相溶剂或升高温度后重试。`,
          newNodes: [],
          newEdges: [],
        },
      };
    }
  }

function splitGraphComponents(g: ChemGraph): ChemGraph[] {
  const adj = new Map<number, number[]>();
  for (const a of g.atoms) adj.set(a.id, []);
  for (const b of g.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const visited = new Set<number>();
  const comps: ChemGraph[] = [];
  for (const a of g.atoms) {
    if (visited.has(a.id)) continue;
    const ids = new Set<number>();
    const q = [a.id];
    visited.add(a.id);
    while (q.length > 0) {
      const cur = q.shift()!;
      ids.add(cur);
      for (const nb of adj.get(cur) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          q.push(nb);
        }
      }
    }
    comps.push({
      ...cloneGraph(g),
      atoms: g.atoms.filter((x) => ids.has(x.id)).map((x) => ({ ...x })),
      bonds: g.bonds.filter((b) => ids.has(b.from) && ids.has(b.to)).map((b) => ({ ...b })),
    });
  }
  return comps;
}

function netGraphCharge(g: ChemGraph): number {
  return g.atoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
}

/** 从氧化剂侧反应物提取旁观阴离子（支持离子盐如 CuSO4/AgNO3/FeCl3 与共价强酸如 HCl/HBr/H2SO4/HNO3） */
function extractSpectatorAnion(g: ChemGraph): { graph: ChemGraph; charge: number } | null {
  for (const c of splitGraphComponents(g)) {
    const q = netGraphCharge(c);
    if (q < 0) return { graph: c, charge: q };
  }
  const f = computeSummary(g).formula;
  if (f === 'ClH' || f === 'HCl') {
    return { graph: makeSpeciesGraph('spec-cl', [{ id: 1, z: 17, x: 260, y: 190, formal_charge: -1, lone_pairs: 4 }], []), charge: -1 };
  }
  if (f === 'BrH' || f === 'HBr') {
    return { graph: makeSpeciesGraph('spec-br', [{ id: 1, z: 35, x: 260, y: 190, formal_charge: -1, lone_pairs: 4 }], []), charge: -1 };
  }
  if (f === 'IH' || f === 'HI') {
    return { graph: makeSpeciesGraph('spec-i', [{ id: 1, z: 53, x: 260, y: 190, formal_charge: -1, lone_pairs: 4 }], []), charge: -1 };
  }
  if (f === 'H2O4S' || f === 'H2SO4') {
    return {
      graph: makeSpeciesGraph(
        'spec-so4',
        [
          { id: 1, z: 16, x: 260, y: 190, formal_charge: 0 },
          { id: 2, z: 8, x: 260, y: 140, formal_charge: 0, lone_pairs: 2 },
          { id: 3, z: 8, x: 260, y: 240, formal_charge: 0, lone_pairs: 2 },
          { id: 4, z: 8, x: 210, y: 190, formal_charge: -1, lone_pairs: 3 },
          { id: 5, z: 8, x: 310, y: 190, formal_charge: -1, lone_pairs: 3 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 1, to: 3, order: 2 },
          { id: 3, from: 1, to: 4, order: 1 },
          { id: 4, from: 1, to: 5, order: 1 },
        ]
      ),
      charge: -2,
    };
  }
  if (f === 'HNO3' || f === 'HO3N') {
    return {
      graph: makeSpeciesGraph(
        'spec-no3',
        [
          { id: 1, z: 7, x: 260, y: 190, formal_charge: 1 },
          { id: 2, z: 8, x: 260, y: 140, formal_charge: 0, lone_pairs: 2 },
          { id: 3, z: 8, x: 215, y: 215, formal_charge: -1, lone_pairs: 3 },
          { id: 4, z: 8, x: 305, y: 215, formal_charge: -1, lone_pairs: 3 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 1, to: 3, order: 1 },
          { id: 3, from: 1, to: 4, order: 1 },
        ]
      ),
      charge: -1,
    };
  }
  // 通用共价金属卤化物/无机盐旁观阴离子提取（如共价键表示的 FeCl3、FeCl2、CuCl2、ZnCl2、AlCl3、NaBr、KI 等）
  const hasCarbon = g.atoms.some((a) => a.atomic_num === 6);
  const METAL_Z = new Set([3, 11, 12, 13, 19, 20, 24, 25, 26, 28, 29, 30, 47, 82]);
  if (!hasCarbon && g.atoms.some((a) => METAL_Z.has(a.atomic_num))) {
    const halogens = g.atoms.filter((a) => a.atomic_num === 17 || a.atomic_num === 35 || a.atomic_num === 53);
    const nonMetalNonHal = g.atoms.filter(
      (a) => !METAL_Z.has(a.atomic_num) && a.atomic_num !== 17 && a.atomic_num !== 35 && a.atomic_num !== 53
    );
    if (halogens.length > 0 && nonMetalNonHal.length === 0) {
      const hz = halogens[0].atomic_num;
      return {
        graph: makeSpeciesGraph(
          `spec-hal-${hz}`,
          [{ id: 1, z: hz, x: 260, y: 190, formal_charge: -1, lone_pairs: 4 }],
          []
        ),
        charge: -1,
      };
    }
    const sCount = g.atoms.filter((a) => a.atomic_num === 16).length;
    const oCount = g.atoms.filter((a) => a.atomic_num === 8).length;
    const nCount = g.atoms.filter((a) => a.atomic_num === 7).length;
    if (sCount === 1 && oCount === 4) {
      return {
        graph: makeSpeciesGraph(
          'spec-so4-cov',
          [
            { id: 1, z: 16, x: 260, y: 190, formal_charge: 0 },
            { id: 2, z: 8, x: 260, y: 140, formal_charge: 0, lone_pairs: 2 },
            { id: 3, z: 8, x: 260, y: 240, formal_charge: 0, lone_pairs: 2 },
            { id: 4, z: 8, x: 210, y: 190, formal_charge: -1, lone_pairs: 3 },
            { id: 5, z: 8, x: 310, y: 190, formal_charge: -1, lone_pairs: 3 },
          ],
          [
            { id: 1, from: 1, to: 2, order: 2 },
            { id: 2, from: 1, to: 3, order: 2 },
            { id: 3, from: 1, to: 4, order: 1 },
            { id: 4, from: 1, to: 5, order: 1 },
          ]
        ),
        charge: -2,
      };
    }
    if (nCount >= 1 && oCount === nCount * 3) {
      return {
        graph: makeSpeciesGraph(
          'spec-no3-cov',
          [
            { id: 1, z: 7, x: 260, y: 190, formal_charge: 1 },
            { id: 2, z: 8, x: 260, y: 140, formal_charge: 0, lone_pairs: 2 },
            { id: 3, z: 8, x: 215, y: 215, formal_charge: -1, lone_pairs: 3 },
            { id: 4, z: 8, x: 305, y: 215, formal_charge: -1, lone_pairs: 3 },
          ],
          [
            { id: 1, from: 1, to: 2, order: 2 },
            { id: 2, from: 1, to: 3, order: 1 },
            { id: 3, from: 1, to: 4, order: 1 },
          ]
        ),
        charge: -1,
      };
    }
  }
  return null;
}

/** 从还原剂侧反应物提取碱金属/碱土金属旁观阳离子（如 Na+/K+/Li+） */
function extractSpectatorCation(g: ChemGraph): { graph: ChemGraph; charge: number } | null {
  const SPEC_CAT_Z = new Set([3, 11, 12, 19, 20]);
  for (const c of splitGraphComponents(g)) {
    const q = netGraphCharge(c);
    if (q > 0 && c.atoms.length === 1 && SPEC_CAT_Z.has(c.atoms[0].atomic_num)) {
      return { graph: c, charge: q };
    }
  }
  return null;
}

function pairIonsToNeutralSalt(ionA: ChemGraph, ionB: ChemGraph, idSuffix: string): ChemGraph | null {
  const qA = netGraphCharge(ionA);
  const qB = netGraphCharge(ionB);
  if (qA === 0 || qB === 0 || qA * qB > 0) return null;
  const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
  const d = gcd(Math.abs(qA), Math.abs(qB));
  const nA = Math.abs(qB) / d;
  const nB = Math.abs(qA) / d;
  const frags: ChemGraph[] = [];
  for (let i = 0; i < nA; i++) frags.push(cloneGraph(ionA));
  for (let i = 0; i < nB; i++) frags.push(cloneGraph(ionB));

  const atoms: AtomNode[] = [];
  const bonds: BondEdge[] = [];
  let nextAtomId = 1;
  let nextBondId = 1;
  frags.forEach((f, fIdx) => {
    const idMap = new Map<number, number>();
    const minX = f.atoms.reduce((m, a) => Math.min(m, a.pos_2d[0]), Infinity);
    const minY = f.atoms.reduce((m, a) => Math.min(m, a.pos_2d[1]), Infinity);
    const offsetX = fIdx * 80 - (Number.isFinite(minX) ? minX : 0) + 180;
    const offsetY = 190 - (Number.isFinite(minY) ? minY : 0);
    for (const a of f.atoms) {
      const nid = nextAtomId++;
      idMap.set(a.id, nid);
      atoms.push({ ...a, id: nid, pos_2d: [a.pos_2d[0] + offsetX, a.pos_2d[1] + offsetY], pos_3d: null });
    }
    for (const b of f.bonds) {
      bonds.push({
        ...b,
        id: nextBondId++,
        from: idMap.get(b.from) ?? b.from,
        to: idMap.get(b.to) ?? b.to,
      });
    }
  });
  const raw: ChemGraph = {
    id: `redox-salt-${idSuffix}-${Date.now()}`,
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
  return analyzeGraphLocal(raw, false).graph;
}

  // 按输入节点顺序整理 reactantRefs 与系数，保证计量条精准匹配
  const reactantRefs =
    redSide.idx === 0
      ? [`existing:${nodeA.id}`, `existing:${nodeB.id}`]
      : [`existing:${nodeB.id}`, `existing:${nodeA.id}`];

  // 通用双侧旁观离子配对：所有带正电产物自动配旁观阴离子（H+ + X- 拼成共价 HX，金属阳离子拼成电中性盐），
  // 所有带负电产物自动配旁观阳离子，杜绝卤素/酸根在产物中蒸发或输出裸离子。
  let oxProdGraph = anode.buildOxGraph();
  let oxProdTitle = anode.oxLabel;
  let redProdGraph = cathode.buildRedGraph();
  let redProdTitle = cathode.redLabel;
  let pairedWithSpectator = false;

  const specAnion = extractSpectatorAnion(oxSide.node.graph) ?? extractSpectatorAnion(redSide.node.graph);
  const specCation = extractSpectatorCation(redSide.node.graph) ?? extractSpectatorCation(oxSide.node.graph);

  const neutralizeCationProduct = (
    prodGraph: ChemGraph,
    suffix: string,
    roleZh: string
  ): { graph: ChemGraph; title: string } | null => {
    if (!specAnion || netGraphCharge(prodGraph) <= 0) return null;
    // 特例：H+ 与卤素阴离子 X- 结合成共价卤化氢分子（HCl / HBr / HI）
    if (
      prodGraph.atoms.length === 1 &&
      prodGraph.atoms[0].atomic_num === 1 &&
      specAnion.graph.atoms.length === 1 &&
      [17, 35, 53].includes(specAnion.graph.atoms[0].atomic_num)
    ) {
      const hz = specAnion.graph.atoms[0].atomic_num;
      const hxName = hz === 17 ? '氯化氢 (HCl)' : hz === 35 ? '溴化氢 (HBr)' : '碘化氢 (HI)';
      const hxGraph = makeSpeciesGraph(
        `redox-hx-${suffix}`,
        [
          { id: 1, z: 1, x: 225, y: 190 },
          { id: 2, z: hz, x: 295, y: 190, lone_pairs: 3 },
        ],
        [{ id: 1, from: 1, to: 2, order: 1 }]
      );
      return { graph: hxGraph, title: hxName };
    }
    const salt = pairIonsToNeutralSalt(prodGraph, specAnion.graph, suffix);
    if (!salt) return null;
    return { graph: salt, title: `${computeSummary(salt).formula}（${roleZh}）` };
  };

  if (netGraphCharge(oxProdGraph) > 0) {
    const res = neutralizeCationProduct(oxProdGraph, `${anode.id}-salt`, '氧化产物盐');
    if (res) {
      oxProdGraph = res.graph;
      oxProdTitle = res.title;
      pairedWithSpectator = true;
    }
  } else if (netGraphCharge(oxProdGraph) < 0 && specCation) {
    const salt = pairIonsToNeutralSalt(specCation.graph, oxProdGraph, `${anode.id}-ox-salt`);
    if (salt) {
      oxProdGraph = salt;
      oxProdTitle = `${computeSummary(salt).formula}（氧化产物盐）`;
      pairedWithSpectator = true;
    }
  }

  if (netGraphCharge(redProdGraph) > 0) {
    const res = neutralizeCationProduct(redProdGraph, `${cathode.id}-red-salt`, '还原产物盐');
    if (res) {
      redProdGraph = res.graph;
      redProdTitle = res.title;
      pairedWithSpectator = true;
    }
  } else if (netGraphCharge(redProdGraph) < 0 && specCation) {
    const salt = pairIonsToNeutralSalt(specCation.graph, redProdGraph, `${cathode.id}-salt`);
    if (salt) {
      redProdGraph = salt;
      redProdTitle = `${computeSummary(salt).formula}（还原产物盐）`;
      pairedWithSpectator = true;
    }
  }

  const reactantCoeffs = [aReactCoeff, cReactCoeff];
  const kinFast = estimateKineticBarrierBep('inorganic_redox_fast', deltaG0KjMol, tempK);

  const deduction: SandboxDeductionResult = {
    matched: true,
    reactionClass: 'inorganic_redox',
    deltaGKjMol: deltaG0KjMol,
    deltaGDaggerKjMol: kinFast.deltaGDaggerKjMol,
    halfLifeLabel: kinFast.halfLifeLabel,
    title: `氧化还原自发置换（ΔE° = +${deltaE0Volt.toFixed(2)} V · n = ${nTransferred}e⁻）`,
    summary: `${balancedEquation}。${verdictSummary}。现象：${cathode.phenomenon}。`,
    newNodes: [
      {
        tempKey: 'redox_ox_prod',
        title: oxProdTitle,
        spinLabel: `氧化产物 · E°=${anode.e0Volt.toFixed(2)}V`,
        notes: `${anode.redFormula} 失去 ${nTransferred}e⁻ 被氧化；${balancedEquation}`,
        graph: oxProdGraph,
      },
      {
        tempKey: 'redox_red_prod',
        title: redProdTitle,
        spinLabel: `还原产物 · E°=${cathode.e0Volt.toFixed(2)}V`,
        notes: `${cathode.oxFormula} 得到 ${nTransferred}e⁻ 被还原；${cathode.phenomenon}`,
        graph: redProdGraph,
      },
    ],
    newEdges: [
      {
        reactantRefs,
        productRefs: ['new:redox_ox_prod', 'new:redox_red_prod'],
        // 若已拼装旁观盐，交由全局有理数配平器自动计算最简整式化学计量比
        ...(pairedWithSpectator
          ? {}
          : {
              reactantCoeffs,
              reactantEquivs: reactantCoeffs.map((c) => Number((c / reactantCoeffs[0]).toFixed(2))),
              productCoeffs: [aProdCoeff, cProdCoeff],
            }),
        reagentsText: `ΔE° = +${deltaE0Volt.toFixed(2)} V · ΔG° = ${deltaG0KjMol.toFixed(1)} kJ/mol`,
        stepLabel: '氧化还原',
        yieldPercent: deltaE0Volt > 0.4 ? 95 : 85,
        arrowKind: 'forward',
      },
    ],
  };

  return {
    matched: true,
    spontaneous: true,
    cathode,
    anode,
    deltaE0Volt,
    deltaG0KjMol,
    electronsTransferred: nTransferred,
    balancedEquation,
    cathodeNodeRoleIndex: oxSide.idx,
    anodeNodeRoleIndex: redSide.idx,
    cathodeReactantCoeff: cReactCoeff,
    anodeReactantCoeff: aReactCoeff,
    cathodeProductCoeff: cProdCoeff,
    anodeProductCoeff: aProdCoeff,
    verdictSummary,
    deduction,
  };
}
