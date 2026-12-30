import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(root, '.tmp-audit-random100');
const bundleOut = path.join(tmpDir, 'audit-random-100-table.cjs');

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
    [
      'scripts/audit-random-100-table.ts',
      '--bundle',
      '--platform=node',
      '--outfile=.tmp-audit-random100/audit-random-100-table.cjs',
    ],
    { cwd: root, stdio: 'inherit' }
  );
  execFileSync(process.execPath, [bundleOut, ...process.argv.slice(2)], {
    cwd: root,
    stdio: 'inherit',
  });
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
