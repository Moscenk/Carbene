import { computeSummary } from '../kernel/localKernel';
import type { CanvasNode } from '../kernel/types';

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
