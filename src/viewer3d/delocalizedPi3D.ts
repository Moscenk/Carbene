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

    // 非凸芳香外周（如 [18] 轮烯 / 卟吩 / TAPP / 酞菁等）：严格遵循 2D/3D 同步规则「内切正圆弧 + 端点直线连接」
    const ringPts3D = ring.atomIds
      .map((id) => posByAtomId.get(id))
      .filter((p): p is Vec3 => Boolean(p));
    if (ringPts3D.length >= 6) {
      const pts2: Array<[number, number]> = ringPts3D.map((p) => {
        const rel = vSub(p, center);
        return [vDot(rel, uAxis), vDot(rel, vAxis)];
      });
      const n2 = pts2.length;
      let signedArea2 = 0;
      for (let i = 0; i < n2; i++) {
        const [x0, y0] = pts2[i];
        const [x1, y1] = pts2[(i + 1) % n2];
        signedArea2 += x0 * y1 - x1 * y0;
      }
      const inwardSign = signedArea2 >= 0 ? 1 : -1;
      const concaveIndices: number[] = [];
      for (let i = 0; i < n2; i++) {
        const pPrev = pts2[(i - 1 + n2) % n2];
        const pCur = pts2[i];
        const pNext = pts2[(i + 1) % n2];
        const cross =
          (pCur[0] - pPrev[0]) * (pNext[1] - pCur[1]) -
          (pCur[1] - pPrev[1]) * (pNext[0] - pCur[0]);
        if (cross * inwardSign < -1e-3) {
          concaveIndices.push(i);
        }
      }
      if (concaveIndices.length >= 2) {
        const toVec3 = (x: number, y: number): Vec3 =>
          vAdd(center, vAdd(vScale(uAxis, x), vScale(vAxis, y)));
        const computePoly2D = (poly: Array<[number, number]>) => {
          const pcx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
          const pcy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
          let minAp = Infinity;
          for (let i = 0; i < poly.length; i++) {
            const [x1, y1] = poly[i];
            const [x2, y2] = poly[(i + 1) % poly.length];
            const el = Math.hypot(x2 - x1, y2 - y1) || 1;
            const d = Math.abs((x2 - x1) * (y1 - pcy) - (x1 - pcx) * (y2 - y1)) / el;
            if (d < minAp) minAp = d;
          }
          return { cx: pcx, cy: pcy, apothem: Number.isFinite(minAp) ? minAp : 1.0 };
        };
        const completeChain2D = (chain: Array<[number, number]>) => {
          const k = chain.length - 1;
          if (k < 2) return null;
          let sumL = 0;
          for (let i = 0; i < k; i++) {
            sumL += Math.hypot(chain[i + 1][0] - chain[i][0], chain[i + 1][1] - chain[i][1]);
          }
          const L = sumL / k;
          if (L < 1e-3) return null;
          if (k === 2) {
            const [pA, pC, pB] = chain;
            const vAx = pA[0] - pC[0], vAy = pA[1] - pC[1];
            const vBx = pB[0] - pC[0], vBy = pB[1] - pC[1];
            const lA = Math.hypot(vAx, vAy) || 1, lB = Math.hypot(vBx, vBy) || 1;
            const uAx = vAx / lA, uAy = vAy / lA, uBx = vBx / lB, uBy = vBy / lB;
            const alpha = Math.acos(Math.max(-1, Math.min(1, uAx * uBx + uAy * uBy)));
            if (alpha < 0.35 || alpha > Math.PI - 0.12) return null;
            let bx = uAx + uBx, by = uAy + uBy;
            const bLen = Math.hypot(bx, by);
            if (bLen < 1e-3) return null;
            bx /= bLen; by /= bLen;
            const halfA = alpha * 0.5;
            return {
              cx: pC[0] + bx * ((L * 0.5) / Math.max(1e-4, Math.cos(halfA))),
              cy: pC[1] + by * ((L * 0.5) / Math.max(1e-4, Math.cos(halfA))),
              apothem: (L * 0.5) * Math.tan(halfA),
              totalEdges: Math.max(3, (2 * Math.PI) / Math.max(0.12, Math.PI - alpha)),
            };
          }
          const pS = chain[0], pE = chain[k];
          const D = Math.hypot(pE[0] - pS[0], pE[1] - pS[1]);
          const m = Math.max(1, Math.ceil(D / L + 0.05));
          const extra: Array<[number, number]> = [];
          if (m > 1 && D > 1e-3 && m * L > D + 1e-3) {
            const midX = chain.reduce((s, p) => s + p[0], 0) / chain.length;
            const midY = chain.reduce((s, p) => s + p[1], 0) / chain.length;
            const ex = pE[0] - pS[0], ey = pE[1] - pS[1];
            const cmx = (pS[0] + pE[0]) * 0.5, cmy = (pS[1] + pE[1]) * 0.5;
            const outSign = (midX - cmx) * (-ey) + (midY - cmy) * ex <= 0 ? -1 : 1;
            const dx = pS[0] - pE[0], dy = pS[1] - pE[1];
            const nx2 = (-dy / D) * outSign, ny2 = (dx / D) * outSign;
            const targetRatio = L / D;
            let lo = 0.02, hi = 2 * Math.PI - 0.08;
            const evalR = (phi: number) => Math.sin(phi / (2 * m)) / Math.sin(phi * 0.5);
            if (evalR(lo) <= targetRatio && evalR(hi) >= targetRatio) {
              for (let it = 0; it < 40; it++) {
                const mid = (lo + hi) * 0.5;
                if (evalR(mid) < targetRatio) lo = mid; else hi = mid;
              }
              const phi = (lo + hi) * 0.5;
              const R = (D * 0.5) / Math.max(1e-5, Math.sin(phi * 0.5));
              const ocx = cmx - nx2 * R * Math.cos(phi * 0.5);
              const ocy = cmy - ny2 * R * Math.cos(phi * 0.5);
              const a0 = Math.atan2(pE[1] - ocy, pE[0] - ocx);
              const a1 = Math.atan2(pS[1] - ocy, pS[0] - ocx);
              const delta = wrapPi3D(a1 - a0);
              let step = delta / m;
              const tAng = a0 + step;
              if ((ocx + R * Math.cos(tAng) - cmx) * nx2 + (ocy + R * Math.sin(tAng) - cmy) * ny2 < 0) {
                step = (delta >= 0 ? delta - 2 * Math.PI : delta + 2 * Math.PI) / m;
              }
              for (let j = 1; j < m; j++) {
                const a = a0 + step * j;
                extra.push([ocx + R * Math.cos(a), ocy + R * Math.sin(a)]);
              }
            }
          }
          const poly = [...chain, ...extra];
          if (poly.length < 3) return null;
          const pm = computePoly2D(poly);
          return { cx: pm.cx, cy: pm.cy, apothem: pm.apothem, totalEdges: poly.length };
        };

        const lobeArcs3D: Array<{ start: Vec3; end: Vec3 }> = [];
        for (let c = 0; c < concaveIndices.length; c++) {
          const startIdx = concaveIndices[c];
          const endIdx = concaveIndices[(c + 1) % concaveIndices.length];
          const chainIds: number[] = [];
          const chain2: Array<[number, number]> = [];
          let idx = startIdx;
          for (let step = 0; step <= n2; step++) {
            chainIds.push(ring.atomIds[idx]);
            chain2.push(pts2[idx]);
            if (idx === endIdx) break;
            idx = (idx + 1) % n2;
          }
          const kBonds = chain2.length - 1;
          if (kBonds < 2) continue;
          const aFirst = chainIds[0], aLast = chainIds[chainIds.length - 1];
          const pk = aFirst < aLast ? `${aFirst}:${aLast}` : `${aLast}:${aFirst}`;
          const mLobe = bondPairSet3D.has(pk)
            ? { ...computePoly2D(chain2), totalEdges: chain2.length }
            : completeChain2D(chain2);
          if (!mLobe) continue;
          const lobeR = Math.max(0.24, mLobe.apothem - unifiedInset3D);
          const angles = chain2.map(([px, py]) => Math.atan2(py - mLobe.cy, px - mLobe.cx));
          let totalSweep = 0;
          for (let j = 0; j < angles.length - 1; j++) totalSweep += wrapPi3D(angles[j + 1] - angles[j]);
          if (Math.abs(totalSweep) < 0.05) continue;
          const dir = totalSweep >= 0 ? 1 : -1;
          const exactSpan = (2 * Math.PI * kBonds) / Math.max(3, mLobe.totalEdges);
          const effSpan = Math.min(2 * Math.PI - 0.08, Math.max(0.25, exactSpan));
          const midAngle = angles[0] + totalSweep * 0.5;
          const effSweep = dir * effSpan;
          const aStart = midAngle - effSweep * 0.5;
          const aEnd = midAngle + effSweep * 0.5;
          const ptAt = (ang: number) =>
            toVec3(mLobe.cx + lobeR * Math.cos(ang), mLobe.cy + lobeR * Math.sin(ang));
          const segs = 18;
          for (let s = 0; s < segs; s++) {
            viewer.addCylinder({
              start: ptAt(aStart + (effSweep * s) / segs),
              end: ptAt(aStart + (effSweep * (s + 1)) / segs),
              radius: rPi,
              fromCap: 1,
              toCap: 1,
              color: piColor,
              opacity: 0.92,
            });
          }
          lobeArcs3D.push({ start: ptAt(aStart), end: ptAt(aEnd) });
        }
        if (lobeArcs3D.length >= 2) {
          for (let m = 0; m < lobeArcs3D.length; m++) {
            const cur = lobeArcs3D[m];
            const next = lobeArcs3D[(m + 1) % lobeArcs3D.length];
            viewer.addCylinder({
              start: cur.end,
              end: next.start,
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
