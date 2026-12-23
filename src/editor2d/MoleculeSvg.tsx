import React from 'react';
import { elementByNum } from '../kernel/localKernel';
import { analyzeDelocalizedPiSystems } from '../kernel/delocalizedPi';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { getThemedElementColor, resolveTheme } from '../theme/themes';
import type { AtomNode, BondEdge, ChemGraph, CurvedArrowOp } from '../kernel/types';
import {
  chargeToHeatmapColor,
  clipBondEndpoints,
  computeArrowEndpoints,
  computeAtomLabelLayout,
  computeCenteredDoubleBondLines,
  computeCurvedArrowPath,
  computeDoubleBondLayout,
  computeLonePairDots,
  expandGraphHydrogensForDisplay,
  fukuiToHeatmapColor,
  getAtomPos,
  getMetalLonePairPolicy,
  resolveAtomDisplayFlags,
  buildForceShowCarbonSet,
  type AtomLabelLayout,
  type CustomAtomDisplayOptions,
  type HydrogenDisplayMode,
} from './geometry';
import {
  resolveMoleculeBadgePlacements,
  type AtomBadgeRequest,
} from './labelCollisionResolver';

interface MoleculeSvgProps {
  graph: ChemGraph;
  hydrogenDisplayMode?: HydrogenDisplayMode;
  customAtomDisplay?: CustomAtomDisplayOptions;
  draftArrows?: CurvedArrowOp[];
  showLonePairs?: boolean;
  showFormalCharges?: boolean;
  showDelocalizedPi?: boolean;
  showGasteigerHeatmap?: boolean;
  heatmapMode?: 'none' | 'gasteiger' | 'fukui-nuc' | 'fukui-elec';
  showHbdHbaBadges?: boolean;
  showAtomIds?: boolean;
  showCipLabels?: boolean;
  cipAtoms?: Array<{ atomId: number; label: 'R' | 'S' | 'r' | 's' }>;
  cipBonds?: Array<{ bondId: number; label: 'E' | 'Z' }>;
  highlightedAtomIds?: number[];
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
  graph: rawGraph,
  hydrogenDisplayMode: hydrogenDisplayModeProp,
  customAtomDisplay: customAtomDisplayProp,
  draftArrows = [],
  showLonePairs = true,
  showFormalCharges = true,
  showDelocalizedPi = false,
  showGasteigerHeatmap = false,
  heatmapMode,
  showHbdHbaBadges = true,
  showAtomIds = false,
  showCipLabels = false,
  cipAtoms,
  cipBonds,
  highlightedAtomIds = [],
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
  const storeHydrogenDisplayMode = useWorkspaceStore((s) => s.hydrogenDisplayMode);
  const storeCustomAtomDisplay = useWorkspaceStore((s) => s.customAtomDisplay);
  const effectiveHMode = hydrogenDisplayModeProp ?? storeHydrogenDisplayMode;
  const effectiveCustomAtomDisplay = customAtomDisplayProp ?? storeCustomAtomDisplay;
  const { showSkeletonCarbon } = resolveAtomDisplayFlags(
    effectiveHMode,
    effectiveCustomAtomDisplay
  );
  const graph = React.useMemo(
    () =>
      expandGraphHydrogensForDisplay(
        rawGraph,
        effectiveHMode,
        effectiveCustomAtomDisplay
      ),
    [rawGraph, effectiveHMode, effectiveCustomAtomDisplay]
  );
  const isDark = resolveTheme(themeId, customColors).isDark;
  const delocalizedPi = React.useMemo(
    () => (showDelocalizedPi ? analyzeDelocalizedPiSystems(rawGraph) : null),
    [showDelocalizedPi, rawGraph]
  );
  const atomMap = new Map<number, AtomNode>();
  graph.atoms.forEach((a) => atomMap.set(a.id, a));

  const hbdSet = new Set(graph.overlays.hbd_atoms);
  const hbaSet = new Set(graph.overlays.hba_atoms);
  const highlightSet = new Set(highlightedAtomIds);
  const cipAtomMap = new Map((cipAtoms ?? []).map((c) => [c.atomId, c.label]));
  const cipBondMap = new Map((cipBonds ?? []).map((c) => [c.bondId, c.label]));
  const diagMap = new Map(graph.overlays.diagnostics.map((d) => [d.atom_id, d]));

  // 预先为每个原子计算 IUPAC/ACS 教材级标签布局（重原子锚定 + 链内杂原子垂直堆叠 H + 键裁剪包围盒）
  const neighborMap = new Map<number, { coords: Array<[number, number]>; orders: number[] }>();
  for (const a of graph.atoms) {
    neighborMap.set(a.id, { coords: [], orders: [] });
  }
  for (const b of graph.bonds) {
    const u = atomMap.get(b.from);
    const v = atomMap.get(b.to);
    if (!u || !v) continue;
    neighborMap.get(b.from)?.coords.push(v.pos_2d);
    neighborMap.get(b.from)?.orders.push(b.order);
    neighborMap.get(b.to)?.coords.push(u.pos_2d);
    neighborMap.get(b.to)?.orders.push(b.order);
  }
  const labelLayouts = new Map<number, AtomLabelLayout>();
  const lonePairsByAtom = new Map<number, Array<[number, number]>>();
  const badgeRequests: AtomBadgeRequest[] = [];
  // 开启大 π 键显示时，仅对非碳杂原子中心离域自由基（如 NO₂、ClO₂）将成单电子迁移到中心原子外侧；
  // 全碳烯丙基自由基（CH₂=CH–CH₂·）由 Hückel MO 决定 SOMO 节面在中心碳、自旋密度在两端碳，严禁误迁至中心碳。
  const delocRadicalCenterIds = new Set<number>();
  const delocRadicalTerminalIds = new Set<number>();
  // 离域大 π 键下等价端基杂原子的电荷与孤对电子均分（消除如 SO₄²⁻ 4 条等价离域键却只标 2 个 ⊖ 与 3/2 混排孤对电子的矛盾）
  const delocSharedChargeMap = new Map<number, { text: string; isPositive: boolean }>();
  const delocEqualLpMap = new Map<number, number>();
  const formatSharedChargeText = (netQ: number, count: number): string => {
    const absQ = Math.abs(netQ);
    const sign = netQ > 0 ? '+' : '−';
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
    const g = gcd(absQ, count);
    const num = absQ / g;
    const den = count / g;
    if (den === 1) return num === 1 ? sign : `${num}${sign}`;
    if (num === 1 && den === 2) return `½${sign}`;
    if (num === 1 && den === 3) return `⅓${sign}`;
    if (num === 2 && den === 3) return `⅔${sign}`;
    if (num === 1 && den === 4) return `¼${sign}`;
    if (num === 3 && den === 4) return `¾${sign}`;
    return `${num}/${den}${sign}`;
  };
  if (showDelocalizedPi && delocalizedPi) {
    for (const grp of delocalizedPi.acyclicGroups) {
      const center = atomMap.get(grp.centerAtomId);
      const terms = grp.atomIds
        .filter((id) => id !== grp.centerAtomId)
        .map((id) => atomMap.get(id))
        .filter((x): x is AtomNode => Boolean(x));
      if (terms.length >= 2) {
        const charges = terms.map((t) => t.formal_charge ?? 0);
        const allSameCharge = charges.every((q) => q === charges[0]);
        const sumQ = charges.reduce((s, q) => s + q, 0);
        if (!allSameCharge && sumQ !== 0) {
          const sharedText = formatSharedChargeText(sumQ, terms.length);
          for (const t of terms) {
            delocSharedChargeMap.set(t.id, { text: sharedText, isPositive: sumQ > 0 });
          }
          // 所有等价端基统一显示最小局域孤对电子数（非成键 σ/p 孤对），π 电子由离域虚线表达
          const minLp = Math.min(...terms.map((t) => Math.max(0, t.lone_pairs ?? 0)));
          for (const t of terms) {
            delocEqualLpMap.set(t.id, minLp);
          }
        }
      }
      if (!center || center.atomic_num === 6 || (center.radical_electrons ?? 0) > 0) continue;
      const radTerm = terms.find((t) => (t.radical_electrons ?? 0) === 1);
      if (radTerm && terms.length >= 2) {
        delocRadicalCenterIds.add(center.id);
        delocRadicalTerminalIds.add(radTerm.id);
      }
    }
  }
  const activeHeatmapMode: 'none' | 'gasteiger' | 'fukui-nuc' | 'fukui-elec' =
    heatmapMode ?? (showGasteigerHeatmap ? 'gasteiger' : 'none');

  // 结合局部极性与反键位点校正的展示用福井指数（解决 xTB σ*(C-X)/(H-X) 反键向卤素过拟合，以及单质/对称分子视觉过强）
  const displayFukui = (() => {
    if (activeHeatmapMode !== 'fukui-nuc' && activeHeatmapMode !== 'fukui-elec') return null;
    const rawArr =
      activeHeatmapMode === 'fukui-nuc'
        ? graph.overlays.fukui_nucleophilic
        : graph.overlays.fukui_electrophilic;
    if (!rawArr || rawArr.length === 0) return null;
    const n = graph.atoms.length;
    if (n === 0) return null;
    const raw = graph.atoms.map((_, i) => Math.max(0, rawArr[i] ?? 0));
    const rawMax = Math.max(0, ...raw);
    if (rawMax <= 1e-4) return null;

    const charges = graph.atoms.map((a, i) => {
      const q = graph.overlays.partial_charges[i];
      return typeof q === 'number' ? q : (a.formal_charge ?? 0);
    });
    const minQ = Math.min(...charges);
    const maxQ = Math.max(...charges);
    const minRaw = Math.min(...raw);
    const allSameZ = graph.atoms.every(
      (a) => a.atomic_num === graph.atoms[0].atomic_num && a.formal_charge === graph.atoms[0].formal_charge
    );
    const isUniform =
      n === 1 || (allSameZ && maxQ - minQ < 0.02 && rawMax > 0 && minRaw / rawMax > 0.88);

    const adj = [...raw];
    if (!isUniform) {
      const idToIdx = new Map<number, number>();
      graph.atoms.forEach((a, i) => idToIdx.set(a.id, i));
      const adjList: number[][] = graph.atoms.map(() => []);
      for (const b of graph.bonds) {
        const u = idToIdx.get(b.from);
        const v = idToIdx.get(b.to);
        if (u !== undefined && v !== undefined) {
          adjList[u].push(v);
          adjList[v].push(u);
        }
      }

      // 亲电模式 (f+)：将带负电末端卤素/杂原子上的 σ* 反键权重向其相连的带正电碳/氢/金属中心转移
      if (activeHeatmapMode === 'fukui-elec') {
        const transfers = new Array<number>(n).fill(0);
        for (let i = 0; i < n; i++) {
          const a = graph.atoms[i];
          const isTerminalElectronegative =
            adjList[i].length === 1 &&
            a.formal_charge <= 0 &&
            charges[i] < -0.04 &&
            (a.atomic_num === 9 ||
              a.atomic_num === 17 ||
              a.atomic_num === 35 ||
              a.atomic_num === 53 ||
              a.atomic_num === 8 ||
              a.atomic_num === 7);
          if (!isTerminalElectronegative) continue;
          const nb = adjList[i][0];
          if (charges[nb] > charges[i] + 0.08) {
            const shift = adj[i] * 0.72;
            transfers[i] -= shift;
            transfers[nb] += shift;
          }
        }
        for (let i = 0; i < n; i++) {
          adj[i] = Math.max(0.001, adj[i] + transfers[i]);
        }
      }

      // 静电/极性调制（Klopman-Salem 轨道-电荷双控：f+ 偏好 δ+ 中心，f- 偏好 δ- 中心）
      for (let i = 0; i < n; i++) {
        const q = charges[i];
        const fc = graph.atoms[i].formal_charge ?? 0;
        const signed = activeHeatmapMode === 'fukui-elec' ? q + fc * 0.4 : -(q + fc * 0.4);
        const factor = Math.exp(Math.max(-1.6, Math.min(1.8, signed * 3.6)));
        adj[i] = Math.max(0, adj[i] * factor);
      }
    }

    const sumAdj = adj.reduce((s, v) => s + v, 0) || 1;
    const values = adj.map((v) => v / sumAdj);
    const max = Math.max(0, ...values);
    return { values, max, isUniform };
  })();

  const forceCarbonIds = buildForceShowCarbonSet(graph);
  for (let atomIdx = 0; atomIdx < graph.atoms.length; atomIdx++) {
    const a = graph.atoms[atomIdx];
    const nb = neighborMap.get(a.id)!;
    const layout = computeAtomLabelLayout(
      a,
      nb.coords,
      nb.orders,
      showSkeletonCarbon || forceCarbonIds.has(a.id)
    );
    labelLayouts.set(a.id, layout);
    if (showLonePairs) {
      const equalizedLp = delocEqualLpMap.get(a.id);
      const effectiveAtom: AtomNode = delocRadicalCenterIds.has(a.id)
        ? { ...a, radical_electrons: 1, lone_pairs: 0 }
        : delocRadicalTerminalIds.has(a.id)
          ? { ...a, radical_electrons: 0, lone_pairs: Math.max(2, a.lone_pairs) }
          : equalizedLp !== undefined
            ? { ...a, lone_pairs: equalizedLp }
            : a;
      lonePairsByAtom.set(a.id, computeLonePairDots(effectiveAtom, nb.coords, 18, layout.hPlacement));
    }
    if (a.formal_charge !== 0 || delocSharedChargeMap.has(a.id)) {
      const sharedInfo = delocSharedChargeMap.get(a.id);
      badgeRequests.push({
        atomId: a.id,
        kind: 'charge',
        width: sharedInfo && sharedInfo.text.length >= 3 ? 19 : 15,
        height: 15,
        baseRadius: 17,
        preferAngle: -Math.PI / 4,
      });
    }
    if (showCipLabels && cipAtomMap.has(a.id)) {
      badgeRequests.push({
        atomId: a.id,
        kind: 'cip',
        width: 22,
        height: 14,
        baseRadius: 21,
      });
    }
    if (showHbdHbaBadges && (hbdSet.has(a.id) || hbaSet.has(a.id))) {
      badgeRequests.push({
        atomId: a.id,
        kind: 'hbdHba',
        width: 22,
        height: 11,
        baseRadius: 22,
      });
    }
    if (showAtomIds) {
      badgeRequests.push({
        atomId: a.id,
        kind: 'atomId',
        width: 18,
        height: 10,
        baseRadius: 20,
        preferAngle: Math.PI / 4,
      });
    }
    const pqVal = graph.overlays.partial_charges[atomIdx];
    const shouldShowChargeBadge =
      activeHeatmapMode === 'gasteiger' && typeof pqVal === 'number';
    const fVal = displayFukui ? displayFukui.values[atomIdx] : undefined;
    const fRel = displayFukui && displayFukui.max > 1e-4 && typeof fVal === 'number' ? fVal / displayFukui.max : 0;
    const shouldShowFukuiBadge =
      (activeHeatmapMode === 'fukui-nuc' || activeHeatmapMode === 'fukui-elec') &&
      displayFukui !== null &&
      typeof fVal === 'number' &&
      (displayFukui.isUniform ? graph.atoms.length <= 2 : fRel >= 0.22);
    if (shouldShowChargeBadge || shouldShowFukuiBadge) {
      const lbl = labelLayouts.get(a.id);
      badgeRequests.push({
        atomId: a.id,
        kind: 'partialCharge',
        width: 30,
        height: 11,
        baseRadius: lbl?.hPlacement === 'bottom' ? 32 : 24,
        preferAngle: Math.PI / 2,
      });
    }
  }
  const badgePlacements = resolveMoleculeBadgePlacements(
    graph,
    labelLayouts,
    lonePairsByAtom,
    badgeRequests
  );

  // 检测三维笼状/桥环投影中的非邻接键交叉，为“前景键”生成 ChemDraw 风格白色断口护套，突出 3D 纵深层次
  const crossingOverBonds = new Set<number>();
  for (let i = 0; i < graph.bonds.length; i++) {
    const bi = graph.bonds[i];
    const ai1 = atomMap.get(bi.from);
    const ai2 = atomMap.get(bi.to);
    if (!ai1 || !ai2) continue;
    for (let j = i + 1; j < graph.bonds.length; j++) {
      const bj = graph.bonds[j];
      if (
        bi.from === bj.from ||
        bi.from === bj.to ||
        bi.to === bj.from ||
        bi.to === bj.to
      ) {
        continue;
      }
      const aj1 = atomMap.get(bj.from);
      const aj2 = atomMap.get(bj.to);
      if (!aj1 || !aj2) continue;
      const [x1, y1] = ai1.pos_2d;
      const [x2, y2] = ai2.pos_2d;
      const [x3, y3] = aj1.pos_2d;
      const [x4, y4] = aj2.pos_2d;
      const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
      if (Math.abs(denom) < 1e-4) continue;
      const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
      const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
      if (t > 0.06 && t < 0.94 && u > 0.06 && u < 0.94) {
        // 1. 若具备真实 3D 坐标且 Z 深度差异显著，优先按真实 3D 前景（更大 Z）压过背景键；
        // 2. 否则优先让前景实楔/粗键压过背景普通键/虚楔；
        // 3. 同级则让下方（更大 Y，等轴测视觉前景）键压过上方背键。
        const has3Di = Boolean(ai1.pos_3d && ai2.pos_3d);
        const has3Dj = Boolean(aj1.pos_3d && aj2.pos_3d);
        const midZi = has3Di ? (ai1.pos_3d![2] + ai2.pos_3d![2]) * 0.5 : 0;
        const midZj = has3Dj ? (aj1.pos_3d![2] + aj2.pos_3d![2]) * 0.5 : 0;
        const isFrontStereo = (b: BondEdge) =>
          b.stereo === 'Wedge' || b.stereo === 'Bold' || b.stereo === 'HollowWedge';
        if (has3Di && has3Dj && Math.abs(midZi - midZj) > 0.25) {
          crossingOverBonds.add(midZi >= midZj ? bi.id : bj.id);
        } else if (isFrontStereo(bi) && !isFrontStereo(bj)) {
          crossingOverBonds.add(bi.id);
        } else if (isFrontStereo(bj) && !isFrontStereo(bi)) {
          crossingOverBonds.add(bj.id);
        } else {
          const midYi = (y1 + y2) * 0.5;
          const midYj = (y3 + y4) * 0.5;
          crossingOverBonds.add(midYi >= midYj ? bi.id : bj.id);
        }
      }
    }
  }
  const orderedBonds =
    crossingOverBonds.size > 0
      ? [
          ...graph.bonds.filter((b) => !crossingOverBonds.has(b.id)),
          ...graph.bonds.filter((b) => crossingOverBonds.has(b.id)),
        ]
      : graph.bonds;
  const bondBridgeHaloColor = isDark ? '#0f172a' : '#ffffff';

  return (
    <g>
      {/* 1. 电子密度 / 福井指数热图底层光晕 */}
      {activeHeatmapMode !== 'none' && (() => {
        return graph.atoms.map((atom, idx) => {
          let fill = chargeToHeatmapColor(graph.overlays.partial_charges[idx] ?? 0);
          let radius = 24;
          if (activeHeatmapMode === 'fukui-nuc' || activeHeatmapMode === 'fukui-elec') {
            if (!displayFukui || displayFukui.max <= 1e-4) {
              return null;
            }
            const val = displayFukui.values[idx] ?? 0;
            const rel = val / displayFukui.max;
            if (!displayFukui.isUniform && rel < 0.22) return null;
            if (displayFukui.isUniform) {
              // 单质 / 完全对称等价分子（Fe、Br2、苯等）：柔和低饱和光晕，避免视觉噪音抢焦点
              fill = fukuiToHeatmapColor(0.20, activeHeatmapMode === 'fukui-nuc' ? 'nuc' : 'elec');
              radius = 15;
            } else {
              const contrasted = Math.pow(rel, 1.45);
              fill = fukuiToHeatmapColor(contrasted * 0.52, activeHeatmapMode === 'fukui-nuc' ? 'nuc' : 'elec');
              radius = 12 + 15 * rel;
            }
          }
          return (
            <circle
              key={`heat-${atom.id}`}
              cx={atom.pos_2d[0]}
              cy={atom.pos_2d[1]}
              r={radius}
              fill={fill}
              className="pointer-events-none"
            />
          );
        });
      })()}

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

      {/* 3. 化学键渲染（含单/双/三键、楔形/虚线立体键与三维桥环交叉断口护套） */}
      {orderedBonds.map((bond) => {
        const a = atomMap.get(bond.from);
        const b = atomMap.get(bond.to);
        if (!a || !b) return null;

        const [rawX1, rawY1] = a.pos_2d;
        const [rawX2, rawY2] = b.pos_2d;
        const rawDx = rawX2 - rawX1;
        const rawDy = rawY2 - rawY1;
        const rawLen = Math.hypot(rawDx, rawDy) || 1;
        const nx = -rawDy / rawLen;
        const ny = rawDx / rawLen;

        const layoutA = labelLayouts.get(bond.from) ?? null;
        const layoutB = labelLayouts.get(bond.to) ?? null;
        const clipped = clipBondEndpoints(rawX1, rawY1, rawX2, rawY2, layoutA, layoutB);
        const { x1, y1, x2, y2, dx, dy } = clipped;

        const isHovered = hoveredBondId === bond.id;
        const strokeColor = isHovered ? 'var(--cb-accent)' : 'var(--cb-bond)';

        const renderLines = () => {
          // 1. 配位键（Dative / Coordinate arrow: donor -> acceptor）
          if (bond.bond_style === 'Dative') {
            const segLen = Math.hypot(dx, dy) || 1;
            const ux = dx / segLen;
            const uy = dy / segLen;
            const ah = 9.0;
            const aw = 4.2;
            const baseX = x2 - ux * ah;
            const baseY = y2 - uy * ah;
            const headPts = `${x2},${y2} ${baseX + nx * aw},${baseY + ny * aw} ${baseX - nx * aw},${baseY - ny * aw}`;
            return (
              <g>
                <line
                  x1={x1}
                  y1={y1}
                  x2={baseX}
                  y2={baseY}
                  stroke={strokeColor}
                  strokeWidth={2.0}
                  strokeLinecap="round"
                />
                <polygon points={headPts} fill={strokeColor} />
              </g>
            );
          }

          // 2. 非立体虚线键（氢键 / 离子键 / 过渡态 / 部分键，与虚线楔形键 Hash 严格区分）
          if (bond.bond_style === 'Dashed') {
            return (
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={strokeColor}
                strokeWidth={1.9}
                strokeDasharray="4.5 3.5"
                strokeLinecap="round"
              />
            );
          }

          // 3. 查询 / Markush 枚举键（SingleAromatic / DoubleAromatic / SingleDouble / Any / Break）
          if (bond.query_type === 'SingleAromatic' || bond.query_type === 'SingleDouble') {
            const off = 3.0;
            return (
              <g>
                <line
                  x1={x1 + nx * off}
                  y1={y1 + ny * off}
                  x2={x2 + nx * off}
                  y2={y2 + ny * off}
                  stroke={strokeColor}
                  strokeWidth={2.0}
                  strokeLinecap="round"
                />
                <line
                  x1={x1 - nx * off}
                  y1={y1 - ny * off}
                  x2={x2 - nx * off}
                  y2={y2 - ny * off}
                  stroke={strokeColor}
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                  strokeLinecap="round"
                />
              </g>
            );
          }
          if (bond.query_type === 'DoubleAromatic') {
            const off = 3.6;
            return (
              <g>
                <line
                  x1={x1 + nx * off}
                  y1={y1 + ny * off}
                  x2={x2 + nx * off}
                  y2={y2 + ny * off}
                  stroke={strokeColor}
                  strokeWidth={2.0}
                  strokeLinecap="round"
                />
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth={2.0}
                  strokeLinecap="round"
                />
                <line
                  x1={x1 - nx * off}
                  y1={y1 - ny * off}
                  x2={x2 - nx * off}
                  y2={y2 - ny * off}
                  stroke={strokeColor}
                  strokeWidth={1.7}
                  strokeDasharray="4 3"
                  strokeLinecap="round"
                />
              </g>
            );
          }
          if (bond.query_type === 'Any') {
            return (
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={strokeColor}
                strokeWidth={2.0}
                strokeDasharray="2.5 3.5"
                strokeLinecap="round"
              />
            );
          }
          if (bond.query_type === 'Break') {
            const bmx = (x1 + x2) / 2;
            const bmy = (y1 + y2) / 2;
            const segLen = Math.hypot(dx, dy) || 1;
            const ux = dx / segLen;
            const uy = dy / segLen;
            return (
              <g>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth={2.0}
                  strokeLinecap="round"
                />
                <line
                  x1={bmx - nx * 6 - ux * 3}
                  y1={bmy - ny * 6 - uy * 3}
                  x2={bmx + nx * 6 + ux * 3}
                  y2={bmy + ny * 6 + uy * 3}
                  stroke="#dc2626"
                  strokeWidth={2.0}
                  strokeLinecap="round"
                />
              </g>
            );
          }

          // 4. 立体化学键（实心楔形 / 空心楔形 / 粗键 Bold / 平行虚线 Down / 波浪键 Wavy / 虚线楔形 Hash）
          if (bond.order === 1 && bond.stereo === 'Wedge') {
            const wx = nx * 3.8;
            const wy = ny * 3.8;
            const pts = `${x1},${y1} ${x2 + wx},${y2 + wy} ${x2 - wx},${y2 - wy}`;
            const isOverCrossing = crossingOverBonds.has(bond.id);
            if (isOverCrossing) {
              return (
                <g>
                  <line
                    x1={x1 + dx * 0.12}
                    y1={y1 + dy * 0.12}
                    x2={x2 - dx * 0.08}
                    y2={y2 - dy * 0.08}
                    stroke={bondBridgeHaloColor}
                    strokeWidth={10.5}
                    strokeLinecap="round"
                  />
                  <polygon points={pts} fill={strokeColor} />
                </g>
              );
            }
            return <polygon points={pts} fill={strokeColor} />;
          }
          if (bond.order === 1 && bond.stereo === 'HollowWedge') {
            const wx = nx * 4.2;
            const wy = ny * 4.2;
            const pts = `${x1},${y1} ${x2 + wx},${y2 + wy} ${x2 - wx},${y2 - wy}`;
            return (
              <polygon
                points={pts}
                fill="var(--cb-mol-bg)"
                stroke={strokeColor}
                strokeWidth={1.6}
                strokeLinejoin="round"
              />
            );
          }
          if (bond.order === 1 && bond.stereo === 'Bold') {
            return (
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={strokeColor}
                strokeWidth={6.8}
                strokeLinecap="butt"
              />
            );
          }
          if (bond.order === 1 && bond.stereo === 'Down') {
            const steps = 6;
            const hw = 3.8;
            return (
              <g>
                {Array.from({ length: steps }, (_, i) => {
                  const t = (i + 1) / (steps + 1);
                  const px = x1 + dx * t;
                  const py = y1 + dy * t;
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
          if (bond.order === 1 && (bond.stereo === 'Wavy' || bond.stereo === 'Either')) {
            const waves = 6;
            const amp = 3.4;
            let d = `M ${x1.toFixed(1)} ${y1.toFixed(1)}`;
            for (let i = 0; i < waves; i++) {
              const tMid = (i + 0.5) / waves;
              const tEnd = (i + 1) / waves;
              const sign = i % 2 === 0 ? 1 : -1;
              const cx = x1 + dx * tMid + nx * amp * sign;
              const cy = y1 + dy * tMid + ny * amp * sign;
              const ex = x1 + dx * tEnd;
              const ey = y1 + dy * tEnd;
              d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
            }
            return (
              <path
                d={d}
                fill="none"
                stroke={strokeColor}
                strokeWidth={2.0}
                strokeLinecap="round"
              />
            );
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

          const isAromaticPiBond = Boolean(delocalizedPi?.aromaticBondIds.has(bond.id));
          const acyclicPiGroup = delocalizedPi?.acyclicBondMap.get(bond.id);
          const doubleBondLayout =
            bond.order === 2 && !isAromaticPiBond
              ? computeDoubleBondLayout(graph, bond, nx, ny)
              : null;

          if (
            bond.order === 2 &&
            bond.stereo === 'DoubleEither' &&
            !isAromaticPiBond &&
            !cipBondMap.has(bond.id) &&
            doubleBondLayout?.mode !== 'inner'
          ) {
            const off = 3.2;
            return (
              <g>
                <line
                  x1={x1 + nx * off}
                  y1={y1 + ny * off}
                  x2={x2 - nx * off}
                  y2={y2 - ny * off}
                  stroke={strokeColor}
                  strokeWidth={2.1}
                  strokeLinecap="round"
                />
                <line
                  x1={x1 - nx * off}
                  y1={y1 - ny * off}
                  x2={x2 + nx * off}
                  y2={y2 + ny * off}
                  stroke={strokeColor}
                  strokeWidth={2.1}
                  strokeLinecap="round"
                />
              </g>
            );
          }

          if (acyclicPiGroup || (showDelocalizedPi && bond.is_aromatic && !isAromaticPiBond)) {
            // 统一法向方向与居中对称偏移（避免多端基离域离子如 SO₄²⁻ 的虚线随质心左右翻转）
            let unx = nx;
            let uny = ny;
            if (acyclicPiGroup) {
              const degInGroup = new Map<number, number>();
              for (const gbid of acyclicPiGroup.bondIds) {
                const gb = graph.bonds.find((x) => x.id === gbid);
                if (!gb) continue;
                degInGroup.set(gb.from, (degInGroup.get(gb.from) ?? 0) + 1);
                degInGroup.set(gb.to, (degInGroup.get(gb.to) ?? 0) + 1);
              }
              const degA = degInGroup.get(bond.from) ?? 0;
              const degB = degInGroup.get(bond.to) ?? 0;
              if (degA !== degB) {
                const centerId = degA > degB ? bond.from : bond.to;
                const centerPos = atomMap.get(centerId)?.pos_2d;
                const termIds = acyclicPiGroup.atomIds.filter((id) => id !== centerId);
                if (termIds.length === 2 && centerPos) {
                  // 2 端基 V 型/平面共轭体系（NO₂、NO₂⁻、O₃、SO₂、RCOO⁻、烯丙基等）：
                  // 两条虚线严格镜像对称置于夹角内侧（朝向双端基中点），保持 C2v 镜面对称
                  const tp1 = atomMap.get(termIds[0])?.pos_2d;
                  const tp2 = atomMap.get(termIds[1])?.pos_2d;
                  if (tp1 && tp2) {
                    const midX = (tp1[0] + tp2[0]) * 0.5;
                    const midY = (tp1[1] + tp2[1]) * 0.5;
                    const bmX = (rawX1 + rawX2) * 0.5;
                    const bmY = (rawY1 + rawY2) * 0.5;
                    const dot = (midX - bmX) * nx + (midY - bmY) * ny;
                    if (Math.abs(dot) > 1e-3) {
                      unx = dot > 0 ? nx : -nx;
                      uny = dot > 0 ? ny : -ny;
                    }
                  }
                } else {
                  // ≥3 端基放射状离域基团（SO₄²⁻、CO₃²⁻、NO₃⁻、PO₄³⁻）：
                  // 统一以「中心原子 → 端基原子」为正方向，顺时针旋转 90° 作为虚线偏移侧，保证严格旋转对称
                  const outX = degA > degB ? rawX2 - rawX1 : rawX1 - rawX2;
                  const outY = degA > degB ? rawY2 - rawY1 : rawY1 - rawY2;
                  const outLen = Math.hypot(outX, outY) || 1;
                  unx = -outY / outLen;
                  uny = outX / outLen;
                }
              } else {
                const pts = acyclicPiGroup.atomIds
                  .map((id) => atomMap.get(id)?.pos_2d)
                  .filter((p): p is [number, number] => Boolean(p));
                if (pts.length > 0) {
                  const gcx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
                  const gcy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
                  const dot = (gcx - (rawX1 + rawX2) / 2) * nx + (gcy - (rawY1 + rawY2) / 2) * ny;
                  if (Math.abs(dot) > 1e-2 && dot < 0) {
                    unx = -nx;
                    uny = -ny;
                  }
                }
              }
            }
            // 双线居中对称偏移，使键的几何中心严格落在 A–B 轴线上
            const off = 2.6;
            const trimA = layoutA?.visible ? 0.04 : 0.09;
            const trimB = layoutB?.visible ? 0.04 : 0.09;
            const sx1 = x1 - unx * off;
            const sy1 = y1 - uny * off;
            const sx2 = x2 - unx * off;
            const sy2 = y2 - uny * off;
            const ix1 = x1 + dx * trimA + unx * off;
            const iy1 = y1 + dy * trimA + uny * off;
            const ix2 = x1 + dx * (1 - trimB) + unx * off;
            const iy2 = y1 + dy * (1 - trimB) + uny * off;
            return (
              <g>
                <line
                  x1={sx1}
                  y1={sy1}
                  x2={sx2}
                  y2={sy2}
                  stroke={strokeColor}
                  strokeWidth={2.05}
                  strokeLinecap="round"
                />
                <line
                  x1={ix1}
                  y1={iy1}
                  x2={ix2}
                  y2={iy2}
                  stroke={strokeColor}
                  strokeWidth={1.75}
                  strokeDasharray="4.2 3.0"
                  strokeLinecap="round"
                />
              </g>
            );
          }

          if (bond.order === 2 && !isAromaticPiBond) {
            const isOverCrossing = crossingOverBonds.has(bond.id);
            const layout = doubleBondLayout ?? computeDoubleBondLayout(graph, bond, nx, ny);
            if (layout.mode === 'inner') {
              const gap = 5.6 * layout.side;
              // 若端点已因杂原子标签裁剪，则内侧 π 键不再过度二次内缩
              const effTrimStart = layoutA?.visible ? 0.04 : layout.trimStart;
              const effTrimEnd = layoutB?.visible ? 0.04 : layout.trimEnd;
              const ix1 = x1 + dx * effTrimStart + nx * gap;
              const iy1 = y1 + dy * effTrimStart + ny * gap;
              const ix2 = x1 + dx * (1 - effTrimEnd) + nx * gap;
              const iy2 = y1 + dy * (1 - effTrimEnd) + ny * gap;
              return (
                <g>
                  {isOverCrossing && (
                    <>
                      <line
                        x1={x1 + dx * 0.08}
                        y1={y1 + dy * 0.08}
                        x2={x2 - dx * 0.08}
                        y2={y2 - dy * 0.08}
                        stroke={bondBridgeHaloColor}
                        strokeWidth={9.5}
                        strokeLinecap="round"
                      />
                      <line
                        x1={ix1}
                        y1={iy1}
                        x2={ix2}
                        y2={iy2}
                        stroke={bondBridgeHaloColor}
                        strokeWidth={7.5}
                        strokeLinecap="round"
                      />
                    </>
                  )}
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
            const { line1, line2 } = computeCenteredDoubleBondLines(
              graph,
              bond,
              x1,
              y1,
              x2,
              y2,
              layoutA,
              layoutB,
              3.0
            );
            return (
              <g>
                {isOverCrossing && (
                  <line
                    x1={x1 + dx * 0.08}
                    y1={y1 + dy * 0.08}
                    x2={x2 - dx * 0.08}
                    y2={y2 - dy * 0.08}
                    stroke={bondBridgeHaloColor}
                    strokeWidth={13.0}
                    strokeLinecap="round"
                  />
                )}
                <line
                  x1={line1[0]}
                  y1={line1[1]}
                  x2={line1[2]}
                  y2={line1[3]}
                  stroke={strokeColor}
                  strokeWidth={2.1}
                  strokeLinecap="round"
                />
                <line
                  x1={line2[0]}
                  y1={line2[1]}
                  x2={line2[2]}
                  y2={line2[3]}
                  stroke={strokeColor}
                  strokeWidth={2.1}
                  strokeLinecap="round"
                />
              </g>
            );
          }

          if (bond.order === 3) {
            const isOverCrossing = crossingOverBonds.has(bond.id);
            const off = 4.6;
            const t1 = layoutA?.visible ? 0.02 : 0.08;
            const t2 = layoutB?.visible ? 0.98 : 0.92;
            const sx1 = x1 + dx * t1;
            const sy1 = y1 + dy * t1;
            const sx2 = x1 + dx * t2;
            const sy2 = y1 + dy * t2;
            return (
              <g>
                {isOverCrossing && (
                  <line
                    x1={x1 + dx * 0.08}
                    y1={y1 + dy * 0.08}
                    x2={x2 - dx * 0.08}
                    y2={y2 - dy * 0.08}
                    stroke={bondBridgeHaloColor}
                    strokeWidth={15.5}
                    strokeLinecap="round"
                  />
                )}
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

          const isOverCrossing = crossingOverBonds.has(bond.id);
          return (
            <g>
              {isOverCrossing && (
                <line
                  x1={x1 + dx * 0.1}
                  y1={y1 + dy * 0.1}
                  x2={x2 - dx * 0.1}
                  y2={y2 - dy * 0.1}
                  stroke={bondBridgeHaloColor}
                  strokeWidth={7.5}
                  strokeLinecap="round"
                />
              )}
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={strokeColor}
                strokeWidth={2.2}
                strokeLinecap="round"
              />
            </g>
          );
        };

        const mx = (rawX1 + rawX2) / 2;
        const my = (rawY1 + rawY2) / 2;
        const bondCip = showCipLabels ? cipBondMap.get(bond.id) : undefined;
        const delocalizedTooltip = delocalizedPi?.bondTooltipMap.get(bond.id);

        return (
          <g
            key={`bond-${bond.id}`}
            className={interactive && bond.id >= 0 ? 'cursor-pointer' : undefined}
            onPointerDown={interactive && bond.id >= 0 ? (e) => onBondPointerDown?.(bond, e) : undefined}
            onPointerEnter={interactive && bond.id >= 0 ? () => onBondPointerEnter?.(bond) : undefined}
            onPointerLeave={interactive && bond.id >= 0 ? () => onBondPointerLeave?.() : undefined}
          >
            {delocalizedTooltip && <title>{delocalizedTooltip}</title>}
            {renderLines()}
            {bondCip && (
              <g transform={`translate(${mx + nx * 13}, ${my + ny * 13})`} className="pointer-events-none">
                <rect
                  x={-11}
                  y={-7.5}
                  width={22}
                  height={14}
                  rx={4}
                  fill={isDark ? '#312e81' : '#eef2ff'}
                  stroke={isDark ? '#818cf8' : '#4f46e5'}
                  strokeWidth={0.9}
                />
                <text
                  y={3}
                  textAnchor="middle"
                  fill={isDark ? '#e0e7ff' : '#3730a3'}
                  fontSize={9.5}
                  fontWeight={700}
                  fontStyle="italic"
                >
                  ({bondCip})
                </text>
              </g>
            )}
            {/* 隐形宽命中条 + 悬停键中点指示圆（供弯箭头拾取或升键级） */}
            {interactive && (
              <>
                <line
                  x1={rawX1}
                  y1={rawY1}
                  x2={rawX2}
                  y2={rawY2}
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

      {/* 3a. 芳香环内切虚线圆环（凸小芳环用无接缝内切虚线圆；凹多边形或大环退回内缩虚线多边形，悬停显示 Πₘⁿ 提示） */}
      {showDelocalizedPi &&
        (delocalizedPi?.aromaticRings ?? []).map((ring, rIdx) => {
          const pts = ring.atomIds
            .map((id) => atomMap.get(id)?.pos_2d)
            .filter((p): p is [number, number] => Boolean(p));
          if (pts.length < 3) return null;
          const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
          const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
          // 检验 2D 环多边形是否为严格凸多边形
          let isConvex = true;
          let sign = 0;
          for (let i = 0; i < pts.length; i++) {
            const p0 = pts[i];
            const p1 = pts[(i + 1) % pts.length];
            const p2 = pts[(i + 2) % pts.length];
            const cross = (p1[0] - p0[0]) * (p2[1] - p1[1]) - (p1[1] - p0[1]) * (p2[0] - p1[0]);
            if (Math.abs(cross) > 1e-3) {
              const s = cross > 0 ? 1 : -1;
              if (sign === 0) sign = s;
              else if (sign !== s) {
                isConvex = false;
                break;
              }
            }
          }
          // 仅对 3–7 元凸芳环绘制内切虚线圆；凹环或 ≥8 元稠环外周（如薁/大轮烯）绘制内缩虚线多边形，避免被压扁成小圆
          if (!isConvex || pts.length > 7) {
            const insetPts = pts
              .map(([x, y]) => {
                const vx = cx - x;
                const vy = cy - y;
                const len = Math.hypot(vx, vy) || 1;
                const shrink = Math.min(7.5, len * 0.24);
                return `${(x + (vx / len) * shrink).toFixed(1)},${(y + (vy / len) * shrink).toFixed(1)}`;
              })
              .join(' ');
            return (
              <g key={`aromatic-ring-${rIdx}`}>
                <title>{ring.tooltip}</title>
                <polygon
                  points={insetPts}
                  fill="none"
                  stroke="var(--cb-bond)"
                  strokeWidth={1.7}
                  strokeDasharray="4.5 3.5"
                  strokeLinejoin="round"
                />
                <polygon
                  points={insetPts}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={9}
                />
              </g>
            );
          }
          // 对 3–7 元凸芳环做 2D 主轴协方差分析：
          // - 常规平面正多边形（轴比 <= 1.18）：绘制标准内切虚线圆；
          // - 透视倾斜/3D 投影压缩环（如二茂铁 Cp⁻、三蝶烯苯环等，轴比 > 1.18）：自动转换为沿主轴旋转的内切透视虚线椭圆。
          let sxx = 0;
          let syy = 0;
          let sxy = 0;
          for (const [x, y] of pts) {
            const dx = x - cx;
            const dy = y - cy;
            sxx += dx * dx;
            syy += dy * dy;
            sxy += dx * dy;
          }
          sxx /= pts.length;
          syy /= pts.length;
          sxy /= pts.length;
          const trace = sxx + syy;
          const disc = Math.sqrt(Math.max(0, (sxx - syy) * (sxx - syy) + 4 * sxy * sxy));
          const eig1 = Math.max(1e-4, (trace + disc) * 0.5);
          const eig2 = Math.max(1e-4, (trace - disc) * 0.5);
          const aspectRatio = Math.sqrt(eig1 / eig2);

          if (aspectRatio > 1.18) {
            const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
            const cosT = Math.cos(theta);
            const sinT = Math.sin(theta);
            const a0 = Math.sqrt(eig1);
            const b0 = Math.sqrt(eig2);
            // 将多边形顶点映射到“椭圆归一化坐标”(u/a0, v/b0)，在该空间内求最小边垂距即得最大内切椭圆缩放系数
            const normPts = pts.map(([x, y]) => {
              const dx = x - cx;
              const dy = y - cy;
              const u = dx * cosT + dy * sinT;
              const v = -dx * sinT + dy * cosT;
              return [u / a0, v / b0] as [number, number];
            });
            let minScale = Infinity;
            for (let i = 0; i < normPts.length; i++) {
              const [x1, y1] = normPts[i];
              const [x2, y2] = normPts[(i + 1) % normPts.length];
              const edgeLen = Math.hypot(x2 - x1, y2 - y1) || 1;
              const dist = Math.abs((x2 - x1) * y1 - x1 * (y2 - y1)) / edgeLen;
              if (dist < minScale) minScale = dist;
            }
            const scale = Number.isFinite(minScale) ? minScale * 0.68 : 0.68;
            const rx = Math.max(4, a0 * scale);
            const ry = Math.max(3, b0 * scale);
            // Ramanujan 椭圆周长近似，使虚线段首尾均匀闭合
            const h = Math.pow((rx - ry) / (rx + ry), 2);
            const perimeter = Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
            const dashCount = Math.max(8, Math.round(perimeter / 7.5));
            const dashUnit = perimeter / dashCount;
            const dashArray = `${(dashUnit * 0.56).toFixed(2)} ${(dashUnit * 0.44).toFixed(2)}`;
            const deg = (theta * 180) / Math.PI;
            return (
              <g key={`aromatic-ring-${rIdx}`} transform={`rotate(${deg.toFixed(2)} ${cx.toFixed(2)} ${cy.toFixed(2)})`}>
                <title>{ring.tooltip}</title>
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={rx}
                  ry={ry}
                  fill="none"
                  stroke="var(--cb-bond)"
                  strokeWidth={1.75}
                  strokeDasharray={dashArray}
                  strokeLinecap="butt"
                />
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={rx}
                  ry={ry}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={9}
                />
              </g>
            );
          }

          // 取质心到环各边的最小垂距（内切圆半径）乘以 0.68，确保五元/六元/七元及稠环均比例协调
          let minApothem = Infinity;
          for (let i = 0; i < pts.length; i++) {
            const [x1, y1] = pts[i];
            const [x2, y2] = pts[(i + 1) % pts.length];
            const edgeLen = Math.hypot(x2 - x1, y2 - y1) || 1;
            const dist = Math.abs((x2 - x1) * (y1 - cy) - (x1 - cx) * (y2 - y1)) / edgeLen;
            if (dist < minApothem) minApothem = dist;
          }
          const radius = Number.isFinite(minApothem) ? Math.max(4, minApothem * 0.68) : 10;
          const circumference = 2 * Math.PI * radius;
          const dashCount = Math.max(8, Math.round(circumference / 7.5));
          const dashUnit = circumference / dashCount;
          const dashArray = `${(dashUnit * 0.56).toFixed(2)} ${(dashUnit * 0.44).toFixed(2)}`;
          return (
            <g key={`aromatic-ring-${rIdx}`}>
              <title>{ring.tooltip}</title>
              <circle
                cx={cx}
                cy={cy}
                r={radius}
                fill="none"
                stroke="var(--cb-bond)"
                strokeWidth={1.75}
                strokeDasharray={dashArray}
                strokeLinecap="butt"
              />
              <circle
                cx={cx}
                cy={cy}
                r={radius}
                fill="none"
                stroke="transparent"
                strokeWidth={9}
              />
            </g>
          );
        })}

      {/* 3b. 独立配位层 dative_bonds 渲染（未在 graph.bonds 中以 bond_style='Dative' 出现的配位箭头） */}
      {(graph.coordination?.dative_bonds ?? []).map((db) => {
        const alreadyInBonds = graph.bonds.some(
          (b) =>
            b.bond_style === 'Dative' &&
            b.from === db.donor_atom_id &&
            b.to === db.acceptor_atom_id
        );
        if (alreadyInBonds) return null;
        const a = atomMap.get(db.donor_atom_id);
        const b = atomMap.get(db.acceptor_atom_id);
        if (!a || !b) return null;
        const [rawX1, rawY1] = a.pos_2d;
        const [rawX2, rawY2] = b.pos_2d;
        const rawDx = rawX2 - rawX1;
        const rawDy = rawY2 - rawY1;
        const rawLen = Math.hypot(rawDx, rawDy) || 1;
        const nx = -rawDy / rawLen;
        const ny = rawDx / rawLen;
        const layoutA = labelLayouts.get(db.donor_atom_id) ?? null;
        const layoutB = labelLayouts.get(db.acceptor_atom_id) ?? null;
        const { x1, y1, x2, y2, dx, dy } = clipBondEndpoints(rawX1, rawY1, rawX2, rawY2, layoutA, layoutB);
        const segLen = Math.hypot(dx, dy) || 1;
        const ux = dx / segLen;
        const uy = dy / segLen;
        const baseX = x2 - ux * 9.0;
        const baseY = y2 - uy * 9.0;
        const headPts = `${x2},${y2} ${baseX + nx * 4.2},${baseY + ny * 4.2} ${baseX - nx * 4.2},${baseY - ny * 4.2}`;
        return (
          <g key={`dative-${db.id}`} className="pointer-events-none">
            <line
              x1={x1}
              y1={y1}
              x2={baseX}
              y2={baseY}
              stroke="var(--cb-bond)"
              strokeWidth={1.9}
              strokeLinecap="round"
            />
            <polygon points={headPts} fill="var(--cb-bond)" />
          </g>
        );
      })}

      {/* 4. 原子节点（重原子精准居中锚定 + 碳链杂原子垂直堆叠 H + 化学下标 + 孤对电子/电荷） */}
      {graph.atoms.map((atom, idx) => {
        const [x, y] = atom.pos_2d;
        const elem = elementByNum(atom.atomic_num);
        const label = labelLayouts.get(atom.id)!;

        const isHovered = hoveredAtomId === atom.id;
        const isSpecHighlighted = highlightSet.has(atom.id);
        const atomCip = showCipLabels ? cipAtomMap.get(atom.id) : undefined;
        const diag = diagMap.get(atom.id);
        const chargeText = renderChargeBadge(atom.formal_charge);
        const lpDots = lonePairsByAtom.get(atom.id) ?? [];
        const partialQ = graph.overlays.partial_charges[idx];
        const isHbd = showHbdHbaBadges && hbdSet.has(atom.id);
        const isHba = showHbdHbaBadges && hbaSet.has(atom.id);
        const atomColor = getThemedElementColor(atom.atomic_num, elem.color, isDark);

        const symHalfW = Math.max(5.5, label.symbol.length * 4.6);
        const hSubW = label.implicitH > 1 ? 6 : 0;
        const chargePos = badgePlacements.get(`${atom.id}:charge`);
        const hbdPos = badgePlacements.get(`${atom.id}:hbdHba`);
        const cipPos = badgePlacements.get(`${atom.id}:cip`);
        const atomIdPos = badgePlacements.get(`${atom.id}:atomId`);

        const renderHydrogenPart = () => {
          if (!label.visible || label.implicitH <= 0 || label.hPlacement === 'none') return null;
          const hCount = label.implicitH;
          if (label.hPlacement === 'right') {
            const hx = x + symHalfW + 0.5;
            return (
              <g className="pointer-events-none">
                <rect
                  x={hx - 1}
                  y={y - 8}
                  width={11 + hSubW}
                  height={16}
                  rx={3}
                  fill="var(--cb-mol-bg)"
                  fillOpacity={0.9}
                />
                <text
                  x={hx}
                  y={y + 5}
                  textAnchor="start"
                  fill={atomColor}
                  fontSize={14}
                  fontWeight={700}
                >
                  H
                  {hCount > 1 && (
                    <tspan dy="3.5" fontSize={10} fontWeight={700}>
                      {hCount}
                    </tspan>
                  )}
                </text>
              </g>
            );
          }
          if (label.hPlacement === 'left') {
            const hx = x - symHalfW - 0.5;
            return (
              <g className="pointer-events-none">
                <rect
                  x={hx - (10 + hSubW)}
                  y={y - 8}
                  width={11 + hSubW}
                  height={16}
                  rx={3}
                  fill="var(--cb-mol-bg)"
                  fillOpacity={0.9}
                />
                <text
                  x={hx}
                  y={y + 5}
                  textAnchor="end"
                  fill={atomColor}
                  fontSize={14}
                  fontWeight={700}
                >
                  H
                  {hCount > 1 && (
                    <tspan dy="3.5" fontSize={10} fontWeight={700}>
                      {hCount}
                    </tspan>
                  )}
                </text>
              </g>
            );
          }
          // 碳链/环内杂原子：H 垂直堆叠于重原子正上方或正下方（IUPAC / ChemDraw 教材标准）
          const hy = label.hPlacement === 'top' ? y - 14.5 : y + 14.5;
          return (
            <g className="pointer-events-none">
              <rect
                x={x - (6 + hSubW * 0.5)}
                y={hy - 7.5}
                width={12 + hSubW}
                height={15}
                rx={3}
                fill="var(--cb-mol-bg)"
                fillOpacity={0.9}
              />
              <text
                x={x}
                y={hy + 4.8}
                textAnchor="middle"
                fill={atomColor}
                fontSize={13.5}
                fontWeight={700}
              >
                H
                {hCount > 1 && (
                  <tspan dy="3.2" fontSize={9.5} fontWeight={700}>
                    {hCount}
                  </tspan>
                )}
              </text>
            </g>
          );
        };

        return (
          <g
            key={`atom-${atom.id}`}
            className={interactive && atom.id >= 0 ? 'cursor-pointer' : undefined}
            onPointerDown={interactive && atom.id >= 0 ? (e) => onAtomPointerDown?.(atom, e) : undefined}
            onPointerEnter={interactive && atom.id >= 0 ? () => onAtomPointerEnter?.(atom) : undefined}
            onPointerLeave={interactive && atom.id >= 0 ? () => onAtomPointerLeave?.() : undefined}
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

            {/* 波谱峰联动高亮光环（悬停/点击 NMR 或 IR 峰定位到对应原子） */}
            {isSpecHighlighted && (
              <g className="pointer-events-none">
                <circle
                  cx={x}
                  cy={y}
                  r={19}
                  fill="#f59e0b"
                  fillOpacity={0.28}
                  stroke="#d97706"
                  strokeWidth={2.2}
                />
                <circle
                  cx={x}
                  cy={y}
                  r={24}
                  fill="none"
                  stroke="#f59e0b"
                  strokeOpacity={0.55}
                  strokeWidth={1.3}
                  strokeDasharray="4 3"
                />
              </g>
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

            {/* 重原子紧致背景底衬（避免背景网格点干扰字母） */}
            {label.visible && (
              <rect
                x={x - symHalfW - 2}
                y={y - 8.5}
                width={symHalfW * 2 + 4}
                height={17}
                rx={3.5}
                fill="var(--cb-mol-bg)"
                fillOpacity={0.92}
                className="pointer-events-none"
              />
            )}

            {/* 重原子符号（始终严格锚定于成键交点 x, y） */}
            {label.visible && (
              <text
                x={x}
                y={y + 5}
                textAnchor="middle"
                fill={atomColor}
                fontSize={14}
                fontWeight={700}
                className="pointer-events-none"
              >
                {label.symbol}
              </text>
            )}

            {/* 核素质量数左上标（如 ¹⁴C、²³⁵U、¹⁸O、²H） */}
            {label.visible && atom.isotope != null && atom.isotope > 0 && (
              <text
                x={x - symHalfW - 0.8}
                y={y - 3.5}
                textAnchor="end"
                fill={atomColor}
                fontSize={9}
                fontWeight={700}
                fontFamily="var(--cb-font-mono, monospace)"
                className="pointer-events-none"
              >
                {atom.isotope}
              </text>
            )}

            {/* 过渡/内过渡金属与零价金属单质在开启孤对电子显示时的紧致小 × 提示（与 computeLonePairDots 严格一一对应，无例外） */}
            {showLonePairs &&
              label.visible &&
              (() => {
                const z = atom.atomic_num;
                const nbCoords = neighborMap.get(atom.id)?.coords ?? [];
                const totalDegree = nbCoords.length + Math.max(0, atom.implicit_h || 0);
                const policy = getMetalLonePairPolicy(z, totalDegree, atom.formal_charge);
                if (policy === 'normal') return null;
                const isTransitionOrFBlock = policy === 'suppress-transition';
                const METAL_CONFIG: Record<number, string> = {
                  3: '[He] 2s¹',
                  11: '[Ne] 3s¹',
                  12: '[Ne] 3s²',
                  13: '[Ne] 3s² 3p¹',
                  19: '[Ar] 4s¹',
                  20: '[Ar] 4s²',
                  24: '[Ar] 3d⁵ 4s¹',
                  25: '[Ar] 3d⁵ 4s²',
                  26: '[Ar] 3d⁶ 4s²',
                  27: '[Ar] 3d⁷ 4s²',
                  28: '[Ar] 3d⁸ 4s²',
                  29: '[Ar] 3d¹⁰ 4s¹',
                  30: '[Ar] 3d¹⁰ 4s²',
                  46: '[Kr] 4d¹⁰',
                  47: '[Kr] 4d¹⁰ 5s¹',
                  50: '[Kr] 4d¹⁰ 5s² 5p²',
                  78: '[Xe] 4f¹⁴ 5d⁹ 6s¹',
                  79: '[Xe] 4f¹⁴ 5d¹⁰ 6s¹',
                  82: '[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p²',
                  83: '[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p³',
                };
                const cfg = METAL_CONFIG[z];
                const tip = isTransitionOrFBlock
                  ? `${label.symbol} 为过渡/内过渡金属元素${cfg ? `（基态价层 ${cfg}）` : ''}：d/f 轨道电子受配位场与自旋态支配，不以主族孤对电子点绘制，通常改标氧化态、dⁿ 构型或 18 电子数。`
                  : `${label.symbol} 为零价金属单质${cfg ? `（基态价层 ${cfg}）` : ''}：价电子在金属晶格中离域形成电子海/能带，不局域在单个原子周围，因此不以路易斯孤对电子点绘制。`;
                // 若右上角被形式电荷圆标占用，则自动改放到左上角紧贴元素符号外侧（不碰撞字母也不被挡住）
                const upperRightBlocked = Boolean(
                  showFormalCharges && chargeText && chargePos && chargePos.x > x && chargePos.y < y + 3
                );
                const mx = upperRightBlocked ? x - symHalfW - 1.2 : x + symHalfW + 1.2;
                const my = y - 3.2;
                return (
                  <g className="cursor-help">
                    <title>{tip}</title>
                    <circle
                      cx={upperRightBlocked ? mx - 2.5 : mx + 2.5}
                      cy={my - 2.5}
                      r={5}
                      fill="transparent"
                    />
                    <text
                      x={mx}
                      y={my}
                      textAnchor={upperRightBlocked ? 'end' : 'start'}
                      fill="var(--cb-accent)"
                      fontSize={9.5}
                      fontWeight={700}
                    >
                      ×
                    </text>
                  </g>
                );
              })()}

            {/* 隐式氢（智能左/右/上/下排布 + 规范下标） */}
            {renderHydrogenPart()}

            {/* 孤对电子点对 / 自由基单点 */}
            {lpDots.map(([dx, dy], dIdx) => {
              const hasRelocatedRadical =
                delocRadicalCenterIds.has(atom.id) ||
                (atom.radical_electrons > 0 && !delocRadicalTerminalIds.has(atom.id));
              return (
                <circle
                  key={`lp-${atom.id}-${dIdx}`}
                  cx={dx}
                  cy={dy}
                  r={2.1}
                  fill={hasRelocatedRadical && dIdx === lpDots.length - 1 ? '#d97706' : 'var(--cb-accent)'}
                  className="pointer-events-none"
                />
              );
            })}

            {/* 形式电荷徽章（统一 2D 避碰布局；开启离域大 π 键时等价端基自动显示均分电荷如 ½⁻） */}
            {showFormalCharges && (() => {
              const sharedInfo = delocSharedChargeMap.get(atom.id);
              const badgeTxt = sharedInfo ? sharedInfo.text : chargeText;
              const isPos = sharedInfo ? sharedInfo.isPositive : atom.formal_charge > 0;
              if (!badgeTxt || !chargePos) return null;
              const isFrac = badgeTxt.length >= 3;
              return (
                <g transform={`translate(${chargePos.x}, ${chargePos.y})`} className="pointer-events-none">
                  <circle
                    r={isFrac ? 9 : 7.5}
                    fill={isPos ? '#0284c7' : '#e11d48'}
                    stroke="#0b1120"
                    strokeWidth={1.2}
                  />
                  <text
                    y={3.2}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize={isFrac ? 8.2 : 10}
                    fontWeight={700}
                  >
                    {badgeTxt}
                  </text>
                </g>
              );
            })()}

            {/* 热图数值标注：电荷模式显示部分电荷，f-/f+ 模式显示对应福井指数（纳入统一 2D 避碰布局） */}
            {activeHeatmapMode === 'gasteiger' && typeof partialQ === 'number' && (() => {
              const partialPos = badgePlacements.get(`${atom.id}:partialCharge`);
              const px = partialPos ? partialPos.x : x;
              const py = partialPos ? partialPos.y + 3 : (label.hPlacement === 'bottom' ? y + 34 : y + 24);
              return (
                <text
                  x={px}
                  y={py}
                  textAnchor="middle"
                  fill={partialQ < 0 ? (isDark ? '#fca5a5' : '#e11d48') : (isDark ? '#7dd3fc' : '#0284c7')}
                  fontSize={9.5}
                  fontFamily="ui-monospace, monospace"
                  className="pointer-events-none"
                >
                  {partialQ >= 0 ? `+${partialQ.toFixed(2)}` : partialQ.toFixed(2)}
                </text>
              );
            })()}
            {(activeHeatmapMode === 'fukui-nuc' || activeHeatmapMode === 'fukui-elec') &&
              displayFukui &&
              displayFukui.max > 1e-4 &&
              (() => {
                const fVal = displayFukui.values[idx] ?? 0;
                const fRel = fVal / displayFukui.max;
                if (displayFukui.isUniform ? graph.atoms.length > 2 : fRel < 0.22) return null;
                const partialPos = badgePlacements.get(`${atom.id}:partialCharge`);
                const px = partialPos ? partialPos.x : x;
                const py = partialPos ? partialPos.y + 3 : (label.hPlacement === 'bottom' ? y + 34 : y + 24);
                const fColor =
                  activeHeatmapMode === 'fukui-nuc'
                    ? isDark ? '#fda4af' : '#be123c'
                    : isDark ? '#7dd3fc' : '#0369a1';
                return (
                  <text
                    x={px}
                    y={py}
                    textAnchor="middle"
                    fill={fColor}
                    fontSize={9.5}
                    fontWeight={600}
                    fontFamily="ui-monospace, monospace"
                    className="pointer-events-none"
                  >
                    {fVal.toFixed(2)}
                  </text>
                );
              })()}

            {/* HBD/HBA 角标（统一 2D 避碰布局 + 明暗高对比度） */}
            {(isHbd || isHba) && hbdPos && (
              <text
                x={hbdPos.x}
                y={hbdPos.y + 3}
                textAnchor="middle"
                fill={
                  isHbd
                    ? isDark ? '#34d399' : '#0f766e'
                    : isDark ? '#c084fc' : '#7e22ce'
                }
                fontSize={8.5}
                fontWeight={700}
                className="pointer-events-none"
              >
                {isHbd && isHba ? 'D/A' : isHbd ? 'HBD' : 'HBA'}
              </text>
            )}

            {/* CIP 手性构型 (R)/(S) 角标（统一 2D 避碰布局） */}
            {atomCip && cipPos && (
              <g transform={`translate(${cipPos.x}, ${cipPos.y})`} className="pointer-events-none">
                <rect
                  x={-11}
                  y={-7.5}
                  width={22}
                  height={14}
                  rx={4}
                  fill={isDark ? '#4c1d95' : '#f3e8ff'}
                  stroke={isDark ? '#c084fc' : '#7e22ce'}
                  strokeWidth={0.9}
                />
                <text
                  y={3}
                  textAnchor="middle"
                  fill={isDark ? '#f3e8ff' : '#6b21a8'}
                  fontSize={9.5}
                  fontWeight={700}
                  fontStyle="italic"
                >
                  ({atomCip})
                </text>
              </g>
            )}

            {/* 可选原子编号（统一 2D 避碰布局） */}
            {showAtomIds && atomIdPos && (
              <text
                x={atomIdPos.x}
                y={atomIdPos.y + 3}
                textAnchor="middle"
                fill="#64748b"
                fontSize={9}
                fontFamily="ui-monospace, monospace"
                className="pointer-events-none"
              >
                #{atom.id}
              </text>
            )}

            {/* 折叠超原子缩写 / R-group 标签渲染 (Boc / OTf / Ph / R1) */}
            {(atom.r_group_label || atom.superatom_label) && (() => {
              const tag = atom.r_group_label || atom.superatom_label || '';
              const isRg = Boolean(atom.r_group_label);
              const pillW = Math.max(24, tag.length * 8.2 + 8);
              return (
                <g className="pointer-events-none">
                  <rect
                    x={x - pillW / 2}
                    y={y - 10}
                    width={pillW}
                    height={20}
                    rx={5}
                    fill="var(--cb-mol-bg)"
                    stroke={isRg ? '#a855f7' : '#0d9488'}
                    strokeWidth={1.3}
                  />
                  <text
                    x={x}
                    y={y + 4.5}
                    textAnchor="middle"
                    fill={isRg ? '#a855f7' : '#0d9488'}
                    fontSize={12.5}
                    fontWeight={700}
                  >
                    {tag}
                  </text>
                </g>
              );
            })()}

            {/* 原子-原子映射编号 (:1, :2, ...) */}
            {atom.atom_map_num !== undefined && (
              <text
                x={x + 12}
                y={y - 9}
                textAnchor="start"
                fill="#0284c7"
                fontSize={9.5}
                fontWeight={700}
                fontFamily="ui-monospace, monospace"
                className="pointer-events-none"
              >
                :{atom.atom_map_num}
              </text>
            )}

            {/* 增强立体化学基团标注 (abs / or1 / and1) */}
            {atom.enhanced_stereo && (
              <text
                x={x - 10}
                y={y + 18}
                textAnchor="middle"
                fill={
                  atom.enhanced_stereo.kind === 'ABS'
                    ? '#10b981'
                    : atom.enhanced_stereo.kind === 'OR'
                      ? '#f59e0b'
                      : '#a855f7'
                }
                fontSize={9}
                fontWeight={700}
                fontStyle="italic"
                fontFamily="ui-monospace, monospace"
                className="pointer-events-none"
              >
                {atom.enhanced_stereo.kind === 'ABS'
                  ? 'abs'
                  : `${atom.enhanced_stereo.kind.toLowerCase()}${atom.enhanced_stereo.group_id}`}
              </text>
            )}

            {/* 隐形命中圆 */}
            {interactive && <circle cx={x} cy={y} r={16} fill="transparent" />}
          </g>
        );
      })}

      {/* 4b. 聚合物重复单元 S-Group 括号 ([...]n) */}
      {(graph.sgroups ?? []).map((sg) => {
        const sgAtoms = graph.atoms.filter((a) => sg.atom_ids.includes(a.id));
        if (sgAtoms.length === 0) return null;
        const minX = Math.min(...sgAtoms.map((a) => a.pos_2d[0])) - 18;
        const maxX = Math.max(...sgAtoms.map((a) => a.pos_2d[0])) + 18;
        const minY = Math.min(...sgAtoms.map((a) => a.pos_2d[1])) - 20;
        const maxY = Math.max(...sgAtoms.map((a) => a.pos_2d[1])) + 20;
        const tick = 8;
        return (
          <g key={sg.id} className="pointer-events-none">
            <path
              d={`M ${minX + tick} ${minY} L ${minX} ${minY} L ${minX} ${maxY} L ${minX + tick} ${maxY}`}
              fill="none"
              stroke="#6366f1"
              strokeWidth={1.8}
            />
            <path
              d={`M ${maxX - tick} ${minY} L ${maxX} ${minY} L ${maxX} ${maxY} L ${maxX - tick} ${maxY}`}
              fill="none"
              stroke="#6366f1"
              strokeWidth={1.8}
            />
            <text
              x={maxX + 4}
              y={maxY + 3}
              fill="#6366f1"
              fontSize={12}
              fontWeight={700}
              fontStyle="italic"
            >
              {sg.label}
            </text>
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
