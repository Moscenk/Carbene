import type { ChemGraph } from '../kernel/types';

let workerInstance: Worker | null = null;
let reqSeq = 1;
const pending = new Map<
  number,
  { resolve: (val: unknown) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/ocl.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (
      ev: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>
    ) => {
      const entry = pending.get(ev.data.id);
      if (!entry) return;
      pending.delete(ev.data.id);
      if (ev.data.ok && ev.data.result !== undefined) {
        entry.resolve(ev.data.result);
      } else {
        entry.reject(new Error(ev.data.error || 'L0 Worker 计算失败'));
      }
    };
  }
  return workerInstance;
}

export function smilesTo2DMolfileWorker(smiles: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ id, type: 'smiles-to-2d', payload: smiles });
  });
}

export function molfileTo3DSdfWorker(molfile2d: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ id, type: 'mol-to-3d', payload: molfile2d });
  });
}

export function clean2DGraphWorker(
  graph: ChemGraph
): Promise<Record<number, [number, number]>> {
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({
      id,
      type: 'clean-2d',
      payload: {
        atoms: graph.atoms.map((a) => ({
          id: a.id,
          atomic_num: a.atomic_num,
          formal_charge: a.formal_charge,
          radical_electrons: a.radical_electrons,
        })),
        bonds: graph.bonds.map((b) => ({
          from: b.from,
          to: b.to,
          order: b.order,
        })),
      },
    });
  });
}

export function graphToSmilesWorker(graph: ChemGraph): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({
      id,
      type: 'graph-to-smiles',
      payload: {
        atoms: graph.atoms.map((a) => ({
          id: a.id,
          atomic_num: a.atomic_num,
          formal_charge: a.formal_charge,
          radical_electrons: a.radical_electrons,
        })),
        bonds: graph.bonds.map((b) => ({
          from: b.from,
          to: b.to,
          order: b.order,
        })),
      },
    });
  });
}
