import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Sparkles, X } from 'lucide-react';
import {
  MECHANISM_VISUAL_ATLAS,
  type MechAtlasDomain,
  type MechAtlasEntry,
  type MechVisualStep,
  type VisualElectronArrow,
} from '../kernel/mechanismVisualAtlas';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { resolveTheme } from '../theme/themes';

interface MechanismVisualViewerProps {
  initialAtlasId?: string | null;
  onClose?: () => void;
  /** 嵌入式精简视图（如内嵌在反应边弹层中） */
  compact?: boolean;
}

function renderCurvedElectronArrow(arrow: VisualElectronArrow, idx: number, isDark: boolean) {
  const [x1, y1] = arrow.from;
  const [x2, y2] = arrow.to;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const cx = mx + nx * arrow.bend;
  const cy = my + ny * arrow.bend;
  const tipAngle = Math.atan2(y2 - cy, x2 - cx);

  const color = arrow.kind === '1e' ? (isDark ? '#fbbf24' : '#c2410c') : (isDark ? '#fb7185' : '#dc2626');
  const headLen = 9;
  const a1 = tipAngle + Math.PI * 0.82;
  const a2 = tipAngle - Math.PI * 0.82;
  const hx1 = x2 + Math.cos(a1) * headLen;
  const hy1 = y2 + Math.sin(a1) * headLen;
  const hx2 = x2 + Math.cos(a2) * headLen;
  const hy2 = y2 + Math.sin(a2) * headLen;

  const labelX = (x1 + 2 * cx + x2) / 4;
  const labelY = (y1 + 2 * cy + y2) / 4 + (arrow.bend < 0 ? -7 : 12);

  return (
    <g key={`earrow-${idx}`}>
      <path
        d={`M ${x1} ${y1} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2} ${y2}`}
        fill="none"
        stroke={color}
        strokeWidth={2.1}
        strokeLinecap="round"
      />
      {arrow.kind === '2e' ? (
        <polygon points={`${x2},${y2} ${hx1.toFixed(1)},${hy1.toFixed(1)} ${hx2.toFixed(1)},${hy2.toFixed(1)}`} fill={color} />
      ) : (
        /* 1e 单电子鱼钩：标准单侧半钩箭头 */
        <path
          d={`M ${x2} ${y2} L ${hx1.toFixed(1)} ${hy1.toFixed(1)}`}
          fill="none"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      )}
      {arrow.label && (
        <text
          x={labelX}
          y={labelY}
          textAnchor="middle"
          fontSize="10"
          fontWeight={600}
          fill={color}
        >
          {arrow.label}
        </text>
      )}
    </g>
  );
}

const StepStageSvg: React.FC<{ step: MechVisualStep; isDark: boolean }> = ({ step, isDark }) => {
  const atomMap = new Map(step.atoms.map((a) => [a.id, a]));
  const bondStroke = isDark ? '#e2e8f0' : '#1e293b';
  const textMain = isDark ? '#f8fafc' : '#0f172a';
  const mutedStroke = isDark ? '#64748b' : '#94a3b8';
  const bgFill = isDark ? '#0b1120' : '#f8f6f1';

  return (
    <svg
      viewBox="0 0 520 242"
      className="w-full rounded-lg border border-slate-800"
      style={{ background: bgFill }}
    >
      <defs>
        <marker
          id="coord-arrow"
          markerWidth="8"
          markerHeight="7"
          refX="7"
          refY="3.5"
          orient="auto"
        >
          <polygon points="0 0, 8 3.5, 0 7" fill={isDark ? '#38bdf8' : '#0284c7'} />
        </marker>
      </defs>

      {/* 中间体 / 过渡态教材方括号 [ ⋯ ] / [ ⋯ ]‡ */}
      {step.bracketBox && (() => {
        const { x, y, w, h, isTs, topRight } = step.bracketBox;
        const arm = 12;
        const bc = isTs ? (isDark ? '#f59e0b' : '#b45309') : (isDark ? '#38bdf8' : '#0369a1');
        return (
          <g>
            <path
              d={`M ${x + arm} ${y} L ${x} ${y} L ${x} ${y + h} L ${x + arm} ${y + h}`}
              fill="none"
              stroke={bc}
              strokeWidth={2}
            />
            <path
              d={`M ${x + w - arm} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x + w - arm} ${y + h}`}
              fill="none"
              stroke={bc}
              strokeWidth={2}
            />
            {topRight && (
              <text
                x={x + w + 6}
                y={y + 12}
                fontSize="13"
                fontWeight={700}
                fill={bc}
              >
                {topRight}
              </text>
            )}
          </g>
        );
      })()}

      {/* 共反应物/产物 "+" 号 */}
      {(step.plusSigns ?? []).map(([px, py], i) => (
        <text
          key={`plus-${i}`}
          x={px}
          y={py + 6}
          textAnchor="middle"
          fontSize="20"
          fontWeight={700}
          fill={mutedStroke}
        >
          +
        </text>
      ))}

      {/* 化学键（含单/双/三/楔形/虚线/部分成断键/配位键） */}
      {step.bonds.map((b, i) => {
        const a1 = atomMap.get(b.from);
        const a2 = atomMap.get(b.to);
        if (!a1 || !a2) return null;
        const dx = a2.x - a1.x;
        const dy = a2.y - a1.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const nx = -uy;
        const ny = ux;
        const pad1 = a1.label.length > 2 ? 22 : 15;
        const pad2 = a2.label.length > 2 ? 22 : 15;
        const x1 = a1.x + ux * pad1;
        const y1 = a1.y + uy * pad1;
        const x2 = a2.x - ux * pad2;
        const y2 = a2.y - uy * pad2;

        if (b.style === 'double') {
          const off = 3.2;
          return (
            <g key={`b-${i}`}>
              <line x1={x1 + nx * off} y1={y1 + ny * off} x2={x2 + nx * off} y2={y2 + ny * off} stroke={bondStroke} strokeWidth={2.1} strokeLinecap="round" />
              <line x1={x1 - nx * off} y1={y1 - ny * off} x2={x2 - nx * off} y2={y2 - ny * off} stroke={bondStroke} strokeWidth={2.1} strokeLinecap="round" />
            </g>
          );
        }
        if (b.style === 'triple') {
          const off = 4.6;
          return (
            <g key={`b-${i}`}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={bondStroke} strokeWidth={2.1} strokeLinecap="round" />
              <line x1={x1 + nx * off} y1={y1 + ny * off} x2={x2 + nx * off} y2={y2 + ny * off} stroke={bondStroke} strokeWidth={1.8} strokeLinecap="round" />
              <line x1={x1 - nx * off} y1={y1 - ny * off} x2={x2 - nx * off} y2={y2 - ny * off} stroke={bondStroke} strokeWidth={1.8} strokeLinecap="round" />
            </g>
          );
        }
        if (b.style === 'wedge') {
          const w = 4.5;
          return (
            <polygon
              key={`b-${i}`}
              points={`${x1},${y1} ${(x2 + nx * w).toFixed(1)},${(y2 + ny * w).toFixed(1)} ${(x2 - nx * w).toFixed(1)},${(y2 - ny * w).toFixed(1)}`}
              fill={bondStroke}
            />
          );
        }
        if (b.style === 'dash') {
          return (
            <g key={`b-${i}`}>
              {[1, 2, 3, 4, 5].map((k) => {
                const t = k / 6;
                const px = x1 + (x2 - x1) * t;
                const py = y1 + (y2 - y1) * t;
                const hw = 1.6 + t * 3.8;
                return (
                  <line
                    key={k}
                    x1={px + nx * hw}
                    y1={py + ny * hw}
                    x2={px - nx * hw}
                    y2={py - ny * hw}
                    stroke={bondStroke}
                    strokeWidth={1.8}
                    strokeLinecap="round"
                  />
                );
              })}
            </g>
          );
        }
        if (b.style === 'partial') {
          return (
            <line
              key={`b-${i}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={isDark ? '#38bdf8' : '#0284c7'}
              strokeWidth={2.2}
              strokeDasharray="4 4"
              strokeLinecap="round"
            />
          );
        }
        if (b.style === 'coord') {
          return (
            <line
              key={`b-${i}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={isDark ? '#38bdf8' : '#0284c7'}
              strokeWidth={2.2}
              markerEnd="url(#coord-arrow)"
            />
          );
        }
        return (
          <line
            key={`b-${i}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={bondStroke}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
        );
      })}

      {/* 原子、空轨道、孤对电子与自由基自旋 */}
      {step.atoms.map((a) => {
        const labelColor =
          a.accent === 'carbene'
            ? isDark ? '#38bdf8' : '#0369a1'
            : a.accent === 'nucleophile'
              ? isDark ? '#fb7185' : '#be123c'
              : a.accent === 'leaving'
                ? isDark ? '#34d399' : '#047857'
                : a.accent === 'metal'
                  ? isDark ? '#c084fc' : '#7e22ce'
                  : textMain;
        return (
          <g key={a.id}>
            {a.emptyOrbital && (
              <g
                transform={`translate(${a.x + a.emptyOrbital.dx}, ${a.y + a.emptyOrbital.dy}) rotate(${a.emptyOrbital.angleDeg})`}
              >
                <ellipse
                  cx={0}
                  cy={0}
                  rx={12}
                  ry={6}
                  fill="none"
                  stroke={isDark ? '#38bdf8' : '#0284c7'}
                  strokeWidth={1.3}
                  strokeDasharray="3 2"
                />
              </g>
            )}
            <text
              x={a.x}
              y={a.y + 5}
              textAnchor="middle"
              fontSize="14"
              fontWeight={700}
              fontFamily="ui-sans-serif, system-ui, sans-serif"
              fill={labelColor}
            >
              {a.label}
            </text>
            {a.charge && (
              <text
                x={a.x + (a.label.length > 2 ? 22 : 12)}
                y={a.y - 6}
                fontSize="11"
                fontWeight={700}
                fill={a.charge.includes('−') || a.charge.includes('-') ? '#e11d48' : '#0284c7'}
              >
                {a.charge}
              </text>
            )}
            {(a.lonePairs ?? []).map(([dx, dy], li) => (
              <g key={`lp-${li}`}>
                <circle cx={a.x + dx - 3} cy={a.y + dy} r={2.3} fill={isDark ? '#38bdf8' : '#0284c7'} />
                <circle cx={a.x + dx + 3} cy={a.y + dy} r={2.3} fill={isDark ? '#38bdf8' : '#0284c7'} />
              </g>
            ))}
            {(a.radicals ?? []).map((rad, ri) => (
              <g key={`rad-${ri}`}>
                <circle
                  cx={a.x + rad.dx}
                  cy={a.y + rad.dy}
                  r={3}
                  fill={isDark ? '#fbbf24' : '#d97706'}
                />
                {rad.spin && (
                  <text
                    x={a.x + rad.dx + 6}
                    y={a.y + rad.dy + 4}
                    fontSize="11"
                    fontWeight={800}
                    fill={isDark ? '#fbbf24' : '#b45309'}
                  >
                    {rad.spin === 'up' ? '↑' : '↓'}
                  </text>
                )}
              </g>
            ))}
          </g>
        );
      })}

      {/* 电子流弯箭头 (2e 实头 / 1e 鱼钩) */}
      {step.arrows.map((ar, idx) => renderCurvedElectronArrow(ar, idx, isDark))}

      {/* 底部教材注释 */}
      {(step.callouts ?? []).map((c, idx) => (
        <text
          key={`co-${idx}`}
          x={c.x}
          y={c.y}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight={600}
          fill={
            c.tone === 'radical'
              ? isDark ? '#fbbf24' : '#b45309'
              : c.tone === 'stereo'
                ? isDark ? '#a78bfa' : '#6d28d9'
                : isDark ? '#94a3b8' : '#475569'
          }
        >
          {c.text}
        </text>
      ))}
    </svg>
  );
};

export const MechanismVisualViewer: React.FC<MechanismVisualViewerProps> = ({
  initialAtlasId,
  onClose,
  compact = false,
}) => {
  const themeId = useWorkspaceStore((s) => s.themeId);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const isDark = resolveTheme(themeId, customColors).isDark;

  const [domain, setDomain] = useState<MechAtlasDomain | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string>(
    initialAtlasId || MECHANISM_VISUAL_ATLAS[0].id
  );
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (initialAtlasId) {
      setSelectedId(initialAtlasId);
      setStepIdx(0);
    }
  }, [initialAtlasId]);

  const filtered = MECHANISM_VISUAL_ATLAS.filter((m) => domain === 'all' || m.domain === domain);
  const activeEntry: MechAtlasEntry =
    MECHANISM_VISUAL_ATLAS.find((m) => m.id === selectedId) ?? filtered[0] ?? MECHANISM_VISUAL_ATLAS[0];
  const safeStepIdx = Math.min(stepIdx, activeEntry.steps.length - 1);
  const activeStep = activeEntry.steps[safeStepIdx];

  useEffect(() => {
    if (!playing || activeEntry.steps.length <= 1) return;
    const timer = window.setInterval(() => {
      setStepIdx((i) => (i + 1) % activeEntry.steps.length);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [playing, activeEntry.id, activeEntry.steps.length]);

  const renderStageBody = () => (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-slate-100 text-xs">{activeEntry.titleZh}</div>
          <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono text-sky-300 mt-0.5">
            {activeEntry.equationSummary}
          </div>
        </div>
        <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[calc(0.625rem*var(--cb-text-scale))] text-amber-300 shrink-0">
          {activeEntry.electronKindLabel}
        </span>
      </div>

      {/* 步骤切换条 */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 flex-wrap">
          {activeEntry.steps.map((st, idx) => (
            <button
              key={st.stepNumber}
              type="button"
              onClick={() => {
                setPlaying(false);
                setStepIdx(idx);
              }}
              className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] border transition-colors ${
                idx === safeStepIdx
                  ? 'bg-sky-500 text-slate-950 border-sky-400 font-semibold'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              第 {st.stepNumber} 步
              {st.stageKind === 'intermediate'
                ? ' · 中间体'
                : st.stageKind === 'transition_state'
                  ? ' · TS‡'
                  : st.stageKind === 'product'
                    ? ' · 产物'
                    : ''}
            </button>
          ))}
        </div>
        {activeEntry.steps.length > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setStepIdx((i) => (i - 1 + activeEntry.steps.length) % activeEntry.steps.length)}
              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="上一步"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[calc(0.625rem*var(--cb-text-scale))]"
            >
              {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {playing ? '暂停' : '分步播放'}
            </button>
            <button
              type="button"
              onClick={() => setStepIdx((i) => (i + 1) % activeEntry.steps.length)}
              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="下一步"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* 交互式教材 SVG 图谱 */}
      <StepStageSvg step={activeStep} isDark={isDark} />

      {/* 当前步机理详解 */}
      <div className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 space-y-1">
        <div className="font-semibold text-slate-100 text-[calc(0.6875rem*var(--cb-text-scale))]">
          {activeStep.title}
        </div>
        <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 leading-relaxed">
          {activeStep.caption}
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1 text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">
          <span>红实头箭头 = 2e 电子对转移</span>
          <span>橙半钩箭头 = 1e 单电子鱼钩</span>
          <span>虚线键 = 形成/断裂中</span>
          <span className="ml-auto font-mono">参考：{activeEntry.sourceRef}</span>
        </div>
      </div>
    </div>
  );

  if (compact) {
    return renderStageBody();
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-5xl h-[84vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" />
            <span className="font-semibold text-sm text-slate-100">
              教材级分步机理图谱（卡宾 / 自由基 / 有机 / 无机）
            </span>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-12 overflow-hidden">
          {/* 左侧图谱索引 */}
          <div className="col-span-4 border-r border-slate-800 flex flex-col overflow-hidden bg-slate-950/40">
            <div className="p-2 border-b border-slate-800 flex flex-wrap gap-1">
              {(
                [
                  { id: 'all', label: `全部 (${MECHANISM_VISUAL_ATLAS.length})` },
                  { id: 'carbene', label: '卡宾 / 自由基' },
                  { id: 'organic', label: '经典有机' },
                  { id: 'inorganic', label: '无机机理' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDomain(tab.id)}
                  className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] ${
                    domain === tab.id
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
              {filtered.map((item) => {
                const isCur = item.id === activeEntry.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setStepIdx(0);
                      setPlaying(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 transition-colors ${
                      isCur ? 'bg-sky-500/15 border-l-2 border-sky-400' : 'hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="font-semibold text-slate-100 truncate">{item.titleZh}</div>
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5 truncate">
                      {item.electronKindLabel} · {item.steps.length} 步
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 右侧可视化分步机理 */}
          <div className="col-span-8 overflow-y-auto p-4">
            {renderStageBody()}
          </div>
        </div>
      </div>
    </div>
  );
};
