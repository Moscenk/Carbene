/**
 * Focused workspace slice: `.r2c` project serialization and tab persistence helpers.
 */
import type { CanvasDocument } from '../../kernel/types';

export const R2C_FORMAT_TAG = 'carbene-r2c';
export const TABS_STORAGE_KEY = 'carbene_workspace_tabs_v1';
export const TAB_FILE_PATHS_STORAGE_KEY = 'carbene_tab_file_paths_v1';

export interface PersistedTabLike {
  id: string;
  title: string;
  doc: CanvasDocument;
  activeNodeId: string;
  editingNodeId: string | null;
  undoStack: CanvasDocument[];
  redoStack: CanvasDocument[];
  filePath?: string | null;
  viewport?: { panX: number; panY: number; zoom: number };
}

export function serializeR2cProject(doc: CanvasDocument): string {
  return JSON.stringify(
    {
      format: R2C_FORMAT_TAG,
      schemaVersion: 2,
      savedAt: new Date().toISOString(),
      doc,
    },
    null,
    2
  );
}

export function parseR2cOrChemdoc(text: string): CanvasDocument | null {
  try {
    const cleaned = text.replace(/^\uFEFF/, '').trim();
    const raw = JSON.parse(cleaned) as Record<string, unknown>;
    if (!raw || typeof raw !== 'object') return null;
    if (raw.format === R2C_FORMAT_TAG && raw.doc && typeof raw.doc === 'object') {
      const d = raw.doc as Partial<CanvasDocument>;
      if (Array.isArray(d.nodes)) {
        return {
          id: typeof d.id === 'string' && d.id ? d.id : 'carbene-workspace',
          title: typeof d.title === 'string' && d.title ? d.title : '工作区',
          nodes: d.nodes,
          edges: Array.isArray(d.edges) ? d.edges : [],
          scratchpad: d.scratchpad,
        };
      }
    }
    const legacy = raw as unknown as Partial<CanvasDocument>;
    if (Array.isArray(legacy.nodes)) {
      return {
        id: typeof legacy.id === 'string' && legacy.id ? legacy.id : 'carbene-workspace',
        title: typeof legacy.title === 'string' && legacy.title ? legacy.title : '工作区',
        nodes: legacy.nodes,
        edges: Array.isArray(legacy.edges) ? legacy.edges : [],
        scratchpad: legacy.scratchpad,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function isStaleUntitledFileBinding(
  title: string | null | undefined,
  filePath: string | null | undefined
): boolean {
  const fp = typeof filePath === 'string' ? filePath.trim() : '';
  if (!fp) return true;
  const t = (title || '').trim();
  const base = fp.split(/[\\/]/).pop()?.replace(/\.(r2c|chemdoc|json)$/i, '').trim() || '';
  if (!t || /^(?:未命名化学画布|未命名|工作区(?:\s*\d+)?|Workspace(?:\s*\d+)?)$/i.test(t)) {
    return base.length === 0 || t !== base;
  }
  return false;
}

export function loadPersistedWorkspaceTabs<T extends PersistedTabLike>(
  buildCarbeneTeachingRouteDoc: () => CanvasDocument
): { tabs: T[]; activeTabId: string } | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { tabs?: unknown[]; activeTabId?: string };
    if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;
    const validTabs: T[] = [];
    for (const item of parsed.tabs) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Partial<T>;
      if (typeof t.id !== 'string' || !t.doc || !Array.isArray(t.doc.nodes) || !Array.isArray(t.doc.edges)) {
        continue;
      }
      let tabDoc = t.doc;
      let tabActiveNodeId =
        typeof t.activeNodeId === 'string' ? t.activeNodeId : (t.doc.nodes[0]?.id ?? '');
      // 迁移旧版卡宾教学关：移除旧版独立中间体卡片与带括号提示的非规范标题
      if (
        tabDoc.id === 'carbene-signature-route' &&
        (tabDoc.nodes.some((n) => n.kind === 'intermediate' || n.id.startsWith('carb-int-') || /[（(]/.test(n.title ?? '')) ||
          tabDoc.edges.some((e) => /点击展开|点击查看/.test(e.reagents_text ?? '')))
      ) {
        tabDoc = buildCarbeneTeachingRouteDoc();
        tabActiveNodeId = tabDoc.nodes[0]?.id ?? '';
      }
      const rawFilePath = typeof t.filePath === 'string' && t.filePath.trim() ? t.filePath.trim() : null;
      const isBlankCanvas = tabDoc.nodes.length === 0 && tabDoc.edges.length === 0;
      const resolvedTitle = typeof t.title === 'string' && t.title.trim() ? t.title : tabDoc.title || '工作区';
      const safeFilePath =
        isBlankCanvas || isStaleUntitledFileBinding(resolvedTitle, rawFilePath) ? null : rawFilePath;
      validTabs.push({
        id: t.id,
        title: resolvedTitle,
        doc: tabDoc,
        activeNodeId: tabActiveNodeId,
        editingNodeId: null,
        undoStack: [],
        redoStack: [],
        filePath: safeFilePath,
        viewport:
          t.viewport &&
          typeof t.viewport.panX === 'number' &&
          typeof t.viewport.panY === 'number' &&
          typeof t.viewport.zoom === 'number'
            ? t.viewport
            : undefined,
      } as unknown as T);
    }
    if (validTabs.length === 0) return null;
    const activeTabId =
      typeof parsed.activeTabId === 'string' && validTabs.some((t) => t.id === parsed.activeTabId)
        ? parsed.activeTabId
        : validTabs[0].id;
    return { tabs: validTabs, activeTabId };
  } catch {
    return null;
  }
}

export interface PersistedFilePathMap {
  byTabId: Record<string, string>;
  byDocId: Record<string, string>;
}

export function readPersistedFilePathMap(): PersistedFilePathMap {
  try {
    if (typeof localStorage === 'undefined') return { byTabId: {}, byDocId: {} };
    const raw = localStorage.getItem(TAB_FILE_PATHS_STORAGE_KEY);
    if (!raw) return { byTabId: {}, byDocId: {} };
    const parsed = JSON.parse(raw) as Partial<PersistedFilePathMap>;
    return {
      byTabId: parsed.byTabId && typeof parsed.byTabId === 'object' ? parsed.byTabId : {},
      byDocId: parsed.byDocId && typeof parsed.byDocId === 'object' ? parsed.byDocId : {},
    };
  } catch {
    return { byTabId: {}, byDocId: {} };
  }
}

export function rememberPersistedFilePath(
  tabId: string | null | undefined,
  docId: string | null | undefined,
  filePath: string | null | undefined
) {
  const clean = typeof filePath === 'string' ? filePath.trim() : '';
  if (!clean || typeof localStorage === 'undefined') return;
  try {
    const map = readPersistedFilePathMap();
    if (tabId) map.byTabId[tabId] = clean;
    if (docId && docId !== 'carbene-workspace') map.byDocId[docId] = clean;
    localStorage.setItem(TAB_FILE_PATHS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function forgetPersistedFilePath(
  tabId: string | null | undefined,
  docId?: string | null | undefined
) {
  if (typeof localStorage === 'undefined') return;
  try {
    const map = readPersistedFilePathMap();
    let changed = false;
    if (tabId && map.byTabId[tabId]) {
      delete map.byTabId[tabId];
      changed = true;
    }
    if (docId && docId !== 'carbene-workspace' && map.byDocId[docId]) {
      delete map.byDocId[docId];
      changed = true;
    }
    if (changed) localStorage.setItem(TAB_FILE_PATHS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function savePersistedWorkspaceTabs(
  tabs: PersistedTabLike[],
  activeTabId: string,
  activeDoc: CanvasDocument,
  activeNodeId: string
) {
  try {
    if (typeof localStorage === 'undefined') return;
    const compact = tabs.map((t) => {
      const docSnap = t.id === activeTabId ? activeDoc : t.doc;
      return {
        id: t.id,
        title: (t.id === activeTabId ? activeDoc.title : t.title) || t.title,
        doc: docSnap,
        activeNodeId: t.id === activeTabId ? activeNodeId : t.activeNodeId,
        viewport: t.viewport,
        filePath: t.filePath ?? null,
      };
    });
    let serialized = JSON.stringify({ tabs: compact, activeTabId });
    if (serialized.length > 2 * 1024 * 1024) {
      const lean = compact.map((t) => ({
        ...t,
        doc: {
          ...t.doc,
          nodes: t.doc.nodes.map((n) =>
            n.graph.sdf_3d ? { ...n, graph: { ...n.graph, sdf_3d: null } } : n
          ),
        },
      }));
      serialized = JSON.stringify({ tabs: lean, activeTabId });
    }
    if (serialized.length <= 2 * 1024 * 1024) {
      localStorage.setItem(TABS_STORAGE_KEY, serialized);
    }
  } catch {
    // ignore storage quota errors
  }
}
