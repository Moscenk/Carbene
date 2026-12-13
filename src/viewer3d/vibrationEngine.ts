/**
 * 3D 分子简正振动模态解析与动画引擎
 * - 支持解析 xTB (`--ohess` 输出的 `g98.out`)、Gaussian 频率输出 (`Frequencies --`) 与 ORCA 输出 (`VIBRATIONAL FREQUENCIES` + `NORMAL MODES`)
 * - 支持将任意简正模态位移矢量合成为正弦周期 3D XYZ 轨迹（供 3Dmol.js 实时循环播放）
 * - 内置基于 3D SDF 键长/键型拓扑的近似特征振动模态生成器，无外置 xTB/ORCA 时亦可交互预览特征伸缩/弯曲振动
 */

import { parseSdfAtoms3D } from './trajectoryBuilder';

export interface VibrationAtom {
  symbol: string;
  x: number;
  y: number;
  z: number;
}

export interface VibrationMode {
  index: number;
  frequencyCm1: number;
  intensityKmMol?: number;
  label: string;
  isImaginary: boolean;
  /** 每个原子沿 [dx, dy, dz] 的归一化位移矢量（Å） */
  displacements: Array<[number, number, number]>;
}

export interface ParsedVibrationDataset {
  source: 'xtb-g98' | 'orca-out' | 'approx-local';
  atoms: VibrationAtom[];
  modes: VibrationMode[];
}

const Z_TO_SYM: Record<number, string> = {
  1: 'H', 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F',
  14: 'Si', 15: 'P', 16: 'S', 17: 'Cl', 35: 'Br', 53: 'I',
};

/** 解析 Gaussian / xTB g98.out 频率与简正位移表 */
export function parseG98Vibrations(text: string): ParsedVibrationDataset | null {
  const lines = text.split(/\r?\n/);
  const atoms: VibrationAtom[] = [];

  // 1. 提取几何坐标（Standard orientation 或 Input orientation）
  for (let i = 0; i < lines.length; i++) {
    if (/Standard orientation:|Input orientation:/i.test(lines[i])) {
      atoms.length = 0;
      let j = i + 5;
      while (j < lines.length && !/^\s*-{5,}/.test(lines[j])) {
        const cols = lines[j].trim().split(/\s+/);
        if (cols.length >= 6) {
          const z = parseInt(cols[1], 10);
          const x = parseFloat(cols[3]);
          const y = parseFloat(cols[4]);
          const zz = parseFloat(cols[5]);
          if (Number.isFinite(z) && Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(zz)) {
            atoms.push({ symbol: Z_TO_SYM[z] || 'C', x, y, z: zz });
          }
        }
        j++;
      }
    }
  }

  if (atoms.length === 0) return null;

  // 2. 提取 Frequencies -- 与对应位移块
  const modes: VibrationMode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/Frequencies\s*--/.test(line)) {
      const freqVals = line
        .replace(/.*Frequencies\s*--/, '')
        .trim()
        .split(/\s+/)
        .map(Number)
        .filter((n) => Number.isFinite(n));

      const count = freqVals.length;
      const irVals: number[] = [];
      let j = i + 1;
      while (j < lines.length && j < i + 10) {
        if (/IR Inten\s*--/.test(lines[j])) {
          const vals = lines[j]
            .replace(/.*IR Inten\s*--/, '')
            .trim()
            .split(/\s+/)
            .map(Number)
            .filter((n) => Number.isFinite(n));
          irVals.push(...vals);
        }
        if (/Atom\s+AN\s+X\s+Y\s+Z/i.test(lines[j])) {
          j++;
          break;
        }
        j++;
      }

      const modeDisps: Array<Array<[number, number, number]>> = Array.from({ length: count }, () =>
        Array.from({ length: atoms.length }, () => [0, 0, 0] as [number, number, number])
      );

      for (let a = 0; a < atoms.length && j < lines.length; a++, j++) {
        const cols = lines[j].trim().split(/\s+/);
        if (cols.length < 2 + count * 3) break;
        const atomIdx = parseInt(cols[0], 10) - 1;
        if (atomIdx < 0 || atomIdx >= atoms.length) continue;
        for (let m = 0; m < count; m++) {
          const dx = parseFloat(cols[2 + m * 3]);
          const dy = parseFloat(cols[3 + m * 3]);
          const dz = parseFloat(cols[4 + m * 3]);
          if (Number.isFinite(dx) && Number.isFinite(dy) && Number.isFinite(dz)) {
            modeDisps[m][atomIdx] = [dx, dy, dz];
          }
        }
      }

      for (let m = 0; m < count; m++) {
        const freq = freqVals[m];
        if (Math.abs(freq) < 10) continue; // 忽略平动/转动零模
        modes.push({
          index: modes.length + 1,
          frequencyCm1: Number(freq.toFixed(1)),
          intensityKmMol: irVals[m] !== undefined ? Number(irVals[m].toFixed(1)) : undefined,
          label: freq < 0 ? `虚频 TS 模 (${freq.toFixed(0)}i cm⁻¹)` : `简正模 #${modes.length + 1} (${freq.toFixed(0)} cm⁻¹)`,
          isImaginary: freq < 0,
          displacements: modeDisps[m],
        });
      }
      i = j;
      continue;
    }
    i++;
  }

  return modes.length > 0 ? { source: 'xtb-g98', atoms, modes } : null;
}

/** 解析 ORCA .out 文件中的 CARTESIAN COORDINATES + VIBRATIONAL FREQUENCIES + NORMAL MODES */
export function parseOrcaVibrations(text: string): ParsedVibrationDataset | null {
  const lines = text.split(/\r?\n/);
  const atoms: VibrationAtom[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (/CARTESIAN COORDINATES \(ANGSTROEM\)/i.test(lines[i])) {
      atoms.length = 0;
      let j = i + 2;
      while (j < lines.length && lines[j].trim() !== '') {
        const cols = lines[j].trim().split(/\s+/);
        if (cols.length >= 4) {
          const x = parseFloat(cols[1]);
          const y = parseFloat(cols[2]);
          const z = parseFloat(cols[3]);
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
            atoms.push({ symbol: cols[0], x, y, z });
          }
        }
        j++;
      }
    }
  }
  if (atoms.length === 0) return null;

  const freqs: Map<number, number> = new Map();
  for (let i = 0; i < lines.length; i++) {
    if (/VIBRATIONAL FREQUENCIES/i.test(lines[i])) {
      let j = i + 5;
      while (j < lines.length && lines[j].trim() !== '' && !/^-+$/.test(lines[j].trim())) {
        const m = lines[j].match(/^\s*(\d+):\s+(-?\d+\.\d+)\s+cm\*\*-1/);
        if (m) {
          freqs.set(parseInt(m[1], 10), parseFloat(m[2]));
        }
        j++;
      }
      break;
    }
  }

  const nCoord = atoms.length * 3;
  const matrix: number[][] = Array.from({ length: nCoord }, () => Array(nCoord).fill(0));
  let foundModes = false;

  for (let i = 0; i < lines.length; i++) {
    if (/^NORMAL MODES$/i.test(lines[i].trim())) {
      foundModes = true;
      let j = i + 6;
      while (j < lines.length) {
        const headerCols = lines[j].trim().split(/\s+/).map(Number);
        if (headerCols.length === 0 || headerCols.some((n) => !Number.isInteger(n))) {
          if (lines[j].trim() === '' || /IR SPECTRUM/i.test(lines[j])) break;
          j++;
          continue;
        }
        j++;
        for (let r = 0; r < nCoord && j < lines.length; r++, j++) {
          const cols = lines[j].trim().split(/\s+/);
          const rowIdx = parseInt(cols[0], 10);
          if (!Number.isInteger(rowIdx) || rowIdx < 0 || rowIdx >= nCoord) break;
          for (let c = 0; c < headerCols.length && c + 1 < cols.length; c++) {
            const colIdx = headerCols[c];
            const val = parseFloat(cols[c + 1]);
            if (colIdx >= 0 && colIdx < nCoord && Number.isFinite(val)) {
              matrix[rowIdx][colIdx] = val;
            }
          }
        }
      }
      break;
    }
  }

  if (!foundModes || freqs.size === 0) return null;

  const modes: VibrationMode[] = [];
  for (const [colIdx, freq] of freqs.entries()) {
    if (Math.abs(freq) < 10) continue;
    const displacements: Array<[number, number, number]> = [];
    for (let a = 0; a < atoms.length; a++) {
      displacements.push([
        matrix[a * 3]?.[colIdx] ?? 0,
        matrix[a * 3 + 1]?.[colIdx] ?? 0,
        matrix[a * 3 + 2]?.[colIdx] ?? 0,
      ]);
    }
    modes.push({
      index: modes.length + 1,
      frequencyCm1: Number(freq.toFixed(1)),
      label: freq < 0 ? `虚频 TS 模 (${freq.toFixed(0)}i cm⁻¹)` : `ORCA 模 #${modes.length + 1} (${freq.toFixed(0)} cm⁻¹)`,
      isImaginary: freq < 0,
      displacements,
    });
  }

  return modes.length > 0 ? { source: 'orca-out', atoms, modes } : null;
}

/** 自动识别并解析外部振动输出文件 (g98.out / ORCA .out) */
export function parseQuantumVibrationFile(text: string): ParsedVibrationDataset | null {
  if (/VIBRATIONAL FREQUENCIES/i.test(text) && /NORMAL MODES/i.test(text)) {
    return parseOrcaVibrations(text);
  }
  if (/Frequencies\s*--/.test(text)) {
    return parseG98Vibrations(text);
  }
  return null;
}

/**
 * 基于当前 3D SDF 构象合成典型特征振动模态（无本地 xTB/ORCA 时的即时教学与预览引擎）：
 * 自动识别 C=O / O–H / N–H / C–H / C=C / 骨架呼吸振动的特征伸缩位移矢量
 */
export function synthesizeApproxVibrationModes(sdf: string): ParsedVibrationDataset | null {
  const atoms = parseSdfAtoms3D(sdf);
  if (atoms.length < 2) return null;

  const lines = sdf.split(/\r?\n/);
  if (lines.length < 5) return null;
  const nAtoms = parseInt(lines[3].slice(0, 3).trim(), 10);
  const nBonds = parseInt(lines[3].slice(3, 6).trim(), 10);
  if (!Number.isFinite(nAtoms) || !Number.isFinite(nBonds)) return null;

  const bonds: Array<{ a: number; b: number; order: number }> = [];
  for (let i = 0; i < nBonds; i++) {
    const l = lines[4 + nAtoms + i];
    if (!l) break;
    const a = parseInt(l.slice(0, 3).trim(), 10) - 1;
    const b = parseInt(l.slice(3, 6).trim(), 10) - 1;
    const order = parseInt(l.slice(6, 9).trim(), 10) || 1;
    if (a >= 0 && b >= 0 && a < atoms.length && b < atoms.length) {
      bonds.push({ a, b, order });
    }
  }

  const makeStretchMode = (
    idx: number,
    freq: number,
    label: string,
    targetBonds: Array<{ a: number; b: number }>
  ): VibrationMode => {
    const displacements: Array<[number, number, number]> = atoms.map(() => [0, 0, 0]);
    for (const tb of targetBonds) {
      const p1 = atoms[tb.a];
      const p2 = atoms[tb.b];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dz = p2.z - p1.z;
      const norm = Math.hypot(dx, dy, dz) || 1;
      const ux = dx / norm;
      const uy = dy / norm;
      const uz = dz / norm;
      // 按质量反比分配位移（H 振幅更大）
      const w1 = p1.symbol === 'H' ? 0.85 : 0.35;
      const w2 = p2.symbol === 'H' ? 0.85 : 0.35;
      displacements[tb.a] = [displacements[tb.a][0] - ux * w1, displacements[tb.a][1] - uy * w1, displacements[tb.a][2] - uz * w1];
      displacements[tb.b] = [displacements[tb.b][0] + ux * w2, displacements[tb.b][1] + uy * w2, displacements[tb.b][2] + uz * w2];
    }
    return { index: idx, frequencyCm1: freq, label, isImaginary: false, displacements };
  };

  const modes: VibrationMode[] = [];
  const ohBonds = bonds.filter((x) => (atoms[x.a].symbol === 'O' && atoms[x.b].symbol === 'H') || (atoms[x.b].symbol === 'O' && atoms[x.a].symbol === 'H'));
  const nhBonds = bonds.filter((x) => (atoms[x.a].symbol === 'N' && atoms[x.b].symbol === 'H') || (atoms[x.b].symbol === 'N' && atoms[x.a].symbol === 'H'));
  const coDbl = bonds.filter((x) => x.order === 2 && ((atoms[x.a].symbol === 'C' && atoms[x.b].symbol === 'O') || (atoms[x.b].symbol === 'C' && atoms[x.a].symbol === 'O')));
  const ccDbl = bonds.filter((x) => x.order === 2 && atoms[x.a].symbol === 'C' && atoms[x.b].symbol === 'C');
  const chBonds = bonds.filter((x) => (atoms[x.a].symbol === 'C' && atoms[x.b].symbol === 'H') || (atoms[x.b].symbol === 'C' && atoms[x.a].symbol === 'H'));

  if (ohBonds.length > 0) modes.push(makeStretchMode(modes.length + 1, 3420, 'O–H 伸缩振动 (~3420 cm⁻¹)', ohBonds));
  if (nhBonds.length > 0) modes.push(makeStretchMode(modes.length + 1, 3340, 'N–H 伸缩振动 (~3340 cm⁻¹)', nhBonds));
  if (chBonds.length > 0) modes.push(makeStretchMode(modes.length + 1, 2960, 'C–H 伸缩振动 (~2960 cm⁻¹)', chBonds.slice(0, 6)));
  if (coDbl.length > 0) modes.push(makeStretchMode(modes.length + 1, 1715, 'C=O 羰基伸缩 (~1715 cm⁻¹)', coDbl));
  if (ccDbl.length > 0) modes.push(makeStretchMode(modes.length + 1, 1640, 'C=C 双键伸缩 (~1640 cm⁻¹)', ccDbl));

  // 骨架呼吸振动（相对质心径向伸缩）
  const cx = atoms.reduce((s, a) => s + a.x, 0) / atoms.length;
  const cy = atoms.reduce((s, a) => s + a.y, 0) / atoms.length;
  const cz = atoms.reduce((s, a) => s + a.z, 0) / atoms.length;
  const breathDisps: Array<[number, number, number]> = atoms.map((a) => {
    const dx = a.x - cx;
    const dy = a.y - cy;
    const dz = a.z - cz;
    const r = Math.hypot(dx, dy, dz) || 1;
    return [(dx / r) * 0.42, (dy / r) * 0.42, (dz / r) * 0.42];
  });
  modes.push({
    index: modes.length + 1,
    frequencyCm1: 985,
    label: '分子骨架呼吸振动 (~985 cm⁻¹)',
    isImaginary: false,
    displacements: breathDisps,
  });

  return {
    source: 'approx-local',
    atoms: atoms.map((a) => ({ symbol: a.symbol, x: a.x, y: a.y, z: a.z })),
    modes,
  };
}

/** 将单个简正振动模态合成为多帧正弦 XYZ 轨迹数组（用于 3Dmol.js 平滑循环播放） */
export function buildVibrationFramesXyz(
  atoms: VibrationAtom[],
  mode: VibrationMode,
  amplitude = 0.42,
  frameCount = 24
): string[] {
  const frames: string[] = [];
  for (let f = 0; f < frameCount; f++) {
    const phase = Math.sin((2 * Math.PI * f) / frameCount) * amplitude;
    const lines: string[] = [
      String(atoms.length),
      `Mode ${mode.index}: ${mode.frequencyCm1} cm^-1 (frame ${f + 1}/${frameCount})`,
    ];
    for (let i = 0; i < atoms.length; i++) {
      const a = atoms[i];
      const [dx, dy, dz] = mode.displacements[i] ?? [0, 0, 0];
      const x = (a.x + dx * phase).toFixed(4);
      const y = (a.y + dy * phase).toFixed(4);
      const z = (a.z + dz * phase).toFixed(4);
      lines.push(`${a.symbol.padEnd(2, ' ')} ${x.padStart(10, ' ')} ${y.padStart(10, ' ')} ${z.padStart(10, ' ')}`);
    }
    frames.push(lines.join('\n'));
  }
  return frames;
}

export interface ThermalVibrationMetrics {
  tempK: number;
  frequencyCm1: number;
  /** 相对于绝对零度零点振动 (ZPE) 的均方根振幅倍率 sqrt(coth(hcν / 2kBT)) */
  zpeScale: number;
  /** 相对于 298.15 K 室温的振幅倍率 */
  roomTempScale: number;
  /** 平均热激发量子数 <n> = 1 / (exp(hcν / kBT) - 1) */
  meanQuantumNumber: number;
  /** 热能 kBT (kJ/mol) */
  thermalEnergyKjMol: number;
}

export interface DynamicBondTelemetry {
  bondLabel: string;
  eqLengthA: number;
  currentLengthA: number;
  minLengthA: number;
  maxLengthA: number;
  deltaMaxA: number;
}

/**
 * 基于量子谐振子 Bose-Einstein 热布居计算温度相关的均方根振动振幅：
 * <x^2>(T) = (ħ / 2μω) * coth(hcν̃ / 2k_B T)
 * 其中 hc / (2 k_B) ≈ 0.71938 K·cm
 */
export function computeThermalVibrationMetrics(
  frequencyCm1: number,
  tempK: number
): ThermalVibrationMetrics {
  const safeT = Math.max(0, Math.min(5000, tempK));
  const nu = Math.max(40, Math.abs(frequencyCm1) || 600);
  const coth = (x: number): number => {
    if (x > 25) return 1.0;
    const e2x = Math.exp(2 * x);
    return (e2x + 1) / Math.max(1e-9, e2x - 1);
  };
  const xRoom = (0.71938 * nu) / 298.15;
  const cothRoom = coth(xRoom);

  // 0 K 绝对零度：严格取量子零点振动极限 (ZPE: coth -> 1, <n> = 0, kBT = 0)
  if (safeT <= 0.01) {
    return {
      tempK: 0,
      frequencyCm1: nu,
      zpeScale: 1.0,
      roomTempScale: Number(Math.sqrt(1.0 / cothRoom).toFixed(3)),
      meanQuantumNumber: 0,
      thermalEnergyKjMol: 0,
    };
  }

  const xT = (0.71938 * nu) / safeT;
  const cothT = coth(xT);
  const zpeScale = Math.sqrt(cothT);
  const roomScale = Math.sqrt(cothT / cothRoom);
  const meanN = xT > 25 ? 0 : 1 / Math.max(1e-9, Math.exp(2 * xT) - 1);

  return {
    tempK: safeT,
    frequencyCm1: nu,
    zpeScale: Number(zpeScale.toFixed(3)),
    roomTempScale: Number(roomScale.toFixed(3)),
    meanQuantumNumber: Number(meanN.toFixed(3)),
    thermalEnergyKjMol: Number((0.00831446 * safeT).toFixed(2)),
  };
}

/** 将用户基础振幅按温度 T (0 K – 5000 K) 的量子热布居进行物理缩放 */
export function computeThermalAmplitude(
  baseAmplitude: number,
  frequencyCm1: number,
  tempK: number
): number {
  const m = computeThermalVibrationMetrics(frequencyCm1, tempK);
  return Number(Math.max(0.06, Math.min(2.2, baseAmplitude * m.roomTempScale)).toFixed(4));
}

/** 计算当前振动模态中伸展幅度最大的化学键在当前帧的实时动态键长 (Å) */
export function computeDynamicBondTelemetry(
  atoms: VibrationAtom[],
  mode: VibrationMode,
  effectiveAmplitude: number,
  frameIndex: number,
  frameCount = 24
): DynamicBondTelemetry | null {
  if (atoms.length < 2) return null;
  let bestPair: { i: number; j: number; eq: number; maxDelta: number; minL: number; maxL: number } | null = null;

  for (let i = 0; i < atoms.length; i++) {
    for (let j = i + 1; j < atoms.length; j++) {
      const a = atoms[i];
      const b = atoms[j];
      const eq = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      if (eq < 0.6 || eq > 2.25) continue;
      const [dxi, dyi, dzi] = mode.displacements[i] ?? [0, 0, 0];
      const [dxj, dyj, dzj] = mode.displacements[j] ?? [0, 0, 0];
      const plus = Math.hypot(
        a.x + dxi * effectiveAmplitude - (b.x + dxj * effectiveAmplitude),
        a.y + dyi * effectiveAmplitude - (b.y + dyj * effectiveAmplitude),
        a.z + dzi * effectiveAmplitude - (b.z + dzj * effectiveAmplitude)
      );
      const minus = Math.hypot(
        a.x - dxi * effectiveAmplitude - (b.x - dxj * effectiveAmplitude),
        a.y - dyi * effectiveAmplitude - (b.y - dyj * effectiveAmplitude),
        a.z - dzi * effectiveAmplitude - (b.z - dzj * effectiveAmplitude)
      );
      const minL = Math.min(eq, plus, minus);
      const maxL = Math.max(eq, plus, minus);
      const maxDelta = maxL - minL;
      if (!bestPair || maxDelta > bestPair.maxDelta) {
        bestPair = { i, j, eq, maxDelta, minL, maxL };
      }
    }
  }
  if (!bestPair) return null;

  const { i, j, eq, minL, maxL } = bestPair;
  const phase = Math.sin((2 * Math.PI * frameIndex) / frameCount) * effectiveAmplitude;
  const a = atoms[i];
  const b = atoms[j];
  const [dxi, dyi, dzi] = mode.displacements[i] ?? [0, 0, 0];
  const [dxj, dyj, dzj] = mode.displacements[j] ?? [0, 0, 0];
  const cur = Math.hypot(
    a.x + dxi * phase - (b.x + dxj * phase),
    a.y + dyi * phase - (b.y + dyj * phase),
    a.z + dzi * phase - (b.z + dzj * phase)
  );

  return {
    bondLabel: `${a.symbol}${i + 1}–${b.symbol}${j + 1}`,
    eqLengthA: Number(eq.toFixed(3)),
    currentLengthA: Number(cur.toFixed(3)),
    minLengthA: Number(minL.toFixed(3)),
    maxLengthA: Number(maxL.toFixed(3)),
    deltaMaxA: Number(((maxL - minL) / 2).toFixed(3)),
  };
}
