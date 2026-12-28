/**
 * 熔沸点与 25 °C 相态（s/l/g）纯第一性原理估算基准评测脚本（零查表、零硬编码）
 * 从本地 carbene_core.sqlite 抽样 + 12 大类代表性标准实测分子，全面评测估算层 MAE / RMSE / 25°C 相态准确率。
 */
import { DatabaseSync } from 'node:sqlite';
import OCL from 'openchemlib';
import { parseV2000MolfileLocal } from '../src/kernel/dagAndExport';
import { analyzeGraphLocal } from '../src/kernel/localKernel';
import { ensureChemCoreWasm } from '../src/kernel/chemCoreWasm';
import {
  clearPhyschemGnnCache,
  resolvePhysicalState,
} from '../src/kernel/physicalStateEngine';
import type { ChemGraph } from '../src/kernel/types';

await ensureChemCoreWasm();
clearPhyschemGnnCache();

function parseTemp(s: string | null | undefined, isBp = false): number | null {
  if (!s || s === '—') return null;
  if (/分解|升华|decomp|subl|溶液|水合物|一水|二水|三水|四水|五水|六水|七水|八水|九水|十水|hydrate/i.test(s)) {
    return null;
  }
  if (isBp && /mmHg|Torr|hPa|kPa|\bPa\b|mbar|减压/i.test(s)) {
    return null;
  }
  const range = /(-?\d+(?:\.\d+)?)\s*[–-]\s*(-?\d+(?:\.\d+)?)/.exec(String(s));
  if (range) {
    const a = parseFloat(range[1]);
    const b = parseFloat(range[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) return (a + b) * 0.5;
  }
  const m = String(s).match(/(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return Number.isFinite(v) && v > -272 && v < 4000 ? v : null;
}

function classify(g: ChemGraph, smi: string): string {
  const zs = new Set<number>(g.atoms.map((a) => a.atomic_num));
  const metals = [3, 4, 11, 12, 13, 19, 20, 22, 23, 24, 25, 26, 27, 28, 29, 30, 47, 56, 79, 80, 82];
  if (metals.some((m) => zs.has(m))) return 'Metal/Salt';
  if (!zs.has(6)) return 'Inorganic-Cov';
  if (g.atoms.some((a) => a.formal_charge !== 0)) return 'Charged-Org';
  if (zs.has(9) || zs.has(17) || zs.has(35) || zs.has(53)) return 'Organohalide';
  if (zs.has(15) || zs.has(16) || zs.has(14)) return 'Org-P/S/Si';
  if (zs.has(7) && zs.has(8)) return 'Org-N+O';
  if (zs.has(7)) return 'Org-N';
  if (zs.has(8)) {
    if (/C\(=O\)O($|[^C])|OC\(=O\)/.test(smi)) return 'Acid/Ester';
    return 'Org-O';
  }
  const ringCount = g.bonds.length - g.atoms.length + 1;
  if (ringCount <= 0) return 'Acyclic-HC';
  if (g.atoms.some((a) => a.is_aromatic) || /[a-z]/.test(smi)) return 'Aromatic-HC';
  return 'Cyclic-HC';
}

const extra: Array<{ name: string; smi: string; mp: number | null; bp: number | null }> = [
  // 非交替 / 稠环 / 多环芳烃
  { name: '薁', smi: 'c1ccc2cccc2cc1', mp: 99.5, bp: 242 },
  { name: '萘', smi: 'c1ccc2ccccc2c1', mp: 80.3, bp: 218 },
  { name: '蒽', smi: 'c1ccc2cc3ccccc3cc2c1', mp: 216, bp: 340 },
  { name: '菲', smi: 'c1ccc2c(c1)ccc3ccccc23', mp: 100, bp: 340 },
  { name: '芘', smi: 'c1cc2ccc3cccc4ccc(c1)c2c34', mp: 151, bp: 404 },
  { name: '荧蒽', smi: 'c1ccc2c(c1)-c3cccc4cccc2c34', mp: 110.8, bp: 384 },
  { name: '芴', smi: 'c1ccc2c(c1)Cc3ccccc32', mp: 116, bp: 295 },
  { name: '茚', smi: 'C1=Cc2ccccc2C1', mp: -1.8, bp: 182 },
  { name: '联苯', smi: 'c1ccc(cc1)c2ccccc2', mp: 69.2, bp: 255 },
  { name: '六螺烯', smi: 'c1ccc2c(c1)ccc3c2ccc4c3ccc5c4ccc6ccccc56', mp: 232, bp: null },
  { name: '咔唑', smi: 'c1ccc2c(c1)[nH]c3ccccc23', mp: 245, bp: 355 },
  { name: '二苯并呋喃', smi: 'c1ccc2c(c1)c3ccccc3o2', mp: 83, bp: 287 },
  // 笼状 / 支链 / 高对称
  { name: '新戊烷', smi: 'CC(C)(C)C', mp: -16.6, bp: 9.5 },
  { name: '异辛烷', smi: 'CC(C)CC(C)(C)C', mp: -107.4, bp: 99.2 },
  { name: '金刚烷', smi: 'C1C2CC3CC1CC(C2)C3', mp: 270, bp: 190 },
  { name: '降冰片烷', smi: 'C1CC2CCC1C2', mp: 87, bp: 105 },
  { name: '樟脑', smi: 'CC1(C)C2CCC1(C)C(=O)C2', mp: 175, bp: 209 },
  { name: '环己烷', smi: 'C1CCCCC1', mp: 6.5, bp: 80.7 },
  { name: '环戊烷', smi: 'C1CCCC1', mp: -93.9, bp: 49.3 },
  // 邻/对位异构体 & 分子内氢键
  { name: '水杨酸', smi: 'OC(=O)c1ccccc1O', mp: 158.6, bp: 211 },
  { name: '对羟基苯甲酸', smi: 'OC(=O)c1ccc(O)cc1', mp: 214.5, bp: null },
  { name: '邻硝基苯酚', smi: 'Oc1ccccc1[N+](=O)[O-]', mp: 45, bp: 216 },
  { name: '对硝基苯酚', smi: 'Oc1ccc(cc1)[N+](=O)[O-]', mp: 114, bp: 279 },
  { name: '邻苯二酚', smi: 'Oc1ccccc1O', mp: 105, bp: 245.5 },
  { name: '对苯二酚', smi: 'Oc1ccc(O)cc1', mp: 172, bp: 287 },
  { name: '对二甲苯', smi: 'Cc1ccc(C)cc1', mp: 13.3, bp: 138.4 },
  { name: '间二甲苯', smi: 'Cc1cccc(C)c1', mp: -47.9, bp: 139.1 },
  { name: '均三甲苯', smi: 'Cc1cc(C)cc(C)c1', mp: -44.7, bp: 164.7 },
  { name: '六甲苯', smi: 'Cc1c(C)c(C)c(C)c(C)c1C', mp: 166, bp: 264 },
  // 酰胺 / 尿素 / 二酸 / 糖醇
  { name: '草酸', smi: 'OC(=O)C(=O)O', mp: 189.5, bp: null },
  { name: '丁二酸', smi: 'OC(=O)CCC(=O)O', mp: 185, bp: 235 },
  { name: '己二酸', smi: 'OC(=O)CCCCC(=O)O', mp: 152, bp: 337.5 },
  { name: '苯甲酸', smi: 'OC(=O)c1ccccc1', mp: 122.4, bp: 249.2 },
  { name: '尿素', smi: 'NC(=O)N', mp: 133, bp: null },
  { name: '乙酰胺', smi: 'CC(=O)N', mp: 80, bp: 221 },
  { name: 'DMF', smi: 'CN(C)C=O', mp: -61, bp: 153 },
  { name: '苯甲酰胺', smi: 'NC(=O)c1ccccc1', mp: 128, bp: 288 },
  { name: '乙酰苯胺', smi: 'CC(=O)Nc1ccccc1', mp: 114.3, bp: 304 },
  { name: '甘油', smi: 'OCC(O)CO', mp: 17.8, bp: 290 },
  // 卤代 / 全氟 / 无机共价
  { name: '全氟己烷', smi: 'FC(F)(F)C(F)(F)C(F)(F)C(F)(F)C(F)(F)C(F)(F)F', mp: -87, bp: 56.6 },
  { name: '全氟苯', smi: 'Fc1c(F)c(F)c(F)c(F)c1F', mp: 5.1, bp: 80.2 },
  { name: '六氯苯', smi: 'Clc1c(Cl)c(Cl)c(Cl)c(Cl)c1Cl', mp: 231, bp: 325 },
  { name: '对二氯苯', smi: 'Clc1ccc(Cl)cc1', mp: 53.5, bp: 174 },
  { name: '三硫化四磷', smi: 'S1P2SP3P2P1S3', mp: 172, bp: 408 },
  { name: '六氟化硫', smi: 'FS(F)(F)(F)(F)F', mp: -50.8, bp: -63.8 },
  { name: '三氯化磷', smi: 'ClP(Cl)Cl', mp: -93.6, bp: 76.1 },
  { name: '氯化亚砜', smi: 'O=S(Cl)Cl', mp: -104.5, bp: 74.6 },
  { name: '四氯化钛', smi: 'Cl[Ti](Cl)(Cl)Cl', mp: -24.1, bp: 136.4 },
  { name: '四氯化锡', smi: 'Cl[Sn](Cl)(Cl)Cl', mp: -33, bp: 114.1 },
  { name: '三氟化硼', smi: 'FB(F)F', mp: -126.8, bp: -100.3 },
];

type Item = { name: string; smi: string; mp: number | null; bp: number | null };
const items: Item[] = [];
const seen = new Set<string>();
for (const e of extra) {
  items.push(e);
  seen.add(e.smi);
}

try {
  const db = new DatabaseSync('D:/Carbene/data/kb/carbene_core.sqlite', { readOnly: true });
  const rows = db
    .prepare(
      "SELECT name_zh, name_en, smiles, mp_c, bp_c FROM substances WHERE smiles != '' AND (mp_c != '—' OR bp_c != '—') LIMIT 800"
    )
    .all() as Array<{ name_zh: string; name_en: string; smiles: string; mp_c: string; bp_c: string }>;
  for (const r of rows) {
    if (items.length >= 350) break;
    const smi = String(r.smiles || '').trim();
    if (!smi || seen.has(smi)) continue;
    const mp = parseTemp(r.mp_c, false);
    const bp = parseTemp(r.bp_c, true);
    if (mp === null && bp === null) continue;
    seen.add(smi);
    items.push({ name: r.name_zh || r.name_en, smi, mp, bp });
  }
} catch (err) {
  console.warn('SQLite skip:', err instanceof Error ? err.message : String(err));
}

const byCls = new Map<
  string,
  {
    mpErrs: number[];
    bpErrs: number[];
    phaseOk: number;
    phaseTot: number;
    worst: Array<{ name: string; err: number; pred: number; ref: number; kind: string }>;
  }
>();
const allMpErr: number[] = [];
const allBpErr: number[] = [];
let allPhaseOk = 0;
let allPhaseTot = 0;

for (const it of items) {
  try {
    const m = OCL.Molecule.fromSmiles(it.smi);
    m.inventCoordinates();
    const [, raw] = parseV2000MolfileLocal(m.toMolfile(), 'bench');
    const g = analyzeGraphLocal(raw as unknown as ChemGraph, true).graph;
    if (g.atoms.length === 0) continue;
    // 强制绕过 L1 实测表仅评测估算器：目前先过滤 source === 'estimated'
    const st = resolvePhysicalState(g, 298.15, 'neat', '__UNLISTED_BENCH__');
    if (st.source !== 'estimated') continue;
    const cls = classify(g, it.smi);
    if (!byCls.has(cls)) {
      byCls.set(cls, { mpErrs: [], bpErrs: [], phaseOk: 0, phaseTot: 0, worst: [] });
    }
    const rec = byCls.get(cls)!;
    if (it.mp !== null && st.mpC !== null) {
      const e = Math.abs(st.mpC - it.mp);
      rec.mpErrs.push(e);
      allMpErr.push(e);
      rec.worst.push({ name: it.name, err: e, pred: st.mpC, ref: it.mp, kind: 'mp' });
    }
    if (it.bp !== null && st.bpC !== null) {
      const e = Math.abs(st.bpC - it.bp);
      rec.bpErrs.push(e);
      allBpErr.push(e);
      rec.worst.push({ name: it.name, err: e, pred: st.bpC, ref: it.bp, kind: 'bp' });
    }
    if (it.mp !== null) {
      const trueState = 25 < it.mp ? 's' : it.bp !== null && 25 >= it.bp ? 'g' : 'l';
      rec.phaseTot += 1;
      allPhaseTot += 1;
      if (st.state === trueState) {
        rec.phaseOk += 1;
        allPhaseOk += 1;
      }
    }
  } catch {
    // skip unparseable
  }
}

const mae = (a: number[]) => (a.length ? (a.reduce((s, x) => s + x, 0) / a.length).toFixed(1) : '-');
const rmse = (a: number[]) =>
  a.length ? Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length).toFixed(1) : '-';

console.log(
  `OVERALL (estimated-only): nMp=${allMpErr.length} MpMAE=${mae(allMpErr)}°C (RMSE=${rmse(allMpErr)}) | nBp=${allBpErr.length} BpMAE=${mae(allBpErr)}°C (RMSE=${rmse(allBpErr)}) | 25C Phase=${allPhaseOk}/${allPhaseTot} (${((100 * allPhaseOk) / Math.max(1, allPhaseTot)).toFixed(1)}%)`
);
for (const [cls, rec] of [...byCls.entries()].sort((a, b) => b[1].mpErrs.length - a[1].mpErrs.length)) {
  const topW = rec.worst
    .sort((a, b) => b.err - a.err)
    .slice(0, 4)
    .map((w) => `${w.name}(${w.kind}:${w.pred}/${w.ref})`)
    .join(', ');
  console.log(
    `  [${cls}] MpMAE=${mae(rec.mpErrs)}(n=${rec.mpErrs.length}) BpMAE=${mae(rec.bpErrs)}(n=${rec.bpErrs.length}) Phase=${rec.phaseOk}/${rec.phaseTot} | worst: ${topW}`
  );
}
