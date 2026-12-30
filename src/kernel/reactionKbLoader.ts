/**
 * 外置可扩展反应机理知识库加载器 (data/kb/*.json + 用户自定义词条)
 * - 默认按需加载 public/data/kb/reactions_extended.json（132 条科研级人名反应/偶联/周环/重排模板）
 * - Tauri 桌面端自动扫描 <exe_dir>/data/kb/*.json 并合并（方便用户直接导入 PMechDB / ORD JSON 数据包）
 * - 支持在浏览器/桌面端通过 UI 增删、导入、导出自定义反应词条（持久化于 localStorage + 桌面 data/kb/custom.json）
 */

import type { MechanismStep, ReactionCategory, ReactionKbEntry } from '../data/reactionKnowledgeBase';

export interface SerializedReactionKbEntry {
  id: string;
  nameZh: string;
  nameEn: string;
  category: ReactionCategory;
  smirks: string;
  sourceRef: string;
  typicalReagents: string;
  reagentPattern: string;
  typicalDeltaHKj: number;
  typicalDeltaSJ: number;
  conditionsNote: string;
  selectivity: string;
  steps: MechanismStep[];
  isCustom?: boolean;
}

export interface SerializedReactionKbPack {
  version?: string;
  source?: string;
  entries: SerializedReactionKbEntry[];
}

const CUSTOM_KB_STORAGE_KEY = 'carbene.custom_reaction_kb.v1';

let extendedEntries: ReactionKbEntry[] = [];
let customEntries: ReactionKbEntry[] = [];
let extendedLoaded = false;
let loadingPromise: Promise<number> | null = null;
let loadedSources: string[] = ['内置核心 (24)'];
const rxnListeners = new Set<() => void>();

function notifyRxnListeners(): void {
  for (const fn of rxnListeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

export function subscribeReactionKbLoaded(fn: () => void): () => void {
  rxnListeners.add(fn);
  return () => { rxnListeners.delete(fn); };
}

function compilePattern(pattern: string): RegExp {
  try {
    return new RegExp(pattern || 'a^', 'i');
  } catch {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(escaped || 'a^', 'i');
  }
}

export function deserializeReactionEntry(raw: SerializedReactionKbEntry): ReactionKbEntry {
  return {
    id: raw.id.trim(),
    nameZh: raw.nameZh.trim(),
    nameEn: (raw.nameEn || raw.nameZh).trim(),
    category: raw.category || '偶联/重排 (Coupling & Rearrangement)',
    smirks: raw.smirks || '',
    sourceRef: raw.sourceRef || (raw.isCustom ? '用户自定义 KB' : 'External data/kb'),
    typicalReagents: raw.typicalReagents || '',
    reagentRegex: compilePattern(raw.reagentPattern || raw.typicalReagents || raw.nameEn),
    typicalDeltaHKj: Number.isFinite(raw.typicalDeltaHKj) ? raw.typicalDeltaHKj : 78,
    typicalDeltaSJ: Number.isFinite(raw.typicalDeltaSJ) ? raw.typicalDeltaSJ : -80,
    conditionsNote: raw.conditionsNote || '',
    selectivity: raw.selectivity || '',
    steps: Array.isArray(raw.steps) && raw.steps.length > 0
      ? raw.steps
      : [{ title: '关键反应步骤', arrowSummary: raw.smirks || '反应转化', detail: raw.conditionsNote || raw.selectivity || '参见文献机理。' }],
  };
}

export function serializeReactionEntry(entry: ReactionKbEntry, isCustom = false): SerializedReactionKbEntry {
  return {
    id: entry.id,
    nameZh: entry.nameZh,
    nameEn: entry.nameEn,
    category: entry.category,
    smirks: entry.smirks,
    sourceRef: entry.sourceRef,
    typicalReagents: entry.typicalReagents,
    reagentPattern: entry.reagentRegex.source,
    typicalDeltaHKj: entry.typicalDeltaHKj,
    typicalDeltaSJ: entry.typicalDeltaSJ,
    conditionsNote: entry.conditionsNote,
    selectivity: entry.selectivity,
    steps: entry.steps,
    ...(isCustom ? { isCustom: true } : {}),
  };
}

function hydrateCustomFromStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(CUSTOM_KB_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as SerializedReactionKbEntry[] | SerializedReactionKbPack;
    const list = Array.isArray(parsed) ? parsed : (parsed.entries ?? []);
    customEntries = list
      .filter((e) => e && typeof e.id === 'string' && typeof e.nameZh === 'string')
      .map((e) => deserializeReactionEntry({ ...e, isCustom: true }));
  } catch {
    // ignore corrupt localStorage
  }
}

function persistCustomToStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const serialized = customEntries.map((e) => serializeReactionEntry(e, true));
    window.localStorage.setItem(CUSTOM_KB_STORAGE_KEY, JSON.stringify(serialized));
  } catch {
    // ignore quota error
  }
}

hydrateCustomFromStorage();

/** 直接注入已解析的 JSON 反应数据包（用于外部文件导入、桌面 data/kb 加载或单元测试） */
export function registerReactionKbPack(pack: SerializedReactionKbPack | SerializedReactionKbEntry[], sourceLabel?: string): number {
  const rawList = Array.isArray(pack) ? pack : (pack.entries ?? []);
  const map = new Map<string, ReactionKbEntry>();
  for (const e of extendedEntries) map.set(e.id, e);
  let added = 0;
  for (const raw of rawList) {
    if (!raw || typeof raw.id !== 'string' || typeof raw.nameZh !== 'string') continue;
    const entry = deserializeReactionEntry(raw);
    if (!map.has(entry.id)) added += 1;
    map.set(entry.id, entry);
  }
  extendedEntries = Array.from(map.values());
  extendedLoaded = true;
  if (sourceLabel && !loadedSources.includes(sourceLabel)) {
    loadedSources.push(sourceLabel);
  }
  if (added > 0) notifyRxnListeners();
  return added;
}

/** 按需加载内置扩展库 public/data/kb/reactions_extended.json + 桌面端 data/kb/*.json */
export async function ensureExtendedReactionKbLoaded(): Promise<number> {
  if (extendedLoaded && extendedEntries.length > 0) return extendedEntries.length;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    // 1. 浏览器 / Vite 静态资源加载 public/data/kb/reactions_extended.json
    if (typeof fetch === 'function') {
      try {
        const res = await fetch('./data/kb/reactions_extended.json');
        if (res.ok) {
          const pack = (await res.json()) as SerializedReactionKbPack;
          registerReactionKbPack(pack, `data/kb/reactions_extended.json (${pack.entries?.length ?? 0})`);
        }
      } catch {
        // 离线或 Node 环境下忽略
      }
    }

    // 2. Tauri 桌面端自动扫描 <exe_dir>/data/kb/*.json
    try {
      const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core');
        const files = await invoke<Array<{ fileName: string; content: string }>>('list_data_subdir_json', {
          subdir: 'kb',
        });
        for (const f of files) {
          if (/^(substance|template)/i.test(f.fileName)) continue;
          try {
            const parsed = JSON.parse(f.content) as SerializedReactionKbPack | SerializedReactionKbEntry[];
            registerReactionKbPack(parsed, `data/kb/${f.fileName}`);
          } catch {
            // skip invalid json
          }
        }
      }
    } catch {
      // non-tauri or command unavailable
    }

    extendedLoaded = true;
    notifyRxnListeners();
    return extendedEntries.length;
  })();

  try {
    return await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

export function getExternalAndCustomReactionEntries(): ReactionKbEntry[] {
  const map = new Map<string, ReactionKbEntry>();
  for (const e of extendedEntries) map.set(e.id, e);
  for (const e of customEntries) map.set(e.id, e);
  return Array.from(map.values());
}

export function getCustomReactionEntries(): ReactionKbEntry[] {
  return [...customEntries];
}

export function addCustomReactionEntry(raw: SerializedReactionKbEntry): ReactionKbEntry {
  const entry = deserializeReactionEntry({ ...raw, isCustom: true });
  customEntries = [...customEntries.filter((e) => e.id !== entry.id), entry];
  persistCustomToStorage();
  return entry;
}

export function removeCustomReactionEntry(id: string): void {
  customEntries = customEntries.filter((e) => e.id !== id);
  persistCustomToStorage();
}

export function importCustomReactionKbJson(jsonText: string): { imported: number; error?: string } {
  try {
    const parsed = JSON.parse(jsonText) as SerializedReactionKbPack | SerializedReactionKbEntry[];
    const list = Array.isArray(parsed) ? parsed : (parsed.entries ?? []);
    if (!Array.isArray(list) || list.length === 0) {
      return { imported: 0, error: 'JSON 中未找到有效的 entries 数组' };
    }
    let count = 0;
    for (const raw of list) {
      if (raw && typeof raw.id === 'string' && typeof raw.nameZh === 'string') {
        addCustomReactionEntry(raw);
        count += 1;
      }
    }
    return { imported: count };
  } catch (e) {
    return { imported: 0, error: e instanceof Error ? e.message : 'JSON 解析失败' };
  }
}

export function exportCustomReactionKbJson(entries: ReactionKbEntry[] = customEntries): string {
  const pack: SerializedReactionKbPack = {
    version: '1.0.0',
    source: 'Carbene Custom Reaction KB',
    entries: entries.map((e) => serializeReactionEntry(e, true)),
  };
  return JSON.stringify(pack, null, 2);
}

export function getReactionKbStats(): {
  extendedCount: number;
  customCount: number;
  loadedSources: string[];
} {
  return {
    extendedCount: extendedEntries.length,
    customCount: customEntries.length,
    loadedSources: [...loadedSources],
  };
}
