import React from 'react';
import { Check, Maximize, Palette, RotateCcw, Type, X } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  DEFAULT_THEME_ID,
  TEXT_SCALE_PRESETS,
  THEME_PRESETS,
  UI_SCALE_PRESETS,
  resolveTheme,
  type CustomThemeColors,
} from '../theme/themes';

const CUSTOM_FIELDS: Array<{ key: keyof CustomThemeColors; label: string }> = [
  { key: 'canvasBg', label: '画布底色' },
  { key: 'surface', label: '面板底色' },
  { key: 'ink', label: '主文字' },
  { key: 'border', label: '分割线' },
  { key: 'posterAccent', label: '大类强调色' },
  { key: 'accent', label: '细分强调色' },
  { key: 'viewer3dBg', label: '3D 背景' },
];

export const ThemeModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.showThemeModal);
  const setOpen = useWorkspaceStore((s) => s.setShowThemeModal);
  const themeId = useWorkspaceStore((s) => s.themeId);
  const styleTone = useWorkspaceStore((s) => s.styleTone);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const setThemePreset = useWorkspaceStore((s) => s.setThemePreset);
  const setStyleTone = useWorkspaceStore((s) => s.setStyleTone);
  const updateCustomColor = useWorkspaceStore((s) => s.updateCustomColor);
  const uiScale = useWorkspaceStore((s) => s.uiScale);
  const textScale = useWorkspaceStore((s) => s.textScale);
  const setUiScale = useWorkspaceStore((s) => s.setUiScale);
  const setTextScale = useWorkspaceStore((s) => s.setTextScale);
  const resetScale = useWorkspaceStore((s) => s.resetScale);

  if (!open) return null;
  const activeTheme = resolveTheme(themeId, customColors);

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4" style={{ color: 'var(--cb-bauhaus-red)' }} />
            <span className="text-sm font-semibold text-slate-100">
              外观与配色
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-5">
          {/* 风格切换 */}
          <section className="bg-slate-950 px-3 py-2.5 flex items-center justify-between gap-2.5">
            <div className="text-xs font-semibold text-slate-100">风格</div>
            <div className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setStyleTone('vivid')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                  styleTone === 'vivid' ? 'cb-major-active' : 'cb-btn-secondary'
                }`}
              >
                鲜明
              </button>
              <button
                type="button"
                onClick={() => setStyleTone('plain')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                  styleTone === 'plain' ? 'cb-major-active' : 'cb-btn-secondary'
                }`}
              >
                朴素
              </button>
            </div>
          </section>

          {/* 内置配色 */}
          {(
            [
              {
                tone: 'vivid' as const,
                title: '鲜明',
                items: THEME_PRESETS.filter((p) => p.styleTone === 'vivid'),
              },
              {
                tone: 'plain' as const,
                title: '朴素',
                items: THEME_PRESETS.filter((p) => p.styleTone === 'plain'),
              },
            ]
          ).map((group) => (
            <section key={group.tone}>
              <div className="text-xs font-semibold text-slate-200 mb-2">
                {group.title}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {group.items.map((preset) => {
                  const active = themeId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setThemePreset(preset.id)}
                      className={`cb-theme-card text-left p-2.5 transition-colors ${active ? 'cb-theme-card-active' : ''}`}
                    >
                      {/* 色卡预览条 */}
                      <div
                        className="h-9 mb-2 p-1.5 flex items-center justify-between cb-keep-border border"
                        style={{
                          backgroundColor: preset.canvasBg,
                          borderColor: preset.border,
                        }}
                      >
                        <div
                          className="h-full w-12 flex items-center justify-center text-[calc(0.625rem*var(--cb-text-scale))] font-bold font-mono"
                          style={{
                            backgroundColor: preset.styleTone === 'vivid' ? preset.ink : preset.surfaceAlt,
                            color: preset.styleTone === 'vivid' ? preset.surface : preset.ink,
                          }}
                        >
                          Cb
                        </div>
                        <div className="flex items-center gap-1">
                          <span
                            className="w-3.5 h-3.5"
                            style={{ backgroundColor: preset.posterAccent }}
                          />
                          <span
                            className="w-3.5 h-3.5"
                            style={{ backgroundColor: preset.accent }}
                          />
                          <span
                            className="w-3.5 h-3.5"
                            style={{ backgroundColor: preset.ink }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-slate-100">{preset.name}</span>
                        {active && (
                          <Check
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: 'var(--cb-bauhaus-red)' }}
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {/* 界面缩放 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2.5">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Maximize className="w-3.5 h-3.5" style={{ color: 'var(--cb-bauhaus-red)' }} />
                界面缩放
              </div>
              <button
                type="button"
                onClick={resetScale}
                disabled={uiScale === 1 && textScale === 1}
                className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] disabled:opacity-40"
              >
                <RotateCcw className="w-3 h-3" />
                重置
              </button>
            </div>

            {/* 界面整体缩放 */}
            <div className="bg-slate-950/60 px-3 py-2.5 mb-2">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                  <Maximize className="w-3 h-3" style={{ color: 'var(--cb-bauhaus-red)' }} />
                  整体缩放
                </div>
                <span
                  className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  style={{ color: 'var(--cb-bauhaus-red)' }}
                >
                  {Math.round(uiScale * 100)}%
                </span>
              </div>
              <div className="flex flex-wrap gap-1 mb-2">
                {UI_SCALE_PRESETS.map((preset) => {
                  const active = Math.abs(uiScale - preset.value) < 0.001;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setUiScale(preset.value)}
                      className={`px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        active ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                      }`}
                    >
                      {preset.label} {Math.round(preset.value * 100)}%
                    </button>
                  );
                })}
              </div>
              <input
                type="range"
                min={75}
                max={200}
                step={5}
                value={Math.round(uiScale * 100)}
                onChange={(e) => setUiScale(Number(e.target.value) / 100)}
                className="w-full cursor-pointer"
                style={{ accentColor: 'var(--cb-bauhaus-red)' }}
                aria-label="整体缩放"
              />
            </div>

            {/* 文字大小 */}
            <div className="bg-slate-950/60 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                  <Type className="w-3 h-3" style={{ color: 'var(--cb-bauhaus-red)' }} />
                  文字大小
                </div>
                <span
                  className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  style={{ color: 'var(--cb-bauhaus-red)' }}
                >
                  {Math.round(textScale * 100)}%
                </span>
              </div>
              <div className="flex flex-wrap gap-1 mb-2">
                {TEXT_SCALE_PRESETS.map((preset) => {
                  const active = Math.abs(textScale - preset.value) < 0.001;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setTextScale(preset.value)}
                      className={`px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        active ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                      }`}
                    >
                      {preset.label} {Math.round(preset.value * 100)}%
                    </button>
                  );
                })}
              </div>
              <input
                type="range"
                min={80}
                max={180}
                step={5}
                value={Math.round(textScale * 100)}
                onChange={(e) => setTextScale(Number(e.target.value) / 100)}
                className="w-full cursor-pointer"
                style={{ accentColor: 'var(--cb-bauhaus-red)' }}
                aria-label="文字大小"
              />
            </div>
          </section>

          {/* 自定义配色 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2.5">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                自定义配色
                {themeId === 'custom' && (
                  <span className="cb-pill-accent px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))]">
                    使用中
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setThemePreset(DEFAULT_THEME_ID)}
                className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
              >
                <RotateCcw className="w-3 h-3" />
                恢复默认
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {CUSTOM_FIELDS.map((field) => {
                const value = activeTheme[field.key];
                return (
                  <label
                    key={field.key}
                    className="flex items-center justify-between gap-2 bg-slate-950/60 px-3 py-2 cursor-pointer"
                  >
                    <div className="text-xs font-medium text-slate-100">{field.label}</div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 uppercase">
                        {value}
                      </span>
                      <input
                        type="color"
                        value={value}
                        onChange={(e) => updateCustomColor(field.key, e.target.value)}
                        className="w-7 h-7 cursor-pointer cb-keep-border border border-[var(--cb-border)] bg-transparent p-0"
                      />
                    </div>
                  </label>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
