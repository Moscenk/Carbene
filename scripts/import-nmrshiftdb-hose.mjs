/**
 * 将外部 NMRShiftDB2 / cheminfo/nmr-predictor 数据包转换为 Carbene data/nmr/ 标准 JSON 格式。
 * 用法：
 *   node scripts/import-nmrshiftdb-hose.mjs <input.json> [output.json]
 * 支持输入格式：
 *   1. cheminfo/nmr-predictor 格式（含 { "1": { hose: { mean, sd, nb } }, ... } 或扁平 hose -> { mean, std, n }）
 *   2. Carbene 标准格式（{ h1: { hose: { mean, std, n } }, c13: { hose: { mean, std, n } } }）
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [, , inputPath, outputPath = 'data/nmr/nmrshiftdb2_hose.json'] = process.argv;
if (!inputPath) {
  console.error('Usage: node scripts/import-nmrshiftdb-hose.mjs <input.json> [output.json]');
  process.exit(1);
}

const raw = JSON.parse(readFileSync(inputPath, 'utf8'));

function flattenTable(node, target) {
  if (!node || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    if (v && typeof v === 'object' && ('mean' in v || 'median' in v)) {
      const mean = Number(v.mean ?? v.median);
      if (!Number.isFinite(mean)) continue;
      target[k] = {
        mean: Number(mean.toFixed(2)),
        std: Number(Number(v.std ?? v.sd ?? 0).toFixed(2)),
        n: Number(v.n ?? v.nb ?? 1),
      };
    } else if (v && typeof v === 'object') {
      flattenTable(v, target);
    }
  }
}

const h1 = {};
const c13 = {};
if (raw.h1 || raw.c13) {
  flattenTable(raw.h1, h1);
  flattenTable(raw.c13, c13);
} else if (raw['1H'] || raw['13C']) {
  flattenTable(raw['1H'], h1);
  flattenTable(raw['13C'], c13);
} else {
  // 默认作为 13C HOSE 表导入（nmr-predictor 单核表）
  flattenTable(raw, c13);
}

const result = {
  version: '1.0.0',
  source: `Imported NMRShiftDB2/nmr-predictor (${path.basename(inputPath)})`,
  h1,
  c13,
};

mkdirSync(path.dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(result));
console.log(
  `[import-nmrshiftdb-hose] Exported ${Object.keys(h1).length} 1H & ${Object.keys(c13).length} 13C HOSE entries -> ${outputPath}`
);
