/**
 * Lightweight bilingual UI helper (`zh` / `en`) for Carbene desktop & web workbench.
 * Syncs with `useWorkspaceStore((s) => s.locale)` so switching language in Settings
 * updates both molecule naming and workspace chrome immediately.
 */

export type UiLocale = 'zh' | 'en';

export function isEnLocale(locale: string | null | undefined): boolean {
  return locale === 'en';
}

export function tr(locale: string | null | undefined, zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}
