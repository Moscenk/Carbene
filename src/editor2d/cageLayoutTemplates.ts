import { computeSummary, elementByNum } from '../kernel/localKernel';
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
  /** 可选：教材式立体透视楔形/虚线/前景粗键（仅用于显示 3D 朝向的示意键，不改变分子手性中心） */
  wedgeEdges?: Array<{ u: number; v: number; stereo: 'Wedge' | 'Dash' | 'Bold' }>;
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
  // 8. 双环[3.2.1]辛烷 (Bicyclo[3.2.1]octane, 8 atoms, 9 bonds) — 岩沙海葵毒素 / 萜类经典无畸变透视模板
  // 0, 1: 两个三价桥头原子；2: 1 原子桥；3, 4: 2 原子桥；5, 6, 7: 3 原子桥（全部键长 0.96–1.09，消除 OCL 1.364× 拉伸）
  {
    name: 'bicyclo321',
    coords: [
      [-0.88, 0.0],   // 0: 左桥头
      [0.88, 0.0],    // 1: 右桥头
      [0.0, -0.50],   // 2: 单原子桥
      [-0.50, 0.88],  // 3: 双原子桥左
      [0.50, 0.88],   // 4: 双原子桥右
      [-0.96, -0.96], // 5: 三原子桥左
      [0.0, -1.48],   // 6: 三原子桥中
      [0.96, -0.96],  // 7: 三原子桥右
    ],
    edges: [
      [0, 2], [1, 2],
      [0, 3], [3, 4], [4, 1],
      [0, 5], [5, 6], [6, 7], [7, 1],
    ],
  },
  // 9. 双环[3.3.1]壬烷 (Bicyclo[3.3.1]nonane, 9 atoms, 10 bonds) — 双六元环桥环经典透视模板
  {
    name: 'bicyclo331',
    coords: [
      [-0.92, 0.0],   // 0: 左桥头
      [0.92, 0.0],    // 1: 右桥头
      [0.0, -0.46],   // 2: 单原子桥
      [-0.98, 0.96],  // 3: 下三原子桥左
      [0.0, 1.46],    // 4: 下三原子桥中
      [0.98, 0.96],   // 5: 下三原子桥右
      [-0.98, -0.96], // 6: 上三原子桥左
      [0.0, -1.46],   // 7: 上三原子桥中
      [0.98, -0.96],  // 8: 上三原子桥右
    ],
    edges: [
      [0, 2], [1, 2],
      [0, 3], [3, 4], [4, 5], [5, 1],
      [0, 6], [6, 7], [7, 8], [8, 1],
    ],
  },
  // 10. 正四面体烷 / 白磷 P₄ (Tetrahedrane / White Phosphorus, K₄, 4 atoms, 6 bonds)
  {
    name: 'tetrahedrane',
    coords: [
      [0.0, -0.95],  // 0: 顶顶点
      [-0.86, 0.55], // 1: 左前底角
      [0.86, 0.55],  // 2: 右前底角
      [0.14, 0.06],  // 3: 后内底角（偏右上避免重合）
    ],
    edges: [
      [0, 1], [0, 2], [0, 3],
      [1, 2], [1, 3], [2, 3],
    ],
    wedgeEdges: [
      { u: 1, v: 2, stereo: 'Bold' },
    ],
  },
  // 11. 双环[2.1.1]己烷 (Bicyclo[2.1.1]hexane, 6 atoms, 7 bonds)
  {
    name: 'bicyclo211',
    coords: [
      [-0.86, 0.16],  // 0: 左桥头
      [0.86, 0.16],   // 1: 右桥头
      [0.0, -0.78],   // 2: 上单原子桥
      [-0.48, 0.90],  // 3: 前二原子桥左
      [0.48, 0.90],   // 4: 前二原子桥右
      [0.0, -0.22],   // 5: 后单原子桥
    ],
    edges: [
      [0, 2], [1, 2],
      [0, 5], [1, 5],
      [0, 3], [3, 4], [4, 1],
    ],
    wedgeEdges: [
      { u: 3, v: 4, stereo: 'Bold' },
    ],
  },
  // 12. 双环[3.1.1]庚烷 / 蒎烷骨架 (Bicyclo[3.1.1]heptane / Pinane, 7 atoms, 8 bonds)
  {
    name: 'bicyclo311',
    coords: [
      [-0.90, 0.08],  // 0: 左桥头
      [0.90, 0.08],   // 1: 右桥头
      [0.0, -0.82],   // 2: 上单原子桥 (C6 gem-Me)
      [0.0, -0.22],   // 3: 后单原子桥 (C7)
      [-0.90, 0.98],  // 4: 前三原子桥左
      [0.0, 1.44],    // 5: 前三原子桥中
      [0.90, 0.98],   // 6: 前三原子桥右
    ],
    edges: [
      [0, 2], [1, 2],
      [0, 3], [1, 3],
      [0, 4], [4, 5], [5, 6], [6, 1],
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

interface HeliceneChain {
  rings: number[][]; // m >= 5 ordered 6-cycles
  inner: number[]; // m - 1 inner rim vertices
  outer: number[]; // m - 1 radial spoke outer vertices
  allCoreIds: number[];
}

/**
 * 纯图论识别正螺烯（[m]Helicene, m >= 5）：
 * 1. 所有 6 元简单环的环-环对偶图严格为单链路径（排除芘/晕苯/三亚苯等平面簇状稠环）；
 * 2. 每个内部环的两个稠合边在一侧仅相隔 1 根键（内缘）、另一侧相隔 3 根键（外缘）（排除线型并苯）；
 * 3. 内缘顶点连续成键形成单调螺旋路径（排除 Z 字型菲/屈/苉）。
 */
function detectHeliceneChain(
  heavyIds: number[],
  adj: Map<number, Set<number>>
): HeliceneChain | null {
  if (heavyIds.length < 22 || heavyIds.length > 64) return null;
  const seenKey = new Set<string>();
  const sixRings: number[][] = [];
  const adjArr = new Map<number, number[]>();
  for (const id of heavyIds) adjArr.set(id, Array.from(adj.get(id) ?? []));

  // 搜索全部 6 元基本环（限制每个原子最多 3 个重原子邻居的环骨架，避免外围大取代基）
  const ringCandidateSet = new Set<number>(
    heavyIds.filter((id) => (adj.get(id)?.size ?? 0) >= 2 && (adj.get(id)?.size ?? 0) <= 3)
  );
  const dfs6 = (start: number, cur: number, path: number[], visited: Set<number>) => {
    if (path.length === 6) {
      if (adj.get(cur)?.has(start)) {
        // 确认无弦（真正 6 元基本环）
        let hasChord = false;
        for (let i = 0; i < 6 && !hasChord; i++) {
          for (let j = i + 2; j < 6; j++) {
            if (i === 0 && j === 5) continue;
            if (adj.get(path[i])?.has(path[j])) {
              hasChord = true;
              break;
            }
          }
        }
        if (!hasChord) {
          const key = [...path].sort((a, b) => a - b).join(',');
          if (!seenKey.has(key)) {
            seenKey.add(key);
            sixRings.push([...path]);
          }
        }
      }
      return;
    }
    for (const nb of adjArr.get(cur) ?? []) {
      if (nb < start || !ringCandidateSet.has(nb) || visited.has(nb)) continue;
      visited.add(nb);
      path.push(nb);
      dfs6(start, nb, path, visited);
      path.pop();
      visited.delete(nb);
    }
  };
  for (const id of heavyIds) {
    if (!ringCandidateSet.has(id)) continue;
    dfs6(id, id, [id], new Set([id]));
    if (sixRings.length > 24) return null;
  }
  if (sixRings.length < 5) return null;

  // 构建 6 元环对偶图：两环恰好共享 2 个相邻顶点（一条稠合边）则相连
  const m = sixRings.length;
  const dualAdj: number[][] = Array.from({ length: m }, () => []);
  const sharedEdge = new Map<string, [number, number]>();
  for (let i = 0; i < m; i++) {
    const si = new Set(sixRings[i]);
    for (let j = i + 1; j < m; j++) {
      const sh = sixRings[j].filter((v) => si.has(v));
      if (sh.length === 2 && adj.get(sh[0])?.has(sh[1])) {
        dualAdj[i].push(j);
        dualAdj[j].push(i);
        sharedEdge.set(`${i}:${j}`, [sh[0], sh[1]]);
        sharedEdge.set(`${j}:${i}`, [sh[0], sh[1]]);
      } else if (sh.length >= 2) {
        return null;
      }
    }
  }
  // 必须是单链路径（2 个端环度=1，其余 m-2 个环度=2）
  const ends: number[] = [];
  for (let i = 0; i < m; i++) {
    if (dualAdj[i].length === 1) ends.push(i);
    else if (dualAdj[i].length !== 2) return null;
  }
  if (ends.length !== 2) return null;

  // 沿对偶路径排出有序环列表
  const order: number[] = [ends[0]];
  let prev = -1;
  let cur = ends[0];
  while (order.length < m) {
    const nxt = dualAdj[cur].find((x) => x !== prev);
    if (nxt === undefined) return null;
    order.push(nxt);
    prev = cur;
    cur = nxt;
  }

  // 检查内缘 1 键连续连接
  const ringDist = (cycle: number[], u: number, v: number): number => {
    const iu = cycle.indexOf(u);
    const iv = cycle.indexOf(v);
    if (iu < 0 || iv < 0) return 99;
    const d = Math.abs(iu - iv);
    return Math.min(d, cycle.length - d);
  };
  const spokes: Array<[number, number]> = [];
  for (let k = 0; k < m - 1; k++) {
    spokes.push(sharedEdge.get(`${order[k]}:${order[k + 1]}`)!);
  }
  const inner: number[] = new Array(m - 1);
  const outer: number[] = new Array(m - 1);
  for (let k = 0; k < m - 2; k++) {
    const rMid = sixRings[order[k + 1]];
    const [a0, b0] = spokes[k];
    const [a1, b1] = spokes[k + 1];
    // 找距离为 1 的一对（内缘）
    let foundPair: [number, number] | null = null;
    for (const u of [a0, b0]) {
      for (const v of [a1, b1]) {
        if (ringDist(rMid, u, v) === 1) {
          foundPair = [u, v];
          break;
        }
      }
      if (foundPair) break;
    }
    if (!foundPair) return null;
    const [in0, in1] = foundPair;
    const out0 = in0 === a0 ? b0 : a0;
    const out1 = in1 === a1 ? b1 : a1;
    if (ringDist(rMid, out0, out1) !== 3) return null; // 排除线型并苯
    if (k === 0) {
      inner[0] = in0;
      outer[0] = out0;
    } else if (inner[k] !== in0) {
      return null; // Z 字交替转向（如苉/屈），不是螺旋螺烯！
    }
    inner[k + 1] = in1;
    outer[k + 1] = out1;
  }

  const allCoreSet = new Set<number>();
  for (const r of sixRings) for (const v of r) allCoreSet.add(v);
  return {
    rings: order.map((idx) => sixRings[idx]),
    inner,
    outer,
    allCoreIds: Array.from(allCoreSet),
  };
}

/** 根据螺旋链生成各环等大规则正六边形的 3D 螺旋斜投影 2D 坐标（IUPAC 2006 螺烯交叠规范，单位键长） */
/**
 * 对外暴露的 [m]螺烯图论识别：纯碳、6 元环对偶单链、内缘单键连续、分子式 C_{4m+2}H_{2m+4}。
 * 供离线命名 / 导入标题解析使用，避免被通用公式兜底成 "C26H16"。
 */
/**
 * 将笼状/螺烯立体提示安全地写入 OCL Molecule：
 * - Wedge/Dash 只能施加在单键上；OCL 的 Up/Down 键型会覆盖双键键级，
 *   把 Bold 或双键误写成 Down 会导致双键消失、分子式凭空多 2/4 个氢（六螺烯 C26H16 → C26H18/C26H20）。
 * - Bold 仅用于下游图面渲染，由 applyCageLayoutToGraph 保留键级后重标，不写入 Molfile。
 */
export function applyCageStereoToOclMolecule(
  MoleculeClass: {
    cBondTypeSingle: number;
    cBondTypeUp: number;
    cBondTypeDown: number;
  },
  mol: {
    getAllBonds: () => number;
    getBondAtom: (which: 0 | 1, bond: number) => number;
    getBondType: (bond: number) => number;
    setBondType: (bond: number, type: number) => void;
  },
  stereoEdges: ReadonlyArray<{ from: number; to: number; stereo: 'Wedge' | 'Dash' | 'Bold' }> | null | undefined
): void {
  if (!stereoEdges) return;
  const nBonds = mol.getAllBonds();
  for (const edge of stereoEdges) {
    if (edge.stereo !== 'Wedge' && edge.stereo !== 'Dash') continue;
    const a = edge.from - 1;
    const b = edge.to - 1;
    for (let j = 0; j < nBonds; j++) {
      const b0 = mol.getBondAtom(0, j);
      const b1 = mol.getBondAtom(1, j);
      if ((b0 === a && b1 === b) || (b0 === b && b1 === a)) {
        if (mol.getBondType(j) !== MoleculeClass.cBondTypeSingle) break;
        mol.setBondType(j, edge.stereo === 'Wedge' ? MoleculeClass.cBondTypeUp : MoleculeClass.cBondTypeDown);
        break;
      }
    }
  }
}

export function detectHeliceneOrder(
  graph: Pick<ChemGraph, 'atoms' | 'bonds'>
): number | null {
  const heavy = graph.atoms.filter((a) => a.atomic_num > 1);
  if (heavy.length < 18 || heavy.some((a) => a.atomic_num !== 6)) return null;
  const heavyIds = heavy.map((a) => a.id);
  const idSet = new Set(heavyIds);
  const adj = new Map<number, Set<number>>();
  for (const id of heavyIds) adj.set(id, new Set());
  for (const b of graph.bonds) {
    if (idSet.has(b.from) && idSet.has(b.to)) {
      adj.get(b.from)?.add(b.to);
      adj.get(b.to)?.add(b.from);
    }
  }
  const chain = detectHeliceneChain(heavyIds, adj);
  if (!chain) return null;
  const m = chain.rings.length;
  // [m]Helicene 分子式 C_{4m+2}H_{2m+4}；排除饱和/部分氢化类似骨架
  const f = computeSummary(graph as ChemGraph).formula;
  if (f !== 'C' + (4 * m + 2) + 'H' + (2 * m + 4)) return null;
  return m;
}

function computeHeliceneSpiralCoords(
  chain: HeliceneChain,
  adj: Map<number, Set<number>>
): Map<number, [number, number]> {
  const { rings, inner, outer } = chain;
  const m = rings.length;
  const coords = new Map<number, [number, number]>();
  const depthT = new Map<number, number>();

  const dTheta = Math.PI / 3; // 严格 60° 规则正六边形步进
  const thetaStart = -Math.PI / 2 - ((m - 2) * dTheta) / 2;

  // 1. 放置全部径向稠合边 (inner[k], outer[k])，rIn=1, rOut=2 保证所有六边形严格等边长=1
  for (let k = 0; k < m - 1; k++) {
    const th = thetaStart + k * dTheta;
    coords.set(inner[k], [Math.cos(th), Math.sin(th)]);
    coords.set(outer[k], [2 * Math.cos(th), 2 * Math.sin(th)]);
    depthT.set(inner[k], k + 1);
    depthT.set(outer[k], k + 1);
  }

  // 辅助：在环 ring 中沿不含禁点的路径从 startId 走到 endId，返回中间顶点序列
  const walkRingBetween = (ring: number[], startId: number, endId: number, forbid: Set<number>): number[] => {
    const iA = ring.indexOf(startId);
    if (iA < 0) return [];
    const step = (dir: 1 | -1): number[] | null => {
      const seq: number[] = [];
      let idx = (iA + dir + ring.length) % ring.length;
      while (ring[idx] !== endId && seq.length < ring.length) {
        if (forbid.has(ring[idx])) return null;
        seq.push(ring[idx]);
        idx = (idx + dir + ring.length) % ring.length;
      }
      return ring[idx] === endId ? seq : null;
    };
    return step(1) ?? step(-1) ?? [];
  };

  // 2. 放置中间环 R1..R_{m-2} 的外弧 2 顶点（严格正六边形解析坐标：2e^{iθ_k} + e^{iθ_{k+1}} 与 e^{iθ_k} + 2e^{iθ_{k+1}}）
  for (let k = 0; k < m - 2; k++) {
    const rMid = rings[k + 1];
    const thA = thetaStart + k * dTheta;
    const thB = thetaStart + (k + 1) * dTheta;
    const arcIds = walkRingBetween(rMid, outer[k], outer[k + 1], new Set([inner[k], inner[k + 1]]));
    if (arcIds.length === 2) {
      coords.set(arcIds[0], [2 * Math.cos(thA) + Math.cos(thB), 2 * Math.sin(thA) + Math.sin(thB)]);
      coords.set(arcIds[1], [Math.cos(thA) + 2 * Math.cos(thB), Math.sin(thA) + 2 * Math.sin(thB)]);
      depthT.set(arcIds[0], k + 1 + 1 / 3);
      depthT.set(arcIds[1], k + 1 + 2 / 3);
    }
  }

  // 3. 放置两端环 R0 与 R_{m-1} 为严格正六边形（与中间环同一解析网格，使 [6]/[7]Helicene 自然螺旋回绕交叠）
  const placeTerminalHex = (
    ring: number[],
    inId: number,
    outId: number,
    thSpoke: number,
    thExt: number,
    tSpoke: number,
    tExt: number
  ) => {
    const iIn = ring.indexOf(inId);
    if (iIn < 0) return;
    // 取从 inId 到 outId 绕行外侧的 4 顶点路径（跳过直接相连的 spoke 边）
    const walkLong = (dir: 1 | -1): number[] => {
      const s: number[] = [];
      let idx = (iIn + dir + ring.length) % ring.length;
      while (ring[idx] !== outId && s.length < ring.length) {
        s.push(ring[idx]);
        idx = (idx + dir + ring.length) % ring.length;
      }
      return s;
    };
    const s1 = walkLong(1);
    const s2 = walkLong(-1);
    const seq = s1.length === 4 ? s1 : s2;
    // seq 长度为 4：[inExt, outExt, arcNearExt, arcNearOut]
    if (seq.length === 4) {
      coords.set(seq[0], [Math.cos(thExt), Math.sin(thExt)]);
      coords.set(seq[1], [2 * Math.cos(thExt), 2 * Math.sin(thExt)]);
      coords.set(seq[2], [2 * Math.cos(thExt) + Math.cos(thSpoke), 2 * Math.sin(thExt) + Math.sin(thSpoke)]);
      coords.set(seq[3], [Math.cos(thExt) + 2 * Math.cos(thSpoke), Math.sin(thExt) + 2 * Math.sin(thSpoke)]);
      depthT.set(seq[0], tExt);
      depthT.set(seq[1], tExt);
      depthT.set(seq[2], tExt + (tSpoke - tExt) * (1 / 3));
      depthT.set(seq[3], tExt + (tSpoke - tExt) * (2 / 3));
    }
  };
  placeTerminalHex(rings[0], inner[0], outer[0], thetaStart, thetaStart - dTheta, 1, 0);
  placeTerminalHex(
    rings[m - 1],
    inner[m - 2],
    outer[m - 2],
    thetaStart + (m - 2) * dTheta,
    thetaStart + (m - 1) * dTheta,
    m - 1,
    m
  );

  // 4. 沿螺旋深度施加温和斜投影偏移：既保持全部苯环几乎正六边形（零梯形畸变），又让前景终环清晰压过后端终环形成真实交叠
  const sx = -0.095;
  const sy = 0.08;
  const tMid = m * 0.5;
  for (const id of chain.allCoreIds) {
    const p = coords.get(id) ?? [0, 0];
    const dt = (depthT.get(id) ?? tMid) - tMid;
    coords.set(id, [p[0] + sx * dt, p[1] + sy * dt]);
  }
  void adj;
  return coords;
}

/** 返回当前分子匹配到的笼状模板或正螺烯的示意立体键（显示用） */
export function computeCageStereoBonds(
  atoms: SimpleAtom[],
  bonds: SimpleBond[]
): Array<{ from: number; to: number; stereo: 'Wedge' | 'Dash' | 'Bold' }> | null {
  const heavy = atoms.filter((a) => a.atomic_num !== 1);
  if (heavy.length < 4 || heavy.length > 64) return null;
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
  // 螺烯（[5]/[6]/[7]Helicene）：将最前端终环的外侧 3 条边标为粗楔 Bold，呈现清晰螺旋交叠立体层次
  const heli = detectHeliceneChain(heavyIds, adj);
  if (heli) {
    const lastRing = heli.rings[heli.rings.length - 1];
    const spokeLast = new Set([heli.inner[heli.inner.length - 1], heli.outer[heli.outer.length - 1]]);
    const boldEdges: Array<{ from: number; to: number; stereo: 'Wedge' | 'Dash' | 'Bold' }> = [];
    for (let i = 0; i < lastRing.length; i++) {
      const u = lastRing[i];
      const v = lastRing[(i + 1) % lastRing.length];
      if (!spokeLast.has(u) && !spokeLast.has(v)) {
        boldEdges.push({ from: u, to: v, stereo: 'Bold' });
      }
    }
    return boldEdges.length > 0 ? boldEdges : null;
  }
  return null;
}

export interface HelicalChiralityInfo {
  label: 'P' | 'M';
  ringCount: number;
  center: [number, number];
  tooltip: string;
}

/**
 * 依据 IUPAC 螺旋手性定义（Helicity, P/M）检测正螺烯（[m]helicene, m >= 5）的立体构型：
 * - 沿螺旋轴从近端（前景）向远端（背景）观察：顺时针为 (P)（plus / 右手螺旋），逆时针为 (M)（minus / 左手螺旋）；
 * - 优先使用非共面 3D 坐标直接计算右手/左手螺旋旋向；
 * - 若仅有 2D 投影，则结合终环上的前景/背景立体键（Bold/Wedge/Dash，或默认螺旋前景终环）与 2D 环心序列屏幕转向严格判定。
 */
export function detectHelicalChirality(
  atoms: Array<{ id: number; atomic_num: number; pos_2d?: [number, number]; pos_3d?: [number, number, number] | null }>,
  bonds: Array<{ from: number; to: number; stereo?: string }>
): HelicalChiralityInfo | null {
  const heavy = atoms.filter((a) => a.atomic_num !== 1);
  if (heavy.length < 20 || heavy.length > 64) return null;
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
  const heli = detectHeliceneChain(heavyIds, adj);
  if (!heli) return null;

  const atomById = new Map(atoms.map((a) => [a.id, a]));
  const m = heli.rings.length;
  const ringCenters2d: Array<[number, number]> = heli.rings.map((ring) => {
    let sx = 0;
    let sy = 0;
    let cnt = 0;
    for (const id of ring) {
      const p = atomById.get(id)?.pos_2d;
      if (p) {
        sx += p[0];
        sy += p[1];
        cnt++;
      }
    }
    return cnt > 0 ? [sx / cnt, sy / cnt] : [0, 0];
  });
  const cx = ringCenters2d.reduce((s, p) => s + p[0], 0) / m;
  const cy = ringCenters2d.reduce((s, p) => s + p[1], 0) / m;

  // 1. 若存在有效非共面 3D 坐标，直接按右手坐标系计算螺旋手性（与观察方向无关）
  const has3d = heli.allCoreIds.every((id) => {
    const p3 = atomById.get(id)?.pos_3d;
    return Boolean(p3 && Number.isFinite(p3[0]) && Number.isFinite(p3[1]) && Number.isFinite(p3[2]));
  });
  let label: 'P' | 'M' | null = null;
  if (has3d) {
    const c3d: Array<[number, number, number]> = heli.rings.map((ring) => {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const id of ring) {
        const p = atomById.get(id)!.pos_3d!;
        sx += p[0];
        sy += p[1];
        sz += p[2];
      }
      return [sx / ring.length, sy / ring.length, sz / ring.length];
    });
    const ax = c3d[m - 1][0] - c3d[0][0];
    const ay = c3d[m - 1][1] - c3d[0][1];
    const az = c3d[m - 1][2] - c3d[0][2];
    const aLen = Math.hypot(ax, ay, az);
    const ox = c3d.reduce((s, p) => s + p[0], 0) / m;
    const oy = c3d.reduce((s, p) => s + p[1], 0) / m;
    const oz = c3d.reduce((s, p) => s + p[2], 0) / m;
    if (aLen > 0.35) {
      let signedVolume = 0;
      for (let i = 0; i < m - 1; i++) {
        const r1x = c3d[i][0] - ox;
        const r1y = c3d[i][1] - oy;
        const r1z = c3d[i][2] - oz;
        const r2x = c3d[i + 1][0] - ox;
        const r2y = c3d[i + 1][1] - oy;
        const r2z = c3d[i + 1][2] - oz;
        const crx = r1y * r2z - r1z * r2y;
        const cry = r1z * r2x - r1x * r2z;
        const crz = r1x * r2y - r1y * r2x;
        signedVolume += crx * ax + cry * ay + crz * az;
      }
      if (Math.abs(signedVolume) > 1e-3) {
        label = signedVolume > 0 ? 'P' : 'M';
      }
    }
  }

  // 2. 2D 投影判定：检查终环上的前景(Bold/Wedge)/背景(Dash)立体键 + 屏幕转向
  if (!label) {
    let screenSweep = 0; // 屏幕坐标系 y 向下：正值 = 顺时针，负值 = 逆时针（从 R_0 走到 R_{m-1}）
    for (let i = 0; i < m - 1; i++) {
      const a1 = Math.atan2(ringCenters2d[i][1] - cy, ringCenters2d[i][0] - cx);
      const a2 = Math.atan2(ringCenters2d[i + 1][1] - cy, ringCenters2d[i + 1][0] - cx);
      let d = a2 - a1;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      screenSweep += d;
    }
    if (Math.abs(screenSweep) < 0.2) return null;

    const r0Set = new Set(heli.rings[0]);
    const rLastSet = new Set(heli.rings[m - 1]);
    let r0Score = 0;
    let rLastScore = 0;
    for (const b of bonds) {
      const inR0 = r0Set.has(b.from) && r0Set.has(b.to);
      const inRLast = rLastSet.has(b.from) && rLastSet.has(b.to);
      if (b.stereo === 'Bold' || b.stereo === 'Wedge') {
        if (inR0) r0Score += 1;
        if (inRLast) rLastScore += 1;
      } else if (b.stereo === 'Dash') {
        if (inR0) r0Score -= 1;
        if (inRLast) rLastScore -= 1;
      }
    }
    // 默认（无显式立体键时）：computeCageStereoBonds 将 rings[m-1] 置于前景
    const frontIsLast = rLastScore >= r0Score;
    // 从前景（近端）走向背景（远端）的屏幕转向：顺时针 (>0) = P，逆时针 (<0) = M
    const nearToFarScreenSweep = frontIsLast ? -screenSweep : screenSweep;
    label = nearToFarScreenSweep > 0 ? 'P' : 'M';
  }

  return {
    label,
    ringCount: m,
    center: [cx, cy],
    tooltip:
      label === 'P'
        ? `螺旋手性 (P)（右手螺旋 · [${m}]helicene，沿轴从近端向远端顺时针旋转）`
        : `螺旋手性 (M)（左手螺旋 · [${m}]helicene，沿轴从近端向远端逆时针旋转）`,
  };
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
    const scale = r > 1e-6 ? (Math.pow(r, 0.55) / r) * radiusPx : 0;
    out[id] = [
      Math.round((310 + x * scale) * 100) / 100,
      Math.round((240 + y * scale) * 100) / 100,
    ];
  }
  return out;
}

/**
 * 通用三维桥环 / 笼状分子 3D 距离几何嵌入 + 最优视角正交投影生成器（绝不依赖分子名白名单）：
 * - 按 IUPAC 桥环定义：在 2-core 环系中，若存在两个最小环共享 >= 3 个原子（即 >= 2 条连续键，
 *   严格区分于萘/甾体等共享 2 原子的平面并环），即判定为真实三维桥环/笼状骨架（如 P4O6、P4O10、
 *   双环[3.2.1]辛烷、双环[3.3.1]壬烷、扭曲烷、任意手绘 3D 笼）。
 * - 对 2-core 执行确定性 3D 弹簧 + 1-3 键角 + 非键排斥嵌入，并在 Fibonacci 半球采样 36 个观察视角，
 *   选取原子净空最大、交叉最少的正交 2D 投影，再统一缩放至标准键长。
 */
function computeGeneralBridgedCageCore(
  heavyIds: number[],
  adj: Map<number, Set<number>>
): { coreIds: number[]; coreCoords: Map<number, [number, number]> } | null {
  // 1. 剥离末端枝干，提取 2-core（所有度数 >= 2 的环系核心）
  const deg = new Map<number, number>();
  for (const id of heavyIds) deg.set(id, adj.get(id)?.size ?? 0);
  const alive = new Set<number>(heavyIds);
  const peelQ: number[] = [];
  for (const id of heavyIds) {
    if ((deg.get(id) ?? 0) < 2) peelQ.push(id);
  }
  while (peelQ.length > 0) {
    const u = peelQ.shift()!;
    if (!alive.has(u)) continue;
    alive.delete(u);
    for (const nb of adj.get(u) ?? []) {
      if (!alive.has(nb)) continue;
      const nd = (deg.get(nb) ?? 1) - 1;
      deg.set(nb, nd);
      if (nd < 2) peelQ.push(nb);
    }
  }
  const coreIds = Array.from(alive);
  if (coreIds.length < 5 || coreIds.length > 48) return null;

  const coreSet = new Set(coreIds);
  const coreAdj = new Map<number, number[]>();
  const coreEdges: Array<[number, number]> = [];
  for (const id of coreIds) {
    const nbs = Array.from(adj.get(id) ?? []).filter((x) => coreSet.has(x));
    coreAdj.set(id, nbs);
    for (const nb of nbs) {
      if (id < nb) coreEdges.push([id, nb]);
    }
  }
  // 需至少为单连通且环数 >= 2
  const visited = new Set<number>([coreIds[0]]);
  const bfsQ = [coreIds[0]];
  while (bfsQ.length > 0) {
    const u = bfsQ.shift()!;
    for (const v of coreAdj.get(u) ?? []) {
      if (!visited.has(v)) {
        visited.add(v);
        bfsQ.push(v);
      }
    }
  }
  if (visited.size !== coreIds.length) return null;
  const cyclomatic = coreEdges.length - coreIds.length + 1;
  if (cyclomatic < 2) return null;

  // 2. 提取每条边的最小环（3..8 元），检查是否存在两环共享 >= 3 个原子（IUPAC 桥环判据）
  const ringSets: Array<Set<number>> = [];
  const seenRingKeys = new Set<string>();
  for (const [start, goal] of coreEdges) {
    const prev = new Map<number, number | null>([[start, null]]);
    const dist = new Map<number, number>([[start, 0]]);
    const q = [start];
    let found = false;
    while (q.length > 0 && !found) {
      const u = q.shift()!;
      const d = dist.get(u)!;
      if (d >= 7) continue;
      for (const v of coreAdj.get(u) ?? []) {
        if (u === start && v === goal) continue;
        if (prev.has(v)) continue;
        prev.set(v, u);
        dist.set(v, d + 1);
        if (v === goal) {
          found = true;
          break;
        }
        q.push(v);
      }
    }
    if (!found) continue;
    const ring: number[] = [];
    let cur: number | null = goal;
    while (cur !== null) {
      ring.push(cur);
      cur = prev.get(cur) ?? null;
    }
    if (ring.length < 3 || ring.length > 8) continue;
    const key = [...ring].sort((a, b) => a - b).join(',');
    if (seenRingKeys.has(key)) continue;
    seenRingKeys.add(key);
    ringSets.push(new Set(ring));
  }

  let isBridgedCage = false;
  for (let i = 0; i < ringSets.length && !isBridgedCage; i++) {
    for (let j = i + 1; j < ringSets.length; j++) {
      let shared = 0;
      for (const v of ringSets[i]) {
        if (ringSets[j].has(v)) shared++;
      }
      if (shared >= 3) {
        isBridgedCage = true;
        break;
      }
    }
  }
  if (!isBridgedCage) return null;

  // 3. 确定性 3D 距离几何弹簧嵌入（单位理想键长 1.0，1-3 键角撑开，非键排斥）
  const n = coreIds.length;
  const idxOf = new Map<number, number>();
  coreIds.forEach((id, i) => idxOf.set(id, i));
  const pos3: Array<[number, number, number]> = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = golden * i;
    pos3.push([Math.cos(th) * r * 1.4, y * 1.4, Math.sin(th) * r * 1.4]);
  }
  const edgeIdx: Array<[number, number]> = coreEdges.map(([u, v]) => [idxOf.get(u)!, idxOf.get(v)!]);
  const nbrIdx: number[][] = coreIds.map((id) => (coreAdj.get(id) ?? []).map((v) => idxOf.get(v)!));
  const bondedSet = new Set(edgeIdx.map(([u, v]) => (u < v ? `${u}-${v}` : `${v}-${u}`)));

  const TARGET_13 = Math.sqrt(2 - 2 * Math.cos((109.5 * Math.PI) / 180)); // ~1.633
  for (let iter = 0; iter < 150; iter++) {
    const forces: Array<[number, number, number]> = Array.from({ length: n }, () => [0, 0, 0]);
    for (const [u, v] of edgeIdx) {
      const dx = pos3[v][0] - pos3[u][0];
      const dy = pos3[v][1] - pos3[u][1];
      const dz = pos3[v][2] - pos3[u][2];
      const d = Math.hypot(dx, dy, dz) || 1e-4;
      const diff = (d - 1.0) * 0.36;
      const fx = (dx / d) * diff;
      const fy = (dy / d) * diff;
      const fz = (dz / d) * diff;
      forces[u][0] += fx; forces[u][1] += fy; forces[u][2] += fz;
      forces[v][0] -= fx; forces[v][1] -= fy; forces[v][2] -= fz;
    }
    for (let c = 0; c < n; c++) {
      const nbs = nbrIdx[c];
      for (let a = 0; a < nbs.length; a++) {
        for (let b = a + 1; b < nbs.length; b++) {
          const u = nbs[a];
          const v = nbs[b];
          const dx = pos3[v][0] - pos3[u][0];
          const dy = pos3[v][1] - pos3[u][1];
          const dz = pos3[v][2] - pos3[u][2];
          const d = Math.hypot(dx, dy, dz) || 1e-4;
          if (d < TARGET_13) {
            const push = (TARGET_13 - d) * 0.16;
            const fx = (dx / d) * push;
            const fy = (dy / d) * push;
            const fz = (dz / d) * push;
            forces[u][0] -= fx; forces[u][1] -= fy; forces[u][2] -= fz;
            forces[v][0] += fx; forces[v][1] += fy; forces[v][2] += fz;
          }
        }
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (bondedSet.has(`${i}-${j}`)) continue;
        const dx = pos3[j][0] - pos3[i][0];
        const dy = pos3[j][1] - pos3[i][1];
        const dz = pos3[j][2] - pos3[i][2];
        const d = Math.hypot(dx, dy, dz) || 1e-4;
        if (d < 1.55) {
          const push = (1.55 - d) * 0.14;
          const fx = (dx / d) * push;
          const fy = (dy / d) * push;
          const fz = (dz / d) * push;
          forces[i][0] -= fx; forces[i][1] -= fy; forces[i][2] -= fz;
          forces[j][0] += fx; forces[j][1] += fy; forces[j][2] += fz;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      pos3[i][0] += Math.max(-0.25, Math.min(0.25, forces[i][0]));
      pos3[i][1] += Math.max(-0.25, Math.min(0.25, forces[i][1]));
      pos3[i][2] += Math.max(-0.25, Math.min(0.25, forces[i][2]));
    }
  }

  // 居中
  let cx = 0; let cy = 0; let cz = 0;
  for (const p of pos3) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= n; cy /= n; cz /= n;
  for (const p of pos3) { p[0] -= cx; p[1] -= cy; p[2] -= cz; }

  // 4. 在 Fibonacci 半球采样 36 个观察方向，选取 2D 原子净空最大且跨键最少的等轴测正交投影
  let bestScore = -Infinity;
  let best2D: Array<[number, number]> = pos3.map((p) => [p[0], p[1]]);
  const segCross = (
    ax: number, ay: number, bx: number, by: number,
    px: number, py: number, qx: number, qy: number
  ): boolean => {
    const ccw = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) =>
      (y3 - y1) * (x2 - x1) - (y2 - y1) * (x3 - x1);
    const d1 = ccw(ax, ay, bx, by, px, py);
    const d2 = ccw(ax, ay, bx, by, qx, qy);
    const d3 = ccw(px, py, qx, qy, ax, ay);
    const d4 = ccw(px, py, qx, qy, bx, by);
    return ((d1 > 1e-4 && d2 < -1e-4) || (d1 < -1e-4 && d2 > 1e-4)) &&
      ((d3 > 1e-4 && d4 < -1e-4) || (d3 < -1e-4 && d4 > 1e-4));
  };

  for (let s = 0; s < 36; s++) {
    const vz = (s + 0.5) / 36;
    const vr = Math.sqrt(Math.max(0, 1 - vz * vz));
    const phi = golden * s;
    const vx = Math.cos(phi) * vr;
    const vy = Math.sin(phi) * vr;
    // 构造与视线正交的投影基 (ux, uy)
    const ref: [number, number, number] = Math.abs(vz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let ux = vy * ref[2] - vz * ref[1];
    let uy = vz * ref[0] - vx * ref[2];
    let uz = vx * ref[1] - vy * ref[0];
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen; uy /= uLen; uz /= uLen;
    const wx = vy * uz - vz * uy;
    const wy = vz * ux - vx * uz;
    const wz = vx * uy - vy * ux;

    const proj: Array<[number, number]> = pos3.map((p) => [
      p[0] * ux + p[1] * uy + p[2] * uz,
      p[0] * wx + p[1] * wy + p[2] * wz,
    ]);
    let minPairDist = Infinity;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d = Math.hypot(proj[j][0] - proj[i][0], proj[j][1] - proj[i][1]);
        if (d < minPairDist) minPairDist = d;
      }
    }
    let minEdgeLen = Infinity;
    for (const [u, v] of edgeIdx) {
      const d = Math.hypot(proj[v][0] - proj[u][0], proj[v][1] - proj[u][1]);
      if (d < minEdgeLen) minEdgeLen = d;
    }
    let crossings = 0;
    for (let i = 0; i < edgeIdx.length; i++) {
      const [a, b] = edgeIdx[i];
      for (let j = i + 1; j < edgeIdx.length; j++) {
        const [p, q] = edgeIdx[j];
        if (a === p || a === q || b === p || b === q) continue;
        if (segCross(proj[a][0], proj[a][1], proj[b][0], proj[b][1], proj[p][0], proj[p][1], proj[q][0], proj[q][1])) {
          crossings++;
        }
      }
    }
    const score = minPairDist * 4.0 + minEdgeLen * 2.5 - crossings * 0.18;
    if (score > bestScore) {
      bestScore = score;
      best2D = proj;
    }
  }

  // 归一化到平均键长 = 1.0
  let sumEdge = 0;
  for (const [u, v] of edgeIdx) {
    sumEdge += Math.hypot(best2D[v][0] - best2D[u][0], best2D[v][1] - best2D[u][1]);
  }
  const avgEdge = edgeIdx.length > 0 ? sumEdge / edgeIdx.length : 1;
  const invAvg = avgEdge > 1e-4 ? 1 / avgEdge : 1;
  const coreCoords = new Map<number, [number, number]>();
  coreIds.forEach((id, i) => {
    coreCoords.set(id, [best2D[i][0] * invAvg, best2D[i][1] * invAvg]);
  });
  return { coreIds, coreCoords };
}

export function computeCageLayoutCoords(
  atoms: SimpleAtom[],
  bonds: SimpleBond[],
  existingCoords?: Map<number, [number, number]>
): Record<number, [number, number]> | null {
  const heavy = atoms.filter((a) => a.atomic_num !== 1);
  if (heavy.length < 4 || heavy.length > 120) return null;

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

  const BOND_PX = 66;
  const pos = new Map<number, [number, number]>();
  let sumX = 0;
  let sumY = 0;

  if (matchedTpl && mapping) {
    // 1a. 命中经典教材模板：放置笼核心顶点
    for (let i = 0; i < mapping.length; i++) {
      const [tx, ty] = matchedTpl.coords[i];
      const x = tx * BOND_PX;
      const y = ty * BOND_PX;
      pos.set(mapping[i], [x, y]);
      sumX += x;
      sumY += y;
    }
  } else {
    // 1b. 正螺烯（[5]/[6]/[7]Helicene 等）展开螺旋无畸变 2D 投影
    const heliChain = detectHeliceneChain(heavyIds, adj);
    if (heliChain) {
      const heliCoords = computeHeliceneSpiralCoords(heliChain, adj);
      mapping = heliChain.allCoreIds;
      for (const id of mapping) {
        const [tx, ty] = heliCoords.get(id)!;
        const x = tx * BOND_PX;
        const y = ty * BOND_PX;
        pos.set(id, [x, y]);
        sumX += x;
        sumY += y;
      }
    } else {
      // 1c. 通用手绘三维桥环/笼状分子回退（如 P4O6、P4O10、双环[3.2.1]辛烷、扭曲烷等任意 3D 笼）
      const generalCore = computeGeneralBridgedCageCore(heavyIds, adj);
      if (!generalCore) return null;
      mapping = generalCore.coreIds;
      for (const id of mapping) {
        const [tx, ty] = generalCore.coreCoords.get(id)!;
        const x = tx * BOND_PX;
        const y = ty * BOND_PX;
        pos.set(id, [x, y]);
        sumX += x;
        sumY += y;
      }
    }
  }

  const cageSet = new Set<number>(mapping);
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

/**
 * 茂金属夹心配合物通用规范化（如二茂铁 Fe(η⁵-C5H5)2、二茂钴、二茂镍、二茂钌、十甲基二茂铁等）：
 * 1. 识别 PubChem 等数据源常见的离散碎片写法（2 × Cp•/Cp⁻ 五元全碳环 + 1 × 孤立过渡金属 M）；
 * 2. 将两个中性 Cp• 自由基与 M(0) 规范化为芳香 6π Cp⁻ + M²⁺（分子式与总电荷 100% 守恒），标记环键 is_aromatic；
 * 3. 写入两条 η⁵-Cp 多中心配位组（graph.coordination.multicenter_groups）；
 * 4. 施加经典教科书三明治透视投影布局（上下水平扁五边形 + 前景粗键 + 居中金属 M）。
 */
export function normalizeMetalloceneGraph(graph: ChemGraph): boolean {
  if (graph.atoms.length < 11) return false;
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, number[]>();
  const bondByPair = new Map<string, ChemGraph['bonds'][number]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
    const k = b.from < b.to ? `${b.from}|${b.to}` : `${b.to}|${b.from}`;
    bondByPair.set(k, b);
  }
  const getBond = (u: number, v: number) => bondByPair.get(u < v ? `${u}|${v}` : `${v}|${u}`);

  // 划分连通分量
  const visited = new Set<number>();
  const comps: number[][] = [];
  for (const a of graph.atoms) {
    if (visited.has(a.id)) continue;
    const comp: number[] = [];
    const stack = [a.id];
    visited.add(a.id);
    while (stack.length > 0) {
      const u = stack.pop()!;
      comp.push(u);
      for (const v of adj.get(u) ?? []) {
        if (!visited.has(v)) {
          visited.add(v);
          stack.push(v);
        }
      }
    }
    comps.push(comp);
  }
  if (comps.length !== 3) return false;

  // 找 1 个孤立过渡金属原子组件 + 2 个含 5 元全碳环戊二烯配体组件
  const metalComps = comps.filter(
    (c) => c.length === 1 && elementByNum(atomMap.get(c[0])?.atomic_num ?? 0).is_transition_metal
  );
  if (metalComps.length !== 1) return false;
  const metalAtom = atomMap.get(metalComps[0][0])!;
  const ringComps = comps.filter((c) => c !== metalComps[0]);
  if (ringComps.length !== 2) return false;

  interface CpLigandInfo {
    compIds: number[];
    ringIds: number[]; // 有序 5 元环碳原子 ID
    ringBonds: ChemGraph['bonds'][number][];
    activeCarbon: ChemGraph['atoms'][number] | null; // 自由基或负电荷碳
    isRadicalForm: boolean;
  }

  const extractCpRing = (compIds: number[]): CpLigandInfo | null => {
    const heavyCarbons = compIds.filter((id) => atomMap.get(id)?.atomic_num === 6);
    if (heavyCarbons.length < 5) return null;
    const compSet = new Set(compIds);
    // 在分量内寻找唯一 5 元全碳环
    const startCandidates = heavyCarbons.filter(
      (id) => (adj.get(id) ?? []).filter((nb) => compSet.has(nb) && atomMap.get(nb)?.atomic_num === 6).length >= 2
    );
    let foundCycle: number[] | null = null;
    for (const s of startCandidates) {
      const dfs = (cur: number, path: number[]) => {
        if (foundCycle) return;
        for (const nb of adj.get(cur) ?? []) {
          if (atomMap.get(nb)?.atomic_num !== 6) continue;
          if (path.length === 5) {
            if (nb === s) {
              foundCycle = [...path];
              return;
            }
            continue;
          }
          if (!path.includes(nb)) {
            dfs(nb, [...path, nb]);
          }
        }
      };
      dfs(s, [s]);
      if (foundCycle) break;
    }
    if (!foundCycle) return null;
    const ringIds: number[] = foundCycle;
    const ringBonds: ChemGraph['bonds'][number][] = [];
    let doubleCount = 0;
    let aromaticCount = 0;
    for (let i = 0; i < 5; i++) {
      const b = getBond(ringIds[i], ringIds[(i + 1) % 5]);
      if (!b) return null;
      ringBonds.push(b);
      if (b.order === 2) doubleCount += 1;
      if (b.is_aromatic) aromaticCount += 1;
    }
    const radAtoms = ringIds
      .map((id) => atomMap.get(id)!)
      .filter((a) => (a.radical_electrons ?? 0) === 1 && a.formal_charge === 0);
    const anionAtoms = ringIds
      .map((id) => atomMap.get(id)!)
      .filter((a) => a.formal_charge === -1);
    const isRadicalForm = radAtoms.length === 1 && anionAtoms.length === 0 && (doubleCount === 2 || aromaticCount === 5);
    const isAnionForm = anionAtoms.length === 1 && (doubleCount === 2 || aromaticCount === 5);
    if (!isRadicalForm && !isAnionForm) return null;

    return {
      compIds,
      ringIds,
      ringBonds,
      activeCarbon: isRadicalForm ? radAtoms[0] : anionAtoms[0],
      isRadicalForm,
    };
  };

  const cp1 = extractCpRing(ringComps[0]);
  const cp2 = extractCpRing(ringComps[1]);
  if (!cp1 || !cp2) return false;

  // 1. 电子态规范化：若为 PubChem 离散自由基写法 (2 Cp• + M(0))，转为 2 Cp⁻ (6π 芳香) + M²⁺（净电荷与分子式完全守恒）
  if (cp1.isRadicalForm && cp2.isRadicalForm && metalAtom.formal_charge === 0) {
    for (const cp of [cp1, cp2]) {
      if (cp.activeCarbon) {
        cp.activeCarbon.radical_electrons = 0;
        cp.activeCarbon.formal_charge = -1;
        cp.activeCarbon.lone_pairs = 1;
      }
    }
    metalAtom.formal_charge = 2;
    metalAtom.radical_electrons = 0;
  }
  for (const cp of [cp1, cp2]) {
    for (const b of cp.ringBonds) {
      b.is_aromatic = true;
    }
  }

  // 2. 写入标准 η⁵-Cp 多中心配位层（去重保留其余配位项）
  const existingMc = (graph.coordination?.multicenter_groups ?? []).filter(
    (g) => g.center_atom_id !== metalAtom.id
  );
  const nextIdBase = existingMc.reduce((m, g) => Math.max(m, g.id), 0) + 1;
  graph.coordination = {
    dative_bonds: graph.coordination?.dative_bonds ?? [],
    multicenter_groups: [
      ...existingMc,
      {
        id: nextIdBase,
        center_atom_id: metalAtom.id,
        ligand_atom_ids: [...cp1.ringIds],
        hapticity: 5,
        donated_electrons: 6,
        kind: 'Hapticity',
        label: 'η⁵-Cp',
      },
      {
        id: nextIdBase + 1,
        center_atom_id: metalAtom.id,
        ligand_atom_ids: [...cp2.ringIds],
        hapticity: 5,
        donated_electrons: 6,
        kind: 'Hapticity',
        label: 'η⁵-Cp',
      },
    ],
  };

  // 3. 教科书三明治夹心透视投影布局（轴比 > 2.2，自动触发 MoleculeSvg 透视纯实线椭圆 + 前景边加粗）
  const L = 64;
  const cx = 310;
  const cy = 240;
  metalAtom.pos_2d = [cx, cy];

  const layoutCpRing = (cp: CpLigandInfo, centerY: number) => {
    // 透视扁五边形：顶点 0 在正后方 (-90°)，顶点 2,3 构成正前方水平底边 (加粗 Bold)
    const rx = L * 0.94;
    const ry = L * 0.36;
    const angles = [
      -Math.PI / 2,
      -Math.PI / 2 + (2 * Math.PI) / 5,
      -Math.PI / 2 + (4 * Math.PI) / 5,
      -Math.PI / 2 + (6 * Math.PI) / 5,
      -Math.PI / 2 + (8 * Math.PI) / 5,
    ];
    const ringSet = new Set(cp.ringIds);
    for (let i = 0; i < 5; i++) {
      const a = atomMap.get(cp.ringIds[i])!;
      a.pos_2d = [
        Math.round((cx + rx * Math.cos(angles[i])) * 100) / 100,
        Math.round((centerY + ry * Math.sin(angles[i])) * 100) / 100,
      ];
    }
    // 清理旧立体键并对前景水平底边 (2–3) 施加 Bold 突出透视纵深
    for (const b of cp.ringBonds) b.stereo = 'None';
    const frontBond = getBond(cp.ringIds[2], cp.ringIds[3]);
    if (frontBond) frontBond.stereo = 'Bold';

    // 环外取代基（如甲基等）沿外向放射方向展开
    for (let i = 0; i < 5; i++) {
      const rid = cp.ringIds[i];
      const rp = atomMap.get(rid)!.pos_2d;
      const outDx = rp[0] - cx;
      const outDy = rp[1] - centerY;
      const outLen = Math.hypot(outDx, outDy) || 1;
      const ux = outDx / outLen;
      const uy = outDy / outLen;
      const extNeighbors = (adj.get(rid) ?? []).filter((nb) => !ringSet.has(nb));
      extNeighbors.forEach((nbId, idx) => {
        const na = atomMap.get(nbId);
        if (!na) return;
        const spread = extNeighbors.length > 1 ? (idx - (extNeighbors.length - 1) / 2) * 0.38 : 0;
        const c = Math.cos(spread);
        const s = Math.sin(spread);
        const ex = ux * c - uy * s;
        const ey = ux * s + uy * c;
        na.pos_2d = [
          Math.round((rp[0] + ex * L * 0.78) * 100) / 100,
          Math.round((rp[1] + ey * L * 0.78) * 100) / 100,
        ];
      });
    }
  };

  layoutCpRing(cp1, cy - L * 1.18);
  layoutCpRing(cp2, cy + L * 1.18);
  return true;
}

/**
 * 通用配合物自动装配与 2D 几何排版（零分子式硬编码）：
 * PubChem / SQLite 离线库中大量过渡金属配合物（如 K₃[Fe(CN)₆]、K₄[Fe(CN)₆]、[Co(NH₃)₆]Cl₃、K₂[PtCl₄]）
 * 以“完全断开的离子碎片”SMILES 存储。本函数检测单个游离过渡金属离子（度 0）+ 4 或 6 个相同单齿配体
 * （如 CN⁻、CO、NH₃、H₂O、Cl⁻/Br⁻/F⁻），自动补全 M–L 配位键并按标准八面体/平面四方几何排布，
 * 抗衡离子（K⁺/Na⁺/Cl⁻）整齐排列在左侧。
 */
function assembleDisconnectedCoordinationComplex(graph: ChemGraph): boolean {
  const isTM = (z: number) =>
    (z >= 21 && z <= 30) || (z >= 39 && z <= 48) || (z >= 72 && z <= 80);
  const isAlkaliOrAe = (z: number) =>
    z === 3 || z === 11 || z === 12 || z === 19 || z === 20 || z === 37 || z === 38 || z === 55 || z === 56;

  const deg = new Map<number, number>();
  for (const a of graph.atoms) deg.set(a.id, 0);
  for (const b of graph.bonds) {
    deg.set(b.from, (deg.get(b.from) ?? 0) + 1);
    deg.set(b.to, (deg.get(b.to) ?? 0) + 1);
  }

  const freeTms = graph.atoms.filter((a) => isTM(a.atomic_num) && (deg.get(a.id) ?? 0) === 0);
  if (freeTms.length !== 1) return false;
  const metal = freeTms[0];

  // 按连通分量拆分非金属碎片
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const seen = new Set<number>([metal.id]);
  const counterions: typeof graph.atoms = [];
  const ligands: Array<{ donorId: number; tailIds: number[]; sig: string }> = [];

  for (const a of graph.atoms) {
    if (seen.has(a.id)) continue;
    const comp: typeof graph.atoms = [];
    const stack = [a.id];
    seen.add(a.id);
    while (stack.length > 0) {
      const u = stack.pop()!;
      const node = graph.atoms.find((x) => x.id === u);
      if (node) comp.push(node);
      for (const v of adj.get(u) ?? []) {
        if (!seen.has(v)) {
          seen.add(v);
          stack.push(v);
        }
      }
    }
    if (comp.length === 1 && isAlkaliOrAe(comp[0].atomic_num)) {
      counterions.push(comp[0]);
      continue;
    }
    // 识别常见单齿配体：CN- (C#N), CO (C#O), H2O (O), NH3 (N), 卤离子 (F-/Cl-/Br-/I-)
    if (comp.length === 2) {
      const cAtom = comp.find((x) => x.atomic_num === 6);
      const nOrO = comp.find((x) => x.atomic_num === 7 || x.atomic_num === 8);
      if (cAtom && nOrO) {
        ligands.push({
          donorId: cAtom.id,
          tailIds: [nOrO.id],
          sig: `C#${nOrO.atomic_num}`,
        });
        continue;
      }
    } else if (comp.length === 1 && [7, 8, 9, 17, 35, 53].includes(comp[0].atomic_num)) {
      ligands.push({
        donorId: comp[0].id,
        tailIds: [],
        sig: `Z${comp[0].atomic_num}`,
      });
      continue;
    }
    // 其他未知复杂碎片则不强行装配
    return false;
  }

  if (ligands.length !== 4 && ligands.length !== 6) return false;
  const sig0 = ligands[0].sig;
  if (!ligands.every((l) => l.sig === sig0)) return false;

  // 把电荷合理归集到金属配离子上（总电荷严格守恒）
  let netLigandCharge = 0;
  let nextBondId = Math.max(0, ...graph.bonds.map((b) => b.id)) + 1;
  for (const lig of ligands) {
    const donor = graph.atoms.find((a) => a.id === lig.donorId);
    if (!donor) continue;
    if (donor.formal_charge < 0) {
      netLigandCharge += donor.formal_charge;
      donor.formal_charge = 0;
    }
    graph.bonds.push({
      id: nextBondId++,
      from: metal.id,
      to: donor.id,
      order: 1,
      stereo: 'None',
    });
  }
  metal.formal_charge = (metal.formal_charge || 0) + netLigandCharge;

  // 标准 2D 八面体（6 配位）或平面四方（4 配位）排版
  const cx = 300;
  const cy = 220;
  const r1 = 56;
  const r2 = 104;
  metal.pos_2d = [cx, cy];
  const angles =
    ligands.length === 6
      ? [-Math.PI / 2, -Math.PI / 6, Math.PI / 6, Math.PI / 2, (5 * Math.PI) / 6, (-5 * Math.PI) / 6]
      : [-Math.PI / 4, Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4];
  ligands.forEach((lig, idx) => {
    const ang = angles[idx] ?? 0;
    const donor = graph.atoms.find((a) => a.id === lig.donorId);
    if (donor) {
      donor.pos_2d = [cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1];
    }
    if (lig.tailIds.length === 1) {
      const tail = graph.atoms.find((a) => a.id === lig.tailIds[0]);
      if (tail) {
        tail.pos_2d = [cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2];
      }
    }
  });

  // 抗衡离子（如 K⁺）整齐竖排在配离子左侧
  const ciCount = counterions.length;
  counterions.forEach((ci, idx) => {
    const offsetY = (idx - (ciCount - 1) / 2) * 56;
    ci.pos_2d = [cx - 175, cy + offsetY];
  });

  return true;
}

/** 直接对 ChemGraph 应用笼状/桥环教材投影坐标与立体楔形/虚线键（按连通分量独立处理，避免影响同图其他分子或造成重叠） */
export function applyCageLayoutToGraph(graph: ChemGraph): boolean {
  if (graph.atoms.length === 0) return false;
  if (normalizeMetalloceneGraph(graph)) return true;
  if (assembleDisconnectedCoordinationComplex(graph)) return true;
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const visited = new Set<number>();
  const components: Array<ChemGraph['atoms']> = [];
  for (const a of graph.atoms) {
    if (visited.has(a.id)) continue;
    const comp: ChemGraph['atoms'] = [];
    const stack = [a.id];
    visited.add(a.id);
    while (stack.length > 0) {
      const u = stack.pop()!;
      const node = graph.atoms.find((x) => x.id === u);
      if (node) comp.push(node);
      for (const v of adj.get(u) ?? []) {
        if (!visited.has(v)) {
          visited.add(v);
          stack.push(v);
        }
      }
    }
    components.push(comp);
  }

  let anyApplied = false;
  for (const compAtoms of components) {
    const idSet = new Set(compAtoms.map((a) => a.id));
    const compBonds = graph.bonds.filter((b) => idSet.has(b.from) && idSet.has(b.to));
    const existing = new Map<number, [number, number]>();
    let origCx = 0;
    let origCy = 0;
    for (const a of compAtoms) {
      existing.set(a.id, a.pos_2d);
      origCx += a.pos_2d[0];
      origCy += a.pos_2d[1];
    }
    origCx /= compAtoms.length;
    origCy /= compAtoms.length;

    const next = computeCageLayoutCoords(compAtoms, compBonds, existing);
    if (!next) continue;
    anyApplied = true;

    // 多组分时保持该笼状分量停留在原质心附近，不把所有分量都强行拉回 (310, 240) 导致重叠
    let newCx = 0;
    let newCy = 0;
    for (const a of compAtoms) {
      const p = next[a.id] ?? a.pos_2d;
      newCx += p[0];
      newCy += p[1];
    }
    newCx /= compAtoms.length;
    newCy /= compAtoms.length;
    const dx = components.length > 1 ? origCx - newCx : 0;
    const dy = components.length > 1 ? origCy - newCy : 0;

    for (const a of compAtoms) {
      if (next[a.id]) {
        a.pos_2d = [
          Math.round((next[a.id][0] + dx) * 100) / 100,
          Math.round((next[a.id][1] + dy) * 100) / 100,
        ];
      }
    }
    const cageStereo = computeCageStereoBonds(compAtoms, compBonds);
    if (cageStereo && cageStereo.length > 0) {
      const stereoMap = new Map<string, { from: number; to: number; stereo: 'Wedge' | 'Dash' | 'Bold' }>();
      for (const edge of cageStereo) {
        const k = edge.from < edge.to ? `${edge.from}|${edge.to}` : `${edge.to}|${edge.from}`;
        stereoMap.set(k, edge);
      }
      for (const b of compBonds) {
        const k = b.from < b.to ? `${b.from}|${b.to}` : `${b.to}|${b.from}`;
        const hit = stereoMap.get(k);
        if (!hit) continue;
        if (b.order !== 1 && hit.stereo !== 'Bold') continue;
        b.from = hit.from;
        b.to = hit.to;
        b.stereo = hit.stereo;
      }
    } else {
      const heavyIds = new Set(compAtoms.filter((a) => a.atomic_num !== 1).map((a) => a.id));
      const heavyDeg = new Map<number, number>();
      for (const b of compBonds) {
        if (heavyIds.has(b.from) && heavyIds.has(b.to)) {
          heavyDeg.set(b.from, (heavyDeg.get(b.from) ?? 0) + 1);
          heavyDeg.set(b.to, (heavyDeg.get(b.to) ?? 0) + 1);
        }
      }
      const allPureCage =
        heavyIds.size >= 6 &&
        Array.from(heavyIds).every((id) => (heavyDeg.get(id) ?? 0) >= 2);
      if (allPureCage) {
        for (const b of compBonds) {
          if (b.stereo === 'Wedge' || b.stereo === 'Dash') {
            b.stereo = 'None';
          }
        }
      }
    }
  }

  // 多组分防重叠兜底：若任意两分量包围盒发生重叠，按左→右顺序自动推开
  if (anyApplied && components.length > 1) {
    const PAD = 42;
    const boxes = components.map((compAtoms) => {
      const xs = compAtoms.map((a) => a.pos_2d[0]);
      const ys = compAtoms.map((a) => a.pos_2d[1]);
      return {
        compAtoms,
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
      };
    });
    boxes.sort((a, b) => a.minX - b.minX);
    for (let i = 1; i < boxes.length; i++) {
      const prev = boxes[i - 1];
      const cur = boxes[i];
      const yOverlap = !(cur.maxY + PAD < prev.minY || cur.minY - PAD > prev.maxY);
      const minAllowedX = prev.maxX + PAD * 1.8;
      if (yOverlap && cur.minX < minAllowedX) {
        const shiftX = minAllowedX - cur.minX;
        for (const a of cur.compAtoms) {
          a.pos_2d = [Math.round((a.pos_2d[0] + shiftX) * 100) / 100, a.pos_2d[1]];
        }
        cur.minX += shiftX;
        cur.maxX += shiftX;
      }
    }
  }

  return anyApplied;
}

interface SimpleBondWithMeta extends SimpleBond {
  order?: number;
  stereo?: string;
}

/**
 * 在任意规模分子（如 186 重原子岩沙海葵毒素 Palytoxin）的 2D 坐标中，
 * 用 Tarjan 双连通分量定位所有内嵌桥环核心（不受 64 原子上限限制），
 * 按教材级模板（含 bicyclo[3.2.1] / bicyclo[3.3.1] / norbornane 等）或通用 3D 距离几何投影原地规范化，
 * 同时通过纯旋转 Kabsch 对齐 + 外部子树刚体平移 + 可选立体校验回调保证 100% 手性与顺反守恒。
 */
export function refineEmbeddedBridgedRings(
  atoms: SimpleAtom[],
  bonds: SimpleBondWithMeta[],
  coords: Record<number, [number, number]>,
  parityVerifier?: (cand: Record<number, [number, number]>) => boolean
): boolean {
  const heavy = atoms.filter((a) => a.atomic_num !== 1 && coords[a.id] !== undefined);
  const n = heavy.length;
  if (n < 6) return false;

  const idToIdx = new Map<number, number>();
  heavy.forEach((a, i) => idToIdx.set(a.id, i));
  const heavySet = new Set(heavy.map((a) => a.id));
  const adjIdx: number[][] = Array.from({ length: n }, () => []);
  const adjId = new Map<number, Set<number>>();
  for (const a of heavy) adjId.set(a.id, new Set());

  let sumBL = 0;
  let cntBL = 0;
  for (const b of bonds) {
    if (!heavySet.has(b.from) || !heavySet.has(b.to)) continue;
    const u = idToIdx.get(b.from)!;
    const v = idToIdx.get(b.to)!;
    adjIdx[u].push(v);
    adjIdx[v].push(u);
    adjId.get(b.from)!.add(b.to);
    adjId.get(b.to)!.add(b.from);
    const pu = coords[b.from];
    const pv = coords[b.to];
    const d = Math.hypot(pv[0] - pu[0], pv[1] - pu[1]);
    if (d > 1e-3) {
      sumBL += d;
      cntBL++;
    }
  }
  const avgBL = cntBL > 0 ? sumBL / cntBL : 72;

  // Tarjan 双连通分量提取所有环块
  const disc = new Int32Array(n).fill(-1);
  const low = new Int32Array(n).fill(0);
  let timer = 0;
  const edgeStack: Array<[number, number]> = [];
  const blocks: Array<{ ids: number[]; edgeCount: number }> = [];

  const dfs = (u: number, p: number) => {
    disc[u] = ++timer;
    low[u] = timer;
    for (const v of adjIdx[u]) {
      if (v === p) continue;
      if (disc[v] === -1) {
        edgeStack.push([u, v]);
        dfs(v, u);
        if (low[v] < low[u]) low[u] = low[v];
        if (low[v] >= disc[u]) {
          const bSet = new Set<number>();
          let eCnt = 0;
          while (edgeStack.length > 0) {
            const e = edgeStack.pop()!;
            eCnt++;
            bSet.add(heavy[e[0]].id);
            bSet.add(heavy[e[1]].id);
            if ((e[0] === u && e[1] === v) || (e[0] === v && e[1] === u)) break;
          }
          if (bSet.size >= 5 && bSet.size <= 32 && eCnt - bSet.size + 1 >= 2) {
            blocks.push({ ids: Array.from(bSet), edgeCount: eCnt });
          }
        }
      } else if (disc[v] < disc[u]) {
        edgeStack.push([u, v]);
        if (disc[v] < low[u]) low[u] = disc[v];
      }
    }
  };
  for (let i = 0; i < n; i++) {
    if (disc[i] === -1) dfs(i, -1);
  }
  if (blocks.length === 0) return false;

  let anyRefined = false;
  for (const blk of blocks) {
    const bSet = new Set(blk.ids);
    const localAdj = new Map<number, Set<number>>();
    for (const id of blk.ids) {
      localAdj.set(id, new Set(Array.from(adjId.get(id) ?? []).filter((nb) => bSet.has(nb))));
    }

    // 优先精确匹配经典模板（顶点与边数严格相等），否则回退通用 3D 距离几何桥环投影
    let tplCoords: Array<[number, number]> | null = null;
    let mapping: number[] | null = null;
    for (const tpl of CAGE_TEMPLATES) {
      if (tpl.coords.length !== blk.ids.length || tpl.edges.length !== blk.edgeCount) continue;
      const m = findInducedSubgraphMatch(tpl, blk.ids, localAdj);
      if (m) {
        tplCoords = tpl.coords;
        mapping = m;
        break;
      }
    }
    if (!tplCoords || !mapping) {
      const gen = computeGeneralBridgedCageCore(blk.ids, localAdj);
      if (!gen) continue;
      mapping = gen.coreIds;
      tplCoords = mapping.map((id) => gen.coreCoords.get(id)!);
    }

    const k = mapping.length;
    const oldBlockPts = mapping.map((id) => coords[id]);
    let bestCand: Record<number, [number, number]> | null = null;
    let bestRmsd = Infinity;

    for (const flipY of [1, -1]) {
      const scaledTpl: Array<[number, number]> = tplCoords.map(([x, y]) => [x * avgBL, y * flipY * avgBL]);
      let mx = 0;
      let my = 0;
      let ox = 0;
      let oy = 0;
      for (let i = 0; i < k; i++) {
        mx += scaledTpl[i][0];
        my += scaledTpl[i][1];
        ox += oldBlockPts[i][0];
        oy += oldBlockPts[i][1];
      }
      mx /= k;
      my /= k;
      ox /= k;
      oy /= k;

      let A = 0;
      let B = 0;
      for (let i = 0; i < k; i++) {
        const tx = scaledTpl[i][0] - mx;
        const ty = scaledTpl[i][1] - my;
        const rx = oldBlockPts[i][0] - ox;
        const ry = oldBlockPts[i][1] - oy;
        A += tx * rx + ty * ry;
        B += tx * ry - ty * rx;
      }
      const theta = Math.atan2(B, A);
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const placed: Array<[number, number]> = scaledTpl.map(([x, y]) => [
        ox + (x - mx) * cosT - (y - my) * sinT,
        oy + (x - mx) * sinT + (y - my) * cosT,
      ]);

      let sqErr = 0;
      for (let i = 0; i < k; i++) {
        sqErr +=
          (placed[i][0] - oldBlockPts[i][0]) ** 2 + (placed[i][1] - oldBlockPts[i][1]) ** 2;
      }
      const rmsd = Math.sqrt(sqErr / k);

      const cand: Record<number, [number, number]> = {};
      for (const id of Object.keys(coords)) {
        const numId = Number(id);
        cand[numId] = [coords[numId][0], coords[numId][1]];
      }
      const visitedExt = new Set<number>(mapping);
      for (let i = 0; i < k; i++) {
        const aid = mapping[i];
        const oldP = coords[aid];
        const newP = placed[i];
        const dx = newP[0] - oldP[0];
        const dy = newP[1] - oldP[1];
        cand[aid] = [Math.round(newP[0] * 100) / 100, Math.round(newP[1] * 100) / 100];
        for (const nb of adjId.get(aid) ?? []) {
          if (visitedExt.has(nb)) continue;
          const q = [nb];
          visitedExt.add(nb);
          while (q.length > 0) {
            const cur = q.shift()!;
            cand[cur] = [
              Math.round((cand[cur][0] + dx) * 100) / 100,
              Math.round((cand[cur][1] + dy) * 100) / 100,
            ];
            for (const nn of adjId.get(cur) ?? []) {
              if (!visitedExt.has(nn)) {
                visitedExt.add(nn);
                q.push(nn);
              }
            }
          }
        }
      }

      if (parityVerifier && !parityVerifier(cand)) continue;
      if (rmsd < bestRmsd) {
        bestRmsd = rmsd;
        bestCand = cand;
      }
    }

    if (bestCand) {
      for (const key of Object.keys(bestCand)) {
        const numId = Number(key);
        coords[numId] = bestCand[numId];
      }
      anyRefined = true;
    }
  }

  return anyRefined;
}

/**
 * 大分子长链（如岩沙海葵毒素 Palytoxin, 186 重原子）的保手性蛇形折返紧凑化：
 * 1. 仅对非环、无立体标记的 -CH2- 单键枢轴做纯刚体旋转翻转（delta = -2 * kinkAngle，det = +1）；
 * 2. 最小化 PCA 旋转外接盒面积并引导横版黄金比例（1.35–2.4），严禁新增原子碰撞或键交叉；
 * 3. 结尾按 PCA 主轴水平旋正（W >= H），并全程经可选 parityVerifier 保证 100% R/S 与 E/Z 守恒。
 */
export function compactLongChain2DLayout(
  atoms: SimpleAtom[],
  bonds: SimpleBondWithMeta[],
  coords: Record<number, [number, number]>,
  parityVerifier?: (cand: Record<number, [number, number]>) => boolean
): boolean {
  const heavy = atoms.filter((a) => a.atomic_num !== 1 && coords[a.id] !== undefined);
  const n = heavy.length;
  if (n < 45) return false;

  const heavySet = new Set(heavy.map((a) => a.id));
  const idToIdx = new Map<number, number>();
  heavy.forEach((a, i) => idToIdx.set(a.id, i));

  const adjIdx: number[][] = Array.from({ length: n }, () => []);
  const bondIdx: Array<[number, number, number, string]> = [];
  const bondedPairs = new Set<string>();

  let sumBL = 0;
  for (const b of bonds) {
    if (!heavySet.has(b.from) || !heavySet.has(b.to)) continue;
    const u = idToIdx.get(b.from)!;
    const v = idToIdx.get(b.to)!;
    adjIdx[u].push(v);
    adjIdx[v].push(u);
    bondIdx.push([u, v, b.order ?? 1, b.stereo ?? 'None']);
    bondedPairs.add(u < v ? `${u}-${v}` : `${v}-${u}`);
    const pu = coords[b.from];
    const pv = coords[b.to];
    sumBL += Math.hypot(pv[0] - pu[0], pv[1] - pu[1]);
  }
  if (bondIdx.length === 0) return false;
  const avgBL = sumBL / bondIdx.length;
  if (avgBL < 1e-3) return false;

  // Tarjan 桥边检测标记环原子（仅允许在非环键上折返）
  const disc = new Int32Array(n).fill(-1);
  const low = new Int32Array(n).fill(0);
  let timer = 0;
  const isBridgeEdge = new Set<string>();
  const dfsBridge = (u: number, p: number) => {
    disc[u] = ++timer;
    low[u] = timer;
    for (const v of adjIdx[u]) {
      if (v === p) continue;
      if (disc[v] === -1) {
        dfsBridge(v, u);
        if (low[v] < low[u]) low[u] = low[v];
        if (low[v] > disc[u]) {
          isBridgeEdge.add(u < v ? `${u}-${v}` : `${v}-${u}`);
        }
      } else if (disc[v] < low[u]) {
        low[u] = disc[v];
      }
    }
  };
  for (let i = 0; i < n; i++) {
    if (disc[i] === -1) dfsBridge(i, -1);
  }

  // 收集全部非环、无立体标记、左右两侧各 >= 8 原子的 -CH2- 折返枢轴
  const bondOrderMap = new Map<string, { order: number; stereo: string }>();
  for (const [u, v, ord, st] of bondIdx) {
    bondOrderMap.set(u < v ? `${u}-${v}` : `${v}-${u}`, { order: ord, stereo: st });
  }
  interface HingeDef {
    h: number;
    fixedNbr: number;
    pivotNbr: number;
    sub: number[];
  }
  const hinges: HingeDef[] = [];
  for (let i = 0; i < n; i++) {
    if (heavy[i].atomic_num !== 6 || adjIdx[i].length !== 2) continue;
    const [u, v] = adjIdx[i];
    const ku = i < u ? `${i}-${u}` : `${u}-${i}`;
    const kv = i < v ? `${i}-${v}` : `${v}-${i}`;
    if (!isBridgeEdge.has(ku) || !isBridgeEdge.has(kv)) continue;
    const bu = bondOrderMap.get(ku);
    const bv = bondOrderMap.get(kv);
    if (!bu || !bv || bu.order !== 1 || bv.order !== 1) continue;
    if ((bu.stereo && bu.stereo !== 'None') || (bv.stereo && bv.stereo !== 'None')) continue;

    const side = new Set<number>([i, v]);
    const q = [v];
    while (q.length > 0) {
      const cur = q.shift()!;
      for (const nb of adjIdx[cur]) {
        if (!side.has(nb)) {
          side.add(nb);
          q.push(nb);
        }
      }
    }
    side.delete(i);
    const sideLen = side.size;
    const otherLen = n - 1 - sideLen;
    if (sideLen < 8 || otherLen < 8) continue;

    if (sideLen <= otherLen) {
      hinges.push({ h: i, fixedNbr: u, pivotNbr: v, sub: Array.from(side) });
    } else {
      const other: number[] = [];
      for (let k = 0; k < n; k++) {
        if (k !== i && !side.has(k)) other.push(k);
      }
      hinges.push({ h: i, fixedNbr: v, pivotNbr: u, sub: other });
    }
  }
  if (hinges.length < 2) return false;

  const segCross = (
    ax: number, ay: number, bx: number, by: number,
    px: number, py: number, qx: number, qy: number
  ): boolean => {
    const ccw = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) =>
      (y3 - y1) * (x2 - x1) - (y2 - y1) * (x3 - x1);
    const d1 = ccw(ax, ay, bx, by, px, py);
    const d2 = ccw(ax, ay, bx, by, qx, qy);
    const d3 = ccw(px, py, qx, qy, ax, ay);
    const d4 = ccw(px, py, qx, qy, bx, by);
    return (
      ((d1 > 1e-4 && d2 < -1e-4) || (d1 < -1e-4 && d2 > 1e-4)) &&
      ((d3 > 1e-4 && d4 < -1e-4) || (d3 < -1e-4 && d4 > 1e-4))
    );
  };

  const blSq = avgBL * avgBL;
  const minDistSq = (avgBL * 0.88) ** 2;
  const evalPts = (pts: Array<[number, number]>) => {
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < n; i++) {
      cx += pts[i][0];
      cy += pts[i][1];
    }
    cx /= n;
    cy /= n;
    let cxx = 0;
    let cxy = 0;
    let cyy = 0;
    for (let i = 0; i < n; i++) {
      const dx = pts[i][0] - cx;
      const dy = pts[i][1] - cy;
      cxx += dx * dx;
      cxy += dx * dy;
      cyy += dy * dy;
    }
    const ang = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const ca = Math.cos(-ang);
    const sa = Math.sin(-ang);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const dx = pts[i][0] - cx;
      const dy = pts[i][1] - cy;
      const rx = dx * ca - dy * sa;
      const ry = dx * sa + dy * ca;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
    }
    const wN = (maxX - minX) / avgBL;
    const hN = (maxY - minY) / avgBL;
    const aspect = wN / Math.max(1e-3, hN);
    let clashes = 0;
    for (let i = 0; i < n; i++) {
      const px = pts[i][0];
      const py = pts[i][1];
      for (let j = i + 1; j < n; j++) {
        if (bondedPairs.has(`${i}-${j}`)) continue;
        const dx = px - pts[j][0];
        const dy = py - pts[j][1];
        if (dx * dx + dy * dy < minDistSq) clashes++;
      }
    }
    let crossings = 0;
    for (let i = 0; i < bondIdx.length; i++) {
      const [a, b] = bondIdx[i];
      for (let j = i + 1; j < bondIdx.length; j++) {
        const [c, d] = bondIdx[j];
        if (a === c || a === d || b === c || b === d) continue;
        if (
          segCross(
            pts[a][0], pts[a][1], pts[b][0], pts[b][1],
            pts[c][0], pts[c][1], pts[d][0], pts[d][1]
          )
        ) {
          crossings++;
        }
      }
    }
    const aspectPen = aspect < 1.35 ? (1.35 - aspect) * 400 : aspect > 2.4 ? (aspect - 2.4) * 250 : 0;
    const score = wN * hN + aspectPen + clashes * 50000 + crossings * 50000;
    return { wN, hN, aspect, clashes, crossings, score, ang };
  };

  let curPts: Array<[number, number]> = heavy.map((a) => [coords[a.id][0], coords[a.id][1]]);
  const initEval = evalPts(curPts);
  let curEval = initEval;
  let changed = false;

  for (let pass = 0; pass < 3; pass++) {
    let improved = false;
    for (const hg of hinges) {
      const [hx, hy] = curPts[hg.h];
      const aFixed = Math.atan2(curPts[hg.fixedNbr][1] - hy, curPts[hg.fixedNbr][0] - hx);
      const aPivot = Math.atan2(curPts[hg.pivotNbr][1] - hy, curPts[hg.pivotNbr][0] - hx);
      const diff = (((aPivot - aFixed) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
      const delta = -2 * diff;
      if (Math.abs(delta) < 0.05) continue;
      const cosD = Math.cos(delta);
      const sinD = Math.sin(delta);
      const cand: Array<[number, number]> = curPts.map((p) => [p[0], p[1]]);
      for (const idx of hg.sub) {
        const dx = curPts[idx][0] - hx;
        const dy = curPts[idx][1] - hy;
        cand[idx] = [hx + dx * cosD - dy * sinD, hy + dx * sinD + dy * cosD];
      }
      const ev = evalPts(cand);
      if (
        ev.score < curEval.score - 5 &&
        ev.clashes <= curEval.clashes &&
        ev.crossings <= curEval.crossings
      ) {
        curPts = cand;
        curEval = ev;
        improved = true;
        changed = true;
      }
    }
    if (!improved) break;
  }

  // 若折返无显著缩减且主轴已大致水平，则直接保持原样；否则做水平 PCA 对齐（纯旋转 det=+1）
  const areaGain = (initEval.wN * initEval.hN - curEval.wN * curEval.hN) / Math.max(1e-3, initEval.wN * initEval.hN);
  const needsRotate = Math.abs(curEval.ang) > 0.12 && blSq > 0;
  if (!changed && !needsRotate) return false;
  if (changed && areaGain < 0.03 && !needsRotate) return false;

  const ang = curEval.ang;
  const ca = Math.cos(-ang);
  const sa = Math.sin(-ang);
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += curPts[i][0];
    cy += curPts[i][1];
  }
  cx /= n;
  cy /= n;
  const finalCoords: Record<number, [number, number]> = {};
  for (const key of Object.keys(coords)) {
    const numId = Number(key);
    finalCoords[numId] = [coords[numId][0], coords[numId][1]];
  }
  for (let i = 0; i < n; i++) {
    const dx = curPts[i][0] - cx;
    const dy = curPts[i][1] - cy;
    finalCoords[heavy[i].id] = [
      Math.round((dx * ca - dy * sa) * 100) / 100,
      Math.round((dx * sa + dy * ca) * 100) / 100,
    ];
  }

  if (parityVerifier && !parityVerifier(finalCoords)) {
    return false;
  }

  for (const key of Object.keys(finalCoords)) {
    const numId = Number(key);
    coords[numId] = finalCoords[numId];
  }
  return true;
}
