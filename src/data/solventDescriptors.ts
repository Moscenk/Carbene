import { computeSummary } from '../kernel/localKernel';
import type { CanvasNode, ChemGraph } from '../kernel/types';

export interface SolventDescriptor {
  id: string;
  nameZh: string;
  smiles: string;
  /** 298 K 相对介电常数 ε */
  dielectricEps: number;
  /** 是否为氢键给体质子性溶剂 */
  protic: boolean;
  /** Gutmann 给体数 DN (kcal/mol)，衡量配位与阳离子溶剂化能力 */
  donorNumber: number;
  /** 溶剂自身质子酸性 pKa（非质子惰性烃类取 >= 35） */
  pka: number;
  /** 是否与水互溶 */
  waterMiscible: boolean;
  /** 常压沸点 (K) */
  boilingPointK: number;
}

/**
 * Carbene 统一溶剂六维理化描述符表，用于替代基于溶剂名的零散特判：
 * - 质子淬灭门控（Stage 0.5）
 * - SN2 / SN1 / 离子沉淀驱动的活化能垒与平衡修正
 * - 常压沸点物理上限预警
 */
export const SOLVENT_DESCRIPTORS: Record<string, SolventDescriptor> = {
  neat: {
    id: 'neat',
    nameZh: '无溶剂 (Neat)',
    smiles: '',
    dielectricEps: 2.0,
    protic: false,
    donorNumber: 0,
    pka: 50,
    waterMiscible: false,
    boilingPointK: 9999,
  },
  water: {
    id: 'water',
    nameZh: '水 (H₂O)',
    smiles: 'O',
    dielectricEps: 78.4,
    protic: true,
    donorNumber: 18.0,
    pka: 15.7,
    waterMiscible: true,
    boilingPointK: 373.15,
  },
  protic_alcohol: {
    id: 'protic_alcohol',
    nameZh: '质子醇 (MeOH/EtOH)',
    smiles: 'CCO',
    dielectricEps: 24.5,
    protic: true,
    donorNumber: 19.2,
    pka: 16.0,
    waterMiscible: true,
    boilingPointK: 351.45,
  },
  dmso: {
    id: 'dmso',
    nameZh: '二甲基亚砜 (DMSO)',
    smiles: 'CS(C)=O',
    dielectricEps: 46.7,
    protic: false,
    donorNumber: 29.8,
    pka: 35.0,
    waterMiscible: true,
    boilingPointK: 462.15,
  },
  dmf: {
    id: 'dmf',
    nameZh: 'N,N-二甲基甲酰胺 (DMF)',
    smiles: 'CN(C)C=O',
    dielectricEps: 36.7,
    protic: false,
    donorNumber: 26.6,
    pka: 38.0,
    waterMiscible: true,
    boilingPointK: 426.15,
  },
  acetonitrile: {
    id: 'acetonitrile',
    nameZh: '乙腈 (MeCN)',
    smiles: 'CC#N',
    dielectricEps: 37.5,
    protic: false,
    donorNumber: 14.1,
    pka: 25.0,
    waterMiscible: true,
    boilingPointK: 354.75,
  },
  dcm: {
    id: 'dcm',
    nameZh: '二氯甲烷 (DCM)',
    smiles: 'ClCCl',
    dielectricEps: 8.9,
    protic: false,
    donorNumber: 1.0,
    pka: 42.0,
    waterMiscible: false,
    boilingPointK: 312.75,
  },
  anhydrous_thf: {
    id: 'anhydrous_thf',
    nameZh: '无水四氢呋喃 (THF)',
    smiles: 'C1CCOC1',
    dielectricEps: 7.58,
    protic: false,
    donorNumber: 20.0,
    pka: 45.0,
    waterMiscible: true,
    boilingPointK: 339.15,
  },
  toluene: {
    id: 'toluene',
    nameZh: '甲苯 (Toluene)',
    smiles: 'Cc1ccccc1',
    dielectricEps: 2.38,
    protic: false,
    donorNumber: 0.1,
    pka: 43.0,
    waterMiscible: false,
    boilingPointK: 383.75,
  },
  ccl4: {
    id: 'ccl4',
    nameZh: '四氯化碳 (CCl₄)',
    smiles: 'ClC(Cl)(Cl)Cl',
    dielectricEps: 2.24,
    protic: false,
    donorNumber: 0.0,
    pka: 50.0,
    waterMiscible: false,
    boilingPointK: 349.85,
  },
  liquid_nh3: {
    id: 'liquid_nh3',
    nameZh: '液氨 (NH₃)',
    smiles: 'N',
    dielectricEps: 22.4,
    protic: true,
    donorNumber: 59.0,
    pka: 33.0,
    waterMiscible: true,
    boilingPointK: 239.82,
  },
  formic_acid: {
    id: 'formic_acid',
    nameZh: '甲酸 (HCOOH)',
    smiles: 'O=CO',
    dielectricEps: 58.5,
    protic: true,
    donorNumber: 19.0,
    pka: 3.75,
    waterMiscible: true,
    boilingPointK: 373.95,
  },
  acetic_acid: {
    id: 'acetic_acid',
    nameZh: '乙酸 (AcOH)',
    smiles: 'CC(=O)O',
    dielectricEps: 6.15,
    protic: true,
    donorNumber: 20.0,
    pka: 4.76,
    waterMiscible: true,
    boilingPointK: 391.05,
  },
};

export interface SolventInterferenceReport {
  descriptor: SolventDescriptor;
  /** 是否触发质子溶剂剧烈淬灭（如 LiAlH4 / NaH / RMgBr 遇水/醇） */
  proticQuench: boolean;
  /** 触发溶剂反应性/配伍危险警告 */
  hazardWarnings: string[];
  /** 是否存在试剂自带水相（如 30% 双氧水、浓盐酸） */
  hasAqueousPhase: boolean;
  /** 设定温度是否超出常压沸点 */
  aboveBoilingPoint: boolean;
  /** 对 SN2 阴离子亲核取代的活化能垒修正 ΔΔG‡ (kJ/mol)：极性非质子 < 0，质子 > 0 */
  sn2BarrierShiftKj: number;
  /** 对 SN1 / 碳正离子解离路径的活化能垒修正 ΔΔG‡ (kJ/mol) */
  sn1BarrierShiftKj: number;
  /** 低介电有机溶剂中的无机盐沉淀热力学驱动项 ΔG_ppt (kJ/mol) */
  saltPrecipitationDriveKj: number;
}

const STRONG_HYDRIDE_OR_ORGANOMETAL_FORMULAS = new Set([
  'AlH4Li', 'LiAlH4', 'HNa', 'NaH', 'HK', 'KH', 'HLi', 'LiH',
  'C4H9Li', 'CH3Li', 'CH3BrMg', 'C2H5BrMg', 'C6H5BrMg',
]);

export function getSolventDescriptor(solventId?: string): SolventDescriptor {
  const key = (solventId ?? 'neat').trim().toLowerCase();
  return SOLVENT_DESCRIPTORS[key] ?? SOLVENT_DESCRIPTORS.neat;
}

/**
 * Stage 0.5 溶剂效应与相容性前置评估器：
 * 在主反应推演前检查质子淬灭、危险溶剂配伍、两相水溶液、常压沸点及 SN2/SN1 能垒偏移。
 */
export function evaluateSolventInterference(
  nodes: CanvasNode[],
  solventId: string,
  tempK: number
): SolventInterferenceReport {
  const desc = getSolventDescriptor(solventId);
  const hazardWarnings: string[] = [];
  let proticQuench = false;
  let hasAqueousPhase = desc.id === 'water';

  const formulas = nodes.map((n) => computeSummary(n.graph).formula);
  const titles = nodes.map((n) => (n.title ?? '').toLowerCase());

  // 1. 试剂自带水相识别（如 30% 双氧水、浓盐酸、饱和食盐水）
  if (titles.some((t) => /30%|双氧水|浓盐酸|稀盐酸|水溶液|饱和食盐水|aq\.|aqueous/.test(t))) {
    hasAqueousPhase = true;
  }

  // 2. 质子溶剂淬灭检查（pKa_conj > solvent.pKa + 5）
  const hasWaterSensitiveHydride = nodes.some((n, i) => {
    const f = formulas[i];
    if (STRONG_HYDRIDE_OR_ORGANOMETAL_FORMULAS.has(f)) return true;
    // 检测 C-Mg / C-Li 键（格氏试剂 / 有机锂）
    const atomById = new Map(n.graph.atoms.map((a) => [a.id, a]));
    return n.graph.bonds.some((b) => {
      const a1 = atomById.get(b.from);
      const a2 = atomById.get(b.to);
      if (!a1 || !a2) return false;
      const zs = [a1.atomic_num, a2.atomic_num];
      return zs.includes(6) && (zs.includes(3) || zs.includes(12));
    });
  });

  if (hasWaterSensitiveHydride && (desc.protic && desc.pka <= 18)) {
    proticQuench = true;
    hazardWarnings.push(
      `溶剂质子淬灭：强氢化物/有机金属在质子溶剂「${desc.nameZh}」(pKa≈${desc.pka}) 中会优先发生剧烈质子化淬灭并放气`
    );
  }

  // 3. 特定高危溶剂配伍（NaH + DMF 高温；叠氮化物 + DCM）
  const hasNaH = formulas.some((f) => f === 'HNa' || f === 'NaH');
  if (hasNaH && desc.id === 'dmf' && tempK >= 323.15) {
    hazardWarnings.push('热失控预警：NaH 在 DMF 中升温（≥ 50 °C）存在剧烈放热分解与爆炸风险，建议改用 THF 或严格控温');
  }
  const hasAzide = formulas.some((f) => f === 'N3Na' || f === 'NaN3' || f === 'KN3') || titles.some((t) => /叠氮|azide/.test(t));
  if (hasAzide && desc.id === 'dcm') {
    hazardWarnings.push('爆炸风险：叠氮化物在二氯甲烷 (DCM) 中可原位生成极易爆的二叠氮甲烷 CH₂(N₃)₂，严禁浓缩');
  }

  // 4. 常压沸点物理上限检查
  const aboveBoilingPoint = desc.id !== 'neat' && Number.isFinite(tempK) && tempK > desc.boilingPointK + 15;
  if (aboveBoilingPoint) {
    hazardWarnings.push(
      `温度超沸点：设定温度 ${Math.round(tempK)} K 高于「${desc.nameZh}」常压沸点 (${Math.round(desc.boilingPointK)} K)，常规常压回流无法达到，需改用高沸点溶剂或封管/高压釜`
    );
  }

  // 5. 基于介电常数与质子性的连续动力学修正项
  const sn2BarrierShiftKj = desc.protic
    ? +14.0
    : desc.dielectricEps >= 30
      ? -12.0
      : desc.dielectricEps >= 7
        ? -3.0
        : +5.0;

  const sn1BarrierShiftKj = desc.protic
    ? -16.0
    : desc.dielectricEps >= 30
      ? -6.0
      : +12.0;

  const saltPrecipitationDriveKj =
    !desc.protic && desc.dielectricEps <= 40 && desc.id !== 'neat' ? -15.0 : 0.0;

  return {
    descriptor: desc,
    proticQuench,
    hazardWarnings,
    hasAqueousPhase,
    aboveBoilingPoint,
    sn2BarrierShiftKj,
    sn1BarrierShiftKj,
    saltPrecipitationDriveKj,
  };
}

export interface SolventCardMatch {
  solventId: string;
  descriptor: SolventDescriptor;
  /** true 表示经典惰性非质子溶剂（DMSO/DMF/MeCN/DCM/CHCl3/CCl4/THF/Et2O/1,4-二氧六环），通常仅作反应介质 */
  isInertAprotic: boolean;
  reason: string;
}

/**
 * 识别画布上的单个物质卡片是否对应已知反应溶剂。
 * 对同分异构体做严格结构检查（如区分乙醇 vs 二甲醚、THF vs 丁醛/丁酮、1,4-二氧六环 vs 乙酸乙酯），防止误判。
 */
export function identifySolventCard(input: {
  graph?: ChemGraph;
  formula?: string;
  title?: string;
}): SolventCardMatch | null {
  const g = input.graph;
  const formula = (input.formula ?? (g ? computeSummary(g).formula : '')).trim();
  const titleNorm = (input.title ?? '').trim().toLowerCase();

  // 显式排除催化剂/自由基/离子盐/聚合物卡片
  if (/(?:催化剂|catalyst|\bcat\.)/i.test(input.title ?? '')) return null;
  if (g) {
    if (g.atoms.some((a) => (a.formal_charge ?? 0) !== 0 || (a.radical_electrons ?? 0) > 0)) {
      return null;
    }
    if (g.atoms.some((a) => a.atomic_num === 0)) {
      return null;
    }
  }

  const heavyAtoms = g ? g.atoms.filter((a) => a.atomic_num > 1) : [];
  const hasOh = g
    ? g.atoms.some((a) => a.atomic_num === 8 && (a.implicit_h ?? 0) > 0) ||
      g.bonds.some((b) => {
        const u = g.atoms.find((a) => a.id === b.from);
        const v = g.atoms.find((a) => a.id === b.to);
        return (u?.atomic_num === 8 && v?.atomic_num === 1) || (v?.atomic_num === 8 && u?.atomic_num === 1);
      })
    : false;
  const hasCarbonyl = g
    ? g.bonds.some((b) => {
        if (b.order !== 2) return false;
        const u = g.atoms.find((a) => a.id === b.from);
        const v = g.atoms.find((a) => a.id === b.to);
        return (u?.atomic_num === 6 && v?.atomic_num === 8) || (v?.atomic_num === 6 && u?.atomic_num === 8);
      })
    : false;

  const mk = (solventId: string, isInertAprotic: boolean, reason: string): SolventCardMatch => ({
    solventId,
    descriptor: getSolventDescriptor(solventId),
    isInertAprotic,
    reason,
  });

  // 1. 经典惰性非质子溶剂
  if (formula === 'C2H6OS') {
    const hasSO = !g || g.bonds.some((b) => {
      const u = g.atoms.find((a) => a.id === b.from);
      const v = g.atoms.find((a) => a.id === b.to);
      return (u?.atomic_num === 16 && v?.atomic_num === 8) || (v?.atomic_num === 16 && u?.atomic_num === 8);
    });
    if (hasSO && !hasOh) return mk('dmso', true, '二甲基亚砜 (DMSO)');
  }
  if (formula === 'C3H7NO') {
    const isDmf = /dmf|二甲基甲酰胺|dimethylformamide/.test(titleNorm) || (hasCarbonyl && !hasOh);
    if (isDmf) return mk('dmf', true, 'N,N-二甲基甲酰胺 (DMF)');
  }
  if (formula === 'C2H3N') {
    const hasCNTriple = !g || g.bonds.some((b) => {
      if (b.order !== 3) return false;
      const u = g.atoms.find((a) => a.id === b.from);
      const v = g.atoms.find((a) => a.id === b.to);
      return (u?.atomic_num === 6 && v?.atomic_num === 7) || (v?.atomic_num === 6 && u?.atomic_num === 7);
    });
    if (hasCNTriple) return mk('acetonitrile', true, '乙腈 (MeCN)');
  }
  if (formula === 'CH2Cl2') return mk('dcm', true, '二氯甲烷 (DCM)');
  if (formula === 'CHCl3') return mk('dcm', true, '氯仿 (CHCl₃)');
  if (formula === 'CCl4') return mk('ccl4', true, '四氯化碳 (CCl₄)');
  if (formula === 'C4H8O') {
    // 严格区分 THF（5 元环醚，无 C=O、无 O-H、5 个重原子成环）vs 丁醛/丁酮/巴豆醇
    const isThf = !g || (heavyAtoms.length === 5 && g.bonds.filter((b) => {
      const u = g.atoms.find((a) => a.id === b.from);
      const v = g.atoms.find((a) => a.id === b.to);
      return (u?.atomic_num ?? 0) > 1 && (v?.atomic_num ?? 0) > 1;
    }).length === 5 && !hasCarbonyl && !hasOh);
    if (isThf) return mk('anhydrous_thf', true, '四氢呋喃 (THF)');
  }
  if (formula === 'C4H10O') {
    // 严格区分乙醚（无 O-H）vs 丁醇
    if (!hasOh && (!g || heavyAtoms.length === 5)) return mk('anhydrous_thf', true, '乙醚 (Et₂O)');
  }
  if (formula === 'C4H8O2') {
    // 严格区分 1,4-二氧六环（6 重原子环醚，无 C=O、无 O-H）vs 乙酸乙酯/丁酸
    const isDioxane = !g
      ? /二氧六环|dioxane/.test(titleNorm)
      : heavyAtoms.length === 6 && !hasCarbonyl && !hasOh && g.bonds.filter((b) => {
          const u = g.atoms.find((a) => a.id === b.from);
          const v = g.atoms.find((a) => a.id === b.to);
          return (u?.atomic_num ?? 0) > 1 && (v?.atomic_num ?? 0) > 1;
        }).length === 6;
    if (isDioxane) return mk('anhydrous_thf', true, '1,4-二氧六环');
  }

  // 2. 可兼作反应物的双角色溶剂（水、醇、芳烃、液氨）
  if (formula === 'H2O') return mk('water', false, '水 (H₂O)');
  if ((formula === 'CH4O' || formula === 'C2H6O' || formula === 'C3H8O') && (!g || hasOh)) {
    return mk('protic_alcohol', false, formula === 'CH4O' ? '甲醇 (MeOH)' : formula === 'C2H6O' ? '乙醇 (EtOH)' : '丙醇/异丙醇');
  }
  if (formula === 'C7H8') {
    const isTol = !g || (heavyAtoms.length === 7 && g.bonds.some((b) => b.order === 1.5 || b.order === 2));
    if (isTol) return mk('toluene', false, '甲苯 (Toluene)');
  }
  if (formula === 'C6H6') {
    const isBenzene = !g || (heavyAtoms.length === 6 && g.bonds.some((b) => b.order === 1.5 || b.order === 2));
    if (isBenzene) return mk('toluene', false, '苯 (Benzene)');
  }
  if (formula === 'C6H14' && (!g || heavyAtoms.length === 6)) {
    return mk('toluene', true, '正己烷 (Hexane)');
  }
  if (formula === 'H3N' || formula === 'NH3') {
    if (/液氨|liquid\s*nh3|nh3\(l\)/.test(titleNorm)) {
      return mk('liquid_nh3', false, '液氨 (NH₃)');
    }
  }
  if (formula === 'CH2O2' && (!g || (hasCarbonyl && hasOh))) {
    return mk('formic_acid', false, '甲酸 (HCOOH)');
  }
  if (formula === 'C2H4O2' && (!g || (hasCarbonyl && hasOh))) {
    return mk('acetic_acid', false, '乙酸 (AcOH)');
  }
  if (formula === 'C3H6O' && (!g || (hasCarbonyl && !hasOh))) {
    return mk('acetonitrile', false, '丙酮 (Acetone)');
  }
  if (formula === 'C4H8O2' && (!g || (hasCarbonyl && !hasOh))) {
    return mk('dcm', true, '乙酸乙酯 (EtOAc)');
  }
  if (formula === 'C5H5N') {
    return mk('dmf', false, '吡啶 (Pyridine)');
  }

  return null;
}

/**
 * 从选中的画布物质卡片中自动识别潜在溶剂卡片。
 * 优先采用惰性非质子溶剂，其次采用质子/芳烃等双角色溶剂。
 */
export function inferSolventFromNodes(nodes: CanvasNode[]): {
  solvent: string | null;
  solventIds: Set<string>;
  inertSolventIds: Set<string>;
  matches: Map<string, SolventCardMatch>;
} {
  const solventIds = new Set<string>();
  const inertSolventIds = new Set<string>();
  const matches = new Map<string, SolventCardMatch>();
  let primaryInert: string | null = null;
  let primaryDual: string | null = null;

  for (const n of nodes) {
    const hit = identifySolventCard({ graph: n.graph, title: n.title });
    if (!hit) continue;
    solventIds.add(n.id);
    matches.set(n.id, hit);
    if (hit.isInertAprotic) {
      inertSolventIds.add(n.id);
      if (!primaryInert) primaryInert = hit.solventId;
    } else if (!primaryDual) {
      primaryDual = hit.solventId;
    }
  }

  return {
    solvent: primaryInert ?? primaryDual,
    solventIds,
    inertSolventIds,
    matches,
  };
}

export function collectSpectatorSolventIds(
  solventIds: Set<string>,
  edges: Array<{ reactantRefs: string[] }>,
  catalystNodeIds?: string[]
): string[] {
  const used = new Set<string>(catalystNodeIds ?? []);
  for (const e of edges) {
    for (const r of e.reactantRefs) {
      if (r.startsWith('existing:')) used.add(r.slice('existing:'.length));
    }
  }
  const out: string[] = [];
  for (const sid of solventIds) {
    if (!used.has(sid)) out.push(sid);
  }
  return out;
}

export function resolveEffectiveSolventWithNodes<T extends CanvasNode>(
  nodes: T[],
  baseSolvent: string,
  hasConflict: (nonSolventNodes: T[], candidateSolvent: string) => boolean
): { effectiveSolvent: string; solventIds: Set<string> } {
  const inferred = inferSolventFromNodes(nodes);
  if (baseSolvent && baseSolvent !== 'neat') {
    return { effectiveSolvent: baseSolvent, solventIds: inferred.solventIds };
  }
  if (!inferred.solvent) {
    return { effectiveSolvent: baseSolvent, solventIds: inferred.solventIds };
  }
  const nonSolv = nodes.filter((n) => !inferred.solventIds.has(n.id));
  const conflict = nonSolv.length > 0 && hasConflict(nonSolv, inferred.solvent);
  return {
    effectiveSolvent: conflict ? baseSolvent : inferred.solvent,
    solventIds: inferred.solventIds,
  };
}

export function attachSolventCardsToEdges(
  createdEdges: Array<{
    reactants: Array<{ node_id: string; coeff: number; equiv: number; mass_g: number | null; moles_mmol: number; is_limiting: boolean }>;
    products: Array<{ node_id: string }>;
    solvents?: Array<{ node_id: string; coeff: number; equiv: number; mass_g: number | null; moles_mmol: number; is_limiting: boolean }>;
  }>,
  selectedNodes: CanvasNode[],
  createdNodeById: Map<string, CanvasNode>,
  allEdgeReactantIds: Set<string>,
  solventNodeIds: string[] | undefined,
  droppedDuplicateProductIds: Set<string>
): void {
  const effectiveSolventIdSet = new Set<string>(solventNodeIds ?? []);
  if (effectiveSolventIdSet.size === 0) return;
  for (const ce of createdEdges) {
    const edgeReactantIds = new Set(ce.reactants.map((r) => r.node_id));
    const solventEntries = [...(ce.solvents ?? [])];
    const existingSolvIds = new Set(solventEntries.map((s) => s.node_id));
    for (const sn of selectedNodes) {
      if (!effectiveSolventIdSet.has(sn.id)) continue;
      const rFormula = computeSummary(sn.graph).formula;
      const dupProdEntry = ce.products.find((p) => {
        const pn = createdNodeById.get(p.node_id);
        return pn && computeSummary(pn.graph).formula === rFormula;
      });
      if (dupProdEntry && ce.reactants.length > 1 && ce.products.length > 1) {
        droppedDuplicateProductIds.add(dupProdEntry.node_id);
        ce.products = ce.products.filter((p) => p.node_id !== dupProdEntry.node_id);
        ce.reactants = ce.reactants.filter((r) => r.node_id !== sn.id);
        if (!existingSolvIds.has(sn.id)) {
          existingSolvIds.add(sn.id);
          solventEntries.push({ node_id: sn.id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false });
        }
      } else if (!edgeReactantIds.has(sn.id) && !allEdgeReactantIds.has(sn.id) && !existingSolvIds.has(sn.id)) {
        existingSolvIds.add(sn.id);
        solventEntries.push({ node_id: sn.id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false });
      }
    }
    if (solventEntries.length > 0) ce.solvents = solventEntries;
  }
}

export interface CommonSolventCardOption {
  solventId: string;
  nameZh: string;
  nameEn: string;
  shortLabel: string;
  smiles: string;
  /** 安全与易防护评分 1-5（参考 CHEM21 绿色溶剂指南：5=绿色低毒，1=高毒/致癌/受控） */
  safetyScore: number;
  /** 价格与易获取性评分 1-5（5=极廉价易得，1=昂贵或受管制） */
  costScore: number;
}

export const COMMON_SOLVENT_CARDS: CommonSolventCardOption[] = [
  { solventId: 'water', nameZh: '水', nameEn: 'Water', shortLabel: 'H₂O', smiles: 'O', safetyScore: 5, costScore: 5 },
  { solventId: 'protic_alcohol', nameZh: '乙醇', nameEn: 'Ethanol', shortLabel: 'EtOH', smiles: 'CCO', safetyScore: 5, costScore: 5 },
  { solventId: 'dcm', nameZh: '乙酸乙酯', nameEn: 'Ethyl acetate', shortLabel: 'EtOAc', smiles: 'CCOC(=O)C', safetyScore: 5, costScore: 5 },
  { solventId: 'acetonitrile', nameZh: '丙酮', nameEn: 'Acetone', shortLabel: 'Acetone', smiles: 'CC(=O)C', safetyScore: 5, costScore: 5 },
  { solventId: 'acetic_acid', nameZh: '乙酸', nameEn: 'Acetic acid', shortLabel: 'AcOH', smiles: 'CC(=O)O', safetyScore: 4, costScore: 5 },
  { solventId: 'formic_acid', nameZh: '甲酸', nameEn: 'Formic acid', shortLabel: 'HCOOH', smiles: 'O=CO', safetyScore: 4, costScore: 4 },
  { solventId: 'protic_alcohol', nameZh: '甲醇', nameEn: 'Methanol', shortLabel: 'MeOH', smiles: 'CO', safetyScore: 3, costScore: 5 },
  { solventId: 'acetonitrile', nameZh: '乙腈', nameEn: 'Acetonitrile', shortLabel: 'MeCN', smiles: 'CC#N', safetyScore: 4, costScore: 4 },
  { solventId: 'dmso', nameZh: '二甲基亚砜 (DMSO)', nameEn: 'DMSO', shortLabel: 'DMSO', smiles: 'CS(=O)C', safetyScore: 4, costScore: 3 },
  { solventId: 'toluene', nameZh: '甲苯', nameEn: 'Toluene', shortLabel: 'PhMe', smiles: 'Cc1ccccc1', safetyScore: 3, costScore: 4 },
  { solventId: 'anhydrous_thf', nameZh: '四氢呋喃 (THF)', nameEn: 'THF', shortLabel: 'THF', smiles: 'C1CCOC1', safetyScore: 3, costScore: 3 },
  { solventId: 'toluene', nameZh: '正己烷', nameEn: 'Hexane', shortLabel: 'Hexane', smiles: 'CCCCCC', safetyScore: 3, costScore: 4 },
  { solventId: 'anhydrous_thf', nameZh: '乙醚', nameEn: 'Diethyl ether', shortLabel: 'Et₂O', smiles: 'CCOCC', safetyScore: 2, costScore: 3 },
  { solventId: 'dmf', nameZh: 'N,N-二甲基甲酰胺 (DMF)', nameEn: 'DMF', shortLabel: 'DMF', smiles: 'CN(C)C=O', safetyScore: 2, costScore: 4 },
  { solventId: 'dcm', nameZh: '二氯甲烷', nameEn: 'Dichloromethane', shortLabel: 'DCM', smiles: 'ClCCl', safetyScore: 2, costScore: 4 },
  { solventId: 'anhydrous_thf', nameZh: '1,4-二氧六环', nameEn: '1,4-Dioxane', shortLabel: 'Dioxane', smiles: 'C1COCCO1', safetyScore: 2, costScore: 2 },
  { solventId: 'dmf', nameZh: '吡啶', nameEn: 'Pyridine', shortLabel: 'Py', smiles: 'c1ccncc1', safetyScore: 2, costScore: 3 },
  { solventId: 'dcm', nameZh: '氯仿', nameEn: 'Chloroform', shortLabel: 'CHCl₃', smiles: 'ClC(Cl)Cl', safetyScore: 1, costScore: 3 },
  { solventId: 'liquid_nh3', nameZh: '液氨', nameEn: 'Liquid NH3', shortLabel: 'NH₃(l)', smiles: 'N', safetyScore: 1, costScore: 2 },
  { solventId: 'ccl4', nameZh: '四氯化碳', nameEn: 'Carbon tetrachloride', shortLabel: 'CCl₄', smiles: 'ClC(Cl)(Cl)Cl', safetyScore: 1, costScore: 2 },
];

export interface RankedSolventOption extends CommonSolventCardOption {
  effectScore: number;
  isRecommended: boolean;
  isAvoid: boolean;
}

/**
 * 综合排序溶剂列表：效果与加速优先 > 低毒与易防护次之 > 价格与易获取性再次之。
 */
export function rankSolventsForReaction(
  rec: { solvent: string; avoidSolvents: string[]; alternatives?: Array<{ solvent: string }> },
  query?: string,
  limit = 10
): RankedSolventOption[] {
  const qLow = (query ?? '').trim().toLowerCase();
  const avoidSet = new Set(rec.avoidSolvents);
  const altSet = new Set((rec.alternatives ?? []).map((a) => a.solvent));
  const recDesc = getSolventDescriptor(rec.solvent);
  const pool = !qLow
    ? COMMON_SOLVENT_CARDS
    : COMMON_SOLVENT_CARDS.filter(
        (o) =>
          o.nameZh.toLowerCase().includes(qLow) ||
          o.nameEn.toLowerCase().includes(qLow) ||
          o.shortLabel.toLowerCase().includes(qLow) ||
          o.smiles.toLowerCase().includes(qLow)
      );
  const scored: RankedSolventOption[] = pool.map((opt) => {
    const isAvoid = avoidSet.has(opt.solventId);
    const isRecommended = !isAvoid && rec.solvent !== 'neat' && opt.solventId === rec.solvent;
    const isAlt = !isAvoid && !isRecommended && altSet.has(opt.solventId);
    const d = getSolventDescriptor(opt.solventId);
    let effectScore = 55;
    if (isAvoid) effectScore = -100;
    else if (isRecommended) effectScore = opt.safetyScore <= 1 ? 84 : 100;
    else if (isAlt) effectScore = 88;
    else if (rec.solvent !== 'neat') {
      const sameProtic = d.protic === recDesc.protic;
      const polarDiff = Math.abs(Math.log10(Math.max(1.5, d.dielectricEps)) - Math.log10(Math.max(1.5, recDesc.dielectricEps)));
      if (sameProtic && polarDiff < 0.45) effectScore = 78;
      else if (sameProtic) effectScore = 66;
      else if (opt.safetyScore >= 4) effectScore = 62; // 绿色无冲突质子/非质子通用备选（如水/乙醇）不被同类冗余溶剂挤出前10
    }
    return { ...opt, effectScore, isRecommended, isAvoid };
  });
  scored.sort((a, b) =>
    b.effectScore - a.effectScore ||
    b.safetyScore - a.safetyScore ||
    b.costScore - a.costScore
  );
  if (qLow) return scored;
  // 适度去重同类 solventId（除主推荐外，每个溶剂类别优先展示 1 个最优代表进入前 10，其余排后）
  const seenFamily = new Map<string, number>();
  const primaryPass: RankedSolventOption[] = [];
  const overflowPass: RankedSolventOption[] = [];
  for (const item of scored) {
    const count = seenFamily.get(item.solventId) ?? 0;
    const maxInTop = item.isRecommended ? 2 : 1;
    if (count < maxInTop && !item.isAvoid) {
      seenFamily.set(item.solventId, count + 1);
      primaryPass.push(item);
    } else {
      overflowPass.push(item);
    }
  }
  return [...primaryPass, ...overflowPass].slice(0, limit);
}

export interface SelectedSpectatorSolvent {
  nodeId: string;
  solventId: string;
  nameZh: string;
  shortLabel: string;
  smiles: string;
}

export interface TwelveSlotSolventItem {
  key: string;
  kind: 'selected' | 'none' | 'solvent' | 'other';
  labelZh: string;
  labelEn: string;
  badge?: string;
  title: string;
  option?: RankedSolventOption;
  selected?: SelectedSpectatorSolvent;
  highlighted?: boolean;
  isAvoid?: boolean;
}

/**
 * 判定已选卡片中是否已包含「反应前后不消耗且能溶解其余反应物」的合适溶剂卡片。
 * 若无法确定是否消耗或能否溶解其余反应物，一律保守视为常规反应物并返回 null（显示「无」）。
 */
export function detectSelectedSpectatorSolvent(
  pickedNodes: CanvasNode[],
  avoidSolvents: string[]
): SelectedSpectatorSolvent | null {
  if (pickedNodes.length < 2) return null;
  const avoidSet = new Set(avoidSolvents);
  const hasBond = (n: CanvasNode, z1: number, z2: number, minOrder = 1) =>
    n.graph.bonds.some((b) => {
      if (b.order < minOrder) return false;
      const a = n.graph.atoms.find((x) => x.id === b.from);
      const c = n.graph.atoms.find((x) => x.id === b.to);
      return (a?.atomic_num === z1 && c?.atomic_num === z2) || (a?.atomic_num === z2 && c?.atomic_num === z1);
    });
  for (const n of pickedNodes) {
    const m = identifySolventCard({ graph: n.graph, title: n.title });
    if (!m || avoidSet.has(m.solventId)) continue;
    const others = pickedNodes.filter((o) => o.id !== n.id);
    const othersAllInorganicIonic = others.every(
      (o) => !o.graph.atoms.some((a) => a.atomic_num === 6) && o.graph.atoms.some((a) => a.formal_charge !== 0 || [3, 11, 12, 19, 20, 26, 29, 30, 47, 56].includes(a.atomic_num))
    );
    // 非极性溶剂无法溶解纯无机离子盐
    if (othersAllInorganicIonic && m.descriptor.dielectricEps < 15) continue;
    if (!m.isInertAprotic) {
      // 双角色溶剂保守检查：存在明显消耗反应时视作常规反应物
      const hasAcylHalide = others.some((o) => hasBond(o, 6, 8, 2) && (hasBond(o, 6, 17, 1) || hasBond(o, 6, 35, 1)));
      const hasCarboxylic = others.some((o) => hasBond(o, 6, 8, 2) && o.graph.atoms.some((a) => a.atomic_num === 8 && (a.implicit_h ?? 0) > 0));
      const hasBase = others.some((o) => o.graph.atoms.some((a) => a.atomic_num === 7) || /氢氧化|hydroxide|naoh|koh|氨|amine/i.test(o.title));
      if (m.solventId === 'water' && hasAcylHalide) continue;
      if (m.solventId === 'protic_alcohol' && (hasAcylHalide || hasCarboxylic)) continue;
      if ((m.solventId === 'formic_acid' || m.solventId === 'acetic_acid') && hasBase) continue;
      if (m.solventId === 'water' && others.every((o) => o.graph.atoms.some((a) => a.atomic_num === 6) && !o.graph.atoms.some((a) => [7, 8, 16].includes(a.atomic_num) || a.formal_charge !== 0))) {
        continue; // 纯非极性烃类不溶于水
      }
    }
    const cardOpt = COMMON_SOLVENT_CARDS.find((c) => c.solventId === m.solventId);
    return {
      nodeId: n.id,
      solventId: m.solventId,
      nameZh: n.title || m.descriptor.nameZh,
      shortLabel: cardOpt?.shortLabel ?? m.descriptor.id.toUpperCase(),
      smiles: cardOpt?.smiles ?? m.descriptor.smiles,
    };
  }
  return null;
}

/**
 * 构建严格的 12 格溶剂下拉菜单：
 * - 默认：1–10 综合推荐溶剂，11「无」，12「其他…」
 * - 已选定：1「已选定」，2–10 其余推荐溶剂（或若推荐无溶剂则 2「无」、3–11 其余推荐），12「其他…」
 * - 无需溶剂（rec.solvent === 'neat'）：1「无」，2–11 推荐溶剂，12「其他…」
 */
export function buildTwelveSlotSolventMenu(
  rec: { solvent: string; avoidSolvents: string[]; reason?: string },
  selected: SelectedSpectatorSolvent | null,
  query?: string
): TwelveSlotSolventItem[] {
  const qTrim = (query ?? '').trim();
  const isNeatRec = rec.solvent === 'neat';
  const rankedAll = rankSolventsForReaction(rec, query, 20).filter(
    (o) => !selected || (o.solventId !== selected.solventId && o.smiles !== selected.smiles)
  );
  const toItem = (opt: RankedSolventOption, rankNum: number): TwelveSlotSolventItem => ({
    key: `solv-${opt.solventId}-${opt.smiles}`,
    kind: 'solvent',
    labelZh: `${rankNum}. ${opt.nameZh.replace(/\s*\(.*\)$/, '')}`,
    labelEn: `${rankNum}. ${opt.nameEn}`,
    badge: opt.isRecommended ? '优' : opt.safetyScore >= 5 ? '绿' : opt.shortLabel,
    title: `${opt.nameZh} (${opt.smiles}) · 效果${opt.effectScore} / 安全${opt.safetyScore}★ / 经济${opt.costScore}★`,
    option: opt,
    highlighted: opt.isRecommended,
    isAvoid: opt.isAvoid,
  });
  const selectedItem: TwelveSlotSolventItem | null = selected
    ? {
        key: `selected-${selected.nodeId}`,
        kind: 'selected',
        labelZh: `已选定 · ${selected.nameZh.replace(/\s*\(.*\)$/, '')}`,
        labelEn: `Selected · ${selected.shortLabel}`,
        badge: '当前',
        title: `已选溶剂卡片：${selected.nameZh}（反应前后不消耗且可溶解体系）`,
        selected,
        highlighted: true,
      }
    : null;
  const noneItem: TwelveSlotSolventItem = {
    key: 'solvent-none',
    kind: 'none',
    labelZh: '无',
    labelEn: 'None',
    badge: isNeatRec ? '推荐' : 'Neat',
    title: isNeatRec ? `推荐无溶剂（${rec.reason || '当前体系无需溶剂'}）` : '不使用溶剂（Neat）',
    highlighted: !selected && isNeatRec,
  };
  const otherItem: TwelveSlotSolventItem = {
    key: 'solvent-other',
    kind: 'other',
    labelZh: '其他…',
    labelEn: 'Other…',
    title: '打开添加物质界面选择任意其他溶剂',
  };

  if (qTrim) {
    return [...rankedAll.slice(0, 10).map((o, i) => toItem(o, i + 1)), noneItem, otherItem];
  }
  if (selectedItem && isNeatRec) {
    return [selectedItem, noneItem, ...rankedAll.slice(0, 9).map((o, i) => toItem(o, i + 1)), otherItem];
  }
  if (selectedItem) {
    return [selectedItem, ...rankedAll.slice(0, 9).map((o, i) => toItem(o, i + 1)), noneItem, otherItem];
  }
  if (isNeatRec) {
    return [noneItem, ...rankedAll.slice(0, 10).map((o, i) => toItem(o, i + 1)), otherItem];
  }
  return [...rankedAll.slice(0, 10).map((o, i) => toItem(o, i + 1)), noneItem, otherItem];
}

export function inferLegacyEdgeSolvent(
  reagentsText?: string | null,
  reportSolvent?: string | null
): CommonSolventCardOption | null {
  const sid = (reportSolvent ?? '').trim().toLowerCase();
  if (sid && sid !== 'neat' && sid !== 'gas') {
    const byId = COMMON_SOLVENT_CARDS.find((c) => c.solventId === sid);
    if (byId) return byId;
  }
  const txt = (reagentsText ?? '').trim();
  if (!txt) return null;
  const rules: Array<[RegExp, string]> = [
    [/甲酸|formic\s*acid|\bhcooh\b/i, 'O=CO'],
    [/乙酸|冰醋酸|acetic\s*acid|\bacoh\b/i, 'CC(=O)O'],
    [/\bdmso\b|二甲基亚砜/i, 'CS(=O)C'],
    [/\bdmf\b|二甲基甲酰胺/i, 'CN(C)C=O'],
    [/\bmecn\b|acetonitrile|乙腈/i, 'CC#N'],
    [/\bdcm\b|ch2cl2|二氯甲烷/i, 'ClCCl'],
    [/\bthf\b|四氢呋喃/i, 'C1CCOC1'],
    [/ccl4|四氯化碳/i, 'ClC(Cl)(Cl)Cl'],
    [/chcl3|氯仿/i, 'ClC(Cl)Cl'],
    [/\betoac\b|乙酸乙酯/i, 'CCOC(=O)C'],
    [/甲苯|toluene/i, 'Cc1ccccc1'],
    [/乙醇|\betoh\b|ethanol/i, 'CCO'],
    [/甲醇|\bmeoh\b|methanol/i, 'CO'],
    [/乙醚|\bet2o\b/i, 'CCOCC'],
    [/二氧六环|dioxane/i, 'C1COCCO1'],
    [/吡啶|pyridine/i, 'c1ccncc1'],
    [/液氨|liquid\s*nh3/i, 'N'],
    [/水溶液|\baq\.?\b|水相|h2o(?![0-9])|(?<![一二三四五六七八九十双过])水(?=[\s,，/·]|$)/i, 'O'],
  ];
  for (const [re, smi] of rules) {
    if (re.test(txt)) return COMMON_SOLVENT_CARDS.find((c) => c.smiles === smi) ?? null;
  }
  return null;
}

const normalizeSolventBaseName = (label?: string | null): string =>
  (label ?? '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s*（[^）]*）\s*/g, ' ')
    .trim()
    .split(/\s+/)[0]
    ?.toLowerCase() ?? '';

/**
 * 仅在「当前选中节点」或「当前展开反应边已挂载溶剂」作用域内查找可复用的同名同种溶剂卡片。
 * 绝不扫描或拉取画布上其他反应/其他位置的溶剂卡片，并严格区分同一 solventId 桶下的不同溶剂（如甲苯 vs 苯 vs 正己烷、THF vs 乙醚）。
 */
export function findScopedReusableSolventNodeId(params: {
  nodes: CanvasNode[];
  selectedNodeIds: string[];
  openEdgeSolventNodeIds?: string[];
  option: { nameZh: string; smiles?: string; solventId?: string };
}): string | null {
  const { nodes, selectedNodeIds, openEdgeSolventNodeIds, option } = params;
  const scopedIds = new Set<string>([...selectedNodeIds, ...(openEdgeSolventNodeIds ?? [])]);
  if (scopedIds.size === 0) return null;

  const targetBase = normalizeSolventBaseName(option.nameZh);
  if (!targetBase) return null;

  for (const n of nodes) {
    if (!scopedIds.has(n.id)) continue;
    const match = identifySolventCard({ graph: n.graph, title: n.title });
    if (option.solventId && (!match || match.solventId !== option.solventId)) continue;
    const nodeBase = normalizeSolventBaseName(n.title);
    const reasonBase = normalizeSolventBaseName(match?.reason);
    if (nodeBase === targetBase || reasonBase === targetBase) {
      return n.id;
    }
  }
  return null;
}

/**
 * 过滤「画布已有物质（选为溶剂）」候选：排除已选中节点及已归属其他反应边的溶剂/催化剂/反应物/产物卡片，防止误把其他反应的卡片拉走。
 */
export function filterUnboundCanvasSolventChoices(params: {
  nodes: CanvasNode[];
  edges: Array<{
    id: string;
    reactants: Array<{ node_id: string }>;
    products: Array<{ node_id: string }>;
    catalysts?: Array<{ node_id: string }>;
    solvents?: Array<{ node_id: string }>;
  }>;
  selectedNodeIds: string[];
  openEdgeId?: string | null;
  query?: string;
  limit?: number;
}): CanvasNode[] {
  const { nodes, edges, selectedNodeIds, openEdgeId, query, limit = 6 } = params;
  const selectedSet = new Set(selectedNodeIds);
  const boundToOtherEdge = new Set<string>();
  for (const ed of edges) {
    if (openEdgeId && ed.id === openEdgeId) continue;
    for (const r of ed.reactants) boundToOtherEdge.add(r.node_id);
    for (const p of ed.products) boundToOtherEdge.add(p.node_id);
    for (const c of ed.catalysts ?? []) boundToOtherEdge.add(c.node_id);
    for (const s of ed.solvents ?? []) boundToOtherEdge.add(s.node_id);
  }
  const qLow = (query ?? '').trim().toLowerCase();
  return nodes
    .filter(
      (n) =>
        !selectedSet.has(n.id) &&
        !boundToOtherEdge.has(n.id) &&
        (!qLow || n.title.toLowerCase().includes(qLow))
    )
    .slice(0, limit);
}
