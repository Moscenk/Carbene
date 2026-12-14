import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Sparkles, X } from 'lucide-react';
import {
  MECHANISM_VISUAL_ATLAS,
  type MechAtlasDomain,
  type MechAtlasEntry,
  type MechVisualStep,
  type VisualArrowAnchor,
  type VisualAtom,
  type VisualElectronArrow,
} from '../kernel/mechanismVisualAtlas';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { resolveTheme } from '../theme/themes';

interface MechanismVisualViewerProps {
  initialAtlasId?: string | null;
  /** 若提供当前底物实时生成的动态机理，则置顶展示于列表并默认优先呈现 */
  dynamicEntry?: MechAtlasEntry | null;
  onClose?: () => void;
  /** 嵌入式精简视图（如内嵌在反应边弹层中） */
  compact?: boolean;
}

/** 依据标签文字长度估算半宽/半高，供键线裁剪、孤对电子外接圆、电荷角标与箭头端点精确定位 */
function labelHalfBox(label: string): { hw: number; hh: number } {
  // 下标字符较窄，其余拉丁/方括号字符按约 8.5px 计
  let width = 0;
  for (const ch of label) {
    if ('₀₁₂₃₄₅₆₇₈₉'.includes(ch)) width += 5.5;
    else if (ch === 'I' || ch === 'l' || ch === '(' || ch === ')' || ch === '[' || ch === ']' || ch === '-') width += 5.2;
    else width += 8.6;
  }
  return {
    hw: Math.max(9, width / 2 + 3),
    hh: 10.5,
  };
}

/** 射线从 (0,0) 沿单位向量 (ux, uy) 射出，穿出椭圆包络 (rx, ry) 的距离 */
function ellipseRadiusAlong(ux: number, uy: number, rx: number, ry: number): number {
  const denom = Math.hypot(ux / rx, uy / ry);
  return denom > 1e-6 ? 1 / denom : Math.max(rx, ry);
}

/** 计算孤对电子或单电子中心坐标及外切方向单位向量 */
function resolveFeaturePoint(
  atom: VisualAtom,
  angleDeg: number,
  extraPad = 7
): { cx: number; cy: number; ux: number; uy: number; tx: number; ty: number } {
  const rad = (angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const { hw, hh } = labelHalfBox(atom.label);
  const r = ellipseRadiusAlong(ux, uy, hw + extraPad, hh + extraPad);
  return {
    cx: atom.x + ux * r,
    cy: atom.y + uy * r,
    ux,
    uy,
    tx: -uy,
    ty: ux,
  };
}

interface ResolvedAnchor {
  x: number;
  y: number;
  /** 若锚点落在原子中心，需在箭头首尾裁剪掉原子文字包络 */
  clipAtom?: VisualAtom;
  /** 起点为孤对/自由基/键中点时只留极小空隙 */
  softPad: number;
}

function resolveAnchor(
  anchor: VisualArrowAnchor,
  atomMap: Map<string, VisualAtom>
): ResolvedAnchor | null {
  if (Array.isArray(anchor)) {
    return { x: anchor[0], y: anchor[1], softPad: 0 };
  }
  if ('atom' in anchor) {
    const a = atomMap.get(anchor.atom);
    if (!a) return null;
    return { x: a.x, y: a.y, clipAtom: a, softPad: 5 };
  }
  if ('lonePair' in anchor) {
    const a = atomMap.get(anchor.lonePair);
    const lp = a?.lonePairs?.[anchor.index ?? 0];
    if (!a || !lp) return null;
    const pt = resolveFeaturePoint(a, lp.angleDeg, 7);
    return { x: pt.cx, y: pt.cy, softPad: 6 };
  }
  if ('radical' in anchor) {
    const a = atomMap.get(anchor.radical);
    const rad = a?.radicals?.[anchor.index ?? 0];
    if (!a || !rad) return null;
    const pt = resolveFeaturePoint(a, rad.angleDeg, 8);
    return { x: pt.cx, y: pt.cy, softPad: 6 };
  }
  if ('bond' in anchor) {
    const a1 = atomMap.get(anchor.bond[0]);
    const a2 = atomMap.get(anchor.bond[1]);
    if (!a1 || !a2) return null;
    return { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2, softPad: 5 };
  }
  if ('midpoint' in anchor) {
    const a1 = atomMap.get(anchor.midpoint[0]);
    const a2 = atomMap.get(anchor.midpoint[1]);
    if (!a1 || !a2) return null;
    return { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2, softPad: 3 };
  }
  return null;
}

function renderCurvedElectronArrow(
  arrow: VisualElectronArrow,
  idx: number,
  atomMap: Map<string, VisualAtom>,
  isDark: boolean
) {
  const src = resolveAnchor(arrow.from, atomMap);
  const dst = resolveAnchor(arrow.to, atomMap);
  if (!src || !dst) return null;

  const rawDx = dst.x - src.x;
  const rawDy = dst.y - src.y;
  const rawLen = Math.hypot(rawDx, rawDy) || 1;
  const nx = -rawDy / rawLen;
  const ny = rawDx / rawLen;

  // 先用原始起止点计算二次贝塞尔控制点
  const cx = (src.x + dst.x) / 2 + nx * arrow.bend;
  const cy = (src.y + dst.y) / 2 + ny * arrow.bend;

  // 沿起点出射切线 (cx - src.x, cy - src.y) 精确裁剪起点
  const sdx = cx - src.x;
  const sdy = cy - src.y;
  const sLen = Math.hypot(sdx, sdy) || 1;
  const sux = sdx / sLen;
  const suy = sdy / sLen;
  const startTrim = src.clipAtom
    ? ellipseRadiusAlong(sux, suy, labelHalfBox(src.clipAtom.label).hw + 5, labelHalfBox(src.clipAtom.label).hh + 5)
    : src.softPad;
  const x1 = src.x + sux * startTrim;
  const y1 = src.y + suy * startTrim;

  // 沿终点入射切线 (dst.x - cx, dst.y - cy) 精确裁剪终点，使箭头直指目标外缘不刺字
  const edx = dst.x - cx;
  const edy = dst.y - cy;
  const eLen = Math.hypot(edx, edy) || 1;
  const eux = edx / eLen;
  const euy = edy / eLen;
  const endTrim = dst.clipAtom
    ? ellipseRadiusAlong(eux, euy, labelHalfBox(dst.clipAtom.label).hw + 6, labelHalfBox(dst.clipAtom.label).hh + 6)
    : dst.softPad;
  const x2 = dst.x - eux * endTrim;
  const y2 = dst.y - euy * endTrim;

  const tipAngle = Math.atan2(y2 - cy, x2 - cx);
  const color =
    arrow.kind === '1e'
      ? isDark
        ? '#fbbf24'
        : '#c2410c'
      : isDark
        ? '#fb7185'
        : '#dc2626';

  const headLen = 9.5;
  const spread = 0.44;
  // 1e 单电子鱼钩半钩始终画在弧线外凸侧，符合教材规范
  const barbSign = arrow.bend >= 0 ? -1 : 1;
  const aOuter = tipAngle + Math.PI + barbSign * spread;
  const aInner = tipAngle + Math.PI - barbSign * spread;
  const hx1 = x2 + Math.cos(aOuter) * headLen;
  const hy1 = y2 + Math.sin(aOuter) * headLen;
  const hx2 = x2 + Math.cos(aInner) * headLen;
  const hy2 = y2 + Math.sin(aInner) * headLen;

  // 标签放在二次贝塞尔中点 B(0.5) 外凸法向上，避免撞线
  const midX = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
  const midY = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
  const chordMx = (x1 + x2) / 2;
  const chordMy = (y1 + y2) / 2;
  let ox = midX - chordMx;
  let oy = midY - chordMy;
  const oLen = Math.hypot(ox, oy);
  if (oLen > 1e-3) {
    ox /= oLen;
    oy /= oLen;
  } else {
    ox = nx;
    oy = ny;
  }
  const labelX = midX + ox * 11;
  const labelY = midY + oy * 11 + 3;

  return (
    <g key={`earrow-${idx}`}>
      <path
        d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`}
        fill="none"
        stroke={color}
        strokeWidth={2.0}
        strokeLinecap="round"
      />
      {arrow.kind === '2e' ? (
        <polygon
          points={`${x2.toFixed(1)},${y2.toFixed(1)} ${hx1.toFixed(1)},${hy1.toFixed(1)} ${hx2.toFixed(1)},${hy2.toFixed(1)}`}
          fill={color}
        />
      ) : (
        <path
          d={`M ${x2.toFixed(1)} ${y2.toFixed(1)} L ${hx1.toFixed(1)} ${hy1.toFixed(1)}`}
          fill="none"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      )}
      {arrow.label && (
        <text
          x={labelX.toFixed(1)}
          y={labelY.toFixed(1)}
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
      viewBox="0 0 520 246"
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

      {/* 化学键（按标签包围盒精确裁剪两端） */}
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
        const box1 = labelHalfBox(a1.label);
        const box2 = labelHalfBox(a2.label);
        const pad1 = ellipseRadiusAlong(ux, uy, box1.hw + 3, box1.hh + 3);
        const pad2 = ellipseRadiusAlong(-ux, -uy, box2.hw + 3, box2.hh + 3);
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
              points={`${x1.toFixed(1)},${y1.toFixed(1)} ${(x2 + nx * w).toFixed(1)},${(y2 + ny * w).toFixed(1)} ${(x2 - nx * w).toFixed(1)},${(y2 - ny * w).toFixed(1)}`}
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

      {/* 原子、空轨道、切向孤对电子与自由基自旋 */}
      {step.atoms.map((a) => {
        const box = labelHalfBox(a.label);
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
            {a.emptyOrbital && (() => {
              const pt = resolveFeaturePoint(a, a.emptyOrbital.angleDeg, 12);
              return (
                <g transform={`translate(${pt.cx.toFixed(1)}, ${pt.cy.toFixed(1)}) rotate(${a.emptyOrbital.angleDeg})`}>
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
              );
            })()}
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
                x={a.x + box.hw + 2}
                y={a.y - 6}
                fontSize="11"
                fontWeight={700}
                fill={a.charge.includes('−') || a.charge.includes('-') ? '#e11d48' : '#0284c7'}
              >
                {a.charge}
              </text>
            )}
            {(a.lonePairs ?? []).map((lp, li) => {
              const pt = resolveFeaturePoint(a, lp.angleDeg, 7);
              const sep = 3.5;
              return (
                <g key={`lp-${li}`}>
                  <circle
                    cx={(pt.cx + pt.tx * sep).toFixed(1)}
                    cy={(pt.cy + pt.ty * sep).toFixed(1)}
                    r={2.3}
                    fill={isDark ? '#38bdf8' : '#0284c7'}
                  />
                  <circle
                    cx={(pt.cx - pt.tx * sep).toFixed(1)}
                    cy={(pt.cy - pt.ty * sep).toFixed(1)}
                    r={2.3}
                    fill={isDark ? '#38bdf8' : '#0284c7'}
                  />
                </g>
              );
            })}
            {(a.radicals ?? []).map((rad, ri) => {
              const pt = resolveFeaturePoint(a, rad.angleDeg, 8);
              const spinX = pt.cx + pt.ux * 9;
              const spinY = pt.cy + pt.uy * 9 + 4;
              return (
                <g key={`rad-${ri}`}>
                  <circle
                    cx={pt.cx.toFixed(1)}
                    cy={pt.cy.toFixed(1)}
                    r={3.1}
                    fill={isDark ? '#fbbf24' : '#d97706'}
                  />
                  {rad.spin && (
                    <text
                      x={spinX.toFixed(1)}
                      y={spinY.toFixed(1)}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight={800}
                      fill={isDark ? '#fbbf24' : '#b45309'}
                    >
                      {rad.spin === 'up' ? '↑' : '↓'}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}

      {/* 电子流弯箭头 (2e 实头 / 1e 鱼钩 · 严格几何锚定与切线裁剪) */}
      {step.arrows.map((ar, idx) => renderCurvedElectronArrow(ar, idx, atomMap, isDark))}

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
  dynamicEntry = null,
  onClose,
  compact = false,
}) => {
  const themeId = useWorkspaceStore((s) => s.themeId);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const isDark = resolveTheme(themeId, customColors).isDark;

  const [domain, setDomain] = useState<MechAtlasDomain | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string>(
    initialAtlasId || dynamicEntry?.id || MECHANISM_VISUAL_ATLAS[0].id
  );
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (initialAtlasId) {
      setSelectedId(initialAtlasId);
      setStepIdx(0);
    } else if (dynamicEntry) {
      setSelectedId(dynamicEntry.id);
      setStepIdx(0);
    }
  }, [initialAtlasId, dynamicEntry]);

  const allEntries = dynamicEntry
    ? [dynamicEntry, ...MECHANISM_VISUAL_ATLAS]
    : MECHANISM_VISUAL_ATLAS;
  const filtered = allEntries.filter(
    (m) => domain === 'all' || m.id === dynamicEntry?.id || m.domain === domain
  );
  const activeEntry: MechAtlasEntry =
    allEntries.find((m) => m.id === selectedId) ?? filtered[0] ?? MECHANISM_VISUAL_ATLAS[0];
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
