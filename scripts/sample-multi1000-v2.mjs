import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--seed' && argv[i + 1]) args.seed = Number(argv[++i]);
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (argv[i] === '--datasets' && argv[i + 1]) args.datasets = argv[++i];
  }
  return args;
}

function extractRxnSmiles(line) {
  const m = line.match(/([A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]*>[A-Za-z0-9@+\-\[\]\(\)\\\/=#$%.]+)/);
  if (!m) return null;
  const rxn = m[1].replace(/:(\d+)\]/g, ']').trim();
  const parts = rxn.split('>');
  if (parts.length !== 3) return null;
  const lhs = parts[0].trim();
  const rhs = parts[2].trim();
  if (!lhs || !rhs) return null;
  // Combine reagents if present in middle field, keeping clean reactants>>products
  const combinedLhs = parts[1].trim() ? `${lhs}.${parts[1].trim()}` : lhs;
  return `${combinedLhs}>>${rhs}`;
}

function sampleArray(arr, k, rng) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(k, copy.length));
}

async function reservoirSampleCsv(filePath, sourceLabel, k, rng, maxScanLines = 180000) {
  const reservoir = [];
  let seen = 0;
  let lineNo = 0;
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    lineNo++;
    if (lineNo === 1) continue; // skip header
    if (lineNo > maxScanLines) {
      rl.close();
      break;
    }
    const rxnSmiles = extractRxnSmiles(line);
    if (!rxnSmiles) continue;
    // Skip super-long polymer/multi-reagent patent lines (>260 chars) to match audit sanity
    if (rxnSmiles.length > 260) continue;
    seen++;
    if (reservoir.length < k) {
      reservoir.push({
        source: sourceLabel,
        lineNo,
        rxnClass: sourceLabel,
        rxnName: `${sourceLabel}:${lineNo}`,
        rxnSmiles,
      });
    } else {
      const r = Math.floor(rng() * seen);
      if (r < k) {
        reservoir[r] = {
          source: sourceLabel,
          lineNo,
          rxnClass: sourceLabel,
          rxnName: `${sourceLabel}:${lineNo}`,
          rxnSmiles,
        };
      }
    }
  }
  return reservoir;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!Number.isInteger(args.seed) || args.seed <= 0) {
    console.error('ERROR: --seed <POSITIVE_INT> is required (must be brand-new every wave).');
    process.exit(1);
  }
  const seed = args.seed;
  const root = process.cwd();
  const datasetsRoot = args.datasets || 'D:\\Carbene\\datasets';
  const usedSeedsPath = path.join(root, 'docs', 'audits', 'used_seeds.json');

  let usedSeeds = { seeds: [] };
  if (fs.existsSync(usedSeedsPath)) {
    usedSeeds = JSON.parse(fs.readFileSync(usedSeedsPath, 'utf8'));
  }
  if (usedSeeds.seeds.some((entry) => entry.seed === seed)) {
    console.error(`ERROR: Seed ${seed} was ALREADY USED previously! Iron rule: every wave MUST use a brand-new random seed.`);
    process.exit(1);
  }

  const rng = makeRng(seed);

  // 1. Real official CChO/IChO exams (608 verified official reactions)
  const realOlympiadPath = path.join(root, 'benchmarks', 'real_ccho_icho_exams.jsonl');
  const realRows = fs.readFileSync(realOlympiadPath, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const cchoRows = realRows.filter((r) => String(r.source).includes('CChO'));
  const ichoRows = realRows.filter((r) => String(r.source).includes('IChO'));
  const sampledCcho = sampleArray(cchoRows, 150, rng).map((r) => ({ ...r, source: 'Real-CChO-Official' }));
  const sampledIcho = sampleArray(ichoRows, 150, rng).map((r) => ({ ...r, source: 'Real-IChO-Official' }));

  // 2. Curated Olympiad Organic/Pericyclic/Inorganic (ccho_icho_20y.jsonl)
  const olympiad20yPath = path.join(root, 'benchmarks', 'ccho_icho_20y.jsonl');
  const olympiad20yRows = fs.readFileSync(olympiad20yPath, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const sampled20y = sampleArray(olympiad20yRows, 100, rng).map((r) => ({ ...r, source: 'Curated-Olympiad-20y' }));

  // 3. Four distinct USPTO datasets (fresh reservoir sample with seed)
  const sampled50k = await reservoirSampleCsv(path.join(datasetsRoot, 'uspto', 'USPTO_50K.csv'), 'USPTO_50K', 150, rng, 60000);
  const sampledMit = await reservoirSampleCsv(path.join(datasetsRoot, 'uspto', 'USPTO_MIT.csv'), 'USPTO_MIT', 150, rng, 200000);
  const sampledStereo = await reservoirSampleCsv(path.join(datasetsRoot, 'uspto', 'USPTO_STEREO.csv'), 'USPTO_STEREO', 150, rng, 200000);
  const sampledFull = await reservoirSampleCsv(path.join(datasetsRoot, 'uspto', 'USPTO_FULL.csv'), 'USPTO_FULL', 150, rng, 200000);

  const all = sampleArray(
    [...sampledCcho, ...sampledIcho, ...sampled20y, ...sampled50k, ...sampledMit, ...sampledStereo, ...sampledFull],
    1000,
    rng
  ).map((r, idx) => ({ ...r, lineNo: idx + 1 }));

  const outPath = args.out || path.join(root, 'benchmarks', `multi_1000_v2_seed_${seed}.jsonl`);
  fs.writeFileSync(outPath, all.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const counts = {};
  for (const r of all) counts[r.source] = (counts[r.source] || 0) + 1;

  usedSeeds.seeds.push({
    seed,
    createdAt: new Date().toISOString(),
    total: all.length,
    outPath,
    counts,
  });
  fs.mkdirSync(path.dirname(usedSeedsPath), { recursive: true });
  fs.writeFileSync(usedSeedsPath, JSON.stringify(usedSeeds, null, 2) + '\n', 'utf8');

  console.log(`=== Multi-1000 v2 Sampled (seed=${seed}, total=${all.length}) ===`);
  console.log('Source breakdown:', JSON.stringify(counts));
  console.log(`Saved to: ${outPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
