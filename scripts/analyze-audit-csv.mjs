import fs from 'node:fs';

const csvPath = process.argv[2] || 'docs/audits/multi1000_v2_wave1_seed_20271101.csv';
const raw = fs.readFileSync(csvPath, 'utf8');

function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') inQ = false;
      else cur += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur.replace(/\r$/, '')); if (row.length > 1) rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

const rows = parseCsv(raw);
const hdr = rows[0];
const data = rows.slice(1).map((r) => Object.fromEntries(hdr.map((h, i) => [h, r[i] || ''])));

const pmByMech = {};
const pmBySrc = {};
const npBySrc = {};
const isoByMech = {};
const pmSamplesByMech = {};
const npSamplesBySrc = {};
const unbal = [];

for (const d of data) {
  const tags = d.failureTags || '';
  if (tags.includes('product_miss')) {
    pmByMech[d.mechanism] = (pmByMech[d.mechanism] || 0) + 1;
    pmBySrc[d.source] = (pmBySrc[d.source] || 0) + 1;
    if (!pmSamplesByMech[d.mechanism]) pmSamplesByMech[d.mechanism] = [];
    if (pmSamplesByMech[d.mechanism].length < 3) pmSamplesByMech[d.mechanism].push(d);
  }
  if (tags.includes('no_prediction')) {
    npBySrc[d.source] = (npBySrc[d.source] || 0) + 1;
    if (!npSamplesBySrc[d.source]) npSamplesBySrc[d.source] = [];
    if (npSamplesBySrc[d.source].length < 8) npSamplesBySrc[d.source].push(d);
  }
  if (tags.includes('isomer_miss')) {
    isoByMech[d.mechanism] = (isoByMech[d.mechanism] || 0) + 1;
  }
  if (tags.includes('unbalanced_atoms_charge')) {
    unbal.push(d);
  }
}

const top = (obj, n = 18) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n);
console.log('Total rows:', data.length);
console.log('\n=== product_miss by mechanism (top 18) ===');
for (const [k, v] of top(pmByMech, 18)) {
  console.log(`  ${String(v).padStart(3)}  ${k}`);
  for (const s of (pmSamplesByMech[k] || []).slice(0, 2)) {
    console.log(`       [${s.source}] R: ${s.reactants.slice(0, 70)}`);
    console.log(`         pred: ${s.predictedProducts.slice(0, 65)} | exp: ${s.expectedProducts.slice(0, 65)}`);
  }
}
console.log('\n=== no_prediction by source ===');
for (const [k, v] of top(npBySrc, 10)) {
  console.log(`  ${String(v).padStart(3)}  ${k}`);
  for (const s of (npSamplesBySrc[k] || []).slice(0, 5)) {
    console.log(`       [${s.rxnClass}] R: ${s.reactants.slice(0, 75)} => exp: ${s.expectedProducts.slice(0, 55)}`);
  }
}
console.log('\n=== isomer_miss by mechanism (top 10) ===');
for (const [k, v] of top(isoByMech, 10)) console.log(`  ${String(v).padStart(3)}  ${k}`);
console.log('\n=== unbalanced_atoms_charge (first 10) ===');
for (const d of unbal.slice(0, 10)) {
  console.log(`  [${d.source}] ${d.mechanism} | R:${d.reactants.slice(0, 50)} => pred:${d.predictedProducts.slice(0, 45)} exp:${d.expectedProducts.slice(0, 45)}`);
}
