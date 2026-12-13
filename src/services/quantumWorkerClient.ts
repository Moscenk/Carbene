import { buildHuckelMoCube } from '../viewer3d/orbitalVolumetric';
import type { ChemGraph } from '../kernel/types';

let workerInstance: Worker | null = null;
let reqSeq = 1;
const pending = new Map<
  number,
  { resolve: (val: string | null) => void; reject: (err: Error) => void }
>();

function getQuantumWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/quantum.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (
      ev: MessageEvent<{ id: number; ok: boolean; result?: string | null; error?: string }>
    ) => {
      const entry = pending.get(ev.data.id);
      if (!entry) return;
      pending.delete(ev.data.id);
      if (ev.data.ok) {
        entry.resolve(ev.data.result ?? null);
      } else {
        entry.reject(new Error(ev.data.error || '量子 Worker 计算失败'));
      }
    };
  }
  return workerInstance;
}

/**
 * 异步在独立 Web Worker 中生成 Hückel HOMO/LUMO 3D 体积 .cube 网格（不阻塞主线程渲染）
 */
export function buildHuckelMoCubeWorker(
  graph: ChemGraph,
  sdf: string,
  mode: 'homo' | 'lumo'
): Promise<string | null> {
  const worker = getQuantumWorker();
  if (!worker) {
    return Promise.resolve(buildHuckelMoCube(graph, sdf, mode));
  }
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve, reject });
    worker.postMessage({
      id,
      type: 'build-huckel-cube',
      payload: { graph, sdf, mode },
    });
  });
}
