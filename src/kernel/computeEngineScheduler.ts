/**
 * 计算引擎统一设置与化学指纹辅助模块
 * - 独立于反应推演设置，管理画布自动优化、手动优化引擎列表、多线程与硬件加速配置
 * - 化学指纹仅编码拓扑、电荷、自由基、隐式氢与有效溶剂，忽略画布坐标/缩放/选中状态
 */

import type { CanvasNode, ChemGraph } from './types';
import type { XtbRunOptions } from './kernelBridge';

export type ManualOptEngineId = 'xtb-gfn2' | 'xtb-gfnff';

export interface ManualOptEngineSpec {
  id: ManualOptEngineId;
  label: string;
  method: 'gfn2' | 'gfnff';
}

export const MANUAL_OPT_ENGINE_SPECS: ManualOptEngineSpec[] = [
  { id: 'xtb-gfn2', label: 'GFN2-xTB', method: 'gfn2' },
  { id: 'xtb-gfnff', label: 'GFN-FF', method: 'gfnff' },
];

export type NodeOptimizationStatus = 'unoptimized' | 'optimizing' | 'optimized';

export interface ComputeEngineSettings {
  autoOptimizeOnCanvasUpdate: boolean;
  /** 在 2D 编辑器中每完成一步几何/拓扑绘制立即执行保立体规范化（默认关；退出编辑器时仍始终强制规范化） */
  autoRegularizeOnEveryEdit: boolean;
  autoOptimizeMaxAtoms: number;
  /** 标记用户是否主动自定义过自动优化原子上限；旧版默认 50 自动平滑迁移至 100 */
  autoOptimizeMaxAtomsUserSet?: boolean;
  threadMode: 'smart' | 'manual';
  manualThreads: number;
  maxConcurrency: number;
  optTimeoutSecs: number;
  pathTimeoutSecs: number;
  trajectoryPathMode: 'auto' | 'fast-only';
  defaultMoleculeEnv: 'follow' | 'gas' | 'water';
  defaultTheoryLevel: 'gfn2' | 'gfnff';
  hardwareAccel: boolean;
  manualOptEngines: ManualOptEngineId[];
}

export const DEFAULT_COMPUTE_ENGINE_SETTINGS: ComputeEngineSettings = {
  autoOptimizeOnCanvasUpdate: true,
  autoRegularizeOnEveryEdit: false,
  autoOptimizeMaxAtoms: 100,
  threadMode: 'smart',
  manualThreads: 4,
  maxConcurrency: 2,
  optTimeoutSecs: 30,
  pathTimeoutSecs: 60,
  trajectoryPathMode: 'auto',
  defaultMoleculeEnv: 'follow',
  defaultTheoryLevel: 'gfn2',
  hardwareAccel: true,
  manualOptEngines: ['xtb-gfn2'],
};

export interface ComputeQueueProgress {
  active: boolean;
  kind: 'optimize' | 'fukui' | 'path';
  completed: number;
  total: number;
  activeNodeIds: string[];
}

export const IDLE_COMPUTE_PROGRESS: ComputeQueueProgress = {
  active: false,
  kind: 'optimize',
  completed: 0,
  total: 0,
  activeNodeIds: [],
};

export function sanitizeComputeEngineSettings(
  raw?: Partial<ComputeEngineSettings> | null
): ComputeEngineSettings {
  const d = DEFAULT_COMPUTE_ENGINE_SETTINGS;
  if (!raw || typeof raw !== 'object') return { ...d, manualOptEngines: [...d.manualOptEngines] };
  const validEngines = Array.isArray(raw.manualOptEngines)
    ? raw.manualOptEngines.filter(
        (e): e is ManualOptEngineId => e === 'xtb-gfn2' || e === 'xtb-gfnff'
      )
    : [...d.manualOptEngines];
  const rawMaxAtoms = Number(raw.autoOptimizeMaxAtoms ?? d.autoOptimizeMaxAtoms) || d.autoOptimizeMaxAtoms;
  const userSetMaxAtoms = Boolean(raw.autoOptimizeMaxAtomsUserSet);
  // 旧版默认自动优化上限为 50（会跳过 C60=60 与胆固醇=74）；若用户未手动定制过该值，平滑升级至 100
  const migratedMaxAtoms = !userSetMaxAtoms && rawMaxAtoms <= 50 ? d.autoOptimizeMaxAtoms : rawMaxAtoms;
  return {
    autoOptimizeOnCanvasUpdate:
      typeof raw.autoOptimizeOnCanvasUpdate === 'boolean'
        ? raw.autoOptimizeOnCanvasUpdate
        : d.autoOptimizeOnCanvasUpdate,
    autoRegularizeOnEveryEdit:
      typeof raw.autoRegularizeOnEveryEdit === 'boolean'
        ? raw.autoRegularizeOnEveryEdit
        : d.autoRegularizeOnEveryEdit,
    autoOptimizeMaxAtoms: Math.min(300, Math.max(5, Math.round(migratedMaxAtoms))),
    autoOptimizeMaxAtomsUserSet: userSetMaxAtoms,
    threadMode: raw.threadMode === 'manual' ? 'manual' : 'smart',
    manualThreads: Math.min(
      64,
      Math.max(1, Math.round(Number(raw.manualThreads ?? d.manualThreads) || d.manualThreads))
    ),
    maxConcurrency: Math.min(
      8,
      Math.max(1, Math.round(Number(raw.maxConcurrency ?? d.maxConcurrency) || d.maxConcurrency))
    ),
    optTimeoutSecs: Math.min(
      300,
      Math.max(5, Math.round(Number(raw.optTimeoutSecs ?? d.optTimeoutSecs) || d.optTimeoutSecs))
    ),
    pathTimeoutSecs: Math.min(
      300,
      Math.max(10, Math.round(Number(raw.pathTimeoutSecs ?? d.pathTimeoutSecs) || d.pathTimeoutSecs))
    ),
    trajectoryPathMode: raw.trajectoryPathMode === 'fast-only' ? 'fast-only' : 'auto',
    defaultMoleculeEnv:
      raw.defaultMoleculeEnv === 'gas' || raw.defaultMoleculeEnv === 'water'
        ? raw.defaultMoleculeEnv
        : 'follow',
    defaultTheoryLevel: raw.defaultTheoryLevel === 'gfnff' ? 'gfnff' : 'gfn2',
    hardwareAccel:
      typeof raw.hardwareAccel === 'boolean' ? raw.hardwareAccel : d.hardwareAccel,
    manualOptEngines: validEngines.length > 0 ? validEngines : ['xtb-gfn2'],
  };
}

export function resolveEffectiveMoleculeSolvent(
  settings: ComputeEngineSettings,
  canvasSolvent?: string | null
): string | null {
  if (settings.defaultMoleculeEnv === 'gas') return null;
  if (settings.defaultMoleculeEnv === 'water') return 'water';
  const s = (canvasSolvent || '').trim().toLowerCase();
  if (!s || s === 'neat' || s === 'gas' || s === 'vacuum') return null;
  const map: Record<string, string> = {
    water: 'water',
    h2o: 'water',
    methanol: 'methanol',
    meoh: 'methanol',
    ethanol: 'ethanol',
    etoh: 'ethanol',
    thf: 'thf',
    dmf: 'dmf',
    dmso: 'dmso',
    ch2cl2: 'ch2cl2',
    dcm: 'ch2cl2',
    chcl3: 'chcl3',
    toluene: 'toluene',
    acetonitrile: 'acetonitrile',
    mecn: 'acetonitrile',
    acetone: 'acetone',
    ether: 'ether',
    hexane: 'hexane',
    benzene: 'benzene',
  };
  return map[s] ?? null;
}

export function estimateTotalAtomCount(graph: ChemGraph): number {
  let count = graph.atoms.length;
  for (const a of graph.atoms) {
    count += Math.max(0, a.implicit_h || 0);
  }
  return count;
}

/** 编码化学结构、立体构型（楔/虚线与双键顺反相对方位）与计算条件，忽略画布平移/缩放/选中状态 */
export function computeGraphChemFingerprint(
  graph: ChemGraph,
  solvent: string | null,
  method: 'gfn2' | 'gfnff'
): string {
  const atomsPart = graph.atoms
    .map((a) => `${a.id}:${a.atomic_num}:${a.formal_charge}:${a.radical_electrons}:${a.implicit_h}`)
    .join(',');
  const atomPos = new Map(graph.atoms.map((a) => [a.id, a.pos_2d]));
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const bondsPart = graph.bonds
    .map((b) => {
      const u = Math.min(b.from, b.to);
      const v = Math.max(b.from, b.to);
      const st =
        b.stereo === 'Wedge' || b.stereo === 'Dash'
          ? `:${b.stereo}@${b.from}>${b.to}`
          : '';
      let ez = '';
      if (b.order === 2) {
        const pu = atomPos.get(u);
        const pv = atomPos.get(v);
        if (pu && pv) {
          const dx = pv[0] - pu[0];
          const dy = pv[1] - pu[1];
          const uNbrs = (adj.get(u) ?? []).filter((x) => x !== v).sort((a, c) => a - c);
          const vNbrs = (adj.get(v) ?? []).filter((x) => x !== u).sort((a, c) => a - c);
          if (uNbrs.length > 0 && vNbrs.length > 0) {
            const sideOf = (anchor: [number, number], nbId: number): number => {
              const p = atomPos.get(nbId);
              if (!p) return 0;
              const cross = dx * (p[1] - anchor[1]) - dy * (p[0] - anchor[0]);
              return Math.abs(cross) < 1e-3 ? 0 : cross > 0 ? 1 : -1;
            };
            const su = sideOf(pu, uNbrs[0]);
            const sv = sideOf(pv, vNbrs[0]);
            if (su !== 0 && sv !== 0) {
              ez = su === sv ? ':cis' : ':trans';
            }
          }
        }
      }
      return `${u}-${v}:${b.order}${st}${ez}`;
    })
    .sort()
    .join(',');
  return `${atomsPart}|${bondsPart}|s=${solvent ?? 'gas'}|m=${method}`;
}

export function hasValidFukuiData(graph: ChemGraph): boolean {
  const n = graph.atoms.length;
  if (n === 0) return false;
  const fn = graph.overlays?.fukui_nucleophilic;
  const fe = graph.overlays?.fukui_electrophilic;
  if (!Array.isArray(fn) || !Array.isArray(fe) || fn.length < n || fe.length < n) {
    return false;
  }
  return fn.some((v) => Math.abs(v) > 1e-4) || fe.some((v) => Math.abs(v) > 1e-4);
}

export function isNodeAlreadyOptimized(node: CanvasNode): boolean {
  const n = node.graph.atoms.length;
  if (n === 0) return false;
  if (node.graph.overlays?.charge_source === 'XtbL3') return true;
  return false;
}

export function buildXtbRunOptions(
  settings: ComputeEngineSettings,
  kind: 'opt' | 'path',
  activeConcurrency: number,
  methodOverride?: 'gfn2' | 'gfnff'
): XtbRunOptions {
  return {
    threadMode: settings.threadMode,
    threads: settings.manualThreads,
    maxConcurrency: settings.maxConcurrency,
    timeoutSecs: kind === 'path' ? settings.pathTimeoutSecs : settings.optTimeoutSecs,
    method: methodOverride ?? settings.defaultTheoryLevel,
    activeConcurrency: Math.max(1, activeConcurrency),
  };
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
