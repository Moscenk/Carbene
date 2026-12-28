import React, { useMemo, useState } from 'react';
import {
  computeConditionSelectivityMapWasmSync,
  solveReactionKineticsOdeWasmSync,
  type WasmKineticsChannelInput,
} from '../kernel/chemCoreWasm';

export interface ReactionKineticsPanelProps {
  channels: WasmKineticsChannelInput[];
  defaultTempK: number;
  solventLabel?: string;
}

const CHANNEL_COLORS = [
  'var(--cb-sem-accent)',
  'var(--cb-sem-success)',
  'var(--cb-sem-kinetics)',
  'var(--cb-sem-warn)',
];

const REGIME_LABELS: Record<string, string> = {
  kinetic: '动力学控制',
  thermodynamic: '热力学控制',
  equilibrium: '可逆平衡',
  inert: '高能垒惰性',
};

const TIME_PRESETS = [
  { s: 60, label: '1 min' },
  { s: 600, label: '10 min' },
  { s: 3600, label: '1 h' },
  { s: 86400, label: '24 h' },
];

const MAP_TEMPS_K = [230, 273.15, 298.15, 340, 390];
const MAP_TIMES_S = [10, 60, 600, 3600, 86400];
const MAP_TIME_LABELS = ['10s', '1m', '10m', '1h', '24h'];

function formatHalfLife(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '∞';
  if (sec < 1e-3) return `${(sec * 1e6).toFixed(1)} μs`;
  if (sec < 1) return `${(sec * 1e3).toFixed(1)} ms`;
  if (sec < 120) return `${sec.toFixed(1)} s`;
  if (sec < 7200) return `${(sec / 60).toFixed(1)} min`;
  if (sec < 172800) return `${(sec / 3600).toFixed(1)} h`;
  if (sec < 3.15e8) return `${(sec / 86400).toFixed(1)} d`;
  return '> 10 yr';
}

export const ReactionKineticsPanel: React.FC<ReactionKineticsPanelProps> = ({
  channels,
  defaultTempK,
  solventLabel,
}) => {
  const [subView, setSubView] = useState<'ode' | 'map'>('ode');
  const [tempK, setTempK] = useState<number>(defaultTempK || 298.15);
  const [durationS, setDurationS] = useState<number>(3600);

  const ode = useMemo(() => {
    if (channels.length === 0) return null;
    return solveReactionKineticsOdeWasmSync({
      channels,
      tempK,
      durationS,
      initialConcM: 1.0,
      steps: 48,
    });
  }, [channels, tempK, durationS]);

  const condMap = useMemo(() => {
    if (subView !== 'map' || channels.length === 0) return null;
    return computeConditionSelectivityMapWasmSync({
      channels,
      tempsK: MAP_TEMPS_K,
      timesS: MAP_TIMES_S,
    });
  }, [subView, channels]);

  if (channels.length === 0) {
    return null;
  }

  return (
    <div
      style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
      className="pt-1.5 mt-1.5 border-t rounded-md p-2 space-y-2 text-[calc(0.625rem*var(--cb-text-scale))]"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="font-semibold text-[var(--cb-ink)]">
          刚性动力学 ODE{solventLabel ? ` · ${solventLabel}` : ''}
        </span>
        <div className="cb-seg-group flex">
          <button
            type="button"
            onClick={() => setSubView('ode')}
            className={`px-1.5 py-0.5 ${subView === 'ode' ? 'cb-seg-active' : 'cb-seg-item'}`}
          >
            动力学曲线 (ODE)
          </button>
          <button
            type="button"
            onClick={() => setSubView('map')}
            className={`px-1.5 py-0.5 ${subView === 'map' ? 'cb-seg-active' : 'cb-seg-item'}`}
          >
            温度×时间图谱
          </button>
        </div>
      </div>

      {subView === 'ode' && ode && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap font-mono">
            <div className="flex items-center gap-1">
              <span className="text-[var(--cb-ink-muted)]">T = {tempK.toFixed(0)} K</span>
              <button
                type="button"
                onClick={() => setTempK((t) => Math.max(150, Math.round(t - 50)))}
                className="cb-btn-secondary px-1 py-0.5 rounded"
              >
                -50 K
              </button>
              <button
                type="button"
                onClick={() => setTempK(298.15)}
                className="cb-btn-secondary px-1 py-0.5 rounded"
              >
                室温
              </button>
              <button
                type="button"
                onClick={() => setTempK((t) => Math.min(900, Math.round(t + 50)))}
                className="cb-btn-secondary px-1 py-0.5 rounded"
              >
                +50 K
              </button>
            </div>
            <div className="flex items-center gap-1">
              {TIME_PRESETS.map((p) => (
                <button
                  key={p.s}
                  type="button"
                  onClick={() => setDurationS(p.s)}
                  className={`px-1.5 py-0.5 rounded border ${
                    durationS === p.s ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1 font-mono">
            <div
              style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
              className="p-1 rounded border"
            >
              <div className="text-[var(--cb-ink-muted)]">转化率</div>
              <div className="cb-text-success font-semibold">{ode.conversionPct.toFixed(1)}%</div>
            </div>
            <div
              style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
              className="p-1 rounded border"
            >
              <div className="text-[var(--cb-ink-muted)]">半衰期 t₁/₂</div>
              <div className="cb-text-accent font-semibold truncate">{formatHalfLife(ode.halfLifeS)}</div>
            </div>
            <div
              style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
              className="p-1 rounded border"
            >
              <div className="text-[var(--cb-ink-muted)]">控速态</div>
              <div className="cb-text-kinetics font-semibold font-sans truncate">
                {REGIME_LABELS[ode.regime] ?? ode.regime}
              </div>
            </div>
            <div
              style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
              className="p-1 rounded border"
            >
              <div className="text-[var(--cb-ink-muted)]">守恒误差</div>
              <div className="text-[var(--cb-ink)] font-semibold truncate">
                {ode.massBalanceError < 1e-10 ? '< 1e-10' : ode.massBalanceError.toExponential(1)}
              </div>
            </div>
          </div>

          {(() => {
            const w = 300;
            const h = 96;
            const padL = 26;
            const padR = 10;
            const padT = 10;
            const padB = 18;
            const pw = w - padL - padR;
            const ph = h - padT - padB;
            const nPts = ode.timesS.length;
            const xAt = (idx: number) => padL + (nPts > 1 ? (idx / (nPts - 1)) * pw : 0);
            const yAt = (c: number) => padT + ph - Math.max(0, Math.min(1, c)) * ph;

            const rPath = ode.reactantCurve
              .map((c, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(c).toFixed(1)}`)
              .join(' ');

            return (
              <svg
                viewBox={`0 0 ${w} ${h}`}
                className="w-full h-24 overflow-visible"
                role="img"
                aria-label="刚性 ODE 反应物与产物浓度曲线"
              >
                <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke="var(--cb-border)" strokeWidth="1" />
                <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT + ph} stroke="var(--cb-border)" strokeWidth="1" />
                <line x1={padL} y1={padT + ph / 2} x2={padL + pw} y2={padT + ph / 2} stroke="var(--cb-border)" strokeDasharray="3 3" strokeOpacity="0.5" />
                <path
                  d={rPath}
                  fill="none"
                  stroke="var(--cb-ink-muted)"
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                />
                {ode.productCurves.slice(0, 4).map((pc, pi) => {
                  const pPath = pc.concentrationsM
                    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(c).toFixed(1)}`)
                    .join(' ');
                  return (
                    <path
                      key={pc.id}
                      d={pPath}
                      fill="none"
                      stroke={CHANNEL_COLORS[pi % CHANNEL_COLORS.length]}
                      strokeWidth="1.8"
                    />
                  );
                })}
                <text x={padL - 4} y={padT + 4} textAnchor="end" fontSize="8" fill="var(--cb-ink-muted)">1.0</text>
                <text x={padL - 4} y={padT + ph} textAnchor="end" fontSize="8" fill="var(--cb-ink-muted)">0</text>
                <text x={padL} y={h - 4} fontSize="8" fill="var(--cb-ink-muted)">0</text>
                <text x={padL + pw} y={h - 4} textAnchor="end" fontSize="8" fill="var(--cb-ink-muted)">
                  {TIME_PRESETS.find((t) => t.s === durationS)?.label ?? `${durationS}s`}
                </text>
              </svg>
            );
          })()}

          <div className="flex flex-wrap gap-1.5 font-mono">
            <span className="inline-flex items-center gap-1 text-[var(--cb-ink-muted)]">
              <span
                style={{ borderColor: 'var(--cb-ink-muted)' }}
                className="w-3 border-t border-dashed inline-block"
              />
              反应物 {(100 - ode.conversionPct).toFixed(1)}%
            </span>
            {ode.productCurves.slice(0, 4).map((pc, pi) => (
              <span key={pc.id} className="inline-flex items-center gap-1 text-[var(--cb-ink)]">
                <span
                  style={{ backgroundColor: CHANNEL_COLORS[pi % CHANNEL_COLORS.length] }}
                  className="w-2.5 h-1 rounded inline-block"
                />
                {pc.label}: {pc.finalYieldPct.toFixed(1)}%
              </span>
            ))}
          </div>
        </div>
      )}

      {subView === 'map' && condMap && (
        <div className="space-y-1.5">
          <div className="overflow-x-auto">
            <div className="grid grid-cols-6 gap-1 min-w-[260px] font-mono text-center">
              <div className="text-[var(--cb-ink-muted)] self-center">T \ t</div>
              {MAP_TIME_LABELS.map((tl) => (
                <div key={tl} className="text-[var(--cb-ink-muted)] py-0.5">{tl}</div>
              ))}
              {condMap.tempsK.map((tk, ri) => (
                <React.Fragment key={`row-${tk}`}>
                  <div className="text-[var(--cb-ink-muted)] self-center">{Math.round(tk)}K</div>
                  {condMap.timesS.map((ts, ci) => {
                    const domIdx = condMap.dominantIndices[ri]?.[ci] ?? 0;
                    const yld = condMap.majorYieldPct[ri]?.[ci] ?? 0;
                    const conv = condMap.conversionPct[ri]?.[ci] ?? 0;
                    const label = condMap.channelLabels[domIdx] ?? '?';
                    const bg = CHANNEL_COLORS[domIdx % CHANNEL_COLORS.length];
                    const opacity = Math.max(0.18, Math.min(0.88, yld / 100));
                    return (
                      <div
                        key={`cell-${tk}-${ts}`}
                        style={{
                          borderColor: 'var(--cb-border)',
                          backgroundColor: bg,
                          opacity,
                        }}
                        className="rounded border py-1 text-[var(--cb-ink)] font-semibold"
                        title={`${Math.round(tk)} K · ${MAP_TIME_LABELS[ci]} | 主产物: ${label} | 收率 ${yld.toFixed(1)}% | 转化 ${conv.toFixed(1)}%`}
                      >
                        {yld.toFixed(0)}%
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 font-mono text-[var(--cb-ink-muted)]">
            {condMap.channelLabels.map((lbl, idx) => (
              <span key={`leg-${lbl}-${idx}`} className="inline-flex items-center gap-1">
                <span
                  style={{ backgroundColor: CHANNEL_COLORS[idx % CHANNEL_COLORS.length] }}
                  className="w-2.5 h-2.5 rounded-sm inline-block"
                />
                {lbl}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
