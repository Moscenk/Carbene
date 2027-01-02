import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { ensureChemCoreWasm, parseSmilesWasmSync, canonicalTopologyHashWasmSync } from '../src/kernel/chemCoreWasm';
import { computeSummary } from '../src/kernel/localKernel';
import { recommendOptimalSolvent } from '../src/kernel/propertyReactivityEngine';
import { deduceUniverseSandboxReaction } from '../src/kernel/universalReactionSandbox';
import type { CanvasNode, ChemGraph } from '../src/kernel/types';

interface SampledRxn {
  source: string;
  lineNo: number;
  rxnSmiles: string;
  reactantCount: number;
  rxnClass?: string;
  rxnName?: string;
  refSolvent?: string;
}

interface AuditRow {
  idx: number;
  source: string;
  lineNo: number;
  rxnClass: string;
  reactantCount: number;
  reactants: string;
  expectedProducts: string;
  expectedFormulas: string;
  predictedProducts: string;
  predictedFormulas: string;
  mechanism: string;
  deltaG: number | null;
  deltaGDagger: number | null;
  solventRec: string;
  confidenceTier: string;
  matched: boolean;
  formulaHit: boolean;
  exactSmilesHit: boolean;
  conserved: boolean;
  thermoOk: boolean;
  mechanismOk: boolean;
  solventOk: boolean;
  render2dOk: boolean;
  latencyMs: number;
  failureTags: string[];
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
  const m = line.match(
    /([A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]*>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+)/
  );
  return m ? m[1] : null;
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function countElements(graphs: ChemGraph[]): { counts: Map<string, number>; charge: number } {
  const counts = new Map<string, number>();
  let charge = 0;
  for (const g of graphs) {
    for (const a of g.atoms) {
      charge += a.formal_charge || 0;
      const key = String(a.atomic_num);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (a.implicit_h > 0) {
        counts.set('1', (counts.get('1') ?? 0) + a.implicit_h);
      }
    }
  }
  return { counts, charge };
}

function isSubatomicOrBadAtom(g: ChemGraph): boolean {
  return g.atoms.some((a) => !Number.isFinite(a.pos_2d[0]) || !Number.isFinite(a.pos_2d[1]));
}

function check2dRenderSanity(g: ChemGraph): { ok: boolean; issue?: string } {
  if (!g || g.atoms.length === 0) return { ok: false, issue: 'empty_graph' };
  if (isSubatomicOrBadAtom(g)) return { ok: false, issue: 'nan_coords' };
  const amap = new Map(g.atoms.map((a) => [a.id, a]));
  let collapsed = 0;
  for (const b of g.bonds) {
    const u = amap.get(b.from);
    const v = amap.get(b.to);
    if (!u || !v) return { ok: false, issue: 'dangling_bond' };
    if (g.atoms.length > 1) {
      const dist = Math.hypot(v.pos_2d[0] - u.pos_2d[0], v.pos_2d[1] - u.pos_2d[1]);
      if (dist < 1e-3) collapsed += 1;
    }
  }
  if (collapsed > 0) return { ok: false, issue: `collapsed_bonds:${collapsed}` };
  const sum = computeSummary(g);
  if (!sum.formula || !Number.isFinite(sum.mol_weight)) {
    return { ok: false, issue: 'bad_summary' };
  }
  return { ok: true };
}

function checkSolventSanity(nodes: CanvasNode[], recSolvent: string, avoidSolvents: string[]): { ok: boolean; issue?: string } {
  const hasChargedIon = nodes.some((n) => n.graph.atoms.reduce((acc, a) => acc + (a.formal_charge || 0), 0) !== 0);
  if (hasChargedIon && (recSolvent === 'toluene' || recSolvent === 'hexane' || recSolvent === 'ccl4')) {
    return { ok: false, issue: `nonpolar_solvent_for_ion:${recSolvent}` };
  }
  if (avoidSolvents.includes(recSolvent)) {
    return { ok: false, issue: `recommended_in_avoid:${recSolvent}` };
  }
  const hasAzide = nodes.some((n) => n.graph.atoms.some((a) => a.atomic_num === 7 && a.formal_charge > 0));
  if (hasAzide && recSolvent === 'dcm') {
    const likelyAzide = nodes.some((n) => n.title.includes('[N-]=[N+]') || n.title.includes('N=[N+]=[N-]'));
    if (likelyAzide) return { ok: false, issue: 'dcm_for_azide' };
  }
  return { ok: true };
}

async function stratifiedSample(
  dataDir: string,
  datasetKeys: string[],
  targetTotal: number,
  rng: () => number
): Promise<SampledRxn[]> {
  const mapFiles: Record<string, string> = {
    '50k': 'USPTO_50K.csv',
    mit: 'USPTO_MIT.csv',
    stereo: 'USPTO_STEREO.csv',
    full: 'USPTO_FULL.csv',
  };
  const activeFiles = datasetKeys
    .map((k) => ({ key: k, file: path.join(dataDir, mapFiles[k] || k) }))
    .filter((x) => fs.existsSync(x.file));
  if (activeFiles.length === 0) {
    throw new Error(`No USPTO dataset files found in ${dataDir} for keys: ${datasetKeys.join(',')}`);
  }
  const perFile = Math.max(1, Math.ceil(targetTotal / activeFiles.length));
  const all: SampledRxn[] = [];

  for (const { file } of activeFiles) {
    const rel = path.basename(file);
    const reservoir: SampledRxn[] = [];
    let seen = 0;
    const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
    let lineNo = 0;
    // Cap scan lines for huge 250MB USPTO_FULL so Wave-1 completes in seconds while still sampling broadly
    const maxScanLines = rel.includes('FULL') ? 60000 : rel.includes('STEREO') ? 45000 : 100000;
    for await (const line of rl) {
      lineNo += 1;
      if (lineNo > maxScanLines) break;
      if (lineNo === 1 && /reactions|smiles|rxn/i.test(line) && !line.includes('>')) continue;
      const rxn = extractRxnSmiles(line);
      if (!rxn) continue;
      const parts = rxn.split('>');
      if (parts.length !== 3) continue;
      const rCount = [...parts[0].split('.'), ...parts[1].split('.')].map((s) => s.trim()).filter(Boolean).length;
      if (rCount === 0 || rCount > 8) continue;
      seen += 1;
      if (reservoir.length < perFile) {
        reservoir.push({ source: rel, lineNo, rxnSmiles: rxn, reactantCount: rCount });
      } else {
        const j = Math.floor(rng() * seen);
        if (j < perFile) {
          reservoir[j] = { source: rel, lineNo, rxnSmiles: rxn, reactantCount: rCount };
        }
      }
    }
    rl.close();
    all.push(...reservoir);
  }
  return all.slice(0, targetTotal);
}

function safeCanonSmiles(g: ChemGraph): string {
  try {
    const raw = canonicalTopologyHashWasmSync(g) || '';
    if (!raw) return '';
    return raw.length > 64 ? crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16) : raw;
  } catch {
    return '';
  }
}

async function loadJsonlSamples(jsonlPath: string): Promise<SampledRxn[]> {
  const out: SampledRxn[] = [];
  const rl = readline.createInterface({ input: fs.createReadStream(jsonlPath, 'utf8'), crlfDelay: Infinity });
  let ln = 0;
  for await (const line of rl) {
    ln += 1;
    const t = line.trim();
    if (!t) continue;
    try {
      const obj = JSON.parse(t) as { source?: string; lineNo?: number; rxnSmiles?: string; rxnClass?: string; rxnName?: string; refSolvent?: string };
      if (!obj.rxnSmiles) continue;
      const parts = obj.rxnSmiles.split('>');
      if (parts.length !== 3) continue;
      const rCount = [...parts[0].split('.'), ...parts[1].split('.')].map((s) => s.trim()).filter(Boolean).length;
      out.push({ source: obj.source || path.basename(jsonlPath), lineNo: obj.lineNo ?? ln, rxnSmiles: obj.rxnSmiles, reactantCount: rCount, rxnClass: obj.rxnClass, rxnName: obj.rxnName, refSolvent: obj.refSolvent });
    } catch {
      // skip invalid JSONL line
    }
  }
  rl.close();
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag: string, def: string) => {
    const exact = args.find((a) => a.startsWith(`${flag}=`));
    if (exact) return exact.slice(flag.length + 1);
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : def;
  };
  const dataDir = path.resolve(getArg('--dir', 'D:/Carbene/datasets/uspto'));
  const count = Math.max(10, parseInt(getArg('--count', '200'), 10) || 200);
  const seedRaw = getArg('--seed', '20270101');
  const seed = seedRaw === 'auto' ? crypto.randomBytes(4).readUInt32BE(0) : parseInt(seedRaw, 10) || 20270101;
  const datasetKeys = getArg('--datasets', '50k,mit,stereo,full')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const jsonlPath = getArg('--jsonl', '');
  const outMd = path.resolve(getArg('--out', 'docs/audits/uspto_wave1_audit.md'));
  const outCsv = outMd.replace(/\.md$/i, '.csv');

  console.log(`=== Carbene Multi-Dataset Full-Stack Audit ===`);
  const tStart = Date.now();
  let sampled: SampledRxn[];
  if (jsonlPath) {
    const absJsonl = path.resolve(jsonlPath);
    console.log(`JSONL: ${absJsonl} | Seed: ${seed}`);
    sampled = await loadJsonlSamples(absJsonl);
  } else {
    console.log(`Datasets: ${datasetKeys.join(', ')} | Target: ${count} | Seed: ${seed}`);
    const rng = makeRng(seed);
    sampled = await stratifiedSample(dataDir, datasetKeys, count, rng);
  }
  console.log(`Sampled ${sampled.length} reactions. Initializing WASM...`);
  const tWasm = Date.now();
  await ensureChemCoreWasm();
  console.log(`WASM initialized in ${Date.now() - tWasm} ms.`);
  const verbose = args.includes('--verbose');

  const rows: AuditRow[] = [];
  const latenciesMs: number[] = [];
  let skippedParse = 0;
  let crashes = 0;

  for (let i = 0; i < sampled.length; i++) {
    const item = sampled[i];
    if (verbose || i % 50 === 0) {
      process.stdout.write(`[${i + 1}/${sampled.length}] ${item.source}:${item.lineNo} ${item.rxnSmiles.slice(0, 70)}\n`);
    }
    const tRxn = Date.now();
    const parts = item.rxnSmiles.split('>');
    const reactantSmis = [...parts[0].split('.'), ...parts[1].split('.')]
      .map(stripAtomMaps)
      .filter((s) => s.length > 0 && s.length <= 160)
      .slice(0, 6);
    const prodSmis = parts[2].split('.').map(stripAtomMaps).filter((s) => s.length > 0 && s.length <= 180);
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
      nodes.push({ id: `r-${i}-${k}`, title: reactantSmis[k], x: k * 180, y: 0, graph: g });
    }
    const expGraphs: ChemGraph[] = [];
    const expectedFormulas = new Set<string>();
    const expectedCanon = new Set<string>();
    for (let k = 0; k < prodSmis.length; k++) {
      const pg = parseSmilesWasmSync(prodSmis[k], `p-${i}-${k}`, true);
      if (!pg || pg.atoms.length === 0) {
        parseFailed = true;
        break;
      }
      expGraphs.push(pg);
      expectedFormulas.add(computeSummary(pg).formula);
      const cs = safeCanonSmiles(pg);
      if (cs) expectedCanon.add(cs);
    }
    if (parseFailed || expectedFormulas.size === 0) {
      skippedParse += 1;
      continue;
    }

    const tags: string[] = [];
    let matched = false;
    let formulaHit = false;
    let exactSmilesHit = false;
    let conserved = true;
    let thermoOk = false;
    let mechanismOk = false;
    let solventOk = true;
    let render2dOk = true;
    let mechanism = '';
    let deltaG: number | null = null;
    let deltaGDagger: number | null = null;
    let confidenceTier = '';
    let solventRec = '';
    let predictedFormulas: string[] = [];
    let predictedSmiles: string[] = [];

    try {
      const srec = recommendOptimalSolvent(nodes, { tempK: 298.15, pressureBar: 1 });
      solventRec = srec.solvent;
      const sc = checkSolventSanity(nodes, srec.solvent, srec.avoidSolvents ?? []);
      solventOk = sc.ok;
      if (!sc.ok && sc.issue) tags.push(`solvent:${sc.issue}`);

      const res = deduceUniverseSandboxReaction(nodes, { tempK: 298.15, pressureBar: 1, solvent: srec.solvent });
      matched = res.matched;
      mechanism = res.mechanismName || res.title || '';
      deltaG = typeof res.deltaGKjMol === 'number' ? res.deltaGKjMol : null;
      deltaGDagger = typeof res.deltaGDaggerKjMol === 'number' ? res.deltaGDaggerKjMol : null;
      confidenceTier = res.confidenceTier || '';

      if (!matched) {
        tags.push('no_prediction');
        conserved = false;
      } else {
        const predGraphs = res.newNodes.map((n) => n.graph);
        predictedFormulas = predGraphs.map((g) => computeSummary(g).formula);
        predictedSmiles = predGraphs.map((g) => safeCanonSmiles(g)).filter(Boolean);
        formulaHit = predictedFormulas.some((f) => expectedFormulas.has(f));
        exactSmilesHit = predictedSmiles.some((s) => expectedCanon.has(s));
        if (!formulaHit) tags.push('product_miss');
        else if (!exactSmilesHit) tags.push('isomer_miss');

        // Edge-level conservation check: compare participating reactants (× coeffs) + implicit solvent vs emitted products (× coeffs)
        if (predGraphs.length > 0 && res.newEdges.length > 0) {
          const edge = res.newEdges[0];
          const nodeById = new Map(nodes.map((n) => [n.id, n.graph]));
          const prodByKey = new Map(res.newNodes.map((n) => [n.tempKey, n.graph]));
          const rGraphs: ChemGraph[] = [];
          edge.reactantRefs.forEach((ref, ri) => {
            const g = ref.startsWith('existing:') ? nodeById.get(ref.slice(9)) : undefined;
            if (!g) return;
            const c = Math.max(1, edge.reactantCoeffs?.[ri] ?? 1);
            for (let k = 0; k < c; k++) rGraphs.push(g);
          });
          if (res.implicitSolventGraphs) rGraphs.push(...res.implicitSolventGraphs);
          const pGraphs: ChemGraph[] = [];
          edge.productRefs.forEach((ref, pi) => {
            const g = ref.startsWith('new:') ? prodByKey.get(ref.slice(4)) : undefined;
            if (!g) return;
            const c = Math.max(1, edge.productCoeffs?.[pi] ?? 1);
            for (let k = 0; k < c; k++) pGraphs.push(g);
          });
          const rEl = countElements(rGraphs.length > 0 ? rGraphs : nodes.map((n) => n.graph));
          const pEl = countElements(pGraphs.length > 0 ? pGraphs : predGraphs);
          const allKeys = new Set([...rEl.counts.keys(), ...pEl.counts.keys()]);
          let diffAtoms = 0;
          for (const k of allKeys) {
            diffAtoms += Math.abs((rEl.counts.get(k) ?? 0) - (pEl.counts.get(k) ?? 0));
          }
          if (diffAtoms > 0 && rEl.charge !== pEl.charge) {
            conserved = false;
            tags.push(`unbalanced_atoms_charge:${diffAtoms}`);
          } else if (diffAtoms > 0) {
            tags.push(`stoich_diff:${diffAtoms}`);
          }
        } else if (predGraphs.length === 0) {
          conserved = false;
          tags.push('empty_products');
        }

        // Thermo plausibility
        if (deltaG !== null && Number.isFinite(deltaG) && Math.abs(deltaG) <= 2500) {
          thermoOk = true;
          if (deltaG > 120 && confidenceTier === 'high') {
            thermoOk = false;
            tags.push(`high_conf_strongly_endo:${deltaG}`);
          }
        } else {
          tags.push('thermo_missing_or_outlier');
        }

        // Mechanism sanity
        if (mechanism.trim().length > 0) {
          mechanismOk = true;
          if (/diels.?alder/i.test(mechanism)) {
            const hasAromOnly = nodes.every((n) => n.graph.atoms.every((a) => a.atomic_num !== 6 || a.implicit_h <= 1));
            if (hasAromOnly && nodes.some((n) => n.graph.atoms.some((a) => a.formal_charge !== 0))) {
              mechanismOk = false;
              tags.push('suspect_diels_alder_on_ion');
            }
          }
        } else {
          tags.push('missing_mechanism');
        }

        // 2D rendering sanity for predicted product graphs
        for (const pg of predGraphs) {
          const rc = check2dRenderSanity(pg);
          if (!rc.ok) {
            render2dOk = false;
            tags.push(`render2d:${rc.issue}`);
          }
        }
      }
      const dt = Date.now() - tRxn;
      latenciesMs.push(dt);
      if (dt > 500) {
        process.stdout.write(`  [slow ${dt}ms] #${i + 1} ${item.source}:${item.lineNo} ${reactantSmis.join('.').slice(0, 80)}\n`);
      }
    } catch (err) {
      crashes += 1;
      conserved = false;
      render2dOk = false;
      tags.push(`crash:${err instanceof Error ? err.message.slice(0, 60) : String(err).slice(0, 60)}`);
    }
    const rowLatencyMs = Date.now() - tRxn;

    rows.push({
      idx: i + 1,
      source: item.source,
      lineNo: item.lineNo,
      rxnClass: item.rxnClass || '',
      reactantCount: nodes.length,
      reactants: reactantSmis.join(' + '),
      expectedProducts: prodSmis.join(' + '),
      expectedFormulas: Array.from(expectedFormulas).join(' + '),
      predictedProducts: predictedSmiles.join(' + '),
      predictedFormulas: predictedFormulas.join(' + '),
      mechanism,
      deltaG,
      deltaGDagger,
      solventRec,
      confidenceTier,
      matched,
      formulaHit,
      exactSmilesHit,
      conserved,
      thermoOk,
      mechanismOk,
      solventOk,
      render2dOk,
      latencyMs: rowLatencyMs,
      failureTags: tags,
    });
  }

  const evalN = rows.length || 1;
  const pct = (n: number) => `${((n / evalN) * 100).toFixed(1)}% (${n}/${rows.length})`;
  const matchedN = rows.filter((r) => r.matched).length;
  const fHitN = rows.filter((r) => r.formulaHit).length;
  const sHitN = rows.filter((r) => r.exactSmilesHit).length;
  const consN = rows.filter((r) => r.conserved).length;
  const thermoN = rows.filter((r) => r.thermoOk).length;
  const mechN = rows.filter((r) => r.mechanismOk).length;
  const solvN = rows.filter((r) => r.solventOk).length;
  const r2dN = rows.filter((r) => r.render2dOk).length;

  const tagCounts = new Map<string, number>();
  for (const r of rows) {
    for (const t of r.failureTags) {
      const bucket = t.split(':')[0];
      tagCounts.set(bucket, (tagCounts.get(bucket) ?? 0) + 1);
    }
  }
  const topTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]);

  const bySrc = new Map<string, AuditRow[]>();
  for (const r of rows) {
    const arr = bySrc.get(r.source) ?? [];
    arr.push(r);
    bySrc.set(r.source, arr);
  }

  const totalSec = ((Date.now() - tStart) / 1000).toFixed(1);
  const sortedLat = [...latenciesMs].sort((a, b) => a - b);
  const p50 = sortedLat.length ? sortedLat[Math.floor(sortedLat.length * 0.5)] : 0;
  const p95 = sortedLat.length ? sortedLat[Math.floor(sortedLat.length * 0.95)] : 0;
  const meanMs = sortedLat.length ? Math.round(sortedLat.reduce((a, b) => a + b, 0) / sortedLat.length) : 0;

  const byCls = new Map<string, AuditRow[]>();
  for (const r of rows) {
    if (!r.rxnClass) continue;
    const arr = byCls.get(r.rxnClass) ?? [];
    arr.push(r);
    byCls.set(r.rxnClass, arr);
  }
  const clsSection = byCls.size > 0
    ? [
        '',
        '## Breakdown by RxnINSIGHT Reaction Class',
        '',
        '| Class | N | Matched | Formula Hit | Exact SMILES | Solvent OK |',
        '| --- | ---: | ---: | ---: | ---: | ---: |',
        ...Array.from(byCls.entries()).sort((a, b) => b[1].length - a[1].length).map(([cls, arr]) => {
          const n = arr.length || 1;
          const p = (fn: (r: AuditRow) => boolean) => `${((arr.filter(fn).length / n) * 100).toFixed(1)}%`;
          return `| ${cls} | ${arr.length} | ${p((r) => r.matched)} | ${p((r) => r.formulaHit)} | ${p((r) => r.exactSmilesHit)} | ${p((r) => r.solventOk)} |`;
        }),
      ]
    : [];

  const md: string[] = [
    `# Carbene Full-Stack Reaction Audit (Seed \`${seed}\`)`,
    '',
    `- **Generated**: ${new Date().toISOString()}`,
    `- **Source**: ${jsonlPath ? `\`${jsonlPath}\`` : `\`${datasetKeys.join(', ')}\` from \`${dataDir}\``}`,
    `- **Sampled**: ${sampled.length} · **Evaluated**: ${rows.length} · **Parse-skipped**: ${skippedParse} · **Crashes**: ${crashes}`,
    `- **Elapsed**: ${totalSec}s · **Latency**: mean=${meanMs} ms, p50=${p50} ms, p95=${p95} ms`,
    '',
    '## Summary Across All User-Visible Dimensions',
    '',
    '| Dimension | Rate |',
    '| --- | --- |',
    `| Prediction Coverage (matched) | ${pct(matchedN)} |`,
    `| Product Formula Hit | ${pct(fHitN)} |`,
    `| Exact Canonical SMILES Hit | ${pct(sHitN)} |`,
    `| Atom/Charge Conservation (no mismatch) | ${pct(consN)} |`,
    `| ΔG Thermo Plausibility | ${pct(thermoN)} |`,
    `| Mechanism Label Sanity | ${pct(mechN)} |`,
    `| Solvent Advisor Sanity | ${pct(solvN)} |`,
    `| 2D Rendering/Coords Sanity | ${pct(r2dN)} |`,
    '',
    '## Breakdown by Dataset',
    '',
    '| Dataset | N | Matched | Formula Hit | Exact SMILES | Conserved | Mean ms | Solvent OK | 2D OK |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...Array.from(bySrc.entries()).map(([src, arr]) => {
      const n = arr.length || 1;
      const p = (fn: (r: AuditRow) => boolean) => `${((arr.filter(fn).length / n) * 100).toFixed(1)}%`;
      const srcMeanMs = Math.round(arr.reduce((acc, r) => acc + r.latencyMs, 0) / n);
      return `| \`${src}\` | ${arr.length} | ${p((r) => r.matched)} | ${p((r) => r.formulaHit)} | ${p((r) => r.exactSmilesHit)} | ${p((r) => r.conserved)} | ${srcMeanMs} | ${p((r) => r.solventOk)} | ${p((r) => r.render2dOk)} |`;
    }),
    ...clsSection,
    '',
    '## Top Failure Clusters',
    '',
    '| Tag | Count | Share |',
    '| --- | ---: | ---: |',
    ...topTags.map(([k, v]) => `| \`${k}\` | ${v} | ${((v / evalN) * 100).toFixed(1)}% |`),
    '',
    '## Sample Failed / Interesting Cases (first 40)',
    '',
    '| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |',
    '| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |',
    ...rows
      .filter((r) => r.failureTags.length > 0)
      .slice(0, 40)
      .map(
        (r) =>
          `| ${r.idx} | \`${r.source}:${r.lineNo}\` | \`${r.reactants.slice(0, 60)}\` | \`${r.expectedFormulas.slice(0, 28)}\` | \`${r.predictedFormulas.slice(0, 28)}\` | ${r.mechanism.replace(/\|/g, '/').slice(0, 32)} | ${r.deltaG ?? '—'} | \`${r.solventRec}\` | ${r.failureTags.join(', ')} |`
      ),
    '',
  ];

  fs.mkdirSync(path.dirname(outMd), { recursive: true });
  fs.writeFileSync(outMd, md.join('\n'), 'utf8');

  const csvHeader = [
    'idx', 'source', 'lineNo', 'rxnClass', 'reactantCount', 'reactants', 'expectedProducts', 'expectedFormulas',
    'predictedProducts', 'predictedFormulas', 'mechanism', 'deltaG', 'deltaGDagger', 'solventRec',
    'confidenceTier', 'matched', 'formulaHit', 'exactSmilesHit', 'conserved', 'thermoOk',
    'mechanismOk', 'solventOk', 'render2dOk', 'latencyMs', 'failureTags',
  ];
  const csvLines = [
    csvHeader.join(','),
    ...rows.map((r) =>
      [
        r.idx, r.source, r.lineNo, r.rxnClass, r.reactantCount, r.reactants, r.expectedProducts, r.expectedFormulas,
        r.predictedProducts, r.predictedFormulas, r.mechanism, r.deltaG ?? '', r.deltaGDagger ?? '', r.solventRec,
        r.confidenceTier, r.matched, r.formulaHit, r.exactSmilesHit, r.conserved, r.thermoOk,
        r.mechanismOk, r.solventOk, r.render2dOk, r.latencyMs, r.failureTags.join(';'),
      ]
        .map(csvEscape)
        .join(',')
    ),
  ];
  fs.writeFileSync(outCsv, csvLines.join('\n'), 'utf8');

  console.log(`\n=== Audit Complete (${totalSec}s, mean=${meanMs}ms p50=${p50}ms p95=${p95}ms) ===`);
  console.log(`Evaluated: ${rows.length} (skipped=${skippedParse}, crashes=${crashes})`);
  console.log(`Matched: ${pct(matchedN)} | FormulaHit: ${pct(fHitN)} | ExactSMILES: ${pct(sHitN)}`);
  console.log(`ThermoOK: ${pct(thermoN)} | MechOK: ${pct(mechN)} | SolventOK: ${pct(solvN)} | 2D_OK: ${pct(r2dN)}`);
  console.log(`Top tags: ${topTags.slice(0, 8).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  console.log(`Reports written: ${outMd} & ${outCsv}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
