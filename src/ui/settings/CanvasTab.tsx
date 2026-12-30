import React from 'react';
import { LayoutGrid, Monitor, RotateCcw, SlidersHorizontal, Type } from 'lucide-react';
import { SUPERATOM_CATALOG, SUPERATOM_CATEGORY_META, SUPERATOM_CATEGORY_ORDER } from '../../editor2d/superatomDisplay';
import { AROMATICITY_STYLE_META, AROMATICITY_STYLE_ORDER, type AromaticityDisplayStyle } from '../../editor2d/aromaticityStyle';

export interface CanvasTabProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ctx: Record<string, any>;
}

export const CanvasTab: React.FC<CanvasTabProps> = ({ ctx }) => {
  const {
    aromaticityDisplayStyle,
    autoLayoutSpacing,
    bondStrokeWidth,
    cardFormulaMode,
    cardShowHillFormula,
    cardShowMw,
    computeSettings,
    enabledSuperatoms,
    isEn,
    polymerDegreeSymbol,
    polymerOligomerUnits,
    rememberLastDisplay,
    rememberLastWidgets,
    renderStyle3D,
    resetEnabledSuperatoms,
    resetWorkspaceLayout,
    setAromaticityDisplayStyle,
    setAutoLayoutSpacing,
    setBondStrokeWidth,
    setCardFormulaMode,
    setCardShowHillFormula,
    setCardShowMw,
    setEnabledSuperatoms,
    setPolymerDegreeSymbol,
    setPolymerOligomerUnits,
    setRememberLastDisplay,
    setRememberLastWidgets,
    setRenderStyle3D,
    setShowAdvancedSuperatoms,
    setShowCanvasDotGrid,
    setStartupLayoutPref,
    setStatusLightDurationSec,
    setSuperatomSearch,
    setUndoLimit,
    setViewer3dLowPower,
    showAdvancedSuperatoms,
    showCanvasDotGrid,
    startupLayoutPref,
    statusLightDurationSec,
    superatomSearch,
    toggleSuperatomAbbr,
    undoLimit,
    updateComputeSettings,
    viewer3dLowPower,
  } = ctx;
  return (
    <>
          {/* 2D 卡片与分子显示 */}
          <section className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 cb-text-accent" />
                {isEn ? '2D Card & Structure Display' : '2D 卡片与分子显示'}
              </div>
              <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                {cardFormulaMode === 'condensed'
                  ? (isEn ? 'Condensed' : '结构简式')
                  : cardFormulaMode === 'molecular'
                    ? (isEn ? 'Molecular' : '分子式')
                    : (isEn ? 'Empirical' : '实验式')}
              </span>
            </div>

            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-3">
              <div>
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 mb-1.5">
                  卡片默认化学式
                </div>
                <div className="cb-seg-group w-full grid grid-cols-3">
                  {([
                    ['condensed', '结构简式', '有机物优先显示结构简式，复杂大分子单行省略、单击展开'],
                    ['molecular', '分子式', '显示标准规范分子式（不含无顺序 Hill 写法）'],
                    ['empirical', '实验式', '显示最简整数比实验式'],
                  ] as const).map(([val, lbl, tip]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setCardFormulaMode(val)}
                      title={tip}
                      className={`px-2 py-1.5 text-xs text-center ${
                        cardFormulaMode === val ? 'cb-block-active font-semibold' : 'cb-seg-item'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-slate-800/70">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={cardShowMw}
                    onChange={(e) => setCardShowMw(e.target.checked)}
                    className="accent-[var(--cb-accent)]"
                  />
                  显示分子量 (MW)
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={cardShowHillFormula}
                    onChange={(e) => setCardShowHillFormula(e.target.checked)}
                    className="accent-[var(--cb-accent)]"
                  />
                  附加显示 Hill 分子式
                </label>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-800/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">
                    {isEn
                      ? `Superatom Abbreviations (IUPAC GR-2.3 · ${enabledSuperatoms.length}/${SUPERATOM_CATALOG.length})`
                      : `超原子缩写基团（IUPAC GR-2.3 · 已启用 ${enabledSuperatoms.length}/${SUPERATOM_CATALOG.length}）`}
                  </span>
                  <div className="inline-flex items-center gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setEnabledSuperatoms(SUPERATOM_CATALOG.map((x) => x.abbr))}
                      className="px-1.5 py-0.5 rounded border cb-btn-secondary"
                    >
                      {isEn ? 'All' : '全选'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEnabledSuperatoms([])}
                      className="px-1.5 py-0.5 rounded border cb-btn-secondary"
                    >
                      {isEn ? 'None' : '全不选'}
                    </button>
                    <button
                      type="button"
                      onClick={resetEnabledSuperatoms}
                      className="px-1.5 py-0.5 rounded border cb-btn-secondary"
                    >
                      {isEn ? 'Default 50' : '默认 50'}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={superatomSearch}
                    onChange={(e) => setSuperatomSearch(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Search all 70 abbreviations (e.g. Fmoc, OTs, Bpin, Mes)...'
                        : '搜索全部 70 种缩写（如 Fmoc、OTs、Bpin、均三甲苯）...'
                    }
                    className="flex-1 min-w-[200px] px-2 py-1 text-[11px] rounded border bg-[var(--cb-surface)] border-[color:var(--cb-border)] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[var(--cb-accent)]"
                  />
                  {!superatomSearch.trim() && (
                    <button
                      type="button"
                      onClick={() => setShowAdvancedSuperatoms((v: boolean) => !v)}
                      className="px-2 py-1 rounded border text-[11px] cb-btn-secondary whitespace-nowrap"
                    >
                      {showAdvancedSuperatoms
                        ? isEn
                          ? 'Hide More (20)'
                          : '收起更多 (20)'
                        : isEn
                          ? 'More (20)'
                          : '更多 (20)'}
                    </button>
                  )}
                </div>
                {(() => {
                  const q = superatomSearch.trim().toLowerCase();
                  const advancedCount = SUPERATOM_CATALOG.filter((x) => x.tier === 'advanced').length;
                  const visibleItems = q
                    ? SUPERATOM_CATALOG.filter(
                        (item) =>
                          item.abbr.toLowerCase().includes(q) ||
                          item.label.toLowerCase().includes(q) ||
                          item.leftLabel.toLowerCase().includes(q) ||
                          item.nameZh.toLowerCase().includes(q) ||
                          item.nameEn.toLowerCase().includes(q) ||
                          SUPERATOM_CATEGORY_META[item.category].zh.toLowerCase().includes(q) ||
                          SUPERATOM_CATEGORY_META[item.category].en.toLowerCase().includes(q)
                      )
                    : showAdvancedSuperatoms
                      ? SUPERATOM_CATALOG
                      : SUPERATOM_CATALOG.filter((x) => x.tier === 'core');
                  if (visibleItems.length === 0) {
                    return (
                      <div className="text-[11px] text-slate-500 py-2">
                        {isEn ? 'No matching superatom abbreviation found.' : '未找到匹配的缩写基团。'}
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-1.5">
                      {SUPERATOM_CATEGORY_ORDER.map((cat) => {
                        const group = visibleItems.filter((x) => x.category === cat);
                        if (group.length === 0) return null;
                        const catMeta = SUPERATOM_CATEGORY_META[cat];
                        return (
                          <div key={cat} className="space-y-1">
                            <div className="text-[10px] font-medium text-slate-400">
                              {isEn ? catMeta.en : catMeta.zh}
                              <span className="ml-1 text-slate-500">({group.length})</span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {group.map((item) => {
                                const active = enabledSuperatoms.includes(item.abbr);
                                return (
                                  <button
                                    key={item.abbr}
                                    type="button"
                                    onClick={() => toggleSuperatomAbbr(item.abbr)}
                                    title={
                                      item.elementCollision
                                        ? isEn
                                          ? `${item.label} (${item.nameEn}) — auto-suppressed with lanthanides / actinides / Tennessine (Ts)`
                                          : `${item.label}（${item.nameZh}）— 含镧系/锕系/117号鿬(Ts)等元素时自动禁用防撞车`
                                        : `${item.label} / ${item.leftLabel} — ${isEn ? item.nameEn : item.nameZh}`
                                    }
                                    className={`px-1.5 py-0.5 rounded border font-mono text-[11px] transition-colors ${
                                      active ? 'cb-block-active font-semibold' : 'cb-btn-secondary opacity-65'
                                    }`}
                                  >
                                    {item.label}
                                    {item.elementCollision ? '*' : ''}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                      {!q && !showAdvancedSuperatoms && (
                        <button
                          type="button"
                          onClick={() => setShowAdvancedSuperatoms(true)}
                          className="text-[11px] text-[var(--cb-accent)] hover:underline"
                        >
                          {isEn
                            ? `Show ${advancedCount} more advanced groups (sugar/nucleic acid protecting groups & extra aryl/alkyl)...`
                            : `展开其余 ${advancedCount} 种进阶基团（糖/核酸保护基与扩展芳环/烃基）...`}
                        </button>
                      )}
                    </div>
                  );
                })()}
                <div className="text-[10px] text-slate-500 leading-snug">
                  {isEn
                    ? '* Auto-suppressed when colliding with element symbols (lanthanides, actinides, or Tennessine Ts, Z=117). Left-side single bonds auto-mirror per IUPAC GR-2.3.3 (e.g. MeO—, TsO—, O₂N—). Smart mode keeps aromatic rings expanded when Delocalized Π or Heatmaps are ON.'
                    : '* 含镧系/锕系/117号鿬(Ts)等同名元素时自动展开防元素符号撞车；单键连于右侧（基团位于分子左侧）时按 IUPAC GR-2.3.3 自动镜像（如 MeO—、TsO—、O₂N—）。智能模式下开启大 Π 键或电子密度热图时自动展开相关基团，且绝不影响底层原子计算与系统命名。'}
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-800/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">
                    {isEn ? 'Aromaticity Display Style' : '芳香性显示风格'}
                  </span>
                  <span className="text-xs font-medium text-slate-100 inline-flex items-center gap-1">
                    {isEn
                      ? AROMATICITY_STYLE_META[aromaticityDisplayStyle as AromaticityDisplayStyle].en
                      : AROMATICITY_STYLE_META[aromaticityDisplayStyle as AromaticityDisplayStyle].zh}
                    {aromaticityDisplayStyle === 'original' && (
                      <span className="px-1 rounded bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-[9px] text-slate-400">
                        {isEn ? 'Default' : '默认'}
                      </span>
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {AROMATICITY_STYLE_ORDER.map((stKey) => {
                    const meta = AROMATICITY_STYLE_META[stKey];
                    const active = aromaticityDisplayStyle === stKey;
                    return (
                      <button
                        key={stKey}
                        type="button"
                        onClick={() => setAromaticityDisplayStyle(stKey)}
                        className={`px-1 py-0.5 rounded text-[10px] border transition-colors whitespace-nowrap text-center ${
                          active
                            ? 'bg-[var(--cb-accent)] text-white border-[color:var(--cb-accent)] font-semibold'
                            : 'bg-[var(--cb-surface-alt)] text-slate-300 border-[color:var(--cb-border)] hover:text-slate-100'
                        }`}
                      >
                        {isEn ? meta.en : meta.zh}
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] text-slate-500 leading-snug">
                  {isEn
                    ? AROMATICITY_STYLE_META[aromaticityDisplayStyle as AromaticityDisplayStyle].descEn
                    : AROMATICITY_STYLE_META[aromaticityDisplayStyle as AromaticityDisplayStyle].descZh}
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-800/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">
                    {isEn
                      ? 'Line Thickness Scale (bonds / delocalized arcs / Clar arrows / brackets)'
                      : '粗细倍率（键 / 离域弧 / Clar 箭头 / 方括号 · 同时缩放图面键距、字体粗细与字号）'}
                  </span>
                  <span className="font-mono text-xs text-slate-200 inline-flex items-center gap-1">
                    {Math.min(2.0, bondStrokeWidth).toFixed(1)}×
                    {Math.abs(bondStrokeWidth - 1.0) < 0.001 && (
                      <span className="px-1 rounded bg-[var(--cb-surface-alt)] border border-[color:var(--cb-border)] text-[9px] text-slate-400 font-sans">
                        {isEn ? 'Default' : '默认'}
                      </span>
                    )}
                  </span>
                </div>
                <div className="relative pb-2.5">
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.1}
                    value={bondStrokeWidth}
                    onChange={(e) => setBondStrokeWidth(Number(e.target.value))}
                    className="w-full block accent-[var(--cb-accent)] cursor-pointer"
                    aria-label={isEn ? 'Line Thickness Scale (0.5x to 2.0x)' : '粗细倍率（0.5×–2.0×，1.0× = 1.0 px 标准键宽，同时缩放图面键距、字体粗细与字号）'}
                  />
                  <svg
                    width="10"
                    height="5"
                    viewBox="0 0 10 5"
                    shapeRendering="geometricPrecision"
                    className="pointer-events-none absolute bottom-0 -translate-x-1/2 block"
                    style={{ left: 'calc((100% - 14px) / 3 + 7px)' }}
                    aria-hidden="true"
                  >
                    <polygon points="0,5 5,0 10,5" fill="var(--cb-accent)" />
                  </svg>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-800/70">
                <span className="text-slate-200">{isEn ? 'Polymer bracket degree symbol' : '聚合物括号聚合度符号'}</span>
                <div className="inline-flex border border-[color:var(--cb-border)] overflow-hidden">
                  {(['n', 'm', 'x'] as const).map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setPolymerDegreeSymbol(sym)}
                      className={`px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono italic transition-colors ${
                        polymerDegreeSymbol === sym ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                      }`}
                    >
                      {sym}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-200">{isEn ? '3D polymer oligomer length' : '聚合物 3D 寡聚展示链长'}</span>
                <div className="inline-flex border border-[color:var(--cb-border)] overflow-hidden">
                  {([3, 6, 9] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setPolymerOligomerUnits(u)}
                      className={`px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono transition-colors ${
                        polymerOligomerUnits === u ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                      }`}
                    >
                      {u}{isEn ? '-mer' : ' 聚体'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* 画布交互与编辑 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 cb-text-accent" />
              {isEn ? 'Canvas Interaction & Editing' : '画布交互与编辑'}
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">{isEn ? 'Show canvas dot grid' : '显示画布点阵背景'}</span>
                <button
                  type="button"
                  onClick={() => setShowCanvasDotGrid(!showCanvasDotGrid)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 transition-colors ${
                    showCanvasDotGrid ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {showCanvasDotGrid ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-slate-200">{isEn ? 'Regularize on every edit step' : '每步绘制均规范化'}</span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                    {isEn ? 'Keep bond lengths, angles, and stereochemistry clean after each draw action' : '2D 编辑器中每完成一步绘键/增删立即规范化并锚定当前原子，保持顺反与手性'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateComputeSettings({
                      autoRegularizeOnEveryEdit: !computeSettings.autoRegularizeOnEveryEdit,
                    })
                  }
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors shrink-0 ${
                    computeSettings.autoRegularizeOnEveryEdit
                      ? 'cb-block-active'
                      : 'cb-btn-secondary'
                  }`}
                >
                  {computeSettings.autoRegularizeOnEveryEdit ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? 'Auto-layout spacing' : '自动排版间距'}</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['compact', isEn ? 'Compact' : '紧凑'], ['standard', isEn ? 'Standard' : '标准'], ['relaxed', isEn ? 'Relaxed' : '宽松']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAutoLayoutSpacing(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        autoLayoutSpacing === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? 'Undo history limit' : '撤销上限'}</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([50, 100, 200] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUndoLimit(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        undoLimit === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}{isEn ? '' : ' 步'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800/70">
                <span className="text-slate-300">{isEn ? 'Status indicator duration' : '状态指示灯停留时长'}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="range"
                    min={1}
                    max={15}
                    step={1}
                    value={statusLightDurationSec}
                    onChange={(e) => setStatusLightDurationSec(Number(e.target.value))}
                    className="w-28 block accent-[var(--cb-accent)]"
                  />
                  <span className="font-mono text-xs text-slate-200 w-8 text-right">
                    {statusLightDurationSec}s
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 工作区与默认布局 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <LayoutGrid className="w-3.5 h-3.5 shrink-0 cb-text-accent" />
              {isEn ? 'Workspace & Layout' : '工作区与默认布局'}
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-200">{isEn ? 'Startup layout' : '启动时默认布局'}</span>
                <div className="inline-flex border border-[color:var(--cb-border)] overflow-hidden">
                  {(
                    [
                      ['remember', isEn ? 'Remember' : '记忆上次'],
                      ['fullscreen', isEn ? 'Full' : '全屏'],
                      ['single', isEn ? 'Single' : '单栏'],
                      ['multi', isEn ? 'Multi' : '多栏'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setStartupLayoutPref(id)}
                      className={`px-2 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium transition-colors ${
                        startupLayoutPref === id ? 'cb-block-active font-semibold' : 'bg-[var(--cb-surface)] text-[var(--cb-ink)] hover:bg-[var(--cb-surface-alt)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">{isEn ? 'Remember active widgets' : '保留上次启用的组件'}</span>
                <button
                  type="button"
                  onClick={() => setRememberLastWidgets(!rememberLastWidgets)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 transition-colors ${
                    rememberLastWidgets ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {rememberLastWidgets ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">{isEn ? 'Remember display appearance' : '保留上次设定的外观'}</span>
                <button
                  type="button"
                  onClick={() => setRememberLastDisplay(!rememberLastDisplay)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 transition-colors ${
                    rememberLastDisplay ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {rememberLastDisplay ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>
              <div className="pt-2 border-t border-slate-800/80 flex justify-end">
                <button
                  type="button"
                  onClick={() => resetWorkspaceLayout()}
                  className="cb-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[calc(0.6875rem*var(--cb-text-scale))] font-medium"
                >
                  <RotateCcw className="w-3 h-3" />
                  {isEn ? 'Reset panels & floating windows' : '重置所有面板与浮窗位置'}
                </button>
              </div>
            </div>
          </section>

          {/* 3D 查看器 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 shrink-0 cb-text-accent" />
              {isEn ? '3D Viewer' : '3D 查看器'}
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? 'Default style' : '默认样式'}</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['ball-stick', isEn ? 'Ball & Stick' : '球棍'], ['stick', isEn ? 'Stick' : '棍状'], ['sphere', isEn ? 'Space-Fill' : '空间填充']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRenderStyle3D(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        renderStyle3D === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? 'Low-power mode' : '低功耗模式'}</span>
                <button
                  type="button"
                  onClick={() => setViewer3dLowPower(!viewer3dLowPower)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors ${
                    viewer3dLowPower ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {viewer3dLowPower ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>
            </div>
          </section>
    </>
  );
};
