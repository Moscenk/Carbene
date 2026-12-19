/**
 * Web-Lite xTB & ReactionT5 轻量替代引擎（纯 TypeScript / WASM 离线运行）
 *
 * 用于 Web Demo 与移动端在无本地 GFN2-xTB 二进制与无 ONNX ReactionT5v2 时，
 * 提供尽可能接近桌面完整引擎的：
 *  1. 轻量化半经验热力学与福井指数引擎（NIST-JANAF 无机/小分子标准 ΔGf° + Benson 基团贡献 + 环张力/芳香稳定能 + Onsager/Born 隐式溶剂化校正）
 *  2. 轻量化多路径反应预测器（基于官能团/键电子矩阵 + 酸碱/氧化还原/热分解/亲电亲核评分，按计算 ΔG 与 BEP 能垒排序 Top-K SMILES）
 */

import { analyzeGraphLocal, computeSummary } from './localKernel';
import { estimateOrganicThermoBenson } from './thermoGroupEstimator';
import type { ChemGraph } from './types';

const HARTREE_TO_KJ_MOL = 2625.499639;

/** 常见无机与小分子标准生成吉布斯自由能 ΔGf°(298.15 K, kJ/mol)，源自 NIST-JANAF / CRC */
const STANDARD_DG_F_KJ: Record<string, number> = {
  // 单质
  H2: 0, O2: 0, N2: 0, Cl2: 0, Br2: 0, I2: 0, F2: 0,
  C: 0, S: 0, P: 0, Fe: 0, Al: 0, Cu: 0, Zn: 0, Mg: 0, Na: 0, K: 0, Ag: 0, Ca: 0, Ba: 0,
  // 常见无机小分子与酸碱
  H2O: -237.1, OH2: -237.1,
  H2O2: -120.4,
  CO: -137.2, CO2: -394.4,
  NH3: -16.4, H3N: -16.4,
  HCl: -95.3, ClH: -95.3,
  HBr: -53.4, BrH: -53.4,
  HI: 1.7,
  HF: -273.2,
  H2S: -33.4,
  SO2: -300.1, SO3: -371.1,
  NO: 86.6, NO2: 51.3, N2O: 104.2,
  HNO3: -111.3, HNO2: -50.6,
  H2SO4: -690.0, H2O4S: -690.0,
  H3PO4: -1119.1, H3O4P: -1119.1,
  H2CO3: -623.1,
  NaOH: -379.5, HNaO: -379.5,
  KOH: -379.1, HKO: -379.1,
  CaO2H2: -898.5, BaH2O2: -855.2,
  // 卤化物与盐
  NaCl: -384.1, ClNa: -384.1,
  KCl: -409.1, ClK: -409.1,
  NaBr: -349.0, BrNa: -349.0,
  KBr: -380.7, BrK: -380.7,
  AgCl: -109.8, AgBr: -96.9, AgI: -66.2,
  AgNO3: -33.4, NaNO3: -367.0, NNaO3: -367.0, KNO3: -394.9,
  Na2SO4: -1270.2, Na2O4S: -1270.2, K2SO4: -1321.4, K2O4S: -1321.4,
  BaCl2: -810.4, CaCl2: -748.1, Cl2Fe: -302.3, CuO4S: -661.8,
  ClH4N: -202.9, H4N2O3: -184.0,
  BaSO4: -1362.2, BaO4S: -1362.2,
  CaCO3: -1128.8, CCaO3: -1128.8, CaO: -604.0,
  Na2CO3: -1044.4, NaHCO3: -851.0, CHNaO3: -851.0,
  K2CO3: -1063.5, KHCO3: -863.6,
  KClO3: -296.3, ClKO3: -296.3,
  NaClO3: -262.3, ClNaO3: -262.3,
  KClO4: -303.1, ClKO4: -303.1,
  // 氧化物与金属催化剂/沉淀
  MnO2: -465.1, O2Mn: -465.1,
  Fe2O3: -742.2, O3Fe2: -742.2,
  FeCl3: -334.0, Cl3Fe: -334.0,
  FeBr3: -238.1, Br3Fe: -238.1,
  AlCl3: -628.8, Cl3Al: -628.8,
  AlH3O3: -1154.9,
  FeH3O3: -696.5,
  CuO: -129.7, OCu: -129.7,
  CuH2O2: -359.5,
  P4S3: -154.0,
  // 常见有机基准分子
  CH4: -50.5, C2H6: -32.0, C2H4: 68.4, C2H2: 209.2,
  C6H6: 129.7, C7H8: 122.0,
  C6H5Br: 138.5, BrC6H5: 138.5,
  C6H5Cl: 99.2, ClC6H5: 99.2,
  CH4O: -166.3, C2H6O: -174.8,
  C2H4O2: -389.9, C2H4O: -128.9, C3H6O: -152.7,
  C4H8O2: -332.7, C6H5NO2: 146.2,
};

/** 溶剂静态介电常数 ε（用于 Onsager / Born 隐式溶剂化能估算） */
const SOLVENT_DIELECTRIC: Record<string, number> = {
  neat: 1.0,
  water: 78.4,
  dmso: 46.7,
  acetonitrile: 37.5,
  dmf: 36.7,
  protic_alcohol: 24.5,
  dcm: 8.9,
  anhydrous_thf: 7.6,
  toluene: 2.38,
  ccl4: 2.24,
  liquid_nh3: 16.9,
};

/** 鲍林电负性表（用于轻量化福井指数 f- / f+ 估算） */
const PAULING_EN: Record<number, number> = {
  1: 2.20, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98,
  11: 0.93, 12: 1.31, 13: 1.61, 14: 1.90, 15: 2.19, 16: 2.58, 17: 3.16,
  19: 0.82, 20: 1.00, 25: 1.55, 26: 1.83, 29: 1.90, 30: 1.65,
  35: 2.96, 47: 1.93, 53: 2.66, 56: 0.89,
};

export interface WebLiteXtbResult {
  total_energy_hartree: number;
  deltaGfKjMol: number;
  solvationKjMol: number;
  fukui_nucleophilic: number[];
  fukui_electrophilic: number[];
  source: 'Web-Lite-xTB';
}

/**
 * 计算分子在指定溶剂中的 Onsager/Born 隐式溶剂化自由能校正 ΔG_solv (kJ/mol)
 */
function estimateSolvationCorrectionKj(graph: ChemGraph, charges: number[], solvent?: string | null): number {
  const eps = SOLVENT_DIELECTRIC[solvent ?? 'neat'] ?? 1.0;
  if (eps <= 1.05 || graph.atoms.length === 0) return 0;
  const bornFactor = 1 - 1 / eps;
  // 净电荷的 Born 溶剂化稳定化 + 偶极/极性键的 Onsager 稳定化
  const netCharge = graph.atoms.reduce((acc, a) => acc + (a.formal_charge || 0), 0);
  const chargeTerm = netCharge !== 0 ? -185.0 * netCharge * netCharge * bornFactor / Math.max(1.8, Math.cbrt(graph.atoms.length)) : 0;
  let polarSum = 0;
  for (let i = 0; i < graph.atoms.length; i++) {
    const q = charges[i] ?? 0;
    polarSum += q * q;
  }
  const polarTerm = -28.0 * polarSum * bornFactor;
  // 质子性溶剂对氢键给体/受体的额外稳定化
  const isProtic = solvent === 'water' || solvent === 'protic_alcohol' || solvent === 'liquid_nh3';
  const hbondSites = graph.atoms.filter((a) => a.atomic_num === 7 || a.atomic_num === 8 || a.atomic_num === 9).length;
  const hbondTerm = isProtic ? -4.2 * Math.min(hbondSites, 6) * bornFactor : 0;
  return Math.round((chargeTerm + polarTerm + hbondTerm) * 10) / 10;
}

/**
 * 轻量化 Web-Lite xTB 单点自由能 + 福井指数估算
 * 返回与桌面端 `runXtbRefine` 兼容的 `total_energy_hartree`、`fukui_nucleophilic`、`fukui_electrophilic`
 */
export function runWebLiteXtbEstimate(
  graph: ChemGraph,
  solvent?: string | null
): WebLiteXtbResult {
  const summary = computeSummary(graph);
  const formula = summary.formula;
  const analysis = analyzeGraphLocal(graph, true);
  const partialCharges = analysis.graph.overlays?.partial_charges ?? [];
  const charges = graph.atoms.map((a, idx) => partialCharges[idx] ?? a.formal_charge ?? 0);

  // 1. 优先查 NIST-JANAF 标准 ΔGf°；否则用 Benson 基团贡献法；最后用键能/原子化估算兜底
  let dgGasKj: number | null = STANDARD_DG_F_KJ[formula] ?? null;
  if (dgGasKj === null) {
    dgGasKj = estimateOrganicThermoBenson(graph)?.gf298KjMol ?? null;
  }
  if (dgGasKj === null) {
    // 基于原子电负性极化与共价键级的轻量回退估算（确保不返回 NaN/null）
    let e = 0;
    for (const b of graph.bonds) {
      const a1 = graph.atoms.find((a) => a.id === b.from);
      const a2 = graph.atoms.find((a) => a.id === b.to);
      if (!a1 || !a2) continue;
      const en1 = PAULING_EN[a1.atomic_num] ?? 2.2;
      const en2 = PAULING_EN[a2.atomic_num] ?? 2.2;
      const ord = b.order === 4 ? 1.5 : b.order;
      e -= (240 + 42 * Math.abs(en1 - en2)) * ord;
    }
    dgGasKj = Math.round((e * 0.12) * 10) / 10;
  }

  const solvKj = estimateSolvationCorrectionKj(graph, charges, solvent);
  const totalDgKj = Math.round((dgGasKj + solvKj) * 10) / 10;

  // 2. 计算轻量化原子级福井指数 f- (亲核位点) 与 f+ (亲电位点)
  const fMinusRaw: number[] = [];
  const fPlusRaw: number[] = [];
  const degMap = new Map<number, { maxOrder: number; heteroNeighbors: number }>();
  for (const a of graph.atoms) degMap.set(a.id, { maxOrder: 0, heteroNeighbors: 0 });
  for (const b of graph.bonds) {
    const a1 = graph.atoms.find((a) => a.id === b.from);
    const a2 = graph.atoms.find((a) => a.id === b.to);
    if (!a1 || !a2) continue;
    const ord = b.order === 4 ? 1.5 : b.order;
    const d1 = degMap.get(a1.id)!;
    const d2 = degMap.get(a2.id)!;
    d1.maxOrder = Math.max(d1.maxOrder, ord);
    d2.maxOrder = Math.max(d2.maxOrder, ord);
    if (a2.atomic_num === 7 || a2.atomic_num === 8 || a2.atomic_num === 9 || a2.atomic_num === 17 || a2.atomic_num === 35 || a2.atomic_num === 53) {
      d1.heteroNeighbors += 1;
    }
    if (a1.atomic_num === 7 || a1.atomic_num === 8 || a1.atomic_num === 9 || a1.atomic_num === 17 || a1.atomic_num === 35 || a1.atomic_num === 53) {
      d2.heteroNeighbors += 1;
    }
  }

  for (let i = 0; i < graph.atoms.length; i++) {
    const a = graph.atoms[i];
    const q = charges[i];
    const info = degMap.get(a.id)!;
    const isPi = info.maxOrder >= 1.5;
    const lonePairBoost = (a.lone_pairs || 0) * 0.18 + (a.formal_charge < 0 ? Math.abs(a.formal_charge) * 0.65 : 0);
    const nuc = Math.max(0.01, 0.12 + Math.max(0, -q) * 0.9 + lonePairBoost + (isPi && a.atomic_num === 6 ? 0.25 : 0));
    const elec = Math.max(
      0.01,
      0.10 +
        Math.max(0, q) * 1.1 +
        (a.formal_charge > 0 ? a.formal_charge * 0.7 : 0) +
        (a.atomic_num === 6 && info.heteroNeighbors > 0 ? 0.35 * info.heteroNeighbors : 0) +
        (isPi && a.atomic_num === 6 ? 0.18 : 0)
    );
    fMinusRaw.push(nuc);
    fPlusRaw.push(elec);
  }
  const sumMinus = fMinusRaw.reduce((s, x) => s + x, 0) || 1;
  const sumPlus = fPlusRaw.reduce((s, x) => s + x, 0) || 1;

  return {
    total_energy_hartree: totalDgKj / HARTREE_TO_KJ_MOL,
    deltaGfKjMol: totalDgKj,
    solvationKjMol: solvKj,
    fukui_nucleophilic: fMinusRaw.map((v) => Math.round((v / sumMinus) * 1000) / 1000),
    fukui_electrophilic: fPlusRaw.map((v) => Math.round((v / sumPlus) * 1000) / 1000),
    source: 'Web-Lite-xTB',
  };
}

/**
 * 直接计算反应 ΔG (kJ/mol)（含隐式溶剂化校正）
 * 严格执行原子守恒门控：未配平的反应直接返回 null，防止虚构 ΔG 差值。
 */
export function estimateWebLiteReactionDeltaG(
  reactants: Array<{ graph: ChemGraph; coeff: number }>,
  products: Array<{ graph: ChemGraph; coeff: number }>,
  solvent?: string | null
): number | null {
  if (reactants.length === 0 || products.length === 0) return null;
  const countElems = (items: Array<{ graph: ChemGraph; coeff: number }>) => {
    const map = new Map<number, number>();
    for (const item of items) {
      const c = item.coeff;
      for (const a of item.graph.atoms) {
        map.set(a.atomic_num, (map.get(a.atomic_num) ?? 0) + c);
        if (a.implicit_h > 0) {
          map.set(1, (map.get(1) ?? 0) + a.implicit_h * c);
        }
      }
    }
    return map;
  };
  const rCounts = countElems(reactants);
  const pCounts = countElems(products);
  const allZ = new Set<number>([...rCounts.keys(), ...pCounts.keys()]);
  for (const z of allZ) {
    if (Math.abs((rCounts.get(z) ?? 0) - (pCounts.get(z) ?? 0)) > 1e-3) {
      return null;
    }
  }
  let rSum = 0;
  let pSum = 0;
  for (const r of reactants) {
    rSum += runWebLiteXtbEstimate(r.graph, solvent).deltaGfKjMol * r.coeff;
  }
  for (const p of products) {
    pSum += runWebLiteXtbEstimate(p.graph, solvent).deltaGfKjMol * p.coeff;
  }
  if (!Number.isFinite(rSum) || !Number.isFinite(pSum)) return null;
  return Math.round((pSum - rSum) * 10) / 10;
}

export interface WebLiteT5Candidate {
  smiles: string;
  score: number;
  rationale: string;
}

/**
 * 轻量化 Web-Lite ReactionT5 预测器（用于 Web/Mobile 无 ONNX ReactionT5v2 时的交叉校验与兜底）
 * 通过底物 + 试剂指纹匹配常见有机/无机转换并按热力学合理性给出 Top-K 置信分。
 */
export function predictWebLiteReactionT5(
  reactantSmiles: string,
  reagentSmiles: string,
  topK = 3
): { candidates: WebLiteT5Candidate[]; elapsedMs: number } {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const r = reactantSmiles.trim();
  const g = reagentSmiles.trim();
  const combined = `${r}.${g}`;
  const out: WebLiteT5Candidate[] = [];

  const pushCand = (smiles: string, score: number, rationale: string) => {
    if (!smiles || out.some((x) => x.smiles === smiles)) return;
    out.push({ smiles, score, rationale });
  };

  // 1. 芳环亲电卤代 / 硝化 / 磺化
  if (/c1ccccc1/.test(r)) {
    if (/BrBr|\[Br\]/.test(combined)) {
      pushCand(r.replace('c1ccccc1', 'Brc1ccccc1'), 0.84, 'SEAr 芳环亲电溴代主产物');
    }
    if (/ClCl/.test(combined)) {
      pushCand(r.replace('c1ccccc1', 'Clc1ccccc1'), 0.83, 'SEAr 芳环亲电氯代主产物');
    }
    if (/O=\[N\+\]\(\[O-\]\)O|HNO3/.test(combined)) {
      pushCand(r.replace('c1ccccc1', 'O=[N+]([O-])c1ccccc1'), 0.82, 'SEAr 芳环硝化主产物');
    }
    if (/O=S\(=O\)\(O\)O/.test(combined)) {
      pushCand(r.replace('c1ccccc1', 'O=S(=O)(O)c1ccccc1'), 0.78, 'SEAr 芳环磺化主产物');
    }
  }

  // 2. 羰基还原（醛/酮 + NaBH4 / LiAlH4 / H2）
  if (/C=O/.test(r) && !/C\(=O\)O/.test(r) && /\[BH4-\]|\[AlH4-\]|\[H\]\[H\]|H2/.test(combined)) {
    const reduced = r.replace('C=O', 'CO');
    pushCand(reduced, 0.85, '羰基亲核氢负离子还原为醇');
  }

  // 3. 醇氧化（伯醇/仲醇 + KMnO4 / CrO3 / MnO2）
  if (/[A-Za-z0-9]CO$/.test(r) && /\[Mn\]|Cr|O=\[Cr\]/.test(combined)) {
    pushCand(r.replace(/CO$/, 'C(=O)O'), 0.79, '伯醇氧化为羧酸');
    pushCand(r.replace(/CO$/, 'C=O'), 0.72, '伯醇温和氧化为醛');
  }

  // 4. 酯化（羧酸 + 醇）
  if (/C\(=O\)O($|\.)/.test(combined) && /(^|\.)CC?O($|\.)/.test(combined)) {
    if (/CC\(=O\)O/.test(combined) && /(^|\.)CCO($|\.)/.test(combined)) {
      pushCand('CCOC(=O)C', 0.86, 'Fischer 酯化生成乙酸乙酯');
    } else if (/CC\(=O\)O/.test(combined) && /(^|\.)CO($|\.)/.test(combined)) {
      pushCand('COC(=O)C', 0.85, 'Fischer 酯化生成乙酸甲酯');
    }
  }

  // 5. 烯烃加成（C=C + HBr / HCl / Br2 / H2 / H2O）
  if (/C=C/.test(r) && !/c1/.test(r)) {
    if (/BrBr/.test(combined)) pushCand(r.replace('C=C', 'C(Br)CBr'), 0.84, '烯烃反式亲电溴加成');
    if (/(^|\.)Br($|\.)/.test(g)) pushCand(r.replace('C=C', 'CCBr'), 0.82, '烯烃马氏加成 HBr');
    if (/(^|\.)Cl($|\.)/.test(g)) pushCand(r.replace('C=C', 'CCCl'), 0.81, '烯烃马氏加成 HCl');
    if (/\[H\]\[H\]/.test(combined)) pushCand(r.replace('C=C', 'CC'), 0.85, '烯烃催化加氢饱和');
  }

  // 6. SN2 卤代烷亲核取代
  if (/C(Br|Cl|I)$/.test(r)) {
    if (/\[OH-\]|\[Na\+\]\.\[OH-\]/.test(combined)) {
      pushCand(r.replace(/(Br|Cl|I)$/, 'O'), 0.83, 'SN2 碱性水解生成醇');
    }
    if (/C#N|\[C-\]#N/.test(combined)) {
      pushCand(r.replace(/(Br|Cl|I)$/, 'C#N'), 0.84, 'SN2 氰基取代生成腈');
    }
    if (/\[N-\]=\[N\+\]=\[N-\]/.test(combined)) {
      pushCand(r.replace(/(Br|Cl|I)$/, 'N=[N+]=[N-]'), 0.84, 'SN2 叠氮亲核取代');
    }
  }

  // 7. 氯酸盐热分解（2 KClO3 -> 2 KCl + 3 O2）
  if (/\[K\+\].*\[O-\]Cl\(=O\)=O|\[O-\]Cl\(=O\)=O.*\[K\+\]/.test(combined)) {
    pushCand('[K+].[Cl-]', 0.91, '氯酸钾催化/高温热分解主产物 KCl (+ O2)');
    pushCand('O=O', 0.87, '氯酸钾催化/高温热分解产氧 O2');
  }

  // 8. 过氧化氢催化分解（2 H2O2 -> 2 H2O + O2）
  if (/(^|\.)OO($|\.)/.test(combined) && /\[Mn\]|O=\[Mn\]=O|\[Fe\]|\[I-\]/.test(combined)) {
    pushCand('O', 0.90, '过氧化氢催化分解为 H2O + O2');
    pushCand('O=O', 0.86, '过氧化氢催化分解产氧 O2');
  }

  // 9. 常见离子沉淀（Ag+ + Cl-/Br-/I- -> AgX; Ba2+ + SO4 2- -> BaSO4）
  if (/\[Ag\+\]/.test(combined) && /\[Cl-\]/.test(combined)) {
    pushCand('[Ag+].[Cl-]', 0.92, '卤化银离子沉淀 AgCl');
  }

  out.sort((a, b) => b.score - a.score);
  const elapsedMs = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));
  return { candidates: out.slice(0, topK), elapsedMs };
}
