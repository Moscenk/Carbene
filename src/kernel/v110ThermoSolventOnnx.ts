/**
 * Carbene v1.1.0 端侧真实 ONNX 热力学 & 溶剂结合能推理客户端
 *
 * - thermo_dgf_gnn.onnx (26 KB, opset 15): 32 维无机元素组成特征 -> [Hf_298(kJ/mol), S_298(J/mol·K), Cp_298(J/mol·K)]
 * - solvent_bind_gnn.onnx (7 KB, opset 15): 12 维溶质-溶剂对特征 -> [ΔE_bind(kJ/mol), conflict_prob]
 *
 * 复用现有 public/models/ 与 public/ort/ 静态资源，首次加载后完全离线端侧推理。
 */

import type { ChemGraph } from './types';

const ATOMIC_Z: Record<string, number> = {
  H: 1, He: 2, Li: 3, Be: 4, B: 5, C: 6, N: 7, O: 8, F: 9, Ne: 10,
  Na: 11, Mg: 12, Al: 13, Si: 14, P: 15, S: 16, Cl: 17, Ar: 18,
  K: 19, Ca: 20, Sc: 21, Ti: 22, V: 23, Cr: 24, Mn: 25, Fe: 26,
  Co: 27, Ni: 28, Cu: 29, Zn: 30, Ga: 31, Ge: 32, As: 33, Se: 34,
  Br: 35, Kr: 36, Rb: 37, Sr: 38, Y: 39, Zr: 40, Nb: 41, Mo: 42,
  Ru: 44, Rh: 45, Pd: 46, Ag: 47, Cd: 48, In: 49, Sn: 50, Sb: 51,
  Te: 52, I: 53, Xe: 54, Cs: 55, Ba: 56, La: 57, Ce: 58, Hf: 72,
  Ta: 73, W: 74, Re: 75, Os: 76, Ir: 77, Pt: 78, Au: 79, Hg: 80,
  Tl: 81, Pb: 82, Bi: 83, Th: 90, U: 92,
};

const PAULING_EN: Record<string, number> = {
  H: 2.20, Li: 0.98, Be: 1.57, B: 2.04, C: 2.55, N: 3.04, O: 3.44, F: 3.98,
  Na: 0.93, Mg: 1.31, Al: 1.61, Si: 1.90, P: 2.19, S: 2.58, Cl: 3.16,
  K: 0.82, Ca: 1.00, Ti: 1.54, V: 1.63, Cr: 1.66, Mn: 1.55, Fe: 1.83,
  Co: 1.88, Ni: 1.91, Cu: 1.90, Zn: 1.65, Ga: 1.81, Ge: 2.01, As: 2.18,
  Se: 2.55, Br: 2.96, Rb: 0.82, Sr: 0.95, Zr: 1.33, Mo: 2.16, Ru: 2.20,
  Rh: 2.28, Pd: 2.20, Ag: 1.93, Cd: 1.69, In: 1.78, Sn: 1.96, Sb: 2.05,
  Te: 2.10, I: 2.66, Xe: 2.60, Cs: 0.79, Ba: 0.89, La: 1.10, Ce: 1.12,
  Hf: 1.30, Ta: 1.50, W: 2.36, Re: 1.90, Os: 2.20, Ir: 2.20, Pt: 2.28,
  Au: 2.54, Hg: 2.00, Tl: 1.62, Pb: 2.33, Bi: 2.02, Th: 1.30, U: 1.38,
};

const ALKALI = new Set(['Li', 'Na', 'K', 'Rb', 'Cs']);
const ALKALINE_EARTH = new Set(['Be', 'Mg', 'Ca', 'Sr', 'Ba']);
const HALOGENS = new Set(['F', 'Cl', 'Br', 'I']);
const CHALCOGENS = new Set(['O', 'S', 'Se', 'Te']);
const PNICTOGENS = new Set(['N', 'P', 'As', 'Sb', 'Bi']);
const PRECIOUS_NOBLE = new Set(['Ru', 'Rh', 'Pd', 'Ag', 'Os', 'Ir', 'Pt', 'Au', 'He', 'Ne', 'Ar', 'Kr', 'Xe']);

const SOLVENT_PROPS: Record<string, [number, number, number, number]> = {
  dmso: [29.8, 19.3, 0, 1],
  dmf: [26.6, 16.0, 0, 1],
  water: [18.0, 54.8, 1, 1],
  ethanol: [19.0, 37.9, 1, 1],
  methanol: [19.0, 41.3, 1, 1],
  thf: [20.0, 8.0, 0, 0],
  mecn: [14.1, 18.9, 0, 0],
  acetonitrile: [14.1, 18.9, 0, 0],
  dcm: [1.0, 20.4, 0, 0],
  toluene: [0.1, 3.3, 0, 0],
  hexane: [0.0, 0.0, 0, 0],
  neat: [0.0, 0.0, 0, 0],
};

function parseFormulaSimple(formula: string): Record<string, number> {
  const out: Record<string, number> = {};
  const re = /([A-Z][a-z]?)(\d*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(formula)) !== null) {
    out[m[1]] = (out[m[1]] ?? 0) + (m[2] ? parseInt(m[2], 10) : 1);
  }
  return out;
}

export function featurizeFormula32(formula: string, isGas: boolean): Float32Array {
  const elems = parseFormulaSimple(formula);
  let totalAtoms = 0;
  let zSum = 0;
  let zMax = 0;
  const enVals: number[] = [];
  for (const [el, cnt] of Object.entries(elems)) {
    totalAtoms += cnt;
    const z = ATOMIC_Z[el] ?? 20;
    zSum += z * cnt;
    if (z > zMax) zMax = z;
    enVals.push(PAULING_EN[el] ?? 1.8);
  }
  totalAtoms = Math.max(1, totalAtoms);
  const nDistinct = Object.keys(elems).length;
  let enSum = 0;
  for (const [el, cnt] of Object.entries(elems)) {
    enSum += (PAULING_EN[el] ?? 1.8) * cnt;
  }
  const enMean = enSum / totalAtoms;
  const enSpan = enVals.length >= 2 ? Math.max(...enVals) - Math.min(...enVals) : 0;
  const c = (s: string) => elems[s] ?? 0;
  const sumSet = (st: Set<string>) =>
    Object.entries(elems).reduce((acc, [e, cnt]) => acc + (st.has(e) ? cnt : 0), 0);
  const tmCnt = Object.entries(elems).reduce((acc, [e, cnt]) => {
    const z = ATOMIC_Z[e] ?? 0;
    const isTm = (z >= 21 && z <= 30) || (z >= 39 && z <= 48) || (z >= 72 && z <= 80);
    return acc + (isTm ? cnt : 0);
  }, 0);

  return new Float32Array([
    totalAtoms / 20.0,
    Math.log1p(totalAtoms),
    nDistinct / 6.0,
    isGas ? 1.0 : 0.0,
    zSum / totalAtoms / 50.0,
    zMax / 92.0,
    enMean / 4.0,
    enSpan / 3.5,
    c('H') / 10.0,
    c('C') / 10.0,
    c('N') / 10.0,
    c('O') / 10.0,
    c('F') / 10.0,
    c('Cl') / 10.0,
    c('Br') / 10.0,
    c('I') / 10.0,
    c('S') / 10.0,
    c('P') / 6.0,
    c('Si') / 6.0,
    c('B') / 6.0,
    c('Al') / 6.0,
    c('As') / 6.0,
    c('Sb') / 6.0,
    c('Se') / 6.0,
    c('Te') / 6.0,
    sumSet(ALKALI) / 6.0,
    sumSet(ALKALINE_EARTH) / 6.0,
    sumSet(HALOGENS) / 10.0,
    sumSet(CHALCOGENS) / 10.0,
    sumSet(PNICTOGENS) / 6.0,
    tmCnt / 6.0,
    sumSet(PRECIOUS_NOBLE) / 4.0,
  ]);
}

export function featurizeSoluteSolvent12(graph: ChemGraph, solvent: string, tempK = 298.15): Float32Array {
  const atoms = graph.atoms ?? [];
  const bonds = graph.bonds ?? [];
  const haloZ = new Set([9, 17, 35, 53]);
  const lewisZ = new Set([5, 13, 14, 15, 16, 22, 26, 31, 32, 33, 50, 51]);

  let maxHalo = 0;
  let maxOxo = 0;
  let maxBo = 0;
  let isLewis = 0;
  let isShielded = 0;
  let isAcyl = 0;
  let maxQ = 0;

  const qList = graph.overlays?.partial_charges ?? [];
  for (const q of qList) {
    if (Number.isFinite(q) && q > maxQ) maxQ = q;
  }

  for (const a of atoms) {
    const inc = bonds.filter((b) => b.from === a.id || b.to === a.id);
    let haloCnt = 0;
    let oxoCnt = 0;
    let boSum = 0;
    for (const b of inc) {
      boSum += b.order;
      const otherId = b.from === a.id ? b.to : b.from;
      const nb = atoms.find((x) => x.id === otherId);
      if (!nb) continue;
      if (haloZ.has(nb.atomic_num)) haloCnt++;
      if (nb.atomic_num === 8 && b.order === 2) oxoCnt++;
    }
    if (haloCnt > maxHalo) maxHalo = haloCnt;
    if (oxoCnt > maxOxo) maxOxo = oxoCnt;
    if (boSum > maxBo) maxBo = boSum;
    if (lewisZ.has(a.atomic_num) && haloCnt >= 3) {
      isLewis = 1;
      if (a.atomic_num === 16 && haloCnt === 6 && boSum === 6) {
        isShielded = 1;
      }
    }
    if (a.atomic_num === 6 && oxoCnt >= 1 && haloCnt >= 1) {
      isAcyl = 1;
    }
  }

  const solvKey = (solvent || 'neat').toLowerCase().trim();
  const [dn, an, protic, nuc] = SOLVENT_PROPS[solvKey] ?? [10.0, 15.0, 0, 0];

  return new Float32Array([
    maxHalo / 6.0,
    maxOxo / 3.0,
    maxBo / 6.0,
    isLewis,
    isShielded,
    isAcyl,
    Math.min(1.0, Math.max(0.0, maxQ)),
    dn / 30.0,
    an / 60.0,
    protic,
    nuc,
    tempK / 300.0,
  ]);
}

type OrtSession = {
  run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array }>>;
};
type OrtModule = {
  env: { wasm: { wasmPaths?: string; numThreads?: number } };
  InferenceSession: { create: (buf: Uint8Array, opts?: unknown) => Promise<OrtSession> };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown;
};

let ortPromise: Promise<OrtModule | null> | null = null;
const sessionCache = new Map<string, Promise<OrtSession | null>>();

async function getOrt(): Promise<OrtModule | null> {
  if (!ortPromise) {
    ortPromise = (async () => {
      try {
        // 仅使用 CPU WASM 后端：选 onnxruntime-web/wasm 子入口，避免把 28 MiB 的 JSEP 版 WASM 打进前端包（Cloudflare Pages 单文件上限 25 MiB）
        const ort = (await import('onnxruntime-web/wasm')) as unknown as OrtModule;
        if (typeof window !== 'undefined') {
          const base = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL || './';
          const normBase = base.endsWith('/') ? base : `${base}/`;
          ort.env.wasm.wasmPaths = `${normBase}ort/`;
          ort.env.wasm.numThreads = 1;
        }
        return ort;
      } catch {
        return null;
      }
    })();
  }
  return ortPromise;
}

async function loadModelBytes(filename: string): Promise<Uint8Array | null> {
  try {
    const proc = (globalThis as { process?: { versions?: { node?: string }; cwd?: () => string } }).process;
    const isNode = Boolean(proc?.versions?.node) && typeof window === 'undefined';
    if (isNode && proc?.cwd) {
      const fsMod = (await import(/* @vite-ignore */ 'node:' + 'fs')) as {
        existsSync: (p: string) => boolean;
        readFileSync: (p: string) => Uint8Array;
      };
      const pathMod = (await import(/* @vite-ignore */ 'node:' + 'path')) as {
        resolve: (...segs: string[]) => string;
      };
      const p = pathMod.resolve(proc.cwd(), 'public', 'models', filename);
      if (fsMod.existsSync(p)) return new Uint8Array(fsMod.readFileSync(p));
      return null;
    }
    if (typeof fetch === 'function') {
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL || './';
      const normBase = base.endsWith('/') ? base : `${base}/`;
      const res = await fetch(`${normBase}models/${filename}`);
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    }
  } catch {
    // ignore
  }
  return null;
}

async function getSession(filename: string): Promise<OrtSession | null> {
  const existing = sessionCache.get(filename);
  if (existing) return existing;
  const p = (async () => {
    const ort = await getOrt();
    if (!ort) return null;
    const bytes = await loadModelBytes(filename);
    if (!bytes) return null;
    try {
      return await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    } catch {
      return null;
    }
  })();
  sessionCache.set(filename, p);
  return p;
}

export async function runThermoDgfOnnx(
  formulaAscii: string,
  phase: 'gas' | 'condensed' = 'condensed'
): Promise<{ hf298Kj: number; s298J: number; cp298J: number; confidence: number; modelName: string } | null> {
  const ort = await getOrt();
  const sess = await getSession('thermo_dgf_gnn.onnx');
  if (!ort || !sess) return null;
  try {
    const feat = featurizeFormula32(formulaAscii, phase === 'gas');
    const tensor = new ort.Tensor('float32', feat, [1, 32]);
    const out = await sess.run({ elem_features: tensor });
    const data = out.thermo_out?.data;
    if (!data || data.length < 3) return null;
    return {
      hf298Kj: Math.round(data[0] * 10) / 10,
      s298J: Math.max(15, Math.round(data[1] * 10) / 10),
      cp298J: Math.max(20, Math.round(data[2] * 10) / 10),
      confidence: 0.82,
      modelName: 'thermo_dgf_gnn.onnx (v1.1.0)',
    };
  } catch {
    return null;
  }
}

export async function runSolventBindOnnx(
  graph: ChemGraph,
  solvent: string,
  tempK = 298.15
): Promise<{
  bindingEnergyKjMol: number;
  conflictSeverity: 'none' | 'mild_coordination' | 'fatal_decomposition';
  confidence: number;
  modelName: string;
} | null> {
  const ort = await getOrt();
  const sess = await getSession('solvent_bind_gnn.onnx');
  if (!ort || !sess) return null;
  try {
    const feat = featurizeSoluteSolvent12(graph, solvent, tempK);
    const tensor = new ort.Tensor('float32', feat, [1, 12]);
    const out = await sess.run({ pair_features: tensor });
    const data = out.bind_out?.data;
    if (!data || data.length < 2) return null;
    const ebind = Math.round(data[0] * 10) / 10;
    const prob = Math.max(0, Math.min(1, data[1]));
    const conflictSeverity: 'none' | 'mild_coordination' | 'fatal_decomposition' =
      prob >= 0.7 ? 'fatal_decomposition' : prob >= 0.3 ? 'mild_coordination' : 'none';
    return {
      bindingEnergyKjMol: ebind,
      conflictSeverity,
      confidence: Math.round(prob * 1000) / 1000,
      modelName: 'solvent_bind_gnn.onnx (v1.1.0)',
    };
  } catch {
    return null;
  }
}
