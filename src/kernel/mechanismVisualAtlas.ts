import rawMechanismVisualAtlas from '../data/mechanism_visual_atlas.json';

/**
 * Carbene 教材级分步反应机理可视化图谱（启发自 PMechDB / RMechDB / Clayden / Shriver & Atkins）
 *
 * 所有孤对电子、未成对自旋自由基、2e 实头弯箭头与 1e 单电子鱼钩均采用「语义几何锚定」：
 * - 孤对电子按方位角 (deg) 自动沿原子外切方向排布（顶部水平 `··`、左右竖直 `:`、斜向正交切线）
 * - 弯箭头起点/终点直接绑定到 `lonePair` / `radical` / `bond` 中点 / `atom` / `midpoint`，
 *   渲染器沿贝塞尔切线精确裁剪端点，彻底杜绝手工估算像素导致的箭头歪斜与孤对错位。
 */

export type MechAtlasDomain = 'carbene' | 'organic' | 'inorganic';

export interface VisualLonePairSpec {
  /** 极角（度，SVG 坐标系：0°=右，-90°=上，90°=下，180°=左） */
  angleDeg: number;
}

export interface VisualRadicalSpec {
  /** 极角（度，SVG 坐标系：0°=右，-90°=上，90°=下，180°=左） */
  angleDeg: number;
  spin?: 'up' | 'down';
}

export interface VisualAtom {
  id: string;
  x: number;
  y: number;
  label: string;
  charge?: string;
  lonePairs?: VisualLonePairSpec[];
  radicals?: VisualRadicalSpec[];
  /** 空 p 轨道瓣（极角方向 deg） */
  emptyOrbital?: { angleDeg: number };
  accent?: 'carbene' | 'metal' | 'leaving' | 'nucleophile';
}

export type VisualBondStyle =
  | 'single'
  | 'double'
  | 'triple'
  | 'wedge'
  | 'dash'
  | 'partial'
  | 'coord';

export interface VisualBond {
  from: string;
  to: string;
  style: VisualBondStyle;
}

export type VisualArrowAnchor =
  | { atom: string }
  | { lonePair: string; index?: number }
  | { radical: string; index?: number }
  | { bond: [string, string] }
  | { midpoint: [string, string] }
  | [number, number];

export interface VisualElectronArrow {
  /** '2e' = 双电子实头弯箭头（红），'1e' = 单电子鱼钩（琥珀橙） */
  kind: '2e' | '1e';
  from: VisualArrowAnchor;
  to: VisualArrowAnchor;
  /** 沿法向弯曲偏移（px；正负控制弧线鼓出方向） */
  bend: number;
  label?: string;
}

export interface VisualCallout {
  x: number;
  y: number;
  text: string;
  tone?: 'info' | 'warn' | 'radical' | 'stereo';
}

export interface MechVisualStep {
  stepNumber: number;
  title: string;
  stageKind: 'reactants' | 'intermediate' | 'transition_state' | 'product';
  bracketBox?: { x: number; y: number; w: number; h: number; isTs?: boolean; topRight?: string };
  plusSigns?: Array<[number, number]>;
  atoms: VisualAtom[];
  bonds: VisualBond[];
  arrows: VisualElectronArrow[];
  callouts?: VisualCallout[];
  caption: string;
}

export interface MechAtlasEntry {
  id: string;
  titleZh: string;
  titleEn: string;
  domain: MechAtlasDomain;
  equationSummary: string;
  electronKindLabel: string;
  sourceRef: string;
  keywords: string[];
  steps: MechVisualStep[];
}

export const MECHANISM_VISUAL_ATLAS: MechAtlasEntry[] =
  rawMechanismVisualAtlas as unknown as MechAtlasEntry[];

export function findVisualMechanismById(id?: string | null): MechAtlasEntry | null {
  if (!id) return null;
  return MECHANISM_VISUAL_ATLAS.find((m) => m.id === id) ?? null;
}

const GENERIC_UNSAFE_KEYWORDS = new Set([
  '无机',
  '氧化还原',
  'redox',
  'set',
  'co',
  'fe',
  'zn',
  'cu',
  'hno3',
  'h2so4',
  'no2',
  'naoh',
  '加成',
  '消除',
  '缩合',
  '重排',
  '酯',
  '配位',
  '解离',
  'substitution',
  'ligand',
]);

export function matchVisualMechanismForEdge(
  reagentsText: string,
  atlasId?: string,
  stepLabel?: string
): MechAtlasEntry | null {
  if (atlasId) {
    const exact = findVisualMechanismById(atlasId);
    if (exact) return exact;
  }
  const haystack = `${reagentsText} ${stepLabel || ''}`.toLowerCase();
  if (!haystack.trim()) return null;
  for (const entry of MECHANISM_VISUAL_ATLAS) {
    const matched = entry.keywords.some((kw) => {
      const normalized = kw.trim().toLowerCase();
      if (!normalized || GENERIC_UNSAFE_KEYWORDS.has(normalized)) return false;
      return haystack.includes(normalized);
    });
    if (matched) {
      return entry;
    }
  }
  return null;
}
