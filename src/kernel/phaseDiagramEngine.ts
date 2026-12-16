/**
 * 连续热力学平衡扫描 (T-x / P-x) 与电化学 Pourbaix (E-pH) 相图离线引擎
 *
 * 1. T-x / P-x 扫描：基于 van 't Hoff 方程与压力耦合反应进度求解，支持工业/经典无机体系。
 * 2. Pourbaix E-pH 相图：基于真实标准吉布斯生成自由能 ΔGf°(i)、Nernst 电位项 -zFE 与
 *    pH 质子平衡项 -(2nO - nH) RT ln10 · pH 的全局化学势最小化求解。
 */

const R_KJ_MOL_K = 8.314462618e-3;
const F_KJ_V_MOL = 96.485332;
const DGF_H2O_298 = -237.13; // kJ/mol at 298.15 K

export interface ThermoSweepSpeciesMeta {
  key: string;
  formula: string;
  nameZh: string;
  phase: 'solid' | 'liquid' | 'gas';
  stoichCoeff: number; // <0 for reactant, >0 for product (normalized per 1 mol reaction extent)
  initialMoles: number;
}

export interface ThermoSweepPreset {
  id: string;
  titleZh: string;
  equationZh: string;
  deltaHKj: number; // kJ/mol rxn
  deltaSJ: number; // J/(mol·K) rxn
  tMinK: number;
  tMaxK: number;
  defaultTempK: number;
  descriptionZh: string;
  species: ThermoSweepSpeciesMeta[];
}

export const THERMO_SWEEP_PRESETS: ThermoSweepPreset[] = [
  {
    id: 'caco3_decomp',
    titleZh: '碳酸钙高温煅烧分解',
    equationZh: 'CaCO₃(s) ⇌ CaO(s) + CO₂(g)',
    deltaHKj: 178.3,
    deltaSJ: 160.4,
    tMinK: 500,
    tMaxK: 1500,
    defaultTempK: 1150,
    descriptionZh: '吸热增熵气固分解（ΔH° = +178.3 kJ/mol）：升温或抽真空减压显著促使 CaCO₃ 转化为 CaO + CO₂。',
    species: [
      { key: 'CaCO3', formula: 'CaCO₃', nameZh: '碳酸钙 (s)', phase: 'solid', stoichCoeff: -1, initialMoles: 1 },
      { key: 'CaO', formula: 'CaO', nameZh: '氧化钙 (s)', phase: 'solid', stoichCoeff: 1, initialMoles: 0 },
      { key: 'CO2', formula: 'CO₂', nameZh: '二氧化碳 (g)', phase: 'gas', stoichCoeff: 1, initialMoles: 0 },
    ],
  },
  {
    id: 'haber_bosch',
    titleZh: 'Haber–Bosch 工业合成氨',
    equationZh: 'N₂(g) + 3 H₂(g) ⇌ 2 NH₃(g)',
    deltaHKj: -92.2,
    deltaSJ: -198.8,
    tMinK: 300,
    tMaxK: 1000,
    defaultTempK: 673,
    descriptionZh: '放热减分子数反应（Δνg = -2）：低温高压热力学更有利，但低温动力学极慢，工业常在 673–773 K + 150–250 atm 折中。',
    species: [
      { key: 'N2', formula: 'N₂', nameZh: '氮气 (g)', phase: 'gas', stoichCoeff: -1, initialMoles: 1 },
      { key: 'H2', formula: 'H₂', nameZh: '氢气 (g)', phase: 'gas', stoichCoeff: -3, initialMoles: 3 },
      { key: 'NH3', formula: 'NH₃', nameZh: '氨气 (g)', phase: 'gas', stoichCoeff: 2, initialMoles: 0 },
    ],
  },
  {
    id: 'wgs',
    titleZh: '水煤气变换制氢平衡',
    equationZh: 'CO(g) + H₂O(g) ⇌ CO₂(g) + H₂(g)',
    deltaHKj: -41.2,
    deltaSJ: -42.1,
    tMinK: 300,
    tMaxK: 1300,
    defaultTempK: 600,
    descriptionZh: '等分子放热气相平衡（Δνg = 0）：压强对平衡转化率几乎无影响，降温有利于提高 H₂ 平衡产率。',
    species: [
      { key: 'CO', formula: 'CO', nameZh: '一氧化碳 (g)', phase: 'gas', stoichCoeff: -1, initialMoles: 1 },
      { key: 'H2O', formula: 'H₂O', nameZh: '水蒸气 (g)', phase: 'gas', stoichCoeff: -1, initialMoles: 1 },
      { key: 'CO2', formula: 'CO₂', nameZh: '二氧化碳 (g)', phase: 'gas', stoichCoeff: 1, initialMoles: 0 },
      { key: 'H2', formula: 'H₂', nameZh: '氢气 (g)', phase: 'gas', stoichCoeff: 1, initialMoles: 0 },
    ],
  },
  {
    id: 'nh4cl_decomp',
    titleZh: '氯化铵升华热离解',
    equationZh: 'NH₄Cl(s) ⇌ NH₃(g) + HCl(g)',
    deltaHKj: 176.2,
    deltaSJ: 284.8,
    tMinK: 300,
    tMaxK: 850,
    defaultTempK: 620,
    descriptionZh: '吸热高增熵反应：约 618 K（345 °C）附近 1 atm 下达到分解压，冷却后可重新化合为白烟状 NH₄Cl。',
    species: [
      { key: 'NH4Cl', formula: 'NH₄Cl', nameZh: '氯化铵 (s)', phase: 'solid', stoichCoeff: -1, initialMoles: 1 },
      { key: 'NH3', formula: 'NH₃', nameZh: '氨气 (g)', phase: 'gas', stoichCoeff: 1, initialMoles: 0 },
      { key: 'HCl', formula: 'HCl', nameZh: '氯化氢 (g)', phase: 'gas', stoichCoeff: 1, initialMoles: 0 },
    ],
  },
  {
    id: 'cuo_h2',
    titleZh: '氢气还原氧化铜金属冶炼',
    equationZh: 'CuO(s) + H₂(g) ⇌ Cu(s) + H₂O(g)',
    deltaHKj: -84.6,
    deltaSJ: 44.3,
    tMinK: 298,
    tMaxK: 1100,
    defaultTempK: 520,
    descriptionZh: 'ΔH° < 0 且 ΔS° > 0（全温区热力学自发），实际常加热至 450–550 K 克服固相还原活化能垒。',
    species: [
      { key: 'CuO', formula: 'CuO', nameZh: '氧化铜 (s)', phase: 'solid', stoichCoeff: -1, initialMoles: 1 },
      { key: 'H2', formula: 'H₂', nameZh: '氢气 (g)', phase: 'gas', stoichCoeff: -1, initialMoles: 1 },
      { key: 'Cu', formula: 'Cu', nameZh: '铜单质 (s)', phase: 'solid', stoichCoeff: 1, initialMoles: 0 },
      { key: 'H2O', formula: 'H₂O', nameZh: '水蒸气 (g)', phase: 'gas', stoichCoeff: 1, initialMoles: 0 },
    ],
  },
  {
    id: 'no2_dimer',
    titleZh: 'NO₂ / N₂O₄ 气相二聚平衡',
    equationZh: '2 NO₂(g) ⇌ N₂O₄(g)',
    deltaHKj: -57.2,
    deltaSJ: -175.8,
    tMinK: 220,
    tMaxK: 600,
    defaultTempK: 298,
    descriptionZh: '经典可视化勒夏特列实验：低温或加压转为无色 N₂O₄，升温或减压则解离为红棕色 NO₂。',
    species: [
      { key: 'NO2', formula: 'NO₂', nameZh: '二氧化氮 (红棕, g)', phase: 'gas', stoichCoeff: -2, initialMoles: 2 },
      { key: 'N2O4', formula: 'N₂O₄', nameZh: '四氧化二氮 (无色, g)', phase: 'gas', stoichCoeff: 1, initialMoles: 0 },
    ],
  },
];

export interface OfflineSweepPoint {
  tempK: number;
  deltaGKj: number;
  deltaGPressionAdjustedKj: number;
  kp: number;
  extent: number; // 0..1 reaction extent
  gasMoles: number;
  speciesMoles: Record<string, number>;
  speciesMoleFraction: Record<string, number>;
}

export interface OfflineSweepResult {
  preset: ThermoSweepPreset;
  pressureAtm: number;
  transitionTempK: number | null;
  points: OfflineSweepPoint[];
}

function solveExtentAtTP(
  preset: ThermoSweepPreset,
  tempK: number,
  pressureAtm: number
): { kp: number; extent: number; dgStd: number; dgEff: number } {
  const T = Math.max(150, tempK);
  const P = Math.max(1e-4, Math.min(1e4, pressureAtm));
  const dgStd = preset.deltaHKj - (T * preset.deltaSJ) / 1000;

  let deltaNuGas = 0;
  let gasInitTotal = 0;
  let allSolidsZeroReactantGas = true;
  for (const sp of preset.species) {
    if (sp.phase === 'gas') {
      deltaNuGas += sp.stoichCoeff;
      gasInitTotal += sp.initialMoles;
      if (sp.stoichCoeff < 0) allSolidsZeroReactantGas = false;
    }
  }

  // Kp = exp(-ΔG° / RT)
  const lnKp = Math.max(-60, Math.min(60, -dgStd / (R_KJ_MOL_K * T)));
  const kp = Math.exp(lnKp);
  const dgEff = dgStd + deltaNuGas * R_KJ_MOL_K * T * Math.log(P);

  // 最大可能推进度 xiMax
  let xiMax = Infinity;
  for (const sp of preset.species) {
    if (sp.stoichCoeff < 0) {
      xiMax = Math.min(xiMax, sp.initialMoles / Math.abs(sp.stoichCoeff));
    }
  }
  if (!Number.isFinite(xiMax) || xiMax <= 0) xiMax = 1.0;

  // 若反应物全为纯固体而产物全为气体（例如 CaCO3 -> CaO + CO2, NH4Cl -> NH3 + HCl），
  // 恒压下具有确定分解温度阈值：当产物气体分压和满足 Q_p(1) <= K_p 时完全分解，否则不分解。
  if (allSolidsZeroReactantGas) {
    let qpFull = 1.0;
    const gasProdTotal = preset.species
      .filter((s) => s.phase === 'gas' && s.stoichCoeff > 0)
      .reduce((acc, s) => acc + s.stoichCoeff, 0);
    for (const sp of preset.species) {
      if (sp.phase === 'gas' && sp.stoichCoeff > 0) {
        const y = sp.stoichCoeff / Math.max(1e-9, gasProdTotal);
        qpFull *= Math.pow(y * P, sp.stoichCoeff);
      }
    }
    const extent = kp >= qpFull ? 1.0 : Math.min(0.02, Math.max(0, kp / Math.max(1e-12, qpFull)) * 0.02);
    return { kp, extent, dgStd, dgEff };
  }

  // 含气相反应物：对 0 < u < 1 (xi = u * xiMax) 解 ln(Q_p(xi)) - ln(K_p) = 0
  const lnQpAt = (u: number): number => {
    const xi = u * xiMax;
    const nGasTot = Math.max(1e-9, gasInitTotal + xi * deltaNuGas);
    let lnQ = 0;
    for (const sp of preset.species) {
      if (sp.phase !== 'gas') continue;
      const n = Math.max(1e-12, sp.initialMoles + sp.stoichCoeff * xi);
      const pPart = (n / nGasTot) * P;
      lnQ += sp.stoichCoeff * Math.log(pPart);
    }
    return lnQ;
  };

  let lo = 1e-6;
  let hi = 1 - 1e-6;
  if (lnQpAt(lo) - lnKp >= 0) {
    return { kp, extent: 0, dgStd, dgEff };
  }
  if (lnQpAt(hi) - lnKp <= 0) {
    return { kp, extent: 1, dgStd, dgEff };
  }
  for (let iter = 0; iter < 50; iter++) {
    const mid = 0.5 * (lo + hi);
    if (lnQpAt(mid) - lnKp < 0) lo = mid;
    else hi = mid;
  }
  return { kp, extent: 0.5 * (lo + hi), dgStd, dgEff };
}

export function simulateOfflineThermoSweep(
  presetId: string,
  tMinK?: number,
  tMaxK?: number,
  pressureAtm = 1.0,
  steps = 31
): OfflineSweepResult {
  const preset = THERMO_SWEEP_PRESETS.find((p) => p.id === presetId) ?? THERMO_SWEEP_PRESETS[0];
  const minT = Math.max(150, tMinK ?? preset.tMinK);
  const maxT = Math.max(minT + 40, tMaxK ?? preset.tMaxK);
  const nPts = Math.max(5, Math.min(81, Math.round(steps)));
  const P = Math.max(1e-4, Math.min(1e4, pressureAtm));

  const points: OfflineSweepPoint[] = [];
  for (let i = 0; i < nPts; i++) {
    const frac = nPts > 1 ? i / (nPts - 1) : 0;
    const tempK = Math.round((minT + (maxT - minT) * frac) * 10) / 10;
    const { kp, extent, dgStd, dgEff } = solveExtentAtTP(preset, tempK, P);

    let xiMax = Infinity;
    for (const sp of preset.species) {
      if (sp.stoichCoeff < 0) xiMax = Math.min(xiMax, sp.initialMoles / Math.abs(sp.stoichCoeff));
    }
    if (!Number.isFinite(xiMax) || xiMax <= 0) xiMax = 1.0;
    const xi = extent * xiMax;

    const speciesMoles: Record<string, number> = {};
    let totalMoles = 0;
    let gasMoles = 0;
    for (const sp of preset.species) {
      const m = Math.max(0, sp.initialMoles + sp.stoichCoeff * xi);
      const mr = Math.round(m * 1000) / 1000;
      speciesMoles[sp.key] = mr;
      totalMoles += mr;
      if (sp.phase === 'gas') gasMoles += mr;
    }
    const speciesMoleFraction: Record<string, number> = {};
    for (const sp of preset.species) {
      speciesMoleFraction[sp.key] = totalMoles > 1e-9 ? speciesMoles[sp.key] / totalMoles : 0;
    }

    points.push({
      tempK,
      deltaGKj: Math.round(dgStd * 10) / 10,
      deltaGPressionAdjustedKj: Math.round(dgEff * 10) / 10,
      kp,
      extent: Math.round(extent * 1000) / 1000,
      gasMoles: Math.round(gasMoles * 1000) / 1000,
      speciesMoles,
      speciesMoleFraction,
    });
  }

  let transitionTempK: number | null = null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if ((a.extent - 0.5) * (b.extent - 0.5) <= 0 && Math.abs(a.extent - b.extent) > 1e-4) {
      const t =
        a.tempK +
        ((b.tempK - a.tempK) * (0.5 - a.extent)) / (b.extent - a.extent);
      transitionTempK = Math.round(t * 10) / 10;
      break;
    }
  }

  return {
    preset,
    pressureAtm: P,
    transitionTempK,
    points,
  };
}

// ============================================================
// Pourbaix (E-pH) Diagram Thermodynamic Solver
// ============================================================

export type PourbaixDomain = 'immunity' | 'passivation' | 'corrosion';

export interface PourbaixSpeciesSpec {
  id: string;
  formula: string;
  nameZh: string;
  domain: PourbaixDomain;
  /** 每摩尔该物种含中心金属原子数 (e.g. Fe2O3 = 2, Fe3O4 = 3) */
  metalCount: number;
  /** 中心金属氧化态 */
  oxState: number;
  /** 总氧原子数（整摩尔物种） */
  oxygenCount: number;
  /** 总氢原子数（整摩尔物种） */
  hydrogenCount: number;
  /** 标准吉布斯生成自由能 ΔGf° (kJ/mol 物种，298 K) */
  dgfKjMol: number;
  isAqueous: boolean;
}

export interface PourbaixElementSpec {
  id: string;
  symbol: string;
  nameZh: string;
  descriptionZh: string;
  species: PourbaixSpeciesSpec[];
}

export const POURBAIX_ELEMENTS: PourbaixElementSpec[] = [
  {
    id: 'Fe',
    symbol: 'Fe',
    nameZh: '铁 (Fe–H₂O 体系)',
    descriptionZh: '经典钢铁腐蚀与钝化 E–pH 相图：低电位阴极免疫，酸/中低电位腐蚀生成 Fe²⁺，碱性/氧化区形成 Fe₃O₄ / Fe₂O₃ 钝化膜。',
    species: [
      { id: 'Fe', formula: 'Fe(s)', nameZh: '金属铁（阴极保护免疫区）', domain: 'immunity', metalCount: 1, oxState: 0, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 0, isAqueous: false },
      { id: 'Fe2+', formula: 'Fe²⁺(aq)', nameZh: '亚铁离子（活性溶解腐蚀）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: -84.93, isAqueous: true },
      { id: 'Fe3+', formula: 'Fe³⁺(aq)', nameZh: '三价铁离子（强酸氧化腐蚀）', domain: 'corrosion', metalCount: 1, oxState: 3, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: -10.55, isAqueous: true },
      { id: 'Fe3O4', formula: 'Fe₃O₄(s)', nameZh: '四氧化三铁（磁铁矿钝化膜）', domain: 'passivation', metalCount: 3, oxState: 8 / 3, oxygenCount: 4, hydrogenCount: 0, dgfKjMol: -1015.4, isAqueous: false },
      { id: 'Fe2O3', formula: 'Fe₂O₃(s)', nameZh: '三氧化二铁（赤铁矿钝化膜）', domain: 'passivation', metalCount: 2, oxState: 3, oxygenCount: 3, hydrogenCount: 0, dgfKjMol: -742.2, isAqueous: false },
      { id: 'HFeO2-', formula: 'HFeO₂⁻(aq)', nameZh: '亚铁酸氢根（强碱还原碱脆腐蚀）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 2, hydrogenCount: 1, dgfKjMol: -377.7, isAqueous: true },
      { id: 'FeO4_2-', formula: 'FeO₄²⁻(aq)', nameZh: '高铁酸根（强碱极高电位氧化溶解）', domain: 'corrosion', metalCount: 1, oxState: 6, oxygenCount: 4, hydrogenCount: 0, dgfKjMol: -467.2, isAqueous: true },
    ],
  },
  {
    id: 'Cu',
    symbol: 'Cu',
    nameZh: '铜 (Cu–H₂O 体系)',
    descriptionZh: 'Cu 在中性无氧水中极稳定（处于 H⁺/H₂ 析氢线上方，不与非氧化性酸反应），碱性下生成 Cu₂O / CuO 保护层。',
    species: [
      { id: 'Cu', formula: 'Cu(s)', nameZh: '金属铜（免疫区）', domain: 'immunity', metalCount: 1, oxState: 0, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 0, isAqueous: false },
      { id: 'Cu2+', formula: 'Cu²⁺(aq)', nameZh: '铜离子（酸性氧化溶解）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 65.49, isAqueous: true },
      { id: 'Cu2O', formula: 'Cu₂O(s)', nameZh: '氧化亚铜（红铜钝化膜）', domain: 'passivation', metalCount: 2, oxState: 1, oxygenCount: 1, hydrogenCount: 0, dgfKjMol: -146.0, isAqueous: false },
      { id: 'CuO', formula: 'CuO(s)', nameZh: '氧化铜（黑铜矿钝化膜）', domain: 'passivation', metalCount: 1, oxState: 2, oxygenCount: 1, hydrogenCount: 0, dgfKjMol: -129.7, isAqueous: false },
      { id: 'HCuO2-', formula: 'HCuO₂⁻(aq)', nameZh: '铜酸氢根（强碱腐蚀）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 2, hydrogenCount: 1, dgfKjMol: -257.0, isAqueous: true },
    ],
  },
  {
    id: 'Zn',
    symbol: 'Zn',
    nameZh: '锌 (Zn–H₂O 体系)',
    descriptionZh: '典型两性金属（电镀牺牲阳极原理）：E° = -0.76 V 极低故作为牺牲阳极保护钢铁，仅 pH 8.5–11.5 区间存在 Zn(OH)₂/ZnO 钝化。',
    species: [
      { id: 'Zn', formula: 'Zn(s)', nameZh: '金属锌（免疫区）', domain: 'immunity', metalCount: 1, oxState: 0, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 0, isAqueous: false },
      { id: 'Zn2+', formula: 'Zn²⁺(aq)', nameZh: '锌离子（酸性/中性腐蚀，阳极溶解）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: -147.06, isAqueous: true },
      { id: 'ZnO', formula: 'ZnO(s)', nameZh: '氧化锌/氢氧化锌钝化膜', domain: 'passivation', metalCount: 1, oxState: 2, oxygenCount: 1, hydrogenCount: 0, dgfKjMol: -320.5, isAqueous: false },
      { id: 'ZnO2_2-', formula: 'ZnO₂²⁻(aq)', nameZh: '锌酸根（强碱两性溶解）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 2, hydrogenCount: 0, dgfKjMol: -389.2, isAqueous: true },
    ],
  },
  {
    id: 'Mn',
    symbol: 'Mn',
    nameZh: '锰 (Mn–H₂O 体系)',
    descriptionZh: '横跨 +2 / +3 / +4 / +7 多个价态的典型过渡金属相图，直观展示 MnO₄⁻、MnO₂ 与 Mn²⁺ 的稳定边界。',
    species: [
      { id: 'Mn', formula: 'Mn(s)', nameZh: '金属锰（免疫区）', domain: 'immunity', metalCount: 1, oxState: 0, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 0, isAqueous: false },
      { id: 'Mn2+', formula: 'Mn²⁺(aq)', nameZh: '二价锰离子（酸至中性稳定）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: -228.1, isAqueous: true },
      { id: 'MnOH2', formula: 'Mn(OH)₂(s)', nameZh: '氢氧化锰(II)沉淀', domain: 'passivation', metalCount: 1, oxState: 2, oxygenCount: 2, hydrogenCount: 2, dgfKjMol: -615.0, isAqueous: false },
      { id: 'MnO2', formula: 'MnO₂(s)', nameZh: '二氧化锰（强氧化态固体钝化相）', domain: 'passivation', metalCount: 1, oxState: 4, oxygenCount: 2, hydrogenCount: 0, dgfKjMol: -465.1, isAqueous: false },
      { id: 'MnO4-', formula: 'MnO₄⁻(aq)', nameZh: '高锰酸根（高电位强氧化溶出）', domain: 'corrosion', metalCount: 1, oxState: 7, oxygenCount: 4, hydrogenCount: 0, dgfKjMol: -447.2, isAqueous: true },
    ],
  },
  {
    id: 'Al',
    symbol: 'Al',
    nameZh: '铝 (Al–H₂O 体系)',
    descriptionZh: '两性极强金属：虽然金属电极电势极负（-1.66 V），但在 pH 4–8.5 形成致密 Al₂O₃ 氧化膜而显著耐蚀。',
    species: [
      { id: 'Al', formula: 'Al(s)', nameZh: '金属铝（极低电位免疫区）', domain: 'immunity', metalCount: 1, oxState: 0, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 0, isAqueous: false },
      { id: 'Al3+', formula: 'Al³⁺(aq)', nameZh: '铝离子（强酸溶解）', domain: 'corrosion', metalCount: 1, oxState: 3, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: -485.0, isAqueous: true },
      { id: 'Al2O3', formula: 'Al₂O₃·3H₂O(s)', nameZh: '水合氧化铝（中性致密钝化膜）', domain: 'passivation', metalCount: 2, oxState: 3, oxygenCount: 3, hydrogenCount: 0, dgfKjMol: -1582.3, isAqueous: false },
      { id: 'AlO2-', formula: 'AlO₂⁻(aq)', nameZh: '偏铝酸根（碱溶腐蚀）', domain: 'corrosion', metalCount: 1, oxState: 3, oxygenCount: 2, hydrogenCount: 0, dgfKjMol: -830.9, isAqueous: true },
    ],
  },
  {
    id: 'Cr',
    symbol: 'Cr',
    nameZh: '铬 (Cr–H₂O 体系)',
    descriptionZh: '不锈钢耐蚀核心元素：极宽的 Cr₂O₃ 钝化区保护基体，仅在极高电位下过钝化溶解为 Cr₂O₇²⁻ / CrO₄²⁻。',
    species: [
      { id: 'Cr', formula: 'Cr(s)', nameZh: '金属铬（免疫区）', domain: 'immunity', metalCount: 1, oxState: 0, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 0, isAqueous: false },
      { id: 'Cr2+', formula: 'Cr²⁺(aq)', nameZh: '二价铬离子（强酸还原）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: -176.1, isAqueous: true },
      { id: 'Cr3+', formula: 'Cr³⁺(aq)', nameZh: '三价铬离子（强酸区）', domain: 'corrosion', metalCount: 1, oxState: 3, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: -215.5, isAqueous: true },
      { id: 'Cr2O3', formula: 'Cr₂O₃(s)', nameZh: '三氧化二铬（不锈钢核心钝化膜）', domain: 'passivation', metalCount: 2, oxState: 3, oxygenCount: 3, hydrogenCount: 0, dgfKjMol: -1058.1, isAqueous: false },
      { id: 'Cr2O7_2-', formula: 'Cr₂O₇²⁻(aq)', nameZh: '重铬酸根（酸性过钝化区）', domain: 'corrosion', metalCount: 2, oxState: 6, oxygenCount: 7, hydrogenCount: 0, dgfKjMol: -1301.1, isAqueous: true },
      { id: 'CrO4_2-', formula: 'CrO₄²⁻(aq)', nameZh: '铬酸根（中碱性过钝化区）', domain: 'corrosion', metalCount: 1, oxState: 6, oxygenCount: 4, hydrogenCount: 0, dgfKjMol: -727.75, isAqueous: true },
    ],
  },
  {
    id: 'Ag',
    symbol: 'Ag',
    nameZh: '银 (Ag–H₂O 体系)',
    descriptionZh: '贵金属广域免疫：几乎完全覆盖整个水稳定窗口，仅在极高氧化电位溶解为 Ag⁺ 或形成 Ag₂O / AgO。',
    species: [
      { id: 'Ag', formula: 'Ag(s)', nameZh: '金属银（广域热力学免疫区）', domain: 'immunity', metalCount: 1, oxState: 0, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 0, isAqueous: false },
      { id: 'Ag+', formula: 'Ag⁺(aq)', nameZh: '银离子（强氧化性酸溶解）', domain: 'corrosion', metalCount: 1, oxState: 1, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 77.11, isAqueous: true },
      { id: 'Ag2O', formula: 'Ag₂O(s)', nameZh: '氧化银（碱性钝化膜）', domain: 'passivation', metalCount: 2, oxState: 1, oxygenCount: 1, hydrogenCount: 0, dgfKjMol: -11.2, isAqueous: false },
      { id: 'AgO', formula: 'AgO(s)', nameZh: '过氧化银（高电位碱性相）', domain: 'passivation', metalCount: 1, oxState: 2, oxygenCount: 1, hydrogenCount: 0, dgfKjMol: 10.9, isAqueous: false },
    ],
  },
  {
    id: 'Ni',
    symbol: 'Ni',
    nameZh: '镍 (Ni–H₂O 体系)',
    descriptionZh: '优良耐碱金属：在中碱性区形成稳定 Ni(OH)₂/NiO 钝化膜，常用作电解水阳极与化工耐碱容器。',
    species: [
      { id: 'Ni', formula: 'Ni(s)', nameZh: '金属镍（免疫区）', domain: 'immunity', metalCount: 1, oxState: 0, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: 0, isAqueous: false },
      { id: 'Ni2+', formula: 'Ni²⁺(aq)', nameZh: '镍离子（酸性活性溶解）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 0, hydrogenCount: 0, dgfKjMol: -45.6, isAqueous: true },
      { id: 'NiO', formula: 'NiO(s)', nameZh: '氧化镍（中碱性钝化区）', domain: 'passivation', metalCount: 1, oxState: 2, oxygenCount: 1, hydrogenCount: 0, dgfKjMol: -211.7, isAqueous: false },
      { id: 'Ni3O4', formula: 'Ni₃O₄(s)', nameZh: '四氧化三镍（高电位钝化相）', domain: 'passivation', metalCount: 3, oxState: 8 / 3, oxygenCount: 4, hydrogenCount: 0, dgfKjMol: -712.0, isAqueous: false },
      { id: 'HNiO2-', formula: 'HNiO₂⁻(aq)', nameZh: '镍酸氢根（极强碱溶出）', domain: 'corrosion', metalCount: 1, oxState: 2, oxygenCount: 2, hydrogenCount: 1, dgfKjMol: -349.2, isAqueous: true },
    ],
  },
];

export interface PourbaixCell {
  ph: number;
  eShe: number;
  speciesId: string;
  domain: PourbaixDomain;
}

export interface PourbaixRegionLabel {
  speciesId: string;
  formula: string;
  nameZh: string;
  domain: PourbaixDomain;
  centroidPh: number;
  centroidE: number;
  cellCount: number;
}

export interface PourbaixDiagram {
  element: PourbaixElementSpec;
  ionConcM: number;
  tempK: number;
  phMin: number;
  phMax: number;
  eMin: number;
  eMax: number;
  phSteps: number;
  eSteps: number;
  /** Row-major [eIdx * phSteps + phIdx] */
  cells: PourbaixCell[];
  regions: PourbaixRegionLabel[];
  waterSlopeVPerPh: number;
}

function evalSpeciesMuPerM(
  sp: PourbaixSpeciesSpec,
  ph: number,
  eShe: number,
  ionConcM: number,
  tempK: number
): number {
  const nO = sp.oxygenCount / sp.metalCount;
  const nH = sp.hydrogenCount / sp.metalCount;
  const dgfPerM = sp.dgfKjMol / sp.metalCount;
  const protonCoeff = 2 * nO - nH;
  const rtLog10 = R_KJ_MOL_K * tempK * Math.LN10;
  const soluteTerm = sp.isAqueous
    ? (R_KJ_MOL_K * tempK * Math.log(Math.max(1e-12, ionConcM / sp.metalCount))) / sp.metalCount
    : 0;
  return (
    dgfPerM -
    nO * DGF_H2O_298 +
    soluteTerm -
    sp.oxState * F_KJ_V_MOL * eShe -
    protonCoeff * rtLog10 * ph
  );
}

export function computePourbaixDiagram(
  elementId: string,
  options: { ionConcM?: number; tempK?: number; phSteps?: number; eSteps?: number } = {}
): PourbaixDiagram {
  const element = POURBAIX_ELEMENTS.find((el) => el.id === elementId || el.symbol === elementId) ?? POURBAIX_ELEMENTS[0];
  const ionConcM = Math.max(1e-9, Math.min(1.0, options.ionConcM ?? 1e-6));
  const tempK = Math.max(273.15, Math.min(373.15, options.tempK ?? 298.15));
  const phMin = 0;
  const phMax = 14;
  const eMin = -1.8;
  const eMax = 2.0;
  const phSteps = Math.max(14, Math.min(70, options.phSteps ?? 42));
  const eSteps = Math.max(14, Math.min(70, options.eSteps ?? 38));

  const cells: PourbaixCell[] = new Array(phSteps * eSteps);
  const accum = new Map<string, { sumPh: number; sumE: number; count: number; spec: PourbaixSpeciesSpec }>();

  for (let ei = 0; ei < eSteps; ei++) {
    const eShe = eMin + ((eMax - eMin) * (ei + 0.5)) / eSteps;
    for (let pi = 0; pi < phSteps; pi++) {
      const ph = phMin + ((phMax - phMin) * (pi + 0.5)) / phSteps;
      let best = element.species[0];
      let bestMu = Infinity;
      for (const sp of element.species) {
        const mu = evalSpeciesMuPerM(sp, ph, eShe, ionConcM, tempK);
        if (mu < bestMu) {
          bestMu = mu;
          best = sp;
        }
      }
      cells[ei * phSteps + pi] = {
        ph,
        eShe,
        speciesId: best.id,
        domain: best.domain,
      };
      const entry = accum.get(best.id);
      if (entry) {
        entry.sumPh += ph;
        entry.sumE += eShe;
        entry.count += 1;
      } else {
        accum.set(best.id, { sumPh: ph, sumE: eShe, count: 1, spec: best });
      }
    }
  }

  const regions: PourbaixRegionLabel[] = Array.from(accum.values())
    .sort((a, b) => b.count - a.count)
    .map((r) => ({
      speciesId: r.spec.id,
      formula: r.spec.formula,
      nameZh: r.spec.nameZh,
      domain: r.spec.domain,
      centroidPh: Math.round((r.sumPh / r.count) * 100) / 100,
      centroidE: Math.round((r.sumE / r.count) * 100) / 100,
      cellCount: r.count,
    }));

  const waterSlopeVPerPh = (R_KJ_MOL_K * tempK * Math.LN10) / F_KJ_V_MOL;
  return {
    element,
    ionConcM,
    tempK,
    phMin,
    phMax,
    eMin,
    eMax,
    phSteps,
    eSteps,
    cells,
    regions,
    waterSlopeVPerPh,
  };
}

export interface PourbaixPointQuery {
  ph: number;
  eShe: number;
  species: PourbaixSpeciesSpec;
  waterStatusZh: string;
  adviceZh: string;
}

export function queryPourbaixPoint(
  diagram: PourbaixDiagram,
  ph: number,
  eShe: number
): PourbaixPointQuery {
  const clampedPh = Math.max(0, Math.min(14, ph));
  let best = diagram.element.species[0];
  let bestMu = Infinity;
  for (const sp of diagram.element.species) {
    const mu = evalSpeciesMuPerM(sp, clampedPh, eShe, diagram.ionConcM, diagram.tempK);
    if (mu < bestMu) {
      bestMu = mu;
      best = sp;
    }
  }
  const eH2 = -diagram.waterSlopeVPerPh * clampedPh;
  const eO2 = 1.229 - diagram.waterSlopeVPerPh * clampedPh;
  const waterStatusZh =
    eShe > eO2
      ? '高于 O₂/H₂O 析氧线（水可被氧化放出 O₂）'
      : eShe < eH2
        ? '低于 H⁺/H₂ 析氢线（水/质子可被还原放出 H₂）'
        : '位于水热力学稳定窗口内';

  const adviceZh =
    best.domain === 'immunity'
      ? '热力学免疫态：单质稳定存在，适合阴极保护目标区间。'
      : best.domain === 'passivation'
        ? '钝化保护态：表面易生成难溶氧化物/氢氧化物保护膜抑制进一步腐蚀。'
        : '腐蚀溶解态：形成可溶水合离子或含氧酸根，建议调节 pH 进入钝化区或施加负向阴极保护电位。';

  return {
    ph: clampedPh,
    eShe,
    species: best,
    waterStatusZh,
    adviceZh,
  };
}
