/**
 * Carbene 统一化学图立体化学与拓扑规范化门禁（ChemGraph Sanitizer）
 *
 * 目标：从架构上彻底消灭“非手性中心画楔形键 / 外消旋反应误标单一 (R)/(S) / 三元环两根楔形挤向同一杂原子”问题。
 * - sanitizeChemGraphStereoLocal(): 纯 TS 零依赖同步清洗（供实时规则引擎与离线环境使用）
 * - sanitizeGraphWithOclMolecule(): 基于 OpenChemLib 20 年工业级 IUPAC 立体引擎
 *   (isAtomStereoCenter / getStereoProblem / setStereoBondsFromParity / stripStereoInformation)
 *   的权威校验与重放（供 Web Worker 与自动化 CI 测试共同调用）
 */

import type { Molecule as OclMolecule } from 'openchemlib';
import { cloneGraph } from './localKernel';
import type { AtomNode, BondStereo, ChemGraph } from './types';

function findSmallRingAtoms(graph: ChemGraph, maxRingSize = 4): Set<number> {
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const inSmallRing = new Set<number>();
  for (const b of graph.bonds) {
    // BFS shortest path from b.from to b.to without using edge (b.from, b.to)
    const dist = new Map<number, number>([[b.from, 0]]);
    const queue: number[] = [b.from];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const d = dist.get(cur)!;
      if (d >= maxRingSize - 1) continue;
      for (const nxt of adj.get(cur) ?? []) {
        if (cur === b.from && nxt === b.to) continue;
        if (nxt === b.to) {
          inSmallRing.add(b.from);
          inSmallRing.add(b.to);
          // Also mark intermediate vertices on this shortest cycle
          inSmallRing.add(cur);
          break;
        }
        if (!dist.has(nxt)) {
          dist.set(nxt, d + 1);
          queue.push(nxt);
        }
      }
    }
  }
  return inSmallRing;
}

function isPlausibleLocalStereocenter(
  atom: AtomNode,
  incidentBonds: Array<{ order: number; otherId: number }>
): boolean {
  // 只有 sp3 四面体碳/硅/四配位氮/硫磷中心才可能是手性中心
  if (![6, 7, 14, 15, 16].includes(atom.atomic_num)) return false;
  if (incidentBonds.some((b) => b.order > 1)) return false;
  // 含 >= 2 个隐式氢（如 -CH2-, -CH3, -NH2）绝不可能是手性中心
  if (atom.implicit_h >= 2) return false;
  const totalNeighbors = incidentBonds.length + atom.implicit_h;
  if (atom.atomic_num === 6 || atom.atomic_num === 14) {
    return totalNeighbors === 4 && incidentBonds.length >= 3;
  }
  return totalNeighbors >= 3;
}

/**
 * 纯同步本地立体键门禁：
 * 1. 若 stripAllStereo=true（非手性底物经非对映选择性反应得外消旋体），清除所有绝对手性楔形/虚线键；
 * 2. 清除非单键、非手性中心上的非法楔形/虚线键；
 * 3. 禁止 3/4 元小环内两条立体键同时汇聚到同一杂原子（如环氧化物氧原子）。
 */
export function sanitizeChemGraphStereoLocal(
  input: ChemGraph,
  opts?: { stripAllStereo?: boolean }
): ChemGraph {
  const g = cloneGraph(input);
  if (opts?.stripAllStereo) {
    for (const b of g.bonds) b.stereo = 'None';
    return g;
  }

  const atomMap = new Map<number, AtomNode>(g.atoms.map((a) => [a.id, a]));
  const incMap = new Map<number, Array<{ order: number; otherId: number }>>();
  for (const a of g.atoms) incMap.set(a.id, []);
  for (const b of g.bonds) {
    incMap.get(b.from)?.push({ order: b.order, otherId: b.to });
    incMap.get(b.to)?.push({ order: b.order, otherId: b.from });
  }

  const smallRingAtoms = findSmallRingAtoms(g, 4);

  // 统计指向同一个小环杂原子的立体键数量
  const stereoToTargetCount = new Map<number, number>();
  for (const b of g.bonds) {
    if (b.stereo !== 'None') {
      stereoToTargetCount.set(b.to, (stereoToTargetCount.get(b.to) ?? 0) + 1);
    }
  }

  for (const b of g.bonds) {
    if (b.stereo === 'None') continue;
    if (b.order !== 1) {
      b.stereo = 'None';
      continue;
    }
    const fromAtom = atomMap.get(b.from);
    const toAtom = atomMap.get(b.to);
    if (!fromAtom || !toAtom) {
      b.stereo = 'None';
      continue;
    }

    // 规则 A：小环内禁止多条立体键同时指向同一杂原子（如环氧化物 O）
    if (
      toAtom.atomic_num !== 6 &&
      smallRingAtoms.has(toAtom.id) &&
      (stereoToTargetCount.get(toAtom.id) ?? 0) >= 2
    ) {
      b.stereo = 'None';
      continue;
    }

    // 规则 B：立体键尖端（from）必须是合理四面体手性候选中心；若只有 to 是候选中心则自动翻转方向
    const fromOk = isPlausibleLocalStereocenter(fromAtom, incMap.get(fromAtom.id) ?? []);
    const toOk = isPlausibleLocalStereocenter(toAtom, incMap.get(toAtom.id) ?? []);
    if (!fromOk && toOk) {
      const tmp = b.from;
      b.from = b.to;
      b.to = tmp;
    } else if (!fromOk && !toOk) {
      b.stereo = 'None';
    }
  }

  return g;
}

export interface OclSanitizeResult {
  graph: ChemGraph;
  /** 带有 Wedge/Dash 立体键但存在几何冲突或落在非手性中心上的非法立体键数（必须为 0） */
  invalidStereoBondsAfter: number;
  /** 本次自动修复/清理掉的非法立体键数 */
  invalidStereoBondsFixed: number;
  /** 合法的未指定/外消旋手性中心数（如非手性反应生成的 (±) 平面产物） */
  unspecifiedRacemicCenters: number;
  cipCentersAfter: Array<{ atomId: number; label: 'R' | 'S' | 'r' | 's' }>;
}

/**
 * 基于 OpenChemLib 工业级 IUPAC 立体化学引擎的权威清洗：
 * - 利用 isAtomStereoCenter / getStereoProblem 检测真正非法的立体键（落在非手性中心或导致立体冲突的 Wedge/Dash）；
 * - 若 racemic=true，严格按外消旋体剥离绝对手性楔形键；
 * - 否则仅对真正手性中心保留规范立体键，若某个带立体键的手性中心报几何冲突则调用 setStereoBondsFromParity() 按 IUPAC 偏好重选环外键。
 */
export function sanitizeGraphWithOclMolecule(
  input: ChemGraph,
  MoleculeCtor: typeof OclMolecule,
  opts?: { racemic?: boolean }
): OclSanitizeResult {
  const g = sanitizeChemGraphStereoLocal(input, { stripAllStereo: opts?.racemic });
  if (g.atoms.length === 0) {
    return {
      graph: g,
      invalidStereoBondsAfter: 0,
      invalidStereoBondsFixed: 0,
      unspecifiedRacemicCenters: 0,
      cipCentersAfter: [],
    };
  }

  const buildOcl = (graph: ChemGraph) => {
    const mol = new MoleculeCtor(graph.atoms.length, graph.bonds.length);
    const idToOcl = new Map<number, number>();
    const oclToId = new Map<number, number>();
    const bondKeyToGraphIdx = new Map<string, number>();

    for (const a of graph.atoms) {
      const idx = mol.addAtom(a.atomic_num);
      if (a.formal_charge) mol.setAtomCharge(idx, a.formal_charge);
      if (a.radical_electrons === 1) mol.setAtomRadical(idx, MoleculeCtor.cAtomRadicalStateD);
      else if (a.radical_electrons >= 2) mol.setAtomRadical(idx, MoleculeCtor.cAtomRadicalStateT);
      mol.setAtomX(idx, a.pos_2d[0] / 48);
      mol.setAtomY(idx, a.pos_2d[1] / 48);
      idToOcl.set(a.id, idx);
      oclToId.set(idx, a.id);
    }

    graph.bonds.forEach((b, gIdx) => {
      const i1 = idToOcl.get(b.from);
      const i2 = idToOcl.get(b.to);
      if (i1 !== undefined && i2 !== undefined) {
        const bi = mol.addBond(i1, i2);
        let bt = MoleculeCtor.cBondTypeSingle;
        if (b.order >= 3) bt = MoleculeCtor.cBondTypeTriple;
        else if (b.order === 2) bt = MoleculeCtor.cBondTypeDouble;
        else if (b.stereo === 'Wedge') bt = MoleculeCtor.cBondTypeUp;
        else if (b.stereo === 'Dash') bt = MoleculeCtor.cBondTypeDown;
        mol.setBondType(bi, bt);
        bondKeyToGraphIdx.set(`${Math.min(i1, i2)}-${Math.max(i1, i2)}`, gIdx);
      }
    });

    mol.ensureHelperArrays(MoleculeCtor.cHelperCIP);
    return { mol, idToOcl, oclToId, bondKeyToGraphIdx };
  };

  const { mol, idToOcl, oclToId, bondKeyToGraphIdx } = buildOcl(g);
  let invalidStereoBondsFixed = 0;

  if (opts?.racemic) {
    mol.stripStereoInformation();
    for (let i = 0; i < mol.getAllAtoms(); i++) {
      mol.convertStereoBondsToSingleBonds(i);
    }
    for (const b of g.bonds) {
      if (b.stereo !== 'None') {
        b.stereo = 'None';
        invalidStereoBondsFixed++;
      }
    }
  } else {
    // 1. 清除任何连在非真实手性中心上的 Wedge/Dash
    const atomsWithStereoBond = new Set<number>();
    for (const b of g.bonds) {
      if (b.stereo === 'None') continue;
      const fromIdx = idToOcl.get(b.from);
      if (fromIdx === undefined || !mol.isAtomStereoCenter(fromIdx)) {
        b.stereo = 'None';
        invalidStereoBondsFixed++;
      } else {
        atomsWithStereoBond.add(fromIdx);
      }
    }

    // 2. 仅当某个“实际画了立体键的手性中心”被 OCL 报出立体几何冲突时，才由 setStereoBondsFromParity() 按 IUPAC 规则重选环外键
    let hasConflictingDrawnStereo = false;
    for (const idx of atomsWithStereoBond) {
      if (mol.getStereoProblem(idx)) {
        hasConflictingDrawnStereo = true;
        break;
      }
    }

    if (hasConflictingDrawnStereo) {
      mol.setStereoBondsFromParity();
      mol.ensureHelperArrays(MoleculeCtor.cHelperCIP);
      for (let bi = 0; bi < mol.getAllBonds(); bi++) {
        const a1 = mol.getBondAtom(0, bi);
        const a2 = mol.getBondAtom(1, bi);
        const gIdx = bondKeyToGraphIdx.get(`${Math.min(a1, a2)}-${Math.max(a1, a2)}`);
        if (gIdx === undefined) continue;
        const bt = mol.getBondType(bi);
        const newStereo: BondStereo =
          bt === MoleculeCtor.cBondTypeUp
            ? 'Wedge'
            : bt === MoleculeCtor.cBondTypeDown
              ? 'Dash'
              : 'None';
        const id1 = oclToId.get(a1);
        const id2 = oclToId.get(a2);
        if (id1 !== undefined && id2 !== undefined && newStereo !== 'None') {
          g.bonds[gIdx].from = id1;
          g.bonds[gIdx].to = id2;
        }
        if (g.bonds[gIdx].stereo !== newStereo) {
          g.bonds[gIdx].stereo = newStereo;
          invalidStereoBondsFixed++;
        }
      }
    }
  }

  // 最终复验
  const finalCheck = buildOcl(g);
  const finalStereoBondAtoms = new Set<number>();
  let invalidStereoBondsAfter = 0;
  for (const b of g.bonds) {
    if (b.stereo === 'None') continue;
    const fIdx = finalCheck.idToOcl.get(b.from);
    if (fIdx === undefined || !finalCheck.mol.isAtomStereoCenter(fIdx)) {
      invalidStereoBondsAfter++;
    } else {
      finalStereoBondAtoms.add(fIdx);
    }
  }

  let unspecifiedRacemicCenters = 0;
  const cipCentersAfter: Array<{ atomId: number; label: 'R' | 'S' | 'r' | 's' }> = [];
  for (let i = 0; i < finalCheck.mol.getAllAtoms(); i++) {
    const hasProb = finalCheck.mol.getStereoProblem(i);
    if (hasProb) {
      if (finalStereoBondAtoms.has(i)) invalidStereoBondsAfter++;
      else if (finalCheck.mol.isAtomStereoCenter(i)) unspecifiedRacemicCenters++;
    }
    const parity = finalCheck.mol.getAtomCIPParity(i);
    const aid = finalCheck.oclToId.get(i);
    if (
      aid !== undefined &&
      parity !== MoleculeCtor.cAtomCIPParityNone &&
      parity !== MoleculeCtor.cAtomCIPParityProblem
    ) {
      const isPseudo = finalCheck.mol.isAtomParityPseudo(i);
      const label =
        parity === MoleculeCtor.cAtomCIPParityRorM
          ? isPseudo ? 'r' : 'R'
          : isPseudo ? 's' : 'S';
      cipCentersAfter.push({ atomId: aid, label });
    }
  }

  return {
    graph: g,
    invalidStereoBondsAfter,
    invalidStereoBondsFixed,
    unspecifiedRacemicCenters,
    cipCentersAfter,
  };
}
