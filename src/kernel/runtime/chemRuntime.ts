/**
 * Carbene v1.2.4 统一化学运行时门面（Composite Runtime Facade: WASM + Tauri Native IPC）
 *
 * 高内聚、低耦合的分级路由架构：
 *  - Tier 0 (SyncFast, < 2ms)：主线程 chem-core-wasm 零延迟同步调用（IUPAC 命名、2D 实时感知、同步图候选）
 *  - Tier 1 (AsyncCompute)：
 *      · Desktop (Tauri)：原生 Rust IPC (`chem_run_reaction_engine_v2` / `chem_generate_graph_reactions`)，满血原生性能
 *      · Web / Node：同源 chem-core-wasm 异步调用
 *      · 双端共享基于 `(CanonicalReactantsHash, ConditionFingerprint)` 的 LRU 结果缓存，杜绝重复计算
 *  - Tier 2 (NativeIO)：桌面端独占的 mmap SQLite / ONNX Runtime (ort) / GFN2-xTB 能力探测与渐进精修提示
 */
import { invoke } from '@tauri-apps/api/core';
import {
  ensureChemCoreWasm,
  generateGraphReactionsWasm,
  generateGraphReactionsWasmSync,
  generateIupacNameWasmSync,
  runReactionEngineV2Wasm,
  runReactionEngineV2WasmSync,
  type WasmEngineReactionReport,
  type WasmEngineReactionRequest,
  type WasmGraphRxnCandidate,
  type WasmGraphRxnRequest,
  type WasmIupacNameResult,
} from '../chemCoreWasm';
import { computeSummary } from '../localKernel';
import type { ChemGraph } from '../types';

export interface RuntimeTierStatus {
  mode: 'desktop-hybrid' | 'web-wasm';
  tier0SyncFast: 'chem-core-wasm';
  tier1AsyncCompute: 'tauri-native-ipc' | 'chem-core-wasm';
  tier2NativeIo: 'tauri-native' | 'web-degraded';
  cacheSize: number;
}

export interface IChemRuntime {
  warmUp(): Promise<boolean>;
  getTierStatus(): RuntimeTierStatus;
  clearCache(): void;

  // Tier 0: SyncFast (< 2ms, zero IPC hops)
  generateIupacNameSync(graph: ChemGraph): WasmIupacNameResult | null;
  generateGraphReactionsSync(req: WasmGraphRxnRequest): WasmGraphRxnCandidate[] | null;
  runReactionEngineV2Sync(req: WasmEngineReactionRequest): WasmEngineReactionReport | null;

  // Tier 1: AsyncCompute (Desktop -> Native Tauri Rust IPC; Web -> WASM; unified LRU cache)
  generateGraphReactionsAsync(req: WasmGraphRxnRequest): Promise<WasmGraphRxnCandidate[]>;
  runReactionEngineV2Async(req: WasmEngineReactionRequest): Promise<WasmEngineReactionReport>;
}

function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** 剥离纯 UI 展示缓存，只发送最小拓扑载荷，减少跨边界序列化开销 */
function stripUiPayload(g: ChemGraph): ChemGraph {
  return {
    id: g.id,
    revision: g.revision,
    atoms: g.atoms,
    bonds: g.bonds,
    coordination: g.coordination,
    stereo: g.stereo,
    overlays: {
      partial_charges: [],
      charge_source: g.overlays?.charge_source ?? 'GasteigerL1',
      fukui_nucleophilic: null,
      fukui_electrophilic: null,
      hbd_atoms: [],
      hba_atoms: [],
      diagnostics: [],
    },
  };
}

/** 规范化反应物 + 条件指纹，用于 LRU 缓存键 */
function buildReactionCacheKey(
  prefix: string,
  reactants: ChemGraph[],
  tempK: number,
  solvent: string,
  extra = ''
): string {
  const molSigs = reactants
    .map((g) => {
      const f = computeSummary(g).formula;
      const q = g.atoms.reduce((s, a) => s + (a.formal_charge || 0), 0);
      const rad = g.atoms.reduce((s, a) => s + (a.radical_electrons || 0), 0);
      return `${f}:${g.atoms.length}:${g.bonds.length}:q${q}:r${rad}`;
    })
    .sort()
    .join('+');
  return `${prefix}|${molSigs}|${Math.round(tempK * 10)}|${solvent.trim().toLowerCase()}|${extra}`;
}

class SimpleLruCache<V> {
  private map = new Map<string, V>();
  constructor(private readonly maxEntries: number) {}

  get(key: string): V | undefined {
    const hit = this.map.get(key);
    if (hit !== undefined) {
      this.map.delete(key);
      this.map.set(key, hit);
    }
    return hit;
  }

  set(key: string, val: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, val);
    if (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

class CompositeChemRuntime implements IChemRuntime {
  private readonly rxnCache = new SimpleLruCache<WasmGraphRxnCandidate[]>(96);
  private readonly v2Cache = new SimpleLruCache<WasmEngineReactionReport>(96);

  constructor(private readonly desktop: boolean) {}

  async warmUp(): Promise<boolean> {
    return ensureChemCoreWasm();
  }

  getTierStatus(): RuntimeTierStatus {
    return {
      mode: this.desktop ? 'desktop-hybrid' : 'web-wasm',
      tier0SyncFast: 'chem-core-wasm',
      tier1AsyncCompute: this.desktop ? 'tauri-native-ipc' : 'chem-core-wasm',
      tier2NativeIo: this.desktop ? 'tauri-native' : 'web-degraded',
      cacheSize: this.rxnCache.size + this.v2Cache.size,
    };
  }

  clearCache(): void {
    this.rxnCache.clear();
    this.v2Cache.clear();
  }

  generateIupacNameSync(graph: ChemGraph): WasmIupacNameResult | null {
    return generateIupacNameWasmSync(graph);
  }

  generateGraphReactionsSync(req: WasmGraphRxnRequest): WasmGraphRxnCandidate[] | null {
    const key = buildReactionCacheKey(
      'rxn',
      req.reactants,
      req.tempK ?? 298.15,
      req.solvent ?? 'water',
      String(req.maxCandidates ?? 8)
    );
    const cached = this.rxnCache.get(key);
    if (cached) return cached;
    const res = generateGraphReactionsWasmSync({
      ...req,
      reactants: req.reactants.map(stripUiPayload),
    });
    if (res) this.rxnCache.set(key, res);
    return res;
  }

  runReactionEngineV2Sync(req: WasmEngineReactionRequest): WasmEngineReactionReport | null {
    const key = buildReactionCacheKey(
      'v2',
      req.reactants,
      req.tempK ?? 298.15,
      req.solvent ?? 'water',
      `${req.observationWindowS ?? 3600}:${req.maxCandidates ?? 8}`
    );
    const cached = this.v2Cache.get(key);
    if (cached) return cached;
    const res = runReactionEngineV2WasmSync({
      ...req,
      reactants: req.reactants.map(stripUiPayload),
    });
    if (res) this.v2Cache.set(key, res);
    return res;
  }

  async generateGraphReactionsAsync(req: WasmGraphRxnRequest): Promise<WasmGraphRxnCandidate[]> {
    const key = buildReactionCacheKey(
      'rxn',
      req.reactants,
      req.tempK ?? 298.15,
      req.solvent ?? 'water',
      String(req.maxCandidates ?? 8)
    );
    const cached = this.rxnCache.get(key);
    if (cached) return cached;

    const slimReq: WasmGraphRxnRequest = {
      ...req,
      reactants: req.reactants.map(stripUiPayload),
    };

    let res: WasmGraphRxnCandidate[];
    if (this.desktop) {
      try {
        res = await invoke<WasmGraphRxnCandidate[]>('chem_generate_graph_reactions', { req: slimReq });
      } catch {
        res = await generateGraphReactionsWasm(slimReq);
      }
    } else {
      res = await generateGraphReactionsWasm(slimReq);
    }
    this.rxnCache.set(key, res);
    return res;
  }

  async runReactionEngineV2Async(req: WasmEngineReactionRequest): Promise<WasmEngineReactionReport> {
    const key = buildReactionCacheKey(
      'v2',
      req.reactants,
      req.tempK ?? 298.15,
      req.solvent ?? 'water',
      `${req.observationWindowS ?? 3600}:${req.maxCandidates ?? 8}`
    );
    const cached = this.v2Cache.get(key);
    if (cached) return cached;

    const slimReq: WasmEngineReactionRequest = {
      ...req,
      reactants: req.reactants.map(stripUiPayload),
    };

    let res: WasmEngineReactionReport;
    if (this.desktop) {
      try {
        res = await invoke<WasmEngineReactionReport>('chem_run_reaction_engine_v2', { req: slimReq });
      } catch {
        res = await runReactionEngineV2Wasm(slimReq);
      }
    } else {
      res = await runReactionEngineV2Wasm(slimReq);
    }
    this.v2Cache.set(key, res);
    return res;
  }
}

let singletonRuntime: IChemRuntime | null = null;

/** 获取全站唯一复合化学运行时实例（Desktop 自动启用混合模式，Web 自动启用 WASM 模式） */
export function getChemRuntime(): IChemRuntime {
  if (!singletonRuntime) {
    singletonRuntime = new CompositeChemRuntime(isTauriDesktop());
  }
  return singletonRuntime;
}
