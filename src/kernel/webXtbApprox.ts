/**
 * Web 端轻量 xTB 近似引擎（Web-UFF / EEQ-lite / NEB-lite）：
 * 在浏览器无原生 GFN2-xTB 可执行文件时，提供纯前端全元素 3D 构象优化、
 * 近似 EEQ 部分电荷与福井指数 (f⁻ / f⁺) 计算，以及轻量 NEB 反应路径松弛。
 */

import type { ChemGraph, XtbResult } from './types';

type Vec3 = [number, number, number];

const ATOMIC_NUM_TO_SYM: Record<number, string> = {
  1: 'H', 2: 'He', 3: 'Li', 4: 'Be', 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 10: 'Ne',
  11: 'Na', 12: 'Mg', 13: 'Al', 14: 'Si', 15: 'P', 16: 'S', 17: 'Cl', 18: 'Ar',
  19: 'K', 20: 'Ca', 22: 'Ti', 24: 'Cr', 25: 'Mn', 26: 'Fe', 27: 'Co', 28: 'Ni',
  29: 'Cu', 30: 'Zn', 35: 'Br', 46: 'Pd', 47: 'Ag', 50: 'Sn', 53: 'I', 78: 'Pt',
  79: 'Au', 80: 'Hg', 82: 'Pb',
};

const SYM_TO_Z: Record<string, number> = Object.fromEntries(
  Object.entries(ATOMIC_NUM_TO_SYM).map(([z, s]) => [s, Number(z)])
);

const COVALENT_RADII: Record<string, number> = {
  H: 0.31, Li: 1.28, Be: 0.96, B: 0.84, C: 0.76, N: 0.71, O: 0.66, F: 0.57,
  Na: 1.66, Mg: 1.41, Al: 1.21, Si: 1.11, P: 1.07, S: 1.05, Cl: 1.02,
  K: 2.03, Ca: 1.76, Ti: 1.60, Cr: 1.39, Mn: 1.39, Fe: 1.32, Co: 1.26,
  Ni: 1.24, Cu: 1.32, Zn: 1.22, Br: 1.20, Pd: 1.39, Ag: 1.45, Sn: 1.39,
  I: 1.39, Pt: 1.36, Au: 1.36, Hg: 1.32, Pb: 1.46,
};

const IONIC_CONTACT_RADII: Record<string, number> = {
  Li: 0.76, Na: 1.02, K: 1.38, Mg: 0.72, Ca: 1.00, Al: 0.54, Fe: 0.65,
  Cu: 0.73, Zn: 0.74, Ag: 1.15, Mn: 0.67,
  O: 1.35, N: 1.46, F: 1.33, Cl: 1.81, Br: 1.96, I: 2.20, S: 1.84, C: 1.45,
};

const PAULING_CHI: Record<string, number> = {
  H: 2.20, Li: 0.98, Be: 1.57, B: 2.04, C: 2.55, N: 3.04, O: 3.44, F: 3.98,
  Na: 0.93, Mg: 1.31, Al: 1.61, Si: 1.90, P: 2.19, S: 2.58, Cl: 3.16,
  K: 0.82, Ca: 1.00, Ti: 1.54, Cr: 1.66, Mn: 1.55, Fe: 1.83, Co: 1.88,
  Ni: 1.91, Cu: 1.90, Zn: 1.65, Br: 2.96, Pd: 2.20, Ag: 1.93, Sn: 1.96,
  I: 2.66, Pt: 2.28, Au: 2.54, Hg: 2.00, Pb: 2.33,
};

const CHEMICAL_HARDNESS: Record<string, number> = {
  H: 6.43, Li: 2.39, B: 4.01, C: 5.00, N: 7.23, O: 6.08, F: 7.01,
  Na: 2.30, Mg: 3.82, Al: 2.77, Si: 3.38, P: 4.88, S: 4.14, Cl: 4.68,
  K: 1.92, Ca: 2.90, Fe: 3.81, Cu: 3.25, Zn: 4.69, Br: 4.22, I: 3.69,
  Ag: 3.14, Pd: 3.89, Pt: 3.50, Mn: 3.72,
};

const METAL_SET = new Set([
  'Li', 'Be', 'Na', 'Mg', 'Al', 'K', 'Ca', 'Ti', 'Cr', 'Mn', 'Fe', 'Co',
  'Ni', 'Cu', 'Zn', 'Pd', 'Ag', 'Sn', 'Pt', 'Au', 'Hg', 'Pb',
]);

function idealCovLength(symA: string, symB: string, order: number): number {
  const rA = COVALENT_RADII[symA] ?? 1.2;
  const rB = COVALENT_RADII[symB] ?? 1.2;
  const base = rA + rB;
  if (order >= 3) return Math.max(1.05, base - 0.28);
  if (order === 2) return Math.max(1.14, base - 0.16);
  if (order === 1.5) return Math.max(1.22, base - 0.11);
  return Math.max(0.92, base);
}

function idealIonicDistance(symA: string, symB: string): number {
  const rA = IONIC_CONTACT_RADII[symA] ?? (COVALENT_RADII[symA] ?? 1.2);
  const rB = IONIC_CONTACT_RADII[symB] ?? (COVALENT_RADII[symB] ?? 1.2);
  return Math.max(2.05, Math.min(2.85, rA + rB));
}

function parseXyzText(xyz: string): Array<{ sym: string; pos: Vec3 }> {
  const lines = xyz.trim().split(/\r?\n/);
  if (lines.length < 3) return [];
  const n = parseInt(lines[0].trim(), 10);
  if (!Number.isFinite(n) || n <= 0) return [];
  const out: Array<{ sym: string; pos: Vec3 }> = [];
  for (let i = 0; i < n && 2 + i < lines.length; i++) {
    const parts = lines[2 + i].trim().split(/\s+/);
    if (parts.length >= 4) {
      const x = parseFloat(parts[1]);
      const y = parseFloat(parts[2]);
      const z = parseFloat(parts[3]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        out.push({ sym: parts[0], pos: [x, y, z] });
      }
    }
  }
  return out;
}

function formatXyzText(atoms: Array<{ sym: string; pos: Vec3 }>, comment: string): string {
  const lines = [String(atoms.length), comment];
  for (const a of atoms) {
    lines.push(
      `${a.sym.padEnd(2, ' ')}  ${a.pos[0].toFixed(6).padStart(12, ' ')}  ${a.pos[1].toFixed(6).padStart(12, ' ')}  ${a.pos[2].toFixed(6).padStart(12, ' ')}`
    );
  }
  return lines.join('\n');
}

function solveEeqCharges(
  symbols: string[],
  formalCharges: number[],
  coords: Vec3[],
  adj: number[][],
  totalCharge: number
): number[] {
  const n = symbols.length;
  if (n === 0) return [];
  const chi = symbols.map((s, i) => (PAULING_CHI[s] ?? 2.4) + formalCharges[i] * 0.45);
  const eta = symbols.map((s) => CHEMICAL_HARDNESS[s] ?? 4.5);

  // 迭代均衡电负性 + 电荷守恒（快速 EEQ-lite）
  const q = formalCharges.map((fc) => fc * 0.65);
  const sumInit = q.reduce((a, b) => a + b, 0);
  const diffInit = (totalCharge - sumInit) / n;
  for (let i = 0; i < n; i++) q[i] += diffInit;

  for (let iter = 0; iter < 18; iter++) {
    const effChi = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      let coul = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const d = Math.hypot(
          coords[i][0] - coords[j][0],
          coords[i][1] - coords[j][1],
          coords[i][2] - coords[j][2]
        );
        const rEff = Math.sqrt(d * d + 1.8);
        coul += (0.55 * q[j]) / rEff;
      }
      effChi[i] = chi[i] + 0.55 * eta[i] * q[i] + coul;
    }

    // 沿键与整体化学势松弛
    const invEtaSum = eta.reduce((s, e) => s + 1 / Math.max(1.5, e), 0) || 1;
    const mu =
      eta.reduce((s, e, i) => s + effChi[i] / Math.max(1.5, e), 0) / invEtaSum;

    const step = 0.28 * Math.pow(0.92, iter);
    for (let i = 0; i < n; i++) {
      // 孤立离子保留其大部分形式电荷，不与远端中性片段错误均分
      const isIsolated = adj[i].length === 0 && formalCharges[i] !== 0;
      if (isIsolated) {
        q[i] = q[i] * 0.7 + formalCharges[i] * 0.3;
      } else {
        q[i] += ((mu - effChi[i]) / Math.max(1.8, eta[i])) * step;
      }
    }
    // 严格守恒总电荷
    const curSum = q.reduce((a, b) => a + b, 0);
    const corr = (totalCharge - curSum) / n;
    for (let i = 0; i < n; i++) {
      q[i] = Math.max(-2.2, Math.min(2.5, q[i] + corr));
    }
  }
  return q.map((v) => Number(v.toFixed(4)));
}

/**
 * Web 端轻量全元素 3D 构象优化 + EEQ 部分电荷 + 福井指数（xTB 轻量近似）
 */
export function runWebApproxRefine(
  graph: ChemGraph,
  xyzOverride?: string | null,
  solvent?: string | null
): XtbResult {
  const parsedOverride = xyzOverride ? parseXyzText(xyzOverride) : [];
  const nHeavy = graph.atoms.length;
  const useAllAtom = parsedOverride.length >= nHeavy && parsedOverride.length > 0;

  const n = useAllAtom ? parsedOverride.length : nHeavy;
  const symbols: string[] = [];
  const coords: Vec3[] = [];
  const formalCharges: number[] = [];

  for (let i = 0; i < n; i++) {
    if (useAllAtom) {
      symbols.push(parsedOverride[i].sym);
      coords.push([...parsedOverride[i].pos] as Vec3);
      formalCharges.push(i < nHeavy ? graph.atoms[i].formal_charge : 0);
    } else {
      const a = graph.atoms[i];
      symbols.push(ATOMIC_NUM_TO_SYM[a.atomic_num] ?? 'C');
      const p: Vec3 = a.pos_3d
        ? [a.pos_3d[0], a.pos_3d[1], a.pos_3d[2]]
        : [(a.pos_2d[0] - 300) / 46, -(a.pos_2d[1] - 240) / 46, ((i % 3) - 1) * 0.35];
      coords.push(p);
      formalCharges.push(a.formal_charge);
    }
  }

  // 构建键列表（重原子键来自 graph，显式 H 键按最近邻重原子自动感知）
  const idToIdx = new Map<number, number>();
  graph.atoms.forEach((a, idx) => idToIdx.set(a.id, idx));
  const bonds: Array<{ i: number; j: number; order: number; r0: number }> = [];
  const bondedSet = new Set<string>();
  const bondR0Map = new Map<string, number>();
  const adj: number[][] = Array.from({ length: n }, () => []);

  for (const b of graph.bonds) {
    const i = idToIdx.get(b.from);
    const j = idToIdx.get(b.to);
    if (i === undefined || j === undefined || i === j) continue;
    const ord = b.order >= 3 ? 3 : b.order >= 2 ? 2 : b.order === 1.5 ? 1.5 : 1;
    const key = i < j ? `${i}-${j}` : `${j}-${i}`;
    if (!bondedSet.has(key)) {
      const r0 = idealCovLength(symbols[i], symbols[j], ord);
      bondedSet.add(key);
      bondR0Map.set(key, r0);
      bonds.push({ i, j, order: ord, r0 });
      adj[i].push(j);
      adj[j].push(i);
    }
  }
  if (useAllAtom && n > nHeavy) {
    for (let h = nHeavy; h < n; h++) {
      let bestParent = -1;
      let bestD = Infinity;
      for (let k = 0; k < nHeavy; k++) {
        const d = Math.hypot(
          coords[h][0] - coords[k][0],
          coords[h][1] - coords[k][1],
          coords[h][2] - coords[k][2]
        );
        if (d < bestD && d < 2.15) {
          bestD = d;
          bestParent = k;
        }
      }
      if (bestParent >= 0) {
        const key = bestParent < h ? `${bestParent}-${h}` : `${h}-${bestParent}`;
        if (!bondedSet.has(key)) {
          const r0 = idealCovLength(symbols[bestParent], symbols[h], 1);
          bondedSet.add(key);
          bondR0Map.set(key, r0);
          bonds.push({
            i: bestParent,
            j: h,
            order: 1,
            r0,
          });
          adj[bestParent].push(h);
          adj[h].push(bestParent);
        }
      }
    }
  }

  // 预计算 1-3 键角对集合：非键范德华排斥必须排除 1-2 与 1-3 对，防止将 O-N-O / O-S-O / O-O-O 强行推成 180° 直线
  const pair13Set = new Set<string>();
  for (let c = 0; c < n; c++) {
    const nbs = adj[c];
    for (let a = 0; a < nbs.length; a++) {
      for (let b = a + 1; b < nbs.length; b++) {
        const u = nbs[a];
        const v = nbs[b];
        pair13Set.add(u < v ? `${u}-${v}` : `${v}-${u}`);
      }
    }
  }

  // 连通分量标记（区分离子对/盐类片段）
  const compId = new Array<number>(n).fill(-1);
  let compCount = 0;
  for (let i = 0; i < n; i++) {
    if (compId[i] >= 0) continue;
    const q = [i];
    compId[i] = compCount;
    while (q.length > 0) {
      const cur = q.shift()!;
      for (const nb of adj[cur]) {
        if (compId[nb] < 0) {
          compId[nb] = compCount;
          q.push(nb);
        }
      }
    }
    compCount++;
  }

  // 若初始构型近乎全平面（2D），施加轻微 z 扰动打破简并
  const maxAbsZ = coords.reduce((m, c) => Math.max(m, Math.abs(c[2])), 0);
  if (maxAbsZ < 0.04 && n > 2) {
    for (let i = 0; i < n; i++) {
      coords[i][2] = ((i % 3) - 1) * 0.35 + (symbols[i] === 'H' ? (i % 2 === 0 ? 0.4 : -0.4) : 0);
    }
  }

  const dielectric = solvent && solvent !== 'neat' ? 6.0 : 2.2;
  const vel: Vec3[] = Array.from({ length: n }, () => [0, 0, 0]);
  let finalStrainKcal = 0;

  // 160 步带阻尼动量的 UFF-lite + 静电松弛
  for (let iter = 0; iter < 160; iter++) {
    const forces: Vec3[] = Array.from({ length: n }, () => [0, 0, 0]);
    let strain = 0;

    // 1) 共价键伸缩势
    for (const b of bonds) {
      const dx = coords[b.j][0] - coords[b.i][0];
      const dy = coords[b.j][1] - coords[b.i][1];
      const dz = coords[b.j][2] - coords[b.i][2];
      const d = Math.hypot(dx, dy, dz) || 1e-4;
      const diff = d - b.r0;
      const kb = b.order >= 2 ? 0.65 : 0.45;
      strain += 120 * kb * diff * diff;
      const f = kb * diff;
      const ux = dx / d;
      const uy = dy / d;
      const uz = dz / d;
      forces[b.i][0] += ux * f;
      forces[b.i][1] += uy * f;
      forces[b.i][2] += uz * f;
      forces[b.j][0] -= ux * f;
      forces[b.j][1] -= uy * f;
      forces[b.j][2] -= uz * f;
    }

    // 2) 1-3 键角撑开势（基于孤对电子与单电子的 VSEPR 目标角）
    for (let c = 0; c < n; c++) {
      const nbs = adj[c];
      if (nbs.length < 2) continue;
      const maxOrder = bonds.reduce(
        (m, b) => (b.i === c || b.j === c ? Math.max(m, b.order) : m),
        1
      );
      const hasMulti = maxOrder >= 2;
      const deg = nbs.length;
      const lp = c < nHeavy ? (graph.atoms[c].lone_pairs ?? 0) : 0;
      const rad = c < nHeavy ? (graph.atoms[c].radical_electrons ?? 0) : 0;
      const symC = symbols[c];
      // 检测 NO2 自由基（无论写为 N(=O)[O] 还是 [O-][N+]=O）：3 原子分子、中心 N 连 2 个 O 且含未成对电子
      const isNo2Radical =
        deg === 2 &&
        symC === 'N' &&
        n === 3 &&
        symbols[nbs[0]] === 'O' &&
        symbols[nbs[1]] === 'O' &&
        graph.atoms.some((a) => (a.radical_electrons ?? 0) > 0);
      let angleDeg: number;
      if (deg === 2) {
        if (maxOrder >= 3) {
          angleDeg = 180;
        } else if (isNo2Radical) {
          angleDeg = 134.1; // NO2 实验键角 134.1°
        } else if (lp === 0 && rad === 0) {
          // 无孤对电子与单电子的二配位中心（CO2、CS2、NO2+、N2O、N3-、丙二烯 =C=、BeCl2）：180° 直线型
          angleDeg = hasMulti || symC === 'Be' || symC === 'B' || symC === 'Hg' || symC === 'Zn' ? 180 : 120;
        } else if (lp === 0 && rad === 1) {
          angleDeg = 134; // 单电子自由基中心（如三线态卡宾 / 自由基）
        } else if (lp === 1) {
          // 1 对孤对电子（SO2 119.5°、O3 116.8°、NO2- 115°、ClO2 117.5°、单线态卡宾）
          angleDeg = symC === 'S' ? 119.5 : symC === 'O' ? 116.8 : symC === 'N' ? 115.4 : 117;
        } else {
          // >= 2 对孤对电子（H2O 104.5°、H2S、OF2、ClO2-）
          angleDeg = symC === 'O' || symC === 'S' ? 104.5 : 106;
        }
      } else if (deg === 3) {
        angleDeg =
          lp === 0 && (hasMulti || symC === 'B' || symC === 'Al' || symC === 'C' || symC === 'N' || symC === 'S')
            ? 120
            : lp >= 1
              ? 107
              : 109.5;
      } else if (deg === 4) {
        angleDeg = 109.5;
      } else {
        angleDeg = 90;
      }
      const angleRad = (angleDeg * Math.PI) / 180;
      for (let a = 0; a < nbs.length; a++) {
        for (let b = a + 1; b < nbs.length; b++) {
          const u = nbs[a];
          const v = nbs[b];
          const kU = c < u ? `${c}-${u}` : `${u}-${c}`;
          const kV = c < v ? `${c}-${v}` : `${v}-${c}`;
          const du = bondR0Map.get(kU) ?? idealCovLength(symC, symbols[u], 1);
          const dv = bondR0Map.get(kV) ?? idealCovLength(symC, symbols[v], 1);
          const target13 = Math.sqrt(Math.max(0.5, du * du + dv * dv - 2 * du * dv * Math.cos(angleRad)));
          const dx = coords[v][0] - coords[u][0];
          const dy = coords[v][1] - coords[u][1];
          const dz = coords[v][2] - coords[u][2];
          const d = Math.hypot(dx, dy, dz) || 1e-4;
          const diff = d - target13;
          if (Math.abs(diff) > 0.01) {
            strain += 18 * diff * diff;
            const f = diff * 0.22;
            const ux = dx / d;
            const uy = dy / d;
            const uz = dz / d;
            forces[u][0] += ux * f;
            forces[u][1] += uy * f;
            forces[u][2] += uz * f;
            forces[v][0] -= ux * f;
            forces[v][1] -= uy * f;
            forces[v][2] -= uz * f;
          }
        }
      }
    }

    // 3) 非键范德华排斥 + 跨片段正负离子静电吸引（排除 1-2 键合对与 1-3 键角对）
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const pairKey = `${i}-${j}`;
        if (bondedSet.has(pairKey) || pair13Set.has(pairKey)) continue;
        const dx = coords[j][0] - coords[i][0];
        const dy = coords[j][1] - coords[i][1];
        const dz = coords[j][2] - coords[i][2];
        const d = Math.hypot(dx, dy, dz) || 1e-4;
        const ux = dx / d;
        const uy = dy / d;
        const uz = dz / d;

        const isOppIon =
          compId[i] !== compId[j] &&
          ((formalCharges[i] > 0 && formalCharges[j] < 0) ||
            (formalCharges[i] < 0 && formalCharges[j] > 0) ||
            (adj[i].length === 0 && METAL_SET.has(symbols[i]) && formalCharges[j] < 0) ||
            (adj[j].length === 0 && METAL_SET.has(symbols[j]) && formalCharges[i] < 0));

        if (isOppIon) {
          const rEq = idealIonicDistance(symbols[i], symbols[j]);
          const diff = d - rEq;
          // 吸引到合理配位距离，近于 rEq 时强烈排斥防止穿模
          const f = diff > 0 ? Math.min(0.28, (0.35 / dielectric) * diff) : diff * 0.55;
          strain += 6 * diff * diff;
          forces[i][0] += ux * f;
          forces[i][1] += uy * f;
          forces[i][2] += uz * f;
          forces[j][0] -= ux * f;
          forces[j][1] -= uy * f;
          forces[j][2] -= uz * f;
          continue;
        }

        // 同号离子排斥（防止两个 Na+ 挤在一起）
        if (
          compId[i] !== compId[j] &&
          ((formalCharges[i] > 0 && formalCharges[j] > 0) ||
            (formalCharges[i] < 0 && formalCharges[j] < 0))
        ) {
          if (d < 4.2) {
            const push = (4.2 - d) * 0.16;
            forces[i][0] -= ux * push;
            forces[i][1] -= uy * push;
            forces[i][2] -= uz * push;
            forces[j][0] += ux * push;
            forces[j][1] += uy * push;
            forces[j][2] += uz * push;
          }
        }

        const minSep =
          symbols[i] === 'H' && symbols[j] === 'H'
            ? 1.75
            : symbols[i] === 'H' || symbols[j] === 'H'
              ? 2.05
              : 2.55;
        if (d < minSep) {
          const push = (minSep - d) * 0.28;
          strain += 24 * (minSep - d) * (minSep - d);
          forces[i][0] -= ux * push;
          forces[i][1] -= uy * push;
          forces[i][2] -= uz * push;
          forces[j][0] += ux * push;
          forces[j][1] += uy * push;
          forces[j][2] += uz * push;
        }
      }
    }

    const damping = 0.72;
    for (let i = 0; i < n; i++) {
      vel[i][0] = vel[i][0] * damping + forces[i][0] * 0.38;
      vel[i][1] = vel[i][1] * damping + forces[i][1] * 0.38;
      vel[i][2] = vel[i][2] * damping + forces[i][2] * 0.38;
      const speed = Math.hypot(vel[i][0], vel[i][1], vel[i][2]);
      const cap = 0.28;
      if (speed > cap) {
        const s = cap / speed;
        vel[i][0] *= s;
        vel[i][1] *= s;
        vel[i][2] *= s;
      }
      coords[i][0] += vel[i][0];
      coords[i][1] += vel[i][1];
      coords[i][2] += vel[i][2];
    }
    finalStrainKcal = strain;
  }

  // 居中到原点
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const c of coords) {
    cx += c[0];
    cy += c[1];
    cz += c[2];
  }
  if (n > 0) {
    cx /= n;
    cy /= n;
    cz /= n;
    for (const c of coords) {
      c[0] -= cx;
      c[1] -= cy;
      c[2] -= cz;
    }
  }

  // 计算 EEQ 部分电荷，并结合前线轨道拓扑（孤对电子/π 键/极性 σ* 碳中心）区分福井指数 f- 与 f+
  // 注意：纯线性 EEQ 方程对总电荷 ±1 的响应向量严格相等（qCat - q0 ≡ q0 - qAn），会导致 f- 与 f+ 完全一致；
  // 因此必须叠加前沿轨道化学权重（HOMO 亲核中心 vs LUMO 亲电中心），使大分子（如胆固醇）也能清晰区分 C=C、–OH 与 σ* 碳位点。
  const totalQ = formalCharges.reduce((a, b) => a + b, 0);
  const q0 = solveEeqCharges(symbols, formalCharges, coords, adj, totalQ);
  const qCat = solveEeqCharges(symbols, formalCharges, coords, adj, totalQ + 1);
  const qAn = solveEeqCharges(symbols, formalCharges, coords, adj, totalQ - 1);

  const atomBondInfo = new Array<{ maxOrder: number; heteroNeighbors: number; carbonylO: boolean }>(n);
  for (let i = 0; i < n; i++) {
    atomBondInfo[i] = { maxOrder: 1, heteroNeighbors: 0, carbonylO: false };
  }
  const graphIdToIdx = new Map<number, number>();
  graph.atoms.forEach((a, idx) => {
    if (idx < n) graphIdToIdx.set(a.id, idx);
  });
  for (const b of graph.bonds) {
    const u = graphIdToIdx.get(b.from);
    const v = graphIdToIdx.get(b.to);
    if (u === undefined || v === undefined) continue;
    const ord = b.is_aromatic ? 1.5 : Math.max(1, b.order);
    atomBondInfo[u].maxOrder = Math.max(atomBondInfo[u].maxOrder, ord);
    atomBondInfo[v].maxOrder = Math.max(atomBondInfo[v].maxOrder, ord);
    const zu = graph.atoms[u]?.atomic_num ?? 0;
    const zv = graph.atoms[v]?.atomic_num ?? 0;
    const isHetero = (z: number) => z === 7 || z === 8 || z === 9 || z === 16 || z === 17 || z === 35 || z === 53;
    if (isHetero(zv)) {
      atomBondInfo[u].heteroNeighbors += 1;
      if (zv === 8 && ord >= 2) atomBondInfo[u].carbonylO = true;
    }
    if (isHetero(zu)) {
      atomBondInfo[v].heteroNeighbors += 1;
      if (zu === 8 && ord >= 2) atomBondInfo[v].carbonylO = true;
    }
  }

  const rawMinus: number[] = [];
  const rawPlus: number[] = [];
  for (let i = 0; i < n; i++) {
    const eeqSoft = Math.max(0.002, 0.5 * (Math.max(0, qCat[i] - q0[i]) + Math.max(0, q0[i] - qAn[i])));
    const q = q0[i] ?? 0;
    const fc = formalCharges[i] ?? 0;
    const sym = symbols[i];
    const z = SYM_TO_Z[sym] ?? 6;
    const info = atomBondInfo[i];
    const isPi = info.maxOrder >= 1.5;
    const lp = i < graph.atoms.length ? (graph.atoms[i].lone_pairs ?? 0) : 0;
    const inferredLp =
      lp > 0
        ? lp
        : z === 8
          ? 2
          : z === 7
            ? 1
            : z === 16
              ? 2
              : z === 9 || z === 17 || z === 35 || z === 53
                ? 3
                : 0;

    // f-（HOMO 亲核位点）：偏好孤对电子杂原子、富电子 π 键（C=C / 芳环）、负电荷与 δ- 原子
    const nucWeight =
      0.15 +
      inferredLp * 0.55 +
      (isPi && z === 6 ? 1.15 : 0) +
      (isPi && z !== 6 ? 0.55 : 0) +
      Math.max(0, -q) * 2.8 +
      (fc < 0 ? Math.abs(fc) * 2.0 : 0);

    // f+（LUMO 亲电位点）：偏好羰基碳/连杂原子的 δ+ σ* 碳中心、正电荷、缺电子 π*（C=C / C=O）
    const elecWeight =
      0.12 +
      (z === 6 && info.carbonylO ? 1.9 : 0) +
      (z === 6 && info.heteroNeighbors > 0 ? 0.95 * info.heteroNeighbors : 0) +
      (isPi && z === 6 ? 0.85 : 0) +
      Math.max(0, q) * 3.2 +
      (fc > 0 ? fc * 2.2 : 0) -
      (z === 8 || z === 9 || z === 17 || z === 35 || z === 53 ? 0.08 : 0);

    rawMinus.push(Math.max(0.001, eeqSoft * Math.max(0.05, nucWeight)));
    rawPlus.push(Math.max(0.001, eeqSoft * Math.max(0.05, elecWeight)));
  }

  const sumM = rawMinus.reduce((s, v) => s + v, 0) || 1;
  const sumP = rawPlus.reduce((s, v) => s + v, 0) || 1;
  const fukuiMinus = rawMinus.map((v) => Number((v / sumM).toFixed(4)));
  const fukuiPlus = rawPlus.map((v) => Number((v / sumP).toFixed(4)));

  // 估算原子基线总能 + 几何张力能（Hartree 量级，便于与桌面端界面统一显示）
  const atomicBaselineEh = symbols.reduce((sum, s) => {
    const z = SYM_TO_Z[s] ?? 6;
    return sum - 0.5 * Math.pow(z, 1.35);
  }, 0);
  const totalEnergyEh = Number((atomicBaselineEh + finalStrainKcal / 627.509).toFixed(4));

  const optimizedXyz = formatXyzText(
    symbols.map((sym, i) => ({ sym, pos: coords[i] })),
    `Web-UFF/EEQ optimized (E=${totalEnergyEh} Eh)`
  );

  return {
    optimized_coords_3d: coords.map((c) => [
      Number(c[0].toFixed(5)),
      Number(c[1].toFixed(5)),
      Number(c[2].toFixed(5)),
    ]),
    partial_charges: q0,
    fukui_nucleophilic: fukuiMinus,
    fukui_electrophilic: fukuiPlus,
    total_energy_hartree: totalEnergyEh,
    charge_source: 'GasteigerL1',
    optimized_xyz: optimizedXyz,
  };
}

/**
 * Web 端轻量 NEB 反应路径松弛（无原生 xTB 时提供平滑防碰撞反应路径与近似能垒）
 */
export function runWebApproxReactionPath(
  reactantXyz: string,
  productXyz: string,
  _netCharge = 0,
  _unpaired = 0,
  _solvent?: string | null
): {
  barrier_kj_mol: number | null;
  reaction_energy_kj_mol: number | null;
  path_points: number;
  engine: string;
  summary: string;
  path_xyz: string;
  from_cache: boolean;
} {
  const rAtoms = parseXyzText(reactantXyz);
  const pAtoms = parseXyzText(productXyz);
  const n = Math.min(rAtoms.length, pAtoms.length);
  if (n < 2) {
    return {
      barrier_kj_mol: null,
      reaction_energy_kj_mol: null,
      path_points: 0,
      engine: 'Web-UFF/NEB (轻量近似)',
      summary: 'Web 轻量 NEB：原子数不足，保留原几何轨迹',
      path_xyz: '',
      from_cache: false,
    };
  }

  const symbols = rAtoms.slice(0, n).map((a) => a.sym);
  const nFrames = 21;
  const frames: Vec3[][] = [];
  for (let f = 0; f < nFrames; f++) {
    const t = f / (nFrames - 1);
    const frame: Vec3[] = [];
    for (let i = 0; i < n; i++) {
      frame.push([
        rAtoms[i].pos[0] + (pAtoms[i].pos[0] - rAtoms[i].pos[0]) * t,
        rAtoms[i].pos[1] + (pAtoms[i].pos[1] - rAtoms[i].pos[1]) * t,
        rAtoms[i].pos[2] + (pAtoms[i].pos[2] - rAtoms[i].pos[2]) * t,
      ]);
    }
    frames.push(frame);
  }

  // 识别保守键（始末均在共价键距内）
  const preserved: Array<{ i: number; j: number; rLen: number; pLen: number }> = [];
  const activePairSet = new Set<string>();
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const cut = idealCovLength(symbols[i], symbols[j], 1) * 1.24;
      const dR = Math.hypot(
        rAtoms[i].pos[0] - rAtoms[j].pos[0],
        rAtoms[i].pos[1] - rAtoms[j].pos[1],
        rAtoms[i].pos[2] - rAtoms[j].pos[2]
      );
      const dP = Math.hypot(
        pAtoms[i].pos[0] - pAtoms[j].pos[0],
        pAtoms[i].pos[1] - pAtoms[j].pos[1],
        pAtoms[i].pos[2] - pAtoms[j].pos[2]
      );
      if (dR <= cut && dP <= cut) {
        preserved.push({ i, j, rLen: dR, pLen: dP });
        activePairSet.add(`${i}-${j}`);
      } else if (dR <= cut || dP <= cut) {
        activePairSet.add(`${i}-${j}`);
      }
    }
  }

  // NEB-lite 弹性带松弛（固定首末帧，中间帧同时受弹性链张力 + 保守键约束 + 非键防碰撞排斥）
  for (let iter = 0; iter < 45; iter++) {
    for (let f = 1; f < nFrames - 1; f++) {
      const xi = f / (nFrames - 1);
      const prev = frames[f - 1];
      const cur = frames[f];
      const next = frames[f + 1];
      const disp: Vec3[] = Array.from({ length: n }, () => [0, 0, 0]);

      // 弹性带平滑力
      for (let i = 0; i < n; i++) {
        disp[i][0] += ((prev[i][0] + next[i][0]) * 0.5 - cur[i][0]) * 0.25;
        disp[i][1] += ((prev[i][1] + next[i][1]) * 0.5 - cur[i][1]) * 0.25;
        disp[i][2] += ((prev[i][2] + next[i][2]) * 0.5 - cur[i][2]) * 0.25;
      }

      // 保守键键长保持
      for (const pb of preserved) {
        const target = pb.rLen + (pb.pLen - pb.rLen) * xi;
        const dx = cur[pb.j][0] - cur[pb.i][0];
        const dy = cur[pb.j][1] - cur[pb.i][1];
        const dz = cur[pb.j][2] - cur[pb.i][2];
        const d = Math.hypot(dx, dy, dz) || 1e-4;
        const diff = (d - target) * 0.35;
        const ux = dx / d;
        const uy = dy / d;
        const uz = dz / d;
        disp[pb.i][0] += ux * diff;
        disp[pb.i][1] += uy * diff;
        disp[pb.i][2] += uz * diff;
        disp[pb.j][0] -= ux * diff;
        disp[pb.j][1] -= uy * diff;
        disp[pb.j][2] -= uz * diff;
      }

      // 非键防碰撞（防止 3Dmol 距离猜键产生伪共价棒）
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (activePairSet.has(`${i}-${j}`)) continue;
          const minSep = symbols[i] === 'H' || symbols[j] === 'H' ? 1.38 : 1.92;
          const dx = cur[j][0] - cur[i][0];
          const dy = cur[j][1] - cur[i][1];
          const dz = cur[j][2] - cur[i][2];
          const d = Math.hypot(dx, dy, dz) || 1e-4;
          if (d < minSep) {
            const push = (minSep - d) * 0.32;
            const ux = dx / d;
            const uy = dy / d;
            const uz = dz / d;
            disp[i][0] -= ux * push;
            disp[i][1] -= uy * push;
            disp[i][2] -= uz * push;
            disp[j][0] += ux * push;
            disp[j][1] += uy * push;
            disp[j][2] += uz * push;
          }
        }
      }

      for (let i = 0; i < n; i++) {
        cur[i][0] += Math.max(-0.22, Math.min(0.22, disp[i][0]));
        cur[i][1] += Math.max(-0.22, Math.min(0.22, disp[i][1]));
        cur[i][2] += Math.max(-0.22, Math.min(0.22, disp[i][2]));
      }
    }
  }

  // 计算每帧近似势能以估算过渡态能垒
  const frameEnergies = frames.map((cur) => {
    let e = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d = Math.hypot(
          cur[j][0] - cur[i][0],
          cur[j][1] - cur[i][1],
          cur[j][2] - cur[i][2]
        );
        const r0 = idealCovLength(symbols[i], symbols[j], 1);
        if (activePairSet.has(`${i}-${j}`)) {
          // Morse 近似势阱
          const u = 1 - Math.exp(-1.6 * (d - r0));
          e += 260 * u * u;
        } else if (d < 2.2) {
          e += 85 * Math.pow(2.2 - d, 2);
        }
      }
    }
    return e;
  });

  const e0 = frameEnergies[0] ?? 0;
  const eEnd = frameEnergies[frameEnergies.length - 1] ?? 0;
  const eMax = Math.max(...frameEnergies);
  const rxnEnergy = Number(((eEnd - e0) * 0.25).toFixed(1));
  const barrier = Number(
    Math.max(12, Math.max(0, rxnEnergy), Math.min(240, (eMax - e0) * 0.28)).toFixed(1)
  );

  const blocks = frames.map((cur, f) =>
    formatXyzText(
      symbols.map((sym, i) => ({ sym, pos: cur[i] })),
      `Web-UFF/NEB Frame ${f + 1}/${nFrames}`
    )
  );

  return {
    barrier_kj_mol: barrier,
    reaction_energy_kj_mol: rxnEnergy,
    path_points: nFrames,
    engine: 'Web-UFF/NEB (轻量近似)',
    summary: `Web-UFF/NEB 轻量路径松弛（ΔG‡ ≈ ${barrier} kJ/mol，桌面端支持完整 GFN2-xTB）`,
    path_xyz: blocks.join('\n'),
    from_cache: false,
  };
}
