/**
 * ChemDraw 式 2D 模板直接贴附（Atom Attach）与并环融合（Bond Fusion）几何引擎
 * - 严格保持 72.00 px 教材标准键长
 * - 点击原子：沿现有邻居最空旷外侧角（120° 或反合力角）以单键接上模板
 * - 点击化学键：在模板中选取一条环边，通过刚体旋转 + 外法向镜像翻转与目标键精确重合，
 *   确保新并环永远朝向现有环外侧（零重叠），并自动合并共享的两个原子
 */

import { BOND_LEN } from './geometry';
import type { ChemGraph } from '../kernel/types';

function nextIds(graph: ChemGraph) {
  const nextAtomId = graph.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
  const nextBondId = graph.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;
  return { nextAtomId, nextBondId };
}

/** 将任意模板 ChemGraph 归一化为均值为 72 px 键长并平移至原点居中 */
export function normalizeTemplateGraph(tpl: ChemGraph): ChemGraph {
  if (tpl.atoms.length === 0) return tpl;
  let sumLen = 0;
  let cnt = 0;
  const map = new Map(tpl.atoms.map((a) => [a.id, a]));
  for (const b of tpl.bonds) {
    const a1 = map.get(b.from);
    const a2 = map.get(b.to);
    if (!a1 || !a2) continue;
    const d = Math.hypot(a1.pos_2d[0] - a2.pos_2d[0], a1.pos_2d[1] - a2.pos_2d[1]);
    if (d > 1e-3) {
      sumLen += d;
      cnt++;
    }
  }
  const scale = cnt > 0 ? BOND_LEN / (sumLen / cnt) : 1;
  const cx = tpl.atoms.reduce((s, a) => s + a.pos_2d[0], 0) / tpl.atoms.length;
  const cy = tpl.atoms.reduce((s, a) => s + a.pos_2d[1], 0) / tpl.atoms.length;
  return {
    ...tpl,
    atoms: tpl.atoms.map((a) => ({
      ...a,
      pos_2d: [(a.pos_2d[0] - cx) * scale, (a.pos_2d[1] - cy) * scale],
    })),
  };
}

/** 在空白画布坐标 (cx, cy) 处直接盖章放置模板 */
export function stampTemplateAtPoint(
  draft: ChemGraph,
  rawTemplate: ChemGraph,
  cx: number,
  cy: number
): void {
  const tpl = normalizeTemplateGraph(rawTemplate);
  let { nextAtomId, nextBondId } = nextIds(draft);
  const idMap = new Map<number, number>();

  for (const a of tpl.atoms) {
    const id = nextAtomId++;
    idMap.set(a.id, id);
    draft.atoms.push({
      ...a,
      id,
      pos_2d: [
        Math.round((cx + a.pos_2d[0]) * 100) / 100,
        Math.round((cy + a.pos_2d[1]) * 100) / 100,
      ],
      pos_3d: null,
    });
  }
  for (const b of tpl.bonds) {
    const f = idMap.get(b.from);
    const t = idMap.get(b.to);
    if (f && t) {
      draft.bonds.push({
        ...b,
        id: nextBondId++,
        from: f,
        to: t,
      });
    }
  }
}

/** 点击已有原子：沿该原子最空旷外侧方向以 72 px 单键贴附模板 */
export function attachTemplateToAtom(
  draft: ChemGraph,
  rawTemplate: ChemGraph,
  targetAtomId: number
): boolean {
  const target = draft.atoms.find((a) => a.id === targetAtomId);
  if (!target || rawTemplate.atoms.length === 0) return false;

  const tpl = normalizeTemplateGraph(rawTemplate);
  // 计算目标原子的最佳外伸方向角
  const nbrVecs: Array<[number, number]> = [];
  for (const b of draft.bonds) {
    const nbrId = b.from === targetAtomId ? b.to : b.to === targetAtomId ? b.from : null;
    if (nbrId === null) continue;
    const nb = draft.atoms.find((a) => a.id === nbrId);
    if (nb) {
      const dx = nb.pos_2d[0] - target.pos_2d[0];
      const dy = nb.pos_2d[1] - target.pos_2d[1];
      const len = Math.hypot(dx, dy) || 1;
      nbrVecs.push([dx / len, dy / len]);
    }
  }

  let outAngle = -Math.PI / 6;
  if (nbrVecs.length === 1) {
    const ang = Math.atan2(nbrVecs[0][1], nbrVecs[0][0]);
    outAngle = ang + (2 * Math.PI) / 3;
  } else if (nbrVecs.length >= 2) {
    const sx = nbrVecs.reduce((s, v) => s + v[0], 0);
    const sy = nbrVecs.reduce((s, v) => s + v[1], 0);
    if (Math.hypot(sx, sy) > 1e-3) {
      outAngle = Math.atan2(-sy, -sx);
    } else {
      outAngle = Math.atan2(nbrVecs[0][1], nbrVecs[0][0]) + Math.PI / 2;
    }
  }

  // 在模板中选择最外侧（离质心最远且优先为碳）的连接锚点原子
  let anchor = tpl.atoms[0];
  let bestScore = -1;
  for (const a of tpl.atoms) {
    const r = Math.hypot(a.pos_2d[0], a.pos_2d[1]);
    const cBonus = a.atomic_num === 6 ? 15 : 0;
    if (r + cBonus > bestScore) {
      bestScore = r + cBonus;
      anchor = a;
    }
  }

  // 旋转模板使 (templateCentroid - anchor) 指向 outAngle
  const curDir = Math.atan2(-anchor.pos_2d[1], -anchor.pos_2d[0]);
  const rot = Math.hypot(anchor.pos_2d[0], anchor.pos_2d[1]) > 1e-3 ? outAngle - curDir : 0;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const anchorTargetX = target.pos_2d[0] + BOND_LEN * Math.cos(outAngle);
  const anchorTargetY = target.pos_2d[1] + BOND_LEN * Math.sin(outAngle);

  let { nextAtomId, nextBondId } = nextIds(draft);
  const idMap = new Map<number, number>();
  for (const a of tpl.atoms) {
    const rx = a.pos_2d[0] - anchor.pos_2d[0];
    const ry = a.pos_2d[1] - anchor.pos_2d[1];
    const nx = anchorTargetX + rx * cosR - ry * sinR;
    const ny = anchorTargetY + rx * sinR + ry * cosR;
    const id = nextAtomId++;
    idMap.set(a.id, id);
    draft.atoms.push({
      ...a,
      id,
      pos_2d: [Math.round(nx * 100) / 100, Math.round(ny * 100) / 100],
      pos_3d: null,
    });
  }
  for (const b of tpl.bonds) {
    const f = idMap.get(b.from);
    const t = idMap.get(b.to);
    if (f && t) {
      draft.bonds.push({ ...b, id: nextBondId++, from: f, to: t });
    }
  }
  const newAnchorId = idMap.get(anchor.id);
  if (newAnchorId) {
    draft.bonds.push({
      id: nextBondId++,
      from: targetAtomId,
      to: newAnchorId,
      order: 1,
      stereo: 'None',
    });
  }
  return true;
}

/** 找出模板中的一条碳-碳（或任意）环边用于并环融合 */
function pickTemplateFusionBond(tpl: ChemGraph): { aId: number; bId: number } | null {
  if (tpl.bonds.length === 0) return null;
  const atomMap = new Map(tpl.atoms.map((a) => [a.id, a]));
  const deg = new Map<number, number>();
  for (const b of tpl.bonds) {
    deg.set(b.from, (deg.get(b.from) ?? 0) + 1);
    deg.set(b.to, (deg.get(b.to) ?? 0) + 1);
  }
  // 优先选择两端度数 >= 2 且都是碳的键（典型环边）
  let best = tpl.bonds[0];
  let bestScore = -1;
  for (const b of tpl.bonds) {
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (!a1 || !a2) continue;
    const d1 = deg.get(b.from) ?? 0;
    const d2 = deg.get(b.to) ?? 0;
    let score = 0;
    if (d1 >= 2 && d2 >= 2) score += 10;
    if (a1.atomic_num === 6 && a2.atomic_num === 6) score += 5;
    if (d1 === 2 && d2 === 2) score += 4; // 优先外围环边，避免选内部桥键
    if (b.order === 1) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return { aId: best.from, bId: best.to };
}

/**
 * 点击已有化学键：ChemDraw 式并环融合（Bond Fusion）
 * 将模板选定环边与目标键精确对齐并朝现有分子外侧展开，自动共享目标键两端原子
 */
export function fuseTemplateToBond(
  draft: ChemGraph,
  rawTemplate: ChemGraph,
  targetBondId: number
): boolean {
  const targetBond = draft.bonds.find((b) => b.id === targetBondId);
  if (!targetBond) return false;
  const pA = draft.atoms.find((a) => a.id === targetBond.from);
  const pB = draft.atoms.find((a) => a.id === targetBond.to);
  if (!pA || !pB) return false;

  const tpl = normalizeTemplateGraph(rawTemplate);
  const tplBond = pickTemplateFusionBond(tpl);
  if (!tplBond) return false;
  const tA = tpl.atoms.find((a) => a.id === tplBond.aId);
  const tB = tpl.atoms.find((a) => a.id === tplBond.bId);
  if (!tA || !tB) return false;

  // 计算目标键向量与单位法向量
  const ux = pB.pos_2d[0] - pA.pos_2d[0];
  const uy = pB.pos_2d[1] - pA.pos_2d[1];
  const targetLen = Math.hypot(ux, uy) || BOND_LEN;
  const ex = ux / targetLen;
  const ey = uy / targetLen;
  // 两个候选法向量 (+n 和 -n)，选择指向现有分子外侧（远离相邻原子质心）的一侧
  const n1x = -ey;
  const n1y = ex;

  const midX = (pA.pos_2d[0] + pB.pos_2d[0]) / 2;
  const midY = (pA.pos_2d[1] + pB.pos_2d[1]) / 2;
  let refX = 0;
  let refY = 0;
  let refCnt = 0;
  for (const a of draft.atoms) {
    if (a.id === pA.id || a.id === pB.id) continue;
    refX += a.pos_2d[0];
    refY += a.pos_2d[1];
    refCnt++;
  }
  let outSign = 1;
  if (refCnt > 0) {
    const vx = refX / refCnt - midX;
    const vy = refY / refCnt - midY;
    // 如果现有分子质心在 +n 侧，则模板应展开到 -n 侧
    if (vx * n1x + vy * n1y > 0) outSign = -1;
  }
  const nx = n1x * outSign;
  const ny = n1y * outSign;

  // 模板局部坐标系：以 tA->tB 为基向量
  const tux = tB.pos_2d[0] - tA.pos_2d[0];
  const tuy = tB.pos_2d[1] - tA.pos_2d[1];
  const tplLen = Math.hypot(tux, tuy) || BOND_LEN;
  const tex = tux / tplLen;
  const tey = tuy / tplLen;
  const tnx0 = -tey;
  const tny0 = tex;

  // 判定模板质心位于 tA->tB 的哪一侧，确保映射后朝向 (nx, ny)
  const tplMidX = (tA.pos_2d[0] + tB.pos_2d[0]) / 2;
  const tplMidY = (tA.pos_2d[1] + tB.pos_2d[1]) / 2;
  const tplDot = (0 - tplMidX) * tnx0 + (0 - tplMidY) * tny0;
  const tplNormalSign = tplDot >= 0 ? 1 : -1;
  const tnx = tnx0 * tplNormalSign;
  const tny = tny0 * tplNormalSign;

  const scale = targetLen / tplLen;

  let { nextAtomId, nextBondId } = nextIds(draft);
  const idMap = new Map<number, number>();
  idMap.set(tA.id, pA.id);
  idMap.set(tB.id, pB.id);

  for (const a of tpl.atoms) {
    if (a.id === tA.id || a.id === tB.id) continue;
    const dx = a.pos_2d[0] - tA.pos_2d[0];
    const dy = a.pos_2d[1] - tA.pos_2d[1];
    // 分解为沿键分量 alpha 与垂直键分量 beta
    const alpha = (dx * tex + dy * tey) * scale;
    const beta = (dx * tnx + dy * tny) * scale;
    const wx = pA.pos_2d[0] + alpha * ex + beta * nx;
    const wy = pA.pos_2d[1] + alpha * ey + beta * ny;

    // 若新原子与已有原子极近（< 16 px），自动合并避免重叠
    const existing = draft.atoms.find((ea) => Math.hypot(ea.pos_2d[0] - wx, ea.pos_2d[1] - wy) < 16);
    if (existing) {
      idMap.set(a.id, existing.id);
    } else {
      const id = nextAtomId++;
      idMap.set(a.id, id);
      draft.atoms.push({
        ...a,
        id,
        pos_2d: [Math.round(wx * 100) / 100, Math.round(wy * 100) / 100],
        pos_3d: null,
      });
    }
  }

  for (const b of tpl.bonds) {
    const f = idMap.get(b.from);
    const t = idMap.get(b.to);
    if (!f || !t || f === t) continue;
    const dup = draft.bonds.some(
      (eb) => (eb.from === f && eb.to === t) || (eb.from === t && eb.to === f)
    );
    if (!dup) {
      draft.bonds.push({ ...b, id: nextBondId++, from: f, to: t });
    }
  }
  return true;
}
