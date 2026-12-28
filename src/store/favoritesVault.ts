import type {
  CanvasNode,
  CanvasScratchpad,
  ChemGraph,
  ReactionEdge,
} from '../kernel/types';

export type FavoriteEntryKind =
  | 'substance'
  | 'reaction'
  | 'condition'
  | 'atlas'
  | 'scratchpad';

export interface FavoriteSubstancePayload {
  nameZh: string;
  nameEn?: string;
  smiles: string;
  formula?: string;
  cas?: string;
  mw?: number;
  category?: string;
  graphSnapshot?: ChemGraph;
}

export interface FavoriteReactionPayload {
  equationText: string;
  solvent?: string;
  tempK?: number;
  nodesSnapshot: CanvasNode[];
  edgesSnapshot: ReactionEdge[];
}

export interface FavoriteConditionPayload {
  solvent: string;
  tempK: number;
  pressureBar: number;
  lightMode: 'none' | 'dark' | 'ir' | 'vis' | 'uva' | 'uvb' | 'uvc' | 'uv' | 'visible';
  wavelengthNm: number | null;
  catalyst?: string;
  equiv?: number;
}

export interface FavoriteAtlasPayload {
  atlasId: string;
  nameZh: string;
  nameEn?: string;
  category?: string;
  reactionFormula?: string;
}

export interface FavoriteScratchpadPayload {
  scratchpadSnapshot: CanvasScratchpad;
  previewText: string;
  noteCount: number;
  cardCount: number;
  imageCount: number;
}

export interface FavoriteEntryBase {
  id: string;
  kind: FavoriteEntryKind;
  title: string;
  subtitle?: string;
  folder?: string;
  note?: string;
  pinned?: boolean;
  createdAt: number;
}

export type FavoriteEntry =
  | (FavoriteEntryBase & { kind: 'substance'; payload: FavoriteSubstancePayload })
  | (FavoriteEntryBase & { kind: 'reaction'; payload: FavoriteReactionPayload })
  | (FavoriteEntryBase & { kind: 'condition'; payload: FavoriteConditionPayload })
  | (FavoriteEntryBase & { kind: 'atlas'; payload: FavoriteAtlasPayload })
  | (FavoriteEntryBase & { kind: 'scratchpad'; payload: FavoriteScratchpadPayload });

export interface LegacyFavoriteSubstanceItem {
  id: string;
  nameZh: string;
  nameEn?: string;
  smiles: string;
  formula?: string;
  cas?: string;
  mw?: number;
  category?: string;
}

export const FAVORITES_V1_STORAGE_KEY = 'carbene.favorites.v1';
export const FAVORITES_V2_STORAGE_KEY = 'carbene.favorites.v2';

export function deepCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function favoriteEntryDedupKey(entry: FavoriteEntry): string {
  switch (entry.kind) {
    case 'substance':
      return `sub:${(entry.payload.smiles || '').trim()}|${(entry.payload.nameZh || '').trim().toLowerCase()}`;
    case 'atlas':
      return `atlas:${entry.payload.atlasId}`;
    case 'condition':
      return `cond:${entry.payload.solvent}|${Math.round(entry.payload.tempK * 10)}|${entry.payload.pressureBar}|${entry.payload.lightMode}|${entry.payload.wavelengthNm ?? ''}|${entry.payload.catalyst ?? ''}`;
    case 'reaction':
      return `rxn:${(entry.payload.equationText || '').trim().toLowerCase()}|${entry.payload.nodesSnapshot.length}|${entry.payload.edgesSnapshot.length}`;
    case 'scratchpad':
      return `pad:${entry.id}`;
  }
}

function isValidFavoriteEntry(raw: unknown): raw is FavoriteEntry {
  if (!raw || typeof raw !== 'object') return false;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id.trim()) return false;
  if (typeof o.title !== 'string' || !o.title.trim()) return false;
  if (!o.payload || typeof o.payload !== 'object') return false;
  const p = o.payload as Record<string, unknown>;
  switch (o.kind) {
    case 'substance':
      return typeof p.smiles === 'string' && p.smiles.trim().length > 0 && typeof p.nameZh === 'string';
    case 'reaction':
      return Array.isArray(p.nodesSnapshot) && Array.isArray(p.edgesSnapshot);
    case 'condition':
      return typeof p.solvent === 'string' && typeof p.tempK === 'number';
    case 'atlas':
      return typeof p.atlasId === 'string' && p.atlasId.trim().length > 0;
    case 'scratchpad':
      return Boolean(p.scratchpadSnapshot && typeof p.scratchpadSnapshot === 'object');
    default:
      return false;
  }
}

export function migrateV1ToV2Entries(items: LegacyFavoriteSubstanceItem[]): FavoriteEntry[] {
  const now = Date.now();
  return items
    .filter((x) => x && typeof x.nameZh === 'string' && typeof x.smiles === 'string' && x.smiles.trim())
    .map((x, idx) => ({
      id: x.id || `fav-sub-mig-${now}-${idx}`,
      kind: 'substance' as const,
      title: x.nameZh,
      subtitle: x.formula || x.nameEn || undefined,
      folder: x.category || undefined,
      createdAt: now - idx,
      payload: {
        nameZh: x.nameZh,
        nameEn: x.nameEn,
        smiles: x.smiles,
        formula: x.formula,
        cas: x.cas,
        mw: x.mw,
        category: x.category,
      },
    }));
}

export function deriveLegacyFavoriteSubstances(entries: FavoriteEntry[]): LegacyFavoriteSubstanceItem[] {
  const out: LegacyFavoriteSubstanceItem[] = [];
  for (const e of entries) {
    if (e.kind !== 'substance') continue;
    out.push({
      id: e.id,
      nameZh: e.payload.nameZh,
      nameEn: e.payload.nameEn,
      smiles: e.payload.smiles,
      formula: e.payload.formula,
      cas: e.payload.cas,
      mw: e.payload.mw,
      category: e.folder || e.payload.category,
    });
  }
  return out;
}

export function mergeFavoriteEntryLists(
  primary: FavoriteEntry[],
  secondary: FavoriteEntry[]
): FavoriteEntry[] {
  const seen = new Set<string>();
  const out: FavoriteEntry[] = [];
  for (const item of [...primary, ...secondary]) {
    const key = favoriteEntryDedupKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function loadPersistedFavoriteEntries(): FavoriteEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  let v2: FavoriteEntry[] = [];
  try {
    const rawV2 = window.localStorage.getItem(FAVORITES_V2_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray((parsed as { entries?: unknown[] }).entries)
          ? (parsed as { entries: unknown[] }).entries
          : [];
      v2 = arr.filter(isValidFavoriteEntry);
    }
  } catch {
    // ignore corrupt v2
  }
  let v1: FavoriteEntry[] = [];
  try {
    const rawV1 = window.localStorage.getItem(FAVORITES_V1_STORAGE_KEY);
    if (rawV1) {
      const parsed = JSON.parse(rawV1);
      if (Array.isArray(parsed)) {
        v1 = migrateV1ToV2Entries(parsed as LegacyFavoriteSubstanceItem[]);
      }
    }
  } catch {
    // ignore corrupt v1
  }
  return mergeFavoriteEntryLists(v2, v1);
}

export function savePersistedFavoriteEntries(entries: FavoriteEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(FAVORITES_V2_STORAGE_KEY, JSON.stringify(entries));
    window.localStorage.setItem(
      FAVORITES_V1_STORAGE_KEY,
      JSON.stringify(deriveLegacyFavoriteSubstances(entries))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function serializeFavoritesExport(entries: FavoriteEntry[]): string {
  return JSON.stringify(
    {
      format: 'carbene-favorites',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      entries,
    },
    null,
    2
  );
}

export function parseFavoritesImportJson(rawJson: string): {
  ok: boolean;
  entries: FavoriteEntry[];
  message: string;
} {
  try {
    const parsed = JSON.parse(rawJson);
    let candidateArr: unknown[] | null = null;
    if (Array.isArray(parsed)) {
      candidateArr = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.entries)) candidateArr = obj.entries;
      else if (Array.isArray(obj.favoriteEntries)) candidateArr = obj.favoriteEntries;
      else if (Array.isArray(obj.favoriteSubstances)) candidateArr = obj.favoriteSubstances;
    }
    if (!candidateArr) {
      return { ok: false, entries: [], message: '收藏夹 JSON 格式不正确：未找到 entries 数组' };
    }
    const validV2 = candidateArr.filter(isValidFavoriteEntry);
    if (validV2.length > 0) {
      return {
        ok: true,
        entries: validV2.map((e) => deepCloneJson(e)),
        message: `解析到 ${validV2.length} 项收藏记录`,
      };
    }
    const migV1 = migrateV1ToV2Entries(candidateArr as LegacyFavoriteSubstanceItem[]);
    if (migV1.length > 0) {
      return {
        ok: true,
        entries: migV1,
        message: `从旧版格式迁移并解析到 ${migV1.length} 项物质收藏`,
      };
    }
    return { ok: false, entries: [], message: '未找到有效的收藏条目' };
  } catch {
    return { ok: false, entries: [], message: '收藏夹 JSON 解析失败' };
  }
}
