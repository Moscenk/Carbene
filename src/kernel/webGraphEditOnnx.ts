/**
 * Web / Mobile 浏览器端 GraphEdit-BE ONNX 离线推理引擎
 *
 * 与桌面端 `src-tauri/src/sidecar_graphedit.rs` 保持完全一致的：
 *  - 16 维原子特征张量 `atom_features: float32[1, N, 16]`
 *  - 对称键级矩阵 `bond_matrix: float32[1, N, N]`
 *  - `delta_b_logits: float32[1, N, N, 5]`（[-2, -1, 0, +1, +2]）与 `delta_q_logits: float32[1, N, 3]`（[-1, 0, +1]）解码
 *  - 严格原子守恒 + 价态上限门控 + OpenChemLib 规范 SMILES 物化
 *
 * 运行时从 `${BASE_URL}models/graphedit_be.onnx` 加载约 1.06 MB 的轻量化 ONNX 权重，
 * 并通过本地 `${BASE_URL}ort/` 离线 WASM 运行时执行（零外部 CDN 依赖、免 COOP/COEP 头）。
 */

import * as OCL from 'openchemlib';
import type { ChemGraph } from './types';
import type { GraphEditCandidate, GraphEditModelStatus, GraphEditPredictionResult } from './kernelBridge';

const DELTA_B_CLASSES = [-2, -1, 0, 1, 2] as const;

const PAULING_EN: Record<number, number> = {
  1: 2.20, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98,
  11: 0.93, 12: 1.31, 13: 1.61, 14: 1.90, 15: 2.19, 16: 2.58, 17: 3.16,
  19: 0.82, 20: 1.00, 26: 1.83, 29: 1.90, 30: 1.65,
  35: 2.96, 47: 1.93, 53: 2.66,
};

function paulingEn(z: number): number {
  return PAULING_EN[z] ?? 2.20;
}

function maxCovalentValence(z: number, formalCharge: number): number {
  switch (z) {
    case 1: return 1;
    case 5: return formalCharge < 0 ? 4 : 3;
    case 6: return formalCharge < 0 ? 3 : 4;
    case 7: return formalCharge > 0 ? 4 : formalCharge < 0 ? 2 : 3;
    case 8: return formalCharge > 0 ? 3 : formalCharge < 0 ? 1 : 2;
    case 9: return 1;
    case 14: return 4;
    case 15: return 5;
    case 16: return 6;
    case 17:
    case 35:
    case 53:
      return 1;
    case 3:
    case 11:
    case 19:
    case 47:
      return 1;
    case 12:
    case 20:
    case 29:
    case 30:
      return 2;
    case 13:
      return 4;
    default:
      return 4;
  }
}

function valenceElectronsForZ(z: number): number | null {
  switch (z) {
    case 1: return 1;
    case 5: return 3;
    case 6: return 4;
    case 7: return 5;
    case 8: return 6;
    case 9: return 7;
    case 14: return 4;
    case 15: return 5;
    case 16: return 6;
    case 17: return 7;
    case 35: return 7;
    case 53: return 7;
    default: return null;
  }
}

/** 严格离散价态校验（拦截 3 价中性 O、5 价中性 S、4 价中性 N、4 价 9 电子 [C-] 等奇数电子自由基废片） */
function isValidClosedShellValence(z: number, formalCharge: number, totalValence: number): boolean {
  const v = Math.round(totalValence);
  if (Math.abs(totalValence - v) > 0.15) return false;
  switch (z) {
    case 1: return formalCharge === 0 ? v === 1 : v === 0;
    case 5: return formalCharge === -1 ? v === 4 : formalCharge === 0 ? v === 3 : v <= 4;
    case 6: return formalCharge === 0 ? v === 4 : (formalCharge === -1 || formalCharge === 1) ? v === 3 : false;
    case 7: return formalCharge === 0 ? v === 3 : formalCharge === 1 ? v === 4 : formalCharge === -1 ? v === 2 : false;
    case 8: return formalCharge === 0 ? v === 2 : formalCharge === 1 ? v === 3 : formalCharge === -1 ? v === 1 : false;
    case 9: return formalCharge === 0 ? v === 1 : formalCharge === -1 ? v === 0 : false;
    case 14: return formalCharge === 0 ? v === 4 : v <= 4;
    case 15: return formalCharge === 0 ? (v === 3 || v === 5) : formalCharge === 1 ? v === 4 : formalCharge === -1 ? (v === 2 || v === 4) : false;
    case 16: return formalCharge === 0 ? (v === 2 || v === 4 || v === 6) : formalCharge === 1 ? (v === 3 || v === 5) : formalCharge === -1 ? (v === 1 || v === 3 || v === 5) : false;
    case 17:
    case 35:
    case 53:
      return formalCharge === 0 ? (v === 1 || v === 3 || v === 5 || v === 7) : formalCharge === -1 ? v === 0 : v <= 6;
    default:
      return v <= maxCovalentValence(z, formalCharge);
  }
}

function hasTransitionMetalComplexForGraphEdit(reactants: ChemGraph[]): boolean {
  const isTm = (z: number): boolean =>
    (z >= 21 && z <= 30) || (z >= 39 && z <= 48) || (z >= 72 && z <= 80);
  for (const g of reactants) {
    if (!g.atoms.some((a) => isTm(a.atomic_num))) continue;
    if (
      (g.coordination?.dative_bonds?.length ?? 0) > 0 ||
      (g.coordination?.multicenter_groups?.length ?? 0) > 0
    ) {
      return true;
    }
    const negCn = g.atoms.filter(
      (a) => (a.atomic_num === 6 || a.atomic_num === 7) && a.formal_charge < 0
    ).length;
    if (negCn >= 2 || g.atoms.length >= 6) return true;
  }
  return false;
}

export interface SupergraphAtom {
  z: number;
  charge: number;
  radical: number;
  implicitH: number;
}

export interface SupergraphData {
  atoms: SupergraphAtom[];
  bondMatrix: number[][];
}

/** 将多个反应物 ChemGraph 合并为统一超图（与 Rust `merge_reactants_supergraph` 对齐） */
export function buildReactantSupergraph(reactants: ChemGraph[]): SupergraphData {
  const atoms: SupergraphAtom[] = [];
  const rawEdges: Array<[number, number, number]> = [];
  let offset = 0;

  for (const g of reactants) {
    const idToIdx = new Map<number, number>();
    for (let i = 0; i < g.atoms.length; i++) {
      const a = g.atoms[i];
      idToIdx.set(a.id, offset + i);
      atoms.push({
        z: a.atomic_num,
        charge: a.formal_charge || 0,
        radical: a.radical_electrons || 0,
        implicitH: a.implicit_h || 0,
      });
    }
    for (const b of g.bonds) {
      const u = idToIdx.get(b.from);
      const v = idToIdx.get(b.to);
      if (u !== undefined && v !== undefined && u !== v) {
        const ord = b.order === 4 ? 1.5 : b.order;
        rawEdges.push([u, v, ord]);
      }
    }
    offset += g.atoms.length;
  }

  const n = atoms.length;
  const bondMatrix: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (const [u, v, ord] of rawEdges) {
    bondMatrix[u][v] = ord;
    bondMatrix[v][u] = ord;
  }
  return { atoms, bondMatrix };
}

/** 构造与 `scripts/export_graphedit_onnx.py` / `sidecar_graphedit.rs` 严格一致的 16 维输入张量 */
export function encodeGraphEditTensors(sg: SupergraphData): {
  atomFeatures: Float32Array;
  bondMatrixFlat: Float32Array;
  n: number;
} {
  const n = sg.atoms.length;
  const atomFeatures = new Float32Array(n * 16);
  const bondMatrixFlat = new Float32Array(n * n);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      bondMatrixFlat[i * n + j] = sg.bondMatrix[i][j];
    }
  }

  for (let i = 0; i < n; i++) {
    const a = sg.atoms[i];
    const z = a.z;
    const chg = a.charge;
    let deg = 0;
    let hasPi = false;
    let hasDblO = false;
    let hasHal = false;
    for (let j = 0; j < n; j++) {
      const ord = sg.bondMatrix[i][j];
      if (ord > 0) {
        deg += ord;
        if (ord >= 1.5) hasPi = true;
        const zj = sg.atoms[j].z;
        if (zj === 8 && ord >= 1.9) hasDblO = true;
        if (zj === 9 || zj === 17 || zj === 35 || zj === 53) hasHal = true;
      }
    }

    const isHal = z === 9 || z === 17 || z === 35 || z === 53;
    const isMetal = z === 3 || z === 11 || z === 12 || z === 13 || z === 19 || z === 20 || z === 29 || z === 30 || z === 47;
    const isLg = isHal && Math.abs(deg - 1) < 0.25;
    const isNu = chg < 0 || ((z === 7 || z === 8 || z === 16) && !hasDblO && chg === 0);
    const isEl = (z === 6 && (hasDblO || hasHal)) || (chg > 0 && z !== 3 && z !== 11 && z !== 19);
    const isOhNh = (z === 7 || z === 8 || z === 16) && a.implicitH > 0;

    const base = i * 16;
    atomFeatures[base + 0] = z / 53.0;
    atomFeatures[base + 1] = chg / 2.0;
    atomFeatures[base + 2] = a.radical > 0 ? 1.0 : 0.0;
    atomFeatures[base + 3] = Math.min(deg, 4.0) / 4.0;
    atomFeatures[base + 4] = z === 6 ? 1.0 : 0.0;
    atomFeatures[base + 5] = z === 7 ? 1.0 : 0.0;
    atomFeatures[base + 6] = z === 8 ? 1.0 : 0.0;
    atomFeatures[base + 7] = isHal ? 1.0 : 0.0;
    atomFeatures[base + 8] = z === 1 ? 1.0 : 0.0;
    atomFeatures[base + 9] = isMetal ? 1.0 : 0.0;
    atomFeatures[base + 10] = hasPi ? 1.0 : 0.0;
    atomFeatures[base + 11] = isLg ? 1.0 : 0.0;
    atomFeatures[base + 12] = isNu ? 1.0 : 0.0;
    atomFeatures[base + 13] = isEl ? 1.0 : 0.0;
    atomFeatures[base + 14] = isOhNh ? 1.0 : 0.0;
    atomFeatures[base + 15] = paulingEn(z) / 4.0;
  }

  return { atomFeatures, bondMatrixFlat, n };
}

/** 将编辑后的 BE 矩阵与形式电荷严格物化为合法规范 SMILES（校验价态上限与元素守恒） */
function materializeEditedSupergraph(
  sg: SupergraphData,
  edits: Array<{ u: number; v: number; delta: number }>,
  chargeDeltas: Array<{ idx: number; delta: number }>
): string | null {
  const n = sg.atoms.length;
  if (n === 0) return null;

  const mat = sg.bondMatrix.map((row) => row.slice());
  const charges = sg.atoms.map((a) => a.charge);

  for (const e of edits) {
    if (e.u < 0 || e.u >= n || e.v < 0 || e.v >= n || e.u === e.v) return null;
    // 拦截多氟甲基（-CF₃/-CF₂-，BDE > 480 kJ/mol）的室温自发 C–F 断键释放 [F-] 幻觉（如 Tf₂O 乱拆 F⁻）
    if (e.delta < 0) {
      const zu = sg.atoms[e.u].z;
      const zv = sg.atoms[e.v].z;
      if ((zu === 6 && zv === 9) || (zu === 9 && zv === 6)) {
        const cIdx = zu === 6 ? e.u : e.v;
        let fCount = 0;
        for (let k = 0; k < n; k++) {
          if (sg.bondMatrix[cIdx][k] > 0 && sg.atoms[k].z === 9) fCount += 1;
        }
        if (fCount >= 2) return null;
      }
      // 拦截无催化条件下饱和 sp3 C–C 单键直接裂解（防止乙醇等被乱拆出甲烷碎片 C）
      if (zu === 6 && zv === 6 && sg.bondMatrix[e.u][e.v] === 1) {
        const uHasPi = sg.bondMatrix[e.u].some((o) => o >= 1.5);
        const vHasPi = sg.bondMatrix[e.v].some((o) => o >= 1.5);
        if (!uHasPi && !vHasPi) return null;
      }
    }
    const nextOrd = Math.round((mat[e.u][e.v] + e.delta) * 2) / 2;
    if (nextOrd < 0 || nextOrd > 3) return null;
    mat[e.u][e.v] = nextOrd;
    mat[e.v][e.u] = nextOrd;
  }
  for (const cd of chargeDeltas) {
    if (cd.idx < 0 || cd.idx >= n) return null;
    charges[cd.idx] += cd.delta;
    if (Math.abs(charges[cd.idx]) > 3) return null;
  }

  // 校验重原子价态上限 + 拦截相邻同号非零形式电荷（如 [C-]-[C-]、[C-]-[N-]）
  let origTotalH = 0;
  let origNetCharge = 0;
  for (let i = 0; i < n; i++) {
    origTotalH += sg.atoms[i].z === 1 ? 1 : sg.atoms[i].implicitH;
    origNetCharge += sg.atoms[i].charge;
    let bondSum = 0;
    for (let j = 0; j < n; j++) {
      const ord = mat[i][j];
      if (ord <= 0) continue;
      bondSum += ord;
      if (j > i && ord >= 0.5) {
        const qi = charges[i];
        const qj = charges[j];
        if ((qi > 0 && qj > 0) || (qi < 0 && qj < 0)) return null;
      }
    }
    const maxV = maxCovalentValence(sg.atoms[i].z, charges[i]);
    if (bondSum > maxV + 0.05) return null;
  }

  try {
    const mol = new OCL.Molecule(n, n * 2);
    for (let i = 0; i < n; i++) {
      const idx = mol.addAtom(sg.atoms[i].z);
      if (charges[i] !== 0) mol.setAtomCharge(idx, charges[i]);
      if (sg.atoms[i].radical === 1) {
        mol.setAtomRadical(idx, OCL.Molecule.cAtomRadicalStateD);
      } else if (sg.atoms[i].radical >= 2) {
        mol.setAtomRadical(idx, OCL.Molecule.cAtomRadicalStateT);
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const ord = mat[i][j];
        if (ord <= 0) continue;
        const bondType =
          ord >= 2.75
            ? OCL.Molecule.cBondTypeTriple
            : ord >= 1.75
              ? OCL.Molecule.cBondTypeDouble
              : ord >= 1.25
                ? OCL.Molecule.cBondTypeDelocalized
                : OCL.Molecule.cBondTypeSingle;
        const bIdx = mol.addBond(i, j);
        if (bondType !== OCL.Molecule.cBondTypeSingle) {
          mol.setBondType(bIdx, bondType);
        }
      }
    }
    mol.ensureHelperArrays(OCL.Molecule.cHelperRings);
    const smi = mol.toSmiles();
    if (!smi || !smi.trim()) return null;
    // 二次解析严格核验全原子守恒（含隐式氢总数、总净电荷、离散闭壳层价态与总价电子奇偶性）
    const reparsed = OCL.Molecule.fromSmiles(smi);
    const rAtoms = reparsed.getAllAtoms();
    if (rAtoms === 0) return null;
    reparsed.ensureHelperArrays(OCL.Molecule.cHelperRings);
    const inputHasRadical = sg.atoms.some((a) => a.radical > 0);
    let reparsedTotalH = 0;
    let reparsedNetCharge = 0;
    let totalValenceElec = 0;
    let allMainGroup = true;
    for (let i = 0; i < rAtoms; i++) {
      const z = reparsed.getAtomicNo(i);
      const q = reparsed.getAtomCharge(i);
      reparsedNetCharge += q;
      const ve = valenceElectronsForZ(z);
      if (ve !== null) {
        totalValenceElec += ve - q;
      } else {
        allMainGroup = false;
      }
      if (z === 1) {
        reparsedTotalH += 1;
      } else {
        const impH = reparsed.getImplicitHydrogens(i);
        reparsedTotalH += impH;
        totalValenceElec += impH;
        // 二次校验解析后每个原子的实际键级（含隐式氢）必须满足离散合法价态（拦截 3 价中性 O、5 价中性 S、4 价中性 N、4 价 [C-] 与 S(IV)/S(VI)-H 伪补氢）
        const connOrder = reparsed.getOccupiedValence(i);
        const totalVal = connOrder + impH;
        if (!inputHasRadical && !isValidClosedShellValence(z, q, totalVal)) {
          return null;
        }
        if (z === 16 && q === 0 && connOrder >= 4 && impH > 0) {
          return null;
        }
      }
    }
    if (reparsedTotalH !== origTotalH || reparsedNetCharge !== origNetCharge) {
      return null;
    }
    if (!inputHasRadical && allMainGroup && totalValenceElec % 2 !== 0) {
      return null;
    }
    // 拦截室温破坏芳香环（dearomatization：以 OCL 芳香原子数为准，兼容 Kekulé 单双键表示）与裸 [CH-]-[O+] 两性离子
    let origAromaticCount = 0;
    try {
      const origMol = new OCL.Molecule(n, n * 2);
      for (let i = 0; i < n; i++) {
        const idx = origMol.addAtom(sg.atoms[i].z);
        if (sg.atoms[i].charge !== 0) origMol.setAtomCharge(idx, sg.atoms[i].charge);
      }
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const ord = sg.bondMatrix[i][j];
          if (ord <= 0) continue;
          const bi = origMol.addBond(i, j);
          if (ord >= 2.75) origMol.setBondType(bi, OCL.Molecule.cBondTypeTriple);
          else if (ord >= 1.75) origMol.setBondType(bi, OCL.Molecule.cBondTypeDouble);
          else if (ord >= 1.25) origMol.setBondType(bi, OCL.Molecule.cBondTypeDelocalized);
        }
      }
      origMol.ensureHelperArrays(OCL.Molecule.cHelperRings);
      for (let i = 0; i < n; i++) {
        if (origMol.isAromaticAtom(i)) origAromaticCount += 1;
      }
    } catch {
      origAromaticCount = 0;
    }
    if (origAromaticCount >= 5) {
      let reparsedAromaticCount = 0;
      for (let i = 0; i < rAtoms; i++) {
        if (reparsed.isAromaticAtom(i)) reparsedAromaticCount += 1;
      }
      if (reparsedAromaticCount < origAromaticCount) return null;
    }
    for (let u = 0; u < rAtoms; u++) {
      if (reparsed.getAtomicNo(u) === 6 && reparsed.getAtomCharge(u) < 0) {
        const degU = reparsed.getConnAtoms(u);
        for (let a = 0; a < degU; a++) {
          const v = reparsed.getConnAtom(u, a);
          if (reparsed.getAtomicNo(v) === 8 && reparsed.getAtomCharge(v) > 0) return null;
        }
      }
    }
    // 拦截全杂原子（N/O/S）高张力三元环（如 S-O-[O+]、O-O-S、N-N-N 等图编辑幻觉闭环）
    for (let u = 0; u < rAtoms; u++) {
      const zu = reparsed.getAtomicNo(u);
      if (zu !== 7 && zu !== 8 && zu !== 16) continue;
      const degU = reparsed.getConnAtoms(u);
      for (let a = 0; a < degU; a++) {
        const v = reparsed.getConnAtom(u, a);
        if (v <= u) continue;
        const zv = reparsed.getAtomicNo(v);
        if (zv !== 7 && zv !== 8 && zv !== 16) continue;
        const degV = reparsed.getConnAtoms(v);
        for (let b = 0; b < degV; b++) {
          const w = reparsed.getConnAtom(v, b);
          if (w <= v) continue;
          const zw = reparsed.getAtomicNo(w);
          if (zw !== 7 && zw !== 8 && zw !== 16) continue;
          if (reparsed.getBond(u, w) >= 0) return null;
        }
      }
    }
    return reparsed.toSmiles();
  } catch {
    return null;
  }
}

function softmax5(a0: number, a1: number, a2: number, a3: number, a4: number): [number, number, number, number, number] {
  const m = Math.max(a0, a1, a2, a3, a4);
  const e0 = Math.exp(a0 - m);
  const e1 = Math.exp(a1 - m);
  const e2 = Math.exp(a2 - m);
  const e3 = Math.exp(a3 - m);
  const e4 = Math.exp(a4 - m);
  const s = e0 + e1 + e2 + e3 + e4 || 1;
  return [e0 / s, e1 / s, e2 / s, e3 / s, e4 / s];
}

/** 内置确定性 BE 矩阵图编辑启发式（当 ONNX 会话不可用或在纯 Node 环境下回退） */
export function predictBuiltinBeEditsWeb(
  reactants: ChemGraph[],
  topK = 5
): GraphEditCandidate[] {
  if (hasTransitionMetalComplexForGraphEdit(reactants)) return [];
  const sg = buildReactantSupergraph(reactants);
  const n = sg.atoms.length;
  if (n < 2) return [];

  const origSmiles = materializeEditedSupergraph(sg, [], []);
  const out: GraphEditCandidate[] = [];
  const seen = new Set<string>(origSmiles ? [origSmiles] : []);

  const pushCand = (smiles: string | null, score: number, editSummary: string) => {
    if (!smiles || seen.has(smiles)) return;
    seen.add(smiles);
    out.push({
      smiles,
      score: Math.round(score * 1000) / 1000,
      engine: 'builtin_be',
      editSummary,
    });
  };

  // 识别亲核原子、亲电碳与离去卤素
  const nucs: number[] = [];
  const elecs: number[] = [];
  const lgs: Array<{ carbon: number; hal: number }> = [];

  for (let i = 0; i < n; i++) {
    const a = sg.atoms[i];
    if (a.charge < 0 && (a.z === 6 || a.z === 7 || a.z === 8 || a.z === 16 || a.z === 9 || a.z === 17 || a.z === 35 || a.z === 53)) {
      nucs.push(i);
    } else if ((a.z === 7 || a.z === 8 || a.z === 16) && a.charge === 0) {
      nucs.push(i);
    }
    if (a.z === 6) {
      for (let j = 0; j < n; j++) {
        const ord = sg.bondMatrix[i][j];
        if (ord <= 0) continue;
        const zj = sg.atoms[j].z;
        if (ord === 1 && (zj === 17 || zj === 35 || zj === 53)) {
          lgs.push({ carbon: i, hal: j });
        } else if (ord >= 2 && zj === 8) {
          elecs.push(i);
        }
      }
    }
  }

  // 1. SN2 协同断键/成键：Nu -> C-X
  for (const nu of nucs.slice(0, 4)) {
    for (const { carbon, hal } of lgs.slice(0, 4)) {
      if (nu === carbon || nu === hal || sg.bondMatrix[nu][carbon] > 0) continue;
      const chargeDeltas: Array<{ idx: number; delta: number }> = [{ idx: hal, delta: -1 }];
      if (sg.atoms[nu].charge < 0) chargeDeltas.push({ idx: nu, delta: 1 });
      const smi = materializeEditedSupergraph(
        sg,
        [
          { u: carbon, v: hal, delta: -1 },
          { u: nu, v: carbon, delta: 1 },
        ],
        chargeDeltas
      );
      pushCand(smi, 0.72, `BE 协同 SN2：成键(${nu}-${carbon}) + 断键(${carbon}-${hal})`);
    }
  }

  // 2. 亲核加成到羰基：Nu -> C=O
  for (const nu of nucs.slice(0, 4)) {
    for (const cIdx of elecs.slice(0, 4)) {
      if (nu === cIdx || sg.bondMatrix[nu][cIdx] > 0) continue;
      const oIdx = sg.bondMatrix[cIdx].findIndex((ord, j) => ord >= 2 && sg.atoms[j].z === 8);
      if (oIdx < 0) continue;
      const chargeDeltas: Array<{ idx: number; delta: number }> = [{ idx: oIdx, delta: -1 }];
      if (sg.atoms[nu].charge < 0) chargeDeltas.push({ idx: nu, delta: 1 });
      const smi = materializeEditedSupergraph(
        sg,
        [
          { u: cIdx, v: oIdx, delta: -1 },
          { u: nu, v: cIdx, delta: 1 },
        ],
        chargeDeltas
      );
      pushCand(smi, 0.66, `BE 亲核加成：成键(${nu}-${cIdx}) + 降键(${cIdx}=${oIdx})`);
    }
  }

  out.sort((a, b) => b.score - a.score);
  return out.slice(0, topK);
}

// ── 浏览器端 ONNX Runtime Web 会话单例 ──

interface OrtSessionLike {
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array; dims: readonly number[] }>>;
}

let cachedSessionPromise: Promise<OrtSessionLike | null> | null = null;
let cachedLoadError: string | null = null;
let cachedModelReady = false;
let injectedNodeSession: OrtSessionLike | null = null;

/** 供 Node 红队/基准脚本注入真实 graphedit_be.onnx 会话，不引入浏览器端 Node 依赖 */
export function injectWebGraphEditSessionForNode(session: OrtSessionLike | null): void {
  injectedNodeSession = session;
  cachedModelReady = Boolean(session);
  cachedLoadError = null;
}

function resolveAssetBaseUrl(): string {
  try {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL;
    if (typeof base === 'string' && base.length > 0) {
      return base.endsWith('/') ? base : `${base}/`;
    }
  } catch {
    // ignore in non-Vite Node environments
  }
  return '/';
}

async function getOrLoadWebGraphEditSession(): Promise<OrtSessionLike | null> {
  if (injectedNodeSession) {
    return injectedNodeSession;
  }
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return null;
  }
  if (cachedSessionPromise) return cachedSessionPromise;

  cachedSessionPromise = (async () => {
    try {
      const ort = await import('onnxruntime-web/wasm');
      const base = resolveAssetBaseUrl();
      // 使用本地 public/ort/ 静态 WASM 文件，并设单线程以兼容无 COOP/COEP 的 GitHub Pages 与 Android WebView
      ort.env.wasm.wasmPaths = `${base}ort/`;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;

      const modelUrl = `${base}models/graphedit_be.onnx`;
      const resp = await fetch(modelUrl);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} loading ${modelUrl}`);
      }
      const buf = new Uint8Array(await resp.arrayBuffer());
      const session = await ort.InferenceSession.create(buf, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      cachedModelReady = true;
      cachedLoadError = null;
      return session as unknown as OrtSessionLike;
    } catch (err) {
      cachedModelReady = false;
      cachedLoadError = err instanceof Error ? err.message : String(err);
      // 允许后续重试
      cachedSessionPromise = null;
      return null;
    }
  })();

  return cachedSessionPromise;
}

export async function getWebGraphEditModelStatus(): Promise<GraphEditModelStatus> {
  const base = resolveAssetBaseUrl();
  const modelPath = `${base}models/graphedit_be.onnx`;
  if (cachedModelReady) {
    return {
      installed: true,
      onnxReady: true,
      builtinCoreReady: true,
      modelDir: `${base}models`,
      modelPath,
      modelId: 'GraphEdit-BE-Web-ONNX-v1',
      message: 'Web ONNX Runtime 已加载 GraphEdit-BE 神经图编辑模型（约 1.06 MB，100% 本地离线 WASM 推理）',
    };
  }
  // 轻量探针检查静态模型文件是否存在
  if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
    try {
      const head = await fetch(modelPath, { method: 'HEAD' });
      if (head.ok) {
        return {
          installed: true,
          onnxReady: true,
          builtinCoreReady: true,
          modelDir: `${base}models`,
          modelPath,
          modelId: 'GraphEdit-BE-Web-ONNX-v1',
          message: 'GraphEdit-BE ONNX 模型已随 Web 端预置（首次推理时按需加载 WASM 运行时）',
        };
      }
    } catch {
      // ignore probe failure
    }
  }
  return {
    installed: false,
    onnxReady: false,
    builtinCoreReady: true,
    modelDir: `${base}models`,
    modelPath: null,
    modelId: 'Carbene-BE-Web-Core-v1',
    message: cachedLoadError
      ? `ONNX Web 运行时未就绪（${cachedLoadError}），已自动回退至内置 BE 矩阵图编辑核`
      : '内置 BE 矩阵图编辑核已就绪',
  };
}

/**
 * 浏览器端执行 GraphEdit-BE ONNX 神经图编辑推理（失败或超限时无感回退至内置 BE 核）
 */
export async function predictGraphEditWebOnnx(
  reactants: ChemGraph[],
  topK = 5
): Promise<GraphEditPredictionResult> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (hasTransitionMetalComplexForGraphEdit(reactants)) {
    return {
      engine: 'builtin_be',
      modelId: 'Carbene-BE-Web-Core-v1',
      candidates: [],
      elapsedMs: Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)),
    };
  }
  const sg = buildReactantSupergraph(reactants);
  const n = sg.atoms.length;

  if (n < 2 || n > 96) {
    const fallback = predictBuiltinBeEditsWeb(reactants, topK);
    return {
      engine: 'builtin_be',
      modelId: 'Carbene-BE-Web-Core-v1',
      candidates: fallback,
      elapsedMs: Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)),
    };
  }

  const session = await getOrLoadWebGraphEditSession();
  if (!session) {
    const fallback = predictBuiltinBeEditsWeb(reactants, topK);
    return {
      engine: 'builtin_be',
      modelId: 'Carbene-BE-Web-Core-v1',
      candidates: fallback,
      elapsedMs: Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)),
    };
  }

  try {
    const ort = await import('onnxruntime-web/wasm');
    const { atomFeatures, bondMatrixFlat } = encodeGraphEditTensors(sg);
    const atomTensor = new ort.Tensor('float32', atomFeatures, [1, n, 16]);
    const bondTensor = new ort.Tensor('float32', bondMatrixFlat, [1, n, n]);

    const outputs = await session.run({
      atom_features: atomTensor,
      bond_matrix: bondTensor,
    });

    const deltaB = outputs.delta_b_logits?.data;
    if (!deltaB || deltaB.length < n * n * 5) {
      throw new Error('delta_b_logits shape mismatch');
    }

    const breakCands: Array<{ u: number; v: number; delta: number; prob: number }> = [];
    const formCands: Array<{ u: number; v: number; delta: number; prob: number }> = [];

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const off = (i * n + j) * 5;
        const probs = softmax5(
          deltaB[off + 0],
          deltaB[off + 1],
          deltaB[off + 2],
          deltaB[off + 3],
          deltaB[off + 4]
        );
        for (let c = 0; c < 5; c++) {
          const delta = DELTA_B_CLASSES[c];
          if (delta === 0) continue;
          const p = probs[c];
          if (p < 0.12) continue;
          if (delta < 0 && sg.bondMatrix[i][j] + delta >= 0) {
            breakCands.push({ u: i, v: j, delta, prob: p });
          } else if (delta > 0 && sg.bondMatrix[i][j] + delta <= 3) {
            formCands.push({ u: i, v: j, delta, prob: p });
          }
        }
      }
    }

    breakCands.sort((a, b) => b.prob - a.prob);
    formCands.sort((a, b) => b.prob - a.prob);

    const origSmiles = materializeEditedSupergraph(sg, [], []);
    const seen = new Set<string>(origSmiles ? [origSmiles] : []);
    const candidates: GraphEditCandidate[] = [];

    const tryAdd = (
      edits: Array<{ u: number; v: number; delta: number }>,
      chargeDeltas: Array<{ idx: number; delta: number }>,
      score: number,
      summary: string
    ) => {
      const smi = materializeEditedSupergraph(sg, edits, chargeDeltas);
      if (!smi || seen.has(smi)) return;
      seen.add(smi);
      candidates.push({
        smiles: smi,
        score: Math.round(score * 1000) / 1000,
        engine: 'onnx',
        editSummary: summary,
      });
    };

    // 1. 协同断键 + 成键组合（Top-6 × Top-6）
    for (const brk of breakCands.slice(0, 6)) {
      for (const frm of formCands.slice(0, 6)) {
        if (brk.u === frm.u && brk.v === frm.v) continue;
        const joint = Math.sqrt(brk.prob * frm.prob);
        const summary = `ONNX 协同 ΔB: (${brk.u}-${brk.v} ${brk.delta}) + (${frm.u}-${frm.v} +${frm.delta})`;
        tryAdd([brk, frm], [], joint, summary);
        // 尝试离子化电荷转移（常见于亲核取代/离去基解离）
        tryAdd(
          [brk, frm],
          [
            { idx: brk.v, delta: -1 },
            { idx: frm.u, delta: 1 },
          ],
          joint * 0.94,
          `${summary} [离子转移]`
        );
      }
    }

    // 2. 单键编辑候选（加成/解离）
    for (const frm of formCands.slice(0, 4)) {
      tryAdd([frm], [], frm.prob * 0.85, `ONNX 成键 ΔB: (${frm.u}-${frm.v} +${frm.delta})`);
    }
    for (const brk of breakCands.slice(0, 4)) {
      tryAdd([brk], [], brk.prob * 0.82, `ONNX 断键 ΔB: (${brk.u}-${brk.v} ${brk.delta})`);
    }

    // 若 ONNX 候选不足，补充内置 BE 启发式
    if (candidates.length < topK) {
      for (const fb of predictBuiltinBeEditsWeb(reactants, topK)) {
        if (!seen.has(fb.smiles)) {
          seen.add(fb.smiles);
          candidates.push(fb);
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const elapsedMs = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));
    return {
      engine: 'onnx',
      modelId: 'GraphEdit-BE-Web-ONNX-v1',
      candidates: candidates.slice(0, topK),
      elapsedMs,
    };
  } catch {
    const fallback = predictBuiltinBeEditsWeb(reactants, topK);
    return {
      engine: 'builtin_be',
      modelId: 'Carbene-BE-Web-Core-v1',
      candidates: fallback,
      elapsedMs: Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)),
    };
  }
}
