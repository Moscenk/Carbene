/**
 * Pure viewport, viewBox fitting, and solvent label helpers extracted from `InfiniteCanvas.tsx`.
 */
import type { AromaticityDisplayStyle } from '../editor2d/aromaticityStyle';
import { computeMoleculeVisualBounds } from '../editor2d/MoleculeSvg';
import {
  expandGraphHydrogensForDisplay,
  type CustomAtomDisplayOptions,
  type HydrogenDisplayMode,
} from '../editor2d/geometry';
import { isSubatomicParticleAtom } from '../kernel/localKernel';
import type { CanvasNode, ChemGraph } from '../kernel/types';

export const CARD_W = 300; // 12U (U = 25px)
export const CARD_H = 250; // 10U (U = 25px)

const GRAPH_VIEWBOX_CACHE = new WeakMap<ChemGraph, Map<string, string>>();

export interface GraphViewBoxPiOpts {
  showDelocalizedPi?: boolean;
  aromaticityDisplayStyle?: AromaticityDisplayStyle;
  showLonePairs?: boolean;
  showFormalCharges?: boolean;
  showHbdHbaBadges?: boolean;
}

export function computeGraphViewBox(
  node: CanvasNode,
  hMode: HydrogenDisplayMode = 'smart',
  customAtomDisplay?: CustomAtomDisplayOptions,
  spacingScale = 1,
  piOpts?: GraphViewBoxPiOpts
): string {
  const g = node.graph;
  const a0 = g.atoms[0];
  const aN = g.atoms[g.atoms.length - 1];
  const key = [
    g.revision ?? 0,
    g.atoms.length,
    g.bonds.length,
    a0 ? `${a0.pos_2d[0].toFixed(1)},${a0.pos_2d[1].toFixed(1)}` : '',
    aN ? `${aN.pos_2d[0].toFixed(1)},${aN.pos_2d[1].toFixed(1)}` : '',
    node.kind ?? '',
    node.structure_kind ?? '',
    hMode,
    customAtomDisplay ? JSON.stringify(customAtomDisplay) : '',
    spacingScale.toFixed(2),
    piOpts?.showDelocalizedPi ? 1 : 0,
    piOpts?.aromaticityDisplayStyle ?? 'original',
    piOpts?.showLonePairs === false ? 0 : 1,
    piOpts?.showFormalCharges === false ? 0 : 1,
    piOpts?.showHbdHbaBadges === false ? 0 : 1,
  ].join('|');
  let bucket = GRAPH_VIEWBOX_CACHE.get(g);
  const hit = bucket?.get(key);
  if (hit) return hit;

  const result = computeGraphViewBoxUncached(node, hMode, customAtomDisplay, spacingScale, piOpts);
  if (!bucket) {
    bucket = new Map();
    GRAPH_VIEWBOX_CACHE.set(g, bucket);
  } else if (bucket.size >= 16) {
    bucket.clear();
  }
  bucket.set(key, result);
  return result;
}

function computeGraphViewBoxUncached(
  node: CanvasNode,
  hMode: HydrogenDisplayMode = 'smart',
  customAtomDisplay?: CustomAtomDisplayOptions,
  spacingScale = 1,
  piOpts?: GraphViewBoxPiOpts
): string {
  const displayGraph = expandGraphHydrogensForDisplay(node.graph, hMode, customAtomDisplay);
  if (displayGraph.atoms.length === 0) return '0 0 300 200';
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const a of displayGraph.atoms) {
    minX = Math.min(minX, a.pos_2d[0]);
    maxX = Math.max(maxX, a.pos_2d[0]);
    minY = Math.min(minY, a.pos_2d[1]);
    maxY = Math.max(maxY, a.pos_2d[1]);
  }
  const hasSubatomic = displayGraph.atoms.some((a) => isSubatomicParticleAtom(a));
  const netCharge = displayGraph.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
  const totalAtoms =
    displayGraph.atoms.length +
    displayGraph.atoms.reduce((s, a) => s + Math.max(0, a.implicit_h || 0), 0);
  const hasBrackets =
    !hasSubatomic &&
    (node.kind === 'intermediate' ||
      node.kind === 'transition_state' ||
      node.structure_kind === 'polymer' ||
      (netCharge !== 0 && totalAtoms >= 2));

  const visBracketMode =
    node.kind === 'transition_state'
      ? 'transition_state'
      : node.kind === 'intermediate'
        ? 'intermediate'
        : node.structure_kind === 'polymer'
          ? 'polymer'
          : 'auto';
  const vBounds = computeMoleculeVisualBounds(node.graph, {
    hydrogenDisplayMode: hMode,
    customAtomDisplay,
    bracketMode: visBracketMode,
    showDelocalizedPi: Boolean(piOpts?.showDelocalizedPi),
    aromaticityDisplayStyle: piOpts?.aromaticityDisplayStyle ?? 'original',
    showLonePairs: piOpts?.showLonePairs ?? true,
    showFormalCharges: piOpts?.showFormalCharges ?? true,
    showHbdHbaBadges: piOpts?.showHbdHbaBadges ?? true,
    typographyScale: spacingScale,
  });
  minX = Math.min(minX, vBounds.minX);
  maxX = Math.max(maxX, vBounds.maxX);
  minY = Math.min(minY, vBounds.minY);
  maxY = Math.max(maxY, vBounds.maxY);

  const pad = hasBrackets ? 40 : 34;
  const rightExtra =
    hasBrackets && (netCharge !== 0 || node.kind === 'transition_state' || node.structure_kind === 'polymer')
      ? 14
      : 0;
  const bottomPad = displayGraph.atoms.length >= 40 ? 22 : piOpts?.showDelocalizedPi ? 12 : 0;
  const contentW = Math.max(120, maxX - minX + pad * 2 + rightExtra);
  const contentH = Math.max(90, maxY - minY + pad * 2 + bottomPad);

  const RATIO = 1.52;
  let w = contentW;
  let h = contentH;
  if (w / h < RATIO) {
    w = h * RATIO;
  } else {
    h = w / RATIO;
  }

  const cx = (minX + maxX) / 2 + rightExtra / 2;
  const cy = (minY + maxY) / 2 + bottomPad / 2;
  return `${(cx - w / 2).toFixed(0)} ${(cy - h / 2).toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}`;
}

const SOLVENT_LABEL_ZH: Record<string, string> = {
  neat: '无溶剂',
  water: '水 H₂O',
  ccl4: '四氯化碳 CCl₄',
  dcm: '二氯甲烷 DCM',
  anhydrous_thf: '无水 THF',
  toluene: '甲苯 Toluene',
  acetonitrile: '乙腈 MeCN',
  dmso: 'DMSO',
  dmf: 'DMF',
  protic_alcohol: '醇相 ROH',
  liquid_nh3: '液氨 NH₃(l)',
};

export function formatSolventLabelZh(solvent: string, reactionTitle?: string): string {
  if (solvent === 'neat' && reactionTitle && /燃烧/.test(reactionTitle)) {
    return '气相 / O₂ 气氛';
  }
  return SOLVENT_LABEL_ZH[solvent] ?? solvent;
}

export function isCombustionOrRadicalTitle(title?: string): boolean {
  return Boolean(title && /燃烧|自由基取代|自由基卤代/.test(title));
}
