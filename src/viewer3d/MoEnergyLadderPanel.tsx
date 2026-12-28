import React, { useMemo, useState } from 'react';
import { Layers, Orbit } from 'lucide-react';
import type { ChemGraph } from '../kernel/types';
import { elementByNum } from '../kernel/localKernel';
import type { WasmMoLevelSummary } from '../kernel/chemCoreWasm';
import type { OrbitalOverlay3D } from '../store/useWorkspaceStore';
import { solveEhtOrbitalsFor3D } from './orbitalVolumetric';

export interface MoEnergyLadderPanelProps {
  graph: ChemGraph;
  sdf3d?: string | null;
  orbitalOverlay3D: OrbitalOverlay3D;
  selectedMoIndex3D: number | null;
  show2dFmoOverlay: boolean;
  onSelectOrbital: (mode: OrbitalOverlay3D, index: number | null) => void;
  onToggle2dFmo: () => void;
}

function getFrontierTag(index: number, homoIdx: number | null, lumoIdx: number | null): string | null {
  if (homoIdx !== null) {
    if (index === homoIdx) return 'HOMO';
    if (index < homoIdx && homoIdx - index <= 3) return `HOMO-${homoIdx - index}`;
  }
  if (lumoIdx !== null) {
    if (index === lumoIdx) return 'LUMO';
    if (index > lumoIdx && index - lumoIdx <= 3) return `LUMO+${index - lumoIdx}`;
  }
  return null;
}

interface DegenerateGroup {
  energyEv: number;
  levels: WasmMoLevelSummary[];
}

function groupDegenerateLevels(levelsAsc: WasmMoLevelSummary[], tolEv = 0.12): DegenerateGroup[] {
  const groups: DegenerateGroup[] = [];
  for (const lv of levelsAsc) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(lv.energyEv - last.energyEv) < tolEv) {
      last.levels.push(lv);
      last.energyEv = last.levels.reduce((s, x) => s + x.energyEv, 0) / last.levels.length;
    } else {
      groups.push({ energyEv: lv.energyEv, levels: [lv] });
    }
  }
  return groups;
}

export const MoEnergyLadderPanel: React.FC<MoEnergyLadderPanelProps> = ({
  graph,
  sdf3d,
  orbitalOverlay3D,
  selectedMoIndex3D,
  show2dFmoOverlay,
  onSelectOrbital,
  onToggle2dFmo,
}) => {
  const [viewMode, setViewMode] = useState<'diagram' | 'list'>('diagram');
  const [showAllLevels, setShowAllLevels] = useState(false);

  const report = useMemo(() => solveEhtOrbitalsFor3D(graph, sdf3d), [graph, sdf3d]);

  const activeIdx = useMemo(() => {
    if (!report || orbitalOverlay3D === 'none') return null;
    if (
      typeof selectedMoIndex3D === 'number' &&
      selectedMoIndex3D >= 0 &&
      selectedMoIndex3D < report.levels.length
    ) {
      return selectedMoIndex3D;
    }
    return orbitalOverlay3D === 'lumo' ? report.lumoIndex : report.homoIndex;
  }, [report, orbitalOverlay3D, selectedMoIndex3D]);

  const frontierLevelsAsc = useMemo(() => {
    if (!report) return [];
    const total = report.levels.length;
    if (total <= 8) return report.levels;
    const anchor = report.homoIndex ?? Math.floor(total / 2);
    const lo = Math.max(0, anchor - 3);
    const hi = Math.min(total - 1, anchor + 4);
    return report.levels.slice(lo, hi + 1);
  }, [report]);

  const visibleLevelsDesc = useMemo(() => {
    if (!report) return [];
    if (showAllLevels || report.levels.length <= 8) {
      return [...report.levels].reverse();
    }
    return [...frontierLevelsAsc].reverse();
  }, [report, showAllLevels, frontierLevelsAsc]);

  if (!report || report.levels.length === 0) {
    return (
      <div
        style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
        className="px-2.5 py-2 border-b text-[calc(0.625rem*var(--cb-text-scale))] text-[var(--cb-ink-muted)] shrink-0"
      >
        正在等待纯 Rust EHT 分子轨道内核就绪或当前结构不含价电子轨道。
      </div>
    );
  }

  const gapEv = report.homoLumoGapEv;
  const gapKj = gapEv !== null ? gapEv * 96.485 : null;

  return (
    <div
      style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
      className="border-b px-2.5 py-2 space-y-1.5 text-[calc(0.625rem*var(--cb-text-scale))] shrink-0"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex items-center gap-1 font-semibold text-[var(--cb-ink)] min-w-0">
          <Orbit className="w-3.5 h-3.5 cb-text-accent shrink-0" />
          <span className="truncate">EHT 分子轨道能级图</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <div className="cb-seg-group flex">
            <button
              type="button"
              onClick={() => setViewMode('diagram')}
              className={`px-1.5 py-0.5 ${viewMode === 'diagram' ? 'cb-seg-active' : 'cb-seg-item'}`}
            >
              能级图
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-1.5 py-0.5 ${viewMode === 'list' ? 'cb-seg-active' : 'cb-seg-item'}`}
            >
              列表
            </button>
          </div>
          <button
            type="button"
            onClick={onToggle2dFmo}
            className={`px-1.5 py-0.5 rounded border inline-flex items-center gap-1 transition-colors ${
              show2dFmoOverlay ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
            }`}
            title="在 2D 分子画布上叠加当前轨道正/负相位瓣"
          >
            <Layers className="w-2.5 h-2.5" />
            2D 相位瓣
          </button>
        </div>
      </div>

      {/* Summary metrics + quick HOMO/LUMO */}
      <div className="grid grid-cols-4 gap-1 font-mono">
        <div
          style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
          className="px-1.5 py-1 rounded border"
        >
          <div className="text-[var(--cb-ink-muted)]">HOMO</div>
          <div className="cb-text-accent font-semibold">
            {report.homoEnergyEv !== null ? `${report.homoEnergyEv.toFixed(2)} eV` : '—'}
          </div>
        </div>
        <div
          style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
          className="px-1.5 py-1 rounded border"
        >
          <div className="text-[var(--cb-ink-muted)]">LUMO</div>
          <div className="cb-text-kinetics font-semibold">
            {report.lumoEnergyEv !== null ? `${report.lumoEnergyEv.toFixed(2)} eV` : '—'}
          </div>
        </div>
        <div
          style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
          className="px-1.5 py-1 rounded border"
        >
          <div className="text-[var(--cb-ink-muted)]">能隙 ΔE</div>
          <div className="cb-text-success font-semibold truncate">
            {gapEv !== null ? `${gapEv.toFixed(2)} eV` : '—'}
          </div>
        </div>
        <div
          style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
          className="px-1.5 py-1 rounded border flex items-center justify-center gap-0.5"
        >
          {(['none', 'homo', 'lumo'] as const).map((m) => {
            const active =
              m === 'none'
                ? orbitalOverlay3D === 'none'
                : orbitalOverlay3D === m && selectedMoIndex3D === null;
            return (
              <button
                key={m}
                type="button"
                onClick={() => onSelectOrbital(m, null)}
                className={`px-1 py-0.5 rounded font-mono border text-[9px] transition-colors ${
                  active ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                }`}
              >
                {m === 'none' ? '关' : m === 'homo' ? 'H' : 'L'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Textbook SVG MO Energy Diagram */}
      {viewMode === 'diagram' && (() => {
        const groups = groupDegenerateLevels(frontierLevelsAsc);
        const minE = Math.min(...groups.map((g) => g.energyEv)) - 1.2;
        const maxE = Math.max(...groups.map((g) => g.energyEv)) + 1.2;
        const span = Math.max(2.0, maxE - minE);
        const w = 320;
        const h = 216;
        const padL = 44;
        const padR = 72;
        const padT = 16;
        const padB = 18;
        const plotW = w - padL - padR;
        const plotH = h - padT - padB;
        const yOf = (e: number) => padT + ((maxE - e) / span) * plotH;

        const yHomo = report.homoEnergyEv !== null ? yOf(report.homoEnergyEv) : null;
        const yLumo = report.lumoEnergyEv !== null ? yOf(report.lumoEnergyEv) : null;
        const ticks: number[] = [];
        const step = span > 18 ? 5 : span > 8 ? 2 : 1;
        for (let t = Math.ceil(minE / step) * step; t <= maxE; t += step) {
          ticks.push(t);
        }

        return (
          <div
            style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
            className="rounded border p-1"
          >
            <svg
              viewBox={`0 0 ${w} ${h}`}
              className="w-full h-52 overflow-visible"
              role="img"
              aria-label="教科书分子轨道能级图"
            >
              {/* Energy Axis */}
              <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="var(--cb-border)" strokeWidth="1.2" />
              <text x={padL - 4} y={padT - 5} textAnchor="end" fontSize="8" fill="var(--cb-ink-muted)" fontFamily="monospace">
                E / eV
              </text>
              {ticks.map((t) => {
                const y = yOf(t);
                return (
                  <g key={`tk-${t}`}>
                    <line x1={padL - 3} y1={y} x2={padL} y2={y} stroke="var(--cb-ink-muted)" strokeWidth="1" />
                    <line x1={padL} y1={y} x2={padL + plotW} y2={y} stroke="var(--cb-border)" strokeWidth="0.6" strokeDasharray="2 3" strokeOpacity="0.45" />
                    <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="8" fill="var(--cb-ink-muted)" fontFamily="monospace">
                      {t}
                    </text>
                  </g>
                );
              })}

              {/* HOMO-LUMO midpoint dashed separator & right ΔE bracket */}
              {yHomo !== null && yLumo !== null && (
                <g>
                  <line
                    x1={padL}
                    y1={(yHomo + yLumo) / 2}
                    x2={padL + plotW}
                    y2={(yHomo + yLumo) / 2}
                    stroke="var(--cb-ink-muted)"
                    strokeWidth="0.8"
                    strokeDasharray="4 3"
                    strokeOpacity="0.65"
                  />
                  <line x1={padL + plotW + 10} y1={yLumo} x2={padL + plotW + 18} y2={yLumo} stroke="var(--cb-sem-success)" strokeWidth="1" />
                  <line x1={padL + plotW + 10} y1={yHomo} x2={padL + plotW + 18} y2={yHomo} stroke="var(--cb-sem-success)" strokeWidth="1" />
                  <line x1={padL + plotW + 14} y1={yLumo} x2={padL + plotW + 14} y2={yHomo} stroke="var(--cb-sem-success)" strokeWidth="1.2" />
                  <text
                    x={padL + plotW + 20}
                    y={(yHomo + yLumo) / 2 - 2}
                    fontSize="8"
                    fontWeight="600"
                    fill="var(--cb-sem-success)"
                    fontFamily="monospace"
                  >
                    ΔE {gapEv?.toFixed(2)} eV
                  </text>
                  {gapKj !== null && (
                    <text
                      x={padL + plotW + 20}
                      y={(yHomo + yLumo) / 2 + 8}
                      fontSize="7"
                      fill="var(--cb-ink-muted)"
                      fontFamily="monospace"
                    >
                      {gapKj.toFixed(0)} kJ/mol
                    </text>
                  )}
                </g>
              )}

              {/* Degenerate horizontal MO bars with spin arrows */}
              {groups.map((grp, gi) => {
                const y = yOf(grp.energyEv);
                const k = grp.levels.length;
                const gapX = 8;
                const barW = Math.min(84, (plotW - 18 - (k - 1) * gapX) / k);
                const totalW = k * barW + (k - 1) * gapX;
                const startX = padL + (plotW - totalW) / 2;

                return (
                  <g key={`mg-${gi}`}>
                    {grp.levels.map((lv, li) => {
                      const x1 = startX + li * (barW + gapX);
                      const x2 = x1 + barW;
                      const cx = (x1 + x2) / 2;
                      const isSel = activeIdx === lv.index;
                      const isLumoSide = report.lumoIndex !== null && lv.index >= report.lumoIndex;
                      const tag = getFrontierTag(lv.index, report.homoIndex, report.lumoIndex);
                      const strokeCol = isLumoSide ? 'var(--cb-sem-kinetics)' : 'var(--cb-sem-accent)';
                      const topContribs = [...lv.atomContribs]
                        .sort((a, b) => b.weight - a.weight)
                        .slice(0, 2)
                        .map((c) => `${elementByNum(c.atomicNum).symbol}#${c.atomId} ${Math.round(c.weight * 100)}%`)
                        .join(' · ');

                      return (
                        <g
                          key={`bar-${lv.index}`}
                          className="cursor-pointer"
                          onClick={() => onSelectOrbital(isLumoSide ? 'lumo' : 'homo', lv.index)}
                        >
                          <title>{`MO #${lv.index + 1}${tag ? ` (${tag})` : ''} · ${lv.character} · ${lv.energyEv.toFixed(2)} eV\n${topContribs}`}</title>
                          {/* Larger hit area */}
                          <rect x={x1 - 2} y={y - 9} width={barW + 4} height={18} fill="transparent" />
                          {isSel && (
                            <rect
                              x={x1 - 3}
                              y={y - 5}
                              width={barW + 6}
                              height={10}
                              rx={3}
                              fill={strokeCol}
                              fillOpacity={0.22}
                              stroke={strokeCol}
                              strokeWidth={1}
                            />
                          )}
                          <line
                            x1={x1}
                            y1={y}
                            x2={x2}
                            y2={y}
                            stroke={strokeCol}
                            strokeWidth={isSel ? 3 : 2}
                            strokeLinecap="round"
                          />
                          {/* Textbook spin arrows ↑↓ / ↑ */}
                          {lv.occupancy >= 1 && (
                            <line
                              x1={lv.occupancy === 2 ? cx - 3 : cx}
                              y1={y + 6}
                              x2={lv.occupancy === 2 ? cx - 3 : cx}
                              y2={y - 6}
                              stroke="var(--cb-ink)"
                              strokeWidth="1.2"
                            />
                          )}
                          {lv.occupancy >= 1 && (
                            <polyline
                              points={`${(lv.occupancy === 2 ? cx - 3 : cx) - 2},${y - 3} ${lv.occupancy === 2 ? cx - 3 : cx},${y - 6} ${(lv.occupancy === 2 ? cx - 3 : cx) + 2},${y - 3}`}
                              fill="none"
                              stroke="var(--cb-ink)"
                              strokeWidth="1.1"
                            />
                          )}
                          {lv.occupancy === 2 && (
                            <>
                              <line x1={cx + 3} y1={y - 6} x2={cx + 3} y2={y + 6} stroke="var(--cb-ink)" strokeWidth="1.2" />
                              <polyline
                                points={`${cx + 1},${y + 3} ${cx + 3},${y + 6} ${cx + 5},${y + 3}`}
                                fill="none"
                                stroke="var(--cb-ink)"
                                strokeWidth="1.1"
                              />
                            </>
                          )}
                          {/* Tag label */}
                          {(li === k - 1 || isSel) && (tag === 'HOMO' || tag === 'LUMO' || isSel) && (
                            <text
                              x={x2 + 4}
                              y={y + 3}
                              fontSize="7"
                              fontWeight="600"
                              fill={strokeCol}
                              fontFamily="monospace"
                            >
                              {tag ?? `#${lv.index + 1}`}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </svg>
            <div className="px-1 pt-0.5 flex items-center justify-between text-[9px] text-[var(--cb-ink-muted)] font-mono">
              <span>点击任意横线渲染 3D 等值面并同步 2D 相位瓣</span>
              <span>
                {report.sccConverged ? `SCC(${report.sccIterations ?? 1}) · ` : ''}
                {report.hasDOrbitals ? 's/p/d · ' : ''}
                基组 {report.basisSize} / {report.totalElectrons}e⁻
              </span>
            </div>
            {(report.wibergBondOrders && report.wibergBondOrders.length > 0) ||
            typeof report.estimatedE0OxV === 'number' ? (
              <div
                style={{ borderColor: 'var(--cb-border)' }}
                className="mt-1 pt-1 border-t px-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] font-mono text-[var(--cb-ink-muted)]"
              >
                {typeof report.estimatedE0OxV === 'number' && (
                  <span>SET E°ox≈{report.estimatedE0OxV >= 0 ? '+' : ''}{report.estimatedE0OxV.toFixed(2)}V</span>
                )}
                {typeof report.estimatedE0RedV === 'number' && (
                  <span>E°red≈{report.estimatedE0RedV >= 0 ? '+' : ''}{report.estimatedE0RedV.toFixed(2)}V</span>
                )}
                {report.wibergBondOrders &&
                  report.wibergBondOrders.slice(0, 3).map((wb) => (
                    <span key={`wb-${wb.atomA}-${wb.atomB}`} className="cb-text-accent">
                      W({wb.atomA}-{wb.atomB})={wb.order.toFixed(2)}
                    </span>
                  ))}
              </div>
            ) : null}
          </div>
        );
      })()}

      {/* Scrollable List Mode */}
      {viewMode === 'list' && (
        <div className="space-y-1">
          {report.levels.length > 8 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowAllLevels((v) => !v)}
                className="cb-text-accent hover:underline"
              >
                {showAllLevels ? '仅看前线轨道' : `展开全部 (${report.levels.length})`}
              </button>
            </div>
          )}
          <div className="max-h-44 overflow-y-auto space-y-0.5 pr-0.5">
            {visibleLevelsDesc.map((lv) => {
              const isSelected = activeIdx === lv.index;
              const tag = getFrontierTag(lv.index, report.homoIndex, report.lumoIndex);
              const isLumoSide = report.lumoIndex !== null && lv.index >= report.lumoIndex;
              const topContribs = [...lv.atomContribs]
                .sort((a, b) => b.weight - a.weight)
                .slice(0, 2)
                .map((c) => `${elementByNum(c.atomicNum).symbol}#${c.atomId} ${Math.round(c.weight * 100)}%`)
                .join(' · ');
              return (
                <button
                  key={`mo-lv-${lv.index}`}
                  type="button"
                  onClick={() => onSelectOrbital(isLumoSide ? 'lumo' : 'homo', lv.index)}
                  style={
                    isSelected
                      ? undefined
                      : { backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }
                  }
                  className={`w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded border font-mono text-left transition-colors ${
                    isSelected ? 'cb-block-active font-semibold' : 'hover:opacity-90 text-[var(--cb-ink)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1 min-w-0 shrink-0">
                    <span className={isSelected ? '' : 'text-[var(--cb-ink-muted)]'}>#{lv.index + 1}</span>
                    {tag && (
                      <span className={tag === 'HOMO' ? 'cb-text-accent font-semibold' : tag === 'LUMO' ? 'cb-text-kinetics font-semibold' : ''}>
                        {tag}
                      </span>
                    )}
                    <span style={{ borderColor: 'var(--cb-border)' }} className="px-1 rounded border text-[var(--cb-ink-muted)] font-sans">
                      {lv.character}
                    </span>
                  </span>
                  <span className="truncate text-[var(--cb-ink-muted)] font-sans text-[10px]">{topContribs}</span>
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    <span>{lv.energyEv.toFixed(2)} eV</span>
                    <span className="cb-text-warn w-4 text-center">
                      {lv.occupancy === 2 ? '↑↓' : lv.occupancy === 1 ? '↑' : '—'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
