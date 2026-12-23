/**
 * 文本对比度门禁（CI Guard）· 前景 × 背景成对判定
 *
 * 对比度是「文字色 vs 它实际落到的背景色」的比值，单看一个颜色没有意义。
 * 因此本门禁枚举浅色主题真实会产生的全部底色与全部文字色，做成对判定：
 *
 *  A. 浅色主题（index.css 的 :root[data-theme-mode='light'] 映射）
 *     - 通用文字色 × 通用底色（纸面 / 次表面 / 画布 / 5 张语义卡片 / accent 淡染）
 *     - 局部作用域文字色 × 其专属底色（如 .bg-sky-600 .text-white × --cb-accent）
 *     - 覆盖全部 5 套内置主题预设（电纸书暖纸 / 纯黑白灰 / 冷白实验室 / 护眼松绿纸 / 自定义）
 *  B. 暗夜主题（不靠 CSS 覆盖，直接用 Tailwind 原生色阶）
 *     - TSX 中实际使用的 text-*-300/400 等浅色字 × 实际使用的 bg-slate-950/900/800 深底
 *  C. 内置主题调色板：ink / inkMuted / accentFg × surface / surfaceAlt / canvasBg
 *
 * 阈值：硬性 >= 3:1（WCAG 2.1 AA 大文本 / 非文本最小对比度）。仅对文本生效，
 * 边框、图标、图形、阴影等 UI 元素不参与判定，以免破坏视觉设计。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');
const cssPath = path.join(srcDir, 'index.css');
const themesPath = path.join(srcDir, 'theme', 'themes.ts');

const MIN = 3.0;          // 硬性门槛
const RECOMMENDED = 4.5;  // 仅提示

// ---------- 颜色工具 ----------
function hexToRgb(hex) {
  const c = hex.replace('#', '').trim();
  const f = c.length === 3 ? c.split('').map((x) => x + x).join('') : c;
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
}
function rgbToHex(r, g, b) {
  const cl = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [cl(r), cl(g), cl(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
function relLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const l1 = relLuminance(a);
  const l2 = relLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}
/**
 * 模拟 color-mix(in srgb, A p%, B)
 * 语义：结果 = A × p + B × (1 - p)。注意 A 占 p，B 占 1-p（不是反过来）。
 */
function mixHex(a, b, p) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 * p + r2 * (1 - p), g1 * p + g2 * (1 - p), b1 * p + b2 * (1 - p));
}

// ---------- 0. 收集所有 TSX 源文件（后续多段扫描共用）----------
function walkTsx(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkTsx(full, out);
    else if (name.endsWith('.tsx')) out.push(full);
  }
  return out;
}
const tsxFiles = walkTsx(srcDir);

// ---------- 1. 解析主题预设 ----------
function loadThemePresets() {
  const src = readFileSync(themesPath, 'utf8');
  const presets = [];
  for (const m of src.matchAll(/\{\s*id:\s*'([a-z0-9-]+)'([\s\S]*?)canvasBg:\s*'(#[0-9a-fA-F]{6})'([\s\S]*?)\n\s*\},/g)) {
    const id = m[1];
    const block = m[0];
    const pick = (k) => {
      const r = block.match(new RegExp(k + ":\\s*'(#[0-9a-fA-F]{6})'"));
      return r ? r[1] : null;
    };
    const p = {
      id,
      canvasBg: pick('canvasBg'),
      surface: pick('surface'),
      surfaceAlt: pick('surfaceAlt'),
      ink: pick('ink'),
      inkMuted: pick('inkMuted'),
      accent: pick('accent'),
      accentFg: pick('accentFg'),
      isDark: /isDark:\s*true/.test(block),
    };
    if (p.canvasBg && p.surface && p.ink) presets.push(p);
  }
  return presets;
}
const presets = loadThemePresets();

// ---------- 2. 解析 index.css 的浅色主题映射 ----------
const cssText = readFileSync(cssPath, 'utf8');
const cssVars = {};
for (const m of cssText.matchAll(/(--cb-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6})/g)) cssVars[m[1]] = m[2];

function resolveVar(expr) {
  const t = expr.trim();
  const v = t.match(/^var\((--cb-[a-z0-9-]+)\)$/);
  if (v) return cssVars[v[1]] ?? null;
  if (/^#[0-9a-fA-F]{3,6}$/.test(t)) return t;
  const mix = t.match(/^color-mix\(in srgb,\s*var\((--cb-[a-z0-9-]+)\)\s*(\d+)%\s*,\s*var\((--cb-[a-z0-9-]+)\)\)$/);
  if (mix) return { mix: { a: mix[1], p: parseInt(mix[2], 10) / 100, b: mix[3] } };
  return null;
}
function materialize(color, theme) {
  if (!color) return null;
  if (typeof color === 'string') return color;
  const a = theme[a2v(color.mix.a)];
  const b = theme[a2v(color.mix.b)];
  if (!a || !b) return null;
  return mixHex(a, b, color.mix.p);
}
function a2v(varName) {
  return varName.replace('--cb-', '').replace(/-([a-z])/g, (_m, c) => c.toUpperCase());
}

// 收集浅色主题里的 color / background-color 规则
const lightTextRules = [];
const lightBgRules = [];
for (const m of cssText.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
  const sel = m[1];
  const body = m[2];
  if (!sel.includes("data-theme-mode='light'")) continue;
  const cleanSel = sel.replace(/\/\*[\s\S]*?\*\//g, '');
  const cm = body.match(/(?:^|;)\s*color\s*:\s*([^;!]+)/);
  const bm = body.match(/(?:^|;)\s*background-color\s*:\s*([^;!]+)/);
  if (cm) lightTextRules.push({ sel: cleanSel, expr: cm[1].trim() });
  if (bm) lightBgRules.push({ sel: cleanSel, expr: bm[1].trim() });
}

// 通用底色（文字可以直接落在其上的不透明面）
const GENERIC_SURFACE_EXPRS = [
  ['画布 canvasBg', 'var(--cb-canvas)'],
  ['纸面 surface', 'var(--cb-surface)'],
  ['次表面 surfaceAlt', 'var(--cb-surface-alt)'],
  ['玫瑰语义卡', '#fdecec'],
  ['翠绿语义卡', '#e8f6ee'],
  ['琥珀语义卡', '#fdf3dc'],
  ['紫罗兰语义卡', '#f1ecfe'],
  ['橙语义卡', '#feefe2'],
  ['accent 淡染', 'color-mix(in srgb, var(--cb-accent) 12%, var(--cb-surface))'],
];

// 通用文字色：来自不限定父级的 text-* 映射规则
const GENERIC_TEXT_EXPRS = [
  ['正文 ink', 'var(--cb-ink)'],
  ['次要 inkMuted', 'var(--cb-ink-muted)'],
  ['sky 文字', '#174978'],
  ['emerald 文字', '#115e3b'],
  ['amber 文字', '#8a4b00'],
  ['rose 文字', '#9f1c1c'],
  ['violet 文字', '#512d9c'],
  ['indigo 文字', '#3730a3'],
  ['orange 文字', '#9a3412'],
];

const failures = [];
const warnings = [];
let pairCount = 0;
let minSeen = { ratio: Infinity, label: '' };

function checkPair(themeName, fgName, fg, bgName, bg) {
  if (!fg || !bg) return;
  pairCount++;
  const r = ratio(fg, bg);
  const label = `[${themeName}] ${fgName} ${fg} on ${bgName} ${bg} = ${r.toFixed(2)}:1`;
  if (r < minSeen.ratio) minSeen = { ratio: r, label };
  if (r < MIN) failures.push(label);
  else if (r < RECOMMENDED) warnings.push(label);
}

// A1. 通用文字 × 通用底色（全部浅色主题预设）
const lightPresets = presets.filter((p) => !p.isDark);
for (const theme of lightPresets) {
  for (const [fgName, fgExpr] of GENERIC_TEXT_EXPRS) {
    const fg = materialize(resolveVar(fgExpr), theme);
    for (const [bgName, bgExpr] of GENERIC_SURFACE_EXPRS) {
      const bg = materialize(resolveVar(bgExpr), theme);
      checkPair(theme.id, fgName, fg, bgName, bg);
    }
  }
}

// A2. 局部作用域文字 × 专属底色（如实心按钮内白字）
for (const theme of lightPresets) {
  // accent 实心按钮：--cb-accent 底 + --cb-accent-fg 字
  checkPair(theme.id, 'accentFg', theme.accentFg, 'accent 实心按钮', theme.accent);
  // .bg-sky-600 .text-white 等：白字落在 accent 上
  checkPair(theme.id, '按钮白字', '#ffffff', 'accent 实心按钮', theme.accent);
  // emerald / violet 实心按钮（CSS 未改底色，保持 Tailwind 原生）
  checkPair(theme.id, '按钮白字', '#ffffff', 'emerald-600 按钮', '#059669');
  checkPair(theme.id, '按钮白字', '#ffffff', 'violet-600 按钮', '#7c3aed');
  checkPair(theme.id, '按钮白字', '#ffffff', 'rose-600 按钮', '#e11d48');
}

// A3. 实心按钮：扫描 TSX 里真实写在一起的「实心底 + 文字色」组合，逐对判定。
//     这是上一版漏掉的关键——静态枚举表里没有 text-white × bg-sky-500，而真实 DOM 里就有 2.77:1 的违规。
const SOLID_BG = {
  'sky-400': '#38bdf8', 'sky-500': '#0ea5e9', 'sky-600': '#0284c7',
  'emerald-500': '#10b981', 'emerald-600': '#059669',
  'violet-500': '#8b5cf6', 'violet-600': '#7c3aed',
  'rose-500': '#f43f5e', 'rose-600': '#e11d48',
  'amber-500': '#f59e0b', 'amber-600': '#d97706',
  'indigo-500': '#6366f1', 'indigo-600': '#4f46e5',
  'orange-500': '#f97316', 'orange-600': '#ea580c',
  'cyan-500': '#06b6d4', 'cyan-600': '#0891b2',
  'teal-500': '#14b8a6', 'teal-600': '#0d9488',
  'red-500': '#ef4444', 'red-600': '#dc2626',
};
const SOLID_FG = {
  'text-white': '#ffffff',
  'text-slate-950': '#020617',
  'text-slate-900': '#0f172a',
  'text-black': '#000000',
};
const solidPairs = new Map();
// 同时扫描 hover: 变体——hover 态同样要满足对比度
const solidClassRe = /\b(?:hover:)?bg-([a-z]+-(?:4|5|6|7)00)\b/g;
for (const f of tsxFiles) {
  const content = readFileSync(f, 'utf8');
  for (const m of content.matchAll(solidClassRe)) {
    const bgKey = m[1];
    if (!SOLID_BG[bgKey]) continue;
    // 取该 class 字符串所在行/片段的上下文，找同一 className 里的文字色
    const start = Math.max(0, m.index - 260);
    const ctx = content.slice(start, m.index + 260);
    for (const fgKey of Object.keys(SOLID_FG)) {
      const fgRe = new RegExp('\\b' + fgKey + '\\b');
      if (!fgRe.test(ctx)) continue;
      solidPairs.set(bgKey + '|' + fgKey, { bgKey, fgKey });
    }
  }
}
for (const { bgKey, fgKey } of solidPairs.values()) {
  checkPair('solid-button', fgKey, SOLID_FG[fgKey], 'bg-' + bgKey, SOLID_BG[bgKey]);
}

// ---------- 3. 暗夜主题：Tailwind 原生色阶成对判定 ----------
const TW = {
  'slate-950': '#020617', 'slate-900': '#0f172a', 'slate-800': '#1e293b', 'slate-700': '#334155',
  'slate-600': '#475569', 'slate-500': '#64748b', 'slate-400': '#94a3b8', 'slate-300': '#cbd5e1',
  'slate-200': '#e2e8f0', 'slate-100': '#f1f5f9',
  'sky-300': '#7dd3fc', 'sky-400': '#38bdf8', 'emerald-300': '#6ee7b7', 'emerald-400': '#34d399',
  'amber-200': '#fde68a', 'amber-300': '#fcd34d', 'rose-300': '#fda4af', 'rose-400': '#fb7185',
  'violet-300': '#c4b5fd', 'violet-400': '#a78bfa', 'indigo-300': '#a5b4fc', 'orange-300': '#fdba74',
  'cyan-300': '#67e8f9', 'teal-300': '#5eead4',
};
const darkSurfaces = ['slate-950', 'slate-900', 'slate-800'];
const darkTexts = ['slate-100', 'slate-200', 'slate-300', 'slate-400', 'sky-300', 'sky-400',
  'emerald-300', 'emerald-400', 'amber-200', 'amber-300', 'rose-300', 'rose-400',
  'violet-300', 'violet-400', 'indigo-300', 'orange-300', 'cyan-300', 'teal-300'];
const usedDarkTexts = new Set();
const usedDarkBgs = new Set();

const textClassRe = /\btext-([a-z]+)-(100|200|300|400)\b/g;
const bgClassRe = /\bbg-(slate)-(950|900|800)\b/g;
for (const f of tsxFiles) {
  const content = readFileSync(f, 'utf8');
  for (const m of content.matchAll(textClassRe)) {
    const key = m[1] + '-' + m[2];
    if (TW[key]) usedDarkTexts.add(key);
  }
  for (const m of content.matchAll(bgClassRe)) {
    const key = m[1] + '-' + m[2];
    if (TW[key]) usedDarkBgs.add(key);
  }
}
for (const t of usedDarkTexts) {
  for (const b of usedDarkBgs) {
    checkPair('dark-slate', 'text-' + t, TW[t], 'bg-' + b, TW[b]);
  }
}

// ---------- 3.5 语义化开关配色（由 accent 派生）----------
// 开关文字落在「accent 淡染叠加在纸面/卡片上」的实际背景上，必须成对判定。
// 关闭态文字用 inkMuted、边框用 border；开启态文字用 accent、底色用 accent 14%/20% 叠 surface。
for (const theme of presets) {
  const surface = theme.surface;
  const surfaceAlt = theme.surfaceAlt || theme.surface;
  // 开启态：accent 14% / 20% 叠在 surface 与 surfaceAlt 上
  for (const [bgName, base, pct] of [
    ['toggle-on bg (accent 14% on surface)', surface, 0.14],
    ['toggle-on bg (accent 14% on surfaceAlt)', surfaceAlt, 0.14],
    ['toggle-attn bg (accent 20% on surface)', surface, 0.2],
    ['toggle-attn bg (accent 20% on surfaceAlt)', surfaceAlt, 0.2],
  ]) {
    const bg = mixHex(theme.accent, base, pct);
    checkPair('toggle:' + theme.id, 'toggle-on fg (accent)', theme.accent, bgName, bg);
  }
  // 关闭态：inkMuted 落在 surface / surfaceAlt 上
  checkPair('toggle:' + theme.id, 'toggle-off fg (inkMuted)', theme.inkMuted, 'surface', surface);
  checkPair('toggle:' + theme.id, 'toggle-off fg (inkMuted)', theme.inkMuted, 'surfaceAlt', surfaceAlt);
}

// ---------- 4. 内置主题调色板（含暗夜）----------
for (const theme of presets) {
  const surfaces = [
    ['surface', theme.surface],
    ['surfaceAlt', theme.surfaceAlt],
    ['canvasBg', theme.canvasBg],
  ];
  const texts = [
    ['ink', theme.ink],
    ['inkMuted', theme.inkMuted],
  ];
  for (const [tn, tv] of texts) {
    for (const [sn, sv] of surfaces) checkPair('palette:' + theme.id, tn, tv, sn, sv);
  }
  checkPair('palette:' + theme.id, 'accentFg', theme.accentFg, 'accent', theme.accent);
}

// ---------- 4.5 语义化自定义配色令牌（--cb-sem-* / --cb-accent）----------
for (const theme of presets) {
  const isMono = theme.id === 'mono-high-contrast';
  const semMap = isMono
    ? {
        accent: theme.accent,
        semSuccess: '#111111',
        semWarning: '#111111',
        semDanger: '#111111',
        semKinetics: '#111111',
      }
    : theme.isDark
      ? {
          accent: theme.accent,
          semSuccess: '#34D399',
          semWarning: '#FBBF24',
          semDanger: '#FF6B70',
          semKinetics: '#A78BFA',
        }
      : {
          accent: theme.accent,
          semSuccess: '#15803D',
          semWarning: '#B45309',
          semDanger: '#C8231B',
          semKinetics: '#6D28D9',
        };
  for (const [semName, semColor] of Object.entries(semMap)) {
    const tintedBg = mixHex(semColor, theme.surface, 0.13);
    checkPair('semantic:' + theme.id, semName, semColor, 'surface', theme.surface);
    checkPair('semantic:' + theme.id, semName, semColor, 'surfaceAlt', theme.surfaceAlt);
    checkPair('semantic:' + theme.id, semName, semColor, 'canvasBg', theme.canvasBg);
    checkPair('semantic:' + theme.id, semName, semColor, semName + ' 13% tint', tintedBg);
  }
}

// ---------- 5. 覆盖度：浅色主题必须显式映射的风险浅色字 ----------
const lightMappedClasses = new Set();
// 文字规则与背景规则都要收集：只收集文字规则会让背景规则对覆盖度检查不可见，
// 从而漏掉「bg-slate-800/80 未映射 → 深底 + 深色文字 → 低对比」这类真实缺陷。
for (const rule of [...lightTextRules, ...lightBgRules]) {
  const isSolidBtnSubRule = /\.bg-(?:sky|emerald|violet)-[56]00\s+\.text-/.test(rule.sel);
  for (const cm of rule.sel.matchAll(/\.([a-zA-Z0-9\\/_:-]+)/g)) {
    if (isSolidBtnSubRule) continue;
    lightMappedClasses.add(cm[1].replace(/\\\//g, '/').replace(/\\:/g, ':'));
  }
}
const usedRiskText = new Set();
const riskTextRegex = /\btext-(?:slate|sky|emerald|amber|rose|violet|indigo|orange|cyan|teal|pink|purple|blue|green|red|yellow)-(?:100|200|300|400)(?:\/\d+)?\b/g;
for (const f of tsxFiles) {
  for (const m of readFileSync(f, 'utf8').matchAll(riskTextRegex)) usedRiskText.add(m[0]);
}
const unmappedText = [...usedRiskText].filter((c) => !lightMappedClasses.has(c)).sort();

// 5b. 覆盖度：深色底类必须显式映射到浅色主题
// 盲区案例：bg-slate-800/80 未映射 → 浅色主题下仍为深底 rgb(30,41,59)，
// 而 text-sky-300 被映射成深蓝 rgb(23,73,120)，实测对比度仅 1.57:1。
const usedRiskBg = new Set();
const riskBgRegex =
  /\bbg-(?:(?:slate|sky|emerald|amber|rose|violet|indigo|orange|cyan|teal)-(?:950|900|800)|slate-700)(?:\/\d+)?\b/g;
for (const f of tsxFiles) {
  for (const m of readFileSync(f, 'utf8').matchAll(riskBgRegex)) usedRiskBg.add(m[0]);
}
const unmappedBg = [...usedRiskBg].filter((c) => !lightMappedClasses.has(c)).sort();

// ---------- 汇总 ----------
if (failures.length > 0 || unmappedText.length > 0 || unmappedBg.length > 0) {
  console.error('FAIL  文本对比度门禁未通过（前景 × 背景成对判定，硬性 >= ' + MIN + ':1）');
  if (unmappedText.length) console.error('  浅色主题未映射的浅色文字类:', unmappedText.join(', '));
  if (unmappedBg.length)
    console.error(
      '  浅色主题未映射的深色底类（会残留深底 + 深色文字 → 低对比）:',
      unmappedBg.join(', ')
    );
  if (failures.length) console.error('  对比度不足的 文字/背景 组合:\n    ' + failures.join('\n    '));
  process.exit(1);
}

console.log(
  `PASS  文本对比度门禁（前景 × 背景成对判定，硬性 >= ${MIN}:1）:: ` +
  `${pairCount} 组「文字色 × 背景色」组合全部达标；` +
  `覆盖 ${lightPresets.length} 套浅色主题 × ${GENERIC_TEXT_EXPRS.length} 种文字 × ${GENERIC_SURFACE_EXPRS.length} 种底色、` +
  `暗夜 ${usedDarkTexts.size} 种浅字 × ${usedDarkBgs.size} 种深底、${presets.length} 套调色板；` +
  `最紧一组 ${minSeen.ratio.toFixed(2)}:1（${minSeen.label}）`
);
if (warnings.length) {
  console.log(`INFO  ${warnings.length} 组介于 ${MIN}:1 与推荐值 ${RECOMMENDED}:1 之间（满足硬性门槛，可后续打磨）`);
  for (const w of warnings.slice(0, 12)) console.log('      ' + w);
}
