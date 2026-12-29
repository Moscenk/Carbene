/**
 * Desktop system integration wrappers (autostart, minimize-to-tray, updater progress).
 * Placed in src/services/ to keep src/kernel/ strictly focused on chemistry logic.
 */
import { invoke } from '@tauri-apps/api/core';
import { compareSemverStrings, isTauriRuntime } from '../kernel/kernelBridge';

export type UpdateReason = 'newer_version' | 'newer_build' | 'up_to_date';

export interface UpdateProgressPayload {
  downloaded: number;
  total: number;
  percent: number;
}

/**
 * Pure update comparison supporting both SemVer bumps and same-version overwritten releases
 * (via commit SHA difference or asset timestamp newer than local build epoch by > 180s).
 */
export function evaluateUpdateStatus(params: {
  currentVersion: string;
  currentSha: string;
  latestVersion: string;
  latestSha?: string | null;
  buildEpoch?: number;
  assetEpoch?: number;
}): { hasUpdate: boolean; reason: UpdateReason } {
  const cmp = compareSemverStrings(params.latestVersion, params.currentVersion);
  if (cmp > 0) {
    return { hasUpdate: true, reason: 'newer_version' };
  }
  if (cmp === 0) {
    const curSha = (params.currentSha || '').trim().toLowerCase();
    const latSha = (params.latestSha || '').trim().toLowerCase();
    if (
      curSha &&
      curSha !== 'dev' &&
      latSha &&
      !latSha.startsWith(curSha) &&
      !curSha.startsWith(latSha)
    ) {
      return { hasUpdate: true, reason: 'newer_build' };
    }
    const bEpoch = params.buildEpoch ?? 0;
    const aEpoch = params.assetEpoch ?? 0;
    if (bEpoch > 0 && aEpoch > bEpoch + 180) {
      return { hasUpdate: true, reason: 'newer_build' };
    }
  }
  return { hasUpdate: false, reason: 'up_to_date' };
}

export async function getAutostartEnabled(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    return await invoke<boolean>('get_autostart_enabled');
  } catch {
    return false;
  }
}

export async function setAutostartEnabled(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>('set_autostart_enabled', { enabled });
}

export async function setMinimizeToTrayNative(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return enabled;
  try {
    return await invoke<boolean>('set_minimize_to_tray', { enabled });
  } catch {
    return enabled;
  }
}

export async function listenUpdateProgress(
  cb: (p: UpdateProgressPayload) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return listen<UpdateProgressPayload>('carbene://update-progress', (ev) => {
    if (ev.payload) cb(ev.payload);
  });
}

export async function listenTrayCheckUpdate(cb: () => void): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return listen('carbene://check-update', () => cb());
}
