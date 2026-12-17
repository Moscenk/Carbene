import React from 'react';
import { Check, Maximize, Palette, RotateCcw, Type, X } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  DEFAULT_THEME_ID,
  TEXT_SCALE_PRESETS,
  THEME_PRESETS,
  UI_SCALE_PRESETS,
  type CustomThemeColors,
} from '../theme/themes';

const CUSTOM_FIELDS: Array<{ key: keyof CustomThemeColors; label: string; hint: string }> = [
  { key: 'canvasBg', label: '无限画布底色', hint: '背景与网格区' },
  { key: 'surface', label: '卡片与工具栏底色', hint: '节点卡片、顶栏与抽屉' },
  { key: 'ink', label: '主文字与键线墨色', hint: '骨架线条与正文' },
  { key: 'border', label: '边框与分割线', hint: '1px 细线层级' },
  { key: 'accent', label: '强调色 / 弯箭头', hint: '选中态、箭头与徽章' },
  { key: 'viewer3dBg', label: '3D 视窗背景色', hint: '右侧 3Dmol 画布底色' },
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
            <Palette className="w-4 h-4 text-sky-400" />
            <span className="text-sm font-semibold text-slate-100">
              外观主题与自定义配色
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
          {/* 风格基调切换：鲜明构成派 vs 朴素克制派 */}
          <section className="bg-slate-950 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <div className="text-xs font-semibold text-slate-100">视觉风格基调</div>
              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                鲜明模式启用包豪斯/构成主义大色块；朴素模式回归电纸书/档案纸温润克制
              </div>
            </div>
            <div className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setStyleTone('vivid')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                  styleTone === 'vivid' ? 'cb-block-active' : 'cb-btn-secondary'
                }`}
              >
                鲜明 · 构成派
              </button>
              <button
                type="button"
                onClick={() => setStyleTone('plain')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                  styleTone === 'plain' ? 'cb-block-active' : 'cb-btn-secondary'
                }`}
              >
                朴素 · 纸墨派
              </button>
            </div>
          </section>

          {/* 分类展示内置预设方案：鲜明构成派 & 朴素克制派 */}
          {(
            [
              {
                tone: 'vivid' as const,
                title: '鲜明构成派（海报大色块 · 高反差）',
                items: THEME_PRESETS.filter((p) => p.styleTone === 'vivid'),
              },
              {
                tone: 'plain' as const,
                title: '朴素克制派（电纸书 / 护眼档案纸 / 纯水墨）',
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
                      className={`text-left p-2.5 transition-colors ${
                        active
                          ? 'bg-slate-950 border-t-[3px] border-t-[var(--cb-bauhaus-red)]'
                          : 'bg-slate-950/60 hover:bg-slate-950'
                      }`}
                    >
                      {/* 色卡预览条 */}
                      <div
                        className="h-10 mb-2 p-1.5 flex items-center justify-between cb-keep-border border"
                        style={{
                          backgroundColor: preset.canvasBg,
                          borderColor: preset.border,
                        }}
                      >
                        <div
                          className="h-full w-14 flex items-center justify-center text-[calc(0.625rem*var(--cb-text-scale))] font-bold font-mono"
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
                        {active && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                      </div>
                      <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5 leading-snug">
                        {preset.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {/* 界面缩放与文字大小 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Maximize className="w-3.5 h-3.5" style={{ color: 'var(--cb-accent)' }} />
                  界面缩放与文字大小
                </div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                  适配不同分辨率与观看距离；两项独立生效并自动持久化
                </div>
              </div>
              <button
                type="button"
                onClick={resetScale}
                disabled={uiScale === 1 && textScale === 1}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40"
              >
                <RotateCcw className="w-3 h-3" />
                重置为标准
              </button>
            </div>

            {/* 界面整体缩放 */}
            <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2.5 mb-2.5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                  <Maximize className="w-3 h-3" style={{ color: 'var(--cb-accent)' }} />
                  界面整体缩放
                </div>
                <span
                  className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  style={{ color: 'var(--cb-accent)' }}
                >
                  {Math.round(uiScale * 100)}%
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {UI_SCALE_PRESETS.map((preset) => {
                  const active = Math.abs(uiScale - preset.value) < 0.001;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setUiScale(preset.value)}
                      className={`px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border transition-colors ${
                        active ? 'font-semibold' : ''
                      }`}
                      style={
                        active
                          ? {
                              background: 'var(--cb-accent)',
                              borderColor: 'var(--cb-accent)',
                              color: 'var(--cb-accent-fg)',
                            }
                          : {
                              background: 'transparent',
                              borderColor: 'var(--cb-border)',
                              color: 'var(--cb-ink-muted)',
                            }
                      }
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
                style={{ accentColor: 'var(--cb-accent)' }}
                aria-label="界面整体缩放"
              />
              <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-1">
                同时放大文字、间距与图标；适合小屏高 DPI 或远距离阅读
              </div>
            </div>

            {/* 纯文字缩放 */}
            <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                  <Type className="w-3 h-3" style={{ color: 'var(--cb-accent)' }} />
                  文字大小
                </div>
                <span
                  className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  style={{ color: 'var(--cb-accent)' }}
                >
                  {Math.round(textScale * 100)}%
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {TEXT_SCALE_PRESETS.map((preset) => {
                  const active = Math.abs(textScale - preset.value) < 0.001;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setTextScale(preset.value)}
                      className={`px-2 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] border transition-colors ${
                        active ? 'font-semibold' : ''
                      }`}
                      style={
                        active
                          ? {
                              background: 'var(--cb-accent)',
                              borderColor: 'var(--cb-accent)',
                              color: 'var(--cb-accent-fg)',
                            }
                          : {
                              background: 'transparent',
                              borderColor: 'var(--cb-border)',
                              color: 'var(--cb-ink-muted)',
                            }
                      }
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
                style={{ accentColor: 'var(--cb-accent)' }}
                aria-label="文字大小"
              />
              <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-1">
                只放大文字，布局尺寸不变；适合只想看清小字号的场景
              </div>
            </div>
          </section>

          {/* 自定义配色编辑器 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  自定义配色方案
                  {themeId === 'custom' && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[calc(0.625rem*var(--cb-text-scale))]">
                      当前使用中
                    </span>
                  )}
                </div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                  任意调节以下 6 项核心色值，实时应用并自动持久化到本地
                </div>
              </div>
              <button
                type="button"
                onClick={() => setThemePreset(DEFAULT_THEME_ID)}
                className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
              >
                <RotateCcw className="w-3 h-3" />
                恢复默认主题
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {CUSTOM_FIELDS.map((field) => {
                const value = customColors[field.key];
                return (
                  <label
                    key={field.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2 cursor-pointer hover:border-slate-600"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100">{field.label}</div>
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">{field.hint}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 uppercase">
                        {value}
                      </span>
                      <input
                        type="color"
                        value={value}
                        onChange={(e) => updateCustomColor(field.key, e.target.value)}
                        className="w-7 h-7 rounded cursor-pointer border border-slate-700 bg-transparent p-0"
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
