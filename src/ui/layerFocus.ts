/**
 * 通用 UI 层级焦点与事件隔离工具（Layer Focus Isolation）。
 *
 * 原则：焦点或指针在哪一层，就只允许操作哪一层；
 * 绝不允许弹窗、抽屉、浮层卡片、下拉菜单、工具栏或可滚动子容器中的
 * 滚轮缩放、指针拖拽或键盘快捷键穿透到底层画布 / 2D 编辑器。
 */

export interface GlobalModalFlags {
  showExportModal?: boolean;
  showEnginesModal?: boolean;
  showPredictModal?: boolean;
  showSandboxModal?: boolean;
  showQuantumModal?: boolean;
  showPeriodicModal?: boolean;
  showEncyclopediaModal?: boolean;
  showOcsrModal?: boolean;
  showBatchDrawer?: boolean;
  showRetroModal?: boolean;
  showThemeModal?: boolean;
  showPhaseModal?: boolean;
  showMacroLabModal?: boolean;
  showCrystalModal?: boolean;
  showIsomerModal?: boolean;
  showWorkbenchModal?: boolean;
  showNuclearModal?: boolean;
  showQuickAddModal?: boolean;
  showScratchpad?: boolean;
  commandPaletteOpen?: boolean;
}

const NON_CANVAS_LAYER_SELECTOR = [
  '[data-modal-overlay="true"]',
  '[data-layer="modal"]',
  '[data-layer="overlay"]',
  '[data-layer="drawer"]',
  '[data-layer="toolbar"]',
  '[role="dialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '.fixed.inset-0',
].join(', ');

const MODAL_OVERLAY_SELECTOR = [
  '[data-modal-overlay="true"]',
  '[data-layer="modal"]',
  '[role="dialog"][aria-modal="true"]',
].join(', ');

export function hasOpenGlobalModal(state: GlobalModalFlags): boolean {
  return Boolean(
    state.showExportModal ||
      state.showEnginesModal ||
      state.showPredictModal ||
      state.showSandboxModal ||
      state.showQuantumModal ||
      state.showPeriodicModal ||
      state.showEncyclopediaModal ||
      state.showOcsrModal ||
      state.showRetroModal ||
      state.showBatchDrawer ||
      state.showThemeModal ||
      state.showPhaseModal ||
      state.showMacroLabModal ||
      state.showCrystalModal ||
      state.showIsomerModal ||
      state.showWorkbenchModal ||
      state.showNuclearModal ||
      state.showQuickAddModal ||
      state.commandPaletteOpen
  );
}

export function hasDomModalOverlay(root?: ParentNode | null): boolean {
  const doc = root ?? (typeof document !== 'undefined' ? document : null);
  if (!doc || typeof doc.querySelector !== 'function') return false;
  return Boolean(doc.querySelector(MODAL_OVERLAY_SELECTOR));
}

export function isEditableTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
  };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (el.isContentEditable) return true;
  if (typeof el.getAttribute === 'function' && el.getAttribute('contenteditable') === 'true') {
    return true;
  }
  return false;
}

export function isInsideNonCanvasLayer(
  target: EventTarget | null | undefined,
  canvasHost?: HTMLElement | null
): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as HTMLElement;

  if (typeof el.closest === 'function' && el.closest(NON_CANVAS_LAYER_SELECTOR)) {
    return true;
  }

  // 如果指定了画布宿主元素，且目标明确位于画布宿主之外（例如侧边抽屉、顶部工具栏、底栏等），
  // 则属于其他 UI 层，禁止穿透操作画布。
  if (canvasHost && typeof canvasHost.contains === 'function') {
    const isDomNode = typeof Node !== 'undefined' && el instanceof Node;
    const isDocumentRoot =
      !isDomNode ||
      (typeof document !== 'undefined' && (el === document.body || el === document.documentElement)) ||
      (typeof (el as unknown as { nodeType?: number }).nodeType === 'number' &&
        (el as unknown as { nodeType?: number }).nodeType === 9);
    if (!isDocumentRoot && !canvasHost.contains(el)) {
      return true;
    }
  }

  return false;
}

export function hasScrollableAncestor(
  target: EventTarget | null | undefined,
  stopAt?: HTMLElement | null
): boolean {
  if (!target || typeof target !== 'object') return false;
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return false;
  }
  let cur: HTMLElement | null = target as HTMLElement;
  while (cur && cur !== stopAt) {
    const style = window.getComputedStyle(cur);
    const overflowY = style.overflowY;
    const overflowX = style.overflowX;
    const canScrollY =
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      cur.scrollHeight > cur.clientHeight + 1;
    const canScrollX =
      (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'overlay') &&
      cur.scrollWidth > cur.clientWidth + 1;
    if (canScrollY || canScrollX) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

export interface CanvasWheelGuardOptions {
  target: EventTarget | null;
  canvasHost: HTMLElement | null;
  globalState: GlobalModalFlags;
  hasLocalModal?: boolean;
  rootDocument?: ParentNode | null;
}

/**
 * 判定底层画布是否允许响应当前滚轮事件（缩放画布）。
 */
export function shouldCanvasHandleWheel(opts: CanvasWheelGuardOptions): boolean {
  if (opts.hasLocalModal) return false;
  if (hasOpenGlobalModal(opts.globalState)) return false;
  if (hasDomModalOverlay(opts.rootDocument)) return false;
  if (isEditableTarget(opts.target)) return false;
  if (isInsideNonCanvasLayer(opts.target, opts.canvasHost)) return false;
  if (hasScrollableAncestor(opts.target, opts.canvasHost)) return false;
  return true;
}

export interface CanvasKeyboardGuardOptions {
  eventTarget: EventTarget | null;
  activeElement: EventTarget | null;
  canvasHost: HTMLElement | null;
  globalState: GlobalModalFlags;
  hasLocalModal?: boolean;
  rootDocument?: ParentNode | null;
}

/**
 * 判定底层画布或 2D 编辑器是否允许响应当前键盘快捷键。
 */
export function shouldCanvasHandleKeyboard(opts: CanvasKeyboardGuardOptions): boolean {
  if (opts.hasLocalModal) return false;
  if (hasOpenGlobalModal(opts.globalState)) return false;
  if (hasDomModalOverlay(opts.rootDocument)) return false;
  if (isEditableTarget(opts.eventTarget) || isEditableTarget(opts.activeElement)) return false;
  if (isInsideNonCanvasLayer(opts.eventTarget, opts.canvasHost)) return false;
  if (opts.activeElement && isInsideNonCanvasLayer(opts.activeElement, opts.canvasHost)) {
    return false;
  }
  return true;
}

/**
 * 当用户点击回到画布本体时，释放停留在其他 UI 层（如侧边抽屉按钮、工具栏控件）上的键盘焦点，
 * 以便焦点自然回归画布层。
 */
export function blurActiveElementOutsideCanvas(canvasHost: HTMLElement | null): void {
  if (typeof document === 'undefined') return;
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body || active === document.documentElement) return;
  if (!canvasHost || !canvasHost.contains(active) || isInsideNonCanvasLayer(active, canvasHost)) {
    active.blur?.();
  }
}
