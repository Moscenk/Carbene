import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Maximize2,
  Minimize2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PictureInPicture2,
  X,
} from 'lucide-react';

export type PanelDockSide = 'left' | 'right' | 'bottom';
export type PanelShellMode = 'docked' | 'floating';

export interface FloatRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PersistedShellState {
  mode: PanelShellMode;
  dockedSize: number;
  floatRect: FloatRect;
  portraitHeightVh?: number;
}

export interface DockablePanelShellProps {
  panelId: string;
  dockSide: PanelDockSide;
  defaultDockedSize: number;
  minDockedSize: number;
  maxDockedSize: number;
  defaultFloatRect: FloatRect;
  headerContent: React.ReactNode;
  headerActions?: React.ReactNode;
  /** Optional second bar rendered below the title bar (e.g., tabs or filter controls) */
  headerSubBar?: React.ReactNode;
  onClose?: () => void;
  closeTitle?: string;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const MIN_FLOAT_W = 320;
const MIN_FLOAT_H = 240;

let topFloatZIndex = 62;
function nextFloatZIndex(): number {
  topFloatZIndex += 1;
  return topFloatZIndex;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function clampFloatRect(rect: FloatRect): FloatRect {
  if (typeof window === 'undefined') return rect;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxW = Math.max(MIN_FLOAT_W, Math.round(vw * 0.92));
  const maxH = Math.max(MIN_FLOAT_H, Math.round(vh * 0.92));
  const w = clamp(Math.round(rect.w), MIN_FLOAT_W, maxW);
  const h = clamp(Math.round(rect.h), MIN_FLOAT_H, maxH);
  const x = clamp(Math.round(rect.x), 8, Math.max(8, vw - Math.min(w, 120)));
  const y = clamp(Math.round(rect.y), 40, Math.max(40, vh - 48));
  return { x, y, w, h };
}

function loadShellState(
  panelId: string,
  defaultDockedSize: number,
  minDockedSize: number,
  maxDockedSize: number,
  defaultFloatRect: FloatRect
): PersistedShellState {
  const fallback: PersistedShellState = {
    mode: 'docked',
    dockedSize: defaultDockedSize,
    floatRect: clampFloatRect(defaultFloatRect),
    portraitHeightVh: 62,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(`carbene.panelShell.${panelId}.v1`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedShellState>;
    return {
      mode: parsed.mode === 'floating' ? 'floating' : 'docked',
      dockedSize:
        typeof parsed.dockedSize === 'number' && Number.isFinite(parsed.dockedSize)
          ? clamp(Math.round(parsed.dockedSize), minDockedSize, maxDockedSize)
          : defaultDockedSize,
      floatRect:
        parsed.floatRect &&
        typeof parsed.floatRect.x === 'number' &&
        typeof parsed.floatRect.y === 'number' &&
        typeof parsed.floatRect.w === 'number' &&
        typeof parsed.floatRect.h === 'number'
          ? clampFloatRect(parsed.floatRect)
          : clampFloatRect(defaultFloatRect),
      portraitHeightVh:
        typeof parsed.portraitHeightVh === 'number' && Number.isFinite(parsed.portraitHeightVh)
          ? clamp(Math.round(parsed.portraitHeightVh), 35, 92)
          : 62,
    };
  } catch {
    return fallback;
  }
}

function saveShellState(panelId: string, state: PersistedShellState): void {
  try {
    localStorage.setItem(`carbene.panelShell.${panelId}.v1`, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

function useIsPortraitLayout(): boolean {
  const read = () => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.dataset.cbLayout === 'portrait';
  };
  const [isPortrait, setIsPortrait] = useState<boolean>(read);

  useEffect(() => {
    const sync = () => setIsPortrait(read());
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-cb-layout'] });
    window.addEventListener('resize', sync);
    return () => {
      obs.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, []);

  return isPortrait;
}

/**
 * 统一可停靠 / 可浮窗 / 可拖拽调尺寸面板外壳
 * 适用于：反应详情面板、多功能查看器、AI 助手、批量筛选表
 */
export const DockablePanelShell: React.FC<DockablePanelShellProps> = ({
  panelId,
  dockSide,
  defaultDockedSize,
  minDockedSize,
  maxDockedSize,
  defaultFloatRect,
  headerContent,
  headerActions,
  headerSubBar,
  onClose,
  closeTitle = '收起面板',
  className = '',
  bodyClassName = 'flex-1 min-h-0 flex flex-col overflow-hidden',
  children,
}) => {
  const isPortrait = useIsPortraitLayout();
  const [shell, setShell] = useState<PersistedShellState>(() =>
    loadShellState(panelId, defaultDockedSize, minDockedSize, maxDockedSize, defaultFloatRect)
  );
  const [floatZ, setFloatZ] = useState<number>(() => nextFloatZIndex());
  const [prevFloatH, setPrevFloatH] = useState<{ y: number; h: number } | null>(null);
  const shellRef = useRef<PersistedShellState>(shell);
  shellRef.current = shell;

  const persist = useCallback(
    (next: PersistedShellState) => {
      shellRef.current = next;
      setShell(next);
      saveShellState(panelId, next);
    },
    [panelId]
  );

  useEffect(() => {
    if (shell.mode !== 'floating') return;
    const onResize = () => {
      setShell((prev) => ({ ...prev, floatRect: clampFloatRect(prev.floatRect) }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [shell.mode]);

  const startDockedResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startSize = shellRef.current.dockedSize;
    const onMove = (ev: PointerEvent) => {
      let nextSize = startSize;
      if (dockSide === 'left') nextSize = startSize + (ev.clientX - startX);
      else if (dockSide === 'right') nextSize = startSize - (ev.clientX - startX);
      else nextSize = startSize - (ev.clientY - startY);
      const clamped = clamp(Math.round(nextSize), minDockedSize, maxDockedSize);
      setShell((prev) => {
        const updated = { ...prev, dockedSize: clamped };
        shellRef.current = updated;
        return updated;
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      saveShellState(panelId, shellRef.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startPortraitResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startVh = shellRef.current.portraitHeightVh ?? 62;
    const vh = Math.max(300, window.innerHeight);
    const onMove = (ev: PointerEvent) => {
      const deltaPct = ((startY - ev.clientY) / vh) * 100;
      const nextVh = clamp(Math.round(startVh + deltaPct), 35, 92);
      setShell((prev) => {
        const updated = { ...prev, portraitHeightVh: nextVh };
        shellRef.current = updated;
        return updated;
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      saveShellState(panelId, shellRef.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startFloatDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea, a, [role="button"]')) return;
    e.preventDefault();
    e.stopPropagation();
    setFloatZ(nextFloatZIndex());
    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = shellRef.current.floatRect;
    const onMove = (ev: PointerEvent) => {
      const next = clampFloatRect({
        ...startRect,
        x: startRect.x + (ev.clientX - startX),
        y: startRect.y + (ev.clientY - startY),
      });
      setShell((prev) => {
        const updated = { ...prev, floatRect: next };
        shellRef.current = updated;
        return updated;
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      saveShellState(panelId, shellRef.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startFloatResize = (dir: ResizeDir) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setFloatZ(nextFloatZIndex());
    const startX = e.clientX;
    const startY = e.clientY;
    const r = shellRef.current.floatRect;
    const maxW = Math.max(MIN_FLOAT_W, Math.round(window.innerWidth * 0.92));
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
      const next = clampFloatRect({ x, y, w, h });
      setShell((prev) => {
        const updated = { ...prev, floatRect: next };
        shellRef.current = updated;
        return updated;
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      saveShellState(panelId, shellRef.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const toggleMode = () => {
    const nextMode: PanelShellMode = shell.mode === 'docked' ? 'floating' : 'docked';
    if (nextMode === 'floating') {
      setFloatZ(nextFloatZIndex());
    }
    setPrevFloatH(null);
    persist({
      ...shell,
      mode: nextMode,
      floatRect: clampFloatRect(shell.floatRect),
    });
  };

  const toggleFloatMaxHeight = () => {
    if (prevFloatH) {
      persist({
        ...shell,
        floatRect: clampFloatRect({
          ...shell.floatRect,
          y: prevFloatH.y,
          h: prevFloatH.h,
        }),
      });
      setPrevFloatH(null);
      return;
    }
    setPrevFloatH({ y: shell.floatRect.y, h: shell.floatRect.h });
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    persist({
      ...shell,
      floatRect: clampFloatRect({
        ...shell.floatRect,
        y: 48,
        h: Math.max(MIN_FLOAT_H, vh - 80),
      }),
    });
  };

  const dockIcon =
    dockSide === 'left' ? (
      <PanelLeft className="w-3.5 h-3.5" />
    ) : dockSide === 'right' ? (
      <PanelRight className="w-3.5 h-3.5" />
    ) : (
      <PanelBottom className="w-3.5 h-3.5" />
    );

  const dockTitle =
    dockSide === 'left'
      ? '停靠到左侧'
      : dockSide === 'right'
        ? '停靠到右侧'
        : '停靠到底部';

  // ---- 竖屏 / 移动端：底部可拖拽三档吸附抽屉 ----
  if (isPortrait) {
    const curVh = shell.portraitHeightVh ?? 62;
    const sheet = (
      <section
        data-layer="overlay"
        data-panel-shell={panelId}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        style={{
          height: `${curVh}vh`,
          backgroundColor: 'var(--cb-surface)',
          color: 'var(--cb-ink)',
          borderColor: 'var(--cb-border)',
        }}
        className={`fixed inset-x-0 bottom-0 z-[75] border-t-2 shadow-2xl flex flex-col overflow-hidden ${className}`}
      >
        <div
          onPointerDown={startPortraitResize}
          className="h-5 shrink-0 flex items-center justify-center gap-2 border-b border-[color:var(--cb-border)] cursor-row-resize touch-none select-none"
          style={{ backgroundColor: 'var(--cb-surface-alt)' }}
          title="上下拖动调整高度"
        >
          <span className="w-9 h-1 rounded-full bg-[color:var(--cb-border)]" />
          <div className="absolute right-2 flex items-center gap-1">
            {[42, 68, 90].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  persist({ ...shell, portraitHeightVh: pct });
                }}
                className={`px-1.5 py-0 text-[10px] font-mono border ${
                  Math.abs(curVh - pct) <= 5
                    ? 'cb-block-active font-semibold'
                    : 'border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>
        <div
          className="min-h-9 px-2.5 py-1.5 border-b border-[color:var(--cb-border)] flex items-center justify-between gap-2 shrink-0"
          style={{ backgroundColor: 'var(--cb-surface)' }}
        >
          <div className="min-w-0 flex-1 flex items-center gap-1.5">{headerContent}</div>
          <div className="flex items-center gap-1 shrink-0">
            {headerActions}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)]"
                title={closeTitle}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        {headerSubBar && (
          <div className="shrink-0 border-b border-[color:var(--cb-border)]">{headerSubBar}</div>
        )}
        <div className={bodyClassName}>{children}</div>
      </section>
    );
    return typeof document !== 'undefined' ? createPortal(sheet, document.body) : sheet;
  }

  // ---- 横屏：浮窗态（Portal + 标题栏拖动 + 八向调尺寸 + 拉满高度） ----
  if (shell.mode === 'floating') {
    const r = shell.floatRect;
    const isMaxH = Boolean(prevFloatH);
    const floatingEl = (
      <section
        data-layer="overlay"
        data-panel-shell={panelId}
        data-panel-mode="floating"
        onPointerDown={(e) => {
          e.stopPropagation();
          setFloatZ(nextFloatZIndex());
        }}
        onWheel={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          left: r.x,
          top: r.y,
          width: r.w,
          height: r.h,
          zIndex: floatZ,
          backgroundColor: 'var(--cb-surface)',
          color: 'var(--cb-ink)',
          borderColor: 'var(--cb-border)',
        }}
        className={`cb-bauhaus-card border shadow-2xl flex flex-col overflow-hidden ${className}`}
      >
        <div
          onPointerDown={startFloatDrag}
          style={{ backgroundColor: 'var(--cb-surface-alt)' }}
          className="min-h-10 px-2.5 py-1.5 border-b border-[color:var(--cb-border)] flex items-center justify-between gap-2 shrink-0 cursor-move select-none"
          title="按住标题栏拖动浮窗位置"
        >
          <div className="min-w-0 flex-1 flex items-center gap-1.5">{headerContent}</div>
          <div className="flex items-center gap-0.5 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={toggleFloatMaxHeight}
              className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)]"
              title={isMaxH ? '恢复浮窗高度' : '拉满窗口高度'}
            >
              {isMaxH ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={toggleMode}
              className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)]"
              title={dockTitle}
            >
              {dockIcon}
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)]"
                title={closeTitle}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        {headerSubBar && (
          <div className="shrink-0 border-b border-[color:var(--cb-border)]">{headerSubBar}</div>
        )}
        <div className={bodyClassName}>{children}</div>

        {/* 八向拖拽缩放热区 */}
        <div onPointerDown={startFloatResize('n')} className="absolute inset-x-2 top-0 h-1.5 cursor-ns-resize" />
        <div onPointerDown={startFloatResize('s')} className="absolute inset-x-2 bottom-0 h-1.5 cursor-ns-resize" />
        <div onPointerDown={startFloatResize('w')} className="absolute inset-y-2 left-0 w-1.5 cursor-ew-resize" />
        <div onPointerDown={startFloatResize('e')} className="absolute inset-y-2 right-0 w-1.5 cursor-ew-resize" />
        <div onPointerDown={startFloatResize('nw')} className="absolute top-0 left-0 w-2.5 h-2.5 cursor-nwse-resize" />
        <div onPointerDown={startFloatResize('ne')} className="absolute top-0 right-0 w-2.5 h-2.5 cursor-nesw-resize" />
        <div onPointerDown={startFloatResize('sw')} className="absolute bottom-0 left-0 w-2.5 h-2.5 cursor-nesw-resize" />
        <div onPointerDown={startFloatResize('se')} className="absolute bottom-0 right-0 w-2.5 h-2.5 cursor-nwse-resize" />
      </section>
    );
    return typeof document !== 'undefined' ? createPortal(floatingEl, document.body) : floatingEl;
  }

  // ---- 横屏：停靠态（全高/全宽 + 5px 拖拽手柄） ----
  const isVertical = dockSide === 'left' || dockSide === 'right';
  const DockTag = isVertical ? 'aside' : 'section';
  const borderClass =
    dockSide === 'left'
      ? 'border-r'
      : dockSide === 'right'
        ? 'border-l'
        : 'border-t';
  const sizeStyle: React.CSSProperties = isVertical
    ? { width: shell.dockedSize, height: '100%' }
    : { height: shell.dockedSize, width: '100%' };

  return (
    <DockTag
      data-panel-shell={panelId}
      data-panel-mode="docked"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{
        ...sizeStyle,
        backgroundColor: 'var(--cb-surface)',
        color: 'var(--cb-ink)',
        borderColor: 'var(--cb-border)',
      }}
      className={`relative shrink-0 ${borderClass} flex flex-col overflow-hidden select-text ${className}`}
    >
      {/* 拖拽调宽/调高手柄 */}
      {dockSide === 'left' && (
        <div
          onPointerDown={startDockedResize}
          title="左右拖动调整面板宽度"
          className="absolute top-0 right-0 bottom-0 w-1.5 z-30 cursor-col-resize hover:cb-bg-accent-soft transition-colors"
        />
      )}
      {dockSide === 'right' && (
        <div
          onPointerDown={startDockedResize}
          title="左右拖动调整面板宽度"
          className="absolute top-0 left-0 bottom-0 w-1.5 z-30 cursor-col-resize hover:cb-bg-accent-soft transition-colors"
        />
      )}
      {dockSide === 'bottom' && (
        <div
          onPointerDown={startDockedResize}
          title="上下拖动调整面板高度"
          className="absolute top-0 left-0 right-0 h-1.5 z-30 cursor-row-resize hover:cb-bg-accent-soft transition-colors"
        />
      )}

      <div
        className="min-h-10 px-2.5 py-1.5 border-b border-[color:var(--cb-border)] flex items-center justify-between gap-2 shrink-0"
        style={{ backgroundColor: 'var(--cb-surface)' }}
      >
        <div className="min-w-0 flex-1 flex items-center gap-1.5">{headerContent}</div>
        <div className="flex items-center gap-0.5 shrink-0">
          {headerActions}
          <button
            type="button"
            onClick={toggleMode}
            className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)]"
            title="切换为可自由拖动与缩放的浮窗"
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="cb-btn-ghost p-1 text-[var(--cb-ink-muted)]"
              title={closeTitle}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      {headerSubBar && (
        <div className="shrink-0 border-b border-[color:var(--cb-border)]">{headerSubBar}</div>
      )}
      <div className={bodyClassName}>{children}</div>
    </DockTag>
  );
};
