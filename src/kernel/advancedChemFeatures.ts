import type { ChemGraph, EnhancedStereoKind, PolymerSGroup } from './types';

/**
 * 计算单原子的 2 跳拓扑指纹（元素 + 度 + 邻接元素/键级多重集），
 * 用于反应前后确定性原子-原子映射 (Atom-Atom Mapping, AAM)。
 */
function buildAtomFingerprints(graph: ChemGraph): Map<number, string> {
  const amap = new Map(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ to: b.to, order: b.order });
    adj.get(b.to)?.push({ to: b.from, order: b.order });
  }

  const fp = new Map<number, string>();
  for (const a of graph.atoms) {
    const nbs = (adj.get(a.id) ?? [])
      .map((e) => `${amap.get(e.to)?.atomic_num ?? 0}:${e.order}`)
      .sort()
      .join(',');
    fp.set(a.id, `${a.atomic_num}|${(adj.get(a.id) ?? []).length}|${nbs}`);
  }
  return fp;
}

export interface AtomMappingResult {
  mappedCount: number;
  unmappedReactantAtoms: number;
  unmappedProductAtoms: number;
  reactantGraphs: ChemGraph[];
  productGraphs: ChemGraph[];
}

/**
 * 确定性反应原子-原子映射 (AAM)：
 * 优先按 2 跳拓扑指纹精确匹配，再按元素号回退贪心匹配，
 * 为反应物与产物中的对应重原子写入统一的 `atom_map_num` (:1, :2, ...)。
 */
export function computeAtomAtomMapping(
  reactants: ChemGraph[],
  products: ChemGraph[]
): AtomMappingResult {
  const rClones: ChemGraph[] = reactants.map((g) => JSON.parse(JSON.stringify(g)) as ChemGraph);
  const pClones: ChemGraph[] = products.map((g) => JSON.parse(JSON.stringify(g)) as ChemGraph);

  // 清除旧映射
  for (const g of [...rClones, ...pClones]) {
    for (const a of g.atoms) a.atom_map_num = undefined;
  }

  type Ref = { gIdx: number; atomId: number; z: number; fp: string };
  const rPool: Ref[] = [];
  const pPool: Ref[] = [];

  rClones.forEach((g, gIdx) => {
    const fps = buildAtomFingerprints(g);
    for (const a of g.atoms) {
      if (a.atomic_num === 1) continue;
      rPool.push({ gIdx, atomId: a.id, z: a.atomic_num, fp: fps.get(a.id) || '' });
    }
  });
  pClones.forEach((g, gIdx) => {
    const fps = buildAtomFingerprints(g);
    for (const a of g.atoms) {
      if (a.atomic_num === 1) continue;
      pPool.push({ gIdx, atomId: a.id, z: a.atomic_num, fp: fps.get(a.id) || '' });
    }
  });

  const usedR = new Set<number>();
  const usedP = new Set<number>();
  let mapNum = 1;

  // 第一轮：精确 2 跳拓扑指纹匹配
  for (let ri = 0; ri < rPool.length; ri++) {
    const r = rPool[ri];
    const pi = pPool.findIndex((p, idx) => !usedP.has(idx) && p.fp === r.fp);
    if (pi >= 0) {
      usedR.add(ri);
      usedP.add(pi);
      const rAtom = rClones[r.gIdx].atoms.find((a) => a.id === r.atomId);
      const pAtom = pClones[pPool[pi].gIdx].atoms.find((a) => a.id === pPool[pi].atomId);
      if (rAtom) rAtom.atom_map_num = mapNum;
      if (pAtom) pAtom.atom_map_num = mapNum;
      mapNum++;
    }
  }

  // 第二轮：同元素反应中心原子回退匹配
  for (let ri = 0; ri < rPool.length; ri++) {
    if (usedR.has(ri)) continue;
    const r = rPool[ri];
    const pi = pPool.findIndex((p, idx) => !usedP.has(idx) && p.z === r.z);
    if (pi >= 0) {
      usedR.add(ri);
      usedP.add(pi);
      const rAtom = rClones[r.gIdx].atoms.find((a) => a.id === r.atomId);
      const pAtom = pClones[pPool[pi].gIdx].atoms.find((a) => a.id === pPool[pi].atomId);
      if (rAtom) rAtom.atom_map_num = mapNum;
      if (pAtom) pAtom.atom_map_num = mapNum;
      mapNum++;
    }
  }

  return {
    mappedCount: mapNum - 1,
    unmappedReactantAtoms: rPool.length - usedR.size,
    unmappedProductAtoms: pPool.length - usedP.size,
    reactantGraphs: rClones,
    productGraphs: pClones,
  };
}

/**
 * 为手性中心分配增强立体化学基团标注（MDL V3000 / IUPAC 标准：ABS / OR1 / AND1）
 */
export function assignEnhancedStereoGroup(
  draft: ChemGraph,
  atomId: number,
  kind: EnhancedStereoKind | null,
  groupId = 1
): boolean {
  const atom = draft.atoms.find((a) => a.id === atomId);
  if (!atom) return false;
  if (!kind) {
    atom.enhanced_stereo = undefined;
  } else {
    atom.enhanced_stereo = { kind, group_id: Math.max(1, Math.round(groupId)) };
  }
  draft.revision += 1;
  return true;
}

/**
 * 为选定原子子集添加聚合物重复单元 S-Group ([...]n)
 */
export function addPolymerSGroup(
  draft: ChemGraph,
  atomIds: number[],
  label = 'n',
  kind: PolymerSGroup['kind'] = 'SRU'
): PolymerSGroup | null {
  const validIds = Array.from(new Set(atomIds)).filter((id) => draft.atoms.some((a) => a.id === id));
  if (validIds.length === 0) return null;
  const sgroup: PolymerSGroup = {
    id: `sg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    kind,
    label: label.trim() || 'n',
    atom_ids: validIds,
    repeat_pattern: kind === 'SRU' ? 'HEAD-TO-TAIL' : undefined,
  };
  draft.sgroups = [...(draft.sgroups ?? []), sgroup];
  draft.revision += 1;
  return sgroup;
}

/**
 * 为指定原子设置马库什 R-group 标签（如 R1, R2）
 */
export function setAtomRGroupLabel(draft: ChemGraph, atomId: number, rLabel: string | null): boolean {
  const atom = draft.atoms.find((a) => a.id === atomId);
  if (!atom) return false;
  if (!rLabel || !rLabel.trim()) {
    atom.r_group_label = undefined;
  } else {
    atom.r_group_label = rLabel.trim().toUpperCase();
    atom.superatom_label = undefined;
  }
  draft.revision += 1;
  return true;
}
