/**
 * IUPAC 2008 GR-2.3 超原子缩写 2D 显示层适配器（纯视图转换，绝不修改底层 ChemGraph）。
 * 严格委托纯 Rust `chem-core::pub_tools::detect_contractible_groups_v2`（WASM 单一事实来源）。
 */
import {
  detectContractibleGroupsV2WasmSync,
  type WasmSuperatomContractOptions,
  type WasmSuperatomContractReport,
} from '../kernel/chemCoreWasm';
import type { AtomNode, BondEdge, ChemGraph } from '../kernel/types';

export interface SuperatomCatalogItem {
  abbr: string;
  label: string;
  leftLabel: string;
  category: 'alkyl' | 'aryl' | 'protecting' | 'leaving' | 'alkoxy' | 'acyl' | 'haloalkyl' | 'functional';
  elementCollision?: boolean;
}

export const SUPERATOM_CATALOG: ReadonlyArray<SuperatomCatalogItem> = [
  { abbr: 'Me', label: 'Me', leftLabel: 'Me', category: 'alkyl' },
  { abbr: 'Et', label: 'Et', leftLabel: 'Et', category: 'alkyl' },
  { abbr: 'nPr', label: 'n-Pr', leftLabel: 'n-Pr', category: 'alkyl', elementCollision: true },
  { abbr: 'iPr', label: 'i-Pr', leftLabel: 'i-Pr', category: 'alkyl', elementCollision: true },
  { abbr: 'nBu', label: 'n-Bu', leftLabel: 'n-Bu', category: 'alkyl' },
  { abbr: 'iBu', label: 'i-Bu', leftLabel: 'i-Bu', category: 'alkyl' },
  { abbr: 'sBu', label: 's-Bu', leftLabel: 's-Bu', category: 'alkyl' },
  { abbr: 'tBu', label: 't-Bu', leftLabel: 't-Bu', category: 'alkyl' },
  { abbr: 'Ph', label: 'Ph', leftLabel: 'Ph', category: 'aryl' },
  { abbr: 'Bn', label: 'Bn', leftLabel: 'Bn', category: 'protecting' },
  { abbr: 'Bz', label: 'Bz', leftLabel: 'Bz', category: 'protecting' },
  { abbr: 'OPh', label: 'OPh', leftLabel: 'PhO', category: 'alkoxy' },
  { abbr: 'OBn', label: 'OBn', leftLabel: 'BnO', category: 'protecting' },
  { abbr: 'Ac', label: 'Ac', leftLabel: 'Ac', category: 'acyl', elementCollision: true },
  { abbr: 'OAc', label: 'OAc', leftLabel: 'AcO', category: 'protecting', elementCollision: true },
  { abbr: 'Boc', label: 'Boc', leftLabel: 'Boc', category: 'protecting' },
  { abbr: 'Cbz', label: 'Cbz', leftLabel: 'Cbz', category: 'protecting' },
  { abbr: 'Ts', label: 'Ts', leftLabel: 'Ts', category: 'leaving' },
  { abbr: 'Ms', label: 'Ms', leftLabel: 'Ms', category: 'leaving' },
  { abbr: 'Tf', label: 'Tf', leftLabel: 'Tf', category: 'leaving' },
  { abbr: 'OTf', label: 'OTf', leftLabel: 'TfO', category: 'leaving' },
  { abbr: 'OMe', label: 'OMe', leftLabel: 'MeO', category: 'alkoxy' },
  { abbr: 'OEt', label: 'OEt', leftLabel: 'EtO', category: 'alkoxy' },
  { abbr: 'CO2Me', label: 'CO₂Me', leftLabel: 'MeO₂C', category: 'acyl' },
  { abbr: 'CO2Et', label: 'CO₂Et', leftLabel: 'EtO₂C', category: 'acyl' },
  { abbr: 'TMS', label: 'TMS', leftLabel: 'TMS', category: 'protecting' },
  { abbr: 'CF3', label: 'CF₃', leftLabel: 'F₃C', category: 'haloalkyl' },
  { abbr: 'CN', label: 'CN', leftLabel: 'NC', category: 'functional' },
  { abbr: 'NO2', label: 'NO₂', leftLabel: 'O₂N', category: 'functional' },
];

export const DEFAULT_ENABLED_SUPERATOMS: string[] = SUPERATOM_CATALOG.map((x) => x.abbr);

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
  if (graph.atoms.some((a) => a.atomic_num <= 0)) return null;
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
