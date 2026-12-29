import type { ChemGraph } from '../kernel/types';
import { classifyHuckelRings } from '../kernel/bimolecularCoupling';
import {
  formatPiNotation,
  type AromaticRingVisual,
  type DelocalizedPiAnalysis,
} from '../kernel/delocalizedPi';

export type AromaticityDisplayStyle =
  | 'original'
  | 'kekule'
  | 'robinson'
  | 'thiele'
  | 'clar'
  | 'clar_plus';

export const AROMATICITY_STYLE_ORDER: readonly AromaticityDisplayStyle[] = [
  'original',
  'kekule',
  'robinson',
  'thiele',
  'clar',
  'clar_plus',
] as const;

export const AROMATICITY_STYLE_META: Record<
  AromaticityDisplayStyle,
  { zh: string; en: string; descZh: string; descEn: string }
> = {
  original: {
    zh: '原创',
    en: 'Original',
    descZh: 'Carbene 完整体系：广义 Clar + 非苯外周弧 + 非环/V/锯齿/星型离域弧 + 开壳红点 + 底部汇总 kΠₘⁿ',
    descEn: 'Full Carbene system: generalized Clar, non-benzenoid perimeters, acyclic/V/zigzag/star arcs, open-shell dots, and kΠₘⁿ labels.',
  },
  kekule: {
    zh: 'Kekulé',
    en: 'Kekulé',
    descZh: '仅显示局域交替单/双键，不绘制芳香圆圈、离域弧、迁移箭头与 Πₘⁿ 标注',
    descEn: 'Localized alternating single/double bonds only; hides circles, arcs, migration arrows, and Πₘⁿ labels.',
  },
  robinson: {
    zh: 'Robinson',
    en: 'Robinson',
    descZh: '在每个满足 Hückel 芳香性的环内绘制独立实线内切圆（无迁移箭头与非环离域弧）',
    descEn: 'Draws an independent solid circle inside every Hückel-aromatic ring (no migration arrows or acyclic arcs).',
  },
  thiele: {
    zh: 'Thiele',
    en: 'Thiele',
    descZh: '在每个满足 Hückel 芳香性的环内绘制虚线内切圆（无迁移箭头与非环离域弧）',
    descEn: 'Draws a dashed circle inside every Hückel-aromatic ring (no migration arrows or acyclic arcs).',
  },
  clar: {
    zh: 'Clar',
    en: 'Clar',
    descZh: '严格 Erich Clar (1972) 经典规则：仅对纯碳六元苯系稠环绘制六隅体圆圈与迁移箭头',
    descEn: 'Strict Erich Clar (1972) rule: benzenoid 6-carbon rings and sextet migration arrows only.',
  },
  clar_plus: {
    zh: 'Clar+',
    en: 'Clar+',
    descZh: '学界广义 Clar 规则：Glidewell–Lloyd 非苯/杂环 + 开壳双自由基 Clar（仅环系，不含原创非环弧与 Πₘⁿ）',
    descEn: 'Academic generalized Clar: Glidewell–Lloyd non-benzenoid/heteroaromatics + open-shell diradicals (cyclic systems only; no acyclic arcs or Πₘⁿ).',
  },
};

export interface StyledDelocalizedPiResult {
  analysis: DelocalizedPiAnalysis | null;
  ringDash: boolean;
}

export function isAromaticityStyleValid(v: unknown): v is AromaticityDisplayStyle {
  return typeof v === 'string' && (AROMATICITY_STYLE_ORDER as readonly string[]).includes(v);
}

/**
 * Pure presentation-layer filter mapping the 6-stop aromaticity display slider onto
 * a `DelocalizedPiAnalysis` + ring dash mode without duplicating chemistry code in `src/kernel/`.
 */
export function applyAromaticityDisplayStyle(
  graph: ChemGraph,
  rawDeloc: DelocalizedPiAnalysis | null,
  style: AromaticityDisplayStyle
): StyledDelocalizedPiResult {
  if (style === 'kekule') {
    return { analysis: null, ringDash: false };
  }
  if (style === 'original') {
    return { analysis: rawDeloc, ringDash: false };
  }
  if (!rawDeloc) {
    return { analysis: null, ringDash: false };
  }

  if (style === 'robinson' || style === 'thiele') {
    const huckel = classifyHuckelRings(graph);
    const aromaticRings: AromaticRingVisual[] = [];
    const aromaticBondIds = new Set<number>();
    const clarBondOrderOverrides = new Map<number, 1 | 2>();
    const bondTooltipMap = new Map<number, string>();

    for (const r of huckel) {
      if (r.classification !== 'aromatic') continue;
      if (r.size < 3 || r.size > 8) continue;
      const formula = formatPiNotation(r.size, r.piElectrons);
      const tooltip = `${style === 'thiele' ? 'Thiele 虚线' : 'Robinson 实线'}芳香环 (${formula})`;
      aromaticRings.push({
        atomIds: r.atomIds,
        bondIds: r.bondIds,
        size: r.size,
        piElectrons: r.piElectrons,
        formula,
        tooltip,
      });
      for (const bid of r.bondIds) {
        aromaticBondIds.add(bid);
        clarBondOrderOverrides.set(bid, 1);
        bondTooltipMap.set(bid, tooltip);
      }
    }

    return {
      analysis: {
        aromaticRings,
        aromaticBondIds,
        clarBondOrderOverrides,
        clarMigrationArrows: [],
        openShellClar: null,
        acyclicGroups: [],
        acyclicBondMap: new Map(),
        bondTooltipMap,
        piSystemLabels: [],
      },
      ringDash: style === 'thiele',
    };
  }

  if (style === 'clar_plus') {
    const bondTooltipMap = new Map<number, string>();
    for (const [bid, tip] of rawDeloc.bondTooltipMap.entries()) {
      if (rawDeloc.aromaticBondIds.has(bid)) bondTooltipMap.set(bid, tip);
    }
    return {
      analysis: {
        aromaticRings: rawDeloc.aromaticRings,
        aromaticBondIds: rawDeloc.aromaticBondIds,
        clarBondOrderOverrides: rawDeloc.clarBondOrderOverrides,
        clarMigrationArrows: rawDeloc.clarMigrationArrows,
        openShellClar: rawDeloc.openShellClar ?? null,
        acyclicGroups: [],
        acyclicBondMap: new Map(),
        bondTooltipMap,
        piSystemLabels: [],
      },
      ringDash: false,
    };
  }

  // style === 'clar': strict Erich Clar (1972) — pure 6-carbon benzenoid rings only
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const isPureSixCarbonRing = (ids: number[]) =>
    ids.length === 6 && ids.every((id) => atomMap.get(id)?.atomic_num === 6);

  const aromaticRings = rawDeloc.aromaticRings.filter((r) => isPureSixCarbonRing(r.atomIds));
  const aromaticBondIds = new Set<number>();
  const keptRingAtomIds = new Set<number>();
  for (const r of aromaticRings) {
    for (const bid of r.bondIds) aromaticBondIds.add(bid);
    for (const aid of r.atomIds) keptRingAtomIds.add(aid);
  }
  const clarMigrationArrows = rawDeloc.clarMigrationArrows.filter((m) =>
    m.ringAtomSeq.every((seq) => isPureSixCarbonRing(seq))
  );
  for (const m of clarMigrationArrows) {
    for (const seq of m.ringAtomSeq) {
      for (const aid of seq) keptRingAtomIds.add(aid);
    }
  }

  // Expand connected component strictly through bonds joining 6-C atoms that touch a kept Clar ring
  const clarBondOrderOverrides = new Map<number, 1 | 2>();
  const compAtoms = new Set<number>(keptRingAtomIds);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const b of graph.bonds) {
      const a1 = atomMap.get(b.from);
      const a2 = atomMap.get(b.to);
      if (a1?.atomic_num !== 6 || a2?.atomic_num !== 6) continue;
      if (compAtoms.has(b.from) && !compAtoms.has(b.to) && rawDeloc.clarBondOrderOverrides.has(b.id)) {
        compAtoms.add(b.to);
        expanded = true;
      } else if (compAtoms.has(b.to) && !compAtoms.has(b.from) && rawDeloc.clarBondOrderOverrides.has(b.id)) {
        compAtoms.add(b.from);
        expanded = true;
      }
    }
  }
  const bondTooltipMap = new Map<number, string>();
  for (const b of graph.bonds) {
    if (compAtoms.has(b.from) && compAtoms.has(b.to)) {
      const ov = rawDeloc.clarBondOrderOverrides.get(b.id);
      if (ov !== undefined) clarBondOrderOverrides.set(b.id, ov);
      const tip = rawDeloc.bondTooltipMap.get(b.id);
      if (tip && aromaticBondIds.has(b.id)) bondTooltipMap.set(b.id, tip);
    }
  }

  return {
    analysis: {
      aromaticRings,
      aromaticBondIds,
      clarBondOrderOverrides,
      clarMigrationArrows,
      openShellClar: null,
      acyclicGroups: [],
      acyclicBondMap: new Map(),
      bondTooltipMap,
      piSystemLabels: [],
    },
    ringDash: false,
  };
}
