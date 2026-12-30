/**
 * Focused workspace slice: fast, non-rearranging canvas card refresh (`refreshAllCanvasCards`).
 *
 * v1.5.2 fixes:
 * 1. Never calls `applyAutoLayoutToNodes` during refresh (users have a dedicated layout button).
 * 2. Skips OCL Worker 2D round-trips when existing 2D coordinates are already healthy (`hasHealthy2DCoords`).
 * 3. Runs a single naming pass (`resolveStructureName`) instead of double-computing offline IUPAC names.
 * 4. Preserves existing `sdf_3d` and optimization cache fingerprints when topology is unchanged.
 */
import type { CanvasDocument, CanvasNode, ChemGraph, ReactionEdge } from '../../kernel/types';
import { computeSummary, isPolymerGraph } from '../../kernel/localKernel';
import {
  sanitizeNodeSpinLabel,
  stripFormulaSuffixFromTitle,
} from '../../kernel/physicalStateEngine';
import {
  formatNuclideLabel,
  getNuclideEnglishName,
  resolveSubatomicParticleInfo,
} from '../../kernel/nuclearChemEngine';
import {
  generateSystematicNameOffline,
  translateIupacEnToZh,
} from '../../kernel/iupacEngine';

export interface RefreshCardsDeps {
  getDoc: () => CanvasDocument;
  getHeatmapMode: () => string;
  getAutoOptimizeOnCanvasUpdate: () => boolean;
  setState: (patch: Record<string, unknown> | ((s: any) => Record<string, unknown>)) => void;
  setHeatmapMode: (mode: any) => void;
  refreshActive3D: () => Promise<void>;
  enqueueNodesForOptimization: (ids: string[], opts: { kind: 'optimize'; force: boolean }) => Promise<void>;
  recomputeCanvasDag: (doc: CanvasDocument) => Promise<CanvasDocument>;
  scheduleNodeNameEnrichment: (id: string, title: string, graph: ChemGraph) => void;
  analyzeGraphLocal: (g: ChemGraph, autoFill: boolean) => { graph: ChemGraph };
  cloneGraph: (g: ChemGraph) => ChemGraph;
  graphToSmilesWorker: (g: ChemGraph) => Promise<string>;
  smilesTo2DMolfileWorker: (smi: string) => Promise<string>;
  parseMolfileV2000: (mol: string, id: string) => Promise<[unknown, ChemGraph]>;
  clean2DGraphWorker: (g: ChemGraph) => Promise<Record<number, [number, number]>>;
  applyCageLayoutToGraph: (g: ChemGraph) => void;
  hasSpecialCoordinationLayer: (g: ChemGraph) => boolean;
  resolveStructureName: (
    g: ChemGraph,
    opts: { allowOnline: boolean }
  ) => Promise<{
    nameZh: string;
    nameEn?: string;
    commonNameZh?: string;
    commonNameEn?: string;
    inchikey?: string;
    source?: string;
  }>;
  isDatabaseRegistryId: (title: string) => boolean;
  looksLikeRawSmilesOrFormula: (title: string) => boolean;
  formatDistinctCommonName: (raw: string | undefined, title: string, iupacEn?: string) => string | undefined;
  clearNodeCaches: (nodeId: string) => void;
}

/**
 * Returns `true` when existing 2D coordinates are finite, non-collapsed, and reasonably proportioned,
 * allowing refresh to stay on the fast synchronous WASM path instead of queuing OCL Worker rebuilds.
 */
export function hasHealthy2DCoords(graph: ChemGraph): boolean {
  const heavy = graph.atoms.filter((a) => a.atomic_num > 1);
  if (heavy.length === 0) return true;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const a of heavy) {
    const p = a.pos_2d;
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return false;
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  if (heavy.length === 1) return true;
  if (maxX - minX <= 1 && maxY - minY <= 1) return false;
  if (heavy.length <= 60) {
    for (let i = 0; i < heavy.length; i++) {
      const p1 = heavy[i].pos_2d;
      for (let j = i + 1; j < heavy.length; j++) {
        const p2 = heavy[j].pos_2d;
        if (Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) < 12) return false;
      }
    }
  }
  const byId = new Map(graph.atoms.map((a) => [a.id, a]));
  let minBl = Infinity;
  let maxBl = 0;
  for (const b of graph.bonds) {
    if (b.bond_style === 'Dashed' || b.bond_style === 'Dative') continue;
    const a1 = byId.get(b.from);
    const a2 = byId.get(b.to);
    if (!a1 || !a2 || a1.atomic_num <= 1 || a2.atomic_num <= 1) continue;
    const d = Math.hypot(a2.pos_2d[0] - a1.pos_2d[0], a2.pos_2d[1] - a1.pos_2d[1]);
    if (d < 1e-3) return false;
    if (d < minBl) minBl = d;
    if (d > maxBl) maxBl = d;
  }
  if (maxBl > 0 && maxBl / Math.max(1e-3, minBl) > 1.8) return false;
  // Also reject visibly skewed 3–8 membered rings so Refresh automatically snaps legacy distorted cards
  if (heavy.length <= 64) {
    const heavyIds = new Set(heavy.map((a) => a.id));
    const adj = new Map<number, number[]>();
    const edgeSet = new Set<string>();
    const ek = (u: number, v: number) => (u < v ? `${u},${v}` : `${v},${u}`);
    for (const a of heavy) adj.set(a.id, []);
    for (const b of graph.bonds) {
      if (b.bond_style === 'Dashed' || b.bond_style === 'Dative') continue;
      if (heavyIds.has(b.from) && heavyIds.has(b.to)) {
        adj.get(b.from)!.push(b.to);
        adj.get(b.to)!.push(b.from);
        edgeSet.add(ek(b.from, b.to));
      }
    }
    const seenRings = new Set<string>();
    const dfs = (start: number, cur: number, pathIds: number[], vis: Set<number>): boolean => {
      const len = pathIds.length;
      if (len > 8) return true;
      for (const nb of adj.get(cur) ?? []) {
        if (nb === start && len >= 3) {
          let chord = false;
          for (let i = 0; i < len && !chord; i++) {
            for (let j = i + 2; j < len; j++) {
              if (i === 0 && j === len - 1) continue;
              if (edgeSet.has(ek(pathIds[i], pathIds[j]))) chord = true;
            }
          }
          if (!chord) {
            const key = [...pathIds].sort((x, y) => x - y).join(',');
            if (!seenRings.has(key)) {
              seenRings.add(key);
              const pts = pathIds.map((id) => byId.get(id)!.pos_2d);
              let minL = Infinity, maxL = 0, rMin = Infinity, rMax = 0;
              const rcx = pts.reduce((s, p) => s + p[0], 0) / len;
              const rcy = pts.reduce((s, p) => s + p[1], 0) / len;
              const idealDeg = ((len - 2) * 180) / len;
              for (let i = 0; i < len; i++) {
                const pPrev = pts[(i - 1 + len) % len];
                const pCur = pts[i];
                const pNext = pts[(i + 1) % len];
                const d = Math.hypot(pNext[0] - pCur[0], pNext[1] - pCur[1]);
                if (d < minL) minL = d;
                if (d > maxL) maxL = d;
                const rad = Math.hypot(pCur[0] - rcx, pCur[1] - rcy);
                if (rad < rMin) rMin = rad;
                if (rad > rMax) rMax = rad;
                const v1x = pPrev[0] - pCur[0], v1y = pPrev[1] - pCur[1];
                const v2x = pNext[0] - pCur[0], v2y = pNext[1] - pCur[1];
                const dot = (v1x * v2x + v1y * v2y) / Math.max(1e-6, Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y));
                const deg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
                if (Math.abs(deg - idealDeg) > 4.0) return false;
              }
              if (maxL / Math.max(1e-3, minL) > 1.05 || rMax / Math.max(1e-3, rMin) > 1.05) return false;
            }
          }
        } else if (nb > start && !vis.has(nb) && len < 8) {
          vis.add(nb);
          pathIds.push(nb);
          if (!dfs(start, nb, pathIds, vis)) return false;
          pathIds.pop();
          vis.delete(nb);
        }
      }
      return true;
    };
    for (const a of heavy) {
      if ((adj.get(a.id)?.length ?? 0) >= 2 && !dfs(a.id, a.id, [a.id], new Set([a.id]))) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Lightweight topology signature used to preserve valid `sdf_3d` conformers and avoid
 * unnecessary 3D/xTB re-optimization when a card's molecular graph did not change.
 */
export function computeLightweightTopoSig(graph: ChemGraph): string {
  const zs = graph.atoms
    .map((a) => `${a.atomic_num}:${a.formal_charge}:${a.isotope ?? 0}`)
    .sort()
    .join(',');
  const bs = graph.bonds
    .map((b) => `${b.order}:${b.stereo}:${b.bond_style ?? ''}`)
    .sort()
    .join(',');
  return `${graph.atoms.length}|${graph.bonds.length}|${zs}|${bs}`;
}

export async function executeRefreshAllCanvasCards(deps: RefreshCardsDeps): Promise<void> {
  const doc = deps.getDoc();
  const heatmapMode = deps.getHeatmapMode();
  if (doc.nodes.length === 0) {
    deps.setState({ statusMessage: '当前画布为空，无需刷新' });
    return;
  }

  const nodesToEnrichOnline: Array<{ id: string; title: string; graph: ChemGraph }> = [];
  const changedNodeIds: string[] = [];

  const refreshedNodes: CanvasNode[] = await Promise.all(
    doc.nodes.map(async (node) => {
      const nextRev = (node.graph.revision ?? 1) + 1;
      if (node.graph.atoms.length === 0) {
        return {
          ...node,
          spin_label: sanitizeNodeSpinLabel(node.spin_label),
        };
      }

      const prevTopoSig = computeLightweightTopoSig(node.graph);
      const prevSdf3d = node.graph.sdf_3d;

      const isNuclearParticleNode = node.graph.atoms.some((a) => a.atomic_num <= 0);
      const hasIsotopeLabel = node.graph.atoms.some((a) => a.isotope != null && a.isotope > 0);
      const isPureNuclideOrParticle =
        isNuclearParticleNode ||
        (node.graph.atoms.length === 1 && hasIsotopeLabel);

      const origFormula = computeSummary(node.graph).formula;
      const hasSpecialDrawingFeatures =
        isNuclearParticleNode ||
        hasIsotopeLabel ||
        node.graph.atoms.some((a) => Boolean(a.superatom_label) || Boolean(a.r_group_label)) ||
        node.graph.bonds.some(
          (b) =>
            b.bond_style === 'Dashed' ||
            b.bond_style === 'Dative' ||
            Boolean(b.query_type)
        ) ||
        deps.hasSpecialCoordinationLayer(node.graph);

      const healthyCoords = hasHealthy2DCoords(node.graph);
      let rebuiltGraph: ChemGraph | null = null;
      if (!hasSpecialDrawingFeatures && !healthyCoords) {
        try {
          const smi = await deps.graphToSmilesWorker(node.graph);
          if (smi && smi.trim()) {
            const mol2d = await deps.smilesTo2DMolfileWorker(smi);
            const [, parsed] = await deps.parseMolfileV2000(mol2d, node.graph.id);
            if (parsed.atoms.length > 0) {
              const analyzed = deps.analyzeGraphLocal(parsed, true).graph;
              if (computeSummary(analyzed).formula === origFormula) {
                rebuiltGraph = analyzed;
              }
            }
          }
        } catch {
          // 回退至局部重算
        }
      }

      let analyzedGraph: ChemGraph;
      if (rebuiltGraph) {
        analyzedGraph = rebuiltGraph;
      } else {
        const cloned = deps.cloneGraph(node.graph);
        try {
          analyzedGraph = deps.analyzeGraphLocal(cloned, false).graph;
        } catch {
          analyzedGraph = cloned;
        }
        if (!hasSpecialDrawingFeatures && !healthyCoords && analyzedGraph.atoms.length >= 2) {
          try {
            const cleaned = await deps.clean2DGraphWorker(analyzedGraph);
            analyzedGraph.atoms.forEach((a) => {
              if (cleaned[a.id]) a.pos_2d = cleaned[a.id];
            });
          } catch {
            // 保留当前 2D 坐标
          }
        }
      }
      analyzedGraph.id = node.graph.id;
      analyzedGraph.revision = nextRev;

      const nextTopoSig = computeLightweightTopoSig(analyzedGraph);
      const topoUnchanged = nextTopoSig === prevTopoSig;
      if (topoUnchanged && prevSdf3d) {
        analyzedGraph.sdf_3d = prevSdf3d;
      } else {
        analyzedGraph.sdf_3d = undefined;
        deps.clearNodeCaches(node.id);
        if (!isPureNuclideOrParticle) changedNodeIds.push(node.id);
      }

      analyzedGraph.overlays = {
        ...analyzedGraph.overlays,
        fukui_nucleophilic: null,
        fukui_electrophilic: null,
      };
      deps.applyCageLayoutToGraph(analyzedGraph);

      if (isPureNuclideOrParticle) {
        analyzedGraph.atoms = analyzedGraph.atoms.map((a) => {
          if (a.atomic_num <= 0) {
            const pInfo = resolveSubatomicParticleInfo(a, a.formal_charge, node.title);
            return {
              ...a,
              formal_charge: pInfo.formalCharge,
              implicit_h: 0,
              lone_pairs: 0,
              radical_electrons: 0,
              r_group_label: pInfo.symbol,
            };
          }
          return {
            ...a,
            implicit_h: 0,
            lone_pairs: 0,
            radical_electrons: 0,
          };
        });
        analyzedGraph.overlays = {
          ...analyzedGraph.overlays,
          diagnostics: [],
          hbd_atoms: [],
          hba_atoms: [],
          partial_charges: analyzedGraph.atoms.map(() => 0),
        };
        let repairedTitle = node.title;
        let repairedEn = node.iupac_en;
        if (isNuclearParticleNode && analyzedGraph.atoms.length === 1) {
          const pInfo = resolveSubatomicParticleInfo(
            analyzedGraph.atoms[0],
            analyzedGraph.atoms[0].formal_charge,
            node.title
          );
          repairedTitle = pInfo.nameZh;
          repairedEn = pInfo.nameEn;
        } else if (analyzedGraph.atoms.length === 1 && hasIsotopeLabel) {
          const a0 = analyzedGraph.atoms[0];
          repairedTitle = formatNuclideLabel(a0.atomic_num, a0.isotope!);
          repairedEn = getNuclideEnglishName(a0.atomic_num, a0.isotope!);
        }
        return {
          ...node,
          title: repairedTitle,
          iupac_en: repairedEn,
          spin_label: sanitizeNodeSpinLabel(node.spin_label),
          graph: analyzedGraph,
        };
      }

      // Single-pass naming: prefer resolveStructureName; fall back to offline IUPAC only if missing.
      const baseTitle = stripFormulaSuffixFromTitle(node.title) || node.title;
      const isGenericOrRegistry =
        deps.isDatabaseRegistryId(baseTitle) ||
        deps.looksLikeRawSmilesOrFormula(baseTitle) ||
        !baseTitle.trim() ||
        /^(?:未命名|新分子|未知|产物|副产物|推荐产物|预测产物|预测碎片|推演产物)/.test(
          baseTitle.trim()
        ) ||
        /(?:前体|砌块|底物|可溶盐副产物|主产物|副产物|环加成产物|加成产物|取代产物|消除产物|氧化产物|还原产物|水解产物|缩合产物|偶联产物|脱羧产物|重排产物|热解产物|分解产物|产物)$/.test(
          baseTitle.trim()
        );
      const hasZhTitle = /[\u4e00-\u9fff]/.test(baseTitle) && !isGenericOrRegistry;
      let nextTitle = isGenericOrRegistry ? origFormula : baseTitle;
      if (!hasZhTitle && baseTitle.trim() && !isGenericOrRegistry) {
        const translatedBase = translateIupacEnToZh(baseTitle);
        if (/[\u4e00-\u9fff]/.test(translatedBase)) {
          nextTitle = translatedBase;
        }
      }
      let nextIupacEn = node.iupac_en;
      let nextCommon = node.common_name;
      let nextInchiKey = node.inchikey;
      let offlineSource: string | undefined;

      const isPolyRefresh =
        node.structure_kind === 'polymer' || isPolymerGraph(analyzedGraph);
      if (isPolyRefresh) {
        if (node.title.trim()) nextTitle = node.title.trim();
      } else try {
        const offlineHit = await deps.resolveStructureName(analyzedGraph, { allowOnline: false });
        offlineSource = offlineHit.source;
        const hitValid =
          Boolean(offlineHit.nameZh) &&
          offlineHit.nameEn !== 'inorganic species' &&
          offlineHit.nameEn !== 'Empty' &&
          !deps.isDatabaseRegistryId(offlineHit.nameZh);
        if (
          hitValid &&
          (offlineHit.source === 'user-override' ||
            offlineHit.source === 'kb-tier0' ||
            offlineHit.source === 'kb-sqlite' ||
            isGenericOrRegistry ||
            !hasZhTitle)
        ) {
          nextTitle = offlineHit.nameZh;
        }
        if (
          offlineHit.nameEn &&
          offlineHit.nameEn !== 'Empty' &&
          offlineHit.nameEn !== 'inorganic species' &&
          offlineHit.nameEn !== origFormula
        ) {
          nextIupacEn = offlineHit.nameEn;
        }
        if (!nextIupacEn || isGenericOrRegistry || !/[\u4e00-\u9fff]/.test(nextTitle)) {
          const sysOffline = generateSystematicNameOffline(analyzedGraph);
          if (
            (!nextIupacEn || nextIupacEn === origFormula) &&
            sysOffline.nameEn &&
            sysOffline.nameEn !== 'Empty' &&
            sysOffline.nameEn !== 'inorganic species' &&
            sysOffline.nameEn !== origFormula
          ) {
            nextIupacEn = sysOffline.nameEn;
          }
          if (
            (isGenericOrRegistry || !/[\u4e00-\u9fff]/.test(nextTitle)) &&
            sysOffline.nameZh &&
            /[\u4e00-\u9fff]/.test(sysOffline.nameZh)
          ) {
            nextTitle = sysOffline.nameZh;
          }
        }
        nextCommon =
          deps.formatDistinctCommonName(
            offlineHit.commonNameZh || offlineHit.commonNameEn,
            nextTitle,
            nextIupacEn
          ) || deps.formatDistinctCommonName(node.common_name, nextTitle, nextIupacEn);
        nextInchiKey = offlineHit.inchikey || node.inchikey;
      } catch {
        // 保留回退标题
      }

      const stillNeedsOnline =
        deps.isDatabaseRegistryId(nextTitle) ||
        deps.looksLikeRawSmilesOrFormula(nextTitle) ||
        !/[\u4e00-\u9fff]/.test(nextTitle) ||
        (offlineSource !== 'user-override' &&
          offlineSource !== 'kb-tier0' &&
          offlineSource !== 'kb-sqlite');
      if (stillNeedsOnline) {
        nodesToEnrichOnline.push({ id: node.id, title: nextTitle, graph: analyzedGraph });
      }

      return {
        ...node,
        title: nextTitle,
        iupac_en: nextIupacEn,
        common_name: nextCommon,
        inchikey: nextInchiKey,
        spin_label: sanitizeNodeSpinLabel(node.spin_label),
        graph: analyzedGraph,
      };
    })
  );

  // Deduplicate identical sandbox reaction groups while preserving every remaining card's (x, y)
  const nodeById = new Map(refreshedNodes.map((n) => [n.id, n]));
  const isSbEdge = (e: ReactionEdge) =>
    e.id.startsWith('sb-edge-') || e.id.startsWith('sb-casc-edge-');
  const isSbNodeId = (id: string) =>
    id.startsWith('sb-node-') || id.startsWith('sb-casc-');
  const sbEdges = doc.edges.filter(isSbEdge);
  const visitedSb = new Set<string>();
  const dupDropEdgeIds = new Set<string>();
  const dupDropNodeIds = new Set<string>();
  const components: Array<{
    edges: ReactionEdge[];
    genNodeIds: Set<string>;
    signature: string;
  }> = [];

  for (const seed of sbEdges) {
    if (visitedSb.has(seed.id)) continue;
    const compEdges: ReactionEdge[] = [];
    const genNodeIds = new Set<string>();
    const queue: ReactionEdge[] = [seed];
    visitedSb.add(seed.id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      compEdges.push(cur);
      const touchedGen = [
        ...cur.reactants.map((r) => r.node_id),
        ...cur.products.map((p) => p.node_id),
        ...(cur.catalysts ?? []).map((c) => c.node_id),
      ].filter(isSbNodeId);
      for (const gid of touchedGen) genNodeIds.add(gid);
      for (const other of sbEdges) {
        if (visitedSb.has(other.id)) continue;
        const otherIds = [
          ...other.reactants.map((r) => r.node_id),
          ...other.products.map((p) => p.node_id),
          ...(other.catalysts ?? []).map((c) => c.node_id),
        ];
        if (otherIds.some((id) => genNodeIds.has(id))) {
          visitedSb.add(other.id);
          queue.push(other);
        }
      }
    }
    const extInputs = Array.from(
      new Set(
        compEdges.flatMap((e) =>
          [...e.reactants.map((r) => r.node_id), ...(e.catalysts ?? []).map((c) => c.node_id)].filter(
            (id) => !genNodeIds.has(id)
          )
        )
      )
    ).sort();
    const edgeSigs = compEdges
      .map((e) => {
        const prodFormulas = e.products
          .map((p) => {
            const g = nodeById.get(p.node_id)?.graph;
            return g ? computeSummary(g).formula : p.node_id;
          })
          .sort()
          .join('+');
        return `${e.step_label ?? ''}:${prodFormulas}`;
      })
      .sort();
    components.push({
      edges: compEdges,
      genNodeIds,
      signature: `${extInputs.join(',')}==>${edgeSigs.join('|')}`,
    });
  }

  const seenSig = new Map<string, number>();
  for (let i = components.length - 1; i >= 0; i--) {
    const comp = components[i];
    if (seenSig.has(comp.signature)) {
      const compEdgeIdSet = new Set(comp.edges.map((e) => e.id));
      const usedExternally = doc.edges.some(
        (other) =>
          !compEdgeIdSet.has(other.id) &&
          (other.reactants.some((r) => comp.genNodeIds.has(r.node_id)) ||
            other.products.some((p) => comp.genNodeIds.has(p.node_id)) ||
            (other.catalysts ?? []).some((c) => comp.genNodeIds.has(c.node_id)))
      );
      if (!usedExternally) {
        for (const e of comp.edges) dupDropEdgeIds.add(e.id);
        for (const nid of comp.genNodeIds) dupDropNodeIds.add(nid);
      }
    } else {
      seenSig.set(comp.signature, i);
    }
  }

  const dedupNodes =
    dupDropNodeIds.size > 0
      ? refreshedNodes.filter((n) => !dupDropNodeIds.has(n.id))
      : refreshedNodes;
  const dedupEdges =
    dupDropEdgeIds.size > 0
      ? doc.edges.filter((e) => !dupDropEdgeIds.has(e.id))
      : doc.edges;

  const refreshedDoc: CanvasDocument = {
    ...doc,
    nodes: dedupNodes,
    edges: dedupEdges,
  };
  const recomputed = await deps.recomputeCanvasDag(refreshedDoc);
  deps.setState((s: any) => ({
    doc: recomputed,
    expandedIntermediateShifts: {},
    lastSandboxReport: s.lastSandboxReport ? { ...s.lastSandboxReport, isStale: false } : null,
    statusMessage:
      dupDropEdgeIds.size > 0
        ? `已全面刷新全部 ${recomputed.nodes.length} 张物质卡片（保留当前排版），并清理 ${dupDropEdgeIds.size} 条重复推演边`
        : `已全面刷新全部 ${recomputed.nodes.length} 张物质卡片（保留当前排版）`,
  }));
  for (const item of nodesToEnrichOnline) {
    deps.scheduleNodeNameEnrichment(item.id, item.title, item.graph);
  }
  void deps.refreshActive3D();
  if (heatmapMode === 'fukui-nuc' || heatmapMode === 'fukui-elec') {
    deps.setHeatmapMode(heatmapMode);
  } else if (deps.getAutoOptimizeOnCanvasUpdate()) {
    const missingOrChanged = recomputed.nodes
      .filter(
        (n) =>
          n.graph.atoms.length > 0 &&
          (!n.graph.sdf_3d || changedNodeIds.includes(n.id))
      )
      .map((n) => n.id);
    if (missingOrChanged.length > 0) {
      void deps.enqueueNodesForOptimization(missingOrChanged, { kind: 'optimize', force: false });
    }
  }
}
