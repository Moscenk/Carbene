import React from 'react';
import { solveEhtOrbitalsWasmSync } from '../kernel/chemCoreWasm';
import { elementByNum, isPolymerAnchorAtom, isPolymerGraph, isSubatomicParticleAtom } from '../kernel/localKernel';
import { analyzeDelocalizedPiSystems } from '../kernel/delocalizedPi';
import { resolveSubatomicParticleInfo } from '../kernel/nuclearChemEngine';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { getThemedElementColor, resolveTheme } from '../theme/themes';
import type { AtomNode, BondEdge, ChemGraph, CurvedArrowOp } from '../kernel/types';
import {
  SARASA_FONT_FAMILY,
  chargeToHeatmapColor,
  clipBondEndpoints,
  clipParallelBondLine,
  computeArrowEndpoints,
  computeAtomLabelLayout,
  computeCenteredDoubleBondLines,
  computeCurvedArrowPath,
  computeDoubleBondLayout,
  computeLonePairDots,
  expandGraphHydrogensForDisplay,
  fukuiToHeatmapColor,
  getAtomPos,
  getAtomTypographyMetrics,
  getStandardDrawingMetrics,
  getMetalLonePairPolicy,
  measureSarasaTextWidth,
  resolveAtomDisplayFlags,
  buildForceShowCarbonSet,
  splitCircleByOverSegments,
  splitSegmentByOverSegments,
  splitSvgPathByOverSegments,
  clipSvgPathByCircles,
  type AtomLabelLayout,
  type ClipCircle2D,
  type CrossingOverSegment,
  type CustomAtomDisplayOptions,
  type HydrogenDisplayMode,
} from './geometry';
import {
  resolveMoleculeBadgePlacements,
  rectsOverlap,
  type AtomBadgeRequest,
} from './labelCollisionResolver';
import { detectHelicalChirality } from './cageLayoutTemplates';
import { contractGraphForSuperatomsDisplay } from './superatomDisplay';
import {
  applyAromaticityDisplayStyle,
  type AromaticityDisplayStyle,
} from './aromaticityStyle';

interface MoleculeSvgProps {
  graph: ChemGraph;
  hydrogenDisplayMode?: HydrogenDisplayMode;
  customAtomDisplay?: CustomAtomDisplayOptions;
  renderScale?: number;
  bondStrokeWidth?: number;
  /** 画布/节点编辑器传入的粗细倍率：骨架尺寸恒定不变，仅等比缩放字号并让附属元素外移避让 */
  typographyScale?: number;
  isNuclearContext?: boolean;
  bracketMode?: 'none' | 'auto' | 'intermediate' | 'transition_state' | 'polymer';
  draftArrows?: CurvedArrowOp[];
  showLonePairs?: boolean;
  showFormalCharges?: boolean;
  showDelocalizedPi?: boolean;
  aromaticityDisplayStyle?: AromaticityDisplayStyle;
  /** Optional override for 2D EHT FMO phase lobe overlay */
  show2dFmoOverlay?: boolean;
  /** Symmetric linear cumulene (e.g. N₃⁻) solid delocalized style: single-side (default) vs double-side comparison */
  linearDelocStyle?: 'single' | 'double';
  showGasteigerHeatmap?: boolean;
  heatmapMode?: 'none' | 'gasteiger' | 'fukui-nuc' | 'fukui-elec';
  showHbdHbaBadges?: boolean;
  showAtomIds?: boolean;
  showCipLabels?: boolean;
  /** 强制展开当前卡片的超原子缩写（覆盖全局模式，配合卡片底部小 +/- 按钮） */
  forceExpandSuperatoms?: boolean;
  /** 当前卡片参与反应的活性原子 ID（智能模式下禁止缩写这些原子） */
  excludeSuperatomAtomIds?: number[];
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

interface PolymerGr7BracketGeom {
  leftPath: string;
  rightPath: string;
  degX: number;
  degY: number;
  corners: Array<[number, number]>;
}

function computePolymerGr7Brackets(graph: ChemGraph): PolymerGr7BracketGeom | null {
  const anchors = graph.atoms.filter((a) => isPolymerAnchorAtom(a));
  if (anchors.length < 2) return null;
  const nbrOf = (aid: number): AtomNode | undefined => {
    for (const b of graph.bonds) {
      if (b.from === aid) return graph.atoms.find((x) => x.id === b.to);
      if (b.to === aid) return graph.atoms.find((x) => x.id === b.from);
    }
    return undefined;
  };
  let a1 = anchors[0];
  let a2 = anchors[1];
  if (a1.pos_2d[0] > a2.pos_2d[0]) {
    const tmp = a1;
    a1 = a2;
    a2 = tmp;
  }
  const h1 = nbrOf(a1.id);
  const h2 = nbrOf(a2.id);
  if (!h1 || !h2) return null;

  const bondLens = graph.bonds
    .map((b) => {
      const u = graph.atoms.find((x) => x.id === b.from);
      const v = graph.atoms.find((x) => x.id === b.to);
      return u && v ? Math.hypot(v.pos_2d[0] - u.pos_2d[0], v.pos_2d[1] - u.pos_2d[1]) : 0;
    })
    .filter((l) => l > 1e-2);
  const avgBondLen = bondLens.length > 0 ? bondLens.reduce((s, l) => s + l, 0) / bondLens.length : 46;

  const dx = a2.pos_2d[0] - a1.pos_2d[0];
  const dy = a2.pos_2d[1] - a1.pos_2d[1];
  const axisLen = Math.hypot(dx, dy) || 1;
  const ux = dx / axisLen;
  const uy = dy / axisLen;
  const vx = -uy;
  const vy = ux;

  // Bracket vertical span covers all non-anchor repeat-unit atoms + symmetric pad
  const cx = (a1.pos_2d[0] + a2.pos_2d[0]) * 0.5;
  const cy = (a1.pos_2d[1] + a2.pos_2d[1]) * 0.5;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const a of graph.atoms) {
    if (isPolymerAnchorAtom(a)) continue;
    const pv = (a.pos_2d[0] - cx) * vx + (a.pos_2d[1] - cy) * vy;
    if (pv < minV) minV = pv;
    if (pv > maxV) maxV = pv;
  }
  if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
    minV = -12;
    maxV = 12;
  }
  const padV = Math.max(avgBondLen * 0.55, 18);
  minV -= padV;
  maxV += padV;

  // Bracket crossings sit at t = 0.52 along head -> anchor crossing bonds
  const tCross = 0.52;
  const c1x = h1.pos_2d[0] + (a1.pos_2d[0] - h1.pos_2d[0]) * tCross;
  const c1y = h1.pos_2d[1] + (a1.pos_2d[1] - h1.pos_2d[1]) * tCross;
  const c2x = h2.pos_2d[0] + (a2.pos_2d[0] - h2.pos_2d[0]) * tCross;
  const c2y = h2.pos_2d[1] + (a2.pos_2d[1] - h2.pos_2d[1]) * tCross;

  const u1 = (c1x - cx) * ux + (c1y - cy) * uy;
  const u2 = (c2x - cx) * ux + (c2y - cy) * uy;
  const arm = Math.max(8, avgBondLen * 0.22);

  const pt = (uVal: number, vVal: number): [number, number] => [
    cx + ux * uVal + vx * vVal,
    cy + uy * uVal + vy * vVal,
  ];
  const lTop = pt(u1, minV);
  const lBot = pt(u1, maxV);
  const lTopArm = pt(u1 + arm, minV);
  const lBotArm = pt(u1 + arm, maxV);

  const rTop = pt(u2, minV);
  const rBot = pt(u2, maxV);
  const rTopArm = pt(u2 - arm, minV);
  const rBotArm = pt(u2 - arm, maxV);

  const degPt = pt(u2 + 5, maxV + 4);
  const fmt = (p: [number, number]) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
  return {
    leftPath: `M ${fmt(lTopArm)} L ${fmt(lTop)} L ${fmt(lBot)} L ${fmt(lBotArm)}`,
    rightPath: `M ${fmt(rTopArm)} L ${fmt(rTop)} L ${fmt(rBot)} L ${fmt(rBotArm)}`,
    degX: degPt[0],
    degY: degPt[1],
    corners: [lTop, lBot, rTop, rBot, degPt],
  };
}

export function computeViewBoxRenderScale(
  viewBox: string,
  containerW: number,
  containerH: number
): number {
  const parts = viewBox.trim().split(/\s+/).map(Number);
  if (
    parts.length < 4 ||
    !Number.isFinite(parts[2]) ||
    !Number.isFinite(parts[3]) ||
    parts[2] <= 0 ||
    parts[3] <= 0
  ) {
    return 1;
  }
  return Math.min(containerW / parts[2], containerH / parts[3]);
}

function renderChargeBadge(fc: number): string {
  if (fc === 0) return '';
  if (fc === 1) return '+';
  if (fc === -1) return '−';
  return fc > 0 ? `${fc}+` : `${Math.abs(fc)}−`;
}

type Box2D = { minX: number; minY: number; maxX: number; maxY: number };

function rectOverlapArea(a: Box2D, b: Box2D, pad = 0): number {
  const ox = Math.min(a.maxX + pad, b.maxX + pad) - Math.max(a.minX - pad, b.minX - pad);
  const oy = Math.min(a.maxY + pad, b.maxY + pad) - Math.max(a.minY - pad, b.minY - pad);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function pointToSegDist2D(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function segIntersectsRect(x1: number, y1: number, x2: number, y2: number, box: Box2D): boolean {
  // Liang-Barsky exact AABB vs line segment test
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const checks: Array<[number, number]> = [
    [-dx, x1 - box.minX],
    [dx, box.maxX - x1],
    [-dy, y1 - box.minY],
    [dy, box.maxY - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function pointToRectDist(px: number, py: number, box: Box2D): number {
  const dx = Math.max(box.minX - px, 0, px - box.maxX);
  const dy = Math.max(box.minY - py, 0, py - box.maxY);
  return Math.hypot(dx, dy);
}

function segToRectDist(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: Box2D
): number {
  if (segIntersectsRect(x1, y1, x2, y2, box)) return 0;
  let d = Math.min(pointToRectDist(x1, y1, box), pointToRectDist(x2, y2, box));
  const corners: Array<[number, number]> = [
    [box.minX, box.minY],
    [box.maxX, box.minY],
    [box.minX, box.maxY],
    [box.maxX, box.maxY],
  ];
  for (const [cx, cy] of corners) {
    d = Math.min(d, pointToSegDist2D(cx, cy, x1, y1, x2, y2));
  }
  return d;
}

export interface MoleculeVisualBoundsOptions {
  hydrogenDisplayMode?: HydrogenDisplayMode;
  customAtomDisplay?: CustomAtomDisplayOptions;
  bracketMode?: 'none' | 'auto' | 'intermediate' | 'transition_state' | 'polymer';
  showDelocalizedPi?: boolean;
  aromaticityDisplayStyle?: AromaticityDisplayStyle;
  showLonePairs?: boolean;
  showFormalCharges?: boolean;
  showHbdHbaBadges?: boolean;
  typographyScale?: number;
}

const VISUAL_BOUNDS_CACHE = new WeakMap<ChemGraph, Map<string, Box2D>>();

/**
 * Pure helper computing the exact 2D visual bounding box of a molecule including
 * atom labels, lone pairs, formal charge / HBD / HBA badges, ion/polymer brackets,
 * and external ('below-system') Πₘⁿ labels so card/preview viewBoxes never clip.
 */
export function computeMoleculeVisualBounds(
  rawGraph: ChemGraph,
  options: MoleculeVisualBoundsOptions = {}
): Box2D {
  const atoms = rawGraph.atoms;
  const a0 = atoms[0];
  const aN = atoms[atoms.length - 1];
  const ca = options.customAtomDisplay;
  const key = [
    rawGraph.revision ?? 0,
    atoms.length,
    rawGraph.bonds.length,
    a0 ? `${a0.pos_2d[0].toFixed(1)},${a0.pos_2d[1].toFixed(1)}` : '',
    aN ? `${aN.pos_2d[0].toFixed(1)},${aN.pos_2d[1].toFixed(1)}` : '',
    options.hydrogenDisplayMode ?? 'smart',
    ca ? JSON.stringify(ca) : '',
    options.bracketMode ?? 'auto',
    options.showDelocalizedPi ? 1 : 0,
    options.aromaticityDisplayStyle ?? 'original',
    options.showLonePairs === false ? 0 : 1,
    options.showFormalCharges === false ? 0 : 1,
    options.showHbdHbaBadges === false ? 0 : 1,
    (options.typographyScale ?? 1).toFixed(2),
  ].join('|');
  let bucket = VISUAL_BOUNDS_CACHE.get(rawGraph);
  const hit = bucket?.get(key);
  if (hit) return hit;

  const result = computeMoleculeVisualBoundsUncached(rawGraph, options);
  if (!bucket) {
    bucket = new Map();
    VISUAL_BOUNDS_CACHE.set(rawGraph, bucket);
  } else if (bucket.size >= 16) {
    bucket.clear();
  }
  bucket.set(key, result);
  return result;
}

function computeMoleculeVisualBoundsUncached(
  rawGraph: ChemGraph,
  options: MoleculeVisualBoundsOptions = {}
): Box2D {
  const {
    hydrogenDisplayMode = 'smart',
    customAtomDisplay,
    bracketMode = 'auto',
    showDelocalizedPi = false,
    aromaticityDisplayStyle = 'original',
    showLonePairs = true,
    showFormalCharges = true,
    showHbdHbaBadges = true,
    typographyScale = 1,
  } = options;
  const displayGraph = expandGraphHydrogensForDisplay(rawGraph, hydrogenDisplayMode, customAtomDisplay);
  if (displayGraph.atoms.length === 0) {
    return { minX: -60, minY: -40, maxX: 60, maxY: 40 };
  }
  const typeScale = Math.max(0.5, Math.min(2.2, typographyScale));
  const tm = getAtomTypographyMetrics(typeScale);
  const dm = getStandardDrawingMetrics(tm);
  const rawTextStroke = Math.max(0, typeScale - 0.5);
  const baseStroke = Math.max(1.2, 2.0 * typeScale);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const expand = (x: number, y: number, rx = 0, ry = 0) => {
    if (x - rx < minX) minX = x - rx;
    if (x + rx > maxX) maxX = x + rx;
    if (y - ry < minY) minY = y - ry;
    if (y + ry > maxY) maxY = y + ry;
  };

  const atomMap = new Map<number, AtomNode>(displayGraph.atoms.map((a) => [a.id, a]));
  const forceShowCarbonIds = buildForceShowCarbonSet(displayGraph);
  const { showSkeletonCarbon } = resolveAtomDisplayFlags(hydrogenDisplayMode, customAtomDisplay);
  const neighborMap = new Map<number, { coords: Array<[number, number]>; orders: number[] }>();
  for (const a of displayGraph.atoms) neighborMap.set(a.id, { coords: [], orders: [] });
  for (const b of displayGraph.bonds) {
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
  const obstacles: Box2D[] = [];

  for (const a of displayGraph.atoms) {
    const [ax, ay] = a.pos_2d;
    const isSubatomic = isSubatomicParticleAtom(a);
    if (isSubatomic) {
      expand(ax, ay, tm.F * 1.1, tm.H_cap * 0.9);
      continue;
    }
    if (isPolymerAnchorAtom(a)) {
      expand(ax, ay, tm.pad, tm.pad);
      continue;
    }
    const nb = neighborMap.get(a.id) ?? { coords: [], orders: [] };
    const layout = computeAtomLabelLayout(
      a,
      nb.coords,
      nb.orders,
      showSkeletonCarbon || forceShowCarbonIds.has(a.id),
      typeScale
    );
    labelLayouts.set(a.id, layout);
    if (layout.visible) {
      expand(ax + (layout.boxLeft + layout.boxRight) * 0.5, ay + (layout.boxTop + layout.boxBottom) * 0.5, (layout.boxRight - layout.boxLeft) * 0.5, (layout.boxBottom - layout.boxTop) * 0.5);
      obstacles.push({
        minX: ax + layout.boxLeft,
        minY: ay + layout.boxTop,
        maxX: ax + layout.boxRight,
        maxY: ay + layout.boxBottom,
      });
    } else {
      expand(ax, ay, tm.pad, tm.pad);
    }
    if (showLonePairs && a.atomic_num > 0) {
      const lp = computeLonePairDots(a, nb.coords, undefined, layout.hPlacement, typeScale, layout.symWidth);
      if (lp.length > 0) {
        lonePairsByAtom.set(a.id, lp);
        const r = tm.lpDotRadius + tm.pad * 0.4;
        for (const [lx, ly] of lp) {
          expand(lx, ly, r, r);
          obstacles.push({ minX: lx - r, minY: ly - r, maxX: lx + r, maxY: ly + r });
        }
      }
    }
  }

  const hasSubatomic = displayGraph.atoms.some((a) => isSubatomicParticleAtom(a));
  const polymerGr7Bounds = isPolymerGraph(displayGraph)
    ? computePolymerGr7Brackets(displayGraph)
    : null;
  if (polymerGr7Bounds) {
    for (const [px, py] of polymerGr7Bounds.corners) {
      expand(px, py, tm.F * 0.9, tm.F * 0.6);
    }
  }
  const rawDeloc = showDelocalizedPi && !hasSubatomic ? analyzeDelocalizedPiSystems(displayGraph) : null;
  const deloc = applyAromaticityDisplayStyle(displayGraph, rawDeloc, aromaticityDisplayStyle).analysis;
  const delocSharedChargeIds = new Set<number>();
  const delocRingOutwardByAtom = new Map<number, [number, number]>();
  const netChargeForBounds = displayGraph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
  const totalAtomsForBounds =
    displayGraph.atoms.length +
    displayGraph.atoms.reduce((s, a) => s + Math.max(0, a.implicit_h || 0), 0);
  const isBracketedForBounds =
    !hasSubatomic &&
    bracketMode !== 'none' &&
    (bracketMode === 'intermediate' ||
      bracketMode === 'transition_state' ||
      bracketMode === 'polymer' ||
      (netChargeForBounds !== 0 && totalAtomsForBounds >= 2));
  if (deloc) {
    for (const grp of deloc.acyclicGroups) {
      if (grp.chargeAtomIds && grp.chargeAtomIds.length >= 2) {
        const netQ = grp.chargeAtomIds.reduce((s, id) => s + (atomMap.get(id)?.formal_charge ?? 0), 0);
        if (netQ !== 0) {
          for (const id of grp.chargeAtomIds) delocSharedChargeIds.add(id);
        }
      }
    }
    if (isBracketedForBounds && netChargeForBounds !== 0) {
      for (const ring of deloc.aromaticRings) {
        const ringAtoms = ring.atomIds.map((id) => atomMap.get(id)).filter((x): x is AtomNode => Boolean(x));
        if (ringAtoms.length !== ring.atomIds.length) continue;
        if (!ringAtoms.every((a) => a.atomic_num === 6 && a.radical_electrons === 0 && !(a.isotope != null && a.isotope > 0))) continue;
        const ringQ = ringAtoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
        if (ringQ !== 0 && Math.sign(ringQ) === Math.sign(netChargeForBounds)) {
          const rcx = ringAtoms.reduce((s, a) => s + a.pos_2d[0], 0) / ringAtoms.length;
          const rcy = ringAtoms.reduce((s, a) => s + a.pos_2d[1], 0) / ringAtoms.length;
          for (const a of ringAtoms) {
            delocSharedChargeIds.add(a.id);
            const dx = a.pos_2d[0] - rcx;
            const dy = a.pos_2d[1] - rcy;
            const l = Math.hypot(dx, dy) || 1;
            const prev = delocRingOutwardByAtom.get(a.id) ?? [0, 0];
            delocRingOutwardByAtom.set(a.id, [prev[0] + dx / l, prev[1] + dy / l]);
          }
        }
      }
    }
  }

  // Approximate outer charge / HBA / HBD badge padding along each atom's true outward vector
  // so radial stacks (lone pair + ½⁻/⅔⁻/⅓+/⅕−/⅐+ charge + HBA) never clip at card edges.
  const boundsBadgePts: Array<[number, number]> = [];
  if (showFormalCharges || showHbdHbaBadges) {
    const hbdSet = new Set(displayGraph.overlays?.hbd_atoms ?? []);
    const hbaSet = new Set(
      (displayGraph.overlays?.hba_atoms ?? []).filter((id) => {
        const a = atomMap.get(id);
        return Boolean(a && [7, 8, 9].includes(a.atomic_num) && (a.formal_charge ?? 0) <= 0 && (a.lone_pairs ?? 0) > 0);
      })
    );
    for (const a of displayGraph.atoms) {
      if (a.atomic_num <= 0) continue;
      const [ax, ay] = a.pos_2d;
      const hasQ =
        showFormalCharges &&
        ((a.formal_charge || 0) !== 0 || delocSharedChargeIds.has(a.id));
      const hasH = showHbdHbaBadges && (hbdSet.has(a.id) || hbaSet.has(a.id));
      if (!hasQ && !hasH) continue;
      let ox = 0;
      let oy = -1;
      const ringOut = delocRingOutwardByAtom.get(a.id);
      if (ringOut && Math.hypot(ringOut[0], ringOut[1]) > 1e-3) {
        const rl = Math.hypot(ringOut[0], ringOut[1]);
        ox = ringOut[0] / rl;
        oy = ringOut[1] / rl;
      } else {
        const nb = neighborMap.get(a.id);
        if (nb && nb.coords.length > 0) {
          const mx = nb.coords.reduce((s, p) => s + p[0], 0) / nb.coords.length;
          const my = nb.coords.reduce((s, p) => s + p[1], 0) / nb.coords.length;
          const dx = ax - mx;
          const dy = ay - my;
          const len = Math.hypot(dx, dy);
          if (len > 1e-3) {
            ox = dx / len;
            oy = dy / len;
          }
        }
      }
      const lbl = labelLayouts.get(a.id);
      const baseOff = lbl?.visible
        ? Math.max(lbl.boxHalfW, lbl.boxHalfH)
        : tm.pad;
      const lpExtra = showLonePairs && (lonePairsByAtom.get(a.id)?.length ?? 0) > 0 ? tm.lpDotRadius * 2 + dm.lpClearance : 0;
      let cursor = baseOff + lpExtra + dm.badgeClearance;
      if (hasQ) {
        const qr = delocSharedChargeIds.has(a.id) ? dm.chargeRadiusMulti : dm.chargeRadiusSingle;
        const qx = ax + ox * (cursor + qr);
        const qy = ay + oy * (cursor + qr);
        expand(qx, qy, qr, qr);
        boundsBadgePts.push([qx, qy]);
        obstacles.push({ minX: qx - qr, minY: qy - qr, maxX: qx + qr, maxY: qy + qr });
        cursor += qr * 2 + dm.badgeClearance;
      }
      if (hasH) {
        const hw = measureSarasaTextWidth('HBA', tm.F_sub) * 0.5 + dm.pillPadX;
        const hh = dm.pillHeight * 0.5;
        const hx = ax + ox * (cursor + Math.max(hw * Math.abs(ox), hh * Math.abs(oy)));
        const hy = ay + oy * (cursor + Math.max(hw * Math.abs(ox), hh * Math.abs(oy)));
        expand(hx, hy, hw, hh);
        obstacles.push({ minX: hx - hw, minY: hy - hh, maxX: hx + hw, maxY: hy + hh });
      }
    }
  }

  // Brackets
  const netCharge = displayGraph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
  const totalAtoms =
    displayGraph.atoms.length +
    displayGraph.atoms.reduce((s, a) => s + Math.max(0, a.implicit_h || 0), 0);
  const isBracketed =
    !hasSubatomic &&
    bracketMode !== 'none' &&
    (bracketMode === 'intermediate' ||
      bracketMode === 'transition_state' ||
      bracketMode === 'polymer' ||
      (netCharge !== 0 && totalAtoms >= 2));
  if (isBracketed) {
    const padX = dm.bracketPad;
    const padY = dm.bracketPad;
    let chargeLabel = '';
    if (netCharge !== 0) {
      const absQ = Math.abs(Math.round(netCharge));
      const sign = netCharge > 0 ? '+' : '−';
      chargeLabel = absQ === 1 ? sign : `${absQ}${sign}`;
    }
    const topRightLabel =
      bracketMode === 'transition_state'
        ? chargeLabel
          ? `${chargeLabel}‡`
          : '‡'
        : bracketMode === 'polymer'
          ? 'n'
          : chargeLabel;
    const rightLabelW = topRightLabel
      ? dm.bracketChargeGap + measureSarasaTextWidth(topRightLabel, tm.F) + rawTextStroke + dm.bracketChargeGap
      : 0;
    minX -= padX;
    maxX += padX + rightLabelW;
    minY -= padY + (topRightLabel ? tm.H_cap * 0.5 : 0);
    maxY += padY;
  }

  // External ('below-system') Πₘⁿ labels
  if (deloc) {
    const belowLabels = deloc.piSystemLabels.filter((x) => x.placement === 'below-system');
    if (belowLabels.length > 0) {
      const idxRatio = tm.F_sub / tm.F;
      const estPiF = Math.min(2.0 * tm.F, Math.max(tm.F, tm.F * 1.2));
      for (const sys of belowLabels) {
        const sysPts = sys.atomIds
          .map((id) => atomMap.get(id)?.pos_2d)
          .filter((p): p is [number, number] => Boolean(p));
        if (sysPts.length < 3) continue;
        const terms = sys.terms && sys.terms.length > 0
          ? sys.terms
          : [{ count: 1, centers: sys.centers, piElectrons: sys.piElectrons }];
        const idxF = estPiF * idxRatio;
        const swMain = rawTextStroke * (estPiF / tm.F);
        const piW = measureSarasaTextWidth('Π', estPiF);
        const idxGap = swMain * 0.5;
        const plusW = measureSarasaTextWidth(' + ', estPiF);
        const countGap = estPiF * 0.1 + swMain * 0.5;
        let inkW = 0;
        terms.forEach((t, ti) => {
          if (ti > 0) inkW += plusW;
          if (t.count > 1) inkW += measureSarasaTextWidth(String(t.count), estPiF) + swMain + countGap;
          const idxW = Math.max(
            measureSarasaTextWidth(String(t.centers), idxF),
            measureSarasaTextWidth(String(t.piElectrons), idxF)
          );
          inkW += piW + idxGap + idxW;
        });
        const w = inkW + swMain;
        const h = estPiF + swMain;
        const anchorX = (minX + maxX) * 0.5;
        let visualBottomY = maxY;
        for (const o of obstacles) {
          if (o.maxY > visualBottomY) visualBottomY = o.maxY;
        }
        const gap = dm.piGap + (showHbdHbaBadges || showFormalCharges ? tm.F_sub : 0);
        const cy = visualBottomY + gap + h * 0.5;
        const box: Box2D = {
          minX: anchorX - w * 0.5,
          minY: cy - h * 0.5,
          maxX: anchorX + w * 0.5,
          maxY: cy + h * 0.5,
        };
        expand(anchorX, cy, w * 0.5 + baseStroke, h * 0.5 + tm.pad);
        obstacles.push(box);
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    return { minX: -60, minY: -40, maxX: 60, maxY: 40 };
  }
  return { minX, minY, maxX, maxY };
}

const MoleculeSvgInner: React.FC<MoleculeSvgProps> = ({
  graph: rawGraph,
  hydrogenDisplayMode: hydrogenDisplayModeProp,
  customAtomDisplay: customAtomDisplayProp,
  renderScale,
  bondStrokeWidth: bondStrokeWidthProp,
  typographyScale = 1,
  isNuclearContext: _isNuclearContext = false,
  bracketMode = 'auto',
  draftArrows = [],
  showLonePairs = true,
  showFormalCharges = true,
  showDelocalizedPi = false,
  aromaticityDisplayStyle: aromaticityDisplayStyleProp,
  show2dFmoOverlay: show2dFmoOverlayProp,
  linearDelocStyle = 'double',
  showGasteigerHeatmap = false,
  heatmapMode,
  showHbdHbaBadges = true,
  showAtomIds = false,
  showCipLabels = false,
  forceExpandSuperatoms = false,
  excludeSuperatomAtomIds,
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
  const storeEnabledSuperatoms = useWorkspaceStore((s) => s.enabledSuperatoms);
  const storeBondStrokeWidth = useWorkspaceStore((s) => s.bondStrokeWidth);
  const storeAromaticityDisplayStyle = useWorkspaceStore((s) => s.aromaticityDisplayStyle);
  const storePolymerDegreeSymbol = useWorkspaceStore((s) => s.polymerDegreeSymbol) || 'n';
  const effectiveAromaticityStyle = aromaticityDisplayStyleProp ?? storeAromaticityDisplayStyle;
  const storeShow2dFmoOverlay = useWorkspaceStore((s) => s.show2dFmoOverlay);
  const effectiveShow2dFmo = show2dFmoOverlayProp ?? storeShow2dFmoOverlay;
  const storeOrbitalOverlay3D = useWorkspaceStore((s) =>
    effectiveShow2dFmo ? s.orbitalOverlay3D : 'none'
  );
  const storeSelectedMoIndex3D = useWorkspaceStore((s) =>
    effectiveShow2dFmo ? s.selectedMoIndex3D : null
  );
  const targetStrokePx = Math.max(
    0.5,
    Math.min(2.0, bondStrokeWidthProp ?? storeBondStrokeWidth ?? 1.0)
  );
  const safeRenderScale = Math.max(0.05, Math.min(3.5, renderScale ?? 1));
  // 「粗细倍率」：标准 1.0× = 1.0 px 标准键宽，范围 0.5×–2.0×。
  // 骨架键长恒定不变；文字采用更纱黑体 400 字重 + 线性描边（0.5×→0px, 1.0×→0.5px, 2.0×→1.5px）；
  // 字号与形式电荷/角标按 1.0× = 16px 基准温和联动，每提高 0.5× 增加 1px（0.5×→15px, 1.0×→16px, 1.5×→17px, 2.0×→18px），
  // 其余下标、质量数、形式电荷图标、孤对电子与键端裁剪盒统一按 textScale = F / 14 同步微调，适配高倍率下更宽的多键间距。
  const typeScale = Math.max(0.5, Math.min(2.0, typographyScale ?? bondStrokeWidthProp ?? storeBondStrokeWidth ?? 1));
  const textScale = (16 + 2 * (typeScale - 1)) / 14;
  const tm = getAtomTypographyMetrics(textScale);
  const ATOM_FONT_WEIGHT = 400;
  const rawTextStroke = Math.max(0, typeScale - 0.5); // 0.5x -> 0px, 1.0x -> 0.5px, 2.0x -> 1.5px
  const textThickStroke = (color: string, fontSize = tm.F) => {
    const sw = Number((rawTextStroke * (fontSize / tm.F)).toFixed(2));
    return sw > 0
      ? {
          stroke: color,
          strokeWidth: sw,
          strokeLinejoin: 'round' as const,
          paintOrder: 'stroke fill' as const,
        }
      : {};
  };
  // 目标线宽是卡片/画布上的 CSS 像素：按当前视口缩放反算至 viewBox 单位；
  // 对超大分子（如岩沙海葵毒素，viewBox 极大导致 renderScale 很小）按平均键长上限 0.075*targetStrokePx 约束，
  // 彻底避免 1.0× 倍率下大分子所有键退化为粗黑体。
  const effectiveHMode = hydrogenDisplayModeProp ?? storeHydrogenDisplayMode;
  const effectiveCustomAtomDisplay = customAtomDisplayProp ?? storeCustomAtomDisplay;
  const effectiveFlags = resolveAtomDisplayFlags(
    effectiveHMode,
    effectiveCustomAtomDisplay
  );
  const { showSkeletonCarbon } = effectiveFlags;
  const superatomActive =
    !forceExpandSuperatoms &&
    !interactive &&
    Boolean(effectiveFlags.abbreviateSuperatoms);
  const superatomMode: 'smart' | 'aggressive' =
    effectiveHMode === 'none' ? 'aggressive' : 'smart';
  const graph = React.useMemo(() => {
    if (!superatomActive) {
      return expandGraphHydrogensForDisplay(rawGraph, effectiveHMode, effectiveCustomAtomDisplay);
    }
    // 严格先收缩超原子、再展开剩余原子氢（避免 custom 全显式氢模式下把 Me/OMe/Ph 拆散）
    const res = contractGraphForSuperatomsDisplay(rawGraph, {
      enabled: true,
      mode: superatomMode,
      enabledAbbrs: storeEnabledSuperatoms,
      excludeAtomIds: excludeSuperatomAtomIds,
      expandAromatic: showDelocalizedPi && superatomMode === 'smart',
      expandAll:
        (showGasteigerHeatmap || (heatmapMode !== undefined && heatmapMode !== 'none') || effectiveShow2dFmo) &&
        superatomMode === 'smart',
    });
    return expandGraphHydrogensForDisplay(res.graph, effectiveHMode, effectiveCustomAtomDisplay);
  }, [
    rawGraph,
    effectiveHMode,
    effectiveCustomAtomDisplay,
    superatomActive,
    superatomMode,
    storeEnabledSuperatoms,
    excludeSuperatomAtomIds,
    showDelocalizedPi,
    showGasteigerHeatmap,
    heatmapMode,
    effectiveShow2dFmo,
  ]);
  const isDark = resolveTheme(themeId, customColors).isDark;
  const styledDeloc = React.useMemo(
    () =>
      applyAromaticityDisplayStyle(
        rawGraph,
        showDelocalizedPi ? analyzeDelocalizedPiSystems(rawGraph) : null,
        effectiveAromaticityStyle
      ),
    [showDelocalizedPi, rawGraph, effectiveAromaticityStyle]
  );
  const delocalizedPi = styledDeloc.analysis;
  const ringDashStyle = styledDeloc.ringDash;
  const hasSubatomicInRaw = React.useMemo(
    () => rawGraph.atoms.some((a) => isSubatomicParticleAtom(a)),
    [rawGraph]
  );
  const fmo2dReport = React.useMemo(
    () =>
      effectiveShow2dFmo && !hasSubatomicInRaw
        ? solveEhtOrbitalsWasmSync(rawGraph)
        : null,
    [effectiveShow2dFmo, hasSubatomicInRaw, rawGraph]
  );
  const helicalChirality = React.useMemo(
    () => (showCipLabels ? detectHelicalChirality(graph.atoms, graph.bonds) : null),
    [showCipLabels, graph]
  );
  const atomMap = new Map<number, AtomNode>();
  graph.atoms.forEach((a) => atomMap.set(a.id, a));

  // 全分子所有显示键长的算术平均值 L̄（同时用于多重键间距、离域内切圆缩进与大分子线宽比例上限）
  const avgDisplayBondLen = (() => {
    let sum = 0;
    let count = 0;
    for (const b of graph.bonds) {
      const a1 = atomMap.get(b.from);
      const a2 = atomMap.get(b.to);
      if (!a1 || !a2) continue;
      const l = Math.hypot(a2.pos_2d[0] - a1.pos_2d[0], a2.pos_2d[1] - a1.pos_2d[1]);
      if (l > 1e-3) {
        sum += l;
        count += 1;
      }
    }
    return count > 0 ? sum / count : 56;
  })();
  const dm = getStandardDrawingMetrics(tm, avgDisplayBondLen, targetStrokePx);
  const baseStroke = Math.min(
    targetStrokePx / safeRenderScale,
    avgDisplayBondLen * 0.075 * targetStrokePx
  );

  // 渲染前按当前原子状态二次过滤，防止旧图/旧 overlay 中的 K⁺、金属离子或自由基氮被误显示为 HBA。
  const hbdSet = new Set(
    graph.overlays.hbd_atoms.filter((id) => {
      const a = atomMap.get(id);
      if (!a || (a.atomic_num !== 7 && a.atomic_num !== 8)) return false;
      if ((a.implicit_h ?? 0) > 0) return true;
      return graph.bonds.some(
        (b) =>
          (b.from === id || b.to === id) &&
          (atomMap.get(b.from === id ? b.to : b.from)?.atomic_num ?? 0) === 1
      );
    })
  );
  const hbaSet = new Set(
    graph.overlays.hba_atoms.filter((id) => {
      const a = atomMap.get(id);
      if (!a || ![7, 8, 9].includes(a.atomic_num)) return false;
      if ((a.formal_charge ?? 0) > 0 || (a.lone_pairs ?? 0) <= 0) return false;
      if (a.atomic_num === 7 && (a.formal_charge ?? 0) === 0 && (a.radical_electrons ?? 0) > 0) return false;
      return true;
    })
  );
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
    if (num === 1 && den === 5) return `⅕${sign}`;
    if (num === 2 && den === 5) return `⅖${sign}`;
    if (num === 3 && den === 5) return `⅗${sign}`;
    if (num === 4 && den === 5) return `⅘${sign}`;
    if (num === 1 && den === 7) return `⅐${sign}`;
    return `${num}/${den}${sign}`;
  };
  const delocRingOutwardAngles = new Map<number, number>();
  const delocAcyclicOutwardAngles = new Map<number, number>();
  const openShellClarRadSet = new Set(
    showDelocalizedPi ? delocalizedPi?.openShellClar?.radicalAtomIds ?? [] : []
  );
  const delocRingPolygons: Array<Array<[number, number]>> = [];
  if (showDelocalizedPi && delocalizedPi) {
    for (const ring of delocalizedPi.aromaticRings) {
      const polyPts = ring.atomIds
        .map((id) => atomMap.get(id)?.pos_2d)
        .filter((p): p is [number, number] => Boolean(p));
      if (polyPts.length >= 3) delocRingPolygons.push(polyPts);
    }
    for (const grp of delocalizedPi.acyclicGroups) {
      if (grp.orderedAtomIds && grp.orderedAtomIds.length >= 3) {
        const oIds = grp.orderedAtomIds;
        for (let i = 1; i < oIds.length - 1; i++) {
          const pPrev = atomMap.get(oIds[i - 1])?.pos_2d;
          const pCur = atomMap.get(oIds[i])?.pos_2d;
          const pNext = atomMap.get(oIds[i + 1])?.pos_2d;
          if (!pPrev || !pCur || !pNext) continue;
          const l1 = Math.hypot(pPrev[0] - pCur[0], pPrev[1] - pCur[1]) || 1;
          const l2 = Math.hypot(pNext[0] - pCur[0], pNext[1] - pCur[1]) || 1;
          const u1x = (pPrev[0] - pCur[0]) / l1;
          const u1y = (pPrev[1] - pCur[1]) / l1;
          const u2x = (pNext[0] - pCur[0]) / l2;
          const u2y = (pNext[1] - pCur[1]) / l2;
          const bx = u1x + u2x;
          const by = u1y + u2y;
          if (Math.hypot(bx, by) > 0.05) {
            delocAcyclicOutwardAngles.set(oIds[i], Math.atan2(-by, -bx));
          }
        }
      }
      if (grp.ringAtomIds && grp.ringAtomIds.length >= 3) {
        const polyPts = grp.ringAtomIds
          .map((id) => atomMap.get(id)?.pos_2d)
          .filter((p): p is [number, number] => Boolean(p));
        if (polyPts.length >= 3) delocRingPolygons.push(polyPts);
      }
      const center = atomMap.get(grp.centerAtomId);
      const terms = (
        grp.chargeAtomIds && grp.chargeAtomIds.length >= 2
          ? grp.chargeAtomIds
          : grp.atomIds.filter((id) => id !== grp.centerAtomId)
      )
        .map((id) => atomMap.get(id))
        .filter((x): x is AtomNode => Boolean(x));
      if (grp.isLinearCumulene && terms.length === 2) {
        // Each terminal N of N₃⁻ keeps 1 outward sp σ lone pair; the remaining 4 electrons/pair form 2 orthogonal Π₃⁴ bonds
        for (const t of terms) {
          delocEqualLpMap.set(t.id, 1);
        }
      }
      if (terms.length >= 2) {
        const charges = terms.map((t) => t.formal_charge ?? 0);
        const allSameCharge = charges.every((q) => q === charges[0]);
        const sumQ = charges.reduce((s, q) => s + q, 0);
        if (!allSameCharge && sumQ !== 0) {
          const sharedText = formatSharedChargeText(sumQ, terms.length);
          for (const t of terms) {
            delocSharedChargeMap.set(t.id, { text: sharedText, isPositive: sumQ > 0 });
          }
          // 所有等价端基统一显示最小局域孤对电子数（非成键 σ/p 孤对），π 电子由离域实线表达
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

  // 中性茂金属夹心（如二茂铁 Fe²⁺ + 2 η⁵-Cp⁻，净电荷为 0）：按教材惯例隐藏内部配位分离电荷与环内孤对电子点
  const metalloceneSuppressedIds = new Set<number>();
  {
    const mcs = graph.coordination?.multicenter_groups ?? [];
    const byMetal = new Map<number, typeof mcs>();
    for (const mc of mcs) {
      if (mc.kind !== 'Hapticity' || mc.hapticity < 5) continue;
      const arr = byMetal.get(mc.center_atom_id) ?? [];
      arr.push(mc);
      byMetal.set(mc.center_atom_id, arr);
    }
    for (const [metalId, groups] of byMetal.entries()) {
      const mAtom = atomMap.get(metalId);
      if (!mAtom || groups.length < 2) continue;
      const ligIds = new Set<number>();
      for (const g of groups) for (const id of g.ligand_atom_ids) ligIds.add(id);
      let ligQ = 0;
      for (const id of ligIds) ligQ += atomMap.get(id)?.formal_charge ?? 0;
      if (mAtom.formal_charge > 0 && ligQ < 0 && mAtom.formal_charge + ligQ === 0) {
        metalloceneSuppressedIds.add(metalId);
        for (const id of ligIds) metalloceneSuppressedIds.add(id);
      }
    }
  }

  // 全碳芳香环离子（如 C₃H₃⁺、Cp⁻、C₇H₇⁺）开启大 π 键时：
  // 按教材规范隐藏单个环碳上的局域 HC 标签与局域孤对电子，并将净电荷均分到各环碳（⅓+ / ⅕− / ⅐+）且严格沿环外法线置于环外。
  const delocAromaticIonCarbonIds = new Set<number>();
  if (showDelocalizedPi && delocalizedPi) {
    const graphNetCharge = graph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
    if (graphNetCharge !== 0) {
      const outVecs = new Map<number, [number, number]>();
      for (const ring of delocalizedPi.aromaticRings) {
        const ringAtoms = ring.atomIds.map((id) => atomMap.get(id)).filter((x): x is AtomNode => Boolean(x));
        if (ringAtoms.length !== ring.atomIds.length) continue;
        if (
          !ringAtoms.every(
            (a) =>
              a.atomic_num === 6 &&
              a.radical_electrons === 0 &&
              !(a.isotope != null && a.isotope > 0)
          )
        ) {
          continue;
        }
        const ringNetQ = ringAtoms.reduce((s, a) => s + (a.formal_charge ?? 0), 0);
        if (ringNetQ === 0 || Math.sign(ringNetQ) !== Math.sign(graphNetCharge)) continue;
        const sameSignOnly = ringAtoms.every(
          (a) => (a.formal_charge ?? 0) === 0 || Math.sign(a.formal_charge) === Math.sign(ringNetQ)
        );
        if (!sameSignOnly) continue;
        const sharedText = formatSharedChargeText(ringNetQ, ringAtoms.length);
        const rcx = ringAtoms.reduce((s, a) => s + a.pos_2d[0], 0) / ringAtoms.length;
        const rcy = ringAtoms.reduce((s, a) => s + a.pos_2d[1], 0) / ringAtoms.length;
        for (const a of ringAtoms) {
          delocAromaticIonCarbonIds.add(a.id);
          delocSharedChargeMap.set(a.id, { text: sharedText, isPositive: ringNetQ > 0 });
          delocEqualLpMap.set(a.id, 0);
          const dx = a.pos_2d[0] - rcx;
          const dy = a.pos_2d[1] - rcy;
          const len = Math.hypot(dx, dy) || 1;
          const prev = outVecs.get(a.id) ?? [0, 0];
          outVecs.set(a.id, [prev[0] + dx / len, prev[1] + dy / len]);
        }
      }
      for (const [aid, [vx, vy]] of outVecs.entries()) {
        if (Math.hypot(vx, vy) > 1e-3) {
          delocRingOutwardAngles.set(aid, Math.atan2(vy, vx));
        }
      }
    }
  }

  const forceCarbonIds = buildForceShowCarbonSet(graph);
  const carbonConnectedIds = new Set<number>();
  for (const b of graph.bonds) {
    const u = atomMap.get(b.from);
    const v = atomMap.get(b.to);
    if (u?.atomic_num === 6 && v?.atomic_num === 6) {
      carbonConnectedIds.add(u.id);
      carbonConnectedIds.add(v.id);
    }
  }
  for (let atomIdx = 0; atomIdx < graph.atoms.length; atomIdx++) {
    const a = graph.atoms[atomIdx];
    const nb = neighborMap.get(a.id)!;
    const isMetalloceneMember = metalloceneSuppressedIds.has(a.id);
    const isDelocAromaticIonCarbon = delocAromaticIonCarbonIds.has(a.id);
    // 开启大 π 键显示时，有机碳骨架上已被均分至 delocSharedChargeMap 或全碳芳香环离域的电荷碳按键线式隐藏 C/HC；
    // 关闭大 π 键显示时，自动恢复显式 HC/CH₂。
    const isOpenShellClarRadCarbon =
      showDelocalizedPi &&
      a.atomic_num === 6 &&
      (openShellClarRadSet.has(a.id) ||
        (Boolean(delocalizedPi?.openShellClar) &&
          (a.radical_electrons ?? 0) > 0 &&
          graph.bonds.some(
            (b) =>
              (b.from === a.id || b.to === a.id) &&
              (delocalizedPi!.aromaticBondIds.has(b.id) ||
                delocalizedPi!.clarBondOrderOverrides.has(b.id))
          )));
    const isDelocChargedCarbon =
      showDelocalizedPi &&
      a.atomic_num === 6 &&
      (a.formal_charge !== 0 || isDelocAromaticIonCarbon) &&
      (delocSharedChargeMap.has(a.id) || isDelocAromaticIonCarbon) &&
      carbonConnectedIds.has(a.id) &&
      a.radical_electrons === 0 &&
      !(a.isotope != null && a.isotope > 0);
    const layoutAtom: AtomNode =
      (isMetalloceneMember || isDelocChargedCarbon || isOpenShellClarRadCarbon) && a.atomic_num === 6
        ? { ...a, formal_charge: 0, lone_pairs: 0, radical_electrons: 0 }
        : a;
    const forceShowThisCarbon =
      isDelocChargedCarbon || isOpenShellClarRadCarbon || (isMetalloceneMember && a.atomic_num === 6)
        ? false
        : forceCarbonIds.has(a.id);
    const layout = computeAtomLabelLayout(
      layoutAtom,
      nb.coords,
      nb.orders,
      showSkeletonCarbon || forceShowThisCarbon,
      textScale
    );
    labelLayouts.set(a.id, layout);
    if (showLonePairs) {
      if (
        isSubatomicParticleAtom(a) ||
        isPolymerAnchorAtom(a) ||
        ((isMetalloceneMember || isDelocAromaticIonCarbon || isOpenShellClarRadCarbon) && a.atomic_num === 6)
      ) {
        lonePairsByAtom.set(a.id, []);
      } else {
        const equalizedLp = delocEqualLpMap.get(a.id);
        const effectiveAtom: AtomNode = delocRadicalCenterIds.has(a.id)
          ? { ...a, radical_electrons: 1, lone_pairs: 0 }
          : delocRadicalTerminalIds.has(a.id)
            ? { ...a, radical_electrons: 0, lone_pairs: Math.max(2, a.lone_pairs) }
            : equalizedLp !== undefined
              ? { ...a, lone_pairs: equalizedLp }
              : a;
        lonePairsByAtom.set(
          a.id,
          computeLonePairDots(effectiveAtom, nb.coords, undefined, layout.hPlacement, textScale, layout.symWidth)
        );
      }
    }
    const atomCircumR = layout.visible
      ? Math.hypot(layout.symWidth / 2, tm.H_cap / 2)
      : tm.pad;
    if (
      a.atomic_num > 0 &&
      !isMetalloceneMember &&
      (a.formal_charge !== 0 || delocSharedChargeMap.has(a.id))
    ) {
      const sharedInfo = delocSharedChargeMap.get(a.id);
      const isMulti = Boolean(sharedInfo && sharedInfo.text.length >= 2);
      const chargeR = isMulti ? dm.chargeRadiusMulti : dm.chargeRadiusSingle;
      const outwardAngle = delocRingOutwardAngles.get(a.id);
      badgeRequests.push({
        atomId: a.id,
        kind: 'charge',
        width: chargeR * 2,
        height: chargeR * 2,
        baseRadius: atomCircumR + dm.badgeClearance + chargeR,
        preferAngle: outwardAngle ?? delocAcyclicOutwardAngles.get(a.id) ?? -Math.PI / 4,
      });
    }
    if (showCipLabels && cipAtomMap.has(a.id)) {
      const cipTxt = `(${cipAtomMap.get(a.id)})`;
      const cipW = measureSarasaTextWidth(cipTxt, tm.F_sub) + tm.pad * 1.6;
      const cipH = tm.F_sub + tm.pad * 1.2;
      badgeRequests.push({
        atomId: a.id,
        kind: 'cip',
        width: cipW,
        height: cipH,
        baseRadius: atomCircumR + tm.pad + Math.hypot(cipW / 2, cipH / 2),
        // 手性 (R)/(S) 标注优先放原子正上方，与非环大 π 键 Πₘⁿ 正下方天然上下分流
        preferAngle: -Math.PI / 2,
      });
    }
    if (showHbdHbaBadges && (hbdSet.has(a.id) || hbaSet.has(a.id))) {
      const hbdW = measureSarasaTextWidth('HBD', tm.F_sub) + tm.pad;
      const hbdH = tm.F_sub * 1.15;
      badgeRequests.push({
        atomId: a.id,
        kind: 'hbdHba',
        width: hbdW,
        height: hbdH,
        baseRadius: atomCircumR + tm.pad + Math.hypot(hbdW / 2, hbdH / 2),
      });
    }
    if (showAtomIds) {
      const idW = measureSarasaTextWidth(`#${a.id}`, tm.F_sub) + tm.pad;
      const idH = tm.F_sub * 1.15;
      badgeRequests.push({
        atomId: a.id,
        kind: 'atomId',
        width: idW,
        height: idH,
        baseRadius: atomCircumR + tm.pad + Math.hypot(idW / 2, idH / 2),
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
      const pqW = measureSarasaTextWidth('+0.00', tm.F_sub) + tm.pad;
      const pqH = tm.F_sub * 1.2;
      badgeRequests.push({
        atomId: a.id,
        kind: 'partialCharge',
        width: pqW,
        height: pqH,
        baseRadius:
          (lbl?.hPlacement === 'bottom' ? tm.H_cap * 1.5 + tm.pad * 2 : atomCircumR + tm.pad) + pqH * 0.7,
        preferAngle: Math.PI / 2,
      });
    }
  }
  // Pre-collect star delocalized arc obstacles (so NO₃⁻ center N's '+' stays clear of star arcs)
  // and upper N₃⁻ linear cumulene line obstacles (so central N's '+' clears the upper solid line)
  const badgeExtraObstacles: Box2D[] = [];
  if (showDelocalizedPi && delocalizedPi) {
    for (const grp of delocalizedPi.acyclicGroups) {
      if (grp.isLinearCumulene && grp.orderedAtomIds && grp.orderedAtomIds.length === 3 && linearDelocStyle === 'double') {
        const p0 = atomMap.get(grp.orderedAtomIds[0])?.pos_2d;
        const p1 = atomMap.get(grp.orderedAtomIds[1])?.pos_2d;
        const p2 = atomMap.get(grp.orderedAtomIds[2])?.pos_2d;
        if (p0 && p1 && p2) {
          const dx = p2[0] - p0[0];
          const dy = p2[1] - p0[1];
          const len = Math.hypot(dx, dy) || 1;
          let nx = -dy / len;
          let ny = dx / len;
          if (ny < -0.01) {
            nx = -nx;
            ny = -ny;
          }
          const l1 = labelLayouts.get(grp.orderedAtomIds[1]);
          const off = Math.max(dm.delocGap, l1?.visible ? tm.H_cap * 0.5 + dm.badgeClearance + baseStroke : 0);
          const padHalf = Math.max(2, baseStroke * 0.5 + tm.pad * 0.25);
          for (const frac of [0.25, 0.5, 0.75]) {
            const bx = p0[0] + dx * frac - nx * off;
            const by = p0[1] + dy * frac - ny * off;
            badgeExtraObstacles.push({
              minX: bx - padHalf,
              minY: by - padHalf,
              maxX: bx + padHalf,
              maxY: by + padHalf,
            });
          }
        }
        continue;
      }
      if (grp.orderedAtomIds && grp.orderedAtomIds.length >= 3) continue;
      const center = atomMap.get(grp.centerAtomId);
      const termIds = grp.chargeAtomIds ?? grp.atomIds.filter((id) => id !== grp.centerAtomId);
      if (!center || termIds.length < 3) continue;
      const [cx, cy] = center.pos_2d;
      const termItems = termIds
        .map((id) => {
          const p = atomMap.get(id)?.pos_2d;
          return p ? { id, ang: Math.atan2(p[1] - cy, p[0] - cx), pos: p } : null;
        })
        .filter((x): x is { id: number; ang: number; pos: [number, number] } => Boolean(x))
        .sort((a, b) => a.ang - b.ang);
      for (let i = 0; i < termItems.length; i++) {
        const t1 = termItems[i];
        const t2 = termItems[(i + 1) % termItems.length];
        const span = i + 1 < termItems.length ? t2.ang - t1.ang : t2.ang + 2 * Math.PI - t1.ang;
        if (span <= 0.35 || span >= Math.PI * 1.05) continue;
        const lenA = Math.hypot(t1.pos[0] - cx, t1.pos[1] - cy);
        const lenB = Math.hypot(t2.pos[0] - cx, t2.pos[1] - cy);
        if (lenA < 1e-2 || lenB < 1e-2) continue;
        const L = (lenA + lenB) * 0.5;
        const halfAlpha = span * 0.5;
        const apothem = (L * 0.5) * Math.tan(halfAlpha);
        const distCO = (L * 0.5) / Math.max(1e-4, Math.cos(halfAlpha));
        const rArc = Math.max(4, apothem - dm.delocGap);
        const midAng = t1.ang + halfAlpha;
        const ocx = cx + Math.cos(midAng) * distCO;
        const ocy = cy + Math.sin(midAng) * distCO;
        const nTotal = Math.max(3, (2 * Math.PI) / Math.max(0.12, Math.PI - span));
        const effSpan = Math.min(2 * Math.PI - 0.08, Math.max(0.25, (2 * Math.PI * 2) / nTotal));
        const backAng = Math.atan2(cy - ocy, cx - ocx);
        const padHalf = Math.max(2, baseStroke * 0.5 + tm.pad * 0.25);
        for (let s = -2; s <= 2; s++) {
          const sa = backAng + (s / 2) * effSpan * 0.5;
          const px = ocx + Math.cos(sa) * rArc;
          const py = ocy + Math.sin(sa) * rArc;
          badgeExtraObstacles.push({
            minX: px - padHalf,
            minY: py - padHalf,
            maxX: px + padHalf,
            maxY: py + padHalf,
          });
        }
      }
    }
  }
  const badgePlacements = resolveMoleculeBadgePlacements(
    graph,
    labelLayouts,
    lonePairsByAtom,
    badgeRequests,
    textScale,
    badgeExtraObstacles.length > 0 || delocRingPolygons.length > 0
      ? { extraObstacles: badgeExtraObstacles, ringPolygons: delocRingPolygons }
      : undefined
  );
  const chargeBadgeCircles: ClipCircle2D[] = [];
  if (showFormalCharges) {
    for (const [key, placement] of badgePlacements.entries()) {
      if (!key.endsWith(':charge')) continue;
      const bw = placement.box.maxX - placement.box.minX;
      const bh = placement.box.maxY - placement.box.minY;
      chargeBadgeCircles.push({
        cx: placement.x,
        cy: placement.y,
        r: Math.max(bw, bh) * 0.5 + dm.badgeClearance,
      });
    }
  }

  // 检测三维笼状/桥环投影中的非邻接键交叉，记录每条前景键所跨越的背景键线段与线宽，
  // 沿背景键自身方向在精确交点处绘制平头断口（彻底消除斜切锯齿与顶点误切）
  const crossingOverBonds = new Set<number>();
  const recordCrossing = (overId: number) => {
    crossingOverBonds.add(overId);
  };
  const isFrontStereoBond = (b: BondEdge) =>
    b.stereo === 'Wedge' || b.stereo === 'Bold' || b.stereo === 'HollowWedge';
  const frontStereoAtomIds = new Set<number>();
  for (const b of graph.bonds) {
    if (isFrontStereoBond(b)) {
      frontStereoAtomIds.add(b.from);
      frontStereoAtomIds.add(b.to);
    }
  }
  const frontStereoScore = (b: BondEdge) =>
    isFrontStereoBond(b)
      ? 2
      : frontStereoAtomIds.has(b.from) || frontStereoAtomIds.has(b.to)
        ? 1
        : 0;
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
        // 1. 显式前景立体键（Wedge / Bold / HollowWedge 及其相连前景终环边，如六螺烯前景环）
        //    优先级必须高于自动优化得到的 3D Z：2D 笼/螺烯投影中 Bold 才是“前景”的唯一权威；
        //    自动 3D 构象的 Z 朝向可能与 2D 投影（P/M、投影轴）不一致，若先看 Z 会把前景 Bold 压到背景环下方。
        // 2. 同为前景或同为背景时，若具备真实 3D 坐标且 Z 深度差异显著，再按更大 Z 压过；
        // 3. 否则按等轴测下方（更大 Y，视觉前景）压过上方背键。
        const scoreI = frontStereoScore(bi);
        const scoreJ = frontStereoScore(bj);
        const has3Di = Boolean(ai1.pos_3d && ai2.pos_3d);
        const has3Dj = Boolean(aj1.pos_3d && aj2.pos_3d);
        const midZi = has3Di ? (ai1.pos_3d![2] + ai2.pos_3d![2]) * 0.5 : 0;
        const midZj = has3Dj ? (aj1.pos_3d![2] + aj2.pos_3d![2]) * 0.5 : 0;
        let biOver: boolean;
        if (scoreI !== scoreJ) {
          biOver = scoreI > scoreJ;
        } else if (has3Di && has3Dj && Math.abs(midZi - midZj) > 0.25) {
          biOver = midZi >= midZj;
        } else {
          const midYi = (y1 + y2) * 0.5;
          const midYj = (y3 + y4) * 0.5;
          biOver = midYi >= midYj;
        }
        if (biOver) {
          recordCrossing(bi.id);
        } else {
          recordCrossing(bj.id);
        }
      }
    }
  }
  const backgroundBonds =
    crossingOverBonds.size > 0
      ? graph.bonds.filter((b) => !crossingOverBonds.has(b.id))
      : graph.bonds;
  const foregroundCrossingBonds =
    crossingOverBonds.size > 0
      ? graph.bonds.filter((b) => crossingOverBonds.has(b.id))
      : [];
  const crossingGapPx = Math.max(2.2, baseStroke * 1.15);
  // 离域体系统一渲染标准：纯实线同单键目标线宽 baseStroke，1.0px 标准态间距为 0.10L̄，随线宽等比联动（0.5–2.5px -> 0.05–0.25L̄）
  const DELOC_STROKE = baseStroke;
  const wrapPi = (rad: number) => {
    let x = rad;
    while (x > Math.PI) x -= 2 * Math.PI;
    while (x < -Math.PI) x += 2 * Math.PI;
    return x;
  };
  const unifiedMultiBondGap = dm.delocGap;

  // 双键 (E)/(Z) 角标同样纳入避碰：避开原子标签、孤对电子点与所有原子角标（如 ⅓+）。
  const bondCipPlacements = new Map<
    number,
    { x: number; y: number; box: { minX: number; minY: number; maxX: number; maxY: number } }
  >();
  if (showCipLabels) {
    const obstacles: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = [];
    for (const p of badgePlacements.values()) obstacles.push(p.box);
    for (const a of graph.atoms) {
      const l = labelLayouts.get(a.id);
      if (l?.visible) {
        obstacles.push({
          minX: a.pos_2d[0] + l.boxLeft,
          minY: a.pos_2d[1] + l.boxTop,
          maxX: a.pos_2d[0] + l.boxRight,
          maxY: a.pos_2d[1] + l.boxBottom,
        });
      }
      for (const [lx, ly] of lonePairsByAtom.get(a.id) ?? []) {
        const r = tm.lpDotRadius + tm.pad * 0.4;
        obstacles.push({ minX: lx - r, minY: ly - r, maxX: lx + r, maxY: ly + r });
      }
    }
    for (const bond of graph.bonds) {
      if (showDelocalizedPi && delocalizedPi?.aromaticBondIds.has(bond.id)) continue;
      const cfg = cipBondMap.get(bond.id);
      if (!cfg) continue;
      const a1 = atomMap.get(bond.from);
      const a2 = atomMap.get(bond.to);
      if (!a1 || !a2) continue;
      const mx = (a1.pos_2d[0] + a2.pos_2d[0]) / 2;
      const my = (a1.pos_2d[1] + a2.pos_2d[1]) / 2;
      const dx = a2.pos_2d[0] - a1.pos_2d[0];
      const dy = a2.pos_2d[1] - a1.pos_2d[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const bTxt = `(${cfg})`;
      const bW = measureSarasaTextWidth(bTxt, tm.F_sub) + tm.pad * 1.6;
      const bH = tm.F_sub + tm.pad * 1.2;
      const baseOff = unifiedMultiBondGap * 0.5 + bH * 0.5 + tm.pad;
      const step = tm.pad * 1.5;
      // 双键 (E)/(Z) 手性标注优先尝试屏幕正上方侧（ny * side < 0），遇碰撞再自动切到另一侧
      const sideOrder: Array<1 | -1> = ny < -1e-4 ? [1, -1] : ny > 1e-4 ? [-1, 1] : [1, -1];
      let chosen: { x: number; y: number; box: { minX: number; minY: number; maxX: number; maxY: number } } | null = null;
      for (const side of sideOrder) {
        for (const extra of [0, step, step * 2, step * 3, step * 5]) {
          const cx = mx + nx * side * (baseOff + extra);
          const cy = my + ny * side * (baseOff + extra);
          const box = { minX: cx - bW / 2, minY: cy - bH / 2, maxX: cx + bW / 2, maxY: cy + bH / 2 };
          if (!obstacles.some((o) => rectsOverlap(box, o, tm.pad * 0.5))) {
            chosen = { x: cx, y: cy, box };
            break;
          }
        }
        if (chosen) break;
      }
      if (!chosen) {
        const fallbackSide = sideOrder[0];
        const cx = mx + nx * fallbackSide * baseOff;
        const cy = my + ny * fallbackSide * baseOff;
        chosen = { x: cx, y: cy, box: { minX: cx - bW / 2, minY: cy - bH / 2, maxX: cx + bW / 2, maxY: cy + bH / 2 } };
      }
      obstacles.push(chosen.box);
      bondCipPlacements.set(bond.id, chosen);
    }
  }

  const computeRingMetrics = (pts: Array<[number, number]>) => {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    let minApothem = Infinity;
    let edgeSum = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      const edgeLen = Math.hypot(x2 - x1, y2 - y1) || 1;
      edgeSum += edgeLen;
      const dist = Math.abs((x2 - x1) * (y1 - cy) - (x1 - cx) * (y2 - y1)) / edgeLen;
      if (dist < minApothem) minApothem = dist;
    }
    const avgEdgeLen = edgeSum / pts.length;
    const apothem = Number.isFinite(minApothem) ? minApothem : 14;
    const radius = Math.max(4, apothem - unifiedMultiBondGap);
    return { cx, cy, apothem, avgEdgeLen, radius };
  };

  // 为前景交叉键构建纯几何区间断开线段列表（零遮罩、零白块、断口严格垂直于下层键轴）
  const foregroundOverSegments: CrossingOverSegment[] = [];
  if (foregroundCrossingBonds.length > 0) {
    for (const bond of foregroundCrossingBonds) {
      const a = atomMap.get(bond.from);
      const b = atomMap.get(bond.to);
      if (!a || !b) continue;
      const [rawX1, rawY1] = a.pos_2d;
      const [rawX2, rawY2] = b.pos_2d;
      const rawDx = rawX2 - rawX1;
      const rawDy = rawY2 - rawY1;
      const rawLen = Math.hypot(rawDx, rawDy) || 1;
      const nx = -rawDy / rawLen;
      const ny = rawDx / rawLen;
      const layoutA = labelLayouts.get(bond.from) ?? null;
      const layoutB = labelLayouts.get(bond.to) ?? null;
      const { x1, y1, x2, y2, dx, dy } = clipBondEndpoints(rawX1, rawY1, rawX2, rawY2, layoutA, layoutB);
      const multiBondGap = unifiedMultiBondGap;
      const isAromaticPiBond = Boolean(delocalizedPi?.aromaticBondIds.has(bond.id));
      const clarOverrideOrder = delocalizedPi?.clarBondOrderOverrides.get(bond.id);
      const effectiveOrder = clarOverrideOrder ?? bond.order;
      const isDelocCurvePiBond = Boolean(delocalizedPi?.acyclicBondMap.get(bond.id));
      const mainW =
        bond.stereo === 'Bold'
          ? baseStroke * 2.0
          : bond.order === 1 && (bond.stereo === 'Wedge' || bond.stereo === 'HollowWedge')
            ? Math.max(5.0, baseStroke * 2.4)
            : baseStroke;

      if (effectiveOrder === 2 && !isAromaticPiBond && !isDelocCurvePiBond) {
        const effMultiBondGap = bond.stereo === 'Bold' ? multiBondGap + baseStroke * 0.5 : multiBondGap;
        const layout = computeDoubleBondLayout(graph, bond, nx, ny, effMultiBondGap);
        if (layout.mode === 'inner' || bond.stereo === 'Bold') {
          foregroundOverSegments.push({ x1, y1, x2, y2, strokeW: mainW, bondId: bond.id, fromId: bond.from, toId: bond.to });
          const gap = effMultiBondGap * (layout.mode === 'inner' ? layout.side : 1);
          const pClip = clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, nx * gap, ny * gap, layoutA, layoutB);
          let ix1 = layoutA?.visible ? pClip.x1 : rawX1 + rawDx * layout.trimStart + nx * gap;
          let iy1 = layoutA?.visible ? pClip.y1 : rawY1 + rawDy * layout.trimStart + ny * gap;
          let ix2 = layoutB?.visible ? pClip.x2 : rawX2 - rawDx * layout.trimEnd + nx * gap;
          let iy2 = layoutB?.visible ? pClip.y2 : rawY2 - rawDy * layout.trimEnd + ny * gap;
          const proj = (ix2 - ix1) * (rawDx / rawLen) + (iy2 - iy1) * (rawDy / rawLen);
          if (proj < 2) {
            ix1 = x1 + dx * 0.12 + nx * gap;
            iy1 = y1 + dy * 0.12 + ny * gap;
            ix2 = x1 + dx * 0.88 + nx * gap;
            iy2 = y1 + dy * 0.88 + ny * gap;
          }
          foregroundOverSegments.push({ x1: ix1, y1: iy1, x2: ix2, y2: iy2, strokeW: baseStroke, bondId: bond.id, fromId: bond.from, toId: bond.to });
        } else {
          const { line1, line2 } = computeCenteredDoubleBondLines(
            graph,
            bond,
            x1,
            y1,
            x2,
            y2,
            layoutA,
            layoutB,
            multiBondGap * 0.5
          );
          foregroundOverSegments.push(
            { x1: line1[0], y1: line1[1], x2: line1[2], y2: line1[3], strokeW: baseStroke, bondId: bond.id, fromId: bond.from, toId: bond.to },
            { x1: line2[0], y1: line2[1], x2: line2[2], y2: line2[3], strokeW: baseStroke, bondId: bond.id, fromId: bond.from, toId: bond.to }
          );
        }
      } else if (bond.order === 3) {
        const off = multiBondGap;
        const p1 = clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, nx * off, ny * off, layoutA, layoutB);
        const p2 = clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, -nx * off, -ny * off, layoutA, layoutB);
        foregroundOverSegments.push(
          { x1, y1, x2, y2, strokeW: baseStroke, bondId: bond.id, fromId: bond.from, toId: bond.to },
          { x1: p1.x1, y1: p1.y1, x2: p1.x2, y2: p1.y2, strokeW: baseStroke, bondId: bond.id, fromId: bond.from, toId: bond.to },
          { x1: p2.x1, y1: p2.y1, x2: p2.x2, y2: p2.y2, strokeW: baseStroke, bondId: bond.id, fromId: bond.from, toId: bond.to }
        );
      } else {
        foregroundOverSegments.push({ x1, y1, x2, y2, strokeW: mainW, bondId: bond.id, fromId: bond.from, toId: bond.to });
      }
    }
  }

  /**
   * 通过二分法在以端距 D 为弦的对称圆弧上插入 missingInterior = m - 1 个顶点，
   * 使补齐的 m 条折线段长度严格等于 L，并与原开放链构成等边凸 N 边形。
   */
  const placeEquilateralClosingVertices = (
    pStart: [number, number],
    pEnd: [number, number],
    L: number,
    m: number,
    outwardSign: number
  ): Array<[number, number]> => {
    if (m <= 1) return [];
    const dx = pEnd[0] - pStart[0];
    const dy = pEnd[1] - pStart[1];
    const D = Math.hypot(dx, dy);
    if (D < 1e-3 || m * L <= D + 1e-3) return [];
    const ux = dx / D;
    const uy = dy / D;
    const nx = -uy * outwardSign;
    const ny = ux * outwardSign;
    const mx = (pStart[0] + pEnd[0]) * 0.5;
    const my = (pStart[1] + pEnd[1]) * 0.5;
    // 解 m * 2 * R * sin(phi / (2m)) = m * L, 其中 R = (D/2) / sin(phi/2)
    // => sin(phi / (2m)) / sin(phi / 2) = L / D
    const targetRatio = L / D;
    let lo = 0.02;
    let hi = 2 * Math.PI - 0.08;
    const evalRatio = (phi: number) => Math.sin(phi / (2 * m)) / Math.sin(phi * 0.5);
    // phi ∈ (0, 2π) 增大时 ratio = sin(phi/(2m))/sin(phi/2) 严格单调递增（由 1/m 增至 +∞）
    if (evalRatio(lo) > targetRatio || evalRatio(hi) < targetRatio) return [];
    for (let it = 0; it < 42; it++) {
      const mid = (lo + hi) * 0.5;
      if (evalRatio(mid) < targetRatio) lo = mid;
      else hi = mid;
    }
    const phi = (lo + hi) * 0.5;
    const halfPhi = phi * 0.5;
    const R = (D * 0.5) / Math.max(1e-5, Math.sin(halfPhi));
    const centerOffset = R * Math.cos(halfPhi);
    const ocx = mx - nx * centerOffset;
    const ocy = my - ny * centerOffset;
    const angStart = Math.atan2(pStart[1] - ocy, pStart[0] - ocx);
    const angEnd = Math.atan2(pEnd[1] - ocy, pEnd[0] - ocx);
    const delta = wrapPi(angEnd - angStart);
    // 确保新顶点沿 outwardSign 方向拱起（不穿越原链内侧）
    let step = delta / m;
    const testAng = angStart + step;
    const testDot = (ocx + R * Math.cos(testAng) - mx) * nx + (ocy + R * Math.sin(testAng) - my) * ny;
    if (testDot < 0) {
      const longDelta = delta >= 0 ? delta - 2 * Math.PI : delta + 2 * Math.PI;
      step = longDelta / m;
    }
    const added: Array<[number, number]> = [];
    for (let j = 1; j < m; j++) {
      const a = angStart + step * j;
      added.push([ocx + R * Math.cos(a), ocy + R * Math.sin(a)]);
    }
    return added;
  };

  /**
   * 统一将开放 V 形 / 星形单扇区 / 同向不完整环补齐为等边凸多边形，
   * 并判定是否为正多边形（误差 ≤ 3.5°）。
   */
  const completeOpenChainToEquilateralPolygon = (chainPts: Array<[number, number]>): {
    isRegular: boolean;
    totalEdges: number;
    avgEdgeLen: number;
    polyPts?: Array<[number, number]>;
    cx?: number;
    cy?: number;
    apothem?: number;
  } | null => {
    const k = chainPts.length - 1;
    if (k < 2) return null;
    let edgeSum = 0;
    const segLens: number[] = [];
    for (let i = 0; i < k; i++) {
      const l = Math.hypot(chainPts[i + 1][0] - chainPts[i][0], chainPts[i + 1][1] - chainPts[i][1]);
      if (l < 1e-2) return null;
      segLens.push(l);
      edgeSum += l;
    }
    const L = edgeSum / k;

    // 情况 1：V 形 / 星形相邻双键 A - C - B（k = 2）
    if (k === 2) {
      const [posA, centerPos, posB] = chainPts;
      const [cx, cy] = centerPos;
      const vAx = posA[0] - cx;
      const vAy = posA[1] - cy;
      const vBx = posB[0] - cx;
      const vBy = posB[1] - cy;
      const lenA = segLens[0];
      const lenB = segLens[1];
      const uAx = vAx / lenA;
      const uAy = vAy / lenA;
      const uBx = vBx / lenB;
      const uBy = vBy / lenB;
      const cosAlpha = Math.max(-1, Math.min(1, uAx * uBx + uAy * uBy));
      const alpha = Math.acos(cosAlpha);
      if (alpha < 0.35 || alpha > Math.PI - 0.12) return null;

      const extAngle = Math.PI - alpha;
      const nIdeal = (2 * Math.PI) / Math.max(0.12, extAngle);
      const halfAlpha = alpha * 0.5;
      let bx = uAx + uBx;
      let by = uAy + uBy;
      const bLen = Math.hypot(bx, by);
      if (bLen < 1e-3) return null;
      bx /= bLen;
      by /= bLen;
      const apothem = (L * 0.5) * Math.tan(halfAlpha);
      const distCO = (L * 0.5) / Math.max(1e-4, Math.cos(halfAlpha));
      // 统一使用内切正圆规则（连续平滑，无 3.5° 椭圆跳变）
      return {
        isRegular: true,
        totalEdges: Math.max(3, nIdeal),
        avgEdgeLen: L,
        cx: cx + bx * distCO,
        cy: cy + by * distCO,
        apothem,
      };
    }

    // 情况 2：k >= 3 的同向开放凸弧 / 未闭合不完整环 → 补齐为等边凸多边形并统一按内切正圆求解
    const pStart = chainPts[0];
    const pEnd = chainPts[k];
    const D = Math.hypot(pEnd[0] - pStart[0], pEnd[1] - pStart[1]);
    const m = Math.max(1, Math.ceil(D / L + 0.05));
    const midChainX = chainPts.reduce((s, p) => s + p[0], 0) / chainPts.length;
    const midChainY = chainPts.reduce((s, p) => s + p[1], 0) / chainPts.length;
    const ex = pEnd[0] - pStart[0];
    const ey = pEnd[1] - pStart[1];
    const chordMx = (pStart[0] + pEnd[0]) * 0.5;
    const chordMy = (pStart[1] + pEnd[1]) * 0.5;
    const outwardSign = (midChainX - chordMx) * (-ey) + (midChainY - chordMy) * ex <= 0 ? 1 : -1;
    const extra = m === 1 ? [] : placeEquilateralClosingVertices(pEnd, pStart, L, m, -outwardSign);
    const polyPts = [...chainPts, ...extra];
    if (polyPts.length < 3) return null;
    const rm = computeRingMetrics(polyPts);
    return {
      isRegular: true,
      totalEdges: polyPts.length,
      avgEdgeLen: rm.avgEdgeLen,
      polyPts,
      cx: rm.cx,
      cy: rm.cy,
      apothem: rm.apothem,
    };
  };

  /**
   * 在已补齐（或固有）的凸多边形内绘制纯实线内切正圆离域弧：
   * - 圆心角严格按 θ = 2π * k / totalEdges 对称展开；
   * - 半径统一为内切正圆半径 r = apothem - 0.10L̄（彻底消除 3.5° 椭圆跳变）。
   */
  const buildConvexPolygonDelocArc = (
    polyPts: Array<[number, number]>,
    chainPts: Array<[number, number]>,
    conjugatedBonds: number,
    totalEdges: number,
    regularHint?: { cx: number; cy: number; apothem: number; avgEdgeLen: number }
  ) => {
    const exactSpan = (2 * Math.PI * conjugatedBonds) / Math.max(3, totalEdges);
    const effSpan = Math.min(2 * Math.PI - 0.08, Math.max(0.25, exactSpan));

    const metrics = regularHint ?? (polyPts.length >= 3 ? computeRingMetrics(polyPts) : null);
    if (!metrics) return null;
    const { cx, cy, apothem } = metrics;
    const radius = Math.max(4, apothem - unifiedMultiBondGap);
    const angles = chainPts.map(([px, py]) => Math.atan2(py - cy, px - cx));
    let totalSweep = 0;
    for (let i = 0; i < angles.length - 1; i++) totalSweep += wrapPi(angles[i + 1] - angles[i]);
    if (Math.abs(totalSweep) < 0.05) return null;
    const dir = totalSweep >= 0 ? 1 : -1;
    const midAngle = angles[0] + totalSweep * 0.5;
    const effSweep = dir * effSpan;
    const aStart = midAngle - effSweep * 0.5;
    const aEnd = midAngle + effSweep * 0.5;
    const sx = cx + radius * Math.cos(aStart);
    const sy = cy + radius * Math.sin(aStart);
    const ex = cx + radius * Math.cos(aEnd);
    const ey = cy + radius * Math.sin(aEnd);
    const largeArc = Math.abs(effSweep) > Math.PI ? 1 : 0;
    const sweepFlag = effSweep >= 0 ? 1 : 0;
    return {
      d: `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${largeArc} ${sweepFlag} ${ex.toFixed(2)} ${ey.toFixed(2)}`,
    };
  };

  /**
   * 开放链离域路径构建（纯实线、零虚线、零凸角 miter 平行折线）：
   * - 纯交替锯齿链（pentadienyl / heptatrienyl 等）：严格遵守 AGENTS.md，选总长度更长（对称则更空旷）的一侧，
   *   每个凹拐点绘制覆盖相邻两整键的完整内切圆弧（r = apothem - dm.delocGap），相邻圆弧端点直接以单条直线段连接。
   * - 混合弯折链（如 cis-trans acac⁻：R, L, L）：采用略调整的方案 C——按连续同号转角分段，
   *   每段在自身凹侧绘制内切纯圆弧（r = apothem - dm.delocGap），在变号拐点键上分别收于 t = 1/3 与 t = 2/3，
   *   相邻分弧端点直接用单条直线段连接。
   */
  const buildZigzagDelocPath = (
    chainIds: number[],
    chainPts: Array<[number, number]>,
    sideSign: 1 | -1
  ) => {
    const segLens: number[] = [];
    const segUnits: Array<[number, number]> = [];
    for (let i = 0; i < chainPts.length - 1; i++) {
      const sdx = chainPts[i + 1][0] - chainPts[i][0];
      const sdy = chainPts[i + 1][1] - chainPts[i][1];
      const slen = Math.hypot(sdx, sdy) || 1;
      segLens.push(slen);
      segUnits.push([sdx / slen, sdy / slen]);
    }
    const dOff = Math.max(4.0, unifiedMultiBondGap);
    const segNormals: Array<[number, number]> = segUnits.map(([ux, uy]) => [
      -uy * sideSign,
      ux * sideSign,
    ]);

    const buildArcForRun = (
      startIdx: number,
      endIdx: number,
      sweepDir: 1 | -1,
      startTargetPt?: [number, number],
      endTargetPt?: [number, number]
    ) => {
      let ocx: number;
      let ocy: number;
      let rArc: number;
      if (endIdx > startIdx) {
        const subPts = chainPts.slice(startIdx - 1, endIdx + 2);
        const completed = completeOpenChainToEquilateralPolygon(subPts);
        if (
          !completed ||
          completed.cx === undefined ||
          completed.cy === undefined ||
          completed.apothem === undefined
        ) {
          return null;
        }
        ocx = completed.cx;
        ocy = completed.cy;
        rArc = Math.max(3.5, completed.apothem - dOff);
      } else {
        const i = startIdx;
        const [vx, vy] = chainPts[i];
        const e1x = -segUnits[i - 1][0];
        const e1y = -segUnits[i - 1][1];
        const e2x = segUnits[i][0];
        const e2y = segUnits[i][1];
        const alpha = Math.acos(Math.max(-1, Math.min(1, e1x * e2x + e1y * e2y)));
        const halfA = Math.min(Math.max(alpha * 0.5, (35 * Math.PI) / 180), (82 * Math.PI) / 180);
        const bxRaw = e1x + e2x;
        const byRaw = e1y + e2y;
        const bLen = Math.hypot(bxRaw, byRaw);
        if (bLen < 1e-4) return null;
        const bx = bxRaw / bLen;
        const by = byRaw / bLen;
        const localL = (segLens[i - 1] + segLens[i]) * 0.5;
        const circumR = localL / Math.max(0.2, 2 * Math.cos(halfA));
        const apothem = circumR * Math.sin(halfA);
        rArc = Math.max(3.5, apothem - dOff);
        ocx = vx + bx * circumR;
        ocy = vy + by * circumR;
      }

      const startPt = startTargetPt ?? chainPts[startIdx - 1];
      const endPt = endTargetPt ?? chainPts[endIdx + 1];
      let aIn = Math.atan2(startPt[1] - ocy, startPt[0] - ocx);
      if (startIdx === 1 && !startTargetPt && labelLayouts.get(chainIds[0])?.visible) {
        aIn += sweepDir * (Math.max(tm.H_cap * 0.9, 10) / Math.max(10, rArc));
      }
      let aOut = Math.atan2(endPt[1] - ocy, endPt[0] - ocx);
      if (endIdx === chainPts.length - 2 && !endTargetPt && labelLayouts.get(chainIds[chainIds.length - 1])?.visible) {
        aOut -= sweepDir * (Math.max(tm.H_cap * 0.9, 10) / Math.max(10, rArc));
      }

      let sweep = aOut - aIn;
      if (sweepDir > 0) {
        while (sweep < 0) sweep += 2 * Math.PI;
        while (sweep > 2 * Math.PI) sweep -= 2 * Math.PI;
      } else {
        while (sweep > 0) sweep -= 2 * Math.PI;
        while (sweep < -2 * Math.PI) sweep += 2 * Math.PI;
      }
      const arcAngle = Math.abs(sweep);
      return {
        inX: ocx + rArc * Math.cos(aIn),
        inY: ocy + rArc * Math.sin(aIn),
        outX: ocx + rArc * Math.cos(aOut),
        outY: ocy + rArc * Math.sin(aOut),
        rArc,
        largeArcFlag: arcAngle > Math.PI ? 1 : 0,
        sweepFlag: sweepDir > 0 ? 1 : 0,
        arcLen: rArc * arcAngle,
      };
    };

    const arcs: Array<NonNullable<ReturnType<typeof buildArcForRun>>> = [];
    for (let i = 1; i < chainPts.length - 1; i++) {
      const uPrev = segUnits[i - 1];
      const uNext = segUnits[i];
      const turn = uPrev[0] * uNext[1] - uPrev[1] * uNext[0];
      if (Math.abs(turn) < 1e-3 || turn * sideSign <= 0) continue;
      const sweepDir: 1 | -1 = turn > 0 ? 1 : -1;
      const seg = buildArcForRun(i, i, sweepDir);
      if (seg) arcs.push(seg);
    }

    let d = '';
    let totalLength = 0;
    if (arcs.length === 0) {
      const startTrim = labelLayouts.get(chainIds[0])?.visible ? 10 : 0;
      const endTrim = labelLayouts.get(chainIds[chainIds.length - 1])?.visible ? 10 : 0;
      const lastSegIdx = segUnits.length - 1;
      const sx = chainPts[0][0] + segUnits[0][0] * startTrim + segNormals[0][0] * dOff;
      const sy = chainPts[0][1] + segUnits[0][1] * startTrim + segNormals[0][1] * dOff;
      const ex = chainPts[chainPts.length - 1][0] - segUnits[lastSegIdx][0] * endTrim + segNormals[lastSegIdx][0] * dOff;
      const ey = chainPts[chainPts.length - 1][1] - segUnits[lastSegIdx][1] * endTrim + segNormals[lastSegIdx][1] * dOff;
      d = `M ${sx.toFixed(2)} ${sy.toFixed(2)} L ${ex.toFixed(2)} ${ey.toFixed(2)}`;
      totalLength = Math.hypot(ex - sx, ey - sy);
    } else {
      d = `M ${arcs[0].inX.toFixed(2)} ${arcs[0].inY.toFixed(2)}`;
      let curX = arcs[0].inX;
      let curY = arcs[0].inY;
      for (let k = 0; k < arcs.length; k++) {
        const arc = arcs[k];
        if (k > 0) {
          totalLength += Math.hypot(arc.inX - curX, arc.inY - curY);
          d += ` L ${arc.inX.toFixed(2)} ${arc.inY.toFixed(2)}`;
        }
        totalLength += arc.arcLen;
        d += ` A ${arc.rArc.toFixed(2)} ${arc.rArc.toFixed(2)} 0 ${arc.largeArcFlag} ${arc.sweepFlag} ${arc.outX.toFixed(2)} ${arc.outY.toFixed(2)}`;
        curX = arc.outX;
        curY = arc.outY;
      }
    }

    // 统计该侧外部取代基与近邻原子拥挤度（用于对称等长锯齿链选更空旷一侧）
    const chainSet = new Set(chainIds);
    let crowdScore = 0;
    for (let i = 0; i < chainIds.length; i++) {
      const aid = chainIds[i];
      const [ax, ay] = chainPts[i];
      const refN = i < segNormals.length ? segNormals[i] : segNormals[segNormals.length - 1];
      for (const b of graph.bonds) {
        const nbId = b.from === aid ? b.to : b.to === aid ? b.from : -1;
        if (nbId === -1 || chainSet.has(nbId)) continue;
        const nbAtom = atomMap.get(nbId);
        if (!nbAtom) continue;
        const vx = nbAtom.pos_2d[0] - ax;
        const vy = nbAtom.pos_2d[1] - ay;
        const vLen = Math.hypot(vx, vy) || 1;
        const dot = (vx * refN[0] + vy * refN[1]) / vLen;
        if (dot > 0.15) {
          crowdScore += nbAtom.atomic_num === 1 ? 0.35 : 1.0;
        }
      }
    }
    const maxDist = 1.8 * avgDisplayBondLen;
    for (const a of graph.atoms) {
      if (chainSet.has(a.id)) continue;
      let minDist = Infinity;
      let sideDot = 0;
      for (let i = 0; i < chainPts.length; i++) {
        const vx = a.pos_2d[0] - chainPts[i][0];
        const vy = a.pos_2d[1] - chainPts[i][1];
        const dist = Math.hypot(vx, vy);
        if (dist < minDist) {
          minDist = dist;
          const refN = i < segNormals.length ? segNormals[i] : segNormals[segNormals.length - 1];
          sideDot = (vx * refN[0] + vy * refN[1]) / (dist || 1);
        }
      }
      if (minDist < maxDist && sideDot > 0.2) {
        crowdScore += a.atomic_num === 1 ? 0.2 : 0.6;
      }
    }

    let avgY = chainPts.reduce((s, p) => s + p[1], 0) / Math.max(1, chainPts.length);
    if (arcs.length > 0) {
      let ySum = 0;
      let yCnt = 0;
      for (const a of arcs) {
        ySum += a.inY + a.outY;
        yCnt += 2;
      }
      avgY = ySum / yCnt;
    } else {
      avgY += segNormals[0][1] * dOff;
    }
    return { d, totalLength, crowdScore, avgY };
  };

  /**
   * 混合弯折开放链（如 cis-trans acac⁻：R, L, L）——略调整的方案 C：
   * 拆分连续同号转角段，每段在其自身凹侧绘制内切纯圆弧（r = a - dm.delocGap），
   * 相邻段在变号拐点键上分别止于 t = 1/3 与起于 t = 2/3，相邻分弧端点直接用直线段连接。
   */
  const buildMixedBendOptionCPath = (
    chainIds: number[],
    chainPts: Array<[number, number]>
  ): string | null => {
    const segLens: number[] = [];
    const segUnits: Array<[number, number]> = [];
    for (let i = 0; i < chainPts.length - 1; i++) {
      const sdx = chainPts[i + 1][0] - chainPts[i][0];
      const sdy = chainPts[i + 1][1] - chainPts[i][1];
      const slen = Math.hypot(sdx, sdy) || 1;
      segLens.push(slen);
      segUnits.push([sdx / slen, sdy / slen]);
    }
    const runs: Array<{ startIdx: number; endIdx: number; sign: 1 | -1 }> = [];
    for (let i = 1; i < chainPts.length - 1; i++) {
      const turn = segUnits[i - 1][0] * segUnits[i][1] - segUnits[i - 1][1] * segUnits[i][0];
      if (Math.abs(turn) < 1e-3) continue;
      const sign: 1 | -1 = turn > 0 ? 1 : -1;
      const last = runs[runs.length - 1];
      if (last && last.sign === sign) {
        last.endIdx = i;
      } else {
        runs.push({ startIdx: i, endIdx: i, sign });
      }
    }
    if (runs.length < 2) return null;
    const dOff = Math.max(4.0, unifiedMultiBondGap);
    const arcs: Array<{ inX: number; inY: number; outX: number; outY: number; rArc: number; largeArc: number; sweepFlag: number }> = [];

    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      let ocx: number;
      let ocy: number;
      let rArc: number;
      if (run.endIdx > run.startIdx) {
        const subPts = chainPts.slice(run.startIdx - 1, run.endIdx + 2);
        const comp = completeOpenChainToEquilateralPolygon(subPts);
        if (!comp || comp.cx === undefined || comp.cy === undefined || comp.apothem === undefined) return null;
        ocx = comp.cx;
        ocy = comp.cy;
        rArc = Math.max(3.5, comp.apothem - dOff);
      } else {
        const i = run.startIdx;
        const [vx, vy] = chainPts[i];
        const e1x = -segUnits[i - 1][0];
        const e1y = -segUnits[i - 1][1];
        const e2x = segUnits[i][0];
        const e2y = segUnits[i][1];
        const alpha = Math.acos(Math.max(-1, Math.min(1, e1x * e2x + e1y * e2y)));
        const halfA = Math.min(Math.max(alpha * 0.5, (35 * Math.PI) / 180), (82 * Math.PI) / 180);
        const bxRaw = e1x + e2x;
        const byRaw = e1y + e2y;
        const bLen = Math.hypot(bxRaw, byRaw);
        if (bLen < 1e-4) return null;
        const localL = (segLens[i - 1] + segLens[i]) * 0.5;
        const circumR = localL / Math.max(0.2, 2 * Math.cos(halfA));
        const apothem = circumR * Math.sin(halfA);
        rArc = Math.max(3.5, apothem - dOff);
        ocx = vx + (bxRaw / bLen) * circumR;
        ocy = vy + (byRaw / bLen) * circumR;
      }

      const startPt: [number, number] = chainPts[run.startIdx - 1];
      const endPt: [number, number] = chainPts[run.endIdx + 1];

      let aIn = Math.atan2(startPt[1] - ocy, startPt[0] - ocx);
      if (r === 0 && labelLayouts.get(chainIds[0])?.visible) {
        aIn += run.sign * (Math.max(tm.H_cap * 0.9, 10) / Math.max(10, rArc));
      }
      let aOut = Math.atan2(endPt[1] - ocy, endPt[0] - ocx);
      if (r === runs.length - 1 && labelLayouts.get(chainIds[chainIds.length - 1])?.visible) {
        aOut -= run.sign * (Math.max(tm.H_cap * 0.9, 10) / Math.max(10, rArc));
      }

      let sweep = aOut - aIn;
      if (run.sign > 0) {
        while (sweep < 0) sweep += 2 * Math.PI;
        while (sweep > 2 * Math.PI) sweep -= 2 * Math.PI;
      } else {
        while (sweep > 0) sweep -= 2 * Math.PI;
        while (sweep < -2 * Math.PI) sweep += 2 * Math.PI;
      }
      arcs.push({
        inX: ocx + rArc * Math.cos(aIn),
        inY: ocy + rArc * Math.sin(aIn),
        outX: ocx + rArc * Math.cos(aOut),
        outY: ocy + rArc * Math.sin(aOut),
        rArc,
        largeArc: Math.abs(sweep) > Math.PI ? 1 : 0,
        sweepFlag: run.sign > 0 ? 1 : 0,
      });
    }

    // Scheme B: cross-side arcs are independent subpaths with NO connecting chord across opposite sides
    const parts: string[] = [];
    for (const a of arcs) {
      parts.push(
        `M ${a.inX.toFixed(2)} ${a.inY.toFixed(2)} A ${a.rArc.toFixed(2)} ${a.rArc.toFixed(2)} 0 ${a.largeArc} ${a.sweepFlag} ${a.outX.toFixed(2)} ${a.outY.toFixed(2)}`
      );
    }
    return parts.join(' ');
  };

  return (
    <g fontFamily={SARASA_FONT_FAMILY}>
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

      {/* 1b. 可选 2D EHT 前线分子轨道 (FMO) 相位瓣叠加 */}
      {effectiveShow2dFmo && activeHeatmapMode === 'none' && !hasSubatomicInRaw && (() => {
        const rep = fmo2dReport;
        if (!rep || rep.levels.length === 0) return null;
        const idx =
          typeof storeSelectedMoIndex3D === 'number' &&
          storeSelectedMoIndex3D >= 0 &&
          storeSelectedMoIndex3D < rep.levels.length
            ? storeSelectedMoIndex3D
            : storeOrbitalOverlay3D === 'lumo'
              ? rep.lumoIndex
              : rep.homoIndex;
        if (idx === null || idx === undefined) return null;
        const lv = rep.levels[idx];
        if (!lv) return null;
        return lv.atomContribs.map((c) => {
          if (c.weight < 0.03) return null;
          const pos = getAtomPos(graph, c.atomId);
          if (!pos) return null;
          const r = Math.max(7, Math.min(20, Math.sqrt(c.weight) * 26));
          const isPos = c.dominantPhase > 0;
          const col = isPos ? 'var(--cb-sem-accent)' : 'var(--cb-sem-error)';
          return (
            <circle
              key={`fmo-2d-${c.atomId}`}
              cx={pos[0]}
              cy={pos[1]}
              r={r}
              fill={col}
              fillOpacity={0.22}
              stroke={col}
              strokeWidth={1.25}
              strokeDasharray={isPos ? undefined : '3 2'}
              className="pointer-events-none"
            >
              <title>{`MO #${lv.index + 1} (${lv.energyEv.toFixed(2)} eV) · ${(c.weight * 100).toFixed(1)}% · ${isPos ? '+' : '−'}相位`}</title>
            </circle>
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

      {/* 3. 化学键渲染（分层：背景键 → 芳香环/Clar 圆圈 → 前景交叉键与同轴背景断口，确保三维层级严格正确且零锯齿） */}
      {(() => {
        const renderBondItem = (bond: BondEdge) => {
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
        const multiBondGap = unifiedMultiBondGap;
        const isOverBond = crossingOverBonds.has(bond.id);
        const excludeAtoms = new Set<number>([bond.from, bond.to]);

        // 纯几何区间断开渲染：下层键在前景交叉键处直接拆成若干独立子线段，
        // 断口端面严格垂直于下层键轴，零白框、零 SVG mask。
        const renderSplitLine = (
          lx1: number,
          ly1: number,
          lx2: number,
          ly2: number,
          sw: number,
          keyPrefix: string,
          lineCap: 'round' | 'butt' = 'round',
          dashArray?: string
        ) => {
          const segs =
            isOverBond || foregroundOverSegments.length === 0
              ? ([[lx1, ly1, lx2, ly2]] as Array<[number, number, number, number]>)
              : splitSegmentByOverSegments(lx1, ly1, lx2, ly2, foregroundOverSegments, crossingGapPx, bond.id, excludeAtoms);
          return segs.map(([sx1, sy1, sx2, sy2], si) => (
            <line
              key={`${keyPrefix}-${si}`}
              x1={sx1}
              y1={sy1}
              x2={sx2}
              y2={sy2}
              stroke={strokeColor}
              strokeWidth={sw}
              strokeLinecap={lineCap}
              strokeDasharray={dashArray}
            />
          ));
        };

        // 依据精确内角平分线公式计算内侧双键副线端点：可见端使用射线–AABB 精确裁剪，隐藏环碳保留严格顶点闭合
        const computeInnerDoubleEndpoints = (
          layout: { side: 1 | -1; trimStart: number; trimEnd: number },
          gapOverride?: number
        ) => {
          const gap = (gapOverride ?? multiBondGap) * layout.side;
          const pClip = clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, nx * gap, ny * gap, layoutA, layoutB);
          let ix1 = layoutA?.visible ? pClip.x1 : rawX1 + rawDx * layout.trimStart + nx * gap;
          let iy1 = layoutA?.visible ? pClip.y1 : rawY1 + rawDy * layout.trimStart + ny * gap;
          let ix2 = layoutB?.visible ? pClip.x2 : rawX2 - rawDx * layout.trimEnd + nx * gap;
          let iy2 = layoutB?.visible ? pClip.y2 : rawY2 - rawDy * layout.trimEnd + ny * gap;
          const proj = (ix2 - ix1) * (rawDx / rawLen) + (iy2 - iy1) * (rawDy / rawLen);
          if (proj < 2) {
            ix1 = x1 + dx * 0.12 + nx * gap;
            iy1 = y1 + dy * 0.12 + ny * gap;
            ix2 = x1 + dx * 0.88 + nx * gap;
            iy2 = y1 + dy * 0.88 + ny * gap;
          }
          return { ix1, iy1, ix2, iy2 };
        };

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
                  strokeWidth={baseStroke}
                  strokeLinecap="round"
                />
                <polygon points={headPts} fill={strokeColor} />
              </g>
            );
          }

          // 2. 非立体虚线键（氢键 / 离子键 / 过渡态 / 部分键，与虚线楔形键 Hash 严格区分；1:1 虚线比例 + 统一线宽 baseStroke）
          if (bond.bond_style === 'Dashed') {
            const dashUnit = (baseStroke * 2.2).toFixed(1);
            return (
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={strokeColor}
                strokeWidth={baseStroke}
                strokeDasharray={`${dashUnit} ${dashUnit}`}
                strokeLinecap="butt"
              />
            );
          }

          // 3. 查询 / Markush 枚举键（SingleAromatic / DoubleAromatic / SingleDouble / Any / Break；统一线宽 baseStroke + 1:1 虚线）
          if (bond.query_type === 'SingleAromatic' || bond.query_type === 'SingleDouble') {
            const off = 3.0;
            const dashUnit = (baseStroke * 2.2).toFixed(1);
            return (
              <g>
                <line
                  x1={x1 + nx * off}
                  y1={y1 + ny * off}
                  x2={x2 + nx * off}
                  y2={y2 + ny * off}
                  stroke={strokeColor}
                  strokeWidth={baseStroke}
                  strokeLinecap="round"
                />
                <line
                  x1={x1 - nx * off}
                  y1={y1 - ny * off}
                  x2={x2 - nx * off}
                  y2={y2 - ny * off}
                  stroke={strokeColor}
                  strokeWidth={baseStroke}
                  strokeDasharray={`${dashUnit} ${dashUnit}`}
                  strokeLinecap="butt"
                />
              </g>
            );
          }
          if (bond.query_type === 'DoubleAromatic') {
            const off = 3.6;
            const dashUnit = (baseStroke * 2.2).toFixed(1);
            return (
              <g>
                <line
                  x1={x1 + nx * off}
                  y1={y1 + ny * off}
                  x2={x2 + nx * off}
                  y2={y2 + ny * off}
                  stroke={strokeColor}
                  strokeWidth={baseStroke}
                  strokeLinecap="round"
                />
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth={baseStroke}
                  strokeLinecap="round"
                />
                <line
                  x1={x1 - nx * off}
                  y1={y1 - ny * off}
                  x2={x2 - nx * off}
                  y2={y2 - ny * off}
                  stroke={strokeColor}
                  strokeWidth={baseStroke}
                  strokeDasharray={`${dashUnit} ${dashUnit}`}
                  strokeLinecap="butt"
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
                strokeWidth={baseStroke}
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
                  strokeWidth={baseStroke}
                  strokeLinecap="round"
                />
                <line
                  x1={bmx - nx * 6 - ux * 3}
                  y1={bmy - ny * 6 - uy * 3}
                  x2={bmx + nx * 6 + ux * 3}
                  y2={bmy + ny * 6 + uy * 3}
                  stroke="#dc2626"
                  strokeWidth={baseStroke}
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
            return (
              <g>
                <polygon points={pts} fill={strokeColor} />
              </g>
            );
          }
          if (bond.order === 1 && bond.stereo === 'HollowWedge') {
            const wx = nx * 4.2;
            const wy = ny * 4.2;
            const pts = `${x1},${y1} ${x2 + wx},${y2 + wy} ${x2 - wx},${y2 - wy}`;
            return (
              <g>
                <polygon
                  points={pts}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={baseStroke}
                  strokeLinejoin="round"
                />
              </g>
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
                      strokeWidth={baseStroke}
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
                strokeWidth={baseStroke}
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
                      strokeWidth={baseStroke}
                      strokeLinecap="round"
                    />
                  );
                })}
              </g>
            );
          }

          const isAromaticPiBond = Boolean(delocalizedPi?.aromaticBondIds.has(bond.id));
          const clarOverrideOrder = delocalizedPi?.clarBondOrderOverrides.get(bond.id);
          const effectiveOrder = clarOverrideOrder ?? bond.order;
          const acyclicPiGroup = delocalizedPi?.acyclicBondMap.get(bond.id);
          // 凡以纯实线圆弧/连续曲线/星型短内角弧渲染的离域键，主键统一画对称单键
          const isDelocCurvePiBond = Boolean(acyclicPiGroup);
          const doubleBondLayout =
            effectiveOrder === 2 && !isAromaticPiBond && !isDelocCurvePiBond
              ? computeDoubleBondLayout(graph, bond, nx, ny, multiBondGap)
              : null;

          // 前景粗键 Bold（线宽 2.0× baseStroke，单侧多 0.5× baseStroke）：同时支持单键、芳环单线渲染与双键（如六螺烯前景终环、立体桥环），并统一接入局部交叉断口护套
          if (bond.stereo === 'Bold') {
            if (effectiveOrder === 2 && !isAromaticPiBond && !isDelocCurvePiBond) {
              const boldDoubleGap = multiBondGap + baseStroke * 0.5;
              const layout = computeDoubleBondLayout(graph, bond, nx, ny, boldDoubleGap);
              const { ix1, iy1, ix2, iy2 } = computeInnerDoubleEndpoints(
                {
                  side: layout.mode === 'inner' ? layout.side : 1,
                  trimStart: layout.trimStart,
                  trimEnd: layout.trimEnd,
                },
                boldDoubleGap
              );
              return (
                <g>
                  {renderSplitLine(x1, y1, x2, y2, baseStroke * 2.0, 'bold2-main')}
                  {renderSplitLine(ix1, iy1, ix2, iy2, baseStroke, 'bold2-in')}
                </g>
              );
            }
            return (
              <g>
                {renderSplitLine(x1, y1, x2, y2, baseStroke * 2.0, 'bold1')}
              </g>
            );
          }

          if (
            effectiveOrder === 2 &&
            bond.stereo === 'DoubleEither' &&
            !isAromaticPiBond &&
            !isDelocCurvePiBond &&
            !cipBondMap.has(bond.id) &&
            doubleBondLayout?.mode !== 'inner'
          ) {
            const off = multiBondGap * 0.5;
            return (
              <g>
                <line
                  x1={x1 + nx * off}
                  y1={y1 + ny * off}
                  x2={x2 - nx * off}
                  y2={y2 - ny * off}
                  stroke={strokeColor}
                  strokeWidth={baseStroke}
                  strokeLinecap="round"
                />
                <line
                  x1={x1 - nx * off}
                  y1={y1 - ny * off}
                  x2={x2 + nx * off}
                  y2={y2 + ny * off}
                  stroke={strokeColor}
                  strokeWidth={baseStroke}
                  strokeLinecap="round"
                />
              </g>
            );
          }

          if (effectiveOrder === 2 && !isAromaticPiBond && !isDelocCurvePiBond) {
            const layout = doubleBondLayout ?? computeDoubleBondLayout(graph, bond, nx, ny, multiBondGap);
            // 环内双键与隐藏碳内烯烃必须保留主骨架贴合的内侧双线模式，确保环顶点严格闭合零断口；
            // 端基杂原子双键（C=O、O=C=O、C=NH 等）与孤立双键（layout.mode === 'centered'）统一采用对称居中双线，
            // 使双线视觉中心在任意粗细倍率下严格对齐原子字母中心。
            if (layout.mode === 'inner') {
              const { ix1, iy1, ix2, iy2 } = computeInnerDoubleEndpoints(layout);
              return (
                <g>
                  {renderSplitLine(x1, y1, x2, y2, baseStroke, 'dbl-main')}
                  {renderSplitLine(ix1, iy1, ix2, iy2, baseStroke, 'dbl-in')}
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
              multiBondGap * 0.5
            );
            return (
              <g>
                {renderSplitLine(line1[0], line1[1], line1[2], line1[3], baseStroke, 'cdbl-1')}
                {renderSplitLine(line2[0], line2[1], line2[2], line2[3], baseStroke, 'cdbl-2')}
              </g>
            );
          }

          if (bond.order === 3) {
            // 线性三键可见端同步按精确 AABB 平齐截断，相邻线间距统一为 10% 键长（multiBondGap）
            const off = multiBondGap;
            const uxR = rawDx / rawLen;
            const uyR = rawDy / rawLen;
            const p1 = clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, nx * off, ny * off, layoutA, layoutB);
            const p2 = clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, -nx * off, -ny * off, layoutA, layoutB);
            const pC = clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, 0, 0, layoutA, layoutB);
            const tA = layoutA?.visible ? Math.max(p1.trimA, p2.trimA, pC.trimA) : 0;
            const tB = layoutB?.visible ? Math.max(p1.trimB, p2.trimB, pC.trimB) : 0;
            const tx1 = rawX1 + uxR * tA;
            const ty1 = rawY1 + uyR * tA;
            const tx2 = rawX2 - uxR * tB;
            const ty2 = rawY2 - uyR * tB;
            return (
              <g>
                {renderSplitLine(tx1, ty1, tx2, ty2, baseStroke, 'tri-c')}
                {renderSplitLine(tx1 + nx * off, ty1 + ny * off, tx2 + nx * off, ty2 + ny * off, baseStroke, 'tri-p')}
                {renderSplitLine(tx1 - nx * off, ty1 - ny * off, tx2 - nx * off, ty2 - ny * off, baseStroke, 'tri-m')}
              </g>
            );
          }

          return <g>{renderSplitLine(x1, y1, x2, y2, baseStroke, 'sgl')}</g>;
        };

        const mx = (rawX1 + rawX2) / 2;
        const my = (rawY1 + rawY2) / 2;
        const bondCip =
          showCipLabels && !(showDelocalizedPi && delocalizedPi?.aromaticBondIds.has(bond.id))
            ? cipBondMap.get(bond.id)
            : undefined;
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
            {bondCip && (() => {
              const bTxt = `(${bondCip})`;
              const bW = measureSarasaTextWidth(bTxt, tm.F_sub) + tm.pad * 1.6;
              const bH = tm.F_sub + tm.pad * 1.2;
              const bOff = multiBondGap * 0.5 + bH * 0.5 + tm.pad;
              const cipPos = bondCipPlacements.get(bond.id);
              return (
                <g transform={`translate(${cipPos ? cipPos.x : mx + nx * bOff}, ${cipPos ? cipPos.y : my + ny * bOff})`} className="pointer-events-none">
                  <rect
                    x={-bW / 2}
                    y={-bH / 2}
                    width={bW}
                    height={bH}
                    rx={tm.pad}
                    fill={isDark ? '#312e81' : '#eef2ff'}
                    stroke={isDark ? '#818cf8' : '#4f46e5'}
                    strokeWidth={0.9}
                  />
                  <text
                    y={tm.F_sub * 0.36}
                    textAnchor="middle"
                    fill={isDark ? '#e0e7ff' : '#3730a3'}
                    fontSize={tm.F_sub}
                    fontWeight={ATOM_FONT_WEIGHT}
                    fontStyle="italic"
                    {...textThickStroke(isDark ? '#e0e7ff' : '#3730a3', tm.F_sub)}
                  >
                    {bTxt}
                  </text>
                </g>
              );
            })()}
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
        };

        return (
          <>
            {backgroundBonds.map(renderBondItem)}

            {/* 3a. 全部背景离域大 π 键（纯几何区间断开，零 SVG mask、零背景白块） */}
            {showDelocalizedPi && (
              <g>
                {(delocalizedPi?.aromaticRings ?? []).map((ring, rIdx) => {
                const pts = ring.atomIds
                  .map((id) => atomMap.get(id)?.pos_2d)
                  .filter((p): p is [number, number] => Boolean(p));
                if (pts.length < 3) return null;
                const { cx, cy, apothem, radius } = computeRingMetrics(pts);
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
                if (!isConvex) {
                  // 非凸芳香外周（如薁 10π 5-7 并环）统一按「内切正圆弧 + 端点直线连接」规则绘制：
                  // 1. 识别凹桥头顶点，将外周拆分为若干凸瓣子环（如 5 元环 4/5 共轭 → 288°、7 元环 6/7 共轭 → 308.6°）；
                  // 2. 每个凸瓣若首尾由内部稠合键闭合则直接按 N = k + 1 凸多边形取精确圆心角 360°×k/N 的内切正圆弧，
                  //    否则按等边多边形补齐后取 360°×k/N 内切正圆弧；
                  // 3. 相邻圆弧的端点之间直接以单条直线段连接（与锯齿链规则完全一致）。
                  let signedArea2 = 0;
                  for (let i = 0; i < pts.length; i++) {
                    const [x0, y0] = pts[i];
                    const [x1, y1] = pts[(i + 1) % pts.length];
                    signedArea2 += x0 * y1 - x1 * y0;
                  }
                  const inwardSign = signedArea2 >= 0 ? 1 : -1;
                  const nPts = pts.length;
                  const concaveIndices: number[] = [];
                  for (let i = 0; i < nPts; i++) {
                    const pPrev = pts[(i - 1 + nPts) % nPts];
                    const pCur = pts[i];
                    const pNext = pts[(i + 1) % nPts];
                    const u1x = pCur[0] - pPrev[0];
                    const u1y = pCur[1] - pPrev[1];
                    const u2x = pNext[0] - pCur[0];
                    const u2y = pNext[1] - pCur[1];
                    const cross = u1x * u2y - u1y * u2x;
                    if (cross * inwardSign < -1e-3) {
                      concaveIndices.push(i);
                    }
                  }

                  interface LobeArc {
                    sx: number;
                    sy: number;
                    ex: number;
                    ey: number;
                    r: number;
                    largeArc: number;
                    sweepFlag: number;
                  }
                  const lobeArcs: LobeArc[] = [];
                  if (concaveIndices.length >= 2) {
                    const bondPairSet = new Set<string>();
                    for (const b of graph.bonds) {
                      const k1 = b.from < b.to ? `${b.from}:${b.to}` : `${b.to}:${b.from}`;
                      bondPairSet.add(k1);
                    }
                    for (let c = 0; c < concaveIndices.length; c++) {
                      const startIdx = concaveIndices[c];
                      const endIdx = concaveIndices[(c + 1) % concaveIndices.length];
                      const chainAtomIds: number[] = [];
                      const chainPts: Array<[number, number]> = [];
                      let idx = startIdx;
                      for (let step = 0; step <= nPts; step++) {
                        chainAtomIds.push(ring.atomIds[idx]);
                        chainPts.push(pts[idx]);
                        if (idx === endIdx) break;
                        idx = (idx + 1) % nPts;
                      }
                      const kBonds = chainPts.length - 1;
                      if (kBonds < 2) continue;
                      const aFirst = chainAtomIds[0];
                      const aLast = chainAtomIds[chainAtomIds.length - 1];
                      const pairKey = aFirst < aLast ? `${aFirst}:${aLast}` : `${aLast}:${aFirst}`;
                      const hasFusionChord = bondPairSet.has(pairKey);

                      let cx = 0;
                      let cy = 0;
                      let lobeApothem = 0;
                      let totalEdges = kBonds + 1;
                      if (hasFusionChord) {
                        const m = computeRingMetrics(chainPts);
                        cx = m.cx;
                        cy = m.cy;
                        lobeApothem = m.apothem;
                        totalEdges = chainPts.length;
                      } else {
                        const comp = completeOpenChainToEquilateralPolygon(chainPts);
                        if (!comp) continue;
                        const m =
                          comp.isRegular && comp.cx !== undefined && comp.cy !== undefined && comp.apothem !== undefined
                            ? { cx: comp.cx, cy: comp.cy, apothem: comp.apothem }
                            : computeRingMetrics(comp.polyPts ?? chainPts);
                        cx = m.cx;
                        cy = m.cy;
                        lobeApothem = m.apothem;
                        totalEdges = comp.totalEdges;
                      }

                      const lobeR = Math.max(4, lobeApothem - unifiedMultiBondGap);
                      const angles = chainPts.map(([px, py]) => Math.atan2(py - cy, px - cx));
                      let totalSweep = 0;
                      for (let j = 0; j < angles.length - 1; j++) {
                        totalSweep += wrapPi(angles[j + 1] - angles[j]);
                      }
                      if (Math.abs(totalSweep) < 0.05) continue;
                      const dir = totalSweep >= 0 ? 1 : -1;
                      const exactSpan = (2 * Math.PI * kBonds) / Math.max(3, totalEdges);
                      const effSpan = Math.min(2 * Math.PI - 0.08, Math.max(0.25, exactSpan));
                      const midAngle = angles[0] + totalSweep * 0.5;
                      const effSweep = dir * effSpan;
                      const aStart = midAngle - effSweep * 0.5;
                      const aEnd = midAngle + effSweep * 0.5;
                      lobeArcs.push({
                        sx: cx + lobeR * Math.cos(aStart),
                        sy: cy + lobeR * Math.sin(aStart),
                        ex: cx + lobeR * Math.cos(aEnd),
                        ey: cy + lobeR * Math.sin(aEnd),
                        r: lobeR,
                        largeArc: Math.abs(effSweep) > Math.PI ? 1 : 0,
                        sweepFlag: effSweep >= 0 ? 1 : 0,
                      });
                    }
                  }

                  if (lobeArcs.length >= 2) {
                    const segParts: string[] = [
                      `M ${lobeArcs[0].sx.toFixed(2)} ${lobeArcs[0].sy.toFixed(2)}`,
                    ];
                    for (let m = 0; m < lobeArcs.length; m++) {
                      const arc = lobeArcs[m];
                      if (m > 0) {
                        segParts.push(`L ${arc.sx.toFixed(2)} ${arc.sy.toFixed(2)}`);
                      }
                      segParts.push(
                        `A ${arc.r.toFixed(2)} ${arc.r.toFixed(2)} 0 ${arc.largeArc} ${arc.sweepFlag} ${arc.ex.toFixed(2)} ${arc.ey.toFixed(2)}`
                      );
                    }
                    segParts.push('Z');
                    const ringClipCircles: ClipCircle2D[] = [...chargeBadgeCircles];
                    for (const aid of ring.atomIds) {
                      const atom = atomMap.get(aid);
                      if (!atom || atom.atomic_num === 6) continue;
                      const pos = getAtomPos(graph, aid);
                      if (!pos) continue;
                      const [ax, ay] = pos;
                      const lay = labelLayouts.get(aid);
                      if (lay?.visible) {
                        ringClipCircles.push({
                          cx: ax,
                          cy: ay,
                          r: Math.max(lay.boxHalfW, lay.boxHalfH) + dm.badgeClearance * 0.4,
                        });
                      }
                      if (showLonePairs) {
                        for (const [lx, ly] of lonePairsByAtom.get(aid) ?? []) {
                          ringClipCircles.push({
                            cx: lx,
                            cy: ly,
                            r: tm.lpDotRadius + dm.badgeClearance * 0.6,
                          });
                        }
                      }
                    }
                    const dPathRaw = segParts.join(' ');
                    const dPath = clipSvgPathByCircles(
                      splitSvgPathByOverSegments(dPathRaw, foregroundOverSegments, crossingGapPx),
                      ringClipCircles
                    );
                    return (
                      <g key={`aromatic-ring-${rIdx}`}>
                        <title>{ring.tooltip}</title>
                        <path
                          d={dPath}
                          fill="none"
                          stroke="var(--cb-bond)"
                          strokeWidth={DELOC_STROKE}
                          strokeDasharray={ringDashStyle ? `${(DELOC_STROKE * 3).toFixed(2)} ${(DELOC_STROKE * 3).toFixed(2)}` : undefined}
                          strokeLinecap={dPath === dPathRaw && !ringDashStyle ? 'round' : 'butt'}
                          strokeLinejoin="round"
                        />
                        <path d={dPathRaw} fill="none" stroke="transparent" strokeWidth={9} />
                      </g>
                    );
                  }

                  // 极罕见退化兜底（仅单个凹顶点时）：内法向平行偏移闭合折线
                  const targetInset = Math.min(apothem * 0.45, unifiedMultiBondGap);
                  const insetPts = pts
                    .map(([px, py], i) => {
                      const [nx0, ny0] = pts[(i + 1) % nPts];
                      const dx = nx0 - px;
                      const dy = ny0 - py;
                      const len = Math.hypot(dx, dy) || 1;
                      const inx = (-dy / len) * inwardSign;
                      const iny = (dx / len) * inwardSign;
                      return `${(px + inx * targetInset).toFixed(1)},${(py + iny * targetInset).toFixed(1)}`;
                    })
                    .join(' ');
                  const polySegs = pts.map(([px, py], i): [number, number] => {
                    const [nx0, ny0] = pts[(i + 1) % nPts];
                    const dx = nx0 - px;
                    const dy = ny0 - py;
                    const len = Math.hypot(dx, dy) || 1;
                    return [px + (-dy / len) * inwardSign * targetInset, py + (dx / len) * inwardSign * targetInset];
                  });
                  const polyDRaw = polySegs.map(([px, py], i) => `${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`).join(' ') + ' Z';
                  const polyD = splitSvgPathByOverSegments(polyDRaw, foregroundOverSegments, crossingGapPx);
                  return (
                    <g key={`aromatic-ring-${rIdx}`}>
                      <title>{ring.tooltip}</title>
                      <path
                        d={polyD}
                        fill="none"
                        stroke="var(--cb-bond)"
                        strokeWidth={DELOC_STROKE}
                        strokeDasharray={ringDashStyle ? `${(DELOC_STROKE * 3).toFixed(2)} ${(DELOC_STROKE * 3).toFixed(2)}` : undefined}
                        strokeLinecap={polyD === polyDRaw && !ringDashStyle ? 'round' : 'butt'}
                        strokeLinejoin="round"
                      />
                      <polygon points={insetPts} fill="none" stroke="transparent" strokeWidth={9} />
                    </g>
                  );
                }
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
                  const ratio = apothem > 1e-3 ? Math.max(0.35, radius / apothem) : 0.72;
                  const scale = Number.isFinite(minScale) ? minScale * ratio : ratio;
                  const rx = Math.max(4, a0 * scale);
                  const ry = Math.max(3, b0 * scale);
                  const deg = (theta * 180) / Math.PI;
                  const ellDRaw =
                    foregroundOverSegments.length > 0
                      ? Array.from({ length: 49 }, (_, k) => {
                          const t = (k / 48) * Math.PI * 2;
                          const ex = rx * Math.cos(t);
                          const ey = ry * Math.sin(t);
                          const wx = cx + cosT * ex - sinT * ey;
                          const wy = cy + sinT * ex + cosT * ey;
                          return `${k === 0 ? 'M' : 'L'} ${wx.toFixed(2)} ${wy.toFixed(2)}`;
                        }).join(' ')
                      : '';
                  const ellDSplit = ellDRaw ? splitSvgPathByOverSegments(ellDRaw, foregroundOverSegments, crossingGapPx) : '';
                  if (ellDRaw && ellDSplit !== ellDRaw) {
                    return (
                      <g key={`aromatic-ring-${rIdx}`}>
                        <title>{ring.tooltip}</title>
                        <path
                          d={ellDSplit}
                          fill="none"
                          stroke="var(--cb-bond)"
                          strokeWidth={DELOC_STROKE}
                          strokeDasharray={ringDashStyle ? `${(DELOC_STROKE * 3).toFixed(2)} ${(DELOC_STROKE * 3).toFixed(2)}` : undefined}
                          strokeLinecap="butt"
                        />
                        <g transform={`rotate(${deg.toFixed(2)} ${cx.toFixed(2)} ${cy.toFixed(2)})`}>
                          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="transparent" strokeWidth={9} />
                        </g>
                      </g>
                    );
                  }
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
                        strokeWidth={DELOC_STROKE}
                        strokeDasharray={ringDashStyle ? `${(DELOC_STROKE * 3).toFixed(2)} ${(DELOC_STROKE * 3).toFixed(2)}` : undefined}
                      />
                      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="transparent" strokeWidth={9} />
                    </g>
                  );
                }

                  const splitD = splitCircleByOverSegments(cx, cy, radius, foregroundOverSegments, crossingGapPx);
                  return (
                    <g key={`aromatic-ring-${rIdx}`}>
                      <title>{ring.tooltip}</title>
                      {splitD ? (
                        <path
                          d={splitD}
                          fill="none"
                          stroke="var(--cb-bond)"
                          strokeWidth={DELOC_STROKE}
                          strokeDasharray={ringDashStyle ? `${(DELOC_STROKE * 3).toFixed(2)} ${(DELOC_STROKE * 3).toFixed(2)}` : undefined}
                          strokeLinecap="butt"
                        />
                      ) : (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={radius}
                          fill="none"
                          stroke="var(--cb-bond)"
                          strokeWidth={DELOC_STROKE}
                          strokeDasharray={ringDashStyle ? `${(DELOC_STROKE * 3).toFixed(2)} ${(DELOC_STROKE * 3).toFixed(2)}` : undefined}
                        />
                      )}
                      <circle cx={cx} cy={cy} r={radius} fill="none" stroke="transparent" strokeWidth={9} />
                    </g>
                  );
                })}

                {/* 3a-2. 环内部分离域 / 不完整环 / V 型 / 星型与开放锯齿链（纯几何区间断开） */}
                {(delocalizedPi?.acyclicGroups ?? []).map((grp, gIdx) => {
                  // Case C：≥3 端基星型离域离子（CO₃²⁻、NO₃⁻、SO₄²⁻、PO₄³⁻、RSO₃⁻ 等）
                  if (!grp.orderedAtomIds || grp.orderedAtomIds.length < 3) {
                    const center = atomMap.get(grp.centerAtomId);
                    const termIds = grp.chargeAtomIds ?? grp.atomIds.filter((id) => id !== grp.centerAtomId);
                    if (!center || termIds.length < 3) return null;
                    const [cx, cy] = center.pos_2d;
                    const termItems: Array<{ id: number; ang: number; pos: [number, number] }> = [];
                    for (const tid of termIds) {
                      const tp = atomMap.get(tid)?.pos_2d;
                      if (!tp) continue;
                      const dx = tp[0] - cx;
                      const dy = tp[1] - cy;
                      if (Math.hypot(dx, dy) < 1e-2) continue;
                      termItems.push({ id: tid, ang: Math.atan2(dy, dx), pos: tp });
                    }
                    if (termItems.length < 3) return null;
                    termItems.sort((a, b) => a.ang - b.ang);

                    const termIdSet = new Set(termIds);
                    const otherAngles: number[] = [];
                    for (const b of graph.bonds) {
                      const nbId = b.from === center.id ? b.to : b.to === center.id ? b.from : -1;
                      if (nbId === -1 || termIdSet.has(nbId)) continue;
                      const np = atomMap.get(nbId)?.pos_2d;
                      if (!np) continue;
                      otherAngles.push(Math.atan2(np[1] - cy, np[0] - cx));
                    }
                    const normPos = (a: number) => {
                      let x = a % (2 * Math.PI);
                      if (x < 0) x += 2 * Math.PI;
                      return x;
                    };

                    const arcs: Array<{ d: string }> = [];
                    for (let i = 0; i < termItems.length; i++) {
                      const t1 = termItems[i];
                      const t2 = termItems[(i + 1) % termItems.length];
                      const span =
                        i + 1 < termItems.length ? t2.ang - t1.ang : t2.ang + 2 * Math.PI - t1.ang;
                      if (span <= 0.35 || span >= Math.PI * 1.05) continue;
                      const blockedByOther = otherAngles.some((oa) => {
                        const rel = normPos(oa - t1.ang);
                        return rel > 0.08 && rel < span - 0.08;
                      });
                      if (blockedByOther) continue;
                      const sectorPts: Array<[number, number]> = [t1.pos, center.pos_2d, t2.pos];
                      const comp = completeOpenChainToEquilateralPolygon(sectorPts);
                      if (!comp) continue;
                      const arc = buildConvexPolygonDelocArc(
                        comp.polyPts ?? sectorPts,
                        sectorPts,
                        2,
                        comp.totalEdges,
                        comp.isRegular && comp.cx !== undefined && comp.cy !== undefined && comp.apothem !== undefined
                          ? { cx: comp.cx, cy: comp.cy, apothem: comp.apothem, avgEdgeLen: comp.avgEdgeLen }
                          : undefined
                      );
                      if (arc) arcs.push(arc);
                    }
                    if (arcs.length === 0) return null;

                    return (
                      <g key={`star-deloc-arcs-${gIdx}`}>
                        <title>{grp.tooltip}</title>
                        {arcs.map((arc, aIdx) => {
                          const arcD = clipSvgPathByCircles(
                            splitSvgPathByOverSegments(arc.d, foregroundOverSegments, crossingGapPx),
                            chargeBadgeCircles
                          );
                          return (
                            <g key={aIdx}>
                              <path
                                d={arcD}
                                fill="none"
                                stroke="var(--cb-bond)"
                                strokeWidth={DELOC_STROKE}
                                strokeLinecap={arcD === arc.d ? 'round' : 'butt'}
                              />
                              <path d={arc.d} fill="none" stroke="transparent" strokeWidth={8} />
                            </g>
                          );
                        })}
                      </g>
                    );
                  }

                  const chainIds = grp.orderedAtomIds;
                  const chainPts = chainIds
                    .map((id) => atomMap.get(id)?.pos_2d)
                    .filter((p): p is [number, number] => Boolean(p));
                  if (chainPts.length !== chainIds.length) return null;

                  // Case A：完整嵌入 5–8 元环内的部分离域体系（如 Wheland σ-络合物）或闭合奇元自由基环（如孤立 C5H5•）
                  if (grp.ringAtomIds && grp.ringAtomIds.length >= 5) {
                    const ringPts = grp.ringAtomIds
                      .map((id) => atomMap.get(id)?.pos_2d)
                      .filter((p): p is [number, number] => Boolean(p));
                    if (ringPts.length < 5) return null;
                    if (grp.bondIds.length >= grp.ringAtomIds.length) {
                      const { cx, cy, radius } = computeRingMetrics(ringPts);
                      const splitD = splitCircleByOverSegments(cx, cy, radius, foregroundOverSegments, crossingGapPx);
                      return (
                        <g key={`closed-odd-deloc-ring-${gIdx}`}>
                          <title>{grp.tooltip}</title>
                          {splitD ? (
                            <path
                              d={splitD}
                              fill="none"
                              stroke="var(--cb-bond)"
                              strokeWidth={DELOC_STROKE}
                              strokeLinecap="butt"
                            />
                          ) : (
                            <circle
                              cx={cx}
                              cy={cy}
                              r={radius}
                              fill="none"
                              stroke="var(--cb-bond)"
                              strokeWidth={DELOC_STROKE}
                            />
                          )}
                          <circle cx={cx} cy={cy} r={radius} fill="none" stroke="transparent" strokeWidth={9} />
                        </g>
                      );
                    }
                    const arc = buildConvexPolygonDelocArc(
                      ringPts,
                      chainPts,
                      grp.bondIds.length,
                      grp.ringAtomIds.length
                    );
                    if (!arc) return null;
                    const partialD = clipSvgPathByCircles(
                      splitSvgPathByOverSegments(arc.d, foregroundOverSegments, crossingGapPx),
                      chargeBadgeCircles
                    );
                    return (
                      <g key={`partial-deloc-arc-${gIdx}`}>
                        <title>{grp.tooltip}</title>
                        <path
                          d={partialD}
                          fill="none"
                          stroke="var(--cb-bond)"
                          strokeWidth={DELOC_STROKE}
                          strokeLinecap={partialD === arc.d ? 'round' : 'butt'}
                        />
                        <path d={arc.d} fill="none" stroke="transparent" strokeWidth={9} />
                      </g>
                    );
                  }

                  // Case L：对称线性累积三原子 1,3-偶极/阴离子（如 N₃⁻: [N⁻]=[N⁺]=[N⁻]）
                  if (grp.isLinearCumulene && chainPts.length === 3) {
                    const p0 = chainPts[0];
                    const p2 = chainPts[2];
                    const dx = p2[0] - p0[0];
                    const dy = p2[1] - p0[1];
                    const len = Math.hypot(dx, dy) || 1;
                    const ux = dx / len;
                    const uy = dy / len;
                    // Prefer lower normal side (+Y in SVG) so default single-side line matches zigzag chains and avoids upper '+' badge
                    let nx = -uy;
                    let ny = ux;
                    if (ny < -0.01) {
                      nx = -nx;
                      ny = -ny;
                    }
                    const l0 = labelLayouts.get(chainIds[0]);
                    const l1 = labelLayouts.get(chainIds[1]);
                    const l2 = labelLayouts.get(chainIds[2]);
                    const trim0 = l0?.visible ? Math.max(l0.boxHalfW * Math.abs(ux), l0.boxHalfH * Math.abs(uy)) + dm.badgeClearance : 0;
                    const trim2 = l2?.visible ? Math.max(l2.boxHalfW * Math.abs(ux), l2.boxHalfH * Math.abs(uy)) + dm.badgeClearance : 0;
                    const sx = p0[0] + ux * trim0;
                    const sy = p0[1] + uy * trim0;
                    const ex = p2[0] - ux * trim2;
                    const ey = p2[1] - uy * trim2;
                    // Clear central atom label ink height so the line runs continuously edge-to-edge without looking broken like N=N=N
                    const off = Math.max(
                      dm.delocGap,
                      l1?.visible ? tm.H_cap * 0.5 + dm.badgeClearance + baseStroke : 0
                    );
                    const sides: Array<1 | -1> = linearDelocStyle === 'double' ? [1, -1] : [1];
                    return (
                      <g key={`linear-cumulene-deloc-${gIdx}`}>
                        <title>{grp.tooltip}</title>
                        {sides.map((s) => (
                          <line
                            key={s}
                            x1={sx + nx * off * s}
                            y1={sy + ny * off * s}
                            x2={ex + nx * off * s}
                            y2={ey + ny * off * s}
                            stroke="var(--cb-bond)"
                            strokeWidth={DELOC_STROKE}
                            strokeLinecap="round"
                          />
                        ))}
                      </g>
                    );
                  }

                  // Case B1：非环 V 型共轭（3 原子 2 键：RCOO⁻、NO₂⁻、O₃、SO₂、烯丙基等）
                  if (chainPts.length === 3) {
                    const comp = completeOpenChainToEquilateralPolygon(chainPts);
                    if (!comp) return null;
                    const arc = buildConvexPolygonDelocArc(
                      comp.polyPts ?? chainPts,
                      chainPts,
                      2,
                      comp.totalEdges,
                      comp.isRegular && comp.cx !== undefined && comp.cy !== undefined && comp.apothem !== undefined
                        ? { cx: comp.cx, cy: comp.cy, apothem: comp.apothem, avgEdgeLen: comp.avgEdgeLen }
                        : undefined
                    );
                    if (!arc) return null;
                    const vArcD = clipSvgPathByCircles(
                      splitSvgPathByOverSegments(arc.d, foregroundOverSegments, crossingGapPx),
                      chargeBadgeCircles
                    );
                    return (
                      <g key={`acyclic-v-arc-${gIdx}`}>
                        <title>{grp.tooltip}</title>
                        <path
                          d={vArcD}
                          fill="none"
                          stroke="var(--cb-bond)"
                          strokeWidth={DELOC_STROKE}
                          strokeLinecap={vArcD === arc.d ? 'round' : 'butt'}
                        />
                        <path d={arc.d} fill="none" stroke="transparent" strokeWidth={9} />
                      </g>
                    );
                  }

                  // Case B2：≥4 原子开放链：判断转向序列（纯同号 = 不完整凸环；纯交替 = 锯齿链单侧圆弧+直弦；混合弯折 = 略调整的方案 C）
                  const turnSigns: Array<1 | -1> = [];
                  for (let i = 1; i < chainPts.length - 1; i++) {
                    const u1x = chainPts[i][0] - chainPts[i - 1][0];
                    const u1y = chainPts[i][1] - chainPts[i - 1][1];
                    const u2x = chainPts[i + 1][0] - chainPts[i][0];
                    const u2y = chainPts[i + 1][1] - chainPts[i][1];
                    const l1 = Math.hypot(u1x, u1y) || 1;
                    const l2 = Math.hypot(u2x, u2y) || 1;
                    const cross = (u1x * u2y - u1y * u2x) / (l1 * l2);
                    if (Math.abs(cross) > 0.03) {
                      turnSigns.push(cross > 0 ? 1 : -1);
                    }
                  }
                  const isAllSameTurn =
                    turnSigns.length > 0 && turnSigns.every((s) => s === turnSigns[0]);
                  const hasConsecutiveSameTurn = turnSigns.some(
                    (s, idx) => idx > 0 && s === turnSigns[idx - 1]
                  );

                  if (isAllSameTurn) {
                    const comp = completeOpenChainToEquilateralPolygon(chainPts);
                    if (comp) {
                      const arc = buildConvexPolygonDelocArc(
                        comp.polyPts ?? chainPts,
                        chainPts,
                        chainPts.length - 1,
                        comp.totalEdges,
                        comp.isRegular && comp.cx !== undefined && comp.cy !== undefined && comp.apothem !== undefined
                          ? { cx: comp.cx, cy: comp.cy, apothem: comp.apothem, avgEdgeLen: comp.avgEdgeLen }
                          : undefined
                      );
                      if (arc) {
                        const incD = clipSvgPathByCircles(
                          splitSvgPathByOverSegments(arc.d, foregroundOverSegments, crossingGapPx),
                          chargeBadgeCircles
                        );
                        return (
                          <g key={`incomplete-ring-arc-${gIdx}`}>
                            <title>{grp.tooltip}</title>
                            <path
                              d={incD}
                              fill="none"
                              stroke="var(--cb-bond)"
                              strokeWidth={DELOC_STROKE}
                              strokeLinecap={incD === arc.d ? 'round' : 'butt'}
                            />
                            <path d={arc.d} fill="none" stroke="transparent" strokeWidth={9} />
                          </g>
                        );
                      }
                    }
                  }

                  if (!isAllSameTurn && hasConsecutiveSameTurn) {
                    const mixedD = buildMixedBendOptionCPath(chainIds, chainPts);
                    if (mixedD) {
                      const mixedDSplit = clipSvgPathByCircles(
                        splitSvgPathByOverSegments(mixedD, foregroundOverSegments, crossingGapPx),
                        chargeBadgeCircles
                      );
                      return (
                        <g key={`acyclic-mixed-deloc-${gIdx}`}>
                          <title>{grp.tooltip}</title>
                          <path
                            d={mixedDSplit}
                            fill="none"
                            stroke="var(--cb-bond)"
                            strokeWidth={DELOC_STROKE}
                            strokeLinecap={mixedDSplit === mixedD ? 'round' : 'butt'}
                            strokeLinejoin="round"
                          />
                          <path d={mixedD} fill="none" stroke="transparent" strokeWidth={9} />
                        </g>
                      );
                    }
                  }

                  const candPos = buildZigzagDelocPath(chainIds, chainPts, 1);
                  const candNeg = buildZigzagDelocPath(chainIds, chainPts, -1);
                  const best =
                    Math.abs(candPos.totalLength - candNeg.totalLength) > 0.5
                      ? candPos.totalLength >= candNeg.totalLength
                        ? candPos
                        : candNeg
                      : Math.abs(candPos.crowdScore - candNeg.crowdScore) > 0.05
                        ? candPos.crowdScore <= candNeg.crowdScore
                          ? candPos
                          : candNeg
                        : candPos.avgY >= candNeg.avgY
                          ? candPos
                          : candNeg;

                  const bestD = clipSvgPathByCircles(
                    splitSvgPathByOverSegments(best.d, foregroundOverSegments, crossingGapPx),
                    chargeBadgeCircles
                  );
                  return (
                    <g key={`acyclic-deloc-curve-${gIdx}`}>
                      <title>{grp.tooltip}</title>
                      <path
                        d={bestD}
                        fill="none"
                        stroke="var(--cb-bond)"
                        strokeWidth={DELOC_STROKE}
                        strokeLinecap={bestD === best.d ? 'round' : 'butt'}
                        strokeLinejoin="round"
                      />
                      <path d={best.d} fill="none" stroke="transparent" strokeWidth={9} />
                    </g>
                  );
                })}
              </g>
            )}

            {foregroundCrossingBonds.map(renderBondItem)}
          </>
        );
      })()}

      {/* 3a-1a. 大 π 键标准上下标 Πₘⁿ 标注层（方案一：单环/单外周圈内，多环 Clar 与非环正下方，统一 tm.F 比例、零隐藏阈值、精确碰撞避让） */}
      {(() => {
        if (!showDelocalizedPi || activeHeatmapMode !== 'none' || !delocalizedPi) return null;
        const sysLabels = delocalizedPi.piSystemLabels ?? [];
        if (sysLabels.length === 0) return null;

        const idxRatio = tm.F_sub / tm.F;
        const targetRingPiF = tm.F;
        const measurePiTerms = (
          terms: Array<{ count: number; centers: number; piElectrons: number }>,
          fontSize: number
        ) => {
          const idxF = fontSize * idxRatio;
          const swMain = rawTextStroke * (fontSize / tm.F);
          const piW = measureSarasaTextWidth('Π', fontSize);
          const idxGap = swMain * 0.5;
          const plusW = measureSarasaTextWidth(' + ', fontSize);
          const countGap = fontSize * 0.1 + swMain * 0.5;
          const parts: Array<{
            countStr: string;
            countW: number;
            mStr: string;
            nStr: string;
            idxW: number;
            offsetX: number;
          }> = [];
          let inkW = 0;
          terms.forEach((t, ti) => {
            if (ti > 0) inkW += plusW;
            const countStr = t.count > 1 ? String(t.count) : '';
            const countW = countStr ? measureSarasaTextWidth(countStr, fontSize) + swMain + countGap : 0;
            const mStr = String(t.centers);
            const nStr = String(t.piElectrons);
            const idxW = Math.max(
              measureSarasaTextWidth(mStr, idxF),
              measureSarasaTextWidth(nStr, idxF)
            );
            parts.push({ countStr, countW, mStr, nStr, idxW, offsetX: inkW });
            inkW += countW + piW + idxGap + idxW;
          });
          const w = inkW + swMain;
          const h = fontSize + swMain;
          const circumR = 0.5 * Math.hypot(w, h);
          return { parts, idxF, piW, idxGap, plusW, countGap, inkW, w, h, circumR };
        };
        const measureStackedPi = (centers: number, piElectrons: number, fontSize: number) =>
          measurePiTerms([{ count: 1, centers, piElectrons }], fontSize);
        const fitRingPiFont = (centers: number, piElectrons: number, innerRadius: number): number => {
          const availR = Math.max(4, innerRadius - baseStroke * 0.5 - tm.pad);
          const baseM = measureStackedPi(centers, piElectrons, targetRingPiF);
          if (baseM.circumR <= 1e-3) return targetRingPiF;
          return Math.max(4, Math.min(targetRingPiF, targetRingPiF * (availR / baseM.circumR)));
        };

        // 收集全图障碍矩形（原子标签、孤对电子、形式电荷/½⁻/⅔⁻/CIP/HBD/HBA 角标、双键 E/Z 角标、离子方括号）
        const piObstacles: Box2D[] = [];
        for (const p of badgePlacements.values()) piObstacles.push(p.box);
        for (const p of bondCipPlacements.values()) piObstacles.push(p.box);
        for (const a of graph.atoms) {
          const l = labelLayouts.get(a.id);
          if (l?.visible) {
            piObstacles.push({
              minX: a.pos_2d[0] + l.boxLeft,
              minY: a.pos_2d[1] + l.boxTop,
              maxX: a.pos_2d[0] + l.boxRight,
              maxY: a.pos_2d[1] + l.boxBottom,
            });
          }
          for (const [lx, ly] of lonePairsByAtom.get(a.id) ?? []) {
            const r = tm.lpDotRadius + tm.pad * 0.4;
            piObstacles.push({ minX: lx - r, minY: ly - r, maxX: lx + r, maxY: ly + r });
          }
        }

        // 收集精确线段列表（共价键 + 配位键 + η-多中心配位线）
        const bondSegs: Array<{ x1: number; y1: number; x2: number; y2: number; isHapticity?: boolean; metalId?: number; ligPts?: Array<[number, number]> }> = [];
        for (const b of graph.bonds) {
          const a1 = atomMap.get(b.from);
          const a2 = atomMap.get(b.to);
          if (a1 && a2) {
            bondSegs.push({ x1: a1.pos_2d[0], y1: a1.pos_2d[1], x2: a2.pos_2d[0], y2: a2.pos_2d[1] });
          }
        }
        for (const db of graph.coordination?.dative_bonds ?? []) {
          const a1 = atomMap.get(db.donor_atom_id);
          const a2 = atomMap.get(db.acceptor_atom_id);
          if (a1 && a2) {
            bondSegs.push({ x1: a1.pos_2d[0], y1: a1.pos_2d[1], x2: a2.pos_2d[0], y2: a2.pos_2d[1] });
          }
        }
        for (const mc of graph.coordination?.multicenter_groups ?? []) {
          const center = atomMap.get(mc.center_atom_id);
          const ligPts = mc.ligand_atom_ids
            .map((id) => atomMap.get(id)?.pos_2d)
            .filter((p): p is [number, number] => Boolean(p));
          if (center && ligPts.length >= 2) {
            const lx = ligPts.reduce((s, p) => s + p[0], 0) / ligPts.length;
            const ly = ligPts.reduce((s, p) => s + p[1], 0) / ligPts.length;
            bondSegs.push({
              x1: center.pos_2d[0],
              y1: center.pos_2d[1],
              x2: lx,
              y2: ly,
              isHapticity: mc.kind === 'Hapticity',
              metalId: mc.center_atom_id,
              ligPts,
            });
          }
        }

        // 若存在离子/过渡态/聚合物方括号，把方括号底部/顶部横线作为额外障碍避免 Πₘⁿ 压线
        const netChargeAll = graph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
        const totalAtomAll = graph.atoms.length + graph.atoms.reduce((s, a) => s + Math.max(0, a.implicit_h || 0), 0);
        const isBracketedPi =
          bracketMode !== 'none' &&
          !graph.atoms.some((a) => isSubatomicParticleAtom(a)) &&
          !isPolymerGraph(graph) &&
          (bracketMode === 'intermediate' ||
            bracketMode === 'transition_state' ||
            bracketMode === 'polymer' ||
            (netChargeAll !== 0 && totalAtomAll >= 2));
        let bracketMaxY = -Infinity;
        if (isBracketedPi && piObstacles.length > 0) {
          const bMinX = Math.min(...piObstacles.map((o) => o.minX)) - tm.pad * 2.5;
          const bMaxX = Math.max(...piObstacles.map((o) => o.maxX)) + tm.pad * 2.5;
          const bMinY = Math.min(...piObstacles.map((o) => o.minY)) - tm.pad * 2;
          const bMaxY = Math.max(...piObstacles.map((o) => o.maxY)) + tm.pad * 2;
          bracketMaxY = bMaxY;
          const bThick = Math.max(2, baseStroke * 0.8);
          piObstacles.push({ minX: bMinX, minY: bMaxY - bThick, maxX: bMaxX, maxY: bMaxY + bThick });
          piObstacles.push({ minX: bMinX, minY: bMinY - bThick, maxX: bMaxX, maxY: bMinY + bThick });
        }

        const boxHitsAnyBond = (box: Box2D): number => {
          const pad = baseStroke * 0.5 + tm.pad * 0.2;
          const expanded: Box2D = {
            minX: box.minX - pad,
            minY: box.minY - pad,
            maxX: box.maxX + pad,
            maxY: box.maxY + pad,
          };
          let hits = 0;
          for (const seg of bondSegs) {
            if (segToRectDist(seg.x1, seg.y1, seg.x2, seg.y2, expanded) <= 0.01) {
              hits += 1;
            }
          }
          return hits;
        };

        interface PiLabelItem {
          key: string;
          x: number;
          y: number;
          terms: Array<{ count: number; centers: number; piElectrons: number }>;
          fontSize: number;
          tooltip: string;
        }
        const items: PiLabelItem[] = [];

        // 先放单环/单外周圈内标注（inside-ring），再放多环/非环正下方标注（below-system）
        const ordered = [...sysLabels].sort((a, b) =>
          a.placement === b.placement ? 0 : a.placement === 'inside-ring' ? -1 : 1
        );

        for (const sys of ordered) {
          if (sys.placement === 'inside-ring' && sys.ringAtomIds && sys.ringAtomIds.length >= 3) {
            const pts = sys.ringAtomIds
              .map((id) => atomMap.get(id)?.pos_2d)
              .filter((p): p is [number, number] => Boolean(p));
            if (pts.length >= 3) {
              const { cx, cy, apothem, radius } = computeRingMetrics(pts);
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

              let targetX = cx;
              let targetY = cy;
              let innerR = radius;

              if (!isConvex) {
                let placedHollowCenter = false;
                if (pts.length >= 12) {
                  // 射线法判断质心是否落在空心大环多边形内部且与各边及外部原子均保持足够净距
                  let inside = false;
                  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
                    const xi = pts[i][0], yi = pts[i][1];
                    const xj = pts[j][0], yj = pts[j][1];
                    if ((yi > cy) !== (yj > cy) && cx < ((xj - xi) * (cy - yi)) / (yj - yi + 1e-9) + xi) {
                      inside = !inside;
                    }
                  }
                  if (inside) {
                    let minEdgeDist = Infinity;
                    for (let i = 0; i < pts.length; i++) {
                      const p1 = pts[i];
                      const p2 = pts[(i + 1) % pts.length];
                      const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
                      const l2 = dx * dx + dy * dy;
                      const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((cx - p1[0]) * dx + (cy - p1[1]) * dy) / l2)) : 0;
                      const d = Math.hypot(cx - (p1[0] + dx * t), cy - (p1[1] + dy * t));
                      if (d < minEdgeDist) minEdgeDist = d;
                    }
                    const ringIdSet = new Set(sys.ringAtomIds);
                    let blockedByOtherAtom = false;
                    for (const a of graph.atoms) {
                      if (ringIdSet.has(a.id)) continue;
                      if (Math.hypot(a.pos_2d[0] - cx, a.pos_2d[1] - cy) < unifiedMultiBondGap * 2.2) {
                        blockedByOtherAtom = true;
                        break;
                      }
                    }
                    if (!blockedByOtherAtom && minEdgeDist > unifiedMultiBondGap * 1.5) {
                      targetX = cx;
                      targetY = cy;
                      innerR = Math.min(minEdgeDist - unifiedMultiBondGap, radius * 0.72);
                      placedHollowCenter = true;
                    }
                  }
                }
                if (!placedHollowCenter) {
                  let signedArea2 = 0;
                  for (let i = 0; i < pts.length; i++) {
                    const [x0, y0] = pts[i];
                    const [x1, y1] = pts[(i + 1) % pts.length];
                    signedArea2 += x0 * y1 - x1 * y0;
                  }
                  const inwardSign = signedArea2 >= 0 ? 1 : -1;
                  const nPts = pts.length;
                  const concaveIdx: number[] = [];
                  for (let i = 0; i < nPts; i++) {
                    const pPrev = pts[(i - 1 + nPts) % nPts];
                    const pCur = pts[i];
                    const pNext = pts[(i + 1) % nPts];
                    const cross =
                      (pCur[0] - pPrev[0]) * (pNext[1] - pCur[1]) -
                      (pCur[1] - pPrev[1]) * (pNext[0] - pCur[0]);
                    if (cross * inwardSign < -1e-3) concaveIdx.push(i);
                  }
                  if (concaveIdx.length >= 2) {
                    let bestLobe: { cx: number; cy: number; r: number } | null = null;
                    for (let c = 0; c < concaveIdx.length; c++) {
                      const startIdx = concaveIdx[c];
                      const endIdx = concaveIdx[(c + 1) % concaveIdx.length];
                      const chainPts: Array<[number, number]> = [];
                      let idx = startIdx;
                      for (let step = 0; step <= nPts; step++) {
                        chainPts.push(pts[idx]);
                        if (idx === endIdx) break;
                        idx = (idx + 1) % nPts;
                      }
                      if (chainPts.length < 3) continue;
                      const lm = computeRingMetrics(chainPts);
                      const lr = Math.max(4, lm.apothem - unifiedMultiBondGap);
                      if (!bestLobe || lr > bestLobe.r) {
                        bestLobe = { cx: lm.cx, cy: lm.cy, r: lr };
                      }
                    }
                    if (bestLobe) {
                      targetX = bestLobe.cx;
                      targetY = bestLobe.cy;
                      innerR = bestLobe.r;
                    }
                  }
                }
              } else {
                let sxx = 0;
                let syy = 0;
                let sxy = 0;
                for (const [px, py] of pts) {
                  const dx = px - cx;
                  const dy = py - cy;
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
                if (Math.sqrt(eig1 / eig2) > 1.18) {
                  const ratio = apothem > 1e-3 ? Math.max(0.35, radius / apothem) : 0.72;
                  innerR = Math.min(radius, Math.sqrt(eig2) * ratio);
                }
              }

              const fitF = fitRingPiFont(sys.centers, sys.piElectrons, innerR);
              const m = measureStackedPi(sys.centers, sys.piElectrons, fitF);

              // 若茂金属 η-配位线穿过该环中心（如二茂铁 Fe–Cp），沿远离金属的外法线移到环外上方/下方
              let escapedMetal: { x: number; y: number } | null = null;
              for (const seg of bondSegs) {
                if (!seg.isHapticity) continue;
                const d = pointToSegDist2D(targetX, targetY, seg.x1, seg.y1, seg.x2, seg.y2);
                if (d < m.circumR + baseStroke + tm.pad) {
                  const awayX = targetX - seg.x1;
                  const awayY = targetY - seg.y1;
                  const aLen = Math.hypot(awayX, awayY) || 1;
                  const rMinY = Math.min(...pts.map((p) => p[1]));
                  const rMaxY = Math.max(...pts.map((p) => p[1]));
                  const goUp = awayY / aLen < 0;
                  const escY = goUp
                    ? rMinY - tm.H_cap * 0.5 - tm.pad * 1.4 - m.h * 0.5
                    : rMaxY + tm.H_cap * 0.5 + tm.pad * 1.4 + m.h * 0.5;
                  escapedMetal = { x: targetX, y: escY };
                  break;
                }
              }

              if (escapedMetal) {
                targetX = escapedMetal.x;
                targetY = escapedMetal.y;
              }

              piObstacles.push({
                minX: targetX - m.w / 2,
                minY: targetY - m.h / 2,
                maxX: targetX + m.w / 2,
                maxY: targetY + m.h / 2,
              });
              items.push({
                key: sys.id,
                x: targetX,
                y: targetY,
                terms: [{ count: 1, centers: sys.centers, piElectrons: sys.piElectrons }],
                fontSize: fitF,
                tooltip: sys.tooltip,
              });
              continue;
            }
          }

          // 'below-system': 严格以整个渲染分子（含超原子/徽章/孤对电子/括号）几何水平中点严格左右居中，置于最底部下方
          const refPts = sys.atomIds
            .map((id) => atomMap.get(id)?.pos_2d)
            .filter((p): p is [number, number] => Boolean(p));
          if (refPts.length < 3) continue;

          let molAllMinX = Infinity;
          let molAllMaxX = -Infinity;
          let molAllMaxY = -Infinity;
          for (const a of graph.atoms) {
            if (a.pos_2d[0] < molAllMinX) molAllMinX = a.pos_2d[0];
            if (a.pos_2d[0] > molAllMaxX) molAllMaxX = a.pos_2d[0];
            if (a.pos_2d[1] > molAllMaxY) molAllMaxY = a.pos_2d[1];
          }
          for (const o of piObstacles) {
            if (o.minX < molAllMinX) molAllMinX = o.minX;
            if (o.maxX > molAllMaxX) molAllMaxX = o.maxX;
            if (o.maxY > molAllMaxY) molAllMaxY = o.maxY;
          }
          if (Number.isFinite(bracketMaxY) && bracketMaxY > molAllMaxY) {
            molAllMaxY = bracketMaxY;
          }
          const anchorX = Number.isFinite(molAllMinX) && Number.isFinite(molAllMaxX)
            ? (molAllMinX + molAllMaxX) * 0.5
            : 0;

          const fontSize = Math.min(2.0 * tm.F, Math.max(tm.F, tm.H_cap / safeRenderScale));
          const terms = sys.terms && sys.terms.length > 0
            ? sys.terms
            : [{ count: 1, centers: sys.centers, piElectrons: sys.piElectrons }];
          const m = measurePiTerms(terms, fontSize);
          const padStep = dm.piGap;
          const bBaseY = molAllMaxY + dm.piGap + m.h * 0.5;
          // 仅向下垂直堆叠（严禁向左右键旁偏移，保证 Π 严格左右居中）
          let stackY = bBaseY;
          for (let step = 0; step < 6; step++) {
            const box: Box2D = {
              minX: anchorX - m.w / 2,
              minY: stackY - m.h / 2,
              maxX: anchorX + m.w / 2,
              maxY: stackY + m.h / 2,
            };
            let obsArea = 0;
            for (const o of piObstacles) {
              obsArea += rectOverlapArea(box, o, tm.pad * 0.35);
            }
            if (obsArea === 0 && boxHitsAnyBond(box) === 0) break;
            stackY += padStep + m.h * 0.35;
          }
          const finalPlaced = {
            x: anchorX,
            y: stackY,
            box: {
              minX: anchorX - m.w / 2,
              minY: stackY - m.h / 2,
              maxX: anchorX + m.w / 2,
              maxY: stackY + m.h / 2,
            },
          };
          piObstacles.push(finalPlaced.box);
          items.push({
            key: sys.id,
            x: finalPlaced.x,
            y: finalPlaced.y,
            terms,
            fontSize,
            tooltip: sys.tooltip,
          });
        }

        if (items.length === 0) return null;
        const piColor = 'var(--cb-bond)';
        return (
          <g className="pointer-events-none select-none">
            {items.map((it) => {
              const m = measurePiTerms(it.terms, it.fontSize);
              const startX = it.x - m.inkW / 2;
              const baseY = it.y + it.fontSize * 0.35;
              return (
                <g key={it.key} data-pi-label={it.key}>
                  <title>{it.tooltip}</title>
                  {m.parts.map((part, pIdx) => {
                    const partX = startX + part.offsetX;
                    const piX = partX + part.countW;
                    const idxX = piX + m.piW + m.idxGap;
                    return (
                      <React.Fragment key={pIdx}>
                        {pIdx > 0 && (
                          <text
                            x={partX - m.plusW * 0.5}
                            y={baseY}
                            textAnchor="middle"
                            fill={piColor}
                            fontSize={it.fontSize}
                            fontWeight={ATOM_FONT_WEIGHT}
                            {...textThickStroke(piColor, it.fontSize)}
                          >
                            +
                          </text>
                        )}
                        {part.countStr && (
                          <text
                            x={piX - m.countGap}
                            y={baseY}
                            textAnchor="end"
                            fill={piColor}
                            fontSize={it.fontSize}
                            fontWeight={ATOM_FONT_WEIGHT}
                            {...textThickStroke(piColor, it.fontSize)}
                          >
                            {part.countStr}
                          </text>
                        )}
                        <text
                          x={piX}
                          y={baseY}
                          textAnchor="start"
                          fill={piColor}
                          fontSize={it.fontSize}
                          fontWeight={ATOM_FONT_WEIGHT}
                          {...textThickStroke(piColor, it.fontSize)}
                        >
                          Π
                        </text>
                        <text
                          x={idxX}
                          y={it.y - it.fontSize * 0.06}
                          textAnchor="start"
                          fill={piColor}
                          fontSize={m.idxF}
                          fontWeight={ATOM_FONT_WEIGHT}
                          {...textThickStroke(piColor, m.idxF)}
                        >
                          {part.nStr}
                        </text>
                        <text
                          x={idxX}
                          y={it.y + it.fontSize * 0.50}
                          textAnchor="start"
                          fill={piColor}
                          fontSize={m.idxF}
                          fontWeight={ATOM_FONT_WEIGHT}
                          {...textThickStroke(piColor, m.idxF)}
                        >
                          {part.mStr}
                        </text>
                      </React.Fragment>
                    );
                  })}
                </g>
              );
            })}
          </g>
        );
      })()}

      {/* 3a-1b. Clar 开壳自由基红点（按最大键角空档 + 相对分子质心朝外平分线对称避键定位，零硬编码方向） */}
      {showDelocalizedPi &&
        (delocalizedPi?.openShellClar?.radicalAtomIds ?? []).length > 0 &&
        (() => {
          let molCx = 0;
          let molCy = 0;
          for (const a of graph.atoms) {
            molCx += a.pos_2d[0];
            molCy += a.pos_2d[1];
          }
          if (graph.atoms.length > 0) {
            molCx /= graph.atoms.length;
            molCy /= graph.atoms.length;
          }
          return (delocalizedPi?.openShellClar?.radicalAtomIds ?? []).map((radAtomId, rIdx) => {
            const radAtom = atomMap.get(radAtomId);
            if (!radAtom) return null;
            const [rx, ry] = radAtom.pos_2d;
            const nbCoords = neighborMap.get(radAtomId)?.coords ?? [];
            let dirX = 0;
            let dirY = -1;
            if (nbCoords.length === 0) {
              const ox = rx - molCx;
              const oy = ry - molCy;
              const ol = Math.hypot(ox, oy);
              if (ol > 1e-3) {
                dirX = ox / ol;
                dirY = oy / ol;
              }
            } else if (nbCoords.length === 1) {
              const dx = rx - nbCoords[0][0];
              const dy = ry - nbCoords[0][1];
              const l = Math.hypot(dx, dy) || 1;
              dirX = dx / l;
              dirY = dy / l;
            } else {
              // 扫描所有相邻键形成的角空档；在并列最大空档（如 120° 等角三配位碳）中取相对分子质心最朝外的角平分线
              const bondAngles = nbCoords
                .map(([nxp, nyp]) => Math.atan2(nyp - ry, nxp - rx))
                .sort((a, b) => a - b);
              const gaps: Array<{ span: number; midAngle: number }> = [];
              let maxSpan = -1;
              for (let i = 0; i < bondAngles.length; i++) {
                const a1 = bondAngles[i];
                const a2 = i + 1 < bondAngles.length ? bondAngles[i + 1] : bondAngles[0] + 2 * Math.PI;
                const span = a2 - a1;
                if (span > maxSpan) maxSpan = span;
                gaps.push({ span, midAngle: a1 + span * 0.5 });
              }
              const outX = rx - molCx;
              const outY = ry - molCy;
              const outLen = Math.hypot(outX, outY);
              let bestAngle = gaps[0]?.midAngle ?? -Math.PI / 2;
              let bestScore = -Infinity;
              for (const g of gaps) {
                if (g.span < maxSpan - 0.12) continue;
                const ux = Math.cos(g.midAngle);
                const uy = Math.sin(g.midAngle);
                const outwardDot = outLen > 1e-3 ? (ux * outX + uy * outY) / outLen : -uy;
                const score = g.span * 2.0 + outwardDot;
                if (score > bestScore) {
                  bestScore = score;
                  bestAngle = g.midAngle;
                }
              }
              dirX = Math.cos(bestAngle);
              dirY = Math.sin(bestAngle);
            }
            const dist = Math.max(9.5, baseStroke * 4.5);
            const dotX = rx + dirX * dist;
            const dotY = ry + dirY * dist;
            const dotCol = isDark ? '#f87171' : '#dc2626';
            return (
              <g key={`open-shell-rad-${rIdx}`} className="cursor-help">
                <title>{delocalizedPi?.openShellClar?.tooltip}</title>
                <circle cx={dotX} cy={dotY} r={Math.max(3.0, baseStroke * 1.45)} fill={dotCol} />
                <circle cx={dotX} cy={dotY} r={8} fill="transparent" />
              </g>
            );
          });
        })()}

      {showDelocalizedPi &&
        (delocalizedPi?.clarMigrationArrows ?? []).map((mig, mIdx) => {
          const ringMetrics = mig.ringAtomSeq
            .map((ids) =>
              ids
                .map((id) => atomMap.get(id)?.pos_2d)
                .filter((p): p is [number, number] => Boolean(p))
            )
            .filter((pts) => pts.length >= 3)
            .map((pts) => computeRingMetrics(pts));
          if (ringMetrics.length < 2) return null;
          const first = ringMetrics[0];
          const second = ringMetrics[1];
          const last = ringMetrics[ringMetrics.length - 1];
          const prevLast = ringMetrics[ringMetrics.length - 2];

          const fdx = second.cx - first.cx;
          const fdy = second.cy - first.cy;
          const flen = Math.hypot(fdx, fdy) || 1;
          const startOff = Math.min(flen * 0.45, first.radius + 3.0);
          const sx = first.cx + (fdx / flen) * startOff;
          const sy = first.cy + (fdy / flen) * startOff;

          const ldx = last.cx - prevLast.cx;
          const ldy = last.cy - prevLast.cy;
          const llen = Math.hypot(ldx, ldy) || 1;
          const ux = ldx / llen;
          const uy = ldy / llen;
          const nxA = -uy;
          const nyA = ux;
          const tipX = last.cx;
          const tipY = last.cy;
          const ah = 8.5;
          const aw = 4.2;
          const baseX = tipX - ux * ah;
          const baseY = tipY - uy * ah;

          const pathPts: Array<[number, number]> = [[sx, sy]];
          for (let k = 1; k < ringMetrics.length - 1; k++) {
            pathPts.push([ringMetrics[k].cx, ringMetrics[k].cy]);
          }
          pathPts.push([baseX, baseY]);
          const d = pathPts
            .map(([px, py], idx) => `${idx === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`)
            .join(' ');
          const headPts = `${tipX.toFixed(2)},${tipY.toFixed(2)} ${(baseX + nxA * aw).toFixed(2)},${(baseY + nyA * aw).toFixed(2)} ${(baseX - nxA * aw).toFixed(2)},${(baseY - nyA * aw).toFixed(2)}`;

          const clarDash = (baseStroke * 2.5).toFixed(1);
          return (
            <g key={`clar-mig-${mIdx}`}>
              <title>{mig.tooltip}</title>
              <path
                d={d}
                fill="none"
                stroke="var(--cb-bond)"
                strokeWidth={baseStroke}
                strokeDasharray={`${clarDash} ${clarDash}`}
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <polygon points={headPts} fill="var(--cb-bond)" />
              <path d={d} fill="none" stroke="transparent" strokeWidth={9} />
            </g>
          );
        })}

      {/* 3b. 独立配位层 dative_bonds 与 multicenter_groups (η-配位 / 3c-2e / Agostic) 渲染 */}
      {(graph.coordination?.multicenter_groups ?? []).map((mc) => {
        const center = atomMap.get(mc.center_atom_id);
        const ligPts = mc.ligand_atom_ids
          .map((id) => atomMap.get(id)?.pos_2d)
          .filter((p): p is [number, number] => Boolean(p));
        if (!center || ligPts.length < 2) return null;
        const [cx, cy] = center.pos_2d;
        const lx = ligPts.reduce((s, p) => s + p[0], 0) / ligPts.length;
        const ly = ligPts.reduce((s, p) => s + p[1], 0) / ligPts.length;
        const layoutC = labelLayouts.get(mc.center_atom_id) ?? null;
        const { x1, y1 } = clipBondEndpoints(cx, cy, lx, ly, layoutC, null);
        const isDashed = mc.kind !== 'Hapticity';
        const tip = mc.label || `η${mc.hapticity} 多中心配位 (${mc.donated_electrons}e⁻)`;
        return (
          <g key={`mc-${mc.id}`}>
            <title>{tip}</title>
            <line
              x1={x1}
              y1={y1}
              x2={lx}
              y2={ly}
              stroke="var(--cb-bond)"
              strokeWidth={baseStroke}
              strokeDasharray={isDashed ? '4.2 3.2' : undefined}
              strokeLinecap="round"
            />
          </g>
        );
      })}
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
              strokeWidth={baseStroke}
              strokeLinecap="round"
            />
            <polygon points={headPts} fill="var(--cb-bond)" />
          </g>
        );
      })}

      {/* 3.5 螺旋手性 (P)/(M) 与轴手性 (Ra)/(Sa) 标注（与 R/S、E/Z 统一纳入 CIP 开关，优先置正上方并避碰原子与键） */}
      {showCipLabels && helicalChirality && (() => {
        const hTxt = `(${helicalChirality.label})`;
        const hW = measureSarasaTextWidth(hTxt, tm.F_sub) + tm.pad * 2;
        const hH = tm.F_sub + tm.pad * 1.4;
        const minMolY = graph.atoms.reduce((m, a) => Math.min(m, a.pos_2d[1]), Infinity);
        const topAnchorY = Number.isFinite(minMolY)
          ? minMolY - tm.H_cap * 0.5 - tm.pad - hH * 0.5
          : helicalChirality.center[1];
        const candidates: Array<[number, number]> = [
          [helicalChirality.center[0], topAnchorY],
          [helicalChirality.center[0], helicalChirality.center[1]],
        ];
        const hitsAny = (cx: number, cy: number) => {
          const box = { minX: cx - hW / 2, minY: cy - hH / 2, maxX: cx + hW / 2, maxY: cy + hH / 2 };
          for (const p of badgePlacements.values()) {
            if (rectsOverlap(box, p.box, tm.pad * 0.4)) return true;
          }
          for (const p of bondCipPlacements.values()) {
            if (rectsOverlap(box, p.box, tm.pad * 0.4)) return true;
          }
          if (showDelocalizedPi && activeHeatmapMode === 'none' && delocalizedPi) {
            const vbPi = computeMoleculeVisualBounds(rawGraph, {
              hydrogenDisplayMode: effectiveHMode,
              customAtomDisplay: effectiveCustomAtomDisplay,
              bracketMode,
              showDelocalizedPi,
              showLonePairs,
              showFormalCharges,
              showHbdHbaBadges,
              typographyScale: typeScale,
            });
            // Avoid colliding with placed top-side fallback Πₘⁿ region if helical anchor shifts
            void vbPi;
            for (const sys of delocalizedPi.piSystemLabels ?? []) {
              if (sys.placement !== 'inside-ring' || !sys.ringAtomIds) continue;
              const rPts = sys.ringAtomIds
                .map((id) => atomMap.get(id)?.pos_2d)
                .filter((p): p is [number, number] => Boolean(p));
              if (rPts.length < 3) continue;
              const rcx = rPts.reduce((s, p) => s + p[0], 0) / rPts.length;
              const rcy = rPts.reduce((s, p) => s + p[1], 0) / rPts.length;
              const rBox = {
                minX: rcx - tm.F * 0.8,
                minY: rcy - tm.F * 0.6,
                maxX: rcx + tm.F * 0.8,
                maxY: rcy + tm.F * 0.6,
              };
              if (rectsOverlap(box, rBox, tm.pad * 0.3)) return true;
            }
          }
          return false;
        };
        const [hx, hy] = candidates.find(([cx, cy]) => !hitsAny(cx, cy)) ?? candidates[0];
        return (
          <g
            transform={`translate(${hx.toFixed(2)}, ${hy.toFixed(2)})`}
            className="cursor-help"
          >
            <title>{helicalChirality.tooltip}</title>
            <rect
              x={-hW / 2}
              y={-hH / 2}
              width={hW}
              height={hH}
              rx={tm.pad}
              fill={isDark ? '#4c1d95' : '#f3e8ff'}
              stroke={isDark ? '#c084fc' : '#7e22ce'}
              strokeWidth={1.0}
            />
            <text
              y={tm.F_sub * 0.36}
              textAnchor="middle"
              fill={isDark ? '#f3e8ff' : '#6b21a8'}
              fontSize={tm.F_sub}
              fontWeight={ATOM_FONT_WEIGHT}
              fontStyle="italic"
              {...textThickStroke(isDark ? '#f3e8ff' : '#6b21a8', tm.F_sub)}
            >
              {hTxt}
            </text>
          </g>
        );
      })()}
      {showCipLabels &&
        (graph.stereo?.axial_centers ?? [])
          .filter((ax) => ax.config === 'Ra' || ax.config === 'Sa')
          .map((ax, axIdx) => {
            const [id1, id2] = ax.axis_atoms;
            const a1 = atomMap.get(id1);
            const a2 = atomMap.get(id2);
            if (!a1 || !a2) return null;
            const mx = (a1.pos_2d[0] + a2.pos_2d[0]) / 2;
            const my = (a1.pos_2d[1] + a2.pos_2d[1]) / 2;
            const aTxt = `(${ax.config})`;
            const aW = measureSarasaTextWidth(aTxt, tm.F_sub) + tm.pad * 1.8;
            const aH = tm.F_sub + tm.pad * 1.2;
            const ay = my - tm.H_cap * 0.5 - tm.pad - aH * 0.5;
            return (
              <g
                key={`axial-cip-${axIdx}`}
                transform={`translate(${mx.toFixed(2)}, ${ay.toFixed(2)})`}
                className="cursor-help"
              >
                <title>{`轴手性构型 (${ax.config})`}</title>
                <rect
                  x={-aW / 2}
                  y={-aH / 2}
                  width={aW}
                  height={aH}
                  rx={tm.pad}
                  fill={isDark ? '#4c1d95' : '#f3e8ff'}
                  stroke={isDark ? '#c084fc' : '#7e22ce'}
                  strokeWidth={1.0}
                />
                <text
                  y={tm.F_sub * 0.36}
                  textAnchor="middle"
                  fill={isDark ? '#f3e8ff' : '#6b21a8'}
                  fontSize={tm.F_sub}
                  fontWeight={ATOM_FONT_WEIGHT}
                  fontStyle="italic"
                  {...textThickStroke(isDark ? '#f3e8ff' : '#6b21a8', tm.F_sub)}
                >
                  {aTxt}
                </text>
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

        const symHalfW = label.symWidth / 2;
        const chargePos = badgePlacements.get(`${atom.id}:charge`);
        const hbdPos = badgePlacements.get(`${atom.id}:hbdHba`);
        const cipPos = badgePlacements.get(`${atom.id}:cip`);
        const atomIdPos = badgePlacements.get(`${atom.id}:atomId`);

        const renderHydrogenPart = () => {
          if (!label.visible || label.implicitH <= 0 || label.hPlacement === 'none') return null;
          const hCount = label.implicitH;
          if (label.hPlacement === 'right') {
            const hx = x + symHalfW;
            return (
              <g className="pointer-events-none">
                <text
                  x={hx}
                  y={y + tm.H_cap / 2}
                  textAnchor="start"
                  fill={atomColor}
                  fontSize={tm.F}
                  fontWeight={ATOM_FONT_WEIGHT}
                  {...textThickStroke(atomColor, tm.F)}
                >
                  H
                  {hCount > 1 && (
                    <tspan dy={tm.H_cap / 2} fontSize={tm.F_sub} fontWeight={ATOM_FONT_WEIGHT} {...textThickStroke(atomColor, tm.F_sub)}>
                      {hCount}
                    </tspan>
                  )}
                </text>
              </g>
            );
          }
          if (label.hPlacement === 'left') {
            const hx = x - symHalfW;
            return (
              <g className="pointer-events-none">
                <text
                  x={hx}
                  y={y + tm.H_cap / 2}
                  textAnchor="end"
                  fill={atomColor}
                  fontSize={tm.F}
                  fontWeight={ATOM_FONT_WEIGHT}
                  {...textThickStroke(atomColor, tm.F)}
                >
                  H
                  {hCount > 1 && (
                    <tspan dy={tm.H_cap / 2} fontSize={tm.F_sub} fontWeight={ATOM_FONT_WEIGHT} {...textThickStroke(atomColor, tm.F_sub)}>
                      {hCount}
                    </tspan>
                  )}
                </text>
              </g>
            );
          }
          // 碳链/环内杂原子：H 垂直堆叠于重原子正上方或正下方，统一主字号 F 与间隙 p = 0.2F
          const hy = label.hPlacement === 'top' ? y - (tm.H_cap + tm.pad) : y + (tm.H_cap + tm.pad);
          return (
            <g className="pointer-events-none">
              <text
                x={x}
                y={hy + tm.H_cap / 2}
                textAnchor="middle"
                fill={atomColor}
                fontSize={tm.F}
                fontWeight={ATOM_FONT_WEIGHT}
                {...textThickStroke(atomColor, tm.F)}
              >
                H
                {hCount > 1 && (
                  <tspan dy={tm.H_cap / 2} fontSize={tm.F_sub} fontWeight={ATOM_FONT_WEIGHT} {...textThickStroke(atomColor, tm.F_sub)}>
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

            {/* 重原子符号（始终严格锚定于成键交点 x, y，与超原子/R-group 严格互斥，零背景白框） */}
            {label.visible && label.kind === 'atom' && (
              <text
                x={x}
                y={y + tm.H_cap / 2}
                textAnchor="middle"
                fill={atomColor}
                fontSize={tm.F}
                fontWeight={ATOM_FONT_WEIGHT}
                {...textThickStroke(atomColor, tm.F)}
                className="pointer-events-none"
              >
                {label.symbol}
              </text>
            )}

            {/* 核素质量数左上标（如 ¹⁴C、²³⁵U、¹⁸O、²H，统一字号 9） */}
            {label.visible && label.kind === 'atom' && atom.isotope != null && atom.isotope > 0 && (
              <text
                x={x - symHalfW - tm.pad * 0.5}
                y={y - tm.H_cap / 2}
                textAnchor="end"
                fill={atomColor}
                fontSize={tm.F_sub}
                fontWeight={ATOM_FONT_WEIGHT}
                {...textThickStroke(atomColor, tm.F_sub)}
                className="pointer-events-none"
              >
                {atom.isotope}
              </text>
            )}

            {/* 过渡/内过渡金属与零价金属单质在开启孤对电子显示时的紧致小 * 脚注提示（与 He 等核外电子孤对提示口径统一） */}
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
                  showFormalCharges && chargeText && chargePos && chargePos.x > x && chargePos.y < y + tm.pad
                );
                const mx = upperRightBlocked ? x - symHalfW - tm.pad * 0.2 : x + symHalfW + tm.pad * 0.2;
                const my = y + tm.H_cap * 0.1;
                return (
                  <g className="cursor-help">
                    <title>{tip}</title>
                    <circle
                      cx={upperRightBlocked ? mx - tm.pad * 0.6 : mx + tm.pad * 0.6}
                      cy={my - tm.pad * 0.8}
                      r={tm.F_sub * 0.55}
                      fill="transparent"
                    />
                    <text
                      x={mx}
                      y={my}
                      textAnchor={upperRightBlocked ? 'end' : 'start'}
                      fill="var(--cb-accent)"
                      stroke="var(--cb-bg-card, #ffffff)"
                      strokeWidth={1.6}
                      paintOrder="stroke"
                      fontSize={tm.F_sub}
                      fontWeight={ATOM_FONT_WEIGHT}
                    >
                      *
                    </text>
                  </g>
                );
              })()}

            {/* 隐式氢（智能左/右/上/下排布 + 规范下标） */}
            {renderHydrogenPart()}

            {/* 孤对电子点对 / 自由基单点（半径 r_dot = 0.12F，随字号外接圆同步外移避让） */}
            {lpDots.map(([dx, dy], dIdx) => {
              const hasRelocatedRadical =
                delocRadicalCenterIds.has(atom.id) ||
                (atom.radical_electrons > 0 && !delocRadicalTerminalIds.has(atom.id));
              return (
                <circle
                  key={`lp-${atom.id}-${dIdx}`}
                  cx={dx}
                  cy={dy}
                  r={tm.lpDotRadius}
                  fill={hasRelocatedRadical && dIdx === lpDots.length - 1 ? '#d97706' : 'var(--cb-accent)'}
                  className="pointer-events-none"
                />
              );
            })}

            {/* 形式电荷徽章（统一 2D 避碰布局；开启离域大 π 键时等价端基与全碳芳香环离子均分电荷如 ½⁻ / ⅓+ / ⅕− / ⅐+；亚原子粒子与中性茂金属不画圆标） */}
            {showFormalCharges && (() => {
              if (
                isSubatomicParticleAtom(atom) ||
                isPolymerAnchorAtom(atom) ||
                metalloceneSuppressedIds.has(atom.id)
              ) {
                return null;
              }
              const sharedInfo = delocSharedChargeMap.get(atom.id);
              const badgeTxt = sharedInfo ? sharedInfo.text : chargeText;
              const isPos = sharedInfo ? sharedInfo.isPositive : atom.formal_charge > 0;
              if (!badgeTxt || !chargePos) return null;
              const isMulti = badgeTxt.length >= 2;
              const chargeR = isMulti ? dm.chargeRadiusMulti : dm.chargeRadiusSingle;
              return (
                <g transform={`translate(${chargePos.x}, ${chargePos.y})`} className="pointer-events-none">
                  <circle
                    r={chargeR}
                    fill={isPos ? '#0284c7' : '#e11d48'}
                    stroke="#0b1120"
                    strokeWidth={1.1}
                  />
                  <text
                    y={tm.F_sub * 0.36}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize={isMulti ? tm.F_sub * 0.85 : tm.F_sub}
                    fontWeight={ATOM_FONT_WEIGHT}
                    {...textThickStroke('#ffffff', isMulti ? tm.F_sub * 0.85 : tm.F_sub)}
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
              const py = partialPos
                ? partialPos.y + tm.F_sub * 0.36
                : y + (label.hPlacement === 'bottom' ? tm.H_cap * 2 + tm.pad * 2 : tm.H_cap + tm.pad * 1.5);
              return (
                <text
                  x={px}
                  y={py}
                  textAnchor="middle"
                  fill={partialQ < 0 ? (isDark ? '#fca5a5' : '#e11d48') : (isDark ? '#7dd3fc' : '#0284c7')}
                  fontSize={tm.F_sub}
                  fontWeight={ATOM_FONT_WEIGHT}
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
                const py = partialPos
                  ? partialPos.y + tm.F_sub * 0.36
                  : y + (label.hPlacement === 'bottom' ? tm.H_cap * 2 + tm.pad * 2 : tm.H_cap + tm.pad * 1.5);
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
                    fontSize={tm.F_sub}
                    fontWeight={ATOM_FONT_WEIGHT}
                    className="pointer-events-none"
                  >
                    {fVal.toFixed(2)}
                  </text>
                );
              })()}

            {/* HBD/HBA 角标（统一 2D 避碰布局 + 明暗高对比度） */}
            {(isHbd || isHba) && hbdPos && (() => {
              const hbdCol = isHbd
                ? isDark ? '#34d399' : '#0f766e'
                : isDark ? '#c084fc' : '#7e22ce';
              return (
                <text
                  x={hbdPos.x}
                  y={hbdPos.y + tm.F_sub * 0.36}
                  textAnchor="middle"
                  fill={hbdCol}
                  fontSize={tm.F_sub}
                  fontWeight={ATOM_FONT_WEIGHT}
                  {...textThickStroke(hbdCol, tm.F_sub)}
                  className="pointer-events-none"
                >
                  {isHbd && isHba ? 'D/A' : isHbd ? 'HBD' : 'HBA'}
                </text>
              );
            })()}

            {/* CIP 手性构型 (R)/(S) 角标（统一 2D 避碰布局） */}
            {atomCip && cipPos && (() => {
              const cTxt = `(${atomCip})`;
              const cW = measureSarasaTextWidth(cTxt, tm.F_sub) + tm.pad * 1.6;
              const cH = tm.F_sub + tm.pad * 1.2;
              const cCol = isDark ? '#f3e8ff' : '#6b21a8';
              return (
                <g transform={`translate(${cipPos.x}, ${cipPos.y})`} className="pointer-events-none">
                  <rect
                    x={-cW / 2}
                    y={-cH / 2}
                    width={cW}
                    height={cH}
                    rx={tm.pad}
                    fill={isDark ? '#4c1d95' : '#f3e8ff'}
                    stroke={isDark ? '#c084fc' : '#7e22ce'}
                    strokeWidth={0.9}
                  />
                  <text
                    y={tm.F_sub * 0.36}
                    textAnchor="middle"
                    fill={cCol}
                    fontSize={tm.F_sub}
                    fontWeight={ATOM_FONT_WEIGHT}
                    fontStyle="italic"
                    {...textThickStroke(cCol, tm.F_sub)}
                  >
                    {cTxt}
                  </text>
                </g>
              );
            })()}

            {/* 可选原子编号（统一 2D 避碰布局） */}
            {showAtomIds && atomIdPos && (
              <text
                x={atomIdPos.x}
                y={atomIdPos.y + tm.F_sub * 0.36}
                textAnchor="middle"
                fill="#64748b"
                fontSize={tm.F_sub}
                fontWeight={ATOM_FONT_WEIGHT}
                {...textThickStroke('#64748b', tm.F_sub)}
                className="pointer-events-none"
              >
                #{atom.id}
              </text>
            )}

            {/* 亚原子粒子专属简洁排版（无紫色 R-group 方框，直接居中呈现规范角标符号） */}
            {isSubatomicParticleAtom(atom) && (() => {
              const pInfo = resolveSubatomicParticleInfo(atom);
              const col = 'var(--cb-bond)';
              const subF = Number((22 * textScale).toFixed(2));
              const subCap = subF * 0.36;
              if (pInfo.kind === 'electron' || pInfo.kind === 'positron') {
                const sign = pInfo.kind === 'electron' ? '−' : '+';
                return (
                  <g className="pointer-events-none">
                    <text
                      x={x - 2}
                      y={y + subCap}
                      textAnchor="middle"
                      fill={col}
                      fontSize={subF}
                      fontWeight={ATOM_FONT_WEIGHT}
                      {...textThickStroke(col, subF)}
                    >
                      e
                      <tspan dy={-9} dx={1} fontSize={tm.F} fontWeight={ATOM_FONT_WEIGHT} {...textThickStroke(col, tm.F)}>
                        {sign}
                      </tspan>
                    </text>
                  </g>
                );
              }
              if (pInfo.kind === 'proton') {
                return (
                  <g className="pointer-events-none">
                    <text
                      x={x - 2}
                      y={y + subCap}
                      textAnchor="middle"
                      fill={col}
                      fontSize={subF}
                      fontWeight={ATOM_FONT_WEIGHT}
                      {...textThickStroke(col, subF)}
                    >
                      p
                      <tspan dy={-9} dx={1} fontSize={tm.F} fontWeight={ATOM_FONT_WEIGHT} {...textThickStroke(col, tm.F)}>
                        +
                      </tspan>
                    </text>
                  </g>
                );
              }
              if (pInfo.kind === 'neutrino' || pInfo.kind === 'antineutrino') {
                return (
                  <g className="pointer-events-none">
                    {pInfo.kind === 'antineutrino' && (
                      <line
                        x1={x - 9}
                        y1={y - 9.5}
                        x2={x + 4}
                        y2={y - 9.5}
                        stroke={col}
                        strokeWidth={baseStroke}
                        strokeLinecap="round"
                      />
                    )}
                    <text
                      x={x - 2}
                      y={y + subCap}
                      textAnchor="middle"
                      fill={col}
                      fontSize={subF}
                      fontWeight={ATOM_FONT_WEIGHT}
                      {...textThickStroke(col, subF)}
                    >
                      ν
                      <tspan dy={4} dx={1} fontSize={tm.F_sub} fontWeight={ATOM_FONT_WEIGHT} {...textThickStroke(col, tm.F_sub)}>
                        e
                      </tspan>
                    </text>
                  </g>
                );
              }
              // neutron (n) / gamma (γ)
              return (
                <text
                  x={x}
                  y={y + subCap}
                  textAnchor="middle"
                  fill={col}
                  fontSize={subF}
                  fontWeight={ATOM_FONT_WEIGHT}
                  {...textThickStroke(col, subF)}
                  className="pointer-events-none"
                >
                  {pInfo.symbol}
                </text>
              );
            })()}

            {/* 折叠超原子缩写 / R-group 标签渲染 (Zero-Masking：超原子零背景白框 + 按成键字符锚定偏移，R-group 使用半透明紫晕) */}
            {atom.atomic_num > 0 && (atom.r_group_label || atom.superatom_label) && (() => {
              const tag = atom.r_group_label || atom.superatom_label || '';
              const isRg = Boolean(atom.r_group_label);
              if (!isRg) {
                return (
                  <g className="pointer-events-none">
                    <text
                      x={x + label.textXOffset}
                      y={y + tm.H_cap / 2}
                      textAnchor="middle"
                      fill="var(--cb-ink)"
                      fontSize={tm.F}
                      fontWeight={ATOM_FONT_WEIGHT}
                      {...textThickStroke('var(--cb-ink)', tm.F)}
                    >
                      {tag}
                    </text>
                  </g>
                );
              }
              const pillW = Math.max(tm.F * 1.7, measureSarasaTextWidth(tag, tm.F) + tm.pad * 2.5);
              const pillH = tm.H_cap + tm.pad * 2;
              const tagCol = '#a855f7';
              return (
                <g className="pointer-events-none">
                  <rect
                    x={x - pillW / 2}
                    y={y - pillH / 2}
                    width={pillW}
                    height={pillH}
                    rx={tm.pad * 1.4}
                    fill="rgba(168, 85, 247, 0.08)"
                    stroke={tagCol}
                    strokeWidth={1.3}
                  />
                  <text
                    x={x}
                    y={y + tm.H_cap / 2}
                    textAnchor="middle"
                    fill={tagCol}
                    fontSize={tm.F}
                    fontWeight={ATOM_FONT_WEIGHT}
                    {...textThickStroke(tagCol, tm.F)}
                  >
                    {tag}
                  </text>
                </g>
              );
            })()}

            {/* 原子-原子映射编号 (:1, :2, ...) */}
            {atom.atom_map_num !== undefined && (
              <text
                x={x + symHalfW + tm.pad}
                y={y - tm.H_cap / 2 - tm.pad * 0.5}
                textAnchor="start"
                fill="#0284c7"
                fontSize={tm.F_sub}
                fontWeight={ATOM_FONT_WEIGHT}
                className="pointer-events-none"
              >
                :{atom.atom_map_num}
              </text>
            )}

            {/* 增强立体化学基团标注 (abs / or1 / and1) */}
            {atom.enhanced_stereo && (
              <text
                x={x - symHalfW - tm.pad}
                y={y + tm.H_cap / 2 + tm.pad * 2}
                textAnchor="middle"
                fill={
                  atom.enhanced_stereo.kind === 'ABS'
                    ? '#10b981'
                    : atom.enhanced_stereo.kind === 'OR'
                      ? '#f59e0b'
                      : '#a855f7'
                }
                fontSize={tm.F_sub}
                fontWeight={ATOM_FONT_WEIGHT}
                fontStyle="italic"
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
              strokeWidth={baseStroke}
            />
            <path
              d={`M ${maxX - tick} ${minY} L ${maxX} ${minY} L ${maxX} ${maxY} L ${maxX - tick} ${maxY}`}
              fill="none"
              stroke="#6366f1"
              strokeWidth={baseStroke}
            />
            <text
              x={maxX + tm.pad}
              y={maxY + tm.pad}
              fill="#6366f1"
              fontSize={tm.F}
              fontWeight={ATOM_FONT_WEIGHT}
              fontStyle="italic"
            >
              {sg.label}
            </text>
          </g>
        );
      })}

      {/* 4.75 IUPAC GR-7 聚合物交叉键方括号（—[—R—]ₙ—，无 * 字符，脚标随设置 n/m/x） */}
      {(() => {
        const gr7 = computePolymerGr7Brackets(graph);
        if (!gr7) return null;
        return (
          <g className="pointer-events-none" data-polymer-gr7="true">
            <path
              d={gr7.leftPath}
              fill="none"
              stroke="var(--cb-bond)"
              strokeWidth={baseStroke}
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
            <path
              d={gr7.rightPath}
              fill="none"
              stroke="var(--cb-bond)"
              strokeWidth={baseStroke}
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
            <text
              x={gr7.degX.toFixed(2)}
              y={gr7.degY.toFixed(2)}
              textAnchor="start"
              fill="var(--cb-bond)"
              fontSize={tm.F}
              fontStyle="italic"
              fontWeight={ATOM_FONT_WEIGHT}
              {...textThickStroke('var(--cb-bond)', tm.F)}
            >
              {storePolymerDegreeSymbol}
            </text>
          </g>
        );
      })()}

      {/* 4.8 多原子离子 / 中间体 / 过渡态紧贴 SVG 方括号（2px var(--cb-bond) + 右上角外侧总电荷/‡） */}
      {(() => {
        if (bracketMode === 'none' || graph.atoms.length === 0) return null;
        if (graph.atoms.some((a) => isSubatomicParticleAtom(a))) return null;
        if (isPolymerGraph(graph)) return null;
        const netCharge = graph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
        const totalAtoms =
          graph.atoms.length + graph.atoms.reduce((s, a) => s + Math.max(0, a.implicit_h || 0), 0);
        const isPolyatomicIon = netCharge !== 0 && totalAtoms >= 2;
        const isPolymer = bracketMode === 'polymer';
        const isBracketedSpecies =
          bracketMode === 'intermediate' ||
          bracketMode === 'transition_state' ||
          isPolymer ||
          isPolyatomicIon;
        if (!isBracketedSpecies) return null;

        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        const expand = (px: number, py: number, rx = 0, ry = 0) => {
          if (px - rx < minX) minX = px - rx;
          if (px + rx > maxX) maxX = px + rx;
          if (py - ry < minY) minY = py - ry;
          if (py + ry > maxY) maxY = py + ry;
        };

        for (const a of graph.atoms) {
          const [ax, ay] = a.pos_2d;
          const lbl = labelLayouts.get(a.id);
          if (lbl?.visible) {
            expand(
              ax + (lbl.boxLeft + lbl.boxRight) * 0.5,
              ay + (lbl.boxTop + lbl.boxBottom) * 0.5,
              (lbl.boxRight - lbl.boxLeft) * 0.5,
              (lbl.boxBottom - lbl.boxTop) * 0.5
            );
          } else {
            expand(ax, ay, tm.pad, tm.pad);
          }
          if (showLonePairs) {
            for (const [dx, dy] of lonePairsByAtom.get(a.id) ?? []) {
              expand(dx, dy, tm.lpDotRadius + tm.pad * 0.5, tm.lpDotRadius + tm.pad * 0.5);
            }
          }
          if (showFormalCharges) {
            const cp = badgePlacements.get(`${a.id}:charge`);
            if (cp) expand(cp.x, cp.y, tm.F_sub, tm.F_sub);
          }
          if (showHbdHbaBadges) {
            const hp = badgePlacements.get(`${a.id}:hbdHba`);
            if (hp) expand(hp.x, hp.y, tm.F_sub * 1.4, tm.F_sub * 0.7);
          }
          if (showCipLabels) {
            const cipP = badgePlacements.get(`${a.id}:cip`);
            if (cipP) expand(cipP.x, cipP.y, tm.F_sub * 1.4, tm.F_sub * 0.9);
          }
        }
        if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;

        const padX = dm.bracketPad;
        const padY = dm.bracketPad;
        const bx1 = minX - padX;
        const bx2 = maxX + padX;
        const by1 = minY - padY;
        const by2 = maxY + padY;
        const arm = Math.max(dm.bracketArmMin, Math.min(dm.bracketArmMax, (by2 - by1) * 0.1));

        let chargeLabel = '';
        if (netCharge !== 0) {
          const absQ = Math.abs(Math.round(netCharge));
          const sign = netCharge > 0 ? '+' : '−';
          chargeLabel = absQ === 1 ? sign : `${absQ}${sign}`;
        }
        const topRightLabel =
          bracketMode === 'transition_state'
            ? chargeLabel
              ? `${chargeLabel}‡`
              : '‡'
            : chargeLabel;

        return (
          <g className="pointer-events-none">
            <path
              d={`M ${(bx1 + arm).toFixed(2)} ${by1.toFixed(2)} L ${bx1.toFixed(2)} ${by1.toFixed(2)} L ${bx1.toFixed(2)} ${by2.toFixed(2)} L ${(bx1 + arm).toFixed(2)} ${by2.toFixed(2)}`}
              fill="none"
              stroke="var(--cb-bond)"
              strokeWidth={baseStroke}
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
            <path
              d={`M ${(bx2 - arm).toFixed(2)} ${by1.toFixed(2)} L ${bx2.toFixed(2)} ${by1.toFixed(2)} L ${bx2.toFixed(2)} ${by2.toFixed(2)} L ${(bx2 - arm).toFixed(2)} ${by2.toFixed(2)}`}
              fill="none"
              stroke="var(--cb-bond)"
              strokeWidth={baseStroke}
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
            {topRightLabel && (
              <text
                x={(bx2 + tm.pad).toFixed(2)}
                y={(by1 + tm.H_cap / 2).toFixed(2)}
                textAnchor="start"
                fill="var(--cb-bond)"
                fontSize={tm.F}
                fontWeight={ATOM_FONT_WEIGHT}
                {...textThickStroke('var(--cb-bond)', tm.F)}
              >
                {topRightLabel}
              </text>
            )}
            {isPolymer && (
              <text
                x={(bx2 + tm.pad).toFixed(2)}
                y={(by2 + tm.F_sub * 0.2).toFixed(2)}
                textAnchor="start"
                fill="var(--cb-bond)"
                fontSize={tm.F}
                fontStyle="italic"
                fontWeight={ATOM_FONT_WEIGHT}
                {...textThickStroke('var(--cb-bond)', tm.F)}
              >
                n
              </text>
            )}
          </g>
        );
      })()}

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

function areMoleculeSvgPropsEqual(prev: MoleculeSvgProps, next: MoleculeSvgProps): boolean {
  if (
    prev.graph !== next.graph ||
    prev.hydrogenDisplayMode !== next.hydrogenDisplayMode ||
    prev.customAtomDisplay !== next.customAtomDisplay ||
    prev.renderScale !== next.renderScale ||
    prev.bondStrokeWidth !== next.bondStrokeWidth ||
    prev.typographyScale !== next.typographyScale ||
    prev.isNuclearContext !== next.isNuclearContext ||
    prev.bracketMode !== next.bracketMode ||
    prev.showLonePairs !== next.showLonePairs ||
    prev.showFormalCharges !== next.showFormalCharges ||
    prev.showDelocalizedPi !== next.showDelocalizedPi ||
    prev.aromaticityDisplayStyle !== next.aromaticityDisplayStyle ||
    prev.show2dFmoOverlay !== next.show2dFmoOverlay ||
    prev.linearDelocStyle !== next.linearDelocStyle ||
    prev.showGasteigerHeatmap !== next.showGasteigerHeatmap ||
    prev.heatmapMode !== next.heatmapMode ||
    prev.showHbdHbaBadges !== next.showHbdHbaBadges ||
    prev.showAtomIds !== next.showAtomIds ||
    prev.showCipLabels !== next.showCipLabels ||
    prev.hoveredAtomId !== next.hoveredAtomId ||
    prev.hoveredBondId !== next.hoveredBondId ||
    prev.interactive !== next.interactive ||
    prev.cipAtoms !== next.cipAtoms ||
    prev.cipBonds !== next.cipBonds ||
    prev.draftArrows !== next.draftArrows
  ) {
    return false;
  }
  const pa = prev.highlightedAtomIds;
  const pb = next.highlightedAtomIds;
  if (pa !== pb) {
    if (!pa || !pb || pa.length !== pb.length) return false;
    for (let i = 0; i < pa.length; i++) {
      if (pa[i] !== pb[i]) return false;
    }
  }
  return true;
}

export const MoleculeSvg = React.memo(MoleculeSvgInner, areMoleculeSvgPropsEqual);
