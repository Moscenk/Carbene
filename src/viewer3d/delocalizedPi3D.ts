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
const VDW_RADIUS_3D: Record<number, number> = {
  1: 1.20, 5: 1.92, 6: 1.70, 7: 1.55, 8: 1.52, 9: 1.47,
  14: 2.10, 15: 1.80, 16: 1.80, 17: 1.75, 34: 1.90, 35: 1.85, 53: 1.98,
};

export function renderDelocalizedPi3DOverlay(
  viewer: $3Dmol.GLViewer,
  graph: ChemGraph | undefined | null,
  enabled: boolean,
  isDark = true,
  renderStyle: 'ball-stick' | 'stick' | 'sphere' = 'ball-stick'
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
    if (modelAtoms.length < graph.atoms.length) return;
    for (let i = 0; i < modelAtoms.length; i++) {
      const a = modelAtoms[i];
      const idx = typeof a.index === 'number' ? a.index : typeof a.serial === 'number' ? a.serial - 1 : i;
      if (idx >= 0 && idx < graph.atoms.length && typeof a.x === 'number' && typeof a.y === 'number' && typeof a.z === 'number') {
        posByAtomId.set(graph.atoms[idx].id, { x: a.x, y: a.y, z: a.z });
      }
    }
  } catch {
    return;
  }
  for (const a of graph.atoms) {
    if (!posByAtomId.has(a.id) && a.pos_3d) {
      posByAtomId.set(a.id, { x: a.pos_3d[0], y: a.pos_3d[1], z: a.pos_3d[2] });
    }
  }

  const piColor = isDark ? '#38bdf8' : '#0284c7';
  const radColor = isDark ? '#f87171' : '#dc2626';

  // 与 2D MoleculeSvg 完全统一的几何基准：
  // - 净空隙统一为 0.10 L̄（全分子 3D 平均键长的 10%）；
  // - 3D 圆柱中心距 = r_stick + r_pi + 0.10 L̄（扣除键棍半径与 π 虚线半径后，净间隙严格等于 0.10 L̄）。
  const rStick = renderStyle === 'stick' ? 0.18 : 0.14;
  const rPi = 0.052;
  const atomById = new Map(graph.atoms.map((a) => [a.id, a]));
  let bondLenSum = 0;
  let bondLenCnt = 0;
  for (const b of graph.bonds) {
    const p1 = posByAtomId.get(b.from);
    const p2 = posByAtomId.get(b.to);
    if (!p1 || !p2) continue;
    const l = vLen(vSub(p2, p1));
    if (l > 0.3 && l < 3.5) {
      bondLenSum += l;
      bondLenCnt++;
    }
  }
  const avgBondLen = bondLenCnt > 0 ? bondLenSum / bondLenCnt : 1.4;
  const unifiedInset3D = rStick + rPi + 0.10 * avgBondLen;
  const atomEndTrim3D = (aid: number): number => {
    if (renderStyle === 'stick') return 0.10 * avgBondLen;
    const z = atomById.get(aid)?.atomic_num ?? 6;
    const vdw = VDW_RADIUS_3D[z] ?? 1.7;
    return 0.28 * vdw + rPi + 0.04;
  };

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
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      const e = vSub(p2, p1);
      const eLen = vLen(e) || 1;
      const d = vLen(vCross(vSub(center, p1), e)) / eLen;
      if (d < minApothem) minApothem = d;
    }
    const radius = Math.max(0.24, (Number.isFinite(minApothem) ? minApothem : 1.0) - unifiedInset3D);
    return { center, radius, uAxis, vAxis };
  };

  // 1. 芳香环 / Clar 六隅体 3D 内切圆环（非凸并环外周如薁 10π 自动按内部稠合键拆分为 360°×k/N 3D 圆弧 + 端点直线衔接）
  const bondPairSet3D = new Set<string>();
  for (const b of graph.bonds) {
    bondPairSet3D.add(b.from < b.to ? `${b.from}:${b.to}` : `${b.to}:${b.from}`);
  }
  const wrapPi3D = (a: number) => {
    let x = a;
    while (x > Math.PI) x -= 2 * Math.PI;
    while (x < -Math.PI) x += 2 * Math.PI;
    return x;
  };
  for (const ring of deloc.aromaticRings) {
    // 检测外周环内部是否存在稠合弦（如薁的 5-7 共享键），若是则拆为两个子环绘制精确 360°×k/N 圆弧并用直线段衔接端点
    const nR = ring.atomIds.length;
    let chordPair: [number, number] | null = null;
    if (nR >= 8) {
      outer: for (let i = 0; i < nR; i++) {
        for (let j = i + 2; j < nR; j++) {
          if (i === 0 && j === nR - 1) continue;
          const a = ring.atomIds[i];
          const b = ring.atomIds[j];
          const pk = a < b ? `${a}:${b}` : `${b}:${a}`;
          if (bondPairSet3D.has(pk)) {
            chordPair = [i, j];
            break outer;
          }
        }
      }
    }
    if (chordPair) {
      const [i0, i1] = chordPair;
      const lobe1Ids: number[] = [];
      for (let idx = i0; idx <= i1; idx++) lobe1Ids.push(ring.atomIds[idx]);
      const lobe2Ids: number[] = [];
      for (let idx = i1; idx < nR; idx++) lobe2Ids.push(ring.atomIds[idx]);
      for (let idx = 0; idx <= i0; idx++) lobe2Ids.push(ring.atomIds[idx]);

      const lobeEndpoints: Array<{ start: Vec3; end: Vec3 }> = [];
      for (const lIds of [lobe1Ids, lobe2Ids]) {
        const g3 = computeRing3D(lIds);
        if (!g3 || lIds.length < 3) continue;
        const kBonds = lIds.length - 1;
        const angles = lIds.map((aid) => {
          const p = posByAtomId.get(aid);
          if (!p) return 0;
          const rel = vSub(p, g3.center);
          return Math.atan2(vDot(rel, g3.vAxis), vDot(rel, g3.uAxis));
        });
        let totalSweep = 0;
        for (let j = 0; j < angles.length - 1; j++) totalSweep += wrapPi3D(angles[j + 1] - angles[j]);
        const dir = totalSweep >= 0 ? 1 : -1;
        const exactSpan = (2 * Math.PI * kBonds) / lIds.length;
        const midAngle = angles[0] + totalSweep * 0.5;
        const effSweep = dir * exactSpan;
        const aStart = midAngle - effSweep * 0.5;
        const aEnd = midAngle + effSweep * 0.5;
        const ptAt = (ang: number) =>
          vAdd(g3.center, vAdd(vScale(g3.uAxis, g3.radius * Math.cos(ang)), vScale(g3.vAxis, g3.radius * Math.sin(ang))));
        const segs = 20;
        for (let s = 0; s < segs; s++) {
          const t0 = aStart + (effSweep * s) / segs;
          const t1 = aStart + (effSweep * (s + 1)) / segs;
          viewer.addCylinder({
            start: ptAt(t0),
            end: ptAt(t1),
            radius: rPi,
            fromCap: 1,
            toCap: 1,
            color: piColor,
            opacity: 0.92,
          });
        }
        lobeEndpoints.push({ start: ptAt(aStart), end: ptAt(aEnd) });
      }
      if (lobeEndpoints.length === 2) {
        const [e0, e1] = lobeEndpoints;
        const dCross = vLen(vSub(e0.end, e1.start)) + vLen(vSub(e0.start, e1.end));
        const dSame = vLen(vSub(e0.end, e1.end)) + vLen(vSub(e0.start, e1.start));
        const pairs: Array<[Vec3, Vec3]> =
          dCross <= dSame
            ? [[e0.end, e1.start], [e1.end, e0.start]]
            : [[e0.end, e1.end], [e0.start, e1.start]];
        for (const [ps, pe] of pairs) {
          viewer.addCylinder({
            start: ps,
            end: pe,
            radius: rPi,
            fromCap: 1,
            toCap: 1,
            color: piColor,
            opacity: 0.92,
          });
        }
        continue;
      }
    }

    const geom = computeRing3D(ring.atomIds);
    if (!geom) continue;
    const { center, radius, uAxis, vAxis } = geom;
    const normal = vNorm(vCross(uAxis, vAxis));

    if (nR >= 12) {
      // 大环芳香体系（如 [18] 轮烯 / 卟啉 / 酞菁）：沿局部环平面内法向缩进 0.38 Å 并用二次中点 Bézier 平滑闭合
      const ringPts = ring.atomIds
        .map((id) => posByAtomId.get(id))
        .filter((p): p is Vec3 => Boolean(p));
      if (ringPts.length >= 12) {
        const insetPts: Vec3[] = [];
        for (let i = 0; i < ringPts.length; i++) {
          const pPrev = ringPts[(i - 1 + ringPts.length) % ringPts.length];
          const pCur = ringPts[i];
          const pNext = ringPts[(i + 1) % ringPts.length];
          const e1 = vNorm(vSub(pCur, pPrev));
          const e2 = vNorm(vSub(pNext, pCur));
          const n1 = vCross(normal, e1);
          const n2 = vCross(normal, e2);
          let inDir = vAdd(n1, n2);
          const toCenter = vSub(center, pCur);
          if (vLen(inDir) < 1e-3) inDir = toCenter;
          inDir = vNorm(inDir);
          if (vDot(inDir, toCenter) < 0) inDir = vScale(inDir, -1);
          // 保持在平均环平面附近，避免局部起伏折角过尖
          const cosHalf = Math.max(0.5, Math.abs(vDot(inDir, n1)) || 1);
          const off = Math.min(0.52, 0.38 / cosHalf);
          insetPts.push(vAdd(pCur, vScale(inDir, off)));
        }
        const smoothPts: Vec3[] = [];
        const samplesPerEdge = 3;
        for (let i = 0; i < insetPts.length; i++) {
          const v0 = insetPts[(i - 1 + insetPts.length) % insetPts.length];
          const v1 = insetPts[i];
          const v2 = insetPts[(i + 1) % insetPts.length];
          const m0 = vScale(vAdd(v0, v1), 0.5);
          const m1 = vScale(vAdd(v1, v2), 0.5);
          for (let s = 0; s < samplesPerEdge; s++) {
            const t = s / samplesPerEdge;
            const u = 1 - t;
            smoothPts.push({
              x: u * u * m0.x + 2 * u * t * v1.x + t * t * m1.x,
              y: u * u * m0.y + 2 * u * t * v1.y + t * t * m1.y,
              z: u * u * m0.z + 2 * u * t * v1.z + t * t * m1.z,
            });
          }
        }
        for (let s = 0; s < smoothPts.length; s++) {
          viewer.addCylinder({
            start: smoothPts[s],
            end: smoothPts[(s + 1) % smoothPts.length],
            radius: rPi,
            fromCap: 1,
            toCap: 1,
            color: piColor,
            opacity: 0.92,
          });
        }
        continue;
      }
    }

    const segs = 24;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2;
      const a1 = ((s + 1) / segs) * Math.PI * 2;
      const p0 = vAdd(center, vAdd(vScale(uAxis, radius * Math.cos(a0)), vScale(vAxis, radius * Math.sin(a0))));
      const p1 = vAdd(center, vAdd(vScale(uAxis, radius * Math.cos(a1)), vScale(vAxis, radius * Math.sin(a1))));
      viewer.addCylinder({
        start: p0,
        end: p1,
        radius: rPi,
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
        // 与 2D MoleculeSvg 完全同口径：每个拐点按等边多边形内切圆弧 r = a - d3d 生成光滑 3D 圆弧
        const sampleCornerArc = (
          pPrev: Vec3,
          pVert: Vec3,
          pNext: Vec3,
          trimStart: number,
          trimEnd: number
        ): Vec3[] => {
          const e1Vec = vSub(pPrev, pVert);
          const e2Vec = vSub(pNext, pVert);
          const l1 = vLen(e1Vec) || 1;
          const l2 = vLen(e2Vec) || 1;
          const e1 = vScale(e1Vec, 1 / l1);
          const e2 = vScale(e2Vec, 1 / l2);
          const dot = Math.max(-1, Math.min(1, vDot(e1, e2)));
          const alpha = Math.acos(dot);
          const bisRaw = vAdd(e1, e2);
          const bisLen = vLen(bisRaw);
          if (bisLen < 1e-3 || alpha > (172 * Math.PI) / 180) {
            // 近 180° 退化为单侧平行偏移
            const d = vNorm(vSub(pNext, pPrev));
            const perp = vNorm(vCross(d, { x: 0, y: 0, z: 1 }));
            const off = vScale(perp, unifiedInset3D);
            return [
              vAdd(vAdd(pPrev, vScale(d, trimStart)), off),
              vAdd(vSub(pNext, vScale(d, trimEnd)), off),
            ];
          }
          const halfA = Math.min(Math.max(alpha * 0.5, (30 * Math.PI) / 180), (84 * Math.PI) / 180);
          const bis = vScale(bisRaw, 1 / bisLen);
          const localL = (l1 + l2) * 0.5;
          const circumR = localL / Math.max(0.18, 2 * Math.cos(halfA));
          const apothem = circumR * Math.sin(halfA);
          const rArc = Math.max(0.24, apothem - unifiedInset3D);
          const oCenter = vAdd(pVert, vScale(bis, circumR));

          const uVec = vSub(pPrev, oCenter);
          const wVec = vSub(pNext, oCenter);
          const planeN = vCross(uVec, wVec);
          if (vLen(planeN) < 1e-5) return [];
          const nHat = vNorm(planeN);
          const uHat = vNorm(uVec);
          const vHat = vNorm(vCross(nHat, uHat));

          const a0 = 0;
          let a1 = Math.atan2(vDot(wVec, vHat), vDot(wVec, uHat));
          if (a1 < 0) a1 += Math.PI * 2;
          const totalSpan = a1 - a0;
          const dStart = Math.min(totalSpan * 0.38, trimStart / Math.max(0.35, rArc));
          const dEnd = Math.min(totalSpan * 0.38, trimEnd / Math.max(0.35, rArc));
          const startAng = a0 + dStart;
          const endAng = a1 - dEnd;
          if (endAng <= startAng + 0.04) return [];

          const segs = 16;
          const out: Vec3[] = [];
          for (let k = 0; k <= segs; k++) {
            const ang = startAng + ((endAng - startAng) * k) / segs;
            out.push(
              vAdd(
                oCenter,
                vAdd(vScale(uHat, rArc * Math.cos(ang)), vScale(vHat, rArc * Math.sin(ang)))
              )
            );
          }
          return out;
        };

        if (chainPts.length === 3) {
          const arcPoly = sampleCornerArc(
            chainPts[0],
            chainPts[1],
            chainPts[2],
            atomEndTrim3D(chainIds[0]),
            atomEndTrim3D(chainIds[2])
          );
          drawDashedPolyline3D(arcPoly, 0.14, 0.14);
        } else {
          // 多折开放链：逐拐点生成内切圆弧，相邻段首尾自然衔接
          const combined: Vec3[] = [];
          for (let i = 1; i < chainPts.length - 1; i++) {
            const segPoly = sampleCornerArc(
              chainPts[i - 1],
              chainPts[i],
              chainPts[i + 1],
              i === 1 ? atomEndTrim3D(chainIds[0]) : 0.05,
              i === chainPts.length - 2 ? atomEndTrim3D(chainIds[chainIds.length - 1]) : 0.05
            );
            for (const pt of segPoly) combined.push(pt);
          }
          drawDashedPolyline3D(combined, 0.14, 0.14);
        }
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
      const off = vScale(offDir, unifiedInset3D);
      const trim1 = vScale(dir, atomEndTrim3D(b.from) * 0.75);
      const trim2 = vScale(dir, atomEndTrim3D(b.to) * 0.75);
      viewer.addCylinder({
        start: vAdd(vAdd(p1, trim1), off),
        end: vAdd(vSub(p2, trim2), off),
        radius: rPi,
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

/**
 * 严格保手性 3D→2D 初始视角对齐（Horn 1987 四元数闭式最优旋转，det(R) = +1）：
 * 将 3Dmol 模型中各重原子坐标通过纯相机旋转四元数投影对齐至 2D 卡片上的 (x, -y, 0) 平面朝向，
 * 让 3D 视图打开时默认与 2D 分子卡片角度一一对应（不修改任何原子 3D 坐标，严格保持 R/S 与螺旋手性）。
 */
export function align3DViewTo2D(
  viewer: $3Dmol.GLViewer,
  graph: ChemGraph | undefined | null
): boolean {
  if (!graph || graph.atoms.length < 2) return false;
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
      const idx =
        typeof a.index === 'number'
          ? a.index
          : typeof a.serial === 'number'
            ? a.serial - 1
            : i;
      if (
        idx >= 0 &&
        idx < graph.atoms.length &&
        typeof a.x === 'number' &&
        typeof a.y === 'number' &&
        typeof a.z === 'number'
      ) {
        posByAtomId.set(graph.atoms[idx].id, { x: a.x, y: a.y, z: a.z });
      }
    }
  } catch {
    return false;
  }

  const pairs: Array<{ p3: Vec3; p2: Vec3 }> = [];
  const collect = (includeH: boolean) => {
    pairs.length = 0;
    for (const a of graph.atoms) {
      if (!includeH && a.atomic_num <= 1) continue;
      const p3 = posByAtomId.get(a.id);
      if (!p3) continue;
      // 2D SVG Y 轴向下，取反为与 3Dmol 一致的 +Y 向上坐标系
      pairs.push({ p3, p2: { x: a.pos_2d[0], y: -a.pos_2d[1], z: 0 } });
    }
  };
  collect(false);
  if (pairs.length < 2) collect(true);
  if (pairs.length < 2) return false;

  // 质心居中与无量纲尺度归一化
  let m3x = 0, m3y = 0, m3z = 0;
  let m2x = 0, m2y = 0;
  for (const { p3, p2 } of pairs) {
    m3x += p3.x; m3y += p3.y; m3z += p3.z;
    m2x += p2.x; m2y += p2.y;
  }
  const invN = 1 / pairs.length;
  m3x *= invN; m3y *= invN; m3z *= invN;
  m2x *= invN; m2y *= invN;

  let norm3 = 0;
  let norm2 = 0;
  const aPts: Vec3[] = [];
  const bPts: Vec3[] = [];
  for (const { p3, p2 } of pairs) {
    const a = { x: p3.x - m3x, y: p3.y - m3y, z: p3.z - m3z };
    const b = { x: p2.x - m2x, y: p2.y - m2y, z: 0 };
    norm3 += a.x * a.x + a.y * a.y + a.z * a.z;
    norm2 += b.x * b.x + b.y * b.y;
    aPts.push(a);
    bPts.push(b);
  }
  const s3 = Math.sqrt(norm3);
  const s2 = Math.sqrt(norm2);
  if (s3 < 1e-4 || s2 < 1e-4) return false;

  // 交叉协方差矩阵 M = Σ a_i b_i^T（b_z = 0 故 Sxz = Syz = Szz = 0）
  let sxx = 0, sxy = 0;
  let syx = 0, syy = 0;
  let szx = 0, szy = 0;
  for (let i = 0; i < aPts.length; i++) {
    const ax = aPts[i].x / s3;
    const ay = aPts[i].y / s3;
    const az = aPts[i].z / s3;
    const bx = bPts[i].x / s2;
    const by = bPts[i].y / s2;
    sxx += ax * bx; sxy += ax * by;
    syx += ay * bx; syy += ay * by;
    szx += az * bx; szy += az * by;
  }

  // Horn 4×4 对称矩阵 N（四元数序 [w, x, y, z]），最大特征值对应的单位特征向量即为最优旋转 q
  const N: number[][] = [
    [sxx + syy, -szy, szx, sxy - syx],
    [-szy, sxx - syy, sxy + syx, szx],
    [szx, sxy + syx, -sxx + syy, szy],
    [sxy - syx, szx, szy, -sxx - syy],
  ];
  const V: number[][] = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];

  // 4×4 对称矩阵 Jacobi 特征值分解（25 轮精确收敛）
  for (let sweep = 0; sweep < 25; sweep++) {
    let maxOff = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const v = Math.abs(N[i][j]);
        if (v > maxOff) {
          maxOff = v;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-12) break;
    const app = N[p][p];
    const aqq = N[q][q];
    const apq = N[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;
    N[p][p] = app - t * apq;
    N[q][q] = aqq + t * apq;
    N[p][q] = 0;
    N[q][p] = 0;
    for (let r = 0; r < 4; r++) {
      if (r !== p && r !== q) {
        const nrp = N[r][p];
        const nrq = N[r][q];
        N[r][p] = c * nrp - s * nrq;
        N[p][r] = N[r][p];
        N[r][q] = s * nrp + c * nrq;
        N[q][r] = N[r][q];
      }
      const vrp = V[r][p];
      const vrq = V[r][q];
      V[r][p] = c * vrp - s * vrq;
      V[r][q] = s * vrp + c * vrq;
    }
  }

  let bestCol = 0;
  for (let i = 1; i < 4; i++) {
    if (N[i][i] > N[bestCol][bestCol]) bestCol = i;
  }
  let qw = V[0][bestCol];
  let qx = V[1][bestCol];
  let qy = V[2][bestCol];
  let qz = V[3][bestCol];
  const qLen = Math.hypot(qw, qx, qy, qz);
  if (qLen < 1e-6) return false;
  qw /= qLen; qx /= qLen; qy /= qLen; qz /= qLen;

  try {
    const view = (viewer as unknown as {
      getView?: () => number[];
      setView?: (v: number[]) => void;
    }).getView?.();
    const setView = (viewer as unknown as { setView?: (v: number[]) => void }).setView;
    if (Array.isArray(view) && view.length === 8 && typeof setView === 'function') {
      setView.call(viewer, [view[0], view[1], view[2], view[3], qx, qy, qz, qw]);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
