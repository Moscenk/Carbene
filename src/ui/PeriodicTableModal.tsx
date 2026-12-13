import React, { useMemo, useState } from 'react';
import { Check, Grid3X3, Search, X } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

interface ElementCell {
  z: number;
  sym: string;
  zh: string;
  mass: number;
  en: number | null;
  group: number; // 1..18
  period: number; // 1..7 (8=La, 9=Ac for layout rows)
  cat: 'nonmetal' | 'noble' | 'alkali' | 'alkaline' | 'metalloid' | 'halogen' | 'transition' | 'post' | 'lanth' | 'act';
  config: string;
}

const ELEMENTS_DATA: ElementCell[] = [
  { z: 1, sym: 'H', zh: '氢', mass: 1.008, en: 2.20, group: 1, period: 1, cat: 'nonmetal', config: '1s¹' },
  { z: 2, sym: 'He', zh: '氦', mass: 4.003, en: null, group: 18, period: 1, cat: 'noble', config: '1s²' },
  { z: 3, sym: 'Li', zh: '锂', mass: 6.94, en: 0.98, group: 1, period: 2, cat: 'alkali', config: '[He] 2s¹' },
  { z: 4, sym: 'Be', zh: '铍', mass: 9.012, en: 1.57, group: 2, period: 2, cat: 'alkaline', config: '[He] 2s²' },
  { z: 5, sym: 'B', zh: '硼', mass: 10.81, en: 2.04, group: 13, period: 2, cat: 'metalloid', config: '[He] 2s²2p¹' },
  { z: 6, sym: 'C', zh: '碳', mass: 12.011, en: 2.55, group: 14, period: 2, cat: 'nonmetal', config: '[He] 2s²2p²' },
  { z: 7, sym: 'N', zh: '氮', mass: 14.007, en: 3.04, group: 15, period: 2, cat: 'nonmetal', config: '[He] 2s²2p³' },
  { z: 8, sym: 'O', zh: '氧', mass: 15.999, en: 3.44, group: 16, period: 2, cat: 'nonmetal', config: '[He] 2s²2p⁴' },
  { z: 9, sym: 'F', zh: '氟', mass: 18.998, en: 3.98, group: 17, period: 2, cat: 'halogen', config: '[He] 2s²2p⁵' },
  { z: 10, sym: 'Ne', zh: '氖', mass: 20.18, en: null, group: 18, period: 2, cat: 'noble', config: '[He] 2s²2p⁶' },
  { z: 11, sym: 'Na', zh: '钠', mass: 22.99, en: 0.93, group: 1, period: 3, cat: 'alkali', config: '[Ne] 3s¹' },
  { z: 12, sym: 'Mg', zh: '镁', mass: 24.305, en: 1.31, group: 2, period: 3, cat: 'alkaline', config: '[Ne] 3s²' },
  { z: 13, sym: 'Al', zh: '铝', mass: 26.982, en: 1.61, group: 13, period: 3, cat: 'post', config: '[Ne] 3s²3p¹' },
  { z: 14, sym: 'Si', zh: '硅', mass: 28.085, en: 1.90, group: 14, period: 3, cat: 'metalloid', config: '[Ne] 3s²3p²' },
  { z: 15, sym: 'P', zh: '磷', mass: 30.974, en: 2.19, group: 15, period: 3, cat: 'nonmetal', config: '[Ne] 3s²3p³' },
  { z: 16, sym: 'S', zh: '硫', mass: 32.06, en: 2.58, group: 16, period: 3, cat: 'nonmetal', config: '[Ne] 3s²3p⁴' },
  { z: 17, sym: 'Cl', zh: '氯', mass: 35.45, en: 3.16, group: 17, period: 3, cat: 'halogen', config: '[Ne] 3s²3p⁵' },
  { z: 18, sym: 'Ar', zh: '氩', mass: 39.948, en: null, group: 18, period: 3, cat: 'noble', config: '[Ne] 3s²3p⁶' },
  { z: 19, sym: 'K', zh: '钾', mass: 39.098, en: 0.82, group: 1, period: 4, cat: 'alkali', config: '[Ar] 4s¹' },
  { z: 20, sym: 'Ca', zh: '钙', mass: 40.078, en: 1.00, group: 2, period: 4, cat: 'alkaline', config: '[Ar] 4s²' },
  { z: 21, sym: 'Sc', zh: '钪', mass: 44.956, en: 1.36, group: 3, period: 4, cat: 'transition', config: '[Ar] 3d¹4s²' },
  { z: 22, sym: 'Ti', zh: '钛', mass: 47.867, en: 1.54, group: 4, period: 4, cat: 'transition', config: '[Ar] 3d²4s²' },
  { z: 23, sym: 'V', zh: '钒', mass: 50.942, en: 1.63, group: 5, period: 4, cat: 'transition', config: '[Ar] 3d³4s²' },
  { z: 24, sym: 'Cr', zh: '铬', mass: 51.996, en: 1.66, group: 6, period: 4, cat: 'transition', config: '[Ar] 3d⁵4s¹' },
  { z: 25, sym: 'Mn', zh: '锰', mass: 54.938, en: 1.55, group: 7, period: 4, cat: 'transition', config: '[Ar] 3d⁵4s²' },
  { z: 26, sym: 'Fe', zh: '铁', mass: 55.845, en: 1.83, group: 8, period: 4, cat: 'transition', config: '[Ar] 3d⁶4s²' },
  { z: 27, sym: 'Co', zh: '钴', mass: 58.933, en: 1.88, group: 9, period: 4, cat: 'transition', config: '[Ar] 3d⁷4s²' },
  { z: 28, sym: 'Ni', zh: '镍', mass: 58.693, en: 1.91, group: 10, period: 4, cat: 'transition', config: '[Ar] 3d⁸4s²' },
  { z: 29, sym: 'Cu', zh: '铜', mass: 63.546, en: 1.90, group: 11, period: 4, cat: 'transition', config: '[Ar] 3d¹⁰4s¹' },
  { z: 30, sym: 'Zn', zh: '锌', mass: 65.38, en: 1.65, group: 12, period: 4, cat: 'transition', config: '[Ar] 3d¹⁰4s²' },
  { z: 31, sym: 'Ga', zh: '镓', mass: 69.723, en: 1.81, group: 13, period: 4, cat: 'post', config: '[Ar] 3d¹⁰4s²4p¹' },
  { z: 32, sym: 'Ge', zh: '锗', mass: 72.63, en: 2.01, group: 14, period: 4, cat: 'metalloid', config: '[Ar] 3d¹⁰4s²4p²' },
  { z: 33, sym: 'As', zh: '砷', mass: 74.922, en: 2.18, group: 15, period: 4, cat: 'metalloid', config: '[Ar] 3d¹⁰4s²4p³' },
  { z: 34, sym: 'Se', zh: '硒', mass: 78.971, en: 2.55, group: 16, period: 4, cat: 'nonmetal', config: '[Ar] 3d¹⁰4s²4p⁴' },
  { z: 35, sym: 'Br', zh: '溴', mass: 79.904, en: 2.96, group: 17, period: 4, cat: 'halogen', config: '[Ar] 3d¹⁰4s²4p⁵' },
  { z: 36, sym: 'Kr', zh: '氪', mass: 83.798, en: 3.00, group: 18, period: 4, cat: 'noble', config: '[Ar] 3d¹⁰4s²4p⁶' },
  { z: 37, sym: 'Rb', zh: '铷', mass: 85.468, en: 0.82, group: 1, period: 5, cat: 'alkali', config: '[Kr] 5s¹' },
  { z: 38, sym: 'Sr', zh: '锶', mass: 87.62, en: 0.95, group: 2, period: 5, cat: 'alkaline', config: '[Kr] 5s²' },
  { z: 42, sym: 'Mo', zh: '钼', mass: 95.95, en: 2.16, group: 6, period: 5, cat: 'transition', config: '[Kr] 4d⁵5s¹' },
  { z: 44, sym: 'Ru', zh: '钌', mass: 101.07, en: 2.20, group: 8, period: 5, cat: 'transition', config: '[Kr] 4d⁷5s¹' },
  { z: 45, sym: 'Rh', zh: '铑', mass: 102.91, en: 2.28, group: 9, period: 5, cat: 'transition', config: '[Kr] 4d⁸5s¹' },
  { z: 46, sym: 'Pd', zh: '钯', mass: 106.42, en: 2.20, group: 10, period: 5, cat: 'transition', config: '[Kr] 4d¹⁰' },
  { z: 47, sym: 'Ag', zh: '银', mass: 107.87, en: 1.93, group: 11, period: 5, cat: 'transition', config: '[Kr] 4d¹⁰5s¹' },
  { z: 48, sym: 'Cd', zh: '镉', mass: 112.41, en: 1.69, group: 12, period: 5, cat: 'transition', config: '[Kr] 4d¹⁰5s²' },
  { z: 50, sym: 'Sn', zh: '锡', mass: 118.71, en: 1.96, group: 14, period: 5, cat: 'post', config: '[Kr] 4d¹⁰5s²5p²' },
  { z: 51, sym: 'Sb', zh: '锑', mass: 121.76, en: 2.05, group: 15, period: 5, cat: 'metalloid', config: '[Kr] 4d¹⁰5s²5p³' },
  { z: 52, sym: 'Te', zh: '碲', mass: 127.6, en: 2.10, group: 16, period: 5, cat: 'metalloid', config: '[Kr] 4d¹⁰5s²5p⁴' },
  { z: 53, sym: 'I', zh: '碘', mass: 126.9, en: 2.66, group: 17, period: 5, cat: 'halogen', config: '[Kr] 4d¹⁰5s²5p⁵' },
  { z: 54, sym: 'Xe', zh: '氙', mass: 131.29, en: 2.60, group: 18, period: 5, cat: 'noble', config: '[Kr] 4d¹⁰5s²5p⁶' },
  { z: 55, sym: 'Cs', zh: '铯', mass: 132.91, en: 0.79, group: 1, period: 6, cat: 'alkali', config: '[Xe] 6s¹' },
  { z: 56, sym: 'Ba', zh: '钡', mass: 137.33, en: 0.89, group: 2, period: 6, cat: 'alkaline', config: '[Xe] 6s²' },
  { z: 74, sym: 'W', zh: '钨', mass: 183.84, en: 2.36, group: 6, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d⁴6s²' },
  { z: 76, sym: 'Os', zh: '锇', mass: 190.23, en: 2.20, group: 8, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d⁶6s²' },
  { z: 77, sym: 'Ir', zh: '铱', mass: 192.22, en: 2.20, group: 9, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d⁷6s²' },
  { z: 78, sym: 'Pt', zh: '铂', mass: 195.08, en: 2.28, group: 10, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d⁹6s¹' },
  { z: 79, sym: 'Au', zh: '金', mass: 196.97, en: 2.54, group: 11, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d¹⁰6s¹' },
  { z: 80, sym: 'Hg', zh: '汞', mass: 200.59, en: 2.00, group: 12, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d¹⁰6s²' },
  { z: 82, sym: 'Pb', zh: '铅', mass: 207.2, en: 2.33, group: 14, period: 6, cat: 'post', config: '[Xe] 4f¹⁴5d¹⁰6s²6p²' },
  { z: 83, sym: 'Bi', zh: '铋', mass: 208.98, en: 2.02, group: 15, period: 6, cat: 'post', config: '[Xe] 4f¹⁴5d¹⁰6s²6p³' },
];

const CAT_STYLE: Record<ElementCell['cat'], string> = {
  nonmetal: 'bg-sky-950/80 border-sky-500/50 text-sky-200',
  noble: 'bg-violet-950/80 border-violet-500/50 text-violet-200',
  alkali: 'bg-rose-950/80 border-rose-500/50 text-rose-200',
  alkaline: 'bg-orange-950/80 border-orange-500/50 text-orange-200',
  metalloid: 'bg-teal-950/80 border-teal-500/50 text-teal-200',
  halogen: 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200',
  transition: 'bg-amber-950/70 border-amber-500/40 text-amber-200',
  post: 'bg-slate-800/80 border-slate-500/50 text-slate-200',
  lanth: 'bg-indigo-950/80 border-indigo-500/50 text-indigo-200',
  act: 'bg-fuchsia-950/80 border-fuchsia-500/50 text-fuchsia-200',
};

export const PeriodicTableModal: React.FC = () => {
  const showPeriodicModal = useWorkspaceStore((s) => s.showPeriodicModal);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const activeElement = useWorkspaceStore((s) => s.activeElement);
  const setActiveElement = useWorkspaceStore((s) => s.setActiveElement);
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ElementCell>(ELEMENTS_DATA[5]); // Default Carbon

  const matchedSet = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      ELEMENTS_DATA.filter(
        (e) =>
          e.sym.toLowerCase().includes(q) ||
          e.zh.includes(q) ||
          String(e.z) === q
      ).map((e) => e.z)
    );
  }, [query]);

  if (!showPeriodicModal) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3">
      <div className="w-full max-w-5xl max-h-[90vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Grid3X3 className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              交互式化学元素周期表（点击选中并一键切换为 2D 绘图原子）
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索符号/中文/序数"
                className="pl-7 pr-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-slate-100 w-40 focus:outline-none focus:border-sky-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowPeriodicModal(false)}
              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {/* Selected Element Detail Card */}
          <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`w-12 h-12 rounded-lg border flex flex-col items-center justify-center ${CAT_STYLE[selected.cat]}`}>
                <span className="text-[9px] font-mono leading-none">{selected.z}</span>
                <span className="text-lg font-bold leading-tight">{selected.sym}</span>
              </div>
              <div className="text-xs space-y-0.5">
                <div className="font-semibold text-slate-100">
                  {selected.zh} ({selected.sym}) · 原子序数 Z = {selected.z}
                </div>
                <div className="text-slate-400 font-mono text-[11px]">
                  相对原子质量 {selected.mass} · Pauling 电负性 {selected.en ?? '—'} · 电子排布 {selected.config}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveElement(selected.z);
                if (activeTool === 'erase') setActiveTool('bond');
                setShowPeriodicModal(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white"
            >
              <Check className="w-3.5 h-3.5" />
              {activeElement === selected.z ? '当前已选用该元素' : `设为 2D 绘图元素 (${selected.sym})`}
            </button>
          </div>

          {/* 18-Column Grid */}
          <div className="overflow-x-auto pb-2">
            <div
              className="grid gap-1 min-w-[760px]"
              style={{ gridTemplateColumns: 'repeat(18, minmax(0, 1fr))' }}
            >
              {ELEMENTS_DATA.map((el) => {
                const dimmed = matchedSet !== null && !matchedSet.has(el.z);
                const isSel = selected.z === el.z;
                return (
                  <button
                    key={el.z}
                    type="button"
                    onClick={() => setSelected(el)}
                    style={{ gridColumn: el.group, gridRow: el.period }}
                    className={`p-1 rounded border text-center transition-all ${CAT_STYLE[el.cat]} ${
                      dimmed ? 'opacity-20' : 'opacity-100'
                    } ${isSel ? 'ring-2 ring-white scale-105 z-10' : 'hover:scale-105'}`}
                  >
                    <div className="text-[8px] font-mono opacity-80 leading-none">{el.z}</div>
                    <div className="text-xs font-bold leading-tight">{el.sym}</div>
                    <div className="text-[9px] opacity-80 leading-none">{el.zh}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
