/**
 * Web / Mobile 浏览器端 31 个 ONNX 化学模型套件 + Cloudflare D1 56.7 万物质库客户端
 *
 * - 31 个轻量级 GNN / BE ONNX 模型（Lite 16 + Standard 8 + Extended 7）统一复用
 *   `encodeGraphEditTensors` 的 16 维原子特征 + 键级矩阵契约，通过 Cloudflare Pages
 *   `/api/models/:filename` 边缘缓存代理按需拉取，并持久化到浏览器 Cache Storage，
 *   首次加载后即可完全本地离线 WASM 推理。
 * - 56.7 万物质全库检索通过 `/api/substances/stats` 与 `/api/substances/search` 直连
 *   Cloudflare D1 FTS5 索引（同源零 CORS 延迟，在 GitHub Pages 上自动回退至 carbene.pages.dev）。
 */

import * as OCL from 'openchemlib';
import type { ChemGraph } from './types';
import {
  buildReactantSupergraph,
  encodeGraphEditTensors,
  getWebGraphEditModelStatus,
} from './webGraphEditOnnx';
import type {
  AtomFukuiPrediction,
  AtomNmrShift,
  BarrierPredictionResult,
  IrBandPrediction,
  KbSqliteStats,
  KbTierSearchMode,
  OnnxSuiteModelInfo,
  OnnxSuiteStatus,
  PhyschemPredictionResult,
  ReactivityPredictionResult,
  RetroDisconnection,
  RetroEditPredictionResult,
  RetroTemplateScore,
  SolventRecommendation,
  SpecializedPredictionResult,
  SpectraPredictionResult,
  SqliteSubstanceRow,
} from './kernelBridge';

const DEFAULT_CLOUD_API_ORIGIN = 'https://carbene.pages.dev';
const ONNX_CACHE_NAME = 'carbene-onnx-suite-v1';

const RETRO_TEMPLATES = [
  '酰胺缩合 (Amide Coupling)',
  '酯化/酯交换 (Esterification)',
  'SN2 烷化/Williamson 成醚',
  '交叉偶联 (Suzuki / Heck)',
  '羰基亲核加成 (Grignard)',
  '还原胺化 (Reductive Amination)',
  'Aldol / Claisen 缩合',
  'Diels-Alder 环加成',
  'Friedel-Crafts / SEAr 芳环取代',
  '环氧化 / 烯烃氧化',
  '官能团氧化还原 (FGI)',
  '消除构建不饱和键 (E2)',
];

const IR_BAND_LABELS = [
  'O-H 伸缩 (3200-3600 cm-1)',
  'N-H 伸缩 (3300-3500 cm-1)',
  'sp C-H 伸缩 (~3300 cm-1)',
  'sp2/芳环 C-H (3000-3100 cm-1)',
  'sp3 C-H 伸缩 (2850-2960 cm-1)',
  'C≡N / C≡C (2100-2260 cm-1)',
  '酮/醛 C=O (1705-1740 cm-1)',
  '羧酸/酯 C=O (1710-1750 cm-1)',
  '酰胺 C=O (1630-1690 cm-1)',
  'C=C / 芳环骨架 (1450-1650 cm-1)',
  'C-O 伸缩 (1050-1300 cm-1)',
  'C-X 卤素伸缩 (500-850 cm-1)',
];

const SOLVENT_CLASS_LABELS = [
  '水相 (Water)',
  '质子醇 (EtOH / MeOH)',
  '极性非质子 (DMF / DMSO / MeCN)',
  '醚类 (THF / Et2O)',
  '卤代烃 (DCM / CHCl3)',
  '无溶剂 / 气相 (Neat / Gas)',
];

export type OnnxModelProvenance = 'real_dataset' | 'template_kernel' | 'heuristic_distilled';

export function getOnnxModelProvenanceMeta(key: string): {
  tier: OnnxModelProvenance;
  labelZh: string;
  toneClass: string;
  tooltip: string;
} {
  if (key === 'physchem' || key === 'reaction_t5') {
    return {
      tier: 'real_dataset',
      labelZh: '实测数据',
      toneClass: 'cb-tone-success border',
      tooltip:
        key === 'reaction_t5'
          ? '基于真实 USPTO 反应数据集预训练的 Seq2Seq 模型（桌面端 INT8 原生推理）'
          : '融合 50 条精编 + 172 条离线库实测熔沸点数据联合训练（Bp MAE 13.5°C / Mp MAE 20.4°C）',
    };
  }
  if (['graphedit', 'retroedit', 'spectra', 'reactivity', 'barrier'].includes(key)) {
    return {
      tier: 'template_kernel',
      labelZh: '模板图核',
      toneClass: 'cb-tone-accent border',
      tooltip: '基于经典有机反应族/波谱规则语料训练的轻量化图神经网络，严格遵循原子/价键约束',
    };
  }
  return {
    tier: 'heuristic_distilled',
    labelZh: '轻量辅助',
    toneClass: 'cb-tone-warn border',
    tooltip: '轻量启发式蒸馏模型，仅用于候选初筛与排序参考；核心反应与热力学结论以确定性化学引擎、GFN2-xTB 与 ReactionT5v2 为准',
  };
}

export interface WebSuiteModelSpec {
  key: string;
  name: string;
  tier: 'lite' | 'standard' | 'extended';
  category: string;
  filename: string;
  task: string;
  folder: string;
  provenance?: OnnxModelProvenance;
  builtinLocal?: boolean;
  defaultSizeBytes?: number;
}

export const WEB_ONNX_SUITE_SPECS: WebSuiteModelSpec[] = [
  { key: 'graphedit', name: 'GraphEdit-BE ONNX', tier: 'lite', category: '反应与选择性', filename: 'graphedit_be.onnx', folder: 'GraphEdit-BE', task: '正向反应 BE 矩阵图编辑（100% 原子守恒，Web 首屏内置）', builtinLocal: true, defaultSizeBytes: 1_061_298 },
  { key: 'retroedit', name: 'RetroEdit-BE ONNX', tier: 'lite', category: '反应与选择性', filename: 'retroedit_be.onnx', folder: 'RetroEdit-BE', task: '逆合成策略断键位点与 12 类反应模板预测' },
  { key: 'physchem', name: 'Physchem-GNN ONNX', tier: 'lite', category: '热力学与动力学', filename: 'physchem_gnn.onnx', folder: 'Physchem-GNN', task: '多任务理化与热力学性质（LogP/LogS/pKa/Mp/Bp/ΔHf）' },
  { key: 'reactivity', name: 'Reactivity-GNN ONNX', tier: 'lite', category: '电子结构与表征', filename: 'reactivity_gnn.onnx', folder: 'Reactivity-GNN', task: '逐原子 Fukui (f-/f+/f0) 区域选择性与前线轨道' },
  { key: 'barrier', name: 'Barrier-GNN ONNX', tier: 'lite', category: '热力学与动力学', filename: 'barrier_gnn.onnx', folder: 'Barrier-GNN', task: '表观活化能垒 ΔG‡、适宜温度 T_opt 与溶剂推荐' },
  { key: 'spectra', name: 'Spectra-GNN ONNX', tier: 'lite', category: '电子结构与表征', filename: 'spectra_gnn.onnx', folder: 'Spectra-GNN', task: '逐原子 13C/1H NMR 化学位移与诊断红外吸收带预测' },
  { key: 'condition', name: 'Condition-GNN', tier: 'lite', category: '反应与选择性', filename: 'condition_gnn.onnx', folder: 'Condition-GNN', task: '反应温度/pH/光照/催化需求与触发条件预测' },
  { key: 'thermo', name: 'Thermo-GNN', tier: 'lite', category: '热力学与动力学', filename: 'thermo_gnn.onnx', folder: 'Thermo-GNN', task: '标准生成焓 ΔHf°、吉布斯自由能 ΔGf° 与熵变 S°' },
  { key: 'selectivity', name: 'Selectivity-Ranker-GNN', tier: 'lite', category: '反应与选择性', filename: 'selectivity_ranker_gnn.onnx', folder: 'Selectivity-Ranker-GNN', task: '主副产物产率、区域选择性与 E/Z 立体精排' },
  { key: 'pka_acidbase', name: 'pKa-AcidBase-GNN', tier: 'lite', category: '溶液与电化学', filename: 'pka_acidbase_gnn.onnx', folder: 'pKa-AcidBase-GNN', task: '多官能团微/宏观 pKa/pKb 与两性离子优势形态' },
  { key: 'redox', name: 'Redox-Potential-GNN', tier: 'lite', category: '溶液与电化学', filename: 'redox_potential_gnn.onnx', folder: 'Redox-Potential-GNN', task: '标准氧化还原电势 E° 与半反应氧化还原强度' },
  { key: 'solubility', name: 'Solubility-Phase-GNN', tier: 'lite', category: '溶液与电化学', filename: 'solubility_phase_gnn.onnx', folder: 'Solubility-Phase-GNN', task: '多溶剂溶解度、沉淀析出与气体相态预测' },
  { key: 'partial_charge', name: 'PartialCharge-Dipole-GNN', tier: 'lite', category: '电子结构与表征', filename: 'partial_charge_dipole_gnn.onnx', folder: 'PartialCharge-Dipole-GNN', task: '分子偶极矩、原子偏电荷极值与极化率' },
  { key: 'color_optical', name: 'Color-Optical-GNN', tier: 'lite', category: '电子结构与表征', filename: 'color_optical_gnn.onnx', folder: 'Color-Optical-GNN', task: '可见光吸收峰 λmax、溶液/固体颜色与荧光倾向' },
  { key: 'hazard', name: 'Hazard-GNN', tier: 'lite', category: '安全与配平', filename: 'hazard_gnn.onnx', folder: 'Hazard-GNN', task: 'GHS 易燃/剧毒/腐蚀/爆炸/强氧化/剧烈放热预警' },
  { key: 'balancing', name: 'Balancing-Stoich-GNN', tier: 'lite', category: '安全与配平', filename: 'balancing_stoich_gnn.onnx', folder: 'Balancing-Stoich-GNN', task: '复杂氧化还原电子转移数与水/气/盐副产物补全' },
  // Standard (+8 = 24)
  { key: 'frontier_orbital', name: 'FrontierOrbital-GNN', tier: 'standard', category: '电子结构与表征', filename: 'frontier_orbital_gnn.onnx', folder: 'FrontierOrbital-GNN', task: 'HOMO/LUMO 前线轨道能级、带隙与化学硬度' },
  { key: 'conformer_strain', name: 'Conformer-Strain-GNN', tier: 'standard', category: '电子结构与表征', filename: 'conformer_strain_gnn.onnx', folder: 'Conformer-Strain-GNN', task: '环张力能、空间位阻指数与构象异构能差' },
  { key: 'mechanism_step', name: 'Mechanism-Step-GNN', tier: 'standard', category: '反应与选择性', filename: 'mechanism_step_gnn.onnx', folder: 'Mechanism-Step-GNN', task: 'SN2/SN1/E2/E1/AdE/AdN/SEAr/自由基 8 类基元机理' },
  { key: 'coordination', name: 'Coordination-Ligand-GNN', tier: 'standard', category: '前沿与材料', filename: 'coordination_ligand_gnn.onnx', folder: 'Coordination-Ligand-GNN', task: '过渡金属配位数、稳定常数 logK 与螯合效应' },
  { key: 'catalyst_solvent', name: 'Catalyst-Solvent-GNN', tier: 'standard', category: '反应与选择性', filename: 'catalyst_solvent_gnn.onnx', folder: 'Catalyst-Solvent-GNN', task: '酸碱/金属/路易斯酸催化剂与质子/非质子溶剂推荐' },
  { key: 'named_reaction', name: 'NamedReaction-Classifier', tier: 'standard', category: '反应与选择性', filename: 'named_reaction_classifier.onnx', folder: 'NamedReaction-Classifier', task: '12 大经典有机命名反应家族自动识别' },
  { key: 'forward_ranker', name: 'Forward-Ranker-Mini', tier: 'standard', category: '反应与选择性', filename: 'forward_ranker_mini.onnx', folder: 'Forward-Ranker-Mini', task: '轻量化正向多步与重排候选产物精排' },
  { key: 'retro_planner', name: 'Retro-Planner-Mini', tier: 'standard', category: '反应与选择性', filename: 'retro_planner_mini.onnx', folder: 'Retro-Planner-Mini', task: '轻量化逆合成多步路线可行性与成本评分' },
  // Extended (+7 GNNs; ReactionT5v2 stays Desktop-only)
  { key: 'transition_state', name: 'TransitionState-3D-GNN', tier: 'extended', category: '热力学与动力学', filename: 'transition_state_gnn.onnx', folder: 'TransitionState-3D-GNN', task: '过渡态键长偏移与鞍点初猜（辅助 GFN2-xTB 收敛）' },
  { key: 'kinetics_arrhenius', name: 'Kinetics-Arrhenius-GNN', tier: 'extended', category: '热力学与动力学', filename: 'kinetics_arrhenius_gnn.onnx', folder: 'Kinetics-Arrhenius-GNN', task: '阿伦尼乌斯指前因子 A、速率常数 k(T) 与半衰期' },
  { key: 'photochem', name: 'Photochem-Excited-GNN', tier: 'extended', category: '电子结构与表征', filename: 'photochem_excited_gnn.onnx', folder: 'Photochem-Excited-GNN', task: '激发态 S1/T1 能级、系间窜越与光化学量子产率' },
  { key: 'catalyst_turnover', name: 'Catalyst-Turnover-GNN', tier: 'extended', category: '前沿与材料', filename: 'catalyst_turnover_gnn.onnx', folder: 'Catalyst-Turnover-GNN', task: '催化循环 TOF/TON 与硫/卤素中毒失活风险' },
  { key: 'polymer_network', name: 'Polymer-Network-GNN', tier: 'extended', category: '前沿与材料', filename: 'polymer_network_gnn.onnx', folder: 'Polymer-Network-GNN', task: '自由基/缩聚/开环聚合倾向与玻璃化转变温度 Tg' },
  { key: 'solid_state', name: 'SolidState-Crystal-GNN', tier: 'extended', category: '前沿与材料', filename: 'solid_state_crystal_gnn.onnx', folder: 'SolidState-Crystal-GNN', task: '无机晶格能、热分解温度与高温固相反应倾向' },
  { key: 'ensemble_verifier', name: 'Ensemble-Verifier-GNN', tier: 'extended', category: '安全与配平', filename: 'ensemble_verifier_gnn.onnx', folder: 'Ensemble-Verifier-GNN', task: '多模型共识仲裁评分与 GFN2-xTB 复核触发决策' },
];

const SPEC_BY_KEY = new Map<string, WebSuiteModelSpec>(WEB_ONNX_SUITE_SPECS.map((s) => [s.key, s]));

export function resolveCloudApiBase(): string {
  const envBase = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env?.VITE_CLOUD_API_BASE;
  if (envBase && envBase.trim()) return envBase.trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname;
    if (host.endsWith('.pages.dev') || host === 'carbene.pages.dev') {
      return '';
    }
  }
  return DEFAULT_CLOUD_API_ORIGIN;
}

function resolveAssetBaseUrl(): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL || './';
  return base.endsWith('/') ? base : `${base}/`;
}

function modelUrlForSpec(spec: WebSuiteModelSpec): string {
  if (spec.builtinLocal) {
    return `${resolveAssetBaseUrl()}models/${spec.filename}`;
  }
  return `${resolveCloudApiBase()}/api/models/${spec.filename}`;
}

/* ==================== Cloudflare D1 56.7 万物质库 Web 客户端 ==================== */

let cachedCloudStats: KbSqliteStats | null = null;
let cachedCloudStatsAt = 0;

export async function getCloudKbStats(): Promise<KbSqliteStats> {
  const now = Date.now();
  if (cachedCloudStats && now - cachedCloudStatsAt < 120_000) {
    return cachedCloudStats;
  }
  const fallback: KbSqliteStats = {
    exists: false,
    path: 'Cloudflare D1 (carbene-kb)',
    totalCount: 0,
    tier0Count: 0,
    tier1Count: 0,
    sizeBytes: 0,
    dbKind: 'none',
    sources: [],
    extraTables: [],
  };
  if (typeof fetch === 'undefined') return fallback;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
    try {
      const resp = await fetch(`${resolveCloudApiBase()}/api/substances/stats`, {
        signal: controller?.signal,
      });
      if (!resp.ok) return fallback;
      const data = (await resp.json()) as KbSqliteStats;
      if (data && typeof data.totalCount === 'number' && data.totalCount > 0) {
        cachedCloudStats = data;
        cachedCloudStatsAt = now;
        return data;
      }
      return fallback;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return fallback;
  }
}

const CLOUD_SEARCH_CACHE_TTL_MS = 5 * 60_000;
const CLOUD_SEARCH_CACHE_MAX = 64;
const cloudSearchCache = new Map<string, { rows: SqliteSubstanceRow[]; at: number }>();
const cloudSearchInflight = new Map<string, Promise<SqliteSubstanceRow[]>>();
let cloudKbBlockedUntil = 0;

export async function searchCloudKb(
  query: string,
  category?: string,
  limit = 50,
  tierMode: KbTierSearchMode = 'tier0_first'
): Promise<SqliteSubstanceRow[]> {
  if (typeof fetch === 'undefined' || Date.now() < cloudKbBlockedUntil) return [];
  const trimmed = query.trim();
  if (!trimmed || (trimmed.length < 3 && !/[\u4e00-\u9fff]/.test(trimmed))) return [];
  const params = new URLSearchParams();
  params.set('q', trimmed.toLowerCase());
  if (category && category !== 'all') params.set('category', category);
  params.set('limit', String(limit));
  params.set('tierMode', tierMode);

  const cacheKey = params.toString();
  const now = Date.now();
  const cached = cloudSearchCache.get(cacheKey);
  if (cached && now - cached.at < CLOUD_SEARCH_CACHE_TTL_MS) {
    return cached.rows;
  }
  const inflight = cloudSearchInflight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<SqliteSubstanceRow[]> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 6500) : null;
    try {
      const resp = await fetch(`${resolveCloudApiBase()}/api/substances/search?${cacheKey}`, {
        signal: controller?.signal,
      });
      if (resp.status === 503 || resp.status === 429) { cloudKbBlockedUntil = Date.now() + 10 * 60_000; return []; }
      if (!resp.ok) return [];
      const data = (await resp.json()) as SqliteSubstanceRow[];
      const rows = Array.isArray(data) ? data : [];
      if (cloudSearchCache.size >= CLOUD_SEARCH_CACHE_MAX) {
        const oldestKey = cloudSearchCache.keys().next().value;
        if (oldestKey !== undefined) cloudSearchCache.delete(oldestKey);
      }
      cloudSearchCache.set(cacheKey, { rows, at: Date.now() });
      return rows;
    } catch {
      return [];
    } finally {
      if (timer) clearTimeout(timer);
      cloudSearchInflight.delete(cacheKey);
    }
  })();

  cloudSearchInflight.set(cacheKey, task);
  return task;
}

/* ==================== Web 31 模型 ONNX 运行时与浏览器 Cache Storage ==================== */

interface OrtTensorLike {
  data: Float32Array;
  dims: readonly number[];
}

interface OrtSessionLike {
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensorLike>>;
}

const sessionCache = new Map<string, Promise<OrtSessionLike>>();
const modelSizesCache = new Map<string, number>();

async function readModelBytesFromCacheOrNetwork(spec: WebSuiteModelSpec): Promise<Uint8Array> {
  const url = modelUrlForSpec(spec);
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(ONNX_CACHE_NAME);
      const hit = await cache.match(url);
      if (hit && hit.ok) {
        const buf = new Uint8Array(await hit.arrayBuffer());
        modelSizesCache.set(spec.key, buf.byteLength);
        return buf;
      }
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${spec.filename}`);
      await cache.put(url, resp.clone());
      const buf = new Uint8Array(await resp.arrayBuffer());
      modelSizesCache.set(spec.key, buf.byteLength);
      return buf;
    } catch {
      // Cache Storage may be disabled in private mode; fall through to direct fetch
    }
  }
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${spec.filename}`);
  const buf = new Uint8Array(await resp.arrayBuffer());
  modelSizesCache.set(spec.key, buf.byteLength);
  return buf;
}

async function getOrCreateWebSession(spec: WebSuiteModelSpec): Promise<OrtSessionLike> {
  const existing = sessionCache.get(spec.key);
  if (existing) return existing;

  const promise = (async () => {
    const ort = await import('onnxruntime-web/wasm');
    const base = resolveAssetBaseUrl();
    ort.env.wasm.wasmPaths = `${base}ort/`;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;

    const bytes = await readModelBytesFromCacheOrNetwork(spec);
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
    return session as unknown as OrtSessionLike;
  })();

  sessionCache.set(spec.key, promise);
  promise.catch(() => {
    sessionCache.delete(spec.key);
  });
  return promise;
}

async function isModelCachedInBrowser(spec: WebSuiteModelSpec): Promise<{ cached: boolean; sizeBytes: number }> {
  if (spec.builtinLocal) {
    return { cached: true, sizeBytes: spec.defaultSizeBytes ?? 1_061_298 };
  }
  if (modelSizesCache.has(spec.key)) {
    return { cached: true, sizeBytes: modelSizesCache.get(spec.key) ?? 0 };
  }
  if (typeof caches === 'undefined') return { cached: false, sizeBytes: 0 };
  try {
    const cache = await caches.open(ONNX_CACHE_NAME);
    const hit = await cache.match(modelUrlForSpec(spec));
    if (hit && hit.ok) {
      const len = Number(hit.headers.get('Content-Length') || 0);
      return { cached: true, sizeBytes: len };
    }
  } catch {
    // ignore
  }
  return { cached: false, sizeBytes: 0 };
}

let silentWarmupStarted = false;

/**
 * Web 端静默后台预热：在浏览器空闲时低并发（2 路）将尚未缓存的 31 个轻量化 ONNX
 * 权重从 Cloudflare Edge `/api/models/:filename` 静默写入浏览器 Cache Storage，
 * 不阻塞首屏渲染，也不打扰用户。即使尚未预热完毕，首次推理也会按需实时拉取并缓存。
 */
export function warmUpWebOnnxSuiteSilently(): void {
  if (silentWarmupStarted || typeof window === 'undefined' || typeof caches === 'undefined') {
    return;
  }
  silentWarmupStarted = true;
  const run = async () => {
    try {
      const queue = WEB_ONNX_SUITE_SPECS.filter((s) => !s.builtinLocal);
      let cursor = 0;
      const worker = async () => {
        while (cursor < queue.length) {
          const spec = queue[cursor++];
          try {
            const st = await isModelCachedInBrowser(spec);
            if (!st.cached) {
              await readModelBytesFromCacheOrNetwork(spec);
            }
          } catch {
            // 静默忽略单模型网络抖动，后续推理时再按需拉取
          }
        }
      };
      await Promise.all([worker(), worker()]);
    } catch {
      // ignore
    }
  };
  const win = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(() => void run(), { timeout: 3000 });
  } else {
    setTimeout(() => void run(), 2500);
  }
}

export async function getWebOnnxSuiteStatus(): Promise<OnnxSuiteStatus> {
  const ge = await getWebGraphEditModelStatus();
  const models: OnnxSuiteModelInfo[] = [];

  for (const spec of WEB_ONNX_SUITE_SPECS) {
    if (spec.key === 'transition_state') {
      models.push({
        key: 'reaction_t5',
        name: 'ReactionT5v2-forward INT8',
        tier: 'extended',
        category: '反应与选择性',
        webSupported: false,
        installed: false,
        onnxReady: false,
        modelPath: null,
        sizeBytes: 0,
        task: '全尺寸预训练 Seq2Seq 有机反应大模型（约 192 MB，仅桌面端本地运行）',
        downloadUrl: 'https://github.com/Moscenk/Carbene/releases/download/model-t5-int8-v1/ReactionT5v2-Optimized-INT8.zip',
      });
    }
    const status = spec.builtinLocal
      ? { cached: ge.onnxReady, sizeBytes: spec.defaultSizeBytes ?? 1_061_298 }
      : await isModelCachedInBrowser(spec);
    models.push({
      key: spec.key,
      name: spec.name,
      tier: spec.tier,
      category: spec.category,
      webSupported: true,
      // Web 端所有 31 个轻量化 ONNX 模型通过 Cloudflare Edge 按需直连 + 后台静默缓存，开箱即启用
      installed: true,
      onnxReady: true,
      modelPath: modelUrlForSpec(spec),
      sizeBytes: status.cached && status.sizeBytes > 0 ? status.sizeBytes : (spec.defaultSizeBytes ?? 1_048_576),
      task: spec.task,
      downloadUrl: modelUrlForSpec(spec),
    });
  }

  // 自动触发后台静默预热缓存
  warmUpWebOnnxSuiteSilently();

  return {
    installedCount: models.filter((m) => m.installed).length,
    totalCount: models.length,
    models,
  };
}

export async function downloadWebOnnxSuiteModel(modelKey: string): Promise<OnnxSuiteStatus> {
  const spec = SPEC_BY_KEY.get(modelKey);
  if (!spec) {
    throw new Error(`Web 端不支持下载模型: ${modelKey}`);
  }
  await readModelBytesFromCacheOrNetwork(spec);
  return getWebOnnxSuiteStatus();
}

export async function downloadWebOnnxSuiteTier(
  tier: 'lite' | 'standard' | 'extended'
): Promise<OnnxSuiteStatus> {
  const allowed = new Set(
    tier === 'lite' ? ['lite'] : tier === 'standard' ? ['lite', 'standard'] : ['lite', 'standard', 'extended']
  );
  const targets = WEB_ONNX_SUITE_SPECS.filter((s) => allowed.has(s.tier) && !s.builtinLocal);
  const concurrency = 4;
  let cursor = 0;
  const worker = async () => {
    while (cursor < targets.length) {
      const spec = targets[cursor++];
      try {
        await readModelBytesFromCacheOrNetwork(spec);
      } catch {
        // best-effort batch prefetch
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
  return getWebOnnxSuiteStatus();
}

function smilesToChemGraphWeb(smiles: string): ChemGraph {
  const mol = OCL.Molecule.fromSmiles(smiles);
  mol.ensureHelperArrays(OCL.Molecule.cHelperNeighbours);
  const nAtoms = mol.getAllAtoms();
  const nBonds = mol.getAllBonds();
  const atoms: ChemGraph['atoms'] = [];
  for (let i = 0; i < nAtoms; i++) {
    atoms.push({
      id: i + 1,
      atomic_num: mol.getAtomicNo(i),
      formal_charge: mol.getAtomCharge(i),
      radical_electrons: mol.getAtomRadical(i) > 0 ? 1 : 0,
      implicit_h: mol.getImplicitHydrogens(i),
      lone_pairs: 0,
      pos_2d: [0, 0],
      pos_3d: null,
    });
  }
  const bonds: ChemGraph['bonds'] = [];
  for (let i = 0; i < nBonds; i++) {
    const u = mol.getBondAtom(0, i) + 1;
    const v = mol.getBondAtom(1, i) + 1;
    const rawOrder = mol.getBondOrder(i);
    const order = (rawOrder === 1 || rawOrder === 2 || rawOrder === 3 ? rawOrder : 1) as 1 | 2 | 3;
    bonds.push({
      id: i + 1,
      from: u,
      to: v,
      order,
      stereo: 'None',
    });
  }
  return {
    id: 'web-onnx-tmp',
    revision: 0,
    atoms,
    bonds,
    stereo: { chiral_centers: [], double_bonds: [], axial_centers: [] },
    overlays: { partial_charges: [] } as unknown as ChemGraph['overlays'],
  };
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function softmax(xs: number[]): number[] {
  if (xs.length === 0) return [];
  const max = Math.max(...xs);
  const exps = xs.map((v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

async function runGraphOnnxOutputs(
  spec: WebSuiteModelSpec,
  smiles: string
): Promise<{ graph: ChemGraph; outputs: Float32Array[]; elapsedMs: number }> {
  const t0 = performance.now();
  const graph = smilesToChemGraphWeb(smiles);
  const n = graph.atoms.length;
  if (n === 0 || n > 128) {
    throw new Error(`分子原子数超出 ${spec.name} 支持范围 (1..128)`);
  }
  const sg = buildReactantSupergraph([graph]);
  const { atomFeatures, bondMatrixFlat } = encodeGraphEditTensors(sg);
  const ort = await import('onnxruntime-web/wasm');
  const session = await getOrCreateWebSession(spec);
  const xTensor = new ort.Tensor('float32', atomFeatures, [1, n, 16]);
  const bTensor = new ort.Tensor('float32', bondMatrixFlat, [1, n, n]);
  const results = await session.run({ atom_features: xTensor, bond_matrix: bTensor });
  const outputs = session.outputNames.map((name) => {
    const t = results[name];
    return t?.data instanceof Float32Array ? t.data : new Float32Array(0);
  });
  return { graph, outputs, elapsedMs: Math.round(performance.now() - t0) };
}

export async function predictWebSuiteModel(
  modelKey: string,
  smiles: string
): Promise<SpecializedPredictionResult> {
  const spec = SPEC_BY_KEY.get(modelKey);
  if (!spec) throw new Error(`未知的 Web ONNX 模型键: ${modelKey}`);
  const { outputs, elapsedMs } = await runGraphOnnxOutputs(spec, smiles);
  return {
    modelKey: spec.key,
    modelId: `Carbene-${spec.folder}-Web-v1`,
    values: Array.from(outputs[0] ?? []),
    elapsedMs,
  };
}

export async function predictWebRetroEdit(
  smiles: string,
  topK = 5
): Promise<RetroEditPredictionResult> {
  const spec = SPEC_BY_KEY.get('retroedit')!;
  const { graph, outputs, elapsedMs } = await runGraphOnnxOutputs(spec, smiles);
  const n = graph.atoms.length;
  const dLogits = outputs[0] ?? new Float32Array(0);
  const tLogits = Array.from(outputs[1] ?? []);
  const idToIdx = new Map<number, number>(graph.atoms.map((a, i) => [a.id, i]));
  const disconnections: RetroDisconnection[] = [];
  for (const b of graph.bonds) {
    const u = idToIdx.get(b.from);
    const v = idToIdx.get(b.to);
    if (u !== undefined && v !== undefined) {
      disconnections.push({
        atomU: u,
        atomV: v,
        bondOrder: b.order,
        probability: sigmoid(dLogits[u * n + v] ?? 0),
      });
    }
  }
  disconnections.sort((a, b) => b.probability - a.probability);
  const probs = softmax(tLogits);
  const templates: RetroTemplateScore[] = RETRO_TEMPLATES.map((name, i) => ({
    name,
    probability: probs[i] ?? 0,
  }))
    .sort((a, b) => b.probability - a.probability)
    .slice(0, 4);
  return {
    modelId: 'Carbene-RetroEdit-BE-Web-v1',
    disconnections: disconnections.slice(0, Math.max(1, Math.min(10, topK))),
    templates,
    elapsedMs,
  };
}

export async function predictWebPhyschem(smiles: string): Promise<PhyschemPredictionResult> {
  const spec = SPEC_BY_KEY.get('physchem')!;
  const { outputs, elapsedMs } = await runGraphOnnxOutputs(spec, smiles);
  const p = outputs[0] ?? new Float32Array(6);
  const hasMp = p.length >= 7;
  const hasSig = p.length >= 9;
  const rawMp = hasMp ? p[6] : NaN;
  const mpC = Number.isFinite(rawMp) && rawMp > -272 ? Math.round(rawMp * 10) / 10 : null;
  const rawBp = p[4];
  const bpC = Number.isFinite(rawBp) && rawBp > -272 ? rawBp : NaN;
  const bpSigma = hasSig && Number.isFinite(p[7]) && p[7] > 0 ? p[7] : null;
  const mpSigma = hasSig && Number.isFinite(p[8]) && p[8] > 0 ? p[8] : null;
  return {
    modelId: hasSig ? 'Carbene-Physchem-GNN-Web-v3' : hasMp ? 'Carbene-Physchem-GNN-Web-v2' : 'Carbene-Physchem-GNN-Web-v1',
    logP: p[0] ?? 0, logS: p[1] ?? 0, pkaAcid: p[2] ?? 15, pkaBase: p[3] ?? 0,
    bpC, deltaHfKj: p[5] ?? 0, mpC, bpSigma, mpSigma, elapsedMs,
  };
}

export async function predictWebSpectra(smiles: string): Promise<SpectraPredictionResult> {
  const spec = SPEC_BY_KEY.get('spectra')!;
  const { graph, outputs, elapsedMs } = await runGraphOnnxOutputs(spec, smiles);
  const nmr = outputs[0] ?? new Float32Array(0);
  const ir = outputs[1] ?? new Float32Array(0);
  const nmrShifts: AtomNmrShift[] = graph.atoms.map((a, i) => {
    const c13 = nmr[i * 2];
    const h1 = nmr[i * 2 + 1];
    return {
      atomIndex: i,
      atomicNum: a.atomic_num,
      c13Ppm: a.atomic_num === 6 && Number.isFinite(c13) ? c13 : null,
      h1Ppm: (a.implicit_h > 0 || a.atomic_num === 1) && Number.isFinite(h1) && h1 > 0.2 ? h1 : null,
    };
  });
  const irBands: IrBandPrediction[] = IR_BAND_LABELS.map((label, i) => ({
    label,
    probability: sigmoid(ir[i] ?? -10),
  }))
    .filter((b) => b.probability >= 0.35)
    .sort((a, b) => b.probability - a.probability);
  return {
    modelId: 'Carbene-Spectra-GNN-Web-v1',
    nmrShifts,
    irBands,
    elapsedMs,
  };
}

export async function predictWebReactivity(smiles: string): Promise<ReactivityPredictionResult> {
  const spec = SPEC_BY_KEY.get('reactivity')!;
  const { graph, outputs, elapsedMs } = await runGraphOnnxOutputs(spec, smiles);
  const fk = outputs[0] ?? new Float32Array(0);
  const fmo = outputs[1] ?? new Float32Array(0);
  const atoms: AtomFukuiPrediction[] = graph.atoms.map((a, i) => ({
    atomIndex: i,
    atomicNum: a.atomic_num,
    fMinus: fk[i * 3] ?? 0,
    fPlus: fk[i * 3 + 1] ?? 0,
    fZero: fk[i * 3 + 2] ?? 0,
  }));
  return {
    modelId: 'Carbene-Reactivity-GNN-Web-v1',
    atoms,
    homoEv: fmo[0] ?? -7.5,
    lumoEv: fmo[1] ?? 0.5,
    elapsedMs,
  };
}

export async function predictWebBarrier(smiles: string): Promise<BarrierPredictionResult> {
  const spec = SPEC_BY_KEY.get('barrier')!;
  const { outputs, elapsedMs } = await runGraphOnnxOutputs(spec, smiles);
  const kin = outputs[0] ?? new Float32Array(0);
  const solvProbs = softmax(Array.from(outputs[1] ?? []));
  const solvents: SolventRecommendation[] = SOLVENT_CLASS_LABELS.map((label, i) => ({
    label,
    probability: solvProbs[i] ?? 0,
  })).sort((a, b) => b.probability - a.probability);
  return {
    modelId: 'Carbene-Barrier-GNN-Web-v1',
    barrierKjMol: kin[0] ?? 75,
    optimalTempC: kin[1] ?? 50,
    solvents,
    elapsedMs,
  };
}
