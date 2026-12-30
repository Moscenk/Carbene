import { invoke } from '@tauri-apps/api/core';
import {
  ensureChemCoreWasm,
  solveInorganicGemWasm,
  estimateVbtSaltThermoWasm,
  runAdcrExploreWasm,
  type WasmGemThermoSpecies,
  type WasmVbtSaltRequest,
  type WasmVbtSaltEstimate,
  type WasmAdcrExploreRequest,
  type WasmAdcrExploreResult,
} from '../chemCoreWasm';
import { runSolventBindOnnx, runThermoDgfOnnx } from '../v110ThermoSolventOnnx';
import { getCloudKbStats, predictWebBarrier, searchCloudKb } from '../webOnnxSuite';
import type { ChemGraph } from '../types';
import { isTauriRuntime } from './shared';
import type { BarrierPredictionResult } from './models';

export interface KbSqliteStats {
  exists: boolean;
  path: string;
  totalCount: number;
  tier0Count: number;
  tier1Count: number;
  sizeBytes: number;
  dbKind: string;
  sources: string[];
  extraTables: string[];
}

export type KbTierSearchMode = 'tier0_first' | 'tier0_only' | 'tier1_only';

export interface SqliteSubstanceRow {
  id: string;
  nameZh: string;
  nameEn: string;
  aliases: string[];
  cas: string;
  category: string;
  formula: string;
  mw: number;
  smiles: string;
  mpC: string;
  bpC: string;
  density: string;
  pka?: string;
  solubility: string;
  ghsHazards: string[];
  ghsCodes?: string[];
  xlogp?: number;
  safetyTips: string;
  typicalUses: string;
  dataSource: string;
  tier?: number;
}

export async function getKbSqliteStats(): Promise<KbSqliteStats> {
  if (!isTauriRuntime()) {
    return getCloudKbStats();
  }
  try {
    return await invoke<KbSqliteStats>('kb_sqlite_stats');
  } catch {
    return {
      exists: false,
      path: 'data/kb/carbene_core.sqlite',
      totalCount: 0,
      tier0Count: 0,
      tier1Count: 0,
      sizeBytes: 0,
      dbKind: 'none',
      sources: [],
      extraTables: [],
    };
  }
}

export async function searchKbSqlite(
  query: string,
  category?: string,
  limit = 50,
  tierMode: KbTierSearchMode = 'tier0_first'
): Promise<SqliteSubstanceRow[]> {
  if (!isTauriRuntime()) {
    return searchCloudKb(query, category, limit, tierMode);
  }
  try {
    return await invoke<SqliteSubstanceRow[]>('kb_sqlite_search', {
      query,
      category: category && category !== 'all' ? category : null,
      limit,
      tierMode,
    });
  } catch {
    return [];
  }
}

export async function importKbSqlitePack(entriesJson: string): Promise<number> {
  if (!isTauriRuntime()) {
    throw new Error('离线 SQLite 物质库导入仅在 Tauri 桌面端可用');
  }
  return invoke<number>('kb_sqlite_import_pack', { entriesJson });
}

export async function installTier1Kb(
  localPath?: string,
  mirrorPrefix?: string
): Promise<KbSqliteStats> {
  if (!isTauriRuntime()) {
    throw new Error('Tier 1 离线库安装仅在 Tauri 桌面端可用');
  }
  return invoke<KbSqliteStats>('kb_sqlite_install_tier1', {
    localPath: localPath ?? null,
    mirrorPrefix: mirrorPrefix ?? null,
  });
}

export async function pickAndInstallTier1Kb(): Promise<KbSqliteStats> {
  if (!isTauriRuntime()) {
    throw new Error('Tier 1 离线库导入仅在 Tauri 桌面端可用');
  }
  return invoke<KbSqliteStats>('kb_sqlite_pick_and_install_tier1');
}

async function queryCoreTable(
  cmd: string,
  args: Record<string, unknown> = {}
): Promise<Array<Record<string, unknown>>> {
  if (!isTauriRuntime()) return [];
  try {
    return await invoke<Array<Record<string, unknown>>>(cmd, args);
  } catch {
    return [];
  }
}

export const kbCoreMeta = () => queryCoreTable('kb_core_meta');
export const kbCoreThermoSearch = (query: string, limit = 50) =>
  queryCoreTable('kb_core_thermo_search', { query, limit });
export const kbCoreElements = () => queryCoreTable('kb_core_elements');
export const kbCoreElectrochemistry = (query = '', limit = 100) =>
  queryCoreTable('kb_core_electrochemistry', { query, limit });
export const kbCoreKsp = (query = '', limit = 100) =>
  queryCoreTable('kb_core_ksp', { query, limit });
export const kbCorePka = (query = '', limit = 100) =>
  queryCoreTable('kb_core_pka', { query, limit });
export const kbCoreReactionRules = (category?: string, query = '', limit = 200) =>
  queryCoreTable('kb_core_reaction_rules', { category: category ?? null, query, limit });
export const kbCoreMechanisms = (query = '') =>
  queryCoreTable('kb_core_mechanisms', { query });
export const kbCoreTemplates = (category?: string, query = '', limit = 200) =>
  queryCoreTable('kb_core_templates', { category: category ?? null, query, limit });
export const kbCoreSolvents = (query = '') =>
  queryCoreTable('kb_core_solvents', { query });
export const kbCoreSpectroscopy = (technique?: string, query = '') =>
  queryCoreTable('kb_core_spectroscopy', { technique: technique ?? null, query });
export const kbCoreCft = (kind?: string) =>
  queryCoreTable('kb_core_cft', { kind: kind ?? null });

export interface InorganicReactantInput {
  formula: string;
  smiles: string;
  moles: number;
  title: string;
  isExcess?: boolean;
}

export interface InorganicEquilibriumRequest {
  reactants: InorganicReactantInput[];
  tempK: number;
  solvent: string;
  pressureBar?: number;
}

export interface InorganicProductOutput {
  formula: string;
  displayFormula: string;
  smiles: string;
  nameZh: string;
  phase: string;
  moles: number;
  deltaGfKj: number;
}

export interface InorganicSubReaction {
  equationText: string;
  reactantFormulas: string[];
  reactantCoeffs: number[];
  products: InorganicProductOutput[];
  deltaGKj: number;
  deltaHKj: number;
  hasGasProduct: boolean;
}

export interface InorganicEquilibriumResult {
  mode: 'nasa9_gem' | 'aqueous_equilibrium' | 'redox_thermodynamic' | 'none';
  reacted: boolean;
  deltaGKj: number;
  deltaHKj: number;
  tempK: number;
  summaryZh: string;
  equationText: string;
  products: InorganicProductOutput[];
  diagnostics: string[];
  subReactions?: InorganicSubReaction[];
  spectatorFormulas?: string[];
}

function solveInorganicEquilibriumBrowserFallback(
  req: InorganicEquilibriumRequest
): InorganicEquilibriumResult {
  const t = Number.isFinite(req.tempK) ? req.tempK : 298.15;
  const fSet = new Set(req.reactants.map((r) => r.formula.replace(/[₀-₉\s]/g, (c) => String(c.charCodeAt(0) - 0x2080)).trim()));

  // CaCO3 热分解
  if (fSet.size === 1 && (fSet.has('CCaO3') || fSet.has('CaCO3'))) {
    const dg = Math.round((178.3 - 0.1605 * t) * 10) / 10;
    if (dg < -0.5) {
      return {
        mode: 'nasa9_gem',
        reacted: true,
        deltaGKj: dg,
        deltaHKj: 178.3,
        tempK: t,
        summaryZh: `热力学分解估算（${Math.round(t)} K）：ΔrG ≈ ${dg} kJ/mol，碳酸钙分解为氧化钙与二氧化碳`,
        equationText: 'CaCO3 -> CaO(s) + CO2(g)',
        products: [
          { formula: 'CaO', displayFormula: 'CaO', smiles: '[Ca+2].[O-2]', nameZh: '氧化钙', phase: 'condensed', moles: 1, deltaGfKj: -604 },
          { formula: 'CO2', displayFormula: 'CO2', smiles: 'O=C=O', nameZh: '二氧化碳', phase: 'gas', moles: 1, deltaGfKj: -394.4 },
        ],
        diagnostics: ['Web 回退 NASA 热力学估算'],
      };
    }
    return {
      mode: 'nasa9_gem',
      reacted: false,
      deltaGKj: dg,
      deltaHKj: 178.3,
      tempK: t,
      summaryZh: `在 ${Math.round(t)} K 下碳酸钙热力学稳定（ΔrG ≈ +${dg} kJ/mol）`,
      equationText: '',
      products: [],
      diagnostics: ['Web 回退 NASA 热力学估算'],
    };
  }

  // NH4Cl 热分解
  if (fSet.size === 1 && (fSet.has('ClH4N') || fSet.has('NH4Cl'))) {
    const dg = Math.round((176.2 - 0.285 * t) * 10) / 10;
    if (dg < -0.5) {
      return {
        mode: 'nasa9_gem',
        reacted: true,
        deltaGKj: dg,
        deltaHKj: 176.2,
        tempK: t,
        summaryZh: `热解平衡估算（${Math.round(t)} K）：ΔrG ≈ ${dg} kJ/mol，氯化铵分解为氨气与氯化氢`,
        equationText: 'NH4Cl -> NH3(g) + HCl(g)',
        products: [
          { formula: 'H3N', displayFormula: 'NH3', smiles: 'N', nameZh: '氨气', phase: 'gas', moles: 1, deltaGfKj: -16.4 },
          { formula: 'ClH', displayFormula: 'HCl', smiles: 'Cl', nameZh: '氯化氢', phase: 'gas', moles: 1, deltaGfKj: -95.3 },
        ],
        diagnostics: ['Web 回退热力学估算'],
      };
    }
  }

  // 水相 Fe + CuSO4 置换 / AgNO3 + NaCl 沉淀
  if (req.solvent === 'water') {
    if (fSet.has('Fe') && (fSet.has('CuO4S') || fSet.has('CuSO4'))) {
      return {
        mode: 'aqueous_equilibrium',
        reacted: true,
        deltaGKj: -152.3,
        deltaHKj: -148.0,
        tempK: t,
        summaryZh: '水相电位置换（ΔE° = +0.789 V，ΔG° ≈ -152.3 kJ/mol）：Fe 还原置换出铜单质',
        equationText: 'Fe + CuSO4 -> FeSO4(aq) + Cu(s)',
        products: [
          { formula: 'FeO4S', displayFormula: 'FeSO4', smiles: '[Fe+2].[O-]S(=O)(=O)[O-]', nameZh: '硫酸亚铁', phase: 'aqueous', moles: 1, deltaGfKj: -820 },
          { formula: 'Cu', displayFormula: 'Cu', smiles: '[Cu]', nameZh: '铜单质', phase: 'condensed', moles: 1, deltaGfKj: 0 },
        ],
        diagnostics: ['Web 回退 E° 水相平衡'],
      };
    }
    if ((fSet.has('AgNO3') || fSet.has('AgN1O3')) && (fSet.has('ClNa') || fSet.has('NaCl'))) {
      return {
        mode: 'aqueous_equilibrium',
        reacted: true,
        deltaGKj: -55.7,
        deltaHKj: -65.5,
        tempK: t,
        summaryZh: '水相离子复分解沉淀（pKsp(AgCl) = 9.75，ΔG° ≈ -55.7 kJ/mol）：生成难溶氯化银沉淀',
        equationText: 'AgCl(s) + NaNO3(aq)',
        products: [
          { formula: 'AgCl', displayFormula: 'AgCl', smiles: '[Ag]Cl', nameZh: '氯化银', phase: 'condensed', moles: 1, deltaGfKj: -109.8 },
          { formula: 'NNaO3', displayFormula: 'NaNO3', smiles: '[Na+].[O-][N+](=O)[O-]', nameZh: '硝酸钠', phase: 'aqueous', moles: 1, deltaGfKj: -367 },
        ],
        diagnostics: ['Web 回退 Ksp 水相平衡'],
      };
    }
  }

  // 强酸 (H2SO4/HCl) + 硫氰酸盐 (KSCN/NaSCN) -> HSCN + KHSO4/NaHSO4/KCl
  const hasH2so4 = fSet.has('H2O4S') || fSet.has('H2SO4');
  const hasHcl = fSet.has('ClH') || fSet.has('HCl');
  const hasKscn = fSet.has('CKNS') || fSet.has('KSCN');
  const hasNascn = fSet.has('CNNaS') || fSet.has('NaSCN');
  if ((hasH2so4 || hasHcl) && (hasKscn || hasNascn)) {
    const cat = hasKscn ? 'K' : 'Na';
    const salt = hasH2so4
      ? {
          formula: cat === 'K' ? 'HKO4S' : 'HNaO4S',
          displayFormula: `${cat}HSO4`,
          smiles: `[${cat}+].OS(=O)(=O)[O-]`,
          nameZh: cat === 'K' ? '硫酸氢钾' : '硫酸氢钠',
        }
      : {
          formula: cat === 'K' ? 'ClK' : 'ClNa',
          displayFormula: `${cat}Cl`,
          smiles: `[${cat}+].[Cl-]`,
          nameZh: cat === 'K' ? '氯化钾' : '氯化钠',
        };
    return {
      mode: 'aqueous_equilibrium',
      reacted: true,
      deltaGKj: -22.8,
      deltaHKj: -18.5,
      tempK: t,
      summaryZh: `强酸置换生成硫氰酸（${cat}SCN + ${hasH2so4 ? 'H₂SO₄' : 'HCl'} → HSCN + ${salt.displayFormula}；浓硫酸加热时进一步水解为 COS↑ + NH₄HSO₄）`,
      equationText: `HSCN + ${salt.displayFormula}`,
      products: [
        { formula: 'CHNS', displayFormula: 'HSCN', smiles: 'SC#N', nameZh: '硫氰酸', phase: req.solvent === 'water' ? 'aqueous' : 'liquid', moles: 1, deltaGfKj: -76.5 },
        { ...salt, phase: req.solvent === 'water' ? 'aqueous' : 'condensed', moles: 1, deltaGfKj: -1031.0 },
      ],
      diagnostics: ['Web 回退强酸-硫氰酸盐置换平衡'],
    };
  }

  // 卤素 (Br2/Cl2/I2) + 叠氮盐 (NaN3/KN3/LiN3) -> BrN3(原位) / 2 MX(s) + 3 N2↑
  const halKey = fSet.has('Br2') ? 'Br' : fSet.has('Cl2') ? 'Cl' : fSet.has('I2') ? 'I' : null;
  const azM = fSet.has('N3Na') || fSet.has('NaN3')
    ? 'Na'
    : fSet.has('KN3')
      ? 'K'
      : fSet.has('LiN3')
        ? 'Li'
        : null;
  if (halKey && azM) {
    const dgMap: Record<string, [number, number, number]> = {
      Br_Na: [-885.4, -765.6, -349.0],
      Cl_Na: [-955.6, -865.6, -384.1],
      I_Na: [-759.6, -619.2, -286.1],
      Br_K: [-963.4, -845.6, -380.7],
      Cl_K: [-1019.0, -931.4, -408.5],
      I_K: [-851.8, -713.8, -324.9],
      Br_Li: [-894.0, -766.8, -342.0],
      Cl_Li: [-978.8, -881.2, -384.4],
      I_Li: [-750.6, -604.6, -270.3],
    };
    const [dgKj, dhKj, dgSalt] = dgMap[`${halKey}_${azM}`] ?? [-885.4, -765.6, -349.0];
    const mZh = azM === 'K' ? '钾' : azM === 'Li' ? '锂' : '钠';
    const xZh = halKey === 'Cl' ? '氯' : halKey === 'I' ? '碘' : '溴';
    const saltHill = azM === 'Na' ? `${halKey}Na` : azM === 'K' ? `${halKey}K` : `${halKey}Li`;
    return {
      mode: 'redox_thermodynamic',
      reacted: true,
      deltaGKj: dgKj,
      deltaHKj: dhKj,
      tempK: t,
      summaryZh: `温和稀释非水介质先生成极易爆${xZh}化叠氮（${halKey}N₃ + ${azM}${halKey}↓，Hassner 反应）；无烯烃捕获或受热/浓缩时自发爆炸分解为 2 ${azM}${halKey} + 3 N₂↑（ΔrG° ≈ ${dgKj} kJ/mol，严禁分离纯 ${halKey}N₃）`,
      equationText: `${halKey}₂ + 2 ${azM}N₃ -> 2 ${azM}${halKey}(s) + 3 N₂(g)`,
      products: [
        {
          formula: saltHill,
          displayFormula: `${azM}${halKey}`,
          smiles: `[${azM}+].[${halKey}-]`,
          nameZh: `${xZh}化${mZh}`,
          phase: 'solid',
          moles: 2,
          deltaGfKj: dgSalt,
        },
        {
          formula: 'N2',
          displayFormula: 'N2',
          smiles: 'N#N',
          nameZh: '氮气',
          phase: 'gas',
          moles: 3,
          deltaGfKj: 0.0,
        },
      ],
      diagnostics: ['Web/内核卤素-叠氮氧化还原热力学解（含爆炸性 XN₃ 警示）'],
    };
  }

  return {
    mode: 'none',
    reacted: false,
    deltaGKj: 0,
    deltaHKj: 0,
    tempK: t,
    summaryZh: '浏览器端仅支持常见无机示例热力学估算；完整 2,030 条 NASA9 GEM + 水相平衡请在桌面端运行',
    equationText: '',
    products: [],
    diagnostics: [],
  };
}

/** 缓存从 public/data/kb/thermo_gem.json 加载的 71 元素 / 1,556 物种紧凑热力学池 */
let webGemPoolCache: WasmGemThermoSpecies[] | null = null;
let webGemPoolPromise: Promise<WasmGemThermoSpecies[]> | null = null;

async function ensureWebGemSpeciesPool(): Promise<WasmGemThermoSpecies[]> {
  if (webGemPoolCache) return webGemPoolCache;
  if (webGemPoolPromise) return webGemPoolPromise;
  webGemPoolPromise = (async () => {
    try {
      let rawText: string | null = null;
      const proc = (globalThis as { process?: { versions?: { node?: string }; cwd?: () => string } }).process;
      const isNode = Boolean(proc?.versions?.node) && typeof window === 'undefined';
      if (isNode && proc?.cwd) {
        const fsSpec = 'node:' + 'fs';
        const pathSpec = 'node:' + 'path';
        const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
          readFileSync: (p: string, enc: string) => string;
          existsSync: (p: string) => boolean;
        };
        const pathMod = (await import(/* @vite-ignore */ pathSpec)) as {
          resolve: (...segs: string[]) => string;
        };
        const p = pathMod.resolve(proc.cwd(), 'public', 'data', 'kb', 'thermo_gem.json');
        if (fsMod.existsSync(p)) rawText = fsMod.readFileSync(p, 'utf8');
      } else if (typeof fetch === 'function') {
        const res = await fetch('./data/kb/thermo_gem.json');
        if (res.ok) rawText = await res.text();
      }
      if (!rawText) return [];
      const parsed = JSON.parse(rawText) as {
        species?: Array<[string, string, number, number, number, number, number]>;
      };
      const pool: WasmGemThermoSpecies[] = (parsed.species ?? []).map((row) => ({
        formulaAscii: row[0],
        phase: row[1] === 'g' ? 'gas' : 'condensed',
        hf298Kj: row[2],
        s298J: row[3],
        cp298J: row[4],
        tMinK: row[5],
        tMaxK: row[6],
      }));
      webGemPoolCache = pool;
      return pool;
    } catch {
      return [];
    }
  })();
  return webGemPoolPromise;
}

/** 预留端侧 ONNX 补偿接口 1：表外物种标准生成自由能 ΔfG°(298K) / ΔfH° / S° 预测，供 WASM GEM 动态注入 */
export interface OnnxThermoPrediction {
  formulaAscii: string;
  phase: 'gas' | 'condensed';
  hf298Kj: number;
  s298J: number;
  cp298J: number;
  confidence: number;
  modelName: string;
}

export async function predictThermoDeltaGfOnnx(
  _graph: ChemGraph,
  formulaAscii: string,
  phase: 'gas' | 'condensed' = 'condensed'
): Promise<OnnxThermoPrediction | null> {
  const res = await runThermoDgfOnnx(formulaAscii, phase);
  if (!res) return null;
  return {
    formulaAscii,
    phase,
    hf298Kj: res.hf298Kj,
    s298J: res.s298J,
    cp298J: res.cp298J,
    confidence: res.confidence,
    modelName: res.modelName,
  };
}

/** 端侧 ONNX 补偿接口 2：溶质–溶剂路易斯酸碱结合能 ΔE_bind 预测（校准溶剂冲突强弱分级） */
export interface OnnxSolventBindingPrediction {
  solvent: string;
  bindingEnergyKjMol: number;
  conflictSeverity: 'none' | 'mild_coordination' | 'fatal_decomposition';
  confidence: number;
  modelName: string;
}

export async function predictSolventBindingEnergyOnnx(
  graph: ChemGraph,
  solvent: string,
  tempK = 298.15
): Promise<OnnxSolventBindingPrediction | null> {
  const res = await runSolventBindOnnx(graph, solvent, tempK);
  if (!res) return null;
  return {
    solvent,
    bindingEnergyKjMol: res.bindingEnergyKjMol,
    conflictSeverity: res.conflictSeverity,
    confidence: res.confidence,
    modelName: res.modelName,
  };
}

/** 预留端侧 ONNX 补偿接口 3：Web 端活化能垒 ΔG‡ 与动力学排序（桥接现有 predictWebBarrier） */
export async function predictBarrierOnnx(
  smiles: string
): Promise<BarrierPredictionResult | null> {
  try {
    return await predictWebBarrier(smiles);
  } catch {
    return null;
  }
}

export {
  estimateVbtSaltThermoWasm,
  runAdcrExploreWasm,
  type WasmVbtSaltRequest,
  type WasmVbtSaltEstimate,
  type WasmAdcrExploreRequest,
  type WasmAdcrExploreResult,
};

export async function solveInorganicEquilibrium(
  req: InorganicEquilibriumRequest,
  extraSpecies?: WasmGemThermoSpecies[]
): Promise<InorganicEquilibriumResult> {
  if (isTauriRuntime()) {
    try {
      return await invoke<InorganicEquilibriumResult>('solve_inorganic_equilibrium', { req });
    } catch {
      // 回退到同源 WASM GEM
    }
  }
  // 与桌面端 inorganic_gem.rs 严格同序：先走 Mode B / B2（水相离子平衡、强酸-硫氰酸盐、卤素-叠氮盐）
  const modeB = solveInorganicEquilibriumBrowserFallback(req);
  if (modeB.mode !== 'none' && modeB.mode !== 'nasa9_gem') {
    return modeB;
  }
  // Mode A：Web / Node 端运行与桌面端同源的 Rust WASM GEM（71 元素 / 1,556 物种 thermo_gem.json + 可选 VBT/ONNX 表外物种）
  try {
    const pool = await ensureWebGemSpeciesPool();
    if (pool.length > 0 && (await ensureChemCoreWasm())) {
      const autoOnnxSpecies: WasmGemThermoSpecies[] = [];
      const onnxNotes: string[] = [];
      const knownSet = new Set(pool.map((s) => s.formulaAscii.toLowerCase()));
      for (const r of req.reactants) {
        const f = (r.formula || '').trim();
        if (!f || knownSet.has(f.toLowerCase())) continue;
        // 表外物种自动触发端侧 thermo_dgf_gnn.onnx 补偿估算
        const pred = await predictThermoDeltaGfOnnx({ id: f, revision: 0, atoms: [], bonds: [], overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] } }, f, 'condensed');
        if (pred) {
          autoOnnxSpecies.push({
            formulaAscii: pred.formulaAscii,
            phase: pred.phase,
            hf298Kj: pred.hf298Kj,
            s298J: pred.s298J,
            cp298J: pred.cp298J,
            tMinK: 200,
            tMaxK: 3000,
          });
          knownSet.add(f.toLowerCase());
          onnxNotes.push(`表外物种 ${f} 已由 ${pred.modelName} 补算 (ΔfH°=${pred.hf298Kj} kJ/mol, S°=${pred.s298J} J/mol·K)`);
        }
      }
      const mergedPool = [
        ...pool,
        ...(extraSpecies ?? []),
        ...autoOnnxSpecies,
      ];
      const wasmRes = await solveInorganicGemWasm({
        reactants: req.reactants.map((r) => ({
          formula: r.formula,
          moles: r.moles ?? 1,
          title: r.title ?? '',
          isExcess: Boolean(r.isExcess),
        })),
        tempK: req.tempK ?? 298.15,
        pressureBar: req.pressureBar ?? 1.0,
        solvent: req.solvent ?? 'neat',
        speciesPool: mergedPool,
      });
      if (wasmRes.reacted || wasmRes.missingElements.length > 0) {
        return {
          mode: 'nasa9_gem',
          reacted: wasmRes.reacted,
          deltaGKj: wasmRes.deltaGKj,
          deltaHKj: wasmRes.deltaHKj,
          tempK: wasmRes.tempK,
          summaryZh: wasmRes.summaryZh,
          equationText: wasmRes.equationText,
          products: wasmRes.products.map((p) => ({
            formula: p.formula,
            displayFormula: p.formula,
            smiles: '',
            nameZh: p.formula,
            phase: p.phase,
            moles: p.moles,
            deltaGfKj: p.deltaGfKj,
          })),
          spectatorFormulas: wasmRes.spectatorFormulas,
          diagnostics: [...wasmRes.diagnostics, ...onnxNotes],
        };
      }
    }
  } catch {
    // WASM 不可用时回退轻量 JS
  }
  return modeB;
}

export interface InorganicSweepRequest {
  reactants: InorganicReactantInput[];
  tMinK: number;
  tMaxK: number;
  steps?: number;
  pressureBar?: number;
  solvent?: string;
}

export interface InorganicSweepSpeciesPoint {
  formula: string;
  displayFormula: string;
  nameZh: string;
  phase: string;
  moles: number;
}

export interface InorganicSweepPoint {
  tempK: number;
  deltaGKj: number;
  deltaHKj: number;
  gasMoles: number;
  reacted: boolean;
  species: InorganicSweepSpeciesPoint[];
}

export interface InorganicSweepResult {
  mode: string;
  pressureBar: number;
  transitionTempK: number | null;
  speciesKeys: string[];
  points: InorganicSweepPoint[];
  summaryZh: string;
}

export async function sweepInorganicEquilibrium(
  request: InorganicSweepRequest
): Promise<InorganicSweepResult | null> {
  if (isTauriRuntime()) {
    try {
      return await invoke<InorganicSweepResult>('sweep_inorganic_equilibrium', { request });
    } catch {
      // 回退到 Web WASM 71 元素 GEM 扫描
    }
  }
  try {
    const pool = await ensureWebGemSpeciesPool();
    if (pool.length === 0 || !(await ensureChemCoreWasm())) return null;
    const tMin = Math.max(150, request.tMinK);
    const tMax = Math.max(tMin + 20, request.tMaxK);
    const steps = Math.max(5, Math.min(45, request.steps ?? 25));
    const pressureBar = request.pressureBar ?? 1.0;
    const points: InorganicSweepPoint[] = [];
    const keySet = new Set<string>();
    let transitionTempK: number | null = null;
    let prevReacted: boolean | null = null;

    for (let i = 0; i < steps; i++) {
      const tempK = Math.round((tMin + ((tMax - tMin) * i) / (steps - 1)) * 10) / 10;
      const res = await solveInorganicGemWasm({
        reactants: request.reactants.map((r) => ({
          formula: r.formula,
          moles: r.moles ?? 1,
          title: r.title ?? '',
          isExcess: Boolean(r.isExcess),
        })),
        tempK,
        pressureBar,
        solvent: request.solvent ?? 'neat',
        speciesPool: pool,
      });
      if (res.missingElements.length > 0) {
        return null;
      }
      if (prevReacted !== null && prevReacted !== res.reacted && transitionTempK === null) {
        transitionTempK = tempK;
      }
      prevReacted = res.reacted;
      const species: InorganicSweepSpeciesPoint[] = res.reacted
        ? res.products.map((p) => {
            keySet.add(p.formula);
            return {
              formula: p.formula,
              displayFormula: p.formula,
              nameZh: p.formula,
              phase: p.phase,
              moles: p.moles,
            };
          })
        : request.reactants.map((r) => {
            keySet.add(r.formula);
            return {
              formula: r.formula,
              displayFormula: r.formula,
              nameZh: r.title || r.formula,
              phase: 'condensed',
              moles: r.moles ?? 1,
            };
          });
      const gasMoles = species
        .filter((s) => s.phase === 'gas')
        .reduce((acc, s) => acc + s.moles, 0);
      points.push({
        tempK,
        deltaGKj: res.deltaGKj,
        deltaHKj: res.deltaHKj,
        gasMoles: Math.round(gasMoles * 1000) / 1000,
        reacted: res.reacted,
        species,
      });
    }

    return {
      mode: 'wasm_gem_sweep',
      pressureBar,
      transitionTempK,
      speciesKeys: Array.from(keySet),
      points,
      summaryZh: `WASM 71 元素 GEM 连续温度扫描（${tMin.toFixed(0)}–${tMax.toFixed(0)} K，P = ${pressureBar} bar，共 ${steps} 点）${transitionTempK ? `，热力学转折点 ≈ ${transitionTempK.toFixed(0)} K` : ''}`,
    };
  } catch {
    return null;
  }
}

