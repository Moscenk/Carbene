import React, { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';

interface VoltageConditionControlProps {
  voltageV?: number | null;
  nameDisplayLocale?: string;
  isOpen: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  onChangeVoltage: (v: number | null) => void;
}

const voltageVToUnitValue = (v: number, unit: 'V' | 'mV'): number =>
  unit === 'mV' ? Math.round(v * 1000) : Math.round(v * 1000) / 1000;

const unitValueToVoltageV = (val: number, unit: 'V' | 'mV'): number =>
  Math.round(Math.max(-10, Math.min(10, unit === 'mV' ? val / 1000 : val)) * 1000) / 1000;

const getVoltageStatusMeta = (v?: number | null) => {
  if (v == null || !Number.isFinite(v) || Math.abs(v) < 1e-4) {
    return { label: '未通电', tone: 'bg-slate-800/80 border-slate-600/70 text-slate-300' };
  }
  if (v <= -2.0) return { label: '强还原阴极', tone: 'cb-tier-temp0-soft cb-tier-temp0-border cb-tier-temp0' };
  if (v <= -1.0) return { label: '常规阴极', tone: 'cb-tier-temp1-soft cb-tier-temp1-border cb-tier-temp1' };
  if (v < 0) return { label: '弱还原阴极', tone: 'cb-tier-temp2-soft cb-tier-temp2-border cb-tier-temp2' };
  if (v < 1.2) return { label: '弱氧化阳极', tone: 'cb-tier-temp4-soft cb-tier-temp4-border cb-tier-temp4' };
  if (v < 2.5) return { label: '常规电解', tone: 'cb-tier-temp5-soft cb-tier-temp5-border cb-tier-temp5' };
  return { label: '强氧化阳极', tone: 'cb-tier-temp6-soft cb-tier-temp6-border cb-tier-temp6' };
};

export const VoltageConditionControl: React.FC<VoltageConditionControlProps> = ({
  voltageV, nameDisplayLocale, isOpen, onToggleOpen, onClose, onChangeVoltage,
}) => {
  const [unit, setUnit] = useState<'V' | 'mV'>('V');
  const [focused, setFocused] = useState(false);
  const hasV = voltageV != null && Math.abs(voltageV) >= 1e-4;
  const [draft, setDraft] = useState<string>(() => (hasV ? String(voltageVToUnitValue(voltageV!, 'V')) : ''));

  useEffect(() => {
    if (!focused) setDraft(hasV ? String(voltageVToUnitValue(voltageV!, unit)) : '');
  }, [voltageV, unit, focused, hasV]);

  const commit = (raw: string, u: 'V' | 'mV' = unit) => {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '0' || trimmed === '无' || trimmed.toLowerCase() === 'off') {
      onChangeVoltage(null); setDraft(''); return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && Math.abs(parsed) >= 1e-4) {
      const clampedV = unitValueToVoltageV(parsed, u);
      onChangeVoltage(clampedV); setDraft(String(voltageVToUnitValue(clampedV, u)));
    } else {
      setDraft(hasV ? String(voltageVToUnitValue(voltageV!, u)) : '');
    }
  };

  const fmtPreset = (v: number) => unit === 'mV' ? `${v > 0 ? '+' : ''}${Math.round(v * 1000)} mV` : `${v > 0 ? '+' : ''}${v} V`;
  const meta = getVoltageStatusMeta(voltageV);
  const presets = [
    { v: null as number | null, name: '未通电', range: '无外加电压', ex: '', dot: 'text-slate-300' },
    { v: -3.0, name: '强还原阴极', range: fmtPreset(-3.0), ex: '活泼金属', dot: 'cb-tier-temp0' },
    { v: -1.5, name: '常规阴极', range: fmtPreset(-1.5), ex: '析氢/沉积', dot: 'cb-tier-temp1' },
    { v: -0.5, name: '弱还原阴极', range: fmtPreset(-0.5), ex: 'Fe³⁺/I₂还原', dot: 'cb-tier-temp2' },
    { v: 0.8, name: '弱氧化阳极', range: fmtPreset(0.8), ex: 'I⁻/Fe²⁺氧化', dot: 'cb-tier-temp4' },
    { v: 1.8, name: '常规电解', range: fmtPreset(1.8), ex: '电解水/析氯', dot: 'cb-tier-temp5' },
    { v: 3.0, name: '强氧化阳极', range: fmtPreset(3.0), ex: '过二硫酸/F₂', dot: 'cb-tier-temp6' },
  ];

  return (
    <div className="relative inline-flex items-center gap-1">
      <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 whitespace-nowrap">
        {nameDisplayLocale === 'en' ? 'Elec' : '通电'}
      </span>
      <input
        type="text" inputMode="decimal" placeholder={nameDisplayLocale === 'en' ? 'Off' : '无'} value={draft}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          const raw = e.target.value; setDraft(raw); const trimmed = raw.trim();
          if (trimmed === '' || trimmed === '0' || trimmed === '无' || trimmed.toLowerCase() === 'off') onChangeVoltage(null);
          else if (!['-', '+', '.', '-.', '+.'].includes(trimmed)) {
            const p = Number(trimmed); if (Number.isFinite(p) && Math.abs(p) >= 1e-4) onChangeVoltage(unitValueToVoltageV(p, unit));
          }
        }}
        onBlur={(e) => { setFocused(false); commit(e.target.value, unit); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { commit(draft, unit); (e.currentTarget as HTMLInputElement).blur(); }
          else if (e.key === 'Escape') { setDraft(hasV ? String(voltageVToUnitValue(voltageV!, unit)) : ''); (e.currentTarget as HTMLInputElement).blur(); }
        }}
        title="外加电压 / 电极电位（留空或 0 为未通电；负值为阴极还原，正值为阳极氧化/电解，支持 -10 至 +10 V）"
        className={`w-14 px-1.5 py-0.5 rounded bg-slate-950 border font-mono text-[calc(0.6875rem*var(--cb-text-scale))] focus:outline-none ${hasV ? 'cb-border-accent cb-text-accent focus:cb-border-accent' : 'border-slate-700 text-slate-400 focus:cb-border-accent'}`}
      />
      <button
        type="button" aria-label="切换电压单位" title="点击循环切换电压单位（V ↔ mV，自动换算数值）"
        onClick={() => { const nu: 'V' | 'mV' = unit === 'V' ? 'mV' : 'V'; setUnit(nu); setDraft(hasV ? String(voltageVToUnitValue(voltageV!, nu)) : ''); }}
        className="min-w-[26px] px-1 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-center whitespace-nowrap"
      >{unit}</button>
      <button
        type="button" onClick={onToggleOpen} aria-label="通电电压状态与预设"
        title={hasV ? `当前电位：${meta.label}（${voltageV! > 0 ? '+' : ''}${voltageV} V vs SHE）· 点击选择电压预设` : '当前状态：未通电 · 点击选择通电电压预设'}
        className={`inline-flex items-center justify-center w-6 h-6 rounded border transition-colors ${meta.tone}`}
      ><Zap className={`w-3.5 h-3.5 ${hasV ? '' : 'opacity-45'}`} /></button>
      {isOpen && (
        <div className="absolute top-full right-0 mt-1.5 z-50 w-max min-w-[244px] rounded-md border border-slate-700 bg-slate-900/95 shadow-xl p-1 text-left">
          <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 border-b border-slate-800">电压 / 电位 (vs SHE)</div>
          {presets.map((item) => (
            <button
              key={item.name} type="button"
              onClick={() => { onChangeVoltage(item.v); setDraft(item.v == null ? '' : String(voltageVToUnitValue(item.v, unit))); onClose(); }}
              className="w-full flex items-center justify-between gap-3 px-2 py-1 rounded hover:bg-slate-800 text-[11px]"
            >
              <span className={`font-semibold whitespace-nowrap shrink-0 ${item.dot}`}>{item.name}</span>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-slate-400 whitespace-nowrap">
                <span>{item.range}</span>
                {item.ex && <span className={`cb-keep-border px-1 py-0 border text-[9.5px] leading-tight whitespace-nowrap text-[var(--cb-ink-muted)] ${item.dot}-border`}>{item.ex}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
