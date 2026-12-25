import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { HydrogenDisplayMode } from './geometry';

const HYDROGEN_PRESETS: ReadonlyArray<{ id: HydrogenDisplayMode; label: string; desc: string }> = [
  { id: 'smart', label: '智能', desc: '仅展开单碳/活性位/杂原子氢，有机骨架碳省略 C' },
  { id: 'all', label: '全展开', desc: '展开全部 C–H / X–H 键与骨架碳' },
  { id: 'hetero', label: '杂原子', desc: '仅展开杂原子极性氢，骨架碳省略 C' },
  { id: 'none', label: '全合并', desc: '全部隐式氢合并至重原子标签' },
  { id: 'custom', label: '自定义', desc: '自由组合碳/氢/等角/立体投影选项' },
];

const CUSTOM_CHECKBOXES = [
  { key: 'showSkeletonCarbon', label: '骨架碳 C' },
  { key: 'expandCarbonH', label: '碳氢 C-H' },
  { key: 'expandHeteroH', label: '杂氢 X-H' },
  { key: 'showActiveSiteH', label: '活性位氢' },
  { key: 'equiangularLayout', label: '等角排布' },
  { key: 'showStereoProjection', label: '立体投影' },
] as const;

export const EditorHydrogenBar: React.FC = () => {
  const hydrogenDisplayMode = useWorkspaceStore((s) => s.hydrogenDisplayMode);
  const setHydrogenDisplayMode = useWorkspaceStore((s) => s.setHydrogenDisplayMode);
  const customAtomDisplay = useWorkspaceStore((s) => s.customAtomDisplay);
  const setCustomAtomDisplay = useWorkspaceStore((s) => s.setCustomAtomDisplay);

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const activePreset =
    HYDROGEN_PRESETS.find((p) => p.id === hydrogenDisplayMode) ?? HYDROGEN_PRESETS[0];

  return (
    <div ref={rootRef} className="relative inline-flex items-center shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1 h-8 px-2 text-xs font-medium transition-colors ${
          open ? 'cb-btn-ghost-active font-semibold' : 'cb-btn-ghost'
        }`}
        title={`绘图参数：${activePreset.label}（点击切换原子与氢显示模式）`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
        <span className="whitespace-nowrap">绘图参数</span>
        <ChevronDown className={`w-3 h-3 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          data-layer="toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="cb-bauhaus-card absolute left-0 top-full mt-1.5 z-50 w-72 p-2.5 bg-[var(--cb-surface)] text-[var(--cb-ink)] shadow-2xl space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-[var(--cb-ink-muted)] uppercase tracking-wider">
              绘图参数 · 原子显示
            </span>
            <span className="text-[10px] font-mono text-[var(--cb-accent)]">
              {activePreset.label}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1">
            {HYDROGEN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setHydrogenDisplayMode(preset.id);
                }}
                title={preset.desc}
                className={`h-6 px-1 text-[11px] font-medium border whitespace-nowrap transition-colors ${
                  hydrogenDisplayMode === preset.id
                    ? 'bg-[var(--cb-accent)] border-[var(--cb-accent)] text-white font-semibold'
                    : 'bg-[var(--cb-surface-alt)] border-[var(--cb-border)] text-[var(--cb-ink)] hover:border-[var(--cb-accent)]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {hydrogenDisplayMode === 'custom' && (
            <div className="grid grid-cols-2 gap-1 pt-1.5 border-t border-[var(--cb-border)]">
              {CUSTOM_CHECKBOXES.map((opt) => (
                <label
                  key={opt.key}
                  className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={
                      opt.key === 'equiangularLayout' || opt.key === 'showStereoProjection'
                        ? customAtomDisplay[opt.key] !== false
                        : Boolean(customAtomDisplay[opt.key])
                    }
                    onChange={(e) =>
                      setCustomAtomDisplay({
                        ...customAtomDisplay,
                        [opt.key]: e.target.checked,
                      })
                    }
                    className="accent-[var(--cb-accent)]"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
