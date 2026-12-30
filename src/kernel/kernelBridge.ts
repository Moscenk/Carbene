import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import {
  embedSmartPngLocal,
  exportAcsSvgLocal,
  exportLatexChemfigLocal,
  extractSmartPngLocal,
  parseMultiSdfLocal,
  parseV2000MolfileLocal,
  recomputeStoichDagLocal,
} from './dagAndExport';
import {
  analyzeGraphWasm,
  ensureChemCoreWasm,
  evaluate18eRuleWasm,
  exportAcsSvgWasm,
  exportLatexChemfigWasm,
  parseMolfileV2000Wasm,
  parseSdfBatchWasm,
  recomputeStoichDagWasm,
  runCurvedArrowsWasm,
  solveInorganicGemWasm,
  estimateVbtSaltThermoWasm,
  runAdcrExploreWasm,
  type WasmGemThermoSpecies,
  type WasmVbtSaltRequest,
  type WasmVbtSaltEstimate,
  type WasmAdcrExploreRequest,
  type WasmAdcrExploreResult,
} from './chemCoreWasm';
import { analyzeGraphLocal, applyCurvedArrowsLocal, runValenceDiagnostics } from './localKernel';
import { runSolventBindOnnx, runThermoDgfOnnx } from './v110ThermoSolventOnnx';
import { getWebGraphEditModelStatus, predictGraphEditWebOnnx } from './webGraphEditOnnx';
import {
  downloadWebOnnxSuiteModel,
  downloadWebOnnxSuiteTier,
  getCloudKbStats,
  getWebOnnxSuiteStatus,
  predictWebBarrier,
  predictWebPhyschem,
  predictWebReactivity,
  predictWebRetroEdit,
  predictWebSpectra,
  predictWebSuiteModel,
  searchCloudKb,
} from './webOnnxSuite';
import { runWebApproxReactionPath, runWebApproxRefine } from './webXtbApprox';
import type {
  AnalyzeGraphResponse,
  CanvasDocument,
  ChemGraph,
  CurvedArrowOp,
  ElectronCountReport,
  EngineCapabilities,
  MechanismResult,
  SavedProjectSummary,
  SdfBatchRow,
  XtbResult,
} from './types';

export interface RuntimeInfo {
  appName: string;
  version: string;
  platform: string;
  arch: string;
  kernel: string;
}

export interface OpenedFilePayload {
  fileName: string;
  extension: string;
  textContent: string | null;
  smartGraphJson: string | null;
  filePath?: string | null;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getRuntimeInfo(): Promise<RuntimeInfo> {
  if (isTauriRuntime()) {
    return invoke<RuntimeInfo>('get_runtime_info');
  }
  const wasmOk = await ensureChemCoreWasm();
  return {
    appName: 'Carbene',
    version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.6.1',
    platform: 'web-preview',
    arch: wasmOk ? 'wasm32' : 'ts-fallback',
    kernel: wasmOk ? 'chem-core-rust-wasm' : 'chem-core-ts-fallback',
  };
}

export async function getEngineCapabilities(
  xtbPath?: string,
  obabelPath?: string
): Promise<EngineCapabilities> {
  if (isTauriRuntime()) {
    return invoke<EngineCapabilities>('get_engine_capabilities', {
      xtbPath: xtbPath || null,
      obabelPath: obabelPath || null,
    });
  }
  return {
    xtb: {
      available: false,
      binary_path: null,
      message: 'Web 轻量近似模式：已启用 Web-UFF/EEQ 构象优化与 NEB 路径松弛（桌面端支持完整 GFN2-xTB）',
    },
    obabel: {
      available: false,
      binary_path: null,
      message: '浏览器预览模式：常规 .mol/.sdf/.xyz 已原生支持',
    },
    onnx: {
      ready: true,
      discovered_models: ['GraphEdit-BE-Web-ONNX-v1'],
      message: 'Web ONNX Runtime 已就绪（预置 GraphEdit-BE 1.06 MB 神经图编辑模型，100% 本地 WASM 离线推理）',
    },
  };
}

export async function analyzeGraph(
  graph: ChemGraph,
  perceiveH = true
): Promise<AnalyzeGraphResponse> {
  if (isTauriRuntime()) {
    return invoke<AnalyzeGraphResponse>('analyze_graph', { graph, perceiveH });
  }
  if (await ensureChemCoreWasm()) {
    const res = await analyzeGraphWasm(graph, perceiveH);
    // 同步统一使用最新主族超价规则（IF₇ 14e / XeF₆ 16e / [XeF₈]²⁻ 18e），防止旧版 WASM 缓存误报超价虚线圈
    const freshDiags = runValenceDiagnostics(res.graph);
    return {
      ...res,
      graph: {
        ...res.graph,
        overlays: {
          ...res.graph.overlays,
          diagnostics: freshDiags,
        },
      },
    };
  }
  return analyzeGraphLocal(graph, perceiveH);
}

export async function runCurvedArrows(
  reactant: ChemGraph,
  arrows: CurvedArrowOp[]
): Promise<MechanismResult> {
  if (isTauriRuntime()) {
    return invoke<MechanismResult>('run_curved_arrows', { reactant, arrows });
  }
  if (await ensureChemCoreWasm()) {
    return runCurvedArrowsWasm(reactant, arrows);
  }
  return applyCurvedArrowsLocal(reactant, arrows);
}

export async function recomputeCanvasDag(doc: CanvasDocument): Promise<CanvasDocument> {
  let out: CanvasDocument;
  if (isTauriRuntime()) {
    out = await invoke<CanvasDocument>('recompute_canvas_dag', { doc });
  } else if (await ensureChemCoreWasm()) {
    out = await recomputeStoichDagWasm(doc);
  } else {
    out = recomputeStoichDagLocal(doc);
  }
  const origNodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const origEdgeMap = new Map(doc.edges.map((e) => [e.id, e]));
  return {
    ...out,
    nodes: out.nodes.map((n) => {
      const orig = origNodeMap.get(n.id);
      return orig ? { ...orig, ...n, stoich_ratio: orig.stoich_ratio ?? n.stoich_ratio, stoich_mode: orig.stoich_mode ?? n.stoich_mode, iupac_en: orig.iupac_en ?? n.iupac_en, common_name: orig.common_name ?? n.common_name, inchikey: orig.inchikey ?? n.inchikey } : n;
    }),
    edges: out.edges.map((e) => {
      const orig = origEdgeMap.get(e.id);
      return orig
        ? {
            ...orig,
            ...e,
            catalysts: orig.catalysts ?? e.catalysts,
            stoich_dirty: orig.stoich_dirty ?? e.stoich_dirty,
            missing_reactants: orig.missing_reactants ?? e.missing_reactants,
            missing_products: orig.missing_products ?? e.missing_products,
            stoich_warning: orig.stoich_warning ?? e.stoich_warning,
          }
        : e;
    }),
  };
}

export async function exportGraphAcsSvg(graph: ChemGraph): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('export_graph_acs_svg', { graph });
  }
  if (await ensureChemCoreWasm()) {
    return exportAcsSvgWasm(graph);
  }
  return exportAcsSvgLocal(graph);
}

export async function exportGraphChemfig(graph: ChemGraph): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('export_graph_chemfig', { graph });
  }
  if (await ensureChemCoreWasm()) {
    return exportLatexChemfigWasm(graph);
  }
  return exportLatexChemfigLocal(graph);
}

export async function parseMolfileV2000(
  content: string,
  id: string
): Promise<[string, ChemGraph]> {
  if (isTauriRuntime()) {
    return invoke<[string, ChemGraph]>('parse_molfile_v2000', { content, id });
  }
  if (await ensureChemCoreWasm()) {
    return parseMolfileV2000Wasm(content, id);
  }
  return parseV2000MolfileLocal(content, id);
}

export async function parseSdfBatch(content: string): Promise<SdfBatchRow[]> {
  if (isTauriRuntime()) {
    return invoke<SdfBatchRow[]>('parse_sdf_batch', { content });
  }
  if (await ensureChemCoreWasm()) {
    return parseSdfBatchWasm(content);
  }
  return parseMultiSdfLocal(content);
}

export async function evaluate18eRule(
  graph: ChemGraph,
  metalAtomId: number
): Promise<ElectronCountReport | null> {
  if (isTauriRuntime()) {
    return invoke<ElectronCountReport | null>('evaluate_18e_rule_cmd', {
      graph,
      metalAtomId,
    });
  }
  if (await ensureChemCoreWasm()) {
    return evaluate18eRuleWasm(graph, metalAtomId);
  }
  return null;
}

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

export async function copyPngToClipboard(pngDataUrl: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('copy_png_to_clipboard', { pngBase64: pngDataUrl });
    return;
  }
  const resp = await fetch(pngDataUrl);
  const blob = await resp.blob();
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  } else {
    throw new Error('当前浏览器不支持图像剪贴板写入，请使用“导出 Smart-PNG”或在 Tauri 桌面端操作');
  }
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('copy_text_to_clipboard', { text });
    return;
  }
  await navigator.clipboard.writeText(text);
}

export async function saveTextFile(
  defaultName: string,
  filterName: string,
  extensions: string[],
  content: string
): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>('save_text_file', {
      defaultName,
      filterName,
      extensions,
      content,
    });
  }
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(url);
  return defaultName;
}

export async function writeTextFileToPath(path: string, content: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('write_text_file_to_path_cmd', { path, content });
  }
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = path.split(/[\\/]/).pop() || 'workspace.r2c';
  a.click();
  URL.revokeObjectURL(url);
  return path;
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<string | null>('pick_folder_cmd');
  } catch {
    return null;
  }
}

export async function saveSmartPngFile(
  defaultName: string,
  pngDataUrl: string,
  graphJson: string
): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>('save_smart_png_file', {
      defaultName,
      pngBase64: pngDataUrl,
      graphJson,
    });
  }
  const resp = await fetch(pngDataUrl);
  const rawBytes = new Uint8Array(await resp.arrayBuffer());
  const smartBytes = embedSmartPngLocal(rawBytes, graphJson);
  const blob = new Blob([smartBytes.slice().buffer], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(url);
  return defaultName;
}

export async function takeLaunchChemFile(): Promise<OpenedFilePayload | null> {
  if (!isTauriRuntime()) return null;
  try {
    const filePath = await invoke<string | null>('take_launch_chem_file');
    if (!filePath) return null;
    return await invoke<OpenedFilePayload>('read_chem_file_by_path', { filePath });
  } catch {
    return null;
  }
}

export async function readChemFileByPath(filePath: string): Promise<OpenedFilePayload | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<OpenedFilePayload>('read_chem_file_by_path', { filePath });
  } catch {
    return null;
  }
}

export async function openChemFile(): Promise<OpenedFilePayload | null> {
  if (isTauriRuntime()) {
    return invoke<OpenedFilePayload | null>('open_chem_file');
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.cproj,.r2c,.chemdoc,.cdxml,.mol,.sdf,.sd,.png,.svg,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (ext === 'png') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const g = extractSmartPngLocal(bytes);
        resolve({
          fileName: file.name,
          extension: ext,
          textContent: null,
          smartGraphJson: g ? JSON.stringify(g) : null,
        });
        return;
      }
      resolve({
        fileName: file.name,
        extension: ext,
        textContent: await file.text(),
        smartGraphJson: null,
      });
    };
    input.click();
  });
}

// ===== 本地 SQLite .chemdoc 项目存取（浏览器回退 localStorage） =====

const BROWSER_PROJECTS_KEY = 'carbene_projects';

export async function dbSaveProject(doc: CanvasDocument): Promise<void> {
  const docJson = JSON.stringify(doc);
  if (isTauriRuntime()) {
    await invoke<void>('db_save_project', {
      id: doc.id,
      title: doc.title,
      docJson,
      nodeCount: doc.nodes.length,
      edgeCount: doc.edges.length,
    });
    return;
  }
  const map = JSON.parse(localStorage.getItem(BROWSER_PROJECTS_KEY) || '{}') as Record<
    string,
    { summary: SavedProjectSummary; docJson: string }
  >;
  map[doc.id] = {
    summary: {
      id: doc.id,
      title: doc.title,
      updatedAt: Math.floor(Date.now() / 1000),
      nodeCount: doc.nodes.length,
      edgeCount: doc.edges.length,
    },
    docJson,
  };
  localStorage.setItem(BROWSER_PROJECTS_KEY, JSON.stringify(map));
}

const CRASH_AUTOSAVE_KEY = 'carbene_crash_autosave_v1';
const CRASH_AUTOSAVE_HISTORY_KEY = 'carbene_crash_autosave_history_v1';

export async function saveCrashAutosave(
  snapshotJson: string,
  maxCount = 5
): Promise<string | null> {
  const safeMax = Math.max(1, Math.min(50, Math.round(maxCount)));
  if (isTauriRuntime()) {
    return invoke<string>('save_crash_autosave', { snapshotJson, maxCount: safeMax });
  }
  try {
    localStorage.setItem(CRASH_AUTOSAVE_KEY, snapshotJson);
    if (safeMax > 1) {
      const prevRaw = localStorage.getItem(CRASH_AUTOSAVE_HISTORY_KEY);
      const prev: string[] = prevRaw ? (JSON.parse(prevRaw) as string[]) : [];
      const next = [...(Array.isArray(prev) ? prev : []), snapshotJson].slice(-(safeMax - 1));
      localStorage.setItem(CRASH_AUTOSAVE_HISTORY_KEY, JSON.stringify(next));
    } else {
      localStorage.removeItem(CRASH_AUTOSAVE_HISTORY_KEY);
    }
  } catch {
    // ignore quota
  }
  return null;
}

export async function loadCrashAutosave(): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>('load_crash_autosave');
  }
  try {
    return localStorage.getItem(CRASH_AUTOSAVE_KEY);
  } catch {
    return null;
  }
}

export async function clearCrashAutosave(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('clear_crash_autosave');
    return;
  }
  try {
    localStorage.removeItem(CRASH_AUTOSAVE_KEY);
    localStorage.removeItem(CRASH_AUTOSAVE_HISTORY_KEY);
  } catch {
    // ignore
  }
}

export async function openDataDirectory(subdir?: 'autosave'): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string>('open_data_dir', { subdir: subdir ?? null });
}

export async function loadFavoritesBackupFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<string | null>('load_favorites_backup');
  } catch {
    return null;
  }
}

export async function saveFavoritesBackupFile(favoritesJson: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<string>('save_favorites_backup', { favoritesJson });
  } catch {
    return null;
  }
}

export async function forceCloseMainWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('force_close_main_window');
  }
}

export async function dbListProjects(): Promise<SavedProjectSummary[]> {
  if (isTauriRuntime()) {
    return invoke<SavedProjectSummary[]>('db_list_projects');
  }
  const map = JSON.parse(localStorage.getItem(BROWSER_PROJECTS_KEY) || '{}') as Record<
    string,
    { summary: SavedProjectSummary }
  >;
  return Object.values(map)
    .map((x) => x.summary)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function dbLoadProject(id: string): Promise<CanvasDocument> {
  if (isTauriRuntime()) {
    const raw = await invoke<string>('db_load_project', { id });
    return JSON.parse(raw) as CanvasDocument;
  }
  const map = JSON.parse(localStorage.getItem(BROWSER_PROJECTS_KEY) || '{}') as Record<
    string,
    { docJson: string }
  >;
  if (!map[id]) throw new Error('未找到对应项目');
  return JSON.parse(map[id].docJson) as CanvasDocument;
}

// ===== AI 副驾驶模型列表拉取 & SSE 流式接口 =====

export async function fetchAiModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  if (!cleanUrl) throw new Error('请先填写 Base URL');
  if (isTauriRuntime()) {
    return invoke<string[]>('ai_fetch_models', {
      baseUrl: cleanUrl,
      apiKey: apiKey.trim(),
    });
  }
  const headers: Record<string, string> = {};
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  const resp = await fetch(`${cleanUrl}/models`, { headers });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
  }
  const json = (await resp.json()) as {
    data?: Array<{ id?: string }>;
    models?: Array<{ name?: string; id?: string }>;
  };
  const raw: string[] = [];
  if (Array.isArray(json.data)) {
    for (const item of json.data) {
      if (item?.id?.trim()) raw.push(item.id.trim());
    }
  } else if (Array.isArray(json.models)) {
    for (const item of json.models) {
      const id = item?.name?.trim() || item?.id?.trim();
      if (id) raw.push(id);
    }
  }
  return Array.from(new Set(raw)).sort();
}

export interface AiToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AiToolCall {
  id: string;
  name: string;
  arguments: string;
}

interface RawToolCallDelta {
  index?: number;
  id?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

function accumulateToolCallDeltas(
  map: Map<number, AiToolCall>,
  deltas: RawToolCallDelta[] | undefined
) {
  if (!Array.isArray(deltas)) return;
  for (const tc of deltas) {
    const idx = typeof tc.index === 'number' ? tc.index : map.size;
    const prev = map.get(idx) ?? {
      id: tc.id || `call_${idx}_${Date.now()}`,
      name: '',
      arguments: '',
    };
    if (tc.id) prev.id = tc.id;
    if (tc.function?.name) prev.name += tc.function.name;
    if (tc.function?.arguments) prev.arguments += tc.function.arguments;
    map.set(idx, prev);
  }
}

function finalizeToolCalls(map: Map<number, AiToolCall>): AiToolCall[] {
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v)
    .filter((v) => v.name.trim().length > 0);
}

/**
 * 请求端「思考模式」开关。
 * vLLM / SGLang 用 chat_template_kwargs.enable_thinking，
 * 阿里云 DashScope 兼容模式用顶层 enable_thinking，
 * 其余 OpenAI 兼容端会忽略未知字段；若服务端严格校验而返回 400/422，会自动降级重试。
 */
const REASONING_REQUEST_EXTRA: Record<string, unknown> = {
  chat_template_kwargs: { enable_thinking: true },
  enable_thinking: true,
};

export async function streamAiChat(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: Array<{ role: string; content: string }>;
  tools?: AiToolDefinition[];
  onDelta: (delta: string) => void;
  /**
   * 思维链增量回调（可选）。
   * 兼容多种 OpenAI 兼容端的字段命名：reasoning_content / reasoning / thinking / thinking_content。
   * 未提供该回调时，推理内容会被静默丢弃，不影响正常回答。
   */
  onReasoning?: (delta: string) => void;
  /** 可选：请求端思考模式开关（如 vLLM/DashScope 的 enable_thinking），失败会自动降级重试 */
  requestReasoning?: boolean;
  onToolCalls?: (calls: AiToolCall[]) => void;
  onDone: () => void;
  onError: (err: string) => void;
}): Promise<void> {
  const requestId = `req_${Date.now()}`;
  const toolAcc = new Map<number, AiToolCall>();
  const flushTools = () => {
    if (!opts.onToolCalls) return;
    const calls = finalizeToolCalls(toolAcc);
    if (calls.length > 0) opts.onToolCalls(calls);
  };

  if (isTauriRuntime()) {
    let unlisten: UnlistenFn | null = null;
    try {
      unlisten = await listen<{
        requestId: string;
        delta?: string;
        reasoningDelta?: string;
        toolCallDelta?: RawToolCallDelta[];
        done: boolean;
        error?: string;
      }>('ai-chat-stream', (ev) => {
        if (ev.payload.requestId !== requestId) return;
        if (ev.payload.reasoningDelta) opts.onReasoning?.(ev.payload.reasoningDelta);
        if (ev.payload.delta) opts.onDelta(ev.payload.delta);
        if (ev.payload.toolCallDelta) {
          accumulateToolCallDeltas(toolAcc, ev.payload.toolCallDelta);
        }
        if (ev.payload.error) opts.onError(ev.payload.error);
        if (ev.payload.done) {
          flushTools();
          opts.onDone();
          unlisten?.();
        }
      });
      await invoke('ai_stream_chat', {
        request: {
          requestId,
          baseUrl: opts.baseUrl,
          apiKey: opts.apiKey,
          model: opts.model,
          messages: opts.messages,
          ...(opts.tools && opts.tools.length > 0 ? { tools: opts.tools } : {}),
          ...(opts.requestReasoning ? { extra: REASONING_REQUEST_EXTRA } : {}),
        },
      });
    } catch (e) {
      unlisten?.();
      opts.onError(e instanceof Error ? e.message : String(e));
    }
    return;
  }

  try {
    const endpoint = `${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const makePayload = (withTools: boolean, withReasoning: boolean) =>
      JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        stream: true,
        temperature: 0.3,
        ...(withReasoning ? REASONING_REQUEST_EXTRA : {}),
        ...(withTools && opts.tools && opts.tools.length > 0
          ? { tools: opts.tools, tool_choice: 'auto' }
          : {}),
      });
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.apiKey.trim()}`,
    };
    const post = (withTools: boolean, withReasoning: boolean) =>
      fetch(endpoint, { method: 'POST', headers, body: makePayload(withTools, withReasoning) });

    const wantReasoning = Boolean(opts.requestReasoning);
    let resp = await post(true, wantReasoning);
    // 逐级降级：先去掉思考模式参数，再去掉工具参数，兼容严格校验的兼容端
    if (wantReasoning && (resp.status === 400 || resp.status === 422)) {
      resp = await post(true, false);
    }
    if (opts.tools && opts.tools.length > 0 && (resp.status === 400 || resp.status === 422)) {
      resp = await post(false, false);
    }
    if (!resp.ok || !resp.body) {
      throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') {
          flushTools();
          opts.onDone();
          return;
        }
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{
              delta?: {
                content?: string;
                reasoning_content?: string;
                reasoning?: string;
                thinking?: string;
                thinking_content?: string;
                tool_calls?: RawToolCallDelta[];
              };
            }>;
          };
          const delta = parsed.choices?.[0]?.delta;
          const reasoningDelta =
            delta?.reasoning_content ??
            delta?.reasoning ??
            delta?.thinking ??
            delta?.thinking_content;
          if (typeof reasoningDelta === 'string' && reasoningDelta.length > 0) {
            opts.onReasoning?.(reasoningDelta);
          }
          if (delta?.content) opts.onDelta(delta.content);
          if (delta?.tool_calls) accumulateToolCallDeltas(toolAcc, delta.tool_calls);
        } catch {
          // 忽略残片
        }
      }
    }
    flushTools();
    opts.onDone();
  } catch (e) {
    opts.onError(e instanceof Error ? e.message : String(e));
  }
}

// ===== 便携化、配置文件迁移与离线开源反应预测模型桥接 =====

export interface PortableInfo {
  isPortable: boolean;
  dataDir: string;
  dbPath: string;
  configPath: string;
  modelsDir: string;
}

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

export async function getPortableInfo(): Promise<PortableInfo> {
  if (isTauriRuntime()) {
    return invoke<PortableInfo>('get_portable_info');
  }
  return {
    isPortable: false,
    dataDir: '浏览器 localStorage（非桌面端）',
    dbPath: 'localStorage://carbene_projects',
    configPath: 'localStorage://carbene_config',
    modelsDir: '需在 Tauri 桌面端使用本地模型目录',
  };
}

export async function enablePortableMode(): Promise<PortableInfo> {
  if (!isTauriRuntime()) {
    throw new Error('便携模式仅在桌面端（carbene.exe）可用');
  }
  return invoke<PortableInfo>('enable_portable_mode');
}

export async function loadAppConfigJson(): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>('load_app_config');
  }
  return localStorage.getItem('carbene_config') ?? localStorage.getItem('carbene_config_v3');
}

export async function saveAppConfigJson(configJson: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('save_app_config', { configJson });
  }
  localStorage.setItem('carbene_config', configJson);
  return 'localStorage://carbene_config';
}

export async function importConfigFile(): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>('import_config_file');
  }
  return null;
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

export interface KbSqliteStats {
  exists: boolean;
  path: string;
  totalCount: number;
  tier0Count: number;
  tier1Count: number;
  sizeBytes: number;
  dbKind: string;
  sources: string[];
  extraTables: string[];
}

export type KbTierSearchMode = 'tier0_first' | 'tier0_only' | 'tier1_only';

export interface SqliteSubstanceRow {
  id: string;
  nameZh: string;
  nameEn: string;
  aliases: string[];
  cas: string;
  category: string;
  formula: string;
  mw: number;
  smiles: string;
  mpC: string;
  bpC: string;
  density: string;
  pka?: string;
  solubility: string;
  ghsHazards: string[];
  ghsCodes?: string[];
  xlogp?: number;
  safetyTips: string;
  typicalUses: string;
  dataSource: string;
  tier?: number;
}

export async function getKbSqliteStats(): Promise<KbSqliteStats> {
  if (!isTauriRuntime()) {
    return getCloudKbStats();
  }
  try {
    return await invoke<KbSqliteStats>('kb_sqlite_stats');
  } catch {
    return {
      exists: false,
      path: 'data/kb/carbene_core.sqlite',
      totalCount: 0,
      tier0Count: 0,
      tier1Count: 0,
      sizeBytes: 0,
      dbKind: 'none',
      sources: [],
      extraTables: [],
    };
  }
}

export async function searchKbSqlite(
  query: string,
  category?: string,
  limit = 50,
  tierMode: KbTierSearchMode = 'tier0_first'
): Promise<SqliteSubstanceRow[]> {
  if (!isTauriRuntime()) {
    return searchCloudKb(query, category, limit, tierMode);
  }
  try {
    return await invoke<SqliteSubstanceRow[]>('kb_sqlite_search', {
      query,
      category: category && category !== 'all' ? category : null,
      limit,
      tierMode,
    });
  } catch {
    return [];
  }
}

export async function importKbSqlitePack(entriesJson: string): Promise<number> {
  if (!isTauriRuntime()) {
    throw new Error('离线 SQLite 物质库导入仅在 Tauri 桌面端可用');
  }
  return invoke<number>('kb_sqlite_import_pack', { entriesJson });
}

export async function installTier1Kb(
  localPath?: string,
  mirrorPrefix?: string
): Promise<KbSqliteStats> {
  if (!isTauriRuntime()) {
    throw new Error('Tier 1 离线库安装仅在 Tauri 桌面端可用');
  }
  return invoke<KbSqliteStats>('kb_sqlite_install_tier1', {
    localPath: localPath ?? null,
    mirrorPrefix: mirrorPrefix ?? null,
  });
}

export async function pickAndInstallTier1Kb(): Promise<KbSqliteStats> {
  if (!isTauriRuntime()) {
    throw new Error('Tier 1 离线库导入仅在 Tauri 桌面端可用');
  }
  return invoke<KbSqliteStats>('kb_sqlite_pick_and_install_tier1');
}

async function queryCoreTable(
  cmd: string,
  args: Record<string, unknown> = {}
): Promise<Array<Record<string, unknown>>> {
  if (!isTauriRuntime()) return [];
  try {
    return await invoke<Array<Record<string, unknown>>>(cmd, args);
  } catch {
    return [];
  }
}

export const kbCoreMeta = () => queryCoreTable('kb_core_meta');
export const kbCoreThermoSearch = (query: string, limit = 50) =>
  queryCoreTable('kb_core_thermo_search', { query, limit });
export const kbCoreElements = () => queryCoreTable('kb_core_elements');
export const kbCoreElectrochemistry = (query = '', limit = 100) =>
  queryCoreTable('kb_core_electrochemistry', { query, limit });
export const kbCoreKsp = (query = '', limit = 100) =>
  queryCoreTable('kb_core_ksp', { query, limit });
export const kbCorePka = (query = '', limit = 100) =>
  queryCoreTable('kb_core_pka', { query, limit });
export const kbCoreReactionRules = (category?: string, query = '', limit = 200) =>
  queryCoreTable('kb_core_reaction_rules', { category: category ?? null, query, limit });
export const kbCoreMechanisms = (query = '') =>
  queryCoreTable('kb_core_mechanisms', { query });
export const kbCoreTemplates = (category?: string, query = '', limit = 200) =>
  queryCoreTable('kb_core_templates', { category: category ?? null, query, limit });
export const kbCoreSolvents = (query = '') =>
  queryCoreTable('kb_core_solvents', { query });
export const kbCoreSpectroscopy = (technique?: string, query = '') =>
  queryCoreTable('kb_core_spectroscopy', { technique: technique ?? null, query });
export const kbCoreCft = (kind?: string) =>
  queryCoreTable('kb_core_cft', { kind: kind ?? null });

export interface InorganicReactantInput {
  formula: string;
  smiles: string;
  moles: number;
  title: string;
  isExcess?: boolean;
}

export interface InorganicEquilibriumRequest {
  reactants: InorganicReactantInput[];
  tempK: number;
  solvent: string;
  pressureBar?: number;
}

export interface InorganicProductOutput {
  formula: string;
  displayFormula: string;
  smiles: string;
  nameZh: string;
  phase: string;
  moles: number;
  deltaGfKj: number;
}

export interface InorganicSubReaction {
  equationText: string;
  reactantFormulas: string[];
  reactantCoeffs: number[];
  products: InorganicProductOutput[];
  deltaGKj: number;
  deltaHKj: number;
  hasGasProduct: boolean;
}

export interface InorganicEquilibriumResult {
  mode: 'nasa9_gem' | 'aqueous_equilibrium' | 'redox_thermodynamic' | 'none';
  reacted: boolean;
  deltaGKj: number;
  deltaHKj: number;
  tempK: number;
  summaryZh: string;
  equationText: string;
  products: InorganicProductOutput[];
  diagnostics: string[];
  subReactions?: InorganicSubReaction[];
  spectatorFormulas?: string[];
}

function solveInorganicEquilibriumBrowserFallback(
  req: InorganicEquilibriumRequest
): InorganicEquilibriumResult {
  const t = Number.isFinite(req.tempK) ? req.tempK : 298.15;
  const fSet = new Set(req.reactants.map((r) => r.formula.replace(/[₀-₉\s]/g, (c) => String(c.charCodeAt(0) - 0x2080)).trim()));

  // CaCO3 热分解
  if (fSet.size === 1 && (fSet.has('CCaO3') || fSet.has('CaCO3'))) {
    const dg = Math.round((178.3 - 0.1605 * t) * 10) / 10;
    if (dg < -0.5) {
      return {
        mode: 'nasa9_gem',
        reacted: true,
        deltaGKj: dg,
        deltaHKj: 178.3,
        tempK: t,
        summaryZh: `热力学分解估算（${Math.round(t)} K）：ΔrG ≈ ${dg} kJ/mol，碳酸钙分解为氧化钙与二氧化碳`,
        equationText: 'CaCO3 -> CaO(s) + CO2(g)',
        products: [
          { formula: 'CaO', displayFormula: 'CaO', smiles: '[Ca+2].[O-2]', nameZh: '氧化钙', phase: 'condensed', moles: 1, deltaGfKj: -604 },
          { formula: 'CO2', displayFormula: 'CO2', smiles: 'O=C=O', nameZh: '二氧化碳', phase: 'gas', moles: 1, deltaGfKj: -394.4 },
        ],
        diagnostics: ['Web 回退 NASA 热力学估算'],
      };
    }
    return {
      mode: 'nasa9_gem',
      reacted: false,
      deltaGKj: dg,
      deltaHKj: 178.3,
      tempK: t,
      summaryZh: `在 ${Math.round(t)} K 下碳酸钙热力学稳定（ΔrG ≈ +${dg} kJ/mol）`,
      equationText: '',
      products: [],
      diagnostics: ['Web 回退 NASA 热力学估算'],
    };
  }

  // NH4Cl 热分解
  if (fSet.size === 1 && (fSet.has('ClH4N') || fSet.has('NH4Cl'))) {
    const dg = Math.round((176.2 - 0.285 * t) * 10) / 10;
    if (dg < -0.5) {
      return {
        mode: 'nasa9_gem',
        reacted: true,
        deltaGKj: dg,
        deltaHKj: 176.2,
        tempK: t,
        summaryZh: `热解平衡估算（${Math.round(t)} K）：ΔrG ≈ ${dg} kJ/mol，氯化铵分解为氨气与氯化氢`,
        equationText: 'NH4Cl -> NH3(g) + HCl(g)',
        products: [
          { formula: 'H3N', displayFormula: 'NH3', smiles: 'N', nameZh: '氨气', phase: 'gas', moles: 1, deltaGfKj: -16.4 },
          { formula: 'ClH', displayFormula: 'HCl', smiles: 'Cl', nameZh: '氯化氢', phase: 'gas', moles: 1, deltaGfKj: -95.3 },
        ],
        diagnostics: ['Web 回退热力学估算'],
      };
    }
  }

  // 水相 Fe + CuSO4 置换 / AgNO3 + NaCl 沉淀
  if (req.solvent === 'water') {
    if (fSet.has('Fe') && (fSet.has('CuO4S') || fSet.has('CuSO4'))) {
      return {
        mode: 'aqueous_equilibrium',
        reacted: true,
        deltaGKj: -152.3,
        deltaHKj: -148.0,
        tempK: t,
        summaryZh: '水相电位置换（ΔE° = +0.789 V，ΔG° ≈ -152.3 kJ/mol）：Fe 还原置换出铜单质',
        equationText: 'Fe + CuSO4 -> FeSO4(aq) + Cu(s)',
        products: [
          { formula: 'FeO4S', displayFormula: 'FeSO4', smiles: '[Fe+2].[O-]S(=O)(=O)[O-]', nameZh: '硫酸亚铁', phase: 'aqueous', moles: 1, deltaGfKj: -820 },
          { formula: 'Cu', displayFormula: 'Cu', smiles: '[Cu]', nameZh: '铜单质', phase: 'condensed', moles: 1, deltaGfKj: 0 },
        ],
        diagnostics: ['Web 回退 E° 水相平衡'],
      };
    }
    if ((fSet.has('AgNO3') || fSet.has('AgN1O3')) && (fSet.has('ClNa') || fSet.has('NaCl'))) {
      return {
        mode: 'aqueous_equilibrium',
        reacted: true,
        deltaGKj: -55.7,
        deltaHKj: -65.5,
        tempK: t,
        summaryZh: '水相离子复分解沉淀（pKsp(AgCl) = 9.75，ΔG° ≈ -55.7 kJ/mol）：生成难溶氯化银沉淀',
        equationText: 'AgCl(s) + NaNO3(aq)',
        products: [
          { formula: 'AgCl', displayFormula: 'AgCl', smiles: '[Ag]Cl', nameZh: '氯化银', phase: 'condensed', moles: 1, deltaGfKj: -109.8 },
          { formula: 'NNaO3', displayFormula: 'NaNO3', smiles: '[Na+].[O-][N+](=O)[O-]', nameZh: '硝酸钠', phase: 'aqueous', moles: 1, deltaGfKj: -367 },
        ],
        diagnostics: ['Web 回退 Ksp 水相平衡'],
      };
    }
  }

  // 强酸 (H2SO4/HCl) + 硫氰酸盐 (KSCN/NaSCN) -> HSCN + KHSO4/NaHSO4/KCl
  const hasH2so4 = fSet.has('H2O4S') || fSet.has('H2SO4');
  const hasHcl = fSet.has('ClH') || fSet.has('HCl');
  const hasKscn = fSet.has('CKNS') || fSet.has('KSCN');
  const hasNascn = fSet.has('CNNaS') || fSet.has('NaSCN');
  if ((hasH2so4 || hasHcl) && (hasKscn || hasNascn)) {
    const cat = hasKscn ? 'K' : 'Na';
    const salt = hasH2so4
      ? {
          formula: cat === 'K' ? 'HKO4S' : 'HNaO4S',
          displayFormula: `${cat}HSO4`,
          smiles: `[${cat}+].OS(=O)(=O)[O-]`,
          nameZh: cat === 'K' ? '硫酸氢钾' : '硫酸氢钠',
        }
      : {
          formula: cat === 'K' ? 'ClK' : 'ClNa',
          displayFormula: `${cat}Cl`,
          smiles: `[${cat}+].[Cl-]`,
          nameZh: cat === 'K' ? '氯化钾' : '氯化钠',
        };
    return {
      mode: 'aqueous_equilibrium',
      reacted: true,
      deltaGKj: -22.8,
      deltaHKj: -18.5,
      tempK: t,
      summaryZh: `强酸置换生成硫氰酸（${cat}SCN + ${hasH2so4 ? 'H₂SO₄' : 'HCl'} → HSCN + ${salt.displayFormula}；浓硫酸加热时进一步水解为 COS↑ + NH₄HSO₄）`,
      equationText: `HSCN + ${salt.displayFormula}`,
      products: [
        { formula: 'CHNS', displayFormula: 'HSCN', smiles: 'SC#N', nameZh: '硫氰酸', phase: req.solvent === 'water' ? 'aqueous' : 'liquid', moles: 1, deltaGfKj: -76.5 },
        { ...salt, phase: req.solvent === 'water' ? 'aqueous' : 'condensed', moles: 1, deltaGfKj: -1031.0 },
      ],
      diagnostics: ['Web 回退强酸-硫氰酸盐置换平衡'],
    };
  }

  // 卤素 (Br2/Cl2/I2) + 叠氮盐 (NaN3/KN3/LiN3) -> BrN3(原位) / 2 MX(s) + 3 N2↑
  const halKey = fSet.has('Br2') ? 'Br' : fSet.has('Cl2') ? 'Cl' : fSet.has('I2') ? 'I' : null;
  const azM = fSet.has('N3Na') || fSet.has('NaN3')
    ? 'Na'
    : fSet.has('KN3')
      ? 'K'
      : fSet.has('LiN3')
        ? 'Li'
        : null;
  if (halKey && azM) {
    const dgMap: Record<string, [number, number, number]> = {
      Br_Na: [-885.4, -765.6, -349.0],
      Cl_Na: [-955.6, -865.6, -384.1],
      I_Na: [-759.6, -619.2, -286.1],
      Br_K: [-963.4, -845.6, -380.7],
      Cl_K: [-1019.0, -931.4, -408.5],
      I_K: [-851.8, -713.8, -324.9],
      Br_Li: [-894.0, -766.8, -342.0],
      Cl_Li: [-978.8, -881.2, -384.4],
      I_Li: [-750.6, -604.6, -270.3],
    };
    const [dgKj, dhKj, dgSalt] = dgMap[`${halKey}_${azM}`] ?? [-885.4, -765.6, -349.0];
    const mZh = azM === 'K' ? '钾' : azM === 'Li' ? '锂' : '钠';
    const xZh = halKey === 'Cl' ? '氯' : halKey === 'I' ? '碘' : '溴';
    const saltHill = azM === 'Na' ? `${halKey}Na` : azM === 'K' ? `${halKey}K` : `${halKey}Li`;
    return {
      mode: 'redox_thermodynamic',
      reacted: true,
      deltaGKj: dgKj,
      deltaHKj: dhKj,
      tempK: t,
      summaryZh: `温和稀释非水介质先生成极易爆${xZh}化叠氮（${halKey}N₃ + ${azM}${halKey}↓，Hassner 反应）；无烯烃捕获或受热/浓缩时自发爆炸分解为 2 ${azM}${halKey} + 3 N₂↑（ΔrG° ≈ ${dgKj} kJ/mol，严禁分离纯 ${halKey}N₃）`,
      equationText: `${halKey}₂ + 2 ${azM}N₃ -> 2 ${azM}${halKey}(s) + 3 N₂(g)`,
      products: [
        {
          formula: saltHill,
          displayFormula: `${azM}${halKey}`,
          smiles: `[${azM}+].[${halKey}-]`,
          nameZh: `${xZh}化${mZh}`,
          phase: 'solid',
          moles: 2,
          deltaGfKj: dgSalt,
        },
        {
          formula: 'N2',
          displayFormula: 'N2',
          smiles: 'N#N',
          nameZh: '氮气',
          phase: 'gas',
          moles: 3,
          deltaGfKj: 0.0,
        },
      ],
      diagnostics: ['Web/内核卤素-叠氮氧化还原热力学解（含爆炸性 XN₃ 警示）'],
    };
  }

  return {
    mode: 'none',
    reacted: false,
    deltaGKj: 0,
    deltaHKj: 0,
    tempK: t,
    summaryZh: '浏览器端仅支持常见无机示例热力学估算；完整 2,030 条 NASA9 GEM + 水相平衡请在桌面端运行',
    equationText: '',
    products: [],
    diagnostics: [],
  };
}

/** 缓存从 public/data/kb/thermo_gem.json 加载的 71 元素 / 1,556 物种紧凑热力学池 */
let webGemPoolCache: WasmGemThermoSpecies[] | null = null;
let webGemPoolPromise: Promise<WasmGemThermoSpecies[]> | null = null;

async function ensureWebGemSpeciesPool(): Promise<WasmGemThermoSpecies[]> {
  if (webGemPoolCache) return webGemPoolCache;
  if (webGemPoolPromise) return webGemPoolPromise;
  webGemPoolPromise = (async () => {
    try {
      let rawText: string | null = null;
      const proc = (globalThis as { process?: { versions?: { node?: string }; cwd?: () => string } }).process;
      const isNode = Boolean(proc?.versions?.node) && typeof window === 'undefined';
      if (isNode && proc?.cwd) {
        const fsSpec = 'node:' + 'fs';
        const pathSpec = 'node:' + 'path';
        const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
          readFileSync: (p: string, enc: string) => string;
          existsSync: (p: string) => boolean;
        };
        const pathMod = (await import(/* @vite-ignore */ pathSpec)) as {
          resolve: (...segs: string[]) => string;
        };
        const p = pathMod.resolve(proc.cwd(), 'public', 'data', 'kb', 'thermo_gem.json');
        if (fsMod.existsSync(p)) rawText = fsMod.readFileSync(p, 'utf8');
      } else if (typeof fetch === 'function') {
        const res = await fetch('./data/kb/thermo_gem.json');
        if (res.ok) rawText = await res.text();
      }
      if (!rawText) return [];
      const parsed = JSON.parse(rawText) as {
        species?: Array<[string, string, number, number, number, number, number]>;
      };
      const pool: WasmGemThermoSpecies[] = (parsed.species ?? []).map((row) => ({
        formulaAscii: row[0],
        phase: row[1] === 'g' ? 'gas' : 'condensed',
        hf298Kj: row[2],
        s298J: row[3],
        cp298J: row[4],
        tMinK: row[5],
        tMaxK: row[6],
      }));
      webGemPoolCache = pool;
      return pool;
    } catch {
      return [];
    }
  })();
  return webGemPoolPromise;
}

/** 预留端侧 ONNX 补偿接口 1：表外物种标准生成自由能 ΔfG°(298K) / ΔfH° / S° 预测，供 WASM GEM 动态注入 */
export interface OnnxThermoPrediction {
  formulaAscii: string;
  phase: 'gas' | 'condensed';
  hf298Kj: number;
  s298J: number;
  cp298J: number;
  confidence: number;
  modelName: string;
}

export async function predictThermoDeltaGfOnnx(
  _graph: ChemGraph,
  formulaAscii: string,
  phase: 'gas' | 'condensed' = 'condensed'
): Promise<OnnxThermoPrediction | null> {
  const res = await runThermoDgfOnnx(formulaAscii, phase);
  if (!res) return null;
  return {
    formulaAscii,
    phase,
    hf298Kj: res.hf298Kj,
    s298J: res.s298J,
    cp298J: res.cp298J,
    confidence: res.confidence,
    modelName: res.modelName,
  };
}

/** 端侧 ONNX 补偿接口 2：溶质–溶剂路易斯酸碱结合能 ΔE_bind 预测（校准溶剂冲突强弱分级） */
export interface OnnxSolventBindingPrediction {
  solvent: string;
  bindingEnergyKjMol: number;
  conflictSeverity: 'none' | 'mild_coordination' | 'fatal_decomposition';
  confidence: number;
  modelName: string;
}

export async function predictSolventBindingEnergyOnnx(
  graph: ChemGraph,
  solvent: string,
  tempK = 298.15
): Promise<OnnxSolventBindingPrediction | null> {
  const res = await runSolventBindOnnx(graph, solvent, tempK);
  if (!res) return null;
  return {
    solvent,
    bindingEnergyKjMol: res.bindingEnergyKjMol,
    conflictSeverity: res.conflictSeverity,
    confidence: res.confidence,
    modelName: res.modelName,
  };
}

/** 预留端侧 ONNX 补偿接口 3：Web 端活化能垒 ΔG‡ 与动力学排序（桥接现有 predictWebBarrier） */
export async function predictBarrierOnnx(
  smiles: string
): Promise<BarrierPredictionResult | null> {
  try {
    return await predictWebBarrier(smiles);
  } catch {
    return null;
  }
}

export {
  estimateVbtSaltThermoWasm,
  runAdcrExploreWasm,
  type WasmVbtSaltRequest,
  type WasmVbtSaltEstimate,
  type WasmAdcrExploreRequest,
  type WasmAdcrExploreResult,
};

export async function solveInorganicEquilibrium(
  req: InorganicEquilibriumRequest,
  extraSpecies?: WasmGemThermoSpecies[]
): Promise<InorganicEquilibriumResult> {
  if (isTauriRuntime()) {
    try {
      return await invoke<InorganicEquilibriumResult>('solve_inorganic_equilibrium', { req });
    } catch {
      // 回退到同源 WASM GEM
    }
  }
  // 与桌面端 inorganic_gem.rs 严格同序：先走 Mode B / B2（水相离子平衡、强酸-硫氰酸盐、卤素-叠氮盐）
  const modeB = solveInorganicEquilibriumBrowserFallback(req);
  if (modeB.mode !== 'none' && modeB.mode !== 'nasa9_gem') {
    return modeB;
  }
  // Mode A：Web / Node 端运行与桌面端同源的 Rust WASM GEM（71 元素 / 1,556 物种 thermo_gem.json + 可选 VBT/ONNX 表外物种）
  try {
    const pool = await ensureWebGemSpeciesPool();
    if (pool.length > 0 && (await ensureChemCoreWasm())) {
      const autoOnnxSpecies: WasmGemThermoSpecies[] = [];
      const onnxNotes: string[] = [];
      const knownSet = new Set(pool.map((s) => s.formulaAscii.toLowerCase()));
      for (const r of req.reactants) {
        const f = (r.formula || '').trim();
        if (!f || knownSet.has(f.toLowerCase())) continue;
        // 表外物种自动触发端侧 thermo_dgf_gnn.onnx 补偿估算
        const pred = await predictThermoDeltaGfOnnx({ id: f, revision: 0, atoms: [], bonds: [], overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] } }, f, 'condensed');
        if (pred) {
          autoOnnxSpecies.push({
            formulaAscii: pred.formulaAscii,
            phase: pred.phase,
            hf298Kj: pred.hf298Kj,
            s298J: pred.s298J,
            cp298J: pred.cp298J,
            tMinK: 200,
            tMaxK: 3000,
          });
          knownSet.add(f.toLowerCase());
          onnxNotes.push(`表外物种 ${f} 已由 ${pred.modelName} 补算 (ΔfH°=${pred.hf298Kj} kJ/mol, S°=${pred.s298J} J/mol·K)`);
        }
      }
      const mergedPool = [
        ...pool,
        ...(extraSpecies ?? []),
        ...autoOnnxSpecies,
      ];
      const wasmRes = await solveInorganicGemWasm({
        reactants: req.reactants.map((r) => ({
          formula: r.formula,
          moles: r.moles ?? 1,
          title: r.title ?? '',
          isExcess: Boolean(r.isExcess),
        })),
        tempK: req.tempK ?? 298.15,
        pressureBar: req.pressureBar ?? 1.0,
        solvent: req.solvent ?? 'neat',
        speciesPool: mergedPool,
      });
      if (wasmRes.reacted || wasmRes.missingElements.length > 0) {
        return {
          mode: 'nasa9_gem',
          reacted: wasmRes.reacted,
          deltaGKj: wasmRes.deltaGKj,
          deltaHKj: wasmRes.deltaHKj,
          tempK: wasmRes.tempK,
          summaryZh: wasmRes.summaryZh,
          equationText: wasmRes.equationText,
          products: wasmRes.products.map((p) => ({
            formula: p.formula,
            displayFormula: p.formula,
            smiles: '',
            nameZh: p.formula,
            phase: p.phase,
            moles: p.moles,
            deltaGfKj: p.deltaGfKj,
          })),
          spectatorFormulas: wasmRes.spectatorFormulas,
          diagnostics: [...wasmRes.diagnostics, ...onnxNotes],
        };
      }
    }
  } catch {
    // WASM 不可用时回退轻量 JS
  }
  return modeB;
}

export interface InorganicSweepRequest {
  reactants: InorganicReactantInput[];
  tMinK: number;
  tMaxK: number;
  steps?: number;
  pressureBar?: number;
  solvent?: string;
}

export interface InorganicSweepSpeciesPoint {
  formula: string;
  displayFormula: string;
  nameZh: string;
  phase: string;
  moles: number;
}

export interface InorganicSweepPoint {
  tempK: number;
  deltaGKj: number;
  deltaHKj: number;
  gasMoles: number;
  reacted: boolean;
  species: InorganicSweepSpeciesPoint[];
}

export interface InorganicSweepResult {
  mode: string;
  pressureBar: number;
  transitionTempK: number | null;
  speciesKeys: string[];
  points: InorganicSweepPoint[];
  summaryZh: string;
}

export async function sweepInorganicEquilibrium(
  request: InorganicSweepRequest
): Promise<InorganicSweepResult | null> {
  if (isTauriRuntime()) {
    try {
      return await invoke<InorganicSweepResult>('sweep_inorganic_equilibrium', { request });
    } catch {
      // 回退到 Web WASM 71 元素 GEM 扫描
    }
  }
  try {
    const pool = await ensureWebGemSpeciesPool();
    if (pool.length === 0 || !(await ensureChemCoreWasm())) return null;
    const tMin = Math.max(150, request.tMinK);
    const tMax = Math.max(tMin + 20, request.tMaxK);
    const steps = Math.max(5, Math.min(45, request.steps ?? 25));
    const pressureBar = request.pressureBar ?? 1.0;
    const points: InorganicSweepPoint[] = [];
    const keySet = new Set<string>();
    let transitionTempK: number | null = null;
    let prevReacted: boolean | null = null;

    for (let i = 0; i < steps; i++) {
      const tempK = Math.round((tMin + ((tMax - tMin) * i) / (steps - 1)) * 10) / 10;
      const res = await solveInorganicGemWasm({
        reactants: request.reactants.map((r) => ({
          formula: r.formula,
          moles: r.moles ?? 1,
          title: r.title ?? '',
          isExcess: Boolean(r.isExcess),
        })),
        tempK,
        pressureBar,
        solvent: request.solvent ?? 'neat',
        speciesPool: pool,
      });
      if (res.missingElements.length > 0) {
        return null;
      }
      if (prevReacted !== null && prevReacted !== res.reacted && transitionTempK === null) {
        transitionTempK = tempK;
      }
      prevReacted = res.reacted;
      const species: InorganicSweepSpeciesPoint[] = res.reacted
        ? res.products.map((p) => {
            keySet.add(p.formula);
            return {
              formula: p.formula,
              displayFormula: p.formula,
              nameZh: p.formula,
              phase: p.phase,
              moles: p.moles,
            };
          })
        : request.reactants.map((r) => {
            keySet.add(r.formula);
            return {
              formula: r.formula,
              displayFormula: r.formula,
              nameZh: r.title || r.formula,
              phase: 'condensed',
              moles: r.moles ?? 1,
            };
          });
      const gasMoles = species
        .filter((s) => s.phase === 'gas')
        .reduce((acc, s) => acc + s.moles, 0);
      points.push({
        tempK,
        deltaGKj: res.deltaGKj,
        deltaHKj: res.deltaHKj,
        gasMoles: Math.round(gasMoles * 1000) / 1000,
        reacted: res.reacted,
        species,
      });
    }

    return {
      mode: 'wasm_gem_sweep',
      pressureBar,
      transitionTempK,
      speciesKeys: Array.from(keySet),
      points,
      summaryZh: `WASM 71 元素 GEM 连续温度扫描（${tMin.toFixed(0)}–${tMax.toFixed(0)} K，P = ${pressureBar} bar，共 ${steps} 点）${transitionTempK ? `，热力学转折点 ≈ ${transitionTempK.toFixed(0)} K` : ''}`,
    };
  } catch {
    return null;
  }
}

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

export type MirrorAccelMode = 'auto' | 'manual' | 'off';

export type NetworkProxyMode = 'none' | 'system' | 'manual';

export interface NetworkProxyStatus {
  mode: NetworkProxyMode;
  url: string;
  effectiveProxy: string | null;
  systemProxy: string | null;
}

export async function setNetworkProxy(
  mode: NetworkProxyMode,
  url: string
): Promise<NetworkProxyStatus | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<NetworkProxyStatus>('set_network_proxy', { mode, url });
  } catch {
    return null;
  }
}

export async function getNetworkProxy(): Promise<NetworkProxyStatus | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<NetworkProxyStatus>('get_network_proxy');
  } catch {
    return null;
  }
}

export const DEFAULT_MODEL_DOWNLOAD_MIRRORS: string[] = [
  'https://gh-proxy.com/',
  'https://gh.llkk.cc/',
  'https://ghfast.top/',
  'https://mirror.ghproxy.com/',
];

export interface ModelDownloadOptions {
  mirrorMode?: MirrorAccelMode;
  mirrorUrls?: string[];
}

export async function downloadOnnxSuiteModel(
  modelKey: string,
  options?: ModelDownloadOptions
): Promise<OnnxSuiteStatus> {
  if (!isTauriRuntime()) {
    return downloadWebOnnxSuiteModel(modelKey);
  }
  return invoke<OnnxSuiteStatus>('download_onnx_suite_model', {
    modelKey,
    mirrorMode: options?.mirrorMode ?? 'auto',
    mirrorUrls: options?.mirrorUrls ?? DEFAULT_MODEL_DOWNLOAD_MIRRORS,
  });
}

export async function downloadOnnxSuiteTier(
  tier: 'lite' | 'standard' | 'extended',
  options?: ModelDownloadOptions
): Promise<OnnxSuiteStatus> {
  if (!isTauriRuntime()) {
    return downloadWebOnnxSuiteTier(tier);
  }
  return invoke<OnnxSuiteStatus>('download_onnx_suite_tier', {
    tier,
    mirrorMode: options?.mirrorMode ?? 'auto',
    mirrorUrls: options?.mirrorUrls ?? DEFAULT_MODEL_DOWNLOAD_MIRRORS,
  });
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  currentSha?: string;
  latestSha?: string | null;
  updateReason?: 'newer_version' | 'newer_build' | 'up_to_date';
  assetUpdatedAt?: string | null;
  assetSize?: number | null;
  releaseNotes: string;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
}

export function compareSemverStrings(a: string, b: string): number {
  const parse = (s: string) => {
    const cleaned = s.trim().replace(/^v/i, '').split('+')[0];
    const dashIdx = cleaned.indexOf('-');
    const coreStr = dashIdx >= 0 ? cleaned.slice(0, dashIdx) : cleaned;
    const preStr = dashIdx >= 0 ? cleaned.slice(dashIdx + 1) : '';
    const core = coreStr.split('.').map((x) => parseInt(x, 10) || 0);
    const pre = preStr ? preStr.split('.').filter(Boolean) : [];
    return { core, pre };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa.core[i] ?? 0) - (pb.core[i] ?? 0);
    if (diff !== 0) return diff;
  }
  // SemVer 2.0: 正式版 > 预发布版
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1;
  if (pb.pre.length === 0) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i += 1) {
    const ia = pa.pre[i];
    const ib = pb.pre[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    const na = /^\d+$/.test(ia) ? parseInt(ia, 10) : null;
    const nb = /^\d+$/.test(ib) ? parseInt(ib, 10) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na - nb;
    } else if (na !== null) {
      return -1;
    } else if (nb !== null) {
      return 1;
    } else if (ia !== ib) {
      return ia < ib ? -1 : 1;
    }
  }
  return 0;
}

export async function checkAppUpdate(): Promise<AppUpdateInfo> {
  if (isTauriRuntime()) {
    return invoke<AppUpdateInfo>('check_app_update');
  }
  const currentVersion =
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.6.1';
  const resp = await fetch('https://api.github.com/repos/Moscenk/Carbene/releases/latest', {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!resp.ok) {
    throw new Error(`检查更新失败（HTTP ${resp.status}）`);
  }
  const data = (await resp.json()) as {
    tag_name?: string;
    html_url?: string;
    body?: string;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  };
  const latestVersion = (data.tag_name || currentVersion).replace(/^v/i, '');
  const exeAsset = (data.assets ?? []).find(
    (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.exe')
  );
  return {
    currentVersion,
    latestVersion,
    hasUpdate: compareSemverStrings(latestVersion, currentVersion) > 0,
    releaseNotes: (data.body || '').trim(),
    releaseUrl: data.html_url || 'https://github.com/Moscenk/Carbene/releases/latest',
    downloadUrl: exeAsset?.browser_download_url ?? null,
    assetName: exeAsset?.name ?? null,
  };
}

export async function downloadAndApplyUpdate(
  downloadUrl: string,
  options?: ModelDownloadOptions
): Promise<string> {
  if (!isTauriRuntime()) {
    window.open(downloadUrl, '_blank', 'noopener,noreferrer');
    return '已打开新版下载链接；Web 端刷新页面即可加载最新静态资源。';
  }
  return invoke<string>('download_and_apply_update', {
    downloadUrl,
    mirrorMode: options?.mirrorMode ?? 'auto',
    mirrorUrls: options?.mirrorUrls ?? DEFAULT_MODEL_DOWNLOAD_MIRRORS,
  });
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
  req: import('./chemCoreWasm').WasmAdcrExploreRequest
): Promise<import('./chemCoreWasm').WasmAdcrExploreResult> {
  if (isTauriRuntime()) {
    return invoke<import('./chemCoreWasm').WasmAdcrExploreResult>('chem_run_adcr_explore', { req });
  }
  const { runAdcrExploreWasm } = await import('./chemCoreWasm');
  return runAdcrExploreWasm(req);
}
