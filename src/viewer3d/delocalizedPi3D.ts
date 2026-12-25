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

  const computeRing3D = (atomIds: number[]): { center: Vec3; radius: number; uAxis: Vec3; vAxis: Vec3 } | null => {
    const pts: Vec3[] = [];
    for (const aid of atomIds) {
      const p = posByAtomId.get(aid);
      if (p) pts.push(p);
    }
    if (pts.length < 3) return null;
    let cx = 0, cy = 0, cz = 0;
    for (const p of pts) {
      cx += p.x; cy += p.y; cz += p.z;
    }
    const center: Vec3 = { x: cx / pts.length, y: cy / pts.length, z: cz / pts.length };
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
    return { center, radius, uAxis, vAxis };
  };

  // 1. 芳香环 / Clar 六隅体 3D 内切圆环
  for (const ring of deloc.aromaticRings) {
    const geom = computeRing3D(ring.atomIds);
    if (!geom) continue;
    const { center, radius, uAxis, vAxis } = geom;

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

  // 1b. Clar 迁移虚线箭头（与 2D 严格同步，解决 3D 仅见单环圆圈而缺迁移指向的问题）
  for (const mig of deloc.clarMigrationArrows) {
    const ringGeoms = mig.ringAtomSeq
      .map((ids) => computeRing3D(ids))
      .filter((g): g is NonNullable<typeof g> => Boolean(g));
    if (ringGeoms.length < 2) continue;
    const first = ringGeoms[0];
    const second = ringGeoms[1];
    const last = ringGeoms[ringGeoms.length - 1];
    const prevLast = ringGeoms[ringGeoms.length - 2];

    const fVec = vSub(second.center, first.center);
    const fLen = vLen(fVec) || 1;
    const fDir = vScale(fVec, 1 / fLen);
    const startOff = Math.min(fLen * 0.45, first.radius + 0.14);
    const startPt = vAdd(first.center, vScale(fDir, startOff));

    const lVec = vSub(last.center, prevLast.center);
    const lLen = vLen(lVec) || 1;
    const lDir = vScale(lVec, 1 / lLen);
    const headLen = Math.min(0.42, lLen * 0.24);
    const basePt = vSub(last.center, vScale(lDir, headLen));

    const pts: Vec3[] = [startPt];
    for (let k = 1; k < ringGeoms.length - 1; k++) {
      pts.push(ringGeoms[k].center);
    }
    pts.push(basePt);

    for (let k = 0; k < pts.length - 1; k++) {
      viewer.addCylinder({
        start: pts[k],
        end: pts[k + 1],
        radius: 0.045,
        dashed: true,
        dashLength: 0.16,
        gapLength: 0.16,
        color: piColor,
        opacity: 0.9,
      });
    }
    viewer.addArrow({
      start: basePt,
      end: last.center,
      radius: 0.048,
      radiusRatio: 2.5,
      mid: 0.02,
      color: piColor,
      opacity: 0.94,
    });
  }

  // 2. 非环 / 部分离域大 π 键：
  //    - 开放共轭链（如 NO₂ / O₃ / NO₂⁻ / RCOO⁻ / 烯丙基 / 锯齿离域链）：沿内侧拐点绘制平滑 3D 虚线弧；
  //    - 星型/分叉体系（如 CO₃²⁻ / NO₃⁻ / SO₄²⁻）：沿各键内侧偏移 0.17 Å 绘制 1:1 虚线圆柱。
  const bondById = new Map(graph.bonds.map((b) => [b.id, b]));
  const drawDashedPolyline3D = (poly: Vec3[], dashLen = 0.14, gapLen = 0.14) => {
    if (poly.length < 2) return;
    // 按弧长均匀步进采样 1:1 虚线圆柱
    const cumLen: number[] = [0];
    for (let i = 1; i < poly.length; i++) {
      cumLen.push(cumLen[i - 1] + vLen(vSub(poly[i], poly[i - 1])));
    }
    const totalLen = cumLen[cumLen.length - 1];
    if (totalLen < 0.08) return;
    const sampleAt = (s: number): Vec3 => {
      const clamped = Math.max(0, Math.min(totalLen, s));
      let lo = 0;
      let hi = cumLen.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (cumLen[mid] <= clamped) lo = mid;
        else hi = mid;
      }
      const segLen = cumLen[hi] - cumLen[lo];
      const t = segLen > 1e-6 ? (clamped - cumLen[lo]) / segLen : 0;
      return vAdd(vScale(poly[lo], 1 - t), vScale(poly[hi], t));
    };
    const period = dashLen + gapLen;
    for (let s = 0; s < totalLen; s += period) {
      const sEnd = Math.min(totalLen, s + dashLen);
      if (sEnd - s < 0.04) break;
      viewer.addCylinder({
        start: sampleAt(s),
        end: sampleAt(sEnd),
        radius: 0.052,
        fromCap: 1,
        toCap: 1,
        color: piColor,
        opacity: 0.9,
      });
    }
  };

  for (const grp of deloc.acyclicGroups) {
    const grpPts: Vec3[] = [];
    for (const aid of grp.atomIds) {
      const p = posByAtomId.get(aid);
      if (p) grpPts.push(p);
    }
    if (grpPts.length < 2) continue;

    // 判断是否为无分叉开放链（所有节点在 grp 内度数 ≤ 2），尝试提取有序原子链
    let chainIds: number[] | null = null;
    if (grp.orderedAtomIds && grp.orderedAtomIds.length >= 3) {
      chainIds = grp.orderedAtomIds;
    } else if (grp.atomIds.length >= 3) {
      const gAdj = new Map<number, number[]>();
      for (const aid of grp.atomIds) gAdj.set(aid, []);
      for (const bid of grp.bondIds) {
        const b = bondById.get(bid);
        if (!b) continue;
        gAdj.get(b.from)?.push(b.to);
        gAdj.get(b.to)?.push(b.from);
      }
      const maxDeg = Math.max(...Array.from(gAdj.values()).map((a) => a.length));
      const ends = Array.from(gAdj.entries()).filter(([, a]) => a.length === 1).map(([id]) => id);
      if (maxDeg <= 2 && ends.length === 2) {
        const seq: number[] = [ends[0]];
        let prev = -1;
        let cur = ends[0];
        while (seq.length < grp.atomIds.length) {
          const nxt = (gAdj.get(cur) ?? []).find((x) => x !== prev);
          if (nxt === undefined) break;
          seq.push(nxt);
          prev = cur;
          cur = nxt;
        }
        if (seq.length >= 3) chainIds = seq;
      }
    }

    if (chainIds) {
      const chainPts = chainIds
        .map((id) => posByAtomId.get(id))
        .filter((p): p is Vec3 => Boolean(p));
      if (chainPts.length >= 3) {
        const offDist = 0.17;
        const trimDist = 0.16;
        // 为每个顶点求内侧偏移点：拐角取内角平分线，端点沿相邻键垂线向同一内侧偏移
        const offsetPts: Vec3[] = [];
        for (let i = 0; i < chainPts.length; i++) {
          const p = chainPts[i];
          if (i === 0) {
            const pNext = chainPts[1];
            const pNext2 = chainPts[2];
            const d1 = vNorm(vSub(pNext, p));
            const d2 = vNorm(vSub(pNext2, pNext));
            const bend = vSub(d2, vScale(d1, vDot(d2, d1)));
            const perp = vLen(bend) > 1e-3 ? vNorm(bend) : vNorm(vCross(d1, { x: 0, y: 0, z: 1 }));
            offsetPts.push(vAdd(vAdd(p, vScale(d1, trimDist)), vScale(perp, offDist)));
          } else if (i === chainPts.length - 1) {
            const pPrev = chainPts[i - 1];
            const pPrev2 = chainPts[i - 2];
            const d1 = vNorm(vSub(p, pPrev));
            const d0 = vNorm(vSub(pPrev2, pPrev));
            const bend = vSub(d0, vScale(d1, vDot(d0, d1)));
            const perp = vLen(bend) > 1e-3 ? vNorm(bend) : vNorm(vCross(d1, { x: 0, y: 0, z: 1 }));
            offsetPts.push(vAdd(vSub(p, vScale(d1, trimDist)), vScale(perp, offDist)));
          } else {
            const u = vNorm(vSub(chainPts[i - 1], p));
            const v = vNorm(vSub(chainPts[i + 1], p));
            const bis = vAdd(u, v);
            const bisLen = vLen(bis);
            const halfSin = Math.max(0.45, Math.sqrt(Math.max(0.1, (1 - vDot(u, v)) * 0.5)));
            const inDir =
              bisLen > 1e-2 ? vScale(bis, 1 / bisLen) : vNorm(vCross(v, { x: 0, y: 0, z: 1 }));
            offsetPts.push(vAdd(p, vScale(inDir, Math.min(offDist * 1.45, offDist / halfSin))));
          }
        }
        // 在内侧偏移点之间做二次 Bézier 圆角采样，生成连续光滑 3D 弧线
        const smoothPoly: Vec3[] = [offsetPts[0]];
        for (let i = 1; i < offsetPts.length - 1; i++) {
          const p0 = i === 1 ? offsetPts[0] : vScale(vAdd(offsetPts[i - 1], offsetPts[i]), 0.5);
          const p1 = offsetPts[i];
          const p2 =
            i === offsetPts.length - 2
              ? offsetPts[offsetPts.length - 1]
              : vScale(vAdd(offsetPts[i], offsetPts[i + 1]), 0.5);
          const steps = 10;
          for (let k = 1; k <= steps; k++) {
            const t = k / steps;
            const omt = 1 - t;
            const pt = vAdd(
              vAdd(vScale(p0, omt * omt), vScale(p1, 2 * omt * t)),
              vScale(p2, t * t)
            );
            smoothPoly.push(pt);
          }
        }
        drawDashedPolyline3D(smoothPoly, 0.14, 0.14);
        continue;
      }
    }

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

/**
 * 检验 3D 模型当前初始朝向是否与 2D 卡片上的芳香/Clar 环上下左右颠倒；
 * 若 2D→3D 主方向点积为负，调用方可执行严格保手性的绕 Z 轴 180° 相机旋转（det = +1，不修改任何原子坐标）。
 */
export function shouldFlip3DToMatch2DClar(
  viewer: $3Dmol.GLViewer,
  graph: ChemGraph | undefined | null
): boolean {
  if (!graph || graph.atoms.length < 6) return false;
  const deloc = analyzeDelocalizedPiSystems(graph);
  if (deloc.aromaticRings.length === 0) return false;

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
    return false;
  }

  let m2x = 0, m2y = 0, m2c = 0;
  let m3x = 0, m3y = 0, m3c = 0;
  for (const a of graph.atoms) {
    if (a.atomic_num <= 1) continue;
    m2x += a.pos_2d[0];
    m2y += a.pos_2d[1];
    m2c += 1;
    const p3 = posByAtomId.get(a.id);
    if (p3) {
      m3x += p3.x;
      m3y += p3.y;
      m3c += 1;
    }
  }
  if (m2c === 0 || m3c === 0) return false;
  m2x /= m2c; m2y /= m2c;
  m3x /= m3c; m3y /= m3c;

  const ring = deloc.aromaticRings[0];
  let r2x = 0, r2y = 0, r2c = 0;
  let r3x = 0, r3y = 0, r3c = 0;
  for (const aid of ring.atomIds) {
    const a = graph.atoms.find((x) => x.id === aid);
    if (a) {
      r2x += a.pos_2d[0];
      r2y += a.pos_2d[1];
      r2c += 1;
    }
    const p3 = posByAtomId.get(aid);
    if (p3) {
      r3x += p3.x;
      r3y += p3.y;
      r3c += 1;
    }
  }
  if (r2c === 0 || r3c === 0) return false;
  // 2D SVG Y 轴向下，转为与 3D 一致的 Y 轴向上屏幕向量
  const v2x = r2x / r2c - m2x;
  const v2y = -(r2y / r2c - m2y);
  const v3x = r3x / r3c - m3x;
  const v3y = r3y / r3c - m3y;
  const l2 = Math.hypot(v2x, v2y);
  const l3 = Math.hypot(v3x, v3y);
  if (l2 < 1e-2 || l3 < 1e-2) return false;
  const cosAngle = (v2x * v3x + v2y * v3y) / (l2 * l3);
  return cosAngle < -0.15;
}
