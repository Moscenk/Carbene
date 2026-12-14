#!/usr/bin/env node
/**
 * 分子式规范化：统一为 Hill 系统顺序 + Unicode 下标。
 *
 * 标准依据（Stanford University Libraries / IUPAC）：
 *   - 含碳：C 第一，H 第二，其余元素按字母序
 *   - 不含碳：全部按字母序
 *   - 数量用下标表示，数量为 1 时省略
 *
 * 为什么必须统一：
 *   分子式"位置不同但同一物质"在检索引擎层面等价，但用户看到的文本必须规范。
 *   本仓库此前两种写法并存（substances 用 ASCII，templates 用 Unicode 下标），
 *   且 75 条顺序不符合 Hill 系统，属于数据规范缺陷。
 *
 * 用法：
 *   node scripts/normalize-formulas.mjs --check    # 只报告，不修改
 *   node scripts/normalize-formulas.mjs --write    # 就地规范化
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KB_DIR = path.resolve(__dirname, '..', 'public', 'data', 'kb');

const WRITE = process.argv.includes('--write');

const SUBSCRIPT_TO_ASCII = {
  '\u2080': '0', '\u2081': '1', '\u2082': '2', '\u2083': '3', '\u2084': '4',
  '\u2085': '5', '\u2086': '6', '\u2087': '7', '\u2088': '8', '\u2089': '9',
};

const ELEMENTS = new Set([
  'H','He','Li','Be','B','C','N','O','F','Ne','Na','Mg','Al','Si','P','S','Cl','Ar',
  'K','Ca','Sc','Ti','V','Cr','Mn','Fe','Co','Ni','Cu','Zn','Ga','Ge','As','Se','Br','Kr',
  'Rb','Sr','Y','Zr','Nb','Mo','Tc','Ru','Rh','Pd','Ag','Cd','In','Sn','Sb','Te','I','Xe',
  'Cs','Ba','La','Ce','Pr','Nd','Pm','Sm','Eu','Gd','Tb','Dy','Ho','Er','Tm','Yb','Lu',
  'Hf','Ta','W','Re','Os','Ir','Pt','Au','Hg','Tl','Pb','Bi','Po','At','Rn','Fr','Ra',
  'Ac','Th','Pa','U','Np','Pu','Am','Cm','Bk','Cf','Es','Fm','Md','No','Lr','Rf','Db',
  'Sg','Bh','Hs','Mt','Ds','Rg','Cn','Nh','Fl','Mc','Lv','Ts','Og','D','T',
]);

function toAsciiDigits(s) {
  let out = '';
  for (const ch of s) out += SUBSCRIPT_TO_ASCII[ch] ?? ch;
  return out;
}

function toSubscriptDigits(s) {
  return s.replace(/\d/g, (c) => String.fromCharCode(0x2080 + Number(c)));
}

/** 去掉空格与电荷标记，得到纯元素序列 */
function stripDecorations(s) {
  return s
    .replace(/\s+/g, '')
    .replace(/[⁺⁻+\-]/g, '')
    .replace(/\u2090|\u00b9|\u00b2|\u00b3/g, ''); // 上标 1/2/3
}

/**
 * 解析失败返回 null。
 * 支持多段写法（如配合物 "Ru 配合物" 这类非标准描述直接返回 null）。
 */
function parseFormula(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ascii = stripDecorations(toAsciiDigits(raw));
  if (!ascii) return null;

  const counts = {};
  let i = 0;
  while (i < ascii.length) {
    const c0 = ascii[i];
    if (!/[A-Z]/.test(c0)) return null;
    let el = c0;
    if (i + 1 < ascii.length && /[a-z]/.test(ascii[i + 1])) {
      const cand = c0 + ascii[i + 1];
      if (ELEMENTS.has(cand)) {
        el = cand;
        i += 2;
      } else {
        i += 1;
      }
    } else {
      i += 1;
    }
    let num = '';
    while (i < ascii.length && /\d/.test(ascii[i])) num += ascii[i++];
    const n = num ? Number(num) : 1;
    if (!Number.isFinite(n) || n <= 0) return null;
    counts[el] = (counts[el] ?? 0) + n;
  }
  return Object.keys(counts).length ? counts : null;
}

/** Hill 顺序的键序列 */
function hillOrder(counts) {
  const keys = Object.keys(counts);
  if (keys.includes('C')) {
    const head = ['C'];
    if (keys.includes('H')) head.push('H');
    const rest = keys.filter((k) => k !== 'C' && k !== 'H').sort();
    return [...head, ...rest];
  }
  return keys.sort();
}

/** 输出 Hill 顺序 + Unicode 下标 */
function formatHill(counts) {
  return hillOrder(counts)
    .map((el) => (counts[el] === 1 ? el : el + counts[el]))
    .join('');
}

const ASCII_ONLY = (s) => !/[\u2080-\u2089]/.test(s);

/** 规范化后用于展示的字符串（始终带 Unicode 下标） */
function canonicalDisplay(counts) {
  return toSubscriptDigits(formatHill(counts));
}

function processFile(file, field) {
  const p = path.join(KB_DIR, file);
  if (!fs.existsSync(p)) return { ok: false, reason: 'missing' };
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  const entries = Array.isArray(d) ? d : d.entries;
  if (!Array.isArray(entries)) return { ok: false, reason: 'no entries' };

  const changes = [];
  const unparsable = [];

  for (const e of entries) {
    const cur = e[field];
    if (!cur) continue;
    const counts = parseFormula(cur);
    if (!counts) {
      unparsable.push([e.id, cur]);
      continue;
    }
    const want = canonicalDisplay(counts);
    if (cur !== want) {
      changes.push([e.id, cur, want]);
      if (WRITE) e[field] = want;
    }
  }

  if (WRITE && changes.length && !Array.isArray(d)) {
    d.formulaNormalization = {
      system: 'Hill (C first, H second, rest alphabetical; no carbon -> all alphabetical)',
      notation: 'Unicode subscript digits',
      normalizedAt: new Date().toISOString(),
    };
    fs.writeFileSync(p, JSON.stringify(d, null, 2) + '\n', 'utf8');
  } else if (WRITE && changes.length) {
    fs.writeFileSync(p, JSON.stringify(d, null, 2) + '\n', 'utf8');
  }

  return { ok: true, total: entries.length, changes, unparsable };
}

const TARGETS = [
  ['substances_extended.json', 'formula'],
  ['templates_extended.json', 'formulaHint'],
];

let totalChanges = 0;
let totalUnparsable = 0;

for (const [file, field] of TARGETS) {
  const r = processFile(file, field);
  if (!r.ok) { console.log(`${file}: ${r.reason}`); continue; }
  console.log(`\n=== ${file} (${r.total} 条) ===`);
  console.log(`  需规范化: ${r.changes.length}`);
  if (r.unparsable.length) console.log(`  无法解析（保留原样）: ${r.unparsable.length}`);
  for (const [id, cur, want] of r.changes.slice(0, 20)) {
    console.log(`    ${id.padEnd(26)} ${cur.padEnd(16)} -> ${want}`);
  }
  if (r.changes.length > 20) console.log(`    ... 还有 ${r.changes.length - 20} 条`);
  if (r.unparsable.length) {
    for (const [id, cur] of r.unparsable.slice(0, 8)) console.log(`    非标准写法 ${id}: ${cur}`);
  }
  totalChanges += r.changes.length;
  totalUnparsable += r.unparsable.length;
}

console.log('');
if (WRITE) {
  console.log(`已写入: ${totalChanges} 条规范化`);
} else {
  console.log(`待规范化: ${totalChanges} 条（加 --write 执行）`);
}
if (totalUnparsable) console.log(`非标准写法保留: ${totalUnparsable} 条`);
