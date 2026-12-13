/**
 * 文本对比度硬性门禁（CI Guard）· WCAG 2.1 AA 文本阈值 3:1
 *
 * 设计约束（用户明确要求）：
 * 1. 对比度要求【只对文本生效】——图形、边框、图标、阴影等 UI 元素不做对比度判定，避免破坏视觉设计；
 * 2. 阈值【硬性 >= 3:1】，低于 3:1 直接 CI 红灯；
 * 3. 同时做两件事：
 *    a. 覆盖度：src/**\/*.tsx 里出现的浅色文字类，必须在 :root[data-theme-mode='light'] 中有显式映射（否则浅色主题下会浅字贴浅底）；
 *    b. 实测值：每个映射文字色在浅色纸面（surface / surface-alt）上的 WCAG 对比度必须 >= 3:1；
 * 4. 额外校验内置主题调色板（themes.ts）的正文/次要文字/强调前景色在所有主题下均 >= 3:1。
 *
 * 说明：背景类 / 边框类的“是否已映射”仅作为提示输出，不参与判定（属于 UI 设计自由度）。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');
const cssPath = path.join(srcDir, 'index.css');
const themesPath = path.join(srcDir, 'theme', 'themes.ts');

/** 硬性门槛：WCAG 2.1 AA 文本最小对比度 */
const MIN_TEXT_CONTRAST = 3.0;
/** 参考线（不判定，仅输出统计） */
const RECOMMENDED_TEXT_CONTRAST = 4.5;

function walkTsx(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkTsx(full, out);
    else if (name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function relLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hex1, hex2) {
  const l1 = relLuminance(hex1);
  const l2 = relLuminance(hex2);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

// ===== 1. 解析 index.css 的浅色主题映射 =====
const cssText = readFileSync(cssPath, 'utf8');

const cssVars = {};
for (const m of cssText.matchAll(/(--cb-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6})/g)) {
  cssVars[m[1]] = m[2];
}

const lightMappedClasses = new Set();
const lightTextColors = [];
const ruleRegex = /([^{}]+)\{([^{}]+)\}/g;
for (const m of cssText.matchAll(ruleRegex)) {
  const selectorBlock = m[1];
  const body = m[2];
  if (!selectorBlock.includes("data-theme-mode='light'")) continue;
  const colorMatch = body.match(/(?:^|;)\s*color\s*:\s*([^;!]+)/);
  const resolvedColor = colorMatch
    ? colorMatch[1].trim().startsWith('var(')
      ? cssVars[colorMatch[1].trim().slice(4, -1).trim()]
      : colorMatch[1].trim()
    : null;

  for (const rawSel of selectorBlock.split(',')) {
    const sel = rawSel.trim();
    if (!sel.includes("data-theme-mode='light'")) continue;
    // 跳过仅针对实心按钮内部白字的局部例外选择器
    const isSolidBtnSubRule = /\.bg-(?:sky|emerald|violet)-[56]00\s+\.text-/.test(sel);
    for (const cm of sel.matchAll(/\.([a-zA-Z0-9\\/_:-]+)/g)) {
      const cls = cm[1].replace(/\\\//g, '/').replace(/\\:/g, ':');
      if (!isSolidBtnSubRule) {
        lightMappedClasses.add(cls);
        if (cls.startsWith('text-') && resolvedColor && /^#[0-9a-fA-F]{3,6}$/.test(resolvedColor)) {
          lightTextColors.push({ cls, color: resolvedColor });
        }
      }
    }
  }
}

// ===== 2. 扫描 TSX 中的风险文字类 / 暗底类 =====
const tsxFiles = walkTsx(srcDir);
const usedRiskText = new Set();
const usedRiskDarkBg = new Set();

const riskTextRegex = /\btext-(?:slate|sky|emerald|amber|rose|violet|indigo|orange|cyan|teal|pink|purple|blue|green|red|yellow)-(?:100|200|300|400)(?:\/\d+)?\b/g;
const riskDarkBgRegex = /\bbg-(?:slate|sky|emerald|amber|rose|violet|indigo|orange)-(?:950|900)(?:\/\d+)?\b/g;

for (const file of tsxFiles) {
  const rel = path.relative(srcDir, file).replace(/\\/g, '/');
  const content = readFileSync(file, 'utf8');
  for (const m of content.matchAll(riskTextRegex)) usedRiskText.add(m[0]);
  for (const m of content.matchAll(riskDarkBgRegex)) {
    // 忽略纯遮罩 bg-sky-950/75 拖拽层（白色卡片在深蓝遮罩内对比度正常）
    if (rel === 'App.tsx' && m[0] === 'bg-sky-950/75') continue;
    usedRiskDarkBg.add(m[0]);
  }
}

const unmappedText = [...usedRiskText].filter((c) => !lightMappedClasses.has(c)).sort();
const unmappedBg = [...usedRiskDarkBg].filter((c) => !lightMappedClasses.has(c)).sort();

// ===== 3. 文本对比度硬性判定（仅文本色 vs 浅色纸面）=====
const LIGHT_SURFACES = [
  { name: 'surface', hex: cssVars['--cb-surface'] || '#faf8f3' },
  { name: 'surface-alt', hex: cssVars['--cb-surface-alt'] || '#f3efe6' },
];
const textFailures = [];
const belowRecommended = [];
let minTextRatio = Infinity;
let minTextSample = '';

for (const { cls, color } of lightTextColors) {
  for (const surf of LIGHT_SURFACES) {
    const ratio = contrastRatio(color, surf.hex);
    if (ratio < minTextRatio) {
      minTextRatio = ratio;
      minTextSample = `${cls} (${color}) on ${surf.name} (${surf.hex})`;
    }
    if (ratio < MIN_TEXT_CONTRAST) {
      textFailures.push(
        `${cls} (${color}) on ${surf.name} (${surf.hex}) = ${ratio.toFixed(2)}:1 < ${MIN_TEXT_CONTRAST}:1`
      );
    } else if (ratio < RECOMMENDED_TEXT_CONTRAST) {
      belowRecommended.push(`${cls} = ${ratio.toFixed(2)}:1`);
    }
  }
}

// ===== 4. 内置主题调色板的正文文本对比度（仅文本色）=====
const themeFailures = [];
let themeChecked = 0;
try {
  const themesSrc = readFileSync(themesPath, 'utf8');
  const presetBlocks = [...themesSrc.matchAll(/\{([^{}]*id:\s*'[a-z0-9-]+'[^{}]*)\}/g)].map(
    (m) => m[1]
  );
  for (const block of presetBlocks) {
    const pick = (key) => {
      const m = block.match(new RegExp(`${key}:\\s*'(#[0-9a-fA-F]{3,6})'`));
      return m ? m[1] : null;
    };
    const id = (block.match(/id:\s*'([^']+)'/) || [])[1] || 'unknown';
    const surfaces = [
      ['surface', pick('surface')],
      ['canvasBg', pick('canvasBg')],
      ['surfaceAlt', pick('surfaceAlt')],
    ].filter(([, hex]) => Boolean(hex));
    const texts = [
      ['ink', pick('ink')],
      ['inkMuted', pick('inkMuted')],
    ].filter(([, hex]) => Boolean(hex));
    for (const [tName, tHex] of texts) {
      for (const [sName, sHex] of surfaces) {
        themeChecked++;
        const ratio = contrastRatio(tHex, sHex);
        if (ratio < MIN_TEXT_CONTRAST) {
          themeFailures.push(
            `主题 ${id}: ${tName} (${tHex}) on ${sName} (${sHex}) = ${ratio.toFixed(2)}:1 < ${MIN_TEXT_CONTRAST}:1`
          );
        }
      }
    }
  }
} catch {
  themeFailures.push('无法解析 src/theme/themes.ts，主题文本对比度校验未执行');
}

// ===== 5. 汇总 =====
if (unmappedText.length > 0 || textFailures.length > 0 || themeFailures.length > 0) {
  console.error('FAIL  文本对比度硬性门禁未通过（阈值 >= ' + MIN_TEXT_CONTRAST + ':1，仅文本）：');
  if (unmappedText.length > 0)
    console.error('  浅色主题未映射的浅色文字类:', unmappedText.join(', '));
  if (textFailures.length > 0)
    console.error('  浅色主题文本对比度不足:\n    ' + textFailures.join('\n    '));
  if (themeFailures.length > 0)
    console.error('  内置主题文本对比度不足:\n    ' + themeFailures.join('\n    '));
  process.exit(1);
}

if (unmappedBg.length > 0) {
  console.log(
    'INFO  以下深底背景类未在浅色主题显式映射（不影响判定，仅供设计参考）: ' +
      unmappedBg.join(', ')
  );
}

console.log(
  `PASS  文本对比度硬性门禁（仅文本，阈值 >= ${MIN_TEXT_CONTRAST}:1）:: ` +
    `浅色主题 ${usedRiskText.size} 项文字类 100% 映射、${lightTextColors.length * LIGHT_SURFACES.length} 组实测全部达标；` +
    `内置主题 ${themeChecked} 组正文/次要文字对比全部达标；最紧一组 ${minTextRatio.toFixed(2)}:1（${minTextSample}）`
);
if (belowRecommended.length > 0) {
  console.log(
    `INFO  低于推荐值 ${RECOMMENDED_TEXT_CONTRAST}:1 但满足硬性 3:1 的文本映射 ${belowRecommended.length} 项（可后续打磨，不阻断构建）`
  );
}
