#!/usr/bin/env node
/**
 * 构建时联网校验：用 PubChem 核对本地知识库的 CAS / 分子式 / 分子量。
 *
 * 设计取舍（按用户要求）：
 *   - 只在【构建/开发时】运行，不进运行时，零用户开销。
 *   - 结果落盘为 public/data/kb/pubchem-audit.json，随包分发，
 *     应用可直接读这份快照展示"已核对"状态，无需联网。
 *   - 网络失败不阻断构建：记录 unreachable，交由下次重跑。
 *
 * 用法：
 *   node scripts/audit-kb-online.mjs                 # 全量审计（260+ 条）
 *   node scripts/audit-kb-online.mjs --limit 20      # 只查前 20 条（快速验证）
 *   node scripts/audit-kb-online.mjs --only-substances
 *   node scripts/audit-kb-online.mjs --resume        # 复用已有快照，只补缺失项
 *
 * 限速：PubChem 建议 <= 5 req/s。本脚本串行 + 210ms 间隔，约 4.8 req/s。
 * 节流状态可从响应头 X-Throttling-Control 观察，遇到 Red 会自动退避。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Molecule } from 'openchemlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const KB_DIR = path.join(ROOT, 'public', 'data', 'kb');
const OUT = path.join(KB_DIR, 'pubchem-audit.json');

const args = process.argv.slice(2);
const LIMIT = (() => {
  const i = args.indexOf('--limit');
  return i >= 0 ? Number(args[i + 1]) : Infinity;
})();
const RESUME = args.includes('--resume');
const ONLY_SUB = args.includes('--only-substances');

const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
const DELAY_MS = 210;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 分子式工具（与 validate-kb.mjs 同源逻辑） ---------------- */

const SUBSCRIPT_MAP = {
  '\u2080': '0', '\u2081': '1', '\u2082': '2', '\u2083': '3', '\u2084': '4',
  '\u2085': '5', '\u2086': '6', '\u2087': '7', '\u2088': '8', '\u2089': '9',
};

function normFormula(s) {
  if (typeof s !== 'string') return '';
  let out = '';
  for (const ch of s) out += SUBSCRIPT_MAP[ch] ?? ch;
  return out.replace(/\s+/g, '').replace(/[⁻⁺+\-]/g, '').toLowerCase();
}

const TWO_LETTER = new Set([
  'he','li','be','ne','na','mg','al','si','cl','ar','ca','sc','ti','cr','mn','fe','co',
  'ni','cu','zn','ga','ge','as','se','br','kr','rb','sr','yr','zr','nb','mo','tc','ru',
  'rh','pd','ag','cd','in','sn','sb','te','i','xe','cs','ba','la','ce','pr','nd','pm',
  'sm','eu','gd','tb','dy','ho','er','tm','yb','lu','hf','ta','re','os','ir','pt','au',
  'hg','tl','pb','bi','po','at','rn','fr','ra','ac','th','pa','np','pu','am','cm','bk',
  'cf','es','fm','md','no','lr','rf','db','sg','bh','hs','mt','ds','rg','cn','nh','fl',
  'mc','lv','ts','og',
]);

function parseFormula(s) {
  const norm = normFormula(s);
  if (!norm) return null;
  const out = {};
  let i = 0;
  while (i < norm.length) {
    let el = norm[i];
    let consumed = 1;
    const two = norm.slice(i, i + 2);
    if (two.length === 2 && TWO_LETTER.has(two)) {
      el = two;
      consumed = 2;
    }
    if (!/^[a-z]$/.test(el[0])) return null;
    i += consumed;
    let num = '';
    while (i < norm.length && /\d/.test(norm[i])) num += norm[i++];
    out[el] = (out[el] ?? 0) + (num ? Number(num) : 1);
  }
  return out;
}

function formulasEqual(a, b) {
  const x = parseFormula(a);
  const y = parseFormula(b);
  if (!x || !y) return null; // 无法判定
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of keys) if ((x[k] ?? 0) !== (y[k] ?? 0)) return false;
  return true;
}

/* ---------------- PubChem 访问 ---------------- */

let requestCount = 0;
let throttled = false;

async function pug(pathname) {
  const url = `${PUG}/${pathname}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Carbene-KB-Audit/1.0 (build-time validation)' },
      signal: AbortSignal.timeout(25000),
    });
    requestCount++;
    const ctl = res.headers.get('x-throttling-control') || '';
    if (/Red/i.test(ctl)) {
      throttled = true;
      await sleep(2000 * attempt);
      continue;
    }
    if (res.status === 503) {
      await sleep(1500 * attempt);
      continue;
    }
    if (!res.ok) return { error: `HTTP ${res.status}` };
    return { data: await res.json(), throttling: ctl };
  }
  return { error: 'retries exhausted' };
}

/** CAS -> CID，失败返回 null */
async function casToCid(cas) {
  const r = await pug(`compound/name/${encodeURIComponent(cas)}/cids/JSON`);
  if (r.error) return { error: r.error };
  const cids = r.data?.IdentifierList?.CID;
  if (!Array.isArray(cids) || cids.length === 0) return { error: 'no CID' };
  return { cid: cids[0], allCids: cids };
}

/** CID -> 属性 */
async function cidProps(cid) {
  const r = await pug(
    `compound/cid/${cid}/property/MolecularFormula,MolecularWeight,CanonicalSMILES/JSON`
  );
  if (r.error) return { error: r.error };
  const p = r.data?.PropertyTable?.Properties?.[0];
  if (!p) return { error: 'no properties' };
  return {
    formula: p.MolecularFormula,
    mw: p.MolecularWeight,
    smiles: p.CanonicalSMILES,
  };
}

/* ---------------- 主流程 ---------------- */

function loadJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

async function main() {
  const subPack = loadJson(path.join(KB_DIR, 'substances_extended.json'));
  const tplPack = loadJson(path.join(KB_DIR, 'templates_extended.json'));
  if (!subPack?.entries) { console.error('缺少 substances_extended.json'); process.exit(1); }

  const prev = RESUME && fs.existsSync(OUT) ? loadJson(OUT) : null;
  const prevRecords = new Map((prev?.records ?? []).map((r) => [r.id, r]));

  const records = [];
  let checked = 0;
  let okCount = 0;
  let mismatchFormula = 0;
  let mismatchMw = 0;
  let unreachable = 0;
  let skipped = 0;

  const targets = [];
  for (const s of subPack.entries) {
    if (!s.cas) { skipped++; continue; }
    targets.push({ id: s.id, cas: s.cas, formula: s.formula, mw: s.mw, smiles: s.smiles, kind: 'substance' });
  }
  if (!ONLY_SUB && tplPack?.entries) {
    for (const t of tplPack.entries) {
      // 模板多数无 CAS，跳过（PubChem 需 CAS 或 SMILES 定位）
      if (!t.cas) continue;
      targets.push({ id: t.id, cas: t.cas, formula: t.formulaHint, smiles: t.smiles, kind: 'template' });
    }
  }

  const limited = targets.slice(0, LIMIT);
  console.log(`审计目标: ${limited.length} 条（总 ${targets.length}，跳过无 CAS ${skipped}）\n`);

  for (const [i, t] of limited.entries()) {
    const cached = prevRecords.get(t.id);
    if (cached && cached.status === 'verified') {
      records.push(cached);
      checked++;
      okCount++;
      continue;
    }

    const rec = {
      id: t.id,
      kind: t.kind,
      cas: t.cas,
      local: { formula: t.formula, mw: t.mw ?? null, smiles: t.smiles },
      pubchem: null,
      status: 'unknown',
      issues: [],
    };

    const cidRes = await casToCid(t.cas);
    await sleep(DELAY_MS);

    if (cidRes.error) {
      rec.status = 'unreachable';
      rec.issues.push(`PubChem 无法按 CAS 定位: ${cidRes.error}`);
      unreachable++;
    } else {
      rec.pubchem = { cid: cidRes.cid };
      const props = await cidProps(cidRes.cid);
      await sleep(DELAY_MS);

      if (props.error) {
        rec.status = 'unreachable';
        rec.issues.push(`取属性失败: ${props.error}`);
        unreachable++;
      } else {
        Object.assign(rec.pubchem, props);

        // 分子式比对
        const fEq = formulasEqual(t.formula, props.formula);
        if (fEq === false) {
          rec.issues.push(`分子式不符: 本地 ${t.formula} vs PubChem ${props.formula}`);
          mismatchFormula++;
        } else if (fEq === null) {
          rec.issues.push('分子式无法自动比对（本地为非标准写法）');
        }

        // 分子量比对
        if (typeof t.mw === 'number' && typeof props.mw === 'number') {
          const diff = Math.abs(t.mw - props.mw);
          if (diff > 0.2) {
            rec.issues.push(`分子量不符: 本地 ${t.mw} vs PubChem ${props.mw.toFixed(2)}（差 ${diff.toFixed(2)}）`);
            mismatchMw++;
          }
        }

        // SMILES 骨架比对（仅提示，不作失败）
        if (t.smiles && props.smiles) {
          try {
            const a = Molecule.fromSmiles(t.smiles);
            const b = Molecule.fromSmiles(props.smiles);
            const fa = a.getMolecularFormula().formula.toLowerCase();
            const fb = b.getMolecularFormula().formula.toLowerCase();
            if (fa !== fb) {
              rec.issues.push(`SMILES 分子式不同: 本地 ${fa} vs PubChem ${fb}`);
            }
          } catch { /* 忽略 */ }
        }

        rec.status = rec.issues.length === 0 ? 'verified' : 'mismatch';
        if (rec.status === 'verified') okCount++;
      }
    }

    records.push(rec);
    checked++;
    if (checked % 10 === 0 || i === limited.length - 1) {
      process.stdout.write(
        `  [${checked}/${limited.length}] 一致 ${okCount} | 不符 ${mismatchFormula + mismatchMw} | 未达 ${unreachable}\r`
      );
    }
  }

  console.log('');
  const out = {
    generatedAt: new Date().toISOString(),
    source: 'PubChem PUG REST (public domain)',
    endpoint: PUG,
    policy: 'build-time only; snapshot shipped so the app never needs network',
    throttledDuringRun: throttled,
    requests: requestCount,
    summary: {
      checked,
      verified: okCount,
      mismatch: mismatchFormula + mismatchMw,
      unreachable,
      skippedNoCas: skipped,
    },
    records,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');

  console.log(`\n完成: ${checked} 条，${requestCount} 次请求`);
  console.log(`  一致: ${okCount}`);
  console.log(`  不符: ${mismatchFormula + mismatchMw}`);
  console.log(`  未达: ${unreachable}`);
  console.log(`快照: ${path.relative(ROOT, OUT)}`);

  if (mismatchFormula + mismatchMw > 0) {
    console.log('\n不一致明细:');
    for (const r of records) {
      if (r.issues.length) console.log(`  ${r.id}: ${r.issues.join('; ')}`);
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
