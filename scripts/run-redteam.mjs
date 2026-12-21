import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(root, '.tmp-redteam');
const bundleOut = path.join(tmpDir, 'redteam-audit.mjs');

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
      'scripts/redteam-audit.ts',
      '--bundle',
      '--platform=node',
      '--format=esm',
      '--external:onnxruntime-web',
      '--external:onnxruntime-web/*',
      '--banner:js=import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
      '--outfile=.tmp-redteam/redteam-audit.mjs',
    ],
    { cwd: root, stdio: 'inherit' }
  );
  execFileSync(process.execPath, [bundleOut], { cwd: root, stdio: 'inherit' });
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
