import React, { useEffect, useMemo, useState } from 'react';
import {
  Atom,
  Check,
  ChevronDown,
  ChevronUp,
  Grid3X3,
  Layers,
  Search,
  Sparkles,
  Thermometer,
  X,
} from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { useImeSearchQuery } from './useImeSearchQuery';
import { resolveTheme } from '../theme/themes';
import {
  CATEGORY_LABEL_ZH,
  ELECTRONEGATIVITY_SCALE_META,
  PHASE_LABEL_ZH,
  PERIODIC_ELEMENTS,
  deriveAtomicStructure,
  formatKelvinAndCelsius,
  getElementElectronegativity,
  getElementElectronegativitySummary,
  type ElectronegativityScale,
  type ElementBlock,
  type ElementCategory,
  type PeriodicElementRecord,
} from '../kernel/periodicTableData';

const EN_SCALES: ElectronegativityScale[] = ['pauling', 'allen', 'allred-rochow', 'mulliken'];

type ColorMode = 'category' | 'block' | 'en' | 'ie1' | 'ea' | 'radius' | 'mp' | 'bp';

interface CellPalette {
  bg: string;
  border: string;
  text: string;
}

const CAT_PALETTE_LIGHT: Record<ElementCategory, CellPalette> = {
  nonmetal: { bg: '#e6f2ff', border: '#1d4ed8', text: '#0f2c67' },
  noble: { bg: '#efe9fe', border: '#6d28d9', text: '#431987' },
  alkali: { bg: '#fde8ea', border: '#c8231b', text: '#7f1414' },
  alkaline: { bg: '#fef0e2', border: '#c2410c', text: '#7c2d12' },
  metalloid: { bg: '#e2f5f2', border: '#0f766e', text: '#114a45' },
  halogen: { bg: '#e4f5ec', border: '#15803d', text: '#14532d' },
  transition: { bg: '#fbf3dc', border: '#b45309', text: '#713f12' },
  post: { bg: '#eceef2', border: '#475569', text: '#1e293b' },
  lanth: { bg: '#e6ecfc', border: '#3730a3', text: '#262170' },
  act: { bg: '#f6e7fb', border: '#a21caf', text: '#6b1475' },
};

const CAT_PALETTE_DARK: Record<ElementCategory, CellPalette> = {
  nonmetal: { bg: 'rgba(15, 56, 102, 0.78)', border: '#38bdf8', text: '#e0f2fe' },
  noble: { bg: 'rgba(72, 31, 138, 0.78)', border: '#a78bfa', text: '#ede9fe' },
  alkali: { bg: 'rgba(130, 22, 48, 0.78)', border: '#fb7185', text: '#ffe4e6' },
  alkaline: { bg: 'rgba(120, 46, 18, 0.78)', border: '#fb923c', text: '#ffedd5' },
  metalloid: { bg: 'rgba(17, 74, 70, 0.78)', border: '#2dd4bf', text: '#ccfbf1' },
  halogen: { bg: 'rgba(12, 74, 54, 0.78)', border: '#34d399', text: '#d1fae5' },
  transition: { bg: 'rgba(110, 54, 16, 0.78)', border: '#fbbf24', text: '#fef3c7' },
  post: { bg: 'rgba(51, 65, 85, 0.85)', border: '#94a3b8', text: '#f1f5f9' },
  lanth: { bg: 'rgba(46, 44, 122, 0.78)', border: '#818cf8', text: '#e0e7ff' },
  act: { bg: 'rgba(104, 24, 110, 0.78)', border: '#e879f9', text: '#fae8ff' },
};

const BLOCK_PALETTE_LIGHT: Record<ElementBlock, CellPalette> = {
  s: { bg: '#fde8ea', border: '#c8231b', text: '#7f1414' },
  p: { bg: '#e6f2ff', border: '#1446a0', text: '#0f2c67' },
  d: { bg: '#fbf3dc', border: '#b45309', text: '#713f12' },
  f: { bg: '#e4f5ec', border: '#15803d', text: '#14532d' },
};

const BLOCK_PALETTE_DARK: Record<ElementBlock, CellPalette> = {
  s: { bg: 'rgba(130, 22, 48, 0.78)', border: '#fb7185', text: '#ffe4e6' },
  p: { bg: 'rgba(15, 56, 102, 0.78)', border: '#60a5fa', text: '#e0f2fe' },
  d: { bg: 'rgba(110, 54, 16, 0.78)', border: '#fbbf24', text: '#fef3c7' },
  f: { bg: 'rgba(12, 74, 54, 0.78)', border: '#34d399', text: '#d1fae5' },
};

const SHELL_NAMES = ['K', 'L', 'M', 'N', 'O', 'P', 'Q'];

function heatPalette(ratio: number | null, isDark: boolean): CellPalette {
  if (ratio === null || !Number.isFinite(ratio)) {
    return isDark
      ? { bg: 'rgba(30, 41, 59, 0.55)', border: '#334155', text: '#94a3b8' }
      : { bg: '#f1efe9', border: '#d6d2c8', text: '#6b675e' };
  }
  const t = Math.max(0, Math.min(1, ratio));
  if (isDark) {
    const r = Math.round(20 + 185 * t);
    const g = Math.round(52 + 70 * (1 - Math.abs(t - 0.45) * 1.4));
    const b = Math.round(135 * (1 - t) + 32);
    return {
      bg: `rgba(${r}, ${g}, ${b}, 0.78)`,
      border: `rgba(${Math.min(255, r + 50)}, ${Math.min(255, g + 50)}, ${Math.min(255, b + 50)}, 0.85)`,
      text: '#f8fafc',
    };
  }
  // 浅色：从淡钴蓝过渡到深钴蓝/赤红，保持文字高对比
  const r = Math.round(240 - 40 * t + 15 * Math.pow(t, 2));
  const g = Math.round(244 - 135 * t);
  const b = Math.round(252 - 175 * t);
  const darkText = t < 0.55;
  return {
    bg: `rgb(${r}, ${g}, ${b})`,
    border: `rgb(${Math.max(0, r - 48)}, ${Math.max(0, g - 48)}, ${Math.max(0, b - 48)})`,
    text: darkText ? '#141923' : '#ffffff',
  };
}

function getMetricBadge(
  el: PeriodicElementRecord,
  mode: ColorMode,
  enScale: ElectronegativityScale
): string {
  switch (mode) {
    case 'en': {
      const val = getElementElectronegativity(el, enScale);
      return val !== null ? val.toFixed(2) : '—';
    }
    case 'ie1':
      return el.ie1 !== null ? `${el.ie1}` : '—';
    case 'ea':
      return el.ea !== null ? `${Math.round(el.ea)}` : '—';
    case 'radius':
      return el.covRadius !== null ? `${el.covRadius}` : '—';
    case 'mp':
      return el.mpK !== null ? `${Math.round(el.mpK)}K` : '—';
    case 'bp':
      return el.bpK !== null ? `${Math.round(el.bpK)}K` : '—';
    case 'block':
      return `${el.block}区`;
    default:
      return el.zh;
  }
}

function getCellPalette(
  el: PeriodicElementRecord,
  mode: ColorMode,
  isDark: boolean,
  enScale: ElectronegativityScale
): CellPalette {
  if (mode === 'category') return (isDark ? CAT_PALETTE_DARK : CAT_PALETTE_LIGHT)[el.cat];
  if (mode === 'block') return (isDark ? BLOCK_PALETTE_DARK : BLOCK_PALETTE_LIGHT)[el.block];
  if (mode === 'en') {
    const val = getElementElectronegativity(el, enScale);
    if (val === null) return heatPalette(null, isDark);
    const ratio = enScale === 'allen' ? (val - 0.6) / 4.2 : (val - 0.7) / 3.4;
    return heatPalette(ratio, isDark);
  }
  if (mode === 'ie1') return heatPalette(el.ie1 !== null ? (el.ie1 - 370) / 2010 : null, isDark);
  if (mode === 'ea') return heatPalette(el.ea !== null ? (el.ea + 50) / 400 : null, isDark);
  if (mode === 'radius') return heatPalette(el.covRadius !== null ? (el.covRadius - 28) / 235 : null, isDark);
  if (mode === 'mp') return heatPalette(el.mpK !== null ? Math.log10(Math.max(1, el.mpK)) / Math.log10(3850) : null, isDark);
  if (mode === 'bp') return heatPalette(el.bpK !== null ? Math.log10(Math.max(1, el.bpK)) / Math.log10(6000) : null, isDark);
  return (isDark ? CAT_PALETTE_DARK : CAT_PALETTE_LIGHT)[el.cat];
}

export const PeriodicTableModal: React.FC = () => {
  const showPeriodicModal = useWorkspaceStore((s) => s.showPeriodicModal);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const activeElement = useWorkspaceStore((s) => s.activeElement);
  const setActiveElement = useWorkspaceStore((s) => s.setActiveElement);
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const insertElementNodeToCanvas = useWorkspaceStore((s) => s.insertElementNodeToCanvas);
  const openNuclearModal = useWorkspaceStore((s) => s.openNuclearModal);
  const themeId = useWorkspaceStore((s) => s.themeId);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const isDark = resolveTheme(themeId, customColors).isDark;
  const catPaletteMap = isDark ? CAT_PALETTE_DARK : CAT_PALETTE_LIGHT;

  const { query, inputProps: searchInputProps } = useImeSearchQuery('');
  const [selected, setSelected] = useState<PeriodicElementRecord>(PERIODIC_ELEMENTS[5]); // Default C
  const [detailExpanded, setDetailExpanded] = useState<boolean>(true);
  const [colorMode, setColorMode] = useState<ColorMode>('category');
  const [enScale, setEnScale] = useState<ElectronegativityScale>('pauling');

  useEffect(() => {
    if (!showPeriodicModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowPeriodicModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPeriodicModal, setShowPeriodicModal]);

  const matchedSet = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      PERIODIC_ELEMENTS.filter(
        (e) =>
          e.sym.toLowerCase().includes(q) ||
          e.enName.toLowerCase().includes(q) ||
          e.zh.includes(q) ||
          String(e.z) === q ||
          CATEGORY_LABEL_ZH[e.cat].includes(q)
      ).map((e) => e.z)
    );
  }, [query]);

  const atomicStruct = useMemo(() => deriveAtomicStructure(selected), [selected]);

  if (!showPeriodicModal) return null;

  const selectedPal = catPaletteMap[selected.cat];
  const enSummary = getElementElectronegativitySummary(selected);
  const ie1Ev = selected.ie1 !== null ? (selected.ie1 / 96.485).toFixed(2) : null;
  const eaEv = selected.ea !== null ? (selected.ea / 96.485).toFixed(2) : null;
  const groupRoman = selected.period >= 8 ? 'IIIB (f 区)' : `第 ${selected.group} 族`;

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setShowPeriodicModal(false);
      }}
    >
      <div className="w-full max-w-[1340px] max-h-[94vh] bg-[var(--cb-surface)] border border-[var(--cb-border)] flex flex-col overflow-hidden">
        {/* 顶栏 */}
        <div className="px-4 py-2.5 border-b border-[var(--cb-border)] bg-[var(--cb-surface-alt)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Grid3X3 className="w-4 h-4 text-[var(--cb-bauhaus-red)]" />
            <h2 className="text-sm font-semibold text-[var(--cb-ink)]">
              元素周期表
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 周期律热图着色切换 */}
            <div className="inline-flex items-center bg-[var(--cb-surface)] border border-[var(--cb-border)] p-0.5 gap-0.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
              {(
                [
                  { id: 'category', label: '分类' },
                  { id: 'block', label: 's/p/d/f区' },
                  { id: 'en', label: '电负性' },
                  { id: 'ie1', label: '第一电离能' },
                  { id: 'ea', label: '第一电子亲和能' },
                  { id: 'radius', label: '原子半径' },
                  { id: 'mp', label: '熔点' },
                  { id: 'bp', label: '沸点' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setColorMode(m.id)}
                  className={`px-2 py-0.5 font-medium transition-colors ${
                    colorMode === m.id ? 'cb-major-active font-semibold' : 'cb-btn-ghost'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--cb-ink-muted)] absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                {...searchInputProps}
                placeholder="搜索符号/中英文/序数/分类"
                className="cb-search-input pl-7 pr-2 py-1 bg-[var(--cb-surface)] border border-[var(--cb-border)] text-xs text-[var(--cb-ink)] w-48 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowPeriodicModal(false)}
              className="cb-btn-ghost p-1"
              title="关闭元素周期表"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {/* 电负性次级标度切换条（仅在电负性热图模式下显示，热图严格单标度不混排） */}
          {colorMode === 'en' && (
            <div className="px-3 py-2 border border-[var(--cb-border)] bg-[var(--cb-surface-alt)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-[var(--cb-ink)] mr-1">电负性标度</span>
                {EN_SCALES.map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    onClick={() => setEnScale(scale)}
                    className={`px-2 py-0.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium transition-colors ${
                      enScale === scale ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                    }`}
                  >
                    {ELECTRONEGATIVITY_SCALE_META[scale].label}
                  </button>
                ))}
              </div>
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                {ELECTRONEGATIVITY_SCALE_META[enScale].hint}
              </span>
            </div>
          )}

          {/* 选中元素可展开详情卡片（大学化学完整原子与周期律知识） */}
          <div className="border border-[var(--cb-border)] bg-[var(--cb-surface)]">
            <div className="px-3.5 py-2.5 bg-[var(--cb-surface-alt)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-14 h-14 border flex flex-col items-center justify-center shrink-0"
                  style={{
                    backgroundColor: selectedPal.bg,
                    borderColor: selectedPal.border,
                    color: selectedPal.text,
                  }}
                >
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono leading-none">
                    Z = {selected.z}
                  </span>
                  <span className="text-xl font-bold leading-tight">{selected.sym}</span>
                  <span className="text-[calc(0.5625rem*var(--cb-text-scale))] leading-none">
                    {selected.block} 区
                  </span>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[var(--cb-ink)]">
                      {selected.zh} · {selected.enName} ({selected.sym})
                    </span>
                    <span
                      className="px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold"
                      style={{
                        backgroundColor: selectedPal.bg,
                        color: selectedPal.text,
                      }}
                    >
                      {CATEGORY_LABEL_ZH[selected.cat]}
                    </span>
                    <span className="px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] bg-[var(--cb-surface)] text-[var(--cb-ink-muted)] font-mono">
                      第 {selected.actualPeriod} 周期 · {groupRoman} · {PHASE_LABEL_ZH[selected.phase]}
                    </span>
                    {atomicStruct.isException && (
                      <span className="cb-pill-warn px-1.5 py-0.5 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold">
                        洪特/相对论异常排布
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono text-[var(--cb-ink-muted)] flex flex-wrap gap-x-4 gap-y-0.5">
                    <span>相对原子质量 {selected.mass}</span>
                    <span>电子排布 {selected.config}</span>
                    <span>
                      电负性{' '}
                      {enSummary.primary
                        ? enSummary.primary.scale === 'pauling'
                          ? enSummary.primary.value.toFixed(2)
                          : `${enSummary.primary.value.toFixed(2)} (${enSummary.primary.label})`
                        : '—'}
                    </span>
                    <span>
                      第一电离能 {selected.ie1 !== null ? `${selected.ie1} kJ/mol` : '—'}
                    </span>
                    <span>常见氧化态 {selected.oxStates}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDetailExpanded((v) => !v)}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium"
                >
                  {detailExpanded ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      收起详细档案
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      展开大学化学详情
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    insertElementNodeToCanvas(selected.z);
                    setShowPeriodicModal(false);
                  }}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                  title="作为单质原子卡片直接加入画布"
                >
                  放入画布
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPeriodicModal(false);
                    openNuclearModal({ atomicNum: selected.z });
                  }}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                  title="在核化学实验室查看该元素的核素、衰变链与 Q 值"
                >
                  核素/核化学
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveElement(selected.z);
                    if (activeTool === 'erase') setActiveTool('bond');
                    setShowPeriodicModal(false);
                  }}
                  className="cb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5" />
                  {activeElement === selected.z ? '当前已选用该元素' : `设为 2D 绘图元素 (${selected.sym})`}
                </button>
              </div>
            </div>

            {/* 展开的大学化学完整详情面板 */}
            {detailExpanded && (
              <div className="p-3.5 border-t border-[var(--cb-border)] grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
                {/* 模块 1：原子结构、电子层、洪特规则轨道盒与四量子数 */}
                <div className="p-3 bg-[var(--cb-surface-alt)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--cb-ink)]">
                      <Atom className="w-3.5 h-3.5 text-[var(--cb-accent)]" />
                      原子结构与量子力学排布
                    </span>
                    <span className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-[var(--cb-ink-muted)]">
                      未成对电子 {atomicStruct.unpairedCount}（
                      {atomicStruct.unpairedCount > 0 ? '顺磁性' : '抗磁性'}）
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                      完整电子排布
                    </div>
                    <div className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-[var(--cb-ink)] bg-[var(--cb-surface)] px-2 py-1 break-all">
                      {atomicStruct.fullConfig}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                      电子层排布（K–Q 层）
                    </div>
                    <div className="flex flex-wrap gap-1 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                      {atomicStruct.shells.map((cnt, idx) => (
                        <span
                          key={idx}
                          className="px-1.5 py-0.5 bg-[var(--cb-surface)] text-[var(--cb-ink)]"
                        >
                          <span className="text-[var(--cb-ink-muted)]">{SHELL_NAMES[idx]}:</span>{' '}
                          <span className="font-semibold">{cnt}</span>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* 价层洪特规则轨道盒 */}
                  <div className="space-y-1.5">
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                      价层轨道电子排布（泡利原理 + 洪特规则）
                    </div>
                    <div className="space-y-1">
                      {atomicStruct.valenceSubshells.map((sub) => (
                        <div
                          key={`${sub.n}${sub.subshell}`}
                          className="flex items-center gap-2 font-mono"
                        >
                          <span className="w-8 text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-[var(--cb-ink)]">
                            {sub.n}
                            {sub.subshell}
                          </span>
                          <div className="flex flex-wrap gap-0.5">
                            {sub.orbitals.map((st, oi) => (
                              <span
                                key={oi}
                                className={`w-6 h-5 inline-flex items-center justify-center text-[calc(0.6875rem*var(--cb-text-scale))] font-bold ${
                                  st === 'empty'
                                    ? 'bg-[var(--cb-surface)] text-[var(--cb-ink-muted)] opacity-50'
                                    : st === 'up'
                                      ? 'cb-block-active'
                                      : 'bg-[var(--cb-surface)] text-[var(--cb-ink)]'
                                }`}
                                title={`m_l = ${-sub.l + oi}`}
                              >
                                {st === 'pair' ? '↑↓' : st === 'up' ? '↑' : '·'}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {atomicStruct.lastQuantumNumbers && (
                    <div className="pt-1 border-t border-[var(--cb-border)] flex flex-wrap items-center justify-between gap-1 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                      <span className="text-[var(--cb-ink-muted)]">最高能级电子量子数</span>
                      <span className="text-[var(--cb-ink)] font-semibold">
                        n={atomicStruct.lastQuantumNumbers.n}, l={atomicStruct.lastQuantumNumbers.l},
                        mₗ={atomicStruct.lastQuantumNumbers.ml > 0 ? `+${atomicStruct.lastQuantumNumbers.ml}` : atomicStruct.lastQuantumNumbers.ml},
                        mₛ={atomicStruct.lastQuantumNumbers.ms}
                      </span>
                    </div>
                  )}
                </div>

                {/* 模块 2：周期律定量物性（电负性、电离能、电子亲和能、半径、氧化态） */}
                <div className="p-3 bg-[var(--cb-surface-alt)] space-y-2">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--cb-ink)]">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--cb-accent)]" />
                    元素周期律定量参数
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 font-mono">
                    <div className="p-2 bg-[var(--cb-surface)]">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-sans text-[var(--cb-ink-muted)]">
                        {enSummary.primary
                          ? `${enSummary.primary.label} 电负性 (χ)`
                          : 'Pauling 电负性 (χ)'}
                      </div>
                      <div className="text-sm font-bold text-[var(--cb-ink)] mt-0.5">
                        {enSummary.primary ? enSummary.primary.value.toFixed(2) : '—'}
                        {enSummary.primary && enSummary.primary.scale !== 'pauling' && (
                          <span className="ml-1 text-[calc(0.5625rem*var(--cb-text-scale))] font-sans font-normal text-[var(--cb-ink-muted)]">
                            ({enSummary.primary.label})
                          </span>
                        )}
                      </div>
                      {enSummary.pauling === null && (
                        <div className="text-[calc(0.5625rem*var(--cb-text-scale))] font-sans text-[var(--cb-ink-muted)]">
                          Pauling: —（无稳定中性共价键）
                        </div>
                      )}
                    </div>
                    <div className="p-2 bg-[var(--cb-surface)]">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-sans text-[var(--cb-ink-muted)]">
                        第一电离能 (I₁)
                      </div>
                      <div className="text-sm font-bold text-[var(--cb-ink)] mt-0.5">
                        {selected.ie1 !== null ? `${selected.ie1} kJ/mol` : '—'}
                      </div>
                      {ie1Ev && (
                        <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                          ≈ {ie1Ev} eV
                        </div>
                      )}
                    </div>
                    <div className="p-2 bg-[var(--cb-surface)]">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-sans text-[var(--cb-ink-muted)]">
                        第一电子亲和能 (EA₁)
                      </div>
                      <div className="text-sm font-bold text-[var(--cb-ink)] mt-0.5">
                        {selected.ea !== null ? `${selected.ea} kJ/mol` : '—'}
                      </div>
                      {eaEv && (
                        <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                          ≈ {eaEv} eV（{selected.ea! >= 0 ? '得电子放热' : '需吸热'}）
                        </div>
                      )}
                    </div>
                    <div className="p-2 bg-[var(--cb-surface)]">
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-sans text-[var(--cb-ink-muted)]">
                        共价 / 范德华半径
                      </div>
                      <div className="text-sm font-bold text-[var(--cb-ink)] mt-0.5">
                        {selected.covRadius ?? '—'} / {selected.vdwRadius ?? '—'} pm
                      </div>
                    </div>
                  </div>
                  <div className="p-2 bg-[var(--cb-surface)] space-y-1">
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]">
                      多标度电负性对照
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono text-[calc(0.65rem*var(--cb-text-scale))]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-sans text-[var(--cb-ink-muted)]">Pauling</span>
                        <span className="text-[var(--cb-ink)] font-semibold">
                          {enSummary.pauling !== null ? enSummary.pauling.toFixed(2) : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-sans text-[var(--cb-ink-muted)]">Allen</span>
                        <span className="text-[var(--cb-ink)] font-semibold">
                          {enSummary.allen !== null ? enSummary.allen.toFixed(2) : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-sans text-[var(--cb-ink-muted)]">Allred–Rochow</span>
                        <span className="text-[var(--cb-ink)] font-semibold">
                          {enSummary.allredRochow !== null
                            ? enSummary.allredRochow.toFixed(2)
                            : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-sans text-[var(--cb-ink-muted)]">Mulliken</span>
                        <span
                          className="text-[var(--cb-ink)] font-semibold"
                          title={
                            enSummary.mulliken
                              ? `绝对值 ${enSummary.mulliken.ev.toFixed(2)} eV，Pauling 等效 ${enSummary.mulliken.paulingEq.toFixed(2)}`
                              : undefined
                          }
                        >
                          {enSummary.mulliken
                            ? `${enSummary.mulliken.paulingEq.toFixed(2)} (${enSummary.mulliken.ev.toFixed(1)}eV)`
                            : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="p-2 bg-[var(--cb-surface)] flex items-center justify-between gap-2">
                    <span className="text-[var(--cb-ink-muted)]">常见氧化态</span>
                    <span className="font-mono font-semibold text-[var(--cb-ink)]">
                      {selected.oxStates}
                    </span>
                  </div>
                  <div className="p-2 bg-[var(--cb-surface)] flex items-center justify-between gap-2">
                    <span className="text-[var(--cb-ink-muted)]">相对原子质量</span>
                    <span className="font-mono font-semibold text-[var(--cb-ink)]">
                      {selected.mass} g·mol⁻¹
                    </span>
                  </div>
                </div>

                {/* 模块 3：热力学相态、晶体结构与大学化学要点 */}
                <div className="p-3 bg-[var(--cb-surface-alt)] space-y-2 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--cb-ink)]">
                      <Thermometer className="w-3.5 h-3.5 text-[var(--cb-accent)]" />
                      宏观热力学与无机化学要点
                    </div>
                    <div className="space-y-1 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                      <div className="p-1.5 bg-[var(--cb-surface)] flex items-center justify-between gap-2">
                        <span className="font-sans text-[var(--cb-ink-muted)]">标准熔点</span>
                        <span className="text-[var(--cb-ink)] font-semibold">
                          {formatKelvinAndCelsius(selected.mpK)}
                        </span>
                      </div>
                      <div className="p-1.5 bg-[var(--cb-surface)] flex items-center justify-between gap-2">
                        <span className="font-sans text-[var(--cb-ink-muted)]">标准沸点</span>
                        <span className="text-[var(--cb-ink)] font-semibold">
                          {formatKelvinAndCelsius(selected.bpK)}
                        </span>
                      </div>
                      <div className="p-1.5 bg-[var(--cb-surface)] flex items-center justify-between gap-2">
                        <span className="font-sans text-[var(--cb-ink-muted)]">标准密度</span>
                        <span className="text-[var(--cb-ink)] font-semibold">
                          {selected.density !== null
                            ? `${selected.density} ${selected.phase === 'gas' ? 'g/L (STP)' : 'g/cm³'}`
                            : '—'}
                        </span>
                      </div>
                      <div className="p-1.5 bg-[var(--cb-surface)] flex items-center justify-between gap-2">
                        <span className="font-sans text-[var(--cb-ink-muted)]">常见晶体结构</span>
                        <span className="font-sans text-[var(--cb-ink)] font-medium">
                          {selected.crystal}
                        </span>
                      </div>
                      <div className="p-1.5 bg-[var(--cb-surface)] flex items-center justify-between gap-2">
                        <span className="font-sans text-[var(--cb-ink-muted)]">发现年份</span>
                        <span className="text-[var(--cb-ink)]">{selected.discovery}</span>
                      </div>
                    </div>
                  </div>

                  {selected.notes && (
                    <div className="p-2 bg-[var(--cb-surface)] border-l-2 border-[var(--cb-accent)] text-[calc(0.6875rem*var(--cb-text-scale))] leading-relaxed text-[var(--cb-ink)]">
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--cb-accent)] mr-1">
                        <Layers className="w-3 h-3" />
                        化学要点：
                      </span>
                      {selected.notes}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 18 列标准 IUPAC 周期表网格 */}
          <div className="overflow-x-auto pb-1">
            <div
              className="grid gap-1 min-w-[920px]"
              style={{
                gridTemplateColumns: 'repeat(18, minmax(0, 1fr))',
                gridTemplateRows: 'repeat(7, auto) 10px repeat(2, auto)',
              }}
            >
              {/* 57-71 / 89-103 占位提示格 */}
              <div
                style={{
                  gridColumn: 3,
                  gridRow: 6,
                  backgroundColor: catPaletteMap.lanth.bg,
                  borderColor: catPaletteMap.lanth.border,
                  color: catPaletteMap.lanth.text,
                }}
                className="p-1 border border-dashed flex flex-col items-center justify-center text-center select-none"
              >
                <div className="text-[calc(0.5rem*var(--cb-text-scale))] font-mono leading-none">57–71</div>
                <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold mt-0.5">镧系</div>
              </div>
              <div
                style={{
                  gridColumn: 3,
                  gridRow: 7,
                  backgroundColor: catPaletteMap.act.bg,
                  borderColor: catPaletteMap.act.border,
                  color: catPaletteMap.act.text,
                }}
                className="p-1 border border-dashed flex flex-col items-center justify-center text-center select-none"
              >
                <div className="text-[calc(0.5rem*var(--cb-text-scale))] font-mono leading-none">89–103</div>
                <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold mt-0.5">锕系</div>
              </div>
              <div
                style={{ gridColumn: '1 / span 3', gridRow: 9, color: catPaletteMap.lanth.text }}
                className="flex items-center justify-end pr-2 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold select-none"
              >
                镧系 (La–Lu · 4f) →
              </div>
              <div
                style={{ gridColumn: '1 / span 3', gridRow: 10, color: catPaletteMap.act.text }}
                className="flex items-center justify-end pr-2 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold select-none"
              >
                锕系 (Ac–Lr · 5f) →
              </div>

              {PERIODIC_ELEMENTS.map((el) => {
                const dimmed = matchedSet !== null && !matchedSet.has(el.z);
                const isSel = selected.z === el.z;
                const gridRow = el.period >= 8 ? el.period + 1 : el.period;
                const pal = getCellPalette(el, colorMode, isDark, enScale);
                return (
                  <button
                    key={el.z}
                    type="button"
                    onClick={() => {
                      setSelected(el);
                      setDetailExpanded(true);
                    }}
                    onDoubleClick={() => {
                      setActiveElement(el.z);
                      if (activeTool === 'erase') setActiveTool('bond');
                      setShowPeriodicModal(false);
                    }}
                    style={{
                      gridColumn: el.group,
                      gridRow,
                      ...(isSel
                        ? {}
                        : {
                            backgroundColor: pal.bg,
                            borderColor: pal.border,
                            color: pal.text,
                          }),
                    }}
                    className={`cb-keep-border p-1 border text-left transition-transform hover:scale-105 ${
                      isSel ? 'cb-block-active scale-105 z-10' : ''
                    } ${dimmed ? 'opacity-20' : 'opacity-100'}`}
                    title={`${el.z} ${el.zh} (${el.sym} · ${el.enName}) · 点击展开大学化学详细档案 · 双击设为绘图元素`}
                  >
                    <div className="flex items-center justify-between text-[calc(0.5rem*var(--cb-text-scale))] font-mono leading-none opacity-85">
                      <span>{el.z}</span>
                      {colorMode === 'category' && el.en !== null && (
                        <span>{el.en.toFixed(1)}</span>
                      )}
                    </div>
                    <div className="text-xs font-bold leading-tight mt-0.5">{el.sym}</div>
                    <div className="text-[calc(0.5625rem*var(--cb-text-scale))] leading-tight truncate opacity-90">
                      {getMetricBadge(el, colorMode, enScale)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 分类图例 */}
          {colorMode === 'category' && (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[calc(0.625rem*var(--cb-text-scale))]">
              {(Object.keys(CATEGORY_LABEL_ZH) as ElementCategory[]).map((cat) => (
                <span
                  key={cat}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5"
                  style={{
                    backgroundColor: catPaletteMap[cat].bg,
                    color: catPaletteMap[cat].text,
                  }}
                >
                  <span
                    className="w-2 h-2 inline-block"
                    style={{ backgroundColor: catPaletteMap[cat].border }}
                  />
                  {CATEGORY_LABEL_ZH[cat]}
                </span>
              ))}
              <span className="ml-auto text-[var(--cb-ink-muted)]">
                单击展开完整档案 · 双击直接设为 2D 绘图元素
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
