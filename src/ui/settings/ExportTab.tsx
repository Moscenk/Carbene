import React from 'react';
import { Download, SlidersHorizontal } from 'lucide-react';

export interface ExportTabProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ctx: Record<string, any>;
}

export const ExportTab: React.FC<ExportTabProps> = ({ ctx }) => {
  const {
    defaultExportBg,
    defaultExportDpi,
    defaultJournalPreset,
    setDefaultExportBg,
    setDefaultExportDpi,
    setDefaultJournalPreset,
    setUnitAmount,
    setUnitEnergy,
    setUnitMass,
    setUnitPressure,
    setUnitTemp,
    unitAmount,
    unitEnergy,
    unitMass,
    unitPressure,
    unitTemp,
  } = ctx;
  return (
    <>
          {/* 单位制 */}
          <section className="space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5"><SlidersHorizontal className="w-3.5 h-3.5 shrink-0 cb-text-accent" />单位制</div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">温度</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['C', '°C'], ['K', 'K']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitTemp(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitTemp === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">压力</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {(['atm', 'kPa', 'bar'] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitPressure(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitPressure === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">物质的量</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {(['mmol', 'mol'] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitAmount(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitAmount === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">质量</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {(['g', 'mg'] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitMass(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitMass === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">能量</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {(['kJ/mol', 'kcal/mol'] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUnitEnergy(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        unitEnergy === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
          {/* 2D 与导出 */}
          <section className="pt-3 border-t border-slate-800 space-y-2 text-xs">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5"><Download className="w-3.5 h-3.5 shrink-0 cb-text-accent" />2D 与导出</div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">默认期刊风格</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['acs', 'ACS'], ['rsc', 'RSC'], ['nature', 'Nature'], ['angewandte', 'Angew']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDefaultJournalPreset(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        defaultJournalPreset === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">导出分辨率</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([150, 300, 600] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDefaultExportDpi(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        defaultExportDpi === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val} DPI
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">导出背景</span>
                <div className="inline-flex rounded bg-slate-900 p-0.5 border border-slate-800">
                  {([['transparent', '透明'], ['white', '纯白'], ['theme', '画布色']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDefaultExportBg(val)}
                      className={`px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                        defaultExportBg === val ? 'cb-block-active font-semibold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
    </>
  );
};
