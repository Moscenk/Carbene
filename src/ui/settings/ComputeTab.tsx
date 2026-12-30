import React from 'react';
import { FlaskConical, LayoutGrid, Trash2, Zap } from 'lucide-react';
import { formatBytesCompact } from '../../kernel/computeEngineScheduler';
import { HalfLifeThresholdSetting } from './SettingsWidgets';

export interface ComputeTabProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ctx: Record<string, any>;
}

export const ComputeTab: React.FC<ComputeTabProps> = ({ ctx }) => {
  const {
    autoComputeDeltaG,
    clearLocalComputeCache,
    computeCacheStats,
    computeHardwareInfo,
    computeSettings,
    defaultReactionSolvent,
    defaultReactionTempC,
    isEn,
    isMobile,
    isomerBatchSize,
    setAutoComputeDeltaG,
    setConfigNotice,
    setDefaultReactionSolvent,
    setDefaultReactionTempC,
    setIsomerBatchSize,
    updateComputeSettings,
  } = ctx;
  return (
    <>
          {/* 计算与加速设置 */}
          {!isMobile && (
          <section className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 cb-text-accent" />
                计算与加速设置
              </div>
              {computeHardwareInfo && (
                <span
                  className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono ${
                    computeHardwareInfo.activeOnnxDevice.toLowerCase().includes('directml') ||
                    (computeHardwareInfo.dmlSupported && computeSettings.hardwareAccel)
                      ? 'cb-pill-success'
                      : 'cb-btn-secondary'
                  }`}
                >
                  {computeHardwareInfo.activeOnnxDevice.toLowerCase().includes('directml')
                    ? computeHardwareInfo.activeOnnxDevice
                    : computeHardwareInfo.dmlSupported && computeSettings.hardwareAccel
                      ? 'GPU · DirectML (已就绪)'
                      : computeHardwareInfo.dmlSupported
                        ? 'CPU (已手动关闭 GPU)'
                        : 'CPU (未检测到 DirectML DLL)'}
                </span>
              )}
            </div>

            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-slate-200">ONNX 硬件加速 (GPU · DirectML)</span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                    加速本地 ReactionT5 / GraphEdit / GNN 神经模型推理（GFN2-xTB 为 CPU 量化程序）
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateComputeSettings({
                      hardwareAccel: !computeSettings.hardwareAccel,
                    })
                  }
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors shrink-0 ${
                    computeSettings.hardwareAccel ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {computeSettings.hardwareAccel ? '开' : '关'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-slate-300 pt-0.5">
                <span>线程调度模式</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['smart', '智能'],
                    ['manual', '手动'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateComputeSettings({ threadMode: val })}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        computeSettings.threadMode === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {computeSettings.threadMode === 'manual' && (
                <div className="space-y-2 pt-1 border-t border-slate-800/70">
                  <label className="flex items-center justify-between gap-2 text-slate-300">
                    <span>{isEn ? 'Threads per task' : '单任务线程数'}</span>
                    <input
                      type="number"
                      min={1}
                      max={64}
                      value={computeSettings.manualThreads}
                      onChange={(e) =>
                        updateComputeSettings({
                          manualThreads: Number(e.target.value) || 4,
                        })
                      }
                      className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-slate-300">
                    <span>{isEn ? 'Max concurrent tasks' : '最大并发任务数'}</span>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={computeSettings.maxConcurrency}
                      onChange={(e) =>
                        updateComputeSettings({
                          maxConcurrency: Number(e.target.value) || 2,
                        })
                      }
                      className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                  </label>
                </div>
              )}

              <div className="space-y-2 pt-1 border-t border-slate-800/70">
                <label className="flex items-center justify-between gap-2 text-slate-300">
                  <span>{isEn ? 'Optimization timeout' : '优化超时上限'}</span>
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={computeSettings.optTimeoutSecs}
                      onChange={(e) =>
                        updateComputeSettings({
                          optTimeoutSecs: Number(e.target.value) || 30,
                        })
                      }
                      className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                    <span className="text-slate-500 w-5">{isEn ? 's' : '秒'}</span>
                  </span>
                </label>
                <label className="flex items-center justify-between gap-2 text-slate-300">
                  <span>{isEn ? 'Reaction path timeout' : '反应路径超时上限'}</span>
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    <input
                      type="number"
                      min={10}
                      max={300}
                      value={computeSettings.pathTimeoutSecs}
                      onChange={(e) =>
                        updateComputeSettings({
                          pathTimeoutSecs: Number(e.target.value) || 60,
                        })
                      }
                      className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                    />
                    <span className="text-slate-500 w-5">{isEn ? 's' : '秒'}</span>
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                <div className="flex flex-col">
                  <span className="text-slate-200">{isEn ? 'Auto-optimize on canvas update' : '画布更新自动优化'}</span>
                  <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-500">
                    {isEn ? 'Refresh 3D conformers and thermochemistry cache in background' : '新增或修改分子后后台自动刷新 3D 构象与热力学缓存'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateComputeSettings({
                      autoOptimizeOnCanvasUpdate: !computeSettings.autoOptimizeOnCanvasUpdate,
                    })
                  }
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold transition-colors shrink-0 ${
                    computeSettings.autoOptimizeOnCanvasUpdate ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {computeSettings.autoOptimizeOnCanvasUpdate ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>

              <label className="flex items-center justify-between gap-2 text-slate-300">
                <span>{isEn ? 'Auto-optimize max atom count' : '自动优化最大原子数'}</span>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={computeSettings.autoOptimizeMaxAtoms}
                  onChange={(e) =>
                    updateComputeSettings({
                      autoOptimizeMaxAtoms: Number(e.target.value) || 100,
                      autoOptimizeMaxAtomsUserSet: true,
                    })
                  }
                  className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 font-mono text-right text-[calc(0.6875rem*var(--cb-text-scale))]"
                />
              </label>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? '3D reaction path mode' : '3D 反应路径模式'}</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['auto', isEn ? 'Auto' : '自动升级'],
                    ['fast-only', isEn ? 'Fast Only' : '仅快速物理路径'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateComputeSettings({ trajectoryPathMode: val })}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        computeSettings.trajectoryPathMode === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? 'Single-molecule environment' : '单分子默认环境'}</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['follow', isEn ? 'Follow rxn' : '跟随反应条件'],
                    ['gas', isEn ? 'Gas' : '气相'],
                    ['water', isEn ? 'Water' : '水溶液'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateComputeSettings({ defaultMoleculeEnv: val })}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        computeSettings.defaultMoleculeEnv === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? 'Default theory level' : '默认理论级别'}</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['gfn2', 'GFN2-xTB'],
                    ['gfnff', 'GFN-FF'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateComputeSettings({ defaultTheoryLevel: val })}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        computeSettings.defaultTheoryLevel === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                <div className="text-slate-300">
                  <span>{isEn ? 'Local compute cache' : '本地计算缓存'}</span>
                  <span className="ml-2 font-mono text-slate-400 text-[calc(0.625rem*var(--cb-text-scale))]">
                    {computeCacheStats
                      ? `${computeCacheStats.optEntries + computeCacheStats.pathEntries} ${isEn ? 'items' : '项'} · ${formatBytesCompact(computeCacheStats.totalBytes)}`
                      : isEn ? '0 items · 0 B' : '0 项 · 0 B'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void clearLocalComputeCache().then(() => setConfigNotice(isEn ? 'Local compute cache cleared' : '已清空本地计算缓存'))
                  }
                  className="cb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  <Trash2 className="w-3 h-3" />
                  {isEn ? 'Clear Cache' : '清空缓存'}
                </button>
              </div>
            </div>
          </section>
          )}

          {/* 反应推演默认参数（全平台可见） */}
          <section className={`${!isMobile ? 'pt-3 border-t border-slate-800 ' : ''}space-y-2.5 text-xs`}>
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <FlaskConical className="w-3.5 h-3.5 cb-text-accent" />
              {isEn ? 'Reaction Deduction Defaults' : '反应推演默认参数'}
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">{isEn ? 'Default reaction temperature' : '新反应默认温度'}</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([25, 60, 80, 100] as const).map((tC) => (
                    <button
                      key={tC}
                      type="button"
                      onClick={() => setDefaultReactionTempC(tC)}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono transition-colors ${
                        defaultReactionTempC === tC
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tC}°C
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-300">{isEn ? 'Default reaction solvent' : '新反应默认溶剂'}</span>
                <div className="inline-flex flex-wrap rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([
                    ['neat', isEn ? 'Neat' : '无溶剂'],
                    ['water', isEn ? 'Water' : '水'],
                    ['ethanol', isEn ? 'EtOH' : '乙醇'],
                    ['toluene', isEn ? 'Tol' : '甲苯'],
                    ['thf', 'THF'],
                    ['dmf', 'DMF'],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDefaultReactionSolvent(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                        defaultReactionSolvent === val
                          ? 'cb-block-active font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">{isEn ? 'Auto-compute ΔG when opening edge' : '打开反应边自动计算 ΔG'}</span>
                <button
                  type="button"
                  onClick={() => setAutoComputeDeltaG(!autoComputeDeltaG)}
                  className={`px-2.5 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 transition-colors ${
                    autoComputeDeltaG ? 'cb-block-active' : 'cb-btn-secondary'
                  }`}
                >
                  {autoComputeDeltaG ? (isEn ? 'On' : '开') : (isEn ? 'Off' : '关')}
                </button>
              </div>

              <HalfLifeThresholdSetting isEn={isEn} />
            </div>
          </section>

          {/* 构造异构体枚举设置（全平台可见） */}
          <section className="pt-3 border-t border-slate-800 space-y-2.5 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <LayoutGrid className="w-3.5 h-3.5 cb-text-accent" />
              {isEn ? 'Constitutional Isomer Enumeration' : '构造异构体枚举设置'}
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-200">每批自动枚举上限</span>
                <div className="cb-seg-group" role="group" aria-label="每批自动枚举上限">
                  {([50, 100, 200] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setIsomerBatchSize(n)}
                      className={`px-2.5 py-0.5 text-[calc(0.6875rem*var(--cb-text-scale))] font-mono whitespace-nowrap ${
                        isomerBatchSize === n ? 'cb-block-active font-semibold' : 'cb-seg-item'
                      }`}
                    >
                      {n} 个
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 leading-relaxed">
                对任意有机分子式分批执行图论构造异构枚举；达到单批上限后自动暂停，可在「异构与共振」弹窗点击「继续枚举」按需追加，避免大分子组合爆炸卡顿。
              </p>
            </div>
          </section>
    </>
  );
};
