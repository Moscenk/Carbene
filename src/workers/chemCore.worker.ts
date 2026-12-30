/**
 * Off-main-thread Web Worker hosting Rust `chem-core` WASM for heavy CPU tasks
 * (batched constitutional isomer enumeration, large-card batch graph analysis,
 * and polymer oligomer expansion) so UI pan/zoom/drag stays at 60 FPS.
 */
import {
  analyzeGraphWasmSync,
  ensureChemCoreWasm,
  enumerateConstitutionalIsomersWasmSync,
  expandPolymerToOligomerWasmSync,
} from '../kernel/chemCoreWasm';
import type { ChemGraph } from '../kernel/types';

type WorkerRequest =
  | { id: number; op: 'analyze_graph'; graph: ChemGraph; perceiveH: boolean }
  | { id: number; op: 'enumerate_isomers'; formula: string; skipCount: number; limit: number }
  | { id: number; op: 'expand_polymer'; graph: ChemGraph; nUnits: number };

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    await ensureChemCoreWasm();
    if (req.op === 'analyze_graph') {
      const res = analyzeGraphWasmSync(req.graph, req.perceiveH);
      self.postMessage({ id: req.id, ok: true, result: res });
      return;
    }
    if (req.op === 'enumerate_isomers') {
      const res = enumerateConstitutionalIsomersWasmSync(req.formula, req.skipCount, req.limit);
      self.postMessage({ id: req.id, ok: true, result: res });
      return;
    }
    if (req.op === 'expand_polymer') {
      const res = expandPolymerToOligomerWasmSync(req.graph, req.nUnits);
      self.postMessage({ id: req.id, ok: true, result: res });
      return;
    }
    self.postMessage({ id: (req as { id: number }).id, ok: false, error: 'Unknown worker op' });
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
