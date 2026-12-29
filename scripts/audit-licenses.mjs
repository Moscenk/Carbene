#!/usr/bin/env node
/**
 * Carbene Cargo + npm 依赖许可证合规审计脚本
 *
 * 分类标准（面向 AGPL-3.0 + Commercial OEM 双许可合规）：
 * - permissive: MIT / Apache-2.0 / BSD-* / ISC / Zlib / Unlicense / 0BSD / BSL-1.0 / Unicode-3.0 / CDLA-Permissive-2.0 / BlueOak-1.0.0 / CC0-1.0 / CC-BY-4.0
 * - weak-copyleft: MPL-2.0 / LGPL-* （允许使用，需保留源码/声明义务或保持动态链接/外部进程隔离）
 * - strong-copyleft-blocked: GPL-* / AGPL-* / CC-BY-NC* / CC-BY-SA* / UNLICENSED （核心打包严禁引入，退出码 1）
 *
 * 用法：node scripts/audit-licenses.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function classifyLicense(raw) {
  const lic = String(raw || 'UNKNOWN').trim();
  if (!lic || lic === 'UNKNOWN') return 'unknown';
  if (lic === 'NOT_CACHED') return 'not-cached';

  // Dual/OR expressions: if ANY branch is permissive, commercial license can elect the permissive option
  if (/\bOR\b/i.test(lic) || (/\//.test(lic) && !/\bAND\b/i.test(lic))) {
    const branches = lic.split(/\s+OR\s+|\s*\/\s*/i).map((s) => s.replace(/[()]/g, '').trim());
    if (branches.some((b) => /^(MIT|MIT-0|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC|Zlib|Unlicense|0BSD|BSL-1\.0|CC0-1\.0|Unicode-3\.0|CDLA-Permissive-2\.0|BlueOak-1\.0\.0)$/i.test(b))) {
      return 'permissive';
    }
  }

  if (/\b(AGPL|GPL)-?\d|\bUNLICENSED\b|CC-BY-NC|CC-BY-SA|CC BY-NC|CC BY-SA/i.test(lic) && !/\bLGPL/i.test(lic)) {
    return 'strong-copyleft-blocked';
  }
  if (/\b(MPL-2\.0|LGPL-?\d)/i.test(lic)) {
    return 'weak-copyleft';
  }
  if (/(MIT|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC|Zlib|Unlicense|0BSD|BSL-1\.0|CC0-1\.0|CC-BY-4\.0|Unicode-3\.0|CDLA-Permissive-2\.0|BlueOak-1\.0\.0)/i.test(lic)) {
    return 'permissive';
  }
  return 'unknown';
}

function scanNpm() {
  const nm = path.join(root, 'node_modules');
  const seen = new Set();
  const counts = { permissive: 0, 'weak-copyleft': 0, 'strong-copyleft-blocked': 0, unknown: 0 };
  const weak = [];
  const blocked = [];
  const unknown = [];

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.pnpm') continue;
      const full = path.join(dir, entry.name);
      if (entry.name.startsWith('@')) {
        walk(full);
        continue;
      }
      const pj = path.join(full, 'package.json');
      if (!fs.existsSync(pj)) continue;
      try {
        const p = JSON.parse(fs.readFileSync(pj, 'utf8'));
        const key = `${p.name}@${p.version}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const lic = typeof p.license === 'string' ? p.license : JSON.stringify(p.license || 'UNKNOWN');
        const cls = classifyLicense(lic);
        counts[cls] = (counts[cls] || 0) + 1;
        if (cls === 'weak-copyleft') weak.push(`${key} => ${lic}`);
        else if (cls === 'strong-copyleft-blocked') blocked.push(`${key} => ${lic}`);
        else if (cls === 'unknown') unknown.push(`${key} => ${lic}`);
      } catch {
        // ignore unreadable package.json
      }
    }
  }

  walk(nm);
  const pnpmDir = path.join(nm, '.pnpm');
  if (fs.existsSync(pnpmDir)) {
    for (const entry of fs.readdirSync(pnpmDir)) {
      walk(path.join(pnpmDir, entry, 'node_modules'));
    }
  }
  return { total: seen.size, counts, weak: weak.sort(), blocked: blocked.sort(), unknown: unknown.sort() };
}

function scanCargo() {
  const lockPath = path.join(root, 'Cargo.lock');
  const lock = fs.readFileSync(lockPath, 'utf8');
  const pkgs = [];
  for (const block of lock.split('[[package]]').slice(1)) {
    const nm = /^name\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    const ver = /^version\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    const src = /^source\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    if (nm && ver && src) pkgs.push([nm, ver]);
  }
  const regRoot = path.join(os.homedir(), '.cargo', 'registry', 'src');
  const idxDirs = fs.existsSync(regRoot)
    ? fs.readdirSync(regRoot).map((d) => path.join(regRoot, d))
    : [];
  const counts = {
    permissive: 0,
    'weak-copyleft': 0,
    'strong-copyleft-blocked': 0,
    unknown: 0,
    'not-cached': 0,
  };
  const weak = [];
  const blocked = [];
  const unknown = [];

  for (const [nm, ver] of pkgs) {
    let lic = 'NOT_CACHED';
    for (const d of idxDirs) {
      const ct = path.join(d, `${nm}-${ver}`, 'Cargo.toml');
      if (fs.existsSync(ct)) {
        const txt = fs.readFileSync(ct, 'utf8');
        const m1 = /^license\s*=\s*"([^"]+)"/m.exec(txt);
        const m2 = /^license-file\s*=\s*"([^"]+)"/m.exec(txt);
        lic = m1 ? m1[1] : m2 ? `FILE:${m2[1]}` : 'UNKNOWN';
        break;
      }
    }
    const cls = classifyLicense(lic);
    counts[cls] = (counts[cls] || 0) + 1;
    if (cls === 'weak-copyleft') weak.push(`${nm}@${ver} => ${lic}`);
    else if (cls === 'strong-copyleft-blocked') blocked.push(`${nm}@${ver} => ${lic}`);
    else if (cls === 'unknown') unknown.push(`${nm}@${ver} => ${lic}`);
  }
  return { total: pkgs.length, counts, weak: weak.sort(), blocked: blocked.sort(), unknown: unknown.sort() };
}

const npmRes = scanNpm();
const cargoRes = scanCargo();

console.log('===== CARBENE LICENSE COMPLIANCE AUDIT =====');
console.log(`npm   : total=${npmRes.total} | permissive=${npmRes.counts.permissive} | weak=${npmRes.counts['weak-copyleft']} | blocked=${npmRes.counts['strong-copyleft-blocked']} | unknown=${npmRes.counts.unknown}`);
for (const w of npmRes.weak) console.log(`  [weak/npm]   ${w}`);
for (const u of npmRes.unknown) console.log(`  [unk/npm]    ${u}`);
for (const b of npmRes.blocked) console.error(`  [BLOCK/npm]  ${b}`);

console.log(`Cargo : total=${cargoRes.total} | permissive=${cargoRes.counts.permissive} | weak=${cargoRes.counts['weak-copyleft']} | blocked=${cargoRes.counts['strong-copyleft-blocked']} | unknown=${cargoRes.counts.unknown} | not-cached=${cargoRes.counts['not-cached']}`);
for (const w of cargoRes.weak) console.log(`  [weak/cargo] ${w}`);
for (const u of cargoRes.unknown) console.log(`  [unk/cargo]  ${u}`);
for (const b of cargoRes.blocked) console.error(`  [BLOCK/cargo] ${b}`);

const totalBlocked = npmRes.blocked.length + cargoRes.blocked.length;
if (totalBlocked > 0) {
  console.error(`LICENSE_AUDIT: FAIL (${totalBlocked} strong-copyleft / NC / SA dependencies in core graph)`);
  process.exit(1);
}
console.log('LICENSE_AUDIT: PASS (0 GPL/AGPL/CC-BY-NC/CC-BY-SA in core dependency graph)');
