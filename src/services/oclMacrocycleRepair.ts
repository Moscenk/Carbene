/**
 * OpenChemLib SMILES 解析器对大环芳香体系（如卟吩、TAPP、酞菁、咕啉等 >=11 元小写芳香 SMILES）
 * 仅对小环执行 Kekulé 化，常将大环内未配对的双键残留为假自由基（cAtomRadicalStateD）。
 * 本模块在不触及显式非环自由基与小环体系的前提下，通过 2-core 共轭环系内的交错增广路
 * （alternating augmenting path）无损恢复完整 Kekulé 双键并清除假自由基标记。
 */

interface OclMoleculeLike {
  getAllAtoms(): number;
  getAllBonds(): number;
  getAtomicNo(atom: number): number;
  getAtomRadical(atom: number): number;
  setAtomRadical(atom: number, state: number): void;
  getBondAtom(no: number, bond: number): number;
  getBondOrder(bond: number): number;
  setBondType(bond: number, type: number): void;
}

interface OclMoleculeCtorLike {
  cAtomRadicalStateD: number;
  cBondTypeSingle: number;
  cBondTypeDouble: number;
}

export function repairOclMacrocycleKekule(
  MoleculeCtor: OclMoleculeCtorLike,
  mol: OclMoleculeLike,
  smiles: string
): boolean {
  if (!/[cnos]/.test(smiles)) return false;
  const n = mol.getAllAtoms();
  const m = mol.getAllBonds();
  if (n < 11 || m < 11) return false;

  const radAtoms: number[] = [];
  for (let i = 0; i < n; i++) {
    const z = mol.getAtomicNo(i);
    if (
      mol.getAtomRadical(i) === MoleculeCtor.cAtomRadicalStateD &&
      (z === 6 || z === 7)
    ) {
      radAtoms.push(i);
    }
  }
  if (radAtoms.length < 2 || radAtoms.length % 2 !== 0) return false;

  // 提取重原子 2-core，确保仅处理闭合环系内部的未 Kekulé 化假自由基
  const deg = new Int32Array(n);
  const inCore = new Uint8Array(n);
  const adj: Array<Array<{ to: number; bi: number }>> = Array.from({ length: n }, () => []);
  for (let bi = 0; bi < m; bi++) {
    const u = mol.getBondAtom(0, bi);
    const v = mol.getBondAtom(1, bi);
    if (mol.getAtomicNo(u) <= 1 || mol.getAtomicNo(v) <= 1) continue;
    adj[u].push({ to: v, bi });
    adj[v].push({ to: u, bi });
    deg[u]++;
    deg[v]++;
  }
  const pruneQ: number[] = [];
  for (let i = 0; i < n; i++) {
    if (mol.getAtomicNo(i) > 1) {
      inCore[i] = 1;
      if (deg[i] <= 1) pruneQ.push(i);
    }
  }
  while (pruneQ.length > 0) {
    const u = pruneQ.pop()!;
    if (!inCore[u]) continue;
    inCore[u] = 0;
    for (const e of adj[u]) {
      if (inCore[e.to] && --deg[e.to] <= 1) pruneQ.push(e.to);
    }
  }
  if (!radAtoms.every((i) => inCore[i])) return false;

  const order = new Int32Array(m);
  for (let bi = 0; bi < m; bi++) order[bi] = mol.getBondOrder(bi);

  const rem = new Set<number>(radAtoms);
  const findAugmentingPath = (start: number): { end: number; bonds: number[] } | null => {
    // 迭代加深交错路径搜索（允许跨越奇数五元吡咯环，限制每步不重复边与同奇偶状态）
    const maxDepth = Math.min(28, m);
    for (let limit = 1; limit <= maxDepth; limit += 2) {
      const usedBond = new Uint8Array(m);
      const pathBonds: number[] = [];
      let foundEnd = -1;
      let budget = 20000;
      const dfs = (u: number, needOrd: 1 | 2, depth: number): boolean => {
        if (--budget <= 0) return false;
        if (depth === limit) return false;
        for (const e of adj[u]) {
          if (!inCore[e.to] || usedBond[e.bi] || order[e.bi] !== needOrd) continue;
          if (needOrd === 1 && e.to !== start && rem.has(e.to)) {
            pathBonds.push(e.bi);
            foundEnd = e.to;
            return true;
          }
          if (depth + 1 < limit) {
            usedBond[e.bi] = 1;
            pathBonds.push(e.bi);
            if (dfs(e.to, needOrd === 1 ? 2 : 1, depth + 1)) return true;
            pathBonds.pop();
            usedBond[e.bi] = 0;
          }
        }
        return false;
      };
      if (dfs(start, 1, 0) && foundEnd !== -1) {
        return { end: foundEnd, bonds: pathBonds };
      }
    }
    return null;
  };

  while (rem.size >= 2) {
    const start = rem.values().next().value as number;
    const aug = findAugmentingPath(start);
    if (!aug) return false;
    for (const bi of aug.bonds) {
      order[bi] = order[bi] === 1 ? 2 : 1;
    }
    rem.delete(start);
    rem.delete(aug.end);
  }

  if (rem.size !== 0) return false;
  for (let bi = 0; bi < m; bi++) {
    if (order[bi] !== mol.getBondOrder(bi)) {
      mol.setBondType(
        bi,
        order[bi] === 2 ? MoleculeCtor.cBondTypeDouble : MoleculeCtor.cBondTypeSingle
      );
    }
  }
  for (const i of radAtoms) {
    mol.setAtomRadical(i, 0);
  }
  return true;
}
