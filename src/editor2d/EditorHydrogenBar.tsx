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

interface EditorHydrogenBarProps {
  /** 3D 视图模式下额外展示「自动补齐隐式氢」显式开关（默认关闭，不擅自改写无机/配合物原子） */
  is3D?: boolean;
  autoFillImplicitH3D?: boolean;
  onToggleAutoFillImplicitH3D?: (next: boolean) => void;
}

export const EditorHydrogenBar: React.FC<EditorHydrogenBarProps> = ({
  is3D = false,
  autoFillImplicitH3D = false,
  onToggleAutoFillImplicitH3D,
}) => {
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
          open || (is3D && autoFillImplicitH3D) ? 'cb-btn-ghost-active font-semibold' : 'cb-btn-ghost'
        }`}
        title={`原子与氢显示：${activePreset.label}${is3D ? (autoFillImplicitH3D ? ' · 3D 自动补氢已开' : ' · 3D 仅显式原子') : ''}（点击展开设置）`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
        <span className="font-mono text-[11px] font-bold leading-none">H</span>
        <span className="hidden md:inline">{activePreset.label}</span>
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
              原子与氢显示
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
                  if (is3D && onToggleAutoFillImplicitH3D) {
                    if (preset.id === 'none' && autoFillImplicitH3D) {
                      onToggleAutoFillImplicitH3D(false);
                    } else if (preset.id !== 'none' && !autoFillImplicitH3D) {
                      onToggleAutoFillImplicitH3D(true);
                    }
                  }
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

          {is3D && onToggleAutoFillImplicitH3D && (
            <div className="pt-2 border-t border-[var(--cb-border)] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium leading-tight">3D 自动补齐隐式氢</div>
                <div className="text-[10px] text-[var(--cb-ink-muted)] leading-tight mt-0.5">
                  关闭时所见即所得，不擅自加氢
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoFillImplicitH3D}
                onClick={() => onToggleAutoFillImplicitH3D(!autoFillImplicitH3D)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center border transition-colors ${
                  autoFillImplicitH3D
                    ? 'bg-[var(--cb-accent)] border-[var(--cb-accent)]'
                    : 'bg-[var(--cb-surface-alt)] border-[var(--cb-border)]'
                }`}
                title="切换 3D 隐式氢自动补全（默认关闭，适配无机/配合物/自由基）"
              >
                <span
                  className={`inline-block h-3.5 w-3.5 bg-white shadow transition-transform ${
                    autoFillImplicitH3D ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
