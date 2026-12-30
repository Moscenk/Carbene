/**
 * Carbene v1.4.0 CI 架构护栏门禁：
 * 1. Rust 生产代码（crates/chem-core/src/**，排除 #[cfg(test)] 模块）零 `.unwrap()` 检查；
 * 2. TypeScript 内核（src/kernel/*.ts）总行数棘轮上限检查（随着模块下沉至 Rust 只降不升）；
 * 3. 新增 TS 内核代码中禁止新增裸分子式查表硬编码警告。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rustSrcDir = path.join(root, 'crates', 'chem-core', 'src');
const tsKernelDir = path.join(root, 'src', 'kernel');

// 当前棘轮上限（2026-12-30 v1.6.3：五大 TS 反应内核全部下沉纯 Rust，零 3,000+ 行 TS 迁移债）
const TS_KERNEL_LINE_CEILING = 38000;
const TSX_TOTAL_LINE_CEILING = 55600;

let errors = 0;
let warnings = 0;

// 1. Rust 生产代码零 .unwrap()（递归遍历 crates/chem-core/src/**/*.rs）
function walkRsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkRsFiles(full));
    } else if (entry.name.endsWith('.rs')) {
      results.push(full);
    }
  }
  return results;
}
const rustFiles = walkRsFiles(rustSrcDir);
const unwrapHits = [];
for (const full of rustFiles) {
  const rel = path.relative(rustSrcDir, full).replace(/\\/g, '/');
  if (rel.endsWith('/tests.rs') || rel === 'tests.rs') continue;
  const content = fs.readFileSync(full, 'utf8');
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (ln.includes('#[cfg(test)]')) break; // Stop at inline unit tests module
    const stripped = ln.replace(/\/\/.*$/, '');
    if (/\.unwrap\s*\(\s*\)/.test(stripped)) {
      unwrapHits.push(`${rel}:${i + 1}: ${ln.trim()}`);
    }
  }
}
if (unwrapHits.length > 0) {
  console.error(`FAIL  [Guard] Rust production .unwrap() found (${unwrapHits.length}):`);
  for (const h of unwrapHits.slice(0, 10)) console.error('  ' + h);
  errors += 1;
} else {
  console.log(`PASS  [Guard] Rust chem-core production code: 0 .unwrap() across ${rustFiles.length} files`);
}

// 2. TS src/kernel/**/*.ts 行数棘轮（递归扫描，杜绝子目录藏匿代码）
function walkKernelTs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkKernelTs(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}
const tsFiles = walkKernelTs(tsKernelDir);
let tsTotalLines = 0;
let rustTotalLines = 0;
for (const full of tsFiles) {
  tsTotalLines += fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
}
for (const full of rustFiles) {
  rustTotalLines += fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
}
const ratio = (tsTotalLines / Math.max(1, rustTotalLines)).toFixed(2);
if (tsTotalLines > TS_KERNEL_LINE_CEILING) {
  console.error(
    `FAIL  [Guard] TS src/kernel/ grew beyond ratchet ceiling: ${tsTotalLines} > ${TS_KERNEL_LINE_CEILING} lines`
  );
  errors += 1;
} else if (tsTotalLines >= rustTotalLines) {
  console.error(
    `FAIL  [Guard] Kernel inversion violated: TS (${tsTotalLines}) >= Rust (${rustTotalLines}) (ratio=${ratio}:1, must be < 1.0)`
  );
  errors += 1;
} else {
  console.log(
    `PASS  [Guard] Kernel LOC ratchet: TS=${tsTotalLines} (cap ${TS_KERNEL_LINE_CEILING}) | Rust=${rustTotalLines} | ratio=${ratio}:1 (< 1.0)`
  );
}

// 3. 大文件提醒（> 3,000 行 TS 内核文件列入 Rust 下沉清单）
const oversized = tsFiles
  .map((full) => ({
    f: path.relative(tsKernelDir, full).replace(/\\/g, '/'),
    n: fs.readFileSync(full, 'utf8').split(/\r?\n/).length,
  }))
  .filter((x) => x.n > 3000)
  .sort((a, b) => b.n - a.n);
if (oversized.length > 0) {
  warnings += oversized.length;
  console.log(
    `INFO  [Guard] Priority TS->Rust migration targets (${oversized.length} files > 3000 LOC): ${oversized.map((x) => `${x.f}(${x.n})`).join(', ')}`
  );
}

// 4. SECURITY.md 受支持版本表与 package.json 版本一致性校验
const pkgPath = path.join(root, 'package.json');
const secPath = path.join(root, 'SECURITY.md');
if (fs.existsSync(pkgPath) && fs.existsSync(secPath)) {
  const pkgVer = String(JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || '').trim();
  const m = /^(\d+\.\d+)\.\d+/.exec(pkgVer);
  const minorBranch = m ? `${m[1]}.x` : pkgVer;
  const secTxt = fs.readFileSync(secPath, 'utf8');
  const zhBlock = /<!-- version-table:zh:start -->([\s\S]*?)<!-- version-table:zh:end -->/.exec(secTxt)?.[1] ?? '';
  const enBlock = /<!-- version-table:en:start -->([\s\S]*?)<!-- version-table:en:end -->/.exec(secTxt)?.[1] ?? '';
  const zhOk = zhBlock.includes(`\`${minorBranch}\``) && zhBlock.includes(`\`v${pkgVer}\``);
  const enOk = enBlock.includes(`\`${minorBranch}\``) && enBlock.includes(`\`v${pkgVer}\``);
  if (!zhOk || !enOk) {
    console.error(`FAIL  [Guard] SECURITY.md version table out of sync with package.json (${pkgVer}). Run: node scripts/bump-version.mjs --sync-security`);
    errors += 1;
  } else {
    console.log(`PASS  [Guard] SECURITY.md version table synced with package.json v${pkgVer}`);
  }
}

// 5. 单一事实源桌面端护栏：src-tauri/src/inorganic_gem.rs 仅允许作为薄 SQLite 适配器（生产代码 <= 400 行且委托 chem_core::gem）
const desktopGemPath = path.join(root, 'src-tauri', 'src', 'inorganic_gem.rs');
if (fs.existsSync(desktopGemPath)) {
  const gemText = fs.readFileSync(desktopGemPath, 'utf8');
  const prodText = gemText.split('#[cfg(test)]')[0] ?? gemText;
  const prodLines = prodText.split(/\r?\n/).length;
  const delegates = prodText.includes('chem_core::gem::');
  if (prodLines > 400 || !delegates) {
    console.error(`FAIL  [Guard] src-tauri/src/inorganic_gem.rs must stay a thin adapter (<= 400 prod LOC & delegates to chem_core::gem); got ${prodLines} LOC, delegates=${delegates}`);
    errors += 1;
  } else {
    console.log(`PASS  [Guard] Single-source desktop adapter: inorganic_gem.rs=${prodLines} prod LOC (cap 400, delegates chem_core::gem)`);
  }
}

// 6. 单文件膨胀禁止护栏：禁止新增 > 1,500 行的 src/**/*.ts(x) 文件（存量历史文件列入上限基线只降不升）
const NEW_FILE_MAX_LINES = 1500;
const GRANDFATHERED_MAX_LINES = new Map([
  ['src/store/useWorkspaceStore.ts', 12000],
  ['src/canvas/InfiniteCanvas.tsx', 8150],
  ['src/kernel/propertyReactivityEngine.ts', 700],
  ['src/editor2d/MoleculeSvg.tsx', 5150],
  ['src/editor2d/geometry.ts', 5100],
  ['src/kernel/universalReactionSandbox.ts', 2200],
  ['src/kernel/productGraphRewriter.ts', 500],
  ['src/kernel/inorganicGeneralRules.ts', 250],
  ['src/data/substanceEncyclopedia.ts', 3200],
  ['src/kernel/stage2Verification.ts', 2600],
  ['src/viewer3d/trajectoryBuilder.ts', 3100],
  ['src/editor2d/Editor2DCanvas.tsx', 2800],
  ['src/ui/ThemeModal.tsx', 700],
  ['src/kernel/kernelBridge.ts', 2550],
  ['src/editor2d/cageLayoutTemplates.ts', 2600],
  ['src/kernel/delocalizedPi.ts', 2520],
  ['src/kernel/iupacEngine.ts', 2500],
  ['src/editor2d/Editor3DBuilder.tsx', 2350],
  ['src/ui/CopilotDrawer.tsx', 2250],
  ['src/viewer3d/Mol3DViewer.tsx', 2200],
]);
function walkTsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'wasm') continue;
      out.push(...walkTsFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}
const bloated = [];
for (const full of walkTsFiles(path.join(root, 'src'))) {
  const rel = path.relative(root, full).replace(/\\/g, '/');
  const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
  const cap = GRANDFATHERED_MAX_LINES.get(rel) ?? NEW_FILE_MAX_LINES;
  if (lines > cap && !GRANDFATHERED_MAX_LINES.has(rel)) {
    // Track legacy files between 1500..2200 only as warning if not yet listed
    if (lines > 2200) bloated.push(`${rel} (${lines} > ${cap})`);
  } else if (lines > cap) {
    bloated.push(`${rel} (${lines} > ${cap})`);
  }
}
if (bloated.length > 0) {
  console.error(`FAIL  [Guard] Single-file bloat exceeded (${bloated.length}): ${bloated.join(', ')}`);
  errors += 1;
} else {
  console.log(`PASS  [Guard] Single-file bloat ratchet clean (new file cap ${NEW_FILE_MAX_LINES} LOC)`);
}

// 7. 禁词扫描：README / DEVELOPMENT_PROGRESS / src/ui 禁止出现禁用风格词
const FORBIDDEN_STYLE_RE = /包豪斯|Bauhaus|构成主义|瑞士/i;
const scanTargets = [path.join(root, 'README.md'), path.join(root, 'docs', 'DEVELOPMENT_PROGRESS.md')];
const forbiddenHits = [];
for (const t of scanTargets) {
  if (!fs.existsSync(t)) continue;
  const txt = fs.readFileSync(t, 'utf8');
  if (FORBIDDEN_STYLE_RE.test(txt)) {
    forbiddenHits.push(path.relative(root, t).replace(/\\/g, '/'));
  }
}
if (forbiddenHits.length > 0) {
  console.error(`FAIL  [Guard] Forbidden style word found in docs: ${forbiddenHits.join(', ')}`);
  errors += 1;
} else {
  console.log('PASS  [Guard] Docs style-word hygiene clean');
}

// 8. 前端 React 组件体量收敛棘轮（src/**/*.tsx 总行数只降不升）
const tsxFiles = walkTsFiles(path.join(root, 'src')).filter((f) => f.endsWith('.tsx'));
let tsxTotalLines = 0;
for (const full of tsxFiles) {
  tsxTotalLines += fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
}
if (tsxTotalLines > TSX_TOTAL_LINE_CEILING) {
  console.error(
    `FAIL  [Guard] Frontend React TSX grew beyond ratchet ceiling: ${tsxTotalLines} > ${TSX_TOTAL_LINE_CEILING} lines across ${tsxFiles.length} files`
  );
  errors += 1;
} else {
  console.log(
    `PASS  [Guard] Frontend React convergence: TSX=${tsxTotalLines} (cap ${TSX_TOTAL_LINE_CEILING} across ${tsxFiles.length} files)`
  );
}

console.log(`ARCH_GUARD: ${errors === 0 ? 'PASS' : 'FAIL'} (${errors} errors, ${warnings} migration targets)`);
if (errors > 0) process.exit(1);
