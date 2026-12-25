import type * as $3Dmol from '3dmol';
import { analyzeDelocalizedPiSystems } from '../kernel/delocalizedPi';
import type { ChemGraph } from '../kernel/types';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function vSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function vAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
function vScale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
function vDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function vCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
function vLen(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}
function vNorm(a: Vec3): Vec3 {
  const l = vLen(a);
  return l > 1e-6 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 1 };
}

/**
 * 在开启大 π 键显示（showDelocalizedPi）时，将 V2000 SDF 键表中的芳香/离域共轭键规范化为单键（取消单双键交替显示），
 * 以便 3Dmol.js 叠加清晰的 3D 芳香圆环 / 离域虚线 π 键。
 */
export function applyDelocalizedPiToSdf(
  sdf: string,
  graph: ChemGraph | undefined | null,
  enabled: boolean
): string {
  if (!enabled || !graph || !sdf) return sdf;
  const deloc = analyzeDelocalizedPiSystems(graph);
  if (
    deloc.aromaticBondIds.size === 0 &&
    deloc.acyclicBondMap.size === 0 &&
    deloc.clarBondOrderOverrides.size === 0
  ) {
    return sdf;
  }

  const atomIdxToId = new Map<number, number>();
  graph.atoms.forEach((a, idx) => atomIdxToId.set(idx + 1, a.id));
  const bondOrderByPair = new Map<string, number>();
  for (const b of graph.bonds) {
    const key = b.from < b.to ? `${b.from}:${b.to}` : `${b.to}:${b.from}`;
    if (deloc.aromaticBondIds.has(b.id) || deloc.acyclicBondMap.has(b.id)) {
      bondOrderByPair.set(key, 1);
    } else if (deloc.clarBondOrderOverrides.has(b.id)) {
      bondOrderByPair.set(key, deloc.clarBondOrderOverrides.get(b.id)!);
    }
  }
  if (bondOrderByPair.size === 0) return sdf;

  const lines = sdf.split(/\r?\n/);
  if (lines.length < 5) return sdf;
  const nAtoms = parseInt(lines[3].slice(0, 3).trim(), 10);
  const nBonds = parseInt(lines[3].slice(3, 6).trim(), 10);
  if (!Number.isFinite(nAtoms) || !Number.isFinite(nBonds) || nAtoms <= 0 || nBonds <= 0) {
    return sdf;
  }
  const bondStart = 4 + nAtoms;
  if (bondStart + nBonds > lines.length) return sdf;

  for (let i = 0; i < nBonds; i++) {
    const lineIdx = bondStart + i;
    const ln = lines[lineIdx];
    if (!ln || ln.length < 9) continue;
    const i1 = parseInt(ln.slice(0, 3).trim(), 10);
    const i2 = parseInt(ln.slice(3, 6).trim(), 10);
    const id1 = atomIdxToId.get(i1);
    const id2 = atomIdxToId.get(i2);
    if (id1 === undefined || id2 === undefined) continue;
    const key = id1 < id2 ? `${id1}:${id2}` : `${id2}:${id1}`;
    const overrideOrder = bondOrderByPair.get(key);
    if (overrideOrder !== undefined) {
      lines[lineIdx] = ln.slice(0, 6) + String(overrideOrder).padStart(3, ' ') + ln.slice(9);
    }
  }
  return lines.join('\n');
}

/**
 * 在 3Dmol.js 视口中绘制大 π 键 3D 几何覆盖层：
 * - 芳香环 / Clar 六隅体 / 用户自定义环状 π 体系：在环平面内绘制光滑闭合 3D 圆环；
 * - 开放链 / 部分离域大 π 键：沿键内侧偏移绘制 1:1 虚线圆柱；
 * - Clar 开壳双自由基 / 多自由基：在未配对电子位点绘制红色自旋点球。
 */
export function renderDelocalizedPi3DOverlay(
  viewer: $3Dmol.GLViewer,
  graph: ChemGraph | undefined | null,
  enabled: boolean,
  isDark = true
): void {
  if (!enabled || !graph || graph.atoms.length === 0) return;
  const deloc = analyzeDelocalizedPiSystems(graph);
  if (
    deloc.aromaticRings.length === 0 &&
    deloc.acyclicGroups.length === 0 &&
    !(deloc.openShellClar && deloc.openShellClar.radicalAtomIds.length > 0)
  ) {
    return;
  }

  // 从 3Dmol 模型读取精确 3D 坐标（保证与当前 SDF/构象完全重合）
  const posByAtomId = new Map<number, Vec3>();
  try {
    const modelAtoms = (viewer.selectedAtoms({}) as Array<{
      index?: number;
      serial?: number;
      x?: number;
      y?: number;
      z?: number;
    }>) ?? [];
    for (let i = 0; i < modelAtoms.length; i++) {
      const a = modelAtoms[i];
      const idx = typeof a.index === 'number' ? a.index : typeof a.serial === 'number' ? a.serial - 1 : i;
      if (idx >= 0 && idx < graph.atoms.length && typeof a.x === 'number' && typeof a.y === 'number' && typeof a.z === 'number') {
        posByAtomId.set(graph.atoms[idx].id, { x: a.x, y: a.y, z: a.z });
      }
    }
  } catch {
    // fallback below
  }
  for (const a of graph.atoms) {
    if (!posByAtomId.has(a.id) && a.pos_3d) {
      posByAtomId.set(a.id, { x: a.pos_3d[0], y: a.pos_3d[1], z: a.pos_3d[2] });
    }
  }

  const piColor = isDark ? '#38bdf8' : '#0284c7';
  const radColor = isDark ? '#f87171' : '#dc2626';

  // 1. 芳香环 / Clar 六隅体 3D 内切圆环
  for (const ring of deloc.aromaticRings) {
    const pts: Vec3[] = [];
    for (const aid of ring.atomIds) {
      const p = posByAtomId.get(aid);
      if (p) pts.push(p);
    }
    if (pts.length < 3) continue;
    let cx = 0, cy = 0, cz = 0;
    for (const p of pts) {
      cx += p.x; cy += p.y; cz += p.z;
    }
    const center: Vec3 = { x: cx / pts.length, y: cy / pts.length, z: cz / pts.length };

    // Newell 法向量求环最佳拟合平面
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      nx += (p1.y - p2.y) * (p1.z + p2.z);
      ny += (p1.z - p2.z) * (p1.x + p2.x);
      nz += (p1.x - p2.x) * (p1.y + p2.y);
    }
    const normal = vNorm({ x: nx, y: ny, z: nz });
    const refVec = vSub(pts[0], center);
    const uAxis = vNorm(vSub(refVec, vScale(normal, vDot(refVec, normal))));
    const vAxis = vNorm(vCross(normal, uAxis));

    // 求 3D 最小边心距（apothem）与平均键长，r = apothem - 0.2 * avgEdge
    let minApothem = Infinity;
    let edgeSum = 0;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      const e = vSub(p2, p1);
      const eLen = vLen(e) || 1;
      edgeSum += eLen;
      const d = vLen(vCross(vSub(center, p1), e)) / eLen;
      if (d < minApothem) minApothem = d;
    }
    const avgEdge = edgeSum / pts.length;
    const radius = Math.max(0.32, (Number.isFinite(minApothem) ? minApothem : 1.0) - 0.20 * avgEdge);

    const segs = 24;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2;
      const a1 = ((s + 1) / segs) * Math.PI * 2;
      const p0 = vAdd(center, vAdd(vScale(uAxis, radius * Math.cos(a0)), vScale(vAxis, radius * Math.sin(a0))));
      const p1 = vAdd(center, vAdd(vScale(uAxis, radius * Math.cos(a1)), vScale(vAxis, radius * Math.sin(a1))));
      viewer.addCylinder({
        start: p0,
        end: p1,
        radius: 0.055,
        fromCap: 1,
        toCap: 1,
        color: piColor,
        opacity: 0.92,
      });
    }
  }

  // 2. 非环 / 部分离域大 π 键：沿键内侧偏移 0.16 Å 绘制 1:1 虚线圆柱
  const bondById = new Map(graph.bonds.map((b) => [b.id, b]));
  for (const grp of deloc.acyclicGroups) {
    const grpPts: Vec3[] = [];
    for (const aid of grp.atomIds) {
      const p = posByAtomId.get(aid);
      if (p) grpPts.push(p);
    }
    if (grpPts.length < 2) continue;
    const gCenter: Vec3 = {
      x: grpPts.reduce((s, p) => s + p.x, 0) / grpPts.length,
      y: grpPts.reduce((s, p) => s + p.y, 0) / grpPts.length,
      z: grpPts.reduce((s, p) => s + p.z, 0) / grpPts.length,
    };
    for (const bid of grp.bondIds) {
      const b = bondById.get(bid);
      if (!b) continue;
      const p1 = posByAtomId.get(b.from);
      const p2 = posByAtomId.get(b.to);
      if (!p1 || !p2) continue;
      const dir = vNorm(vSub(p2, p1));
      const mid = vScale(vAdd(p1, p2), 0.5);
      const toCenter = vSub(gCenter, mid);
      const perp = vSub(toCenter, vScale(dir, vDot(toCenter, dir)));
      const offDir = vLen(perp) > 1e-3 ? vNorm(perp) : vNorm(vCross(dir, { x: 0, y: 0, z: 1 }));
      const off = vScale(offDir, 0.17);
      const trim = vScale(dir, 0.14);
      viewer.addCylinder({
        start: vAdd(vAdd(p1, trim), off),
        end: vAdd(vSub(p2, trim), off),
        radius: 0.052,
        dashed: true,
        dashLength: 0.14,
        gapLength: 0.14,
        color: piColor,
        opacity: 0.9,
      });
    }
  }

  // 3. Clar 开壳自由基位点红球
  if (deloc.openShellClar && deloc.openShellClar.radicalAtomIds.length > 0) {
    for (const radId of deloc.openShellClar.radicalAtomIds) {
      const rp = posByAtomId.get(radId);
      if (!rp) continue;
      let ox = 0, oy = 0, oz = 0;
      for (const b of graph.bonds) {
        const nbId = b.from === radId ? b.to : b.to === radId ? b.from : -1;
        if (nbId === -1) continue;
        const np = posByAtomId.get(nbId);
        if (!np) continue;
        const d = vNorm(vSub(rp, np));
        ox += d.x; oy += d.y; oz += d.z;
      }
      const outDir = vLen({ x: ox, y: oy, z: oz }) > 1e-3 ? vNorm({ x: ox, y: oy, z: oz }) : { x: 0, y: 1, z: 0 };
      const dotPos = vAdd(rp, vScale(outDir, 0.55));
      viewer.addSphere({
        center: dotPos,
        radius: 0.15,
        color: radColor,
        opacity: 0.9,
      });
    }
  }
}
