import type { Molecule as OclMolecule } from 'openchemlib';
import { Molecule as OclMoleculeImpl } from 'openchemlib';
import { elementByNum, isCovalentStructuralBond, isPolymerAnchorAtom, normalizeStereoDirection } from '../kernel/localKernel';
import type { AtomNode, BondEdge, BondStereo, ChemGraph, CurvedArrowOp } from '../kernel/types';
import { compactLongChain2DLayout, refineEmbeddedBridgedRings } from './cageLayoutTemplates';

export const BOND_LEN = 64;

/** 全站 2D 化学结构式统一字体（更纱黑体 Sarasa UI SC · SIL OFL 1.1）与实测字形度量 */
export const SARASA_FONT_FAMILY = "var(--cb-font-sans, 'Sarasa UI SC', sans-serif)";
export const BASE_ATOM_FONT_SIZE = 14;
export const BASE_SUB_FONT_SIZE = 9;
/** Sarasa UI SC OS/2.sCapHeight = 727 / 1000 UPEM */
export const SARASA_CAP_HEIGHT_RATIO = 0.727;
/** 文字外缘呼吸间隙 p = 0.2 F (standardized to 1/5 F) */
export const LABEL_PAD_RATIO = 0.2;

/** 实测自 public/fonts/SarasaUiSC-Regular.woff2 hmtx / UPEM (UPEM = 1000) */
const SARASA_CHAR_WIDTH_RATIO: Record<string, number> = {
  A: 0.69, B: 0.654, C: 0.73, D: 0.722, E: 0.601, F: 0.59, G: 0.757, H: 0.743, I: 0.269,
  J: 0.571, K: 0.672, L: 0.565, M: 0.903, N: 0.753, O: 0.765, P: 0.639, Q: 0.765, R: 0.644,
  S: 0.642, T: 0.646, U: 0.744, V: 0.69, W: 0.985, X: 0.682, Y: 0.679, Z: 0.629,
  a: 0.562, b: 0.612, c: 0.571, d: 0.612, e: 0.583, f: 0.37, g: 0.613, h: 0.591, i: 0.242,
  j: 0.242, k: 0.549, l: 0.242, m: 0.876, n: 0.591, o: 0.6, p: 0.612, q: 0.612, r: 0.376,
  s: 0.528, t: 0.327, u: 0.591, v: 0.562, w: 0.818, x: 0.546, y: 0.562, z: 0.552,
  '0': 0.648, '1': 0.648, '2': 0.648, '3': 0.648, '4': 0.648, '5': 0.648, '6': 0.648, '7': 0.648, '8': 0.648, '9': 0.648,
  '+': 0.648, '-': 0.46, '−': 0.648, '·': 0.5, '.': 0.269, ':': 0.269, ' ': 0.269, '(': 0.391, ')': 0.391, '/': 0.36, '#': 0.633, '‡': 1.0, '*': 0.648,
  'Π': 0.743, 'Δ': 0.681, 'δ': 0.584, 'γ': 0.562, 'ν': 0.587, '½': 0.847, '¼': 0.802, '¾': 0.882,
  '₀': 0.459, '₁': 0.304, '₂': 0.442, '₃': 0.446, '₄': 0.46, '₅': 0.44, '₆': 0.444, '₇': 0.406, '₈': 0.45, '₉': 0.444,
  '⁰': 0.459, '¹': 0.304, '²': 0.442, '³': 0.446, '⁴': 0.46, '⁵': 0.44, '⁶': 0.444, '⁷': 0.406, '⁸': 0.45, '⁹': 0.444,
  '⁺': 0.429, '⁻': 0.429,
};

export function measureSarasaTextWidth(text: string, fontSize: number): number {
  let ratioSum = 0;
  for (const ch of text) {
    ratioSum +=
      SARASA_CHAR_WIDTH_RATIO[ch] ??
      (/[\u3400-\u9fff]/.test(ch) ? 1.0 : ch >= 'A' && ch <= 'Z' ? 0.68 : 0.6);
  }
  return ratioSum * fontSize;
}

/** @deprecated 使用 SARASA_FONT_FAMILY */
export const ARIAL_FONT_FAMILY = SARASA_FONT_FAMILY;
/** @deprecated 使用 SARASA_CAP_HEIGHT_RATIO */
export const ARIAL_CAP_HEIGHT_RATIO = SARASA_CAP_HEIGHT_RATIO;
/** @deprecated 使用 measureSarasaTextWidth */
export const measureArialTextWidth = measureSarasaTextWidth;

export function getAtomTypographyMetrics(scale = 1) {
  const s = Math.max(0.5, Math.min(2.0, Number.isFinite(scale) ? scale : 1));
  const F = BASE_ATOM_FONT_SIZE * s;
  const F_sub = BASE_SUB_FONT_SIZE * s;
  const H_cap = SARASA_CAP_HEIGHT_RATIO * F;
  const pad = LABEL_PAD_RATIO * F;
  const lpDotRadius = 0.1 * F;
  const lpPairHalfSep = 1.5 * lpDotRadius;
  return { scale: s, F, F_sub, H_cap, pad, lpDotRadius, lpPairHalfSep };
}

export interface StandardDrawingMetrics {
  delocGap: number;
  dashUnit: number;
  lpClearance: number;
  metalStarOutOffset: number;
  metalStarBaseShift: number;
  chargeRadiusSingle: number;
  chargeRadiusMulti: number;
  badgeClearance: number;
  pillHeight: number;
  pillPadX: number;
  bracketPad: number;
  bracketArmMin: number;
  bracketArmMax: number;
  bracketChargeGap: number;
  piGap: number;
}

/**
 * 全站唯一标准化 2D 画布显示参数（仅使用 0.1 倍数与 1/n 整数分之一系数，零拍脑袋组合常数）。
 */
export function getStandardDrawingMetrics(
  tm: ReturnType<typeof getAtomTypographyMetrics>,
  avgBondLen = BOND_LEN,
  targetStrokePx = 1
): StandardDrawingMetrics {
  return {
    delocGap: 0.1 * avgBondLen * targetStrokePx,
    dashUnit: Math.max(1.5 * targetStrokePx, 0.1 * avgBondLen),
    lpClearance: 0.5 * tm.pad,
    metalStarOutOffset: 0.2 * tm.pad,
    metalStarBaseShift: 0.1 * tm.H_cap,
    chargeRadiusSingle: 0.5 * tm.F,
    chargeRadiusMulti: 0.6 * tm.F,
    badgeClearance: 0.5 * tm.pad,
    pillHeight: tm.F_sub + tm.pad,
    pillPadX: 0.5 * tm.pad,
    bracketPad: 2.0 * tm.pad,
    bracketArmMin: 0.5 * tm.F,
    bracketArmMax: 1.0 * tm.F,
    bracketChargeGap: 0.5 * tm.pad,
    piGap: 1.0 * tm.pad,
  };
}

export function snapToStepDeg(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  length = BOND_LEN,
  stepDeg = 15
): [number, number] {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const rawAngle = Math.atan2(dy, dx);
  const step = (stepDeg * Math.PI) / 180;
  const snapped = Math.round(rawAngle / step) * step;
  return [
    Math.round((x0 + Math.cos(snapped) * length) * 10) / 10,
    Math.round((y0 + Math.sin(snapped) * length) * 10) / 10,
  ];
}

export function snapTo30Deg(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  length = BOND_LEN
): [number, number] {
  return snapToStepDeg(x0, y0, x1, y1, length, 30);
}

export function buildRingCoords(
  cx: number,
  cy: number,
  sides: number,
  bondLen = BOND_LEN
): Array<[number, number]> {
  const radius = bondLen / (2 * Math.sin(Math.PI / sides));
  const coords: Array<[number, number]> = [];
  const startAngle = -Math.PI / 2;
  for (let i = 0; i < sides; i++) {
    const a = startAngle + (i * 2 * Math.PI) / sides;
    coords.push([
      Math.round((cx + radius * Math.cos(a)) * 10) / 10,
      Math.round((cy + radius * Math.sin(a)) * 10) / 10,
    ]);
  }
  return coords;
}

export function chargeToHeatmapColor(q: number): string {
  const clamped = Math.max(-0.5, Math.min(0.5, q));
  if (Math.abs(clamped) < 0.03) return 'rgba(148, 163, 184, 0.14)';
  const intensity = Math.min(0.68, 0.16 + Math.abs(clamped) * 1.05);
  if (clamped < 0) {
    // 富电子（亲核位点 δ-）：暖红色
    return `rgba(239, 68, 68, ${intensity.toFixed(2)})`;
  }
  // 缺电子（亲电位点 δ+）：亮蓝色
  return `rgba(56, 189, 248, ${intensity.toFixed(2)})`;
}

export function fukuiToHeatmapColor(val: number, kind: 'nuc' | 'elec'): string {
  const clamped = Math.max(0, Math.min(0.6, val));
  if (clamped < 0.02) return 'rgba(148, 163, 184, 0.12)';
  const intensity = Math.min(0.72, 0.16 + clamped * 1.25);
  if (kind === 'nuc') {
    // f-（易受亲电进攻的亲核位点）：暖玫红
    return `rgba(244, 63, 94, ${intensity.toFixed(2)})`;
  }
  // f+（易受亲核进攻的亲电位点）：靛青蓝
  return `rgba(14, 165, 233, ${intensity.toFixed(2)})`;
}

export type HydrogenPlacement = 'none' | 'right' | 'left' | 'top' | 'bottom';
export type AtomLabelKind = 'atom' | 'superatom' | 'rgroup' | 'subatomic';

/**
 * 度量含 Unicode 上下标字符（如 O₂N / CO₂Me / CF₃ / Ph）的真实渲染宽度。
 * 渲染侧直接以 fontSize 绘制单段 <text>，SarasaUiSC 表已包含 ₀-₉⁰-⁹⁺⁻ 的真实字宽比，
 * 不再对 Unicode 上下标二次缩放（保留 optional 参数签名以兼容旧调用点）。
 */
export function measureSuperatomTextWidth(
  text: string,
  fontSize: number,
  _subFontSize = fontSize * 0.72
): number {
  return measureSarasaTextWidth(text, fontSize);
}

export interface AtomLabelLayout {
  visible: boolean;
  kind: AtomLabelKind;
  symbol: string;
  implicitH: number;
  hPlacement: HydrogenPlacement;
  /** Exact Arial advance width of the heavy-atom / superatom label at current scale */
  symWidth: number;
  /** Tight symmetric half-width / half-height (backward compatibility) */
  boxHalfW: number;
  boxHalfH: number;
  /** Exact asymmetric AABB relative to atom anchor (atom.pos_2d[0], atom.pos_2d[1]) */
  boxLeft: number;
  boxRight: number;
  boxTop: number;
  boxBottom: number;
  /** Horizontal center shift for rendered superatom text relative to atom.pos_2d[0] */
  textXOffset: number;
  /** Typography scale used to derive this layout */
  labelScale: number;
  /** Full text string (for backward compatibility / accessibility) */
  text: string;
  hOnLeft: boolean;
}

const LEFT_HYDRIDE_ELEMENTS = new Set([8, 9, 16, 17, 34, 35, 52, 53]); // H2O, HF, H2S, HCl, H2Se, HBr, H2Te, HI

/**
 * O(N + E) 单遍预计算图中应强制显示碳标签 `C` 的原子 ID 集合（兼顾有机键线式与无机规范）：
 * 1. 不参与任何 C–C 键的孤立碳（含碳无机物如 CO₂/CO₃²⁻/CN⁻/SCN⁻/M–CO、C1 小分子如 CH₄/CCl₄/HCHO/尿素）→ 显 C；
 * 2. 无氢双碳无机物（草酸根 C₂O₄²⁻、氰气 C₂N₂、碳化钙 C₂²⁻ 等）→ 显 C；
 * 3. 180° 共线碳（累积二烯 =C=、CO₂）、带形式电荷 / 自由基 / 卡宾孤对碳 → 显 C；
 * 4. 其余处于有机碳骨架中（至少连有 1 条 C–C 键）的普通碳 → 按键线式默认省略 C。
 */
export function buildForceShowCarbonSet(graph: ChemGraph): Set<number> {
  const result = new Set<number>();
  const atomById = new Map<number, AtomNode>();
  let carbonCount = 0;
  let hasAnyCH = false;

  for (const a of graph.atoms) {
    atomById.set(a.id, a);
    if (a.atomic_num === 6) {
      carbonCount += 1;
      if (a.implicit_h > 0) hasAnyCH = true;
    }
  }
  if (carbonCount === 0) return result;

  const hasCC = new Set<number>();
  const nbrCoordsByAtom = new Map<number, Array<[number, number]>>();
  const nbrOrdersByAtom = new Map<number, number[]>();
  const heavyAdj = new Map<number, number[]>();
  for (const a of graph.atoms) {
    if (a.atomic_num > 1) heavyAdj.set(a.id, []);
  }

  for (const b of graph.bonds) {
    const u = atomById.get(b.from);
    const v = atomById.get(b.to);
    if (!u || !v) continue;
    if (isCovalentStructuralBond(b) && u.atomic_num > 1 && v.atomic_num > 1) {
      heavyAdj.get(u.id)?.push(v.id);
      heavyAdj.get(v.id)?.push(u.id);
    }
    if ((u.atomic_num === 6 && v.atomic_num === 1) || (v.atomic_num === 6 && u.atomic_num === 1)) {
      hasAnyCH = true;
    }
    if (u.atomic_num === 6 && v.atomic_num === 6) {
      hasCC.add(u.id);
      hasCC.add(v.id);
    }
    if (u.atomic_num === 6) {
      let cs = nbrCoordsByAtom.get(u.id);
      let os = nbrOrdersByAtom.get(u.id);
      if (!cs) { cs = []; nbrCoordsByAtom.set(u.id, cs); }
      if (!os) { os = []; nbrOrdersByAtom.set(u.id, os); }
      cs.push(v.pos_2d);
      os.push(b.order);
    }
    if (v.atomic_num === 6) {
      let cs = nbrCoordsByAtom.get(v.id);
      let os = nbrOrdersByAtom.get(v.id);
      if (!cs) { cs = []; nbrCoordsByAtom.set(v.id, cs); }
      if (!os) { os = []; nbrOrdersByAtom.set(v.id, os); }
      cs.push(u.pos_2d);
      os.push(b.order);
    }
  }

  // 2-core pruning to find all atoms belonging to at least one covalent cycle
  const degRem = new Map<number, number>();
  const queue: number[] = [];
  for (const [id, nbs] of heavyAdj.entries()) {
    degRem.set(id, nbs.length);
    if (nbs.length <= 1) queue.push(id);
  }
  const pruned = new Set<number>();
  while (queue.length > 0) {
    const u = queue.pop()!;
    if (pruned.has(u)) continue;
    pruned.add(u);
    for (const v of heavyAdj.get(u) ?? []) {
      if (pruned.has(v)) continue;
      const nd = (degRem.get(v) ?? 0) - 1;
      degRem.set(v, nd);
      if (nd <= 1) queue.push(v);
    }
  }
  const inCycle = new Set<number>();
  for (const id of heavyAdj.keys()) {
    if (!pruned.has(id)) inCycle.add(id);
  }

  const isPureTwoCarbonHydrocarbon =
    carbonCount === 2 && graph.atoms.every((x) => x.atomic_num === 6 || x.atomic_num === 1);
  for (const a of graph.atoms) {
    if (a.atomic_num !== 6) continue;
    if (
      isPureTwoCarbonHydrocarbon ||
      a.formal_charge !== 0 ||
      a.radical_electrons !== 0 ||
      (a.isotope != null && a.isotope > 0)
    ) {
      result.add(a.id);
      continue;
    }
    const nbrCoords = nbrCoordsByAtom.get(a.id) ?? [];
    const nbrOrders = nbrOrdersByAtom.get(a.id) ?? [];
    if (a.lone_pairs > 0 && nbrCoords.length <= 2) {
      result.add(a.id);
      continue;
    }
    // 环内碳（如咪唑/噁唑/噻唑/嘧啶/1,3,5-三嗪/嘌呤/苯并咪唑中夹在两杂原子间的环碳）保持纯键线式，不标 HC/CH
    if (!hasCC.has(a.id) && !inCycle.has(a.id)) {
      result.add(a.id);
      continue;
    }
    if (carbonCount === 2 && !hasAnyCH) {
      result.add(a.id);
      continue;
    }
    if (nbrCoords.length === 2) {
      if (nbrOrders.every((o) => o === 2)) {
        result.add(a.id);
        continue;
      }
      const [ax, ay] = a.pos_2d;
      const v1x = nbrCoords[0][0] - ax;
      const v1y = nbrCoords[0][1] - ay;
      const v2x = nbrCoords[1][0] - ax;
      const v2y = nbrCoords[1][1] - ay;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-3 && l2 > 1e-3) {
        const cosAng = (v1x * v2x + v1y * v2y) / (l1 * l2);
        if (cosAng < -0.96) {
          result.add(a.id);
        }
      }
    }
  }

  return result;
}

export function shouldForceShowCarbonLabel(graph: ChemGraph, atom: AtomNode): boolean {
  if (atom.atomic_num !== 6) return false;
  return buildForceShowCarbonSet(graph).has(atom.id);
}

/**
 * 依据 IUPAC 2008 / ACS 1996（ChemDraw）规范计算原子符号与隐式氢的排布：
 * 1. 重原子符号（O/N/S/P/Cl 等）始终精准锚定在键交点 (x, y)，绝不因 H 而偏移；
 * 2. 碳链/环内多键杂原子（如 R–NH–R、酰胺 –C(=O)–NH–R'、吡咯/哌啶 NH）的 H 垂直堆叠在远离双键张角的空旷侧（上方或下方），彻底避免“键指向 H”的假象；
 * 3. 端基杂原子按成键方向自动翻转（HO– / –OH、H₂N– / –NH₂），重原子保持在键端点；
 * 4. 累积二烯中心碳（=C=）按规范显式标出 C。
 */
export function computeAtomLabelLayout(
  atom: AtomNode,
  neighborCoords: Array<[number, number]>,
  neighborBondOrders?: number[],
  showSkeletonCarbon = false,
  labelScale = 1
): AtomLabelLayout {
  const m = getAtomTypographyMetrics(labelScale);
  if (atom.atomic_num <= 0) {
    if (isPolymerAnchorAtom(atom)) {
      return {
        visible: false,
        kind: 'atom',
        symbol: '',
        implicitH: 0,
        hPlacement: 'none',
        symWidth: 0,
        boxHalfW: 0,
        boxHalfH: 0,
        boxLeft: 0,
        boxRight: 0,
        boxTop: 0,
        boxBottom: 0,
        textXOffset: 0,
        labelScale: m.scale,
        text: '',
        hOnLeft: false,
      };
    }
    return {
      visible: false,
      kind: 'subatomic',
      symbol: '',
      implicitH: 0,
      hPlacement: 'none',
      symWidth: 0,
      boxHalfW: 0,
      boxHalfH: 0,
      boxLeft: 0,
      boxRight: 0,
      boxTop: 0,
      boxBottom: 0,
      textXOffset: 0,
      labelScale: m.scale,
      text: '',
      hOnLeft: false,
    };
  }

  // R-group 胶囊标签独立分支（与常规原子符号严格互斥）
  if (atom.r_group_label) {
    const tag = atom.r_group_label;
    const pillW = Math.max(m.F * 1.7, measureArialTextWidth(tag, m.F) + m.pad * 2.5);
    const pillH = m.H_cap + m.pad * 2;
    const hw = pillW / 2 + m.pad * 0.45;
    const hh = pillH / 2 + m.pad * 0.45;
    return {
      visible: true,
      kind: 'rgroup',
      symbol: tag,
      implicitH: 0,
      hPlacement: 'none',
      symWidth: pillW,
      boxHalfW: hw,
      boxHalfH: hh,
      boxLeft: -hw,
      boxRight: hw,
      boxTop: -hh,
      boxBottom: hh,
      textXOffset: 0,
      labelScale: m.scale,
      text: tag,
      hOnLeft: false,
    };
  }

  // 超原子缩写标签独立分支（无背景白框 + 按实际成键字符锚定对齐 + 精确非对称 AABB）
  if (atom.superatom_label) {
    const tag = atom.superatom_label;
    const totalW = measureSuperatomTextWidth(tag, m.F, m.F_sub);
    const chars = Array.from(tag);
    let textXOffset = 0;
    if (neighborCoords.length === 1 && chars.length >= 3) {
      const [ax, ay] = atom.pos_2d;
      const dxN = neighborCoords[0][0] - ax;
      const dyN = neighborCoords[0][1] - ay;
      const lenN = Math.hypot(dxN, dyN) || 1;
      const uxN = dxN / lenN;
      if (uxN < -0.35) {
        // 键从左侧接入（如 —OMe、—NO₂、—CO₂Me、—OTf）：让首字符靠近成键锚点
        const firstW = measureSuperatomTextWidth(chars[0], m.F, m.F_sub);
        textXOffset = Math.max(0, (totalW - firstW) * 0.5);
      } else if (uxN > 0.35) {
        // 键从右侧接入（如 MeO—、O₂N—、MeO₂C—、TfO—）：让末字符靠近成键锚点
        const lastW = measureSuperatomTextWidth(chars[chars.length - 1], m.F, m.F_sub);
        textXOffset = -Math.max(0, (totalW - lastW) * 0.5);
      }
    }
    const padX = m.pad * 1.15;
    const padY = m.pad * 1.1;
    const boxLeft = textXOffset - totalW / 2 - padX;
    const boxRight = textXOffset + totalW / 2 + padX;
    const boxTop = -(m.H_cap / 2 + padY);
    const boxBottom = m.H_cap / 2 + padY;
    return {
      visible: true,
      kind: 'superatom',
      symbol: tag,
      implicitH: 0,
      hPlacement: 'none',
      symWidth: totalW,
      boxHalfW: Math.max(Math.abs(boxLeft), Math.abs(boxRight)),
      boxHalfH: Math.max(Math.abs(boxTop), Math.abs(boxBottom)),
      boxLeft,
      boxRight,
      boxTop,
      boxBottom,
      textXOffset,
      labelScale: m.scale,
      text: tag,
      hOnLeft: false,
    };
  }

  const sym = elementByNum(atom.atomic_num).symbol;
  const deg = neighborCoords.length;

  // 累积二烯（allene =C=）：2 条双键的中心碳按 IUPAC 规范应显式显示 C
  const isAlleneCenter =
    atom.atomic_num === 6 &&
    deg === 2 &&
    Boolean(neighborBondOrders && neighborBondOrders.every((o) => o === 2));

  if (
    !showSkeletonCarbon &&
    atom.atomic_num === 6 &&
    deg > 0 &&
    atom.formal_charge === 0 &&
    atom.radical_electrons === 0 &&
    !(atom.isotope != null && atom.isotope > 0) &&
    !isAlleneCenter
  ) {
    return {
      visible: false,
      kind: 'atom',
      symbol: sym,
      implicitH: atom.implicit_h,
      hPlacement: 'none',
      symWidth: 0,
      boxHalfW: 0,
      boxHalfH: 0,
      boxLeft: 0,
      boxRight: 0,
      boxTop: 0,
      boxBottom: 0,
      textXOffset: 0,
      labelScale: m.scale,
      text: '',
      hOnLeft: false,
    };
  }

  const symWidth = measureArialTextWidth(sym, m.F);
  const symHalfW = symWidth / 2 + m.pad;
  const symHalfH = m.H_cap / 2 + m.pad;
  let boxLeft = -symHalfW;
  let boxRight = symHalfW;
  let boxTop = -symHalfH;
  let boxBottom = symHalfH;
  if (atom.isotope != null && atom.isotope > 0) {
    const isoW = measureArialTextWidth(String(atom.isotope), m.F_sub);
    boxLeft = Math.min(boxLeft, -(symWidth / 2 + isoW + m.pad * 0.8));
    boxTop = Math.min(boxTop, -(m.H_cap / 2 + m.F_sub * 0.45 + m.pad));
  }
  const impH = atom.implicit_h;

  if (impH <= 0) {
    return {
      visible: true,
      kind: 'atom',
      symbol: sym,
      implicitH: 0,
      hPlacement: 'none',
      symWidth,
      boxHalfW: Math.max(Math.abs(boxLeft), Math.abs(boxRight)),
      boxHalfH: Math.max(Math.abs(boxTop), Math.abs(boxBottom)),
      boxLeft,
      boxRight,
      boxTop,
      boxBottom,
      textXOffset: 0,
      labelScale: m.scale,
      text: sym,
      hOnLeft: false,
    };
  }

  let hPlacement: HydrogenPlacement = 'right';
  if (deg === 0) {
    hPlacement = LEFT_HYDRIDE_ELEMENTS.has(atom.atomic_num) ? 'left' : 'right';
  } else {
    const [ax, ay] = atom.pos_2d;
    let sumUx = 0;
    let sumUy = 0;
    let hasLeft = false;
    let hasRight = false;
    for (const [nx, ny] of neighborCoords) {
      const dx = nx - ax;
      const dy = ny - ay;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      sumUx += ux;
      sumUy += uy;
      if (ux < -0.25) hasLeft = true;
      if (ux > 0.25) hasRight = true;
    }

    if (deg >= 2 && hasLeft && hasRight) {
      // 碳链/环内杂原子（左右均有键）：H 垂直堆叠在开角外侧（键向下则 H 在上，键向上则 H 在下）
      hPlacement = sumUy >= -0.05 ? 'top' : 'bottom';
    } else if (deg === 1) {
      // 端基杂原子：邻居在右侧则 H 置左（HO– / H₂N–），否则 H 置右（–OH / –NH₂）
      hPlacement = sumUx > 0.25 ? 'left' : 'right';
    } else {
      // 多键且均偏向同一侧（例如六元环左/右侧垂直边上的 NH）：H 放在另一侧空旷水平方向
      hPlacement = sumUx > 0.15 ? 'left' : 'right';
    }
  }

  const hW = measureArialTextWidth('H', m.F);
  const subW = impH > 1 ? measureArialTextWidth(String(impH), m.F_sub) : 0;
  const hTotalW = hW + subW;
  if (hPlacement === 'right') {
    boxRight = Math.max(boxRight, symWidth / 2 + hTotalW + m.pad);
  } else if (hPlacement === 'left') {
    boxLeft = Math.min(boxLeft, -(symWidth / 2 + hTotalW + m.pad));
  } else if (hPlacement === 'top') {
    const hy = -(m.H_cap + m.pad);
    boxTop = Math.min(boxTop, hy - m.H_cap / 2 - m.pad);
    boxLeft = Math.min(boxLeft, -hTotalW / 2 - m.pad);
    boxRight = Math.max(boxRight, hTotalW / 2 + m.pad);
  } else if (hPlacement === 'bottom') {
    const hy = m.H_cap + m.pad;
    boxBottom = Math.max(boxBottom, hy + m.H_cap / 2 + m.pad);
    boxLeft = Math.min(boxLeft, -hTotalW / 2 - m.pad);
    boxRight = Math.max(boxRight, hTotalW / 2 + m.pad);
  }

  const hStr = impH === 1 ? 'H' : `H${impH}`;
  const hOnLeft = hPlacement === 'left';
  return {
    visible: true,
    kind: 'atom',
    symbol: sym,
    implicitH: impH,
    hPlacement,
    symWidth,
    boxHalfW: Math.max(Math.abs(boxLeft), Math.abs(boxRight)),
    boxHalfH: Math.max(Math.abs(boxTop), Math.abs(boxBottom)),
    boxLeft,
    boxRight,
    boxTop,
    boxBottom,
    textXOffset: 0,
    labelScale: m.scale,
    text: hOnLeft ? `${hStr}${sym}` : `${sym}${hStr}`,
    hOnLeft,
  };
}

export type HydrogenDisplayMode = 'smart' | 'all' | 'hetero' | 'none' | 'custom';

export interface CustomAtomDisplayOptions {
  /** 显式标出所有骨架碳原子符号 C（勾选骨架碳 + 不勾选碳氢 = 示性式 CH₃–CH₂–OH） */
  showSkeletonCarbon: boolean;
  /** 展开碳原子上的隐式氢为显式 C–H 单键 */
  expandCarbonH: boolean;
  /** 展开杂原子（O/N/S/P/...）上的隐式氢为显式 X–H 单键 */
  expandHeteroH: boolean;
  /** 显式保留反应中间体上的活性位氢（如 Wheland σ-络合物的 ipso-H） */
  showActiveSiteH: boolean;
  /** 对非环高配位中心（配位数 >= 4）与展开后单中心应用等角正多边形均匀排布（已恒定开启，保留字段仅兼容历史配置） */
  equiangularLayout?: boolean;
  /** 显示 2D 立体投影（楔形/虚线等立体化学键；关闭时以纯平面单键渲染） */
  showStereoProjection?: boolean;
  /** 启用 IUPAC GR-2.3 超原子缩写（如 Ph/t-Bu/Boc/OTf/OMe，不修改底层结构图） */
  abbreviateSuperatoms?: boolean;
}

export const DEFAULT_CUSTOM_ATOM_DISPLAY: CustomAtomDisplayOptions = {
  showSkeletonCarbon: true,
  expandCarbonH: false,
  expandHeteroH: true,
  showActiveSiteH: true,
  equiangularLayout: true,
  showStereoProjection: true,
  abbreviateSuperatoms: false,
};

export function resolveAtomDisplayFlags(
  mode: HydrogenDisplayMode,
  custom?: CustomAtomDisplayOptions
): CustomAtomDisplayOptions {
  switch (mode) {
    case 'all':
      return {
        showSkeletonCarbon: true,
        expandCarbonH: true,
        expandHeteroH: true,
        showActiveSiteH: true,
        equiangularLayout: true,
        showStereoProjection: true,
        abbreviateSuperatoms: false,
      };
    case 'hetero':
      return {
        showSkeletonCarbon: false,
        expandCarbonH: false,
        expandHeteroH: true,
        showActiveSiteH: true,
        equiangularLayout: true,
        showStereoProjection: true,
        abbreviateSuperatoms: false,
      };
    case 'none':
      return {
        showSkeletonCarbon: false,
        expandCarbonH: false,
        expandHeteroH: false,
        showActiveSiteH: false,
        equiangularLayout: true,
        showStereoProjection: true,
        abbreviateSuperatoms: true,
      };
    case 'custom':
      return custom ? { ...DEFAULT_CUSTOM_ATOM_DISPLAY, ...custom } : DEFAULT_CUSTOM_ATOM_DISPLAY;
    case 'smart':
    default:
      return {
        showSkeletonCarbon: false,
        expandCarbonH: false,
        expandHeteroH: false,
        showActiveSiteH: true,
        equiangularLayout: true,
        showStereoProjection: true,
        abbreviateSuperatoms: true,
      };
  }
}

/**
 * 2D 原子与氢显示五档模式非破坏性转换（仅用于前端 SVG 渲染与 viewBox 计算，不修改底层 ChemGraph）：
 * - 'smart'（智能，默认）：
 *   1) 若基团或物种不连接碳骨架（如单独的 OH⁻、SH⁻、H₂O、NH₃、NH₄⁺、H₃O⁺、HCl、CH₄，
 *      以及不含碳骨架的无机含氧酸 H₂SO₄、HSO₄⁻、HNO₃、H₃PO₄ 等），完整展开其氢键；
 *   2) 当杂原子基团（–OH / –NH₂ / –NH– / –SH）直接连接到碳骨架时才简化合并，
 *      多碳骨架上的常规 C–H 也自动折叠隐藏；非 C/N/O/S 的直接氢化物键（B–H / Al–H / Si–H / P–H / 金属 M–H）始终展开。
 * - 'all'（全展开）：显式标出全部骨架碳 C，并展开全部 C–H 与杂原子 X–H 键。
 * - 'hetero'（杂原子）：仅展开非碳原子上的 X–H 键，碳骨架与 C–H 保持键线式简化。
 * - 'none'（全简化）：紧凑骨骼式，隐藏骨架碳并折叠所有常规非立体单键氢。
 * - 'custom'（自定义）：严格按 { showSkeletonCarbon, expandCarbonH, expandHeteroH } 三项独立开关控制。
 */
/**
 * 把显式氢展开后的立体键重新按 OCL 的 IUPAC 规则指派到合适的键（通常为 C–H / 杂原子–H）。
 * 纯显示用：只返回新的图对象，不修改 store 中的原始节点图。
 */
function reassignStereoBondsWithOcl(graph: ChemGraph): ChemGraph {
  try {
    const mol = new OclMoleculeImpl(graph.atoms.length, graph.bonds.length);
    const idToOcl = new Map<number, number>();
    const oclToId: number[] = [];
    for (const a of graph.atoms) {
      const idx = mol.addAtom(a.atomic_num);
      idToOcl.set(a.id, idx);
      oclToId[idx] = a.id;
      mol.setAtomX(idx, a.pos_2d[0] / 46);
      mol.setAtomY(idx, a.pos_2d[1] / 46);
      if (a.formal_charge) mol.setAtomCharge(idx, a.formal_charge);
      if (a.radical_electrons === 1) mol.setAtomRadical(idx, OclMoleculeImpl.cAtomRadicalStateD);
      else if (a.radical_electrons >= 2) mol.setAtomRadical(idx, OclMoleculeImpl.cAtomRadicalStateT);
      mol.setAtomMapNo(idx, a.id, false);
    }
    for (const b of graph.bonds) {
      if (!isCovalentStructuralBond(b)) continue;
      const i1 = idToOcl.get(b.from);
      const i2 = idToOcl.get(b.to);
      if (i1 === undefined || i2 === undefined) continue;
      const bi = mol.addBond(i1, i2);
      const bt = b.order >= 3
        ? OclMoleculeImpl.cBondTypeTriple
        : b.order === 2
          ? OclMoleculeImpl.cBondTypeDouble
          : b.stereo === 'Wedge'
            ? OclMoleculeImpl.cBondTypeUp
            : b.stereo === 'Dash'
              ? OclMoleculeImpl.cBondTypeDown
              : OclMoleculeImpl.cBondTypeSingle;
      mol.setBondType(bi, bt);
    }
    mol.ensureHelperArrays(OclMoleculeImpl.cHelperParities);
    mol.setStereoBondsFromParity();
    const updates = new Map<string, { stereo: BondStereo; from: number; to: number }>();
    const nBonds = mol.getAllBonds();
    for (let bi = 0; bi < nBonds; bi++) {
      const a1 = oclToId[mol.getBondAtom(0, bi)];
      const a2 = oclToId[mol.getBondAtom(1, bi)];
      const t = mol.getBondType(bi);
      const stereo: BondStereo = t === OclMoleculeImpl.cBondTypeUp ? 'Wedge' : t === OclMoleculeImpl.cBondTypeDown ? 'Dash' : 'None';
      updates.set(a1 < a2 ? a1 + '|' + a2 : a2 + '|' + a1, { stereo, from: a1, to: a2 });
    }
    const bonds = graph.bonds.map((b) => {
      if (b.order !== 1 || !isCovalentStructuralBond(b)) return b;
      // 保留特殊立体/查询语义，仅重指派标准 Wedge/Dash/None
      if (
        b.stereo !== 'None' &&
        b.stereo !== 'Wedge' &&
        b.stereo !== 'Dash'
      ) {
        return b;
      }
      const key = b.from < b.to ? b.from + '|' + b.to : b.to + '|' + b.from;
      const upd = updates.get(key);
      if (!upd) return b;
      if (upd.stereo === 'Wedge' || upd.stereo === 'Dash') {
        return { ...b, from: upd.from, to: upd.to, stereo: upd.stereo };
      }
      return upd.stereo !== b.stereo ? { ...b, stereo: upd.stereo } : b;
    });
    const out: ChemGraph = { ...graph, bonds };
    normalizeStereoDirection(out);
    return out;
  } catch {
    return graph;
  }
}

/** 辅助：判断显式氢展开时立体信息应如何处理 */
export function expandGraphHydrogensForDisplay(
  graph: ChemGraph,
  mode: HydrogenDisplayMode = 'smart',
  customOptions?: CustomAtomDisplayOptions
): ChemGraph {
  if (!graph || graph.atoms.length === 0) return graph;

  const flags = resolveAtomDisplayFlags(mode, customOptions);
  const heavyAtomsInit = graph.atoms.filter((a) => a.atomic_num !== 1);
  const heavyCountInit = heavyAtomsInit.length;

  // 辅助：判断重原子是否直接与碳原子成键（用于 smart 模式下“连接到碳骨架才简化杂原子基团”）
  const buildBondedToCarbonSet = (g: ChemGraph): Set<number> => {
    const am = new Map<number, AtomNode>();
    for (const a of g.atoms) am.set(a.id, a);
    const set = new Set<number>();
    for (const b of g.bonds) {
      const u = am.get(b.from);
      const v = am.get(b.to);
      if (!u || !v) continue;
      if (u.atomic_num === 6 && v.atomic_num !== 1) set.add(v.id);
      if (v.atomic_num === 6 && u.atomic_num !== 1) set.add(u.id);
    }
    return set;
  };

  // 第一阶段：在非 all 模式下，将冗余的非立体显式单键 H 折叠回父重原子的 implicit_h，
  // 统一「显式氢输入」与「隐式氢输入」的渲染表现。
  let workingGraph = graph;
  const allowFolding =
    mode === 'none' ||
    mode === 'custom' ||
    (mode !== 'all' && heavyCountInit > 1);

  if (allowFolding) {
    const atomMap0 = new Map<number, AtomNode>();
    for (const a of graph.atoms) atomMap0.set(a.id, a);
    const bondsByAtom0 = new Map<number, BondEdge[]>();
    for (const a of graph.atoms) bondsByAtom0.set(a.id, []);
    for (const b of graph.bonds) {
      bondsByAtom0.get(b.from)?.push(b);
      bondsByAtom0.get(b.to)?.push(b);
    }

    const bondedToCarbon0 = mode === 'smart' ? buildBondedToCarbonSet(graph) : null;
    const collapsibleHIds = new Set<number>();
    const foldedCountByParent = new Map<number, number>();
    const CARBON_ATTACHED_SIMPLIFIED_HETERO = new Set([7, 8, 16]); // N, O, S

    for (const a of graph.atoms) {
      if (a.atomic_num !== 1) continue;
      if ((a.formal_charge ?? 0) !== 0 || (a.radical_electrons ?? 0) !== 0) continue;
      if (a.is_active_site_h && flags.showActiveSiteH) continue;
      const inc = bondsByAtom0.get(a.id) ?? [];
      if (inc.length !== 1) continue;
      const b = inc[0];
      if (b.order !== 1 || b.stereo !== 'None') continue;
      const parentId = b.from === a.id ? b.to : b.from;
      const parent = atomMap0.get(parentId);
      if (!parent || parent.atomic_num === 1) continue;
      if ((parent.radical_electrons ?? 0) !== 0) continue;

      let shouldFold = false;
      if (mode === 'none') {
        shouldFold = true;
      } else if (mode === 'hetero') {
        shouldFold = parent.atomic_num === 6;
      } else if (mode === 'custom') {
        shouldFold = parent.atomic_num === 6 ? !flags.expandCarbonH : !flags.expandHeteroH;
      } else {
        // smart：多核分子折叠 C–H，以及直接连接到碳骨架的 N/O/S 杂原子基团氢；独立基团与无机酸完整展开
        if (parent.atomic_num === 6) {
          shouldFold = heavyCountInit > 1;
        } else if (CARBON_ATTACHED_SIMPLIFIED_HETERO.has(parent.atomic_num)) {
          shouldFold = Boolean(bondedToCarbon0?.has(parent.id));
        }
      }

      if (shouldFold) {
        collapsibleHIds.add(a.id);
        foldedCountByParent.set(parentId, (foldedCountByParent.get(parentId) ?? 0) + 1);
      }
    }

    if (collapsibleHIds.size > 0) {
      workingGraph = {
        ...graph,
        atoms: graph.atoms
          .filter((a) => !collapsibleHIds.has(a.id))
          .map((a) => {
            const add = foldedCountByParent.get(a.id);
            return add ? { ...a, implicit_h: (a.implicit_h ?? 0) + add } : a;
          }),
        bonds: graph.bonds.filter(
          (b) => !collapsibleHIds.has(b.from) && !collapsibleHIds.has(b.to)
        ),
      };
    }
  }

  // 若自定义模式关闭了「立体投影」，在展示副本上将立体键（楔形/虚线等）扁平化为平面单键，
  // 不修改底层 ChemGraph 数据。
  if (flags.showStereoProjection === false) {
    const hasStereo = workingGraph.bonds.some((b) => b.stereo && b.stereo !== 'None');
    if (hasStereo) {
      workingGraph = {
        ...workingGraph,
        bonds: workingGraph.bonds.map((b) =>
          b.stereo && b.stereo !== 'None' ? { ...b, stereo: 'None' as const } : b
        ),
      };
    }
  }

  const heavyAtoms = workingGraph.atoms.filter((a) => a.atomic_num !== 1);
  const heavyCount = heavyAtoms.length;
  const bondedToCarbon = mode === 'smart' ? buildBondedToCarbonSet(workingGraph) : null;
  const CARBON_ATTACHED_SIMPLIFIED_HETERO = new Set([7, 8, 16]); // N, O, S

  const shouldExpandAtom = (atom: AtomNode): boolean => {
    if (mode === 'none') return false;
    if (atom.superatom_label || atom.r_group_label) return false;
    if (atom.atomic_num === 1 || (atom.implicit_h ?? 0) <= 0) return false;
    if (mode === 'all') return true;
    if (mode === 'hetero') return atom.atomic_num !== 6;
    if (mode === 'custom') {
      return atom.atomic_num === 6 ? flags.expandCarbonH : flags.expandHeteroH;
    }
    // smart 模式：
    // 1) 单重原子物种（如单独的 OH⁻、SH⁻、H₂O、NH₃、CH₄、HCl）一律完整展开；
    // 2) 多核分子中：C–H 简化隐藏；连在碳骨架上的 N/O/S 基团（如醇/酚/羧酸/胺）简化合并；
    //    不连碳骨架的无机含氧酸（H₂SO₄/HSO₄⁻/HNO₃/H₃PO₄）与 B/Al/Si/P/金属氢化物键完整展开。
    if (heavyCount === 1) return true;
    if (atom.atomic_num === 6) return false;
    if (CARBON_ATTACHED_SIMPLIFIED_HETERO.has(atom.atomic_num)) {
      return !bondedToCarbon?.has(atom.id);
    }
    return true;
  };

  // 对所有非环高配位中心（显式连接数 >= 4，覆盖单中心与嵌在链/盐/多原子配体中的复合结构，
  // 如 SO₄²⁻、Na₂SO₄、H₂SO₄、H₃PO₄、R–SO₂–R'、Ph–SO₃⁻、新戊烷、2-溴-2-甲基丙烷、PCl₅、SF₆、[Fe(CN)₆]⁴⁻、IF₇、[Mo(CN)₈]⁴⁻）
  // 以及将会展开隐式 H 的总配位数 >= 4 中心（含全展开与自定义勾选碳氢/杂氢，如甲基丙烷 CH(CH₃)₃）与展开态单中心 2/3 配位分子，
  // 在展示副本上应用统一正多边形等角径向排布 + 子树刚体旋转平移（环原子与桥环安全跳过）。
  const applyAcyclicHighCoordLayoutForDisplay = (
    input: ChemGraph,
    willExpandH: (atom: AtomNode) => boolean
  ): ChemGraph => {
    const atoms = input.atoms;
    const bonds = input.bonds;
    if (atoms.length < 3 || bonds.length < 2) return input;

    const atomMap = new Map<number, AtomNode>();
    const posMap = new Map<number, [number, number]>();
    const adj = new Map<number, number[]>();
    const stereoAtoms = new Set<number>();
    for (const a of atoms) {
      atomMap.set(a.id, a);
      posMap.set(a.id, [a.pos_2d[0], a.pos_2d[1]]);
      adj.set(a.id, []);
    }
    for (const b of bonds) {
      if (!atomMap.has(b.from) || !atomMap.has(b.to) || b.from === b.to) continue;
      adj.get(b.from)!.push(b.to);
      adj.get(b.to)!.push(b.from);
      if (b.stereo && b.stereo !== 'None') {
        stereoAtoms.add(b.from);
        stereoAtoms.add(b.to);
      }
    }

    // 1. Tarjan 桥边检测：识别全部环边与环原子（非桥边端点均为环原子，绝不拆环）
    const disc = new Map<number, number>();
    const low = new Map<number, number>();
    const ringAtoms = new Set<number>();
    let timer = 0;
    const dfsBridge = (u: number, parent: number) => {
      disc.set(u, ++timer);
      low.set(u, timer);
      for (const v of adj.get(u) ?? []) {
        if (v === parent) continue;
        if (!disc.has(v)) {
          dfsBridge(v, u);
          low.set(u, Math.min(low.get(u)!, low.get(v)!));
          if (low.get(v)! <= disc.get(u)!) {
            ringAtoms.add(u);
            ringAtoms.add(v);
          }
        } else {
          low.set(u, Math.min(low.get(u)!, disc.get(v)!));
          ringAtoms.add(u);
          ringAtoms.add(v);
        }
      }
    };
    for (const a of atoms) {
      if (!disc.has(a.id)) dfsBridge(a.id, -1);
    }

    // 2. 划分连通分量（确保 Na₂SO₄、KAl(SO₄)₂ 等多碎片盐类的 SO₄²⁻ 照常触发）
    const compOf = new Map<number, number[]>();
    const visitedComp = new Set<number>();
    for (const a of atoms) {
      if (visitedComp.has(a.id)) continue;
      const comp: number[] = [];
      const queue = [a.id];
      visitedComp.add(a.id);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        comp.push(cur);
        for (const nb of adj.get(cur) ?? []) {
          if (!visitedComp.has(nb)) {
            visitedComp.add(nb);
            queue.push(nb);
          }
        }
      }
      for (const id of comp) compOf.set(id, comp);
    }

    // 3. 基准键长取全图中位键长（钳制到 [40, 56]）
    const lens: number[] = [];
    for (const b of bonds) {
      const pu = posMap.get(b.from);
      const pv = posMap.get(b.to);
      if (!pu || !pv) continue;
      const d = Math.hypot(pv[0] - pu[0], pv[1] - pu[1]);
      if (d > 4) lens.push(d);
    }
    lens.sort((a, b) => a - b);
    const rawMedian = lens.length > 0 ? lens[Math.floor(lens.length / 2)] : 46;
    const baseLen = Math.max(40, Math.min(56, rawMedian));

    // 辅助：获取从 hub 经由 child 侧可达的完整子树（hub 非环原子，故各分支严格互不相交）
    const getSubtree = (hubId: number, childId: number): number[] => {
      const sub: number[] = [];
      const seen = new Set<number>([hubId, childId]);
      const q = [childId];
      while (q.length > 0) {
        const cur = q.shift()!;
        sub.push(cur);
        for (const nb of adj.get(cur) ?? []) {
          if (!seen.has(nb)) {
            seen.add(nb);
            q.push(nb);
          }
        }
      }
      return sub;
    };

    const getTotalCoord = (id: number): number => {
      const a = atomMap.get(id)!;
      const deg = adj.get(id)?.length ?? 0;
      const impH = willExpandH(a) ? Math.max(0, Math.round(a.implicit_h ?? 0)) : 0;
      return deg + impH;
    };

    const isQualifyingHub = (id: number): boolean => {
      if (ringAtoms.has(id) || stereoAtoms.has(id)) return false;
      const deg = adj.get(id)?.length ?? 0;
      if (deg < 2) return false;
      if (deg >= 4) return true;
      const totalCoord = getTotalCoord(id);
      if (totalCoord >= 4 && deg >= 3) return true;
      // 单中心 2/3 配位小分子（仅当该分量存在待展开隐式 H 且全分量仅此一中心，不动普通锯齿链）
      const comp = compOf.get(id) ?? [];
      if (
        comp.length === deg + 1 &&
        (deg === 2 || deg === 3) &&
        comp.some((cid) => {
          const ca = atomMap.get(cid);
          return ca ? willExpandH(ca) && (ca.implicit_h ?? 0) > 0 : false;
        })
      ) {
        return true;
      }
      return false;
    };

    // 4. 找出全部合格中心并按连通分量 BFS 逐个刚体对齐
    let mutated = false;
    const processedComps = new Set<number[]>();
    for (const a of atoms) {
      const comp = compOf.get(a.id)!;
      if (processedComps.has(comp)) continue;
      processedComps.add(comp);

      const hubIds = comp.filter((id) => isQualifyingHub(id));
      if (hubIds.length === 0) continue;

      // 选总配位数最高者作根中心
      hubIds.sort((x, y) => getTotalCoord(y) - getTotalCoord(x));
      const rootHub = hubIds[0];

      // 从 rootHub 做 BFS 确定每个中心在分量树中的入边父节点
      const parentOf = new Map<number, number | null>();
      const bfsOrder: number[] = [];
      const seenBfs = new Set<number>([rootHub]);
      const qBfs = [rootHub];
      parentOf.set(rootHub, null);
      while (qBfs.length > 0) {
        const cur = qBfs.shift()!;
        if (isQualifyingHub(cur)) bfsOrder.push(cur);
        for (const nb of adj.get(cur) ?? []) {
          if (!seenBfs.has(nb)) {
            seenBfs.add(nb);
            parentOf.set(nb, cur);
            qBfs.push(nb);
          }
        }
      }

      for (const hubId of bfsOrder) {
        const hub = atomMap.get(hubId)!;
        const hubPos = posMap.get(hubId)!;
        const nbs = adj.get(hubId) ?? [];
        const n = nbs.length;
        const hasImplicitOnHub = willExpandH(hub) && (hub.implicit_h ?? 0) > 0;
        const totalCoord = getTotalCoord(hubId);
        const parentNb = parentOf.get(hubId) ?? null;

        // 计算各邻居子树规模与是否含环
        const branchInfo = nbs.map((nbId) => {
          const sub = getSubtree(hubId, nbId);
          const hasRing = sub.some((id) => ringAtoms.has(id));
          const p = posMap.get(nbId)!;
          const curAng = Math.atan2(p[1] - hubPos[1], p[0] - hubPos[0]);
          const nbAtom = atomMap.get(nbId);
          const hasImpH = Boolean(nbAtom && willExpandH(nbAtom) && (nbAtom.implicit_h ?? 0) > 0);
          const hasNestedHub = sub.some((id) => id !== nbId && isQualifyingHub(id)) || isQualifyingHub(nbId);
          return { nbId, sub, size: sub.length, hasRing, curAng, hasImpH, hasNestedHub };
        });

        // 高配位自适应键长：保证正 n 边形相邻配体弦长 >= 1.05 * baseLen（覆盖 7–10+ 配位）
        const dMin = baseLen * 1.05;
        const baseEffLen =
          totalCoord <= 5
            ? baseLen
            : totalCoord === 6
              ? Math.round(baseLen * 1.05)
              : Math.min(
                  Math.round(baseLen * 2.05),
                  Math.max(baseLen, Math.round(dMin / (2 * Math.sin(Math.PI / totalCoord))))
                );

        // 确定锁定锚定邻居（不旋转其子树，例如 Ph–SO₃⁻ 的苯环或 BFS 上级父链）
        let lockedNbId: number | null = parentNb;
        if (lockedNbId === null && totalCoord === 4 && n === 4) {
          const heavyBranches = branchInfo.filter((b) => b.size > 1 || b.hasRing);
          if (heavyBranches.length === 1) {
            lockedNbId = heavyBranches[0].nbId;
          }
        }

        // 为可移动邻居分配目标角度
        const assignments = new Map<number, number>();
        let isXCross4 = false;
        if (lockedNbId !== null) {
          const locked = branchInfo.find((b) => b.nbId === lockedNbId)!;
          const movable = branchInfo
            .filter((b) => b.nbId !== lockedNbId)
            .sort((x, y) => {
              const ax = (x.curAng - locked.curAng + Math.PI * 4) % (Math.PI * 2);
              const ay = (y.curAng - locked.curAng + Math.PI * 4) % (Math.PI * 2);
              return ax - ay;
            });
          // 其余槽位严格按正多边形等角顺延
          for (let i = 0; i < movable.length; i++) {
            assignments.set(
              movable[i].nbId,
              locked.curAng + (2 * Math.PI * (i + 1)) / totalCoord
            );
          }
        } else if (totalCoord === 4 && n === 4) {
          const heavyBranches = branchInfo.filter((b) => b.size > 1 || b.hasRing);
          if (heavyBranches.length === 2) {
            // 链中 4 配位（如 H₂SO₄、R–SO₂–R'、R–C(CH₃)₂–R'）：两重分支放水平 180°/0°，两轻端基放上下 -90°/90°
            const sortedHeavy = [...heavyBranches].sort(
              (x, y) => posMap.get(x.nbId)![0] - posMap.get(y.nbId)![0]
            );
            assignments.set(sortedHeavy[0].nbId, Math.PI);
            assignments.set(sortedHeavy[1].nbId, 0);
            const leaves = branchInfo
              .filter((b) => b.nbId !== sortedHeavy[0].nbId && b.nbId !== sortedHeavy[1].nbId)
              .sort((x, y) => posMap.get(x.nbId)![1] - posMap.get(y.nbId)![1]);
            assignments.set(leaves[0].nbId, -Math.PI / 2);
            assignments.set(leaves[1].nbId, Math.PI / 2);
          } else if (heavyBranches.length >= 3) {
            // IUPAC GR-3.2：带多原子延长支链的 4 配位对称季碳（如季戊四醇、3,3-二乙基戊烷）
            // 整体旋转 45° 为 × 字交叉，并对称外展避开 卐 字风车与基团撞车
            isXCross4 = true;
            const slots = [(-3 * Math.PI) / 4, -Math.PI / 4, Math.PI / 4, (3 * Math.PI) / 4];
            const sorted = [...branchInfo].sort((x, y) => x.curAng - y.curAng);
            for (let i = 0; i < sorted.length; i++) {
              assignments.set(sorted[i].nbId, slots[i]);
            }
          } else {
            // 单原子端基 4 配位（SO₄²⁻、PO₄³⁻、ClO₄⁻、CCl₄、新戊烷、2-溴-2-甲基丙烷等）：标准 + 字正交十字
            const slots = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
            const sorted = [...branchInfo].sort((x, y) => x.curAng - y.curAng);
            for (let i = 0; i < sorted.length; i++) {
              assignments.set(sorted[i].nbId, slots[i]);
            }
          }
        } else if (totalCoord === 4 && n === 3 && hasImplicitOnHub) {
          // 甲基丙烷型（全展开）：左、右、下放 3 个取代基，正上 (-π/2) 留给中心 CH 的显式 H
          const slots = [Math.PI, 0, Math.PI / 2];
          const sorted = [...branchInfo].sort((x, y) => x.curAng - y.curAng);
          for (let i = 0; i < sorted.length; i++) {
            assignments.set(sorted[i].nbId, slots[i]);
          }
        } else {
          // 2/3/5/6/7/8/9/10+ 配位等角正多边形辐射：
          // - 奇数（5/7/9）与 6 配位（八面体经典投影）：顶点朝上 (-π/2)，保留左右镜像对称轴
          // - 8/10 等更大偶数配位带延长支链时：错开半步相位 (-π/2 + π/n)，如 8 配位 22.5°、10 配位 18°
          const hasExtendedArm = branchInfo.some((b) => b.size > 1 || b.hasRing);
          const startAngle =
            totalCoord >= 8 && totalCoord % 2 === 0 && hasExtendedArm
              ? -Math.PI / 2 + Math.PI / totalCoord
              : -Math.PI / 2;
          const slots =
            totalCoord === 2
              ? (hub.lone_pairs ?? 0) > 0
                ? [Math.PI / 6, (5 * Math.PI) / 6]
                : [Math.PI, 0]
              : totalCoord === 3
                ? [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]
                : Array.from(
                    { length: n },
                    (_, i) => startAngle + (2 * Math.PI * i) / totalCoord
                  );
          const sorted = [...branchInfo].sort((x, y) => x.curAng - y.curAng);
          for (let i = 0; i < sorted.length; i++) {
            assignments.set(sorted[i].nbId, slots[i % slots.length]);
          }
        }

        // 对每个可移动分支执行刚体旋转 + 平移（保持子树内部键长与环几何完全无损）
        const anyLigHasImpH = branchInfo.some((b) => b.hasImpH);
        for (const b of branchInfo) {
          const targetAng = assignments.get(b.nbId);
          if (targetAng === undefined) continue;
          const oldNbPos = posMap.get(b.nbId)!;
          const curAng = Math.atan2(oldNbPos[1] - hubPos[1], oldNbPos[0] - hubPos[0]);
          const dAng = targetAng - curAng;
          const cosD = Math.cos(dAng);
          const sinD = Math.sin(dAng);

          // 全展开带隐式 H 端基或相邻双高配位中心时适度拉长连接键防碰撞
          let bondLen = baseEffLen;
          if (anyLigHasImpH) {
            bondLen = Math.max(bondLen, Math.round(baseLen * 1.45));
          }
          if (b.hasNestedHub && (anyLigHasImpH || hasImplicitOnHub)) {
            bondLen = Math.max(bondLen, Math.round(baseLen * 1.52));
          }

          const newNbX = hubPos[0] + Math.cos(targetAng) * bondLen;
          const newNbY = hubPos[1] + Math.sin(targetAng) * bondLen;
          for (const wId of b.sub) {
            const wp = posMap.get(wId)!;
            const rx = wp[0] - oldNbPos[0];
            const ry = wp[1] - oldNbPos[1];
            const nx = newNbX + rx * cosD - ry * sinD;
            const ny = newNbY + rx * sinD + ry * cosD;
            posMap.set(wId, [Math.round(nx * 10) / 10, Math.round(ny * 10) / 10]);
          }

          // 1) 线性 sp 配体/炔基/氰基/羰基（如 C(C#N)4、Fe(CO)5、[Fe(CN)6]4-、[Mo(CN)8]4-）：
          //    强制远端键与 hub -> nb 同轴共线（180° 直线），避免 OCL 原始弯角造成 7°–45° 折弯
          const childIds = (adj.get(b.nbId) ?? []).filter((id) => id !== hubId && b.sub.includes(id));
          const bondOrderBetween = (u: number, v: number): number => {
            const found = bonds.find((e) => (e.from === u && e.to === v) || (e.from === v && e.to === u));
            return found?.order ?? 1;
          };
          const isLinearSpArm =
            childIds.length === 1 &&
            (bondOrderBetween(b.nbId, childIds[0]) >= 3 ||
              (bondOrderBetween(hubId, b.nbId) === 2 && bondOrderBetween(b.nbId, childIds[0]) === 2));

          if (isLinearSpArm) {
            const cp = posMap.get(childIds[0])!;
            const cdx = cp[0] - newNbX;
            const cdy = cp[1] - newNbY;
            if (Math.hypot(cdx, cdy) > 1e-3) {
              const rotChild = targetAng - Math.atan2(cdy, cdx);
              const cosR = Math.cos(rotChild);
              const sinR = Math.sin(rotChild);
              for (const wId of b.sub) {
                if (wId === b.nbId) continue;
                const wp = posMap.get(wId)!;
                const vx = wp[0] - newNbX;
                const vy = wp[1] - newNbY;
                const mx = newNbX + vx * cosR - vy * sinR;
                const my = newNbY + vx * sinR + vy * cosR;
                posMap.set(wId, [Math.round(mx * 10) / 10, Math.round(my * 10) / 10]);
              }
            }
          } else if (isXCross4 && b.size >= 2 && !b.hasRing && childIds.length > 0) {
            // 2) × 字 45° 季碳非直线延长臂严格水平对称外展（左两臂 180°、右两臂 0°）：
            //    消除 OCL 原始输入角微差造成的左右不对称，并将上下成对基团间距从 0.896L 提升至 √2·L ≈ 1.414L
            const desiredOutAng = Math.cos(targetAng) >= 0 ? 0 : Math.PI;
            let cdx = 0;
            let cdy = 0;
            for (const cid of childIds) {
              const cp = posMap.get(cid)!;
              cdx += cp[0] - newNbX;
              cdy += cp[1] - newNbY;
            }
            cdx /= childIds.length;
            cdy /= childIds.length;
            if (Math.hypot(cdx, cdy) > 1e-3) {
              const rotChild = desiredOutAng - Math.atan2(cdy, cdx);
              const cosR = Math.cos(rotChild);
              const sinR = Math.sin(rotChild);
              for (const wId of b.sub) {
                if (wId === b.nbId) continue;
                const wp = posMap.get(wId)!;
                const vx = wp[0] - newNbX;
                const vy = wp[1] - newNbY;
                const mx = newNbX + vx * cosR - vy * sinR;
                const my = newNbY + vx * sinR + vy * cosR;
                posMap.set(wId, [Math.round(mx * 10) / 10, Math.round(my * 10) / 10]);
              }
            }
            // 多原子延长臂（如 C(CH2CH2OH)4）：强制上下臂远离水平中轴向外镜像展开，消除对折碰撞
            if (b.size >= 3) {
              const childSet = new Set(childIds);
              const distal = b.sub.filter((wId) => wId !== b.nbId && !childSet.has(wId));
              if (distal.length > 0) {
                const avgDy =
                  distal.reduce((s, wId) => s + (posMap.get(wId)![1] - newNbY), 0) / distal.length;
                const isUpper = Math.sin(targetAng) < -0.1;
                const isLower = Math.sin(targetAng) > 0.1;
                if ((isUpper && avgDy > 0.5) || (isLower && avgDy < -0.5)) {
                  for (const wId of b.sub) {
                    if (wId === b.nbId) continue;
                    const wp = posMap.get(wId)!;
                    posMap.set(wId, [wp[0], Math.round((2 * newNbY - wp[1]) * 10) / 10]);
                  }
                }
              }
            }
          }
          mutated = true;
        }
      }
    }

    if (!mutated) return input;
    return {
      ...input,
      atoms: input.atoms.map((a) => {
        const p = posMap.get(a.id);
        return p ? { ...a, pos_2d: p } : a;
      }),
    };
  };

  // 等角排布恒定开启（避免与大 Π 键内切圆弧产生几何兼容问题）
  workingGraph = applyAcyclicHighCoordLayoutForDisplay(workingGraph, shouldExpandAtom);

  if (mode === 'none') return workingGraph;

  let anyExpanded = false;
  for (const a of workingGraph.atoms) {
    if (shouldExpandAtom(a)) {
      anyExpanded = true;
      break;
    }
  }
  if (!anyExpanded) return workingGraph;

  graph = workingGraph;

  const atomById = new Map<number, AtomNode>();
  for (const a of graph.atoms) atomById.set(a.id, a);

  const neighborAnglesByAtom = new Map<number, number[]>();
  const maxBondOrderByAtom = new Map<number, number>();
  for (const a of graph.atoms) {
    neighborAnglesByAtom.set(a.id, []);
    maxBondOrderByAtom.set(a.id, 1);
  }
  const heavyBondLengths: number[] = [];
  for (const b of graph.bonds) {
    const u = atomById.get(b.from);
    const v = atomById.get(b.to);
    if (!u || !v) continue;
    const dx = v.pos_2d[0] - u.pos_2d[0];
    const dy = v.pos_2d[1] - u.pos_2d[1];
    const len = Math.hypot(dx, dy);
    if (len > 4) heavyBondLengths.push(len);
    neighborAnglesByAtom.get(u.id)!.push(Math.atan2(dy, dx));
    neighborAnglesByAtom.get(v.id)!.push(Math.atan2(-dy, -dx));
    maxBondOrderByAtom.set(u.id, Math.max(maxBondOrderByAtom.get(u.id) ?? 1, b.order));
    maxBondOrderByAtom.set(v.id, Math.max(maxBondOrderByAtom.get(v.id) ?? 1, b.order));
  }

  heavyBondLengths.sort((a, b) => a - b);
  const medianBondLen =
    heavyBondLengths.length > 0
      ? heavyBondLengths[Math.floor(heavyBondLengths.length / 2)]
      : BOND_LEN;
  // 依 IUPAC 2008 规范保持 X–H 键与骨架键比例协调（默认 0.88×，不再截断至 34px 半长）
  const H_BOND_LEN = Math.max(32, Math.round(medianBondLen * 0.88));

  // 点到线段的最短距离（用于避开所有非邻接化学键，杜绝 H 原子落到键中间）
  const pointToSegmentDist = (
    px: number,
    py: number,
    ax: number,
    ay: number,
    bx: number,
    by: number
  ): number => {
    const vx = bx - ax;
    const vy = by - ay;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
    return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
  };

  // 判断两条线段是否相交（用于严禁 X—H 键穿越其他化学键）
  const segmentsCross = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number
  ): boolean => {
    const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
      (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
    const d1 = ccw(ax, ay, bx, by, cx, cy);
    const d2 = ccw(ax, ay, bx, by, dx, dy);
    const d3 = ccw(cx, cy, dx, dy, ax, ay);
    const d4 = ccw(cx, cy, dx, dy, bx, by);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };

  const nextAtoms: AtomNode[] = [];
  const addedAtoms: AtomNode[] = [];
  const addedBonds: BondEdge[] = [];

  // 评估某个候选 H 坐标 (hx, hy) 与全图其他原子和键段的净空得分（越大越安全）
  const scoreHydrogenPlacement = (
    parent: AtomNode,
    hx: number,
    hy: number,
    occupiedAngles: number[]
  ): number => {
    const px = parent.pos_2d[0];
    const py = parent.pos_2d[1];
    const ang = Math.atan2(hy - py, hx - px);

    // 1. 相对父原子已有邻键（含已放置的同父 H）的最小夹角
    let minAngDiff = Math.PI;
    for (const oa of occupiedAngles) {
      let diff = Math.abs(ang - oa) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < minAngDiff) minAngDiff = diff;
    }

    // 2. 与所有非父原子的最小距离
    let minAtomDist = Infinity;
    for (const other of graph.atoms) {
      if (other.id === parent.id) continue;
      const d = Math.hypot(hx - other.pos_2d[0], hy - other.pos_2d[1]);
      if (d < minAtomDist) minAtomDist = d;
    }
    for (const other of addedAtoms) {
      const d = Math.hypot(hx - other.pos_2d[0], hy - other.pos_2d[1]);
      if (d < minAtomDist) minAtomDist = d;
    }

    // 3. 与所有非关联键段的最小距离及是否穿越键段
    let minBondDist = Infinity;
    let crosses = 0;
    for (const b of graph.bonds) {
      if (b.from === parent.id || b.to === parent.id) continue;
      const u = atomById.get(b.from);
      const v = atomById.get(b.to);
      if (!u || !v) continue;
      const d = pointToSegmentDist(hx, hy, u.pos_2d[0], u.pos_2d[1], v.pos_2d[0], v.pos_2d[1]);
      if (d < minBondDist) minBondDist = d;
      if (segmentsCross(px, py, hx, hy, u.pos_2d[0], u.pos_2d[1], v.pos_2d[0], v.pos_2d[1])) {
        crosses += 1;
      }
    }

    const clearance = Math.min(minAtomDist, minBondDist);
    const severeCollisionPenalty = minAtomDist < 17 ? (17 - minAtomDist) * 14 : 0;
    return (
      Math.min(clearance, H_BOND_LEN * 1.4) * 2.2 +
      minAngDiff * 24 -
      crosses * 160 -
      severeCollisionPenalty
    );
  };

  const pickHydrogenAngles = (atom: AtomNode, count: number, nbAngles: number[]): number[] => {
    if (nbAngles.length === 0) {
      if (count === 1) {
        return [LEFT_HYDRIDE_ELEMENTS.has(atom.atomic_num) ? Math.PI : 0];
      }
      if (count === 2) {
        if (atom.atomic_num === 4 || atom.atomic_num === 12) return [Math.PI, 0];
        return [Math.PI * 0.2, Math.PI * 0.8];
      }
      if (count === 3) {
        return [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6];
      }
      if (count === 4) {
        return [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
      }
      return Array.from({ length: count }, (_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / count);
    }

    // 端基原子（仅连 1 条重键，如 -OH / -SH / -NH2 / -CH3 / -C≡CH）：
    // 必须沿重键反方向（opp = a0 + π）呈教科书 120°/90° 扇形向外展开，绝不回折到重键两侧 30° 内
    if (nbAngles.length === 1) {
      const opp = nbAngles[0] + Math.PI;
      if (count === 1) {
        if ((maxBondOrderByAtom.get(atom.id) ?? 1) >= 3) {
          return [opp];
        }
        // -OH / -SH / =CH- 采用 120° 折角（opp ± 60°），选与全图其他原子/键净空更大的一侧
        const c1 = opp - Math.PI / 3;
        const c2 = opp + Math.PI / 3;
        const s1 = scoreHydrogenPlacement(
          atom,
          atom.pos_2d[0] + Math.cos(c1) * H_BOND_LEN,
          atom.pos_2d[1] + Math.sin(c1) * H_BOND_LEN,
          nbAngles
        );
        const s2 = scoreHydrogenPlacement(
          atom,
          atom.pos_2d[0] + Math.cos(c2) * H_BOND_LEN,
          atom.pos_2d[1] + Math.sin(c2) * H_BOND_LEN,
          nbAngles
        );
        return [s1 >= s2 ? c1 : c2];
      }
      if (count === 2) {
        // -NH2 / =CH2：标准 120° 夹角向外张开
        return [opp - Math.PI / 3, opp + Math.PI / 3];
      }
      if (count === 3) {
        // -CH3 / -NH3+：标准正交三叉向外展开
        return [opp - Math.PI / 2, opp, opp + Math.PI / 2];
      }
    }

    // 2+ 邻键原子：找到最大空角扇区，以角平分线为中心对称展开，保证与已有重键留足安全夹角
    const sorted = [...nbAngles].sort((a, b) => a - b);
    let bestStart = sorted[0];
    let bestGap = -1;
    for (let i = 0; i < sorted.length; i++) {
      const a1 = sorted[i];
      const a2 = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + Math.PI * 2;
      const gap = a2 - a1;
      if (gap > bestGap) {
        bestGap = gap;
        bestStart = a1;
      }
    }

    const mid = bestStart + bestGap / 2;
    if (count === 1) {
      return [mid];
    }
    const maxSpread = Math.min(bestGap * 0.62, (Math.PI / 3) * (count - 1));
    const startAng = mid - maxSpread / 2;
    return Array.from(
      { length: count },
      (_, i) => startAng + (maxSpread * i) / Math.max(1, count - 1)
    );
  };

  let syntheticAtomId = -10000;
  let syntheticBondId = -10000;
  const addedParentIndices: Array<{ parentIdx: number; parentZ: number; hCount: number }> = [];

  for (let aIdx = 0; aIdx < graph.atoms.length; aIdx++) {
    const a = graph.atoms[aIdx];
    if (!shouldExpandAtom(a)) {
      nextAtoms.push(a);
      continue;
    }
    const hCount = Math.max(0, Math.round(a.implicit_h));
    nextAtoms.push({ ...a, implicit_h: 0 });
    const nbAngles = [...(neighborAnglesByAtom.get(a.id) ?? [])];
    const baseAngles = pickHydrogenAngles(a, hCount, nbAngles);
    const occupiedAngles = [...nbAngles];

    for (const baseAng of baseAngles) {
      // 对每个 H 做局部微调避碰：若默认角度接近其他原子或穿越键段，自动寻找最安全角度与长度
      let bestAng = baseAng;
      let bestLen = H_BOND_LEN;
      let bestScore = scoreHydrogenPlacement(
        a,
        a.pos_2d[0] + Math.cos(baseAng) * H_BOND_LEN,
        a.pos_2d[1] + Math.sin(baseAng) * H_BOND_LEN,
        occupiedAngles
      );

      // 当默认位置净空不足（如环癸五烯环内双反式 C–H 碰撞）时，在局部扇区内微调角度并允许进一步缩短键长
      if (bestScore < 58) {
        const offsets = [0, 0.22, -0.22, 0.44, -0.44, 0.68, -0.68];
        const lengths = [
          H_BOND_LEN,
          Math.max(18, Math.round(H_BOND_LEN * 0.80)),
          Math.max(13, Math.round(H_BOND_LEN * 0.58)),
        ];
        for (const len of lengths) {
          for (const off of offsets) {
            const candAng = baseAng + off;
            const sc = scoreHydrogenPlacement(
              a,
              a.pos_2d[0] + Math.cos(candAng) * len,
              a.pos_2d[1] + Math.sin(candAng) * len,
              occupiedAngles
            );
            if (sc > bestScore + 2) {
              bestScore = sc;
              bestAng = candAng;
              bestLen = len;
            }
          }
        }
      }

      occupiedAngles.push(bestAng);
      const hid = syntheticAtomId--;
      const bid = syntheticBondId--;
      addedAtoms.push({
        id: hid,
        atomic_num: 1,
        element: 'H',
        pos_2d: [
          Math.round((a.pos_2d[0] + Math.cos(bestAng) * bestLen) * 10) / 10,
          Math.round((a.pos_2d[1] + Math.sin(bestAng) * bestLen) * 10) / 10,
        ],
        pos_3d: [0, 0, 0],
        formal_charge: 0,
        radical_electrons: 0,
        implicit_h: 0,
        lone_pairs: 0,
      });
      addedBonds.push({
        id: bid,
        from: a.id,
        to: hid,
        order: 1,
        stereo: 'None',
      });
      addedParentIndices.push({ parentIdx: aIdx, parentZ: a.atomic_num, hCount });
    }
  }

  // 将部分电荷与福井指数同步扩展到展示用显式 H 上（如 HBr / HCl / H2O 的质子 H），
  // 避免展开隐式氢后 H 原子在热图与数值标注中缺失。
  let nextOverlays = graph.overlays;
  if (addedAtoms.length > 0 && graph.overlays) {
    const baseQ = graph.overlays.partial_charges ?? [];
    const nextQ = baseQ.length > 0 ? [...baseQ] : [];
    const baseFn = graph.overlays.fukui_nucleophilic;
    const nextFn = baseFn && baseFn.length > 0 ? [...baseFn] : baseFn;
    const baseFp = graph.overlays.fukui_electrophilic;
    const nextFp = baseFp && baseFp.length > 0 ? [...baseFp] : baseFp;
    const isSingleHeavy = graph.atoms.length === 1;

    for (const meta of addedParentIndices) {
      const pq = baseQ[meta.parentIdx];
      if (nextQ.length > 0) {
        if (typeof pq === 'number') {
          if (isSingleHeavy && pq < 0) {
            nextQ.push(Math.round((-pq / Math.max(1, meta.hCount)) * 1000) / 1000);
          } else if (
            (meta.parentZ === 7 || meta.parentZ === 8 || meta.parentZ === 9 || meta.parentZ === 16 || meta.parentZ === 17 || meta.parentZ === 35 || meta.parentZ === 53) &&
            pq < -0.04
          ) {
            nextQ.push(Math.round(Math.min(0.32, Math.max(0.08, (-pq * 0.65) / Math.max(1, meta.hCount))) * 1000) / 1000);
          } else {
            nextQ.push(0.04);
          }
        } else {
          nextQ.push(0);
        }
      }
      const isProticParent =
        meta.parentZ === 7 || meta.parentZ === 8 || meta.parentZ === 9 || meta.parentZ === 16 || meta.parentZ === 17 || meta.parentZ === 35 || meta.parentZ === 53;
      const isHydrideParent =
        meta.parentZ === 3 || meta.parentZ === 5 || meta.parentZ === 11 || meta.parentZ === 13 || meta.parentZ === 14;
      if (nextFn && nextFn.length > 0) {
        nextFn.push(isHydrideParent ? 0.45 : 0.01);
      }
      if (nextFp && nextFp.length > 0) {
        const parentFp = baseFp?.[meta.parentIdx] ?? 0.2;
        nextFp.push(isProticParent ? Math.max(0.35, parentFp * 1.15) : 0.02);
      }
    }
    nextOverlays = {
      ...graph.overlays,
      partial_charges: nextQ,
      fukui_nucleophilic: nextFn,
      fukui_electrophilic: nextFp,
    };
  }

  const expanded: ChemGraph = {
    ...graph,
    atoms: [...nextAtoms, ...addedAtoms],
    bonds: [...graph.bonds, ...addedBonds],
    overlays: nextOverlays,
  };
  // 显式氢展开后，按 IUPAC 规则把楔形/虚线键尽量指派到 C–H / X–H 键上（教材式立体表达）
  if (
    flags.showStereoProjection !== false &&
    addedAtoms.length > 0 &&
    graph.bonds.some((b) => b.stereo === 'Wedge' || b.stereo === 'Dash')
  ) {
    return reassignStereoBondsWithOcl(expanded);
  }
  return expanded;
}

export function formatAtomLabel(
  atom: AtomNode,
  neighborCoords: Array<[number, number]>
): { text: string; hOnLeft: boolean } {
  const layout = computeAtomLabelLayout(atom, neighborCoords);
  return { text: layout.text, hOnLeft: layout.hOnLeft };
}

/**
 * 射线与局部非对称 AABB [boxLeft, boxRight] × [boxTop, boxBottom] 的精确出口参数 t。
 * 支持平移平行线（如双键/三键副线）从偏移起点 (ox, oy) 出发求交：若未命中 AABB 则返回 0。
 */
export function rayAabbExit(
  layout: AtomLabelLayout | null,
  ox: number,
  oy: number,
  dirX: number,
  dirY: number,
  maxLen: number
): number {
  if (!layout || !layout.visible) return 0;
  let tMin = -Infinity;
  let tMax = Infinity;
  if (Math.abs(dirX) > 1e-6) {
    const tx1 = (layout.boxLeft - ox) / dirX;
    const tx2 = (layout.boxRight - ox) / dirX;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  } else if (ox < layout.boxLeft || ox > layout.boxRight) {
    return 0;
  }
  if (Math.abs(dirY) > 1e-6) {
    const ty1 = (layout.boxTop - oy) / dirY;
    const ty2 = (layout.boxBottom - oy) / dirY;
    tMin = Math.max(tMin, Math.min(ty1, ty2));
    tMax = Math.min(tMax, Math.max(ty1, ty2));
  } else if (oy < layout.boxTop || oy > layout.boxBottom) {
    return 0;
  }
  if (tMax < Math.max(0, tMin)) return 0;
  return Math.max(0, Math.min(tMax, maxLen));
}

/**
 * 计算化学键线段在可见原子/超原子/R-group 标签精确 AABB 边界处的裁剪端点（Zero-Masking），
 * 使单/双/三键与立体键干净且垂直地止于符号外缘，绝不刺穿文字也无需背景白框遮盖。
 */
export function clipBondEndpoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  startLayout: AtomLabelLayout | null,
  endLayout: AtomLabelLayout | null
): { x1: number; y1: number; x2: number; y2: number; dx: number; dy: number; len: number } {
  const rawDx = x2 - x1;
  const rawDy = y2 - y1;
  const rawLen = Math.hypot(rawDx, rawDy) || 1;
  const ux = rawDx / rawLen;
  const uy = rawDy / rawLen;

  const trimA = rayAabbExit(startLayout, 0, 0, ux, uy, rawLen * 0.48);
  const trimB = rayAabbExit(endLayout, 0, 0, -ux, -uy, rawLen * 0.48);

  const cx1 = x1 + ux * trimA;
  const cy1 = y1 + uy * trimA;
  const cx2 = x2 - ux * trimB;
  const cy2 = y2 - uy * trimB;
  const dx = cx2 - cx1;
  const dy = cy2 - cy1;
  return {
    x1: cx1,
    y1: cy1,
    x2: cx2,
    y2: cy2,
    dx,
    dy,
    len: Math.hypot(dx, dy) || 1,
  };
}

/**
 * 对平行偏移键线（双键副线/三键外线）执行精确射线–AABB 裁剪，确保外线不穿入宽标签或孤立原子。
 */
export function clipParallelBondLine(
  rawX1: number,
  rawY1: number,
  rawX2: number,
  rawY2: number,
  ox: number,
  oy: number,
  startLayout: AtomLabelLayout | null,
  endLayout: AtomLabelLayout | null
): { x1: number; y1: number; x2: number; y2: number; trimA: number; trimB: number } {
  const rawDx = rawX2 - rawX1;
  const rawDy = rawY2 - rawY1;
  const rawLen = Math.hypot(rawDx, rawDy) || 1;
  const ux = rawDx / rawLen;
  const uy = rawDy / rawLen;
  const trimA = rayAabbExit(startLayout, ox, oy, ux, uy, rawLen * 0.48);
  const trimB = rayAabbExit(endLayout, ox, oy, -ux, -uy, rawLen * 0.48);
  return {
    x1: rawX1 + ox + ux * trimA,
    y1: rawY1 + oy + uy * trimA,
    x2: rawX2 + ox - ux * trimB,
    y2: rawY2 + oy - uy * trimB,
    trimA,
    trimB,
  };
}

export interface CrossingOverSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeW: number;
  bondId: number;
  fromId?: number;
  toId?: number;
}

/**
 * 合并并从 [start, end] 中减去一组挖空区间，返回剩余有效子区间。
 */
export function subtractIntervals(
  intervals: Array<[number, number]>,
  start = 0,
  end = 1
): Array<[number, number]> {
  if (intervals.length === 0) return end > start ? [[start, end]] : [];
  const clamped: Array<[number, number]> = [];
  for (const [a0, b0] of intervals) {
    const a = Math.max(start, a0);
    const b = Math.min(end, b0);
    if (b > a + 1e-6) clamped.push([a, b]);
  }
  if (clamped.length === 0) return end > start ? [[start, end]] : [];
  clamped.sort((p, q) => p[0] - q[0]);
  const merged: Array<[number, number]> = [clamped[0]];
  for (let i = 1; i < clamped.length; i++) {
    const cur = clamped[i];
    const last = merged[merged.length - 1];
    if (cur[0] <= last[1] + 1e-6) {
      if (cur[1] > last[1]) last[1] = cur[1];
    } else {
      merged.push(cur);
    }
  }
  const out: Array<[number, number]> = [];
  let cursor = start;
  for (const [a, b] of merged) {
    if (a > cursor + 1e-4) out.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (end > cursor + 1e-4) out.push([cursor, end]);
  return out;
}

/**
 * 纯几何区间断开：把被前景交叉键穿过的下层线段拆分为若干独立子线段，
 * 断口端面严格垂直于下层键轴，零背景白框、零 SVG mask。
 */
export function splitSegmentByOverSegments(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  overSegments: CrossingOverSegment[],
  gapPx: number,
  excludeBondId?: number,
  excludeAtoms?: Set<number>
): Array<[number, number, number, number]> {
  if (overSegments.length === 0) return [[x1, y1, x2, y2]];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const segLen = Math.hypot(dx, dy);
  if (segLen < 1e-3) return [];
  const ux = dx / segLen;
  const uy = dy / segLen;
  const sMinX = Math.min(x1, x2);
  const sMaxX = Math.max(x1, x2);
  const sMinY = Math.min(y1, y2);
  const sMaxY = Math.max(y1, y2);

  const cuts: Array<[number, number]> = [];
  for (const ov of overSegments) {
    if (excludeBondId !== undefined && ov.bondId === excludeBondId) continue;
    if (
      excludeAtoms &&
      ((ov.fromId !== undefined && excludeAtoms.has(ov.fromId)) ||
        (ov.toId !== undefined && excludeAtoms.has(ov.toId)))
    ) {
      continue;
    }
    const pad = ov.strokeW + gapPx + 4;
    if (
      Math.max(ov.x1, ov.x2) + pad < sMinX ||
      Math.min(ov.x1, ov.x2) - pad > sMaxX ||
      Math.max(ov.y1, ov.y2) + pad < sMinY ||
      Math.min(ov.y1, ov.y2) - pad > sMaxY
    ) {
      continue;
    }
    const odx = ov.x2 - ov.x1;
    const ody = ov.y2 - ov.y1;
    const ovLen = Math.hypot(odx, ody);
    if (ovLen < 1e-3) continue;
    const denom = (x1 - x2) * (ov.y1 - ov.y2) - (y1 - y2) * (ov.x1 - ov.x2);
    if (Math.abs(denom) < 1e-4) continue;
    const t = ((x1 - ov.x1) * (ov.y1 - ov.y2) - (y1 - ov.y1) * (ov.x1 - ov.x2)) / denom;
    const u = -((x1 - x2) * (y1 - ov.y1) - (y1 - y2) * (x1 - ov.x1)) / denom;
    if (t <= 0.015 || t >= 0.985 || u <= -0.02 || u >= 1.02) continue;
    const sinTheta = Math.abs(ux * (ody / ovLen) - uy * (odx / ovLen));
    if (sinTheta < 0.14) continue;
    const gMax = Math.min(segLen * 0.34, ov.strokeW * 2.4 + gapPx * 2.4);
    const g = Math.min(gMax, (ov.strokeW * 0.5 + gapPx) / sinTheta);
    cuts.push([t - g / segLen, t + g / segLen]);
  }
  if (cuts.length === 0) return [[x1, y1, x2, y2]];
  const keep = subtractIntervals(cuts, 0, 1);
  const out: Array<[number, number, number, number]> = [];
  for (const [a, b] of keep) {
    if ((b - a) * segLen > 1.2) {
      out.push([x1 + dx * a, y1 + dy * a, x1 + dx * b, y1 + dy * b]);
    }
  }
  return out;
}

/**
 * 解析计算前景交叉线段对圆 (cx, cy, r) 的精确交点并挖空；
 * 若无交点返回 null（调用方保留原生 <circle>），否则返回切口垂直于圆弧切线的分段 SVG path。
 */
export function splitCircleByOverSegments(
  cx: number,
  cy: number,
  r: number,
  overSegments: CrossingOverSegment[],
  gapPx: number
): string | null {
  if (overSegments.length === 0 || r < 1) return null;
  const twoPi = Math.PI * 2;
  const cuts: Array<[number, number]> = [];
  for (const ov of overSegments) {
    const dx = ov.x2 - ov.x1;
    const dy = ov.y2 - ov.y1;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1e-3) continue;
    const fx = ov.x1 - cx;
    const fy = ov.y1 - cy;
    const A = dx * dx + dy * dy;
    const B = 2 * (fx * dx + fy * dy);
    const C = fx * fx + fy * fy - r * r;
    const disc = B * B - 4 * A * C;
    if (disc < 0) continue;
    const sqrtD = Math.sqrt(disc);
    const ovUx = dx / segLen;
    const ovUy = dy / segLen;
    for (const u of [(-B - sqrtD) / (2 * A), (-B + sqrtD) / (2 * A)]) {
      if (u < -0.01 || u > 1.01) continue;
      const hx = ov.x1 + dx * u;
      const hy = ov.y1 + dy * u;
      let phi = Math.atan2(hy - cy, hx - cx);
      if (phi < 0) phi += twoPi;
      const tx = -Math.sin(phi);
      const ty = Math.cos(phi);
      const sinTheta = Math.abs(tx * ovUy - ty * ovUx);
      const g = Math.min(r * 0.8, (ov.strokeW * 0.5 + gapPx) / Math.max(0.22, sinTheta));
      const dPhi = g / r;
      if (phi - dPhi < 0) {
        cuts.push([0, phi + dPhi]);
        cuts.push([phi - dPhi + twoPi, twoPi]);
      } else if (phi + dPhi > twoPi) {
        cuts.push([phi - dPhi, twoPi]);
        cuts.push([0, phi + dPhi - twoPi]);
      } else {
        cuts.push([phi - dPhi, phi + dPhi]);
      }
    }
  }
  if (cuts.length === 0) return null;
  const keep = subtractIntervals(cuts, 0, twoPi);
  const parts: string[] = [];
  for (const [a, b] of keep) {
    if ((b - a) * r < 1.2) continue;
    const x0 = cx + Math.cos(a) * r;
    const y0 = cy + Math.sin(a) * r;
    const x1 = cx + Math.cos(b) * r;
    const y1 = cy + Math.sin(b) * r;
    const largeArc = b - a > Math.PI ? 1 : 0;
    parts.push(`M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`);
  }
  return parts.join(' ');
}

function sampleSvgArcPoints(
  x0: number,
  y0: number,
  rxIn: number,
  ryIn: number,
  xAxisRotDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  x1: number,
  y1: number,
  steps = 28
): Array<[number, number]> {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-4 || ry < 1e-4) return [[x0, y0], [x1, y1]];
  const rad = (xAxisRotDeg * Math.PI) / 180;
  const cosP = Math.cos(rad);
  const sinP = Math.sin(rad);
  const dx2 = (x0 - x1) * 0.5;
  const dy2 = (y0 - y1) * 0.5;
  const x1p = cosP * dx2 + sinP * dy2;
  const y1p = -sinP * dx2 + cosP * dy2;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s;
    ry *= s;
  }
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const x1p2 = x1p * x1p;
  const y1p2 = y1p * y1p;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2);
  const den = rx2 * y1p2 + ry2 * x1p2;
  const sign = largeArcFlag === sweepFlag ? -1 : 1;
  const coef = den > 1e-9 ? sign * Math.sqrt(num / den) : 0;
  const cxp = coef * ((rx * y1p) / ry);
  const cyp = coef * (-(ry * x1p) / rx);
  const cx = cosP * cxp - sinP * cyp + (x0 + x1) * 0.5;
  const cy = sinP * cxp + cosP * cyp + (y0 + y1) * 0.5;
  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const cross = ux * vy - uy * vx;
    return Math.atan2(cross, dot);
  };
  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (sweepFlag === 0 && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweepFlag === 1 && dTheta < 0) dTheta += Math.PI * 2;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = theta1 + dTheta * (i / steps);
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    pts.push([cosP * ex - sinP * ey + cx, sinP * ex + cosP * ey + cy]);
  }
  return pts;
}

/**
 * 解析由 MoleculeSvg 生成的离域 π 路径（支持 M/L/A/Z），按前景交叉键做纯几何区间断开。
 * 若没有交点则返回原始路径字符串 d，避免无谓的细分。
 */
export function splitSvgPathByOverSegments(
  d: string,
  overSegments: CrossingOverSegment[],
  gapPx: number
): string {
  if (!d || overSegments.length === 0) return d;
  const tokens = d.match(/[MLAZmlaz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return d;
  const segs: Array<[number, number, number, number]> = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const readNum = () => parseFloat(tokens[i++]);
  while (i < tokens.length) {
    if (/^[MLAZmlaz]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    if (cmd === 'M' || cmd === 'm') {
      const x = readNum();
      const y = readNum();
      cx = cmd === 'm' ? cx + x : x;
      cy = cmd === 'm' ? cy + y : y;
      sx = cx;
      sy = cy;
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      const x = readNum();
      const y = readNum();
      const nx = cmd === 'l' ? cx + x : x;
      const ny = cmd === 'l' ? cy + y : y;
      segs.push([cx, cy, nx, ny]);
      cx = nx;
      cy = ny;
    } else if (cmd === 'A' || cmd === 'a') {
      const rx = readNum();
      const ry = readNum();
      const rot = readNum();
      const laf = readNum();
      const sf = readNum();
      const x = readNum();
      const y = readNum();
      const nx = cmd === 'a' ? cx + x : x;
      const ny = cmd === 'a' ? cy + y : y;
      const pts = sampleSvgArcPoints(cx, cy, rx, ry, rot, laf, sf, nx, ny, 24);
      for (let k = 0; k < pts.length - 1; k++) {
        segs.push([pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]]);
      }
      cx = nx;
      cy = ny;
    } else if (cmd === 'Z' || cmd === 'z') {
      if (Math.hypot(sx - cx, sy - cy) > 1e-3) segs.push([cx, cy, sx, sy]);
      cx = sx;
      cy = sy;
      cmd = '';
    } else {
      i++;
    }
  }
  let anyCut = false;
  const outParts: string[] = [];
  for (const [x1, y1, x2, y2] of segs) {
    const pieces = splitSegmentByOverSegments(x1, y1, x2, y2, overSegments, gapPx);
    if (pieces.length !== 1 || Math.hypot(pieces[0][0] - x1, pieces[0][1] - y1) > 0.05 || Math.hypot(pieces[0][2] - x2, pieces[0][3] - y2) > 0.05) {
      anyCut = true;
    }
    for (const [px1, py1, px2, py2] of pieces) {
      outParts.push(`M ${px1.toFixed(2)} ${py1.toFixed(2)} L ${px2.toFixed(2)} ${py2.toFixed(2)}`);
    }
  }
  return anyCut ? outParts.join(' ') : d;
}

export interface ClipCircle2D {
  cx: number;
  cy: number;
  r: number;
}

function clipSegmentByCircles(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  circles: ClipCircle2D[]
): Array<[number, number, number, number]> {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const a = dx * dx + dy * dy;
  if (a < 1e-8) return [];
  const blocked: Array<[number, number]> = [];
  for (const c of circles) {
    if (c.r <= 0) continue;
    const fx = x1 - c.cx;
    const fy = y1 - c.cy;
    const b = 2 * (fx * dx + fy * dy);
    const k = fx * fx + fy * fy - c.r * c.r;
    const disc = b * b - 4 * a * k;
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    const t0 = Math.max(0, (-b - sq) / (2 * a));
    const t1 = Math.min(1, (-b + sq) / (2 * a));
    if (t1 > t0 + 1e-5) blocked.push([t0, t1]);
  }
  if (blocked.length === 0) return [[x1, y1, x2, y2]];
  blocked.sort((u, v) => u[0] - v[0]);
  const merged: Array<[number, number]> = [blocked[0]];
  for (let i = 1; i < blocked.length; i++) {
    const prev = merged[merged.length - 1];
    if (blocked[i][0] <= prev[1] + 1e-5) {
      prev[1] = Math.max(prev[1], blocked[i][1]);
    } else {
      merged.push(blocked[i]);
    }
  }
  const out: Array<[number, number, number, number]> = [];
  let cursor = 0;
  for (const [b0, b1] of merged) {
    if (b0 > cursor + 1e-4) {
      out.push([x1 + dx * cursor, y1 + dy * cursor, x1 + dx * b0, y1 + dy * b0]);
    }
    cursor = Math.max(cursor, b1);
  }
  if (cursor < 1 - 1e-4) {
    out.push([x1 + dx * cursor, y1 + dy * cursor, x2, y2]);
  }
  return out;
}

/**
 * 将 SVG 路径（支持 M/L/A/Z）按一组圆形障碍（例如形式电荷圆标）裁剪，
 * 避免锯齿链直连线段或离域弧压到圆标边缘。无交点时原样返回 d。
 */
export function clipSvgPathByCircles(d: string, circles: ClipCircle2D[]): string {
  if (!d || circles.length === 0) return d;
  const tokens = d.match(/[MLAZmlaz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return d;
  const segs: Array<[number, number, number, number]> = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const readNum = () => parseFloat(tokens[i++]);
  while (i < tokens.length) {
    if (/^[MLAZmlaz]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    if (cmd === 'M' || cmd === 'm') {
      const x = readNum();
      const y = readNum();
      cx = cmd === 'm' ? cx + x : x;
      cy = cmd === 'm' ? cy + y : y;
      sx = cx;
      sy = cy;
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      const x = readNum();
      const y = readNum();
      const nx = cmd === 'l' ? cx + x : x;
      const ny = cmd === 'l' ? cy + y : y;
      segs.push([cx, cy, nx, ny]);
      cx = nx;
      cy = ny;
    } else if (cmd === 'A' || cmd === 'a') {
      const rx = readNum();
      const ry = readNum();
      const rot = readNum();
      const laf = readNum();
      const sf = readNum();
      const x = readNum();
      const y = readNum();
      const nx = cmd === 'a' ? cx + x : x;
      const ny = cmd === 'a' ? cy + y : y;
      const pts = sampleSvgArcPoints(cx, cy, rx, ry, rot, laf, sf, nx, ny, 24);
      for (let k = 0; k < pts.length - 1; k++) {
        segs.push([pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]]);
      }
      cx = nx;
      cy = ny;
    } else if (cmd === 'Z' || cmd === 'z') {
      if (Math.hypot(sx - cx, sy - cy) > 1e-3) segs.push([cx, cy, sx, sy]);
      cx = sx;
      cy = sy;
      cmd = '';
    } else {
      i++;
    }
  }
  let anyCut = false;
  const outParts: string[] = [];
  for (const [x1, y1, x2, y2] of segs) {
    const pieces = clipSegmentByCircles(x1, y1, x2, y2, circles);
    if (
      pieces.length !== 1 ||
      Math.hypot(pieces[0][0] - x1, pieces[0][1] - y1) > 0.05 ||
      Math.hypot(pieces[0][2] - x2, pieces[0][3] - y2) > 0.05
    ) {
      anyCut = true;
    }
    for (const [px1, py1, px2, py2] of pieces) {
      outParts.push(`M ${px1.toFixed(2)} ${py1.toFixed(2)} L ${px2.toFixed(2)} ${py2.toFixed(2)}`);
    }
  }
  return anyCut ? outParts.join(' ') : d;
}

export interface Clean2DAtomPayload {
  id: number;
  atomic_num: number;
  formal_charge: number;
  radical_electrons: number;
  implicit_h?: number;
  explicit_zero_h?: boolean;
  isotope?: number | null;
  pos_2d?: [number, number];
}

export interface Clean2DBondPayload {
  from: number;
  to: number;
  order: number;
  stereo?: BondStereo;
}

export interface Clean2DPayload {
  atoms: Clean2DAtomPayload[];
  bonds: Clean2DBondPayload[];
}

/**
 * 依据坐标映射执行 sp² 羰基外角平分线校准：
 * 若某 sp² 中心原子连接两个单键 (u1, u2) 与一个端基双键 (=O / =S / =NH)，
 * 将端基双键严格摆放到 -(u1 + u2)/||u1 + u2|| 方向，消除 60° 挤压或共线台阶。
 */
export function refineTerminalDoubleBondCoords(
  coords: Record<number, [number, number]>,
  atoms: Array<{ id: number; atomic_num: number }>,
  bonds: Array<{ from: number; to: number; order: number }>,
  defaultBondLen = BOND_LEN
): void {
  const atomMap = new Map(atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of atoms) adj.set(a.id, []);
  for (const b of bonds) {
    if (!atomMap.has(b.from) || !atomMap.has(b.to)) continue;
    adj.get(b.from)!.push({ to: b.to, order: b.order });
    adj.get(b.to)!.push({ to: b.from, order: b.order });
  }

  for (const center of atoms) {
    if (center.atomic_num === 1) continue;
    const cPos = coords[center.id];
    if (!cPos) continue;
    const nbrs = (adj.get(center.id) ?? []).filter(
      (n) => atomMap.get(n.to)?.atomic_num !== 1
    );
    if (nbrs.length !== 3) continue;
    const singles = nbrs.filter((n) => n.order === 1);
    const doubles = nbrs.filter((n) => n.order === 2);
    if (singles.length !== 2 || doubles.length !== 1) continue;

    const termAtom = atomMap.get(doubles[0].to);
    const n1 = atomMap.get(singles[0].to);
    const n2 = atomMap.get(singles[1].to);
    if (!termAtom || !n1 || !n2) continue;
    if ((adj.get(termAtom.id)?.length ?? 0) !== 1) continue;

    const p1 = coords[n1.id];
    const p2 = coords[n2.id];
    const pTerm = coords[termAtom.id];
    if (!p1 || !p2 || !pTerm) continue;

    const dx1 = p1[0] - cPos[0];
    const dy1 = p1[1] - cPos[1];
    const len1 = Math.hypot(dx1, dy1) || 1;
    const dx2 = p2[0] - cPos[0];
    const dy2 = p2[1] - cPos[1];
    const len2 = Math.hypot(dx2, dy2) || 1;

    const sx = dx1 / len1 + dx2 / len2;
    const sy = dy1 / len1 + dy2 / len2;
    const sn = Math.hypot(sx, sy);
    if (sn <= 0.15) continue;

    const uExtX = -sx / sn;
    const uExtY = -sy / sn;
    const curLen =
      Math.hypot(pTerm[0] - cPos[0], pTerm[1] - cPos[1]) || defaultBondLen;
    coords[termAtom.id] = [
      Math.round((cPos[0] + uExtX * curLen) * 10) / 10,
      Math.round((cPos[1] + uExtY * curLen) * 10) / 10,
    ];
  }
}

/**
 * 共享 OpenChemLib 2D 排版清洁器（Worker 与 Node 测试回退共用）：
 * 1. 先按连通分量拆分多组分图，每个独立分子各自执行 OCL 2D 规范化或 3D 笼状投影，
 *    避免单个笼状分子命中模板后跳过同一画布内的其他分子（如环庚烷 + 棱柱烷）；
 * 2. 在调用 inventCoordinates 前写入原始 pos_2d 与 Wedge/Dash 立体标志，
 *    使 OpenChemLib 先识别并锁定 (E)/(Z) 双键构型与手性 (R)/(S)，再重排 120°/180° 标准键角；
 * 3. 多组分按原左→右相对顺序无碰撞排布，杜绝重叠。
 */
export function clean2DCoordinatesWithOcl(
  MoleculeClass: typeof OclMolecule,
  payload: Clean2DPayload,
  cageLayoutFn?: (
    atoms: Array<{ id: number; atomic_num: number }>,
    bonds: Array<{ from: number; to: number }>,
    existing: Map<number, [number, number]>
  ) => Record<number, [number, number]> | null
): Record<number, [number, number]> {
  const { atoms, bonds } = payload;
  if (atoms.length === 0) return {};

  // 先按连通分量拆分：单组分直接走原流程，多组分逐一独立规范化再无重叠排布
  const adj = new Map<number, number[]>();
  for (const a of atoms) adj.set(a.id, []);
  for (const b of bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const visited = new Set<number>();
  const components: Array<Clean2DPayload['atoms']> = [];
  for (const a of atoms) {
    if (visited.has(a.id)) continue;
    const comp: Clean2DPayload['atoms'] = [];
    const stack = [a.id];
    visited.add(a.id);
    while (stack.length > 0) {
      const u = stack.pop()!;
      const node = atoms.find((x) => x.id === u);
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

  if (components.length > 1) {
    // 纯单原子多离子盐（如 Fe₃O₄ = 3 Fe + 4 O）：采用紧凑横向两行（上排阳离子、下排阴离子）替代过长单行
    if (components.length >= 4 && components.every((c) => c.length === 1)) {
      const singles = components.map((c) => c[0]);
      const cations = singles.filter((a) => (a.formal_charge ?? 0) > 0);
      const anions = singles.filter((a) => (a.formal_charge ?? 0) < 0);
      const neutrals = singles.filter((a) => (a.formal_charge ?? 0) === 0);
      let topRow: typeof singles;
      let botRow: typeof singles;
      if (cations.length > 0 && anions.length > 0 && neutrals.length === 0) {
        topRow = cations;
        botRow = anions;
      } else {
        const split = Math.ceil(singles.length / 2);
        topRow = singles.slice(0, split);
        botRow = singles.slice(split);
      }
      const stepX = 88;
      const rowOffsetY = 44;
      const out: Record<number, [number, number]> = {};
      const placeRow = (row: typeof singles, y: number) => {
        const startX = 310 - ((row.length - 1) * stepX) / 2;
        row.forEach((a, i) => {
          out[a.id] = [Math.round((startX + i * stepX) * 100) / 100, y];
        });
      };
      placeRow(topRow, 240 - rowOffsetY);
      placeRow(botRow, 240 + rowOffsetY);
      return out;
    }

    const TARGET_BOND_PX = 72;
    const COMP_GAP_PX = Math.round(TARGET_BOND_PX * 1.45);
    const items = components.map((compAtoms, idx) => {
      const idSet = new Set(compAtoms.map((a) => a.id));
      const compBonds = bonds.filter((b) => idSet.has(b.from) && idSet.has(b.to));
      const validXs = compAtoms
        .map((a) => a.pos_2d?.[0])
        .filter((v): v is number => Number.isFinite(v));
      const origCx =
        validXs.length > 0 ? validXs.reduce((s, v) => s + v, 0) / validXs.length : idx * 200;
      const coords = cleanSingleComponent2DWithOcl(
        MoleculeClass,
        { atoms: compAtoms, bonds: compBonds },
        cageLayoutFn
      );
      const pts = compAtoms.map((a) => coords[a.id] ?? [0, 0]);
      const minX = Math.min(...pts.map((p) => p[0]));
      const maxX = Math.max(...pts.map((p) => p[0]));
      const minY = Math.min(...pts.map((p) => p[1]));
      const maxY = Math.max(...pts.map((p) => p[1]));
      return {
        compAtoms,
        origCx,
        coords,
        minX,
        maxX,
        minY,
        maxY,
        width: Math.max(TARGET_BOND_PX * 0.7, maxX - minX),
        cy: (minY + maxY) / 2,
      };
    });

    items.sort((a, b) => a.origCx - b.origCx);
    const totalW =
      items.reduce((s, it) => s + it.width, 0) + COMP_GAP_PX * (items.length - 1);
    let cursorX = 310 - totalW / 2;
    const out: Record<number, [number, number]> = {};
    for (const it of items) {
      const shiftX = cursorX - it.minX;
      const shiftY = 240 - it.cy;
      for (const a of it.compAtoms) {
        const p = it.coords[a.id] ?? [0, 0];
        out[a.id] = [
          Math.round((p[0] + shiftX) * 100) / 100,
          Math.round((p[1] + shiftY) * 100) / 100,
        ];
      }
      cursorX += it.width + COMP_GAP_PX;
    }
    return out;
  }

  return cleanSingleComponent2DWithOcl(MoleculeClass, payload, cageLayoutFn);
}

function cleanSingleComponent2DWithOcl(
  MoleculeClass: typeof OclMolecule,
  payload: Clean2DPayload,
  cageLayoutFn?: (
    atoms: Array<{ id: number; atomic_num: number }>,
    bonds: Array<{ from: number; to: number }>,
    existing: Map<number, [number, number]>
  ) => Record<number, [number, number]> | null
): Record<number, [number, number]> {
  const { atoms, bonds } = payload;
  if (atoms.length === 0) return {};

  const xs = atoms.map((a) => a.pos_2d?.[0]).filter((v): v is number => Number.isFinite(v));
  const ys = atoms.map((a) => a.pos_2d?.[1]).filter((v): v is number => Number.isFinite(v));
  const hasValidCoords =
    xs.length === atoms.length &&
    ys.length === atoms.length &&
    (Math.max(...xs) - Math.min(...xs) > 1 || Math.max(...ys) - Math.min(...ys) > 1);

  const mol = new MoleculeClass(atoms.length, bonds.length);
  const idToOcl = new Map<number, number>();
  for (const a of atoms) {
    const idx = mol.addAtom(a.atomic_num);
    if (hasValidCoords && a.pos_2d) {
      mol.setAtomX(idx, a.pos_2d[0] / 46);
      mol.setAtomY(idx, a.pos_2d[1] / 46);
    }
    if (a.formal_charge) mol.setAtomCharge(idx, a.formal_charge);
    if (a.radical_electrons === 1) {
      mol.setAtomRadical(idx, MoleculeClass.cAtomRadicalStateD);
    } else if (a.radical_electrons >= 2) {
      mol.setAtomRadical(idx, MoleculeClass.cAtomRadicalStateT);
    }
    mol.setAtomMapNo(idx, a.id, false);
    idToOcl.set(a.id, idx);
  }

  for (const b of bonds) {
    const i1 = idToOcl.get(b.from);
    const i2 = idToOcl.get(b.to);
    if (i1 !== undefined && i2 !== undefined) {
      const bi = mol.addBond(i1, i2);
      const bt =
        b.order >= 3
          ? MoleculeClass.cBondTypeTriple
          : b.order === 2
            ? MoleculeClass.cBondTypeDouble
            : b.stereo === 'Wedge'
              ? MoleculeClass.cBondTypeUp
              : b.stereo === 'Dash'
                ? MoleculeClass.cBondTypeDown
                : MoleculeClass.cBondTypeSingle;
      mol.setBondType(bi, bt);
    }
  }

  mol.ensureHelperArrays(MoleculeClass.cHelperParities);
  const nOrigAtoms = mol.getAllAtoms();
  const nOrigBonds = mol.getAllBonds();
  const origAtomParities = Array.from({ length: nOrigAtoms }, (_, i) => mol.getAtomParity(i));
  const origBondParities = Array.from({ length: nOrigBonds }, (_, i) => mol.getBondParity(i));
  const origAtomIdsByIdx = Array.from({ length: nOrigAtoms }, (_, i) => mol.getAtomMapNo(i));
  mol.inventCoordinates();
  const postInventBondTypes = Array.from({ length: mol.getAllBonds() }, (_, i) => mol.getBondType(i));

  const rawPos = new Map<number, [number, number]>();
  const nSurv = mol.getAllAtoms();
  for (let i = 0; i < nSurv; i++) {
    const atomId = mol.getAtomMapNo(i);
    if (atomId > 0) {
      rawPos.set(atomId, [mol.getAtomX(i), mol.getAtomY(i)]);
    }
  }

  let sumLen = 0;
  let cntLen = 0;
  for (const b of bonds) {
    const p1 = rawPos.get(b.from);
    const p2 = rawPos.get(b.to);
    if (p1 && p2) {
      const d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
      if (d > 1e-4) {
        sumLen += d;
        cntLen++;
      }
    }
  }
  const TARGET_BOND_PX = 72;
  const scale = cntLen > 0 ? TARGET_BOND_PX / (sumLen / cntLen) : TARGET_BOND_PX;

  const pos = new Map<number, [number, number]>();
  for (const [id, [x, y]] of rawPos.entries()) {
    pos.set(id, [x * scale, y * scale]);
  }

  if (cageLayoutFn) {
    const cageCoords = cageLayoutFn(atoms, bonds, pos);
    if (cageCoords) {
      return cageCoords;
    }
  }

  for (const a of atoms) {
    if (pos.has(a.id)) continue;
    const parentBond = bonds.find((b) => b.from === a.id || b.to === a.id);
    if (!parentBond) {
      pos.set(a.id, [0, 0]);
      continue;
    }
    const parentId = parentBond.from === a.id ? parentBond.to : parentBond.from;
    const pp = pos.get(parentId);
    if (!pp) {
      pos.set(a.id, [0, 0]);
      continue;
    }
    const otherAngles: number[] = [];
    for (const b of bonds) {
      const nbr = b.from === parentId ? b.to : b.to === parentId ? b.from : null;
      if (nbr !== null && nbr !== a.id && pos.has(nbr)) {
        const np = pos.get(nbr)!;
        otherAngles.push(Math.atan2(np[1] - pp[1], np[0] - pp[0]));
      }
    }
    let bestAngle = -Math.PI / 6;
    if (otherAngles.length === 1) {
      bestAngle = otherAngles[0] + (2 * Math.PI) / 3;
    } else if (otherAngles.length >= 2) {
      const sx = otherAngles.reduce((s, ang) => s + Math.cos(ang), 0);
      const sy = otherAngles.reduce((s, ang) => s + Math.sin(ang), 0);
      bestAngle = Math.atan2(-sy, -sx);
    }
    pos.set(a.id, [
      pp[0] + TARGET_BOND_PX * Math.cos(bestAngle),
      pp[1] + TARGET_BOND_PX * Math.sin(bestAngle),
    ]);
  }

  const pts = Array.from(pos.values());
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

  // 对大分子（如岩沙海葵毒素等含内嵌桥环或超长链骨架）执行保手性内嵌桥环规范化与蛇形紧凑折返，
  // 每次替换前经 OpenChemLib cHelperParities 严格核验所有 (R)/(S) 与 (E)/(Z) 构型零偏差。
  if (atoms.length >= 8 && nSurv === nOrigAtoms && mol.getAllBonds() === nOrigBonds) {
    const parityVerifier = (cand: Record<number, [number, number]>): boolean => {
      try {
        const testMol = mol.getCompactCopy();
        for (let i = 0; i < nOrigAtoms; i++) {
          const aid = origAtomIdsByIdx[i];
          const p = cand[aid];
          if (!p) return false;
          testMol.setAtomX(i, p[0] / TARGET_BOND_PX);
          testMol.setAtomY(i, p[1] / TARGET_BOND_PX);
        }
        for (let bi = 0; bi < nOrigBonds; bi++) {
          testMol.setBondType(bi, postInventBondTypes[bi]);
        }
        testMol.ensureHelperArrays(MoleculeClass.cHelperParities);
        for (let i = 0; i < nOrigAtoms; i++) {
          if (testMol.getAtomParity(i) !== origAtomParities[i]) return false;
        }
        for (let bi = 0; bi < nOrigBonds; bi++) {
          if (testMol.getBondParity(bi) !== origBondParities[bi]) return false;
        }
        return true;
      } catch {
        return false;
      }
    };
    const strictParityOnly = (cand: Record<number, [number, number]>): boolean => {
      try {
        const testMol = mol.getCompactCopy();
        for (let i = 0; i < nOrigAtoms; i++) {
          const aid = origAtomIdsByIdx[i];
          const p = cand[aid];
          if (!p) return false;
          testMol.setAtomX(i, p[0] / TARGET_BOND_PX);
          testMol.setAtomY(i, p[1] / TARGET_BOND_PX);
        }
        for (let bi = 0; bi < nOrigBonds; bi++) {
          testMol.setBondType(bi, postInventBondTypes[bi]);
        }
        testMol.ensureHelperArrays(MoleculeClass.cHelperParities);
        for (let i = 0; i < nOrigAtoms; i++) {
          if (testMol.getAtomParity(i) !== origAtomParities[i]) return false;
        }
        for (let bi = 0; bi < nOrigBonds; bi++) {
          if (testMol.getBondParity(bi) !== origBondParities[bi]) return false;
        }
        return true;
      } catch {
        return false;
      }
    };
    const refinedRings = refineEmbeddedBridgedRings(atoms, bonds, out, parityVerifier);
    const compactedChain = compactLongChain2DLayout(atoms, bonds, out, parityVerifier);
    const regularizedMono = regularizeMonocyclicRings2D(atoms, bonds, out, TARGET_BOND_PX, strictParityOnly);
    const unfoldedStericPre = resolveStericOverlaps2D(atoms, bonds, out, TARGET_BOND_PX, strictParityOnly);
    const symmetrized = symmetrizePlanarFusedRings2D(atoms, bonds, out, strictParityOnly);
    const unfoldedSteric = resolveStericOverlaps2D(atoms, bonds, out, TARGET_BOND_PX, strictParityOnly);
    const regularizedMonoPost = regularizeMonocyclicRings2D(atoms, bonds, out, TARGET_BOND_PX, strictParityOnly);
    const foldedU = foldSymmetricBetaDiketonateUShape(atoms, bonds, out, BOND_LEN, parityVerifier);
    const flippedZigzag = canonicalizeOddZigzagOrientation(atoms, bonds, out, parityVerifier);
    if (refinedRings || symmetrized || regularizedMono || regularizedMonoPost || compactedChain || unfoldedStericPre || unfoldedSteric || foldedU || flippedZigzag) {
      const nPts = Object.values(out);
      const rMinX = Math.min(...nPts.map((p) => p[0]));
      const rMaxX = Math.max(...nPts.map((p) => p[0]));
      const rMinY = Math.min(...nPts.map((p) => p[1]));
      const rMaxY = Math.max(...nPts.map((p) => p[1]));
      const rCx = (rMinX + rMaxX) / 2;
      const rCy = (rMinY + rMaxY) / 2;
      for (const id of Object.keys(out)) {
        const nid = Number(id);
        out[nid] = [
          Math.round((310 + out[nid][0] - rCx) * 100) / 100,
          Math.round((240 + out[nid][1] - rCy) * 100) / 100,
        ];
      }
    }
  }

  refineTerminalDoubleBondCoords(out, atoms, bonds, TARGET_BOND_PX);
  return out;
}

/**
 * 直接在已执行过 inventCoordinates() 的 OpenChemLib Molecule 上执行保手性
 * 内嵌桥环规范化（bicyclo[3.2.1] / bicyclo[3.3.1] 等，无 64 原子上限）与大分子长链蛇形折返紧凑化，
 * 全程保留 OCL 当前指派的 Wedge/Dash 键型并经 cHelperParities 严格保证 0 手性 / 顺反漂移。
 */
export function refineOclMolecule2DLayout(
  MoleculeClass: typeof OclMolecule,
  mol: OclMolecule
): boolean {
  const n = mol.getAllAtoms();
  const m = mol.getAllBonds();

  // 无键离散多离子盐（如 Fe₃O₄ / NaCl / CaCl₂）：覆盖 OCL 默认竖向堆叠，改为紧凑横向排布（≥4 离子分阳/阴两行）
  if (m === 0 && n >= 2) {
    const indices = Array.from({ length: n }, (_, i) => i);
    const stepX = 1.9;
    if (n <= 3) {
      const startX = -((n - 1) * stepX) / 2;
      indices.forEach((idx, i) => {
        mol.setAtomX(idx, startX + i * stepX);
        mol.setAtomY(idx, 0);
      });
      return true;
    }
    const cations = indices.filter((i) => mol.getAtomCharge(i) > 0);
    const anions = indices.filter((i) => mol.getAtomCharge(i) < 0);
    const neutrals = indices.filter((i) => mol.getAtomCharge(i) === 0);
    let topRow: number[];
    let botRow: number[];
    if (cations.length > 0 && anions.length > 0 && neutrals.length === 0) {
      topRow = cations;
      botRow = anions;
    } else {
      const split = Math.ceil(n / 2);
      topRow = indices.slice(0, split);
      botRow = indices.slice(split);
    }
    const rowY = 0.92;
    const placeRow = (row: number[], y: number) => {
      const startX = -((row.length - 1) * stepX) / 2;
      row.forEach((idx, i) => {
        mol.setAtomX(idx, startX + i * stepX);
        mol.setAtomY(idx, y);
      });
    };
    // Molfile 坐标系 Y 轴向上，解析至 SVG 时翻转 Y，因此 +rowY 在 2D 卡片中位于上排
    placeRow(topRow, rowY);
    placeRow(botRow, -rowY);
    return true;
  }

  if (n < 8 || m < 7) return false;

  mol.ensureHelperArrays(MoleculeClass.cHelperParities);
  const origAtomParities = Array.from({ length: n }, (_, i) => mol.getAtomParity(i));
  const origBondParities = Array.from({ length: m }, (_, bi) => mol.getBondParity(bi));
  const origBondTypes = Array.from({ length: m }, (_, bi) => mol.getBondType(bi));

  const atoms = Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    atomic_num: mol.getAtomicNo(i),
    formal_charge: mol.getAtomCharge(i),
  }));
  const bonds = Array.from({ length: m }, (_, bi) => {
    const bt = origBondTypes[bi];
    return {
      from: mol.getBondAtom(0, bi) + 1,
      to: mol.getBondAtom(1, bi) + 1,
      order: mol.getBondOrder(bi),
      stereo:
        bt === MoleculeClass.cBondTypeUp
          ? 'Wedge'
          : bt === MoleculeClass.cBondTypeDown
            ? 'Dash'
            : 'None',
    };
  });
  const coords: Record<number, [number, number]> = {};
  for (let i = 0; i < n; i++) {
    coords[i + 1] = [mol.getAtomX(i) * 46, mol.getAtomY(i) * 46];
  }

  const parityVerifier = (cand: Record<number, [number, number]>): boolean => {
    try {
      // 2D 重排候选不得把两个重原子挤到几乎同一点：14px 以下会触发健康面板「2D 原子重叠」，
      // 也会让结构式符号互相遮挡。宁可保留 OCL 原始布局，也不能输出看似“优化”实则塌陷的候选。
      const heavyIds = atoms.filter((a) => a.atomic_num > 1).map((a) => a.id);
      for (let hi = 0; hi < heavyIds.length; hi++) {
        const p1 = cand[heavyIds[hi]];
        if (!p1) continue;
        for (let hj = hi + 1; hj < heavyIds.length; hj++) {
          const p2 = cand[heavyIds[hj]];
          if (!p2) continue;
          if (Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) < 14) return false;
        }
      }
      const testMol = mol.getCompactCopy();
      for (let i = 0; i < n; i++) {
        const p = cand[i + 1];
        if (!p) return false;
        testMol.setAtomX(i, p[0] / 46);
        testMol.setAtomY(i, p[1] / 46);
      }
      for (let bi = 0; bi < m; bi++) {
        testMol.setBondType(bi, origBondTypes[bi]);
      }
      testMol.ensureHelperArrays(MoleculeClass.cHelperParities);
      for (let i = 0; i < n; i++) {
        if (testMol.getAtomParity(i) !== origAtomParities[i]) return false;
      }
      for (let bi = 0; bi < m; bi++) {
        if (testMol.getBondParity(bi) !== origBondParities[bi]) return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  const strictParityOnly = (cand: Record<number, [number, number]>): boolean => {
    try {
      const testMol = mol.getCompactCopy();
      for (let i = 0; i < n; i++) {
        const p = cand[i + 1];
        if (!p) return false;
        testMol.setAtomX(i, p[0] / 46);
        testMol.setAtomY(i, p[1] / 46);
      }
      for (let bi = 0; bi < m; bi++) {
        testMol.setBondType(bi, origBondTypes[bi]);
      }
      testMol.ensureHelperArrays(MoleculeClass.cHelperParities);
      for (let i = 0; i < n; i++) {
        if (testMol.getAtomParity(i) !== origAtomParities[i]) return false;
      }
      for (let bi = 0; bi < m; bi++) {
        if (testMol.getBondParity(bi) !== origBondParities[bi]) return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  // 计算实际平均键长（OCL 1.5 Å * 46 px/Å ≈ 69 px），禁止硬编码 46 px 导致碰撞检测阈值缩水 33%
  let sumBL = 0;
  let cntBL = 0;
  for (const b of bonds) {
    const p1 = coords[b.from];
    const p2 = coords[b.to];
    if (!p1 || !p2) continue;
    const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    if (d > 1e-3 && Number.isFinite(d)) {
      sumBL += d;
      cntBL++;
    }
  }
  const actualAvgBondLen = cntBL > 0 ? sumBL / cntBL : 69;

  const refinedRings = refineEmbeddedBridgedRings(atoms, bonds, coords, parityVerifier);
  const compactedChain = compactLongChain2DLayout(atoms, bonds, coords, parityVerifier);
  const regularizedMono = regularizeMonocyclicRings2D(atoms, bonds, coords, actualAvgBondLen, strictParityOnly);
  const unfoldedStericPre = resolveStericOverlaps2D(atoms, bonds, coords, actualAvgBondLen, strictParityOnly);
  const symmetrized = symmetrizePlanarFusedRings2D(atoms, bonds, coords, strictParityOnly);
  const unfoldedSteric = resolveStericOverlaps2D(atoms, bonds, coords, actualAvgBondLen, strictParityOnly);
  const regularizedMonoPost = regularizeMonocyclicRings2D(atoms, bonds, coords, actualAvgBondLen, strictParityOnly);
  const foldedU = foldSymmetricBetaDiketonateUShape(atoms, bonds, coords, actualAvgBondLen, parityVerifier);
  const flippedZigzag = canonicalizeOddZigzagOrientation(atoms, bonds, coords, parityVerifier);
  if (!refinedRings && !symmetrized && !regularizedMono && !regularizedMonoPost && !compactedChain && !unfoldedStericPre && !unfoldedSteric && !foldedU && !flippedZigzag) return false;

  for (let i = 0; i < n; i++) {
    const p = coords[i + 1];
    if (p) {
      mol.setAtomX(i, p[0] / 46);
      mol.setAtomY(i, p[1] / 46);
    }
  }
  mol.ensureHelperArrays(MoleculeClass.cHelperParities);
  return true;
}

/**
 * 对局部拼接（如开环酯化/双分子融合）得到的 2D 图执行 sp² 羰基外角平分线校准：
 * 若某 sp² 中心原子同时连接两个单键 (u1, u2) 与一个端基双键 (=O / =S / =NH)，
 * 将端基双键严格摆放到 -(u1 + u2)/||u1 + u2|| 方向，消除 60° 挤压或共线台阶。
 */
/**
 * 通用平面稠环镜像对称化与等键长角度松弛器（无任何分子名/SMILES 硬编码）：
 * 针对迫位 5-6-6 稠环（如荧蒽、苊、苊烯、苯并[k]荧蒽、环戊并[cd]芘）与轻微畸变稠环，
 * 通过几何种子寻找 2 阶镜像图自同构，投影至精确镜像对称后执行对称保持弹簧-内角松弛，
 * 将五元环 12° 角亏损对称均分至两侧六元环。
 */
export function symmetrizePlanarFusedRings2D(
  atoms: Array<{ id: number; atomic_num: number }>,
  bonds: Array<{ from: number; to: number; order: number }>,
  coords: Record<number, [number, number]>,
  parityVerifier?: (cand: Record<number, [number, number]>) => boolean
): boolean {
  const heavy = atoms.filter((a) => a.atomic_num > 1 && coords[a.id]);
  if (heavy.length < 8 || heavy.length > 90) return false;
  const heavySet = new Set(heavy.map((a) => a.id));
  const zById = new Map(heavy.map((a) => [a.id, a.atomic_num]));
  const adj = new Map<number, number[]>();
  const edgeSet = new Set<string>();
  const ek = (u: number, v: number) => (u < v ? `${u},${v}` : `${v},${u}`);
  for (const a of heavy) adj.set(a.id, []);
  for (const b of bonds) {
    if (!heavySet.has(b.from) || !heavySet.has(b.to)) continue;
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
    edgeSet.add(ek(b.from, b.to));
  }

  // 查找无弦 5/6/7 元环
  const rings: number[][] = [];
  const ringKeys = new Set<string>();
  const dfsRing = (start: number, cur: number, path: number[], visited: Set<number>) => {
    const len = path.length;
    if (len > 7) return;
    for (const nb of adj.get(cur) ?? []) {
      if (nb === start && len >= 5) {
        // 无弦检查
        let chord = false;
        for (let i = 0; i < len && !chord; i++) {
          for (let j = i + 2; j < len; j++) {
            if (i === 0 && j === len - 1) continue;
            if (edgeSet.has(ek(path[i], path[j]))) { chord = true; break; }
          }
        }
        if (!chord) {
          const rk = [...path].sort((a, b) => a - b).join(',');
          if (!ringKeys.has(rk)) { ringKeys.add(rk); rings.push([...path]); }
        }
      } else if (nb > start && !visited.has(nb) && len < 7) {
        visited.add(nb);
        path.push(nb);
        dfsRing(start, nb, path, visited);
        path.pop();
        visited.delete(nb);
      }
    }
  };
  for (const a of heavy) {
    if ((adj.get(a.id)?.length ?? 0) >= 2) dfsRing(a.id, a.id, [a.id], new Set([a.id]));
  }
  if (rings.length < 2) return false;

  // 按共享边聚类为稠环块
  const ringAdj: number[][] = rings.map(() => []);
  const ringSets = rings.map((r) => new Set(r));
  for (let i = 0; i < rings.length; i++) {
    for (let j = i + 1; j < rings.length; j++) {
      let sh = 0;
      for (const x of ringSets[i]) if (ringSets[j].has(x)) sh++;
      if (sh >= 2) { ringAdj[i].push(j); ringAdj[j].push(i); }
    }
  }
  const seenR = new Set<number>();
  let anyChanged = false;

  for (let ri = 0; ri < rings.length; ri++) {
    if (seenR.has(ri)) continue;
    const compR: number[] = [];
    const stack = [ri];
    seenR.add(ri);
    while (stack.length) {
      const u = stack.pop()!;
      compR.push(u);
      for (const v of ringAdj[u]) if (!seenR.has(v)) { seenR.add(v); stack.push(v); }
    }
    if (compR.length < 2) continue;

    // 仅处理含迫位 5-6-6 结点的稠环块，或键长畸变 > 1.08x 的平面块
    let hasPeri566 = false;
    const blockAtomSet = new Set<number>();
    const atomRingCnt = new Map<number, number>();
    for (const rIdx of compR) {
      for (const a of rings[rIdx]) {
        blockAtomSet.add(a);
        atomRingCnt.set(a, (atomRingCnt.get(a) ?? 0) + 1);
      }
    }
    const blockAtoms = Array.from(blockAtomSet);
    if (blockAtoms.length < 8 || blockAtoms.length > 28) continue;
    const maxAtomRings = Math.max(...atomRingCnt.values());
    if (maxAtomRings >= 4) continue; // 跳过三维笼状多面体

    for (const rIdx of compR) {
      if (rings[rIdx].length !== 5) continue;
      const sixNbrs = ringAdj[rIdx].filter((j) => rings[j].length === 6);
      for (let a = 0; a < sixNbrs.length; a++) {
        for (let b = a + 1; b < sixNbrs.length; b++) {
          if (ringAdj[sixNbrs[a]].includes(sixNbrs[b])) hasPeri566 = true;
        }
      }
    }
    const blockBonds = bonds.filter((b) => blockAtomSet.has(b.from) && blockAtomSet.has(b.to));
    const bls = blockBonds.map((b) => Math.hypot(coords[b.to][0] - coords[b.from][0], coords[b.to][1] - coords[b.from][1]));
    if (bls.length === 0) continue;
    const avgL = bls.reduce((s, v) => s + v, 0) / bls.length;
    const lenRatio0 = Math.max(...bls) / Math.max(1e-3, Math.min(...bls));
    let maxRingRadRatio = 1;
    let maxRingAngleDev = 0;
    for (const rIdx of compR) {
      const r = rings[rIdx];
      const rk = r.length;
      if (rk < 3) continue;
      const rcx = r.reduce((s, id) => s + coords[id][0], 0) / rk;
      const rcy = r.reduce((s, id) => s + coords[id][1], 0) / rk;
      let rMin = Infinity, rMax = 0;
      const idealDeg = ((rk - 2) * 180) / rk;
      for (let i = 0; i < rk; i++) {
        const pPrev = coords[r[(i - 1 + rk) % rk]];
        const pCur = coords[r[i]];
        const pNext = coords[r[(i + 1) % rk]];
        const rad = Math.hypot(pCur[0] - rcx, pCur[1] - rcy);
        if (rad < rMin) rMin = rad;
        if (rad > rMax) rMax = rad;
        const v1x = pPrev[0] - pCur[0], v1y = pPrev[1] - pCur[1];
        const v2x = pNext[0] - pCur[0], v2y = pNext[1] - pCur[1];
        const dot = (v1x * v2x + v1y * v2y) / Math.max(1e-6, Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y));
        const deg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
        const dev = Math.abs(deg - idealDeg);
        if (dev > maxRingAngleDev) maxRingAngleDev = dev;
      }
      maxRingRadRatio = Math.max(maxRingRadRatio, rMax / Math.max(1e-3, rMin));
    }
    if (!hasPeri566 && lenRatio0 <= 1.04 && maxRingRadRatio <= 1.04 && maxRingAngleDev <= 3.0) continue;

    let cx = 0, cy = 0;
    for (const id of blockAtoms) { cx += coords[id][0]; cy += coords[id][1]; }
    cx /= blockAtoms.length; cy /= blockAtoms.length;

    // 测试候选镜像轴，寻找最佳 2 阶拓扑镜像自同构
    const candAngles: number[] = [];
    for (let d = 0; d < 180; d += 2) candAngles.push((d * Math.PI) / 180);
    let bestPi: Map<number, number> | null = null;
    let bestAxis: [number, number] = [1, 0];
    let bestErr = Infinity;

    for (const ang of candAngles) {
      const ux = Math.cos(ang), uy = Math.sin(ang);
      const pi = new Map<number, number>();
      let ok = true;
      let errSum = 0;
      let swapped = 0;
      for (const id of blockAtoms) {
        const px = coords[id][0] - cx, py = coords[id][1] - cy;
        const dot = px * ux + py * uy;
        const rx = 2 * dot * ux - px, ry = 2 * dot * uy - py;
        const z = zById.get(id);
        let bestId = -1, bestD = avgL * 0.65;
        for (const id2 of blockAtoms) {
          if (zById.get(id2) !== z) continue;
          const d = Math.hypot(rx - (coords[id2][0] - cx), ry - (coords[id2][1] - cy));
          if (d < bestD) { bestD = d; bestId = id2; }
        }
        if (bestId < 0) { ok = false; break; }
        pi.set(id, bestId);
        errSum += bestD * bestD;
        if (bestId !== id) swapped++;
      }
      if (!ok || swapped === 0) continue;
      // 验证 2 阶自同构与边保持
      for (const id of blockAtoms) {
        if (pi.get(pi.get(id)!) !== id) { ok = false; break; }
      }
      if (!ok) continue;
      for (const b of blockBonds) {
        if (!edgeSet.has(ek(pi.get(b.from)!, pi.get(b.to)!))) { ok = false; break; }
      }
      if (!ok) continue;
      if (errSum < bestErr) { bestErr = errSum; bestPi = pi; bestAxis = [ux, uy]; }
    }
    if (!bestPi) continue;
    const initSymRms = Math.sqrt(bestErr / blockAtoms.length) / avgL;
    if (!hasPeri566 && initSymRms < 0.015 && lenRatio0 <= 1.08) continue;

    // 拷贝并在块内执行精确镜像投影 + 等键长/正多边形弦长松弛
    const [ux, uy] = bestAxis;
    const pos = new Map<number, [number, number]>();
    for (const id of blockAtoms) pos.set(id, [coords[id][0] - cx, coords[id][1] - cy]);
    const reflectPt = (p: [number, number]): [number, number] => {
      const dot = p[0] * ux + p[1] * uy;
      return [2 * dot * ux - p[0], 2 * dot * uy - p[1]];
    };
    const projectSym = () => {
      const next = new Map<number, [number, number]>();
      for (const id of blockAtoms) {
        const pid = bestPi!.get(id)!;
        const p = pos.get(id)!;
        const rp = reflectPt(pos.get(pid)!);
        next.set(id, [0.5 * (p[0] + rp[0]), 0.5 * (p[1] + rp[1])]);
      }
      for (const [id, p] of next) pos.set(id, p);
    };
    projectSym();

    const springPair = (forces: Map<number, [number, number]>, u: number, v: number, target: number, k: number) => {
      const pu = pos.get(u)!, pv = pos.get(v)!;
      const dx = pv[0] - pu[0], dy = pv[1] - pu[1];
      const d = Math.hypot(dx, dy);
      if (d < 1e-4) return;
      const f = k * (d - target);
      const fx = (dx / d) * f, fy = (dy / d) * f;
      forces.get(u)![0] += fx; forces.get(u)![1] += fy;
      forces.get(v)![0] -= fx; forces.get(v)![1] -= fy;
    };

    for (let it = 0; it < 90; it++) {
      const forces = new Map<number, [number, number]>();
      for (const id of blockAtoms) forces.set(id, [0, 0]);
      // 等键长弹簧
      for (const b of blockBonds) springPair(forces, b.from, b.to, avgL, 0.22);
      // 各环正多边形全部非邻接弦长弹簧（确保稠合 5/6/7 元环均收敛为正多边形）
      for (const rIdx of compR) {
        const r = rings[rIdx];
        const k = r.length;
        const rCircK = avgL / (2 * Math.sin(Math.PI / k));
        const maxHop = k >= 5 ? Math.floor(k / 2) : 2;
        for (let m = 2; m <= maxHop; m++) {
          const chordM = 2 * rCircK * Math.sin((m * Math.PI) / k);
          const kSpring = m === 2 ? 0.11 : 0.06;
          for (let i = 0; i < k; i++) {
            if (m * 2 === k && i >= k / 2) break;
            springPair(forces, r[i], r[(i + m) % k], chordM, kSpring);
          }
        }
      }
      // 轻度非键排斥防塌陷
      for (let i = 0; i < blockAtoms.length; i++) {
        for (let j = i + 1; j < blockAtoms.length; j++) {
          const u = blockAtoms[i], v = blockAtoms[j];
          if (edgeSet.has(ek(u, v))) continue;
          const pu = pos.get(u)!, pv = pos.get(v)!;
          const dx = pv[0] - pu[0], dy = pv[1] - pu[1];
          const d = Math.hypot(dx, dy);
          if (d > 1e-3 && d < 0.85 * avgL) {
            const f = 0.14 * (0.85 * avgL - d);
            const fx = (dx / d) * f, fy = (dy / d) * f;
            forces.get(u)![0] -= fx; forces.get(u)![1] -= fy;
            forces.get(v)![0] += fx; forces.get(v)![1] += fy;
          }
        }
      }
      for (const id of blockAtoms) {
        const p = pos.get(id)!, f = forces.get(id)!;
        const mag = Math.hypot(f[0], f[1]);
        const cap = avgL * 0.25;
        const s = mag > cap ? cap / mag : 1;
        p[0] += f[0] * s; p[1] += f[1] * s;
      }
      projectSym();
    }

    // 评估新构型并刚性随动外围取代基
    const newBls = blockBonds.map((b) => Math.hypot(pos.get(b.to)![0] - pos.get(b.from)![0], pos.get(b.to)![1] - pos.get(b.from)![1]));
    const newRatio = Math.max(...newBls) / Math.max(1e-3, Math.min(...newBls));
    if (newRatio > 1.18) continue;

    const cand: Record<number, [number, number]> = {};
    for (const k of Object.keys(coords)) cand[Number(k)] = [coords[Number(k)][0], coords[Number(k)][1]];
    for (const id of blockAtoms) {
      const p = pos.get(id)!;
      cand[id] = [cx + p[0], cy + p[1]];
    }
    // 刚性平移外部悬挂子图
    const extVisited = new Set<number>(blockAtoms);
    for (const anchor of blockAtoms) {
      const dA: [number, number] = [cand[anchor][0] - coords[anchor][0], cand[anchor][1] - coords[anchor][1]];
      for (const nb of adj.get(anchor) ?? []) {
        if (extVisited.has(nb)) continue;
        const sub: number[] = [];
        const q = [nb];
        extVisited.add(nb);
        while (q.length) {
          const u = q.pop()!;
          sub.push(u);
          for (const w of adj.get(u) ?? []) {
            if (!extVisited.has(w)) { extVisited.add(w); q.push(w); }
          }
        }
        for (const sid of sub) {
          cand[sid] = [coords[sid][0] + dA[0], coords[sid][1] + dA[1]];
        }
      }
    }

    if (parityVerifier && !parityVerifier(cand)) continue;
    for (const k of Object.keys(cand)) coords[Number(k)] = cand[Number(k)];
    anyChanged = true;
  }

  return anyChanged;
}

/**
 * 通用孤立单环正多边形重建器（Regular Ring Snap）：
 * 解决 OpenChemLib inventCoordinates() 在大位阻分子（如 BINAP 四个 -PPh₂ 苯环）中
 * 因全局排斥松弛导致芳环 C–C 键长严重畸变（实测最高达 1.576×）的问题。
 * - 仅处理与其他 3–8 元环零共享顶点的孤立无弦单环（稠环由 symmetrizePlanarFusedRings2D 负责）；
 * - 若环仅通过 1 条外环桥键连接母体（如末端 -Ph），则将正多边形对称轴对齐外环键方向；
 * - 刚性平移外部悬挂子图（含显式 H），并经 parityVerifier 严格校验手性/顺反零偏差。
 */
export function regularizeMonocyclicRings2D(
  atoms: Array<{ id: number; atomic_num: number }>,
  bonds: Array<{ from: number; to: number; order: number }>,
  coords: Record<number, [number, number]>,
  targetBondLen = BOND_LEN,
  parityVerifier?: (cand: Record<number, [number, number]>) => boolean
): boolean {
  const heavy = atoms.filter((a) => a.atomic_num > 1 && coords[a.id]);
  if (heavy.length < 3 || heavy.length > 160) return false;
  const heavySet = new Set(heavy.map((a) => a.id));
  const adj = new Map<number, number[]>();
  const allAdj = new Map<number, number[]>();
  const edgeSet = new Set<string>();
  const ek = (u: number, v: number) => (u < v ? `${u},${v}` : `${v},${u}`);
  for (const a of atoms) allAdj.set(a.id, []);
  for (const a of heavy) adj.set(a.id, []);
  for (const b of bonds) {
    if (allAdj.has(b.from) && allAdj.has(b.to)) {
      allAdj.get(b.from)!.push(b.to);
      allAdj.get(b.to)!.push(b.from);
    }
    if (heavySet.has(b.from) && heavySet.has(b.to)) {
      adj.get(b.from)!.push(b.to);
      adj.get(b.to)!.push(b.from);
      edgeSet.add(ek(b.from, b.to));
    }
  }

  // 查找所有无弦 3–8 元环
  const rings: number[][] = [];
  const ringKeys = new Set<string>();
  const dfsRing = (start: number, cur: number, path: number[], visited: Set<number>) => {
    const len = path.length;
    if (len > 8) return;
    for (const nb of adj.get(cur) ?? []) {
      if (nb === start && len >= 3) {
        let chord = false;
        for (let i = 0; i < len && !chord; i++) {
          for (let j = i + 2; j < len; j++) {
            if (i === 0 && j === len - 1) continue;
            if (edgeSet.has(ek(path[i], path[j]))) {
              chord = true;
              break;
            }
          }
        }
        if (!chord) {
          const rk = [...path].sort((a, b) => a - b).join(',');
          if (!ringKeys.has(rk)) {
            ringKeys.add(rk);
            rings.push([...path]);
          }
        }
      } else if (nb > start && !visited.has(nb) && len < 8) {
        visited.add(nb);
        path.push(nb);
        dfsRing(start, nb, path, visited);
        path.pop();
        visited.delete(nb);
      }
    }
  };
  for (const a of heavy) {
    if ((adj.get(a.id)?.length ?? 0) >= 2) dfsRing(a.id, a.id, [a.id], new Set([a.id]));
  }
  if (rings.length === 0) return false;

  // 统计每个重原子参与的 3–8 元环数量，仅选取完全孤立的单环
  const atomRingCount = new Map<number, number>();
  for (const r of rings) {
    for (const id of r) atomRingCount.set(id, (atomRingCount.get(id) ?? 0) + 1);
  }
  const isolatedRings = rings.filter((r) => r.every((id) => (atomRingCount.get(id) ?? 0) === 1));
  if (isolatedRings.length === 0) return false;

  let anyChanged = false;
  for (const r of isolatedRings) {
    const k = r.length;
    const pts = r.map((id) => coords[id]);
    if (pts.some((p) => !p)) continue;

    let minL = Infinity;
    let maxL = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < k; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % k];
      const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      if (d < minL) minL = d;
      if (d > maxL) maxL = d;
      cx += p1[0];
      cy += p1[1];
    }
    cx /= k;
    cy /= k;

    let minR = Infinity;
    let maxR = 0;
    let signedArea = 0;
    for (let i = 0; i < k; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % k];
      const rad = Math.hypot(p1[0] - cx, p1[1] - cy);
      if (rad < minR) minR = rad;
      if (rad > maxR) maxR = rad;
      signedArea += p1[0] * p2[1] - p2[0] * p1[1];
    }
    const lenRatio = maxL / Math.max(1e-3, minL);
    const radRatio = maxR / Math.max(1e-3, minR);
    const idealDeg = ((k - 2) * 180) / k;
    let maxAngleDev = 0;
    for (let i = 0; i < k; i++) {
      const pPrev = pts[(i - 1 + k) % k];
      const pCur = pts[i];
      const pNext = pts[(i + 1) % k];
      const v1x = pPrev[0] - pCur[0], v1y = pPrev[1] - pCur[1];
      const v2x = pNext[0] - pCur[0], v2y = pNext[1] - pCur[1];
      const dot = (v1x * v2x + v1y * v2y) / Math.max(1e-6, Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y));
      const deg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
      const dev = Math.abs(deg - idealDeg);
      if (dev > maxAngleDev) maxAngleDev = dev;
    }
    if (lenRatio <= 1.03 && radRatio <= 1.03 && maxAngleDev <= 2.5) continue;

    const rSet = new Set(r);
    const step = (2 * Math.PI) / k;
    const s = signedArea >= 0 ? 1 : -1;
    const rCirc = targetBondLen / (2 * Math.sin(Math.PI / k));

    // 检测外环重原子连接
    const exoHeavy: Array<{ ringIdx: number; ringAtom: number; parent: number }> = [];
    for (let i = 0; i < k; i++) {
      const rid = r[i];
      for (const nb of adj.get(rid) ?? []) {
        if (!rSet.has(nb)) {
          exoHeavy.push({ ringIdx: i, ringAtom: rid, parent: nb });
        }
      }
    }

    let newCx = cx;
    let newCy = cy;
    let baseAngle = 0;
    let anchorIdx = 0;
    let singleBridgeParent: number | null = null;

    if (exoHeavy.length === 1 && coords[exoHeavy[0].parent]) {
      const { ringIdx, ringAtom, parent } = exoHeavy[0];
      anchorIdx = ringIdx;
      singleBridgeParent = parent;
      const pp = coords[parent];
      const oldA = coords[ringAtom];
      const dx = oldA[0] - pp[0];
      const dy = oldA[1] - pp[1];
      const dBridge = Math.hypot(dx, dy);
      const phi = dBridge > 1e-3 ? Math.atan2(dy, dx) : Math.atan2(cy - pp[1], cx - pp[0]);
      const ux = Math.cos(phi);
      const uy = Math.sin(phi);
      const anchorPos: [number, number] =
        dBridge >= 0.85 * targetBondLen && dBridge <= 1.35 * targetBondLen
          ? [oldA[0], oldA[1]]
          : [pp[0] + targetBondLen * ux, pp[1] + targetBondLen * uy];
      newCx = anchorPos[0] + rCirc * ux;
      newCy = anchorPos[1] + rCirc * uy;
      baseAngle = phi + Math.PI;
    } else {
      // 圆形 Procrustes 最佳旋转拟合
      let sumSin = 0;
      let sumCos = 0;
      for (let i = 0; i < k; i++) {
        const ang = Math.atan2(pts[i][1] - cy, pts[i][0] - cx);
        const targetOffset = s * i * step;
        sumSin += Math.sin(ang - targetOffset);
        sumCos += Math.cos(ang - targetOffset);
      }
      baseAngle = Math.atan2(sumSin, sumCos);
      anchorIdx = 0;
    }

    const cand: Record<number, [number, number]> = {};
    for (const key of Object.keys(coords)) {
      const nid = Number(key);
      cand[nid] = [coords[nid][0], coords[nid][1]];
    }
    for (let i = 0; i < k; i++) {
      const ang = baseAngle + s * (i - anchorIdx) * step;
      cand[r[i]] = [
        Math.round((newCx + rCirc * Math.cos(ang)) * 100) / 100,
        Math.round((newCy + rCirc * Math.sin(ang)) * 100) / 100,
      ];
    }

    // 刚性平移各顶点挂接的外部悬挂子图（不含 singleBridgeParent 主体）
    const extVisited = new Set<number>(r);
    if (singleBridgeParent !== null) extVisited.add(singleBridgeParent);
    for (const rid of r) {
      const dA: [number, number] = [cand[rid][0] - coords[rid][0], cand[rid][1] - coords[rid][1]];
      for (const nb of allAdj.get(rid) ?? []) {
        if (extVisited.has(nb) || !coords[nb]) continue;
        const q = [nb];
        extVisited.add(nb);
        while (q.length > 0) {
          const u = q.pop()!;
          cand[u] = [
            Math.round((coords[u][0] + dA[0]) * 100) / 100,
            Math.round((coords[u][1] + dA[1]) * 100) / 100,
          ];
          for (const w of allAdj.get(u) ?? []) {
            if (!extVisited.has(w) && coords[w]) {
              extVisited.add(w);
              q.push(w);
            }
          }
        }
      }
    }

    if (parityVerifier && !parityVerifier(cand)) continue;
    for (const key of Object.keys(cand)) {
      const nid = Number(key);
      coords[nid] = cand[nid];
    }
    anyChanged = true;
  }

  return anyChanged;
}

/**
 * 通用 2D 空间位阻重叠展开器（解决 BINAP、联芳基、大位阻膦配体等 OCL 初始排版严重叠压问题）：
 * - 对所有无环单键（桥边）执行刚性子图变换（沿键轴镜像翻转 180° 二面角、绕端原子旋转展开与小幅张角）；
 * - 保持子图内部全部键长与环几何完全不变；
 * - 每次接受候选前经 parityVerifier 严格核验 (R)/(S) 与 (E)/(Z) 构型零偏差，并阻止键角 < 70°。
 */
export function resolveStericOverlaps2D(
  atoms: Array<{ id: number; atomic_num: number }>,
  bonds: Array<{ from: number; to: number; order: number }>,
  coords: Record<number, [number, number]>,
  bondLen = BOND_LEN,
  parityVerifier?: (cand: Record<number, [number, number]>) => boolean
): boolean {
  const heavyAtoms = atoms.filter((a) => a.atomic_num > 1 && coords[a.id]);
  if (heavyAtoms.length < 6 || heavyAtoms.length > 140) return false;

  const heavyIds = heavyAtoms.map((a) => a.id);
  const heavySet = new Set(heavyIds);
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  const allAdj = new Map<number, number[]>();
  for (const a of atoms) allAdj.set(a.id, []);
  for (const id of heavyIds) adj.set(id, []);
  const heavyBonds: Array<{ u: number; v: number; order: number }> = [];
  for (const b of bonds) {
    if (allAdj.has(b.from) && allAdj.has(b.to)) {
      allAdj.get(b.from)!.push(b.to);
      allAdj.get(b.to)!.push(b.from);
    }
    if (heavySet.has(b.from) && heavySet.has(b.to)) {
      adj.get(b.from)!.push({ to: b.to, order: b.order });
      adj.get(b.to)!.push({ to: b.from, order: b.order });
      heavyBonds.push({ u: b.from, v: b.to, order: b.order });
    }
  }

  // Precompute 1-2 and 1-3 topological neighbor sets for heavy atoms
  const n12 = new Map<number, Set<number>>();
  const n13 = new Map<number, Set<number>>();
  for (const id of heavyIds) {
    const s1 = new Set((adj.get(id) ?? []).map((e) => e.to));
    n12.set(id, s1);
    const s2 = new Set<number>();
    for (const mid of s1) {
      for (const e2 of adj.get(mid) ?? []) {
        if (e2.to !== id && !s1.has(e2.to)) s2.add(e2.to);
      }
    }
    n13.set(id, s2);
  }

  const segCross = (
    ax: number, ay: number, bx: number, by: number,
    cx: number, cy: number, dx: number, dy: number
  ): boolean => {
    const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
      (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
    const d1 = ccw(ax, ay, bx, by, cx, cy);
    const d2 = ccw(ax, ay, bx, by, dx, dy);
    const d3 = ccw(cx, cy, dx, dy, ax, ay);
    const d4 = ccw(cx, cy, dx, dy, bx, by);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };

  const thresh13 = 0.65 * bondLen;
  const thresh14 = 0.82 * bondLen;
  const threshSevere = 0.45 * bondLen;

  const pairPenalty = (u: number, v: number, c: Record<number, [number, number]>): number => {
    if (n12.get(u)?.has(v)) return 0;
    const pu = c[u];
    const pv = c[v];
    if (!pu || !pv) return 0;
    const d = Math.hypot(pu[0] - pv[0], pu[1] - pv[1]);
    const thresh = n13.get(u)?.has(v) ? thresh13 : thresh14;
    if (d >= thresh) return 0;
    const ratio = (thresh - d) / Math.max(1e-4, bondLen);
    let pen = ratio * ratio * 120;
    if (d < threshSevere) pen += 180;
    return pen;
  };

  const overlapPenalty = (c: Record<number, [number, number]>): number => {
    let total = 0;
    for (let i = 0; i < heavyIds.length; i++) {
      const u = heavyIds[i];
      for (let j = i + 1; j < heavyIds.length; j++) {
        total += pairPenalty(u, heavyIds[j], c);
      }
    }
    for (let i = 0; i < heavyBonds.length; i++) {
      const b1 = heavyBonds[i];
      const p1 = c[b1.u];
      const p2 = c[b1.v];
      if (!p1 || !p2) continue;
      for (let j = i + 1; j < heavyBonds.length; j++) {
        const b2 = heavyBonds[j];
        if (b1.u === b2.u || b1.u === b2.v || b1.v === b2.u || b1.v === b2.v) continue;
        const p3 = c[b2.u];
        const p4 = c[b2.v];
        if (!p3 || !p4) continue;
        if (segCross(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1], p4[0], p4[1])) {
          total += 140;
        }
      }
    }
    return total;
  };

  let curPenalty = overlapPenalty(coords);
  if (curPenalty < 5) return false;

  // Find all acyclic single bonds (bridge edges)
  interface BridgeCut {
    u: number;
    v: number;
    sideBHeavy: number[];
    sideBMoveAll: number[];
    sideBSet: Set<number>;
    sideAHeavy: number[];
  }
  const bridges: BridgeCut[] = [];
  for (const b of heavyBonds) {
    if (b.order !== 1) continue;
    // BFS from b.v without crossing (b.u, b.v)
    const visited = new Set<number>([b.v]);
    const queue = [b.v];
    let hitU = false;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const e of adj.get(cur) ?? []) {
        if ((cur === b.v && e.to === b.u) || (cur === b.u && e.to === b.v)) continue;
        if (e.to === b.u) {
          hitU = true;
          break;
        }
        if (!visited.has(e.to)) {
          visited.add(e.to);
          queue.push(e.to);
        }
      }
      if (hitU) break;
    }
    if (hitU) continue;
    const comp1 = Array.from(visited);
    const comp2 = heavyIds.filter((id) => !visited.has(id));
    if (comp1.length < 2 && comp2.length < 2) continue;
    let u = b.u;
    let v = b.v;
    let sideBHeavy = comp1;
    let sideAHeavy = comp2;
    if (comp2.length < comp1.length) {
      u = b.v;
      v = b.u;
      sideBHeavy = comp2;
      sideAHeavy = comp1;
    }
    // Skip leaf bonds (no substituent to swing)
    if (sideBHeavy.length < 2) continue;
    const sideBSet = new Set(sideBHeavy);
    const moveSet = new Set(sideBHeavy);
    // Attach any explicit H bonded to sideBHeavy
    for (const hid of sideBHeavy) {
      for (const nb of allAdj.get(hid) ?? []) {
        if (!heavySet.has(nb) && coords[nb]) moveSet.add(nb);
      }
    }
    bridges.push({
      u,
      v,
      sideBHeavy,
      sideBMoveAll: Array.from(moveSet),
      sideBSet,
      sideAHeavy,
    });
  }
  if (bridges.length === 0) return false;

  const angleDiffMin = (ang: number, others: number[]): number => {
    let best = Math.PI;
    for (const o of others) {
      let d = Math.abs(ang - o) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      if (d < best) best = d;
    }
    return best;
  };

  const minIncidentAngleOk = (
    c: Record<number, [number, number]>,
    centerId: number,
    minDeg = 70
  ): boolean => {
    const pc = c[centerId];
    if (!pc) return true;
    const nbs = adj.get(centerId) ?? [];
    if (nbs.length < 2) return true;
    const angs = nbs
      .map((e) => c[e.to])
      .filter((p): p is [number, number] => Boolean(p))
      .map((p) => Math.atan2(p[1] - pc[1], p[0] - pc[0]));
    const minRad = (minDeg * Math.PI) / 180;
    for (let i = 0; i < angs.length; i++) {
      for (let j = i + 1; j < angs.length; j++) {
        let d = Math.abs(angs[i] - angs[j]) % (Math.PI * 2);
        if (d > Math.PI) d = Math.PI * 2 - d;
        if (d < minRad) return false;
      }
    }
    return true;
  };

  const rotatePt = (
    px: number, py: number, ox: number, oy: number, cosA: number, sinA: number
  ): [number, number] => {
    const dx = px - ox;
    const dy = py - oy;
    return [ox + dx * cosA - dy * sinA, oy + dx * sinA + dy * cosA];
  };

  const reflectPtAcrossLine = (
    px: number, py: number, ax: number, ay: number, ux: number, uy: number
  ): [number, number] => {
    const dx = px - ax;
    const dy = py - ay;
    const dot = dx * ux + dy * uy;
    const rx = 2 * dot * ux - dx;
    const ry = 2 * dot * uy - dy;
    return [ax + rx, ay + ry];
  };

  const cutClashScore = (cut: BridgeCut, c: Record<number, [number, number]>): number => {
    let s = 0;
    for (const a of cut.sideAHeavy) {
      for (const b of cut.sideBHeavy) {
        s += pairPenalty(a, b, c);
      }
    }
    for (const b1 of heavyBonds) {
      const b1InB = cut.sideBSet.has(b1.u) && cut.sideBSet.has(b1.v);
      const b1InA = !cut.sideBSet.has(b1.u) && !cut.sideBSet.has(b1.v);
      if (!b1InB && !b1InA) continue;
      if (!b1InB) continue;
      const p1 = c[b1.u];
      const p2 = c[b1.v];
      if (!p1 || !p2) continue;
      for (const b2 of heavyBonds) {
        const b2InA = !cut.sideBSet.has(b2.u) && !cut.sideBSet.has(b2.v);
        if (!b2InA) continue;
        const p3 = c[b2.u];
        const p4 = c[b2.v];
        if (!p3 || !p4) continue;
        if (segCross(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1], p4[0], p4[1])) {
          s += 140;
        }
      }
    }
    return s;
  };

  let changed = false;
  const maxPasses = 4;
  for (let pass = 0; pass < maxPasses; pass++) {
    if (curPenalty < 1.0) break;
    let passImproved = false;

    const scoredCuts = bridges
      .map((cut) => ({ cut, clash: cutClashScore(cut, coords) }))
      .filter((x) => x.clash > 1)
      .sort((a, b) => b.clash - a.clash);

    for (const { cut } of scoredCuts) {
      const pu = coords[cut.u];
      const pv = coords[cut.v];
      if (!pu || !pv) continue;
      const bdx = pv[0] - pu[0];
      const bdy = pv[1] - pu[1];
      const blen = Math.hypot(bdx, bdy);
      if (blen < 1e-4) continue;
      const ux = bdx / blen;
      const uy = bdy / blen;

      const uOtherAngles = (adj.get(cut.u) ?? [])
        .filter((e) => e.to !== cut.v && coords[e.to])
        .map((e) => Math.atan2(coords[e.to][1] - pu[1], coords[e.to][0] - pu[0]));
      const baseUvAngle = Math.atan2(bdy, bdx);

      const candidates: Array<Record<number, [number, number]>> = [];

      const makeCandidate = (
        transform: (id: number, px: number, py: number) => [number, number]
      ): Record<number, [number, number]> => {
        const next: Record<number, [number, number]> = { ...coords };
        for (const id of cut.sideBMoveAll) {
          const p = coords[id];
          if (!p) continue;
          const np = transform(id, p[0], p[1]);
          next[id] = [Math.round(np[0] * 100) / 100, Math.round(np[1] * 100) / 100];
        }
        return next;
      };

      // 1. Axis reflection (180° dihedral flip across u->v)
      candidates.push(makeCandidate((_id, px, py) => reflectPtAcrossLine(px, py, pu[0], pu[1], ux, uy)));

      // 2. Axis reflection + small splay around u (±15°, ±30°)
      for (const deg of [-30, -15, 15, 30]) {
        const rad = (deg * Math.PI) / 180;
        if (uOtherAngles.length > 0 && angleDiffMin(baseUvAngle + rad, uOtherAngles) < (75 * Math.PI) / 180) continue;
        const cA = Math.cos(rad);
        const sA = Math.sin(rad);
        candidates.push(
          makeCandidate((_id, px, py) => {
            const [rx, ry] = reflectPtAcrossLine(px, py, pu[0], pu[1], ux, uy);
            return rotatePt(rx, ry, pu[0], pu[1], cA, sA);
          })
        );
      }

      // 3. Subtree swivel around v (keep v fixed, swing B \ {v})
      for (const deg of [-150, -120, -90, -60, -40, -20, 20, 40, 60, 90, 120, 150, 180]) {
        const rad = (deg * Math.PI) / 180;
        const cA = Math.cos(rad);
        const sA = Math.sin(rad);
        candidates.push(
          makeCandidate((id, px, py) => (id === cut.v ? [px, py] : rotatePt(px, py, pv[0], pv[1], cA, sA)))
        );
      }

      // 4. Bond splay around u (±15°, ±30°, ±45°)
      for (const deg of [-45, -30, -15, 15, 30, 45]) {
        const rad = (deg * Math.PI) / 180;
        if (uOtherAngles.length > 0 && angleDiffMin(baseUvAngle + rad, uOtherAngles) < (75 * Math.PI) / 180) continue;
        const cA = Math.cos(rad);
        const sA = Math.sin(rad);
        candidates.push(makeCandidate((_id, px, py) => rotatePt(px, py, pu[0], pu[1], cA, sA)));
      }

      let bestCand: Record<number, [number, number]> | null = null;
      let bestPen = curPenalty;
      for (const cand of candidates) {
        if (!minIncidentAngleOk(cand, cut.u, 70) || !minIncidentAngleOk(cand, cut.v, 70)) continue;
        const pen = overlapPenalty(cand);
        if (pen < bestPen - 2.0) {
          if (parityVerifier && !parityVerifier(cand)) continue;
          bestPen = pen;
          bestCand = cand;
        }
      }

      if (bestCand) {
        for (const id of cut.sideBMoveAll) {
          if (bestCand[id]) coords[id] = bestCand[id];
        }
        curPenalty = bestPen;
        changed = true;
        passImproved = true;
        if (curPenalty < 1.0) break;
      }
    }

    if (!passImproved) break;
  }

  // Fallback for crowded biaryls/bisphosphines caught in a cisoid local minimum:
  // force-reflect the largest central bridge bond (180° dihedral) and run a short greedy polish;
  // keep the result only if it strictly reduces total overlap penalty and passes parity verification.
  if (curPenalty >= 40) {
    const centralCuts = bridges
      .filter((cut) => cut.sideBHeavy.length >= 6)
      .sort((a, b) => b.sideBHeavy.length - a.sideBHeavy.length)
      .slice(0, 2);

    const runPolish = (state: Record<number, [number, number]>, startPen: number) => {
      let p = startPen;
      for (let pass = 0; pass < 3; pass++) {
        if (p < 1.0) break;
        let imp = false;
        const ranked = bridges
          .map((cut) => ({ cut, clash: cutClashScore(cut, state) }))
          .filter((x) => x.clash > 1)
          .sort((a, b) => b.clash - a.clash);
        for (const { cut } of ranked) {
          const pu = state[cut.u];
          const pv = state[cut.v];
          if (!pu || !pv) continue;
          const bdx = pv[0] - pu[0];
          const bdy = pv[1] - pu[1];
          const blen = Math.hypot(bdx, bdy);
          if (blen < 1e-4) continue;
          const ux = bdx / blen;
          const uy = bdy / blen;
          const uOtherAngles = (adj.get(cut.u) ?? [])
            .filter((e) => e.to !== cut.v && state[e.to])
            .map((e) => Math.atan2(state[e.to][1] - pu[1], state[e.to][0] - pu[0]));
          const baseUvAngle = Math.atan2(bdy, bdx);
          const cands: Array<Record<number, [number, number]>> = [];
          const mk = (fn: (id: number, px: number, py: number) => [number, number]) => {
            const nxt: Record<number, [number, number]> = { ...state };
            for (const id of cut.sideBMoveAll) {
              const pt = state[id];
              if (!pt) continue;
              const np = fn(id, pt[0], pt[1]);
              nxt[id] = [Math.round(np[0] * 100) / 100, Math.round(np[1] * 100) / 100];
            }
            return nxt;
          };
          cands.push(mk((_id, px, py) => reflectPtAcrossLine(px, py, pu[0], pu[1], ux, uy)));
          for (const deg of [-150, -120, -90, -60, -40, -20, 20, 40, 60, 90, 120, 150, 180]) {
            const rad = (deg * Math.PI) / 180;
            const cA = Math.cos(rad);
            const sA = Math.sin(rad);
            cands.push(mk((id, px, py) => (id === cut.v ? [px, py] : rotatePt(px, py, pv[0], pv[1], cA, sA))));
          }
          for (const deg of [-45, -30, -15, 15, 30, 45]) {
            const rad = (deg * Math.PI) / 180;
            if (uOtherAngles.length > 0 && angleDiffMin(baseUvAngle + rad, uOtherAngles) < (68 * Math.PI) / 180) continue;
            const cA = Math.cos(rad);
            const sA = Math.sin(rad);
            cands.push(mk((_id, px, py) => rotatePt(px, py, pu[0], pu[1], cA, sA)));
          }
          let bestC: Record<number, [number, number]> | null = null;
          let bestP = p;
          for (const cand of cands) {
            if (!minIncidentAngleOk(cand, cut.u, 65) || !minIncidentAngleOk(cand, cut.v, 65)) continue;
            const cp = overlapPenalty(cand);
            if (cp < bestP - 2.0) {
              if (parityVerifier && !parityVerifier(cand)) continue;
              bestP = cp;
              bestC = cand;
            }
          }
          if (bestC) {
            for (const id of cut.sideBMoveAll) if (bestC[id]) state[id] = bestC[id];
            p = bestP;
            imp = true;
          }
        }
        if (!imp) break;
      }
      return p;
    };

    for (const ccut of centralCuts) {
      const pu = coords[ccut.u];
      const pv = coords[ccut.v];
      if (!pu || !pv) continue;
      const bdx = pv[0] - pu[0];
      const bdy = pv[1] - pu[1];
      const blen = Math.hypot(bdx, bdy);
      if (blen < 1e-4) continue;
      const ux = bdx / blen;
      const uy = bdy / blen;
      const trial: Record<number, [number, number]> = { ...coords };
      for (const id of ccut.sideBMoveAll) {
        const pt = coords[id];
        if (!pt) continue;
        const np = reflectPtAcrossLine(pt[0], pt[1], pu[0], pu[1], ux, uy);
        trial[id] = [Math.round(np[0] * 100) / 100, Math.round(np[1] * 100) / 100];
      }
      if (parityVerifier && !parityVerifier(trial)) continue;
      const trialPen = runPolish(trial, overlapPenalty(trial));
      if (trialPen < curPenalty - 10) {
        for (const id of Object.keys(trial)) {
          coords[Number(id)] = trial[Number(id)];
        }
        curPenalty = trialPen;
        changed = true;
        if (curPenalty < 1.0) break;
      }
    }
  }

  return changed;
}

/**
 * 将无环对称 β-二酮负离子（如 acac⁻: O=C(R)-CH=C(R)-O⁻）折叠为教科书标准平面 U 形顺顺构象：
 * 5 个共轭原子（O–C–C–C–O）落在正六边形连续 5 个顶点上（键长 BOND_LEN），两端 R 取代基向外对称伸展。
 */
export function foldSymmetricBetaDiketonateUShape(
  atoms: Array<{ id: number; atomic_num: number; formal_charge?: number }>,
  bonds: Array<{ from: number; to: number; order: number; bond_style?: BondEdge['bond_style'] }>,
  coords: Record<number, [number, number]>,
  bondLen = BOND_LEN,
  parityVerifier?: (cand: Record<number, [number, number]>) => boolean
): boolean {
  const atomById = new Map(atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const a of atoms) {
    if (a.atomic_num > 1) adj.set(a.id, []);
  }
  for (const b of bonds) {
    if (!isCovalentStructuralBond(b as BondEdge)) continue;
    if (adj.has(b.from) && adj.has(b.to)) {
      adj.get(b.from)!.push({ to: b.to, order: b.order });
      adj.get(b.to)!.push({ to: b.from, order: b.order });
    }
  }
  // 找中心 C_mid：度 2、两邻接均为碳（C_l, C_r），且各自连有 1 个端基氧（一个 C=O，一个 C–O⁻ 或对称 C–O）
  for (const aMid of atoms) {
    if (aMid.atomic_num !== 6) continue;
    const midNbs = adj.get(aMid.id) ?? [];
    if (midNbs.length !== 2) continue;
    const c1 = atomById.get(midNbs[0].to);
    const c2 = atomById.get(midNbs[1].to);
    if (!c1 || !c2 || c1.atomic_num !== 6 || c2.atomic_num !== 6) continue;
    // 一单键一双键（或共振均化）
    const oPair1 = (adj.get(c1.id) ?? []).find(
      (e) => atomById.get(e.to)?.atomic_num === 8 && (adj.get(e.to)?.length ?? 0) === 1
    );
    const oPair2 = (adj.get(c2.id) ?? []).find(
      (e) => atomById.get(e.to)?.atomic_num === 8 && (adj.get(e.to)?.length ?? 0) === 1
    );
    if (!oPair1 || !oPair2) continue;
    const o1 = atomById.get(oPair1.to)!;
    const o2 = atomById.get(oPair2.to)!;
    const q1 = o1.formal_charge ?? 0;
    const q2 = o2.formal_charge ?? 0;
    const isAnionPair =
      (q1 === -1 && q2 === 0 && oPair2.order === 2 && oPair1.order === 1) ||
      (q2 === -1 && q1 === 0 && oPair1.order === 2 && oPair2.order === 1);
    if (!isAnionPair) continue;
    // 排除环内体系：检查 c1/c2 外侧是否互不相连且不回连
    const r1 = (adj.get(c1.id) ?? []).filter((e) => e.to !== aMid.id && e.to !== o1.id);
    const r2 = (adj.get(c2.id) ?? []).filter((e) => e.to !== aMid.id && e.to !== o2.id);
    if (r1.length > 1 || r2.length > 1) continue;
    if (r1.some((e) => e.to === c2.id) || r2.some((e) => e.to === c1.id)) continue;
    const r1Deg = r1[0] ? adj.get(r1[0].to)?.length ?? 0 : 0;
    const r2Deg = r2[0] ? adj.get(r2[0].to)?.length ?? 0 : 0;
    if ((r1.length === 1 && r1Deg > 1) || (r2.length === 1 && r2Deg > 1)) continue;

    // 5 个共轭原子放在正六边形的 5 个连续顶点（开口朝上，O1 与 O2 在上方左右）
    const L = bondLen;
    const cos30 = Math.sqrt(3) / 2;
    const sin30 = 0.5;
    const cand: Record<number, [number, number]> = { ...coords };
    cand[aMid.id] = [0, L];
    cand[c1.id] = [-cos30 * L, sin30 * L];
    cand[c2.id] = [cos30 * L, sin30 * L];
    cand[o1.id] = [-cos30 * L, -sin30 * L];
    cand[o2.id] = [cos30 * L, -sin30 * L];
    if (r1[0]) cand[r1[0].to] = [-2 * cos30 * L, L];
    if (r2[0]) cand[r2[0].to] = [2 * cos30 * L, L];
    if (parityVerifier && !parityVerifier(cand)) continue;
    for (const [k, v] of Object.entries(cand)) {
      coords[Number(k)] = v;
    }
    return true;
  }
  return false;
}

/**
 * 奇数长度交替锯齿共轭链（3/5/7... 原子）默认 2D 朝向规范化：
 * 当主链大致水平且两端朝上（∨ / W 形）时，仅在 180° 平面旋转（det = +1，严格保留全部 R/S 与 E/Z 立体化学）
 * 不会导致大体积取代基上移造成“头重脚轻”时，将整分子旋转至两端朝下（∧ / M 形），使较长离域弧天然位于下方。
 */
export function canonicalizeOddZigzagOrientation(
  atoms: Array<{ id: number; atomic_num: number; formal_charge?: number; radical_electrons?: number }>,
  bonds: Array<{ from: number; to: number; order: number; bond_style?: BondEdge['bond_style'] }>,
  coords: Record<number, [number, number]>,
  parityVerifier?: (cand: Record<number, [number, number]>) => boolean
): boolean {
  const heavyIds = atoms.filter((a) => a.atomic_num > 1).map((a) => a.id);
  if (heavyIds.length < 3) return false;
  const atomById = new Map(atoms.map((a) => [a.id, a]));
  const adj = new Map<number, Array<{ to: number; order: number }>>();
  for (const id of heavyIds) adj.set(id, []);
  for (const b of bonds) {
    if (!isCovalentStructuralBond(b as BondEdge)) continue;
    if (adj.has(b.from) && adj.has(b.to)) {
      adj.get(b.from)!.push({ to: b.to, order: b.order });
      adj.get(b.to)!.push({ to: b.from, order: b.order });
    }
  }
  // 2-core pruning to skip cyclic molecules/atoms
  const deg = new Map<number, number>();
  const q: number[] = [];
  for (const id of heavyIds) {
    const d = adj.get(id)!.length;
    deg.set(id, d);
    if (d <= 1) q.push(id);
  }
  const acyclic = new Set<number>();
  while (q.length > 0) {
    const u = q.pop()!;
    if (acyclic.has(u)) continue;
    acyclic.add(u);
    for (const e of adj.get(u)!) {
      if (acyclic.has(e.to)) continue;
      const nd = (deg.get(e.to) ?? 1) - 1;
      deg.set(e.to, nd);
      if (nd <= 1) q.push(e.to);
    }
  }
  // Find longest acyclic sp² conjugated chain (contains at least one double bond + charge/radical or alternating double bonds)
  const isSp2Conj = (id: number): boolean => {
    if (!acyclic.has(id)) return false;
    const a = atomById.get(id);
    if (!a || (a.atomic_num !== 6 && a.atomic_num !== 7 && a.atomic_num !== 8 && a.atomic_num !== 16)) return false;
    const nbs = adj.get(id) ?? [];
    if (nbs.some((e) => e.order === 3)) return false;
    const hasDbl = nbs.some((e) => e.order === 2);
    const isAct = (a.formal_charge ?? 0) !== 0 || (a.radical_electrons ?? 0) > 0;
    return hasDbl || isAct;
  };
  const conjIds = heavyIds.filter(isSp2Conj);
  if (conjIds.length < 3) return false;
  const conjSet = new Set(conjIds);
  const conjAdj = new Map<number, number[]>();
  for (const id of conjIds) {
    conjAdj.set(id, (adj.get(id) ?? []).filter((e) => conjSet.has(e.to)).map((e) => e.to));
  }
  // Must have a simple path of odd length >= 3 with strictly alternating turns
  let bestChain: number[] = [];
  const dfs = (path: number[], seen: Set<number>) => {
    if (path.length >= 3 && path.length % 2 === 1 && path.length > bestChain.length) {
      bestChain = [...path];
    }
    const cur = path[path.length - 1];
    for (const nb of conjAdj.get(cur) ?? []) {
      if (seen.has(nb)) continue;
      seen.add(nb);
      path.push(nb);
      dfs(path, seen);
      path.pop();
      seen.delete(nb);
    }
  };
  const starts = conjIds.filter((id) => (conjAdj.get(id)?.length ?? 0) === 1);
  if (starts.length !== 2) return false;
  dfs([starts[0]], new Set([starts[0]]));
  if (bestChain.length < 3 || bestChain.length % 2 === 0) return false;

  const pts = bestChain.map((id) => coords[id]);
  if (pts.some((p) => !p)) return false;
  // Require predominantly horizontal chain
  const spanX = Math.abs(pts[pts.length - 1][0] - pts[0][0]);
  const spanY = Math.abs(pts[pts.length - 1][1] - pts[0][1]);
  if (spanX < 1e-2 || spanX <= spanY * 1.15) return false;
  // Ensure strictly alternating turns (exclude U-shapes)
  let prevSign = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const ux1 = pts[i][0] - pts[i - 1][0];
    const uy1 = pts[i][1] - pts[i - 1][1];
    const ux2 = pts[i + 1][0] - pts[i][0];
    const uy2 = pts[i + 1][1] - pts[i][1];
    const cross = ux1 * uy2 - uy1 * ux2;
    const len = (Math.hypot(ux1, uy1) * Math.hypot(ux2, uy2)) || 1;
    if (Math.abs(cross) / len < 0.08) return false;
    const s = cross > 0 ? 1 : -1;
    if (prevSign !== 0 && s === prevSign) return false;
    prevSign = s;
  }

  // Check if even-indexed vertices (ends) are currently ABOVE odd-indexed interior vertices (W / ∨ shape)
  let evenY = 0, evenN = 0, oddY = 0, oddN = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i % 2 === 0) { evenY += pts[i][1]; evenN += 1; }
    else { oddY += pts[i][1]; oddN += 1; }
  }
  const avgEvenY = evenY / evenN;
  const avgOddY = oddY / oddN;
  if (avgEvenY >= avgOddY - 2) return false; // already downward-end (∧ / M shape)

  // Substituent top-heaviness check: after 180° rotation, do NOT make upper half heavier than lower half
  const chainSet = new Set(bestChain);
  const axisY = (avgEvenY + avgOddY) * 0.5;
  let origAbove = 0;
  let origBelow = 0;
  for (const id of heavyIds) {
    if (chainSet.has(id)) continue;
    const p = coords[id];
    if (!p) continue;
    if (p[1] < axisY - 0.15 * BOND_LEN) origAbove += 1;
    else if (p[1] > axisY + 0.15 * BOND_LEN) origBelow += 1;
  }
  const rotAbove = origBelow;
  const rotBelow = origAbove;
  if (rotAbove > rotBelow + 1) return false;

  // Rigid 180° rotation around molecule centroid (det = +1 preserves ALL R/S and E/Z parities)
  let cx = 0, cy = 0, cnt = 0;
  for (const p of Object.values(coords)) {
    cx += p[0]; cy += p[1]; cnt += 1;
  }
  if (cnt === 0) return false;
  cx /= cnt; cy /= cnt;
  const cand: Record<number, [number, number]> = {};
  for (const [k, p] of Object.entries(coords)) {
    cand[Number(k)] = [2 * cx - p[0], 2 * cy - p[1]];
  }
  if (parityVerifier && !parityVerifier(cand)) return false;
  for (const [k, v] of Object.entries(cand)) {
    coords[Number(k)] = v;
  }
  return true;
}

export function refineLocal2DGeometry(graph: ChemGraph): void {
  const coords: Record<number, [number, number]> = {};
  for (const a of graph.atoms) coords[a.id] = [...a.pos_2d];
  if (!foldSymmetricBetaDiketonateUShape(graph.atoms, graph.bonds, coords, BOND_LEN)) {
    refineTerminalDoubleBondCoords(coords, graph.atoms, graph.bonds, BOND_LEN);
  }
  canonicalizeOddZigzagOrientation(graph.atoms, graph.bonds, coords);
  for (const a of graph.atoms) {
    if (coords[a.id]) a.pos_2d = coords[a.id];
  }
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  if (len2 <= 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function normalizeAngle(rad: number): number {
  let a = rad % (2 * Math.PI);
  if (a < -Math.PI) a += 2 * Math.PI;
  if (a >= Math.PI) a -= 2 * Math.PI;
  return a;
}

/**
 * 在远离所有成键邻居的最宽角隙（外角平分线）扇区动态排布孤对电子点对与自由基单点，
 * 并保证任意孤对电子点距离共价键线段 >= 6.5 px，彻底杜绝压线碰撞。
 */
export type MetalLonePairPolicy = 'suppress-transition' | 'suppress-elemental' | 'normal';

export function isTransitionOrFBlockAtomicNum(z: number): boolean {
  return (
    (z >= 21 && z <= 30) ||
    (z >= 39 && z <= 48) ||
    (z >= 57 && z <= 80) ||
    (z >= 89 && z <= 112)
  );
}

export function isMainGroupMetalAtomicNum(z: number): boolean {
  return (
    z === 3 ||
    z === 4 ||
    z === 11 ||
    z === 12 ||
    z === 13 ||
    z === 19 ||
    z === 20 ||
    z === 31 ||
    z === 37 ||
    z === 38 ||
    z === 49 ||
    z === 50 ||
    z === 55 ||
    z === 56 ||
    (z >= 81 && z <= 83) ||
    z === 87 ||
    z === 88 ||
    (z >= 113 && z <= 116)
  );
}

/**
 * 统一的金属孤对电子显示策略（与 MoleculeSvg 中的 × 提示严格一一对应，无例外）：
 * 1. 过渡/内过渡金属（d/f 区）：价电子处于 d/f 轨道或配位场，一律不画孤对点，并标注 ×。
 * 2. 主族金属零价单质（无成键且形式电荷为 0，如 Na、Mg、Al、Sn、Pb 单质）：价电子在金属键/能带中离域，不画孤对点，并标注 ×。
 * 3. 主族离子化合物阳离子（如 [Na]+、[Mg]2+、[Al]3+）：价电子已转移，lone_pairs === 0，不画点也不标 ×。
 * 4. 成键主族金属：
 *    - 满价/无孤对（如 R-Li、R-MgBr、AlCl3、SnCl4）：lone_pairs === 0，不画点也不标 ×；
 *    - 含立体化学活性 ns² 孤对的 p 区低价金属（如 SnCl2、SnCl3-、PbO、BiCl3、R2Sn:、Cp*Al:）：正常绘制孤对电子点，不标 ×。
 */
export function getMetalLonePairPolicy(
  atomicNum: number,
  totalDegree: number,
  formalCharge: number
): MetalLonePairPolicy {
  if (isTransitionOrFBlockAtomicNum(atomicNum)) {
    return 'suppress-transition';
  }
  if (isMainGroupMetalAtomicNum(atomicNum) && totalDegree === 0 && formalCharge === 0) {
    return 'suppress-elemental';
  }
  return 'normal';
}

export function computeLonePairDots(
  atom: AtomNode,
  neighborCoords: Array<[number, number]>,
  radius?: number,
  hPlacement: HydrogenPlacement = 'none',
  labelScale = 1,
  symWidthOverride?: number
): Array<[number, number]> {
  if (atom.atomic_num <= 0) {
    return [];
  }
  const totalDegree = neighborCoords.length + Math.max(0, atom.implicit_h || 0);
  if (getMetalLonePairPolicy(atom.atomic_num, totalDegree, atom.formal_charge) !== 'normal') {
    return [];
  }
  const totalGroups = atom.lone_pairs + (atom.radical_electrons > 0 ? 1 : 0);
  if (totalGroups === 0) return [];

  const [x, y] = atom.pos_2d;
  const occAngles: number[] = [];
  for (const [nx, ny] of neighborCoords) {
    const dx = nx - x;
    const dy = ny - y;
    if (Math.hypot(dx, dy) > 1e-4) {
      occAngles.push(normalizeAngle(Math.atan2(dy, dx)));
    }
  }
  // 把隐式氢占位方向也计入“已占用扇区”，防止孤对电子点与堆叠的 H 发生碰撞
  if (hPlacement === 'top') occAngles.push(-Math.PI / 2);
  else if (hPlacement === 'bottom') occAngles.push(Math.PI / 2);
  else if (hPlacement === 'left') occAngles.push(-Math.PI);
  else if (hPlacement === 'right') occAngles.push(0);
  // 若存在左上角质量数角标（isotope），将左上角方向 (-135°) 计入占用扇区，防止孤对电子与质量数重叠
  const hasIsotopeLabel = atom.isotope != null && atom.isotope > 0;
  if (hasIsotopeLabel && occAngles.length > 0) {
    occAngles.push(-0.75 * Math.PI);
  }

  const m = getAtomTypographyMetrics(labelScale);
  const sym = elementByNum(atom.atomic_num).symbol;
  const symWidth = symWidthOverride ?? measureArialTextWidth(sym, m.F);
  // 文字外接圆半径 + 紧致呼吸间隙 0.5*p + 孤对点半径 r_dot（避免飘远撞上外围共轭弧/邻键）
  const circumRadius = Math.hypot(symWidth / 2, m.H_cap / 2);
  const effectiveRadius =
    radius !== undefined
      ? radius * m.scale
      : circumRadius + m.pad * 0.5 + m.lpDotRadius;
  // 同一孤对内的两颗电子中心距 = 3 * r_dot（两圆净缝 = r_dot），半距 = 1.5 * r_dot
  const pairHalfSep = m.lpPairHalfSep;
  const dotHalfAng = Math.atan2(pairHalfSep, Math.max(m.F * 0.5, effectiveRadius));

  const dots: Array<[number, number]> = [];
  const evalGroupDots = (ang: number, isPair: boolean): Array<[number, number]> => {
    const cx = x + Math.cos(ang) * effectiveRadius;
    const cy = y + Math.sin(ang) * effectiveRadius;
    if (!isPair) return [[cx, cy]];
    const tx = -Math.sin(ang) * pairHalfSep;
    const ty = Math.cos(ang) * pairHalfSep;
    return [
      [cx + tx, cy + ty],
      [cx - tx, cy - ty],
    ];
  };

  // 无成键单原子（如 Cl⁻、F⁻、Ne、Ar、O²⁻、N³⁻、核素单原子等）：按经典路易斯对称方位两两成对排布，
  // 4 对电子严格落于上/右/下/左 4 个正交方位（与左上角 -135° 质量数天然错开 45°），绝不挤成一排误拆为单电子。
  if (occAngles.length === 0) {
    const cardinalAngles: number[] =
      totalGroups === 1
        ? [-Math.PI / 2]
        : totalGroups === 2
          ? [-Math.PI / 2, Math.PI / 2]
          : totalGroups === 3
            ? [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]
            : [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
    for (let g = 0; g < totalGroups; g++) {
      const ang = cardinalAngles[g] ?? (-Math.PI / 2 + (g * 2 * Math.PI) / totalGroups);
      const isPair = g < atom.lone_pairs;
      dots.push(...evalGroupDots(ang, isPair));
    }
    return dots;
  }

  let openAngle = -Math.PI / 2;
  let gapSpan = 2 * Math.PI;
  if (occAngles.length > 0) {
    occAngles.sort((a, b) => a - b);
    let bestGap = -1;
    let bestStart = -Math.PI / 2;
    for (let i = 0; i < occAngles.length; i++) {
      const cur = occAngles[i];
      const next = i + 1 < occAngles.length ? occAngles[i + 1] : occAngles[0] + 2 * Math.PI;
      const gap = next - cur;
      if (gap > bestGap) {
        bestGap = gap;
        bestStart = cur;
      }
    }
    if (bestGap > 0) {
      gapSpan = bestGap;
      openAngle = normalizeAngle(bestStart + bestGap / 2);
    }
  }

  const minMargin = hPlacement === 'left' || hPlacement === 'right' ? 0.52 : 0.44;
  const maxSafeSpread = Math.max(0.32, gapSpan - 2 * (minMargin + dotHalfAng));
  // 保证相邻孤对的中心夹角显著大于对内电子张角（至少 3 倍以上），使 2/3/4 对孤对电子清晰呈现两两成对
  const idealSpread =
    totalGroups === 1
      ? 0
      : totalGroups === 2
        ? hPlacement === 'left' || hPlacement === 'right'
          ? Math.PI * 0.46
          : Math.PI * 0.56
        : totalGroups === 3
          ? Math.PI * 0.88
          : Math.PI * 1.18;
  const spread = Math.min(idealSpread, maxSafeSpread);
  const minBondClearance = (pts: Array<[number, number]>): number => {
    if (neighborCoords.length === 0) return Infinity;
    let m = Infinity;
    for (const [px, py] of pts) {
      for (const [nx, ny] of neighborCoords) {
        const d = pointToSegmentDist(px, py, x, y, nx, ny);
        if (d < m) m = d;
      }
    }
    return m;
  };

  for (let g = 0; g < totalGroups; g++) {
    const offset =
      totalGroups === 1 ? 0 : -spread / 2 + (g / (totalGroups - 1)) * spread;
    const baseAng = openAngle + offset;
    const isPair = g < atom.lone_pairs;
    let chosenPts = evalGroupDots(baseAng, isPair);
    let chosenMin = minBondClearance(chosenPts);

    if (chosenMin < 6.5 && offset !== 0) {
      for (const frac of [0.35, 0.65, 0.9]) {
        const nudgedAng = openAngle + offset * (1 - frac);
        const candPts = evalGroupDots(nudgedAng, isPair);
        const candMin = minBondClearance(candPts);
        if (candMin > chosenMin) {
          chosenPts = candPts;
          chosenMin = candMin;
        }
        if (chosenMin >= 6.5) break;
      }
    }
    dots.push(...chosenPts);
  }

  return dots;
}

export function getAtomPos(graph: ChemGraph, atomId: number): [number, number] | null {
  const a = graph.atoms.find((x) => x.id === atomId);
  return a ? a.pos_2d : null;
}

export function getBondMidpoint(graph: ChemGraph, bond: BondEdge): [number, number] | null {
  const a = getAtomPos(graph, bond.from);
  const b = getAtomPos(graph, bond.to);
  if (!a || !b) return null;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

export function computeArrowEndpoints(
  graph: ChemGraph,
  op: CurvedArrowOp
): { start: [number, number]; end: [number, number] } | null {
  let start: [number, number] | null = null;
  if ('LonePair' in op.source) {
    start = getAtomPos(graph, op.source.LonePair);
  } else if ('Radical' in op.source) {
    start = getAtomPos(graph, op.source.Radical);
  } else if ('Bond' in op.source) {
    const bondId = op.source.Bond;
    const b = graph.bonds.find((x) => x.id === bondId);
    start = b ? getBondMidpoint(graph, b) : null;
  }

  let end: [number, number] | null = null;
  if ('Atom' in op.target) {
    end = getAtomPos(graph, op.target.Atom);
  } else {
    const [uId, vId] = op.target.NewBond;
    const pu = getAtomPos(graph, uId);
    const pv = getAtomPos(graph, vId);
    if (pu && pv) {
      end = [(pu[0] + pv[0]) / 2, (pu[1] + pv[1]) / 2];
    }
  }

  if (!start || !end) return null;
  return { start, end };
}

export function computeCurvedArrowPath(
  start: [number, number],
  end: [number, number],
  curveFactor = 0.28
): { path: string; tipAngle: number; tipPoint: [number, number] } {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;

  // 起点与终点略微回缩，避免遮挡原子符号
  const sx = start[0] + ux * Math.min(12, dist * 0.18);
  const sy = start[1] + uy * Math.min(12, dist * 0.18);
  const ex = end[0] - ux * Math.min(14, dist * 0.2);
  const ey = end[1] - uy * Math.min(14, dist * 0.2);

  const mx = (sx + ex) / 2;
  const my = (sy + ey) / 2;
  const nx = -uy;
  const ny = ux;
  const bend = Math.max(20, dist * curveFactor);
  const cx = mx + nx * bend;
  const cy = my + ny * bend;

  const tipAngle = Math.atan2(ey - cy, ex - cx);
  return {
    path: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    tipAngle,
    tipPoint: [ex, ey],
  };
}

export interface DoubleBondLayout {
  /** 'inner' = 一根居中全长主单键 + 内侧缩短的第二根 π 键；'centered' = 两根居中对称平行线（如羰基 C=O、孤立乙烯） */
  mode: 'inner' | 'centered';
  /** 仅 mode === 'inner' 时有意义：+1 表示沿法向量 (nx, ny) 偏移，-1 表示沿 (-nx, -ny) 偏移 */
  side: 1 | -1;
  /** 内侧第二根键在两端各内缩的比例（如 0.15 表示取 [0.15, 0.85]） */
  trimStart: number;
  trimEnd: number;
}

/**
 * 依据 IUPAC / ACS (ChemDraw) 2D 化学绘图规范计算双键绘制方式：
 * 1. 环内双键（3~8 元环）：一根居中全长主键 + 一根偏向最小环质心内侧的 π 键，
 *    两端严格按内角平分线截断公式 t = (s / L) * cot(θ / 2) 计算（对正 n 边形自动满足 L_inner / L = 1 - 2k·cot(θ/2)）；
 * 2. 端基杂原子双键（如 C=O、C=S、O=C=O）或孤立乙烯 CH2=CH2：两根居中对称平行线；
 * 3. 非环链内/带支链烯烃（如 1,3-丁二烯、取代烯烃）：一根居中全长主键 + 一根偏向取代基内弯侧的副线，
 *    每端按同侧邻接键夹角 θ 同样采用 (s / L) * cot(θ / 2) 精确内缩（开放无同侧键的一端不内缩）。
 */
export function computeDoubleBondLayout(
  graph: ChemGraph,
  bond: BondEdge,
  nx: number,
  ny: number,
  gap?: number
): DoubleBondLayout {
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const a = atomMap.get(bond.from);
  const b = atomMap.get(bond.to);
  if (!a || !b) {
    return { mode: 'centered', side: 1, trimStart: 0, trimEnd: 0 };
  }

  const bondDx = b.pos_2d[0] - a.pos_2d[0];
  const bondDy = b.pos_2d[1] - a.pos_2d[1];
  const bondLen = Math.hypot(bondDx, bondDy) || 1;
  const ux = bondDx / bondLen;
  const uy = bondDy / bondLen;
  // 统一默认双键线间距为 20% 键长（s = 0.20 * L）
  const s = Math.max(0, Math.abs(gap ?? 0.20 * bondLen));

  // 根据一端邻接键夹角 θ，按内角平分线精确截断公式 t = (s / L) * cot(θ / 2) 计算内缩比例
  const computeBisectorTrim = (
    vertex: AtomNode,
    bondUnitX: number,
    bondUnitY: number,
    neighborIds: number[],
    innerNx: number,
    innerNy: number,
    preferExplicitNeighbors: boolean
  ): number => {
    let minTheta = Infinity;
    for (const nbrId of neighborIds) {
      const nb = atomMap.get(nbrId);
      if (!nb) continue;
      const vx = nb.pos_2d[0] - vertex.pos_2d[0];
      const vy = nb.pos_2d[1] - vertex.pos_2d[1];
      const vLen = Math.hypot(vx, vy);
      if (vLen < 1e-4) continue;
      const vux = vx / vLen;
      const vuy = vy / vLen;
      // 非环情形仅对落在副键同侧的邻接键做内角平分线截断
      if (!preferExplicitNeighbors && vux * innerNx + vuy * innerNy <= 0.05) {
        continue;
      }
      const cosTheta = Math.max(-0.999, Math.min(0.999, bondUnitX * vux + bondUnitY * vuy));
      const theta = Math.acos(cosTheta);
      if (theta < minTheta) minTheta = theta;
    }
    if (!Number.isFinite(minTheta) || minTheta >= Math.PI - 0.05) return 0;
    const halfTheta = Math.max(0.18, minTheta * 0.5);
    const cotHalf = Math.cos(halfTheta) / Math.sin(halfTheta);
    return Math.max(0, Math.min(0.42, (s / bondLen) * cotHalf));
  };

  // 构建邻接表
  const adj = new Map<number, number[]>();
  for (const at of graph.atoms) adj.set(at.id, []);
  for (const e of graph.bonds) {
    adj.get(e.from)?.push(e.to);
    adj.get(e.to)?.push(e.from);
  }

  // 1. BFS 查找包含 (from, to) 的最小环（3~8 元环）
  const queue: number[][] = [[bond.from]];
  const visited = new Set<number>([bond.from]);
  let shortestRing: number[] | null = null;

  while (queue.length > 0 && !shortestRing) {
    const path = queue.shift()!;
    const last = path[path.length - 1];
    if (path.length >= 8) continue;
    for (const nbr of adj.get(last) || []) {
      // 跳过直连边 (bond.from, bond.to) 本身
      if (path.length === 1 && nbr === bond.to) continue;
      if (nbr === bond.to) {
        shortestRing = [...path, bond.to];
        break;
      }
      if (!visited.has(nbr)) {
        visited.add(nbr);
        queue.push([...path, nbr]);
      }
    }
  }

  const mx = (a.pos_2d[0] + b.pos_2d[0]) / 2;
  const my = (a.pos_2d[1] + b.pos_2d[1]) / 2;

  if (shortestRing && shortestRing.length >= 3) {
    let cx = 0;
    let cy = 0;
    for (const id of shortestRing) {
      const pt = atomMap.get(id);
      if (pt) {
        cx += pt.pos_2d[0];
        cy += pt.pos_2d[1];
      }
    }
    cx /= shortestRing.length;
    cy /= shortestRing.length;
    const dot = (cx - mx) * nx + (cy - my) * ny;
    const side: 1 | -1 = dot >= 0 ? 1 : -1;
    const ringNbrA = shortestRing[1];
    const ringNbrB = shortestRing[shortestRing.length - 2];
    let trimStart = computeBisectorTrim(a, ux, uy, [ringNbrA], nx * side, ny * side, true);
    let trimEnd = computeBisectorTrim(b, -ux, -uy, [ringNbrB], nx * side, ny * side, true);
    if (trimStart + trimEnd > 0.8) {
      const scale = 0.8 / (trimStart + trimEnd);
      trimStart *= scale;
      trimEnd *= scale;
    }
    return {
      mode: 'inner',
      side,
      trimStart,
      trimEnd,
    };
  }

  // 2. 非环双键：端基杂原子双键（如 C=O、O=C=O、C=NH）或孤立乙烯 CH2=CH2 居中对称
  const degA = (adj.get(bond.from) || []).length;
  const degB = (adj.get(bond.to) || []).length;
  const isTerminalHetero =
    (degA === 1 && a.atomic_num !== 6) || (degB === 1 && b.atomic_num !== 6);
  if (isTerminalHetero || (degA <= 1 && degB <= 1)) {
    return { mode: 'centered', side: 1, trimStart: 0, trimEnd: 0 };
  }

  // 3. 非环带取代基烯烃（如 1,3-丁二烯、顺/反烯烃）：一根居中主线 + 偏向取代基内弯侧的内角平分线截断副线
  let sx = 0;
  let sy = 0;
  const nbrsA = (adj.get(bond.from) || []).filter((id) => id !== bond.to);
  const nbrsB = (adj.get(bond.to) || []).filter((id) => id !== bond.from);
  for (const nbr of nbrsA) {
    const pt = atomMap.get(nbr);
    if (pt) {
      sx += pt.pos_2d[0] - a.pos_2d[0];
      sy += pt.pos_2d[1] - a.pos_2d[1];
    }
  }
  for (const nbr of nbrsB) {
    const pt = atomMap.get(nbr);
    if (pt) {
      sx += pt.pos_2d[0] - b.pos_2d[0];
      sy += pt.pos_2d[1] - b.pos_2d[1];
    }
  }
  const dot = sx * nx + sy * ny;
  // 若两侧取代基完全反式对称抵消（dot ≈ 0），取固定一致的侧边
  const side: 1 | -1 = Math.abs(dot) > 1e-2 ? (dot > 0 ? 1 : -1) : 1;
  let trimStart = computeBisectorTrim(a, ux, uy, nbrsA, nx * side, ny * side, false);
  let trimEnd = computeBisectorTrim(b, -ux, -uy, nbrsB, nx * side, ny * side, false);
  if (trimStart + trimEnd > 0.8) {
    const scale = 0.8 / (trimStart + trimEnd);
    trimStart *= scale;
    trimEnd *= scale;
  }
  return {
    mode: 'inner',
    side,
    trimStart,
    trimEnd,
  };
}

/**
 * 计算居中对称双键（如端基 C=O、O=C=O、孤立 C=C）的两条平行线精确端点，
 * 在隐藏原子标签（如未标记 C 的羰基顶点）处沿邻接单键斜接裁剪，消除锐角交汇时的“悬空错位台阶”。
 */
export function computeCenteredDoubleBondLines(
  graph: ChemGraph,
  bond: BondEdge,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  layoutA: AtomLabelLayout | null,
  layoutB: AtomLabelLayout | null,
  off = 3.0
): {
  line1: [number, number, number, number];
  line2: [number, number, number, number];
} {
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const a = atomMap.get(bond.from);
  const b = atomMap.get(bond.to);
  const rawDx = (b ? b.pos_2d[0] : x2) - (a ? a.pos_2d[0] : x1);
  const rawDy = (b ? b.pos_2d[1] : y2) - (a ? a.pos_2d[1] : y1);
  const rawLen = Math.hypot(rawDx, rawDy) || 1;
  const ux = rawDx / rawLen;
  const uy = rawDy / rawLen;
  const nx = -uy;
  const ny = ux;

  const miterOffsetAtVertex = (
    atomId: number,
    otherId: number,
    dirX: number,
    dirY: number,
    sign: 1 | -1
  ): number => {
    const center = atomMap.get(atomId);
    if (!center) return 0;
    let bestDotU = -Infinity;
    let bestDotN = 0;
    let found = false;
    for (const e of graph.bonds) {
      const nbrId = e.from === atomId ? e.to : e.to === atomId ? e.from : null;
      if (nbrId === null || nbrId === otherId) continue;
      const nbr = atomMap.get(nbrId);
      if (!nbr) continue;
      const vx0 = nbr.pos_2d[0] - center.pos_2d[0];
      const vy0 = nbr.pos_2d[1] - center.pos_2d[1];
      const vLen = Math.hypot(vx0, vy0) || 1;
      const vx = vx0 / vLen;
      const vy = vy0 / vLen;
      const dotN = nx * vx + ny * vy;
      if (sign * dotN <= 0.12) continue;
      const dotU = dirX * vx + dirY * vy;
      if (dotU > bestDotU) {
        bestDotU = dotU;
        bestDotN = dotN;
        found = true;
      }
    }
    if (!found || Math.abs(bestDotN) < 1e-4) return 0;
    const t = (sign * off * bestDotU) / bestDotN;
    return Math.max(-off * 1.15, Math.min(rawLen * 0.28, t));
  };

  const rawX1 = a ? a.pos_2d[0] : x1;
  const rawY1 = a ? a.pos_2d[1] : y1;
  const rawX2 = b ? b.pos_2d[0] : x2;
  const rawY2 = b ? b.pos_2d[1] : y2;

  const c1 = layoutA?.visible
    ? clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, nx * off, ny * off, layoutA, layoutB)
    : null;
  const c2 = layoutA?.visible
    ? clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, -nx * off, -ny * off, layoutA, layoutB)
    : null;
  const d1 = layoutB?.visible
    ? clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, nx * off, ny * off, layoutA, layoutB)
    : null;
  const d2 = layoutB?.visible
    ? clipParallelBondLine(rawX1, rawY1, rawX2, rawY2, -nx * off, -ny * off, layoutA, layoutB)
    : null;

  const tApos = !layoutA?.visible ? miterOffsetAtVertex(bond.from, bond.to, ux, uy, 1) : 0;
  const tAneg = !layoutA?.visible ? miterOffsetAtVertex(bond.from, bond.to, ux, uy, -1) : 0;
  const tBpos = !layoutB?.visible ? miterOffsetAtVertex(bond.to, bond.from, -ux, -uy, 1) : 0;
  const tBneg = !layoutB?.visible ? miterOffsetAtVertex(bond.to, bond.from, -ux, -uy, -1) : 0;

  const visTrimA = layoutA?.visible && c1 && c2 ? Math.max(c1.trimA, c2.trimA) : 0;
  const visTrimB = layoutB?.visible && d1 && d2 ? Math.max(d1.trimB, d2.trimB) : 0;

  return {
    line1: [
      (layoutA?.visible ? rawX1 + ux * visTrimA : x1 + ux * tApos) + nx * off,
      (layoutA?.visible ? rawY1 + uy * visTrimA : y1 + uy * tApos) + ny * off,
      (layoutB?.visible ? rawX2 - ux * visTrimB : x2 - ux * tBpos) + nx * off,
      (layoutB?.visible ? rawY2 - uy * visTrimB : y2 - uy * tBpos) + ny * off,
    ],
    line2: [
      (layoutA?.visible ? rawX1 + ux * visTrimA : x1 + ux * tAneg) - nx * off,
      (layoutA?.visible ? rawY1 + uy * visTrimA : y1 + uy * tAneg) - ny * off,
      (layoutB?.visible ? rawX2 - ux * visTrimB : x2 - ux * tBneg) - nx * off,
      (layoutB?.visible ? rawY2 - uy * visTrimB : y2 - uy * tBneg) - ny * off,
    ],
  };
}

const SATURATE_XH_BOND_ANGSTROM: Record<number, number> = {
  5: 1.19,
  6: 1.09,
  7: 1.01,
  8: 0.96,
  9: 0.92,
  14: 1.48,
  15: 1.42,
  16: 1.34,
  17: 1.27,
  35: 1.41,
  53: 1.61,
};

function computeMissingHForSaturation(atom: AtomNode, bondOrderSum: number): number {
  const z = atom.atomic_num;
  const q = atom.formal_charge || 0;
  const rad = atom.radical_electrons || 0;
  let targetValence = 0;
  if (z === 5) targetValence = q < 0 ? 4 : 3;
  else if (z === 6) targetValence = Math.max(0, 4 - Math.abs(q));
  else if (z === 7) targetValence = q > 0 ? 4 : q < 0 ? 2 : 3;
  else if (z === 8) targetValence = q > 0 ? 3 : q < 0 ? 1 : 2;
  else if (z === 9 || z === 17 || z === 35 || z === 53) targetValence = q === 0 ? 1 : 0;
  else if (z === 14) targetValence = Math.max(0, 4 - Math.abs(q));
  else if (z === 15) targetValence = q > 0 ? 4 : bondOrderSum > 3 ? 5 : 3;
  else if (z === 16) targetValence = q < 0 ? 1 : bondOrderSum > 4 ? 6 : bondOrderSum > 2 ? 4 : 2;
  else return 0; // 不擅自给金属/稀有气体等补氢
  return Math.max(0, Math.round(targetValence - bondOrderSum - rad));
}

/**
 * 手动「全部补齐氢」纯函数：将分子图中所有不饱和主族/有机原子的欠缺氢
 * 以显式 H 原子 + 单键真实写入 ChemGraph（同时计算无重叠 2D 坐标与 VSEPR 3D 坐标），
 * 不改变已有显式原子与金属/配位中心。
 */
export function saturateAllHydrogensInGraph(graph: ChemGraph): {
  graph: ChemGraph;
  addedCount: number;
} {
  const nextAtoms: AtomNode[] = graph.atoms.map((a) => ({
    ...a,
    pos_2d: [a.pos_2d[0], a.pos_2d[1]],
    pos_3d: a.pos_3d ? ([a.pos_3d[0], a.pos_3d[1], a.pos_3d[2]] as [number, number, number]) : null,
  }));
  const nextBonds: BondEdge[] = graph.bonds.map((b) => ({ ...b }));

  let maxAtomId = nextAtoms.reduce((m, a) => Math.max(m, a.id), 0);
  let maxBondId = nextBonds.reduce((m, b) => Math.max(m, b.id), 0);

  const atomById = new Map<number, AtomNode>();
  for (const a of nextAtoms) atomById.set(a.id, a);

  const allHave3d =
    nextAtoms.length > 0 &&
    nextAtoms.every((a) => a.pos_3d && a.pos_3d.length === 3 && a.pos_3d.every((n) => Number.isFinite(n)));
  const getP3 = (a: AtomNode): [number, number, number] => {
    if (allHave3d && a.pos_3d) return [a.pos_3d[0], a.pos_3d[1], a.pos_3d[2]];
    const scale = 1.54 / BOND_LEN;
    return [a.pos_2d[0] * scale, -a.pos_2d[1] * scale, 0];
  };
  const vNorm3 = (v: [number, number, number]): [number, number, number] => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return l < 1e-6 ? [1, 0, 0] : [v[0] / l, v[1] / l, v[2] / l];
  };
  const vCross3 = (
    a: [number, number, number],
    b: [number, number, number]
  ): [number, number, number] => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const pickBestDir3 = (
    center: [number, number, number],
    nbrDirs: Array<[number, number, number]>,
    existing: Array<[number, number, number]>,
    hLen: number
  ): [number, number, number] => {
    const units = nbrDirs.map(vNorm3);
    const cands: Array<[number, number, number]> = [];
    if (units.length === 0) {
      cands.push([1, 0, 0]);
    } else if (units.length === 1) {
      const d0 = units[0];
      const ref: [number, number, number] = Math.abs(d0[2]) < 0.85 ? [0, 0, 1] : [0, 1, 0];
      const u = vNorm3(vCross3(d0, ref));
      const v = vNorm3(vCross3(d0, u));
      const cosT = -1 / 3;
      const sinT = Math.sqrt(8 / 9);
      for (let k = 0; k < 6; k++) {
        const phi = (k * Math.PI) / 3;
        cands.push(
          vNorm3([
            d0[0] * cosT + (u[0] * Math.cos(phi) + v[0] * Math.sin(phi)) * sinT,
            d0[1] * cosT + (u[1] * Math.cos(phi) + v[1] * Math.sin(phi)) * sinT,
            d0[2] * cosT + (u[2] * Math.cos(phi) + v[2] * Math.sin(phi)) * sinT,
          ])
        );
      }
    } else if (units.length === 2) {
      const bis = vNorm3([
        units[0][0] + units[1][0],
        units[0][1] + units[1][1],
        units[0][2] + units[1][2],
      ]);
      const negBis: [number, number, number] = [-bis[0], -bis[1], -bis[2]];
      const planeN = vCross3(units[0], units[1]);
      if (Math.hypot(planeN[0], planeN[1], planeN[2]) > 1e-3) {
        const n = vNorm3(planeN);
        const c = Math.cos((54.735 * Math.PI) / 180);
        const s = Math.sin((54.735 * Math.PI) / 180);
        cands.push(vNorm3([negBis[0] * c + n[0] * s, negBis[1] * c + n[1] * s, negBis[2] * c + n[2] * s]));
        cands.push(vNorm3([negBis[0] * c - n[0] * s, negBis[1] * c - n[1] * s, negBis[2] * c - n[2] * s]));
        cands.push(negBis);
      } else {
        const ref: [number, number, number] = Math.abs(units[0][2]) < 0.85 ? [0, 0, 1] : [0, 1, 0];
        cands.push(vNorm3(vCross3(units[0], ref)));
      }
    } else {
      const sx = units.reduce((s, d) => s + d[0], 0);
      const sy = units.reduce((s, d) => s + d[1], 0);
      const sz = units.reduce((s, d) => s + d[2], 0);
      if (Math.hypot(sx, sy, sz) > 1e-3) {
        cands.push(vNorm3([-sx, -sy, -sz]));
      }
      const nPts = 20;
      const golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < nPts; i++) {
        const y = 1 - (i / (nPts - 1)) * 2;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const th = golden * i;
        cands.push([Math.cos(th) * r, y, Math.sin(th) * r]);
      }
    }
    let best = cands[0] ?? [1, 0, 0];
    let bestScore = -Infinity;
    for (const cand of cands) {
      const px = center[0] + cand[0] * hLen;
      const py = center[1] + cand[1] * hLen;
      const pz = center[2] + cand[2] * hLen;
      let minAng = Math.PI;
      for (const d of units) {
        const dot = Math.max(-1, Math.min(1, cand[0] * d[0] + cand[1] * d[1] + cand[2] * d[2]));
        const ang = Math.acos(dot);
        if (ang < minAng) minAng = ang;
      }
      let minDist = 99;
      for (const ep of existing) {
        const dist = Math.hypot(px - ep[0], py - ep[1], pz - ep[2]);
        if (dist > 1e-3 && dist < minDist) minDist = dist;
      }
      const score = minAng * 2.0 + Math.min(minDist, 3.0);
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    return best;
  };

  const allPos3: Array<[number, number, number]> = nextAtoms.map(getP3);
  const originalCount = nextAtoms.length;
  const hLen2D = Math.round(BOND_LEN * 0.85);
  let addedCount = 0;

  for (let i = 0; i < originalCount; i++) {
    const parent = nextAtoms[i];
    if (parent.atomic_num === 1) continue;
    let bondSum = 0;
    const occAngles2D: number[] = [];
    const nbrDirs3D: Array<[number, number, number]> = [];
    const cp3 = getP3(parent);
    for (const b of nextBonds) {
      if (b.from !== parent.id && b.to !== parent.id) continue;
      bondSum += b.is_aromatic ? 1.5 : b.order || 1;
      const otherId = b.from === parent.id ? b.to : b.from;
      const other = atomById.get(otherId);
      if (!other) continue;
      occAngles2D.push(Math.atan2(other.pos_2d[1] - parent.pos_2d[1], other.pos_2d[0] - parent.pos_2d[0]));
      const op3 = getP3(other);
      nbrDirs3D.push([op3[0] - cp3[0], op3[1] - cp3[1], op3[2] - cp3[2]]);
    }

    const needH = computeMissingHForSaturation(parent, bondSum);
    if (needH <= 0) continue;

    const hLen3D = SATURATE_XH_BOND_ANGSTROM[parent.atomic_num] ?? 1.09;
    parent.implicit_h = 0;

    for (let h = 0; h < needH; h++) {
      // 2D：在最大角隙中间放置，避开已有邻键
      let bestAng2D = -Math.PI / 2;
      if (occAngles2D.length === 1) {
        bestAng2D = normalizeAngle(occAngles2D[0] + (2 * Math.PI) / 3);
      } else if (occAngles2D.length >= 2) {
        const sorted = [...occAngles2D].sort((a, b) => a - b);
        let bestGap = -1;
        let bestStart = -Math.PI / 2;
        for (let k = 0; k < sorted.length; k++) {
          const cur = sorted[k];
          const nxt = k + 1 < sorted.length ? sorted[k + 1] : sorted[0] + 2 * Math.PI;
          const gap = nxt - cur;
          if (gap > bestGap) {
            bestGap = gap;
            bestStart = cur;
          }
        }
        bestAng2D = normalizeAngle(bestStart + bestGap / 2);
      } else {
        bestAng2D = (h * Math.PI) / 2;
      }
      const hx = Math.round((parent.pos_2d[0] + Math.cos(bestAng2D) * hLen2D) * 10) / 10;
      const hy = Math.round((parent.pos_2d[1] + Math.sin(bestAng2D) * hLen2D) * 10) / 10;
      occAngles2D.push(bestAng2D);

      // 3D：VSEPR 最佳空间方向
      const dir3 = pickBestDir3(cp3, nbrDirs3D, allPos3, hLen3D);
      const hp3: [number, number, number] = [
        Number((cp3[0] + dir3[0] * hLen3D).toFixed(4)),
        Number((cp3[1] + dir3[1] * hLen3D).toFixed(4)),
        Number((cp3[2] + dir3[2] * hLen3D).toFixed(4)),
      ];
      nbrDirs3D.push([dir3[0] * hLen3D, dir3[1] * hLen3D, dir3[2] * hLen3D]);
      allPos3.push(hp3);

      const hAtomId = ++maxAtomId;
      const hAtom: AtomNode = {
        id: hAtomId,
        atomic_num: 1,
        formal_charge: 0,
        radical_electrons: 0,
        lone_pairs: 0,
        implicit_h: 0,
        pos_2d: [hx, hy],
        pos_3d: allHave3d ? hp3 : null,
      };
      nextAtoms.push(hAtom);
      atomById.set(hAtomId, hAtom);
      nextBonds.push({
        id: ++maxBondId,
        from: parent.id,
        to: hAtomId,
        order: 1,
        stereo: 'None',
        is_aromatic: false,
      });
      addedCount += 1;
    }
  }

  return {
    graph: {
      ...graph,
      atoms: nextAtoms,
      bonds: nextBonds,
    },
    addedCount,
  };
}
