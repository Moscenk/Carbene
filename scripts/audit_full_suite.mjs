import fs from 'node:fs';
import path from 'node:path';

const REPO = 'D:\\Carbene\\project\\carbene';
const OUT = 'C:\\Users\\Moscenk\\.gemini\\antigravity\\brain\\4cf40043-3e7a-41af-ab35-cfbd34ccbb11\\scratch\\audit_summary.json';

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const fp = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(fp, exts, out);
    else if (exts.some((e) => ent.name.endsWith(e))) out.push(fp);
  }
  return out;
}

// 1. Encyclopedia / substance data audit (public/data/kb/*.json + curated inline substanceEncyclopedia.ts)
const dataFiles = [
  ...walkFiles(path.join(REPO, 'src', 'data'), ['.json']),
  ...walkFiles(path.join(REPO, 'public', 'data', 'kb'), ['.json']),
];
let totalSubstances = 0;
const fakeCovalentMetalOxides = [];
const nonIupacParenNames = [];
const placeholderLeaks = [];
const missingFormulaOrState = [];
const ghsAnomalies = [];

const fakeOxideRe = /O=\[(Fe|Al|Cr|Mn|Cu|Zn|Ni|Co|Ti|Pb|Sn|Mg|Ca|Ba|Na|K)\]/;
const nonIupacParenRe = /^\(\d+\)[A-Za-z]/;

// Also scan inline curated entries in src/kernel/substanceEncyclopedia.ts
const encTs = fs.readFileSync(path.join(REPO, 'src', 'kernel', 'substanceEncyclopedia.ts'), 'utf8');
for (const m of encTs.matchAll(/id:\s*'([^']+)'[\s\S]{0,420}?smiles:\s*'([^']+)'/g)) {
  const [, id, smi] = m;
  totalSubstances++;
  if (fakeOxideRe.test(smi)) {
    fakeCovalentMetalOxides.push({ file: 'substanceEncyclopedia.ts', id, nameZh: id, smiles: smi });
  }
}

for (const fp of dataFiles) {
  const base = path.basename(fp);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch {
    continue;
  }
  const rows = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.entries)
      ? parsed.entries
      : Array.isArray(parsed?.substances)
        ? parsed.substances
        : [];
  if (rows.length === 0 || !('smiles' in (rows[0] || {}))) continue;
  for (const r of rows) {
    totalSubstances++;
    const id = r.id || r.cas || r.nameZh || r.nameEn || 'unknown';
    const smi = String(r.smiles || '');
    const nameZh = String(r.nameZh || '');
    const nameEn = String(r.nameEn || '');
    if (fakeOxideRe.test(smi)) {
      fakeCovalentMetalOxides.push({ file: base, id, nameZh, smiles: smi });
    }
    if (nonIupacParenRe.test(nameEn) || nonIupacParenRe.test(nameZh)) {
      nonIupacParenNames.push({ file: base, id, nameZh, nameEn });
    }
    for (const k of ['nameZh', 'nameEn', 'formula', 'typicalUses', 'safetyTips']) {
      const v = r[k];
      if (typeof v === 'string' && (v.includes('undefined') || v.includes('NaN'))) {
        placeholderLeaks.push({ file: base, id, field: k, value: v.slice(0, 80) });
      }
    }
    if (!r.formula || String(r.formula).trim() === '' || String(r.formula).trim() === '—') {
      missingFormulaOrState.push({ file: base, id, nameZh, issue: 'missing_formula' });
    }
    if (Array.isArray(r.ghsHazards) && r.ghsHazards.some((h) => String(h).includes('undefined'))) {
      ghsAnomalies.push({ file: base, id, nameZh });
    }
  }
}

// 2. ONNX model classification audit
const suitePy = fs.readFileSync(path.join(REPO, 'scripts', 'export_suite_onnx.py'), 'utf8');
const specBlock = suitePy.match(/SPECIALIZED_MODEL_SPECS\s*=\s*\[([\s\S]*?)\n\]/);
const specializedNames = [];
if (specBlock) {
  for (const m of specBlock[1].matchAll(/\("([^"]+)",\s*"([^"]+)",\s*"([^"]+)"/g)) {
    specializedNames.push({ folder: m[1], file: m[2], tier: m[3] });
  }
}
const sidecarModelsDir = 'D:\\Carbene\\sidecar\\models';
const presentSidecarModels = fs.existsSync(sidecarModelsDir)
  ? fs.readdirSync(sidecarModelsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  : [];

const onnxClassification = {
  real_dataset_trained: [
    { name: 'ReactionT5v2-forward (INT8)', note: 'Pretrained Seq2Seq on real USPTO reactions (desktop only)' },
    { name: 'Physchem-GNN-v2', note: 'Partial real KB data: 50 curated + 172 real mp/bp rows (Bp MAE 13.5°C / Mp MAE 20.4°C)' },
  ],
  small_template_distilled: [
    { name: 'GraphEdit-BE', note: '12 hand-written organic template families (synthetic perturbations)' },
    { name: 'RetroEdit-BE', note: 'Small hand-written retrosynthesis corpus' },
    { name: 'Spectra-GNN', note: 'Small hand-written NMR/IR corpus' },
    { name: 'Reactivity-GNN', note: 'Derived from Physchem corpus heuristics' },
    { name: 'Barrier-GNN', note: 'Derived from Retro template lookup table' },
  ],
  synthetic_formula_distilled_count: specializedNames.length,
  synthetic_formula_distilled: specializedNames,
  present_in_local_sidecar: presentSidecarModels,
};

// 3. UI static audit (colors, spacing inconsistencies, verbose parenthetical labels)
const uiFiles = [
  ...walkFiles(path.join(REPO, 'src', 'ui'), ['.tsx']),
  ...walkFiles(path.join(REPO, 'src', 'canvas'), ['.tsx']),
  ...walkFiles(path.join(REPO, 'src', 'editor2d'), ['.tsx']),
];
const twColorRe = /(bg|text|border)-(red|rose|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink)-\d{2,3}/g;
let twColorTotal = 0;
const twColorTop = {};
const slashSpacingIssues = [];
const verboseParenTitles = [];

for (const fp of uiFiles) {
  const rel = path.relative(REPO, fp).replace(/\\/g, '/');
  const txt = fs.readFileSync(fp, 'utf8');
  const lines = txt.split(/\r?\n/);
  lines.forEach((line, idx) => {
    const cm = line.match(twColorRe);
    if (cm) {
      twColorTotal += cm.length;
      for (const c of cm) twColorTop[c] = (twColorTop[c] || 0) + 1;
    }
    if (/(R \/ S|E \/ Z|HBD \/ HBA|HBA \/ HBD|\+ \/ [−-])/.test(line)) {
      slashSpacingIssues.push({ file: rel, line: idx + 1, text: line.trim().slice(0, 120) });
    }
    const pm = line.match(/label:\s*'([^']*\([^']{8,}\)[^']*)'/);
    if (pm) {
      verboseParenTitles.push({ file: rel, line: idx + 1, label: pm[1] });
    }
  });
}

const topColors = Object.entries(twColorTop)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 15)
  .map(([cls, count]) => ({ cls, count }));

const summary = {
  generated_at: new Date().toISOString(),
  encyclopedia: {
    total_substances_scanned: totalSubstances,
    fake_covalent_metal_oxides: fakeCovalentMetalOxides.slice(0, 25),
    fake_covalent_metal_oxides_count: fakeCovalentMetalOxides.length,
    non_iupac_paren_names: nonIupacParenNames.slice(0, 20),
    non_iupac_paren_names_count: nonIupacParenNames.length,
    placeholder_leaks_count: placeholderLeaks.length,
    missing_formula_count: missingFormulaOrState.length,
    ghs_anomalies_count: ghsAnomalies.length,
  },
  onnx_models: onnxClassification,
  ui_static: {
    files_scanned: uiFiles.length,
    hardcoded_tailwind_chromatic_classes: twColorTotal,
    top_hardcoded_classes: topColors,
    slash_spacing_issues_count: slashSpacingIssues.length,
    slash_spacing_issues: slashSpacingIssues.slice(0, 25),
    verbose_paren_labels_count: verboseParenTitles.length,
    verbose_paren_labels: verboseParenTitles.slice(0, 25),
  },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify({
  total_substances: summary.encyclopedia.total_substances_scanned,
  fake_covalent_metal_oxides: summary.encyclopedia.fake_covalent_metal_oxides_count,
  non_iupac_paren_names: summary.encyclopedia.non_iupac_paren_names_count,
  placeholder_leaks: summary.encyclopedia.placeholder_leaks_count,
  missing_formula: summary.encyclopedia.missing_formula_count,
  synthetic_onnx_count: summary.onnx_models.synthetic_formula_distilled_count,
  tw_color_classes: summary.ui_static.hardcoded_tailwind_chromatic_classes,
  slash_spacing_issues: summary.ui_static.slash_spacing_issues_count,
  verbose_paren_labels: summary.ui_static.verbose_paren_labels_count,
}, null, 2));
