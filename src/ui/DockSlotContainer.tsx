import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Box,
  Calculator,
  Cpu,
  Dna,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  GitFork,
  PictureInPicture2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Table2,
  Waves,
  X,
} from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  DEFAULT_SLOT_DOCKED_SIZE,
  SLOT_LABEL_ZH,
  SLOT_SIZE_LIMITS,
  WIDGET_HOME_SLOT,
  WIDGET_LABEL_ZH,
  getBottomSlotMaxHeight,
  getBottomSlotMinHeight,
  getInSlotTabs,
  getMissingWidgetsForSlot,
  type DockSlotId,
  type WorkspaceWidgetId,
} from '../store/workspaceLayout';

export function getWidgetIcon(id: WorkspaceWidgetId, className = 'w-3.5 h-3.5'): React.ReactNode {
  switch (id) {
    case 'reaction':
      return <FlaskConical className={className} />;
    case '3d':
      return <Box className={className} />;
    case 'tools':
      return <Activity className={className} />;
    case 'quantum':
      return <GitFork className={className} />;
    case 'spec':
      return <Waves className={className} />;
    case 'build':
      return <Dna className={className} />;
    case 'copilot':
      return <Bot className={className} />;
    case 'scratchpad':
      return <FileText className={className} />;
    case 'compute_card':
      return <Cpu className={className} />;
    case 'health_check':
      return <ShieldCheck className={className} />;
    case 'geom_data':
      return <Table2 className={className} />;
    case 'stoich':
      return <Calculator className={className} />;
    case 'batch':
      return <FileSpreadsheet className={className} />;
  }
}

export const SLOT_RECT_REGISTRY = new Map<DockSlotId, () => DOMRect | null>();

export function hitTestDockSlot(
  clientX: number,
  clientY: number,
  widgetId: WorkspaceWidgetId
): DockSlotId | null {
  const home = WIDGET_HOME_SLOT[widgetId];
  const getRect = SLOT_RECT_REGISTRY.get(home);
  if (getRect) {
    const rect = getRect();
    if (rect && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
      return home;
    }
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (home === 'bottom1' && clientY >= vh - 120 && clientX >= 80 && clientX <= vw - 80) {
    return 'bottom1';
  }
  if (home === 'right2' && clientX >= vw - 110 && clientY >= 64 && clientY <= vh - 48) {
    return 'right2';
  }
  if (home === 'right1' && clientX >= vw - 180 && clientY >= 64 && clientY <= vh - 48) {
    return 'right1';
  }
  return null;
}

interface MissingWidgetsButtonProps {
  slot: DockSlotId;
  popoverSide: 'down' | 'right-up';
}

export const MissingWidgetsButton: React.FC<MissingWidgetsButtonProps> = ({ slot, popoverSide }) => {
  const layout = useWorkspaceStore((s) => s.workspaceLayout);
  const openWidget = useWorkspaceStore((s) => s.openWidget);
  const recallAllSlotWidgets = useWorkspaceStore((s) => s.recallAllSlotWidgets);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const missing = getMissingWidgetsForSlot(layout, slot);
  if (missing.length === 0) return null;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        data-slot-add-btn={slot}
        onClick={() => setOpen((v) => !v)}
        className="cb-btn-ghost p-1 cb-text-accent hover:cb-bg-accent-soft relative"
        title={`有 ${missing.length} 个子组件不在当前栏（点击复原或全部归位）`}
      >
        <Plus className="w-3.5 h-3.5" />
        <span
          style={{ backgroundColor: 'var(--cb-accent)' }}
          className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full"
        />
      </button>
      {open && (
        <div
          style={{
            backgroundColor: 'var(--cb-surface)',
            borderColor: 'var(--cb-border)',
            color: 'var(--cb-ink)',
          }}
          className={`cb-bauhaus-card fixed sm:absolute z-[95] w-52 border shadow-2xl p-1.5 space-y-0.5 text-xs ${
            popoverSide === 'right-up' ? 'left-full bottom-0 ml-1' : 'right-0 top-full mt-1'
          }`}
        >
          <div className="px-2 py-0.5 text-[10px] font-semibold text-[var(--cb-ink-muted)]">
            未在「{SLOT_LABEL_ZH[slot]}」内的组件
          </div>
          {missing.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                openWidget(item.id);
                setOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-2 py-1.5 hover:bg-[var(--cb-surface-alt)] text-left"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                {getWidgetIcon(item.id, 'w-3.5 h-3.5 cb-text-accent shrink-0')}
                <span className="truncate">{WIDGET_LABEL_ZH[item.id]}</span>
              </span>
              <span className="text-[10px] px-1.5 py-0.5 bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-[var(--cb-ink-muted)] shrink-0">
                {item.status === 'floating' ? '浮窗中' : '未启用'}
              </span>
            </button>
          ))}
          <div className="border-t border-[color:var(--cb-border)] pt-1 mt-1">
            <button
              type="button"
              onClick={() => {
                recallAllSlotWidgets(slot);
                setOpen(false);
              }}
              className="w-full flex items-center justify-center gap-1 px-2 py-1 cb-btn-accent-soft border text-[11px] font-medium"
            >
              <RotateCcw className="w-3 h-3" />
              全部归位
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

interface DockSlotContainerProps {
  slot: DockSlotId;
  renderWidget: (widgetId: WorkspaceWidgetId) => React.ReactNode;
  /** 单栏模式右侧上下堆叠容器内部挂载时使用 */
  embeddedInStack?: boolean;
  stackStyle?: React.CSSProperties;
}

export const DockSlotContainer: React.FC<DockSlotContainerProps> = ({
  slot,
  renderWidget,
  embeddedInStack = false,
  stackStyle,
}) => {
  const layout = useWorkspaceStore((s) => s.workspaceLayout);
  const draggingFloatWidgetId = useWorkspaceStore((s) => s.draggingFloatWidgetId);
  const openWidget = useWorkspaceStore((s) => s.openWidget);
  const setSlotOpen = useWorkspaceStore((s) => s.setSlotOpen);
  const setSlotMode = useWorkspaceStore((s) => s.setSlotMode);
  const tearOutWidget = useWorkspaceStore((s) => s.tearOutWidget);
  const setSlotDockedSize = useWorkspaceStore((s) => s.setSlotDockedSize);
  const reorderSlotTabs = useWorkspaceStore((s) => s.reorderSlotTabs);

  const rootRef = useRef<HTMLDivElement>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const [dragTabId, setDragTabId] = useState<WorkspaceWidgetId | null>(null);
  const [hoverSnap, setHoverSnap] = useState(false);

  const tearTrackerRef = useRef<{
    id: WorkspaceWidgetId;
    startX: number;
    startY: number;
    torn: boolean;
  } | null>(null);

  useEffect(() => {
    SLOT_RECT_REGISTRY.set(slot, () => rootRef.current?.getBoundingClientRect() ?? null);
    return () => {
      SLOT_RECT_REGISTRY.delete(slot);
    };
  }, [slot]);

  useEffect(() => {
    if (!draggingFloatWidgetId || WIDGET_HOME_SLOT[draggingFloatWidgetId] !== slot) {
      setHoverSnap(false);
      return;
    }
    const onMove = (ev: PointerEvent) => {
      setHoverSnap(hitTestDockSlot(ev.clientX, ev.clientY, draggingFloatWidgetId) === slot);
    };
    const onUp = () => setHoverSnap(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingFloatWidgetId, slot]);

  const slotEntry = layout.slots[slot];
  if (layout.layoutMode === 'fullscreen' || !slotEntry.open || slotEntry.mode !== 'docked') {
    return null;
  }

  const tabs = getInSlotTabs(layout, slot);
  if (tabs.length === 0) return null;

  const activeId =
    slotEntry.activeWidget && tabs.includes(slotEntry.activeWidget) ? slotEntry.activeWidget : tabs[0];
  const isBottom = slot === 'bottom1';
  const limits = SLOT_SIZE_LIMITS[slot];
  const bottomMinH = getBottomSlotMinHeight(layout.layoutMode, isBottom ? tabs.length : 3);
  const bottomMaxH = getBottomSlotMaxHeight(layout.layoutMode, isBottom ? tabs.length : 3);
  const isMultiBottom = layout.layoutMode !== 'single';

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = rootRef.current?.getBoundingClientRect();
    const startSize = isBottom
      ? Math.round(startRect?.height || bottomMinH)
      : Math.round(startRect?.width || (DEFAULT_SLOT_DOCKED_SIZE[slot] ?? 351));
    const onMove = (ev: PointerEvent) => {
      if (isBottom) {
        const next = Math.max(bottomMinH, Math.min(bottomMaxH, Math.round(startSize - (ev.clientY - startY))));
        setSlotDockedSize(slot, next);
      } else {
        const otherRightSlot: DockSlotId = slot === 'right1' ? 'right2' : 'right1';
        const otherEntry = layout.slots[otherRightSlot];
        const otherOpen = otherEntry.open && otherEntry.mode === 'docked' && getInSlotTabs(layout, otherRightSlot).length > 0;
        const otherSize = otherOpen ? otherEntry.dockedSize ?? (DEFAULT_SLOT_DOCKED_SIZE[otherRightSlot] ?? 251) : 0;
        const maxAllowed = Math.max(
          limits.min,
          Math.min(limits.max, window.innerWidth - otherSize - layout.canvasMinWidthPx)
        );
        const next = Math.max(limits.min, Math.min(maxAllowed, Math.round(startSize - (ev.clientX - startX))));
        setSlotDockedSize(slot, next);
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleTabPointerDown = (id: WorkspaceWidgetId) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('[data-tear-btn]')) return;
    tearTrackerRef.current = { id, startX: e.clientX, startY: e.clientY, torn: false };

    const onMove = (ev: PointerEvent) => {
      const tr = tearTrackerRef.current;
      if (!tr || tr.torn) return;
      const barRect = tabBarRef.current?.getBoundingClientRect();
      if (!barRect) return;
      const outside =
        ev.clientX < barRect.left - 28 ||
        ev.clientX > barRect.right + 28 ||
        ev.clientY < barRect.top - 28 ||
        ev.clientY > barRect.bottom + 28;
      if (outside && Math.hypot(ev.clientX - tr.startX, ev.clientY - tr.startY) > 30) {
        tr.torn = true;
        tearOutWidget(tr.id, {
          x: Math.max(12, Math.round(ev.clientX - 180)),
          y: Math.max(52, Math.round(ev.clientY - 18)),
        });
      }
    };
    const onUp = () => {
      tearTrackerRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // ---- 底部槽位 bottom1：靠左均分竖排页签（单栏 25–50px / 多栏 50–75px，严格封顶 4 等高格零空隙） ----
  if (isBottom) {
    const effectiveBottomH =
      slotEntry.dockedSize !== null
        ? Math.max(bottomMinH, Math.min(bottomMaxH, slotEntry.dockedSize))
        : null;
    const tabCellHeightCls = isMultiBottom
      ? 'flex-1 min-h-[50px] max-h-[75px]'
      : 'flex-1 min-h-[25px] max-h-[50px]';

    return (
      <section
        ref={rootRef as React.RefObject<HTMLElement>}
        data-dock-slot="bottom1"
        data-layer="drawer"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        style={{
          height: effectiveBottomH !== null ? effectiveBottomH : 'auto',
          minHeight: bottomMinH,
          maxHeight: bottomMaxH,
          width: '100%',
          backgroundColor: 'var(--cb-surface)',
          color: 'var(--cb-ink)',
          borderColor: 'var(--cb-border)',
        }}
        className="cb-dock-bottom-shell relative shrink-0 flex flex-row border-t overflow-hidden select-text"
      >
        <div
          onPointerDown={startResize}
          onDoubleClick={() => setSlotDockedSize('bottom1', null)}
          title="上下拖动调整高度 · 双击恢复自适应内容高度"
          className="absolute top-0 left-0 right-0 h-1.5 z-30 cursor-row-resize hover:cb-bg-accent-soft transition-colors"
        />

        {/* 左侧竖排均分轨：3 个页签 + 底部合并按钮格（完全等高） */}
        <div
          ref={tabBarRef}
          style={{
            backgroundColor: 'var(--cb-surface-alt)',
            borderColor: 'var(--cb-border)',
          }}
          className="w-[100px] shrink-0 border-r flex flex-col min-h-0 select-none"
        >
          {tabs.map((id) => {
            const isActive = id === activeId;
            return (
              <button
                key={id}
                type="button"
                data-slot-tab={id}
                draggable
                onPointerDown={handleTabPointerDown(id)}
                onDragStart={(e) => {
                  setDragTabId(id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragTabId && dragTabId !== id) reorderSlotTabs(slot, dragTabId, id);
                  setDragTabId(null);
                }}
                onDragEnd={() => setDragTabId(null)}
                onClick={() => openWidget(id)}
                onDoubleClick={() => tearOutWidget(id)}
                title={`${WIDGET_LABEL_ZH[id]}（拖出页签栏可拆为独立浮窗 · 双击拆为浮窗）`}
                className={`group relative w-full ${tabCellHeightCls} ${
                  isMultiBottom
                    ? 'flex flex-col items-center justify-center gap-0.5 px-1 text-center text-[calc(0.625rem*var(--cb-text-scale))]'
                    : 'flex items-center gap-1.5 px-2 text-left text-[calc(0.6875rem*var(--cb-text-scale))]'
                } border-l-2 transition-colors ${
                  isActive
                    ? 'bg-[var(--cb-surface)] cb-text-accent font-semibold border-[color:var(--cb-accent)]'
                    : 'text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)] border-transparent'
                } ${dragTabId === id ? 'opacity-50' : ''}`}
              >
                {getWidgetIcon(id, 'w-3.5 h-3.5 shrink-0')}
                <span className={`truncate ${isMultiBottom ? 'leading-tight' : 'flex-1'}`}>{WIDGET_LABEL_ZH[id]}</span>
              </button>
            );
          })}

          <div
            data-slot-actions="bottom1"
            style={{ borderColor: 'var(--cb-border)' }}
            className={`${tabCellHeightCls} flex items-center justify-around px-1 border-t shrink-0`}
          >
            <MissingWidgetsButton slot="bottom1" popoverSide="right-up" />
            <button
              type="button"
              onClick={() => setSlotMode('bottom1', 'floating')}
              className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]"
              title="将「实验与筛选」整栏切换为浮窗"
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSlotOpen('bottom1', false)}
              className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]"
              title="收起「实验与筛选」整栏"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 右侧主内容区：单栏/多栏均保持清晰单页签显示，按单栏 25vh / 多栏 50vh 自适应高度 */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {renderWidget(activeId)}
        </div>

        {hoverSnap && draggingFloatWidgetId && (
          <div
            style={{
              borderColor: 'var(--cb-accent)',
              backgroundColor: 'color-mix(in srgb, var(--cb-accent) 14%, transparent)',
            }}
            className="pointer-events-none absolute inset-1 z-40 border-2 border-dashed flex items-center justify-center backdrop-blur-[1px]"
          >
            <span
              style={{ backgroundColor: 'var(--cb-accent)', color: '#fff' }}
              className="px-3 py-1.5 text-xs font-semibold shadow-lg"
            >
              松手复原至「{SLOT_LABEL_ZH[slot]}」页签
            </span>
          </div>
        )}
      </section>
    );
  }

  // ---- 右侧槽位 right1 / right2：顶部 icon+label 页签栏（所有页签与合并按钮格严格同为 50×50px 正方形） ----
  const hasMissing = getMissingWidgetsForSlot(layout, slot).length > 0;
  const r1HasMissing = getMissingWidgetsForSlot(layout, 'right1').length > 0;
  const r1ActionCellW = r1HasMissing ? 74 : 50;
  const r1InStack =
    embeddedInStack &&
    slot === 'right2' &&
    layout.slots.right1.open &&
    layout.slots.right1.mode === 'docked' &&
    getInSlotTabs(layout, 'right1').length > 0;
  const stackedSyncTabW = r1InStack
    ? Math.max(
        50,
        Math.min(
          75,
          Math.floor(
            ((layout.slots.right1.dockedSize ?? DEFAULT_SLOT_DOCKED_SIZE.right1 ?? 351) - 1 - r1ActionCellW) /
              Math.max(1, getInSlotTabs(layout, 'right1').length)
          )
        )
      )
    : null;

  return (
    <aside
      ref={rootRef as React.RefObject<HTMLElement>}
      data-dock-slot={slot}
      data-layer="drawer"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={
        embeddedInStack
          ? {
              width: '100%',
              backgroundColor: 'var(--cb-surface)',
              color: 'var(--cb-ink)',
              borderColor: 'var(--cb-border)',
              ...stackStyle,
            }
          : {
              width: slotEntry.dockedSize ?? DEFAULT_SLOT_DOCKED_SIZE[slot] ?? 351,
              height: '100%',
              backgroundColor: 'var(--cb-surface)',
              color: 'var(--cb-ink)',
              borderColor: 'var(--cb-border)',
            }
      }
      className={
        embeddedInStack
          ? 'relative min-h-0 flex flex-col overflow-hidden select-text'
          : 'cb-dock-side-shell relative shrink-0 flex flex-col border-l overflow-hidden select-text'
      }
    >
      {!embeddedInStack && (
        <div
          onPointerDown={startResize}
          onDoubleClick={() => setSlotDockedSize(slot, DEFAULT_SLOT_DOCKED_SIZE[slot])}
          title="左右拖动调整侧栏宽度 · 双击恢复默认宽度"
          className="absolute top-0 left-0 bottom-0 w-1.5 z-30 cursor-col-resize hover:cb-bg-accent-soft transition-colors"
        />
      )}

      <div
        ref={tabBarRef}
        style={{
          backgroundColor: 'var(--cb-surface-alt)',
          borderColor: 'var(--cb-border)',
        }}
        className="relative flex items-stretch shrink-0 h-[50px] border-b select-none"
      >
        <div className="flex-1 min-w-0 flex items-stretch overflow-x-auto no-scrollbar">
          {tabs.map((id) => {
            const isActive = id === activeId;
            return (
              <button
                key={id}
                type="button"
                data-slot-tab={id}
                draggable
                onPointerDown={handleTabPointerDown(id)}
                onDragStart={(e) => {
                  setDragTabId(id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragTabId && dragTabId !== id) reorderSlotTabs(slot, dragTabId, id);
                  setDragTabId(null);
                }}
                onDragEnd={() => setDragTabId(null)}
                onClick={() => openWidget(id)}
                onDoubleClick={() => tearOutWidget(id)}
                title={`${WIDGET_LABEL_ZH[id]}（拖拽排序 · 拖出页签栏拆为独立浮窗 · 双击拆为浮窗）`}
                style={stackedSyncTabW !== null ? { width: stackedSyncTabW, flex: '0 0 auto' } : undefined}
                className={`group relative flex-1 min-w-[50px] max-w-[75px] flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[calc(0.625rem*var(--cb-text-scale))] border-b-2 transition-colors ${
                  isActive
                    ? 'bg-[var(--cb-surface)] cb-text-accent font-semibold border-[color:var(--cb-accent)]'
                    : 'text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)] border-transparent'
                } ${dragTabId === id ? 'opacity-50' : ''}`}
              >
                {getWidgetIcon(id, 'w-3.5 h-3.5 shrink-0')}
                <span className="truncate leading-tight">{WIDGET_LABEL_ZH[id]}</span>
              </button>
            );
          })}
        </div>

        <div
          data-slot-actions={slot}
          style={{ borderColor: 'var(--cb-border)' }}
          className={`flex items-center justify-center gap-0.5 shrink-0 border-l px-0.5 ${
            hasMissing ? 'w-[74px]' : 'w-[50px]'
          }`}
        >
          <MissingWidgetsButton slot={slot} popoverSide="down" />
          <button
            type="button"
            onClick={() => setSlotMode(slot, 'floating')}
            className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]"
            title={`将「${SLOT_LABEL_ZH[slot]}」整栏切换为浮窗`}
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSlotOpen(slot, false)}
            className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]"
            title={`关闭「${SLOT_LABEL_ZH[slot]}」整栏`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {renderWidget(activeId)}
      </div>

      {hoverSnap && draggingFloatWidgetId && (
        <div
          style={{
            borderColor: 'var(--cb-accent)',
            backgroundColor: 'color-mix(in srgb, var(--cb-accent) 14%, transparent)',
          }}
          className="pointer-events-none absolute inset-1 z-40 border-2 border-dashed flex items-center justify-center backdrop-blur-[1px]"
        >
          <span
            style={{ backgroundColor: 'var(--cb-accent)', color: '#fff' }}
            className="px-3 py-1.5 text-xs font-semibold shadow-lg"
          >
            松手复原至「{SLOT_LABEL_ZH[slot]}」页签
          </span>
        </div>
      )}
    </aside>
  );
};
