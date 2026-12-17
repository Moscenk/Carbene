/**
 * Carbene v0.7 宏观实验过程模拟器（Macroscopic Lab Process Engine）
 *
 * 将微观分子图与热力学/动力学内核（ΔG、ΔG‡、pKa 微物种、溶剂六维描述符、物态与安全冲突）
 * 实时映射为烧瓶中的宏观实验现象、时间演化曲线、酸碱萃取后处理（Workup）与标准 ELN 实验步骤。
 */

import { computeSummary } from './localKernel';
import { KB_OVER_H, R_GAS } from './physChemEngine';
import { predictPkaAndMicrospecies } from './pkaMicrospeciesEngine';
import { getSolventDescriptor } from './solventDescriptors';
import type { CanvasNode, ChemGraph } from './types';
import type { SandboxDeductionResult, SandboxReactionConditions } from './universalReactionSandbox';

export type MacroApparatusId =
  | 'round_bottom_flask'
  | 'reflux_condenser'
  | 'dropping_funnel'
  | 'schlenk_inert'
  | 'autoclave';

export type MacroAdditionOrder = 'all_at_once' | 'dropwise_a_to_b' | 'dropwise_b_to_a';

export type MacroQuenchReagent =
  | 'none'
  | 'water'
  | 'sat_nh4cl'
  | 'sat_nahco3'
  | 'hcl_1m'
  | 'naoh_1m';

export type MacroExtractSolvent = 'dcm' | 'etoac' | 'toluene' | 'ether';

export interface MacroApparatusSpec {
  id: MacroApparatusId;
  nameZh: string;
  shortDesc: string;
  maxSafeTempK: number;
  maxSafePressureAtm: number;
  moistureProtected: boolean;
  supportsReflux: boolean;
}

export const MACRO_APPARATUS_SPECS: Record<MacroApparatusId, MacroApparatusSpec> = {
  round_bottom_flask: {
    id: 'round_bottom_flask',
    nameZh: '圆底烧瓶 + 磁力搅拌',
    shortDesc: '常规常压反应，敞口/胶塞密封',
    maxSafeTempK: 423,
    maxSafePressureAtm: 1.2,
    moistureProtected: false,
    supportsReflux: false,
  },
  reflux_condenser: {
    id: 'reflux_condenser',
    nameZh: '回流冷凝装置',
    shortDesc: '带球形冷凝管，适合沸点回流加热',
    maxSafeTempK: 523,
    maxSafePressureAtm: 1.1,
    moistureProtected: false,
    supportsReflux: true,
  },
  dropping_funnel: {
    id: 'dropping_funnel',
    nameZh: '恒压滴液漏斗装置',
    shortDesc: '控制滴加速率，抑制剧烈放热与副反应',
    maxSafeTempK: 423,
    maxSafePressureAtm: 1.2,
    moistureProtected: true,
    supportsReflux: false,
  },
  schlenk_inert: {
    id: 'schlenk_inert',
    nameZh: 'Schlenk 无水无氧 (N₂/Ar)',
    shortDesc: '惰性气体保护，防止水氧淬灭敏感试剂',
    maxSafeTempK: 473,
    maxSafePressureAtm: 1.5,
    moistureProtected: true,
    supportsReflux: true,
  },
  autoclave: {
    id: 'autoclave',
    nameZh: '高压釜 / 封管反应器',
    shortDesc: '耐超沸点与高压（最高 150 atm）',
    maxSafeTempK: 673,
    maxSafePressureAtm: 150,
    moistureProtected: true,
    supportsReflux: true,
  },
};

const SOLVENT_DENSITY_G_ML: Record<string, number> = {
  water: 1.0,
  protic_alcohol: 0.79,
  dmso: 1.1,
  dmf: 0.944,
  acetonitrile: 0.786,
  anhydrous_thf: 0.889,
  dcm: 1.326,
  toluene: 0.867,
  ccl4: 1.594,
  liquid_nh3: 0.682,
  etoac: 0.902,
  ether: 0.713,
  neat: 1.0,
};

const EXTRACT_SOLVENT_META: Record<
  MacroExtractSolvent,
  { nameZh: string; density: number; color: string }
> = {
  dcm: { nameZh: '二氯甲烷 (DCM)', density: 1.326, color: '#E4EEF6' },
  etoac: { nameZh: '乙酸乙酯 (EtOAc)', density: 0.902, color: '#F5EFE0' },
  toluene: { nameZh: '甲苯 (Toluene)', density: 0.867, color: '#F4F1E4' },
  ether: { nameZh: '乙醚 (Et₂O)', density: 0.713, color: '#F6F4EC' },
};

const QUENCH_META: Record<MacroQuenchReagent, { nameZh: string; pH: number }> = {
  none: { nameZh: '不淬灭（直接浓缩）', pH: 7.0 },
  water: { nameZh: '去离子水淬灭', pH: 7.0 },
  sat_nh4cl: { nameZh: '饱和 NH₄Cl 水溶液', pH: 5.2 },
  sat_nahco3: { nameZh: '饱和 NaHCO₃ 水溶液', pH: 8.3 },
  hcl_1m: { nameZh: '1 M 稀盐酸洗涤', pH: 1.0 },
  naoh_1m: { nameZh: '1 M 稀 NaOH 洗涤', pH: 13.0 },
};

export interface MacroLiquidLayer {
  name: string;
  densityGml: number;
  colorHex: string;
  isAqueous: boolean;
}

export interface MacroPrecipitateInfo {
  present: boolean;
  label: string;
  colorHex: string;
}

export interface MacroGasEvolutionInfo {
  present: boolean;
  label: string;
  colorHex: string;
  intensity: 'gentle' | 'vigorous' | 'violent';
  isMist: boolean;
}

export interface MacroKineticsPoint {
  minutes: number;
  conversionPct: number;
  tempEstimateK: number;
}

export interface MacroProcessInput {
  reactants: CanvasNode[];
  conditions: SandboxReactionConditions;
  deduction: SandboxDeductionResult | null;
  apparatus: MacroApparatusId;
  additionOrder: MacroAdditionOrder;
  elapsedMinutes: number;
  scaleMmol: number;
}

export interface MacroProcessSnapshot {
  apparatus: MacroApparatusSpec;
  solventNameZh: string;
  tempK: number;
  tempC: number;
  pressureAtm: number;
  boilingPointK: number;
  isBoilingOrReflux: boolean;
  conversionPct: number;
  deltaGKjMol: number | null;
  deltaGDaggerKjMol: number | null;
  rateConstantPerSec: number | null;
  halfLifeLabel: string;
  adiabaticTempRiseK: number;
  thermalRisk: 'safe' | 'caution' | 'danger';
  /** 烧瓶内液层列表（按从上到下排序：layers[0] 在上层，layers[last] 在下层） */
  layers: MacroLiquidLayer[];
  precipitate: MacroPrecipitateInfo;
  gasEvolution: MacroGasEvolutionInfo;
  phenomenaBullets: string[];
  safetyAlerts: string[];
  kineticsCurve: MacroKineticsPoint[];
}

export interface WorkupSpeciesPartition {
  title: string;
  formula: string;
  role: 'product' | 'byproduct' | 'unreacted';
  estimatedLogP: number;
  estimatedLogD: number;
  organicSharePct: number;
  aqueousSharePct: number;
  dominantPhase: 'organic' | 'aqueous' | 'split';
  note: string;
}

export interface MacroWorkupResult {
  quenchNameZh: string;
  extractSolventNameZh: string;
  aqueousPh: number;
  organicOnTop: boolean;
  topLayerLabel: string;
  bottomLayerLabel: string;
  partitions: WorkupSpeciesPartition[];
  sopSummary: string;
}

function inferSolutionColor(nodes: CanvasNode[], deduction: SandboxDeductionResult | null): {
  hex: string;
  desc: string;
} {
  const allText = [
    ...nodes.map((n) => `${n.title} ${computeSummary(n.graph).formula}`),
    ...(deduction?.newNodes ?? []).map((n) => `${n.title} ${computeSummary(n.graph).formula}`),
    deduction?.summary ?? '',
  ]
    .join(' ')
    .toLowerCase();

  if (/mno4|高锰酸/.test(allText)) return { hex: '#9D4EDD', desc: '深紫红色溶液' };
  if (/cr2o7|重铬酸/.test(allText)) return { hex: '#E07A22', desc: '橙红色溶液' };
  if (/cu2\+|cuso4|硫酸铜|铜离子/.test(allText)) return { hex: '#5BA4CF', desc: '天蓝色溶液' };
  if (/fecl3|fe3\+|三氯化铁/.test(allText)) return { hex: '#D4A03C', desc: '棕黄色溶液' };
  if (/fe2\+|feso4|硫酸亚铁/.test(allText)) return { hex: '#A8D5BA', desc: '浅绿色溶液' };
  if (/\bi2\b|碘|br2|液溴/.test(allText)) return { hex: '#B55D28', desc: '红棕色/琥珀色溶液' };
  if (/nitro|硝基|quinone|醌/.test(allText)) return { hex: '#E8D589', desc: '淡黄色透明溶液' };
  return { hex: '#DCE8F0', desc: '无色透明均相溶液' };
}

function inferPrecipitate(
  nodes: CanvasNode[],
  deduction: SandboxDeductionResult | null,
  solventId: string,
  conversionPct: number
): MacroPrecipitateInfo {
  const summary = (deduction?.summary ?? '').toLowerCase();
  const titles = (deduction?.newNodes ?? []).map((n) => `${n.title} ${computeSummary(n.graph).formula}`).join(' ');
  const combined = `${summary} ${titles}`;

  if (conversionPct < 5) {
    // Check if an inorganic salt is suspended in non-polar solvent
    const hasInorganicSalt = nodes.some((n) =>
      n.graph.atoms.some((a) => [3, 11, 12, 19, 20, 26, 29, 30, 47, 56].includes(a.atomic_num))
    );
    const eps = getSolventDescriptor(solventId).dielectricEps;
    if (hasInorganicSalt && eps < 12 && solventId !== 'neat') {
      return { present: true, label: '未溶解固体试剂悬浊颗粒', colorHex: '#E5E0D5' };
    }
    return { present: false, label: '', colorHex: '' };
  }

  if (/ag2o|氧化银|棕褐色沉淀/.test(combined)) {
    return { present: true, label: 'Ag₂O 棕褐色沉淀', colorHex: '#6F4E37' };
  }
  if (/cuco3|碱式碳酸铜|蓝绿色沉淀/.test(combined)) {
    return { present: true, label: 'CuCO₃ 蓝绿色沉淀', colorHex: '#4E9A8E' };
  }
  if (/agcl|baso4|caco3|白色沉淀|氯化银/.test(combined)) {
    return { present: true, label: '白色无机盐沉淀', colorHex: '#F4F1EA' };
  }
  if (/银镜|金属银|\bag\b/.test(combined) && /析出/.test(combined)) {
    return { present: true, label: '银白色金属银析出', colorHex: '#C5CCD3' };
  }
  if (/紫红色单质铜|析出铜/.test(combined)) {
    return { present: true, label: '紫红色海绵铜析出', colorHex: '#B86544' };
  }
  if (/沉淀|析出|↓/.test(combined)) {
    return { present: true, label: '固体产物/副产物盐析出', colorHex: '#EAE4D7' };
  }
  // Ionic salt product in low-polarity solvent
  const eps = getSolventDescriptor(solventId).dielectricEps;
  if (eps < 15 && /成盐|质子转移|nacl|kcl|licl|nabr|kbr/i.test(combined)) {
    return { present: true, label: '低极性介质中析出白色盐沉淀', colorHex: '#F3EFE6' };
  }
  return { present: false, label: '', colorHex: '' };
}

function inferGasEvolution(
  deduction: SandboxDeductionResult | null,
  isBoiling: boolean,
  conversionPct: number
): MacroGasEvolutionInfo {
  const combined = [
    deduction?.summary ?? '',
    deduction?.safetyWarning ?? '',
    ...(deduction?.newNodes ?? []).map((n) => `${n.title} ${computeSummary(n.graph).formula}`),
  ].join(' ');

  if (conversionPct >= 2) {
    if (/hcl|hbr|酸雾|氯化氢/.test(combined.toLowerCase())) {
      return {
        present: true,
        label: '逸出 HCl/HBr 刺激性白雾',
        colorHex: '#CBD5E1',
        intensity: 'vigorous',
        isMist: true,
      };
    }
    if (/no2|二氧化氮|红棕色气体/.test(combined.toLowerCase())) {
      return {
        present: true,
        label: '逸出红棕色 NO₂ 气体',
        colorHex: '#B45309',
        intensity: 'vigorous',
        isMist: true,
      };
    }
    if (/\bh2\b|氢气|co2|二氧化碳|\bn2\b|氮气|nh3|氨气|气泡/.test(combined.toLowerCase())) {
      const violent = /剧烈|爆炸|淬灭|氢负离子/.test(combined);
      return {
        present: true,
        label: violent ? '剧烈放气鼓泡（注意防冲料）' : '持续逸出气体气泡',
        colorHex: '#94A3B8',
        intensity: violent ? 'violent' : 'vigorous',
        isMist: false,
      };
    }
  }
  if (isBoiling) {
    return {
      present: true,
      label: '溶剂沸腾回流气泡',
      colorHex: '#94A3B8',
      intensity: 'gentle',
      isMist: false,
    };
  }
  return { present: false, label: '', colorHex: '', intensity: 'gentle', isMist: false };
}

function formatHalfLife(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '< 1 ms（瞬时）';
  if (sec < 1e-3) return '< 1 ms（瞬时）';
  if (sec < 1) return `${Math.round(sec * 1000)} ms`;
  if (sec < 60) return `${sec.toFixed(1)} s`;
  if (sec < 3600) return `${(sec / 60).toFixed(1)} min`;
  if (sec < 86400 * 7) return `${(sec / 3600).toFixed(1)} h`;
  if (sec < 86400 * 365) return `${(sec / 86400).toFixed(1)} d`;
  return '> 1 年（动力学阻滞）';
}

function estimateGraphLogP(graph: ChemGraph): number {
  let logP = 0;
  for (const a of graph.atoms) {
    if (a.formal_charge !== 0) {
      logP -= 2.8;
      continue;
    }
    switch (a.atomic_num) {
      case 6:
        logP += 0.42;
        break;
      case 7:
        logP -= 0.95;
        break;
      case 8:
        logP -= 0.85;
        break;
      case 9:
        logP += 0.18;
        break;
      case 15:
        logP -= 0.4;
        break;
      case 16:
        logP += 0.35;
        break;
      case 17:
        logP += 0.65;
        break;
      case 35:
        logP += 0.85;
        break;
      case 53:
        logP += 1.1;
        break;
      default:
        // Metal / inorganic ion strongly prefers water
        if ([3, 11, 12, 19, 20, 26, 29, 30, 47, 56].includes(a.atomic_num)) {
          logP -= 3.5;
        }
        break;
    }
  }
  return Math.round(Math.max(-6, Math.min(8, logP)) * 100) / 100;
}

export function simulateMacroProcess(input: MacroProcessInput): MacroProcessSnapshot {
  const { reactants, conditions, deduction, apparatus, additionOrder, elapsedMinutes, scaleMmol } = input;
  const spec = MACRO_APPARATUS_SPECS[apparatus];
  const solventDesc = getSolventDescriptor(conditions.solvent);
  const tempK = Math.max(77, conditions.tempK || 298.15);
  const tempC = Math.round((tempK - 273.15) * 10) / 10;
  const pressureAtm = Math.max(0.001, conditions.pressureAtm ?? 1.0);

  // Clausius-Clapeyron approx boiling point shift with pressure (ΔH_vap ≈ 35 kJ/mol)
  const bpBase = solventDesc.boilingPointK;
  const effectiveBpK =
    bpBase >= 9000
      ? 9999
      : Math.round(1 / (1 / bpBase - (R_GAS * Math.log(pressureAtm)) / 35000));
  const isBoilingOrReflux = effectiveBpK < 9000 && tempK >= effectiveBpK - 2;

  const reacted = Boolean(deduction?.matched && !deduction.stage1Blocked);
  const deltaGKjMol =
    typeof deduction?.deltaGKjMol === 'number' && Number.isFinite(deduction.deltaGKjMol)
      ? deduction.deltaGKjMol
      : typeof deduction?.stage2Report?.deltaGKjMol === 'number' &&
          Number.isFinite(deduction.stage2Report.deltaGKjMol)
        ? deduction.stage2Report.deltaGKjMol
        : null;

  const rawBarrier =
    typeof deduction?.deltaGDaggerKjMol === 'number' && Number.isFinite(deduction.deltaGDaggerKjMol)
      ? deduction.deltaGDaggerKjMol
      : typeof deduction?.stage2Report?.deltaGDaggerKjMol === 'number' &&
          Number.isFinite(deduction.stage2Report.deltaGDaggerKjMol)
        ? deduction.stage2Report.deltaGDaggerKjMol
        : reacted
          ? 72.0
          : null;

  // Eyring rate constant k(T) = (kB*T/h) * exp(-ΔG‡ / RT)
  let rateConstantPerSec: number | null = null;
  let halfLifeLabel = reacted ? '需加热/延长反应时间' : '未触发反应';
  if (reacted && rawBarrier !== null) {
    const exponent = -(rawBarrier * 1000) / (R_GAS * tempK);
    rateConstantPerSec = KB_OVER_H * tempK * Math.exp(Math.max(-200, Math.min(20, exponent)));
    const tHalf = Math.LN2 / Math.max(rateConstantPerSec, 1e-30);
    halfLifeLabel = formatHalfLife(tHalf);
  }

  // Thermodynamic ceiling conversion from ΔG (if positive, limited by equilibrium)
  const maxEqConversion =
    !reacted
      ? 0
      : deltaGKjMol !== null && deltaGKjMol > -5
        ? Math.round(
            (Math.exp(-deltaGKjMol * 1000 / (R_GAS * tempK)) /
              (1 + Math.exp(-deltaGKjMol * 1000 / (R_GAS * tempK)))) *
              100
          )
        : 99;

  // Dropwise addition moderates initial rate (over ~30 min) and cuts adiabatic peak temperature
  const dropwiseFactor = additionOrder === 'all_at_once' ? 1.0 : 0.45;
  const computeConvAt = (mins: number): number => {
    if (!reacted || rateConstantPerSec === null) return 0;
    const tSec = Math.max(0, mins * 60);
    const kineticFrac = 1 - Math.exp(-rateConstantPerSec * tSec);
    // If dropwise, full stoichiometry is only added linearly over first 20 min
    const feedFrac = additionOrder === 'all_at_once' ? 1.0 : Math.min(1.0, Math.max(0.05, mins / 20));
    return Math.round(maxEqConversion * kineticFrac * feedFrac * 10) / 10;
  };

  const conversionPct = computeConvAt(elapsedMinutes);

  // Estimate adiabatic temperature excursion ΔT_ad ≈ (-ΔG_exothermic * n_mol) / (C_p * m_solvent)
  // Assume ~10 mL solvent per 10 mmol (1 M concentration), Cp_eff ≈ 2.2 J/(mL·K)
  const effectiveVolumeMl = Math.max(5, scaleMmol * 1.2);
  const heatCapacityJK = effectiveVolumeMl * 2.2;
  const exothermicKj = reacted && deltaGKjMol !== null && deltaGKjMol < 0 ? Math.abs(deltaGKjMol) : 0;
  const rawDeltaT = ((exothermicKj * scaleMmol) / heatCapacityJK) * dropwiseFactor;
  const adiabaticTempRiseK = Math.round(Math.min(220, rawDeltaT) * 10) / 10;

  let thermalRisk: 'safe' | 'caution' | 'danger' = 'safe';
  if (adiabaticTempRiseK >= 45 || Boolean(deduction?.safetyWarning)) {
    thermalRisk = 'danger';
  } else if (adiabaticTempRiseK >= 18 || (isBoilingOrReflux && !spec.supportsReflux)) {
    thermalRisk = 'caution';
  }

  // Build 25-point kinetics curve from 0 to 240 min (4 h)
  const curveMinutes = [
    0, 1, 2, 5, 10, 15, 20, 30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240,
  ];
  const kineticsCurve: MacroKineticsPoint[] = curveMinutes.map((m) => {
    const c = computeConvAt(m);
    const pulse = m <= 30 ? Math.sin((m / 30) * Math.PI) : Math.exp(-(m - 30) / 45) * 0.25;
    return {
      minutes: m,
      conversionPct: c,
      tempEstimateK: Math.round((tempK + adiabaticTempRiseK * pulse * (c / 100)) * 10) / 10,
    };
  });

  // Liquid phase layering (top -> bottom)
  const solColor = inferSolutionColor(reactants, deduction);
  const hasWaterReactant = reactants.some((r) => computeSummary(r.graph).formula === 'H2O');
  const solvDensity = SOLVENT_DENSITY_G_ML[conditions.solvent] ?? 1.0;
  const layers: MacroLiquidLayer[] = [];

  if (hasWaterReactant && !solventDesc.waterMiscible && conditions.solvent !== 'neat') {
    const aqLayer: MacroLiquidLayer = {
      name: '水相 (H₂O)',
      densityGml: 1.0,
      colorHex: '#CFE5F5',
      isAqueous: true,
    };
    const orgLayer: MacroLiquidLayer = {
      name: `有机相 (${solventDesc.nameZh})`,
      densityGml: solvDensity,
      colorHex: solColor.hex,
      isAqueous: false,
    };
    if (solvDensity > 1.0) {
      layers.push(aqLayer, orgLayer); // DCM / CCl4 sinks to bottom
    } else {
      layers.push(orgLayer, aqLayer); // Toluene / EtOAc floats on top
    }
  } else {
    layers.push({
      name: conditions.solvent === 'neat' ? '无溶剂反应体系' : solventDesc.nameZh,
      densityGml: solvDensity,
      colorHex: solColor.hex,
      isAqueous: conditions.solvent === 'water',
    });
  }

  const precipitate = inferPrecipitate(reactants, deduction, conditions.solvent, conversionPct);
  const gasEvolution = inferGasEvolution(deduction, isBoilingOrReflux, conversionPct);

  const phenomenaBullets: string[] = [];
  phenomenaBullets.push(
    layers.length > 1
      ? `液-液两相分层：上层为 ${layers[0].name}（ρ ≈ ${layers[0].densityGml.toFixed(2)} g/mL），下层为 ${layers[1].name}（ρ ≈ ${layers[1].densityGml.toFixed(2)} g/mL）。`
      : `液相外观：${solColor.desc}（介质：${solventDesc.nameZh}）。`
  );
  if (precipitate.present) phenomenaBullets.push(`固相现象：${precipitate.label}。`);
  if (gasEvolution.present) phenomenaBullets.push(`气相现象：${gasEvolution.label}。`);
  if (reacted) {
    phenomenaBullets.push(
      `动力学进度：${elapsedMinutes} min 时转化率约 ${conversionPct.toFixed(1)}%（半衰期 ${halfLifeLabel}）。`
    );
  } else {
    phenomenaBullets.push('当前温压与介质下体系保持惰性共存，无明显宏观化学变化。');
  }
  if (adiabaticTempRiseK >= 5) {
    phenomenaBullets.push(
      `热效应评估：${scaleMmol} mmol 规模下估算绝热温升 ΔT_ad ≈ +${adiabaticTempRiseK.toFixed(1)} K（${
        additionOrder === 'all_at_once' ? '一次性投料放热集中' : '滴液漏斗缓慢滴加已显著削峰'
      }）。`
    );
  }

  const safetyAlerts: string[] = [];
  if (deduction?.safetyWarning) safetyAlerts.push(deduction.safetyWarning);
  if (isBoilingOrReflux && !spec.supportsReflux) {
    safetyAlerts.push(
      `温度 ${tempC} °C 已达到/超过 ${solventDesc.nameZh} 沸点（${(effectiveBpK - 273.15).toFixed(0)} °C），当前「${spec.nameZh}」未配冷凝回流管，易蒸干或冲料，请切换为回流冷凝或高压釜。`
    );
  }
  if (pressureAtm > spec.maxSafePressureAtm) {
    safetyAlerts.push(
      `压力 ${pressureAtm} atm 超出「${spec.nameZh}」耐压上限（${spec.maxSafePressureAtm} atm），请切换为高压釜/封管反应器。`
    );
  }
  if (adiabaticTempRiseK >= 45 && additionOrder === 'all_at_once') {
    safetyAlerts.push(
      `高放热失控风险（ΔT_ad ≈ +${adiabaticTempRiseK.toFixed(1)} K）：建议改用恒压滴液漏斗缓慢滴加并配冰水浴控温。`
    );
  }

  return {
    apparatus: spec,
    solventNameZh: solventDesc.nameZh,
    tempK,
    tempC,
    pressureAtm,
    boilingPointK: effectiveBpK,
    isBoilingOrReflux,
    conversionPct,
    deltaGKjMol,
    deltaGDaggerKjMol: rawBarrier,
    rateConstantPerSec,
    halfLifeLabel,
    adiabaticTempRiseK,
    thermalRisk,
    layers,
    precipitate,
    gasEvolution,
    phenomenaBullets,
    safetyAlerts,
    kineticsCurve,
  };
}

/**
 * 宏观后处理模拟器（Workup）：
 * 复用 pKa 微物种分布 + LogP 估算酸碱萃取中各组分在有机相/水相的分配比例。
 */
export function simulateMacroWorkup(
  reactants: CanvasNode[],
  deduction: SandboxDeductionResult | null,
  quench: MacroQuenchReagent,
  extractSolvent: MacroExtractSolvent
): MacroWorkupResult {
  const qMeta = QUENCH_META[quench];
  const eMeta = EXTRACT_SOLVENT_META[extractSolvent];
  const pH = qMeta.pH;
  const organicOnTop = eMeta.density < 1.0;

  const speciesList: Array<{ title: string; graph: ChemGraph; role: 'product' | 'byproduct' | 'unreacted' }> = [];
  if (deduction?.matched && deduction.newNodes.length > 0) {
    deduction.newNodes.forEach((n, idx) => {
      speciesList.push({
        title: n.title,
        graph: n.graph,
        role: idx === 0 ? 'product' : 'byproduct',
      });
    });
  } else {
    reactants.forEach((r) => {
      speciesList.push({ title: r.title, graph: r.graph, role: 'unreacted' });
    });
  }

  const partitions: WorkupSpeciesPartition[] = speciesList.map((sp) => {
    const formula = computeSummary(sp.graph).formula;
    const baseLogP = estimateGraphLogP(sp.graph);
    let logD = baseLogP;
    let note = '中性分子按疏水性分配';

    if (quench !== 'none') {
      try {
        const pka = predictPkaAndMicrospecies(sp.graph);
        const strongestAcid = pka.sites.find((s) => s.kind === 'acidic');
        const strongestBase = [...pka.sites].reverse().find((s) => s.kind === 'basic');
        if (strongestAcid && pH > strongestAcid.pka + 1) {
          const shift = Math.min(3.8, pH - strongestAcid.pka);
          logD = Math.round((baseLogP - shift) * 100) / 100;
          note = `在 pH ${pH.toFixed(1)} 下去质子化为阴离子（pKa ≈ ${strongestAcid.pka}），显著转入水相`;
        } else if (strongestBase && pH < strongestBase.pka - 1) {
          const shift = Math.min(3.8, strongestBase.pka - pH);
          logD = Math.round((baseLogP - shift) * 100) / 100;
          note = `在 pH ${pH.toFixed(1)} 下质子化为铵盐阳离子（pKaH ≈ ${strongestBase.pka}），显著转入水相`;
        }
      } catch {
        // Fallback to baseLogP
      }
    }

    const kd = Math.pow(10, Math.max(-4, Math.min(4, logD)));
    const organicSharePct = quench === 'none' ? 100 : Math.round((kd / (1 + kd)) * 100);
    const aqueousSharePct = 100 - organicSharePct;
    const dominantPhase: 'organic' | 'aqueous' | 'split' =
      organicSharePct >= 75 ? 'organic' : aqueousSharePct >= 75 ? 'aqueous' : 'split';

    return {
      title: sp.title,
      formula,
      role: sp.role,
      estimatedLogP: baseLogP,
      estimatedLogD: logD,
      organicSharePct,
      aqueousSharePct,
      dominantPhase,
      note,
    };
  });

  const topLayerLabel = organicOnTop
    ? `上层：${eMeta.nameZh}（ρ = ${eMeta.density.toFixed(2)} g/mL）`
    : '上层：水相（ρ ≈ 1.00 g/mL）';
  const bottomLayerLabel = organicOnTop
    ? '下层：水相（ρ ≈ 1.00 g/mL）'
    : `下层：${eMeta.nameZh}（ρ = ${eMeta.density.toFixed(2)} g/mL）`;

  const sopSummary =
    quench === 'none'
      ? '反应结束后直接减压旋蒸除去溶剂，粗产物经柱层析或重结晶纯化。'
      : `向反应体系缓慢加入${qMeta.nameZh}（pH ≈ ${pH.toFixed(1)}）淬灭，用${eMeta.nameZh}分液萃取 3 次（${
          organicOnTop ? '取上层有机相' : '取下层有机相'
        }），合并有机相后用无水 Na₂SO₄ 干燥、抽滤并减压旋蒸浓缩。`;

  return {
    quenchNameZh: qMeta.nameZh,
    extractSolventNameZh: eMeta.nameZh,
    aqueousPh: pH,
    organicOnTop,
    topLayerLabel,
    bottomLayerLabel,
    partitions,
    sopSummary,
  };
}

export function generateMacroElnProcedure(
  reactants: CanvasNode[],
  snapshot: MacroProcessSnapshot,
  workup: MacroWorkupResult,
  additionOrder: MacroAdditionOrder,
  elapsedMinutes: number,
  scaleMmol: number
): string {
  const reactantList = reactants.map((r) => `${r.title}（${computeSummary(r.graph).formula}）`).join('、');
  const addText =
    additionOrder === 'all_at_once'
      ? '依次一次性加入反应容器'
      : additionOrder === 'dropwise_a_to_b'
        ? '经恒压滴液漏斗将组分 A 缓慢滴加至组分 B 中'
        : '经恒压滴液漏斗将组分 B 缓慢滴加至组分 A 中';

  return [
    `【标准实验操作记录（Carbene Macro Lab SOP）】`,
    `1. 装置与规模：选用「${snapshot.apparatus.nameZh}」，基准投料规模 ${scaleMmol} mmol，溶剂为 ${snapshot.solventNameZh}。`,
    `2. 投料与反应：将 ${reactantList || '待选反应物'} ${addText}，控温 ${snapshot.tempC} °C（${snapshot.tempK} K）、压力 ${snapshot.pressureAtm} atm，磁力搅拌反应 ${elapsedMinutes} min（预计转化率 ${snapshot.conversionPct.toFixed(1)}%，半衰期 ${snapshot.halfLifeLabel}）。`,
    `3. 宏观现象：${snapshot.phenomenaBullets.join(' ')}`,
    snapshot.safetyAlerts.length > 0 ? `4. 安全警示：${snapshot.safetyAlerts.join('；')}` : null,
    `${snapshot.safetyAlerts.length > 0 ? '5' : '4'}. 后处理（Workup）：${workup.sopSummary}`,
  ]
    .filter(Boolean)
    .join('\n');
}
