#!/usr/bin/env node
/**
 * Carbene 版本号管理（单一入口）
 *
 * 背景：版本号原本分散在 6 个文件里手改，容易漏改导致
 * 「exe 显示 0.3.3、package.json 写 0.4.0」这类不一致。
 *
 * 用法：
 *   node scripts/bump-version.mjs patch        # 0.4.0 -> 0.4.1  修 Bug / 小改动
 *   node scripts/bump-version.mjs minor        # 0.4.0 -> 0.5.0  有显著新功能
 *   node scripts/bump-version.mjs major        # 0.4.0 -> 1.0.0  不兼容变更 / 里程碑
 *   node scripts/bump-version.mjs 0.4.2        # 直接指定版本号
 *   node scripts/bump-version.mjs --show       # 只打印当前版本
 *   node scripts/bump-version.mjs patch --dry  # 预览改动，不落盘
 *
 * 同步位置：package.json、workspace Cargo.toml、src-tauri/Cargo.toml、
 *          crates/chem-core/Cargo.toml（继承 workspace）、crates/chem-core-wasm/Cargo.toml（继承 workspace）、
 *          src-tauri/tauri.conf.json、src/kernel/kernelBridge.ts 的版本兜底值、public/sw.js、SECURITY.md
 *
 *   node scripts/bump-version.mjs --sync-security  # 仅按当前 package.json 同步 SECURITY.md 受支持版本表
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 版本号出现位置：文件 + 正则（捕获组 1 为前缀，2 为版本号，3 为后缀） */
const TARGETS = [
  { file: 'package.json', re: /("version"\s*:\s*")(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(")/ },
  { file: 'Cargo.toml', re: /(\[workspace\.package\][\s\S]*?version\s*=\s*")(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(")/ },
  { file: 'src-tauri/Cargo.toml', re: /(^version\s*=\s*")(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(")/m },
  // crates/* 使用 version.workspace = true，继承 workspace.package.version，无需单独改写
  { file: 'src-tauri/tauri.conf.json', re: /("version"\s*:\s*")(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(")/ },
  { file: 'src/kernel/bridge/system.ts', re: /(__APP_VERSION__\s*:\s*')(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(')/g },
  { file: 'src/ui/ThemeModal.tsx', re: /(__APP_VERSION__\s*:\s*')(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(')/g },
  { file: 'public/sw.js', re: /(const\s+VERSION\s*=\s*'carbene-v)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(')/ },
];

function readCurrent() {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  return pkg.version;
}

function parseSemver(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/.exec(v.trim());
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] || '' };
}

function bump(cur, kind) {
  const v = parseSemver(cur);
  if (!v) throw new Error(`当前版本号无法解析: ${cur}`);
  if (kind === 'patch') return `${v.major}.${v.minor}.${v.patch + 1}`;
  if (kind === 'minor') return `${v.major}.${v.minor + 1}.0`;
  if (kind === 'major') return `${v.major + 1}.0.0`;
  if (parseSemver(kind)) return kind;
  throw new Error(`未知的版本参数: ${kind}（可用 patch / minor / major / x.y.z / x.y.z-beta.n）`);
}

function buildSecurityTables(version) {
  const v = parseSemver(version);
  if (!v) throw new Error(`无法为 SECURITY.md 生成版本表: ${version}`);
  const minor = `${v.major}.${v.minor}`;
  const prev1 = v.minor >= 1 ? `${v.major}.${v.minor - 1}` : null;
  const prev2 = v.minor >= 2 ? `${v.major}.${v.minor - 2}` : null;
  const eol = prev2 ?? prev1 ?? `${v.major}.${v.minor}`;
  const zhRows = [`| \`${minor}.x\` | 当前主力维护与安全修复（当前推荐 \`v${version}\`） |`];
  const enRows = [`| \`${minor}.x\` | Actively supported (recommended: \`v${version}\`) |`];
  if (prev1) {
    zhRows.push(`| \`${prev1}.x\` | 仅关键安全修复，建议升级至 \`${version}\`+ |`);
    enRows.push(`| \`${prev1}.x\` | Critical security fixes only — upgrade to \`${version}\`+ recommended |`);
  }
  if (prev2) {
    zhRows.push(`| \`${prev2}.x\` | 仅关键安全修复，建议升级至 \`${version}\`+ |`);
    enRows.push(`| \`${prev2}.x\` | Critical security fixes only — upgrade to \`${version}\`+ recommended |`);
  }
  zhRows.push(`| \`< ${eol}.0\` | 已停止支持，请升级至最新版 |`);
  enRows.push(`| \`< ${eol}.0\` | End of life — please upgrade to latest |`);
  const zh = `<!-- version-table:zh:start -->\n| 版本 | 支持状态 |\n| --- | --- |\n${zhRows.join('\n')}\n<!-- version-table:zh:end -->`;
  const en = `<!-- version-table:en:start -->\n| Version | Supported |\n| --- | --- |\n${enRows.join('\n')}\n<!-- version-table:en:end -->`;
  return { zh, en };
}

function syncSecurityMd(version, isDry) {
  const secPath = path.join(root, 'SECURITY.md');
  if (!existsSync(secPath)) return 'missing';
  const src = readFileSync(secPath, 'utf8');
  const { zh, en } = buildSecurityTables(version);
  const zhRe = /<!-- version-table:zh:start -->[\s\S]*?<!-- version-table:zh:end -->/;
  const enRe = /<!-- version-table:en:start -->[\s\S]*?<!-- version-table:en:end -->/;
  if (!zhRe.test(src) || !enRe.test(src)) return 'no-markers';
  const out = src.replace(zhRe, zh).replace(enRe, en);
  if (out === src) return 'unchanged';
  if (!isDry) writeFileSync(secPath, out, 'utf8');
  return isDry ? 'would-update' : 'updated';
}

const args = process.argv.slice(2);
if (args.includes('--sync-security')) {
  const cur = readCurrent();
  const status = syncSecurityMd(cur, args.includes('--dry'));
  console.log(`SECURITY.md (${cur}): ${status}`);
  process.exit(0);
}
if (args.includes('--show') || args.length === 0) {
  console.log(readCurrent());
  process.exit(0);
}

const dry = args.includes('--dry');
const kind = args.find((a) => !a.startsWith('--'));
const current = readCurrent();
const next = bump(current, kind);

if (current === next) {
  console.log(`版本已是 ${current}，无需修改`);
  process.exit(0);
}

const results = [];
for (const t of TARGETS) {
  const abs = path.join(root, t.file);
  if (!existsSync(abs)) {
    results.push({ file: t.file, status: 'missing' });
    continue;
  }
  const src = readFileSync(abs, 'utf8');
  if (!t.re.test(src)) {
    results.push({ file: t.file, status: 'no-match' });
    continue;
  }
  const out = src.replace(t.re, (_m, pre, _old, post) => `${pre}${next}${post}`);
  if (out !== src) {
    if (!dry) writeFileSync(abs, out, 'utf8');
    results.push({ file: t.file, status: dry ? 'would-update' : 'updated' });
  } else {
    results.push({ file: t.file, status: 'unchanged' });
  }
}

const secStatus = syncSecurityMd(next, dry);
results.push({ file: 'SECURITY.md', status: secStatus });

console.log(`${dry ? '[dry-run] ' : ''}${current} -> ${next}`);
for (const r of results) {
  const mark = r.status === 'updated' || r.status === 'would-update' ? '✓' : '·';
  console.log(`  ${mark} ${r.file}  (${r.status})`);
}
if (!dry) {
  console.log('');
  console.log('下一步：');
  console.log(`  git commit -am "chore(release): v${next}"`);
  console.log(`  git tag -a v${next} -m "<变更说明>"`);
  console.log(`  git push origin main && git push origin v${next}`);
}
