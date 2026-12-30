import rawConstitutionalIsomers from '../data/constitutional_isomers.json';
import { enumerateConstitutionalIsomersWasmSync, parseSmilesWasmSync } from './chemCoreWasm';
import { enumerateIsomersBatchAsync } from '../services/chemCoreWorkerClient';
import { computeMolWlHash } from './molHashCache';

function isomerCanonicalKey(smiles: string): string {
  const g = parseSmilesWasmSync(smiles, 'iso-key', false);
  return g ? computeMolWlHash(g) : smiles;
}

/**
 * Thin TypeScript wrapper for constitutional isomer enumeration.
 * Curated common formulas serve exact Chinese names first; all arbitrary neutral
 * organic formulas (C/H/N/O/S/P/F/Cl/Br/I) delegate to pure-Rust `crates/chem-core/src/isomers.rs`
 * via WASM with batched continuation (50 / 100 / 200) and WL canonical deduplication.
 */

export type IsomerBatchSize = 50 | 100 | 200;

export interface ConstitutionalIsomerEntry {
  smiles: string;
  nameZh: string;
  categoryZh: string;
  noteZh?: string;
}

export interface ConstitutionalIsomerQueryResult {
  formula: string;
  entries: ConstitutionalIsomerEntry[];
  source: 'curated-table' | 'tree-enumerated' | 'general-enumerator' | 'mixed' | 'unsupported';
  verifiedCountNote: string;
  exhausted?: boolean;
}

export interface ConstitutionalIsomerBatchResult {
  entries: ConstitutionalIsomerEntry[];
  totalYielded: number;
  exhausted: boolean;
  pausedByStepBudget: boolean;
  source: 'curated-table' | 'general-enumerator' | 'mixed' | 'unsupported';
  noteZh: string;
}

export interface ConstitutionalIsomerSession {
  formula: string;
  nextBatch: (batchSize: number) => ConstitutionalIsomerBatchResult;
  nextBatchAsync: (batchSize: number) => Promise<ConstitutionalIsomerBatchResult>;
  getTotalYielded: () => number;
  isExhausted: () => boolean;
}

const CONSTITUTIONAL_ISOMER_TABLE: Record<string, ConstitutionalIsomerEntry[]> =
  rawConstitutionalIsomers as unknown as Record<string, ConstitutionalIsomerEntry[]>;

export function createConstitutionalIsomerSession(formula: string): ConstitutionalIsomerSession {
  const clean = formula.replace(/\s+/g, '');
  const curated = CONSTITUTIONAL_ISOMER_TABLE[clean] ?? [];
  const seenSmiles = new Set<string>();
  let curatedIdx = 0;
  let rustSkip = 0;
  let totalYielded = 0;
  let exhausted = false;
  let usedCurated = false;
  let usedGeneral = false;

  return {
    formula: clean,
    nextBatch(batchSize: number): ConstitutionalIsomerBatchResult {
      const target = Math.max(1, Math.min(200, Math.round(batchSize || 50)));
      if (exhausted) {
        return {
          entries: [],
          totalYielded,
          exhausted: true,
          pausedByStepBudget: false,
          source: usedCurated && usedGeneral ? 'mixed' : usedCurated ? 'curated-table' : usedGeneral ? 'general-enumerator' : 'unsupported',
          noteZh: `分子式 ${clean} 枚举已完成（累计 ${totalYielded} 种去重结构）。`,
        };
      }

      const entries: ConstitutionalIsomerEntry[] = [];
      let paused = false;
      let noteZh = '';

      // 1. Emit curated named entries first
      while (curatedIdx < curated.length && entries.length < target) {
        const item = curated[curatedIdx++];
        const ck = isomerCanonicalKey(item.smiles);
        if (!seenSmiles.has(ck)) {
          seenSmiles.add(ck);
          entries.push(item);
          usedCurated = true;
          totalYielded++;
        }
      }

      // 2. Delegate general multigraph enumeration to pure-Rust `chem-core::isomers`
      let rustExhausted = false;
      if (entries.length < target) {
        const need = target - entries.length;
        // Over-fetch slightly only when curated entries could overlap
        const fetchLimit = Math.min(200, need + Math.min(curated.length, 20));
        const res = enumerateConstitutionalIsomersWasmSync(clean, rustSkip, fetchLimit);
        if (!res) {
          exhausted = true;
          noteZh =
            curated.length > 0
              ? `已返回 ${totalYielded} 种精编常见异构体（WASM 枚举器尚未就绪）。`
              : `暂未加载 Rust/WASM 构造异构体枚举器，请稍候重试。`;
        } else {
          usedGeneral = usedGeneral || res.entries.length > 0;
          noteZh = res.noteZh;
          paused = res.pausedByStepBudget;
          rustExhausted = res.exhausted;
          let consumed = 0;
          for (const e of res.entries) {
            consumed++;
            if (entries.length >= target) break;
            const ek = isomerCanonicalKey(e.smiles);
            if (!seenSmiles.has(ek)) {
              seenSmiles.add(ek);
              entries.push({
                smiles: e.smiles,
                nameZh: e.nameZh,
                categoryZh: e.categoryZh,
                ...(e.noteZh ? { noteZh: e.noteZh } : {}),
              });
              totalYielded++;
            }
          }
          rustSkip += consumed;
          if (rustExhausted && consumed >= res.entries.length) {
            exhausted = true;
          }
        }
      }

      const source: ConstitutionalIsomerBatchResult['source'] =
        usedCurated && usedGeneral
          ? 'mixed'
          : usedCurated
            ? 'curated-table'
            : usedGeneral
              ? 'general-enumerator'
              : 'unsupported';

      return {
        entries,
        totalYielded,
        exhausted,
        pausedByStepBudget: paused && !exhausted,
        source,
        noteZh:
          noteZh ||
          (exhausted
            ? `分子式 ${clean} 枚举已完成（共 ${totalYielded} 种去重结构）。`
            : `分子式 ${clean} 本批输出 ${entries.length} 种（累计 ${totalYielded} 种），可继续枚举。`),
      };
    },
    async nextBatchAsync(batchSize: number): Promise<ConstitutionalIsomerBatchResult> {
      const target = Math.max(1, Math.min(200, Math.round(batchSize || 50)));
      if (exhausted) {
        return {
          entries: [],
          totalYielded,
          exhausted: true,
          pausedByStepBudget: false,
          source: usedCurated && usedGeneral ? 'mixed' : usedCurated ? 'curated-table' : usedGeneral ? 'general-enumerator' : 'unsupported',
          noteZh: `分子式 ${clean} 枚举已完成（累计 ${totalYielded} 种去重结构）。`,
        };
      }
      const entries: ConstitutionalIsomerEntry[] = [];
      let paused = false;
      let noteZh = '';
      while (curatedIdx < curated.length && entries.length < target) {
        const item = curated[curatedIdx++];
        const ck = isomerCanonicalKey(item.smiles);
        if (!seenSmiles.has(ck)) {
          seenSmiles.add(ck);
          entries.push(item);
          usedCurated = true;
          totalYielded++;
        }
      }
      if (entries.length < target) {
        const need = target - entries.length;
        const fetchLimit = Math.min(200, need + Math.min(curated.length, 20));
        const res = await enumerateIsomersBatchAsync(clean, rustSkip, fetchLimit);
        if (!res) {
          exhausted = true;
          noteZh =
            curated.length > 0
              ? `已返回 ${totalYielded} 种精编常见异构体（WASM 枚举器尚未就绪）。`
              : `暂未加载 Rust/WASM 构造异构体枚举器，请稍候重试。`;
        } else {
          usedGeneral = usedGeneral || res.entries.length > 0;
          noteZh = res.noteZh;
          paused = res.pausedByStepBudget;
          let consumed = 0;
          for (const e of res.entries) {
            consumed++;
            if (entries.length >= target) break;
            const ek = isomerCanonicalKey(e.smiles);
            if (!seenSmiles.has(ek)) {
              seenSmiles.add(ek);
              entries.push({
                smiles: e.smiles,
                nameZh: e.nameZh,
                categoryZh: e.categoryZh,
                ...(e.noteZh ? { noteZh: e.noteZh } : {}),
              });
              totalYielded++;
            }
          }
          rustSkip += consumed;
          if (res.exhausted && consumed >= res.entries.length) {
            exhausted = true;
          }
        }
      }
      const source: ConstitutionalIsomerBatchResult['source'] =
        usedCurated && usedGeneral
          ? 'mixed'
          : usedCurated
            ? 'curated-table'
            : usedGeneral
              ? 'general-enumerator'
              : 'unsupported';
      return {
        entries,
        totalYielded,
        exhausted,
        pausedByStepBudget: paused && !exhausted,
        source,
        noteZh:
          noteZh ||
          (exhausted
            ? `分子式 ${clean} 枚举已完成（共 ${totalYielded} 种去重结构）。`
            : `分子式 ${clean} 本批输出 ${entries.length} 种（累计 ${totalYielded} 种），可继续枚举。`),
      };
    },
    getTotalYielded: () => totalYielded,
    isExhausted: () => exhausted,
  };
}

/** 兼容旧调用：返回指定上限的首批构造异构体查询结果 */
export function queryConstitutionalIsomers(formula: string, limit = 50): ConstitutionalIsomerQueryResult {
  const session = createConstitutionalIsomerSession(formula);
  const batch = session.nextBatch(limit);
  return {
    formula: session.formula,
    entries: batch.entries,
    source: batch.source,
    verifiedCountNote: batch.noteZh,
    exhausted: batch.exhausted,
  };
}
