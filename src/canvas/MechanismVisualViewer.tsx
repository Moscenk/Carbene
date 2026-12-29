import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Pause, Play, Search, Sparkles, X } from 'lucide-react';
import {
  MECHANISM_VISUAL_ATLAS,
  type MechAtlasDomain,
  type MechAtlasEntry,
  type MechVisualStep,
  type VisualArrowAnchor,
  type VisualAtom,
  type VisualElectronArrow,
} from '../kernel/mechanismVisualAtlas';
import {
  ensureExtendedReactionKbLoaded,
  getAllReactionKbEntries,
  subscribeReactionKbLoaded,
  type ReactionCategory,
  type ReactionKbEntry,
} from '../kernel/reactionKnowledgeBase';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { resolveTheme } from '../theme/themes';
import { useImeSearchQuery } from '../ui/useImeSearchQuery';

const KB_TO_ATLAS_ID: Record<string, string> = {
  sn2_substitution: 'sn2_walden',
  sn1_substitution: 'sn1_carbocation',
  e2_elimination: 'e2_anti',
  prilezhaev_epoxidation: 'alkene_epoxidation_mcpba',
  aldol_condensation: 'aldol_addition',
  diels_alder: 'diels_alder_4_2',
  electrophilic_aromatic_nitration: 'sear_benzene_nitration',
  grignard_addition: 'grignard_carbonyl_addition',
  fischer_esterification: 'fischer_esterification',
  wittig_reaction: 'wittig_olefination',
  suzuki_coupling: 'suzuki_miyaura_coupling',
  claisen_condensation: 'claisen_condensation',
  beckmann_rearrangement: 'beckmann_rearrangement',
  hydrohalogenation: 'alkene_hbr_markovnikov',
  hydroboration_oxidation: 'hydroboration_syn_addition',
  wolff_rearrangement: 'carbene_wolff',
  reimer_tiemann: 'carbene_reimer_tiemann',
  friedel_crafts_acylation: 'friedel_crafts_acylation',
  friedel_crafts_alkylation: 'friedel_crafts_alkylation',
  michael_addition: 'michael_addition',
  robinson_annulation: 'robinson_annulation',
  cannizzaro_reaction: 'cannizzaro_reaction',
  baeyer_villiger_oxidation: 'baeyer_villiger_oxidation',
  hofmann_rearrangement: 'hofmann_rearrangement',
  curtius_rearrangement: 'curtius_rearrangement',
  williamson_ether: 'williamson_ether_synthesis',
  gabriel_synthesis: 'gabriel_synthesis',
  strecker_synthesis: 'strecker_synthesis',
  sandmeyer_reaction: 'sandmeyer_reaction',
  swern_oxidation: 'swern_oxidation',
  ozonolysis: 'ozonolysis_alkene',
  birch_reduction: 'birch_reduction',
  wolff_kishner: 'wolff_kishner_reduction',
  pinacol_rearrangement: 'pinacol_rearrangement',
  claisen_rearrangement: 'claisen_rearrangement',
  heck_coupling: 'heck_coupling',
  sonogashira_coupling: 'sonogashira_coupling',
  olefin_metathesis: 'olefin_metathesis_grubbs',
  wilkinson_hydrogenation: 'wilkinson_hydrogenation',
};

const KB_CATEGORIES: ReactionCategory[] = [
  '取代 (Substitution)',
  '消除 (Elimination)',
  '烯烃加成 (Alkene Addition)',
  '羰基/酰基 (Carbonyl & Acyl)',
  '芳环取代 (SEAr)',
  '氧化还原 (Redox)',
  '周环反应 (Pericyclic)',
  '偶联/重排 (Coupling & Rearrangement)',
];

interface MechanismVisualViewerProps {
  initialAtlasId?: string | null;
  /** 若提供当前底物实时生成的动态机理，则置顶展示于列表并默认优先呈现 */
  dynamicEntry?: MechAtlasEntry | null;
  onClose?: () => void;
  /** 嵌入式精简视图（如内嵌在反应边弹层中） */
  compact?: boolean;
  /** 嵌入在百科图谱合并弹窗内时隐藏外层遮罩与独立标题栏 */
  embedded?: boolean;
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

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function collectAnchorAtomIds(anchor: VisualArrowAnchor): Set<string> {
  const ids = new Set<string>();
  if (Array.isArray(anchor)) return ids;
  if ('atom' in anchor) ids.add(anchor.atom);
  else if ('lonePair' in anchor) ids.add(anchor.lonePair);
  else if ('radical' in anchor) ids.add(anchor.radical);
  else if ('bond' in anchor) {
    ids.add(anchor.bond[0]);
    ids.add(anchor.bond[1]);
  } else if ('midpoint' in anchor) {
    ids.add(anchor.midpoint[0]);
    ids.add(anchor.midpoint[1]);
  }
  return ids;
}

function pickOptimalBend(
  src: ResolvedAnchor,
  dst: ResolvedAnchor,
  authoredBend: number,
  rawLen: number,
  nx: number,
  ny: number,
  arrow: VisualElectronArrow,
  stepAtoms: VisualAtom[],
  stepBonds: MechVisualStep['bonds'],
  atomMap: Map<string, VisualAtom>
): number {
  const maxBend = Math.max(16, rawLen * 0.62);
  const absBend = Math.min(Math.max(Math.abs(authoredBend), 12), maxBend);
  const preferredSign = authoredBend >= 0 ? 1 : -1;
  const ignoreIds = new Set<string>([
    ...collectAnchorAtomIds(arrow.from),
    ...collectAnchorAtomIds(arrow.to),
  ]);

  const scoreCandidate = (signedBend: number): number => {
    const cx = (src.x + dst.x) / 2 + nx * signedBend;
    const cy = (src.y + dst.y) / 2 + ny * signedBend;
    let penalty = 0;
    for (const t of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const omt = 1 - t;
      const px = omt * omt * src.x + 2 * omt * t * cx + t * t * dst.x;
      const py = omt * omt * src.y + 2 * omt * t * cy + t * t * dst.y;
      if (px < 10 || px > 510 || py < 12 || py > 234) {
        penalty += 3.0;
      }
      for (const a of stepAtoms) {
        if (ignoreIds.has(a.id)) continue;
        const box = labelHalfBox(a.label);
        if (Math.abs(px - a.x) < box.hw + 7 && Math.abs(py - a.y) < box.hh + 7) {
          penalty += 2.5;
        }
      }
      for (const b of stepBonds) {
        if (ignoreIds.has(b.from) && ignoreIds.has(b.to)) continue;
        const a1 = atomMap.get(b.from);
        const a2 = atomMap.get(b.to);
        if (!a1 || !a2) continue;
        if (pointToSegmentDist(px, py, a1.x, a1.y, a2.x, a2.y) < 9) {
          penalty += 1.1;
        }
      }
    }
    return penalty;
  };

  const candPref = preferredSign * absBend;
  const candAlt = -preferredSign * absBend;
  const pPref = scoreCandidate(candPref);
  const pAlt = scoreCandidate(candAlt);
  return pAlt + 1.0 <= pPref ? candAlt : candPref;
}

function renderCurvedElectronArrow(
  arrow: VisualElectronArrow,
  idx: number,
  atomMap: Map<string, VisualAtom>,
  stepAtoms: VisualAtom[],
  stepBonds: MechVisualStep['bonds']
) {
  const src = resolveAnchor(arrow.from, atomMap);
  const dst = resolveAnchor(arrow.to, atomMap);
  if (!src || !dst) return null;

  const rawDx = dst.x - src.x;
  const rawDy = dst.y - src.y;
  const rawLen = Math.hypot(rawDx, rawDy) || 1;
  const nx = -rawDy / rawLen;
  const ny = rawDx / rawLen;

  // 自动限幅 + 碰撞规避选择最优法向弯曲方向
  const effectiveBend = pickOptimalBend(
    src,
    dst,
    arrow.bend,
    rawLen,
    nx,
    ny,
    arrow,
    stepAtoms,
    stepBonds,
    atomMap
  );

  // 用原始起止点计算二次贝塞尔控制点
  const cx = (src.x + dst.x) / 2 + nx * effectiveBend;
  const cy = (src.y + dst.y) / 2 + ny * effectiveBend;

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
  const color = arrow.kind === '1e' ? 'var(--cb-sem-macro)' : 'var(--cb-sem-danger)';

  const headLen = 9.5;
  const spread = 0.44;
  // 1e 单电子鱼钩半钩始终画在弧线外凸侧（基于优化后的 effectiveBend）
  const barbSign = effectiveBend >= 0 ? -1 : 1;
  const aOuter = tipAngle + Math.PI + barbSign * spread;
  const aInner = tipAngle + Math.PI - barbSign * spread;
  const hx1 = x2 + Math.cos(aOuter) * headLen;
  const hy1 = y2 + Math.sin(aOuter) * headLen;
  const hx2 = x2 + Math.cos(aInner) * headLen;
  const hy2 = y2 + Math.sin(aInner) * headLen;

  // 标签放在二次贝塞尔中点 B(0.5) 外凸法向上，并裁剪至 SVG 视口安全区内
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
  const labelX = Math.max(22, Math.min(498, midX + ox * 11));
  const labelY = Math.max(16, Math.min(236, midY + oy * 11 + 3));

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

const StepStageSvg: React.FC<{ step: MechVisualStep; isDark: boolean }> = ({ step }) => {
  const atomMap = new Map(step.atoms.map((a) => [a.id, a]));
  const bondStroke = 'var(--cb-bond)';
  const textMain = 'var(--cb-ink)';
  const mutedStroke = 'var(--cb-ink-muted)';
  const bgFill = 'var(--cb-mol-bg)';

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
          <polygon points="0 0, 8 3.5, 0 7" fill="var(--cb-accent)" />
        </marker>
      </defs>

      {/* 中间体 / 过渡态教材方括号 [ ⋯ ] / [ ⋯ ]‡（统一 2px var(--cb-bond) 与分子骨架一致） */}
      {step.bracketBox && (() => {
        const { x, y, w, h, topRight } = step.bracketBox;
        const arm = 12;
        const bc = 'var(--cb-bond)';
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
              stroke="var(--cb-accent)"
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
              stroke="var(--cb-accent)"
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
            ? 'var(--cb-accent)'
            : a.accent === 'nucleophile'
              ? 'var(--cb-sem-danger)'
              : a.accent === 'leaving'
                ? 'var(--cb-sem-thermo)'
                : a.accent === 'metal'
                  ? 'var(--cb-sem-kinetics)'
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
                    stroke="var(--cb-accent)"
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
                fill={a.charge.includes('−') || a.charge.includes('-') ? 'var(--cb-sem-danger)' : 'var(--cb-accent)'}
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
                    fill="var(--cb-accent)"
                  />
                  <circle
                    cx={(pt.cx - pt.tx * sep).toFixed(1)}
                    cy={(pt.cy - pt.ty * sep).toFixed(1)}
                    r={2.3}
                    fill="var(--cb-accent)"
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
                    fill="var(--cb-sem-macro)"
                  />
                  {rad.spin && (
                    <text
                      x={spinX.toFixed(1)}
                      y={spinY.toFixed(1)}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight={800}
                      fill="var(--cb-sem-macro)"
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

      {/* 电子流弯箭头 (2e 实头 / 1e 鱼钩 · 严格几何锚定与碰撞规避) */}
      {step.arrows.map((ar, idx) => renderCurvedElectronArrow(ar, idx, atomMap, step.atoms, step.bonds))}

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
              ? 'var(--cb-sem-macro)'
              : c.tone === 'stereo'
                ? 'var(--cb-sem-kinetics)'
                : c.tone === 'warn'
                  ? 'var(--cb-sem-danger)'
                  : 'var(--cb-ink-muted)'
          }
        >
          {c.text}
        </text>
      ))}
    </svg>
  );
};

const KbReactionStageSvg: React.FC<{
  entry: ReactionKbEntry;
  stepIndex: number;
  isDark: boolean;
}> = ({ entry, stepIndex, isDark }) => {
  const palette = isDark
    ? {
        bg: '#090d16',
        border: '#1e293b',
        grid: '#1e293b',
        curve: '#38bdf8',
        axis: '#64748b',
        text: '#e2e8f0',
        muted: '#94a3b8',
        nodeBg: '#0f172a',
        activeFill: '#f59e0b',
        badgeBg: '#1e293b',
      }
    : {
        bg: '#fbf7ee',
        border: '#ded5c5',
        grid: '#e8e0cf',
        curve: '#0369a1',
        axis: '#64748b',
        text: '#1c1917',
        muted: '#57534e',
        nodeBg: '#f4efe2',
        activeFill: '#b45309',
        badgeBg: '#ede6d6',
      };

  const steps = Math.max(1, entry.steps.length);
  const deltaG298 = (entry.typicalDeltaHKj - (298.15 * entry.typicalDeltaSJ) / 1000).toFixed(1);
  // 构造平滑反应坐标能垒点：起点 (70,152) -> 各步 TS/中间体峰谷 -> 产物 (450,162)
  const pts: Array<{ x: number; y: number; label: string }> = [{ x: 64, y: 152, label: '反应物' }];
  for (let i = 0; i < steps; i++) {
    const frac = (i + 1) / (steps + 1);
    const x = Math.round(64 + frac * (456 - 64));
    const isPeak = i === 0 || i % 2 === 0;
    const barrierNorm = Math.min(84, Math.max(36, entry.typicalDeltaHKj * 0.72));
    const y = isPeak ? Math.round(152 - barrierNorm + i * 8) : Math.round(152 - barrierNorm * 0.35);
    pts.push({ x, y, label: `步骤 ${i + 1}` });
  }
  pts.push({ x: 456, y: 162, label: '产物' });

  let pathD = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = (p0.x + p1.x) / 2;
    pathD += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }

  const curStep = entry.steps[Math.min(stepIndex, entry.steps.length - 1)];
  const activePt = pts[Math.min(stepIndex + 1, pts.length - 2)];

  return (
    <svg
      viewBox="0 0 520 240"
      className="w-full h-56 rounded-lg border"
      style={{ background: palette.bg, borderColor: palette.border }}
    >
      {/* 坐标轴 */}
      <line x1={38} y1={26} x2={38} y2={188} stroke={palette.axis} strokeWidth={1.2} />
      <line x1={38} y1={188} x2={492} y2={188} stroke={palette.axis} strokeWidth={1.2} />
      <text x={24} y={32} fontSize={9.5} fill={palette.muted}>G</text>
      <text x={456} y={201} fontSize={9.5} fill={palette.muted}>反应进程</text>

      {/* ΔG‡ 参考虚线 */}
      <line
        x1={64}
        y1={152}
        x2={activePt.x}
        y2={152}
        stroke={palette.grid}
        strokeWidth={1.2}
        strokeDasharray="3 3"
      />
      <line
        x1={activePt.x}
        y1={152}
        x2={activePt.x}
        y2={activePt.y}
        stroke={palette.activeFill}
        strokeWidth={1.2}
        strokeDasharray="3 3"
      />
      <text
        x={activePt.x + 6}
        y={Math.round((152 + activePt.y) / 2)}
        fontSize={9.5}
        fontWeight={600}
        fill={palette.activeFill}
      >
        ΔG‡₂₉₈ ≈ {deltaG298} kJ/mol
      </text>

      {/* 能垒平滑曲线 */}
      <path d={pathD} fill="none" stroke={palette.curve} strokeWidth={2.5} strokeLinecap="round" />

      {/* 节点标记 */}
      {pts.map((pt, idx) => {
        const isCurrent = idx === stepIndex + 1;
        return (
          <g key={`${pt.label}-${idx}`}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r={isCurrent ? 6.5 : 4}
              fill={isCurrent ? palette.activeFill : palette.nodeBg}
              stroke={isCurrent ? palette.activeFill : palette.curve}
              strokeWidth={2}
            />
            <text
              x={pt.x}
              y={pt.y - 11}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={isCurrent ? 700 : 500}
              fill={isCurrent ? palette.activeFill : palette.muted}
            >
              {pt.label}
            </text>
          </g>
        );
      })}

      {/* 当前步电子推演摘要条 */}
      {curStep && (
        <g>
          <rect
            x={22}
            y={208}
            width={476}
            height={24}
            rx={6}
            fill={palette.badgeBg}
            stroke={palette.border}
            strokeWidth={1}
          />
          <text x={260} y={224} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={palette.text}>
            {curStep.title}：{curStep.arrowSummary}
          </text>
        </g>
      )}
    </svg>
  );
};

export const MechanismVisualViewer: React.FC<MechanismVisualViewerProps> = ({
  initialAtlasId,
  dynamicEntry = null,
  onClose,
  compact = false,
  embedded = false,
}) => {
  const themeId = useWorkspaceStore((s) => s.themeId);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const isDark = resolveTheme(themeId, customColors).isDark;

  const [domain, setDomain] = useState<MechAtlasDomain | 'all' | 'kb'>('all');
  const [kbCategory, setKbCategory] = useState<ReactionCategory | '全部'>('全部');
  const { query: searchQuery, inputProps: searchInputProps } = useImeSearchQuery('');
  const [kbRev, setKbRev] = useState(0);
  const [selectedId, setSelectedId] = useState<string>(
    initialAtlasId || dynamicEntry?.id || MECHANISM_VISUAL_ATLAS[0].id
  );
  const [selectedKbId, setSelectedKbId] = useState<string | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    void ensureExtendedReactionKbLoaded().then(() => setKbRev((v) => v + 1));
    return subscribeReactionKbLoaded(() => setKbRev((v) => v + 1));
  }, []);

  useEffect(() => {
    if (initialAtlasId) {
      setSelectedKbId(null);
      setSelectedId(initialAtlasId);
      setStepIdx(0);
    } else if (dynamicEntry) {
      setSelectedKbId(null);
      setSelectedId(dynamicEntry.id);
      setStepIdx(0);
    }
  }, [initialAtlasId, dynamicEntry]);

  const allEntries = useMemo(
    () => (dynamicEntry ? [dynamicEntry, ...MECHANISM_VISUAL_ATLAS] : MECHANISM_VISUAL_ATLAS),
    [dynamicEntry]
  );

  const kbEntries = useMemo(() => {
    void kbRev;
    return getAllReactionKbEntries();
  }, [kbRev]);

  const qLower = searchQuery.trim().toLowerCase();

  const filteredAtlases = useMemo(
    () =>
      allEntries.filter((m) => {
        if (domain !== 'all' && domain !== 'kb' && m.id !== dynamicEntry?.id && m.domain !== domain) {
          return false;
        }
        if (!qLower) return true;
        return (
          m.titleZh.toLowerCase().includes(qLower) ||
          m.titleEn.toLowerCase().includes(qLower) ||
          m.equationSummary.toLowerCase().includes(qLower) ||
          m.keywords.some((kw) => kw.toLowerCase().includes(qLower))
        );
      }),
    [allEntries, domain, dynamicEntry?.id, qLower]
  );

  const filteredKbEntries = useMemo(
    () =>
      kbEntries.filter((e) => {
        if (domain === 'kb' && kbCategory !== '全部' && e.category !== kbCategory) return false;
        if (!qLower) return true;
        return (
          e.nameZh.toLowerCase().includes(qLower) ||
          e.nameEn.toLowerCase().includes(qLower) ||
          e.typicalReagents.toLowerCase().includes(qLower) ||
          e.smirks.toLowerCase().includes(qLower) ||
          e.conditionsNote.toLowerCase().includes(qLower) ||
          e.category.toLowerCase().includes(qLower)
        );
      }),
    [kbEntries, domain, kbCategory, qLower]
  );

  const selectedKbEntry = useMemo(
    () => (selectedKbId ? kbEntries.find((e) => e.id === selectedKbId) ?? null : null),
    [kbEntries, selectedKbId]
  );

  const linkedAtlasFromKb: MechAtlasEntry | null = useMemo(() => {
    if (!selectedKbEntry) return null;
    const mappedId = KB_TO_ATLAS_ID[selectedKbEntry.id];
    if (mappedId) {
      return MECHANISM_VISUAL_ATLAS.find((a) => a.id === mappedId) ?? null;
    }
    return null;
  }, [selectedKbEntry]);

  const activeEntry: MechAtlasEntry =
    linkedAtlasFromKb ??
    allEntries.find((m) => m.id === selectedId) ??
    filteredAtlases[0] ??
    MECHANISM_VISUAL_ATLAS[0];

  const showingKbOnly = Boolean(selectedKbEntry && !linkedAtlasFromKb);
  const stepCount = showingKbOnly ? Math.max(1, selectedKbEntry!.steps.length) : activeEntry.steps.length;
  const safeStepIdx = Math.min(stepIdx, stepCount - 1);
  const activeStep = activeEntry.steps[Math.min(safeStepIdx, activeEntry.steps.length - 1)];

  useEffect(() => {
    if (!playing || stepCount <= 1) return;
    const timer = window.setInterval(() => {
      setStepIdx((i) => (i + 1) % stepCount);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [playing, activeEntry.id, selectedKbId, stepCount]);

  const renderStageBody = () => {
    if (showingKbOnly && selectedKbEntry) {
      const activeKbStep = selectedKbEntry.steps[safeStepIdx] ?? selectedKbEntry.steps[0];
      const deltaG298 = (
        selectedKbEntry.typicalDeltaHKj -
        (298.15 * selectedKbEntry.typicalDeltaSJ) / 1000
      ).toFixed(1);
      return (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-1.5">
            <div className="min-w-[160px] flex-1">
              <div className="font-semibold text-slate-100 text-xs leading-snug">
                {selectedKbEntry.nameZh} ({selectedKbEntry.nameEn})
              </div>
              <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono cb-text-accent mt-0.5 break-words">
                {selectedKbEntry.typicalReagents}
                {selectedKbEntry.smirks ? ` · SMIRKS: ${selectedKbEntry.smirks}` : ''}
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[calc(0.625rem*var(--cb-text-scale))] cb-text-warn shrink-0 font-mono">
              ΔG‡₂₉₈ ≈ {deltaG298} kJ/mol
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1 flex-wrap">
              {selectedKbEntry.steps.map((st, idx) => (
                <button
                  key={`${st.title}-${idx}`}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setStepIdx(idx);
                  }}
                  className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] border transition-colors ${
                    idx === safeStepIdx
                      ? 'cb-block-active font-semibold'
                      : 'cb-btn-secondary'
                  }`}
                >
                  第 {idx + 1} 步 · {st.title}
                </button>
              ))}
            </div>
            {selectedKbEntry.steps.length > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setStepIdx((i) => (i - 1 + selectedKbEntry.steps.length) % selectedKbEntry.steps.length)}
                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                  title="上一步"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded cb-bg-success-soft hover:cb-bg-success-soft-hover border cb-border-success-soft cb-text-success text-[calc(0.625rem*var(--cb-text-scale))]"
                >
                  {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  {playing ? '暂停' : '分步播放'}
                </button>
                <button
                  type="button"
                  onClick={() => setStepIdx((i) => (i + 1) % selectedKbEntry.steps.length)}
                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                  title="下一步"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          <KbReactionStageSvg entry={selectedKbEntry} stepIndex={safeStepIdx} isDark={isDark} />

          {activeKbStep && (
            <div className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-semibold text-slate-100 text-[calc(0.6875rem*var(--cb-text-scale))] min-w-[140px] flex-1">
                  步骤 {safeStepIdx + 1}：{activeKbStep.title}
                </span>
                <span className="px-1.5 py-0.5 rounded cb-bg-accent-soft cb-text-accent font-mono text-[calc(0.625rem*var(--cb-text-scale))] shrink-0">
                  {activeKbStep.arrowSummary}
                </span>
              </div>
              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 leading-relaxed">
                {activeKbStep.detail}
              </div>
              <div className="pt-1 border-t border-slate-800/80 space-y-1 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300">
                <div><span className="text-slate-400">条件说明：</span>{selectedKbEntry.conditionsNote}</div>
                <div><span className="text-slate-400">区域/立体选择性：</span>{selectedKbEntry.selectivity}</div>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-1 text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400 font-mono">
                <span>ΔH‡ ≈ {selectedKbEntry.typicalDeltaHKj} kJ/mol</span>
                <span>ΔS‡ ≈ {selectedKbEntry.typicalDeltaSJ} J/(mol·K)</span>
                <span className="ml-auto">参考：{selectedKbEntry.sourceRef}</span>
              </div>
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-1.5">
          <div className="min-w-[160px] flex-1">
            <div className="font-semibold text-slate-100 text-xs leading-snug">{activeEntry.titleZh}</div>
            <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-mono cb-text-accent mt-0.5 break-words">
              {activeEntry.equationSummary}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 max-w-full">
            <button
              type="button"
              onClick={() => {
                useWorkspaceStore.getState().addFavoriteEntry({
                  kind: 'atlas',
                  title: activeEntry.titleZh,
                  subtitle: activeEntry.equationSummary,
                  folder: '机理图谱',
                  payload: {
                    atlasId: activeEntry.id,
                    nameZh: activeEntry.titleZh,
                    nameEn: activeEntry.titleEn,
                    category: activeEntry.domain,
                    reactionFormula: activeEntry.equationSummary,
                  },
                });
              }}
              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-200 whitespace-nowrap"
              title="收藏此机理图谱（独立保存至收藏夹）"
            >
              收藏图谱
            </button>
            <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[calc(0.625rem*var(--cb-text-scale))] cb-text-warn">
              {activeEntry.electronKindLabel}
            </span>
          </div>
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
                    ? 'cb-block-active font-semibold'
                    : 'cb-btn-secondary'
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
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded cb-bg-success-soft hover:cb-bg-success-soft-hover border cb-border-success-soft cb-text-success text-[calc(0.625rem*var(--cb-text-scale))]"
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
          {selectedKbEntry && (
            <div className="pt-1 border-t border-slate-800/70 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300">
              <span className="cb-text-success font-mono">
                ΔH‡ ≈ {selectedKbEntry.typicalDeltaHKj} kJ/mol · ΔS‡ ≈ {selectedKbEntry.typicalDeltaSJ} J/(mol·K)
              </span>
              <span className="mx-1.5">|</span>
              <span>{selectedKbEntry.selectivity}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">
            <span>红实头箭头 = 2e 电子对转移</span>
            <span>橙半钩箭头 = 1e 单电子鱼钩</span>
            <span>虚线键 = 形成/断裂中</span>
            <span className="ml-auto font-mono">参考：{activeEntry.sourceRef}</span>
          </div>
        </div>
      </div>
    );
  };

  if (compact) {
    return renderStageBody();
  }

  const showKbList = domain === 'kb';

  const bodyGrid = (
        <div className="flex-1 min-h-0 grid grid-cols-12 overflow-hidden">
          {/* 左侧图谱与 189+ 机理库索引 */}
          <div className="col-span-4 border-r border-slate-800 flex flex-col overflow-hidden bg-slate-950/40">
            <div className="p-2 border-b border-slate-800 space-y-1.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  {...searchInputProps}
                  placeholder={`搜索 ${MECHANISM_VISUAL_ATLAS.length} 套精绘 + ${kbEntries.length} 条反应机理…`}
                  className="cb-search-input w-full pl-8 pr-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 text-[calc(0.6875rem*var(--cb-text-scale))] focus:outline-none focus:cb-border-accent"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: `精绘 (${allEntries.length})` },
                    { id: 'carbene', label: '卡宾 / 自由基' },
                    { id: 'organic', label: '经典有机' },
                    { id: 'inorganic', label: '无机机理' },
                    { id: 'kb', label: `全部机理库 (${kbEntries.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDomain(tab.id)}
                    className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] ${
                      domain === tab.id
                        ? 'cb-block-active font-semibold'
                        : 'cb-btn-secondary'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {showKbList && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setKbCategory('全部')}
                    className={`px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] ${
                      kbCategory === '全部'
                        ? 'cb-bg-success-soft border cb-border-success-soft cb-text-success font-semibold'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    全部分类
                  </button>
                  {KB_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setKbCategory(cat)}
                      className={`px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] ${
                        kbCategory === cat
                          ? 'cb-bg-success-soft border cb-border-success-soft cb-text-success font-semibold'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {cat.split(' ')[0]}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
              {showKbList ? (
                filteredKbEntries.map((kb) => {
                  const isCur = selectedKbId === kb.id;
                  const hasAtlas = Boolean(KB_TO_ATLAS_ID[kb.id]);
                  return (
                    <button
                      key={kb.id}
                      type="button"
                      onClick={() => {
                        setSelectedKbId(kb.id);
                        setStepIdx(0);
                        setPlaying(false);
                      }}
                      className={`w-full text-left px-3 py-2 transition-colors ${
                        isCur ? 'cb-bg-accent-soft border-l-2 cb-border-accent-soft' : 'hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-slate-100 truncate">{kb.nameZh}</span>
                        <span
                          className={`px-1.5 py-0 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono shrink-0 ${
                            hasAtlas
                              ? 'cb-bg-success-soft cb-text-success'
                              : 'cb-bg-accent-soft cb-text-accent'
                          }`}
                        >
                          {hasAtlas ? '精绘' : 'KB'}
                        </span>
                      </div>
                      <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5 truncate">
                        {kb.typicalReagents} · {kb.steps.length} 步
                      </div>
                    </button>
                  );
                })
              ) : (
                <>
                  {filteredAtlases.map((item) => {
                    const isCur = !selectedKbId && item.id === activeEntry.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedKbId(null);
                          setSelectedId(item.id);
                          setStepIdx(0);
                          setPlaying(false);
                        }}
                        className={`w-full text-left px-3 py-2.5 transition-colors ${
                          isCur ? 'cb-bg-accent-soft border-l-2 cb-border-accent-soft' : 'hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="font-semibold text-slate-100 truncate">{item.titleZh}</div>
                        <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5 truncate">
                          {item.electronKindLabel} · {item.steps.length} 步
                        </div>
                      </button>
                    );
                  })}
                  {qLower && filteredKbEntries.length > 0 && (
                    <>
                      <div className="px-3 py-1.5 bg-slate-950/70 text-[calc(0.625rem*var(--cb-text-scale))] cb-text-accent font-semibold flex items-center gap-1">
                        <BookOpen className="w-3 h-3" />
                        机理库匹配 ({filteredKbEntries.length})
                      </div>
                      {filteredKbEntries.slice(0, 20).map((kb) => {
                        const isCur = selectedKbId === kb.id;
                        return (
                          <button
                            key={kb.id}
                            type="button"
                            onClick={() => {
                              setSelectedKbId(kb.id);
                              setStepIdx(0);
                              setPlaying(false);
                            }}
                            className={`w-full text-left px-3 py-2 transition-colors ${
                              isCur ? 'cb-bg-accent-soft border-l-2 cb-border-accent-soft' : 'hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="font-semibold text-slate-100 truncate">{kb.nameZh}</div>
                            <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 mt-0.5 truncate">
                              {kb.typicalReagents}
                            </div>
                          </button>
                        );
                      })}
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {/* 右侧可视化分步机理 */}
          <div className="col-span-8 overflow-y-auto p-4">
            {renderStageBody()}
          </div>
        </div>
  );

  if (embedded) return bodyGrid;

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose?.();
      }}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-5xl h-[85vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 cb-text-accent shrink-0" />
            <span className="font-semibold text-sm text-slate-100 truncate">
              教材级分步机理图谱（卡宾 / 自由基 / 有机 / 无机）
            </span>
            <span className="px-2 py-0.5 rounded cb-bg-accent-soft cb-text-accent font-mono text-[calc(0.6875rem*var(--cb-text-scale))] shrink-0">
              {MECHANISM_VISUAL_ATLAS.length} 套精绘弯箭头 · {kbEntries.length} 条反应机理库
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
        {bodyGrid}
      </div>
    </div>
  );
};
