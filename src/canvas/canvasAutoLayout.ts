import type { CanvasDocument, CanvasNode } from '../kernel/types';

export const CANVAS_CARD_W = 280;
export const CANVAS_CARD_H = 244;

const COL_GAP = 190; // 给反应箭头、条件胶囊留足水平空间
const ROW_GAP = 64;  // 给同一列多反应物/多产物之间的 "+" 号留足垂直空间
const LANE_GAP = 92; // 独立连通分量（例如对比路线 A/B）之间的垂直间距
const ORIGIN_X = 64;
const ORIGIN_Y = 56;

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
export function computeReactionCanvasLayout(doc: CanvasDocument): AutoLayoutResult {
  const positions: Record<string, { x: number; y: number }> = {};
  if (doc.nodes.length === 0) {
    return { positions, bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 } };
  }

  const nodeIds = doc.nodes.map((n) => n.id);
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

  // 孤立无边节点归为网格排布；有边连通分量逐条分层排布
  const isolated = components.filter((c) => c.length === 1 && (outAdj.get(c[0])?.size ?? 0) === 0 && (inAdj.get(c[0])?.size ?? 0) === 0).map((c) => c[0]);
  const routedComponents = components.filter((c) => !(c.length === 1 && isolated.includes(c[0])));

  let cursorY = ORIGIN_Y;

  for (const comp of routedComponents) {
    const compSet = new Set(comp);
    const compEdges = doc.edges.filter(
      (e) =>
        e.reactants.some((r) => compSet.has(r.node_id)) ||
        e.products.some((p) => compSet.has(p.node_id))
    );

    // 2. 最长路径分层（同时把同一步的共反应物推齐到同一列：若 A 是上游产物在第 k 列，共反应物 B 原本在第 0 列，则把 B 拉到第 k 列）
    const layer = new Map<string, number>();
    for (const id of comp) layer.set(id, 0);

    for (let iter = 0; iter < comp.length + 2; iter++) {
      let changed = false;
      for (const edge of compEdges) {
        const rIds = edge.reactants.map((r) => r.node_id).filter((id) => compSet.has(id));
        const pIds = edge.products.map((p) => p.node_id).filter((id) => compSet.has(id));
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

    const maxCol = Math.max(...Array.from(layer.values()));
    const columns: string[][] = Array.from({ length: maxCol + 1 }, () => []);
    for (const id of comp) {
      columns[layer.get(id) ?? 0].push(id);
    }

    // 3. 列内排序（barycenter + 共反应物成组紧邻）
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
      columns[c].forEach((id, idx) => rowOrder.set(id, idx));
    }

    // 4. 计算垂直居中高度与最终坐标
    const maxRows = Math.max(...columns.map((col) => col.length), 1);
    const compHeight = maxRows * CANVAS_CARD_H + (maxRows - 1) * ROW_GAP;

    for (let c = 0; c <= maxCol; c++) {
      const col = columns[c];
      const colHeight = col.length * CANVAS_CARD_H + Math.max(0, col.length - 1) * ROW_GAP;
      const startY = cursorY + (compHeight - colHeight) / 2;
      const x = ORIGIN_X + c * (CANVAS_CARD_W + COL_GAP);
      col.forEach((id, rIdx) => {
        const y = Math.round(startY + rIdx * (CANVAS_CARD_H + ROW_GAP));
        positions[id] = { x: Math.round(x), y };
      });
    }

    cursorY += compHeight + LANE_GAP;
  }

  // 5. 孤立节点排在下方整齐网格（每行 3 列）
  if (isolated.length > 0) {
    const COLS = 3;
    isolated.forEach((id, idx) => {
      const col = idx % COLS;
      const row = Math.floor(idx / COLS);
      positions[id] = {
        x: ORIGIN_X + col * (CANVAS_CARD_W + 76),
        y: Math.round(cursorY + row * (CANVAS_CARD_H + ROW_GAP)),
      };
    });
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

export function applyAutoLayoutToNodes(doc: CanvasDocument): CanvasNode[] {
  const { positions } = computeReactionCanvasLayout(doc);
  return doc.nodes.map((n) => {
    const pos = positions[n.id];
    return pos ? { ...n, x: pos.x, y: pos.y } : n;
  });
}
