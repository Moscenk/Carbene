/**
 * Unified delegate wrapper: invokes the single 120.00s 24-scene promo engine
 * (`render_promo.mjs`) for portrait (9:16) and English (16:9) variants so all
 * three videos ALWAYS share identical content, pacing, and anti-overflow layout.
 *
 * Usage:
 *   node scripts/promo_video/render_portrait_and_en.mjs
 *   node scripts/promo_video/render_portrait_and_en.mjs --portrait
 *   node scripts/promo_video/render_portrait_and_en.mjs --en
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const renderScript = path.join(scriptDir, 'render_promo.mjs');
const onlyPortrait = process.argv.includes('--portrait');
const onlyEn = process.argv.includes('--en');
const extraArgs = process.argv.slice(2).filter((a) => a !== '--portrait' && a !== '--en');

const variants = onlyPortrait ? ['portrait'] : onlyEn ? ['en'] : ['portrait', 'en'];
for (const v of variants) {
  console.log(`\n=== Running unified 120s promo engine: --variant=${v} ===`);
  const res = spawnSync(process.execPath, [renderScript, `--variant=${v}`, ...extraArgs], {
    stdio: 'inherit',
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
}
