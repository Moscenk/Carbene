import type { OclSanitizeResult } from '../kernel/chemSanitizer';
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
    workerInstance.onerror = (ev) => {
      const msg = ev.message || 'L0 Worker 启动或运行异常';
      for (const [, entry] of pending) {
        entry.reject(new Error(msg));
      }
      pending.clear();
      workerInstance = null;
    };
  }
  return workerInstance;
}

async function smilesTo2DMolfileMainThread(smiles: string): Promise<string> {
  const [{ Molecule }, { refineOclMolecule2DLayout }, { repairOclMacrocycleKekule }] = await Promise.all([
    import('openchemlib'),
    import('../editor2d/geometry'),
    import('./oclMacrocycleRepair'),
  ]);
  const mol = Molecule.fromSmiles(smiles);
  if (mol && mol.getAllAtoms() === 1 && /^\[[A-Z][a-z]?\]$/.test(smiles.trim())) {
    mol.setAtomAbnormalValence(0, 0);
  }
  if (mol) repairOclMacrocycleKekule(Molecule, mol, smiles);
  mol.inventCoordinates();
  refineOclMolecule2DLayout(Molecule, mol);
  return mol.toMolfile();
}

export async function smilesTo2DMolfileWorker(smiles: string): Promise<string> {
  if (typeof Worker === 'undefined') {
    return smilesTo2DMolfileMainThread(smiles);
  }
  try {
    return await new Promise<string>((resolve, reject) => {
      const id = reqSeq++;
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error('smiles-to-2d worker timeout'));
        }
      }, 2500);
      pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val as string);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      getWorker().postMessage({ id, type: 'smiles-to-2d', payload: smiles });
    });
  } catch {
    return smilesTo2DMolfileMainThread(smiles);
  }
}

export function molfileTo3DSdfWorker(molfile2d: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ id, type: 'mol-to-3d', payload: molfile2d });
  });
}

export async function clean2DGraphWorker(
  graph: ChemGraph
): Promise<Record<number, [number, number]>> {
  const payload = {
    atoms: graph.atoms.map((a) => ({
      id: a.id,
      atomic_num: a.atomic_num,
      formal_charge: a.formal_charge,
      radical_electrons: a.radical_electrons,
      pos_2d: a.pos_2d,
    })),
    bonds: graph.bonds.map((b) => ({
      from: b.from,
      to: b.to,
      order: b.order,
      stereo: b.stereo,
    })),
  };
  if (typeof Worker === 'undefined') {
    const [{ Molecule }, { clean2DCoordinatesWithOcl }, { computeCageLayoutCoords }] = await Promise.all([
      import('openchemlib'),
      import('../editor2d/geometry'),
      import('../editor2d/cageLayoutTemplates'),
    ]);
    return clean2DCoordinatesWithOcl(Molecule, payload, computeCageLayoutCoords);
  }
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({
      id,
      type: 'clean-2d',
      payload,
    });
  });
}

export interface OclChemAnalysisResult {
  canonicalSmiles: string;
  cipAtoms: Array<{ atomId: number; label: 'R' | 'S' | 'r' | 's' }>;
  cipBonds: Array<{ bondId: number; label: 'E' | 'Z' }>;
  cLogP: number;
  cLogS: number;
  tpsa: number;
  rotatableBonds: number;
  hbd: number;
  hba: number;
  stereoCenterCount: number;
  diastereotopicIds: Record<number, string>;
  hoseCodes: Record<number, string[]>;
}

export function analyzeChemWorker(graph: ChemGraph): Promise<OclChemAnalysisResult> {
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({
      id,
      type: 'analyze-chem',
      payload: {
        atoms: graph.atoms.map((a) => ({
          id: a.id,
          atomic_num: a.atomic_num,
          formal_charge: a.formal_charge,
          radical_electrons: a.radical_electrons,
          pos_2d: a.pos_2d,
        })),
        bonds: graph.bonds.map((b) => ({
          id: b.id,
          from: b.from,
          to: b.to,
          order: b.order,
          stereo: b.stereo,
        })),
      },
    });
  });
}

export function sanitizeStereoGraphWorker(
  graph: ChemGraph,
  racemic = false
): Promise<OclSanitizeResult> {
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({
      id,
      type: 'sanitize-stereo',
      payload: { graph, racemic },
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
          pos_2d: a.pos_2d,
        })),
        bonds: graph.bonds.map((b) => ({
          from: b.from,
          to: b.to,
          order: b.order,
          stereo: b.stereo,
        })),
      },
    });
  });
}

export function batchSubstructureFilterWorker(
  querySmiles: string,
  items: Array<{ index: number; molfile: string }>
): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const id = reqSeq++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({
      id,
      type: 'batch-substructure-filter',
      payload: { querySmiles, items },
    });
  });
}
