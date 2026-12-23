/**
 * Lightweight DOM mount-point registry allowing InfiniteCanvas's reaction detail view
 * to render seamlessly inside either DockSlotContainer ('right1') or FloatingWidgetsHost
 * while keeping full direct access to canvas edge/atlas/modal state with zero duplication.
 */

type Listener = (el: HTMLElement | null) => void;

const hosts = new Map<string, HTMLElement | null>();
const listeners = new Map<string, Set<Listener>>();

export function setWidgetPortalHost(key: string, el: HTMLElement | null): void {
  if (hosts.get(key) === el) return;
  hosts.set(key, el);
  const subs = listeners.get(key);
  if (subs) {
    for (const fn of subs) fn(el);
  }
}

export function getWidgetPortalHost(key: string): HTMLElement | null {
  return hosts.get(key) ?? null;
}

export function subscribeWidgetPortalHost(key: string, fn: Listener): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(fn);
  fn(hosts.get(key) ?? null);
  return () => {
    set?.delete(fn);
  };
}
