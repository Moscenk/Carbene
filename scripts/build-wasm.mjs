import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'src', 'wasm', 'chem_core_wasm');
const wasmPath = path.join(
  root,
  'target',
  'wasm32-unknown-unknown',
  'release',
  'chem_core_wasm.wasm'
);

mkdirSync(outDir, { recursive: true });

console.log('[build-wasm] Compiling crates/chem-core-wasm (wasm32-unknown-unknown --release)...');
execFileSync(
  'cargo',
  ['build', '-p', 'chem-core-wasm', '--target', 'wasm32-unknown-unknown', '--release'],
  { cwd: root, stdio: 'inherit' }
);

console.log('[build-wasm] Generating JS/TS bindings via wasm-bindgen...');
execFileSync(
  'wasm-bindgen',
  [wasmPath, '--out-dir', outDir, '--target', 'web'],
  { cwd: root, stdio: 'inherit' }
);

// Optional size optimization pass via wasm-opt -Oz when installed on PATH
const bgWasm = path.join(outDir, 'chem_core_wasm_bg.wasm');
const beforeBytes = statSync(bgWasm).size;
try {
  execFileSync('wasm-opt', ['-Oz', '--enable-bulk-memory', '--enable-sign-ext', '-o', bgWasm, bgWasm], {
    cwd: root,
    stdio: 'ignore',
  });
  const afterBytes = statSync(bgWasm).size;
  console.log(
    `[build-wasm] wasm-opt -Oz: ${(beforeBytes / 1024).toFixed(1)} KB -> ${(afterBytes / 1024).toFixed(1)} KB`
  );
} catch {
  console.log(`[build-wasm] wasm-opt not installed; output size ${(beforeBytes / 1024).toFixed(1)} KB`);
}

console.log(`[build-wasm] Done -> ${outDir}`);
