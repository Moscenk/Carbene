import type { CanvasDocument, CanvasNode } from '../kernel/types';
import { computeSummary, isSubatomicParticleAtom } from '../kernel/localKernel';
import { isEffectiveNuclearEdge } from '../kernel/nuclearChemEngine';

export const CANVAS_GRID_U = 25;
export const CANVAS_CARD_W = 300; // 12U
export const CANVAS_CARD_H = 250; // 10U
export const CANVAS_INT_W = 250;  // 10U
export const CANVAS_INT_H = 200;  // 8U
export const CANVAS_INT_DUAL_GAP = 150; // 6U（双展开中间体之间的净高，居中容纳 8U×4U 反应卡）
export const CANVAS_INT_SINGLE_HALF_H = 100; // 4U
export const CANVAS_INT_DUAL_HALF_H = 275;   // 11U（8U + 6U + 8U = 22U → 半高 11U）
export const CANVAS_INT_SINGLE_BOTTOM_H = 225; // 9U（4U 单卡 + 1U 间距 + 4U 反应卡）
export const CANVAS_HUB_W = 200;      // 8U
export const CANVAS_HUB_HALF_H = 50;  // 2U（居中反应枢纽卡半高）

export type AutoLayoutSpacingPreset = 'compact' | 'standard' | 'relaxed';

// 单一基准箭头伸出段长度 S：compact = 2U (50), standard = 3U (75), relaxed = 4U (100)
// 所有列间距、行间距、通道间距均由 S 与 U=25 精确推导，确保横向伸出段与纵向催化/溶剂通道 1:1 等长
let BASE_STUB_S = 75;
let COL_GAP = 250 + 2 * BASE_STUB_S;             // 10U + 2S: compact 350 / standard 400 / relaxed 450
let EXPANDED_INT_COL_GAP = 350 + 2 * BASE_STUB_S; // 14U + 2S: compact 450 / standard 500 / relaxed 550
const GENERATED_CATALYST_COL_GAP = 750;           // 30U（原位活化前催化剂含左侧 8U 活化胶囊）
let ROW_GAP = BASE_STUB_S;                        // S: 50 / 75 / 100
let LANE_GAP = BASE_STUB_S + CANVAS_GRID_U;       // S + 1U: 75 / 100 / 125
let SIDE_CHANNEL_GAP = BASE_STUB_S;               // S: 50 / 75 / 100

export function setAutoLayoutSpacingScale(preset: AutoLayoutSpacingPreset): void {
  BASE_STUB_S = preset === 'compact' ? 50 : preset === 'relaxed' ? 100 : 75;
  COL_GAP = 250 + 2 * BASE_STUB_S;
  EXPANDED_INT_COL_GAP = 350 + 2 * BASE_STUB_S;
  ROW_GAP = BASE_STUB_S;
  LANE_GAP = BASE_STUB_S + CANVAS_GRID_U;
  SIDE_CHANNEL_GAP = BASE_STUB_S;
}

export function getAutoLayoutMetrics() {
  return {
    gridU: CANVAS_GRID_U,
    stubS: BASE_STUB_S,
    cardW: CANVAS_CARD_W,
    cardH: CANVAS_CARD_H,
    intW: CANVAS_INT_W,
    intH: CANVAS_INT_H,
    intDualGap: CANVAS_INT_DUAL_GAP,
    intSingleHalfH: CANVAS_INT_SINGLE_HALF_H,
    intDualHalfH: CANVAS_INT_DUAL_HALF_H,
    intSingleBottomH: CANVAS_INT_SINGLE_BOTTOM_H,
    hubW: CANVAS_HUB_W,
    hubHalfH: CANVAS_HUB_HALF_H,
    colGap: COL_GAP,
    expandedIntColGap: EXPANDED_INT_COL_GAP,
    rowGap: ROW_GAP,
    laneGap: LANE_GAP,
    sideChannelGap: SIDE_CHANNEL_GAP,
  };
}
const ORIGIN_X = 50; // 2U
const ORIGIN_Y = 50; // 2U

export interface AutoLayoutOptions {
  /** 已在画布上展开中间体的反应边 ID → 中间体列半高（px，单卡 100 / 双卡堆叠 275） */
  expandedEdgeHeights?: Record<string, number>;
}

export interface AutoLayoutResult {
  positions: Record<string, { x: number; y: number }>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/**
 * 面向化学合成路线与多反应物超边（A + B -> C + D）的分层自动排版引擎（Sugiyama / ELK 思路）：
 * 1. 自动拆分为独立连通路线分量（如「单线态卡宾路线」与「三线态卡宾路线」互不干扰、上下分层）；
 * 2. 在每个分量内按最长拓扑深度分配列（Column / Layer），同一步的共反应物自动对齐到同一列；
 * 3. 在每一列内按上游质心（barycenter）排序并保持同反应边共反应物紧邻，确保 "+" 徽标与汇合箭头零交叉、零卡片重叠。
 */
const SMALL_BYPRODUCT_FORMULAS = new Set([
  'H2O', 'H2', 'O2', 'N2', 'CO2', 'CO', 'NH3', 'HCl', 'HBr', 'HI', 'HF',
  'H2S', 'SO2', 'NO', 'NO2', 'N2O', 'CH4', 'HCN', 'HN3',
]);

const SIMPLE_INORGANIC_SALT_FORMULAS = new Set([
  'NaCl', 'NaBr', 'NaI', 'NaF', 'KCl', 'KBr', 'KI', 'KF',
  'LiCl', 'LiBr', 'LiI', 'MgCl2', 'MgBr2', 'CaCl2',
  'Na2SO4', 'K2SO4', 'Na2CO3', 'K2CO3', 'NaHCO3', 'KHCO3',
  'NH4Cl', 'NH4Br', 'NH4I', 'NaOAc', 'KOAc',
]);

const PURE_INORGANIC_CARBON_FORMULAS = new Set([
  'CO2', 'CO', 'CO3', 'HCO3', 'Na2CO3', 'K2CO3', 'NaHCO3', 'KHCO3', 'CaCO3',
  'MgCO3', 'BaCO3', 'H2CO3', 'HCN', 'NaCN', 'KCN', 'CN',
]);

/**
 * 统一评估化学/核反应中物种的“主产物/主底物权重”（分值越大越靠上排布，确保主产物在上、副产物在下）。
 */
export function scoreProductMainness(
  node: CanvasNode | undefined,
  isNuclearEdge: boolean,
  hasOutgoingEdge = false
): number {
  if (!node) return 0;
  const atoms = node.graph.atoms;
  if (atoms.length === 0) return 0;
  const summary = computeSummary(node.graph);
  const formula = (summary.formula || '').trim();

  if (isNuclearEdge) {
    // 亚原子粒子（e⁻, e⁺, n, p⁺, γ, νₑ, ν̄ₑ）永远排在最下方
    if (atoms.some((a) => isSubatomicParticleAtom(a))) {
      const lbl = (atoms[0]?.r_group_label || node.title || '').toLowerCase();
      let bonus = 5;
      if (lbl === 'n' || lbl === 'p' || lbl === 'p⁺' || lbl.includes('中子') || lbl.includes('质子')) {
        bonus = 40;
      } else if (lbl.includes('e⁻') || lbl.includes('e⁺') || lbl.includes('β') || lbl.includes('电子')) {
        bonus = 20;
      } else if (lbl.includes('γ') || lbl.includes('光子')) {
        bonus = 10;
      }
      return 100 + bonus;
    }
    // 分子级放射性嬗变子体（多原子分子）优先级最高
    if (atoms.length > 1) {
      return 4000 + summary.heavy_atoms * 10 + (hasOutgoingEdge ? 500 : 0);
    }
    // 单核素
    const atom = atoms[0];
    const z = atom.atomic_num;
    const a = atom.isotope != null && atom.isotope > 0 ? atom.isotope : Math.round(summary.mol_weight);
    if (a <= 4 && !hasOutgoingEdge) {
      return 1000 + a * 10 + z;
    }
    return 2000 + (hasOutgoingEdge ? 800 : 0) + a * 5 + z * 0.5;
  }

  // 化学反应分层：小分子副产物 < 简单无机盐 < 其他无机主产物/配合物/沉淀 < 有机主产物
  if (SMALL_BYPRODUCT_FORMULAS.has(formula)) {
    return 1000 + summary.heavy_atoms * 2 + summary.mol_weight * 0.1;
  }
  if (SIMPLE_INORGANIC_SALT_FORMULAS.has(formula)) {
    return 2000 + (hasOutgoingEdge ? 400 : 0) + summary.heavy_atoms * 5 + summary.mol_weight * 0.2;
  }
  const hasCarbon = atoms.some((a) => a.atomic_num === 6);
  if (hasCarbon && !PURE_INORGANIC_CARBON_FORMULAS.has(formula)) {
    return 4000 + (hasOutgoingEdge ? 600 : 0) + summary.heavy_atoms * 20 + summary.mol_weight * 0.2;
  }
  return 3000 + (hasOutgoingEdge ? 500 : 0) + summary.heavy_atoms * 15 + summary.mol_weight * 0.2;
}

/**
 * 计算反应物与产物之间的骨架/元素谱系相似度（用于多反应物→多产物时按行对齐，
 * 例如「苯 ↔ 溴苯」、「液溴 ↔ 溴化氢」，避免产物上下颠倒）。
 */
function scoreSpeciesLineage(rNode: CanvasNode | undefined, pNode: CanvasNode | undefined): number {
  if (!rNode || !pNode) return 0;
  const rAtoms = rNode.graph.atoms;
  const pAtoms = pNode.graph.atoms;
  if (rAtoms.length === 0 || pAtoms.length === 0) return 0;

  const rCounts = new Map<number, number>();
  const pCounts = new Map<number, number>();
  let rCarbons = 0;
  let pCarbons = 0;
  let rHeavy = 0;
  let pHeavy = 0;
  for (const a of rAtoms) {
    if (a.atomic_num === 1) continue;
    rHeavy++;
    if (a.atomic_num === 6) rCarbons++;
    rCounts.set(a.atomic_num, (rCounts.get(a.atomic_num) ?? 0) + 1);
  }
  for (const a of pAtoms) {
    if (a.atomic_num === 1) continue;
    pHeavy++;
    if (a.atomic_num === 6) pCarbons++;
    pCounts.set(a.atomic_num, (pCounts.get(a.atomic_num) ?? 0) + 1);
  }

  // 有机碳骨架强绑定：两者都含碳时按共享碳数高权重计分，避免无碳小分子副产物（如 HBr/H2O）错配到有机主底物行
  let score = 0;
  if (rCarbons > 0 && pCarbons > 0) {
    score += 20 + Math.min(rCarbons, pCarbons) * 4 - Math.abs(rCarbons - pCarbons);
  } else if (rCarbons === 0 && pCarbons === 0) {
    score += 8;
  }

  let sharedHeavy = 0;
  for (const [z, rc] of rCounts.entries()) {
    const pc = pCounts.get(z) ?? 0;
    if (pc > 0) {
      sharedHeavy += Math.min(rc, pc);
    }
  }
  const unionHeavy = Math.max(1, rHeavy + pHeavy - sharedHeavy);
  score += (sharedHeavy / unionHeavy) * 12;
  return score;
}

export function computeReactionCanvasLayout(
  doc: CanvasDocument,
  options?: AutoLayoutOptions
): AutoLayoutResult {
  const expandedEdgeHeights = options?.expandedEdgeHeights ?? {};
  const positions: Record<string, { x: number; y: number }> = {};
  if (doc.nodes.length === 0) {
    return { positions, bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 } };
  }

  const nodeIds = doc.nodes.map((n) => n.id);
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const nodeIndex = new Map(nodeIds.map((id, i) => [id, i]));
  const undirAdj = new Map<string, Set<string>>();
  const outAdj = new Map<string, Set<string>>();
  const inAdj = new Map<string, Set<string>>();

  for (const id of nodeIds) {
    undirAdj.set(id, new Set());
    outAdj.set(id, new Set());
    inAdj.set(id, new Set());
  }

  for (const edge of doc.edges) {
    const rIds = edge.reactants.map((r) => r.node_id).filter((id) => nodeIndex.has(id));
    const pIds = edge.products.map((p) => p.node_id).filter((id) => nodeIndex.has(id));
    const cIds = (edge.catalysts ?? []).map((c) => c.node_id).filter((id) => nodeIndex.has(id));
    const sIds = (edge.solvents ?? []).map((s) => s.node_id).filter((id) => nodeIndex.has(id));

    // 同一步共反应物/共产物归属同一连通分量
    for (let i = 1; i < rIds.length; i++) {
      undirAdj.get(rIds[0])!.add(rIds[i]);
      undirAdj.get(rIds[i])!.add(rIds[0]);
    }
    for (let i = 1; i < pIds.length; i++) {
      undirAdj.get(pIds[0])!.add(pIds[i]);
      undirAdj.get(pIds[i])!.add(pIds[0]);
    }
    for (const r of rIds) {
      for (const p of pIds) {
        if (r === p) continue;
        outAdj.get(r)!.add(p);
        inAdj.get(p)!.add(r);
        undirAdj.get(r)!.add(p);
        undirAdj.get(p)!.add(r);
      }
    }
    const anchor = rIds[0] ?? pIds[0];
    if (anchor) {
      for (const c of cIds) {
        if (c === anchor) continue;
        undirAdj.get(anchor)!.add(c);
        undirAdj.get(c)!.add(anchor);
      }
      for (const s of sIds) {
        if (s === anchor) continue;
        undirAdj.get(anchor)!.add(s);
        undirAdj.get(s)!.add(anchor);
      }
    }
  }

  // 1. 提取连通分量（按原节点顺序稳定排列）
  const visited = new Set<string>();
  const components: string[][] = [];
  for (const id of nodeIds) {
    if (visited.has(id)) continue;
    const comp: string[] = [];
    const q = [id];
    visited.add(id);
    while (q.length > 0) {
      const cur = q.shift()!;
      comp.push(cur);
      for (const nb of undirAdj.get(cur) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          q.push(nb);
        }
      }
    }
    comp.sort((a, b) => (nodeIndex.get(a) ?? 0) - (nodeIndex.get(b) ?? 0));
    components.push(comp);
  }

  // 孤立无边节点归为网格排布；reagent_source 节点单独归入最左侧物料总源列；其余有边连通分量按当前纵坐标稳定排序
  const reagentSourceIds = new Set(
    doc.nodes.filter((n) => n.node_role === 'reagent_source').map((n) => n.id)
  );
  const isolated = components
    .filter(
      (c) =>
        c.length === 1 &&
        !reagentSourceIds.has(c[0]) &&
        (outAdj.get(c[0])?.size ?? 0) === 0 &&
        (inAdj.get(c[0])?.size ?? 0) === 0
    )
    .map((c) => c[0]);
  const routedComponents = components
    .filter((c) => !(c.length === 1 && (isolated.includes(c[0]) || reagentSourceIds.has(c[0]))))
    .sort((ca, cb) => {
      const avgYa =
        ca.reduce((s, id) => s + (nodeMap.get(id)?.y ?? 0), 0) / Math.max(1, ca.length);
      const avgYb =
        cb.reduce((s, id) => s + (nodeMap.get(id)?.y ?? 0), 0) / Math.max(1, cb.length);
      if (Math.abs(avgYa - avgYb) > 12) return avgYa - avgYb;
      return (nodeIndex.get(ca[0]) ?? 0) - (nodeIndex.get(cb[0]) ?? 0);
    });

  let cursorY = ORIGIN_Y;

  for (const comp of routedComponents) {
    const compSet = new Set(comp);
    const compEdges = doc.edges.filter(
      (e) =>
        e.reactants.some((r) => compSet.has(r.node_id)) ||
        e.products.some((p) => compSet.has(p.node_id)) ||
        (e.catalysts ?? []).some((c) => compSet.has(c.node_id)) ||
        (e.solvents ?? []).some((s) => compSet.has(s.node_id))
    );

    // 催化剂槽位节点识别（覆盖两类）：
    // 1) 纯催化剂（pureCatalystSet）：仅出现在 edge.catalysts 中，未出现在任何反应物/产物中；
    // 2) 原位生成催化剂（generatedCatalystSet）：由次要活化反应（如 2 Fe + 3 Br₂ → 2 FeBr₃）生成，
    //    随后直接放入主反应（如 苯 + Br₂ —[FeBr₃]→ 溴苯 + HBr）的催化剂槽位，且不作为任何边的反应物。
    // 两类节点均不占用主产物列，而是居中悬浮于所催化主反应箭头正上方，由次要活化箭头直接指向它。
    const reactantNodeSet = new Set<string>();
    const productNodeSet = new Set<string>();
    const pureCatalystSet = new Set<string>();
    const generatedCatalystSet = new Set<string>();
    for (const edge of compEdges) {
      for (const r of edge.reactants) reactantNodeSet.add(r.node_id);
      for (const p of edge.products) productNodeSet.add(p.node_id);
    }
    for (const edge of compEdges) {
      for (const c of edge.catalysts ?? []) {
        if (!compSet.has(c.node_id)) continue;
        if (!reactantNodeSet.has(c.node_id) && !productNodeSet.has(c.node_id)) {
          pureCatalystSet.add(c.node_id);
        } else if (productNodeSet.has(c.node_id) && !reactantNodeSet.has(c.node_id)) {
          generatedCatalystSet.add(c.node_id);
        }
      }
    }
    const catalystSlotSet = new Set<string>([...pureCatalystSet, ...generatedCatalystSet]);
    const solventSlotSet = new Set<string>();
    for (const edge of compEdges) {
      for (const s of edge.solvents ?? []) {
        if (!compSet.has(s.node_id)) continue;
        if (!reactantNodeSet.has(s.node_id) && !productNodeSet.has(s.node_id) && !catalystSlotSet.has(s.node_id)) {
          solventSlotSet.add(s.node_id);
        }
      }
    }
    const layoutComp = comp.filter((id) => !catalystSlotSet.has(id) && !solventSlotSet.has(id));

    // 2. 最长路径分层（同时把同一步的共反应物推齐到同一列：若 A 是上游产物在第 k 列，共反应物 B 原本在第 0 列，则把 B 拉到第 k 列）
    const layer = new Map<string, number>();
    for (const id of layoutComp) layer.set(id, 0);

    for (let iter = 0; iter < layoutComp.length + 2; iter++) {
      let changed = false;
      for (const edge of compEdges) {
        const rIds = edge.reactants.map((r) => r.node_id).filter((id) => layer.has(id));
        const pIds = edge.products.map((p) => p.node_id).filter((id) => layer.has(id));
        if (rIds.length === 0 || pIds.length === 0) continue;

        const maxRLayer = Math.max(...rIds.map((id) => layer.get(id) ?? 0));
        // 若共反应物无入边（外加试剂），拉齐到该反应步所在列，避免横跨多列拉长连线
        for (const r of rIds) {
          if ((inAdj.get(r)?.size ?? 0) === 0 && (layer.get(r) ?? 0) < maxRLayer) {
            layer.set(r, maxRLayer);
            changed = true;
          }
        }
        const targetPLayer = maxRLayer + 1;
        for (const p of pIds) {
          if ((layer.get(p) ?? 0) < targetPLayer) {
            layer.set(p, targetPLayer);
            changed = true;
          }
        }
      }
      if (!changed) break;
    }

    const maxCol = layoutComp.length > 0 ? Math.max(...Array.from(layer.values())) : 0;
    const columns: string[][] = Array.from({ length: maxCol + 1 }, () => []);
    for (const id of layoutComp) {
      columns[layer.get(id) ?? 0].push(id);
    }

    // 3. 列内排序（通用多反应共享反应物重心排序 + 原位活化串联拓扑排序 + 共反应物成组紧邻）
    // 当同一列中有反应物同时参与多条并行反应（如 HBr 同时与异丁烯、大蒜素反应，或 Br₂ 同时参与 Fe 活化与苯溴代）时，
    // 按每条出边的拓扑顺序计算每个反应物的重心（barycenter），把共享反应物自然排在相关反应之间，消除箭头交叉。
    if (columns[0].length >= 2) {
      const col0Set = new Set(columns[0]);
      const col0OutEdges = compEdges.filter((e) =>
        e.reactants.some((r) => col0Set.has(r.node_id))
      );
      if (col0OutEdges.length >= 2) {
        // 若存在原位活化边（生成 catalystSlotSet 节点），将活化边排在主催化边之前
        const orderedEdges = [...col0OutEdges].sort((ea, eb) => {
          const aIsAct =
            generatedCatalystSet.size > 0 &&
            ea.products.length > 0 &&
            ea.products.every((p) => generatedCatalystSet.has(p.node_id))
              ? 0
              : 1;
          const bIsAct =
            generatedCatalystSet.size > 0 &&
            eb.products.length > 0 &&
            eb.products.every((p) => generatedCatalystSet.has(p.node_id))
              ? 0
              : 1;
          if (aIsAct !== bIsAct) return aIsAct - bIsAct;
          return 0;
        });

        const nodeEdgeIndices = new Map<string, number[]>();
        orderedEdges.forEach((edge, eIdx) => {
          for (const r of edge.reactants) {
            if (!col0Set.has(r.node_id)) continue;
            const list = nodeEdgeIndices.get(r.node_id) ?? [];
            list.push(eIdx);
            nodeEdgeIndices.set(r.node_id, list);
          }
        });

        // 只要存在 ≥2 条出边（含已自动分身后的独立边组），均按出边组顺序（活化边在上、主反应按原 Y 排序）
        // 与组内主底物权重降序（主底物/重核素在上、小试剂/粒子在下）排布 col0，彻底避免预反应与主反应混排交叉
        const isNuclearComp = compEdges.some((e) => isEffectiveNuclearEdge(e, nodeMap));
        columns[0].sort((a, b) => {
          const la = nodeEdgeIndices.get(a) ?? [];
          const lb = nodeEdgeIndices.get(b) ?? [];
          const bcA = la.length > 0 ? la.reduce((s, v) => s + v, 0) / la.length : 1e6 + (nodeIndex.get(a) ?? 0);
          const bcB = lb.length > 0 ? lb.reduce((s, v) => s + v, 0) / lb.length : 1e6 + (nodeIndex.get(b) ?? 0);
          if (Math.abs(bcA - bcB) > 1e-4) return bcA - bcB;
          const ma = scoreProductMainness(nodeMap.get(a), isNuclearComp, false);
          const mb = scoreProductMainness(nodeMap.get(b), isNuclearComp, false);
          if (Math.abs(ma - mb) > 1e-3) return mb - ma;
          return (nodeIndex.get(a) ?? 0) - (nodeIndex.get(b) ?? 0);
        });
      } else {
        // 单反应步内按主底物/重核素在上、小分子试剂/粒子在下排序
        const isNuclearComp = compEdges.some((e) => isEffectiveNuclearEdge(e, nodeMap));
        columns[0].sort((a, b) => {
          const ma = scoreProductMainness(nodeMap.get(a), isNuclearComp, false);
          const mb = scoreProductMainness(nodeMap.get(b), isNuclearComp, false);
          if (Math.abs(ma - mb) > 1e-3) return mb - ma;
          return (nodeIndex.get(a) ?? 0) - (nodeIndex.get(b) ?? 0);
        });
      }
    }
    const rowOrder = new Map<string, number>();
    columns[0].forEach((id, idx) => rowOrder.set(id, idx));

    for (let c = 1; c <= maxCol; c++) {
      columns[c].sort((a, b) => {
        const parentsA = Array.from(inAdj.get(a) ?? []).filter((p) => rowOrder.has(p));
        const parentsB = Array.from(inAdj.get(b) ?? []).filter((p) => rowOrder.has(p));
        const avgA =
          parentsA.length > 0
            ? parentsA.reduce((s, p) => s + (rowOrder.get(p) ?? 0), 0) / parentsA.length
            : (nodeIndex.get(a) ?? 0) + 100;
        const avgB =
          parentsB.length > 0
            ? parentsB.reduce((s, p) => s + (rowOrder.get(p) ?? 0), 0) / parentsB.length
            : (nodeIndex.get(b) ?? 0) + 100;
        if (Math.abs(avgA - avgB) > 1e-3) return avgA - avgB;
        return (nodeIndex.get(a) ?? 0) - (nodeIndex.get(b) ?? 0);
      });
      // 把同一反应边引入的纯外加共反应物紧贴主底物下方排列
      for (const edge of compEdges) {
        const colReactants = edge.reactants
          .map((r) => r.node_id)
          .filter((id) => (layer.get(id) ?? -1) === c);
        if (colReactants.length >= 2) {
          const anchor = colReactants[0];
          const anchorIdx = columns[c].indexOf(anchor);
          if (anchorIdx >= 0) {
            for (let k = 1; k < colReactants.length; k++) {
              const coId = colReactants[k];
              const curIdx = columns[c].indexOf(coId);
              if (curIdx >= 0 && curIdx !== anchorIdx + k) {
                columns[c].splice(curIdx, 1);
                const newAnchor = columns[c].indexOf(anchor);
                columns[c].splice(newAnchor + k, 0, coId);
              }
            }
          }
        }
      }
      // 多产物统一按「主产物在上、副产物在下」排序（化学反应与核反应通用；仅同层级近似权重时参考反应物谱系行对齐）
      for (const edge of compEdges) {
        const edgePInCol = edge.products
          .map((p) => p.node_id)
          .filter((id) => (layer.get(id) ?? -1) === c);
        if (edgePInCol.length < 2) continue;

        const isNuclearEdge = isEffectiveNuclearEdge(edge, nodeMap);
        const mainnessMap = new Map<string, number>();
        for (const pId of edgePInCol) {
          mainnessMap.set(
            pId,
            scoreProductMainness(nodeMap.get(pId), isNuclearEdge, (outAdj.get(pId)?.size ?? 0) > 0)
          );
        }

        const edgeRWithRow = edge.reactants
          .map((r) => r.node_id)
          .filter((id) => rowOrder.has(id))
          .sort((a, b) => (rowOrder.get(a) ?? 0) - (rowOrder.get(b) ?? 0));
        const assignedRow = new Map<string, number>();
        if (edgeRWithRow.length >= 2) {
          const pairs: Array<{ pId: string; rRow: number; score: number }> = [];
          for (const pId of edgePInCol) {
            const pNode = nodeMap.get(pId);
            for (const rId of edgeRWithRow) {
              pairs.push({
                pId,
                rRow: rowOrder.get(rId) ?? 0,
                score: scoreSpeciesLineage(nodeMap.get(rId), pNode),
              });
            }
          }
          pairs.sort((a, b) => b.score - a.score);
          const usedRows = new Set<number>();
          for (const pair of pairs) {
            if (assignedRow.has(pair.pId) || usedRows.has(pair.rRow)) continue;
            assignedRow.set(pair.pId, pair.rRow);
            usedRows.add(pair.rRow);
          }
        }

        const colSlots = edgePInCol
          .map((id) => columns[c].indexOf(id))
          .filter((idx) => idx >= 0)
          .sort((a, b) => a - b);
        if (colSlots.length === edgePInCol.length) {
          const sortedProducts = [...edgePInCol].sort((a, b) => {
            const ma = mainnessMap.get(a) ?? 0;
            const mb = mainnessMap.get(b) ?? 0;
            const sameTier =
              Math.floor(ma / 1000) === Math.floor(mb / 1000) && Math.abs(ma - mb) < 80;
            if (!sameTier && Math.abs(ma - mb) > 1e-3) {
              return mb - ma;
            }
            const ra = assignedRow.get(a);
            const rb = assignedRow.get(b);
            if (ra !== undefined && rb !== undefined && ra !== rb) return ra - rb;
            if (Math.abs(ma - mb) > 1e-3) return mb - ma;
            return (nodeIndex.get(a) ?? 0) - (nodeIndex.get(b) ?? 0);
          });
          colSlots.forEach((slotIdx, i) => {
            columns[c][slotIdx] = sortedProducts[i];
          });
        }
      }
      columns[c].forEach((id, idx) => rowOrder.set(id, idx));
    }

    // 4. 计算垂直居中高度与最终坐标（含催化剂/展开中间体的跨列自动放宽间距）
    const maxRows = Math.max(...columns.map((col) => col.length), 1);
    const compHeight = maxRows * CANVAS_CARD_H + (maxRows - 1) * ROW_GAP;

    const colX: number[] = [ORIGIN_X];
    for (let c = 1; c <= maxCol; c++) {
      let gapForCol = COL_GAP;
      for (const edge of compEdges) {
        const rIds = edge.reactants.map((r) => r.node_id).filter((id) => layer.has(id));
        if (rIds.length === 0) continue;
        const maxRLayer = Math.max(...rIds.map((id) => layer.get(id) ?? 0));
        if (maxRLayer !== c - 1) continue;
        if ((expandedEdgeHeights[edge.id] ?? 0) > 0) {
          gapForCol = Math.max(gapForCol, EXPANDED_INT_COL_GAP);
        } else if ((edge.catalysts ?? []).some((c) => generatedCatalystSet.has(c.node_id))) {
          gapForCol = Math.max(gapForCol, GENERATED_CATALYST_COL_GAP);
        }
      }
      colX.push(colX[c - 1] + CANVAS_CARD_W + gapForCol);
    }

    for (let c = 0; c <= maxCol; c++) {
      const col = columns[c];
      const colHeight = col.length * CANVAS_CARD_H + Math.max(0, col.length - 1) * ROW_GAP;
      let startY = cursorY + (compHeight - colHeight) / 2;
      // 对第 c >= 1 列产物：按实际直接指向该列节点的上游反应物纵坐标质心对齐，
      // 避免第 0 列顶部存在原位前催化剂（如 Fe）时拉偏产物列，保证主反应箭头严格水平
      if (c >= 1 && col.length > 0) {
        const colSet = new Set(col);
        const feedingParentIds = new Set<string>();
        for (const edge of compEdges) {
          if (edge.products.some((p) => colSet.has(p.node_id))) {
            for (const r of edge.reactants) {
              if (positions[r.node_id]) feedingParentIds.add(r.node_id);
            }
          }
        }
        if (feedingParentIds.size > 0) {
          const parentCenterY =
            Array.from(feedingParentIds).reduce(
              (s, pid) => s + positions[pid].y + CANVAS_CARD_H / 2,
              0
            ) / feedingParentIds.size;
          startY = Math.max(cursorY, parentCenterY - colHeight / 2);
        }
      }
      const x = colX[c] ?? ORIGIN_X + c * (CANVAS_CARD_W + COL_GAP);
      col.forEach((id, rIdx) => {
        const y = Math.round(startY + rIdx * (CANVAS_CARD_H + ROW_GAP));
        positions[id] = { x: Math.round(x), y };
      });
    }

    // 4.5 将每条催化边的催化剂卡片（含纯催化剂与原位活化生成的催化剂）单独居中放置于反应箭头/展开中间体列正上方
    for (const edge of compEdges) {
      const catIds = (edge.catalysts ?? [])
        .map((c) => c.node_id)
        .filter((id) => catalystSlotSet.has(id));
      if (catIds.length === 0) continue;
      const rPos = edge.reactants.map((r) => positions[r.node_id]).filter(Boolean);
      const pPos = edge.products.map((p) => positions[p.node_id]).filter(Boolean);
      if (rPos.length === 0 || pPos.length === 0) continue;
      const rxMax = Math.max(...rPos.map((p) => p.x + CANVAS_CARD_W));
      const pxMin = Math.min(...pPos.map((p) => p.x));
      const ryMid = rPos.reduce((s, p) => s + p.y + CANVAS_CARD_H / 2, 0) / rPos.length;
      const pyMid = pPos.reduce((s, p) => s + p.y + CANVAS_CARD_H / 2, 0) / pPos.length;
      const arrowMidY = (ryMid + pyMid) / 2;
      const expHalfH = expandedEdgeHeights[edge.id] ?? 0;
      const offset = (expHalfH > 0 ? expHalfH : CANVAS_HUB_HALF_H) + SIDE_CHANNEL_GAP;
      const catX = Math.round((rxMax + pxMin) / 2 - CANVAS_CARD_W / 2);
      // 催化剂与溶剂严格按 arrowMidY 上下镜像对称（compact ±5U / standard ±6U / relaxed ±7U）
      catIds.forEach((catId, idx) => {
        let catY = Math.floor(arrowMidY - offset - CANVAS_CARD_H - idx * (CANVAS_CARD_H + ROW_GAP));
        // 防重叠校验：若水平投影与任意已排布卡片重叠，则向上避让
        for (const otherId of layoutComp) {
          const op = positions[otherId];
          if (!op) continue;
          const xOverlap = catX < op.x + CANVAS_CARD_W + 25 && catX + CANVAS_CARD_W + 25 > op.x;
          const yOverlap = catY < op.y + CANVAS_CARD_H + 25 && catY + CANVAS_CARD_H + 25 > op.y;
          if (xOverlap && yOverlap) {
            catY = Math.min(catY, op.y - CANVAS_CARD_H - 50);
          }
        }
        positions[catId] = { x: catX, y: catY };
      });
    }

    // 4.6 将每条反应边的溶剂卡片单独居中放置于反应箭头/展开中间体列正下方（与上方催化剂严格镜像对称）
    for (const edge of compEdges) {
      const solvIds = (edge.solvents ?? [])
        .map((s) => s.node_id)
        .filter((id) => solventSlotSet.has(id));
      if (solvIds.length === 0) continue;
      const rPos = edge.reactants.map((r) => positions[r.node_id]).filter(Boolean);
      const pPos = edge.products.map((p) => positions[p.node_id]).filter(Boolean);
      if (rPos.length === 0 || pPos.length === 0) continue;
      const rxMax = Math.max(...rPos.map((p) => p.x + CANVAS_CARD_W));
      const pxMin = Math.min(...pPos.map((p) => p.x));
      const ryMid = rPos.reduce((s, p) => s + p.y + CANVAS_CARD_H / 2, 0) / rPos.length;
      const pyMid = pPos.reduce((s, p) => s + p.y + CANVAS_CARD_H / 2, 0) / pPos.length;
      const arrowMidY = (ryMid + pyMid) / 2;
      const expHalfH = expandedEdgeHeights[edge.id] ?? 0;
      const offset = (expHalfH > 0 ? expHalfH : CANVAS_HUB_HALF_H) + SIDE_CHANNEL_GAP;
      const solvX = Math.round((rxMax + pxMin) / 2 - CANVAS_CARD_W / 2);
      solvIds.forEach((solvId, idx) => {
        let solvY = Math.ceil(arrowMidY + offset + idx * (CANVAS_CARD_H + ROW_GAP));
        for (const otherId of layoutComp) {
          const op = positions[otherId];
          if (!op) continue;
          const xOverlap = solvX < op.x + CANVAS_CARD_W + 25 && solvX + CANVAS_CARD_W + 25 > op.x;
          const yOverlap = solvY < op.y + CANVAS_CARD_H + 25 && solvY + CANVAS_CARD_H + 25 > op.y;
          if (xOverlap && yOverlap) {
            solvY = Math.max(solvY, op.y + CANVAS_CARD_H + 50);
          }
        }
        positions[solvId] = { x: solvX, y: solvY };
      });
    }

    // 若上方悬挂的催化剂卡片顶出了 cursorY，整体向下平移当前连通分量，保持顶部边距整洁
    const compMinY = Math.min(...comp.map((id) => positions[id]?.y ?? cursorY));
    if (compMinY < cursorY) {
      const shiftY = Math.round(cursorY - compMinY);
      for (const id of comp) {
        if (positions[id]) {
          positions[id] = { x: positions[id].x, y: positions[id].y + shiftY };
        }
      }
    }
    const compMaxY = Math.max(...comp.map((id) => (positions[id]?.y ?? cursorY) + CANVAS_CARD_H));
    cursorY = Math.max(cursorY + compHeight, compMaxY) + LANE_GAP;
  }

  // 5. 孤立节点排在下方整齐网格（每行 3 列）
  if (isolated.length > 0) {
    const COLS = 3;
    isolated.forEach((id, idx) => {
      const col = idx % COLS;
      const row = Math.floor(idx / COLS);
      positions[id] = {
        x: ORIGIN_X + col * (CANVAS_CARD_W + 75),
        y: Math.round(cursorY + row * (CANVAS_CARD_H + ROW_GAP)),
      };
    });
  }

  // 6. 将多反应物料总源卡片（node_role === 'reagent_source'）统一排在最左侧总源列，
  //    纵坐标对齐其所有分身卡片的中点并自动防重叠
  if (reagentSourceIds.size > 0) {
    const FEED_COL_GAP = 125; // 5U
    const sourceTargets: Array<{ id: string; targetY: number; minCloneX: number }> = [];
    for (const srcId of reagentSourceIds) {
      const clones = doc.nodes.filter((n) => n.split_source_id === srcId && positions[n.id]);
      if (clones.length === 0) continue;
      const avgY = clones.reduce((s, c) => s + positions[c.id].y, 0) / clones.length;
      const minCloneX = Math.min(...clones.map((c) => positions[c.id].x));
      sourceTargets.push({ id: srcId, targetY: avgY, minCloneX });
    }
    sourceTargets.sort((a, b) => a.targetY - b.targetY);
    const sourceX =
      sourceTargets.length > 0
        ? Math.round(Math.min(...sourceTargets.map((t) => t.minCloneX)) - CANVAS_CARD_W - FEED_COL_GAP)
        : ORIGIN_X - CANVAS_CARD_W - FEED_COL_GAP;
    let lastPlacedBottom = -Infinity;
    for (const st of sourceTargets) {
      let y = Math.round(st.targetY);
      if (y < lastPlacedBottom + ROW_GAP) {
        y = Math.round(lastPlacedBottom + ROW_GAP);
      }
      positions[st.id] = { x: sourceX, y };
      lastPlacedBottom = y + CANVAS_CARD_H;
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of Object.values(positions)) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + CANVAS_CARD_W);
    maxY = Math.max(maxY, p.y + CANVAS_CARD_H);
  }
  return {
    positions,
    bounds: {
      minX: Number.isFinite(minX) ? minX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
    },
  };
}

export function applyAutoLayoutToNodes(doc: CanvasDocument, options?: AutoLayoutOptions): CanvasNode[] {
  const { positions } = computeReactionCanvasLayout(doc, options);
  return doc.nodes.map((n) => {
    const pos = positions[n.id];
    return pos ? { ...n, x: pos.x, y: pos.y } : n;
  });
}

/**
 * 同步所有多反应总源卡片（node_role === 'reagent_source'）的汇总化学计量数：
 * - 若所有下游真实分身卡片均有数值计量数（或所在反应边有配平系数），自动加总显示为 ×total；
 * - 若任一分身设为过量（excess）或足量（stoich_ratio == null 且边未显式配平），同步为过量/足量。
 */
export function syncReagentSourceStoichiometry(doc: CanvasDocument): CanvasDocument {
  const sources = doc.nodes.filter((n) => n.node_role === 'reagent_source');
  if (sources.length === 0) return doc;

  // 若总源卡已无任何存活分身，则自动清理孤立总源卡
  const activeSourceIds = new Set(
    doc.nodes.map((n) => n.split_source_id).filter((id): id is string => Boolean(id))
  );

  let changed = false;
  const nextNodes: CanvasNode[] = [];
  for (const node of doc.nodes) {
    if (node.node_role !== 'reagent_source') {
      nextNodes.push(node);
      continue;
    }
    if (!activeSourceIds.has(node.id)) {
      changed = true;
      continue;
    }
    const clones = doc.nodes.filter((n) => n.split_source_id === node.id);
    let hasExcess = false;
    let hasUnspecified = false;
    let sum = 0;
    for (const c of clones) {
      if (c.stoich_mode === 'excess') {
        hasExcess = true;
      } else if (typeof c.stoich_ratio === 'number' && Number.isFinite(c.stoich_ratio) && c.stoich_ratio > 0) {
        sum += c.stoich_ratio;
      } else {
        // 检查分身所在反应边的 coeff
        const edgeCoeff = doc.edges
          .flatMap((e) => e.reactants)
          .find((r) => r.node_id === c.id)?.coeff;
        if (typeof edgeCoeff === 'number' && Number.isFinite(edgeCoeff) && edgeCoeff > 0 && c.stoich_ratio !== null) {
          sum += edgeCoeff;
        } else {
          hasUnspecified = true;
        }
      }
    }
    const nextMode: 'stoichiometric' | 'excess' = hasExcess ? 'excess' : 'stoichiometric';
    const nextRatio: number | null =
      hasExcess || hasUnspecified || sum <= 0 ? null : Math.round(sum * 1000) / 1000;
    if (node.stoich_mode !== nextMode || node.stoich_ratio !== nextRatio) {
      changed = true;
      nextNodes.push({ ...node, stoich_mode: nextMode, stoich_ratio: nextRatio });
    } else {
      nextNodes.push(node);
    }
  }
  return changed ? { ...doc, nodes: nextNodes } : doc;
}

/**
 * ≥2 反应自动分身：
 * 若画布中任意同一反应物卡片同时作为 ≥2 条反应边的反应物（且非中间体/产物中继），
 * 将原卡片转为最左侧总源卡片（node_role: 'reagent_source'），并为每条反应各自生成一张完全真实的独立反应物卡片
 * （带 split_source_id 指向总源卡），彻底消除多反应箭头交叉并自动加总总源卡计量数。
 */
export function splitSharedReactantsInDocument(doc: CanvasDocument): CanvasDocument {
  // 统计每个节点作为反应物出现在哪些反应边
  const reactantEdgesByNode = new Map<string, string[]>();
  const productNodeIds = new Set<string>();
  for (const e of doc.edges) {
    for (const p of e.products) productNodeIds.add(p.node_id);
    for (const r of e.reactants) {
      const list = reactantEdgesByNode.get(r.node_id) ?? [];
      if (!list.includes(e.id)) list.push(e.id);
      reactantEdgesByNode.set(r.node_id, list);
    }
  }

  const sharedNodeIds = Array.from(reactantEdgesByNode.entries())
    .filter(([nid, edgeIds]) => {
      if (edgeIds.length < 2) return false;
      // 上游反应产物直接接下游串联反应的情况（中间体/产物中继）不做分身
      if (productNodeIds.has(nid)) return false;
      const nd = doc.nodes.find((n) => n.id === nid);
      if (!nd || nd.node_role === 'reagent_source') return false;
      return true;
    })
    .map(([nid]) => nid);

  if (sharedNodeIds.length === 0) {
    return syncReagentSourceStoichiometry(doc);
  }

  let nextNodes = [...doc.nodes];
  let nextEdges = [...doc.edges];
  const stamp = Date.now();

  for (const srcId of sharedNodeIds) {
    const srcNode = nextNodes.find((n) => n.id === srcId);
    if (!srcNode) continue;
    const edgeIds = reactantEdgesByNode.get(srcId) ?? [];
    if (edgeIds.length < 2) continue;

    // 保留原卡片作为总源卡（若原本已是某源卡的分身，则沿用最初源卡 ID）
    const rootSourceId = srcNode.split_source_id ?? srcNode.id;
    if (!srcNode.split_source_id) {
      nextNodes = nextNodes.map((n) =>
        n.id === srcId ? { ...n, node_role: 'reagent_source' as const } : n
      );
    }

    const edgeToCloneId = new Map<string, string>();
    edgeIds.forEach((eid, idx) => {
      const targetEdge = nextEdges.find((e) => e.id === eid);
      const rEntry = targetEdge?.reactants.find((r) => r.node_id === srcId);
      const edgeCoeff =
        rEntry && typeof rEntry.coeff === 'number' && Number.isFinite(rEntry.coeff) && rEntry.coeff > 0
          ? rEntry.coeff
          : null;
      const cloneStoichRatio =
        srcNode.stoich_mode === 'excess'
          ? null
          : edgeCoeff !== null
            ? edgeCoeff
            : srcNode.stoich_ratio;
      if (srcNode.split_source_id && idx === 0) {
        // 若源本身已是分身，第一条边复用它自己，其余边新建分身
        edgeToCloneId.set(eid, srcNode.id);
        return;
      }
      const cloneId = `split-${rootSourceId}-${idx + 1}-${stamp}`;
      const clonedGraph = JSON.parse(JSON.stringify(srcNode.graph));
      const cloneNode: CanvasNode = {
        ...srcNode,
        id: cloneId,
        node_role: 'normal',
        split_source_id: rootSourceId,
        stoich_ratio: cloneStoichRatio,
        graph: clonedGraph,
        x: srcNode.x + CANVAS_CARD_W + 125,
        y: srcNode.y + idx * (CANVAS_CARD_H + ROW_GAP),
      };
      nextNodes.push(cloneNode);
      edgeToCloneId.set(eid, cloneId);
    });

    nextEdges = nextEdges.map((e) => {
      const replacement = edgeToCloneId.get(e.id);
      if (!replacement) return e;
      return {
        ...e,
        reactants: e.reactants.map((r) =>
          r.node_id === srcId ? { ...r, node_id: replacement } : r
        ),
      };
    });
  }

  return syncReagentSourceStoichiometry({
    ...doc,
    nodes: nextNodes,
    edges: nextEdges,
  });
}

/**
 * 将溶剂卡片绑定到指定反应边，并对称排布在反应箭头正下方（镜像上方催化剂卡片）。
 * 若左右反应物/产物间距不足以容纳溶剂卡片，则平滑右移下游产物节点以腾出空间，避免任何重叠。
 */
export function attachAndPositionSolventOnEdge(
  doc: CanvasDocument,
  edgeId: string,
  solventNodeId: string
): CanvasDocument {
  const edge = doc.edges.find((e) => e.id === edgeId);
  if (!edge) return doc;
  const alreadyAttached = (edge.solvents ?? []).some((s) => s.node_id === solventNodeId);
  const nextSolvents = alreadyAttached
    ? (edge.solvents ?? [])
    : [
        ...(edge.solvents ?? []),
        { node_id: solventNodeId, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
      ];
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const rNodes = edge.reactants.map((r) => nodeMap.get(r.node_id)).filter((n): n is CanvasNode => Boolean(n));
  const pNodes = edge.products.map((p) => nodeMap.get(p.node_id)).filter((n): n is CanvasNode => Boolean(n));
  if (rNodes.length === 0 || pNodes.length === 0) {
    return {
      ...doc,
      edges: doc.edges.map((e) => (e.id === edgeId ? { ...e, solvents: nextSolvents } : e)),
    };
  }
  const rxMax = Math.max(...rNodes.map((n) => n.x + CANVAS_CARD_W));
  const pxMin = Math.min(...pNodes.map((n) => n.x));
  const minArrowSpan = COL_GAP;
  const expandDx = pxMin - rxMax < minArrowSpan ? Math.round(minArrowSpan - (pxMin - rxMax)) : 0;

  // 若需要拉宽箭头跨度，收集产物及其所有下游节点一起平滑右移
  const downstreamSet = new Set<string>();
  if (expandDx > 0) {
    const queue = edge.products.map((p) => p.node_id);
    for (const id of queue) downstreamSet.add(id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const oe of doc.edges) {
        if (oe.reactants.some((r) => r.node_id === cur)) {
          for (const np of oe.products) {
            if (!downstreamSet.has(np.node_id)) {
              downstreamSet.add(np.node_id);
              queue.push(np.node_id);
            }
          }
          for (const nc of oe.catalysts ?? []) downstreamSet.add(nc.node_id);
          for (const ns of oe.solvents ?? []) downstreamSet.add(ns.node_id);
        }
      }
    }
  }

  const ryMid = rNodes.reduce((s, n) => s + n.y + CANVAS_CARD_H / 2, 0) / rNodes.length;
  const pyMid = pNodes.reduce((s, n) => s + n.y + CANVAS_CARD_H / 2, 0) / pNodes.length;
  const arrowMidY = (ryMid + pyMid) / 2;
  const solvIdx = Math.max(0, nextSolvents.findIndex((s) => s.node_id === solventNodeId));
  const solvX = Math.round((rxMax + pxMin + expandDx) / 2 - CANVAS_CARD_W / 2);
  let solvY = Math.round(arrowMidY + CANVAS_HUB_HALF_H + SIDE_CHANNEL_GAP + solvIdx * (CANVAS_CARD_H + ROW_GAP));

  // 防重叠校验：避开同边反应物/产物及画布其他卡片
  const solvIdSet = new Set(nextSolvents.map((s) => s.node_id));
  for (const other of doc.nodes) {
    if (solvIdSet.has(other.id)) continue;
    const ox = other.x + (downstreamSet.has(other.id) ? expandDx : 0);
    const oy = other.y;
    const xOverlap = solvX < ox + CANVAS_CARD_W + 25 && solvX + CANVAS_CARD_W + 25 > ox;
    const yOverlap = solvY < oy + CANVAS_CARD_H + 25 && solvY + CANVAS_CARD_H + 25 > oy;
    if (xOverlap && yOverlap) {
      solvY = Math.max(solvY, oy + CANVAS_CARD_H + 50);
    }
  }

  const catShiftX = Math.round(expandDx / 2);
  const edgeCatIds = new Set((edge.catalysts ?? []).map((c) => c.node_id));
  const nextNodes = doc.nodes.map((n) => {
    if (n.id === solventNodeId) return { ...n, x: solvX, y: solvY };
    if (expandDx > 0 && edgeCatIds.has(n.id)) return { ...n, x: n.x + catShiftX };
    if (expandDx > 0 && downstreamSet.has(n.id)) return { ...n, x: n.x + expandDx };
    return n;
  });
  return {
    ...doc,
    nodes: nextNodes,
    edges: doc.edges.map((e) => (e.id === edgeId ? { ...e, solvents: nextSolvents } : e)),
  };
}
