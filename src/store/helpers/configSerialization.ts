/**
 * Local storage keys, workspace layout persistence, and extended preference helpers
 * extracted from `useWorkspaceStore.ts` to reduce monolith size.
 */
import {
  ALL_SLOT_IDS,
  ALL_WIDGET_IDS,
  SLOT_SIZE_LIMITS,
  SLOT_WIDGET_IDS,
  WIDGET_HOME_SLOT,
  createDefaultWorkspaceLayout,
  type StartupLayoutPref,
  type WorkspaceLayoutMode,
  type WorkspaceLayoutSnapshot,
  type WorkspaceWidgetId,
} from '../workspaceLayout';
import {
  setAutoLayoutSpacingScale,
  type AutoLayoutSpacingPreset,
} from '../../canvas/canvasAutoLayout';

export const REMEMBER_WIDGETS_KEY = 'carbene.rememberLastWidgets.v1';
export const REMEMBER_DISPLAY_KEY = 'carbene.rememberLastDisplay.v1';
export const LAST_WIDGETS_KEY = 'carbene.lastWidgets.v1';
export const LAST_DISPLAY_KEY = 'carbene.lastDisplay.v1';
export const WORKSPACE_LAYOUT_KEY = 'carbene.workspaceLayout.v2';
export const AUTOSAVE_INTERVAL_KEY = 'carbene.autosaveIntervalSec.v1';
export const AUTOSAVE_MAX_COUNT_KEY = 'carbene.autosaveMaxCount.v1';
export const ISOMER_BATCH_SIZE_KEY = 'carbene.isomerBatchSize.v1';
export const EXT_PREFS_KEY = 'carbene.extPrefs.v1';

export interface PersistedExtPrefs {
  unitTemp?: 'C' | 'K';
  unitPressure?: 'atm' | 'kPa' | 'bar';
  unitAmount?: 'mmol' | 'mol';
  unitMass?: 'g' | 'mg';
  unitEnergy?: 'kJ/mol' | 'kcal/mol';
  closeBehavior?: 'ask' | 'autosave_exit';
  undoLimit?: 50 | 100 | 200;
  autoLayoutSpacing?: AutoLayoutSpacingPreset;
  defaultJournalPreset?: 'acs' | 'rsc' | 'nature' | 'angewandte';
  defaultExportDpi?: 150 | 300 | 600;
  defaultExportBg?: 'transparent' | 'white' | 'theme';
  renderStyle3D?: 'ball-stick' | 'stick' | 'sphere';
  viewer3dLowPower?: boolean;
  showCanvasDotGrid?: boolean;
  polymerDegreeSymbol?: 'n' | 'm' | 'x';
  polymerOligomerUnits?: 3 | 6 | 9;
  defaultReactionTempC?: number;
  defaultReactionSolvent?: string;
}

export function loadIsomerBatchSizePref(): 50 | 100 | 200 {
  if (typeof localStorage === 'undefined') return 50;
  try {
    const raw = Number(localStorage.getItem(ISOMER_BATCH_SIZE_KEY));
    if (raw === 50 || raw === 100 || raw === 200) return raw;
  } catch {}
  return 50;
}

export function loadInitialWorkspaceLayout(remember: boolean): WorkspaceLayoutSnapshot {
  const def = createDefaultWorkspaceLayout('remember');
  if (typeof localStorage === 'undefined') return def;
  try {
    const raw = localStorage.getItem(WORKSPACE_LAYOUT_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<WorkspaceLayoutSnapshot>;
    if (!parsed || typeof parsed !== 'object') return def;
    const pref: StartupLayoutPref =
      parsed.startupLayoutPref === 'fullscreen' ||
      parsed.startupLayoutPref === 'single' ||
      parsed.startupLayoutPref === 'multi' ||
      parsed.startupLayoutPref === 'remember'
        ? parsed.startupLayoutPref
        : 'remember';
    const minW =
      typeof parsed.canvasMinWidthPx === 'number' && Number.isFinite(parsed.canvasMinWidthPx)
        ? Math.max(300, Math.min(720, Math.round(parsed.canvasMinWidthPx)))
        : 300;
    const autoDg = typeof parsed.autoComputeDeltaG === 'boolean' ? parsed.autoComputeDeltaG : true;

    if (!remember || pref !== 'remember') {
      const fresh = createDefaultWorkspaceLayout(pref);
      fresh.canvasMinWidthPx = minW;
      fresh.autoComputeDeltaG = autoDg;
      return fresh;
    }

    const widgets = { ...def.widgets };
    if (parsed.widgets && typeof parsed.widgets === 'object') {
      for (const id of ALL_WIDGET_IDS) {
        const entry = parsed.widgets[id];
        if (!entry) continue;
        widgets[id] = {
          status:
            entry.status === 'in_slot' || entry.status === 'floating' || entry.status === 'disabled'
              ? entry.status
              : widgets[id].status,
          floatRect:
            entry.floatRect &&
            typeof entry.floatRect.x === 'number' &&
            typeof entry.floatRect.y === 'number' &&
            typeof entry.floatRect.w === 'number' &&
            typeof entry.floatRect.h === 'number'
              ? entry.floatRect
              : widgets[id].floatRect,
          zIndex:
            typeof entry.zIndex === 'number' && Number.isFinite(entry.zIndex)
              ? Math.min(48, Math.max(30, entry.zIndex))
              : widgets[id].zIndex,
        };
      }
    }

    const slots = { ...def.slots };
    if (parsed.slots && typeof parsed.slots === 'object') {
      for (const s of ALL_SLOT_IDS) {
        const ps = parsed.slots[s];
        if (!ps) continue;
        const lim = SLOT_SIZE_LIMITS[s];
        const tabOrder = Array.isArray(ps.tabOrder)
          ? ps.tabOrder.filter((id): id is WorkspaceWidgetId => SLOT_WIDGET_IDS[s].includes(id))
          : [...SLOT_WIDGET_IDS[s]];
        for (const id of SLOT_WIDGET_IDS[s]) {
          if (!tabOrder.includes(id)) {
            if (s === 'bottom1' && id === 'geom_data') tabOrder.unshift(id);
            else tabOrder.push(id);
          }
        }
        const dockedSize =
          ps.dockedSize === null
            ? null
            : typeof ps.dockedSize === 'number' && Number.isFinite(ps.dockedSize)
              ? Math.max(lim.min, Math.min(lim.max, Math.round(ps.dockedSize)))
              : def.slots[s].dockedSize;
        slots[s] = {
          open: typeof ps.open === 'boolean' ? ps.open : def.slots[s].open,
          mode: ps.mode === 'floating' ? 'floating' : 'docked',
          dockedSize,
          floatRect:
            ps.floatRect &&
            typeof ps.floatRect.x === 'number' &&
            typeof ps.floatRect.y === 'number' &&
            typeof ps.floatRect.w === 'number' &&
            typeof ps.floatRect.h === 'number'
              ? ps.floatRect
              : def.slots[s].floatRect,
          zIndex:
            typeof ps.zIndex === 'number' && Number.isFinite(ps.zIndex)
              ? Math.min(48, Math.max(30, ps.zIndex))
              : def.slots[s].zIndex,
          activeWidget:
            ps.activeWidget && SLOT_WIDGET_IDS[s].includes(ps.activeWidget)
              ? ps.activeWidget
              : def.slots[s].activeWidget,
          tabOrder,
        };
      }
    }

    const needsSizeMig = (parsed.sizeMigration ?? 0) < 4;
    if (needsSizeMig) {
      if ([518, 430, 400, 368].includes(slots.right1.dockedSize ?? -1)) {
        slots.right1 = { ...slots.right1, dockedSize: def.slots.right1.dockedSize };
      }
      if ([368, 410, 380, 268].includes(slots.right2.dockedSize ?? -1)) {
        slots.right2 = { ...slots.right2, dockedSize: def.slots.right2.dockedSize };
      }
      slots.bottom1 = { ...slots.bottom1, dockedSize: null };
    }
    const migratedMinW = needsSizeMig && minW === 420 ? 300 : minW;
    if ((parsed.sizeMigration ?? 0) < 5) {
      const r1Order = slots.right1.tabOrder;
      if (r1Order[0] === 'reaction' && r1Order[1] === '3d') {
        slots.right1 = { ...slots.right1, tabOrder: ['3d', 'reaction', ...r1Order.slice(2)] };
      }
    }
    if ((parsed.sizeMigration ?? 0) < 9) {
      if (slots.right1.dockedSize === 351) {
        slots.right1 = { ...slots.right1, dockedSize: def.slots.right1.dockedSize };
      }
      if ([151, 201, 301].includes(slots.right2.dockedSize ?? -1)) {
        slots.right2 = { ...slots.right2, dockedSize: def.slots.right2.dockedSize };
      }
      slots.right2 = { ...slots.right2, tabOrder: [...SLOT_WIDGET_IDS.right2] };
      if (SLOT_WIDGET_IDS.bottom1.length === 0) {
        slots.bottom1 = { ...slots.bottom1, open: false, activeWidget: null, tabOrder: [] };
      }
    }

    const layoutMode: WorkspaceLayoutMode =
      parsed.layoutMode === 'fullscreen' || parsed.layoutMode === 'single' || parsed.layoutMode === 'multi'
        ? parsed.layoutMode
        : 'multi';

    const singleRightSplitRatio =
      typeof parsed.singleRightSplitRatio === 'number' && Number.isFinite(parsed.singleRightSplitRatio)
        ? Math.max(0.25, Math.min(0.78, parsed.singleRightSplitRatio))
        : 0.58;
    const singleBottomSplitRatio =
      typeof parsed.singleBottomSplitRatio === 'number' && Number.isFinite(parsed.singleBottomSplitRatio)
        ? Math.max(0.45, Math.min(0.78, parsed.singleBottomSplitRatio))
        : 0.65;

    return {
      layoutMode,
      startupLayoutPref: pref,
      canvasMinWidthPx: migratedMinW,
      autoComputeDeltaG: autoDg,
      sizeMigration: 9,
      singleRightSplitRatio,
      singleBottomSplitRatio,
      slots,
      widgets,
      preFullscreenSlots: parsed.preFullscreenSlots ?? null,
    };
  } catch {
    return def;
  }
}

export function persistWorkspaceLayout(layout: WorkspaceLayoutSnapshot): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(WORKSPACE_LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // ignore
  }
}

export function isWidgetVisible(layout: WorkspaceLayoutSnapshot, id: WorkspaceWidgetId): boolean {
  const st = layout.widgets[id]?.status;
  if (st === 'floating') return true;
  if (st === 'disabled') return false;
  const home = WIDGET_HOME_SLOT[id];
  const slot = layout.slots[home];
  if (!slot.open) return false;
  if (layout.layoutMode === 'fullscreen' && slot.mode === 'docked') return false;
  return true;
}

export function currentViewportSize(): { w: number; h: number } {
  if (typeof window === 'undefined') return { w: 1440, h: 900 };
  return { w: window.innerWidth || 1440, h: window.innerHeight || 900 };
}

export function loadInitialExtPrefs(): PersistedExtPrefs {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(EXT_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedExtPrefs;
      if (parsed && typeof parsed === 'object') {
        if (parsed.autoLayoutSpacing) {
          setAutoLayoutSpacingScale(parsed.autoLayoutSpacing);
        }
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return {};
}

export function saveExtPrefsPatch(patch: Partial<PersistedExtPrefs>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(EXT_PREFS_KEY);
    const prev = raw ? (JSON.parse(raw) as PersistedExtPrefs) : {};
    localStorage.setItem(EXT_PREFS_KEY, JSON.stringify({ ...(prev || {}), ...patch }));
  } catch {
    // ignore
  }
}

export function loadNumericPref(key: string, fallback: number, min: number, max: number): number {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.max(min, Math.min(max, Math.round(n)));
    }
  } catch {
    // ignore
  }
  return fallback;
}

export function loadRememberFlag(key: string, fallback = true): boolean {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore
  }
  return fallback;
}
