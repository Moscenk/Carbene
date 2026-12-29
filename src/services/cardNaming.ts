import type { CanvasNode, ChemGraph } from '../kernel/types';
import {
  ensureIonNameEn,
  ensureIonTitleZh,
  generateSystematicNameOffline,
  verifyChineseTitleAgainstGraph,
  verifyIupacNameAgainstGraph,
} from '../kernel/iupacEngine';
import { computeSummary } from '../kernel/localKernel';
import { stripFormulaSuffixFromTitle } from '../kernel/physicalStateEngine';
import { isDatabaseRegistryId } from './structureNamingService';

export type NameDisplayLocale = 'zh' | 'en';
export type CardNameRole = 'common' | 'systematic';

/** 每类名称可有多条候选，按数组顺序优先（来自数据源的“标准/系统名”通常排在生成名之前） */
export interface CardNameCandidateSet {
  commonZh: string[];
  commonEn: string[];
  systematicZh: string[];
  systematicEn: string[];
}

export interface ResolvedCardNames {
  title: string;
  subtitle?: string;
  /** title 是从哪一类候选中选出的；formula 表示所有名称都缺失 */
  titleRole: CardNameRole | 'formula';
}

const ZH_RE = /[\u3400-\u9fff]/;
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const clean = (s?: string | null) => (s ?? '').trim().replace(/\s+/g, ' ');

function isJunkName(s: string, formula: string): boolean {
  const t = clean(s);
  if (!t) return true;
  // 含汉字的化学名允许单字（如「硫」「水」「铁」「碳」「氧」「氨」「铵」），仅过滤长度 < 2 的纯非汉字（避免裸元素符号 S/C 当名称）
  if (!ZH_RE.test(t) && t.length < 2) return true;
  if (/^(?:empty|inorganic\s*species)$/i.test(t)) return true;
  if (isDatabaseRegistryId(t)) return true;
  if (norm(t) === norm(formula)) return true; // 生成器有时只返回分子式，不能当名称
  return false;
}

function isPureNuclideOrParticle(graph: ChemGraph): boolean {
  return (
    graph.atoms.some((a) => a.atomic_num <= 0) ||
    (graph.atoms.length === 1 && (graph.atoms[0].isotope ?? 0) > 0)
  );
}

const sysCache = new WeakMap<ChemGraph, { zh?: string; en?: string }>();

/** 缓存的离线系统名（仅保留真正可用的中/英文系统名；分子式/无机占位/注册号一律丢弃） */
function getGeneratedSystematicNames(graph: ChemGraph, formula: string): { zh?: string; en?: string } {
  const hit = sysCache.get(graph);
  if (hit) return hit;
  const out: { zh?: string; en?: string } = {};
  try {
    const sys = generateSystematicNameOffline(graph);
    const zh = clean(sys.nameZh);
    const en = clean(sys.nameEn);
    if (zh && ZH_RE.test(zh) && !isJunkName(zh, formula) && verifyChineseTitleAgainstGraph(zh, graph).valid) {
      out.zh = zh;
    }
    if (en && !ZH_RE.test(en) && !isJunkName(en, formula) && verifyIupacNameAgainstGraph(en, graph).valid) {
      out.en = en;
    }
  } catch {
    // 命名器对极端结构可能抛错，忽略即可（卡片仍有标题回退）
  }
  sysCache.set(graph, out);
  return out;
}

function pushUnique(arr: string[], text: string): void {
  const t = clean(text);
  if (!t) return;
  if (arr.some((x) => norm(x) === norm(t))) return;
  arr.push(t);
}

function splitAliases(raw?: string | null): string[] {
  const t = clean(raw);
  if (!t) return [];
  return t.split(/\s*·\s*/).map((x) => clean(x)).filter(Boolean);
}

/**
 * 构建一个物质卡片的全部名称候选（常用名 / 标准-系统名 × 中英文）。
 * 现有数据契约里：
 *  - node.title      通常是数据源/用户给出的首选展示名（常见名或标准名）；
 *  - node.iupac_en   英文标准/IUPAC 名（数据源有时给的是英文常用名，但作为英文“标准名”列使用）；
 *  - node.common_name 与主标题不同的别名（中文优先，可能是中文标准名/别名；英文别名归为英文常用名）。
 * 若名称与离线生成的系统名完全相同，则它同时属于“常用名”和“系统名”两类。
 */
function looksLikeSystematicZh(text: string): boolean {
  const t = clean(text);
  return /^(?:\d|[NRSEZ]-|顺-|反-)|(?:\d'|\d,\d|双\(|三\(|四\(|二环\[|三环\[|螺\[|-\d+-)/.test(t);
}

function stripRoleAndRadicalAffixes(text: string): string {
  return clean(text)
    .replace(/^(?:配阴离子|反应物|产物|副产物)\s+/u, '')
    .replace(/\s*[（(](?:自由基|radical)[）)]\s*/giu, '');
}

export function buildCardNameCandidates(node: CanvasNode): CardNameCandidateSet {
  const graph = node.graph;
  const formula = computeSummary(graph).formula;
  const pure = isPureNuclideOrParticle(graph);
  const netCharge = graph.atoms.reduce((sum, a) => sum + (a.formal_charge || 0), 0);
  const candidates: CardNameCandidateSet = {
    commonZh: [],
    commonEn: [],
    systematicZh: [],
    systematicEn: [],
  };
  if (graph.atoms.length === 0 && !pure) {
    const t = clean(node.title);
    if (t) pushUnique(ZH_RE.test(t) ? candidates.commonZh : candidates.commonEn, t);
    return candidates;
  }

  const sys = pure ? {} : getGeneratedSystematicNames(graph, formula);

  const titleRaw = stripRoleAndRadicalAffixes(
    pure ? clean(node.title) : stripFormulaSuffixFromTitle(clean(node.title))
  );
  let titleIsSysZh = false;
  let titleIsSysEn = false;

  const normalizeForGraph = (text: string, isZh: boolean): string | null => {
    let t = stripRoleAndRadicalAffixes(text);
    if (!t) return null;
    if (!pure && netCharge !== 0) {
      t = isZh ? ensureIonTitleZh(t, netCharge) : ensureIonNameEn(t, netCharge);
    }
    if (isJunkName(t, formula)) return null;
    if (isZh) {
      if (!ZH_RE.test(t) || !verifyChineseTitleAgainstGraph(t, graph).valid) return null;
    } else {
      if (ZH_RE.test(t) || !verifyIupacNameAgainstGraph(t, graph).valid) return null;
    }
    return t;
  };

  if (titleRaw) {
    const isZh = ZH_RE.test(titleRaw);
    const t = normalizeForGraph(titleRaw, isZh);
    if (t) {
      if (isZh) {
        titleIsSysZh = Boolean((sys.zh && norm(sys.zh) === norm(t)) || looksLikeSystematicZh(t));
        if (titleIsSysZh) {
          pushUnique(candidates.systematicZh, t);
        } else {
          pushUnique(candidates.commonZh, t);
        }
      } else {
        titleIsSysEn = Boolean(sys.en && norm(sys.en) === norm(t));
        pushUnique(candidates.commonEn, t);
        if (titleIsSysEn) pushUnique(candidates.systematicEn, t);
      }
    }
  }

  // 英文 IUPAC/标准名字段：归入英文标准/系统名候选（若与标题相同，后续去重会跳过）
  if (node.iupac_en && !pure) {
    const t = normalizeForGraph(node.iupac_en, false);
    if (t) pushUnique(candidates.systematicEn, t);
  }

  // common_name（别名/俗名）：非系统化的中文俗名（如「联萘双膦」）优先进入 commonZh 主标题，
  // 系统化中文名（如「2,2'-双(二苯膦)-1,1'-联萘」）归入 systematicZh 副标题槽位
  for (const part of splitAliases(node.common_name)) {
    const isZh = ZH_RE.test(part);
    const t = normalizeForGraph(part, isZh);
    if (!t) continue;
    if (isZh) {
      if (!looksLikeSystematicZh(t) && candidates.commonZh.length === 0) {
        pushUnique(candidates.commonZh, t);
      } else {
        pushUnique(candidates.systematicZh, t);
      }
    } else {
      // 英文别名（如 [6]helicene / hexahelicene 中的次要名）优先作为常用名；与标题重复时由 selector 跳过
      pushUnique(candidates.commonEn, t);
    }
  }

  // 离线系统名兜底：只在对应角色仍没有任何候选时加入，避免把“阿司匹林→环己三烯酸”这类
  // 不可靠的规则生成名覆盖掉数据源里更好的标准名。
  if (!pure) {
    if (candidates.systematicZh.length === 0 && sys.zh) {
      const t = normalizeForGraph(sys.zh, true);
      if (t) pushUnique(candidates.systematicZh, t);
    }
    if (candidates.systematicEn.length === 0 && sys.en) {
      const t = normalizeForGraph(sys.en, false);
      if (t) pushUnique(candidates.systematicEn, t);
    }
  }

  return candidates;
}

type RoleLang = { role: CardNameRole; lang: 'zh' | 'en' };

function bucketOf(candidates: CardNameCandidateSet, role: CardNameRole, lang: 'zh' | 'en'): string[] {
  if (role === 'common') return lang === 'zh' ? candidates.commonZh : candidates.commonEn;
  return lang === 'zh' ? candidates.systematicZh : candidates.systematicEn;
}

const TITLE_ORDER_ZH: RoleLang[] = [
  { role: 'common', lang: 'zh' },
  { role: 'systematic', lang: 'zh' },
  { role: 'common', lang: 'en' },
  { role: 'systematic', lang: 'en' },
];
const TITLE_ORDER_EN: RoleLang[] = [
  { role: 'common', lang: 'en' },
  { role: 'systematic', lang: 'en' },
  { role: 'common', lang: 'zh' },
  { role: 'systematic', lang: 'zh' },
];

/**
 * 按默认语言选出卡片主标题/副标题（双语严格镜像互补规则）：
 *  - 中文默认：
 *    1) 主标题按 [中文常用 → 中文系统 → 英文常用 → 英文系统] 选取；
 *    2) 副标题按互补顺序选取（不与主标题重复）：
 *       - 主标题为中文常用 → [中文系统 → 英文常用 → 英文系统]
 *       - 主标题为中文系统 → [英文常用 → 英文系统]
 *       - 主标题为英文常用 → [英文系统]
 *       - 主标题为英文系统 → [英文常用]
 *  - 英文默认：完全镜像（主语为 en、辅语为 zh）；
 *  - 没有可用副标题时留空（绝不填分子式）。
 */
export function selectCardNames(
  candidates: CardNameCandidateSet,
  locale: NameDisplayLocale,
  fallbackTitle: string
): ResolvedCardNames {
  const titleOrder = locale === 'zh' ? TITLE_ORDER_ZH : TITLE_ORDER_EN;
  const primaryLang: 'zh' | 'en' = locale;
  const secondaryLang: 'zh' | 'en' = locale === 'zh' ? 'en' : 'zh';
  let title = clean(fallbackTitle);
  let titleRole: CardNameRole | 'formula' = 'formula';
  let titleLang: 'zh' | 'en' = primaryLang;

  outer: for (const { role, lang } of titleOrder) {
    const bucket = bucketOf(candidates, role, lang);
    for (const item of bucket) {
      const t = clean(item);
      if (!t) continue;
      title = t;
      titleRole = role;
      titleLang = lang;
      break outer;
    }
  }

  if (titleRole === 'formula') return { title, titleRole };

  const subtitleOrder: RoleLang[] =
    titleLang === primaryLang
      ? titleRole === 'common'
        ? [
            { role: 'systematic', lang: primaryLang },
            { role: 'common', lang: secondaryLang },
            { role: 'systematic', lang: secondaryLang },
          ]
        : [
            { role: 'common', lang: secondaryLang },
            { role: 'systematic', lang: secondaryLang },
          ]
      : titleRole === 'common'
        ? [{ role: 'systematic', lang: secondaryLang }]
        : [{ role: 'common', lang: secondaryLang }];

  let subtitle: string | undefined;
  outer: for (const { role, lang } of subtitleOrder) {
    const bucket = bucketOf(candidates, role, lang);
    for (const item of bucket) {
      const t = clean(item);
      if (!t) continue;
      if (norm(t) === norm(title)) continue;
      subtitle = t;
      break outer;
    }
  }

  return { title, subtitle, titleRole };
}

/**
 * 便捷函数：直接从卡片节点解析主标题/副标题。
 * fallbackTitle 仍用 node.title 作最后兜底；正常情况不会走到 fallback。
 */
export function resolveCardNames(
  node: CanvasNode,
  locale: NameDisplayLocale
): ResolvedCardNames {
  const candidates = buildCardNameCandidates(node);
  const fallbackTitle =
    stripFormulaSuffixFromTitle(clean(node.title)) || computeSummary(node.graph).formula;
  return selectCardNames(candidates, locale, fallbackTitle);
}
