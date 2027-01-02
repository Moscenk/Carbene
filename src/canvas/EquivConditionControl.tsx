import React, { useEffect, useState } from 'react';
import { Beaker } from 'lucide-react';

interface EquivConditionControlProps {
  equiv: number;
  nameDisplayLocale?: string;
  isOpen: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  onChangeEquiv: (equivMol: number) => void;
}

type EquivUnit = 'mol' | 'mmol';

const MIN_EQUIV_MOL = 0.001;
const MAX_EQUIV_MOL = 100;

const equivMolToUnitValue = (mol: number, unit: EquivUnit): number => {
  if (unit === 'mmol') return Math.round(mol * 1000 * 100) / 100;
  return Math.round(mol * 10000) / 10000;
};

const unitValueToEquivMol = (val: number, unit: EquivUnit): number => {
  const rawMol = unit === 'mmol' ? val / 1000 : val;
  return Math.round(Math.max(MIN_EQUIV_MOL, Math.min(MAX_EQUIV_MOL, rawMol)) * 10000) / 10000;
};

const getEquivStatusMeta = (mol: number) => {
  if (mol <= 0.15) {
    return { label: '催化量', tone: 'cb-tier-temp1-soft cb-tier-temp1-border cb-tier-temp1' };
  }
  if (mol < 0.95) {
    return { label: '亚当量', tone: 'cb-tier-temp2-soft cb-tier-temp2-border cb-tier-temp2' };
  }
  if (mol <= 1.05) {
    return { label: '等当量', tone: 'cb-tier-temp3-soft cb-tier-temp3-border cb-tier-temp3' };
  }
  if (mol <= 2.5) {
    return { label: '过量', tone: 'cb-tier-temp4-soft cb-tier-temp4-border cb-tier-temp4' };
  }
  return { label: '显著过量', tone: 'cb-tier-temp5-soft cb-tier-temp5-border cb-tier-temp5' };
};

export const EquivConditionControl: React.FC<EquivConditionControlProps> = ({
  equiv,
  nameDisplayLocale,
  isOpen,
  onToggleOpen,
  onClose,
  onChangeEquiv,
}) => {
  const isEn = nameDisplayLocale === 'en';
  const [unit, setUnit] = useState<EquivUnit>('mol');
  const [focused, setFocused] = useState(false);
  const safeMol = Number.isFinite(equiv) && equiv > 0 ? equiv : 1;
  const [draft, setDraft] = useState<string>(() => String(equivMolToUnitValue(safeMol, 'mol')));

  useEffect(() => {
    if (!focused) {
      setDraft(String(equivMolToUnitValue(safeMol, unit)));
    }
  }, [safeMol, unit, focused]);

  const commit = (raw: string, u: EquivUnit = unit) => {
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    if (trimmed !== '' && Number.isFinite(parsed) && parsed > 0) {
      const clampedMol = unitValueToEquivMol(parsed, u);
      onChangeEquiv(clampedMol);
      setDraft(String(equivMolToUnitValue(clampedMol, u)));
    } else {
      setDraft(String(equivMolToUnitValue(safeMol, u)));
    }
  };

  const fmtPreset = (mol: number) =>
    unit === 'mmol'
      ? `${equivMolToUnitValue(mol, 'mmol')} mmol`
      : `${equivMolToUnitValue(mol, 'mol')} mol`;

  const meta = getEquivStatusMeta(safeMol);
  const presets = [
    { mol: 0.05, name: isEn ? 'Catalytic' : '催化量', range: fmtPreset(0.05), ex: '5% cat.', dot: 'cb-tier-temp1' },
    { mol: 0.5, name: isEn ? 'Sub-stoich' : '亚当量', range: fmtPreset(0.5), ex: isEn ? 'Limiting' : '限量底物', dot: 'cb-tier-temp2' },
    { mol: 1, name: isEn ? 'Stoichiometric' : '等当量', range: fmtPreset(1), ex: '1:1', dot: 'cb-tier-temp3' },
    { mol: 1.5, name: isEn ? 'Slight Excess' : '轻度过量', range: fmtPreset(1.5), ex: isEn ? 'Drive conv.' : '促转化', dot: 'cb-tier-temp4' },
    { mol: 2, name: isEn ? 'Excess' : '过量', range: fmtPreset(2), ex: '2×', dot: 'cb-tier-temp4' },
    { mol: 5, name: isEn ? 'Large Excess' : '显著过量', range: fmtPreset(5), ex: '5×', dot: 'cb-tier-temp5' },
    { mol: 10, name: isEn ? 'Solvent-scale' : '大过量', range: fmtPreset(10), ex: '10×', dot: 'cb-tier-temp5' },
  ];

  return (
    <div className="relative inline-flex items-center gap-1">
      <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 whitespace-nowrap">
        {isEn ? 'Equiv' : '当量'}
      </span>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const trimmed = raw.trim();
          if (trimmed !== '' && !['.', '0.', '0.0', '0.00'].includes(trimmed)) {
            const p = Number(trimmed);
            if (Number.isFinite(p) && p > 0) {
              onChangeEquiv(unitValueToEquivMol(p, unit));
            }
          }
        }}
        onBlur={(e) => {
          setFocused(false);
          commit(e.target.value, unit);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(draft, unit);
            (e.currentTarget as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setDraft(String(equivMolToUnitValue(safeMol, unit)));
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        title={isEn ? 'Molar amount / equivalents (mol or mmol)' : '关键试剂摩尔投料量（支持 mol / mmol 自动换算，回车或失焦生效）'}
        className="w-14 h-6 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 cb-text-accent font-mono text-[calc(0.6875rem*var(--cb-text-scale))] focus:outline-none focus:cb-border-accent"
      />
      <button
        type="button"
        aria-label={isEn ? 'Toggle molar unit' : '切换摩尔单位'}
        title={isEn ? 'Click to toggle mol ↔ mmol' : '点击切换摩尔单位（mol ↔ mmol，自动换算数值）'}
        onClick={() => {
          const nextUnit: EquivUnit = unit === 'mol' ? 'mmol' : 'mol';
          setUnit(nextUnit);
          setDraft(String(equivMolToUnitValue(safeMol, nextUnit)));
        }}
        className="min-w-[36px] h-6 px-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-center whitespace-nowrap transition-colors"
      >
        {unit}
      </button>
      <button
        type="button"
        onClick={onToggleOpen}
        aria-label={isEn ? 'Molar presets' : '当量状态与常用投料预设'}
        title={
          isEn
            ? `Current: ${fmtPreset(safeMol)} · Click for molar presets`
            : `当前投料：${meta.label}（${fmtPreset(safeMol)}）· 点击选择常用投料量`
        }
        className={`inline-flex items-center justify-center w-6 h-6 rounded border transition-colors ${meta.tone}`}
      >
        <Beaker className="w-3.5 h-3.5" />
      </button>
      {isOpen && (
        <div className="absolute top-full left-0 mt-1.5 z-50 w-max min-w-[236px] rounded-md border border-slate-700 bg-slate-900/95 shadow-xl p-1 text-left">
          <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 border-b border-slate-800">
            {isEn ? `Molar Amount (${unit})` : `摩尔当量 (${unit})`}
          </div>
          {presets.map((item) => (
            <button
              key={item.mol}
              type="button"
              onClick={() => {
                onChangeEquiv(item.mol);
                setDraft(String(equivMolToUnitValue(item.mol, unit)));
                onClose();
              }}
              className="w-full flex items-center justify-between gap-3 px-2 py-1 rounded hover:bg-slate-800 text-[11px]"
            >
              <span className={`font-semibold whitespace-nowrap shrink-0 ${item.dot}`}>{item.name}</span>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-slate-400 whitespace-nowrap">
                <span>{item.range}</span>
                <span className={`cb-keep-border px-1 py-0 border text-[9.5px] leading-tight whitespace-nowrap text-[var(--cb-ink-muted)] ${item.dot}-border`}>
                  {item.ex}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
