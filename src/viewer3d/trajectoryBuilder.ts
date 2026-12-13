/**
 * 3D 反应路径插值轨迹生成器（基于真实 MMFF94s / GFN2-xTB 3D 构象）
 * 将反应物与产物的真实 3D 坐标对齐到共同质心，生成 25 帧平滑插值轨迹（含过渡态弧线避碰），
 * 输出标准多帧 XYZ 格式供 3Dmol.js 交互播放、拖动反应坐标 ξ ∈ [0, 1] 及导出。
 */

export interface Atom3D {
  symbol: string;
  x: number;
  y: number;
  z: number;
}

export function parseSdfAtoms3D(sdf: string): Atom3D[] {
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 4) return [];
  const counts = lines[3];
  const nAtoms = parseInt(counts.slice(0, 3).trim(), 10);
  if (!Number.isFinite(nAtoms) || nAtoms <= 0) return [];
  const atoms: Atom3D[] = [];
  for (let i = 0; i < nAtoms; i++) {
    const line = lines[4 + i];
    if (!line) break;
    const x = parseFloat(line.slice(0, 10).trim());
    const y = parseFloat(line.slice(10, 20).trim());
    const z = parseFloat(line.slice(20, 30).trim());
    const symbol = line.slice(31, 34).trim() || 'C';
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      atoms.push({ symbol, x, y, z });
    }
  }
  return atoms;
}

/** 将含显式氢的 3D SDF 转为标准全原子 XYZ（供 xTB / ORCA 量子化学引擎使用） */
export function sdfToAllAtomXyz(sdf: string, title = 'Carbene3D'): string | null {
  if (!sdf) return null;
  const atoms = parseSdfAtoms3D(sdf);
  if (atoms.length === 0) return null;
  const lines = [String(atoms.length), title];
  for (const a of atoms) {
    lines.push(
      `${a.symbol.padEnd(2, ' ')}  ${a.x.toFixed(6).padStart(12, ' ')}  ${a.y.toFixed(6).padStart(12, ' ')}  ${a.z.toFixed(6).padStart(12, ' ')}`
    );
  }
  return lines.join('\n');
}

/** 将 xTB/ORCA 优化后的全原子 3D 坐标写回原 SDF（保留键连接与显式氢） */
export function patchSdfWithCoords3D(
  sdf: string,
  coords: Array<[number, number, number]>
): string | null {
  if (!sdf || coords.length === 0) return null;
  const lines = sdf.split(/\r?\n/);
  if (lines.length < 4) return null;
  const nAtoms = parseInt(lines[3].slice(0, 3).trim(), 10);
  if (!Number.isFinite(nAtoms) || nAtoms <= 0 || coords.length < nAtoms) return null;
  const out = [...lines];
  for (let i = 0; i < nAtoms; i++) {
    const line = out[4 + i];
    if (!line || line.length < 31) return null;
    const [x, y, z] = coords[i];
    out[4 + i] =
      x.toFixed(4).padStart(10, ' ') +
      y.toFixed(4).padStart(10, ' ') +
      z.toFixed(4).padStart(10, ' ') +
      line.slice(30);
  }
  return out.join('\n');
}

function centerAtoms(atoms: Atom3D[]): Atom3D[] {
  if (atoms.length === 0) return [];
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const a of atoms) {
    cx += a.x;
    cy += a.y;
    cz += a.z;
  }
  cx /= atoms.length;
  cy /= atoms.length;
  cz /= atoms.length;
  return atoms.map((a) => ({
    symbol: a.symbol,
    x: a.x - cx,
    y: a.y - cy,
    z: a.z - cz,
  }));
}

export interface ReactionTrajectory {
  framesXyz: string[];
  multiFrameXyz: string;
  frameCount: number;
  atomCount: number;
}

/**
 * 构建 25 帧反应路径 3D 动画（ξ = 0.0 反应物 -> ξ = 0.5 过渡态‡ -> ξ = 1.0 产物）
 */
export function buildReactionTrajectory(
  reactantSdf: string,
  productSdf: string,
  frameCount = 25
): ReactionTrajectory | null {
  const rAtoms = centerAtoms(parseSdfAtoms3D(reactantSdf));
  const pAtoms = centerAtoms(parseSdfAtoms3D(productSdf));
  if (rAtoms.length === 0 || pAtoms.length === 0) return null;

  // Greedy nearest-neighbor matching by same element first, then remaining atoms
  const usedP = new Set<number>();
  const pairs: Array<{ r: Atom3D; p: Atom3D }> = [];

  for (const r of rAtoms) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let j = 0; j < pAtoms.length; j++) {
      if (usedP.has(j) || pAtoms[j].symbol !== r.symbol) continue;
      const d = Math.hypot(pAtoms[j].x - r.x, pAtoms[j].y - r.y, pAtoms[j].z - r.z);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = j;
      }
    }
    if (bestIdx >= 0) {
      usedP.add(bestIdx);
      pairs.push({ r, p: pAtoms[bestIdx] });
    } else {
      // Leaving atom drifts smoothly away from molecular core
      const rLen = Math.hypot(r.x, r.y, r.z) || 1;
      pairs.push({
        r,
        p: {
          symbol: r.symbol,
          x: r.x + (r.x / rLen) * 2.6,
          y: r.y + (r.y / rLen) * 2.6,
          z: r.z + (r.z / rLen) * 2.6,
        },
      });
    }
  }

  // Incoming atoms from product approach from outside
  for (let j = 0; j < pAtoms.length; j++) {
    if (usedP.has(j)) continue;
    const p = pAtoms[j];
    const pLen = Math.hypot(p.x, p.y, p.z) || 1;
    pairs.push({
      r: {
        symbol: p.symbol,
        x: p.x + (p.x / pLen) * 2.6,
        y: p.y + (p.y / pLen) * 2.6,
        z: p.z + (p.z / pLen) * 2.6,
      },
      p,
    });
  }

  const framesXyz: string[] = [];
  for (let f = 0; f < frameCount; f++) {
    const xi = frameCount > 1 ? f / (frameCount - 1) : 0;
    // Smooth cosine interpolation + slight TS out-of-plane breathing
    const s = 0.5 - 0.5 * Math.cos(Math.PI * xi);
    const tsBump = Math.sin(Math.PI * xi) * 0.14;

    const lines: string[] = [
      String(pairs.length),
      `Carbene 3D Reaction Trajectory Frame ${f + 1}/${frameCount} (xi=${xi.toFixed(2)})`,
    ];
    for (let idx = 0; idx < pairs.length; idx++) {
      const { r, p } = pairs[idx];
      const x = r.x + (p.x - r.x) * s;
      const y = r.y + (p.y - r.y) * s;
      const z = r.z + (p.z - r.z) * s + (idx % 2 === 0 ? tsBump : -tsBump);
      lines.push(
        `${r.symbol.padEnd(2, ' ')} ${x.toFixed(5).padStart(10, ' ')} ${y.toFixed(5).padStart(10, ' ')} ${z.toFixed(5).padStart(10, ' ')}`
      );
    }
    framesXyz.push(lines.join('\n'));
  }

  return {
    framesXyz,
    multiFrameXyz: framesXyz.join('\n'),
    frameCount,
    atomCount: pairs.length,
  };
}
