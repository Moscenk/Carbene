#!/usr/bin/env node
/**
 * Carbene 知识库数据校验门禁
 *
 * 校验 public/data/kb/*.json 的结构、化学正确性与数据完整性。
 * 与 tests/kernel.test.ts 中的硬门禁互补：这里做更细的数据质量检查，
 * 可独立运行供贡献者在提交前自查。
 *
 * 用法：
 *   node scripts/validate-kb.mjs
 *   node scripts/validate-kb.mjs --strict     # 警告也视为失败
 *   node scripts/validate-kb.mjs --file substances
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Molecule } from 'openchemlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KB_DIR = path.resolve(__dirname, '..', 'public', 'data', 'kb');

const STRICT = process.argv.includes('--strict');
const FILE_FILTER = (() => {
  const i = process.argv.indexOf('--file');
  return i >= 0 ? process.argv[i + 1] : null;
})();

let errors = 0;
let warnings = 0;
const report = [];

function fail(ctx, msg) {
  errors++;
  report.push({ level: 'FAIL', ctx, msg });
}
function warn(ctx, msg) {
  warnings++;
  report.push({ level: 'WARN', ctx, msg });
}

/* ---------------- 通用工具 ---------------- */

/** CAS 号校验位验算：[0-9]{2,7}-[0-9]{2}-[0-9] */
function isValidCas(cas) {
  if (typeof cas !== 'string') return false;
  const m = cas.trim().match(/^(\d{2,7})-(\d{2})-(\d)$/);
  if (!m) return false;
  const [, a, b, check] = m;
  const digits = (a + b).split('').reverse();
  let sum = 0;
  for (let i = 0; i < digits.length; i++) sum += Number(digits[i]) * (i + 1);
  return sum % 10 === Number(check);
}

/** 由 SMILES 计算分子量（OpenChemLib 单同位素/平均质量） */
function mwFromSmiles(smiles) {
  try {
    const m = Molecule.fromSmiles(smiles);
    if (!m || m.getAllAtoms() === 0) return null;
    // OpenChemLib: getMolecularFormula() 提供分子式，质量需自行累加
    // 使用内置的补全分子量（平均质量）
    return m.getMolecularFormula().relativeWeight;
  } catch {
    return null;
  }
}

/** 由 SMILES 推导分子式字符串（Hill 顺序） */
function formulaFromSmiles(smiles) {
  try {
    const m = Molecule.fromSmiles(smiles);
    if (!m || m.getAllAtoms() === 0) return null;
    return m.getMolecularFormula().formula;
  } catch {
    return null;
  }
}

/** Unicode 下标数字 → ASCII：₀₁₂₃₄₅₆₇₈₉ */
const SUBSCRIPT_MAP = {
  '\u2080': '0', '\u2081': '1', '\u2082': '2', '\u2083': '3', '\u2084': '4',
  '\u2085': '5', '\u2086': '6', '\u2087': '7', '\u2088': '8', '\u2089': '9',
};

/** Unicode 下标转 ASCII，去空格与电荷标记；**保留大小写**（元素边界靠大写界定） */
function normalizeFormulaRaw(s) {
  if (typeof s !== 'string') return '';
  let out = '';
  for (const ch of s) out += SUBSCRIPT_MAP[ch] ?? ch;
  return out.replace(/\s+/g, '').replace(/[⁻⁺+\-]/g, '');
}

const ELEMENTS_2 = new Set([
  'He','Li','Be','Ne','Na','Mg','Al','Si','Cl','Ar','Ca','Sc','Ti','Cr','Mn','Fe','Co',
  'Ni','Cu','Zn','Ga','Ge','As','Se','Br','Kr','Rb','Sr','Y','Zr','Nb','Mo','Tc','Ru',
  'Rh','Pd','Ag','Cd','In','Sn','Sb','Te','I','Xe','Cs','Ba','La','Ce','Pr','Nd','Pm',
  'Sm','Eu','Gd','Tb','Dy','Ho','Er','Tm','Yb','Lu','Hf','Ta','Re','Os','Ir','Pt','Au',
  'Hg','Tl','Pb','Bi','Po','At','Rn','Fr','Ra','Ac','Th','Pa','Np','Pu','Am','Cm','Bk',
  'Cf','Es','Fm','Md','No','Lr','Rf','Db','Sg','Bh','Hs','Mt','Ds','Rg','Cn','Nh','Fl',
  'Mc','Lv','Ts','Og','De',
]);

/**
 * 解析分子式为 {元素: 数量}。
 * 元素边界依据大写字母（化学式惯例）：首个字符大写，可跟一个小写字母。
 * 因此 CCl2O = C + Cl2 + O，KMnO4 = K + Mn + O4。
 */
function parseFormula(s) {
  const raw = normalizeFormulaRaw(s);
  if (!raw) return null;
  const out = {};
  let i = 0;
  while (i < raw.length) {
    const c0 = raw[i];
    if (!/[A-Z]/.test(c0)) return null; // 非标准化学式（如全小写描述）
    let el = c0;
    if (i + 1 < raw.length && /[a-z]/.test(raw[i + 1])) {
      const cand = c0 + raw[i + 1];
      if (ELEMENTS_2.has(cand)) {
        el = cand;
        i += 2;
      } else {
        i += 1;
      }
    } else {
      i += 1;
    }
    let num = '';
    while (i < raw.length && /\d/.test(raw[i])) num += raw[i++];
    out[el] = (out[el] ?? 0) + (num ? Number(num) : 1);
  }
  return out;
}

/** 比较分子式（元素顺序无关，容忍 Unicode 下标） */
function sameFormula(a, b) {
  const x = parseFormula(a);
  const y = parseFormula(b);
  if (!x || !y) return true; // 非公式描述不判定
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of keys) {
    if ((x[k] ?? 0) !== (y[k] ?? 0)) return false;
  }
  return true;
}

/** Hill 顺序键序列：含碳 C,H 优先，其余字母序；无碳全字母序 */
function hillOrder(counts) {
  const keys = Object.keys(counts);
  if (keys.includes('C')) {
    const head = ['C'];
    if (keys.includes('H')) head.push('H');
    return [...head, ...keys.filter((k) => k !== 'C' && k !== 'H').sort()];
  }
  return keys.sort();
}

/**
 * 检查分子式书写是否规范：
 *  1) 元素顺序符合 Hill 系统
 *  2) 数量用 Unicode 下标
 * 返回 null 表示已规范，否则返回建议值。
 */
function formulaNotationIssue(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const counts = parseFormula(raw);
  if (!counts) return null; // 非标准描述（如 "Ru 配合物"）不判定
  const want = hillOrder(counts)
    .map((el) => (counts[el] === 1 ? el : el + counts[el]))
    .join('')
    .replace(/\d/g, (c) => String.fromCharCode(0x2080 + Number(c)));
  return raw === want ? null : want;
}

function checkSmiles(ctx, smiles) {
  if (typeof smiles !== 'string' || !smiles.trim()) {
    fail(ctx, '缺少 SMILES');
    return null;
  }
  try {
    const m = Molecule.fromSmiles(smiles);
    if (!m || m.getAllAtoms() === 0) {
      fail(ctx, `SMILES 解析出空分子: ${smiles}`);
      return null;
    }
    return m;
  } catch (e) {
    fail(ctx, `SMILES 非法: ${smiles} (${String(e).slice(0, 60)})`);
    return null;
  }
}

function loadPack(name) {
  const p = path.join(KB_DIR, `${name}.json`);
  if (!fs.existsSync(p)) {
    fail(name, `文件不存在: ${p}`);
    return null;
  }
  try {
    const raw = fs.readFileSync(p, 'utf8');
    const d = JSON.parse(raw);
    if (!Array.isArray(d.entries)) {
      // 兼容裸数组格式
      if (Array.isArray(d)) return { entries: d };
      fail(name, '缺少 entries 数组');
      return null;
    }
    return d;
  } catch (e) {
    fail(name, `JSON 解析失败: ${String(e).slice(0, 80)}`);
    return null;
  }
}

/* ---------------- 物质库 ---------------- */

const SUB_CATEGORIES = new Set([
  // 新版 8 类
  '单质与气体',
  '无机酸碱',
  '无机盐与氧化物',
  '常用溶剂',
  '氧化与还原剂',
  '催化与金属试剂',
  '有机原料与试剂',
  '药物与天然产物',
  // 历史兼容分类（加载时自动归一化）
  '气体与单质',
  '无机酸碱与基础原料',
  '氧化剂与还原剂',
  '催化配体与金属试剂',
  '有机酸碱与缩合剂',
  '有机基础原料与中间体',
]);

function validateSubstances() {
  const pack = loadPack('substances_extended');
  if (!pack) return;
  const entries = pack.entries;
  const seenIds = new Set();
  const seenCas = new Map();
  const seenSmiles = new Map();

  report.push({ level: 'INFO', ctx: 'substances', msg: `共 ${entries.length} 条` });

  for (const [i, s] of entries.entries()) {
    const ctx = `substances[${i}] ${s?.id ?? '(无 id)'}`;

    // 必填字段
    if (typeof s.id !== 'string' || !s.id.trim()) fail(ctx, '缺少 id');
    if (typeof s.nameZh !== 'string' || !s.nameZh.trim()) fail(ctx, '缺少 nameZh');
    if (typeof s.nameEn !== 'string' || !s.nameEn.trim()) warn(ctx, '缺少 nameEn');

    // id 唯一
    if (seenIds.has(s.id)) fail(ctx, `id 重复: ${s.id}`);
    seenIds.add(s.id);

    // 分类合法
    if (!SUB_CATEGORIES.has(s.category)) {
      fail(ctx, `未知 category: ${s.category}`);
    }

    // 数组字段
    if (!Array.isArray(s.aliases)) warn(ctx, 'aliases 不是数组');
    if (!Array.isArray(s.ghsHazards)) {
      fail(ctx, 'ghsHazards 必须是数组');
    } else if (s.ghsHazards.length === 0) {
      warn(ctx, 'ghsHazards 为空（安全数据缺失）');
    }

    // CAS 校验位
    if (s.cas) {
      if (!isValidCas(s.cas)) {
        warn(ctx, `CAS 校验位不通过: ${s.cas}`);
      }
      const prev = seenCas.get(s.cas);
      if (prev) warn(ctx, `CAS 与 ${prev} 重复: ${s.cas}`);
      else seenCas.set(s.cas, s.id);
    } else {
      warn(ctx, '缺少 cas');
    }

    // SMILES + 分子式 + 分子量一致性
    const m = checkSmiles(ctx, s.smiles);
    if (m) {
      const prev = seenSmiles.get(s.smiles);
      if (prev) warn(ctx, `SMILES 与 ${prev} 完全相同（疑似同物异名或立体未标注）: ${s.smiles}`);
      else seenSmiles.set(s.smiles, s.id);

      const computedFormula = formulaFromSmiles(s.smiles);
      if (computedFormula && s.formula && !sameFormula(computedFormula, s.formula)) {
        warn(ctx, `formula 不符: 声明 ${s.formula}，SMILES 实为 ${computedFormula}`);
      }

      // 书写规范：Hill 顺序 + Unicode 下标
      const fixFormula = formulaNotationIssue(s.formula);
      if (fixFormula) {
        warn(ctx, `formula 书写不规范（应为 Hill 顺序 + 下标）: ${s.formula} -> ${fixFormula}`);
      }

      // 立体化学缺失检测：若同分子式的另条目 SMILES 不带 @，提示可能重复
      // （另见下方 seenFormulaSmiles）

      const computedMw = mwFromSmiles(s.smiles);
      if (computedMw != null && typeof s.mw === 'number') {
        const diff = Math.abs(computedMw - s.mw);
        if (diff > 0.15) {
          warn(ctx, `mw 不符: 声明 ${s.mw}，SMILES 实为 ${computedMw.toFixed(2)}`);
        }
      } else if (typeof s.mw !== 'number') {
        warn(ctx, 'mw 不是数字');
      }
    }

    // 文案质量：防止占位符
    for (const f of ['safetyTips', 'typicalUses', 'solubility']) {
      const v = s[f];
      if (typeof v !== 'string' || !v.trim()) {
        warn(ctx, `${f} 为空`);
      } else if (/^(TODO|待补充|TBD|无|暂无|\.\.\.)$/i.test(v.trim())) {
        warn(ctx, `${f} 是占位符: ${v}`);
      }
    }
  }

  // 头部元信息
  if (!pack.standard) warn('substances', '缺少 standard 字段（数据溯源）');
  if (!pack.coverage) warn('substances', '缺少 coverage 字段');
  else if (pack.coverage.total !== entries.length) {
    warn('substances', `coverage.total (${pack.coverage.total}) != 实际条数 (${entries.length})`);
  }
}

/* ---------------- 模板库 ---------------- */

function validateTemplates() {
  const pack = loadPack('templates_extended');
  if (!pack) return;
  const entries = pack.entries;
  const seenIds = new Set();
  const seenSmiles = new Map();

  report.push({ level: 'INFO', ctx: 'templates', msg: `共 ${entries.length} 条` });

  for (const [i, t] of entries.entries()) {
    const ctx = `templates[${i}] ${t?.id ?? '(无 id)'}`;
    if (typeof t.id !== 'string' || !t.id.trim()) fail(ctx, '缺少 id');
    if (typeof t.nameZh !== 'string' || !t.nameZh.trim()) fail(ctx, '缺少 nameZh');
    if (seenIds.has(t.id)) fail(ctx, `id 重复: ${t.id}`);
    seenIds.add(t.id);

    const m = checkSmiles(ctx, t.smiles);
    if (m) {
      const prev = seenSmiles.get(t.smiles);
      if (prev) warn(ctx, `SMILES 与 ${prev} 重复: ${t.smiles}`);
      else seenSmiles.set(t.smiles, t.id);

      const computedFormula = formulaFromSmiles(t.smiles);
      if (computedFormula && t.formulaHint && !sameFormula(computedFormula, t.formulaHint)) {
        warn(ctx, `formulaHint 不符: 声明 ${t.formulaHint}，SMILES 实为 ${computedFormula}`);
      }

      const fixHint = formulaNotationIssue(t.formulaHint);
      if (fixHint) {
        warn(ctx, `formulaHint 书写不规范（应为 Hill 顺序 + 下标）: ${t.formulaHint} -> ${fixHint}`);
      }
    }

    if (!t.category) warn(ctx, '缺少 category');
  }

  if (!pack.standard) warn('templates', '缺少 standard 字段');
  if (!pack.coverage) warn('templates', '缺少 coverage 字段');
}

/* ---------------- 反应库 ---------------- */

function validateReactions() {
  const pack = loadPack('reactions_extended');
  if (!pack) return;
  const entries = Array.isArray(pack) ? pack : pack.entries;
  const seenIds = new Set();
  let withRxno = 0;

  report.push({ level: 'INFO', ctx: 'reactions', msg: `共 ${entries.length} 条` });

  for (const [i, e] of entries.entries()) {
    const ctx = `reactions[${i}] ${e?.id ?? '(无 id)'}`;
    if (typeof e.id !== 'string' || !e.id.trim()) fail(ctx, '缺少 id');
    if (seenIds.has(e.id)) fail(ctx, `id 重复: ${e.id}`);
    seenIds.add(e.id);

    if (e.rxnoId) {
      withRxno++;
      if (!/^RXNO_\d{7}$/.test(e.rxnoId)) {
        warn(ctx, `rxnoId 格式可疑: ${e.rxnoId}`);
      }
      if (!e.rxnoLabel) warn(ctx, 'rxnoId 存在但缺 rxnoLabel');
    }

    if (!e.nameEn) warn(ctx, '缺少 nameEn');
  }

  report.push({
    level: 'INFO',
    ctx: 'reactions',
    msg: `RXNO 标准化覆盖: ${withRxno}/${entries.length}`,
  });

  if (pack.standard && pack.coverage) {
    if (pack.coverage.standardized !== withRxno) {
      warn('reactions', `coverage.standardized (${pack.coverage.standardized}) != 实际 (${withRxno})`);
    }
  }
}

/* ---------------- 主流程 ---------------- */

console.log('Carbene KB validation\n');

if (!FILE_FILTER || FILE_FILTER === 'substances') validateSubstances();
if (!FILE_FILTER || FILE_FILTER === 'templates') validateTemplates();
if (!FILE_FILTER || FILE_FILTER === 'reactions') validateReactions();

// 输出
const order = { INFO: 0, WARN: 1, FAIL: 2 };
report.sort((a, b) => order[a.level] - order[b.level]);

for (const r of report) {
  const tag = r.level === 'INFO' ? '  ' : r.level === 'WARN' ? 'WARN' : 'FAIL';
  if (r.level === 'INFO') console.log(`  ${r.ctx}: ${r.msg}`);
  else console.log(`${tag}  ${r.ctx}: ${r.msg}`);
}

console.log('');
if (errors > 0) {
  console.log(`FAIL  ${errors} 个错误，${warnings} 个警告`);
  process.exit(1);
}
if (warnings > 0 && STRICT) {
  console.log(`FAIL  --strict 模式下 ${warnings} 个警告视为失败`);
  process.exit(1);
}
console.log(`PASS  0 个错误，${warnings} 个警告`);
