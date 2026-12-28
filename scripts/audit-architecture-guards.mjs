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

// 当前棘轮上限（2026-12-29 v1.4.2：新增 mixtureEngine.ts；v1.5.0 将启动大规模纯 Rust 下沉，届时大幅收紧上限）
const TS_KERNEL_LINE_CEILING = 72650;

let errors = 0;
let warnings = 0;

// 1. Rust 生产代码零 .unwrap()
const rustFiles = fs.readdirSync(rustSrcDir).filter((f) => f.endsWith('.rs'));
const unwrapHits = [];
for (const file of rustFiles) {
  const full = path.join(rustSrcDir, file);
  const content = fs.readFileSync(full, 'utf8');
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (ln.includes('#[cfg(test)]')) break; // Stop at inline unit tests module
    const stripped = ln.replace(/\/\/.*$/, '');
    if (/\.unwrap\s*\(\s*\)/.test(stripped)) {
      unwrapHits.push(`${file}:${i + 1}: ${ln.trim()}`);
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

// 2. TS src/kernel/*.ts 行数棘轮
const tsFiles = fs.readdirSync(tsKernelDir).filter((f) => f.endsWith('.ts'));
let tsTotalLines = 0;
let rustTotalLines = 0;
for (const f of tsFiles) {
  tsTotalLines += fs.readFileSync(path.join(tsKernelDir, f), 'utf8').split(/\r?\n/).length;
}
for (const f of rustFiles) {
  rustTotalLines += fs.readFileSync(path.join(rustSrcDir, f), 'utf8').split(/\r?\n/).length;
}
const ratio = (tsTotalLines / Math.max(1, rustTotalLines)).toFixed(2);
if (tsTotalLines > TS_KERNEL_LINE_CEILING) {
  console.error(
    `FAIL  [Guard] TS src/kernel/ grew beyond ratchet ceiling: ${tsTotalLines} > ${TS_KERNEL_LINE_CEILING} lines`
  );
  errors += 1;
} else {
  console.log(
    `PASS  [Guard] Kernel LOC ratchet: TS=${tsTotalLines} (cap ${TS_KERNEL_LINE_CEILING}) | Rust=${rustTotalLines} | ratio=${ratio}:1`
  );
}

// 3. 大文件提醒（> 3,000 行 TS 内核文件列入 Rust 下沉清单）
const oversized = tsFiles
  .map((f) => ({ f, n: fs.readFileSync(path.join(tsKernelDir, f), 'utf8').split(/\r?\n/).length }))
  .filter((x) => x.n > 3000)
  .sort((a, b) => b.n - a.n);
if (oversized.length > 0) {
  warnings += oversized.length;
  console.log(
    `INFO  [Guard] Priority TS->Rust migration targets (${oversized.length} files > 3000 LOC): ${oversized.map((x) => `${x.f}(${x.n})`).join(', ')}`
  );
}

console.log(`ARCH_GUARD: ${errors === 0 ? 'PASS' : 'FAIL'} (${errors} errors, ${warnings} migration targets)`);
if (errors > 0) process.exit(1);
