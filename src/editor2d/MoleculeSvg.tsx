import React from 'react';
import { elementByNum } from '../kernel/localKernel';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { getThemedElementColor, resolveTheme } from '../theme/themes';
import type { AtomNode, BondEdge, ChemGraph, CurvedArrowOp } from '../kernel/types';
import {
  chargeToHeatmapColor,
  computeArrowEndpoints,
  computeCurvedArrowPath,
  computeDoubleBondLayout,
  computeLonePairDots,
  formatAtomLabel,
  getAtomPos,
} from './geometry';

interface MoleculeSvgProps {
  graph: ChemGraph;
  draftArrows?: CurvedArrowOp[];
  showLonePairs?: boolean;
  showGasteigerHeatmap?: boolean;
  showHbdHbaBadges?: boolean;
  showAtomIds?: boolean;
  hoveredAtomId?: number | null;
  hoveredBondId?: number | null;
  interactive?: boolean;
  onAtomPointerDown?: (atom: AtomNode, e: React.PointerEvent) => void;
  onAtomPointerEnter?: (atom: AtomNode) => void;
  onAtomPointerLeave?: () => void;
  onBondPointerDown?: (bond: BondEdge, e: React.PointerEvent) => void;
  onBondPointerEnter?: (bond: BondEdge) => void;
  onBondPointerLeave?: () => void;
}

function renderChargeBadge(fc: number): string {
  if (fc === 0) return '';
  if (fc === 1) return '+';
  if (fc === -1) return '−';
  return fc > 0 ? `${fc}+` : `${Math.abs(fc)}−`;
}

export const MoleculeSvg: React.FC<MoleculeSvgProps> = ({
  graph,
  draftArrows = [],
  showLonePairs = true,
  showGasteigerHeatmap = false,
  showHbdHbaBadges = true,
  showAtomIds = false,
  hoveredAtomId = null,
  hoveredBondId = null,
  interactive = false,
  onAtomPointerDown,
  onAtomPointerEnter,
  onAtomPointerLeave,
  onBondPointerDown,
  onBondPointerEnter,
  onBondPointerLeave,
}) => {
  const themeId = useWorkspaceStore((s) => s.themeId);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const isDark = resolveTheme(themeId, customColors).isDark;
  const atomMap = new Map<number, AtomNode>();
  graph.atoms.forEach((a) => atomMap.set(a.id, a));

  const hbdSet = new Set(graph.overlays.hbd_atoms);
  const hbaSet = new Set(graph.overlays.hba_atoms);
  const diagMap = new Map(graph.overlays.diagnostics.map((d) => [d.atom_id, d]));

  return (
    <g>
      {/* 1. Gasteiger 电荷热图底层光晕 */}
      {showGasteigerHeatmap &&
        graph.atoms.map((atom, idx) => {
          const q = graph.overlays.partial_charges[idx] ?? 0;
          return (
            <circle
              key={`heat-${atom.id}`}
              cx={atom.pos_2d[0]}
              cy={atom.pos_2d[1]}
              r={24}
              fill={chargeToHeatmapColor(q)}
              className="pointer-events-none"
            />
          );
        })}

      {/* 2. 弯箭头草稿态虚线成键预览 */}
      {draftArrows.map((op, idx) => {
        if (!('NewBond' in op.target)) return null;
        const [u, v] = op.target.NewBond;
        const pu = getAtomPos(graph, u);
        const pv = getAtomPos(graph, v);
        if (!pu || !pv) return null;
        return (
          <line
            key={`preview-bond-${idx}`}
            x1={pu[0]}
            y1={pu[1]}
            x2={pv[0]}
            y2={pv[1]}
            stroke="var(--cb-accent)"
            strokeWidth={2.5}
            strokeDasharray="6 4"
            opacity={0.75}
            className="pointer-events-none"
          />
        );
      })}

      {/* 3. 化学键渲染（含单/双/三键与楔形/虚线立体键 + 中点命中区） */}
      {graph.bonds.map((bond) => {
        const a = atomMap.get(bond.from);
        const b = atomMap.get(bond.to);
        if (!a || !b) return null;

        const [x1, y1] = a.pos_2d;
        const [x2, y2] = b.pos_2d;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const isHovered = hoveredBondId === bond.id;
        const strokeColor = isHovered ? 'var(--cb-accent)' : 'var(--cb-bond)';

        const renderLines = () => {
          if (bond.order === 1 && bond.stereo === 'Wedge') {
            const wx = nx * 5.2;
            const wy = ny * 5.2;
            const pts = `${x1},${y1} ${x2 + wx},${y2 + wy} ${x2 - wx},${y2 - wy}`;
            return <polygon points={pts} fill={strokeColor} />;
          }
          if (bond.order === 1 && bond.stereo === 'Dash') {
            const steps = 6;
            return (
              <g>
                {Array.from({ length: steps }, (_, i) => {
                  const t = (i + 1) / (steps + 1);
                  const px = x1 + dx * t;
                  const py = y1 + dy * t;
                  const hw = 1.5 + t * 4.0;
                  return (
                    <line
                      key={i}
                      x1={px + nx * hw}
                      y1={py + ny * hw}
                      x2={px - nx * hw}
                      y2={py - ny * hw}
                      stroke={strokeColor}
                      strokeWidth={1.8}
                      strokeLinecap="round"
                    />
                  );
                })}
              </g>
            );
          }

          if (bond.order === 2) {
            const layout = computeDoubleBondLayout(graph, bond, nx, ny);
            if (layout.mode === 'inner') {
              const gap = 5.6 * layout.side;
              const ix1 = x1 + dx * layout.trimStart + nx * gap;
              const iy1 = y1 + dy * layout.trimStart + ny * gap;
              const ix2 = x1 + dx * (1 - layout.trimEnd) + nx * gap;
              const iy2 = y1 + dy * (1 - layout.trimEnd) + ny * gap;
              return (
                <g>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={strokeColor}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  />
                  <line
                    x1={ix1}
                    y1={iy1}
                    x2={ix2}
                    y2={iy2}
                    stroke={strokeColor}
                    strokeWidth={2.0}
                    strokeLinecap="round"
                  />
                </g>
              );
            }
            const off = 3.0;
            return (
              <g>
                <line
                  x1={x1 + nx * off}
                  y1={y1 + ny * off}
                  x2={x2 + nx * off}
                  y2={y2 + ny * off}
                  stroke={strokeColor}
                  strokeWidth={2.1}
                  strokeLinecap="round"
                />
                <line
                  x1={x1 - nx * off}
                  y1={y1 - ny * off}
                  x2={x2 - nx * off}
                  y2={y2 - ny * off}
                  stroke={strokeColor}
                  strokeWidth={2.1}
                  strokeLinecap="round"
                />
              </g>
            );
          }

          if (bond.order === 3) {
            const off = 4.6;
            const t1 = 0.08;
            const t2 = 0.92;
            const sx1 = x1 + dx * t1;
            const sy1 = y1 + dy * t1;
            const sx2 = x1 + dx * t2;
            const sy2 = y1 + dy * t2;
            return (
              <g>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth={2.1}
                  strokeLinecap="round"
                />
                <line
                  x1={sx1 + nx * off}
                  y1={sy1 + ny * off}
                  x2={sx2 + nx * off}
                  y2={sy2 + ny * off}
                  stroke={strokeColor}
                  strokeWidth={1.9}
                  strokeLinecap="round"
                />
                <line
                  x1={sx1 - nx * off}
                  y1={sy1 - ny * off}
                  x2={sx2 - nx * off}
                  y2={sy2 - ny * off}
                  stroke={strokeColor}
                  strokeWidth={1.9}
                  strokeLinecap="round"
                />
              </g>
            );
          }

          return (
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={strokeColor}
              strokeWidth={2.2}
              strokeLinecap="round"
            />
          );
        };

        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;

        return (
          <g
            key={`bond-${bond.id}`}
            className={interactive ? 'cursor-pointer' : undefined}
            onPointerDown={interactive ? (e) => onBondPointerDown?.(bond, e) : undefined}
            onPointerEnter={interactive ? () => onBondPointerEnter?.(bond) : undefined}
            onPointerLeave={interactive ? () => onBondPointerLeave?.() : undefined}
          >
            {renderLines()}
            {/* 隐形宽命中条 + 悬停键中点指示圆（供弯箭头拾取或升键级） */}
            {interactive && (
              <>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="transparent"
                  strokeWidth={16}
                />
                {isHovered && (
                  <circle
                    cx={mx}
                    cy={my}
                    r={5.5}
                    fill="#0ea5e9"
                    fillOpacity={0.35}
                    stroke="var(--cb-accent)"
                    strokeWidth={1.5}
                  />
                )}
              </>
            )}
          </g>
        );
      })}

      {/* 4. 原子节点（元素符号、隐式氢智能排布、孤对电子、形式电荷、HBD/HBA 与诊断环） */}
      {graph.atoms.map((atom, idx) => {
        const [x, y] = atom.pos_2d;
        const elem = elementByNum(atom.atomic_num);
        const neighborCoords: Array<[number, number]> = graph.bonds
          .filter((b) => b.from === atom.id || b.to === atom.id)
          .map((b) => atomMap.get(b.from === atom.id ? b.to : b.from))
          .filter((n): n is AtomNode => Boolean(n))
          .map((n) => n.pos_2d);

        const { text } = formatAtomLabel(atom, neighborCoords);
        const isHovered = hoveredAtomId === atom.id;
        const diag = diagMap.get(atom.id);
        const chargeText = renderChargeBadge(atom.formal_charge);
        const lpDots = showLonePairs ? computeLonePairDots(atom, neighborCoords) : [];
        const partialQ = graph.overlays.partial_charges[idx];
        const isHbd = showHbdHbaBadges && hbdSet.has(atom.id);
        const isHba = showHbdHbaBadges && hbaSet.has(atom.id);

        return (
          <g
            key={`atom-${atom.id}`}
            className={interactive ? 'cursor-pointer' : undefined}
            onPointerDown={interactive ? (e) => onAtomPointerDown?.(atom, e) : undefined}
            onPointerEnter={interactive ? () => onAtomPointerEnter?.(atom) : undefined}
            onPointerLeave={interactive ? () => onAtomPointerLeave?.() : undefined}
          >
            {/* 诊断提示环 */}
            {diag && (
              <circle
                cx={x}
                cy={y}
                r={17}
                fill="none"
                stroke={diag.severity === 'Error' ? '#f43f5e' : '#f59e0b'}
                strokeWidth={2}
                strokeDasharray="4 2"
              />
            )}

            {/* 悬停高亮环 */}
            {isHovered && (
              <circle
                cx={x}
                cy={y}
                r={15}
                fill="var(--cb-accent)"
                fillOpacity={0.18}
                stroke="var(--cb-accent)"
                strokeWidth={1.5}
              />
            )}

            {/* 原子标签底遮罩（避免化学键穿过文字） */}
            {text && (
              <circle
                cx={x}
                cy={y}
                r={text.length > 2 ? 14 : 11}
                fill="var(--cb-mol-bg)"
              />
            )}

            {/* 原子符号文本 */}
            {text && (
              <text
                x={x}
                y={y + 5}
                textAnchor="middle"
                fill={getThemedElementColor(atom.atomic_num, elem.color, isDark)}
                fontSize={14}
                fontWeight={700}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                className="pointer-events-none"
              >
                {text}
              </text>
            )}

            {/* 孤对电子点对 / 自由基单点 */}
            {lpDots.map(([dx, dy], dIdx) => (
              <circle
                key={`lp-${atom.id}-${dIdx}`}
                cx={dx}
                cy={dy}
                r={2.1}
                fill={atom.radical_electrons > 0 && dIdx === lpDots.length - 1 ? '#d97706' : 'var(--cb-accent)'}
                className="pointer-events-none"
              />
            ))}

            {/* 形式电荷徽章 */}
            {chargeText && (
              <g transform={`translate(${x + 13}, ${y - 12})`} className="pointer-events-none">
                <circle
                  r={7.5}
                  fill={atom.formal_charge > 0 ? '#0284c7' : '#e11d48'}
                  stroke="#0b1120"
                  strokeWidth={1.2}
                />
                <text
                  y={3.5}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize={10}
                  fontWeight={700}
                >
                  {chargeText}
                </text>
              </g>
            )}

            {/* Gasteiger 部分电荷数值 */}
            {showGasteigerHeatmap && typeof partialQ === 'number' && (
              <text
                x={x}
                y={y + 24}
                textAnchor="middle"
                fill={partialQ < 0 ? '#fca5a5' : '#7dd3fc'}
                fontSize={9.5}
                fontFamily="ui-monospace, monospace"
                className="pointer-events-none"
              >
                {partialQ >= 0 ? `+${partialQ.toFixed(2)}` : partialQ.toFixed(2)}
              </text>
            )}

            {/* HBD / HBA 角标 */}
            {(isHbd || isHba) && (
              <text
                x={x - 14}
                y={y - 12}
                textAnchor="middle"
                fill={isHbd ? '#34d399' : '#c084fc'}
                fontSize={8.5}
                fontWeight={700}
                className="pointer-events-none"
              >
                {isHbd && isHba ? 'D/A' : isHbd ? 'HBD' : 'HBA'}
              </text>
            )}

            {/* 可选原子编号 */}
            {showAtomIds && (
              <text
                x={x + 14}
                y={y + 15}
                fill="#64748b"
                fontSize={9}
                fontFamily="ui-monospace, monospace"
                className="pointer-events-none"
              >
                #{atom.id}
              </text>
            )}

            {/* 隐形命中圆 */}
            {interactive && <circle cx={x} cy={y} r={16} fill="transparent" />}
          </g>
        );
      })}

      {/* 5. 弯箭头草稿渲染（2e 实心箭头 / 1e 鱼钩单侧箭羽） */}
      {draftArrows.map((op, idx) => {
        const endpoints = computeArrowEndpoints(graph, op);
        if (!endpoints) return null;
        const { path, tipAngle, tipPoint } = computeCurvedArrowPath(
          endpoints.start,
          endpoints.end
        );
        const color = op.electrons === 2 ? '#f59e0b' : '#22d3ee';
        const deg = (tipAngle * 180) / Math.PI;

        return (
          <g key={`arrow-${idx}`} className="pointer-events-none">
            <path
              d={path}
              fill="none"
              stroke={color}
              strokeWidth={2.2}
              strokeLinecap="round"
            />
            <g transform={`translate(${tipPoint[0]}, ${tipPoint[1]}) rotate(${deg})`}>
              {op.electrons === 2 ? (
                <polygon points="0,0 -10,-4.2 -7.5,0 -10,4.2" fill={color} />
              ) : (
                /* 单电子鱼钩半箭头 */
                <path
                  d="M 0 0 L -10 -5 L -7 0 Z"
                  fill={color}
                />
              )}
            </g>
          </g>
        );
      })}
    </g>
  );
};
