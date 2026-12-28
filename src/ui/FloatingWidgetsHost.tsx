import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2, PanelBottom, PanelRight, X } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  ALL_SLOT_IDS,
  ALL_WIDGET_IDS,
  SLOT_LABEL_ZH,
  SLOT_WIDGET_IDS,
  WIDGET_HOME_SLOT,
  WIDGET_LABEL_ZH,
  getInSlotTabs,
  getSlotLabel,
  type DockSlotId,
  type WidgetFloatRect,
  type WorkspaceWidgetId,
} from '../store/workspaceLayout';
import { MissingWidgetsButton, getWidgetIcon, hitTestDockSlot } from './DockSlotContainer';

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const MIN_FLOAT_W = 320;
const MIN_FLOAT_H = 220;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clampRect(r: WidgetFloatRect): WidgetFloatRect {
  if (typeof window === 'undefined') return r;
  const vw = window.innerWidth || 1440;
  const vh = window.innerHeight || 900;
  const w = clamp(Math.round(r.w), MIN_FLOAT_W, Math.max(MIN_FLOAT_W, Math.round(vw * 0.94)));
  const h = clamp(Math.round(r.h), MIN_FLOAT_H, Math.max(MIN_FLOAT_H, Math.round(vh * 0.92)));
  const x = clamp(Math.round(r.x), 8, Math.max(8, vw - Math.min(w, 120)));
  const y = clamp(Math.round(r.y), 44, Math.max(44, vh - 48));
  return { x, y, w, h };
}

function useIsPortrait(): boolean {
  const read = () =>
    typeof document !== 'undefined' && document.documentElement.dataset.cbLayout === 'portrait';
  const [p, setP] = useState(read);
  useEffect(() => {
    const sync = () => setP(read());
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-cb-layout'] });
    window.addEventListener('resize', sync);
    return () => {
      obs.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, []);
  return p;
}

interface FloatingFrameProps {
  title: React.ReactNode;
  rect: WidgetFloatRect;
  zIndex: number;
  dataAttrs: Record<string, string>;
  onFocus: () => void;
  onUpdateRect: (next: WidgetFloatRect) => void;
  onDragStart?: () => void;
  onDragEnd?: (ev: PointerEvent) => void;
  dockIcon: React.ReactNode;
  dockTitle: string;
  onDock: () => void;
  onClose: () => void;
  closeTitle: string;
  subBar?: React.ReactNode;
  children: React.ReactNode;
}

const FloatingFrame: React.FC<FloatingFrameProps> = ({
  title,
  rect,
  zIndex,
  dataAttrs,
  onFocus,
  onUpdateRect,
  onDragStart,
  onDragEnd,
  dockIcon,
  dockTitle,
  onDock,
  onClose,
  closeTitle,
  subBar,
  children,
}) => {
  const [prevH, setPrevH] = useState<{ y: number; h: number } | null>(null);
  const rectRef = useRef<WidgetFloatRect>(rect);
  rectRef.current = rect;

  useEffect(() => {
    const onResize = () => onUpdateRect(clampRect(rectRef.current));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [onUpdateRect]);

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('button, input, select, textarea, a, [role="button"]')) return;
    e.preventDefault();
    e.stopPropagation();
    onFocus();
    onDragStart?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const sr = rectRef.current;

    const onMove = (ev: PointerEvent) => {
      const next = clampRect({ ...sr, x: sr.x + (ev.clientX - startX), y: sr.y + (ev.clientY - startY) });
      rectRef.current = next;
      onUpdateRect(next);
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onDragEnd?.(ev);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startResize = (dir: ResizeDir) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onFocus();
    const startX = e.clientX;
    const startY = e.clientY;
    const r = rectRef.current;
    const maxW = Math.max(MIN_FLOAT_W, Math.round(window.innerWidth * 0.94));
    const maxH = Math.max(MIN_FLOAT_H, Math.round(window.innerHeight * 0.92));
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      let { x, y, w, h } = r;
      if (dir.includes('e')) w = clamp(r.w + dx, MIN_FLOAT_W, maxW);
      if (dir.includes('s')) h = clamp(r.h + dy, MIN_FLOAT_H, maxH);
      if (dir.includes('w')) {
        const nw = clamp(r.w - dx, MIN_FLOAT_W, maxW);
        x = r.x + (r.w - nw);
        w = nw;
      }
      if (dir.includes('n')) {
        const nh = clamp(r.h - dy, MIN_FLOAT_H, maxH);
        y = r.y + (r.h - nh);
        h = nh;
      }
      const next = clampRect({ x, y, w, h });
      rectRef.current = next;
      onUpdateRect(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const toggleMaxH = () => {
    if (prevH) {
      onUpdateRect(clampRect({ ...rect, y: prevH.y, h: prevH.h }));
      setPrevH(null);
    } else {
      setPrevH({ y: rect.y, h: rect.h });
      onUpdateRect(clampRect({ ...rect, y: 48, h: Math.max(MIN_FLOAT_H, window.innerHeight - 80) }));
    }
  };

  const el = (
    <section
      data-layer="overlay"
      {...dataAttrs}
      onPointerDown={(e) => {
        e.stopPropagation();
        onFocus();
      }}
      onWheel={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        zIndex: Math.min(48, Math.max(30, zIndex)),
        backgroundColor: 'var(--cb-surface)',
        color: 'var(--cb-ink)',
        borderColor: 'var(--cb-border)',
      }}
      className="cb-bauhaus-card border shadow-2xl flex flex-col overflow-hidden"
    >
      <div
        onPointerDown={startDrag}
        style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
        className="h-9 px-2.5 border-b flex items-center justify-between gap-2 shrink-0 cursor-move select-none"
      >
        <div className="min-w-0 flex-1 flex items-center gap-1.5 text-xs font-semibold">{title}</div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={toggleMaxH}
            className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)]"
            title={prevH ? '恢复高度' : '拉满窗口高度'}
          >
            {prevH ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onDock}
            className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]"
            title={dockTitle}
          >
            {dockIcon}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]"
            title={closeTitle}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {subBar}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>

      <div onPointerDown={startResize('n')} className="absolute inset-x-2 top-0 h-1.5 cursor-ns-resize" />
      <div onPointerDown={startResize('s')} className="absolute inset-x-2 bottom-0 h-1.5 cursor-ns-resize" />
      <div onPointerDown={startResize('w')} className="absolute inset-y-2 left-0 w-1.5 cursor-ew-resize" />
      <div onPointerDown={startResize('e')} className="absolute inset-y-2 right-0 w-1.5 cursor-ew-resize" />
      <div onPointerDown={startResize('nw')} className="absolute top-0 left-0 w-2.5 h-2.5 cursor-nwse-resize" />
      <div onPointerDown={startResize('ne')} className="absolute top-0 right-0 w-2.5 h-2.5 cursor-nesw-resize" />
      <div onPointerDown={startResize('sw')} className="absolute bottom-0 left-0 w-2.5 h-2.5 cursor-nesw-resize" />
      <div onPointerDown={startResize('se')} className="absolute bottom-0 right-0 w-2.5 h-2.5 cursor-nwse-resize" />
    </section>
  );
  return typeof document !== 'undefined' ? createPortal(el, document.body) : el;
};

interface FloatingWidgetsHostProps {
  renderWidget: (widgetId: WorkspaceWidgetId) => React.ReactNode;
}

/** 移动端竖屏统一底部抽屉（3 栏一键切换 + 可拖拽高度 + 完整保留全部 10 个子组件） */
const PortraitMobileDrawer: React.FC<{ renderWidget: (id: WorkspaceWidgetId) => React.ReactNode }> = ({
  renderWidget,
}) => {
  const layout = useWorkspaceStore((s) => s.workspaceLayout);
  const setSlotOpen = useWorkspaceStore((s) => s.setSlotOpen);
  const openWidget = useWorkspaceStore((s) => s.openWidget);
  const dockWidgetBack = useWorkspaceStore((s) => s.dockWidgetBack);
  const locale = useWorkspaceStore((s) => s.nameDisplayLocale);
  const [heightVh, setHeightVh] = useState(64);

  const visibleSlotIds = ALL_SLOT_IDS.filter(
    (s) => SLOT_WIDGET_IDS[s].length > 0 || layout.slots[s].tabOrder.length > 0
  );
  const openSlots = visibleSlotIds.filter((s) => layout.slots[s].open && layout.layoutMode !== 'fullscreen');
  const floatingWidgets = ALL_WIDGET_IDS.filter((id) => layout.widgets[id].status === 'floating');
  const activeSlot: DockSlotId | null =
    openSlots[0] ?? (floatingWidgets[0] ? WIDGET_HOME_SLOT[floatingWidgets[0]] : null);

  if (!activeSlot || layout.layoutMode === 'fullscreen') return null;

  const tabs = getInSlotTabs(layout, activeSlot);
  const fallbackFloat = floatingWidgets.find((id) => WIDGET_HOME_SLOT[id] === activeSlot);
  const activeWidget: WorkspaceWidgetId | null =
    fallbackFloat ??
    (layout.slots[activeSlot].activeWidget && tabs.includes(layout.slots[activeSlot].activeWidget!)
      ? layout.slots[activeSlot].activeWidget!
      : tabs[0] ?? null);

  if (!activeWidget) return null;

  const startDragH = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startVh = heightVh;
    const vh = Math.max(320, window.innerHeight);
    const onMove = (ev: PointerEvent) => {
      const next = clamp(Math.round(startVh + ((startY - ev.clientY) / vh) * 100), 36, 92);
      setHeightVh(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const sheet = (
    <section
      data-layer="overlay"
      data-mobile-sheet="true"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{
        height: `${heightVh}vh`,
        backgroundColor: 'var(--cb-surface)',
        color: 'var(--cb-ink)',
        borderColor: 'var(--cb-border)',
      }}
      className="fixed inset-x-0 bottom-0 z-[45] border-t-2 shadow-2xl flex flex-col overflow-hidden"
    >
      {/* 顶部拖拽高度手柄 + 三档高度 */}
      <div
        onPointerDown={startDragH}
        style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
        className="relative h-6 shrink-0 border-b flex items-center justify-center touch-none select-none cursor-row-resize"
      >
        <span className="w-10 h-1 rounded-full bg-[color:var(--cb-border)]" />
        <div className="absolute right-2 flex items-center gap-1">
          {[42, 68, 90].map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setHeightVh(pct);
              }}
              className={`px-1.5 py-0 text-[10px] font-mono border ${
                Math.abs(heightVh - pct) <= 6
                  ? 'cb-block-active font-semibold'
                  : 'border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]'
              }`}
            >
              {pct}%
            </button>
          ))}
        </div>
      </div>

      {/* 有效栏位一键切换条 + 关闭（自动过滤已隐藏空槽位如 bottom1/数据分析） */}
      <div
        style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
        className="flex items-center justify-between gap-1 px-2 py-1 border-b shrink-0"
      >
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {visibleSlotIds.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                for (const other of ALL_SLOT_IDS) {
                  setSlotOpen(other, other === s);
                }
              }}
              className={`px-2 py-1 text-[11px] whitespace-nowrap border transition-colors ${
                s === activeSlot
                  ? 'cb-block-active font-semibold'
                  : 'bg-[var(--cb-surface)] border-[color:var(--cb-border)] text-[var(--cb-ink)]'
              }`}
            >
              {getSlotLabel(s, locale)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            for (const s of ALL_SLOT_IDS) setSlotOpen(s, false);
            for (const id of floatingWidgets) dockWidgetBack(id);
          }}
          className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)] shrink-0"
          title="收起面板"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 当前栏内横向页签 + 「+」缺失按钮 */}
      <div
        style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
        className="flex items-center gap-1 px-2 py-1 border-b shrink-0 overflow-x-auto no-scrollbar"
      >
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => openWidget(id)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] whitespace-nowrap border shrink-0 transition-colors ${
              id === activeWidget
                ? 'cb-btn-accent-soft font-semibold'
                : 'border-transparent text-[var(--cb-ink-muted)]'
            }`}
          >
            {getWidgetIcon(id, 'w-3 h-3 shrink-0')}
            {WIDGET_LABEL_ZH[id]}
          </button>
        ))}
        <MissingWidgetsButton slot={activeSlot} popoverSide="down" />
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {renderWidget(activeWidget)}
      </div>
    </section>
  );

  return typeof document !== 'undefined' ? createPortal(sheet, document.body) : sheet;
};

export const FloatingWidgetsHost: React.FC<FloatingWidgetsHostProps> = ({ renderWidget }) => {
  const isPortrait = useIsPortrait();
  const layout = useWorkspaceStore((s) => s.workspaceLayout);
  const draggingFloatWidgetId = useWorkspaceStore((s) => s.draggingFloatWidgetId);
  const setDraggingFloatWidgetId = useWorkspaceStore((s) => s.setDraggingFloatWidgetId);
  const setSlotOpen = useWorkspaceStore((s) => s.setSlotOpen);
  const setSlotMode = useWorkspaceStore((s) => s.setSlotMode);
  const focusSlotFloat = useWorkspaceStore((s) => s.focusSlotFloat);
  const updateSlotFloatRect = useWorkspaceStore((s) => s.updateSlotFloatRect);
  const openWidget = useWorkspaceStore((s) => s.openWidget);
  const tearOutWidget = useWorkspaceStore((s) => s.tearOutWidget);
  const dockWidgetBack = useWorkspaceStore((s) => s.dockWidgetBack);
  const closeWidget = useWorkspaceStore((s) => s.closeWidget);
  const focusFloatWidget = useWorkspaceStore((s) => s.focusFloatWidget);
  const updateWidgetFloatRect = useWorkspaceStore((s) => s.updateWidgetFloatRect);

  if (isPortrait) {
    return <PortraitMobileDrawer renderWidget={renderWidget} />;
  }

  const floatingSlots = ALL_SLOT_IDS.filter(
    (s) => layout.slots[s].open && layout.slots[s].mode === 'floating' && getInSlotTabs(layout, s).length > 0
  );
  const floatingWidgets = ALL_WIDGET_IDS.filter((id) => layout.widgets[id].status === 'floating');

  const edgeSnapHint = (() => {
    if (!draggingFloatWidgetId) return null;
    const home = WIDGET_HOME_SLOT[draggingFloatWidgetId];
    const slot = layout.slots[home];
    if (slot.open && slot.mode === 'docked' && layout.layoutMode !== 'fullscreen') return null;
    return { slot: home, label: SLOT_LABEL_ZH[home] };
  })();

  return (
    <>
      {/* 1. 整栏浮窗 */}
      {floatingSlots.map((slot) => {
        const entry = layout.slots[slot];
        const tabs = getInSlotTabs(layout, slot);
        const activeId =
          entry.activeWidget && tabs.includes(entry.activeWidget) ? entry.activeWidget : tabs[0];
        return (
          <FloatingFrame
            key={`slot-${slot}`}
            title={
              <>
                {getWidgetIcon(activeId, 'w-3.5 h-3.5 cb-text-accent shrink-0')}
                <span className="truncate">{SLOT_LABEL_ZH[slot]}</span>
                <span className="text-[10px] font-normal text-[var(--cb-ink-muted)] hidden sm:inline">
                  · 整栏浮窗
                </span>
              </>
            }
            rect={entry.floatRect}
            zIndex={entry.zIndex}
            dataAttrs={{ 'data-floating-slot': slot }}
            onFocus={() => focusSlotFloat(slot)}
            onUpdateRect={(r) => updateSlotFloatRect(slot, r)}
            dockIcon={slot === 'bottom1' ? <PanelBottom className="w-3.5 h-3.5" /> : <PanelRight className="w-3.5 h-3.5" />}
            dockTitle={`将「${SLOT_LABEL_ZH[slot]}」整栏贴回边缘`}
            onDock={() => setSlotMode(slot, 'docked')}
            onClose={() => setSlotOpen(slot, false)}
            closeTitle={`关闭「${SLOT_LABEL_ZH[slot]}」整栏`}
            subBar={
              <div
                style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
                className="flex items-center justify-between gap-1 px-1.5 py-1 border-b shrink-0 overflow-x-auto no-scrollbar"
              >
                <div className="flex-1 min-w-0 flex items-stretch gap-0.5">
                  {tabs.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => openWidget(id)}
                      onDoubleClick={() => tearOutWidget(id)}
                      title={`${WIDGET_LABEL_ZH[id]}（双击拆出为独立浮窗）`}
                      className={`inline-flex flex-1 min-w-[56px] items-center justify-center gap-1 px-2 py-0.5 text-[11px] whitespace-nowrap border transition-colors ${
                        id === activeId
                          ? 'cb-btn-accent-soft font-semibold'
                          : 'border-transparent text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]'
                      }`}
                    >
                      {getWidgetIcon(id, 'w-3 h-3 shrink-0')}
                      {WIDGET_LABEL_ZH[id]}
                    </button>
                  ))}
                </div>
                <MissingWidgetsButton slot={slot} popoverSide="down" />
              </div>
            }
          >
            {renderWidget(activeId)}
          </FloatingFrame>
        );
      })}

      {/* 2. 单页签独立浮窗（归位按钮永远是复原加回原栏，绝不互换踢出！） */}
      {floatingWidgets.map((id) => {
        const entry = layout.widgets[id];
        const home = WIDGET_HOME_SLOT[id];
        return (
          <FloatingFrame
            key={`widget-${id}`}
            title={
              <>
                {getWidgetIcon(id, 'w-3.5 h-3.5 cb-text-accent shrink-0')}
                <span className="truncate">{WIDGET_LABEL_ZH[id]}</span>
              </>
            }
            rect={entry.floatRect}
            zIndex={entry.zIndex}
            dataAttrs={{ 'data-floating-widget': id }}
            onFocus={() => focusFloatWidget(id)}
            onUpdateRect={(r) => updateWidgetFloatRect(id, r)}
            onDragStart={() => setDraggingFloatWidgetId(id)}
            onDragEnd={(ev) => {
              const hit = hitTestDockSlot(ev.clientX, ev.clientY, id);
              setDraggingFloatWidgetId(null);
              if (hit === home) dockWidgetBack(id);
            }}
            dockIcon={home === 'bottom1' ? <PanelBottom className="w-3.5 h-3.5" /> : <PanelRight className="w-3.5 h-3.5" />}
            dockTitle={`复原归位到「${SLOT_LABEL_ZH[home]}」页签`}
            onDock={() => dockWidgetBack(id)}
            onClose={() => closeWidget(id)}
            closeTitle={`停用「${WIDGET_LABEL_ZH[id]}」`}
          >
            {renderWidget(id)}
          </FloatingFrame>
        );
      })}

      {edgeSnapHint &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              borderColor: 'var(--cb-accent)',
              backgroundColor: 'color-mix(in srgb, var(--cb-accent) 14%, transparent)',
            }}
            className={`pointer-events-none fixed z-[49] border-2 border-dashed flex items-center justify-center ${
              edgeSnapHint.slot === 'bottom1'
                ? 'inset-x-10 bottom-9 h-24'
                : 'top-16 bottom-9 right-2 w-24'
            }`}
          >
            <span
              style={{ backgroundColor: 'var(--cb-accent)', color: '#fff' }}
              className="px-2 py-1 text-[11px] font-semibold shadow-lg text-center"
            >
              松手复原至
              <br />
              {edgeSnapHint.label}
            </span>
          </div>,
          document.body
        )}
    </>
  );
};
