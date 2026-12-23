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

const ATLAS_SYNONYM_GROUPS: string[][] = [
  ['eas', 'sear', '亲电芳香取代', '亲电芳环取代', '芳环亲电取代', 'electrophilic aromatic'],
  ['溴代', '溴化', 'bromination', 'br2', 'febr3', '三溴化铁'],
  ['氯代', '氯化', 'chlorination', 'cl2', 'fecl3', 'alcl3', '三氯化铝'],
  ['硝化', 'nitration', 'hno3', 'no2+', '混酸'],
  ['磺化', 'sulfonation', 'h2so4', 'so3', '浓硫酸'],
  ['傅克', 'friedel', 'friedel-crafts', '酰基化', '烷基化'],
  ['偶联', 'coupling', 'suzuki', 'heck', 'sonogashira', 'buchwald', 'palladium', 'pd'],
  ['卡宾', 'carbene', 'ccl2', '环丙烷化', 'cyclopropanation'],
  ['sn2', '亲核取代', 'nucleophilic substitution', '背面进攻'],
  ['sn1', '碳正离子', 'carbocation'],
  ['e2', '消除', 'elimination'],
  ['diels', 'alder', '环加成', 'cycloaddition', '周环'],
  ['酯化', 'esterification', 'fischer'],
  ['水解', 'hydrolysis', '皂化', 'saponification'],
  ['氧化', 'oxidation', 'swern', 'dmp', 'pcc', 'kmno4', 'mcpba'],
  ['还原', 'reduction', 'nabh4', 'lialh4', 'dibal', '氢化'],
  ['缩合', 'condensation', 'aldol', '羟醛', 'claisen', 'wittig'],
  ['重排', 'rearrangement', 'beckmann', 'pinacol', 'wagner', 'cope'],
  ['加成', 'addition', 'markovnikov', '马氏', '亲电加成', '亲核加成'],
  ['自由基', 'radical', 'hv', '光照', 'aibn', 'nbs'],
];

function tokenizeAtlasQuery(query: string): string[] {
  const raw = query
    .toLowerCase()
    .split(/[\s,，、;；+/()（）[\]{}]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 1);
  return Array.from(new Set(raw));
}

function expandAtlasTokens(tokens: string[]): string[] {
  const out = new Set<string>(tokens);
  for (const tok of tokens) {
    for (const grp of ATLAS_SYNONYM_GROUPS) {
      if (grp.some((g) => g === tok || (tok.length >= 2 && (g.includes(tok) || tok.includes(g))))) {
        for (const g of grp) out.add(g);
      }
    }
  }
  return Array.from(out);
}

export function searchMechanismVisualAtlas(query: string, limit = 8): MechAtlasEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return MECHANISM_VISUAL_ATLAS.slice(0, limit);
  const rawTokens = tokenizeAtlasQuery(q);
  const expanded = expandAtlasTokens(rawTokens);

  const scored: Array<{ entry: MechAtlasEntry; score: number }> = [];
  for (const entry of MECHANISM_VISUAL_ATLAS) {
    const idL = entry.id.toLowerCase();
    const titleL = `${entry.titleZh} ${entry.titleEn}`.toLowerCase();
    const subtitleL = (entry.equationSummary || '').toLowerCase();
    const kwL = entry.keywords.map((k) => k.toLowerCase()).join(' ');
    const stepsL = entry.steps
      .map((s) => `${s.title} ${s.caption}`)
      .join(' ')
      .toLowerCase();

    let score = 0;
    if (titleL.includes(q) || idL.includes(q)) score += 40;
    if (subtitleL.includes(q) || kwL.includes(q)) score += 24;

    for (const tok of rawTokens) {
      if (tok.length < 2 && !/[a-z0-9\u4e00-\u9fa5]/i.test(tok)) continue;
      if (tok === '催化' || tok === '反应' || tok === '机理') {
        if (titleL.includes(tok) || stepsL.includes(tok)) score += 1;
        continue;
      }
      if (titleL.includes(tok)) score += 14;
      else if (idL.includes(tok)) score += 12;
      else if (kwL.includes(tok)) score += 10;
      else if (subtitleL.includes(tok)) score += 8;
      else if (stepsL.includes(tok)) score += 4;
    }

    for (const syn of expanded) {
      if (rawTokens.includes(syn)) continue;
      if (titleL.includes(syn) || idL.includes(syn)) score += 8;
      else if (kwL.includes(syn)) score += 6;
      else if (subtitleL.includes(syn)) score += 4;
      else if (stepsL.includes(syn)) score += 2;
    }

    if (score >= 4) {
      scored.push({ entry, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.entry);
}
