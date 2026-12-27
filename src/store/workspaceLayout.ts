/**
 * Carbene 极简「整栏 + 页签」二层工作区布局引擎（3 栏 × 10 子组件）。
 * - 无停靠策略、无互换踢出：同栏多页签共存，拖出单页签或整栏均可自由浮窗；
 * - 单页签归位永远复原加回原栏页签并激活，绝不踢出其他页签；
 * - 单栏模式下整栏开启一键切换其他栏；bottom1 默认 dockedSize=null 自适应内容高度零空白。
 */

export type DockSlotId = 'right1' | 'right2' | 'bottom1';

export type WorkspaceWidgetId =
  | 'reaction'
  | '3d'
  | 'tools'
  | 'quantum'
  | 'spec'
  | 'copilot'
  | 'scratchpad'
  | 'geom_data'
  | 'stoich'
  | 'compute_card';

export type InspectorWidgetId = 'reaction' | '3d' | 'tools' | 'quantum' | 'spec';

export type WidgetStatus = 'in_slot' | 'floating' | 'disabled';
export type SlotMode = 'docked' | 'floating';
export type WorkspaceLayoutMode = 'fullscreen' | 'single' | 'multi';
export type StartupLayoutPref = 'remember' | 'fullscreen' | 'single' | 'multi';

export interface WidgetFloatRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SlotLayoutEntry {
  open: boolean;
  mode: SlotMode;
  /** bottom1 默认 null 表示自适应内容高度（max-height: 45vh），拖动手柄后锁定像素 */
  dockedSize: number | null;
  floatRect: WidgetFloatRect;
  zIndex: number;
  activeWidget: WorkspaceWidgetId | null;
  tabOrder: WorkspaceWidgetId[];
}

export interface WidgetLayoutEntry {
  status: WidgetStatus;
  floatRect: WidgetFloatRect;
  zIndex: number;
}

export interface WorkspaceLayoutSnapshot {
  layoutMode: WorkspaceLayoutMode;
  startupLayoutPref: StartupLayoutPref;
  canvasMinWidthPx: number;
  autoComputeDeltaG: boolean;
  sizeMigration?: number;
  /** 单栏模式下右侧上下堆叠栏（right1 / right2）高度比例 */
  singleRightSplitRatio: number;
  /** 单栏模式下底栏左实验右筛选宽度比例（container >= 960px） */
  singleBottomSplitRatio: number;
  slots: Record<DockSlotId, SlotLayoutEntry>;
  widgets: Record<WorkspaceWidgetId, WidgetLayoutEntry>;
  preFullscreenSlots?: {
    layoutMode: 'single' | 'multi';
    openSlots: Record<DockSlotId, boolean>;
  } | null;
}

export const SLOT_LABEL_ZH: Record<DockSlotId, string> = {
  right1: '扩展信息',
  right2: '辅助工具',
  bottom1: '数据分析',
};

export const SLOT_LABEL_EN: Record<DockSlotId, string> = {
  right1: 'Inspector',
  right2: 'Tools',
  bottom1: 'Data',
};

export function getSlotLabel(slot: DockSlotId, locale?: string | null): string {
  return locale === 'en' ? SLOT_LABEL_EN[slot] : SLOT_LABEL_ZH[slot];
}

export const SLOT_WIDGET_IDS: Record<DockSlotId, WorkspaceWidgetId[]> = {
  right1: ['3d', 'reaction', 'tools', 'quantum', 'spec'],
  right2: ['copilot', 'compute_card', 'stoich', 'scratchpad'],
  bottom1: [], // 底栏基础设施完整保留，当前所有辅助/分析组件均归入右侧两栏
};

export const WIDGET_HOME_SLOT: Record<WorkspaceWidgetId, DockSlotId> = {
  reaction: 'right1',
  '3d': 'right1',
  tools: 'right1',
  quantum: 'right1',
  spec: 'right1',
  copilot: 'right2',
  scratchpad: 'right2',
  stoich: 'right2',
  compute_card: 'right2',
  geom_data: 'bottom1',
};

export const WIDGET_LABEL_ZH: Record<WorkspaceWidgetId, string> = {
  reaction: '反应',
  '3d': '视图', // 严禁改名
  tools: '物化',
  quantum: '立体',
  spec: '波谱',
  copilot: 'AI',
  scratchpad: '草稿',
  geom_data: '几何数据',
  stoich: '实验',
  compute_card: '任务',
};

export const WIDGET_LABEL_EN: Record<WorkspaceWidgetId, string> = {
  reaction: 'Rxn',
  '3d': 'View',
  tools: 'Props',
  quantum: 'Stereo',
  spec: 'Spec',
  copilot: 'AI',
  scratchpad: 'Pad',
  geom_data: 'Geom',
  stoich: 'Lab',
  compute_card: 'Tasks',
};

export function getWidgetLabel(id: WorkspaceWidgetId, locale?: string | null): string {
  return locale === 'en' ? WIDGET_LABEL_EN[id] : WIDGET_LABEL_ZH[id];
}

export const SLOT_DEFAULT_FLOAT_RECT: Record<DockSlotId, WidgetFloatRect> = {
  right1: { x: 760, y: 88, w: 430, h: 620 },
  right2: { x: 840, y: 100, w: 420, h: 620 },
  bottom1: { x: 160, y: 420, w: 860, h: 280 },
};

export const WIDGET_DEFAULT_FLOAT_RECT: Record<WorkspaceWidgetId, WidgetFloatRect> = {
  reaction: { x: 180, y: 88, w: 430, h: 620 },
  '3d': { x: 760, y: 88, w: 460, h: 560 },
  tools: { x: 700, y: 112, w: 420, h: 560 },
  quantum: { x: 640, y: 124, w: 430, h: 560 },
  spec: { x: 580, y: 136, w: 480, h: 560 },
  copilot: { x: 860, y: 92, w: 410, h: 620 },
  scratchpad: { x: 140, y: 92, w: 920, h: 640 },
  geom_data: { x: 120, y: 360, w: 920, h: 320 },
  stoich: { x: 160, y: 420, w: 780, h: 260 },
  compute_card: { x: 200, y: 380, w: 780, h: 300 },
};

export const DEFAULT_SLOT_DOCKED_SIZE: Record<DockSlotId, number | null> = {
  right1: 301, // 5 × 50px + 50px 按钮格 + 1px border-l（所有页签与按钮格严格 50×50px 正方形）
  right2: 251, // 4 × 50px + 50px 按钮格 + 1px border-l（所有页签与按钮格严格 50×50px 正方形）
  bottom1: null, // 默认自适应内容高度，拖动后锁定真实像素高度
};

export const SLOT_SIZE_LIMITS: Record<DockSlotId, { min: number; max: number }> = {
  right1: { min: 301, max: 680 }, // 5 × 50px + 50px + 1px
  right2: { min: 251, max: 620 }, // 4 × 50px + 50px + 1px
  bottom1: { min: 102, max: 302 }, // single 102–202px (4×25..50+2)；multi 202–302px (4×50..75+2)，左轨绝无空隙
};

/** 底栏左侧 N 页签 + 1 合并按钮格（共 N+1 等高格）对应的最小高度 */
export function getBottomSlotMinHeight(layoutMode: WorkspaceLayoutMode, tabCount = 3): number {
  const cells = Math.max(1, tabCount) + 1;
  return cells * (layoutMode === 'single' ? 25 : 50) + 2;
}

/** 底栏左侧 N 页签 + 1 合并按钮格（共 N+1 等高格）对应的最大高度（超出的内容由右侧滚动条滚动） */
export function getBottomSlotMaxHeight(layoutMode: WorkspaceLayoutMode, tabCount = 3): number {
  const cells = Math.max(1, tabCount) + 1;
  return cells * (layoutMode === 'single' ? 50 : 75) + 2;
}

export const ALL_WIDGET_IDS: WorkspaceWidgetId[] = [
  'reaction',
  '3d',
  'tools',
  'quantum',
  'spec',
  'copilot',
  'scratchpad',
  'geom_data',
  'stoich',
  'compute_card',
];

export const ALL_SLOT_IDS: DockSlotId[] = ['right1', 'right2', 'bottom1'];

let nextZCounter = 32;
export function allocateFloatZ(layout?: Pick<WorkspaceLayoutSnapshot, 'slots' | 'widgets'>): number {
  let maxZ = nextZCounter;
  if (layout) {
    for (const s of ALL_SLOT_IDS) {
      const z = layout.slots[s]?.zIndex ?? 0;
      if (z > maxZ && z < 49) maxZ = z;
    }
    for (const id of ALL_WIDGET_IDS) {
      const z = layout.widgets[id]?.zIndex ?? 0;
      if (z > maxZ && z < 49) maxZ = z;
    }
  }
  // 严格低于全局弹窗 z-50，避免遮挡设置/百科/导出等模态框
  nextZCounter = maxZ >= 47 ? 34 : maxZ + 1;
  return nextZCounter;
}

export function createDefaultWorkspaceLayout(pref: StartupLayoutPref = 'remember'): WorkspaceLayoutSnapshot {
  const mode: WorkspaceLayoutMode =
    pref === 'fullscreen' || pref === 'single' || pref === 'multi' ? pref : 'multi';

  const widgets = {} as Record<WorkspaceWidgetId, WidgetLayoutEntry>;
  for (const id of ALL_WIDGET_IDS) {
    widgets[id] = {
      status: 'in_slot',
      floatRect: { ...WIDGET_DEFAULT_FLOAT_RECT[id] },
      zIndex: 32,
    };
  }

  const slots: Record<DockSlotId, SlotLayoutEntry> = {
    right1: {
      open: mode !== 'fullscreen',
      mode: 'docked',
      dockedSize: DEFAULT_SLOT_DOCKED_SIZE.right1,
      floatRect: { ...SLOT_DEFAULT_FLOAT_RECT.right1 },
      zIndex: 32,
      activeWidget: '3d',
      tabOrder: [...SLOT_WIDGET_IDS.right1],
    },
    right2: {
      open: false,
      mode: 'docked',
      dockedSize: DEFAULT_SLOT_DOCKED_SIZE.right2,
      floatRect: { ...SLOT_DEFAULT_FLOAT_RECT.right2 },
      zIndex: 32,
      activeWidget: 'copilot',
      tabOrder: [...SLOT_WIDGET_IDS.right2],
    },
    bottom1: {
      open: false,
      mode: 'docked',
      dockedSize: null,
      floatRect: { ...SLOT_DEFAULT_FLOAT_RECT.bottom1 },
      zIndex: 32,
      activeWidget: SLOT_WIDGET_IDS.bottom1[0] ?? null,
      tabOrder: [...SLOT_WIDGET_IDS.bottom1],
    },
  };

  return {
    layoutMode: mode,
    startupLayoutPref: pref,
    canvasMinWidthPx: 300,
    autoComputeDeltaG: true,
    sizeMigration: 9,
    singleRightSplitRatio: 0.58,
    singleBottomSplitRatio: 0.65,
    slots,
    widgets,
    preFullscreenSlots: null,
  };
}

/** 返回栏内当前处于 in_slot 状态的页签（按用户排序） */
export function getInSlotTabs(layout: WorkspaceLayoutSnapshot, slot: DockSlotId): WorkspaceWidgetId[] {
  const order = layout.slots[slot]?.tabOrder ?? SLOT_WIDGET_IDS[slot];
  const out = order.filter((id) => WIDGET_HOME_SLOT[id] === slot && layout.widgets[id]?.status === 'in_slot');
  for (const id of SLOT_WIDGET_IDS[slot]) {
    if (layout.widgets[id]?.status === 'in_slot' && !out.includes(id)) out.push(id);
  }
  return out;
}

/** 返回归属于某栏但当前不在栏内的组件（浮窗中或已停用）——用于显示「+」号 */
export function getMissingWidgetsForSlot(
  layout: WorkspaceLayoutSnapshot,
  slot: DockSlotId
): Array<{ id: WorkspaceWidgetId; status: WidgetStatus }> {
  const order = layout.slots[slot]?.tabOrder ?? SLOT_WIDGET_IDS[slot];
  const seen = new Set<WorkspaceWidgetId>();
  const out: Array<{ id: WorkspaceWidgetId; status: WidgetStatus }> = [];
  for (const id of [...order, ...SLOT_WIDGET_IDS[slot]]) {
    if (seen.has(id) || WIDGET_HOME_SLOT[id] !== slot) continue;
    seen.add(id);
    const st = layout.widgets[id]?.status ?? 'disabled';
    if (st !== 'in_slot') out.push({ id, status: st });
  }
  return out;
}

function normalizeSlotActive(
  slots: Record<DockSlotId, SlotLayoutEntry>,
  widgets: Record<WorkspaceWidgetId, WidgetLayoutEntry>,
  slot: DockSlotId
): WorkspaceWidgetId | null {
  const cur = slots[slot].activeWidget;
  if (cur && WIDGET_HOME_SLOT[cur] === slot && widgets[cur]?.status === 'in_slot') return cur;
  const order = slots[slot].tabOrder ?? SLOT_WIDGET_IDS[slot];
  return order.find((id) => WIDGET_HOME_SLOT[id] === slot && widgets[id]?.status === 'in_slot') ?? null;
}

function staggerRect(base: WidgetFloatRect, count: number, vw = 1440, vh = 900): WidgetFloatRect {
  const offset = (count % 5) * 28;
  const w = Math.min(base.w, Math.max(320, vw - 48));
  const h = Math.min(base.h, Math.max(220, vh - 104));
  return {
    x: Math.round(Math.max(12, Math.min(vw - Math.min(w, 160), base.x + (offset ? 20 : 0)))),
    y: Math.round(Math.max(52, Math.min(vh - 64, base.y + offset))),
    w: Math.round(w),
    h: Math.round(h),
  };
}

/** 整栏一键开关；单栏模式下开启某个固定栏会自动收起其余固定栏 */
export function applySetSlotOpen(
  layout: WorkspaceLayoutSnapshot,
  slot: DockSlotId,
  open: boolean
): WorkspaceLayoutSnapshot {
  const slots: Record<DockSlotId, SlotLayoutEntry> = { ...layout.slots };
  const widgets: Record<WorkspaceWidgetId, WidgetLayoutEntry> = { ...layout.widgets };

  if (!open) {
    slots[slot] = { ...slots[slot], open: false };
    return { ...layout, slots, widgets };
  }

  // 若该栏内所有页签都被停用/拆出，开启整栏时恢复被停用项（独立浮窗项保留不动）
  const hasInSlot = SLOT_WIDGET_IDS[slot].some((id) => widgets[id].status === 'in_slot');
  if (!hasInSlot) {
    for (const id of SLOT_WIDGET_IDS[slot]) {
      if (widgets[id].status === 'disabled') {
        widgets[id] = { ...widgets[id], status: 'in_slot' };
      }
    }
    // 如果仍全在浮窗中，全部归位到本栏避免开出空栏
    if (!SLOT_WIDGET_IDS[slot].some((id) => widgets[id].status === 'in_slot')) {
      for (const id of SLOT_WIDGET_IDS[slot]) {
        widgets[id] = { ...widgets[id], status: 'in_slot' };
      }
    }
  }

  const effectiveMode: 'single' | 'multi' =
    layout.layoutMode === 'fullscreen' ? layout.preFullscreenSlots?.layoutMode ?? 'multi' : layout.layoutMode;

  slots[slot] = {
    ...slots[slot],
    open: true,
    activeWidget: normalizeSlotActive(slots, widgets, slot),
    zIndex: slots[slot].mode === 'floating' ? allocateFloatZ({ slots, widgets }) : slots[slot].zIndex,
  };

  return {
    ...layout,
    layoutMode: effectiveMode,
    preFullscreenSlots: null,
    slots,
    widgets,
  };
}

/** 整栏浮窗 ↔ 整栏贴边 */
export function applySetSlotMode(
  layout: WorkspaceLayoutSnapshot,
  slot: DockSlotId,
  mode: SlotMode,
  vw = 1440,
  vh = 900
): WorkspaceLayoutSnapshot {
  const slots: Record<DockSlotId, SlotLayoutEntry> = { ...layout.slots };
  const floatCount =
    ALL_SLOT_IDS.filter((s) => slots[s].open && slots[s].mode === 'floating').length +
    ALL_WIDGET_IDS.filter((id) => layout.widgets[id].status === 'floating').length;

  const effectiveLayoutMode: WorkspaceLayoutMode =
    mode === 'docked' && layout.layoutMode === 'fullscreen'
      ? layout.preFullscreenSlots?.layoutMode ?? 'multi'
      : layout.layoutMode === 'fullscreen'
        ? 'fullscreen'
        : layout.layoutMode;

  slots[slot] = {
    ...slots[slot],
    open: true,
    mode,
    floatRect:
      mode === 'floating'
        ? staggerRect(slots[slot].floatRect, floatCount, vw, vh)
        : slots[slot].floatRect,
    zIndex: mode === 'floating' ? allocateFloatZ(layout) : slots[slot].zIndex,
  };

  return {
    ...layout,
    layoutMode: effectiveLayoutMode,
    preFullscreenSlots: mode === 'docked' ? null : layout.preFullscreenSlots,
    slots,
  };
}

/** 打开并激活指定子组件（若在独立浮窗则置顶聚焦；否则归入原栏并展开原栏） */
export function applyOpenWidget(
  layout: WorkspaceLayoutSnapshot,
  id: WorkspaceWidgetId
): WorkspaceLayoutSnapshot {
  const widgets = { ...layout.widgets };
  const slots = { ...layout.slots };
  const home = WIDGET_HOME_SLOT[id];

  if (widgets[id].status === 'floating') {
    widgets[id] = { ...widgets[id], zIndex: allocateFloatZ({ slots, widgets }) };
    return { ...layout, slots, widgets };
  }

  widgets[id] = { ...widgets[id], status: 'in_slot' };
  const opened = applySetSlotOpen({ ...layout, slots, widgets }, home, true);
  return {
    ...opened,
    slots: {
      ...opened.slots,
      [home]: { ...opened.slots[home], activeWidget: id },
    },
  };
}

/** 单独启用/停用子组件 */
export function applySetWidgetEnabled(
  layout: WorkspaceLayoutSnapshot,
  id: WorkspaceWidgetId,
  enabled: boolean
): WorkspaceLayoutSnapshot {
  if (enabled) return applyOpenWidget(layout, id);
  const home = WIDGET_HOME_SLOT[id];
  const widgets = { ...layout.widgets, [id]: { ...layout.widgets[id], status: 'disabled' as WidgetStatus } };
  const slots = { ...layout.slots };
  const nextActive = normalizeSlotActive(slots, widgets, home);
  slots[home] = {
    ...slots[home],
    activeWidget: nextActive,
    open: nextActive === null ? false : slots[home].open,
  };
  return { ...layout, slots, widgets };
}

/** 拆出单个页签为独立浮窗（原栏保留其他页签并在末尾出现 + 号） */
export function applyTearOutWidget(
  layout: WorkspaceLayoutSnapshot,
  id: WorkspaceWidgetId,
  initialRect?: Partial<WidgetFloatRect>,
  vw = 1440,
  vh = 900
): WorkspaceLayoutSnapshot {
  const home = WIDGET_HOME_SLOT[id];
  const floatCount =
    ALL_SLOT_IDS.filter((s) => layout.slots[s].open && layout.slots[s].mode === 'floating').length +
    ALL_WIDGET_IDS.filter((w) => layout.widgets[w].status === 'floating').length;
  const base = staggerRect(layout.widgets[id].floatRect, floatCount, vw, vh);
  const floatRect: WidgetFloatRect = {
    x: Math.round(initialRect?.x ?? base.x),
    y: Math.round(initialRect?.y ?? base.y),
    w: Math.round(initialRect?.w ?? base.w),
    h: Math.round(initialRect?.h ?? base.h),
  };

  const widgets = {
    ...layout.widgets,
    [id]: { ...layout.widgets[id], status: 'floating' as WidgetStatus, floatRect, zIndex: allocateFloatZ(layout) },
  };
  const slots = { ...layout.slots };
  const nextActive = normalizeSlotActive(slots, widgets, home);
  slots[home] = {
    ...slots[home],
    activeWidget: nextActive,
    // 栏内最后一个页签也被撕出后自动收起空栏，方便后续在栏菜单或边缘拖回
    open: nextActive === null ? false : slots[home].open,
  };
  return { ...layout, slots, widgets };
}

/** 单页签浮窗归位：永远是复原加回原栏页签并激活它，绝不与正在显示的页签互换踢出！ */
export function applyDockWidgetBack(
  layout: WorkspaceLayoutSnapshot,
  id: WorkspaceWidgetId
): WorkspaceLayoutSnapshot {
  const home = WIDGET_HOME_SLOT[id];
  const widgets = { ...layout.widgets, [id]: { ...layout.widgets[id], status: 'in_slot' as WidgetStatus } };
  const slots = { ...layout.slots };
  const effectiveMode: 'single' | 'multi' =
    layout.layoutMode === 'fullscreen' ? layout.preFullscreenSlots?.layoutMode ?? 'multi' : layout.layoutMode;

  slots[home] = {
    ...slots[home],
    open: true,
    activeWidget: id,
  };
  return { ...layout, layoutMode: effectiveMode, preFullscreenSlots: null, slots, widgets };
}

/** 一键恢复某栏全部页签（浮窗或已停用的全部归位） */
export function applyRecallAllSlotWidgets(
  layout: WorkspaceLayoutSnapshot,
  slot: DockSlotId
): WorkspaceLayoutSnapshot {
  const widgets = { ...layout.widgets };
  for (const id of SLOT_WIDGET_IDS[slot]) {
    widgets[id] = { ...widgets[id], status: 'in_slot' };
  }
  const opened = applySetSlotOpen({ ...layout, widgets }, slot, true);
  return opened;
}

export function applySetLayoutMode(
  layout: WorkspaceLayoutSnapshot,
  mode: WorkspaceLayoutMode
): WorkspaceLayoutSnapshot {
  const slots = { ...layout.slots };

  if (mode === 'fullscreen') {
    if (layout.layoutMode === 'fullscreen') {
      const snap = layout.preFullscreenSlots;
      if (!snap) return { ...layout, layoutMode: 'multi', preFullscreenSlots: null };
      for (const s of ALL_SLOT_IDS) {
        slots[s] = { ...slots[s], open: Boolean(snap.openSlots[s]) };
      }
      return { ...layout, layoutMode: snap.layoutMode, slots, preFullscreenSlots: null };
    }
    return {
      ...layout,
      layoutMode: 'fullscreen',
      preFullscreenSlots: {
        layoutMode: layout.layoutMode,
        openSlots: {
          right1: slots.right1.open,
          right2: slots.right2.open,
          bottom1: slots.bottom1.open,
        },
      },
    };
  }

  // 从全屏恢复
  if (layout.layoutMode === 'fullscreen' && layout.preFullscreenSlots) {
    for (const s of ALL_SLOT_IDS) {
      slots[s] = { ...slots[s], open: Boolean(layout.preFullscreenSlots.openSlots[s]) };
    }
  }

  if (mode === 'single') {
    // 单栏工作台：右侧上下堆叠 right1（扩展信息）+ right2（辅助工具）；底栏有组件时才自动展开
    slots.right1 = { ...slots.right1, open: true, mode: 'docked' };
    slots.right2 = { ...slots.right2, open: true, mode: 'docked' };
    slots.bottom1 = {
      ...slots.bottom1,
      open: SLOT_WIDGET_IDS.bottom1.length > 0,
      mode: 'docked',
      activeWidget: slots.bottom1.activeWidget ?? SLOT_WIDGET_IDS.bottom1[0] ?? null,
    };
    return { ...layout, layoutMode: 'single', slots, preFullscreenSlots: null };
  }

  // multi mode：若目前 0 个栏打开，默认打开多功能查看器
  if (!ALL_SLOT_IDS.some((s) => slots[s].open)) {
    return applySetSlotOpen({ ...layout, layoutMode: 'multi', slots, preFullscreenSlots: null }, 'right1', true);
  }
  return { ...layout, layoutMode: 'multi', slots, preFullscreenSlots: null };
}
