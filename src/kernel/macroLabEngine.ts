/**
 * Carbene v0.9 宏观实验过程仿真引擎（Macro-Scale Reaction Lab Engine）
 *
 * 基于真实化学动力学（Eyring / Arrhenius）、热力学平衡（ΔG → K_eq）、
 * 集总热平衡 ODE（dT/dt）、理想气体状态方程（V_gas(t)）、
 * 反应物→产物连续RGB色度插值、沉淀生长与水溶液 pH(t) 演化，
 * 彻底替代旧版写死 0-240 min 与静态假现象的演示逻辑。
 */

import { computeSummary } from './localKernel';
import { resolvePhysicalState } from './physicalStateEngine';
import { SOLVENT_DESCRIPTORS } from './solventDescriptors';
import { estimateWebLiteReactionDeltaG } from './webLiteChemEngine';
import { inspectSolventReagentConflicts } from './propertyReactivityEngine';
import type { CanvasNode, ReactionEdge } from './types';
import {
  lightModeToDefaultWavelength,
  normalizeLightMode,
  wavelengthToLightMode,
  type SandboxDeductionResult,
  type SandboxReactionConditions,
  type SandboxSolvent,
} from './universalReactionSandbox';

export type MacroApparatusId =
  | 'round_bottom'
  | 'reflux_condenser'
  | 'schlenk_line'
  | 'test_tube_dry'
  | 'gas_collector'
  | 'autoclave'
  | 'photoreactor';

export interface MacroPhotonInfo {
  wavelengthNm: number;
  bandLabel: string;
  beamHex: string;
  photonEnergyEv: number;
}

export interface MacroSolventConflictBanner {
  severity: 'fatal' | 'warning';
  title: string;
  shortReason: string;
  recommendedSolvent: SandboxSolvent;
  recommendedSolventLabel: string;
  exothermicSpikeC: number;
}

export type MacroAdditionOrder =
  | 'simultaneous'
  | 'dropwise_b_to_a'
  | 'dropwise_a_to_b'
  | 'ice_bath_quench';

export type MacroTimeScale = 'linear' | 'log';

export interface MacroApparatusSpec {
  id: MacroApparatusId;
  name: string;
  subtitle: string;
  recommended: boolean;
  reason: string;
}

export interface MacroColorSpec {
  hex: string;
  label: string;
  opacity: number;
}

export interface MacroGasSpec {
  formula: string;
  name: string;
  hazard: 'inert' | 'flammable' | 'toxic' | 'corrosive' | 'oxidizer';
  colorHex: string;
  vaporTint: string | null;
  stoichPerLimiting: number;
  note: string;
}

export interface MacroPrecipitateSpec {
  formula: string;
  name: string;
  colorHex: string;
  texture: 'crystalline' | 'flocculent' | 'powder';
  note: string;
}

export interface MacroSpeciesTrack {
  id: string;
  name: string;
  formula: string;
  role: 'reactant' | 'product' | 'catalyst';
  coeff: number;
  initialMmol: number;
  colorHex: string;
}

export interface MacroTimePoint {
  progress: number; // 0..1
  timeSec: number;
  timeLabel: string;
  conversionPct: number;
  yieldPct: number;
  tempC: number;
  gasVolumeMl: number;
  gasRateMlPerSec: number;
  precipitateLoad: number; // 0..1
  solutionHex: string;
  solutionLabel: string;
  ph: number | null;
  speciesMmol: Record<string, number>;
}

export interface MacroEventLogItem {
  timeSec: number;
  timeLabel: string;
  kind: 'start' | 'gas' | 'color' | 'precipitate' | 'thermal' | 'complete' | 'warning';
  text: string;
}

export interface MacroWorkupStep {
  step: number;
  title: string;
  detail: string;
  category: 'quench' | 'gas' | 'filtration' | 'extraction' | 'wash' | 'dry' | 'purify';
}

export interface MacroProcessSnapshot {
  reactionTitle: string;
  equationText: string;
  isSolidState: boolean;
  isAqueous: boolean;
  belowThresholdWarning: string | null;
  solventConflictWarning: MacroSolventConflictBanner | null;
  heterogeneousNote: string | null;
  photonInfo: MacroPhotonInfo | null;
  recommendedApparatus: MacroApparatusId;
  apparatusOptions: MacroApparatusSpec[];
  activeApparatus: MacroApparatusId;
  additionOrder: MacroAdditionOrder;
  solventName: string;
  solventBpC: number;
  targetTempC: number;
  pressureBar: number;
  scaleMmol: number;
  deltaGKjMol: number | null;
  deltaGDaggerKjMol: number;
  halfLifeSec: number;
  halfLifeLabel: string;
  totalDurationSec: number;
  timeUnit: 'ms' | 's' | 'min' | 'h';
  eqConversionPct: number;
  initialColor: MacroColorSpec;
  finalColor: MacroColorSpec;
  gasEvolution: MacroGasSpec | null;
  precipitate: MacroPrecipitateSpec | null;
  species: MacroSpeciesTrack[];
  timeline: MacroTimePoint[];
  eventLog: MacroEventLogItem[];
  phenomenaBullets: string[];
  hazardWarnings: string[];
  workupSteps: MacroWorkupStep[];
  elnMarkdown: string;
}

const SOLVENT_META: Record<string, { name: string; bpC: number; isAqueous: boolean; isDry: boolean }> = Object.fromEntries(
  Object.entries(SOLVENT_DESCRIPTORS).map(([key, d]) => [
    key,
    {
      name:
        key === 'neat'
          ? '无溶剂（固相/干法）'
          : key === 'protic_alcohol'
            ? '乙醇 (EtOH)'
            : d.nameZh,
      bpC: key === 'neat' ? 999 : Math.round(d.boilingPointK - 273.15),
      isAqueous: key === 'water',
      isDry: key === 'neat',
    },
  ])
);

export function formatMacroTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0 s';
  if (sec < 1) return `${Math.round(sec * 1000)} ms`;
  if (sec < 60) return `${sec < 10 ? sec.toFixed(1) : Math.round(sec)} s`;
  if (sec < 3600) {
    const m = sec / 60;
    return `${m < 10 ? m.toFixed(1) : Math.round(m)} min`;
  }
  const h = sec / 3600;
  return `${h < 10 ? h.toFixed(1) : Math.round(h)} h`;
}

function parseHexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function interpolateHex(a: string, b: string, t: number): string {
  const f = Math.max(0, Math.min(1, t));
  const [r1, g1, b1] = parseHexRgb(a);
  const [r2, g2, b2] = parseHexRgb(b);
  const r = Math.round(r1 + (r2 - r1) * f);
  const g = Math.round(g1 + (g2 - g1) * f);
  const bl = Math.round(b1 + (b2 - b1) * f);
  return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function inferStateColor(texts: string[], isSolidState: boolean): MacroColorSpec {
  const joined = texts.join(' ').toLowerCase();
  if (/kmno4|mno4|高锰酸/.test(joined)) return { hex: '#a21caf', label: '深紫红色 (MnO₄⁻)', opacity: 0.9 };
  if (/\bbr2\b|brbr|液溴|溴水|溴单质/.test(joined)) return { hex: '#b45309', label: '红棕色 (Br₂)', opacity: 0.88 };
  if (/k2cr2o7|cr2o7|重铬酸/.test(joined)) return { hex: '#ea580c', label: '橙红色 (Cr₂O₇²⁻)', opacity: 0.86 };
  if (/cr3\+|crcl3|铬\(iii\)/.test(joined)) return { hex: '#15803d', label: '蓝绿色 (Cr³⁺)', opacity: 0.82 };
  if (/cu2\+|cuso4|cucl2|硫酸铜|氯化铜|铜离子/.test(joined)) return { hex: '#0284c7', label: '天蓝色 (Cu²⁺)', opacity: 0.82 };
  if (/fe3\+|fecl3|febr3|氯化铁|溴化铁|硝酸铁/.test(joined)) return { hex: '#d97706', label: '棕黄色 (Fe³⁺)', opacity: 0.82 };
  if (/fe2\+|feso4|fecl2|硫酸亚铁|氯化亚铁/.test(joined)) return { hex: '#65a30d', label: '浅绿色 (Fe²⁺)', opacity: 0.72 };
  if (/\bi2\b|碘单质|碘水|碘蒸气/.test(joined)) return { hex: '#92400e', label: '棕褐色 (I₂)', opacity: 0.86 };
  if (/mno2|二氧化锰/.test(joined) && isSolidState) return { hex: '#334155', label: '灰黑混合粉末 (含 MnO₂)', opacity: 0.95 };
  if (/p4s3|三硫化四磷/.test(joined)) return { hex: '#ca8a04', label: '淡黄色晶粉 / 氧化体系', opacity: 0.86 };
  if (/no2|硝基苯|nitro/.test(joined)) return { hex: '#eab308', label: '淡黄色油状液', opacity: 0.78 };
  if (isSolidState) return { hex: '#e2e8f0', label: '白色结晶固体', opacity: 0.94 };
  return { hex: '#dbeafe', label: '无色澄清溶液', opacity: 0.52 };
}

function detectGasEvolution(productTexts: string[], productFormulas: string[], productCoeffs: number[]): MacroGasSpec | null {
  for (let i = 0; i < productTexts.length; i++) {
    const t = `${productTexts[i]} ${productFormulas[i] ?? ''}`.toLowerCase();
    const f = (productFormulas[i] ?? '').trim();
    const coeff = productCoeffs[i] ?? 1;
    if (f === 'O2' || /\bo2\b|氧气/.test(t)) {
      return {
        formula: 'O₂',
        name: '氧气',
        hazard: 'oxidizer',
        colorHex: '#38bdf8',
        vaporTint: null,
        stoichPerLimiting: coeff,
        note: '无色助燃气体，可使带火星木条复燃，建议排水法或向上排空气法收集',
      };
    }
    if (f === 'NO2' || /\bno2\b|二氧化氮/.test(t)) {
      return {
        formula: 'NO₂',
        name: '二氧化氮',
        hazard: 'toxic',
        colorHex: '#b45309',
        vaporTint: 'rgba(180, 83, 9, 0.36)',
        stoichPerLimiting: coeff,
        note: '红棕色刺激性有毒气体，必须在通风橱操作并用 NaOH 碱液吸收尾气',
      };
    }
    if (f === 'Cl2' || /\bcl2\b|氯气/.test(t)) {
      return {
        formula: 'Cl₂',
        name: '氯气',
        hazard: 'toxic',
        colorHex: '#a3e635',
        vaporTint: 'rgba(163, 230, 53, 0.32)',
        stoichPerLimiting: coeff,
        note: '黄绿色剧毒氧化性气体，需碱液吸收尾气',
      };
    }
    if (f === 'H2' || /\bh2\b|氢气/.test(t)) {
      return {
        formula: 'H₂',
        name: '氢气',
        hazard: 'flammable',
        colorHex: '#7dd3fc',
        vaporTint: null,
        stoichPerLimiting: coeff,
        note: '无色易燃气体，严禁明火与静电，通风橱排放',
      };
    }
    if (f === 'CO2' || /\bco2\b|二氧化碳/.test(t)) {
      return {
        formula: 'CO₂',
        name: '二氧化碳',
        hazard: 'inert',
        colorHex: '#cbd5e1',
        vaporTint: null,
        stoichPerLimiting: coeff,
        note: '无色较重气体，可使澄清石灰水变浑浊',
      };
    }
    if (f === 'HBr' || f === 'BrH' || /\bhbr\b|溴化氢/.test(t)) {
      return {
        formula: 'HBr',
        name: '溴化氢',
        hazard: 'corrosive',
        colorHex: '#f59e0b',
        vaporTint: 'rgba(226, 232, 240, 0.35)',
        stoichPerLimiting: coeff,
        note: '遇空气水汽生成白雾，强腐蚀性，需倒置漏斗碱液防倒吸吸收',
      };
    }
    if (f === 'HCl' || f === 'ClH' || /\bhcl\b|氯化氢/.test(t)) {
      return {
        formula: 'HCl',
        name: '氯化氢',
        hazard: 'corrosive',
        colorHex: '#f59e0b',
        vaporTint: 'rgba(226, 232, 240, 0.35)',
        stoichPerLimiting: coeff,
        note: '遇空气生成酸雾，需倒置漏斗水/碱液防倒吸吸收',
      };
    }
    if (f === 'NH3' || f === 'H3N' || /\bnh3\b|氨气/.test(t)) {
      return {
        formula: 'NH₃',
        name: '氨气',
        hazard: 'corrosive',
        colorHex: '#67e8f9',
        vaporTint: null,
        stoichPerLimiting: coeff,
        note: '刺激性碱性气体，可用稀硫酸或水吸收（防倒吸）',
      };
    }
    if (f === 'SO2' || /\bso2\b|二氧化硫/.test(t)) {
      return {
        formula: 'SO₂',
        name: '二氧化硫',
        hazard: 'toxic',
        colorHex: '#fde047',
        vaporTint: 'rgba(253, 224, 71, 0.22)',
        stoichPerLimiting: coeff,
        note: '刺激性有毒酸性气体，需 NaOH 溶液吸收',
      };
    }
    if (f === 'H2S' || /\bh2s\b|硫化氢/.test(t)) {
      return {
        formula: 'H₂S',
        name: '硫化氢',
        hazard: 'toxic',
        colorHex: '#facc15',
        vaporTint: null,
        stoichPerLimiting: coeff,
        note: '臭鸡蛋味剧毒易燃气体，需 CuSO₄ 或碱液吸收',
      };
    }
    if (f === 'N2' || /\bn2\b|氮气/.test(t)) {
      return {
        formula: 'N₂',
        name: '氮气',
        hazard: 'inert',
        colorHex: '#94a3b8',
        vaporTint: null,
        stoichPerLimiting: coeff,
        note: '无色惰性气体，注意控制释放速率防冲料',
      };
    }
  }
  return null;
}

function detectPrecipitate(productTexts: string[], productFormulas: string[], isSolidState: boolean): MacroPrecipitateSpec | null {
  if (isSolidState) return null;
  const joined = productTexts.join(' ').toLowerCase();
  const fSet = new Set(productFormulas);
  if (fSet.has('BaSO4') || fSet.has('BaO4S') || /baso4|硫酸钡/.test(joined)) {
    return { formula: 'BaSO₄', name: '硫酸钡白色沉淀', colorHex: '#f8fafc', texture: 'crystalline', note: '致密白色细晶沉淀（不溶于稀酸）' };
  }
  if (fSet.has('AlH3O3') || /al\(oh\)3|氢氧化铝/.test(joined)) {
    return { formula: 'Al(OH)₃', name: '氢氧化铝白色胶状沉淀', colorHex: '#f1f5f9', texture: 'flocculent', note: '白色半透明絮状/胶状沉淀（两性，过量强碱可溶）' };
  }
  if (fSet.has('FeH3O3') || /fe\(oh\)3|氢氧化铁/.test(joined)) {
    return { formula: 'Fe(OH)₃', name: '氢氧化铁红褐色沉淀', colorHex: '#9a3412', texture: 'flocculent', note: '典型红褐色絮状沉淀' };
  }
  if (fSet.has('CuH2O2') || /cu\(oh\)2|氢氧化铜/.test(joined)) {
    return { formula: 'Cu(OH)₂', name: '氢氧化铜蓝色絮状沉淀', colorHex: '#0284c7', texture: 'flocculent', note: '天蓝色絮状沉淀（加热分解为黑色 CuO）' };
  }
  if (fSet.has('AgCl') || /agcl|氯化银/.test(joined)) {
    return { formula: 'AgCl', name: '氯化银白色凝乳状沉淀', colorHex: '#f8fafc', texture: 'flocculent', note: '白色凝乳状沉淀，见光缓慢变灰' };
  }
  if (fSet.has('AgBr') || /agbr|溴化银/.test(joined)) {
    return { formula: 'AgBr', name: '溴化银淡黄色沉淀', colorHex: '#fef08a', texture: 'powder', note: '淡黄色感光沉淀' };
  }
  if (fSet.has('AgI') || fSet.has('PbI2') || /agi|pbi2|碘化银|碘化铅/.test(joined)) {
    return { formula: fSet.has('PbI2') ? 'PbI₂' : 'AgI', name: fSet.has('PbI2') ? '碘化铅金黄色沉淀' : '碘化银黄色沉淀', colorHex: '#facc15', texture: 'crystalline', note: '亮黄色结晶沉淀' };
  }
  if (fSet.has('CaCO3') || fSet.has('CCaO3') || /caco3|碳酸钙/.test(joined)) {
    return { formula: 'CaCO₃', name: '碳酸钙白色沉淀', colorHex: '#f8fafc', texture: 'powder', note: '白色细粉末沉淀' };
  }
  if (fSet.has('MnO2') || fSet.has('O2Mn') || /二氧化锰沉淀/.test(joined)) {
    return { formula: 'MnO₂', name: '二氧化锰棕黑色沉淀', colorHex: '#3f3f46', texture: 'powder', note: '棕黑色微细沉淀' };
  }
  if (/沉淀|ksp/.test(joined)) {
    return { formula: '沉淀', name: '不溶性沉淀析出', colorHex: '#e2e8f0', texture: 'powder', note: '反应析出不溶性固相沉淀' };
  }
  return null;
}

function estimateInitialAndFinalPh(reactantFormulas: string[], productFormulas: string[], isAqueous: boolean): { pH0: number; pH1: number } | null {
  if (!isAqueous) return null;
  const strongAcids = new Set(['HCl', 'ClH', 'HBr', 'BrH', 'HNO3', 'H2SO4', 'H2O4S']);
  const strongBases = new Set(['NaOH', 'HNaO', 'KOH', 'HKO', 'BaH2O2', 'CaO2H2']);
  const weakAcids = new Set(['C2H4O2', 'H3PO4', 'H3O4P', 'H2CO3', 'AlKO8S2']);
  const hasSA = reactantFormulas.some((f) => strongAcids.has(f));
  const hasSB = reactantFormulas.some((f) => strongBases.has(f));
  const hasWA = reactantFormulas.some((f) => weakAcids.has(f));
  const prodSA = productFormulas.some((f) => strongAcids.has(f));
  const prodSB = productFormulas.some((f) => strongBases.has(f));
  if (hasSA && hasSB) return { pH0: 1.5, pH1: 7.0 };
  if (hasSA) return { pH0: 1.2, pH1: prodSA ? 1.8 : 4.5 };
  if (hasSB && hasWA) return { pH0: 12.2, pH1: 7.8 };
  if (hasSB) return { pH0: 12.8, pH1: prodSB ? 11.8 : 8.2 };
  if (hasWA) return { pH0: 3.4, pH1: 5.8 };
  return { pH0: 7.0, pH1: prodSA ? 2.2 : prodSB ? 11.5 : 7.0 };
}

export interface SimulateMacroInput {
  reactants: CanvasNode[];
  products?: CanvasNode[];
  catalysts?: CanvasNode[];
  edge?: ReactionEdge | null;
  deduction?: SandboxDeductionResult | null;
  conditions: SandboxReactionConditions;
  scaleMmol?: number;
  apparatusOverride?: MacroApparatusId | null;
  additionOrder?: MacroAdditionOrder;
  timeScale?: MacroTimeScale;
}

export function simulateMacroProcess(input: SimulateMacroInput): MacroProcessSnapshot {
  const {
    reactants,
    products: explicitProducts = [],
    catalysts: explicitCatalysts = [],
    edge = null,
    deduction = null,
    conditions,
    scaleMmol = 10,
    apparatusOverride = null,
    additionOrder = 'simultaneous',
    timeScale = 'linear',
  } = input;

  const targetTempK = Math.max(195, Math.min(1800, conditions.tempK || 298.15));
  const targetTempC = Math.round((targetTempK - 273.15) * 10) / 10;
  const pressureBar = Math.max(0.01, conditions.pressureBar || 1);

  const solventKey = conditions.solvent || 'neat';
  const solventInfo = SOLVENT_META[solventKey] ?? { name: solventKey, bpC: 100, isAqueous: false, isDry: false };

  // 收集产物与催化剂列表（若未传入显式催化剂，则从 deduction.newEdges 中提取催化剂节点，避免把 MnO2/FeBr3 当作消耗反应物）
  const deducedCatIds = new Set<string>();
  const mainDeducedEdge = deduction?.newEdges?.[deduction.newEdges.length - 1];
  if (mainDeducedEdge?.catalystRefs) {
    for (const ref of mainDeducedEdge.catalystRefs) {
      if (ref.startsWith('existing:')) deducedCatIds.add(ref.slice('existing:'.length));
    }
  }
  const prodItems: Array<{ id: string; title: string; formula: string; coeff: number; notes: string; graph?: CanvasNode['graph'] }> = [];
  if (explicitProducts.length > 0) {
    explicitProducts.forEach((p) => {
      const coeff = edge?.products.find((e) => e.node_id === p.id)?.coeff ?? 1;
      prodItems.push({ id: p.id, title: p.title, formula: computeSummary(p.graph).formula, coeff, notes: p.notes || '', graph: p.graph });
    });
  } else if (deduction?.matched && !deduction.stage1Blocked && deduction.newNodes && deduction.newNodes.length > 0) {
    const prodTempKeys = mainDeducedEdge
      ? new Set(
          mainDeducedEdge.productRefs
            .filter((r) => r.startsWith('new:'))
            .map((r) => r.slice('new:'.length))
        )
      : null;
    deduction.newNodes.forEach((bp, i) => {
      if (prodTempKeys && prodTempKeys.size > 0 && !prodTempKeys.has(bp.tempKey)) return;
      const pIdx = mainDeducedEdge ? mainDeducedEdge.productRefs.indexOf(`new:${bp.tempKey}`) : i;
      const coeff = (pIdx >= 0 ? mainDeducedEdge?.productCoeffs?.[pIdx] : undefined) ?? 1;
      prodItems.push({ id: bp.tempKey, title: bp.title, formula: computeSummary(bp.graph).formula, coeff, notes: bp.notes || '', graph: bp.graph });
    });
  }

  // 若无反应边且 deduction 识别出固体催化剂（如 KClO3 + MnO2 中的 MnO2），将其从反应物移入催化剂列表
  const hasHalateNode = reactants.some((r) => ['ClKO3', 'KClO3', 'ClNaO3', 'NaClO3'].includes(computeSummary(r.graph).formula));
  const autoCatNodes: CanvasNode[] = [];
  const activeReactants: CanvasNode[] = [];
  for (const r of reactants) {
    const f = computeSummary(r.graph).formula;
    const isAutoHalateCat =
      hasHalateNode &&
      (f === 'MnO2' || f === 'O2Mn' || f === 'Fe2O3' || f === 'O3Fe2' || f === 'CuO' || f === 'OCu');
    if (deducedCatIds.has(r.id) || isAutoHalateCat) {
      autoCatNodes.push(r);
    } else {
      activeReactants.push(r);
    }
  }
  const effectiveReactants = activeReactants.length > 0 ? activeReactants : reactants;

  const reactItems = effectiveReactants.map((r, i) => {
    const rIdx = mainDeducedEdge ? mainDeducedEdge.reactantRefs.indexOf(`existing:${r.id}`) : i;
    const coeff =
      edge?.reactants.find((e) => e.node_id === r.id)?.coeff ??
      (rIdx >= 0 ? mainDeducedEdge?.reactantCoeffs?.[rIdx] : undefined) ??
      r.stoich_ratio ??
      1;
    return { id: r.id, title: r.title, formula: computeSummary(r.graph).formula, coeff: Math.max(0.1, coeff), notes: r.notes || '', graph: r.graph };
  });

  const mergedCatalysts = [...explicitCatalysts];
  for (const c of autoCatNodes) {
    if (!mergedCatalysts.some((x) => x.id === c.id)) mergedCatalysts.push(c);
  }
  const catItems = mergedCatalysts.map((c) => ({
    id: c.id,
    title: c.title,
    formula: computeSummary(c.graph).formula,
  }));

  const reactFormulas = reactItems.map((r) => r.formula);
  const prodFormulas = prodItems.map((p) => p.formula);
  const reactNameTexts = reactItems.map((r) => `${r.title} ${r.formula}`);
  const prodNameTexts = prodItems.map((p) => `${p.title} ${p.formula}`);
  const catTexts = catItems.map((c) => `${c.title} ${c.formula}`);

  // 基于第一性原理 resolvePhysicalState 动态判定真实反应物与产物相态（绝不再依赖硬编码分子式白名单）
  const evalTempK = Math.max(50, targetTempC + 273.15);
  const reactantPhases = reactants.map((n) =>
    resolvePhysicalState(n.graph, evalTempK, solventKey as SandboxSolvent, n.title).state
  );
  const productPhases = prodItems.map((p) =>
    p.graph ? resolvePhysicalState(p.graph, evalTempK, solventKey as SandboxSolvent, p.title).state : 'l'
  );
  const hasHalateOrCarbonateSolid = reactFormulas.some((f) =>
    ['ClKO3', 'KClO3', 'ClNaO3', 'NaClO3', 'CaCO3', 'CCaO3', 'NaHCO3', 'CHNaO3'].includes(f)
  );
  const hasNonSolidReactant = reactantPhases.some((p) => p === 'l' || p === 'g' || p === 'aq');
  const hasGasReactant = reactantPhases.some((p) => p === 'g');
  const allReactantsSolid = reactantPhases.length > 0 && reactantPhases.every((p) => p === 's');
  const isSolidState =
    (hasHalateOrCarbonateSolid && !solventInfo.isAqueous && !hasNonSolidReactant) ||
    (solventInfo.isDry && allReactantsSolid);
  const isAqueous = solventInfo.isAqueous || (solventKey === 'neat' && reactFormulas.includes('H2O'));
  const hasLiquidProduct = productPhases.some((p) => p === 'l');

  // 1) 光化学辐照识别（条件波长 / 光照波段 / 边上光波卡）
  const hasPhotonCard =
    catItems.some((c) => /hν|光子|光波|photon/i.test(c.title)) ||
    reactItems.some((r) => /hν|光子|光波|photon/i.test(r.title)) ||
    /光催化|光化学|光卤代|光环加成|hν/i.test(`${edge?.step_label ?? ''} ${deduction?.title ?? ''}`);
  const normLight = normalizeLightMode(conditions.lightMode);
  const rawWavelength =
    conditions.wavelengthNm && conditions.wavelengthNm > 0
      ? conditions.wavelengthNm
      : normLight !== 'dark'
        ? lightModeToDefaultWavelength(normLight)
        : hasPhotonCard
          ? 365
          : null;
  const photonInfo: MacroPhotonInfo | null =
    rawWavelength && rawWavelength > 0
      ? (() => {
          const nm = Math.round(rawWavelength);
          const band = wavelengthToLightMode(nm);
          const bandLabel =
            band === 'uvc'
              ? 'UV-C 深紫外'
              : band === 'uvb'
                ? 'UV-B 中紫外'
                : band === 'uva'
                  ? 'UV-A 近紫外'
                  : band === 'vis'
                    ? '可见光'
                    : '近红外';
          const beamHex =
            nm < 280
              ? '#7c3aed'
              : nm < 315
                ? '#6d28d9'
                : nm < 400
                  ? '#8b5cf6'
                  : nm < 490
                    ? '#3b82f6'
                    : nm < 570
                      ? '#10b981'
                      : nm < 620
                        ? '#f59e0b'
                        : nm <= 700
                          ? '#ef4444'
                          : '#b91c1c';
          return {
            wavelengthNm: nm,
            bandLabel,
            beamHex,
            photonEnergyEv: Math.round((1239.84 / nm) * 100) / 100,
          };
        })()
      : null;

  // 2) Stage-1 溶剂-试剂相容性冲突联动（如 Tf2O + DMF、NaH + H2O）
  const rawConflict =
    deduction?.solventConflict ??
    inspectSolventReagentConflicts(reactants, solventKey as SandboxSolvent);
  const solventConflictWarning: MacroSolventConflictBanner | null = rawConflict
    ? {
        severity: rawConflict.severity,
        title: rawConflict.title,
        shortReason: rawConflict.shortReason,
        recommendedSolvent: rawConflict.recommendedSolvent,
        recommendedSolventLabel: rawConflict.recommendedSolventLabel,
        exothermicSpikeC: rawConflict.severity === 'fatal' ? 42 : 18,
      }
    : null;

  // 3) 非均相低溶解度固-液悬浮体系检测（如无水 DMF/THF/DCM 中加入 LiOH/NaOH/K2CO3/NaH/无机氧化物等）
  const INORGANIC_LOW_SOL_RE = /^(HLiO|LiOH|HNaO|NaOH|HKO|KOH|CK2O3|K2CO3|CCs2O3|Cs2CO3|CHNaO3|NaHCO3|HNa|NaH|MnO2|O2Mn|AlCl3|FeBr3|FeCl3|CuI|AgNO3|ClNa|NaCl|BH4Na|NaBH4|AlH4Li|LiAlH4|CaCO3|CCaO3)$/;
  const lowSolSpecies = [...reactItems, ...catItems].filter(
    (sp) =>
      INORGANIC_LOW_SOL_RE.test(sp.formula) ||
      /氢氧化锂|氢氧化钠|氢氧化钾|碳酸钾|碳酸铯|氢化钠|二氧化锰|无水碳酸钠/.test(sp.title)
  );
  const isOrganicAproticSolvent =
    !isSolidState &&
    !solventInfo.isAqueous &&
    ['dmf', 'dmso', 'dcm', 'anhydrous_thf', 'toluene', 'acetonitrile', 'ccl4'].includes(solventKey);
  const heterogeneousNote: string | null =
    isOrganicAproticSolvent && lowSolSpecies.length > 0
      ? `非均相固-液悬浮体系：${lowSolSpecies.map((s) => s.title).join('、')} 在${solventInfo.name}中溶解度极低，体系呈悬浮液且受固-液界面传质限制（需高速搅拌）`
      : null;

  // 检查是否未达热分解温度阈值，或当前条件引擎判定无反应
  let belowThresholdWarning: string | null = null;
  let isTempThresholdBlock = false;
  if (reactFormulas.some((f) => f === 'ClKO3' || f === 'KClO3' || f === 'ClNaO3' || f === 'NaClO3')) {
    const hasCat = catItems.length > 0 || reactFormulas.some((f) => f === 'MnO2' || f === 'O2Mn' || f === 'Fe2O3' || f === 'CuO');
    const threshK = hasCat ? 430 : 650;
    if (targetTempK < threshK) {
      isTempThresholdBlock = true;
      belowThresholdWarning = hasCat
        ? `当前浴温 ${targetTempC} °C (${Math.round(targetTempK)} K) 低于 MnO₂ 催化氯酸盐分解阈值（≥ 157 °C / 430 K），请调高温度后观察产氧`
        : `当前浴温 ${targetTempC} °C (${Math.round(targetTempK)} K) 低于氯酸盐无催化热分解阈值（≥ 377 °C / 650 K），请升温或加入 MnO₂ 催化剂`;
    }
  } else if (deduction && (!deduction.matched || deduction.stage1Blocked) && prodItems.length === 0) {
    belowThresholdWarning =
      deduction.safetyWarning ||
      deduction.summary ||
      '当前反应物在该温度/溶剂条件下未检出可行的化学反应路径（如需催化或升温请先调整条件或添加催化剂）。';
  }

  // 热力学 ΔG 与活化能垒 ΔG‡
  let deltaGKjMol: number | null = deduction?.deltaGKjMol ?? null;
  if (deltaGKjMol === null && reactItems.length > 0 && prodItems.length > 0) {
    deltaGKjMol = estimateWebLiteReactionDeltaG(
      reactItems.map((r) => ({ graph: r.graph, coeff: r.coeff })),
      prodItems.filter((p) => p.graph).map((p) => ({ graph: p.graph!, coeff: p.coeff })),
      solventKey
    );
  }
  if (deltaGKjMol === null) {
    deltaGKjMol = hasHalateOrCarbonateSolid ? -224.0 : -45.0;
  }

  // 现象识别：初态/终态颜色、气体、沉淀、pH（提前识别沉淀以校准离子沉淀活化能垒）
  // 仅使用标题与分子式识别，避免备注 prose（如“隔绝氧气”“参考 KMnO4”）触发误报
  const initialColor = inferStateColor([...reactNameTexts, ...catTexts], isSolidState);
  const finalColor = inferStateColor([...prodNameTexts, ...catTexts], isSolidState);
  const gasEvolution = detectGasEvolution(prodNameTexts, prodFormulas, prodItems.map((p) => p.coeff));
  const precipitate = detectPrecipitate(prodNameTexts, prodFormulas, isSolidState);
  const phRange = estimateInitialAndFinalPh(reactFormulas, prodFormulas, isAqueous);

  const baseBarrierKj =
    deduction?.deltaGDaggerKjMol ??
    (hasHalateOrCarbonateSolid
      ? catItems.length > 0
        ? 112.0
        : 158.0
      : precipitate && isAqueous
        ? 18.0
        : Math.abs(deltaGKjMol) > 120
          ? 42.0
          : deltaGKjMol < -30
            ? 76.0
            : 88.0);

  // 用 Eyring 方程计算当前温度下的真实半衰期 t½ (秒)
  // k = (kB * T / h) * exp(-ΔG‡ / (R * T))
  const kB = 1.380649e-23;
  const hPlanck = 6.62607015e-34;
  const R = 8.314462618;
  const eyringPrefactor = (kB * targetTempK) / hPlanck;
  const exponent = -(baseBarrierKj * 1000) / (R * targetTempK);
  const kRate = Math.max(1e-8, Math.min(1e4, eyringPrefactor * Math.exp(exponent)));
  const rawHalfLifeSec = Math.LN2 / kRate;
  const halfLifeSec = belowThresholdWarning ? 1e7 : Math.max(0.15, Math.min(3600 * 12, rawHalfLifeSec));
  const halfLifeLabel = belowThresholdWarning
    ? isTempThresholdBlock
      ? '极慢（未达温度阈值）'
      : '不反应（当前条件无可行路径）'
    : formatMacroTime(halfLifeSec);

  // 自适应总模拟时长：~5.2 × t½（使曲线完整展现从 0% → 97% 演化！）
  const totalDurationSec = belowThresholdWarning
    ? 600
    : Math.max(5, Math.min(3600 * 12, halfLifeSec * 5.2));
  const timeUnit: MacroProcessSnapshot['timeUnit'] =
    totalDurationSec < 2 ? 'ms' : totalDurationSec < 120 ? 's' : totalDurationSec < 7200 ? 'min' : 'h';

  // 平衡转化率（由 ΔG 决定；使用 clamped logistic sigmoid 避免强放能时 Math.exp 溢出得到 NaN）
  const rawExp = -(deltaGKjMol * 1000) / (R * targetTempK);
  const fracEq = rawExp >= 40 ? 1 : rawExp <= -40 ? 0 : 1 / (1 + Math.exp(-rawExp));
  const eqConversionPct = belowThresholdWarning
    ? 0
    : Math.round(Math.min(99.5, Math.max(0, fracEq * 100)) * 10) / 10;

  // 推荐装置
  const recommendedApparatus: MacroApparatusId =
    pressureBar >= 3
      ? 'autoclave'
      : isSolidState
        ? 'test_tube_dry'
        : photonInfo
          ? 'photoreactor'
          : gasEvolution
            ? 'gas_collector'
            : targetTempC >= solventInfo.bpC - 5
              ? 'reflux_condenser'
              : solventKey === 'anhydrous_thf'
                ? 'schlenk_line'
                : 'round_bottom';

  const activeApparatus = apparatusOverride ?? recommendedApparatus;

  const apparatusOptions: MacroApparatusSpec[] = [
    {
      id: 'round_bottom',
      name: '圆底烧瓶 + 磁力搅拌',
      subtitle: '常规液相控温反应',
      recommended: recommendedApparatus === 'round_bottom',
      reason: '适用于常压液相均相/沉淀反应，配温度计与浴槽控温',
    },
    {
      id: 'photoreactor',
      name: '光化学反应釜（LED / 汞灯）',
      subtitle: '波长精准辐照控温',
      recommended: recommendedApparatus === 'photoreactor',
      reason: photonInfo
        ? `体系启用 ${photonInfo.wavelengthNm} nm (${photonInfo.bandLabel}) 辐照，需石英套管与波长匹配光源`
        : '适用于光催化与自由基光化学反应，配备石英套管与冷阱',
    },
    {
      id: 'test_tube_dry',
      name: '倾斜硬质试管 + 加热炉',
      subtitle: '固相干法热分解',
      recommended: recommendedApparatus === 'test_tube_dry',
      reason: '试管口略向下倾斜防冷凝水倒流炸裂，适合氯酸钾/碳酸盐干烧',
    },
    {
      id: 'gas_collector',
      name: '烧瓶 + 导气量筒集气',
      subtitle: '气体逸出定量监测',
      recommended: recommendedApparatus === 'gas_collector',
      reason: '实时导气并计量产气体积 V(t)，便于尾气吸收与安全泄压',
    },
    {
      id: 'reflux_condenser',
      name: '圆底烧瓶 + 球形回流冷凝管',
      subtitle: '近沸点加热回流',
      recommended: recommendedApparatus === 'reflux_condenser',
      reason: `目标温度接近溶剂沸点（${solventInfo.bpC} °C），需冷凝回流防挥发`,
    },
    {
      id: 'schlenk_line',
      name: 'Schlenk 无水无氧装置',
      subtitle: 'N₂ / Ar 惰性保护',
      recommended: recommendedApparatus === 'schlenk_line',
      reason: '隔绝水氧，适用于对湿气或空气敏感试剂',
    },
    {
      id: 'autoclave',
      name: '不锈钢高压反应釜',
      subtitle: '高压/超沸点体系',
      recommended: recommendedApparatus === 'autoclave',
      reason: `体系压力 ${pressureBar} bar，需耐压密封釜与爆破片保护`,
    },
  ];

  // 构建物种追踪列表
  const speciesPalette = ['#38bdf8', '#f59e0b', '#a855f7', '#10b981', '#ec4899', '#ef4444'];
  const baseCoeff = reactItems[0]?.coeff ?? 1;
  const species: MacroSpeciesTrack[] = [
    ...reactItems.map((r, i) => ({
      id: r.id,
      name: r.title,
      formula: r.formula,
      role: 'reactant' as const,
      coeff: r.coeff,
      initialMmol: Math.round(((scaleMmol * r.coeff) / baseCoeff) * 100) / 100,
      colorHex: speciesPalette[i % speciesPalette.length],
    })),
    ...prodItems.map((p, i) => ({
      id: p.id,
      name: p.title,
      formula: p.formula,
      role: 'product' as const,
      coeff: p.coeff,
      initialMmol: 0,
      colorHex: speciesPalette[(reactItems.length + i) % speciesPalette.length],
    })),
    ...catItems.map((c) => ({
      id: c.id,
      name: c.title,
      formula: c.formula,
      role: 'catalyst' as const,
      coeff: 0.1,
      initialMmol: Math.round(scaleMmol * 0.1 * 100) / 100,
      colorHex: '#94a3b8',
    })),
  ];

  // 集总热平衡 + 动力学 ODE 积分（61 个高分辨率采样点）
  const N = 60;
  const timeline: MacroTimePoint[] = [];
  const kEff = Math.LN2 / halfLifeSec;
  const additionFactor = additionOrder === 'dropwise_b_to_a' || additionOrder === 'dropwise_a_to_b' ? 0.55 : additionOrder === 'ice_bath_quench' ? 0.35 : 1.0;
  const bathTempC = additionOrder === 'ice_bath_quench' ? Math.min(targetTempC, 0) : targetTempC;
  // 体系等效热容 (J/K)：液相约 120 J/K（约 30 mL 溶剂），固相约 35 J/K
  const heatCapacityJK = (isSolidState ? 35 : 120) * Math.max(0.5, scaleMmol / 10);
  const coolingRate = 1.8 / Math.max(15, totalDurationSec * 0.18); // s^-1

  let curTempC = bathTempC;
  let prevTimeSec = 0;
  let prevConv = 0;

  for (let i = 0; i <= N; i++) {
    const progress = i / N;
    const timeSec =
      timeScale === 'log' && progress > 0
        ? totalDurationSec * Math.pow(progress, 2.2)
        : totalDurationSec * progress;
    const dt = Math.max(0, timeSec - prevTimeSec);

    const fracComplete = belowThresholdWarning ? 0 : 1 - Math.exp(-kEff * additionFactor * timeSec);
    const conversionPct = Math.round(eqConversionPct * fracComplete * 10) / 10;
    const dConv = Math.max(0, (conversionPct - prevConv) / 100);

    // 真实反应放热 ΔQ = -ΔH * Δn (J)；若触发溶剂-试剂剧烈副反应（如 Tf2O + DMF 成盐放热），叠加早期放热失控脉冲
    const reactedMmolDelta = (scaleMmol / baseCoeff) * dConv;
    let heatReleasedJ = -(deltaGKjMol ?? -40) * reactedMmolDelta; // kJ/mol * mmol = J
    if (solventConflictWarning && dt > 0 && progress <= 0.35) {
      const spikeProgress = Math.exp(-Math.pow((progress - 0.1) / 0.08, 2));
      heatReleasedJ += solventConflictWarning.exothermicSpikeC * heatCapacityJK * spikeProgress * 0.28;
    }
    if (dt > 0) {
      const dTHeat = heatReleasedJ / heatCapacityJK;
      const dTCool = -coolingRate * (curTempC - bathTempC) * dt;
      curTempC = Math.max(bathTempC - 25, Math.min(bathTempC + 140, curTempC + dTHeat + dTCool));
      if (!isSolidState && curTempC > solventInfo.bpC + 2) {
        curTempC = solventInfo.bpC + 2; // 液相沸腾恒温钳位
      }
    }

    // 理想气体产气体积 V = nRT / P (mL)
    const reactedExtMmol = (scaleMmol / baseCoeff) * (conversionPct / 100);
    const gasMmol = gasEvolution ? reactedExtMmol * gasEvolution.stoichPerLimiting : 0;
    const curTempK = curTempC + 273.15;
    const gasVolumeMl = gasEvolution
      ? Math.round(((gasMmol * 1e-3 * 0.082057 * curTempK) / pressureBar) * 1000 * 10) / 10
      : 0;
    const prevGasMl = timeline.length > 0 ? timeline[timeline.length - 1].gasVolumeMl : 0;
    const gasRateMlPerSec = dt > 0 ? Math.max(0, (gasVolumeMl - prevGasMl) / dt) : 0;

    // 连续颜色插值
    const colorRatio = conversionPct / 100;
    const solutionHex = interpolateHex(initialColor.hex, finalColor.hex, colorRatio);
    const solutionLabel =
      colorRatio < 0.15
        ? initialColor.label
        : colorRatio > 0.82
          ? finalColor.label
          : `${initialColor.label} → ${finalColor.label} 过渡中`;

    // 沉淀生长负荷
    const precipitateLoad = precipitate ? Math.min(1, colorRatio * 1.05) : 0;

    // pH 演化（S 型滴定/缓冲过渡）
    const ph = phRange
      ? Math.round((phRange.pH0 + (phRange.pH1 - phRange.pH0) * colorRatio) * 100) / 100
      : null;

    // 各物种实时摩尔数
    const speciesMmol: Record<string, number> = {};
    for (const sp of species) {
      if (sp.role === 'reactant') {
        speciesMmol[sp.id] = Math.round(Math.max(0, sp.initialMmol - reactedExtMmol * sp.coeff) * 100) / 100;
      } else if (sp.role === 'product') {
        speciesMmol[sp.id] = Math.round(reactedExtMmol * sp.coeff * 100) / 100;
      } else {
        speciesMmol[sp.id] = sp.initialMmol;
      }
    }

    timeline.push({
      progress,
      timeSec,
      timeLabel: formatMacroTime(timeSec),
      conversionPct,
      yieldPct: Math.round(conversionPct * 0.94 * 10) / 10,
      tempC: Math.round(curTempC * 10) / 10,
      gasVolumeMl,
      gasRateMlPerSec: Math.round(gasRateMlPerSec * 100) / 100,
      precipitateLoad: Math.round(precipitateLoad * 1000) / 1000,
      solutionHex,
      solutionLabel,
      ph,
      speciesMmol,
    });

    prevTimeSec = timeSec;
    prevConv = conversionPct;
  }

  // 自动生成实验现象时间节点日志
  const eventLog: MacroEventLogItem[] = [];
  eventLog.push({
    timeSec: 0,
    timeLabel: '0 s',
    kind: 'start',
    text: `按 ${scaleMmol} mmol 规模投料（${solventInfo.name}，目标 ${targetTempC} °C，${pressureBar} bar）`,
  });
  if (solventConflictWarning) {
    eventLog.push({
      timeSec: Math.round(totalDurationSec * 0.08),
      timeLabel: formatMacroTime(totalDurationSec * 0.08),
      kind: 'warning',
      text: `溶剂冲突失控警报：${solventConflictWarning.title}（${solventConflictWarning.shortReason}），建议切换至 ${solventConflictWarning.recommendedSolventLabel}`,
    });
  }
  if (belowThresholdWarning) {
    eventLog.push({ timeSec: 0, timeLabel: '0 s', kind: 'warning', text: belowThresholdWarning });
  } else {
    const pt10 = timeline.find((p) => p.conversionPct >= 10);
    const pt50 = timeline.find((p) => p.conversionPct >= 50);
    const ptPeakT = timeline.reduce((best, p) => (p.tempC > best.tempC ? p : best), timeline[0]);
    const pt90 = timeline.find((p) => p.conversionPct >= Math.min(90, eqConversionPct * 0.92));

    if (gasEvolution && pt10) {
      eventLog.push({
        timeSec: pt10.timeSec,
        timeLabel: pt10.timeLabel,
        kind: 'gas',
        text: `开始连续逸出 ${gasEvolution.name} (${gasEvolution.formula}↑)，累计产气 ${pt10.gasVolumeMl} mL`,
      });
    }
    if (precipitate && pt10) {
      eventLog.push({
        timeSec: pt10.timeSec,
        timeLabel: pt10.timeLabel,
        kind: 'precipitate',
        text: `体系变浑浊，开始析出 ${precipitate.name}`,
      });
    }
    if (ptPeakT.tempC - bathTempC >= 4) {
      eventLog.push({
        timeSec: ptPeakT.timeSec,
        timeLabel: ptPeakT.timeLabel,
        kind: 'thermal',
        text: `放热达到峰值 ${ptPeakT.tempC} °C（温升 +${(ptPeakT.tempC - bathTempC).toFixed(1)} °C）`,
      });
    }
    if (initialColor.hex !== finalColor.hex && pt50) {
      eventLog.push({
        timeSec: pt50.timeSec,
        timeLabel: pt50.timeLabel,
        kind: 'color',
        text: `体系颜色明显转变：${initialColor.label} → ${finalColor.label}`,
      });
    }
    if (pt90) {
      eventLog.push({
        timeSec: pt90.timeSec,
        timeLabel: pt90.timeLabel,
        kind: 'complete',
        text: `转化率达 ${pt90.conversionPct}%，反应趋于终点${gasEvolution ? `（总产气 ${timeline[timeline.length - 1].gasVolumeMl} mL）` : ''}`,
      });
    }
  }

  // 风险预警
  const hazardWarnings: string[] = [];
  if (solventConflictWarning) {
    hazardWarnings.push(
      `溶剂不兼容警报（${solventConflictWarning.severity === 'fatal' ? '严重' : '警告'}）：${solventConflictWarning.title} — ${solventConflictWarning.shortReason}。建议改用 ${solventConflictWarning.recommendedSolventLabel}`
    );
  }
  const maxTempC = Math.max(...timeline.map((p) => p.tempC));
  if (maxTempC - bathTempC >= 20) {
    hazardWarnings.push(`剧烈放热风险：理论绝热温升可达 +${(maxTempC - bathTempC).toFixed(1)} °C，建议分批/滴加投料并配冰浴控温`);
  }
  if (gasEvolution && (gasEvolution.hazard === 'toxic' || gasEvolution.hazard === 'corrosive')) {
    hazardWarnings.push(`${gasEvolution.name} (${gasEvolution.formula}) 为有毒/强腐蚀气体，必须全程通风橱并接入碱液防倒吸吸收装置`);
  }
  if (gasEvolution && gasEvolution.hazard === 'flammable') {
    hazardWarnings.push(`易燃气体 ${gasEvolution.formula} 释放，远离明火与电火花`);
  }
  if (isSolidState && targetTempC >= 200) {
    hazardWarnings.push('高温固相加热：试管口须略向下倾斜，反应结束后先撤导管再熄火以防倒吸炸裂');
  }

  // 智能分类后处理 SOP（区分固相热分解 / 无机沉淀 / 气体反应 / 有机合成）
  const workupSteps: MacroWorkupStep[] = [];
  if (isSolidState) {
    workupSteps.push(
      { step: 1, title: '先撤导管后停加热', detail: '反应产气停止后先移出水槽导管再关闭热源，自然冷却至室温，防止倒吸炸裂试管。', category: 'gas' },
      { step: 2, title: '溶解与不溶催化剂分离', detail: catItems.length > 0 ? `向冷却固体残渣加入适量去离子水充分溶解可溶盐产物，抽滤回收不溶性催化剂（${catItems.map((c) => c.title).join('、')}）。` : '冷却后直接称量或按溶解度重结晶纯化固体产物。', category: 'filtration' },
      { step: 3, title: '蒸发结晶与干燥', detail: '滤液低温蒸发浓缩、冷却结晶并烘干，称重核算实际收率。', category: 'dry' }
    );
  } else if (precipitate) {
    workupSteps.push(
      { step: 1, title: '静置陈化', detail: `反应完成后静置 10–15 min 使 ${precipitate.name} 颗粒长大，便于过滤。`, category: 'filtration' },
      { step: 2, title: '抽滤与去离子水洗涤', detail: '布氏漏斗减压抽滤，用少量冷去离子水洗涤滤饼 2–3 次以去除可溶性副产物离子。', category: 'wash' },
      { step: 3, title: '烘干称重', detail: '滤饼于 80–105 °C 烘箱干燥至恒重（或真空干燥器干燥），称重计算收率。', category: 'dry' }
    );
  } else {
    workupSteps.push(
      { step: 1, title: '淬灭与调 pH', detail: gasEvolution ? `确认 ${gasEvolution.formula} 尾气吸收完全后，冰浴下缓慢淬灭反应体系。` : '冷却至室温，视体系酸碱性用饱和 NaHCO₃ 或稀酸调至中性。', category: 'quench' },
      { step: 2, title: '有机相萃取分液', detail: '用适量乙酸乙酯或二氯甲烷萃取 3 次，合并有机相并用饱和食盐水洗涤。', category: 'extraction' },
      { step: 3, title: '干燥与旋蒸纯化', detail: '无水 Na₂SO₄ 干燥滤除干燥剂，减压旋蒸浓缩，必要时硅胶柱层析或重结晶纯化。', category: 'purify' }
    );
  }

  const lhs = reactItems.map((r) => `${r.coeff > 1 ? `${r.coeff} ` : ''}${r.title}`).join(' + ');
  const rhs = prodItems.map((p) => `${p.coeff > 1 ? `${p.coeff} ` : ''}${p.title}`).join(' + ');
  const catStr = catItems.length > 0 ? ` —[${catItems.map((c) => c.title).join(', ')}]→ ` : ' → ';
  const equationText = rhs ? `${lhs}${catStr}${rhs}` : lhs;
  const reactionTitle = deduction?.title || edge?.step_label || equationText;

  const phenomenaBullets = [
    `颜色演化：${initialColor.label}${initialColor.hex !== finalColor.hex ? ` → ${finalColor.label}` : '（无显著变色）'}`,
    gasEvolution
      ? `气体逸出：${gasEvolution.name} (${gasEvolution.formula}↑)，终点累计约 ${timeline[timeline.length - 1].gasVolumeMl} mL`
      : '气体逸出：无明显气体生成',
    precipitate ? `沉淀生成：${precipitate.name}（${precipitate.note}）` : '沉淀生成：无明显沉淀析出',
    ...(photonInfo ? [`光化学辐照：${photonInfo.wavelengthNm} nm (${photonInfo.bandLabel}，E = ${photonInfo.photonEnergyEv} eV)`] : []),
    ...(heterogeneousNote ? [heterogeneousNote] : []),
    `动力学半衰期：t½ ≈ ${halfLifeLabel}（总模拟窗口 ${formatMacroTime(totalDurationSec)}）`,
  ];

  const elnMarkdown = [
    `# 宏观实验记录单（Carbene v1.0）`,
    `- **反应**：${reactionTitle}`,
    `- **方程式**：${equationText}`,
    `- **条件**：${solventInfo.name} · ${targetTempC} °C · ${pressureBar} bar · 规模 ${scaleMmol} mmol`,
    `- **热力学/动力学**：ΔG ≈ ${deltaGKjMol} kJ/mol · ΔG‡ ≈ ${Math.round(baseBarrierKj)} kJ/mol · t½ ≈ ${halfLifeLabel}`,
    ``,
    `## 宏观现象预测`,
    ...phenomenaBullets.map((b) => `- ${b}`),
    ``,
    `## 后处理步骤`,
    ...workupSteps.map((w) => `${w.step}. **${w.title}**：${w.detail}`),
  ].join('\n');

  return {
    reactionTitle,
    equationText,
    isSolidState,
    isAqueous,
    belowThresholdWarning,
    solventConflictWarning,
    heterogeneousNote,
    photonInfo,
    recommendedApparatus,
    apparatusOptions,
    activeApparatus,
    additionOrder,
    solventName:
      solventKey === 'neat'
        ? isSolidState
          ? '无溶剂（固相/干法）'
          : hasGasReactant
            ? hasLiquidProduct
              ? '无溶剂（气相/本体液化）'
              : '无溶剂（气相/鼓泡）'
            : '无溶剂（液相本体）'
        : solventInfo.name,
    solventBpC: solventInfo.bpC,
    targetTempC,
    pressureBar,
    scaleMmol,
    deltaGKjMol,
    deltaGDaggerKjMol: Math.round(baseBarrierKj * 10) / 10,
    halfLifeSec,
    halfLifeLabel,
    totalDurationSec,
    timeUnit,
    eqConversionPct,
    initialColor,
    finalColor,
    gasEvolution,
    precipitate,
    species,
    timeline,
    eventLog,
    phenomenaBullets,
    hazardWarnings,
    workupSteps,
    elnMarkdown,
  };
}
