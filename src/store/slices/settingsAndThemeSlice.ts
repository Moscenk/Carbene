/**
 * Focused workspace slice: appearance theme, UI/text scale, command palette & 3D display toggles.
 */
import {
  applyScaleToDocument,
  applyThemeToDocument,
  resolveTheme,
  savePersistedTheme,
  TEXT_SCALE_MAX,
  TEXT_SCALE_MIN,
  THEME_PRESETS,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  type CustomThemeColors,
  type StyleTone,
} from '../../theme/themes';

export interface SettingsThemeSliceDeps {
  saveExtPrefsPatch: (patch: { renderStyle3D?: 'ball-stick' | 'sphere' | 'stick' }) => void;
}

export function createSettingsAndThemeSlice(
  set: (patch: any) => void,
  get: () => any,
  deps: SettingsThemeSliceDeps
) {
  return {
    setThemePreset: (themeId: string) => {
      const preset = THEME_PRESETS.find((t) => t.id === themeId);
      const nextCustom: CustomThemeColors = preset
        ? {
            canvasBg: preset.canvasBg,
            surface: preset.surface,
            ink: preset.ink,
            border: preset.border,
            posterAccent: preset.posterAccent,
            accent: preset.accent,
            viewer3dBg: preset.viewer3dBg,
          }
        : get().customColors;
      const theme = resolveTheme(themeId, nextCustom);
      const nextTone: StyleTone = preset ? preset.styleTone : get().styleTone;
      applyThemeToDocument(theme, nextTone);
      savePersistedTheme({
        themeId,
        styleTone: nextTone,
        customColors: nextCustom,
        uiScale: get().uiScale,
        textScale: get().textScale,
      });
      window.setTimeout(() => void get().persistCurrentConfig(), 0);
      set({
        themeId,
        styleTone: nextTone,
        customColors: nextCustom,
        statusMessage: `已切换外观主题：${theme.name}（${nextTone === 'vivid' ? '鲜明对比' : '朴素克制'}）`,
      });
    },
    setStyleTone: (tone: StyleTone) => {
      const currentId = get().themeId;
      const currentPreset = THEME_PRESETS.find((t) => t.id === currentId);
      const targetPreset =
        currentId !== 'custom' && currentPreset && currentPreset.styleTone !== tone
          ? (THEME_PRESETS.find((t) => t.styleTone === tone) ?? currentPreset)
          : currentPreset;
      const nextThemeId = targetPreset ? targetPreset.id : currentId;
      const nextCustom: CustomThemeColors = targetPreset
        ? {
            canvasBg: targetPreset.canvasBg,
            surface: targetPreset.surface,
            ink: targetPreset.ink,
            border: targetPreset.border,
            posterAccent: targetPreset.posterAccent,
            accent: targetPreset.accent,
            viewer3dBg: targetPreset.viewer3dBg,
          }
        : get().customColors;
      const theme = resolveTheme(nextThemeId, nextCustom);
      applyThemeToDocument(theme, tone);
      savePersistedTheme({
        themeId: nextThemeId,
        styleTone: tone,
        customColors: nextCustom,
        uiScale: get().uiScale,
        textScale: get().textScale,
      });
      window.setTimeout(() => void get().persistCurrentConfig(), 0);
      set({
        themeId: nextThemeId,
        styleTone: tone,
        customColors: nextCustom,
        statusMessage: `已切换风格基调：${tone === 'vivid' ? '鲜明对比' : '朴素克制'} · ${theme.name}`,
      });
    },
    updateCustomColor: (key: keyof CustomThemeColors, hex: string) => {
      const activeTheme = resolveTheme(get().themeId, get().customColors);
      const baseColors: CustomThemeColors =
        get().themeId === 'custom'
          ? get().customColors
          : {
              canvasBg: activeTheme.canvasBg,
              surface: activeTheme.surface,
              ink: activeTheme.ink,
              border: activeTheme.border,
              posterAccent: activeTheme.posterAccent,
              accent: activeTheme.accent,
              viewer3dBg: activeTheme.viewer3dBg,
              nodeBorderNormal: activeTheme.nodeBorderNormal,
              nodeBorderCatalyst: activeTheme.nodeBorderCatalyst,
              nodeBorderSolvent: activeTheme.nodeBorderSolvent,
              nodeBorderSolventConflict: activeTheme.nodeBorderSolventConflict,
              nodeBorderIntermediate: activeTheme.nodeBorderIntermediate,
              nodeBorderTransitionState: activeTheme.nodeBorderTransitionState,
              nodeBorderPhoton: activeTheme.nodeBorderPhoton,
              arrowDefault: activeTheme.arrowDefault,
              arrowActive: activeTheme.arrowActive,
              arrowNuclear: activeTheme.arrowNuclear,
              semSuccess: activeTheme.semSuccess,
              semWarning: activeTheme.semWarning,
              semDanger: activeTheme.semDanger,
              semKinetics: activeTheme.semKinetics,
            };
      const nextCustom: CustomThemeColors = { ...baseColors, [key]: hex };
      if (key === 'arrowDefault') {
        nextCustom.nodeBorderNormal = hex;
      } else if (key === 'nodeBorderNormal') {
        nextCustom.arrowDefault = hex;
      }
      const theme = resolveTheme('custom', nextCustom);
      applyThemeToDocument(theme, get().styleTone);
      savePersistedTheme({
        themeId: 'custom',
        styleTone: get().styleTone,
        customColors: nextCustom,
        uiScale: get().uiScale,
        textScale: get().textScale,
      });
      window.setTimeout(() => void get().persistCurrentConfig(), 0);
      set({
        themeId: 'custom',
        customColors: nextCustom,
        statusMessage: '已应用自定义配色方案',
      });
    },
    applyImportedCustomTheme: (colors: CustomThemeColors, name?: string, styleTone?: StyleTone) => {
      const nextTone: StyleTone = styleTone ?? get().styleTone;
      const theme = resolveTheme('custom', colors);
      applyThemeToDocument(theme, nextTone);
      savePersistedTheme({
        themeId: 'custom',
        styleTone: nextTone,
        customColors: colors,
        uiScale: get().uiScale,
        textScale: get().textScale,
      });
      window.setTimeout(() => void get().persistCurrentConfig(), 0);
      set({
        themeId: 'custom',
        styleTone: nextTone,
        customColors: colors,
        statusMessage: `已导入自定义主题：${name || '自定义主题'}`,
      });
    },
    setUiScale: (value: number) => {
      const next = Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, Number(value) || 1));
      applyScaleToDocument(next, get().textScale);
      savePersistedTheme({
        themeId: get().themeId,
        styleTone: get().styleTone,
        customColors: get().customColors,
        uiScale: next,
        textScale: get().textScale,
      });
      window.setTimeout(() => void get().persistCurrentConfig(), 0);
      set({ uiScale: next, statusMessage: `界面缩放：${Math.round(next * 100)}%` });
    },
    setTextScale: (value: number) => {
      const next = Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, Number(value) || 1));
      applyScaleToDocument(get().uiScale, next);
      savePersistedTheme({
        themeId: get().themeId,
        styleTone: get().styleTone,
        customColors: get().customColors,
        uiScale: get().uiScale,
        textScale: next,
      });
      window.setTimeout(() => void get().persistCurrentConfig(), 0);
      set({ textScale: next, statusMessage: `文字缩放：${Math.round(next * 100)}%` });
    },
    resetScale: () => {
      applyScaleToDocument(1, 1);
      savePersistedTheme({
        themeId: get().themeId,
        styleTone: get().styleTone,
        customColors: get().customColors,
        uiScale: 1,
        textScale: 1,
      });
      window.setTimeout(() => void get().persistCurrentConfig(), 0);
      set({ uiScale: 1, textScale: 1, statusMessage: '已重置界面与文字缩放为标准' });
    },
    setCommandPaletteOpen: (open: boolean) => set({ commandPaletteOpen: open }),
    setRenderStyle3D: (style: 'ball-stick' | 'sphere' | 'stick') => {
      deps.saveExtPrefsPatch({ renderStyle3D: style });
      set({ renderStyle3D: style });
    },
    setSurfaceMode3D: (mode: 'none' | 'vdw' | 'esp') => set({ surfaceMode3D: mode }),
    toggleHydrogens3D: () => set((s: any) => ({ showHydrogens3D: !s.showHydrogens3D })),
    toggleBondLengths3D: () => set((s: any) => ({ showBondLengths3D: !s.showBondLengths3D })),
  };
}
