/**
 * 全站 Tailwind 硬编码彩色类 → 自定义配色语义令牌（cb-*）自动迁移脚本
 *
 * 映射规则（严格 100% 绑定 src/theme/themes.ts 的自定义配色 CSS 变量）：
 *  - sky / blue / cyan             → accent   (--cb-accent)
 *  - emerald / green / teal        → success  (--cb-sem-thermo)
 *  - amber / yellow / orange       → warn     (--cb-sem-macro)
 *  - rose / red                    → danger   (--cb-sem-danger)
 *  - violet / indigo / purple / fuchsia → kinetics (--cb-sem-kinetics)
 *
 * 保留例外（物理/化学真实色板）：
 *  - CarbeneLogo.tsx (纯红 #FF0000 标志)
 *  - ThemeModal.tsx 的预设主题色块预览（使用 inline style）
 *  - fixed inset-0 bg-sky-950/75 等全屏模态半透明遮罩层
 *  - CPK 元素色 / 波谱色 / 溶液显色 / CFT 颜色的 inline hex 常量
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');

const SKIP_FILES = new Set([
  'src/ui/CarbeneLogo.tsx',
]);

function walkTsx(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walkTsx(full, out);
    else if (name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const FAMILY = {
  sky: 'accent',
  blue: 'accent',
  cyan: 'accent',
  emerald: 'success',
  green: 'success',
  teal: 'success',
  amber: 'warn',
  yellow: 'warn',
  orange: 'warn',
  rose: 'danger',
  red: 'danger',
  violet: 'kinetics',
  indigo: 'kinetics',
  purple: 'kinetics',
  fuchsia: 'kinetics',
};

const HUE_RE = '(sky|blue|cyan|emerald|green|teal|amber|yellow|orange|rose|red|violet|indigo|purple|fuchsia)';

function migrateClassString(content) {
  let changes = 0;

  // 1) 保留全屏遮罩 bg-sky-950/75 (若与 fixed inset-0 同行)
  const sentinel = '__CB_MODAL_BACKDROP_SKY__';
  content = content.replace(/(fixed\s+inset-0[^\n"']*?)bg-sky-950\/75/g, `$1${sentinel}`);

  // 2) hover:bg-<hue>-<shade>/<op>
  content = content.replace(
    new RegExp(`\\bhover:bg-${HUE_RE}-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\\/\\d+)?\\b`, 'g'),
    (_m, hue) => {
      changes++;
      return `hover:cb-bg-${FAMILY[hue]}-soft-hover`;
    }
  );

  // 3) bg-<hue>-<shade>/<op> (translucent tint)
  content = content.replace(
    new RegExp(`\\bbg-${HUE_RE}-(?:50|100|200|300|400|500|600|700|800|900|950)\\/\\d+\\b`, 'g'),
    (_m, hue) => {
      changes++;
      return `cb-bg-${FAMILY[hue]}-soft`;
    }
  );

  // 4) solid bg-<hue>-<shade> (500/600/700/800/900/950/400/300)
  content = content.replace(
    new RegExp(`\\bbg-${HUE_RE}-(400|500|600|700|800|900|950)\\b`, 'g'),
    (_m, hue, shade) => {
      changes++;
      const s = Number(shade);
      if (s >= 800) return `cb-bg-${FAMILY[hue]}-soft`;
      return `cb-bg-${FAMILY[hue]}-solid`;
    }
  );

  // 5) hover:text-<hue>-<shade>(/<op>)?
  content = content.replace(
    new RegExp(`\\bhover:text-${HUE_RE}-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\\/\\d+)?\\b`, 'g'),
    (_m, hue) => {
      changes++;
      return `hover:cb-text-${FAMILY[hue]}`;
    }
  );

  // 6) text-<hue>-<shade>(/<op>)?
  content = content.replace(
    new RegExp(`\\btext-${HUE_RE}-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\\/\\d+)?\\b`, 'g'),
    (_m, hue) => {
      changes++;
      return `cb-text-${FAMILY[hue]}`;
    }
  );

  // 7) focus:border-<hue>-<shade>(/<op>)?
  content = content.replace(
    new RegExp(`\\bfocus:border-${HUE_RE}-(?:200|300|400|500|600|700|800|900)(?:\\/\\d+)?\\b`, 'g'),
    () => {
      changes++;
      return 'focus:cb-border-accent';
    }
  );

  // 8) hover:border-<hue>-<shade>(/<op>)?
  content = content.replace(
    new RegExp(`\\bhover:border-${HUE_RE}-(?:200|300|400|500|600|700|800|900)(?:\\/\\d+)?\\b`, 'g'),
    (_m, hue) => {
      changes++;
      return `hover:cb-border-${FAMILY[hue]}-soft`;
    }
  );

  // 9) border-<hue>-<shade>(/<op>)?
  content = content.replace(
    new RegExp(`\\bborder-${HUE_RE}-(?:200|300|400|500|600|700|800|900)(?:\\/\\d+)?\\b`, 'g'),
    (_m, hue) => {
      changes++;
      return `cb-border-${FAMILY[hue]}-soft`;
    }
  );

  // 10) accent-<hue>-<shade>
  content = content.replace(
    new RegExp(`\\baccent-${HUE_RE}-(?:300|400|500|600|700)\\b`, 'g'),
    (_m, hue) => {
      changes++;
      return `cb-accent-${FAMILY[hue]}`;
    }
  );

  // 11) ring-<hue>-<shade>(/<op>)?
  content = content.replace(
    new RegExp(`\\bring-${HUE_RE}-(?:300|400|500|600|700)(?:\\/\\d+)?\\b`, 'g'),
    () => {
      changes++;
      return 'cb-ring-accent';
    }
  );

  // Restore modal backdrop
  content = content.replaceAll(sentinel, 'bg-sky-950/75');

  return { content, changes };
}

const files = walkTsx(srcDir);
let totalFilesChanged = 0;
let totalReplacements = 0;

for (const file of files) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  if (SKIP_FILES.has(rel)) continue;
  const orig = fs.readFileSync(file, 'utf8');
  const { content, changes } = migrateClassString(orig);
  if (changes > 0 && content !== orig) {
    fs.writeFileSync(file, content, 'utf8');
    totalFilesChanged++;
    totalReplacements += changes;
    console.log(`  ${rel}: ${changes} replacements`);
  }
}

console.log(`Done. Migrated ${totalReplacements} chromatic Tailwind classes across ${totalFilesChanged} files.`);
