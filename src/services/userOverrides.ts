/**
 * 本地用户纠错记忆（user_overrides）：
 * - 允许用户为任意化合物覆写自定义中文俗名（L0 最高优先级，高于本地百科、PubChem 与规则系统命名）；
 * - 在 Tauri 桌面端自动持久化至 `data/user_overrides.sqlite`，在 Web 端自动回退至 `localStorage`；
 * - 同步内存缓存保证 `resolveStructureNameSync` 零延迟命中。
 */

import { isTauriRuntime } from '../kernel/kernelBridge';

async function tauriInvoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export interface UserNameOverrideEntry {
  key: string; // 规范化 SMILES 或分子式键
  customNameZh: string;
  customNameEn?: string;
  updatedAt: number;
}

const STORAGE_KEY = 'carbene_user_name_overrides_v1';
const memoryOverrides = new Map<string, UserNameOverrideEntry>();
let hydrated = false;

function normalizeOverrideKey(rawKey: string): string {
  return rawKey.trim().replace(/\s+/g, '');
}

function hydrateFromLocalStorage(): void {
  if (hydrated) return;
  hydrated = true;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as UserNameOverrideEntry[];
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item?.key && item?.customNameZh) {
          memoryOverrides.set(normalizeOverrideKey(item.key), item);
        }
      }
    }
  } catch {
    // ignore storage parse error
  }
}

function persistToLocalStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...memoryOverrides.values()]));
  } catch {
    // ignore quota error
  }
}

/** 同步读取 L0 用户纠错俗名（零延迟，供 resolveStructureNameSync 直接调用） */
export function getUserOverrideNameSync(keys: Array<string | undefined | null>): UserNameOverrideEntry | null {
  hydrateFromLocalStorage();
  for (const k of keys) {
    if (!k) continue;
    const hit = memoryOverrides.get(normalizeOverrideKey(k));
    if (hit) return hit;
  }
  return null;
}

/** 列出当前全部用户自定义俗名记忆 */
export function listUserOverridesSync(): UserNameOverrideEntry[] {
  hydrateFromLocalStorage();
  return [...memoryOverrides.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** 写入或更新用户纠错俗名，并异步持久化到 Tauri SQLite (`data/user_overrides.sqlite`) */
export async function setUserOverrideName(
  key: string,
  customNameZh: string,
  customNameEn?: string
): Promise<UserNameOverrideEntry> {
  hydrateFromLocalStorage();
  const normKey = normalizeOverrideKey(key);
  const entry: UserNameOverrideEntry = {
    key: normKey,
    customNameZh: customNameZh.trim(),
    customNameEn: customNameEn?.trim() || undefined,
    updatedAt: Date.now(),
  };
  memoryOverrides.set(normKey, entry);
  persistToLocalStorage();

  if (isTauriRuntime()) {
    try {
      await tauriInvoke('save_user_override', {
        key: entry.key,
        customNameZh: entry.customNameZh,
        customNameEn: entry.customNameEn ?? null,
      });
    } catch {
      // 保留内存与 localStorage 兜底
    }
  }
  return entry;
}

/** 删除一条用户纠错俗名 */
export async function deleteUserOverrideName(key: string): Promise<void> {
  hydrateFromLocalStorage();
  const normKey = normalizeOverrideKey(key);
  memoryOverrides.delete(normKey);
  persistToLocalStorage();

  if (isTauriRuntime()) {
    try {
      await tauriInvoke('delete_user_override', { key: normKey });
    } catch {
      // ignore
    }
  }
}

/** 应用启动时从 Tauri SQLite (`data/user_overrides.sqlite`) 同步加载用户自定义俗名 */
export async function hydrateUserOverridesFromBackend(): Promise<number> {
  hydrateFromLocalStorage();
  if (!isTauriRuntime()) return memoryOverrides.size;
  try {
    const rows = await tauriInvoke<Array<{ key: string; custom_name_zh: string; custom_name_en?: string | null; updated_at: number }>>(
      'load_user_overrides',
      {}
    );
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (r?.key && r?.custom_name_zh) {
          memoryOverrides.set(normalizeOverrideKey(r.key), {
            key: normalizeOverrideKey(r.key),
            customNameZh: r.custom_name_zh,
            customNameEn: r.custom_name_en || undefined,
            updatedAt: r.updated_at || Date.now(),
          });
        }
      }
      persistToLocalStorage();
    }
  } catch {
    // ignore backend error
  }
  return memoryOverrides.size;
}

/** 仅用于单元测试重置内存状态 */
export function _resetUserOverridesForTest(): void {
  memoryOverrides.clear();
  hydrated = true;
}
