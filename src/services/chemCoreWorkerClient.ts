/**
 * Promise-based client for `chemCore.worker.ts` with automatic sync fallback in Node/SSR.
 */
import {
  analyzeGraphWasmSync,
  enumerateConstitutionalIsomersWasmSync,
  expandPolymerToOligomerWasmSync,
} from '../kernel/chemCoreWasm';
import type { ChemGraph } from '../kernel/types';

let workerInstance: Worker | null = null;
let nextReqId = 1;
const pending = new Map<
  number,
  { resolve: (v: unknown) => void; reject: (e: Error) => void }
>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(
        new URL('../workers/chemCore.worker.ts', import.meta.url),
        { type: 'module' }
      );
      workerInstance.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
        const entry = pending.get(ev.data.id);
        if (!entry) return;
        pending.delete(ev.data.id);
        if (ev.data.ok) entry.resolve(ev.data.result);
        else entry.reject(new Error(ev.data.error || 'chemCore worker failed'));
      };
      workerInstance.onerror = () => {
        for (const entry of pending.values()) {
          entry.reject(new Error('chemCore worker crashed'));
        }
        pending.clear();
        workerInstance = null;
      };
    } catch {
      return null;
    }
  }
  return workerInstance;
}

function callWorker<T>(payload: Record<string, unknown>): Promise<T> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error('Worker unavailable'));
  const id = nextReqId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ id, ...payload });
  });
}

export async function analyzeGraphAsync(graph: ChemGraph, perceiveH = true) {
  try {
    return await callWorker<ReturnType<typeof analyzeGraphWasmSync>>({
      op: 'analyze_graph',
      graph,
      perceiveH,
    });
  } catch {
    return analyzeGraphWasmSync(graph, perceiveH);
  }
}

export async function enumerateIsomersBatchAsync(
  formula: string,
  skipCount: number,
  limit: number
) {
  try {
    return await callWorker<ReturnType<typeof enumerateConstitutionalIsomersWasmSync>>({
      op: 'enumerate_isomers',
      formula,
      skipCount,
      limit,
    });
  } catch {
    return enumerateConstitutionalIsomersWasmSync(formula, skipCount, limit);
  }
}

export async function expandPolymerOligomerAsync(graph: ChemGraph, nUnits: number) {
  try {
    return await callWorker<ReturnType<typeof expandPolymerToOligomerWasmSync>>({
      op: 'expand_polymer',
      graph,
      nUnits,
    });
  } catch {
    return expandPolymerToOligomerWasmSync(graph, nUnits);
  }
}
