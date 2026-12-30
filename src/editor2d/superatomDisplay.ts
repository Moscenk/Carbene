/**
 * IUPAC 2008 GR-2.3 超原子缩写 2D 显示层适配器（纯视图转换，绝不修改底层 ChemGraph）。
 * 严格委托纯 Rust `chem-core::pub_tools::detect_contractible_groups_v2`（WASM 单一事实来源）。
 */
import {
  detectContractibleGroupsV2WasmSync,
  type WasmSuperatomContractOptions,
  type WasmSuperatomContractReport,
} from '../kernel/chemCoreWasm';
import { isSubatomicParticleAtom } from '../kernel/localKernel';
import type { AtomNode, BondEdge, ChemGraph } from '../kernel/types';

export type SuperatomCategoryKey =
  | 'alkyl'
  | 'aryl'
  | 'carbene_nhc'
  | 'leaving'
  | 'alkoxy_acyl'
  | 'protecting'
  | 'functional';

export const SUPERATOM_CATEGORY_META: Record<SuperatomCategoryKey, { zh: string; en: string }> = {
  alkyl: { zh: '烷基', en: 'Alkyl' },
  aryl: { zh: '芳基 / 偶联 / 金属有机', en: 'Aryl / Coupling / Organometallic' },
  carbene_nhc: { zh: '卡宾 NHC 大位阻', en: 'Carbene / NHC Bulky' },
  leaving: { zh: '离去基', en: 'Leaving Groups' },
  alkoxy_acyl: { zh: '烷氧基 / 酯 / 酰基', en: 'Alkoxy / Acyl / Ester' },
  protecting: { zh: '保护基', en: 'Protecting Groups' },
  functional: { zh: '高频官能团', en: 'Functional Groups' },
};

export const SUPERATOM_CATEGORY_ORDER: ReadonlyArray<SuperatomCategoryKey> = [
  'alkyl',
  'aryl',
  'carbene_nhc',
  'leaving',
  'alkoxy_acyl',
  'protecting',
  'functional',
];

export interface SuperatomCatalogItem {
  abbr: string;
  label: string;
  leftLabel: string;
  category: SuperatomCategoryKey;
  tier: 'core' | 'advanced';
  nameZh: string;
  nameEn: string;
  elementCollision?: boolean;
}

export const SUPERATOM_CATALOG: ReadonlyArray<SuperatomCatalogItem> = [
  // === 50 Core (Default shown & enabled) ===
  // Alkyl (6)
  { abbr: 'Me', label: 'Me', leftLabel: 'Me', category: 'alkyl', tier: 'core', nameZh: '甲基', nameEn: 'methyl' },
  { abbr: 'Et', label: 'Et', leftLabel: 'Et', category: 'alkyl', tier: 'core', nameZh: '乙基', nameEn: 'ethyl' },
  { abbr: 'nPr', label: 'n-Pr', leftLabel: 'n-Pr', category: 'alkyl', tier: 'core', nameZh: '正丙基', nameEn: 'n-propyl', elementCollision: true },
  { abbr: 'iPr', label: 'i-Pr', leftLabel: 'i-Pr', category: 'alkyl', tier: 'core', nameZh: '异丙基', nameEn: 'isopropyl', elementCollision: true },
  { abbr: 'tBu', label: 't-Bu', leftLabel: 't-Bu', category: 'alkyl', tier: 'core', nameZh: '叔丁基', nameEn: 'tert-butyl' },
  { abbr: 'Cy', label: 'Cy', leftLabel: 'Cy', category: 'alkyl', tier: 'core', nameZh: '环己基', nameEn: 'cyclohexyl' },
  // Aryl / Coupling / Organometallic (7)
  { abbr: 'Ph', label: 'Ph', leftLabel: 'Ph', category: 'aryl', tier: 'core', nameZh: '苯基', nameEn: 'phenyl' },
  { abbr: 'Bpin', label: 'Bpin', leftLabel: 'Bpin', category: 'aryl', tier: 'core', nameZh: '频哪醇硼酸酯基', nameEn: 'pinacolato boryl' },
  { abbr: 'BOH2', label: 'B(OH)₂', leftLabel: '(HO)₂B', category: 'aryl', tier: 'core', nameZh: '硼酸基', nameEn: 'boronic acid' },
  { abbr: 'C6F5', label: 'C₆F₅', leftLabel: 'F₅C₆', category: 'aryl', tier: 'core', nameZh: '五氟苯基', nameEn: 'pentafluorophenyl' },
  { abbr: 'Cp', label: 'Cp', leftLabel: 'Cp', category: 'aryl', tier: 'core', nameZh: '环戊二烯基', nameEn: 'cyclopentadienyl' },
  { abbr: 'CpStar', label: 'Cp*', leftLabel: 'Cp*', category: 'aryl', tier: 'core', nameZh: '五甲基环戊二烯基', nameEn: 'pentamethylcyclopentadienyl' },
  { abbr: 'Allyl', label: 'Allyl', leftLabel: 'Allyl', category: 'aryl', tier: 'core', nameZh: '烯丙基', nameEn: 'allyl' },
  // Carbene / NHC Bulky (3)
  { abbr: 'Mes', label: 'Mes', leftLabel: 'Mes', category: 'carbene_nhc', tier: 'core', nameZh: '均三甲苯基 (IMes)', nameEn: 'mesityl' },
  { abbr: 'Dipp', label: 'Dipp', leftLabel: 'Dipp', category: 'carbene_nhc', tier: 'core', nameZh: '2,6-二异丙基苯基 (IPr)', nameEn: '2,6-diisopropylphenyl' },
  { abbr: 'Ad', label: 'Ad', leftLabel: 'Ad', category: 'carbene_nhc', tier: 'core', nameZh: '金刚烷基', nameEn: 'adamantyl' },
  // Leaving Groups (6)
  { abbr: 'Ts', label: 'Ts', leftLabel: 'Ts', category: 'leaving', tier: 'core', nameZh: '对甲苯磺酰基', nameEn: 'tosyl', elementCollision: true },
  { abbr: 'OTs', label: 'OTs', leftLabel: 'TsO', category: 'leaving', tier: 'core', nameZh: '对甲苯磺酰氧基', nameEn: 'tosylate', elementCollision: true },
  { abbr: 'Ms', label: 'Ms', leftLabel: 'Ms', category: 'leaving', tier: 'core', nameZh: '甲磺酰基', nameEn: 'mesyl' },
  { abbr: 'OMs', label: 'OMs', leftLabel: 'MsO', category: 'leaving', tier: 'core', nameZh: '甲磺酰氧基', nameEn: 'mesylate' },
  { abbr: 'Tf', label: 'Tf', leftLabel: 'Tf', category: 'leaving', tier: 'core', nameZh: '三氟甲磺酰基', nameEn: 'triflyl' },
  { abbr: 'OTf', label: 'OTf', leftLabel: 'TfO', category: 'leaving', tier: 'core', nameZh: '三氟甲磺酰氧基', nameEn: 'triflate' },
  // Alkoxy / Acyl / Ester (8)
  { abbr: 'OMe', label: 'OMe', leftLabel: 'MeO', category: 'alkoxy_acyl', tier: 'core', nameZh: '甲氧基', nameEn: 'methoxy' },
  { abbr: 'OEt', label: 'OEt', leftLabel: 'EtO', category: 'alkoxy_acyl', tier: 'core', nameZh: '乙氧基', nameEn: 'ethoxy' },
  { abbr: 'OPh', label: 'OPh', leftLabel: 'PhO', category: 'alkoxy_acyl', tier: 'core', nameZh: '苯氧基', nameEn: 'phenoxy' },
  { abbr: 'OCF3', label: 'OCF₃', leftLabel: 'F₃CO', category: 'alkoxy_acyl', tier: 'core', nameZh: '三氟甲氧基', nameEn: 'trifluoromethoxy' },
  { abbr: 'Ac', label: 'Ac', leftLabel: 'Ac', category: 'alkoxy_acyl', tier: 'core', nameZh: '乙酰基', nameEn: 'acetyl', elementCollision: true },
  { abbr: 'OAc', label: 'OAc', leftLabel: 'AcO', category: 'alkoxy_acyl', tier: 'core', nameZh: '乙酰氧基', nameEn: 'acetoxy', elementCollision: true },
  { abbr: 'CO2Me', label: 'CO₂Me', leftLabel: 'MeO₂C', category: 'alkoxy_acyl', tier: 'core', nameZh: '甲氧羰基', nameEn: 'methoxycarbonyl' },
  { abbr: 'CO2tBu', label: 'CO₂t-Bu', leftLabel: 't-BuO₂C', category: 'alkoxy_acyl', tier: 'core', nameZh: '叔丁氧羰基酯', nameEn: 'tert-butoxycarbonyl' },
  // Protecting Groups (12)
  { abbr: 'Bn', label: 'Bn', leftLabel: 'Bn', category: 'protecting', tier: 'core', nameZh: '苄基', nameEn: 'benzyl' },
  { abbr: 'OBn', label: 'OBn', leftLabel: 'BnO', category: 'protecting', tier: 'core', nameZh: '苄氧基', nameEn: 'benzyloxy' },
  { abbr: 'Bz', label: 'Bz', leftLabel: 'Bz', category: 'protecting', tier: 'core', nameZh: '苯甲酰基', nameEn: 'benzoyl' },
  { abbr: 'Boc', label: 'Boc', leftLabel: 'Boc', category: 'protecting', tier: 'core', nameZh: '叔丁氧羰基', nameEn: 'tert-butyloxycarbonyl' },
  { abbr: 'Cbz', label: 'Cbz', leftLabel: 'Cbz', category: 'protecting', tier: 'core', nameZh: '苄氧羰基', nameEn: 'carboxybenzyl' },
  { abbr: 'Fmoc', label: 'Fmoc', leftLabel: 'Fmoc', category: 'protecting', tier: 'core', nameZh: '芴甲氧羰基', nameEn: 'fluorenylmethoxycarbonyl' },
  { abbr: 'TMS', label: 'TMS', leftLabel: 'TMS', category: 'protecting', tier: 'core', nameZh: '三甲基硅基', nameEn: 'trimethylsilyl' },
  { abbr: 'TBS', label: 'TBS', leftLabel: 'TBS', category: 'protecting', tier: 'core', nameZh: '叔丁基二甲基硅基', nameEn: 'tert-butyldimethylsilyl' },
  { abbr: 'TIPS', label: 'TIPS', leftLabel: 'TIPS', category: 'protecting', tier: 'core', nameZh: '三异丙基硅基', nameEn: 'triisopropylsilyl' },
  { abbr: 'TBDPS', label: 'TBDPS', leftLabel: 'TBDPS', category: 'protecting', tier: 'core', nameZh: '叔丁基二苯基硅基', nameEn: 'tert-butyldiphenylsilyl' },
  { abbr: 'PMB', label: 'PMB', leftLabel: 'PMB', category: 'protecting', tier: 'core', nameZh: '对甲氧基苄基', nameEn: 'p-methoxybenzyl' },
  { abbr: 'MOM', label: 'MOM', leftLabel: 'MOM', category: 'protecting', tier: 'core', nameZh: '甲氧基甲基', nameEn: 'methoxymethyl' },
  // Functional Groups (8)
  { abbr: 'CO2H', label: 'CO₂H', leftLabel: 'HO₂C', category: 'functional', tier: 'core', nameZh: '羧基', nameEn: 'carboxyl' },
  { abbr: 'CHO', label: 'CHO', leftLabel: 'OHC', category: 'functional', tier: 'core', nameZh: '醛基', nameEn: 'formyl' },
  { abbr: 'CF3', label: 'CF₃', leftLabel: 'F₃C', category: 'functional', tier: 'core', nameZh: '三氟甲基', nameEn: 'trifluoromethyl' },
  { abbr: 'CN', label: 'CN', leftLabel: 'NC', category: 'functional', tier: 'core', nameZh: '氰基', nameEn: 'cyano' },
  { abbr: 'NO2', label: 'NO₂', leftLabel: 'O₂N', category: 'functional', tier: 'core', nameZh: '硝基', nameEn: 'nitro' },
  { abbr: 'NMe2', label: 'NMe₂', leftLabel: 'Me₂N', category: 'functional', tier: 'core', nameZh: '二甲氨基', nameEn: 'dimethylamino' },
  { abbr: 'N3', label: 'N₃', leftLabel: 'N₃', category: 'functional', tier: 'core', nameZh: '叠氮基', nameEn: 'azido' },
  { abbr: 'SO3H', label: 'SO₃H', leftLabel: 'HO₃S', category: 'functional', tier: 'core', nameZh: '磺酸基', nameEn: 'sulfo' },

  // === 20 Advanced (Behind "More" toggle + keyword search) ===
  { abbr: 'nBu', label: 'n-Bu', leftLabel: 'n-Bu', category: 'alkyl', tier: 'advanced', nameZh: '正丁基', nameEn: 'n-butyl' },
  { abbr: 'iBu', label: 'i-Bu', leftLabel: 'i-Bu', category: 'alkyl', tier: 'advanced', nameZh: '异丁基', nameEn: 'isobutyl' },
  { abbr: 'sBu', label: 's-Bu', leftLabel: 's-Bu', category: 'alkyl', tier: 'advanced', nameZh: '仲丁基', nameEn: 'sec-butyl' },
  { abbr: 'nHex', label: 'n-Hex', leftLabel: 'n-Hex', category: 'alkyl', tier: 'advanced', nameZh: '正己基', nameEn: 'n-hexyl' },
  { abbr: 'Tol', label: 'Tol', leftLabel: 'Tol', category: 'aryl', tier: 'advanced', nameZh: '对甲苯基', nameEn: 'p-tolyl' },
  { abbr: 'Xyl', label: 'Xyl', leftLabel: 'Xyl', category: 'aryl', tier: 'advanced', nameZh: '二甲苯基', nameEn: 'xylyl' },
  { abbr: 'Nap', label: 'Nap', leftLabel: 'Nap', category: 'aryl', tier: 'advanced', nameZh: '萘基（避让 Np）', nameEn: 'naphthyl' },
  { abbr: 'Py', label: 'Py', leftLabel: 'Py', category: 'aryl', tier: 'advanced', nameZh: '吡啶基', nameEn: 'pyridyl' },
  { abbr: 'Vinyl', label: 'Vinyl', leftLabel: 'Vinyl', category: 'aryl', tier: 'advanced', nameZh: '乙烯基', nameEn: 'vinyl' },
  { abbr: 'CO2Et', label: 'CO₂Et', leftLabel: 'EtO₂C', category: 'alkoxy_acyl', tier: 'advanced', nameZh: '乙氧羰基', nameEn: 'ethoxycarbonyl' },
  { abbr: 'OPMB', label: 'OPMB', leftLabel: 'PMBO', category: 'protecting', tier: 'advanced', nameZh: '对甲氧基苄氧基', nameEn: 'p-methoxybenzyloxy' },
  { abbr: 'THP', label: 'THP', leftLabel: 'THP', category: 'protecting', tier: 'advanced', nameZh: '四氢吡喃基', nameEn: 'tetrahydropyranyl' },
  { abbr: 'Piv', label: 'Piv', leftLabel: 'Piv', category: 'protecting', tier: 'advanced', nameZh: '特戊酰基', nameEn: 'pivaloyl' },
  { abbr: 'Tr', label: 'Tr', leftLabel: 'Tr', category: 'protecting', tier: 'advanced', nameZh: '三苯甲基', nameEn: 'trityl' },
  { abbr: 'DMTr', label: 'DMTr', leftLabel: 'DMTr', category: 'protecting', tier: 'advanced', nameZh: '4,4-二甲氧基三苯甲基', nameEn: 'dimethoxytrityl' },
  { abbr: 'SEM', label: 'SEM', leftLabel: 'SEM', category: 'protecting', tier: 'advanced', nameZh: '2-三甲基硅乙氧甲基', nameEn: '2-(trimethylsilyl)ethoxymethyl' },
  { abbr: 'Alloc', label: 'Alloc', leftLabel: 'Alloc', category: 'protecting', tier: 'advanced', nameZh: '烯丙氧羰基', nameEn: 'allyloxycarbonyl' },
  { abbr: 'Phth', label: 'Phth', leftLabel: 'Phth', category: 'functional', tier: 'advanced', nameZh: '邻苯二甲酰亚胺基', nameEn: 'phthalimidoyl' },
  { abbr: 'Ns', label: 'Ns', leftLabel: 'Ns', category: 'functional', tier: 'advanced', nameZh: '硝基苯磺酰基', nameEn: 'nosyl' },
  { abbr: 'TFA', label: 'TFA', leftLabel: 'TFA', category: 'functional', tier: 'advanced', nameZh: '三氟乙酰基', nameEn: 'trifluoroacetyl' },
];

export const DEFAULT_ENABLED_SUPERATOMS: string[] = SUPERATOM_CATALOG.filter(
  (x) => x.tier === 'core'
).map((x) => x.abbr);

export interface SuperatomDisplayOptions {
  enabled: boolean;
  mode: 'smart' | 'aggressive';
  enabledAbbrs?: string[];
  excludeAtomIds?: number[];
  expandAromatic?: boolean;
  expandAll?: boolean;
}

export interface SuperatomDisplayResult {
  graph: ChemGraph;
  contractedCount: number;
  standaloneLabel: string | null;
  suppressedCollisions: string[];
  report: WasmSuperatomContractReport | null;
}

export function detectSuperatomReportForDisplay(
  graph: ChemGraph,
  opts: SuperatomDisplayOptions
): WasmSuperatomContractReport | null {
  if (!opts.enabled || !graph.atoms.length) return null;
  // 若包含亚原子粒子直接跳过
  if (graph.atoms.some((a) => isSubatomicParticleAtom(a))) return null;
  const req: WasmSuperatomContractOptions = {
    mode: opts.mode,
    enabledAbbrs: opts.enabledAbbrs ?? [],
    excludeAtomIds: opts.excludeAtomIds ?? [],
    expandAromatic: Boolean(opts.expandAromatic),
    expandAll: Boolean(opts.expandAll),
  };
  return detectContractibleGroupsV2WasmSync(graph, req);
}

/**
 * 将命中超原子缩写的基团折叠为显示层虚拟超原子节点（不改动原始 ChemGraph）。
 * 支持：
 * - `aggressive` 模式下的独立简单母体整体缩写（如 PhH、PhMe、MeOH）；
 * - 按键向量方向自动左/右翻转标签（右侧 —OMe，左侧 MeO—；右侧 —NO₂，左侧 O₂N—）；
 * - 严格清零虚拟节点上的孤对电子、隐式氢与形式电荷，杜绝脏角标。
 */
export function contractGraphForSuperatomsDisplay(
  graph: ChemGraph,
  opts: SuperatomDisplayOptions
): SuperatomDisplayResult {
  if (!opts.enabled) {
    return {
      graph,
      contractedCount: 0,
      standaloneLabel: null,
      suppressedCollisions: [],
      report: null,
    };
  }
  const rep = detectSuperatomReportForDisplay(graph, opts);
  if (!rep || (rep.hits.length === 0 && !rep.standaloneLabel)) {
    return {
      graph,
      contractedCount: 0,
      standaloneLabel: null,
      suppressedCollisions: rep?.suppressedCollisions ?? [],
      report: rep,
    };
  }

  // 全合并模式下独立简单母体整体缩写（如 PhH / PhMe / MeOH）
  if (rep.standaloneLabel) {
    const cx =
      graph.atoms.reduce((acc, a) => acc + a.pos_2d[0], 0) / Math.max(1, graph.atoms.length);
    const cy =
      graph.atoms.reduce((acc, a) => acc + a.pos_2d[1], 0) / Math.max(1, graph.atoms.length);
    const soloAtom: AtomNode = {
      id: 1,
      atomic_num: 6,
      formal_charge: 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: 0,
      isotope: null,
      pos_2d: [cx, cy],
      pos_3d: null,
      superatom_label: rep.standaloneLabel,
      superatom_canonical: rep.standaloneLabel,
    };
    return {
      graph: {
        ...graph,
        atoms: [soloAtom],
        bonds: [],
        overlays: {
          ...graph.overlays,
          partial_charges: [],
          hbd_atoms: [],
          hba_atoms: [],
          diagnostics: [],
        },
      },
      contractedCount: 1,
      standaloneLabel: rep.standaloneLabel,
      suppressedCollisions: rep.suppressedCollisions,
      report: rep,
    };
  }

  // 计算实际平均键长以保持缩写标签键长协调
  const atomMap = new Map<number, AtomNode>(graph.atoms.map((a) => [a.id, a]));
  let sumBL = 0;
  let cntBL = 0;
  for (const b of graph.bonds) {
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (!a1 || !a2) continue;
    const d = Math.hypot(a2.pos_2d[0] - a1.pos_2d[0], a2.pos_2d[1] - a1.pos_2d[1]);
    if (d > 1e-3 && Number.isFinite(d)) {
      sumBL += d;
      cntBL++;
    }
  }
  const avgBL = cntBL > 0 ? sumBL / cntBL : 46;

  const removedIds = new Set<number>();
  const virtualAtoms: AtomNode[] = [];
  const rootToVirtual = new Map<number, number>();
  const nextIdStart = Math.max(10000, ...graph.atoms.map((a) => a.id)) + 1;

  // 记录需要清理掉的显式 H（连在被折叠原子上的 H）
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }

  // 第一遍先汇总全部被收缩原子（含显式 H），用于识别“两个超原子直接相连”的场景
  rep.hits.forEach((hit) => {
    for (const id of hit.groupAtomIds) {
      removedIds.add(id);
      for (const nb of adj.get(id) ?? []) {
        const na = atomMap.get(nb);
        if (na && na.atomic_num === 1) removedIds.add(nb);
      }
    }
  });

  rep.hits.forEach((hit, idx) => {
    const anchor = atomMap.get(hit.anchorAtomId);
    const root = atomMap.get(hit.rootAtomId);
    if (!anchor || !root) return;
    const dx = root.pos_2d[0] - anchor.pos_2d[0];
    const dy = root.pos_2d[1] - anchor.pos_2d[1];
    const dist = Math.hypot(dx, dy);
    const ux = dist > 1e-3 ? dx / dist : 1;
    const uy = dist > 1e-3 ? dy / dist : 0;
    const anchorAlsoContracted = removedIds.has(hit.anchorAtomId);
    const placed: [number, number] = anchorAlsoContracted
      ? [
          (anchor.pos_2d[0] + root.pos_2d[0]) * 0.5 + ux * Math.max(avgBL, 46) * 0.65,
          (anchor.pos_2d[1] + root.pos_2d[1]) * 0.5 + uy * Math.max(avgBL, 46) * 0.65,
        ]
      : [
          anchor.pos_2d[0] + ux * avgBL,
          anchor.pos_2d[1] + uy * avgBL,
        ];
    // 严格遵守 IUPAC GR-2.3 连接方向：左侧标签翻转（MeO— / O₂N— / TfO—），右侧保持正常（—OMe / —NO₂ / —OTf）
    const label = dx < -4 ? hit.leftLabel : hit.displayLabel;
    const vid = nextIdStart + idx;
    rootToVirtual.set(hit.rootAtomId, vid);
    virtualAtoms.push({
      id: vid,
      atomic_num: 6,
      formal_charge: 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: 0,
      isotope: null,
      pos_2d: placed,
      pos_3d: null,
      superatom_label: label,
      superatom_canonical: hit.displayLabel,
    });
  });

  const keptAtoms = graph.atoms.filter((a) => !removedIds.has(a.id));
  const newBonds: BondEdge[] = [];
  for (const b of graph.bonds) {
    const fRem = removedIds.has(b.from);
    const tRem = removedIds.has(b.to);
    if (!fRem && !tRem) {
      newBonds.push(b);
    } else if (!fRem && tRem) {
      const vid = rootToVirtual.get(b.to);
      if (vid !== undefined) newBonds.push({ ...b, to: vid });
    } else if (fRem && !tRem) {
      const vid = rootToVirtual.get(b.from);
      if (vid !== undefined) newBonds.push({ ...b, from: vid });
    } else if (fRem && tRem) {
      const vFrom = rootToVirtual.get(b.from);
      const vTo = rootToVirtual.get(b.to);
      if (vFrom !== undefined && vTo !== undefined && vFrom !== vTo) {
        newBonds.push({ ...b, from: vFrom, to: vTo });
      }
    }
  }

  return {
    graph: {
      ...graph,
      atoms: [...keptAtoms, ...virtualAtoms],
      bonds: newBonds,
      overlays: {
        ...graph.overlays,
        hbd_atoms: graph.overlays.hbd_atoms.filter((id) => !removedIds.has(id)),
        hba_atoms: graph.overlays.hba_atoms.filter((id) => !removedIds.has(id)),
      },
    },
    contractedCount: rep.hits.length,
    standaloneLabel: null,
    suppressedCollisions: rep.suppressedCollisions,
    report: rep,
  };
}

/**
 * 统一的 2D 显示图管线：**先收缩超原子，再按模式展开氢**（确保 custom 全显式氢模式下
 * `Me`/`OMe`/`Ph` 缩写不被先展开为显式 H 树，并让 `MoleculeSvg` 与 `viewBox` 严格同源零裁切）。
 */
export function prepareDisplayGraphForRendering(
  rawGraph: ChemGraph,
  hMode: import('./geometry').HydrogenDisplayMode,
  customAtomDisplay: import('./geometry').CustomAtomDisplayOptions | undefined,
  superatomOpts: SuperatomDisplayOptions | null,
  expandFn: (
    g: ChemGraph,
    m: import('./geometry').HydrogenDisplayMode,
    c?: import('./geometry').CustomAtomDisplayOptions
  ) => ChemGraph
): { graph: ChemGraph; contracted: SuperatomDisplayResult | null } {
  const contracted = superatomOpts?.enabled
    ? contractGraphForSuperatomsDisplay(rawGraph, superatomOpts)
    : null;
  const baseGraph = contracted ? contracted.graph : rawGraph;
  const graph = expandFn(baseGraph, hMode, customAtomDisplay);
  return { graph, contracted };
}
