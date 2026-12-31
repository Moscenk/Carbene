import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { ensureChemCoreWasm, parseSmilesWasmSync } from '../src/kernel/chemCoreWasm';
import { computeSummary } from '../src/kernel/localKernel';
import { deduceUniverseSandboxReaction } from '../src/kernel/universalReactionSandbox';
import type { CanvasNode } from '../src/kernel/types';

interface SampledRxn {
  source: string;
  lineNo: number;
  rxnSmiles: string;
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stripAtomMaps(smi: string): string {
  return smi.replace(/:(\d+)\]/g, ']').trim();
}

function extractRxnSmiles(line: string): string | null {
  const m = line.match(/([A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]*>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+)/);
  return m ? m[1] : null;
}

function collectDatasetFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (d: string) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(csv|tsv|txt|smi)$/i.test(ent.name) && !ent.name.endsWith('.part')) out.push(full);
    }
  };
  walk(dir);
  return out;
}

async function reservoirSample(files: string[], targetCount: number, rng: () => number): Promise<SampledRxn[]> {
  const reservoir: SampledRxn[] = [];
  let seen = 0;
  for (const file of files) {
    const rel = path.basename(file);
    const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
    let lineNo = 0;
    for await (const line of rl) {
      lineNo += 1;
      if (lineNo === 1 && /reactions|smiles|rxn/i.test(line) && !line.includes('>')) continue;
      const rxn = extractRxnSmiles(line);
      if (!rxn) continue;
      seen += 1;
      if (reservoir.length < targetCount) {
        reservoir.push({ source: rel, lineNo, rxnSmiles: rxn });
      } else {
        const j = Math.floor(rng() * seen);
        if (j < targetCount) {
          reservoir[j] = { source: rel, lineNo, rxnSmiles: rxn };
        }
      }
    }
  }
  return reservoir;
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag: string, def: string) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : def;
  };
  const dataDir = path.resolve(getArg('--dir', 'D:/Carbene/datasets'));
  const count = Math.max(10, parseInt(getArg('--count', '1000'), 10) || 1000);
  const seedRaw = getArg('--seed', 'auto');
  const seed = seedRaw === 'auto' ? crypto.randomBytes(4).readUInt32BE(0) : (parseInt(seedRaw, 10) || 42);
  const rng = makeRng(seed);

  const files = collectDatasetFiles(dataDir);
  if (files.length === 0) {
    console.error(`No .csv/.tsv/.txt/.smi dataset files found in ${dataDir}. Run download-open-datasets.mjs first.`);
    process.exit(1);
  }

  console.log(`=== Carbene Dynamic Random-${count} Open-Dataset Benchmark ===`);
  console.log(`DataDir: ${dataDir} (${files.length} files) | Seed: ${seed} (mode=${seedRaw})`);

  const sampled = await reservoirSample(files, count, rng);
  console.log(`Sampled ${sampled.length} reactions dynamically (seed=${seed}). Initializing WASM...`);
  await ensureChemCoreWasm();

  let evaluated = 0;
  let skippedParse = 0;
  let matched = 0;
  let exactProductHit = 0;
  let thermoValid = 0;
  const bySource: Record<string, { total: number; matched: number; hit: number }> = {};
  const sampleMisses: Array<{ source: string; lineNo: number; rxn: string; got: string }> = [];

  for (let i = 0; i < sampled.length; i++) {
    const item = sampled[i];
    const parts = item.rxnSmiles.split('>');
    if (parts.length !== 3) {
      skippedParse += 1;
      continue;
    }
    const reactantSmis = [...parts[0].split('.'), ...parts[1].split('.')]
      .map(stripAtomMaps)
      .filter((s) => s.length > 0)
      .slice(0, 6);
    const prodSmis = parts[2].split('.').map(stripAtomMaps).filter((s) => s.length > 0);
    if (reactantSmis.length === 0 || prodSmis.length === 0) {
      skippedParse += 1;
      continue;
    }

    const nodes: CanvasNode[] = [];
    let parseFailed = false;
    for (let k = 0; k < reactantSmis.length; k++) {
      const g = parseSmilesWasmSync(reactantSmis[k], `r-${i}-${k}`, true);
      if (!g || g.atoms.length === 0) {
        parseFailed = true;
        break;
      }
      nodes.push({ id: `r-${i}-${k}`, title: reactantSmis[k].slice(0, 24), x: k * 180, y: 0, graph: g });
    }
    const expectedFormulas = new Set<string>();
    for (let k = 0; k < prodSmis.length; k++) {
      const pg = parseSmilesWasmSync(prodSmis[k], `p-${i}-${k}`, true);
      if (pg && pg.atoms.length > 0) expectedFormulas.add(computeSummary(pg).formula);
    }
    if (parseFailed || expectedFormulas.size === 0) {
      skippedParse += 1;
      continue;
    }

    evaluated += 1;
    const bucket = (bySource[item.source] ??= { total: 0, matched: 0, hit: 0 });
    bucket.total += 1;

    try {
      const res = deduceUniverseSandboxReaction(nodes, { tempK: 298.15, pressureBar: 1, solvent: 'neat' });
      if (res.matched) {
        matched += 1;
        bucket.matched += 1;
        if (typeof res.deltaGKjMol === 'number' && Number.isFinite(res.deltaGKjMol)) thermoValid += 1;
        const gotFormulas = res.newNodes.map((n) => computeSummary(n.graph).formula);
        const hit = gotFormulas.some((f) => expectedFormulas.has(f));
        if (hit) {
          exactProductHit += 1;
          bucket.hit += 1;
        } else if (sampleMisses.length < 15) {
          sampleMisses.push({ source: item.source, lineNo: item.lineNo, rxn: item.rxnSmiles.slice(0, 120), got: `${res.title} => [${gotFormulas.join(', ')}]` });
        }
      } else if (sampleMisses.length < 15) {
        sampleMisses.push({ source: item.source, lineNo: item.lineNo, rxn: item.rxnSmiles.slice(0, 120), got: 'UNMATCHED' });
      }
    } catch (err) {
      if (sampleMisses.length < 15) {
        sampleMisses.push({ source: item.source, lineNo: item.lineNo, rxn: item.rxnSmiles.slice(0, 120), got: `ERR: ${err instanceof Error ? err.message : String(err)}` });
      }
    }
  }

  console.log('\n=== SUMMARY ===');
  console.log(`Seed: ${seed} | Sampled: ${sampled.length} | Evaluated: ${evaluated} | ParseSkipped: ${skippedParse}`);
  console.log(`Rule Matched: ${matched}/${evaluated} (${evaluated ? ((matched / evaluated) * 100).toFixed(1) : '0.0'}%)`);
  console.log(`Product Formula Hit: ${exactProductHit}/${evaluated} (${evaluated ? ((exactProductHit / evaluated) * 100).toFixed(1) : '0.0'}%)`);
  console.log(`Valid ΔG on Matched: ${thermoValid}/${matched}`);
  console.log('\nBy Source:');
  for (const [src, st] of Object.entries(bySource)) {
    console.log(`  - ${src}: eval=${st.total}, matched=${st.matched}, prodHit=${st.hit} (${st.total ? ((st.hit / st.total) * 100).toFixed(1) : '0.0'}%)`);
  }
  if (sampleMisses.length > 0) {
    console.log('\nSample Misses (first 15):');
    for (const m of sampleMisses) {
      console.log(`  [${m.source}:${m.lineNo}] ${m.rxn} -> ${m.got}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
