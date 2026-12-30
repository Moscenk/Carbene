/**
 * Pure Node v1.6.1 architecture regression suite:
 *  - Pure-Rust isomers.rs batch enumeration parity
 *  - WL-hash LRU cache determinism & isomer distinction
 *  - Off-main-thread chemCore worker modules present
 *  - Sidecar core & Vite manualChunks synced to src/data/
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  ensureChemCoreWasm,
  parseSmilesWasmSync,
  computeConditionSelectivityMapWasmSync,
} from '../../src/kernel/chemCoreWasm';
import { createConstitutionalIsomerSession } from '../../src/kernel/constitutionalIsomers';
import { BoundedLruCache, computeMolWlHash } from '../../src/kernel/molHashCache';

async function main() {
  await ensureChemCoreWasm();
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
  const check = (name: string, fn: () => string) => {
    try {
      checks.push({ name, ok: true, detail: fn() });
    } catch (e) {
      checks.push({ name, ok: false, detail: e instanceof Error ? e.message : String(e) });
    }
  };

  check('Pure-Rust isomers.rs batch session (C5H12 / C6H5Br)', () => {
    const c5 = createConstitutionalIsomerSession('C5H12').nextBatch(50);
    if (c5.entries.length !== 3 || !c5.exhausted) {
      throw new Error(`Expected 3 exhausted C5H12 isomers, got ${c5.entries.length}`);
    }
    const br = createConstitutionalIsomerSession('C6H5Br');
    const b1 = br.nextBatch(50);
    if (b1.entries.length < 1 || b1.entries[0].smiles !== 'Brc1ccccc1') {
      throw new Error(`C6H5Br batch1 must lead with bromobenzene, got ${b1.entries[0]?.smiles}`);
    }
    return `C5H12=${c5.entries.length} | C6H5Br top=${b1.entries[0].smiles} batch1=${b1.entries.length}`;
  });

  check('ConditionMapRequest accepts durationsS alias & returns 5x5 matrix', () => {
    const r = computeConditionSelectivityMapWasmSync({
      tempsK: [273, 298, 323, 348, 373],
      durationsS: [60, 600, 3600, 14400, 86400],
      channels: [
        { id: 'a', label: 'A', deltaGDaggerKjMol: 75, deltaGKjMol: -20 },
        { id: 'b', label: 'B', deltaGDaggerKjMol: 88, deltaGKjMol: -60 },
      ],
    });
    if (!r || r.dominantIndices.length !== 5 || r.dominantIndices[0]?.length !== 5) {
      throw new Error(`Invalid condition map matrix: ${JSON.stringify(r)}`);
    }
    return '5x5 matrix OK';
  });

  check('WL hash distinguishes positional isomers & LRU evicts oldest', () => {
    const o = parseSmilesWasmSync('Cc1ccccc1O', 'o-cresol', false);
    const p = parseSmilesWasmSync('Cc1ccc(O)cc1', 'p-cresol', false);
    if (!o || !p) throw new Error('Failed to parse cresols');
    const ho = computeMolWlHash(o);
    const hp = computeMolWlHash(p);
    if (ho === hp) throw new Error(`Positional isomers collided on WL hash: ${ho}`);
    const lru = new BoundedLruCache<number>(16);
    for (let i = 0; i < 20; i++) lru.set(`k${i}`, i);
    if (lru.size !== 16 || lru.get('k0') !== undefined || lru.get('k19') !== 19) {
      throw new Error(`LRU eviction mismatch: size=${lru.size}`);
    }
    return `o=${ho} != p=${hp} | lru_size=${lru.size}`;
  });

  check('v1.6.1 architecture files exist & Vite manualChunks synced', () => {
    const mustExist = [
      'src/workers/chemCore.worker.ts',
      'src/services/chemCoreWorkerClient.ts',
      'src-tauri/src/sidecar_core.rs',
      'scripts/audit-ipc-contracts.mjs',
      'src/editor2d/layout/polymerBrackets.ts',
      'src/editor2d/layout/piNotationLayout.ts',
    ];
    for (const rel of mustExist) {
      if (!fs.existsSync(path.resolve(process.cwd(), rel))) {
        throw new Error(`Missing required architecture module: ${rel}`);
      }
    }
    const viteCfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    if (viteCfg.includes('/src/kernel/substanceEncyclopedia')) {
      throw new Error('vite.config.ts still points to stale /src/kernel/substanceEncyclopedia');
    }
    return `${mustExist.length} modules verified | vite manualChunks synced`;
  });

  let failed = 0;
  console.log('===== SUITE: v161_architecture =====');
  for (const c of checks) {
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} :: ${c.detail}`);
    if (!c.ok) failed++;
  }
  if (failed > 0) process.exit(1);
}

void main();
