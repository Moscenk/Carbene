import type { ChemGraph } from '../kernel/types';

/**
 * 经典三维桥环 / 笼状分子教材级 2D 等轴测投影模板库（ChemDraw / ACS / Clayden 风格）
 *
 * 解决 OpenChemLib / RDKit 通用 2D 坐标生成器在多环笼状分子（金刚烷、金刚烷胺、立方烷、
 * 降冰片烷、双环[2.2.2]辛烷、棱柱烷等）上易坍缩或键长失衡的问题：
 * 1. 通过精确子图同构识别笼状核心骨架（支持杂原子替换，如乌洛托品 C6H12N4、DABCO 等）；
 * 2. 施加数学优化的 3D→2D 正交等轴测坐标，保持所有顶点间距充足、立体层次清晰；
 * 3. 自动将连接在桥头或桥碳上的取代基（如金刚烷胺的 -NH2、美金刚的 -CH3、樟脑的 =O）
 *    沿笼质心外向角平分线刚体对齐展开，不与笼内化学键重叠。
 */

interface CageTemplate {
  name: string;
  /** 模板顶点坐标（单位键长，Y 轴向下，适配 SVG） */
  coords: Array<[number, number]>;
  /** 无向边列表 [u, v] */
  edges: Array<[number, number]>;
  /** 可选：教材式立体透视楔形/虚线键（仅用于显示 3D 朝向的示意键，不改变分子手性中心） */
  wedgeEdges?: Array<{ u: number; v: number; stereo: 'Wedge' | 'Dash' }>;
}

const CAGE_TEMPLATES: CageTemplate[] = [
  // 1. 金刚烷 (Adamantane, C10, 12 bonds) — Td 正四面体金刚石晶格最优等轴测投影
  // 0..3: 4 个桥头原子 (degree 3); 4..9: 6 个亚甲基桥 (degree 2)
  {
    name: 'adamantane',
    coords: [
      [0.51, 0.327],   // 0: B0 (前右桥头)
      [0.638, -0.212], // 1: B1 (后右桥头)
      [-0.51, -0.824], // 2: B2 (左上桥头)
      [-0.638, 0.709], // 3: B3 (左下桥头)
      [1.148, 0.115],  // 4: M01 (B0-B1)
      [0.0, -0.497],   // 5: M02 (B0-B2)
      [-0.128, 1.036], // 6: M03 (B0-B3)
      [0.128, -1.036], // 7: M12 (B1-B2)
      [0.0, 0.497],    // 8: M13 (B1-B3)
      [-1.148, -0.115],// 9: M23 (B2-B3)
    ],
    edges: [
      [0, 4], [1, 4],
      [0, 5], [2, 5],
      [0, 6], [3, 6],
      [1, 7], [2, 7],
      [1, 8], [3, 8],
      [2, 9], [3, 9],
    ],
  },
  // 2. 立方烷 (Cubane, C8, 12 bonds) — 经典前后面偏移等轴测立方体
  // 0..3: 前面正方形; 4..7: 后面正方形
  {
    name: 'cubane',
    coords: [
      [-0.72, -0.30], // 0: front top-left
      [0.28, -0.30],  // 1: front top-right
      [0.28, 0.70],   // 2: front bottom-right
      [-0.72, 0.70],  // 3: front bottom-left
      [-0.24, -0.70], // 4: back top-left
      [0.76, -0.70],  // 5: back top-right
      [0.76, 0.30],   // 6: back bottom-right
      [-0.24, 0.30],  // 7: back bottom-left
    ],
    edges: [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ],
  },
  // 3. 双环[2.2.2]辛烷 / DABCO (C8, 9 bonds) — 教材桶状投影
  {
    name: 'bicyclo222',
    coords: [
      [0.0, -1.08],   // 0: 顶桥头
      [0.0, 1.08],    // 1: 底桥头
      [-0.92, -0.48], // 2: 左桥上
      [-0.92, 0.48],  // 3: 左桥下
      [0.92, -0.48],  // 4: 右桥上
      [0.92, 0.48],   // 5: 右桥下
      [-0.16, -0.42], // 6: 前中桥上
      [-0.16, 0.42],  // 7: 前中桥下
    ],
    edges: [
      [0, 2], [2, 3], [3, 1],
      [0, 4], [4, 5], [5, 1],
      [0, 6], [6, 7], [7, 1],
    ],
  },
  // 4. 降冰片烷 / 樟脑骨架 (Norbornane / Bicyclo[2.2.1]heptane, C7, 8 bonds) — 经典帐篷投影
  {
    name: 'norbornane',
    coords: [
      [-0.92, 0.22],  // 0: 左桥头
      [0.92, 0.22],   // 1: 右桥头
      [0.0, -0.78],   // 2: C7 单碳顶桥
      [-0.50, 0.92],  // 3: 前底桥左
      [0.50, 0.92],   // 4: 前底桥右
      [-0.46, -0.14], // 5: 后桥左
      [0.46, -0.14],  // 6: 后桥右
    ],
    edges: [
      [0, 2], [1, 2],
      [0, 3], [3, 4], [4, 1],
      [0, 5], [5, 6], [6, 1],
    ],
  },
  // 6. 三硫化四磷 P4S3 (7 atoms, 9 bonds) — 四面体笼状透视（P4 四面体三条边被 S 桥连）
  {
    name: 'p4s3',
    coords: [
      [-1.02, 0.52],  // 0: 底部 P 左
      [1.02, 0.52],   // 1: 底部 P 右
      [0.0, 0.98],    // 2: 底部 P 前
      [0.0, -1.16],   // 3: 顶端 P（顶点）
      [0.04, 0.08],   // 4: S（前桥 apex–v2，径向 1.84 Å 最靠前，略微居中偏右避免与左侧 S 孤对电子拥挤）
      [-0.78, -0.32], // 5: S（后桥 apex–v0）
      [0.78, -0.32],  // 6: S（后桥 apex–v1）
    ],
    edges: [
      [0, 1], [1, 2], [2, 0],
      [3, 5], [5, 0],
      [3, 6], [6, 1],
      [3, 4], [4, 2],
    ],
    // P4S3 为 C3v 对称非手性笼状分子，与金刚烷一致采用纯实线等轴测投影 + 前后键白色交叉断口（不使用反向楔形键）
  },
  // 5. 棱柱烷 (Prismane, C6, 9 bonds) — 经典三棱柱投影
  {
    name: 'prismane',
    coords: [
      [0.0, -0.95],   // 0: 顶三角前顶
      [-0.86, -0.40], // 1: 顶三角左
      [0.86, -0.40],  // 2: 顶三角右
      [0.0, 0.30],    // 3: 底三角前顶
      [-0.86, 0.85],  // 4: 底三角左
      [0.86, 0.85],   // 5: 底三角右
    ],
    edges: [
      [0, 1], [1, 2], [2, 0],
      [3, 4], [4, 5], [5, 3],
      [0, 3], [1, 4], [2, 5],
    ],
  },
  // 7. 双环[1.1.1]戊烷及其杂原子笼（如 2,4,5-trithia-1,3-diarsabicyclo[1.1.1]pentane, As2S3, 5 atoms, 6 bonds）
  // 0, 1: 两个三价桥头原子（上/下对称）；2: 左侧平面内桥原子；3: 前侧凸出桥原子（实楔）；4: 后侧隐入桥原子（虚楔）
  {
    name: 'bicyclo111',
    coords: [
      [0.0, -1.00],  // 0: 顶桥头
      [0.0, 1.00],   // 1: 底桥头
      [-0.96, 0.0],  // 2: 左侧平面桥
      [0.24, 0.10],  // 3: 前侧桥（向观察者凸出）
      [1.02, -0.12], // 4: 后侧桥（向纸面内凹入）
    ],
    edges: [
      [0, 2], [1, 2],
      [0, 3], [1, 3],
      [0, 4], [1, 4],
    ],
    wedgeEdges: [
      // 前侧桥两根实楔形键：细端指向桥头 0/1，宽端指向凸向观察者的前桥原子 3
      { u: 0, v: 3, stereo: 'Wedge' },
      { u: 1, v: 3, stereo: 'Wedge' },
      // 后侧桥两根虚楔形键：细端指向桥头 0/1，宽端指向远离观察者的后桥原子 4
      { u: 0, v: 4, stereo: 'Dash' },
      { u: 1, v: 4, stereo: 'Dash' },
    ],
  },
];

interface SimpleAtom {
  id: number;
  atomic_num: number;
}

interface SimpleBond {
  from: number;
  to: number;
}

/**
 * 精确诱导出图同构匹配：在重原子图中寻找与模板完全同构（含非边检查）的子图
 */
function findInducedSubgraphMatch(
  tpl: CageTemplate,
  heavyIds: number[],
  adj: Map<number, Set<number>>
): number[] | null {
  const k = tpl.coords.length;
  if (heavyIds.length < k) return null;

  const tplAdj: Array<Set<number>> = Array.from({ length: k }, () => new Set<number>());
  for (const [u, v] of tpl.edges) {
    tplAdj[u].add(v);
    tplAdj[v].add(u);
  }
  const tplDeg = tplAdj.map((s) => s.size);

  // 按度数降序排列模板匹配顺序，加速回溯剪枝
  const order = Array.from({ length: k }, (_, i) => i).sort((a, b) => tplDeg[b] - tplDeg[a]);
  const mapping = new Array<number>(k).fill(-1);
  const used = new Set<number>();

  // 预筛选每个模板顶点的候选图原子（图中度数 >= 模板度数，且位于环/高连通核心中）
  const candidates: number[][] = Array.from({ length: k }, (_, ti) =>
    heavyIds.filter((gid) => (adj.get(gid)?.size ?? 0) >= tplDeg[ti])
  );
  if (candidates.some((c) => c.length === 0)) return null;

  let steps = 0;
  const MAX_STEPS = 20000;

  const backtrack = (depth: number): boolean => {
    if (depth === k) return true;
    if (++steps > MAX_STEPS) return false;

    const ti = order[depth];
    const reqNeighbors = tplAdj[ti];

    // 若已有已映射的模板邻居，则候选必须与这些已映射图原子相邻
    let pool = candidates[ti];
    for (const tn of reqNeighbors) {
      const mappedNbr = mapping[tn];
      if (mappedNbr !== -1) {
        const nbrSet = adj.get(mappedNbr);
        if (!nbrSet) return false;
        pool = pool.filter((g) => nbrSet.has(g));
        if (pool.length === 0) return false;
      }
    }

    for (const gid of pool) {
      if (used.has(gid)) continue;
      const gNbrs = adj.get(gid)!;
      // 诱导出图检查：与所有已映射模板顶点的邻接关系必须完全一致
      let ok = true;
      for (let d = 0; d < depth; d++) {
        const prevTi = order[d];
        const prevGid = mapping[prevTi];
        const shouldEdge = reqNeighbors.has(prevTi);
        const hasEdge = gNbrs.has(prevGid);
        if (shouldEdge !== hasEdge) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      mapping[ti] = gid;
      used.add(gid);
      if (backtrack(depth + 1)) return true;
      used.delete(gid);
      mapping[ti] = -1;
    }
    return false;
  };

  return backtrack(0) ? mapping : null;
}

/** 返回当前分子匹配到的笼状模板的示意楔形/虚线键（显示用） */
export function computeCageStereoBonds(
  atoms: SimpleAtom[],
  bonds: SimpleBond[]
): Array<{ from: number; to: number; stereo: 'Wedge' | 'Dash' }> | null {
  const heavy = atoms.filter((a) => a.atomic_num !== 1);
  if (heavy.length < 5 || heavy.length > 64) return null;
  const heavyIds = heavy.map((a) => a.id);
  const heavySet = new Set(heavyIds);
  const adj = new Map<number, Set<number>>();
  for (const id of heavyIds) adj.set(id, new Set());
  for (const b of bonds) {
    if (heavySet.has(b.from) && heavySet.has(b.to)) {
      adj.get(b.from)!.add(b.to);
      adj.get(b.to)!.add(b.from);
    }
  }
  for (const tpl of CAGE_TEMPLATES) {
    const m = findInducedSubgraphMatch(tpl, heavyIds, adj);
    if (!m) continue;
    if (!tpl.wedgeEdges) return null;
    return tpl.wedgeEdges.map((e) => ({ from: m[e.u], to: m[e.v], stereo: e.stereo }));
  }
  return null;
}

/**
 * 若分子包含受支持的经典三维笼状/桥环骨架，计算教材级 2D 等轴测坐标（含取代基外展）；
 * 未匹配到笼状骨架时返回 null。
 */
/**
 * 通用三维封闭 3-正则多面体笼（如 C60、C70、C76、正十二面体烷 C20 等）的 Tutte/Schlegel 平面投影生成器：
 * - 纯图论识别（20 <= V <= 120、单连通、所有重原子度均为 3、边数 = 3V/2），绝不硬编码特定分子；
 * - 选取一个最小面（优先五元环，其次六元环）锚定在外圈正多边形上，通过 Tutte 重心嵌入迭代求解其余顶点，
 *   数学保证 0 边交叉且所有内部面严格凸，再做径向幂律展开使中心环清晰匀称。
 */
function computePolyhedralSchlegelCoords(
  heavyIds: number[],
  adj: Map<number, Set<number>>
): Record<number, [number, number]> | null {
  const n = heavyIds.length;
  if (n < 20 || n > 120) return null;
  for (const id of heavyIds) {
    if ((adj.get(id)?.size ?? 0) !== 3) return null;
  }
  const visited = new Set<number>([heavyIds[0]]);
  const q: number[] = [heavyIds[0]];
  while (q.length > 0) {
    const cur = q.shift()!;
    for (const nb of adj.get(cur) ?? []) {
      if (!visited.has(nb)) {
        visited.add(nb);
        q.push(nb);
      }
    }
  }
  if (visited.size !== n) return null;

  const findFaceOfLength = (targetLen: number): number[] | null => {
    for (const start of heavyIds) {
      const path: number[] = [start];
      const inPath = new Set<number>([start]);
      let found: number[] | null = null;
      const dfs = (cur: number) => {
        if (found) return;
        for (const nb of adj.get(cur) ?? []) {
          if (nb === start && path.length === targetLen) {
            found = [...path];
            return;
          }
          if (inPath.has(nb) || path.length >= targetLen) continue;
          path.push(nb);
          inPath.add(nb);
          dfs(nb);
          path.pop();
          inPath.delete(nb);
        }
      };
      dfs(start);
      if (found) return found;
    }
    return null;
  };

  const outerFace = findFaceOfLength(5) ?? findFaceOfLength(6);
  if (!outerFace) return null;
  const outerSet = new Set<number>(outerFace);
  const k = outerFace.length;

  const coords = new Map<number, [number, number]>();
  for (const id of heavyIds) coords.set(id, [0, 0]);
  for (let i = 0; i < k; i++) {
    const ang = (i * 2 * Math.PI) / k - Math.PI / 2;
    coords.set(outerFace[i], [Math.cos(ang), Math.sin(ang)]);
  }

  const innerIds = heavyIds.filter((id) => !outerSet.has(id));
  for (let iter = 0; iter < 400; iter++) {
    for (const id of innerIds) {
      let sx = 0;
      let sy = 0;
      let cnt = 0;
      for (const nb of adj.get(id) ?? []) {
        const p = coords.get(nb)!;
        sx += p[0];
        sy += p[1];
        cnt += 1;
      }
      if (cnt > 0) {
        coords.set(id, [sx / cnt, sy / cnt]);
      }
    }
  }

  const radiusPx = n >= 50 ? 156 : 118;
  const out: Record<number, [number, number]> = {};
  for (const id of heavyIds) {
    const [x, y] = coords.get(id)!;
    const r = Math.hypot(x, y);
    const scale = r > 1e-6 ? (Math.pow(r, 0.42) / r) * radiusPx : 0;
    out[id] = [
      Math.round((310 + x * scale) * 100) / 100,
      Math.round((240 + y * scale) * 100) / 100,
    ];
  }
  return out;
}

export function computeCageLayoutCoords(
  atoms: SimpleAtom[],
  bonds: SimpleBond[],
  existingCoords?: Map<number, [number, number]>
): Record<number, [number, number]> | null {
  const heavy = atoms.filter((a) => a.atomic_num !== 1);
  if (heavy.length < 5 || heavy.length > 120) return null;

  const heavySet = new Set(heavy.map((a) => a.id));
  const heavyIds = heavy.map((a) => a.id);
  const adj = new Map<number, Set<number>>();
  const fullAdj = new Map<number, Set<number>>();
  for (const a of atoms) fullAdj.set(a.id, new Set());
  for (const id of heavyIds) adj.set(id, new Set());

  for (const b of bonds) {
    fullAdj.get(b.from)?.add(b.to);
    fullAdj.get(b.to)?.add(b.from);
    if (heavySet.has(b.from) && heavySet.has(b.to)) {
      adj.get(b.from)?.add(b.to);
      adj.get(b.to)?.add(b.from);
    }
  }

  // 优先检测封闭 3-正则三维多面体笼（C60/C70/C20 等），直接生成零交叉高对称 Schlegel 平面投影
  const schlegel = computePolyhedralSchlegelCoords(heavyIds, adj);
  if (schlegel) return schlegel;

  if (heavy.length > 64) return null;

  let matchedTpl: CageTemplate | null = null;
  let mapping: number[] | null = null;
  for (const tpl of CAGE_TEMPLATES) {
    const m = findInducedSubgraphMatch(tpl, heavyIds, adj);
    if (m) {
      matchedTpl = tpl;
      mapping = m;
      break;
    }
  }
  if (!matchedTpl || !mapping) return null;

  const BOND_PX = 66;
  const pos = new Map<number, [number, number]>();
  const cageSet = new Set<number>(mapping);

  // 1. 放置笼核心顶点
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < mapping.length; i++) {
    const [tx, ty] = matchedTpl.coords[i];
    const x = tx * BOND_PX;
    const y = ty * BOND_PX;
    pos.set(mapping[i], [x, y]);
    sumX += x;
    sumY += y;
  }
  const cageCx = sumX / mapping.length;
  const cageCy = sumY / mapping.length;

  // 2. 展开连接在笼上的所有取代基（支持单原子如 -NH2/-CH3/=O 及多原子子树）
  const placedSub = new Set<number>(cageSet);
  for (const anchorId of mapping) {
    const anchorPos = pos.get(anchorId)!;
    const extRoots = Array.from(fullAdj.get(anchorId) ?? []).filter((nid) => !placedSub.has(nid));
    if (extRoots.length === 0) continue;

    // 计算笼内邻居方位角，选择最大间隙且远离笼质心的外向方向
    const cageNbrAngles = Array.from(fullAdj.get(anchorId) ?? [])
      .filter((nid) => cageSet.has(nid) && pos.has(nid))
      .map((nid) => {
        const p = pos.get(nid)!;
        return Math.atan2(p[1] - anchorPos[1], p[0] - anchorPos[0]);
      });

    const awayFromCenter = Math.atan2(anchorPos[1] - cageCy, anchorPos[0] - cageCx);
    let baseAngle = awayFromCenter;
    if (cageNbrAngles.length > 0) {
      // 在 36 个候选方向中选兼具“远离笼内邻居”和“远离笼质心”的最佳角度
      let bestScore = -Infinity;
      for (let s = 0; s < 36; s++) {
        const ang = (s * Math.PI * 2) / 36;
        let minDiff = Math.PI;
        for (const na of cageNbrAngles) {
          let diff = Math.abs(ang - na);
          if (diff > Math.PI) diff = 2 * Math.PI - diff;
          if (diff < minDiff) minDiff = diff;
        }
        let centerDiff = Math.abs(ang - awayFromCenter);
        if (centerDiff > Math.PI) centerDiff = 2 * Math.PI - centerDiff;
        const score = minDiff * 1.4 - centerDiff * 0.45;
        if (score > bestScore) {
          bestScore = score;
          baseAngle = ang;
        }
      }
    }

    const fanSpread = extRoots.length > 1 ? Math.PI / 3 : 0;
    extRoots.forEach((rootId, rIdx) => {
      if (placedSub.has(rootId)) return;
      const targetAngle =
        extRoots.length === 1
          ? baseAngle
          : baseAngle + (rIdx - (extRoots.length - 1) / 2) * fanSpread;

      // BFS 收集该取代基连通分量（不穿过已放置节点）
      const comp: number[] = [];
      const queue = [rootId];
      const localVisited = new Set<number>([rootId]);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        comp.push(cur);
        for (const nb of fullAdj.get(cur) ?? []) {
          if (!placedSub.has(nb) && !localVisited.has(nb)) {
            localVisited.add(nb);
            queue.push(nb);
          }
        }
      }

      const rootTarget: [number, number] = [
        anchorPos[0] + Math.cos(targetAngle) * BOND_PX,
        anchorPos[1] + Math.sin(targetAngle) * BOND_PX,
      ];

      if (comp.length === 1) {
        pos.set(rootId, rootTarget);
        placedSub.add(rootId);
        return;
      }

      // 检测并环取代基（连接在笼骨架 2 个及以上锚点上，如 Diels–Alder 降冰片烯并萘醌加合物）：
      // 若仅按单锚点旋转会导致整块并环歪斜；改用双锚点刚体相似变换（平移+旋转+等比缩放并取外展镜像），严格保持对称与键长。
      const compSet = new Set(comp);
      const compAnchors = mapping.filter((aid) => {
        for (const nb of fullAdj.get(aid) ?? []) {
          if (compSet.has(nb)) return true;
        }
        return false;
      });
      if (
        compAnchors.length >= 2 &&
        existingCoords &&
        compAnchors.every((aid) => existingCoords.has(aid) && pos.has(aid)) &&
        comp.every((id) => existingCoords.has(id))
      ) {
        const a1 = compAnchors[0];
        const a2 = compAnchors[1];
        const oa1 = existingCoords.get(a1)!;
        const oa2 = existingCoords.get(a2)!;
        const na1 = pos.get(a1)!;
        const na2 = pos.get(a2)!;
        const ovx = oa2[0] - oa1[0];
        const ovy = oa2[1] - oa1[1];
        const nvx = na2[0] - na1[0];
        const nvy = na2[1] - na1[1];
        const oLen = Math.hypot(ovx, ovy);
        const nLen = Math.hypot(nvx, nvy);
        if (oLen > 1e-3 && nLen > 1e-3) {
          const scale = nLen / oLen;
          const oux = ovx / oLen;
          const ouy = ovy / oLen;
          const nux = nvx / nLen;
          const nuy = nvy / nLen;
          const evalTransform = (flipY: boolean): Array<[number, number]> =>
            comp.map((cid) => {
              const op = existingCoords.get(cid)!;
              const dx = op[0] - oa1[0];
              const dy = op[1] - oa1[1];
              const localX = (dx * oux + dy * ouy) * scale;
              const localY = (-dx * ouy + dy * oux) * scale * (flipY ? -1 : 1);
              return [
                na1[0] + localX * nux - localY * nuy,
                na1[1] + localX * nuy + localY * nux,
              ];
            });
          const candNormal = evalTransform(false);
          const candFlipped = evalTransform(true);
          const distFromCage = (pts: Array<[number, number]>): number => {
            let sx = 0;
            let sy = 0;
            for (const p of pts) {
              sx += p[0];
              sy += p[1];
            }
            return Math.hypot(sx / pts.length - cageCx, sy / pts.length - cageCy);
          };
          const chosen = distFromCage(candFlipped) > distFromCage(candNormal) ? candFlipped : candNormal;
          comp.forEach((cid, idx) => {
            pos.set(cid, chosen[idx]);
            placedSub.add(cid);
          });
          return;
        }
      }

      // 若有 OpenChemLib 既有坐标，则对整棵取代基子树做刚体旋转+平移，保持子树内部环/键角完美
      const origAnchor = existingCoords?.get(anchorId);
      const origRoot = existingCoords?.get(rootId);
      if (origAnchor && origRoot && comp.every((id) => existingCoords?.has(id))) {
        const odx = origRoot[0] - origAnchor[0];
        const ody = origRoot[1] - origAnchor[1];
        const origLen = Math.hypot(odx, ody) || 1;
        const origAngle = Math.atan2(ody, odx);
        const rot = targetAngle - origAngle;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const scale = BOND_PX / origLen;
        for (const cid of comp) {
          const op = existingCoords!.get(cid)!;
          const rx = (op[0] - origAnchor[0]) * scale;
          const ry = (op[1] - origAnchor[1]) * scale;
          pos.set(cid, [
            anchorPos[0] + rx * cosR - ry * sinR,
            anchorPos[1] + rx * sinR + ry * cosR,
          ]);
          placedSub.add(cid);
        }
      } else {
        // 兜底树状展开
        pos.set(rootId, rootTarget);
        placedSub.add(rootId);
        const treeQ: Array<{ id: number; parentAng: number }> = [{ id: rootId, parentAng: targetAngle }];
        while (treeQ.length > 0) {
          const { id: curId, parentAng } = treeQ.shift()!;
          const curP = pos.get(curId)!;
          const children = Array.from(fullAdj.get(curId) ?? []).filter((n) => !placedSub.has(n));
          children.forEach((ch, ci) => {
            const ang =
              children.length === 1
                ? parentAng + (ci % 2 === 0 ? 0.5 : -0.5)
                : parentAng + (ci - (children.length - 1) / 2) * (Math.PI / 2.2);
            pos.set(ch, [curP[0] + Math.cos(ang) * BOND_PX, curP[1] + Math.sin(ang) * BOND_PX]);
            placedSub.add(ch);
            treeQ.push({ id: ch, parentAng: ang });
          });
        }
      }
    });
  }

  // 3. 居中到画布标准锚点 (310, 240)
  const pts = Array.from(pos.values());
  if (pts.length === 0) return null;
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const out: Record<number, [number, number]> = {};
  for (const [id, [x, y]] of pos.entries()) {
    out[id] = [
      Math.round((310 + x - cx) * 100) / 100,
      Math.round((240 + y - cy) * 100) / 100,
    ];
  }
  return out;
}

/** 直接对 ChemGraph 应用笼状/桥环教材投影坐标与立体楔形/虚线键（命中时原地更新并返回 true） */
export function applyCageLayoutToGraph(graph: ChemGraph): boolean {
  const existing = new Map<number, [number, number]>();
  for (const a of graph.atoms) {
    existing.set(a.id, a.pos_2d);
  }
  const next = computeCageLayoutCoords(graph.atoms, graph.bonds, existing);
  if (!next) return false;
  for (const a of graph.atoms) {
    if (next[a.id]) {
      a.pos_2d = next[a.id];
    }
  }
  const cageStereo = computeCageStereoBonds(graph.atoms, graph.bonds);
  if (cageStereo && cageStereo.length > 0) {
    const stereoMap = new Map<string, { from: number; to: number; stereo: 'Wedge' | 'Dash' }>();
    for (const edge of cageStereo) {
      const k = edge.from < edge.to ? `${edge.from}|${edge.to}` : `${edge.to}|${edge.from}`;
      stereoMap.set(k, edge);
    }
    for (const b of graph.bonds) {
      if (b.order !== 1) continue;
      const k = b.from < b.to ? `${b.from}|${b.to}` : `${b.to}|${b.from}`;
      const hit = stereoMap.get(k);
      if (hit) {
        b.from = hit.from;
        b.to = hit.to;
        b.stereo = hit.stereo;
      }
    }
  } else {
    // 非手性对称笼（如 P4S3、金刚烷、立方烷、富勒烯等）若不定义立体楔形键，清除历史上残留的错误楔/虚线键
    const heavyIds = new Set(graph.atoms.filter((a) => a.atomic_num !== 1).map((a) => a.id));
    const heavyDeg = new Map<number, number>();
    for (const b of graph.bonds) {
      if (heavyIds.has(b.from) && heavyIds.has(b.to)) {
        heavyDeg.set(b.from, (heavyDeg.get(b.from) ?? 0) + 1);
        heavyDeg.set(b.to, (heavyDeg.get(b.to) ?? 0) + 1);
      }
    }
    const allPureCage =
      heavyIds.size >= 6 &&
      Array.from(heavyIds).every((id) => (heavyDeg.get(id) ?? 0) >= 2);
    if (allPureCage) {
      for (const b of graph.bonds) {
        if (b.stereo === 'Wedge' || b.stereo === 'Dash') {
          b.stereo = 'None';
        }
      }
    }
  }
  return true;
}
