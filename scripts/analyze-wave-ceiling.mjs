import fs from 'fs';

function parseCsv(file) {
  const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const headers = lines[0].split(',');
  return lines.slice(1).map((l) => {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') q = !q;
      else if (c === ',' && !q) {
        out.push(cur);
        cur = '';
      } else cur += c;
    }
    out.push(cur);
    const obj = {};
    headers.forEach((h, i) => (obj[h] = out[i] || ''));
    return obj;
  });
}

function getElementsFromSmiles(s) {
  const set = new Set();
  const re = /Cl|Br|Si|Mg|Na|Li|Al|Fe|Cu|Zn|Pd|Pt|Sn|Se|Ag|Mn|Cr|Ca|Ba|Ti|Ni|Co|Hg|Pb|Bi|As|Ge|Cs|Rb|Sr|Sc|Ru|Rh|Ir|Os|Au|Cd|Ga|In|Tl|Sb|Te|Zr|Hf|Mo|W|V|K|B|C|N|O|F|P|S|I|H|c|n|o|s|p|b/g;
  const mapLower = { c: 'C', n: 'N', o: 'O', s: 'S', p: 'P', b: 'B' };
  for (const m of s.matchAll(re)) {
    set.add(mapLower[m[0]] || m[0]);
  }
  return set;
}

for (const file of ['docs/audits/wave4_200_audit_v4.csv', 'docs/audits/wave3_1000_audit.csv']) {
  if (!fs.existsSync(file)) continue;
  const rows = parseCsv(file);
  let total = rows.length;
  let singleR = 0, singleHit = 0;
  let missingElem = 0;
  let multiSolvable = 0, multiMatched = 0, multiFormula = 0, multiExact = 0;
  const failByMech = {};
  for (const r of rows) {
    const rc = Number(r.reactantCount || 0);
    const matched = r.matched === 'true';
    const fhit = r.formulaHit === 'true';
    const exact = r.exactSmilesHit === 'true';
    const rEl = getElementsFromSmiles(r.reactants || '');
    const pEl = getElementsFromSmiles(r.expectedProducts || '');
    let hasMissingEl = false;
    for (const e of pEl) {
      if (e !== 'H' && !rEl.has(e)) hasMissingEl = true;
    }
    if (hasMissingEl) missingElem++;
    if (rc <= 1) {
      singleR++;
      if (exact) singleHit++;
    } else if (!hasMissingEl) {
      multiSolvable++;
      if (matched) multiMatched++;
      if (fhit) multiFormula++;
      if (exact) multiExact++;
      if (!exact) {
        const key = `${r.failureTags} :: ${(r.mechanism || '').slice(0, 32)}`;
        failByMech[key] = (failByMech[key] || 0) + 1;
      }
    }
  }
  console.log(`\n=== ${file} (N=${total}) ===`);
  console.log(`Single-reactant (mostly reagent-stripped): ${singleR} (${(100*singleR/total).toFixed(1)}%), exact=${singleHit}`);
  console.log(`Missing heavy element in reactants (impossible without unstated reagent): ${missingElem} (${(100*missingElem/total).toFixed(1)}%)`);
  console.log(`Multi-reactant & element-complete (solvable candidate pool): ${multiSolvable} (${(100*multiSolvable/total).toFixed(1)}%)`);
  console.log(`  -> Matched: ${multiMatched}/${multiSolvable} (${(100*multiMatched/multiSolvable).toFixed(1)}%)`);
  console.log(`  -> FormulaHit: ${multiFormula}/${multiSolvable} (${(100*multiFormula/multiSolvable).toFixed(1)}%)`);
  console.log(`  -> ExactSMILES: ${multiExact}/${multiSolvable} (${(100*multiExact/multiSolvable).toFixed(1)}%)`);
  console.log('Top solvable failure buckets:');
  Object.entries(failByMech).sort((a,b)=>b[1]-a[1]).slice(0, 10).forEach(([k,v])=>console.log(`  ${String(v).padStart(3)}  ${k}`));
}
