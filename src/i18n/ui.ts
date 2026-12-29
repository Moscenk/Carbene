/**
 * Bilingual UI helper (`zh` / `en`) for Carbene desktop & web workbench.
 * Syncs with `useWorkspaceStore((s) => s.locale)` so switching language in Settings
 * updates both molecule naming and ALL workspace chrome, panels, modals, and tooltips immediately.
 */
import { useEffect } from 'react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  applyEnglishDomPass,
  restoreChineseDomPass,
  translateZhUiToEn,
} from './enTranslator';

export type UiLocale = 'zh' | 'en';

export function isEnLocale(locale: string | null | undefined): boolean {
  return locale === 'en';
}

export function tr(locale: string | null | undefined, zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}

export function tUi(locale: string | null | undefined, zh: string): string {
  return locale === 'en' ? translateZhUiToEn(zh) : zh;
}

export function useUiLocale(): UiLocale {
  return useWorkspaceStore((s) => (s.locale === 'en' || s.nameDisplayLocale === 'en' ? 'en' : 'zh'));
}

const WIDGET_LABELS_EN: Record<string, string> = {
  view: 'View',
  reaction: 'Rxn',
  properties: 'Props',
  stereo: 'Stereo',
  spectra: 'Spectra',
  ai: 'AI',
  scratchpad: 'Scratch',
  tasks: 'Tasks',
  health: 'Health',
  geometry: 'Geom',
  lab: 'Lab',
  filter: 'Filter',
};

const SLOT_LABELS_EN: Record<string, string> = {
  inspector: 'Inspector',
  tools: 'Tools',
  bottom: 'Lab & Data',
};

const TOOLBOX_GROUPS_EN: Record<string, string> = {
  predict: 'Predict & Design',
  lab: 'Lab & Simulation',
  reference: 'Reference & Atlas',
  data: 'Data & Export',
};

export function getWidgetLabel(id: string, locale: string | null | undefined, fallbackZh: string): string {
  if (locale === 'en') return WIDGET_LABELS_EN[id] ?? translateZhUiToEn(fallbackZh);
  return fallbackZh;
}

export function getSlotLabel(slot: string, locale: string | null | undefined, fallbackZh: string): string {
  if (locale === 'en') return SLOT_LABELS_EN[slot] ?? translateZhUiToEn(fallbackZh);
  return fallbackZh;
}

export function getToolboxGroupTitle(group: string, locale: string | null | undefined, fallbackZh: string): string {
  if (locale === 'en') return TOOLBOX_GROUPS_EN[group] ?? translateZhUiToEn(fallbackZh);
  return fallbackZh;
}

/**
 * Mounts an idempotent rAF-batched DOM mirror when `locale === 'en'` so every dynamic
 * engine status badge, modal tab, dropdown item, and tooltip translates immediately.
 * Switching back to `'zh'` disconnects the observer and restores original Chinese text.
 */
export function useEnglishDomMirror(locale: string | null | undefined): void {
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    if (locale !== 'en') {
      restoreChineseDomPass(document.body);
      return;
    }
    let rafId: number | null = null;
    let applying = false;
    const run = () => {
      rafId = null;
      if (applying) return;
      applying = true;
      try {
        applyEnglishDomPass(document.body);
      } finally {
        applying = false;
      }
    };
    run();
    const obs = new MutationObserver(() => {
      if (applying || rafId !== null) return;
      rafId = window.requestAnimationFrame(run);
    });
    obs.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['title', 'placeholder', 'aria-label'],
    });
    return () => {
      obs.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [locale]);
}
