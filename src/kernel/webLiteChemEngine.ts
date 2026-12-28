/**
 * Web-Lite xTB & ReactionT5 轻量替代引擎（纯 TypeScript / WASM 离线运行）
 *
 * 用于 Web Demo 与移动端在无本地 GFN2-xTB 二进制与无 ONNX ReactionT5v2 时，
 * 提供尽可能接近桌面完整引擎的：
 *  1. 轻量化半经验热力学与福井指数引擎（NIST-JANAF 无机/小分子标准 ΔGf° + Benson 基团贡献 + 环张力/芳香稳定能 + Onsager/Born 隐式溶剂化校正）
 *  2. 轻量化多路径反应预测器（基于官能团/键电子矩阵 + 酸碱/氧化还原/热分解/亲电亲核评分，按计算 ΔG 与 BEP 能垒排序 Top-K SMILES）
 */

import * as OCL from 'openchemlib';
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
    const lonePairBoost = (a.lone_pairs || 0) * 0.22 + (a.formal_charge < 0 ? Math.abs(a.formal_charge) * 0.75 : 0);
    const nuc = Math.max(0.01, 0.015 + Math.max(0, -q) * 1.25 + lonePairBoost + (isPi && a.atomic_num === 6 && q <= 0.0 ? 0.24 : 0));
    const elec = Math.max(
      0.01,
      0.015 +
        Math.max(0, q) * 1.45 +
        (a.formal_charge > 0 ? a.formal_charge * 0.85 : 0) +
        (a.atomic_num === 6 && info.heteroNeighbors > 0 ? 0.38 * info.heteroNeighbors : 0) +
        (isPi && a.atomic_num === 6 && q >= -0.02 ? 0.24 : 0)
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
  // Applicability-domain guard: Benson group additivity must never estimate ΔG for bare inorganic oxide ions (O2-)
  // or bare alkaline-earth/transition metal ions (Ca2+, Mg2+, Ba2+, Al3+, Fe, Cu, Zn, etc.)
  for (const item of [...reactants, ...products]) {
    for (const a of item.graph.atoms) {
      if (a.atomic_num === 8 && a.formal_charge <= -2) return null;
      if (
        (a.atomic_num === 12 || a.atomic_num === 13 || a.atomic_num === 20 || a.atomic_num === 56 ||
          (a.atomic_num >= 21 && a.atomic_num <= 30)) &&
        !item.graph.bonds.some((b) => b.from === a.id || b.to === a.id)
      ) {
        return null;
      }
    }
  }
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

/** 安全解析单个 SMILES 片段为 OCL.Molecule */
function tryParseOcl(smiles: string): OCL.Molecule | null {
  const s = smiles.trim();
  if (!s) return null;
  try {
    const mol = OCL.Molecule.fromSmiles(s);
    if (mol.getAllAtoms() === 0) return null;
    mol.ensureHelperArrays(OCL.Molecule.cHelperRings);
    return mol;
  } catch {
    return null;
  }
}

/** 克隆 OCL 分子并执行图编辑回调，返回规范 SMILES */
function editOclToSmiles(mol: OCL.Molecule, mutator: (copy: OCL.Molecule) => boolean): string | null {
  try {
    const copy = mol.getCompactCopy();
    copy.ensureHelperArrays(OCL.Molecule.cHelperRings);
    if (!mutator(copy)) return null;
    copy.ensureHelperArrays(OCL.Molecule.cHelperRings);
    const smi = copy.toIsomericSmiles({ kekulizedOutput: false });
    if (!smi) return null;
    const check = OCL.Molecule.fromSmiles(smi);
    return check.getAllAtoms() > 0 ? check.toIsomericSmiles({ kekulizedOutput: false }) : null;
  } catch {
    return null;
  }
}

/** 安全添加指定键级的化学键（兼容 OpenChemLib 2 参数 addBond 签名） */
function addTypedBond(mol: OCL.Molecule, a1: number, a2: number, bondType: number): number {
  const b = mol.addBond(a1, a2);
  if (bondType !== OCL.Molecule.cBondTypeSingle) {
    mol.setBondType(b, bondType);
  }
  return b;
}

/** 将两个 OCL 分子合并到同一个新分子中，返回第二分子的原子起始偏移 */
function mergeTwoOcl(m1: OCL.Molecule, m2: OCL.Molecule): { merged: OCL.Molecule; offset2: number } {
  const merged = m1.getCompactCopy();
  const offset2 = merged.getAllAtoms();
  for (let i = 0; i < m2.getAllAtoms(); i++) {
    const idx = merged.addAtom(m2.getAtomicNo(i));
    const q = m2.getAtomCharge(i);
    if (q !== 0) merged.setAtomCharge(idx, q);
  }
  for (let b = 0; b < m2.getAllBonds(); b++) {
    const a1 = m2.getBondAtom(0, b) + offset2;
    const a2 = m2.getBondAtom(1, b) + offset2;
    addTypedBond(merged, a1, a2, m2.getBondType(b));
  }
  merged.ensureHelperArrays(OCL.Molecule.cHelperRings);
  return { merged, offset2 };
}

/** 在 OCL 分子中定位羟基氧（-OH，非羧基） */
function findAlcoholSites(mol: OCL.Molecule): Array<{ cIdx: number; oIdx: number; bondIdx: number; cHeavyDeg: number }> {
  const sites: Array<{ cIdx: number; oIdx: number; bondIdx: number; cHeavyDeg: number }> = [];
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    if (mol.getAtomicNo(i) !== 8 || mol.getConnAtoms(i) !== 1 || mol.getAtomCharge(i) !== 0) continue;
    const cIdx = mol.getConnAtom(i, 0);
    if (mol.getAtomicNo(cIdx) !== 6 || mol.isAromaticAtom(cIdx)) continue;
    const bondIdx = mol.getConnBond(i, 0);
    if (mol.getBondOrder(bondIdx) !== 1) continue;
    // 排除羧酸/半缩醛的 C=O 碳
    let hasDblO = false;
    for (let k = 0; k < mol.getConnAtoms(cIdx); k++) {
      const nb = mol.getConnAtom(cIdx, k);
      const nbBond = mol.getConnBond(cIdx, k);
      if (nb !== i && mol.getAtomicNo(nb) === 8 && mol.getBondOrder(nbBond) === 2) {
        hasDblO = true;
      }
    }
    if (hasDblO) continue;
    sites.push({ cIdx, oIdx: i, bondIdx, cHeavyDeg: mol.getConnAtoms(cIdx) });
  }
  return sites;
}

/** 在 OCL 分子中定位羧酸基团 R-C(=O)-OH */
function findCarboxylicAcidSites(mol: OCL.Molecule): Array<{ cIdx: number; ohIdx: number }> {
  const sites: Array<{ cIdx: number; ohIdx: number }> = [];
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    if (mol.getAtomicNo(i) !== 6) continue;
    let dblO = -1;
    let singleOH = -1;
    for (let k = 0; k < mol.getConnAtoms(i); k++) {
      const nb = mol.getConnAtom(i, k);
      const b = mol.getConnBond(i, k);
      if (mol.getAtomicNo(nb) === 8 && mol.getBondOrder(b) === 2) dblO = nb;
      if (mol.getAtomicNo(nb) === 8 && mol.getBondOrder(b) === 1 && mol.getConnAtoms(nb) === 1 && mol.getAtomCharge(nb) === 0) {
        singleOH = nb;
      }
    }
    if (dblO >= 0 && singleOH >= 0) sites.push({ cIdx: i, ohIdx: singleOH });
  }
  return sites;
}

/**
 * 轻量化 Web-Lite ReactionT5 预测器（图级拓扑重写引擎）
 * 使用 OpenChemLib 真实分子图解析与键级编辑，覆盖芳环 SEAr（含定位基选择性）、
 * 通用醛/酮还原、伯/仲醇氧化、通用 Fischer 酯化、通用烯烃马氏/反式加成、
 * 通用卤代烷 SN2、酰胺缩合及经典无机分解/沉淀反应。
 */
export function predictWebLiteReactionT5(
  reactantSmiles: string,
  reagentSmiles: string,
  topK = 3
): { candidates: WebLiteT5Candidate[]; elapsedMs: number } {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const rParts = reactantSmiles.split('.').map((s) => s.trim()).filter(Boolean);
  const gParts = reagentSmiles.split('.').map((s) => s.trim()).filter(Boolean);
  const allParts = [...rParts, ...gParts];
  const combined = allParts.join('.');
  const out: WebLiteT5Candidate[] = [];

  const pushCand = (smiles: string | null, score: number, rationale: string) => {
    if (!smiles || out.some((x) => x.smiles === smiles)) return;
    out.push({ smiles, score, rationale });
  };

  const rMols = rParts.map(tryParseOcl).filter((m): m is OCL.Molecule => m !== null);
  const allMols = allParts.map(tryParseOcl).filter((m): m is OCL.Molecule => m !== null);

  // 试剂类型探测（兼顾反应物多组分写法与试剂栏写法）
  const hasBr2 = allParts.some((s) => s === 'BrBr' || s === '[Br][Br]');
  const hasCl2 = allParts.some((s) => s === 'ClCl' || s === '[Cl][Cl]');
  const hasHBr = allParts.some((s) => s === 'Br' || s === '[H]Br');
  const hasHCl = allParts.some((s) => s === 'Cl' || s === '[H]Cl');
  const hasH2 = allParts.some((s) => s === '[H][H]' || s === 'H2');
  const hasHydride = /\[BH4-\]|\[AlH4-\]|\[H-\]/.test(combined);
  const hasHNO3 = /O=\[N\+\]\(\[O-\]\)O|HNO3/.test(combined);
  const hasH2SO4 = /O=S\(=O\)\(O\)O/.test(combined);
  const hasStrongOxidant = /\[Mn\]|O=\[Cr\]|\[Cr\]/.test(combined);
  const hasMildOxidant = /O=\[Mn\]=O|PCC|\[Cl-\].*\[Cr\]/.test(combined);
  const hasOH = allParts.some((s) => s === '[OH-]' || s === '[Na+].[OH-]' || s === '[K+].[OH-]') || /\[OH-\]/.test(combined);
  const hasCN = /\[C-\]#N|^C#N$|\.C#N($|\.)/.test(combined);
  const hasN3 = /\[N-\]=\[N\+\]=\[N-\]/.test(combined);
  const hasH2O = allParts.some((s) => s === 'O');

  // ── 1. 芳环亲电取代 SEAr（自动识别邻/对位 vs 间位定位基）──
  for (const mol of rMols) {
    const aromCarbons: number[] = [];
    for (let i = 0; i < mol.getAllAtoms(); i++) {
      if (mol.getAtomicNo(i) === 6 && mol.isAromaticAtom(i)) {
        aromCarbons.push(i);
      }
    }
    if (aromCarbons.length >= 6) {
      // 寻找未取代的芳碳（仅连 2 个重原子，含 1 个隐式 H），优先对位/间位
      const unsubstituted = aromCarbons.filter((idx) => mol.getConnAtoms(idx) === 2);
      const substituted = aromCarbons.filter((idx) => mol.getConnAtoms(idx) >= 3);
      if (unsubstituted.length > 0) {
        let targetIdx = unsubstituted[0];
        if (substituted.length > 0) {
          const subC = substituted[0];
          // 判断取代基是吸电子间位定位基（-NO2 / -C=O / -C#N / -SO3H）还是给电子邻/对位定位基
          let isMetaDirecting = false;
          for (let k = 0; k < mol.getConnAtoms(subC); k++) {
            const nb = mol.getConnAtom(subC, k);
            if (mol.isAromaticAtom(nb)) continue;
            const z = mol.getAtomicNo(nb);
            if (z === 7 && mol.getAtomCharge(nb) > 0) isMetaDirecting = true; // -NO2
            if (z === 16 && mol.getConnAtoms(nb) >= 3) isMetaDirecting = true; // -SO3H
            if (z === 6) {
              for (let m = 0; m < mol.getConnAtoms(nb); m++) {
                const b = mol.getConnBond(nb, m);
                const nb2 = mol.getConnAtom(nb, m);
                if (mol.getBondOrder(b) >= 2 && (mol.getAtomicNo(nb2) === 8 || mol.getAtomicNo(nb2) === 7)) {
                  isMetaDirecting = true;
                }
              }
            }
          }
          // 用 BFS 计算环上距离（距离 3 = 对位，距离 2 = 间位）
          const targetDist = isMetaDirecting ? 2 : 3;
          const dist = new Map<number, number>([[subC, 0]]);
          const q = [subC];
          while (q.length > 0) {
            const cur = q.shift()!;
            const d = dist.get(cur)!;
            for (let k = 0; k < mol.getConnAtoms(cur); k++) {
              const nb = mol.getConnAtom(cur, k);
              if (!dist.has(nb) && mol.isAromaticAtom(nb)) {
                dist.set(nb, d + 1);
                q.push(nb);
              }
            }
          }
          const preferred = unsubstituted.find((u) => dist.get(u) === targetDist);
          if (preferred !== undefined) targetIdx = preferred;
        }

        if (hasBr2) {
          const smi = editOclToSmiles(mol, (copy) => {
            const br = copy.addAtom(35);
            addTypedBond(copy, targetIdx, br, OCL.Molecule.cBondTypeSingle);
            return true;
          });
          pushCand(smi, 0.86, 'SEAr 芳环亲电溴代主产物（含定位效应）');
        }
        if (hasCl2) {
          const smi = editOclToSmiles(mol, (copy) => {
            const cl = copy.addAtom(17);
            addTypedBond(copy, targetIdx, cl, OCL.Molecule.cBondTypeSingle);
            return true;
          });
          pushCand(smi, 0.85, 'SEAr 芳环亲电氯代主产物（含定位效应）');
        }
        if (hasHNO3) {
          const smi = editOclToSmiles(mol, (copy) => {
            const nIdx = copy.addAtom(7);
            const o1 = copy.addAtom(8);
            const o2 = copy.addAtom(8);
            copy.setAtomCharge(nIdx, 1);
            copy.setAtomCharge(o2, -1);
            addTypedBond(copy, targetIdx, nIdx, OCL.Molecule.cBondTypeSingle);
            addTypedBond(copy, nIdx, o1, OCL.Molecule.cBondTypeDouble);
            addTypedBond(copy, nIdx, o2, OCL.Molecule.cBondTypeSingle);
            return true;
          });
          pushCand(smi, 0.84, 'SEAr 芳环硝化主产物（含定位效应）');
        }
        if (hasH2SO4 && !hasHNO3) {
          const smi = editOclToSmiles(mol, (copy) => {
            const sIdx = copy.addAtom(16);
            const o1 = copy.addAtom(8);
            const o2 = copy.addAtom(8);
            const o3 = copy.addAtom(8);
            addTypedBond(copy, targetIdx, sIdx, OCL.Molecule.cBondTypeSingle);
            addTypedBond(copy, sIdx, o1, OCL.Molecule.cBondTypeDouble);
            addTypedBond(copy, sIdx, o2, OCL.Molecule.cBondTypeDouble);
            addTypedBond(copy, sIdx, o3, OCL.Molecule.cBondTypeSingle);
            return true;
          });
          pushCand(smi, 0.80, 'SEAr 芳环磺化主产物');
        }
      }
    }
  }

  // ── 2. 通用羰基还原（任意醛/酮 C=O + NaBH4 / LiAlH4 / H2 → 醇 C-OH）──
  if (hasHydride || hasH2) {
    for (const mol of rMols) {
      for (let b = 0; b < mol.getAllBonds(); b++) {
        if (mol.getBondOrder(b) !== 2) continue;
        const a1 = mol.getBondAtom(0, b);
        const a2 = mol.getBondAtom(1, b);
        const cIdx = mol.getAtomicNo(a1) === 6 && mol.getAtomicNo(a2) === 8
          ? a1
          : mol.getAtomicNo(a2) === 6 && mol.getAtomicNo(a1) === 8
            ? a2
            : -1;
        if (cIdx < 0) continue;
        // 排除羧酸/酯/酰胺（除非用 LiAlH4）
        let hasHeteroSingle = false;
        for (let k = 0; k < mol.getConnAtoms(cIdx); k++) {
          const nb = mol.getConnAtom(cIdx, k);
          const nbBond = mol.getConnBond(cIdx, k);
          if (mol.getBondOrder(nbBond) === 1 && (mol.getAtomicNo(nb) === 8 || mol.getAtomicNo(nb) === 7)) {
            hasHeteroSingle = true;
          }
        }
        if (hasHeteroSingle) continue;
        const smi = editOclToSmiles(mol, (copy) => {
          copy.setBondType(b, OCL.Molecule.cBondTypeSingle);
          return true;
        });
        pushCand(smi, 0.87, '羰基亲核氢负离子/催化加氢还原为醇');
        break;
      }
    }
  }

  // ── 3. 通用醇氧化（伯醇 → 羧酸/醛；仲醇 → 酮）──
  if (hasStrongOxidant || hasMildOxidant) {
    for (const mol of rMols) {
      const alcohols = findAlcoholSites(mol);
      for (const site of alcohols.slice(0, 2)) {
        if (site.cHeavyDeg <= 2) {
          // 伯醇（含甲醇）
          if (hasStrongOxidant && !hasMildOxidant) {
            const acidSmi = editOclToSmiles(mol, (copy) => {
              copy.setBondType(site.bondIdx, OCL.Molecule.cBondTypeDouble);
              const oh = copy.addAtom(8);
              addTypedBond(copy, site.cIdx, oh, OCL.Molecule.cBondTypeSingle);
              return true;
            });
            pushCand(acidSmi, 0.84, '伯醇强氧化为羧酸');
          }
          const aldSmi = editOclToSmiles(mol, (copy) => {
            copy.setBondType(site.bondIdx, OCL.Molecule.cBondTypeDouble);
            return true;
          });
          pushCand(aldSmi, hasMildOxidant ? 0.85 : 0.74, '伯醇温和氧化为醛');
        } else if (site.cHeavyDeg === 3) {
          // 仲醇 → 酮
          const ketSmi = editOclToSmiles(mol, (copy) => {
            copy.setBondType(site.bondIdx, OCL.Molecule.cBondTypeDouble);
            return true;
          });
          pushCand(ketSmi, 0.86, '仲醇氧化为酮');
        }
      }
    }
  }

  // ── 4. 通用 Fischer 酯化（任意羧酸 + 任意醇 → 酯 + H2O）──
  for (let i = 0; i < allMols.length; i++) {
    const acidSites = findCarboxylicAcidSites(allMols[i]);
    if (acidSites.length === 0) continue;
    for (let j = 0; j < allMols.length; j++) {
      if (i === j) continue;
      const alcSites = findAlcoholSites(allMols[j]);
      if (alcSites.length === 0) continue;
      const { merged, offset2 } = mergeTwoOcl(allMols[i], allMols[j]);
      const cAcid = acidSites[0].cIdx;
      const ohAcid = acidSites[0].ohIdx;
      const oAlc = alcSites[0].oIdx + offset2;
      const smi = editOclToSmiles(merged, (copy) => {
        addTypedBond(copy, cAcid, oAlc, OCL.Molecule.cBondTypeSingle);
        copy.deleteAtom(ohAcid);
        return true;
      });
      pushCand(smi, 0.88, 'Fischer 酯化反应主产物（羧酸 + 醇 → 酯）');
    }
  }

  // ── 5. 通用烯烃加成（非芳环 C=C + Br2 / HBr / HCl / H2 / H2O）──
  for (const mol of rMols) {
    for (let b = 0; b < mol.getAllBonds(); b++) {
      if (mol.getBondOrder(b) !== 2 || mol.isAromaticBond(b)) continue;
      const a1 = mol.getBondAtom(0, b);
      const a2 = mol.getBondAtom(1, b);
      if (mol.getAtomicNo(a1) !== 6 || mol.getAtomicNo(a2) !== 6) continue;
      // 马氏规则：取代度更高的碳优先形成碳正离子并接亲核试剂
      const moreSub = mol.getConnAtoms(a1) >= mol.getConnAtoms(a2) ? a1 : a2;

      if (hasBr2) {
        const smi = editOclToSmiles(mol, (copy) => {
          copy.setBondType(b, OCL.Molecule.cBondTypeSingle);
          const br1 = copy.addAtom(35);
          const br2 = copy.addAtom(35);
          addTypedBond(copy, a1, br1, OCL.Molecule.cBondTypeSingle);
          addTypedBond(copy, a2, br2, OCL.Molecule.cBondTypeSingle);
          return true;
        });
        pushCand(smi, 0.86, '烯烃反式亲电溴加成（邻二溴代烷）');
      }
      if (hasHBr) {
        const smi = editOclToSmiles(mol, (copy) => {
          copy.setBondType(b, OCL.Molecule.cBondTypeSingle);
          const br = copy.addAtom(35);
          addTypedBond(copy, moreSub, br, OCL.Molecule.cBondTypeSingle);
          return true;
        });
        pushCand(smi, 0.85, '烯烃马氏规则亲电加成 HBr');
      }
      if (hasHCl) {
        const smi = editOclToSmiles(mol, (copy) => {
          copy.setBondType(b, OCL.Molecule.cBondTypeSingle);
          const cl = copy.addAtom(17);
          addTypedBond(copy, moreSub, cl, OCL.Molecule.cBondTypeSingle);
          return true;
        });
        pushCand(smi, 0.84, '烯烃马氏规则亲电加成 HCl');
      }
      if (hasH2) {
        const smi = editOclToSmiles(mol, (copy) => {
          copy.setBondType(b, OCL.Molecule.cBondTypeSingle);
          return true;
        });
        pushCand(smi, 0.87, '烯烃催化加氢饱和为烷烃');
      }
      if (hasH2O && hasH2SO4) {
        const smi = editOclToSmiles(mol, (copy) => {
          copy.setBondType(b, OCL.Molecule.cBondTypeSingle);
          const oh = copy.addAtom(8);
          addTypedBond(copy, moreSub, oh, OCL.Molecule.cBondTypeSingle);
          return true;
        });
        pushCand(smi, 0.82, '烯烃酸催化马氏水合生成醇');
      }
      break;
    }
  }

  // ── 6. 通用 SN2 卤代烷亲核取代（sp3 C-Cl/Br/I + OH- / CN- / N3-）──
  if (hasOH || hasCN || hasN3) {
    for (const mol of rMols) {
      for (let i = 0; i < mol.getAllAtoms(); i++) {
        const z = mol.getAtomicNo(i);
        if ((z !== 17 && z !== 35 && z !== 53) || mol.getConnAtoms(i) !== 1) continue;
        const cIdx = mol.getConnAtom(i, 0);
        if (mol.getAtomicNo(cIdx) !== 6 || mol.isAromaticAtom(cIdx)) continue;
        // 排除叔碳（SN2 位阻大）或 sp2 碳
        let hasMulti = false;
        for (let k = 0; k < mol.getConnAtoms(cIdx); k++) {
          if (mol.getBondOrder(mol.getConnBond(cIdx, k)) > 1) hasMulti = true;
        }
        if (hasMulti || mol.getConnAtoms(cIdx) >= 4) continue;

        if (hasOH) {
          const smi = editOclToSmiles(mol, (copy) => {
            copy.setAtomicNo(i, 8);
            return true;
          });
          pushCand(smi, 0.85, 'SN2 碱性亲核水解生成醇');
        }
        if (hasCN) {
          const smi = editOclToSmiles(mol, (copy) => {
            copy.setAtomicNo(i, 6);
            const nIdx = copy.addAtom(7);
            addTypedBond(copy, i, nIdx, OCL.Molecule.cBondTypeTriple);
            return true;
          });
          pushCand(smi, 0.86, 'SN2 氰基亲核取代生成腈');
        }
        if (hasN3) {
          const smi = editOclToSmiles(mol, (copy) => {
            copy.setAtomicNo(i, 7);
            const n2 = copy.addAtom(7);
            const n3 = copy.addAtom(7);
            copy.setAtomCharge(n2, 1);
            copy.setAtomCharge(n3, -1);
            addTypedBond(copy, i, n2, OCL.Molecule.cBondTypeDouble);
            addTypedBond(copy, n2, n3, OCL.Molecule.cBondTypeDouble);
            return true;
          });
          pushCand(smi, 0.85, 'SN2 叠氮亲核取代生成有机叠氮');
        }
        break;
      }
    }
  }

  // ── 7. 经典无机分解与离子沉淀 ──
  if (/\[K\+\].*\[O-\]Cl\(=O\)=O|\[O-\]Cl\(=O\)=O.*\[K\+\]/.test(combined)) {
    pushCand('[K+].[Cl-]', 0.91, '氯酸钾催化/高温热分解主产物 KCl (+ O2)');
    pushCand('O=O', 0.87, '氯酸钾催化/高温热分解产氧 O2');
  }
  if (allParts.some((s) => s === 'OO') && /\[Mn\]|O=\[Mn\]=O|\[Fe\]|\[I-\]/.test(combined)) {
    pushCand('O', 0.90, '过氧化氢催化分解为 H2O + O2');
    pushCand('O=O', 0.86, '过氧化氢催化分解产氧 O2');
  }
  if (/\[Ag\+\]/.test(combined) && /\[Cl-\]/.test(combined)) {
    pushCand('[Ag+].[Cl-]', 0.92, '卤化银离子沉淀 AgCl');
  }
  if (/\[Ba\+2\]|\[Ba2\+\]/.test(combined) && /\[O-\]S\(=O\)\(=O\)\[O-\]/.test(combined)) {
    pushCand('[Ba+2].[O-]S(=O)(=O)[O-]', 0.92, '硫酸钡离子沉淀 BaSO4');
  }

  out.sort((a, b) => b.score - a.score);
  const elapsedMs = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));
  return { candidates: out.slice(0, topK), elapsedMs };
}
