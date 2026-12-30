import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getWebGraphEditModelStatus, predictGraphEditWebOnnx } from '../webGraphEditOnnx';
import {
  getWebOnnxSuiteStatus,
  predictWebBarrier,
  predictWebPhyschem,
  predictWebReactivity,
  predictWebRetroEdit,
  predictWebSpectra,
  predictWebSuiteModel,
} from '../webOnnxSuite';
import type { ChemGraph } from '../types';
import { isTauriRuntime } from './shared';

export interface ReactionModelStatus {
  installed: boolean;
  modelId: string;
  modelDir: string;
  pythonAvailable: boolean;
  pythonPath: string | null;
  depsOk?: boolean;
  /** ONNX INT8 路径可用（仅需 onnxruntime + tokenizers/transformers，无需 torch） */
  onnxReady?: boolean;
  missingDeps?: string[];
  scriptFound: boolean;
  scriptPath: string | null;
  message: string;
}

/** 统一判定 ReactionT5v2 是否具备本地离线推理就绪条件（兼容 ONNX INT8 与 PyTorch 双路径） */
export function isReactionModelReady(status: ReactionModelStatus | null | undefined): boolean {
  if (!status) return false;
  return Boolean(
    status.installed &&
      status.pythonAvailable &&
      status.scriptFound &&
      (status.depsOk || status.onnxReady)
  );
}

export interface ReactionCandidate {
  smiles: string;
  score: number;
}

export interface ReactionPredictionResult {
  modelId: string;
  reactantSmiles: string;
  reagentSmiles: string;
  candidates: ReactionCandidate[];
  elapsedMs: number;
}


export async function getReactionModelStatus(
  customModelDir?: string,
  customPython?: string
): Promise<ReactionModelStatus> {
  if (isTauriRuntime()) {
    return invoke<ReactionModelStatus>('get_reaction_model_status', {
      customModelDir: customModelDir || null,
      customPython: customPython || null,
    });
  }
  return {
    installed: false,
    modelId: 'sagawa/ReactionT5v2-forward',
    modelDir: '仅桌面端支持本地开源模型权重',
    pythonAvailable: false,
    pythonPath: null,
    depsOk: false,
    missingDeps: ['torch', 'transformers', 'sentencepiece'],
    scriptFound: false,
    scriptPath: null,
    message: '离线反应预测需在桌面端（Tauri）运行本地 Python Sidecar',
  };
}

export async function installReactionDeps(
  customModelDir?: string,
  customPython?: string,
  pipMirror?: string
): Promise<ReactionModelStatus> {
  if (!isTauriRuntime()) {
    throw new Error('Python 依赖安装仅在桌面端可用');
  }
  return invoke<ReactionModelStatus>('install_reaction_deps_cmd', {
    customModelDir: customModelDir || null,
    customPython: customPython || null,
    pipMirror: pipMirror || null,
  });
}

export async function downloadReactionModel(
  customModelDir?: string,
  customPython?: string,
  hfEndpoint?: string
): Promise<ReactionModelStatus> {
  if (!isTauriRuntime()) {
    throw new Error('离线模型下载仅在桌面端可用');
  }
  return invoke<ReactionModelStatus>('download_reaction_model', {
    customModelDir: customModelDir || null,
    customPython: customPython || null,
    hfEndpoint: hfEndpoint || null,
  });
}

/**
 * 下载预量化的 INT8 ONNX 模型包（192 MB）。
 *
 * 相比下载 PyTorch 权重（758 MB）再本地导出，这条路：
 *  - 体积小 4 倍
 *  - 只依赖 onnxruntime（约 45 MB），不需要 torch/transformers（约 1.7 GB）
 *  - 解压即用，不需要 Python 参与推理
 *
 * mirrorPrefix 可填 GitHub 加速前缀（如 https://ghfast.top），留空用官方地址。
 */
export type DownloadProgressEvent = {
  component: string;
  downloaded: number;
  total: number;
  phase: 'downloading' | 'extracting' | 'done' | 'error';
  error?: string | null;
};

/**
 * 订阅下载进度事件（xTB / T5 INT8 共用）。
 * 返回取消订阅函数；非 Tauri 环境返回空函数。
 */
export function onDownloadProgress(
  handler: (e: DownloadProgressEvent) => void
): () => void {
  if (!isTauriRuntime()) return () => {};
  let unlisten: UnlistenFn | null = null;
  let cancelled = false;
  void listen<DownloadProgressEvent>('download-progress', (event) => {
    handler(event.payload);
  }).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    if (unlisten) unlisten();
  };
}

export async function downloadInt8Model(
  customModelDir?: string,
  mirrorPrefix?: string
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error('INT8 模型下载需要桌面端环境');
  }
  return invoke<string>('download_int8_model', {
    customModelDir: customModelDir || null,
    mirrorPrefix: mirrorPrefix || null,
  });
}

/**
 * 把本地 ReactionT5 模型导出为 ONNX INT8，用于 CPU 快速推理。
 * 实测：体积 758 MB → 192 MB，单次 1.91 s → 0.33 s，Top-1 输出一致。
 */
export async function exportReactionModelOnnx(
  customModelDir?: string,
  customPython?: string
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error('ONNX 导出需要桌面端环境（Web 版请使用在线预测）');
  }
  return invoke<string>('export_reaction_model_onnx', {
    customModelDir: customModelDir || null,
    customPython: customPython || null,
  });
}

export async function predictReactionOffline(
  reactantSmiles: string,
  reagentSmiles: string,
  topK = 5,
  customModelDir?: string,
  customPython?: string
): Promise<ReactionPredictionResult> {
  if (!isTauriRuntime()) {
    throw new Error('纯离线反应预测需在桌面端运行');
  }
  return invoke<ReactionPredictionResult>('predict_reaction_offline', {
    reactantSmiles,
    reagentSmiles,
    topK,
    customModelDir: customModelDir || null,
    customPython: customPython || null,
  });
}

export interface OrcaEngineStatus {
  available: boolean;
  binaryPath: string | null;
  message: string;
}

export interface QuantumCubeFreqResult {
  engine: string;
  optimizedCoords3d: Array<[number, number, number]>;
  totalEnergyHartree: number | null;
  cubeFileName: string | null;
  cubeContent: string | null;
  cubeBlobId?: string | null;
  cubeSizeBytes?: number | null;
  vibrationOutputText: string | null;
  summary: string;
}

/** 通过 Tauri v2 原生二进制 IPC (tauri::ipc::Response -> ArrayBuffer) 零 JSON 拷贝拉取大体积 .cube 文件 */
export async function fetchCubeBlobBinary(blobId: string): Promise<ArrayBuffer> {
  if (!isTauriRuntime()) {
    throw new Error('二进制 .cube IPC 仅在 Tauri 桌面端可用');
  }
  return invoke<ArrayBuffer>('fetch_cube_blob', { blobId });
}

export async function fetchCubeBlobText(blobId: string): Promise<string> {
  const buf = await fetchCubeBlobBinary(blobId);
  return new TextDecoder('utf-8').decode(buf);
}

export interface IupacSidecarStatus {
  opsinAvailable: boolean;
  stoutAvailable: boolean;
  opsinPath: string | null;
  stoutModelDir: string | null;
  message: string;
}

export interface IupacSidecarResult {
  ok: boolean;
  output: string | null;
  engine: string;
  error: string | null;
}

export async function getOrcaStatus(customPath?: string): Promise<OrcaEngineStatus> {
  if (!isTauriRuntime()) {
    return {
      available: false,
      binaryPath: null,
      message: '浏览器预览模式：请在 Tauri 桌面端连接本机 ORCA',
    };
  }
  return invoke<OrcaEngineStatus>('get_orca_status', { customPath: customPath || null });
}

export async function runXtbFreqCube(
  graph: ChemGraph,
  customPath?: string,
  xyzOverride?: string | null
): Promise<QuantumCubeFreqResult> {
  if (!isTauriRuntime()) {
    throw new Error('xTB --ohess 频率与轨道计算仅在 Tauri 桌面端可用（浏览器端可直接拖入 g98.out / .cube 或使用近似振动预览）');
  }
  return invoke<QuantumCubeFreqResult>('run_xtb_freq_cube', {
    graph,
    customPath: customPath || null,
    xyzOverride: xyzOverride || null,
  });
}

export async function runOrcaJob(
  graph: ChemGraph,
  methodLine?: string,
  customPath?: string,
  xyzOverride?: string | null
): Promise<QuantumCubeFreqResult> {
  if (!isTauriRuntime()) {
    throw new Error('ORCA 一键直跑仅在 Tauri 桌面端可用（浏览器端可导出 .inp 并拖入算完的 .out / .cube）');
  }
  return invoke<QuantumCubeFreqResult>('run_orca_job', {
    graph,
    methodLine: methodLine || null,
    customPath: customPath || null,
    xyzOverride: xyzOverride || null,
  });
}

export async function getIupacSidecarStatus(): Promise<IupacSidecarStatus> {
  if (!isTauriRuntime()) {
    return {
      opsinAvailable: false,
      stoutAvailable: false,
      opsinPath: null,
      stoutModelDir: null,
      message: '浏览器模式使用内置离线规则引擎；桌面端可放 data/models/opsin.jar 或 stout/ 启用全离线命名',
    };
  }
  return invoke<IupacSidecarStatus>('get_iupac_sidecar_status');
}

export async function convertIupacOffline(
  mode: 'name2smiles' | 'smiles2name',
  input: string
): Promise<IupacSidecarResult | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<IupacSidecarResult>('convert_iupac_offline', { mode, input });
  } catch {
    return null;
  }
}

// ===== 离线大规模化学物质 SQLite + FTS5 全文检索引擎（data/kb/substances.sqlite） =====


export interface GraphEditModelStatus {
  installed: boolean;
  onnxReady: boolean;
  builtinCoreReady: boolean;
  modelDir: string;
  modelPath: string | null;
  modelId: string;
  message: string;
}

export interface GraphEditCandidate {
  smiles: string;
  score: number;
  engine: 'onnx' | 'builtin_be' | string;
  editSummary: string;
}

export interface GraphEditPredictionResult {
  engine: 'onnx' | 'builtin_be' | string;
  modelId: string;
  candidates: GraphEditCandidate[];
  elapsedMs: number;
}

export async function getGraphEditModelStatus(
  customDir?: string
): Promise<GraphEditModelStatus> {
  if (!isTauriRuntime()) {
    return getWebGraphEditModelStatus();
  }
  return invoke<GraphEditModelStatus>('get_graphedit_model_status', {
    customDir: customDir || null,
  });
}

export async function downloadGraphEditModel(opts?: {
  customDir?: string;
  mirrorPrefix?: string;
  localPath?: string;
}): Promise<GraphEditModelStatus> {
  if (!isTauriRuntime()) {
    throw new Error('GraphEdit-BE ONNX 扩展安装仅在桌面端可用');
  }
  return invoke<GraphEditModelStatus>('download_graphedit_model', {
    customDir: opts?.customDir || null,
    mirrorPrefix: opts?.mirrorPrefix || null,
    localPath: opts?.localPath || null,
  });
}

export async function installObabelEngine(opts?: {
  customPath?: string;
  mirrorPrefix?: string;
}): Promise<{ available: boolean; binary_path: string | null; message: string }> {
  if (!isTauriRuntime()) {
    throw new Error('OpenBabel 一键安装仅在桌面端可用');
  }
  return invoke<{ available: boolean; binary_path: string | null; message: string }>(
    'install_obabel_engine',
    {
      customPath: opts?.customPath || null,
      mirrorPrefix: opts?.mirrorPrefix || null,
    }
  );
}

export async function predictGraphEditOffline(
  reactants: ChemGraph[],
  topK = 5,
  customDir?: string
): Promise<GraphEditPredictionResult> {
  if (isTauriRuntime()) {
    return invoke<GraphEditPredictionResult>('predict_graphedit_offline', {
      reactants,
      topK,
      customDir: customDir || null,
    });
  }
  return predictGraphEditWebOnnx(reactants, topK);
}

export interface OnnxSuiteModelInfo {
  key: 'graphedit' | 'retroedit' | 'physchem' | 'reaction_t5' | 'spectra' | string;
  name: string;
  tier: 'lite' | 'standard' | 'extended' | string;
  category: string;
  webSupported: boolean;
  installed: boolean;
  onnxReady: boolean;
  modelPath: string | null;
  sizeBytes: number;
  task: string;
  downloadUrl?: string;
}

export interface SpecializedPredictionResult {
  modelKey: string;
  modelId: string;
  values: number[];
  elapsedMs: number;
}

export interface OnnxSuiteStatus {
  installedCount: number;
  totalCount: number;
  models: OnnxSuiteModelInfo[];
}

export interface RetroDisconnection {
  atomU: number;
  atomV: number;
  bondOrder: number;
  probability: number;
}

export interface RetroTemplateScore {
  name: string;
  probability: number;
}

export interface RetroEditPredictionResult {
  modelId: string;
  disconnections: RetroDisconnection[];
  templates: RetroTemplateScore[];
  elapsedMs: number;
}

export interface PhyschemPredictionResult {
  modelId: string;
  logP: number;
  logS: number;
  pkaAcid: number;
  pkaBase: number;
  bpC: number;
  deltaHfKj: number;
  mpC?: number | null;
  bpSigma?: number | null;
  mpSigma?: number | null;
  elapsedMs: number;
}

export interface AtomNmrShift {
  atomIndex: number;
  atomicNum: number;
  c13Ppm: number | null;
  h1Ppm: number | null;
}

export interface IrBandPrediction {
  label: string;
  probability: number;
}

export interface SpectraPredictionResult {
  modelId: string;
  nmrShifts: AtomNmrShift[];
  irBands: IrBandPrediction[];
  elapsedMs: number;
}

export interface AtomFukuiPrediction {
  atomIndex: number;
  atomicNum: number;
  fMinus: number;
  fPlus: number;
  fZero: number;
}

export interface ReactivityPredictionResult {
  modelId: string;
  atoms: AtomFukuiPrediction[];
  homoEv: number;
  lumoEv: number;
  elapsedMs: number;
}

export interface SolventRecommendation {
  label: string;
  probability: number;
}

export interface BarrierPredictionResult {
  modelId: string;
  barrierKjMol: number;
  optimalTempC: number;
  solvents: SolventRecommendation[];
  elapsedMs: number;
}

export async function getOnnxSuiteStatus(): Promise<OnnxSuiteStatus> {
  if (isTauriRuntime()) {
    return invoke<OnnxSuiteStatus>('get_onnx_suite_status');
  }
  return getWebOnnxSuiteStatus();
}

export async function predictSuiteModelOffline(
  modelKey: string,
  smiles: string
): Promise<SpecializedPredictionResult> {
  if (!isTauriRuntime()) {
    return predictWebSuiteModel(modelKey, smiles);
  }
  return invoke<SpecializedPredictionResult>('predict_suite_model_offline', { modelKey, smiles });
}


export async function predictRetroEditOffline(
  smiles: string,
  topK = 5
): Promise<RetroEditPredictionResult> {
  if (!isTauriRuntime()) {
    return predictWebRetroEdit(smiles, topK);
  }
  return invoke<RetroEditPredictionResult>('predict_retroedit_offline', { smiles, topK });
}

export async function predictPhyschemOffline(
  smiles: string
): Promise<PhyschemPredictionResult> {
  if (!isTauriRuntime()) {
    return predictWebPhyschem(smiles);
  }
  return invoke<PhyschemPredictionResult>('predict_physchem_offline', { smiles });
}

export async function predictSpectraOffline(
  smiles: string
): Promise<SpectraPredictionResult> {
  if (!isTauriRuntime()) {
    return predictWebSpectra(smiles);
  }
  return invoke<SpectraPredictionResult>('predict_spectra_offline', { smiles });
}

export async function predictReactivityOffline(
  smiles: string
): Promise<ReactivityPredictionResult> {
  if (!isTauriRuntime()) {
    return predictWebReactivity(smiles);
  }
  return invoke<ReactivityPredictionResult>('predict_reactivity_offline', { smiles });
}

export async function predictBarrierOffline(
  smiles: string
): Promise<BarrierPredictionResult> {
  if (!isTauriRuntime()) {
    return predictWebBarrier(smiles);
  }
  return invoke<BarrierPredictionResult>('predict_barrier_offline', { smiles });
}

export async function runAdcrExploreBridge(
  req: import('../chemCoreWasm').WasmAdcrExploreRequest
): Promise<import('../chemCoreWasm').WasmAdcrExploreResult> {
  if (isTauriRuntime()) {
    return invoke<import('../chemCoreWasm').WasmAdcrExploreResult>('chem_run_adcr_explore', { req });
  }
  const { runAdcrExploreWasm } = await import('../chemCoreWasm');
  return runAdcrExploreWasm(req);
}

