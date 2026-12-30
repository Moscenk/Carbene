import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { runWebApproxReactionPath, runWebApproxRefine } from '../webXtbApprox';
import type { ChemGraph, EngineCapabilities, XtbResult } from '../types';
import { isTauriRuntime } from './shared';

export async function downloadXtbBinary(
  mirrorPrefix?: string
): Promise<EngineCapabilities['xtb']> {
  if (!isTauriRuntime()) {
    throw new Error('GFN2-xTB 仅支持在 Tauri 桌面端下载与运行');
  }
  return invoke<EngineCapabilities['xtb']>('download_xtb_binary_cmd', {
    mirrorPrefix: mirrorPrefix || null,
  });
}

export interface XtbRunOptions {
  threadMode?: 'smart' | 'manual';
  threads?: number;
  maxConcurrency?: number;
  timeoutSecs?: number;
  method?: 'gfn2' | 'gfnff';
  activeConcurrency?: number;
}

export interface ComputeCacheStats {
  totalBytes: number;
  optEntries: number;
  pathEntries: number;
}

export interface ComputeHardwareInfo {
  logicalCores: number;
  physicalCores: number;
  dmlSupported: boolean;
  hardwareAccelEnabled: boolean;
  activeOnnxDevice: string;
}

export async function runXtbRefine(
  graph: ChemGraph,
  customPath?: string,
  xyzOverride?: string | null,
  solvent?: string | null,
  jobKey?: string | null,
  options?: XtbRunOptions | null
): Promise<XtbResult> {
  if (!isTauriRuntime()) {
    return runWebApproxRefine(graph, xyzOverride, solvent);
  }
  return invoke<XtbResult>('run_xtb_refine', {
    graph,
    customPath: customPath || null,
    xyzOverride: xyzOverride || null,
    solvent: solvent?.trim() ? solvent.trim() : null,
    jobKey: jobKey || null,
    options: options || null,
  });
}

export interface FukuiReactionCandidate {
  label: string;
  reaction_type: string;
  fukui_score: number;
  nu_atom_id: number;
  el_atom_id: number;
  reactant_supergraph: ChemGraph;
  product_supergraph: ChemGraph;
  product_fragments: ChemGraph[];
  product_smiles: string;
  arrows: Array<{
    electrons: number;
    source: Record<string, unknown>;
    target: Record<string, unknown>;
  }>;
}

export interface AlignedComplexXyz {
  reactant_xyz: string;
  product_xyz: string;
  net_charge: number;
  unpaired: number;
  nu_el_distance_angstrom: number;
}

export interface XtbPathResult {
  barrier_kj_mol: number | null;
  reaction_energy_kj_mol: number | null;
  path_points: number;
  engine: string;
  summary: string;
  path_xyz?: string;
  from_cache?: boolean;
}

export interface XtbPathProgressEvent {
  stage: string;
  step: number;
  total_steps: number;
  percent: number;
  message: string;
}

/** 订阅桌面端 GFN2-xTB --path 实时进度事件（非 Tauri 环境返回空取消函数） */
export async function listenXtbPathProgress(
  handler: (ev: XtbPathProgressEvent) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<XtbPathProgressEvent>('xtb-path-progress', (event) => {
    handler(event.payload);
  });
  return () => {
    unlisten();
  };
}

export async function enumerateFukuiCandidates(
  reactants: ChemGraph[],
  fukuiMinus: number[][],
  fukuiPlus: number[][],
  maxCandidates = 6
): Promise<FukuiReactionCandidate[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<FukuiReactionCandidate[]>('chem_enumerate_fukui_candidates', {
    reactants,
    fukuiMinus,
    fukuiPlus,
    maxCandidates,
  });
}

export async function buildAlignedComplexXyz(
  reactantSupergraph: ChemGraph,
  productSupergraph: ChemGraph,
  nuAtomId: number,
  elAtomId: number
): Promise<AlignedComplexXyz> {
  if (!isTauriRuntime()) {
    throw new Error('双分子复合物 3D 对齐与 UFF 预松弛仅在 Tauri 桌面端可用');
  }
  return invoke<AlignedComplexXyz>('chem_build_aligned_complex_xyz', {
    reactantSupergraph,
    productSupergraph,
    nuAtomId,
    elAtomId,
  });
}

export async function runXtbReactionPath(
  reactantXyz: string,
  productXyz: string,
  netCharge: number,
  unpaired: number,
  solvent?: string | null,
  customPath?: string,
  options?: XtbRunOptions | null
): Promise<XtbPathResult> {
  if (!isTauriRuntime()) {
    return runWebApproxReactionPath(reactantXyz, productXyz, netCharge, unpaired, solvent);
  }
  return invoke<XtbPathResult>('run_xtb_reaction_path', {
    reactantXyz,
    productXyz,
    netCharge,
    unpaired,
    solvent: solvent?.trim() ? solvent.trim() : null,
    customPath: customPath || null,
    options: options || null,
  });
}

export async function cancelL3Compute(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('cancel_l3_compute');
  }
}

export async function cancelScopedXtbCompute(jobKey: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('cancel_scoped_xtb_compute', { jobKey });
  }
}

export async function getComputeCacheStats(): Promise<ComputeCacheStats> {
  if (!isTauriRuntime()) {
    return { totalBytes: 0, optEntries: 0, pathEntries: 0 };
  }
  return invoke<ComputeCacheStats>('get_compute_cache_stats_cmd');
}

export async function clearComputeCache(): Promise<ComputeCacheStats> {
  if (!isTauriRuntime()) {
    return { totalBytes: 0, optEntries: 0, pathEntries: 0 };
  }
  return invoke<ComputeCacheStats>('clear_compute_cache_cmd');
}

export async function getComputeHardwareInfo(): Promise<ComputeHardwareInfo> {
  if (!isTauriRuntime()) {
    const logical = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    return {
      logicalCores: logical,
      physicalCores: Math.max(2, Math.floor(logical / 2)),
      dmlSupported: false,
      hardwareAccelEnabled: false,
      activeOnnxDevice: 'CPU',
    };
  }
  return invoke<ComputeHardwareInfo>('get_compute_hardware_info_cmd');
}

export async function setHardwareAccel(enabled: boolean): Promise<ComputeHardwareInfo> {
  if (!isTauriRuntime()) {
    return getComputeHardwareInfo();
  }
  return invoke<ComputeHardwareInfo>('set_hardware_accel_cmd', { enabled });
}

