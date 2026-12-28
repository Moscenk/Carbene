import React, { useMemo, useState } from 'react';
import { Layers, Orbit } from 'lucide-react';
import type { ChemGraph } from '../kernel/types';
import { elementByNum } from '../kernel/localKernel';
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

export const MoEnergyLadderPanel: React.FC<MoEnergyLadderPanelProps> = ({
  graph,
  sdf3d,
  orbitalOverlay3D,
  selectedMoIndex3D,
  show2dFmoOverlay,
  onSelectOrbital,
  onToggle2dFmo,
}) => {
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

  const visibleLevels = useMemo(() => {
    if (!report) return [];
    const total = report.levels.length;
    if (showAllLevels || total <= 8) {
      return [...report.levels].reverse();
    }
    const anchor = report.homoIndex ?? Math.floor(total / 2);
    const lo = Math.max(0, anchor - 3);
    const hi = Math.min(total - 1, anchor + 4);
    return report.levels.slice(lo, hi + 1).reverse();
  }, [report, showAllLevels]);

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
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 font-semibold text-[var(--cb-ink)] min-w-0">
          <Orbit className="w-3.5 h-3.5 cb-text-accent shrink-0" />
          <span className="truncate">EHT 分子轨道能级阶梯</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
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
          <div className="flex items-center gap-0.5">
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
                  className={`px-1.5 py-0.5 rounded font-mono border transition-colors ${
                    active ? 'cb-block-active font-semibold' : 'cb-btn-secondary'
                  }`}
                >
                  {m === 'none' ? '关' : m.toUpperCase()}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Summary metrics */}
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
          className="px-1.5 py-1 rounded border"
        >
          <div className="text-[var(--cb-ink-muted)]">基组 / e⁻</div>
          <div className="text-[var(--cb-ink)] font-semibold">
            {report.basisSize} / {report.totalElectrons}
          </div>
        </div>
      </div>

      {gapKj !== null && (
        <div className="flex items-center justify-between text-[var(--cb-ink-muted)] font-mono">
          <span>ΔE ≈ {gapKj.toFixed(0)} kJ/mol</span>
          {report.levels.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAllLevels((v) => !v)}
              className="cb-text-accent hover:underline font-sans"
            >
              {showAllLevels ? '仅看前线轨道' : `展开全部 (${report.levels.length})`}
            </button>
          )}
        </div>
      )}

      {/* Interactive Energy Ladder */}
      <div className="max-h-40 overflow-y-auto space-y-0.5 pr-0.5">
        {visibleLevels.map((lv) => {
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
                isSelected
                  ? 'cb-block-active font-semibold'
                  : 'hover:opacity-90 text-[var(--cb-ink)]'
              }`}
              title={`点击渲染 MO #${lv.index + 1} (${lv.energyEv.toFixed(2)} eV) 3D 体积等值面`}
            >
              <span className="inline-flex items-center gap-1 min-w-0 shrink-0">
                <span className={isSelected ? '' : 'text-[var(--cb-ink-muted)]'}>
                  #{lv.index + 1}
                </span>
                {tag && (
                  <span
                    className={
                      tag === 'HOMO'
                        ? 'cb-text-accent font-semibold'
                        : tag === 'LUMO'
                          ? 'cb-text-kinetics font-semibold'
                          : ''
                    }
                  >
                    {tag}
                  </span>
                )}
                <span
                  style={{ borderColor: 'var(--cb-border)' }}
                  className="px-1 rounded border text-[var(--cb-ink-muted)] font-sans"
                >
                  {lv.character}
                </span>
              </span>
              <span className="truncate text-[var(--cb-ink-muted)] font-sans text-[10px]">
                {topContribs}
              </span>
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
  );
};
