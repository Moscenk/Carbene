#!/usr/bin/env node
/**
 * Rust <-> TS IPC & WASM contract audit gate:
 * Ensures every `#[wasm_bindgen]` export in `crates/chem-core-wasm/src/lib.rs`
 * is present in the generated `.d.ts` bindings and every `invoke('...')` target
 * in `src/kernel/` matches a registered Tauri command in `src-tauri/src/lib.rs`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;

// 1. Check WASM exports in Rust vs generated chem_core_wasm.d.ts
const wasmRs = fs.readFileSync(path.join(root, 'crates/chem-core-wasm/src/lib.rs'), 'utf8');
const wasmDts = fs.readFileSync(path.join(root, 'src/wasm/chem_core_wasm/chem_core_wasm.d.ts'), 'utf8');
const rustExports = [...wasmRs.matchAll(/#\[wasm_bindgen\]\s*pub\s+fn\s+([a-zA-Z0-9_]+)/g)].map((m) => m[1]);
const missingWasm = rustExports.filter((fn) => !wasmDts.includes(`export function ${fn}(`));
if (missingWasm.length > 0) {
  console.error(`FAIL  [IPC] WASM exports missing from .d.ts (${missingWasm.length}): ${missingWasm.join(', ')}`);
  errors += 1;
} else {
  console.log(`PASS  [IPC] WASM bindings synced: ${rustExports.length} exports match chem_core_wasm.d.ts`);
}

// 2. Check chemCoreWasm.ts parseSmilesWasmSync unwraps AnalyzeResponse.graph
const bridgeSrc = fs.readFileSync(path.join(root, 'src/kernel/chemCoreWasm.ts'), 'utf8');
if (!bridgeSrc.includes("'graph' in parsed")) {
  console.error('FAIL  [IPC] parseSmilesWasmSync must unwrap AnalyzeResponse.graph');
  errors += 1;
} else {
  console.log('PASS  [IPC] parseSmilesWasmSync unwraps AnalyzeResponse.graph');
}

// 3. Check Tauri invoke() names against registered commands in src-tauri/src/lib.rs
const tauriLib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
const handlerBlock = /generate_handler!\s*\[([\s\S]*?)\]/.exec(tauriLib)?.[1] ?? '';
const registered = new Set(
  [...handlerBlock.matchAll(/([a-zA-Z0-9_]+)\s*,/g)].map((m) => m[1])
);
const kernelBridgeDir = path.join(root, 'src/kernel');
const tsFiles = fs
  .readdirSync(kernelBridgeDir, { recursive: true })
  .filter((f) => typeof f === 'string' && f.endsWith('.ts'));
const invoked = new Set();
for (const rel of tsFiles) {
  const txt = fs.readFileSync(path.join(kernelBridgeDir, rel), 'utf8');
  for (const m of txt.matchAll(/invoke(?:<[^>]+>)?\(\s*['"]([a-zA-Z0-9_]+)['"]/g)) {
    invoked.add(m[1]);
  }
}
const missingTauri = [...invoked].filter((cmd) => !registered.has(cmd));
if (missingTauri.length > 0) {
  console.error(`FAIL  [IPC] Tauri invoke() missing in generate_handler!: ${missingTauri.join(', ')}`);
  errors += 1;
} else {
  console.log(`PASS  [IPC] Tauri commands verified: ${invoked.size} invoked / ${registered.size} registered`);
}

console.log(`IPC_CONTRACT: ${errors === 0 ? 'PASS' : 'FAIL'} (${errors} errors)`);
if (errors > 0) process.exit(1);
