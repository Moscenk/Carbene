import React, { useEffect, useRef, useState } from 'react';
import { Check, Cpu, Download, Maximize, Monitor, RotateCcw, Settings, Star, Type, Upload, X } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { saveTextFile } from '../kernel/kernelBridge';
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
  const viewportLayoutMode = useWorkspaceStore((s) => s.viewportLayoutMode);
  const setViewportLayoutMode = useWorkspaceStore((s) => s.setViewportLayoutMode);
  const favoriteCount = useWorkspaceStore((s) => s.favoriteSubstances.length);
  const openEnginesModal = useWorkspaceStore((s) => s.openEnginesModal);
  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const exportUserConfigJson = useWorkspaceStore((s) => s.exportUserConfigJson);
  const importUserConfigJson = useWorkspaceStore((s) => s.importUserConfigJson);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [configNotice, setConfigNotice] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  if (!open) return null;
  const activeTheme = resolveTheme(themeId, customColors);

  const handleExportConfig = async () => {
    const json = exportUserConfigJson();
    await saveTextFile('carbene-config.json', 'Carbene 配置文件 (.json)', ['json'], json);
    setConfigNotice('已导出配置文件（包含主题、缩放比例、布局偏好与收藏夹）。');
  };

  const handleImportConfigFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importUserConfigJson(text);
      setConfigNotice(res.message);
    } catch {
      setConfigNotice('读取配置文件失败');
    }
    e.target.value = '';
  };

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
            <Settings className="w-4 h-4" style={{ color: 'var(--cb-bauhaus-red)' }} />
            <span className="text-sm font-semibold text-slate-100">
              设置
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

          {/* 屏幕布局 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5" style={{ color: 'var(--cb-bauhaus-red)' }} />
                屏幕布局
              </div>
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {viewportLayoutMode === 'auto' ? '自动识别' : viewportLayoutMode === 'portrait' ? '竖屏' : '横屏'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                ['auto', '自动', '随屏幕方向与宽度自动切换竖屏/横屏排版'],
                ['portrait', '竖屏', '强制采用移动竖屏紧凑排版'],
                ['landscape', '横屏', '强制采用横屏桌面排版'],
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

          {/* 引擎与组件 */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-amber-400" />
                引擎与组件
              </div>
              <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {capabilities?.xtb?.available ? 'GFN2-xTB 已就绪' : '基础本地内核'}
              </span>
            </div>
            <div className="bg-slate-950/60 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                管理 GFN2-xTB 量子引擎、ReactionT5v2、ONNX 化学模型与 OpenBabel 扩展组件。
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openEnginesModal();
                }}
                className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium shrink-0"
              >
                <Cpu className="w-3.5 h-3.5 text-amber-400" />
                打开引擎与组件
              </button>
            </div>
          </section>

          {/* 配置文件导出与导入（含收藏夹） */}
          <section className="pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 text-amber-400" />
                配置文件与收藏夹
              </div>
              <span className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                已收藏 {favoriteCount} 种物质
              </span>
            </div>
            <div className="bg-slate-950/60 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                将主题配色、缩放比例、外观偏好及常用物质收藏夹导出为 JSON 配置文件，或从本地恢复。
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleExportConfig()}
                  className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出配置文件
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <Upload className="w-3.5 h-3.5" />
                  导入配置文件
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => void handleImportConfigFile(e)}
                />
              </div>
            </div>
            {configNotice && (
              <div className="mt-2 px-3 py-1.5 text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-950/80 border border-slate-700 text-emerald-300">
                {configNotice}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
