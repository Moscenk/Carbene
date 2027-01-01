import { invoke } from '@tauri-apps/api/core';
import { embedSmartPngLocal, extractSmartPngLocal } from '../dagAndExport';
import { downloadWebOnnxSuiteModel, downloadWebOnnxSuiteTier } from '../webOnnxSuite';
import type { CanvasDocument, SavedProjectSummary } from '../types';
import { isTauriRuntime, type OpenedFilePayload } from './shared';
import type { OnnxSuiteStatus } from './models';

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


export interface PortableInfo {
  isPortable: boolean;
  dataDir: string;
  dbPath: string;
  configPath: string;
  modelsDir: string;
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
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.6.5';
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

