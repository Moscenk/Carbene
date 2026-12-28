import React, { useMemo } from 'react';
import { analyzeBimolecularFmoWasmSync } from '../kernel/chemCoreWasm';
import { elementByNum } from '../kernel/localKernel';
import type { ChemGraph } from '../kernel/types';

export interface ReactionFmoDiagramProps {
  reactantA: { title: string; graph: ChemGraph };
  reactantB: { title: string; graph: ChemGraph };
}

export const ReactionFmoDiagram: React.FC<ReactionFmoDiagramProps> = ({
  reactantA,
  reactantB,
}) => {
  const report = useMemo(
    () => analyzeBimolecularFmoWasmSync(reactantA.graph, reactantB.graph),
    [reactantA.graph, reactantB.graph]
  );

  if (!report) {
    return (
      <div
        style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
        className="mt-1.5 p-2 rounded-md border text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)]"
      >
        当前双组分暂无法求解 EHT 前线轨道相互作用。
      </div>
    );
  }

  const vals = [
    report.reactantAHomoEv,
    report.reactantALumoEv,
    report.reactantBHomoEv,
    report.reactantBLumoEv,
  ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  if (vals.length < 2) {
    return null;
  }

  const minE = Math.min(...vals) - 2.0;
  const maxE = Math.max(...vals) + 2.0;
  const span = Math.max(4.0, maxE - minE);
  const w = 320;
  const h = 158;
  const padT = 20;
  const padB = 22;
  const plotH = h - padT - padB;
  const yOf = (e: number) => padT + ((maxE - e) / span) * plotH;

  const ax1 = 22;
  const ax2 = 96;
  const bx1 = 224;
  const bx2 = 298;

  const abDom = report.dominantDirection === 'A_to_B' || report.dominantDirection === 'ambiphilic';
  const baDom = report.dominantDirection === 'B_to_A' || report.dominantDirection === 'ambiphilic';
  const domColor =
    report.interactionRegime === 'set_oxidation'
      ? 'var(--cb-sem-warn)'
      : 'var(--cb-sem-accent)';

  const renderLevel = (
    x1: number,
    x2: number,
    energy: number | null,
    label: string,
    occupied: boolean
  ) => {
    if (energy === null) return null;
    const y = yOf(energy);
    const cx = (x1 + x2) / 2;
    const col = occupied ? 'var(--cb-sem-accent)' : 'var(--cb-sem-kinetics)';
    return (
      <g>
        <line x1={x1} y1={y} x2={x2} y2={y} stroke={col} strokeWidth="2.4" strokeLinecap="round" />
        {occupied && (
          <g>
            <line x1={cx - 3} y1={y + 6} x2={cx - 3} y2={y - 6} stroke="var(--cb-ink)" strokeWidth="1.2" />
            <polyline points={`${cx - 5},${y - 3} ${cx - 3},${y - 6} ${cx - 1},${y - 3}`} fill="none" stroke="var(--cb-ink)" strokeWidth="1.1" />
            <line x1={cx + 3} y1={y - 6} x2={cx + 3} y2={y + 6} stroke="var(--cb-ink)" strokeWidth="1.2" />
            <polyline points={`${cx + 1},${y + 3} ${cx + 3},${y + 6} ${cx + 5},${y + 3}`} fill="none" stroke="var(--cb-ink)" strokeWidth="1.1" />
          </g>
        )}
        <text
          x={cx}
          y={occupied ? y + 15 : y - 6}
          textAnchor="middle"
          fontSize="7.5"
          fontFamily="monospace"
          fill={col}
        >
          {label} {energy.toFixed(2)} eV
        </text>
      </g>
    );
  };

  return (
    <div
      style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
      className="pt-1.5 mt-1.5 border rounded-md p-2 space-y-1.5 text-[calc(0.625rem*var(--cb-text-scale))]"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="font-semibold text-[var(--cb-ink)]">
          双分子前线轨道 (FMO) 相互作用图
        </span>
        <span className="font-mono cb-text-accent">{report.summaryZh}</span>
      </div>

      <div
        style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
        className="rounded border p-1"
      >
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36 overflow-visible" role="img" aria-label="双分子 FMO 相互作用能级图">
          {/* Column titles */}
          <text x={(ax1 + ax2) / 2} y="12" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="var(--cb-ink)">
            {reactantA.title.slice(0, 10)}
          </text>
          <text x={(bx1 + bx2) / 2} y="12" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="var(--cb-ink)">
            {reactantB.title.slice(0, 10)}
          </text>

          {/* Interaction arrows */}
          {report.reactantAHomoEv !== null && report.reactantBLumoEv !== null && (
            <g>
              <line
                x1={ax2 + 3}
                y1={yOf(report.reactantAHomoEv)}
                x2={bx1 - 3}
                y2={yOf(report.reactantBLumoEv)}
                stroke={abDom ? domColor : 'var(--cb-ink-muted)'}
                strokeWidth={abDom ? 2 : 1}
                strokeDasharray="4 3"
                strokeOpacity={abDom ? 0.95 : 0.45}
              />
              {report.gapAToBEv !== null && (
                <text
                  x="160"
                  y={(yOf(report.reactantAHomoEv) + yOf(report.reactantBLumoEv)) / 2 - 4}
                  textAnchor="middle"
                  fontSize="7.5"
                  fontWeight={abDom ? '700' : '400'}
                  fill={abDom ? domColor : 'var(--cb-ink-muted)'}
                  fontFamily="monospace"
                >
                  A→B ΔE={report.gapAToBEv.toFixed(2)} eV
                </text>
              )}
            </g>
          )}
          {report.reactantBHomoEv !== null && report.reactantALumoEv !== null && (
            <g>
              <line
                x1={bx1 - 3}
                y1={yOf(report.reactantBHomoEv)}
                x2={ax2 + 3}
                y2={yOf(report.reactantALumoEv)}
                stroke={baDom ? domColor : 'var(--cb-ink-muted)'}
                strokeWidth={baDom ? 2 : 1}
                strokeDasharray="4 3"
                strokeOpacity={baDom ? 0.95 : 0.45}
              />
              {report.gapBToAEv !== null && (
                <text
                  x="160"
                  y={(yOf(report.reactantBHomoEv) + yOf(report.reactantALumoEv)) / 2 + 10}
                  textAnchor="middle"
                  fontSize="7.5"
                  fontWeight={baDom ? '700' : '400'}
                  fill={baDom ? domColor : 'var(--cb-ink-muted)'}
                  fontFamily="monospace"
                >
                  B→A ΔE={report.gapBToAEv.toFixed(2)} eV
                </text>
              )}
            </g>
          )}

          {/* Orbital bars */}
          {renderLevel(ax1, ax2, report.reactantALumoEv, 'LUMO', false)}
          {renderLevel(ax1, ax2, report.reactantAHomoEv, 'HOMO', true)}
          {renderLevel(bx1, bx2, report.reactantBLumoEv, 'LUMO', false)}
          {renderLevel(bx1, bx2, report.reactantBHomoEv, 'HOMO', true)}
        </svg>
      </div>

      {/* Top Frontier Reactive Sites */}
      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
        {report.donorTopSites.length > 0 && (
          <span className="text-[var(--cb-ink-muted)]">
            给体 HOMO 位点：
            <strong className="cb-text-accent ml-1">
              {report.donorTopSites
                .map((s) => `${elementByNum(s.atomicNum).symbol}#${s.atomId} ${(s.weight * 100).toFixed(0)}%`)
                .join(' · ')}
            </strong>
          </span>
        )}
        {report.acceptorTopSites.length > 0 && (
          <span className="text-[var(--cb-ink-muted)]">
            受体 LUMO 位点：
            <strong className="cb-text-kinetics ml-1">
              {report.acceptorTopSites
                .map((s) => `${elementByNum(s.atomicNum).symbol}#${s.atomId} ${(s.weight * 100).toFixed(0)}%`)
                .join(' · ')}
            </strong>
          </span>
        )}
      </div>
    </div>
  );
};
