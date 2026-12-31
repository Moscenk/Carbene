import React from 'react';
import { Check, Download, Languages, Maximize, Monitor, RotateCcw, Type, Upload } from 'lucide-react';
import { CUSTOM_FIELD_GROUPS } from './SettingsWidgets';
import { DEFAULT_THEME_ID, TEXT_SCALE_PRESETS, THEME_PRESETS, UI_SCALE_PRESETS } from '../../theme/themes';

export interface AppearanceTabProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ctx: Record<string, any>;
}

export const AppearanceTab: React.FC<AppearanceTabProps> = ({ ctx }) => {
  const {
    activeArrowStates,
    activeNodeBorders,
    activeTheme,
    handleExportTheme,
    handleImportThemeFile,
    importThemeInputRef,
    isEn,
    nameDisplayLocale,
    resetScale,
    setNameDisplayLocale,
    setStyleTone,
    setTextScale,
    setThemePreset,
    setUiScale,
    setViewportLayoutMode,
    styleTone,
    textScale,
    themeId,
    uiScale,
    updateCustomColor,
    viewportLayoutMode,
  } = ctx;
  return (
    <>
          {/* 上 1：界面语言 */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Languages className="w-3.5 h-3.5 cb-text-accent" />
                {isEn ? 'Interface Language' : '界面语言'}
              </div>
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {isEn ? 'English' : '中文'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {([
                ['zh', '中文', '界面与卡片主标题优先中文常用名，副标题优先中文系统/标准名；缺失时回退英文'],
                ['en', 'English', 'English UI & English common/IUPAC card names (fallback to Chinese if missing)'],
              ] as const).map(([val, lbl, tip]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setNameDisplayLocale(val)}
                  title={tip}
                  className={`px-2 py-1.5 text-xs text-center transition-colors ${
                    nameDisplayLocale === val ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="mt-1.5 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
              {isEn
                ? 'Switches workspace UI and molecule card naming between English and Chinese.'
                : '同步切换工作台界面语言与卡片命名（主标题常用名优先，副标题系统/标准名优先）。'}
            </div>
          </section>
          {/* 上 2：屏幕布局 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 cb-text-accent" />
                {isEn ? 'Screen Layout' : '屏幕布局'}
              </div>
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {viewportLayoutMode === 'auto'
                  ? (isEn ? 'Auto' : '自动')
                  : viewportLayoutMode === 'portrait'
                    ? (isEn ? 'Portrait' : '竖屏')
                    : (isEn ? 'Landscape' : '横屏')}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                ['auto', isEn ? 'Auto' : '自动', isEn ? 'Follow window aspect ratio' : '随屏幕方向与宽度自动切换竖屏/横屏排版'],
                ['portrait', isEn ? 'Portrait' : '竖屏', isEn ? 'Force compact portrait layout' : '强制采用移动竖屏紧凑排版'],
                ['landscape', isEn ? 'Landscape' : '横屏', isEn ? 'Force desktop landscape layout' : '强制采用横屏桌面排版'],
              ] as const).map(([val, lbl, tip]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setViewportLayoutMode(val)}
                  title={tip}
                  className={`px-2 py-1.5 text-xs text-center transition-colors ${
                    viewportLayoutMode === val ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </section>
          {/* 风格切换 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="bg-slate-950 px-3 py-2.5 flex items-center justify-between gap-2.5">
            <div className="text-xs font-semibold text-slate-100">{isEn ? 'Style' : '风格'}</div>
            <div className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setStyleTone('vivid')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                  styleTone === 'vivid' ? 'cb-block-active' : 'cb-btn-secondary'
                }`}
              >
                {isEn ? 'Vivid' : '鲜明'}
              </button>
              <button
                type="button"
                onClick={() => setStyleTone('plain')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                  styleTone === 'plain' ? 'cb-block-active' : 'cb-btn-secondary'
                }`}
              >
                {isEn ? 'Plain' : '朴素'}
              </button>
            </div>
            </div>
          </section>
          {/* 内置配色（跟随上方风格筛选，消除重复分组标题） */}
          <section>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {THEME_PRESETS.filter((p) => p.styleTone === styleTone).map((preset) => {
                const active = themeId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setThemePreset(preset.id)}
                    className={`cb-theme-card text-left p-2.5 transition-colors ${active ? 'cb-theme-card-active' : ''}`}
                  >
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
                        <span className="w-3.5 h-3.5" style={{ backgroundColor: preset.posterAccent }} />
                        <span className="w-3.5 h-3.5" style={{ backgroundColor: preset.accent }} />
                        <span className="w-3.5 h-3.5" style={{ backgroundColor: preset.ink }} />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-slate-100">{preset.name}</span>
                      {active && (
                        <Check className="w-3.5 h-3.5 shrink-0 cb-text-accent" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
          {/* 界面缩放 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2.5">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Maximize className="w-3.5 h-3.5 cb-text-accent" />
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
                  <Maximize className="w-3 h-3 cb-text-accent" />
                  整体缩放
                </div>
                <span
                  className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] cb-text-accent"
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
                style={{ accentColor: 'var(--cb-accent)' }}
                aria-label="整体缩放"
              />
            </div>

            {/* 文字大小 */}
            <div className="bg-slate-950/60 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                  <Type className="w-3 h-3 cb-text-accent" />
                  文字大小
                </div>
                <span
                  className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] cb-text-accent"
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
                style={{ accentColor: 'var(--cb-accent)' }}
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
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                <button
                  type="button"
                  onClick={() => void handleExportTheme()}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                  title="导出当前主题配色为独立 .carbene-theme.json 文件"
                >
                  <Download className="w-3 h-3" />
                  导出主题
                </button>
                <button
                  type="button"
                  onClick={() => importThemeInputRef.current?.click()}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                  title="导入 .carbene-theme.json 主题文件（不影响其他系统配置）"
                >
                  <Upload className="w-3 h-3" />
                  导入主题
                </button>
                <input
                  ref={importThemeInputRef}
                  type="file"
                  accept=".json,.carbene-theme.json,application/json"
                  className="hidden"
                  onChange={(e) => void handleImportThemeFile(e)}
                />
                <button
                  type="button"
                  onClick={() => setThemePreset(DEFAULT_THEME_ID)}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  <RotateCcw className="w-3 h-3" />
                  恢复默认
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {CUSTOM_FIELD_GROUPS.map((group) => (
                <div key={group.title} className="space-y-1.5">
                  <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-400">
                    {group.title}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.fields.map((field) => {
                      const value =
                        field.key === 'nodeBorderNormal'
                          ? activeNodeBorders.normal
                          : field.key === 'nodeBorderCatalyst'
                            ? activeNodeBorders.catalyst
                            : field.key === 'nodeBorderSolvent'
                              ? activeNodeBorders.solvent
                              : field.key === 'nodeBorderSolventConflict'
                              ? activeNodeBorders.solventConflict
                              : field.key === 'nodeBorderIntermediate'
                                ? activeNodeBorders.intermediate
                                : field.key === 'nodeBorderTransitionState'
                                  ? activeNodeBorders.transitionState
                                  : field.key === 'nodeBorderPhoton'
                                    ? activeNodeBorders.photon
                                    : field.key === 'arrowDefault'
                                      ? activeArrowStates.arrowDefault
                                      : field.key === 'arrowActive'
                                        ? activeArrowStates.arrowActive
                                        : field.key === 'arrowNuclear'
                                          ? activeArrowStates.arrowNuclear
                                          : field.key === 'semSuccess'
                                            ? activeArrowStates.semSuccess
                                            : field.key === 'semWarning'
                                              ? activeArrowStates.semWarning
                                              : field.key === 'semDanger'
                                                ? activeArrowStates.semDanger
                                                : field.key === 'semKinetics'
                                                  ? activeArrowStates.semKinetics
                                                  : activeTheme[field.key];
                      return (
                        <label
                          key={field.key}
                          className="flex items-center justify-between gap-2 bg-slate-950/60 px-3 py-2 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-100">{field.label}</div>
                            <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 truncate">
                              {field.desc}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 uppercase">
                              {value}
                            </span>
                            <input
                              type="color"
                              value={value}
                              onChange={(e) => {
                                const next = e.target.value;
                                updateCustomColor(field.key, next);
                                if (field.key === 'nodeBorderIntermediate') {
                                  updateCustomColor('nodeBorderTransitionState', next);
                                }
                              }}
                              className="w-7 h-7 cursor-pointer cb-keep-border border border-[var(--cb-border)] bg-transparent p-0"
                            />
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
    </>
  );
};
