/**
 * NMRShiftDB2 / cheminfo/nmr-predictor 兼容实验级 HOSE 统计表按需加载与分层查表器
 * - 启动零体积阻塞：仅在用户打开波谱标签页或触发核磁预测时按需加载 `data/nmr/hose_stats_core.json`
 * - 支持桌面端 `data/nmr/` 外置完整 NMRShiftDB2 大数据包叠加覆盖，以及 UI 内手动导入 JSON
 * - 查表顺序：优先 Sphere 4（最精确微环境）→ Sphere 3 → Sphere 2 → Sphere 1
 */

export interface HoseStatEntry {
  mean: number;
  std: number;
  n: number;
}

export interface NmrHoseDatabase {
  version: string;
  source: string;
  h1: Record<string, HoseStatEntry>;
  c13: Record<string, HoseStatEntry>;
}

export interface HoseLookupHit {
  mean: number;
  std: number;
  n: number;
  sphere: number;
  matchedCode: string;
}

let activeDb: NmrHoseDatabase | null = null;
let loadPromise: Promise<NmrHoseDatabase | null> | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

export function subscribeNmrHoseDb(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getLoadedNmrHoseDb(): NmrHoseDatabase | null {
  return activeDb;
}

export function setLoadedNmrHoseDb(db: NmrHoseDatabase): void {
  activeDb = db;
  notifyListeners();
}

/**
 * 合并外部 JSON（兼容 Carbene 标准格式与 cheminfo/nmr-predictor 嵌套格式）
 */
export function mergeExternalNmrHoseJson(raw: unknown, sourceLabel = '外部导入 NMRShiftDB2'): NmrHoseDatabase {
  const base: NmrHoseDatabase = activeDb
    ? {
        version: activeDb.version,
        source: `${activeDb.source} + ${sourceLabel}`,
        h1: { ...activeDb.h1 },
        c13: { ...activeDb.c13 },
      }
    : {
        version: '1.0.0',
        source: sourceLabel,
        h1: {},
        c13: {},
      };

  const flatten = (node: unknown, target: Record<string, HoseStatEntry>) => {
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (v && typeof v === 'object' && ('mean' in v || 'median' in v)) {
        const obj = v as Record<string, unknown>;
        const mean = Number(obj.mean ?? obj.median);
        if (!Number.isFinite(mean)) continue;
        target[k] = {
          mean: Number(mean.toFixed(2)),
          std: Number(Number(obj.std ?? obj.sd ?? 0).toFixed(2)),
          n: Number(obj.n ?? obj.nb ?? 1),
        };
      } else if (v && typeof v === 'object') {
        flatten(v, target);
      }
    }
  };

  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (obj.h1 || obj.c13) {
      flatten(obj.h1, base.h1);
      flatten(obj.c13, base.c13);
    } else if (obj['1H'] || obj['13C']) {
      flatten(obj['1H'], base.h1);
      flatten(obj['13C'], base.c13);
    } else {
      flatten(obj, base.c13);
    }
  }

  activeDb = base;
  notifyListeners();
  return base;
}

/**
 * 按需加载内置核心 HOSE 统计表（public/data/nmr/hose_stats_core.json）
 * 桌面端若用户在 data/nmr/ 放置了自定义扩展包，由外部桥接器调用 mergeExternalNmrHoseJson 覆盖
 */
export async function ensureNmrHoseDbLoaded(
  externalLoader?: () => Promise<Array<{ name: string; content: string }>>
): Promise<NmrHoseDatabase | null> {
  if (activeDb) return activeDb;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      if (typeof fetch === 'function') {
        const base =
          typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
            ? String(import.meta.env.BASE_URL).replace(/\/?$/, '/')
            : '/';
        const resp = await fetch(`${base}data/nmr/hose_stats_core.json`);
        if (resp.ok) {
          const json = (await resp.json()) as NmrHoseDatabase;
          if (json && json.h1 && json.c13) {
            activeDb = json;
            notifyListeners();
          }
        }
      }
    } catch {
      // Node 测试环境或无网络资源时忽略
    }

    if (externalLoader) {
      try {
        const files = await externalLoader();
        for (const f of files) {
          try {
            mergeExternalNmrHoseJson(JSON.parse(f.content), `data/nmr/${f.name}`);
          } catch {
            // 跳过损坏 JSON
          }
        }
      } catch {
        // 忽略桌面端目录为空
      }
    }

    return activeDb;
  })();

  const res = await loadPromise;
  loadPromise = null;
  return res;
}

/**
 * 按 Sphere 4 → 3 → 2 → 1 从高到低分层匹配实验级 HOSE 统计值
 */
export function lookupHoseShift(
  nucleus: 'h1' | 'c13',
  hoseCodes: string[] | undefined,
  db: NmrHoseDatabase | null = activeDb
): HoseLookupHit | null {
  if (!db || !hoseCodes || hoseCodes.length === 0) return null;
  const table = nucleus === 'h1' ? db.h1 : db.c13;
  // hoseCodes[0] = Sphere 1, hoseCodes[1] = Sphere 2, ..., hoseCodes[k-1] = Sphere k
  for (let i = hoseCodes.length - 1; i >= 0; i--) {
    const code = hoseCodes[i];
    if (!code) continue;
    const hit = table[code];
    if (hit && Number.isFinite(hit.mean)) {
      return {
        mean: hit.mean,
        std: hit.std,
        n: hit.n,
        sphere: i + 1,
        matchedCode: code,
      };
    }
  }
  return null;
}
