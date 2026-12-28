import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testEntry = path.join(root, 'tests', 'kernel.test.ts');
const tmpDir = path.join(root, '.tmp-test');
const bundleOut = path.join(tmpDir, 'kernel.test.cjs');

function findEsbuildBin() {
  const isWin = process.platform === 'win32';
  const binName = isWin ? 'esbuild.exe' : 'esbuild';
  const pnpmDir = path.join(root, 'node_modules', '.pnpm');
  if (existsSync(pnpmDir)) {
    for (const dir of readdirSync(pnpmDir)) {
      if (!dir.startsWith('@esbuild+')) continue;
      const pkgScope = path.join(pnpmDir, dir, 'node_modules', '@esbuild');
      if (!existsSync(pkgScope)) continue;
      for (const sub of readdirSync(pkgScope)) {
        const direct = path.join(pkgScope, sub, binName);
        if (existsSync(direct)) return direct;
        const binSub = path.join(pkgScope, sub, 'bin', binName);
        if (existsSync(binSub)) return binSub;
      }
    }
  }
  return path.join(root, 'node_modules', '.bin', isWin ? 'esbuild.cmd' : 'esbuild');
}

mkdirSync(tmpDir, { recursive: true });
try {
  const esbuildBin = findEsbuildBin();
  execFileSync(
    esbuildBin,
    ['tests/kernel.test.ts', '--bundle', '--platform=node', '--outfile=.tmp-test/kernel.test.cjs'],
    { cwd: root, stdio: 'inherit' }
  );
  execFileSync(process.execPath, [bundleOut], { cwd: root, stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(root, 'scripts', 'check-theme-contrast.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
  // 知识库数据质量门禁：CAS 校验位、分子式/分子量一致性、占位符文案、重复项
  execFileSync(process.execPath, [path.join(root, 'scripts', 'validate-kb.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
  // v1.4.0 架构护栏门禁：Rust 生产代码零 .unwrap() + TS 内核行数棘轮
  execFileSync(process.execPath, [path.join(root, 'scripts', 'audit-architecture-guards.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
